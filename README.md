# VANGUARD // SECTOR ZERO — AAA 3D Browser First-Person Shooter

A full-stack, modern urban tactical 3D First-Person Shooter running natively in modern desktop WebGL2 browsers, built with **React + TypeScript + Three.js / React Three Fiber + Rapier3D WASM Physics** on the frontend and an authoritative **FastAPI + SQLAlchemy 2.x + PostgreSQL + Redis + WebSocket** backend.

## Architecture Overview

- **Decoupled 3D Simulation Core (`frontend/src/engine/`)**:
  - **Renderer & Shaders (`renderer/`)**: ACES Filmic PBR pipeline, PMREM environment IBL, 2-level `THREE.LOD`, frustum culling, `ObjectPool` recycling for decals/casings/tracers/debris, custom GLSL volumetric smoke, starburst muzzle flashes, and atmospheric sky dome, plus **Low / Medium / High / Ultra** graphics presets.
  - **Offline CAD `.glb` & PBR Asset Compiler (`scripts/build_glb_assets.mjs`)**: Generates 11 multi-node articulated GLTF 2.0 Binary (`.glb`) 3D models (`m4a1_tactical.glb`, `mp7_pdw.glb`, `awm_sniper.glb`, `m1014_shotgun.glb`, `usp45_pistol.glb`, `tactical_operator.glb`, `apc_vehicle.glb`, `shipping_container.glb`, `jersey_barrier.glb`, `destructible_crate.glb`, `explosive_barrel.glb`) and 15 tileable PBR Albedo/Normal/Roughness PNG textures.
  - **Physics & Controller (`physics/`, `player/`, `camera/`)**: Fixed `60 Hz` Rapier3D WASM world, swept kinematic capsule with stair auto-stepping (`12`-step multi-story Command HQ & Warehouse catwalk), smooth acceleration/friction, stamina sprint, crouch height transition, jump + landing spring, figure-8 head-bob, and true 3D optical `ADS_Anchor` sight alignment.
  - **Combat & Enemy AI (`combat/`, `ai/`)**: 3-zone analytical ray-hitbox detection (`HEAD`, `TORSO`, `LIMB`), destructible crates & chain-reaction AOE explosive barrels, and structured state-machine AI (`PATROL -> INVESTIGATE -> SEEK_COVER -> ATTACK -> RELOAD -> DEAD`) with line-of-sight raycasts and acoustic gunfire/footstep perception.
  - **Spatial Web Audio (`audio/`, `scripts/build_audio_assets.py`)**: 21 synthesized `44.1kHz` `.wav` assets, 3D HRTF `PannerNode` attenuation, and roof-raycast **Indoor vs. Outdoor** convolution reverb switching.
- **3-Tier Authoritative Backend (`backend/app/`)**:
  - `routers/` (HTTP & WS boundary validation) $\rightarrow$ `services/` (Auth, Progression, Matchmaking, `20 Hz` lag-compensated `AuthoritativeMatchHub`) $\rightarrow$ `repositories/` & `models/` (SQLAlchemy 2.x ACID transactions, atomic conditional updates preventing credit/capacity race conditions, `Idempotency-Key` deduplication, single-use WS tickets).

## Quick Start

### 1. Local Development
```bash
# Compile 3D GLB models, PBR maps, and WAV audio
npm --prefix frontend run assets

# Start FastAPI Authoritative Server (port 8000)
cd backend && ./.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# Start Vite Frontend (port 5173)
npm --prefix frontend run dev
```

### 2. Production Container Deployment
```bash
docker compose up --build
```
