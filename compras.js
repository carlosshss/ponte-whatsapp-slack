'use strict';

const { createHash, randomBytes } = require('node:crypto');
const financeiro = require('./compras-financeiro');
const inteligencia = require('./compras-inteligencia');
const revisaoViva = require('./compras-revisao-viva');
const sincronizacao = require('./compras-sincronizacao');
const { matrizDaLoja } = require('./compras-capacidades');
const { lerCondicoes, custoTotal, cenariosDePagamento } = require('./compras-custos');
const { acaoPedido, revisar, textoRevisao, anotarSugestao, registroExiste } = require('./compras-pedidos');
const entregasUnificadas = require('./compras-entregas');

const LOJAS = {
  mercadoLivre: {
    nome: 'Mercado Livre',
    pedidos: 'https://www.mercadolivre.com.br/compras/lista',
    busca: (q) => 'https://lista.mercadolivre.com.br/' + encodeURIComponent(q.replace(/\s+/g, '-')),
    anuncio: (u) => ['www.mercadolivre.com.br', 'produto.mercadolivre.com.br'].includes(u.hostname) &&
      /(?:^|\/)(?:p\/)?MLB[-\d]/i.test(u.pathname),
  },
  amazon: {
    nome: 'Amazon Brasil',
    pedidos: 'https://www.amazon.com.br/gp/your-account/order-history',
    busca: (q) => 'https://www.amazon.com.br/s?k=' + encodeURIComponent(q),
    anuncio: (u) => ['amazon.com.br', 'www.amazon.com.br'].includes(u.hostname) &&
      /\/(?:dp|gp\/product)\/[a-z\d]{10}(?:\/|$)/i.test(u.pathname),
  },
  shopee: {
    nome: 'Shopee',
    pedidos: 'https://shopee.com.br/user/purchase/',
    busca: (q) => 'https://shopee.com.br/search?keyword=' + encodeURIComponent(q),
    anuncio: (u) => ['shopee.com.br', 'www.shopee.com.br'].includes(u.hostname) &&
      (/-i\.\d+\.\d+(?:\/|$)/.test(u.pathname) || /^\/product\/\d+\/\d+(?:\/|$)/.test(u.pathname)),
  },
  google: {
    nome: 'Google Shopping',
    busca: (q) => 'https://www.google.com/search?tbm=shop&q=' + encodeURIComponent(q),
  },
};
const DIA = 86400000;
// Mercados locais (compra com retirada): sem frete por natureza — a comparação não pode tratá-los como 'custo incompleto'.
const LOCAIS = new Set(['Brasil Atacadista', 'Fort Atacadista', 'Catarinão']);
const LIMITE_ITENS = 50;
const INTERVALO_LOJA = 6 * 3600000;
const VALIDADE_COMPARACAO = 10 * 60000;
const limpar = (v, limite = 120) => String(v ?? '').replace(/[\u0000-\u001f*_~`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limite);
const normalizar = (v) => limpar(v).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const chave = (valor) => createHash('sha256').update(JSON.stringify(valor)).digest('hex').slice(0, 16);
const centavos = (valor) => typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor < 10000000 ? Math.round(valor * 100) : null;
const dinheiro = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Conteúdo do anúncio pelo título ("500g", "1 Kg", "2x250g", "900ml") → { q: kg ou litros, un } ou null. */
function baseDe(nome) {
  const t = String(nome || '').toLowerCase().replace(/,(\d)/g, '.$1');
  const m = t.match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/);
  if (!m) return null;
  const n = Number(m[1] || 1), v = Number(m[2]);
  const q = (m[3] === 'kg' || m[3] === 'l' ? v : v / 1000) * n;
  return q > 0 && n >= 1 && n <= 50 ? { q, un: m[3] === 'l' || m[3] === 'ml' ? 'L' : 'kg' } : null;
}
/** Kit/fardo ("12 UNI", "Kit 2x1kg", "Pack"): não é o item avulso que ele pediu. */
const ehMultipack = (nome) => { const t = String(nome || '').toLowerCase(); const u = t.match(/\b(\d{1,3})\s*(?:uni\w*|un|pcs|pecas|peças)\b/); return !!(u && Number(u[1]) > 1) || /\b(?:kit|pack|fardo)\b|\bcaixa (?:com|c\/)\b|\b\d+\s*[x×]\s*\d/.test(t); };
const valorPorBase = (o) => { const b = baseDe(o.nome); return b ? (o.preco + (Number.isFinite(o.frete) ? o.frete : 0)) / b.q : null; };
/** Frete grátis primeiro; depois o mais barato POR KG/LITRO quando todos têm a medida no título (500 g não ganha de 1 kg só por ser menor). */
// O mais barato de verdade: frete conhecido soma, frete "a confirmar" não joga o anúncio para o fim (na Amazon quase tudo é grátis; um item de R$ 3 não pode ficar atrás de um de R$ 150 só por não trazer o frete).
const custoDaOferta = (o) => o.preco + (Number.isFinite(o.frete) ? o.frete : 0);
const ordenarOfertas = (lista) => lista.slice().sort(lista.length && lista.every((o) => baseDe(o.nome)) ? ((a, b) => valorPorBase(a) - valorPorBase(b)) : ((a, b) => custoDaOferta(a) - custoDaOferta(b)));
const precoComBase = (o) => { const b = ehMultipack(o.nome) ? null : baseDe(o.nome); return dinheiro(o.preco) + (b ? ' (' + dinheiro(Math.round(o.preco / b.q)) + '/' + b.un + ')' : ''); };
/** "2 caixas de leite 1l" → { termo: 'leite 1l', qtd: 2 } (só quando há palavra de embalagem; "3 corações" continua sendo nome). */
function separarQtd(texto) {
  const NUM = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 };
  const m = String(texto || '').match(/^(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis)\s+(?:caixas?|pacotes?|unidades?|latas?|garrafas?|potes?|sacos?|kits?|vidros?|frascos?)\s+(?:de\s+)?(.+)$/);
  const qtd = m ? (Number(m[1]) || NUM[m[1]]) : 0;
  return m && qtd >= 1 && qtd <= 20 ? { termo: m[2].trim(), qtd } : { termo: String(texto || ''), qtd: 1 };
}
const quantidadeValida = (n) => Number.isInteger(n) && n >= 1 && n <= 99;
/** Regra do dono: oferta com frete grátis vem sempre antes; dentro de cada grupo, a mais barata (preço + frete conhecido). */
const porFreteGratis = (a, b) => (a.frete === 0 ? 0 : 1) - (b.frete === 0 ? 0 : 1) || (a.preco + (Number.isFinite(a.frete) ? a.frete : 0)) - (b.preco + (Number.isFinite(b.frete) ? b.frete : 0));

/** “Pesquisa ketchup Heinz nas três lojas …” / “pesquisar ao vivo …”: busca real nos três conectores. */
function interpretarBuscaAoVivo(texto) {
  const s = String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/[?!.]+$/, '').replace(/\s+/g, ' ');
  let m = s.match(/^(?:pesquisa|pesquisar|procura|procurar|compara|comparar|busca|buscar)\s+(.+?)\s+(?:nas|nos|entre\s+as?)\s+(?:3|tres)\s+lojas\b/i);
  if (m) return limpar(m[1], 120);
  m = s.match(/^(?:pesquisa|pesquisar|procura|procurar|compara|comparar|busca|buscar)\s+(?:ao\s+vivo|nas\s+lojas\s+ao\s+vivo)\s+(.+)$/i);
  if (m) return limpar(m[1], 120);
  m = s.match(/^(?:pesquisa|pesquisar|procura|procurar|compara|comparar|busca|buscar)\s+nas\s+(?:3|tres)\s+lojas\s+(.+)$/i);
  if (m) return limpar(m[1], 120);
  m = s.match(/^(?:pesquisa|pesquisar|procura|procurar|compara|comparar|busca|buscar)\s+(?:o\s+preco\s+de\s+|preco\s+de\s+)?(.+?)\s+(?:na\s+amazon|no\s+mercado\s+livre|na\s+shopee)(?:\s+e\s+(?:na\s+amazon|no\s+mercado\s+livre|na\s+shopee))?$/i);
  if (m) return limpar(m[1], 120);
  return null;
}

/** Quais lojas o dono CITOU no pedido: "nas três lojas" → as três; "na shopee" / "na amazon e no mercado
 *  livre" → só essas. null = não citou nenhuma e vale o padrão da pesquisa (Mercado Livre + Amazon).
 *  A Shopee segue fora da rotina automática (pedido dele, 15/12) e só entra quando ele pede. */
function lojasDoPedido(texto) {
  const s = String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/\b(?:3|tres)\s+lojas\b/.test(s)) return ['mercadoLivre', 'amazon', 'shopee'];
  const pedidas = [];
  if (/\bshopee\b/.test(s)) pedidas.push('shopee');
  if (/\bamazon\b/.test(s)) pedidas.push('amazon');
  if (/\bmercado\s+livre\b|\bml\b/.test(s)) pedidas.push('mercadoLivre');
  return pedidas.length ? [...new Set(pedidas)] : null;
}

/** "1 quilo", "meio quilo", "500 gramas", "2 litros" → 1kg, 500g, 500g, 2l (como as lojas escrevem). */
function unificarMedidas(texto) {
  return String(texto || '').toLowerCase()
    .replace(/\bmeio\s+(?:quilo|kilo|kg)\b/g, '500g').replace(/\bmeio\s+litro\b/g, '500ml')
    .replace(/\b(?:um|uma)\s+(?:quilo|kilo)s?\b/g, '1kg').replace(/\b(?:um|uma)\s+litro\b/g, '1l')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:quilos?|kilos?|kgs?)\b/g, '$1kg').replace(/(\d+(?:[.,]\d+)?)\s*(?:mililitros?|ml)\b/g, '$1ml')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:litros?|lts?|l)\b/g, '$1l').replace(/(\d+(?:[.,]\d+)?)\s*(?:gramas?|grs?|g)\b/g, '$1g');
}
/** "café pilão 500g, café melitta 500g e arroz 1kg" → itens separados (no máximo 20; o carrinho aceita 8 por vez). */
function itensDoPedido(texto) {
  return unificarMedidas(String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase())
    .replace(/\s+e\s+(?:me\s+)?(?:traz|manda|passa|envia|da)\s+(?:o\s+)?link\b.*$/, '').replace(/\s+e\s+o\s+link\b.*$/, '').replace(/\s+(?:no|ao|pro)\s+carrinho(?:\s+(?:da|na)\s+amazon)?/g, '')
    .replace(/\s+(?:na|da|no)\s+amazon\b/g, '').replace(/\s+de\s+(?=\d)/g, ' ').split(/\s*(?:;|,|\s+e\s+)\s*/)
    .map((x) => x.replace(/^(?:um|uma|o|a|os|as)\s+/, '').replace(/\s+/g, ' ').trim()).filter((x) => x.length >= 2 && x.length <= 80 && !/^(?:esse|essa|este|esta|isso|aquele|aquela|aqui)\b/.test(x)).slice(0, 20);
}
/** Pedido da Amazon por texto ou voz: { tipo: 'carrinho' | 'barato', itens } ou null. Nunca compra. */
function interpretarAmazon(texto) {
  let s = String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:(?:por favor|pf|pfv|ai|entao|agora|ei|oi|ola)[,]?\s+)+/, '').replace(/^(?:(?:voce\s+)?(?:pode|consegue)|(?:eu\s+)?quero\s+que\s+(?:voce\s+)?)\s+/, '');
  const pedido = (tipo, itens) => { const l = itensDoPedido(itens); return l.length ? { tipo, itens: l } : null; };
  let m;
  if ((m = s.match(/^(?:carrinho amazon|amazon carrinho)\s*:?\s+(.+)$/))) return pedido('carrinho', m[1]);
  if (/\bcarrinho\b/.test(s) && (m = s.match(/^(?:(?:pode|vai)\s+)?(?:poe|pon|poem|coloca|colocar|bota|botar|adiciona|adicionar|inclui|incluir|joga|por)\s+(?:no\s+carrinho(?:\s+da\s+amazon)?\s*:?\s*)?(.+?)(?:\s+(?:no|ao|pro)\s+carrinho(?:\s+da\s+amazon)?)?$/))) return pedido('carrinho', m[1]);
  if ((m = s.match(/^(?:(?:o|a)\s+)?mais barat[oa] (?:(?:na|da)\s+)?amazon\s*:?\s+(.+)$/))) return pedido('barato', m[1]);
  const VERBO = '(?:(?:me\\s+)?(?:busca|buscar|procura|procurar|pesquisa|pesquisar|acha|achar|ve|mostra|mostrar|traz|trazer|qual\\s+(?:e\\s+)?)\\s*)?(?:(?:o|a|os|as|um|uma)\\s+)?';
  const NUMM = { duas: 2, dois: 2, tres: 3, quatro: 4, cinco: 5 };
  // "café mais barato de 3 marcas diferentes" → o mais barato de cada uma das N marcas
  if ((m = s.match(new RegExp('^' + VERBO + '(.+?)(?:\\s+(?:na|da|no)\\s+amazon)?\\s+mais\\s+barat[oa]s?\\s+(?:de|entre|em)\\s+(\\d+|duas|dois|tres|quatro|cinco)\\s+marcas?(?:\\s+diferentes?)?(?:\\s+(?:na|da|no)\\s+amazon)?$')))) {
    const t = itensDoPedido(m[1])[0], n = Math.min(6, Number(m[2]) || NUMM[m[2]] || 3);
    return t ? { tipo: 'barato', itens: [t], marcas: n } : null;
  }
  // "sabão de máquina de lavar louça mais barato de 1 quilo, meio quilo, umas coisas assim" → um item por tamanho
  if ((m = s.match(new RegExp('^' + VERBO + '(.+?)(?:\\s+(?:na|da|no)\\s+amazon)?\\s+mais\\s+barat[oa]s?\\s+(?:de|em|nos\\s+tamanhos\\s+de|nas\\s+medidas\\s+de)\\s+(.+)$')))) {
    const lista = unificarMedidas(m[2].replace(/\s+(?:na|da|no)\s+amazon$/, '').replace(/\b(?:umas?\s+coisas?\s+assim|e\s+por\s+ai|e\s+assim\s+por\s+diante|etc)\b/g, '')).split(/\s*(?:,|;|\s+e\s+|\s+ou\s+)\s*/).map((x) => x.trim()).filter(Boolean);
    const medidas = lista.filter((x) => /^\d+(?:[.,]\d+)?(?:kg|g|l|ml)$/.test(x));
    const t = itensDoPedido(m[1])[0];
    if (t && medidas.length && medidas.length === lista.length) return { tipo: 'barato', itens: [...new Set(medidas)].slice(0, 6).map((x) => t + ' ' + x) };
  }
  if ((m = s.match(/^(?:(?:me\s+)?(?:busca|buscar|procura|procurar|pesquisa|pesquisar|acha|achar|ve|mostra|mostrar|traz|trazer|qual\s+(?:e\s+)?)\s*)?(?:(?:o|a|os|as|um|uma)\s+)?(.+?)(?:\s+(?:na|da|no)\s+amazon)?\s+(?:mais\s+barat[oa]s?|mais\s+em\s+conta|de\s+menor\s+preco)(?:\s+(?:na|da|no)\s+amazon)?$/))) return pedido('barato', m[1]);
  return null;
}

function anuncio(link) {
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
    const loja = Object.keys(LOJAS).find((k) => LOJAS[k].anuncio?.(url));
    return loja ? { loja, url: url.origin + url.pathname } : null;
  } catch { return null; }
}

const rotuloPedido = (s) => ({
  aguardando_autorizacao: 'Revisão pendente', checkout_assistido: 'Checkout assistido', pedido_anotado: 'Compra anotada',
  expirado: 'Revisão vencida', cancelado: 'Revisão cancelada',
})[s] || s;

function criarCompras({ base = null, estado, salvarEstado, mercado, extras, contas, google = null, sessaoLoja = () => null, agora = Date.now, navegador = undefined, enquete = null, atrasoEnquete = 6000, intervaloEnquete = 1500, avisar = null, appsCelular = null, siteDasLojas = false, procurarNosApps = null }) {
  // Fonte extra de preços: os APPS do celular (Shopee/ML) pelo ADB — usada quando o navegador é bloqueado.
  const appsCompras = appsCelular ? require('./compras-apps').criarAppsCompras({ apps: appsCelular, agora, aoLerEntregas: (leituras, t) => gravarLeituraApps(leituras, t) }) : null;
  const catalogo = base ? require('./compras-mercado-livre').criarCatalogoMercadoLivre({ base, agora }) : null;
  const comparacoes = new Map();
  // Pedido do dono (17/12/2026): tudo pelos apps do celular, sem site e sem carrinho das lojas.
  // O navegador das lojas fica parado (não apagado) e só volta com siteDasLojas: true.
  const nav = !siteDasLojas ? null : navegador !== undefined ? navegador : base ? (() => {
    const { criarNavegador, lancarPuppeteer } = require('./marketplaces/navegador');
    const limitador = require('./limitador').criarLimitador({ limites: { navegador: 1 }, tamanhoFila: 3, esperaMaximaMs: 30000 });
    return criarNavegador({ base, lancar: lancarPuppeteer(), limitador, agora });
  })() : null;
  const pesquisaLojas = require('./compras-pesquisa').criarPesquisaLojas({ navegador: nav, agora });
  function dados() {
    return estado.compras || { seq: 0, revisao: 0, itens: [] };
  }

  /**
   * f04/UX58: última leitura dos pedidos nos apps, em estado.compras.appsLeitura[loja] = { itens, validaEm, tentativaEm, motivo }
   * (mesmo formato de procedencia.leituraDeFonte). Falha só muda tentativaEm e motivo: itens e validaEm do último sucesso ficam.
   */
  function gravarLeituraApps(leituras, t) {
    if (!Array.isArray(leituras) || !leituras.length) return;
    const c = estado.compras || (estado.compras = { seq: 0, revisao: 0, itens: [] });
    const atual = c.appsLeitura || {};
    const proxima = { ...atual };
    for (const l of leituras) {
      if (!l || !l.loja) continue;
      const antes = atual[l.loja] || {};
      proxima[l.loja] = l.motivo
        ? { itens: antes.itens || [], validaEm: antes.validaEm || null, tentativaEm: t, motivo: String(l.motivo).slice(0, 120) }
        : { itens: (l.itens || []).slice(0, 10).map((i) => ({ nome: String(i.nome || '').slice(0, 120), situacao: String(i.situacao || '').slice(0, 80) })), validaEm: t, tentativaEm: t, motivo: null };
    }
    c.appsLeitura = proxima;
    salvarEstado();
  }

  function salvar(proximo, reposicao = []) {
    const anterior = estado.compras;
    const estoque = estado.extras?.estoque;
    const anteriores = reposicao.map(({ nome }) => [nome, estoque[nome]]);
    for (const { nome, qtd } of reposicao) {
      // f04/UX55: sem contagem não se inventa saldo; o item segue sem quantidade e sai da falta ('tem', como no "já comprei").
      const item = qtd == null ? { ...estoque[nome], estado: 'tem' } : { ...estoque[nome], qtd };
      if (qtd != null) delete item.estado;
      estoque[nome] = item;
    }
    estado.compras = proximo;
    try { salvarEstado(true); }
    catch (e) {
      for (const [nome, item] of anteriores) estoque[nome] = item;
      if (anterior) estado.compras = anterior;
      else delete estado.compras;
      throw e;
    }
  }

  function ofertas(q = '') {
    const termos = normalizar(q).split(' ').filter(Boolean);
    const vistos = new Set();
    const os = [];
    for (const p of mercado?.listaPainel() || []) {
      if (p.origem !== 'produto' || !termos.every((t) => normalizar([p.nome, p.marca].filter(Boolean).join(' ')).includes(t))) continue;
      for (const o of [p.resultado, ...(p.alternativas || [])]) {
        const destino = anuncio(o?.link);
        if (!destino || vistos.has(destino.url)) continue;
        const preco = centavos(o.total);
        if (!(preco > 0)) continue;
        vistos.add(destino.url);
        const nome = limpar(o.titulo || [p.nome, p.marca].filter(Boolean).join(' '));
        const leitura = Number(o.conferido) || null;
        const similar = !!o.similar;
        const unidade = limpar(o.unidade, 12);
        const unitario = centavos(o.valor);
        os.push({
          id: chave([destino.url, preco, unidade, similar, p.id, leitura]), produto: p.id, nome, referencia: p.nome,
          ...destino, preco, unidade, unitario, similar, leitura,
          // Mercado local é retirada: não existe frete — por isso o custo é completo com frete 0.
          frete: LOCAIS.has(destino.loja) ? 0 : null, taxas: null,
        });
      }
    }
    return os.sort((a, b) => Number(a.similar) - Number(b.similar) || a.preco - b.preco);
  }

  const ofertasDaOrigem = (origem) => [...ofertas(), ...pesquisaLojas.vigentes(origem)];
  const acharOferta = (id, origem = null) => ofertasDaOrigem(origem).find((o) => o.id === id);
  const recente = (o, em = agora()) => !!o?.leitura && em - o.leitura < DIA && o.leitura <= em;
  function itensParaEstoque(p, r) {
    const estoque = extras?.listaEstoque() || [];
    // Pedidos distintos da mesma loja não identificam automaticamente os itens recebidos.
    if (p.registros.filter(x=>x.loja===r.loja).length!==1) return [];
    return p.itens.flatMap((i) => {
      if (i.oferta.loja !== r.loja || i.oferta.similar || normalizar(i.nome) !== normalizar(i.oferta.referencia)) return [];
      const iguais = estoque.filter((e) => normalizar(e.nome) === normalizar(i.nome));
      if (iguais.length !== 1) return [];
      const e = iguais[0];
      // f04/UX55: em falta sem contagem (acabou, acabando ou pouco) recebe o pedido sem virar 0 nem somar saldo inventado.
      if (e.qtd == null && require('./contagem-casa').emFalta(e)) return [{ id: i.id, nome: e.nome, qtd: null, semContagem: true, limite: Math.min(i.qtd, 999) }];
      const quantidade = e.qtd ?? null;
      if (!Number.isInteger(quantidade) || quantidade < 0 || quantidade >= 999) return [];
      return [{ id: i.id, nome: e.nome, qtd: quantidade, limite: Math.min(i.qtd, 999 - quantidade) }];
    });
  }

  function prepararReposicao(atual, c) {
    if (c.repor === undefined) return [];
    if (!Array.isArray(c.repor) || c.repor.length > LIMITE_ITENS) return null;
    const p = (atual.pedidos || []).find((i) => i.id === c.pedido);
    const r = p?.registros.find((i) => i.id === c.registro);
    if (!r || r.situacao !== 'anotado') return null;
    const itens = itensParaEstoque(p, r);
    const unicos = new Map();
    for (const v of c.repor) {
      const i = itens.find((produto) => produto.id === v?.id);
      if (!i || unicos.has(i.nome) || v.atual !== i.qtd || !Number.isInteger(v.qtd) || v.qtd < 1 || v.qtd > i.limite) return null;
      unicos.set(i.nome, { nome: i.nome, qtd: i.semContagem ? null : i.qtd + v.qtd, delta: v.qtd });
    }
    return [...unicos.values()];
  }

  function itensACaminho() {
    const estoque = extras?.listaEstoque() || [];
    const porNome = new Map();
    for (const p of dados().pedidos || []) for (const r of p.registros || []) {
      if (r.situacao !== 'anotado') continue;
      if (p.registros.filter((x) => x.loja === r.loja).length !== 1) continue; // mesmo criterio de itensParaEstoque
      const e = entregasUnificadas.etapaDe(r, agora());
      // Só evidência cobre estoque: separando/enviado (leitura atual) e pago com prazo informado. Sem leitura ('desconhecida') ou pago sem prazo, não.
      const prazoValido = /^\d{4}-\d{2}-\d{2}$/.test(r.entregaPrevista || '');
      if (!(['separando', 'enviado'].includes(e.etapa) || (e.etapa === 'pago' && prazoValido))) continue;
      for (const i of p.itens || []) {
        if (i.oferta?.loja !== r.loja || i.oferta.similar || normalizar(i.nome) !== normalizar(i.oferta.referencia)) continue;
        const iguais = estoque.filter((x) => normalizar(x.nome) === normalizar(i.nome));
        if (iguais.length !== 1) continue;
        const atual = porNome.get(iguais[0].nome) || { nome: iguais[0].nome, qtd: 0, de: [] };
        atual.qtd += i.qtd;
        atual.de.push({ qtd: i.qtd, loja: r.loja, numero: r.numero, etapa: e.etapa, prazo: r.entregaPrevista || null });
        porNome.set(iguais[0].nome, atual);
      }
    }
    return [...porNome.values()];
  }

  function sincronizarRastreios() {
    if (!extras?.adicionarEncomenda) return 0;
    const codigos = new Set((dados().pedidos || []).flatMap((p) => (p.registros || []).map((r) => r.rastreio || r.leituraLoja?.rastreio || null)).filter(Boolean));
    let novos = 0;
    for (const cod of codigos) {
      const c = String(cod).toUpperCase();
      if (!/^[A-Z]{2}[0-9]{9}[A-Z]{2}$/.test(c)) continue;
      try { if (extras.adicionarEncomenda(c, '')) novos++; } catch { /* o rastreio continua no pedido */ }
    }
    return novos;
  }

  /** Pedido recebido: anota a economia quando o preço pago ficou abaixo do usual do anúncio. */
  function registrarEconomia(atual, c) {
    try {
      const p = (atual.pedidos || []).find((i) => i.id === c.pedido);
      const r = p && p.registros.find((i) => i.id === c.registro);
      const eventos = require('./compras-economia').avaliarCompra(p ? p.itens : [], r ? r.loja : null, atual.historicoPrecos || [], agora(), String(c.registro || ''));
      if (!eventos.length) return;
      const est = dados();
      const PH = require('./precos-historico');
      salvar({ ...est, economia: eventos.reduce((acc, ev) => PH.registrar(acc, ev), est.economia || []).slice(-500) });
    } catch { /* economia é bônus: nunca derruba o recebimento */ }
  }

  const economia = (desde = 0) => require('./compras-economia').resumo(dados().economia || [], desde, agora());

  function carrinhosUnidos() {
    const atual = dados();
    const plano = {};
    for (const i of atual.itens || []) {
      const o = i.oferta;
      if (!o?.loja) continue;
      const id = require('./compras-normalizacao').idExterno(o.url);
      const linha = { id: id?.loja === o.loja ? id.id : o.id || null, vendedor: o.vendedor || '', variante: o.variante || '', qtd: i.qtd, preco: o.preco, nome: i.nome };
      (plano[o.loja] = plano[o.loja] || []).push(linha);
    }
    return entregasUnificadas.unirCarrinhos({ plano, leituras: atual.leiturasCarrinho || {} });
  }

  const unificarEntregas = () => entregasUnificadas.unificar({ pedidos: dados().pedidos || [], encomendas: estado.extras?.encomendas || [], agora: agora() });

  // No modo apps só existem as três lojas de marketplace; Google Shopping não é fonte de preço.
  const capacidades = () => Object.entries(LOJAS).filter(([id]) => siteDasLojas || id !== 'google').map(([id, l]) => {
    const api = id === 'mercadoLivre' && catalogo?.habilitado();
    const pedidos = api && catalogo.pedidosHabilitados();
    const sessao = id==='google'?null:sessaoLoja(id);
    const temSessao=!!sessao?.ativa;
    const verificacao = (dados().sessoes || {})[id] || null;
    const est = !siteDasLojas && id !== 'google' ? (appsCelular ? 'Pelos apps do celular' : 'Pesquisa assistida') : verificacao?.estado === 'autenticado_verificado' ? 'Sessão verificada' : verificacao ? 'Sessão: ' + String(verificacao.estado).replaceAll('_', ' ') : temSessao ? 'Login guardado · ainda não testado' : api ? 'API configurada' : 'Pesquisa assistida';
    return { id, nome: l.nome, estado: est,
      capacidade: id === 'google' ? 'Pesquisa' : pedidos ? 'Catálogo, frete e acompanhamento da conta compradora' :
        api ? 'Catálogo e frete por API' : !siteDasLojas ? 'Busca e preço pelos apps; a compra é sua, no app da loja' : 'Compra no site da loja', matriz: matrizDaLoja(id, !!api, !!pedidos, temSessao && !!nav, !!nav, !!appsCelular), sessaoNavegador: siteDasLojas&&sessao?{ativa:temSessao,salvoEm:sessao.salvoEm||null,motivo:sessao.motivo||null}:null, verificacao: siteDasLojas ? verificacao : null };
  });
  function carrinho(origem = null, pedido = null) {
    const c = dados();
    const grupos = new Map();
    const fontes = financeiro.fontesFinanceiras(estado);
    let subtotal = 0, semPreco = 0, desatualizados = 0;
    const itens = c.itens.map((i) => {
      const { oferta } = i;
      // Cotação de anúncio incompatível com o produto do carrinho não vira custo (mesma regra de UX17).
      const cad = (extras?.listaEstoque?.() || []).find((e) => normalizar(e.nome) === normalizar(i.nome)) || { nome: i.nome };
      const motivo = oferta && typeof oferta.nome === 'string' && oferta.nome.trim() ? require('./apps-casa').motivoIncompativel(cad, oferta.nome) : null;
      const precoPacote = oferta && !motivo && Number.isFinite(oferta.preco) && oferta.preco > 0 ? oferta.preco : null;
      const qtdConhecida = Number.isInteger(i.qtd) && i.qtd > 0;
      const previsto = precoPacote !== null && qtdConhecida ? Math.round(precoPacote) * i.qtd : null;
      if (previsto === null) semPreco++;
      else {
        subtotal += previsto;
        const g = grupos.get(oferta.loja) || { frete: null, taxas: null, desconto: null, ...c.condicoes?.[oferta.loja],
          loja: oferta.loja, subtotal: 0, itens: 0 };
        g.subtotal += previsto;
        g.itens += i.qtd;
        grupos.set(oferta.loja, g);
        if (!recente(oferta)) desatualizados++;
      }
      const est = (extras?.listaEstoque?.() || []).find((e) => normalizar(e.nome) === normalizar(i.nome)) || {};
      const qtdPacote = i.qtdPacote ?? est.qtdPacote ?? null, unPacote = i.unPacote || est.unPacote || '';
      const conteudoPacote = Number(qtdPacote) > 0 ? Number(qtdPacote) : null;
      const unidade = i.un || (unPacote && unPacote !== 'un' ? unPacote : (conteudoPacote ? unPacote || 'un' : 'unidade'));
      return { ...i, previsto, precoPacote, quantidadePedida: i.qtd, quantidadeAConfirmar: !!i.quantidadeAConfirmar || !qtdConhecida,
        totalParcial: previsto, qtdPacote, unPacote, un: unidade, conteudoPacote,
        conteudoTotal: conteudoPacote !== null && qtdConhecida ? Math.round(conteudoPacote * i.qtd * 1000) / 1000 : null,
        ofertaIncompativel: motivo || null, atualizado: previsto !== null && recente(oferta) };
    });
    const lojas = [...grupos.values()].map((g) => ({ ...g, total: custoTotal(g) }));
    const total = !semPreco && lojas.length && lojas.every((g) => Number.isSafeInteger(g.total)) ?
      lojas.reduce((soma, g) => soma + g.total, 0) : null;
    const livre = contas?.livre();
    return {
      itens, revisao: c.revisao, siteDasLojas: !!siteDasLojas, subtotal, semPreco, desatualizados,
      catalogo: (extras?.listaEstoque?.() || []).map((e) => ({ nome: e.nome, marca: e.marca || '', qtdPacote: e.qtdPacote ?? null, unPacote: e.unPacote || '' })).slice(0, 80),
      pedidos: (pedido ? (c.pedidos || []).filter((p) => p.id === pedido) : (c.pedidos || []).slice(-30).reverse()).map((p) => {
        const dadosPedido = revisar(p, origem, agora());
        return { ...dadosPedido, registros: p.registros.map((r) => ({
          ...r, linkLoja: LOJAS[r.loja]?.pedidos || null,
          podeConsultarLoja: consultaPermitida(r),
          conciliacao: financeiro.conciliacao(r, fontes, c.pedidos || []),
          reposicao: r.situacao === 'anotado' ? itensParaEstoque(p, r) : [],
        })) };
      }),
      grupos: lojas, total, cenarios: semPreco ? [] : cenariosDePagamento(lojas), disponivel: Number.isFinite(livre?.livre) ? Math.round(livre.livre * 100) : null,
      leituraSaldo: livre?.leituras?.saldo?.validaEm || null,
      capacidade: capacidades().map(l=>({...l,sincronizacaoHomologada:!!(require('./marketplaces/lojas').LOJAS[l.id]?.homologado&&require('./marketplaces/lojas').LOJAS[l.id]?.adicaoHomologada),edicaoHomologada:edicaoDisponivel(l.id),cupomHomologado:!!(require('./marketplaces/lojas').LOJAS[l.id]?.homologado&&require('./marketplaces/lojas').LOJAS[l.id]?.cuponsHomologados&&require('./marketplaces/lojas').LOJAS[l.id]?.aplicarCupomHomologado&&require('./marketplaces/lojas').LOJAS[l.id]?.condicoesHomologadas&&require('./marketplaces/cupons').validarAplicacao(require('./marketplaces/lojas').LOJAS[l.id]?.aplicarCupom)),sincronizacaoPendente:['executando','indeterminado'].includes(c.sincronizacoesExternas?.[l.id]?.situacao)})),
    };
  }

  function buscar(q) {
    const termo = limpar(q);
    if (termo.length < 2) return null;
    const habilitado = catalogo?.habilitado();
    return {
      termo,
      ofertas: ofertas(termo).slice(0, 20).map((o) => ({ ...o, podeConferir: !!habilitado && catalogo.aceita(o) })),
      links: siteDasLojas ? Object.values(LOJAS).map((l) => ({ nome: l.nome, url: l.busca(termo) })) : [],
    };
  }

  function otimizarCarrinho(origem) { return inteligencia.otimizar(dados().itens,ofertasDaOrigem(origem),agora()); }

  async function buscarAoVivo(q, origem, lojas = null) {
    const local = buscar(q);
    if (!local) return null;
    const vivo = await pesquisaLojas.pesquisar(local.termo, origem, lojas || undefined);
    // Não misturar resultados recém-lidos com ofertas monitoradas nem declará-los equivalentes.
    const atual = dados();
    let historico = atual.historicoPrecos || [], historicoGravado = null;
    if (vivo.ofertas.length) {
      const novo = inteligencia.registrarPrecos(historico, vivo.ofertas, agora());
      try { salvar({ ...atual, historicoPrecos: novo }); historico = novo; historicoGravado = true; }
      catch { historicoGravado = false; }
    }
    const saldo = contas?.livre();
    const livre = Number.isFinite(saldo?.livre) ? Math.round(saldo.livre*100) : null;
    const leituraSaldo = saldo?.leituras?.saldo?.validaEm || null;
    // Loja bloqueada no navegador (Shopee) ou fora do padrão: completa pelo APP do celular, sem link.
    let ofertasApps = [];
    if (appsCompras) {
      const falhas = (vivo.lojas || []).filter((s) => ['bloqueio', 'indisponivel', 'prazo_excedido'].includes(s.situacao)).map((s) => s.loja);
      const pedidas = [...new Set([...(falhas || []), ...((lojas || []).filter((l) => l === 'shopee'))])].filter((l) => l !== 'amazon');
      if (pedidas.length) ofertasApps = await appsCompras.precos(local.termo, pedidas);
    }
    return { ...local, ofertasAoVivo: vivo.ofertas.map(o=>({...o,historico:inteligencia.historico(historico,o)})).sort(porFreteGratis),
      comparacao: inteligencia.avaliar(local.termo, vivo.ofertas, { livre, leituraSaldo }),
      historicoGravado, lojasConsultadas: vivo.lojas, motivo: vivo.motivo || null,
      ofertasApps, otimizacaoCarrinho: otimizarCarrinho(origem) };
  }

  const conferencias = new Set();
  async function verificarRevisao(pedido, origem) {
    const p = (dados().pedidos || []).find(i=>i.id===pedido);
    if (!revisaoViva.pendente(p,origem,agora()) || p.revisao!==dados().revisao || conferencias.has(pedido)) return {ok:false,texto:'Revisão indisponível ou alterada.'};
    conferencias.add(pedido);
    try {
      const resultado=await revisaoViva.conferir(p,origem,nav,agora);
      const atual=dados();
      if (atual.revisao!==p.revisao || !(atual.pedidos||[]).includes(p) || !revisaoViva.pendente(p,origem,agora())) return {ok:false,texto:'Revisão alterada durante a consulta.'};
      const {prova,...resposta}=resultado;
      const novo={...p,conferenciaViva:prova||null};
      salvar({...atual,pedidos:atual.pedidos.map(i=>i===p?novo:i)});
      return {...resposta,conferenciaViva:revisaoViva.resumo(prova)};
    } finally {conferencias.delete(pedido);}
  }

  // Inspeção explícita: nunca altera carrinho ou reutiliza resultado de outra sessão.
  const inspecoes = new Set();
  async function inspecionarCarrinho(loja, origem) {
    if (!['mercadoLivre','amazon','shopee'].includes(loja) || typeof origem!=='string' || !origem.startsWith('painel:')) return {ok:false,texto:'Consulta inválida.'};
    if (!nav?.lerCarrinho) return {ok:false,texto:'Navegador indisponível.'};
    if (inspecoes.has(origem)||inspecoes.size>=3) return {ok:false,texto:'Já há consulta em andamento.'};
    inspecoes.add(origem);
    try {
      const r=await nav.lerCarrinho(loja);
      if(r?.bloqueio) return {ok:true,loja,situacao:'bloqueio',motivo:['login','mfa','captcha'].includes(r.bloqueio.tipo)?r.bloqueio.tipo:'outro',texto:'Abra a loja para concluir a verificação da conta.',link:require('./marketplaces/lojas').LOJAS[loja].carrinho};
      const contagem=Number.isSafeInteger(r?.itens)&&r.itens>=0?r.itens:null;
      const anotarLeitura=(extra)=>{try{const a=dados();salvar({...a,leiturasCarrinho:{...(a.leiturasCarrinho||{}),[loja]:{...extra,em:agora()}}});}catch{/* a leitura vale mesmo sem a anotacao */}};
      if(r?.homologado===true&&r.inventarioConfirmado===true&&Array.isArray(r.linhas)){anotarLeitura({linhas:r.linhas});return {ok:true,loja,situacao:'inventario_conferido',contagem:r.linhas.length,inventarioConfirmado:true,linhas:r.linhas,em:agora(),link:require('./marketplaces/lojas').LOJAS[loja].carrinho,texto:'Inventário externo confirmado nesta consulta; nenhuma alteração realizada.'};}
      anotarLeitura({contagem});
      return {ok:true,loja,situacao:'leitura_parcial',contagem,inventarioConfirmado:false,em:agora(),link:require('./marketplaces/lojas').LOJAS[loja].carrinho,
        texto:'Leitura parcial dos elementos da página. Não confirma produtos, quantidades, total ou carrinho vazio. Nenhuma alteração externa foi feita.'};
    } catch {return {ok:false,texto:'Não consegui consultar o carrinho externo. Abra a loja diretamente.'};}
    finally {inspecoes.delete(origem);}
  }

  const sincronizando = new Set(), planosExternos = new Map();
  function revisaoParaSincronizar(id, origem, loja) {
    const p=(dados().pedidos||[]).find(x=>x.id===id);
    const t=p?.conferenciaViva?.transacao;
    if (!['amazon','mercadoLivre','shopee'].includes(loja) || typeof origem!=='string' || !origem.startsWith('painel:') ||
        !p || p.dono!==createHash('sha256').update(origem).digest('hex') || p.situacao!=='checkout_assistido' ||
        p.revisao!==dados().revisao || !Number.isFinite(p.conferenciaViva?.expira) || p.conferenciaViva.expira<=agora() || p.conferenciaViva.escopo!==revisaoViva.escopo(p) || !t || !require('./compras-transacao').podeExecutar(t,agora()).ok) return null;
    return p;
  }
  async function planejarSincronizacao(id,loja,origem) {
    const p=revisaoParaSincronizar(id,origem,loja);
    if(!p||!nav?.lerCarrinho) return {ok:false,texto:'Autorize uma revisão conferida nesta sessão antes de sincronizar.'};
    if(!require('./marketplaces/lojas').LOJAS[loja].homologado || !require('./marketplaces/lojas').LOJAS[loja].adicaoHomologada || typeof nav.adicionarVerificado!=='function')
      return {ok:false,texto:'Sincronização bloqueada: inventário e seletores da loja ainda não homologados.'};
    if(sincronizando.has(loja)||['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao))
      return {ok:false,texto:'Há uma operação externa pendente. Confira a loja antes de continuar.'};
    sincronizando.add(loja);
    try {
      const plano=sincronizacao.planejar(p,loja,await nav.lerCarrinho(loja));
      if(!plano.ok)return plano;
      if(revisaoParaSincronizar(id,origem,loja)!==p)return {ok:false,texto:'A revisão mudou.'};
      if(planosExternos.size>=20)planosExternos.delete(planosExternos.keys().next().value);
      planosExternos.set(origem+':'+loja,{id,escopo:plano.escopo,expira:agora()+60000});
      return {ok:true,escopo:plano.escopo,faltantes:plano.faltantes.map(i=>({id:i.id,qtd:i.qtd,preco:i.preco,vendedor:i.vendedor,variante:i.variante,nome:p.itens.find(x=>x.oferta.url===i.url)?.nome||i.id})),expira:agora()+60000,texto:'Plano de adição; não altera itens existentes.'};
    } catch {return {ok:false,texto:'Não consegui conferir o inventário externo.'};}
    finally {sincronizando.delete(loja);}
  }
  async function sincronizarCarrinho(id,loja,origem,escopo,origemValida=()=>false) {
    const p=revisaoParaSincronizar(id,origem,loja), chave=origem+':'+loja, plano=planosExternos.get(chave);
    if(!p||!plano||plano.id!==id||plano.escopo!==escopo||plano.expira<=agora()||!origemValida()||
       !require('./marketplaces/lojas').LOJAS[loja].homologado||!require('./marketplaces/lojas').LOJAS[loja].adicaoHomologada||sincronizando.has(loja)||
       ['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao))
       return {ok:false,texto:'Sincronização indisponível. Refaça a conferência ou verifique o resultado anterior na loja.'};
    planosExternos.delete(chave);sincronizando.add(loja);invalidarCestasLoja(loja);
    try {
      return await sincronizacao.executar({pedido:p,loja,escopo,nav,
        autorizado:()=>origemValida()&&revisaoParaSincronizar(id,origem,loja)===p,
        persistir:r=>{const atual=dados();salvar({...atual,sincronizacoesExternas:{...atual.sincronizacoesExternas,[loja]:{...r,pedido:id,em:agora()}}});}
      });
    }finally{sincronizando.delete(loja);}
  }

  const planosEdicao=new Map();
  const edicaoDisponivel=loja=>{
    const cfg=require('./marketplaces/lojas').LOJAS[loja];
    return !!(cfg?.homologado&&cfg.edicaoHomologada===true&&cfg.edicaoCarrinho&&nav?.editarCarrinhoVerificado);
  };
  async function planejarEdicaoExterna(loja,origem,alvo,qtd){
    if(!['amazon','mercadoLivre','shopee'].includes(loja)||!origem?.startsWith('painel:')||!edicaoDisponivel(loja)||sincronizando.has(loja)||
       ['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao))return {ok:false,texto:'Edição indisponível ou ainda não homologada.'};
    sincronizando.add(loja);
    try{
      const p=sincronizacao.planejarEdicao(loja,await nav.lerCarrinho(loja),alvo,qtd);
      if(!p.ok)return p;
      for(const [k,v] of planosEdicao)if(v.expira<=agora())planosEdicao.delete(k);
      if(planosEdicao.size>=20)planosEdicao.delete(planosEdicao.keys().next().value);
      const expira=agora()+60000;
      planosEdicao.set(origem+':'+loja,{plano:p,expira});
      return {ok:true,escopo:p.escopo,linha:p.linha,qtd:p.qtd,expira,texto:p.qtd===0?'Remover exclusivamente este produto.':'Alterar exclusivamente a quantidade deste produto.'};
    }catch{return {ok:false,texto:'Não consegui preparar a edição.'};}
    finally{sincronizando.delete(loja);}
  }
  async function executarEdicaoExterna(loja,origem,escopo,origemValida=()=>false){
    const chave=origem+':'+loja,p=planosEdicao.get(chave);
    if(!origem?.startsWith('painel:')||!p||p.expira<=agora()||p.plano.escopo!==escopo||!origemValida()||!edicaoDisponivel(loja)||sincronizando.has(loja)||
       ['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao))return {ok:false,texto:'Plano vencido ou operação pendente. Consulte novamente.'};
    planosEdicao.delete(chave);sincronizando.add(loja);invalidarCestasLoja(loja);
    try{
      return await sincronizacao.executarEdicao({loja,plano:p.plano,nav,autorizado:()=>origemValida()&&p.expira>agora(),
        persistir:r=>{const atual=dados();salvar({...atual,sincronizacoesExternas:{...atual.sincronizacoesExternas,[loja]:{...r,em:agora()}}});}});
    }finally{sincronizando.delete(loja);}
  }
  async function reconciliarCarrinhoExterno(loja,origem,origemValida=()=>false) {
    if(!['amazon','mercadoLivre','shopee'].includes(loja)||!origem?.startsWith('painel:')||!origemValida()||sincronizando.has(loja))return {ok:false,texto:'Consulta indisponível.'};
    const anterior=dados().sincronizacoesExternas?.[loja];
    if(!['executando','indeterminado'].includes(anterior?.situacao)||!Array.isArray(anterior.alvo))return {ok:false,texto:'Não há inventário esperado para reconciliar. Confira a loja manualmente.'};
    sincronizando.add(loja);
    try {
      const leitura=await nav.lerCarrinho(loja);
      let situacao=sincronizacao.classificarRecuperacao(loja,leitura,anterior);
      if(anterior.operacao==='cupom'){
        const r=await nav.lerCondicoesCarrinho(loja,{incluirInventario:true});
        const I=require('./marketplaces/inventario'),C=require('./marketplaces/cupons');
        if(r?.homologado!==true||I.assinaturaLinhas(r.linhas)!==I.assinaturaLinhas(leitura.linhas))return {ok:false,texto:'Condições ainda não confirmadas.'};
        if(situacao==='conferido'){
          if(C.conferirAplicacao(anterior.codigo,anterior.resumoAntes,r.resumo))situacao='conferido';
          else if(anterior.resumoAntes&&JSON.stringify(anterior.resumoAntes)===JSON.stringify(r.resumo))situacao='sem_alteracao';
          else situacao='divergente';
        }
      }
      if(!origemValida()||dados().sincronizacoesExternas?.[loja]!==anterior)return {ok:false,texto:'Consulta mudou.'};
      if(!['conferido','sem_alteracao','parcial_conferido'].includes(situacao))return {ok:false,texto:'Inventário ou condições divergentes. Não repita a operação; confira a loja.'};
      const atual=dados();salvar({...atual,sincronizacoesExternas:{...atual.sincronizacoesExternas,[loja]:{...anterior,situacao,reconciliadoEm:agora(),inventarioReconciliado:leitura.linhas}}});
      return {ok:true,situacao,texto:situacao==='parcial_conferido'?'Adição parcial conferida. Prepare uma nova revisão para os itens restantes; nenhum clique foi repetido.':situacao==='sem_alteracao'?'Estado inicial confirmado. É possível preparar um novo plano.':'Operação conferida sem repetir cliques.'};
    }catch{return {ok:false,texto:'Não foi possível reconciliar o carrinho.'};}
    finally{sincronizando.delete(loja);}
  }
  async function consultarCondicoesExternas(loja,origem){
    if(!origem?.startsWith('painel:')||!['amazon','mercadoLivre','shopee'].includes(loja)||!nav?.lerCondicoesCarrinho||inspecoes.has(origem)||inspecoes.size>=3)return {ok:false,texto:'Consulta indisponível.'};
    inspecoes.add(origem);
    try{
      const r=await nav.lerCondicoesCarrinho(loja);
      return {ok:true,loja,situacao:r?.situacao||(r?.bloqueio?'bloqueio':'nao_confirmado'),homologado:r?.homologado===true,
        resumo:r?.resumo||null,em:r?.em||agora(),texto:r?.homologado?'Condições conciliadas nesta consulta.':'Condições ainda não confirmadas; confira no site.'};
    }catch{return {ok:false,texto:'Não consegui ler as condições comerciais.'};}
    finally{inspecoes.delete(origem);}
  }

  async function consultarCuponsExternos(loja,origem){
    if(!origem?.startsWith('painel:')||!['amazon','mercadoLivre','shopee'].includes(loja)||!nav?.consultarCupons||inspecoes.has(origem)||inspecoes.size>=3)return {ok:false,texto:'Consulta indisponível.'};
    inspecoes.add(origem);
    try{
      const r=await nav.consultarCupons(loja);
      return {ok:true,loja,situacao:r?.situacao||(r?.bloqueio?'bloqueio':'nao_confirmado'),cupons:r?.homologado===true?r.cupons:null,
        texto:r?.homologado===true?'Cupons exibidos; elegibilidade e desconto dependem da loja.':'A consulta de cupons ainda não foi confirmada.'};
    }catch{return {ok:false,texto:'Não consegui consultar cupons.'};}
    finally{inspecoes.delete(origem);}
  }

  const planosCupom=new Map(),resultadosCupom=new Map();
  async function planejarCupom(loja,origem,codigo){
    const C=require('./marketplaces/cupons'),I=require('./marketplaces/inventario');
    const cfg=require('./marketplaces/lojas').LOJAS[loja];
    if(!['amazon','mercadoLivre','shopee'].includes(loja)||!origem?.startsWith('painel:')||!C.codigoValido(codigo)||!cfg?.homologado||cfg.aplicarCupomHomologado!==true||cfg.cuponsHomologados!==true||cfg.condicoesHomologadas!==true||!C.validarAplicacao(cfg.aplicarCupom)||!nav?.aplicarCupomVerificado||sincronizando.has(loja)||['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao))return {ok:false,texto:'Aplicação de cupom indisponível ou ainda não homologada.'};
    sincronizando.add(loja);
    try{
      const r=await nav.lerCondicoesCarrinho(loja,{incluirInventario:true}),assinatura=I.assinaturaLinhas(r?.linhas);
      if(r?.homologado!==true||assinatura===null||!r.linhas.length||!r.resumo?.conciliado)return {ok:false,texto:'Condições do carrinho não confirmadas.'};
      const escopo=createHash('sha256').update(JSON.stringify([loja,assinatura,r.resumo,codigo])).digest('hex');
      for(const [k,v] of planosCupom)if(v.expira<=agora())planosCupom.delete(k);
      if(planosCupom.size>=20)planosCupom.delete(planosCupom.keys().next().value);
      planosCupom.set(origem+':'+loja,{codigo,linhas:r.linhas,antes:r.resumo,escopo,expira:agora()+120000});
      return {ok:true,escopo,codigo,totalAntes:r.resumo.total,cupomAnterior:r.resumo.cupom,expira:agora()+120000,texto:'Aplique somente este cupom; a loja pode substituir o desconto atual.'};
    }catch{return {ok:false,texto:'Não consegui preparar a aplicação.'};}finally{sincronizando.delete(loja);}
  }
  async function executarCupom(loja,origem,escopo,origemValida=()=>false){
    const k=origem+':'+loja,p=planosCupom.get(k),cfg=require('./marketplaces/lojas').LOJAS[loja];
    if(!p||p.escopo!==escopo||p.expira<=agora()||!origemValida()||!cfg?.homologado||cfg.aplicarCupomHomologado!==true||cfg.cuponsHomologados!==true||cfg.condicoesHomologadas!==true||sincronizando.has(loja)||['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao))return {ok:false,texto:'Plano vencido ou operação pendente.'};
    planosCupom.delete(k);sincronizando.add(loja);invalidarCestasLoja(loja);
    const alvo=p.linhas.map(i=>[JSON.stringify([i.id,i.vendedor,i.variante]),i]).sort(([a],[b])=>a.localeCompare(b));
    const persistir=(situacao,extra={})=>{const a=dados();salvar({...a,sincronizacoesExternas:{...a.sincronizacoesExternas,[loja]:{operacao:'cupom',escopo,antes:alvo,alvo,codigo:p.codigo,resumoAntes:p.antes,situacao,em:agora(),...extra}}});};
    try{
      persistir('executando');
      const r=await nav.aplicarCupomVerificado(loja,{...p,autorizado:()=>origemValida()&&p.expira>agora()});
      if(r?.ok!==true){persistir(r?.situacao==='nao_executado'?'nao_executado':'indeterminado');return {ok:false,texto:'Cupom não confirmado. Confira na loja antes de repetir.'};}
      persistir('conferido',{total:r.total});
      const chaveCesta=createHash('sha256').update(JSON.stringify([loja,alvo,p.antes.frete,p.antes.taxas])).digest('hex');
      const anteriores=(resultadosCupom.get(k)||[]).filter(i=>agora()-i.em<=900000&&i.escopo===chaveCesta);
      if(!resultadosCupom.has(k)&&resultadosCupom.size>=20)resultadosCupom.delete(resultadosCupom.keys().next().value);
      const resultados=[...anteriores.filter(i=>i.codigo!==r.codigo),{codigo:r.codigo,total:r.total,confirmado:true,escopo:chaveCesta,em:agora()}].slice(-20);
      resultadosCupom.set(k,resultados);
      return {ok:true,...r,comparacao:require('./marketplaces/cupons').compararCupons(resultados,{escopo:chaveCesta,agora:agora()}),texto:'Cupom conferido. Nenhum pagamento realizado.'};
    }catch{try{persistir('indeterminado');}catch{}return {ok:false,texto:'Resultado indeterminado. Confira na loja.'};}finally{sincronizando.delete(loja);}
  }

  // Cotações de cestas reais, sem modificar carrinhos de nenhuma loja.
  const cestasP3=new Map();
  function invalidarCestasLoja(loja){for(const sessao of cestasP3.values())sessao.cotacoes.delete(loja);}
  async function compararCestaExterna(loja,origem,cep){
    const cesta=require('./compras-cestas'),codigo=require('./marketplaces/condicoes').cepValido(cep);
    const atual=dados(),escopo=cesta.escopoCesta(atual.itens,codigo);
    if(!origem?.startsWith('painel:')||!['amazon','mercadoLivre','shopee'].includes(loja)||!escopo||!nav?.lerCondicoesCarrinho||sincronizando.has(loja)||['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao)||inspecoes.has(origem)||inspecoes.size>=3)
      return {ok:false,texto:'Informe o CEP e selecione ofertas no carrinho antes de comparar.'};
    inspecoes.add(origem);sincronizando.add(loja);
    try{
      const r=await nav.lerCondicoesCarrinho(loja,{cep:codigo,paraComparacao:true});
      const novo=dados();
      if(['executando','indeterminado'].includes(novo.sincronizacoesExternas?.[loja]?.situacao)||novo.revisao!==atual.revisao||cesta.escopoCesta(novo.itens,codigo)!==escopo)return {ok:false,texto:'O carrinho mudou durante a consulta.'};
      const itensCotados=r?.homologado===true&&r.destinoConfirmado===true?cesta.subconjunto(atual.itens,r.linhas,loja,ofertasDaOrigem(origem).filter(o=>recente(o))):null;
      const equivalente=!!itensCotados&&itensCotados.length===atual.itens.length;
      for(const [k,v] of cestasP3)if(v.expira<=agora())cestasP3.delete(k);
      let sessao=cestasP3.get(origem);
      if(!sessao||sessao.escopo!==escopo||sessao.revisao!==atual.revisao)sessao={escopo,revisao:atual.revisao,cotacoes:new Map(),expira:agora()+15*60000};
      if(!cestasP3.has(origem)&&cestasP3.size>=20)cestasP3.delete(cestasP3.keys().next().value);
      // Só a última cesta observada por loja é válida; não mistura fotografias incompatíveis.
      sessao.cotacoes.set(loja,{id:loja,loja,escopo,em:r?.em||agora(),homologado:!!itensCotados,itens:itensCotados,resumo:r?.resumo});
      cestasP3.set(origem,sessao);
      const cotacoes=[...sessao.cotacoes.values()];
      const resultado=inteligencia.compararCestas(cotacoes.map(c=>({...c,homologado:c.homologado&&c.itens.length===atual.itens.length})),{escopo,agora:agora()});
      const distribuicao=cesta.otimizarCestas(atual.itens,cotacoes,{escopo,agora:agora()});
      return {ok:true,loja,equivalente,...resultado,distribuicao,texto:equivalente?'Cesta e destino conferidos.':itensCotados?'Subconjunto cotado; será combinado com as outras lojas.':'A loja não confirmou produtos equivalentes para este destino.'};
    }catch{return {ok:false,texto:'Não consegui comparar a cesta.'};}
    finally{inspecoes.delete(origem);sincronizando.delete(loja);}
  }

  // Checkout assistido: nenhuma ação de pagamento; revalidação imediatamente antes de entregar o link.
  async function prepararCheckoutConferido(id,loja,origem,origemValida=()=>false,cep=null) {
    const p=revisaoParaSincronizar(id,origem,loja);
    const cfg=require('./marketplaces/lojas').LOJAS[loja];
    if(!p||!cfg?.homologado||!nav?.lerCarrinho||!origemValida()||sincronizando.has(loja)||
       ['executando','indeterminado'].includes(dados().sincronizacoesExternas?.[loja]?.situacao))
      return {ok:false,texto:'Checkout indisponível. Confira e autorize novamente a revisão.'};
    sincronizando.add(loja);
    try{
      const leitura=await nav.lerCarrinho(loja);
      const plano=sincronizacao.planejar(p,loja,leitura);
      if(!plano.ok||plano.faltantes.length)return {ok:false,texto:'O carrinho externo não corresponde à revisão.'};
      let condicoes=null,pagamentos=null,destinoConfirmado=false;
      if(nav.lerCondicoesCarrinho){
        const r=await nav.lerCondicoesCarrinho(loja,{cep,incluirInventario:true});
        const I=require('./marketplaces/inventario');
        if(r?.homologado===true&&I.assinaturaLinhas(r.linhas)===I.assinaturaLinhas(leitura.linhas)){
          condicoes=r.resumo;pagamentos=r.pagamentos||null;destinoConfirmado=r.destinoConfirmado===true;
        }
      }
      if(!origemValida()||revisaoParaSincronizar(id,origem,loja)!==p)return {ok:false,texto:'A autorização mudou.'};
      return {ok:true,situacao:'checkout_assistido',loja,link:cfg.carrinho,condicoes,pagamentos,destinoConfirmado,
        texto:'Carrinho conferido. Confira endereço completo, frete, descontos, parcelas e pagamento no site. Nenhuma compra foi efetuada.'};
    }catch{return {ok:false,texto:'Não foi possível conferir o carrinho externo.'};}
    finally{sincronizando.delete(loja);}
  }
  function registrarHistoricoMonitorado() {
    const atual=dados(), anteriores=atual.historicoPrecos||[];
    const novas=ofertas().filter(o=>recente(o)&&!o.similar).map(o=>({...o,idExterno:require('./compras-normalizacao').idExterno(o.url)}));
    const historico=inteligencia.registrarPrecos(anteriores,novas,agora());
    if(JSON.stringify(historico)!==JSON.stringify(anteriores))salvar({...atual,historicoPrecos:historico});
  }
  async function conferirOfertaAoVivo(id,origem){
    if(!origem?.startsWith('painel:'))return {ok:false,texto:'Consulta indisponível.'};
    return pesquisaLojas.conferirOferta(origem,id);
  }
  async function conferirOferta(id) {
    const oferta = acharOferta(id);
    if (!oferta || !catalogo?.aceita(oferta)) throw new Error('Anúncio indisponível.');
    return catalogo.conferir(oferta);
  }

  async function cotarFrete(id, cep, origem = null) {
    const oferta = acharOferta(id, origem);
    if (!oferta || !/^\d{5}-?\d{3}$/.test(String(cep||'').trim())) throw new Error('Anúncio ou CEP inválido.');
    if (catalogo?.aceita(oferta)) {
      try { const r=await catalogo.frete(oferta,cep); if(r.opcoes?.length)return r; }
      catch { /* alternativa somente leitura abaixo */ }
    }
    if(!nav?.cotarFrete)throw new Error('Cotação indisponível.');
    const r=await nav.cotarFrete(oferta.loja,oferta.url,String(cep).trim());
    if(r?.bloqueio)return {opcoes:[],fonte:'navegador',situacao:'bloqueio',bloqueio:r.bloqueio.tipo,leitura:agora()};
    const opcoes=Number.isSafeInteger(r?.frete)&&r.frete>=0?[{nome:r.situacao==='cotado_no_anuncio'?'Entrega cotada no anúncio':'Entrega declarada no anúncio',custo:r.frete,data:null,prazo:r.prazo}]:[];
    return {opcoes,fonte:'navegador',situacao:r?.situacao||'nao_confirmado',leitura:r?.em||agora(),
      aviso:'Cotação de uma unidade; confirme vendedor, variante e valor no checkout.'};
  }

  function pedidoRegistrado(pedidoId, registroId) {
    const pedido = (dados().pedidos || []).find((p) => p.id === pedidoId);
    return pedido?.registros.find((r) => r.id === registroId);
  }

  function alterarRegistro(pedidoId, registroId, atualizar) {
    const atual = dados();
    const p = (atual.pedidos || []).find((i) => i.id === pedidoId);
    const r = p?.registros.find((i) => i.id === registroId);
    if (!r) return false;
    const novo = atualizar(r);
    if (!novo) return false;
    if (novo === r) return true;
    const pedido = { ...p, registros: p.registros.map((i) => i === r ? novo : i) };
    salvar({ ...atual, pedidos: atual.pedidos.map((i) => i === p ? pedido : i) });
    return true;
  }

  function consultaPermitida(registro) {
    if(!registro)return false;
    if(registro.loja==='mercadoLivre'&&catalogo?.pedidosHabilitados()&&catalogo.aceitaPedido(registro.numero))return true;
    const cfg=require('./marketplaces/lojas').LOJAS[registro.loja];
    const pedidos=require('./marketplaces/pedidos');
    return !!(nav?.consultarPedido&&cfg?.pedidosHomologados===true&&pedidos.validarContrato(cfg.contratoPedidos)&&pedidos.numeroValido(registro.numero));
  }
  const consultasPedidos=new Set();

  async function consultarPedidoNaLoja(pedidoId, registroId, emRotina = false) {
    const registro = pedidoRegistrado(pedidoId, registroId);
    if (!consultaPermitida(registro) || (emRotina && !registro.acompanharLoja)) {
      throw Object.assign(new Error('Pedido indisponível'), { codigo: 'ausente' });
    }
    const chaveConsulta=pedidoId+':'+registroId;
    if(consultasPedidos.has(chaveConsulta)||consultasPedidos.size>=3)throw Object.assign(new Error('Consulta em andamento'),{codigo:'ocupado'});
    consultasPedidos.add(chaveConsulta);
    try {
      let retorno;
      if(registro.loja==='mercadoLivre'&&catalogo?.pedidosHabilitados()&&catalogo.aceitaPedido(registro.numero))retorno=await catalogo.consultarPedido(registro.numero);
      else{
        const r=await nav.consultarPedido(registro.loja,registro.numero);
        if(r?.homologado!==true||!r.pedido||r.bloqueio)throw Object.assign(new Error('Pedido não confirmado'),{codigo:'ausente'});
        retorno=r.pedido;
      }
      const salvo = alterarRegistro(pedidoId, registroId, (r) => {
        if (r.numero !== registro.numero || r.loja !== registro.loja || (emRotina&&!r.acompanharLoja)) return null;
        const reembolsado = retorno.pagamentos.length > 0 && retorno.pagamentos.every((pagamento) => pagamento === 'refunded');
        const terminado = retorno.situacao === 'cancelled' || reembolsado ||
          (retorno.envio === 'delivered' && r.situacao !== 'devolucao_pendente');
        const evento={situacao:retorno.situacao||null,envio:retorno.envio||null,devolucao:retorno.devolucao||null,pagamentos:retorno.pagamentos||[],em:retorno.em};
        const historico=Array.isArray(r.historicoLojaP3)?r.historicoLojaP3:[];
        const assinatura=e=>JSON.stringify([e.situacao,e.envio,e.devolucao,e.pagamentos]);
        const anterior=historico.at(-1);
        return { ...r, leituraLoja: retorno, historicoLojaP3:anterior&&assinatura(anterior)===assinatura(evento)?historico:[...historico,evento].slice(-30),
          avisarEntregaP3: !!r.acompanharLoja || !!r.avisarEntregaP3, acompanharLoja: !!r.acompanharLoja && !terminado, falhouLoja: false,
          tentativaLoja: retorno.em };
      });
      if (!salvo) throw Object.assign(new Error('Pedido alterado durante a consulta'), { codigo: 'ausente' });
      return retorno;
    } catch (e) {
      if (registro.acompanharLoja) alterarRegistro(pedidoId, registroId, (r) =>
        r.acompanharLoja ? { ...r, falhouLoja: true, tentativaLoja: agora() } : r);
      throw e;
    } finally {consultasPedidos.delete(chaveConsulta);}
  }

  async function acompanharPedidosNaLoja() {
    sincronizarRastreios();
    const venceram = (dados().pedidos || []).flatMap((p) => p.registros.map((r) => ({ p, r })))
      .filter(({ r }) => r.acompanharLoja && consultaPermitida(r) && agora() - (r.tentativaLoja || 0) >= INTERVALO_LOJA)
      .sort((a, b) => (a.r.tentativaLoja || 0) - (b.r.tentativaLoja || 0)).slice(0, 3);
    const resultados = await Promise.allSettled(venceram.map(({ p, r }) => consultarPedidoNaLoja(p.id, r.id, true)));
    if (resultados.some((r) => r.status === 'rejected')) throw new Error('Uma ou mais consultas da loja ficaram indisponíveis.');
  }

  const jaRegistrado = (loja, numero) => registroExiste(dados(),loja,numero);
  const sugestoes = google ? require('./compras-gmail').criarSugestoesPedidos({ google, jaRegistrado, agora }) : null;
  async function sugerirPedidos() { return sugestoes ? sugestoes.listar() : []; }
  const estadoSugestoes = () => sugestoes ? sugestoes.resumo() : null;

  // Vista unificada para Casa e Financeiro. Entrega informada pela loja não é
  // confirmação física de recebimento; não muda estoque nem lança despesas.
  function resumoPosCompra(){
    const c=dados(), entregas=[], pendencias=[];
    for(const p of c.pedidos||[])for(const r of p.registros||[]){
      if(!['anotado','devolucao_pendente'].includes(r.situacao))continue;
      const leitura=r.leituraLoja;
      const entregaInformada=leitura?.envio==='delivered';
      const atual=Number.isFinite(leitura?.em)&&leitura.em<=agora()&&agora()-leitura.em<=DIA;
      const un=entregasUnificadas.etapaDe(r,agora());
      const item={pedido:p.id,registro:r.id,loja:r.loja,situacao:r.situacao,etapa:un.etapa,pagamento:un.pagamento,
        atrasoDias:['entregue','cancelado','reembolsado'].includes(un.etapa)?0:entregasUnificadas.diasDeAtraso(r.entregaPrevista,agora()),
        envio:atual?leitura.envio:null,situacaoLoja:atual?leitura.situacao:null,devolucaoLoja:atual?leitura.devolucao||null:null,
        reembolsoInformado:atual&&Array.isArray(leitura.pagamentos)&&leitura.pagamentos.length>0&&leitura.pagamentos.every(x=>x==='refunded'),
        rastreio:r.rastreio||(atual?leitura.rastreio:null)||null,
        prazo:r.entregaPrevista||null,leitura:leitura?.em||null,confirmarRecebimento:r.situacao==='anotado'&&atual&&entregaInformada,
        reposicaoPossivel:r.situacao==='anotado'&&itensParaEstoque(p,r).length>0,
        conciliacao:financeiro.conciliacao(r,financeiro.fontesFinanceiras(estado),c.pedidos||[])};
      entregas.push(item);
      if(item.confirmarRecebimento||item.reembolsoInformado||r.situacao==='devolucao_pendente'||r.falhouLoja)pendencias.push({pedido:p.id,registro:r.id,loja:r.loja,
        motivo:item.reembolsoInformado?'conferir_credito':item.confirmarRecebimento?'confirmar_recebimento':r.situacao==='devolucao_pendente'?'acompanhar_devolucao':'consulta_indisponivel'});
    }
    const unificada=entregasUnificadas.unificar({pedidos:c.pedidos||[],encomendas:estado.extras?.encomendas||[],agora:agora()});
    const caminho=new Map(itensACaminho().map(i=>[i.nome,i]));
    return {entregas:entregas.slice(0,100),pendencias:pendencias.slice(0,100),cashback:require('./compras-cashback').resumo(c.pedidos,agora()),
      reposicao:(extras?.listaEstoque()||[]).filter(require('./contagem-casa').emFalta).map(i=>({nome:i.nome,estado:i.estado,aCaminho:caminho.get(i.nome)?.qtd||0})).slice(0,50),
      atrasados:unificada.atrasados,correios:unificada.correios,duplicados:unificada.duplicados,
      esperandoConfirmacao:unificada.esperandoConfirmacao,apps:unificada.apps};
  }
  // Avisos privados e opt-in pelo acompanhamento do pedido. Uma reserva durável
  // evita repetir uma mensagem cujo envio possa ter ocorrido antes de uma queda.
  let avisandoCompras=false;
  async function avisarEntregas(enviar){
    if(avisandoCompras||typeof enviar!=='function')return;
    avisandoCompras=true;
    try{
      const ativos=new Map((dados().pedidos||[]).flatMap(p=>(p.registros||[]).map(r=>[r.id,{p,r}]))
        .filter(([,x])=>(x.r.acompanharLoja||x.r.avisarEntregaP3)&&['anotado','devolucao_pendente'].includes(x.r.situacao)));
      const unificados=entregasUnificadas.unificar({pedidos:dados().pedidos||[],encomendas:estado.extras?.encomendas||[],agora:agora()});
      const candidatos=entregasUnificadas.eventos(unificados.entregas.filter(e=>ativos.has(e.id)),{
        avisado:(e,tipo)=>!!ativos.get(e.id)?.r.avisosP3?.[tipo],
      }).map(e=>({...e,registro:e.id,evento:e.tipo,em:e.tipo==='atraso'?null:ativos.get(e.id)?.r.leituraLoja?.em||null})).slice(0,3);
      for(const c of candidatos){
        const reservado=alterarRegistro(c.pedido,c.registro,r=>{
          if(r.avisosP3?.[c.evento]||!['anotado','devolucao_pendente'].includes(r.situacao)||(c.em&&r.leituraLoja?.em!==c.em)||!(r.acompanharLoja||r.avisarEntregaP3))return null;
          return {...r,avisosP3:{...r.avisosP3,[c.evento]:{situacao:'reservado',em:agora()}}};
        });
        if(!reservado)continue;
        let via='indeterminado';
        try{
          const frase=c.evento==='entregue'?'A loja informa entrega. Confirme o recebimento físico antes de atualizar o estoque.':c.evento==='enviado'?'A loja informa que o pedido foi enviado.':c.evento==='reembolso'?'A loja informa reembolso. Confira o crédito no extrato antes de registrá-lo.':c.evento==='devolvido'?'A loja informa devolução. Confira o pedido.':c.evento==='atraso'?'A entrega está atrasada'+(c.prazo?' (o prazo era '+String(c.prazo).split('-').reverse().join('/')+')':'')+'. Confira o pedido na loja.':c.evento==='pagamento_recusado'?'A loja informou problema no pagamento. Confira o pedido na loja.':'A loja informa cancelamento. Confira o pedido.';
          const r=await enviar('📦 '+LOJAS[c.loja].nome+' — '+frase+'\nConsulte Casa › Carrinho no painel.');
          via=['avisos','em espera','mudo'].includes(r)?r:r===false?'falhou':'indeterminado';
        }catch{}
        alterarRegistro(c.pedido,c.registro,r=>({...r,avisosP3:{...r.avisosP3,[c.evento]:{situacao:via,em:agora()}}}));
      }
    }finally{avisandoCompras=false;}
  }
  function reconciliar() {
    const atual = dados();
    if (!atual.pedidos?.some((p) => p.registros.some((r) => r.comprovantes))) return;
    const pedidos = financeiro.reconciliarPorReferencia(atual.pedidos, financeiro.fontesFinanceiras(estado));
    if (pedidos) salvar({ ...atual, pedidos });
  }

  function acao(c, origem = null) {
    const erro = (texto) => ({ ok: false, texto });
    if (!c || typeof c.acao !== 'string') return erro('Ação de compras indisponível.');
    const atual = dados();
    if(c.acao==='pedidoCashback'){
      if(!origem?.startsWith('painel:'))return erro('Registre cashback no painel autenticado.');
      const r=pedidoRegistrado(c.pedido,c.registro);
      if(!r)return erro('Pedido indisponível.');
      const novo=require('./compras-cashback').atualizar(r,c,agora());
      if(!novo)return erro('Valor, data ou transição de cashback inválidos.');
      if(!alterarRegistro(c.pedido,c.registro,atual=>atual===r?novo:null))return erro('O pedido mudou.');
      return {ok:true,texto:'Cashback registrado para acompanhamento; nenhum lançamento bancário criado.'};
    }
    if (c.acao === 'acompanharPedidoLoja') {
      if (!origem?.startsWith('painel:') || typeof c.ligado !== 'boolean') return erro('Configure o acompanhamento no painel.');
      const r = pedidoRegistrado(c.pedido, c.registro);
      if (!r || (c.ligado&&!consultaPermitida(r))) return erro('Pedido indisponível.');
      if (c.ligado && !r.leituraLoja) {
        return erro('Consulte o pedido com a credencial da conta compradora antes de ativar.');
      }
      if (!alterarRegistro(c.pedido, c.registro, (registro) => ({ ...registro, acompanharLoja: c.ligado, avisarEntregaP3: c.ligado, falhouLoja: false }))) {
        return erro('Pedido indisponível.');
      }
      return { ok: true, texto: c.ligado ? 'Acompanhamento periódico ativado.' : 'Acompanhamento periódico desligado.' };
    }
    if (c.acao === 'importarGmail') {
      if (!origem?.startsWith('painel:')) return erro('Importe pedidos pela conta autenticada no painel.');
      const { proximo, ...resultado } = anotarSugestao(atual, sugestoes?.selecionar(c.id), agora());
      if (proximo) salvar(proximo);
      return resultado;
    }
    if (['preparar', 'autorizar', 'cancelarRevisao', 'pedidoAnotar', 'pedidoRecebido', 'pedidoDevolucao', 'pedidoReembolso', 'pedidoPrazo', 'pedidoComprovante', 'pedidoVincular', 'pedidoDesvincular'].includes(c.acao)) {
      if(c.acao==='autorizar'&&conferencias.has(c.pedido))return erro('Aguarde o resultado da conferência em andamento.');
      if (c.acao === 'preparar' && atual.revisao !== Number(c.revisao)) return erro('O carrinho mudou. Atualize antes de continuar.');
      const reposicao = c.acao === 'pedidoRecebido' ? prepararReposicao(atual, c) : [];
      if (!reposicao) return erro('O pedido ou o estoque mudou. Atualize e confirme as quantidades novamente.');
      const { proximo, ...resultado } = acaoPedido(atual, c, origem, agora(), c.acao === 'autorizar' ? ofertasDaOrigem(origem) : [], {
        atualizarComprovante: financeiro.atualizarComprovante,
        candidatos: (r) => financeiro.conciliacao(r, financeiro.fontesFinanceiras(estado), atual.pedidos || []).candidatos,
      });
      let aplicar = reposicao;
      if (proximo && resultado.ok && c.acao === 'pedidoRecebido' && reposicao.length) {
        // R18: recebimento idempotente por evento de entrega (entrega + item). Repetir não
        // duplica; correção de quantidade aplica só a diferença. Quem grava o saldo é salvar().
        const X = estado.extras = estado.extras || {};
        aplicar = [];
        for (const r of reposicao) {
          const ev = require('./estoque-ledger').receberEntrega(X, { entrega: c.registro, item: r.nome, delta: r.delta, em: agora(), origem: 'pedido:' + c.pedido });
          if (ev.ok && ev.aplicar) aplicar.push({ nome: r.nome, qtd: ev.semContagem ? null : ev.saldoAlvo });
        }
      }
      if (proximo) salvar(proximo, aplicar);
      if (proximo && resultado.ok && c.acao === 'pedidoRecebido') registrarEconomia(atual, c);
      if (reposicao.length && resultado.ok) resultado.texto += ' Estoque atualizado para ' + reposicao.map((i) => i.nome).join(', ') + '.';
      return resultado;
    }
    if (atual.revisao !== Number(c.revisao)) return erro('O carrinho mudou. Atualize e confira os itens.');
    if (c.acao === 'condicoes') {
      const loja = String(c.loja || '');
      const itens = atual.itens.filter((i) => i.oferta?.loja === loja);
      if (!Object.hasOwn(LOJAS, loja) || !itens.length) return erro('Escolha uma loja que esteja no carrinho.');
      const subtotal = itens.reduce((soma, i) => soma + i.qtd * i.oferta.preco, 0);
      const valores = lerCondicoes(c, subtotal);
      if (valores.erro) return erro(valores.erro);
      const condicoes = { ...atual.condicoes, [loja]: { ...valores, em: agora() } };
      salvar({ ...atual, condicoes, revisao: atual.revisao + 1 });
      return { ok: true, texto: 'Valores de ' + LOJAS[loja].nome + ' salvos no carrinho.' };
    }
    const proximo = { ...atual, itens: atual.itens.slice(), condicoes: {}, revisao: atual.revisao + 1 };
    let texto;
    if (c.acao === 'importar') {
      const nomes = new Set(proximo.itens.map((i) => normalizar(i.nome)));
      const caminho = new Map(preverConsumo().map((i) => [normalizar(i.nome), i]));
      const faltando = (extras?.listaEstoque() || []).filter(require('./contagem-casa').emFalta);
      const novos = [], jaACaminho = [];
      for(const i of faltando){
        const nome=normalizar(i.nome);
        if(!nome||nomes.has(nome)||novos.length>=LIMITE_ITENS-proximo.itens.length)continue;
        const p = caminho.get(nome);
        if(p?.aCaminho && (!p.comprar || p.prazoIncerto)){jaACaminho.push(i.nome);continue;}
        const sugerido = p && p.estimativaDisponivel !== false && Number.isFinite(Number(p.comprar)) && Number(p.comprar) > 0 ? Math.ceil(Number(p.comprar)) : null;
        if (sugerido != null && !quantidadeValida(sugerido)) return erro('Confira a quantidade sugerida para ' + i.nome + ' antes de importar (1 a 99).');
        nomes.add(nome);novos.push({ ...i, ...(sugerido != null ? { comprar: sugerido } : { quantidadeAConfirmar: true }) });
      }
      if (!novos.length) return { ok: true, texto: jaACaminho.length
        ? 'Nada novo no carrinho: ' + jaACaminho.join(', ') + (jaACaminho.length === 1 ? ' já está a caminho.' : ' já estão a caminho.')
        : 'A lista de reposição não trouxe itens novos para o carrinho.' };
      for (const i of novos) proximo.itens.push({ id: ++proximo.seq, nome: limpar(i.nome), qtd: i.comprar ?? null, oferta: null, ...(i.quantidadeAConfirmar ? { quantidadeAConfirmar: true } : {}) });
      const aConfirmar = novos.filter((i) => i.quantidadeAConfirmar).length;
      texto = novos.length + (novos.length === 1 ? ' item importado da reposição.' : ' itens importados da reposição.')
        + (aConfirmar ? ' ' + aConfirmar + (aConfirmar === 1 ? ' item ficou' : ' itens ficaram') + ' com quantidade a confirmar (sem histórico de consumo).' : '')
        + (jaACaminho.length ? ' Não importei ' + jaACaminho.join(', ') + ' — ' + (jaACaminho.length === 1 ? 'já está a caminho.' : 'já estão a caminho.') : '');
    } else if (c.acao === 'adicionar') {
      if (proximo.itens.length >= LIMITE_ITENS) return erro('O carrinho já tem 50 itens.');
      const oferta = c.oferta ? acharOferta(c.oferta, origem) : null;
      if (c.oferta && !oferta) return erro('A oferta mudou. Consulte os preços novamente.');
      const nome = oferta?.referencia || limpar(c.nome);
      const qtd = Number(c.qtd);
      if (!nome || !quantidadeValida(qtd)) return erro('Informe o produto e uma quantidade inteira entre 1 e 99.');
      if (proximo.itens.some((i) => normalizar(i.nome) === normalizar(nome) && !oferta && !i.oferta)) return erro('Produto já listado. Ajuste a quantidade no carrinho.');
      if (oferta && proximo.itens.some((i) => i.oferta?.url === oferta.url)) return erro('Oferta já listada. Ajuste a quantidade no carrinho.');
      const est = (extras?.listaEstoque?.() || []).find((e) => normalizar(e.nome) === normalizar(nome)) || null;
      const un = c.un && /^(?:un|pacote|kg|g|l|ml)$/i.test(String(c.un)) ? String(c.un).toLowerCase() : null;
      proximo.itens.push({ id: ++proximo.seq, nome, qtd, oferta,
        ...(un ? { un } : {}), ...(est?.qtdPacote != null ? { qtdPacote: est.qtdPacote, unPacote: est.unPacote || 'un' } : {}) });
      texto = nome + ' entrou no carrinho.' + (est?.qtdPacote != null ? ' Pacote do cadastro: ' + est.qtdPacote + ' ' + (est.unPacote || 'un') + '.' : '');
    } else {
      const pos = proximo.itens.findIndex((i) => i.id === Number(c.id));
      if (pos < 0) return erro('Item indisponível.');
      const item = proximo.itens[pos];
      if (c.acao === 'remover') {
        proximo.itens.splice(pos, 1);
        texto = item.nome + ' saiu do carrinho.';
      } else if (c.acao === 'quantidade') {
        const qtd = Number(c.qtd);
        if (!quantidadeValida(qtd)) return erro('Informe uma quantidade inteira entre 1 e 99.');
        proximo.itens[pos] = { ...item, qtd };
        texto = 'Quantidade atualizada.';
      } else if (c.acao === 'escolher') {
        const oferta = acharOferta(c.oferta, origem);
        if (!oferta) return erro('Oferta indisponível. Consulte os preços novamente.');
        if(oferta.fonte==='navegador'&&normalizar(oferta.referencia)!==normalizar(item.nome))return erro('Pesquise o item exato antes de vincular a oferta.');
        if (proximo.itens.some((i) => i.id !== item.id && i.oferta?.url === oferta.url)) return erro('Essa oferta já está no carrinho.');
        proximo.itens[pos] = { ...item, oferta };
        texto = 'Oferta selecionada para ' + item.nome + '.';
      } else return erro('Ação de compras indisponível.');
    }
    salvar(proximo);
    return { ok: true, texto };
  }

  function textoCarrinho() {
    const c = carrinho();
    if (!c.itens.length) return '🛒 Carrinho vazio. Escreva *carrinho importar reposição* ou *carrinho adicionar 2 arroz*.';
    const linhas = c.itens.slice(0, 12).map((i) => `• Nº ${i.id} · ${i.qtd} × ${i.nome} · ${i.previsto === null ? 'preço a definir' : dinheiro(i.previsto)}${i.oferta && !i.atualizado ? ' (sem conferência recente)' : ''}`);
    if (c.itens.length > 12) linhas.push('Veja os outros itens em *Casa › Carrinho*, no painel.');
    return ['*Carrinho*', ...linhas, `Subtotal conhecido ${dinheiro(c.subtotal)}.`,
      c.total === null ? 'Total com frete, taxas e descontos a confirmar.' : 'Total com os valores informados: ' + dinheiro(c.total) + '.',
      c.cenarios.length ? 'Formas de pagamento em *pagamentos do carrinho*.' : null,
      'Para mudar, escreva *carrinho quantidade 1 3* ou *carrinho tirar 1*.'].filter(Boolean).join('\n');
  }

  function textoPagamentos() {
    const c = carrinho();
    if (!c.itens.length) return 'O carrinho está vazio.';
    if (!c.cenarios.length) return 'A comparação precisa de pelo menos uma forma de pagamento com total informado para cada loja. Confira as ofertas e preencha os totais em Casa › Carrinho.';
    const linhas = c.cenarios.map(({ nome, id, total, escolhas }) => {
      const diferenca = total - c.cenarios[0].total;
      const parcelas = id === 'parcelado' ? ' · ' + c.grupos.map((g) => LOJAS[g.loja].nome + ' em ' + g.pagamentos.parcelas + ' vezes').join(', ') : '';
      const combinado = id === 'misto' ? '\n' + escolhas.map((e) =>
        '  ' + LOJAS[e.loja].nome + ': ' + e.nome + ' ' + dinheiro(e.total) + (e.parcelas ? ' em ' + e.parcelas + ' vezes' : '')).join('\n') : '';
      return `• ${nome} ${dinheiro(total)}${diferenca ? ` (+${dinheiro(diferenca)})` : ''}${parcelas}${combinado}`;
    });
    return ['*Pagamentos do carrinho*', ...linhas, 'Comparação apenas dos totais informados na cotação; não comprova limite, elegibilidade ou valor final. Confira antes de pagar.'].join('\n');
  }

  function ofertaDaComparacao(origem, codigo) {
    const anterior = origem && comparacoes.get(origem);
    if (!anterior || !codigo.startsWith(anterior.lote) || anterior.expira <= agora()) return null;
    const id = anterior.ofertas[Number(codigo.slice(-1)) - 1];
    return id ? acharOferta(id,origem) : null;
  }

  function preverConsumo(termo = null) {
    const { prever } = require('./consumo-previsao');
    const itens = (extras?.listaEstoque() || []).filter((i) => !termo || normalizar(i.nome).includes(normalizar(termo)));
    return prever(itens, { agora: agora(), aCaminhoPorNome: new Map(itensACaminho().map((i) => [require('./util').chaveProduto(i.nome), i])) });
  }

  function textoDuracao(termo) {
    const itens = (extras?.listaEstoque() || []).filter((i) => !termo || normalizar(i.nome).includes(normalizar(termo)));
    if (!itens.length) return termo ? 'Não achei ' + termo + ' no estoque da Casa.' : 'A lista da Casa está vazia.';
    const prev = preverConsumo(termo);
    if (!prev.length) return 'Ainda não tenho histórico de consumo de ' + (termo || 'itens') + ' para estimar. Continue registrando *usei ITEM* que eu aprendo.';
    const dm = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
    const linhas = prev.slice(0, 8).map((p) => p.estimativaDisponivel
      ? '• ' + p.nome + ': deve durar ~' + p.duracaoDias + ' dias (termina por volta de ' + dm(p.terminaEm) + ')'
        + (p.aCaminho ? ', ' + p.aCaminho + ' a caminho' : '') + (p.sugerido ? ', sugestão de reposição: ' + p.sugerido : '') + (p.essencial ? ', essencial' : '') + ' · confiança ' + p.confianca
      : '• ' + p.nome + ': estimativa indisponível (sem histórico de consumo)' + (p.sugerido ? ', sugestão de reposição: ' + p.sugerido : ''));
    return ['*Previsão de consumo*', ...linhas, 'Estimativa pelo seu histórico de uso e de compras; o que está a caminho já entra na conta.'].join('\n');
  }

  function comando(t, bruto = t, origem = null) {
    const durar = t.match(/^quanto tempo (?:minha |meu |o |a )?(.+?) vai durar$/);
    if (durar) return textoDuracao(durar[1]);
    if (/^previsao (?:de consumo|de reposicao)$/.test(t) || /^o que vai acabar$/.test(t)) return textoDuracao(null);
    if (/^(?:carrinho|meu carrinho)$/.test(t)) return textoCarrinho();
    if (/^(?:pagamentos? (?:do|no) carrinho|comparar pagamentos)$/.test(t)) return textoPagamentos();
    const revisao = dados().revisao;
    const nomeLoja = (k) => LOJAS[k]?.nome || 'Loja';
    const listaPedidos = () => carrinho(origem).pedidos;
    if (t === 'preparar compra') {
      const r = acao({ acao: 'preparar', revisao }, origem);
      const p = listaPedidos().find((i) => i.id === r.id);
      return p ? textoRevisao(p, nomeLoja, dinheiro) + '\nPara abrir os anúncios, escreva *confirmar compra ' + p.id + '* em até 10 minutos.' : r.texto;
    }
    const confirmar = t.match(/^confirmar compra ([a-f0-9]{10})$/);
    if (confirmar) {
      const r = acao({ acao: 'autorizar', pedido: confirmar[1] }, origem);
      return r.links?.length ? r.texto + '\n' + r.links.slice(0, 10).join('\n') + (r.links.length > 10 ? '\nOs demais anúncios estão no painel.' : '') : r.texto;
    }
    const cancelar = t.match(/^cancelar revisao ([a-f0-9]{10})$/);
    if (cancelar) return origem ? acao({ acao: 'cancelarRevisao', pedido: cancelar[1] }, origem).texto : 'Peça o cancelamento diretamente no WhatsApp ou no painel.';
    if (t === 'pedidos de compra') {
      const linhas = listaPedidos().slice(0, 8).map((p) => '• ' + p.id + ' · ' + rotuloPedido(p.situacao));
      return linhas.length ? ['*Pedidos de compra*', ...linhas, 'Consulte com *compra <ID>* ou abra Casa › Carrinho no painel.'].join('\n') : 'Nenhuma revisão registrada.';
    }
    const detalhe = t.match(/^compra ([a-f0-9]{10})$/);
    if (detalhe) {
      const p = listaPedidos().find((i) => i.id === detalhe[1]);
      return p ? [textoRevisao(p, nomeLoja, dinheiro), rotuloPedido(p.situacao),
        ...p.registros.map((r) => nomeLoja(r.loja) + ' · ' + r.numero + ' · ' + r.situacao.replaceAll('_', ' ')),
      ].join('\n') : 'Revisão indisponível.';
    }
    if (/^carrinho importar(?: (?:reposicao|estoque|lista))?$/.test(t)) return acao({ acao: 'importar', revisao }).texto;
    const mover = t.match(/^carrinho (?:tirar|remover) (\d+)$/);
    if (mover) return acao({ acao: 'remover', id: mover[1], revisao }).texto;
    const alterar = t.match(/^carrinho quantidade (\d+) (\d+)$/);
    if (alterar) return acao({ acao: 'quantidade', id: alterar[1], qtd: alterar[2], revisao }).texto;
    const selecionar = t.match(/^carrinho (adicionar|item) (\d+) oferta(?: (.*))?$/);
    if (selecionar) {
      const [, tipo, numero, codigo] = selecionar;
      if (!/^[a-f0-9]{8}[1-4]$/.test(codigo || '')) return 'Copie o código exibido ao lado da oferta na comparação.';
      const oferta = ofertaDaComparacao(origem, codigo);
      if (!oferta) return 'Esse código venceu ou a oferta mudou. Compare o produto novamente nesta conversa.';
      if (tipo === 'adicionar') return acao({ acao: 'adicionar', oferta: oferta.id, qtd: numero, revisao }).texto;
      const item = dados().itens.find((i) => i.id === Number(numero));
      if (!item) return 'Esse item saiu do carrinho. Escreva *carrinho* para conferir a lista.';
      if (item.oferta?.id === oferta.id) return 'Essa oferta já está selecionada para ' + item.nome + '.';
      if (normalizar(item.nome) !== normalizar(oferta.referencia)) {
        return 'A oferta é de ' + oferta.referencia + '. Compare o produto *' + item.nome + '* para atualizar este item.';
      }
      return acao({ acao: 'escolher', id: numero, oferta: oferta.id, revisao }).texto;
    }
    const novo = String(bruto).trim().match(/^carrinho adicionar (\d+) (.+)$/i);
    if (novo) return acao({ acao: 'adicionar', qtd: novo[1], nome: novo[2], revisao }).texto;
    const pesquisa = String(bruto).trim().match(/^(?:comparar|pesquisar|procurar) (?:nas )?lojas (.+)$/i);
    if (!pesquisa) return null;
    const r = buscar(pesquisa[1]);
    if (!r) return 'Informe o nome do produto a pesquisar.';
    const ofertasExibidas = r.ofertas.slice(0, 4);
    const lote = origem && ofertasExibidas.length ? randomBytes(4).toString('hex') : '';
    if (origem) {
      comparacoes.delete(origem);
      if (lote) comparacoes.set(origem, { lote, ofertas: ofertasExibidas.map((o) => o.id), expira: agora() + VALIDADE_COMPARACAO });
      if (comparacoes.size > 20) comparacoes.delete(comparacoes.keys().next().value);
    }
    const info = ofertasExibidas.map((o, i) => `• ${o.nome} · ${LOJAS[o.loja].nome} · ${dinheiro(o.preco)}${o.similar ? ' · similar' : ''}${recente(o) ? '' : ' · sem conferência recente'}${lote ? ` · Cód. ${lote}${i + 1}` : ''}\n${o.url}`);
    const dica = lote ? [`Adicionar a primeira oferta · *carrinho adicionar 1 oferta ${lote}1*`,
      `Trocar a oferta do item nº 1 · *carrinho item 1 oferta ${lote}1*`, 'Os códigos valem por 10 minutos nesta conversa.'] : [];
    return [`*${r.termo}*`, ...(info.length ? ['Ofertas já monitoradas', ...info, 'Confirme frete e prazo no anúncio.'] : ['Nenhuma oferta monitorada para esse produto.']),
      ...dica, ...r.links.map((l) => l.nome + '\n' + l.url)].join('\n');
  }

  /** Rotina: confere a sessão das lojas sem depender do painel, para o estado nunca mais nascer "não testado". */
  async function rotinaSessoes({ renovarDepoisDe = 20 * 3600000 } = {}) {
    const a = dados(), vistas = [];
    for (const loja of ['mercadoLivre', 'amazon', 'shopee']) {
      const s = (a.sessoes || {})[loja];
      if (s && s.verificadoEm && agora() - s.verificadoEm < renovarDepoisDe) continue;
      if (!sessaoLoja(loja) || !sessaoLoja(loja).ativa) continue;
      try { vistas.push(await verificarSessao(loja)); } catch { vistas.push({ loja, estado: 'indisponibilidade_temporaria' }); }
    }
    return vistas;
  }
  async function verificarSessao(loja) {
    if (!['mercadoLivre', 'amazon', 'shopee'].includes(loja)) return { loja, estado: 'nao_configurado' };
    if (!nav || typeof nav.verificarSessao !== 'function') return { loja, estado: 'indisponibilidade_temporaria', motivo: 'navegador_indisponivel' };
    const r = await nav.verificarSessao(loja);
    try {
      const a = dados();
      salvar({ ...a, sessoes: { ...(a.sessoes || {}), [loja]: { estado: r.estado, verificadoEm: r.verificadoEm || agora(), bloqueio: r.bloqueio?.tipo || null } } });
    } catch { /* a verificação vale mesmo se só a anotação falhar */ }
    return r;
  }

  /** Para cada item: ofertas da Amazon que são mesmo o item, frete grátis primeiro e depois a mais barata. Só a Amazon é consultada. */
  async function amazonPorItem(itens, origem) {
    const { soDoItem } = require('./compras-pesquisa');
    const saida = [];
    for (const original of itens) {
      const { termo, qtd } = separarQtd(original);
      // "leite em pó ou leite líquido 4l": cada alternativa é pesquisada e as ofertas se juntam
      const alts = termo.split(/\s+ou\s+/).map((t) => t.trim()).filter((t) => t.length > 1).slice(0, 2);
      // nome de prateleira: na Amazon "suco em pó" é vendido como "refresco em pó"
      if (alts.length === 1 && /^suco em po\b/.test(alts[0])) alts.push(alts[0].replace(/^suco em po/, 'refresco em po'));
      const juntas = [], soKits = [], vistas = new Set(); let motivo = null, algumaConsultada = false, kitSo = false, avulsaAchada = false;
      for (const alt of (alts.length ? alts : [termo])) {
        let r = null;
        try { r = await pesquisaLojas.pesquisar(alt, origem, ['amazon'], { semFiltro: true }); } catch { r = null; }
        const sit = (r?.lojas || []).find((l) => l.loja === 'amazon');
        if (sit && sit.situacao === 'consultada') algumaConsultada = true;
        motivo = motivo || (sit && sit.situacao !== 'consultada' ? (sit.motivo || sit.situacao) : (r?.motivo || null));
        // palavras genéricas ("roupas", "lava") e "100 folhas"/"4 rolos" não derrubam um anúncio que é claramente o item (ex.: "Sabão Líquido OMO … Refil 900ml")
        // plural não derruba ("temperos" acha "Tempero"): palavras longas perdem o "s" final
        const frouxo = alt.toLowerCase().replace(/\d+\s*(?:folhas?|rolos?|unidades?|un)\b/g, ' ').replace(/\b(?:roupas?|lavar|lava|uso|tipo|produto|marca)\b/g, ' ').replace(/\s+/g, ' ').trim().split(' ').map((w) => (w.length > 4 && /^[a-z]+s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w)).join(' ');
        const base = (r?.ofertas || []).filter((o) => o.loja === 'amazon' && o.url && Number.isFinite(o.preco) && o.preco > 0 && o.disponivel !== false);
        const ofertas = soDoItem(base, frouxo.length > 1 ? frouxo : alt);
        const querKit = /\b(?:kit|pack|fardo|caixa|c\/)\b/i.test(alt);
        // quando ele pede a contagem ("100 folhas", "4 rolos"), "100 Unidades" no anúncio é o próprio produto, não um kit
        const pedeContagem = /\d+\s*(?:folhas?|rolos?|unidades?|un)\b/i.test(alt);
        const ehKit = (n) => pedeContagem ? /\b(?:kit|pack|fardo)\b|\bcaixa (?:com|c\/)\b|\b\d+\s*[x×]\s*\d/i.test(String(n || '')) : ehMultipack(n);
        // utensílio não é o alimento ("alho triturado" não é "Triturador de Alho")
        const UTENSILIO = /\b(?:triturador\w*|amassador\w*|espremedor\w*|descascador\w*|processador\w*|moedor\w*|ralador\w*|cortador\w*|prensa\w*|dispenser|saleiro\w*|abridor\w*|escorredor\w*|fatiador\w*|batedor\w*)\b/;
        const semAcento = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        const ehUtensilio = (n) => UTENSILIO.test(semAcento(n)) && !UTENSILIO.test(semAcento(alt));
        const semKit = querKit ? ofertas : ofertas.filter((o) => !ehKit(o.nome));
        // outro tipo de produto (acessório, pet, suplemento, sabão de máquina, tamanho muito diferente) vira "não achei"
        const { outroTipo } = require('./tipo-produto');
        // identidade pelo contrato (tipo-produto); o tamanho é conferido depois, pelo critério único
        const naoServe = (n) => ehUtensilio(n) || !!outroTipo(alt, n);
        const avulsas = semKit.filter((o) => !naoServe(o.nome));
        if (!querKit && !semKit.length && ofertas.length) { kitSo = true; for (const o of ofertas) if (!naoServe(o.nome)) soKits.push(o); }
        if (avulsas.length) avulsaAchada = true;
        for (const o of avulsas) if (!vistas.has(o.url)) { vistas.add(o.url); juntas.push(o); }
      }
      const ordenadas = ordenarOfertas(avulsaAchada ? juntas : soKits);
      const somenteKit = kitSo && !avulsaAchada && soKits.length > 0;
      const sit = algumaConsultada ? { situacao: 'consultada' } : null;
      saida.push({ termo, qtd, somenteKit, ofertas: ordenadas, motivo: sit ? null : motivo });
    }
    return saida;
  }
  /** Só leitura, para a rotina de preços da lista de compras: ofertas da Amazon de um item, sem avisar ninguém. */
  async function amazonPrecos(termo) { return (await amazonPorItem([String(termo)], 'rotina:precos'))[0] || null; }
  const fretePorExtenso = (o) => (o.frete === 0 ? 'frete grátis' : Number.isFinite(o.frete) ? 'frete ' + dinheiro(o.frete) + ' (total ' + dinheiro(o.preco + o.frete) + ')' : 'frete a confirmar no anúncio')
    + (o.entrega ? ', ' + o.entrega : '') + (o.freteCondicao ? ' — ' + o.freteCondicao : '');
  const semOfertaAmazon = (a) => 'não achei na Amazon' + (a.motivo ? ' (' + String(a.motivo).replaceAll('_', ' ') + ')' : ' um produto que seja exatamente isso');

  /** Depois do resultado: UMA enquete por item com até 3 ofertas (1ª, 2ª e 3ª mais baratas dentro do que foi pedido) + "Pedir alteração".
   *  Tocar numa oferta já põe no carrinho; item sem oferta recebe um cartão "não achei". */
  const escolhas = new Map(); let seqEscolha = 0;
  const ROTULO_ALTERAR = '✏️ Pedir alteração deste item';
  function oferecerEscolha(achados, origem) {
    if (typeof enquete !== 'function' || !String(origem || '').startsWith('avisos:') || typeof nav?.adicionarAoCarrinho !== 'function') return;
    for (const [k, v] of escolhas) if (Date.now() - v.criado > 3 * 3600000) escolhas.delete(k);
    const emUso = (rot) => [...escolhas.values()].some((p) => p.itens.has(rot) || p.alterar === rot);
    const passos = [];
    for (const a of achados) {
      const vistas = new Set(), tres = [];
      if (!a.somenteKit) for (const o of a.ofertas) { if (!o.url || vistas.has(o.url)) continue; vistas.add(o.url); tres.push(o); if (tres.length >= 3) break; }
      if (!tres.length) {
        passos.push({ cartao: '❌ *' + a.termo + '*: ' + (a.somenteKit ? 'só achei kit/pacote com várias unidades, não pus como opção' : semOfertaAmazon(a)) + '. Se quiser, me diga outro jeito de pesquisar (marca, tamanho, outra palavra) que eu tento de novo.' });
        continue;
      }
      const id = (++seqEscolha).toString(36), itens = new Map();
      tres.forEach((o, i) => {
        const sufixo = ' — ' + precoComBase(o);
        let rot = (i + 1) + 'º · ' + String(o.nome || a.termo).replace(/\s+/g, ' ').trim().slice(0, Math.max(20, 92 - sufixo.length)) + sufixo;
        while (emUso(rot) || itens.has(rot)) rot += ' ·';
        itens.set(rot, { termo: a.termo, qtd: a.qtd || 1, o });
      });
      const alterar = ROTULO_ALTERAR + ' (#' + id + ')';
      escolhas.set(id, { itens, alterar, termo: a.termo, criado: Date.now(), usado: false });
      passos.push({ titulo: 'Amazon — ' + a.termo + ': toque na opção para pôr no carrinho', opcoes: [...itens.keys(), alterar] });
    }
    setTimeout(async () => {
      for (const p of passos) {
        try { if (p.cartao) { if (typeof avisar === 'function') await avisar(origem, p.cartao); } else await enquete(p.titulo, p.opcoes, {}); } catch (e) { if (typeof avisar === 'function') { try { await avisar(origem, '⚠️ Não consegui mandar a enquete de *' + String(p.titulo).replace(/^Amazon — /, '').split(':')[0] + '* (' + String(e && e.message || e).slice(0, 60) + '). Peça "põe ITEM no carrinho" se quiser esse item.'); } catch { /* ignora */ } } }
        await new Promise((r) => setTimeout(r, intervaloEnquete));
      }
    }, atrasoEnquete);
  }
  /** Toque numa enquete de item: undefined = não é daqui; texto = executou (ou explicou). */
  async function tocarEscolha(escolhidas) {
    const lista = [...escolhas.values()].reverse(), toque = (escolhidas || [])[0];
    if (!toque) return undefined;
    const poll = lista.find((p) => p.itens.has(toque) || p.alterar === toque);
    if (!poll) return String(toque).startsWith('✏️ Pedir alteração deste item') ? 'Essa enquete expirou (a ponte reiniciou ou passou muito tempo). Peça a pesquisa de novo. Nada foi alterado.' : undefined;
    if (poll.alterar === toque) return '✏️ Certo, *' + poll.termo + '*: me diga o que mudar (marca, tamanho, preço máximo ou outra palavra). Por exemplo: "mais barato amazon ' + poll.termo + ' marca Camil". Nada foi colocado no carrinho.';
    if (poll.usado) return '👍 *' + poll.termo + '* já foi tratado. Se quiser outra opção, peça de novo a pesquisa desse item.';
    poll.usado = true;
    const v = poll.itens.get(toque);
    const r = await adicionarEscolhidos([v], 0, []);
    if (/^⚠️/m.test(r) && !/^✅/m.test(r)) poll.usado = false;
    return r;
  }
  async function adicionarEscolhidos(lista, sobraram, ignorados = []) {
    const contar = async () => { try { const r = await nav.lerCarrinho('amazon'); return r?.bloqueio ? null : (Number.isFinite(r?.itens) ? r.itens : null); } catch { return null; } };
    const antes = await contar(); const linhas = [], asins = []; let enviados = 0;
    for (const { termo, qtd, o } of lista) {
      let r = null, falha = null;
      try { r = await nav.adicionarAoCarrinho('amazon', o.url, qtd || 1); } catch (e) { falha = String(e.message || e).slice(0, 80); }
      const ok = r && r.ok && !r.bloqueio;
      if (ok) { enviados++; const asin = (String(o.url).match(/\/dp\/([A-Z0-9]{10})/) || [])[1]; if (asin) asins.push(asin); }
      const motivo = falha || (r && r.bloqueio ? 'a Amazon pediu verificação (' + (r.bloqueio.tipo || 'bloqueio') + ')' : r && !r.ok ? (r.motivo || 'não consegui clicar em adicionar') : '');
      linhas.push((ok ? '✅ ' : '⚠️ ') + '*' + termo + '*: ' + o.nome + ' — ' + precoComBase(o) + (ok ? '' : '\n   Não pus: ' + motivo));
    }
    const depois = await contar(); let conferido = '';
    if (enviados) {
      let lido = null; try { lido = typeof nav.conferirNoCarrinho === 'function' ? await nav.conferirNoCarrinho('amazon', asins) : null; } catch { lido = null; }
      if (lido && lido.lido) { const faltam = asins.filter((id) => !lido.presentes.includes(id)); conferido = faltam.length ? 'Conferi o carrinho: ' + lido.presentes.length + ' de ' + asins.length + ' apareceram. Não vi: ' + faltam.map((id) => 'https://www.amazon.com.br/dp/' + id).join(' ') : 'Conferi o carrinho da Amazon: todos os ' + asins.length + ' apareceram lá.'; }
      else conferido = antes !== null && depois !== null && depois - antes >= enviados ? 'Conferi no carrinho: ' + antes + ' → ' + depois + ' itens.' : 'Cliquei em adicionar, mas não consegui conferir o carrinho agora; abra o link e veja.';
    }
    return ['*Amazon — carrinho*', ...linhas, ignorados.length ? 'Você marcou mais de uma marca para o mesmo item; pus só a primeira de cada. Não pus: ' + ignorados.map((v) => v.termo + ' (' + String(v.o.nome || '').slice(0, 40) + ')').join('; ') + '.' : '', sobraram > 0 ? 'Ficaram ' + sobraram + ' item(ns) de fora (máximo 8 por vez). Marque-os numa nova pesquisa.' : '', conferido, 'Carrinho: ' + (LOJAS.amazon?.carrinho || 'https://www.amazon.com.br/gp/cart/view.html'), 'Não finalizei nem comprei nada: o pagamento é com você.'].filter(Boolean).join('\n');
  }
  /** Avisa o dono (só no número de avisos) que a pesquisa começou, com o tempo aproximado. */
  const avisarInicio = (origem, texto) => { if (typeof avisar === 'function' && String(origem || '').startsWith('avisos:')) Promise.resolve().then(() => avisar(origem, texto)).catch(() => {}); };
  async function amazonBarato(itens, origem, marcas = null) {
    avisarInicio(origem, '🔎 Pesquisando na Amazon: ' + (marcas ? itens[0] + ' (' + marcas + ' marcas)' : itens.length + ' item(ns)') + '.' + (itens.length > 3 ? ' Levo uns ' + Math.ceil(itens.length * 14 / 60) + ' min; mando o resultado e as opções para marcar.' : ' Já volto com o resultado.'));
    if (marcas) return amazonBaratoTexto(itens, origem, marcas);
    const ctx = {}; const texto = await amazonBaratoTexto(itens, origem, null, ctx);
    if (ctx.achados) oferecerEscolha(ctx.achados, origem);
    return texto;
  }
  async function amazonBaratoTexto(itens, origem, marcas = null, ctx = {}) {
    const achados = await amazonPorItem(itens, origem); ctx.achados = achados;
    if (marcas) {
      // uma oferta (a mais barata, frete grátis primeiro) por marca; a marca vem da loja ou da primeira palavra "de verdade" do título
      const GENERICAS = new Set(['cafe', 'torrado', 'torrados', 'moido', 'moida', 'em', 'po', 'graos', 'grao', 'capsulas', 'pacote', 'kit', 'extra', 'forte', 'tradicional', 'almofada', 'vacuo', 'a', 'gourmet', 'especial', 'de', 'do', 'da', 'e', 'com', 'para', 'caixa', 'sabao', 'arroz', 'feijao', 'molho', 'ketchup', 'oleo', 'leite', 'agua']);
      const chave = (o) => { const m = normalizar(o.marca || ''); if (m) return m; return normalizar(o.nome).split(/[^a-z0-9]+/).find((p) => p.length > 1 && !GENERICAS.has(p) && !/^\d/.test(p)) || ''; };
      const a = achados[0], vistas = new Map();
      for (const o of a.ofertas) { const k = chave(o); if (k && !vistas.has(k)) vistas.set(k, o); }
      const escolhidas = ordenarOfertas([...vistas.values()]).slice(0, marcas);
      if (!escolhidas.length) return ['*Amazon — ' + a.termo + ' por marca*', '• ' + semOfertaAmazon(a) + '.'].join('\n');
      const linhasM = escolhidas.map((o, i) => (i + 1) + '. ' + o.nome + ' — ' + precoComBase(o) + ' — ' + fretePorExtenso(o) + '\n   ' + o.url);
      return ['*Amazon — ' + a.termo + ': o mais barato de ' + escolhidas.length + ' marca(s) diferente(s)*' + (escolhidas.length < marcas ? ' (só achei ' + escolhidas.length + ')' : ''), ...linhasM,
        'Para pôr um no carrinho, peça pelo nome. Nada foi comprado.'].join('\n');
    }
    if (achados.length > 6) { // lista grande: só a melhor oferta de cada item, em poucas linhas
      const l = achados.map((a) => { const o = a.ofertas[0]; if (!o) return '• *' + a.termo + '*: ' + semOfertaAmazon(a) + '.'; return '• *' + a.termo + '*' + (a.somenteKit ? ' (só kit/pacote; confira a quantidade)' : '') + '\n   ' + o.nome + ' — ' + precoComBase(o) + ' — ' + fretePorExtenso(o) + '\n   ' + o.url; });
      return ['*Amazon — o mais barato de cada um dos ' + achados.length + ' itens (frete grátis primeiro)*', ...l, 'Para pôr no carrinho (até 8 por vez): *põe ITEM; ITEM no carrinho*. Nada foi comprado.'].join('\n');
    }
    const linhas = achados.map((a) => {
      const o = a.ofertas[0];
      if (!o) return '• *' + a.termo + '*: ' + semOfertaAmazon(a) + '.';
      if (a.somenteKit) return ['• *' + a.termo + '*: só achei kit/pacote com várias unidades (confira a quantidade):', '   ' + o.nome + ' — ' + precoComBase(o) + ' — ' + fretePorExtenso(o), '   ' + o.url].join('\n');
      const outras = a.ofertas.slice(1, 3).map((x) => '   ou ' + precoComBase(x) + ' — ' + x.nome + ' — ' + fretePorExtenso(x) + '\n   ' + x.url);
      return ['• *' + a.termo + '*', '   ' + o.nome + ' — ' + precoComBase(o) + ' — ' + fretePorExtenso(o), '   ' + o.url, ...outras].join('\n');
    });
    return ['*Amazon — o mais barato (frete grátis primeiro)*', ...linhas, 'Para pôr no carrinho: *põe ' + itens.join(' e ') + ' no carrinho*. Nada foi comprado.'].join('\n');
  }

  async function amazonCarrinho(itens, origem) {
    if (typeof nav?.adicionarAoCarrinho !== 'function') return 'O carrinho da Amazon não está disponível agora. Nada foi alterado.';
    if (itens.length > 8) return 'São ' + itens.length + ' itens; ponho no máximo 8 por vez no carrinho. Peça em partes (os primeiros 8: ' + itens.slice(0, 8).join('; ') + '). Nada foi alterado.';
    avisarInicio(origem, '🛒 Procurando e pondo no carrinho da Amazon: ' + itens.join(', ') + '. Aviso quando terminar (nada será comprado).');
    const achados = await amazonPorItem(itens, origem);
    const contar = async () => { try { const r = await nav.lerCarrinho('amazon'); return r?.bloqueio ? null : (Number.isFinite(r?.itens) ? r.itens : null); } catch { return null; } };
    const antes = await contar();
    const linhas = []; let enviados = 0; const asinsEnviados = [];
    for (const a of achados) {
      const o = a.ofertas[0];
      if (!o) { linhas.push('⚠️ *' + a.termo + '*: ' + semOfertaAmazon(a) + '. Não pus nada.'); continue; }
      if (a.somenteKit) { linhas.push('⚠️ *' + a.termo + '*: só achei kit/pacote com várias unidades; não pus no carrinho. Se quiser mesmo: ' + o.url); continue; }
      let r = null, falha = null;
      try { r = await nav.adicionarAoCarrinho('amazon', o.url, a.qtd || 1); } catch (e) { falha = String(e.message || e).slice(0, 80); }
      const ok = r && r.ok && !r.bloqueio;
      if (ok) { enviados++; const asin = (String(o.url).match(/\/dp\/([A-Z0-9]{10})/) || [])[1]; if (asin) asinsEnviados.push(asin); }
      const motivo = falha || (r && r.bloqueio ? 'a Amazon pediu verificação (' + (r.bloqueio.tipo || 'bloqueio') + ')' : r && !r.ok ? (r.motivo || 'não consegui clicar em adicionar') : '');
      linhas.push((ok ? '✅ ' : '⚠️ ') + (a.qtd > 1 ? a.qtd + ' × ' : '') + '*' + a.termo + '*: ' + o.nome + ' — ' + precoComBase(o) + ' — ' + fretePorExtenso(o) + (ok ? '' : '\n   Não pus: ' + motivo) + '\n   ' + o.url);
    }
    const depois = await contar();
    let conferido = '';
    if (enviados) {
      let lido = null;
      try { lido = typeof nav.conferirNoCarrinho === 'function' ? await nav.conferirNoCarrinho('amazon', asinsEnviados) : null; } catch { lido = null; }
      if (lido && lido.lido) {
        const faltam = asinsEnviados.filter((id) => !lido.presentes.includes(id));
        conferido = faltam.length ? 'Conferi o carrinho: ' + lido.presentes.length + ' de ' + asinsEnviados.length + ' apareceram. Não vi: ' + faltam.map((id) => 'https://www.amazon.com.br/dp/' + id).join(' ') + ' — confira no link.'
          : 'Conferi o carrinho da Amazon: todos os ' + asinsEnviados.length + ' apareceram lá.';
      } else conferido = antes !== null && depois !== null && depois - antes >= enviados ? 'Conferi no carrinho: ' + antes + ' → ' + depois + ' itens.' : 'Cliquei em adicionar, mas não consegui conferir o carrinho agora; abra o link e veja.';
    }
    return ['*Amazon — carrinho*', ...linhas, conferido, 'Carrinho: ' + (LOJAS.amazon?.carrinho || 'https://www.amazon.com.br/gp/cart/view.html'), 'Não finalizei nem comprei nada: o pagamento é com você.'].filter(Boolean).join('\n');
  }

  /** Foto de um produto + legenda ("procura esse produto na Amazon", "parecidos com esse", "adiciona este, o mais barato"). Lê a foto e usa o mesmo fluxo do áudio. */
  async function amazonDaFoto(m, legenda, origem, autorizado = () => true) {
    if (!mercado?.lerFoto || !nav) return 'A leitura de foto de produto não está disponível agora.';
    const info = await mercado.lerFoto(m, legenda);
    if (!autorizado()) return null;
    if (!info || info.ehProduto === false || !String(info.produto || '').trim()) return '🛒 Não consegui reconhecer o produto nessa foto. Tente de perto, mostrando a embalagem inteira.';
    const l = normalizar(legenda);
    const semMarca = /parecid|semelhante|similar|qualquer marca|sem marca|outras? marcas?/.test(l);
    const medida = Number(info.quantidade) > 0 && info.unidade ? String(info.quantidade).replace('.', ',') + String(info.unidade).toLowerCase().replace(/^litros?$/, 'l') : '';
    const termo = limpar([info.produto, semMarca ? '' : info.marca, medida].filter(Boolean).join(' '), 80);
    const vi = '👁️ Vi na foto: *' + termo + '*' + (semMarca ? ' (qualquer marca)' : '') + '.\n';
    const carrinho = /carrinho|\b(?:poe|pon|coloca|bota|adiciona|inclui|joga)\b/.test(l);
    const r = await (carrinho ? amazonCarrinho([termo], origem) : amazonBarato([termo], origem));
    return vi + r;
  }

  function comandoAoVivo(t, bruto = t, origem = null) {
    const texto=normalizar(bruto);
    if(origem&&/^(?:cashback das compras|meu cashback|cashback pendente)$/.test(texto)){
      const r=require('./compras-cashback').resumo(dados().pedidos,agora());
      const linhas=r.slice(-8).map(i=>'• '+LOJAS[i.loja].nome+' · '+dinheiro(i.creditado??i.valor)+' · '+(i.vencido?'prazo vencido; conferir':i.situacao.replaceAll('_',' ')));
      return Promise.resolve(linhas.length?['*Cashback das compras*',...linhas,'Valores registrados para acompanhamento; não são saldo bancário.'].join('\n'):'Nenhum cashback registrado. Confira Casa › Carrinho no painel.');
    }
    if(origem&&/^(?:ajuda compras|comandos de compras)$/.test(texto))return Promise.resolve([
      '*Compras — comandos*','Pesquisar ketchup nas três lojas','Carrinho','Otimizar carrinho','Entregas pendentes','Cashback das compras','Pedidos de compra','Pagamentos do carrinho',
      siteDasLojas ? 'Cupons, alterações externas e checkout: use o painel autenticado. Nenhum pagamento automático.'
        : 'Preço pelos apps do celular. A Ponte não põe nada no carrinho das lojas por enquanto: manda o link e salva no painel, em Casa › Links para comprar.'
    ].join('\n'));
    if(origem&&/^(?:entregas das compras|entregas pendentes|acompanhar minhas compras|o que esta a caminho|encomendas a caminho|o que ainda nao chegou|minhas encomendas)$/.test(texto)){
      const rotuloEtapa={desconhecida:'situação desconhecida',pago:'pagamento confirmado, sem leitura de envio',separando:'em separação',enviado:'enviado',entregue:'entregue pela loja',devolucao:'em devolução',reembolsado:'reembolso',cancelado:'cancelado',aguardando_pagamento:'pagamento pendente'};
      const r=resumoPosCompra(), linhas=r.entregas.slice(0,8).map(i=>{
        const estado=i.reembolsoInformado?'reembolso informado; confira o extrato':i.situacaoLoja==='cancelled'?'cancelado pela loja':rotuloEtapa[i.etapa]||i.situacao.replaceAll('_',' ');
        return '• '+LOJAS[i.loja].nome+' · '+estado+(i.atrasoDias>0?' · '+i.atrasoDias+' dia(s) de atraso':'')+(i.confirmarRecebimento?' — confirme o recebimento no painel':'')+(i.prazo?' · prazo '+i.prazo.split('-').reverse().join('/'):'');
      });
      linhas.push(...(r.correios||[]).slice(0,4).map(e=>'• Correios · '+e.numero+(e.nome?' ('+e.nome+')':'')));
      // Entregas lidas nos APPS do celular (Shopee/ML): o que a conta não mostra, a tela do app mostra.
      const mostrar = (linhasApps) => {
        const cab = linhas.length ? ['*Entregas pendentes*', ...linhas] : [];
        const seApps = (linhasApps || []).length ? ['*Nos apps do celular*', ...linhasApps] : [];
        return linhas.length || (linhasApps || []).length
          ? [...cab, ...seApps, 'Casa › Carrinho: detalhes, recebimento e estoque.'].join('\n')
          : 'Nenhuma entrega pendente registrada.';
      };
      if (!appsCompras) return Promise.resolve(mostrar([]));
      return appsCompras.entregas(['shopee', 'mercadoLivre', 'amazon']).then((ls) => {
        const linhasApps = [];
        for (const l of ls) {
          if (l.motivo === 'login') { linhasApps.push('• ' + LOJAS[l.loja].nome + ': o app pediu login — abra o app e entre na conta.'); continue; }
          for (const i of (l.itens || []).slice(0, 5)) linhasApps.push('• ' + LOJAS[l.loja].nome + ' (app) · ' + String(i.nome || '').slice(0, 60) + ' · ' + i.situacao);
        }
        return mostrar(linhasApps);
      }).catch(() => mostrar([]));
    }
    if(origem&&/^(?:otimizar carrinho|economizar no carrinho)$/.test(texto)){
      const r=otimizarCarrinho(origem);
      const comTotal = r.totalEstimado !== null && r.totalEstimado !== undefined;
      return Promise.resolve((!comTotal && !r.somaComparacao) ? 'Não há ofertas equivalentes para comparar agora. Confira as ofertas e o frete no painel.' :
        [(comTotal ? '*Estimativa do carrinho*' : '*Comparação de preço do carrinho* (sem frete em parte)'),
          ...r.escolhas.slice(0,10).map(i=>'• Item '+i.id+' · '+LOJAS[i.loja].nome+' · '+dinheiro(i.total)+(i.parcial?' (sem frete)':'')),
          comTotal ? 'Total estimado '+dinheiro(r.totalEstimado) : 'Soma dos preços achados: '+dinheiro(r.somaComparacao)+' — sem frete, não é o valor do checkout',
          r.faltam.length ? 'Itens sem oferta equivalente: '+r.faltam.length : '',
          r.nota].filter(Boolean).join('\n'));
    }
    const amazon = interpretarAmazon(bruto);
    if (amazon && origem && nav) return (amazon.tipo === 'carrinho' ? amazonCarrinho(amazon.itens, origem) : amazonBarato(amazon.itens, origem, amazon.marcas || null)).catch(() => 'Não consegui falar com a Amazon agora. Nada foi alterado.');
    const termo = interpretarBuscaAoVivo(bruto);
    if (!termo || termo.length < 2 || !origem || !nav) return null;
    const nomeLoja = (k) => LOJAS[k]?.nome || k;
    const pedidas = lojasDoPedido(bruto);
    return buscarAoVivo(termo, origem, pedidas).then((r) => {
      if (!r) return null;
      const rotulo = { consultada: 'consultada', sem_resultado: 'sem resultado', bloqueio: 'bloqueio', indisponivel: 'indisponível', prazo_excedido: 'prazo excedido' };
      const vistas = new Set((r.lojasConsultadas || []).map((s) => s.loja));
      // Loja que ele pediu e a pesquisa não chegou: a resposta diz, em vez de deixar parecer que foi consultada.
      const faltando = (pedidas || []).filter((k) => !vistas.has(k)).map((k) => nomeLoja(k) + ': não consultada');
      const lojas = [...(r.lojasConsultadas || []).map((s) => nomeLoja(s.loja) + ': ' + (rotulo[s.situacao] || s.situacao) + (s.motivo ? ' (' + s.motivo + ')' : '') + (s.quantidade ? ' — ' + s.quantidade + ' oferta(s)' : '')), ...faltando].join('\n');
      const total = (o) => o.preco + (Number.isFinite(o.frete) ? o.frete : 0);
      const ofertas = (r.ofertasAoVivo || []).slice().sort(porFreteGratis).slice(0, 8);
      const comFrete = (o) => (o.frete === 0 ? 'frete grátis' : Number.isFinite(o.frete) ? 'frete ' + dinheiro(o.frete) + ' (total ' + dinheiro(total(o)) + ')' : 'frete a confirmar no anúncio')
        + (o.entrega ? ', ' + o.entrega : '') + (o.freteCondicao ? ' — ' + o.freteCondicao : '');
      const linhas = ofertas.map((o, i) => (i + 1) + '. ' + o.nome + ' — ' + nomeLoja(o.loja) + ' — ' + dinheiro(o.preco)
        + (Number.isFinite(o.unitario) ? ' (' + dinheiro(o.unitario) + '/' + (o.unidade || 'un') + ')' : '')
        + (o.disponivel === false ? ' — indisponível' : '') + '\n   ' + comFrete(o) + '\n' + o.url);
      const dosApps = (r.ofertasApps && r.ofertasApps.length && appsCompras) ? appsCompras.textoPrecos(r.ofertasApps) : '';
      return ['*Pesquisa ao vivo — ' + r.termo + '*', lojas || 'Nenhuma loja consultada.', dosApps,
        linhas.length ? 'Frete grátis primeiro, depois o mais barato (preço + frete, quando a loja mostra):\n' + linhas.join('\n') : 'Nenhuma oferta ao vivo confirmada.',
        r.motivo ? '_' + r.motivo + '_' : '', 'Nada foi comprado.'].filter(Boolean).join('\n');
    }).catch(() => 'Não consegui consultar as lojas ao vivo agora. Tente novamente mais tarde.');
  }

  const mercadoLivre = catalogo ? { estado: catalogo.configLoja.estado, atualizar: catalogo.configLoja.atualizar,
    testar: catalogo.testarConexao } : null;
  // R25: entregas lidas na hora nos apps (Shopee, Mercado Livre) para o "atualiza" do balcão; null sem apps
  const entregasNosApps = () => (appsCompras ? appsCompras.entregas(['shopee', 'mercadoLivre']) : Promise.resolve(null));
  // Sem o site: busca, preço e carrinho viram busca nos apps; o resto responde com uma frase simples.
  const origemDoLink = (origem) => (String(origem || '').startsWith('painel:') ? 'painel' : 'whatsapp');
  async function nosApps(termos, { origem, carrinho = false, lojas = null, origemLink = null, estruturado = false } = {}) {
    if (typeof procurarNosApps !== 'function') return carrinho ? 'Não ponho no carrinho por enquanto, e a busca nos apps do celular não está disponível agora.' : 'A busca nos apps do celular não está disponível agora.';
    const r = await procurarNosApps(termos, { origem: origemLink || origemDoLink(origem), carrinho, lojas: lojas || ['amazon', 'mercadoLivre', 'shopee'], ...(estruturado ? { estruturado: true } : {}) });
    return r || 'Não consegui procurar nos apps agora.';
  }
  // "2l de leite" → "leite 2 L": o mesmo jeito de escrever da busca de preço nos apps
  const termosDoPedido = (itens) => itens.map((i) => { const t = separarQtd(i).termo; return require('./apps-casa').pedidoDePreco('quanto custa ' + t) || t; }).filter(Boolean).slice(0, 8);
  const FRASE_SEM_SITE = 'Por enquanto a Ponte não mexe no carrinho das lojas. Use o link salvo.';
  const semSite = (fn, resposta = () => ({ ok: false, situacao: 'sem_site', texto: FRASE_SEM_SITE })) => (siteDasLojas ? fn : async (...a) => resposta(...a));
  const comandoAoVivoSite = comandoAoVivo;
  function comandoAoVivoApps(t, bruto = t, origem = null) {
    if (siteDasLojas) return comandoAoVivoSite(t, bruto, origem);
    const amazon = interpretarAmazon(bruto);
    if (amazon && origem) {
      const carrinho = amazon.tipo === 'carrinho';
      return nosApps(termosDoPedido(amazon.itens), { origem, carrinho, lojas: lojasDoPedido(bruto) })
        .catch(() => 'Não consegui procurar nos apps agora.' + (carrinho ? ' Não ponho no carrinho por enquanto.' : ''));
    }
    const termo = interpretarBuscaAoVivo(bruto);
    if (termo && termo.length >= 2 && origem) return nosApps([termo], { origem, lojas: lojasDoPedido(bruto) }).catch(() => 'Não consegui procurar nos apps agora.');
    return comandoAoVivoSite(t, bruto, origem);
  }
  async function amazonDaFotoApps(m, legenda, origem, autorizado = () => true) {
    if (siteDasLojas) return amazonDaFoto(m, legenda, origem, autorizado);
    if (!mercado?.lerFoto) return 'A leitura de foto de produto não está disponível agora.';
    const info = await mercado.lerFoto(m, legenda);
    if (!autorizado()) return null;
    if (!info || info.ehProduto === false || !String(info.produto || '').trim()) return '🛒 Não consegui reconhecer o produto nessa foto. Tente de perto, mostrando a embalagem inteira.';
    const l = normalizar(legenda);
    const semMarca = /parecid|semelhante|similar|qualquer marca|sem marca|outras? marcas?/.test(l);
    const medida = Number(info.quantidade) > 0 && info.unidade ? String(info.quantidade).replace('.', ',') + String(info.unidade).toLowerCase().replace(/^litros?$/, 'l') : '';
    const termo = limpar([info.produto, semMarca ? '' : info.marca, medida].filter(Boolean).join(' '), 80);
    const carrinho = /carrinho|\b(?:poe|pon|coloca|bota|adiciona|inclui|joga)\b/.test(l);
    const r = await nosApps([termo], { origem, carrinho, lojas: lojasDoPedido(legenda), origemLink: 'foto' }).catch(() => 'Não consegui procurar nos apps agora.');
    return 'Vi na foto: ' + termo + (semMarca ? ' (qualquer marca)' : '') + '.\n' + r;
  }
  async function buscarAoVivoApps(q, origem, lojas = null) {
    if (siteDasLojas) return buscarAoVivo(q, origem, lojas);
    const local = buscar(q);
    if (!local) return null;
    const resultado = await nosApps([local.termo], { origem, lojas, estruturado: true }).catch(() => 'Não consegui procurar nos apps agora.');
    const textoApps = typeof resultado === 'string' ? resultado : (resultado?.texto || 'Não consegui procurar nos apps agora.');
    const appsResultado = resultado && typeof resultado === 'object' ? { itens: Array.isArray(resultado.itens) ? resultado.itens : [], salvos: resultado.salvos || 0 } : null;
    return { ...local, ofertasAoVivo: [], lojasConsultadas: [], ofertasApps: [], textoApps, appsResultado, pelosApps: true, otimizacaoCarrinho: otimizarCarrinho(origem) };
  }

  return { siteDasLojas: () => !!siteDasLojas, FRASE_SEM_SITE, entregasNosApps, amazonPrecos: semSite(amazonPrecos, () => null), tocarEscolha, amazonDaFoto: amazonDaFotoApps, amazonBarato: semSite(amazonBarato, () => FRASE_SEM_SITE), amazonCarrinho: semSite(amazonCarrinho, () => FRASE_SEM_SITE), carrinho, carrinhosUnidos, itensACaminho, sincronizarRastreios, unificarEntregas, preverConsumo, economia, buscar, buscarAoVivo: buscarAoVivoApps, verificarRevisao: semSite(verificarRevisao), inspecionarCarrinho: semSite(inspecionarCarrinho), planejarSincronizacao: semSite(planejarSincronizacao), sincronizarCarrinho: semSite(sincronizarCarrinho), reconciliarCarrinhoExterno: semSite(reconciliarCarrinhoExterno), planejarEdicaoExterna: semSite(planejarEdicaoExterna), executarEdicaoExterna: semSite(executarEdicaoExterna), prepararCheckoutConferido: semSite(prepararCheckoutConferido), consultarCondicoesExternas: semSite(consultarCondicoesExternas), consultarCuponsExternos: semSite(consultarCuponsExternos), planejarCupom: semSite(planejarCupom), executarCupom: semSite(executarCupom), compararCestaExterna: semSite(compararCestaExterna), resumoPosCompra, avisarEntregas, registrarHistoricoMonitorado, otimizarCarrinho, mercadoLivre, conferirOferta, conferirOfertaAoVivo: semSite(conferirOfertaAoVivo), cotarFrete, consultarPedidoNaLoja, acompanharPedidosNaLoja: semSite(acompanharPedidosNaLoja, () => []), reconciliar, acao, comando, comandoAoVivo: comandoAoVivoApps, capacidades, sugerirPedidos, verificarSessao: semSite(verificarSessao, (loja) => ({ loja, estado: 'desligado', texto: FRASE_SEM_SITE })), rotinaSessoes: semSite(rotinaSessoes, () => []) };
}

module.exports = { criarCompras, interpretarBuscaAoVivo, lojasDoPedido, interpretarAmazon, itensDoPedido, unificarMedidas };
