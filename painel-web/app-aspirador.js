'use strict';
// ---------- tela ----------
let buscaAtual = null, logo = null, ultimaLeitura = null, leituraCompletaEm = 0, falhaLeitura = false, registro = null;
let consultaEmVoo = '', repetirLeitura = false, leituraParcial = null;
let telaAtual = '';

// ---------- Estados comuns (f11-6): componentes reutilizáveis pelas outras abas ----------
// estadoCarregando({titulo, linhas})            bloco com linhas cinza, já na altura certa (no lugar de "Consultando registros…")
// estadoVazio(texto, {ok, acao})                uma frase que diz o que significa e, se houver, o que fazer
// seloNaoAtualizou({em, aoTentar})              selo âmbar ao lado de "Atualizado às": "▲ não atualizou às 18:10" + "Tentar de novo"
// avisoFonteComProblema({texto, rotulo, destino}) linha âmbar dentro do bloco que depende da fonte, com link "Ver no Robô ›"
// faixaSemConexao({desde, dadosDe, aoTentar})   faixa vermelha; apaga os botões que mudam dados (classe sem-conexao no body)
// removerSemConexao()                           tira a faixa e liga os botões de novo
// confirmacaoAcao({id, titulo, texto, rotulo, perigo, aoConfirmar, aoCancelar, foco})  "Apagar a conta X?" com o botão dizendo o que faz
// avisarFeito(texto, aoDesfazer)                aviso curto "✓ texto" com "Desfazer" por alguns segundos
// horaCurta(em) / diaCurto(em)                  "18:05" e "hoje" / "ontem" / "20/12"
const horaCurta = (em) => { if (!em) return ''; const n = Number(em), d = new Date(Number.isFinite(n) && n > 0 ? n : em); return Number.isFinite(d.getTime()) ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; };
function diaCurto(em) {
  if (!em) return '';
  const n = Number(em), d = new Date(Number.isFinite(n) && n > 0 ? n : em);
  if (!Number.isFinite(d.getTime())) return '';
  const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), dif = Math.round((dia(new Date()) - dia(d)) / 86400000);
  return dif === 0 ? 'hoje' : dif === 1 ? 'ontem' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
