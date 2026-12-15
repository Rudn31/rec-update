#!/usr/bin/env bash
# Instalador do REC Bot WhatsApp (servico separado, porta 8898). Nao mexe no painel RECNET.
# Uso:  curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/bot/install.sh | sudo bash
set -euo pipefail
PORT="${REC_BOT_PORT:-8898}"
APP_DIR=/opt/rec-bot
DATA_DIR=/var/lib/rec-bot
ENV_FILE=/etc/rec-bot.env
RAW="https://raw.githubusercontent.com/Rudn31/rec-update/main/bot"

if [ "$(id -u)" != "0" ]; then echo "Rode com sudo:  curl -fsSL $RAW/install.sh | sudo bash"; exit 1; fi

# Node >= 18 (instala Node 20 se faltar ou for antigo)
NODE_OK=0
if command -v node >/dev/null 2>&1; then
  V=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
  [ "$V" -ge 18 ] && NODE_OK=1
fi
if [ "$NODE_OK" = "0" ]; then
  echo "Instalando Node.js 20..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
command -v curl >/dev/null 2>&1 || apt-get install -y curl ca-certificates

# usuario do servico
id recbot >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin recbot
mkdir -p "$APP_DIR" "$DATA_DIR"

echo "Baixando o bot..."
for f in server.js package.json README.md; do
  curl -fsSL "$RAW/$f" -o "$APP_DIR/$f.tmp" && mv "$APP_DIR/$f.tmp" "$APP_DIR/$f"
done
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund

PRIMEIRA=0
if [ ! -f "$ENV_FILE" ]; then
  PRIMEIRA=1
  ADMIN_PASSWORD=$(head -c 18 /dev/urandom | base64 | tr -d '/+=' | head -c 16)
  APP_TOKEN=$(head -c 32 /dev/urandom | base64 | tr -d '/+=' | head -c 32)
  cat > "$ENV_FILE" <<EOF
PORT=$PORT
DATA_DIR=$DATA_DIR
ADMIN_PASSWORD=$ADMIN_PASSWORD
APP_TOKEN=$APP_TOKEN
EOF
  chmod 600 "$ENV_FILE"
fi

chown -R recbot:recbot "$APP_DIR" "$DATA_DIR"
chmod 700 "$DATA_DIR"

cat > /etc/systemd/system/rec-bot.service <<EOF
[Unit]
Description=REC Bot WhatsApp (REC Control Cliente)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=recbot
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$(command -v node) $APP_DIR/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable rec-bot >/dev/null 2>&1 || true
systemctl restart rec-bot

# firewall local, se estiver ativo
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -qi "Status: active"; then
  ufw allow "$PORT"/tcp >/dev/null 2>&1 || true
fi

sleep 2
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
[ -z "$IP" ] && IP="IP-DA-VPS"
echo
echo "============================================================"
if systemctl is-active --quiet rec-bot; then echo "REC Bot instalado e rodando ✓"; else echo "REC Bot instalado, mas o servico nao subiu. Veja: journalctl -u rec-bot -n 50"; fi
echo "Painel do bot:  http://$IP:$PORT"
echo "No app (aba Bot), endereco do servidor:  http://$IP:$PORT"
if [ "$PRIMEIRA" = "1" ]; then
  echo "Senha do painel do bot:  $ADMIN_PASSWORD"
  echo "Token do app:            $APP_TOKEN"
  echo "GUARDE os dois. Eles tambem ficam em $ENV_FILE (so root le)."
else
  echo "Atualizacao feita: senha, token, sessao do WhatsApp e dados foram PRESERVADOS."
  echo "Para rever senha/token:  sudo cat $ENV_FILE"
fi
echo "============================================================"
echo "Proximos passos: abra o painel do bot, leia o QR do seu numero,"
echo "configure o WhatsApp oficial (se for usar) e ligue o app na aba Bot."
echo "Aviso: o painel esta em HTTP (sem cadeado). Depois de testar, coloque"
echo "um dominio com HTTPS na frente (ex.: Cloudflare Tunnel p/ localhost:$PORT)."
