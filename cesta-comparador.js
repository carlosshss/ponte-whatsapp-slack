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
  // identidade pela mesma regra de tipo-produto (acessório, derivado, ingrediente, variante...), antes do preço
  const tipoDiferente = require('./tipo-produto').outroTipo(ref.nome || ref.produto || '', oferta.produto || '');
  if (tipoDiferente && !motivos.includes('produto_diferente')) motivos.push('produto_diferente:' + tipoDiferente);
  if (motivos.length) return { nivel: 'incompativel', confianca: 0, motivos };
  return { nivel: 'substituivel', confianca: Math.min(1, (a.length - fora.length) / Math.max(1, a.length)), motivos: [] };
}

/**
 * Otimiza a cesta: opções por loja (menos lojas), compra local e cesta mista (menor custo).
 * Deslocamento (R$ por loja além da primeira) só entra na decisão: dividir a cesta exige economia maior que ele.
 * Frete entra UMA vez por loja; frete desconhecido é marcado como tal, nunca somado em silêncio.
 */
function otimizarCesta(lista = [], ofertas = [], { agora = Date.now(), deslocamento = 0 } = {}) {
  const vivas = (ofertas || []).filter((o) => o && o.disponivel !== false && Number.isFinite(o.preco) && o.preco > 0);
  const grupos = [], naoEncontrados = [], rejeitadas = [];
  for (const item of lista) {
    const candidatas = [];
    const alvo = item.unidade ? paraCanonico(item.qtdLiquida ?? 1, item.unidade) : null;
    for (const o of vivas) {
      if (!o.loja || (o.validade && o.validade < require('./hora-sp').dia(agora))) continue;
      const eq = equivalencia({ ...item, unidade: item.unidade || o.unidade }, o);
      const pacote = paraCanonico(o.qtdLiquida ?? 1, o.unidade || 'un');
      const u = unitario(o.preco, o.qtdLiquida ?? 1, o.unidade || 'un');
      if (eq.nivel === 'incompativel' || !u || (alvo && alvo.un !== pacote.un)) {
        rejeitadas.push({ item: item.nome, oferta: o.produto, motivos: eq.motivos }); continue;
      }
      const qtd = Math.max(1, Math.ceil((item.qtd || 1) * (alvo ? alvo.qtd / pacote.qtd : 1)));
      candidatas.push({ oferta: o, qtd, unitario: u, nivel: eq.nivel, custo: Math.round(qtd * o.preco * 100) / 100,
        frete: o.local ? 0 : Number.isFinite(o.frete) && o.frete >= 0 ? o.frete : null });
    }
    if (!candidatas.length) { naoEncontrados.push(item.nome); continue; }
    candidatas.sort((a, b) => a.custo - b.custo || (`${a.oferta.loja}|${a.oferta.produto}` < `${b.oferta.loja}|${b.oferta.produto}` ? -1 : 1)); // desempate fixo
    grupos.push({ item: item.nome, candidatas });
  }
  const { estados, limitado } = combinar(grupos, { deslocamento });
  const melhor = estados[0];
  const escolhas = melhor.escolhas.map((c,i) => ({ item: grupos[i].item, qtd: c.qtd, melhor: c,
    alternativas: grupos[i].candidatas.filter((x) => x !== c).slice(0,2) }));
  const frete = [...melhor.lojas.values()].reduce((a,b) => a+b,0);
  const misto = { lojas: melhor.lojas.size, subtotal: melhor.total - frete, frete,
    total: grupos.length ? melhor.total : null, parcial: melhor.incerto || !!naoEncontrados.length, limitado };
  const unica = (local) => {
    const e = estados.find((x) => x.lojas.size === 1 && !x.incerto && (!local || x.escolhas.every((c) => c.oferta.local)));
    if (!e || naoEncontrados.length) return null;
    const [loja, frete] = [...e.lojas][0];
    return { loja, frete, total: e.total };
  };
  const umaLoja = unica(false), locais = [unica(true)].filter(Boolean);
  return {
    escolhas: escolhas.map((e) => ({ item: e.item, qtd: e.qtd, loja: e.melhor.oferta.loja, produto: e.melhor.oferta.produto,
      preco: e.melhor.oferta.preco, subtotal: e.melhor.custo, unitario: e.melhor.unitario, nivel: e.melhor.nivel,
      alternativas: e.alternativas.map((a) => ({ loja: a.oferta.loja, produto: a.oferta.produto, preco: a.oferta.preco, unitario: a.unitario })) })),
    naoEncontrados, rejeitadas: rejeitadas.slice(0, 20),
    opcoes: {
      menorCusto: { tipo: 'cesta mista', ...misto },
      umaLoja: umaLoja ? { tipo: 'uma loja', loja: umaLoja.loja, total: umaLoja.total, frete: umaLoja.frete } : { tipo: 'uma loja', indisponivel: true },
      local: locais.length ? { tipo: 'compra local', loja: locais[0].loja, total: locais[0].total, frete: 0 } : { tipo: 'compra local', indisponivel: true },
    },
    explicacao: 'Escolha pelo total das embalagens necessárias com preferência por frete conhecido; frete contado uma vez por loja; variante incompatível jamais entra; sem frete cotado, o total da loja é marcado como incompleto.',
  };
}

function combinar(grupos, { deslocamento = 0 } = {}) {
  const desloc = Number.isFinite(Number(deslocamento)) && Number(deslocamento) > 0 ? Number(deslocamento) : 0;
  const efetivo = (e) => e.total + desloc * Math.max(0, e.lojas.size - 1); // custo para decidir, com o deslocamento das lojas extras
  // Para o mesmo conjunto de lojas e fretes basta manter a soma mais barata.
  const ordem = (a,b) => Number(a.incerto) - Number(b.incerto) || efetivo(a) - efetivo(b) || a.lojas.size - b.lojas.size;
  let estados = [{ lojas: new Map(), total: 0, incerto: false, escolhas: [] }], limitado = false;
  for (const grupo of grupos) {
    const proximos = new Map();
    for (const e of estados) for (const c of grupo.candidatas) {
      const loja = c.oferta.loja, lojas = new Map(e.lojas), anterior = lojas.get(loja) || 0;
      const frete = Math.max(anterior, c.frete ?? 0);
      lojas.set(loja, frete);
      const novo = { lojas, total: e.total + c.custo + frete - anterior, incerto: e.incerto || c.frete == null, escolhas: [...e.escolhas, c] };
      const chave = JSON.stringify([[...lojas].sort(), novo.incerto]);
      if (!proximos.has(chave) || ordem(novo, proximos.get(chave)) < 0) proximos.set(chave, novo);
    }
    estados = [...proximos.values()].sort(ordem);
    if (estados.length > 512) {
      limitado = true;
      estados = estados.filter((e,i) => i < 512 || e.lojas.size === 1);
    }
  }
  return { estados, limitado };
}

module.exports = { combinar, unitario, equivalencia, otimizarCesta };
