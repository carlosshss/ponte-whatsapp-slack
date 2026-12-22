'use strict';
const telas = { busca: abaBusca, hoje: abaHoje, dinheiro: dinheiroComAtalhos, casa: abaCasa, aspirador: abaAspirador, arvore: abaArvore, robo: abaRobo };

// FIN11: o horário e o estado de cada fonte do banco vêm do backend (estado.banco.leituras.*); o navegador não inventa hora de fonte.
const ESTADO_LEITURA = { atual: ['atual', 'bom'], desatualizado: ['desatualizado', 'aviso'], erro: ['erro na leitura', 'aviso'], nunca_lido: ['nunca lido', 'neutro'] };
const estadoDaLeitura = (leitura) => (ESTADO_LEITURA[leitura?.estado] ? leitura.estado : 'nunca_lido');
function leiturasPorFonte(d) {
  const lv = d?.dia?.livre?.leituras || {}, lb = d?.banco?.leituras || {};
  return [['Saldo', lv.saldo || lb.saldo], ['Faturas', d?.dia?.contas?.cartoes?.leituras?.faturas || lv.faturas || lb.faturas], ['Extrato', lb.extrato || lv.extrato]]
    .map(([nome, leitura]) => ({ nome, leitura, estado: estadoDaLeitura(leitura) }));
}
function textoLeituraPorFonte(d) {
  return 'Leitura por fonte: ' + leiturasPorFonte(d).map(({ nome, leitura, estado }) =>
    nome + ' ' + ESTADO_LEITURA[estado][0] + (leitura?.validaEm ? ' (lido ' + quandoLeitura(leitura.validaEm) + ')' : '')).join(' · ');
}
function fonteFinanceira(nome, leitura) {
  const em = leitura?.validaEm, estado = estadoDaLeitura(leitura), erro = !!leitura?.motivo;
  return el('div', {class:'fonte-financeira'}, el('div',{},el('strong',{},nome),
    el('div',{class:'suave'},em ? 'Última leitura válida: ' + quandoLeitura(em) : 'Sem leitura válida disponível'),
    leitura?.tentativaEm && erro ? el('div',{class:'suave'},'Última tentativa: '+quandoLeitura(leitura.tentativaEm)) : null),
    etiqueta(estado === 'atual' && em ? idadeDaLeitura(em) : ESTADO_LEITURA[estado][0], ESTADO_LEITURA[estado][1]));
}
function fontesFinanceiras(d) {
  const v = d.dia?.livre, b = d.banco || {};
  const l = v?.leituras || {}, lb = b.leituras || {};
  const saldo = l.saldo || lb.saldo || (v?.em ? {validaEm:v.em} : null);
  return el('details',{class:'cartao fontes-financeiras',open:abertos.has('fontes-financeiras'),'data-dobra':'fontes-financeiras'},
    el('summary',{'data-foco':'dobra-fontes-financeiras'},'Origem e atualização dos dados'),
    el('p',{class:'suave'},'Os valores refletem a última leitura válida, não uma consulta em tempo real ao banco. Previsões não representam dinheiro recebido.'),
    fonteFinanceira('Saldos e reservas',saldo),fonteFinanceira('Extrato bancário',lb.extrato || l.extrato),
    fonteFinanceira('Cartões e faturas',d.dia?.contas?.cartoes?.leituras?.faturas || l.faturas || lb.faturas),
    !b.conectado ? el('p',{class:'aviso'},'Integração bancária indisponível. Os registros locais podem continuar visíveis.') : null);
}
// Blocos menores da Visão geral. Com o cartão do saldo na tela (comCartoes), saldo, reservas, contas e faturas já estão
// nele e em "O que falta pagar"; o resultado do mês já está em "Como o mês fecha" quando ele mostra a sobra. Não repete.
function indicadoresFinanceiros(d, comCartoes = false) {
  const v=d.dia?.livre, c=d.dia?.contas, x=v?.composicao, k=c?.cartoes;
  const exibir = n => numeroDisponivel(n) ? reais(n) : 'Não disponível';
  const exibirTotal = n => numeroDisponivel(n) ? reais(n) : 'Sem dado'; // total pronto do backend: ausência não é zero
  const blocos = [
    comCartoes ? null : resumoArea('dinheiro/banco','Saldo em conta',exibir(x?.saldo?.emConta ?? v?.conta),'Última leitura válida do banco'),
    comCartoes ? null : resumoArea('dinheiro/banco','Reservas guardadas',exibir(x?.saldo?.guardado ?? v?.guardado),'Não é saldo em conta; resgate pode estar restrito'),
    comCartoes ? null : resumoArea('dinheiro/contas','Contas em aberto do mês',exibirTotal(x?.compromisso?.contasEmAberto ?? v?.abertas),'Compromissos considerados na estimativa'),
    comCartoes ? null : resumoArea('dinheiro/cartoes','Faturas e parcelas a pagar',exibirTotal(v?.detalheCompromissos ? v.detalheCompromissos.totalFaturasParcelas : x?.compromisso?.faturas ?? v?.cartoes),'Faturas abertas, fechadas e parcelas'),
    resumoArea('dinheiro/contas','A receber',exibir(x?.previsao?.aReceber ?? totalConhecido(c?.aReceber)),'Previsto · não entra no disponível'),
    c && !c.podeCopiar ? null : resumoArea('dinheiro/projecao','Resultado previsto do mês',exibir(c?.saldo),'Estimativa · receitas e compromissos',numeroDisponivel(c?.saldo)&&c.saldo<0?'sai':''),
    k?.casa || c?.casa ? resumoArea('dinheiro/financiamentos','Saldo devedor da casa',exibir(k?.casa?.saldoDevedor ?? c?.casa?.saldoDevedor),'Contrato registrado') : null,
  ].filter(Boolean);
  // grade de 2: com número ímpar, o último ocupa a linha inteira (CSS), sem bloco órfão
  return blocos.length ? el('div',{class:'resumo-areas financeiro-indicadores'}, blocos) : null;
}
function telaFinanciamentos(d) {
  const c=d.dia?.contas;
  const lista = Array.isArray(c?.financiamentos) && c.financiamentos.length ? c.financiamentos
    : (c?.cartoes?.casa ? [c.cartoes.casa] : c?.casa ? [c.casa] : []);
  if (!lista.length) return vazio('Nenhum financiamento disponível na leitura atual. Não significa ausência de dívidas.');
  const valor = v => numeroDisponivel(v) ? reais(v) : 'Não disponível';
  const carta = (f) => {
    const progresso = numeroDisponivel(f.pagas) && numeroDisponivel(f.total) && f.total>0;
    const paga = f.paga != null ? f.paga : (f.estadoPagamento === 'pago' ? true : f.estadoPagamento === 'aberto' ? false : null);
    const contrato = f.contratoEm ? diaMes(f.contratoEm) + '/' + f.contratoEm.slice(0,4) : 'data não informada';
    const leitura = f.ultimaLeituraEm || f.atualizadoEm;
    const partes = [
      el('h3',{},f.nome || 'Financiamento'),
      el('div',{class:'suave'},'Saldo devedor registrado'), el('div',{class:'g livre'},valor(f.saldoDevedor)),
      el('p',{class:'suave'},'Contrato: ' + contrato + ' · leitura do contrato: ' + (leitura ? diaMes(new Date(leitura).toISOString().slice(0,10)) : 'sem data')),
      progresso?el('div',{class:'financiamento-progresso'},el('meter',{min:0,max:f.total,value:Math.min(f.pagas,f.total),'aria-label':'Parcelas pagas'}),el('p',{class:'suave'},f.pagas+' de '+f.total+' parcelas pagas' + (f.aVencer != null ? ' · faltam ' + f.aVencer : ''))):null,
      numeroDisponivel(f.valor)?el('div',{class:'linha'},'Prestação atual',el('strong',{},valor(f.valor))):null,
      paga!=null?etiqueta(paga?'Prestação do mês registrada como paga':'Prestação do mês em aberto',paga?'bom':'aviso'):etiqueta(f.estadoPagamento === 'desconhecido' || !leitura ? 'Estado do pagamento desconhecido' : 'Sem prestação este mês','neutro'),
      f.n&&!paga?botao('Registrar como paga',{acao:'pagar',id:f.n},{classe:'on',pergunta:'Registrar a prestação como paga? Isso não realiza pagamento bancário.'}):null,
      el('p',{class:'suave'},'O saldo devedor não é a soma das prestações futuras. Juros, amortização, CET e indexador só aparecem se o contrato informar.'),
      el('div',{class:'botoes'}, f.n ? atalho('dinheiro/contas/'+f.n,'Ver conta vinculada') : null, atalho('dinheiro/extrato','Ver extrato')),
    ];
    return el('div',{class:'cartao'},...partes.filter(Boolean));
  };
  return [...lista.map(carta), fontesFinanceiras(d)];
}
function visaoDinheiro(d, conteudo) {
  // o cartão do saldo vem dentro do bloco "Quanto posso gastar agora"
  const agora = conteudo.find((no) => no.matches('.cartao.dinheiro-agora') || no.querySelector('.cartao.dinheiro-agora'));
  const previsao = conteudo.find((no) => no.matches('.cartao.numeros, .cartao.resumo-mes'));
  if (previsao && !previsao.matches('.resumo-mes')) previsao.prepend(el('h3', { class: 'dinheiro-previsao' }, 'Previsão do mês'));
  const contas = d.dia?.contas?.aPagar?.length || 0, gastos = d.dia?.aExplicar?.length || 0;
  const pendencias = [
    ['contas', contas, quantidade(contas, 'conta a pagar', 'contas a pagar')],
    ['gastos', gastos, quantidade(gastos, 'gasto para classificar', 'gastos para classificar')],
  ].filter(([, n]) => n > 0);
  const acoes = pendencias.length ? el('div', { class: 'dinheiro-pendencias' }, el('h3', {}, 'Para resolver'),
    el('div', { class: 'lista atalhos' }, pendencias.map(([parte, , rotulo]) =>
      atalho('dinheiro/' + parte, [icone(parte === 'contas' ? 'R$' : '?'), el('span', {}, rotulo),
        el('span', { class: 'seta', 'aria-hidden': 'true' }, '›')], 'atalho')))) : null;
  if (agora) {
    // Celular: as colunas somem (display: contents) e a ordem de importância vem das classes ordem-N.
    const direita = conteudo.filter((no) => no !== agora), extras = indicadoresFinanceiros(d, true);
    const fecha = direita.find((no) => no.querySelector?.('.resumo-mes')) || direita[direita.length - 1];
    agora.classList.add('dinheiro-cresce', 'ordem-1');
    acoes?.classList.add('ordem-2');
    for (const no of direita) no.classList.add('ordem-3');
    fecha?.classList.add('dinheiro-cresce');
    extras?.classList.add('ordem-4');
    return [el('div', { class: 'dinheiro-visao' + (direita.length ? ' duas-colunas' : '') },
      el('div', { class: 'dinheiro-coluna' }, agora, acoes, extras),
      el('div', { class: 'dinheiro-coluna' }, direita)), fontesFinanceiras(d)];
  }
  return [
    conteudo.length ? el('div', { class: 'dinheiro-resumo' }, conteudo) : vazio('Ainda não há um resumo para este mês.'),
    acoes, indicadoresFinanceiros(d), fontesFinanceiras(d),
  ];
}

