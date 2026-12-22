'use strict';
/**
 * Medida escrita no nome de um produto e o preço que ela permite comparar.
 * "Ketchup Heinz 743g" por R$ 13,69 → R$ 18,43 o kg; "Lã de aço 60 g com 8" por R$ 1,99 → R$ 0,25 cada.
 * Sem medida dos dois lados não existe "mais barato": comparar() devolve null.
 * Distingue dimensões (cm/mm/m), capacidade do recipiente (L), carga suportada (kg),
 * conteúdo líquido/peso, quantidade de itens e pacotes/kit.
 */
const sem = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const num = (s) => Number(/^\d{1,3}(?:\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : String(s).replace(',', '.'));
const UNIDADES = {
  kg: ['g', 1000], quilo: ['g', 1000], quilos: ['g', 1000],
  g: ['g', 1], gr: ['g', 1], grs: ['g', 1], grama: ['g', 1], gramas: ['g', 1],
  ml: ['ml', 1], l: ['ml', 1000], lt: ['ml', 1000], lts: ['ml', 1000], litro: ['ml', 1000], litros: ['ml', 1000],
};
const MEDIDA_RE = '(kg|quilos?|gramas?|grs?|g|ml|litros?|lts?|l)';
const RE_TAMANHO = new RegExp('(?<![\\d.,])(\\d+(?:[.,]\\d+)?)\\s*' + MEDIDA_RE + '(?![a-z])', 'g');
const EH_RECIPIENTE = /\b(?:sacos?|saco de lixo|capacidade|lixeira|tambor|caixa d ?agua|marmita|vasilha|pote|garrafa termica)\b/;
const N = '(\\d{1,3})';
const arredondar = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-9) / 100 : n; };
const reais = (v) => 'R$ ' + arredondar(Number(v)).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const reaisMedida = (v) => (v > 0 && v < 0.005 ? 'menos de R$ 0,01' : reais(v));

/** Separa o que é rusticidade/medida do texto: dimensões, carga suportada e capacidade não são conteúdo. */
function trechosIgnorados(t) {
  const spans = [];
  const add = (m) => spans.push([m.index, m.index + m[0].length]);
  // 75 x 105 cm, 100 cm x 50 cm, 75x105cm
  for (const m of t.matchAll(/\d+(?:[.,]\d+)?\s*(?:cm|mm|metros?|m)?\s*(?:x|×)\s*\d+(?:[.,]\d+)?\s*(?:cm|mm|metros?|m)\b/g)) add(m);
  for (const m of t.matchAll(/\d+(?:[.,]\d+)?\s*(?:cm|mm|metros?|m)\s*(?:x|×)\s*\d+(?:[.,]\d+)?\s*(?:cm|mm|metros?|m)?\b/g)) add(m);
  // suporta até 20 kg, resistência de 20kg, carga máxima 20 kg, aguenta 20kg, peso máximo 20 kg
  for (const m of t.matchAll(/(?:suporta(?:ndo)?|suporte(?:\s+de)?|carga(?:\s+(?:de|maxima|m[aá]xima))?|resist[eê]ncia(?:\s+(?:de|a))?|aguenta|peso\s+m[aá]ximo(?:\s+de)?)\s+(?:at[eé]\s+)?\d+(?:[.,]\d+)?\s*(?:kg|quilos?|g|gr|gramas?)\b/g)) add(m);
  // "até 20 kg" em título de saco/capacidade também é carga, não peso do conteúdo
  if (EH_RECIPIENTE.test(t)) for (const m of t.matchAll(/\bat[eé]\s+\d+(?:[.,]\d+)?\s*(?:kg|quilos?|g|gr|gramas?)\b/g)) add(m);
  return spans;
}
const dentro = (spans, idx) => spans.some(([a, b]) => idx >= a && idx < b);

