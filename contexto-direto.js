'use strict';

// Histórico curto de consultas. Persistência opcional exclusivamente cifrada;
// o filtro de dados sensíveis é conservador, não uma garantia de anonimização.
// O histórico nunca representa autorização.
const SENSIVEL = /\b(?:senhas?|password|passcode|token|secret|api.?key|credencia\w*|pin|cpf|cnpj|rg|pix|cart[aã]o|cvv|c[oó]digo|documento|cofre|endere[cç]o|conta banc[aá]ria|diagn[oó]stico|receita m[eé]dica)\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\d{7,}|(?:\d[ .-]?){11,}/i;
const ERRO = /^(?:⚠️|⏸️|⛔|❓|Não consegui|Não foi possível)/i;
function criarContextoDireto({ agora = Date.now, ttl = 30 * 60000, limite = 6, armazenamento = null, limiteConversas = 4 } = {}) {
  const hash = v => require('node:crypto').createHash('sha256').update(String(v)).digest('hex');
  let identidade = null, timer = null;
  const conversas = new Map();
  const idValido = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  const pedidoValido = v => typeof v === 'string' && /^W[1-9]\d*$/.test(v);
  const itemValido = (i, em) => i && Number.isFinite(i.em) && i.em <= em && i.em > em-ttl &&
    typeof i.pedido === 'string' && typeof i.resposta === 'string' && !SENSIVEL.test(i.pedido) && !SENSIVEL.test(i.resposta);
  function podar() {
    const em = agora();
    let alterou = false;
    for (const [id, itens] of conversas) {
      const validos = itens.filter(i => itemValido(i, em)).slice(-limite);
      if (validos.length !== itens.length) alterou = true;
      if (validos.length) conversas.set(id, validos);
      else conversas.delete(id);
    }
    while (conversas.size > limiteConversas) {
      conversas.delete(conversas.keys().next().value);
      alterou = true;
    }
    // Teto em bytes abaixo do limite de leitura do arquivo cifrado; nunca truncar JSON.
    while (conversas.size && Buffer.byteLength(JSON.stringify([...conversas])) > 60000) {
      const id = conversas.keys().next().value;
      const itens = conversas.get(id).slice(1);
      if (itens.length) conversas.set(id, itens);
      else conversas.delete(id);
      alterou = true;
    }
    return alterou;
  }
  function persistir() {
    if (timer) clearTimeout(timer);
    timer = null;
    try {
      if (conversas.size) armazenamento?.gravar({ versao: 2, conversas: [...conversas] });
      else armazenamento?.limpar();
    } catch { /* memória volátil permanece funcional */ }
    if (conversas.size && armazenamento) {
      const primeiro = Math.min(...[...conversas.values()].map(itens => itens[0].em));
      timer = setTimeout(() => { if (podar()) persistir(); }, Math.max(1, primeiro + ttl - agora() + 1));
      timer.unref?.();
    }
  }
  try {
    const salvo = armazenamento?.ler();
    const registros = salvo?.versao === 2 && Array.isArray(salvo.conversas) ? salvo.conversas :
      idValido(salvo?.identidade) && Array.isArray(salvo.itens) ? [[salvo.identidade, salvo.itens]] : [];
    for (const par of registros.slice(-limiteConversas)) {
      if (!Array.isArray(par) || !idValido(par[0]) || !Array.isArray(par[1])) continue;
      const itens = par[1].filter(i => itemValido(i, agora())).sort((a,b)=>a.em-b.em).slice(-limite);
      if (itens.length) conversas.set(par[0], itens.map(i=>({em:i.em,pedido:i.pedido.slice(0,800),resposta:i.resposta.slice(0,1800),...(pedidoValido(i.id)?{id:i.id}:{})})));
    }
    podar();
    if (salvo) persistir();
  } catch { /* conteúdo inválido nunca entra no prompt */ }
  function selecionar(canal) {
    identidade = typeof canal === 'string' && canal ? hash(canal) : null;
    if (podar()) persistir();
  }
  function limpar(canalId = identidade) {
    if (canalId) conversas.delete(canalId);
    persistir();
  }
  function ler(canalId = identidade) {
    if (podar()) persistir();
    return canalId ? (conversas.get(canalId) || []).map(({ pedido, resposta }) => ({ pedido, resposta })) : [];
  }
  function lerPedido(id, canalId = identidade) {
    ler(canalId);
    if (!canalId || !pedidoValido(id)) return null;
    const item=(conversas.get(canalId)||[]).find(i=>i.id===id);
    return item ? {pedido:item.pedido,resposta:item.resposta} : null;
  }
  function listarPedidos(canalId = identidade) {
    ler(canalId);
    return canalId ? (conversas.get(canalId)||[]).filter(i=>pedidoValido(i.id)).map(i=>({id:i.id,em:i.em,pedido:i.pedido.slice(0,100)})) : [];
  }
  function guardar(pedido, acoes, respostas, id = null, canalId = identidade) {
    ler(canalId);
    if (!canalId || !Array.isArray(acoes) || !acoes.length || !acoes.every((a) => a.acao === 'responder' || a.acao === 'pesquisar')) return;
    if (!Array.isArray(respostas) || !respostas.length) return;
    const p = String(pedido || ''), r = respostas.map(String).join('\n');
    if (!p.trim() || !r.trim() || SENSIVEL.test(p) || SENSIVEL.test(r) || respostas.some((x) => ERRO.test(String(x).trim()))) return;
    // Uma recuperação do mesmo pedido substitui seu registro, sem deixar duas respostas concorrentes.
    const anteriores=(conversas.get(canalId)||[]).filter(i=>!pedidoValido(id)||i.id!==id);
    const itens = [...anteriores, { em: agora(), pedido: p.slice(0, 800), resposta: r.slice(0, 1800), ...(pedidoValido(id)?{id}:{}) }].slice(-limite);
    conversas.delete(canalId);
    conversas.set(canalId, itens);
    podar();
    persistir();
  }
  // Uma referência por pedido elimina dependência de seleção global em callbacks assíncronos.
  function para(canal) {
    const canalId = typeof canal === 'string' && canal ? hash(canal) : null;
    return Object.freeze({
      ler: () => ler(canalId), limpar: () => limpar(canalId),
      lerPedido: id => lerPedido(id,canalId), listarPedidos: () => listarPedidos(canalId),
      guardar: (pedido,acoes,respostas,id=null) => guardar(pedido,acoes,respostas,id,canalId),
    });
  }
  return { selecionar, ler, guardar, limpar, lerPedido, listarPedidos, para };
}
module.exports = { criarContextoDireto, SENSIVEL };
