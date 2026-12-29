#!/bin/bash
# Link instalador do Painel Web SSHPLUS — SEM token GitHub.
#
# Este bootstrap e publico e nao contem segredos nem o painel. Dois
# regimes, pelo que a pessoa cola no terminal da VPS (oculto):
#
# DONO (Rudnei): cola a CHAVE SECRETA pessoal. Baixa pacote.enc
# (amd64) ou pacote-arm64.enc, criptografado AES-256-CBC+PBKDF2, e so
# abre com ela. Instalacao do dono e liberada p/ sempre, nunca trava.
#
# CLIENTE: cola o CODIGO DE LICENCA recebido do dono. O bootstrap
# ativa/valida o codigo na API RECNET
# (POST https://painel.recnetvpn.com/api/licenca-painel/ativar com
# codigo + install_id UUID + fingerprint = sha256 do machine-id),
# recebe a pacote_chave, baixa pacote-cliente.enc (amd64) ou
# pacote-cliente-arm64.enc + versao-cliente.txt e abre com essa chave.
# Teste de 30 dias, depois pagamento unico via Pix no proprio painel.
# LIBERACAO SEPARADA (v1.4.18): o ativar pode trazer
# painel_web_versao_liberada; se a publicada for maior, tenta o
# pacote versionado da liberada (pacote-cliente-<liberada>.enc /
# pacote-cliente-arm64-<liberada>.enc) e, se ele nao existir, instala
# a publicada mesmo avisando no fim (cliente nunca fica sem painel).
# Codigo invalido (404), ja vinculado a outra instalacao (409) ou
# revogado (403) = erro claro e nada e instalado.
#
# Qualquer VPS (Ubuntu 18.04+ / Debian 10+ com a script SSHPLUS),
# acesso direto pelo IP:
#   curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash
#
# VPS principal com dominio/tunel HTTPS (escuta so em 127.0.0.1):
#   curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash -s -- --local
#
# Reinstalar na mesma VPS nao pede de novo: codigo/chave ja guardados
# em /etc/sshplus-painel.env (600) sao reutilizados (cliente revalida
# na API; se a rede cair, reinstala com a pacote_chave guardada).
# Segredos nunca sao impressos.
set -u
set +x
export DEBIAN_FRONTEND=noninteractive

BASE_PACOTE="${SSHPLUS_PAINEL_BASE_PACOTE:-https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web}"
LICENCA_API="${SSHPLUS_PAINEL_LICENCA_API:-https://painel.recnetvpn.com}"
ENV_FILE="${SSHPLUS_PAINEL_ENV_FILE:-/etc/sshplus-painel.env}"
TTY="${SSHPLUS_PAINEL_TTY:-/dev/tty}"
MODO="--ip"
FORCAR_REGIME=""
for arg in "$@"; do
  case "$arg" in
    --ip|--direto|--publico) MODO="--ip" ;;
    --local|--localhost) MODO="--local" ;;
    --cliente) FORCAR_REGIME="cliente" ;;
    --dono) FORCAR_REGIME="dono" ;;
    --ajuda|-h|--help)
      echo "Uso: curl -fsSL <link> | sudo bash [-s -- --ip|--local] [--cliente|--dono]"
      echo "  (sem opcao)  qualquer VPS: acesso direto http://IP_DA_VPS:8897"
      echo "  --local      VPS principal: so 127.0.0.1 (dominio/tunel HTTPS)"
      echo "  --cliente    pede o CODIGO DE LICENCA (teste 30 dias + Pix unico)"
      echo "  --dono       pede a chave secreta do dono (liberado p/ sempre)"
      echo "Sem --cliente/--dono ele pergunta: codigo de licenca ou Enter"
      echo "p/ usar a chave secreta do dono. Nao precisa de token GitHub."
      exit 0 ;;
    *) echo "[sshplus-painel] ERRO: opcao desconhecida: $arg (use --ajuda)" >&2; exit 1 ;;
  esac
done