function estadoCarregando({ titulo = '', linhas = 3 } = {}) {
  const linha = () => el('div', { class: 'esq-linha' }, el('span', { class: 'esqueleto esq-icone' }),
    el('div', { class: 'esq-textos' }, el('span', { class: 'esqueleto', style: 'width:62%' }), el('span', { class: 'esqueleto', style: 'width:36%' })), el('span', { class: 'esqueleto esq-valor' }));
  return el('section', { class: 'cartao estado-carregando', role: 'status', 'aria-busy': 'true', 'aria-label': titulo ? 'Carregando ' + titulo : 'Carregando' },
    titulo ? el('div', { class: 'linha esq-cabeca' }, el('h2', {}, titulo), el('span', { class: 'esqueleto esq-valor' })) : null,
    Array.from({ length: linhas }, linha));
}
function estadoVazio(texto, { ok = false, acao = null } = {}) {
  return el('div', { class: 'estado-vazio', role: 'status' }, ok ? el('span', { class: 'estado-vazio-ok', 'aria-hidden': 'true' }, '✓') : null, el('span', {}, texto), acao);
}
function seloNaoAtualizou({ em, aoTentar = null } = {}) {
  const h = horaCurta(em);
  return el('span', { class: 'estado-nao-atualizou', role: 'status' }, el('span', { class: 'selo-aviso' }, '▲ não atualizou' + (h ? ' às ' + h : '')),
    aoTentar ? el('button', { type: 'button', class: 'link-botao', onclick: aoTentar }, 'Tentar de novo') : null);
}
function avisoFonteComProblema({ texto, rotulo = 'Ver no Robô', destino = 'robo' } = {}) {
  return el('div', { class: 'estado-fonte', role: 'status' }, el('span', {}, '▲ ' + texto), destino ? atalho(destino, rotulo + ' ›', 'link-botao') : null);
}
function faixaSemConexao({ desde, dadosDe, aoTentar = null } = {}) {
  document.body.classList.add('sem-conexao');
  const d = horaCurta(desde), l = horaCurta(dadosDe);
  return el('div', { class: 'estado-sem-conexao', role: 'alert' }, el('span', {}, '● Sem conexão' + (d ? ' desde ' + d : '') + (l ? ' — mostrando os dados das ' + l : '')),
    aoTentar ? el('button', { type: 'button', class: 'link-botao', onclick: aoTentar }, 'Tentar agora') : null);
}
const removerSemConexao = () => document.body.classList.remove('sem-conexao');
/** Confirmação só para o que apaga ou mexe no robô. O botão diz o que faz ("Apagar", "Reiniciar"), nunca só "Ok". */
function confirmacaoAcao({ id = 'confirma', titulo, texto = '', rotulo, perigo = false, aoConfirmar, aoCancelar, foco = 'confirmar', desabilitado = false } = {}) {
  return el('div', { class: 'estado-confirma' + (perigo ? ' perigo' : ''), role: 'alertdialog', 'aria-labelledby': id + '-t' },
    el('h3', { id: id + '-t', class: 'nome' }, titulo), texto ? el('p', { class: 'suave' }, texto) : null,
    el('div', { class: 'botoes' },
      el('button', { type: 'button', 'data-foco': foco + '-cancelar', onclick: aoCancelar }, 'Cancelar'),
      el('button', { type: 'button', class: perigo ? 'perigo' : 'on', 'data-acao': true, 'aria-disabled': String(desabilitado), 'data-foco': foco, onclick: aoConfirmar }, rotulo)));
}
function avisarFeito(texto, aoDesfazer = null, ms = 6000) {
  clearTimeout(sumir);
  recado.className = 'ver feito';
  recado.replaceChildren(el('span', { class: 'feito-marca', 'aria-hidden': 'true' }, '✓'), el('span', { class: 'feito-texto' }, texto),
    aoDesfazer ? el('button', { type: 'button', class: 'link-botao', onclick: () => { clearTimeout(sumir); recado.className = ''; recado.textContent = ''; aoDesfazer(); } }, 'Desfazer') : null);
  sumir = setTimeout(() => { recado.className = ''; recado.textContent = ''; }, ms);
}
// ---------- Aspirador: o mesmo robô dos comandos "aspirador ..." do WhatsApp (robo-aspirador.js) ----------
// O estado só é lido do robô ao abrir a aba e no botão "Ler estado agora" (o robô aceita uma conexão por vez e o programa
// do notebook pode estar usando). O andamento do plano vem da ponte, sem falar com o robô. Nada é repetido sozinho.
const ASP_SUCCAO = [['baixa', 'Baixa'], ['normal', 'Normal'], ['alta', 'Alta']];
const ASP_AGUA = [['desligada', 'Desligada'], ['baixa', 'Baixa'], ['media', 'Média'], ['alta', 'Alta']];
const ASP_MODOS = { smart: 'Limpeza geral', selectroom: 'Por cômodo', select_room: 'Por cômodo', chargego: 'Voltar à base', wall_follow: 'Bordas', spiral: 'Espiral', zone: 'Zona', pose: 'Ponto', part: 'Pontual' };
const ASP_SITUACAO = { rodando: ['Em andamento', 'bom'], 'esperando-pano': ['Esperando a troca do pano', 'atencao'], concluido: ['Concluído', 'bom'], interrompido: ['Interrompido', 'atencao'], cancelado: ['Cancelado', 'neutro'] };
const ASP_ITEM = { aguardando: ['Na fila', 'neutro'], limpando: ['Limpando', 'bom'], concluido: ['Pronto', 'bom'], interrompido: ['Interrompido', 'atencao'] };
const ASP_FALHA = { ocupado: 'Ocupado — o programa do notebook está usando o robô.', offline: 'Robô fora da rede.', mudo: 'O robô conectou, mas não respondeu.', chave: 'A chave do robô não confere.', 'sem-config': 'Robô ainda não configurado neste aparelho.', erro: 'Sem resposta do robô.' };
const ASP_MEXE = 'Vai mover o robô. Confirmar?';
let aspiradorPainel = { dados: null, erro: false, lendoEstado: false, acao: '', lidoEm: 0 };
let requisicaoAspirador = null, formAspirador = null, confirmaAspirador = null, versaoFormAspirador = 0;
const naAbaAspirador = () => !!D && destinoAtual()[0] === 'aspirador';
const desenharAspirador = () => { if (naAbaAspirador()) desenhar(); };
const planoAtivo = (p) => !!p && (p.situacao === 'rodando' || p.situacao === 'esperando-pano');

