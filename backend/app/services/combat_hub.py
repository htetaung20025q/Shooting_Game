import asyncio
import json
import math
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone

from fastapi import WebSocket

from app.core.database import AsyncSessionLocal
from app.repositories.game_repository import GameRepository
from app.schemas.dto import (
    WeaponIdLiteral,
    WsFirePacket,
    WsInputPacket,
    WsPingPacket,
    WsReloadPacket,
    WsRespawnPacket,
)

# Server-Authoritative Weapon Ballistics Table (Zero trust in client damage claims)
SERVER_WEAPON_SPECS: dict[
    WeaponIdLiteral,
    dict[str, float | int],
] = {
    "ma1_carbine": {
        "damage": 36,
        "hs_mult": 2.6,
        "limb_mult": 0.78,
        "min_interval": 60.0 / 820.0,
        "mag_size": 35,
        "reserve": 175,
        "eff_range": 56.0,
        "max_range": 155.0,
    },
    "ak47_kalashnikov": {
        "damage": 43,
        "hs_mult": 2.75,
        "limb_mult": 0.80,
        "min_interval": 60.0 / 660.0,
        "mag_size": 30,
        "reserve": 150,
        "eff_range": 58.0,
        "max_range": 165.0,
    },
    "m4a1_tactical": {
        "damage": 34,
        "hs_mult": 2.6,
        "limb_mult": 0.78,
        "min_interval": 60.0 / 840.0,
        "mag_size": 30,
        "reserve": 150,
        "eff_range": 52.0,
        "max_range": 150.0,
    },
    "m249_saw": {
        "damage": 32,
        "hs_mult": 2.4,
        "limb_mult": 0.82,
        "min_interval": 60.0 / 880.0,
        "mag_size": 100,
        "reserve": 200,
        "eff_range": 68.0,
        "max_range": 185.0,
    },
    "pkm_mg": {
        "damage": 44,
        "hs_mult": 2.5,
        "limb_mult": 0.84,
        "min_interval": 60.0 / 700.0,
        "mag_size": 100,
        "reserve": 200,
        "eff_range": 78.0,
        "max_range": 210.0,
    },
    "mp7_pdw": {
        "damage": 25,
        "hs_mult": 2.3,
        "limb_mult": 0.80,
        "min_interval": 60.0 / 1020.0,
        "mag_size": 40,
        "reserve": 160,
        "eff_range": 34.0,
        "max_range": 120.0,
    },
    "awm_sniper": {
        "damage": 108,
        "hs_mult": 3.4,
        "limb_mult": 0.85,
        "min_interval": 1.05,
        "mag_size": 5,
        "reserve": 25,
        "eff_range": 165.0,
        "max_range": 280.0,
    },
    "svd_marksman": {
        "damage": 78,
        "hs_mult": 2.9,
        "limb_mult": 0.84,
        "min_interval": 60.0 / 210.0,
        "mag_size": 10,
        "reserve": 50,
        "eff_range": 135.0,
        "max_range": 260.0,
    },
    "m1014_shotgun": {
        "damage": 22,
        "hs_mult": 1.75,
        "limb_mult": 0.85,
        "min_interval": 0.0,
        "mag_size": 8,
        "reserve": 40,
        "eff_range": 18.0,
        "max_range": 56.0,
    },
    "usp45_pistol": {
        "damage": 38,
        "hs_mult": 2.5,
        "limb_mult": 0.80,
        "min_interval": 60.0 / 480.0,
        "mag_size": 12,
        "reserve": 60,
        "eff_range": 28.0,
        "max_range": 95.0,
    },
    "glock19_pistol": {
        "damage": 31,
        "hs_mult": 2.4,
        "limb_mult": 0.82,
        "min_interval": 60.0 / 560.0,
        "mag_size": 17,
        "reserve": 85,
        "eff_range": 26.0,
        "max_range": 90.0,
    },
    "rpg7_launcher": {
        "damage": 180,
        "hs_mult": 1.0,
        "limb_mult": 1.0,
        "min_interval": 2.4,
        "mag_size": 1,
        "reserve": 4,
        "eff_range": 110.0,
        "max_range": 250.0,
        "splash_radius": 9.5,
    },
    "m79_launcher": {
        "damage": 145,
        "hs_mult": 1.0,
        "limb_mult": 1.0,
        "min_interval": 1.7,
        "mag_size": 1,
        "reserve": 8,
        "eff_range": 85.0,
        "max_range": 210.0,
        "splash_radius": 6.8,
    },
    "drone_bomber": {
        "damage": 165,
        "hs_mult": 1.0,
        "limb_mult": 1.0,
        "min_interval": 1.8,
        "mag_size": 2,
        "reserve": 6,
        "eff_range": 140.0,
        "max_range": 280.0,
        "splash_radius": 8.5,
    },
    "type81_rifle": {
        "damage": 44,
        "hs_mult": 2.75,
        "limb_mult": 0.80,
        "min_interval": 60.0 / 640.0,
        "mag_size": 30,
        "reserve": 150,
        "eff_range": 68.0,
        "max_range": 190.0,
    },
    "scar_h_battle": {
        "damage": 48,
        "hs_mult": 2.6,
        "limb_mult": 0.82,
        "min_interval": 60.0 / 580.0,
        "mag_size": 20,
        "reserve": 120,
        "eff_range": 78.0,
        "max_range": 215.0,
    },
    "vector_kriss_smg": {
        "damage": 26,
        "hs_mult": 2.35,
        "limb_mult": 0.78,
        "min_interval": 60.0 / 1050.0,
        "mag_size": 25,
        "reserve": 175,
        "eff_range": 38.0,
        "max_range": 115.0,
    },
    "spas12_shotgun": {
        "damage": 23,
        "hs_mult": 1.85,
        "limb_mult": 0.85,
        "min_interval": 0.0,
        "mag_size": 8,
        "reserve": 48,
        "eff_range": 24.0,
        "max_range": 64.0,
    },
    "deagle_50_pistol": {
        "damage": 58,
        "hs_mult": 2.5,
        "limb_mult": 0.84,
        "min_interval": 60.0 / 270.0,
        "mag_size": 7,
        "reserve": 49,
        "eff_range": 44.0,
        "max_range": 125.0,
    },
    "carl_gustaf_at": {
        "damage": 245,
        "hs_mult": 1.0,
        "limb_mult": 1.0,
        "min_interval": 2.6,
        "mag_size": 1,
        "reserve": 4,
        "eff_range": 150.0,
        "max_range": 300.0,
        "splash_radius": 10.5,
    },
    "stinger_manpads": {
        "damage": 760,
        "hs_mult": 1.0,
        "limb_mult": 1.0,
        "min_interval": 2.8,
        "mag_size": 1,
        "reserve": 4,
        "eff_range": 340.0,
        "max_range": 480.0,
        "splash_radius": 11.0,
    },
}


