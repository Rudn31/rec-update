# REC Bot WhatsApp — Guia completo de instalação do zero

Guia para instalar, configurar e deixar funcionando o **bot WhatsApp de cobrança
do REC Control Cliente**, do começo ao fim, sem precisar de ajuda. Serve para:

- instalar numa **VPS nova** (troca de servidor);
- **reinstalar/atualizar** na mesma VPS (não perde senha, token, sessão nem histórico);
- reconfigurar o celular, o app ou o WhatsApp oficial depois de uma troca de aparelho.

> ⚠ **Nunca coloque senha, token ou foto da tela com senha/token em conversa,
> grupo ou GitHub.** Neste guia não existe nenhum segredo: a senha do painel e
> o token do app são gerados na sua VPS na primeira instalação e ficam só lá.

---

## 1. O que é o bot e como ele funciona

O bot envia sozinho a mensagem de mensalidade para o WhatsApp de cada cliente
(mãe), no **dia e horário programados no aplicativo** REC Control Cliente.
Você programa uma vez e ele trabalha sozinho na VPS, mesmo com o aplicativo
fechado e o celular desligado.

### Os dois canais de envio

Você escolhe no aplicativo qual canal usar — inclusive um como **reserva** do outro:

1. **Meu número** — o bot conecta no seu WhatsApp pelo **QR Code**, igual ao
   WhatsApp Web (Aparelhos conectados). Sem custo por mensagem. É uma conexão
   **não oficial**: envie só para clientes conhecidos, com intervalo entre as
   mensagens (padrão de 20 a 40 segundos), para reduzir o risco de o WhatsApp
   limitar ou bloquear o seu número.
2. **WhatsApp oficial (Meta Cloud API)** — número comercial na plataforma da
   Meta. Para cobrança fora da janela de 24 horas usa um **template aprovado**
   pela Meta (modelo de mensagem). A Meta pode cobrar por conversa.

Se o canal principal estiver desconectado ou falhar antes de enviar, o bot
tenta o canal de reserva (se você tiver escolhido um). Se o envio ficar
incerto (a rede caiu no meio), ele **não** repete pelo reserva, para não
mandar duas vezes — fica registrado no histórico do painel.

### Regras que o bot já respeita sozinho

- **Quem já pagou a parcela não recebe** cobrança.
- Cliente que responder **PARAR** sai da lista e não recebe mais (dá para
  reativar no painel do bot, na parte de opt-outs).
- **Anti-duplicado:** a mesma cobrança não é enviada duas vezes para o mesmo
  cliente.
- Se o servidor estava desligado na hora programada, ele envia **no mesmo dia
  até as 20h** (depois disso, só na próxima programação).
- Todos os horários são do fuso **America/Sao_Paulo** (horário de Brasília).
- O servidor confere quem deve receber a cada 30 segundos e envia em fila,
  um cliente de cada vez, com intervalo entre as mensagens.
- O aplicativo sincroniza clientes, próxima parcela em aberto e programação
  com o servidor ao salvar dados e no botão **Sincronizar agora**. O endereço
  e o token ficam só no aparelho, fora do backup do app.

### Onde fica cada coisa

| Parte | Onde fica |
|---|---|
| Aplicativo (celular/Windows) | REC Control Cliente, aba **Bot** |
| Servidor do bot | Na VPS, serviço `rec-bot`, porta **8898** |
| Painel do bot (navegador) | **https://bot.recnetvpn.com** |
| Dados e histórico do bot | `/var/lib/rec-bot` na VPS |
| Senha do painel e token do app | `/etc/rec-bot.env` na VPS (só lá) |

O bot é um serviço **separado**: não mexe no painel RECNET nem em outros
painéis que estejam na mesma VPS.

---

## 2. Links fixos (guarde esta lista)

