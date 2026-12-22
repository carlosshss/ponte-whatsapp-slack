'use strict';
/**
 * A volta de cada loja pela lista da Casa: quais itens já foram procurados, quais faltam e as promoções.
 * Só marca e mede; quem abre os apps é quem usa este módulo. `dados` é um objeto que quem chama grava, então
 * a volta sobrevive a reinício.
 *
 * dados[loja] = { id, inicio, fim, itens: { [chave]: null | 'ok' | código da falha }, promocoes: null | 'ok' | código, promocoesLidas, anuncios }
 */
const { parouDoCodigo } = require('./leitura-apps');

const respondeu = (r) => !!r && (!r.codigo || r.codigo === 'semProduto');

function criarCicloLojas({ dados = {}, agora = Date.now } = {}) {
  const aberto = (loja) => (dados[loja] && !dados[loja].fim ? dados[loja] : null);
  function abrir(loja, chaves, id) {
    dados[loja] = { id, inicio: agora(), fim: null, itens: Object.fromEntries(chaves.map((k) => [k, null])), promocoes: null, promocoesLidas: 0, anuncios: 0 };
    return dados[loja];
  }
  function marcarItem(chave, respostas) {
    const mudaram = [];
    for (const r of respostas) {
      const c = aberto(r.loja);
      if (!c || !(chave in c.itens) || c.itens[chave] === 'ok') continue;
      c.itens[chave] = respondeu(r) ? 'ok' : r.codigo;
      c.anuncios += (r.produtos || []).length;
      mudaram.push(r.loja);
    }
    return mudaram;
  }
  function marcarPromocoes(loja, r) {
    const c = aberto(loja);
    if (!c || c.promocoes === 'ok') return false;
    c.promocoes = respondeu(r) ? 'ok' : r.codigo;
    c.promocoesLidas = (r.produtos || []).length;
    return true;
  }
  /** Contagens e motivo da parada. `cortada`: a volta acabou com itens sem tentar. */
  function medir(loja) {
    const c = dados[loja];
    if (!c) return null;
    const v = Object.values(c.itens), procurados = v.filter((x) => x === 'ok').length;
    const falhas = [...v.filter((x) => x && x !== 'ok'), ...(c.promocoes && c.promocoes !== 'ok' ? [c.promocoes] : [])];
    const semTentar = v.some((x) => x === null) || c.promocoes === null;
    const vezes = new Map();
    for (const f of falhas) vezes.set(f, (vezes.get(f) || 0) + 1);
    const codigo = falhas.length ? [...vezes].sort((a, b) => b[1] - a[1])[0][0] : semTentar ? 'reinicio' : c.anuncios || c.promocoesLidas ? null : 'semProduto';
    return { parou: codigo === null ? 'terminou' : codigo === 'reinicio' ? 'reinicio' : parouDoCodigo(codigo, { abriu: procurados > 0 }), codigo, motivo: null, evidencia: null,
      promocoes: { lidas: c.promocoesLidas, total: null }, encartes: null, itens: { procurados, total: v.length } };
  }
  function fechar(loja) { if (dados[loja]) dados[loja].fim = agora(); }
  return { aberto, abrir, marcarItem, marcarPromocoes, medir, fechar };
}
module.exports = { criarCicloLojas };
