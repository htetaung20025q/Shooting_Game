from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator

WeaponIdLiteral = Literal[
    "ma1_carbine",
    "ak47_kalashnikov",
    "type81_rifle",
    "m4a1_tactical",
    "scar_h_battle",
    "m249_saw",
    "pkm_mg",
    "mp7_pdw",
    "vector_kriss_smg",
    "awm_sniper",
    "svd_marksman",
    "m1014_shotgun",
    "spas12_shotgun",
    "usp45_pistol",
    "glock19_pistol",
    "deagle_50_pistol",
    "rpg7_launcher",
    "carl_gustaf_at",
    "stinger_manpads",
    "m79_launcher",
    "drone_bomber",
]

GameModeLiteral = Literal[
    "CAMPAIGN_MISSION",
    "PRACTICE_RANGE",
    "SOLO_SKIRMISH",
    "TDM",
    "FFA",
    "DOMINATION",
    "CTF",
]

MissionIdLiteral = Literal[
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

MissionDifficultyLiteral = Literal["RECRUIT", "VETERAN", "ELITE"]
MissionRatingLiteral = Literal["S", "A", "B", "C"]

FactionLiteral = Literal["TATMADAW", "EAO"]


class StrictSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RegisterRequestDto(StrictSchema):
    username: str = Field(min_length=3, max_length=24, pattern=r"^[A-Za-z0-9_]+$")
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=8, max_length=128)
    callsign: str = Field(min_length=3, max_length=20, pattern=r"^[A-Za-z0-9_-]+$")

    @field_validator("callsign")
    @classmethod
    def normalize_callsign(cls, v: str) -> str:
        return v.upper()


class LoginRequestDto(StrictSchema):
    username_or_email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class CustomizationDto(StrictSchema):
    visorColor: str
    camoId: str


class CustomizationUpdateDto(StrictSchema):
    visor_color: str = Field(min_length=2, max_length=24, pattern=r"^[a-z0-9_]+$")
    camo_id: str = Field(min_length=2, max_length=32, pattern=r"^[a-z0-9_]+$")


class UnlockWeaponRequestDto(StrictSchema):
    weapon_id: WeaponIdLiteral


class MatchmakeRequestDto(StrictSchema):
    mode: GameModeLiteral
    is_ranked: bool = False
    preferred_faction: FactionLiteral = "EAO"


class JoinRoomRequestDto(StrictSchema):
    preferred_faction: FactionLiteral = "EAO"


class EmptyBodyDto(StrictSchema):
    pass


class UserSummaryDto(StrictSchema):
    id: str
    username: str
    email: str


class PlayerProfileResponseDto(StrictSchema):
    user_id: str
    callsign: str
    level: int
    xp: int
    credits: int
    mmr: int
    rank_tier: str
    kills: int
    deaths: int
    headshots: int
    wins: int
    matches_played: int
    unlocked_weapons: list[WeaponIdLiteral]
    customization: CustomizationDto


class AuthResponseDto(StrictSchema):
    access_token: str
    csrf_token: str
    user: UserSummaryDto
    profile: PlayerProfileResponseDto


class WsTicketResponseDto(StrictSchema):
    ticket: str
    expires_in: int


class RoomSummaryResponseDto(StrictSchema):
    id: str
    room_code: str
    mode: GameModeLiteral
    map_id: str
    is_ranked: bool
    status: Literal["WAITING", "ACTIVE", "COMPLETED", "ABORTED"]
    current_players: int
    max_players: int
    score_limit: int


class LeaderboardEntryResponseDto(StrictSchema):
    rank: int
    callsign: str
    level: int
    mmr: int
    rank_tier: str
    kills: int
    deaths: int
    wins: int


class CompleteMissionRequestDto(StrictSchema):
    mission_id: MissionIdLiteral
    difficulty: MissionDifficultyLiteral
    duration_sec: float = Field(ge=1.0, le=7200.0)
    kills: int = Field(ge=0, le=500)
    headshots: int = Field(ge=0, le=500)
    optional_completed: bool = False
    squad_survived_ratio: float = Field(ge=0.0, le=1.0, default=1.0)


class MissionCompletionRecordResponseDto(StrictSchema):
    mission_id: MissionIdLiteral
    difficulty: MissionDifficultyLiteral
    rating: MissionRatingLiteral
    best_duration_sec: int
    kills: int
    optional_completed: bool
    completions_count: int


class CampaignProgressResponseDto(StrictSchema):
    unlocked_missions: list[MissionIdLiteral]
    completed_missions: list[MissionCompletionRecordResponseDto]


class MissionCompleteResponseDto(StrictSchema):
    xp_awarded: int
    credits_awarded: int
    rating: MissionRatingLiteral
    newly_unlocked_mission: MissionIdLiteral | None
    progress: CampaignProgressResponseDto
    profile: PlayerProfileResponseDto


# WebSocket Client -> Server Packet Validation Schemas
class WsInputPacket(StrictSchema):
    t: Literal["input"]
    seq: int = Field(ge=0)
    client_ts: int
    dt: float = Field(gt=0.0, le=0.25)
    pos: tuple[float, float, float]
    vel: tuple[float, float, float]
    yaw: float
    pitch: float
    stance: Literal["STAND", "CROUCH", "SPRINT"]
    weapon_id: WeaponIdLiteral


class WsFirePacket(StrictSchema):
    t: Literal["fire"]
    seq: int = Field(ge=0)
    shot_id: str = Field(min_length=3, max_length=80)
    client_ts: int
    origin: tuple[float, float, float]
    dir: tuple[float, float, float]
    weapon_id: WeaponIdLiteral
    ads: bool


class WsReloadPacket(StrictSchema):
    t: Literal["reload"]
    weapon_id: WeaponIdLiteral


class WsRespawnPacket(StrictSchema):
    t: Literal["respawn"]


class WsPingPacket(StrictSchema):
    t: Literal["ping"]
    client_ts: int
