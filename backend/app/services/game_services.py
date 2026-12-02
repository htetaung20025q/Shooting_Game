import secrets
from datetime import datetime, timedelta, timezone
from typing import cast

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import ticket_store
from app.core.security import (
    create_access_token,
    generate_opaque_secret,
    hash_password,
    sha256_hex,
    verify_password,
)
from app.models.entities import MatchModel, PlayerProfileModel
from app.repositories.game_repository import GameRepository
from app.schemas.dto import (
    AuthResponseDto,
    CampaignProgressResponseDto,
    CompleteMissionRequestDto,
    CustomizationDto,
    FactionLiteral,
    LeaderboardEntryResponseDto,
    LoginRequestDto,
    MatchmakeRequestDto,
    MissionCompleteResponseDto,
    MissionCompletionRecordResponseDto,
    MissionDifficultyLiteral,
    MissionIdLiteral,
    MissionRatingLiteral,
    PlayerProfileResponseDto,
    RegisterRequestDto,
    RoomSummaryResponseDto,
    UserSummaryDto,
    WeaponIdLiteral,
)

STARTER_WEAPONS: list[WeaponIdLiteral] = [
    "ma1_carbine",
    "ak47_kalashnikov",
    "type81_rifle",
    "m4a1_tactical",
    "pkm_mg",
    "mp7_pdw",
    "vector_kriss_smg",
    "svd_marksman",
    "usp45_pistol",
    "glock19_pistol",
    "deagle_50_pistol",
    "rpg7_launcher",
    "carl_gustaf_at",
    "stinger_manpads",
    "m79_launcher",
    "drone_bomber",
]

WEAPON_CATALOG: dict[WeaponIdLiteral, tuple[int, int]] = {
    # weapon_id -> (required_level, unlock_cost_credits)
    "ma1_carbine": (1, 0),
    "ak47_kalashnikov": (1, 0),
    "type81_rifle": (1, 0),
    "m4a1_tactical": (1, 0),
    "scar_h_battle": (1, 450),
    "m249_saw": (1, 600),
    "pkm_mg": (1, 0),
    "mp7_pdw": (1, 0),
    "vector_kriss_smg": (1, 0),
    "usp45_pistol": (1, 0),
    "glock19_pistol": (1, 0),
    "deagle_50_pistol": (1, 0),
    "rpg7_launcher": (1, 0),
    "carl_gustaf_at": (1, 0),
    "stinger_manpads": (1, 0),
    "m79_launcher": (1, 0),
    "drone_bomber": (1, 0),
    "awm_sniper": (1, 500),
    "svd_marksman": (1, 0),
    "m1014_shotgun": (1, 750),
    "spas12_shotgun": (1, 550),
}


def map_profile_dto(
    profile: PlayerProfileModel, unlocked: list[str]
) -> PlayerProfileResponseDto:
    cust = profile.customization_json or {"visorColor": "cyan", "camoId": "urban_slate"}
    return PlayerProfileResponseDto(
        user_id=profile.user_id,
        callsign=profile.callsign,
        level=profile.level,
        xp=profile.xp,
        credits=profile.credits,
        mmr=profile.mmr,
        rank_tier=profile.rank_tier,
        kills=profile.kills,
        deaths=profile.deaths,
        headshots=profile.headshots,
        wins=profile.wins,
        matches_played=profile.matches_played,
        unlocked_weapons=cast(list[WeaponIdLiteral], unlocked),
        customization=CustomizationDto(
            visorColor=str(cust.get("visorColor", "cyan")),
            camoId=str(cust.get("camoId", "urban_slate")),
        ),
    )


def map_room_dto(m: MatchModel) -> RoomSummaryResponseDto:
    return RoomSummaryResponseDto(
        id=m.id,
        room_code=m.room_code,
        mode=cast(RoomSummaryResponseDto.__annotations__["mode"], m.mode),
        map_id=m.map_id,
        is_ranked=m.is_ranked,
        status=cast(RoomSummaryResponseDto.__annotations__["status"], m.status),
        current_players=m.current_players,
        max_players=m.max_players,
        score_limit=m.score_limit,
    )


