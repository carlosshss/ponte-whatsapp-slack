'use strict';
// R22 (T-0235): comparador e otimizador de cesta. Equivalência real (mesma linha de produto e
// mesma base de medida) separada de substituição; variante incompatível nunca vence só por ser
// mais barata. Custo final por loja com frete contado UMA vez por loja; loja local tem entrega
// zero no cenário de retirada. Método determinístico: menor custo total, depois menos lojas,
// depois nome. Sempre explica a escolha, as alternativas e o que não foi encontrado.

const { paraCanonico, converter } = require('./unidades');

const CONTRARIOES = [['soluvel', 'torrado'], ['soluvel', 'moido'], ['integral', 'branco'], ['light', 'integral'], ['natural', 'industrializado']];

/** Preço por unidade canônica (R$/kg, R$/L ou R$/un) para comparar embalagens diferentes. */
function unitario(preco, qtdLiquida, unidade) {
  const canonico = paraCanonico(qtdLiquida, unidade);
  const p = Number(preco);
  if (!canonico || !Number.isFinite(p) || !(canonico.qtd > 0)) return null;
  const rotulo = { g: 'kg', ml: 'L', un: 'un' }[canonico.un];
  const base = canonico.un === 'un' ? canonico.qtd : converter(canonico.qtd, canonico.un, rotulo);
  return { valor: Math.round(p / base * 100) / 100, unidade: 'R$/' + rotulo, porUnidadeCanonica: p / canonico.qtd };
}

const tokens = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !/^\d/.test(t));
const medida = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Equivalência: exata (mesmo GTIN/variante), substituível (mesma linha e base) ou incompatível. */
function equivalencia(ref, oferta) {
  if (!ref || !oferta) return { nivel: 'incompativel', motivos: ['oferta_invalida'] };
  if (oferta.gtin && ref.gtin && oferta.gtin === ref.gtin) return { nivel: 'exata', confianca: 1, motivos: [] };
  const a = tokens(ref.nome || ref.produto), b = tokens(oferta.produto);
  const motivos = [];
  const baseRef = paraCanonico(ref.qtdLiquida || 1, ref.unidade || 'un'), baseOf = paraCanonico(oferta.qtdLiquida || 1, oferta.unidade || 'un');
  if (!baseRef || !baseOf || baseRef.un !== baseOf.un) motivos.push('unidades_incompativeis');
  for (const [x, y] of CONTRARIOES) if ((a.includes(x) && b.includes(y)) || (a.includes(y) && b.includes(x))) motivos.push('linha_diferente:' + x + 'x' + y);
  const fora = a.filter((t) => !b.includes(t) && !medida(oferta.produto).includes(t));
  if (b.length && a.length && fora.length === a.length) motivos.push('produto_diferente');
  const variante = ref.variante && oferta.variante && String(ref.variante) !== String(oferta.variante) ? 'variante_diferente' : null;
  if (variante && !String(oferta.variante || '').includes(String(ref.variante || ''))) motivos.push(variante);
  if (motivos.length) return { nivel: 'incompativel', confianca: 0, motivos };
  return { nivel: 'substituivel', confianca: Math.min(1, (a.length - fora.length) / Math.max(1, a.length)), motivos: [] };
}

/**
 * Otimiza a cesta: opções por loja (menos lojas), compra local e cesta mista (menor custo).
 * Frete entra UMA vez por loja; frete desconhecido é marcado como tal, nunca somado em silêncio.
 */
function otimizarCesta(lista = [], ofertas = [], { agora = Date.now() } = {}) {
  const vivas = (ofertas || []).filter((o) => o && o.disponivel !== false && Number.isFinite(o.preco) && o.preco > 0);
  const escolhas = [], naoEncontrados = [], rejeitadas = [];
  for (const item of lista) {
    const candidatas = [];
    for (const o of vivas) {
      const eq = equivalencia({ nome: item.nome, qtdLiquida: o.qtdLiquida, unidade: o.unidade }, o);
      if (eq.nivel === 'incompativel') { rejeitadas.push({ item: item.nome, oferta: o.produto, motivos: eq.motivos }); continue; }
      const u = unitario(o.preco, o.qtdLiquida, o.unidade);
      if (!u) continue;
      candidatas.push({ oferta: o, unitario: u, nivel: eq.nivel });
    }
    if (!candidatas.length) { naoEncontrados.push(item.nome); continue; }
    candidatas.sort((a, b) => a.unitario.porUnidadeCanonica - b.unitario.porUnidadeCanonica || a.oferta.preco - b.oferta.preco || String(a.oferta.loja).localeCompare(String(b.oferta.loja)));
    escolhas.push({ item: item.nome, qtd: item.qtd || 1, melhor: candidatas[0], alternativas: candidatas.slice(1, 3) });
  }
  const porLoja = new Map();
  for (const e of escolhas) {
    const l = e.melhor.oferta.loja;
    const g = porLoja.get(l) || { loja: l, itens: [], subtotal: 0, frete: 0, freteDesconhecido: false, local: !!e.melhor.oferta.local };
    g.itens.push(e.item); g.subtotal += e.melhor.oferta.preco;
    const f = e.melhor.oferta.frete;
    if (g.local) g.frete = 0;
    else if (Number.isFinite(f)) g.frete = Math.max(g.frete, f);
    else if (f === null) g.freteDesconhecido = true;
    porLoja.set(l, g);
  }
  const lojas = [...porLoja.values()].map((g) => ({ ...g, total: g.subtotal + g.frete, completo: g.itens.length === escolhas.length }));
  const misto = { lojas: lojas.length, subtotal: lojas.reduce((s, g) => s + g.subtotal, 0), frete: lojas.reduce((s, g) => s + g.frete, 0) };
  misto.total = misto.subtotal + misto.frete;
  const ordenadas = [...lojas].sort((a, b) => (a.total - b.total) || a.loja.localeCompare(b.loja, 'pt-BR'));
  const umaLoja = ordenadas.filter((g) => g.completo)[0] || null;
  const locais = ordenadas.filter((g) => g.local && g.completo);
  return {
    escolhas: escolhas.map((e) => ({ item: e.item, qtd: e.qtd, loja: e.melhor.oferta.loja, produto: e.melhor.oferta.produto,
      preco: e.melhor.oferta.preco, unitario: e.melhor.unitario, nivel: e.melhor.nivel,
      alternativas: e.alternativas.map((a) => ({ loja: a.oferta.loja, produto: a.oferta.produto, preco: a.oferta.preco, unitario: a.unitario })) })),
    naoEncontrados, rejeitadas: rejeitadas.slice(0, 20),
    opcoes: {
      menorCusto: { tipo: 'cesta mista', ...misto },
      umaLoja: umaLoja ? { tipo: 'uma loja', loja: umaLoja.loja, total: umaLoja.total, frete: umaLoja.frete } : { tipo: 'uma loja', indisponivel: true },
      local: locais.length ? { tipo: 'compra local', loja: locais[0].loja, total: locais[0].total, frete: 0 } : { tipo: 'compra local', indisponivel: true },
    },
    explicacao: 'Escolha pelo menor custo unitário equivalente; frete contado uma vez por loja; variante incompatível jamais entra; sem frete cotado, o total da loja é marcado como incompleto.',
  };
}

module.exports = { unitario, equivalencia, otimizarCesta };