/** Análise detalhada: conteúdo, dimensões, capacidade, carga, itens e embalagens. */
function analisarMedida(texto) {
  const t = sem(texto);
  const ignorar = trechosIgnorados(t);
  const recipiente = EH_RECIPIENTE.test(t);
  const medidas = [];
  for (const m of t.matchAll(RE_TAMANHO)) {
    if (dentro(ignorar, m.index)) continue;
    const u = UNIDADES[m[2]];
    if (!u) continue;
    if (recipiente && (u[0] === 'ml')) {
      // Capacidade do recipiente (saco 100 L, caixa d'água 500 L) não é volume do conteúdo.
      if (/^(?:l|lt|lts|litros?|litro)$/.test(m[2])) continue;
    }
    const qtd = num(m[1]) * u[1];
    if (!(qtd > 0)) continue;
    medidas.push({ qtd, base: u[0], index: m.index, span: m[0] });
  }
  // Também guarda a base do texto original para diferenciar "2 x 500g" e "500g x 2".
  const candidatos = [];
  const addCand = (n, kind, prioridade, { kit = false, multiplica = false } = {}) => {
    n = Number(n);
    if (!(n > 1) || !Number.isFinite(n) || n > 9999) return;
    candidatos.push({ n, kind, prioridade, kit, multiplica });
  };
  const foraIgnorado = (idx) => !dentro(ignorar, idx);
  // pacote com 25 unidades / pacote 10 / 25 unidades
  for (const m of t.matchAll(new RegExp('\\b(?:pacotes?|pct|caixas?|fardos?|kits?)\\s+(?:com|de|c\\/)?\\s*' + N + '\\s*(?:unidades?|unid|und|uns?|rolos?|folhas duplas|fraldas|sach[eê]s?)?\\b', 'g'))) {
    if (foraIgnorado(m.index)) addCand(m[1], 'pacote', 100);
  }
  for (const m of t.matchAll(new RegExp('(?<![\\d.,])' + N + '\\s*(?:unidades|unid|und|uns?|rolos|saches?|folhas duplas|fraldas)\\b', 'g'))) {
    if (foraIgnorado(m.index)) addCand(m[1], 'unidades', 80);
  }
  // kit N
  for (const m of t.matchAll(new RegExp('\\bkit\\s*(?:de|com|c\\/)?\\s*' + N + '(?!\\s*(?:kg|g|gr|ml|l|lt)\\b)', 'g'))) {
    if (foraIgnorado(m.index)) addCand(m[1], 'kit', 90, { kit: true, multiplica: true });
  }
  // N x 500g (o número antes do x é a quantidade de embalagens)
  for (const m of t.matchAll(/(?<![\d.,])(\d{1,3})\s*(?:x|×)\s*(\d+(?:[.,]\d+)?)\s*(kg|quilos?|gramas?|grs?|g|ml|litros?|lts?|l)(?![a-z])/g)) {
    if (!foraIgnorado(m.index)) continue;
    addCand(m[1], 'kit-x', 85, { kit: true, multiplica: true });
  }
  // 500g x 2
  for (const m of t.matchAll(new RegExp('(\\d+(?:[.,]\\d+)?)\\s*' + MEDIDA_RE + '\\s*(?:x|×)\\s*' + N + '\\b', 'g'))) {
    if (!foraIgnorado(m.index)) continue;
    addCand(m[3], 'kit-x', 85, { kit: true, multiplica: true });
  }
  // 10 sachês de 300g / 6 pacotes de 500ml
  for (const m of t.matchAll(new RegExp('(?<![\\d.,])' + N + '\\s*(?:sach[eê]s?|pacotes?|pcts?|fardos?|caixas?|latas?|garrafas?|potes?|vidros?)\\s+de\\s+(\\d+(?:[.,]\\d+)?)\\s*' + MEDIDA_RE + '\\b', 'g'))) {
    if (!foraIgnorado(m.index)) continue;
    addCand(m[1], 'pacote-de', 80, { kit: false, multiplica: true });
  }
  // N pacotes/fardos/caixas/potes/latas/garrafas (sem unidade de conteúdo)
  for (const m of t.matchAll(new RegExp('(?<![\\d.,])' + N + '\\s*(?:pacotes|pcts|fardos|caixas|potes|latas|garrafas)\\b', 'g'))) {
    if (foraIgnorado(m.index)) addCand(m[1], 'pacotes', 70);
  }
  // com 8 / leve 8 (sem unidade de medida nem dimensão)
  for (const m of t.matchAll(new RegExp('\\b(?:com|c\\/|leve)\\s*' + N + '(?!\\s*(?:kg|g|gr|ml|l|lt|%|m|metros?|cm|mm)\\b)(?![\\d.,])', 'g'))) {
    if (foraIgnorado(m.index)) addCand(m[1], 'com', 60);
  }
  // Dúvida quando duas contagens legítimas de mesma força divergem.
  const ordenados = candidatos.slice().sort((a, b) => b.prioridade - a.prioridade);
  const melhor = ordenados[0] || null;
  const duvida = !!melhor && ordenados.some((x) => x !== melhor && x.prioridade === melhor.prioridade && x.n !== melhor.n);
  let pacote = melhor ? melhor.n : null, kit = false, multiplica = false;
  if (melhor) {
    const iguais = ordenados.filter((x) => x.n === melhor.n && x.prioridade === melhor.prioridade);
    kit = iguais.some((x) => x.kit) || /\bkit\b/.test(t);
    multiplica = iguais.some((x) => x.multiplica);
  }
  const conteudo = medidas.length ? medidas[0] : null;
  const medidasDiferentes = [...new Set(medidas.map((m) => m.qtd + m.base))].length > 1;
  const capM = recipiente ? t.match(/\b(\d+(?:[.,]\d+)?)\s*(l|litros?|ml)\b/) : null;
  const capacidade = capM ? num(capM[1]) * (/^(?:l|litros?|litro)$/.test(capM[2]) ? 1000 : 1) : null;
  const cargaM = t.match(/(?:suporta(?:ndo)?|suporte(?:\s+de)?|carga(?:\s+(?:de|maxima|m[aá]xima))?|resist[eê]ncia(?:\s+(?:de|a))?|aguenta|peso\s+m[aá]ximo(?:\s+de)?|at[eé])\s*(?:at[eé]\s+)?(\d+(?:[.,]\d+)?)\s*(kg|quilos?|g|gr|gramas?)\b/);
  const carga = cargaM ? num(cargaM[1]) * (/^(?:kg|quilos?)$/.test(cargaM[2]) ? 1000 : 1) : null;
  const dimensoes = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:cm|mm|m)?\s*(?:x|×)\s*(\d+(?:[.,]\d+)?)\s*(cm|mm|m)\b/g)].map((m) => ({ largura: num(m[1]), unidade: m[3], altura: num(m[2]) }));
  return { t, ignorar, medidas, conteudo, pacote, kit, multiplica, duvida, medidasDiferentes, recipiente, capacidade, carga, dimensoes };
}

