'use strict';
/* Guarda de atualizacao automatica: se a versao nova nao subir apos 2
   tentativas, restaura o backup da anterior e sai (systemd religa). */
try {
  const _fs = require('fs'), _path = require('path');
  const _dd = process.env.DATA_DIR || _path.join(__dirname, 'data');
  const _pf = _path.join(_dd, 'update-pending.json');
  if (_fs.existsSync(_pf)) {
    const _p = JSON.parse(_fs.readFileSync(_pf, 'utf8'));
    _p.tentativas = (_p.tentativas || 0) + 1;
    if (_p.tentativas >= 3 && _p.backupDir && _fs.existsSync(_p.backupDir)) {
      for (const _f of ['server.js', 'package.json', 'README.md']) {
        const _src = _path.join(_p.backupDir, _f);
        if (_fs.existsSync(_src)) _fs.copyFileSync(_src, _path.join(__dirname, _f));
      }
      _fs.writeFileSync(_path.join(_dd, 'auto-update.json'), JSON.stringify({ ativada: true, versaoRecusada: _p.para, ultimaConferencia: new Date().toISOString(), ultimoResultado: 'versao v' + _p.para + ' nao subiu; voltou para a anterior (v' + _p.de + ') e nao tenta essa versao de novo' }));
      _fs.unlinkSync(_pf);
      console.error('auto-update: rollback para v' + _p.de);
      process.exit(1);
    }
    _fs.writeFileSync(_pf, JSON.stringify(_p));
  }
} catch (e) { if (e && e.code !== 'ENOENT') console.error('guarda auto-update:', e.message); }
/* REC Bot WhatsApp — servidor do bot do REC Control Cliente.
   Canais: numero pessoal (WhatsApp Web via Baileys/QR) e WhatsApp oficial (Meta Cloud API).
   Sem segredos no codigo: senha/token vem do ambiente (instalador) e ficam em DATA_DIR/state.json (600). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = +(process.env.PORT || 8898);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const MOCK = process.env.MOCK === '1';
const MOCK_FAIL = process.env.MOCK_FAIL_CHANNEL || '';
const TZ = 'America/Sao_Paulo';
const VERSAO_SERVIDOR = 36; // exposta no painel e na sincronizacao (app detecta servidor antigo)
fs.mkdirSync(DATA_DIR, { recursive: true });
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const WA_DIR = path.join(DATA_DIR, 'wa-session');

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = (n = 24) => crypto.randomBytes(n).toString('base64url');
const nowISO = () => new Date().toISOString();
const soDigitos = s => String(s || '').replace(/\D/g, '');
function normPhone(s) { let d = soDigitos(s); if (d.startsWith('00')) d = d.slice(2); if (d.length === 10 || d.length === 11) d = '55' + d; return d; }
const brl = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtData = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';

function estadoPadrao() {
  return {
    adminPassHash: process.env.ADMIN_PASSWORD ? sha(process.env.ADMIN_PASSWORD) : sha('admin'),
    appToken: process.env.APP_TOKEN || rand(24),
    sessionSecret: rand(32),
    paused: false,
    intervalMinSec: 0, intervalMaxSec: 0, // hora exata: sem espera entre envios (padrao)
    horaExataV1: true,
    meta: { phoneNumberId: '', token: '', graphVersion: 'v21.0', mode: 'template', templateName: 'cobranca_mensalidade', templateLang: 'pt_BR', templateParams: ['nome', 'aluno', 'valor', 'vencimento'], verifyToken: rand(18) },
    sync: null,           // {recebidoEm, config, clientes:[...]}
    optouts: {},          // telefone -> {em, origem}
    cancelados: {},       // clienteId -> {em, salvoAte, nome}: programacoes removidas no painel (v27)
    sentKeys: {},         // chave anti-duplicado -> {em, canal, resultado}
    attempts: {},         // chave -> {n, ultima}
    history: [],          // {id, em, clienteId, nome, telefone, canal, resultado, detalhe, messageId}
  };
}
let S;
try { S = Object.assign(estadoPadrao(), JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))); }
catch (e) { S = estadoPadrao(); }
S.meta = Object.assign(estadoPadrao().meta, S.meta || {});
/* hora exata: instalacoes antigas tinham intervalo 20-40s que atrasava quem
   caia no mesmo minuto; na primeira subida desta versao zera o intervalo. */
if (!S.horaExataV1) { S.intervalMinSec = 0; S.intervalMaxSec = 0; S.horaExataV1 = true; }
if (!S.meta.verifyToken) S.meta.verifyToken = rand(18);
if (!S.cancelados || typeof S.cancelados !== 'object') S.cancelados = {};
if (!S.sessionSecret) S.sessionSecret = rand(32); // sessao do painel sobrevive a reinicio
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(S), { mode: 0o600 }); fs.renameSync(STATE_FILE + '.tmp', STATE_FILE); try { fs.chmodSync(STATE_FILE, 0o600); } catch (e) {} }
    catch (e) { console.error('salvar estado:', e.message); }
  }, 150);
}
function saveNow() { // senha/sessao: grava ja, sem esperar o debounce
  clearTimeout(saveT);
  try { fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(S), { mode: 0o600 }); fs.renameSync(STATE_FILE + '.tmp', STATE_FILE); try { fs.chmodSync(STATE_FILE, 0o600); } catch (e) {} }
  catch (e) { console.error('salvar estado:', e.message); }
}
save();