function dinheiroComAtalhos(d, parte, id, apelido) {
  if (parte === 'gastos' && id) return gastoSelecionado(id);
  if (parte === 'contas' && id) return contaSelecionada(d, id);
  if (parte === 'extrato' && id) return [cabecalho('Dinheiro', 'Tudo o que entrou e saiu'), el('div', { class: 'dinheiro-painel' }, subsecoes('dinheiro', 'extrato', TELAS_DINHEIRO), secao('extrato', 'Extrato consolidado', abaExtrato()))];
  return telaDinheiro(d, APELIDOS_DESTINO.dinheiro[parte] || parte, apelido || parte);
}

// ---------- Extrato consolidado (P1/M03) ----------
// Os valores chegam em centavos inteiros de /api/financeiro; a tela só divide por 100 para exibir.
let extratoPainel = { situacao: 'ocioso', dados: null, consulta: '' };
let requisicaoExtrato = null;
const FORA_DO_TOTAL = {
  'entre-contas': ['Entre suas contas', 'Pix ou TED entre as suas próprias contas: o dinheiro só mudou de lugar.'],
  aplicacao: ['Aplicações e resgates', 'Dinheiro guardado ou resgatado: não é gasto nem ganho.'],
  fatura: ['Pagamento de fatura', 'O gasto já foi contado na compra do cartão.'],
  duplicada: ['Registros repetidos', 'Gasto ou nota ligado a outro registro que já foi contado.'],
};
const FONTES_EXTRATO = [['', 'Todas as origens'], ['banco', 'Conta do banco'], ['cartao', 'Cartão'], ['gasto-banco', 'Gasto do banco'], ['nota', 'Nota fiscal'], ['manual', 'Anotado à mão']];
const ORDENS_EXTRATO = [['data-desc', 'Mais recentes'], ['data-asc', 'Mais antigos'], ['valor-desc', 'Maior valor'], ['valor-asc', 'Menor valor']];
const ESTADO_FONTE = { real: ['atualizado', 'bom'], desatualizado: ['desatualizado', 'atencao'], desconhecido: ['sem leitura', 'ruim'], estimado: ['estimado', 'info'] };
const emReais = (c) => reais(c / 100);
/** Lançamento aberto pela busca: vem no endereço (#dinheiro/extrato/<id>), então abre o mesmo também ao recarregar. */
const lancamentoAberto = () => { const [aba, parte, id] = destinoAtual(); return aba === 'dinheiro' && parte === 'extrato' ? id : ''; };
function inicioDoMes() { const h = new Date(); return h.getFullYear() + '-' + doisDigitos(h.getMonth() + 1) + '-01'; }
function consultaExtrato() {
  const p = new URLSearchParams(), v = (k) => String(rascunhos.get('extrato-' + k) ?? '').trim();
  for (const k of ['q', 'de', 'ate', 'fonte', 'indicador', 'ordem', 'id']) if (v(k)) p.set(k, v(k));
  const aberto = lancamentoAberto();
  if (aberto) { for (const k of [...p.keys()]) p.delete(k); p.set('id', aberto); }
  else if (!v('de') && !v('ate') && !v('tudo') && !v('id')) p.set('de', inicioDoMes());
  const pagina = Math.trunc(Number(v('pagina')));
  if (pagina > 1) p.set('pagina', String(pagina));
  p.set('por', '25');
  return p.toString();
}
function recarregarTelaExtrato() {
  if (D && csrf && naTelaDoExtrato()) desenhar();
}
function carregarExtrato(forcar = false) {
  const consulta = consultaExtrato();
  if (requisicaoExtrato && requisicaoExtrato.consulta === consulta) return requisicaoExtrato;
  if (!forcar && extratoPainel.consulta === consulta && extratoPainel.situacao === 'pronto' && Date.now() - extratoPainel.em < 60000) return Promise.resolve();
  const token = csrf;
  const r = api('/api/financeiro?' + consulta).then((dados) => {
    if (csrf === token && requisicaoExtrato === r) {
      extratoPainel = { situacao: 'pronto', dados, consulta, em: dados.carregando ? 0 : Date.now() };
      if (dados.carregando) setTimeout(() => { if (csrf === token && naTelaDoExtrato()) carregarExtrato(true); }, 4000);
    }
  }).catch((e) => {
    if (csrf !== token || requisicaoExtrato !== r) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else extratoPainel = { situacao: 'erro', dados: extratoPainel.dados, consulta, em: Date.now() };
  }).finally(() => {
    if (requisicaoExtrato === r) requisicaoExtrato = null;
    if (csrf === token) recarregarTelaExtrato();
  });
  r.consulta = consulta;
  requisicaoExtrato = r;
  return r;
}
function mudarExtrato(chaves, voltarPagina = true) {
  for (const [k, v] of Object.entries(chaves)) { if (v) rascunhos.set('extrato-' + k, v); else rascunhos.delete('extrato-' + k); }
  if (voltarPagina && !('pagina' in chaves)) rascunhos.delete('extrato-pagina');
  carregarExtrato(true);
  recarregarTelaExtrato();
}
function fonteDoExtrato(f) {
  const [rotulo, tom] = ESTADO_FONTE[f.estado] || ESTADO_FONTE.desconhecido;
  const detalhe = f.local ? (f.lancamentos ? quantidade(f.lancamentos, 'registro', 'registros') + ' guardados na Ponte' : 'nenhum registro guardado') : f.em ? 'lido ' + quandoLeitura(f.em) + ' (' + idadeDeMs(f.idadeMs) + ')' : 'ainda sem leitura';
  return el('div', { class: 'fonte-financeira' }, el('div', {}, el('strong', {}, f.nome), el('span', { class: 'suave' }, ' ' + detalhe)),
    etiqueta(rotulo, tom), f.motivo ? el('p', { class: 'suave' }, 'Última tentativa falhou: ' + f.motivo) : null,
    f.conectado === false ? el('p', { class: 'suave' }, 'Banco não conectado: o extrato usa só os gastos anotados.') : null);
}
function totalExtrato(rotulo, t, indicador, ativo, sinal) {
  const valor = t.centavos;
  return el('button', { type: 'button', class: 'resumo-area total-extrato' + (ativo ? ' ativo' : ''), 'aria-pressed': ativo ? 'true' : 'false', 'data-foco': 'extrato-total-' + indicador,
    onclick: () => mudarExtrato({ indicador: ativo ? '' : indicador }) },
  el('span', { class: 'suave' }, rotulo), el('strong', { class: sinal ? (valor > 0 ? 'entra' : valor < 0 ? 'sai' : '') : '' }, emReais(valor)),
  el('span', { class: 'suave' }, t.quantidade != null ? quantidade(t.quantidade, 'lançamento', 'lançamentos') + (ativo ? ' · mostrando só estes' : ' · ver lançamentos') : ''));
}
function linhaExtrato(x) {
  const valor = x.centavos === null ? el('span', { class: 'suave' }, 'Valor indisponível') : mov(x.centavos / 100);
  const marcas = [];
  if (x.procedencia === 'estimado') marcas.push(['Estimado', 'info']);
  if (x.procedencia === 'desconhecido') marcas.push(['Valor desconhecido', 'ruim']);
  if (x.fora) marcas.push(['Fora do total: ' + (FORA_DO_TOTAL[x.fora]?.[0] || (x.fora === 'sem-valor' ? 'sem valor' : x.fora)), 'neutro']);
  if (x.possivelDuplicata) marcas.push(['Possível repetição', 'atencao']);
  if (x.classe === 'estorno') marcas.push(['Estorno: dinheiro devolvido', 'bom']);
  if (nomeCortado(x.descricao)) marcas.push(['Nome cortado pelo banco', 'neutro']);
  if (x.parcela?.de > 1) marcas.push(['Parcela ' + (x.parcela.n || '?') + '/' + x.parcela.de, 'neutro']);
  const sub = [x.data ? diaMes(x.data) : '', contaOuCartao(x.conta || x.cartao), x.categoria ? rotuloGasto(x.categoria) : ''].filter(Boolean).join(' · ');
  const gastoId = /^g:([1-9]\d*)$/.exec(x.id)?.[1];
  return el('div', { class: 'item gasto-item' + (x.fora ? ' fora-do-total' : '') + (x.id && x.id === destaqueExtrato ? ' lancamento-aberto' : ''), 'data-lancamento': x.id || null },
    el('div', { class: 'linha' }, el('span', { class: 'nome' }, x.descricao ? nomeLimpo(x.descricao) : x.estab || 'Lançamento'), valor),
    el('div', { class: 'suave' }, sub), marcas.length ? el('div', { class: 'marcas' }, marcas.map(([t, tom]) => etiqueta(t, tom))) : null,
    gastoId ? el('div', { class: 'botoes' }, atalho('dinheiro/gastos/' + gastoId, 'Ver lançamento')) : null);
}
let destaqueExtrato = '';
/** Rola até o lançamento destacado quando o extrato do dia chegar. */
function rolarAteDestaque(tentativas = 12) {
  const alvo = document.querySelector('.lancamento-aberto');
  if (alvo) { alvo.scrollIntoView({ block: 'center' }); return; }
  if (tentativas > 0) setTimeout(() => rolarAteDestaque(tentativas - 1), 400);
}
/** Só o lançamento aberto pela busca, em destaque, com o texto inteiro do banco e o caminho para o dia ou para o extrato completo. */
function extratoAberto(id, j) {
  const x = (j.itens || []).find((i) => i.id === id);
  const limpar = () => { for (const k of ['q', 'de', 'ate', 'fonte', 'indicador', 'ordem', 'pagina', 'tudo', 'id']) rascunhos.delete('extrato-' + k); };
  const completo = el('button', { type: 'button', class: 'leve', onclick: () => { limpar(); destaqueExtrato = ''; location.hash = 'dinheiro/extrato'; } }, 'Ver o extrato completo');
  if (!x) return [el('p', { class: 'aviso', role: 'status' }, 'Não achei este lançamento na última leitura do banco (pode ser de antes do período lido).'), el('div', { class: 'botoes' }, completo, atalho('busca', 'Voltar à busca'))];
  destaqueExtrato = x.id;
  const doDia = el('button', { type: 'button', class: 'on', onclick: () => { limpar(); rascunhos.set('extrato-de', x.data); rascunhos.set('extrato-ate', x.data); destaqueExtrato = x.id; location.hash = 'dinheiro/extrato'; rolarAteDestaque(); } }, 'Ver no extrato do dia');
  const fora = x.fora ? FORA_DO_TOTAL[x.fora]?.[0] || x.fora : '';
  return [
    el('p', { class: 'suave', role: 'status' }, 'Lançamento aberto pela busca.'),
    el('div', { class: 'lista' }, linhaExtrato(x)),
    el('div', { class: 'cartao' },
      el('p', {}, 'Data: ' + String(x.data).split('-').reverse().join('/')),
      x.descricao ? el('p', { class: 'quebra' }, 'Como veio do banco: ' + x.descricao) : null,
      fora ? el('p', { class: 'suave' }, 'Fora do total: ' + fora + '.') : null),
    el('div', { class: 'botoes' }, doDia, completo, atalho('busca', 'Voltar à busca')),
  ];
}
function abaExtrato() {
  const e = extratoPainel, j = e.dados;
  if (!j || j.carregando) {
    return e.situacao === 'erro'
      ? el('div', { class: 'estado-vazio' }, el('p', {}, 'Não consegui carregar o extrato.'), el('button', { type: 'button', onclick: () => carregarExtrato(true) }, 'Tentar novamente'))
      : el('p', { class: 'estado-vazio', role: 'status' }, 'Carregando o extrato…');
  }
  const aberto = lancamentoAberto();
  if (aberto) return e.consulta === consultaExtrato() ? extratoAberto(aberto, j) : el('p', { class: 'estado-vazio', role: 'status' }, 'Abrindo o lançamento…');
  const r = j.resumo, ativo = j.filtros?.indicador || '';
  const q = campo('extrato-q', 'input', { type: 'search', placeholder: 'Buscar por descrição, conta ou categoria', autocomplete: 'off', 'aria-label': 'Buscar no extrato' });
  const de = campo('extrato-de', 'input', { type: 'date', 'aria-label': 'Desde' }), ate = campo('extrato-ate', 'input', { type: 'date', 'aria-label': 'Até' });
  const fonte = campoGastos('extrato-fonte', { 'aria-label': 'Origem' }, FONTES_EXTRATO), ordem = campoGastos('extrato-ordem', { 'aria-label': 'Ordenar por' }, ORDENS_EXTRATO);
  let espera = null;
  const aplicar = () => { clearTimeout(espera); espera = setTimeout(() => mudarExtrato({ id: '', q: q.value.trim(), de: de.value, ate: ate.value, fonte: fonte.value, ordem: ordem.value === 'data-desc' ? '' : ordem.value }), 350); };
  for (const c of [q, de, ate, fonte, ordem]) c.addEventListener('input', aplicar);
  const limpar = el('button', { type: 'button', class: 'leve', onclick: () => { for (const k of ['q', 'de', 'ate', 'fonte', 'indicador', 'ordem', 'pagina', 'tudo', 'id']) rascunhos.delete('extrato-' + k); carregarExtrato(true); recarregarTelaExtrato(); } }, 'Limpar filtros');
  const fora = Object.entries(r.fora || {}).filter(([, t]) => t.quantidade > 0);
  const pagina = el('div', { class: 'paginacao-lista' },
    el('button', { type: 'button', class: 'leve', disabled: j.pagina <= 1, 'aria-label': 'Página anterior', onclick: () => mudarExtrato({ pagina: String(j.pagina - 1) }, false) }, 'Anterior'),
    el('span', { class: 'suave', role: 'status' }, 'Página ' + j.pagina + ' de ' + j.paginas),
    el('button', { type: 'button', class: 'leve', disabled: j.pagina >= j.paginas, 'aria-label': 'Próxima página', onclick: () => mudarExtrato({ pagina: String(j.pagina + 1) }, false) }, 'Próxima'));
  const futuras = j.parcelasFuturas;
  return [
    el('div', { class: 'extrato-fontes' }, fonteDoExtrato({ ...j.fontes.extrato, nome: 'Extrato do banco e cartões' }), fonteDoExtrato({ ...j.fontes.gastos, nome: 'Gastos anotados', local: true })),
    rascunhos.get('extrato-id') ? el('p', { class: 'aviso', role: 'status' }, 'Mostrando só o lançamento aberto pela busca. ', el('button', { type: 'button', class: 'leve', onclick: () => mudarExtrato({ id: '' }) }, 'Ver o extrato completo')) : null,
    e.situacao === 'erro' ? el('p', { class: 'aviso', role: 'alert' }, 'A última atualização falhou; estes dados podem estar velhos.', ' ', el('button', { type: 'button', class: 'leve', onclick: () => carregarExtrato(true) }, 'Tentar novamente')) : null,
    r.parcial ? el('p', { class: 'aviso', role: 'status' }, 'Total parcial: ' + quantidade(r.semValor, 'lançamento sem valor informado ficou', 'lançamentos sem valor informado ficaram') + ' de fora da conta. Não presumi zero.') : null,
    el('p', { class: 'suave' }, rascunhos.get('extrato-de') || rascunhos.get('extrato-ate') ? 'Período escolhido nos filtros.' : rascunhos.get('extrato-tudo') ? 'Todo o período.' : 'Somente este mês. ', ' ',
      rascunhos.get('extrato-de') || rascunhos.get('extrato-ate') ? null : el('button', { type: 'button', class: 'leve', onclick: () => mudarExtrato({ tudo: rascunhos.get('extrato-tudo') ? '' : '1' }) }, rascunhos.get('extrato-tudo') ? 'Ver só este mês' : 'Ver todo o período')),
    el('div', { class: 'resumo-areas', 'aria-label': 'Totais do período' },
      totalExtrato('Receitas', r.receitas, 'receitas', ativo === 'receitas', true), totalExtrato('Despesas (já descontados estornos)', r.despesas, 'despesas', ativo === 'despesas', true),
      el('div', { class: 'resumo-area total-extrato' }, el('span', { class: 'suave' }, 'Resultado'), el('strong', { class: r.saldo.centavos > 0 ? 'entra' : r.saldo.centavos < 0 ? 'sai' : '' }, emReais(r.saldo.centavos)), el('span', { class: 'suave' }, r.parcial ? 'parcial' : 'receitas menos despesas'))),
    fora.length ? dobra('extrato-fora', 'Fora do total (' + quantidade(fora.reduce((a, [, t]) => a + t.quantidade, 0), 'lançamento', 'lançamentos') + ')', el('div', { class: 'lista' }, fora.map(([k, t]) =>
      el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, FORA_DO_TOTAL[k]?.[0] || k), el('span', {}, emReais(t.centavos))),
        el('div', { class: 'suave' }, FORA_DO_TOTAL[k]?.[1] || ''), el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'leve', onclick: () => mudarExtrato({ indicador: ativo === 'fora:' + k ? '' : 'fora:' + k }) }, ativo === 'fora:' + k ? 'Voltar a todos' : 'Ver lançamentos')))))) : null,
    j.avisos?.length ? el('p', { class: 'suave' },
      [quantidade(j.avisos.filter((a) => a.tipo === 'possivel-duplicata').length, 'par de lançamentos parecidos', 'pares de lançamentos parecidos') + ' em origens diferentes: possível repetição, não removi automaticamente; vale conferir os IDs.',
       j.avisos.some((a) => a.tipo === 'fatura-cobertura-parcial') ? 'Há pagamento de fatura sem compras lidas do mesmo cartão: mantido no total e sinalizado como cobertura parcial.' : '',
       j.avisos.some((a) => a.tipo === 'fatura-sem-compras') ? 'Pagamento de fatura sem compras do cartão foi mantido no total para não sumir.' : ''].filter(Boolean).join(' ')) : null,
    el('div', { class: 'ferramentas' }, q, el('label', {}, 'Desde', de), el('label', {}, 'Até', ate), el('label', {}, 'Origem', fonte), el('label', {}, 'Ordenar por', ordem), el('div', { class: 'resumo-filtro' }, el('span', { class: 'suave', role: 'status' }, quantidade(j.total, 'lançamento', 'lançamentos')), limpar)),
    j.itens.length ? el('div', { class: 'lista' }, j.itens.map(linhaExtrato)) : el('p', { class: 'estado-vazio' }, e.consulta ? 'Nenhum lançamento com estes filtros.' : 'Nenhum lançamento para mostrar.'),
    j.paginas > 1 ? pagina : null,
    futuras?.total ? dobra('extrato-parcelas', 'Parcelas futuras (estimativa' + (futuras.total > (futuras.itens?.length || 0) ? ' · mostrando ' + (futuras.itens?.length || 0) + ' de ' + futuras.total : '') + ')', el('p', { class: 'suave' }, 'Calculadas pelo número da parcela; o banco só confirma quando entra na fatura. Total estimado de todas: ' + emReais(futuras.centavos) + (futuras.truncado ? ' · lista truncada em ' + futuras.exibidas + ' itens' : '') + '.'),
      el('div', { class: 'lista' }, futuras.itens.map(linhaExtrato))) : null,
  ];
}