class AuthService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = GameRepository(session)

    async def register(self, dto: RegisterRequestDto) -> tuple[AuthResponseDto, str]:
        async with self.session.begin():
            existing_u, existing_p = await self.repo.get_user_by_username_or_email_or_callsign(
                dto.username, dto.email.lower(), dto.callsign
            )
            if existing_u is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Username or email already registered",
                )
            if existing_p is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Operator callsign already claimed",
                )

            pw_hash = hash_password(dto.password)
            user, profile = await self.repo.create_user_with_profile(
                username=dto.username,
                email=dto.email.lower(),
                password_hash=pw_hash,
                callsign=dto.callsign,
                starter_weapons=list(STARTER_WEAPONS),
            )

            refresh_raw = generate_opaque_secret()
            csrf_token = generate_opaque_secret()
            await self.repo.save_refresh_session(
                user_id=user.id,
                token_hash=sha256_hex(refresh_raw),
                csrf_secret=csrf_token,
                expires_at=datetime.now(timezone.utc)
                + timedelta(days=settings.refresh_token_expire_days),
            )

            access_token = create_access_token(user.id, user.username, profile.callsign)
            response = AuthResponseDto(
                access_token=access_token,
                csrf_token=csrf_token,
                user=UserSummaryDto(id=user.id, username=user.username, email=user.email),
                profile=map_profile_dto(profile, list(STARTER_WEAPONS)),
            )
            return response, refresh_raw

    async def login(self, dto: LoginRequestDto) -> tuple[AuthResponseDto, str]:
        async with self.session.begin():
            user = await self.repo.find_user_for_login(dto.username_or_email)
            if user is None or not verify_password(dto.password, user.password_hash):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid operator credentials",
                )

            profile, unlocked = await self.repo.get_profile_and_unlocks(user.id)
            if profile is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND, detail="Operator profile missing"
                )

            refresh_raw = generate_opaque_secret()
            csrf_token = generate_opaque_secret()
            await self.repo.save_refresh_session(
                user_id=user.id,
                token_hash=sha256_hex(refresh_raw),
                csrf_secret=csrf_token,
                expires_at=datetime.now(timezone.utc)
                + timedelta(days=settings.refresh_token_expire_days),
            )

            access_token = create_access_token(user.id, user.username, profile.callsign)
            return (
                AuthResponseDto(
                    access_token=access_token,
                    csrf_token=csrf_token,
                    user=UserSummaryDto(id=user.id, username=user.username, email=user.email),
                    profile=map_profile_dto(profile, unlocked),
                ),
                refresh_raw,
            )


