'use strict';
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
    el('button', { type: 'button', class: 'btn-secundario', onclick: () => mudar(-1) }, 'Anterior'),
    el('strong', { role: 'status' }, maiuscula(rotulo)),
    el('button', { type: 'button', class: 'btn-secundario', onclick: () => mudar(1) }, 'Próximo'),
    el('button', { type: 'button', class: 'btn-secundario', onclick: () => { calendarioAgenda.data = null; desenhar(); } }, 'Hoje')),
  porDia.size ? [...porDia].map(([dia, registros]) => el('section', {},
    el('h3', {}, maiuscula(new Date(dia + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))),
    el('div', { class: 'block' }, registros.map(exibir)))) : vazio('Nenhum compromisso no período.')];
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
      el('label', {}, 'Repetição', repete)],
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
const diaCurtoAgenda = (dia) => { const d = new Date(dia + 'T12:00:00'); return Number.isFinite(d.getTime()) ? maiuscula(d.toLocaleDateString('pt-BR', { weekday: 'long' })) + ', ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : 'Sem data'; };

/** "Feito" (pequeno, à direita) e as ações que cancelam (vão para o "⋯", em vermelho, com confirmação). `naJanela`: fecha a janela depois de dar certo. */
function acoesAgenda(i, erro, naJanela = false) {
  const acao = { id: i.id, revisao: i.revisao }, aoDar = naJanela ? fecharJanelaAberta : null;
  if (i.previsao) return { feito: null, cancelar: null };
  if (i.tipo === 'lembrete') return {
    feito: botao('Feito', { acao: 'agendaFeito', ...acao }, { rota: '/api/agenda', classe: 'btn-secundario', aoDar, rotuloLongo: 'Marcar “' + i.texto + '” como feito' }),
    cancelar: botao('Cancelar lembrete', { acao: 'agendaCancelar', ...acao }, { rota: '/api/agenda', classe: 'item-menu red', aoDar, pergunta: 'Cancelar o lembrete “' + i.texto + '”?' }) };
  if (i.tipo === 'agendada' && i.situacao !== 'enviando') return { feito: null,
    cancelar: botao(i.situacao ? 'Encerrar acompanhamento' : 'Cancelar agendamento', { acao: 'agendaRetirarEnvio', ...acao }, { rota: '/api/agenda', classe: 'item-menu red', aoDar, extra: { disabled: erro },
      pergunta: i.situacao ? 'Encerrar o acompanhamento desta mensagem?' : 'Cancelar este agendamento de envio?' }) };
  return { feito: null, cancelar: null };
}
const GOOGLE_AGENDA = () => el('span', { class: 'g', title: 'Também está no Google Agenda', 'aria-label': 'Também está no Google Agenda' }, 'G');

function linhaAgenda(i, erro, { comData = false } = {}) {
  const hora = i.tipo === 'lembrete' || i.tipo === 'agendada' ? i.hora || '' : '';
  const meta = [hora, ROTULOS_AGENDA[i.tipo] || 'Compromisso', comData && i.dia ? i.dia.split('-').reverse().join('/') : '', i.local, i.repete ? REPETICOES[i.repete] || 'Repete' : ''].filter(Boolean).join(' · ');
  const { feito, cancelar } = acoesAgenda(i, erro);
  return linhaItem({ nome: i.texto, apoio: [i.google ? GOOGLE_AGENDA() : null, meta], href: 'hoje/agenda/' + i.id,
    selo: i.situacao ? selo(ESTADOS_ENVIO_AGENDA[i.situacao] || i.situacao, 'aviso') : null, acao: [feito, menuMaisLinha('Mais ações de ' + i.texto, cancelar)] });
}

/** Janela do compromisso (abre pelo endereço #hoje/agenda/<id>): dia, horário e repetição; "Feito" e o "⋯" com Cancelar. */
function janelaCompromisso(i, erro) {
  const { feito, cancelar } = acoesAgenda(i, erro, true);
  const sub = [ROTULOS_AGENDA[i.tipo] || 'Compromisso', i.google ? 'também no Google Agenda' : ''].filter(Boolean).join(' · ');
  const quando = [i.dia ? i.dia.split('-').reverse().join('/') : 'Data indisponível', i.hora, i.local, i.repete ? REPETICOES[i.repete] : ''].filter(Boolean).join(' · ');
  const campos = i.tipo === 'lembrete' && !i.previsao ? camposLembrete(i, fecharJanelaAberta) : null;
  return janelaDaRota('agenda/' + i.id, 'hoje/agenda', { titulo: i.texto, apoio: sub,
    corpo: corpoHoje(campos ? campos.campos : el('p', { class: 'info' }, quando + (i.previsao ? ' · lembrete recorrente: edite pelo registro original.' : ''))),
    acoes: [campos?.salvar, feito, menuMaisLinha('Mais ações', cancelar)].filter(Boolean) });
}

function abaAgenda(id) {
  const { itens, erro } = agendaPainel;
  const cabecaAgenda = (sub, acao) => el('div', { class: 'head' }, cabecalho('Agenda', sub), acao);
  const retry = el('button', { type: 'button', class: 'btn-secundario', onclick: () => carregarAgenda() }, 'Tentar novamente');
  if (!itens) return el('div', { class: 'hoje-f11' }, cabecaAgenda(''), erro ? el('div', { class: 'block' }, el('p', { class: 'empty' }, 'Não consegui carregar a agenda.'), el('div', { class: 'acoes-janela' }, retry)) :
    el('p', { class: 'suave', role: 'status' }, 'Carregando agenda…'));
  const ordenados = [...itens].sort((a, b) => String(a.dia).localeCompare(String(b.dia)) || String(a.hora || '').localeCompare(String(b.hora || '')));
  const selecionado = id ? ordenados.find((i) => String(i.id) === id && !i.previsao) || ordenados.find((i) => String(i.id) === id) : null;
  const aviso = erro ? el('div', { class: 'block' }, el('p', { class: 'empty' }, 'Não consegui atualizar a agenda. Os registros abaixo são da última leitura.'), el('div', { class: 'acoes-janela' }, retry)) : null;
  const ausente = id && !selecionado ? el('p', { class: 'info' }, 'Este compromisso saiu da agenda ou já foi concluído.') : null;
  const abrirNovo = () => {
    const novo = camposLembrete(null, fecharJanelaAberta);
    abrirJanelaDetalhe({ titulo: 'Novo lembrete', apoio: 'o ponto de partida é hoje; mude o dia se precisar', corpo: corpoHoje(novo.campos), acoes: [novo.salvar] });
  };
  const modos = el('div', { class: 'seg', role: 'group', 'aria-label': 'Vista da agenda' },
    ...[['lista', 'Lista'], ['semana', 'Semana'], ['mes', 'Mês']].map(([modo, rotulo]) => el('button', {
      type: 'button', class: calendarioAgenda.modo === modo ? 'on' : '', 'aria-pressed': String(calendarioAgenda.modo === modo),
      onclick: () => { calendarioAgenda.modo = modo; redesenharAgenda(); },
    }, rotulo)));
  let corpo;
  if (calendarioAgenda.modo !== 'lista') corpo = visaoCalendario(ordenados, (i) => linhaAgenda(i, erro));
  else if (ordenados.length > 10) { // com poucos compromissos a busca só atrapalha: ela volta quando a lista cresce
    const linhas = ordenados.map((i) => ({ termo: [i.texto, i.local, i.dia, ROTULOS_AGENDA[i.tipo]].filter(Boolean).join(' '), tipo: i.tipo, no: linhaAgenda(i, erro, { comData: true }) }));
    corpo = filtravel('agenda', 'Buscar por assunto, data ou local', [['', 'Todos os tipos'], ...Object.entries(ROTULOS_AGENDA)], linhas, 'block', 'Nenhum compromisso marcado.', 'Nenhum compromisso corresponde aos filtros.');
  } else if (!ordenados.length) corpo = el('p', { class: 'empty' }, 'Nenhum compromisso marcado.');
  else {
    const dias = new Map();
    for (const i of ordenados) { if (!dias.has(i.dia)) dias.set(i.dia, []); dias.get(i.dia).push(i); }
    corpo = el('div', { class: 'block' }, [...dias].map(([dia, registros]) => [el('div', { class: 'daylab' }, diaCurtoAgenda(dia)), registros.map((i) => linhaAgenda(i, erro))]).flat(Infinity));
  }
  const futuros = ordenados.filter((i) => !i.previsao).length;
  if (selecionado) janelaCompromisso(selecionado, erro);
  return el('div', { class: 'hoje-f11' },
    cabecaAgenda(quantidade(futuros, 'compromisso', 'compromissos'), el('button', { type: 'button', class: 'btn-principal', 'data-foco': 'agenda-novo-abrir', onclick: abrirNovo }, '+ Novo lembrete')),
    aviso, ausente, modos, corpo,
    el('p', { class: 'foot' }, 'Toque num compromisso para mudar o dia, o horário ou a repetição.'));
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
  const categorias = { 'nota-fiscal': 'Nota fiscal', boleto: 'Boleto', fatura: 'Fatura', comprovante: 'Comprovante', contrato: 'Contrato', relatorio: 'Relatório de pesquisa', pagamento: 'Pagamentos', saude: 'Saúde', pessoal: 'Documento pessoal', casa: 'Casa' };
  const origens = { 'leitura-whatsapp': 'Lido do WhatsApp', gastos: 'Gastos e notas', pesquisa: 'Pesquisa' };
  const todos = [...(d.documentos?.itens || [])].sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')));
  // A mesma observação em vários documentos aparece uma vez, no topo; só a que difere fica na janela do documento.
  const contagemNotas = new Map();
  for (const i of todos) if (i.nota) contagemNotas.set(i.nota, (contagemNotas.get(i.nota) || 0) + 1);
  const [notaComum, vezesNota] = [...contagemNotas].sort((a, b) => b[1] - a[1])[0] || ['', 0];
  const comum = vezesNota > 1 ? notaComum : '';
  const iconeDoc = (i) => (String(i.formato || '').startsWith('image/') ? '🖼' : '📄');
  const metaDoc = (i) => [formatoLegivel(i.formato), categorias[i.categoria] || tipos[i.tipo], i.copias > 1 ? 'chegou ' + quantidade(i.copias, 'vez', 'vezes') : ''].filter(Boolean).join(' · ');
  const termoDe = (i) => [i.titulo, i.tipo, i.categoria, categorias[i.categoria], origens[i.origem], i.formato, i.situacao, i.data].filter(Boolean).join(' ');
  const linhas = todos.map((i) => ({ i, dia: String(i.data || '').slice(0, 10), termo: termoDe(i),
    no: linhaItem({ nome: tituloDocumento(i.titulo), apoio: metaDoc(i) + (i.original ? ' · 📎' : ''), href: 'hoje/documentos/' + i.id }) }));
  for (const l of linhas) l.no.setAttribute('data-documento', l.i.id);
  // ---- um grupo por dia de chegada; a busca (e, com mais de 30, "Filtrar") só escondem linhas ----
  const grupos = new Map();
  for (const l of linhas) { if (!grupos.has(l.dia)) grupos.set(l.dia, []); grupos.get(l.dia).push(l); }
  const rotuloDia = (dia, n) => (/^\d{4}-\d{2}-\d{2}$/.test(dia) ? diaCurtoAgenda(dia) : 'Sem data') + ' · ' + n;
  const cabecas = new Map([...grupos].map(([dia, itens]) => [dia, el('div', { class: 'daylab' })]));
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
      const ok = itens.filter((l) => combinaBusca(l.termo, termo) && filtros.every(({ s, valorDe }) => !s.value || valorDe(l.i) === s.value) &&
        (!desde?.value || (!!l.dia && l.dia >= desde.value)) && (!ate?.value || (!!l.dia && l.dia <= ate.value)));
      for (const l of itens) l.no.hidden = !ok.includes(l);
      cabecas.get(dia).hidden = !ok.length;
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
    const i = aberto, kv = (r, v) => v ? el('div', { class: 'kv' }, el('span', {}, r), el('span', {}, v)) : null;
    janelaDaRota('documento/' + i.id, 'hoje/documentos', { titulo: tituloDocumento(i.titulo),
      apoio: [formatoLegivel(i.formato), i.data ? 'chegou em ' + dataLegivel(i.data) : ''].filter(Boolean).join(' · '),
      corpo: corpoHoje(
        i.original ? null : el('p', { class: 'info' }, 'O arquivo não foi guardado. Abaixo, o que a ponte leu.'),
        i.nota && i.nota !== comum ? el('p', { class: 'info' }, i.nota) : null,
        el('div', {}, kv('Tipo', categorias[i.categoria] || tipos[i.tipo]), kv('Origem', origens[i.origem]), kv('Situação', ROTULO_TAREFA[i.situacao] || i.situacao),
          kv('Valor', numeroDisponivel(i.total) ? reais(i.total) : ''), kv('Chegou', i.copias > 1 ? quantidade(i.copias, 'vez', 'vezes') + '; mostro só o mais recente' : '')),
        i.resumo ? el('div', {}, el('p', { class: 'cap' }, 'O que a ponte leu'), el('p', { class: 'quebra msg' }, i.resumo)) : null),
      acoes: [
        ...(i.gastos || []).slice(0, 1).map((g) => atalho('dinheiro/gastos/' + g.id, 'Ver o gasto', 'btn-principal')),
        i.pedido ? atalho('casa/carrinho/' + i.pedido.id, 'Ver o pedido ' + i.pedido.numero, 'btn-principal') : null,
        i.original ? el('a', { class: 'btn-secundario', href: '/api/documentos/original?id=' + encodeURIComponent(i.id) }, 'Abrir o arquivo') : null,
        ...(i.arquivos || []).map((f) => el('a', { class: 'btn-secundario', href: '/api/documentos/relatorio?n=' + encodeURIComponent(i.n) + '&formato=' + f }, 'Baixar ' + f.toUpperCase())),
        menuMaisLinha('Mais ações', (i.gastos || []).slice(1).map((g) => atalho('dinheiro/gastos/' + g.id, 'Ver o gasto · ' + (g.categoria || 'outro'), 'item-menu')))].filter(Boolean) });
  }
  const ultimo = todos.find((i) => /^\d{4}-\d{2}-\d{2}/.test(String(i.data || '')));
  return el('div', { class: 'hoje-f11' },
    el('div', { class: 'head' }, cabecalho('Documentos', todos.length ? quantidade(todos.length, 'documento', 'documentos') + (ultimo ? ' · o último chegou em ' + diaMesDeIso(ultimo.data) : '') : ''),
      todos.length ? el('div', { class: 'busca-doc' }, busca) : null),
    id && !aberto ? el('p', { class: 'info' }, 'Este documento saiu do catálogo.') : null,
    comum ? el('p', { class: 'info' }, 'ⓘ ' + comum) : null, painelFiltros, resultado,
    todos.length ? el('div', { class: 'block' }, [...grupos].map(([dia, itens]) => [cabecas.get(dia), itens.map((l) => l.no)]).flat(Infinity), semResultado) :
      el('p', { class: 'empty' }, 'Nenhum documento catalogado.'));
}
function detalheDoPedido(d, id) {
  const pedido = (d.tarefas || []).find((t) => t.id === id);
  const autorizacoes = (d.autorizacoes || []).filter((a) => a.pedido === id || a.confirmacao === id);
  const cancelar = pedido?.cancelavel ? botao('Cancelar pedido', { id }, { rota: '/api/tarefas/cancelar',
    pergunta: 'Cancelar o pedido “' + (pedido.titulo || 'sem título') + '”?' }) : null;
  const eventos = pedido?.eventos || [];
  return [cabecalho(pedido?.titulo || 'Pedido'), atalho('hoje/tarefas', 'Todas as tarefas ›', 'btn-link'),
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
        i.confirmacao && i.confirmacao !== id ? atalho('hoje/tarefas/' + i.confirmacao, 'Abrir a confirmação') :
          i.pedido && i.pedido !== id ? atalho('hoje/tarefas/' + i.pedido, 'Abrir o pedido') : null)))) : null];
}

