#!/bin/bash
# Link instalador do Painel Web SSHPLUS (bootstrap publico, SEM segredos).
#
# Este arquivo e publico de proposito e nao contem o painel nem nenhum
# token. O painel fica num repositorio PRIVADO: este bootstrap pede o
# token GitHub do dono (oculto, no terminal da VPS) e so com ele baixa
# e executa o instalador de verdade. Quem tiver so este link, sem o
# token, nao baixa nem instala nada.
#
# Qualquer VPS (Ubuntu 18.04+ / Debian 10+ com a script SSHPLUS),
# acesso direto pelo IP:
#   curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash
#
# VPS principal com dominio/tunel HTTPS (escuta so em 127.0.0.1):
#   curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash -s -- --local
#
# O token pode vir de SSHPLUS_PAINEL_GH_TOKEN (ambiente) ou do
# /etc/sshplus-painel.env de uma instalacao anterior; senao e pedido
# de forma oculta. Ele nunca e impresso e quem o guarda (600) e o
# instalador do painel, nao este bootstrap.
set -u
set +x
export DEBIAN_FRONTEND=noninteractive

URL_INSTALADOR="${SSHPLUS_PAINEL_INSTALL_URL:-https://raw.githubusercontent.com/Rudn31/SSHPLUS-PAINEL-WEB/main/install.sh}"
ENV_FILE="${SSHPLUS_PAINEL_ENV_FILE:-/etc/sshplus-painel.env}"
TTY="${SSHPLUS_PAINEL_TTY:-/dev/tty}"
MODO="--ip"
for arg in "$@"; do
  case "$arg" in
    --ip|--direto|--publico) MODO="--ip" ;;
    --local|--localhost) MODO="--local" ;;
    --ajuda|-h|--help)
      echo "Uso: curl -fsSL <link> | sudo bash [-s -- --ip|--local]"
      echo "  (sem opcao)  qualquer VPS: acesso direto http://IP_DA_VPS:8897"
      echo "  --local      VPS principal: so 127.0.0.1 (dominio/tunel HTTPS)"
      echo "Pede o token GitHub do dono de forma oculta; sem ele nao instala."
      exit 0 ;;
    *) echo "[sshplus-painel] ERRO: opcao desconhecida: $arg (use --ajuda)" >&2; exit 1 ;;
  esac
done

dizer() { echo "[sshplus-painel] $*"; }
falhar() { echo "[sshplus-painel] ERRO: $*" >&2; exit 1; }

if [ "$(id -u 2>/dev/null || echo 0)" != "0" ] && [ -z "${SSHPLUS_PAINEL_SEM_ROOT:-}" ]; then
  falhar "rode como root (ex.: curl -fsSL <link> | sudo bash). Nada foi instalado."
fi

# ------------------------------------------------------------ token
TOKEN="${SSHPLUS_PAINEL_GH_TOKEN:-}"
ORIGEM_TOKEN="ambiente"
if [ -z "$TOKEN" ] && [ -r "$ENV_FILE" ]; then
  TOKEN="$(grep -E '^SSHPLUS_PAINEL_GH_TOKEN=' "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-)"
  ORIGEM_TOKEN="guardado"
fi

pedir_token() {
  TOKEN=""
  [ -r "$TTY" ] || return 1
  if [ -c "$TTY" ]; then
    printf '[sshplus-painel] Cole o token GitHub do painel (oculto, Enter p/ desistir): ' > "$TTY" 2>/dev/null || return 1
  fi
  IFS= read -rs TOKEN < "$TTY" || TOKEN=""
  [ -c "$TTY" ] && printf '\n' > "$TTY" 2>/dev/null
  [ -n "$TOKEN" ]
}

baixar_instalador() { # $1 = destino; usa $TOKEN, nunca o imprime
  local ferramenta="${SSHPLUS_PAINEL_DOWNLOADER:-}"
  if [ -z "$ferramenta" ]; then
    if command -v curl >/dev/null 2>&1; then ferramenta="curl";
    elif command -v wget >/dev/null 2>&1; then ferramenta="wget";
    else return 2; fi
  fi
  case "$ferramenta" in
    curl) curl -fsSL --connect-timeout 15 -H "Authorization: Bearer $TOKEN" -o "$1" "$URL_INSTALADOR" ;;
    wget) wget -q --header="Authorization: Bearer $TOKEN" -O "$1" "$URL_INSTALADOR" ;;
    *) return 2 ;;
  esac
}

TMP="$(mktemp -d)" || falhar "sem espaco/permissao para temporario. Nada foi instalado."
trap 'rm -rf "$TMP"' EXIT
INSTALADOR="$TMP/install.sh"

TENTOU_PROMPT=0
while :; do
  if [ -z "$TOKEN" ]; then
    if [ "$TENTOU_PROMPT" = "0" ] && pedir_token; then
      TENTOU_PROMPT=1; ORIGEM_TOKEN="digitado"
    else
      falhar "sem o token GitHub do dono nao da para baixar o painel (repositorio privado). Nada foi instalado."
    fi
  fi
  dizer "Baixando o instalador do painel (repositorio privado)..."
  if baixar_instalador "$INSTALADOR" && [ -s "$INSTALADOR" ] \
     && head -1 "$INSTALADOR" | grep -q '^#!' \
     && grep -q 'sshplus-painel' "$INSTALADOR" \
     && bash -n "$INSTALADOR" 2>/dev/null; then
    break
  fi
  rm -f "$INSTALADOR"
  # Token guardado/ambiente pode ter vencido: oferece digitar um novo, uma vez.
  if [ "$TENTOU_PROMPT" = "0" ] && [ "$ORIGEM_TOKEN" != "digitado" ] && [ -r "$TTY" ]; then
    dizer "O token $ORIGEM_TOKEN nao baixou (vencido ou sem acesso). Tente um token novo."
    TOKEN=""; TENTOU_PROMPT=1
    if pedir_token; then ORIGEM_TOKEN="digitado"; continue; fi
  fi
  falhar "nao consegui baixar o instalador: token invalido/sem acesso a SSHPLUS-PAINEL-WEB ou sem internet na VPS. Nada foi instalado."
done

dizer "Instalador baixado e conferido. Instalando (modo $MODO)..."
SSHPLUS_PAINEL_GH_TOKEN="$TOKEN" bash "$INSTALADOR" "$MODO"
CODIGO=$?
TOKEN=""
exit $CODIGO
