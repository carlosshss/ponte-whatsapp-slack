const u = require('./util');

function criarContatos(ctx) {
  const { cfg, estado, log, wa } = ctx;

// ----------------------------------------------------------------- contatos
const porId = new Map();      // id do WhatsApp (@c.us ou @lid) -> contato
const naoAutorizados = new Set();

function contatoPorApelido(apelido) {
  return cfg.contatos.find((c) => c.apelido === apelido);
}
function contatoPorNumero(numero) {
  const vs = u.variantesNumero(numero);
  return cfg.contatos.find((c) => u.variantesNumero(c.numero).some((v) => vs.includes(v)));
}
function contatoPorCanal(canal) {
  return cfg.contatos.find((c) => estado.canais[c.apelido] === canal);
}

/**
 * Contatos que não resolveram no boot (estação lenta, página travada, rede) voltam a ser
 * consultados a cada 5 min, até 12 vezes. Antes, quem falhava ficava "sem WhatsApp" até reiniciar.
 */
let timerResolucao = null;
function agendarResolucaoPendentes() {
  if (timerResolucao) return;
  let tentativas = 0;
  timerResolucao = setInterval(async () => {
    if (!ctx.waPronto) return;
    const pendentes = cfg.contatos.filter((c) => !c.chatId);
    if (!pendentes.length || ++tentativas > 12) { clearInterval(timerResolucao); timerResolucao = null; return; }
    for (const c of pendentes) await resolverContato(c).catch(() => {});
    const ainda = cfg.contatos.filter((c) => !c.chatId).length;
    log(`contatos: ${cfg.contatos.length - ainda}/${cfg.contatos.length} resolvidos (tentativa ${tentativas})`);
    if (!ainda) { clearInterval(timerResolucao); timerResolucao = null; }
  }, 5 * 60000);
  if (timerResolucao.unref) timerResolucao.unref();
}

async function resolverContato(c) {
  c.ids = new Set(u.variantesNumero(c.numero).map((n) => n + '@c.us'));
  c.chatId = null;
  try {
    const wid = await wa.getNumberId(c.numero);
    if (wid) c.chatId = wid._serialized;
  } catch (e) {
    log(`! ${c.apelido}: erro ao consultar o número (${e.message})`);
  }
  if (!c.chatId) {
    log(`! ${c.apelido}: o número ${c.numero} não está no WhatsApp`);
  } else {
    c.ids.add(c.chatId);
    try {
      const [r] = await wa.getContactLidAndPhone([c.chatId]);
      if (r && r.lid) c.ids.add(r.lid);
      if (r && r.pn) c.ids.add(r.pn);
    } catch { /* versão sem LID: tudo bem */ }
  }
  for (const id of c.ids) porId.set(id, c);
  naoAutorizados.clear();
}

function esquecerContato(c) {
  for (const [id, x] of porId) if (x === c) porId.delete(id);
}

async function contatoDaMensagem(msg) {
  const outro = msg.fromMe ? msg.to : msg.from;
  if (!outro || !/@(c\.us|lid)$/.test(outro)) return null; // grupos, status, canais
  if (porId.has(outro)) return porId.get(outro);
  if (naoAutorizados.has(outro)) return null;
  if (outro.endsWith('@lid')) {
    try {
      const [r] = await wa.getContactLidAndPhone([outro]);
      if (r && r.pn && porId.has(r.pn)) {
        const c = porId.get(r.pn);
        porId.set(outro, c);
        c.ids.add(outro);
        return c;
      }
    } catch { /* ignora */ }
  }
  naoAutorizados.add(outro);
  return null;
}

  return { porId, naoAutorizados, contatoPorApelido, contatoPorNumero, contatoPorCanal, agendarResolucaoPendentes, resolverContato, esquecerContato, contatoDaMensagem };
}

module.exports = { criarContatos };
