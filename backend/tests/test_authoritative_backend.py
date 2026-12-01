import asyncio
import json
import os
import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from starlette.testclient import TestClient

os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./test_vanguard.db"

from app.core.database import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.entities import Base  # noqa: E402


@pytest.fixture(autouse=True)
async def reset_database() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)


async def _register(client: AsyncClient, suffix: str) -> dict[str, object]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "username": f"user_{suffix}",
            "email": f"user_{suffix}@vanguard.local",
            "password": "StrongPassword#123",
            "callsign": f"OP-{suffix}",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_auth_mass_assignment_and_security_headers() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Health & Security Headers
        h = await client.get("/api/v1/health")
        assert h.status_code == 200
        assert h.headers["X-Content-Type-Options"] == "nosniff"
        assert h.headers["X-Frame-Options"] == "DENY"

        # 2. Mass Assignment Rejection (`extra="forbid"` blocks injected credits/mmr/role)
        bad = await client.post(
            "/api/v1/auth/register",
            json={
                "username": "hacker_01",
                "email": "hacker@vanguard.local",
                "password": "StrongPassword#123",
                "callsign": "HACK-01",
                "credits": 999999,
                "role": "ADMIN",
            },
        )
        assert bad.status_code == 422

        # 3. Unauthenticated BOLA / Profile Rejection
        unauth = await client.get("/api/v1/profiles/me")
        assert unauth.status_code == 401


@pytest.mark.asyncio
async def test_idempotent_and_concurrency_safe_weapon_unlocks() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        auth = await _register(client, "unlock1")
        token = str(auth["access_token"])
        headers = {"Authorization": f"Bearer {token}"}

        # Starting credits = 1200. Unlocking AWM costs 500 -> 700 remaining.
        idem_key = str(uuid.uuid4())
        r1 = await client.post(
            "/api/v1/progression/unlock-weapon",
            json={"weapon_id": "awm_sniper"},
            headers={**headers, "Idempotency-Key": idem_key},
        )
        assert r1.status_code == 200
        assert r1.json()["credits"] == 700
        assert "awm_sniper" in r1.json()["unlocked_weapons"]

        # Duplicate retry with same Idempotency-Key MUST NOT deduct another 500 credits!
        r2 = await client.post(
            "/api/v1/progression/unlock-weapon",
            json={"weapon_id": "awm_sniper"},
            headers={**headers, "Idempotency-Key": idem_key},
        )
        assert r2.status_code == 200
        assert r2.json()["credits"] == 700

        # M1014 costs 750 credits, user only has 700 -> atomic conditional UPDATE rejects!
        r3 = await client.post(
            "/api/v1/progression/unlock-weapon",
            json={"weapon_id": "m1014_shotgun"},
            headers={**headers, "Idempotency-Key": str(uuid.uuid4())},
        )
        assert r3.status_code == 400


@pytest.mark.asyncio
async def test_matchmaking_and_concurrent_room_joins() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        users = [await _register(client, f"sq{i}") for i in range(4)]

        async def join_tdm(u: dict[str, object]) -> dict[str, object]:
            resp = await client.post(
                "/api/v1/matches/matchmake",
                json={"mode": "TDM", "is_ranked": False},
                headers={
                    "Authorization": f"Bearer {u['access_token']}",
                    "Idempotency-Key": str(uuid.uuid4()),
                },
            )
            assert resp.status_code == 200
            return resp.json()

        results = await asyncio.gather(*(join_tdm(u) for u in users))
        room_ids = {r["id"] for r in results}
        assert len(room_ids) == 1
        shared_room_id = next(iter(room_ids))

        rooms = await client.get("/api/v1/matches/rooms")
        assert rooms.status_code == 200
        assert rooms.json()[0]["current_players"] == 4

        # Attempt to join 5 more operators into the 4/8 room (max_players=8):
        # Exactly 4 must succeed (200) and the 9th must receive 409 Conflict!
        extra_users = [await _register(client, f"extra{i}") for i in range(5)]

        async def try_join_specific(u: dict[str, object]) -> int:
            r = await client.post(
                f"/api/v1/matches/rooms/{shared_room_id}/join",
                headers={
                    "Authorization": f"Bearer {u['access_token']}",
                    "Idempotency-Key": str(uuid.uuid4()),
                },
            )
            return r.status_code

        codes = await asyncio.gather(*(try_join_specific(u) for u in extra_users))
        assert codes.count(200) == 4
        assert codes.count(409) == 1