const RESPONSAVEIS = { dono: 'Você decide', robo: 'A Ponte cuida', ia: 'Uma IA está desenvolvendo', ninguem: '' };
/** Só o que está aberto: nome do pedido, situação em português e o que vem a seguir. Nenhum código aparece (o histórico fica em Robô › Atividade). */
const quandoTarefa = (t, v) => (t.semHora ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : quandoLeitura(v));
function abaTarefas(d, id) {
  if (id) return detalheDoPedido(d, id);
  const abertas = (d.tarefas || []).filter((t) => t.ativo);
  const linhas = abertas.map((t) => {
    const situacao = t.cancelamentoPendente ? 'Cancelamento solicitado' : ROTULO_TAREFA[t.situacao] || t.situacao;
    const meta = [t.canal, RESPONSAVEIS[t.responsavel], t.prazo ? 'Prazo ' + quandoTarefa(t, t.prazo) : '', t.autorizacoesPendentes ? quantidade(t.autorizacoesPendentes, 'autorização pendente', 'autorizações pendentes') : '', t.proximo].filter(Boolean).join(' · ');
    const mais = menuMaisLinha('Mais ações de ' + (t.titulo || 'tarefa'), t.destino ? atalho(t.destino, 'Abrir registro', 'item-menu') : null,
      t.cancelavel ? botao('Cancelar pedido', { id: t.id }, { rota: '/api/tarefas/cancelar', classe: 'item-menu red', pergunta: 'Cancelar o pedido “' + (t.titulo || 'sem título') + '”?' }) : null);
    return linhaItem({ nome: t.titulo || 'Pedido', apoio: meta || (t.em ? quandoTarefa(t, t.em) : ''), href: 'hoje/tarefas/' + t.id, selo: selo(situacao, 'aviso'), acao: mais });
  });
  return el('div', { class: 'hoje-f11' }, el('div', { class: 'head' }, cabecalho('Tarefas em andamento', abertas.length ? quantidade(abertas.length, 'pedido aberto', 'pedidos abertos') : 'Nada em andamento agora'),
      atalho('robo/historico', 'Histórico e tarefas encerradas ›', 'btn-link')),
    abertas.length ? el('div', { class: 'block' }, linhas) : el('p', { class: 'empty' }, 'Nenhuma tarefa aberta.'),
    el('p', { class: 'foot' }, atalho('robo/autorizacoes', 'Ver autorizações ›', 'btn-link')));
}
