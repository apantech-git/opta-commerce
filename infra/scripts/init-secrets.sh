#!/usr/bin/env bash
# Gera o keyfile do replica set do Mongo e cria .env/api.env a partir dos exemplos,
# com senhas aleatórias. Rodar na VPS: bash infra/scripts/init-secrets.sh
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p secrets
if [ ! -f secrets/mongo-keyfile ]; then
  openssl rand -base64 756 > secrets/mongo-keyfile
  chmod 400 secrets/mongo-keyfile
  # O mongod roda com uid 999 dentro do container. O usuário deploy não tem
  # senha de sudo; se falhar, rode como root: chown 999:999 infra/secrets/mongo-keyfile
  sudo -n chown 999:999 secrets/mongo-keyfile || echo "ATENÇÃO: rode como root: chown 999:999 $(pwd)/secrets/mongo-keyfile"
  echo "keyfile criado em infra/secrets/mongo-keyfile"
fi

if [ ! -f .env ]; then
  cp .env.example .env
  MONGO_PW="$(openssl rand -hex 24)"
  REDIS_PW="$(openssl rand -hex 24)"
  sed -i "s|^MONGO_PASSWORD=.*|MONGO_PASSWORD=${MONGO_PW}|" .env
  sed -i "s|^REDIS_PASSWORD=.*|REDIS_PASSWORD=${REDIS_PW}|" .env
  chmod 600 .env
  echo ".env criado com senhas aleatórias (preencha ACME_EMAIL e os domínios)"
fi

if [ ! -f api.env ]; then
  cp api.env.example api.env
  chmod 600 api.env
  echo "api.env criado (preencha as chaves Asaas e Melhor Envio)"
fi

# Chave que assina os tokens de acesso da API (também para api.env que já existia).
if ! grep -qE '^JWT_SECRET=.{32,}' api.env; then
  JWT="$(openssl rand -base64 48 | tr -d '\n')"
  if grep -q '^JWT_SECRET=' api.env; then
    sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${JWT}|" api.env
  else
    printf '\nJWT_SECRET=%s\n' "$JWT" >> api.env
  fi
  echo "JWT_SECRET gerado em api.env"
fi