def test_real_websocket_multiplayer_sync_and_authoritative_headshot() -> None:
    with TestClient(app) as client:
        # Register Myanmar Soldier (TATMADAW) & EAO Fighter operators
        a_res = client.post(
            "/api/v1/auth/register",
            json={
                "username": "tatmadaw_op",
                "email": "tatmadaw@vanguard.local",
                "password": "StrongPassword#123",
                "callsign": "MM-SOLDIER",
            },
        ).json()
        b_res = client.post(
            "/api/v1/auth/register",
            json={
                "username": "eao_op",
                "email": "eao@vanguard.local",
                "password": "StrongPassword#123",
                "callsign": "EAO-RANGER",
            },
        ).json()

        room = client.post(
            "/api/v1/matches/matchmake",
            json={"mode": "TDM", "is_ranked": True, "preferred_faction": "TATMADAW"},
            headers={
                "Authorization": f"Bearer {a_res['access_token']}",
                "Idempotency-Key": str(uuid.uuid4()),
            },
        ).json()
        client.post(
            f"/api/v1/matches/rooms/{room['id']}/join",
            json={"preferred_faction": "EAO"},
            headers={
                "Authorization": f"Bearer {b_res['access_token']}",
                "Idempotency-Key": str(uuid.uuid4()),
            },
        )

        t_a = client.post(
            "/api/v1/auth/ws-ticket",
            headers={"Authorization": f"Bearer {a_res['access_token']}"},
        ).json()["ticket"]
        t_b = client.post(
            "/api/v1/auth/ws-ticket",
            headers={"Authorization": f"Bearer {b_res['access_token']}"},
        ).json()["ticket"]

        with (
            client.websocket_connect(f"/ws/match/{room['id']}?ticket={t_a}") as ws_a,
            client.websocket_connect(f"/ws/match/{room['id']}?ticket={t_b}") as ws_b,
        ):
            w_a = json.loads(ws_a.receive_text())
            w_b = json.loads(ws_b.receive_text())
            assert w_a["t"] == "welcome" and w_a["team"] == "TATMADAW"
            assert w_b["t"] == "welcome" and w_b["team"] == "EAO"

            # Position Alpha at (0, 0, 10) and Bravo at (0, 0, 0)
            ws_a.send_text(
                json.dumps(
                    {
                        "t": "input",
                        "seq": 1,
                        "client_ts": 100,
                        "dt": 0.05,
                        "pos": [0.0, 0.0, 39.5],
                        "vel": [0.0, 0.0, 0.0],
                        "yaw": 0.0,
                        "pitch": 0.0,
                        "stance": "STAND",
                        "weapon_id": "awm_sniper",
                    }
                )
            )
            ws_b.send_text(
                json.dumps(
                    {
                        "t": "input",
                        "seq": 1,
                        "client_ts": 100,
                        "dt": 0.05,
                        "pos": [0.0, 0.0, -39.5],
                        "vel": [0.0, 0.0, 0.0],
                        "yaw": 3.14,
                        "pitch": 0.0,
                        "stance": "STAND",
                        "weapon_id": "m4a1_tactical",
                    }
                )
            )

            # Alpha fires AWM sniper directly along -Z into Bravo's Head sphere (Y ~ 1.61)
            ws_a.send_text(
                json.dumps(
                    {
                        "t": "fire",
                        "seq": 2,
                        "shot_id": "shot_awm_hs_1",
                        "client_ts": 120,
                        "origin": [0.0, 1.61, 39.5],
                        "dir": [0.0, 0.0, -1.0],
                        "weapon_id": "awm_sniper",
                        "ads": True,
                    }
                )
            )

            events = [json.loads(ws_a.receive_text()) for _ in range(4)]
            hit_ev = next((e for e in events if e["t"] == "hit"), None)
            kill_ev = next((e for e in events if e["t"] == "kill"), None)
            assert hit_ev is not None
            assert hit_ev["hitbox"] == "HEAD"
            assert hit_ev["fatal"] is True
            assert kill_ev is not None
            assert kill_ev["headshot"] is True
            assert kill_ev["killer_team"] == "TATMADAW"
            assert kill_ev["victim_team"] == "EAO"

        # Re-using single-use WS ticket MUST be rejected (code 4401)
        with pytest.raises(Exception):
            with client.websocket_connect(f"/ws/match/{room['id']}?ticket={t_a}") as ws_replay:
                ws_replay.receive_text()


