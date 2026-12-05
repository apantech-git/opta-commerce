#!/usr/bin/env bash
# Preparação inicial da VPS (Ubuntu 24.04, Hostinger). Rodar como root, uma vez:
#   scp infra/scripts/setup-vps.sh root@<ip-da-vps>:/root/
#   ssh root@<ip-da-vps> "bash /root/setup-vps.sh"
set -euo pipefail

DEPLOY_USER="${DEPLOY_USER:-deploy}"

echo "==> Atualizando pacotes"
apt-get update -y && apt-get upgrade -y
apt-get install -y ca-certificates curl git ufw fail2ban unattended-upgrades openssl

echo "==> Instalando Docker (script oficial)"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

echo "==> Criando usuário ${DEPLOY_USER}"
if ! id "${DEPLOY_USER}" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "${DEPLOY_USER}"
fi
usermod -aG docker,sudo "${DEPLOY_USER}"
mkdir -p "/home/${DEPLOY_USER}/.ssh"
if [ -f /root/.ssh/authorized_keys ]; then
  cp /root/.ssh/authorized_keys "/home/${DEPLOY_USER}/.ssh/authorized_keys"
fi
chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "/home/${DEPLOY_USER}/.ssh"
chmod 700 "/home/${DEPLOY_USER}/.ssh"
chmod 600 "/home/${DEPLOY_USER}/.ssh/authorized_keys" 2>/dev/null || true

echo "==> Firewall: só SSH, HTTP e HTTPS"
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "==> Atualizações de segurança automáticas"
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "==> Swap de 2 GB (ajuda nos builds do Next.js)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

cat <<MSG

Pronto. Próximos passos (como ${DEPLOY_USER}):
  1. ssh ${DEPLOY_USER}@<ip-da-vps>   (defina uma senha com: sudo passwd ${DEPLOY_USER})
  2. git clone <url-do-repo> opta-commerce && cd opta-commerce/infra
  3. bash scripts/init-secrets.sh
  4. Preencha infra/.env (domínios, ACME_EMAIL) e infra/api.env (chaves)
  5. docker compose -f docker-compose.prod.yml --env-file .env up -d --build

Depois de confirmar que o login como ${DEPLOY_USER} funciona por chave SSH, edite
/etc/ssh/sshd_config: PermitRootLogin no e PasswordAuthentication no; depois: systemctl restart ssh
MSG