dizer() { echo "[sshplus-painel] $*"; }
falhar() { echo "[sshplus-painel] ERRO: $*" >&2; exit 1; }
versao_painel_valida() {
  printf '%s' "$1" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'
}
versao_maior() { # versao_maior A B -> 0 se A > B (componentes numericos)
  local IFS=. i x y
  # shellcheck disable=SC2206
  local pa=($1) pb=($2)
  for i in 0 1 2 3; do
    x="$(printf '%s' "${pa[$i]:-0}" | tr -cd '0-9')"
    y="$(printf '%s' "${pb[$i]:-0}" | tr -cd '0-9')"
    [ -n "$x" ] || x=0; [ -n "$y" ] || y=0
    if [ "$x" -gt "$y" ] 2>/dev/null; then return 0; fi
    if [ "$x" -lt "$y" ] 2>/dev/null; then return 1; fi
  done
  return 1
}

if [ "$(id -u 2>/dev/null || echo 0)" != "0" ] && [ -z "${SSHPLUS_PAINEL_SEM_ROOT:-}" ]; then
  falhar "rode como root (ex.: curl -fsSL <link> | sudo bash). Nada foi instalado."
fi

# ------------------------------------------------------------ dependencias
precisa=""
command -v openssl >/dev/null 2>&1 || precisa="$precisa openssl"
command -v tar >/dev/null 2>&1 || precisa="$precisa tar"
# curl e necessario p/ validar a licenca do cliente na API (POST)
command -v curl >/dev/null 2>&1 || precisa="$precisa curl"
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

ler_env_guardado() { # ler_env_guardado NOME (sem CR/aspas/espacos)
  [ -r "$ENV_FILE" ] || return 0
  grep -E "^$1=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2- \
    | tr -d '\r' | sed -e 's/^[[:space:]\"'"'"']*//' -e 's/[[:space:]\"'"'"']*$//'
}

# ------------------------------------------------------------ prompts
RESPOSTA=""
pedir_oculto() { # pedir_oculto ROTULO -> $RESPOSTA (oculto no terminal)
  RESPOSTA=""
  [ -r "$TTY" ] || return 1
  if [ -c "$TTY" ]; then
    printf '[sshplus-painel] %s' "$1" > "$TTY" 2>/dev/null || return 1
  fi
  IFS= read -rs RESPOSTA < "$TTY" || RESPOSTA=""
  [ -c "$TTY" ] && printf '\n' > "$TTY" 2>/dev/null
  # tira espacos das pontas (colar com espaco e comum)
  RESPOSTA="$(printf '%s' "$RESPOSTA" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
  return 0
}

TMP="$(mktemp -d)" || falhar "sem espaco/permissao para temporario. Nada foi instalado."
trap 'rm -rf "$TMP"' EXIT

case "$(uname -m)" in
  aarch64|arm64) ARQ_PACOTE="arm64" ;;
  *) ARQ_PACOTE="amd64" ;;
esac

CHAVE_ABRIR=""
abrir_pacote() { # usa $CHAVE_ABRIR; sucesso = pacote integro em $TMP/pacote
  rm -rf "$TMP/pacote" "$TMP/pacote.tar.gz"
  SSHPLUS_PAINEL_CHAVE="$CHAVE_ABRIR" openssl enc -d -aes-256-cbc -salt -pbkdf2 \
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
  # versoes separadas e estritas: painel X.Y.Z igual nos dois
  # lugares; script 'VERSAO: inteiro <=999' (nunca 1.4.x/1418)
  _vp="$(grep -m1 '^VERSAO = ' "$TMP/pacote/painel.py" 2>/dev/null | grep -o '[0-9][0-9.]*' | head -1)"
  versao_painel_valida "$_vp" || return 1
  if [ -s "$TMP/pacote/versao.txt" ]; then
    [ "$(head -1 "$TMP/pacote/versao.txt" | tr -d ' \r')" = "$_vp" ] || return 1
  fi
  if [ -f "$TMP/pacote/script/Install/versao" ]; then
    _vs="$(head -1 "$TMP/pacote/script/Install/versao" | sed -n 's/^VERSAO:[[:space:]]*\([0-9][0-9]*\)[[:space:]]*$/\1/p')"
    [ -n "$_vs" ] && [ "$_vs" -le 999 ] 2>/dev/null || return 1
    dizer "Pacote do painel v$_vp com script embutida v$_vs."
  fi
  return 0
}

