'use strict';
/**
 * A mesma oferta escrita de dois jeitos pela IA: "Pão de Alho c/ Queijo 320g (Clube)" e "Pao de Alho com Queijo 320gr".
 * Só junta com preço igual, os mesmos tamanhos e as mesmas palavras; sabor, tipo, cor ou tamanho a mais de um lado separa.
 */
const sem = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const POR_UNIDADE = { kg: ['g', 1000], g: ['g', 1], gr: ['g', 1], grs: ['g', 1], l: ['ml', 1000], lt: ['ml', 1000], ml: ['ml', 1] };
/** Ligação e embalagem: não mudam qual é o produto. "sem" e "s/" mudam, e por isso ficam. */
const NEUTRAS = new Set(['de', 'do', 'da', 'dos', 'das', 'em', 'e', 'a', 'o', 'com', 'c', 'p', 'para', 'pct', 'pacote', 'bdj', 'bandeja', 'un', 'und', 'unid', 'unidade', 'unidades']);
const raiz = (w) => (w.length >= 5 ? w.replace(/s$/, '').replace(/[ao]$/, '') : w);

function chaveDaOferta({ produto, preco }) {
  const tamanhos = [];
  const texto = sem(produto)
    .replace(/\((?:oferta |preco )?(?:do )?clube[^)]*\)/g, ' ') // "(Clube)", "(Clube Brasil)", "(Clube, limite 24 un)"
    .replace(/\bs\/\s*/g, ' sem ').replace(/['’`]/g, '')
    .replace(/(\d+(?:[.,]\d+)?)\s*(kg|grs?|g|ml|lt?)(?![a-z0-9])/g, (_, n, u) => { const [base, vezes] = POR_UNIDADE[u]; tamanhos.push(Math.round(Number(n.replace(',', '.')) * vezes) + base); return ' '; })
    .replace(/(\d)[.,](\d)/g, '$1_$2');
  const palavras = texto.split(/[^a-z0-9_+%]+/).filter((w) => w && !NEUTRAS.has(w)).map((w) => (/^\d+$/.test(w) ? String(Number(w)) : raiz(w)));
  return { produto, preco: Number(preco), tamanhos: tamanhos.sort().join('|'), palavras: palavras.sort() };
}
/** Uma letra trocada, a mais ou a menos numa palavra comprida ("Marraso" e "Marrasso"). Número nunca. */
function quaseIgual(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  const [m, n] = a.length >= b.length ? [a, b] : [b, a];
  return m.slice(i + 1) === n.slice(m.length === n.length ? i + 1 : i);
}
function mesmaOferta(a, b) {
  if (a.preco !== b.preco || a.tamanhos !== b.tamanhos || a.palavras.length !== b.palavras.length || !a.palavras.length) return false;
  const faltam = [...b.palavras];
  return a.palavras.every((p) => { const i = faltam.findIndex((q) => quaseIgual(p, q)); return i >= 0 && faltam.splice(i, 1); });
}
module.exports = { chaveDaOferta, mesmaOferta };
