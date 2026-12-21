'use strict';
function marcaPainel() {
  return el('div', { class: 'marca-painel' }, el('span', { class: 'marca-icone', 'aria-hidden': 'true' }, '↔'),
    el('span', {}, 'Painel da ponte'));
}
function montarPainel() {
  const links = ABAS.map(([k, ic, titulo]) => el('a', { href: '#' + k, 'data-aba': k },
    icone(ic), el('span', {}, titulo), k === 'hoje' ? el('b', { id: 'contagem', hidden: true, 'aria-hidden': 'true' }) : null));
  const topo = el('header', { class: 'topo' }, el('div', { class: 'topo-interno' },
    marcaPainel(),
    el('div', { class: 'acoes-topo' }, atalho('busca', [icone('⌕'), el('span', {}, 'Buscar')], 'bt busca-painel'), el('p', { class: 'conexao', id: 'whatsapp', role: 'status' }),
      el('button', { id: 'atualizar', class: 'atualizar', type: 'button', onclick: () => {
        if (!emAcao) { atualizacaoPedida = true; carregar(); }
      } }, icone('↻'), el('span', {}, 'Atualizar')))));
  raiz.replaceChildren(el('div', { class: 'painel' },
    el('a',{class:'pular-conteudo',href:'#conteudo',onclick:ev=>{
      ev.preventDefault();
      const principal=document.getElementById('conteudo');
      principal?.focus({preventScroll:true});
      principal?.scrollIntoView({block:'start'});
    }},'Pular para o conteúdo'),
    el('aside', { class: 'lateral' }, marcaPainel(), el('nav', { class: 'nav-principal', 'aria-label': 'Áreas do painel' }, links, el('button', { type: 'button', class: 'nav-mais', 'aria-expanded': 'false', onclick: (ev) => { const aberto = ev.currentTarget.parentElement.classList.toggle('mais-aberto'); ev.currentTarget.setAttribute('aria-expanded', String(aberto)); } }, el('span', { class: 'simbolo', 'aria-hidden': 'true' }, '⋯'), el('span', {}, 'Mais')))),
    el('div', { class: 'area' }, topo, el('div', { class: 'pagina' },
      el('div', { class: 'contexto-pagina' },
        el('div', { class: 'contexto-local' }, el('nav', { id: 'local-painel', class:'caminho-painel', 'aria-label':'Caminho de navegação' }),
          el('time', { id: 'leitura-painel', class: 'suave' }),el('span',{id:'leitura-fontes',class:'suave'}),el('span',{id:'leitura-secao',class:'suave',hidden:true})),
        botaoTema()),
      el('p', { id: 'falha-leitura', class: 'destaque', role: 'status', hidden: true }),
      el('main', { id: 'conteudo', tabindex:'-1' })))));
}