let gastoAberto = null;

function carregarGasto(id) {
  if (!id || gastoAberto?.id === id) return;
  const token = csrf, leitura = gastoAberto = { id, situacao: 'carregando' };
  api('/api/gastos/' + id).then((r) => {
    if (csrf === token && gastoAberto === leitura) gastoAberto = { id, gasto: r.gasto, situacao: 'pronto' };
  }).catch((e) => {
    if (csrf !== token || gastoAberto !== leitura) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else gastoAberto = { id, situacao: e.status === 404 ? 'ausente' : 'erro' };
  }).finally(() => {
    if (D && csrf === token && destinoAtual().slice(0, 3).join('/') === 'dinheiro/gastos/' + id) desenhar();
  });
}

function gastoSelecionado(id) {
  const leitura = gastoAberto?.id === id ? gastoAberto : null;
  let corpo;
  if (leitura?.gasto) {
    const g = leitura.gasto;
    corpo = [itemGasto(g, false),
      el('div', { class: 'cartao' },
        el('p', {}, 'Estabelecimento: ' + (g.desc || g.estab || 'Não informado')),
        el('p', {}, 'Data: ' + (g.dia ? diaMes(g.dia) : 'Não informada') + (g.cartao ? ' · Cartão/conta: ' + contaOuCartao(g.cartao) : '')),
        el('p', {}, 'Categoria: ' + rotuloGasto(g.cat)),
        el('p', {}, 'Valor: ' + (numeroDisponivel(g.valor) ? reais(g.valor) : 'indisponível')),
        el('p', {}, 'Origem: ' + (g.banco ? 'banco' : g.nota ? 'nota fiscal' : 'anotado à mão') + ' · Vínculo: ' + (g.vinculo ? 'ligado' : g.pluggyId || g.documento ? 'com identificador' : 'sem vínculo'))),
      el('div', { class: 'botoes' }, atalho('dinheiro/extrato', 'Ver no extrato'), g.notaId ? atalho('hoje/documentos/' + g.notaId, 'Abrir nota fiscal') : null)];
  }
  else if (leitura?.situacao === 'ausente') corpo = vazio('Este gasto saiu dos registros.');
  else if (leitura?.situacao === 'erro') corpo = el('div', {}, vazio('Não consegui carregar o gasto.'),
    el('button', { type: 'button', onclick: () => { gastoAberto = null; carregarGasto(id); desenhar(); } }, 'Tentar novamente'));
  else corpo = el('p', { class: 'suave', role: 'status' }, 'Carregando gasto…');
  const nome = leitura?.gasto?.desc || leitura?.gasto?.estab || ('Gasto ' + id);
  return [cabecalho(nome), el('div', { class: 'botoes' }, atalho('dinheiro/gastos', 'Voltar aos gastos'), atalho('busca', 'Voltar à busca')),
    secao('gastos', 'Lançamento', corpo)];
}

