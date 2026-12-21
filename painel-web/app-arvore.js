'use strict';
// ---------- Melhorias ----------
function mensagensMelhoria(m) {
  const mensagens = m.historico || [];
  return mensagens.length ? el('ol', { class: 'conversa-melhoria' }, mensagens.map((h) =>
    el('li', { class: h.de === 'dono' ? 'fala-dono' : 'fala-robo' },
      el('strong', {}, h.de === 'dono' ? 'Você' : 'Robô'), el('p', { class: 'quebra' }, h.txt)))) : null;
}

function conversaMelhoria(m) {
  const conversa = mensagensMelhoria(m);
  return conversa ? dobra('conversa-' + m.id, 'Conversa (' + m.historico.length + ')', conversa) : null;
}

const ROTA_HISTORICO = '#melhorias/historico';
const ESTADOS_HISTORICO = {
  aplicada: ['Aplicada', 'bom', 'Aplicadas'],
  reiniciar: ['Aguardando reinício', 'atencao', 'Aguardando reinício'],
  descartada: ['Descartada', 'neutro', 'Descartadas'],
};
const dataHistorico = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });

function leituraHistorico(registro) {
  const { m, titulo, pedido, criadoEm, tipo } = registro;
  const [estado, tom] = ESTADOS_HISTORICO[tipo];
  const conversa = mensagensMelhoria(m);
  return el('article', { class: 'historico-leitura', 'aria-labelledby': 'historico-pedido-titulo' },
    el('header', {}, el('div', { class: 'historico-ficha' },
      titulo ? el('span', {}, 'Melhoria #' + m.id) : null, etiqueta(estado, tom)),
      el('h3', { id: 'historico-pedido-titulo', tabindex: '-1', 'data-foco': 'historico-leitura-titulo' }, titulo || 'Melhoria #' + m.id),
      criadoEm ? el('p', { class: 'suave' }, 'Pedido em ' + criadoEm) : null),
    el('div', { class: 'historico-corpo' },
      el('div', {}, el('h4', {}, 'Pedido original'), el('p', { class: 'quebra' }, pedido || 'Pedido sem descrição.')),
      m.resumo && m.resumo.trim() !== pedido ? el('div', {}, el('h4', {}, 'Resumo'), el('p', { class: 'quebra' }, fraseInicial(m.resumo))) : null,
      conversa ? el('div', { class: 'historico-conversa' }, el('h4', {}, 'Conversa', el('span', {}, quantidade(m.historico.length, 'mensagem', 'mensagens'))), conversa) : null));
}