function atualizarCabecalho() {
  const whatsapp = document.getElementById('whatsapp');
  if (!whatsapp) return;
  const estacao = D.servidor?.estacao;
  const tipo = falhaLeitura || !estacao ? 'neutro' : !estacao.ok || !estacao.pronto ? 'atencao' : 'bom';
  const texto = falhaLeitura || !estacao ? 'Sem status recente' : !estacao.ok ? 'WhatsApp fora do ar'
    : estacao.pronto ? 'WhatsApp conectado' : 'WhatsApp desconectado';
  if (whatsapp.textContent !== texto) {
    whatsapp.className = 'conexao ' + tipo;
    whatsapp.textContent = texto;
  }
  const leitura = document.getElementById('leitura-painel');
  if (leitura) {
    leitura.textContent = ultimaLeitura ? 'Tela atualizada ' + quandoLeitura(ultimaLeitura.getTime()) : 'Sem leitura completa confirmada';
    const porFonte = document.getElementById('leitura-fontes');
    if (porFonte) porFonte.textContent = D ? textoLeituraPorFonte(D) : '';
    if (ultimaLeitura) leitura.dateTime = ultimaLeitura.toISOString(); else leitura.removeAttribute('datetime');
    leitura.classList.toggle('leitura-desatualizada', falhaLeitura);
  }
  const [aba, parte, id] = destinoAtual();
  const secaoLida = document.getElementById('leitura-secao');
  if (secaoLida) {
    const area = ATUALIZACOES[aba+'/'+parte] || (aba === 'melhorias' ? 'melhorias' : '');
    const mostrar = !!leituraParcial && area === leituraParcial.area && !id;
    secaoLida.hidden = !mostrar;
    if (mostrar) secaoLida.textContent = 'Atualização desta seção: ' + quandoLeitura(leituraParcial.em);
  }
  const local = document.getElementById('local-painel');
  if (local) {
    const caminho = caminhoPainel(aba,parte,id), versao = caminho.map(i=>i.destino).join('|');
    if (local.dataset.caminho !== versao) {
      local.dataset.caminho = versao;
      local.replaceChildren(el('ol',{},caminho.map((i,pos)=>el('li',{},
        pos === caminho.length-1 ? el('span',{'aria-current':'page'},i.nome) : atalho(i.destino,i.nome,'caminho-link')))));
    }
  }
  const falha = document.getElementById('falha-leitura');
  falha.hidden = !falhaLeitura;
  if (falhaLeitura) falha.textContent = 'Não consegui atualizar. A tela foi atualizada pela última vez ' +
    (ultimaLeitura ? quandoLeitura(ultimaLeitura.getTime()) : 'indisponível') + '. Use Atualizar para tentar novamente.';
  const b = document.getElementById('atualizar');
  if (!buscaAtual) atualizacaoPedida = false;
  b.setAttribute('aria-busy', String(atualizacaoPedida));
  b.lastChild.textContent = atualizacaoPedida ? 'Atualizando…' : 'Atualizar';
  const n = (D.hoje || []).length, contagem = document.getElementById('contagem');
  contagem.hidden = !n;
  contagem.textContent = n;
  const hoje = document.querySelector('[data-aba="hoje"]');
  hoje.setAttribute('aria-label', n ? 'Hoje, ' + n + (n === 1 ? ' pendência' : ' pendências') : 'Hoje');
}

function dadosVisiveis(aba, parte) {
  const d = D;
  if (aba === 'busca') return buscaPainel;
  if (aba === 'hoje' && parte === 'agenda') return agendaPainel;
  if (aba === 'hoje' && parte === 'conversas') return d.conversas;
  if (aba === 'hoje' && parte === 'tarefas') return [d.tarefas, d.autorizacoes];
  if (aba === 'hoje' && parte === 'documentos') return d.documentos;
  if (aba === 'hoje') return [new Date().toDateString(), d.hoje, d.compromissos, d.dia?.contas?.aPagar, d.dia?.livre?.livre, d.dia?.estoque, !!d.dia];
  if (aba === 'dinheiro' && parte === 'extrato') return extratoPainel;
  if (aba === 'dinheiro') return [parte === 'gastos' && destinoAtual()[2] ? gastoAberto : null, d.resumo, d.dia, d.meses, d.porCategoria, d.combustivel, d.banco, d.gastos];
  if (aba === 'casa' && (parte === 'carrinho' || parte === 'compras')) return [d.dia?.entregas, painelCompras, cotacaoCompras, sugestoesCompras, d.encomendas, d.maisCompra];
  if (aba === 'casa' && parte === 'encomendas') return d.encomendas;
  if (aba === 'casa') return [!!d.dia, parte === 'assistente' ? d.dia?.assistente : null,
    d.dia?.previsao, d.dia?.filaCasa, d.encomendas, d.dia?.orcamento?.previstosPorMes, d.dia?.orcamento?.divergencias, d.dia?.orcamento?.mes, d.dia?.orcamento?.linhas, d.dia?.orcamento?.semValor, d.dia?.orcamento?.aConferir,
    d.dia?.recorrencia?.configuradas, d.dia?.recorrencia?.sugestoes, d.dia?.lotes?.itens, d.dia?.eventosCasa, d.dia?.monitoramento,
    d.dia?.appsLojas, d.dia?.sugestoesNomes, d.dia?.equipamentos, d.dia?.vencimentosCasa, d.dia?.entregas, d.dia?.economia, d.dia?.precosDaLista, d.dia?.estoque, d.dia?.contasCasa, ['', 'resumo','compras'].includes(parte) ? d.maisCompra : null, ['', 'resumo','lista', 'estoque', 'precos', 'ofertas'].includes(parte) ? d.dia?.precos : null,
    ['', 'resumo','lista', 'ofertas', 'precos'].includes(parte) ? d.dia?.ofertasLocais : null, ['', 'resumo','bem-estar'].includes(parte) ? d.bemEstar : null, d.avisos];
  if (aba === 'aspirador') { const a = aspiradorPainel; return [a.dados, a.erro, a.lendoEstado, a.acao, confirmaAspirador && [confirmaAspirador.onde, confirmaAspirador.texto, confirmaAspirador.detalhe], versaoFormAspirador, emAcao]; }
  if (aba === 'arvore') return [d.melhorias, pubVivo.dados || d.acompanhamento, pubVivo.falha >= 2];
  if (aba === 'robo' && parte === 'memoria') return painelMemoria;
  if (aba === 'robo' && parte === 'integracoes') return [d.integracoes, conexaoMercadoLivre];
  const s = d.servidor || {};
  return [s.estacao, s.memoria?.total ? Math.round((1 - s.memoria.livre / s.memoria.total) * 100) : null, s.disco, s.nome,
    s.plataforma, s.node, s.processoMb, d.ias, d.agentes, d.avisos, d.opcoes, registro, d.metricasWhatsApp, d.entregaAvisos, d.rotinas, d.integracoes, d.auditoria, d.autorizacoes, d.diagnostico, d.estadoDisco];
}

