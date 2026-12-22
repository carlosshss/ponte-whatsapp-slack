'use strict';
// ---------- Melhorias ----------
const botaoReiniciar = (classe = '') => botao('Reiniciar o robô', {}, { rota: '/api/reiniciar', classe, pergunta: 'O robô faz os testes, reinicia e fica uns 2 minutos fora do ar. Pode ser agora?' });

// ---------- Árvore de acompanhamento ----------
// Cada pedido de melhoria vira um galho: desenvolvimento → publicação → no ar.
// Os estados vêm de d.melhorias (estado) e de /api/publicacoes (situacao), sem inventar dado novo.
const ESTADO_MELHORIA_REAL={debate:'Em análise',fazendo:'Em execução',pronta:'Aguardando sua decisão',publicando:'Entrando no ar',falhou:'Falhou',aplicada:'Aplicada',descartada:'Descartada'};
/** Corta no fim de uma palavra e põe reticências; texto curto volta inteiro. */
function cortarFrase(texto, max) {
  const t = String(texto || '').trim();
  if (t.length <= max) return t;
  const parte = t.slice(0, max - 1), fim = parte.search(/\s\S*$/);
  return (fim > max / 2 ? parte.slice(0, fim) : parte).replace(/[\s,;:.·–—-]+$/, '') + '…';
}
const situacaoMelhoria = (m) => m.faltaReiniciar?'Aguardando reinício':m.estado==='falhou'?'Falhou':m.esperaVoce?'Aguardando sua decisão':ESTADO_MELHORIA_REAL[m.estado]||m.estado||'Sem estado';
function galhoArvore(m) {
  const situacao=situacaoMelhoria(m);
  return el('article',{class:'arvore-galho'},el('div',{class:'arvore-cabeca'},el('span',{class:'arvore-id'},'#'+m.id),
    el('span',{class:'arvore-assunto'},cortarFrase(m.titulo||m.texto||'Pedido '+m.id,140)),etiqueta(situacao,m.estado==='falhou'||m.faltaReiniciar?'aviso':'neutro')),
    m.resumo?el('p',{class:'suave arvore-detalhe'},cortarFrase(fraseInicial(String(m.resumo)),240)):null);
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
    return true;
  } catch (e) {
    if (e.status === 401) { pubVivo.acao = ''; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    avisar(e.status ? e.message : 'A conexão caiu. Atualize para conferir a ação.', true);
  } finally {
    pubVivo.acao = '';
    if (botao?.isConnected) { botao.disabled = false; botao.textContent = def.rotulo; }
    if (D && naTelaDePublicacoes()) {
      try { pubVivo.dados = await api('/api/publicacoes'); pubVivo.falha = 0; } catch { /* mantém a última leitura */ }
      if (telaDoRobo() === 'atividade') redesenharRobo();
      else desenhar();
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
    el('div', { class: 'arvore-cabeca' },
      el('span', { class: 'arvore-assunto' }, tituloLimpo(p.titulo)), etiqueta(rotuloPub(p), tom), acoes),
    el('span', { class: 'arvore-id' }, quemPub(p.quem) + ' · ' + (p.commit || String(p.id).slice(0, 8))),
    el('ol', { class: 'pub-passos', 'aria-label': 'Etapas' }, FASES_PUB.map((nome, i) => {
      const fim = p.situacao === 'publicada', estado = i === p.fase && ruim ? 'ruim' : i < p.fase || fim ? 'feito' : i === p.fase ? 'atual' : '';
      return el('li', { class: estado, 'aria-current': estado === 'atual' ? 'step' : null }, el('i', { 'aria-hidden': 'true' }, estado === 'ruim' ? '✕' : estado === 'feito' ? '✓' : estado === 'atual' ? '●' : ''),
        el('span', {}, nome), el('small', {}, estado && p.horas?.[i] ? quandoLeitura(p.horas[i]).replace('hoje às ', '') : ''));
    })),
    motivo ? el('p', { class: 'pub-motivo' }, motivo) : null,
    p.levou?.length > 1 ? dobra('pub-levou-' + p.id, 'Ver os ' + p.levou.length + ' commits desta publicação',
      el('ul', { class: 'pub-levou' }, p.levou.map((c) => el('li', {}, el('span', { class: 'arvore-id' }, c.split(' ')[0]), ' ' + c.slice(c.indexOf(' ') + 1))))) : null,
    ruim && p.texto ? dobra('pub-' + p.id, 'Ver o erro', el('pre', { class: 'log', tabindex: '0' }, p.texto))
      : p.texto && p.situacao !== 'publicada' ? el('p', { class: 'suave arvore-detalhe' }, p.texto) : null);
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
function naTelaDePublicacoes() {
  return destinoAtual()[0] === 'arvore' || telaDoRobo() === 'atividade';
}
async function lerPublicacoes() {
  if (pubVivo.lendo || !csrf || document.visibilityState !== 'visible' || !naTelaDePublicacoes()) return;
  const anterior = JSON.stringify([pubVivo.dados, pubVivo.falha]);
  pubVivo.lendo = true;
  try { pubVivo.dados = await api('/api/publicacoes'); pubVivo.falha = 0; }
  catch (e) {
    if (e.status === 401) { pubVivo.lendo = false; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    pubVivo.falha = Math.min(2, pubVivo.falha + 1);
  }
  pubVivo.lendo = false;
  if (!D || !naTelaDePublicacoes() || anterior === JSON.stringify([pubVivo.dados, pubVivo.falha])) return;
  if (telaDoRobo() === 'atividade') redesenharRobo();
  else desenhar();
}
setInterval(lerPublicacoes, 4000);
function abaArvore(d) {
  if (telaDoRobo() === 'atividade') return []; // a casca já recebeu as publicações na linha do tempo
  setTimeout(() => { if (!pubVivo.dados && !pubVivo.falha) lerPublicacoes(); }, 0);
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


// Histórico e publicações do Robô compartilham a linha do tempo.
function desempenhoIA(ia) {
  const nomes = { codex: 'Codex', deepseek: 'DeepSeek' };
  if (!ia) return null;
  const ordem = (ia.ordemReservaLocal || []).map((motor) => nomes[motor]).filter(Boolean);
  const motores = Object.entries(nomes).map(([motor, nome]) => {
    const m = ia[motor] || {}, limite = ia.limiteDiarioLocal?.[motor];
    const detalhes = [
      m.modelo,
      Number.isFinite(m.latenciaMs) ? 'Última execução em ' + (m.latenciaMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' s' : '',
      limite && numeroDisponivel(limite.limite) ? limite.chamadas + ' de ' + limite.limite + ' chamadas locais hoje' : '',
      m.pausaAte > Date.now() ? 'Pausado até ' + quandoLeitura(m.pausaAte) : '',
      m.ultimoErro ? 'Último erro: ' + m.ultimoErro : '',
    ].filter(Boolean);
    return el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, nome),
      etiqueta(m.disponivel ? 'Disponível' : 'Indisponível', 'neutro')),
      detalhes.length ? el('p', { class: 'suave' }, detalhes.join(' · ')) : null);
  });
  return secao('desempenho-ia', 'IA de reserva',
    ordem.length ? el('p', { class: 'suave' }, 'Ordem local: ' + ordem.join(' → ')) : null, lista(motores));
}

function desempenhoRobo(d){
  const m=d.metricasWhatsApp, a=d.entregaAvisos;
  const tempo=v=>Number.isFinite(v)?(v/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' s':'Sem amostra';
  const medida=(titulo,x)=>el('div',{class:'cartao indicador'},el('dt',{},titulo),el('dd',{},tempo(x?.ms)),el('dd',{class:'suave'},x?.amostra?'Quase todos levam até isso · '+quantidade(x.amostra,'pedido medido','pedidos medidos'):'nenhum pedido medido'));
  return [secao('desempenho','Pedidos do WhatsApp',m?el('dl',{class:'indicadores'},medida('Primeira resposta',m.primeiraResposta),medida('Espera na fila',m.espera),medida('Duração da execução',m.duracao)):vazio('Métricas ainda indisponíveis.'),
    m?el('p',{class:'suave'},m.fila+' na fila · '+m.rodando+' processando · '+quantidade(m.falhas,'falha','falhas')+' · '+quantidade(m.interrompidos,'interrompido','interrompidos')+'. Amostra: '+quantidade(m.total,'registro recente','registros recentes')+'. Primeira resposta inclui aviso de andamento; não comprova leitura pelo destinatário.'):null,
    m?.desde != null ? el('p',{class:'suave'},'Registros recebidos de '+quandoLeitura(m.desde)+' até '+quandoLeitura(m.ate)+'.') : null,
    m?.canais?.length ? el('div',{class:'resumo-areas'},m.canais.map(c=>el('article',{class:'cartao'},
      el('h3',{},c.canal), el('p',{class:'suave'},quantidade(c.total,'pedido registrado','pedidos registrados')),
      el('dl',{class:'indicadores'},medida('Primeira resposta',c.primeiraResposta),medida('Espera na fila',c.espera)),
      el('p',{class:'suave'},c.ate3s.amostra ? c.ate3s.quantidade+' de '+c.ate3s.amostra+' primeiras respostas medidas em até 3 s.' : 'Ainda sem primeiras respostas medidas.'),
      el('p',{class:'suave'},c.semPrimeiraResposta+' sem primeira resposta medida · '+quantidade(c.falhas,'falha','falhas')+' · '+quantidade(c.contagem.parcial,'parcial','parciais')+' · '+quantidade(c.contagem.cancelado,'cancelado','cancelados')+'.')))) : null,
    el('p',{class:'suave'},'Os tempos juntam pedidos rápidos e demorados.'),
    atalho('hoje/tarefas','Ver tarefas')),
    secao('entregas','Notificações',a?el('div',{class:'resumo-areas'},
      ...[['Enviados por avisos',a.avisos],['Enviados ao grupo',a.grupo],['Juntando para enviar',a.lotes],['Reenvios pendentes',a.pendentes],['Falhas de entrega',a.falhas],['Suprimidos por preferência',a.mudo]].map(([k,v])=>el('div',{class:'cartao'},el('p',{class:'suave'},k),el('strong',{class:'g'},v)))):vazio('Sem leitura do transporte de avisos.'),
      el('p',{class:'suave'},'Contadores de notificações desde a inicialização; não incluem mensagens diretas.'),
      atalho('robo/notificacoes','Histórico de notificações'),atalho('robo/preferencias','Configurar notificações')), desempenhoIA(d.ias)];
}
function centralNotificacoes(d) {
  const a = d.entregaAvisos;
  const rotulos = {
    avisos: 'Aceito pelo número de avisos', grupo: 'Aceito pelo grupo', espera: 'Aguardando reenvio',
    falhas: 'Não foi enviado', mudo: 'Suprimido por preferência', reenviado: 'Reenvio aceito',
    silencio: 'Adiado por horário de silêncio', descartado: 'Descartado', expirado: 'Prazo de envio vencido', desconhecido: 'Resultado do envio desconhecido',
  };
  const caixa = { nova: 'Nova', lida: 'Lida', adiada: 'Adiada', arquivada: 'Arquivada', resolvida: 'Resolvida' };
  const categorias = new Map((d.avisos || []).map((i) => [i.chave, i.nome]));
  const itens = a?.historico || [];
  // eventos repetidos já chegam agrupados do servidor (P1/M15); sem agrupamento cada evento é um grupo de um
  const grupos = a?.grupos || itens.map((i) => ({ ...i, ids: [i.id], repeticoes: 1, primeiraEm: i.em, ultimaEm: i.em, confirmadas: i.entregueEm ? 1 : 0, naoConfirmadas: i.entregueEm ? 0 : 1 }));
  const mudar = (i, acao, texto) => botao(texto + (i.repeticoes > 1 ? ' (' + i.repeticoes + ')' : ''), i.repeticoes > 1 ? { ids: i.ids, acao } : { id: i.id, acao }, { rota: '/api/notificacoes', classe: 'leve' });
  const linhas = grupos.map((i) => {
    const tipo = (i.tipos || []).map((k) => maiuscula(categorias.get(k) || k)).join(' · ') || 'Outros';
    const nome = caixa[i.caixa] || 'Nova';
    // só chama de entrega o que tem confirmação; falha ou resultado desconhecido continua aparecendo como tal
    const situacao = i.repeticoes > 1
      ? (i.confirmadas === i.repeticoes ? 'Entrega confirmada em todos' : i.confirmadas ? i.confirmadas + ' de ' + i.repeticoes + ' com entrega confirmada · ' + (rotulos[i.situacao] || 'Estado desconhecido') : rotulos[i.situacao] || 'Estado desconhecido')
      : i.entregueEm ? 'Entrega confirmada ' + quandoLeitura(i.entregueEm) : rotulos[i.situacao] || 'Estado desconhecido';
    const emAberto = i.caixa === 'nova' || i.caixa === 'lida';
    return {
      termo: [tipo, situacao, i.situacao, nome, i.privado ? 'privado' : 'comum'].join(' '), tipo: i.caixa || 'nova', tipos: i.tipos?.length ? i.tipos : ['outros'],
      no: el('article', { class: 'item aviso-historico' },
        el('div', { class: 'linha' }, el('strong', { class: 'nome' }, tipo), etiqueta(nome, i.caixa === 'nova' ? 'info' : 'neutro')),
        (i.textos?.length || i.texto) ? (i.textos?.length ? i.textos : [i.texto]).map((t) => el('div', { class: 'texto-aviso' }, textoWhatsApp(t))) : el('p', { class: 'suave' }, 'O texto deste aviso não foi guardado (registro antigo).'),
        el('p', { class: 'suave' }, [situacao, i.repeticoes > 1 ? quantidade(i.repeticoes, 'evento igual', 'eventos iguais') + ' de ' + quandoLeitura(i.primeiraEm) + ' a ' + quandoLeitura(i.ultimaEm) : quandoLeitura(i.em), i.privado ? 'Privada' : 'Comum', quantidade(i.quantidade || 1, 'mensagem', 'mensagens')].filter(Boolean).join(' · ')),
        i.adiadoAte ? el('p', { class: 'suave' }, 'Volta à caixa em ' + quandoLeitura(i.adiadoAte)) : null,
        i.ids?.length && i.ids.every(Boolean) ? el('div', { class: 'botoes' },
          i.caixa === 'nova' ? mudar(i, 'lida', 'Marcar como lida') : mudar(i, 'nova', 'Voltar à caixa'),
          emAberto ? mudar(i, 'adiada', 'Adiar por 1 hora') : null,
          emAberto ? mudar(i, 'resolvida', 'Resolver') : null,
          i.caixa !== 'arquivada' ? mudar(i, 'arquivada', 'Arquivar') : null) : null),
    };
  });
  return [secao('notificacoes', 'Central de notificações',
    !a ? vazio('Transporte de avisos indisponível nesta leitura.') : el('div', { class: 'resumo-areas' },
      ...[[grupos.filter((i) => i.caixa === 'nova').length, 'Na caixa'], [a.pendentes, 'Reenvios privados'], [a.adiadosSilencio, 'Avisos comuns em silêncio'], [grupos.filter((i) => i.situacao === 'falhas').length, 'Não enviados']]
        .map(([v, t]) => el('div', { class: 'cartao' }, el('p', { class: 'suave' }, t), el('strong', { class: 'g' }, numeroDisponivel(v) ? v : 'Indisponível')))),
    el('p', { class: 'suave' }, 'Histórico operacional dos últimos 120 eventos. As ações organizam a caixa do painel.'),
    el('div', { class: 'botoes' }, atalho('robo/preferencias', 'Preferências de avisos'), atalho('robo/desempenho', 'Ver desempenho')),
    filtravel('historico-avisos', 'Buscar categoria ou situação', [['', 'Todas as notificações'], ...Object.entries(caixa)], linhas,
      'lista', 'Nenhum evento de notificação registrado.', 'Nenhuma notificação corresponde aos filtros.', 'Estado na caixa', [
        { chave: 'categoria', rotulo: 'Categoria', opcoes: [['', 'Todas as categorias'], ...[...categorias].map(([k, n]) => [k, n]), ['outros', 'Outros']], combina: (l, v) => l.tipos.includes(v) }]),
    a?.testes?.length ? dobra('avisos-teste', 'Mensagens de teste (' + a.testes.length + ')', el('p', { class: 'suave' }, 'Envios feitos para testar o número de avisos. Ficam guardados aqui, mas não contam como avisos reais nem entram no Resumo do dia.'),
      lista(a.testes.map((i) => el('div', { class: 'item' }, el('p', { class: 'texto-aviso' }, i.texto), el('p', { class: 'suave' }, quandoLeitura(i.em)))))) : null)];
}
/** Nome da ação: vem pronto do servidor (auditoria-nomes.js); o que não deu certo nunca é escrito como se tivesse sido feito. */
const nomeDaAcao = (i) => (i.resultado >= 400 ? 'Tentativa: ' + (i.nome || 'ação no painel').replace(/^(?!Aspirador)./, (c) => c.toLowerCase()) : i.nome || 'Ação no painel');
/** Linha de apoio da ação: de que área é, se o registro não guardou o detalhe e por que não deu certo. */
const apoioDaAcao = (i) => ['Pelo painel', i.area, i.semDetalhe ? 'o registro não guardou qual foi' : '', i.resultado >= 400 ? resultadoLegivel(i.resultado) : ''].filter(Boolean).join(' · ');
const seloDaAcao = (i) => (i.resultado < 400 ? seloRobo('Feito', 'ok') : seloRobo('Não feito', 'bad'));
const resultadoLegivel = (n) => (n < 400 ? 'deu certo' : n === 401 ? 'senha recusada' : n === 403 ? 'sem permissão' : n === 429 ? 'muitas tentativas' : n < 500 ? 'recusado' : 'erro');
function abaAuditoria(d) {
  const linhas = (d.auditoria || []).map((i) => ({
    termo: [nomeDaAcao(i), i.area, i.rota, i.id, i.resultado, i.pedido].join(' '), tipo: i.resultado >= 400 ? 'falhas' : 'sucesso',
    no: linhaRobo({ nome: nomeDaAcao(i), meta: quandoLeitura(i.em) + ' · ' + apoioDaAcao(i), selo: seloDaAcao(i), extra: i.pedido ? atalho('hoje/tarefas/' + i.pedido, 'Abrir ' + i.pedido, 'link') : null }),
  }));
  return secao('auditoria', 'Registro do painel', filtravel('auditoria', 'Buscar no registro', [['', 'Todos'], ['sucesso', 'Sucesso'], ['falhas', 'Falhas']],
    linhas, 'robo-lista', 'Nenhuma operação recente registrada.', 'Nenhuma operação corresponde aos filtros.'));
}
function abaAutorizacoes(d) {
  const rotulos = { apagar: 'Apagar item do cofre', apagar_perfil: 'Apagar perfil', entregar: 'Entregar item do cofre',
    parar: 'Encerrar atendimento', agendada: 'Agendar mensagem', compra: 'Revisar compra' };
  const situacoes = { pendente: 'Aguarda confirmação', expirada: 'Vencida', consumida: 'Confirmação utilizada',
    atendida: 'Operação processada', recusada: 'Revisão recusada', indeterminada: 'Resultado desconhecido', cancelada: 'Cancelada' };
  const linhas = (d.autorizacoes || []).slice().sort((x, y) => emMs(y.em) - emMs(x.em)).map((i) => ({
    termo: [rotulos[i.tipo], i.canal, situacoes[i.situacao]].join(' '), tipo: i.situacao,
    no: linhaRobo({ nome: rotulos[i.tipo] || 'Operação', selo: seloRobo(situacoes[i.situacao] || i.situacao, i.situacao === 'pendente' ? 'warn' : 'neutral'),
      meta: [quandoLeitura(i.em), i.canal, i.situacao === 'pendente' ? 'vence ' + quandoLeitura(i.ate) : '', i.situacao === 'pendente' && !i.destino ? 'confirme na conversa que pediu a operação' : ''].filter(Boolean).join(' · '),
      extra: i.destino ? atalho(i.destino, 'Abrir revisão', 'link') : null }),
  }));
  return secao('autorizacoes', 'Autorizações', el('p', { class: 'suave' }, 'O que você autorizou ou recusou, com data e canal.'),
    filtravel('autorizacoes', 'Buscar operação ou canal', [['', 'Todas as situações'], ...Object.entries(situacoes)], linhas, 'robo-lista',
      'Nenhuma autorização registrada.', 'Nenhuma autorização corresponde aos filtros.'));
}

// ----- Atividade -----
const semMarcas = (t) => String(t || '').replace(/\*([^*\n]+)\*/g, '$1').replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,!?])/g, '$1$2').replace(/~([^~\n]+)~/g, '$1');
/** Texto do WhatsApp com negrito, itálico e riscado aplicados (nós de DOM; nunca innerHTML). */
function textoWhatsApp(texto) {
  return String(texto || '').split('\n').map((linha) => {
    const partes = [], re = /\*([^*\n]+)\*|(?<=^|\s)_([^_\n]+)_(?=\s|$|[.,!?])|~([^~\n]+)~/g;
    let ultimo = 0, m;
    while ((m = re.exec(linha))) {
      if (m.index > ultimo) partes.push(linha.slice(ultimo, m.index));
      partes.push(m[1] != null ? el('strong', {}, m[1]) : m[2] != null ? el('em', {}, m[2]) : el('s', {}, m[3]));
      ultimo = re.lastIndex;
    }
    if (ultimo < linha.length) partes.push(linha.slice(ultimo));
    return el('p', { class: 'quebra' }, partes.length ? partes : '\u00a0');
  });
}
function fraseDoDono(p) {
  let t = tituloLimpo(p.titulo).replace(/^(?:junta|merge)\s*:\s*/i, '').replace(/^f\d{1,2}(?:-\d+)?\s*:\s*/i, '').replace(/^[A-Z]-\d+\s*[:—–-]\s*/, '')
    .replace(/\b[\w.-]+\.(?:js|json|css|html|md)\b/g, 'o robô').replace(/\s+/g, ' ').trim();
  t = fraseInicial(t) || 'Mudança no robô';
  return cortarFrase(t, 110);
}
// na fila e já autorizada (só resta "confirmar instalação") ela anda sozinha: não está esperando ninguém
const precisaDoDono = (p) => tipoPub(p) === 'aguardando' || (!p.chat && (p.acoes || []).some((a) => a === 'confirmar-ok' || (a === 'confirmar-instalacao' && p.situacao !== 'fila')));
/** Por que a publicação espera o dono, sem dizer que os testes passaram quando não passaram. */
function motivoDaEspera(p) {
  const em = p.horas?.[p.fase] ? ' às ' + horaCurta(p.horas[p.fase]) : '';
  if (tipoPub(p) === 'aguardando') return em ? 'testes passaram' + em : 'testes passaram';
  if (tipoPub(p) === 'problemas') return 'não subiu; dá para tentar de novo';
  return 'ainda na fila; você pode confirmar antes dos testes';
}
function seloDaPublicacao(p) {
  const t = tipoPub(p);
  if (t === 'publicadas') return ['No ar', 'ok'];
  if (t === 'problemas') return ['Não subiu', 'bad'];
  if (t === 'aguardando' || precisaDoDono(p)) return ['Seu ok', 'warn'];
  if (t === 'pausadas') return ['Retirada', 'warn'];
  if (t === 'retiradas') return ['Retirada', 'neutral'];
  return [{ fila: 'Na fila', integrando: 'Juntando', testando: 'Testando', publicando: 'Instalando' }[p.situacao] || 'Em andamento', 'warn'];
}
const emAndamentoPub = (p) => ['ativas', 'aguardando'].includes(tipoPub(p));
const publicacoesAtuais = (d) => { const a = pubVivo.dados || d?.acompanhamento || D?.acompanhamento; return a && !a.erro ? a.itens || [] : []; };
function janelaPublicacao(id) {
  abrirJanelaRobo(() => {
    const p = publicacoesAtuais().find((x) => x.id === id);
    if (!p) return { titulo: 'Publicação', corpo: vazio('Esta publicação saiu da lista.') };
    const [, tom] = seloDaPublicacao(p), acoes = p.chat ? [] : (p.acoes || []).filter((a) => ACOES_PUB[a]);
    const principal = acoes.find((a) => /^confirmar/.test(a)), resto = acoes.filter((a) => a !== principal);
    const botaoAcao = (acao, classe, texto) => el('button', { type: 'button', class: classe, disabled: !!pubVivo.acao || null, 'data-foco': 'pub-acao-' + p.id + '-' + acao,
      onclick: async (ev) => {
        const aberta = janelaRobo;
        if (await agirPublicacao(p, acao, ev.currentTarget) && aberta === janelaRobo) fecharJanelaRobo();
      } }, texto);
    const rotulos = { pausar: 'Retirar por enquanto', retomar: 'Devolver à fila', retirar: 'Retirar de vez' };
    const motivo = motivoPub(p);
    return { titulo: fraseDoDono(p), sub: 'Publicação · ' + quemPub(p.quem),
      corpo: [el('div', {}, seloRobo(rotuloPub(p), tom)),
        motivo ? el('p', { class: 'info' }, motivo) : null,
        p.situacao === 'publicada' ? el('p', { class: 'suave' }, 'No ar' + (p.horas?.[4] ? ' desde ' + quandoLeitura(p.horas[4]) : '') + '.')
          : el('div', { class: 'steps', role: 'list', 'aria-label': 'Etapas' }, FASES_PUB.map((nome, i) => {
            const ruim = i === p.fase && PROBLEMA_PUB.includes(p.situacao), feito = i < p.fase, agora = i === p.fase;
            return el('div', { role: 'listitem', 'aria-current': agora && !ruim ? 'step' : null }, el('i', { class: ruim ? 'bad' : feito ? 'ok' : agora ? 'now' : '' }, ruim ? '✕' : feito ? '✓' : agora ? '●' : String(i + 1)),
              agora || feito ? (agora ? el('b', {}, nome) : nome) : el('span', { class: 'todo' }, nome), el('span', { class: 'when' }, (agora || feito) && p.horas?.[i] ? horaCurta(p.horas[i]) : agora ? 'agora' : ''));
          })),
        acoes.length ? el('div', { class: 'btns' }, principal ? botaoAcao(principal, 'btn p', ACOES_PUB[principal].rotulo) : null,
          resto.length ? menuMaisRobo('Mais ações', resto.map((a) => botaoAcao(a, a === 'retirar' ? 'menu-item red' : 'menu-item', rotulos[a] || ACOES_PUB[a].rotulo))) : null) : null,
        dobra('pub-detalhes-' + p.id, 'Detalhes técnicos',
          el('p', { class: 'suave quebra' }, [quemPub(p.quem), p.commit || String(p.id).slice(0, 8), p.ramo ? 'ramo ' + p.ramo : ''].filter(Boolean).join(' · ')),
          p.levou?.length > 1 ? el('ul', { class: 'pub-levou' }, p.levou.map((c) => el('li', {}, el('span', { class: 'arvore-id' }, c.split(' ')[0]), ' ' + c.slice(c.indexOf(' ') + 1)))) : null,
          p.texto ? el('pre', { class: 'log', tabindex: '0' }, p.texto) : null)] };
  });
}
function gruposDeAvisos(d) {
  const a = d.entregaAvisos, itens = a?.historico || [];
  return a?.grupos || itens.map((i) => ({ ...i, ids: [i.id], repeticoes: 1, primeiraEm: i.em, ultimaEm: i.em, confirmadas: i.entregueEm ? 1 : 0, naoConfirmadas: i.entregueEm ? 0 : 1 }));
}
const SELO_AVISO = { avisos: ['Enviado', 'neutral'], grupo: ['Enviado', 'neutral'], reenviado: ['Reenviado', 'neutral'], espera: ['Esperando', 'warn'], silencio: ['Adiado', 'warn'], falhas: ['Não enviado', 'bad'],
  expirado: ['Vencido', 'bad'], mudo: ['Silenciado', 'neutral'], descartado: ['Descartado', 'neutral'], desconhecido: ['Sem resposta', 'neutral'] };