| Para quê | Endereço |
|---|---|
| **Painel do bot** (abrir no navegador, com cadeado) | https://bot.recnetvpn.com |
| **Endereço para colar na aba Bot do aplicativo** | `https://bot.recnetvpn.com` |
| Webhook da Meta (WhatsApp oficial) | `https://bot.recnetvpn.com/webhook/meta` |
| Baixar o aplicativo Android (APK) | https://github.com/Rudn31/rec-update/releases/download/android/REC-Control-Cliente.apk |
| Baixar o aplicativo Windows (instalador) | https://github.com/Rudn31/rec-update/releases/download/windows/REC-Control-Cliente-Setup.exe |
| Página de downloads Android | https://github.com/Rudn31/rec-update/releases/tag/android |
| Página de downloads Windows | https://github.com/Rudn31/rec-update/releases/tag/windows |
| Repositório do aplicativo (privado) | https://github.com/Rudn31/rec-control-cliente |
| Repositório público (atualização do app + instalador do bot) | https://github.com/Rudn31/rec-update |
| Este guia no GitHub | `bot/README.md` nos dois repositórios acima |
| Cloudflare (túnel do endereço com cadeado) | https://dash.cloudflare.com |
| Azure (se a VPS for da Azure) | https://portal.azure.com |

Os links de download sempre levam à versão mais recente do aplicativo.

---

## 3. Antes de começar — o que você precisa ter

1. **Uma VPS Ubuntu ou Debian** ligada, com acesso ao **terminal SSH como
   root** — é o mesmo lugar onde você roda o `key atualizar` (app de SSH no
   celular ou terminal do provedor da VPS).
2. **Um computador** (ou outro celular/tablet) para abrir o painel do bot e
   mostrar o QR Code. O QR precisa ser lido pela câmera do seu celular, então
   **não dá para ler o QR na tela do próprio celular**.
3. **Seu celular com o WhatsApp** do número que vai enviar as mensagens
   (para o canal "meu número").
4. **O aplicativo REC Control Cliente atualizado** (v20 ou mais nova) com os
   clientes cadastrados.
5. Se for usar o **WhatsApp oficial**: conta na Meta com número comercial,
   **Phone Number ID** e **token de acesso** da Meta (passo 7.2).
6. Papel e caneta (ou bloco de notas) para anotar a **senha do painel** e o
   **token do app** que aparecem no fim da instalação.

---

## 4. Instalar o bot na VPS (um comando)

### 4.1 Abrir o terminal da VPS

1. Abra o **app de SSH** que você usa (ou o terminal da VPS no painel do
   provedor).
2. Entre como **root** no IP da VPS — do mesmo jeito que você entra para
   rodar o `key atualizar`.
3. Deve aparecer a linha de comando esperando você digitar, algo como
   `root@rudnei:~#`. Se aparecer um menu (SSH-PLUS), saia dele para a linha
   de comando do Linux antes de colar o comando.

### 4.2 Rodar o instalador

Cole este comando inteiro e aperte **Enter**:

```bash
curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/bot/install.sh | sudo bash
```

O que o instalador faz sozinho:

- instala o **Node.js** (se ainda não tiver na VPS);
- baixa o bot do repositório público `rec-update`;
- cria o serviço **`rec-bot`** no systemd: ele **sobe sozinho quando a VPS
  liga** e **reinicia sozinho se cair**;
- deixa o bot rodando na **porta 8898**, separado de qualquer outro painel.

Na primeira vez pode demorar alguns minutos. **Não feche o terminal no meio.**

### 4.3 Anotar a senha e o token (importante!)

No fim da instalação aparece um quadro com:

