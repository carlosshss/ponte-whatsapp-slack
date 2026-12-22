'use strict';
// ---------- Casca do painel (f11-1) ----------
// Endereços novos, redirecionamento dos antigos, menu ⋯ da barra de cima, janela de detalhe e as peças comuns (selo, linha de item, cartão de resumo).
// O conteúdo de cada aba continua o de antes: as etapas f11-2 a f11-6 redesenham uma aba por vez, usando estas peças.

/** Endereço novo (sem "#") de uma tela, dado o destino que destinoAtual() devolve ([aba, parte, id, apelido]). */
function rotaPublica([aba, parte = '', id = '', apelido = '']) {
  const comId = (r) => (id ? r + '/' + id : r);
  if (aba === 'busca') return 'busca';
  if (aba === 'arvore') return 'robo/atividade'; // Publicações entrou em Robô › Atividade
  if (aba === 'aspirador') return 'aspirador';
  if (aba === 'hoje') return ['pendencias', 'atalhos'].includes(parte) ? 'hoje' : comId(parte ? 'hoje/' + parte : 'hoje');
  if (aba === 'dinheiro') {
    if (id) return 'dinheiro/' + parte + '/' + id; // conta, gasto ou lançamento aberto: o registro mantém o endereço
    const alvo = parte === 'mes' ? apelido : parte;
    if (['contas', 'cartoes'].includes(alvo)) return 'dinheiro/contas';
    if (['extrato', 'gastos', 'banco'].includes(alvo)) return 'dinheiro/extrato';
    if (['longo-prazo', 'financiamentos', 'projecao'].includes(alvo)) return 'dinheiro/longo-prazo';
    return 'dinheiro/mes';
  }
  if (aba === 'casa') {
    if (id) return 'casa/' + parte + '/' + id; // pedido ou encomenda aberto
    return parte === 'compras' ? 'casa/pedidos' : 'casa/lista';
  }
  if (aba === 'robo') {
    const grupo = APELIDOS_DESTINO.robo[parte] || parte;
    return grupo === 'historico' ? 'robo/atividade' : grupo === 'configuracoes' ? 'robo/ajustes' : 'robo/estado';
  }
  return 'hoje';
}
/** Sub-aba (endereço) da tela em que o painel está: 'mes', 'lista', 'estado'... ('' quando a aba não tem sub-abas). */
const subAbaPublica = (aba, parte, id, apelido) => (aba === 'casa' && id ? 'pedidos' : SUBABAS[aba] ? rotaPublica([aba, parte, id, apelido]).split('/')[1] || '' : ''); // pedido ou encomenda aberto fica em Pedidos

/**
 * Troca um endereço antigo pelo novo (#robo/conexao vira #robo/estado). Não recarrega nada: só reescreve o endereço, sem criar entrada no histórico.
 * O nome antigo fica guardado para abrir o mesmo bloco (#robo/memoria abre "Memória" em Ajustes). Devolve true quando trocou.
 */
