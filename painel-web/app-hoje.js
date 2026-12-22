'use strict';
// ---------- Hoje, Agenda, Documentos e Tarefas ----------
// Uma linha tem um alvo só (a linha inteira) e, no máximo, um botão; o resto das ações fica na janela.
const iconeHoje = (nome, tom = '') => el('span', { class: 'hj-ic hj-ic-' + nome + (tom ? ' hj-ic-' + tom : ''), 'aria-hidden': 'true' });
/** Linha com uma marca à esquerda (ícone, dia ou hora). `lado` é texto dentro da própria linha; `acao` é um botão à parte. */
function linhaHoje({ marca = null, nome, apoio = '', lado = null, acao = null, href = '', aoAbrir = null, foco = '', classe = '' }) {
  const miolo = [marca, el('span', { class: 'item-linha-texto' }, el('span', { class: 'item-linha-nome' }, nome), apoio && (!Array.isArray(apoio) || apoio.length) ? el('span', { class: 'item-linha-apoio' }, apoio) : null),
    lado ? el('span', { class: 'hj-lado' }, lado) : null, (href || aoAbrir) && !acao ? el('span', { class: 'hj-seta', 'aria-hidden': 'true' }, '›') : null];
  const corpo = href ? atalho(href, miolo, 'item-linha-abrir') : aoAbrir ? el('button', { type: 'button', class: 'item-linha-abrir', 'data-foco': foco || null, onclick: aoAbrir }, miolo) : el('span', { class: 'item-linha-abrir hj-fixa' }, miolo);
  return el('div', { class: 'item-linha hj-linha' + (classe ? ' ' + classe : '') }, corpo, acao);
}
/** Janela sem endereço próprio: seguir um link de dentro dela (ou usar o voltar do navegador) também a fecha. */
function abrirJanelaHoje(opcoes) {
  const sair = () => janela.fechar(), janela = abrirJanelaDetalhe({ ...opcoes, aoFechar: () => removeEventListener('hashchange', sair) });
  addEventListener('hashchange', sair);
  return janela;
}
const paresHoje = (pares) => el('div', {}, pares.filter(([, v]) => v).map(([r, v]) => el('div', { class: 'kv' }, el('span', {}, r), el('span', {}, v))));
const dataDoDia = (dia) => { const d = new Date(dia + 'T12:00:00'); return Number.isFinite(d.getTime()) ? d : null; };
const distanciaEmDias = (d) => { const zero = new Date(), alvo = new Date(d); zero.setHours(12, 0, 0, 0); alvo.setHours(12, 0, 0, 0); return Math.round((alvo - zero) / 86400000); };
/** "Hoje", "Amanhã" e "Ontem" por extenso; os outros dias, "Sábado, 26 de dezembro". */
function nomeDoDia(dia, curto = false) {
  const d = dataDoDia(dia);
  if (!d) return 'Sem data';
  const perto = { '-1': 'Ontem', 0: 'Hoje', 1: 'Amanhã' }[distanciaEmDias(d)];
  if (perto && curto) return perto;
  return (perto || maiuscula(d.toLocaleDateString('pt-BR', { weekday: 'long' }))) + ', ' + d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
/** O dia como peça visual: número grande e a semana embaixo (o nome do dia também vai escrito ao lado). */
function carimboDia(dia) {
  const d = dataDoDia(dia);
  return el('span', { class: 'hj-dia' + (d && distanciaEmDias(d) === 0 ? ' hj-dia-hoje' : ''), 'aria-hidden': 'true' }, el('b', {}, d ? String(d.getDate()) : '?'),
    el('span', {}, d ? d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '') : ''));
}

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

/** Início e fim do período à vista: a semana (de segunda a domingo) ou o mês. */
function periodoAgenda(modo) {
  const inicio = new Date(calendarioAgenda.data || Date.now());
  inicio.setHours(12, 0, 0, 0);
  if (modo === 'semana') inicio.setDate(inicio.getDate() - (inicio.getDay() + 6) % 7);
  else inicio.setDate(1);
  const fim = new Date(inicio);
  if (modo === 'semana') fim.setDate(fim.getDate() + 7);
  else fim.setMonth(fim.getMonth() + 1);
  return { inicio, fim };
}
/** Compromissos por dia no período, com as próximas vezes dos lembretes que se repetem. */
function agendaPorDia(itens, inicio, fim) {
  const porDia = new Map();
  const noPeriodo = itens.flatMap((i) => [i, ...diasFuturosAgenda(i, inicio, fim)]);
  noPeriodo.sort((a, b) => String(a.dia).localeCompare(String(b.dia)) || String(a.hora || '').localeCompare(String(b.hora || '')));
  for (const i of noPeriodo) {
    if (i.dia < chaveDiaAgenda(inicio) || i.dia >= chaveDiaAgenda(fim)) continue;
    if (!porDia.has(i.dia)) porDia.set(i.dia, []);
    porDia.get(i.dia).push(i);
  }
  return porDia;
}
function mudarPeriodo(modo, passo) {
  const { inicio } = periodoAgenda(modo);
  if (modo === 'semana') inicio.setDate(inicio.getDate() + passo * 7);
  else inicio.setMonth(inicio.getMonth() + passo);
  calendarioAgenda.data = passo ? inicio.getTime() : null;
  redesenharAgenda();
}
const setaPeriodo = (modo, passo) => el('button', { type: 'button', class: 'hj-passo', 'data-foco': 'agenda-passo' + passo, 'aria-label': (passo < 0 ? 'Anterior: ' : 'Próximo: ') + (modo === 'semana' ? 'semana' : 'mês'), onclick: () => mudarPeriodo(modo, passo) }, passo < 0 ? '‹' : '›');
const nomeDoMes = (d) => maiuscula(d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));