class ProgressionService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = GameRepository(session)

    async def get_my_profile(self, user_id: str) -> PlayerProfileResponseDto:
        profile, unlocked = await self.repo.get_profile_and_unlocks(user_id)
        if profile is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile not found")
        return map_profile_dto(profile, unlocked)

    async def unlock_weapon(
        self, user_id: str, weapon_id: WeaponIdLiteral, idempotency_key: str
    ) -> PlayerProfileResponseDto:
        async with self.session.begin():
            cached = await self.repo.get_idempotency_record(user_id, idempotency_key)
            if cached is not None:
                return PlayerProfileResponseDto.model_validate(cached.response_body)

            if await self.repo.has_weapon_unlocked(user_id, weapon_id):
                profile, unlocked = await self.repo.get_profile_and_unlocks(user_id)
                if profile is None:
                    raise HTTPException(status_code=404, detail="Profile not found")
                dto = map_profile_dto(profile, unlocked)
                await self.repo.save_idempotency_record(
                    user_id, idempotency_key, "/progression/unlock-weapon", 200, dto.model_dump()
                )
                return dto

            req_level, cost = WEAPON_CATALOG[weapon_id]
            ok = await self.repo.atomic_deduct_credits_and_unlock(
                user_id=user_id,
                weapon_id=weapon_id,
                cost_credits=cost,
                required_level=req_level,
            )
            if not ok:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Insufficient credits or operator level for weapon unlock",
                )

            profile, unlocked = await self.repo.get_profile_and_unlocks(user_id)
            if profile is None:
                raise HTTPException(status_code=404, detail="Profile not found")
            dto = map_profile_dto(profile, unlocked)
            await self.repo.save_idempotency_record(
                user_id, idempotency_key, "/progression/unlock-weapon", 200, dto.model_dump()
            )
            return dto

    async def update_customization(
        self, user_id: str, visor_color: str, camo_id: str
    ) -> PlayerProfileResponseDto:
        async with self.session.begin():
            profile = await self.repo.update_customization(user_id, visor_color, camo_id)
            if profile is None:
                raise HTTPException(status_code=404, detail="Profile not found")
            _, unlocked = await self.repo.get_profile_and_unlocks(user_id)
            return map_profile_dto(profile, unlocked)

    async def get_leaderboards(self) -> list[LeaderboardEntryResponseDto]:
        rows = await self.repo.fetch_top_leaderboard(50)
        return [
            LeaderboardEntryResponseDto(
                rank=idx + 1,
                callsign=r.callsign,
                level=r.level,
                mmr=r.mmr,
                rank_tier=r.rank_tier,
                kills=r.kills,
                deaths=r.deaths,
                wins=r.wins,
            )
            for idx, r in enumerate(rows)
        ]


class MatchmakingService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = GameRepository(session)

    async def list_rooms(self) -> list[RoomSummaryResponseDto]:
        matches = await self.repo.list_open_matches()
        return [map_room_dto(m) for m in matches]

    async def _resolve_balanced_faction(
        self, match: MatchModel, preferred: FactionLiteral
    ) -> str:
        if match.mode == "FFA":
            return "FFA"
        cap_per_team = max(1, match.max_players // 2)
        pref_count = await self.repo.count_faction_members(match.id, preferred)
        if pref_count < cap_per_team:
            return preferred
        rival = "EAO" if preferred == "TATMADAW" else "TATMADAW"
        return rival

    async def matchmake_or_create(
        self, user_id: str, req: MatchmakeRequestDto, idempotency_key: str
    ) -> RoomSummaryResponseDto:
        queue_lock = ticket_store.get_named_lock(f"mm:{req.mode}:{req.is_ranked}")
        async with queue_lock:
            async with self.session.begin():
                cached = await self.repo.get_idempotency_record(user_id, idempotency_key)
                if cached is not None:
                    return RoomSummaryResponseDto.model_validate(cached.response_body)

                candidate = await self.repo.find_joinable_match(req.mode, req.is_ranked)
                claimed: MatchModel | None = None
                if candidate is not None:
                    team = await self._resolve_balanced_faction(candidate, req.preferred_faction)
                    claimed = await self.repo.atomic_claim_match_slot(candidate.id, user_id, team)

                if claimed is None:
                    room_code = f"LW-{secrets.token_hex(2).upper()}"
                    score_limit = (
                        150 if req.mode == "DOMINATION" else (3 if req.mode == "CTF" else 35)
                    )
                    created = await self.repo.create_match(
                        room_code=room_code,
                        mode=req.mode,
                        is_ranked=req.is_ranked,
                        max_players=8,
                        score_limit=score_limit,
                    )
                    team = "FFA" if req.mode == "FFA" else req.preferred_faction
                    claimed = await self.repo.atomic_claim_match_slot(created.id, user_id, team)
                    if claimed is None:
                        raise HTTPException(status_code=409, detail="Failed to claim created match")

                dto = map_room_dto(claimed)
                await self.repo.save_idempotency_record(
                    user_id, idempotency_key, "/matches/matchmake", 200, dto.model_dump()
                )
                return dto

    async def join_specific_room(
        self,
        user_id: str,
        match_id: str,
        preferred_faction: FactionLiteral,
        idempotency_key: str,
    ) -> RoomSummaryResponseDto:
        async with self.session.begin():
            cached = await self.repo.get_idempotency_record(user_id, idempotency_key)
            if cached is not None:
                return RoomSummaryResponseDto.model_validate(cached.response_body)

            target = await self.repo.get_match_by_id(match_id)
            if target is None:
                raise HTTPException(status_code=404, detail="Match room not found")

            team = await self._resolve_balanced_faction(target, preferred_faction)
            claimed = await self.repo.atomic_claim_match_slot(match_id, user_id, team)
            if claimed is None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Match room is full or no longer joinable",
                )

            dto = map_room_dto(claimed)
            await self.repo.save_idempotency_record(
                user_id, idempotency_key, f"/matches/rooms/{match_id}/join", 200, dto.model_dump()
            )
            return dto