baixar_pacote() { # baixar_pacote NOME_PACOTE NOME_VERSAO
  dizer "Baixando o pacote criptografado do painel..."
  baixar "$BASE_PACOTE/$1" "$TMP/pacote.enc" && [ -s "$TMP/pacote.enc" ] || \
    falhar "nao consegui baixar o pacote (sem internet na VPS?). Nada foi instalado."
  baixar "$BASE_PACOTE/$2?t=$(date +%s 2>/dev/null || echo 0)" "$TMP/versao.txt" >/dev/null 2>&1 || true
  if [ -s "$TMP/versao.txt" ]; then
    _v="$(head -1 "$TMP/versao.txt" | tr -d ' \r')"
    versao_painel_valida "$_v" && dizer "Versao do pacote: $_v"
  fi
}

# ------------------------------------------------------------ regime
CHAVE="${SSHPLUS_PAINEL_CHAVE:-}"
CODIGO="${SSHPLUS_PAINEL_LICENCA_CODIGO:-}"
CHAVE_GUARDADA="$(ler_env_guardado SSHPLUS_PAINEL_CHAVE)"
CODIGO_GUARDADO="$(ler_env_guardado SSHPLUS_PAINEL_LICENCA_CODIGO)"
INSTALL_GUARDADO="$(ler_env_guardado SSHPLUS_PAINEL_LICENCA_INSTALL_ID)"
PACOTE_CHAVE_GUARDADA="$(ler_env_guardado SSHPLUS_PAINEL_PACOTE_CHAVE_CLIENTE)"

# Reinstalacao/atualizacao na mesma VPS NUNCA pede codigo/chave de
# novo: o regime guardado manda, mesmo se o comando colado trouxer
# --cliente/--dono (foto: instalador pedindo codigo em VPS ja
# instalada). Senha/licenca/modelo/dados sao preservados pelo
# install.sh do pacote.
INSTALACAO_EXISTENTE=""
if [ -n "$(ler_env_guardado SSHPLUS_PAINEL_SENHA)" ] || \
   [ -f /opt/sshplus-painel/painel.py ]; then
  INSTALACAO_EXISTENTE=1
fi
REGIME="$FORCAR_REGIME"
if [ -n "$INSTALACAO_EXISTENTE" ] && [ -n "$CODIGO_GUARDADO" ] && \
   [ -z "$CODIGO" ]; then
  REGIME="cliente"
elif [ -n "$INSTALACAO_EXISTENTE" ] && [ -n "$CHAVE_GUARDADA" ] && \
     [ -z "$CODIGO" ] && [ -z "$CODIGO_GUARDADO" ]; then
  REGIME="dono"
fi
if [ -n "$INSTALACAO_EXISTENTE" ] && [ -n "$REGIME" ]; then
  dizer "Instalacao existente detectada: reaproveitando licenca/chave, senha, modelo e dados (sem pedir codigo de novo)."
fi
if [ -z "$REGIME" ]; then
  if [ -n "$CODIGO" ]; then REGIME="cliente"
  elif [ -n "$CHAVE" ]; then REGIME="dono"
  elif [ -n "$CODIGO_GUARDADO" ]; then REGIME="cliente"
  elif [ -n "$CHAVE_GUARDADA" ]; then REGIME="dono"
  fi
fi
if [ -z "$REGIME" ]; then
  pedir_oculto "Cole o CODIGO DE LICENCA (cliente) ou aperte Enter se voce e o dono (chave secreta): " || true
  if [ -n "$RESPOSTA" ]; then
    REGIME="cliente"; CODIGO="$RESPOSTA"
  else
    REGIME="dono"
  fi
  RESPOSTA=""
fi