- o endereço do painel do bot;
- a **senha do painel** (para entrar em https://bot.recnetvpn.com);
- o **token do app** (para colar na aba Bot do aplicativo).

**Anote os dois na hora.** Eles só aparecem assim na **primeira** instalação.
Não mande foto dessa tela para ninguém.

Se você esquecer depois, dá para rever os dois rodando no terminal da VPS:

```bash
sudo cat /etc/rec-bot.env
```

Anote e feche. Também **não mande foto disso**.

### 4.4 Atualizar depois (reinstalar sem perder nada)

Para atualizar o bot, é só **rodar o mesmo comando do instalador de novo**.
Ele atualiza o programa e **preserva** senha, token, sessão do WhatsApp,
clientes sincronizados e histórico. No fim ele avisa que foi uma atualização
e que senha/token foram preservados.

---

## 5. Endereço com cadeado: https://bot.recnetvpn.com

O painel do bot abre neste endereço, com cadeado e sem aviso de "não seguro":

**https://bot.recnetvpn.com**

Ele já está criado no **túnel da Cloudflare** chamado `recnet-painel` (o
mesmo túnel do painel RECNET), apontando para o bot dentro da VPS:

- `bot.recnetvpn.com` → `http://localhost:8898` (o bot)
- `painel.recnetvpn.com` → `http://localhost:8899` (o painel RECNET — não mexer)

Com o túnel, **não precisa liberar porta nenhuma** no firewall da VPS/Azure,
e o webhook da Meta funciona porque o endereço é HTTPS.

### 5.1 Se trocar de VPS (VPS nova)

O endereço https://bot.recnetvpn.com só funciona se o **conector do túnel
(cloudflared)** estiver rodando na VPS onde o bot está. Numa VPS nova, escolha
**uma** destas opções:

**Opção A — usar o mesmo túnel `recnet-painel` (recomendado):**

1. Entre em https://dash.cloudflare.com com a sua conta.
2. Abra **Zero Trust** → **Networks** → **Tunnels**.
3. Clique no túnel **`recnet-painel`** e copie o **token do túnel** (na aba
   de visão geral/instalação do conector).
4. Na VPS nova, instale o conector `cloudflared` seguindo o comando de
   instalação que a própria Cloudflare mostra naquela tela, colando o token
   **só no terminal da VPS** — nunca em conversa ou chat.
5. Confirme no painel da Cloudflare que o túnel ficou **Healthy** (saudável)
   e que as rotas continuam lá: `bot.recnetvpn.com` → `http://localhost:8898`
   e `painel.recnetvpn.com` → `http://localhost:8899`.
   - Atenção: se o painel RECNET continuar na VPS antiga e só o bot for para
     a nova, **não** use o mesmo túnel nas duas — use a Opção B para o bot,
     para não derrubar o painel RECNET.

**Opção B — criar um túnel novo só para o bot:**

1. Entre em https://dash.cloudflare.com → **Zero Trust** → **Networks** →
   **Tunnels** → **Create a tunnel** (criar túnel), nome por exemplo `rec-bot`.
2. Siga a tela de instalação do conector na VPS nova (colar o comando com o
   token só no terminal da VPS).
3. Na aba de rotas (**Public Hostnames / Routes**), adicione:
   - **Subdomain:** `bot`
   - **Domain:** `recnetvpn.com`
   - **Service Type:** `HTTP`
   - **URL:** `localhost:8898`
4. Salve. A Cloudflare cria o registro DNS sozinha. Se ela avisar que já
   existe um registro `bot`, apague/ajuste a rota antiga do túnel anterior
   antes, para não ficar duplicado.
5. Abra https://bot.recnetvpn.com e confira se aparece a tela de login do bot.

### 5.2 Alternativa sem túnel (não recomendado)

Sem o túnel, o painel só abre pelo IP com a porta, e é preciso **liberar a
porta 8898/TCP** no firewall do provedor da VPS. Na **Azure** é assim:

1. Abra https://portal.azure.com e entre na sua conta.
2. Vá em **Máquinas virtuais** e clique na sua VPS.
3. No menu dela, clique em **Rede** (ou **Configurações de rede**).
4. Clique em **Adicionar regra de porta de entrada**.
5. Preencha só isto:
   - **Porta de destino:** `8898`
   - **Protocolo:** `TCP`
   - **Ação:** `Permitir`
   - **Nome:** `REC-Bot-8898`
   - O resto deixe como está.
6. Clique em **Adicionar** e espere cerca de 1 minuto.
7. Abra `http://IP-DA-VPS:8898` no navegador (troque `IP-DA-VPS` pelo IP
   real da sua VPS).

Esse endereço é **HTTP, sem cadeado**: o navegador mostra aviso de "não
seguro", a senha trafega sem criptografia e o webhook da Meta não funciona.
Use só como quebra-galho; o certo é o https://bot.recnetvpn.com.

---

## 6. Abrir o painel do bot e entrar

1. No **computador**, abra o navegador (Chrome ou Edge).
2. Digite na barra de endereço: **https://bot.recnetvpn.com** e aperte
   **Enter**. Deve abrir **com cadeado**, sem aviso de "não seguro".
3. Deve aparecer a tela **"🤖 REC Bot WhatsApp"**, parte **Entrar**, com o
   campo **"Senha de admin (apareceu no fim da instalação)"** e o botão
   **Entrar**.
4. Digite a **senha do painel** que você anotou na instalação e clique em
   **Entrar**.
   - Essa senha **não** é a senha do painel RECNET nem a do WhatsApp.
   - Esqueceu? Rode `sudo cat /etc/rec-bot.env` no terminal da VPS para rever.
5. Dentro do painel você encontra: status dos dois canais, QR Code do seu
   número, configuração do WhatsApp oficial, envio de teste, clientes
   sincronizados, próximas programações, histórico de envios, opt-outs
   (quem respondeu PARAR), pausar/retomar, regenerar o token do app e
   trocar a senha.

Se a página não abrir, veja a seção 11 (Problemas e soluções), item
"Painel não abre".

---

## 7. Configurar os canais de envio (uma vez)

Configure pelo menos um canal. Se configurar os dois, no aplicativo você
escolhe qual é o principal e qual é o reserva.

### 7.1 Meu número (QR Code)

1. Com o painel do bot aberto **no computador** e já logado, procure a parte
   **Meu número**. Deve aparecer um **QR Code** grande.
   - Se estiver escrito "gerando" ou "aguardando", espere alguns segundos e
     recarregue a página (F5).
2. No **celular**, abra o **WhatsApp**.
3. Toque nos **três pontinhos ⋮** (canto superior direito).
4. Toque em **Aparelhos conectados**.
5. Toque em **Conectar um aparelho**.
6. Confirme com **digital ou PIN**, se o WhatsApp pedir.
7. **Aponte a câmera do celular para o QR Code** da tela do computador e
   segure firme até ler.
8. Espere o painel mudar para **"Conectado"** mostrando o seu número. Aí pode
   fechar o navegador: a conexão fica salva na VPS.
9. No WhatsApp do celular, em **Aparelhos conectados**, deve aparecer um
   aparelho novo conectado. **Não desconecte** ele, senão o bot para de enviar
   pelo seu número e você precisa ler o QR de novo.

Observações:

- O celular precisa estar com internet para conectar. Depois de conectado, o
  bot envia pela VPS; mas se o celular ficar muitos dias sem internet, o
  WhatsApp pode derrubar o aparelho conectado e será preciso ler o QR de novo.
- Se trocar de celular ou de número, repita este passo lendo o QR novo. Se o
  painel mostrar uma sessão antiga travada, use o botão de
  **desconectar/limpar sessão** no painel e leia o QR de novo.
- Risco do número pessoal: é conexão não oficial. Envie só para clientes
  conhecidos, mantenha o intervalo entre mensagens (20–40 segundos) e não
  use para propaganda em massa, para reduzir risco de limitação/bloqueio.

### 7.2 WhatsApp oficial (Meta)

Só precisa desta parte se for usar o canal oficial.

1. Na Meta, tenha a conta comercial com o número do WhatsApp oficial e pegue:
   - **Phone Number ID** (ID do número de telefone);
   - **token de acesso** (access token) da Meta.
2. No **painel do bot** (https://bot.recnetvpn.com), na parte do **WhatsApp
   oficial**, cole o **Phone Number ID** e o **token** e salve.
   - O token fica guardado **só no servidor** (arquivo com permissão
     restrita) e nunca aparece inteiro de volta na tela.
3. Crie e aprove na Meta o **template** (modelo de mensagem) abaixo. Sem
   template aprovado, a cobrança fora da janela de 24 horas não sai pelo
   canal oficial.
   - **Nome:** `cobranca_mensalidade`
   - **Idioma:** `pt_BR`
   - **Categoria:** Utilidade
   - **Corpo:**
     `Olá, {{1}}! Passando para lembrar da mensalidade de {{2}}: {{3}}, com vencimento em {{4}}. Qualquer dúvida, estou à disposição. Obrigado!`
   - **Parâmetros, nesta ordem:** `nome,aluno,valor,vencimento`
     ({{1}} = nome da mãe, {{2}} = aluno, {{3}} = valor, {{4}} = vencimento)
4. No painel do bot, confira o **nome/idioma do template** e a **ordem dos
   parâmetros** iguais aos de cima, e o modo de envio em **template**
   (texto livre só funciona dentro da janela de 24 horas de conversa).
5. **Webhook** (para receber status de entrega e o PARAR pelo canal oficial):
   - Na Meta, cadastre a URL de callback:
     `https://bot.recnetvpn.com/webhook/meta`
   - Use o **verify token** que o painel do bot mostra na parte do oficial.
   - Enviar pelo oficial funciona **sem** webhook; o webhook é para status e
     opt-out. Ele exige o endereço HTTPS (o do túnel serve).

---

## 8. Ligar o aplicativo ao bot

### 8.1 Atualizar o aplicativo

O bot funciona com o aplicativo **v20 ou mais novo**.

1. Faça **backup** antes: no aplicativo, botão **Backup** → baixar o arquivo
   `.json` e guardar (WhatsApp, e-mail ou nuvem).
2. Se aparecer o aviso de atualização no aplicativo, toque em **Atualizar**.
3. Ou instale por cima a versão nova pelos links da seção 2 (APK no Android,
   instalador no Windows). **Instalar por cima mantém os dados** salvos no
   aparelho.
4. No Android, se pedir, permita instalar de fontes desconhecidas.

### 8.2 Colar endereço e token e sincronizar

1. Abra o aplicativo e toque na aba **🤖 Bot**.
2. No campo do **endereço do servidor**, cole exatamente:
   `https://bot.recnetvpn.com`
3. No campo do **token**, cole o **token do app** que você anotou no fim da
   instalação (se esqueceu: `sudo cat /etc/rec-bot.env` na VPS).
4. Toque em **Sincronizar agora**.
5. Deve aparecer o status da sincronização como feita (data/hora da última
   sincronização). Se der erro, confira endereço e token sem espaços no
   começo/fim e tente de novo (seção 11).
6. Depois disso, o aplicativo sincroniza sozinho ao salvar dados. O endereço
   e o token ficam guardados **só no aparelho**, fora do backup `.json` — se
   trocar de celular, cole os dois de novo nesta tela.

### 8.3 Preencher o WhatsApp de cada cliente

Sem telefone cadastrado, o cliente **não recebe** mensagem.

1. No aplicativo, abra o cadastro de cada cliente/mãe (ou toque em **Editar**
   na lista **Programação individual** da aba Bot).
2. Preencha o campo **WhatsApp com DDD** (ex.: `15 99701-6696`).
3. Salve. Repita para todos os clientes.
4. Na lista **Programação individual** da aba Bot, quem estiver sem telefone
   aparece como **"sem WhatsApp cadastrado"** — confira até não sobrar nenhum
   cliente que deve receber.

---

## 9. Programar as mensagens

### 9.1 Programação para todos

Na aba **Bot** do aplicativo, na parte da **programação para todos**:

1. **Ativar/pausar** o envio automático.
2. **Canal:** meu número / oficial / meu número com oficial de reserva /
   oficial com meu número de reserva.
3. **Regra do dia:** quantos dias **antes** do vencimento, **no dia**, quantos
   dias **depois** — ou um **dia fixo do mês** (ex.: todo dia 10). Se o dia
   fixo for 31 e o mês tiver 30 dias (ou fevereiro), o bot ajusta para o
   último dia do mês.
4. **Horário** do envio (ex.: 9h). Evite horário de madrugada.
5. **Público:** só pendentes / só atrasados / todos com parcela em aberto.
   Quem já pagou integral não recebe; quem pagou parcial recebe pelo valor
   que falta.
6. Toque em **Salvar programação de todos**.
7. Toque em **Sincronizar agora** para mandar a programação para o servidor.

### 9.2 Programação individual de cada cliente

Cada cliente pode ter a programação dele, que **vence** a programação de
todos. Na aba **Bot**, lista **Programação individual**, toque em **Editar**
no cliente:

1. Escolha: **usar padrão** (segue a programação de todos), **não enviar**
   (esse cliente nunca recebe) ou **personalizado** (regra de dia, horário e
   canal só dele).
2. **Chave Pix deste cliente:** a chave Pix **dele** — cada cliente tem a sua.
   Na lista aparece "Pix cadastrado" ou "sem Pix".
3. **Texto da mensagem deste cliente:** o texto **dele** — cada cliente tem o
   seu. Já vem preenchido com o texto padrão; ajuste como quiser. O texto e a
   chave Pix individuais valem **mesmo se o cliente usar a programação de
   todos** para dia/horário/canal. Salvar um cliente **não altera** os outros.
4. Use as **variáveis** no texto — o bot troca sozinho na hora de enviar:
   - `{nome}` — nome da mãe/cliente
   - `{aluno}` — nome do aluno
   - `{valor}` — valor da parcela (ou o que falta pagar)
   - `{vencimento}` — data de vencimento
   - `{parcela}` — número da parcela
   - `{pix}` — chave Pix daquele cliente
   - Exemplo de texto:
     `Olá, {nome}! Passando para lembrar da mensalidade de {aluno}: {valor}, com vencimento em {vencimento} (parcela {parcela}). Chave Pix: {pix}. Qualquer dúvida, estou à disposição. Obrigado!`
5. Salve o cliente e toque em **Sincronizar agora** na aba Bot.

Cliente novo já nasce com o texto padrão preenchido e Pix vazio: é só
preencher telefone e Pix dele no Editar.

---

## 10. Testar antes de ativar para os clientes

1. No **painel do bot** (https://bot.recnetvpn.com), use o **envio de teste**:
   digite **o seu próprio número** com DDD, um texto de teste e o canal que
   você vai usar (teste um canal de cada vez, se for usar os dois).
2. Confira se a mensagem chegou no seu WhatsApp.
   - Não chegou pelo meu número? Veja se o painel mostra **"Conectado"** e se
     o aparelho conectado continua no seu WhatsApp.
   - Não chegou pelo oficial? Confira Phone Number ID, token, template
     aprovado e o erro que aparece no histórico do painel.
3. Confira no painel as **próximas programações**: quem vai receber, em que
   dia e horário. Se alguém estiver errado, corrija no aplicativo e
   sincronize de novo.
4. Só depois do teste funcionando, **ative o envio automático** na aba Bot do
   aplicativo e salve/sincronize.
5. No primeiro dia de envio de verdade, confira o **histórico** no painel do
   bot: quem recebeu, quem falhou e o motivo.

---

## 11. Problemas e soluções

### Painel não abre (https://bot.recnetvpn.com não carrega)

Confira nesta ordem:

1. **O bot está instalado e rodando na VPS?** No terminal da VPS:
   `systemctl status rec-bot` — deve estar `active (running)`. Se não
   estiver, rode o instalador de novo (seção 4.2) ou
   `sudo systemctl restart rec-bot`.
2. **O túnel da Cloudflare está conectado?** Em https://dash.cloudflare.com →
   **Zero Trust** → **Networks** → **Tunnels** → `recnet-painel`: deve estar
   **Healthy** e com a rota `bot.recnetvpn.com` → `http://localhost:8898`.
   Se trocou de VPS, o conector do túnel precisa estar instalado na VPS nova
   (seção 5.1).
3. **Digitou o endereço certo?** É `https://bot.recnetvpn.com`, sem porta no
   final. Aperte Enter na barra de endereço (não o botão "Atualizar" da
   página de erro).
4. Se estiver tentando pelo IP (`http://IP:8898`) e não abrir, quase sempre
   é a **porta 8898 bloqueada** no provedor/Azure (seção 5.2). Pelo endereço
   com cadeado isso não acontece.

### Aviso de "não seguro" / "mensagem não segura"

Você abriu pelo endereço antigo com IP (`http://IP:8898`), que é HTTP sem
cadeado. Use **https://bot.recnetvpn.com** no navegador **e** na aba Bot do
aplicativo. Não precisa liberar porta na Azure usando esse endereço.

### QR Code não aparece ou não conecta

1. Recarregue a página do painel (F5) e espere alguns segundos.
2. Confira se o painel mostra algum **motivo da queda** na parte Meu número —
   ele tenta reconectar sozinho.
3. No celular: WhatsApp → **Aparelhos conectados** — se houver um aparelho
   antigo do bot travado, desconecte ele.
4. No painel do bot, use **desconectar/limpar sessão** e leia o QR de novo
   (seção 7.1), com o celular com internet boa e a tela do computador bem
   visível para a câmera.
5. Se o QR expirar (ele troca de tempos em tempos), é só ler o QR novo que
   estiver na tela.

### Esqueci a senha do painel ou o token do app

No terminal da VPS, rode:

```bash
sudo cat /etc/rec-bot.env
```

Anote a senha e o token. Não mande foto dessa tela para ninguém. Se quiser
trocar a senha, entre no painel e use a opção de trocar senha; para gerar um
token novo do app, use **regenerar token** no painel e cole o token novo na
aba Bot do aplicativo (o antigo para de funcionar).

### Aplicativo não sincroniza

1. Na aba **Bot** do aplicativo, confira o endereço exatamente
   `https://bot.recnetvpn.com` (com `https`, sem porta, sem espaço no fim).
2. Confira o token colado (sem espaço no começo/fim). Se regenerou o token no
   painel, cole o novo.
3. Toque em **Sincronizar agora** de novo, com o celular com internet.
4. Abra https://bot.recnetvpn.com no navegador: se o painel não abrir, o
   problema é servidor/túnel (veja "Painel não abre" acima), não o aplicativo.

### Cliente não recebeu a mensagem

Confira nesta ordem:

1. **Telefone:** o WhatsApp com DDD está preenchido no cadastro dele? Na
   lista Programação individual ele aparece sem o aviso "sem WhatsApp
   cadastrado"?
2. **Pagamento:** ele já pagou a parcela? Quem pagou não recebe (é o certo).
3. **Programação:** a regra de dia/horário já chegou? O cliente está como
   "não enviar" no individual? O público escolhido (pendentes/atrasados)
   inclui ele?
4. **Opt-out:** ele respondeu **PARAR** alguma vez? Veja os opt-outs no
   painel do bot e reative se for o caso.
5. **Canal:** meu número está "Conectado" no painel? Oficial está com
   template aprovado? Veja o **histórico** no painel: lá fica registrado
   enviado/falhou e o motivo do erro.
6. **Sincronização:** depois de mudar qualquer coisa no aplicativo, tocou em
   **Sincronizar agora**? O servidor só sabe o que foi sincronizado.

### Mensagem duplicada ou para quem já pagou

O bot tem anti-duplicado e pula quem pagou **conforme a última
sincronização**. Se você registrar um pagamento no aplicativo, sincronize
(ou salve algo, que sincroniza sozinho) para o servidor ficar sabendo antes
do horário do envio.

### Risco de bloqueio do número pessoal

O canal "meu número" é conexão não oficial. Para reduzir o risco: envie só
para clientes conhecidos (mães dos alunos), mantenha o intervalo de 20–40
segundos entre mensagens, não mande propaganda em massa e respeite quem
responder PARAR. Se o volume crescer muito, prefira o canal oficial.

---

## 12. Manutenção e comandos úteis na VPS

Todos no terminal SSH da VPS, como root:

| Para quê | Comando |
|---|---|
| Ver se o bot está rodando | `systemctl status rec-bot` |
| Reiniciar o bot | `sudo systemctl restart rec-bot` |
| Ver os últimos registros/erros | `journalctl -u rec-bot -n 50 --no-pager` |
| Rever senha do painel e token do app | `sudo cat /etc/rec-bot.env` |
| Atualizar o bot (preserva tudo) | `curl -fsSL https://raw.githubusercontent.com/Rudn31/rec-update/main/bot/install.sh \| sudo bash` |

Arquivos importantes na VPS:

- **`/var/lib/rec-bot`** — dados do bot: clientes sincronizados, programação,
  histórico, opt-outs e a sessão do WhatsApp do seu número.
- **`/etc/rec-bot.env`** — segredos: senha do painel e token do app (e a
  configuração do oficial fica guardada no servidor com permissão restrita).

**Para migrar de VPS mantendo tudo** (sessão do WhatsApp, histórico, senha e
token): faça backup de `/var/lib/rec-bot` e de `/etc/rec-bot.env` na VPS
antiga, instale o bot na VPS nova (seção 4), restaure esses dois no mesmo
lugar, reinicie com `sudo systemctl restart rec-bot` e ligue o túnel na VPS
nova (seção 5.1). Sem restaurar o backup, é uma instalação do zero: senha e
token novos, ler o QR de novo e sincronizar o aplicativo de novo.

Nenhum segredo fica no código nem no GitHub: senha, token e sessão existem
só na VPS.

---

## 13. Checklist final — conferência completa

Marque um por um; só ative para os clientes com tudo conferido:

- [ ] Bot instalado na VPS (instalador rodou até o fim, sem erro)
- [ ] Senha do painel e token do app anotados e guardados
- [ ] https://bot.recnetvpn.com abre **com cadeado** e entra com a senha
- [ ] Meu número: QR lido e painel mostrando **"Conectado"** (se for usar)
- [ ] Oficial: Phone Number ID + token salvos e template
      `cobranca_mensalidade` aprovado (se for usar)
- [ ] Aplicativo atualizado (v20+) e backup `.json` feito
- [ ] Aba Bot do app com `https://bot.recnetvpn.com` + token e
      **Sincronizar agora** funcionando
- [ ] WhatsApp com DDD preenchido em todos os clientes que devem receber
- [ ] Programação de todos salva (canal, dia, horário, público)
- [ ] Individual conferido: texto e chave Pix de cada cliente, quem é
      "não enviar" marcado
- [ ] **Envio de teste para o seu próprio número** recebido nos canais que
      vai usar
- [ ] Próximas programações conferidas no painel do bot
- [ ] Envio automático **ativado** no aplicativo e sincronizado
- [ ] Primeiro dia: histórico do painel conferido (enviados/falhas)

---

## 14. Arquivos do bot (para referência)

- `bot/server.js` — servidor completo (painel + agendador + os dois canais)
- `bot/install.sh` — instalador/atualizador para a VPS
- `bot/package.json` — dependências do servidor
- `bot/README.md` — este guia (idêntico nos dois repositórios)
- Dados e segredos na VPS: `/var/lib/rec-bot` e `/etc/rec-bot.env`
  (permissão restrita). Nenhum segredo fica no código/GitHub.