/* ---------- fuso America/Sao_Paulo ---------- */
function agoraSP(d) {
  if (!d) d = (MOCK && process.env.MOCK_NOW) ? new Date(process.env.MOCK_NOW) : new Date();
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(d);
  const o = {}; p.forEach(x => o[x.type] = x.value);
  const hh = o.hour === '24' ? 0 : +o.hour;
  return { date: `${o.year}-${o.month}-${o.day}`, time: `${String(hh).padStart(2, '0')}:${o.minute}`, seconds: +o.second, minutes: hh * 60 + (+o.minute), epoch: d.getTime() };
}
/* instante exato (epoch ms) de uma data+hora de parede em America/Sao_Paulo */
function spWallToEpoch(dateStr, timeStr) {
  const [y, mo, da] = dateStr.split('-').map(Number);
  const [hh, mm] = String(timeStr || '09:00').split(':').map(Number);
  let epoch = Date.UTC(y, mo - 1, da, hh || 0, mm || 0, 0);
  for (let i = 0; i < 2; i++) {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date(epoch));
    const o = {}; p.forEach(x => o[x.type] = x.value);
    const paredeComoUTC = Date.UTC(+o.year, +o.month - 1, +o.day, o.hour === '24' ? 0 : +o.hour, +o.minute, +o.second);
    epoch += Date.UTC(y, mo - 1, da, hh || 0, mm || 0, 0) - paredeComoUTC;
  }
  return epoch;
}
const addDays = (dateStr, n) => { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function clampDay(y, m, day) { const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`; }

/* ---------- regra de envio ---------- */
function configEfetiva(cliente, geral) {
  const b = cliente.bot || {};
  if (b.mode === 'off') return null;
  // texto e Pix sao individuais do cliente (app v20+); geral.text/geral.pix sao reserva p/ payload antigo (v19)
  const texto = b.text || geral.text;
  const pix = typeof b.pix === 'string' ? b.pix : (geral.pix || '');
  if (b.mode === 'custom') return Object.assign({}, geral, { channel: b.channel, ruleType: b.ruleType, ruleDays: b.ruleDays, fixedDay: b.fixedDay, time: b.time, text: texto, pix });
  return Object.assign({}, geral, { text: texto, pix });
}
const pixDoCliente = (cliente, geral) => {
  const b = (cliente && cliente.bot) || {};
  return typeof b.pix === 'string' ? b.pix : ((geral && geral.pix) || '');
};
function dataEnvio(cfg, vencimento) {
  if (!vencimento) return null;
  if (cfg.ruleType === 'nodia') return vencimento;
  if (cfg.ruleType === 'depois') return addDays(vencimento, +(cfg.ruleDays || 0));
  if (cfg.ruleType === 'fixo') return clampDay(+vencimento.slice(0, 4), +vencimento.slice(5, 7), +(cfg.fixedDay || 10));
  return addDays(vencimento, -(+(cfg.ruleDays || 0))); // antes
}
function renderText(texto, cliente, geral) {
  const p = cliente.parcela || {};
  const pix = String(pixDoCliente(cliente, geral) || '').trim();
  const vars = {
    nome: cliente.nome || '', aluno: cliente.aluno || cliente.nome || '',
    valor: brl(p.valor), vencimento: fmtData(p.vencimento),
    parcela: p.numero ? (p.total > 1 ? `${p.numero}/${p.total}` : String(p.numero)) : '',
    pix,
  };
  const original = String(texto || '');
  let out = original.replace(/\{(nome|aluno|valor|vencimento|parcela|pix)\}/g, (m, k) => vars[k]);
  /* Chave Pix pre-definida vai junto com a mensagem (v23): se o texto nao
     tiver {pix} nem a chave escrita, anexa no fim. Com {pix}, ela ja entrou
     no lugar e nao duplica. Chave vazia: sem Pix e sem linha sobrando. */
  if (!pix) {
    out = out.replace(/^.*\bChave Pix\s*:\s*$/gim, '').replace(/\n{3,}/g, '\n\n').trim();
  } else if (!/\{pix\}/.test(original) && !out.includes(pix)) {
    out = out.trimEnd() + '\n\nChave Pix: ' + pix;
  }
  return out;
}
function chaveEnvio(cliente, cfg, sendDate) {
  const p = cliente.parcela || {};
  return [cliente.id, p.numero || 0, p.vencimento || '', cfg.ruleType, cfg.ruleDays || 0, cfg.fixedDay || 0, sendDate].join('|');
}
/* proximas programacoes (previa) e devidas agora.
   Formato novo (app v21): cada cliente tem duas caixas (Vencimento e 5o dia util),
   cada uma com dia do mes + mensagem; dispara 1x por mes para cada parcela em aberto
   (mes da parcela), anti-duplicado por cliente+parcela+caixa.
   Payload antigo (sem caixas) continua funcionando pela regra antiga. */
function programacoes(hoje) {
  const out = [];
  if (!S.sync || !S.sync.config) return out;
  const geral = S.sync.config;
  for (const c of S.sync.clientes || []) {
    if (!c.telefone) continue;
    if (S.optouts[c.telefone]) continue;
    const b = c.bot || {};
    if (S.cancelados[c.id]) continue;  // removido no painel (v27): nao programa nem envia
    if (b.ativo === false) continue;  // mensagens desativadas p/ este cliente (app v24; sem o campo = ativado)
    if (Array.isArray(b.caixas)) {
      const parcelas = (Array.isArray(c.parcelas) && c.parcelas.length)
        ? c.parcelas
        : (c.parcela ? [Object.assign({ pago: false }, c.parcela)] : []);
      for (const par of parcelas) {
        if (!par || par.pago || !par.vencimento) continue;   // parcela paga nao recebe
        for (const cx of b.caixas) {
          const dia = parseInt(cx && cx.dia, 10);
          const texto = String((cx && cx.texto) || '').trim();
          if (!(dia >= 1 && dia <= 31) || !texto) continue;  // caixa vazia nao envia
          const sendDate = clampDay(+par.vencimento.slice(0, 4), +par.vencimento.slice(5, 7), dia);
          const caixaId = cx.id || cx.nome || 'caixa';
          const key = [c.id, par.numero || 0, par.vencimento, caixaId, sendDate].join('|');
          out.push({
            cliente: Object.assign({}, c, { parcela: par }),
            cfg: { channel: b.channel || 'meu', time: b.time || '09:00', text: texto, pix: typeof b.pix === 'string' ? b.pix : '' },
            caixa: { id: caixaId, nome: cx.nome || caixaId },
            parcela: par, sendDate, time: b.time || '09:00', key, jaEnviado: !!S.sentKeys[key],
          });
        }
      }
      continue;
    }
    /* legado: uma regra, proxima parcela */
    if (!c.parcela) continue;
    const cfg = configEfetiva(c, geral);
    if (!cfg) continue;
    const sendDate = dataEnvio(cfg, c.parcela.vencimento);
    if (!sendDate) continue;
    const situacaoNoDia = c.parcela.vencimento < sendDate ? 'atrasado' : 'pendente';
    if (geral.audience === 'pendentes' && situacaoNoDia !== 'pendente') continue;
    if (geral.audience === 'atrasados' && situacaoNoDia !== 'atrasado') continue;
    out.push({ cliente: c, cfg, caixa: null, parcela: c.parcela, sendDate, time: cfg.time || '09:00', key: chaveEnvio(c, cfg, sendDate), jaEnviado: !!S.sentKeys[chaveEnvio(c, cfg, sendDate)] });
  }
  for (const p of out) { p.epoch = spWallToEpoch(p.sendDate, p.time); p.horarioCliente = p.time; p.espacadoMin = 0; }
  /* seguranca: o app novo nao deixa dois clientes no mesmo horario; se mesmo
     assim chegarem iguais (app antigo), espacar 1 minuto por cliente na ordem
     da sincronizacao (primeiro na hora, proximo +1min...), nunca todos juntos */
  const ordemCliente = new Map((S.sync.clientes || []).map((c, i) => [c.id, i]));
  const grupos = new Map();
  for (const p of out) {
    const g = p.sendDate + ' ' + p.time;
    if (!grupos.has(g)) grupos.set(g, new Map());
    const clientes = grupos.get(g);
    if (!clientes.has(p.cliente.id)) clientes.set(p.cliente.id, clientes.size);
  }
  for (const p of out) {
    const clientes = grupos.get(p.sendDate + ' ' + p.time);
    if (clientes.size > 1) {
      const slot = [...clientes.keys()].sort((a, b) => (ordemCliente.get(a) ?? 0) - (ordemCliente.get(b) ?? 0)).indexOf(p.cliente.id);
      p.espacadoMin = slot;
      p.epoch += slot * 60 * 1000;
    }
  }
  return out.sort((a, b) => a.epoch - b.epoch);
}

/* ---------- canal meu numero (Baileys) ---------- */
const wa = { sock: null, status: MOCK ? 'conectado' : 'desconectado', numero: MOCK ? '5511999999999' : '', qrDataUrl: '', erro: '', starting: false, tentativas: 0 };
async function waStart() {
  if (MOCK || wa.starting || wa.sock) return;
  wa.starting = true;
  try {
    const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
    const pino = require('pino');
    const QRCode = require('qrcode');
    const { state, saveCreds } = await useMultiFileAuthState(WA_DIR);
    let version; try { version = (await fetchLatestBaileysVersion()).version; } catch (e) {}
    const sock = makeWASocket({ auth: state, version, logger: pino({ level: 'silent' }), printQRInTerminal: false, browser: ['REC Bot', 'Chrome', '1.0'] });
    wa.sock = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async u => {
      if (u.qr) { wa.status = 'aguardando_qr'; wa.tentativas = 0; wa.erro = ''; try { wa.qrDataUrl = await QRCode.toDataURL(u.qr); } catch (e) {} }
      if (u.connection === 'open') {
        wa.status = 'conectado'; wa.qrDataUrl = ''; wa.erro = ''; wa.tentativas = 0;
        wa.numero = soDigitos((sock.user && sock.user.id || '').split(':')[0].split('@')[0]);
        console.log('WhatsApp pessoal conectado:', wa.numero);
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
        wa.sock = null; wa.numero = '';
        if (code === DisconnectReason.loggedOut) {
          wa.status = 'desconectado'; wa.erro = 'Sessao encerrada no celular. Leia o QR de novo.';
          try { fs.rmSync(WA_DIR, { recursive: true, force: true }); } catch (e) {}
        } else {
          wa.status = 'reconectando';
          const msg = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.message;
          wa.erro = 'Conexao caiu' + (code ? ' (codigo ' + code + ')' : '') + (msg ? ': ' + String(msg).split('\n')[0] : '') + ' — tentando de novo sozinho.';
          console.log('WhatsApp pessoal caiu:', code, msg);
        }
        wa.starting = false;
        wa.tentativas++;
        setTimeout(() => waStart().catch(() => {}), Math.min(60000, 4000 * wa.tentativas));
      }
    });
    sock.ev.on('messages.upsert', m => {
      for (const msg of m.messages || []) {
        if (msg.key.fromMe) continue;
        const texto = (msg.message && (msg.message.conversation || (msg.message.extendedTextMessage || {}).text) || '').trim().toUpperCase();
        const tel = normPhone((msg.key.remoteJid || '').split('@')[0]);
        if (texto === 'PARAR' && tel) { S.optouts[tel] = { em: nowISO(), origem: 'meu numero' }; save(); console.log('opt-out', tel); }
      }
    });
  } catch (e) { wa.status = 'erro'; wa.erro = e.message; console.error('Baileys:', e.message); }
  wa.starting = false;
}
async function waLogout() {
  if (MOCK) { wa.status = 'desconectado'; wa.numero = ''; return; }
  try { if (wa.sock) await wa.sock.logout(); } catch (e) {}
  try { if (wa.sock) wa.sock.end(); } catch (e) {}
  wa.sock = null; wa.status = 'desconectado'; wa.numero = ''; wa.qrDataUrl = '';
  try { fs.rmSync(WA_DIR, { recursive: true, force: true }); } catch (e) {}
  setTimeout(() => waStart().catch(() => {}), 1500);
}
async function enviarMeuNumero(telefone, texto) {
  if (MOCK) {
    if (MOCK_FAIL === 'meu') throw Object.assign(new Error('mock: falha no meu numero'), { definitivo: true });
    if (wa.status !== 'conectado') throw Object.assign(new Error('meu numero desconectado'), { desconectado: true });
    return { messageId: 'mock-meu-' + rand(6) };
  }
  if (!wa.sock || wa.status !== 'conectado') throw Object.assign(new Error('meu numero desconectado (leia o QR no painel do bot)'), { desconectado: true });
  const jid = normPhone(telefone) + '@s.whatsapp.net';
  const r = await wa.sock.sendMessage(jid, { text: texto });
  return { messageId: r && r.key && r.key.id || '' };
}

/* ---------- canal oficial (Meta Cloud API) ---------- */
function metaConfigurado() { return !!(S.meta.phoneNumberId && S.meta.token); }
function buildTemplatePayload(telefone, cliente, geral) {
  const p = cliente.parcela || {};
  const valores = { nome: cliente.nome || '', aluno: cliente.aluno || cliente.nome || '', valor: brl(p.valor), vencimento: fmtData(p.vencimento), parcela: p.numero ? String(p.numero) : '', pix: pixDoCliente(cliente, geral) };
  return {
    messaging_product: 'whatsapp', to: normPhone(telefone), type: 'template',
    template: {
      name: S.meta.templateName, language: { code: S.meta.templateLang },
      components: [{ type: 'body', parameters: (S.meta.templateParams || []).map(k => ({ type: 'text', text: String(valores[k] != null ? valores[k] : '') })) }],
    },
  };
}
async function enviarOficial(telefone, texto, cliente, geral) {
  if (MOCK) {
    if (MOCK_FAIL === 'oficial') throw Object.assign(new Error('mock: falha no oficial'), { definitivo: true });
    return { messageId: 'mock-meta-' + rand(6) };
  }
  if (!metaConfigurado()) throw Object.assign(new Error('WhatsApp oficial nao configurado no painel do bot'), { desconectado: true });
  const payload = S.meta.mode === 'template' && cliente
    ? buildTemplatePayload(telefone, cliente, geral)
    : { messaging_product: 'whatsapp', to: normPhone(telefone), type: 'text', text: { body: texto } };
  let r;
  try {
    r = await fetch(`https://graph.facebook.com/${S.meta.graphVersion}/${S.meta.phoneNumberId}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.meta.token },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(30000),
    });
  } catch (e) { throw Object.assign(new Error('rede com a Meta falhou; envio incerto: ' + e.message), { incerto: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Meta: ' + ((j.error && j.error.message) || r.status)), { definitivo: true });
  return { messageId: j.messages && j.messages[0] && j.messages[0].id || '' };
}

/* ---------- envio com reserva ---------- */
function ordemCanais(channel) {
  return { meu: ['meu'], oficial: ['oficial'], meu_oficial: ['meu', 'oficial'], oficial_meu: ['oficial', 'meu'] }[channel] || ['meu'];
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function registrarHistorico(h) { S.history.unshift(Object.assign({ id: rand(8), em: nowISO() }, h)); S.history = S.history.slice(0, 500); save(); }
/* Meu numero: um envio por vez (o WhatsApp Web nao paraleliza bem), mas SEM
   espera artificial: o proximo comeca assim que o anterior termina de verdade.
   Intervalo >0 no painel e escolha do dono e atrasa os seguintes do mesmo minuto. */
let meuFila = Promise.resolve();
let meuUltimoFim = 0;
function enviarMeuNaFila(telefone, texto) {
  const tarefa = meuFila.then(async () => {
    const min = Math.max(0, +S.intervalMinSec || 0), max = Math.max(min, +S.intervalMaxSec || 0);
    if (meuUltimoFim && max > 0) {
      const espera = (min + Math.random() * (max - min)) * 1000 - (Date.now() - meuUltimoFim);
      if (espera > 0) await sleep(espera);
    }
    try { return await enviarMeuNumero(telefone, texto); }
    finally { meuUltimoFim = Date.now(); }
  });
  meuFila = tarefa.catch(() => {});
  return tarefa;
}
async function enviarComReserva(channel, telefone, texto, cliente, geral) {
  const erros = [];
  for (const canal of ordemCanais(channel)) {
    try {
      const r = canal === 'meu' ? await enviarMeuNaFila(telefone, texto) : await enviarOficial(telefone, texto, cliente, geral);
      return { canal, messageId: r.messageId, erros };
    } catch (e) {
      erros.push(canal + ': ' + e.message);
      if (e.incerto) throw Object.assign(e, { canal, erros }); // nao tenta reserva: pode duplicar
    }
  }
  throw Object.assign(new Error(erros.join(' | ')), { erros, desconectado: erros.every(x => /desconectado|nao configurado/.test(x)) });
}

/* ---------- agendador ---------- */
const emVoo = new Set(); // chaves sendo enviadas agora (anti-duplicado concorrente)
async function runScheduler(force) {
  const agora = agoraSP();
  const resultado = { verificados: 0, enviados: 0, pulados: 0, erros: [] };
  if (!S.sync || !S.sync.config || !S.sync.config.enabled || S.paused) { agendarProximo(); return resultado; }
  /* devida = chegou o segundo 00 do horario do cliente (ou passou, no catch-up
     do mesmo dia ate 20h). Todas as devidas disparam juntas, sem fila global:
     oficial em paralelo; meu numero em sequencia rapida sem espera artificial. */
  const devidas = programacoes(agora.date).filter(p => {
    if (p.sendDate !== agora.date || p.jaEnviado || emVoo.has(p.key)) return false;
    const limite = Math.max(spWallToEpoch(p.sendDate, '20:00'), p.epoch + 59 * 60 * 1000);
    return agora.epoch >= p.epoch && agora.epoch <= limite;
  });
  const tarefas = devidas.map(async p => {
    const att = S.attempts[p.key];
    if (!force && att && att.proxima && agora.epoch < att.proxima) { resultado.pulados++; return; }
    emVoo.add(p.key);
    resultado.verificados++;
    const inicioEpoch = (MOCK && process.env.MOCK_NOW) ? agora.epoch : Date.now();
    const atrasoSeg = Math.max(0, Math.round((inicioEpoch - p.epoch) / 1000));
    const base = {
      clienteId: p.cliente.id, nome: p.cliente.nome, telefone: p.cliente.telefone,
      caixa: p.caixa ? p.caixa.nome : '', parcela: p.parcela ? (p.parcela.numero + '/' + p.parcela.total) : '',
      programadoPara: new Date(p.epoch).toISOString(),
      horarioCliente: p.horarioCliente || p.time, espacadoMin: p.espacadoMin || 0,
      atrasoSeg, recuperacao: atrasoSeg > 60,
    };
    const texto = renderText(p.cfg.text, p.cliente, S.sync.config);
    try {
      const r = await enviarComReserva(p.cfg.channel, p.cliente.telefone, texto, p.cliente, S.sync.config);
      S.sentKeys[p.key] = { em: nowISO(), canal: r.canal, resultado: 'enviado', programadoPara: base.programadoPara, atrasoSeg };
      delete S.attempts[p.key]; save();
      registrarHistorico({ ...base, em: new Date(inicioEpoch).toISOString(), canal: r.canal, resultado: 'enviado' + (base.recuperacao ? ' (recuperacao: servidor fora na hora)' : ''), detalhe: r.erros.length ? 'reserva apos: ' + r.erros.join(' | ') : '', messageId: r.messageId, texto });
      resultado.enviados++;
    } catch (e) {
      resultado.erros.push(p.cliente.nome + ': ' + e.message);
      if (e.incerto) {
        S.sentKeys[p.key] = { em: nowISO(), canal: e.canal || '', resultado: 'incerto', programadoPara: base.programadoPara, atrasoSeg }; save();
        registrarHistorico({ ...base, em: new Date(inicioEpoch).toISOString(), canal: e.canal || '', resultado: 'incerto (nao repetido p/ nao duplicar)', detalhe: e.message, texto });
      } else {
        /* falhou antes de enviar: tenta de novo em 60s (e no catch-up ate 20h),
           sem travar os outros clientes do mesmo minuto */
        S.attempts[p.key] = { n: (att ? att.n : 0) + 1, ultima: Date.now(), proxima: agora.epoch + 60 * 1000 }; save();
        registrarHistorico({ ...base, em: new Date(inicioEpoch).toISOString(), canal: '', resultado: 'falhou', detalhe: e.message, texto });
        if (!e.desconectado && S.attempts[p.key].n >= 3) { S.sentKeys[p.key] = { em: nowISO(), canal: '', resultado: 'falhou', programadoPara: base.programadoPara, atrasoSeg }; save(); }
      }
    } finally { emVoo.delete(p.key); }
  });
  await Promise.all(tarefas);
  agendarProximo();
  return resultado;
}

/* timer alinhado ao proximo vencimento: acorda no segundo 00 do horario do
   proximo cliente (teto de 30s so para reavaliar mudancas de sync/pausa) */
let timerAgendador = null;
function agendarProximo() {
  clearTimeout(timerAgendador);
  if (MOCK && process.env.MOCK_NOW) return; // relogio simulado: teste chama runScheduler
  let delay = 30000;
  try {
    if (S.sync && S.sync.config && S.sync.config.enabled && !S.paused) {
      const agora = agoraSP();
      const futuras = programacoes(agora.date).filter(p => !p.jaEnviado && p.sendDate >= agora.date);
      for (const p of futuras) {
        let alvo = p.epoch;
        const att = S.attempts[p.key];
        if (att && att.proxima && alvo <= agora.epoch) alvo = att.proxima;
        if (alvo > agora.epoch) { delay = Math.min(delay, Math.max(0, alvo - agora.epoch)); break; }
        if (p.sendDate === agora.date) { delay = 0; break; } // devida agora (catch-up)
      }
    }
  } catch (e) { console.error('agendarProximo:', e.message); }
  timerAgendador = setTimeout(() => runScheduler(false).catch(e => console.error(e)), delay);
}


/* ---------- atualizacao automatica do servidor ----------
   Depois da instalacao (ultima vez com o comando), o servidor confere a
   cada 5 min o manifesto no repo publico e se atualiza sozinho: baixa so
   de raw.githubusercontent.com/Rudn31/rec-update/main/bot, confere sha256
   e sintaxe antes de trocar, faz backup, preserva dados/sessao/segredos
   (ficam fora da pasta do app) e sai para o systemd religar na versao
   nova. Se nao subir, a guarda no topo volta para a anterior. */
const UPDATE_BASE = process.env.REC_BOT_UPDATE_URL || 'https://raw.githubusercontent.com/Rudn31/rec-update/main/bot';
const UPDATE_MS = +(process.env.REC_BOT_UPDATE_MS || 5 * 60 * 1000);
const UPDATE_STATUS_FILE = path.join(DATA_DIR, 'auto-update.json');
let updateStatus = { ativada: process.env.REC_BOT_NO_AUTO_UPDATE !== '1', ultimaConferencia: null, ultimoResultado: 'ainda nao conferiu' };
try { updateStatus = Object.assign(updateStatus, JSON.parse(fs.readFileSync(UPDATE_STATUS_FILE, 'utf8'))); } catch (e) {}
updateStatus.ativada = process.env.REC_BOT_NO_AUTO_UPDATE !== '1';
function salvarUpdateStatus(resultado) {
  updateStatus.ultimaConferencia = nowISO();
  if (resultado) updateStatus.ultimoResultado = resultado;
  try { fs.writeFileSync(UPDATE_STATUS_FILE, JSON.stringify(updateStatus)); } catch (e) {}
}
let conferindoUpdate = false;
async function conferirAtualizacao(motivo) {
  if (!updateStatus.ativada || conferindoUpdate) return { atualizado: false };
  conferindoUpdate = true;
  try {
    const r = await fetch(UPDATE_BASE + '/version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('manifesto respondeu ' + r.status);
    const man = await r.json();
    const nova = +man.versao || 0;
    if (!(nova > VERSAO_SERVIDOR)) { salvarUpdateStatus('ja esta na versao mais nova (v' + VERSAO_SERVIDOR + ')'); return { atualizado: false }; }
    if (updateStatus.versaoRecusada && nova <= updateStatus.versaoRecusada) { salvarUpdateStatus('versao v' + nova + ' ja falhou ao subir antes; aguardando versao maior (continua na v' + VERSAO_SERVIDOR + ')'); return { atualizado: false }; }
    const arquivos = ['server.js', 'package.json', 'README.md'];
    const stage = path.join(__dirname, '.update-stage');
    fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
    for (const f of arquivos) {
      const esperado = man.arquivos && man.arquivos[f];
      if (!esperado) throw new Error('manifesto sem sha256 de ' + f);
      const fr = await fetch(UPDATE_BASE + '/' + f + '?t=' + Date.now(), { cache: 'no-store' });
      if (!fr.ok) throw new Error('download de ' + f + ' respondeu ' + fr.status);
      const buf = Buffer.from(await fr.arrayBuffer());
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      if (hash !== esperado) throw new Error('sha256 nao confere em ' + f + ' — atualizacao cancelada');
      fs.writeFileSync(path.join(stage, f), buf);
    }
    require('child_process').execFileSync(process.execPath, ['--check', path.join(stage, 'server.js')], { stdio: 'pipe' });
    const pkgNovo = fs.readFileSync(path.join(stage, 'package.json'), 'utf8');
    const pkgAtual = fs.existsSync(path.join(__dirname, 'package.json')) ? fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8') : '';
    const backupDir = path.join(DATA_DIR, 'backup-servidor-v' + VERSAO_SERVIDOR);
    fs.rmSync(backupDir, { recursive: true, force: true }); fs.mkdirSync(backupDir, { recursive: true });
    for (const f of arquivos) { const cur = path.join(__dirname, f); if (fs.existsSync(cur)) fs.copyFileSync(cur, path.join(backupDir, f)); }
    for (const f of arquivos) fs.renameSync(path.join(stage, f), path.join(__dirname, f));
    fs.rmSync(stage, { recursive: true, force: true });
    if (pkgNovo !== pkgAtual) {
      try { require('child_process').execSync('npm install --omit=dev --no-audit --no-fund', { cwd: __dirname, stdio: 'pipe', timeout: 180000 }); }
      catch (e) { console.error('auto-update npm:', e.message); }
    }
    fs.writeFileSync(path.join(DATA_DIR, 'update-pending.json'), JSON.stringify({ de: VERSAO_SERVIDOR, para: nova, backupDir, tentativas: 0, em: nowISO() }));
    salvarUpdateStatus('atualizando da v' + VERSAO_SERVIDOR + ' para a v' + nova + ' (' + (motivo || 'conferencia periodica') + '); reiniciando');
    console.log('auto-update: v' + VERSAO_SERVIDOR + ' -> v' + nova + ', reiniciando');
    setTimeout(() => process.exit(0), 600);
    return { atualizado: true, para: nova };
  } catch (e) {
    salvarUpdateStatus('conferencia falhou: ' + e.message + ' (continua na v' + VERSAO_SERVIDOR + ')');
    console.error('auto-update:', e.message);
    return { atualizado: false, erro: e.message };
  } finally { conferindoUpdate = false; }
}

/* ---------- HTTP ---------- */
function json(res, code, obj) { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }); res.end(b); }
function bodyJSON(req) { return new Promise((resolve, reject) => { let d = ''; req.on('data', c => { d += c; if (d.length > 5e6) req.destroy(); }); req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(e); } }); req.on('error', reject); }); }
function cookie(req, nome) { const m = ('; ' + (req.headers.cookie || '')).split('; ' + nome + '='); return m.length > 1 ? decodeURIComponent(m[1].split(';')[0]) : ''; }
function sessaoValida(req) {
  const c = cookie(req, 'recbot'); const [exp, sig] = c.split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(crypto.createHmac('sha256', S.sessionSecret).update(exp).digest('base64url')));
}
function novaSessao(res, req) {
  /* cookie assinado com o sessionSecret persistido no state: sobrevive a
     reinicio/atualizacao automatica do servidor (validade 30 dias) */
  const exp = String(Date.now() + 30 * 864e5);
  const sig = crypto.createHmac('sha256', S.sessionSecret).update(exp).digest('base64url');
  const seguro = req && String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
  res.setHeader('Set-Cookie', `recbot=${exp}.${sig}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax${seguro ? '; Secure' : ''}`);
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* ordem alfabetica pt-BR p/ exibicao no painel: ignora maiusculas/acentos
   (Cátia em C, JÉSSICA em J, VÂNIA em V); aluno desempata. So exibicao:
   nao reordena dados salvos, ids nem horarios. */
const cmpNome = (a, b) =>
  String((a && a.nome) || '').trim().localeCompare(String((b && b.nome) || '').trim(), 'pt-BR', { sensitivity: 'base', numeric: true }) ||
  String((a && a.aluno) || '').trim().localeCompare(String((b && b.aluno) || '').trim(), 'pt-BR', { sensitivity: 'base' });

function proximoEnvio() {
  if (!S.sync || !S.sync.config || !S.sync.config.enabled || S.paused) return null;
  const agora = agoraSP();
  const cand = programacoes(agora.date).filter(x => !x.jaEnviado && x.sendDate >= agora.date &&
    (x.epoch >= agora.epoch || (x.sendDate === agora.date && agora.epoch <= Math.max(spWallToEpoch(x.sendDate, '20:00'), x.epoch + 59 * 60 * 1000))));
  if (!cand.length) return null;
  const x = cand[0];
  return { nome: x.cliente.nome, caixa: x.caixa ? x.caixa.nome : '', data: x.sendDate, hora: x.time, programadoPara: new Date(x.epoch).toISOString(), recuperacao: x.epoch < agora.epoch };
}
function statusPublico() {
  const hoje = agoraSP().date;
  const todasProximas = programacoes(hoje).filter(p => p.sendDate >= hoje && !p.jaEnviado);
  const porUsuario = new Map();
  for (const p of todasProximas) {
    const u = porUsuario.get(p.cliente.id) || { clienteId: p.cliente.id, nome: p.cliente.nome, aluno: p.cliente.aluno || '', quantidade: 0 };
    u.quantidade++; porUsuario.set(p.cliente.id, u);
  }
  const itemProxima = p => ({ clienteId: p.cliente.id, nome: p.cliente.nome, aluno: p.cliente.aluno, telefone: p.cliente.telefone, data: p.sendDate, hora: p.time + ':00', espacadoMin: p.espacadoMin || 0, programadoPara: new Date(p.epoch).toISOString(), canal: p.cfg.channel, caixa: p.caixa ? p.caixa.nome : '', parcela: p.parcela ? (p.parcela.numero + '/' + p.parcela.total) : '', vencimento: p.parcela.vencimento, valor: p.parcela.valor });
  const agrupadasMap = new Map();
  for (const p of todasProximas) {
    if (!agrupadasMap.has(p.cliente.id)) agrupadasMap.set(p.cliente.id, { clienteId: p.cliente.id, nome: p.cliente.nome, aluno: p.cliente.aluno || '', telefone: p.cliente.telefone, quantidade: 0, itens: [] });
    const g = agrupadasMap.get(p.cliente.id); g.quantidade++; g.itens.push(itemProxima(p));
  }
  /* lista recolhida em ordem alfabetica; itens de cada cliente ja vem por data/hora */
  const proximasAgrupadas = [...agrupadasMap.values()].sort(cmpNome).map(g => ({ ...g, proxima: g.itens.length ? { data: g.itens[0].data, hora: g.itens[0].hora } : null }));
  return {
    paused: S.paused, mock: MOCK, versaoServidor: VERSAO_SERVIDOR, proximoEnvio: proximoEnvio(), autoUpdate: updateStatus,
    meuNumero: { status: wa.status, numero: wa.numero, erro: wa.erro, temQr: !!wa.qrDataUrl },
    oficial: { configurado: metaConfigurado(), phoneNumberId: S.meta.phoneNumberId, tokenFinal: S.meta.token ? '••••' + S.meta.token.slice(-4) : '', graphVersion: S.meta.graphVersion, mode: S.meta.mode, templateName: S.meta.templateName, templateLang: S.meta.templateLang, templateParams: S.meta.templateParams, verifyToken: S.meta.verifyToken },
    sync: S.sync ? { recebidoEm: S.sync.recebidoEm, clientes: (S.sync.clientes || []).length, config: S.sync.config } : null,
    clientes: S.sync ? [...(S.sync.clientes || [])].sort(cmpNome) : [],
    proximasTotal: todasProximas.length,
    proximasUsuarios: [...porUsuario.values()].sort(cmpNome),
    proximasAgrupadas,
    proximas: todasProximas.slice(0, 50).map(itemProxima),
    history: S.history.slice(0, 100).map(({ texto, ...h }) => h),
    historicoTotal: S.history.length,
    optouts: Object.entries(S.optouts).map(([telefone, v]) => ({ telefone, em: v.em, origem: v.origem })),
    appToken: S.appToken, intervalMinSec: S.intervalMinSec, intervalMaxSec: S.intervalMaxSec,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') return json(res, 200, { ok: true });
    if (p === '/health') return json(res, 200, { ok: true, servico: 'rec-bot', versaoServidor: VERSAO_SERVIDOR, meuNumero: wa.status, oficial: metaConfigurado() });
    if (p === '/' && req.method === 'GET') {
      /* atras do tunel Cloudflare a requisicao chega HTTP local, mas o
         navegador do usuario esta em HTTPS: x-forwarded-proto/host provam.
         Aviso de sem cadeado so em HTTP direto (ex.: IP:8898). */
      const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
      const seguro = proto === 'https' || host.startsWith('bot.recnetvpn.com');
      const aviso = seguro ? '' : '<div class="card" style="background:#fdf0d5"><b>⚠ HTTP: a senha trafega sem cadeado.</b> Use o endereço com cadeado https://bot.recnetvpn.com.</div>';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(PANEL_HTML.replace('__AVISO_HTTP__', aviso).replaceAll('__VERSAO__', String(VERSAO_SERVIDOR)));
    }

    /* webhook Meta */
    if (p === '/webhook/meta' && req.method === 'GET') {
      if (url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === S.meta.verifyToken) {
        res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(url.searchParams.get('hub.challenge') || '');
      }
      res.writeHead(403); return res.end('verify token invalido');
    }
    if (p === '/webhook/meta' && req.method === 'POST') {
      const b = await bodyJSON(req);
      for (const entry of b.entry || []) for (const ch of entry.changes || []) {
        const v = ch.value || {};
        for (const st of v.statuses || []) {
          const h = S.history.find(x => x.messageId === st.id);
          if (h) { h.resultado = 'oficial: ' + st.status; if (st.errors && st.errors[0]) h.detalhe = st.errors[0].title || ''; }
        }
        for (const msg of v.messages || []) {
          const texto = ((msg.text || {}).body || '').trim().toUpperCase();
          if (texto === 'PARAR') S.optouts[normPhone(msg.from)] = { em: nowISO(), origem: 'oficial' };
        }
      }
      save(); return json(res, 200, { ok: true });
    }

    /* sync do app */
    if (p === '/api/sync' && req.method === 'POST') {
      if ((req.headers.authorization || '') !== 'Bearer ' + S.appToken) return json(res, 401, { erro: 'token do app invalido' });
      const b = await bodyJSON(req);
      if (!b || !Array.isArray(b.clientes) || !b.config) return json(res, 400, { erro: 'payload invalido' });
      const clientesNovos = b.clientes.map(c => ({ ...c, telefone: normPhone(c.telefone) }));
      /* Remocao feita no painel (v27) NAO volta com sincronizacao comum:
         so volta se o cliente foi SALVO de novo no app depois da remocao
         (bot.salvoEm novo, maior que o conhecido na remocao e posterior a
         ela). Sync antigo/repetido ou de outro aparelho sem salvar de novo
         nao desfaz a remocao. */
      for (const c of clientesNovos) {
        const canc = S.cancelados[c.id];
        const salvoEm = +(c.bot && c.bot.salvoEm) || 0;
        if (canc && salvoEm > (canc.salvoAte || 0) && salvoEm > Date.parse(canc.em)) delete S.cancelados[c.id];
      }
      /* v36: app recem-instalado/vazio NAO apaga as maes sincronizadas:
         sync com 0 clientes preserva o sync anterior (restaurar continua
         possivel). Apagar de verdade e pelo painel/remover, nao por sync vazio. */
      if (!clientesNovos.length && S.sync && (S.sync.clientes || []).length) {
        return json(res, 200, { ok: true, clientes: S.sync.clientes.length, versaoServidor: VERSAO_SERVIDOR, proximoEnvio: proximoEnvio(), aviso: 'sync vazio ignorado p/ nao apagar clientes sincronizados; use Restaurar maes do bot no app' });
      }
      S.sync = { recebidoEm: nowISO(), config: b.config, clientes: clientesNovos };
      save();
      setTimeout(() => runScheduler(false).catch(e => console.error(e)), 100);
      if ((+b.versao || 0) > VERSAO_SERVIDOR) setTimeout(() => conferirAtualizacao('app mais novo sincronizou').catch(() => {}), 300);
      return json(res, 200, { ok: true, clientes: S.sync.clientes.length, versaoServidor: VERSAO_SERVIDOR, proximoEnvio: proximoEnvio() });
    }

    /* restaurar maes no app a partir do ultimo sync (v35): mesmo token do
       /api/sync; devolve no formato mensalidades_v1 do app */
    if (p === '/api/restaurar-app' && req.method === 'GET') {
      if ((req.headers.authorization || '') !== 'Bearer ' + S.appToken) return json(res, 401, { erro: 'token do app invalido' });
      const clientes = (S.sync && S.sync.clientes) || [];
      if (!S.sync || !clientes.length) return json(res, 404, { erro: 'nenhum cliente sincronizado no servidor do bot' });
      const num = v => { const n = +v; return isFinite(n) ? n : 0; };
      const mothers = clientes.map(c => {
        const parcelas = (Array.isArray(c.parcelas) ? c.parcelas : []).slice().sort((a, b) => num(a.numero) - num(b.numero));
        const plan = parcelas.map(par => {
          const v = Math.round(num(par.valorParcela) * 100) / 100;
          const restante = Math.round(num(par.valor) * 100) / 100;
          let a = par.pago ? v : Math.round((v - restante) * 100) / 100;
          a = Math.max(0, Math.min(v, a));
          return { d: String(par.vencimento || ''), v, a, m: '', p: '' };
        });
        const primeira = parcelas[0] || {};
        const dia = parseInt(String(primeira.vencimento || '').slice(8, 10), 10);
        const b = c.bot || {};
        return {
          id: c.id, name: c.nome || '', kid: c.aluno || '', phone: c.telefone || '',
          value: Math.round(num(primeira.valorParcela) * 100) / 100,
          due: dia >= 1 && dia <= 31 ? dia : 10,
          n: Math.max(1, plan.length || num(primeira.total) || 1),
          method: '', plan,
          bot: {
            ativo: b.ativo !== false,
            channel: ['meu', 'oficial', 'meu_oficial', 'oficial_meu'].includes(b.channel) ? b.channel : 'meu',
            time: /^\d{2}:\d{2}$/.test(b.time || '') ? b.time : '09:00',
            pix: typeof b.pix === 'string' ? b.pix : '',
            salvoEm: num(b.salvoEm),
            caixas: (Array.isArray(b.caixas) ? b.caixas : []).map(cx => ({ id: cx.id, nome: cx.nome, dia: num(cx.dia), texto: String(cx.texto || '') }))
          }
        };
      });
      return json(res, 200, { ok: true, versaoServidor: VERSAO_SERVIDOR, recebidoEm: S.sync.recebidoEm, mothers, bot: { enabled: !!(S.sync.config && S.sync.config.enabled) } });
    }

    /* login admin */
    if (p === '/api/admin/login' && req.method === 'POST') {
      const b = await bodyJSON(req);
      const digitada = String(b.senha || '').trim(); // espaco acidental ao colar nao reprova
      const h = sha(digitada);
      const igual = (a, c) => a.length === c.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(c));
      /* recuperacao: a senha do /etc/rec-bot.env (ADMIN_PASSWORD, arquivo
         so-root na VPS) sempre entra e atualiza o hash salvo; a senha
         trocada no painel continua valendo normalmente */
      const senhaServidor = process.env.ADMIN_PASSWORD || '';
      if (senhaServidor && igual(h, sha(senhaServidor))) {
        if (S.adminPassHash !== h) { S.adminPassHash = h; saveNow(); }
        novaSessao(res, req); return json(res, 200, { ok: true });
      }
      if (!igual(h, String(S.adminPassHash || ''))) return json(res, 401, { erro: 'Senha incorreta. Confira e tente de novo (não é o token do app).' });
      novaSessao(res, req); return json(res, 200, { ok: true });
    }
    if (p.startsWith('/api/admin/')) {
      if (!sessaoValida(req)) return json(res, 401, { erro: 'faca login' });
      if (p === '/api/admin/status') return json(res, 200, statusPublico());
      if (p === '/api/admin/wa/qr') return json(res, 200, { status: wa.status, numero: wa.numero, qr: wa.qrDataUrl, erro: wa.erro });
      if (p === '/api/admin/wa/logout' && req.method === 'POST') { await waLogout(); return json(res, 200, { ok: true }); }
      if (p === '/api/admin/wa/start' && req.method === 'POST') { waStart().catch(() => {}); return json(res, 200, { ok: true }); }
      if (p === '/api/admin/meta' && req.method === 'POST') {
        const b = await bodyJSON(req);
        S.meta.phoneNumberId = soDigitos(b.phoneNumberId);
        if (b.token) S.meta.token = String(b.token).trim();
        S.meta.graphVersion = String(b.graphVersion || 'v21.0').trim();
        S.meta.mode = b.mode === 'texto' ? 'texto' : 'template';
        S.meta.templateName = String(b.templateName || 'cobranca_mensalidade').trim();
        S.meta.templateLang = String(b.templateLang || 'pt_BR').trim();
        if (Array.isArray(b.templateParams) && b.templateParams.length) S.meta.templateParams = b.templateParams;
        save(); return json(res, 200, { ok: true, configurado: metaConfigurado() });
      }
      if (p === '/api/admin/test' && req.method === 'POST') {
        const b = await bodyJSON(req);
        const tel = normPhone(b.telefone);
        if (tel.length < 12) return json(res, 400, { erro: 'telefone invalido (DDD + numero)' });
        const clienteTeste = { id: 'teste', nome: b.nome || 'Teste', aluno: b.aluno || 'Aluno', parcela: { numero: 1, total: 1, vencimento: agoraSP().date, valor: 100 } };
        try {
          const r = await enviarComReserva(b.canal || 'meu', tel, b.texto || 'Mensagem de teste do REC Bot WhatsApp ✓', clienteTeste, S.sync ? S.sync.config : { pix: '' });
          registrarHistorico({ clienteId: 'teste', nome: clienteTeste.nome, telefone: tel, canal: r.canal, resultado: 'teste enviado', detalhe: r.erros.join(' | '), messageId: r.messageId, texto: b.texto || '' });
          return json(res, 200, { ok: true, canal: r.canal });
        } catch (e) {
          registrarHistorico({ clienteId: 'teste', nome: clienteTeste.nome, telefone: tel, canal: '', resultado: 'teste falhou', detalhe: e.message, texto: b.texto || '' });
          return json(res, 502, { erro: e.message });
        }
      }
      if (p === '/api/admin/pause' && req.method === 'POST') { const b = await bodyJSON(req); S.paused = !!b.paused; save(); agendarProximo(); return json(res, 200, { ok: true, paused: S.paused }); }
      if (p === '/api/admin/settings' && req.method === 'POST') {
        const b = await bodyJSON(req);
        S.intervalMinSec = Math.max(0, Math.min(600, Number(b.intervalMinSec) || 0));
        S.intervalMaxSec = Math.max(S.intervalMinSec, Math.min(900, Number(b.intervalMaxSec) || 0));
        save(); return json(res, 200, { ok: true, intervalMinSec: S.intervalMinSec, intervalMaxSec: S.intervalMaxSec });
      }
      if (p === '/api/admin/token/regenerate' && req.method === 'POST') { S.appToken = rand(24); save(); return json(res, 200, { ok: true, appToken: S.appToken }); }
      if (p === '/api/admin/password' && req.method === 'POST') {
        /* trocar senha do painel (v33): exige a senha atual — vale a senha
           do painel ou a de recuperacao do /etc/rec-bot.env (ADMIN_PASSWORD,
           sem expor valor). Grava so o hash novo no state (saveNow): token,
           sessao, historico e programacoes ficam intactos, e autoupdate/
           reinstalacao nao revertem (state.json e preservado). A sessao
           atual continua valida (sessionSecret nao muda). */
        const b = await bodyJSON(req);
        const atual = String(b.senhaAtual || '').trim();
        const nova = String(b.novaSenha || '').trim();
        const confirmacao = String(b.confirmacao != null ? b.confirmacao : (b.confirmarSenha || '')).trim();
        const igual = (a, c) => a.length === c.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(c));
        const hAtual = sha(atual);
        const senhaServidor = process.env.ADMIN_PASSWORD || '';
        const atualOk = !!atual && (igual(hAtual, String(S.adminPassHash || '')) || (!!senhaServidor && igual(hAtual, sha(senhaServidor))));
        if (!atualOk) return json(res, 401, { erro: 'Senha atual incorreta. Confira e tente de novo.' });
        if (nova.length < 6) return json(res, 400, { erro: 'A nova senha precisa de pelo menos 6 caracteres.' });
        if (nova !== confirmacao) return json(res, 400, { erro: 'A confirmação não é igual à nova senha. Digite as duas iguais.' });
        if (igual(sha(nova), hAtual)) return json(res, 400, { erro: 'A nova senha é igual à atual. Escolha uma diferente.' });
        S.adminPassHash = sha(nova);
        saveNow(); novaSessao(res, req); return json(res, 200, { ok: true });
      }
      if (p === '/api/admin/proximas/remover' && req.method === 'POST') {
        const b = await bodyJSON(req);
        const id = String(b.clienteId || '');
        const cliente = ((S.sync && S.sync.clientes) || []).find(c => String(c.id) === id);
        if (!cliente) return json(res, 404, { erro: 'usuário não encontrado nas programações' });
        const hoje = agoraSP().date;
        const removidas = programacoes(hoje).filter(x => x.cliente.id === cliente.id && x.sendDate >= hoje && !x.jaEnviado).length;
        S.cancelados[cliente.id] = { em: nowISO(), salvoAte: +(cliente.bot && cliente.bot.salvoEm) || 0, nome: cliente.nome || '' };
        save(); agendarProximo();
        return json(res, 200, { ok: true, removidas, nome: cliente.nome || '' });
      }
      if (p === '/api/admin/proximas/remover-todos' && req.method === 'POST') {
        const hoje = agoraSP().date;
        const futuras = programacoes(hoje).filter(x => x.sendDate >= hoje && !x.jaEnviado);
        const usuarios = new Set(futuras.map(x => x.cliente.id)).size;
        for (const cliente of (S.sync && S.sync.clientes) || []) {
          S.cancelados[cliente.id] = { em: nowISO(), salvoAte: +(cliente.bot && cliente.bot.salvoEm) || 0, nome: cliente.nome || '' };
        }
        save(); agendarProximo();
        return json(res, 200, { ok: true, removidas: futuras.length, usuarios });
      }
      if (p === '/api/admin/historico/apagar' && req.method === 'POST') {
        /* apaga SO a lista exibida; sentKeys/attempts (anti-duplicado) ficam:
           mensagem ja enviada continua nao sendo reenviada */
        const apagados = S.history.length;
        S.history = [];
        saveNow();
        return json(res, 200, { ok: true, apagados });
      }
      if (p === '/api/admin/optout/remove' && req.method === 'POST') { const b = await bodyJSON(req); delete S.optouts[normPhone(b.telefone)]; save(); return json(res, 200, { ok: true }); }
      if (p === '/api/admin/run-now' && req.method === 'POST') { const r = await runScheduler(true); return json(res, 200, { ok: true, ...r }); }
      return json(res, 404, { erro: 'rota nao encontrada' });
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('nao encontrado');
  } catch (e) { console.error(e); json(res, 500, { erro: e.message }); }
});