function editarConta(i) {
  const valor = campo('conta-valor-' + i.n, 'input', { type: 'number', min: '0.01', step: '0.01', 'aria-label': 'Valor' });
  const data = campo('conta-data-' + i.n, 'input', { type: 'date', 'aria-label': 'Vencimento' });
  if (!rascunhos.has('conta-valor-' + i.n)) valor.value = String(i.valor ?? '');
  if (!rascunhos.has('conta-data-' + i.n)) data.value = i.data || '';
  return el('div', { class: 'cartao' }, el('h3', {}, 'Corrigir'), el('div', { class: 'campos' }, el('label', {}, 'Valor (R$)', valor), el('label', {}, 'Vencimento', data)),
    el('div', { class: 'botoes' }, botao('Salvar', () => ({ acao: 'editarConta', id: i.n, valor: valor.value, data: data.value }), { classe: 'on', chave: 'conta-salvar-' + i.n }),
      botao('Apagar', { acao: 'apagarConta', id: i.n }, { classe: 'leve', chave: 'conta-apagar-' + i.n, pergunta: 'Apagar ' + i.nome + '? Só esta ocorrência, se ainda não estiver paga.' })));
}
function contaSelecionada(d, id) {
  const c = d.dia?.contas;
  const conjuntos = [[c?.aPagar, 'Em aberto', 'Paguei', 'pagar'], [c?.aReceber, 'A receber', 'Recebi', 'pagar'],
    [c?.feitas, 'Registrada', 'Desfazer baixa', 'naoPagar'], [(c?.anteriores || []).flatMap((a) => a.itens).filter((x) => !x.pago), 'Em aberto', 'Paguei', 'pagar'],
    [(c?.anteriores || []).flatMap((a) => a.itens).filter((x) => x.pago), 'Paga', 'Desfazer baixa', 'naoPagar'], [c?.proximo?.contas, 'Próximo mês'], [d.dia?.projecao?.contas, 'Prevista']];
  const corpo = [];
  for (const [itens, situacao, rotulo, acao] of conjuntos) {
    const i = itens?.find((l) => String(l.n) === id);
    if (!i) continue;
    const r=i.recorrencia, integrada=r?.protegida, entrada=situacao==='A receber'||i.tipo==='entrada';
    const origem=({energia:'Celesc',agua:'Casan',internet:'Unifique',lixo:'Coleta de lixo',financiamento_bancario:'Contrato bancário',fatura_integrada:'Fatura integrada'})[r?.integracao];
    const nomeConta = i.nome;
    corpo.push(el('article', { class: 'cartao' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, i.nome), etiqueta(i.doBanco ? 'Conciliada no banco' : i.pagaEm ? (i.tipo === 'entrada' ? 'Recebida' : 'Paga') : situacao, 'neutro')),
      el('div',{class:'g livre'},numeroDisponivel(i.valor)?reais(i.valor):'Valor indisponível'),
      el('p',{class:'suave'},'Vencimento: '+String(i.vencUsual || i.data).split('-').reverse().join('/')+(i.vencUsual ? ' (dia usual desta conta)' : '')),
      i.pagaEm ? el('p',{},(i.tipo === 'entrada' ? 'Recebida em ' : 'Paga em ')+String(i.pagaEm).split('-').reverse().join('/')+(i.doBanco ? ', conforme o lançamento do banco.' : '.')) : null,
      i.valorBanco != null ? el('p',{},'Saiu do banco: ',mov(-i.valorBanco),i.previsto ? el('span',{class:'suave'},' (esperado '+reais(i.previsto)+')') : null) : null,
      i.extratoId ? atalho('dinheiro/extrato/'+i.extratoId,'Ver no extrato') : null,
      el('p',{class:'suave'},'Origem da obrigação: '+(origem?'Integração · '+origem:r?'Cadastro manual / importado':'Não identificada')),
      el('p',{class:'suave'},'Origem do valor: '+(ORIGEM_CONTA[i.origem]||'Não identificada')),
      el('p',{},'Recorrência: '+rotuloRecorrencia(r)+(r?.modo==='parcelada'?' · '+r.parcelaNumero+' de '+r.parcelaTotal:'')),
      acao ? (i.doBanco && acao === 'naoPagar' ? el('p', { class: 'aviso' }, 'Pagamento confirmado pelo banco: a baixa não é desfeita manualmente; a transação original fica preservada.') : botao(rotulo, { acao, id: i.n }, { classe: 'on' })) : null));
    if ((!integrada || String(i.data).slice(0, 7) < d.resumo.mes) && !i.doBanco && situacao !== 'Prevista' && situacao !== 'Próximo mês') corpo.push(editarConta(i));
    if (!entrada && r) {
      if (integrada) corpo.push(el('div',{class:'cartao'},el('h3',{},'Conta integrada'),el('p',{class:'suave'},'A recorrência é automática. O valor pode ser estimado até a fatura chegar. Não pode ser excluída nem desativada manualmente.')));
      else {
        const numero=el('input',{type:'number',min:1,max:600,value:r.parcelaNumero||1,'aria-label':'Parcela atual'});
        const total=el('input',{type:'number',min:1,max:600,value:r.parcelaTotal||1,'aria-label':'Total de parcelas'});
        const conf=(modo)=>({acao:'recorrenciaConta',id:i.n,modo});
        corpo.push(el('div',{class:'cartao'},el('h3',{},'Configurar recorrência'),
          el('p',{class:'suave'},'Escolha como esta obrigação deve aparecer nos próximos meses. Encerrar não apaga pagamentos anteriores nem a conta selecionada.'),
          el('div',{class:'botoes'},
            botao('Recorrente mensal',conf('mensal'),{classe:r.modo==='mensal'?'on':'',pergunta:'Repetir todo mês até você encerrar?'}),
            botao('Somente uma vez',conf('avulsa'),{classe:r.modo==='avulsa'?'on':'',pergunta:'Desativar a recorrência e retirar previsões futuras não pagas?'})),
          el('div',{class:'campos'},el('label',{},'Parcela atual',numero),el('label',{},'Total de parcelas',total)),
          botao('Salvar parcelamento',()=>({ ...conf('parcelada'),numero:Number(numero.value),total:Number(total.value)}),{chave:'parcelamento-'+i.n,pergunta:'Configurar número de parcelas e encerrar automaticamente na última?'}),
          botao('Encerrar recorrência',conf('encerrada'),{pergunta:'Encerrar esta obrigação e retirar previsões futuras não pagas? O histórico e a conta selecionada serão preservados.'}),
          !i.pago && situacao!=='Registrada' ? botao('Excluir só este lançamento',{acao:'apagarConta',id:i.n},{depois:'dinheiro/contas',pergunta:'Excluir somente esta ocorrência? Para não voltar nos próximos meses, encerre primeiro a recorrência.'}) : null));
      }
    }
    break;
  }
  const achado = conjuntos.map(([itens]) => itens?.find((l) => String(l.n) === id)).find(Boolean);
  return [cabecalho(achado?.nome || ('Conta ' + id)), el('div', { class: 'botoes' }, atalho('dinheiro/contas', 'Voltar às contas'), atalho('busca', 'Voltar à busca')),
    secao('contas', 'Registro', corpo.length ? corpo : vazio('A conta está fora do período exibido ou saiu dos registros.'))];
}

