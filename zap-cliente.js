'use strict';
/**
 * Cliente da estação WhatsApp.
 *
 * A ponte não abre mais o Chrome: ela pede à estação. Este arquivo é o "telefone" dela.
 * Devolve um objeto parecido com o cliente antigo (getChats, getChatById, sendMessage,
 * getNumberId, getContactLidAndPhone, info) e um `aoEvento(tipo, fn)` para as novidades.
 */
const fs = require('fs');
const path = require('path');

function tokenDoBase(base) {
  try { return fs.readFileSync(path.join(base, 'zap', 'token.txt'), 'utf8').trim(); } catch { return ''; }
}

async function pedir(url, caminho, { metodo = 'GET', corpo, timeoutMs = 40000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url + caminho, {
      method: metodo,
      signal: ctl.signal,
      headers: { 'content-type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || ('estação respondeu ' + r.status));
    return j;
  } finally { clearTimeout(t); }
}

/**
 * Conecta na estação. opcoes: { base, url, token, esperaMs, log }
 * Devolve { status, info, enviar, getChats, getChatById, getMensagens, getNumberId,
 *           getContactLidAndPhone, aoEvento, iniciarEventos, fechar }
 */
async function conectarZap({ base = process.cwd(), url = null, token = null, esperaMs = 20000, log = () => {} } = {}) {
  const chave = token || process.env.ZAP_TOKEN || tokenDoBase(base);
  const alvo = String(url || process.env.ZAP_URL || 'http://127.0.0.1:3994').replace(/\/$/, '');
  if (!chave) throw new Error('token da estação não encontrado (zap/token.txt)');

  const q = (c) => c + (c.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(chave);
  const st = await pedir(alvo, q('/status'), { timeoutMs: 8000 }).catch((e) => { throw new Error('estação WhatsApp não respondeu em ' + alvo + ': ' + e.message); });

  const ouvintes = new Map();
  let desde = Number(st.eventos || 0);
  let parado = false;

  function aoEvento(tipo, fn) {
    if (!ouvintes.has(tipo)) ouvintes.set(tipo, []);
    ouvintes.get(tipo).push(fn);
    return api;
  }

  async function lacoEventos() {
    while (!parado) {
      let j;
      try {
        j = await pedir(alvo, q('/eventos?desde=' + desde), { timeoutMs: esperaMs + 15000 });
      } catch (e) {
        // estação caiu ou reiniciou: espera e tenta de novo (o vigia levanta a estação)
        if (!parado) { log('! estação fora (' + e.message + '); tentando reconectar...'); await new Promise((ok) => setTimeout(ok, 10000)); }
        continue;
      }
      // estação reiniciada zera a sequência: sem isso a ponte nunca mais vê eventos novos
      if (typeof j.seq === 'number' && j.seq < desde) { desde = 0; log('estação reiniciou; recomeçando a leitura dos eventos'); }
      for (const e of j.eventos || []) {
        desde = Math.max(desde, e.seq);
        for (const fn of ouvintes.get(e.tipo) || []) {
          try { await fn(e.dados, e); } catch (err) { log('! evento ' + e.tipo + ': ' + err.message); }
        }
      }
    }
  }

  const api = {
    url: alvo,
    status: () => pedir(alvo, q('/status'), { timeoutMs: 8000 }),
    info: () => pedir(alvo, q('/info'), { timeoutMs: 8000 }),
    enviar: (chat, texto, citar) => pedir(alvo, q('/enviar'), { metodo: 'POST', corpo: { chat, texto: texto === undefined ? undefined : texto, citar } }),
    enviarEnquete: (chat, titulo, opcoes) => pedir(alvo, q('/enviar'), { metodo: 'POST', corpo: { chat, enquete: { titulo, opcoes } } }),
    getChats: () => pedir(alvo, q('/chats')).then((j) => j.chats || []),
    getChatById: (id) => pedir(alvo, q('/chat?id=' + encodeURIComponent(id))),
    getMensagens: (chat, n = 10) => pedir(alvo, q('/mensagens?chat=' + encodeURIComponent(chat) + '&n=' + n)).then((j) => j.mensagens || []),
    getNumberId: (n) => pedir(alvo, q('/numero?n=' + encodeURIComponent(n))).then((j) => j.id || null),
    getContactLidAndPhone: (jids) => pedir(alvo, q('/lid?jid=' + encodeURIComponent((jids || [])[0] || ''))).then((j) => j.contato || null),
    baixarMidia: (id) => pedir(alvo, q('/midia?id=' + encodeURIComponent(id))).then((j) => ({ data: j.data, mimetype: j.mimetype, filename: j.filename || '' })),
    enviarMidia: (chat, midia, opcoes = {}) => pedir(alvo, q('/enviar'), { metodo: 'POST', corpo: { chat, midia: { data: midia.data, mimetype: midia.mimetype, filename: midia.filename }, ...opcoes } }),
    getContatos: () => pedir(alvo, q('/contatos')).then((j) => j.contatos || []),
    getEstado: () => pedir(alvo, q('/estado')).then((j) => j.estado),
    // código de pareamento no lugar do QR (o número vai só com dígitos: DDI + DDD + número)
    parear: (numero) => pedir(alvo, q('/parear'), { metodo: 'POST', corpo: { numero }, timeoutMs: 60000 }),
    cancelarPareamento: () => pedir(alvo, q('/parear-cancelar'), { metodo: 'POST', timeoutMs: 20000 }),
    tela: (chat) => pedir(alvo, q('/tela'), { metodo: 'POST', corpo: { chat }, timeoutMs: 60000 }),
    printDia: (nome, dia, ate) => pedir(alvo, q('/print-dia'), { metodo: 'POST', corpo: { nome, dia, ate }, timeoutMs: 180000 }),
    menu: (chat, msg, rotulo, simular) => pedir(alvo, q('/menu'), { metodo: 'POST', corpo: { chat, msg, rotulo, simular }, timeoutMs: 60000 }),
    tocarOpcao: (chat, msg, rotulo, simular) => pedir(alvo, q('/tocar-opcao'), { metodo: 'POST', corpo: { chat, msg, rotulo, simular }, timeoutMs: 60000 }),
    lerMais: (chat, msg) => pedir(alvo, q('/ler-mais'), { metodo: 'POST', corpo: { chat, msg }, timeoutMs: 60000 }),
    citada: (id) => pedir(alvo, q('/citada?id=' + encodeURIComponent(id))).then((j) => j.citada || null),
    getContactById: (jid) => pedir(alvo, q('/contato?jid=' + encodeURIComponent(jid))).then((j) => ({
      id: { _serialized: j.id, user: j.numero }, number: j.numero, name: j.nome,
      pushname: j.pushname, verifiedName: j.verificado, isBusiness: !!j.negocio, isEnterprise: !!j.empresa,
    })),
    aoEvento,
    iniciarEventos() { lacoEventos().catch((e) => { if (!parado) log('! eventos da estação caíram: ' + e.message); }); return api; },
    async fechar() { parado = true; },
  };
  return api;
}

module.exports = { conectarZap, tokenDoBase };
