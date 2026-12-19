# REC Control Cliente — atualizações e instalador do bot

## 📱 BAIXAR O APLICATIVO (celular e PC)

- **Android (APK):** https://github.com/Rudn31/rec-update/releases/download/android/REC-Control-Cliente.apk
- **Windows (instalador):** https://github.com/Rudn31/rec-update/releases/download/windows/REC-Control-Cliente-Setup.exe

> Depois de instalar e abrir, o app avisa quando tem versão nova e atualiza
> pelo banner **Atualizar**. Não desinstale para atualizar — os dados ficam
> salvos no aparelho.

## 🔗 INSTALAR O PAINEL REC-CONTROL-CLIENTE (bot WhatsApp)

> **Link direto do instalador:** https://raw.githubusercontent.com/Rudn31/rec-update/main/bot/install.sh
>
> **Painel do bot (depois de instalar):** https://bot.recnetvpn.com

**Comando de instalação** (colar no terminal da VPS e apertar Enter):

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/bot/install.sh | sudo bash
```

### Passo a passo para instalar do zero (próxima vez)

1. Tenha uma **VPS Ubuntu/Debian** e entre no **terminal SSH como root**.
2. **Cole o comando acima** e aperte **Enter**. Aguarde terminar.
3. No fim aparecem a **senha do painel** e o **token do app**: guarde os
   dois (não mande foto disso). Para rever depois, na VPS:
   `sudo cat /etc/rec-bot.env`.
4. Abra **https://bot.recnetvpn.com**, entre com a senha e leia o **QR Code**
   no WhatsApp do celular (**⋮ → Aparelhos conectados → Conectar um
   aparelho**) até aparecer **Conectado**.
5. No aplicativo, aba **Bot**: cole o endereço `https://bot.recnetvpn.com`
   e o **token**, toque em **Salvar** e em **Sincronizar agora**, e deixe o
   **Bot ativado**.
6. Para cada cliente, preencha **WhatsApp com DDD**, o dia e a mensagem das
   caixas **Vencimento** e **5º dia útil**, a **chave Pix** e o **horário**
   dele, e toque em **Salvar** (já sincroniza com o bot).
7. Confira no painel, em **Próximas mensagens programadas**, se os envios
   ficaram certos.

**Avisos:**

- Rodar o comando de novo **atualiza** o bot preservando senha, token,
  sessão do WhatsApp e dados.
- Depois da primeira instalação, o servidor **se atualiza sozinho** — não
  precisa do comando para atualizar.
- Se trocar de VPS, o endereço `bot.recnetvpn.com` precisa apontar para a
  nova (túnel Cloudflare / porta 8898). O detalhe está no guia completo:
  **[bot/README.md](bot/README.md)**.

---

## O que é este repositório

Repositório público de **atualização** do REC Control Cliente (controle de
mensalidades) e do **bot WhatsApp**:

- `index.html` + `version.json` — o aplicativo e a versão mais recente
  (atualização automática do app).
- `bot/` — servidor do bot WhatsApp: `install.sh` (instalador),
  `server.js`, `version.json` (atualização automática do servidor) e o
  **guia completo de instalação**: **[bot/README.md](bot/README.md)**.
- **Releases** — APK Android e instalador Windows nas versões mais recentes:
  https://github.com/Rudn31/rec-update/releases

Nenhum segredo fica neste repositório: senha do painel e token do app são
gerados na instalação e ficam só na VPS (`/etc/rec-bot.env`).
