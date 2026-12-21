'use strict';
// ---------- Chat ----------
// A conversa fica no robô (chats/<ia>.jsonl); o navegador só recebe o texto das mensagens.
const IAS_CHAT = [['claude', 'Claude Code'], ['codex', 'Codex'], ['deepseek', 'DeepSeek']];
const nomeDaIA = (ia) => (IAS_CHAT.find(([k]) => k === ia) || IAS_CHAT[0])[1];
const ehIA = (ia) => IAS_CHAT.some(([k]) => k === ia);
const conversas = new Map();
let chatEmTela = '';
const CONFIRMA_PUBLICAR = 'Autoriza publicar a edição e reiniciar a Ponte e os serviços afetados no S20?';
const ANEXOS = new Map(); // ia -> { nome, tipo, dados(base64), tamanho }
const ANEXO_MAX = 15 * 1024 * 1024;
const ANEXO_TIPOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];
function lerAnexo(arquivo) {
  return new Promise((ok, erro) => {
    if (!arquivo) return ok(null);
    if (!ANEXO_TIPOS.includes(arquivo.type)) return erro(new Error('Formato não aceito. Use PDF, JPG, PNG, WEBP ou GIF.'));
    if (arquivo.size > ANEXO_MAX) return erro(new Error('Arquivo grande demais (máximo 15 MB).'));
    const leitor = new FileReader();
    leitor.onerror = () => erro(new Error('Não consegui ler o arquivo.'));
    leitor.onload = () => ok({ nome: arquivo.name || 'anexo', tipo: arquivo.type, dados: String(leitor.result).split(',')[1] || '', tamanho: arquivo.size });
    leitor.readAsDataURL(arquivo);
  });
}
function anexoChat(ia, caixa) {
  const entrada = el('input', { type: 'file', accept: 'application/pdf,image/jpeg,image/png,image/webp,image/gif', hidden: true });
  const rotulo = el('span', { class: 'suave' });
  const mostrar = () => {
    const a = ANEXOS.get(ia);
    rotulo.textContent = a ? 'Anexo: ' + a.nome + ' (' + Math.round(a.tamanho / 1024) + ' KB)' : '';
  };
  const botaoAnexar = el('button', { type: 'button', class: 'leve', 'data-foco': 'chat-anexar', onclick: () => entrada.click() }, '📎 Anexar PDF ou imagem');
  const remover = el('button', { type: 'button', class: 'leve', hidden: true, onclick: () => { ANEXOS.delete(ia); mostrar(); remover.hidden = true; } }, 'Remover anexo');
  entrada.addEventListener('change', async () => {
    try {
      const a = await lerAnexo(entrada.files && entrada.files[0]);
      if (a) { ANEXOS.set(ia, a); mostrar(); remover.hidden = false; }
    } catch (e) { avisar(e.message, true); }
    entrada.value = '';
  });
  caixa.addEventListener('paste', async (ev) => {
    const itens = ev.clipboardData && ev.clipboardData.items;
    if (!itens) return;
    for (const it of itens) {
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        ev.preventDefault();
        try {
          const a = await lerAnexo(it.getAsFile());
          if (a) { ANEXOS.set(ia, a); mostrar(); remover.hidden = false; avisar('Print colado como anexo.'); }
        } catch (e) { avisar(e.message, true); }
        return;
      }
    }
  });
  mostrar();
  remover.hidden = !ANEXOS.get(ia);
  return el('div', { class: 'chat-anexo' }, el('div', { class: 'botoes' }, botaoAnexar, remover), rotulo, entrada);
}
const ESTADOS_PUBLICACAO = { fila: 'Na fila', integrando: 'Integrando no Git', testando: 'Testando no S20',
  publicando: 'Publicando', publicada: 'Publicada', conflito: 'Conflito de código', falhou: 'Publicação interrompida', rejeitada: 'Rejeitada' };

async function acaoPublicar(chat, id, decisao) {
  if (!decisao && !confirm(CONFIRMA_PUBLICAR)) return;
  if (decisao === 'rejeitar' && !confirm('Rejeitar a publicação desta edição?')) return;
  if (chat.acaoPublicacao) return;
  chat.acaoPublicacao = id;
  chat.erro = '';
  desenhar();
  try {
    const { publicacao } = await api('/api/chat/publicacoes', { id, decisao, autoriza: !decisao });
    (chat.publicacoes ||= {})[id] = publicacao;
  } catch (e) {
    if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.');
    chat.erro = e.status ? e.message : 'Não consegui registrar a decisão. Verifique a conexão.';
  } finally {
    chat.acaoPublicacao = '';
    if (conversas.get(chatEmTela) === chat) desenhar();
  }
}