function normalizarRota() {
  const bruto = location.hash.replace(/^#/, '').replace(/\/+$/, '');
  if (!bruto) return false;
  const destino = destinoAtual(), alvo = rotaPublica(destino);
  if (alvo === bruto) return false;
  const grupoRobo = destino[0] === 'robo' ? APELIDOS_DESTINO.robo[destino[1]] : '';
  const apelido = destino[3] || (grupoRobo && grupoRobo !== destino[1] ? destino[1] : '');
  apelidoDeEntrada = apelido ? { para: alvo, apelido } : null;
  try { history.replaceState(null, '', '#' + alvo); } catch { /* sem history: o destino antigo ainda abre a tela certa */ }
  return true;
}

/** Barra de sub-abas no padrão novo (Dinheiro, Casa e Robô). `atual` é o endereço da sub-aba. */
const subAbas = (aba, atual) => subsecoes(aba, atual, SUBABAS[aba]);

// ---------- peças comuns ----------
/** Selo com significado fixo: ok (verde), aviso (âmbar), ruim (vermelho), neutro (cinza). Sempre com texto. */
const selo = (texto, tom = 'neutro') => el('span', { class: 'selo selo-' + (['ok', 'aviso', 'ruim', 'neutro'].includes(tom) ? tom : 'neutro') }, texto);
/** Linha de item padrão: nome e apoio à esquerda, valor e no máximo uma ação à direita. Tocar na linha abre o detalhe (href ou aoAbrir). */
function linhaItem({ nome, apoio = '', valor = '', acao = null, selo: seloItem = null, href = '', aoAbrir = null }) {
  const texto = el('span', { class: 'item-linha-texto' }, el('span', { class: 'item-linha-nome' }, nome), apoio ? el('span', { class: 'item-linha-apoio' }, apoio) : null);
  const direita = [seloItem, valor ? el('span', { class: 'item-linha-valor' }, valor) : null, acao];
  const corpo = href || aoAbrir ? (href ? atalho(href, texto, 'item-linha-abrir') : el('button', { type: 'button', class: 'item-linha-abrir', onclick: aoAbrir }, texto)) : texto;
  return el('div', { class: 'item-linha' }, corpo, el('span', { class: 'item-linha-direita' }, direita));
}
/** Cartão de resumo: rótulo de 1 linha, valor e apoio de 1 linha. `destaque` usa a letra de 28 px (só para dinheiro). */
/** `lado` ({ rotulo, valor, apoio }) põe um segundo número no mesmo cartão, separado por uma linha. */
const cartaoResumo = ({ rotulo, valor, apoio = '', destaque = false, lado = null }) => {
  const numero = (n) => [el('span', { class: 'cartao-resumo-rotulo' }, n.rotulo), el('strong', { class: 'cartao-resumo-valor' }, n.valor), n.apoio ? el('span', { class: 'cartao-resumo-apoio' }, n.apoio) : null];
  return el('div', { class: 'cartao-resumo' + (destaque ? ' cartao-resumo-destaque' : '') + (lado ? ' cartao-resumo-duplo' : '') },
    ...(lado ? [{ rotulo, valor, apoio }, lado].map((n) => el('div', { class: 'cartao-resumo-parte' }, ...numero(n))) : numero({ rotulo, valor, apoio })));
};

// ---------- menu ⋯ da barra de cima ----------
function sairDoPainel() {
  return api('/api/sair', {}).then(() => abrirLogin()).catch((e) => {
    if (e.status === 401) abrirLogin();
    else avisar('Não consegui encerrar a sessão. Tente novamente.', true);
  });
}
function atualizarAgora() {
  if (!emAcao) { atualizacaoPedida = true; carregar(); }
}
/** O botão ⋯ e o menu que ele abre: Atualizar agora, Tema, Ajustes do robô, Atividade e publicações, Sair do painel. No celular o menu abre como folha por baixo. */
function menuMais() {
  const botaoMais = el('button', { type: 'button', class: 'icone-topo menu-mais-botao', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'menu-mais', 'aria-label': 'Menu', 'data-foco': 'menu-mais' }, '⋯');
  const fundo = el('div', { class: 'menu-mais-fundo', hidden: true });
  const fechar = (devolverFoco = false) => {
    menu.hidden = true; fundo.hidden = true;
    botaoMais.setAttribute('aria-expanded', 'false');
    if (devolverFoco) botaoMais.focus({ preventScroll: true });
  };
  const item = (rotulo, apoio, aoClicar) => el('button', { type: 'button', class: 'menu-mais-item', onclick: () => { fechar(); aoClicar(); } },
    el('span', {}, rotulo), apoio ? el('span', { class: 'suave' }, apoio) : null);
  const primeiro = item('⟳ Atualizar agora', 'busca os dados de novo; leva alguns segundos', atualizarAgora);
  const menu = el('div', { class: 'menu-mais', id: 'menu-mais', role: 'group', 'aria-label': 'Menu', hidden: true,
    onkeydown: (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); fechar(true); } },
    onclick: (ev) => { if (ev.target.closest && ev.target.closest('a')) fechar(); } },
  el('div', { class: 'menu-mais-cab' }, el('strong', {}, 'Menu'), el('span', { class: 'suave atualizado-texto atualizado-menu' }, textoAtualizado()),
    el('button', { type: 'button', class: 'menu-mais-fechar', 'aria-label': 'Fechar o menu', onclick: () => fechar(true) }, '✕')),
  primeiro, botaoTema(),
  atalho('robo/ajustes', 'Ajustes do robô', 'menu-mais-item'),
  atalho('robo/atividade', 'Atividade e publicações', 'menu-mais-item'),
  item('Sair do painel', '', sairDoPainel));
  botaoMais.addEventListener('click', () => {
    if (!menu.hidden) return fechar(true);
    menu.hidden = false; fundo.hidden = false;
    botaoMais.setAttribute('aria-expanded', 'true');
    primeiro.focus({ preventScroll: true });
  });
  fundo.addEventListener('click', () => fechar(true));
  menu.hidden = true; fundo.hidden = true;
  return el('div', { class: 'menu-mais-area' }, botaoMais, fundo, menu);
}

