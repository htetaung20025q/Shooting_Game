# VANGUARD // MYANMAR FOREST WARFARE — 3D Browser Tactical FPS

A full-stack 3D Tactical First-Person Shooter built with **React + TypeScript + Three.js + Rapier3D WASM** on the frontend and an authoritative **FastAPI + SQLAlchemy 2.x + PostgreSQL + Redis + 20 Hz WebSocket** backend.

## Key Features

- **Bago Yoma 360m × 360m Rainforest Valley:** Buttress Dipterocarp forest, winding river, North & South wooden bridges, Teak-Stilt Village, Fortified Forward Camp, Ancient Brick Ruins, war-torn shell craters, and waving Myanmar Army / EAO faction flags.
- **Bilingual (`English / မြန်မာ`) Tactical Campaign:** 6 progressive operations including **`နယ်မြေရှင်းလင်းရေး`** (Area Clearance), Outpost Capture, Bridge Defense, Hostage Rescue, Convoy Escort, and Ruins Last Stand — with animated step-by-step map arrows and an interactive **`[M]` Full-Screen Tactical Command Map**.
- **14 Articulated PBR Weapons + Optical Scopes + EAO Bomber Drone:** Magazine removal/insertion reload animations, precision scopes (`AWM`, `SVD`, `RPG-7`, `M4A1`, `M249`, `MP7`), and 20v20 permadeath squad warfare.
- **3-Tier Authoritative Backend (`backend/app/`):** Strict `routers/` → `services/` → `repositories/` separation, ACID transactions, `Idempotency-Key` deduplication, single-use WebSocket tickets, and persistent campaign/leaderboard progression.

---

## Deploying to Railway (`railway.app`)

### Option 1 — Single-Service Full-Stack Deploy (Recommended)
The root `Dockerfile` and `railway.json` build the React + Three.js frontend and serve it together with the FastAPI REST API and WebSocket hub on Railway's dynamic `$PORT`.

1. Push this repository to GitHub.
2. In **Railway**, click **New Project → Deploy from GitHub Repo** and select this repository.
3. Railway automatically detects [railway.json](railway.json) and the root [Dockerfile](Dockerfile) (healthcheck: `/health`).
4. Click **+ New → Database → Add PostgreSQL** (and optionally **Add Redis**).
5. Open your Web Service → **Variables** and set:
   - `ENVIRONMENT=production`
   - `COOKIE_SECURE=true`
   - `JWT_SECRET_KEY=<generate a 48+ char random secret>`
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}` *(automatically converted from `postgresql://` to `postgresql+asyncpg://`)*
   - `REDIS_URL=${{Redis.REDIS_URL}}` *(optional — falls back cleanly to in-memory lock store if omitted)*
6. Under **Settings → Networking**, click **Generate Domain** (`https://<your-app>.up.railway.app`). `RAILWAY_PUBLIC_DOMAIN` is automatically trusted for CORS and WebSockets (`wss://`).

### Option 2 — Local Development
```bash
# Start FastAPI Authoritative Server (port 8000)
cd backend && ./.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# Start Vite Frontend (port 5173)
npm --prefix frontend run dev
```

### Option 3 — Local Docker Compose
```bash
docker compose up --build
```
