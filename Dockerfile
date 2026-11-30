# Unified Full-Stack Railway Production Dockerfile
# Builds React + Three.js + Rapier3D frontend and Authoritative Colyseus Node Server,
# and serves Frontend + FastAPI REST (:8000) + Colyseus 30Hz WebSocket Server (:2567)
# behind Nginx on Railway's dynamic $PORT.

FROM node:22-slim AS frontend-builder
WORKDIR /workspace

COPY shared ./shared
COPY frontend/package*.json ./frontend/
RUN npm --prefix frontend ci

COPY frontend ./frontend
RUN npm --prefix frontend run build

FROM node:22-slim AS game-server-builder
WORKDIR /workspace

COPY shared ./shared
COPY game-server/package*.json ./game-server/
RUN npm --prefix game-server ci

COPY game-server ./game-server
RUN npm --prefix game-server run build

FROM python:3.12-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENVIRONMENT=production

RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx \
    && rm -rf /var/lib/apt/lists/* \
    && rm -f /etc/nginx/sites-enabled/default

# Copy Node 22 runtime matching Debian Bookworm glibc
COPY --from=game-server-builder /usr/local/bin/node /usr/local/bin/node

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend/app ./backend/app
COPY --from=frontend-builder /workspace/frontend/dist ./static
COPY --from=game-server-builder /workspace/game-server/dist ./game-server/dist
COPY --from=game-server-builder /workspace/game-server/migrations ./game-server/migrations
COPY --from=game-server-builder /workspace/game-server/package.json ./game-server/package.json
COPY --from=game-server-builder /workspace/game-server/node_modules ./game-server/node_modules
COPY reverse-proxy/railway.nginx.conf.template ./railway.nginx.conf.template
COPY scripts/railway_start.mjs ./scripts/railway_start.mjs

RUN mkdir -p /app/data

EXPOSE 8000

CMD ["node", "/app/scripts/railway_start.mjs"]