@dataclass
class PositionHistorySample:
    server_ts_ms: float
    pos: tuple[float, float, float]
    crouched: bool


@dataclass
class ConnectedPlayerState:
    user_id: str
    callsign: str
    team: str
    ws: WebSocket
    pos: tuple[float, float, float] = (0.0, 1.2, 40.0)
    vel: tuple[float, float, float] = (0.0, 0.0, 0.0)
    yaw: float = 0.0
    pitch: float = 0.0
    stance: str = "STAND"
    hp: int = 100
    weapon_id: WeaponIdLiteral = "m4a1_tactical"
    ammo_mag: int = 30
    ammo_reserve: int = 150
    last_ack_seq: int = 0
    last_fire_ts: float = 0.0
    kills: int = 0
    deaths: int = 0
    headshots: int = 0
    objectives: int = 0
    score: int = 0
    history: deque[PositionHistorySample] = field(default_factory=lambda: deque(maxlen=64))


@dataclass
class DominationSectorState:
    id: str
    label: str
    x: float
    y: float
    z: float
    radius: float
    owner: str = "NEUTRAL"
    capture_progress: float = 0.0


class MatchInstanceActor:
    """Single-actor serialized authoritative 20 Hz simulation per multiplayer room."""

    def __init__(self, match_id: str, mode: str, score_limit: int) -> None:
        self.match_id = match_id
        self.mode = mode
        self.score_limit = score_limit
        self.lock = asyncio.Lock()
        self.players: dict[str, ConnectedPlayerState] = {}
        self.tatmadaw_score = 0
        self.eao_score = 0
        self.timer_sec = 480.0
        self.server_tick = 0
        self.completed = False
        self.seen_shots: deque[str] = deque(maxlen=512)
        self.sectors: list[DominationSectorState] = (
            [
                DominationSectorState("DOM_A", "TEAK VILLAGE [A]", -44.0, 0.9, 18.0, 6.5),
                DominationSectorState("DOM_B", "RIVER BRIDGE [B]", 5.3, 0.72, 28.0, 5.8),
                DominationSectorState("DOM_C", "MILITARY CAMP [C]", 48.0, 1.3, -20.0, 6.5),
            ]
            if mode == "DOMINATION"
            else []
        )
        self._tick_task: asyncio.Task[None] | None = None

    def ensure_loop_started(self) -> None:
        if self._tick_task is None or self._tick_task.done():
            self._tick_task = asyncio.create_task(self._run_tick_loop())

    async def add_player(
        self, user_id: str, callsign: str, team: str, ws: WebSocket
    ) -> ConnectedPlayerState:
        async with self.lock:
            spawn_z = 41.0 if team == "TATMADAW" else -41.0
            p = ConnectedPlayerState(
                user_id=user_id,
                callsign=callsign,
                team=team,
                ws=ws,
                pos=(0.0, 1.2, spawn_z),
            )
            self.players[user_id] = p
            self.ensure_loop_started()
            await self._safe_send(
                ws,
                {
                    "t": "welcome",
                    "self_id": user_id,
                    "team": team,
                    "server_tick": self.server_tick,
                    "mode": self.mode,
                    "score_limit": self.score_limit,
                },
            )
            return p

    async def remove_player(self, user_id: str) -> None:
        async with self.lock:
            self.players.pop(user_id, None)

    async def handle_raw_packet(self, user_id: str, raw: dict[str, object]) -> None:
        pkt_type = raw.get("t")
        if pkt_type == "ping":
            ping_pkt = WsPingPacket.model_validate(raw)
            p = self.players.get(user_id)
            if p is not None:
                await self._safe_send(p.ws, {"t": "pong", "client_ts": ping_pkt.client_ts})
            return

        async with self.lock:
            player = self.players.get(user_id)
            if player is None or self.completed:
                return

            if pkt_type == "input":
                inp = WsInputPacket.model_validate(raw)
                # Server anti-speedhack clamp (bounds + max step displacement)
                dx = inp.pos[0] - player.pos[0]
                dz = inp.pos[2] - player.pos[2]
                horiz_step = math.hypot(dx, dz)
                max_allowed_step = max(2.2, 9.2 * inp.dt * 2.5)
                if horiz_step <= max_allowed_step and abs(inp.pos[0]) <= 166.0 and abs(inp.pos[2]) <= 166.0:
                    player.pos = inp.pos
                player.vel = inp.vel
                player.yaw = inp.yaw
                player.pitch = inp.pitch
                player.stance = inp.stance
                if inp.weapon_id != player.weapon_id:
                    spec = SERVER_WEAPON_SPECS[inp.weapon_id]
                    player.weapon_id = inp.weapon_id
                    player.ammo_mag = int(spec["mag_size"])
                    player.ammo_reserve = int(spec["reserve"])
                player.last_ack_seq = inp.seq
                player.history.append(
                    PositionHistorySample(
                        server_ts_ms=time.monotonic() * 1000.0,
                        pos=player.pos,
                        crouched=player.stance == "CROUCH",
                    )
                )

            elif pkt_type == "reload":
                rel = WsReloadPacket.model_validate(raw)
                spec = SERVER_WEAPON_SPECS[rel.weapon_id]
                mag_cap = int(spec["mag_size"])
                need = max(0, mag_cap - player.ammo_mag)
                transfer = min(need, player.ammo_reserve)
                player.ammo_mag += transfer
                player.ammo_reserve -= transfer

            elif pkt_type == "respawn":
                _ = WsRespawnPacket.model_validate(raw)
                if player.hp <= 0:
                    spawn_z = 41.0 if player.team == "TATMADAW" else -41.0
                    player.pos = (0.0, 1.2, spawn_z)
                    player.hp = 100
                    spec = SERVER_WEAPON_SPECS[player.weapon_id]
                    player.ammo_mag = int(spec["mag_size"])
                    player.ammo_reserve = int(spec["reserve"])

            elif pkt_type == "fire":
                fire = WsFirePacket.model_validate(raw)
                await self._validate_and_resolve_shot(player, fire)

    async def _validate_and_resolve_shot(
        self, attacker: ConnectedPlayerState, fire: WsFirePacket
    ) -> None:
        if attacker.hp <= 0 or fire.shot_id in self.seen_shots:
            return
        self.seen_shots.append(fire.shot_id)

        spec = SERVER_WEAPON_SPECS[fire.weapon_id]
        now_s = time.monotonic()
        if now_s - attacker.last_fire_ts < float(spec["min_interval"]) * 0.72:
            return
        if fire.weapon_id not in ("m1014_shotgun", "spas12_shotgun"):
            if attacker.ammo_mag <= 0:
                return
            attacker.ammo_mag -= 1
            attacker.last_fire_ts = now_s

        # Verify shot origin is plausibly near server-authoritative player eye position
        eye_y = attacker.pos[1] + (1.05 if attacker.stance == "CROUCH" else 1.66)
        origin_err = math.sqrt(
            (fire.origin[0] - attacker.pos[0]) ** 2
            + (fire.origin[1] - eye_y) ** 2
            + (fire.origin[2] - attacker.pos[2]) ** 2
        )
        if origin_err > 2.2:
            return

        dir_len = math.sqrt(fire.dir[0] ** 2 + fire.dir[1] ** 2 + fire.dir[2] ** 2)
        if dir_len < 1e-5:
            return
        dx, dy, dz = fire.dir[0] / dir_len, fire.dir[1] / dir_len, fire.dir[2] / dir_len
        max_range = float(spec["max_range"])

        # Server-Authoritative RPG-7, Carl Gustaf AT, M79 & Bomber Drone Splash Detonation Validation
        if fire.weapon_id in ("rpg7_launcher", "carl_gustaf_at", "stinger_manpads", "m79_launcher", "drone_bomber"):
            splash_r = float(spec.get("splash_radius", 9.5))
            # Intersect ground plane y=0 or max range along ray
            t_ground = (
                -fire.origin[1] / dy if dy < -0.02 and (-fire.origin[1] / dy) <= max_range else max_range
            )
            impact = (
                fire.origin[0] + dx * t_ground,
                max(0.0, fire.origin[1] + dy * t_ground),
                fire.origin[2] + dz * t_ground,
            )
            for candidate in list(self.players.values()):
                if candidate.user_id == attacker.user_id or candidate.hp <= 0:
                    continue
                if self.mode != "FFA" and candidate.team == attacker.team:
                    continue
                # Closest distance from rocket line-of-flight or ground impact to enemy
                to_c = (
                    candidate.pos[0] - fire.origin[0],
                    (candidate.pos[1] + 0.9) - fire.origin[1],
                    candidate.pos[2] - fire.origin[2],
                )
                proj = max(0.0, min(t_ground, to_c[0] * dx + to_c[1] * dy + to_c[2] * dz))
                closest_pt = (
                    fire.origin[0] + dx * proj,
                    fire.origin[1] + dy * proj,
                    fire.origin[2] + dz * proj,
                )
                d_splash = min(
                    math.dist(candidate.pos, impact),
                    math.dist((candidate.pos[0], candidate.pos[1] + 0.9, candidate.pos[2]), closest_pt),
                )
                if d_splash <= splash_r:
                    dmg = max(25, round(float(spec["damage"]) * (1.0 - (d_splash / splash_r) * 0.82)))
                    candidate.hp = max(0, candidate.hp - dmg)
                    fatal = candidate.hp == 0
                    await self._broadcast(
                        {
                            "t": "hit",
                            "attacker_id": attacker.user_id,
                            "victim_id": candidate.user_id,
                            "hitbox": "TORSO",
                            "dmg": dmg,
                            "fatal": fatal,
                            "hp_remaining": candidate.hp,
                            "origin": list(attacker.pos),
                        }
                    )
                    if fatal:
                        attacker.kills += 1
                        attacker.score += 125
                        candidate.deaths += 1
                        if attacker.team == "TATMADAW":
                            self.tatmadaw_score += 1
                        else:
                            self.eao_score += 1
                        await self._broadcast(
                            {
                                "t": "kill",
                                "killer_callsign": attacker.callsign,
                                "killer_team": attacker.team,
                                "victim_callsign": candidate.callsign,
                                "victim_team": candidate.team,
                                "weapon_id": fire.weapon_id,
                                "headshot": False,
                            }
                        )
            return

        # Lag-compensated rewind (up to 200ms) against enemy hitboxes
        target_ts_ms = time.monotonic() * 1000.0 - 80.0
        best_victim: ConnectedPlayerState | None = None
        best_dist = max_range
        best_region = "TORSO"

        for candidate in self.players.values():
            if candidate.user_id == attacker.user_id or candidate.hp <= 0:
                continue
            if self.mode != "FFA" and candidate.team == attacker.team:
                continue

            rewound_pos, crouched = self._rewind_position(candidate, target_ts_ms)
            hit = _intersect_operator_hitbox(
                fire.origin, (dx, dy, dz), rewound_pos, crouched, best_dist
            )
            if hit is not None:
                best_dist, best_region = hit
                best_victim = candidate

        if best_victim is None:
            return

        eff_range = float(spec["eff_range"])
        falloff = (
            1.0
            if best_dist <= eff_range
            else max(0.45, 1.0 - ((best_dist - eff_range) / max(1.0, max_range - eff_range)) * 0.55)
        )
        mult = (
            float(spec["hs_mult"])
            if best_region == "HEAD"
            else (float(spec["limb_mult"]) if best_region == "LIMB" else 1.0)
        )
        dmg = max(1, round(float(spec["damage"]) * falloff * mult))

        best_victim.hp = max(0, best_victim.hp - dmg)
        fatal = best_victim.hp == 0

        await self._broadcast(
            {
                "t": "hit",
                "attacker_id": attacker.user_id,
                "victim_id": best_victim.user_id,
                "hitbox": best_region,
                "dmg": dmg,
                "fatal": fatal,
                "hp_remaining": best_victim.hp,
                "origin": list(attacker.pos),
            }
        )

        if fatal:
            headshot = best_region == "HEAD"
            attacker.kills += 1
            if headshot:
                attacker.headshots += 1
            attacker.score += 125 if headshot else 100
            best_victim.deaths += 1
            if attacker.team == "TATMADAW":
                self.tatmadaw_score += 1
            else:
                self.eao_score += 1

            await self._broadcast(
                {
                    "t": "kill",
                    "killer_callsign": attacker.callsign,
                    "killer_team": attacker.team,
                    "victim_callsign": best_victim.callsign,
                    "victim_team": best_victim.team,
                    "weapon_id": fire.weapon_id,
                    "headshot": headshot,
                }
            )

            if self.tatmadaw_score >= self.score_limit or self.eao_score >= self.score_limit:
                await self._conclude_match()

    def _rewind_position(
        self, player: ConnectedPlayerState, target_ts_ms: float
    ) -> tuple[tuple[float, float, float], bool]:
        if not player.history:
            return player.pos, player.stance == "CROUCH"
        closest = min(player.history, key=lambda s: abs(s.server_ts_ms - target_ts_ms))
        return closest.pos, closest.crouched

    async def _run_tick_loop(self) -> None:
        dt = 0.05  # 20 Hz Server Tick
        while True:
            await asyncio.sleep(dt)
            async with self.lock:
                if not self.players or self.completed:
                    break
                self.server_tick += 1
                self.timer_sec = max(0.0, self.timer_sec - dt)

                # Update Domination Sectors
                for sec in self.sectors:
                    tat_in = any(
                        p.hp > 0
                        and p.team == "TATMADAW"
                        and math.hypot(p.pos[0] - sec.x, p.pos[2] - sec.z) <= sec.radius
                        for p in self.players.values()
                    )
                    eao_in = any(
                        p.hp > 0
                        and p.team == "EAO"
                        and math.hypot(p.pos[0] - sec.x, p.pos[2] - sec.z) <= sec.radius
                        for p in self.players.values()
                    )
                    if tat_in and not eao_in and sec.owner != "TATMADAW":
                        sec.capture_progress = min(1.0, sec.capture_progress + dt * 0.25)
                        if sec.capture_progress >= 1.0:
                            sec.owner = "TATMADAW"
                            sec.capture_progress = 0.0
                    elif eao_in and not tat_in and sec.owner != "EAO":
                        sec.capture_progress = min(1.0, sec.capture_progress + dt * 0.25)
                        if sec.capture_progress >= 1.0:
                            sec.owner = "EAO"
                            sec.capture_progress = 0.0

                if self.server_tick % 20 == 0 and self.mode == "DOMINATION":
                    for sec in self.sectors:
                        if sec.owner == "TATMADAW":
                            self.tatmadaw_score += 1
                        elif sec.owner == "EAO":
                            self.eao_score += 1

                players_payload = [
                    {
                        "id": p.user_id,
                        "callsign": p.callsign,
                        "team": p.team,
                        "pos": list(p.pos),
                        "vel": list(p.vel),
                        "yaw": p.yaw,
                        "pitch": p.pitch,
                        "stance": p.stance,
                        "hp": p.hp,
                        "weapon_id": p.weapon_id,
                        "ammo_mag": p.ammo_mag,
                        "ammo_reserve": p.ammo_reserve,
                        "kills": p.kills,
                        "deaths": p.deaths,
                        "headshots": p.headshots,
                        "objectives": p.objectives,
                        "score": p.score,
                    }
                    for p in self.players.values()
                ]
                objectives_payload = [
                    {
                        "id": s.id,
                        "label": s.label,
                        "x": s.x,
                        "y": s.y,
                        "z": s.z,
                        "owner": s.owner,
                        "capture_progress": round(s.capture_progress, 3),
                    }
                    for s in self.sectors
                ]

                for recipient in list(self.players.values()):
                    await self._safe_send(
                        recipient.ws,
                        {
                            "t": "snap",
                            "server_tick": self.server_tick,
                            "ack_seq": recipient.last_ack_seq,
                            "clock_ms": round(time.monotonic() * 1000.0),
                            "scores": {"tatmadaw": self.tatmadaw_score, "eao": self.eao_score},
                            "timer_s": int(self.timer_sec),
                            "objectives": objectives_payload,
                            "players": players_payload,
                        },
                    )

                if (
                    self.timer_sec <= 0
                    or self.tatmadaw_score >= self.score_limit
                    or self.eao_score >= self.score_limit
                ):
                    await self._conclude_match()
                    break

    async def _conclude_match(self) -> None:
        if self.completed:
            return
        self.completed = True
        winner_team = "TATMADAW" if self.tatmadaw_score >= self.eao_score else "EAO"
        winner_label = "MYANMAR ARMY" if winner_team == "TATMADAW" else "EAO RESISTANCE"
        winner_text = f"VICTORY // {winner_label}"

        deltas: list[dict[str, int | str]] = []
        for p in self.players.values():
            won = 1 if p.team == winner_team else 0
            xp_gain = 150 + p.kills * 50 + won * 100
            credits_gain = 100 + p.kills * 25 + won * 75
            mmr_delta = 24 if won else -16
            deltas.append(
                {
                    "user_id": p.user_id,
                    "kills": p.kills,
                    "deaths": p.deaths,
                    "headshots": p.headshots,
                    "xp_gain": xp_gain,
                    "credits_gain": credits_gain,
                    "mmr_delta": mmr_delta,
                    "won": won,
                }
            )
            await self._safe_send(
                p.ws,
                {
                    "t": "end",
                    "winner_text": winner_text,
                    "xp_gained": xp_gain,
                    "credits_gained": credits_gain,
                    "mmr_delta": mmr_delta,
                },
            )

        async with AsyncSessionLocal() as session:
            async with session.begin():
                repo = GameRepository(session)
                await repo.atomic_settle_match(
                    self.match_id, datetime.now(timezone.utc), deltas
                )

    async def _broadcast(self, message: dict[str, object]) -> None:
        for p in list(self.players.values()):
            await self._safe_send(p.ws, message)

    async def _safe_send(self, ws: WebSocket, payload: dict[str, object]) -> None:
        try:
            await ws.send_text(json.dumps(payload))
        except Exception:
            pass