function historicoMelhorias(encerradas, id) {
  if (!encerradas.length && !id) return secao('historico', 'Histórico de melhorias',
    el('div', { class: 'cartao' }, vazio('As melhorias aplicadas e descartadas aparecem aqui.'),
      el('div', { class: 'botoes' }, atalho('melhorias/em-andamento', 'Ver pedidos em andamento'))));
  const busca = campo('historico-busca', 'input', { type: 'search', 'aria-label': 'Buscar no histórico', placeholder: 'Assunto, #número ou trecho', autocomplete: 'off' });
  const quantidadePedidos = el('p', { class: 'suave', role: 'status' });
  const vazia = el('p', { class: 'historico-vazio', hidden: true }, 'Nenhum pedido corresponde à busca e ao filtro.');
  const detalhe = el('div', { id: 'historico-detalhe' });
  const registros = encerradas.map((m) => {
    const pedido = (m.texto || '').trim(), titulo = (m.titulo || '').trim();
    const criado = m.criado ? new Date(m.criado) : null;
    const criadoEm = criado && !Number.isNaN(criado.getTime()) ? dataHistorico.format(criado) : '';
    const tipo = m.faltaReiniciar ? 'reiniciar' : m.estado;
    const [estado, tom] = ESTADOS_HISTORICO[tipo];
    const trecho = pedido.replace(/\s+/g, ' ');
    const link = el('a', { class: 'historico-link', href: ROTA_HISTORICO + '/' + m.id, 'data-foco': 'pedido-' + m.id },
      el('span', { class: 'historico-ficha' }, el('span', {}, '#' + m.id, criadoEm ? ' · ' + criadoEm : null), etiqueta(estado, tom)),
      el('span', { class: 'historico-assunto' }, titulo || trecho || 'Pedido sem descrição'));
    const textoPesquisa = normalizarBusca([titulo, pedido, m.resumo, ...(m.historico || []).map((h) => h.txt)].join(' '));
    return { m, titulo, pedido, criadoEm, tipo, textoPesquisa, link, no: el('li', {}, link) };
  });
  const lista = el('ul', { id: 'historico-pedidos', 'aria-label': 'Pedidos encontrados' }, registros.map((r) => r.no));
  const opcoes = [['', 'Todas', registros.length], ...Object.entries(ESTADOS_HISTORICO).map(([k, valores]) =>
    [k, valores[2], registros.filter((r) => r.tipo === k).length]).filter(([, , n]) => n > 0)];
  const salvo = rascunhos.get('historico-filtro');
  let filtro = opcoes.some(([k]) => k === salvo) ? salvo : '';
  let mostrado;
  const botoes = opcoes.map(([k, nome, n]) => el('button', {
    type: 'button', class: 'filtro', 'data-foco': 'historico-filtro-' + k, onclick: () => {
      filtro = k;
      rascunhos.set('historico-filtro', k);
      lista.scrollTop = 0;
      filtrar();
    },
  }, nome, el('span', {}, n)));
  const limpar = el('button', { type: 'button', class: 'leve', 'data-foco': 'historico-limpar', onclick: () => {
    limparCampos(busca);
    filtro = '';
    rascunhos.delete('historico-filtro');
    lista.scrollTop = 0;
    filtrar();
    busca.focus();
  } }, 'Limpar filtros');
  const selecionado = registros.find((r) => String(r.m.id) === id);
  function filtrar() {
    const termo = normalizarBusca(busca.value);
    const numero = termo.match(/^#?(\d+)$/)?.[1];
    let primeiro, n = 0;
    for (const r of registros) {
      const corresponde = numero ? String(r.m.id) === numero : r.textoPesquisa.includes(termo);
      r.no.hidden = !!filtro && r.tipo !== filtro || !corresponde;
      if (!r.no.hidden) { primeiro ||= r; n++; }
    }
    const atual = selecionado || (!id && primeiro);
    for (const r of registros) {
      r.link.toggleAttribute('data-selecionado', r === atual);
      if (r === selecionado) r.link.setAttribute('aria-current', 'page');
      else r.link.removeAttribute('aria-current');
    }
    if (mostrado !== (atual || null)) {
      mostrado = atual || null;
      detalhe.replaceChildren(atual ? leituraHistorico(atual)
        : el('p', { class: 'estado-vazio', id: 'historico-pedido-titulo', tabindex: '-1' },
          id ? 'Esse pedido não está no histórico disponível.' : 'Nenhum pedido para exibir.'));
    }
    botoes.forEach((b, i) => b.setAttribute('aria-pressed', String(opcoes[i][0] === filtro)));
    quantidadePedidos.textContent = quantidade(n, 'pedido', 'pedidos');
    lista.hidden = !n;
    vazia.hidden = !!n || !registros.length;
    limpar.hidden = !busca.value && !filtro;
  }
  busca.addEventListener('input', () => { lista.scrollTop = 0; filtrar(); });
  filtrar();
  const resultados = el('div', { class: 'historico-resultados' },
    el('div', { class: 'historico-controles' }, busca,
      el('div', { class: 'historico-filtros', role: 'group', 'aria-label': 'Situação da melhoria' }, botoes),
      el('div', { class: 'historico-contagem' }, quantidadePedidos, limpar)), lista, vazia);
  const voltar = id ? el('a', { class: 'historico-voltar', href: ROTA_HISTORICO, 'data-foco': 'historico-voltar' }, '← Voltar aos pedidos') : null;
  return secao('historico', 'Histórico de melhorias', el('div', { class: 'historico-painel', 'data-pedido': id || null },
    resultados, el('div', { class: 'historico-detalhe' }, voltar, detalhe)));
}

const acaoMelhoria = (rotulo, corpo, op = {}) => botao(rotulo, corpo, { rota: '/api/melhorias', ...op });

function escreverMelhoria(pedido) {
  const novo = !pedido, chave = novo ? 'nova-melhoria' : 'ajuste-' + pedido.id, minimo = novo ? 8 : 2;
  const dica = novo ? 'Diga onde acontece, o que incomoda e como gostaria que funcionasse.' : 'Diga qual parte da proposta precisa mudar.';
  const t = campo(chave, 'textarea', { rows: novo ? '6' : '3', maxlength: '4000', 'aria-describedby': chave + '-dica ' + chave + '-erro' });
  const erro = el('p', { id: chave + '-erro', role: 'alert', class: 'erro', hidden: true });
  let enviado = '';
  t.addEventListener('input', () => { erro.hidden = true; t.removeAttribute('aria-invalid'); });
  return el('div', { class: 'escrever-melhoria' }, el('label', {}, novo ? 'O que você gostaria de melhorar?' : 'O que precisa mudar?', t),
    el('p', { class: 'suave', id: chave + '-dica' }, dica), erro,
    el('div', { class: 'botoes' }, acaoMelhoria(novo ? 'Enviar pedido' : 'Enviar ajuste', () => {
      if (t.value.trim().replace(/\s+/g, ' ').length < minimo) {
        erro.textContent = novo ? 'Descreva a melhoria com um pouco mais de detalhe.' : 'Escreva o ajuste antes de enviar.';
        erro.hidden = false;
        t.setAttribute('aria-invalid', 'true');
        t.focus();
        return null;
      }
      enviado = t.value;
      return novo ? { acao: 'nova', texto: enviado } : { acao: 'mudar', id: pedido.id, texto: enviado };
    }, { classe: 'on', chave: chave + '-enviar', depois: novo ? 'melhorias/em-andamento' : '',
      aoDar: () => { if (rascunhos.get(chave) === enviado) limparCampos(t); } })));
}

const DECISAO_MELHORIA = { debate: () => ['Autorizar execução', 'fazer'], pronta: (x) => (x.reinicio ? ['Aplicar e reiniciar', 'aplicar e reiniciar'] : ['Aplicar melhoria', 'aplicar']), falhou: () => ['Tentar de novo', 'fazer'] };
function cartaoMelhoria(x) {
  const status = { debate: x.esperaVoce ? 'Aguardando sua decisão' : 'Em análise', pronta: 'Aguardando sua decisão',
    fazendo: 'Em execução', publicando: 'Entrando no ar', falhou: 'Falhou' };
  const texto = x.estado === 'debate' ? x.resposta : ['pronta', 'falhou'].includes(x.estado) ? fraseInicial(x.resumo) : '';
  const acoes = {
    debate: x.esperaVoce ? ['Autorizar execução', 'fazer'] : ['Pedir resposta novamente', 'pensar'],
    pronta: x.reinicio ? ['Aplicar e reiniciar', 'aplicar e reiniciar'] : ['Aplicar melhoria', 'aplicar'],
    falhou: ['Tentar de novo', 'fazer'],
  }[x.estado];
  const somenteLeitura = x.estado === 'fazendo' || x.estado === 'publicando';
  return el('article', { class: 'cartao cartao-melhoria' },
    el('div', { class: 'melhoria-meta' }, el('span', { class: 'suave' }, '#' + x.id), etiqueta(status[x.estado] || x.rotulo, x.esperaVoce ? 'atencao' : 'info')),
    el('h4', { class: 'nome' }, x.titulo || x.texto || 'Melhoria ' + x.id),
    texto ? el('div', { class: 'melhoria-resposta' }, el('strong', {}, x.estado === 'debate' ? 'Proposta' : 'Resultado'), el('p', { class: 'quebra' }, texto)) : null,
    x.estado === 'pronta' && x.testes ? el('p', { class: 'suave' }, x.testes) : null,
    acoes ? el('div', { class: 'botoes' }, acaoMelhoria(acoes[0], { acao: acoes[1], id: x.id }, {
      classe: 'on', pergunta: acoes[1] === 'aplicar e reiniciar' ? 'Aplicar agora e reiniciar a ponte?' : '',
    })) : null,
    el('div', { class: 'melhoria-secundarias' },
      x.titulo && x.texto && x.titulo !== x.texto ? dobra('original-' + x.id, 'Ver pedido original', el('p', { class: 'quebra' }, x.texto)) : null,
      conversaMelhoria(x),
      somenteLeitura ? null : dobra('mudar' + x.id, 'Responder ou pedir ajuste', escreverMelhoria(x)),
      somenteLeitura ? null : acaoMelhoria('Descartar', { acao: 'descartar', id: x.id }, {
        classe: 'leve', rotuloLongo: 'Descartar melhoria ' + x.id, pergunta: 'Descartar a melhoria #' + x.id + '?',
      })));
}

function abaArvoreRoteada(d, parte) {
  return abaArvore(d);
}
function abaMelhorias(d, parte, id) {
  const l = d.melhorias || [];
  const abertas = l.filter((x) => !['aplicada', 'descartada'].includes(x.estado)).sort((a, b) => b.id - a.id);
  const encerradas = l.filter((x) => ['aplicada', 'descartada'].includes(x.estado)).sort((a, b) => b.id - a.id);
  const o = [cabecalho('Pedidos','Acompanhe pedidos, resultados, decisões e mudanças no projeto.'), subsecoes('melhorias', parte || 'em-andamento', [
    ['em-andamento', 'Em andamento', abertas.length], ['historico', 'Histórico', encerradas.length], ['novo-pedido', 'Novo pedido'],
  ])];
  if (parte === 'historico') return [...o, historicoMelhorias(encerradas, id)];
  if (parte === 'novo-pedido') return [...o, secao('novo-pedido', 'Novo pedido', el('div', { class: 'novo-pedido-grade' },
    el('div', { class: 'cartao' }, escreverMelhoria()), el('aside', { class: 'cartao' }, el('h3', {}, 'Como o pedido segue'),
      el('ol', { class: 'etapas-pedido' }, el('li', {}, 'Você descreve a mudança.'), el('li', {}, 'A proposta aparece em Em andamento para você revisar.'),
        el('li', {}, 'Quando estiver pronta, você decide se quer aplicar.')))))];
  if (parte === 'em-andamento' && id) {
    const pedido = abertas.find(x=>String(x.id)===id);
    const encerrado = encerradas.find(x=>String(x.id)===id);
    return [...o,el('div',{class:'botoes'},atalho('melhorias/em-andamento','Voltar aos pedidos')),
      secao('pedido-aberto','Pedido #'+id,pedido?cartaoMelhoria(pedido):encerrado?atalho('melhorias/historico/'+id,'Consultar pedido encerrado'):vazio('Este pedido não está disponível na leitura atual.'))];
  }
  const paradas = encerradas.filter((x) => x.faltaReiniciar);
  const ordemDecisao = { pronta: 0, debate: 1, falhou: 2 };
  const decidir = abertas.filter((x) => x.esperaVoce).sort((a, b) => (ordemDecisao[a.estado] ?? 3) - (ordemDecisao[b.estado] ?? 3));
  const acompanhando = abertas.filter((x) => !x.esperaVoce);
  const ordem=[...decidir,...acompanhando];
  const linhas=ordem.map(x=>({termo:[x.id,x.titulo,x.texto,x.resumo,x.estado].filter(Boolean).join(' '),
    tipo:x.estado==='falhou'?'falhou':x.esperaVoce?'decisao':x.estado==='fazendo'?'fazendo':'acompanhando',
    no:el('article',{class:'item melhoria-lista'},el('div',{class:'linha'},
      el('span',{class:'suave'},'#'+x.id),etiqueta(x.estado==='falhou'?'Falhou':x.esperaVoce?'Aguardando sua decisão':ESTADO_MELHORIA_REAL[x.estado]||x.rotulo||x.estado,x.esperaVoce?'atencao':'neutro')),
      el('h3',{},x.titulo||x.texto||'Melhoria '+x.id),
      x.esperaVoce && DECISAO_MELHORIA[x.estado] ? (([rotulo, acao]) => el('div',{class:'botoes'},acaoMelhoria(rotulo,{acao,id:x.id},{classe:'on',rotuloLongo:rotulo+': melhoria '+x.id,pergunta:acao==='aplicar e reiniciar'?'Aplicar agora e reiniciar a ponte?':''})))(DECISAO_MELHORIA[x.estado](x)):null,
      x.criado?el('p',{class:'suave'},'Criado '+quandoLeitura(x.criado)):null,
      x.resumo?el('p',{class:'melhoria-previa'},fraseInicial(String(x.resumo).slice(0,240))):null,
      el('div',{class:'botoes'},atalho('melhorias/em-andamento/'+x.id,'Abrir pedido',x.esperaVoce?'bt on':'bt')))}));
  return [...o, secao('em-andamento', 'Pedidos em andamento',
    paradas.length ? el('div', { class: 'cartao destaque' }, el('h3', { class: 'nome' }, 'Aguardando reinício'),
      el('p', {}, quantidade(paradas.length, 'melhoria aplicada aguarda o reinício', 'melhorias aplicadas aguardam o reinício')),
      el('div', { class: 'botoes' }, atalho('melhorias/historico/' + paradas[0].id, paradas.length === 1 ? 'Ver melhoria' : 'Ver última melhoria'), botaoReiniciar())) : null,
    el('div',{class:'resumo-areas'},...[[decidir.filter((x)=>x.estado!=='falhou').length,'Aguardando sua decisão'],[abertas.filter((x)=>x.estado==='falhou').length,'Falharam'],[acompanhando.filter((x)=>x.estado!=='falhou').length,'Em acompanhamento'],[paradas.length,'Aguardando reinício'],[encerradas.length,'Encerradas']].map(([n,t])=>el('div',{class:'cartao'},el('p',{class:'suave'},t),el('strong',{class:'g'},n)))),
    abertas.length?filtravel('melhorias-abertas','Buscar pedido ou número',[['','Todos'],['decisao','Aguardando sua decisão'],['fazendo','Em execução'],['falhou','Falhou'],['acompanhando','Em acompanhamento']],linhas,'lista','Nenhum pedido em andamento.','Nenhum pedido corresponde aos filtros.'):null,
    !abertas.length ? el('div', { class: 'cartao' }, vazio('Nenhum pedido em andamento.'),
      el('div', { class: 'botoes' }, atalho('melhorias/novo-pedido', 'Pedir melhoria', 'bt on'), encerradas.length ? atalho('melhorias/historico', 'Ver histórico') : null)) : null)];
}
const botaoReiniciar = (classe = '') => botao('Reiniciar o robô', {}, { rota: '/api/reiniciar', classe, pergunta: 'O robô faz os testes, reinicia e fica uns 2 minutos fora do ar. Pode ser agora?' });

// ---------- Árvore de acompanhamento ----------
// Cada pedido de melhoria vira um galho: desenvolvimento → publicação → no ar.
// Os estados vêm de d.melhorias (estado) e de /api/publicacoes (situacao), sem inventar dado novo.
const FASES_ARVORE = [
  ['pedido', 'Pedido', 'recebido'],
  ['desenvolvimento', 'Desenvolvimento', 'em andamento'],
  ['testes', 'Testes', 'conferindo'],
  ['publicacao', 'Publicação', 'enviando'],
  ['no-ar', 'No ar', 'publicado'],
];
const ESTADO_MELHORIA_FASE = {
  debate: 'desenvolvimento', fazendo: 'desenvolvimento', pronta: 'testes', publicando: 'publicacao', falhou: 'desenvolvimento',
  aplicada: 'publicacao', descartada: 'pedido',
};
const SITUACAO_PUBLICACAO_FASE = {
  fila: 'publicacao', integrando: 'publicacao', testando: 'testes', publicando: 'publicacao',
  publicada: 'no-ar', conflito: 'publicacao', falhou: 'publicacao', rejeitada: 'publicacao',
};
const TOM_FASE = { pedido: 'neutro', desenvolvimento: 'aviso', testes: 'aviso', publicacao: 'aviso', 'no-ar': 'bom' };
function faseDoPedido(m, pub) {
  if (pub && SITUACAO_PUBLICACAO_FASE[pub.situacao]) return SITUACAO_PUBLICACAO_FASE[pub.situacao];
  return ESTADO_MELHORIA_FASE[m.estado] || 'pedido';
}
const ESTADO_MELHORIA_REAL={debate:'Em análise',fazendo:'Em execução',pronta:'Aguardando sua decisão',publicando:'Entrando no ar',falhou:'Falhou',aplicada:'Aplicada',descartada:'Descartada'};
function galhoArvore(m) {
  const situacao=m.faltaReiniciar?'Aguardando reinício':m.estado==='falhou'?'Falhou':m.esperaVoce?'Aguardando sua decisão':ESTADO_MELHORIA_REAL[m.estado]||m.estado||'Sem estado';
  return el('article',{class:'arvore-galho'},el('div',{class:'arvore-cabeca'},el('span',{class:'arvore-id'},'#'+m.id),
    el('span',{class:'arvore-assunto'},String(m.titulo||m.texto||'Pedido '+m.id).slice(0,140)),etiqueta(situacao,m.estado==='falhou'||m.faltaReiniciar?'aviso':'neutro')),
    m.resumo?el('p',{class:'suave arvore-detalhe'},fraseInicial(String(m.resumo).slice(0,240))):null);
}
// ---------- publicações ao vivo (T-0046): a fila única e as edições do Chat na mesma lista ----------
const pubVivo = { dados: null, falha: 0, lendo: false, acao: '' };
const FASES_PUB = ['Na fila', 'Testes', 'Seu ok', 'Instalação', 'No ar'];
const QUEM_PUB = { github: 'GitHub', claude: 'Claude', codex: 'Codex', deepseek: 'DeepSeek', melhorias: 'Melhoria', autocorrecao: 'Autocorreção' };
const PROBLEMA_PUB = ['falhou', 'conflito', 'rejeitada'];
const quemPub = (q) => QUEM_PUB[q] || maiuscula(String(q || 'agente'));
const tipoPub = (p) => (p.situacao === 'publicada' ? 'publicadas' : p.situacao === 'pausada' ? 'pausadas' : p.situacao === 'retirada' ? 'retiradas' : PROBLEMA_PUB.includes(p.situacao) ? 'problemas' : p.situacao === 'aguardando' ? 'aguardando' : 'ativas');
function rotuloPub(p) {
  if (p.situacao === 'publicada') return 'No ar';
  if (p.situacao === 'pausada') return 'Retirada temporariamente';
  if (p.situacao === 'retirada') return 'Retirada da fila';
  if (p.situacao === 'falhou') return 'Não subiu';
  if (p.situacao === 'conflito') return 'Não subiu: conflito';
  if (p.situacao === 'rejeitada') return 'Rejeitada';
  if (p.situacao === 'aguardando') return 'Esperando seu ok';
  if (p.situacao === 'publicando') return 'Instalando agora';
  if (p.fase === 3) return p.situacao === 'fila' ? 'Autorizada, vai começar' : 'Preparando a instalação';
  return { fila: 'Na fila', integrando: 'Juntando ao código', testando: 'Testando' }[p.situacao] || p.situacao;
}
function motivoPub(p) {
  if (p.situacao === 'conflito') return 'Mexe no mesmo trecho que outra mudança e não deu para juntar sozinho. A versão no ar não mudou' + (p.ramo ? ' e o trabalho ficou guardado em ' + p.ramo + '.' : '.');
  if (p.situacao !== 'falhou') return '';
  return (/testes? (?:falharam|falhou)|✖/i.test(p.texto || '') ? 'Quebrou testes que funcionavam, então não foi instalada.' : 'A publicação não terminou.') + ' O trabalho continua guardado.';
}
const ACOES_PUB = {
  'confirmar-ok': { rotulo: 'Confirmar OK e publicar', classe: 'on' },
  'confirmar-instalacao': { rotulo: 'Confirmar instalação', classe: 'on' },
  pausar: { rotulo: 'Retirar temporariamente', classe: 'pub-pausar' },
  retomar: { rotulo: 'Devolver à fila', classe: 'pub-retomar' },
  retirar: { rotulo: 'Retirar de vez', classe: 'pub-retirar', pergunta: 'Retirar esta mudança da fila de vez? Ela não será publicada por aqui.' },
};
async function agirPublicacao(p, acao, botao) {
  const def = ACOES_PUB[acao];
  if (!def || pubVivo.acao) return;
  if (def.pergunta && !confirm(acentuar(def.pergunta))) return;
  pubVivo.acao = p.id + ':' + acao;
  if (botao) { botao.disabled = true; botao.textContent = 'Aguarde…'; }
  try {
    const r = await api('/api/publicacoes/acao', { id: p.id, acao });
    avisar(r.texto || 'Feito.');
  } catch (e) {
    if (e.status === 401) { pubVivo.acao = ''; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    avisar(e.status ? e.message : 'A conexão caiu. Atualize para conferir a ação.', true);
  } finally {
    pubVivo.acao = '';
    if (botao?.isConnected) { botao.disabled = false; botao.textContent = def.rotulo; }
    if (D && destinoAtual()[0] === 'arvore') {
      try { pubVivo.dados = await api('/api/publicacoes'); pubVivo.falha = 0; } catch { /* mantém a última leitura */ }
      desenhar();
    }
  }
}
function botoesPublicacao(p) {
  const acoes = p.chat ? [] : (p.acoes || []).filter((a) => ACOES_PUB[a]);
  if (!acoes.length) return null;
  return el('div', { class: 'botoes pub-acoes', role: 'group', 'aria-label': 'Ações desta mudança' }, acoes.map((acao) => {
    const def = ACOES_PUB[acao], ocupado = !!pubVivo.acao;
    return el('button', { type: 'button', class: def.classe, disabled: ocupado, 'aria-disabled': String(ocupado),
      'data-foco': 'pub-acao-' + p.id + '-' + acao,
      onclick: (ev) => { ev.preventDefault(); agirPublicacao(p, acao, ev.currentTarget); } }, def.rotulo);
  }));
}
function galhoPublicacao(p) {
  const ruim = PROBLEMA_PUB.includes(p.situacao), tipo = tipoPub(p), motivo = motivoPub(p);
  const classe = 'arvore-galho' + (ruim ? ' pub-ruim' : p.situacao === 'pausada' ? ' pub-pausada' : p.situacao === 'retirada' ? ' pub-retirada' : '');
  const tom = tipo === 'publicadas' ? 'bom' : p.situacao === 'pausada' ? 'aviso' : tipo === 'retiradas' ? 'neutro' : ruim || tipo === 'aguardando' ? 'aviso' : 'neutro';
  const acoes = botoesPublicacao(p);
  return el('article', { class: classe },
    el('div', { class: 'arvore-cabeca' }, el('span', { class: 'arvore-id' }, quemPub(p.quem) + ' · ' + (p.commit || String(p.id).slice(0, 8))),
      el('span', { class: 'arvore-assunto' }, tituloLimpo(p.titulo)), etiqueta(rotuloPub(p), tom)),
    el('ol', { class: 'pub-passos', 'aria-label': 'Etapas' }, FASES_PUB.map((nome, i) => {
      const fim = p.situacao === 'publicada', estado = i === p.fase && ruim ? 'ruim' : i < p.fase || fim ? 'feito' : i === p.fase ? 'atual' : '';
      return el('li', { class: estado, 'aria-current': estado === 'atual' ? 'step' : null }, el('i', { 'aria-hidden': 'true' }, estado === 'ruim' ? '✕' : estado === 'feito' ? '✓' : estado === 'atual' ? '●' : ''),
        el('span', {}, nome), el('small', {}, estado && p.horas?.[i] ? quandoLeitura(p.horas[i]).replace('hoje às ', '') : ''));
    })),
    motivo ? el('p', { class: 'pub-motivo' }, motivo) : null,
    p.levou?.length > 1 ? dobra('pub-levou-' + p.id, 'Ver os ' + p.levou.length + ' commits desta publicação',
      el('ul', { class: 'pub-levou' }, p.levou.map((c) => el('li', {}, el('span', { class: 'arvore-id' }, c.split(' ')[0]), ' ' + c.slice(c.indexOf(' ') + 1))))) : null,
    ruim && p.texto ? dobra('pub-' + p.id, 'Ver o erro', el('pre', { class: 'log', tabindex: '0' }, p.texto))
      : p.texto && p.situacao !== 'publicada' ? el('p', { class: 'suave arvore-detalhe' }, p.texto) : null,
    acoes);
}
/** Uma frase sobre o que está acontecendo agora, com o que é mais importante primeiro. */
function agoraPublicacao(a) {
  const itens = a.itens, so = (f) => itens.filter(f), nomes = (l) => l.slice(0, 3).map((p) => tituloLimpo(p.titulo)).join('; ') + (l.length > 3 ? ' e mais ' + (l.length - 3) : '');
  const instalando = so((p) => p.situacao === 'publicando'), preparando = so((p) => p.fase === 3 && ['fila', 'integrando', 'testando'].includes(p.situacao));
  const testando = so((p) => p.fase < 2 && ['integrando', 'testando'].includes(p.situacao)), fila = so((p) => p.fase === 0 && p.situacao === 'fila');
  const pausadas = so((p) => p.situacao === 'pausada');
  const avisos = [];
  if (pubVivo.falha >= 2) avisos.push(instalando.length || preparando.length ? ['🔄', 'A ponte está reiniciando com a versão nova', 'É normal ficar uns 2 minutos fora do ar. Esta tela volta sozinha, e pode pedir a senha de novo.', 'bom'] : ['⚠️', 'A ponte não está respondendo', 'O que aparece abaixo é a última leitura.', 'ruim']);
  else if (instalando.length) avisos.push(['🚀', 'Publicação em andamento', nomes(instalando) + '. A ponte reinicia e esta tela pode cair por uns 2 minutos.', 'bom']);
  else if (preparando.length) avisos.push(['🚀', 'Você autorizou: a publicação está começando', nomes(preparando), 'bom']);
  if (a.publicador === false) avisos.push(['⚠️', 'O publicador está parado', 'Nada vai ser testado nem publicado até ele voltar.', 'ruim']);
  if (testando.length) avisos.push(['🧪', 'Testando ' + quantidade(testando.length, 'mudança', 'mudanças'), nomes(testando), '']);
  else if (fila.length) avisos.push(['⏳', quantidade(fila.length, 'mudança', 'mudanças') + ' na fila', nomes(fila), '']);
  if (a.lote) avisos.push(['✋', 'Lote ' + a.lote.n + ' testado, esperando seu ok', quantidade(a.lote.itens, 'mudança', 'mudanças') + '. ' + (a.lote.perguntado ? 'A pergunta está no grupo Meu.' : testando.length || fila.length ? 'A pergunta vai para o grupo Meu quando os testes terminarem.' : 'A pergunta vai para o grupo Meu em alguns minutos.'), 'aviso']);
  if (pausadas.length) avisos.push(['⏸️', quantidade(pausadas.length, 'mudança retirada temporariamente', 'mudanças retiradas temporariamente'), nomes(pausadas) + '. Devolva à fila quando quiser.', '']);
  if (!avisos.length) avisos.push(['✅', 'Nada em andamento', 'Tudo o que foi autorizado já está no ar.', 'bom']);
  return el('div', { class: 'pub-agora', role: 'status' }, avisos.map(([i, t, x, c]) => el('div', { class: 'cartao ' + c }, el('span', { 'aria-hidden': 'true' }, i), el('div', {}, el('strong', {}, t), el('p', { class: 'suave' }, x)))),
    a.noAr?.commit ? el('p', { class: 'suave' }, 'Versão no ar: ' + a.noAr.commit + (a.noAr.em ? ', desde ' + quandoLeitura(Date.parse(a.noAr.em)) : '')) : null);
}
async function lerPublicacoes() {
  if (pubVivo.lendo || !csrf || document.visibilityState !== 'visible' || destinoAtual()[0] !== 'arvore') return;
  pubVivo.lendo = true;
  try { pubVivo.dados = await api('/api/publicacoes'); pubVivo.falha = 0; }
  catch (e) {
    if (e.status === 401) { pubVivo.lendo = false; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    pubVivo.falha = Math.min(2, pubVivo.falha + 1);
  }
  pubVivo.lendo = false;
  if (D && destinoAtual()[0] === 'arvore') desenhar(); // só refaz a tela se algo mudou
}
setInterval(lerPublicacoes, 4000);
function abaArvore(d) {
  setTimeout(() => { if (!pubVivo.dados) lerPublicacoes(); }, 0);
  const melhorias = (d.melhorias || []).slice().sort((a, b) => b.id - a.id), a = pubVivo.dados || d.acompanhamento;
  const pedidos = melhorias.map((m) => ({ termo: [m.id, m.titulo, m.texto, ESTADO_MELHORIA_REAL[m.estado]].filter(Boolean).join(' '),
    tipo: ['aplicada', 'descartada'].includes(m.estado) ? 'encerradas' : 'ativas', no: galhoArvore(m) }));
  const conta = (t) => (a?.itens || []).filter((p) => tipoPub(p) === t).length;
  const cartoes = [[conta('ativas'), 'Em andamento'], [conta('aguardando'), 'Esperando seu ok'], [conta('problemas'), 'Não subiram'], [conta('publicadas') + (a?.publicadasForaDaLista || 0), 'No ar (total; a lista mostra as mais recentes)']];
  if (a && !a.erro) { if (conta('pausadas')) cartoes.push([conta('pausadas'), 'Retiradas temporariamente']); if (conta('retiradas')) cartoes.push([conta('retiradas'), 'Retiradas de vez']); }
  return [cabecalho('Publicações', 'Acompanhe cada mudança, da fila até entrar no ar. Atualiza sozinho.'),
    secao('publicacoes', 'Publicações', !a || a.erro ? el('p', { class: a?.erro ? 'erro' : 'suave' }, a?.erro ? 'Não consegui ler a fila de publicação.' : 'Lendo a fila de publicação…') : [
      agoraPublicacao(a),
      el('div', { class: 'resumo-areas pub-contas' }, cartoes.map(([n, t]) => el('div', { class: 'cartao' }, el('p', { class: 'suave' }, t), el('strong', { class: 'g' }, n)))),
      filtravel('publicacoes', 'Buscar mudança, agente ou versão', [['', 'Todas'], ['ativas', 'Em andamento'], ['aguardando', 'Esperando seu ok'], ['pausadas', 'Retiradas temporariamente'], ['problemas', 'Não subiram'], ['retiradas', 'Retiradas de vez'], ['publicadas', 'No ar']],
        a.itens.map((p) => ({ termo: [p.id, p.quem, quemPub(p.quem), p.titulo, rotuloPub(p), p.commit].filter(Boolean).join(' '), tipo: tipoPub(p), no: galhoPublicacao(p) })), 'arvore', 'Nenhuma publicação registrada.', 'Nenhuma publicação corresponde aos filtros.')]),
    a?.rejeitadas?.length ? dobra('pub-rejeitadas', 'Rejeitadas e substituídas (' + a.rejeitadas.length + ')', lista(a.rejeitadas.map((p) => el('article', { class: 'item' }, el('strong', {}, p.titulo), el('p', { class: 'suave quebra' }, [quemPub(p.quem), p.commit, p.texto].filter(Boolean).join(' · ')))))) : null,
    secao('arvore', 'Mudanças, uma a uma', filtravel('arvore-pedidos', 'Buscar pedido', [['', 'Todos'], ['ativas', 'Em andamento'], ['encerradas', 'Encerrados']], pedidos, 'arvore', 'Nenhum pedido registrado.', 'Nenhum pedido corresponde aos filtros.'))];
}

