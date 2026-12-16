#!/bin/bash
# Link instalador do Painel Web SSHPLUS — SEM token GitHub.
#
# Este bootstrap e publico e nao contem segredos nem o painel. O
# pacote do painel (pacote.enc, ao lado deste arquivo) vai
# CRIPTOGRAFADO: so abre com a chave secreta do dono, pedida de forma
# oculta no terminal da VPS (ou ja guardada em
# /etc/sshplus-painel.env de instalacao anterior). Quem tiver so o
# link, sem a chave, nao instala nada. O repositorio do painel
# continua privado, so do dono.
#
# Qualquer VPS (Ubuntu 18.04+ / Debian 10+ com a script SSHPLUS),
# acesso direto pelo IP:
#   curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash
#
# VPS principal com dominio/tunel HTTPS (escuta so em 127.0.0.1):
#   curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash -s -- --local
#
# A chave nunca e impressa; quem a guarda (600, p/ autoatualizacao
# sem token) e o instalador do painel.
set -u
set +x
export DEBIAN_FRONTEND=noninteractive

BASE_PACOTE="${SSHPLUS_PAINEL_BASE_PACOTE:-https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web}"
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
      echo "Pede a chave secreta do dono de forma oculta; sem ela nao instala."
      echo "Nao precisa de token GitHub."
      exit 0 ;;
    *) echo "[sshplus-painel] ERRO: opcao desconhecida: $arg (use --ajuda)" >&2; exit 1 ;;
  esac
done

dizer() { echo "[sshplus-painel] $*"; }
falhar() { echo "[sshplus-painel] ERRO: $*" >&2; exit 1; }

if [ "$(id -u 2>/dev/null || echo 0)" != "0" ] && [ -z "${SSHPLUS_PAINEL_SEM_ROOT:-}" ]; then
  falhar "rode como root (ex.: curl -fsSL <link> | sudo bash). Nada foi instalado."
fi

# ------------------------------------------------------------ dependencias
precisa=""
command -v openssl >/dev/null 2>&1 || precisa="$precisa openssl"
command -v tar >/dev/null 2>&1 || precisa="$precisa tar"
command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1 || precisa="$precisa curl"
if [ -n "$precisa" ] && [ -z "${SSHPLUS_PAINEL_SEM_APT:-}" ] && command -v apt-get >/dev/null 2>&1; then
  dizer "Instalando o que falta:$precisa"
  apt-get update -qq >/dev/null 2>&1 || true
  # shellcheck disable=SC2086
  apt-get install -y -qq $precisa >/dev/null 2>&1 || true
fi
command -v openssl >/dev/null 2>&1 || falhar "openssl nao encontrado e nao deu para instalar. Nada foi instalado."
command -v tar >/dev/null 2>&1 || falhar "tar nao encontrado e nao deu para instalar. Nada foi instalado."

baixar() { # baixar URL DESTINO
  local ferramenta="${SSHPLUS_PAINEL_DOWNLOADER:-}"
  if [ -z "$ferramenta" ]; then
    if command -v curl >/dev/null 2>&1; then ferramenta="curl";
    elif command -v wget >/dev/null 2>&1; then ferramenta="wget";
    else return 2; fi
  fi
  case "$ferramenta" in
    curl) curl -fsSL --connect-timeout 15 -o "$2" "$1" ;;
    wget) wget -q -O "$2" "$1" ;;
    *) return 2 ;;
  esac
}

# ------------------------------------------------------------ chave
CHAVE="${SSHPLUS_PAINEL_CHAVE:-}"
ORIGEM="ambiente"
if [ -z "$CHAVE" ] && [ -r "$ENV_FILE" ]; then
  CHAVE="$(grep -E '^SSHPLUS_PAINEL_CHAVE=' "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-)"
  ORIGEM="guardada"
fi

