'use strict';
// ---------- Dinheiro em 3 telas (f08 etapa 4): Agora, O mês, Longo prazo ----------
// Estas funções só COMPÕEM as que já existem (visaoDinheiro, blocoSaldoAgora, blocoFaltaPagar, blocoContas, blocoCartoes, blocoGastos,
// blocoBanco, conferirMeses, abaExtrato, telaFinanciamentos, telaProjecao, fontesFinanceiras...): os números vêm do payload e a tela não
// recalcula nada. Cada tela é uma página, com o principal aberto no topo e o resto em blocos recolhidos (dobra) que abrem com um toque.
// Os hashes antigos (contas, cartoes, gastos, extrato, banco, projecao, financiamentos) abrem a tela nova com o bloco certo aberto.

// f11-1: as sub-abas do Dinheiro são Mês, Contas, Extrato e Longo prazo (SUBABAS). Por enquanto apontam para o conteúdo de antes:
// Mês = Agora + O mês; Contas e Extrato = O mês com o bloco certo aberto; Longo prazo igual. As etapas seguintes separam cada uma.
const TELAS_DINHEIRO = SUBABAS.dinheiro;
// Estado de cada fonte do vigia (vigia-fontes.js): "sem leitura" nunca aparece como "em dia".
const ESTADO_VIGIA = { atualizada: ['em dia', 'bom'], atrasada: ['atrasada', 'aviso'], sem_leitura: ['sem leitura válida', 'neutro'] };

/** Bloco recolhido do Dinheiro. O título do bloco substitui o h2 de abertura da função que ele guarda (escondido por CSS). */
function blocoDin(chave, titulo, ...conteudo) {
  const bloco = dobra('din-' + chave, titulo, ...conteudo);
  bloco.classList.add('din-bloco');
  return bloco;
}
/** O extrato só é pedido ao servidor quando o bloco abre (ou quando o hash antigo #dinheiro/extrato abriu o bloco). */
function blocoDinExtrato(titulo, ...conteudo) {
  const bloco = blocoDin('extrato', titulo, ...conteudo);
  bloco.addEventListener('toggle', () => {
    if (!bloco.isConnected) return;
    if (bloco.open) {
      abertos.add('din-extrato');
      carregarExtrato();
    } else abertos.delete('din-extrato');
  });
  return bloco;
}
/** A tela do extrato é a antiga (#dinheiro/extrato/<id>) ou o bloco do extrato dentro de "O mês". */
function naTelaDoExtrato() {
  const [aba, parte] = destinoAtual();
  return aba === 'dinheiro' && (parte === 'extrato' || (parte === 'mes' && abertos.has('din-extrato')));
}

/** Fontes do banco no vigia (payload vigiaFontes, só as de chave "banco-"): nome, estado em texto, última leitura boa, prazo e silêncio. */
function blocoFontesBanco(d) {
  const fontes = (Array.isArray(d.vigiaFontes) ? d.vigiaFontes : []).filter((f) => String(f && f.chave).startsWith('banco-'));
  if (!fontes.length) return null;
  return el('section', { class: 'cartao din-fontes-banco', 'aria-label': 'Fontes do banco' },
    el('h3', {}, 'Fontes do banco'),
    fontes.map(linhaFonteVigiada));
}

function linhaFonteVigiada(f) {
  const prazo = (ms) => { const dias = Number(ms) / 86400000; return Number.isFinite(dias) && dias > 0 ? 'prazo de ' + (dias < 1 ? 'menos de 1 dia' : dias.toLocaleString('pt-BR') + (dias === 1 ? ' dia' : ' dias')) : null; };
  const [rotulo, tom] = ESTADO_VIGIA[f.estado] || ESTADO_VIGIA.sem_leitura;
  return el('div', { class: 'fonte-financeira' }, el('div', {}, el('strong', {}, f.nome || f.chave),
    el('div', { class: 'suave' }, [f.validaEm ? 'Última leitura boa: ' + quandoLeitura(f.validaEm) : 'Sem leitura válida disponível', prazo(f.prazo)].filter(Boolean).join(' · ')),
    f.silenciadaAte ? el('div', { class: 'suave' }, 'Aviso silenciado até ' + quandoLeitura(f.silenciadaAte)) : null,
    f.motivo && f.estado !== 'atualizada' ? el('div', { class: 'suave' }, 'Último erro: ' + f.motivo) : null),
  etiqueta(rotulo, tom));
}

