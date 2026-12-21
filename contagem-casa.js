'use strict';
// UX56 — modelo canônico de contagem da Casa. Tudo que o painel (selo, cabeçalho da aba, lista, preços, ofertas, ciclo)
// e o WhatsApp mostram como número sai daqui, calculado uma vez no backend. O navegador só lê; nunca reconta.

/** Definição única de "em falta" (item a repor): acabou, acabando ou pouco. */
const ESTADOS_EM_FALTA = ['acabou', 'acabando', 'pouco'];
const emFalta = (item) => !!item && ESTADOS_EM_FALTA.includes(item.estado);
/** f04/UX55: "sem contagem" (quantidade nunca informada) é diferente de "estoque zero" (contado). Só `qtd` numérica é contagem. */
const semContagem = (item) => !!item && (item.contagem ? item.contagem === 'sem_contagem' : !Number.isFinite(item.qtd));

/**
 * Balde de cobertura de preço de um item da lista de preços. Cada item cai em UM balde só, nesta ordem de precedência:
 *   1. kit            (estadoCotacao 'kit' ou i.kit: vale antes de 'anterior', porque um preço anterior de kit continua sendo kit)
 *   2. incompativel   (anúncio de outro produto)
 *   3. a_confirmar    (tamanho do pacote ainda não confirmado)
 *   4. legado         (leitura antiga, fora dos apps)
 *   5. anterior       (preço compatível, mas fora da janela ou com a última atualização falha)
 *   6. confirmado     (estadoCotacao 'compativel' COM preço; compatível sem preço não é confirmado e cai em 'outro')
 *   7. falha          ('falha' ou 'invalida')
 *   8. sem_resultado  ('sem_oferta' ou 'sem_resultado')
 *   9. pendente       ('na_fila' ou 'nao_pesquisado')
 *  10. outro          (qualquer estado não previsto)
 */
function baldeDePreco(i) {
  const e = (i && i.estadoCotacao) || '';
  if (e === 'kit' || (i && i.kit === true)) return 'kit';
  if (e === 'incompativel') return 'incompativel';
  if (e === 'a_confirmar') return 'a_confirmar';
  if (e === 'legado') return 'legado';
  if (e === 'anterior') return 'anterior';
  if (e === 'compativel' && i.preco != null) return 'confirmado';
  if (e === 'falha' || e === 'invalida') return 'falha';
  if (e === 'sem_oferta' || e === 'sem_resultado') return 'sem_resultado';
  if (e === 'na_fila' || e === 'nao_pesquisado') return 'pendente';
  return 'outro';
}
const CHAVE_DO_BALDE = { confirmado: 'confirmados', anterior: 'anteriores', kit: 'kits', a_confirmar: 'aConfirmar', legado: 'legados',
  incompativel: 'incompativeis', sem_resultado: 'semResultado', falha: 'falhas', pendente: 'pendentes', outro: 'outros' };

const horaDe = (ms) => (Number.isFinite(ms) && ms > 0 ? ms : null);

/**
 * contagemCasa({ estoque, precosDaLista, ofertas, ciclo, agora }) -> contagens prontas para o payload.
 *  estoque        itens da lista de estoque (cada um com .estado)
 *  precosDaLista  itens da lista de preços (precos-estoque.painel(), com estadoCotacao/preco/kit)
 *  ofertas        { ofertas: [...] } de ofertas.ofertasParaCasa (itens = mesma_embalagem; alternativasConferir = conferir/mesma_base)
 *  ciclo          A.ultima do apps-casa ({ em, procurados, comPreco, ... }) ou null
 */
function contagemCasa({ estoque = [], precosDaLista = [], ofertas = null, ciclo = null, agora = Date.now() } = {}) {
  const lista = Array.isArray(estoque) ? estoque : [];
  const faltam = lista.filter(emFalta);
  const em = { total: faltam.length, acabou: 0, acabando: 0, pouco: 0, universo: 'itens da lista de estoque', universoTotal: lista.length };
  for (const i of faltam) em[i.estado]++;
  em.semContagem = faltam.filter(semContagem).length; // recorte de `total`: em falta sem contagem (não é zero)

  const itensPreco = Array.isArray(precosDaLista) ? precosDaLista : [];
  const precos = { total: itensPreco.length, denominador: itensPreco.length, universo: 'itens da lista de preços',
    confirmados: 0, anteriores: 0, kits: 0, aConfirmar: 0, legados: 0, incompativeis: 0, semResultado: 0, falhas: 0, pendentes: 0, outros: 0 };
  for (const i of itensPreco) precos[CHAVE_DO_BALDE[baldeDePreco(i)]]++;
  precos.soma = precos.confirmados + precos.anteriores + precos.kits + precos.aConfirmar + precos.legados + precos.incompativeis
    + precos.semResultado + precos.falhas + precos.pendentes + precos.outros;

  const anuncios = (ofertas && Array.isArray(ofertas.ofertas)) ? ofertas.ofertas : [];
  const temConfirmada = (nome) => anuncios.some((o) => (o.itens || []).includes(nome));
  const temCandidata = (nome) => anuncios.some((o) => (o.alternativasConferir || []).some((x) => x.nome === nome));
  const of = { totalOfertas: anuncios.length, itensEmFalta: faltam.length, comConfirmada: 0, comCandidata: 0, semOferta: 0, universo: 'itens em falta (estoque)' };
  for (const i of faltam) {
    if (temConfirmada(i.nome)) of.comConfirmada++;
    else if (temCandidata(i.nome)) of.comCandidata++;
    else of.semOferta++;
  }

  // O ciclo só é "cobertura atual" se tiver contagem estruturada, o mesmo universo da lista de hoje e não for anterior à última mudança.
  const c = ciclo && typeof ciclo === 'object' ? ciclo : null;
  const procurados = c && Number.isFinite(c.procurados) ? c.procurados : null;
  const cicloOut = c ? { em: horaDe(c.em), procurados, comPreco: procurados != null && Number.isFinite(c.comPreco) ? c.comPreco : null,
    atual: procurados != null && procurados === precos.total && precos.total > 0 && !(Number.isFinite(c.mudancaEm) && c.mudancaEm > c.em) } : null;

  return { emFalta: em, precos, ofertas: of, ciclo: cicloOut, calculadoEm: Number(agora) || Date.now() };
}

module.exports = { emFalta, semContagem, ESTADOS_EM_FALTA, baldeDePreco, contagemCasa };