/** O mês em quadradinhos, com as setas do mês. Dia com compromisso tem um ponto e, tocado, abre a semana dele. */
function calendarioDoMes(itens) {
  const { modo } = calendarioAgenda, { inicio, fim } = periodoAgenda('mes'), porDia = agendaPorDia(itens, inicio, fim);
  const semana = modo === 'semana' ? periodoAgenda('semana') : null, casas = [];
  for (let n = 0; n < (inicio.getDay() + 6) % 7; n++) casas.push(el('span', {}));
  for (const d = new Date(inicio); d < fim; d.setDate(d.getDate() + 1)) {
    const chave = chaveDiaAgenda(d), n = porDia.get(chave)?.length || 0, quando = d.getTime();
    const classe = 'hj-casa' + (distanciaEmDias(d) === 0 ? ' hj-casa-hoje' : '') + (semana && d >= semana.inicio && d < semana.fim ? ' hj-casa-semana' : '');
    casas.push(n ? el('button', { type: 'button', class: classe + ' hj-casa-cheia', 'aria-label': nomeDoDia(chave) + ': ' + quantidade(n, 'compromisso', 'compromissos'),
      onclick: () => { calendarioAgenda = { modo: 'semana', data: quando }; redesenharAgenda(); } }, String(d.getDate())) : el('span', { class: classe }, String(d.getDate())));
  }
  return el('div', { class: 'block hj-calendario' }, el('div', { class: 'bhead' }, el('h3', {}, nomeDoMes(inicio)), modo !== 'semana' ? el('span', { class: 'hj-passos' }, setaPeriodo('mes', -1), setaPeriodo('mes', 1)) : null),
    el('div', { class: 'hj-mes' }, ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((x) => el('span', { class: 'hj-mes-cab', 'aria-hidden': 'true' }, x)), casas),
    modo !== 'semana' && chaveDiaAgenda(inicio).slice(0, 7) !== chaveDiaAgenda(new Date()).slice(0, 7) ? el('button', { type: 'button', class: 'btn-link hj-mais', onclick: () => mudarPeriodo('mes', 0) }, 'Voltar para este mês') : null);
}

/** Um grupo por dia: o dia grande à esquerda e os compromissos ao lado. */
const gruposDeDias = (porDia, exibir) => el('div', { class: 'block' }, [...porDia].map(([dia, registros]) => el('section', { class: 'hj-grupo', 'aria-label': nomeDoDia(dia) }, carimboDia(dia),
  el('div', { class: 'hj-grupo-itens' }, el('h3', { class: 'hj-grupo-nome' }, nomeDoDia(dia)), registros.map(exibir)))));

function visaoCalendario(itens, exibir) {
  const { modo } = calendarioAgenda, { inicio, fim } = periodoAgenda(modo), porDia = agendaPorDia(itens, inicio, fim);
  const ultimo = new Date(fim);
  ultimo.setDate(ultimo.getDate() - 1);
  const rotulo = (inicio.getMonth() === ultimo.getMonth() ? inicio.getDate() : inicio.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })) + ' a ' + ultimo.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  const atual = new Date() >= new Date(inicio).setHours(0, 0, 0, 0) && new Date() < new Date(fim).setHours(0, 0, 0, 0);
  return [modo === 'mes' ? null : el('nav', { class: 'hj-periodo', 'aria-label': 'Período da agenda' }, setaPeriodo(modo, -1), el('strong', { role: 'status' }, rotulo), setaPeriodo(modo, 1),
    atual ? null : el('button', { type: 'button', class: 'btn-link', onclick: () => mudarPeriodo(modo, 0) }, 'Voltar para hoje')),
  porDia.size ? gruposDeDias(porDia, exibir) : el('div', { class: 'block' }, el('p', { class: 'empty' }, modo === 'mes' ? 'Nada marcado neste mês.' : 'Nada marcado nesta semana.'))];
}

function camposLembrete(item, aoSalvar = null) {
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
  return {
    campos: [
      texto ? el('label', {}, 'Lembrar de', texto) : null,
      el('div', { class: 'grid2' }, el('label', {}, 'Dia', dia), el('label', {}, 'Horário (opcional)', hora)),
      el('label', { class: 'hj-inteiro' }, 'Repetição', repete)],
    salvar: botao(item ? 'Salvar' : 'Criar lembrete', enviar, {
      classe: 'btn-principal', chave: chave + '-salvar', rota: '/api/agenda',
      aoDar: () => { limparCampos(...[texto, dia, hora, repete].filter(Boolean)); if (aoSalvar) aoSalvar(); },
    }),
  };
}

const ROTULOS_AGENDA = { lembrete: 'Lembrete', agendada: 'Mensagem agendada', aniversario: 'Aniversário', prazo: 'Prazo', manutencao: 'Manutenção' };
const ESTADOS_ENVIO_AGENDA = { 'envio iniciado': 'Resultado do envio desconhecido', 'destinatário alterado': 'Destinatário alterado',
  'destinatário não confirmado': 'Destinatário precisa de confirmação', enviando: 'Envio em andamento' };