// ---------- janela de detalhe (modelo P15) ----------
let janelaDetalhe = null;
const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/**
 * Janela de detalhe por cima da tela: título, valor grande, linha de apoio, corpo livre, ações e um único "← Voltar".
 * Fecha com Esc, com o "← Voltar" e tocando fora. O foco fica preso dentro dela (e o resto da tela fica inerte) e volta para onde estava.
 * `acoes`: botões já prontos (principal, secundário, link; o que apaga vai em vermelho com a classe "perigo" e pede confirmação).
 */
function abrirJanelaDetalhe({ titulo, valor = '', apoio = '', corpo = null, acoes = [], aoFechar = null } = {}) {
  if (janelaDetalhe) janelaDetalhe.fechar();
  const anterior = document.activeElement;
  const voltar = el('button', { type: 'button', class: 'janela-voltar btn-link', 'data-foco': 'janela-voltar', onclick: () => fechar() }, '← Voltar');
  const janela = el('div', { class: 'janela-detalhe', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'janela-titulo', tabindex: '-1' },
    el('div', { class: 'janela-cab' }, voltar),
    el('h2', { class: 'janela-titulo', id: 'janela-titulo' }, titulo),
    valor ? el('p', { class: 'janela-valor' }, valor) : null,
    apoio ? el('p', { class: 'janela-apoio suave' }, apoio) : null,
    corpo ? el('div', { class: 'janela-corpo' }, corpo) : null,
    acoes.length ? el('div', { class: 'janela-acoes' }, acoes) : null);
  const fundo = el('div', { class: 'janela-fundo',
    onclick: (ev) => { if (ev.target === fundo) fechar(); },
    onkeydown: (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); fechar(); return; }
      if (ev.key !== 'Tab') return;
      const lista = [...janela.querySelectorAll(FOCAVEIS)].filter((n) => !n.hidden);
      if (!lista.length) { ev.preventDefault(); janela.focus(); return; }
      const primeiro = lista[0], ultimo = lista[lista.length - 1], ativo = document.activeElement;
      if (ev.shiftKey && (ativo === primeiro || ativo === janela)) { ev.preventDefault(); ultimo.focus(); }
      else if (!ev.shiftKey && ativo === ultimo) { ev.preventDefault(); primeiro.focus(); }
    } }, janela);
  function fechar() {
    if (janelaDetalhe?.fundo !== fundo) return;
    janelaDetalhe = null;
    fundo.remove();
    raiz.removeAttribute('inert');
    document.body.classList.remove('janela-aberta');
    if (anterior && typeof anterior.focus === 'function') anterior.focus({ preventScroll: true });
    if (aoFechar) aoFechar();
  }
  raiz.setAttribute('inert', '');
  document.body.classList.add('janela-aberta');
  document.body.append(fundo);
  janelaDetalhe = { fundo, janela, fechar };
  voltar.focus({ preventScroll: true });
  return janelaDetalhe;
}

// ---------- as telas de cada aba, na casca nova ----------
// Casa › Lista = O que falta + Onde comprar; Robô › Atividade = linha do tempo do Robô (com as Publicações). As funções de cada tela seguem como eram (os testes as chamam direto).
telas.casa = (d, parte, id, apelido) => {
  const tela = [abaCasa(d, parte, id, apelido)].flat();
  if (parte !== 'falta' || id || !d.dia) return tela;
  return [...tela, ...[abaCasa(d, 'onde-comprar', id, apelido)].flat().slice(3)]; // pula o que se repete: título, sub-abas e aviso
};
telas.robo = abaRobo; // Robô: Estado, Atividade (Publicações, Histórico, Tarefas e Avisos) e Ajustes; abaRobo chama desenharRoboEstado/Atividade/Ajustes