def _intersect_operator_hitbox(
    origin: tuple[float, float, float],
    direction: tuple[float, float, float],
    feet_pos: tuple[float, float, float],
    crouched: bool,
    max_dist: float,
) -> tuple[float, str] | None:
    crouch_shift = -0.34 if crouched else 0.0
    # 1. Head sphere (radius = 0.21m)
    head_c = (feet_pos[0], feet_pos[1] + 1.61 + crouch_shift, feet_pos[2])
    oc_x, oc_y, oc_z = origin[0] - head_c[0], origin[1] - head_c[1], origin[2] - head_c[2]
    b = oc_x * direction[0] + oc_y * direction[1] + oc_z * direction[2]
    c = oc_x * oc_x + oc_y * oc_y + oc_z * oc_z - 0.21 * 0.21
    disc = b * b - c
    if disc >= 0.0:
        t = -b - math.sqrt(disc)
        if 0.0 <= t <= max_dist:
            return t, "HEAD"

    # 2. Body cylinder (radius = 0.29m)
    dx, dz = direction[0], direction[2]
    a = dx * dx + dz * dz
    if a > 1e-6:
        ox, oz = origin[0] - feet_pos[0], origin[2] - feet_pos[2]
        cb = 2.0 * (ox * dx + oz * dz)
        cc = ox * ox + oz * oz - 0.29 * 0.29
        cdisc = cb * cb - 4.0 * a * cc
        if cdisc >= 0.0:
            ct = (-cb - math.sqrt(cdisc)) / (2.0 * a)
            if 0.0 <= ct <= max_dist:
                hit_y = origin[1] + direction[1] * ct
                torso_min = feet_pos[1] + 0.88 + crouch_shift * 0.6
                torso_max = feet_pos[1] + 1.48 + crouch_shift
                if torso_min <= hit_y <= torso_max:
                    return ct, "TORSO"
                if feet_pos[1] <= hit_y < torso_min:
                    return ct, "LIMB"
    return None


class AuthoritativeMatchHub:
    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._actors: dict[str, MatchInstanceActor] = {}

    async def get_or_create_actor(
        self, match_id: str, mode: str, score_limit: int
    ) -> MatchInstanceActor:
        async with self._lock:
            actor = self._actors.get(match_id)
            if actor is None:
                actor = MatchInstanceActor(match_id, mode, score_limit)
                self._actors[match_id] = actor
            return actor


match_hub = AuthoritativeMatchHub()
