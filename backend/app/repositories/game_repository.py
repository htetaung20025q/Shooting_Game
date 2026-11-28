from datetime import datetime
from sqlalchemy import Integer, cast, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    IdempotencyRecordModel,
    MatchModel,
    MatchParticipantModel,
    MissionCompletionModel,
    PlayerProfileModel,
    RefreshSessionModel,
    UserModel,
    WeaponUnlockModel,
)


class GameRepository:
    """Pure Repository Layer: Parameterized SQLAlchemy 2.0 ORM queries only."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_user_by_username_or_email_or_callsign(
        self, username: str, email: str, callsign: str
    ) -> tuple[UserModel | None, PlayerProfileModel | None]:
        u_res = await self.session.execute(
            select(UserModel).where(or_(UserModel.username == username, UserModel.email == email))
        )
        p_res = await self.session.execute(
            select(PlayerProfileModel).where(PlayerProfileModel.callsign == callsign)
        )
        return u_res.scalar_one_or_none(), p_res.scalar_one_or_none()

    async def find_user_for_login(self, identifier: str) -> UserModel | None:
        res = await self.session.execute(
            select(UserModel).where(
                or_(UserModel.username == identifier, UserModel.email == identifier)
            )
        )
        return res.scalar_one_or_none()

    async def get_user_by_id(self, user_id: str) -> UserModel | None:
        res = await self.session.execute(select(UserModel).where(UserModel.id == user_id))
        return res.scalar_one_or_none()

    async def create_user_with_profile(
        self,
        username: str,
        email: str,
        password_hash: str,
        callsign: str,
        starter_weapons: list[str],
    ) -> tuple[UserModel, PlayerProfileModel]:
        user = UserModel(username=username, email=email, password_hash=password_hash)
        self.session.add(user)
        await self.session.flush()

        profile = PlayerProfileModel(user_id=user.id, callsign=callsign)
        self.session.add(profile)
        for w_id in starter_weapons:
            self.session.add(WeaponUnlockModel(user_id=user.id, weapon_id=w_id))
        await self.session.flush()
        return user, profile

    async def save_refresh_session(
        self, user_id: str, token_hash: str, csrf_secret: str, expires_at: datetime
    ) -> RefreshSessionModel:
        rec = RefreshSessionModel(
            user_id=user_id,
            token_hash=token_hash,
            csrf_secret=csrf_secret,
            expires_at=expires_at,
        )
        self.session.add(rec)
        await self.session.flush()
        return rec

    async def get_profile_and_unlocks(
        self, user_id: str
    ) -> tuple[PlayerProfileModel | None, list[str]]:
        p_res = await self.session.execute(
            select(PlayerProfileModel).where(PlayerProfileModel.user_id == user_id)
        )
        profile = p_res.scalar_one_or_none()
        if profile is None:
            return None, []
        w_res = await self.session.execute(
            select(WeaponUnlockModel.weapon_id).where(WeaponUnlockModel.user_id == user_id)
        )
        weapons = [str(row[0]) for row in w_res.all()]
        return profile, weapons

    async def has_weapon_unlocked(self, user_id: str, weapon_id: str) -> bool:
        res = await self.session.execute(
            select(WeaponUnlockModel.id).where(
                WeaponUnlockModel.user_id == user_id, WeaponUnlockModel.weapon_id == weapon_id
            )
        )
        return res.scalar_one_or_none() is not None

    async def atomic_deduct_credits_and_unlock(
        self, user_id: str, weapon_id: str, cost_credits: int, required_level: int
    ) -> bool:
        """Prevents TOCTOU credit double-spending via atomic conditional UPDATE."""
        upd = await self.session.execute(
            update(PlayerProfileModel)
            .where(
                PlayerProfileModel.user_id == user_id,
                PlayerProfileModel.credits >= cost_credits,
                PlayerProfileModel.level >= required_level,
            )
            .values(credits=PlayerProfileModel.credits - cost_credits)
        )
        if (upd.rowcount or 0) != 1:
            return False
        self.session.add(WeaponUnlockModel(user_id=user_id, weapon_id=weapon_id))
        await self.session.flush()
        return True

    async def update_customization(
        self, user_id: str, visor_color: str, camo_id: str
    ) -> PlayerProfileModel | None:
        await self.session.execute(
            update(PlayerProfileModel)
            .where(PlayerProfileModel.user_id == user_id)
            .values(customization_json={"visorColor": visor_color, "camoId": camo_id})
        )
        res = await self.session.execute(
            select(PlayerProfileModel).where(PlayerProfileModel.user_id == user_id)
        )
        return res.scalar_one_or_none()

    async def fetch_top_leaderboard(self, limit: int = 50) -> list[PlayerProfileModel]:
        res = await self.session.execute(
            select(PlayerProfileModel)
            .order_by(PlayerProfileModel.mmr.desc(), PlayerProfileModel.kills.desc())
            .limit(limit)
        )
        return list(res.scalars().all())

    async def list_open_matches(self) -> list[MatchModel]:
        res = await self.session.execute(
            select(MatchModel)
            .where(MatchModel.status.in_(["WAITING", "ACTIVE"]))
            .order_by(MatchModel.created_at.desc())
            .limit(25)
        )
        return list(res.scalars().all())

    async def find_joinable_match(self, mode: str, is_ranked: bool) -> MatchModel | None:
        res = await self.session.execute(
            select(MatchModel)
            .where(
                MatchModel.mode == mode,
                MatchModel.is_ranked == is_ranked,
                MatchModel.status.in_(["WAITING", "ACTIVE"]),
                MatchModel.current_players < MatchModel.max_players,
            )
            .order_by(MatchModel.created_at.asc())
            .limit(1)
        )
        return res.scalar_one_or_none()

    async def get_match_by_id(self, match_id: str) -> MatchModel | None:
        res = await self.session.execute(select(MatchModel).where(MatchModel.id == match_id))
        return res.scalar_one_or_none()

    async def create_match(
        self, room_code: str, mode: str, is_ranked: bool, max_players: int, score_limit: int
    ) -> MatchModel:
        m = MatchModel(
            room_code=room_code,
            mode=mode,
            is_ranked=is_ranked,
            status="ACTIVE",
            max_players=max_players,
            current_players=0,
            score_limit=score_limit,
        )
        self.session.add(m)
        await self.session.flush()
        return m

    async def get_participant(
        self, match_id: str, user_id: str
    ) -> MatchParticipantModel | None:
        res = await self.session.execute(
            select(MatchParticipantModel).where(
                MatchParticipantModel.match_id == match_id,
                MatchParticipantModel.user_id == user_id,
            )
        )
        return res.scalar_one_or_none()

    async def count_faction_members(self, match_id: str, team: str) -> int:
        res = await self.session.execute(
            select(func.count())
            .select_from(MatchParticipantModel)
            .where(
                MatchParticipantModel.match_id == match_id,
                MatchParticipantModel.team == team,
            )
        )
        return int(res.scalar_one() or 0)

    async def atomic_claim_match_slot(
        self, match_id: str, user_id: str, team: str
    ) -> MatchModel | None:
        """Race-condition proof room capacity claim via atomic conditional UPDATE."""
        existing = await self.get_participant(match_id, user_id)
        if existing is not None:
            return await self.get_match_by_id(match_id)

        upd = await self.session.execute(
            update(MatchModel)
            .where(
                MatchModel.id == match_id,
                MatchModel.status.in_(["WAITING", "ACTIVE"]),
                MatchModel.current_players < MatchModel.max_players,
            )
            .values(current_players=MatchModel.current_players + 1)
        )
        if (upd.rowcount or 0) != 1:
            return None

        self.session.add(MatchParticipantModel(match_id=match_id, user_id=user_id, team=team))
        await self.session.flush()
        return await self.get_match_by_id(match_id)

    async def get_idempotency_record(
        self, user_id: str, key: str
    ) -> IdempotencyRecordModel | None:
        res = await self.session.execute(
            select(IdempotencyRecordModel).where(
                IdempotencyRecordModel.user_id == user_id, IdempotencyRecordModel.key == key
            )
        )
        return res.scalar_one_or_none()

    async def save_idempotency_record(
        self,
        user_id: str,
        key: str,
        endpoint: str,
        response_code: int,
        response_body: dict[str, object],
    ) -> None:
        self.session.add(
            IdempotencyRecordModel(
                user_id=user_id,
                key=key,
                endpoint=endpoint,
                response_code=response_code,
                response_body=response_body,
            )
        )
        await self.session.flush()

    async def list_mission_completions(self, user_id: str) -> list[MissionCompletionModel]:
        res = await self.session.execute(
            select(MissionCompletionModel)
            .where(MissionCompletionModel.user_id == user_id)
            .order_by(MissionCompletionModel.completed_at.asc())
        )
        return list(res.scalars().all())

    async def upsert_mission_completion(
        self,
        user_id: str,
        mission_id: str,
        difficulty: str,
        rating: str,
        duration_sec: int,
        kills: int,
        optional_completed: bool,
    ) -> MissionCompletionModel:
        res = await self.session.execute(
            select(MissionCompletionModel).where(
                MissionCompletionModel.user_id == user_id,
                MissionCompletionModel.mission_id == mission_id,
            )
        )
        existing = res.scalar_one_or_none()
        rank_order = {"S": 4, "A": 3, "B": 2, "C": 1}
        diff_order = {"ELITE": 3, "VETERAN": 2, "RECRUIT": 1}

        if existing is None:
            rec = MissionCompletionModel(
                user_id=user_id,
                mission_id=mission_id,
                difficulty=difficulty,
                rating=rating,
                best_duration_sec=max(1, duration_sec),
                kills=kills,
                optional_completed=optional_completed,
                completions_count=1,
            )
            self.session.add(rec)
            await self.session.flush()
            return rec

        existing.completions_count += 1
        existing.best_duration_sec = min(existing.best_duration_sec, max(1, duration_sec))
        existing.kills = max(existing.kills, kills)
        existing.optional_completed = existing.optional_completed or optional_completed
        if rank_order.get(rating, 1) >= rank_order.get(existing.rating, 1):
            existing.rating = rating
        if diff_order.get(difficulty, 1) >= diff_order.get(existing.difficulty, 1):
            existing.difficulty = difficulty
        await self.session.flush()
        return existing

    async def atomic_grant_mission_rewards(
        self,
        user_id: str,
        xp_gain: int,
        credits_gain: int,
        kills_gain: int,
        headshots_gain: int,
    ) -> None:
        """Atomic conditional reward grant inside ACID transaction (zero TOCTOU lost updates)."""
        await self.session.execute(
            update(PlayerProfileModel)
            .where(PlayerProfileModel.user_id == user_id)
            .values(
                xp=PlayerProfileModel.xp + xp_gain,
                credits=PlayerProfileModel.credits + credits_gain,
                kills=PlayerProfileModel.kills + kills_gain,
                headshots=PlayerProfileModel.headshots + headshots_gain,
                wins=PlayerProfileModel.wins + 1,
                matches_played=PlayerProfileModel.matches_played + 1,
                level=1 + cast((PlayerProfileModel.xp + xp_gain) / 1000, Integer),
            )
        )
        await self.session.flush()

    async def atomic_settle_match(
        self,
        match_id: str,
        ended_at: datetime,
        player_deltas: list[dict[str, int | str]],
    ) -> bool:
        upd = await self.session.execute(
            update(MatchModel)
            .where(MatchModel.id == match_id, MatchModel.status == "ACTIVE")
            .values(status="COMPLETED", ended_at=ended_at)
        )
        if (upd.rowcount or 0) != 1:
            return False

        for d in player_deltas:
            uid = str(d["user_id"])
            kills = int(d["kills"])
            deaths = int(d["deaths"])
            headshots = int(d["headshots"])
            xp_gain = int(d["xp_gain"])
            credits_gain = int(d["credits_gain"])
            mmr_delta = int(d["mmr_delta"])
            won = int(d["won"])
            await self.session.execute(
                update(PlayerProfileModel)
                .where(PlayerProfileModel.user_id == uid)
                .values(
                    kills=PlayerProfileModel.kills + kills,
                    deaths=PlayerProfileModel.deaths + deaths,
                    headshots=PlayerProfileModel.headshots + headshots,
                    xp=PlayerProfileModel.xp + xp_gain,
                    level=1 + (PlayerProfileModel.xp + xp_gain) // 1000,
                    credits=PlayerProfileModel.credits + credits_gain,
                    mmr=PlayerProfileModel.mmr + mmr_delta,
                    wins=PlayerProfileModel.wins + won,
                    matches_played=PlayerProfileModel.matches_played + 1,
                )
            )
        return True
