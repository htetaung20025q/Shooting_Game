FROM node:22-alpine AS builder
WORKDIR /workspace

COPY scripts ./scripts
COPY shared ./shared
COPY frontend/package*.json ./frontend/
RUN npm --prefix frontend ci

COPY frontend ./frontend
RUN python3 --version || apk add --no-cache python3
RUN npm --prefix frontend run assets && npm --prefix frontend run build

FROM nginx:1.27-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /workspace/frontend/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