/** A tela volta a desenhar mesmo quando os dados não mudaram (a vista da agenda é estado só do painel). */
const redesenharAgenda = () => { telaAtual = ''; desenhar(); };
/** "Feito" (na linha e na janela) e as ações que cancelam (só na janela, em vermelho, com confirmação). `naJanela`: fecha a janela depois de dar certo. */
function acoesAgenda(i, erro, naJanela = false) {
  const acao = { id: i.id, revisao: i.revisao }, aoDar = naJanela ? fecharJanelaAberta : null;
  if (i.previsao) return { feito: null, cancelar: null };
  if (i.tipo === 'lembrete') return {
    feito: botao('Feito', { acao: 'agendaFeito', ...acao }, { rota: '/api/agenda', classe: 'btn-secundario', aoDar, rotuloLongo: 'Marcar “' + i.texto + '” como feito' }),
    cancelar: botao('Cancelar lembrete', { acao: 'agendaCancelar', ...acao }, { rota: '/api/agenda', classe: 'btn-link hj-perigo', aoDar, pergunta: 'Cancelar o lembrete “' + i.texto + '”?' }) };
  if (i.tipo === 'agendada' && i.situacao !== 'enviando') return { feito: null,
    cancelar: botao(i.situacao ? 'Encerrar acompanhamento' : 'Cancelar agendamento', { acao: 'agendaRetirarEnvio', ...acao }, { rota: '/api/agenda', classe: 'btn-link hj-perigo', aoDar, extra: { disabled: erro },
      pergunta: i.situacao ? 'Encerrar o acompanhamento desta mensagem?' : 'Cancelar este agendamento de envio?' }) };
  return { feito: null, cancelar: null };
}
const GOOGLE_AGENDA = () => el('span', { class: 'g', title: 'Também está no Google Agenda', 'aria-label': 'Também está no Google Agenda' }, 'G');

const horaDaAgenda = (i) => (i.tipo === 'lembrete' || i.tipo === 'agendada' ? i.hora || '' : '');
/** O que a linha diz embaixo do nome: só o que não é óbvio (tipo diferente de lembrete, local, repetição). */
const apoioAgenda = (i) => [i.tipo === 'lembrete' ? '' : ROTULOS_AGENDA[i.tipo] || 'Compromisso', i.local, i.repete ? REPETICOES[i.repete] || 'Repete' : ''].filter(Boolean).join(' · ');
function linhaAgenda(i, erro, { comData = false, destaque = false } = {}) {
  const hora = horaDaAgenda(i), texto = [comData || destaque ? nomeDoDia(i.dia, destaque) + (hora ? (destaque ? ' às ' : ' · ') + hora : '') : '', apoioAgenda(i)].filter(Boolean).join(' · ');
  const apoio = [i.situacao ? el('span', { class: 'hj-aviso' }, (ESTADOS_ENVIO_AGENDA[i.situacao] || i.situacao) + (texto ? ' · ' : '')) : null, texto || null, i.google ? el('span', { class: 'hj-google' }, texto ? ' · ' : '', GOOGLE_AGENDA(), 'Google Agenda') : null].filter(Boolean);
  return linhaHoje({ marca: comData || destaque ? carimboDia(i.dia) : hora || ['lembrete', 'agendada'].includes(i.tipo) ? el('span', { class: 'hj-hora' + (hora ? '' : ' hj-sem-hora') }, hora || 'sem hora') : null, nome: i.texto, apoio, href: 'hoje/agenda/' + i.id, acao: acoesAgenda(i, erro).feito, classe: destaque ? 'hj-proximo' : '' });
}

/** Janela do compromisso (abre pelo endereço #hoje/agenda/<id>): dia, horário e repetição; "Feito" e, em vermelho, o que cancela. */
function janelaCompromisso(i, erro) {
  const { feito, cancelar } = acoesAgenda(i, erro, true);
  const campos = i.tipo === 'lembrete' && !i.previsao ? camposLembrete(i, fecharJanelaAberta) : null;
  return janelaDaRota('agenda/' + i.id, 'hoje/agenda', { titulo: i.texto, apoio: [ROTULOS_AGENDA[i.tipo] || 'Compromisso', i.google ? 'também no Google Agenda' : ''].filter(Boolean).join(' · '),
    corpo: corpoHoje(i.situacao ? el('p', { class: 'info' }, ESTADOS_ENVIO_AGENDA[i.situacao] || i.situacao) : null,
      campos ? [campos.campos, i.local ? paresHoje([['Local', i.local]]) : null].flat() : paresHoje([['Dia', i.dia ? nomeDoDia(i.dia) : 'Data indisponível'], ['Horário', i.hora], ['Local', i.local], ['Repetição', i.repete ? REPETICOES[i.repete] : '']]),
      i.previsao ? el('p', { class: 'info' }, 'Este lembrete se repete: para mudar, abra o registro original.') : null),
    acoes: [campos?.salvar, feito, cancelar].filter(Boolean) });
}

