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
  } catch (e) {
    if (e.status === 401) { pubVivo.acao = ''; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    avisar(e.status ? e.message : 'A conexão caiu. Atualize para conferir a ação.', true);
  } finally {
    pubVivo.acao = '';
    if (botao?.isConnected) { botao.disabled = false; botao.textContent = def.rotulo; }
    if (D && naTelaDePublicacoes()) {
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
/** f11-1: as publicações ficam em Robô › Atividade (o endereço antigo #arvore leva para lá). */
const naTelaDePublicacoes = () => { const [aba, parte] = destinoAtual(); return aba === 'arvore' || (aba === 'robo' && parte === 'historico'); };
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
    null); // f11-1: a versão no ar mora em Robô › Estado
}
async function lerPublicacoes() {
  if (pubVivo.lendo || !csrf || document.visibilityState !== 'visible' || !naTelaDePublicacoes()) return;
  pubVivo.lendo = true;
  try { pubVivo.dados = await api('/api/publicacoes'); pubVivo.falha = 0; }
  catch (e) {
    if (e.status === 401) { pubVivo.lendo = false; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    pubVivo.falha = Math.min(2, pubVivo.falha + 1);
  }
  pubVivo.lendo = false;
  if (D && naTelaDePublicacoes()) desenhar(); // só refaz a tela se algo mudou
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

