# VANGUARD UE5 — Phase 7: Backend Integration & API Contract Specification

## 1. Architecture Principle — Zero Duplicated Backend Services

The Unreal Engine 5 client integrates directly with the **existing FastAPI + PostgreSQL backend** (`backend/`) and the **persistent multiplayer stats endpoint** (`game-server/src/http/createHttpApp.ts`).

- **No microservices added.**
- **No backend business logic duplicated** in UE5 C++ (XP curves, credit unlocks, mission unlock progression, rank tier computation, and idempotency keys remain strictly authoritative in FastAPI + PostgreSQL).
- **Existing browser client remains 100% operational** against the same API endpoints and database tables.
- **Note on Next.js Admin Dashboard:** Confirmed absent in this repository during Phase 1 Audit; when/if added later, it reads the same PostgreSQL tables and FastAPI admin endpoints with zero UE5 client changes.

---

## 2. UE5 C++ Integration Layer (`VanguardNetworking` Module)

| File | Responsibility |
|---|---|
| `Source/VanguardNetworking/Public/VanguardBackendTypes.h` | Strongly-typed Blueprint-exposed USTRUCT DTOs (`FVanguardPlayerProfileDto`, `FVanguardLeaderboardEntryDto`, `FVanguardMissionCompletionRequest`, `FVanguardMpStatisticsDto`) |
| `Source/VanguardNetworking/Public/VanguardBackendSubsystem.h` | `UVanguardBackendSubsystem` (`UGameInstanceSubsystem`) exposing async Blueprint/C++ API calls and multicast delegates |
| `Source/VanguardNetworking/Private/VanguardBackendSubsystem.cpp` | `FHttpModule` JSON client with strict `StrictSchema` (`extra="forbid"`) payload matching, `Authorization: Bearer <JWT>`, and RFC-4122 `Idempotency-Key` headers |

### Configuration (`Config/DefaultEngine.ini`)
```ini
[VanguardBackend]
FastApiBaseUrl=http://127.0.0.1:8000/api/v1
ColyseusHttpBaseUrl=http://127.0.0.1:2567/api/mp
```

---

## 3. Verified Endpoint & Schema Contracts

Every FastAPI request schema inherits from `StrictSchema` (`ConfigDict(extra="forbid")`), so extra or misspelled fields trigger HTTP `422`. All request/response keys below are verified against `backend/app/schemas/dto.py` and `game-server/src/db/repositories/PlayerRepository.ts`.

| UE5 C++ Method | HTTP Method & Path | Auth | Idempotency-Key | Request JSON Keys | Response Mapping |
|---|---|---|---|---|---|
| `RegisterOperator` | `POST /api/v1/auth/register` | Public | No | `username`, `email`, `password`, `callsign` | `access_token` → `CachedBearerJwt` + `GI->AccessTokenJwt`; `profile` → `FVanguardPlayerProfileDto` |
| `LoginOperator` | `POST /api/v1/auth/login` | Public | No | `username_or_email`, `password` | `access_token` + `profile` → `OnAuthComplete` |
| `LogoutClearSession` | Client-side token purge | — | — | — | Clears `CachedBearerJwt`, `GI->AccessTokenJwt`, `GI->PlayerUserId` |
| `FetchMyProfile` | `GET /api/v1/profiles/me` | Bearer JWT | No | — | `PlayerProfileResponseDto` (`customization.visorColor`, `customization.camoId`, `unlocked_weapons`) |
| `UpdateCustomization` | `PATCH /api/v1/profiles/me/customization` | Bearer JWT | No | `visor_color`, `camo_id` | Updated `PlayerProfileResponseDto` |
| `UnlockWeaponIdempotent` | `POST /api/v1/progression/unlock-weapon` | Bearer JWT | **Yes** (UUIDv4) | `weapon_id` (21 valid `WeaponIdLiteral` IDs incl. `stinger_manpads`) | Updated `PlayerProfileResponseDto` |
| `FetchLeaderboards` | `GET /api/v1/leaderboards` | Public | No | — | `TArray<FVanguardLeaderboardEntryDto>` |
| `FetchMissionProgress` | `GET /api/v1/missions/progress` | Bearer JWT | No | — | `CampaignProgressResponseDto` JSON payload |
| `SubmitMissionCompletion` | `POST /api/v1/missions/complete` | Bearer JWT | **Yes** (UUIDv4) | `mission_id`, `difficulty` (`RECRUIT` \| `VETERAN` \| `ELITE`), `duration_sec` (`1..7200`), `kills` (`0..500`), `headshots` (`0..500`), `optional_completed`, `squad_survived_ratio` (`0..1`) | `MissionCompleteResponseDto` JSON payload |
| `FetchMpStatsAndMatchHistory` | `GET /api/mp/players/me/stats` | Bearer JWT (shared HS256 secret) | No | — | `statistics` (`duelWins`, `duelLosses`, `teamWins`, `teamLosses`, `totalKills`, `totalDeaths`, `totalMatches`, `zombieKills`, `citiesLiberated`) + raw `history` & `zombieProgress` JSON |

---

## 4. Security & Concurrency Guarantees

1. **Zero-Trust Auth Hygiene:** Native UE5 desktop/Android clients authenticate via stateless `Authorization: Bearer <HS256 JWT>` (stored in memory on `UVanguardBackendSubsystem` + `UVanguardGameInstance`, never written in plaintext to logs).
2. **Idempotent Mutations:** `UnlockWeaponIdempotent` and `SubmitMissionCompletion` attach a unique 36-char UUIDv4 `Idempotency-Key` header (`FGuid::NewGuid().ToString(EGuidFormats::DigitsWithHyphens)`), matching FastAPI's `8..64` character idempotency enforcement (`idempotency_keys` table).
3. **Strict Boundary Clamping:** Numeric mission metrics (`duration_sec`, `kills`, `headshots`, `squad_survived_ratio`) are clamped in C++ before serialization and re-validated server-side by Pydantic `StrictSchema`.
4. **Error Hygiene:** Only sanitized HTTP status summaries are surfaced to Blueprint delegates; raw server stack traces are never expected or exposed.