@pytest.mark.asyncio
async def test_campaign_mission_progression_and_unlock_enforcement() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        auth = await _register(client, "camp1")
        token = str(auth["access_token"])
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Fresh operator has op_01 plus Frontline Special Ops (op_07..op_10) unlocked, while op_02..op_06 stay locked
        p0 = await client.get("/api/v1/missions/progress", headers=headers)
        assert p0.status_code == 200
        assert p0.json()["unlocked_missions"] == [
            "op_01_river_outpost",
            "op_07_valley_ambush",
            "op_08_village_civilian_rescue",
            "op_09_hilltop_assault",
            "op_10_town_capture",
        ]
        assert p0.json()["completed_missions"] == []

        # 2. Attempting to complete locked Mission 2 out-of-order MUST be rejected (403 Forbidden)
        locked_attempt = await client.post(
            "/api/v1/missions/complete",
            json={
                "mission_id": "op_02_bridge_defense",
                "difficulty": "VETERAN",
                "duration_sec": 180.0,
                "kills": 9,
                "headshots": 3,
                "optional_completed": True,
                "squad_survived_ratio": 1.0,
            },
            headers={**headers, "Idempotency-Key": str(uuid.uuid4())},
        )
        assert locked_attempt.status_code == 403

        # 3. Complete Mission 1 legitimately -> awards XP & Credits, unlocks op_02_bridge_defense!
        idem_m1 = str(uuid.uuid4())
        m1_res = await client.post(
            "/api/v1/missions/complete",
            json={
                "mission_id": "op_01_river_outpost",
                "difficulty": "VETERAN",
                "duration_sec": 195.0,
                "kills": 6,
                "headshots": 2,
                "optional_completed": True,
                "squad_survived_ratio": 1.0,
            },
            headers={**headers, "Idempotency-Key": idem_m1},
        )
        assert m1_res.status_code == 200
        body = m1_res.json()
        assert body["rating"] == "S"
        assert body["newly_unlocked_mission"] == "op_02_bridge_defense"
        assert "op_02_bridge_defense" in body["progress"]["unlocked_missions"]
        credits_after_m1 = body["profile"]["credits"]
        assert credits_after_m1 > 1200

        # 4. Duplicate retry with same Idempotency-Key MUST NOT double-grant credits or XP!
        m1_retry = await client.post(
            "/api/v1/missions/complete",
            json={
                "mission_id": "op_01_river_outpost",
                "difficulty": "VETERAN",
                "duration_sec": 195.0,
                "kills": 6,
                "headshots": 2,
                "optional_completed": True,
                "squad_survived_ratio": 1.0,
            },
            headers={**headers, "Idempotency-Key": idem_m1},
        )
        assert m1_retry.status_code == 200
        assert m1_retry.json()["profile"]["credits"] == credits_after_m1


@pytest.mark.asyncio
async def test_railway_server_config_and_healthcheck() -> None:
    from app.core.config import (
        Settings,
        normalize_async_database_url,
        parse_cors_origins_value,
    )

    assert (
        normalize_async_database_url("postgresql://user:pass@postgres.railway.internal:5432/railway")
        == "postgresql+asyncpg://user:pass@postgres.railway.internal:5432/railway"
    )
    assert (
        normalize_async_database_url("postgres://user:pass@host:5432/db")
        == "postgresql+asyncpg://user:pass@host:5432/db"
    )
    assert (
        normalize_async_database_url("sqlite+aiosqlite:///./vanguard_dev.db")
        == "sqlite+aiosqlite:///./vanguard_dev.db"
    )
    assert parse_cors_origins_value("https://a.up.railway.app/, http://localhost:5173") == [
        "https://a.up.railway.app",
        "http://localhost:5173",
    ]

    rw_settings = Settings(
        railway_public_domain="vanguard-fps.up.railway.app",
        cors_origins=["http://localhost:5173"],
    )
    assert "https://vanguard-fps.up.railway.app" in rw_settings.effective_cors_origins

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        h1 = await client.get("/health")
        assert h1.status_code == 200
        assert h1.json()["status"] == "ok"

        h2 = await client.get("/api/v1/health")
        assert h2.status_code == 200
        assert h2.json()["status"] == "ok"
        assert h2.headers.get("content-security-policy") == "default-src 'self'; frame-ancestors 'none';"

        non_api = await client.get("/health")
        assert "manifest-src 'self'" in non_api.headers.get("content-security-policy", "")
        assert "worker-src 'self'" in non_api.headers.get("content-security-policy", "")


@pytest.mark.asyncio
async def test_new_weapons_and_myanmar_conflict_missions_unlock() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        auth = await _register(client, "frontline1")
        token = str(auth["access_token"])
        headers = {"Authorization": f"Bearer {token}"}

        # Verify OP-07..OP-10 are immediately unlocked in campaign progress
        prog = await client.get("/api/v1/missions/progress", headers=headers)
        assert prog.status_code == 200
        unlocked = prog.json()["unlocked_missions"]
        for mid in (
            "op_07_valley_ambush",
            "op_08_village_civilian_rescue",
            "op_09_hilltop_assault",
            "op_10_town_capture",
        ):
            assert mid in unlocked

        # Unlock FN SCAR-H (450 CR) out of 1200 CR starter balance -> 750 CR remaining
        unlock_res = await client.post(
            "/api/v1/progression/unlock-weapon",
            json={"weapon_id": "scar_h_battle"},
            headers={**headers, "Idempotency-Key": str(uuid.uuid4())},
        )
        assert unlock_res.status_code == 200
        assert unlock_res.json()["credits"] == 750
        assert "scar_h_battle" in unlock_res.json()["unlocked_weapons"]

        # Complete OP-10 Town Capture Siege
        c_res = await client.post(
            "/api/v1/missions/complete",
            json={
                "mission_id": "op_10_town_capture",
                "difficulty": "ELITE",
                "duration_sec": 310.0,
                "kills": 16,
                "headshots": 5,
                "optional_completed": True,
                "squad_survived_ratio": 1.0,
            },
            headers={**headers, "Idempotency-Key": str(uuid.uuid4())},
        )
        assert c_res.status_code == 200
        assert c_res.json()["rating"] == "S"
        assert c_res.json()["credits_awarded"] > 900