pedir_chave() {
  CHAVE=""
  [ -r "$TTY" ] || return 1
  if [ -c "$TTY" ]; then
    printf '[sshplus-painel] Cole a chave secreta do painel (oculta, Enter p/ desistir): ' > "$TTY" 2>/dev/null || return 1
  fi
  IFS= read -rs CHAVE < "$TTY" || CHAVE=""
  [ -c "$TTY" ] && printf '\n' > "$TTY" 2>/dev/null
  [ -n "$CHAVE" ]
}

TMP="$(mktemp -d)" || falhar "sem espaco/permissao para temporario. Nada foi instalado."
trap 'rm -rf "$TMP"' EXIT

case "$(uname -m)" in
  aarch64|arm64) PACOTE_ARQ="pacote-arm64.enc" ;;
  *) PACOTE_ARQ="pacote.enc" ;;
esac
dizer "Baixando o pacote criptografado do painel..."
baixar "$BASE_PACOTE/$PACOTE_ARQ" "$TMP/pacote.enc" && [ -s "$TMP/pacote.enc" ] || \
  falhar "nao consegui baixar o pacote (sem internet na VPS?). Nada foi instalado."
baixar "$BASE_PACOTE/versao.txt" "$TMP/versao.txt" >/dev/null 2>&1 || true
[ -s "$TMP/versao.txt" ] && dizer "Versao do pacote: $(tr -cd '0-9.' < "$TMP/versao.txt")"

abrir_pacote() { # usa $CHAVE; sucesso = pacote integro em $TMP/pacote
  rm -rf "$TMP/pacote" "$TMP/pacote.tar.gz"
  SSHPLUS_PAINEL_CHAVE="$CHAVE" openssl enc -d -aes-256-cbc -salt -pbkdf2 \
    -iter 600000 -a -pass env:SSHPLUS_PAINEL_CHAVE \
    -in "$TMP/pacote.enc" -out "$TMP/pacote.tar.gz" 2>/dev/null || return 1
  mkdir -p "$TMP/pacote" || return 1
  tar -xzf "$TMP/pacote.tar.gz" -C "$TMP/pacote" 2>/dev/null || return 1
  [ -s "$TMP/pacote/install.sh" ] && [ -s "$TMP/pacote/painel.py" ] || return 1
  head -1 "$TMP/pacote/install.sh" | grep -q '^#!' || return 1
  grep -q 'sshplus-painel' "$TMP/pacote/install.sh" || return 1
  bash -n "$TMP/pacote/install.sh" 2>/dev/null || return 1
  if [ -s "$TMP/pacote/SHA256SUMS" ] && command -v sha256sum >/dev/null 2>&1; then
    (cd "$TMP/pacote" && sha256sum -c SHA256SUMS >/dev/null 2>&1) || return 1
  fi
  return 0
}

TENTOU_PROMPT=0
while :; do
  if [ -z "$CHAVE" ]; then
    if [ "$TENTOU_PROMPT" = "0" ] && pedir_chave; then
      TENTOU_PROMPT=1; ORIGEM="digitada"
    else
      falhar "sem a chave secreta do dono o pacote nao abre. Nada foi instalado."
    fi
  fi
  if abrir_pacote; then
    break
  fi
  # Chave guardada/ambiente pode estar velha: oferece digitar, uma vez.
  if [ "$TENTOU_PROMPT" = "0" ] && [ "$ORIGEM" != "digitada" ] && [ -r "$TTY" ]; then
    dizer "A chave $ORIGEM nao abriu o pacote. Tente digitar a chave atual."
    CHAVE=""; TENTOU_PROMPT=1
    if pedir_chave; then ORIGEM="digitada"; continue; fi
  fi
  falhar "chave secreta errada: o pacote nao abriu. Confira a chave e rode de novo. Nada foi instalado."
done

dizer "Pacote aberto e conferido (sha256). Instalando (modo $MODO)..."
SSHPLUS_PAINEL_CHAVE="$CHAVE" SSHPLUS_PAINEL_FONTE="$TMP/pacote" \
  bash "$TMP/pacote/install.sh" "$MODO"
CODIGO=$?
CHAVE=""
exit $CODIGO
