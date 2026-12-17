'use strict';
/**
 * Links para comprar (pedido do dono, 17/12/2026): a Ponte não põe nada no carrinho das lojas.
 * Quando ele quer um produto, ela acha o preço nos apps do celular, manda o link e guarda o link
 * aqui, em estado.linksCompra. A compra é dele, no app da loja.
 *
 * O link é, nesta ordem:
 *  1. o link do próprio produto, quando o app mostrou um (tipo 'produto');
 *  2. o link da busca na loja com o título exato do produto achado (tipo 'busca').
 * "Comprei" e "Descartar" só marcam: não mexem em estoque nem em gasto.
 */
const { chaveProduto } = require('./util');

const LIMITE = 200;
const SITUACOES = ['aberto', 'comprei', 'descartado'];
const ORIGENS = ['whatsapp', 'painel', 'foto', 'leitura automática'];
const FRASE_CARRINHO = 'Não ponho no carrinho por enquanto; deixei o link salvo no painel.';
const FRASE_PAINEL = 'Salvei no painel, em Casa › Links para comprar.';

const LOJAS = {
  amazon: { nome: 'Amazon', hosts: ['amazon.com.br', 'www.amazon.com.br', 'a.co', 'amzn.to'],
    busca: (t) => 'https://www.amazon.com.br/s?k=' + encodeURIComponent(t) },
  mercadoLivre: { nome: 'Mercado Livre', hosts: ['mercadolivre.com.br', 'www.mercadolivre.com.br', 'produto.mercadolivre.com.br', 'lista.mercadolivre.com.br', 'mercadolivre.com'],
    busca: (t) => 'https://lista.mercadolivre.com.br/' + encodeURIComponent(String(t).trim().replace(/\s+/g, '-')) },
  shopee: { nome: 'Shopee', hosts: ['shopee.com.br', 'www.shopee.com.br', 's.shopee.com.br'],
    busca: (t) => 'https://shopee.com.br/search?keyword=' + encodeURIComponent(t) },
};
const nomeDaLoja = (loja) => LOJAS[loja]?.nome || String(loja || '');
const ROTULO_TIPO = { produto: 'link do produto', busca: 'link da busca na loja', colado: 'link colado por você' };