const buscaVazia = () => ({ q: '', dominio: '', ordem: '', situacao: 'inicial', resultados: [], total: 0, grupos: [], pagina: 1, paginas: 1 });
let buscaPainel = buscaVazia();
function abrirResultadoBusca(r, ev) {
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || !r.filtro) return;
  const filtros = { 'casa/estoque': 'estoque', 'casa/precos': 'precos', 'hoje/tarefas': 'tarefas', 'hoje/documentos': 'documentos', 'robo/notificacoes': 'historico-avisos' };
  if (r.destino === 'dinheiro/extrato' || r.destino.startsWith('dinheiro/extrato/')) {
    for (const k of ['de', 'ate', 'fonte', 'indicador', 'ordem', 'pagina', 'tudo', 'id', 'q']) rascunhos.delete('extrato-' + k);
    // com o id, o extrato abre só nesse lançamento, sem depender do texto nem do mês
    if (r.lancamento && r.destino !== 'dinheiro/extrato') { destaqueExtrato = ''; return; } // o id já vai no endereço
    if (r.lancamento) { rascunhos.set('extrato-id', r.lancamento); return; }
    rascunhos.set('extrato-q', r.filtro.split('|')[0].trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.em || '')) { rascunhos.set('extrato-de', r.em); rascunhos.set('extrato-ate', r.em); }
    return;
  }
  if (r.destino === 'dinheiro/gastos') {
    for (const k of ['cat','tipo','de','ate','cartao','pagina']) rascunhos.delete('gastos-'+k);
    rascunhos.set('gastos-mes', MES_TODOS); // busca global: procura em todos os meses
    rascunhos.set('gastos-texto', r.filtro);
    return;
  }
  const prefixo = filtros[r.destino];
  if (!prefixo) return;
  rascunhos.set(prefixo + '-busca', r.filtro);
  rascunhos.delete(prefixo + '-filtro');
  rascunhos.delete(prefixo + '-pagina');
}