# ============================================================ CLIENTE
if [ "$REGIME" = "cliente" ]; then
  [ -n "$CODIGO" ] || CODIGO="$CODIGO_GUARDADO"
  if [ -z "$CODIGO" ]; then
    pedir_oculto "Cole o CODIGO DE LICENCA (oculto): " || true
    CODIGO="$RESPOSTA"; RESPOSTA=""
  fi
  [ -n "$CODIGO" ] || falhar "sem o codigo de licenca nao instala. Nada foi instalado."
  command -v curl >/dev/null 2>&1 || \
    falhar "curl nao encontrado (necessario p/ validar a licenca). Nada foi instalado."

  # install_id: reutiliza o da mesma instalacao/codigo; senao gera UUID
  INSTALL_ID="${SSHPLUS_PAINEL_LICENCA_INSTALL_ID:-}"
  if [ -z "$INSTALL_ID" ] && [ "$CODIGO" = "$CODIGO_GUARDADO" ]; then
    INSTALL_ID="$INSTALL_GUARDADO"
  fi
  if [ -z "$INSTALL_ID" ]; then
    if [ -r /proc/sys/kernel/random/uuid ]; then
      INSTALL_ID="$(cat /proc/sys/kernel/random/uuid)"
    elif command -v python3 >/dev/null 2>&1; then
      INSTALL_ID="$(python3 -c 'import uuid; print(uuid.uuid4())')"
    else
      INSTALL_ID="$(openssl rand -hex 16 | sed -e 's/\(........\)\(....\)\(....\)\(....\)\(............\)/\1-\2-\3-\4-\5/')"
    fi
  fi

  # fingerprint estavel da VPS: sha256 do machine-id (nunca o valor cru)
  MACHINE_ID_FILE="${SSHPLUS_PAINEL_MACHINE_ID_FILE:-/etc/machine-id}"
  [ -r "$MACHINE_ID_FILE" ] || MACHINE_ID_FILE="/var/lib/dbus/machine-id"
  if [ -r "$MACHINE_ID_FILE" ]; then
    BASE_FINGERPRINT="$(cat "$MACHINE_ID_FILE")"
  else
    BASE_FINGERPRINT="$(hostname 2>/dev/null || echo vps)"
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    FINGERPRINT="$(printf '%s' "$BASE_FINGERPRINT" | sha256sum | cut -d' ' -f1)"
  else
    FINGERPRINT="$(printf '%s' "$BASE_FINGERPRINT" | openssl dgst -sha256 | sed 's/.*= //')"
  fi
  BASE_FINGERPRINT=""

  # corpo JSON da ativacao (python3 se houver; senao charset validado)
  if command -v python3 >/dev/null 2>&1; then
    LIC_CODIGO="$CODIGO" LIC_INSTALL="$INSTALL_ID" LIC_FINGER="$FINGERPRINT" \
      python3 -c 'import json,os; print(json.dumps({"codigo":os.environ["LIC_CODIGO"],"install_id":os.environ["LIC_INSTALL"],"fingerprint":os.environ["LIC_FINGER"]}))' \
      > "$TMP/ativar.json"
  else
    case "$CODIGO$INSTALL_ID$FINGERPRINT" in
      *[!A-Za-z0-9._-]*) falhar "codigo de licenca com caractere invalido. Confira o codigo e rode de novo. Nada foi instalado." ;;
    esac
    printf '{"codigo":"%s","install_id":"%s","fingerprint":"%s"}' \
      "$CODIGO" "$INSTALL_ID" "$FINGERPRINT" > "$TMP/ativar.json"
  fi

  dizer "Validando o codigo de licenca..."
  # Servidor pode demorar (VPS pequena/ocupada): tenta de novo em
  # falha de rede, 429 e 5xx, com timeout folgado. Resposta limpa
  # (200/403/404/409) nao repete. Ativar e idempotente na mesma
  # instalacao, entao repetir nao consome o codigo.
  HTTP_CODIGO="000"; TENTATIVA=1
  while [ "$TENTATIVA" -le 4 ]; do
    HTTP_CODIGO="$(curl -sS --connect-timeout 15 --max-time 60 \
      -o "$TMP/ativar-resp.json" -w '%{http_code}' \
      -H 'Content-Type: application/json' \
      --data-binary "@$TMP/ativar.json" \
      "$LICENCA_API/api/licenca-painel/ativar" 2>/dev/null || echo 000)"
    case "$HTTP_CODIGO" in
      200|400|403|404|409) break ;;
    esac
    if [ "$TENTATIVA" -lt 4 ]; then
      dizer "Servidor de licenca demorou/nao respondeu (tentativa $TENTATIVA de 4). Tentando de novo..."
      sleep $((TENTATIVA * 5))
    fi
    TENTATIVA=$((TENTATIVA + 1))
  done
  rm -f "$TMP/ativar.json"

  # campos da resposta (python3 se houver; senao extracao simples)
  LIC_STATUS=""; LIC_EXPIRA=""; LIC_SERVIDOR=""; LIC_VENDA=""
  LIC_VALOR=""; PACOTE_CHAVE=""; LIC_ERRO=""; LIC_LIBERADA=""
  if [ -s "$TMP/ativar-resp.json" ]; then
    if command -v python3 >/dev/null 2>&1; then
      python3 -c '
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8"))
except Exception:
    d = {}
