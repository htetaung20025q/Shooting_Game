import json

from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Query,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal, get_db_session, ticket_store
from app.core.security import (
    AuthenticatedPrincipal,
    generate_opaque_secret,
    get_current_principal,
)
from app.repositories.game_repository import GameRepository
from app.schemas.dto import (
    AuthResponseDto,
    CampaignProgressResponseDto,
    CompleteMissionRequestDto,
    CustomizationUpdateDto,
    JoinRoomRequestDto,
    LeaderboardEntryResponseDto,
    LoginRequestDto,
    MatchmakeRequestDto,
    MissionCompleteResponseDto,
    PlayerProfileResponseDto,
    RegisterRequestDto,
    RoomSummaryResponseDto,
    UnlockWeaponRequestDto,
    WsTicketResponseDto,
)
from app.services.combat_hub import match_hub
from app.services.game_services import (
    AuthService,
    CampaignService,
    MatchmakingService,
    ProgressionService,
)

api_router = APIRouter(prefix="/api/v1")
ws_router = APIRouter()


def _require_idempotency_key(
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> str:
    if not idempotency_key or len(idempotency_key) < 8 or len(idempotency_key) > 64:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Valid Idempotency-Key header (8-64 chars) is required",
        )
    return idempotency_key


def _set_refresh_cookie(response: Response, refresh_token: str) -> None:
    response.set_cookie(
        key="vanguard_refresh",
        value=refresh_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        max_age=settings.refresh_token_expire_days * 86400,
        path="/api/v1/auth",
    )


@api_router.get("/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "vanguard-authoritative-backend"}


@api_router.post("/auth/register", response_model=AuthResponseDto, status_code=201)
async def register_operator(
    dto: RegisterRequestDto,
    response: Response,
    session: AsyncSession = Depends(get_db_session),
) -> AuthResponseDto:
    auth_res, refresh_raw = await AuthService(session).register(dto)
    _set_refresh_cookie(response, refresh_raw)
    return auth_res


@api_router.post("/auth/login", response_model=AuthResponseDto)
async def login_operator(
    dto: LoginRequestDto,
    response: Response,
    session: AsyncSession = Depends(get_db_session),
) -> AuthResponseDto:
    auth_res, refresh_raw = await AuthService(session).login(dto)
    _set_refresh_cookie(response, refresh_raw)
    return auth_res


@api_router.post("/auth/ws-ticket", response_model=WsTicketResponseDto)
async def issue_ws_ticket(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
) -> WsTicketResponseDto:
    ticket = generate_opaque_secret()
    payload = json.dumps(
        {"user_id": principal.user_id, "callsign": principal.callsign}
    )
    await ticket_store.store_single_use_ticket(ticket, payload, ttl_sec=30)
    return WsTicketResponseDto(ticket=ticket, expires_in=30)


@api_router.get("/profiles/me", response_model=PlayerProfileResponseDto)
async def get_my_profile(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_db_session),
) -> PlayerProfileResponseDto:
    return await ProgressionService(session).get_my_profile(principal.user_id)


@api_router.patch("/profiles/me/customization", response_model=PlayerProfileResponseDto)
async def update_my_customization(
    dto: CustomizationUpdateDto,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_db_session),
) -> PlayerProfileResponseDto:
    return await ProgressionService(session).update_customization(
        principal.user_id, dto.visor_color, dto.camo_id
    )


@api_router.post("/progression/unlock-weapon", response_model=PlayerProfileResponseDto)
async def unlock_weapon(
    dto: UnlockWeaponRequestDto,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    idempotency_key: str = Depends(_require_idempotency_key),
    session: AsyncSession = Depends(get_db_session),
) -> PlayerProfileResponseDto:
    return await ProgressionService(session).unlock_weapon(
        principal.user_id, dto.weapon_id, idempotency_key
    )


@api_router.get("/leaderboards", response_model=list[LeaderboardEntryResponseDto])
async def get_leaderboards(
    session: AsyncSession = Depends(get_db_session),
) -> list[LeaderboardEntryResponseDto]:
    return await ProgressionService(session).get_leaderboards()


@api_router.get("/missions/progress", response_model=CampaignProgressResponseDto)
async def get_mission_progress(
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_db_session),
) -> CampaignProgressResponseDto:
    return await CampaignService(session).get_campaign_progress(principal.user_id)


@api_router.post("/missions/complete", response_model=MissionCompleteResponseDto)
async def complete_tactical_mission(
    dto: CompleteMissionRequestDto,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    idempotency_key: str = Depends(_require_idempotency_key),
    session: AsyncSession = Depends(get_db_session),
) -> MissionCompleteResponseDto:
    return await CampaignService(session).complete_mission(
        principal.user_id, dto, idempotency_key
    )


@api_router.get("/matches/rooms", response_model=list[RoomSummaryResponseDto])
async def list_rooms(
    session: AsyncSession = Depends(get_db_session),
) -> list[RoomSummaryResponseDto]:
    return await MatchmakingService(session).list_rooms()


@api_router.post("/matches/matchmake", response_model=RoomSummaryResponseDto)
async def matchmake_room(
    dto: MatchmakeRequestDto,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    idempotency_key: str = Depends(_require_idempotency_key),
    session: AsyncSession = Depends(get_db_session),
) -> RoomSummaryResponseDto:
    return await MatchmakingService(session).matchmake_or_create(
        principal.user_id, dto, idempotency_key
    )


@api_router.post("/matches/rooms/{room_id}/join", response_model=RoomSummaryResponseDto)
async def join_room(
    room_id: str,
    dto: JoinRoomRequestDto = JoinRoomRequestDto(),
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    idempotency_key: str = Depends(_require_idempotency_key),
    session: AsyncSession = Depends(get_db_session),
) -> RoomSummaryResponseDto:
    return await MatchmakingService(session).join_specific_room(
        principal.user_id, room_id, dto.preferred_faction, idempotency_key
    )


@ws_router.websocket("/ws/match/{match_id}")
async def match_websocket_endpoint(
    websocket: WebSocket,
    match_id: str,
    ticket: str = Query(...),
) -> None:
    ticket_json = await ticket_store.consume_single_use_ticket(ticket)
    if ticket_json is None:
        await websocket.close(code=4401)
        return

    ident = json.loads(ticket_json)
    user_id = str(ident["user_id"])
    callsign = str(ident["callsign"])

    # Verify BOLA / Room Membership in database before upgrading WebSocket
    async with AsyncSessionLocal() as session:
        repo = GameRepository(session)
        match = await repo.get_match_by_id(match_id)
        participant = await repo.get_participant(match_id, user_id)
        if match is None or participant is None:
            await websocket.close(code=4403)
            return
        mode = match.mode
        score_limit = match.score_limit
        team = participant.team

    await websocket.accept()
    actor = await match_hub.get_or_create_actor(match_id, mode, score_limit)
    await actor.add_player(user_id=user_id, callsign=callsign, team=team, ws=websocket)

    try:
        while True:
            raw_text = await websocket.receive_text()
            if len(raw_text) > 4096:
                continue
            try:
                data = json.loads(raw_text)
                if isinstance(data, dict):
                    await actor.handle_raw_packet(user_id, data)
            except Exception:
                continue
    except WebSocketDisconnect:
        pass
    finally:
        await actor.remove_player(user_id)
