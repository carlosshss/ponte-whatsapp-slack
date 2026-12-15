'use strict';
/**
 * C01/C18: o que a Ponte sabe de cada loja para trabalhar pelo navegador.
 * Hosts permitidos (qualquer navegação fora deles é bloqueada, inclusive redirecionamentos), página de busca e
 * os sinais de que a loja pediu login, CAPTCHA ou verificação em duas etapas.
 *
 * Os seletores de carrinho/checkout NÃO foram homologados em contas reais (este ambiente não alcança as lojas):
 * cada passo registra `homologado: false` até o dono validar no S20. Mudou o site, o passo falha com erro claro.
 */

const LOJAS = {
  mercadoLivre: {
    pedidos: 'https://www.mercadolivre.com.br/compras/lista',
    pedidosHomologados: false,
    freteHomologado: false,
    cuponsHomologados: false,
    condicoesHomologadas: false,
    // Preencher somente com seletores confirmados e evidência da loja correspondente.
    nome: 'Mercado Livre',
    hosts: [/(^|\.)mercadolivre\.com\.br$/, /(^|\.)mercadolibre\.com$/, /(^|\.)mlstatic\.com$/],
    busca: (q) => 'https://lista.mercadolivre.com.br/' + encodeURIComponent(q.trim().replace(/\s+/g, '-')),
    carrinho: 'https://www.mercadolivre.com.br/gz/cart/v2',
    verificar: 'https://www.mercadolivre.com.br/',
    login: /\/(?:login|jms\/mlb\/lgz)/i,
    passos: {
      adicionar: ['button[data-testid="add-to-cart"]', 'button.andes-button--loud:has(span)'],
      qtd: 'select[name="quantity"], input[name="quantity"]',
      itensCarrinho: '.cl-item-card',
      continuarCompra: 'button[data-testid="continue-to-checkout"]',
    },
    homologado: false,
  },
  amazon: {
    pedidos: 'https://www.amazon.com.br/gp/your-account/order-history',
    pedidosHomologados: false,
    freteHomologado: false,
    cuponsHomologados: false,
    condicoesHomologadas: false,
    // Preencher somente com seletores confirmados e evidência da loja correspondente.
    nome: 'Amazon Brasil',
    hosts: [/(^|\.)amazon\.com\.br$/, /(^|\.)media-amazon\.com$/, /(^|\.)ssl-images-amazon\.com$/],
    busca: (q) => 'https://www.amazon.com.br/s?k=' + encodeURIComponent(q.trim()),
    carrinho: 'https://www.amazon.com.br/gp/cart/view.html',
    verificar: 'https://www.amazon.com.br/gp/css/homepage.html',
    login: /\/ap\/signin|\/ax\/claim|\/ap\/mfa/i,
    passos: {
      adicionar: ['input#add-to-cart-button[value="Adicionar ao carrinho"]', '#add-to-cart-button'],
      qtd: '#quantity',
      itensCarrinho: '.sc-list-item, [data-name="Active Items"] .sc-list-item',
      continuarCompra: 'input[name="proceedToRetailCheckout"]',
    },
    homologado: false,
  },
  shopee: {
    pedidos: 'https://shopee.com.br/user/purchase/',
    pedidosHomologados: false,
    freteHomologado: false,
    cuponsHomologados: false,
    condicoesHomologadas: false,
    // Preencher somente com seletores confirmados e evidência da loja correspondente.
    nome: 'Shopee',
    hosts: [/(^|\.)shopee\.com\.br$/, /(^|\.)shopeemobile\.com$/, /(^|\.)susercontent\.com$/],
    busca: (q) => 'https://shopee.com.br/search?keyword=' + encodeURIComponent(q.trim()),
    carrinho: 'https://shopee.com.br/cart',
    verificar: 'https://shopee.com.br/',
    login: /\/buyer\/login|\/user\/login/i,
    passos: {
      adicionar: ['button:has(img[alt="icon-add-to-cart"])'],
      qtd: 'input[role="spinbutton"]',
      itensCarrinho: '[role="listitem"]:has(input[role="spinbutton"])',
      continuarCompra: 'button.shopee-button-solid--primary',
    },
    homologado: false,
  },
};

// Apenas este arquivo versionado alimenta a configuração operacional. Modelos
// locais e diagnósticos nunca habilitam funcionalidades por conta própria.
const {configurarRevisado}=require('./perfis-p3');
const perfisRevisados=require('./perfis-revisados.js');
for(const loja of Object.keys(LOJAS))LOJAS[loja]=configurarRevisado(loja,LOJAS[loja],perfisRevisados[loja]);

/** A navegação pode ir para esta URL? HTTPS, sem porta nem credenciais, host da própria loja. */
function urlPermitida(loja, link, { hostsExtras = [] } = {}) {
  const cfg = Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
  if (!cfg) return false;
  try {
    const u = new URL(link);
    if (u.protocol === 'about:' || u.protocol === 'data:' || u.protocol === 'blob:') return true; // recursos internos da página
    const extra = hostsExtras.includes(u.host);
    if (u.username || u.password || (!extra && (u.protocol !== 'https:' || u.port))) return false;
    return extra || cfg.hosts.some((h) => h.test(u.hostname));
  } catch { return false; }
}

const SINAIS = {
  captcha: /captcha|robot check|digite os caracteres|verifique que voc[eê] n[aã]o [eé] um rob[oô]|are you a human|prove you're not a robot|verifica[cç][aã]o falhou/i,
  mfa: /c[oó]digo de verifica[cç][aã]o|verifica[cç][aã]o em duas etapas|two-step|one-time password|enviamos um c[oó]digo/i,
};

/** Identifica uma página que pede algo ao dono. A Ponte não tenta resolver nenhuma delas. */
function detectarBloqueio(loja, url, html) {
  const cfg = LOJAS[loja];
  if (/\/verify\/(?:captcha|traffic)|\/captcha(?:[\/?#]|$)|web-risk-verification/i.test(String(url || ''))) return { tipo: 'captcha' };
  // O HTML do Shopee traz chaves de assets como "pcmall-captcha" em <script>: isso não é desafio.
  const texto = String(html || '').slice(0, 200000).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  if (SINAIS.captcha.test(texto)) return { tipo: 'captcha' };
  if (cfg?.login.test(String(url || ''))) return { tipo: SINAIS.mfa.test(texto) ? 'mfa' : 'login' };
  if (SINAIS.mfa.test(texto) && /(?:senha|password|c[oó]digo)/i.test(texto) && /<input/i.test(texto)) return { tipo: 'mfa' };
  return null;
}

module.exports = { LOJAS, urlPermitida, detectarBloqueio };
