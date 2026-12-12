'use strict';
const crypto = require('crypto');
const { lerTokenApplePay, lerValorApplePay } = require('./painel');

const LIMITE = 100;
const hash = (t) => crypto.createHash('sha256').update(t).digest();

function ehMensagem(m) {
  return (m.subtype === 'bot_message' || !!m.bot_id) && typeof m.text === 'string' && m.text.startsWith('AP|')
    && typeof m.ts === 'string' && /^\d{1,10}(?:\.\d{1,6})?$/.test(m.ts);
}

function criarApplePaySlack({ base, nome, estado, salvarEstado, log, conversations, acharCanalPorNome, aoApplePay, aoTokenInvalido = null }) {
  let canal;
  let recuperando = false;
  let recuperado = false;
  let ate = Number(estado.applePaySlackTs) || 0;
  const vistos = new Set();
  const pendentes = new Map();

  async function preparar() {
    let ch = await acharCanalPorNome(nome);
    if (!ch) {
      try { ch = (await conversations.create({ name: nome })).channel; }
      catch (e) {
        if (e.data && e.data.error === 'name_taken') ch = await acharCanalPorNome(nome);
        if (!ch) throw e;
      }
    }
    if (ch.is_archived) await conversations.unarchive({ channel: ch.id });
    await conversations.join({ channel: ch.id });
    canal = ch.id;
  }

  function processar(m) {
    const ts = Number(m.ts);
    if (ts <= ate || vistos.has(ts)) return;

    const partes = m.text.split('|');
    const token = lerTokenApplePay(base);
    if (!token || !crypto.timingSafeEqual(hash(String(partes[1] || '')), hash(token))) {
      log('! applepay Slack: token inválido');
      if (aoTokenInvalido && Date.now() - Number(estado.applePayTokenAvisoEm || 0) > 12 * 3600000) {
        estado.applePayTokenAvisoEm = Date.now();
        try { aoTokenInvalido(); } catch (e) { log(`! applepay Slack: aviso: ${e.message}`); }
      }
    } else if (partes.length >= 4) {
      const valor = /[-−()]/.test(partes[2]) ? null : lerValorApplePay(partes[2]);
      const temCartao = partes.length >= 5;
      const estabelecimento = (temCartao ? partes.slice(3, -1).join('|') : partes[3]).trim();
      const cartao = temCartao ? partes.at(-1).trim().slice(0, 30) : '';
      if (valor != null && estabelecimento && estabelecimento.length <= 100) {
        aoApplePay({ valor, estabelecimento, cartao, em: ts * 1000 });
      }
    }

    vistos.add(ts);
    if (vistos.size > LIMITE) {
      const primeiro = vistos.values().next().value;
      vistos.delete(primeiro);
      ate = Math.max(ate, primeiro);
    }
    if (ts > Number(estado.applePaySlackTs || 0)) estado.applePaySlackTs = m.ts;
    salvarEstado();
  }

  const ehCanal = (id) => !!canal && id === canal;

  function aoReceber(m) {
    if (!ehCanal(m.channel)) return false;
    if (ehMensagem(m)) {
      if (recuperado) processar(m);
      else pendentes.set(m.ts, m);
    }
    return true;
  }

  async function recuperar() {
    if (recuperando || recuperado) return;
    recuperando = true;
    try {
      if (!canal) await preparar();
      const r = await conversations.history({ channel: canal, oldest: estado.applePaySlackTs || '0', limit: LIMITE });
      // A conexão já recebe eventos enquanto o histórico chega. Ordena os dois juntos.
      const mensagens = [...r.messages, ...pendentes.values()].filter(ehMensagem).sort((a, b) => Number(a.ts) - Number(b.ts));
      for (const m of mensagens) processar(m);
      pendentes.clear();
      recuperado = true;
    } finally { recuperando = false; }
  }

  return { recuperar, ehCanal, aoReceber };
}

module.exports = { criarApplePaySlack };