const textosDoAviso = (i) => (i.textos?.length ? i.textos : i.texto ? [i.texto] : []);
const tituloDoAviso = (i, categorias) => {
  // os emojis do começo ficam no texto inteiro do aviso; na lista quem diz o tipo é o ícone da linha
  const linha = textosDoAviso(i).flatMap((t) => String(t).split('\n')).map((t) => semMarcas(semMarcas(t).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '')).trim()).find(Boolean);
  return linha ? cortarFrase(linha, 90) : (i.tipos || []).map((k) => maiuscula(categorias.get(k) || k)).join(' · ') || 'Aviso';
};
function janelaAviso(chave) {
  abrirJanelaRobo(() => {
    const d = D || {}, categorias = new Map((d.avisos || []).map((x) => [x.chave, x.nome]));
    const i = gruposDeAvisos(d).find((g) => (g.ids?.[0] ?? g.id) === chave);
    if (!i) return { titulo: 'Aviso', corpo: vazio('Este aviso saiu da lista.') };
    const [rotulo, tom] = i.caixa === 'resolvida' || i.caixa === 'arquivada' ? [maiuscula(i.caixa === 'resolvida' ? 'resolvido' : 'arquivado'), 'neutral'] : (i.repeticoes > 1 ? i.confirmadas === i.repeticoes : i.entregueEm) ? ['Entregue', 'neutral'] : SELO_AVISO[i.situacao] || ['Enviado', 'neutral'];
    const mudar = (acao, texto, classe) => botao(texto, i.repeticoes > 1 ? { ids: i.ids, acao } : { id: i.id, acao }, { rota: '/api/notificacoes', classe, aoDar: fecharJanelaRobo });
    const podeMudar = i.ids?.length && i.ids.every(Boolean), aberto = i.caixa === 'nova' || i.caixa === 'lida';
    return { titulo: tituloDoAviso(i, categorias), sub: 'Aviso no WhatsApp ' + (i.privado ? 'privado' : 'comum') + ' · ' + quandoLeitura(i.ultimaEm || i.em),
      corpo: [el('div', {}, seloRobo(rotulo, tom)),
        textosDoAviso(i).length ? el('div', { class: 'msg' }, textosDoAviso(i).map((t) => textoWhatsApp(t))) : el('p', { class: 'suave' }, 'O texto deste aviso não foi guardado (registro antigo).'),
        i.repeticoes > 1 ? el('p', { class: 'note' }, i.repeticoes + ' avisos parecidos, das ' + horaCurta(i.primeiraEm) + ' às ' + horaCurta(i.ultimaEm) + (i.confirmadas === i.repeticoes ? '. Todos entregues.' : '. ' + i.confirmadas + ' com entrega confirmada.')) : null,
        i.adiadoAte ? el('p', { class: 'note' }, 'Volta à caixa em ' + quandoLeitura(i.adiadoAte)) : null,
        podeMudar ? el('div', { class: 'btns' }, i.caixa === 'nova' ? mudar('lida', 'Lida', 'btn p') : mudar('nova', 'Voltar à caixa', 'btn p'),
          menuMaisRobo('Mais ações', aberto ? mudar('adiada', 'Adiar 1 hora', 'menu-item') : null, aberto ? mudar('resolvida', 'Marcar como resolvido', 'menu-item') : null, i.caixa !== 'arquivada' ? mudar('arquivada', 'Arquivar', 'menu-item') : null)) : null] };
  });
}
/** Vários eventos numa linha só: a mesma grade das outras linhas, com uma seta única à direita que abre a lista. */
function grupoRobo({ chave, hora, icone: simbolo, nome, meta, selo, linhas }) {
  return el('details', { class: 'robo-grupo', 'data-dobra': chave, open: abertos.has(chave) },
    el('summary', { class: 'row', 'data-foco': 'dobra-' + chave }, el('span', { class: 'time' }, hora), el('span', { class: 'ic ic-' + simbolo, 'aria-hidden': 'true' }),
      el('div', { class: 'l' }, el('div', { class: 'name' }, nome), el('div', { class: 'meta' }, meta)), selo || null, el('span', { class: 'more', 'aria-hidden': 'true' }, '›')),
    el('div', { class: 'robo-lista' }, linhas));
}
/** Pedidos que entraram na mesma versão instalada viram um grupo. Sem a versão no registro, cada um fica na sua linha. */
function gruposDePublicacoes(pubs) {
  const grupos = [], porVersao = new Map();
  for (const p of pubs) {
    const chave = p.situacao === 'publicada' ? p.versao : null, g = chave && porVersao.get(chave);
    if (g) { g.push(p); continue; }
    const novo = [p];
    if (chave) porVersao.set(chave, novo);
    grupos.push(novo);
  }
  // quem levou mais mudanças dá o nome ao grupo
  return grupos.map((g) => g.slice().sort((a, b) => (b.levou?.length || 0) - (a.levou?.length || 0) || b.em - a.em));
}
function linhaPublicacao(p) {
  const [rotulo, tom] = seloDaPublicacao(p), n = p.levou?.length || 0;
  const detalhe = p.situacao === 'publicada' ? (n > 1 ? n + ' mudanças' : 'feita por ' + quemPub(p.quem)) : p.situacao === 'falhou' && precisaDoDono(p) ? 'dá para tentar de novo' : rotulo === 'Seu ok' ? motivoDaEspera(p) : rotuloPub(p) === rotulo ? 'feita por ' + quemPub(p.quem) : rotuloPub(p).toLowerCase();
  return linhaRobo({ hora: horaCurta(p.em), icone: 'pub', nome: fraseDoDono(p), meta: 'Publicação · ' + detalhe, selo: seloRobo(rotulo, tom), abre: () => janelaPublicacao(p.id), foco: 'atividade-pub-' + p.id });
}
/** "respondido em 5 s": só quando o pedido guardou a hora da primeira resposta. */
function tempoDeResposta(t) {
  const s = Math.round((emMs(t.primeiraRespostaEm) - emMs(t.em)) / 1000);
  return t.primeiraRespostaEm && s >= 0 ? 'respondido em ' + (s < 60 ? Math.max(1, s) + ' s' : Math.round(s / 60) + ' min') : '';
}
function eventosDaAtividade(d) {
  const ev = [], categorias = new Map((d.avisos || []).map((x) => [x.chave, x.nome]));
  for (const g of gruposDePublicacoes(publicacoesAtuais(d))) {
    const p = g[0], [rotulo, tom] = seloDaPublicacao(p), em = Math.max(...g.map((x) => x.em)), chave = 'atividade-pubs-' + p.versao;
    ev.push({ chave: 'pub-' + p.id, em, tipos: ['publicacoes', ...(g.some(precisaDoDono) ? ['precisa'] : [])], termo: g.flatMap((x) => [fraseDoDono(x), quemPub(x.quem)]).concat(rotulo).join(' '),
      no: g.length === 1 ? () => linhaPublicacao(p) : () => grupoRobo({ chave, hora: horaCurta(em), icone: 'pub', nome: fraseDoDono(p), selo: seloRobo(rotulo, tom),
        meta: ['Publicação', p.levou?.length > 1 ? p.levou.length + ' mudanças' : '', g.length + ' pedidos entraram juntos'].filter(Boolean).join(' · '), linhas: g.map(linhaPublicacao) }) });
  }
  for (const i of gruposDeAvisos(d)) {
    const nome = tituloDoAviso(i, categorias), em = i.ultimaEm || i.em, [rotulo, tom] = i.caixa === 'resolvida' || i.caixa === 'arquivada' ? [i.caixa === 'resolvida' ? 'Resolvido' : 'Arquivado', 'neutral'] : (i.repeticoes > 1 ? i.confirmadas === i.repeticoes : i.entregueEm) ? ['Entregue', 'neutral'] : SELO_AVISO[i.situacao] || ['Enviado', 'neutral'];
    const chave = i.ids?.[0] ?? i.id;
    ev.push({ chave: 'aviso-' + chave, em, tipos: ['avisos'], termo: [nome, rotulo, 'aviso'].join(' '),
      no: () => linhaRobo({ hora: horaCurta(em), icone: 'aviso', nome, meta: 'Aviso no WhatsApp ' + (i.privado ? 'privado' : 'comum') + (i.repeticoes > 1 ? ' · ' + i.repeticoes + ' avisos parecidos' : ''), selo: seloRobo(rotulo, tom), abre: () => janelaAviso(chave), foco: 'atividade-aviso-' + chave }) });
  }
  for (const t of d.tarefas || []) {
    if (!t.em) continue;
    const limpo = String(t.titulo || 'Pedido').replace(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{10,}\b/g, '').replace(/\b[WP]\d+\b/g, '').replace(/\b[a-f0-9]{10,}\b/g, '').replace(/\s*·\s*(?:·\s*)*$/, '').replace(/\s{2,}/g, ' ').replace(/^[\s·]+/, '').trim() || 'Pedido';
    const doWhatsApp = t.origem === 'WhatsApp', nome = limpo === 'Pedido' && doWhatsApp ? 'Pedido pelo WhatsApp' : limpo, situacao = ROTULO_TAREFA[t.situacao];
    const ruim = ['falhou', 'interrompido', 'cancelado', 'nao_executado', 'expirado'].includes(t.situacao);
    const selo = t.ativo ? (situacao || 'Em andamento') : ruim ? 'Não feito' : (situacao || 'Encerrado');
    const origem = nome === 'Pedido pelo WhatsApp' ? '' : doWhatsApp ? 'Pedido pelo WhatsApp' : t.origem && t.origem !== 'Pedido' ? 'Pedido · ' + t.origem : nome === 'Pedido' ? '' : 'Pedido';
    ev.push({ chave: 'pedido-' + t.id, em: emMs(t.em), tipos: ['pedidos'], termo: [nome, t.origem, situacao].join(' '),
      no: () => linhaRobo({ hora: horaCurta(emMs(t.em)), icone: 'pedido', nome, meta: [origem, tempoDeResposta(t), situacao && situacao !== selo ? situacao.toLowerCase() : ''].filter(Boolean).join(' · ') || 'Toque para ver as etapas',
        selo: seloRobo(selo, t.ativo ? 'warn' : ruim ? 'bad' : 'ok'), href: t.destino || 'hoje/tarefas/' + t.id }) });
  }
  for (const a of d.autorizacoes || []) {
    if (!a.em) continue;
    const pendente = a.situacao === 'pendente', rotulos = { apagar: 'Apagar item do cofre', apagar_perfil: 'Apagar perfil', entregar: 'Entregar item do cofre', parar: 'Encerrar atendimento', agendada: 'Agendar mensagem', compra: 'Revisar compra' };
    ev.push({ chave: 'auto-' + (a.id || a.em), em: emMs(a.em), tipos: ['pedidos', ...(pendente ? ['precisa'] : [])], termo: [rotulos[a.tipo], a.canal, 'autorização'].join(' '),
      no: () => linhaRobo({ hora: horaCurta(emMs(a.em)), icone: 'chave', nome: rotulos[a.tipo] || 'Operação', meta: ['Autorização', a.canal, pendente ? 'vence ' + quandoLeitura(a.ate) : ''].filter(Boolean).join(' · '),
        selo: seloRobo(pendente ? 'Seu ok' : a.situacao === 'expirada' ? 'Vencida' : ['atendida', 'consumida'].includes(a.situacao) ? 'Feita' : a.situacao === 'recusada' ? 'Recusada' : 'Encerrada', pendente ? 'warn' : ['atendida', 'consumida'].includes(a.situacao) ? 'ok' : 'neutral'),
        href: a.destino || null }) });
  }
  // ações do painel feitas de perto (até 10 minutos uma da outra, no mesmo dia) viram uma linha só; abrindo, cada uma tem o seu nome
  const painel = (d.auditoria || []).slice().sort((a, b) => a.em - b.em), grupos = [];
  for (const i of painel) {
    const u = grupos.at(-1)?.at(-1);
    if (u && i.em - u.em < 600000 && rotuloDia(i.em) === rotuloDia(u.em)) grupos.at(-1).push(i); else grupos.push([i]);
  }
  const linhaAcao = (i) => linhaRobo({ hora: horaCurta(i.em), icone: 'painel', nome: nomeDaAcao(i), meta: apoioDaAcao(i), selo: seloDaAcao(i), href: i.pedido ? 'hoje/tarefas/' + i.pedido : null });
  for (const g of grupos) {
    const primeiro = g[0], ultimo = g.at(-1), falhas = g.filter((x) => x.resultado >= 400).length;
    const nomes = [...new Set(g.slice().reverse().filter((x) => x.resultado < 400 && !x.semDetalhe).map(nomeDaAcao))];
    const resumo = nomes.length ? nomes.slice(0, 2).join(', ') + (nomes.length > 2 ? ' e mais ' + (nomes.length - 2) : '') : 'toque para ver cada uma';
    ev.push({ chave: 'painel-' + primeiro.id, em: ultimo.em, tipos: ['painel'], termo: g.flatMap((x) => [nomeDaAcao(x), x.area]).join(' ') + ' painel',
      no: g.length === 1 ? () => linhaAcao(ultimo) : () => grupoRobo({ chave: 'atividade-grupo-' + primeiro.id, hora: horaCurta(ultimo.em), icone: 'painel',
        nome: g.length + ' ações no painel entre ' + horaCurta(primeiro.em) + ' e ' + horaCurta(ultimo.em), meta: resumo, selo: falhas ? seloRobo(quantidade(falhas, 'não feita', 'não feitas'), 'bad') : null, linhas: g.slice().reverse().map(linhaAcao) }) });
  }
  return ev.filter((x) => Number.isFinite(x.em)).sort((a, b) => b.em - a.em);
}
// ----- pedidos de mudança: os abertos primeiro, em lista compacta; o texto inteiro abre na janela -----
const melhoriaAberta = (m) => !!m.faltaReiniciar || !['aplicada', 'descartada'].includes(m.estado);
const melhoriasEmOrdem = (d) => (d.melhorias || []).slice().sort((x, y) => melhoriaAberta(y) - melhoriaAberta(x) || !!y.esperaVoce - !!x.esperaVoce || y.id - x.id);
function janelaMelhoria(id) {
  abrirJanelaRobo(() => {
    const m = (D?.melhorias || []).find((x) => x.id === id);
    if (!m) return { titulo: 'Pedido de mudança', corpo: vazio('Este pedido saiu da lista.') };
    const pedido = String(m.texto || '').trim(), resumo = String(m.resumo || '').trim();
    return { titulo: fraseInicial(m.titulo || cortarFrase(pedido, 90) || 'Pedido ' + m.id), sub: 'Pedido de mudança #' + m.id + (m.criado ? ' · ' + quandoLeitura(emMs(m.criado)) : ''),
      corpo: [el('div', {}, seloRobo(situacaoMelhoria(m), tomMelhoria(m))),
        resumo ? el('div', { class: 'msg quebra' }, fraseInicial(resumo)) : el('p', { class: 'suave' }, 'Nenhuma explicação foi guardada.'),
        pedido && pedido !== m.titulo ? el('div', {}, el('div', { class: 'cap' }, 'O que você pediu'), el('p', { class: 'quebra' }, pedido)) : null,
        m.esperaVoce ? el('p', { class: 'note' }, 'Para decidir, responda no grupo Meu, no WhatsApp.') : null] };
  });
}
const tomMelhoria = (m) => (m.estado === 'falhou' ? 'bad' : melhoriaAberta(m) ? 'warn' : m.estado === 'aplicada' ? 'ok' : 'neutral');
function blocoMelhorias(d) {
  const todas = melhoriasEmOrdem(d), abertas = todas.filter(melhoriaAberta).length;
  if (!todas.length) return null;
  const linha = (m) => linhaRobo({ classe: 'compacta', nome: el('span', {}, el('span', { class: 'num' }, '#' + m.id), ' ' + fraseInicial(m.titulo || cortarFrase(m.texto, 90) || 'Pedido de mudança')),
    meta: m.resumo ? fraseInicial(String(m.resumo).replace(/\s+/g, ' ')) : 'Sem explicação guardada', selo: seloRobo(m.esperaVoce ? 'Espera você' : situacaoMelhoria(m), tomMelhoria(m)), abre: () => janelaMelhoria(m.id), foco: 'melhoria-' + m.id });
  const lugar = el('div', { class: 'robo-lista' }), inicio = Math.max(abertas, 10);
  const pintar = () => {
    const n = Math.min(todas.length, Number(rascunhos.get('atividade-melhorias')) || inicio);
    lugar.replaceChildren(...todas.slice(0, n).map(linha), ...(n < todas.length ? [el('div', { class: 'collapsed' }, el('span', {}, 'Mostrando ' + n + ' de ' + todas.length),
      el('button', { type: 'button', class: 'link', 'data-foco': 'melhorias-mais', onclick: () => { rascunhos.set('atividade-melhorias', String(n + 20)); pintar(); } }, 'Ver mais ›'))] : []));
  };
  pintar();
  return dobraRobo('robo-pedidos-melhoria', tituloDobra('Pedidos de mudança', (abertas ? quantidade(abertas, 'aberto', 'abertos') : 'nenhum aberto') + ' · ' + quantidade(todas.length - abertas, 'encerrado', 'encerrados')), lugar);
}
const FILTROS_ATIVIDADE = [['tudo', 'Tudo'], ['precisa', 'Precisa de você'], ['publicacoes', 'Publicações'], ['avisos', 'Avisos'], ['pedidos', 'Pedidos'], ['painel', 'Ações no painel']];
function registrosTecnicos(d) {
  const s = d.dia?.assistente;
  if (!s) return null;
  const seg = (ms) => (ms == null ? '—' : ms < 1000 ? 'menos de 1 s' : (Math.round(ms / 100) / 10).toLocaleString('pt-BR') + ' s');
  const horaSP2 = (em) => (em ? new Date(em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
  const ia = s.ia || {};
  return dobra('robo-registros-tecnicos', 'Registros técnicos do assistente',
    el('ul', { class: 'casa-fontes' },
      el('li', {}, 'Tempo de resposta da IA: ' + (ia.latencia ? 'metade em até ' + seg(ia.latencia.p50) + ', quase todas em até ' + seg(ia.latencia.p95) : 'sem dados ainda')),
      ...Object.entries(ia.modelos || {}).map(([nome, m]) => el('li', {}, 'Modelo ' + nome + ': ' + quantidade(m.ok, 'resposta', 'respostas') + (m.erro ? ', ' + quantidade(m.erro, 'falha', 'falhas') : '') + (m.latencia ? ' · tempo típico ' + seg(m.latencia.p50) : '')))),
    ia.chamadasHoje != null ? el('p', {}, 'Uso de IA hoje: ' + ia.chamadasHoje + ' pedidos' + (ia.custoDoDia == null ? '' : ' · US$ ' + ia.custoDoDia.toLocaleString('pt-BR'))) : null,
    s.versao ? el('p', { class: 'suave' }, 'Versão no ar: ' + s.versao.commit + (s.versao.quem ? ' · publicada por ' + s.versao.quem : '') + (s.versao.em ? ' · ' + horaSP2(s.versao.em) : '')) : null,
    (s.pedidos || []).length ? el('div', {}, el('h3', {}, 'Pedidos do WhatsApp (' + s.pedidos.length + ')'), el('ul', { class: 'casa-fontes' }, s.pedidos.map((p) => el('li', {}, p.id + ' · ' + horaSP2(p.criadoEm) + ' · ' + p.estado + ' · entrega ' + String(p.entrega).replace('_', ' ')
      + (p.primeiraRespostaMs != null ? ' · 1ª resposta ' + Math.round(p.primeiraRespostaMs / 100) / 10 + ' s' : '') + (p.totalMs != null ? ' · total ' + Math.round(p.totalMs / 100) / 10 + ' s' : '')
      + (p.motivo ? ' · ' + p.motivo : '') + (p.etapas?.length ? ' · etapas: ' + p.etapas.map((e) => e.etapa).filter((e, k, l) => l.indexOf(e) === k).join(' → ') : ''))))) : null,
    (s.consultas || []).length ? el('div', {}, el('h3', {}, 'Consultas recentes (' + s.consultas.length + ')'), el('ul', { class: 'casa-fontes' }, s.consultas.map((c) => el('li', {}, horaSP2(c.em) + ' · ' + (c.fontes || []).join(', ') + (c.periodo ? ' · ' + c.periodo : '') + ' · via ' + c.via + ' · ' + c.ms + ' ms')))) : null);
}
function desenharRoboAtividade(d, apelido = '') {
  setTimeout(() => { if (!pubVivo.dados && !pubVivo.falha) lerPublicacoes(); }, 0);
  for (const k of ['auditoria','autorizacoes','notificacoes','desempenho']) abrirBlocoPeloApelido('robo-' + k, [k], apelido);
  const a = pubVivo.dados || d.acompanhamento, pubs = publicacoesAtuais(d);
  const esperando = pubs.filter(precisaDoDono), pendentes = (d.autorizacoes || []).filter((x) => x.situacao === 'pendente');
  const decisoes = (d.melhorias || []).filter((m) => m.esperaVoce), nEspera = esperando.length + pendentes.length + decisoes.length;
  const eventos = eventosDaAtividade(d);
  const filtroSalvo = rascunhos.get('atividade-filtro');
  let filtro = FILTROS_ATIVIDADE.some(([k]) => k === filtroSalvo) ? filtroSalvo : 'tudo', limite = Number(rascunhos.get('atividade-limite')) || 30;
  const busca = campo('atividade-busca', 'input', { type: 'search', placeholder: 'Buscar', autocomplete: 'off', 'aria-label': 'Buscar na atividade' });
  const linhaTempo = el('div', { class: 'robo-linha-tempo' }), rodape = el('div', { class: 'collapsed' });
  const dias = [], itens = eventos.map((e) => ({ e, no: e.no() }));
  for (const it of itens) { const rot = rotuloDia(it.e.em); if (dias.at(-1)?.rot !== rot) { dias.push({ rot, no: el('div', { class: 'daylab' }, rot), itens: [] }); } dias.at(-1).itens.push(it); }
  linhaTempo.append(...dias.flatMap((g) => [g.no, ...g.itens.map((x) => x.no)]));
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar a atividade' });
  const quadro = blocoRobo(null, linhaTempo, eventos.length ? rodape : el('div', { class: 'empty' }, el('span', {}, 'Nenhum evento registrado ainda.')));
  const aplicar = () => {
    const termo = normalizarBusca(busca.value).replace(/^#/, '');
    let mostrados = 0, total = 0;
    for (const g of dias) {
      let algum = false;
      for (const it of g.itens) {
        const passa = (filtro === 'tudo' || it.e.tipos.includes(filtro)) && combinaBusca(it.e.termo, termo);
        if (passa) total++;
        const mostrar = passa && mostrados < limite;
        if (mostrar) { mostrados++; algum = true; }
        it.no.hidden = !mostrar;
      }
      g.no.hidden = !algum;
    }
    // sem nada esperando, a faixa do topo já diz isso: não repete embaixo
    quadro.hidden = filtro === 'precisa' && !total && !termo;
    for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.filtro === filtro));
    rodape.replaceChildren(el('span', {}, total ? 'Mostrando ' + mostrados + ' de ' + quantidade(total, 'evento', 'eventos') : termo ? 'Nada encontrado para essa busca.' : 'Nada deste tipo por enquanto.'),
      total > mostrados ? el('button', { type: 'button', class: 'link', onclick: () => { limite += 30; rascunhos.set('atividade-limite', String(limite)); aplicar(); } }, 'Ver mais ›') : '');
  };
  chips.append(...FILTROS_ATIVIDADE.map(([k, nome]) => el('button', { type: 'button', 'data-filtro': k, 'data-foco': 'atividade-filtro-' + k, onclick: () => { filtro = k; rascunhos.set('atividade-filtro', k); limite = 30; rascunhos.delete('atividade-limite'); aplicar(); } },
    nome, k === 'precisa' && nEspera ? el('small', {}, ' ' + nEspera) : null)));
  busca.addEventListener('input', () => { limite = 30; aplicar(); });
  aplicar();
  const pubsRejeitadas = a?.rejeitadas || [];
  return el('div', { class: 'robo-tela robo-atividade' },
    pubVivo.falha >= 2 ? el('p', { class: 'info', role: 'status' }, 'A ponte não está respondendo agora. O que aparece é a última leitura.') : null,
    a && a.publicador === false ? el('p', { class: 'info', role: 'status' }, 'O publicador está parado: nada vai ser testado nem publicado até ele voltar.') : null,
    nEspera ? el('div', { class: 'actbox' }, el('h3', {}, 'Esperando seu ok · ' + nEspera),
      esperando.map((p) => el('div', { class: 'espera' }, el('p', {}, el('b', {}, fraseDoDono(p)), ' · ' + motivoDaEspera(p)),
        el('div', { class: 'btns' }, el('button', { type: 'button', class: 'btn p sm', 'data-foco': 'ver-confirmar-' + p.id, onclick: () => janelaPublicacao(p.id) }, tipoPub(p) === 'problemas' ? 'Ver e tentar de novo' : 'Ver e confirmar')))),
      pendentes.map((x) => el('div', { class: 'espera' }, el('p', {}, el('b', {}, 'Autorização'), ' · ' + ({ apagar: 'apagar item do cofre', apagar_perfil: 'apagar perfil', entregar: 'entregar item do cofre', parar: 'encerrar atendimento', agendada: 'agendar mensagem', compra: 'revisar compra' }[x.tipo] || 'operação') + ' · vence ' + quandoLeitura(x.ate)),
        x.destino ? el('div', { class: 'btns' }, atalho(x.destino, 'Abrir revisão', 'btn sm')) : el('p', { class: 'note' }, 'Confirme na conversa que pediu a operação.'))),
      decisoes.map((m) => el('div', { class: 'espera' }, el('p', {}, el('b', {}, fraseInicial(m.titulo || cortarFrase(m.texto, 90))), ' · pedido de mudança; responda no grupo Meu'),
        el('div', { class: 'btns' }, el('button', { type: 'button', class: 'btn sm', 'data-foco': 'ver-melhoria-' + m.id, onclick: () => janelaMelhoria(m.id) }, 'Ver pedido')))))
      : blocoRobo(null, el('div', { class: 'empty' }, el('span', { class: 'chip ok', 'aria-hidden': 'true' }, '✓'), el('span', {}, el('b', {}, 'Nada esperando você.'), el('span', { class: 'so-pc' }, ' Quando uma publicação ou autorização precisar do seu ok, ela aparece aqui e em Hoje.')))),
    el('div', { class: 'robo-filtros' }, chips, busca),
    !a ? el('p', { class: 'suave', role: 'status' }, 'Lendo a fila de publicação…') : null,
    quadro,
    blocoRobo('Mais registros', blocoMelhorias(d),
    pubsRejeitadas.length ? dobraRobo('pub-rejeitadas', tituloDobra('Publicações rejeitadas e substituídas', String(pubsRejeitadas.length)), listaRejeitadas(pubsRejeitadas)) : null,
    apelido === 'auditoria' ? dobraRobo('robo-auditoria', 'Registro do painel', abaAuditoria(d)) : linhaRobo({ nome: 'Registro do painel', meta: 'cada ação feita aqui, com data e resultado', href: 'robo/auditoria' }),
    apelido === 'autorizacoes' ? dobraRobo('robo-autorizacoes', 'Autorizações', abaAutorizacoes(d)) : linhaRobo({ nome: 'Autorizações', meta: 'o que você autorizou ou recusou', href: 'robo/autorizacoes' }),
    apelido === 'notificacoes' ? dobraRobo('robo-notificacoes', 'Avisos enviados', centralNotificacoes(d)) : linhaRobo({ nome: 'Avisos enviados', meta: 'central de notificações: ler, adiar, resolver e arquivar', href: 'robo/notificacoes' }),
    linhaRobo({ nome: 'Todas as tarefas', meta: 'agenda, contas e atendimentos', href: 'hoje/tarefas' }),
    dobraRobo('robo-desempenho', 'Desempenho e registros técnicos', ...desempenhoRobo(d), registrosTecnicos(d),
      d.entregaAvisos?.testes?.length ? dobra('avisos-teste', 'Mensagens de teste (' + d.entregaAvisos.testes.length + ')', el('p', { class: 'suave' }, 'Envios feitos para testar o número de avisos. Não contam como avisos reais.'),
        lista(d.entregaAvisos.testes.map((i) => el('div', { class: 'item' }, el('p', { class: 'texto-aviso' }, i.texto), el('p', { class: 'suave' }, quandoLeitura(i.em)))))) : null)));
}
const listaRejeitadas = (rejeitadas) => el('div', { class: 'robo-lista' }, rejeitadas.map((p) => linhaRobo({ nome: fraseDoDono(p), meta: [quemPub(p.quem), p.commit, p.texto].filter(Boolean).join(' · ') })));

function respostaAtendimento(m, registro) {
  const chave = 'resposta-' + m.apelido, texto = campo(chave, 'textarea', { rows: 3, maxlength: 1000, 'aria-label': 'Sua resposta para ' + m.apelido, placeholder: 'Diga o que a ponte deve fazer' });
  return el('div', {}, texto, el('div', { class: 'botoes' }, botao('Responder', () => ({ ...registro, acao: 'responder', texto: texto.value.trim() }), { rota: '/api/conversas', classe: 'on', chave: chave + '-enviar', pergunta: 'Enviar essa orientação sobre ' + m.apelido + '? A ponte pode mandar mensagem.' })));
}
/** Conteúdo da janela "Atendimentos" de Hoje: o que cada conversa pede e as ações (aprovar, responder, pausar, encerrar). */
function conteudoAtendimentos(d, id) {
  const situacoes = { ativa: 'Em andamento', pausada: 'Pausada', decisao: 'Aguardando decisão', limite: 'Aguardando serviço de IA' };
  const itens = [...(d.conversas || [])].sort((a, b) => (b.id === id) - (a.id === id));
  if (!itens.length) return el('p', { class: 'empty' }, 'Nenhum atendimento em andamento.');
  return itens.map((m) => {
    const registro = { apelido: m.apelido, revisao: m.revisao };
    const principal = m.situacao === 'pausada' ?
      botao('Retomar atendimento', { ...registro, acao: 'continuar' }, { rota: '/api/conversas', classe: 'btn-principal',
        pergunta: 'Retomar o atendimento com ' + m.apelido + '? A ponte pode continuar enviando mensagens nesse atendimento.' }) :
      botao('Pausar', { ...registro, acao: 'pausar' }, { rota: '/api/conversas', classe: 'btn-secundario' });
    return el('article', { class: 'atendimento' + (m.id === id ? ' destaque' : '') },
      el('div', { class: 'linha' }, el('strong', { class: 'nome' }, m.apelido), etiqueta(situacoes[m.situacao] || 'Em andamento', 'neutro')),
      el('p', { class: 'suave' }, [m.origem, m.ate ? 'Prazo ' + quandoLeitura(m.ate) : ''].filter(Boolean).join(' · ')),
      m.situacao === 'decisao' ? el('div', {}, el('p', { class: 'quebra' }, m.pergunta || 'Confira o pedido de aprovação no canal do atendimento.'),
        m.simNao ? el('div', { class: 'acoes-janela' }, botao('Aprovar', { ...registro, acao: 'aprovar' }, { rota: '/api/conversas', classe: 'btn-principal', rotuloLongo: 'Aprovar o pedido de ' + m.apelido, pergunta: 'Aprovar o pedido de ' + m.apelido + '? A ponte segue e pode enviar a mensagem.' }),
          botao('Recusar', { ...registro, acao: 'recusar' }, { rota: '/api/conversas', classe: 'btn-secundario', rotuloLongo: 'Recusar o pedido de ' + m.apelido, pergunta: 'Recusar o pedido de ' + m.apelido + '?' })) : respostaAtendimento(m, registro)) : null,
      el('div', { class: 'acoes-janela' }, principal, botao('Encerrar', { ...registro, acao: 'encerrar' }, { rota: '/api/conversas', classe: 'btn-perigo',
        pergunta: 'Encerrar o atendimento com ' + m.apelido + '?' })));
  });
}
const ETAPAS_PEDIDO = {
  fila: 'Recebido na fila', rodando: 'Processamento iniciado', interpretacao: 'Interpretação pela IA',
  acao: 'Ação identificada', entrega: 'Tentativa de entregar o resultado', leitura_banco: 'Consulta ao banco',
  leitura_documento: 'Leitura do documento', transcricao: 'Transcrição de áudio', autorizacao: 'Confirmação consumida',
  cancelamento_solicitado: 'Cancelamento solicitado',
};
