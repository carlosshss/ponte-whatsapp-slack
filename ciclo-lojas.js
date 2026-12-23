'use strict';
/**
 * A volta de cada loja pela lista da Casa: quais itens já foram procurados, quais faltam e as promoções.
 * Só marca e mede; quem abre os apps é quem usa este módulo. `dados` é um objeto que quem chama grava, então
 * a volta sobrevive a reinício.
 *
 * dados[loja] = { id, inicio, fim, itens: { [chave]: null | 'ok' | código da falha }, promocoes: null | 'ok' | código, promocoesLidas, anuncios, precos: [chaves com preço] }
 * promocoes: 'fora' = esta volta não lê promoções (elas têm horário e registro próprios, em leitor-motor.js).
 * null = ainda não procurado. Reinício ou falha que passa sozinha: `reabrir` e só o que está pendente volta para a fila.
 * parciais[chave] = { em, respostas: { [loja]: { loja, codigo, motivo, produtos (até 10) } } }: o que as outras lojas
 * responderam no item em que uma falhou, para o preço ser fechado com todas quando ela responder.
 */
const { parouDoCodigo, PASSAGEIRAS } = require('./leitura-apps');

const VALIDADE = 3 * 3600000;

const respondeu = (r) => !!r && (!r.codigo || r.codigo === 'semProduto');

function criarCicloLojas({ dados = {}, parciais = {}, agora = Date.now } = {}) {
  const aberto = (loja) => (dados[loja] && !dados[loja].fim ? dados[loja] : null);
  function abrir(loja, chaves, id, { comPromocoes = true } = {}) {
    dados[loja] = { id, inicio: agora(), fim: null, itens: Object.fromEntries(chaves.map((k) => [k, null])), promocoes: comPromocoes ? null : 'fora', promocoesLidas: 0, anuncios: 0, precos: [] };
    return dados[loja];
  }
  /** Volta aberta que ainda vale a pena continuar (até 3 horas depois de começar). */
  const recente = (loja) => !!dados[loja] && agora() - dados[loja].inicio <= VALIDADE;
  /** Volta de novo a mesma lista: o que falhou de um jeito que passa sozinho fica pendente; o que já deu certo, não. */
  function reabrir(loja, chaves) {
    const c = dados[loja];
    if (!c || !recente(loja)) return null;
    c.fim = null;
    const naLista = new Set(chaves);
    for (const [k, v] of Object.entries(c.itens)) if (!naLista.has(k)) delete c.itens[k]; else if (PASSAGEIRAS.has(v)) c.itens[k] = null;
    if (PASSAGEIRAS.has(c.promocoes)) c.promocoes = null;
    return c;
  }
  const pendente = (loja, chave) => aberto(loja)?.itens[chave] === null;
  const promocoesPendentes = (loja) => aberto(loja)?.promocoes === null;
  const id = (loja) => aberto(loja)?.id || null;
  function marcarPreco(lojas, chave) {
    for (const loja of lojas) { const c = aberto(loja); if (c && chave in c.itens && !(c.precos = c.precos || []).includes(chave)) c.precos.push(chave); }
  }
  /** Quantos itens da lista tiveram resposta e quantos têm preço, somando as lojas. */
  function contagem(lojas) {
    const cs = lojas.map((l) => dados[l]).filter(Boolean);
    return { procurados: new Set(cs.flatMap((c) => Object.keys(c.itens).filter((k) => c.itens[k] !== null))).size, comPreco: new Set(cs.flatMap((c) => c.precos || [])).size };
  }
  /** Junta as respostas de agora com as guardadas das outras lojas para o mesmo item, e guarda enquanto alguma puder voltar. */
  function juntar(chave, respostas) {
    for (const [k, p] of Object.entries(parciais)) if (agora() - p.em > VALIDADE) delete parciais[k];
    const novas = new Set(respostas.map((r) => r.loja));
    const antes = Object.values(parciais[chave]?.respostas || {}).filter((r) => !novas.has(r.loja));
    const todas = [...respostas, ...antes];
    if (!todas.some((r) => PASSAGEIRAS.has(r.codigo))) delete parciais[chave];
    else parciais[chave] = { em: agora(), respostas: Object.fromEntries(todas.map((r) => [r.loja, { loja: r.loja, codigo: r.codigo || null, motivo: r.motivo || null, produtos: (r.produtos || []).slice(0, 10) }])) };
    return antes;
  }
  function marcarItem(chave, respostas, { soPendente = false } = {}) {
    const mudaram = [];
    for (const r of respostas) {
      const c = aberto(r.loja);
      if (!c || !(chave in c.itens) || c.itens[chave] === 'ok' || (soPendente && c.itens[chave] !== null)) continue;
      c.itens[chave] = respondeu(r) ? 'ok' : r.codigo;
      c.anuncios += (r.produtos || []).length;
      mudaram.push(r.loja);
    }
    return mudaram;
  }
  function marcarPromocoes(loja, r) {
    const c = aberto(loja);
    if (!c || c.promocoes === 'ok' || c.promocoes === 'fora') return false;
    c.promocoes = respondeu(r) ? 'ok' : r.codigo;
    c.promocoesLidas = (r.produtos || []).length;
    return true;
  }
  /** Contagens e motivo da parada. `acabou`: a fila esvaziou, então item sem resposta é erro, não reinício. */
  function medir(loja, { acabou = false } = {}) {
    const c = dados[loja];
    if (!c) return null;
    const v = Object.values(c.itens), procurados = v.filter((x) => x === 'ok').length;
    const falhas = [...v.filter((x) => x && x !== 'ok'), ...(c.promocoes && c.promocoes !== 'ok' && c.promocoes !== 'fora' ? [c.promocoes] : [])];
    const semTentar = v.some((x) => x === null) || c.promocoes === null;
    const vezes = new Map();
    for (const f of falhas) vezes.set(f, (vezes.get(f) || 0) + 1);
    const codigo = falhas.length ? [...vezes].sort((a, b) => b[1] - a[1])[0][0] : semTentar ? (acabou ? 'erro' : 'reinicio') : c.anuncios || c.promocoesLidas ? null : 'semProduto';
    return { parou: codigo === null ? 'terminou' : codigo === 'reinicio' ? 'reinicio' : parouDoCodigo(codigo, { abriu: procurados > 0 }), codigo, motivo: null, evidencia: null,
      promocoes: { lidas: c.promocoesLidas, total: null }, encartes: null, itens: { procurados, total: v.length } };
  }
  function fechar(loja) { if (dados[loja]) dados[loja].fim = agora(); }
  return { aberto, recente, abrir, reabrir, pendente, promocoesPendentes, id, marcarPreco, contagem, juntar, marcarItem, marcarPromocoes, medir, fechar };
}
module.exports = { criarCicloLojas };
