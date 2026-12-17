# 🔗 Link instalador — Painel Web SSHPLUS (sem token)

Instalador **sem token GitHub**, com dois regimes pelo que você cola
no terminal da VPS (fica oculto):

- **Cliente:** cole o **código de licença** recebido do dono. O
  instalador valida o código no servidor, baixa o pacote do cliente
  criptografado (`pacote-cliente.enc`) e instala. São **30 dias de
  teste grátis** (o painel mostra quantos dias restam) e depois um
  **pagamento único via Pix** dentro do próprio painel libera para
  sempre — sem mensalidade.
- **Dono:** aperte **Enter** no código e cole a **chave secreta**. O
  pacote do dono (`pacote.enc`, AES-256) só abre com ela e a
  instalação é liberada para sempre. **Quem tiver só o link, sem
  código válido nem a chave, não instala nada.**

Pré-requisito: VPS Ubuntu 18.04+ / Debian 10+ com a script SSHPLUS já
instalada. Cada VPS gera a própria senha do painel. Três modelos
visuais no painel — **NASA**, **SPACEX** e **MATRIX** — com seletor
para trocar quando quiser.

## Qualquer VPS — acesso direto pelo IP

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash
```

Cole o **código de licença** (cliente) ou Enter + **chave secreta**
(dono), anote a senha do painel mostrada no final e abra
`http://IP_DA_VPS:8897`. Se não abrir, libere a porta 8897 no
firewall da nuvem (Azure/AWS/etc.).

Cliente direto ao código: acrescente `-s -- --cliente` no fim.
Dono direto à chave: `-s -- --dono`.

## VPS principal — domínio/túnel HTTPS

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash -s -- --local
```

Escuta só em `127.0.0.1:8897`, para a rota do túnel Cloudflare
(ex.: `sshplus.recnetvpn.com → http://localhost:8897`), com cadeado.

## Licença do cliente (teste + Pix único)

- Código inválido, já vinculado a outra VPS ou revogado: erro claro
  e **nada é instalado**.
- No teste, um aviso no topo do painel mostra os dias restantes e o
  botão **Pagar agora** (dá para pagar antes de vencer).
- Teste vencido: o painel mostra a tela de pagamento (login continua
  funcionando; conexões e dados não são apagados). **Gerar Pix**
  mostra QR Code + copia-e-cola; pagou, libera sozinho na tela.
- Reinstalar na mesma VPS não pede o código de novo e preserva
  senha, dados e licença. A autoatualização funciona sozinha.

## Chave secreta (dono)

- Colar **só na VPS**, quando o instalador pedir. Guardar num lugar
  seguro: sem ela, uma VPS nova do dono não instala.
- Depois da primeira instalação ela fica guardada só na VPS
  (`/etc/sshplus-painel.env`, permissão 600): o link não pede de novo
  e a **autoatualização funciona sozinha, sem token**.
- Chave errada = erro claro e nada é instalado.
- Perdeu a chave? Numa VPS já instalada:
  `grep SSHPLUS_PAINEL_CHAVE /etc/sshplus-painel.env`
- `versao.txt` ao lado mostra a versão pública do pacote do dono;
  `versao-cliente.txt`, a do pacote do cliente.
