const u = require('./util');

function criarMenus(ctx) {
  const { wa, dormir, porId, enviadasPelaPonte, TIPOS_IGNORADOS } = ctx;

// ----------------------------------------------------------------- menus (botões e listas)
// Robôs de atendimento costumam aceitar só o toque no botão. Quando o texto
// escrito no Slack é uma das opções, a ponte toca nela no WhatsApp Web.
const TIPOS_RESPOSTA_MENU = new Set(['buttons_response', 'list_response', 'template_button_reply', 'interactive_response']);
const esperasMenu = new Set();

function esperarRespostaMenu(c, ms) {
  let espera;
  const promessa = new Promise((resolve) => {
    espera = { c, resolve };
    espera.timer = setTimeout(() => { esperasMenu.delete(espera); resolve(null); }, ms);
    esperasMenu.add(espera);
  });
  return { promessa, cancelar: () => { clearTimeout(espera.timer); esperasMenu.delete(espera); espera.resolve(null); } };
}

function conferirRespostaMenu(msg) {
  if (!msg.fromMe || !TIPOS_RESPOSTA_MENU.has(msg.type)) return;
  for (const e of esperasMenu) {
    if (e.c.ids.has(msg.to) || porId.get(msg.to) === e.c || esperasMenu.size === 1) {
      clearTimeout(e.timer);
      esperasMenu.delete(e);
      enviadasPelaPonte.add(msg.id._serialized);
      e.resolve(msg);
      return;
    }
  }
}

/** Último menu da empresa entre as mensagens recentes (ou null). */
async function ultimoMenu(c) {
  const chat = await wa.getChatById(c.chatId);
  const msgs = await chat.fetchMessages({ limit: 15 });
  const daEmpresa = msgs.filter((x) => !x.fromMe && !TIPOS_IGNORADOS.has(x.type));
  const recentes = daEmpresa.slice(-3);
  for (let i = recentes.length - 1; i >= 0; i--) {
    const x = recentes[i];
    if (u.opcoesDoMenu(x._data).length) {
      return { id: x.id._serialized, idCurto: x.id.id, dados: x._data, ehUltima: i === recentes.length - 1 };
    }
  }
  return null;
}

async function tocarOpcao(c, menu, op, { simular = false } = {}) {
  if (wa.estacao) {
    const r = await wa.tocarOpcao(c.chatId, menu.id, op.rotulo, simular);
    return r.resultado || (r.ok ? 'ok' : 'não consegui tocar a opção');
  }
  const pg = wa.pupPage;
  try { await wa.interface.openChatWindowAt(menu.id); } catch { await wa.interface.openChatWindow(c.chatId); }
  await dormir(2000);
  const espera = esperarRespostaMenu(c, 10000);
  const resultado = await pg.evaluate(async (id, op, simular) => {
    const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\p{Extended_Pictographic}|\u200d|\ufe0f|[\u{1F3FB}-\u{1F3FF}]/gu, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
    const alvo = norm(op.rotulo);
    const el = document.querySelector(`[data-id="${id}"]`);
    if (!el) return 'a mensagem do menu não está na tela';
    el.scrollIntoView({ block: 'center' });
    await pausa(400);
    const clicaveis = [...el.querySelectorAll('[role="button"], button')];
    if (op.tipo === 'botao') {
      const b = clicaveis.find((x) => norm(x.innerText) === alvo);
      if (!b) return 'botão não encontrado';
      if (simular) return 'simulado: achei o botão ' + b.innerText;
      b.click();
      return 'ok';
    }
    if (!clicaveis.length) return 'botão do menu não encontrado';
    clicaveis[clicaveis.length - 1].click();
    await pausa(1200);
    const janela = document.querySelector('[role="dialog"]') || document.querySelector('[data-animate-modal-popup="true"]');
    if (!janela) return 'a janela do menu não abriu';
    const opcoes = [...janela.querySelectorAll('[role="radio"]')];
    const r = opcoes.find((x) => norm(x.getAttribute('aria-label') || x.innerText) === alvo)
      || opcoes.find((x) => norm(x.getAttribute('aria-label') || x.innerText).startsWith(alvo));
    if (!r) return 'opção não encontrada na janela do menu';
    if (simular) return 'simulado: achei a opção ' + (r.getAttribute('aria-label') || r.innerText);
    r.click();
    await pausa(900);
    const enviar = [...janela.querySelectorAll('button, [role="button"]')].find((x) =>
      /enviar|send/i.test(x.getAttribute('aria-label') || '') || x.querySelector('[data-icon*="send"]'));
    if (!enviar) return 'botão de enviar não encontrado';
    enviar.click();
    return 'ok';
  }, menu.idCurto, op, simular);
  if (simular) {
    espera.cancelar();
    try { await pg.keyboard.press('Escape'); } catch { /* ignora */ }
    return resultado;
  }
  if (resultado !== 'ok') {
    espera.cancelar();
    try { await pg.keyboard.press('Escape'); } catch { /* ignora */ }
    throw new Error(resultado);
  }
  const resposta = await espera.promessa;
  if (!resposta) throw new Error('o WhatsApp não confirmou a escolha');
  return resposta;
}

  return { conferirRespostaMenu, ultimoMenu, tocarOpcao };
}

module.exports = { criarMenus };
