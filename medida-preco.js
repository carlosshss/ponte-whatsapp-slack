'use strict';
/**
 * Medida escrita no nome de um produto e o preço que ela permite comparar.
 * "Ketchup Heinz 743g" por R$ 13,69 → R$ 18,43 o kg; "Lã de aço 60 g com 8" por R$ 1,99 → R$ 0,25 cada.
 * Sem medida dos dois lados não existe "mais barato": comparar() devolve null.
 */
const sem = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const num = (s) => Number(/^\d{1,3}(?:\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : String(s).replace(',', '.'));
const UNIDADES = {
  kg: ['g', 1000], quilo: ['g', 1000], quilos: ['g', 1000],
  g: ['g', 1], gr: ['g', 1], grs: ['g', 1], grama: ['g', 1], gramas: ['g', 1],
  ml: ['ml', 1], l: ['ml', 1000], lt: ['ml', 1000], lts: ['ml', 1000], litro: ['ml', 1000], litros: ['ml', 1000],
};
const RE_TAMANHO = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(kg|quilos?|gramas?|grs?|g|ml|litros?|lts?|l)(?![a-z])/g;
// Capacidade do recipiente (saco de lixo 100 L, caixa d'água 500 L) não é volume do conteúdo:
// não vira preço por litro nem comparação de litros entre produtos.
const EH_CAPACIDADE = /\b(?:sacos?|saco de lixo|capacidade|lixeira|tambor|caixa d ?agua|marmita|vasilha|pote|garrafa termica)\b/;
const N = '(\\d{1,3})';
// Kit: várias embalagens, cada uma do tamanho escrito. "com 8" solto é unidades dentro do peso total.
const RE_KIT = [
  new RegExp(`\\bkit\\s*(?:de|com|c/)?\\s*${N}(?!\\s*(?:kg|g|ml|l)\\b)`),
  new RegExp(`\\b${N}\\s*(?:pacotes|pcts|fardos|caixas|potes|latas|garrafas)\\b`),
  new RegExp(`(?<![\\d.,])${N}\\s*x\\s*\\d`),
  new RegExp(`\\d\\s*(?:kg|g|ml|l)\\s*x\\s*${N}\\b`),
];
const RE_PACOTE = [
  new RegExp(`\\b(?:com|c\\/)\\s*${N}(?!\\s*(?:kg|g|gr|ml|l|lt|%|m|metros?)\\b)(?![\\d.,])`),
  new RegExp(`\\bpacotes?\\s*(?:de|com|c\\/)?\\s*${N}(?!\\s*(?:kg|g|gr|ml|l|lt|%|m|metros?)\\b)(?![\\d.,])`),
  new RegExp(`(?<![\\d.,])${N}\\s*(?:unidades|unid|und|uns?|rolos|saches?|folhas duplas|fraldas)\\b`),
  new RegExp(`\\bleve\\s*${N}\\b`),
];

/** { qtd, base: 'g'|'ml'|null, pacote: N|null, kit: bool } lido do texto. qtd é o total na base. */
function lerMedida(texto) {
  const t = sem(texto);
  let pacote = null, kit = false;
  for (const re of RE_KIT) { const m = t.match(re); if (m && Number(m[1]) > 1) { pacote = Number(m[1]); kit = true; break; } }
  if (!pacote) for (const re of RE_PACOTE) { const m = t.match(re); if (m && Number(m[1]) > 1) { pacote = Number(m[1]); break; } }
  if (!kit && /\bkit\b/.test(t)) {
    kit = true;
    const m = t.match(/\bkit\b.*?\b(?:com|de|c\/)\s*(\d{1,3})\b(?!\s*(?:kg|g|ml|l)\b)/);
    if (m && Number(m[1]) > 1) pacote = Number(m[1]);
  }
  const tamanhos = [...t.matchAll(RE_TAMANHO)].filter((m) => !(EH_CAPACIDADE.test(t) && /^(?:l|lt|lts|litros?|litro)$/.test(m[2])))
    .map((m) => { const u = UNIDADES[m[2]]; return { qtd: num(m[1]) * u[1], base: u[0] }; }).filter((x) => x.qtd > 0);
  if (!tamanhos.length) return { qtd: pacote, base: null, pacote, kit };
  const { base } = tamanhos[0];
  let qtd = tamanhos[0].qtd;
  if (kit && pacote) qtd *= pacote;
  return { qtd: Math.round(qtd * 1000) / 1000, base, pacote, kit };
}

/** Medida de um item cadastrado (quantidade + unidade em campos separados) somada à do nome. */
function medidaDoItem(nome, qtd, un) {
  const doNome = lerMedida(nome);
  if (doNome.base) return doNome;
  const u = UNIDADES[sem(un)];
  if (u && Number(qtd) > 0) return { qtd: Number(qtd) * u[1], base: u[0], pacote: doNome.pacote, kit: doNome.kit };
  return doNome;
}

const reais = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const reaisMedida = (v) => (v > 0 && v < 0.005 ? 'menos de R$ 0,01' : reais(v));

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

module.exports = { lerMedida, medidaDoItem, precoPorMedida, textoDaMedida, precoComMedida, comparar, reais };
