'use strict';
// Embalagem preenchida (f01 etapa 3): o tamanho do pacote de um item da lista vem, nesta ordem, do
// cadastro, da resposta do dono, da medida escrita no nome, da última nota fiscal e da última compra
// daquele item. Sem nenhum desses, o item fica "a confirmar" e vira uma pergunta com botões ao dono.
// Nunca é palpite: nada é inferido do anúncio mais barato nem de leitura de preço.
const M = require('./medida-preco');
const { chaveProduto } = require('./util');

const SEM_SABER = 'Não sei agora';
const UN_BASE = { g: 'g', ml: 'ml' };

/** Medida escrita num texto, na forma do cadastro: { qtd, un } com g/ml ou contagem 'un'. null se não houver. */
function medidaDeTexto(texto) {
  const m = M.lerMedida(String(texto || ''));
  if (m.base && m.qtd > 0) return { qtd: m.qtd, un: UN_BASE[m.base] };
  if (m.pacote > 1) return { qtd: m.pacote, un: 'un' };
  return null;
}
const rotuloMedida = ({ qtd, un }) => (un === 'g' && qtd >= 1000 ? `${qtd / 1000} kg` : un === 'ml' && qtd >= 1000 ? `${qtd / 1000} L` : `${qtd} ${un}`).replace('.', ',');
function medidaDaNota(c) {
  if (Number(c.pacote_qtd) > 0) {
    const m = medidaDeTexto(`${c.pacote_qtd} ${c.pacote_un || ''}`) || (/^(un|unid\w*|und)$/i.test(String(c.pacote_un || 'un')) && Number(c.pacote_qtd) > 1 ? { qtd: Number(c.pacote_qtd), un: 'un' } : null);
    if (m) return m;
  }
  return medidaDeTexto(c.nome);
}
const mesmoItem = (a, b) => { const x = chaveProduto(a), y = chaveProduto(b); return !!x && x === y; };
const tempo = (dia, em) => (Number.isFinite(em) ? em : Date.parse(dia) || 0);

/**
 * Embalagem do item: { estado: 'preenchida', qtd, un, fonte, em? } ou { estado: 'a_confirmar' }.
 * item: { nome, qtdPacote?, unPacote? }; fontes: { compras (notas), pedidos, respostas }.
 */
function embalagemDoItem(item, { compras = [], pedidos = [], respostas = {} } = {}) {
  const nome = String((item && item.nome) || '');
  if (item && Number(item.qtdPacote) > 0 && item.unPacote) return { estado: 'preenchida', qtd: Number(item.qtdPacote), un: String(item.unPacote).toLowerCase(), fonte: 'cadastro' };
  const r = respostas[chaveProduto(nome)];
  if (r && Number(r.qtd) > 0 && r.un) return { estado: 'preenchida', qtd: Number(r.qtd), un: r.un, fonte: 'dono', em: r.em };
  const doNome = medidaDeTexto(nome);
  if (doNome) return { estado: 'preenchida', ...doNome, fonte: 'nome' };
  const achados = [];
  for (const c of compras || []) {
    if (!c || !mesmoItem(c.nome, nome) && !mesmoItem(String(c.nome || '').replace(/\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|un|unid\w*)\b/gi, ' '), nome)) continue;
    const m = medidaDaNota(c);
    if (m) achados.push({ ...m, fonte: 'nota', em: tempo(c.dia), origem: c.nota || c.loja || '' });
  }
  for (const p of pedidos || []) {
    if (!p || p.situacao === 'cancelado' || !(p.registros || []).length) continue; // só pedido que virou compra
    for (const i of p.itens || []) {
      if (!i || !mesmoItem(i.nome, nome)) continue;
      const m = medidaDeTexto(i.oferta && i.oferta.nome);
      if (m) achados.push({ ...m, fonte: 'compra', em: tempo(null, p.preparadoEm), origem: p.id || '' });
    }
  }
  achados.sort((a, b) => b.em - a.em);
  if (achados.length) return { estado: 'preenchida', ...achados[0] };
  return { estado: 'a_confirmar' };
}

/** Fontes da embalagem guardadas no estado: notas, pedidos e respostas do dono. */
const fontesDe = (estado) => ({ compras: estado && estado.mercadoProd && estado.mercadoProd.compras, pedidos: estado && estado.compras && estado.compras.pedidos,
  respostas: ((estado && estado.embalagensItens) || {}).respostas });
/** Embalagem de um item (objeto da lista) a partir do estado; null para texto solto (sem cadastro, nada a confirmar). */
function embalagemParaItem(item, estado) {
  if (!item || typeof item !== 'object' || !item.nome) return null;
  return embalagemDoItem(item, fontesDe(estado || {}));
}
/** Itens da lista com a embalagem preenchida a partir do que o estado já guarda (dono, nota ou compra). */
function completarLista(lista, estado) {
  for (const it of lista) {
    const e = embalagemParaItem(it, estado);
    if (e && e.estado === 'preenchida' && e.fonte !== 'cadastro' && e.fonte !== 'nome') { it.qtdPacote = e.qtd; it.unPacote = e.un; it.embalagemFonte = e.fonte; }
  }
  return lista;
}
const aConfirmar = (it, estado) => (embalagemParaItem(it, estado) || {}).estado === 'a_confirmar';