/** Log do laço do publicador (T-0024): some quando não há nada e nunca apaga o que já está na tela. */
function blocoLogPublicador(chat) {
  const log = String(chat.logPublicador || '').trim();
  return dobra('chat-log-'+chatEmTela,'Diagnóstico do publicador',el('div',{class:'chat-log','aria-label':'Log do publicador'},
    log?el('pre',{tabindex:'0'},log):el('p',{class:'suave'},'O publicador ainda não registrou nada.')));
}

function andamentoPublicacao(edicao, chat) {
  const p = chat.publicacoes?.[edicao.id];
  const botaoPublicacao = (texto, decisao) => el('button', { type: 'button', disabled: !!chat.acaoPublicacao,
    onclick: () => acaoPublicar(chat, edicao.id, decisao) }, texto);
  if (!p) return botaoPublicacao('Publicar edição');
  return el('div', { class: 'chat-publicacao' },
    el('p', { role: 'status' }, el('strong', {}, ESTADOS_PUBLICACAO[p.situacao] || 'Publicação'), ' · ', p.texto),
    p.versao?el('p',{class:'suave'},'Versão '+String(p.versao).slice(0,12)):null,
    p.em?el('p',{class:'suave'},'Atualizado '+quandoLeitura(p.em)):null,
    p.situacao === 'fila' && chat.publicadorAtivo === false ? el('p', { class: 'suave' }, 'A publicação será retomada quando o publicador do servidor voltar a responder.') : null,
    p.situacao === 'falhou' ? el('div', { class: 'botoes' }, botaoPublicacao('Tentar novamente')) : null,
    p.situacao === 'conflito' ? el('div', { class: 'botoes' },
      botaoPublicacao('Aceitar trechos da edição', 'tarefa'), botaoPublicacao('Manter trechos atuais', 'atual'),
      botaoPublicacao('Tentar com Opus', 'tentar'), botaoPublicacao('Rejeitar', 'rejeitar')) : null);
}

async function atualizarPublicacoes() {
  const ia = chatEmTela, chat = conversas.get(ia);
  if (!csrf || !chat || chat.consultandoPublicacoes || chat.acaoPublicacao) return;
  const ids = chat.mensagens.flatMap((m) => m.edicao?.id ? [m.edicao.id] : []);
  chat.consultandoPublicacoes = true;
  try {
    const r = await api('/api/chat/publicacoes?ids=' + encodeURIComponent(ids.join(',')));
    if (conversas.get(ia) !== chat) return;
    chat.publicadorAtivo = r.publicadorAtivo;
    if (typeof r.log === 'string') chat.logPublicador = r.log;
    for (const p of r.publicacoes || []) {
      chat.publicacoes ||= {};
      if ((chat.publicacoes[p.id]?.em || 0) <= p.em) chat.publicacoes[p.id] = p;
    }
  } catch (e) {
    if (e.status === 401 && conversas.get(ia) === chat) return abrirLogin('Sua sessão expirou. Entre para continuar.');
  } finally {
    chat.consultandoPublicacoes = false;
    if (conversas.get(chatEmTela) === chat) desenhar();
  }
}
setInterval(atualizarPublicacoes, 5000);

/** "14:32" no mesmo dia; "12/12 14:32" em outro. */
function horaDaMensagem(em) {
  const n = Number(em), d = new Date(Number.isFinite(n) && n > 0 ? n : em);
  if (!Number.isFinite(d.getTime())) return '';
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? hora : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + hora;
}

