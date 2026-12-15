# REC Bot WhatsApp

Bot de cobrança do **REC Control Cliente**: envia a mensagem de mensalidade sozinho,
no dia e horário programados no aplicativo — para todos os clientes ou com
programação individual por cliente.

Dois canais, você escolhe no app (inclusive um de reserva do outro):

1. **Meu número** — conecta pelo QR Code (WhatsApp → Aparelhos conectados),
   igual ao WhatsApp Web. Sem custo por mensagem. É uma conexão não oficial:
   envie só para clientes conhecidos, com intervalo entre mensagens (padrão
   20–40 s), para reduzir risco de limitação/bloqueio do número.
2. **WhatsApp oficial (Meta Cloud API)** — número comercial na plataforma da
   Meta. Para cobrança fora da janela de 24 h, usa **template aprovado**.

Quem já pagou a parcela não recebe. Cliente que responder **PARAR** não recebe
mais (dá para reativar no painel do bot). O servidor evita mensagem duplicada
e, se estava desligado na hora programada, envia no mesmo dia até as 20h.

## Instalar na VPS (Ubuntu/Debian)

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/bot/install.sh | sudo bash
```

O instalador cria o serviço `rec-bot` (sobe no boot, reinicia se cair), na
porta **8898**, separado de qualquer outro painel. No fim ele mostra:

- endereço do painel do bot: `http://IP-DA-VPS:8898`
- **senha do painel** e **token do app** (só na primeira instalação; guarde)

Rodar o instalador de novo **atualiza** o bot e preserva senha, token, sessão
do WhatsApp e histórico (dados em `/var/lib/rec-bot`).

> ⚠ O painel abre em **HTTP** (sem cadeado): a senha trafega sem criptografia.
> Depois de testar, coloque um domínio com HTTPS na frente — por exemplo um
> **Cloudflare Tunnel** apontando para `http://localhost:8898` — e passe a usar
> esse endereço no painel e no aplicativo. Para o webhook da Meta, o endereço
> público precisa ser HTTPS.

## Configurar (uma vez)

1. Abra o painel do bot e entre com a senha da instalação.
2. **Meu número:** leia o QR com o WhatsApp do seu celular
   (Aparelhos conectados → Conectar um aparelho).
3. **Oficial (opcional):** cole o **Phone Number ID** e o **token de acesso**
   da Meta, crie e aprove o template abaixo e cadastre o webhook que o painel
   mostra (`/webhook/meta` + verify token).
4. No **aplicativo** → aba **Bot**: cole o endereço do servidor e o token,
   toque em **Sincronizar agora**, programe a regra de todos (dia/horário/canal)
   e, no **Editar** de cada cliente na Programação individual, o **texto e a
   chave Pix dele**, ative o envio automático e salve.
5. Preencha o **WhatsApp com DDD** de cada cliente no cadastro.
6. Faça um **envio de teste para o seu próprio número** no painel do bot.

### Template sugerido (Meta)

- Nome: `cobranca_mensalidade` · Idioma: `pt_BR` · Categoria: Utilidade
- Corpo: `Olá, {{1}}! Passando para lembrar da mensalidade de {{2}}: {{3}}, com vencimento em {{4}}. Qualquer dúvida, estou à disposição. Obrigado!`
- Parâmetros, nesta ordem: `nome,aluno,valor,vencimento`

## Como funciona

- O app sincroniza clientes, próxima parcela em aberto e programação com o
  servidor (ao salvar dados e no botão Sincronizar). Endereço e token ficam
  só no aparelho, fora do backup.
- O servidor verifica a cada 30 s (fuso America/Sao_Paulo) quem deve receber,
  respeita regra geral/individual, público (pendentes/atrasados/aberto),
  opt-out e anti-duplicado, e envia em fila com intervalo.
- Canal com reserva: se o principal estiver desconectado ou falhar antes de
  enviar, tenta o reserva. Se o envio ficar incerto (rede caiu no meio), ele
  **não** repete pelo reserva, para não duplicar — fica registrado no histórico.
- Painel do bot: status dos canais, QR, configuração oficial, teste de envio,
  próximas programações, clientes sincronizados, histórico, opt-outs, pausar.

## Arquivos

- `server.js` — servidor completo (painel + agendador + canais)
- `install.sh` — instalador/atualizador para a VPS
- Dados e segredos: `/var/lib/rec-bot/state.json` (permissão 600) e
  `/etc/rec-bot.env` (600). Nenhum segredo fica no código/GitHub.
