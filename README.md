# Opta Commerce

Plataforma de e-commerce multi-loja da Apantech. Loja piloto: **Illuminare**.

## Estrutura

```
apps/
  storefront/   Loja (Next.js)                      http://localhost:3000
  dashboard/    Painel do lojista (React + Vite)    http://localhost:5173
  api/          API (NestJS + Mongoose)             http://localhost:3333  (rotas em /v1, health em /health)
packages/
  shared/       Tipos e regras comuns (ex.: valores em centavos, taxa de 2%)
infra/
  docker-compose.dev.yml    MongoDB (replica set) + Redis para desenvolvimento
  docker-compose.prod.yml   Produção na VPS Hostinger (Caddy + API + loja + Mongo + Redis)
  caddy/                    Caddyfile e imagem que serve o Dashboard
  scripts/                  setup-vps.sh e init-secrets.sh
docs/
```

## Rodando localmente

Requisitos: Node 24+, pnpm (`npm i -g pnpm`) e Docker Desktop.

```bash
pnpm install
pnpm db:up                         # sobe Mongo + Redis
cp apps/api/.env.example apps/api/.env
pnpm dev                           # sobe shared, api, dashboard e loja juntos
```

Ou um app por vez: `pnpm dev:api`, `pnpm dev:dashboard`, `pnpm dev:storefront`.

Verificações: `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Convenções

- Dinheiro sempre em **centavos inteiros** (`Cents` em `@opta/shared`).
- Taxa da plataforma: **2% sobre o bruto**, via split do Asaas (`platformFee`).
- Segredos nunca entram no Git: use os arquivos `*.env.example` como modelo.

## Deploy (VPS Hostinger)

1. Como root, uma única vez: `bash infra/scripts/setup-vps.sh` (Docker, usuário `deploy`, firewall, swap).
2. Como `deploy`: clonar o repositório, `bash infra/scripts/init-secrets.sh`, preencher `infra/.env` e `infra/api.env`.
3. DNS: registros A `dash`, `serv` e `*.serv` (em optacommerce.com.br) apontando para o IP da VPS. Dashboard e API ficam em `dash.optacommerce.com.br` (API em `/v1`; `serv` atende igual), lojas em `<loja>.serv.optacommerce.com.br`.
4. `cd infra && docker compose -f docker-compose.prod.yml --env-file .env up -d --build`

O Caddy emite os certificados HTTPS automaticamente.
