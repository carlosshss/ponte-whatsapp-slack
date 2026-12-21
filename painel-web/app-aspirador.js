'use strict';
// ---------- tela ----------
let buscaAtual = null, logo = null, ultimaLeitura = null, leituraCompletaEm = 0, falhaLeitura = false, registro = null;
let consultaEmVoo = '', repetirLeitura = false, leituraParcial = null;
let telaAtual = '';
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
    else aspiradorPainel = { ...aspiradorPainel, erro: e.status ? e.message : 'A conexão caiu.' };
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
  if (emAcao || !csrf) return;
  const token = csrf;
  confirmaAspirador = null;
  aoProcessar(true);
  aspiradorPainel = { ...aspiradorPainel, acao: espera };
  desenharAspirador();
  try {
    await buscaAtual;
    const r = await api('/api/aspirador', corpo, 60000);
    if (csrf !== token) return;
    avisar(r.texto || 'Feito.');
    if (aspiradorPainel.dados) aspiradorPainel = { ...aspiradorPainel, dados: { ...aspiradorPainel.dados, estado: r.estado ?? aspiradorPainel.dados.estado, plano: r.plano } };
  } catch (e) {
    if (csrf !== token) return;
    if (e.status === 401) { abrirLogin('Sua sessão expirou. Entre para continuar.'); return; }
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
    confirmaAspirador = { corpo: c, texto: pergunta || ASP_MEXE, detalhe: detalhe ? detalhe(c) : '', onde, mexe };
    desenharAspirador();
    const sim = document.querySelector('[data-foco="asp-confirmar"]');
    if (sim) { sim.focus({ preventScroll: true }); sim.scrollIntoView({ block: 'nearest' }); }
  } }, rotulo);
}
function confirmacaoAspirador(onde) {
  const c = confirmaAspirador;
  if (!c || c.onde !== onde) return null;
  return el('div', { class: 'aspirador-confirma', role: 'alertdialog', 'aria-labelledby': 'asp-confirma-t' },
    el('p', { id: 'asp-confirma-t', class: 'nome' }, c.texto), c.detalhe ? el('p', { class: 'suave' }, c.detalhe) : null,
    el('div', { class: 'botoes' },
      el('button', { type: 'button', class: 'on', 'data-acao': true, 'aria-disabled': String(emAcao), 'data-foco': 'asp-confirmar',
        onclick: () => { if (!emAcao) enviarAspirador(c.mexe ? { ...c.corpo, confirmado: true } : c.corpo); } }, 'Confirmar'),
      el('button', { type: 'button', 'data-foco': 'asp-desistir', onclick: () => { confirmaAspirador = null; desenharAspirador(); } }, 'Cancelar')));
}
function cartaoEstadoAspirador(x) {
  const a = aspiradorPainel, e = x.estado;
  const par = (nome, valor, classe = '') => el('div', {}, el('dt', {}, nome), el('dd', { class: classe }, valor));
  const corpo = [];
  if (!e) corpo.push(vazio(a.lendoEstado ? 'Lendo o robô…' : 'Ainda não li o robô.'));
  else if (!e.ok) corpo.push(el('p', { class: 'destaque', role: 'status' }, ASP_FALHA[e.motivo] || ASP_FALHA.erro), e.texto ? el('p', { class: 'suave' }, e.texto) : null);
  else corpo.push(
    el('div', { class: 'aspirador-bateria' }, el('strong', { class: 'g' }, e.bateria != null ? e.bateria + '%' : '?'), el('span', { class: 'suave' }, 'de bateria'),
      e.bateria != null ? el('meter', { min: 0, max: 100, low: 21, high: 60, optimum: 100, value: e.bateria, 'aria-label': 'Bateria do robô' }) : null),
    el('dl', { class: 'aspirador-dados' }, par('Estado', e.estadoTexto), par('Modo', ASP_MODOS[e.modo] || e.modo || '—'),
      par('Erro', e.falha ? (e.falhaTexto || 'código ' + e.falha) : 'Nenhum', e.falha ? 'erro' : ''),
      e.area != null || e.minutos != null ? par('Última limpeza', (e.area ?? '?') + ' m² em ' + (e.minutos ?? '?') + ' min') : null));
  return el('section', { class: 'cartao aspirador-estado ordem-1', 'aria-labelledby': 'asp-estado-t' },
    el('div', { class: 'linha aspirador-cabeca' }, el('h2', { id: 'asp-estado-t' }, 'Estado'),
      el('div', { class: 'botoes' }, el('button', { type: 'button', 'data-acao': true, 'aria-disabled': String(emAcao || a.lendoEstado), 'data-foco': 'asp-ler',
      onclick: () => { if (!emAcao && !aspiradorPainel.lendoEstado) lerEstadoAspirador(); } }, a.lendoEstado ? 'Lendo o robô…' : 'Ler estado agora'))),
    ...corpo,
    e?.lidoEm ? el('span', { class: 'suave aspirador-leitura' }, 'lido ' + idadeDaLeitura(e.lidoEm)) : null);
}
function cartaoPlanoAspirador(p) {
  const [rotulo, tom] = ASP_SITUACAO[p.situacao] || [p.situacao, 'neutro'];
  const ativo = planoAtivo(p), feitos = p.itens.filter((i) => i.situacao === 'concluido').length;
  const rodando = p.situacao === 'rodando', atual = rodando && p.atual != null ? p.itens[p.atual] : null;
  return el('section', { class: 'cartao aspirador-plano ordem-2', 'aria-labelledby': 'asp-plano-t' },
    el('div', { class: 'linha' }, el('h2', { id: 'asp-plano-t' }, ativo ? 'Plano em andamento' : 'Último plano'), etiqueta(rotulo, tom)),
    el('p', {}, feitos + ' de ' + p.itens.length + (p.itens.length === 1 ? ' cômodo pronto' : ' cômodos prontos') + (p.opcoes.panoACada ? ' · troca de pano a cada ' + p.opcoes.panoACada : '')),
    el('meter', { min: 0, max: p.itens.length, value: feitos, 'aria-label': 'Cômodos prontos' }),
    atual && p.situacao === 'rodando' ? el('p', { class: 'nome aspirador-agora' }, 'Agora: ' + atual.comodo + ' · passada ' + Math.min(atual.feitas + 1, atual.passadas) + ' de ' + atual.passadas) : null,
    p.situacao === 'esperando-pano' ? el('div', { class: 'aspirador-pano', role: 'status' },
      el('p', { class: 'nome' }, 'Troque o pano do robô.'), el('p', { class: 'suave' }, 'Depois toque em "Já troquei" (ou responda "já troquei" no WhatsApp).'),
      el('div', { class: 'botoes' }, botaoAspirador('Já troquei', { acao: 'continuar' }, { classe: 'on', onde: 'plano' }))) : null,
    el('ol', { class: 'aspirador-itens' }, p.itens.map((i, n) => {
      const [r, t] = ASP_ITEM[i.situacao] || [i.situacao, 'neutro'];
      return el('li', { class: rodando && n === p.atual ? 'agora' : null }, el('span', { class: 'nome' }, (n + 1) + '. ' + i.comodo),
        el('span', { class: 'suave' }, i.feitas + '/' + i.passadas + (i.minutos ? ' · ' + i.minutos + ' min' : '')), etiqueta(r, t));
    })),
    p.mensagens.length ? dobra('asp-mensagens', 'Andamento', el('ul', { class: 'aspirador-mensagens' },
      p.mensagens.slice().reverse().map((m) => el('li', {}, el('span', { class: 'suave' }, quandoLeitura(m.em)), ' ', m.texto)))) : null,
    ativo ? confirmacaoAspirador('plano') : null,
    ativo ? el('div', { class: 'botoes' }, botaoAspirador('Cancelar plano e parar', { acao: 'cancelar' }, { pergunta: 'Cancelar o plano e parar o robô?', onde: 'plano' })) : null);
}
function cartaoControlesAspirador(x) {
  const ativo = planoAtivo(x.plano);
  return el('section', { class: 'cartao aspirador-controles ordem-3', 'aria-labelledby': 'asp-controles-t' },
    el('h2', { id: 'asp-controles-t' }, 'Comandos'),
    aspiradorPainel.acao ? el('p', { class: 'suave', role: 'status' }, aspiradorPainel.acao) : null,
    el('div', { class: 'aspirador-botoes' },
      ativo ? null : botaoAspirador('Limpar a casa toda', { acao: 'iniciar' }, { mexe: true, classe: 'on', detalhe: () => 'Limpeza geral, sem plano por cômodo.' }),
      botaoAspirador('Pausar', { acao: 'pausar' }),
      botaoAspirador('Retomar', { acao: 'retomar' }, { mexe: true, detalhe: () => 'O robô volta a limpar de onde pausou.' }),
      botaoAspirador(ativo ? 'Parar (cancela o plano)' : 'Parar', { acao: 'parar' }),
      botaoAspirador('Voltar à base', { acao: 'base' }, { mexe: true, detalhe: () => ativo ? 'O plano em andamento será cancelado.' : 'O robô vai para a base carregar.' }),
      botaoAspirador('Localizar', { acao: 'localizar' }, { mexe: true, detalhe: () => 'O robô fala ou apita para você achar onde ele está.' })),
    confirmacaoAspirador('controles'));
}
function cartaoMontarAspirador(x) {
  const f = formAspirador;
  const s = el('section', { class: 'cartao aspirador-montar ordem-4', 'aria-labelledby': 'asp-montar-t' }, el('h2', { id: 'asp-montar-t' }, 'Limpar por cômodo'));
  if (!f || !x.comodos.length) { s.append(vazio('O mapa do aspirador ainda não foi copiado para cá. Os cômodos vêm do programa do notebook.')); return s; }
  const mudou = () => { versaoFormAspirador++; desenharAspirador(); };
  const linhas = f.ordem.map((nome, i) => {
    const sel = f.sel.get(nome);
    const marca = el('input', { type: 'checkbox', 'data-foco': 'asp-sel-' + nome, onchange: (ev) => { sel.marcado = ev.currentTarget.checked; mudou(); } });
    marca.checked = sel.marcado;
    const passadas = el('select', { 'aria-label': 'Passadas em ' + nome, 'data-foco': 'asp-pas-' + nome, disabled: !sel.marcado, onchange: (ev) => { sel.passadas = Number(ev.currentTarget.value); mudou(); } },
      [1, 2, 3, 4, 5].map((n) => el('option', { value: n }, n + (n === 1 ? ' passada' : ' passadas'))));
    passadas.value = String(sel.passadas);
    const mover = (d) => el('button', { type: 'button', class: 'leve', 'aria-label': (d < 0 ? 'Limpar antes: ' : 'Limpar depois: ') + nome, 'data-foco': 'asp-mov' + d + '-' + nome,
      disabled: d < 0 ? i === 0 : i === f.ordem.length - 1, onclick: () => { const j = i + d; [f.ordem[i], f.ordem[j]] = [f.ordem[j], f.ordem[i]]; mudou(); } }, d < 0 ? '↑' : '↓');
    return el('li', { class: 'aspirador-comodo' + (sel.marcado ? ' marcado' : '') }, el('label', { class: 'marca' }, marca, el('span', { class: 'nome' }, nome)), passadas,
      el('span', { class: 'aspirador-mover' }, mover(-1), mover(1)));
  });
  const opcao = (valor, rotulo) => el('option', { value: valor }, rotulo);
  const pano = el('select', { 'data-foco': 'asp-pano', onchange: (ev) => { f.pano = Number(ev.currentTarget.value); mudou(); } },
    opcao(0, 'Sem troca'), Array.from({ length: 10 }, (_, k) => opcao(k + 1, 'A cada ' + (k + 1) + (k ? ' cômodos' : ' cômodo'))));
  pano.value = String(f.pano);
  const succao = el('select', { 'data-foco': 'asp-plano-succao', onchange: (ev) => { f.succao = ev.currentTarget.value; mudou(); } }, opcao('', 'Como está no robô'), ASP_SUCCAO.map(([k, r]) => opcao(k, r)));
  succao.value = f.succao;
  const agua = el('select', { 'data-foco': 'asp-plano-agua', onchange: (ev) => { f.agua = ev.currentTarget.value; mudou(); } }, opcao('', 'A de cada cômodo'), ASP_AGUA.map(([k, r]) => opcao(k, r)));
  agua.value = f.agua;
  const base = el('input', { type: 'checkbox', 'data-foco': 'asp-base', onchange: (ev) => { f.base = ev.currentTarget.checked; mudou(); } });
  base.checked = f.base;
  const corpo = f.ordem.some((n) => f.sel.get(n).marcado) ? corpoPlanoAspirador() : null;
  s.append(...[el('p', { class: 'suave' }, 'Marque os cômodos, as passadas e a ordem (↑ ↓). Começa com a seleção salva no programa do notebook.'),
    el('ul', { class: 'aspirador-comodos' }, linhas),
    el('div', { class: 'campos aspirador-opcoes-plano' }, el('label', {}, 'Trocar o pano', pano), el('label', {}, 'Sucção', succao), el('label', {}, 'Água', agua),
      el('label', { class: 'marca' }, base, el('span', {}, 'Voltar à base no fim'))),
    f.agua ? el('p', { class: 'suave' }, 'O robô costuma usar a água gravada em cada cômodo; a ponte avisa se for diferente.') : null,
    el('p', { class: 'aspirador-resumo', role: 'status' }, corpo ? resumoPlanoAspirador(corpo) : 'Nenhum cômodo marcado.'),
    confirmacaoAspirador('montar'),
    el('div', { class: 'botoes' }, botaoAspirador('Montar plano e limpar', corpoPlanoAspirador, { mexe: true, classe: 'on', onde: 'montar', detalhe: resumoPlanoAspirador }))].filter(Boolean));
  return s;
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
  return el('section', { class: 'cartao aspirador-mapa ordem-5', 'aria-labelledby': 'asp-mapa-t' }, el('h2', { id: 'asp-mapa-t' }, 'Planta'),
    el('div', { class: 'aspirador-planta' }, el('img', { src: m.imagem, alt: 'Planta da casa salva pelo programa do notebook' }), areas),
    el('p', { class: 'suave' }, 'Planta copiada do programa do notebook. O contorno de cada cômodo é aproximado' +
      (agora ? '; em laranja, o cômodo que está sendo limpo.' : marcados.size ? '; em verde, os marcados para limpar.' : '.')));
}
function cartaoAjustesAspirador(x) {
  const a = x.estado?.ok ? x.estado.ajustes : null;
  const escolha = (titulo, chave, opcoes, atual) => el('div', { class: 'item preferencia escolha' },
    el('div', {}, el('h3', { class: 'nome' }, titulo), el('p', { class: 'suave' }, atual ? 'Agora: ' + (opcoes.find(([k]) => k === atual)?.[1] || atual) : 'Valor atual desconhecido.')),
    el('div', { class: 'aspirador-opcoes', role: 'group', 'aria-label': titulo }, opcoes.map(([k, r]) => el('button', { type: 'button', 'data-acao': true, 'aria-disabled': String(emAcao),
      'aria-pressed': String(atual === k), 'data-foco': 'asp-' + chave + '-' + k, onclick: () => { if (!emAcao && atual !== k) enviarAspirador({ acao: 'ajustar', [chave]: k }); } }, r))));
  const liga = (titulo, chave, descricao) => {
    const v = a ? a[chave] : null;
    return el('div', { class: 'item preferencia' }, el('div', {}, el('h3', { class: 'nome' }, titulo), el('p', { class: 'suave' }, descricao)),
      el('button', { type: 'button', class: 'interruptor', role: 'switch', 'aria-checked': String(v === true), 'aria-label': titulo, 'data-acao': true, 'aria-disabled': String(emAcao || v == null), 'data-foco': 'asp-' + chave,
        onclick: () => { if (!emAcao && v != null) enviarAspirador({ acao: 'ajustar', [chave]: !v }); } }, v == null ? 'Desconhecido' : v ? 'Ligado' : 'Desligado'));
  };
  const volume = campo('asp-volume', 'input', { type: 'number', min: 0, max: 100, step: 1, inputmode: 'numeric', 'aria-label': 'Volume de 0 a 100' });
  if (!rascunhos.has('asp-volume') && a?.volume != null) volume.value = String(a.volume);
  const salvarVolume = el('button', { type: 'button', 'data-acao': true, 'aria-disabled': String(emAcao), 'data-foco': 'asp-volume-salvar', onclick: () => {
    if (emAcao) return;
    const n = Number(volume.value);
    if (volume.value === '' || !Number.isInteger(n) || n < 0 || n > 100) { avisar('Volume: um número de 0 a 100.', true); volume.focus(); return; }
    rascunhos.delete('asp-volume');
    enviarAspirador({ acao: 'ajustar', volume: n });
  } }, 'Salvar');
  return el('section', { class: 'cartao aspirador-ajustes ordem-6', 'aria-labelledby': 'asp-ajustes-t' }, el('h2', { id: 'asp-ajustes-t' }, 'Ajustes do robô'),
    a ? null : el('p', { class: 'suave' }, 'Leia o estado do robô para ver os valores atuais.'),
    el('div', { class: 'aspirador-lista' },
      escolha('Sucção', 'succao', ASP_SUCCAO, a?.succao), escolha('Nível de água', 'agua', ASP_AGUA, a?.agua),
      el('div', { class: 'item preferencia' }, el('div', {}, el('h3', { class: 'nome' }, 'Volume'), el('p', { class: 'suave' }, a?.volume != null ? 'Agora: ' + a.volume + '%' : 'Valor atual desconhecido.')),
        el('div', { class: 'aspirador-volume' }, volume, salvarVolume)),
      liga('Não perturbe', 'naoPerturbe', 'Silencia o robô; com ele ligado o robô não retoma sozinho depois de carregar.'),
      liga('Retomar de onde parou', 'retomar', 'Depois de recarregar, o robô volta e termina a limpeza.'),
      liga('Passar pano em Y', 'panoY', 'Movimento em Y ao passar pano.')));
}
function abaAspirador() {
  const o = [cabecalho('Aspirador', 'Robô Smart 700 pela rede de casa. É o mesmo robô dos comandos "aspirador" do WhatsApp.')];
  const a = aspiradorPainel, x = a.dados;
  if (!x) return [...o, a.erro ? el('div', { class: 'cartao' }, vazio(typeof a.erro === 'string' ? a.erro : 'Não consegui abrir o aspirador.'),
    el('button', { type: 'button', onclick: () => entrarAspirador() }, 'Tentar novamente')) : el('p', { class: 'suave', role: 'status' }, 'Carregando o aspirador…')];
  if (!x.configurado) return [...o, el('div', { class: 'cartao' }, el('h2', {}, 'Robô ainda não configurado'),
    vazio('Faltam os dados do robô neste aparelho (copiados do programa do notebook). Até lá, use o programa do notebook.'))];
  const ativo = planoAtivo(x.plano);
  return [...o, a.erro ? el('p', { class: 'destaque', role: 'status' }, 'Não consegui atualizar agora; mostrando a última leitura.') : null,
    el('div', { class: 'aspirador-grade' },
      el('div', { class: 'aspirador-coluna' }, cartaoEstadoAspirador(x), x.plano ? cartaoPlanoAspirador(x.plano) : null, cartaoControlesAspirador(x)),
      el('div', { class: 'aspirador-coluna' }, cartaoMapaAspirador(x), ativo ? null : cartaoMontarAspirador(x), cartaoAjustesAspirador(x))),
    el('p', { class: 'suave aspirador-rodape' }, 'O robô aceita uma conexão por vez: se o programa do notebook estiver aberto, a resposta é "ocupado". Nenhum comando é repetido sozinho.')];
}
// andamento do plano: lê a ponte (não o robô) a cada 5 s com o plano rodando; parado, a cada 60 s
setInterval(() => {
  if (!csrf || emAcao || document.visibilityState !== 'visible' || !naAbaAspirador() || !aspiradorPainel.dados) return;
  if (planoAtivo(aspiradorPainel.dados.plano) || Date.now() - aspiradorPainel.lidoEm > 60000) carregarAspirador();
}, 5000);

