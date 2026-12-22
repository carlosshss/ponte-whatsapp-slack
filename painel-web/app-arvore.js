'use strict';
// ---------- Melhorias ----------
const botaoReiniciar = (classe = '') => botao('Reiniciar o robô', {}, { rota: '/api/reiniciar', classe, pergunta: 'O robô faz os testes, reinicia e fica uns 2 minutos fora do ar. Pode ser agora?' });

// ---------- Árvore de acompanhamento ----------
// Cada pedido de melhoria vira um galho: desenvolvimento → publicação → no ar.
// Os estados vêm de d.melhorias (estado) e de /api/publicacoes (situacao), sem inventar dado novo.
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
  const medida=(titulo,x)=>el('div',{class:'cartao indicador'},el('dt',{},titulo),el('dd',{},tempo(x?.ms)),el('dd',{class:'suave'},'Quase todos levam até isso · '+(x?.amostra||0)+' pedidos medidos'));
  return [secao('desempenho','Pedidos do WhatsApp',m?el('dl',{class:'indicadores'},medida('Primeira resposta',m.primeiraResposta),medida('Espera na fila',m.espera),medida('Duração da execução',m.duracao)):vazio('Métricas ainda indisponíveis.'),
    m?el('p',{class:'suave'},m.fila+' na fila · '+m.rodando+' processando · '+m.falhas+' falhas · '+m.interrompidos+' interrompidos. Amostra: '+m.total+' registros recentes. Primeira resposta inclui aviso de andamento; não comprova leitura pelo destinatário.'):null,
    m?.desde != null ? el('p',{class:'suave'},'Registros recebidos de '+quandoLeitura(m.desde)+' até '+quandoLeitura(m.ate)+'.') : null,
    m?.canais?.length ? el('div',{class:'resumo-areas'},m.canais.map(c=>el('article',{class:'cartao'},
      el('h3',{},c.canal), el('p',{class:'suave'},quantidade(c.total,'pedido registrado','pedidos registrados')),
      el('dl',{class:'indicadores'},medida('Primeira resposta',c.primeiraResposta),medida('Espera na fila',c.espera)),
      el('p',{class:'suave'},c.ate3s.amostra ? c.ate3s.quantidade+' de '+c.ate3s.amostra+' primeiras respostas medidas em até 3 s.' : 'Ainda sem primeiras respostas medidas.'),
      el('p',{class:'suave'},c.semPrimeiraResposta+' sem primeira resposta medida · '+c.falhas+' falhas · '+c.contagem.parcial+' parciais · '+c.contagem.cancelado+' cancelados.')))) : null,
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
        (i.textos?.length || i.texto) ? (i.textos?.length ? i.textos : [i.texto]).map((t) => el('p', { class: 'texto-aviso' }, t)) : el('p', { class: 'suave' }, 'O texto deste aviso não foi guardado (registro antigo).'),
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
const ROTA_LEGIVEL = { '/api/login': 'Entrada no painel', '/api/sair': 'Saída do painel', '/api/reautenticar': 'Confirmação de senha', '/api/acao': 'Ação no painel', '/api/conversas': 'Atendimento', '/api/notificacoes': 'Notificações', '/api/integracoes/testar': 'Teste de integração', '/api/senha': 'Troca de senha', '/api/chat': 'Chat', '/api/acesso-remoto/desligar': 'Desligar acesso de fora' };
const resultadoLegivel = (n) => (n < 400 ? 'deu certo' : n === 401 ? 'senha recusada' : n === 403 ? 'sem permissão' : n === 429 ? 'muitas tentativas' : n < 500 ? 'recusado' : 'erro');
function abaAuditoria(d) {
  const linhas = (d.auditoria || []).map((i) => ({
    termo: [i.rota, i.id, i.resultado, i.pedido].join(' '), tipo: i.resultado >= 400 ? 'falhas' : 'sucesso',
    no: el('article', { class: 'item' },
      el('div', { class: 'linha' }, el('strong', { class: 'nome' }, ROTA_LEGIVEL[i.rota] || i.rota), etiqueta(resultadoLegivel(i.resultado), i.resultado >= 400 ? 'aviso' : 'neutro')),
      el('p', { class: 'suave' }, quandoLeitura(i.em)),
      i.pedido ? atalho('hoje/tarefas/' + i.pedido, 'Abrir ' + i.pedido) : null),
  }));
  return secao('auditoria', 'Registro do painel', filtravel('auditoria', 'Buscar no registro', [['', 'Todos'], ['sucesso', 'Sucesso'], ['falhas', 'Falhas']],
    linhas, 'lista', 'Nenhuma operação recente registrada.', 'Nenhuma operação corresponde aos filtros.'));
}
function abaAutorizacoes(d) {
  const rotulos = { apagar: 'Apagar item do cofre', apagar_perfil: 'Apagar perfil', entregar: 'Entregar item do cofre',
    parar: 'Encerrar atendimento', agendada: 'Agendar mensagem', compra: 'Revisar compra' };
  const situacoes = { pendente: 'Aguarda confirmação', expirada: 'Vencida', consumida: 'Confirmação utilizada',
    atendida: 'Operação processada', recusada: 'Revisão recusada', indeterminada: 'Resultado desconhecido', cancelada: 'Cancelada' };
  const linhas = (d.autorizacoes || []).map((i) => ({
    termo: [rotulos[i.tipo], i.canal, situacoes[i.situacao]].join(' '), tipo: i.situacao,
    no: el('article', { class: 'item' }, el('div', { class: 'linha' },
      el('strong', { class: 'nome' }, rotulos[i.tipo] || 'Operação'), etiqueta(situacoes[i.situacao] || i.situacao, 'neutro')),
      el('p', { class: 'suave' }, [i.canal, quandoLeitura(i.em), i.situacao === 'pendente' ? 'Vence ' + quandoLeitura(i.ate) : ''].filter(Boolean).join(' · ')),
      i.destino ? atalho(i.destino, 'Abrir revisão') : i.situacao === 'pendente' ? vazio('Confirme na conversa que solicitou a operação.') : null),
  }));
  return secao('autorizacoes', 'Autorizações', el('p', {}, 'Registro do que você autorizou o robô a fazer. Vazio quer dizer que nada foi registrado ainda.'), el('div', { class: 'botoes' }, atalho('arvore', 'Publicações'), atalho('robo/auditoria', 'Registro do painel')),
    filtravel('autorizacoes', 'Buscar operação ou canal', [['', 'Todas as situações'], ...Object.entries(situacoes)], linhas, 'lista',
      'Nenhuma autorização registrada.', 'Nenhuma autorização corresponde aos filtros.'));
}

// ----- Atividade -----
const ROTA_LEGIVEL_PAINEL = { ...ROTA_LEGIVEL, '/api/agenda': 'Agenda', '/api/compras': 'Compras', '/api/memoria': 'O que o robô lembra', '/api/avisos': 'Avisos ligados ou desligados', '/api/opcoes': 'Mensagens no chat',
  '/api/ia': 'Modelo do assistente', '/api/reiniciar': 'Reinício do robô', '/api/agentes/reiniciar': 'Reinício de um processo', '/api/tarefas/cancelar': 'Cancelamento de pedido', '/api/melhorias': 'Pedido de melhoria',
  '/api/chat/publicacoes': 'Publicação', '/api/chat/limpar': 'Conversa do chat apagada', '/api/compras/frete': 'Compras', '/api/compras/pedido-loja': 'Compras', '/api/compras/conexao': 'Conexão com a loja' };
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
  return t.length > 110 ? t.slice(0, 107).trimEnd() + '…' : t;
}
const precisaDoDono = (p) => tipoPub(p) === 'aguardando' || (!p.chat && (p.acoes || []).some((a) => /^confirmar/.test(a)));
function seloDaPublicacao(p) {
  const t = tipoPub(p);
  if (t === 'publicadas') return ['No ar', 'ok'];
  if (t === 'aguardando' || precisaDoDono(p)) return ['Seu ok', 'warn'];
  if (t === 'problemas') return ['Não subiu', 'bad'];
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
  const linha = textosDoAviso(i).flatMap((t) => String(t).split('\n')).map((t) => semMarcas(t).trim()).find(Boolean);
  return linha ? (linha.length > 90 ? linha.slice(0, 87).trimEnd() + '…' : linha) : (i.tipos || []).map((k) => maiuscula(categorias.get(k) || k)).join(' · ') || 'Aviso';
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
function eventosDaAtividade(d) {
  const ev = [], categorias = new Map((d.avisos || []).map((x) => [x.chave, x.nome]));
  for (const p of publicacoesAtuais(d)) {
    const [rotulo, tom] = seloDaPublicacao(p), nome = fraseDoDono(p);
    ev.push({ chave: 'pub-' + p.id, em: p.em, tipos: ['publicacoes', ...(precisaDoDono(p) ? ['precisa'] : [])], termo: [nome, rotulo, quemPub(p.quem)].join(' '),
      no: () => linhaRobo({ hora: horaCurta(p.em), icone: '🌳', nome, meta: 'Publicação · ' + (p.situacao === 'publicada' ? (p.levou?.length > 1 ? p.levou.length + ' mudanças' : 'no ar') : rotuloPub(p).toLowerCase()), selo: seloRobo(rotulo, tom), abre: () => janelaPublicacao(p.id), foco: 'atividade-pub-' + p.id }) });
  }
  for (const i of gruposDeAvisos(d)) {
    const nome = tituloDoAviso(i, categorias), em = i.ultimaEm || i.em, [rotulo, tom] = i.caixa === 'resolvida' || i.caixa === 'arquivada' ? [i.caixa === 'resolvida' ? 'Resolvido' : 'Arquivado', 'neutral'] : (i.repeticoes > 1 ? i.confirmadas === i.repeticoes : i.entregueEm) ? ['Entregue', 'neutral'] : SELO_AVISO[i.situacao] || ['Enviado', 'neutral'];
    const chave = i.ids?.[0] ?? i.id;
    ev.push({ chave: 'aviso-' + chave, em, tipos: ['avisos'], termo: [nome, rotulo, 'aviso'].join(' '),
      no: () => linhaRobo({ hora: horaCurta(em), icone: '🔔', nome, meta: 'Aviso no WhatsApp ' + (i.privado ? 'privado' : 'comum') + (i.repeticoes > 1 ? ' · ' + i.repeticoes + ' avisos parecidos' : ''), selo: seloRobo(rotulo, tom), abre: () => janelaAviso(chave), foco: 'atividade-aviso-' + chave }) });
  }
  for (const t of d.tarefas || []) {
    if (!t.em) continue;
    const nome = String(t.titulo || 'Pedido').replace(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{10,}\b/g, '').replace(/\b[WP]\d+\b/g, '').replace(/\b[a-f0-9]{10,}\b/g, '').replace(/\s*·\s*(?:·\s*)*$/, '').replace(/\s{2,}/g, ' ').replace(/^[\s·]+/, '').trim() || 'Pedido';
    const ruim = ['falhou', 'interrompido', 'cancelado', 'nao_executado', 'expirado'].includes(t.situacao);
    ev.push({ chave: 'pedido-' + t.id, em: emMs(t.em), tipos: ['pedidos'], termo: [nome, t.origem, ROTULO_TAREFA[t.situacao]].join(' '),
      no: () => linhaRobo({ hora: horaCurta(emMs(t.em)), icone: '💬', nome, meta: ['Pedido', t.origem && t.origem !== 'Pedido' ? 'pelo ' + t.origem : '', t.ativo ? '' : ROTULO_TAREFA[t.situacao]?.toLowerCase()].filter(Boolean).join(' · '),
        selo: seloRobo(t.ativo ? (ROTULO_TAREFA[t.situacao] || 'Em andamento') : ruim ? 'Não feito' : (ROTULO_TAREFA[t.situacao] || 'Encerrado'), t.ativo ? 'warn' : ruim ? 'bad' : 'ok'), href: t.destino || 'hoje/tarefas/' + t.id }) });
  }
  for (const a of d.autorizacoes || []) {
    if (!a.em) continue;
    const pendente = a.situacao === 'pendente', rotulos = { apagar: 'Apagar item do cofre', apagar_perfil: 'Apagar perfil', entregar: 'Entregar item do cofre', parar: 'Encerrar atendimento', agendada: 'Agendar mensagem', compra: 'Revisar compra' };
    ev.push({ chave: 'auto-' + (a.id || a.em), em: emMs(a.em), tipos: ['pedidos', ...(pendente ? ['precisa'] : [])], termo: [rotulos[a.tipo], a.canal, 'autorização'].join(' '),
      no: () => linhaRobo({ hora: horaCurta(emMs(a.em)), icone: '🔑', nome: 'Autorização: ' + (rotulos[a.tipo] || 'operação').toLowerCase(), meta: [a.canal, pendente ? 'vence ' + quandoLeitura(a.ate) : ''].filter(Boolean).join(' · '),
        selo: seloRobo(pendente ? 'Seu ok' : a.situacao === 'expirada' ? 'Vencida' : ['atendida', 'consumida'].includes(a.situacao) ? 'Feita' : a.situacao === 'recusada' ? 'Recusada' : 'Encerrada', pendente ? 'warn' : ['atendida', 'consumida'].includes(a.situacao) ? 'ok' : 'neutral'),
        href: a.destino || null }) });
  }
  // ações do painel: repetidas, uma depois da outra e de perto, viram uma linha só
  const painel = (d.auditoria || []).slice().sort((a, b) => a.em - b.em), grupos = [];
  for (const i of painel) {
    const nome = ROTA_LEGIVEL_PAINEL[i.rota] || 'Ação no painel', u = grupos.at(-1);
    if (u && u.nome === nome && i.em - u.itens.at(-1).em < 600000) u.itens.push(i); else grupos.push({ nome, itens: [i] });
  }
  for (const g of grupos) {
    const primeiro = g.itens[0], ultimo = g.itens.at(-1), falhou = g.itens.filter((x) => x.resultado >= 400).length, uma = (x) => horaCurta(x.em) + ' · ' + resultadoLegivel(x.resultado);
    const linha = g.itens.length === 1 ? () => linhaRobo({ hora: horaCurta(ultimo.em), icone: '🖱', nome: g.nome, meta: 'Ação no painel', selo: seloRobo(ultimo.resultado < 400 ? 'Feito' : 'Não feito', ultimo.resultado < 400 ? 'ok' : 'bad'),
      href: ultimo.pedido ? 'hoje/tarefas/' + ultimo.pedido : null })
      : () => el('details', { class: 'robo-grupo', 'data-dobra': 'atividade-grupo-' + primeiro.id, open: abertos.has('atividade-grupo-' + primeiro.id) },
        el('summary', { class: 'row' }, el('span', { class: 'time' }, horaCurta(ultimo.em)), el('span', { class: 'ic', 'aria-hidden': 'true' }, '🖱'),
          el('div', { class: 'l' }, el('div', { class: 'name' }, g.itens.length + ' ações no painel entre ' + horaCurta(primeiro.em) + ' e ' + horaCurta(ultimo.em)), el('div', { class: 'meta' }, g.nome + (falhou ? ' · ' + quantidade(falhou, 'não feita', 'não feitas') : '') + ' · toque para ver cada uma')),
          el('span', { class: 'more', 'aria-hidden': 'true' }, '›')),
        el('div', { class: 'robo-lista' }, g.itens.slice().reverse().map((x) => el('div', { class: 'row sub' }, el('span', { class: 'time' }, horaCurta(x.em)), el('div', { class: 'l' }, el('div', { class: 'name' }, uma(x)))))));
    ev.push({ chave: 'painel-' + primeiro.id, em: ultimo.em, tipos: ['painel'], termo: g.nome + ' painel', no: linha });
  }
  return ev.filter((x) => Number.isFinite(x.em)).sort((a, b) => b.em - a.em);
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
  const eventos = eventosDaAtividade(d);
  const filtroSalvo = rascunhos.get('atividade-filtro');
  let filtro = FILTROS_ATIVIDADE.some(([k]) => k === filtroSalvo) ? filtroSalvo : 'tudo', limite = Number(rascunhos.get('atividade-limite')) || 30;
  const busca = campo('atividade-busca', 'input', { type: 'search', placeholder: 'Buscar', autocomplete: 'off', 'aria-label': 'Buscar na atividade' });
  const linhaTempo = el('div', { class: 'robo-linha-tempo' }), rodape = el('div', { class: 'collapsed' });
  const dias = [], itens = eventos.map((e) => ({ e, no: e.no() }));
  for (const it of itens) { const rot = rotuloDia(it.e.em); if (dias.at(-1)?.rot !== rot) { dias.push({ rot, no: el('div', { class: 'daylab' }, rot), itens: [] }); } dias.at(-1).itens.push(it); }
  linhaTempo.append(...dias.flatMap((g) => [g.no, ...g.itens.map((x) => x.no)]));
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar a atividade' });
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
    for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.filtro === filtro));
    rodape.replaceChildren(el('span', {}, total ? 'Mostrando ' + mostrados + ' de ' + quantidade(total, 'evento', 'eventos') : 'Nenhum evento corresponde ao filtro.'),
      total > mostrados ? el('button', { type: 'button', class: 'link', onclick: () => { limite += 30; rascunhos.set('atividade-limite', String(limite)); aplicar(); } }, 'Ver mais ›') : null);
  };
  chips.append(...FILTROS_ATIVIDADE.map(([k, nome]) => el('button', { type: 'button', 'data-filtro': k, 'data-foco': 'atividade-filtro-' + k, onclick: () => { filtro = k; rascunhos.set('atividade-filtro', k); limite = 30; rascunhos.delete('atividade-limite'); aplicar(); } },
    nome, k === 'precisa' && esperando.length + pendentes.length ? el('small', {}, ' ' + (esperando.length + pendentes.length)) : null)));
  busca.addEventListener('input', () => { limite = 30; aplicar(); });
  aplicar();
  const pubsRejeitadas = a?.rejeitadas || [], melhorias = (d.melhorias || []).slice().sort((x, y) => y.id - x.id);
  return el('div', { class: 'robo-tela robo-atividade' },
    pubVivo.falha >= 2 ? el('p', { class: 'info', role: 'status' }, 'A ponte não está respondendo agora. O que aparece é a última leitura.') : null,
    a && a.publicador === false ? el('p', { class: 'info', role: 'status' }, 'O publicador está parado: nada vai ser testado nem publicado até ele voltar.') : null,
    esperando.length || pendentes.length ? el('div', { class: 'actbox' }, el('h3', {}, 'Esperando seu ok · ' + (esperando.length + pendentes.length)),
      esperando.map((p) => el('div', { class: 'espera' }, el('p', {}, fraseDoDono(p) + (p.horas?.[p.fase] ? ' · testes passaram às ' + horaCurta(p.horas[p.fase]) : '')),
        el('div', { class: 'btns' }, el('button', { type: 'button', class: 'btn p sm', 'data-foco': 'ver-confirmar-' + p.id, onclick: () => janelaPublicacao(p.id) }, 'Ver e confirmar')))),
      pendentes.map((x) => el('div', { class: 'espera' }, el('p', {}, 'Autorização pendente: ' + ({ apagar: 'apagar item do cofre', apagar_perfil: 'apagar perfil', entregar: 'entregar item do cofre', parar: 'encerrar atendimento', agendada: 'agendar mensagem', compra: 'revisar compra' }[x.tipo] || 'operação') + ' · vence ' + quandoLeitura(x.ate)),
        x.destino ? el('div', { class: 'btns' }, atalho(x.destino, 'Abrir revisão', 'btn sm')) : el('p', { class: 'note' }, 'Confirme na conversa que pediu a operação.'))))
      : blocoRobo(null, vazioRobo('✓', 'Nada esperando você. Quando uma publicação ou autorização precisar do seu ok, ela aparece aqui e em Hoje.')),
    el('div', { class: 'robo-filtros' }, chips, busca),
    !a ? el('p', { class: 'suave', role: 'status' }, 'Lendo a fila de publicação…') : null,
    blocoRobo(null, linhaTempo, eventos.length ? rodape : el('div', { class: 'empty' }, el('span', {}, 'Nenhum evento registrado ainda.'))),
    el('p', { class: 'note' }, atalho('robo/auditoria','Registro do painel'), ' · ', atalho('robo/autorizacoes','Autorizações'), ' · ', 'Outras tarefas (agenda, contas e atendimentos): ', atalho('hoje/tarefas', 'ver todas as tarefas', 'link')),
    pubsRejeitadas.length ? dobra('pub-rejeitadas', 'Publicações rejeitadas e substituídas (' + pubsRejeitadas.length + ')', listaRejeitadas(pubsRejeitadas)) : null,
    melhorias.length ? dobra('robo-pedidos-melhoria', 'Pedidos de mudança (' + melhorias.length + ')', el('div', { class: 'robo-lista' }, melhorias.slice(0, 12).map(galhoArvore))) : null,
    apelido === 'auditoria' ? dobraRobo('robo-auditoria', 'Registro do painel', abaAuditoria(d)) : null,
    apelido === 'autorizacoes' ? dobraRobo('robo-autorizacoes', 'Autorizações', abaAutorizacoes(d)) : null,
    apelido === 'notificacoes' ? dobraRobo('robo-notificacoes', 'Avisos enviados', centralNotificacoes(d)) : null,
    dobraRobo('robo-desempenho', 'Desempenho e registros técnicos', ...desempenhoRobo(d), registrosTecnicos(d),
      d.entregaAvisos?.testes?.length ? dobra('avisos-teste', 'Mensagens de teste (' + d.entregaAvisos.testes.length + ')', el('p', { class: 'suave' }, 'Envios feitos para testar o número de avisos. Não contam como avisos reais.'),
        lista(d.entregaAvisos.testes.map((i) => el('div', { class: 'item' }, el('p', { class: 'texto-aviso' }, i.texto), el('p', { class: 'suave' }, quandoLeitura(i.em)))))) : null));
}
const listaRejeitadas = (rejeitadas) => lista(rejeitadas.map((p) => el('article', { class: 'item' }, el('strong', {}, p.titulo), el('p', { class: 'suave quebra' }, [quemPub(p.quem), p.commit, p.texto].filter(Boolean).join(' · ')))));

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