for chave in ("status", "expira_em", "servidor_agora", "venda_ativa",
              "valor_centavos", "pacote_chave", "erro",
              "painel_web_versao_liberada"):
    valor = d.get(chave)
    if valor is None:
        valor = ""
    elif isinstance(valor, bool):
        valor = "1" if valor else "0"
    print("%s=%s" % (chave, valor))
' "$TMP/ativar-resp.json" > "$TMP/ativar-campos.txt" 2>/dev/null || true
    else
      for campo in status pacote_chave erro painel_web_versao_liberada; do
        valor="$(sed -n "s/.*\"$campo\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$TMP/ativar-resp.json" | head -1)"
        echo "$campo=$valor"
      done > "$TMP/ativar-campos.txt"
      for campo in expira_em servidor_agora valor_centavos; do
        valor="$(sed -n "s/.*\"$campo\"[[:space:]]*:[[:space:]]*\([0-9]*\).*/\1/p" "$TMP/ativar-resp.json" | head -1)"
        echo "$campo=$valor"
      done >> "$TMP/ativar-campos.txt"
      if grep -q '"venda_ativa"[[:space:]]*:[[:space:]]*true' "$TMP/ativar-resp.json"; then
        echo "venda_ativa=1" >> "$TMP/ativar-campos.txt"
      else
        echo "venda_ativa=0" >> "$TMP/ativar-campos.txt"
      fi
    fi
    while IFS='=' read -r nome valor; do
      case "$nome" in
        status) LIC_STATUS="$valor" ;;
        expira_em) LIC_EXPIRA="$valor" ;;
        servidor_agora) LIC_SERVIDOR="$valor" ;;
        venda_ativa) LIC_VENDA="$valor" ;;
        valor_centavos) LIC_VALOR="$valor" ;;
        pacote_chave) PACOTE_CHAVE="$valor" ;;
        erro) LIC_ERRO="$valor" ;;
        painel_web_versao_liberada)
          if versao_painel_valida "$valor"; then LIC_LIBERADA="$valor"; else LIC_LIBERADA=""; fi ;;
      esac
    done < "$TMP/ativar-campos.txt"
  fi

  case "$HTTP_CODIGO" in
    200)
      [ -n "$PACOTE_CHAVE" ] || \
        falhar "o servidor nao entregou a chave do pacote. Tente de novo; se continuar, fale com o dono. Nada foi instalado."
      case "$LIC_STATUS" in
        teste) dizer "Licenca valida: teste gratis ativo." ;;
        paga) dizer "Licenca valida: paga (definitiva)." ;;
        vencida) dizer "Licenca valida, mas o teste venceu: entre no painel e pague o Pix unico p/ liberar." ;;
        *) dizer "Licenca valida." ;;
      esac
      ;;
    404) falhar "codigo de licenca invalido. Confira o codigo recebido do dono e rode de novo. Nada foi instalado." ;;
    409) falhar "este codigo ja esta vinculado a outra instalacao. Fale com o dono. Nada foi instalado." ;;
    403) falhar "licenca revogada pelo dono. Fale com o dono. Nada foi instalado." ;;
    429) falhar "muitas tentativas seguidas: aguarde alguns minutos e rode o mesmo comando de novo com o mesmo codigo. Nada foi instalado." ;;
    *)
      # rede/servidor fora: reinstalar na mesma VPS com a chave
      # guardada continua possivel; instalacao nova, nao
      if [ "$CODIGO" = "$CODIGO_GUARDADO" ] && [ -n "$PACOTE_CHAVE_GUARDADA" ]; then
        dizer "Servidor de licenca inacessivel: reinstalando com a chave ja guardada nesta VPS."
        PACOTE_CHAVE="$PACOTE_CHAVE_GUARDADA"
        LIC_STATUS=""
      else
        falhar "o servidor de licenca nao respondeu depois de 4 tentativas (o codigo NAO foi recusado). Aguarde alguns minutos e rode o mesmo comando de novo com o mesmo codigo. Nada foi instalado."
      fi
      ;;
  esac

  if [ "$ARQ_PACOTE" = "arm64" ]; then PACOTE_ARQ="pacote-cliente-arm64.enc";
  else PACOTE_ARQ="pacote-cliente.enc"; fi
  CHAVE_ABRIR="$PACOTE_CHAVE"
  AVISO_LIBERACAO=""
  PUBLICADA=""
  baixar "$BASE_PACOTE/versao-cliente.txt?t=$(date +%s 2>/dev/null || echo 0)" "$TMP/versao.txt" >/dev/null 2>&1 || true
  [ -s "$TMP/versao.txt" ] && PUBLICADA="$(head -1 "$TMP/versao.txt" | tr -d ' \r')"
  versao_painel_valida "$PUBLICADA" || PUBLICADA=""
  if [ -n "$LIC_LIBERADA" ] && [ -n "$PUBLICADA" ] && \
     versao_maior "$PUBLICADA" "$LIC_LIBERADA"; then
    if [ "$ARQ_PACOTE" = "arm64" ]; then
      PACOTE_LIBERADO="pacote-cliente-arm64-$LIC_LIBERADA.enc"
    else
      PACOTE_LIBERADO="pacote-cliente-$LIC_LIBERADA.enc"
    fi
    dizer "Versao publicada $PUBLICADA ainda aguardando liberacao do administrador (liberada: $LIC_LIBERADA). Tentando o pacote da versao liberada..."
    if baixar "$BASE_PACOTE/$PACOTE_LIBERADO" "$TMP/pacote.enc" && \
       [ -s "$TMP/pacote.enc" ] && abrir_pacote; then
      dizer "Pacote da versao liberada $LIC_LIBERADA aberto e conferido (sha256)."
    else
      AVISO_LIBERACAO="AVISO: a versao publicada ($PUBLICADA) ainda aguarda liberacao do administrador (liberada: $LIC_LIBERADA) e o pacote da versao liberada nao estava disponivel; foi instalada a publicada p/ voce nao ficar sem painel."
      baixar_pacote "$PACOTE_ARQ" "versao-cliente.txt"
      abrir_pacote || \
        falhar "o pacote do cliente nao abriu com a chave entregue pelo servidor. Rode de novo; se continuar, fale com o dono. Nada foi instalado."
    fi
  else
    baixar_pacote "$PACOTE_ARQ" "versao-cliente.txt"
    abrir_pacote || \
      falhar "o pacote do cliente nao abriu com a chave entregue pelo servidor. Rode de novo; se continuar, fale com o dono. Nada foi instalado."
  fi

  dizer "Pacote aberto e conferido (sha256). Instalando (modo $MODO)..."
  SSHPLUS_PAINEL_CHAVE="" \
  SSHPLUS_PAINEL_LICENCA_MODO="cliente" \
  SSHPLUS_PAINEL_LICENCA_CODIGO="$CODIGO" \
  SSHPLUS_PAINEL_LICENCA_INSTALL_ID="$INSTALL_ID" \
  SSHPLUS_PAINEL_PACOTE_CHAVE_CLIENTE="$PACOTE_CHAVE" \
  SSHPLUS_PAINEL_LICENCA_STATUS="$LIC_STATUS" \
  SSHPLUS_PAINEL_LICENCA_EXPIRA_EM="$LIC_EXPIRA" \
  SSHPLUS_PAINEL_LICENCA_SERVIDOR_AGORA="$LIC_SERVIDOR" \
  SSHPLUS_PAINEL_LICENCA_VENDA_ATIVA="$LIC_VENDA" \
  SSHPLUS_PAINEL_LICENCA_VALOR_CENTAVOS="$LIC_VALOR" \
  SSHPLUS_PAINEL_FONTE="$TMP/pacote" \
    bash "$TMP/pacote/install.sh" "$MODO"
  CODIGO_SAIDA=$?
  CODIGO=""; PACOTE_CHAVE=""; CHAVE_ABRIR=""
  if [ "$CODIGO_SAIDA" = "0" ] && [ -n "$AVISO_LIBERACAO" ]; then
    dizer "$AVISO_LIBERACAO"
  fi
  exit $CODIGO_SAIDA
