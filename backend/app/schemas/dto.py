from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator

WeaponIdLiteral = Literal[
    "ma1_carbine",
    "ak47_kalashnikov",
    "m4a1_tactical",
    "m249_saw",
    "pkm_mg",
    "mp7_pdw",
    "awm_sniper",
    "svd_marksman",
    "m1014_shotgun",
    "usp45_pistol",
    "glock19_pistol",
    "rpg7_launcher",
    "m79_launcher",
]

GameModeLiteral = Literal[
    "PRACTICE_RANGE",
    "SOLO_SKIRMISH",
    "TDM",
    "FFA",
    "DOMINATION",
    "CTF",
]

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
