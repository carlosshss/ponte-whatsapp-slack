'use strict';
// R18 (T-0235): unidades canônicas da Casa. Massa em g, volume em ml, contagem em un.
// Pacote e caixa são embalagens de itens contados (valem como un). Normaliza sem confundir
// variantes: 5 kg é diferente de 500 g na unidade, mas os dois convertem para gramas.
const MEDIDAS = {
  g: { base: 'g', fator: 1 }, kg: { base: 'g', fator: 1000 },
  ml: { base: 'ml', fator: 1 }, l: { base: 'ml', fator: 1000 }, litro: { base: 'ml', fator: 1000 },
  un: { base: 'un', fator: 1 }, cx: { base: 'un', fator: 1 }, pacote: { base: 'un', fator: 1 },
};
const normalizarUnidade = (un) => {
  const k = String(un || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  return Object.hasOwn(MEDIDAS, k) ? k : null;
};
const baseDe = (un) => { const m = MEDIDAS[normalizarUnidade(un)]; return m ? m.base : null; };
/** Valor na unidade canônica da base (g, ml ou un); null quando não converte. */
function paraCanonico(qtd, un) {
  const m = MEDIDAS[normalizarUnidade(un)];
  const q = Number(qtd);
  if (!m || !Number.isFinite(q) || q < 0) return null;
  return { qtd: Math.round(q * m.fator * 1000) / 1000, un: m.base };
}
/** Converte entre unidades da mesma base; null quando as bases diferem. */
function converter(qtd, de, para) {
  const a = MEDIDAS[normalizarUnidade(de)], b = MEDIDAS[normalizarUnidade(para)];
  const q = Number(qtd);
  if (!a || !b || a.base !== b.base || !Number.isFinite(q)) return null;
  return Math.round(q * a.fator / b.fator * 1000) / 1000;
}
/** Arredondamento de embalagem: quantos pacotes inteiros cobrem a necessidade (mínimo 1). */
function pacotesPara(necessario, tamanhoPacote = 1) {
  const n = Number(necessario), t = Number(tamanhoPacote);
  if (!Number.isFinite(n) || n <= 0) return 1;
  if (!Number.isFinite(t) || t <= 0) return Math.max(1, Math.ceil(n));
  return Math.max(1, Math.ceil(n / t));
}
const mesmaBase = (a, b) => !!baseDe(a) && baseDe(a) === baseDe(b);
module.exports = { MEDIDAS, normalizarUnidade, baseDe, paraCanonico, converter, pacotesPara, mesmaBase };