fi

# ============================================================ DONO
ORIGEM="ambiente"
if [ -z "$CHAVE" ] && [ -n "$CHAVE_GUARDADA" ]; then
  CHAVE="$CHAVE_GUARDADA"; ORIGEM="guardada"
fi

if [ "$ARQ_PACOTE" = "arm64" ]; then PACOTE_ARQ="pacote-arm64.enc";
else PACOTE_ARQ="pacote.enc"; fi
baixar_pacote "$PACOTE_ARQ" "versao.txt"

TENTOU_PROMPT=0
while :; do
  if [ -z "$CHAVE" ]; then
    if [ "$TENTOU_PROMPT" = "0" ]; then
      pedir_oculto "Cole a chave secreta do painel (oculta, Enter p/ desistir): " || true
      CHAVE="$RESPOSTA"; RESPOSTA=""; TENTOU_PROMPT=1; ORIGEM="digitada"
    fi
    [ -n "$CHAVE" ] || \
      falhar "sem a chave secreta do dono o pacote nao abre. Nada foi instalado."
  fi
  CHAVE_ABRIR="$CHAVE"
  if abrir_pacote; then
    break
  fi
  # Chave guardada/ambiente pode estar velha: oferece digitar, uma vez.
  if [ "$TENTOU_PROMPT" = "0" ] && [ "$ORIGEM" != "digitada" ] && [ -r "$TTY" ]; then
    dizer "A chave $ORIGEM nao abriu o pacote. Tente digitar a chave atual."
    CHAVE=""; TENTOU_PROMPT=1
    pedir_oculto "Cole a chave secreta do painel (oculta, Enter p/ desistir): " || true
    CHAVE="$RESPOSTA"; RESPOSTA=""
    if [ -n "$CHAVE" ]; then ORIGEM="digitada"; continue; fi
  fi
  falhar "chave secreta errada: o pacote nao abriu. Confira a chave e rode de novo. Nada foi instalado."
done

dizer "Pacote aberto e conferido (sha256). Instalando (modo $MODO)..."
SSHPLUS_PAINEL_CHAVE="$CHAVE" \
SSHPLUS_PAINEL_LICENCA_MODO="dono" \
SSHPLUS_PAINEL_LICENCA_CODIGO="" \
SSHPLUS_PAINEL_LICENCA_INSTALL_ID="" \
SSHPLUS_PAINEL_PACOTE_CHAVE_CLIENTE="" \
SSHPLUS_PAINEL_FONTE="$TMP/pacote" \
  bash "$TMP/pacote/install.sh" "$MODO"
CODIGO_SAIDA=$?
CHAVE=""; CHAVE_ABRIR=""
exit $CODIGO_SAIDA
