'use strict';
/**
 * Print por dia de uma conversa — a rotina que antes vivia dentro da ponte e agora
 * mora na estação, porque só quem tem a página do Chrome consegue fatiar a conversa.
 *
 * Devolve { conversa, mensagens, prints[], lerMais, textos[] }.
 */
const fs = require('fs');
const path = require('path');

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const TIPOS_SISTEMA = ['e2e_notification', 'notification_template', 'gp2', 'protocol', 'revoked'];

async function imprimirDia({ wa, base, nome, dia, ate, log = () => {} }) {
  const u = require('./util');
  const [dd, mm, aa] = String(dia || '').split('/').map(Number);
  if (!nome || !aa) throw new Error('informe nome e dia (dd/mm/aaaa)');
  const ini = new Date(aa, mm - 1, dd).getTime() / 1000;

  const chats = (await wa.getChats()).filter((ch) => u.nomeCasa(ch.name || '', nome));
  const chat = chats.find((ch) => u.nomeCasa(ch.name, nome) === 2) || chats[0];
  if (!chat) throw new Error('nenhuma conversa com "' + nome + '"');

  // Começa com 20 e amplia até cobrir o começo do dia do print.
  const msgs = (await u.buscarMensagensRecentes(chat, 500, (ms) => ms[0].timestamp >= ini))
    .filter((m) => m.timestamp >= ini && m.timestamp < ini + 86400 && !TIPOS_SISTEMA.includes(m.type));
  let alvo = msgs;
  if (ate === 'resposta') {
    const i = msgs.findIndex((m) => m.fromMe);
    alvo = i < 0 ? msgs : msgs.slice(0, i);
  }
  if (!alvo.length) throw new Error('nenhuma mensagem nesse dia');

  const pasta = path.join(base, 'prints');
  fs.mkdirSync(pasta, { recursive: true });
  const pg = wa.pupPage;
  const antes = pg.viewport();
  await pg.setViewport({ width: 1100, height: 1500 });
  const arquivos = [];
  let lerMais = null;
  try {
    const ids = alvo.map((m) => m.id.id);
    const sel = (id) => '[data-id="' + id + '"], [data-id$="_' + id + '"]';
    await wa.interface.openChatWindow(chat.id._serialized);
    await dormir(2500);
    let achou = false, diag = null;
    for (let k = 0; k < 60 && !achou; k++) {
      const r = await pg.evaluate((s) => {
        if (document.querySelector(s)) return { ok: true };
        const todas = [...document.querySelectorAll('#main [data-id]')];
        let el = todas[0] && todas[0].parentElement;
        while (el && !(el.scrollHeight > el.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
        if (el) { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); }
        return { ok: false, naTela: todas.length, rolavel: !!el };
      }, sel(ids[0]));
      achou = r.ok; diag = r;
      if (!achou) await dormir(1500);
    }
    if (!achou) throw new Error('não consegui chegar até as mensagens desse dia rolando a conversa (' + JSON.stringify(diag) + ')');

    const acharLerMais = () => pg.evaluate(() => {
      const norm = (t) => (t || '').replace(/\s+/g, ' ').trim();
      const eh = (t) => /^(ler mais|read more)$/i.test(norm(t));
      const main = document.querySelector('#main');
      const cands = [...main.querySelectorAll('*')].filter((b) => eh(b.textContent) && ![...b.children].some((f) => eh(f.textContent)));
      const visiveis = cands.filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      if (visiveis.length) {
        const b = visiveis[0];
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, html: b.outerHTML.slice(0, 160) };
      }
      return { nada: true, perto: 'candidatos=' + cands.length };
    });
    lerMais = { cliques: [] };
    for (let k = 0; k < 6; k++) {
      const a = await acharLerMais();
      if (a.nada) { if (!k) lerMais.perto = a.perto; break; }
      lerMais.cliques.push(a.html);
      await dormir(400);
      await pg.mouse.click(a.x, a.y);
      await dormir(1200);
    }
    const contarLerMais = async () => ((await acharLerMais()).nada ? 0 : 1);
    lerMais.depois = await contarLerMais();

    let proximo = 0;
    for (let volta = 0; proximo < ids.length && volta < 12; volta++) {
      const vis = await pg.evaluate((lista, de) => {
        const q = (id) => document.querySelector('[data-id="' + id + '"], [data-id$="_' + id + '"]');
        const el = q(lista[de]);
        if (!el) return null;
        el.scrollIntoView({ block: 'start' });
        const caixa = document.querySelector('#main').getBoundingClientRect();
        let ate = de;
        let fundo = Math.min(el.getBoundingClientRect().bottom, caixa.bottom - 70);
        for (let k = de; k < lista.length; k++) {
          const e = q(lista[k]);
          if (!e) break;
          const r = e.getBoundingClientRect();
          if (r.bottom > caixa.bottom - 70) break;
          ate = k;
          fundo = r.bottom;
        }
        return { ate, x: caixa.left, y: caixa.top, largura: caixa.width, fundo };
      }, ids, proximo);
      if (!vis) throw new Error('não consegui abrir a conversa nesse ponto');
      await dormir(800);
      const nomeArq = u.normalizarApelido(chat.name) + '-' + String(dd).padStart(2, '0') + '-' + String(mm).padStart(2, '0') + '-' + (volta + 1) + '.png';
      const arq = path.join(pasta, nomeArq);
      await pg.screenshot({ path: arq, clip: { x: vis.x, y: vis.y, width: vis.largura, height: Math.max(50, vis.fundo - vis.y + 8) } });
      arquivos.push(arq);
      proximo = vis.ate + 1;
    }
  } finally {
    if (antes) await pg.setViewport(antes).catch(() => {});
  }
  const textos = alvo.map((m) => new Date(m.timestamp * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' ' + (m.fromMe ? 'eu' : (chat.name || 'contato')) + ': ' + String(m.body || '[' + m.type + ']').slice(0, 200));
  log('print: ' + chat.name + ' ' + dia + ' — ' + arquivos.length + ' arquivo(s)');
  return { conversa: chat.name, mensagens: alvo.length, prints: arquivos, lerMais, textos };
}

module.exports = { imprimirDia };
