'use strict';
// Todo texto vindo da ponte entra por textContent (nunca innerHTML): nomes de produtos vêm da internet/OCR.
const raiz = document.getElementById('raiz'), recado = document.getElementById('recado');
let atualizacaoPedida = false;
let csrf = '', D = null, emAcao = false, acessoRemotoAtivo = false;
const ABAS = [['hoje', '☼', 'Hoje'], ['dinheiro', 'R$', 'Dinheiro'], ['casa', '⌂', 'Casa'], ['aspirador', '🧹', 'Aspirador'], ['arvore', '🌳', 'Publicações'], ['robo', '⚙︎', 'Robô']];
// Tema do painel: 'auto' segue o sistema; 'claro' e 'escuro' fixam a escolha do dono.
const TEMAS = [['auto', 'Automático', '◐'], ['claro', 'Claro', '☀'], ['escuro', 'Escuro', '☾']];
function temaSalvo() {
  try { const t = localStorage.getItem('tema'); return TEMAS.some(([k]) => k === t) ? t : 'auto'; } catch { return 'auto'; }
}
function aplicarTema(t) {
  if (t === 'claro' || t === 'escuro') document.documentElement.dataset.tema = t;
  else delete document.documentElement.dataset.tema;
  try { if (t === 'auto') localStorage.removeItem('tema'); else localStorage.setItem('tema', t); } catch { /* sem localStorage */ }
}
function botaoTema() {
  const atual = temaSalvo(), [chave, nome, simbolo] = TEMAS.find(([k]) => k === atual) || TEMAS[0];
  const proximo = TEMAS[(TEMAS.findIndex(([k]) => k === chave) + 1) % TEMAS.length];
  return el('button', { type: 'button', class: 'botao-tema', 'data-foco': 'tema',
    'aria-label': 'Tema: ' + nome + '. Trocar para ' + proximo[1] + '.', title: 'Tema: ' + nome,
    onclick: (ev) => { aplicarTema(proximo[0]); const novo = botaoTema(); ev.currentTarget.replaceWith(novo); novo.focus({ preventScroll: true }); } },
    el('span', { class: 'simbolo', 'aria-hidden': 'true' }, simbolo), el('span', {}, nome));
}
const DESTINOS = {
  hoje: ['bem-estar', 'atalhos', 'pendencias', 'agenda', 'tarefas', 'documentos', 'conversas'], busca: [], dinheiro: ['resumo', 'projecao', 'contas', 'cartoes', 'gastos', 'extrato', 'banco', 'financiamentos'], casa: ['resumo', 'assistente', 'lista', 'lotes', 'recorrencia', 'faturas', 'estoque', 'precos', 'ofertas', 'compras', 'carrinho', 'links', 'encomendas', 'equipamentos', 'gestao', 'orcamento', 'economia', 'bem-estar'],
  aspirador: [], arvore: ['geral'], robo: ['conexao', 'assistente', 'historico', 'preferencias', 'diagnostico', 'desempenho', 'notificacoes', 'integracoes', 'auditoria', 'memoria', 'autorizacoes'],
};
// Os nomes são os mesmos das seções; o caminho não depende de dados financeiros ou de conteúdo privado.
const NOMES_SECOES = {
  atalhos:'Atalhos', pendencias:'Pendências', agenda:'Agenda', tarefas:'Central de tarefas', documentos:'Documentos', conversas:'Atendimentos',
  resumo:'Visão geral', projecao:'Próximo mês', contas:'Contas', cartoes:'Cartões', gastos:'Gastos', extrato:'Extrato consolidado', banco:'Banco', financiamentos:'Financiamentos',
  assistente:'Assistente', lista:'Lista e estoque', faturas:'Faturas da casa', estoque:'Lista e estoque', precos:'Preços online', ofertas:'Ofertas locais', compras:'Compras',
  carrinho:'Carrinho', links:'Links para comprar', encomendas:'Encomendas', equipamentos:'Casa e manutenção', gestao:'Gestão da casa', lotes:'Lotes e validade', recorrencia:'Compras recorrentes', orcamento:'Orçamento', economia:'Economia', 'bem-estar':'Bem-estar', 'em-andamento':'Em andamento', historico:'Histórico', 'novo-pedido':'Novo pedido',
  claude:'Claude', codex:'Codex', deepseek:'DeepSeek', geral:'Visão geral', conexao:'Visão geral', preferencias:'Avisos', diagnostico:'Diagnóstico',
  desempenho:'Desempenho', notificacoes:'Notificações', integracoes:'Integrações', auditoria:'Auditoria', memoria:'Memória', autorizacoes:'Autorizações',
};
function caminhoPainel(aba, parte, id) {
  const nome = aba === 'busca' ? 'Busca global' : ABAS.find(([k]) => k === aba)?.[2] || 'Hoje';
  const caminho = [{ destino: aba, nome }];
  if (parte && DESTINOS[aba]?.includes(parte)) caminho.push({destino: aba+'/'+parte,nome:NOMES_SECOES[parte] || parte});
  if (id && caminho.length > 1) {
    if (aba === 'casa' && parte === 'carrinho') {
      if (rascunhos.get('voltar-pedido') === 'casa/encomendas') return [{ destino: 'casa', nome: 'Casa' }, { destino: 'casa/encomendas', nome: 'Encomendas' }, { destino: 'casa/carrinho/' + id, nome: 'Pedido' }];
      caminho.push({ destino: 'casa/carrinho/' + id, nome: 'Pedido' });
    } else caminho.push({destino:aba+'/'+parte+'/'+id,nome:'Registro'});
  }
  return caminho;
}
function destinoAtual() {
  const [aba, parte, id] = location.hash.slice(1).split('/');
  if (aba === 'busca') return ['busca', ''];
  // Pedidos e Conversa saíram do painel (pedido do dono, 20/12/2026): links antigos abrem Publicações.
  if (aba === 'melhorias' || aba === 'chat') return ['arvore', '', ''];
  if (!ABAS.some(([k]) => k === aba)) return ['hoje', ''];
  const aceitaRegistro = (aba === 'hoje' && parte === 'agenda') || (aba === 'dinheiro' && ['gastos', 'contas'].includes(parte));
  const opaco = aba === 'hoje' && parte === 'conversas' ? /^[a-f0-9]{16}$/ :
    aba === 'hoje' && parte === 'tarefas' ? /^[WP][1-9]\d*$/ :
      aba === 'casa' && parte === 'carrinho' ? /^[a-f0-9]{10}$/ :
      aba === 'hoje' && parte === 'documentos' ? /^(?:[a-f0-9]{24}|p[1-9]\d{0,9})$/ : aba === 'dinheiro' && parte === 'extrato' ? /^[bg]:[A-Za-z0-9_-]{1,100}$/ : null;
  const numerico = aceitaRegistro || (aba === 'casa' && parte === 'encomendas');
  const pedido = (opaco?.test(id || '') || (numerico && /^[1-9]\d*$/.test(id || ''))) ? id : '';
  return [aba, DESTINOS[aba]?.includes(parte) ? parte : '', pedido];
}
const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format;
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m) => MES[Number(m.split('-')[1]) - 1];
const diaMes = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
const ACENTOS = { cafe: 'café', racao: 'ração', agua: 'água', salario: 'salário', tres: 'três', conferencia: 'conferência', cartao: 'cartão', saude: 'saúde', farmacia: 'farmácia', combustivel: 'combustível',
  pao: 'pão', feijao: 'feijão', acucar: 'açúcar', oleo: 'óleo', limao: 'limão', macarrao: 'macarrão', sabao: 'sabão', higienico: 'higiênico', credito: 'crédito', debito: 'débito', reuniao: 'reunião', medico: 'médico', agencia: 'agência', alianca: 'aliança',
  // nomes que chegam do banco sem acento (só na exibição; o dado original não muda)
  distribuicao: 'distribuição', producao: 'produção', producoes: 'produções', servico: 'serviço', servicos: 'serviços', comercio: 'comércio', alimentacao: 'alimentação', solucoes: 'soluções',
  informatica: 'informática', eletronicos: 'eletrônicos', confeccoes: 'confecções', instituicao: 'instituição', comunicacao: 'comunicação', educacao: 'educação', construcao: 'construção', manutencao: 'manutenção',
  administracao: 'administração', participacoes: 'participações', negocios: 'negócios', veiculos: 'veículos', mecanica: 'mecânica', eletrica: 'elétrica', otica: 'ótica', acougue: 'açougue',
  transferencia: 'transferência', agropecuaria: 'agropecuária', racoes: 'rações', cosmeticos: 'cosméticos', joao: 'joão', sao: 'são', conceicao: 'conceição', salarios: 'salários', aguas: 'águas', cafes: 'cafés' };
/** Põe o acento que faltou no que foi digitado sem ele, só na hora de mostrar. */
const acentuar = (t) => String(t ?? '').replace(/\p{L}+/gu, (p) => { const c = ACENTOS[p.toLowerCase()]; return !c ? p : p[0] === p[0].toUpperCase() ? c[0].toUpperCase() + c.slice(1) : c; });
/** Título de mudança sem o código interno da fila. */
const tituloLimpo = (t) => String(t || '').replace(/^\s*[PRTM]-?\d+(\s+[RM]\d+)*\s*[:—–-]?\s*/i, '').replace(/\s*[,—–-]?\s*(merge|conflito) resolvido\b/i, '').trim() || 'Edição de código';
const maiuscula = (s) => { const t = acentuar(s); return t.charAt(0).toUpperCase() + t.slice(1); };
/** Nome legível da loja em todas as telas (nunca "mercadoLivre" nem id cru). */
const NOMES_LOJA = { amazon: 'Amazon', ['mercadoLivre']: 'Mercado Livre', shopee: 'Shopee', fort: 'Fort Atacadista', catarinao: 'Catarinão', brasilAtacadista: 'Brasil Atacadista', correios: 'Correios' };
const nomeLoja = (loja, alternativo = '') => {
  if (!loja) return alternativo || 'Loja não identificada';
  return NOMES_LOJA[loja] || alternativo || (String(loja).toLowerCase() === 'mercadolivre' ? 'Mercado Livre' : String(loja));
};
/** Frase vinda do robô começa com maiúscula ("não mudou nenhum arquivo" vira "Não mudou nenhum arquivo"). */
const fraseInicial = (s) => { const t = String(s ?? ''); return t.charAt(0).toUpperCase() + t.slice(1); };
const doisDigitos = (n) => String(n).padStart(2, '0');
/** Quando a leitura do banco foi feita: "hoje às 07:10" ou "12/12 às 07:10". */
function quandoLeitura(em) {
  const n = Number(em), d = new Date(Number.isFinite(n) && n > 0 ? n : em);
  if (!Number.isFinite(d.getTime())) return '';
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? 'hoje às ' + hora : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' às ' + hora;
}
/** Idade de uma leitura em palavras curtas (mesma conta do WhatsApp): "agora", "há 5 min", "há 2 h 10", "há 3 dias". */
function idadeDeMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'sem leitura';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return 'há ' + min + ' min';
  const h = Math.floor(min / 60), resto = min % 60;
  if (h < 24) return 'há ' + h + ' h' + (resto ? ' ' + doisDigitos(resto) : '');
  const d = Math.floor(h / 24);
  return 'há ' + d + ' dia' + (d === 1 ? '' : 's');
}
function idadeDaLeitura(em) {
  const n = Number(em);
  if (Number.isFinite(n) && n > 0) return idadeDeMs(Date.now() - n);
  const t = new Date(em).getTime();
  return Number.isFinite(t) ? idadeDeMs(Date.now() - t) : 'sem leitura';
}
function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
  const cru = tag === 'code' || tag === 'pre' || tag === 'textarea' || /\bquebra\b/.test(e.className);
  const nome = tag === 'h3' || tag === 'h4' || tag === 'strong' || /\bnome\b/.test(e.className);
  let primeiro = true;
  for (const f of filhos.flat(2)) {
    if (f == null || f === false) continue;
    if (f.nodeType) { e.append(f); primeiro = false; continue; }
    let t = cru ? String(f) : acentuar(f);
    // só palavra comum em minúscula no começo (nunca e-mail, endereço ou código)
    if (nome && primeiro && /^\p{Ll}+(\s|,|$)/u.test(t)) t = t.charAt(0).toUpperCase() + t.slice(1);
    primeiro = false;
    e.append(document.createTextNode(t));
  }
  return e;
}

function reautenticar(caminho, corpo) {
  return new Promise((resolver) => {
    const senha = el('input', { type: 'password', autocomplete: 'current-password', required: true, maxlength: 512 });
    const codigo = exigeSegundoFator ? el('input', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, required: true }) : null;
    const enviar = el('button', { type: 'submit', class: 'on' }, 'Confirmar');
    const erro = el('p', { class: 'erro', role: 'status' });
    let token;
    const modal = el('dialog', { 'aria-labelledby': 'titulo-reautenticacao' },
      el('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        enviar.disabled = true;
        try {
          const r = await api('/api/reautenticar', { rota: caminho, corpo, senha: senha.value, codigo: codigo?.value });
          token = r.token;
          modal.close();
        } catch (e) {
          if (e.status === 401) { modal.close(); abrirLogin('Sua sessão expirou. Entre para continuar.'); }
          else { erro.textContent = e.message; senha.select(); }
        } finally {
          senha.value = '';
          if (codigo) codigo.value = '';
          enviar.disabled = false;
        }
      } },
      el('h2', { id: 'titulo-reautenticacao' }, 'Confirme esta operação'),
      el('label', {}, 'Senha do painel', senha),
      codigo ? el('label', {}, 'Código atual do autenticador', codigo) : null,
      erro, el('div', { class: 'botoes' }, enviar, el('button', { type: 'button', onclick: () => modal.close() }, 'Cancelar'))));
    modal.addEventListener('close', () => { modal.remove(); resolver(token); }, { once: true });
    document.body.append(modal);
    modal.showModal();
    senha.focus();
  });
}

async function api(caminho, corpo, timeoutMs = 15000, autenticacao = null) {
  const opcoes = { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual', cache: 'no-store', credentials: 'same-origin' };
  if (corpo) {
    const headers = { 'content-type': 'application/json', 'x-csrf': csrf };
    if (autenticacao) headers['x-ponte-reautenticacao'] = autenticacao;
    Object.assign(opcoes, { method: 'POST', headers, body: JSON.stringify(corpo) });
  }
  const r = await fetch(caminho, opcoes);
  if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) {
    const e = new Error('O acesso externo precisa ser renovado. Reabra o painel para autenticar; não repita a operação sem conferir.'); e.status = 403; e.acessoRemoto = true; throw e;
  }
  const j = await r.json().catch(() => ({}));
  if (r.status === 428 && j.codigo === 'reautenticar' && !autenticacao) {
    const token = await reautenticar(caminho, corpo);
    if (token) return api(caminho, corpo, timeoutMs, token);
    const cancelada = new Error('Operação cancelada.');
    cancelada.status = 499;
    throw cancelada;
  }
  if (!r.ok) { const e = new Error(j.erro || 'Não deu certo agora.'); e.status = r.status; e.acessoRemoto = j.codigo === 'acesso_remoto'; throw e; }
  return j;
}

let sumir = null;
function avisar(texto, erro = false) {
  recado.textContent = texto;
  recado.className = erro ? 'ver erro' : 'ver';
  clearTimeout(sumir);
  sumir = setTimeout(() => { recado.className = ''; recado.textContent = ''; }, erro ? 10000 : 5000);
}
const icone = (s) => el('span', { class: 'simbolo', 'aria-hidden': 'true' }, s);
function atalho(destino, texto, classe = 'bt') {
  return el('a', { href: '#' + destino, class: classe, onclick: (e) => {
    if (location.hash === '#' + destino && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      desenhar({ navegar: true });
    }
  } }, texto);
}
function linkExterno(link, texto, classe) {
  try {
    const url = new URL(link);
    if (['http:', 'https:'].includes(url.protocol)) return el('a', { class: classe, href: url.href, target: '_blank', rel: 'noopener noreferrer' }, texto);
  } catch { /* link indisponível */ }
  return null;
}

function aoProcessar(ocupado) {
  emAcao = ocupado;
  for (const b of document.querySelectorAll('[data-acao]')) b.setAttribute('aria-disabled', String(ocupado));
}

/** Botão que manda um pedido, mostra o que aconteceu e atualiza a tela. */
function botao(rotulo, corpo, { classe = '', rota = '/api/acao', pergunta = '', depois = '', rotuloLongo = '', aoDar = null, chave = '', extra = {} } = {}) {
  const foco = typeof corpo === 'function' ? chave : rota + JSON.stringify(corpo);
  const b = el('button', { class: classe, type: 'button', 'aria-label': rotuloLongo ? acentuar(rotuloLongo) : null, ...extra,
    'data-acao': true, 'data-foco': foco || null, 'aria-disabled': String(emAcao), onclick: async () => {
    if (emAcao) return;
    const c = typeof corpo === 'function' ? corpo() : corpo;
    if (!c || (pergunta && !confirm(acentuar(pergunta)))) return;
    const origem = location.hash;
    aoProcessar(true);
    b.textContent = 'Aguarde…';
    try {
      await buscaAtual;
      if (!csrf) return;
      const r = await api(rota, c, rota === '/api/compras/conferir-revisao' ? 135000 : undefined);
      if (aoDar) aoDar();
      if (rota === '/api/agenda') { await requisicaoAgenda; await carregarAgenda(); }
      if (rota === '/api/compras' || rota === '/api/compras/pedido-loja' || rota === '/api/compras/conferir-revisao') { await requisicaoCompras; await carregarCompras(); }
      if (rota === '/api/memoria') { await requisicaoMemoria; await carregarMemoria(); }
      if (rota === '/api/compras/conexao') await carregarConexaoMercadoLivre();
      avisar(r.texto || (rota === '/api/reiniciar' ? 'Reiniciando. Volte em uns 2 minutos.' : 'Feito.'));
      if (depois && location.hash === origem) location.hash = depois;
      await carregar();
    } catch (e) {
      if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else avisar(e.status ? e.message : 'A conexão caiu. Atualize para conferir se a ação foi registrada.', true);
    } finally {
      if (b.isConnected) b.textContent = rotulo;
      aoProcessar(false);
    }
  } }, rotulo);
  return b;
}
const abertos = new Set();
function dobra(chave, titulo, ...conteudo) {
  const d = el('details', { open: abertos.has(chave), 'data-dobra': chave },
    el('summary', { 'data-foco': 'dobra-' + chave }, titulo), ...conteudo);
  return d;
}
const lista = (itens) => el('div', { class: 'lista' }, itens);
const vazio = (t) => el('p', { class: 'suave' }, t);

const rascunhos = new Map();
function campo(chave, tag, atributos = {}) {
  const c = el(tag, { ...atributos, 'data-foco': chave });
  const checkbox = atributos.type === 'checkbox';
  const prop = checkbox ? 'checked' : 'value';
  c[prop] = rascunhos.get(chave) ?? (checkbox ? !!atributos.checked : '');
  c.addEventListener(checkbox ? 'change' : 'input', () => rascunhos.set(chave, c[prop]));
  return c;
}
function limparCampos(...campos) {
  for (const c of campos) { rascunhos.delete(c.dataset.foco); c.value = ''; }
}
const secao = (id, titulo, ...itens) => el('section', { class: 'secao', id, 'aria-labelledby': id + '-titulo' },
  el('h2', { id: id + '-titulo', tabindex: '-1' }, titulo), ...itens);
const cabecalho = (titulo, detalhe) => el('div', { class: 'titulo-pagina' }, el('h1', { tabindex: '-1' }, titulo), detalhe ? el('p', { class: 'suave' }, detalhe) : null);

let exigeSegundoFator = false;
let pedeUsuario = false;
function telaLogin(semSenha, msg) {
  const usuario = pedeUsuario ? el('input', { type: 'text', name: 'usuario', autocomplete: 'username', autocapitalize: 'none', required: true, maxlength: 80 }) : null;
  const senha = el('input', { type: 'password', name: 'senha', autocomplete: 'current-password', required: true });
  const codigo = exigeSegundoFator ? el('input', { type: 'text', name: 'codigo', autocomplete: 'one-time-code', inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: 6, required: true }) : null;
  const entrar = el('button', { class: 'on', type: 'submit', disabled: semSenha }, 'Entrar');
  const erro = el('p', { class: 'erro', role: 'alert', hidden: !msg }, msg);
  raiz.replaceChildren(el('main', { class: 'entrada' }, el('div', { class: 'entrar cartao' }, marcaPainel(),
    el('h1', {}, 'Entrar no painel'),
    semSenha ? el('p', { class: 'erro' }, 'A senha do painel ainda não foi definida.') : null,
    el('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      if (entrar.disabled) return;
      entrar.disabled = true;
      entrar.textContent = 'Entrando…';
      erro.hidden = true;
      try {
        await api('/api/login', { usuario: usuario?.value, senha: senha.value, codigo: codigo?.value });
        senha.value = '';
        await iniciar();
      } catch (e) {
        erro.textContent = e.status ? e.message : 'Sem conexão com o robô. Tente novamente.';
        erro.hidden = false;
        senha.focus();
        senha.select();
      } finally {
        entrar.disabled = false;
        entrar.textContent = 'Entrar';
      }
    } }, usuario ? el('label', {}, 'Usuário', usuario) : null, el('label', {}, 'Senha do painel', senha), codigo ? el('label', {}, 'Código do autenticador', codigo) : null, entrar, erro))));
  if (msg) senha.focus();
}

// ---------- Hoje ----------
function grupoPendencia(p) {
  const tipos = p.acoes.map((a) => a.corpo?.acao || a.aba);
  if (p.icone === '🔴' || tipos.includes('robo')) return 'Prioridade';
  if (p.icone === '🧾' || p.icone === '💳' || tipos.some((t) => ['pagar', 'copiarMes', 'dinheiro', 'contaNossa'].includes(t))) return 'Dinheiro';
  if (tipos.includes('melhorias')) return 'Pedidos';
  if (p.icone === '🏷️' || tipos.some((t) => ['estoque', 'casa', 'procurarNome', 'procurarTudo'].includes(t))) return 'Casa';
  return 'Outros avisos';
}

// Indicadores nunca confundem falta de dados com valor zero.
const numeroDisponivel = (v) => typeof v === 'number' && Number.isFinite(v);
const totalConhecido = (itens) => Array.isArray(itens) && itens.every((i) => numeroDisponivel(i.valor)) ? itens.reduce((s, i) => s + i.valor, 0) : null;
function resumoArea(destino, titulo, valor, detalhe, acento = '') {
  return atalho(destino, [el('span', { class: 'suave' }, titulo),
    el('strong', { class: 'indicador-valor ' + acento }, valor), el('span', { class: 'suave' }, detalhe),
    el('span', { class: 'indicador-seta', 'aria-hidden': 'true' }, '›')], 'resumo-area');
}
function indicadoresHoje(d) {
  const c = d.dia?.contas, estoque = d.dia?.estoque;
  const emAberto = c?.aPagar;
  const aberto = c?.totais?.contasProximos30?.valor ?? null, saldo = d.dia?.livre?.conta; // total pronto do backend (próximos 30 dias)
  const livre = numeroDisponivel(saldo) ? saldo : null; // saldo negativo aparece com sinal; não vira zero
  const repor = d.dia?.contagens?.emFalta ? d.dia.contagens.emFalta.total : null; // UX56: número pronto do backend
  const ag = Array.isArray(d.compromissos) ? d.compromissos.length : null;
  return el('div', { class: 'resumo-areas', 'aria-label': 'Visão das áreas' },
    resumoArea('dinheiro/banco', 'Disponível agora', numeroDisponivel(livre) ? reais(livre) : 'Não disponível',
      'Saldo em conta corrente · sem reservas, cartão ou previsões'),
    resumoArea('dinheiro/contas', 'Contas em aberto · ' + (c?.totais?.contasProximos30?.rotulo || 'próximos 30 dias'), aberto === null ? 'Sem dado' : reais(aberto), Array.isArray(c?.aPagar) ? quantidade(emAberto.length, 'conta', 'contas') + (c.atrasadas?.length ? ' · ' + c.atrasadas.length + ' antigas sem marcação' : '') : 'Sem leitura das contas'),
    resumoArea('casa/lista', 'Lista de reposição', repor === null ? 'Não disponível' : quantidade(repor, 'item', 'itens'), 'Produtos acabando ou em falta'),
    resumoArea('hoje/agenda', 'Agenda', ag === null ? 'Não disponível' : quantidade(ag, 'registro', 'registros'), 'Próximos 8 dias'));
}
function abaHoje(d, parte, id) {
  if (parte === 'agenda') return abaAgenda(id);
  if (parte === 'conversas') return abaConversas(d, id);
  if (parte === 'tarefas') return abaTarefas(d, id);
  if (parte === 'documentos') return abaDocumentos(d, id);
  if (parte === 'bem-estar') return [cabecalho('Hoje', 'Água e refeições'), painelBemEstar(d)];
  const n = d.hoje.length;
  const agora = new Date();
  const data = maiuscula(agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
  const destino = (a) => {
    if (a.aba === 'dinheiro') return a.rotulo === 'Responder' ? 'dinheiro/gastos' : 'dinheiro/contas';
    if (a.aba === 'robo') return 'robo/conexao';
    if (a.aba === 'casa') return 'casa/precos';
    if (a.aba === 'melhorias') return 'arvore';
    return a.aba;
  };
  const acaoDe = (a, i) => {
    const classe = i ? 'bt' : 'bt on';
    if (a.link) return linkExterno(a.link, a.rotulo, classe) || atalho('casa/precos', 'Ver preços');
    if (a.aba) return atalho(a.destino || destino(a), a.rotulo, classe);
    return botao(a.rotulo, a.corpo, { classe: i ? '' : 'on', depois: a.depois === 'casa' ? 'casa/precos' : a.depois });
  };
  const grupos = new Map(['Prioridade', 'Dinheiro', 'Casa', 'Pedidos', 'Outros avisos'].map((titulo) => [titulo, []]));
  for (const p of d.hoje) grupos.get(grupoPendencia(p)).push(p);
  const pendencias = secao('pendencias', 'Precisa de você', n ? [...grupos].filter(([, itens]) => itens.length).map(([titulo, itens]) =>
    el('div', { class: 'grupo-hoje' }, // A4: o número do grupo é o de avisos listados embaixo; a quantidade de cada um fica no próprio título
    el('h3', {}, titulo, el('span', { class: 'suave' }, itens.length)),
      lista(itens.map((p) => el('article', { class: 'item pend' }, el('span', { class: 'ic', 'aria-hidden': 'true' }, p.icone),
        el('div', { class: 'corpo' }, el('h4', { class: 'nome' }, acentuar(p.titulo)), p.texto ? el('p', { class: 'suave' }, acentuar(p.texto)) : null,
          p.acoes.length ? el('div', { class: 'botoes' }, p.acoes.map(acaoDe)) : null)))))) : el('p', { class: 'estado-vazio' }, 'Nenhuma pendência agora.'));
  const atalhos = [
    ['dinheiro/contas', 'R$', 'Contas do mês'],
    ['casa/estoque', '⌂', 'Estoque da casa'], ['hoje/bem-estar', '♡', 'Água e refeições'],
    ['casa/precos', '↘', 'Ver preços'],
    ['hoje/tarefas', '≡', 'Acompanhar tarefas'],
    ['hoje/conversas', '☎', 'Atendimentos'],
    ['hoje/documentos', '▤', 'Documentos'],
  ];
  const inicioDia = new Date(agora), limite = new Date(agora);
  inicioDia.setHours(0, 0, 0, 0);
  limite.setHours(0, 0, 0, 0);
  limite.setDate(limite.getDate() + 8);
  const prox = [...(d.compromissos || []).map((c) => ({ q: new Date(c.quando), t: c.texto, l: c.local, id: c.id, h: true, temHora: c.temHora !== false })),
    ...((d.dia && d.dia.contas && d.dia.contas.aPagar) || []).map((c) => ({ q: new Date(c.data + 'T12:00:00'), t: c.nome, valor: c.valor }))]
    .filter((x) => x.q >= (x.h ? agora.getTime() - 3600000 : inicioDia.getTime()) && x.q < limite).sort((a, b) => a.q - b.q);
  const dias = new Map();
  for (const x of prox) {
    const dia = x.q.toDateString();
    if (!dias.has(dia)) dias.set(dia, []);
    dias.get(dia).push(x);
  }
  const agenda = prox.length ? el('div', { class: 'lista hoje-agenda' }, [...dias.values()].map((itens) => {
    const q = itens[0].q;
    const dia = q.toDateString() === agora.toDateString() ? 'Hoje' : maiuscula(q.toLocaleDateString('pt-BR', { weekday: 'long' }));
    return el('div', { class: 'item' }, el('h3', {}, dia, el('time', { class: 'suave', datetime: q.toISOString() },
      q.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }))),
    el('ul', {}, itens.map((x) => el('li', {}, x.h ? atalho('hoje/agenda' + (x.id ? '/' + x.id : ''), [el('span', { class: 'nome' }, x.t), el('span', { class: 'suave' },
      [x.temHora ? x.q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Sem horário', x.l].filter(Boolean).join(' · '))], 'agenda-conta')
      : atalho('dinheiro/contas', [el('span', { class: 'nome' }, x.t), el('span', { class: 'suave' }, 'Vencimento · ' + reais(x.valor))], 'agenda-conta')))));
  })) : el('p', { class: 'estado-vazio' }, 'Nenhum compromisso ou conta a vencer no período.');
  const resumo = el('div', { class: 'resumo-hoje' }, el('div', {}, el('p', { class: 'chamada' }, n ? quantidade(n, 'pendência', 'pendências') : d.dia ? 'Nenhuma pendência registrada' : 'Dados indisponíveis'),
    el('div', { class: 'resumo-hoje-acoes' }, n ? atalho('hoje/pendencias', 'Para resolver ↓', 'atalho-resumo-hoje') : null,
      atalho('hoje/agenda', 'Ver agenda ↓', 'atalho-resumo-hoje'))), el('span', { class: 'resumo-icone' + (d.dia ? '' : ' indisponivel'), 'aria-hidden': 'true' }, n ? '☼' : d.dia ? '✓' : '!'));
  return [cabecalho('Hoje', data), resumo, indicadoresHoje(d),
    secao('atalhos', 'Acesso rápido', el('div', { class: 'lista atalhos hoje-atalhos' }, atalhos.map(([href, marca, titulo]) =>
      atalho(href, [icone(marca), el('span', {}, titulo), el('span', { class: 'seta', 'aria-hidden': 'true' }, '›')], 'atalho')))),
    el('div', { class: 'grade-hoje' }, pendencias, secao('agenda', 'Agenda dos próximos dias', agenda, atalho('hoje/agenda', 'Abrir agenda')))];
}

// ---------- Dinheiro ----------
/** Regra do dono: entrada e positivo em verde com +, saída e negativo em vermelho com −. Sempre com o sinal, nunca só a cor. */
const mov = (v, cl = 'valor') => el('span', { class: cl + (v > 0.004 ? ' entra' : v < -0.004 ? ' sai' : '') }, (v > 0.004 ? '+ ' : v < -0.004 ? '− ' : '') + reais(Math.abs(v)));
function formConta() {
  const n = campo('conta-nome', 'input', { name: 'nome', placeholder: 'Ex.: Luz' }), v = campo('conta-valor', 'input', { name: 'valor', inputmode: 'decimal', placeholder: '150,00' });
  const dia = campo('conta-dia', 'input', { name: 'dia', inputmode: 'numeric', placeholder: '10' }), rep = campo('conta-repete', 'input', { type: 'checkbox', name: 'rep' });
  const pegar = (tipo) => () => ({ acao: 'novaConta', tipo, nome: n.value, valor: v.value, dia: dia.value.trim(), repete: rep.checked });
  const limpar = () => limparCampos(n, v, dia);
  return el('div', { class: 'cartao' }, el('label', {}, 'Nome', n), el('div', { class: 'campos' }, el('label', {}, 'Valor (R$)', v), el('label', {}, 'Dia do vencimento', dia)),
    el('label', { class: 'marca' }, rep, 'Repetir todo mês'),
    el('p', { class: 'suave' }, 'Para parcelar, crie a despesa e configure a parcela atual e o total na tela da conta.'),
    el('div', { class: 'botoes' }, botao('Despesa (conta a pagar)', pegar('despesa'), { classe: 'on', aoDar: limpar }), botao('Receita (dinheiro que entra)', pegar('entrada'), { aoDar: limpar })));
}
/** Cada cartão com o que já tem na próxima fatura; as parceladas (e a casa) ficam à parte. */
function blocoCartoes(k) {
  const dm = diaMes, mesAno = (m) => m.slice(5) + '/' + m.slice(0, 4);
  const suave = (t, cl) => el('div', { class: cl || 'suave' }, t);
  const dinheiro = (valor) => (Number(valor) < 0 ? el('span', { class: 'valor entra' }, 'crédito de ' + reais(-Number(valor))) : mov(-(Number(valor) || 0)));
  const linha = (nome, valor, ...sub) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, nome), dinheiro(valor)), ...sub);
  const compras = (c) => {
    if (!c.compras || !(c.compras.length || c.ajuste)) return null;
    const conf = c.conferencia || {}, pagAnt = Number(conf.pagamentoAntecipado) || 0, naoDet = conf.comprasNaoDetalhadas == null ? null : Number(conf.comprasNaoDetalhadas);
    const faltam = Number.isFinite(naoDet) ? naoDet : Number(c.ajuste) || 0;
    const ln = (nome, valor, sub) => el('div', { class: 'linha gasto' }, el('span', {}, nome, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null),
      Number(valor) < 0 ? el('span', { class: 'valor entra' }, '+ ' + reais(-Number(valor))) : mov(-(Number(valor) || 0)));
    const ajuste = pagAnt > 0 && faltam > 0
      ? [ln('Pagamento antecipado já abatido no total', -pagAnt, 'visto no extrato do banco'), ln('Compras que o provedor não detalhou', faltam)]
      : [c.ajuste ? ln('Valor não conciliado (sem causa comprovada)', c.ajuste) : null];
    return dobra('cartao-' + c.nome, c.compras.length ? 'Ver ' + (c.compras.length === 1 ? 'a compra' : 'as ' + c.compras.length + ' compras') : 'Ver de onde vem',
      ...c.compras.map((x) => ln(x.nome, x.valor, dm(x.data) + (x.cat ? ' · ' + x.cat : '') + (x.valor < 0 ? ' · crédito' : ''))),
      ...ajuste, ln('Total', c.aVista));
  };
  // A leitura das faturas envelhece separada do extrato: mostra a hora válida, a tentativa e o motivo quando falhou.
  const leitura = (k.leituras && k.leituras.faturas) || null, em = (leitura && leitura.validaEm) || k.em || null;
  const idade = leitura && leitura.idadeMs != null ? idadeDeMs(Number(leitura.idadeMs)) : idadeDaLeitura(em);
  const quando = em ? 'Faturas lidas ' + quandoLeitura(em) + ' (' + idade + ').' : 'Ainda sem leitura das faturas do banco.';
  const o = [el('h2', {}, 'Cartões'), el('p', { class: 'suave' }, 'O que já está na próxima fatura, sem as parceladas. ' + quando)];
  if (leitura && leitura.motivo) o.push(el('p', { class: 'aviso' }, 'A última leitura das faturas falhou' + (leitura.tentativaEm ? ' ' + quandoLeitura(leitura.tentativaEm) : '') + ': ' + leitura.motivo + '. Os números abaixo são da última leitura que deu certo.'));
  const total = Number.isFinite(Number(k.total)) ? Number(k.total) : (Number(k.totalAVista) || 0) + (Number(k.totalFechadas) || 0);
  const ciclos = k.ciclos || {};
  const aberta = Number(ciclos.aberta && ciclos.aberta.valor) || Number(k.totalAVista) || 0;
  const fechada = Number(ciclos.fechada && ciclos.fechada.valor) || Number(k.totalFechadas) || 0;
  const parcelasMes = Number(ciclos.parcelas && ciclos.parcelas.valor) || Number(k.totalParcelas) || 0;
  o.push(el('div', { class: 'cartao cartoes-totais' }, el('div', { class: 'suave' }, 'Cartões até agora (fatura aberta mais a fechada em aberto)'), mov(-total, 'g livre'),
    el('div', { class: 'linha suave cartoes-ciclos' }, el('span', {}, 'Fatura aberta ' + reais(aberta)), el('span', {}, 'Fechada em aberto ' + reais(fechada)),
      el('span', {}, 'Parcelas deste ciclo ' + reais(parcelasMes)))));
  const cartoes = (k.lista || []).map((c) => {
    const valor = Number(c.aVista) || 0, datas = [c.fecha ? 'fecha ' + dm(c.fecha) : '', c.vence ? 'vence ' + dm(c.vence) : ''].filter(Boolean).join(' · ');
    const f = c.fechada;
    const fech = f ? suave(f.falta
      ? 'Fatura fechada: falta ' + reais(f.falta) + (Math.abs(Number(f.total) - Number(f.falta)) >= 0.005 ? ' de ' + reais(f.total) : '') + (f.pago ? ', pago ' + reais(f.pago) : '') + (f.fecha ? ', fechou ' + dm(f.fecha) : '') + (f.vence ? ', vence ' + dm(f.vence) : '')
      : 'Fatura de ' + (f.vence ? dm(f.vence) : '?') + ' já paga (' + reais(f.total) + ')', f.falta ? 'aviso' : 'suave') : null;
    const conf = c.conferencia;
    const sem = conf ? Number(conf.diferenca) || 0 : 0;
    const pagAnt = conf ? Number(conf.pagamentoAntecipado) || 0 : 0;
    const naoDet = conf && conf.comprasNaoDetalhadas != null ? Number(conf.comprasNaoDetalhadas) : null;
    const comAntecipado = pagAnt > 0 && Number.isFinite(naoDet) && naoDet > 0;
    // FIN11: só é "informado pelo banco" quando o provedor mandou o total; derivado do saldo é cálculo da Ponte (estimado)
    const totalDoBanco = conf && conf.origem === 'explicito' ? 'o total informado pelo banco' : 'o total calculado pela Ponte a partir do saldo do cartão (estimado, o banco não informou)';
    const dif = conf && conf.bate === false ? el('p', { class: 'aviso' }, sem > 0
      ? (comAntecipado
        ? 'Valor não conciliado: ' + totalDoBanco + ' é ' + reais(conf.faturaAberta) + '. As compras listadas somam ' + reais(conf.somaCompras) + '; o extrato do banco já mostra ' + reais(pagAnt) + ' de pagamento antecipado do cartão, abatido no total; faltam ' + reais(naoDet) + ' em compras que o provedor não detalhou. Confira na fatura, não trate como gasto confirmado.'
        : 'Valor não conciliado: ' + totalDoBanco + ' é ' + reais(conf.faturaAberta) + ' e as compras listadas somam ' + reais(conf.somaCompras) + '. Faltam ' + reais(sem) + ' sem compra detalhada; confira na fatura, não trate como gasto confirmado.')
      : 'Valor não conciliado: as compras listadas somam ' + reais(conf.somaCompras) + ', mas ' + totalDoBanco.replace(/^o total informado pelo banco$/, 'o total informado') + ' é ' + reais(conf.faturaAberta) + '. A diferença de ' + reais(-sem) + ' não tem causa comprovada (não é pagamento nem estorno confirmado).') : null;
    const qtdParcelas = Number(c.ciclos && c.ciclos.parcelas && c.ciclos.parcelas.quantidade) || 0;
    return linha(c.nome, valor, datas ? suave(datas) : null, fech, dif, qtdParcelas ? suave(quantidade(qtdParcelas, 'compra parcelada', 'compras parceladas')) : null, compras(c));
  });
  o.push(cartoes.length ? lista(cartoes) : vazio('Nenhum cartão lido do banco agora.'));
  const itens = (k.parcelas || []).map((p) => linha(p.nome, p.valor, suave('Parcela ' + (p.numero || '?') + ' de ' + (p.total || '?') + ' · ' + (p.cartao || 'Cartão')), suave('Faltam ' + reais(p.resta || 0) + (p.fim ? ', termina em ' + mesAno(p.fim) : ''))));
  o.push(el('h2', {}, 'Compras parceladas'), el('p', { class: 'suave' }, itens.length ? 'Parcelas deste ciclo: ' + reais(parcelasMes) + '. Compra parcelada nova entra aqui sozinha. O financiamento da casa fica em Financiamentos.' : 'Nenhuma agora. Compra parcelada nova entra aqui sozinha.'));
  if (itens.length) o.push(lista(itens));
  // Contas anotadas que caem no cartão: a lista de nomes continua, mas o detalhe mostra valor, dia e origem.
  const detalhes = Array.isArray(k.foraDaListaDetalhe) && k.foraDaListaDetalhe.length ? k.foraDaListaDetalhe : (k.foraDaLista || []).map((nome) => ({ nome }));
  if (detalhes.length) {
    const porNome = new Map();
    for (const x of detalhes) {
      if (!x || !x.nome) continue;
      const e = porNome.get(x.nome) || { nome: x.nome, total: 0, datas: [], origem: '' };
      e.total += Number(x.valor) || 0;
      if (x.data) e.datas.push(dm(x.data));
      if (x.origem) e.origem = x.origem;
      porNome.set(x.nome, e);
    }
    if (porNome.size) o.push(dobra('nocartao', 'Contas que já vêm no cartão (' + porNome.size + ')',
      el('p', { class: 'suave' }, 'Estas contas continuam anotadas, mas o valor já está na fatura do cartão: não entram duas vezes.'),
      lista([...porNome.values()].map((x) => el('div', { class: 'item linha' },
        el('div', {}, el('div', { class: 'nome' }, x.nome), el('div', { class: 'suave' }, [x.total ? reais(x.total) : '', x.datas.length ? 'dia ' + x.datas.join(', ') : '', ORIGEM_CONTA[x.origem] || ''].filter(Boolean).join(' · '))),
        botao('Voltar para as contas', { acao: 'noCartao', nome: x.nome, vai: false }, { classe: 'leve', rotuloLongo: 'Voltar ' + x.nome + ' para as contas' }))))));
  }
  return o;
}
// ---------- banco em gráficos ----------
let mesBanco = null;
const COR_BANCO = { nubank: 'b1', infinitepay: 'b2', pagseguro: 'b3' }; // a cor é do banco, não da posição
const corBanco = (nome) => COR_BANCO[nome.toLowerCase().replace(/[^a-z]/g, '')] || 'b4';
const curto = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(v).toLocaleString('pt-BR'));
/** Colunas por mês. Tocar numa coluna escolhe o mês mostrado embaixo. series(m) = [{ nome, cor, valor }]. */
function colunas({ titulo, nota, meses, series, empilha, topo, todos = false, rotulo = null }) {
  const visivel = (x) => todos || Math.abs(x.valor) >= 0.005;
  const ALT = 132, max = Math.max(1, ...meses.map((m) => (empilha ? series(m).reduce((s, x) => s + Math.max(0, x.valor), 0) : Math.max(...series(m).map((x) => Math.abs(x.valor))))));
  const nomes = new Map(meses.flatMap((m) => series(m).filter(visivel).map((x) => [x.nome, x.cor])));
  return el('figure', { class: 'grafico' }, el('figcaption', {}, el('strong', {}, titulo), nota ? el('span', { class: 'suave' }, nota) : null),
    nomes.size > 1 ? el('div', { class: 'legenda' }, [...nomes].map(([n, cor]) => el('span', {}, el('i', { class: cor }), n))) : null,
    el('div', { class: 'colunas' }, meses.map((m) => {
      const s = series(m), dica = maiuscula(nomeMes(m.mes)) + (rotulo ? rotulo(m) : '') + ': ' + s.filter(visivel).map((x) => x.nome + ' ' + (x.texto || reais(x.valor))).join(', ');
      return el('button', { type: 'button', class: 'coluna', title: dica, 'aria-label': dica, 'aria-pressed': String(m.mes === mesBanco), 'data-foco': titulo + m.mes, onclick: () => { mesBanco = m.mes; telaAtual = ''; desenhar(); } },
        topo ? el('span', { class: 'topo-coluna' }, topo(m)) : null,
        el('span', { class: empilha ? 'pilha' : 'par', style: 'height:' + ALT + 'px' }, (empilha ? [...s].reverse() : s).filter((x) => empilha ? x.valor >= 0.01 : visivel(x)).map((x) => el('i', { class: x.cor + (x.valor < -0.004 ? ' negativo' : ''), style: 'height:' + Math.max(2, Math.round(Math.abs(x.valor) / max * (ALT - 4))) + 'px' }))),
        el('span', { class: 'rotulo' }, nomeMes(m.mes).slice(0, 3)));
    })));
}
/** Por que o banco não virou barra no mês: sem histórico, rendimento não informado, zerado ou negativo. Nunca "R$ 0,00" sem explicar. */
const semBarraTexto = (k) => k.semDados || k.estado === 'sem_dado' ? k.nome + ' sem histórico (nenhum lançamento lido deste banco até este mês)'
  : k.estado === 'parcial' || k.contaEstado === 'parcial' ? k.nome + ' com leitura parcial (saldo da conta não informado)'
  : k.estado === 'negativo' || k.total < -0.004 ? k.nome + ' fechou o mês negativo: ' + reais(k.total) + (k.aproximado ? ' (aproximado)' : '')
  : k.guardadoSemDado && Math.abs(k.total) < 1 ? k.nome + ' ' + reais(k.conta) + ' em conta; o rendimento o banco não informa'
  : Math.abs(k.total) < 0.01 ? k.nome + ' fechou o mês com R$ 0,00 em conta' + (k.movimentos ? ' (' + quantidade(k.movimentos, 'lançamento', 'lançamentos') + ' no mês)' : '')
  : k.nome + ' ' + reais(k.total);
/** Texto do saldo do mês (FIN06): conta e reservas separadas; mês sem histórico nunca vira R$ 0,00; o corrente é "até agora". */
const saldoDoMesTexto = (s) => {
  const v = (x) => (s.semHistorico || x === null || x === undefined ? 'sem histórico' : reais(x));
  return { emConta: s.semHistorico || s.emConta == null ? 'sem histórico' : reais(s.emConta) + (s.emContaParcial ? ' (parcial: só os bancos com histórico)' : ''), reservas: v(s.reservas), rotulo: s.atual ? ' (até agora)' : '' };
};
function blocoBanco(b) {
  const o = [el('h2', {}, 'No banco, mês a mês')];
  if (b.carregando) return [...o, vazio('Lendo o banco…')];
  if (b.erro) return [...o, el('p', { class: 'erro' }, 'Não consegui ler o banco agora.')];
  const ms = Array.isArray(b.meses) ? b.meses : []; if (!ms.length) return [...o,vazio('Nenhum período bancário disponível na última leitura.')];
  if (b.parcial?.length) o.push(el('p', { class: 'aviso' }, 'Histórico parcial. ' + b.parcial.map((p) => contaOuCartao(p.banco).replace(/^Débito /, '') + ' só tem lançamentos a partir de ' + p.desde.split('-').reverse().join('/')).join('; ') + '. Antes disso, os meses não incluem essa conta.'));
  if (!ms.some((m) => m.mes === mesBanco)) mesBanco = ms[ms.length - 1].mes;
  const x = ms.find((m) => m.mes === mesBanco), atual = x === ms[ms.length - 1], s = x.saldo;
  const ln = (r, v, cl) => el('div', { class: 'linha ' + (cl || '') }, el('span', {}, r), mov(v));
  const graf = [];
  if (ms.every((m) => m.saldo)) {
    graf.push(colunas({ titulo: 'Saldo em conta no fim do mês', nota: 'Só a conta corrente, por banco; as reservas ficam separadas no detalhe. O mês corrente é "até agora"', meses: ms, empilha: true, todos: true, topo: (m) => m.saldo.semHistorico || m.saldo.emConta == null ? 'sem histórico' : curto(m.saldo.emConta), series: (m) => m.saldo.bancos.map((k) => ({ nome: k.nome + (k.emConta == null && !k.semDados ? ' (sem leitura)' : ''), cor: corBanco(k.nome), valor: k.emConta == null ? 0 : k.emConta, texto: k.semDados ? 'sem histórico' : null })), rotulo: (m) => saldoDoMesTexto(m.saldo).rotulo }));
    // banco sem barra no mês (zero, negativo ou pequeno demais para a escala) é dito por escrito: o gráfico não fica parcial em silêncio
    const escala = Math.max(1, ...ms.map((m) => m.saldo.bancos.reduce((s, k) => s + Math.max(0, k.total), 0)));
    const semBarra = ms.map((m) => [m, m.saldo.bancos.filter((k) => k.total < 1 || k.total / escala * 128 < 3)]).filter(([, l]) => l.length);
    if (semBarra.length) graf.push(el('p', { class: 'aviso' }, 'Nem todo banco aparece como barra (sem histórico, saldo zero, negativo ou pequeno demais para a escala). ' + semBarra.map(([m, l]) => maiuscula(nomeMes(m.mes)) + ': ' + l.map(semBarraTexto).join(', ')).join('; ') + '. O valor de cada banco está no detalhe do mês, abaixo.'));
  }
  graf.push(colunas({ titulo: 'Entrou e saiu', nota: 'Sem contar o que só passou entre as suas contas', meses: ms, series: (m) => [{ nome: 'Entrou', cor: 'entrou', valor: m.entradas }, { nome: 'Saiu', cor: 'saiu', valor: m.saidas }] }));
  o.push(el('div', { class: 'cartao graficos' }, graf, el('p', { class: 'suave dica-mes' }, 'Toque em um mês para ver os números dele.')));
  const nomeM = maiuscula(nomeMes(x.mes)), det = [el('h3', {}, nomeM + (atual ? ' (até agora)' : ''))];
  if (s) det.push(el('div', { class: 'suave' }, (atual ? 'Em conta hoje' : 'Em conta no fim do mês' + (s.aproximado ? ' (aproximado)' : ''))), s.semHistorico || s.emConta == null ? el('div', { class: 'linha' }, el('span', {}, saldoDoMesTexto(s).emConta)) : mov(s.emConta, 'g livre'), el('div', { class: 'suave' }, 'Reservas (separadas, não são saldo livre)'), s.semHistorico || s.reservas == null ? el('div', { class: 'linha' }, el('span', {}, saldoDoMesTexto(s).reservas)) : mov(s.reservas),
    ...s.bancos.filter((k) => k.total >= 0.01 || k.total < 0 || k.semDados || k.estado === 'parcial' || k.guardadoSemDado || k.movimentos).map((k) => el('div', { class: 'linha-banco', 'aria-label': k.nome + ': ' + (semBarraTexto(k)) }, el('div', { class: 'linha' }, el('span', {}, el('i', { class: 'ponto-banco ' + corBanco(k.nome) }), k.nome), k.semDados || k.estado === 'sem_dado' ? el('span', { class: 'suave' }, 'sem histórico') : k.emConta == null ? el('span', { class: 'suave' }, 'leitura parcial') : mov(k.emConta)),
      k.semDados || k.estado === 'sem_dado' ? el('div', { class: 'suave' }, 'Nenhum lançamento deste banco lido até este mês: o saldo não é conhecido.')
        : k.estado === 'parcial' || k.contaEstado === 'parcial' ? el('div', { class: 'aviso' }, 'Leitura parcial: o saldo desta conta não veio na leitura; não é zero.')
        : k.guardado >= 0.01 ? el('div', { class: 'suave' }, reais(k.conta) + ' em conta e ' + reais(k.guardado) + ' guardado' + (k.guardadoSemDado ? ' (refeito pelo extrato: o banco não informa o rendimento)' : ''))
        : k.guardadoSemDado ? el('div', { class: 'suave' }, reais(k.conta) + ' em conta; o rendimento o banco não informa.')
        : Math.abs(k.total) < 0.01 ? el('div', { class: 'suave' }, 'Fechou o mês com R$ 0,00 em conta' + (k.movimentos ? ', com ' + quantidade(k.movimentos, 'lançamento', 'lançamentos') + ' no mês' : '') + '.') : null)),
    el('p', { class: 'suave' }, 'Bancos que entram nesta conta: ' + s.bancos.map((k) => k.nome).join(', ') + '.'),
    x.ponte ? dobra('banco-ponte-' + x.mes, 'Como o saldo mudou (ponte do mês)',
      el('div', { class: 'linha' }, el('span', {}, 'Saldo inicial'), el('span', {}, x.ponte.saldoInicial == null ? 'desconhecido' : reais(x.ponte.saldoInicial))),
      el('div', { class: 'linha' }, el('span', {}, 'Entradas de caixa'), el('span', {}, x.ponte.entradas == null ? 'desconhecido' : reais(x.ponte.entradas))),
      el('div', { class: 'linha' }, el('span', {}, 'Saídas de caixa'), el('span', {}, x.ponte.saidas == null ? 'desconhecido' : reais(x.ponte.saidas))),
      el('div', { class: 'linha' }, el('span', {}, 'Aplicações/resgates (líquido)'), el('span', {}, x.ponte.aplicacoes == null ? 'desconhecido' : reais(x.ponte.aplicacoes))),
      el('div', { class: 'linha' }, el('span', {}, 'Saldo final'), el('span', {}, x.ponte.saldoFinal == null ? 'desconhecido' : reais(x.ponte.saldoFinal))),
      el('p', { class: 'suave' }, x.ponte.diferencaDesconhecida ? 'Diferença desconhecida: falta dado de saldo inicial/final.' : 'Diferença entre a ponte e a variação do saldo: ' + reais(x.ponte.diferenca || 0) + '.'),
      el('div', { class: 'botoes' }, atalho('dinheiro/extrato', 'Ver extrato do mês'))) : null);
  det.push(ln('Entrou', x.entradas, 'gasto'), ln('Saiu', -x.saidas, 'gasto'));
  if (Math.abs(x.guardou) >= 1) det.push(el('div', { class: 'linha gasto' }, el('span', {}, x.guardou > 0 ? 'Guardou (continua seu)' : 'Tirou do guardado'), el('span', { class: 'valor' }, reais(Math.abs(x.guardou)))));
  const barras = (t, l, chave, sinal) => {
    if (!l.length) return null; const max = Math.max(1, ...l.map((g) => g.valor));
    return el('div', { class: 'barras-mes' }, el('h3', {}, t), l.map((g) => el('div', { class: 'faixa' }, g.itens.length > 1
      ? el('details', { open: abertos.has(chave + g.nome), 'data-dobra': chave + g.nome }, el('summary', { 'data-foco': 'dobra-' + chave + g.nome }, el('span', { class: 'linha' }, el('span', {}, acentuar(g.nome)), mov(sinal * g.valor))),
        g.itens.map((y) => el('div', { class: 'linha suave' }, el('span', {}, acentuar(y.nome)), mov(sinal * y.valor))))
      : ln(acentuar(g.nome), sinal * g.valor), el('div', { class: 'barra ' + (sinal < 0 ? 'saida' : 'entrada'), 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(1, g.valor / max * 100).toFixed(1) + '%' })))));
  };
  det.push(barras('Para onde foi', x.paraOnde, 'saiu' + x.mes, -1), barras('De onde veio', x.deOnde, 'veio' + x.mes, 1));
  if (x.voltou) det.push(el('p', { class: 'suave' }, 'Trouxe de outras contas suas (não é ganho): ' + reais(x.voltou) + '.'));
  if (x.entreContas) det.push(el('p', { class: 'suave' }, 'Passou entre as suas contas e não contei: ' + reais(x.entreContas) + '.'));
  o.push(el('div', { class: 'cartao detalhe-mes', 'aria-live': 'polite' }, det));
  if (b.assinaturas.length) o.push(dobra('assin', 'Assinaturas (' + b.assinaturas.length + ')', lista(b.assinaturas.map((a) => el('div', { class: 'item linha' }, el('span', {}, acentuar(a.nome)), mov(-a.valor))))));
  return o;
}
/** O mês que vem: quanto entra, quanto sai e com quanto ele deve ficar. As faturas mudam a cada leitura do banco. */
function rotuloRecorrencia(r) {
  return ({integrada:'Vem da fatura, sozinha',mensal:'Recorrente mensal',parcelada:'Parcelada',inferida:'Recorrência inferida pelo histórico',avulsa:'Avulsa',encerrada:'Recorrência encerrada'})[r?.modo] || 'Recorrência não identificada';
}
function linkConta(l, valor, sub) {
  const r=l.recorrencia;
  return atalho('dinheiro/contas/'+l.n, [
    el('div',{class:'conta-link-texto'},el('div',{class:'nome'},acentuar(l.nome)),
      el('div',{class:'suave'},sub),
      el('small',{class:'suave'},rotuloRecorrencia(r)+(r?.modo==='parcelada' ? ' · '+r.parcelaNumero+'/'+r.parcelaTotal : ''))),
    el('div',{class:'conta-link-valor'},mov(valor),el('span',{'aria-hidden':'true'},'›'))
  ],'item linha conta-link');
}
function telaProjecao(p) {
  if (!p) return vazio('Ainda não li o saldo do banco. Tente em alguns minutos.');
  const m = nomeMes(p.mes), este = nomeMes(p.mesAtual), t = p.totais, q = p.cartoesEm ? new Date(p.cartoesEm) : null;
  const ln = (r, v, sub) => el('div', { class: 'linha gasto' }, el('span', {}, r, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null), mov(v));
  const item = (nome, valor, sub) => el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, nome), sub ? el('div', { class: 'suave' }, sub) : null), mov(valor));
  const ORIGEM = { anterior: 'valor do mês passado até a conta chegar', chegou: 'a conta já chegou' };
  const total = (r, v) => el('div', { class: 'item linha sobra' }, el('strong', {}, r), mov(v, 'g'));
  return [
    el('div', { class: 'cartao' }, el('div', { class: 'suave' }, 'Saldo possível no fim de ' + m), mov(p.saldo, 'g livre'),
      ln('Disponível hoje em conta corrente', p.disponivel, p.reservas ? 'reservas de ' + reais(p.reservas) + ' ficam separadas' : 'sem reservas incluídas'), t.entraMes ? ln('Ainda entra em ' + este, t.entraMes) : null,
      t.faltaMes ? ln('Ainda falta pagar em ' + este, -t.faltaMes, p.faltaMes.map((x) => x.nome).join(', ')) : null,
      ln('Entra em ' + m, t.entra), ln('Contas de ' + m, -t.contas), ln('Faturas dos cartões', -t.cartoes, 'até agora'),
      el('div', { class: 'linha sobra' }, el('span', {}, p.doMes < 0 ? 'Só em ' + m + ', falta' : 'Só em ' + m + ', sobra'), mov(p.doMes, 'g'))),
    p.noRitmo ? el('div', { class: 'cartao' }, el('div', { class: 'suave' }, 'Se continuar usando o cartão no ritmo de agora'), mov(p.noRitmo.saldo, 'g livre'),
      el('p', { class: 'suave' }, 'As faturas iriam de ' + reais(t.cartoes) + ' para perto de ' + reais(p.noRitmo.cartoes) + '. É uma estimativa.')) : null,
    el('h3', { class: 'dinheiro-subtitulo' }, 'Entra em ' + m),
    p.entra.length ? lista([...p.entra.map((x) => item(x.nome, x.valor, 'dia ' + diaMes(x.data))), total('Total', t.entra)]) : vazio('Nenhuma entrada prevista.'),
    el('h3', { class: 'dinheiro-subtitulo' }, 'Contas a pagar'),
    p.contas.length ? lista([...p.contas.map((x) => linkConta(x, -x.valor, quandoVence(x) + (ORIGEM[x.origem] ? ' · ' + ORIGEM[x.origem] : ''))), total('Total', -t.contas)]) : vazio('Nenhuma conta prevista.'),
    el('h3', { class: 'dinheiro-subtitulo' }, 'Faturas dos cartões'),
    q ? el('p', { class: 'suave' }, 'Mudam sozinhas quando o banco mostra uma compra. Última leitura ' + (q.toDateString() === new Date().toDateString() ? 'hoje' : 'em ' + q.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })) + ' às ' + q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.') : null,
    p.faturas.length ? lista([...p.faturas.map((x) => item(x.nome, -x.valor, [x.vence ? 'vence ' + diaMes(x.vence) : '', x.fecha ? 'fecha ' + diaMes(x.fecha) : '', x.parcelas ? reais(x.parcelas) + ' de parceladas' : ''].filter(Boolean).join(' · '))), total('Total até agora', -t.cartoes)]) : vazio('Nenhum cartão lido do banco.'),
  ].filter(Boolean);
}

// ---------- Gastos: lista completa, filtros, totais e as pendências do WhatsApp ----------
const GASTOS_POR_PAGINA = 10;
const PAGINAS_GASTOS = [10, 25, 50, 100];
const quandoFoi = (l) => l.pagaEm ? 'vence ' + diaMes(l.vencUsual || l.data) + ' · ' + (l.tipo === 'entrada' ? 'recebida' : 'paga') + ' em ' + diaMes(l.pagaEm) : 'dia ' + diaMes(l.data);
const quandoVence = (x) => 'dia ' + diaMes(x.data) + (x.vencPadrao ? ' (padrão)' : '');
const ORIGEM_CONTA = { anterior: 'valor do mês passado até a conta chegar', chegou: 'a conta já chegou', fixa: 'valor fixo', semBanco: 'marcada à mão, ainda não vi no banco', banco: 'visto no banco', anotada: 'anotada à mão', previsto: 'previsto', recebida: 'marcada como recebida' };
// "reais" virou categoria por engano em gastos falados antigos ("gastei 20 reais no mercado"): aparece como sem categoria, sem mudar o dado
const CATEGORIA_INVALIDA = /^\s*(reais|real|r\$|conto|contos|pila|pilas)\s*$/i;
const rotuloGasto = (c) => (c && !CATEGORIA_INVALIDA.test(String(c)) ? maiuscula(String(c)) : 'Sem categoria');
const porPaginaGastos = () => { const n = Number(rascunhos.get('gastos-por-pagina')); return PAGINAS_GASTOS.includes(n) ? n : GASTOS_POR_PAGINA; };
// Decisão do dono (21/12/2026): Gastos abre no mês corrente; "Todos os meses" é uma escolha explícita (valor MES_TODOS).
const MES_TODOS = '*';
const mesCorrenteGastos = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(0, 7);
/** Mês que vai no filtro: o escolhido pelo usuário; sem escolha, o mês corrente; "Todos os meses", sem filtro (''). */
const mesDosGastos = () => { const s = rascunhos.get('gastos-mes'); return s == null ? mesCorrenteGastos() : s === MES_TODOS ? '' : String(s).trim(); };
/** Filtros da lista de gastos: os mesmos parâmetros que o /api/dados entende. */
function consultaGastos() {
  const p = new URLSearchParams(), v = (k) => String(rascunhos.get('gastos-' + k) ?? '').trim();
  const mesFiltro = mesDosGastos();
  if (mesFiltro) p.set('gastosMes', mesFiltro);
  for (const [chave, param] of [['cat', 'gastosCat'], ['tipo', 'gastosTipo'], ['texto', 'gastosTexto'], ['de','gastosDe'], ['ate','gastosAte'], ['cartao','gastosCartao']]) if (v(chave)) p.set(param, v(chave));
  const pagina = Math.trunc(Number(v('pagina')));
  if (Number.isFinite(pagina) && pagina > 1) p.set('gastosPagina', String(pagina));
  p.set('gastosPorPagina', String(porPaginaGastos()));
  return p.toString();
}
/** Campo select que guarda o valor em rascunhos e volta com a opção certa depois de redesenhar. */
function campoGastos(chave, atributos, opcoes, padrao) {
  const c = campo(chave, 'select', atributos), salvo = rascunhos.get(chave);
  for (const [v, nome] of opcoes) c.append(el('option', { value: v }, nome));
  c.value = salvo != null && opcoes.some(([v]) => v === salvo) ? salvo : padrao != null && opcoes.some(([v]) => v === padrao) ? padrao : opcoes[0][0];
  if (salvo != null && c.value !== salvo) rascunhos.delete(chave);
  return c;
}
let esperaGastos = null;
function recarregarGastos(demora = 0) {
  clearTimeout(esperaGastos);
  esperaGastos = setTimeout(() => { esperaGastos = null; carregar({ emFundo: true }); }, demora);
}
/** Nome do banco em letra de gente: "PostoBelaAlianca" vira "Posto Bela Alianca". O original fica no detalhe. */
function nomeLimpo(t) {
  const original = String(t || '').trim();
  if (/deepsee/i.test(original)) return 'DeepSeek';
  const parte = (x) => {
    let s = x.replace(/^\s*(pg|pdv|pag)\s*\*/i, '').replace(/^(\d[\d .\/-]{5,})\s+/, '').replace(/([a-zà-ú])([A-ZÀ-Ú])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    if (s && (s === s.toUpperCase() || s !== x.trim())) {
      s = s.toLowerCase().replace(/(^|[\s(-])(\S)/g, (y, a, b) => a + b.toUpperCase()).replace(/ (De|Da|Do|Das|Dos|E) /g, (y) => y.toLowerCase()).replace(/\bS\.a\b\.?/g, 'S.A.');
    }
    return s;
  };
  // o banco às vezes corta o nome ("NcsAgenciaE"): mostra o texto inteiro que veio, sem reticências inventadas; nomeCortado() avisa à parte
  return acentuar(original.split('|').map(parte).filter(Boolean).join(' · ') || original);
}
/** O banco mandou o nome cortado? ("NcsAgenciaE": letra maiúscula solta no fim) */
function nomeCortado(t) {
  return /[a-zà-ú][A-ZÀ-Ú]$/.test(String(t || '').trim());
}
/** "Visa Gold Credit" é o cartão "Pagseguro Visa Gold"; a conta do banco é débito, não cartão. */
function contaOuCartao(nome) {
  const cru = String(nome || '').trim(); if (!cru) return '';
  const limpa = (x) => String(x).toLowerCase().replace(/\b(credit|cr[eé]dito)\b/g, '').replace(/\s+/g, ' ').trim();
  const cartoes = (D?.dia?.contas?.cartoes?.lista || []).map((c) => c.nome);
  const doCartao = /credit|cr[eé]dito|visa|master|platinum|gold|black|elo\b/i.test(cru);
  if (doCartao) return 'Cartão ' + (cartoes.find((c) => limpa(c) === limpa(cru)) || cartoes.find((c) => limpa(c).includes(limpa(cru))) || cru.replace(/\s*\b(credit|cr[eé]dito)\b/i, ''));
  const banco = /nu pagamentos|nubank/i.test(cru) ? 'Nubank' : /pagseguro/i.test(cru) ? 'PagSeguro' : /infinite|cloudwalk/i.test(cru) ? 'InfinitePay' : cru.replace(/\s+(s\.?a\.?|ltda)\b.*$/i, '');
  return 'Débito ' + banco;
}
const semVizinhos = (t) => String(t || '').replace(/,\s*[^,]*\b(depois|antes) de [^,]*/g, '');

function itemGasto(g, comAtalho = true) {
  const valor = numeroDisponivel(g.valor) ? g.valor : null, marcas = [];
  if (g.banco) marcas.push(['Do banco', 'info']);
  if (g.nota) marcas.push(['De nota', 'bom']);
  if (g.manual) marcas.push(['Anotado à mão', 'neutro']);
  if (g.vinculo) marcas.push(['Ligado a uma saída do banco', 'info']);
  const cru = g.desc || g.estab || '';
  const titulo = cru ? (g.banco ? nomeLimpo(cru) : cru) : 'Gasto ' + (g.id ?? '');
  const loja = g.estab && g.estab !== g.desc ? (g.banco ? nomeLimpo(g.estab) : g.estab) : '';
  const cortadoDoBanco = g.banco ? [g.desc, g.estab].find(nomeCortado) : '';
  const extra = semVizinhos(g.detalhe || '').replace(/^[^,]*?\d\d\/\d\d às (\d\d:\d\d)/, 'às $1').replace(/, (débito|cartão de crédito|crédito)[^,]*/g, '');
  const hora = comAtalho ? (/^às (\d\d:\d\d)/.exec(extra) || [])[1] : null;
  const detalheCurto = comAtalho ? extra.replace(/^às \d\d:\d\d(, )?/, '') : semVizinhos(g.detalhe || '');
  const igual = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]/g, '') === String(b || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const sub = [g.dia ? diaMes(g.dia) + (hora ? ' às ' + hora : '') : '', rotuloGasto(g.cat), contaOuCartao(g.cartao), igual(g.empresa, titulo) ? '' : g.empresa, g.ramo].filter(Boolean).join(' · ');
  return el('div', { class: 'item gasto-item' },
    el('div', { class: 'linha' }, el('span', { class: 'nome', title: cru || null }, titulo, loja && loja !== titulo ? el('span', { class: 'suave' }, ' · ' + loja) : null), valor === null ? el('span',{class:'suave'},'Valor indisponível') : mov(-valor)),
    el('div', { class: 'suave' }, sub),
    detalheCurto ? el('div', { class: 'suave gasto-detalhe' }, detalheCurto) : null,
    cortadoDoBanco ? el('div', { class: 'suave nota-cortado' }, 'O banco mandou o nome cortado (', el('code', {}, cortadoDoBanco), '); o nome completo não veio no extrato.') : null,
    !comAtalho && cru && cru !== titulo ? el('div', { class: 'suave' }, 'No extrato do banco: ' + cru) : null,
    marcas.length ? el('div', { class: 'marcas' }, marcas.map(([texto, tom]) => etiqueta(texto, tom))) : null,
    el('div',{class:'botoes'},comAtalho && /^[1-9]\d*$/.test(String(g.id)) ? atalho('dinheiro/gastos/' + g.id,'Ver lançamento') : null,
      g.notaId ? atalho('hoje/documentos/' + g.notaId, 'Abrir nota fiscal') : null));
}
function explicarSaida(p, n) {
  const opcoes = [['', 'Selecione'], ['mercado', 'Mercado'], ['combustivel', 'Combustível'], ['comida', 'Comida fora'],
    ['casa', 'Casa'], ['carro', 'Carro'], ['saude', 'Saúde'], ['lazer', 'Lazer'], ['estudo', 'Estudo e trabalho'],
    ['gatos', 'Gatos'], ['construcao', 'Construção'], ['roupas', 'Roupas'], ['lojas', 'Lojas'], ['outros', 'Outros'], ['ignorar', 'Ignorar']];
  const chave = 'explicar-' + n;
  const categoria = campoGastos(chave, {}, opcoes);
  return el('div', { class: 'botoes' }, el('label', {}, 'Categoria', categoria),
    botao('Salvar classificação', () => {
      if (!categoria.value) { categoria.focus(); avisar('Selecione a categoria da saída.', true); return null; }
      if (categoria.value === 'ignorar' && !confirm('Ignorar a saída ' + (p.desc || n) + '?')) return null;
      return { acao: 'explicar', id: n, cat: categoria.value };
    }, { chave: chave + '-salvar', aoDar: () => limparCampos(categoria) }));
}
function blocoGastos(d) {
  const g = d && d.gastos;
  if (!g || !Array.isArray(g.itens)) return [vazio('A lista completa de gastos ainda não chegou do robô. Atualize a página em instantes.')];
  const fd = g.filtrosDisponiveis || {}, total = Number(g.total) || 0, itens = g.itens;
  const paginas = Math.max(1, Number(g.paginas) || 1), pagina = Math.min(paginas, Math.max(1, Number(g.pagina) || 1));
  const porPagina = Math.max(1, Number(g.porPagina) || GASTOS_POR_PAGINA);
  const busca = campo('gastos-texto', 'input', { type: 'search', placeholder: 'Buscar por descrição, loja ou categoria', 'aria-label': 'Buscar gastos', autocomplete: 'off' });
  const mes = campoGastos('gastos-mes', { 'aria-label': 'Filtrar gastos por mês' }, [[MES_TODOS, 'Todos os meses'], ...[...new Set([mesCorrenteGastos(), ...(fd.meses || [])])].sort().reverse().map((m) => [m, maiuscula(nomeMes(m)) + ' de ' + m.slice(0, 4)])], mesCorrenteGastos());
  const cat = campoGastos('gastos-cat', { 'aria-label': 'Filtrar gastos por categoria' }, [['', 'Qualquer'], ...(fd.categorias || []).map((c) => [c, rotuloGasto(c)])]);
  const tipo = campoGastos('gastos-tipo', { 'aria-label': 'Filtrar gastos por tipo' }, [['', 'Qualquer tipo'], ...((fd.tipos || []).map((t) => [t.chave, t.nome]))]);
  const de=campo('gastos-de','input',{type:'date','aria-label':'Data inicial'}), ate=campo('gastos-ate','input',{type:'date','aria-label':'Data final'});
  const cartao=campoGastos('gastos-cartao',{'aria-label':'Filtrar cartão'},[['','Todos os cartões'],...(fd.cartoes||[]).map(k=>[k,contaOuCartao(k)])]);
  const tamanho = campoGastos('gastos-por-pagina', { 'aria-label': 'Gastos por página' }, PAGINAS_GASTOS.map((n) => [String(n), n + ' por página']));
  for (const c of [mes, cat, tipo, tamanho, de, ate, cartao]) c.addEventListener('input', () => { rascunhos.delete('gastos-pagina'); recarregarGastos(); });
  busca.addEventListener('input', () => { rascunhos.delete('gastos-pagina'); recarregarGastos(350); });
  const emFiltro = !!(busca.value || (mes.value && mes.value !== MES_TODOS) || cat.value || tipo.value || de.value || ate.value || cartao.value);
  const limpar = el('button', { type: 'button', class: 'leve', 'data-foco': 'gastos-limpar', onclick: () => {
    limparCampos(busca, mes, cat, tipo, de, ate, cartao);
    rascunhos.set('gastos-mes', MES_TODOS); mes.value = MES_TODOS; // limpar filtros = ver tudo, escolha explícita
    rascunhos.delete('gastos-pagina');
    recarregarGastos();
    busca.focus();
  } }, 'Limpar filtros');
  const semValor=Number(g.semValor)||0, valorTotal=numeroDisponivel(g.totalValor)?reais(g.totalValor):'Não disponível';
  const contagem = el('span', { class: 'suave', role: 'status' }, total ? quantidade(total, 'gasto', 'gastos') + ' · ' + valorTotal : 'Nenhum gasto');
  const resumo = el('div', { class: 'cartao gastos-resumo' },
    el('div', { class: 'linha' },
      el('div', {}, el('div', { class: 'suave' }, total ? (semValor?'Subtotal conhecido no filtro':'Total no filtro') : 'Sem gastos no filtro'), el('div', { class: 'g livre' }, valorTotal)),
      el('div', { class: 'gastos-contagem' }, el('strong', {}, quantidade(total, 'gasto', 'gastos')), total ? el('span', { class: 'suave' }, 'Página ' + pagina + ' de ' + paginas) : null)),
    semValor ? el('p',{class:'suave'},quantidade(semValor,'registro sem valor','registros sem valor')+'; não entram no total.') : null,
    itens.length ? el('p', { class: 'suave' }, 'Mostrando ' + ((pagina - 1) * porPagina + 1) + '–' + ((pagina - 1) * porPagina + itens.length) + ' de ' + total + '.') : null);
  const filtros = el('div', { class: 'gastos-filtros' },
    el('label', { class: 'gastos-busca' }, 'Buscar', busca),
    el('label', {}, 'Mês', mes), el('label', {}, 'Categoria', cat), el('label', {}, 'Tipo', tipo),
    el('label',{},'De',de),el('label',{},'Até',ate),el('label',{},'Cartão ou conta',cartao),
    el('div', { class: 'gastos-filtros-rodape' }, contagem, emFiltro ? limpar : null));
  const categorias = (g.categorias || []).filter((c) => Math.abs(Number(c.valor)) >= 0.01 || c.semValor);
  const maxCat = Math.max(1, ...categorias.map((c) => Math.abs(Number(c.valor))));
  const totaisCategoria = categorias.length ? dobra('gastos-categorias', 'Totais por categoria (' + categorias.length + ')',
    lista(categorias.map((c) => el('div', { class: 'item' },
      el('div', { class: 'linha' }, el('span', {}, rotuloGasto(c.cat)), mov(-(Number(c.valor) || 0))),
      el('div', { class: 'barra saida', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round(Math.abs(Number(c.valor)) / maxCat * 100)) + '%' })),
      el('div', { class: 'suave' }, quantidade(Number(c.itens) || 0, 'gasto', 'gastos') + (c.semValor ? ' · '+c.semValor+' sem valor' : '')),
      c.cat ? el('button',{type:'button',class:'leve',onclick:()=>{rascunhos.set('gastos-cat',String(c.cat));rascunhos.delete('gastos-pagina');cat.value=String(c.cat);recarregarGastos();}},'Ver gastos desta categoria') : null)))) : null;
  const o = [resumo, filtros, totaisCategoria].filter(Boolean);
  const pend = Array.isArray(g.pendencias) ? g.pendencias : [];
  const pendTotal = Math.max(pend.length, Number(g.pendenciasTotal) || 0);
  if (pend.length) {
    const pendItens = [];
    pendItens.push(el('p', { class: 'suave' }, 'Classifique a saída ou ignore um lançamento que você já explicou. Para vincular a um gasto existente, use o comando de vínculo no WhatsApp.'));
    pendItens.push(lista(pend.slice(0, 50).map((p) => {
      const n = p.n ?? 'N';
      return el('div', { class: 'item' },
        el('div', { class: 'linha' }, el('span', { class: 'nome' }, p.desc ? nomeLimpo(p.desc) : 'Saída do banco'), mov(-(Number(p.valor) || 0))),
        el('div', { class: 'suave' }, [p.dia ? diaMes(p.dia) : '', p.empresa, p.ramo].filter(Boolean).join(' · ')),
        p.detalhe ? el('div', { class: 'suave' }, p.detalhe) : null,
        explicarSaida(p, n));
    })));
    if (pend.length > 50) pendItens.push(el('p', { class: 'suave' }, '+ ' + (pendTotal - 50) + ' pendências. Resolva algumas para ver o resto.'));
    o.push(dobra('gastos-pendencias', 'Saídas do banco para explicar (' + pendTotal + ')', ...pendItens));
  }
  const vinculos = Array.isArray(g.vinculos) ? g.vinculos : [];
  if (vinculos.length) {
    const vincItens = [el('p', { class: 'suave' }, 'Ligações feitas à mão entre uma saída do banco e um gasto. Para desfazer no WhatsApp: ', el('code', {}, 'desfaz vinculo N'), '.')];
    vincItens.push(lista(vinculos.map((v) => el('div', { class: 'item' },
      el('div', { class: 'linha' }, el('span', { class: 'nome' }, 'Ligação entre saída e gasto' + (v.tipo ? ' · ' + v.tipo : '')), el('span', { class: 'suave' }, v.em ? new Date(v.em).toLocaleDateString('pt-BR') : '')),
      el('div', { class: 'suave' }, [(v.gastos || []).length ? 'gasto ' + v.gastos.join(', ') : 'gasto removido', v.n ? 'saída nº ' + v.n : ''].filter(Boolean).join(' · ')),
      el('p', { class: 'instrucao' }, 'No WhatsApp: ', el('code', {}, 'desfaz vinculo ' + (v.id ?? 'N')), '.')))));
    o.push(dobra('gastos-vinculos', 'Ligações feitas à mão (' + vinculos.length + ')', ...vincItens));
  }
  o.push(itens.length ? lista(itens.map(g=>itemGasto(g))) : el('p', { class: 'estado-vazio' }, emFiltro ? 'Nenhum gasto com esses filtros.' : 'Nenhum gasto registrado ainda.'));
  if (total) {
    const irPara = (n) => { rascunhos.set('gastos-pagina', String(n)); recarregarGastos(); };
    o.push(el('div', { class: 'gastos-paginacao' },
      el('div', { class: 'botoes' },
        el('button', { type: 'button', 'data-foco': 'gastos-anterior', disabled: pagina <= 1, onclick: () => irPara(pagina - 1) }, 'Anterior'),
        el('button', { type: 'button', 'data-foco': 'gastos-proxima', disabled: pagina >= paginas, onclick: () => irPara(pagina + 1) }, 'Próxima')),
      el('label', { class: 'gastos-tamanho' }, 'Por página', tamanho)));
  }
  return o;
}
/** Meses que já passaram: escolher o mês, marcar ou desfazer o pagamento de cada lançamento. */
function conferirMeses(c) {
  const meses = c.anteriores.map((a) => a.mes), aberto = c.atrasadas?.length ? c.atrasadas[c.atrasadas.length - 1].data.slice(0, 7) : meses[0];
  const mes = meses.includes(rascunhos.get('conf-mes')) ? rascunhos.get('conf-mes') : meses.includes(aberto) ? aberto : meses[0];
  const selecionado = c.anteriores.find((a) => a.mes === mes), itens = selecionado.itens, abertas = itens.filter((l) => !l.pago && l.tipo === 'despesa');
  const linhaFatura = (f) => {
    const valor = Math.abs(Number(f && f.valor) || 0), conta = f && f.conta ? ' · ' + f.conta : '';
    const detalhe = [f && f.data ? diaMes(f.data) : '', f && f.descricao ? f.descricao : 'pagamento de fatura', 'confirmada pela API do banco'].filter(Boolean).join(' · ');
    return el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, 'Fatura paga' + conta), el('div', { class: 'suave' }, detalhe)), mov(-valor));
  };
  const totalColorido = (totais, tipo) => {
    if (!totais) return el('span', { class: 'valor suave' }, 'Não disponível');
    const valor = (tipo === 'despesa' ? -1 : 1) * (Number(totais.total) || 0);
    if (totais.parcial) return el('span', { class: 'valor ' + (tipo === 'despesa' ? 'sai' : 'entra') }, 'Parcial: ' + reais(totais.total) + ' (' + quantidade(totais.semValor, 'sem valor', 'sem valor') + ')');
    return mov(valor, 'valor');
  };
  const grupos = [['Contas', 'despesa'], ['Entradas (dinheiro que você recebe)', 'entrada']].map(([nome, tipo]) => {
    const totais = selecionado.totais && selecionado.totais[tipo === 'despesa' ? 'pagas' : 'recebidas'];
    const faturas = (totais && totais.faturasPagas) || { quantidade: 0, total: 0, itens: [] };
    const grupo = itens.filter((l) => l.tipo === tipo);
    if (!grupo.length && !(tipo === 'despesa' && faturas.quantidade > 0)) return null;
    const pagos = totais || (() => {
      const listaPaga = grupo.filter((l) => l.pago), validos = listaPaga.filter((l) => numeroDisponivel(l.valor));
      return { quantidade: listaPaga.length, total: validos.reduce((s, l) => s + (l.valorBanco ?? l.valor), 0), semValor: listaPaga.length - validos.length, parcial: validos.length !== listaPaga.length };
    })();
    const contasQtd = pagos.contas ? pagos.contas.quantidade : pagos.quantidade;
    const qtdTexto = tipo === 'despesa'
      ? quantidade(contasQtd, 'conta paga', 'contas pagas') + (faturas.quantidade ? ' + ' + quantidade(faturas.quantidade, 'fatura paga', 'faturas pagas') : '')
      : quantidade(pagos.quantidade, 'entrada recebida', 'entradas recebidas');
    const tituloTotal = tipo === 'despesa' ? 'Total pago' : 'Total recebido';
    const emAberto = grupo.filter((l) => !l.pago);
    const linhas = grupo.map((l) => {
      const valorEfetivo = l.valorBanco ?? l.valor;
      const detalhe = l.pagaEm
        ? quandoFoi(l) + (l.doBanco ? ' · visto no banco' : '') + (l.doBanco && l.previsto ? ' · esperado ' + reais(l.previsto) : '')
        : (l.vencUsual ? 'vence ' + diaMes(l.vencUsual) + ' (dia usual desta conta)' : 'dia ' + diaMes(l.data)) + ' · ' + (l.pago ? (l.tipo === 'entrada' ? 'recebida' : 'paga') + (l.vencUsual ? ', dia do pagamento não registrado' : '') : 'em aberto');
      const acao = l.doBanco && l.pago
        ? el('span', { class: 'suave' }, 'Conciliada no banco · evidência preservada')
        : botao(l.pago ? 'Desfazer baixa' : l.tipo === 'entrada' ? 'Recebi' : 'Paguei', { acao: l.pago ? 'naoPagar' : 'pagar', id: l.n }, { classe: l.pago ? 'leve' : 'on', rotuloLongo: (l.pago ? 'Desfazer ' : 'Marcar ') + l.nome });
      return el('div', { class: 'conta-com-acoes' }, linkConta(l, (l.tipo === 'entrada' ? 1 : -1) * valorEfetivo, detalhe), acao);
    });
    const linhasFaturas = tipo === 'despesa'
      ? [...(faturas.itens || [])].sort((a, b) => String(a.data).localeCompare(String(b.data))).map(linhaFatura)
      : [];
    const todasLinhas = [...linhas, ...linhasFaturas];
    const totalizador = el('div', { class: 'cartao totais-mes', 'aria-label': tituloTotal },
      el('div', { class: 'linha' }, el('strong', {}, tituloTotal + ' (' + qtdTexto + ')'), totalColorido(pagos, tipo)),
      faturas.total ? el('p', { class: 'suave' }, 'Inclui ' + reais(faturas.total) + ' de ' + quantidade(faturas.quantidade, 'fatura paga', 'faturas pagas') + ' confirmadas pela API do banco.') : null,
      emAberto.length ? el('p', { class: 'suave' }, quantidade(emAberto.length, 'lançamento em aberto', 'lançamentos em aberto') + ' fora deste total.') : null);
    return el('div', {}, el('h3', {}, nome), todasLinhas.length ? lista(todasLinhas) : null, totalizador);
  }).filter(Boolean);
  return el('section', {}, el('h2', {}, 'Conferir meses anteriores'),
    el('div', { class: 'botoes' }, meses.map((m) => el('button', { type: 'button', class: m === mes ? 'on' : 'bt', 'aria-pressed': String(m === mes), 'data-foco': 'conf-' + m, onclick: () => { rascunhos.set('conf-mes', m); desenhar(); } }, maiuscula(nomeMes(m))))),
    el('p', { class: 'suave' }, abertas.length ? quantidade(abertas.length, 'conta sem marcar como paga.', 'contas sem marcar como pagas.') : 'Tudo marcado neste mês.'),
    abertas.length > 1 ? el('div', { class: 'botoes' }, botao('Marcar todas como pagas', { acao: 'quitarMes', mes }, { pergunta: 'Marcar as ' + abertas.length + ' contas de ' + nomeMes(mes) + ' como pagas?' })) : null,
    ...grupos);
}
function abaDinheiro(d) {
  const c = d.dia && d.dia.contas, o = [el('h1', {}, 'Dinheiro'), el('p', { class: 'suave' }, maiuscula(nomeMes(d.resumo.mes)))];
  const linhaFaturaPaga = (f) => {
    const valor = Math.abs(Number(f && f.valor) || 0), conta = f && f.conta ? ' · ' + f.conta : '';
    const detalhe = [f && f.data ? diaMes(f.data) : '', f && f.descricao ? f.descricao : 'pagamento de fatura', 'confirmada pela API do banco'].filter(Boolean).join(' · ');
    return el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, 'Fatura paga' + conta), el('div', { class: 'suave' }, detalhe)), mov(-valor));
  };
  let blocoMes = null;
  if (c) {
    const k = c.cartoes, entra = c.renda && c.renda.length ? c.renda.map((x) => x.nome + ' ' + (x.nota || '')).join(' · ') : '';
    const faixa = (nome, valor, sub) => el('div', { class: 'faixa' }, el('div', { class: 'linha' }, el('span', {}, nome, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null), mov(-valor)),
      el('div', { class: 'barra saida', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.min(100, Math.max(valor > 0 ? 1 : 0, valor / Math.max(1, c.entradas) * 100)).toFixed(1) + '%' })));
    const diferencaEntradas = numeroDisponivel(c.entradasLancadas) && numeroDisponivel(c.entradas) && Math.abs(c.entradasLancadas - c.entradas) >= 0.005;
    blocoMes = (el('div', { class: 'cartao resumo-mes' }, el('div', { class: 'suave' }, 'Entradas previstas/reconhecidas no controle'), mov(c.entradas, 'g livre'), entra ? el('div', { class: 'suave' }, entra) : null,
      diferencaEntradas ? el('p', { class: 'suave' }, 'Lançamentos de entrada nas contas: ' + reais(c.entradasLancadas) + ' (recebidos ' + reais(c.entradasRecebidas || 0) + '). O extrato pode ter outras entradas; não some universos diferentes.') : null,
      faixa('Contas do mês', c.despesas), k ? faixa('Faturas do cartão (abertas e fechadas)', k.total) : null, k ? faixa('Parcelas e casa', k.parceladas) : null,
      c.podeCopiar ? null : el('div', { class: 'linha sobra' }, el('span', {}, c.saldo < 0 ? 'Resultado previsto: falta' : k ? 'Resultado previsto do controle' : 'Resultado previsto das contas'), mov(c.saldo, 'g')),
      el('p', { class: 'suave' }, 'Planejado x realizado: este resumo usa lançamentos do controle de contas, não substitui o saldo do banco nem o extrato.')));
  }
  const v = d.dia && d.dia.livre;
  if (v) {
    const mostrar = n => numeroDisponivel(n) ? reais(n) : 'Não disponível';
    const ln = (r, x) => el('div', { class: 'linha suave' }, el('span', {}, r), el('strong', {}, mostrar(x)));
    const bruto = numeroDisponivel(v.conta) && numeroDisponivel(v.guardado) ? v.conta + v.guardado : null;
    const reservas = Array.isArray(v.guardados) ? v.guardados : [];
    const faturasReservas = reservas.every(g => numeroDisponivel(g.fatura)) ? reservas.reduce((s,g)=>s+g.fatura,0) : null;
    const faturasTotal = numeroDisponivel(v.cartoes) && numeroDisponivel(faturasReservas) ? v.cartoes + faturasReservas : null;
    const detalhe = v.detalheCompromissos;
    const compromissos = numeroDisponivel(detalhe?.total) ? detalhe.total : numeroDisponivel(v.abertas) && numeroDisponivel(faturasTotal) ? v.abertas + faturasTotal : null;
    const l = v.leituras?.saldo;
    const composicao = el('div', { class: 'dinheiro-composicao' },
      ...((v.contas || []).map(x => ln('Em conta: ' + x.nome, x.valor))),
      ...reservas.map(x => ln('Reserva: ' + x.nome, x.valor)),
      el('h4', {}, 'O que está sendo descontado'),
      ...(detalhe ? [
        ...[
          ['conta', 'Contas em aberto deste mês'],
          ['casa', 'Financiamento da casa'],
          ['fatura_fechada', 'Faturas fechadas ainda não pagas'],
          ['fatura_aberta', 'Faturas abertas (sem as parcelas abaixo)'],
          ['parcela', 'Parcelas consideradas neste cálculo'],
        ].map(([tipo, titulo]) => {
          const itens = detalhe.itens.filter(x => x.tipo === tipo);
          return el('div', {class:'compromissos-grupo'}, ln(titulo, itens.reduce((s,x)=>s+x.valor,0)),
            ...itens.map(x=>el('div',{class:'linha suave'},el('span',{},
              x.nome + (x.cartao ? ' · '+x.cartao : '') + (x.numero && x.parcelas ? ' · '+x.numero+'/'+x.parcelas : ''),
              el('small', {class:'suave'}, x.vence ? 'Vence '+diaMes(x.vence)+'/'+x.vence.slice(0,4) : 'Vencimento não informado')),
              el('strong',{},mostrar(x.valor)))),
            itens.length ? null : el('p',{class:'suave'},'Nenhum item considerado.'));
        }),
        !detalhe.cartoesLidos ? el('p',{class:'aviso'},'Cartões sem leitura: o cálculo não inclui faturas ou parcelas não conhecidas.') : null,
        !detalhe.confere ? el('p',{class:'aviso'},'Atenção: a lista não concilia com o cálculo. Diferença não detalhada: '+mostrar(detalhe.diferenca)+'.') : null,
        ln('Total dos itens descontados', detalhe.total)
      ] : [ln('Contas em aberto do mês e casa', v.abertas), ln('Faturas e parcelas consideradas (total)', faturasTotal),
        el('p',{class:'aviso'},'Detalhamento por lançamento indisponível nesta versão.')]),
      ...reservas.filter(x => x.fatura).map(x => ln('Fatura vinculada à reserva: ' + x.nome, x.fatura)),
      el('p', {class:'suave'}, 'A fatura vinculada já está incluída no total de faturas. Não desconte novamente. O cálculo usa o saldo e as reservas registrados, não confirma resgate imediato.'),
      v.antigas?.qtd ? el('p',{class:'suave'}, 'Contas de meses anteriores em aberto, fora desta estimativa: ' + mostrar(v.antigas.total)) : null,
      el('p',{class:'suave'}, 'Receitas futuras não entram nesta estimativa.'));
    const semReserva = numeroDisponivel(v.margemAposCompromissos) ? v.margemAposCompromissos : null; // vem pronto do backend (saldo-livre.js), não é recalculado aqui
    o.push(el('div', { class: 'cartao dinheiro-agora' },
      el('div', { class: 'suave' }, 'Saldo em conta agora'),
      el('span', {class:'g livre' + (v.conta > 0 ? ' entra' : v.conta < 0 ? ' sai' : '')}, mostrar(v.conta)),
      el('p',{class:'saldo-fonte suave'}, 'Última leitura válida do banco' + (l?.validaEm || v.em ? ' · ' + quandoLeitura(l?.validaEm || v.em) : '') + (l?.motivo ? ' · atualização falhou' : '')),
      el('div',{class:'dinheiro-saldos'},
        ln('Reservas / aplicações', v.guardado),
        el('p',{class:'suave'},'Podem estar vinculadas ao limite do cartão; não são saldo livre em conta.'),
        ln('Total em contas e reservas', bruto),
        // com o detalhamento, o total descontado é o mesmo de "O que falta pagar": não repete aqui
        detalhe ? null : ln('Compromissos considerados', compromissos)),
      el('div',{class:'dinheiro-sobra'},
        el('div',{class:'suave'}, semReserva !== null && semReserva < 0 ? 'Falta em conta para os compromissos' : 'Sobra em conta, sem tocar nas reservas'),
        el('strong',{class:'g' + (semReserva > 0 ? ' entra' : semReserva < 0 ? ' sai' : '')}, mostrar(semReserva)),
        detalhe && Array.isArray(c?.aPagar) ? el('p',{class:'suave'},'Saldo em conta menos o total de "O que falta pagar".') : null,
        numeroDisponivel(v.margemComGarantia) && v.margemComGarantia !== semReserva ? el('p',{class:'suave'},'Se a reserva vinculada cobrir a fatura: ' + reais(v.margemComGarantia) + ' (não é resgate confirmado).') : null),
      dobra('dinheiro-composicao','Ver contas, faturas e parcelas descontadas',composicao)));
  }
  if (v) o.push(el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'Quanto posso gastar agora'), o.pop()));
  if (c && Array.isArray(c.aPagar)) {
    const partes = v?.detalheCompromissos?.itens || [], soma = (tipos) => Math.round(partes.filter((x) => tipos.includes(x.tipo)).reduce((s, x) => s + (x.valor || 0), 0) * 100) / 100;
    const itens = c.aPagar, total = v?.detalheCompromissos ? v.detalheCompromissos.total : (c.totais?.contasProximos30?.valor ?? null);
    o.push(el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'O que falta pagar'), el('div', { class: 'cartao' },
      el('div', { class: 'linha' }, el('strong', {}, 'Total a pagar'), el('strong', {}, total === null ? 'Não disponível' : reais(total))),
      v?.detalheCompromissos ? [[quantidade(itens.length, 'conta do mês', 'contas do mês'), ['conta']], ['Prestação da casa', ['casa']], ['Faturas do cartão', ['fatura_aberta', 'fatura_fechada']], ['Parcelas', ['parcela']]].map(([nome, tipos]) => el('div', { class: 'linha' }, el('span', { class: 'suave' }, nome), el('span', {}, reais(soma(tipos))))) : null,
      c.atrasadas?.length ? el('p', { class: 'suave' }, quantidade(c.atrasadas.length, 'conta antiga', 'contas antigas') + ' sem marcação, fora desta soma.') : null,
      (() => { const soCartao = (partes.length > 0 && partes.every((x) => ['fatura_aberta','fatura_fechada','parcela'].includes(x.tipo)) && !(itens || []).some((x) => x.nome));

        return soCartao ? atalho('dinheiro/cartoes', 'Ver cartões') : atalho('dinheiro/contas', 'Ver e marcar como pagas'); })())));
  }
  if (blocoMes) o.push(el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'Como o mês fecha'), el('p', { class: 'suave' }, 'Mês inteiro, contando o que já foi pago. Por isso difere de "O que falta pagar".'), blocoMes));
  if (d.banco.conectado) o.push(...blocoBanco(d.banco));
  if (c) {
    const ORIGEM = ORIGEM_CONTA;
    const conta = (l, rot) => el('div',{class:'conta-com-acoes'},
      linkConta(l,rot==='Recebi'?l.valor:-l.valor,quandoVence(l)+(ORIGEM[l.origem]?' · '+ORIGEM[l.origem]:'')),
      botao(rot,{acao:'pagar',id:l.n},{classe:'on',rotuloLongo:rot+': '+l.nome}));
    if (c.cartoes) o.push(...blocoCartoes(c.cartoes));
    o.push(el('h2', {}, 'Contas a pagar'));
    if (c.aPagar.length) {
      const hoje = new Date(), iso = hoje.getFullYear()+'-'+doisDigitos(hoje.getMonth()+1)+'-'+doisDigitos(hoje.getDate());
      const linhas=c.aPagar.map(l=>({termo:[l.nome,l.data,ORIGEM[l.origem]].filter(Boolean).join(' '),
        tipo:l.data<iso?'atrasada':l.data===iso?'hoje':'futura',no:conta(l,'Paguei')}));
      o.push(el('div',{class:'cartao'},el('div',{class:'linha'},el('strong',{},'Total listado em aberto'),el('strong',{},numeroDisponivel(c.totais?.contasProximos30?.valor)?reais(c.totais.contasProximos30.valor):'Sem dado')),
        el('p',{class:'suave'},'Inclui vencimentos próximos; faturas e financiamento podem estar em seções próprias.')),
        ...filtravel('contas-pagar','Buscar conta',[['','Todos os vencimentos'],['atrasada','Atrasadas'],['hoje','Vencem hoje'],['futura','A vencer']],linhas,'lista','Nenhuma conta em aberto.','Nenhuma conta corresponde aos filtros.'));
    }
    else o.push(vazio(c.podeCopiar ? 'Este mês ainda está sem contas.' : 'Nenhuma conta em aberto.'));
    if (c.podeCopiar) o.push(botao('Repetir as contas do mês passado (' + c.podeCopiar + ')', { acao: 'copiarMes' }, { classe: 'on' }));
    if (c.aReceber.length) o.push(el('h2', {}, 'A receber'),el('p',{class:'suave'},'Entradas previstas: '+(numeroDisponivel(totalConhecido(c.aReceber))?reais(totalConhecido(c.aReceber)):'Não disponível')+'. Não representam saldo recebido.'),lista(c.aReceber.map((l) => conta(l, 'Recebi'))));
    if (c.proximo && c.proximo.contas.length) {
      const tp = c.proximo.totais || { contas: { quantidade: c.proximo.contas.length, total: c.proximo.total }, recebidas: { quantidade: c.proximo.entradas?.length || 0, total: (c.proximo.entradas || []).reduce((s, x) => s + (numeroDisponivel(x.valor) ? x.valor : 0), 0) }, faturasPagas: { quantidade: 0, total: 0 } };
      const totalContasProx = (Number(tp.contas?.total) || 0) + (Number(tp.faturasPagas?.total) || 0);
      const totalEntradasProx = Number(tp.recebidas?.total) || 0;
      const linhasFaturasProx = [...(tp.faturasPagas?.itens || [])].sort((a, b) => String(a.data).localeCompare(String(b.data))).map(linhaFaturaPaga);
      const qtdContasProx = c.proximo.contas.length + (Number(tp.faturasPagas?.quantidade) || 0);
      const tituloProx = el('span', {}, maiuscula(nomeMes(c.proximo.mes)) + ': ' + qtdContasProx + ' contas, ', el('span', { class: 'sai' }, reais(totalContasProx)));
      const totalizadorProx = el('div', { class: 'cartao totais-mes', 'aria-label': 'Totais previstos de ' + nomeMes(c.proximo.mes) },
        el('div', { class: 'linha' }, el('strong', {}, 'Contas previstas (' + quantidade(c.proximo.contas.length, 'conta', 'contas') + (tp.faturasPagas?.quantidade ? ' + ' + quantidade(tp.faturasPagas.quantidade, 'fatura paga', 'faturas pagas') : '') + ')'), mov(-totalContasProx, 'valor')),
        totalEntradasProx ? el('div', { class: 'linha' }, el('strong', {}, 'Entradas previstas (' + quantidade(tp.recebidas?.quantidade || 0, 'entrada', 'entradas') + ')'), mov(totalEntradasProx, 'valor')) : null,
        tp.faturasPagas?.total ? el('p', { class: 'suave' }, 'Inclui ' + reais(tp.faturasPagas.total) + ' de faturas pagas confirmadas pela API.') : null);
      o.push(dobra('proximo', tituloProx,
        lista([...c.proximo.contas.map((l) => linkConta(l,-l.valor,'dia '+diaMes(l.data)+(ORIGEM[l.origem]?' · '+ORIGEM[l.origem]:''))), ...linhasFaturasProx]), totalizadorProx));
    }
    o.push(dobra('nova', 'Adicionar conta ou entrada', formConta()));
    const abertas = [...c.aPagar, ...c.aReceber].filter(l=>l.recorrencia && !l.recorrencia.protegida && !l.pago);
    if (abertas.length) o.push(dobra('apagar', 'Apagar uma conta errada', lista(abertas.map((l) => el('div', { class: 'item linha' }, el('div', {}, acentuar(l.nome), el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data))), botao('Apagar', { acao: 'apagarConta', id: l.n }, { rotuloLongo: 'Apagar: ' + l.nome, pergunta: 'Apagar ' + l.nome + ' de ' + reais(l.valor) + '? Só a deste mês.' }))))));
    if (c.cartoes && c.aPagar.length) o.push(dobra('vaicartao', 'Alguma conta vem no cartão?', lista([...new Set(c.aPagar.map((l) => l.nome))].map((n) => el('div', { class: 'item linha' }, el('span', {}, n), botao('Vem no cartão', { acao: 'noCartao', nome: n, vai: true }, { rotuloLongo: n + ' vem no cartão' }))))));
    if (c.feitas.length) {
      const tot = c.totaisFeitas || (() => {
        const soma = (tipo) => c.feitas.filter((x) => x.tipo === tipo).reduce((s, x) => s + (numeroDisponivel(x.valor) ? x.valor : 0), 0);
        return { pagas: { quantidade: c.feitas.filter((x) => x.tipo === 'despesa').length, total: soma('despesa'), faturasPagas: { quantidade: 0, total: 0 } }, recebidas: { quantidade: c.feitas.filter((x) => x.tipo === 'entrada').length, total: soma('entrada') } };
      })();
      const totalPago = Number(tot.pagas?.total) || 0, totalRecebido = Number(tot.recebidas?.total) || 0;
      const faturasFeitas = tot.pagas?.faturasPagas || { quantidade: 0, total: 0 };
      const tituloFeitas = el('span', {}, 'Já pagas e recebidas (' + (c.feitas.length + (Number(faturasFeitas.quantidade) || 0)) + ') · ', el('span', { class: 'sai' }, 'pago ' + reais(totalPago)), ' · ', el('span', { class: 'entra' }, 'recebido ' + reais(totalRecebido)));
      const textoParcial = (t) => t?.parcial ? 'Parcial: ' + reais(t.total) + ' (' + quantidade(t.semValor, 'sem valor', 'sem valor') + ')' : null;
      const totalizador = el('div', { class: 'cartao totais-mes', 'aria-label': 'Totais de contas pagas e recebidas' },
        el('div', { class: 'linha' }, el('strong', {}, 'Total pago (' + quantidade(tot.pagas?.contas?.quantidade ?? tot.pagas?.quantidade ?? 0, 'conta paga', 'contas pagas') + (faturasFeitas.quantidade ? ' + ' + quantidade(faturasFeitas.quantidade, 'fatura paga', 'faturas pagas') : '') + ')'), textoParcial(tot.pagas) ? el('span', { class: 'valor sai' }, textoParcial(tot.pagas)) : mov(-totalPago, 'valor')),
        el('div', { class: 'linha' }, el('strong', {}, 'Total recebido (' + quantidade(tot.recebidas?.quantidade ?? 0, 'entrada recebida', 'entradas recebidas') + ')'), textoParcial(tot.recebidas) ? el('span', { class: 'valor entra' }, textoParcial(tot.recebidas)) : mov(totalRecebido, 'valor')),
        faturasFeitas.total ? el('p', { class: 'suave' }, 'Inclui ' + reais(faturasFeitas.total) + ' de ' + quantidade(faturasFeitas.quantidade, 'fatura paga', 'faturas pagas') + ' confirmadas pela API do banco.') : null,
        numeroDisponivel(tot.saldo) ? el('div', { class: 'linha sobra' }, el('span', {}, 'Recebidas menos pagas'), mov(tot.saldo, 'valor')) : null);
      const linhasFeitas = c.feitas.map((l) => {
        const detalhe = quandoFoi(l) + (ORIGEM[l.origem] ? ' · ' + ORIGEM[l.origem] : '') + (l.previsto && l.previsto !== l.valor ? ' (esperava ' + reais(l.previsto) + ')' : '');
        const acao = l.doBanco && l.pago ? el('span', { class: 'suave' }, 'Conciliada no banco · evidência preservada') : botao('Desfazer', { acao: 'naoPagar', id: l.n }, { classe: 'leve', rotuloLongo: 'Desfazer: ' + l.nome });
        return el('div', { class: 'item linha' }, el('div', {}, acentuar(l.nome), el('div', { class: 'suave' }, mov(l.tipo === 'entrada' ? l.valor : -l.valor), ' · ' + detalhe)), acao);
      });
      const linhasFaturasFeitas = [...(faturasFeitas.itens || [])].sort((a, b) => String(a.data).localeCompare(String(b.data))).map(linhaFaturaPaga);
      o.push(dobra('feitas', tituloFeitas, lista([...linhasFeitas, ...linhasFaturasFeitas]), totalizador));
    }
  }
  o.push(el('h2', {}, 'Gastos'), ...blocoGastos(d));
  const ex = (d.dia && d.dia.aExplicar) || [];
  if (ex.length) {
    o.push(el('h2', {}, 'O que foi este gasto?'), el('p', { class: 'suave' }, 'Toque na categoria. Na próxima compra na mesma loja eu já sei.'),
      lista(ex.slice(0, 1).map((g) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, g.nome), el('span', { class: 'valor' }, reais(g.valor))), el('div', { class: 'suave' }, g.detalhe ? (g.vezes > 1 ? g.vezes + ' compras. A última: ' : '') + g.detalhe : (g.vezes > 1 ? g.vezes + ' compras, a última no dia ' : 'Dia ') + diaMes(g.dia)),
        el('div', { class: 'botoes' }, d.dia.categorias.map(([k, n]) => botao(n, { acao: g.acao, id: g.id, cat: k })), g.acao === 'explicar' ? botao('Ignorar', { acao: g.acao, id: g.id, cat: 'ignorar' }, { classe: 'leve' }) : null)))));
    if (ex.length > 1) o.push(vazio('Depois deste, ' + (ex.length === 2 ? 'falta 1.' : 'faltam ' + (ex.length - 1) + '.')));
  }
  const i = d.meses.length - 1, gg = d.gastos || {}, cats = (gg.categorias || []).map((s) => ({ n: s.cat, v: Number(s.valor) || 0, sv: s.semValor || 0 })).filter((x) => x.v !== 0).sort((a, b) => b.v - a.v), max = Math.max(1, ...cats.map((x) => Math.abs(x.v)));
  // FIN07: o gráfico usa a mesma lista filtrada que o backend devolve (gastos.categorias e gastos.totalLiquido); nada é recalculado aqui
  o.push(el('h2', {}, 'Gastos por categoria (segue o filtro da lista)'), el('p', { class: 'suave' }, 'Os mesmos gastos da lista acima: ' + (numeroDisponivel(gg.totalLiquido) ? reais(gg.totalLiquido) : 'Não disponível') +
    (gg.semValor ? ' · ' + gg.semValor + ' registros sem valor; subtotal conhecido.' : '')));
  o.push(cats.length ? lista(cats.map((x) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, rotuloGasto(x.n)), mov(-x.v)),
    el('div', { class: 'barra saida' }, el('i', { style: 'width:' + Math.max(2, Math.round(Math.abs(x.v) / max * 100)) + '%' }))))) : vazio('Nenhum gasto neste filtro.'));
  const outros = [], cb = d.combustivel[i];
  if (cb && (cb.bruto || cb.devolvido)) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Combustível do seu bolso'), el('span', { class: 'valor' }, reais(cb.liquido))), cb.devolvido ? el('div', { class: 'suave' }, 'Gastou ' + reais(cb.bruto) + ' e devolveram ' + reais(cb.devolvido)) : null));
  if (c && c.casa && !c.cartoes) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Financiamento da casa'), el('span', { class: 'valor' }, c.casa.saldoDevedor == null ? '' : reais(c.casa.saldoDevedor))), el('div', { class: 'suave' }, c.casa.pagas + ' de ' + c.casa.total + ' parcelas pagas')));
  if (outros.length) o.push(el('h2', {}, 'Outros'), lista(outros));
  return o;
}

// ---------- Casa ----------
const ESTADOS_ESTOQUE = [['tem', 'Tem', ''], ['acabando', 'Acabando', 'b'], ['acabou', 'Acabou', 'c']];
const normalizarBusca = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
/** O mesmo produto na lista do estoque e na vigia de preço: sem acento, pontuação ou caixa. */
const chaveProduto = (s) => normalizarBusca(String(s || '')).replace(/[^a-z0-9]+/g, ' ').trim();
const combinaBusca = (texto, busca) => {
  const alvo = normalizarBusca(texto);
  return normalizarBusca(busca).split(/\s+/).every((t) => alvo.includes(t));
};
const quantidade = (n, singular, plural) => n + ' ' + (n === 1 ? singular : plural);
function subsecoes(aba, atual, opcoes) {
  return el('nav', { class: 'subnav paginas', 'aria-label': 'Seções de ' + ABAS.find(([k]) => k === aba)[2] },
    opcoes.map(([parte, nome, n]) => el('a', { href: '#' + aba + '/' + parte, 'aria-current': parte === atual ? 'page' : null },
      nome, n > 0 ? el('span', { class: 'contagem' }, n) : null)));
}
/** `extras`: filtros a mais ({ chave, rotulo, opcoes: [[valor, nome]] | tipo: 'data-de'|'data-ate', combina(linha, valor) }), todos combinados com a busca e o filtro principal. */
function filtravel(id, dica, opcoes, linhas, classe, vazioOriginal, vazioFiltro, rotuloFiltro = 'Filtrar por situação', extras = []) {
  const busca = campo(id + '-busca', 'input', { type: 'search', placeholder: dica, autocomplete: 'off', 'aria-label': dica });
  const estado = campo(id + '-filtro', 'select', { 'aria-label': rotuloFiltro });
  const selecionado = rascunhos.get(id + '-filtro');
  for (const [k, nome] of opcoes) estado.append(el('option', { value: k }, nome));
  estado.value = opcoes.some(([k]) => k === selecionado) ? selecionado : '';
  const extraCampos = extras.map((x) => {
    if (x.opcoes) {
      const c = campo(id + '-' + x.chave, 'select', { 'aria-label': x.rotulo }), salvo = rascunhos.get(id + '-' + x.chave);
      for (const [v, nome] of x.opcoes) c.append(el('option', { value: v }, nome));
      c.value = x.opcoes.some(([v]) => v === salvo) ? salvo : '';
      return { x, c };
    }
    return { x, c: campo(id + '-' + x.chave, 'input', { type: 'date', 'aria-label': x.rotulo, title: x.rotulo }) };
  });
  const resultado = el('span', { class: 'suave', role: 'status' });
  const sobDemanda = linhas.some((l) => typeof l.no === 'function');
  const grupo = el('div', { class: classe }, sobDemanda ? [] : linhas.map((l) => l.no));
  const porPagina=/^(publicacoes|arvore-pedidos)$/.test(id)?8:24, chavePagina=id+'-pagina';
  let pagina=Math.max(1,Number(rascunhos.get(chavePagina))||1);
  const anterior=el('button',{type:'button',class:'leve','aria-label':'Página anterior',onclick:()=>{pagina--;filtrar();}},'Anterior');
  const seguinte=el('button',{type:'button',class:'leve','aria-label':'Próxima página',onclick:()=>{pagina++;filtrar();}},'Próxima');
  const paginaTexto=el('span',{class:'suave',role:'status'});
  const paginacao=el('div',{class:'paginacao-lista'},anterior,paginaTexto,seguinte);
  const semItens = el('div', { class: 'estado-vazio' }, linhas.length ? vazioFiltro : vazioOriginal);
  const limpar = el('button', { type: 'button', class: 'leve', 'data-foco': id + '-limpar', onclick: () => {
    limparCampos(busca, estado, ...extraCampos.map((e) => e.c));
    pagina=1;filtrar();
    busca.focus();
  } }, 'Limpar filtros');
  const filtrar = () => {
    const termo = normalizarBusca(busca.value).replace(/^#/, '');
    const filtradas=linhas.filter(l=>(!estado.value||[].concat(l.tipo).includes(estado.value))&&combinaBusca(l.termo,termo)&&extraCampos.every(({x,c})=>!c.value||x.combina(l,c.value)));
    const n=filtradas.length, paginas=Math.max(1,Math.ceil(n/porPagina));
    pagina=Math.min(paginas,Math.max(1,pagina));
    rascunhos.set(chavePagina,String(pagina));
    const visiveis=new Set(filtradas.slice((pagina-1)*porPagina,pagina*porPagina));
    if (sobDemanda) grupo.replaceChildren(...[...visiveis].map((l) => typeof l.no === 'function' ? l.no() : l.no));
    else for(const l of linhas)l.no.hidden=!visiveis.has(l);
    anterior.disabled=pagina<=1;seguinte.disabled=pagina>=paginas;
    paginaTexto.textContent='Página '+pagina+' de '+paginas;
    paginacao.hidden=paginas<=1;
    resultado.textContent = quantidade(n, 'resultado', 'resultados')+(paginas>1?' · '+((pagina-1)*porPagina+1)+'–'+Math.min(pagina*porPagina,n):'');
    semItens.hidden = !!n;
    grupo.hidden = !n;
    limpar.hidden = !busca.value && !estado.value && extraCampos.every((e) => !e.c.value);
  };
  busca.addEventListener('input', ()=>{pagina=1;filtrar();});
  estado.addEventListener('input', ()=>{pagina=1;filtrar();});
  for (const { c } of extraCampos) c.addEventListener('input', () => { pagina = 1; filtrar(); });
  filtrar();
  return [linhas.length ? el('div', { class: 'ferramentas' }, busca, estado, ...extraCampos.map((e) => e.c),
    el('div', { class: 'resumo-filtro' }, resultado, limpar)) : null, grupo, semItens, paginacao];
}

// ---------- R28: confirmação por releitura dos formulários da Casa ----------
// O corpo salvo fica guardado; ao desenhar de novo (com os dados frescos do backend) o veredito
// compara o que foi pedido com o que VEIO na releitura. Só então aparece "Salvo e conferido".
const CONFERENCIAS = {
  estoqueValidade: (corpo, D2) => {
    if (corpo.lote) {
      const item = D2?.dia?.lotes?.itens?.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
      const lote = item?.lotes?.find((l) => l.id === corpo.lote);
      return !!lote && (lote.validade || '') === corpo.validade;
    }
    const itens = (D2 && D2.dia && D2.dia.estoque) || [];
    const e = itens.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
    return !!e && String(e.validade || '') === String(corpo.validade || '');
  },
  recorrenciaConfigurar: (corpo, D2) => {
    const r = (D2 && D2.dia && D2.dia.recorrencia && D2.dia.recorrencia.configuradas) || [];
    const e = r.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
    return !!e && Number(e.qtd) === Number(corpo.qtd) && Number(e.aCadaDias) === Number(corpo.aCadaDias);
  },
  loteNovo: (corpo, D2) => {
    const l = (D2 && D2.dia && D2.dia.lotes && D2.dia.lotes.itens) || [];
    const e = l.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
    return !!e && (e.lotes || []).some((x) => (corpo.validade ? x.validade === corpo.validade : true));
  },
  orcamentoDefinir: (corpo, D2) => {
    const o = D2 && D2.dia && D2.dia.orcamento;
    if (corpo.mes && corpo.mes !== o?.mes) return o?.previstosPorMes?.[corpo.mes]?.[corpo.categoria] === Number(corpo.valor);
    const linha = o && (o.linhas || []).find((l) => l.categoria === corpo.categoria);
    return !!linha && Number(linha.previsto) === Math.round(Number(corpo.valor) * 100) / 100;
  },
};
function conferenciaDeReleitura(chave) {
  const salvo = rascunhos.get(chave + '-enviado');
  if (!salvo) return null;
  let corpo = null;
  try { corpo = JSON.parse(salvo); } catch { return null; }
  const confere = CONFERENCIAS[corpo && corpo.acao];
  if (!confere) return null;
  const veredito = D ? confere(corpo, D) : null;
  const texto = veredito === true ? 'Salvo e conferido na releitura' : veredito === false ? 'Salvo, mas ainda não apareceu na releitura — atualize de novo' : 'Salvo; aguardando a releitura';
  return el('div', { class: 'conferencia-releitura', role: 'status' },
    etiqueta(texto, veredito === true ? 'bom' : veredito === false ? 'atencao' : 'neutro'),
    el('button', { type: 'button', class: 'leve', onclick: () => { rascunhos.delete(chave + '-enviado'); desenhar(); } }, 'Fechar'));
}

function formularioCasa(chave, rotulo, montar, ...campos) {
  const enviar = () => {
    if (!b.form.reportValidity()) return null;
    const corpo = montar();
    if (corpo) enviado = JSON.stringify(corpo);
    return corpo;
  };
  let enviado;
  const b = botao(rotulo, enviar, { classe: 'on', chave: chave + '-enviar', aoDar: () => {
    rascunhos.set(chave + '-enviado', enviado);
    limparCampos(...campos.map(([_, c]) => c));
  } });
  b.type = 'submit';
  return el('form', { class: 'formulario-casa', onsubmit: (e) => e.preventDefault() },
    campos.map(([r, c]) => el('label', {}, r, c)), b, conferenciaDeReleitura(chave));
}

// ---------- R28: telas novas da Casa — lotes, orçamento, economia e recorrência ----------
// Nome de arquivo (lotes.js, recorrencias.js) não diz nada ao dono: vira o nome do que foi lido.
const FONTE_SIMPLES = { 'lotes.js': 'estoque da casa', estoque: 'estoque da casa', 'recorrencias.js': 'compras recorrentes', 'tarefas-casa': 'tarefas da casa' };
const fonteSimples = (fonte) => [...new Set((Array.isArray(fonte) ? fonte : String(fonte || 'casa').split(/\s*\+\s*/))
  .map((f) => FONTE_SIMPLES[String(f).trim()] || String(f).trim().replace(/\.js$/, '')))].join(' e ');
const fonteLeitura = (fonte, em) => el('p', { class: 'suave', role: 'status' },
  'Fonte: ' + fonteSimples(fonte) + (em ? ' · leitura ' + quandoLeitura(em) : ' · sem horário da leitura'));
/** Fonte que falhou: erro claro e um botão para tentar de novo (nunca um zero silencioso). */
const falhaDaFonte = (secao, motivo) => el('div', { class: 'cartao aviso', role: 'alert' },
  el('p', {}, 'Não consegui montar ' + secao + (motivo ? ': ' + motivo : '') + '. Nada foi apagado.'),
  el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'bt on', onclick: () => carregar() }, 'Tentar novamente')));
const rotuloLote = (estado) => ({ vencido: ['Vencido', 'atencao'], perto: ['Vence em breve', 'atencao'], ok: ['Em dia', 'bom'], sem_validade: ['Sem validade', 'neutro'], desconhecida: ['Validade desconhecida', 'neutro'] })[estado] || ['Sem informação', 'neutro'];

function lotesDaCasa(d) {
  const x = d.dia || {}, base = x.lotes || { itens: [] };
  if (base.falhou) return secao('lotes', 'Lotes e validade', falhaDaFonte('os lotes', base.motivo));
  const linhas = [];
  const ordemUrgencia = { vencido: 0, perto: 1, desconhecida: 2, sem_validade: 3, ok: 4 };
  for (const i of base.itens || []) {
    // Item sem lote e sem nenhuma unidade não tem validade a acompanhar: não vira cartão "0 unidades".
    if (!(i.lotes || []).length && !(Number(i.qtd) > 0)) continue;
    const temLote = (i.lotes || []).length > 0;
    const lotes = temLote ? i.lotes : [{ id: null, qtd: i.qtd, validade: i.validade || null, estado: i.validade ? 'desconhecida' : 'sem_validade' }];
    for (const l of lotes) {
      const chave = 'lote-' + normalizarBusca(i.nome).replace(/\s+/g, '-') + '-' + (l.id || 'x');
      const [selo, tom] = rotuloLote(l.estado);
      const qtd = campoCasa(chave + '-qtd', { type: 'number', min: '0', step: 'any' });
      const motivo = campo(chave + '-motivo', 'select', {});
      for (const [v, n] of [['vencimento', 'Vencimento'], ['perda', 'Perda'], ['descarte', 'Descarte']]) motivo.append(el('option', { value: v }, n));
      motivo.value = rascunhos.get(chave + '-motivo') || 'vencimento';
      const validade = campoCasa(chave + '-val', { type: 'date' });
      validade.value = rascunhos.get(chave + '-val') ?? l.validade ?? '';
      qtd.required = true;
      qtd.max = String(l.qtd);
      qtd.setAttribute('min', '0.000001');
      linhas.push({
        termo: i.nome + ' ' + (l.validade || ''), tipo: l.estado || 'desconhecida', urg: ordemUrgencia[l.estado] ?? 9,
        no: el('article', { class: 'item casa-lote', 'data-lote-estado': l.estado || 'desconhecida' },
          el('div', { class: 'linha' }, el('strong', {}, i.nome), etiqueta(selo, tom)),
          el('p', { class: 'suave' }, (l.id ? 'Lote ' + l.id + ' · ' : 'Sem lote registrado · ') + 'Saldo: ' + quantidade(l.qtd ?? 0, 'unidade', 'unidades')
            + (l.validade ? ' · vence ' + diaMes(l.validade) + '/' + l.validade.slice(0, 4) : ' · sem validade cadastrada')),
          !temLote ? el('p', { class: 'suave' }, 'Quantidade sem lote/validade não é registro de validade. Use os controles do estoque para cadastrar o lote.') : null,
          temLote && i.fisico != null ? el('p', { class: 'suave' }, 'Saldo físico ' + i.fisico + ' · vencido ' + (i.vencido ?? 0) + ' · apto ' + (i.apto ?? 0)) : null,
          dobra(chave, l.id ? 'Editar validade ou registrar baixa' : 'Editar validade',
            formularioCasa(chave + '-val', 'Salvar validade', () => ({ acao: 'estoqueValidade', nome: i.nome, lote: l.id, validade: validade.value }), ['Validade', validade]),
            l.id && formularioCasa(chave + '-baixa', 'Registrar baixa', () => ({ acao: 'loteBaixa', nome: i.nome, lote: l.id, qtd: Number(qtd.value), motivo: motivo.value }), ['Quantidade', qtd], ['Motivo', motivo]))),
      });
    }
  }
  linhas.sort((a, b) => a.urg - b.urg || a.termo.localeCompare(b.termo, 'pt-BR'));
  const opcoes = [['', 'Todos os estados'], ['vencido', 'Vencidos'], ['perto', 'Vencendo'], ['ok', 'Em dia'], ['sem_validade', 'Sem validade'], ['desconhecida', 'Desconhecida']];
  const cta = atalho('casa/estoque', 'Registrar/consultar quantidade no estoque', 'bt');
  const nomesEstoque = [...new Set((base.itens || []).map((i) => i.nome).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const itemLote = campo('lote-novo-nome', 'select', { 'aria-label': 'Produto do estoque para o lote' });
  itemLote.append(el('option', { value: '' }, 'Escolha o produto do estoque'), ...nomesEstoque.map((n) => el('option', { value: n }, n)));
  const qtdLote = campoCasa('lote-novo-qtd', { type: 'number', min: '0.000001', step: 'any', required: true });
  const entradaLote = campoCasa('lote-novo-entrada', { type: 'date' });
  const validadeLote = campoCasa('lote-novo-validade', { type: 'date' });
  const formLote = nomesEstoque.length ? el('div', {}, formularioCasa('lote-novo', 'Cadastrar lote',
    () => itemLote.value && qtdLote.reportValidity() ? { acao: 'loteNovo', nome: itemLote.value, qtd: Number(qtdLote.value), entrada: entradaLote.value || undefined, validade: validadeLote.value || null } : null,
    ['Produto do estoque', itemLote], ['Quantidade do lote', qtdLote], ['Entrada', entradaLote], ['Validade', validadeLote])) : null;
  const vazioLotes = el('div', { class: 'casa-vazio' }, el('p', {}, 'Nenhum lote registrado no estoque. Quantidade sem lote ou validade não é registro de validade; cadastre a quantidade e o lote no formulário abaixo ou nos controles do estoque.'), cta, formLote);
  return secao('lotes', 'Lotes e validade', fonteLeitura(base.fonte, base.atualizadoEm),
    el('div', { class: 'casa-lista-acoes' }, el('p', { class: 'suave' }, 'Ordenado por urgência: vencidos, vencendo, validade desconhecida, sem validade e em dia. Baixa por vencimento, perda ou descarte exige a quantidade.'), cta),
    formLote ? dobra('lote-novo-dobra', 'Cadastrar lote e validade', formLote) : null,
    filtravel('lotes', 'Buscar produto ou validade', opcoes, linhas, 'grade-estoque', vazioLotes, 'Nenhum lote neste filtro.'));
}

function orcamentoDaCasa(d) {
  const x = d.dia || {};
  let o = x.orcamento || null;
  if (o && o.falhou) return secao('orcamento', 'Orçamento da casa', falhaDaFonte('o orçamento', o.motivo));
  const baseO = o;
  // Mês CONSULTADO ('orc-ver'): governa título, linhas, totais, fontes, listas e links. Separado do mês do formulário de limite ('orc-mes').
  const selecionado = rascunhos.get('orc-ver') || baseO?.mes || '';
  const doMes = baseO && baseO.porMes?.[selecionado];
  const mesBase = !!(baseO && selecionado === baseO.mes);
  // Mês sem entrada (e que não é o mês base): nunca cai em outro mês; a tela mostra "período sem dados".
  const periodoSemDados = !!(baseO && selecionado && ((doMes && doMes.semDados === true) || (!doMes && !mesBase)));
  o = !baseO ? baseO : doMes
    ? { ...doMes, porMes: baseO.porMes, previstosPorMes: baseO.previstosPorMes, fonte: baseO.fonte, atualizadoEm: baseO.atualizadoEm }
    : mesBase ? baseO : null;
  const ver = campoCasa('orc-ver', { type: 'month', 'aria-label': 'Mês consultado' });
  ver.value = selecionado;
  ver.addEventListener('change', () => { rascunhos.set('orc-ver', ver.value); desenhar(); }); // só consulta: nada é gravado no servidor
  const seletorMes = baseO ? el('div', { class: 'botoes' }, el('label', {}, 'Mês consultado', ver)) : null;
  const mes = campoCasa('orc-mes', { type: 'month' });
  const cat = campo('orc-cat', 'select', {});
  for (const [k, n] of [['alimentacao', 'Alimentação'], ['higiene', 'Higiene'], ['limpeza', 'Limpeza'], ['pet', 'Pet'], ['manutencao', 'Manutenção'], ['utilidades', 'Utilidades'], ['outros', 'Outros']]) cat.append(el('option', { value: k }, n));
  // Mês do formulário de limite: o que a pessoa digitou; sem digitar, começa no mês consultado (sem ficar amarrado a ele).
  mes.value = rascunhos.get('orc-mes') || baseO?.mes && selecionado || '';
  mes.addEventListener('change', () => { rascunhos.set('orc-mes', mes.value); });
  cat.value = rascunhos.get('orc-cat') || 'alimentacao';
  const valor = campoCasa('orc-valor', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal' });
  const form = formularioCasa('orc-def', 'Definir ou atualizar orçamento', () => (valor.value ? { acao: 'orcamentoDefinir', mes: mes.value, categoria: cat.value, valor: Number(valor.value) } : null),
    ['Mês', mes], ['Categoria', cat], ['Valor previsto (R$) — exemplo: 300,00', valor]);
  // Sem valor previsto não existe "restante": mostra só o que já foi pago/registrado, sem saldo negativo.
  const linhas = ((o && o.linhas) || []).map((l) => {
    const definido = l.definido === true || (l.definido === undefined && l.previsto > 0);
    const semPrevisto = !definido;
    const pago = l.realizado || 0, aPagar = l.comprometido || 0, conhecido = Math.round((pago + aPagar) * 100) / 100;
    return {
      termo: l.categoria, tipo: semPrevisto ? 'sem' : l.restante < 0 ? 'estourou' : 'ok',
      no: el('article', { class: 'item' }, el('strong', {}, String(l.categoria).replace(/^./, (c) => c.toUpperCase())),
        el('p', { class: 'suave' }, semPrevisto
          ? 'Sem orçamento definido · pago/registrado ' + reais(pago) + (aPagar > 0 ? ' · a pagar ' + reais(aPagar) : '') + ' · total conhecido ' + reais(conhecido)
          : (l.definido === true && !(l.previsto > 0) ? 'Orçamento definido: ' + reais(0) : 'Previsto ' + reais(l.previsto)) + ' · pago/registrado ' + reais(pago) + (aPagar > 0 ? ' · a pagar ' + reais(aPagar) : '') + ' · total conhecido ' + reais(conhecido) + ' · sobra ' + reais(l.restante)),
        semPrevisto ? null : l.restante < 0 ? etiqueta('Acima do previsto', 'atencao') : null),
    };
  });
  const mesDoTitulo = periodoSemDados ? selecionado : o?.mes;
  const mesTitulo = mesDoTitulo && /^\d{4}-\d{2}$/.test(mesDoTitulo) ? nomeMes(mesDoTitulo) + ' de ' + mesDoTitulo.slice(0, 4) : (mesDoTitulo || '');
  const temPrevisto = !!(o && o.total && ((o.linhas || []).some((l) => l.definido === true) || o.total.previsto > 0));
  const temCategoriaSemLimite = (o?.linhas || []).some((l) => !l.definido && Number(l.conhecido || 0) !== 0);
  const pago = Number(o?.total?.realizado || 0), aPagar = Number(o?.total?.comprometido || 0);
  const conhecido = Math.round((pago + aPagar) * 100) / 100;
  const conferir = o ? (o.aConferir || 0) + ((o.divergencias || []).length) : 0;
  const duplicados = Number(o?.duplicadosIgnorados || 0);
  const excluidos = o?.excluidosPorMotivo || {};
  const rotuloExcl = { sem_data: 'sem data', sem_valor: 'sem valor', outra_area: 'outra área', fora_escopo: 'fora do escopo doméstico', sem_escopo_domestico: 'a classificar (sem escopo doméstico comprovado)', pedido_sem_data_ou_valor: 'pedido sem data ou valor' };
  const exclTexto = Object.entries(excluidos).filter(([, n]) => n).map(([k, n]) => n + ' ' + (rotuloExcl[k] || k)).join(' · ');
  const outDet = o?.detalheOutros || [];
  const outSoma = outDet.reduce((soma, g) => soma + Number(g.valor || 0), 0);
  const pendentesCl = o?.aClassificar || { quantidade: 0, total: 0, itens: [] };
  const porRegra = o?.classificadosPorRegra || [], regras = o?.regrasDoDono || [];
  const fontesTxt = Object.entries(o?.porFonte || {}).filter(([, v]) => v.n).map(([k, v]) => ({ manual: 'anotado à mão', banco: 'banco', nota: 'nota fiscal', pedido: 'pedido' }[k] || k) + ': ' + v.n + ' (' + reais(v.total) + ')').join(' · ');
  const semConhecido = conhecido === 0 && (o?.semValor || o?.excluidosSemDataOuValor);
  const comMes = (a) => { a.addEventListener('click', () => { rascunhos.set('gastos-mes', selecionado); rascunhos.delete('gastos-pagina'); }); return a; }; // a lista de gastos filtra pelo mês consultado
  if (periodoSemDados) {
    const guardados = Object.keys(baseO.porMes || {}).length;
    return secao('orcamento', 'Orçamento da casa' + (mesTitulo ? ' · ' + mesTitulo : ''),
      fonteLeitura(baseO.fonte, baseO.atualizadoEm), seletorMes,
      el('p', { role: 'status' }, 'Período sem dados: nenhum gasto, pedido ou orçamento registrado em ' + mesTitulo + '.'),
      guardados >= 12 ? el('p', { class: 'suave' }, 'Os meses guardados aqui são os que têm dados, dentro dos últimos 12 meses com registro; um mês mais antigo pode estar fora.') : null,
      dobra('orc-novo', 'Definir ou atualizar orçamento do mês', form));
  }
  return secao('orcamento', 'Orçamento da casa' + (mesTitulo ? ' · ' + mesTitulo : ''),
    fonteLeitura(o && o.fonte, o && o.atualizadoEm), seletorMes,
    o?.parcial || duplicados || conferir ? el('p', { role: 'status' }, [
      o?.excluidosSemDataOuValor || o?.semValor ? quantidade(o.excluidosSemDataOuValor || o.semValor, 'compra ficou', 'compras ficaram') + ' fora da conta porque veio sem valor ou sem data (excluída, não zero)' + (exclTexto ? ' — ' + exclTexto : '') : '',
      duplicados ? quantidade(duplicados, 'lançamento repetido foi ignorado', 'lançamentos repetidos foram ignorados') + ' para não contar duas vezes' : '',
      conferir ? quantidade(conferir, 'compra parece', 'compras parecem') + ' repetida, sem identificador ou com valor diferente: vale conferir' : ''].filter(Boolean).join('. ') + '.') : null,
    fontesTxt ? el('p', { class: 'suave' }, 'Composição por fonte: ' + fontesTxt + '.') : null,
    o && o.total ? el('div', { class: 'resumo-areas' },
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Previsto'), el('strong', { class: 'indicador-valor' }, temPrevisto ? reais(o.total.previsto) : 'Não definido'), el('span', { class: 'suave' }, temPrevisto ? 'no mês' : 'Sem orçamento definido')),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Gasto doméstico identificado'), el('strong', { class: 'indicador-valor' }, semConhecido ? 'Nenhum valor conhecido' : reais(pago)), el('span', { class: 'suave' }, 'Pago ou registrado · gastos, notas e pedidos comprovados; não afirma banco/quitado')),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Compromissos comprovados'), el('strong', { class: 'indicador-valor' }, aPagar === 0 && (o?.semValor || o?.excluidosSemDataOuValor) ? 'Nenhum compromisso com valor conhecido' : reais(aPagar)), el('span', { class: 'suave' }, 'A pagar (comprometido) · pedidos com etapa comprovada')),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'A classificar (fora do total)'), el('strong', { class: 'indicador-valor' }, reais(pendentesCl.total || 0)), el('span', { class: 'suave' }, quantidade(pendentesCl.quantidade || 0, 'lançamento sem escopo doméstico comprovado', 'lançamentos sem escopo doméstico comprovado'))),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Total conhecido da Casa'), el('strong', { class: 'indicador-valor' }, semConhecido ? 'Nenhum compromisso com valor conhecido' : reais(conhecido)), el('span', { class: 'suave' }, 'Total conhecido · pago mais comprometido')),
      temPrevisto ? el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, temCategoriaSemLimite ? 'Sobra nas categorias com limite' : 'Sobra'), el('strong', { class: 'indicador-valor' }, reais(o.total.restante)), el('span', { class: 'suave' }, temCategoriaSemLimite ? 'Não inclui categorias sem orçamento definido' : 'depois dos gastos e do que falta pagar')) : null) : null,
    el('div', { class: 'botoes' }, comMes(atalho('dinheiro/gastos', 'Consultar gastos no Dinheiro'))),
    pendentesCl.quantidade ? dobra('orc-a-classificar', 'A classificar (fora do total) (' + pendentesCl.quantidade + ' · ' + reais(pendentesCl.total) + ')',
      el('p', { class: 'suave' }, 'Estes lançamentos não têm área casa, NF vinculada nem categoria doméstica aprovada; ficam fora do total da Casa até você responder. Toque em "É da casa" ou "Não é": a resposta vale para os próximos lançamentos do mesmo estabelecimento (parcelas e outras datas), sem mexer no que você já classificou à mão.'),
      lista((pendentesCl.itens || []).slice(0, 80).map((g) => el('article', { class: 'item' },
        el('div', { class: 'linha' }, el('strong', {}, g.estab || 'Sem estabelecimento'), el('span', { class: 'valor' }, reais(g.valor))),
        el('p', { class: 'suave' }, [diaMes(g.dia), g.fonte, 'categoria bancária: ' + (g.cat || 'outros'), 'classificação doméstica: pendente'].filter(Boolean).join(' · ')),
        g.marcadoPorVoce ? el('p', { class: 'suave' }, 'Você escolheu a categoria deste lançamento à mão; a regra do estabelecimento não o muda.') : null,
        g.chave && !g.marcadoPorVoce ? el('div', { class: 'botoes' }, [
          botao('É da casa', { acao: 'orcamentoClassificar', id: g.id, chave: g.chave, casa: true }, { rotuloLongo: (g.estab || 'Lançamento') + ' é da casa' }),
          botao('Não é', { acao: 'orcamentoClassificar', id: g.id, chave: g.chave, casa: false }, { rotuloLongo: (g.estab || 'Lançamento') + ' não é da casa' })]) : null,
        g.id != null ? atalho('dinheiro/gastos/' + g.id, 'Abrir lançamento') : null))),
      el('div', { class: 'botoes' }, comMes(atalho('dinheiro/gastos', 'Consultar todos os gastos')))) : null,
    porRegra.length || regras.length ? dobra('orc-classificados', 'Classificados por você (' + porRegra.length + ')',
      el('p', { class: 'suave' }, 'Cada regra vale para o estabelecimento todo (nomes que só diferem por números ou parcela viram um só). "Desfazer" tira a regra e todos os lançamentos dele voltam a "a classificar". Gasto que você marcou à mão não entra na regra.'),
      lista(regras.map((r) => {
        const doMesR = porRegra.filter((g) => g.chave === r.chave), nomes = r.nomes || [];
        return el('article', { class: 'item' },
          el('div', { class: 'linha' }, el('strong', {}, String(r.chave).replace(/^./, (c) => c.toUpperCase())), etiqueta(r.casa ? 'É da casa' : 'Não é da casa', r.casa ? 'ok' : 'neutro')),
          el('p', { class: 'suave' }, [nomes.length ? quantidade(nomes.length, 'nome', 'nomes') + ': ' + nomes.join(', ') : 'nenhum lançamento ainda',
            doMesR.length ? 'neste mês: ' + quantidade(doMesR.length, 'lançamento', 'lançamentos') + ' · ' + reais(doMesR.reduce((s2, g) => s2 + Number(g.valor || 0), 0)) : null].filter(Boolean).join(' · ')),
          el('div', { class: 'botoes' }, [botao('Desfazer', { acao: 'orcamentoClassificar', chave: r.chave, casa: null }, { rotuloLongo: 'Desfazer a classificação de ' + r.chave })]));
      }))) : null,
    dobra('orc-novo', 'Definir ou atualizar orçamento do mês', form),
    outDet.length ? dobra('orc-outros', 'Lançamentos em Outros (' + outDet.length + ' · ' + reais(outSoma) + ')',
      el('p', { class: 'suave' }, 'Cada linha que compõe Outros, com fonte, loja e data; distingue categoria bancária e classificação doméstica; nenhum lançamento é reclassificado automaticamente.'),
      filtravel('orc-outros', 'Buscar em Outros', [['', 'Todas'], ['nota', 'Nota fiscal'], ['banco', 'Banco'], ['manual', 'Manual'], ['pedido', 'Pedido']],
        outDet.map((g) => ({ termo: [g.estab, g.fonte, g.cat, g.categoriaBancaria].filter(Boolean).join(' '), tipo: g.origem || 'manual',
          no: el('article', { class: 'item' },
            el('div', { class: 'linha' }, el('strong', {}, g.estab || 'Sem estabelecimento'), el('span', { class: 'valor' }, reais(g.valor))),
            el('p', { class: 'suave' }, [diaMes(g.dia), g.fonte, 'categoria bancária: ' + (g.categoriaBancaria || g.cat || 'outros'), 'classificação doméstica: ' + (g.categoriaDomestica || g.cat || 'outros')].filter(Boolean).join(' · ')),
            g.origem !== 'pedido' && g.id != null ? atalho('dinheiro/gastos/' + g.id, 'Abrir lançamento') : g.origem === 'pedido' ? el('span', { class: 'suave' }, 'pedido') : null) })), 'lista', 'Nenhum lançamento em Outros.', 'Nenhum lançamento corresponde ao filtro.')) : null,
    filtravel('orcamento', 'Buscar categoria', [['', 'Todas'], ['ok', 'Dentro do previsto'], ['estourou', 'Acima do previsto'], ['sem', 'Sem orçamento']], linhas, 'lista', 'Nenhum orçamento definido para este mês.', 'Nenhuma categoria neste filtro.'));
}
// "Este mês R$ 0,00 · 0 compras" com compras no Histórico confundia: diz quantas foram e por que não há economia.
function textoDaEconomia(e) {
  const n = e.comprasMes || 0, itens = e.itensMes || 0;
  if (!n) return 'Nenhuma compra registrada este mês. Economia só é calculada para compra cujo preço pago foi confirmado e tem preço anterior do mesmo anúncio/medida (mediana de 90 dias); preço anunciado não conta.';
  const quantas = quantidade(n, 'compra', 'compras') + ' este mês' + (itens > n ? ', com ' + itens + ' itens' : '');
  if (!e.quantidade) return quantas + '; nenhuma tinha preço pago confirmado com base anterior comparável, então a economia continua não calculável (não é R$ 0 de resultado).';
  return quantas + '. Economia calculada só para compras com preço pago confirmado e base anterior do mesmo anúncio/medida (mediana de 90 dias).';
}

function economiaDaCasa(d) {
  const x = d.dia || {}, e = x.economia || { eventos: [], total: 0, quantidade: 0, comprasMes: 0 };
  const temBase = (e.quantidade || 0) > 0;
  const linhas = (e.eventos || []).map((ev) => ({
    termo: String(ev.item || ''), tipo: 'evento',
    no: el('article', { class: 'item' }, el('strong', {}, ev.item || 'Item'),
      el('p', { class: 'suave' }, 'Economia de ' + reais((ev.economia || 0) / 100) + ' — pagou ' + reais((ev.preco || 0) / 100) + ' em vez de ' + reais((ev.usual || 0) / 100) + (ev.loja ? ' · ' + ev.loja : ''))),
  }));
  return secao('economia', 'Economia das compras',
    fonteLeitura('histórico de preços do mesmo anúncio (mediana de 90 dias)', x.lidoEm),
    el('div', { class: 'resumo-areas' },
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Este mês'), el('strong', { class: 'indicador-valor' }, temBase ? reais((e.total || 0) / 100) : 'Economia ainda não calculável'), el('span', { class: 'suave' }, quantidade(e.comprasMes ?? e.quantidade ?? 0, 'compra', 'compras'))),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Cobertura'), el('strong', { class: 'indicador-valor' }, (e.quantidade || 0) + ' de ' + (e.comprasMes || 0)), el('span', { class: 'suave' }, temBase ? 'compras com base anterior para comparar' : 'compras com base anterior para comparar'))),
    temBase ? null : etiqueta('Sem base de comparação', 'neutro'),
    el('p', { class: 'suave' }, textoDaEconomia(e)),
    el('p', { class: 'suave' }, 'Critério: compra cujo preço pago foi confirmado, no período deste mês, comparada à mediana de 90 dias do mesmo anúncio/medida; frete/condição só quando registrados. O Histórico NF (itens de nota, ' + ((d.maisCompra || []).length) + ' produto(s) nos últimos 90 dias) é outro universo e não é somado a estas compras.'),
    filtravel('economia', 'Buscar item economizado', [['', 'Todos']], linhas, 'lista', 'Nenhum evento de economia registrado.', 'Nenhum resultado.'));
}

function recorrenciaDaCasa(d) {
  const x = d.dia || {}, r = x.recorrencia || { configuradas: [], sugestoes: [] }, estoque = x.estoque || [];
  if (r.falhou) return secao('recorrencia', 'Compras recorrentes', falhaDaFonte('as recorrências', r.motivo));
  const nome = campo('rec-nome', 'select', { 'aria-label': 'Produto já cadastrado no estoque' });
  nome.append(el('option', { value: '' }, 'Escolha um produto do estoque'));
  const configuradas = r.configuradas || [];
  const nomes = [...new Set([...estoque.map((e) => e.nome), ...configuradas.map((c) => c.nome)])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  for (const n of nomes) {
    const e = estoque.find((x2) => chaveProduto(x2.nome) === chaveProduto(n));
    const medida = e && e.qtdPacote != null ? ' · ' + String(e.qtdPacote).replace('.', ',') + ' ' + (e.unPacote || 'un') : e && e.marca ? ' · ' + e.marca : '';
    nome.append(el('option', { value: n }, n + medida));
  }
  nome.value = rascunhos.get('rec-nome') ?? (configuradas[0]?.nome || '');
  const qtd = campoCasa('rec-qtd', { type: 'number', min: '0.001', step: 'any', placeholder: 'Ex.: 2' });
  const minimo = campoCasa('rec-minimo', { type: 'number', min: '0', step: '1', placeholder: 'Ex.: 1' });
  const dias = campoCasa('rec-dias', { type: 'number', min: '1', step: '1', placeholder: 'Ex.: 15' });
  const proxima = campoCasa('rec-prox', { type: 'date' });
  const loja = campoCasa('rec-loja', { type: 'text', maxlength: 30, placeholder: 'Texto livre, opcional' });
  const rotuloQtd = el('span', {}, 'Quantidade'), rotuloMin = el('span', {}, 'Mínimo no estoque');
  const ajudaRec = el('p', { class: 'suave' }, 'Quantidade e mínimo contados em unidades do estoque.');
  const preencher = () => {
    const e = estoque.find((x2) => chaveProduto(x2.nome) === chaveProduto(nome.value));
    const c = configuradas.find((x2) => chaveProduto(x2.nome) === chaveProduto(nome.value));
    const temPacote = e && e.qtdPacote != null && Number(e.qtdPacote) > 0;
    const pacoteTxt = temPacote ? String(e.qtdPacote).replace('.', ',') + ' ' + (e.unPacote || 'un') : '';
    const emPacotes = temPacote && String(e.unPacote || 'un').toLowerCase() !== 'un';
    const unidade = emPacotes ? 'pacotes de ' + pacoteTxt : (temPacote ? 'unidades do estoque' : ((e?.unPacote || 'un') === 'un' ? 'unidades do estoque' : (e?.unPacote || 'unidade')));
    rotuloQtd.textContent = emPacotes ? 'Quantidade de pacotes de ' + pacoteTxt : 'Quantidade (' + (unidade === 'un' ? 'unidades' : unidade) + ')';
    rotuloMin.textContent = 'Mínimo no estoque (' + (emPacotes ? 'pacotes de ' + pacoteTxt : (unidade === 'un' ? 'unidades' : unidade)) + ')';
    ajudaRec.textContent = temPacote ? '1 pacote = ' + pacoteTxt + ' · quantidade e mínimo contados em ' + (emPacotes ? 'pacotes do estoque' : 'unidades do estoque') + '.' : 'Quantidade e mínimo contados em unidades do estoque.';
    if (e) {
      if (!rascunhos.has('rec-qtd')) qtd.value = String(c?.qtd ?? (Number(e.minimo) > 1 ? e.minimo : 1));
      if (!rascunhos.has('rec-minimo')) minimo.value = String(c?.minimo ?? e.minimo ?? 1);
      if (!rascunhos.has('rec-dias')) dias.value = String(c?.aCadaDias ?? 15);
      if (!rascunhos.has('rec-prox')) proxima.value = c?.proximaEm || '';
      if (!rascunhos.has('rec-loja')) loja.value = c?.loja || '';
    }
  };
  nome.addEventListener('input', preencher);
  if (nome.value) preencher();
  const form = el('div', {}, formularioCasa('rec-config', 'Salvar recorrência',
    () => (nome.value.trim() ? { acao: 'recorrenciaConfigurar', nome: nome.value.trim(), qtd: Number(qtd.value) || 1, minimo: minimo.value === '' ? undefined : Number(minimo.value), aCadaDias: Number(dias.value) || 15, proximaEm: proxima.value || null, loja: loja.value.trim() } : null),
    ['Produto do estoque', nome], [rotuloQtd, qtd], [rotuloMin, minimo], ['A cada quantos dias (intervalo)', dias], ['Próxima reposição (primeira data)', proxima], ['Loja preferencial (texto livre; não garante disponibilidade nem vira fonte fora dos apps)', loja]), ajudaRec);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const cardsConfig = configuradas.map((c) => {
    const atrasada = c.ativo !== false && c.proximaEm && c.proximaEm <= hoje;
    return {
      termo: c.nome, tipo: c.ativo === false ? 'pausada' : 'ativa',
      no: el('article', { class: 'item' }, el('strong', {}, c.nome), etiqueta(c.ativo === false ? 'Pausada' : 'Ativa', c.ativo === false ? 'neutro' : 'bom'),
        atrasada ? etiqueta('Reposição sugerida para ' + diaMes(c.proximaEm), 'atencao') : null,
        el('p', { class: 'suave' }, (c.qtd || 1) + ' a cada ' + (c.aCadaDias || '?') + ' dias' + (c.proximaEm ? ' · próxima compra prevista ' + diaMes(c.proximaEm) + '/' + c.proximaEm.slice(0, 4) : ' · sem data definida') + (c.loja ? ' · loja preferencial: ' + c.loja + ' (texto, sem garantia)' : '') + (c.minimo != null ? ' · mínimo ' + c.minimo : '')),
        el('div', { class: 'botoes' },
          botao(c.ativo === false ? 'Retomar' : 'Pausar', { acao: 'recorrenciaPausar', nome: c.nome, ativo: c.ativo === false }, { classe: 'leve', rotuloLongo: (c.ativo === false ? 'Retomar' : 'Pausar') + ' a recorrência de ' + c.nome }))),
    };
  });
  const sugestoes = (r.sugestoes || []).map((s) => ({
    termo: s.item, tipo: 'sugestao',
    no: el('article', { class: 'item' }, el('strong', {}, s.item),
      el('p', { class: 'suave' }, 'Repor ' + (s.qtd || 1) + (s.loja ? ' · ' + s.loja : '') + (s.proximaEm ? ' · previsto para ' + diaMes(s.proximaEm) : '') + (s.embalagem > 1 ? ' · ' + s.embalagem + ' embalagens' : ''))),
  }));
  const vazioRec = el('div', { class: 'casa-vazio' }, el('p', {}, 'Nenhuma compra recorrente configurada.'), atalho('casa/estoque', 'Escolher produto na Lista e estoque', 'bt'));
  return secao('recorrencia', 'Compras recorrentes',
    fonteLeitura(r.fonte, r.atualizadoEm),
    nomes.length ? dobra('rec-nova', 'Configurar recorrência', form) : el('div', { class: 'casa-vazio' }, el('p', {}, 'Cadastre um produto na Lista e estoque para criar uma compra recorrente.'), atalho('casa/estoque', 'Ir para Lista e estoque', 'bt')),
    filtravel('recorrencia', 'Buscar produto', [['', 'Todas'], ['ativa', 'Ativas'], ['pausada', 'Pausadas'], ['sugestao', 'Sugestões de reposição']], [...cardsConfig, ...sugestoes], 'lista', vazioRec, 'Nenhum item neste filtro.'));
}
const campoCasa = (chave, atributos) => campo(chave, 'input', { autocomplete: 'off', ...atributos });
// UX56: todo número da Casa vem pronto do backend (contagem-casa.js, em d.dia.contagens); aqui só se lê. Sem ele (payload antigo em cache): "—".
const contagensDe = (x) => (x && x.contagens && x.contagens.emFalta && x.contagens.precos && x.contagens.ofertas ? x.contagens : null);
// O predicado vem do backend (contagem-casa.js emFalta, em e.emFalta); payload antigo em cache cai na lista de estados.
const estoqueEmFalta = (e) => (typeof e.emFalta === 'boolean' ? e.emFalta : e.estado === 'acabou' || e.estado === 'acabando' || e.estado === 'pouco');
const etiqueta = (texto, tom) => el('span', { class: 'etiqueta ' + tom }, texto);
function estadoDoEstoque(e) {
  if (e.estado === 'acabou') return etiqueta('Acabou', 'atencao');
  if (estoqueEmFalta(e)) return etiqueta('Acabando', 'atencao');
  return etiqueta(e.estado === 'tem' ? 'Em estoque' : 'Sem situação', e.estado === 'tem' ? 'bom' : 'neutro');
}

function novaEntradaEstoque(chave = 'novo-item', inicial = 'tem') {
  const nome = campoCasa(chave, { placeholder: 'Ex.: arroz', required: true, maxlength: 60 });
  const marca = campoCasa(chave + '-marca', { placeholder: 'Ex.: Tio João (opcional)', maxlength: 40 });
  const qtdPacote = campoCasa(chave + '-qtd-pacote', { placeholder: 'Ex.: 1 (deixe vazio se não souber)', inputmode: 'decimal', maxlength: 12 });
  const un = campo(chave + '-un', 'select', { 'aria-label': 'Unidade do pacote' });
  un.append(...[['un', 'Unidade'], ['g', 'Grama'], ['kg', 'Quilo'], ['ml', 'Mililitro'], ['l', 'Litro']].map(([k, r]) => el('option', { value: k }, r)));
  const estado = campo(chave + '-estado', 'select');
  estado.append(...[['tem', 'Em estoque'], ['acabando', 'Acabando'], ['acabou', 'Acabou']].map(([k, r]) => el('option', { value: k }, r)));
  estado.value = rascunhos.get(chave + '-estado') || inicial;
  const disponivel = campoCasa(chave + '-disponivel', { placeholder: 'Vazio = não informada (diferente de 0)', inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}' });
  const minimo = campoCasa(chave + '-minimo', { placeholder: 'Ex.: 1', inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}' });
  return formularioCasa(chave, 'Adicionar', () => nome.value.trim() && {
    acao: 'estoqueNovo', nome: nome.value.trim(), estado: estado.value,
    ...(marca.value.trim() ? { marca: marca.value.trim() } : {}),
    ...(qtdPacote.value.trim() ? { qtd: qtdPacote.value.trim(), un: un.value } : {}),
    ...(disponivel.value.trim() !== '' ? { disponivel: disponivel.value.trim() } : { disponivel: '' }),
    ...(minimo.value.trim() !== '' ? { minimo: minimo.value.trim() } : {}),
  }, ['Nome do item', nome], ['Marca (opcional)', marca], ['Tamanho do pacote (opcional)', qtdPacote], ['Unidade do pacote', un],
  ['Situação inicial', estado], ['Quantidade disponível (unidades; vazio = não informada)', disponivel], ['Mínimo desejado', minimo]);
}
function botaoBuscarCasa(nome) {
  return botao('Buscar preço online', { acao: 'procurarNome', nome }, { depois: '#casa/precos', rotuloLongo: 'Buscar preço de ' + nome,
    aoDar: () => { rascunhos.set('precos-busca', nome); rascunhos.delete('precos-filtro'); } });
}
function abrirOfertasDoItem(nome, n) {
  return el('a', { href: '#casa/ofertas', class: 'bt', onclick: (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    rascunhos.set('ofertas-busca', nome);
    rascunhos.delete('ofertas-filtro'); rascunhos.set('ofertas-necessidade', ''); rascunhos.set('ofertas-pagina', '1');
  } }, quantidade(n, 'oferta local', 'ofertas locais'));
}

// A fonte é uma só: o estoque. Lista de compras, Estoque e Preços online
// mostram os mesmos produtos e editam o mesmo item.
const ordemDoEstoque = (e) => e.estado === 'acabou' ? 0 : estoqueEmFalta(e) ? 1 : e.estado === 'tem' ? 2 : 3;
const ordemDaCasa = (a, b) => ordemDoEstoque(a) - ordemDoEstoque(b) || a.nome.localeCompare(b.nome, 'pt-BR');

/** Os três estados com um toque: os mesmos botões nas três telas da Casa. */
function botoesSituacao(e) {
  const nome = maiuscula(e.nome);
  return el('div', { class: 'tres', role: 'group', 'aria-label': 'Estoque de ' + nome },
    ESTADOS_ESTOQUE.map(([k, r, c]) => botao(k === 'tem' ? 'Tem' : r, { acao: 'estoque', nome: e.nome, estado: k }, {
      classe: c, extra: { 'aria-pressed': String(e.estado === k) },
    })));
}

/** Quantidade e remover: as mesmas ações mudam o mesmo estoque em qualquer aba. */
function controlesDeEstoque(e, chave) {
  const nome = maiuscula(e.nome);
  const qtd = campoCasa(chave + '-qtd', { value: e.qtd ?? '', placeholder: 'Vazio = não informada (diferente de 0)', inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}' });
  const minimo = campoCasa(chave + '-minimo', { value: e.minimo ?? 1, inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}', placeholder: 'Ex.: 1' });
  return {
    quantidade: formularioCasa(chave + '-qtd', 'Salvar', () => qtd.reportValidity() && minimo.reportValidity()
      ? { acao: 'estoqueQtd', nome: e.nome, disponivel: qtd.value, minimo: minimo.value } : null,
      ['Quantidade disponível (unidades; vazio = não informada)', qtd], ['Mínimo desejado (unidades)', minimo]),
    remover: botao('Remover item', { acao: 'estoqueTirar', nome: e.nome }, { classe: 'leve', pergunta: 'Remover ' + nome + ' do estoque?', rotuloLongo: 'Remover ' + nome }),
  };
}

/** O mesmo produto do estoque: cartão na Lista e no Estoque, linha compacta em Preços. */
function itemDoEstoque(e, chave, { ofertas = 0, jaComprei = false, compacto = false, precos = [], listaPrecos = [] } = {}) {
  const nome = maiuscula(e.nome);
  const { quantidade, remover } = controlesDeEstoque(e, chave);
  const buscar = botaoBuscarCasa(e.nome);
  const vigia = precos.find((p) => p.origem !== 'link' && chaveProduto(p.nome) === chaveProduto(e.nome));
  const cotacao = listaPrecos.find((p) => chaveProduto(p.nome) === chaveProduto(e.nome));
  const naLista = cotacao && cotacao.preco != null ? cotacao : null;
  // A ficha canônica vem do servidor: estoque explícito primeiro, vigia só completa campo vazio.
  const marca = e.marca || vigia?.marca || naLista?.marca || '';
  const qtdPacote = e.qtdPacote ?? (vigia && vigia.qtd != null ? vigia.qtd : null);
  const unPacote = e.unPacote || vigia?.un || '';
  const temPacote = qtdPacote != null && Number(qtdPacote) > 0 && !!unPacote;
  // Editar produto nas três telas grava na lista única; a vigia de preço do mesmo nome acompanha.
  // Uma ação só por item para definir pacote e quantidade (fonte única: e.definirPacoteQtd, calculado no backend).
  // f04/UX57: os tamanhos já vistos nos anúncios (e.embalagemOpcoes, do backend) vêm junto, nesta mesma ação; o cartão de preço só aponta para cá.
  const opcoesPacote = (e.embalagemOpcoes || []).length ? el('div', { class: 'casa-embalagem-opcoes' },
    el('p', { class: 'suave' }, 'Tamanho do pacote a confirmar. Toque no tamanho certo:'),
    el('div', { class: 'botoes' }, e.embalagemOpcoes.map((o) => botao(o.rotulo, { acao: 'embalagemConfirmar', nome: e.nome, qtd: o.qtd, un: o.un }, { rotuloLongo: 'O pacote de ' + e.nome + ' é de ' + o.rotulo })))) : null;
  const editar = dobra(chave + '-editar', e.definirPacoteQtd === true ? 'Definir pacote e quantidade' : 'Editar produto', opcoesPacote, editarProdutoForm({
    id: vigia && vigia.id, nomeAtual: e.nome, nome: e.nome, marca, qtd: temPacote ? qtdPacote : null, un: temPacote ? unPacote : '',
  }, chave + '-editar'));
  const embalagem = temPacote ? String(qtdPacote).replace('.', ',') + ' ' + unPacote : 'não informado';
  const tamanho = [marca, 'Embalagem: ' + embalagem].filter(Boolean).join(' · ');
  const conflitos = Array.isArray(e.conflitos) && e.conflitos.length
    ? el('p', { class: 'aviso', role: 'status' }, 'Conflito de cadastro: ' + e.conflitos.map((c) => c.campo === 'marca'
      ? 'marca no estoque (' + c.estoque + ') difere da vigia (' + c.vigia + ')' : c.campo === 'pacote'
        ? 'tamanho do pacote difere entre estoque e vigia' : 'há mais de um acompanhamento com este nome').join(' · ') + '. Corrija em Editar produto.')
    : null;
  const precoConhecido = conflitos || (naLista ? el('p', { class: 'suave casa-item-preco' }, (naLista.estadoCotacao === 'anterior' ? 'Preço anterior: ' : naLista.kit || naLista.estadoCotacao === 'kit' ? 'Preço do kit — conferir: ' : 'Preço confirmado: '), el('strong', {}, reais(naLista.preco)),
    ' · ' + [nomeLoja(naLista.loja), naLista.precoReferencia, naLista.frete === 0 ? 'frete grátis' : null].filter(Boolean).join(' · '),
    naLista.quando ? ' · leitura ' + quandoLeitura(naLista.quando) : '', naLista.legado ? ' · leitura antiga, ainda sem nova conferência' : null)
    : cotacao?.situacao ? el('p', { class: 'suave casa-item-preco' }, cotacao.situacao, cotacao.motivo ? ' (' + cotacao.motivo + ')' : '') : null);
  const falta = estoqueEmFalta(e);
  const abrirPrecos = (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    rascunhos.set('precos-busca', e.nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1');
  };
  const verPrecos = cotacao ? el('a', { href: '#casa/precos', class: 'bt', onclick: abrirPrecos }, 'Ver preços')
    : el('a', { href: '#casa/precos', class: 'bt', onclick: abrirPrecos }, 'Ver preços');
  const principal = falta
    ? (ofertas ? (() => { const a = abrirOfertasDoItem(e.nome, ofertas); a.textContent = 'Ver onde comprar'; a.classList.add('on'); return a; })() : verPrecos)
    : botao('Buscar preço online', { acao: 'procurarNome', nome: e.nome }, { classe: 'on', depois: '#casa/precos', rotuloLongo: 'Buscar preço de ' + nome,
      aoDar: () => { rascunhos.set('precos-busca', e.nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1'); } });
  const secundarias = el('div', { class: 'botoes' },
    !falta ? verPrecos : null,
    naLista?.link ? linkExterno(naLista.link, ['anuncio', 'produto'].includes(naLista.linkTipo) ? 'Ver anúncio' : 'Ver busca na loja', 'bt') : null);
  const emPacotes = temPacote && String(unPacote).toLowerCase() !== 'un';
  const unidadeContagem = emPacotes ? 'pacote(s) de ' + embalagem : 'unidade(s) do estoque';
  // Marcado em falta (acabou, acabando ou pouco) sem número é "sem contagem", diferente de zero contado. A contagem vem do backend.
  const faltaSemContagem = falta && (e.contagem ? e.contagem === 'sem_contagem' : e.qtd == null);
  const info = el('div', {},
    el('div', { class: 'linha casa-estoque-topo' }, el('h3', { class: 'nome' }, nome), estadoDoEstoque(e)),
    tamanho ? el('p', { class: 'suave' }, tamanho) : null,
    (e.validade || e.recorrente || e.essencial) ? el('p', { class: 'suave' }, [e.validade ? 'Validade ' + diaMes(e.validade) + '/' + e.validade.slice(0, 4) : '', e.recorrente ? 'compra recorrente' : '', e.essencial ? 'essencial' : ''].filter(Boolean).join(' · ')) : null,
    el('p', { class: 'suave' }, e.qtd != null
      ? 'Quantidade disponível: ' + e.qtd + ' ' + unidadeContagem + ' · mínimo: ' + e.minimo + ' ' + unidadeContagem + (e.qtd < e.minimo ? ' · comprar: ' + (e.minimo - e.qtd) : '')
      : 'Quantidade disponível: não informada (diferente de zero)' + (faltaSemContagem ? ' · marcado em falta, sem contagem' : '') + ' · mínimo: ' + e.minimo + ' · quantidade a comprar não calculável' + (temPacote ? '' : ' · edite quantidade e pacote para calcular')),
    precoConhecido,
    botoesSituacao(e));
  const marcarComprado = botao('Já comprei', { acao: 'estoque', nome: e.nome, estado: 'tem' }, { classe: 'leve', rotuloLongo: 'Já comprei ' + nome });
  const buscarNoDetalhe = falta ? buscar : null;
  if (compacto) return el('article', { class: 'item' }, info, principal, secundarias, quantidade, el('div', { class: 'botoes' }, remover), editar);
  return el('article', { class: 'cartao casa-estoque-item' }, info,
    el('div', { class: 'botoes botoes-principais' }, principal),
    secundarias,
    dobra('gerir-estoque-' + chave, 'Quantidade e opções', quantidade,
      el('div', { class: 'botoes' }, ...(falta ? [marcarComprado, buscarNoDetalhe] : []), remover)), editar);
}

/** Estoque e lista de compras na mesma tela: os cartões de cima filtram. */
function estoqueDaCasa(estoque, precos = [], locais = [], listaPrecos = [], contagens = null) {
  const novo = novaEntradaEstoque();
  const opcoes = [['', 'Todas as situações'], ['repor', 'Para repor'], ['acabou', 'Em falta'], ['acabando', 'Acabando'], ['tem', 'Em estoque'], ['sem', 'Sem situação']];
  const linhas = [...estoque].sort(ordemDaCasa).map((e) => ({ termo: [e.nome, e.marca].filter(Boolean).join(' '),
    tipo: [e.estado === 'pouco' ? 'acabando' : e.estado || 'sem', estoqueEmFalta(e) ? 'repor' : ''],
    no: itemDoEstoque(e, 'estoque-' + e.nome, { precos, listaPrecos, jaComprei: estoqueEmFalta(e),
      ofertas: estoqueEmFalta(e) ? locais.filter((o) => Array.isArray(o.itens) && o.itens.includes(e.nome)).length : 0 }) }));
  const faltam = contagens ? contagens.emFalta.acabou : null, acabando = contagens ? contagens.emFalta.acabando + contagens.emFalta.pouco : null;
  const cartao = (filtro, titulo, n, detalhe) => el('button', { type: 'button', class: 'resumo-area', 'data-foco': 'estoque-cartao-' + (filtro || 'todos'),
    'aria-pressed': String((rascunhos.get('estoque-filtro') || '') === filtro),
    // a tela só se redesenha quando os dados mudam: o cartão aplica o filtro direto no seletor da lista
    onclick: (ev) => {
      rascunhos.set('estoque-filtro', filtro); rascunhos.set('estoque-pagina', '1');
      const sel = document.querySelector('[data-foco="estoque-filtro"]');
      if (sel) { sel.value = filtro; sel.dispatchEvent(new Event('input')); }
      for (const b of ev.currentTarget.parentNode.querySelectorAll('button.resumo-area')) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
    } },
    el('span', { class: 'suave' }, titulo), el('strong', { class: 'indicador-valor' }, n == null ? '—' : quantidade(n, 'item', 'itens')), el('span', { class: 'suave' }, detalhe));
  return secao('estoque', 'Lista e estoque',
    el('p', { class: 'suave' }, 'O que falta repor, a situação de cada item, a medida cadastrada e o preço conhecido.'),
    el('div', { class: 'resumo-areas resumo-reposicao' },
      cartao('acabou', 'Em falta', faltam, 'Comprar primeiro'),
      cartao('acabando', 'Acabando', acabando, 'Próxima compra'),
      cartao('', 'Tudo', contagens ? contagens.emFalta.universoTotal : null, 'Ver o estoque inteiro')),
    estoque.length ? el('div', { class: 'acao-secao' }, dobra('adicionar-estoque', 'Adicionar item', novo)) : novo,
    filtravel('estoque', 'Buscar no estoque', opcoes, linhas, 'grade-estoque', 'Os itens cadastrados aparecem aqui.', 'Nenhum item neste filtro.'));
}
function avisosDeCasa(d) {
  const a = d.avisos?.find((o) => o.chave === 'mercado');
  if (!a) return null;
  return el('div', { class: 'casa-avisos' }, etiqueta(a.ligado ? 'Avisos de mercado ligados' : 'Avisos de mercado desligados', a.ligado ? 'bom' : 'neutro'),
    atalho('robo/preferencias', 'Ajustar avisos', 'bt'));
}

// ---------- Casa: faturas e pedidos das contas de casa ----------
const SITUACAO_FATURA = {
  nao_chegou: ['Ainda não chegou', 'neutro'],
  pedido_enviado: ['Pedido enviado', 'info'],
  falhou_envio: ['O pedido falhou', 'atencao'],
  recebida: ['Chegou, não foi paga', 'atencao'],
  conciliada: ['Na conta do mês', 'bom'],
  sem_fatura: ['Sem fatura em aberto', 'neutro'],
};
/** Quando o pedido saiu: "hoje às 09:12" ou "em 12/12/2026 às 09:12". */
const quandoFatura = (em) => {
  const d = new Date(Number(em));
  if (!Number.isFinite(d.getTime())) return '';
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? 'hoje às ' + hora : 'em ' + d.toLocaleDateString('pt-BR') + ' às ' + hora;
};
function estadoDaFatura(f) {
  if (f.pago) return ['Paga', 'bom'];
  if (f.situacao === 'conciliada') return ['Na conta do mês', 'bom'];
  return SITUACAO_FATURA[f.situacao] || ['Em andamento', 'neutro'];
}
function textoDaFatura(f) {
  if (f.pago) return 'A conta do mês está marcada como paga.';
  if (f.situacao === 'conciliada') return 'A fatura já está ligada a uma conta do mês. Isso não é pagamento: marque a conta como paga quando pagar.';
  if (f.situacao === 'recebida') {
    const c = f.chegou;
    return 'A fatura chegou' + (c ? ' (' + reais(c.valor || 0) + ', vence ' + (c.venc ? diaMes(c.venc) : 'sem data') + ')' : '') + ', mas ainda não está em Contas e não foi paga.';
  }
  if (f.situacao === 'falhou_envio') return (f.detalhe || 'O pedido não saiu.') + ' A conta continua em aberto.';
  if (f.situacao === 'sem_fatura') return (f.detalhe || 'A empresa informou que não há conta em aberto.') + ' Confira em Dinheiro › Contas se o valor ainda vale.';
  if (f.situacao === 'pedido_enviado') return 'Pedi ' + (f.canal === 'chat' ? 'no chat' : 'no WhatsApp') + ' da ' + f.empresa + (f.pedidoEm ? ' ' + quandoFatura(f.pedidoEm) : '') + '.' + (f.vence ? ' Vence perto do dia ' + diaMes(f.vence) + '.' : '') + ' Aviso quando chegar' + (f.rotina ? '; se não vier, tento de novo amanhã' : '') + '.';
  return (f.semContato ? 'Ainda não sei o WhatsApp da ' + f.empresa + '.' : 'A conta deste mês ainda não chegou.') + (f.vence ? ' Vence perto do dia ' + diaMes(f.vence) + '. Posso pedir agora.' : '');
}
/** Pedido que ainda dá para fazer: o mesmo texto e as mesmas ações da tela Hoje do WhatsApp. */
function cartaoPedido(f) {
  const [selo, tom] = estadoDaFatura(f), acoes = [];
  if (f.situacao === 'falhou_envio') acoes.push(botao('Tentar de novo', { acao: 'pedirConta', nome: f.conta }, { classe: 'on', rotuloLongo: 'Tentar de novo: conta de ' + f.conta }));
  else if (f.situacao === 'nao_chegou') acoes.push(botao('Pedir agora', { acao: 'pedirConta', nome: f.conta }, { classe: 'on', rotuloLongo: 'Pedir agora: conta de ' + f.conta }));
  else if (f.situacao === 'sem_fatura') acoes.push(atalho('dinheiro/contas', 'Ver contas', 'bt'));
  acoes.push(botao('Não pedir', { acao: 'naoPedirConta', nome: f.conta }, { rotuloLongo: 'Não pedir a conta de ' + f.conta + ' este mês' }));
  return el('div', { class: 'item' },
    el('div', { class: 'linha' }, el('div', {}, el('span', { class: 'nome' }, 'Conta de ' + f.conta), el('div', { class: 'suave' }, f.empresa)), etiqueta(selo, tom)),
    el('div', { class: 'suave' }, textoDaFatura(f)),
    f.falhaEm ? el('div', { class: 'suave' }, 'Última tentativa ' + quandoFatura(f.falhaEm) + '.') : null,
    el('div', { class: 'botoes' }, acoes));
}
function linhaFatura(f) {
  const [selo, tom] = estadoDaFatura(f);
  const valores = [f.vence ? 'Vence ' + diaMes(f.vence) : '', f.valorConta != null ? 'Valor ' + reais(f.valorConta || 0) : '',
    f.previstoConta != null && f.previstoConta !== f.valorConta ? 'antes ' + reais(f.previstoConta || 0) : '',
    f.chegou ? 'fatura de ' + reais(f.chegou.valor || 0) : ''].filter(Boolean).join(' · ');
  return el('div', { class: 'item' },
    el('div', { class: 'linha' }, el('div', {}, el('span', { class: 'nome' }, 'Conta de ' + f.conta), el('div', { class: 'suave' }, f.empresa)), etiqueta(selo, tom)),
    el('div', { class: 'suave' }, textoDaFatura(f)),
    valores ? el('div', { class: 'suave' }, valores) : null);
}
function faturasDaCasa(casa) {
  if (!casa) return secao('faturas', 'Faturas da casa', vazio('A lista das contas de casa ainda não chegou do robô. Atualize a página em instantes.'));
  const faturas = casa.faturas || [], faltando = casa.faltando || [], recebidas = casa.recebidas || [];
  if (!faturas.length && !faltando.length && !recebidas.length) return secao('faturas', 'Faturas da casa', vazio('Nenhuma conta de casa configurada ainda.'));
  const o = [el('p', { class: 'suave' }, 'Cada conta de casa tem um pedido. Conta recebida ainda não é pagamento: ela só entra em Dinheiro › Contas quando você confirmar. Conta conciliada não vira pendência.')];
  o.push(el('h3', { class: 'casa-titulo' }, 'Pedidos em andamento', el('span', { class: 'suave' }, faltando.length)));
  o.push(faltando.length ? lista(faltando.map(cartaoPedido)) : el('p', { class: 'suave' }, 'Nenhuma conta esperando pedido agora.'));
  if (recebidas.length) {
    o.push(el('h3', { class: 'casa-titulo' }, 'Chegaram e ainda não foram pagas', el('span', { class: 'suave' }, recebidas.length)));
    o.push(lista(recebidas.map((f) => el('div', { class: 'item' },
      el('div', { class: 'linha' }, el('div', {}, el('span', { class: 'nome' }, 'Conta de ' + f.conta), el('div', { class: 'suave' }, f.empresa)), el('span', { class: 'valor' }, reais(f.valor || 0))),
      el('div', { class: 'suave' }, 'Vence ' + (f.venc ? diaMes(f.venc) : 'sem data') + (f.competencia ? ' · competência ' + f.competencia.slice(5, 7) + '/' + f.competencia.slice(0, 4) : '') + '.'),
      el('div', { class: 'suave' }, 'A fatura chegou, mas ainda não está em Contas e não foi paga.'),
      el('div', { class: 'botoes' }, atalho('dinheiro/contas', 'Ver contas', 'bt'))))));
  }
  if (faturas.length) {
    o.push(dobra('todas-faturas', 'Todas as contas da casa (' + faturas.length + ')',
      el('p', { class: 'suave' }, 'O estado de cada conta neste mês. As ações ficam na lista de pedidos acima.'),
      lista(faturas.map(linhaFatura))));
  }
  return secao('faturas', 'Faturas da casa', ...o);
}

function painelBemEstar(d) {
  const b=d.bemEstar, mostra=v=>numeroDisponivel(v)?v.toLocaleString('pt-BR'):'Não disponível';
  return secao('bem-estar','Bem-estar hoje',
    !b?vazio('O módulo de bem-estar não retornou dados.'):el('div',{class:'resumo-areas'},
      el('div',{class:'cartao'},el('p',{class:'suave'},'Água registrada'),el('strong',{class:'g'},mostra(b.aguaMl)+(numeroDisponivel(b.aguaMl)?' ml':'')),b.metaAguaMl>0?el('p',{class:'suave'},'Meta '+mostra(b.metaAguaMl)+' ml'):null,
        b.metaAguaMl>0&&numeroDisponivel(b.aguaMl)?el('meter',{min:0,max:b.metaAguaMl,value:Math.min(b.aguaMl,b.metaAguaMl),'aria-label':'Água registrada em relação à meta'}):null),
      el('div',{class:'cartao'},el('p',{class:'suave'},'Calorias registradas (estimativa)'),el('strong',{class:'g'},mostra(b.kcal)+(numeroDisponivel(b.kcal)?' kcal':'')),b.metaKcal>0?el('p',{class:'suave'},'Meta '+mostra(b.metaKcal)+' kcal'):null,
        el('p',{class:'suave'},mostra(b.refeicoes)+' refeições registradas'))),
    el('p',{class:'suave'},'Mostra somente os registros feitos pelo assistente; não é uma medição completa da ingestão do dia. Registre refeições e água no WhatsApp.'));
}
/** Entregas e encomendas: a lista pronta do backend (uma linha por pedido, sem reagregar), com origem e evidência de cada situação. */
function entregasDaCasa(d, id = '') {
  const u = d.dia?.entregas || {};
  const todas = u.lista || [];
  const filtradas = id ? todas.filter((e) => String(e.id) === String(id) || String(e.pedido) === String(id) || String(e.numero) === String(id)) : todas;
  const ORIGEM_ENTREGA = { gmail: 'Confirmação por e-mail', comprovante: 'Comprovante informado', manual: 'Anotado por você', correios: 'Código dos Correios', app: 'Leitura do app' };
  const ETAPA_ENTREGA = { desconhecida: ['Situação desconhecida', 'neutro'], pago: ['Pagamento confirmado', 'info'],
    separando: ['Em separação', 'info'], enviado: ['Enviado', 'info'], entregue: ['Entregue', 'bom'], devolucao: ['Em devolução', 'atencao'],
    reembolsado: ['Reembolsado', 'bom'], cancelado: ['Cancelado', 'neutro'], aguardando_pagamento: ['Aguardando pagamento', 'atencao'] };
  const PAGAMENTO_ENTREGA = { aprovado: 'confirmado', recusado: 'recusado', pendente: 'indefinido', reembolsado: 'reembolsado' };
  const cartao = (e) => {
    const [status, tomEtapa] = e.etapa === 'lido_no_app' ? [e.situacao || 'Lido no app', 'info']
      : ETAPA_ENTREGA[e.etapa] || [String(e.etapa || 'sem informação').replace(/_/g, ' '), 'neutro'];
    const tom = e.atrasoDias > 0 ? 'atencao' : tomEtapa;
    const quando = e.pedidoEm ? 'pedido em ' + diaMesDe(e.pedidoEm) : e.em ? 'lido em ' + quandoLeitura(e.em) : e.desde ? 'desde ' + diaMes(e.desde) : null;
    const origens = (e.origens?.length ? e.origens : [e.origem]).map((o) => ORIGEM_ENTREGA[o]).filter(Boolean).join(' + ');
    const itens = [e.numero ? 'nº ' + e.numero : null, e.rastreio ? 'rastreio ' + e.rastreio : null, quando].filter(Boolean).join(' · ');
    const prazos = [e.prazo ? 'previsão ' + diaMes(e.prazo) : 'prazo não informado', e.atrasoDias > 0 ? e.atrasoDias + (e.atrasoDias === 1 ? ' dia de atraso' : ' dias de atraso') : null,
      e.pagamento ? 'pagamento ' + (PAGAMENTO_ENTREGA[e.pagamento] || e.pagamento) : 'pagamento indefinido',
      e.leituraAtual ? 'última leitura da loja ' + quandoLeitura(e.leitura) : 'sem leitura atual da loja',
      e.ultimaLeitura ? 'último estado lido em ' + diaMesDe(e.ultimaLeitura.em) : null].filter(Boolean).join(' · ');
    const abrir = e.pedido ? el('a', { href: '#casa/carrinho/' + e.pedido, class: 'bt', onclick: () => rascunhos.set('voltar-pedido', 'casa/encomendas') }, 'Abrir pedido') : null;
    const mudancas = (e.alteracoes || []).map((m) => (m.em ? quandoLeitura(m.em) + ': ' : '') + (m.mudancas || []).join(', ')).filter(Boolean);
    return el('article', { class: 'item', 'data-entrega': e.id || e.numero || e.rastreio || '', 'data-etapa': e.etapa || '' },
      el('div', { class: 'linha' }, el('strong', { class: 'nome' }, [e.lojaNome || nomeLoja(e.loja), e.nome || 'Compra'].filter(Boolean).join(' · ')), etiqueta(status, tom)),
      el('p', { class: 'suave' }, 'Origem: ' + origens + (e.evidencia ? ' · ' + e.evidencia : '')),
      dobra('entrega-' + (e.id || e.numero || e.rastreio), 'Detalhes',
        el('p', { class: 'suave' }, itens || 'Sem número nem rastreio informado'),
        el('p', { class: 'suave' }, prazos),
        (e.lacunas || []).length ? el('p', { class: 'suave' }, 'Falta: ' + e.lacunas.join(', ')) : null,
        mudancas.length ? el('p', { class: 'suave' }, 'Mudanças: ' + mudancas.join(' · ')) : null),
      el('div', { class: 'botoes' }, abrir,
        e.rastreio ? linkExterno('https://rastreamento.correios.com.br/app/index.php?objetos=' + encodeURIComponent(e.rastreio), 'Rastrear nos Correios', 'bt') : null));
  };
  return secao('encomendas', 'Encomendas e entregas',
    el('p', { class: 'suave' }, 'Cada pedido aparece uma vez, com a origem e o que comprova a situação. Sem leitura da loja ou dos Correios, a situação fica desconhecida; a tela não presume envio nem entrega.'),
    id ? atalho('casa/encomendas', 'Todas as encomendas') : null,
    filtradas.length ? lista(filtradas.map(cartao)) : el('p', { class: 'estado-vazio' }, id ? 'Esta encomenda saiu da lista.' : 'Nenhuma encomenda em acompanhamento.'));
}

/** Resumo compacto de entregas na tela principal de Compras (os pedidos ficam em Revisão e pedidos). Mesma contagem do cabeçalho. */
function resumoEntregas(d) {
  const c = d.dia?.entregas?.contagem || {};
  const caminho = c.aCaminho || 0, atrasados = c.atrasados || 0, semInfo = c.semStatus || 0;
  if (!caminho && !atrasados && !semInfo) return null;
  return el('div', { class: 'casa-lista-acoes' },
    el('p', { class: 'suave' }, [caminho ? quantidade(caminho, 'pedido em separação ou enviado', 'pedidos em separação ou enviados') : null,
      atrasados ? quantidade(atrasados, 'atrasado', 'atrasados') : null,
      semInfo ? quantidade(semInfo, 'pedido sem informação de trânsito', 'pedidos sem informação de trânsito') : null].filter(Boolean).join(' · ')),
    atalho('casa/encomendas', 'Ver entregas e encomendas', 'bt'));
}

function abaCasa(d, parte, id) {
  // f04/UX55: contagem, emFalta e a ação "Definir pacote e quantidade" vêm prontos do backend (x.estoqueInfo, por nome); só se juntam ao item aqui.
  const x = d.dia || {}, estoque = (x.estoque || []).map((e) => (x.estoqueInfo && x.estoqueInfo[e.nome] ? { ...e, ...x.estoqueInfo[e.nome] } : e)), precos = x.precos || [], cc = contagensDe(x);
  const local = x.ofertasLocais || { ofertas: [], fontes: [] };
  const casa = x.contasCasa || null;
  // Três abas (combinado com o dono): Lista e estoque, Ofertas e preços, Compras e entregas.
  // Links antigos continuam abrindo: resumo vira a lista; faturas, bem-estar e assistente moram em outra aba.
  const pagina = !parte || parte === 'resumo' ? 'lista' : parte === 'gestao' ? 'orcamento' : parte;
  // resumo, bem-estar e faturas são telas próprias: nenhuma das três abas é a dona delas
  // (antes eram desenhadas como "estoque", com navegação apontando para o lugar errado).
  const grupo = ['ofertas', 'precos'].includes(pagina) ? 'ofertas'
    : ['compras', 'carrinho', 'links', 'encomendas', 'orcamento', 'economia', 'equipamentos'].includes(pagina) ? 'compras'
    : ['faturas', 'bem-estar', 'assistente'].includes(pagina) ? 'fora' : 'estoque';
  const vencCasa = x.vencimentosCasa || null;
  const alertasCasa = vencCasa ? vencCasa.garantiasVencendo.length + vencCasa.garantiasVencidas.length + vencCasa.preventivasVencidas.length : 0;
  const nav = subsecoes('casa', grupo === 'fora' ? '' : grupo, [['estoque', 'Lista e estoque', cc ? cc.emFalta.total : 0], ['ofertas', 'Ofertas e preços'], ['compras', 'Compras e entregas']]);
  nav.classList.add('casa-nav');
  const DESCRICAO_CASA = 'O que falta, onde compensa e o que já foi comprado.';
  const faltamCasa = cc ? cc.emFalta.total : '—';
  const precosAtuaisCasa = cc ? cc.precos.confirmados : '—';
  const semInfoCasa = x.entregas?.contagem?.semStatus || 0;
  const resumoCasa = [faltamCasa + (faltamCasa === 1 ? ' item em falta' : ' itens em falta'),
    precosAtuaisCasa + (precosAtuaisCasa === 1 ? ' preço confirmado' : ' preços confirmados'),
    semInfoCasa ? semInfoCasa + (semInfoCasa === 1 ? ' pedido sem status' : ' pedidos sem status') : null].filter(Boolean).join(' · ');
  const cab = cabecalho('Casa', resumoCasa); cab.classList.add('casa-cabecalho');
  cab.setAttribute('aria-description', DESCRICAO_CASA);
  const o = [cab, nav,
    x.lidoEm ? el('p', { class: 'suave', role: 'status' }, 'Dados da casa lidos ' + quandoLeitura(x.lidoEm) + '.') : null];
  if (grupo === 'fora') {
    const para = { faturas: ['dinheiro/contas', 'As contas da casa ficam em Dinheiro › Contas.'], 'bem-estar': ['hoje/bem-estar', 'Água e refeições ficam em Hoje › Bem-estar.'], assistente: ['robo/assistente', 'O assistente do WhatsApp fica em Robô › Assistente.'] }[pagina];
    return [...o, secao(pagina, NOMES_SECOES[pagina] || pagina, el('p', {}, para[1]), el('div', { class: 'botoes' }, atalho(para[0], 'Abrir', 'bt')))];
  }
  // Compras e entregas: carrinho, entregas e histórico; orçamento, economia e manutenção como sub-abas.
  if (grupo === 'compras') {
    const temEquip = ((x.equipamentos || []).length > 0) || pagina === 'equipamentos';
    const sub = subsecoes('casa', ['carrinho', 'encomendas'].includes(pagina) ? 'compras' : pagina, [['compras', 'Carrinho e entregas'], ['links', 'Links para comprar', (x.linksCompra || []).filter((l) => l.situacao === 'aberto').length], ['orcamento', 'Orçamento'], ['economia', 'Economia'], ...(temEquip ? [['equipamentos', 'Manutenção', alertasCasa]] : [])]);
    sub.classList.add('casa-subnav'); sub.setAttribute('aria-label', 'Dentro de Compras e entregas');
    if (pagina === 'orcamento') return [...o, sub, orcamentoDaCasa(d)];
    if (pagina === 'economia') return [...o, sub, economiaDaCasa(d)];
    if (pagina === 'equipamentos') return [...o, sub, equipamentosDaCasa(d)];
    if (pagina === 'encomendas') return [...o, sub, entregasDaCasa(d, id)];
    if (id) return [...o, sub, abaCarrinho(id)];
    if (pagina === 'links') return [...o, sub, linksParaComprar(x.linksCompra || [])];
    return [...o, sub, abaCarrinho(id), comprasRegistradas(d.maisCompra || [])];
  }
  if (!d.dia) return [...o, vazio('Os dados domésticos não estão disponíveis nesta leitura. Não interprete isso como estoque vazio ou ausência de contas.'),
    el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'bt on', onclick: () => carregar() }, 'Tentar novamente'))];
  if (grupo === 'ofertas') {
    // Preços online é uma aba dentro de Ofertas (pedido do dono): uma tela por vez, sem repetir a outra embaixo.
    // O marcador conta os produtos da lista de compras (o "de N" de "Preços da lista de compras"); sem eles, os acompanhados.
    const sub = subsecoes('casa', pagina, [['ofertas', 'Ofertas locais', cc ? cc.ofertas.comConfirmada : 0], ['precos', 'Preços online', (x.precosDaLista || []).length ? precosAtuaisCasa : precos.length]]);
    sub.classList.add('casa-subnav'); sub.setAttribute('aria-label', 'Dentro de Ofertas');
    return [...o, sub, sugestoesDeNomes(x.sugestoesNomes), quadroAppsLojas(x.appsLojas),
      pagina === 'precos' ? precosDaCasa(estoque, precos, avisosDeCasa(d), x.precosDaLista || [], cc) : ofertasDaCasa(local, avisosDeCasa(d), x.precosDaLista || [], x.appsLojas, cc)];
  }
  // #casa/lista abre já filtrada para repor; #casa/estoque mostra tudo
  if (rascunhos.get('casa-pagina') !== pagina) {
    rascunhos.set('casa-pagina', pagina);
    rascunhos.set('estoque-filtro', pagina === 'lista' ? 'repor' : '');
  }
  // "Para repor" e "Estoque" eram a mesma lista: agora é uma tela só, com os filtros em cima
  const subEstoque = subsecoes('casa', pagina === 'lista' ? 'estoque' : pagina, [['estoque', 'Itens'], ['lotes', 'Lotes e validade'], ['recorrencia', 'Compras recorrentes']]);
  subEstoque.classList.add('casa-subnav'); subEstoque.setAttribute('aria-label', 'Dentro de Lista e estoque');
  if (pagina === 'lotes') return [...o, subEstoque, lotesDaCasa(d)];
  if (pagina === 'recorrencia') return [...o, subEstoque, recorrenciaDaCasa(d)];
  o.push(subEstoque, estoqueDaCasa(estoque, precos, local.ofertas, x.precosDaLista || [], cc));
  return o;
}

/** Data curta de Brasília: "17/12". */
const diaMesDe = (ms) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(new Date(ms));
/**
 * Links para comprar (pedido do dono, 17/12/2026): a Ponte não põe nada no carrinho das lojas;
 * ela guarda aqui o link do que ele pediu. Comprei e Descartar só marcam (não mexem em estoque nem gasto).
 */
function linksParaComprar(links = []) {
  const SIT = { aberto: 'Em aberto', comprei: 'Comprei', descartado: 'Descartado' };
  const lojas = [...new Map(links.map((l) => [l.loja, l.lojaNome || nomeLoja(l.loja)])).entries()];
  const fLoja = campo('links-loja', 'select', { 'aria-label': 'Filtrar por loja' });
  fLoja.append(el('option', { value: '' }, 'Todas as lojas'), ...lojas.map(([id, nome]) => el('option', { value: id }, nome)));
  const fSit = campo('links-situacao', 'select', { 'aria-label': 'Filtrar por situação' });
  fSit.append(el('option', { value: '' }, 'Todas as situações'), ...Object.entries(SIT).map(([id, nome]) => el('option', { value: id }, nome)));
  const fTipo = campo('links-tipo', 'select', { 'aria-label': 'Filtrar por tipo de link' });
  fTipo.append(el('option', { value: '' }, 'Link direto e busca'), el('option', { value: 'produto' }, 'Link direto do produto'), el('option', { value: 'busca' }, 'Busca na loja'), el('option', { value: 'colado' }, 'Colado'));
  fLoja.value = rascunhos.get('links-loja') ?? ''; fSit.value = rascunhos.get('links-situacao') ?? 'aberto'; fTipo.value = rascunhos.get('links-tipo') ?? '';
  const reais2 = (v) => Number.isFinite(v) ? reais(v) : 'preço não lido';
  const itens = links.map((l) => el('article', { class: 'item', 'data-loja': l.loja, 'data-situacao': l.situacao, 'data-tipo': l.tipo },
    el('div', { class: 'linha' }, el('strong', {}, l.pedido || l.titulo), etiqueta(SIT[l.situacao] || l.situacao, l.situacao === 'aberto' ? 'atencao' : 'neutro')),
    el('p', {}, [l.lojaNome || nomeLoja(l.loja), reais2(l.preco) + (l.unitario ? ' (' + reais(l.unitario.valor) + '/' + l.unitario.rotulo + ')' : ''),
      l.frete === 0 ? 'frete grátis' : Number.isFinite(l.frete) ? 'frete ' + reais(l.frete) : 'frete não informado'].filter(Boolean).join(' · ')),
    el('p', { class: 'suave' }, [l.titulo !== l.pedido ? l.titulo : null, 'salvo em ' + diaMesDe(l.atualizadoEm || l.salvoEm), l.tipoRotulo,
      'origem: ' + (l.origem || 'painel'), l.historico?.length ? 'antes ' + l.historico.slice(-2).map((h) => reais(h.preco)).join(', ') : null].filter(Boolean).join(' · ')),
    el('div', { class: 'botoes' }, linkExterno(l.link, l.tipo === 'produto' ? 'Abrir anúncio' : l.tipo === 'colado' ? 'Abrir link colado' : 'Ver busca na loja', 'bt on'),
      l.situacao !== 'comprei' ? botao('Comprei', { acao: 'linkMarcar', id: l.id, situacao: 'comprei' }, { rotuloLongo: 'Marcar ' + (l.pedido || l.titulo) + ' como comprado' }) : null,
      l.situacao !== 'descartado' ? botao('Descartar', { acao: 'linkMarcar', id: l.id, situacao: 'descartado' }, { rotuloLongo: 'Descartar o link de ' + (l.pedido || l.titulo) }) : null,
      l.situacao !== 'aberto' ? botao('Reabrir', { acao: 'linkMarcar', id: l.id, situacao: 'aberto' }) : null)));
  const filtrar = () => {
    let n = 0;
    for (const a of itens) { const v = (!fLoja.value || a.dataset.loja === fLoja.value) && (!fSit.value || a.dataset.situacao === fSit.value) && (!fTipo.value || a.dataset.tipo === fTipo.value); a.hidden = !v; if (v) n++; }
    vazioFiltro.hidden = n > 0;
  };
  const vazioFiltro = el('div', { class: 'estado-vazio' }, el('p', {}, links.length ? 'Nenhum link com esse filtro.' : 'Nenhum link salvo ainda; ver preços e escolher/guardar um link.'),
    links.length ? null : atalho('casa/precos', 'Ver preços e escolher um link', 'bt'));
  fLoja.addEventListener('input', filtrar); fSit.addEventListener('input', filtrar); fTipo.addEventListener('input', filtrar);
  const link = campoCasa('links-colar', { type: 'url', placeholder: 'https://…', maxlength: 600, 'aria-label': 'Link da loja' });
  const produto = campoCasa('links-colar-produto', { maxlength: 80, placeholder: 'Ex.: fone de ouvido', 'aria-label': 'Produto' });
  const avisoLink = el('p', { class: 'suave', role: 'status' }, 'Cole um link da Amazon, do Mercado Livre ou da Shopee para ver a loja reconhecida, o tipo de link e o contexto.');
  const analisarLink = () => {
    const u = String(link.value || '').trim();
    if (!u) { avisoLink.textContent = 'Cole um link da Amazon, do Mercado Livre ou da Shopee para ver a loja reconhecida, o tipo de link e o contexto.'; return; }
    let loja = null, busca = false;
    try {
      const x = new URL(u);
      const h = x.hostname.toLowerCase();
      loja = /(^|\.)amazon\.com\.br$|(^|\.)amzn\.to$|^a\.co$/.test(h) ? 'Amazon' : /(^|\.)mercadolivre\.com(\.br)?$/.test(h) ? 'Mercado Livre' : /(^|\.)shopee\.com\.br$/.test(h) ? 'Shopee' : null;
      busca = /\/s\?|[?&](?:k|keyword|q)=|lista\.mercadolivre|\/search\b/i.test(u);
    } catch { /* link inválido */ }
    if (!loja) avisoLink.textContent = 'Loja não reconhecida. Use um link da Amazon, do Mercado Livre ou da Shopee.';
    else avisoLink.textContent = 'Link com loja reconhecida: ' + loja + ' · ' + (busca ? 'link de busca (não garante o anúncio específico)' : 'link direto') + ' · tipo e contexto serão guardados junto.';
  };
  link.addEventListener('input', analisarLink);
  if (link.value) analisarLink();
  const corpo = el('div', {},
    el('p', { class: 'suave' }, 'A Ponte não põe nada no carrinho das lojas por enquanto. Ela acha o preço nos apps e guarda o link aqui; a compra é sua, no app da loja.'),
    el('div', { class: 'botoes' }, el('label', {}, 'Loja', fLoja), el('label', {}, 'Situação', fSit), el('label', {}, 'Tipo de link', fTipo)),
    lista(itens), vazioFiltro,
    dobra('links-colar', 'Colar um link',
      el('div', { class: 'campos' }, el('label', {}, 'Link', link), el('label', {}, 'Produto', produto)), avisoLink,
      botao('Salvar link', () => (link.value ? { acao: 'linkColar', link: link.value, produto: produto.value } : null), { chave: 'links-colar-salvar', aoDar: () => limparCampos(link, produto) })));
  filtrar();
  return secao('links-compra', 'Links para comprar', corpo);
}

function sugestoesDeNomes(itens = []) {
  return el('div', {}, itens.map((i) => el('article', { class: 'cartao' },
    el('p', {}, 'Corrigir ' + i.nome + ' para “' + i.sugestao + '”?'),
    el('div', { class: 'botoes' },
      botao('Corrigir', { acao: 'nomeCorrigir', nome: i.nome }),
      botao('Deixar como está', { acao: 'nomeRecusar', nome: i.nome })))));
}
function quadroAppsLojas(d) {
  if (!d) return null;
  const apps = Array.isArray(d.apps) ? d.apps : [];
  const mercados = apps.filter((a) => a.mercado), lojas = apps.filter((a) => !a.mercado);
  const statusDe = (app) => STATUS_APP[app.status] || [app.status || 'Sem informação', 'neutro'];
  const ultimoSucessoDe = (lista) => Math.max(0, ...lista.map((a) => Number(a.ultimoSucesso || a.ultima || 0)));
  const ultimaMercado = d.grupos?.mercados?.ultimoSucesso ?? ultimoSucessoDe(mercados);
  const ultimaLoja = d.grupos?.lojas?.ultimoSucesso ?? ultimoSucessoDe(lojas);
  const fila = d.fila || { total: d.naFila || 0, aguardando: d.naFila || 0, lendo: d.atual || null };
  const lendoTxt = d.progresso || fila.lendo?.rotulo || null;
  const grupoOcupado = (lista) => lista.some((a) => a.lendo || a.naFila);
  const filaTxt = lendoTxt ? 'Ciclo em andamento: ' + lendoTxt + (fila.aguardando ? ' · ' + quantidade(fila.aguardando, 'leitura na fila', 'leituras na fila') : '')
    : fila.total ? quantidade(fila.total, 'leitura na fila', 'leituras na fila') : 'Fila real: nada pendente agora';
  const temCompat = apps.some((a) => Number.isFinite(a.itensCompativeis ?? a.compat));
  const dadosApp = (app) => {
    const [selo, tom] = statusDe(app);
    const n = Number(app.produtos || 0);
    const contagem = app.mercado ? quantidade(n, 'oferta lida', 'ofertas lidas') : quantidade(n, 'anúncio lido', 'anúncios lidos');
    const bloqueio = app.status === 'bloqueado' || /bloquead|desbloqueie|tela bloqueada/i.test(String(app.motivo || ''));
    const motivo = bloqueio ? 'Celular bloqueado — desbloqueie e tente novamente.' : app.motivo || (app.status === 'nunca_lido' ? 'Ainda não li este app.' : '');
    const tipo = app.tipoCiclo || app.cicloTipo || null;
    const resultados = app.resultadosCiclo;
    const compat = app.itensCompativeis ?? app.compat;
    const filaFonte = app.lendo ? 'Lendo agora' + (app.itemCorrente ? ': ' + app.itemCorrente : '')
      : app.naFila ? 'Na fila (uma leitura por vez)' + (app.itemCorrente ? ' · próxima: ' + app.itemCorrente : '')
      : 'Nada pendente para esta fonte';
    return el('article', { class: 'cartao casa-app', role: 'listitem', 'data-app': app.id, 'data-grupo': app.grupo || (app.mercado ? 'mercados' : 'lojas'), 'data-status': app.status || '' },
      el('div', { class: 'linha casa-app-topo' }, el('strong', { class: 'nome' }, app.nome || app.origem || app.id), etiqueta(selo, tom)),
      el('dl', { class: 'casa-app-dados' },
        el('dt', {}, 'Última tentativa'), el('dd', {}, app.ultimaTentativa ? quandoLeitura(app.ultimaTentativa) : 'não informada'),
        el('dt', {}, 'Último sucesso'), el('dd', {}, app.ultimoSucesso ? quandoLeitura(app.ultimoSucesso) : 'nenhum'),
        el('dt', {}, 'Leitura'), el('dd', {}, app.ultimoSucesso ? contagem : 'nenhuma leitura concluída'),
        el('dt', {}, 'Tipo do ciclo'), el('dd', {}, tipo ? (TIPO_CICLO[tipo] || tipo) : 'sem ciclo concluído'),
        el('dt', {}, 'Resultados do ciclo'), el('dd', {}, Number.isFinite(resultados) ? quantidade(resultados, app.mercado ? 'oferta' : 'anúncio', app.mercado ? 'ofertas' : 'anúncios') : 'sem ciclo concluído'),
        temCompat ? [el('dt', {}, 'Itens compatíveis'), el('dd', {}, Number.isFinite(compat) ? quantidade(compat, 'item compatível', 'itens compatíveis') : 'não medido neste ciclo')] : null,
        el('dt', {}, 'Próxima leitura'), el('dd', {}, app.proximoEm ? quandoLeitura(app.proximoEm) : 'horário não informado'),
        el('dt', {}, 'Fila do celular'), el('dd', {}, filaFonte)),
      motivo ? el('p', { class: 'suave erro', role: 'status' }, motivo) : null,
      app.encartes ? el('p', { class: 'suave casa-app-encartes' }, app.encartes) : null,
      app.ultimoSucesso && app.status !== 'atualizado' ? el('p', { class: 'suave' }, 'Último resultado anterior preservado: ' + quandoLeitura(app.ultimoSucesso)) : null,
      el('div', { class: 'botoes' }, botao('Atualizar', { acao: 'appsAtualizar', alvo: app.id }, { rotuloLongo: 'Atualizar ' + (app.nome || app.origem || app.id), extra: { disabled: app.lendo || app.naFila || null } })));
  };
  const grade = (lista) => el('div', { class: 'casa-apps-grade', role: 'list' }, lista.map(dadosApp));
  const horarios = d.horarios || {};
  const ultimo = d.ultima, ciclo = d.ciclo || null; // d.ciclo = contagens.ciclo, calculado no backend
  return secao('apps-lojas', 'Atualização de preços e ofertas',
    el('div', { class: 'casa-apps-resumo' },
      el('p', { class: 'suave', role: 'status' }, [quantidade(mercados.length, 'mercado', 'mercados'), quantidade(lojas.length, 'loja online', 'lojas online'),
        'mercados: ' + (ultimaMercado ? 'último sucesso ' + quandoLeitura(ultimaMercado) : 'sem leitura concluída'),
        'lojas: ' + (ultimaLoja ? 'último sucesso ' + quandoLeitura(ultimaLoja) : 'sem leitura concluída')].join(' · ')),
      el('p', { class: 'suave', role: 'status' }, filaTxt),
      ultimo ? el('p', { class: 'suave', role: 'status' }, 'Último ciclo concluído' + (ultimo.em ? ' em ' + quandoLeitura(ultimo.em) : '') + ': ' + (ciclo && ciclo.procurados != null ? ciclo.comPreco + ' de ' + ciclo.procurados + ' produtos com preço' + (ciclo.atual ? '' : ' (ciclo anterior: não é a cobertura atual da lista)') : ultimo.texto)) : el('p', { class: 'suave' }, 'Nenhum ciclo concluído ainda.'),
      temCompat ? null : el('p', { class: 'suave' }, 'Itens compatíveis: ainda não medidos neste ciclo; o resumo não repete “não informado” por fonte.'),
      el('div', { class: 'botoes casa-apps-acoes' },
        botao('Atualizar tudo', { acao: 'appsAtualizar', alvo: 'tudo' }, { classe: 'on', rotuloLongo: 'Atualizar todas as fontes de preços uma por vez', extra: { disabled: !!(fila.total || fila.lendo || lendoTxt || grupoOcupado(apps)) || null } }),
        botao('Atualizar mercados', { acao: 'appsAtualizar', alvo: 'mercados' }, { rotuloLongo: 'Atualizar somente as ofertas dos mercados', extra: { disabled: grupoOcupado(mercados) || null } }),
        botao('Atualizar lojas', { acao: 'appsAtualizar', alvo: 'lojas' }, { rotuloLongo: 'Atualizar somente os preços das lojas online', extra: { disabled: grupoOcupado(lojas) || null } }))),
    dobra('casa-apps-detalhe', 'Detalhes das ' + apps.length + ' fontes',
      el('p', { class: 'suave' }, 'Uma leitura por vez no celular; cada fonte guarda o último sucesso mesmo quando a tentativa seguinte falha. O horário é de Brasília.'),
      (horarios.mercados || horarios.lojas) ? el('p', { class: 'suave' }, 'Horários configurados: mercados ' + (horarios.mercados || []).join(', ') + ' · lojas ' + (horarios.lojas || []).join(', ') + '.') : null,
      el('div', { class: 'botoes' }, atalho('robo/preferencias', 'Ajustar horários dos avisos', 'bt')),
      el('h3', { class: 'casa-titulo' }, 'Mercados'), grade(mercados),
      el('h3', { class: 'casa-titulo' }, 'Lojas online'), grade(lojas)));
}
const STATUS_APP = {
  atualizado: ['Atualizado', 'bom'], na_fila: ['Na fila', 'info'], lendo: ['Lendo agora', 'info'],
  falhou: ['Falhou', 'atencao'], bloqueado: ['Celular bloqueado', 'atencao'], sem_ofertas: ['Sem ofertas', 'neutro'],
  tentou: ['Tentou, sem sucesso', 'atencao'], nunca_lido: ['Nunca lido', 'neutro'],
};
const TIPO_CICLO = { mercado: 'Ofertas do mercado', consulta_item: 'Consulta de item', refresh_lote: 'Atualização em lote', promocoes: 'Promoções' };
function formularioHorariosApps(horarios) {
  if (!horarios) return null;
  return el('div', {},
    el('h3', { class: 'casa-titulo' }, 'Horários de leitura dos apps'),
    ['mercados', 'lojas'].map((grupo) => {
      const id = 'horarios-apps-' + grupo;
      const entrada = campoCasa(id, { type: 'text', placeholder: 'Ex.: 7, 12, 18' });
      entrada.value = rascunhos.get(id) ?? (horarios[grupo] || []).join(', ');
      const nome = grupo === 'mercados' ? 'Mercados' : 'Lojas';
      return formularioCasa(id, 'Salvar horários de ' + nome.toLowerCase(), () => ({
        acao: 'appsHorarios', grupo, horarios: entrada.value,
      }), [nome + ' (horário de Brasília)', entrada]);
    }));
}
/** Base de comparação (kg, L, unidade) de um preço unitário; null sem medida confiável. */
function baseDaMedida(valor, rotulo) {
  if (!(valor > 0)) return null;
  const r = String(rotulo || '').toLowerCase();
  if (/^(kg|quilo)/.test(r)) return 'kg';
  if (/^(l$|l\b|litro)/.test(r)) return 'L';
  if (/^(un|und|unidade)/.test(r)) return 'un';
  return null;
}
/** Identidade das palavras do anúncio (sem medida genérica): marca/variante diferente não é o mesmo anúncio. */
function tokensIdentidadeAnuncio(texto) {
  return String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litros?|un|unidades?|rolos?|pacotes?|pct|kit|doses?)\b/g, ' ')
    .replace(/\b(?:de|da|do|das|dos|com|sem|para|e|ou|tipo|sabor|pacote|unidade|clube)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).sort().join(' ');
}
function mesmaIdentidadeAnuncios(a, b) {
  const ta = tokensIdentidadeAnuncio(a), tb = tokensIdentidadeAnuncio(b);
  return !!ta && ta === tb;
}
/** Compara oferta local e cotação online só com identidade compatível e diz o grau: mesma embalagem, mesma base ou conferir. */
function comparacaoOnlineDaOferta(o, p) {
  if (!p || p.preco == null || p.precoUsavel === false || ['incompativel', 'legado', 'conflito'].includes(p.estadoCotacao)) return null;
  if (p.identidadeConfirmada === false || (Array.isArray(p.conflitos) && p.conflitos.length)) return null;
  // O estado vem do servidor (contrato único): a oferta local e a cotação online são comparadas pelo que cada uma
  // é em relação ao MESMO item. Sem esses campos (payload antigo) vale a leitura por palavras do título.
  const detalhe = (o.itensDetalhe || []).find((x) => x.nome === p.nome);
  const doServidor = !!(detalhe && detalhe.estado && p.contrato);
  const serve = (e) => e === 'exato' || e === 'mesma_base';
  if (doServidor ? !(serve(detalhe.estado) && serve(p.contrato)) : !mesmaIdentidadeAnuncios(o.produto, p.titulo || p.produto || '')) return { mesmaMedida: false, tipo: 'conferir' };
  if (p.estadoCotacao === 'anterior') return { mesmaMedida: false, tipo: 'anterior' };
  const local = baseDaMedida(o.unitario, o.un);
  const online = baseDaMedida(p.unitario?.valor, p.unitario?.rotulo || p.unitario?.base);
  if (!local || !online || local !== online) return { mesmaMedida: false, tipo: 'conferir' };
  if (doServidor) {
    if (detalhe.estado === 'exato' && p.contrato === 'exato') return { mesmaMedida: true, tipo: 'mesma_embalagem', base: local };
    return { mesmaMedida: false, mesmaBase: true, tipo: 'mesma_base_embalagem_diferente', base: local,
      comparavel: o.unitario && p.unitario ? { local: o.unitario, online: p.unitario.valor, rotulo: p.unitario.rotulo || local } : null };
  }
  const lm = o.medida || {}, pm = p.medida || {};
  const qtdIgual = lm.base && pm.base && lm.base === pm.base && Math.abs(Number(lm.qtd) - Number(pm.qtd)) <= Math.max(Number(lm.qtd), Number(pm.qtd)) * 0.15;
  const embalagemIgual = (Number(lm.pacote) || 1) === (Number(pm.pacote) || 1) && !!lm.kit === !!pm.kit;
  if (qtdIgual && embalagemIgual) return { mesmaMedida: true, tipo: 'mesma_embalagem', base: local };
  return { mesmaMedida: false, mesmaBase: true, tipo: 'mesma_base_embalagem_diferente', base: local,
    comparavel: o.unitario && p.unitario ? { local: o.unitario, online: p.unitario.valor, rotulo: p.unitario.rotulo || local } : null };
}
function ofertasDaCasa(local, avisos, listaPrecos = [], apps = null, contagens = null) {
  const { ofertas = [], fontes = [] } = local;
  const data = (ms) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(ms);
  // Contagem por ITEM em falta (contagens.ofertas, do backend): confirmada e candidata são exclusivas; o selo da aba usa o mesmo número.
  const co = contagens ? contagens.ofertas : null;
  const mercadosDeReposicao = [...new Set(ofertas.filter((o) => (o.itens || []).length).map((o) => nomeLoja(o.loja)))];
  const resumoReposicao = co && co.itensEmFalta ? el('div', { class: 'casa-ofertas-reposicao' },
    el('strong', {}, co.comConfirmada + ' de ' + co.itensEmFalta + ' itens em falta têm oferta local confirmada' + (co.comCandidata ? ' · ' + co.comCandidata + ' com candidata para conferir' : '')),
    el('p', { class: 'suave' }, (co.comConfirmada
      ? 'Onde encontrar: ' + mercadosDeReposicao.join(', ') + '. As ofertas de reposição confirmadas aparecem primeiro; alternativas a conferir e demais promoções ficam separadas.'
      : co.comCandidata ? 'Há ' + co.comCandidata + ' candidata(s) para conferir, mas nenhuma reposição confirmada agora.'
      : 'Nenhum mercado tem oferta compatível para os itens em falta agora.') + ' Anúncios lidos: ' + co.totalOfertas + '.')) : (contagens ? null : el('p', { class: 'suave' }, 'Itens em falta com oferta: — (sem contagem nesta leitura).'));
  // O mesmo cartão serve à seção por item e à lista completa: atributos e corpo são montados aqui, uma vez por oferta.
  const atributosDaOferta = (o) => ({ class: 'cartao casa-oferta', 'data-na-lista': o.itens?.length ? '1' : null, 'data-promocao': o.promocao ? '1' : null, 'data-grau': (o.itensDetalhe || []).map((x) => x.grau).join(' ') || null });
  const corpoDaOferta = (o) => {
    const comps = (o.itens || []).map((nome) => {
      const p = (listaPrecos || []).find((x) => chaveProduto(x.nome) === chaveProduto(nome));
      const cmp = comparacaoOnlineDaOferta(o, p);
      return p && cmp ? { ...p, cmp } : null;
    }).filter(Boolean);
    const mesmoProduto = comps.filter((p) => p.cmp.mesmaMedida);
    const mesmaBase = comps.filter((p) => p.cmp.mesmaBase);
    const anteriores = comps.filter((p) => p.cmp.tipo === 'anterior');
    const conferir = comps.filter((p) => p.cmp.tipo === 'conferir');
    const linksContexto = [...new Set([...(o.itens || []), ...(o.alternativasConferir || []).map((x) => x.nome)])].slice(0, 3).map((nome) => el('a', { href: '#casa/precos', class: 'bt', onclick: (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      rascunhos.set('precos-busca', nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1');
    } }, 'Ver preços de ' + nome));
    const ref = o.precoReferencia && !(Number(o.medida?.qtd) === 1000 && o.medida?.base && !o.medida?.kit) ? o.precoReferencia : '';
    // UX57: um bloco de preço só. Preço principal (+ referência por unidade, quando houver); pacote sem repetir o preço;
    // total só quando o frete é conhecido e soma algo; frete desconhecido nunca é grátis.
    const unitarioIgual = Number.isFinite(o.unitario) && Math.abs(o.unitario - o.preco) < 0.005;
    const linhaDePreco = ['Pacote: ' + tamanhoDoPacote(o),
      !ref ? (o.unitario ? 'Preço unitário: ' + (unitarioIgual ? 'igual ao do pacote' : reais(o.unitario) + ' por ' + o.un) : 'Preço unitário não informado') : null,
      Number.isFinite(o.frete) && o.frete > 0 ? 'Total: ' + reais(o.preco + o.frete) + ' (com frete)' : null,
      'Frete: ' + (o.frete === 0 ? 'grátis' : Number.isFinite(o.frete) ? reais(o.frete) : 'não informado')].filter(Boolean).join(' · ');
    // "Cálculo:" só quando acrescenta algo além do bloco acima: promoção condicional, kit ou condição da loja
    const c = o.calculo;
    const calculoAcrescenta = !!o.calculoTexto && !!c && (c.condicional || c.kit || (c.condicao && c.condicao.tipo !== 'no_app'));
    return [
      el('p', { class: 'suave' }, nomeLoja(o.loja) + ' · ' + o.origem),
      el('h3', { class: 'nome', title: o.produto }, maiuscula(o.produto)),
      el('div', { class: 'preco-topo' }, el('strong', { class: 'preco-principal' }, reais(o.preco)),
        ref ? el('span', { class: 'preco-referencia' }, ref) : null),
      el('p', { class: 'suave' }, linhaDePreco),
      // preço do pacote, unitário e custo calculados no servidor (ranking.js); frete desconhecido nunca é grátis
      calculoAcrescenta ? el('p', { class: 'suave casa-calculo' }, 'Cálculo: ' + o.calculoTexto) : null,
      ...datasDaOferta(o, data),
      o.usual ? el('p', { class: 'suave' }, 'Preço usual dos mercados: ' + reais(o.usual)) : null,
      ((o.itensDetalhe || []).some((x) => x.grau === 'conferir')) ? el('p', { class: 'suave' },
        'Alternativa a conferir: ' + (o.itensDetalhe || []).filter((x) => x.grau === 'conferir').map((x) => x.nome + (x.motivo ? ' (' + x.motivo + ')' : '')).join(' · ')) : null,
      ((o.itensDetalhe || []).some((x) => x.grau === 'mesma_base')) ? el('p', { class: 'suave' },
        'Mesma base de medida, embalagem diferente: ' + (o.itensDetalhe || []).filter((x) => x.grau === 'mesma_base').map((x) => x.nome).join(' · ') + ' · compare desembolso e preço por ' + ((o.itensDetalhe || []).find((x) => x.grau === 'mesma_base')?.unidade || 'unidade')) : null,
      mesmoProduto.length ? el('p', { class: 'suave' }, 'Online — mesmo produto e embalagem: ' + mesmoProduto.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco) + (p.precoReferencia ? ' (' + p.precoReferencia + ')' : '') + (p.lojaNome ? ' · ' + p.lojaNome : '') + (p.quando ? ' · ' + quandoLeitura(p.quando) : '')).join(' · ')) : null,
      mesmaBase.length ? el('p', { class: 'suave' }, 'Mesma base, embalagem diferente (não é a mesma embalagem; compare total e por unidade): ' + mesmaBase.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco) + (p.unitario ? ' · ' + reais(p.unitario.valor) + '/' + p.unitario.rotulo : '') + (p.frete === 0 ? ' · frete grátis' : Number.isFinite(p.frete) ? ' · frete ' + reais(p.frete) : ' · frete não informado')).join(' · ')) : null,
      anteriores.length ? el('p', { class: 'suave' }, 'Cotação online anterior (referência, não é preço atual nem economia): ' + anteriores.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco)).join(' · ')) : null,
      conferir.length ? el('p', { class: 'suave' }, 'Há cotação online — confira: ' + conferir.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco) + (p.titulo ? ' · ' + p.titulo : '') + (p.estadoCotacao === 'anterior' ? ' · preço anterior' : '')).join(' · ')) : null,
      o.itens?.length ? etiqueta('Na lista de compras', 'bom') : null,
      o.promocao ? etiqueta('Promoção', 'bom') : null,
      linksContexto.length ? el('div', { class: 'botoes' }, linksContexto) : null];
  };
  const linhas = ofertas.map((o) => ({
    termo: [o.produto, o.loja, ...(o.itens || []), ...(o.alternativasConferir || []).map((x) => x.nome)].join(' '), tipo: nomeLoja(o.loja),
    lista: o.itens?.length ? 1 : 0, candidata: !!o.alternativasConferir?.length, promocao: o.promocao ? 1 : 0,
    no: () => el('article', atributosDaOferta(o), corpoDaOferta(o)),
  }));
  // UX57: orientação à compra. Um bloco por item em falta (backend: local.porItem), antes da lista completa.
  const blocoPorItem = secaoPorItem(local.porItem, ofertas, (o) => el('article', atributosDaOferta(o), corpoDaOferta(o)));
  const lojas = [...new Set([...ofertas.map((o) => nomeLoja(o.loja)), ...(apps?.apps || []).filter((a) => a.mercado).map((a) => nomeLoja(a.id))])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const semOfertaNaGrade = lojas.filter((loja) => !ofertas.some((o) => nomeLoja(o.loja) === loja));
  const extras = [{ chave: 'necessidade', rotulo: 'Filtrar por necessidade', opcoes: [['', 'Todas as ofertas'], ['lista', 'Reposição confirmada'], ['candidatas', 'Alternativas a conferir'], ['promocao', 'Promoções']],
    combina: (l, v) => (v === 'lista' ? !!l.lista : v === 'candidatas' ? !!l.candidata : v === 'promocao' ? !!l.promocao : true) }];
  if (!rascunhos.has('ofertas-necessidade') && ofertas.some((o) => o.itens?.length)) rascunhos.set('ofertas-necessidade', 'lista');
  return secao('ofertas', 'Ofertas locais',
    el('p', { class: 'suave' }, 'Ofertas dos mercados nos apps. As que servem para itens em falta aparecem primeiro; o preço comparável, a origem e a validade ficam em cada cartão.'),
    resumoReposicao,
    blocoPorItem,
    semOfertaNaGrade.length ? el('p', { class: 'suave' }, 'Sem oferta válida disponível na grade: ' + semOfertaNaGrade.map((l) => nomeLoja(l)).join(', ') + '. Confira o último sucesso e a tentativa em Detalhes das fontes; leitura sem oferta não significa loja sem estoque.') : null,
    el('h3', { class: 'casa-ofertas-todas' }, 'Todas as ofertas'),
    filtravel('ofertas', 'Buscar produto ou loja', [['', 'Todas as lojas'], ...lojas.map((loja) => [loja, nomeLoja(loja)])], linhas,
      'grade-precos', 'Nenhuma oferta local disponível. Atualize os mercados para ler os apps.', 'Nenhuma oferta corresponde à busca.', 'Filtrar por loja', extras),
    apps?.apps?.length ? avisos : dobra('casa-fontes-ofertas', 'Fontes e avisos',
      fontes.length ? el('ul', { class: 'casa-fontes' }, fontes.map((f) => el('li', {}, nomeLoja(f.loja), f.ultima ? ' · ' + data(f.ultima) : ''))) : null, avisos));
}
/** UX57: tamanho do pacote anunciado (do cálculo do servidor), sem repetir o preço. */
function tamanhoDoPacote(o) {
  const c = o.calculo;
  if (!c || !c.tamanho) return 'tamanho não informado';
  const n = (v) => String(v).replace('.', ',');
  if (c.base === 'g') return c.tamanho >= 1000 ? n(c.tamanho / 1000) + ' kg' : n(c.tamanho) + ' g';
  if (c.base === 'ml') return c.tamanho >= 1000 ? n(c.tamanho / 1000) + ' L' : n(c.tamanho) + ' ml';
  return n(c.tamanho) + ' un' + (c.kit ? ' (kit)' : '');
}
/** UX57: a data em que a oferta foi lida (o `quando`) fica separada da validade anunciada pela loja. */
function datasDaOferta(o, data) {
  return [
    el('p', { class: 'suave' }, 'Lida em ' + data(o.quando)),
    el('p', { class: 'suave' }, o.validade
      ? 'Validade anunciada: até ' + diaMes(o.validade) + '/' + o.validade.slice(0, 4) + ', inclusive · Validade informada na origem'
      : 'Validade não anunciada (fica 48 h). Observada na origem por 48 h — não é validade anunciada.')];
}
/** UX57: "Para os itens em falta" — melhor equivalente confirmado e alternativas a conferir (dobrável, separadas) por item. */
function secaoPorItem(porItem, ofertas, cartao) {
  if (!Array.isArray(porItem) || !porItem.length) return null;
  const rotulo = { acabou: ['Acabou', 'atencao'], acabando: ['Acabando', 'info'], pouco: ['Pouco', 'info'] };
  return el('div', { class: 'casa-ofertas-por-item' },
    el('h3', { class: 'casa-ofertas-faltam' }, 'Para os itens em falta'),
    porItem.map((g) => {
      const [txt, tom] = rotulo[g.estado] || [g.estado || 'Em falta', 'neutro'];
      const alt = (g.alternativas || []).map((i) => ofertas[i]).filter(Boolean), total = Number.isFinite(g.totalAlternativas) ? g.totalAlternativas : alt.length, melhor = g.melhor != null ? ofertas[g.melhor] : null;
      return el('div', { class: 'casa-oferta-grupo', 'data-estado': g.estado || null },
        el('div', { class: 'cabeca-preco' }, etiqueta(txt, tom), el('h4', { class: 'nome' }, maiuscula(g.nome))),
        melhor ? [el('p', { class: 'suave' }, 'Melhor equivalente'), cartao(melhor)]
          : el('p', { class: 'suave' }, g.semOferta ? 'Sem oferta local' : 'Sem equivalente confirmado; veja as alternativas a conferir.'),
        total ? dobra('casa-oferta-alt-' + chaveProduto(g.nome).replace(/\s+/g, '-'), 'Alternativas a conferir (' + total + ')',
          el('div', { class: 'grade-precos' }, alt.map((o) => cartao(o))),
          total > alt.length ? el('p', { class: 'suave' }, 'Mostrando as ' + alt.length + ' primeiras de ' + total + '; as demais estão em Todas as ofertas, filtro Alternativas a conferir.') : null) : null);
    }));
}
function cartaoPrecoDaLista(i) {
  const tom = ['incompativel', 'anterior', 'falha'].includes(i.estadoCotacao) ? 'atencao'
    : ({ bom: 'bom', normal: 'info', caro: 'atencao' }[i.tom] || (i.preco != null ? 'info' : 'neutro'));
  const selo = i.estadoCotacao === 'incompativel' ? 'Produto incompatível'
    : i.estadoCotacao === 'a_confirmar' ? 'Tamanho a confirmar'
    : i.estadoCotacao === 'kit' || i.kit === true ? 'Kit a conferir'
    : i.estadoCotacao === 'anterior' ? (i.tom && i.tom !== 'juntando' && /^Preço anterior/.test(String(i.situacao || '')) ? i.situacao : 'Preço anterior')
    : i.preco != null ? (i.tom && i.tom !== 'juntando' ? i.situacao : (i.situacao || 'Preço encontrado')) : i.situacao;
  const chave = 'preco-lista-' + chaveProduto(i.nome).replace(/\s+/g, '-');
  const link = i.link ? linkExterno(i.link, ['anuncio', 'produto'].includes(i.linkTipo) ? 'Ver anúncio' : 'Ver busca na loja', 'bt' + (i.preco != null ? ' on' : '')) : null;
  const frete = i.frete === 0 ? 'frete grátis' : Number.isFinite(i.frete) ? 'frete ' + reais(i.frete) + ' informado à parte' : 'frete não informado';
  const outras = (i.alternativas || []).filter((a) => a.loja !== i.loja && i.preco != null);
  const cabeca = el('div', { class: 'cabeca-preco' }, etiqueta(selo, tom), el('h3', { class: 'nome' }, maiuscula(i.nome)), i.acompanhamento ? etiqueta('Acompanhamento adicional', 'neutro') : etiqueta('Da lista de compras', 'info'));
  const tituloDiferente = i.titulo && chaveProduto(i.titulo) !== chaveProduto(i.nome) ? i.titulo : null;
  const leitura = el('div', { class: 'leitura-preco' },
    i.preco != null ? el('div', { class: 'preco-topo' }, el('strong', { class: 'preco-principal' }, reais(i.preco)),
      i.precoReferencia ? el('span', { class: 'preco-referencia' }, i.precoReferencia) : null) : null,
    i.preco == null ? el('p', { class: 'suave' }, i.situacao) : null,
    i.calculoTexto ? el('p', { class: 'suave casa-calculo' }, 'Para a necessidade: ' + i.calculoTexto) : null,
    el('p', { class: 'suave' }, ['Pacote: ' + (i.titulo || i.nome), i.unitario ? 'Preço unitário: ' + reais(i.unitario.valor) + ' por ' + i.unitario.rotulo : null,
      i.preco != null && Number.isFinite(i.frete) && i.frete >= 0 ? 'Total: ' + reais(i.preco + i.frete) + ' (produto + frete informado)' : null, 'Frete: ' + frete].filter(Boolean).join(' · ')),
    (nomeLoja(i.loja) !== 'Loja não identificada' || tituloDiferente || i.legado) ? el('p', { class: 'suave' }, [i.loja ? nomeLoja(i.loja) : null, tituloDiferente, i.loja ? frete : null, i.legado ? 'leitura antiga (histórico externo, não atualizado pelos apps)' : null].filter(Boolean).join(' · ')) : null,
    i.preco != null ? el('p', { class: 'suave' }, [i.estadoCotacao === 'anterior' ? (/^Preço anterior/.test(String(i.situacao || '')) ? i.situacao : 'Preço anterior — ' + (i.situacao || '')) : '', 'Leitura ' + (i.quando ? quandoLeitura(i.quando) : 'sem horário'), i.dado === 'lido' ? 'preço publicado' : i.estadoCotacao === 'anterior' ? 'não é preço atual' : ''].filter(Boolean).join(' · ')) : null,
    i.erro && !String(i.situacao || '').includes(i.erro) ? el('p', { class: 'suave erro' }, i.erro) : null,
    outras.length ? el('p', { class: 'suave' }, quantidade(outras.length, 'outra loja com leitura', 'outras lojas com leitura') + ' — compare abaixo por preço, medida, frete e data') : null);
  const relacao = (a) => {
    if (i.estadoCotacao !== 'compativel' || i.kit || a.kit || a.estadoAlternativa !== 'ok' || !a.em || !i.quando || !i.unitario || !a.unitario) return 'Sem comparação confirmada';
    if (Math.abs(a.em - i.quando) > 24 * 3600000 || !(a.contrato ? (a.contrato === 'exato' || a.contrato === 'mesma_base') : mesmaIdentidadeAnuncios(i.titulo, a.produto))) return 'Variante, origem ou data a conferir';
    const base = baseDaMedida(i.unitario.valor, i.unitario.rotulo);
    if (base && base === baseDaMedida(a.unitario.valor, a.unitario.rotulo)) {
      const dif = a.unitario.valor - i.unitario.valor;
      return (dif === 0 ? 'mesmo preço por ' : dif < 0 ? 'menor preço por ' : 'maior preço por ') + a.unitario.rotulo + ' (sem frete)';
    }
    return '';
  };
  const rotuloDoLink = (a) => a.tipoLink === 'produto' ? 'Abrir anúncio' : 'Ver busca na loja';
  const alt = outras.length ? dobra(chave + '-alt', 'Outras lojas (' + outras.length + ')',
    el('div', { class: 'casa-outras-lojas' }, outras.map((a) => el('div', { class: 'casa-outra-loja' },
      el('div', { class: 'linha' }, el('strong', {}, nomeLoja(a.loja, a.lojaNome)), el('span', { class: 'valor' }, reais(a.preco))),
      el('p', { class: 'suave' }, [a.produto, a.unitario ? reais(a.unitario.valor) + ' por ' + a.unitario.rotulo : 'medida não comprovada',
        a.frete === 0 ? 'frete grátis' : Number.isFinite(a.frete) ? 'frete ' + reais(a.frete) + ' (à parte)' : 'frete não informado',
        a.em ? 'lido em ' + quandoLeitura(a.em) : 'horário não informado', a.motivo || '', relacao(a)].filter(Boolean).join(' · ')),
      a.link ? linkExterno(a.link, rotuloDoLink(a), 'bt') : el('p', { class: 'suave' }, 'link do anúncio indisponível'))))) : null;
  const verEstoque = el('a', { href: '#casa/estoque', class: 'bt', onclick: (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    rascunhos.set('estoque-busca', i.nome); rascunhos.delete('estoque-filtro'); rascunhos.set('estoque-pagina', '1');
  } }, 'Voltar ao item');
  const acoes = el('div', { class: 'botoes' }, link,
    i.link && !i.legado ? botao('Guardar link', { acao: 'linkColar', link: i.link, produto: i.nome }, { rotuloLongo: 'Guardar o link de ' + i.nome }) : null,
    botao(i.preco != null ? 'Buscar de novo' : 'Buscar preço', { acao: 'procurarNome', nome: i.nome }, { rotuloLongo: 'Buscar preço de ' + i.nome,
      aoDar: () => { rascunhos.set('precos-busca', i.nome); rascunhos.delete('precos-filtro'); } }), verEstoque, alt);
  const histOk = (i.historico || []).filter((h) => h.compativel !== false && Number.isFinite(h.preco));
  const historico = histOk.length > 1 ? dobra(chave, 'Histórico de referências (' + histOk.length + ')', el('ul', { class: 'casa-fontes' },
    histOk.map((h) => el('li', {}, [diaMes(h.dia) + (h.horarioConhecido !== false && h.em ? ' ' + new Date(h.em).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : ' · horário não informado'),
      h.origem || h.lojaNome || (h.loja ? nomeLoja(h.loja) : 'origem não informada'), h.texto || reais(h.preco), h.titulo].filter(Boolean).join(' · '))))) : null;
  // Embalagem a confirmar: a ação (tamanhos e quantidade) fica só no cartão do item em Lista e estoque; aqui só a referência.
  const pacote = i.embalagemAConfirmar ? el('div', { class: 'casa-embalagem-confirmar' },
    el('p', { class: 'suave' }, 'Tamanho do pacote a confirmar · Definir na Lista e estoque: sem ele não comparo este item com os anúncios.'),
    el('a', { href: '#casa/estoque', class: 'bt', onclick: (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      rascunhos.set('estoque-busca', i.nome); rascunhos.delete('estoque-filtro'); rascunhos.set('estoque-pagina', '1');
    } }, 'Definir na Lista e estoque')) : null;
  return el('article', { class: 'cartao cartao-preco casa-preco-lista' }, cabeca, leitura, pacote, el('div', { class: 'rodape-preco' }, acoes, historico));
}
/** Itens da lista de compras com o preço da Amazon/apps, o veredito e o histórico (precos-estoque.js). */
function precosDaListaDeCompras(itens, { acompanhamento = false } = {}) {
  // O balde vem do backend (contagem-casa.js: i.balde), o mesmo que entra na soma da cobertura; aqui só vira o filtro.
  const TIPO_DO_BALDE = { confirmado: 'oferta', anterior: 'conferir', kit: 'conferir', a_confirmar: 'conferir', legado: 'conferir', incompativel: 'sem', sem_resultado: 'sem', falha: 'falhou', pendente: 'busca', outro: 'busca' };
  return itens.map((i) => {
    const tipo = TIPO_DO_BALDE[i.balde] || 'busca';
    return { termo: [i.nome, i.titulo, i.loja].filter(Boolean).join(' '), tipo, origem: acompanhamento ? 'acompanhamento' : 'lista', no: cartaoPrecoDaLista(acompanhamento ? { ...i, acompanhamento: true } : i) };
  });
}
const horaSP = (em) => (em ? new Date(em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

/** T-0245/R14 — central de controle do assistente: estado real, IA, memória, notificações e
 *  acompanhamentos. Só metadados e ações reais; conteúdo de conversa nunca aparece. */
function assistenteDaCasa(a) {
  const s = a || {}, ia = s.ia || {}, cfgA = s.config || {};
  const seg = (ms) => (ms == null ? '—' : ms < 1000 ? 'menos de 1 s' : (Math.round(ms / 100) / 10).toLocaleString('pt-BR') + ' s');
  const usd = (v) => 'US$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const janela = String(cfgA.janelaProativa || '8-22').split('-');
  const janelaTexto = janela[0] === '0' && janela[1] === '24' ? 'a qualquer hora' : 'só entre ' + janela[0] + 'h e ' + janela[1] + 'h';
  const vezes = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
  return secao('assistente', 'Assistente', null,
    el('p', { class: 'suave' }, 'Como o assistente do WhatsApp está agora. Também dá para ajustar por mensagem: "aviso silêncio", "aviso limite", "acompanha X".'),
    el('ul', { class: 'casa-fontes' },
      el('li', {}, 'Respostas no WhatsApp (número de avisos): ' + (s.whatsapp ? 'ligadas' : 'desligadas')),
      el('li', {}, 'Conversa guardada: ' + (s.conversa && s.conversa.turnos ? vezes(s.conversa.turnos, 'mensagem recente', 'mensagens recentes') + (s.conversa.longo ? ' e ' + vezes(s.conversa.longo, 'resumo', 'resumos') + ' antigos' : '') : 'vazia')),
      el('li', {}, 'Uso de IA hoje: ' + vezes(ia.chamadasHoje || 0, 'pedido', 'pedidos') + (ia.custoDoDia == null ? '' : ' · custo ' + usd(ia.custoDoDia)) + (ia.tetoCustoDia ? ' de ' + usd(ia.tetoCustoDia) + ' por dia' + (ia.custoDoDia >= ia.tetoCustoDia ? ' (teto atingido: usando só o modelo econômico)' : '') : '')),
      el('li', {}, 'Tempo de resposta da IA: ' + (ia.latencia ? 'metade em até ' + seg(ia.latencia.p50) + ', quase todas em até ' + seg(ia.latencia.p95) : 'sem dados ainda')),
      ...Object.entries(ia.modelos || {}).map(([nome, m]) => el('li', {}, 'Modelo ' + nome + ': ' + vezes(m.ok, 'resposta', 'respostas') + (m.erro ? ', ' + vezes(m.erro, 'falha', 'falhas') : '') + (m.fallback ? ', ' + vezes(m.fallback, 'vez', 'vezes') + ' no lugar de outro que falhou' : '')
        + (m.latencia ? ' · tempo típico ' + seg(m.latencia.p50) : '') + (m.foraAte ? ' · em pausa até ' + new Date(m.foraAte).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '')))),
    el('div', { class: 'acao-secao' }, botao(s.whatsapp ? 'Desligar avisos' : 'Ligar avisos', { acao: s.whatsapp ? 'avisosDesligar' : 'avisosLigar' }), botao('Limpar conversa do balcão', { acao: 'limparConversaBalcao' })),
    el('h3', { class: 'casa-titulo' }, 'Configurações'),
    el('ul', { class: 'casa-fontes' },
      el('li', {}, 'Modelo econômico: ' + (cfgA.modeloEconomico || 'padrão') + ' · modelo avançado: ' + (cfgA.modeloAvancado || 'padrão')),
      el('li', {}, 'Limite de IA por conversa: ' + (cfgA.orcamentoIaPorCanal ? cfgA.orcamentoIaPorCanal + ' pedidos por dia' : 'sem limite') + ' · alertas por dia: ' + (cfgA.maxProativosDia || 3)),
      el('li', {}, 'Alertas automáticos: ' + janelaTexto + ' · memória: ' + (cfgA.memoriaTtlDias || 7) + ' dias (recente) / ' + (cfgA.memoriaTtlLongoDias || 30) + ' dias (longo prazo)')),
    el('div', { class: 'acao-secao' },
      botao('IA: sem limite', { acao: 'assistenteConfig', campo: 'orcamentoIaPorCanal', valor: '0' }), botao('IA: até 20 por dia', { acao: 'assistenteConfig', campo: 'orcamentoIaPorCanal', valor: '20' }),
      botao('Alertas: 3/dia', { acao: 'assistenteConfig', campo: 'maxProativosDia', valor: '3' }), botao('Alertas: 10/dia', { acao: 'assistenteConfig', campo: 'maxProativosDia', valor: '10' }),
      botao('Alertas só das 8h às 22h', { acao: 'assistenteConfig', campo: 'janelaProativa', valor: '8-22' }), botao('Alertas a qualquer hora', { acao: 'assistenteConfig', campo: 'janelaProativa', valor: '0-24' }),
      botao('Modelo econômico haiku', { acao: 'assistenteConfig', campo: 'modeloEconomico', valor: 'haiku' }), botao('Modelo econômico sonnet', { acao: 'assistenteConfig', campo: 'modeloEconomico', valor: 'sonnet' }),
      botao('Custo: sem teto', { acao: 'assistenteConfig', campo: 'tetoCustoDiaUsd', valor: '0' }), botao('Custo: US$ 2/dia', { acao: 'assistenteConfig', campo: 'tetoCustoDiaUsd', valor: '2' }), botao('Custo: US$ 5/dia', { acao: 'assistenteConfig', campo: 'tetoCustoDiaUsd', valor: '5' })),
    el('h3', { class: 'casa-titulo' }, 'Acompanhamentos', el('span', { class: 'suave' }, (s.acompanhamentos || []).length)),
    (s.acompanhamentos || []).length
      ? el('div', { class: 'lista' }, s.acompanhamentos.map((x) => el('article', { class: 'item' }, el('strong', {}, x.assunto),
        // R32: o mesmo estado que o balcão diz (pendente/sem fonte/ativo…), última leitura e próximo ciclo
        el('p', { class: 'suave' }, ({ pendente: 'ainda não ativo', sem_fonte: 'sem fonte', indisponivel: 'fonte fora do ar' }[x.estado] || x.estado) + (x.motivo ? ' (' + x.motivo + ')' : '')
          + (x.ultimaVerificacao ? ' · última leitura ' + horaSP(x.ultimaVerificacao.em) : '') + (x.proximaEm ? ' · próxima ' + horaSP(x.proximaEm) : '') + (x.novidade ? ' · ' + x.novidade : '')),
        el('div', { class: 'acao-secao' }, x.estado === 'pausado' ? botao('Retomar', { acao: 'acompanhamentoRetomar', id: x.id }) : botao('Pausar', { acao: 'acompanhamentoPausar', id: x.id }),
          botao('Encerrar', { acao: 'acompanhamentoEncerrar', id: x.id })))))
      : el('p', { class: 'suave' }, 'Nenhum assunto em acompanhamento. Por mensagem: "acompanha X".'),
    formularioHorariosApps(s.horariosApps),
    el('h3', { class: 'casa-titulo' }, 'Saúde das fontes'),
    Object.keys(s.saudeFontes || {}).length
      ? el('ul', { class: 'casa-fontes' }, Object.entries(s.saudeFontes).map(([n, f]) => el('li', {}, (['ok', 'vazio'].includes(f.estado) ? '🟢 ' : '🔴 ') + n + ': ' + f.estado.replace('_', ' ')
        + (f.ms != null ? ' · ' + f.ms + ' ms' : '') + ' · ' + horaSP(f.em) + (f.motivo ? ' · ' + f.motivo : '') + (f.falhasSeguidas > 1 ? ' · ' + f.falhasSeguidas + ' falhas seguidas' : ''))))
      : el('p', { class: 'suave' }, 'Nenhuma consulta feita ainda.'),
    el('h3', { class: 'casa-titulo' }, 'Consultas recentes', el('span', { class: 'suave' }, (s.consultas || []).length)),
    (s.consultas || []).length
      ? el('ul', { class: 'casa-fontes' }, s.consultas.map((c) => el('li', {}, horaSP(c.em) + ' · ' + (c.fontes || []).join(', ') + (c.periodo ? ' · ' + c.periodo : '') + ' · via ' + c.via + ' · ' + c.ms + ' ms'
        + (Object.values(c.estados || {}).some((e) => !['ok', 'vazio'].includes(e)) ? ' · ⚠️ ' + Object.entries(c.estados).filter(([, e]) => !['ok', 'vazio'].includes(e)).map(([n, e]) => n + ' ' + e).join(', ') : ''))))
      : el('p', { class: 'suave' }, 'Sem consultas registradas.'),
    // R35: cada pedido do WhatsApp por ID — estado explícito, entrega, tempos e motivo (sem conteúdo)
    el('h3', { class: 'casa-titulo' }, 'Pedidos do WhatsApp', el('span', { class: 'suave' }, (s.pedidos || []).length)),
    (s.pedidos || []).length
      ? el('ul', { class: 'casa-fontes' }, s.pedidos.map((p) => el('li', {}, ({ concluido: '🟢 ', recebido: '⏳ ', planejado: '⏳ ', processando: '⏳ ', falhou: '🔴 ', interrompido: '🟠 ', cancelado: '⚪ ' }[p.estado] || '• ') + p.id + ' · ' + horaSP(p.criadoEm) + ' · ' + p.estado + ' · entrega ' + p.entrega.replace('_', ' ')
        + (p.primeiraRespostaMs != null ? ' · 1ª resposta ' + Math.round(p.primeiraRespostaMs / 100) / 10 + ' s' : '') + (p.totalMs != null ? ' · total ' + Math.round(p.totalMs / 100) / 10 + ' s' : '')
        + (p.motivo ? ' · ' + p.motivo : '') + (p.etapas && p.etapas.length ? ' · etapas: ' + p.etapas.map((e) => e.etapa).filter((e, i, a) => a.indexOf(e) === i).join(' → ') : ''))))
      : el('p', { class: 'suave' }, 'Nenhum pedido recente.'),
    s.versao ? el('p', { class: 'suave' }, 'Versão no ar: ' + s.versao.commit + (s.versao.quem ? ' · publicada por ' + s.versao.quem : '') + (s.versao.em ? ' · ' + horaSP(s.versao.em) : '')) : null,
    el('h3', { class: 'casa-titulo' }, 'Notificações'),
    el('p', { class: 'suave' }, (s.tipos || []).map((t) => (t.ligado ? '🔔 ' : '🔕 ') + t.chave).join(' · ') || 'sem tipos'),
    el('div', { class: 'acao-secao' }, botao('Desligar todos os avisos', { acao: 'avisosDesligar' }), botao('Ligar todos os avisos', { acao: 'avisosLigar' })));
}

function precosDaCasa(estoque, precos, avisos, daLista = [], contagens = null) {
  const nome = campoCasa('novo-produto', { placeholder: 'Ex.: café torrado 500 g', required: true, maxlength: 60 });
  const marca = campoCasa('novo-produto-marca', { placeholder: 'Ex.: Melitta (opcional)', maxlength: 40 });
  const qtd = campoCasa('novo-produto-qtd', { placeholder: 'Ex.: 500 (opcional)', inputmode: 'decimal', maxlength: 12 });
  const un = campo('novo-produto-un', 'select', { 'aria-label': 'Unidade do pacote' });
  un.append(...[['g', 'Grama'], ['kg', 'Quilo'], ['ml', 'Mililitro'], ['l', 'Litro'], ['un', 'Unidade']].map(([k, r]) => el('option', { value: k }, r)));
  const alvo = campoCasa('novo-produto-alvo', { placeholder: 'Ex.: 24,90', inputmode: 'decimal', maxlength: 12 });
  const destino = campo('novo-produto-destino', 'select', { 'aria-label': 'Onde guardar o produto' });
  destino.append(el('option', { value: 'acompanhar' }, 'Só acompanhar o preço (não altera Lista e estoque)'),
    el('option', { value: 'estoque-acabou' }, 'Criar na Lista e estoque — acabou'),
    el('option', { value: 'estoque-acabando' }, 'Criar na Lista e estoque — acabando'),
    el('option', { value: 'estoque-tem' }, 'Criar na Lista e estoque — em estoque (só se você já tem)'));
  destino.value = rascunhos.get('novo-produto-destino') || 'acompanhar';
  // Criar em Preços não marca disponibilidade por padrão: só acompanha, ou cria na lista com situação escolhida.
  const novo = formularioCasa('novo-produto', 'Acompanhar e buscar', () => nome.value.trim() && {
    acao: 'acompanharProduto', nome: nome.value.trim(), marca: marca.value.trim(), ...(qtd.value.trim() ? { qtd: qtd.value.trim(), un: un.value } : {}),
    alvo: alvo.value.trim(), destino: destino.value,
  }, ['Produto, marca e tamanho', nome], ['Marca (opcional)', marca], ['Tamanho do pacote (opcional)', qtd], ['Unidade do pacote', un],
  ['Preço máximo do pacote (opcional)', alvo], ['Onde guardar', destino]);
  const filtros = [['', 'Todas as situações'], ['oferta', 'Com preço confirmado'], ['conferir', 'Conferir'], ['sem', 'Sem resultado adequado'], ['busca', 'Na fila ou buscando'], ['falhou', 'Falha na busca']];
  // item juntado ("Molho de tomates, sabão de lava-loça.") some quando a lista já tem as partes separadas
  const semAc = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const primeiras = new Set(estoque.map((e) => semAc(e.nome).split(' ')[0]));
  const juntadoResolvido = (p) => { const partes = String(p.nome || '').split(/\s*[,;]\s*|\s+e\s+/).map(semAc).filter(Boolean); return partes.length > 1 && partes.every((pt) => primeiras.has(pt.split(' ')[0])); };
  const itens = [...precos].filter((p) => !estoque.some((e) => chaveProduto(e.nome) === chaveProduto(p.nome)) && !juntadoResolvido(p)).sort((a, b) => estadoPreco(a).ordem - estadoPreco(b).ordem).map((p) => ({
    termo: [p.nome, p.marca, p.resultado?.loja].filter(Boolean).join(' '), tipo: estadoPreco(p).filtro, origem: 'acompanhamento',
    no: cartaoPreco(p),
  }));
  const linhasLista = precosDaListaDeCompras(daLista).map((l) => ({ ...l, origem: 'lista' }));
  // Cobertura: todos os números vêm de contagens.precos (backend). Cada item está em um só balde e a soma fecha com o total.
  const cp = contagens ? contagens.precos : null;
  const totalLista = cp ? cp.total : (daLista.length ? '—' : 0);
  const compativeis = cp ? cp.confirmados : '—', anteriores = cp ? cp.anteriores : 0, legados = cp ? cp.legados : 0, incompativeis = cp ? cp.incompativeis : 0;
  const falhas = cp ? cp.falhas : 0, semResultado = cp ? cp.semResultado : 0, pendentes = cp ? cp.pendentes : 0, kits = cp ? cp.kits : 0;
  const aConfirmar = cp ? cp.aConfirmar : 0, outrosEstados = cp ? cp.outros : 0, somaLista = cp ? cp.soma : '—';
  const atualizaveis = precos.some((p) => p.origem !== 'link' && !['fila', 'buscando'].includes(p.tipo));
  const linhas = [...linhasLista, ...itens];
  const vazioOriginal = linhas.length ? 'Nenhum produto corresponde a esses filtros.' : 'Adicione um produto para iniciar uma busca.';
  const cobertura = totalLista
    ? 'Cobertura: ' + compativeis + ' de ' + totalLista + ' itens da lista com preço compatível'
      + (anteriores ? ' · ' + anteriores + ' com preço anterior (conferir)' : '')
      + (legados ? ' · ' + legados + ' de leitura antiga fora dos apps' : '')
      + (incompativeis ? ' · ' + incompativeis + ' com anúncio incompatível' : '')
      + (falhas ? ' · ' + falhas + ' com falha na busca' : '')
      + (semResultado ? ' · ' + semResultado + ' sem resultado adequado' : '')
      + (pendentes ? ' · ' + pendentes + ' na fila ou sem pesquisa' : '')
      + (outrosEstados ? ' · ' + outrosEstados + ' em outro estado' : '')
      + (aConfirmar ? ' · ' + aConfirmar + ' com tamanho do pacote a confirmar' : '')
      + (kits ? ' · ' + kits + ' kit(s) a conferir fora da conta exata' : '')
      + ' · soma: ' + somaLista + ' itens distintos'
    : (precos.length ? quantidade(precos.length, 'acompanhamento', 'acompanhamentos') + ' · preço por item e por loja quando disponível' : '');
  return secao('precos', 'Preços online', avisos,
    el('div', { class: 'casa-precos-acoes' }, precos.length || daLista.length ? el('div', { class: 'acao-secao' }, dobra('adicionar-preco', 'Acompanhar produto', novo)) : novo),
    totalLista ? el('h3', { class: 'casa-titulo' }, 'Preços da lista de compras', el('span', { class: 'suave' }, compativeis + ' de ' + totalLista + ' confirmados')) : null,
    cobertura ? el('p', { class: 'suave', role: 'status' }, cobertura) : null,
    el('p', { class: 'suave' }, 'Preço por loja, data da leitura, histórico e link quando disponível. Preço anterior não é preço novo conferido.'),
    // A lista única de estoque fica em Lista e estoque; aqui ficam os preços e os acompanhamentos.
    (linhas.length ? filtravel('precos', 'Buscar produto, marca ou loja', filtros, linhas, 'grade-precos', vazioOriginal, 'Nenhum produto corresponde a esses filtros.', 'Filtrar por situação',
      [{ chave: 'origem', rotulo: 'Filtrar por origem', opcoes: [['', 'Lista e acompanhamentos'], ['lista', 'Da lista de compras'], ['acompanhamento', 'Acompanhamentos adicionais']], combina: (l, v) => l.origem === v }])
      : el('p', { class: 'suave' }, 'Adicione um produto para iniciar uma busca.')),
    totalLista && itens.length ? el('p', { class: 'suave' }, 'A grade reúne itens da lista e acompanhamentos adicionais; cada cartão diz a origem e o filtro de origem separa os dois.') : null);
}
function estadoPreco(p) {
  if (p.origem === 'link' || p.origemLeitura === 'historico_externo' || p.legado === true) return { filtro: 'conferir', selo: 'Histórico externo (não atualizado pelos apps)', tom: 'neutro', ordem: 9 };
  if (p.tipo === 'alvo') return { filtro: 'oferta', selo: p.resultado?.conferido ? 'Preço-alvo atingido' : 'No alvo, a conferir', tom: p.resultado?.conferido ? 'bom' : 'info', ordem: 0 };
  if (p.tipo === 'barato') return { filtro: 'oferta', selo: p.origem === 'link' ? 'Preço-alvo atingido' : 'Abaixo do preço pago', tom: 'bom', ordem: 1 };
  if (p.tipo === 'acima') return { filtro: 'sem', selo: 'Acima do preço-alvo', tom: 'neutro', ordem: 8 };
  if (p.tipo === 'achou') return { filtro: 'oferta', selo: 'Preço encontrado', tom: 'info', ordem: 2 };
  if (p.tipo === 'conferir') return { filtro: 'conferir', selo: 'Conferir preço e embalagem', tom: 'atencao', ordem: 3 };
  if (p.tipo === 'falhou') return { filtro: 'falhou', selo: 'Falha na busca', tom: 'atencao', ordem: 4 };
  if (p.tipo === 'buscando') return { filtro: 'busca', selo: 'Buscando', tom: 'info', ordem: 5 };
  if (p.tipo === 'fila') return { filtro: 'busca', selo: 'Na fila', tom: 'neutro', ordem: 6 };
  if (p.tipo === 'nunca') return { filtro: 'busca', selo: 'Ainda sem busca', tom: 'neutro', ordem: 7 };
  return { filtro: 'sem', selo: p.alvo || p.origem === 'link' ? 'Aguardando o preço-alvo' : 'Sem oferta melhor', tom: 'neutro', ordem: 8 };
}

function editarProdutoForm(p, chave) {
  const inicial = (id, controle, valor) => {
    if (!rascunhos.has(id)) controle.value = valor;
    return controle;
  };
  const iNome = chave + '-nome', iMarca = chave + '-marca', iQtd = chave + '-qtd', iUn = chave + '-un';
  const nome = inicial(iNome, campoCasa(iNome, { required: true, maxlength: 60 }), p.nome);
  const marca = inicial(iMarca, campoCasa(iMarca, { maxlength: 40 }), p.marca || '');
  const qtd = inicial(iQtd, campoCasa(iQtd, { required: true, inputmode: 'decimal', maxlength: 12, placeholder: 'Ex.: 1' }), p.qtd != null && p.qtd !== '' ? String(p.qtd).replace('.', ',') : '');
  const unidade = campo(iUn, 'select');
  unidade.append(...[['un', 'Unidade'], ['g', 'Grama'], ['kg', 'Quilo'], ['ml', 'Mililitro'], ['l', 'Litro']].map(([k, r]) => el('option', { value: k }, r)));
  inicial(iUn, unidade, String(p.un || 'un').toLowerCase());
  return formularioCasa(chave, 'Salvar produto', () => nome.reportValidity() && qtd.reportValidity() ?
    { acao: 'editarProduto', ...(p.id ? { id: p.id } : {}), nomeAtual: p.nomeAtual || p.nome, nome: nome.value.trim(), marca: marca.value.trim(), qtd: qtd.value.trim(), un: unidade.value } : null,
    ['Nome do produto', nome], ['Marca (opcional)', marca], ['Quantidade do pacote', qtd], ['Unidade', unidade]);
}

/** Mesmo critério do servidor (dividirProduto em painel-casa.js): nome que junta dois produtos ganha aviso e botão para separar. */
function partesDoProduto(nome) {
  const partes = String(nome || '').replace(/[.;,\s]+$/, '').split(/\s*[,;]\s*|\s+\+\s+/).map((x) => x.trim()).filter(Boolean);
  const produto = (x) => x.split(/\s+/).length >= 2 && /\p{L}{4,}/u.test(x) && !/^(tipo|sabor|marca|com|sem|cor|tamanho|pacote|caixa|refil|fardo|kit)\b/i.test(x);
  return partes.length >= 2 && partes.every(produto) ? partes : [];
}
function avisoJunta(p) {
  const partes = partesDoProduto(p.nome);
  if (!partes.length) return null;
  return el('div', { class: 'aviso' }, el('p', {}, 'Este nome junta ' + partes.length + ' produtos (' + partes.join('; ') + '), e a busca mistura os preços deles.'),
    botao('Separar em ' + partes.length + ' produtos', { acao: 'separarProduto', id: p.id }, { classe: 'on', pergunta: 'Separar "' + p.nome + '" em ' + partes.length + ' produtos, cada um com a sua busca de preço?', rotuloLongo: 'Separar ' + p.nome }));
}
function cartaoPreco(p) {
  const s = estadoPreco(p), produto = p.origem !== 'link' && p.origemLeitura !== 'historico_externo' && p.legado !== true, chave = 'preco-' + p.origem + '-' + p.id;
  const preco = p.resultado, ocupado = ['fila', 'buscando'].includes(p.tipo), legado = p.origem === 'link' || p.origemLeitura === 'historico_externo' || p.legado === true;
  const linkEhBusca = (u) => /\/s\?|lista\.mercadolivre|\/search\b|[?&](?:k|keyword|q)=/i.test(String(u || ''));
  const escolha = !legado && p.link && (!produto || s.filtro === 'oferta') ? linkExterno(p.link, linkEhBusca(p.link) ? 'Ver busca na loja' : 'Abrir anúncio', s.filtro === 'oferta' ? 'bt on' : 'bt') : null;
  const conferir = !legado && produto && !escolha && p.link ? linkExterno(p.link, linkEhBusca(p.link) ? 'Ver busca na loja' : 'Conferir anúncio', 'bt') : null;
  const linkHistorico = legado && p.link ? linkExterno(p.link, 'Ver link histórico', 'leve') : null;
  const alvo = campoCasa(chave + '-alvo', { inputmode: 'decimal', placeholder: 'Sem preço-alvo', maxlength: 12 });
  if (!rascunhos.has(chave + '-alvo') && p.alvo != null) alvo.value = String(p.alvo).replace('.', ',');
  const alvoForm = produto ? formularioCasa(chave + '-alvo', 'Salvar preço-alvo', () => ({ acao: 'precoAlvo', id: p.id, alvo: alvo.value.trim() }),
    ['Preço máximo do pacote', alvo]) : null;
  const acaoFicha = produto ? (p.pareceMesmo
    ? botao('Juntar', { acao: 'juntarProduto', id: p.id, destino: p.pareceMesmo }, { pergunta: 'Juntar ' + p.nome + ' ao item ' + p.pareceMesmo + '? Confira a diferença de ficha (marca, tamanho/pacote) antes de confirmar.' })
    : botao('Pôr no estoque', { acao: 'estoqueNovo', nome: p.nome, estado: 'tem' }, { rotuloLongo: 'Pôr ' + p.nome + ' no estoque' })) : null;
  const guardar = produto && p.link ? botao('Guardar link', { acao: 'linkColar', link: p.link, produto: p.nome }, { rotuloLongo: 'Guardar o link de ' + p.nome }) : null;
  return el('article', { class: 'cartao cartao-preco' },
    el('div', { class: 'cabeca-preco' }, etiqueta(s.selo, s.tom), el('h3', { class: 'nome' }, maiuscula(p.nome))), produto ? avisoJunta(p) : null,
    el('div', { class: 'leitura-preco' },
      preco ? el('p', { class: 'preco-medida' }, el('strong', {}, reais(preco.valor)), preco.unidade ? el('span', { class: 'suave' }, 'por ' + (preco.unidade === 'un' ? 'unidade' : preco.unidade)) : null) : null,
      preco ? el('p', { class: 'suave' }, nomeLoja(preco.loja) + (preco.similar ? ' · Similar' : '') + ' · ' + (p.tipo === 'falhou' || ocupado ? 'Resultado anterior' : preco.conferido ? 'Preço conferido' : p.verificando ? 'Conferindo anúncio' : 'Preço publicado')) : null,
      preco?.total && preco.total !== preco.valor ? el('p', { class: 'suave' }, 'Total do anúncio ' + reais(preco.total)) : null,
      legado ? el('p', { class: 'suave' }, 'Origem: histórico externo de site fora dos seis apps; não é preço atual, comparação nem cobertura da lista.') : null,
      p.pago ? el('p', { class: 'preco-referencia' }, p.pago) : null,
      p.alvo ? el('p', { class: 'preco-referencia' }, 'Seu preço-alvo ' + reais(p.alvo)) : null,
      !preco || ['buscando', 'fila', 'falhou', 'conferir'].includes(p.tipo) ? el('p', { class: 'suave' }, p.texto) : null),
    el('div', { class: 'rodape-preco' }, el('div', { class: 'botoes' }, escolha, linkHistorico, guardar, acaoFicha,
      legado ? null : botao(ocupado ? s.selo + '…' : produto ? 'Buscar de novo' : 'Conferir agora', { acao: produto ? 'procurar' : 'conferirVigia', id: p.id }, { extra: { disabled: ocupado }, rotuloLongo: 'Buscar preço de ' + p.nome })),
    produto ? dobra(chave + '-editar', 'Editar produto', editarProdutoForm({ ...p, nomeAtual: p.nome }, chave + '-editar')) : null,
    dobra(chave, legado ? 'Detalhes do histórico externo' : 'Detalhes da busca', legado ? el('p', { class: 'suave' }, 'Preço guardado de uma leitura antiga de site; os apps das lojas não atualizam esta fonte. Novo histórico não é buscado aqui.') : (preco && !['buscando', 'fila', 'falhou', 'conferir'].includes(p.tipo) ? el('p', { class: 'suave' }, p.texto) : null),
      p.historicoPrecos?.length ? dobra(chave + '-historico', 'Preços conferidos',
        lista(p.historicoPrecos.map((h) => el('div', { class: 'item' },
          el('div', { class: 'linha' }, el('strong', {}, h.titulo || p.nome), el('span', {}, reais(h.centavos / 100))),
          el('p', { class: 'suave' }, [h.dia.split('-').reverse().join('/'), nomeLoja(h.loja), reais(h.unitario) + ' por ' + h.unidade,
            h.similar ? 'Similar' : ''].filter(Boolean).join(' · ')))))) : null,
      p.alternativas?.length ? el('ul', { class: 'casa-fontes' }, p.alternativas.map((a) => el('li', {}, nomeLoja(a.loja) + ' · ' + reais(a.valor) + ' por ' + a.unidade + (a.similar ? ' · Similar' : ''), ' ', a.link ? linkExterno(a.link, 'Anúncio') : null))) : null,
      p.outrasEmbalagens?.length ? el('div', {}, el('p', { class: 'suave' }, 'Embalagem de outro tamanho, fora da comparação com o seu pacote de ' + String(p.qtd).replace('.', ',') + ' ' + p.un + ':'),
        el('ul', { class: 'casa-fontes' }, p.outrasEmbalagens.map((a) => el('li', {}, nomeLoja(a.loja) + ' · ' + (a.quantidade ? String(a.quantidade).replace('.', ',') + ' ' + a.unidade + ' · ' : '') + reais(a.total || 0) + ' (' + reais(a.valor) + ' por ' + a.unidade + ')', ' ', a.link ? linkExterno(a.link, 'Anúncio') : null)))) : null,
      alvoForm, el('div', { class: 'botoes' }, conferir,
        produto ? botao(p.pausado ? 'Retomar busca' : 'Pausar busca', { acao: p.pausado ? 'retomarProduto' : 'pausarProduto', id: p.id },
          { classe: 'leve', rotuloLongo: (p.pausado ? 'Retomar a busca de preço de ' : 'Pausar a busca de preço de ') + p.nome }) : null,
        botao('Parar de acompanhar', { acao: produto ? 'pararProduto' : 'pararVigia', id: p.id },
        { classe: 'leve', pergunta: 'Parar de acompanhar ' + p.nome + '?', rotuloLongo: 'Parar de acompanhar ' + p.nome })))));
}

let painelCompras = { dados: null, erro: false };
let cotacaoCompras = null, requisicaoCompras = null, sugestoesCompras = null;
let leituraCarrinhoExterno = null;
let planoSincronizacao = null;

const telaDoCarrinho = () => { const [aba, parte] = destinoAtual(); return aba === 'casa' && (parte === 'compras' || parte === 'carrinho'); };
function recarregarTelaCompras() {
  if (D && csrf && telaDoCarrinho()) desenhar();
}
function carregarCompras() {
  const id = destinoAtual()[2];
  if (requisicaoCompras?.id === id) return requisicaoCompras;
  const token = csrf;
  const r = api('/api/compras' + (id ? '?pedido=' + id : '')).then((dados) => {
    if (csrf === token && requisicaoCompras === r) painelCompras = { dados, erro: false, id };
  }).catch((e) => {
    if (csrf !== token || requisicaoCompras !== r) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else painelCompras = { dados: painelCompras.id === id ? painelCompras.dados : null, erro: true, id };
  }).finally(() => {
    if (requisicaoCompras === r) requisicaoCompras = null;
    if (csrf === token) recarregarTelaCompras();
  });
  r.id = id;
  requisicaoCompras = r;
  return r;
}
async function buscarCompras(q, aoVivo = false) {
  const termo = q.trim();
  if (termo.length < 2) return;
  const token = csrf, consulta = { termo, aoVivo, situacao: 'carregando' };
  cotacaoCompras = consulta;
  recarregarTelaCompras();
  try {
    const r = aoVivo ? await api('/api/compras/pesquisa', { termo }, 135000) : await api('/api/compras?q=' + encodeURIComponent(termo));
    if (csrf === token && cotacaoCompras === consulta) cotacaoCompras = { ...r, aoVivo, situacao: 'pronta' };
  } catch (e) {
    if (csrf !== token || cotacaoCompras !== consulta) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else cotacaoCompras = { ...consulta, situacao: 'erro' };
  }
  recarregarTelaCompras();
}
async function consultarCarrinhoExterno(loja) {
  if (leituraCarrinhoExterno?.carregando && leituraCarrinhoExterno.token === csrf) return;
  const token = csrf, consulta = leituraCarrinhoExterno = { loja, token, carregando: true };
  recarregarTelaCompras();
  try {
    const r = await api('/api/compras/carrinho-externo', { loja }, 105000);
    if (csrf === token && leituraCarrinhoExterno === consulta) leituraCarrinhoExterno = { ...r, token };
  } catch (e) {
    if (csrf !== token || leituraCarrinhoExterno !== consulta) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else leituraCarrinhoExterno = { loja, token, erro: e.message };
  }
  if (csrf === token) recarregarTelaCompras();
}

let leituraCondicoesP3=null, leituraPosCompraP3=null, checkoutP3=null, leituraCuponsP3=null;
async function consultarP3(tipo,loja,pedido,cep=null){
  const token=csrf, r={token,loja,pedido,carregando:true};
  const atual=()=>tipo==='condicoes'?leituraCondicoesP3:tipo==='pos'?leituraPosCompraP3:tipo==='cupons'?leituraCuponsP3:checkoutP3;
  const set=v=>{if(tipo==='condicoes')leituraCondicoesP3=v;else if(tipo==='pos')leituraPosCompraP3=v;else if(tipo==='cupons')leituraCuponsP3=v;else checkoutP3=v;};
  if(atual()?.token===token&&atual()?.carregando)return;
  set(r);recarregarTelaCompras();
  try{
    const v=await api('/api/compras/'+({condicoes:'condicoes-externas',pos:'pos-compra',checkout:'checkout-assistido',cupons:'cupons-externos'}[tipo]),tipo==='pos'?null:{loja,...(pedido?{pedido}:{}),...(cep?{cep}:{})},105000);
    if(csrf===token&&atual()===r)set({...r,...v,carregando:false});
  }catch(e){if(csrf===token&&atual()===r){if(e.status===401)abrirLogin('Sua sessão expirou.');else set({...r,carregando:false,erro:e.message});}}
  if(csrf===token)recarregarTelaCompras();
}
function painelPosCompraP3(c){
  const r=leituraPosCompraP3?.token===csrf?leituraPosCompraP3:null;
  const registros=(c.pedidos||[]).flatMap((p)=>(p.registros||[]).map((x)=>({...x,pedido:p.id})));
  // mesma contagem do cabeçalho e do resumo (entregas.contagem.semStatus); sem ela (tela isolada), o cálculo local
  const doBackend=typeof D!=='undefined'?D?.dia?.entregas?.contagem?.semStatus:undefined;
  const semInfo={length:Number.isFinite(doBackend)?doBackend:registros.filter((x)=>x.situacao==='anotado'&&!x.leituraLoja).length};
  const semPrazo = registros.filter((x) => !x.entregaPrevista).length;
  const resumoPedidos=registros.length
    ? el('div',{class:'casa-lista-acoes'},el('p',{class:'suave'},[quantidade(registros.length,'pedido registrado','pedidos registrados'),
        semInfo.length?quantidade(semInfo.length,'sem informação de trânsito','sem informação de trânsito') + ' (Situação desconhecida, sem leitura da loja)':null,
        semPrazo ? quantidade(semPrazo, 'com prazo não informado', 'com prazo não informado') : null].filter(Boolean).join(' · ')),
      el('div',{class:'botoes'},el('a',{href:'#casa/encomendas',class:'bt',onclick:()=>rascunhos.set('voltar-pedido','casa/compras')},'Ver entregas')))
    : el('p',{class:'suave'},'Nenhum pedido registrado ainda.');
  return dobra('p3-pos-compra','Entregas e reposição',resumoPedidos,
    el('button',{type:'button',disabled:r?.carregando||null,onclick:()=>consultarP3('pos')},'Atualizar acompanhamento'),
    r?.atualizadoEm?el('p',{class:'suave'},'Última atualização: '+quandoLeitura(r.atualizadoEm)):null,
    r?.carregando?vazio('Consultando…'):null,r?.erro?vazio(r.erro):null,
    r?.entregas?lista(r.entregas.map(i=>el('article',{class:'item'},el('strong',{},c.capacidade.find(l=>l.id===i.loja)?.nome||i.loja),
      vazio([i.situacao.replaceAll('_',' '),i.envio,i.prazo?'Prazo '+i.prazo:null,i.rastreio?'Rastreio '+i.rastreio:null].filter(Boolean).join(' · ')),
      i.confirmarRecebimento?vazio('A loja informa entrega; confirme o recebimento físico antes de repor estoque.'):null,
      i.reembolsoInformado?vazio('Reembolso informado pela loja. Confira o crédito no extrato.'):null,
      atalho('casa/carrinho/'+i.pedido,'Ver pedido')))):null,
    r?.cashback?.length?lista(r.cashback.map(i=>el('article',{class:'item'},el('strong',{},'Cashback · '+(c.capacidade.find(l=>l.id===i.loja)?.nome||i.loja)),
      vazio(reais((i.creditado??i.valor)/100)+' · '+(i.vencido?'prazo vencido':i.situacao.replaceAll('_',' '))),atalho('casa/carrinho/'+i.pedido,'Ver pedido')))):null,
    r?.reposicao?.length?vazio('Reposição: '+r.reposicao.map(i=>i.nome).join(', ')):null);
}
let planoEdicaoP3=null;
async function editarExternoP3(loja,alvo,qtd,escopo=null){
  const token=csrf;
  if(planoEdicaoP3?.token===token&&planoEdicaoP3.carregando)return;
  const req={token,loja,carregando:true};planoEdicaoP3=req;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/editar-externo',escopo?{acao:'executar',loja,escopo}:{acao:'planejar',loja,alvo,qtd},180000);
    if(csrf!==token||planoEdicaoP3!==req)return;
    planoEdicaoP3={...req,...r,carregando:false,executado:!!escopo};
    if(escopo){leituraCarrinhoExterno=null;await carregarCompras();await consultarCarrinhoExterno(loja);}
  }catch(e){if(csrf===token&&planoEdicaoP3===req){if(e.status===401)abrirLogin('Sua sessão expirou.');else planoEdicaoP3={...req,carregando:false,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
let comparacaoCestasP3=null;
async function compararCestaP3(loja,cep,revisao){
  const token=csrf;
  if(comparacaoCestasP3?.token===token&&comparacaoCestasP3.carregando)return;
  const consulta={token,loja,revisao,cep,carregando:true};comparacaoCestasP3=consulta;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/comparar-cesta',{loja,cep},105000);
    if(csrf===token&&comparacaoCestasP3===consulta)comparacaoCestasP3={...consulta,...r,carregando:false};
  }catch(e){if(csrf===token&&comparacaoCestasP3===consulta){if(e.status===401)abrirLogin('Sua sessão expirou.');else comparacaoCestasP3={...consulta,carregando:false,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
function painelCestasP3(c){
  const r=comparacaoCestasP3?.token===csrf&&comparacaoCestasP3.revisao===c.revisao?comparacaoCestasP3:null;
  const cep=campo('cestas-cep-p3','input',{inputmode:'numeric',maxlength:9,placeholder:'00000-000',required:true,pattern:'[0-9]{5}-?[0-9]{3}'});
  if(!rascunhos.has('cestas-cep-p3')&&r?.cep)cep.value=r.cep;
  const lojas=c.capacidade.filter(l=>['amazon','mercadoLivre','shopee'].includes(l.id));
  return dobra('cestas-p3','Comparar cestas completas',
    vazio('Compara os carrinhos existentes nas lojas para o mesmo destino e produtos equivalentes. Não modifica carrinhos.'),
    el('label',{},'CEP de entrega',cep),
    el('div',{class:'botoes'},lojas.map(l=>el('button',{type:'button',disabled:r?.carregando||null,onclick:()=>{if(cep.reportValidity())compararCestaP3(l.id,cep.value,c.revisao);}},'Cotar '+l.nome))),
    r?.carregando?vazio('Consultando a cesta…'):null,r?.erro?vazio(r.erro):null,r?.texto?vazio(r.texto):null,
    r?.alternativas?.length?lista(r.alternativas.map(i=>el('article',{class:'item'},el('strong',{},lojas.find(l=>l.id===i.loja)?.nome||i.loja),
      vazio(i.completo?'Total a pagar '+reais(i.totalAPagar/100):'Cesta ou condições não confirmadas'),
      i.cashback!=null?vazio('Cashback posterior: '+reais(i.cashback/100)):null,
      r.melhor===i.id&&r.alternativas.filter(a=>a.completo).length>1?vazio('Menor total entre as cotações confirmadas'):null))):null,
    r?.distribuicao?.melhor?el('article',{class:'item'},el('strong',{},'Melhor distribuição cotada: '+reais(r.distribuicao.melhor.total/100)),
      lista(r.distribuicao.melhor.partes.map(p=>el('p',{},(lojas.find(l=>l.id===p.loja)?.nome||p.loja)+' · '+p.itens.length+' item(ns) · '+reais(p.total/100))))):null,
    r?.distribuicao?.nota?vazio(r.distribuicao.nota):null,
    r?.nota?vazio(r.nota):null);
}
let planoCupomP3=null,recuperacaoP3=null;
async function operarCupomP3(loja,codigo,escopo=null){
  const token=csrf;
  if(planoCupomP3?.token===token&&planoCupomP3.carregando)return;
  const req={token,loja,carregando:true};planoCupomP3=req;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/cupom-externo',escopo?{acao:'executar',loja,escopo}:{acao:'planejar',loja,codigo},180000);
    if(csrf!==token||planoCupomP3!==req)return;
    planoCupomP3={...req,...r,carregando:false,executado:!!escopo};
    if(escopo){comparacaoCestasP3=null;await carregarCompras();await consultarP3('condicoes',loja);}
  }catch(e){if(csrf===token&&planoCupomP3===req){if(e.status===401)abrirLogin('Sua sessão expirou.');else planoCupomP3={...req,carregando:false,erro:e.message};if(escopo)await carregarCompras();}}
  if(csrf===token)recarregarTelaCompras();
}
async function recuperarExternoP3(loja){
  const token=csrf;if(recuperacaoP3?.token===token&&recuperacaoP3.carregando)return;
  const req={token,loja,carregando:true};recuperacaoP3=req;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/sincronizar',{acao:'reconciliar',loja},180000);
    if(csrf===token&&recuperacaoP3===req){recuperacaoP3={...req,...r,carregando:false};await carregarCompras();}
  }catch(e){if(csrf===token&&recuperacaoP3===req){if(e.status===401)abrirLogin('Sua sessão expirou.');else recuperacaoP3={...req,carregando:false,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
function carrinhosExternos(c) {
  const r = leituraCarrinhoExterno?.token === csrf ? leituraCarrinhoExterno : null;
  const lojas = c.capacidade.filter(l => ['mercadoLivre','amazon','shopee'].includes(l.id));
  const cond=leituraCondicoesP3?.token===csrf?leituraCondicoesP3:null;
  const cupons=leituraCuponsP3?.token===csrf?leituraCuponsP3:null;
  const ed=planoEdicaoP3?.token===csrf?planoEdicaoP3:null;
  const cp=planoCupomP3?.token===csrf?planoCupomP3:null;
  const rec=recuperacaoP3?.token===csrf?recuperacaoP3:null;
  const podeEditar=lojas.find(l=>l.id===r?.loja)?.edicaoHomologada&&!lojas.find(l=>l.id===r?.loja)?.sincronizacaoPendente;
  return dobra('carrinhos-externos', 'Carrinhos nas lojas',
    vazio('Consultas não alteram produtos. Alterações exigem prévia, confirmação e homologação da loja.'),
    ...lojas.filter(l=>l.sincronizacaoPendente).map(l=>el('div',{class:'item'},vazio(l.nome+': operação externa pendente. Não repita antes de conferir.'),
      el('button',{type:'button',disabled:rec?.carregando||null,onclick:()=>recuperarExternoP3(l.id)},'Conferir operação anterior'))),
    rec?.carregando?vazio('Conferindo operação…'):null,rec?.erro?vazio(rec.erro):null,rec?.texto?vazio(rec.texto):null,
    el('div', { class: 'botoes' }, lojas.map(l => el('button', { type: 'button', disabled: r?.carregando || null, onclick: () => consultarCarrinhoExterno(l.id) }, 'Consultar ' + l.nome))),
    r?.carregando ? el('p', {role:'status'}, 'Consultando carrinho externo…') : null,
    r?.erro ? vazio(r.erro) : null,
    r?.situacao ? el('article',{class:'item'},el('strong',{},lojas.find(l=>l.id===r.loja)?.nome||r.loja),
      vazio(r.texto), r.contagem!=null ? vazio(r.inventarioConfirmado?'Linhas confirmadas: '+r.contagem:'Elementos identificados: '+r.contagem+' (não é quantidade confirmada)') : null,
      r.inventarioConfirmado?lista((r.linhas||[]).map((i,n)=>{
        const qtd=campo('externo-'+r.loja+'-'+n,'input',{type:'number',min:1,max:99,step:1,required:true});
        if(!rascunhos.has('externo-'+r.loja+'-'+n))qtd.value=i.qtd;
        return el('article',{class:'item'},el('p',{},i.id+' · '+i.vendedor+' · '+i.variante+' · '+i.qtd+' × '+reais(i.preco/100)),
          podeEditar?el('div',{class:'botoes'},el('label',{},'Nova quantidade',qtd),
            el('button',{type:'button',disabled:ed?.carregando||null,onclick:()=>{if(qtd.reportValidity())editarExternoP3(r.loja,i,Number(qtd.value));}},'Planejar alteração'),
            el('button',{type:'button',disabled:ed?.carregando||null,onclick:()=>editarExternoP3(r.loja,i,0)},'Planejar remoção')):null);
      })):null,
      ed?.loja===r.loja?el('div',{},ed.carregando?vazio('Preparando operação…'):null,ed.erro?vazio(ed.erro):null,ed.texto?vazio(ed.texto):null,
        ed.escopo&&!ed.executado&&!ed.carregando?el('div',{},vazio(ed.linha.id+' · '+ed.linha.variante+' · '+ed.linha.qtd+' → '+ed.qtd),
          el('button',{type:'button',onclick:()=>{if(confirm('Confirma esta alteração no carrinho externo?'))editarExternoP3(ed.loja,null,null,ed.escopo);}},'Confirmar alteração')):null):null,
      r.link ? linkExterno(r.link,'Abrir carrinho na loja','bt') : null) : null,
    el('div',{class:'botoes'},lojas.map(l=>el('button',{type:'button',disabled:cond?.carregando||null,onclick:()=>consultarP3('condicoes',l.id)},'Condições '+l.nome))),
    cond?.carregando?vazio('Consultando condições…'):null,cond?.erro?vazio(cond.erro):null,cond?.texto?vazio(cond.texto):null,
    cond?.resumo?el('div',{},...Object.entries({subtotal:'Subtotal',frete:'Frete',taxas:'Taxas',desconto:'Desconto',total:'Total exibido',cashback:'Cashback posterior'}).map(([k,n])=>vazio(n+': '+(cond.resumo[k]==null?'Não confirmado':reais(cond.resumo[k]/100))))):null,
    el('div',{class:'botoes'},lojas.map(l=>el('button',{type:'button',disabled:cupons?.carregando||null,onclick:()=>consultarP3('cupons',l.id)},'Consultar cupons '+l.nome))),
    cupons?.carregando?vazio('Consultando cupons…'):null,cupons?.erro?vazio(cupons.erro):null,cupons?.texto?vazio(cupons.texto):null,
    Array.isArray(cupons?.cupons)?(cupons.cupons.length?lista(cupons.cupons.map(c=>el('article',{class:'item'},el('strong',{},c.codigo),vazio(c.descricao),c.validade?vazio(c.validade):null,c.condicoes?vazio(c.condicoes):null,vazio('Elegibilidade a confirmar na loja.'),
      lojas.find(l=>l.id===cupons.loja)?.cupomHomologado&&!lojas.find(l=>l.id===cupons.loja)?.sincronizacaoPendente?el('button',{type:'button',disabled:cp?.carregando||null,onclick:()=>operarCupomP3(cupons.loja,c.codigo)},'Planejar aplicação'):null))):vazio('Nenhum cupom identificado nesta leitura.')):null,
    cp?.carregando?vazio('Conferindo cupom…'):null,cp?.erro?vazio(cp.erro):null,cp?.texto?vazio(cp.texto):null,
    cp?.escopo&&!cp.executado&&!cp.carregando?el('article',{class:'item'},vazio(cp.codigo+' · total anterior '+reais(cp.totalAntes/100)),cp.cupomAnterior?vazio('Cupom anterior: '+cp.cupomAnterior):null,
      el('button',{type:'button',onclick:()=>{if(confirm('Aplicar este cupom? A loja pode substituir o desconto atual.'))operarCupomP3(cp.loja,null,cp.escopo);}},'Confirmar cupom')):null,
    cp?.executado&&cp.total!=null?vazio('Total conferido '+reais(cp.total/100)+' · economia '+reais(cp.economia/100)):null,
    cp?.comparacao?.alternativas?.length?lista(cp.comparacao.alternativas.map(i=>el('p',{},i.codigo+' · '+reais(i.total/100)))):null);
}

function sugestoesDoGmail(loja, fazer) {
  const listaAtual = sugestoesCompras;
  const consultar = async () => {
    if (sugestoesCompras?.carregando) return;
    const token = csrf, consulta = sugestoesCompras = { carregando: true };
    recarregarTelaCompras();
    try {
      const r = await api('/api/compras/gmail', null, 180000);
      if (csrf === token && sugestoesCompras === consulta) sugestoesCompras = { itens: r.sugestoes || [], estado: r.estado || null };
    } catch (e) {
      if (csrf !== token || sugestoesCompras !== consulta) return;
      if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else sugestoesCompras = { erro: e.message };
    }
    recarregarTelaCompras();
  };
  const est = listaAtual?.estado || null;
  const gmailNaoConsultado = !est || !est.ultimaTentativa;
  return dobra('compras-gmail', 'Pedidos encontrados no Gmail',
    el('p', { class: 'suave' }, 'A Ponte lê só metadados autenticados de e-mails de marketplaces e sugere pedidos para você registrar. O e-mail não traz itens nem valor; registrar não marca como pago nem mexe no estoque.'),
    el('p', { class: 'suave', role: 'status' }, [
      gmailNaoConsultado ? 'Gmail não consultado nesta sessão' : null,
      est ? 'Última tentativa: ' + (est.ultimaTentativa ? quandoLeitura(est.ultimaTentativa) : 'não informada') : null,
      est ? 'último sucesso: ' + (est.ultimoSucesso ? quandoLeitura(est.ultimoSucesso) : 'nenhum') : null,
      est?.ultimoErro ? 'falha: ' + est.ultimoErro : null,
      est?.mensagens ? quantidade(est.mensagens, 'mensagem lida', 'mensagens lidas') + ' · ' + est.novas + ' nova(s) versus ' + est.jaConhecidas + ' já conhecida(s)' : null,
    ].filter(Boolean).join(' · ')),
    el('button', { type: 'button', disabled: !!listaAtual?.carregando, onclick: consultar }, listaAtual?.erro ? 'Tentar novamente' : 'Consultar Gmail'),
    listaAtual?.carregando ? el('p', { role: 'status' }, 'Consultando o Gmail autorizado…') : null,
    listaAtual?.erro ? el('p', { class: 'erro', role: 'status' }, listaAtual.erro) : null,
    listaAtual?.itens?.length ? lista(listaAtual.itens.map((i) => el('div', { class: 'item linha' },
      el('div', {}, el('strong', {}, (loja.get(i.loja) || nomeLoja(i.loja)) + ' · ' + (i.nome || 'Pedido') + (i.numero ? ' · nº ' + i.numero : '')), i.em ? el('p', { class: 'suave' }, quandoLeitura(i.em)) : null),
      fazer('Registrar pedido do e-mail', 'importarGmail', { id: i.id }, { aoDar: () => {
        if (sugestoesCompras?.itens) sugestoesCompras = { ...sugestoesCompras, itens: sugestoesCompras.itens.filter((x) => x.id !== i.id) };
      } })))) : listaAtual?.itens ? vazio('Nenhuma sugestão nova nesta consulta.') : null);
}
function conciliarPedido(p, r, fazer) {
  const chave = 'conciliar-' + r.id;
  const tipos = { compra: 'Cobrança', nota: 'Nota fiscal', reembolso: 'Reembolso' };
  const ligado = r.conciliacao?.ligados || {};
  const fontes = r.conciliacao?.candidatos || [];
  const corpo = { pedido: p.id, registro: r.id };
  const formularios = ['compra', ...(['devolucao_pendente', 'reembolso_anotado'].includes(r.situacao) ? ['reembolso'] : [])].map((tipo) => {
    const data = campo(chave + '-' + tipo + '-data', 'input', { type: 'date', required: true });
    const valor = campo(chave + '-' + tipo + '-valor', 'input', { inputmode: 'decimal', maxlength: 10, placeholder: '0,00', required: true });
    const salvo = r.comprovantes?.[tipo];
    if (!rascunhos.has(data.dataset.foco)) data.value = salvo?.dia || '';
    if (!rascunhos.has(valor.dataset.foco)) valor.value = salvo ? (salvo.centavos / 100).toFixed(2).replace('.', ',') : '';
    const rotulos = tipo === 'compra' ? ['Data da cobrança', 'Valor cobrado'] : ['Data — ' + tipos[tipo], 'Valor — ' + tipos[tipo]];
    return el('div', { class: 'botoes' },
      el('label', {}, rotulos[0], data), el('label', {}, rotulos[1], valor),
      botao('Buscar ' + tipos[tipo].toLowerCase(), () => data.reportValidity() && valor.reportValidity() ?
        { ...corpo, acao: 'pedidoComprovante', tipo, dia: data.value, valor: valor.value } : null,
      { rota: '/api/compras', chave: chave + '-' + tipo + '-buscar', aoDar: () => limparCampos(data, valor) }));
  });
  const detalhes = (f) => el('span', {}, [tipos[f.tipo], f.dia, reais(f.centavos / 100), f.rotulo].filter(Boolean).join(' · '));
  const links = (f) => [f.nota ? atalho('hoje/documentos/' + f.nota, 'Abrir nota fiscal') : null,
    f.gasto ? atalho('dinheiro/gastos/' + f.gasto, 'Abrir gasto') : null];
  return dobra(chave, 'Comprovante e conciliação',
    el('p', { class: 'suave' }, 'Busca lançamentos existentes com loja, data e valor; o vínculo é escolha humana e não cria nem altera transações.'),
    formularios,
    Object.values(ligado).map((f) => el('div', { class: 'item' }, detalhes(f),
      f.automatico ? el('p', { class: 'suave' }, 'Vinculado pelo número do pedido no lançamento.') : null,
      f.indisponivel ? vazio('Registro original indisponível.') : null,
      el('div', { class: 'botoes' }, links(f), fazer('Desvincular', 'pedidoDesvincular', { ...corpo, tipo: f.tipo })))),
    fontes.length ? lista(fontes.map((f) => el('div', { class: 'item' }, detalhes(f),
      el('div', { class: 'botoes' }, links(f), fazer('Vincular ao pedido', 'pedidoVincular', { ...corpo, fonte: f.id }))))) :
      r.comprovantes && Object.values(ligado).length === 0 ? vazio('Nenhum lançamento corresponde à loja, ao valor e à data informados.') : null);
}

function leituraDoMarketplace(p, r) {
  if (!r.leituraLoja && !r.podeConsultarLoja) return null;
  const i = r.leituraLoja;
  const estados = { confirmed: 'Confirmado', payment_required: 'Aguardando pagamento', payment_in_process: 'Pagamento em análise',
    paid: 'Pago', partially_paid: 'Pagamento parcial', cancelled: 'Cancelado', invalid: 'Inválido',
    pending: 'Pendente', handling: 'Em preparação', ready_to_ship: 'Pronto para envio', shipped: 'Enviado',
    delivered: 'Entregue', not_delivered: 'Entrega não concluída', approved: 'Aprovado',
    in_process: 'Em análise', rejected: 'Recusado', refunded: 'Reembolsado', charged_back: 'Contestação registrada', authorized: 'Autorizado',processing:'Em preparação',returned:'Devolvido',return_requested:'Devolução solicitada',refund_pending:'Reembolso em processamento' };
  const acao = { pedido: p.id, registro: r.id };
  const reembolsado = i?.pagamentos?.length && i.pagamentos.every((pagamento) => pagamento === 'refunded');
  const encerrado = i && (i.situacao === 'cancelled' || reembolsado || (i.envio === 'delivered' && r.situacao !== 'devolucao_pendente'));
  const mostrar = (campo, valor) => valor ? el('div', {}, el('dt', {}, campo), el('dd', {}, valor)) : null;
  return dobra('pedido-loja-' + r.id, 'Situação informada pela loja',
    i ? el('dl', { class: 'indicadores' },
      mostrar('Pedido', estados[i.situacao] || 'Situação indisponível'),
      mostrar('Pagamentos', (i.pagamentos || []).map((k) => estados[k]).filter(Boolean).join(' · ')),
      mostrar('Envio', estados[i.envio] || (i.existeEnvio ? 'Situação indisponível' : 'Envio ainda sem registro')),
      mostrar('Devolução', estados[i.devolucao]||null),mostrar('Rastreamento',i.rastreio||null),
      mostrar('Última consulta', quandoLeitura(i.em))) : null,
    r.historicoLojaP3?.length?dobra('historico-loja-'+r.id,'Histórico da loja',lista(r.historicoLojaP3.slice().reverse().map(e=>el('p',{},[quandoLeitura(e.em),estados[e.situacao],estados[e.envio],estados[e.devolucao]].filter(Boolean).join(' · '))))):null,
    r.acompanharLoja ? vazio(r.falhouLoja ? 'A última consulta automática ficou indisponível. A situação acima é da leitura anterior.' :
      'Acompanhamento automático ligado.') : null,
    el('div', { class: 'botoes' },
      r.podeConsultarLoja ? botao('Consultar pedido na loja', acao, { rota: '/api/compras/pedido-loja' }) : null,
      r.acompanharLoja || (i && r.podeConsultarLoja && !encerrado) ?
        botao(r.acompanharLoja ? 'Desligar acompanhamento' : 'Acompanhar atualizações da loja',
          { ...acao, acao: 'acompanharPedidoLoja', ligado: !r.acompanharLoja }, { rota: '/api/compras' }) : null));
}

function prazoPedido(p, r) {
  const chave = 'entrega-' + r.id;
  const dia = campo(chave, 'input', { type: 'date' });
  if (!rascunhos.has(dia.dataset.foco)) dia.value = r.entregaPrevista || '';
  const daLoja = r.leituraLoja?.entregaPrevista || null;
  return dobra(chave, 'Prazo de entrega',
    el('p', { class: 'suave' }, 'Este prazo é registrado por você (anotação manual), não é confirmação da loja.'
      + (daLoja ? ' A loja informou ' + daLoja.split('-').reverse().join('/') + ' na última leitura; o valor confirmado pela loja fica em Situação informada pela loja.' : ' Nenhum prazo confirmado pela loja foi lido ainda.')),
    el('label', {}, 'Data registrada por você', dia),
    botao('Salvar prazo da entrega', () => ({ acao: 'pedidoPrazo', pedido: p.id, registro: r.id, dia: dia.value }), {
      rota: '/api/compras', chave: chave + '-salvar', aoDar: () => limparCampos(dia),
    }));
}

function confirmarRecebimento(p, r, fazer) {
  const corpo = { pedido: p.id, registro: r.id };
  const itens = (r.reposicao || []).map((i) => {
    const campoQtd = campo('repor-' + r.id + '-' + i.id, 'input', { type: 'number', min: 0, max: i.limite, step: 1 });
    return { i, campoQtd, no: el('label', {}, i.nome + ' (' + (i.qtd == null ? 'sem contagem' : i.qtd + ' em estoque') + ')', campoQtd) };
  });
  if (!itens.length) return fazer('Confirmar recebimento', 'pedidoRecebido', corpo, { pergunta: 'Você recebeu os produtos desse pedido?' });
  return dobra('receber-' + r.id, 'Confirmar recebimento e repor estoque',
    el('p', { class: 'suave' }, 'Informe quantas unidades chegaram de cada item que quer acrescentar ao estoque.'),
    el('div', { class: 'campos' }, itens.map(({ no }) => no)),
    botao('Registrar recebimento', () => {
      if (!itens.every(({ campoQtd }) => campoQtd.reportValidity())) return null;
      const repor = itens.filter(({ campoQtd }) => Number(campoQtd.value) > 0).map(({ i, campoQtd }) =>
        ({ id: i.id, atual: i.qtd, qtd: Number(campoQtd.value) }));
      return { ...corpo, acao: 'pedidoRecebido', repor };
    }, { rota: '/api/compras', chave: 'confirmar-' + r.id, pergunta: 'Registrar as quantidades recebidas?',
      aoDar: () => limparCampos(...itens.map(({ campoQtd }) => campoQtd)) }));
}

async function consultarPlanoCompra(pedido,loja,acao='planejar',escopo=null) {
  if(planoSincronizacao?.carregando)return;
  const token=csrf;
  planoSincronizacao={pedido,loja,token,carregando:true};recarregarTelaCompras();
  try{
    const r=await api('/api/compras/sincronizar',{acao,pedido,loja,...(escopo?{escopo}:{})},180000);
    if(csrf===token)planoSincronizacao={pedido,loja,token,...r,acao};
    if(acao!=='planejar'&&csrf===token)await carregarCompras();
  }catch(e){if(csrf===token){if(e.status===401)abrirLogin('Sua sessão expirou. Entre para continuar.');else planoSincronizacao={pedido,loja,token,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
function painelSincronizacao(p,c){
  if(p.situacao!=='checkout_assistido')return null;
  const lojas=[...new Set(p.itens.map(i=>i.oferta.loja))];
  const r=planoSincronizacao?.pedido===p.id&&planoSincronizacao?.token===csrf?planoSincronizacao:null;
  const ck=checkoutP3?.pedido===p.id&&checkoutP3?.token===csrf?checkoutP3:null;
  const cep=campo('checkout-cep-'+p.id,'input',{inputmode:'numeric',maxlength:9,pattern:'[0-9]{5}-?[0-9]{3}',placeholder:'00000-000'});
  return dobra('sincronizar-'+p.id,'Sincronizar carrinho na loja',
    vazio('Somente adições verificadas, sem finalizar compra ou pagamento.'),
    el('div',{class:'botoes'},lojas.map(id=>{
      const l=c.capacidade.find(x=>x.id===id);
      if(l?.sincronizacaoPendente)return el('button',{type:'button',onclick:()=>consultarPlanoCompra(p.id,id,'reconciliar')},'Conferir resultado '+l.nome);
      return l?.sincronizacaoHomologada?el('button',{type:'button',onclick:()=>consultarPlanoCompra(p.id,id)},'Planejar '+l.nome):vazio((l?.nome||id)+': sincronização ainda não homologada.');
    })),
    r?.carregando?vazio('Consultando a loja…'):null,r?.erro?vazio(r.erro):null,
    r?.texto?vazio(r.texto):null,
    el('label',{},'CEP para conferir destino (opcional)',cep),
    el('div',{class:'botoes'},lojas.filter(id=>c.capacidade.find(l=>l.id===id)?.sincronizacaoHomologada).map(id=>el('button',{type:'button',disabled:ck?.carregando||null,onclick:()=>{if(cep.reportValidity())consultarP3('checkout',id,p.id,cep.value||null);}},'Conferir checkout '+id))),
    ck?.carregando?vazio('Conferindo…'):null,ck?.erro?vazio(ck.erro):null,ck?.texto?vazio(ck.texto):null,ck?.ok?vazio(ck.destinoConfirmado?'CEP confirmado na leitura.':'Destino não confirmado; confira o endereço na loja.'):null,
    ck?.condicoes?vazio('Total exibido: '+reais(ck.condicoes.total/100)):null,
    ck?.pagamentos?lista(Object.entries({pix:'Pix',aVista:'Cartão à vista',parcelado:'Total parcelado'}).filter(([k])=>ck.pagamentos[k]!=null).map(([k,n])=>el('p',{},n+' · '+reais(ck.pagamentos[k]/100)+(k==='parcelado'?' em '+ck.pagamentos.parcelas+' vezes':'')))):null,
    ck?.ok&&ck.link?linkExterno(ck.link,'Abrir loja para pagar manualmente','bt'):null,
    r?.acao==='planejar'&&r.faltantes?.length?el('div',{},lista(r.faltantes.map(i=>el('p',{},i.qtd+' × '+i.nome+' · '+i.vendedor+' · variante '+i.variante+' · '+reais(i.preco/100)))),
      el('button',{type:'button',onclick:()=>{if(confirm('Adicionar somente os itens acima? Nenhum pagamento será feito.'))consultarPlanoCompra(p.id,r.loja,'executar',r.escopo);}},'Autorizar adições')):null);
}
function cashbackPedidoP3(p,r){
  const k='cashback-'+r.id, c=r.cashbackP3;
  const valor=campo(k+'-valor','input',{inputmode:'decimal',maxlength:10,placeholder:'0,00',required:true});
  const dia=campo(k+'-dia','input',{type:'date'});
  const cond=campo(k+'-cond','input',{maxlength:240,placeholder:'Condições do benefício'});
  const corpo={acao:'pedidoCashback',pedido:p.id,registro:r.id};
  const previsto=!c||c.situacao==='previsto';
  return dobra(k,'Cashback',
    vazio('Benefício posterior: previsão não é valor efetivado nem entrada bancária, e não é subtraído da compra.'),
    c?vazio(({previsto:'previsto (não efetivado)',creditado:'creditado',nao_creditado:'não creditado'}[c.situacao]||c.situacao.replaceAll('_',' '))+' · '+reais((c.creditado??c.valor)/100)+(c.validade?' · prazo/validade '+c.validade:'')+(c.condicoes?' · '+c.condicoes:'')):null,
    previsto?el('div',{class:'campos'},el('label',{},'Valor do cashback (R$)',valor),el('label',{},c?'Data do crédito ou validade':'Validade (opcional)',dia),el('label',{},'Condições',cond),
      botao('Registrar previsão',()=>valor.reportValidity()?{...corpo,etapa:'previsto',valor:valor.value,validade:dia.value,condicoes:cond.value}:null,{rota:'/api/compras',chave:k+'-prev'}),
      c?botao('Confirmar crédito',()=>valor.reportValidity()&&dia.value?{...corpo,etapa:'creditado',valor:valor.value,dia:dia.value}:null,{rota:'/api/compras',chave:k+'-cred',pergunta:'Você conferiu o crédito efetivamente recebido?'}):null,
      c?botao('Registrar não creditado',{...corpo,etapa:'nao_creditado'},{rota:'/api/compras',pergunta:'Confirma que o benefício não foi creditado?'}):null):null);
}
/** Troca termos técnicos por palavras do dia a dia (telas de compras e lojas). */
function textoSimples(t) {
  return String(t || '')
    .replace(/\bfallback\b/gi, 'alternativa').replace(/\bAPIs?\b/g, 'integração oficial').replace(/\bMFA\b/g, 'código de verificação')
    .replace(/\bCAPTCHA\b/gi, 'verificação "não sou robô"').replace(/homologa[çc][ãa]o dos seletores/gi, 'teste da leitura do site')
    .replace(/contratos? n[ãa]o homologados?/gi, 'ainda não testado').replace(/\bn[ãa]o homologad[oa]s?\b/gi, 'ainda não testado')
    .replace(/\bhomologad[oa]s?\b/gi, 'testado').replace(/\bhomologa[çc][ãa]o\b/gi, 'teste').replace(/\(?a validar no S20\)?/gi, '(ainda não testado)')
    .replace(/\bscraping\b/gi, 'leitura do site').replace(/\bseletores\b/gi, 'leitura do site').replace(/\s{2,}/g, ' ').trim();
}
/** Nome legível de uma compra: o produto principal (ou a loja) e a data, nunca o código interno. */
function tituloDaCompra(p, loja) {
  const r0 = (p.registros || [])[0];
  const nomeLoja = r0 ? loja.get(r0.loja) || r0.loja : p.itens[0] ? loja.get(p.itens[0].oferta.loja) : null;
  const prod = p.itens.length ? (p.itens[0].oferta.nome || p.itens[0].nome) + (p.itens.length > 1 ? ' e mais ' + (p.itens.length - 1) : '') : null;
  const quando = (r0 && r0.em) || p.preparadoEm || p.criadoEm;
  const data = quando ? new Date(quando).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : null;
  return [prod || (p.origem === 'gmail' ? 'Compra' : 'Revisão de compra') + (nomeLoja ? ' na ' + nomeLoja : ''), prod && nomeLoja ? nomeLoja : null, data].filter(Boolean).join(' · ');
}
function revisoesDeCompra(c, loja, fazer, id) {
  const rotulos = { aguardando_autorizacao: 'Para revisar', checkout_assistido: 'Checkout assistido', expirado: 'Revisão vencida',
    pedido_anotado: 'Pedido anotado', cancelado: 'Revisão cancelada', anotado: 'Pedido anotado', recebido: 'Recebido',
    devolucao_pendente: 'Devolução pendente', reembolso_anotado: 'Reembolso anotado' };
  const estadosComLinks = new Set(['checkout_assistido', 'pedido_anotado']);
  const cards = (c.pedidos || []).filter((p) => !id || p.id === id).map((p) => {
    const seletor = campo('pedido-loja-' + p.id, 'select', { 'aria-label': 'Loja do comprovante' });
    const lojas = [...new Set(p.itens.map((i) => i.oferta.loja))];
    seletor.append(...lojas.map((k) => el('option', { value: k }, loja.get(k))));
    seletor.value = rascunhos.get(seletor.dataset.foco) || lojas[0];
    const numero = campo('pedido-numero-' + p.id, 'input', { maxlength: 48, placeholder: 'Número do comprovante' });
    const rastreio = campo('pedido-rastreio-' + p.id, 'input', { maxlength: 13, placeholder: 'Código dos Correios (opcional)' });
    const registros = (p.registros || []).map((r) => {
      const corpo = { pedido: p.id, registro: r.id };
      return el('article', { class: 'item' },
        el('div', { class: 'linha' }, el('strong', {}, (loja.get(r.loja) || nomeLoja(r.loja)) + ' · ' + (p.itens[0]?.nome || p.itens[0]?.oferta?.nome || 'Pedido') + (r.numero ? ' · nº ' + r.numero : '') + (r.em ? ' · ' + new Date(r.em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '')), etiqueta(rotulos[r.situacao] || r.situacao, 'neutro')),
        el('div', { class: 'botoes' },
          r.rastreio ? linkExterno('https://rastreamento.correios.com.br/app/index.php?objetos=' + encodeURIComponent(r.rastreio), 'Rastrear nos Correios', 'bt') : null,
          r.linkLoja ? linkExterno(r.linkLoja, 'Ver meus pedidos na ' + (loja.get(r.loja) || nomeLoja(r.loja)), 'bt') : null,
          ['anotado', 'recebido'].includes(r.situacao) ? fazer('Acompanhar devolução', 'pedidoDevolucao', corpo) : null,
          r.situacao === 'devolucao_pendente' ? fazer('Anotar reembolso', 'pedidoReembolso', corpo, { pergunta: 'Você confirmou o reembolso com a loja ou no extrato?' }) : null),
        r.entregaPrevista ? el('p', { class: 'suave' }, 'Entrega prevista: ' + r.entregaPrevista.split('-').reverse().join('/')) : null,
        r.situacao === 'anotado' ? prazoPedido(p, r) : null,
        r.situacao === 'anotado' ? confirmarRecebimento(p, r, fazer) : null,
        leituraDoMarketplace(p, r),
        cashbackPedidoP3(p,r),
        conciliarPedido(p, r, fazer));
    });
    const numerosPedido = (p.registros || []).map((r) => r.numero).filter(Boolean);
    return el('article', { class: 'item' },
      el('div', { class: 'linha' }, el('strong', {}, tituloDaCompra(p, loja)), etiqueta(rotulos[p.situacao] || p.situacao, 'neutro')),
      el('p', { class: 'suave' }, ['Origem: ' + (p.origem === 'gmail' ? 'e-mail de confirmação' : 'revisão/carrinho'), numerosPedido.length ? 'nº ' + numerosPedido.join(', ') : 'número do pedido não informado'].join(' · ')),
      p.origem === 'gmail' && !p.itens.length ? el('p', { class: 'suave' }, 'Veio do e-mail de confirmação da loja, que não traz os itens nem o valor. Para ver, abra o pedido na loja.') : null,
      (id ? el.bind(null, 'div', {}) : dobra.bind(null, 'revisao-' + p.id, 'Ver itens e etapas'))(
        lista(p.itens.map((i) => el('div', { class: 'item' },
          el('div', { class: 'linha' }, el('strong', { class: 'nome' }, i.qtd + ' × ' + (i.oferta.nome || i.nome)),
            el('span', {}, reais((i.qtd * i.oferta.preco) / 100))),
          el('p', { class: 'suave' }, [loja.get(i.oferta.loja) || nomeLoja(i.oferta.loja), i.oferta.similar ? 'Anúncio similar' : '', i.oferta.leitura ? 'Conferido ' + quandoLeitura(i.oferta.leitura) : 'Sem conferência recente'].filter(Boolean).join(' · ')),
          i.oferta.url ? linkExterno(i.oferta.url, 'Abrir anúncio oficial', 'bt') : null))),
        Object.entries(p.condicoes || {}).map(([k, g]) => el('div', { class: 'item' },
          el('strong', {}, loja.get(k)), Number.isSafeInteger(g.total) ?
            vazio('Total informado na revisão: ' + reais(g.total / 100)) : null, totaisPorPagamento(g))),
        c.siteDasLojas ? painelSincronizacao(p,c) : null,
        registros.length ? lista(registros) : null,
        p.itens.length && estadosComLinks.has(p.situacao) ? dobra('anotar-' + p.id, 'Anotar uma compra feita na loja',
          el('div', { class: 'campos' }, el('label', {}, 'Loja', seletor), el('label', {}, 'Número do pedido', numero),
            el('label', {}, 'Rastreio dos Correios', rastreio)),
          botao('Registrar comprovante', () => ({ acao: 'pedidoAnotar', pedido: p.id, loja: seletor.value, numero: numero.value, rastreio: rastreio.value }),
            { rota: '/api/compras', chave: 'pedido-registrar-' + p.id, aoDar: () => limparCampos(numero, rastreio) })) : null,
        el('div', { class: 'botoes' },
          c.siteDasLojas && p.podeAutorizar && p.exigeConferencia ? botao('Conferir anúncios ao vivo', { pedido: p.id }, { rota: '/api/compras/conferir-revisao', pergunta: 'Consultar preço, vendedor e disponibilidade nas lojas? Nenhuma compra será feita.' }) : null,
          p.conferenciaViva ? el('p', { class: 'suave' }, 'Conferência: ' + quandoLeitura(p.conferenciaViva.em) + ' · não inclui total final, endereço ou pagamento.') : null,
          p.podeAutorizar ? fazer('Liberar anúncios para checkout', 'autorizar', { pedido: p.id },
            { classe: 'on', pergunta: 'Abrir os anúncios desta revisão? Confira frete, variante, estoque, prazo e valor final na loja.' }) : null,
          ['aguardando_autorizacao', 'checkout_assistido', 'expirado'].includes(p.situacao) ?
            fazer('Cancelar revisão', 'cancelarRevisao', { pedido: p.id }, { pergunta: 'Cancelar esta revisão local?' }) : null)));
  });
  if (id) {
    const voltar = rascunhos.get('voltar-pedido') || 'casa/compras';
    return secao('revisoes-compra', 'Pedido', atalho(voltar, voltar === 'casa/encomendas' ? 'Voltar às encomendas' : 'Voltar para carrinho e compras'),
      cards.length ? lista(cards) : vazio('Esta revisão saiu do histórico de compras.'));
  }
  return secao('revisoes-compra', 'Revisão e pedidos',
    el('p', { class: 'suave' }, 'Você conclui a compra, o pagamento e a devolução no app da loja. Use esta seção para revisar itens e acompanhar o que registrar.'),
    c.itens.length ? fazer('Preparar revisão', 'preparar', {}, { classe: 'on' }) : null,
    sugestoesDoGmail(loja, fazer),
    cards.length ? lista(cards) : vazio('Nenhuma revisão registrada.'));
}

function consultaDaOferta(oferta) {
  if (!painelCompras?.dados?.siteDasLojas) return null; // sem o site das lojas: nem consulta ao vivo nem frete
  if (!oferta.podeConferir && !['amazon','mercadoLivre','shopee'].includes(oferta.loja)) return null;
  const resultado = el('p', { class: 'suave', role: 'status' });
  const consultar = el('button', { type: 'button', onclick: async () => {
    consultar.disabled = true;
    resultado.textContent = 'Consultando o catálogo…';
    try {
      const r = await api('/api/compras/oferta?id=' + oferta.id);
      const situacoes = { active: 'Anúncio ativo', paused: 'Anúncio pausado', closed: 'Anúncio encerrado', under_review: 'Anúncio em revisão', inactive: 'Anúncio inativo' };
      resultado.textContent = [reais(r.preco / 100), situacoes[r.situacao], 'conferido ' + quandoLeitura(r.leitura),
        r.preco !== oferta.preco ? 'O preço mudou. Confira o total no anúncio.' : ''].filter(Boolean).join(' · ');
    } catch (e) {
      if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.');
      resultado.textContent = e.status ? e.message : 'Consulta indisponível agora.';
    } finally { consultar.disabled = false; }
  } }, 'Consultar preço na loja');
  const cep = el('input', { inputmode: 'numeric', autocomplete: 'postal-code', maxlength: 9, required: true, pattern: '[0-9]{5}-?[0-9]{3}' });
  const frete = el('div', { class: 'suave', role: 'status' });
  const cotar = el('button', { type: 'submit' }, 'Consultar frete');
  const formulario = el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    cotar.disabled = true;
    frete.textContent = 'Consultando opções para uma unidade…';
    try {
      const r = await api('/api/compras/frete', { id: oferta.id, cep: cep.value }, 105000);
      frete.replaceChildren(...(r.opcoes.length ? [el('ul', {}, r.opcoes.map((o) => el('li', {}, [
        o.nome, reais(o.custo / 100), o.data ? 'Estimativa ' + o.data.split('-').reverse().join('/') : o.prazo ? 'Prazo '+o.prazo.min+'–'+o.prazo.max+' dias'+(o.prazo.uteis?' úteis':'') : '',
      ].filter(Boolean).join(' · '))))] : [vazio('A loja não retornou uma opção de frete para este CEP.')]));
    } catch (e) {
      if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.');
      frete.textContent = e.status ? e.message : 'Consulta indisponível agora.';
    } finally { cotar.disabled = false; }
  } }, el('div', { class: 'botoes' }, el('label', {}, 'CEP de entrega', cep), cotar), frete);
  const conferirViva=oferta.fonte==='navegador'?el('button',{type:'button',onclick:async()=>{
    const token=csrf,origem=cotacaoCompras;conferirViva.disabled=true;resultado.textContent='Conferindo identidade e preço…';
    try{
      const r=await api('/api/compras/oferta-viva',{id:oferta.id},105000);
      if(csrf!==token||cotacaoCompras!==origem)return;
      cotacaoCompras={...origem,ofertasAoVivo:(origem.ofertasAoVivo||[]).map(o=>o.id===oferta.id?r.oferta:o)};
      avisar(r.texto);recarregarTelaCompras();
    }catch(e){if(csrf===token){if(e.status===401)abrirLogin('Sua sessão expirou.');else resultado.textContent=e.message;}}
    finally{conferirViva.disabled=false;}
  }},'Conferir vendedor, variante e preço'):null;
  return el('div', {}, oferta.podeConferir?consultar:conferirViva, resultado, dobra('frete-' + oferta.id, 'Frete para uma unidade', formulario));
}

const PAGAMENTOS_CARRINHO = { pix: 'Pix', aVista: 'Cartão à vista', parcelado: 'Cartão parcelado' };

function totaisPorPagamento(g) {
  const p = g.pagamentos || {};
  return Object.entries(PAGAMENTOS_CARRINHO).flatMap(([id, forma]) => Number.isSafeInteger(p[id]) ? [
    el('p', { class: 'suave' }, forma + ' · ' + reais(p[id] / 100) +
      (id === 'parcelado' && p.parcelas ? ' em ' + p.parcelas + ' vezes' : '')),
  ] : []);
}

function compararPagamentoCarrinho(c) {
  if (!c.cenarios?.length) return null;
  return secao('pagamentos-carrinho', 'Comparar pagamentos do carrinho',
    el('p', { class: 'suave' }, 'Comparação dos totais informados, sem comprovar limite, elegibilidade ou valor final. Confira antes de pagar.'),
    lista(c.cenarios.map(({ id, nome, total, escolhas }, i) => el('article', { class: 'item linha' },
      el('div', {}, el('strong', {}, nome),
        i && total > c.cenarios[0].total ? vazio(reais((total - c.cenarios[0].total) / 100) + ' a mais que ' + c.cenarios[0].nome) : null,
        id === 'misto' && escolhas?.length ? el('ul', {}, escolhas.map((e) => el('li', {},
          (c.capacidade.find((l) => l.id === e.loja)?.nome || e.loja) + ': ' + e.nome + ' ' + reais(e.total / 100) +
          (e.parcelas ? ' em ' + e.parcelas + ' vezes' : '')))) : null,
        id === 'pix' && numeroDisponivel(c.disponivel) ?
          vazio('Disponível estimado depois do Pix: ' + reais((c.disponivel - total) / 100)) : null),
      el('span', { class: 'valor' }, reais(total / 100))))));
}

function valoresPorLoja(g, nome, revisao) {
  const chave = 'custos-' + g.loja;
  const campos = [['frete', 'Frete'], ['taxas', 'Taxas'], ['desconto', 'Desconto']].map(([k, rotulo]) => {
    const c = campo(chave + '-' + k, 'input', { inputmode: 'decimal', maxlength: 10, placeholder: 'A confirmar' });
    if (!rascunhos.has(c.dataset.foco)) c.value = Number.isSafeInteger(g[k]) ? (g[k] / 100).toFixed(2).replace('.', ',') : '';
    return { k, c, no: el('label', {}, rotulo, c) };
  });
  const pagamentos = Object.entries(PAGAMENTOS_CARRINHO).map(([k, forma]) => {
    const c = campo(chave + '-' + k, 'input', { inputmode: 'decimal', maxlength: 10, placeholder: 'A confirmar' });
    const valor = g.pagamentos?.[k];
    if (!rascunhos.has(c.dataset.foco)) c.value = Number.isSafeInteger(valor) ? (valor / 100).toFixed(2).replace('.', ',') : '';
    return { k, c, no: el('label', {}, 'Total no ' + forma, c) };
  });
  const parcelas = campo(chave + '-parcelas', 'input', { type: 'number', min: 2, max: 24, step: 1 });
  if (!rascunhos.has(parcelas.dataset.foco)) parcelas.value = g.pagamentos?.parcelas ?? '';
  return el('article', { class: 'item' },
    el('div', { class: 'linha' }, el('strong', {}, nome), el('span', {}, 'Subtotal ' + reais(g.subtotal / 100))),
    el('p', { class: 'suave' }, g.total === null ? 'Total a confirmar' : 'Total informado: ' + reais(g.total / 100)),
    totaisPorPagamento(g),
    g.em ? el('p', { class: 'suave' }, 'Atualizado ' + quandoLeitura(g.em)) : null,
    dobra(chave, 'Registrar valores da loja',
      el('p', { class: 'suave' }, 'Use zero quando a loja confirmar que não há cobrança ou desconto. Deixe o campo em branco enquanto faltar o valor.'),
      el('div', { class: 'campos' }, campos.map(({ no }) => no)),
      el('p', { class: 'suave' }, 'Para comparar pagamentos, informe os valores finais da loja, já com frete, taxas e descontos.'),
      el('div', { class: 'campos' }, pagamentos.map(({ no }) => no), el('label', {}, 'Quantidade de parcelas', parcelas)),
      botao('Salvar valores', () => parcelas.reportValidity() ? ({
        acao: 'condicoes', loja: g.loja, revisao, ...Object.fromEntries(campos.map(({ k, c }) => [k, c.value])),
        pagamentos: { ...Object.fromEntries(pagamentos.map(({ k, c }) => [k, c.value])), parcelas: parcelas.value },
      }) : null, { rota: '/api/compras', chave: chave + '-salvar', aoDar: () => limparCampos(...[...campos, ...pagamentos].map(({ c }) => c), parcelas) })));
}

/** Resultado da busca nos apps em cartões por produto e loja, em vez de um parágrafo único. */
function resultadoPesquisaApps(r, loja = new Map()) {
  const itens = r.appsResultado?.itens || [];
  if (!itens.length) return el('p', { class: 'quebra' }, r.textoApps || '');
  return el('div', {},
    itens.map((it) => el('div', { class: 'casa-pesquisa-apps' },
      el('h4', { class: 'nome' }, maiuscula(it.termo)),
      (it.porLoja || []).length ? (it.porLoja || []).map((o) => el('article', { class: 'item' },
        el('div', { class: 'preco-topo' }, el('strong', { class: 'preco-principal' }, reais(o.preco)),
          o.unitario ? el('span', { class: 'preco-referencia' }, reais(o.unitario.valor) + ' por ' + o.unitario.rotulo) : null),
        el('p', { class: 'suave' }, (loja.get(o.loja) || nomeLoja(o.loja)) + ' · ' + (o.produto || it.termo) + ' · ' + (o.frete === 0 ? 'frete grátis' : Number.isFinite(o.frete) ? 'frete ' + reais(o.frete) : 'frete não informado') + (o.kit ? ' · é kit' : '')),
        el('div', { class: 'botoes' }, o.link ? linkExterno(o.link, ['anuncio', 'produto'].includes(o.linkTipo) ? 'Ver anúncio' : 'Ver busca na loja', 'bt') : null)))
        : it.melhor ? el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, it.melhor.produto), el('strong', {}, reais(it.melhor.preco))))
        : el('p', { class: 'suave' }, it.semOfertaAdequada ? 'Sem anúncio compatível com a marca, o tipo e a medida do pedido.' : (it.texto || 'Sem oferta nos apps.'))),
      (it.lojasResultado || []).length ? el('p', { class: 'suave' }, it.lojasResultado.map((l) => nomeLoja(l.loja) + ': ' + (l.estado === 'ok' ? 'preço compatível' : l.estado === 'sem_resultado' ? (l.motivo || 'sem resultado') : 'falha (' + (l.motivo || 'sem resposta') + ')')).join(' · ')) : null,
    ),
    el('p', { class: 'suave' }, 'Links válidos ficam salvos em Casa › Links para comprar.'));
}

function abaCarrinho(id) {
  const { dados: c, erro } = painelCompras.id === id ? painelCompras : {};
  const consultarNovamente = el('button', { type: 'button', onclick: () => carregarCompras() }, 'Atualizar carrinho');
  if (!c) return secao('carrinho', 'Carrinho', erro ? vazio('Carrinho indisponível agora.') : vazio('Carregando carrinho…'), erro ? consultarNovamente : null);
  const loja = new Map(c.capacidade.map((l) => [l.id, l.nome]));
  const fazer = (rotulo, acao, args = {}, opcoes = {}) => botao(rotulo, { acao, revisao: c.revisao, ...args }, { rota: '/api/compras', ...opcoes });
  if (id) return revisoesDeCompra(c, loja, fazer, id);
  const nome = campo('carrinho-nome', 'input', { maxlength: 120, placeholder: 'Nome do produto', list: 'carrinho-produtos' });
  const listaCatalogo = el('datalist', { id: 'carrinho-produtos' }, (c.catalogo || []).map((e) => el('option', { value: e.nome }, [e.marca, e.qtdPacote != null ? String(e.qtdPacote).replace('.', ',') + ' ' + (e.unPacote || 'un') : null].filter(Boolean).join(' · '))));
  const qtd = campo('carrinho-qtd', 'input', { type: 'number', min: 1, max: 99, step: 1, required: true });
  if (!rascunhos.has('carrinho-qtd')) qtd.value = '1';
  const un = campo('carrinho-un', 'select', { 'aria-label': 'Unidade escolhida' });
  un.append(...[['', 'Unidade do cadastro (se houver)'], ['un', 'Unidade'], ['pacote', 'Pacote'], ['kg', 'Quilo'], ['g', 'Grama'], ['l', 'Litro'], ['ml', 'Mililitro']].map(([k, r]) => el('option', { value: k }, r)));
  const adicionar = botao('Adicionar item', () => qtd.reportValidity() ? { acao: 'adicionar', revisao: c.revisao, nome: nome.value, qtd: qtd.value, ...(un.value ? { un: un.value } : {}) } : null,
    { chave: 'carrinho-adicionar', rota: '/api/compras', classe: 'on', aoDar: () => limparCampos(nome, qtd) });
  const itens = c.itens.map((i) => {
    const chave = 'carrinho-qtd-' + i.id;
    const numero = campo(chave, 'input', { type: 'number', min: 1, max: 99, step: 1, required: true });
    if (!rascunhos.has(chave)) numero.value = i.qtd;
    return el('article', { class: 'item' }, el('div', { class: 'linha' },
      el('strong', { class: 'nome' }, i.nome), el('strong', {}, i.previsto === null ? 'Preço a definir' : reais(i.previsto / 100))),
      el('p', { class: 'suave' }, [i.qtd == null ? 'Quantidade a comprar: quantidade a confirmar' : 'Quantidade a comprar: ' + i.qtd, ' × ' + i.nome + ' (' + (i.un || 'unidade') + ')',
        i.qtdPacote != null ? 'pacote do cadastro: ' + i.qtdPacote + ' ' + (i.unPacote || 'un') : null,
        i.conteudoTotal != null ? 'conteúdo total: ' + i.conteudoTotal + ' ' + (i.unPacote || 'un') : null].filter(Boolean).join(' · ')),
      el('p', { class: 'suave' }, i.oferta
        ? 'Preço do pacote ' + reais(i.oferta.preco / 100) + ' · total parcial ' + reais(i.previsto / 100)
        : 'Preço do pacote a definir (não entra no subtotal)'),
      i.ofertaIncompativel ? el('p', { class: 'suave erro' }, 'Anúncio incompatível com o item (' + i.ofertaIncompativel + '); o preço fica fora do subtotal.') : null,
      i.oferta ? el('p', { class: 'suave' }, [loja.get(i.oferta.loja) || nomeLoja(i.oferta.loja), i.oferta.nome !== i.nome ? 'anúncio: ' + i.oferta.nome : null,
        i.oferta.similar ? 'Anúncio similar' : null, i.oferta.kit ? 'é kit, confira a quantidade' : null,
        i.atualizado ? 'Conferido ' + quandoLeitura(i.oferta.leitura) : 'Preço sem conferência recente'].filter(Boolean).join(' · ')) : null,
      el('div', { class: 'botoes' }, el('label', {}, 'Quantidade', numero),
        botao('Salvar quantidade', () => numero.reportValidity() ? { acao: 'quantidade', revisao: c.revisao, id: i.id, qtd: numero.value } : null,
          { chave: 'carrinho-salvar-' + i.id, rota: '/api/compras', aoDar: () => limparCampos(numero) }),
        el('button', { type: 'button', class: 'bt', onclick: () => { rascunhos.set('compras-busca', i.nome); rascunhos.set('compras-pesquisa', i.nome); q.value = i.nome; q.scrollIntoView({ block: 'center' }); q.focus(); } }, 'Comparar lojas'),
        fazer('Tirar', 'remover', { id: i.id }, { pergunta: 'Tirar “' + i.nome + '” do carrinho?' })));
  });
  const q = campo('compras-pesquisa', 'input', { type: 'search', minlength: 2, maxlength: 120, required: true, 'aria-label': 'Produto para pesquisar' });
  const r = cotacaoCompras;
  const montarOfertas = (listaOfertas) => (listaOfertas || []).map((o) => {
    const seletor = campo('compras-destino-' + o.id, 'select', { 'aria-label': 'Item do carrinho para vincular à oferta' });
    seletor.append(el('option', { value: '' }, 'Adicionar novo item'),
      ...c.itens.map((i) => el('option', { value: String(i.id) }, 'Usar em ' + i.nome)));
    seletor.value = rascunhos.get('compras-destino-' + o.id) || '';
    return el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, o.nome), el('strong', {}, reais(o.preco / 100))),
      el('p', { class: 'suave' }, [loja.get(o.loja) || nomeLoja(o.loja), o.fonte === 'navegador' ? 'Ao vivo · variante a conferir' : o.similar ? 'Produto similar' : '', o.leitura ? 'Conferido ' + quandoLeitura(o.leitura) : 'Preço sem conferência recente',
        o.unitario === null ? '' : reais(o.unitario / 100) + ' por ' + o.unidade].filter(Boolean).join(' · ')),
      o.fonte === 'navegador' ? el('p', { class: 'suave' }, ['Vendedor: '+(o.vendedor||'a conferir'),'Variante: '+(o.variante||'a conferir'),o.disponivel===true?'Estoque indicado':o.disponivel===false?'Indisponível':'Estoque não confirmado'].join(' · ')) : null,
      o.fonte === 'navegador' ? el('p', { class: 'suave' }, [o.frete === 0 ? 'Frete grátis' : o.frete != null ? 'Frete ' + reais(o.frete / 100) + ' · total ' + reais((o.preco + o.frete) / 100) : 'Frete a confirmar no anúncio', o.entrega, o.freteCondicao].filter(Boolean).join(' · ')) : null,
      consultaDaOferta(o),
      o.historico?.length > 1 ? el('p', { class: 'suave' }, 'Últimas leituras: ' + o.historico.slice(-3).map(h=>reais(h.preco/100)).join(' · ')) : null,
      el('div', { class: 'botoes' }, linkExterno(o.url, 'Ver anúncio', 'bt'), seletor, botao('Escolher esta oferta', () => {
        if (o.disponivel === false) { avisar('Anúncio indisponível.', true); return null; }
        if (o.similar && !confirm('Usar o produto similar “' + o.nome + '”? Confira a variante e a embalagem.')) return null;
        return { acao: seletor.value ? 'escolher' : 'adicionar', oferta: o.id, revisao: c.revisao, id: seletor.value, qtd: 1 };
      }, { rota: '/api/compras', chave: 'compras-oferta-' + o.id })));
  });
  return [
    secao('carrinho', 'Carrinho de planejamento (interno)',
      el('p', { class: 'suave' }, 'Este é o carrinho interno de planejamento, não o carrinho da loja. O subtotal conhecido é uma referência; a compra, o frete final e o pagamento continuam no app da loja.'),
      erro ? el('div', { class: 'cartao' }, vazio('Exibindo a última leitura do carrinho.'), consultarNovamente) : null,
      el('div', { class: 'resumo-areas' },
        el('div', { class: 'cartao' }, el('strong', {}, 'Subtotal conhecido'),
          el('p', { class: 'g' }, !c.itens.length ? 'Sem itens planejados' : c.itens.length > c.semPreco ? reais(c.subtotal / 100) : 'A definir'),
          el('p', { class: 'suave' }, !c.itens.length
            ? 'Nenhum item planejado: não há custo de reposição enquanto o carrinho estiver vazio.'
            : [c.semPreco ? quantidade(c.semPreco, 'item sem preço', 'itens sem preço') : '', c.desatualizados ? quantidade(c.desatualizados, 'preço a conferir', 'preços a conferir') : '',
              c.total === null ? 'Total com frete, taxas e descontos a confirmar' : 'Total com os valores informados: ' + reais(c.total / 100),
              'O total final é o exibido no app da loja.'].filter(Boolean).join(' · '))),
        ),
      el('div', { class: 'botoes' }, fazer('Importar lista de reposição', 'importar'), atalho('casa/lista', 'Abrir reposição')),
      el('p', { class: 'suave' }, 'Importar a reposição de novo não duplica itens; o que já está a caminho fica de fora. Sem histórico de consumo, a quantidade fica a confirmar em vez de supor 1 pacote.'),
      dobra('carrinho-novo', 'Adicionar item', el('div', { class: 'campos' }, el('label', {}, 'Produto (se for do cadastro, a embalagem acompanha)', nome), el('label', {}, 'Quantidade', qtd), el('label', {}, 'Unidade', un)), listaCatalogo, adicionar),
      itens.length ? lista(itens) : null,
      c.grupos.length ? dobra('carrinho-subtotais', 'Valores por marketplace',
        lista(c.grupos.map((g) => valoresPorLoja(g, loja.get(g.loja), c.revisao)))) : null),
    compararPagamentoCarrinho(c),
    // Sem o site das lojas (pedido do dono, 17/12): carrinho externo, cestas, cupom e checkout ficam escondidos.
    c.siteDasLojas ? carrinhosExternos(c) : null,
    c.siteDasLojas ? painelCestasP3(c) : null,
    painelPosCompraP3(c),
    (() => {
      const lojas = c.capacidade || [];
      const valorDe = (l, nome) => { const m = (l.matriz || []).find((x) => x.nome === nome); return m ? textoSimples(String(m.estado || '').replace(new RegExp('^\\s*' + String(nome).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:\\s*', 'i'), '')) : ''; };
      const etapas = [...new Set(lojas.flatMap((l) => (l.matriz || []).map((m) => m.nome)))];
      const comuns = etapas.filter((nome) => lojas.every((l) => valorDe(l, nome) === valorDe(lojas[0], nome)));
      const diferentes = etapas.filter((nome) => !comuns.includes(nome));
      const fazDe = (l, nomes) => (l.matriz || []).filter((m) => nomes.includes(m.nome) && !/^(?:Você|No site|No app)/i.test(String(m.estado || '')));
      const voceDe = (l, nomes) => (l.matriz || []).filter((m) => nomes.includes(m.nome) && /^(?:Você|No site|No app)/i.test(String(m.estado || '')));
      const listaCurta = (itens) => el('ul', { class: 'casa-fontes' }, itens.map((m) => el('li', {}, m.nome + ': ' + textoSimples(String(m.estado || '')))));
      return dobra('compras-capacidades', 'O que cada loja permite',
        el('p', { class: 'suave' }, 'Regras comuns a todas as lojas e diferenças reais; o que depende de você ou do app fica escrito, sem prometer automação nem carrinho externo.'),
        lojas.some((l) => l.verificacao) ? lista(lojas.filter((l) => l.verificacao).map((l) => el('article', { class: 'item' },
          el('strong', {}, l.nome), el('p', { class: 'suave' }, 'Login na loja: ' + textoSimples(String(l.verificacao.estado || '').replaceAll('_', ' ')) + (l.verificacao.verificadoEm ? ' · conferido ' + quandoLeitura(l.verificacao.verificadoEm) : ''))))) : null,
        comuns.length ? el('div', { class: 'item' }, el('strong', {}, 'Comum a todas:'),
          el('div', { class: 'casa-capacidade-listas' },
            el('div', {}, el('h4', {}, 'A Ponte faz'), listaCurta(fazDe(lojas[0], comuns))),
            el('div', {}, el('h4', {}, 'Você faz no aplicativo'), listaCurta(voceDe(lojas[0], comuns))))) : null,
        diferentes.length ? el('div', { class: 'casa-matriz-rolagem' }, el('div', { class: 'casa-matriz casa-capacidades' },
          el('p', { class: 'suave' }, 'Diferenças por loja:'),
          lojas.map((l) => el('article', { class: 'item casa-capacidade-loja' },
            el('strong', {}, l.nome),
            el('div', { class: 'casa-capacidade-listas' },
              el('div', {}, el('h4', {}, 'A Ponte faz'), listaCurta(fazDe(l, diferentes))),
              el('div', {}, el('h4', {}, 'Você faz no aplicativo'), listaCurta(voceDe(l, diferentes)))))))) : null);
    })(),
    secao('pesquisar-lojas', 'Comparar lojas',
      el('p', { class: 'suave' }, 'A mesma busca e a mesma medida para as três lojas; cada loja mostra seu estado (compatível, sem resultado, falhou ou pendente), preço, unidade, tamanho, link e data.'),
      el('form', { class: 'busca-form', onsubmit: (ev) => { ev.preventDefault(); rascunhos.set('compras-busca', q.value); buscarCompras(q.value, !c.siteDasLojas); } },
        q, el('button', { type: 'submit', class: 'on' }, c.siteDasLojas ? 'Pesquisar acompanhados' : 'Pesquisar nos apps'),
        c.siteDasLojas ? el('button', { type: 'button', onclick: () => { if(q.reportValidity() && r?.situacao !== 'carregando') buscarCompras(q.value, true); } }, 'Pesquisar nas lojas ao vivo') : null),
      r?.situacao === 'carregando' ? el('p', { role: 'status' }, r.aoVivo ? (c.siteDasLojas ? 'Consultando as três lojas. Resultados podem ser parciais.' : 'Procurando nos apps do celular. Leva uns minutos.') : 'Consultando preços acompanhados…') : null,
      r?.situacao === 'erro' ? el('button', { type: 'button', onclick: () => buscarCompras(r.termo,r.aoVivo) }, 'Tentar novamente') : null,
      r?.situacao === 'pronta' ? el('div', {},
        r.aoVivo && r.pelosApps ? el('div', {}, el('h3', {}, 'Nos apps das lojas'), resultadoPesquisaApps(r, loja), atalho('casa/links', 'Ver links salvos')) :
        r.aoVivo ? el('div', {}, el('h3', {}, 'Ofertas ao vivo'), r.motivo ? vazio(r.motivo) : null,
          el('ul', {}, (r.lojasConsultadas||[]).map(l=>el('li', {}, (loja.get(l.loja)||nomeLoja(l.loja))+': '+({consultada:'consultada',sem_resultado:'sem anúncios identificados',bloqueio:'login ou verificação necessária',indisponivel:'indisponível',prazo_excedido:'prazo excedido'}[l.situacao]||'não confirmada')))),
          r.ofertasAoVivo?.length ? lista(montarOfertas(r.ofertasAoVivo)) : vazio('Nenhuma oferta ao vivo confirmada. Use os links oficiais.'),
          r.comparacao?.nota ? vazio(r.comparacao.nota) : null,
          r.otimizacaoCarrinho?.totalEstimado != null ? vazio('Estimativa de envios individuais: '+reais(r.otimizacaoCarrinho.totalEstimado/100)) : null) : null,
        el('h3', {}, 'Ofertas acompanhadas'), r.ofertas?.length ? lista(montarOfertas(r.ofertas)) : vazio('Nenhuma oferta acompanhada corresponde à busca.'),
        c.siteDasLojas ? el('div', { class: 'botoes' }, (r.links || []).map((l) => linkExterno(l.url, l.nome, 'bt'))) : null) : null),
    revisoesDeCompra(c, loja, fazer),
  ];
}

/** Equipamentos da casa: garantias, manutenções preventivas e histórico (T-0235 R11/R13). */
function equipamentosDaCasa(d) {
  const eq = (d.dia && d.dia.equipamentos) || [];
  const venc = (d.dia && d.dia.vencimentosCasa) || { garantiasVencidas: [], garantiasVencendo: [], preventivasVencidas: [], preventivasProximas: [] };
  const dataBR = (iso) => iso ? diaMes(iso) + '/' + iso.slice(0, 4) : '';
  const alertas = [
    ...venc.garantiasVencendo.map((g) => ({ tom: 'atencao', texto: 'Garantia de ' + g.nome + ' vence em ' + g.dias + (g.dias === 1 ? ' dia' : ' dias') + ' (' + dataBR(g.garantiaAte) + ')' })),
    ...venc.garantiasVencidas.map((g) => ({ tom: 'atencao', texto: 'Garantia de ' + g.nome + ' vencida em ' + dataBR(g.garantiaAte) })),
    ...venc.preventivasVencidas.map((m) => ({ tom: 'atencao', texto: m.nome + ': ' + m.tipo + ' vencida (' + dataBR(m.proximaEm) + ')' })),
    ...venc.preventivasProximas.map((m) => ({ tom: 'info', texto: m.nome + ': ' + m.tipo + ' até ' + dataBR(m.proximaEm) })),
  ];
  const nome = campoCasa('equip-nome', { required: true, maxlength: 60, placeholder: 'Ex.: Geladeira' });
  const marca = campoCasa('equip-marca', { maxlength: 40, placeholder: 'Marca' });
  const modelo = campoCasa('equip-modelo', { maxlength: 40, placeholder: 'Modelo' });
  const local = campoCasa('equip-local', { maxlength: 40, placeholder: 'Onde fica' });
  const compra = campoCasa('equip-compra', { type: 'date' });
  const garantia = campoCasa('equip-garantia', { type: 'number', min: 0, max: 120, placeholder: 'Meses' });
  const valor = campoCasa('equip-valor', { inputmode: 'decimal', placeholder: 'Valor pago' });
  const numero = (v) => { const s = String(v || '').trim().replace(',', '.'); return s && Number.isFinite(Number(s)) ? Number(s) : null; };
  const novo = formularioCasa('equip-novo', 'Cadastrar equipamento',
    () => nome.value.trim() && { acao: 'equipamentoNovo', nome: nome.value.trim(), marca: marca.value.trim(), modelo: modelo.value.trim(), local: local.value.trim(), compradoEm: compra.value || null, garantiaMeses: garantia.value === '' ? null : Number(garantia.value), valor: numero(valor.value) },
    ['Nome', nome], ['Marca', marca], ['Modelo', modelo], ['Onde fica', local], ['Data da compra', compra], ['Garantia (meses)', garantia], ['Valor pago (R$)', valor]);
  const cartoes = eq.map((e) => {
    const chave = 'equip-' + e.id;
    const manut = (e.manutencoes || []).map((m) => el('li', {}, dataBR(m.em) + ' — ' + m.tipo + (m.custo ? ' · ' + reais(m.custo) : '') + (m.quem ? ' · ' + m.quem : '')));
    const prev = (e.preventivas || []).map((p) => el('li', {}, p.tipo + ' a cada ' + p.aCadaMeses + ' meses · próxima ' + (p.proximaEm ? dataBR(p.proximaEm) : 'a definir')));
    const iTipo = campoCasa(chave + '-mtipo', { maxlength: 40, placeholder: 'Tipo (ex.: limpeza)' });
    const iData = campoCasa(chave + '-mdata', { type: 'date' });
    const iCusto = campoCasa(chave + '-mcusto', { inputmode: 'decimal', placeholder: 'Custo (R$)' });
    const registrar = formularioCasa(chave + '-manut', 'Registrar manutenção',
      () => ({ acao: 'manutencaoRegistrar', id: e.id, tipo: iTipo.value.trim(), em: iData.value || null, custo: numero(iCusto.value) }),
      ['Tipo', iTipo], ['Data', iData], ['Custo', iCusto]);
    const pTipo = campoCasa(chave + '-ptipo', { maxlength: 40, placeholder: 'Tipo (ex.: revisão)' });
    const pMeses = campoCasa(chave + '-pmeses', { type: 'number', min: 1, max: 60, placeholder: 'Meses' });
    const pUltima = campoCasa(chave + '-pultima', { type: 'date' });
    const preventiva = formularioCasa(chave + '-prev', 'Preventiva',
      () => pTipo.value.trim() && pMeses.value && { acao: 'preventivaConfigurar', id: e.id, tipo: pTipo.value.trim(), aCadaMeses: Number(pMeses.value), ultimaEm: pUltima.value || null },
      ['Tipo', pTipo], ['A cada (meses)', pMeses], ['Última feita em', pUltima]);
    return el('article', { class: 'cartao casa-equipamento' },
      el('div', { class: 'linha' }, el('h3', { class: 'nome' }, e.nome + (e.marca ? ' · ' + e.marca : '')), e.valor ? el('strong', {}, reais(e.valor)) : null),
      el('p', { class: 'suave' }, [e.modelo, e.local, e.compradoEm ? 'comprado em ' + dataBR(e.compradoEm) : ''].filter(Boolean).join(' · ') || 'Sem detalhes cadastrados.'),
      el('p', {}, etiqueta(e.garantia, e.garantia.indexOf('vencida') >= 0 ? 'atencao' : e.garantia.indexOf('até') >= 0 ? 'info' : 'neutro')),
      prev.length ? el('div', {}, el('h4', {}, 'Preventivas'), el('ul', { class: 'casa-fontes' }, prev)) : null,
      manut.length ? dobra(chave + '-hist', 'Manutenções (' + e.totalManutencoes + ')', el('ul', { class: 'casa-fontes' }, manut)) : null,
      dobra(chave + '-acoes', 'Registrar e prevenir', registrar, preventiva,
        botao('Remover', { acao: 'equipamentoRemover', id: e.id }, { classe: 'leve', pergunta: 'Remover ' + e.nome + ' do cadastro?', rotuloLongo: 'Remover ' + e.nome + ' do cadastro' })));
  });
  return secao('equipamentos', 'Equipamentos e manutenção',
    el('p', { class: 'suave' }, 'Cadastro dos equipamentos da casa: garantia, manutenção preventiva e histórico. Nada é comprado nem pago aqui.'),
    alertas.length ? el('div', { class: 'lista' }, alertas.map((a) => el('p', { class: 'item' }, etiqueta(a.tom === 'atencao' ? 'Atenção' : 'Em breve', a.tom), ' ', a.texto))) : null,
    eq.length ? el('div', { class: 'grade-precos casa-equipamentos' }, cartoes) : el('p', { class: 'suave' }, 'Nenhum equipamento cadastrado.'),
    dobra('equip-novo-dobra', 'Cadastrar equipamento', novo));
}

function comprasRegistradas(compras) {
  if (!compras.length) return secao('compras', 'Histórico de compras', el('p', { class: 'estado-vazio' }, 'Nenhum item de nota fiscal registrado nos últimos 90 dias. Envie uma foto ou um PDF com a legenda “nota” no WhatsApp.'));
  const busca = campoCasa('compras-busca', { type: 'search', 'aria-label': 'Buscar por produto ou loja', placeholder: 'Buscar por produto ou loja' });
  const criterio = campo('compras-ordem', 'select', { 'aria-label': 'Ordenar compras por' });
  criterio.append(el('option', { value: 'valor' }, 'Maior gasto'), el('option', { value: 'frequencia' }, 'Mais registros'), el('option', { value: 'recente' }, 'Compra mais recente'));
  criterio.value = rascunhos.get('compras-ordem') || 'valor';
  const linhas = el('tbody');
  const tabela = el('div', { class: 'lista' }, el('table', { class: 'tabela-compras' }, el('thead', {},
    el('tr', {}, el('th', { scope: 'col' }, 'Produto e origem'), el('th', { scope: 'col' }, 'Registros'), el('th', { scope: 'col' }, 'Total gasto'))), linhas));
  const contagem = el('span', { class: 'suave', role: 'status' });
  const semItens = el('p', { class: 'estado-vazio' }, 'Nenhum produto encontrado.');
  let limite = 20;
  const mais = el('button', { type: 'button', class: 'casa-mais-compras', onclick: () => { limite += 20; atualizar(); } }, 'Mostrar mais produtos');
  function atualizar() {
    const itens = compras.filter((m) => combinaBusca(m.nome + ' ' + (m.loja || '') + ' ' + (m.lojas || []).join(' '), busca.value));
    if (criterio.value === 'frequencia') itens.sort((a, b) => b.vezes - a.vezes);
    if (criterio.value === 'recente') itens.sort((a, b) => (b.ultima || '').localeCompare(a.ultima || ''));
    linhas.replaceChildren(...itens.slice(0, limite).map((m) => el('tr', {}, el('th', { scope: 'row' }, maiuscula(m.nome),
      el('small', { class: 'suave' }, 'Origem: nota fiscal' + (m.ultima ? ' · ' + diaMes(m.ultima) + (m.ultima.slice(0, 4) ? '/' + m.ultima.slice(0, 4) : '') : '') + ((m.lojas || []).length ? ' · ' + m.lojas.join(', ') : m.loja ? ' · ' + m.loja : '')),
      m.pacote ? el('small', { class: 'suave' }, [m.pacote.qtd != null ? 'Pacote/quantidade: ' + String(m.pacote.qtd).replace('.', ',') + ' ' + (m.pacote.un || 'un') : null,
        m.pacote.precoMedida ? 'Preço por medida: ' + m.pacote.precoMedida : null].filter(Boolean).join(' · ')) : null,
      m.obs ? el('small', { class: 'suave' }, m.obs) : null,
      m.lojaOriginal && m.lojaOriginal === m.loja ? botao('Dar nome a esta loja', () => {
        const apelido = window.prompt('Nome da loja', m.loja || m.lojaOriginal);
        return apelido?.trim() ? { acao: 'lojaApelido', loja: m.lojaOriginal, apelido } : null;
      }) : null),
      el('td', {}, m.vezes), el('td', { class: 'valor' }, reais(m.total)))));
    tabela.hidden = !itens.length;
    semItens.hidden = !!itens.length;
    mais.hidden = itens.length <= limite;
    contagem.textContent = quantidade(itens.length, 'produto', 'produtos');
  }
  for (const c of [busca, criterio]) c.addEventListener('input', () => { limite = 20; atualizar(); });
  atualizar();
  return secao('compras', 'Histórico de compras', el('p', { class: 'suave' }, 'Itens das notas fiscais dos últimos 90 dias, com origem e data. Notas não são somadas a gastos bancários sem conciliação.'),
    el('div', { class: 'ferramentas' }, busca, criterio, contagem), tabela, mais, semItens);
}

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

// ---------- Robô ----------
const NOMES_CHAT = {
  ocr: ['Texto de fotos e PDFs', 'Manda no número de avisos o texto lido de fotos e PDFs.'],
  status: ['Mensagens de andamento', 'Avisa no chat enquanto o robô analisa um pedido.'],
  detalhes: ['Respostas detalhadas', 'Inclui listas completas em pesquisas e notas.'],
};
const NOMES_PROCESSOS = {
  ponte: ['Ponte', 'Mensagens entre WhatsApp e Slack'],
  zap: ['Estação do WhatsApp', 'Conexão com a conta do WhatsApp'],
  ia: ['Estação de IA', 'Respostas dos modelos'],
  vigia: ['Monitoramento', 'Detecção de quedas e recuperação'],
};
function preferencia(a, rota, [titulo, descricao] = [maiuscula(a.nome)]) {
  return el('div', { class: 'item preferencia' }, el('div', {},
    el('h3', { class: 'nome' }, titulo), descricao ? el('p', { class: 'suave' }, descricao) : null),
  botao(a.ligado ? 'Ativado' : 'Desativado', { chave: a.chave, ligado: !a.ligado },
    { rota, classe: 'interruptor', rotuloLongo: titulo, extra: { role: 'switch', 'aria-checked': String(a.ligado) } }));
}
function preferenciasRobo(d) {
  const grupo = (titulo, opcoes, texto, rota, nomes, rodape) => opcoes.length ? el('div', { class: 'robo-preferencias-grupo' },
    el('div', { class: 'linha' }, el('h3', {}, titulo), el('span', { class: 'suave' }, opcoes.filter((a) => a.ligado).length + ' de ' + opcoes.length + ' ativados')),
    el('p', { class: 'suave' }, texto), lista(opcoes.map((a) => preferencia(a, rota, nomes?.[a.chave]))), rodape) : null;
  return secao('preferencias', 'Avisos', el('div', { class: 'robo-preferencias-grade' },
    grupo('Mensagens no chat', d.opcoes, 'Escolha quais detalhes aparecem nas respostas e nos avisos de andamento.', '/api/opcoes', NOMES_CHAT),
    grupo('Avisos que você recebe', d.avisos, 'Os lembretes que você pede sempre chegam.', '/api/avisos', null,
      dobra('avisos-em-lote', 'Alterar todos os tipos de aviso', el('div', { class: 'botoes' },
        botao('Ligar todos', { chave: 'todos', ligado: true }, { rota: '/api/avisos' }),
        botao('Desligar todos', { chave: 'todos', ligado: false }, { rota: '/api/avisos', pergunta: 'Desligar todos os avisos?' }))))),
    !d.opcoes.length && !d.avisos.length ? vazio('Nenhuma preferência disponível.') : null);
}

async function carregarRegistro(nome) {
  const requisicao = { nome, carregando: true };
  registro = requisicao;
  desenhar();
  try {
    const r = await api('/api/agentes/log?nome=' + encodeURIComponent(nome) + '&linhas=120');
    if (registro !== requisicao) return;
    registro = { nome, texto: r.texto || 'Nenhuma linha registrada.' };
    desenhar();
    const pre = document.querySelector('#registro-agente pre');
    if (pre) { pre.scrollTop = pre.scrollHeight; pre.focus(); }
  } catch (e) {
    if (registro !== requisicao) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else {
      registro = { nome, erro: e.status ? e.message : 'Não consegui carregar o registro.' };
      desenhar();
    }
  }
}

// ---------- aparelho (S20) ao vivo: só este pedaço da tela é refeito, sem mexer no resto ----------
const aparelho = { dados: null, serie: null, serieEm: 0, erro: '', lendo: false };
const gigas = (b) => (b / 1073741824).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' GB';
const noDiagnostico = () => destinoAtual().slice(0, 2).join('/') === 'robo/diagnostico';

function medidor(rotulo, valor, detalhe) {
  const tem = numeroDisponivel(valor), nivel = !tem ? '' : valor >= 90 ? 'alto' : valor >= 75 ? 'medio' : '';
  return el('div', { class: 'medidor' }, el('span', { class: 'medidor-nome' }, rotulo),
    el('div', { class: 'medidor-trilho', role: 'meter', 'aria-label': rotulo, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': tem ? String(valor) : null },
      el('i', { class: nivel, style: 'width:' + (tem ? valor : 0) + '%' })),
    el('strong', {}, tem ? valor + '%' : '—'), el('span', { class: 'suave medidor-detalhe' }, detalhe || ''));
}
function svg(tag, attrs = {}, ...filhos) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...filhos); return e;
}
/** Uma medida por gráfico, sempre de 0 a 100%. Buraco na linha = ponte parada naquele horário. */
function graficoDia(titulo, serie, campo, fim) {
  const L = 600, A = 120, inicio = fim - 86400000, x = (em) => (em - inicio) / 86400000 * L, y = (v) => A - v / 100 * A;
  const pontos = serie.filter((p) => numeroDisponivel(p[campo]) && p.em >= inicio);
  if (!pontos.length) return null;
  const trechos = [];
  for (const p of pontos) { const u = trechos.at(-1); if (u && p.em - u.at(-1).em <= 11 * 60000) u.push(p); else trechos.push([p]); }
  const hora = (em) => new Date(em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const valores = pontos.map((p) => p[campo]), ultimo = pontos.at(-1);
  const resumo = 'Agora ' + ultimo[campo] + '% · menor ' + Math.min(...valores) + '% · maior ' + Math.max(...valores) + '%';
  const leitura = el('span', { class: 'suave' }, resumo), guia = el('i', { class: 'grafico-guia', hidden: true });
  const desenho = svg('svg', { viewBox: '0 0 ' + L + ' ' + A, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    ...[0, 50, 100].map((v) => svg('line', { x1: 0, x2: L, y1: y(v), y2: y(v), class: 'grade' })),
    ...trechos.flatMap((t) => {
      const c = t.map((p) => x(p.em).toFixed(1) + ',' + y(p[campo]).toFixed(1));
      if (c.length === 1) c.push((x(t[0].em) + 2).toFixed(1) + ',' + y(t[0][campo]).toFixed(1));
      return [svg('polygon', { class: 'area', points: c[0].split(',')[0] + ',' + A + ' ' + c.join(' ') + ' ' + c.at(-1).split(',')[0] + ',' + A }), svg('polyline', { class: 'traco', points: c.join(' ') })];
    }));
  const mostrar = (ev) => {
    const r = area.getBoundingClientRect(), em = inicio + (ev.clientX - r.left) / r.width * 86400000;
    const p = pontos.reduce((a, b) => (Math.abs(b.em - em) < Math.abs(a.em - em) ? b : a));
    guia.hidden = false; guia.style.left = x(p.em) / L * 100 + '%'; leitura.textContent = hora(p.em) + ' · ' + p[campo] + '%';
  };
  const area = el('div', { class: 'grafico-dia', role: 'img', 'aria-label': titulo + ' nas últimas 24 horas. ' + resumo, onpointermove: mostrar, onpointerdown: mostrar,
    onpointerleave: () => { guia.hidden = true; leitura.textContent = resumo; } }, desenho, guia);
  return el('figure', { class: 'grafico' }, el('figcaption', {}, el('strong', {}, titulo), leitura),
    el('div', { class: 'grafico-corpo' }, el('div', { class: 'eixo-v suave', 'aria-hidden': 'true' }, el('span', {}, '100%'), el('span', {}, '50%'), el('span', {}, '0%')), area),
    el('div', { class: 'eixo-h suave', 'aria-hidden': 'true' }, ...[0, 6, 12, 18, 24].map((h) => el('span', {}, h === 24 ? 'agora' : hora(inicio + h * 3600000)))));
}
function partesAparelho() {
  const a = aparelho.dados;
  if (!a) return [el('p', { class: aparelho.erro ? 'erro' : 'suave', role: 'status' }, aparelho.erro || 'Medindo o aparelho…')];
  const b = a.bateria, m = a.memoria, ghz = (k) => (k / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dias = Math.floor(a.ligadoHa / 86400), horas = Math.floor(a.ligadoHa % 86400 / 3600), min = Math.floor(a.ligadoHa % 3600 / 60);
  return [
    el('p', { class: aparelho.erro ? 'erro' : 'suave' }, aparelho.erro || 'Ao vivo · ligado há ' + (dias ? quantidade(dias, 'dia', 'dias') + ' e ' : '') + horas + ' h' + (dias ? '' : ' ' + min + ' min')),
    el('div', { class: 'aparelho-grade' },
      el('div', { class: 'cartao' }, el('h3', {}, 'Processador'),
        ...a.nucleos.map((n) => medidor('Núcleo ' + n.numero, n.uso, n.agora && n.maximo ? ghz(n.agora) + ' de ' + ghz(n.maximo) + ' GHz' : '')),
        el('div', { class: 'medidor-total' }, medidor('Média', a.cpu))),
      el('div', { class: 'aparelho-coluna' }, el('div', { class: 'cartao' }, el('h3', {}, 'Memória'),
        m ? medidor('Memória', Math.round(m.usada / m.total * 100), gigas(m.usada) + ' de ' + gigas(m.total)) : vazio('Indisponível'),
        m && m.extraTotal ? medidor('Memória extra', Math.round(m.extraUsada / m.extraTotal * 100), gigas(m.extraUsada) + ' de ' + gigas(m.extraTotal)) : null,
        a.programas.length ? [el('p', { class: 'suave programas-titulo' }, 'Programas que mais usam (aproximado)'),
          el('ul', { class: 'programas' }, a.programas.map((p) => el('li', {}, el('span', {}, p.nome), el('strong', {}, Math.round(p.bytes / 1048576).toLocaleString('pt-BR') + ' MB'))))] : null),
      el('div', { class: 'cartao' }, el('h3', {}, 'Bateria'),
        b ? [el('p', { class: 'g' }, b.nivel + '%'), el('p', { class: b.naTomada ? 'suave' : 'aviso' }, b.carregando ? 'Carregando' : b.naTomada ? 'Na tomada' : 'Fora da tomada'),
          b.temperatura !== null ? el('p', { class: 'suave' }, 'Temperatura: ' + b.temperatura.toLocaleString('pt-BR') + ' °C') : null,
          b.saude ? el('p', { class: 'suave' }, 'Saúde: ' + ({ GOOD: 'boa', OVERHEAT: 'superaquecida', DEAD: 'ruim', COLD: 'fria', OVER_VOLTAGE: 'tensão alta' }[b.saude] || 'desconhecida')) : null]
          : el('p', { class: 'suave' }, 'Não consegui ler a bateria agora (o Termux:API precisa estar instalado e respondendo no S20). Tento de novo a cada minuto.')))),
  ];
}
function graficosAparelho() {
  const s = aparelho.serie || [], fim = aparelho.serieEm || Date.now();
  const g = [graficoDia('Processador', s, 'cpu', fim), graficoDia('Memória', s, 'mem', fim), graficoDia('Bateria', s, 'bat', fim)].filter(Boolean);
  if (!g.length) return aparelho.dados ? [el('h3', {}, 'Últimas 24 horas'), vazio('O gráfico começa a aparecer em alguns minutos.')] : [];
  const porHora = new Map();
  for (const p of s) porHora.set(new Date(p.em).setMinutes(0, 0, 0), p);
  const pc = (v) => (numeroDisponivel(v) ? v + '%' : '—');
  return [el('h3', {}, 'Últimas 24 horas'), el('div', { class: 'cartao graficos' }, g),
    dobra('aparelho-horas', 'Ver os números', lista([...porHora.values()].reverse().map((p) => el('div', { class: 'item linha' }, el('strong', {}, quandoLeitura(p.em)),
      el('span', { class: 'suave' }, 'Processador ' + pc(p.cpu) + ' · Memória ' + pc(p.mem) + (numeroDisponivel(p.bat) ? ' · Bateria ' + pc(p.bat) : ''))))))];
}
function secaoAparelho() {
  setTimeout(lerAparelho, 0);
  return el('div', { class: 'aparelho' }, el('div', { id: 'aparelho-vivo' }, partesAparelho()), el('div', { id: 'aparelho-dia' }, graficosAparelho()));
}
async function lerAparelho() {
  if (aparelho.lendo || !csrf || document.visibilityState !== 'visible' || !noDiagnostico()) return;
  aparelho.lendo = true;
  const comSerie = Date.now() - aparelho.serieEm > 5 * 60000;
  try {
    const r = await api('/api/aparelho' + (comSerie ? '?serie=1' : ''));
    aparelho.dados = r; aparelho.erro = '';
    if (r.serie) { aparelho.serie = r.serie; aparelho.serieEm = Date.now(); }
  } catch (e) {
    if (e.status === 401) { aparelho.lendo = false; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    aparelho.erro = e.status === 404 ? 'As medidas do aparelho não estão disponíveis.' : 'Não consegui medir agora. Tento de novo em instantes.';
  }
  aparelho.lendo = false;
  document.getElementById('aparelho-vivo')?.replaceChildren(...partesAparelho());
  if (comSerie) {
    const dia = document.getElementById('aparelho-dia'), dobraHoras = dia?.querySelector('[data-dobra]');
    if (dobraHoras) { if (dobraHoras.open) abertos.add('aparelho-horas'); else abertos.delete('aparelho-horas'); }
    dia?.replaceChildren(...graficosAparelho());
  }
}
setInterval(lerAparelho, 3000);


function diagnosticoRobo(d) {
  const s = d.servidor || {}, ia = d.ias;
  const tec = (d.agentes || []).map((a) => {
    const [nome, detalhe] = NOMES_PROCESSOS[a.nome] || [a.descricao];
    const aberto = registro?.nome === a.nome;
    const ver = el('button', { type: 'button', 'data-foco': 'registro-' + a.nome, 'aria-expanded': String(aberto), onclick: () => {
      if (aberto) { registro = null; desenhar(); } else carregarRegistro(a.nome);
    } }, aberto ? 'Fechar registro' : 'Ver registro');
    return el('article', { class: 'item processo-registro' }, el('div', { class: 'linha processo' },
      el('div', {}, el('h3', { class: 'nome' }, nome), detalhe ? el('p', { class: 'suave' }, detalhe) : null),
      etiqueta(a.vivo ? 'No ar' : 'Parado', a.vivo ? 'bom' : 'atencao'),
      a.vivo && (numeroDisponivel(a.pss) || numeroDisponivel(a.rss)) ? el('span', { class: 'suave' }, 'Memória ' + Math.round((numeroDisponivel(a.pss) ? a.pss : a.rss) / 1048576) + ' MB') : null,
      el('div', { class: 'botoes' }, ver,
        a.reiniciavel ? botao('Reiniciar', { nome: a.nome }, {
          rota: '/api/agentes/reiniciar', rotuloLongo: 'Reiniciar ' + nome, classe: 'leve',
          pergunta: 'Reiniciar ' + nome + '?' + (a.aviso ? '\n\n' + a.aviso : ''),
        }) : null)),
    aberto ? el('div', { id: 'registro-agente', class: 'registro-agente' },
      registro.carregando ? el('p', { class: 'suave', role: 'status' }, 'Carregando registro…')
        : el('div', {}, el('div', { class: 'linha' }, el('span', { class: 'suave' }, 'Últimas 120 linhas'),
          el('button', { type: 'button', class: 'leve', onclick: () => carregarRegistro(a.nome) }, registro.erro ? 'Tentar novamente' : 'Atualizar registro')),
        registro.erro ? el('p', { class: 'erro', role: 'alert' }, registro.erro)
          : el('pre', { class: 'log', tabindex: '0', 'aria-label': 'Registro de ' + nome }, registro.texto))) : null);
  });
  const uso = ia && ia.uso ? ia.uso.chamadas + ' chamadas de IA hoje' + (ia.uso.usd ? ' (US$ ' + Number(ia.uso.usd).toFixed(2) + ')' : '') : '';
  const sistema = [s.nome, s.plataforma, s.node && 'Node ' + s.node, s.processoMb && 'Robô usa ' + s.processoMb + ' MB', uso].filter(Boolean);
  const m = d.diagnostico;
  const fonte = (v, unidade) => numeroDisponivel(v) ? v + unidade : 'Indisponível';
  const historico = m?.historico?.slice(-12).reverse();
  const armazenamento = d.estadoDisco;
  return secao('diagnostico', 'Diagnóstico',
    armazenamento && !armazenamento.gravavel ? el('div', { class: 'destaque', role: 'status' },
      el('strong', {}, armazenamento.motivo),
      el('p', {}, 'As ações do painel e as rotinas estão pausadas desde ' + quandoLeitura(armazenamento.desde) + '.'),
      el('p', {}, 'No S20, confira o armazenamento e use o comando de diagnóstico do estado.'),
      el('code', {}, 'node estado-disco.js verificar')) : null,
    secaoAparelho(),
    m && !aparelho.dados && aparelho.erro ? el('div', { class: 'resumo-areas' }, ...[
      ['CPU', fonte(m.cpu, '%')], ['Temperatura da bateria', fonte(m.temperatura, ' °C')],
      ['Interfaces ativas', fonte(m.rede, '')],
    ].map(([n, v]) => el('div', { class: 'cartao' }, el('p', { class: 'suave' }, n), el('strong', { class: 'g' }, v)))) : null,
    historico?.length && aparelho.erro ? dobra('recursos-historico', 'Últimas leituras', lista(historico.map((i) => el('div', { class: 'item linha' },
      el('strong', {}, quandoLeitura(i.em)), el('span', { class: 'suave' }, 'CPU ' + fonte(i.cpu, '%') + ' · Memória livre ' + fonte(Math.round(i.memoriaLivre / 1048576), ' MB')))))) : null,
    el('h3', {}, 'Processos da ponte'),
    tec.length ? lista(tec) : el('p', { class: 'estado-vazio' }, 'Nenhum processo para exibir.'),
    sistema.length ? dobra('sistema', 'Informações do sistema', el('ul', { class: 'suave' }, sistema.map((t) => el('li', {}, t)))) : null);
}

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
let conexaoMercadoLivre = null, requisicaoConexaoMercadoLivre = null, formConexaoMercadoLivre = null;

function carregarConexaoMercadoLivre() {
  if (requisicaoConexaoMercadoLivre) return requisicaoConexaoMercadoLivre;
  const token = csrf;
  const r = api('/api/compras/conexao').then((dados) => {
    if (csrf === token) conexaoMercadoLivre = dados;
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else conexaoMercadoLivre = { erro: true };
  }).finally(() => {
    if (requisicaoConexaoMercadoLivre === r) requisicaoConexaoMercadoLivre = null;
    if (D && csrf === token && destinoAtual().slice(0, 2).join('/') === 'robo/integracoes') desenhar();
  });
  requisicaoConexaoMercadoLivre = r;
  return r;
}

function ajustarConexaoMercadoLivre(c) {
  const chave = JSON.stringify([c.revisao, c.ativa, c.podeEditar, c.compras]);
  if (formConexaoMercadoLivre?.chave === chave) return formConexaoMercadoLivre.no;
  const campos = [
    ['clientId', 'ID da aplicação', 'text'], ['clientSecret', 'Segredo da aplicação', 'password'],
    ['accessToken', 'Token de acesso', 'password'], ['refreshToken', 'Token de renovação', 'password'],
  ].map(([k, rotulo, type]) => {
    const entrada = el('input', { type, maxlength: 1024, autocomplete: type === 'password' ? 'new-password' : 'off',
      autocapitalize: 'off', spellcheck: 'false', 'data-foco': 'ml-credencial-' + k });
    return { k, entrada, no: el('label', {}, rotulo, entrada) };
  });
  const compras = el('input', { type: 'checkbox', checked: c.compras, 'data-foco': 'ml-permissao-compras' });
  const rota = '/api/compras/conexao';
  const no = el('div', { class: 'cartao' },
    el('p', { class: 'suave' }, 'Mantenha todos os campos vazios para mudar apenas a permissão de compras. Para trocar a credencial, preencha os dados da nova autorização.'),
    el('div', { class: 'campos' }, campos.map((i) => i.no)),
    el('label', {}, compras, ' Acompanhar pedidos da conta compradora'),
    botao('Salvar conexão', () => ({
      acao: 'salvar', revisao: c.revisao, compras: compras.checked,
      ...Object.fromEntries(campos.map(({ k, entrada }) => [k, entrada.value.trim()])),
    }), { rota, chave: 'ml-credencial-salvar', classe: 'on', aoDar: () => {
      for (const { entrada } of campos) entrada.value = '';
      formConexaoMercadoLivre = null;
    } }));
  formConexaoMercadoLivre = { chave, no };
  return no;
}

function conexaoDoMercadoLivre() {
  const c = conexaoMercadoLivre;
  const rota = '/api/compras/conexao';
  let conteudo;
  if (!c) conteudo = el('p', { class: 'suave', role: 'status' }, 'Carregando conexão…');
  else if (c.erro || c.indisponivel) conteudo = el('div', {}, vazio('A conexão do Mercado Livre está indisponível.'),
    el('button', { type: 'button', onclick: carregarConexaoMercadoLivre }, 'Tentar novamente'));
  else conteudo = el('div', {},
    el('p', { class: 'suave' }, c.configurada ? [c.ativa ? 'Ativa' : 'Pausada',
      c.renovacao ? 'Renovação disponível' : 'Token de acesso', c.compras ? 'Acompanhamento de compras habilitado' : ''].filter(Boolean).join(' · ') :
      'Aguardando configuração.'),
    c.transportePrivado ? c.podeEditar ? ajustarConexaoMercadoLivre(c) : vazio('A chave PONTE_SENHA habilita a edição cifrada da conexão.') :
      vazio('Abra o painel por HTTPS ou no endereço local do servidor para gerenciar credenciais.'),
    el('div', { class: 'botoes' },
      c.configurada && c.ativa && c.transportePrivado ? botao('Testar conexão', { acao: 'testar', revisao: c.revisao }, { rota }) : null,
      c.configurada && c.podeEditar ? botao(c.ativa ? 'Pausar conexão' : 'Reativar conexão',
        { acao: c.ativa ? 'pausar' : 'reativar', revisao: c.revisao }, { rota }) : null,
       c.configurada && c.podeEditar ? botao('Desconectar da Ponte', { acao: 'desconectar', revisao: c.revisao },
         { rota, pergunta: 'Desativar esta conexão e remover a credencial ativa local? Para revogar o acesso na loja, faça também a revogação na conta do Mercado Livre.' }) : null));
  return dobra('integracoes-mercado-livre', 'Gerenciar Mercado Livre', conteudo);
}

function abaIntegracoes(d) {
  const linhas = (d.integracoes || []).map((i) => el('article', { class: 'item' },
    el('div', { class: 'linha' }, el('strong', { class: 'nome' }, i.nome), etiqueta(i.teste?.ok === false ? 'Com erro' : i.estado, i.falhou || i.teste?.ok === false ? 'aviso' : i.teste?.ok ? 'bom' : 'neutro')),
    el('p', { class: 'suave' }, [i.capacidade, i.ultimoRecebido ? 'Último evento recebido ' + quandoLeitura(i.ultimoRecebido) : '',
      i.em ? (i.ultimoRecebido ? 'Último encaminhamento ' : 'Último sucesso ') + quandoLeitura(i.em) : '', i.falhou ? 'Falha na última tentativa' : ''].filter(Boolean).join(' · ')),
    i.teste ? el('p', { class: i.teste.ok ? 'suave' : 'aviso' }, i.teste.ok ? 'Teste deu certo ' + quandoLeitura(i.teste.em) : 'Último erro ' + quandoLeitura(i.teste.em) + ': ' + i.teste.erro) : null,
    !i.teste?.ok && i.teste?.sucesso ? el('p', { class: 'suave' }, 'Último sucesso ' + quandoLeitura(i.teste.sucesso)) : null,
    i.testavel && !i.teste && !i.em ? el('p', { class: 'suave' }, 'Ainda não foi testada.') : null,
    i.testavel ? el('div', { class: 'botoes' }, botao('Testar', { nome: i.nome }, { rota: '/api/integracoes/testar', rotuloLongo: 'Testar ' + i.nome })) : null));
  return secao('integracoes', 'Integrações', linhas.length ? lista(linhas) : vazio('Não há leitura disponível.'), conexaoDoMercadoLivre(),
    dobra('integracoes-google', 'Autorizar ou cancelar o Google',
      el('p', { class: 'suave' }, 'É feito no próprio celular do robô, com o seu login. Comandos para quem for fazer:'),
      el('code', {}, 'node google.js autorizar'), el('br'), el('code', {}, 'node google.js revogar')));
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
let painelMemoria = null, requisicaoMemoria = null;
function carregarMemoria() {
  if (requisicaoMemoria) return requisicaoMemoria;
  const token = csrf;
  const r = api('/api/memoria').then((dados) => {
    if (csrf === token) painelMemoria = dados;
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else painelMemoria = { ...painelMemoria, erro: true };
  }).finally(() => {
    if (requisicaoMemoria === r) requisicaoMemoria = null;
    if (D && csrf === token && destinoAtual().slice(0, 2).join('/') === 'robo/memoria') desenhar();
  });
  requisicaoMemoria = r;
  return r;
}
function abaMemoria() {
  const m = painelMemoria;
  if (!m) return secao('memoria', 'Memória da Ponte', el('p', { role: 'status' }, 'Carregando preferências…'));
  if (m.erro && !m.itens) return secao('memoria', 'Memória da Ponte', vazio('Não consegui ler as preferências.'),
    el('button', { type: 'button', onclick: () => carregarMemoria() }, 'Tentar novamente'));
  if (!m.disponivel) return secao('memoria', 'Memória da Ponte', vazio('Memória cifrada indisponível. Confira PONTE_SENHA no S20.'));
  const canais = { painel: 'Chat do painel', avisos: 'WhatsApp privado', meu: 'Grupo Meu' };
  const tipos = m.tipos || { preferencia: 'Preferência' };
  const formulario = (i) => {
    const chave = 'memoria-' + (i?.id || 'nova');
    const texto = campo(chave + '-texto', 'textarea', { maxlength: 420, rows: 3, required: true });
    const tags = campo(chave + '-tags', 'input', { maxlength: 180, placeholder: 'relatórios trabalho', required: true });
    if (!rascunhos.has(texto.dataset.foco)) texto.value = i?.texto || '';
    if (!rascunhos.has(tags.dataset.foco)) tags.value = i?.tags?.join(' ') || '';
    const perfil = campo(chave + '-perfil', 'select');
    perfil.append(el('option', { value: '' }, 'Preferência geral'),
      ...(m.perfis || []).map((nome) => el('option', { value: nome }, nome)));
    perfil.value = rascunhos.get(perfil.dataset.foco) ?? i?.perfil ?? '';
    const escolhas = Object.entries(canais).map(([canal, nome]) => {
      const caixa = campo(chave + '-canal-' + canal, 'input', { type: 'checkbox', checked: (i?.canais || ['painel']).includes(canal) });
      return { canal, caixa, no: el('label', {}, caixa, ' ' + nome) };
    });
    const tipo = campo(chave + '-tipo', 'select');
    tipo.append(...Object.entries(tipos).map(([value, label]) => el('option', { value }, label)));
    tipo.value = rascunhos.get(tipo.dataset.foco) ?? i?.tipo ?? 'preferencia';
    const projeto = campo(chave + '-projeto', 'input', { maxlength: 60, placeholder: 'Nome que aparece no pedido' });
    const expira = campo(chave + '-expira', 'input', { type: 'date' });
    const confianca = campo(chave + '-confianca', 'select');
    confianca.append(el('option', { value: 'confirmada' }, 'Confirmado'), el('option', { value: 'hipotese' }, 'Hipótese'));
    confianca.value = rascunhos.get(confianca.dataset.foco) ?? i?.confianca ?? 'confirmada';
    if (!rascunhos.has(projeto.dataset.foco)) projeto.value = i?.projeto || '';
    if (!rascunhos.has(expira.dataset.foco)) expira.value = i?.expira || '';
    const campos = [texto, tags, perfil, tipo, projeto, expira, confianca, ...escolhas.map(({ caixa }) => caixa)];
    return el('div', { class: 'cartao' },
      el('label', {}, 'Registro', texto),
      el('div', { class: 'campos' }, el('label', {}, 'Tipo', tipo), el('label', {}, 'Projeto (quando se aplicar)', projeto),
        el('label', {}, 'Confiança', confianca), el('label', {}, 'Válido até', expira)),
      el('label', {}, 'Palavras que aparecem no pedido', tags),
      el('label', {}, 'Perfil', perfil),
      el('fieldset', {}, el('legend', {}, 'Onde usar a preferência'), escolhas.map(({ no }) => no)),
      el('div', { class: 'botoes' },
        botao('Salvar registro', () => texto.reportValidity() && tags.reportValidity() ? {
          acao: 'salvar', tipo: tipo.value, projeto: projeto.value, confianca: confianca.value, expira: expira.value, id: i?.id, revisao: i?.revisao, texto: texto.value, tags: tags.value, perfil: perfil.value,
          canais: escolhas.filter(({ caixa }) => caixa.checked).map(({ canal }) => canal),
        } : null, { rota: '/api/memoria', classe: 'on', chave: chave + '-salvar', aoDar: () => limparCampos(...campos) }),
        i ? botao('Remover', { acao: 'apagar', id: i.id, revisao: i.revisao }, { rota: '/api/memoria', pergunta: 'Remover este registro?', aoDar: () => limparCampos(...campos) }) : null));
  };
  return secao('memoria', 'Memória da Ponte',
    el('p', {}, 'É o que o robô lembra sobre você, como preferências e decisões. Exemplo: "prefiro respostas curtas".'),
    el('p', { class: 'suave' }, 'Antes de responder, o robô procura aqui o que tem a ver com o seu pedido. Se uma anotação é de um projeto, cite o nome do projeto quando pedir.'),
    m.erro ? el('p', { class: 'aviso' }, 'Exibindo a última leitura.') : null,
    dobra('memoria-nova', 'Novo registro', formulario(null)),
    m.itens.length ? lista(m.itens.map((i) => el('article', { class: 'item' },
      el('div', { class: 'linha' }, etiqueta(tipos[i.tipo] || 'Preferência', 'neutro'),
        i.vencida ? etiqueta('Validade vencida', 'aviso') : i.confianca === 'hipotese' ? etiqueta('Hipótese', 'neutro') : null),
      el('p', {}, i.texto), el('p', { class: 'suave' }, [i.projeto, i.expira ? 'Validade ' + i.expira.split('-').reverse().join('/') : '',
        ...i.tags, i.perfil, ...(i.canais || ['painel']).map((c) => canais[c])].filter(Boolean).join(' · ')),
      dobra('memoria-editar-' + i.id, 'Editar ou remover', formulario(i))))) : vazio('Nenhum registro na memória.'));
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

const ROTINA_COM_PROBLEMA = new Set(['falhou', 'tempo excedido', 'interrompida', 'dependência indisponível']);
// o "armado" fica fora do botão: a tela pode ser redesenhada entre o primeiro e o segundo toque
let desligarArmadoEm = 0;
function cartaoAcessoExterno() {
  const armado = () => Date.now() - desligarArmadoEm < 8000;
  return el('div',{class:'cartao'},el('h3',{},'Acesso externo'),
    el('p',{class:'suave'},acessoRemotoAtivo?'Ligado por HTTPS. Para desligar são dois toques; depois só dá para religar no celular do robô.':'Desligado no painel local. A ativação só pode ser feita no S20.'),
    acessoRemotoAtivo ? el('button',{type:'button',class:'leve','data-foco':'desligar-externo',onclick:async(ev)=>{
      const b=ev.currentTarget;
      if(!armado()){desligarArmadoEm=Date.now();b.textContent='Confirmar: desligar agora';avisar('Toque de novo para desligar.',true);setTimeout(()=>{if(!armado()&&b.isConnected)b.textContent='Desligar acesso externo';},8100);return;}
      if(Date.now()-desligarArmadoEm<600) return;
      desligarArmadoEm=0;
      try { await api('/api/acesso-remoto/desligar',{}); acessoRemotoAtivo=false; abrirLogin(); raiz.replaceChildren(el('main',{class:'entrada'},el('div',{class:'cartao'},el('h1',{},'Acesso externo desligado'),el('p',{},'O robô continua funcionando. Para reativar, use o painel local no S20.')))); }
      catch(e){avisar('Não consegui confirmar o desligamento. Pare o túnel no S20.',true);}
    }},armado() ? 'Confirmar: desligar agora' : 'Desligar acesso externo') : null);
}
function abaRobo(d, parte) {
  const grupo = !parte || ['diagnostico', 'desempenho'].includes(parte) ? 'conexao' : parte === 'notificacoes' ? 'preferencias' : ['auditoria', 'autorizacoes', 'memoria'].includes(parte) ? 'historico' : parte;
  const NOMES = { conexao: '‹ Visão geral', preferencias: '‹ Avisos', historico: '‹ Histórico' };
  const voltar = parte && parte !== grupo ? el('div', { class: 'botoes' }, atalho('robo/' + grupo, NOMES[grupo], 'bt')) : null;
  const nav = subsecoes('robo', grupo, [['conexao', 'Visão geral'], ['assistente', 'Assistente'], ['preferencias', 'Avisos'], ['integracoes', 'Conexões'], ['historico', 'Histórico']]);
  nav.classList.add('casa-nav');
  const o = [cabecalho('Robô'), nav, voltar];
  const mais = (destino, nome, explica) => atalho(destino, [icone('•'), el('span', {}, el('strong', {}, nome), el('span', { class: 'suave' }, explica)), el('span', { class: 'seta', 'aria-hidden': 'true' }, '›')], 'atalho');
  if (parte === 'historico') return [...o, secao('historico', 'Histórico', el('div', { class: 'lista robo-atalhos' },
    mais('robo/auditoria', 'Registro do painel', 'Tudo o que foi feito aqui e quando'),
    mais('robo/autorizacoes', 'Autorizações', 'O que ainda espera o seu "sim" e o que você já autorizou'),
    mais('robo/memoria', 'Memória', 'Preferências suas que o robô guarda para lembrar nas próximas conversas')))];
  if (parte === 'preferencias') return [...o, el('div', { class: 'botoes' }, atalho('robo/notificacoes', 'Ver os avisos já enviados', 'bt')), secao('tema', 'Aparência', botaoTema()), preferenciasRobo(d)];
  // O assistente do WhatsApp é do robô inteiro (custo de IA, modelos, e-mails): mora aqui, não na Casa.
  if (parte === 'assistente') return [...o, d.dia ? assistenteDaCasa(d.dia.assistente) : vazio('A leitura do assistente está indisponível.')];
  if (parte === 'diagnostico') return [...o, diagnosticoRobo(d)];
  if (parte === 'desempenho') return [...o, ...[].concat(desempenhoRobo(d))];
  if (parte === 'notificacoes') return [...o, ...[].concat(centralNotificacoes(d))];
  if (parte === 'integracoes') return [...o, abaIntegracoes(d), cartaoAcessoExterno()];
  if (parte === 'auditoria') return [...o, abaAuditoria(d)];
  if (parte === 'autorizacoes') return [...o, abaAutorizacoes(d)];
  if (parte === 'memoria') return [...o, abaMemoria()];
  const s = d.servidor || {}, e = s.estacao || {}, ia = d.ias;
  const st = (n, t, classe = '', nota) => el('div', { class: 'cartao indicador' }, el('dt', {}, n), el('dd', { class: classe }, t),
    nota ? el('dd', { class: 'suave' }, nota) : null);
  const conectado = e.pronto && e.ok;
  // (o botão de tema fica no topo; ver botaoTema em atualizarCabecalho)
  const linhas = [st('WhatsApp', e.ok ? (e.pronto ? 'Conectado' : 'Desconectado') : 'Fora do ar', conectado ? 'ok' : 'aviso',
    conectado ? null : atalho('robo/diagnostico', 'Ver diagnóstico', 'robo-atalho'))];
  if (ia) {
    const disponivel = ia.claude?.estado === 'disponivel';
    linhas.push(st('Assistente', ia.modo === 'deepseek' ? 'DeepSeek ativo' : disponivel ? 'Claude disponível' : ia.claude?.voltaAs ? 'Claude volta às ' + ia.claude.voltaAs : 'Claude indisponível',
      disponivel || ia.modo === 'deepseek' ? 'ok' : 'aviso'));
  }
  if (s.memoria?.total > 0) {
    const uso = Math.round(Math.max(0, Math.min(1, 1 - s.memoria.livre / s.memoria.total)) * 100);
    linhas.push(st('Memória em uso', uso + '%', '', el('meter', { min: 0, max: 100, high: 90, optimum: 0, value: uso, 'aria-label': 'Memória em uso' })));
  }
  if (s.disco) linhas.push(st('Armazenamento livre', (s.disco.livre / 1073741824).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB'));
  o.push(secao('conexao', 'Conexão e servidor', el('dl', { class: 'indicadores' }, linhas),
    dobra('manutencao', 'Manutenção', el('div', { class: 'botoes' }, botaoReiniciar(), ia ? botao(ia.modo === 'deepseek' ? 'Voltar para o Claude' : 'Usar só o DeepSeek', { modo: ia.modo === 'deepseek' ? 'auto' : 'deepseek' }, { rota: '/api/ia' }) : null))));
  if (d.rotinas?.length) {
    const linha = (r) => el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, r.nome), etiqueta(({ 'aguarda dependência': 'Esperando outro serviço', 'dependência indisponível': 'Um serviço está fora do ar' })[r.situacao] || r.situacao || 'Programada', ROTINA_COM_PROBLEMA.has(r.situacao) ? 'aviso' : 'neutro')),
      r.ultima ? el('p', { class: 'suave' }, 'Última execução ' + new Date(r.ultima).toLocaleString('pt-BR')) : null,
      r.proxima && r.situacao !== 'executando' ? el('p', { class: 'suave' }, 'Próxima ' + new Date(r.proxima).toLocaleString('pt-BR')) : null);
    const comProblema = d.rotinas.filter((r) => ROTINA_COM_PROBLEMA.has(r.situacao));
    o.push(secao('rotinas', 'Rotinas automáticas', comProblema.length ? lista(comProblema.map(linha)) : el('p', { class: 'suave' }, 'Todas funcionando.'),
      dobra('rotinas-todas', 'Ver todas as rotinas (' + d.rotinas.length + ')', lista(d.rotinas.map(linha)))));
  }
  o.push(secao('mais', 'Mais detalhes', el('div', { class: 'lista robo-atalhos' },
    mais('robo/diagnostico', 'Diagnóstico', 'O que está ligado agora e os últimos erros'),
    mais('robo/desempenho', 'Desempenho', 'Quanto tempo o robô leva para responder'))));
  o.push(cartaoSenha());
  o.push(el('button', { type: 'button', class: 'leve', 'data-foco': 'sair', onclick: async () => {
    try { await api('/api/sair', {}); abrirLogin(); }
    catch (e) {
      if (e.status === 401) abrirLogin();
      else avisar('Não consegui encerrar a sessão. Tente novamente.', true);
    }
  } }, 'Sair do painel'));
  return o;
}

// ---------- Senha do painel ----------
function cartaoSenha() {
  const atual = campo('senha-atual', 'input', { type: 'password', autocomplete: 'current-password', required: true });
  const nova = campo('senha-nova', 'input', { type: 'password', autocomplete: 'new-password', minlength: '10', required: true });
  const confirma = campo('senha-confirma', 'input', { type: 'password', autocomplete: 'new-password', minlength: '10', required: true });
  const erro = el('p', { class: 'erro', role: 'alert', hidden: true });
  const codigo = exigeSegundoFator ? campo('senha-codigo', 'input', { type: 'text', autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: '6', required: true }) : null;
  const enviar = el('button', { class: 'on', type: 'submit' }, 'Redefinir senha');
  const form = el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    erro.hidden = true;
    if (nova.value.length < 10) { erro.textContent = 'A nova senha precisa ter pelo menos 10 caracteres.'; erro.hidden = false; return; }
    if (nova.value !== confirma.value) { erro.textContent = 'As senhas novas não conferem.'; erro.hidden = false; return; }
    if (emAcao) return;
    aoProcessar(true);
    enviar.disabled = true;
    enviar.textContent = 'Salvando…';
    try {
      const r = await api('/api/senha', { atual: atual.value, nova: nova.value, ...(codigo ? { codigo: codigo.value } : {}) });
      limparCampos(atual, nova, confirma, ...(codigo ? [codigo] : []));
      avisar(r.texto || 'Senha alterada.');
    } catch (e) {
      if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else { erro.textContent = e.status ? e.message : 'Sem conexão com o robô. Tente novamente.'; erro.hidden = false; }
    } finally {
      enviar.disabled = false;
      enviar.textContent = 'Redefinir senha';
      aoProcessar(false);
    }
  } }, el('label', {}, 'Senha atual', atual), el('label', {}, 'Nova senha (mínimo 10 caracteres)', nova), el('label', {}, 'Repita a nova senha', confirma),
    codigo ? el('label', {}, 'Código do autenticador', codigo) : null, enviar, erro);
  return secao('senha', 'Senha do painel', el('div', { class: 'cartao' },
    el('p', { class: 'suave' }, 'Troque a senha de acesso ao painel. As outras sessões abertas serão encerradas.'), form));
}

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
    el('div', { class: 'linha' }, el('h2', { id: 'asp-estado-t' }, 'Estado'), e?.lidoEm ? el('span', { class: 'suave' }, 'lido ' + idadeDaLeitura(e.lidoEm)) : null),
    ...corpo,
    el('div', { class: 'botoes' }, el('button', { type: 'button', 'data-acao': true, 'aria-disabled': String(emAcao || a.lendoEstado), 'data-foco': 'asp-ler',
      onclick: () => { if (!emAcao && !aspiradorPainel.lendoEstado) lerEstadoAspirador(); } }, a.lendoEstado ? 'Lendo o robô…' : 'Ler estado agora')));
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

const telas = { busca: abaBusca, hoje: abaHoje, dinheiro: dinheiroComAtalhos, casa: abaCasa, aspirador: abaAspirador, arvore: abaArvore, robo: abaRobo };

const SECOES_DINHEIRO = [
  ['resumo', 'Visão geral'], ['projecao', 'Próximo mês'], ['contas', 'Contas'], ['cartoes', 'Cartões'], ['gastos', 'Gastos'], ['extrato', 'Extrato'], ['banco', 'Banco'], ['financiamentos','Financiamentos'],
];
const TITULOS_DINHEIRO = new Map([
  ['Contas a pagar', 'contas'], ['A receber', 'contas'],
  ['Cartões', 'cartoes'], ['Compras parceladas', 'cartoes'],
  ['Gastos', 'gastos'], ['O que foi este gasto?', 'gastos'], ['Compras por tipo', 'gastos'], ['Para onde foi o dinheiro', 'gastos'], ['Outros', 'gastos'],
  ['No banco, mês a mês', 'banco'],
]);

// FIN11: o horário e o estado de cada fonte do banco vêm do backend (estado.banco.leituras.*); o navegador não inventa hora de fonte.
const ESTADO_LEITURA = { atual: ['atual', 'bom'], desatualizado: ['desatualizado', 'aviso'], erro: ['erro na leitura', 'aviso'], nunca_lido: ['nunca lido', 'neutro'] };
const estadoDaLeitura = (leitura) => (ESTADO_LEITURA[leitura?.estado] ? leitura.estado : 'nunca_lido');
function leiturasPorFonte(d) {
  const lv = d?.dia?.livre?.leituras || {}, lb = d?.banco?.leituras || {};
  return [['Saldo', lv.saldo || lb.saldo], ['Faturas', d?.dia?.contas?.cartoes?.leituras?.faturas || lv.faturas || lb.faturas], ['Extrato', lb.extrato || lv.extrato]]
    .map(([nome, leitura]) => ({ nome, leitura, estado: estadoDaLeitura(leitura) }));
}
function textoLeituraPorFonte(d) {
  return 'Leitura por fonte: ' + leiturasPorFonte(d).map(({ nome, leitura, estado }) =>
    nome + ' ' + ESTADO_LEITURA[estado][0] + (leitura?.validaEm ? ' (lido ' + quandoLeitura(leitura.validaEm) + ')' : '')).join(' · ');
}
function fonteFinanceira(nome, leitura) {
  const em = leitura?.validaEm, estado = estadoDaLeitura(leitura), erro = !!leitura?.motivo;
  return el('div', {class:'fonte-financeira'}, el('div',{},el('strong',{},nome),
    el('div',{class:'suave'},em ? 'Última leitura válida: ' + quandoLeitura(em) : 'Sem leitura válida disponível'),
    leitura?.tentativaEm && erro ? el('div',{class:'suave'},'Última tentativa: '+quandoLeitura(leitura.tentativaEm)) : null),
    etiqueta(estado === 'atual' && em ? idadeDaLeitura(em) : ESTADO_LEITURA[estado][0], ESTADO_LEITURA[estado][1]));
}
function fontesFinanceiras(d) {
  const v = d.dia?.livre, b = d.banco || {};
  const l = v?.leituras || {}, lb = b.leituras || {};
  const saldo = l.saldo || lb.saldo || (v?.em ? {validaEm:v.em} : null);
  return el('details',{class:'cartao fontes-financeiras',open:abertos.has('fontes-financeiras'),'data-dobra':'fontes-financeiras'},
    el('summary',{'data-foco':'dobra-fontes-financeiras'},'Origem e atualização dos dados'),
    el('p',{class:'suave'},'Os valores refletem a última leitura válida, não uma consulta em tempo real ao banco. Previsões não representam dinheiro recebido.'),
    fonteFinanceira('Saldos e reservas',saldo),fonteFinanceira('Extrato bancário',lb.extrato || l.extrato),
    fonteFinanceira('Cartões e faturas',d.dia?.contas?.cartoes?.leituras?.faturas || l.faturas || lb.faturas),
    !b.conectado ? el('p',{class:'aviso'},'Integração bancária indisponível. Os registros locais podem continuar visíveis.') : null);
}
// Blocos menores da Visão geral. Com o cartão do saldo na tela (comCartoes), saldo, reservas, contas e faturas já estão
// nele e em "O que falta pagar"; o resultado do mês já está em "Como o mês fecha" quando ele mostra a sobra. Não repete.
function indicadoresFinanceiros(d, comCartoes = false) {
  const v=d.dia?.livre, c=d.dia?.contas, x=v?.composicao, k=c?.cartoes;
  const exibir = n => numeroDisponivel(n) ? reais(n) : 'Não disponível';
  const exibirTotal = n => numeroDisponivel(n) ? reais(n) : 'Sem dado'; // total pronto do backend: ausência não é zero
  const blocos = [
    comCartoes ? null : resumoArea('dinheiro/banco','Saldo em conta',exibir(x?.saldo?.emConta ?? v?.conta),'Última leitura válida do banco'),
    comCartoes ? null : resumoArea('dinheiro/banco','Reservas guardadas',exibir(x?.saldo?.guardado ?? v?.guardado),'Não é saldo em conta; resgate pode estar restrito'),
    comCartoes ? null : resumoArea('dinheiro/contas','Contas em aberto do mês',exibirTotal(x?.compromisso?.contasEmAberto ?? v?.abertas),'Compromissos considerados na estimativa'),
    comCartoes ? null : resumoArea('dinheiro/cartoes','Faturas e parcelas a pagar',exibirTotal(v?.detalheCompromissos ? v.detalheCompromissos.totalFaturasParcelas : x?.compromisso?.faturas ?? v?.cartoes),'Faturas abertas, fechadas e parcelas'),
    resumoArea('dinheiro/contas','A receber',exibir(x?.previsao?.aReceber ?? totalConhecido(c?.aReceber)),'Previsto · não entra no disponível'),
    c && !c.podeCopiar ? null : resumoArea('dinheiro/projecao','Resultado previsto do mês',exibir(c?.saldo),'Estimativa · receitas e compromissos',numeroDisponivel(c?.saldo)&&c.saldo<0?'sai':''),
    k?.casa || c?.casa ? resumoArea('dinheiro/financiamentos','Saldo devedor da casa',exibir(k?.casa?.saldoDevedor ?? c?.casa?.saldoDevedor),'Contrato registrado') : null,
  ].filter(Boolean);
  // grade de 2: com número ímpar, o último ocupa a linha inteira (CSS), sem bloco órfão
  return blocos.length ? el('div',{class:'resumo-areas financeiro-indicadores'}, blocos) : null;
}
function telaFinanciamentos(d) {
  const c=d.dia?.contas;
  const lista = Array.isArray(c?.financiamentos) && c.financiamentos.length ? c.financiamentos
    : (c?.cartoes?.casa ? [c.cartoes.casa] : c?.casa ? [c.casa] : []);
  if (!lista.length) return vazio('Nenhum financiamento disponível na leitura atual. Não significa ausência de dívidas.');
  const valor = v => numeroDisponivel(v) ? reais(v) : 'Não disponível';
  const carta = (f) => {
    const progresso = numeroDisponivel(f.pagas) && numeroDisponivel(f.total) && f.total>0;
    const paga = f.paga != null ? f.paga : (f.estadoPagamento === 'pago' ? true : f.estadoPagamento === 'aberto' ? false : null);
    const contrato = f.contratoEm ? diaMes(f.contratoEm) + '/' + f.contratoEm.slice(0,4) : 'data não informada';
    const leitura = f.ultimaLeituraEm || f.atualizadoEm;
    const partes = [
      el('h3',{},f.nome || 'Financiamento'),
      el('div',{class:'suave'},'Saldo devedor registrado'), el('div',{class:'g livre'},valor(f.saldoDevedor)),
      el('p',{class:'suave'},'Contrato: ' + contrato + ' · leitura do contrato: ' + (leitura ? diaMes(new Date(leitura).toISOString().slice(0,10)) : 'sem data')),
      progresso?el('div',{class:'financiamento-progresso'},el('meter',{min:0,max:f.total,value:Math.min(f.pagas,f.total),'aria-label':'Parcelas pagas'}),el('p',{class:'suave'},f.pagas+' de '+f.total+' parcelas pagas' + (f.aVencer != null ? ' · faltam ' + f.aVencer : ''))):null,
      numeroDisponivel(f.valor)?el('div',{class:'linha'},'Prestação atual',el('strong',{},valor(f.valor))):null,
      paga!=null?etiqueta(paga?'Prestação do mês registrada como paga':'Prestação do mês em aberto',paga?'bom':'aviso'):etiqueta(f.estadoPagamento === 'desconhecido' || !leitura ? 'Estado do pagamento desconhecido' : 'Sem prestação este mês','neutro'),
      f.n&&!paga?botao('Registrar como paga',{acao:'pagar',id:f.n},{classe:'on',pergunta:'Registrar a prestação como paga? Isso não realiza pagamento bancário.'}):null,
      el('p',{class:'suave'},'O saldo devedor não é a soma das prestações futuras. Juros, amortização, CET e indexador só aparecem se o contrato informar.'),
      el('div',{class:'botoes'}, f.n ? atalho('dinheiro/contas/'+f.n,'Ver conta vinculada') : null, atalho('dinheiro/extrato','Ver extrato')),
    ];
    return el('div',{class:'cartao'},...partes.filter(Boolean));
  };
  return [...lista.map(carta), fontesFinanceiras(d)];
}
function visaoDinheiro(d, conteudo) {
  // o cartão do saldo vem dentro do bloco "Quanto posso gastar agora"
  const agora = conteudo.find((no) => no.matches('.cartao.dinheiro-agora') || no.querySelector('.cartao.dinheiro-agora'));
  const previsao = conteudo.find((no) => no.matches('.cartao.numeros, .cartao.resumo-mes'));
  if (previsao && !previsao.matches('.resumo-mes')) previsao.prepend(el('h3', { class: 'dinheiro-previsao' }, 'Previsão do mês'));
  const contas = d.dia?.contas?.aPagar?.length || 0, gastos = d.dia?.aExplicar?.length || 0;
  const pendencias = [
    ['contas', contas, quantidade(contas, 'conta a pagar', 'contas a pagar')],
    ['gastos', gastos, quantidade(gastos, 'gasto para classificar', 'gastos para classificar')],
  ].filter(([, n]) => n > 0);
  const acoes = pendencias.length ? el('div', { class: 'dinheiro-pendencias' }, el('h3', {}, 'Para resolver'),
    el('div', { class: 'lista atalhos' }, pendencias.map(([parte, , rotulo]) =>
      atalho('dinheiro/' + parte, [icone(parte === 'contas' ? 'R$' : '?'), el('span', {}, rotulo),
        el('span', { class: 'seta', 'aria-hidden': 'true' }, '›')], 'atalho')))) : null;
  if (agora) {
    // Computador: duas colunas da mesma altura. À esquerda o saldo, o que resolver e os números que só aparecem aqui;
    // à direita "O que falta pagar" e "Como o mês fecha". O último cartão de cada coluna estica até o fim (sem buraco).
    // Celular: as colunas somem (display: contents) e a ordem de importância vem das classes ordem-N.
    const direita = conteudo.filter((no) => no !== agora), extras = indicadoresFinanceiros(d, true);
    const fecha = direita.find((no) => no.querySelector?.('.resumo-mes')) || direita[direita.length - 1];
    agora.classList.add('dinheiro-cresce', 'ordem-1');
    acoes?.classList.add('ordem-2');
    for (const no of direita) no.classList.add('ordem-3');
    fecha?.classList.add('dinheiro-cresce');
    extras?.classList.add('ordem-4');
    return [el('div', { class: 'dinheiro-visao' + (direita.length ? ' duas-colunas' : '') },
      el('div', { class: 'dinheiro-coluna' }, agora, acoes, extras),
      el('div', { class: 'dinheiro-coluna' }, direita)), fontesFinanceiras(d)];
  }
  return [
    conteudo.length ? el('div', { class: 'dinheiro-resumo' }, conteudo) : vazio('Ainda não há um resumo para este mês.'),
    acoes, indicadoresFinanceiros(d), fontesFinanceiras(d),
  ];
}

function dinheiroComAtalhos(d, parte, id) {
  if (parte === 'gastos' && id) return gastoSelecionado(id);
  if (parte === 'contas' && id) return contaSelecionada(d, id);
  if (parte === 'extrato') return [cabecalho('Dinheiro', 'Tudo o que entrou e saiu'), el('div', { class: 'dinheiro-painel' }, subsecoes('dinheiro', 'extrato', SECOES_DINHEIRO), secao('extrato', 'Extrato consolidado', abaExtrato()))];
  // Reusa os valores, listas e ações que a aba já gera. Aqui só muda a apresentação.
  const [titulo, mes, ...corpo] = abaDinheiro(d);
  const atual = parte || 'resumo', tituloSecao = SECOES_DINHEIRO.find(([id]) => id === atual)[1];
  const secoes = new Map(SECOES_DINHEIRO.map(([id]) => [id, []]));
  let grupo = 'resumo';
  for (const no of corpo) {
    if (no.tagName === 'H2') {
      grupo = TITULOS_DINHEIRO.get(no.textContent) || grupo;
      // A seção já tem o mesmo título no h2 de cima: não repete em h3.
      if (no.textContent !== tituloSecao) secoes.get(grupo).push(el('h3', { class: 'dinheiro-subtitulo' }, [...no.childNodes]));
    } else secoes.get(grupo).push(no);
  }
  // a conferência fica em Contas, depois do que ainda vai vencer
  if (d.dia?.contas?.anteriores?.length) secoes.get('contas').push(conferirMeses(d.dia.contas));
  if ((d.dia?.contasCasa?.faltando || []).length + (d.dia?.contasCasa?.recebidas || []).length) secoes.get('contas').push(dobra('contas-faturas-casa', 'Faturas da casa (pedir e acompanhar)', faturasDaCasa(d.dia.contasCasa)));
  const secoesAtivas = secoes.get(atual);
  const conteudo = atual === 'projecao' ? [telaProjecao(d.dia && d.dia.projecao),fontesFinanceiras(d)] : atual === 'resumo' ? visaoDinheiro(d, secoesAtivas)
    : atual === 'financiamentos' ? telaFinanciamentos(d) : [...(secoesAtivas.length ? secoesAtivas : [el('p', { class: 'estado-vazio' }, 'Nenhum dado disponível nesta seção.')]), ...(['banco','cartoes'].includes(atual) ? [fontesFinanceiras(d)] : [])];
  const seguinte = new Date(Number(d.resumo.mes.slice(0, 4)), Number(d.resumo.mes.slice(5, 7)), 15);
  return [cabecalho(titulo.textContent, atual === 'projecao' ? maiuscula(MES[seguinte.getMonth()]) + ' de ' + seguinte.getFullYear() : mes.textContent + ' de ' + d.resumo.mes.slice(0, 4)),
    el('div', { class: 'dinheiro-painel' }, subsecoes('dinheiro', atual, SECOES_DINHEIRO), secao(atual, tituloSecao, conteudo))];
}

// ---------- Extrato consolidado (P1/M03) ----------
// Os valores chegam em centavos inteiros de /api/financeiro; a tela só divide por 100 para exibir.
let extratoPainel = { situacao: 'ocioso', dados: null, consulta: '' };
let requisicaoExtrato = null;
const FORA_DO_TOTAL = {
  'entre-contas': ['Entre suas contas', 'Pix ou TED entre as suas próprias contas: o dinheiro só mudou de lugar.'],
  aplicacao: ['Aplicações e resgates', 'Dinheiro guardado ou resgatado: não é gasto nem ganho.'],
  fatura: ['Pagamento de fatura', 'O gasto já foi contado na compra do cartão.'],
  duplicada: ['Registros repetidos', 'Gasto ou nota ligado a outro registro que já foi contado.'],
};
const FONTES_EXTRATO = [['', 'Todas as origens'], ['banco', 'Conta do banco'], ['cartao', 'Cartão'], ['gasto-banco', 'Gasto do banco'], ['nota', 'Nota fiscal'], ['manual', 'Anotado à mão']];
const ORDENS_EXTRATO = [['data-desc', 'Mais recentes'], ['data-asc', 'Mais antigos'], ['valor-desc', 'Maior valor'], ['valor-asc', 'Menor valor']];
const ESTADO_FONTE = { real: ['atualizado', 'bom'], desatualizado: ['desatualizado', 'atencao'], desconhecido: ['sem leitura', 'ruim'], estimado: ['estimado', 'info'] };
const emReais = (c) => reais(c / 100);
/** Lançamento aberto pela busca: vem no endereço (#dinheiro/extrato/<id>), então abre o mesmo também ao recarregar. */
const lancamentoAberto = () => { const [aba, parte, id] = destinoAtual(); return aba === 'dinheiro' && parte === 'extrato' ? id : ''; };
function inicioDoMes() { const h = new Date(); return h.getFullYear() + '-' + doisDigitos(h.getMonth() + 1) + '-01'; }
function consultaExtrato() {
  const p = new URLSearchParams(), v = (k) => String(rascunhos.get('extrato-' + k) ?? '').trim();
  for (const k of ['q', 'de', 'ate', 'fonte', 'indicador', 'ordem', 'id']) if (v(k)) p.set(k, v(k));
  const aberto = lancamentoAberto();
  if (aberto) { for (const k of [...p.keys()]) p.delete(k); p.set('id', aberto); }
  else if (!v('de') && !v('ate') && !v('tudo') && !v('id')) p.set('de', inicioDoMes());
  const pagina = Math.trunc(Number(v('pagina')));
  if (pagina > 1) p.set('pagina', String(pagina));
  p.set('por', '25');
  return p.toString();
}
function recarregarTelaExtrato() {
  if (D && csrf && destinoAtual().slice(0, 2).join('/') === 'dinheiro/extrato') desenhar();
}
function carregarExtrato(forcar = false) {
  const consulta = consultaExtrato();
  if (requisicaoExtrato && requisicaoExtrato.consulta === consulta) return requisicaoExtrato;
  if (!forcar && extratoPainel.consulta === consulta && extratoPainel.situacao === 'pronto' && Date.now() - extratoPainel.em < 60000) return Promise.resolve();
  const token = csrf;
  const r = api('/api/financeiro?' + consulta).then((dados) => {
    if (csrf === token && requisicaoExtrato === r) {
      extratoPainel = { situacao: 'pronto', dados, consulta, em: dados.carregando ? 0 : Date.now() };
      if (dados.carregando) setTimeout(() => { if (csrf === token && destinoAtual()[1] === 'extrato') carregarExtrato(true); }, 4000);
    }
  }).catch((e) => {
    if (csrf !== token || requisicaoExtrato !== r) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else extratoPainel = { situacao: 'erro', dados: extratoPainel.dados, consulta, em: Date.now() };
  }).finally(() => {
    if (requisicaoExtrato === r) requisicaoExtrato = null;
    if (csrf === token) recarregarTelaExtrato();
  });
  r.consulta = consulta;
  requisicaoExtrato = r;
  return r;
}
function mudarExtrato(chaves, voltarPagina = true) {
  for (const [k, v] of Object.entries(chaves)) { if (v) rascunhos.set('extrato-' + k, v); else rascunhos.delete('extrato-' + k); }
  if (voltarPagina && !('pagina' in chaves)) rascunhos.delete('extrato-pagina');
  carregarExtrato(true);
  recarregarTelaExtrato();
}
function fonteDoExtrato(f) {
  const [rotulo, tom] = ESTADO_FONTE[f.estado] || ESTADO_FONTE.desconhecido;
  const detalhe = f.local ? (f.lancamentos ? quantidade(f.lancamentos, 'registro', 'registros') + ' guardados na Ponte' : 'nenhum registro guardado') : f.em ? 'lido ' + quandoLeitura(f.em) + ' (' + idadeDeMs(f.idadeMs) + ')' : 'ainda sem leitura';
  return el('div', { class: 'fonte-financeira' }, el('div', {}, el('strong', {}, f.nome), el('span', { class: 'suave' }, ' ' + detalhe)),
    etiqueta(rotulo, tom), f.motivo ? el('p', { class: 'suave' }, 'Última tentativa falhou: ' + f.motivo) : null,
    f.conectado === false ? el('p', { class: 'suave' }, 'Banco não conectado: o extrato usa só os gastos anotados.') : null);
}
function totalExtrato(rotulo, t, indicador, ativo, sinal) {
  const valor = t.centavos;
  return el('button', { type: 'button', class: 'resumo-area total-extrato' + (ativo ? ' ativo' : ''), 'aria-pressed': ativo ? 'true' : 'false', 'data-foco': 'extrato-total-' + indicador,
    onclick: () => mudarExtrato({ indicador: ativo ? '' : indicador }) },
  el('span', { class: 'suave' }, rotulo), el('strong', { class: sinal ? (valor > 0 ? 'entra' : valor < 0 ? 'sai' : '') : '' }, emReais(valor)),
  el('span', { class: 'suave' }, t.quantidade != null ? quantidade(t.quantidade, 'lançamento', 'lançamentos') + (ativo ? ' · mostrando só estes' : ' · ver lançamentos') : ''));
}
function linhaExtrato(x) {
  const valor = x.centavos === null ? el('span', { class: 'suave' }, 'Valor indisponível') : mov(x.centavos / 100);
  const marcas = [];
  if (x.procedencia === 'estimado') marcas.push(['Estimado', 'info']);
  if (x.procedencia === 'desconhecido') marcas.push(['Valor desconhecido', 'ruim']);
  if (x.fora) marcas.push(['Fora do total: ' + (FORA_DO_TOTAL[x.fora]?.[0] || (x.fora === 'sem-valor' ? 'sem valor' : x.fora)), 'neutro']);
  if (x.possivelDuplicata) marcas.push(['Possível repetição', 'atencao']);
  if (x.classe === 'estorno') marcas.push(['Estorno: dinheiro devolvido', 'bom']);
  if (nomeCortado(x.descricao)) marcas.push(['Nome cortado pelo banco', 'neutro']);
  if (x.parcela?.de > 1) marcas.push(['Parcela ' + (x.parcela.n || '?') + '/' + x.parcela.de, 'neutro']);
  const sub = [x.data ? diaMes(x.data) : '', contaOuCartao(x.conta || x.cartao), x.categoria ? rotuloGasto(x.categoria) : ''].filter(Boolean).join(' · ');
  const gastoId = /^g:([1-9]\d*)$/.exec(x.id)?.[1];
  return el('div', { class: 'item gasto-item' + (x.fora ? ' fora-do-total' : '') + (x.id && x.id === destaqueExtrato ? ' lancamento-aberto' : ''), 'data-lancamento': x.id || null },
    el('div', { class: 'linha' }, el('span', { class: 'nome' }, x.descricao ? nomeLimpo(x.descricao) : x.estab || 'Lançamento'), valor),
    el('div', { class: 'suave' }, sub), marcas.length ? el('div', { class: 'marcas' }, marcas.map(([t, tom]) => etiqueta(t, tom))) : null,
    gastoId ? el('div', { class: 'botoes' }, atalho('dinheiro/gastos/' + gastoId, 'Ver lançamento')) : null);
}
let destaqueExtrato = '';
/** Rola até o lançamento destacado quando o extrato do dia chegar. */
function rolarAteDestaque(tentativas = 12) {
  const alvo = document.querySelector('.lancamento-aberto');
  if (alvo) { alvo.scrollIntoView({ block: 'center' }); return; }
  if (tentativas > 0) setTimeout(() => rolarAteDestaque(tentativas - 1), 400);
}
/** Só o lançamento aberto pela busca, em destaque, com o texto inteiro do banco e o caminho para o dia ou para o extrato completo. */
function extratoAberto(id, j) {
  const x = (j.itens || []).find((i) => i.id === id);
  const limpar = () => { for (const k of ['q', 'de', 'ate', 'fonte', 'indicador', 'ordem', 'pagina', 'tudo', 'id']) rascunhos.delete('extrato-' + k); };
  const completo = el('button', { type: 'button', class: 'leve', onclick: () => { limpar(); destaqueExtrato = ''; location.hash = 'dinheiro/extrato'; } }, 'Ver o extrato completo');
  if (!x) return [el('p', { class: 'aviso', role: 'status' }, 'Não achei este lançamento na última leitura do banco (pode ser de antes do período lido).'), el('div', { class: 'botoes' }, completo, atalho('busca', 'Voltar à busca'))];
  destaqueExtrato = x.id;
  const doDia = el('button', { type: 'button', class: 'on', onclick: () => { limpar(); rascunhos.set('extrato-de', x.data); rascunhos.set('extrato-ate', x.data); destaqueExtrato = x.id; location.hash = 'dinheiro/extrato'; rolarAteDestaque(); } }, 'Ver no extrato do dia');
  const fora = x.fora ? FORA_DO_TOTAL[x.fora]?.[0] || x.fora : '';
  return [
    el('p', { class: 'suave', role: 'status' }, 'Lançamento aberto pela busca.'),
    el('div', { class: 'lista' }, linhaExtrato(x)),
    el('div', { class: 'cartao' },
      el('p', {}, 'Data: ' + String(x.data).split('-').reverse().join('/')),
      x.descricao ? el('p', { class: 'quebra' }, 'Como veio do banco: ' + x.descricao) : null,
      fora ? el('p', { class: 'suave' }, 'Fora do total: ' + fora + '.') : null),
    el('div', { class: 'botoes' }, doDia, completo, atalho('busca', 'Voltar à busca')),
  ];
}
function abaExtrato() {
  const e = extratoPainel, j = e.dados;
  if (!j || j.carregando) {
    return e.situacao === 'erro'
      ? el('div', { class: 'estado-vazio' }, el('p', {}, 'Não consegui carregar o extrato.'), el('button', { type: 'button', onclick: () => carregarExtrato(true) }, 'Tentar novamente'))
      : el('p', { class: 'estado-vazio', role: 'status' }, 'Carregando o extrato…');
  }
  const aberto = lancamentoAberto();
  if (aberto) return e.consulta === consultaExtrato() ? extratoAberto(aberto, j) : el('p', { class: 'estado-vazio', role: 'status' }, 'Abrindo o lançamento…');
  const r = j.resumo, ativo = j.filtros?.indicador || '';
  const q = campo('extrato-q', 'input', { type: 'search', placeholder: 'Buscar por descrição, conta ou categoria', autocomplete: 'off', 'aria-label': 'Buscar no extrato' });
  const de = campo('extrato-de', 'input', { type: 'date', 'aria-label': 'Desde' }), ate = campo('extrato-ate', 'input', { type: 'date', 'aria-label': 'Até' });
  const fonte = campoGastos('extrato-fonte', { 'aria-label': 'Origem' }, FONTES_EXTRATO), ordem = campoGastos('extrato-ordem', { 'aria-label': 'Ordenar por' }, ORDENS_EXTRATO);
  let espera = null;
  const aplicar = () => { clearTimeout(espera); espera = setTimeout(() => mudarExtrato({ id: '', q: q.value.trim(), de: de.value, ate: ate.value, fonte: fonte.value, ordem: ordem.value === 'data-desc' ? '' : ordem.value }), 350); };
  for (const c of [q, de, ate, fonte, ordem]) c.addEventListener('input', aplicar);
  const limpar = el('button', { type: 'button', class: 'leve', onclick: () => { for (const k of ['q', 'de', 'ate', 'fonte', 'indicador', 'ordem', 'pagina', 'tudo', 'id']) rascunhos.delete('extrato-' + k); carregarExtrato(true); recarregarTelaExtrato(); } }, 'Limpar filtros');
  const fora = Object.entries(r.fora || {}).filter(([, t]) => t.quantidade > 0);
  const pagina = el('div', { class: 'paginacao-lista' },
    el('button', { type: 'button', class: 'leve', disabled: j.pagina <= 1, 'aria-label': 'Página anterior', onclick: () => mudarExtrato({ pagina: String(j.pagina - 1) }, false) }, 'Anterior'),
    el('span', { class: 'suave', role: 'status' }, 'Página ' + j.pagina + ' de ' + j.paginas),
    el('button', { type: 'button', class: 'leve', disabled: j.pagina >= j.paginas, 'aria-label': 'Próxima página', onclick: () => mudarExtrato({ pagina: String(j.pagina + 1) }, false) }, 'Próxima'));
  const futuras = j.parcelasFuturas;
  return [
    el('div', { class: 'extrato-fontes' }, fonteDoExtrato({ ...j.fontes.extrato, nome: 'Extrato do banco e cartões' }), fonteDoExtrato({ ...j.fontes.gastos, nome: 'Gastos anotados', local: true })),
    rascunhos.get('extrato-id') ? el('p', { class: 'aviso', role: 'status' }, 'Mostrando só o lançamento aberto pela busca. ', el('button', { type: 'button', class: 'leve', onclick: () => mudarExtrato({ id: '' }) }, 'Ver o extrato completo')) : null,
    e.situacao === 'erro' ? el('p', { class: 'aviso', role: 'alert' }, 'A última atualização falhou; estes dados podem estar velhos.', ' ', el('button', { type: 'button', class: 'leve', onclick: () => carregarExtrato(true) }, 'Tentar novamente')) : null,
    r.parcial ? el('p', { class: 'aviso', role: 'status' }, 'Total parcial: ' + quantidade(r.semValor, 'lançamento sem valor informado ficou', 'lançamentos sem valor informado ficaram') + ' de fora da conta. Não presumi zero.') : null,
    el('p', { class: 'suave' }, rascunhos.get('extrato-de') || rascunhos.get('extrato-ate') ? 'Período escolhido nos filtros.' : rascunhos.get('extrato-tudo') ? 'Todo o período.' : 'Somente este mês. ', ' ',
      rascunhos.get('extrato-de') || rascunhos.get('extrato-ate') ? null : el('button', { type: 'button', class: 'leve', onclick: () => mudarExtrato({ tudo: rascunhos.get('extrato-tudo') ? '' : '1' }) }, rascunhos.get('extrato-tudo') ? 'Ver só este mês' : 'Ver todo o período')),
    el('div', { class: 'resumo-areas', 'aria-label': 'Totais do período' },
      totalExtrato('Receitas', r.receitas, 'receitas', ativo === 'receitas', true), totalExtrato('Despesas (já descontados estornos)', r.despesas, 'despesas', ativo === 'despesas', true),
      el('div', { class: 'resumo-area total-extrato' }, el('span', { class: 'suave' }, 'Resultado'), el('strong', { class: r.saldo.centavos > 0 ? 'entra' : r.saldo.centavos < 0 ? 'sai' : '' }, emReais(r.saldo.centavos)), el('span', { class: 'suave' }, r.parcial ? 'parcial' : 'receitas menos despesas'))),
    fora.length ? dobra('extrato-fora', 'Fora do total (' + quantidade(fora.reduce((a, [, t]) => a + t.quantidade, 0), 'lançamento', 'lançamentos') + ')', el('div', { class: 'lista' }, fora.map(([k, t]) =>
      el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, FORA_DO_TOTAL[k]?.[0] || k), el('span', {}, emReais(t.centavos))),
        el('div', { class: 'suave' }, FORA_DO_TOTAL[k]?.[1] || ''), el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'leve', onclick: () => mudarExtrato({ indicador: ativo === 'fora:' + k ? '' : 'fora:' + k }) }, ativo === 'fora:' + k ? 'Voltar a todos' : 'Ver lançamentos')))))) : null,
    j.avisos?.length ? el('p', { class: 'suave' },
      [quantidade(j.avisos.filter((a) => a.tipo === 'possivel-duplicata').length, 'par de lançamentos parecidos', 'pares de lançamentos parecidos') + ' em origens diferentes: possível repetição, não removi automaticamente; vale conferir os IDs.',
       j.avisos.some((a) => a.tipo === 'fatura-cobertura-parcial') ? 'Há pagamento de fatura sem compras lidas do mesmo cartão: mantido no total e sinalizado como cobertura parcial.' : '',
       j.avisos.some((a) => a.tipo === 'fatura-sem-compras') ? 'Pagamento de fatura sem compras do cartão foi mantido no total para não sumir.' : ''].filter(Boolean).join(' ')) : null,
    el('div', { class: 'ferramentas' }, q, de, ate, fonte, ordem, el('div', { class: 'resumo-filtro' }, el('span', { class: 'suave', role: 'status' }, quantidade(j.total, 'lançamento', 'lançamentos')), limpar)),
    j.itens.length ? el('div', { class: 'lista' }, j.itens.map(linhaExtrato)) : el('p', { class: 'estado-vazio' }, e.consulta ? 'Nenhum lançamento com estes filtros.' : 'Nenhum lançamento para mostrar.'),
    j.paginas > 1 ? pagina : null,
    futuras?.total ? dobra('extrato-parcelas', 'Parcelas futuras (estimativa' + (futuras.total > (futuras.itens?.length || 0) ? ' · mostrando ' + (futuras.itens?.length || 0) + ' de ' + futuras.total : '') + ')', el('p', { class: 'suave' }, 'Calculadas pelo número da parcela; o banco só confirma quando entra na fatura. Total estimado de todas: ' + emReais(futuras.centavos) + (futuras.truncado ? ' · lista truncada em ' + futuras.exibidas + ' itens' : '') + '.'),
      el('div', { class: 'lista' }, futuras.itens.map(linhaExtrato))) : null,
  ];
}

let gastoAberto = null;

function carregarGasto(id) {
  if (!id || gastoAberto?.id === id) return;
  const token = csrf, leitura = gastoAberto = { id, situacao: 'carregando' };
  api('/api/gastos/' + id).then((r) => {
    if (csrf === token && gastoAberto === leitura) gastoAberto = { id, gasto: r.gasto, situacao: 'pronto' };
  }).catch((e) => {
    if (csrf !== token || gastoAberto !== leitura) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else gastoAberto = { id, situacao: e.status === 404 ? 'ausente' : 'erro' };
  }).finally(() => {
    if (D && csrf === token && destinoAtual().join('/') === 'dinheiro/gastos/' + id) desenhar();
  });
}

function gastoSelecionado(id) {
  const leitura = gastoAberto?.id === id ? gastoAberto : null;
  let corpo;
  if (leitura?.gasto) {
    const g = leitura.gasto;
    corpo = [itemGasto(g, false),
      el('div', { class: 'cartao' },
        el('p', {}, 'Estabelecimento: ' + (g.desc || g.estab || 'Não informado')),
        el('p', {}, 'Data: ' + (g.dia ? diaMes(g.dia) : 'Não informada') + (g.cartao ? ' · Cartão/conta: ' + contaOuCartao(g.cartao) : '')),
        el('p', {}, 'Categoria: ' + rotuloGasto(g.cat)),
        el('p', {}, 'Valor: ' + (numeroDisponivel(g.valor) ? reais(g.valor) : 'indisponível')),
        el('p', {}, 'Origem: ' + (g.banco ? 'banco' : g.nota ? 'nota fiscal' : 'anotado à mão') + ' · Vínculo: ' + (g.vinculo ? 'ligado' : g.pluggyId || g.documento ? 'com identificador' : 'sem vínculo'))),
      el('div', { class: 'botoes' }, atalho('dinheiro/extrato', 'Ver no extrato'), g.notaId ? atalho('hoje/documentos/' + g.notaId, 'Abrir nota fiscal') : null)];
  }
  else if (leitura?.situacao === 'ausente') corpo = vazio('Este gasto saiu dos registros.');
  else if (leitura?.situacao === 'erro') corpo = el('div', {}, vazio('Não consegui carregar o gasto.'),
    el('button', { type: 'button', onclick: () => { gastoAberto = null; carregarGasto(id); desenhar(); } }, 'Tentar novamente'));
  else corpo = el('p', { class: 'suave', role: 'status' }, 'Carregando gasto…');
  const nome = leitura?.gasto?.desc || leitura?.gasto?.estab || ('Gasto ' + id);
  return [cabecalho(nome), el('div', { class: 'botoes' }, atalho('dinheiro/gastos', 'Voltar aos gastos'), atalho('busca', 'Voltar à busca')),
    secao('gastos', 'Lançamento', corpo)];
}

function editarConta(i) {
  const valor = campo('conta-valor-' + i.n, 'input', { type: 'number', min: '0.01', step: '0.01', 'aria-label': 'Valor' });
  const data = campo('conta-data-' + i.n, 'input', { type: 'date', 'aria-label': 'Vencimento' });
  if (!rascunhos.has('conta-valor-' + i.n)) valor.value = String(i.valor ?? '');
  if (!rascunhos.has('conta-data-' + i.n)) data.value = i.data || '';
  return el('div', { class: 'cartao' }, el('h3', {}, 'Corrigir'), el('div', { class: 'campos' }, el('label', {}, 'Valor (R$)', valor), el('label', {}, 'Vencimento', data)),
    el('div', { class: 'botoes' }, botao('Salvar', () => ({ acao: 'editarConta', id: i.n, valor: valor.value, data: data.value }), { classe: 'on', chave: 'conta-salvar-' + i.n }),
      botao('Apagar', { acao: 'apagarConta', id: i.n }, { classe: 'leve', chave: 'conta-apagar-' + i.n, pergunta: 'Apagar ' + i.nome + '? Só esta ocorrência, se ainda não estiver paga.' })));
}
function contaSelecionada(d, id) {
  const c = d.dia?.contas;
  const conjuntos = [[c?.aPagar, 'Em aberto', 'Paguei', 'pagar'], [c?.aReceber, 'A receber', 'Recebi', 'pagar'],
    [c?.feitas, 'Registrada', 'Desfazer baixa', 'naoPagar'], [(c?.anteriores || []).flatMap((a) => a.itens).filter((x) => !x.pago), 'Em aberto', 'Paguei', 'pagar'],
    [(c?.anteriores || []).flatMap((a) => a.itens).filter((x) => x.pago), 'Paga', 'Desfazer baixa', 'naoPagar'], [c?.proximo?.contas, 'Próximo mês'], [d.dia?.projecao?.contas, 'Prevista']];
  const corpo = [];
  for (const [itens, situacao, rotulo, acao] of conjuntos) {
    const i = itens?.find((l) => String(l.n) === id);
    if (!i) continue;
    const r=i.recorrencia, integrada=r?.protegida, entrada=situacao==='A receber'||i.tipo==='entrada';
    const origem=({energia:'Celesc',agua:'Casan',internet:'Unifique',lixo:'Coleta de lixo',financiamento_bancario:'Contrato bancário',fatura_integrada:'Fatura integrada'})[r?.integracao];
    const nomeConta = i.nome;
    corpo.push(el('article', { class: 'cartao' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, i.nome), etiqueta(i.doBanco ? 'Conciliada no banco' : i.pagaEm ? (i.tipo === 'entrada' ? 'Recebida' : 'Paga') : situacao, 'neutro')),
      el('div',{class:'g livre'},numeroDisponivel(i.valor)?reais(i.valor):'Valor indisponível'),
      el('p',{class:'suave'},'Vencimento: '+String(i.vencUsual || i.data).split('-').reverse().join('/')+(i.vencUsual ? ' (dia usual desta conta)' : '')),
      i.pagaEm ? el('p',{},(i.tipo === 'entrada' ? 'Recebida em ' : 'Paga em ')+String(i.pagaEm).split('-').reverse().join('/')+(i.doBanco ? ', conforme o lançamento do banco.' : '.')) : null,
      i.valorBanco != null ? el('p',{},'Saiu do banco: ',mov(-i.valorBanco),i.previsto ? el('span',{class:'suave'},' (esperado '+reais(i.previsto)+')') : null) : null,
      i.extratoId ? atalho('dinheiro/extrato/'+i.extratoId,'Ver no extrato') : null,
      el('p',{class:'suave'},'Origem da obrigação: '+(origem?'Integração · '+origem:r?'Cadastro manual / importado':'Não identificada')),
      el('p',{class:'suave'},'Origem do valor: '+(ORIGEM_CONTA[i.origem]||'Não identificada')),
      el('p',{},'Recorrência: '+rotuloRecorrencia(r)+(r?.modo==='parcelada'?' · '+r.parcelaNumero+' de '+r.parcelaTotal:'')),
      acao ? (i.doBanco && acao === 'naoPagar' ? el('p', { class: 'aviso' }, 'Pagamento confirmado pelo banco: a baixa não é desfeita manualmente; a transação original fica preservada.') : botao(rotulo, { acao, id: i.n }, { classe: 'on' })) : null));
    if ((!integrada || String(i.data).slice(0, 7) < d.resumo.mes) && !i.doBanco && situacao !== 'Prevista' && situacao !== 'Próximo mês') corpo.push(editarConta(i));
    if (!entrada && r) {
      if (integrada) corpo.push(el('div',{class:'cartao'},el('h3',{},'Conta integrada'),el('p',{class:'suave'},'A recorrência é automática. O valor pode ser estimado até a fatura chegar. Não pode ser excluída nem desativada manualmente.')));
      else {
        const numero=el('input',{type:'number',min:1,max:600,value:r.parcelaNumero||1,'aria-label':'Parcela atual'});
        const total=el('input',{type:'number',min:1,max:600,value:r.parcelaTotal||1,'aria-label':'Total de parcelas'});
        const conf=(modo)=>({acao:'recorrenciaConta',id:i.n,modo});
        corpo.push(el('div',{class:'cartao'},el('h3',{},'Configurar recorrência'),
          el('p',{class:'suave'},'Escolha como esta obrigação deve aparecer nos próximos meses. Encerrar não apaga pagamentos anteriores nem a conta selecionada.'),
          el('div',{class:'botoes'},
            botao('Recorrente mensal',conf('mensal'),{classe:r.modo==='mensal'?'on':'',pergunta:'Repetir todo mês até você encerrar?'}),
            botao('Somente uma vez',conf('avulsa'),{classe:r.modo==='avulsa'?'on':'',pergunta:'Desativar a recorrência e retirar previsões futuras não pagas?'})),
          el('div',{class:'campos'},el('label',{},'Parcela atual',numero),el('label',{},'Total de parcelas',total)),
          botao('Salvar parcelamento',()=>({ ...conf('parcelada'),numero:Number(numero.value),total:Number(total.value)}),{chave:'parcelamento-'+i.n,pergunta:'Configurar número de parcelas e encerrar automaticamente na última?'}),
          botao('Encerrar recorrência',conf('encerrada'),{pergunta:'Encerrar esta obrigação e retirar previsões futuras não pagas? O histórico e a conta selecionada serão preservados.'}),
          !i.pago && situacao!=='Registrada' ? botao('Excluir só este lançamento',{acao:'apagarConta',id:i.n},{depois:'dinheiro/contas',pergunta:'Excluir somente esta ocorrência? Para não voltar nos próximos meses, encerre primeiro a recorrência.'}) : null));
      }
    }
    break;
  }
  const achado = conjuntos.map(([itens]) => itens?.find((l) => String(l.n) === id)).find(Boolean);
  return [cabecalho(achado?.nome || ('Conta ' + id)), el('div', { class: 'botoes' }, atalho('dinheiro/contas', 'Voltar às contas'), atalho('busca', 'Voltar à busca')),
    secao('contas', 'Registro', corpo.length ? corpo : vazio('A conta está fora do período exibido ou saiu dos registros.'))];
}

const buscaVazia = () => ({ q: '', dominio: '', ordem: '', situacao: 'inicial', resultados: [], total: 0, grupos: [], pagina: 1, paginas: 1 });
let buscaPainel = buscaVazia();
function abrirResultadoBusca(r, ev) {
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || !r.filtro) return;
  const filtros = { 'casa/estoque': 'estoque', 'casa/precos': 'precos', 'hoje/tarefas': 'tarefas', 'hoje/documentos': 'documentos', 'robo/notificacoes': 'historico-avisos' };
  if (r.destino === 'dinheiro/extrato' || r.destino.startsWith('dinheiro/extrato/')) {
    for (const k of ['de', 'ate', 'fonte', 'indicador', 'ordem', 'pagina', 'tudo', 'id', 'q']) rascunhos.delete('extrato-' + k);
    // com o id, o extrato abre só nesse lançamento, sem depender do texto nem do mês
    if (r.lancamento && r.destino !== 'dinheiro/extrato') { destaqueExtrato = ''; return; } // o id já vai no endereço
    if (r.lancamento) { rascunhos.set('extrato-id', r.lancamento); return; }
    rascunhos.set('extrato-q', r.filtro.split('|')[0].trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.em || '')) { rascunhos.set('extrato-de', r.em); rascunhos.set('extrato-ate', r.em); }
    return;
  }
  if (r.destino === 'dinheiro/gastos') {
    for (const k of ['cat','tipo','de','ate','cartao','pagina']) rascunhos.delete('gastos-'+k);
    rascunhos.set('gastos-mes', MES_TODOS); // busca global: procura em todos os meses
    rascunhos.set('gastos-texto', r.filtro);
    return;
  }
  const prefixo = filtros[r.destino];
  if (!prefixo) return;
  rascunhos.set(prefixo + '-busca', r.filtro);
  rascunhos.delete(prefixo + '-filtro');
  rascunhos.delete(prefixo + '-pagina');
}

async function pesquisarPainel(q, { dominio = buscaPainel.dominio, ordem = buscaPainel.ordem, pagina = 1 } = {}) {
  q = String(q || '').trim().slice(0, 80);
  if (q.length < 2) { avisar('Digite pelo menos dois caracteres.', true); return; }
  const token = csrf;
  const consulta = buscaPainel = { ...buscaPainel, q, dominio, ordem, pagina, situacao: 'carregando', resultados: [] };
  desenhar();
  try {
    const p = new URLSearchParams({ q, dominio, ordem, pagina });
    const r = await api('/api/busca?' + p);
    if (csrf !== token || buscaPainel !== consulta) return;
    buscaPainel = { ...consulta, ...r, situacao: 'pronta' };
  } catch (e) {
    if (csrf !== token || buscaPainel !== consulta) return;
    if (e.status === 401) { abrirLogin('Sua sessão expirou. Entre para continuar.'); return; }
    buscaPainel = { ...consulta, situacao: 'erro' };
  }
  if (destinoAtual()[0] === 'busca') desenhar();
}

function abaBusca() {
  const b = buscaPainel;
  const q = campo('busca-global', 'input', { type: 'search', minlength: 2, maxlength: 80, required: true,
    placeholder: 'Ex.: energia, café, 11/12…', 'aria-label': 'Buscar em toda a plataforma' });
  const dominios = el('select', { 'aria-label': 'Área', 'data-foco': 'busca-dominio',
    onchange: (ev) => pesquisarPainel(b.q, { dominio: ev.target.value }) }, el('option', { value: '' }, 'Todas as áreas'),
    (b.grupos || []).map((g) => el('option', { value: g.chave }, g.nome + ' (' + g.total + ')')));
  dominios.value = b.dominio;
  const ordem = el('select', { 'aria-label': 'Ordenar resultados', 'data-foco': 'busca-ordem',
    onchange: (ev) => pesquisarPainel(b.q, { ordem: ev.target.value }) },
    el('option', { value: '' }, 'Relevância'), el('option', { value: 'recentes' }, 'Mais recentes'), el('option', { value: 'titulo' }, 'Nome'));
  ordem.value = b.ordem;
  const situacao = {
    carregando: 'Consultando registros…', erro: 'Não consegui consultar os registros.',
    inicial: 'Procure por nome ou assunto: contas de todos os meses, extrato, gastos, produtos, agenda, documentos e avisos.',
    pronta: b.total ? quantidade(b.total, 'resultado', 'resultados') : 'Nenhum registro corresponde à busca.',
  }[b.situacao];
  const limpar = el('button', { class: 'leve', type: 'button', onclick: () => {
    limparCampos(q);
    buscaPainel = buscaVazia();
    desenhar();
    document.querySelector('[data-foco="busca-global"]')?.focus();
  } }, 'Limpar busca');
  const navegacao = b.paginas > 1 && b.situacao === 'pronta' ? el('div', { class: 'paginacao-lista' },
    el('button', { type: 'button', disabled: b.pagina <= 1, 'data-foco': 'busca-anterior', onclick: () => pesquisarPainel(b.q, { pagina: b.pagina - 1 }) }, 'Anterior'),
    el('span', { class: 'suave' }, 'Página ' + b.pagina + ' de ' + b.paginas),
    el('button', { type: 'button', disabled: b.pagina >= b.paginas, 'data-foco': 'busca-proxima', onclick: () => pesquisarPainel(b.q, { pagina: b.pagina + 1 }) }, 'Próxima')) : null;
  return [cabecalho('Busca global'), secao('busca', 'Pesquisar registros',
    el('form', { class: 'busca-form', onsubmit: (ev) => {
      ev.preventDefault();
      pesquisarPainel(q.value);
    } }, q, el('button', { class: 'on', type: 'submit' }, 'Buscar'), limpar),
    b.grupos?.length ? el('div', { class: 'campos' }, el('label', {}, 'Área', dominios), el('label', {}, 'Ordenar', ordem)) : null,
    el('p', { class: b.situacao === 'erro' ? 'erro' : 'suave', role: 'status' }, situacao),
    b.situacao === 'erro' ? el('button', { type: 'button', onclick: () => pesquisarPainel(b.q, { pagina: b.pagina }) }, 'Tentar novamente') : null,
    b.resultados.length ? lista(b.resultados.map((r) => el('article', { class: 'item linha' },
      el('div', {}, etiqueta(r.tipo, 'neutro'), el('div', { class: 'nome' }, acentuar(r.titulo)),
        el('div', { class: 'suave' }, r.detalhe)),
      el('a', { class: 'bt', href: '#' + r.destino, 'aria-label': 'Abrir ' + acentuar(r.titulo), onclick: (ev) => abrirResultadoBusca(r, ev) }, 'Abrir')))) : null,
    navegacao)];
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
    el('button', { type: 'button', onclick: () => mudar(-1) }, 'Anterior'),
    el('strong', { role: 'status' }, maiuscula(rotulo)),
    el('button', { type: 'button', onclick: () => mudar(1) }, 'Próximo'),
    el('button', { type: 'button', onclick: () => { calendarioAgenda.data = null; desenhar(); } }, 'Hoje')),
  porDia.size ? [...porDia].map(([dia, registros]) => el('section', {},
    el('h3', {}, maiuscula(new Date(dia + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))),
    lista(registros.map(exibir)))) : vazio('Nenhum compromisso no período.')];
}

function camposLembrete(item) {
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
  return [
    texto ? el('label', {}, 'Lembrar de', texto) : null,
    el('div', { class: 'campos' }, el('label', {}, 'Dia', dia), el('label', {}, 'Horário (opcional)', hora), el('label', {}, 'Repetição', repete)),
    botao(item ? 'Salvar lembrete' : 'Criar lembrete', enviar, {
      classe: 'on', chave: chave + '-salvar', rota: '/api/agenda',
      aoDar: () => limparCampos(...[texto, dia, hora, repete].filter(Boolean)),
    }),
  ];
}

function configurarSilencio(horario, erro) {
  if (!horario) return null;
  const inicio = campo('agenda-silencio-inicio', 'input', { type: 'time', required: true });
  const fim = campo('agenda-silencio-fim', 'input', { type: 'time', required: true });
  if (!rascunhos.has(inicio.dataset.foco)) inicio.value = horario.de || '22:00';
  if (!rascunhos.has(fim.dataset.foco)) fim.value = horario.ate || '07:00';
  const base = { acao: 'agendaSilencio', revisao: horario.revisao };
  return dobra('agenda-silencio', 'Horário de silêncio',
    el('p', { class: 'suave' }, horario.ligado ?
      'Programado das ' + horario.de + ' às ' + horario.ate + '.' + (horario.ativo ? ' O silêncio está ativo agora.' : '') :
      'Desligado. Programe os horários na hora local da Ponte.'),
    el('div', { class: 'campos' }, el('label', {}, 'Início', inicio), el('label', {}, 'Fim', fim)),
    el('div', { class: 'botoes' },
      botao('Salvar horário', () => inicio.reportValidity() && fim.reportValidity() ?
        { ...base, ligado: true, de: inicio.value, ate: fim.value } : null, {
        classe: 'on', rota: '/api/agenda', chave: 'agenda-silencio-salvar', extra: { disabled: erro },
        aoDar: () => limparCampos(inicio, fim),
      }),
      horario.ligado ? botao('Desligar horário de silêncio', { ...base, ligado: false }, { rota: '/api/agenda', extra: { disabled: erro },
        aoDar: () => limparCampos(inicio, fim) }) : null));
}

function abaAgenda(id) {
  const { itens, erro } = agendaPainel;
  const rotulos = { lembrete: 'Lembrete', agendada: 'Mensagem agendada', aniversario: 'Aniversário', prazo: 'Prazo', manutencao: 'Manutenção' };
  const cab = [cabecalho('Agenda', 'Compromissos e lembretes registrados na ponte.'),
    el('div', { class: 'botoes' }, atalho('hoje', 'Voltar para Hoje'), id ? atalho('hoje/agenda', 'Ver todos') : null)];
  const retry = el('button', { type: 'button', onclick: () => carregarAgenda() }, 'Tentar novamente');
  if (!itens) return [...cab, erro ? el('div', { class: 'cartao' }, vazio('Não consegui carregar a agenda.'), retry) :
    el('p', { class: 'suave', role: 'status' }, 'Carregando agenda…')];
  const exibir = (i) => {
    const data = i.dia ? i.dia.split('-').reverse().join('/') : 'Data indisponível';
    const hora = i.tipo === 'lembrete' || i.tipo === 'agendada' ? i.hora || 'Sem horário' : '';
    const metadados = [data, hora, i.local, i.repete ? REPETICOES[i.repete] || 'Repete ' + i.repete : '', i.google ? 'Possui evento no Google Agenda' : ''].filter(Boolean);
    const acao = { id: i.id, revisao: i.revisao };
    const estadosDeEnvio = { 'envio iniciado': 'Resultado do envio desconhecido', 'destinatário alterado': 'Destinatário alterado',
      'destinatário não confirmado': 'Destinatário precisa de confirmação', enviando: 'Envio em andamento' };
    return el('article', { class: 'item agenda-registro', id: i.previsao ? null : 'agenda-registro-' + i.id, tabindex: '-1' },
      el('div', { class: 'linha' }, el('strong', { class: 'nome' }, i.texto), etiqueta(rotulos[i.tipo] || 'Compromisso', 'neutro')),
      el('p', { class: 'suave' }, metadados.join(' · ')),
      i.situacao ? etiqueta(estadosDeEnvio[i.situacao] || i.situacao, 'aviso') : null,
      i.previsao ? atalho('hoje/agenda/' + i.id, 'Abrir lembrete recorrente') :
      i.tipo === 'lembrete' ? el('div', {}, el('div', { class: 'botoes' },
        botao('Marcar como feito', { acao: 'agendaFeito', ...acao }, { rota: '/api/agenda' }),
        botao('Cancelar lembrete', { acao: 'agendaCancelar', ...acao }, { rota: '/api/agenda', pergunta: 'Cancelar o lembrete “' + i.texto + '”?' })),
      dobra('agenda-editar-' + i.id, 'Editar lembrete', camposLembrete(i))) :
      i.tipo === 'agendada' && i.situacao !== 'enviando' ? botao(i.situacao ? 'Encerrar acompanhamento' : 'Cancelar agendamento',
        { acao: 'agendaRetirarEnvio', ...acao }, { rota: '/api/agenda', extra: { disabled: erro },
          pergunta: i.situacao ? 'Encerrar o acompanhamento desta mensagem?' : 'Cancelar este agendamento de envio?' }) : null);
  };
  const aviso = erro ? el('div', { class: 'cartao' }, vazio('Não consegui atualizar a agenda. Os registros abaixo são da última leitura.'), retry) : null;
  if (id) {
    const item = itens.find((i) => String(i.id) === id);
    return [...cab, aviso, item ? secao('agenda', 'Compromisso', exibir(item)) : vazio('Este compromisso saiu da agenda ou já foi concluído.')];
  }
  const linhas = itens.map((i) => ({
    termo: [i.texto, i.local, i.dia, rotulos[i.tipo], String(i.id)].filter(Boolean).join(' '), tipo: i.tipo,
    no: exibir(i),
  }));
  const modos = el('nav', { class: 'botoes', 'aria-label': 'Vista da agenda' },
    ...[['lista', 'Lista'], ['semana', 'Semana'], ['mes', 'Mês']].map(([modo, rotulo]) => el('button', {
      type: 'button', 'aria-pressed': String(calendarioAgenda.modo === modo),
      onclick: () => { calendarioAgenda.modo = modo; desenhar(); },
    }, rotulo)));
  return [...cab, aviso, configurarSilencio(agendaPainel.silencio, erro), dobra('agenda-novo', 'Novo lembrete', el('div', { class: 'cartao' }, camposLembrete(null))),
    secao('agenda', 'Compromissos', modos, calendarioAgenda.modo !== 'lista' ? visaoCalendario(itens, exibir) : filtravel('agenda', 'Buscar por assunto, data ou local', [['', 'Todos os tipos'], ...Object.entries(rotulos)], linhas, 'lista', 'Nenhum compromisso registrado.', 'Nenhum compromisso corresponde aos filtros.', 'Filtrar por tipo'))];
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
  const categorias = { 'nota-fiscal': 'Nota fiscal', boleto: 'Boleto', fatura: 'Fatura', comprovante: 'Comprovante', contrato: 'Contrato', relatorio: 'Relatório de pesquisa', pagamento: 'Pagamentos', saude: 'Saúde', pessoal: 'Documento pessoal', casa: 'Casa', orcamento: 'Orçamento', conversa: 'Conversa ou print', produto: 'Produto', projeto: 'Projeto', atendimento: 'Atendimento', outros: 'Outros' };
  const origens = { 'leitura-whatsapp': 'Lido do WhatsApp', gastos: 'Gastos e notas', pesquisa: 'Pesquisa' };
  const itens = (d.documentos?.itens || []).filter((i) => !id || i.id === id);
  const linhas = itens.map((i) => ({ termo: [i.titulo, i.tipo, i.categoria, categorias[i.categoria], origens[i.origem], i.formato, i.situacao, i.data].filter(Boolean).join(' '), tipo: i.tipo, categoria: i.categoria, origem: i.origem, data: String(i.data || '').slice(0, 10),
    no: el('article', { class: 'item documento-item' },
      el('div', { class: 'linha' }, el('strong', { title: i.titulo }, tituloDocumento(i.titulo)), etiqueta(categorias[i.categoria] || tipos[i.tipo], 'neutro')),
      el('p', { class: 'suave' }, [origens[i.origem], dataLegivel(i.data), formatoLegivel(i.formato), ROTULO_TAREFA[i.situacao] || i.situacao, numeroDisponivel(i.total) ? reais(i.total) : ''].filter(Boolean).join(' · ')),
      i.copias > 1 ? el('p', { class: 'suave' }, 'Este arquivo já chegou ' + quantidade(i.copias, 'vez', 'vezes') + '; mostro só o mais recente.') : null,
      id && i.resumo ? el('p', { class: 'quebra' }, i.resumo) : null,
      i.nota ? el('p', { class: 'suave' }, i.nota) : null,
      el('div', { class: 'botoes' },
        i.original ? el('a', { class: 'bt', href: '/api/documentos/original?id=' + encodeURIComponent(i.id) }, 'Abrir arquivo') : null,
        (i.arquivos || []).map((f) => el('a', { class: 'bt', href: '/api/documentos/relatorio?n=' + encodeURIComponent(i.n) + '&formato=' + f }, 'Baixar ' + f.toUpperCase())),
        (i.gastos || []).map((g) => atalho('dinheiro/gastos/' + g.id, 'Abrir gasto · ' + (g.categoria || g.id))),
        i.pedido ? atalho('casa/carrinho/' + i.pedido.id, 'Abrir pedido ' + i.pedido.numero) : null,
        id ? null : atalho('hoje/documentos/' + i.id, i.resumo ? 'Ver o que foi lido' : 'Abrir registro'))),
  }));
  return [cabecalho('Documentos'), id ? atalho('hoje/documentos', 'Todos os documentos') : atalho('hoje', 'Voltar para Hoje'),
    secao('documentos', id ? 'Registro' : 'Registros disponíveis', id ? linhas[0]?.no || vazio('Este documento saiu do catálogo.') :
      filtravel('documentos', 'Buscar documento', [['', 'Todos os tipos'], ...Object.entries(tipos)], linhas, 'lista',
        'Nenhum documento catalogado.', 'Nenhum documento corresponde aos filtros.', 'Tipo de documento', [
          { chave: 'categoria', rotulo: 'Categoria', opcoes: [['', 'Todas as categorias'], ...Object.entries(categorias)], combina: (l, v) => l.categoria === v },
          { chave: 'origem', rotulo: 'Origem', opcoes: [['', 'Todas as origens'], ...Object.entries(origens)], combina: (l, v) => l.origem === v },
          { chave: 'de', rotulo: 'Desde', tipo: 'data-de', combina: (l, v) => !!l.data && l.data >= v },
          { chave: 'ate', rotulo: 'Até', tipo: 'data-ate', combina: (l, v) => !!l.data && l.data <= v }]))];
}
function respostaAtendimento(m, registro) {
  const chave = 'resposta-' + m.apelido, texto = campo(chave, 'textarea', { rows: 3, maxlength: 1000, 'aria-label': 'Sua resposta para ' + m.apelido, placeholder: 'Diga o que a ponte deve fazer' });
  return el('div', {}, texto, el('div', { class: 'botoes' }, botao('Responder', () => ({ ...registro, acao: 'responder', texto: texto.value.trim() }), { rota: '/api/conversas', classe: 'on', chave: chave + '-enviar', pergunta: 'Enviar essa orientação sobre ' + m.apelido + '? A ponte pode mandar mensagem.' })));
}
function abaConversas(d, id) {
  const itens = (d.conversas || []).filter((i) => !id || i.id === id);
  const situacoes = { ativa: 'Em andamento', pausada: 'Pausada', decisao: 'Aguardando decisão', limite: 'Aguardando serviço de IA' };
  const linhas = itens.map((m) => {
    const registro = { apelido: m.apelido, revisao: m.revisao };
    const principal = m.situacao === 'pausada' ?
      botao('Retomar atendimento', { ...registro, acao: 'continuar' }, { rota: '/api/conversas', classe: 'on',
        pergunta: 'Retomar o atendimento com ' + m.apelido + '? A ponte pode continuar enviando mensagens nesse atendimento.' }) :
      botao('Pausar', { ...registro, acao: 'pausar' }, { rota: '/api/conversas' });
    return {
      termo: [m.apelido, m.origem, situacoes[m.situacao]].join(' '), tipo: m.situacao,
      no: el('article', { class: 'item' },
        el('div', { class: 'linha' }, el('strong', { class: 'nome' }, m.apelido), etiqueta(situacoes[m.situacao] || 'Em andamento', 'neutro')),
        el('p', { class: 'suave' }, [m.origem, m.ate ? 'Prazo ' + quandoLeitura(m.ate) : ''].filter(Boolean).join(' · ')),
        m.situacao === 'decisao' ? el('div', {}, el('p', { class: 'quebra' }, m.pergunta || 'Confira o pedido de aprovação no canal do atendimento.'),
          m.simNao ? el('div', { class: 'botoes' }, botao('Aprovar', { ...registro, acao: 'aprovar' }, { rota: '/api/conversas', classe: 'on', rotuloLongo: 'Aprovar o pedido de ' + m.apelido, pergunta: 'Aprovar o pedido de ' + m.apelido + '? A ponte segue e pode enviar a mensagem.' }),
            botao('Recusar', { ...registro, acao: 'recusar' }, { rota: '/api/conversas', rotuloLongo: 'Recusar o pedido de ' + m.apelido, pergunta: 'Recusar o pedido de ' + m.apelido + '?' })) : respostaAtendimento(m, registro)) : null,
        el('div', { class: 'botoes' }, principal, botao('Encerrar', { ...registro, acao: 'encerrar' }, { rota: '/api/conversas',
          pergunta: 'Encerrar o atendimento com ' + m.apelido + '?' }))),
    };
  });
  return [cabecalho('Atendimentos', 'Acompanhe as conversas autorizadas que a ponte está conduzindo.'), id ? atalho('hoje/conversas', 'Todos os atendimentos') : atalho('hoje', 'Voltar para Hoje'),
    secao('conversas', 'Em acompanhamento', filtravel('conversas', 'Buscar contato ou canal', [['', 'Todas as situações'], ...Object.entries(situacoes)],
      linhas, 'lista', 'Nenhum atendimento em andamento.', 'Nenhum atendimento corresponde aos filtros.'))];
}
const ETAPAS_PEDIDO = {
  fila: 'Recebido na fila', rodando: 'Processamento iniciado', interpretacao: 'Interpretação pela IA',
  acao: 'Ação identificada', entrega: 'Tentativa de entregar o resultado', leitura_banco: 'Consulta ao banco',
  leitura_documento: 'Leitura do documento', transcricao: 'Transcrição de áudio', autorizacao: 'Confirmação consumida',
  cancelamento_solicitado: 'Cancelamento solicitado',
};

function detalheDoPedido(d, id) {
  const pedido = (d.tarefas || []).find((t) => t.id === id);
  const autorizacoes = (d.autorizacoes || []).filter((a) => a.pedido === id || a.confirmacao === id);
  const cancelar = pedido?.cancelavel ? botao('Cancelar pedido', { id }, { rota: '/api/tarefas/cancelar',
    pergunta: 'Cancelar o pedido ' + id + '?' }) : null;
  const eventos = pedido?.eventos || [];
  return [cabecalho('Pedido ' + id), atalho('hoje/tarefas', 'Todas as tarefas'),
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
        i.confirmacao && i.confirmacao !== id ? atalho('hoje/tarefas/' + i.confirmacao, 'Abrir confirmação ' + i.confirmacao) :
          i.pedido && i.pedido !== id ? atalho('hoje/tarefas/' + i.pedido, 'Abrir pedido ' + i.pedido) : null)))) : null];
}

const RESPONSAVEIS = { dono: 'Você decide', robo: 'A Ponte cuida', ia: 'Uma IA está desenvolvendo', ninguem: '' };
const ROTULO_ACAO = { concluir: 'Concluir', adiar: 'Adiar', cancelar: 'Cancelar' };
/** Categoria, prioridade, prazo, responsável e as ações que a origem realmente oferece (P1/M06). */
const quandoTarefa = (t, v) => (t.semHora ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : quandoLeitura(v));
function marcasDaTarefa(t) {
  if (!t.categoria) return null;
  const marcas = [etiqueta(t.categoria, 'neutro')];
  if (t.prioridade === 'alta' && t.ativo) marcas.push(etiqueta('Prioridade alta', 'atencao'));
  if (RESPONSAVEIS[t.responsavel]) marcas.push(etiqueta(RESPONSAVEIS[t.responsavel], 'info'));
  const acoes = Object.entries(t.acoes || {}).filter(([k, v]) => ROTULO_ACAO[k] && v && v.onde === 'registro').map(([k]) => ROTULO_ACAO[k]);
  return el('div', { class: 'marcas' }, marcas, t.prazo ? el('span', { class: 'suave' }, 'Prazo ' + quandoTarefa(t, t.prazo)) : null,
    acoes.length ? el('span', { class: 'suave' }, 'No registro: ' + acoes.join(', ').toLowerCase()) : null);
}
function abaTarefas(d, id) {
  if (id) return detalheDoPedido(d, id);
  const itens = d.tarefas || [];
  const linhas = itens.map(t => ({ termo: [t.id,t.titulo,t.origem,t.canal,t.cancelamentoPendente?'Cancelamento solicitado':'',ROTULO_TAREFA[t.situacao] || t.situacao].join(' '), tipo: t.ativo ? 'ativas' : 'historico',
    no: el('article',{class:'item'},el('div',{class:'linha'},el('strong',{},t.titulo || t.id),etiqueta(t.cancelamentoPendente ? 'Cancelamento solicitado' : ROTULO_TAREFA[t.situacao] || t.situacao,t.ativo?'aviso':'neutro')),
      el('p',{class:'suave'},[t.origem,t.canal,t.id,t.em ? quandoTarefa(t, t.em):''].filter(Boolean).join(' · ')),
      marcasDaTarefa(t),
      t.autorizacoesPendentes ? el('p',{class:'suave'},quantidade(t.autorizacoesPendentes,'autorização pendente','autorizações pendentes')+' · vence '+quandoLeitura(t.prazoAutorizacao)) : null,
      t.recuperavelAte != null ? el('p',{class:'suave'},'Recuperação até '+quandoLeitura(t.recuperavelAte)) : null,
      t.proximo ? el('p',{class:'suave'},t.proximo):null,t.destino ? atalho(t.destino,'Abrir registro'):null,
    t.cancelavel ? botao('Cancelar pedido', { id: t.id }, { rota: '/api/tarefas/cancelar',
      pergunta: 'Cancelar o pedido ' + t.id + '?' }) : null) }));
  return [cabecalho('Central de tarefas','Acompanhe pedidos do WhatsApp e pendências dos registros da ponte.'),
    el('div',{class:'botoes'},atalho('hoje','Voltar para Hoje'),atalho('robo/autorizacoes','Ver autorizações')),
    el('div',{class:'resumo-areas'},resumoArea('hoje/tarefas','Em andamento',quantidade(itens.filter(t=>t.ativo).length,'tarefa','tarefas'),'Inclui pedidos aguardando decisão'),
      resumoArea('robo/autorizacoes','Aguardando confirmação',quantidade((d.autorizacoes||[]).filter(a=>a.situacao==='pendente').length,'operação','operações'),'Confira antes de expirar'),
      resumoArea('hoje/tarefas','Histórico',quantidade(itens.filter(t=>!t.ativo).length,'registro','registros'),'Resultados recentes')),
    el('p',{class:'suave'},'Lista de até 100 registros: autorizações com prazo e entregas atrasadas primeiro.'),
    secao('tarefas','Acompanhamento',filtravel('tarefas','Buscar tarefa',[['','Todas'],['ativas','Em andamento'],['historico','Histórico']],linhas,'lista','Nenhuma tarefa registrada.','Nenhuma tarefa corresponde aos filtros.'))];
}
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
