'use strict';
/**
 * Grupos de WhatsApp (item 39): a ponte NÃO responde em grupos. Ela guarda o texto no PC,
 * avisa na hora só se citarem você (menção, seu número ou resposta a uma mensagem sua)
 * e manda um resumo por dia (padrão 21:00) de cada grupo com movimento.
 * Config: gruposResumoHora ("21:00"), gruposIgnorar (lista de nomes), gruposAtivo (false desliga).
 */
const fs = require('fs');
const path = require('path');
const { dia } = require('./saude');

function criarGrupos({ base, cfg, estado, salvarEstado, avisar, claude, meuNumero, silencio = () => false, log = () => {} }) {
  const pasta = path.join(base, 'grupos');
  const nomes = new Map();
  const G = (estado.grupos = estado.grupos || {});
  const ignorados = () => (cfg.gruposIgnorar || []).map((x) => String(x).toLowerCase());

  async function aoMensagem(msg, idMeuGrupo) {
    if (cfg.gruposAtivo === false || msg.fromMe) return;
    const gid = msg.from;
    if (!gid || !gid.endsWith('@g.us') || gid === idMeuGrupo) return;
    const texto = String(msg.body || '').trim() || (msg.type && msg.type !== 'chat' ? `[${msg.type}]` : '');
    if (!texto) return;
    let nome = nomes.get(gid);
    if (!nome) { try { nome = (await msg.getChat()).name || gid; } catch { nome = gid; } nomes.set(gid, nome); }
    if (ignorados().includes(nome.toLowerCase())) return;
    const de = (msg._data && msg._data.notifyName) || String(msg.author || '').split('@')[0];
    try {
      fs.mkdirSync(pasta, { recursive: true });
      fs.appendFileSync(path.join(pasta, dia() + '.jsonl'), JSON.stringify({ g: gid, n: nome, de, t: Date.now(), x: texto.slice(0, 1500) }) + '\n');
    } catch (e) { log(`! grupos: ${e.message}`); }
    // citaram você?
    const num = String(meuNumero() || '');
    let citou = (msg.mentionedIds || []).some((i) => num && String(i).startsWith(num));
    if (!citou && num && texto.replace(/\D/g, '').includes(num.slice(-8))) citou = true;
    if (!citou && msg.hasQuotedMsg) { try { const q = await msg.getQuotedMessage(); citou = !!(q && q.fromMe); } catch { /* ignora */ } }
    if (citou && !silencio()) await avisar(`📣 Citaram você no grupo *${nome}*, ${de}: ${texto.slice(0, 300)}`);
  }

  function mensagensDe(d) {
    try { return fs.readFileSync(path.join(pasta, d + '.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
  }

  const semNome = (n) => !n || /@g\.us$/.test(String(n));
  async function resumo(d = dia()) {
    const por = new Map();
    for (const m of mensagensDe(d)) { const k = m.g || m.n; if (!por.has(k)) por.set(k, []); por.get(k).push(m); }
    const saidas = [];
    for (const ms of por.values()) {
      if (ms.length < 3) continue;
      const nome = [...ms].reverse().map((m) => m.n).find((n) => !semNome(n)) || 'grupo sem nome';
      const comTexto = ms.filter((m) => !/^\[[a-z_]+\]$/i.test(String(m.x || '')));
      if (comTexto.length < 2) { saidas.push(`*${nome}* (${ms.length} msgs): só fotos, áudios ou figurinhas; nada escrito para resumir.`); continue; }
      const entrada = comTexto.map((m) => `${m.de}: ${m.x}`).join('\n').slice(-12000);
      try {
        const r = await claude('haiku', entrada, 'Resuma em português, em até 4 tópicos curtos, o que foi conversado neste grupo de WhatsApp. Destaque decisões, datas, pedidos e qualquer coisa que precise de resposta. Sem enrolação.');
        saidas.push(`*${nome}* (${ms.length} msgs)\n${r.trim()}`);
      } catch (e) { if (e.limiteUso) throw e; saidas.push(`*${nome}* (${ms.length} msgs): não consegui resumir (${e.message})`); }
    }
    return saidas.length ? '👥 Resumo dos grupos de hoje\n\n' + saidas.join('\n\n') : '';
  }

  async function tique() {
    if (cfg.gruposAtivo === false) return;
    const agora = new Date();
    const [h, m] = String(cfg.gruposResumoHora || '21:00').split(':').map(Number);
    if (G.resumoDia === dia(agora) || agora.getHours() * 60 + agora.getMinutes() < h * 60 + (m || 0)) return;
    G.resumoDia = dia(agora); salvarEstado();
    try { const r = await resumo(); if (r) await avisar(r); } catch (e) { log(`! resumo de grupos: ${e.message}`); }
    // apaga o que tem mais de 7 dias
    try { for (const f of fs.readdirSync(pasta)) if (Date.now() - fs.statSync(path.join(pasta, f)).mtimeMs > 7 * 86400000) fs.unlinkSync(path.join(pasta, f)); } catch { /* sem pasta */ }
  }

  async function comando(t) {
    if (/^(resumo dos grupos|grupos|resumo de grupos)$/.test(t)) return (await resumo()) || '👥 Nenhum grupo com movimento hoje (mínimo 3 mensagens).';
    return null;
  }
  return { aoMensagem, tique, comando, resumo };
}
module.exports = { criarGrupos };