function carregarAspirador() {
  if (requisicaoAspirador) return requisicaoAspirador;
  const token = csrf, comMapa = !aspiradorPainel.dados || aspiradorPainel.dados.mapa === undefined;
  const requisicao = api('/api/aspirador' + (comMapa ? '?mapa=1' : '')).then((r) => {
    if (csrf !== token) return;
    const anterior = aspiradorPainel.dados;
    aspiradorPainel = { ...aspiradorPainel, dados: { ...r, mapa: comMapa ? r.mapa ?? null : anterior.mapa }, erro: false, lidoEm: Date.now() };
    prepararFormAspirador(r.comodos || [], r.padroes || {});
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else aspiradorPainel = { ...aspiradorPainel, falhouEm: Date.now(), erro: e.status ? e.message : 'A conexão caiu.' };
  }).finally(() => {
    if (requisicaoAspirador === requisicao) requisicaoAspirador = null;
    if (csrf === token) desenharAspirador();
  });
  requisicaoAspirador = requisicao;
  return requisicao;
}
/** Ao abrir a aba: dados da ponte e UMA leitura do robô, se a última tem mais de um minuto. */
async function entrarAspirador() {
  await carregarAspirador();
  const e = aspiradorPainel.dados?.estado, idade = e?.lidoEm ? Date.now() - Date.parse(e.lidoEm) : Infinity;
  if (aspiradorPainel.dados?.configurado && !(idade < 60000)) lerEstadoAspirador();
}
async function lerEstadoAspirador() {
  if (aspiradorPainel.lendoEstado || emAcao) return;
  const token = csrf;
  aspiradorPainel = { ...aspiradorPainel, lendoEstado: true };
  desenharAspirador();
  try {
    const r = await api('/api/aspirador/estado', null, 45000);
    if (csrf === token && aspiradorPainel.dados) aspiradorPainel = { ...aspiradorPainel, dados: { ...aspiradorPainel.dados, estado: r.estado, plano: r.plano } };
  } catch (e) {
    if (csrf !== token) return;
    if (e.status === 401) { abrirLogin('Sua sessão expirou. Entre para continuar.'); return; }
    avisar(e.status ? e.message : 'A conexão caiu ao ler o robô.', true);
  } finally {
    if (csrf === token) { aspiradorPainel = { ...aspiradorPainel, lendoEstado: false }; desenharAspirador(); }
  }
}
async function enviarAspirador(corpo, espera = 'Falando com o robô…') {
  if (emAcao || !csrf || document.body.classList.contains('sem-conexao')) return;
  const token = csrf;
  confirmaAspirador = null;
  aoProcessar(true);
  aspiradorPainel = { ...aspiradorPainel, acao: espera };
  desenharAspirador();
  try {
    await buscaAtual;
    const r = await api('/api/aspirador', corpo, 60000);
    if (csrf !== token) return;
    avisarFeito(r.texto || 'Feito.');
    aspiradorPainel = { ...aspiradorPainel, ocupado: false };
    if (aspiradorPainel.dados) aspiradorPainel = { ...aspiradorPainel, dados: { ...aspiradorPainel.dados, estado: r.estado ?? aspiradorPainel.dados.estado, plano: r.plano } };
  } catch (e) {
    if (csrf !== token) return;
    if (e.status === 401) { abrirLogin('Sua sessão expirou. Entre para continuar.'); return; }
    if (e.status === 409 && /ocupad|notebook/i.test(e.message)) aspiradorPainel = { ...aspiradorPainel, ocupado: true };
    avisar(e.status ? e.message : 'A conexão caiu. Confira o estado do robô antes de repetir.', true);
  } finally {
    aoProcessar(false);
    aspiradorPainel = { ...aspiradorPainel, acao: '' };
    if (csrf === token) await carregarAspirador();
  }
}
function prepararFormAspirador(comodos, padroes) {
  const chave = comodos.map((c) => c.nome).join('|');
  if (formAspirador && formAspirador.chave === chave) return;
  // começa com a seleção salva pelo programa do notebook (mapa.json): cômodos incluídos e passadas de cada um
  formAspirador = { chave, ordem: comodos.map((c) => c.nome), sel: new Map(comodos.map((c) => [c.nome, { marcado: c.incluido !== false, passadas: Math.min(5, Math.max(1, c.passadas || 1)) }])),
    pano: padroes.panoACada || 0, base: padroes.terminarNaBase !== false, succao: '', agua: '' };
}
function corpoPlanoAspirador() {
  const f = formAspirador;
  if (!f) return null;
  const itens = f.ordem.filter((n) => f.sel.get(n)?.marcado).map((n) => ({ comodo: n, passadas: f.sel.get(n).passadas }));
  if (!itens.length) { avisar('Escolha pelo menos um cômodo.', true); return null; }
  return { acao: 'plano', itens, panoACada: f.pano, terminarNaBase: f.base, ...(f.succao ? { succao: f.succao } : {}), ...(f.agua ? { agua: f.agua } : {}) };
}
const resumoPlanoAspirador = (c) => c.itens.map((i, n) => (n + 1) + ') ' + i.comodo + ' ×' + i.passadas).join(' → ') +
  (c.panoACada ? ' · troca de pano a cada ' + c.panoACada + (c.panoACada === 1 ? ' cômodo' : ' cômodos') : ' · sem troca de pano') + (c.terminarNaBase ? ' · volta à base no fim' : '');
