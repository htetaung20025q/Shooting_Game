FROM node:22-alpine AS builder
WORKDIR /workspace

COPY game-server/package*.json ./game-server/
RUN npm --prefix game-server ci

COPY shared ./shared
COPY game-server ./game-server
RUN npm --prefix game-server run build && npm --prefix game-server prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    GAME_SERVER_PORT=2567 \
    MIGRATIONS_DIR=/app/migrations

COPY --from=builder /workspace/game-server/package*.json ./
COPY --from=builder /workspace/game-server/node_modules ./node_modules
COPY --from=builder /workspace/game-server/dist ./dist
COPY --from=builder /workspace/game-server/migrations ./migrations

USER node
EXPOSE 2567

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1:2567/health || exit 1

CMD ["node", "dist/game-server/src/index.js"]