function mensagemDaConversa(m, ia, chat) {
  const daIA = m.de === 'ia', n = Number(m.em), quando = new Date(Number.isFinite(n) && n > 0 ? n : m.em);
  const patch = m.edicao && '/api/chat/edicao.patch?id=' + encodeURIComponent(m.edicao.id);
  return el('div', { class: 'chat-msg ' + (daIA ? 'ia' : 'voce') },
    el('div', { class: 'chat-balao quebra' }, String(m.texto == null ? '' : m.texto),
      m.referencia ? el('details', {}, el('summary', {}, 'Resposta anexada de ' + nomeDaIA(m.referencia.ia)),
        el('div', { class: 'quebra' }, m.referencia.texto)) : null,
      patch ? el('div', {class:'chat-edicao'},
        dobra('arquivos-edicao-'+m.edicao.id,quantidade((m.edicao.arquivos||[]).length,'arquivo alterado','arquivos alterados'),
          el('ul',{},(m.edicao.arquivos||[]).map(nome=>el('li',{},el('code',{},nome))))),
        el('div', { class: 'botoes' },
          el('a', { class: 'bt', href: patch + '&ver=1', target: '_blank', rel: 'noopener' }, 'Ver diff'),
          el('button', { type: 'button', class: 'leve', disabled: chat.enviando, onclick: () => {
            chat.edicaoAnterior = m.edicao.id;
            desenhar();
            document.querySelector('[data-foco="chat-texto-' + ia + '"]')?.focus();
          } }, 'Continuar edição')),
        m.edicao.incompleta ? el('p', { class: 'suave' }, 'Edição parcial. Continue a edição para concluir o pedido.') : andamentoPublicacao(m.edicao, chat)) : null),
    el('div', { class: 'chat-meta' }, el('span', {}, daIA ? nomeDaIA(ia) : 'Você'),
      el('time', { datetime: Number.isFinite(quando.getTime()) ? quando.toISOString() : null }, horaDaMensagem(m.em))));
}

function abaChat(d, parte) {
  const ia = ehIA(parte) ? parte : 'claude', nome = nomeDaIA(ia);
  const chat = conversas.get(ia);
  const o = [cabecalho('Conversa', 'Converse, edite e acompanhe as alterações de cada agente.'),
    subsecoes('chat', ia, IAS_CHAT)];
  const ocupado = chat.carregando || chat.enviando;
  const conversa = el('div', { class: 'chat-mensagens', role: 'log', 'aria-live': 'polite', 'aria-busy': String(ocupado),
    'aria-label': 'Conversa com o ' + nome, 'data-chat-ia': ia, tabindex: '0' });
  if (chat.carregando && !chat.mensagens.length) conversa.append(el('p', { class: 'suave', role: 'status' }, 'Carregando a conversa…'));
  else if (!chat.mensagens.length) conversa.append(el('p', { class: 'suave' }, 'Nenhuma mensagem ainda. Escreva abaixo para começar.'));
  else conversa.append(...chat.mensagens.map((m) => mensagemDaConversa(m, ia, chat)));
  const caixa = campo('chat-texto-' + ia, 'textarea', {
    rows: '3', maxlength: '4000', autocomplete: 'off', placeholder: 'Escreva para o ' + nome + '…',
    'aria-label': 'Mensagem para o ' + nome, 'aria-describedby': 'chat-dica',
  });
  const chaveContexto = 'chat-contexto-' + ia;
  const contexto = el('select', { 'data-foco': chaveContexto },
    el('option', { value: '' }, 'Sem anexo'), IAS_CHAT.filter(([id]) => id !== ia)
      .map(([id, rotulo]) => el('option', { value: id }, rotulo)));
  contexto.value = rascunhos.get(chaveContexto) || '';
  contexto.addEventListener('change', () => rascunhos.set(chaveContexto, contexto.value));
  caixa.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey || !matchMedia('(pointer: fine)').matches) return;
    ev.preventDefault();
    enviarChat(ia, caixa, contexto);
  });
  const enviar = el('button', { type: 'submit', class: 'on', 'data-foco': 'chat-enviar', disabled: ocupado,
    'aria-disabled': String(ocupado) }, chat.enviando ? 'Enviando…' : 'Enviar');
  const limpar = botao('Limpar histórico', { ia }, {
    rota: '/api/chat/limpar', classe: 'leve', rotuloLongo: 'Limpar histórico com o ' + nome,
    pergunta: 'Apagar o histórico com o ' + nome + '? A conversa não pode ser recuperada.', extra: { disabled: ocupado },
    aoDar: () => { chat.mensagens = []; chat.erro = ''; chat.edicaoAnterior = ''; },
  });
  return [...o, el('section', { class: 'secao', id: 'conversa', 'aria-labelledby': ia + '-titulo' },
    el('h2', { id: ia + '-titulo', tabindex: '-1' }, 'Conversa com o ' + nome),
    el('div', { class: 'cartao chat' },
      el('div',{class:'chat-cabecalho'},el('div',{},etiqueta(chat.enviando?'Respondendo':chat.carregando?'Carregando':'Disponível para mensagem',ocupado?'aviso':'neutro'),
        el('p',{class:'suave'},quantidade(chat.mensagens.length,'mensagem','mensagens')+' no histórico carregado')),
        el('div',{class:'botoes'},el('button',{type:'button',class:'leve',onclick:()=>{conversa.scrollTop=conversa.scrollHeight;conversa.focus({preventScroll:true});}},'Ir ao fim'),atalho('arvore','Publicações'))),
      conversa,
      chat.erro ? el('p', { class: 'erro', role: 'alert' }, chat.erro) : null,
      el('form', { class: 'chat-form', onsubmit: (ev) => {
        ev.preventDefault();
        enviarChat(ia, caixa, contexto);
      } },
        el('label', {}, 'Sua mensagem', caixa),
        anexoChat(ia, caixa),
        dobra('contexto-chat-'+ia,contexto.value?'Contexto: '+nomeDaIA(contexto.value):'Contexto de outro agente',el('label',{},'Anexar a última resposta de',contexto)),
        chat.edicaoAnterior ? el('div', { class: 'botoes' },
          el('span', { class: 'suave' }, 'Continuando a edição ' + chat.edicaoAnterior.slice(0, 8)),
          el('button', { class: 'leve', type: 'button', disabled: ocupado, onclick: () => { chat.edicaoAnterior = ''; desenhar(); } }, 'Nova edição')) : null,
        el('p', { class: 'suave', id: 'chat-dica' }, 'No computador, Enter envia e Shift+Enter quebra a linha. No celular, use Enviar.'),
        el('div', { class: 'botoes' }, enviar)),
      dobra('chat-opcoes-'+ia,'Histórico e diagnóstico',limpar,blocoLogPublicador(chat))))];
}