let esperaBusca = 0;
/** Texto do WhatsApp para ler na tela: sem asteriscos, sublinhados nem riscados. */
const textoDoWhatsApp = (t) => String(t || '').replace(/[*_~`]+/g, '').replace(/\s+/g, ' ').trim();
/** Palavras buscadas em destaque dentro do texto. */
function destacarBusca(texto, q) {
  const t = String(texto ?? ''), termos = String(q || '').trim().split(/\s+/).filter((x) => x.length >= 2);
  if (!termos.length) return t;
  const norm = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const base = norm(t), partes = [];
  const achados = [];
  for (const termo of termos.map(norm).filter(Boolean)) { let k = base.indexOf(termo); while (k >= 0) { achados.push([k, k + termo.length]); k = base.indexOf(termo, k + termo.length); } }
  achados.sort((a, b) => a[0] - b[0]);
  let fim = 0;
  for (const [a, b] of achados) { if (a < fim) continue; if (a > fim) partes.push(t.slice(fim, a)); partes.push(el('mark', { class: 'hl' }, t.slice(a, b))); fim = b; }
  if (fim < t.length) partes.push(t.slice(fim));
  return partes.length ? partes : t;
}
/** Resultados agrupados por área (só as que têm resultado), notificações por último e juntas por assunto. Devolve nós prontos para a tela ou para o painel da busca. */
function resultadosBusca(b = buscaPainel) {
  if (b.situacao === 'inicial') return [estadoVazio('Procure por nome ou assunto: contas, extrato, produtos, agenda, documentos e avisos.')];
  if (b.situacao === 'erro') return [el('p', { class: 'erro', role: 'status' }, 'Não consegui consultar os registros.'),
    el('button', { type: 'button', onclick: () => pesquisarPainel(b.q, { pagina: b.pagina }) }, 'Tentar novamente')];
  if (b.situacao === 'carregando' && !b.resultados.length) return [estadoCarregando({ linhas: 3 })];
  if (!b.resultados.length) return [estadoVazio('Nada encontrado para "' + b.q + '". Tente outra palavra.')];
  const nomes = new Map((b.grupos || []).map((g) => [g.chave, g.nome]));
  const porGrupo = new Map();
  for (const r of b.resultados) { const g = r.grupo || ''; if (!porGrupo.has(g)) porGrupo.set(g, []); porGrupo.get(g).push(r); }
  const ordem = [...porGrupo.keys()].sort((x, y) => (x === 'avisos') - (y === 'avisos'));
  const linha = (r, titulo, detalhe) => el('a', { class: 'busca-res', href: '#' + r.destino, onclick: (ev) => abrirResultadoBusca(r, ev) },
    el('span', { class: 'busca-res-texto' }, el('span', { class: 'busca-res-titulo nome' }, destacarBusca(titulo, b.q)), el('span', { class: 'busca-res-detalhe suave' }, destacarBusca(detalhe, b.q))),
    el('span', { class: 'busca-res-seta', 'aria-hidden': 'true' }, '›'));
  const blocos = ordem.map((g) => {
    const itens = porGrupo.get(g);
    let linhas;
    if (g === 'avisos') {
      const assuntos = new Map();
      for (const r of itens) { const k = r.titulo; if (!assuntos.has(k)) assuntos.set(k, []); assuntos.get(k).push(r); }
      linhas = [...assuntos.entries()].map(([assunto, rs]) => {
        const ultimo = rs.map((r) => r.em).filter(Boolean).sort().pop(), dia = ultimo ? diaCurto(ultimo) : '';
        const nome = assunto.replace(/\s*\(.*$/, '');
        const titulo = rs.length === 1 ? 'Aviso do ' + nome : rs.length + ' avisos do ' + nome + ' falam de ' + b.q;
        return linha(rs[0], titulo, [textoDoWhatsApp(rs[0].detalhe).slice(0, 110), dia ? 'o último ' + (dia === 'hoje' || dia === 'ontem' ? dia : 'em ' + dia) : ''].filter(Boolean).join(' · '));
      });
    } else linhas = itens.map((r) => linha(r, acentuar(r.titulo), [r.tipo, r.detalhe].filter(Boolean).join(' · ')));
    return el('section', { class: 'busca-grupo' }, el('h3', { class: 'busca-grupo-t' }, (g === 'avisos' ? 'Avisos' : nomes.get(g) || 'Outros') + ' · ' + (itens.length)), linhas);
  });
  const navegacao = b.paginas > 1 && b.situacao === 'pronta' ? el('div', { class: 'paginacao-lista' },
    el('button', { type: 'button', disabled: b.pagina <= 1, 'data-foco': 'busca-anterior', onclick: () => pesquisarPainel(b.q, { pagina: b.pagina - 1 }) }, 'Anterior'),
    el('span', { class: 'suave' }, 'Página ' + b.pagina + ' de ' + b.paginas),
    el('button', { type: 'button', disabled: b.pagina >= b.paginas, 'data-foco': 'busca-proxima', onclick: () => pesquisarPainel(b.q, { pagina: b.pagina + 1 }) }, 'Próxima')) : null;
  return [el('p', { class: 'suave busca-contagem', role: 'status' }, quantidade(b.total, 'resultado', 'resultados') + ', enquanto você digita'), ...blocos, navegacao];
}
/** Troca só a lista de resultados (o campo de busca não é refeito, então o cursor fica onde está). */
function pintarBusca() {
  const lugares = document.querySelectorAll('[data-busca-resultados]');
  if (!lugares.length) { if (destinoAtual()[0] === 'busca') desenhar(); return; }
  for (const l of lugares) l.replaceChildren(...resultadosBusca().filter(Boolean));
}
async function pesquisarPainel(q, { dominio = buscaPainel.dominio, ordem = buscaPainel.ordem, pagina = 1, silencioso = false } = {}) {
  q = String(q || '').trim().slice(0, 80);
  if (q.length < 2) {
    if (silencioso) { buscaPainel = { ...buscaVazia(), q }; pintarBusca(); } else avisar('Digite pelo menos dois caracteres.', true);
    return;
  }
  const token = csrf;
  const mesmaBusca = q === buscaPainel.q && dominio === buscaPainel.dominio;
  const consulta = buscaPainel = { ...buscaPainel, q, dominio, ordem, pagina, situacao: 'carregando', resultados: silencioso && mesmaBusca ? buscaPainel.resultados : [] };
  pintarBusca();
  try {
    const p = new URLSearchParams({ q, dominio, ordem, pagina });
    const r = await api('/api/busca?' + p);
    if (csrf !== token || buscaPainel !== consulta) return;
    buscaPainel = { ...consulta, ...r, situacao: 'pronta' };
  } catch (e) {
    if (csrf !== token || buscaPainel !== consulta) return;
    if (e.status === 401) { abrirLogin('Sua sessão expirou. Entre para continuar.'); return; }
    buscaPainel = { ...consulta, situacao: 'erro' };
  }
  pintarBusca();
}
/** Busca enquanto digita: espera 300 ms sem tecla antes de consultar. */
function buscarEnquantoDigita(valor, espera = 300) {
  clearTimeout(esperaBusca);
  esperaBusca = setTimeout(() => pesquisarPainel(valor, { silencioso: true }), espera);
}

function painelBusca() {
  const q = campo('busca-global', 'input', { type: 'search', maxlength: 80, autocomplete: 'off', autofocus: true,
    placeholder: 'Buscar em tudo (contas, produtos, agenda…)', 'aria-label': 'Buscar em toda a plataforma' });
  q.value = rascunhos.get('busca-global') ?? buscaPainel.q;
  q.addEventListener('input', () => buscarEnquantoDigita(q.value));
  const limpar = () => {
    clearTimeout(esperaBusca);
    limparCampos(q);
    buscaPainel = buscaVazia();
    pintarBusca();
    q.focus();
  };
  const enviar = (ev) => {
    ev.preventDefault();
    clearTimeout(esperaBusca);
    const primeiro = painel.querySelector('.busca-res');
    if (primeiro && buscaPainel.situacao === 'pronta' && q.value.trim() === buscaPainel.q) primeiro.click();
    else pesquisarPainel(q.value);
  };
  const painel = el('section', { class: 'busca-tela', id: 'busca' },
    el('form', { class: 'busca-form', role: 'search', onsubmit: enviar }, q,
      el('button', { class: 'leve', type: 'button', 'aria-label': 'Limpar a busca', onclick: limpar }, '×'),
      el('button', { class: 'leve', type: 'button', onclick: () => {
        const janela = painel.closest('dialog');
        if (janela) janela.close();
        else location.hash = '#hoje';
      } }, 'Cancelar')),
    el('div', { class: 'busca-resultados', 'data-busca-resultados': true }, ...resultadosBusca().filter(Boolean)));
  return painel;
}
// A rota antiga continua disponível para links diretos.
function abaBusca() { return [cabecalho('Busca'), painelBusca()]; }

function abrirPainelBusca(ev) {
  if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey ||
      !ev.target.closest?.('a.busca-painel') || destinoAtual()[0] === 'busca') return;
  const janela = el('dialog', { class: 'busca-janela', 'aria-label': 'Buscar em tudo' });
  if (!janela.showModal) return;
  ev.preventDefault();
  janela.append(painelBusca());
  janela.addEventListener('click', (e) => {
    if (e.target === janela || e.target.closest('.busca-res')) {
      janela.close();
      if (e.target.closest('.busca-res')?.hash === location.hash) desenhar({ navegar: true });
    }
  });
  janela.addEventListener('close', () => { clearTimeout(esperaBusca); janela.remove(); });
  raiz.append(janela);
  janela.showModal();
  const campoBusca = janela.querySelector('input');
  if (campoBusca.value.trim() !== buscaPainel.q) buscarEnquantoDigita(campoBusca.value);
}
document.addEventListener('click', abrirPainelBusca);

const ROTULO_TAREFA = { atrasado:'Prazo vencido', retomavel:'Arquivo disponível para retomar', expirado:'Recuperação vencida', agendado:'Agendado', pendente:'Pendente', fila:'Na fila', rodando:'Processando', andamento:'Em andamento', pausada:'Pausada', fazendo:'Em desenvolvimento', debate:'Aguardando decisão', pronta:'Pronta', encerrado:'Processamento encerrado', parcial:'Resultado parcial', nao_executado:'Não executado', aguardando_autorizacao:'Aguardou autorização', interrompido:'Interrompido', falhou:'Falhou', cancelado:'Cancelado', cancelada:'Cancelada', aplicada:'Aplicada', descartada:'Descartada' };
let agendaPainel = { itens: null, erro: false };
let requisicaoAgenda = null;

function carregarAgenda() {
  if (requisicaoAgenda) return requisicaoAgenda;
  const token = csrf;
  const requisicao = api('/api/agenda').then((r) => {
    if (csrf === token) agendaPainel = { itens: r.itens, silencio: r.silencio, erro: false };
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else agendaPainel = { ...agendaPainel, erro: true };
  }).finally(() => {
    if (requisicaoAgenda === requisicao) requisicaoAgenda = null;
    if (D && csrf === token && destinoAtual().slice(0, 2).join('/') === 'hoje/agenda') {
      desenhar({ navegar: !!destinoAtual()[2] && !document.activeElement?.closest('#conteudo') });
    }
  });
  requisicaoAgenda = requisicao;
  return requisicao;
}

const REPETICOES = { '': 'Uma vez', diario: 'Todo dia', semanal: 'Toda semana', mensal: 'Todo mês', anual: 'Todo ano' };
let calendarioAgenda = { modo: 'lista', data: null };

const chaveDiaAgenda = (d) => [d.getFullYear(), doisDigitos(d.getMonth() + 1), doisDigitos(d.getDate())].join('-');

function diasFuturosAgenda(item, inicio, fim) {
  const primeiro = new Date(item.dia + 'T12:00:00');
  if (!Number.isFinite(primeiro.getTime()) || item.tipo !== 'lembrete' || !item.repete) return [];
  const dias = item.repete === 'diario' ? 1 : item.repete === 'semanal' ? 7 : 0;
  const meses = item.repete === 'mensal' ? 1 : item.repete === 'anual' ? 12 : 0;
  if (!dias && !meses) return [];
  const entre = dias ? (inicio - primeiro) / 86400000 / dias :
    ((inicio.getFullYear() - primeiro.getFullYear()) * 12 + inicio.getMonth() - primeiro.getMonth()) / meses;
  let salto = Math.max(1, Math.floor(entre) - 1);
  const futuros = [];
  for (;;) {
    const data = new Date(primeiro);
    if (dias) data.setDate(data.getDate() + salto * dias);
    else {
      data.setDate(1);
      data.setMonth(data.getMonth() + salto * meses);
      data.setDate(Math.min(item.diaRecorrente || primeiro.getDate(), new Date(data.getFullYear(), data.getMonth() + 1, 0).getDate()));
    }
    if (data >= fim) break;
    if (data >= inicio) futuros.push({ ...item, dia: chaveDiaAgenda(data), previsao: true });
    salto++;
  }
  return futuros;
}

function visaoCalendario(itens, exibir) {
  const { modo, data } = calendarioAgenda;
  const inicio = new Date(data || Date.now());
  inicio.setHours(12, 0, 0, 0);
  if (modo === 'mes') inicio.setDate(1);
  else inicio.setDate(inicio.getDate() - (inicio.getDay() + 6) % 7);
  const fim = new Date(inicio);
  if (modo === 'mes') fim.setMonth(fim.getMonth() + 1);
  else fim.setDate(fim.getDate() + 7);
  const mudar = (passo) => {
    const proxima = new Date(inicio);
    if (modo === 'mes') proxima.setMonth(proxima.getMonth() + passo);
    else proxima.setDate(proxima.getDate() + passo * 7);
    calendarioAgenda.data = proxima.getTime();
    desenhar();
  };
  const porDia = new Map();
  const noPeriodo = itens.flatMap((i) => [i, ...diasFuturosAgenda(i, inicio, fim)]);
  noPeriodo.sort((a, b) => a.dia.localeCompare(b.dia) || a.hora.localeCompare(b.hora));
  for (const i of noPeriodo) {
    if (i.dia < chaveDiaAgenda(inicio) || i.dia >= chaveDiaAgenda(fim)) continue;
    if (!porDia.has(i.dia)) porDia.set(i.dia, []);
    porDia.get(i.dia).push(i);
  }
  const ultimo = new Date(fim);
  ultimo.setDate(ultimo.getDate() - 1);
  const rotulo = modo === 'mes' ? inicio.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) :
    inicio.toLocaleDateString('pt-BR') + ' a ' + ultimo.toLocaleDateString('pt-BR');
  return [el('nav', { class: 'botoes', 'aria-label': 'Período da agenda' },
    el('button', { type: 'button', onclick: () => mudar(-1) }, 'Anterior'),
    el('strong', { role: 'status' }, maiuscula(rotulo)),
    el('button', { type: 'button', onclick: () => mudar(1) }, 'Próximo'),
    el('button', { type: 'button', onclick: () => { calendarioAgenda.data = null; desenhar(); } }, 'Hoje')),
  porDia.size ? [...porDia].map(([dia, registros]) => el('section', {},
    el('h3', {}, maiuscula(new Date(dia + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))),
    lista(registros.map(exibir)))) : vazio('Nenhum compromisso no período.')];
}

function camposLembrete(item) {
  const chave = 'agenda-' + (item?.id || 'novo');
  const hoje = new Date();
  const diaInicial = `${hoje.getFullYear()}-${doisDigitos(hoje.getMonth() + 1)}-${doisDigitos(hoje.getDate())}`;
  const texto = !item && campo(chave + '-texto', 'input', { type: 'text', maxlength: 180, placeholder: 'Pagar a conta de luz' });
  const dia = campo(chave + '-dia', 'input', { type: 'date', required: true });
  const hora = campo(chave + '-hora', 'input', { type: 'time' });
  const repete = campo(chave + '-repete', 'select');
  repete.append(...Object.entries(REPETICOES).map(([value, rotulo]) => el('option', { value }, rotulo)));
  repete.value = rascunhos.get(repete.dataset.foco) ?? item?.repete ?? '';
  if (!rascunhos.has(dia.dataset.foco)) dia.value = item?.dia || diaInicial;
  if (!rascunhos.has(hora.dataset.foco)) hora.value = item?.hora || '';
  const enviar = () => {
    if (!dia.reportValidity() || !hora.reportValidity()) return null;
    if (!item && !texto.value.trim()) { texto.focus(); avisar('Escreva o texto do lembrete.', true); return null; }
    return item ? { acao: 'agendaMudar', id: item.id, revisao: item.revisao, dia: dia.value, hora: hora.value, repete: repete.value } :
      { acao: 'agendaCriar', texto: texto.value, dia: dia.value, hora: hora.value, repete: repete.value };
  };
  return [
    texto ? el('label', {}, 'Lembrar de', texto) : null,
    el('div', { class: 'campos' }, el('label', {}, 'Dia', dia), el('label', {}, 'Horário (opcional)', hora), el('label', {}, 'Repetição', repete)),
    botao(item ? 'Salvar lembrete' : 'Criar lembrete', enviar, {
      classe: 'on', chave: chave + '-salvar', rota: '/api/agenda',
      aoDar: () => limparCampos(...[texto, dia, hora, repete].filter(Boolean)),
    }),
  ];
}

function configurarSilencio(horario, erro) {
  if (!horario) return null;
  const inicio = campo('agenda-silencio-inicio', 'input', { type: 'time', required: true });
  const fim = campo('agenda-silencio-fim', 'input', { type: 'time', required: true });
  if (!rascunhos.has(inicio.dataset.foco)) inicio.value = horario.de || '22:00';
  if (!rascunhos.has(fim.dataset.foco)) fim.value = horario.ate || '07:00';
  const base = { acao: 'agendaSilencio', revisao: horario.revisao };
  return dobra('agenda-silencio', 'Horário de silêncio',
    el('p', { class: 'suave' }, horario.ligado ?
      'Programado das ' + horario.de + ' às ' + horario.ate + '.' + (horario.ativo ? ' O silêncio está ativo agora.' : '') :
      'Desligado. Programe os horários na hora local da Ponte.'),
    el('div', { class: 'campos' }, el('label', {}, 'Início', inicio), el('label', {}, 'Fim', fim)),
    el('div', { class: 'botoes' },
      botao('Salvar horário', () => inicio.reportValidity() && fim.reportValidity() ?
        { ...base, ligado: true, de: inicio.value, ate: fim.value } : null, {
        classe: 'on', rota: '/api/agenda', chave: 'agenda-silencio-salvar', extra: { disabled: erro },
        aoDar: () => limparCampos(inicio, fim),
      }),
      horario.ligado ? botao('Desligar horário de silêncio', { ...base, ligado: false }, { rota: '/api/agenda', extra: { disabled: erro },
        aoDar: () => limparCampos(inicio, fim) }) : null));
}

function abaAgenda(id) {
  const { itens, erro } = agendaPainel;
  const rotulos = { lembrete: 'Lembrete', agendada: 'Mensagem agendada', aniversario: 'Aniversário', prazo: 'Prazo', manutencao: 'Manutenção' };
  const cab = [cabecalho('Agenda', 'Compromissos e lembretes registrados na ponte.'),
    el('div', { class: 'botoes' }, atalho('hoje', 'Voltar para Hoje'), id ? atalho('hoje/agenda', 'Ver todos') : null)];
  const retry = el('button', { type: 'button', onclick: () => carregarAgenda() }, 'Tentar novamente');
  if (!itens) return [...cab, erro ? el('div', { class: 'cartao' }, vazio('Não consegui carregar a agenda.'), retry) :
    el('p', { class: 'suave', role: 'status' }, 'Carregando agenda…')];
  const exibir = (i) => {
    const data = i.dia ? i.dia.split('-').reverse().join('/') : 'Data indisponível';
    const hora = i.tipo === 'lembrete' || i.tipo === 'agendada' ? i.hora || 'Sem horário' : '';
    const metadados = [data, hora, i.local, i.repete ? REPETICOES[i.repete] || 'Repete ' + i.repete : '', i.google ? 'Possui evento no Google Agenda' : ''].filter(Boolean);
    const acao = { id: i.id, revisao: i.revisao };
    const estadosDeEnvio = { 'envio iniciado': 'Resultado do envio desconhecido', 'destinatário alterado': 'Destinatário alterado',
      'destinatário não confirmado': 'Destinatário precisa de confirmação', enviando: 'Envio em andamento' };
    return el('article', { class: 'item agenda-registro', id: i.previsao ? null : 'agenda-registro-' + i.id, tabindex: '-1' },
      el('div', { class: 'linha' }, el('strong', { class: 'nome' }, i.texto), etiqueta(rotulos[i.tipo] || 'Compromisso', 'neutro')),
      el('p', { class: 'suave' }, metadados.join(' · ')),
      i.situacao ? etiqueta(estadosDeEnvio[i.situacao] || i.situacao, 'aviso') : null,
      i.previsao ? atalho('hoje/agenda/' + i.id, 'Abrir lembrete recorrente') :
      i.tipo === 'lembrete' ? el('div', {}, el('div', { class: 'botoes' },
        botao('Marcar como feito', { acao: 'agendaFeito', ...acao }, { rota: '/api/agenda' }),
        botao('Cancelar lembrete', { acao: 'agendaCancelar', ...acao }, { rota: '/api/agenda', pergunta: 'Cancelar o lembrete “' + i.texto + '”?' })),
      dobra('agenda-editar-' + i.id, 'Editar lembrete', camposLembrete(i))) :
      i.tipo === 'agendada' && i.situacao !== 'enviando' ? botao(i.situacao ? 'Encerrar acompanhamento' : 'Cancelar agendamento',
        { acao: 'agendaRetirarEnvio', ...acao }, { rota: '/api/agenda', extra: { disabled: erro },
          pergunta: i.situacao ? 'Encerrar o acompanhamento desta mensagem?' : 'Cancelar este agendamento de envio?' }) : null);
  };
  const aviso = erro ? el('div', { class: 'cartao' }, vazio('Não consegui atualizar a agenda. Os registros abaixo são da última leitura.'), retry) : null;
  if (id) {
    const item = itens.find((i) => String(i.id) === id);
    return [...cab, aviso, item ? secao('agenda', 'Compromisso', exibir(item)) : vazio('Este compromisso saiu da agenda ou já foi concluído.')];
  }
  const linhas = itens.map((i) => ({
    termo: [i.texto, i.local, i.dia, rotulos[i.tipo], String(i.id)].filter(Boolean).join(' '), tipo: i.tipo,
    no: exibir(i),
  }));
  const modos = el('nav', { class: 'botoes', 'aria-label': 'Vista da agenda' },
    ...[['lista', 'Lista'], ['semana', 'Semana'], ['mes', 'Mês']].map(([modo, rotulo]) => el('button', {
      type: 'button', 'aria-pressed': String(calendarioAgenda.modo === modo),
      onclick: () => { calendarioAgenda.modo = modo; desenhar(); },
    }, rotulo)));
  return [...cab, aviso, configurarSilencio(agendaPainel.silencio, erro), dobra('agenda-novo', 'Novo lembrete', el('div', { class: 'cartao' }, camposLembrete(null))),
    secao('agenda', 'Compromissos', modos, calendarioAgenda.modo !== 'lista' ? visaoCalendario(itens, exibir) : filtravel('agenda', 'Buscar por assunto, data ou local', [['', 'Todos os tipos'], ...Object.entries(rotulos)], linhas, 'lista', 'Nenhum compromisso registrado.', 'Nenhum compromisso corresponde aos filtros.', 'Filtrar por tipo'))];
}

const dataLegivel = (v) => { const s = String(v || ''); if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s; const dt = new Date(s.length === 10 ? s + 'T12:00:00' : s); return Number.isFinite(dt.getTime()) ? dt.toLocaleDateString('pt-BR') : s; };
const formatoLegivel = (f) => ({ 'application/pdf': 'PDF', 'image/jpeg': 'Foto', 'image/png': 'Imagem', 'image/webp': 'Imagem', 'text/plain': 'Texto' }[f] || f);
/** Nome para ler: sem extensão, sem sublinhados, sem o dia repetido (a data aparece na linha de baixo). */
function tituloDocumento(t) {
  let s = String(t || '').replace(/\.(pdf|jpe?g|png|webp|gif|txt|csv)$/i, '').replace(/_+/g, ' ').replace(/,?\s*\b\d{2}\/\d{2}(\/\d{4})?$/, '').replace(/\s+/g, ' ').trim();
  if (s.length > 70) s = s.slice(0, 70).replace(/\s+\S*$/, '') + '…';
  return maiuscula(s || String(t || 'Documento'));
}
function abaDocumentos(d, id) {
  const tipos = { relatorio: 'Relatório', nota: 'Nota fiscal', leitura: 'Documento lido' };
  const categorias = { 'nota-fiscal': 'Nota fiscal', boleto: 'Boleto', fatura: 'Fatura', comprovante: 'Comprovante', contrato: 'Contrato', relatorio: 'Relatório de pesquisa', pagamento: 'Pagamentos', saude: 'Saúde', pessoal: 'Documento pessoal', casa: 'Casa', orcamento: 'Orçamento', conversa: 'Conversa ou print', produto: 'Produto', projeto: 'Projeto', atendimento: 'Atendimento', outros: 'Outros' };
  const origens = { 'leitura-whatsapp': 'Lido do WhatsApp', gastos: 'Gastos e notas', pesquisa: 'Pesquisa' };
  const itens = (d.documentos?.itens || []).filter((i) => !id || i.id === id);
  const linhas = itens.map((i) => ({ termo: [i.titulo, i.tipo, i.categoria, categorias[i.categoria], origens[i.origem], i.formato, i.situacao, i.data].filter(Boolean).join(' '), tipo: i.tipo, categoria: i.categoria, origem: i.origem, data: String(i.data || '').slice(0, 10),
    no: el('article', { class: 'item documento-item' },
      el('div', { class: 'linha' }, el('strong', { title: i.titulo }, tituloDocumento(i.titulo)), etiqueta(categorias[i.categoria] || tipos[i.tipo], 'neutro')),
      el('p', { class: 'suave' }, [origens[i.origem], dataLegivel(i.data), formatoLegivel(i.formato), ROTULO_TAREFA[i.situacao] || i.situacao, numeroDisponivel(i.total) ? reais(i.total) : ''].filter(Boolean).join(' · ')),
      i.copias > 1 ? el('p', { class: 'suave' }, 'Este arquivo já chegou ' + quantidade(i.copias, 'vez', 'vezes') + '; mostro só o mais recente.') : null,
      id && i.resumo ? el('p', { class: 'quebra' }, i.resumo) : null,
      i.nota ? el('p', { class: 'suave' }, i.nota) : null,
      el('div', { class: 'botoes' },
        i.original ? el('a', { class: 'bt', href: '/api/documentos/original?id=' + encodeURIComponent(i.id) }, 'Abrir arquivo') : null,
        (i.arquivos || []).map((f) => el('a', { class: 'bt', href: '/api/documentos/relatorio?n=' + encodeURIComponent(i.n) + '&formato=' + f }, 'Baixar ' + f.toUpperCase())),
        (i.gastos || []).map((g) => atalho('dinheiro/gastos/' + g.id, 'Abrir gasto · ' + (g.categoria || g.id))),
        i.pedido ? atalho('casa/carrinho/' + i.pedido.id, 'Abrir pedido ' + i.pedido.numero) : null,
        id ? null : atalho('hoje/documentos/' + i.id, i.resumo ? 'Ver o que foi lido' : 'Abrir registro'))),
  }));
  return [cabecalho('Documentos'), id ? atalho('hoje/documentos', 'Todos os documentos') : atalho('hoje', 'Voltar para Hoje'),
    secao('documentos', id ? 'Registro' : 'Registros disponíveis', id ? linhas[0]?.no || vazio('Este documento saiu do catálogo.') :
      filtravel('documentos', 'Buscar documento', [['', 'Todos os tipos'], ...Object.entries(tipos)], linhas, 'lista',
        'Nenhum documento catalogado.', 'Nenhum documento corresponde aos filtros.', 'Tipo de documento', [
          { chave: 'categoria', rotulo: 'Categoria', opcoes: [['', 'Todas as categorias'], ...Object.entries(categorias)], combina: (l, v) => l.categoria === v },
          { chave: 'origem', rotulo: 'Origem', opcoes: [['', 'Todas as origens'], ...Object.entries(origens)], combina: (l, v) => l.origem === v },
          { chave: 'de', rotulo: 'Desde', tipo: 'data-de', combina: (l, v) => !!l.data && l.data >= v },
          { chave: 'ate', rotulo: 'Até', tipo: 'data-ate', combina: (l, v) => !!l.data && l.data <= v }]))];
}
function respostaAtendimento(m, registro) {
  const chave = 'resposta-' + m.apelido, texto = campo(chave, 'textarea', { rows: 3, maxlength: 1000, 'aria-label': 'Sua resposta para ' + m.apelido, placeholder: 'Diga o que a ponte deve fazer' });
  return el('div', {}, texto, el('div', { class: 'botoes' }, botao('Responder', () => ({ ...registro, acao: 'responder', texto: texto.value.trim() }), { rota: '/api/conversas', classe: 'on', chave: chave + '-enviar', pergunta: 'Enviar essa orientação sobre ' + m.apelido + '? A ponte pode mandar mensagem.' })));
}
function abaConversas(d, id) {
  const itens = (d.conversas || []).filter((i) => !id || i.id === id);
  const situacoes = { ativa: 'Em andamento', pausada: 'Pausada', decisao: 'Aguardando decisão', limite: 'Aguardando serviço de IA' };
  const linhas = itens.map((m) => {
    const registro = { apelido: m.apelido, revisao: m.revisao };
    const principal = m.situacao === 'pausada' ?
      botao('Retomar atendimento', { ...registro, acao: 'continuar' }, { rota: '/api/conversas', classe: 'on',
        pergunta: 'Retomar o atendimento com ' + m.apelido + '? A ponte pode continuar enviando mensagens nesse atendimento.' }) :
      botao('Pausar', { ...registro, acao: 'pausar' }, { rota: '/api/conversas' });
    return {
      termo: [m.apelido, m.origem, situacoes[m.situacao]].join(' '), tipo: m.situacao,
      no: el('article', { class: 'item' },
        el('div', { class: 'linha' }, el('strong', { class: 'nome' }, m.apelido), etiqueta(situacoes[m.situacao] || 'Em andamento', 'neutro')),
        el('p', { class: 'suave' }, [m.origem, m.ate ? 'Prazo ' + quandoLeitura(m.ate) : ''].filter(Boolean).join(' · ')),
        m.situacao === 'decisao' ? el('div', {}, el('p', { class: 'quebra' }, m.pergunta || 'Confira o pedido de aprovação no canal do atendimento.'),
          m.simNao ? el('div', { class: 'botoes' }, botao('Aprovar', { ...registro, acao: 'aprovar' }, { rota: '/api/conversas', classe: 'on', rotuloLongo: 'Aprovar o pedido de ' + m.apelido, pergunta: 'Aprovar o pedido de ' + m.apelido + '? A ponte segue e pode enviar a mensagem.' }),
            botao('Recusar', { ...registro, acao: 'recusar' }, { rota: '/api/conversas', rotuloLongo: 'Recusar o pedido de ' + m.apelido, pergunta: 'Recusar o pedido de ' + m.apelido + '?' })) : respostaAtendimento(m, registro)) : null,
        el('div', { class: 'botoes' }, principal, botao('Encerrar', { ...registro, acao: 'encerrar' }, { rota: '/api/conversas',
          pergunta: 'Encerrar o atendimento com ' + m.apelido + '?' }))),
    };
  });
  return [cabecalho('Atendimentos', 'Acompanhe as conversas autorizadas que a ponte está conduzindo.'), id ? atalho('hoje/conversas', 'Todos os atendimentos') : atalho('hoje', 'Voltar para Hoje'),
    secao('conversas', 'Em acompanhamento', filtravel('conversas', 'Buscar contato ou canal', [['', 'Todas as situações'], ...Object.entries(situacoes)],
      linhas, 'lista', 'Nenhum atendimento em andamento.', 'Nenhum atendimento corresponde aos filtros.'))];
}
const ETAPAS_PEDIDO = {
  fila: 'Recebido na fila', rodando: 'Processamento iniciado', interpretacao: 'Interpretação pela IA',
  acao: 'Ação identificada', entrega: 'Tentativa de entregar o resultado', leitura_banco: 'Consulta ao banco',
  leitura_documento: 'Leitura do documento', transcricao: 'Transcrição de áudio', autorizacao: 'Confirmação consumida',
  cancelamento_solicitado: 'Cancelamento solicitado',
};

function detalheDoPedido(d, id) {
  const pedido = (d.tarefas || []).find((t) => t.id === id);
  const autorizacoes = (d.autorizacoes || []).filter((a) => a.pedido === id || a.confirmacao === id);
  const cancelar = pedido?.cancelavel ? botao('Cancelar pedido', { id }, { rota: '/api/tarefas/cancelar',
    pergunta: 'Cancelar o pedido ' + id + '?' }) : null;
  const eventos = pedido?.eventos || [];
  return [cabecalho('Pedido ' + id), atalho('hoje/tarefas', 'Todas as tarefas'),
    secao('andamento-pedido', 'Andamento', pedido ? el('div', {},
      el('div', { class: 'linha item' }, el('strong', {}, pedido.titulo), etiqueta(pedido.cancelamentoPendente ? 'Cancelamento solicitado' : ROTULO_TAREFA[pedido.situacao] || pedido.situacao, 'neutro')),
      el('p', { class: 'suave' }, [pedido.canal, pedido.proximo].filter(Boolean).join(' · ')),
      pedido.autorizacoesPendentes ? el('p', { class: 'suave' }, quantidade(pedido.autorizacoesPendentes, 'autorização pendente', 'autorizações pendentes') +
        ' · primeira vence ' + quandoLeitura(pedido.prazoAutorizacao)) : null,
      pedido.recuperavelAte != null ? el('p',{class:'suave'},'Recuperação disponível até '+quandoLeitura(pedido.recuperavelAte)) : null,
      cancelar, eventos.length ? lista(eventos.map((e) => el('div', { class: 'item linha' },
        el('strong', {}, ETAPAS_PEDIDO[e.etapa] || ROTULO_TAREFA[e.etapa] || e.etapa),
        el('span', { class: 'suave' }, [e.modelo, e.acao?.replaceAll('_', ' '), quandoLeitura(e.em)].filter(Boolean).join(' · '))))) : null,
      pedido.primeiraRespostaEm ? vazio('Primeira resposta aceita pelo canal ' + quandoLeitura(pedido.primeiraRespostaEm) + '.') : null) :
      vazio('O pedido saiu da lista de tarefas recentes.')),
    autorizacoes.length ? secao('autorizacoes-pedido', 'Autorizações vinculadas', lista(autorizacoes.map((i) =>
      el('div', { class: 'item linha' }, el('strong', {}, i.tipo?.replaceAll('_', ' ') || 'Autorização'),
        el('span', { class: 'suave' }, [i.situacao, quandoLeitura(i.atualizada)].filter(Boolean).join(' · ')),
        i.confirmacao && i.confirmacao !== id ? atalho('hoje/tarefas/' + i.confirmacao, 'Abrir confirmação ' + i.confirmacao) :
          i.pedido && i.pedido !== id ? atalho('hoje/tarefas/' + i.pedido, 'Abrir pedido ' + i.pedido) : null)))) : null];
}

const RESPONSAVEIS = { dono: 'Você decide', robo: 'A Ponte cuida', ia: 'Uma IA está desenvolvendo', ninguem: '' };
const ROTULO_ACAO = { concluir: 'Concluir', adiar: 'Adiar', cancelar: 'Cancelar' };
/** Categoria, prioridade, prazo, responsável e as ações que a origem realmente oferece (P1/M06). */
const quandoTarefa = (t, v) => (t.semHora ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : quandoLeitura(v));
function marcasDaTarefa(t) {
  if (!t.categoria) return null;
  const marcas = [etiqueta(t.categoria, 'neutro')];
  if (t.prioridade === 'alta' && t.ativo) marcas.push(etiqueta('Prioridade alta', 'atencao'));
  if (RESPONSAVEIS[t.responsavel]) marcas.push(etiqueta(RESPONSAVEIS[t.responsavel], 'info'));
  const acoes = Object.entries(t.acoes || {}).filter(([k, v]) => ROTULO_ACAO[k] && v && v.onde === 'registro').map(([k]) => ROTULO_ACAO[k]);
  return el('div', { class: 'marcas' }, marcas, t.prazo ? el('span', { class: 'suave' }, 'Prazo ' + quandoTarefa(t, t.prazo)) : null,
    acoes.length ? el('span', { class: 'suave' }, 'No registro: ' + acoes.join(', ').toLowerCase()) : null);
}
function abaTarefas(d, id) {
  if (id) return detalheDoPedido(d, id);
  const itens = d.tarefas || [];
  const linhas = itens.map(t => ({ termo: [t.id,t.titulo,t.origem,t.canal,t.cancelamentoPendente?'Cancelamento solicitado':'',ROTULO_TAREFA[t.situacao] || t.situacao].join(' '), tipo: t.ativo ? 'ativas' : 'historico',
    no: el('article',{class:'item'},el('div',{class:'linha'},el('strong',{},t.titulo || t.id),etiqueta(t.cancelamentoPendente ? 'Cancelamento solicitado' : ROTULO_TAREFA[t.situacao] || t.situacao,t.ativo?'aviso':'neutro')),
      el('p',{class:'suave'},[t.origem,t.canal,t.id,t.em ? quandoTarefa(t, t.em):''].filter(Boolean).join(' · ')),
      marcasDaTarefa(t),
      t.autorizacoesPendentes ? el('p',{class:'suave'},quantidade(t.autorizacoesPendentes,'autorização pendente','autorizações pendentes')+' · vence '+quandoLeitura(t.prazoAutorizacao)) : null,
      t.recuperavelAte != null ? el('p',{class:'suave'},'Recuperação até '+quandoLeitura(t.recuperavelAte)) : null,
      t.proximo ? el('p',{class:'suave'},t.proximo):null,t.destino ? atalho(t.destino,'Abrir registro'):null,
    t.cancelavel ? botao('Cancelar pedido', { id: t.id }, { rota: '/api/tarefas/cancelar',
      pergunta: 'Cancelar o pedido ' + t.id + '?' }) : null) }));
  return [cabecalho('Central de tarefas','Acompanhe pedidos do WhatsApp e pendências dos registros da ponte.'),
    el('div',{class:'botoes'},atalho('hoje','Voltar para Hoje'),atalho('robo/autorizacoes','Ver autorizações')),
    el('div',{class:'resumo-areas'},resumoArea('hoje/tarefas','Em andamento',quantidade(itens.filter(t=>t.ativo).length,'tarefa','tarefas'),'Inclui pedidos aguardando decisão'),
      resumoArea('robo/autorizacoes','Aguardando confirmação',quantidade((d.autorizacoes||[]).filter(a=>a.situacao==='pendente').length,'operação','operações'),'Confira antes de expirar'),
      resumoArea('hoje/tarefas','Histórico',quantidade(itens.filter(t=>!t.ativo).length,'registro','registros'),'Resultados recentes')),
    el('p',{class:'suave'},'Lista de até 100 registros: autorizações com prazo e entregas atrasadas primeiro.'),
    secao('tarefas','Acompanhamento',filtravel('tarefas','Buscar tarefa',[['','Todas'],['ativas','Em andamento'],['historico','Histórico']],linhas,'lista','Nenhuma tarefa registrada.','Nenhuma tarefa corresponde aos filtros.'))];
}