/** Tamanhos que o dono pode escolher: os já vistos nos títulos lidos para o item (não é palpite, é escolha dele). */
function opcoesDeEmbalagem(nome, estado) {
  const P = (estado.precosEstoque && estado.precosEstoque.itens) || {};
  const reg = Object.values(P).find((r) => r && mesmoItem(r.nome, nome));
  const titulos = reg ? [reg.atual && reg.atual.titulo, ...(reg.hist || []).map((h) => h.titulo), ...(reg.titulosLidos || [])].filter(Boolean) : [];
  const vistos = new Map();
  for (const t of titulos) { const m = medidaDeTexto(t); if (m) vistos.set(m.qtd + m.un, m); }
  return [...vistos.values()].slice(0, 4);
}
const textoOpcao = (nome, m) => `${nome.slice(0, 40)}: ${rotuloMedida(m)}`;
const textoSemSaber = (nome) => `${nome.slice(0, 40)}: ${SEM_SABER}`;

/** Pergunta com botões (sem digitar) para um item a confirmar; null se não há o que oferecer. */
function perguntaDeEmbalagem(nome, estado) {
  const ops = opcoesDeEmbalagem(nome, estado);
  if (!ops.length) return null;
  return { nome, titulo: `Qual o tamanho do pacote de ${nome}?`, medidas: ops, opcoes: [...ops.map((m) => textoOpcao(nome, m)), textoSemSaber(nome)] };
}

const guarda = (estado) => (estado.embalagensItens = estado.embalagensItens || { respostas: {}, perguntas: {} });
/** A resposta do dono fica guardada para o mesmo item (WhatsApp e painel usam esta função). */
function responderEmbalagem(estado, nome, qtd, un, agora = Date.now()) {
  const q = Number(qtd), u = String(un || '').toLowerCase();
  if (!(q > 0) || !['g', 'ml', 'un'].includes(u) || !String(nome || '').trim()) return false;
  const G = guarda(estado);
  G.respostas[chaveProduto(nome)] = { nome: String(nome).slice(0, 60), qtd: q, un: u, em: agora };
  delete G.perguntas[chaveProduto(nome)];
  return true;
}

/** Faz no máximo uma pergunta por vez (e uma por item a cada 24 h). Devolve o nome perguntado ou null. */
async function perguntarPendentes({ estado, lista, perguntar, salvarEstado = () => {}, agora = Date.now }) {
  const G = guarda(estado), t = agora();
  if (Object.values(G.perguntas).some((p) => t - p.em < 24 * 3600000 && !p.adiada)) return null; // espera a resposta anterior
  for (const it of lista) {
    if (!aConfirmar(it, estado)) continue;
    const k = chaveProduto(it.nome), antes = G.perguntas[k];
    if (antes && t - antes.em < 24 * 3600000) continue;
    const q = perguntaDeEmbalagem(it.nome, estado);
    if (!q) continue;
    G.perguntas[k] = { nome: it.nome, medidas: q.medidas, opcoes: q.opcoes, em: t };
    const enviou = await perguntar(q.titulo, q.opcoes);
    if (enviou === false) { if (antes) G.perguntas[k] = antes; else delete G.perguntas[k]; return null; } // não saiu: tenta no próximo ciclo
    salvarEstado();
    return it.nome;
  }
  return null;
}

/** Toque num botão da pergunta (enquete do WhatsApp). Devolve o texto de resposta ou null se não for desta pergunta. */
function tocarEmbalagem(estado, opcao, agora = Date.now()) {
  const G = guarda(estado), texto = String(opcao || '').trim();
  for (const [k, p] of Object.entries(G.perguntas)) {
    if (texto === textoSemSaber(p.nome)) { p.adiada = true; p.em = agora; return `Certo, pergunto de novo mais tarde o tamanho de ${p.nome}.`; }
    const m = (p.medidas || []).find((x) => textoOpcao(p.nome, x) === texto);
    if (m && responderEmbalagem(estado, p.nome, m.qtd, m.un, agora)) return `Anotei: ${p.nome} vem em pacote de ${rotuloMedida(m)}.`;
  }
  return null;
}

/** Itens a confirmar com as opções de botão, para o painel. */
function pendenciasDoPainel(lista, estado) {
  return lista.filter((i) => aConfirmar(i, estado))
    .map((i) => ({ nome: i.nome, opcoes: opcoesDeEmbalagem(i.nome, estado).map((m) => ({ qtd: m.qtd, un: m.un, rotulo: rotuloMedida(m) })) }));
}

module.exports = { embalagemDoItem, embalagemParaItem, fontesDe, aConfirmar, completarLista, opcoesDeEmbalagem, perguntaDeEmbalagem, responderEmbalagem, perguntarPendentes, tocarEmbalagem, pendenciasDoPainel, medidaDeTexto, rotuloMedida, SEM_SABER };
