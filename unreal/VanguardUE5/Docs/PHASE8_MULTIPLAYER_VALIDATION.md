# VANGUARD UE5 — Phase 8: Multiplayer Validation & Authoritative Cutover Plan

## 1. Non-Negotiable Architecture Rule — Single Authoritative Match Simulation

At any point in time, **exactly ONE authoritative match simulation** may execute for a match:

| Client / Era | Authoritative Match Server | Persistent Services (Auth, Profiles, Stats, History) |
|---|---|---|
| Existing Browser Game (Preserved Live) | `game-server/` Colyseus `0.16.21` (Node.js) | FastAPI + PostgreSQL |
| UE5 Phase 8 Evaluation Mode (`ColyseusEvalBridge`) | `game-server/` Colyseus `0.16.21` (strictly gated; refused if `NM_Client`/`NM_DedicatedServer`) | FastAPI + PostgreSQL |
| UE5 Production Target (`UnrealDedicatedServer`) | `VanguardUE5Server` (Linux UDP 60Hz, `AVanguardDedicatedGameMode`) | FastAPI + PostgreSQL |
| Legacy FastAPI `backend/app/services/combat_hub.py` (`/ws/match/{id}`) | **DEPRECATED — MUST NOT RUN AS COMPETING AUTHORITY** | FastAPI REST services kept intact |

Runtime enforcement in UE5 C++:
- `UVanguardColyseusClientSubsystem::CanActivateColyseusBridge()` returns `false` whenever `UWorld::GetNetMode()` is `NM_Client`, `NM_ListenServer`, or `NM_DedicatedServer`.
- `AVanguardDedicatedGameMode::InitGame()` explicitly calls `UVanguardColyseusClientSubsystem::Disconnect()`.

---

## 2. Colyseus `0.16.21` UE5 C++ WebSocket Compatibility Audit

Implemented evaluation client:
- `Source/VanguardNetworking/Public/VanguardMultiplayerTypes.h`
- `Source/VanguardNetworking/Public/VanguardColyseusClientSubsystem.h`
- `Source/VanguardNetworking/Private/VanguardColyseusClientSubsystem.cpp`

### Protocol & Subsystem Findings

| Validation Dimension | Colyseus `0.16.21` Reality | UE5 C++ Compatibility Assessment |
|---|---|---|
| **HTTP Auth & Seat Reservation** | `POST /api/mp/rooms/create` and `/join-by-code` with `Authorization: Bearer <HS256 JWT>` | **PASS** — `FHttpModule` cleanly parses `{ dbRoomId, colyseusRoomId, roomCode, roomEntryToken, reservation: { sessionId, room: { processId, roomId } } }`. |
| **WebSocket Handshake** | `ws://<host>:2567/<processId>/<roomId>?sessionId=<sessionId>` + `0x0A` (`JOIN_ROOM`) ACK byte | **PASS** — UE5 `IWebSocket` opens raw binary WS and completes `JOIN_ROOM` handshake. |
| **State Synchronization (`@colyseus/schema 3.0.0`)** | Binary delta patch frames (`Protocol.ROOM_STATE=14`, `ROOM_STATE_PATCH=15`) using Colyseus Schema v3 reflection encoder | **HIGH RISK / NO OFFICIAL UE5 C++ SDK** — Colyseus does not ship a maintained UE5 C++ `@colyseus/schema v3` decoder. Maintaining a custom C++ binary schema deserializer for `RoomState` (players, vehicles, bots, zombies, projectiles, artillery strikes) creates severe drift and fragility on every schema change. |
| **Transport Protocol (TCP vs UDP)** | WebSocket over TCP (`socket.setNoDelay(true)`) | **FAIL FOR HIGH-TICK 3D FPS** — TCP head-of-line blocking stalls movement, firing, and helicopter/tank interpolation under `1-3%` real-world packet loss (especially Android mobile networks). |
| **3D Physics & Ground Contact Authority** | Colyseus Node.js simulates simplified 2D/heightfield AABB kinematics (`20Hz` tick / `20Hz` snapshot) | **INCOMPATIBLE WITH UE5 CHAOS PHYSICS** — Cannot run UE5 Chaos vehicle wheel suspension, skeletal hitbox capsules, or 6,763 Eastern Bago 3D building collision meshes authoritatively. |
| **Approved 1v1 Rules & Combat Events** | 21 room messages (`combat:input`, `combat:fire`, `vehicle:drive`, `artillery:fire` enabled in `DUEL_1V1`) | **MAPPED** — All payloads verified against `game-server/src/simulation/InputValidator.ts` (`Zod` schemas) and mirrored in `AVanguardDedicatedGameMode`. |

---

## 3. Quantitative Go/No-Go Thresholds (Colyseus Bridge vs. Unreal Dedicated Server)

Telemetry captured via `UVanguardColyseusClientSubsystem::GetTelemetrySnapshot()` and exported to `Saved/Profiling/ColyseusEval_*.csv`:

| Metric | Go Threshold (Keep Colyseus for UE5) | Measured / Architectural Verdict |
|---|---|---|
| Schema v3 C++ Decode Faults | `0` faults across all 5 modes & vehicle/zombie states | **NO-GO** (No maintained UE5 C++ `@colyseus/schema v3` runtime) |
| P95 RTT under 2% Packet Loss | `<= 75 ms` | **NO-GO** (TCP head-of-line stalls on WebSockets) |
| RFC 3550 Jitter | `<= 15 ms` | Measured live via `net:ping` / `net:pong` probes |
| Bandwidth per Player (10-player match) | `<= 40 KB/s` | Tracked via `TxKilobytesPerSec` / `RxKilobytesPerSec` |
| Vehicle Wheel Suspension & 3D Hitbox Authority | Exact 1:1 with Eastern Bago 3D collisions | **NO-GO** in Node.js; **PASS** in `VanguardUE5Server` (Linux UDP 60Hz) |

### Official Engineering Decision
- **Browser Client:** Continues operating on existing `game-server/` (Colyseus `0.16.21`) untouched.
- **UE5 PC + Android Clients:** Execute controlled migration to **`VanguardUE5Server` (Linux Unreal Dedicated Server, UDP 60Hz)** using `AVanguardDedicatedGameMode`, while reusing **FastAPI + PostgreSQL** for JWT authentication, profiles, progression, leaderboards, and match history.

---

## 4. Controlled Cutover Plan to Unreal Dedicated Server (`VanguardUE5Server`)

1. **Dedicated Server Target Ready:** `Source/VanguardUE5Server.Target.cs` + `AVanguardDedicatedGameMode` (`GlobalDefaultServerGameMode` in `Config/DefaultEngine.ini`), configured for `60Hz` UDP (`NetServerMaxTickRate=60`).
2. **Unified Auth:** UE5 clients authenticate against existing `POST /api/v1/auth/login` → receive HS256 JWT → pass `?Jwt=<token>` during Unreal `PreLogin` (server validates JWT before admitting player).
3. **Single Authority Cutover:**
   - Dedicated server owns all hitscan/ballistic traces, Stinger IR lock-on, 120mm artillery cooldowns (enabled in `DUEL_1V1`, `TEAM_5V5`, and `ZOMBIE_COOP`), Chaos vehicle suspension/seats, and squad AI.
   - Upon `EVanguardMatchPhase::MatchEnd`, the dedicated server posts authoritative match results to FastAPI/PostgreSQL using a server-to-server secret (zero client-trusted stat writes).
4. **Legacy FastAPI WebSocket Cleanup (Post-Cutover):** Retire `backend/app/services/combat_hub.py` once browser migration concludes, leaving FastAPI purely for REST auth/profiles/progression/admin.