/** { qtd, base: 'g'|'ml'|null, pacote: N|null, kit: bool } lido do texto. qtd é o total na base. */
const CACHE_MEDIDA = new Map();
const CACHE_MEDIDA_MAX = 20000;
function lerMedida(texto) {
  // Pura no texto, e chamada milhares de vezes por montagem do painel (cada análise é um punhado de regex).
  const chave = String(texto ?? '');
  const guardada = CACHE_MEDIDA.get(chave);
  if (guardada) return { ...guardada };
  const r = lerMedidaCalculada(texto);
  if (CACHE_MEDIDA.size >= CACHE_MEDIDA_MAX) CACHE_MEDIDA.delete(CACHE_MEDIDA.keys().next().value);
  CACHE_MEDIDA.set(chave, r);
  return { ...r };
}
function lerMedidaCalculada(texto) {
  const a = analisarMedida(texto);
  if (!a.conteudo) return { qtd: a.pacote, base: null, pacote: a.pacote, kit: a.kit };
  let qtd = a.conteudo.qtd;
  if ((a.kit || a.multiplica) && a.pacote) qtd *= a.pacote;
  return { qtd: Math.round(qtd * 1000) / 1000, base: a.conteudo.base, pacote: a.pacote, kit: a.kit };
}

/** Medida de um item cadastrado (quantidade + unidade em campos separados) somada à do nome. */
function medidaDoItem(nome, qtd, un) {
  const doNome = lerMedida(nome);
  if (doNome.base) return doNome;
  const u = UNIDADES[sem(un)];
  if (u && Number(qtd) > 0) return { qtd: Number(qtd) * u[1], base: u[0], pacote: doNome.pacote, kit: doNome.kit };
  return doNome;
}

/** Preço por kg ou litro, ou por unidade do pacote. null quando o nome não traz medida. */
function precoPorMedida(preco, medida) {
  const m = typeof medida === 'string' ? lerMedida(medida) : medida;
  if (!(preco > 0) || !m) return null;
  if (m.base && m.qtd > 0) return { valor: preco / (m.qtd / 1000), base: m.base, rotulo: m.base === 'g' ? 'kg' : 'litro' };
  if (m.pacote > 1) return { valor: preco / m.pacote, base: 'un', rotulo: 'unidade' };
  return null;
}

/** Complemento do preço na tela: "R$ 18,43 o kg" ou "o pacote com 8 (R$ 0,25 cada)". '' sem medida. */
function textoDaMedida(preco, titulo) {
  const m = typeof titulo === 'string' ? lerMedida(titulo) : titulo;
  if (!(preco > 0) || !m) return '';
  const partes = [];
  if (m.pacote > 1) partes.push(`${m.kit ? 'o kit' : 'o pacote'} com ${m.pacote} (${reaisMedida(preco / m.pacote)} cada)`);
  if (m.base && m.qtd > 0) partes.push(`${reaisMedida(preco / (m.qtd / 1000))} o ${m.base === 'g' ? 'kg' : 'litro'}`);
  return partes.join(', ');
}

/** "R$ 1,99 o pacote com 8 (R$ 0,25 cada)" ou "R$ 13,69 (R$ 18,43 o kg)". */
function precoComMedida(preco, titulo) {
  const m = typeof titulo === 'string' ? lerMedida(titulo) : titulo;
  const t = textoDaMedida(preco, m);
  if (!t) return reais(preco);
  return m.pacote > 1 ? `${reais(preco)} ${t}` : `${reais(preco)} (${t})`;
}

/**
 * Compara dois preços na mesma medida. Devolve { pct, rotulo, a, b } (pct > 0: a é mais barato que b)
 * ou null se falta medida de um lado, se as medidas são de tipos diferentes ou se os dois não casam.
 */
function comparar(precoA, medidaA, precoB, medidaB) {
  const a = precoPorMedida(precoA, medidaA), b = precoPorMedida(precoB, medidaB);
  if (!a || !b || a.base !== b.base) return null;
  return { pct: Math.round((1 - a.valor / b.valor) * 100), rotulo: a.rotulo, a: a.valor, b: b.valor };
}

module.exports = { lerMedida, analisarMedida, medidaDoItem, precoPorMedida, textoDaMedida, precoComMedida, comparar, reais };
