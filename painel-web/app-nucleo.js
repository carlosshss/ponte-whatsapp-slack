'use strict';
// Todo texto vindo da ponte entra por textContent (nunca innerHTML): nomes de produtos vêm da internet/OCR.
const raiz = document.getElementById('raiz'), recado = document.getElementById('recado');
let atualizacaoPedida = false;
let csrf = '', D = null, emAcao = false, acessoRemotoAtivo = false;
const ABAS = [['hoje', '☼', 'Hoje'], ['dinheiro', 'R$', 'Dinheiro'], ['casa', '⌂', 'Casa'], ['aspirador', '🧹', 'Aspirador'], ['arvore', '🌳', 'Publicações'], ['robo', '⚙︎', 'Robô']];
// f11-1: o menu tem 5 abas (Publicações entrou em Robô › Atividade). ABAS acima segue valendo só para ler endereços antigos.
const MENU = [['hoje', '☼', 'Hoje'], ['dinheiro', 'R$', 'Dinheiro'], ['casa', '⌂', 'Casa'], ['aspirador', '🧹', 'Aspirador'], ['robo', '⚙︎', 'Robô']];
// Sub-abas de cada aba: [endereço, nome]. Hoje e Aspirador não têm.
const SUBABAS = {
  dinheiro: [['mes', 'Mês'], ['contas', 'Contas'], ['extrato', 'Extrato'], ['longo-prazo', 'Longo prazo']],
  casa: [['lista', 'Lista'], ['pedidos', 'Pedidos']],
  robo: [['estado', 'Estado'], ['atividade', 'Atividade'], ['ajustes', 'Ajustes']],
};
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
  hoje: ['bem-estar', 'atalhos', 'pendencias', 'agenda', 'tarefas', 'documentos', 'conversas'], busca: [], dinheiro: ['resumo', 'projecao', 'contas', 'cartoes', 'gastos', 'extrato', 'banco', 'financiamentos', 'agora', 'mes', 'longo-prazo'], casa: ['resumo', 'assistente', 'lista', 'pedidos', 'lotes', 'recorrencia', 'faturas', 'estoque', 'precos', 'ofertas', 'compras', 'carrinho', 'links', 'encomendas', 'equipamentos', 'gestao', 'orcamento', 'economia', 'bem-estar', 'falta', 'onde-comprar'],
  aspirador: [], arvore: ['geral'], robo: ['estado', 'atividade', 'ajustes', 'conexao', 'assistente', 'historico', 'preferencias', 'diagnostico', 'desempenho', 'notificacoes', 'integracoes', 'auditoria', 'memoria', 'autorizacoes', 'configuracoes', 'fontes'],
};
// Os nomes são os mesmos das seções; o caminho não depende de dados financeiros ou de conteúdo privado.
const NOMES_SECOES = {
  atalhos:'Atalhos', pendencias:'Pendências', agenda:'Agenda', tarefas:'Central de tarefas', documentos:'Documentos', conversas:'Atendimentos',
  agora: 'Agora', mes: 'O mês', 'longo-prazo': 'Longo prazo', pedidos: 'Pedidos', estado: 'Estado', atividade: 'Atividade', ajustes: 'Ajustes',
  resumo:'Visão geral', projecao:'Próximo mês', contas:'Contas', cartoes:'Cartões', gastos:'Gastos', extrato:'Extrato consolidado', banco:'Banco', financiamentos:'Financiamentos',
  assistente:'Assistente', lista:'Lista e estoque', faturas:'Faturas da casa', estoque:'Lista e estoque', precos:'Preços online', ofertas:'Ofertas locais', compras:'Compras',
  carrinho:'Carrinho', links:'Links para comprar', encomendas:'Encomendas', equipamentos:'Casa e manutenção', gestao:'Gestão da casa', lotes:'Lotes e validade', recorrencia:'Compras recorrentes', orcamento:'Orçamento', economia:'Economia', 'bem-estar':'Bem-estar', 'em-andamento':'Em andamento', historico:'Histórico', 'novo-pedido':'Novo pedido',
  falta:'O que falta', 'onde-comprar':'Onde comprar',
  claude:'Claude', codex:'Codex', deepseek:'DeepSeek', geral:'Visão geral', conexao:'Conexão', configuracoes:'Configurações', preferencias:'Avisos', diagnostico:'Diagnóstico',
  desempenho:'Desempenho', notificacoes:'Notificações', integracoes:'Integrações', auditoria:'Auditoria', memoria:'Memória', autorizacoes:'Autorizações',
};
// f08: a Casa tem 3 telas (O que falta, Onde comprar, Compras). Os hashes antigos continuam valendo e abrem a tela que recebeu o conteúdo.
// O valor é a parte nova ('parte') ou, para outra aba, 'aba/parte'. O servidor ainda manda os nomes antigos: o redirecionamento é só aqui.
// Dinheiro e Robô ficam vazios até as etapas 4 e 5 da f08.
const APELIDOS_DESTINO = {
  casa: { '': 'falta', resumo: 'falta', lista: 'falta', estoque: 'falta', lotes: 'falta', recorrencia: 'falta', equipamentos: 'falta',
    ofertas: 'onde-comprar', precos: 'onde-comprar',
    pedidos: 'compras', carrinho: 'compras', links: 'compras', encomendas: 'compras', orcamento: 'compras', gestao: 'compras', economia: 'compras',
    faturas: 'dinheiro/contas', 'bem-estar': 'hoje/bem-estar', assistente: 'robo/assistente' },
  dinheiro: { '': 'agora', resumo: 'agora', contas: 'mes', cartoes: 'mes', gastos: 'mes', extrato: 'mes', banco: 'mes', financiamentos: 'longo-prazo', projecao: 'longo-prazo' }, robo: { '': 'conexao', estado: 'conexao', atividade: 'historico', ajustes: 'configuracoes', diagnostico: 'conexao', integracoes: 'conexao', fontes: 'conexao',
    desempenho: 'historico', notificacoes: 'historico', auditoria: 'historico', autorizacoes: 'historico',
    assistente: 'configuracoes', preferencias: 'configuracoes', memoria: 'configuracoes' },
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
// f11-1: guarda o nome antigo de um link trocado pelo endereço novo ({ para: 'robo/ajustes', apelido: 'memoria' }); some na próxima navegação.
let apelidoDeEntrada = null;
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
  const valida = DESTINOS[aba]?.includes(parte) ? parte : '';
  // Um pedido (casa/carrinho/<id>) ou uma encomenda (casa/encomendas/<n>) abertos seguem como estão: são registros dentro de Compras.
  const novo = pedido ? valida : APELIDOS_DESTINO[aba]?.[valida] ?? valida;
  // quarto item: o nome antigo que foi traduzido ('' se o hash já era o nome novo)
  const apelido = novo !== valida ? valida : '';
  if (novo.includes('/')) return [...novo.split('/'), ''];
  // f11-1: o link antigo foi trocado pelo endereço novo (normalizarRota); o nome antigo segue valendo para abrir o bloco certo
  const lembrado = apelidoDeEntrada && location.hash === '#' + apelidoDeEntrada.para ? apelidoDeEntrada.apelido : '';
  return [aba, novo, pedido, lembrado || apelido];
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
/** f11-1: "Atualizado às 18:08" (a única indicação de leitura do topo); sem leitura confirmada, diz isso. */
const textoAtualizado = () => ultimaLeitura ? 'Atualizado às ' + ultimaLeitura.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Sem leitura confirmada';
// No celular a hora vem embaixo do título (no computador ela fica na barra de cima).
const cabecalho = (titulo, detalhe) => el('div', { class: 'titulo-pagina' }, el('h1', { tabindex: '-1' }, titulo), detalhe ? el('p', { class: 'suave' }, detalhe) : null,
  el('p', { class: 'suave atualizado-texto atualizado-titulo' }, textoAtualizado()));

let exigeSegundoFator = false;
let pedeUsuario = false;
function telaLogin(semSenha, msg) {
  const usuario = pedeUsuario ? el('input', { type: 'text', name: 'usuario', autocomplete: 'username', autocapitalize: 'none', required: true, maxlength: 80, placeholder: 'seu usuário' }) : null;
  const senha = el('input', { type: 'password', name: 'senha', autocomplete: 'current-password', required: true });
  const mostrar = el('button', { type: 'button', class: 'leve entrar-mostrar', 'aria-pressed': 'false', onclick: () => {
    const ver = senha.type === 'password';
    senha.type = ver ? 'text' : 'password';
    mostrar.textContent = ver ? 'ocultar' : 'mostrar';
    mostrar.setAttribute('aria-pressed', String(ver));
  } }, 'mostrar');
  const codigo = exigeSegundoFator ? el('input', { type: 'text', name: 'codigo', autocomplete: 'one-time-code', inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: 6, required: true }) : null;
  const entrar = el('button', { class: 'on', type: 'submit', disabled: semSenha }, 'Entrar');
  const erro = el('p', { class: 'erro', role: 'alert', hidden: !msg }, msg);
  raiz.replaceChildren(el('main', { class: 'entrada' }, el('div', { class: 'entrar cartao' }, marcaPainel(),
    el('h1', {}, 'Entrar'),
    semSenha ? el('p', { class: 'erro' }, 'A senha do painel ainda não foi definida.') : null,
    el('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      if (entrar.disabled) return;
      entrar.disabled = true;
      entrar.textContent = 'Entrando…';
      erro.hidden = true;
      senha.removeAttribute('aria-invalid');
      try {
        await api('/api/login', { usuario: usuario?.value, senha: senha.value, codigo: codigo?.value });
        senha.value = '';
        await iniciar();
      } catch (e) {
        erro.textContent = e.status ? e.message : 'Sem conexão com o robô. Tente novamente.';
        if (e.status === 401) senha.setAttribute('aria-invalid', 'true');
        erro.hidden = false;
        senha.focus();
        senha.select();
      } finally {
        entrar.disabled = false;
        entrar.textContent = 'Entrar';
      }
    } }, usuario ? el('label', {}, 'Usuário', usuario) : null, el('label', {}, 'Senha', el('span', { class: 'entrar-senha' }, senha, mostrar)),
    codigo ? el('label', {}, 'Código do autenticador', codigo) : null, erro, entrar),
    el('p', { class: 'suave entrar-dica' }, 'Para trocar a senha, entre e vá em Robô › Ajustes › Trocar senha.'))));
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
    el('strong', { class: 'indicador-valor ' + acento + (['Não disponível', 'Sem dado'].includes(valor) ? ' indicador-texto' : '') }, valor), el('span', { class: 'suave' }, detalhe),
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
    if (a.aba === 'dinheiro') return a.rotulo === 'Responder' ? 'dinheiro/agora' : 'dinheiro/contas';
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
  const fontes = Array.isArray(d.vigiaFontes) ? d.vigiaFontes : [];
  const pendentes = fontes.filter(f => f?.estado !== 'atualizada').length;
  const statusFontes = !fontes.length ? 'Fontes sem informação' : pendentes
    ? pendentes + ' de ' + quantidade(fontes.length, 'fonte', 'fontes') + ' com pendência'
    : quantidade(fontes.length, 'fonte em dia', 'fontes em dia');
  const vigia = atalho('robo/fontes', statusFontes + ' · ' + resumoChecagem(d.coerencia), 'hoje-fontes');
  return [cabecalho('Hoje', data), resumo, vigia, indicadoresHoje(d),
    secao('atalhos', 'Acesso rápido', el('div', { class: 'lista atalhos hoje-atalhos' }, atalhos.map(([href, marca, titulo]) =>
      atalho(href, [icone(marca), el('span', {}, titulo), el('span', { class: 'seta', 'aria-hidden': 'true' }, '›')], 'atalho')))),
    el('div', { class: 'grade-hoje' }, pendencias, secao('agenda', 'Agenda dos próximos dias', agenda, atalho('hoje/agenda', 'Abrir agenda')))];
}