/** Botão do aspirador. mexe: pede a confirmação na própria tela antes de mandar. */
function botaoAspirador(rotulo, corpo, { mexe = false, pergunta = '', onde = 'controles', classe = '', detalhe = null, foco = '' } = {}) {
  const chave = 'asp-' + (foco || (typeof corpo === 'function' ? 'plano' : corpo.acao));
  return el('button', { type: 'button', class: classe, 'data-acao': true, 'aria-disabled': String(emAcao), 'data-foco': chave, onclick: () => {
    if (emAcao) return;
    const c = typeof corpo === 'function' ? corpo() : corpo;
    if (!c) return;
    if (!mexe && !pergunta) { enviarAspirador(c); return; }
    confirmaAspirador = { corpo: c, texto: pergunta || ASP_MEXE, detalhe: detalhe ? detalhe(c) : '', onde, mexe, rotulo };
    desenharAspirador();
    const sim = document.querySelector('[data-foco="asp-confirmar"]');
    if (sim) { sim.focus({ preventScroll: true }); sim.scrollIntoView({ block: 'nearest' }); }
  } }, rotulo);
}
function confirmacaoAspirador(onde) {
  const c = confirmaAspirador;
  if (!c || c.onde !== onde) return null;
  return confirmacaoAcao({ id: 'asp-confirma', titulo: c.texto, texto: c.detalhe, perigo: ['parar', 'cancelar'].includes(c.corpo.acao), rotulo: c.rotulo || 'Confirmar', foco: 'asp-confirmar', desabilitado: emAcao,
    aoConfirmar: () => { if (!emAcao) enviarAspirador(c.mexe ? { ...c.corpo, confirmado: true } : c.corpo); },
    aoCancelar: () => { confirmaAspirador = null; desenharAspirador(); } });
}
// Fase do robô, para mostrar só os comandos que valem agora.
function faseAspirador(x) {
  const e = x.estado, ativo = planoAtivo(x.plano);
  if (!e?.ok) return ativo ? 'limpando' : 'desconhecida';
  const t = String(e.estado || '').toLowerCase(), txt = String(e.estadoTexto || '');
  if (/pause/.test(t) || /^Pausado/.test(txt)) return 'pausada';
  if (/to_charge|goto_charge/.test(t) || /^Voltando/.test(txt)) return 'voltando';
  if (/fault/.test(t) || /^Falha/.test(txt)) return 'falha';
  if (/clean|smart|wall|zone|part|select|spiral/.test(t) || /^(Limpando|Limpeza|Seguindo)/.test(txt)) return 'limpando';
  if (/charg|dock|standby|sleep/.test(t) || /base|espera|repouso/i.test(txt)) return 'base';
  return ativo ? 'limpando' : 'desconhecida';
}
const ASP_COMANDOS = { base: ['iniciar', 'localizar'], limpando: ['pausar', 'base'], pausada: ['retomar', 'parar'], voltando: ['parar', 'localizar'], falha: ['limparFalha', 'localizar', 'base'], desconhecida: ['iniciar', 'localizar'] };
function botoesComandosAspirador(x) {
  const ativo = planoAtivo(x.plano), fase = faseAspirador(x);
  const todos = {
    iniciar: () => botaoAspirador('Limpar a casa toda', { acao: 'iniciar' }, { mexe: true, classe: 'on', detalhe: () => 'Limpeza geral, sem plano por cômodo.' }),
    pausar: () => botaoAspirador('Pausar', { acao: 'pausar' }),
    retomar: () => botaoAspirador('Retomar', { acao: 'retomar' }, { mexe: true, classe: 'on', detalhe: () => 'O robô volta a limpar de onde pausou.' }),
    parar: () => botaoAspirador(ativo ? 'Parar (cancela o plano)' : 'Parar', { acao: 'parar' }, { pergunta: ativo ? 'Cancelar o plano e parar o robô?' : 'Parar a limpeza?' }),
    base: () => botaoAspirador('Voltar à base', { acao: 'base' }, { mexe: true, detalhe: () => ativo ? 'O plano em andamento será cancelado.' : 'O robô vai para a base carregar.' }),
    limparFalha: () => botaoAspirador('Já resolvi', { acao: 'limparFalha' }),
    localizar: () => botaoAspirador('Localizar', { acao: 'localizar' }, { mexe: true, detalhe: () => 'O robô fala ou apita para você achar onde ele está.' }),
  };
  return ASP_COMANDOS[fase].filter((k) => !(ativo && k === 'iniciar')).map((k) => todos[k]());
}
function cartaoEstadoAspirador(x) {
  const a = aspiradorPainel, e = x.estado;
  const lerBotao = el('button', { type: 'button', class: 'leve', 'data-acao': true, 'aria-disabled': String(emAcao || a.lendoEstado), 'data-foco': 'asp-ler',
    onclick: () => { if (!emAcao && !aspiradorPainel.lendoEstado) lerEstadoAspirador(); } }, a.lendoEstado ? 'Lendo o robô…' : 'Ler estado agora');
  const cab = (titulo, selo) => el('div', { class: 'linha aspirador-cabeca' }, el('h2', { id: 'asp-estado-t' }, titulo), selo || null);
  let corpo;
  if (!e) corpo = [cab('Aspirador'), estadoVazio(a.lendoEstado ? 'Lendo o robô…' : 'Ainda não li o robô.')];
  else if (!e.ok) corpo = [cab('Sem leitura do robô'), el('p', { class: 'destaque', role: 'status' }, ASP_FALHA[e.motivo] || ASP_FALHA.erro), e.texto ? el('p', { class: 'suave' }, e.texto) : null];
  else {
    // Um plano anterior pode não corresponder à limpeza indicada pelo robô.
    const fim = e.ultimaLimpezaEm ? diaCurto(e.ultimaLimpezaEm) : '';
    const medidas = e.area != null || e.minutos != null ? (e.area ?? '?') + ' m² em ' + (e.minutos ?? '?') + ' min' : '';
    const limpando = ['limpando', 'pausada'].includes(faseAspirador(x));
    const tom = e.bateria == null ? 'neutro' : e.bateria <= 20 ? 'atencao' : 'bom';
    corpo = [cab(e.estadoTexto || 'Estado do robô', e.bateria != null ? etiqueta(e.bateria + '%', tom) : null),
      e.falha ? el('p', { class: 'asp-falha', role: 'status' }, e.falhaTexto || 'O robô relatou um problema.') : null,
      medidas ? el('div', { class: 'asp-ultima' }, el('div', {}, limpando ? 'Nesta limpeza' : 'Última limpeza'), el('div', { class: 'suave' }, [limpando ? null : fim, medidas].filter(Boolean).join(' · '))) : null];
  }
  return el('div', { class: 'asp-estado-leitura' }, ...corpo,
    el('div', { class: 'asp-leitura' }, e?.lidoEm ? el('span', { class: 'suave aspirador-leitura' }, 'lido às ' + horaCurta(e.lidoEm)) : null, lerBotao));
}
function cartaoControleAspirador(x) {
  const a = aspiradorPainel, e = x.estado;
  return el('section', { class: 'cartao asp-cartao aspirador-estado asp-estado', 'aria-labelledby': 'asp-estado-t' }, cartaoEstadoAspirador(x),
    aspiradorPainel.acao ? el('p', { class: 'suave', role: 'status' }, aspiradorPainel.acao) : null,
    el('div', { class: 'botoes asp-comandos' }, botoesComandosAspirador(x)),
    confirmacaoAspirador('controles'),
    faseAspirador(x) === 'base' && e?.ok ? el('p', { class: 'asp-nota' }, 'Pausar, Retomar e Voltar à base aparecem quando ele estiver limpando.') : null,
    a.ocupado || e?.motivo === 'ocupado' ? el('p', { class: 'asp-nota', role: 'status' }, 'O robô aceita uma conexão por vez: se o programa do notebook estiver aberto, a resposta é "ocupado". Nenhum comando é repetido sozinho.') : null);
}
function cartaoPlanoAspirador(p) {
  const [rotulo, tom] = ASP_SITUACAO[p.situacao] || [p.situacao, 'neutro'];
  const ativo = planoAtivo(p), feitos = p.itens.filter((i) => i.situacao === 'concluido').length;
  const rodando = p.situacao === 'rodando', atual = rodando && p.atual != null ? p.itens[p.atual] : null;
  const faltam = !ativo && Array.isArray(p.faltam) ? p.faltam : [], falha = !!aspiradorPainel.dados?.estado?.falha;
  const lista = faltam.map((i) => i.comodo + ' ' + i.passadas + '×').join(' → ');
  return el('section', { class: 'cartao asp-cartao aspirador-plano asp-plano', 'aria-labelledby': 'asp-plano-t' },
    el('div', { class: 'linha' }, el('h2', { id: 'asp-plano-t' }, ativo ? 'Plano em andamento' : 'Último plano'), etiqueta(rotulo, tom)),
    el('p', {}, feitos + ' de ' + p.itens.length + (p.itens.length === 1 ? ' cômodo pronto' : ' cômodos prontos') + (p.opcoes.panoACada ? ' · troca de pano a cada ' + p.opcoes.panoACada : '')),
    el('meter', { min: 0, max: p.itens.length, value: feitos, 'aria-label': 'Cômodos prontos' }),
    atual ? el('p', { class: 'nome aspirador-agora' }, 'Agora: ' + atual.comodo + ' · passada ' + Math.min(atual.feitas + 1, atual.passadas) + ' de ' + atual.passadas) : null,
    faltam.length ? el('div', { class: 'asp-retomar' },
      el('p', { class: 'suave' }, falha ? 'Resolva a falha, coloque o robô no chão e toque em Retomar: o aviso é apagado sozinho.' : 'Segue do cômodo em que parou, com as passadas que faltam.'),
      confirmacaoAspirador('plano') || el('div', { class: 'botoes' }, botaoAspirador('Retomar de onde parou', { acao: 'retomarPlano' }, { mexe: true, classe: 'on', onde: 'plano', detalhe: () => 'Faltam: ' + lista + (p.opcoes.terminarNaBase ? ' · volta à base no fim' : '') }))) : null,
    p.situacao === 'esperando-pano' ? el('div', { class: 'aspirador-pano', role: 'status' },
      el('p', { class: 'nome' }, 'Troque o pano do robô.'), el('p', { class: 'suave' }, 'Depois toque em "Já troquei" (ou responda "já troquei" no WhatsApp).'),
      el('div', { class: 'botoes' }, botaoAspirador('Já troquei', { acao: 'continuar' }, { classe: 'on', onde: 'plano' }))) : null,
    el('ol', { class: 'aspirador-itens' }, p.itens.map((i, n) => {
      const [r, t] = !ativo && i.situacao === 'aguardando' ? ['Faltou', 'neutro'] : ASP_ITEM[i.situacao] || [i.situacao, 'neutro'];
      const daVez = ativo && n === p.atual;
      return el('li', { class: rodando && n === p.atual ? 'agora' : null }, el('span', { class: 'nome' }, (n + 1) + '. ' + i.comodo),
        el('span', { class: 'suave' }, i.feitas + '/' + i.passadas + (i.minutos ? ' · ' + i.minutos + ' min' : '')), etiqueta(r, t),
        i.situacao !== 'concluido' && (ativo || faltam.length) ? botaoAspirador('Já está pronto', { acao: 'comodoPronto', indice: n, comodo: i.comodo }, { mexe: true, onde: 'item-' + n, classe: 'asp-pronto', foco: 'pronto-' + n,
          pergunta: daVez ? 'Parar em ' + i.comodo + ' e seguir para o próximo cômodo?' : 'Tirar ' + i.comodo + ' do que falta limpar?' }) : null,
        confirmacaoAspirador('item-' + n));
    })),
    p.mensagens.length ? dobra('asp-mensagens', 'Andamento', el('ul', { class: 'aspirador-mensagens' },
      p.mensagens.slice().reverse().map((m) => el('li', {}, el('span', { class: 'suave' }, quandoLeitura(m.em)), ' ', m.texto)))) : null,
    ativo ? confirmacaoAspirador('plano') : null,
    ativo ? el('div', { class: 'botoes' }, botaoAspirador('Cancelar plano e parar', { acao: 'cancelar' }, { pergunta: 'Cancelar o plano e parar o robô?', onde: 'plano' })) : null);
}
/** Um cômodo por linha, no computador e no celular: caixa, nome, "2×" (toca para mudar) e alça para reordenar (arrastar ou setas do teclado). */
function cartaoMontarAspirador(x) {
  const f = formAspirador;
  const s = el('section', { class: 'cartao asp-cartao aspirador-montar asp-comodos', 'aria-labelledby': 'asp-montar-t' });
  if (!f || !x.comodos.length) { s.append(el('div', { class: 'linha' }, el('h2', { id: 'asp-montar-t' }, 'Limpar cômodos')), estadoVazio('O mapa do aspirador ainda não foi copiado para cá. Os cômodos vêm do programa do notebook.')); return s; }
  const mudou = () => { if (confirmaAspirador?.onde === 'montar') confirmaAspirador = null; versaoFormAspirador++; desenharAspirador(); };
  const marcados = f.ordem.filter((n) => f.sel.get(n).marcado).length;
  const linhas = f.ordem.map((nome, i) => {
    const sel = f.sel.get(nome);
    const marca = el('input', { type: 'checkbox', 'data-foco': 'asp-sel-' + nome, onchange: (ev) => { sel.marcado = ev.currentTarget.checked; mudou(); } });
    marca.checked = sel.marcado;
    const passadas = el('button', { type: 'button', class: 'leve asp-passadas', 'aria-label': 'Passadas em ' + nome + ': ' + sel.passadas + '. Toque para mudar', 'data-foco': 'asp-pas-' + nome,
      disabled: !sel.marcado, onclick: () => { sel.passadas = sel.passadas % 5 + 1; mudou(); } }, sel.passadas + '×');
    const mover = (d) => { const j = i + d; if (j < 0 || j >= f.ordem.length) return; [f.ordem[i], f.ordem[j]] = [f.ordem[j], f.ordem[i]]; mudou(); setTimeout(() => document.querySelector('[data-foco="asp-alca-' + nome + '"]')?.focus(), 0); };
    const alca = el('button', { type: 'button', class: 'leve asp-alca', 'aria-label': 'Mudar a ordem de ' + nome + ' (arraste ou use as setas)', 'data-foco': 'asp-alca-' + nome,
      onkeydown: (ev) => { if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); mover(ev.key === 'ArrowUp' ? -1 : 1); } },
      onpointerdown: (ev) => arrastarComodo(ev, alca, f, mudou) }, '⋮⋮');
    return el('li', { class: 'asp-comodo-linha aspirador-comodo' + (sel.marcado ? ' marcado' : ''), 'data-comodo': nome },
      el('label', { class: 'marca' }, marca, el('span', { class: 'nome' }, nome)), passadas, alca);
  });
  const opcao = (valor, rotulo) => el('option', { value: valor }, rotulo);
  const pano = el('select', { 'data-foco': 'asp-pano', onchange: (ev) => { f.pano = Number(ev.currentTarget.value); mudou(); } },
    opcao(0, 'Sem troca'), Array.from({ length: 10 }, (_, k) => opcao(k + 1, 'A cada ' + (k + 1) + (k ? ' cômodos' : ' cômodo'))));
  pano.value = String(f.pano);
  const succao = el('select', { 'data-foco': 'asp-plano-succao', onchange: (ev) => { f.succao = ev.currentTarget.value; mudou(); } }, opcao('', 'Usar o padrão do robô'), ASP_SUCCAO.map(([k, r]) => opcao(k, 'Trocar para ' + r.toLowerCase())));
  succao.value = f.succao;
  const agua = el('select', { 'data-foco': 'asp-plano-agua', onchange: (ev) => { f.agua = ev.currentTarget.value; mudou(); } }, opcao('', 'Usar o padrão do robô'), ASP_AGUA.map(([k, r]) => opcao(k, 'Trocar para ' + r.toLowerCase())));
  agua.value = f.agua;
  const base = el('input', { type: 'checkbox', 'data-foco': 'asp-base', onchange: (ev) => { f.base = ev.currentTarget.checked; mudou(); } });
  base.checked = f.base;
  const rotuloSucao = ASP_SUCCAO.find(([k]) => k === f.succao)?.[1], rotuloAgua = ASP_AGUA.find(([k]) => k === f.agua)?.[1];
  const resumo = [rotuloSucao || rotuloAgua ? 'Nesta limpeza: ' + [rotuloSucao && 'sucção ' + rotuloSucao.toLowerCase(), rotuloAgua && 'água ' + rotuloAgua.toLowerCase()].filter(Boolean).join(', ') : 'Usa os ajustes do robô',
    f.base ? 'volta à base no fim' : 'termina onde parar', f.pano ? 'pano a cada ' + f.pano : null].filter(Boolean).join(' · ');
  s.append(el('div', { class: 'linha aspirador-cabeca' }, el('h2', { id: 'asp-montar-t' }, 'Limpar cômodos'), el('span', { class: 'suave' }, marcados + (marcados === 1 ? ' marcado' : ' marcados'))),
    el('ul', { class: 'aspirador-comodos asp-lista' }, linhas),
    dobra('asp-plano-opcoes', 'Mudar para esta limpeza', el('div', { class: 'campos aspirador-opcoes-plano' },
      el('label', {}, 'Trocar o pano', pano), el('label', {}, 'Sucção', succao), el('label', {}, 'Água do pano', agua),
      el('label', { class: 'marca' }, base, el('span', {}, 'Voltar à base no fim')))),
    confirmacaoAspirador('montar') || '', // append nativo escreveria "null"
    el('div', { class: 'asp-rodape-plano' }, el('span', { class: 'suave aspirador-resumo', role: 'status' }, marcados ? resumo : 'Nenhum cômodo marcado.'),
      botaoAspirador(marcados ? 'Limpar ' + marcados + (marcados === 1 ? ' cômodo' : ' cômodos') : 'Limpar cômodos', corpoPlanoAspirador, { mexe: true, classe: 'on', onde: 'montar', detalhe: resumoPlanoAspirador, foco: 'plano' })));
  return s;
}
/** Arrasto da alça (mouse e toque): muda a ordem das linhas na tela e grava a nova ordem ao soltar. */
function arrastarComodo(ev, alca, f, mudou) {
  const li = alca.closest ? alca.closest('li') : null;
  if (!li || !li.parentNode || typeof document.elementFromPoint !== 'function') return;
  ev.preventDefault();
  li.classList.add('arrastando');
  const lista = li.parentNode;
  const mover = (e) => {
    const sobre = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('li[data-comodo]');
    if (!sobre || sobre === li || sobre.parentNode !== lista) return;
    const r = sobre.getBoundingClientRect(), depois = e.clientY > r.top + r.height / 2;
    lista.insertBefore(li, depois ? sobre.nextSibling : sobre);
  };
  const soltar = () => {
    document.removeEventListener('pointermove', mover);
    document.removeEventListener('pointerup', soltar);
    document.removeEventListener('pointercancel', soltar);
    li.classList.remove('arrastando');
    const ordem = [...lista.querySelectorAll('li[data-comodo]')].map((n) => n.dataset.comodo);
    if (ordem.length === f.ordem.length && ordem.some((n, k) => n !== f.ordem[k])) { f.ordem = ordem; mudou(); }
  };
  document.addEventListener('pointermove', mover);
  document.addEventListener('pointerup', soltar);
  document.addEventListener('pointercancel', soltar);
}
function cartaoMapaAspirador(x) {
  const m = x.mapa;
  if (!m || !m.imagem) return null;
  const f = formAspirador, p = x.plano;
  const marcados = new Set(f ? f.ordem.filter((n) => f.sel.get(n)?.marcado) : []);
  const agora = p && p.situacao === 'rodando' && p.atual != null ? p.itens[p.atual]?.comodo : null;
  const areas = m.comodos.filter((c) => c.limites).map((c) => {
    const [x0, y0, x1, y1] = c.limites, pc = (n) => (n * 100).toFixed(2) + '%';
    return el('span', { class: 'aspirador-area' + (c.nome === agora ? ' agora' : !planoAtivo(p) && marcados.has(c.nome) ? ' marcado' : ''),
      style: 'left:' + pc(x0) + ';top:' + pc(y0) + ';width:' + pc(x1 - x0) + ';height:' + pc(y1 - y0), title: c.nome }, el('span', {}, c.nome));
  });
  return el('section', { class: 'cartao asp-cartao aspirador-mapa asp-mapa' },
    dobra('asp-planta', el('span', { class: 'asp-dobra-t' }, el('b', {}, 'Planta da casa')),
      el('div', { class: 'aspirador-planta' }, el('img', { src: m.imagem, alt: 'Planta da casa salva pelo programa do notebook' }), areas),
      el('p', { class: 'suave' }, 'Planta copiada do programa do notebook. O contorno de cada cômodo é aproximado' +
        (agora ? '; em laranja, o cômodo que está sendo limpo.' : marcados.size ? '; em verde, os marcados para limpar.' : '.'))));
}
/** Padrões do robô. Sucção e água salvam ao tocar, o volume ao soltar o controle, os interruptores ao virar. Sem "Agora:" (a opção acesa já mostra). */
function cartaoAjustesAspirador(x) {
  const a = x.estado?.ok ? x.estado.ajustes : null;
  const escolha = (titulo, chave, opcoes, atual) => el('div', { class: 'asp-ajuste' }, el('div', { class: 'asp-ajuste-nome' }, el('h3', { class: 'nome' }, titulo)),
    el('div', { class: 'aspirador-opcoes asp-seg', role: 'group', 'aria-label': titulo }, opcoes.map(([k, r]) => el('button', { type: 'button', 'data-acao': true, 'aria-disabled': String(emAcao),
      'aria-pressed': String(atual === k), 'data-foco': 'asp-' + chave + '-' + k, onclick: () => { if (!emAcao && atual !== k) enviarAspirador({ acao: 'ajustar', [chave]: k }); } }, r))));
  const liga = (titulo, chave, descricao) => {
    const v = a ? a[chave] : null;
    return el('div', { class: 'asp-ajuste' }, el('div', { class: 'asp-ajuste-nome' }, el('h3', { class: 'nome' }, titulo), descricao ? el('p', { class: 'suave' }, descricao) : null),
      el('button', { type: 'button', class: 'asp-chave' + (v == null ? ' desconhecido' : ''), role: 'switch', 'aria-checked': String(v === true), 'aria-label': titulo + (v == null ? ' (valor desconhecido)' : ''), 'data-acao': true,
        'aria-disabled': String(emAcao || v == null), 'data-foco': 'asp-' + chave, onclick: () => { if (!emAcao && v != null) enviarAspirador({ acao: 'ajustar', [chave]: !v }); } }));
  };
  const valor = el('span', { class: 'asp-volume-valor suave' }, a?.volume != null ? a.volume + '%' : '—');
  const volume = el('input', { type: 'range', min: 0, max: 100, step: 1, class: 'asp-volume', 'aria-label': 'Volume de 0 a 100', 'data-foco': 'asp-volume',
    oninput: (ev) => { valor.textContent = ev.currentTarget.value + '%'; },
    onchange: (ev) => { if (emAcao) return; const n = Number(ev.currentTarget.value); if (Number.isInteger(n) && n >= 0 && n <= 100) enviarAspirador({ acao: 'ajustar', volume: n }); } });
  volume.value = String(a?.volume ?? 50);
  const resumo = a ? [a.succao && 'Sucção ' + (ASP_SUCCAO.find(([k]) => k === a.succao)?.[1] || a.succao).toLowerCase(), a.agua && 'água ' + (ASP_AGUA.find(([k]) => k === a.agua)?.[1] || a.agua).toLowerCase(), a.panoY ? 'pano em Y' : null].filter(Boolean).join(' · ') : 'Leia o estado do robô para ver os valores';
  return el('section', { class: 'cartao asp-cartao aspirador-ajustes asp-ajustes' },
    dobra('asp-ajustes', el('span', { class: 'asp-dobra-t' }, el('b', {}, 'Ajustes do robô'), el('small', { class: 'suave' }, resumo)),
      el('div', { class: 'aspirador-lista' },
        escolha('Sucção', 'succao', ASP_SUCCAO, a?.succao), escolha('Água do pano', 'agua', ASP_AGUA, a?.agua),
        el('div', { class: 'asp-ajuste' }, el('div', { class: 'asp-ajuste-nome' }, el('h3', { class: 'nome' }, 'Volume')), el('div', { class: 'asp-volume-campo' }, volume, valor)),
        liga('Não perturbe', 'naoPerturbe', 'Com ele ligado, o robô não volta sozinho depois de carregar.'),
        liga('Retomar de onde parou', 'retomar', ''), liga('Pano em Y', 'panoY', ''))));
}
let aspDobrasDecididas = false;
function abaAspirador() {
  if (!aspDobrasDecididas) { aspDobrasDecididas = true; if (window.innerWidth >= 700) { abertos.add('asp-planta'); abertos.add('asp-ajustes'); } }
  const o = [cabecalho('Aspirador', 'Robô Smart 700 · o mesmo do comando "aspirador" no WhatsApp')];
  const a = aspiradorPainel, x = a.dados;
  if (!x) return [...o, a.erro ? el('div', { class: 'cartao' }, estadoVazio(typeof a.erro === 'string' ? a.erro : 'Não consegui abrir o aspirador.'),
    el('button', { type: 'button', onclick: () => entrarAspirador() }, 'Tentar novamente')) : estadoCarregando({ titulo: 'o aspirador', linhas: 2 })];
  if (!x.configurado) return [...o, el('div', { class: 'cartao' }, el('h2', {}, 'Robô ainda não configurado'),
    estadoVazio('Faltam os dados do robô neste aparelho (copiados do programa do notebook). Até lá, use o programa do notebook.'))];
  const ativo = planoAtivo(x.plano);
  return [...o, a.erro ? seloNaoAtualizou({ em: a.falhouEm, aoTentar: () => carregarAspirador() }) : null,
    el('div', { class: 'asp-grade' },
      el('div', { class: 'asp-coluna' }, cartaoControleAspirador(x), x.plano ? cartaoPlanoAspirador(x.plano) : null, cartaoMapaAspirador(x)),
      el('div', { class: 'asp-coluna' }, ativo ? null : cartaoMontarAspirador(x), cartaoAjustesAspirador(x)))];
}
// andamento do plano: lê a ponte (não o robô) a cada 5 s com o plano rodando; parado, a cada 60 s
setInterval(() => {
  if (!csrf || emAcao || document.visibilityState !== 'visible' || !naAbaAspirador() || !aspiradorPainel.dados) return;
  if (planoAtivo(aspiradorPainel.dados.plano) || Date.now() - aspiradorPainel.lidoEm > 60000) carregarAspirador();
}, 5000);