# Canonical Server-Side Campaign Unlock Chain & Reward Specs
# (mission_id -> (prereq_mission_id, base_xp, base_credits, optional_bonus_credits, par_sec))
CAMPAIGN_MISSION_ORDER: list[MissionIdLiteral] = [
    "op_01_river_outpost",
    "op_02_bridge_defense",
    "op_03_valley_sweep",
    "op_04_village_rescue",
    "op_05_convoy_escort",
    "op_06_ruins_survival",
    "op_07_valley_ambush",
    "op_08_village_civilian_rescue",
    "op_09_hilltop_assault",
    "op_10_town_capture",
    "op_11_ridge_sniper_overwatch",
    "op_12_motorcade_assassination",
]

CAMPAIGN_MISSION_SPECS: dict[
    MissionIdLiteral, tuple[MissionIdLiteral | None, int, int, int, int]
] = {
    "op_01_river_outpost": (None, 400, 320, 150, 240),
    "op_02_bridge_defense": ("op_01_river_outpost", 500, 380, 175, 260),
    "op_03_valley_sweep": ("op_02_bridge_defense", 580, 440, 200, 300),
    "op_04_village_rescue": ("op_03_valley_sweep", 650, 500, 225, 270),
    "op_05_convoy_escort": ("op_04_village_rescue", 720, 560, 250, 280),
    "op_06_ruins_survival": ("op_05_convoy_escort", 850, 680, 300, 180),
    "op_07_valley_ambush": (None, 760, 620, 260, 260),
    "op_08_village_civilian_rescue": (None, 800, 660, 280, 280),
    "op_09_hilltop_assault": (None, 880, 720, 320, 300),
    "op_10_town_capture": (None, 1050, 900, 400, 360),
    "op_11_ridge_sniper_overwatch": ("op_07_valley_ambush", 920, 780, 340, 260),
    "op_12_motorcade_assassination": ("op_09_hilltop_assault", 1020, 880, 380, 270),
}

DIFFICULTY_REWARD_MULT: dict[MissionDifficultyLiteral, float] = {
    "RECRUIT": 1.0,
    "VETERAN": 1.25,
    "ELITE": 1.55,
}