function abaAgenda(id) {
  const { itens, erro } = agendaPainel;
  const cabecaAgenda = (sub, acao) => el('div', { class: 'head' }, cabecalho('Agenda', sub), acao);
  const retry = el('button', { type: 'button', class: 'btn-secundario', onclick: () => carregarAgenda() }, 'Tentar novamente');
  if (!itens) return el('div', { class: 'hoje-f11' }, cabecaAgenda(''), erro ? el('div', { class: 'block' }, el('p', { class: 'empty' }, 'Não consegui carregar a agenda.'), el('div', { class: 'acoes-janela' }, retry)) :
    el('p', { class: 'suave', role: 'status' }, 'Carregando agenda…'));
  const ordenados = [...itens].sort((a, b) => String(a.dia).localeCompare(String(b.dia)) || String(a.hora || '').localeCompare(String(b.hora || '')));
  const selecionado = id ? ordenados.find((i) => String(i.id) === id && !i.previsao) || ordenados.find((i) => String(i.id) === id) : null;
  const aviso = erro ? el('div', { class: 'block' }, el('p', { class: 'empty' }, 'Não consegui atualizar a agenda. O que está abaixo é da última leitura.'), el('div', { class: 'acoes-janela' }, retry)) : null;
  const ausente = id && !selecionado ? el('p', { class: 'info' }, 'Este compromisso saiu da agenda ou já foi concluído.') : null;
  const abrirNovo = () => {
    const novo = camposLembrete(null, fecharJanelaAberta);
    abrirJanelaDetalhe({ titulo: 'Novo lembrete', corpo: corpoHoje(novo.campos), acoes: [novo.salvar] });
  };
  const modos = el('div', { class: 'seg', role: 'group', 'aria-label': 'Vista da agenda' },
    ...[['lista', 'Lista'], ['semana', 'Semana'], ['mes', 'Mês']].map(([modo, rotulo]) => el('button', {
      type: 'button', class: calendarioAgenda.modo === modo ? 'on' : '', 'aria-pressed': String(calendarioAgenda.modo === modo),
      onclick: () => { calendarioAgenda.modo = modo; redesenharAgenda(); },
    }, rotulo)));
  let corpo;
  if (calendarioAgenda.modo !== 'lista') corpo = visaoCalendario(ordenados, (i) => linhaAgenda(i, erro)); // semana ou mês
  else if (ordenados.length > 10) { // com poucos compromissos a busca só atrapalha: ela volta quando a lista cresce
    const linhas = ordenados.map((i) => ({ termo: [i.texto, i.local, i.dia, ROTULOS_AGENDA[i.tipo]].filter(Boolean).join(' '), tipo: i.tipo, no: linhaAgenda(i, erro, { comData: true }) }));
    corpo = filtravel('agenda', 'Buscar por assunto, data ou local', [['', 'Todos os tipos'], ...Object.entries(ROTULOS_AGENDA)], linhas, 'block', 'Nenhum compromisso marcado.', 'Nenhum compromisso corresponde aos filtros.');
  } else if (!ordenados.length) corpo = el('div', { class: 'block hj-vazio' }, iconeHoje('agenda'), el('p', {}, 'Nenhum compromisso marcado.'), el('p', { class: 'suave' }, 'Crie um lembrete aqui ou peça pelo WhatsApp.'));
  else {
    const agora = chaveDiaAgenda(new Date()), hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const proximo = ordenados.find((i) => i.dia > agora || (i.dia === agora && (!horaDaAgenda(i) || horaDaAgenda(i) >= hora)));
    const dias = new Map();
    for (const i of ordenados) { if (i === proximo) continue; if (!dias.has(i.dia)) dias.set(i.dia, []); dias.get(i.dia).push(i); }
    corpo = [proximo ? el('div', { class: 'block hj-destaque' }, el('p', { class: 'hj-rotulo' }, 'Próximo compromisso'), linhaAgenda(proximo, erro, { destaque: true })) : null,
      dias.size ? gruposDeDias(dias, (i) => linhaAgenda(i, erro)) : el('p', { class: 'hj-nada' }, 'Nada mais marcado.')];
  }
  const futuros = ordenados.filter((i) => !i.previsao).length;
  if (selecionado) janelaCompromisso(selecionado, erro);
  return el('div', { class: 'hoje-f11 hj-agenda hj-modo-' + calendarioAgenda.modo },
    cabecaAgenda(quantidade(futuros, 'compromisso', 'compromissos'), el('button', { type: 'button', class: 'btn-principal', 'data-foco': 'agenda-novo-abrir', onclick: abrirNovo }, '+ Novo lembrete')),
    aviso, ausente, modos, el('div', { class: 'hj-colunas' }, el('div', { class: 'hj-coluna' }, corpo), calendarioDoMes(ordenados)));
}

const dataLegivel = (v) => { const s = String(v || ''); if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s; const dt = new Date(s.length === 10 ? s + 'T12:00:00' : s); return Number.isFinite(dt.getTime()) ? dt.toLocaleDateString('pt-BR') : s; };
const formatoLegivel = (f) => ({ 'application/pdf': 'PDF', 'image/jpeg': 'Foto', 'image/png': 'Imagem', 'image/webp': 'Imagem', 'text/plain': 'Texto' }[f] || f);
/** Nome para ler: sem extensão, sublinhados, "Foto: embalagem de" (o ícone já diz) nem o dia repetido (a data é o título do grupo). */
function tituloDocumento(t) {
  let s = String(t || '').replace(/\.(pdf|jpe?g|png|webp|gif|txt|csv)$/i, '').replace(/_+/g, ' ').replace(/,?\s*\b\d{2}\/\d{2}(\/\d{4})?$/, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^foto:\s*/i, '').replace(/^embalagem (?:de|do|da)\s+/i, '').replace(/(?:\s+(?:a|o|e|de|da|do|em|com|por|para|na|no))*\s*…$/i, '');
  if (s.length > 70) s = s.slice(0, 70).replace(/\s+\S*$/, '') + '…';
  return maiuscula(s || String(t || 'Documento'));
}
const CATEGORIAS_DOCUMENTO = { 'nota-fiscal': 'Nota fiscal', boleto: 'Boleto', fatura: 'Fatura', comprovante: 'Comprovante', contrato: 'Contrato', relatorio: 'Relatório de pesquisa', pagamento: 'Pagamentos', saude: 'Saúde', pessoal: 'Documento pessoal', casa: 'Casa',
  projeto: 'Projeto', atendimento: 'Atendimento', orcamento: 'Orçamento', conversa: 'Conversa', produto: 'Produto' };