const PANEL_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>REC Bot WhatsApp</title><style>
body{font-family:system-ui,sans-serif;background:#eef3f1;color:#14201c;margin:0;padding:16px}
.wrap{max-width:860px;margin:0 auto}h1{font-size:22px}.card{background:#fff;border:1px solid #d8e2dd;border-radius:16px;padding:16px;margin:12px 0}
label{display:block;font-size:13px;color:#5b6b64;margin:12px 0 5px}input,select,textarea{width:100%;box-sizing:border-box;border:1px solid #d8e2dd;border-radius:12px;padding:12px;font-size:16px;background:#f7faf8}
button{background:#1f6f5c;color:#fff;border:0;border-radius:12px;padding:12px 18px;font-weight:700;margin-top:12px;cursor:pointer}
button.alt{background:#fff;color:#14201c;border:1px solid #d8e2dd}button.danger{background:#fbe3e0;color:#c0392b}
button.pequeno{padding:6px 10px;font-size:13px;margin-top:6px}
details.cliente{border-top:1px solid #e4ece8}details.cliente:first-of-type{border-top:0}
details.cliente>summary{cursor:pointer;padding:14px 4px;font-size:16px;list-style:none}
details.cliente>summary::-webkit-details-marker{display:none}
details.cliente>summary::before{content:'▸ ';color:#1f6f5c;font-weight:700}
details.cliente[open]>summary::before{content:'▾ '}
details.cliente>summary small{color:#5b6b64;font-size:13px}
details.cliente .corpo{padding:0 4px 12px}button:disabled{opacity:.45;cursor:default}
.pill{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:700;background:#fdf0d5;color:#a86a00}
.pill.ok{background:#e0f3e9;color:#1f8f5f}.pill.bad{background:#fbe3e0;color:#c0392b}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;padding:7px 6px;border-top:1px solid #e4ece8;vertical-align:top}
.hint{font-size:13px;color:#5b6b64}.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:560px){.two{grid-template-columns:1fr}}
.item{border-top:1px solid #e4ece8;padding:10px 0}.item:first-child{border-top:0}.item b{font-size:15px}.item small{color:#5b6b64}.item .linha{margin-top:3px;font-size:14px}
code{background:#eef3f1;padding:2px 6px;border-radius:6px;word-break:break-all}img.qr{width:260px;max-width:80vw;display:block;margin:12px auto}
</style></head><body><div class="wrap">
<h1>🤖 REC Bot WhatsApp</h1>__AVISO_HTTP__
<div class="card" id="loginCard"><h3>Entrar</h3><label>Senha de admin (apareceu no fim da instalação)</label>
<input id="senha" type="password" autocomplete="current-password"><button class="alt" id="btnVerSenha" onclick="verSenha()">Mostrar</button><button onclick="login()">Entrar</button><div class="hint" id="loginErro" style="color:#c0392b"></div></div>
<div id="painel" style="display:none">
<div class="card"><h3>Status</h3><div id="status"></div>
<button class="alt" onclick="carregar()">🔄 Atualizar</button>
<button class="alt" id="btnPause" onclick="pausar()">Pausar envios</button>
<button class="alt" onclick="runNow()">Verificar envios agora</button>
<button class="alt" onclick="abrirTrocarSenha()">🔑 Trocar senha do painel</button>
<div class="hint">⏰ Hora exata: cada cliente recebe no segundo 00 do horário dele (fuso America/Sao_Paulo). Confira no histórico: programado x enviado.</div></div>

<div class="card" id="trocarSenhaCard" style="display:none"><h3>🔑 Trocar senha do painel</h3>
<label>Senha atual</label><input id="senhaAtual" type="password" autocomplete="current-password"><button class="alt" onclick="verCampo('senhaAtual',this)">Mostrar</button>
<label>Nova senha (pelo menos 6 caracteres)</label><input id="novaSenha" type="password" autocomplete="new-password"><button class="alt" onclick="verCampo('novaSenha',this)">Mostrar</button>
<label>Confirmar nova senha</label><input id="confirmarSenha" type="password" autocomplete="new-password"><button class="alt" onclick="verCampo('confirmarSenha',this)">Mostrar</button>
<div class="hint">Vale só para entrar neste painel do bot. Você continua conectado aqui; no próximo login, use a nova senha. Se esquecer, a senha de recuperação da instalação continua valendo.</div>
<button onclick="trocarSenha()">Salvar nova senha</button>
<button class="alt" onclick="fecharTrocarSenha()">Cancelar</button>
<div class="hint" id="trocarSenhaRes"></div></div>

<div class="card"><h3>📱 Meu número (QR Code)</h3><div id="waStatus"></div><div id="qrBox"></div>
<div class="hint">No celular: WhatsApp → Aparelhos conectados → Conectar um aparelho → leia o QR. O número fica conectado aqui; se desconectar no celular, leia o QR de novo.</div>
<button class="danger" onclick="waLogout()">Desconectar / limpar sessão</button></div>

<div class="card"><h3>✅ WhatsApp oficial (Meta)</h3>
<label>Phone Number ID</label><input id="metaPhoneId" inputmode="numeric">
<label>Token de acesso <span id="metaTokenAtual"></span> (vazio mantém o atual)</label><input id="metaToken" type="password" autocomplete="off">
<div class="two"><div><label>Versão da Graph API</label><input id="metaVer"></div>
<div><label>Modo de envio</label><select id="metaMode"><option value="template">Template aprovado (cobrança)</option><option value="texto">Texto livre (janela de 24h)</option></select></div></div>
<div class="two"><div><label>Nome do template</label><input id="metaTpl"></div>
<div><label>Idioma do template</label><input id="metaLang"></div></div>
<label>Parâmetros do template, nesta ordem (separados por vírgula)</label><input id="metaParams">
<div class="hint">Template sugerido <code>cobranca_mensalidade</code> (pt_BR, categoria Utilidade):<br>
"Olá, {{1}}! Passando para lembrar da mensalidade de {{2}}: {{3}}, com vencimento em {{4}}. Qualquer dúvida, estou à disposição. Obrigado!"<br>
Webhook para cadastrar na Meta: <code id="webhookUrl"></code> · Verify token: <code id="verifyToken"></code></div>
<button onclick="salvarMeta()">Salvar oficial</button></div>

<div class="card"><h3>✉️ Enviar teste</h3>
<div class="two"><div><label>Telefone com DDD</label><input id="testeTel" type="tel" placeholder="15 99999-9999"></div>
<div><label>Canal</label><select id="testeCanal"><option value="meu">Meu número</option><option value="oficial">Oficial</option><option value="meu_oficial">Meu número, oficial de reserva</option><option value="oficial_meu">Oficial, meu número de reserva</option></select></div></div>
<label>Texto (no oficial em modo template, vão os parâmetros de exemplo)</label><textarea id="testeTexto" rows="3">Mensagem de teste do REC Bot WhatsApp ✓</textarea>
<button onclick="teste()">Enviar teste</button><div class="hint" id="testeRes"></div></div>

<div class="card"><h3>🔗 Ligar o aplicativo</h3>
<div class="hint">No app REC Control Cliente → aba <b>Bot</b>, cole:</div>
<label>Endereço do servidor</label><input id="appUrl" readonly>
<label>Token do app</label><input id="appToken" readonly>
<button class="alt" onclick="novoToken()">Gerar novo token (o antigo para de funcionar)</button>
<div class="hint"><b>Hora exata:</b> o bot dispara no segundo 00 do horário de cada cliente, sem espera entre envios. Intervalo <b>0 = hora exata</b> (padrão). Se colocar intervalo maior que 0, os próximos clientes do mesmo minuto pelo seu número vão atrasar esse tanto — em troca, diminui o risco de o WhatsApp limitar/bloquear o número pessoal.</div>
<div class="two"><div><label>Intervalo mínimo entre envios pelo meu número (s) — 0 = hora exata</label><input id="intMin" type="number" min="0"></div>
<div><label>Intervalo máximo (s) — 0 = hora exata</label><input id="intMax" type="number" min="0"></div></div>
<button class="alt" onclick="salvarSettings()">Salvar intervalos</button></div>

<div class="card"><h3>🗓️ Próximas mensagens programadas</h3>
<button class="danger" id="btnRemoverTodos" onclick="removerTodos()">Remover todos</button>
<div class="hint">Toque no <b>nome do cliente</b> para abrir as programações dele; toque de novo para fechar. Remover cancela só os envios programados — não apaga cliente, parcelas nem dados do app. Para voltar: abra o cliente no app, deixe "Enviar mensagens para este cliente" <b>Ativado</b> e toque em <b>Salvar</b>.</div>
<div id="proximas"></div></div>
<div class="card"><h3>👥 Clientes sincronizados</h3><div id="clientes"></div></div>
<div class="card"><h3>🚫 Pediram para parar (PARAR)</h3><div id="optouts"></div></div>
<div class="card"><h3>🧾 Histórico de envios</h3>
<button class="danger" id="btnApagarHistorico" onclick="apagarHistorico()">Apagar todo o histórico</button>
<div id="historico"></div></div>
</div><div class="hint" style="text-align:center;margin:16px 0">Servidor do bot v__VERSAO__</div></div>
<script>
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function api(p,m,b){const r=await fetch(p,{method:m||'GET',headers:{'Content-Type':'application/json'},body:b?JSON.stringify(b):undefined});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.erro||r.status);return j}
function verSenha(){const i=$('senha');const mostrar=i.type==='password';i.type=mostrar?'text':'password';$('btnVerSenha').textContent=mostrar?'Ocultar':'Mostrar'}
async function login(){$('loginErro').textContent='';try{await api('/api/admin/login','POST',{senha:$('senha').value});$('loginCard').style.display='none';$('painel').style.display='block';carregar()}catch(e){$('loginErro').textContent=e.message}}
let ST=null;
async function carregar(){
  try{ST=await api('/api/admin/status')}catch(e){return}
  $('loginCard').style.display='none';$('painel').style.display='block';
  const wa=ST.meuNumero,of=ST.oficial;
  $('status').innerHTML=
   '<p>Meu número: <span class="pill '+(wa.status==='conectado'?'ok':wa.status==='aguardando_qr'?'':'bad')+'">'+esc(wa.status)+'</span> '+esc(wa.numero||'')+'</p>'+
   '<p>Oficial: <span class="pill '+(of.configurado?'ok':'bad')+'">'+(of.configurado?'configurado':'não configurado')+'</span></p>'+
   '<p>App sincronizado: '+(ST.sync?esc(new Date(ST.sync.recebidoEm).toLocaleString('pt-BR'))+' · '+ST.sync.clientes+' cliente(s) · envio automático '+(ST.sync.config&&ST.sync.config.enabled?'ATIVADO':'desativado'):'<b>nunca</b> — abra o app, aba Bot, cole endereço/token e sincronize')+'</p>'+
   '<p>Servidor do bot <b>v'+esc(ST.versaoServidor||'?')+'</b> · atualização automática <b>'+(ST.autoUpdate&&ST.autoUpdate.ativada?'ATIVADA':'desativada')+'</b>'+(ST.autoUpdate&&ST.autoUpdate.ultimaConferencia?' · última conferência '+esc(new Date(ST.autoUpdate.ultimaConferencia).toLocaleString('pt-BR')):'')+(ST.autoUpdate&&ST.autoUpdate.ultimoResultado?'<br><small>'+esc(ST.autoUpdate.ultimoResultado)+'</small>':'')+'</p>'+(ST.paused?'<p><span class="pill bad">ENVIOS PAUSADOS</span></p>':'');
  $('btnPause').textContent=ST.paused?'Retomar envios':'Pausar envios';
  $('waStatus').innerHTML=wa.status==='conectado'?('✅ Conectado no número <b>'+esc(wa.numero)+'</b>'):'Status: '+esc(wa.status)+(wa.erro?' · '+esc(wa.erro):'');
  $('metaPhoneId').value=of.phoneNumberId||'';$('metaTokenAtual').textContent=of.tokenFinal?('(atual termina em '+of.tokenFinal+')'):'';
  $('metaVer').value=of.graphVersion;$('metaMode').value=of.mode;$('metaTpl').value=of.templateName;$('metaLang').value=of.templateLang;
  $('metaParams').value=(of.templateParams||[]).join(',');
  $('webhookUrl').textContent=location.origin+'/webhook/meta';$('verifyToken').textContent=of.verifyToken;
  $('appUrl').value=location.origin;$('appToken').value=ST.appToken;
  $('intMin').value=ST.intervalMinSec;$('intMax').value=ST.intervalMaxSec;
  const canalNome=c=>({meu:'meu número',oficial:'oficial',meu_oficial:'meu número (oficial de reserva)',oficial_meu:'oficial (meu número de reserva)'}[c]||c||'—');
  $('btnRemoverTodos').textContent='Remover todos'+(ST.proximasTotal?' ('+ST.proximasTotal+')':'');
  $('btnRemoverTodos').disabled=!ST.proximasTotal;
  const fmtD=d=>d.split('-').reverse().join('/');
  $('proximas').innerHTML=(ST.proximasAgrupadas&&ST.proximasAgrupadas.length)?ST.proximasAgrupadas.map(g=>'<details class="cliente"><summary><b>'+esc(g.nome)+(g.aluno?' ('+esc(g.aluno)+')':'')+'</b> <small>'+g.quantidade+' mensagem(ns) programada(s)'+(g.proxima?' · próxima '+esc(fmtD(g.proxima.data))+' às '+esc(g.proxima.hora):'')+'</small></summary><div class="corpo"><button class="danger pequeno" data-remover-usuario="'+esc(g.clienteId)+'" data-nome="'+esc(g.nome)+'" data-qtd="'+g.quantidade+'" onclick="removerUsuario(this)">Remover deste usuário</button>'+g.itens.map(p=>'<div class="item"><b>'+esc(fmtD(p.data))+' às '+esc(p.hora)+'</b><div class="linha"><span class="pill ok">'+esc(p.caixa||'—')+'</span> '+esc(canalNome(p.canal))+'</div><div class="linha"><small>Parcela '+esc(p.parcela||'—')+' · vence '+esc(fmtD(p.vencimento))+' · R$ '+Number(p.valor).toFixed(2).replace('.',',')+(p.telefone?' · '+esc(p.telefone):'')+(p.espacadoMin?' · horário duplicado: sai +'+p.espacadoMin+'min':'')+'</small></div></div>').join('')+'</div></details>').join(''):'<div class="hint">Nenhuma programada. Confira: Bot ativado no app, clientes com WhatsApp e mensagens Ativadas, dia e mensagem preenchidos nas caixas Vencimento/5º dia útil, parcela em aberto, e sincronização feita.</div>';
  $('clientes').innerHTML=ST.clientes.length?'<table><tr><th>Cliente</th><th>WhatsApp</th><th>Situação</th><th>Próxima parcela</th></tr>'+ST.clientes.map(c=>'<tr><td>'+esc(c.nome)+(c.aluno?' ('+esc(c.aluno)+')':'')+'</td><td>'+(c.telefone?esc(c.telefone):'<b>sem número</b>')+'</td><td>'+esc(c.situacao)+'</td><td>'+(c.parcela?esc(c.parcela.vencimento.split('-').reverse().join('/'))+' · R$ '+Number(c.parcela.valor).toFixed(2).replace('.',','):'—')+'</td></tr>').join('')+'</table>':'<div class="hint">Nenhum cliente sincronizado ainda.</div>';
  $('optouts').innerHTML=ST.optouts.length?ST.optouts.map(o=>'<p>'+esc(o.telefone)+' · '+esc(new Date(o.em).toLocaleString('pt-BR'))+' ('+esc(o.origem)+') <button class="alt" onclick="reativar(\\''+esc(o.telefone)+'\\')">Voltar a receber</button></p>').join(''):'<div class="hint">Ninguém pediu para parar.</div>';
  const fmtH=iso=>iso?new Date(iso).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
  const histTotal=ST.historicoTotal!=null?ST.historicoTotal:ST.history.length;
  $('btnApagarHistorico').textContent='Apagar todo o histórico'+(histTotal?' ('+histTotal+')':'');
  $('btnApagarHistorico').style.display=histTotal?'':'none';
  $('historico').innerHTML=ST.history.length?ST.history.map(h=>'<div class="item"><b>'+esc(h.nome)+'</b>'+(h.caixa?' · '+esc(h.caixa):'')+(h.parcela?' · parcela '+esc(h.parcela):'')+'<div class="linha"><small>Programado '+esc(fmtH(h.programadoPara))+' · enviado '+esc(fmtH(h.em))+(h.atrasoSeg!=null?' · '+(h.atrasoSeg<=2?'na hora ✓':'atraso de '+h.atrasoSeg+'s'):'')+'</small></div><div class="linha">'+esc(h.resultado)+(h.canal?' · '+esc(canalNome(h.canal)):'')+(h.detalhe?'<br><small>'+esc(h.detalhe)+'</small>':'')+'</div></div>').join(''):'<div class="hint">Nenhum envio no histórico.</div>';
  qr();
}
async function qr(){try{const q=await api('/api/admin/wa/qr');$('qrBox').innerHTML=q.qr?'<img class="qr" src="'+q.qr+'" alt="QR Code do WhatsApp"><div class="hint" style="text-align:center">Leia com o WhatsApp do seu celular. O QR muda a cada poucos segundos; esta tela atualiza sozinha.</div>':''}catch(e){}}
setInterval(()=>{if(ST&&ST.meuNumero.status!=='conectado')carregar()},8000);
async function waLogout(){if(!confirm('Desconectar o meu número e apagar a sessão?'))return;await api('/api/admin/wa/logout','POST',{});setTimeout(carregar,2000)}
async function salvarMeta(){await api('/api/admin/meta','POST',{phoneNumberId:$('metaPhoneId').value,token:$('metaToken').value,graphVersion:$('metaVer').value,mode:$('metaMode').value,templateName:$('metaTpl').value,templateLang:$('metaLang').value,templateParams:$('metaParams').value.split(',').map(s=>s.trim()).filter(Boolean)});$('metaToken').value='';alert('Oficial salvo ✓');carregar()}
async function teste(){$('testeRes').textContent='Enviando…';try{const r=await api('/api/admin/test','POST',{telefone:$('testeTel').value,canal:$('testeCanal').value,texto:$('testeTexto').value});$('testeRes').textContent='✓ Enviado pelo canal: '+r.canal}catch(e){$('testeRes').textContent='⚠ '+e.message}carregar()}
async function pausar(){await api('/api/admin/pause','POST',{paused:!(ST&&ST.paused)});carregar()}
async function runNow(){const r=await api('/api/admin/run-now','POST',{});alert('Verificação feita: '+r.enviados+' enviado(s), '+r.verificados+' devido(s)'+(r.erros.length?'\\nErros: '+r.erros.join('; '):''));carregar()}
async function novoToken(){if(!confirm('Gerar novo token? O app para de sincronizar até colar o novo.'))return;await api('/api/admin/token/regenerate','POST',{});carregar()}
async function salvarSettings(){await api('/api/admin/settings','POST',{intervalMinSec:+$('intMin').value,intervalMaxSec:+$('intMax').value});alert('Intervalos salvos ✓')}
function verCampo(id,btn){const i=$(id);const mostrar=i.type==='password';i.type=mostrar?'text':'password';btn.textContent=mostrar?'Ocultar':'Mostrar'}
function abrirTrocarSenha(){const c=$('trocarSenhaCard');c.style.display='block';$('trocarSenhaRes').textContent='';c.scrollIntoView({behavior:'smooth',block:'start'});$('senhaAtual').focus()}
function fecharTrocarSenha(){$('trocarSenhaCard').style.display='none';$('senhaAtual').value='';$('novaSenha').value='';$('confirmarSenha').value='';$('trocarSenhaRes').textContent=''}
async function trocarSenha(){
  const res=$('trocarSenhaRes');res.style.color='#c0392b';res.textContent='';
  try{
    await api('/api/admin/password','POST',{senhaAtual:$('senhaAtual').value,novaSenha:$('novaSenha').value,confirmacao:$('confirmarSenha').value});
    $('senhaAtual').value='';$('novaSenha').value='';$('confirmarSenha').value='';
    res.style.color='#1f8f5f';res.textContent='Senha trocada ✓ No próximo login, use a nova senha.';
  }catch(e){res.textContent='⚠ '+e.message}
}
async function removerUsuario(btn){
  const nome=btn.dataset.nome||'este usuário',qtd=+btn.dataset.qtd||0;
  if(!confirm('Remover TODAS as mensagens programadas de '+nome+(qtd?' ('+qtd+' envio(s))':'')+'?\\n\\nNão apaga o cliente nem as parcelas — só cancela os envios. Para voltar, abra o cliente no app, deixe "Enviar mensagens para este cliente" Ativado e toque em Salvar.'))return;
  try{const r=await api('/api/admin/proximas/remover','POST',{clienteId:btn.dataset.removerUsuario});
    alert('Removidas '+r.removidas+' mensagem(ns) programada(s) de '+nome+' ✓');carregar();
  }catch(e){alert('Não removeu: '+e.message)}
}
async function removerTodos(){
  const total=(ST&&ST.proximasTotal)||0,usuarios=(ST&&ST.proximasUsuarios||[]).length;
  if(!total)return;
  if(!confirm('Remover TODAS as '+total+' mensagens programadas de todos os usuários'+(usuarios?' ('+usuarios+' usuário(s))':'')+'?\\n\\nNão apaga clientes nem parcelas — só cancela os envios. Para voltar, abra cada cliente no app, deixe "Enviar mensagens para este cliente" Ativado e toque em Salvar.'))return;
  try{const r=await api('/api/admin/proximas/remover-todos','POST',{});
    alert('Removidas '+r.removidas+' mensagem(ns) programada(s) de '+r.usuarios+' usuário(s) ✓');carregar();
  }catch(e){alert('Não removeu: '+e.message)}
}
async function apagarHistorico(){
  const total=(ST&&(ST.historicoTotal!=null?ST.historicoTotal:ST.history.length))||0;
  if(!total)return;
  if(!confirm('Apagar todo o histórico de envios ('+total+' registro(s))?\\n\\nApaga só a lista do histórico. As mensagens já enviadas NÃO são reenviadas, e programações, clientes e configurações não mudam.'))return;
  try{const r=await api('/api/admin/historico/apagar','POST',{});
    alert('Histórico apagado: '+r.apagados+' registro(s) ✓');carregar();
  }catch(e){alert('Não apagou: '+e.message)}
}
async function reativar(tel){await api('/api/admin/optout/remove','POST',{telefone:tel});carregar()}
carregar();
</script></body></html>`;

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`REC Bot ouvindo na porta ${PORT} (dados em ${DATA_DIR}${MOCK ? ', MODO MOCK' : ''})`);
    waStart().catch(e => console.error(e));
    setTimeout(() => runScheduler(false).catch(() => {}), 500); // catch-up ao subir
    agendarProximo();
    /* subiu bem na versao nova: limpa a guarda e registra */
    setTimeout(() => {
      try {
        const pf = path.join(DATA_DIR, 'update-pending.json');
        if (fs.existsSync(pf)) { const pp = JSON.parse(fs.readFileSync(pf, 'utf8')); fs.unlinkSync(pf); salvarUpdateStatus('atualizado para a v' + VERSAO_SERVIDOR + ' ✓ (antes v' + pp.de + ')'); }
      } catch (e) {}
    }, 15000);
    if (updateStatus.ativada) {
      setTimeout(() => conferirAtualizacao('ao subir').catch(() => {}), 20000);
      setInterval(() => conferirAtualizacao('conferencia periodica').catch(() => {}), UPDATE_MS);
    }
  });
}
module.exports = { server, runScheduler, conferirAtualizacao, programacoes, renderText, buildTemplatePayload, normPhone, dataEnvio, agoraSP, spWallToEpoch, agendarProximo, _state: () => S, _wa: wa };