class CampaignService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = GameRepository(session)

    def _build_progress_dto(
        self, rows: list[object]
    ) -> tuple[CampaignProgressResponseDto, set[str]]:
        from app.models.entities import MissionCompletionModel

        typed_rows = [cast(MissionCompletionModel, r) for r in rows]
        completed_ids = {r.mission_id for r in typed_rows}

        unlocked: list[MissionIdLiteral] = []
        for m_id in CAMPAIGN_MISSION_ORDER:
            prereq = CAMPAIGN_MISSION_SPECS[m_id][0]
            if prereq is None or prereq in completed_ids:
                unlocked.append(m_id)

        records = [
            MissionCompletionRecordResponseDto(
                mission_id=cast(MissionIdLiteral, r.mission_id),
                difficulty=cast(MissionDifficultyLiteral, r.difficulty),
                rating=cast(MissionRatingLiteral, r.rating),
                best_duration_sec=r.best_duration_sec,
                kills=r.kills,
                optional_completed=r.optional_completed,
                completions_count=r.completions_count,
            )
            for r in typed_rows
            if r.mission_id in CAMPAIGN_MISSION_SPECS
        ]
        return (
            CampaignProgressResponseDto(
                unlocked_missions=unlocked,
                completed_missions=records,
            ),
            completed_ids,
        )

    async def get_campaign_progress(self, user_id: str) -> CampaignProgressResponseDto:
        rows = await self.repo.list_mission_completions(user_id)
        progress_dto, _ = self._build_progress_dto(list(rows))
        return progress_dto

    async def complete_mission(
        self,
        user_id: str,
        req: CompleteMissionRequestDto,
        idempotency_key: str,
    ) -> MissionCompleteResponseDto:
        async with self.session.begin():
            cached = await self.repo.get_idempotency_record(user_id, idempotency_key)
            if cached is not None:
                return MissionCompleteResponseDto.model_validate(cached.response_body)

            existing_rows = await self.repo.list_mission_completions(user_id)
            prev_progress, prev_completed_ids = self._build_progress_dto(list(existing_rows))

            prereq_id, base_xp, base_cr, opt_bonus_cr, par_sec = CAMPAIGN_MISSION_SPECS[
                req.mission_id
            ]
            if prereq_id is not None and prereq_id not in prev_completed_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Mission {req.mission_id} is locked until {prereq_id} is completed",
                )

            score_pts = 0
            if req.duration_sec <= par_sec:
                score_pts += 2
            elif req.duration_sec <= par_sec * 1.45:
                score_pts += 1
            if req.optional_completed:
                score_pts += 2
            if req.squad_survived_ratio >= 0.99:
                score_pts += 1

            rating: MissionRatingLiteral = (
                "S"
                if score_pts >= 4
                else ("A" if score_pts >= 3 else ("B" if score_pts >= 1 else "C"))
            )

            mult = DIFFICULTY_REWARD_MULT[req.difficulty]
            xp_awarded = int(round((base_xp + req.kills * 15) * mult))
            credits_awarded = int(
                round((base_cr + (opt_bonus_cr if req.optional_completed else 0)) * mult)
            )

            await self.repo.upsert_mission_completion(
                user_id=user_id,
                mission_id=req.mission_id,
                difficulty=req.difficulty,
                rating=rating,
                duration_sec=int(round(req.duration_sec)),
                kills=req.kills,
                optional_completed=req.optional_completed,
            )
            await self.repo.atomic_grant_mission_rewards(
                user_id=user_id,
                xp_gain=xp_awarded,
                credits_gain=credits_awarded,
                kills_gain=req.kills,
                headshots_gain=min(req.kills, req.headshots),
            )

            updated_rows = await self.repo.list_mission_completions(user_id)
            new_progress, _ = self._build_progress_dto(list(updated_rows))

            prev_unlocked_set = set(prev_progress.unlocked_missions)
            newly_unlocked: MissionIdLiteral | None = next(
                (m for m in new_progress.unlocked_missions if m not in prev_unlocked_set),
                None,
            )

            profile, unlocked_weapons = await self.repo.get_profile_and_unlocks(user_id)
            if profile is None:
                raise HTTPException(status_code=404, detail="Operator profile not found")

            resp_dto = MissionCompleteResponseDto(
                xp_awarded=xp_awarded,
                credits_awarded=credits_awarded,
                rating=rating,
                newly_unlocked_mission=newly_unlocked,
                progress=new_progress,
                profile=map_profile_dto(profile, unlocked_weapons),
            )
            await self.repo.save_idempotency_record(
                user_id,
                idempotency_key,
                "/missions/complete",
                200,
                resp_dto.model_dump(),
            )
            return resp_dto