/** Família do documento, para o ícone e o filtro: [chave, nome no filtro]. */
const FAMILIAS_DOCUMENTO = [['conta', 'Contas e comprovantes'], ['nota', 'Notas fiscais'], ['relatorio', 'Pesquisas'], ['foto', 'Fotos'], ['arquivo', 'Arquivos']];
const familiaDocumento = (i) => (['fatura', 'boleto', 'comprovante', 'pagamento'].includes(i.categoria) ? 'conta' : i.tipo === 'nota' || i.categoria === 'nota-fiscal' ? 'nota' : i.tipo === 'relatorio' ? 'relatorio' : String(i.formato || '').startsWith('image/') ? 'foto' : 'arquivo');
function abaDocumentos(d, id) {
  const tipos = { relatorio: 'Relatório', nota: 'Nota fiscal', leitura: 'Documento lido' }, categorias = CATEGORIAS_DOCUMENTO;
  const origens = { 'leitura-whatsapp': 'Lido do WhatsApp', gastos: 'Gastos e notas', pesquisa: 'Pesquisa' };
  const todos = [...(d.documentos?.itens || [])].sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')));
  const metaDoc = (i) => [categorias[i.categoria] || (i.tipo === 'leitura' ? formatoLegivel(i.formato) : tipos[i.tipo]) || 'Documento', i.copias > 1 ? 'chegou ' + quantidade(i.copias, 'vez', 'vezes') : '', i.original || i.arquivos?.length ? 'arquivo guardado' : ''].filter(Boolean).join(' · ');
  const termoDe = (i) => [i.titulo, i.tipo, i.categoria, categorias[i.categoria], origens[i.origem], i.formato, i.situacao, i.data].filter(Boolean).join(' ');
  const linhas = todos.map((i) => ({ i, dia: String(i.data || '').slice(0, 10), termo: termoDe(i), familia: familiaDocumento(i),
    no: linhaHoje({ marca: iconeHoje(familiaDocumento(i)), nome: tituloDocumento(i.titulo), apoio: metaDoc(i), href: 'hoje/documentos/' + i.id }) }));
  for (const l of linhas) l.no.setAttribute('data-documento', l.i.id);
  // ---- filtro por tipo: só os tipos que existem, e só quando há mais de um ----
  const presentes = FAMILIAS_DOCUMENTO.map(([chave, nome]) => [chave, nome, linhas.filter((l) => l.familia === chave).length]).filter(([, , n]) => n);
  let familia = presentes.some(([k]) => k === rascunhos.get('documentos-familia')) ? rascunhos.get('documentos-familia') : '';
  const chips = presentes.length > 1 ? [['', 'Todos', linhas.length], ...presentes].map(([chave, nome, n]) => { const b = el('button', { type: 'button', class: 'hj-chip', 'data-foco': 'documentos-familia-' + chave, 'aria-pressed': String(chave === familia),
    onclick: () => { familia = chave; rascunhos.set('documentos-familia', chave); for (const c of chips) c.b.setAttribute('aria-pressed', String(c.chave === chave)); filtrar(); } }, nome, el('span', {}, ' ' + n)); return { chave, b }; }) : [];
  // ---- um grupo por dia de chegada; a busca (e, com mais de 30, "Filtrar") só escondem linhas ----
  const grupos = new Map();
  for (const l of linhas) { if (!grupos.has(l.dia)) grupos.set(l.dia, []); grupos.get(l.dia).push(l); }
  const rotuloDia = (dia, n) => (/^\d{4}-\d{2}-\d{2}$/.test(dia) ? nomeDoDia(dia) : 'Sem data') + ' · ' + quantidade(n, 'documento', 'documentos');
  const cabecas = new Map([...grupos].map(([dia, itens]) => [dia, el('h3', { class: 'hj-dia-titulo' })]));
  for (const c of cabecas.values()) el('section', {}, c); // cada dia é uma seção: título e cartão
  const busca = campo('documentos-busca', 'input', { type: 'search', placeholder: 'Buscar documento', autocomplete: 'off', 'aria-label': 'Buscar documento' });
  const filtros = todos.length > 30 ? [
    ['tipo', 'Tipo', [['', 'Todos os tipos'], ...Object.entries(tipos)], (i) => i.tipo],
    ['categoria', 'Categoria', [['', 'Todas as categorias'], ...Object.entries(categorias)], (i) => i.categoria],
    ['origem', 'Origem', [['', 'Todas as origens'], ...Object.entries(origens)], (i) => i.origem]].map(([chave, rotulo, opcoes, valorDe]) => {
    const s = campo('documentos-' + chave, 'select', { 'aria-label': rotulo });
    for (const [v, nome] of opcoes) s.append(el('option', { value: v }, nome));
    s.value = opcoes.some(([v]) => v === rascunhos.get('documentos-' + chave)) ? rascunhos.get('documentos-' + chave) : '';
    return { s, rotulo, valorDe };
  }) : [];
  const desde = todos.length > 30 ? campo('documentos-de', 'input', { type: 'date', 'aria-label': 'Desde' }) : null;
  const ate = todos.length > 30 ? campo('documentos-ate', 'input', { type: 'date', 'aria-label': 'Até' }) : null;
  const semResultado = el('p', { class: 'empty', hidden: true }, 'Nenhum documento corresponde à busca.');
  const resultado = el('span', { class: 'suave', role: 'status' });
  const filtrar = () => {
    const termo = normalizarBusca(busca.value).replace(/^#/, '');
    let achados = 0;
    for (const [dia, itens] of grupos) {
      const ok = itens.filter((l) => (!familia || l.familia === familia) && combinaBusca(l.termo, termo) && filtros.every(({ s, valorDe }) => !s.value || valorDe(l.i) === s.value) &&
        (!desde?.value || (!!l.dia && l.dia >= desde.value)) && (!ate?.value || (!!l.dia && l.dia <= ate.value)));
      for (const l of itens) l.no.hidden = !ok.includes(l);
      cabecas.get(dia).parentNode.hidden = !ok.length;
      cabecas.get(dia).textContent = rotuloDia(dia, ok.length);
      achados += ok.length;
    }
    semResultado.hidden = achados > 0 || !todos.length;
    resultado.textContent = busca.value || filtros.some(({ s }) => s.value) ? quantidade(achados, 'resultado', 'resultados') : '';
  };
  busca.addEventListener('input', filtrar);
  for (const c of [...filtros.map((f) => f.s), desde, ate].filter(Boolean)) c.addEventListener(c.tagName === 'SELECT' ? 'change' : 'input', filtrar);
  filtrar();
  const painelFiltros = todos.length > 30 ? dobra('documentos-filtrar', 'Filtrar',
    el('div', { class: 'grid2' }, filtros.map(({ s, rotulo }) => el('label', {}, rotulo, s)), el('label', {}, 'Desde', desde), el('label', {}, 'Até', ate))) : null;
  // ---- janela do documento (abre pelo endereço #hoje/documentos/<id>) ----
  const aberto = id ? linhas.find((l) => l.i.id === id)?.i : null;
  if (aberto) {
    const i = aberto, foto = i.original && String(i.formato || '').startsWith('image/'), arquivo = '/api/documentos/original?id=' + encodeURIComponent(i.id);
    const semArquivo = !i.original && i.tipo !== 'relatorio', tecnica = semArquivo && /^Lido antes de a ponte/.test(i.nota || '');
    janelaDaRota('documento/' + i.id, 'hoje/documentos', { titulo: tituloDocumento(i.titulo),
      apoio: [formatoLegivel(i.formato), i.data ? 'chegou em ' + dataLegivel(i.data) : ''].filter(Boolean).join(' · '),
      corpo: corpoHoje(
        foto ? el('a', { href: arquivo, class: 'hj-foto' }, el('img', { src: arquivo, alt: 'Foto guardada do documento', loading: 'lazy' })) : null,
        semArquivo ? el('p', { class: 'info' }, 'O arquivo não foi guardado.' + (i.resumo ? ' Abaixo, o que a ponte leu.' : '')) : null,
        i.nota && !tecnica ? el('p', { class: 'info' }, i.nota) : null,
        paresHoje([['Tipo', categorias[i.categoria] || tipos[i.tipo]], ['Origem', origens[i.origem]], ['Situação', maiuscula(ROTULO_TAREFA[i.situacao] || i.situacao || '')],
          ['Valor', numeroDisponivel(i.total) ? reais(i.total) : ''], ['Chegou', i.copias > 1 ? quantidade(i.copias, 'vez', 'vezes') + '; mostro só o mais recente' : '']]),
        i.resumo ? el('div', {}, el('p', { class: 'cap' }, 'O que a ponte leu'), el('p', { class: 'quebra msg' }, i.resumo)) : null),
      acoes: [
        ...(i.gastos || []).slice(0, 1).map((g) => atalho('dinheiro/gastos/' + g.id, 'Ver o gasto', 'btn-principal')),
        i.pedido ? atalho('casa/carrinho/' + i.pedido.id, 'Ver o pedido ' + i.pedido.numero, 'btn-principal') : null,
        i.original ? el('a', { class: 'btn-secundario', href: arquivo }, 'Abrir o arquivo') : null,
        ...(i.arquivos || []).map((f) => el('a', { class: 'btn-secundario', href: '/api/documentos/relatorio?n=' + encodeURIComponent(i.n) + '&formato=' + f }, 'Baixar ' + f.toUpperCase())),
        menuMaisLinha('Mais ações', (i.gastos || []).slice(1).map((g) => atalho('dinheiro/gastos/' + g.id, 'Ver o gasto · ' + (g.categoria || 'outro'), 'item-menu')))].filter(Boolean) });
  }
  const ultimo = todos.find((i) => /^\d{4}-\d{2}-\d{2}/.test(String(i.data || '')));
  for (const [dia, itens] of grupos) cabecas.get(dia).parentNode.append(el('div', { class: 'block hj-docs' }, itens.map((l) => l.no)));
  return el('div', { class: 'hoje-f11 hj-documentos' },
    // com um documento aberto o servidor manda só ele: a contagem da lista não aparece para não dizer "1 documento"
    el('div', { class: 'head' }, cabecalho('Documentos', todos.length && !id ? quantidade(todos.length, 'documento', 'documentos') + (ultimo ? ' · o último chegou em ' + diaMesDeIso(ultimo.data) : '') : ''),
      todos.length ? el('div', { class: 'busca-doc' }, busca) : null),
    id && !aberto ? el('p', { class: 'info' }, 'Este documento saiu do catálogo.') : null,
    chips.length ? el('div', { class: 'hj-chips', role: 'group', 'aria-label': 'Tipo de documento' }, chips.map((c) => c.b)) : null, painelFiltros, resultado,
    todos.length ? [[...cabecas.values()].map((c) => c.parentNode), semResultado].flat() :
      el('div', { class: 'block hj-vazio' }, iconeHoje('arquivo'), el('p', {}, 'Nenhum documento ainda.'), el('p', { class: 'suave' }, 'Mande uma foto ou um PDF para a ponte no WhatsApp e ele aparece aqui.')));
}

// ---------- Tarefas ----------
const quandoTarefa = (t, v) => (t.semHora ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : quandoLeitura(v));
const RESPONSAVEIS = { dono: 'Você', robo: 'A ponte', ia: 'Uma IA' };
const SITUACAO_TAREFA = { rodando: 'Fazendo agora', andamento: '', agendado: '', debate: 'Falta decidir', pronta: 'Pronta para conferir', retomavel: 'Dá para retomar', atrasado: 'Atrasado' };
const ICONE_TAREFA = { Compras: 'caixa', Encomendas: 'caixa', Agenda: 'agenda', Contas: 'dinheiro', Pesquisa: 'relatorio', 'Pesquisa privada': 'relatorio', Atendimento: 'conversa', WhatsApp: 'conversa', Melhoria: 'ferramenta' };
const ABRIR_TAREFA = { Compras: 'Abrir o pedido', Encomendas: 'Abrir a encomenda', Agenda: 'Abrir na agenda', Contas: 'Abrir a conta', Atendimento: 'Abrir o atendimento', Melhoria: 'Abrir a mudança' };
/** O pedido de loja por trás da tarefa, quando a Casa já o conhece (mesmo id de registro): traz loja, produto e datas. */
const compraDaTarefa = (t, d) => (t.origem === 'Compras' ? (d.dia?.entregas?.lista || []).find((e) => e.id === t.id) || null : null);
/** Nome e linha de apoio em palavras de gente. Só usa o que os dados trazem: sem produto conhecido, diz a loja, a data e o final do número. */
function textoDaTarefa(t, d) {
  const compra = compraDaTarefa(t, d), bruto = String(t.titulo || '').trim();
  if (compra) {
    const loja = compra.lojaNome || nomeLoja(compra.loja), prazo = compra.prazo ? (t.situacao === 'atrasado' ? 'era para ' : 'chega até ') + diaMesDeIso(compra.prazo) : '';
    return { nome: compra.nome ? maiuscula(compra.nome) : 'Compra ' + (loja === 'Mercado Livre' ? 'no ' : 'na ') + loja,
      apoio: [compra.nome ? loja : '', prazo || (compra.pedidoEm ? 'pedido em ' + diaMesDeIso(chaveDiaAgenda(new Date(compra.pedidoEm))) : ''), !compra.nome && compra.numero ? 'final ' + String(compra.numero).slice(-4) : ''].filter(Boolean).join(' · ') };
  }
  if (t.origem === 'WhatsApp') {
    const tipo = bruto.replace(new RegExp('\\s*' + String(t.id).replace(/\W/g, '') + '$'), '');
    return { nome: !tipo || tipo === 'Pedido' ? 'Pedido pelo WhatsApp' : tipo, apoio: [t.autorizacoesPendentes && t.prazo ? 'responda até ' + quandoTarefa(t, t.prazo) : t.em ? quandoTarefa(t, t.em) : '', t.canal].filter(Boolean).join(' · ') };
  }
  if (t.origem === 'Compras') return { nome: /^Revisar compra /.test(bruto) ? 'Revisar uma compra' : 'Compra em uma loja', apoio: /^Pedido /.test(bruto) ? 'final ' + bruto.slice(-4) : t.em ? quandoTarefa(t, t.em) : '' };
  const prazo = t.prazo ? (t.origem === 'Contas' ? (t.prazo < Date.now() ? 'venceu em ' : 'vence em ') + diaMesDeIso(chaveDiaAgenda(new Date(t.prazo))) : 'até ' + quandoTarefa(t, t.prazo)) : '';
  return { nome: bruto || 'Pedido', apoio: [t.origem === 'Agenda' ? 'Mensagem agendada' : /^Pesquisa/.test(t.origem || '') ? 'Pesquisa' : t.origem, t.canal, prazo].filter(Boolean).join(' · ') };
}
/** Situação curta: cor só para o que venceu ou espera o seu ok; o resto é texto cinza, e "em andamento" nem aparece. */
function situacaoDaTarefa(t) {
  if (t.cancelamentoPendente) return 'Cancelando';
  if (t.autorizacoesPendentes) return selo('Espera seu ok', 'aviso');
  if (t.situacao === 'atrasado') return selo('Atrasado', 'aviso');
  return SITUACAO_TAREFA[t.situacao] ?? ROTULO_TAREFA[t.situacao] ?? t.situacao ?? '';
}
const cancelarTarefa = (t) => (t?.cancelavel ? botao('Cancelar pedido', { id: t.id }, { rota: '/api/tarefas/cancelar', classe: 'btn-link hj-perigo', aoDar: fecharJanelaAberta, pergunta: 'Cancelar o pedido “' + (t.titulo || 'sem título') + '”?' }) : null);

/** Janela da tarefa: situação, quem cuida, prazo, o que vem a seguir, o andamento e as autorizações ligadas a ela. */
function opcoesTarefa(d, id, t) {
  const ligadas = (d.autorizacoes || []).filter((a) => a.pedido === id || a.confirmacao === id), eventos = t?.eventos || [];
  const { nome, apoio } = t ? textoDaTarefa(t, d) : { nome: 'Pedido', apoio: '' }, numero = compraDaTarefa(t || {}, d)?.numero || (/^[WP]\d+$/.test(id) ? id : '');
  const passo = (texto, quando) => el('div', { class: 'hj-evento' }, el('span', {}, texto), el('span', { class: 'suave' }, quando));
  return { titulo: nome, apoio, corpo: corpoHoje(
    t ? paresHoje([['Situação', t.cancelamentoPendente ? 'Cancelamento solicitado' : ROTULO_TAREFA[t.situacao] || t.situacao], ['Quem cuida', RESPONSAVEIS[t.responsavel]], ['Canal', t.canal], ['Prazo', t.prazo ? quandoTarefa(t, t.prazo) : ''], ['Número', numero ? String(numero) : ''],
      ['Autorizações', t.autorizacoesPendentes ? quantidade(t.autorizacoesPendentes, 'pendente', 'pendentes') + ' · a primeira vence ' + quandoLeitura(t.prazoAutorizacao) : ''], ['Dá para recuperar até', t.recuperavelAte != null ? quandoLeitura(t.recuperavelAte) : ''],
      ['Primeira resposta', t.primeiraRespostaEm ? quandoLeitura(t.primeiraRespostaEm) : '']]) : el('p', { class: 'info' }, 'O pedido saiu da lista de tarefas recentes.'),
    t?.proximo ? el('p', { class: 'info' }, t.proximo) : null,
    eventos.length ? el('div', {}, el('h3', { class: 'hj-titulo-janela' }, 'Andamento'), eventos.map((e) => passo(ETAPAS_PEDIDO[e.etapa] || ROTULO_TAREFA[e.etapa] || e.etapa, [e.modelo, e.acao?.replaceAll('_', ' '), quandoLeitura(e.em)].filter(Boolean).join(' · ')))) : null,
    ligadas.length ? el('div', {}, el('h3', { class: 'hj-titulo-janela' }, 'Autorizações vinculadas'), ligadas.map((i) => el('div', {}, passo(maiuscula(i.tipo?.replaceAll('_', ' ') || 'Autorização'), [i.situacao, quandoLeitura(i.atualizada)].filter(Boolean).join(' · ')),
      i.confirmacao && i.confirmacao !== id ? atalho('hoje/tarefas/' + i.confirmacao, 'Abrir a confirmação', 'btn-link') : i.pedido && i.pedido !== id ? atalho('hoje/tarefas/' + i.pedido, 'Abrir o pedido', 'btn-link') : null))) : null),
  acoes: [t?.destino && t.destino !== 'hoje/tarefas/' + id ? atalho(t.destino, ABRIR_TAREFA[t.origem] || 'Abrir registro', 'btn-principal') : null, cancelarTarefa(t)].filter(Boolean) };
}
/** Só o que está aberto, em grupos por quem age. Os lembretes já têm a Agenda: aqui viram uma linha só. */
function abaTarefas(d, id) {
  const abertas = (d.tarefas || []).filter((t) => t.ativo), lembretes = abertas.filter((t) => t.origem === 'Agenda' && t.situacao === 'agendado'), outras = abertas.filter((t) => !lembretes.includes(t));
  if (id) janelaDaRota('tarefa/' + id, 'hoje/tarefas', opcoesTarefa(d, id, (d.tarefas || []).find((t) => t.id === id)));
  const linha = (t) => {
    const { nome, apoio } = textoDaTarefa(t, d), comEndereco = /^[WP][1-9]\d*$/.test(t.id);
    return linhaHoje({ marca: iconeHoje(ICONE_TAREFA[t.origem] || 'arquivo'), nome, apoio, lado: situacaoDaTarefa(t) || null, foco: 'tarefa-' + t.id,
      ...(comEndereco ? { href: 'hoje/tarefas/' + t.id } : { aoAbrir: () => abrirJanelaHoje(opcoesTarefa(d, t.id, t)) }) });
  };
  const grupo = (titulo, linhas, vazioTexto = '', n = linhas.length) => (linhas.length || vazioTexto ? el('div', { class: 'block' }, el('div', { class: 'bhead' }, el('h3', {}, titulo, n ? el('span', { class: 'count' }, n) : null)), linhas.length ? linhas : el('p', { class: 'empty' }, vazioTexto)) : null);
  const de = (quem) => outras.filter((t) => (['dono', 'ia'].includes(t.responsavel) ? t.responsavel : 'robo') === quem).map(linha);
  const suas = de('dono'), daPonte = de('robo'), daIa = de('ia'), primeiro = [...lembretes].sort((a, b) => (a.prazo || 0) - (b.prazo || 0))[0];
  if (primeiro) daPonte.push(linhaHoje({ marca: iconeHoje('agenda'), nome: quantidade(lembretes.length, 'lembrete na Agenda', 'lembretes na Agenda'), apoio: 'próximo: ' + primeiro.titulo + (primeiro.prazo ? ' · ' + quandoTarefa(primeiro, primeiro.prazo) : ''), href: 'hoje/agenda' }));
  const pendentes = (d.autorizacoes || []).filter((a) => a.situacao === 'pendente').length;
  const maisTarefas = el('div', { class: 'block hj-por-ultimo' }, linhaHoje({ marca: iconeHoje('chave'), nome: 'Autorizações', apoio: pendentes ? pendentes + ' esperando seu ok' : '', href: 'robo/autorizacoes' }),
    linhaHoje({ marca: iconeHoje('relogio'), nome: 'Histórico', apoio: 'tarefas encerradas e o que a ponte já fez', href: 'robo/historico' }));
  return el('div', { class: 'hoje-f11 hj-tarefas' }, el('div', { class: 'head' }, cabecalho('Tarefas', abertas.length ? abertas.length + ' em aberto' + (suas.length ? ' · ' + suas.length + ' esperando você' : '') : 'Nada em andamento agora')),
    abertas.length ? el('div', { class: 'hj-colunas hj-meio' }, el('div', { class: 'hj-coluna' }, grupo('Esperando você', suas, 'Nada depende de você agora.'), maisTarefas),
      el('div', { class: 'hj-coluna' }, grupo('A ponte está cuidando', daPonte, daIa.length ? '' : 'Nada em andamento.', daPonte.length + Math.max(0, lembretes.length - 1)), grupo('Uma IA está fazendo', daIa)))
      : el('div', { class: 'block hj-vazio' }, iconeHoje('feito'), el('p', {}, 'Nenhuma tarefa aberta.'), el('p', { class: 'suave' }, 'O que você pedir pelo WhatsApp aparece aqui enquanto estiver sendo feito.')),
    abertas.length ? null : maisTarefas);
}
