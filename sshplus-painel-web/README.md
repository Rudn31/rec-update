# 🔗 Instalar o Painel Web SSHPLUS

Um comando só, na VPS (Ubuntu 18.04+ / Debian 10+ com a script
SSHPLUS já instalada):

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/sshplus-painel-web/instalar.sh | sudo bash
```

## Cliente (código de licença)

1. Cole o comando no terminal da sua VPS.
2. Quando pedir, cole o **código de licença** recebido (fica oculto).
3. No fim aparecem o **Link do painel** e a **Senha do painel**:
   anote a senha, abra o link e entre.

São **30 dias de teste grátis**; depois, **um pagamento único via
Pix** dentro do próprio painel libera para sempre, sem mensalidade.
Para acessar depois pelo painel RECNET: menu **Criar painel web**,
cole o link em **Endereço da minha instalação**, salve e use o menu
**Acessar painel web**.

## Dono (chave secreta)

1. Cole o mesmo comando no terminal da VPS.
2. No código de licença, aperte **Enter** (vazio).
3. Cole a **chave secreta** (fica oculta; ela fica guardada só no
   repositório privado do dono — nunca compartilhe).
4. No fim aparecem **Link do painel** e **Senha do painel**.

## VPS principal (domínio/túnel HTTPS)

Mesmo comando com `-s -- --local` no fim — escuta só em
`127.0.0.1:8897` para o túnel/domínio com cadeado. Sem isso, o acesso
é direto pelo IP: `http://IP_DA_VPS:8897` (libere a porta 8897 no
firewall da nuvem se não abrir).

## Depois de instalado

- **Atualiza sozinho** a cada ~2 minutos; é só recarregar a página.
  Não chegou? Rode o comando de instalação de novo — preserva senha,
  licença/chave, modelo e dados.
- **Trocar a senha:** menu ☰ do painel → **🔑 Trocar senha do painel**.
- Três modelos visuais — **NASA**, **SPACEX** e **MATRIX** — com
  seletor no topo da tela principal.

Os pacotes nesta pasta são criptografados: sem código de licença
válido ou sem a chave secreta, nada instala. `versao.txt` /
`versao-cliente.txt` mostram a versão atual dos pacotes.

**Liberação separada do cliente (v1.4.18):** a versão nova chega
primeiro ao dono; o cliente só atualiza depois que o dono liberar
no painel RECNET. Instalando enquanto a publicada aguarda
liberação, o instalador entrega o pacote versionado da versão
liberada (`pacote-cliente-<versão>.enc` /
`pacote-cliente-arm64-<versão>.enc`); se ele não existir, instala a
publicada mesmo e avisa no fim. **Quem publica:** a cada versão
nova, arquivar nesta pasta uma cópia versionada do pacote cliente
anterior (amd64 e arm64) antes de trocar o pacote atual.
