# 🔗 Link instalador — Painel Web SSHPLUS

Bootstrap público **sem segredos**: ele não contém o painel nem nenhum
token. O painel fica num repositório **privado, só do dono**; este
instalador pede o token GitHub do dono de forma oculta no terminal da
VPS e só com ele baixa e instala. **Quem tiver só o link, sem o token,
não baixa nem instala nada.**

Pré-requisito: VPS Ubuntu 18.04+ / Debian 10+ com a script SSHPLUS já
instalada. Cada VPS gera a própria senha do painel.

## Qualquer VPS — acesso direto pelo IP

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash
```

Cole o token quando pedir (fica oculto), anote a senha do painel
mostrada no final e abra `http://IP_DA_VPS:8897`. Se não abrir, libere
a porta 8897 no firewall da nuvem (Azure/AWS/etc.).

## VPS principal — domínio/túnel HTTPS

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash -s -- --local
```

Escuta só em `127.0.0.1:8897`, para a rota do túnel Cloudflare
(ex.: `sshplus.recnetvpn.com → http://localhost:8897`), com cadeado.

## Token

- Criar: GitHub logado → **Settings → Developer settings → Personal
  access tokens → Fine-grained tokens → Generate new token**, acesso
  **somente** ao repositório privado do painel, **Contents: Read-only**.
- Colar **só na VPS**, quando o instalador pedir. Nunca no chat.
- Depois da primeira instalação ele fica guardado só na VPS
  (`/etc/sshplus-painel.env`, permissão 600) e o link não pede de novo;
  a autoatualização usa o mesmo token.
- Revogar: apagar o token no GitHub e a linha do token nesse arquivo.