/** Agora: o que sobra, o que falta pagar e para onde ir, o que resolver, a próxima saída a classificar e as fontes do banco. */
function telaAgora(d) {
  const [principal, ...resto] = visaoDinheiro(d, [...blocoSaldoAgora(d), ...blocoFaltaPagar(d)]);
  const classificar = blocoClassificar(d);
  return [principal, classificar.length ? el('div', { class: 'din-classificar' }, classificar) : null, blocoFontesBanco(d), ...resto];
}

/** O mês: como o mês fecha (aberto, é o resumo) e, recolhidos, contas, cartões, gastos, banco e extrato do mês. */
function telaMes(d, { apelido }) {
  const c = d.dia && d.dia.contas;
  for (const [chave, apelidos] of [['contas', ['contas']], ['cartoes', ['cartoes']], ['gastos', ['gastos']], ['banco', ['banco']], ['extrato', ['extrato']]]) abrirBlocoPeloApelido('din-' + chave, apelidos, apelido);
  const vazioBloco = (t) => vazio(t || 'Nenhum dado disponível nesta seção.');
  const contas = blocoContas(d);
  if (c && c.anteriores && c.anteriores.length) contas.push(conferirMeses(c));
  const casa = d.dia && d.dia.contasCasa;
  if (casa && ((casa.faltando || []).length + (casa.recebidas || []).length)) contas.push(dobra('contas-faturas-casa', 'Faturas da casa (pedir e acompanhar)', faturasDaCasa(casa)));
  const cartoes = blocoCartoesDoMes(d);
  const aPagar = c && Array.isArray(c.aPagar) ? c.aPagar.length : 0;
  return [
    ...blocoComoMesFecha(d),
    blocoDin('contas', 'Contas do mês' + (aPagar ? ' (' + quantidade(aPagar, 'a pagar', 'a pagar') + ')' : ''), contas.length ? contas : vazioBloco()),
    blocoDin('cartoes', 'Cartões e compras parceladas', cartoes.length ? cartoes : vazioBloco('Nenhum cartão lido do banco agora.')),
    // o financiamento da casa não repete aqui: mora em Longo prazo
    blocoDin('gastos', 'Gastos', blocoGastosDoMes(d), blocoGastosPorCategoria(d), blocoOutrosGastos(d, false)),
    blocoDin('banco', 'Banco, mês a mês', d.banco && d.banco.conectado ? blocoBanco(d.banco) : vazioBloco('Banco não conectado agora.')),
    blocoDinExtrato('Extrato do mês', abaExtrato()),
    fontesFinanceiras(d),
  ];
}

/** Longo prazo: financiamentos e a projeção do mês que vem. Blocos recolhidos. */
function telaLongoPrazo(d, { apelido }) {
  abrirBlocoPeloApelido('din-financiamentos', ['financiamentos'], apelido);
  abrirBlocoPeloApelido('din-projecao', ['projecao'], apelido);
  return [
    blocoDin('financiamentos', 'Financiamentos', telaFinanciamentos(d)),
    blocoDin('projecao', 'Próximo mês (projeção)', telaProjecao(d.dia && d.dia.projecao)),
    fontesFinanceiras(d),
  ];
}

/** Cabeçalho, as 3 telas e o conteúdo da tela pedida. */
function telaDinheiro(d, parte, apelido) {
  const mes = d.resumo && d.resumo.mes ? maiuscula(nomeMes(d.resumo.mes)) + ' de ' + d.resumo.mes.slice(0, 4) : '';
  const nav = subsecoes('dinheiro', subAbaPublica('dinheiro', parte, '', apelido), TELAS_DINHEIRO);
  nav.classList.add('din-nav'); nav.setAttribute('aria-label', 'Telas do Dinheiro');
  // Mês (sem nome de bloco) = Agora no topo e O mês embaixo; Contas e Extrato abrem O mês no bloco deles.
  const tela = parte === 'mes' ? (subAbaPublica('dinheiro', parte, '', apelido) === 'mes' ? [telaAgora(d), telaMes(d, { apelido })] : telaMes(d, { apelido }))
    : parte === 'longo-prazo' ? telaLongoPrazo(d, { apelido }) : telaAgora(d);
  return [cabecalho('Dinheiro', mes), el('div', { class: 'dinheiro-painel din-tela' }, nav, tela)];
}