function desenhar({ navegar = false } = {}) {
  const [aba, parte, id] = destinoAtual();
  garantirChat(aba, parte);
  if (!document.getElementById('conteudo')) montarPainel();
  atualizarCabecalho();
  const principal = document.getElementById('conteudo');
  const historico = aba === 'melhorias' && parte === 'historico';
  const pedidoAnterior = historico ? principal.querySelector('.historico-painel')?.dataset.pedido : null;
  const versao = JSON.stringify([aba, parte, id, dadosVisiveis(aba, parte)]);
  if (versao !== telaAtual) {
    for (const d of principal.querySelectorAll('[data-dobra]')) {
      if (d.open) abertos.add(d.dataset.dobra);
      else abertos.delete(d.dataset.dobra);
    }
    const ativo = principal.contains(document.activeElement) ? document.activeElement : null;
    const chave = ativo?.dataset.foco;
    const sec = ativo?.closest('section')?.id;
    const posicao = [ativo?.selectionStart, ativo?.selectionEnd];
    const y = scrollY;
    const yLista = historico ? principal.querySelector('#historico-pedidos')?.scrollTop : null;
    const navAnterior = principal.querySelector('.subnav.paginas');
    const rolagemNav = navAnterior?.scrollLeft;
    const chatAnterior = principal.querySelector('.chat-mensagens');
    const rolagemChat = chatAnterior ? { ia: chatAnterior.dataset.chatIa, topo: chatAnterior.scrollTop,
      pertoDoFim: chatAnterior.scrollHeight - chatAnterior.clientHeight - chatAnterior.scrollTop <= 72 } : null;
    // cada tela devolve uma lista que pode ter listas dentro e itens vazios (null): o navegador escreveria "null" e "[object HTMLElement]" na tela
    principal.dataset.aba = aba;
    principal.replaceChildren(...[telas[aba](D, parte, id)].flat(Infinity).filter((no) => no instanceof Node));
    const nav = principal.querySelector('.subnav.paginas');
    if (nav) {
      if (!navegar && rolagemNav != null) nav.scrollLeft = rolagemNav;
      else {
        const atual = nav.querySelector('[aria-current="page"]');
        if (atual) {
          const a = atual.getBoundingClientRect(), n = nav.getBoundingClientRect();
          if (a.left < n.left) nav.scrollLeft += a.left-n.left-8;
          else if (a.right > n.right) nav.scrollLeft += a.right-n.right+8;
        }
      }
    }
    const listaPedidos = principal.querySelector('#historico-pedidos');
    if (listaPedidos && yLista) listaPedidos.scrollTop = yLista;
    const conversa = principal.querySelector('.chat-mensagens');
    if (conversa) conversa.scrollTop = !navegar && rolagemChat && rolagemChat.ia === conversa.dataset.chatIa && !rolagemChat.pertoDoFim ? rolagemChat.topo : conversa.scrollHeight;
    telaAtual = versao;
    const titulo = principal.querySelector('h1')?.textContent;
    if (titulo) document.title = (parte && NOMES_SECOES[parte] && NOMES_SECOES[parte] !== titulo ? NOMES_SECOES[parte]+' — ' : '') + titulo + ' | Painel da ponte';
    if (!navegar) {
      if (chave) {
        const proximo = [...principal.querySelectorAll('[data-foco]')].find((e) => e.dataset.foco === chave && !e.closest('[hidden]'));
        const destino = proximo || document.getElementById(sec + '-titulo') || principal.querySelector('h1');
        destino?.focus({ preventScroll: true });
        if (proximo && posicao[0] != null && typeof proximo.setSelectionRange === 'function') proximo.setSelectionRange(...posicao);
      }
      scrollTo(0, y);
    }
  }
  for (const link of document.querySelectorAll('[data-aba]')) {
    if (link.dataset.aba === aba) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (navegar) {
    if (historico && id) {
      document.getElementById('historico-pedido-titulo')?.focus({ preventScroll: true });
      scrollTo(0, 0);
      return;
    }
    if (historico && pedidoAnterior) {
      const linha = principal.querySelector('[data-foco="pedido-' + pedidoAnterior + '"]');
      if (linha && !linha.closest('[hidden]')) {
        linha.focus({ preventScroll: true });
        linha.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
    const alvo = (aba === 'hoje' && parte === 'agenda' && id && document.getElementById('agenda-registro-' + id)) ||
      (parte && document.getElementById(parte + '-titulo'));
    (alvo || principal.querySelector('h1'))?.focus({ preventScroll: true });
    if (alvo && aba === 'hoje') alvo.scrollIntoView({ block: 'start' });
    else scrollTo(0, 0);
  }
}

function agendarLeitura() {
  clearTimeout(logo);
  const andamento = D?.banco?.carregando || D?.dia?.precos?.some((p) => p.verificando || ['buscando', 'fila'].includes(p.tipo))
    || D?.melhorias?.some((m) => m.estado === 'fazendo');
  logo = setTimeout(() => {
    if (csrf && !emAcao && document.visibilityState === 'visible') carregar({ emFundo: true });
    else if (csrf) agendarLeitura();
  }, andamento && !falhaLeitura ? 6000 : 60000);
}
function mostrarErroInicial(tentar) {
  raiz.replaceChildren(el('main', { class: 'entrada' }, el('div', { class: 'entrar cartao' },
    marcaPainel(), el('h1', {}, 'Painel indisponível'), el('p', { class: 'suave' }, 'Confira a conexão com o robô. No acesso remoto, reabra o painel para renovar a autenticação.'),
    el('button', { class: 'on', type: 'button', onclick: tentar }, 'Tentar novamente'),
    el('button', { type: 'button', onclick: () => location.reload() }, 'Reabrir painel'))));
}
function abrirLogin(msg, semSenha) {
  csrf = '';
  D = null;
  conexaoMercadoLivre = null;
  requisicaoConexaoMercadoLivre = null;
  formConexaoMercadoLivre = null;
  telaAtual = '';
  registro = null;
  ultimaLeitura = null;
  leituraParcial = null;
  document.title = 'Painel da ponte';
  falhaLeitura = false;
  clearTimeout(logo);
  clearTimeout(esperaGastos);
  clearTimeout(sumir);
  recado.className = '';
  recado.textContent = '';
  rascunhos.clear();
  agendaPainel = { itens: null, erro: false };
  leituraCompletaEm = 0;
  requisicaoAgenda = null;
  buscaPainel = buscaVazia();
  gastoAberto = null;
  painelMemoria = null;
  requisicaoMemoria = null;
  aspiradorPainel = { dados: null, erro: false, lendoEstado: false, acao: '', lidoEm: 0 };
  requisicaoAspirador = null;
  formAspirador = null;
  confirmaAspirador = null;
  painelCompras = { dados: null, erro: false };
  cotacaoCompras = null;
  planoSincronizacao = null;
  leituraCarrinhoExterno = null;
  sugestoesCompras = null;
  requisicaoCompras = null;
  abertos.clear();
  conversas.clear();
  chatEmTela = '';
  consultaEmVoo = '';
  repetirLeitura = false;
  telaLogin(semSenha, msg);
}
const ATUALIZACOES = {
  'hoje/documentos': 'documentos', 'hoje/tarefas': 'tarefas', 'hoje/conversas': 'conversas',
  'robo/notificacoes': 'notificacoes', 'robo/integracoes': 'integracoes', 'robo/auditoria': 'auditoria', 'robo/autorizacoes': 'autorizacoes', 'dinheiro/gastos': 'gastos',
};
function carregar({ emFundo = false } = {}) {
  // Filtros e página da lista de gastos vão na URL: o servidor devolve só o recorte pedido.
  const [aba, parte, id] = destinoAtual();
  // No máximo um minuto entre as leituras completas, para atualizar também o cabeçalho.
  const parcial = D && emFundo && !falhaLeitura && Date.now() - leituraCompletaEm < 60000 && !id;
  const area = parcial ? ATUALIZACOES[aba + '/' + parte] || (aba === 'melhorias' ? 'melhorias' : '') : '';
  const parametros = new URLSearchParams(consultaGastos());
  if (area) parametros.set('area', area);
  if (aba === 'hoje' && parte === 'documentos' && id) parametros.set('documento', id);
  const consulta = parametros.toString();
  if (buscaAtual) {
    if (consulta !== consultaEmVoo) repetirLeitura = true;
    return buscaAtual;
  }
  const token = csrf;
  consultaEmVoo = consulta;
  buscaAtual = api('/api/dados' + (consulta ? '?' + consulta : '')).then((dados) => {
    if (csrf !== token) return;
    const primeira = !D;
    D = area ? { ...D, ...dados } : dados;
    if (!area) {
      leituraCompletaEm = Date.now();
      ultimaLeitura = new Date(leituraCompletaEm);
      leituraParcial = null;
    } else leituraParcial = {area,em:Date.now()};
    falhaLeitura = false;
    desenhar({ navegar: primeira && !!destinoAtual()[1] });
    if (destinoAtual().slice(0, 2).join('/') === 'hoje/agenda') carregarAgenda();
    const [aba, parte, id] = destinoAtual();
    if (telaDoCarrinho()) carregarCompras();
    if (aba === 'robo' && parte === 'memoria') carregarMemoria();
    if (aba === 'aspirador' && !aspiradorPainel.dados) entrarAspirador();
    if (aba === 'robo' && parte === 'integracoes' && !conexaoMercadoLivre) carregarConexaoMercadoLivre();
    if (aba === 'dinheiro' && parte === 'gastos' && id) carregarGasto(id);
    if (aba === 'dinheiro' && parte === 'extrato') carregarExtrato();
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else if (e.acessoRemoto) { abrirLogin('A autenticação externa expirou.'); mostrarErroInicial(iniciar); }
    else if (!D) mostrarErroInicial(carregar);
    else falhaLeitura = true;
  }).finally(() => {
    buscaAtual = null;
    if (!csrf) return;
    if (D) atualizarCabecalho();
    if (repetirLeitura) { repetirLeitura = false; carregar(); }
    else agendarLeitura();
  });
  if (D) atualizarCabecalho();
  return buscaAtual;
}
async function iniciar() {
  aplicarTema(temaSalvo());
  try {
    const s = await api('/api/sessao');
    exigeSegundoFator = !!s.segundoFator;
    pedeUsuario = !!s.pedeUsuario;
    acessoRemotoAtivo = !!s.acessoRemoto;
    if (!s.logado) return abrirLogin('', s.semSenha);
    csrf = s.csrf;
    await carregar();
  } catch { mostrarErroInicial(iniciar); }
}
addEventListener('hashchange', () => {
  if (!D || !csrf) return;
  desenhar({ navegar: true });
  const [aba, parte, id] = destinoAtual();
  if (aba === 'hoje' && parte === 'agenda') carregarAgenda();
  if (aba === 'hoje' && parte === 'documentos') carregar({ emFundo: !id });
  if (telaDoCarrinho()) carregarCompras();
  if (aba === 'robo' && parte === 'memoria') carregarMemoria();
  confirmaAspirador = null;
  if (aba === 'aspirador') entrarAspirador();
  if (aba === 'robo' && parte === 'integracoes') carregarConexaoMercadoLivre();
  else formConexaoMercadoLivre = null;
  if (aba === 'dinheiro' && parte === 'extrato') carregarExtrato();
  if (aba === 'dinheiro' && parte === 'gastos' && id) carregarGasto(id);
  else {
    gastoAberto = null;
    if (aba === 'dinheiro' && parte === 'gastos') carregar({emFundo:true});
  }
});
document.addEventListener('visibilitychange', () => {
  if (csrf && !emAcao && document.visibilityState === 'visible' && (!ultimaLeitura || Date.now() - ultimaLeitura > 60000)) carregar();
});
addEventListener('online', () => {
  if (document.visibilityState !== 'visible' || emAcao) return;
  if (csrf) carregar();
  else if (!document.querySelector('input[type=password]')) iniciar();
});
iniciar();
