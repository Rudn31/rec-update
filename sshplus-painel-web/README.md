# 🔗 Link instalador — Painel Web SSHPLUS (sem token)

Instalador com **chave secreta**, **sem token GitHub**: o pacote do
painel (`pacote.enc`) vai **criptografado** (AES-256) e só abre com a
chave do dono, pedida de forma oculta no terminal da VPS. **Quem tiver
só o link, sem a chave, não baixa o painel legível nem instala nada.**
O repositório do painel continua privado, só do dono.

Pré-requisito: VPS Ubuntu 18.04+ / Debian 10+ com a script SSHPLUS já
instalada. Cada VPS gera a própria senha do painel. Dois modelos
visuais no painel — **NASA** e **SPACEX** — com seletor para trocar
quando quiser.

## Qualquer VPS — acesso direto pelo IP

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash
```

Cole a **chave secreta** quando pedir (fica oculta), anote a senha do
painel mostrada no final e abra `http://IP_DA_VPS:8897`. Se não abrir,
libere a porta 8897 no firewall da nuvem (Azure/AWS/etc.).

## VPS principal — domínio/túnel HTTPS

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash -s -- --local
```

Escuta só em `127.0.0.1:8897`, para a rota do túnel Cloudflare
(ex.: `sshplus.recnetvpn.com → http://localhost:8897`), com cadeado.

## Chave secreta

- Colar **só na VPS**, quando o instalador pedir. Guardar num lugar
  seguro: sem ela, uma VPS nova não instala.
- Depois da primeira instalação ela fica guardada só na VPS
  (`/etc/sshplus-painel.env`, permissão 600): o link não pede de novo
  e a **autoatualização funciona sozinha, sem token**.
- Chave errada = erro claro e nada é instalado.
- Perdeu a chave? Numa VPS já instalada:
  `grep SSHPLUS_PAINEL_CHAVE /etc/sshplus-painel.env`
- `versao.txt` ao lado mostra a versão pública do pacote.