/** Troca de IA (ou volta para a aba) recarrega o histórico dela; nunca mistura as conversas. */
function garantirChat(aba, parte) {
  const ia = aba === 'chat' ? (ehIA(parte) ? parte : 'claude') : '';
  if (chatEmTela === ia) return;
  chatEmTela = ia;
  if (!ia) return;
  if (!conversas.has(ia)) conversas.set(ia, { mensagens: [], carregando: false, enviando: false, erro: '' });
  const chat = conversas.get(ia);
  if (chat.carregando || chat.enviando) return;
  chat.carregando = true;
  setTimeout(() => carregarChat(ia, chat), 0);
}

async function carregarChat(ia, chat) {
  if (!csrf || conversas.get(ia) !== chat) return;
  try {
    const r = await api('/api/chat?ia=' + encodeURIComponent(ia));
    if (conversas.get(ia) !== chat) return;
    chat.mensagens = Array.isArray(r.mensagens) ? r.mensagens : [];
    if (chatEmTela === ia) atualizarPublicacoes();
  } catch (e) {
    if (conversas.get(ia) !== chat) return;
    if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.');
    chat.erro = e.status ? e.message : 'Não consegui carregar a conversa. Verifique a conexão e tente de novo.';
  } finally {
    chat.carregando = false;
    if (chatEmTela === ia && conversas.get(ia) === chat) desenhar();
  }
}

async function enviarChat(ia, caixa, contexto, modo = 'conversa') {
  const chat = conversas.get(ia);
  if (emAcao || !chat || chat.carregando || chat.enviando) return;
  const texto = String(caixa.value || '').replace(/\r\n/g, '\n').trim();
  const contextoDe = contexto.value;
  if (!texto) {
    chat.erro = 'Escreva uma mensagem antes de enviar.';
    desenhar();
    document.querySelector('[data-foco="chat-texto-' + ia + '"]')?.focus();
    return;
  }
  const edicaoAnterior = chat.edicaoAnterior || '';
  chat.enviando = 'enviando';
  chat.erro = '';
  desenhar();
  try {
    const r = await api('/api/chat', { ia, texto, contextoDe, modo: 'auto', edicaoAnterior }, 980000);
    if (conversas.get(ia) !== chat) return;
    chat.mensagens = Array.isArray(r.mensagens) ? r.mensagens : [];
    if (chat.mensagens.at(-1)?.edicao) chat.edicaoAnterior = chat.mensagens.at(-1).edicao.id;
    if (r.publicacao) (chat.publicacoes ||= {})[r.publicacao.id] = r.publicacao;
    if (rascunhos.get(caixa.dataset.foco) === caixa.value) rascunhos.delete(caixa.dataset.foco);
    if (rascunhos.get(contexto.dataset.foco) === contextoDe) rascunhos.delete(contexto.dataset.foco);
  } catch (e) {
    if (conversas.get(ia) !== chat) return;
    if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.');
    chat.erro = e.status ? e.message : 'A conexão caiu. Sua mensagem continua aqui. Tente de novo.';
  } finally {
    chat.enviando = false;
    if (chatEmTela === ia && conversas.get(ia) === chat) desenhar();
  }
}

