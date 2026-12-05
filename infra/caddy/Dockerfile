# Caddy servindo o Dashboard (SPA estática) e fazendo proxy reverso para API e loja.
#   docker build -f infra/caddy/Dockerfile -t opta-caddy .
FROM node:26-alpine AS dashboard
RUN npm i -g pnpm@12.26.0
WORKDIR /repo
COPY . .
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @opta/shared build \
 && pnpm --filter @opta/dashboard build

FROM caddy:2-alpine
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=dashboard /repo/apps/dashboard/dist /srv/dashboard