/** URL https de uma das lojas, ou null. */
function urlDaLoja(texto, loja = null) {
  const m = String(texto || '').match(/https:\/\/[^\s<>"']+/i);
  if (!m) return null;
  try {
    const u = new URL(m[0].replace(/[).,;]+$/, ''));
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const dona = Object.keys(LOJAS).find((k) => LOJAS[k].hosts.includes(u.hostname.toLowerCase()));
    if (!dona || (loja && dona !== loja)) return null;
    return { loja: dona, url: u.href };
  } catch { return null; }
}
/** O endereço é uma página de busca (não o anúncio)? */
const ehBusca = (url) => /\/s\?|[?&](?:k|keyword|q)=|lista\.mercadolivre|\/search\b/i.test(String(url || ''));

/** Título do produto como a loja escreve, sem quebra de linha e sem espaço sobrando. */
const tituloLimpo = (t) => String(t || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

/**
 * O link para um produto lido no app: o do próprio produto, se o app mostrou um endereço do
 * anúncio (campo link/url ou texto do compartilhamento), senão a busca da loja com o título exato.
 */
function linkDoProduto(loja, p = {}) {
  if (!LOJAS[loja]) return null;
  for (const fonte of [p.link, p.url, p.compartilhar]) {
    const u = urlDaLoja(fonte, loja);
    if (u && !ehBusca(u.url)) return { tipo: 'produto', link: u.url };
  }
  const titulo = tituloLimpo(p.produto || p.nome || p.titulo);
  return titulo ? { tipo: 'busca', link: LOJAS[loja].busca(titulo) } : null;
}

function criarLinksCompra({ estado, salvarEstado = () => {}, agora = Date.now } = {}) {
  const lista = () => (Array.isArray(estado.linksCompra) ? estado.linksCompra : (estado.linksCompra = []));
  let seq = 0;
  const novoId = () => (agora().toString(36) + (++seq).toString(36) + Math.random().toString(36).slice(2, 6)).slice(-12);
  const chaveDe = (pedido, loja, link) => (chaveProduto(pedido || '') || link) + '|' + loja;

  /**
   * Guarda (ou atualiza) um link. O mesmo produto na mesma loja atualiza preço e data e guarda o
   * preço antigo no histórico. Devolve a entrada salva, ou null sem link.
   */
  function salvar({ pedido, titulo, loja, preco = null, unitario = null, frete = null, tipo, link, origem = 'whatsapp' } = {}) {
    if (!LOJAS[loja]) return null;
    const valida = urlDaLoja(link, loja);
    if (!valida) return null;
    link = valida.url;
    if (tipo === 'produto' && ehBusca(link)) tipo = 'busca';
    const ls = lista(), chave = chaveDe(pedido || titulo, loja, link);
    const agoraMs = agora();
    const valor = Number.isFinite(preco) && preco > 0 ? Math.round(preco * 100) / 100 : null;
    const existente = ls.find((e) => e.chave === chave);
    const dados = {
      titulo: tituloLimpo(titulo) || tituloLimpo(pedido), loja, preco: valor,
      unitario: unitario && Number.isFinite(unitario.valor) ? { valor: Math.round(unitario.valor * 100) / 100, rotulo: String(unitario.rotulo || '') } : null,
      frete: Number.isFinite(frete) && frete >= 0 ? frete : null,
      tipo: ROTULO_TIPO[tipo] ? tipo : 'busca', link: String(link), origem: ORIGENS.includes(origem) ? origem : 'whatsapp',
    };
    if (existente) {
      const historico = Array.isArray(existente.historico) ? existente.historico : [];
      if (existente.preco !== null && existente.preco !== valor) historico.push({ preco: existente.preco, em: existente.atualizadoEm || existente.salvoEm });
      Object.assign(existente, dados, { historico: historico.slice(-20), atualizadoEm: agoraMs,
        situacao: existente.situacao === 'descartado' ? 'aberto' : existente.situacao });
      ls.splice(ls.indexOf(existente), 1);
      ls.push(existente);
      salvarEstado();
      return existente;
    }
    const entrada = { id: novoId(), chave, pedido: tituloLimpo(pedido) || dados.titulo, ...dados,
      salvoEm: agoraMs, atualizadoEm: agoraMs, situacao: 'aberto', historico: [] };
    ls.push(entrada);
    if (ls.length > LIMITE) ls.splice(0, ls.length - LIMITE);
    salvarEstado();
    return entrada;
  }

  /** Link colado à mão no painel. A loja vem do endereço. */
  function colar(link, pedido = '') {
    const u = urlDaLoja(link);
    if (!u) return { ok: false, texto: 'Cole um link da Amazon, do Mercado Livre ou da Shopee.' };
    const nome = tituloLimpo(pedido) || 'Link colado';
    const e = salvar({ pedido: pedido ? nome : u.url, titulo: nome, loja: u.loja, tipo: ehBusca(u.url) ? 'busca' : 'colado', link: u.url, origem: 'painel' });
    return e ? { ok: true, entrada: e, texto: 'Link salvo.' } : { ok: false, texto: 'Não consegui salvar o link.' };
  }

  function marcar(id, situacao) {
    if (!SITUACOES.includes(situacao)) return { ok: false, texto: 'Situação inválida.' };
    const e = lista().find((x) => x.id === id);
    if (!e) return { ok: false, texto: 'Link não encontrado.' };
    e.situacao = situacao;
    e.marcadoEm = agora();
    salvarEstado();
    return { ok: true, entrada: e };
  }

  /** Lista para o painel, mais recentes primeiro, com filtro opcional por loja e situação. */
  function listar({ loja = '', situacao = '' } = {}) {
    return lista().filter((e) => (!loja || e.loja === loja) && (!situacao || e.situacao === situacao))
      .slice().reverse().map((e) => ({ ...e, lojaNome: nomeDaLoja(e.loja), tipoRotulo: ROTULO_TIPO[e.tipo] || ROTULO_TIPO.busca }));
  }

  return { salvar, colar, marcar, listar };
}

/** "Amazon: R$ 9,90 (R$ 4,95/litro), frete grátis. Leite X 2 L\n   link da busca na loja: https://…" */
function linhaDoLink(e, { reais = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',') } = {}) {
  const preco = Number.isFinite(e.preco) ? reais(e.preco) + (e.unitario ? ' (' + reais(e.unitario.valor) + '/' + e.unitario.rotulo + ')' : '') : 'preço não lido';
  const frete = e.frete === 0 ? ', frete grátis' : Number.isFinite(e.frete) ? ', mais ' + reais(e.frete) + ' de frete' : '';
  return nomeDaLoja(e.loja) + ': ' + preco + frete + '. ' + e.titulo + '\n   ' + (ROTULO_TIPO[e.tipo] || ROTULO_TIPO.busca) + ': ' + e.link;
}

module.exports = { criarLinksCompra, linkDoProduto, urlDaLoja, linhaDoLink, nomeDaLoja, ehBusca,
  LOJAS_LINK: LOJAS, ROTULO_TIPO, FRASE_CARRINHO, FRASE_PAINEL, LIMITE };
