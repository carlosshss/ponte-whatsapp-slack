'use strict';
/**
 * Lê ofertas do HTML de uma página de produto ou de listagem sem depender dos seletores visuais da loja:
 * usa os dados estruturados (JSON-LD schema.org) e, na falta deles, as meta tags de produto.
 * O conteúdo da página é só dado: nenhum texto daqui vira instrução (C18).
 */

const centavos = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) : Number(v);
  return Number.isFinite(n) && n > 0 && n < 1e7 ? Math.round(n * 100) : null;
};
const texto = (v, max = 200) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

function blocosJsonLd(html) {
  const saida = [];
  for (const m of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { saida.push(JSON.parse(m[1])); } catch { /* bloco quebrado: ignora */ }
  }
  return saida;
}

function produtos(no, acc = []) {
  if (Array.isArray(no)) { no.forEach((n) => produtos(n, acc)); return acc; }
  if (!no || typeof no !== 'object') return acc;
  const tipo = [].concat(no['@type'] || []);
  if (tipo.includes('Product')) acc.push(no);
  if (no['@graph']) produtos(no['@graph'], acc);
  if (tipo.includes('ItemList') && no.itemListElement) {
    produtos(no.itemListElement.map((e) => e.item || e), acc);
  }
  return acc;
}

function ofertaDe(p, urlPagina) {
  const ofertas = [].concat(p.offers || []).flatMap((o) => (o && o.offers ? [].concat(o.offers) : [o])).filter(Boolean);
  const o = ofertas.find((x) => centavos(x.price ?? x.lowPrice) !== null) || ofertas[0] || {};
  const moeda=typeof o.priceCurrency==='string'?o.priceCurrency.toUpperCase():null;
  const preco = moeda&&moeda!=='BRL'?null:centavos(o.price ?? o.lowPrice);
  const disponibilidade=String(o.availability||'');
  const disponivel = /(?:^|\/)InStock$/i.test(disponibilidade)?true:/(?:^|\/)(?:OutOfStock|SoldOut|Discontinued)$/i.test(disponibilidade)?false:null;
  return {
    titulo: texto(p.name), marca: texto(typeof p.brand === 'object' ? p.brand?.name : p.brand, 60) || null,
    gtin: texto(p.gtin13 || p.gtin14 || p.gtin12 || p.gtin8 || p.gtin || '', 14) || null,
    sku: texto(p.sku || p.mpn || '', 60) || null,
    preco, vendedor: texto(typeof o.seller === 'object' ? o.seller?.name : o.seller, 80) || null,
    disponivel, link: texto(o.url || p.url || urlPagina || '', 500) || null,
    reputacao: Number.isFinite(Number(p.aggregateRating?.ratingValue)) ? Number(p.aggregateRating.ratingValue) : null,
  };
}

function meta(html, nome) {
  const m = String(html).match(new RegExp('<meta[^>]+(?:property|name)=["\']' + nome + '["\'][^>]+content=["\']([^"\']*)["\']', 'i'))
    || String(html).match(new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']' + nome + '["\']', 'i'));
  return m ? m[1] : null;
}

// Amazon Brasil não expõe mais JSON-LD nas listas de busca (verificado na sessão autenticada do S20 em 14/12/2026).
// O fallback lê o DOM dos blocos de resultado; só devolve o que está escrito na página, nunca preço presumido.
const entidadesHtml = (s) => String(s ?? '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#0*39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const semTags = (s) => entidadesHtml(String(s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const precoBrl = (s) => {
  const limpo = entidadesHtml(s).replace(/\s/g, '').replace(/^R\$/, '');
  const m = limpo.match(/^(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})$/);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, '')) * 100 + Number(m[2]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
function primeiroPreco(html) {
  for (const m of String(html).matchAll(/<span[^>]*class=["'][^"']*offscreen[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)) {
    const p = precoBrl(m[1]); if (p !== null) return p;
  }
  return null;
}
/** Entrega mostrada no cartão da busca da Amazon (para o endereço da conta): valor, prazo e condição. Sem certeza, não inventa. */
function amazonEntrega(bloco) {
  const i = bloco.indexOf('udm-primary-delivery-message');
  if (i < 0) return { frete: null, entrega: null, freteCondicao: null };
  const texto = semTags(bloco.slice(bloco.indexOf('>', i) + 1, i + 900)).replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ');
  const m = texto.match(/Entrega\s+(GR[ÁA]TIS|R\$\s*[\d.]+(?:,\d{2})?)\s*:?\s*([^<]{0,60}?de\s+[a-zç]{3}\.(?:,?\s*\d{4})?(?:\s*-\s*\d{1,2}\s+de\s+[a-zç]{3}\.(?:,?\s*\d{4})?)?)?/i);
  if (!m) return { frete: null, entrega: null, freteCondicao: null };
  const condicao = (texto.match(/no seu primeiro pedido|em pedidos acima de R\$\s*[\d.,]+/i) || [])[0] || null;
  const valor = /^gr/i.test(m[1]) ? 0 : Math.round(Number(m[1].replace(/[^\d,]/g, '').replace(',', '.')) * 100);
  // "grátis acima de X" depende do total do pedido: mostra a condição, mas não conta como frete zero
  const depende = condicao && /acima/i.test(condicao);
  return { frete: depende || !Number.isSafeInteger(valor) ? null : valor, entrega: m[2] ? m[2].trim() : null, freteCondicao: condicao };
}
/** Blocos s-search-result da busca da Amazon: título, preço e ASIN viram oferta padrão. */
function amazonBuscaDom(html, urlPagina) {
  const aberturas = [...String(html).matchAll(/<div\b[^>]*\bdata-component-type=["']s-search-result["'][^>]*>/gi)];
  const saida = [];
  for (let i = 0; i < aberturas.length; i++) {
    const abertura = aberturas[i], bloco = String(html).slice(abertura.index, i + 1 < aberturas.length ? aberturas[i + 1].index : undefined);
    const asin = (abertura[0].match(/\bdata-asin=["']([A-Z0-9]{10})["']/i) || [])[1];
    const h2 = bloco.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const titulo = semTags(h2 ? h2[1] : '').slice(0, 200);
    if (!asin || !titulo) continue;
    const nota = bloco.match(/([0-9]+,[0-9]+)\s+de\s+5\s+estrelas/i);
    saida.push({
      titulo, marca: null, gtin: null, sku: null, preco: primeiroPreco(bloco), vendedor: null,
      disponivel: null, link: 'https://www.amazon.com.br/dp/' + asin.toUpperCase(),
      reputacao: nota ? Number(nota[1].replace(',', '.')) : null,
      ...amazonEntrega(bloco),
    });
  }
  return saida;
}
/** Página de anúncio sem JSON-LD: título e preço principal saem só dos contêineres oficiais da página. */
function amazonProdutoDom(html, urlPagina) {
  const t = String(html).match(/<span[^>]*\bid=["']productTitle["'][^>]*>([\s\S]*?)<\/span>/i);
  const titulo = semTags(t ? t[1] : '').slice(0, 200);
  if (!titulo) return [];
  let preco = null;
  for (const chave of ['corePriceDisplay_desktop_feature_div', 'corePrice_feature_div', 'price_inside_buybox', 'priceblock_ourprice']) {
    const i = String(html).indexOf(chave);
    if (i >= 0) { preco = primeiroPreco(String(html).slice(i, i + 40000)); if (preco !== null) break; }
  }
  const avail = String(html).match(/\bid=["']availability["'][^>]*>([\s\S]{0,4000})/i);
  const textoDisp = semTags(avail ? avail[1] : '').toLowerCase();
  const disponivel = /em estoque/.test(textoDisp) ? true : /indispon[ií]vel/.test(textoDisp) ? false : null;
  const acr = String(html).match(/id=["']acrPopover["'][\s\S]{0,600}?title=["']([0-9]+,[0-9]+)\s+de\s+5\s+estrelas/i);
  const nota = acr ? acr[1] : null;
  return [{ titulo, marca: null, gtin: null, sku: null, preco, vendedor: null, disponivel,
    link: urlPagina || null, reputacao: nota ? Number(nota.replace(',', '.')) : null }];
}

/** Cartões de resultado da Shopee (HTML do Chrome normal): o JSON-LD da busca é só ItemList sem preço. */
function shopeeBuscaDom(html, urlPagina) {
  const s = String(html || '');
  const aberturas = [...s.matchAll(/<a\b[^>]*href="[^"]*-i\.\d+\.\d+[^"]*"[^>]*>/gi)].slice(0, 120);
  const vistos = new Set(), saida = [];
  for (let i = 0; i < aberturas.length; i++) {
    const tag = aberturas[i][0], inicio = aberturas[i].index;
    const fim = Math.min(s.length, i + 1 < aberturas.length ? aberturas[i + 1].index : inicio + 6000);
    const bloco = s.slice(inicio, fim);
    const brutoHref = (tag.match(/\bhref="([^"]+)"/i) || [])[1];
    if (!brutoHref) continue;
    let link;
    try { link = new URL(entidadesHtml(brutoHref), urlPagina || 'https://shopee.com.br').href; } catch { continue; }
    if (!/-i\.\d+\.\d+/.test(link)) continue;
    const chave = link.split('?')[0];
    if (vistos.has(chave)) continue;
    let titulo = semTags((tag.match(/\baria-label="(?:View product:\s*)?([^"]*)"/i) || [])[1] || '');
    if (!titulo) {
      try { const p = new URL(link).pathname.split('/').filter(Boolean).pop() || ''; titulo = semTags(decodeURIComponent(p).replace(/-i\.\d+\.\d+.*$/i, '').replace(/-/g, ' ')).slice(0, 200); } catch { /* sem titulo */ }
    }
    if (!titulo) continue;
    const visivel = semTags(bloco);
    const pm = visivel.match(/R\$\s*(\d{1,3}(?:\.\d{3})*|\d+),\s*(\d{2})/);
    const preco = pm ? Number(pm[1].replace(/\./g, '')) * 100 + Number(pm[2]) : null;
    vistos.add(chave);
    saida.push({ titulo, marca: null, gtin: null, sku: null, preco, vendedor: null, disponivel: null, link, reputacao: null });
  }
  return saida;
}

function extrairOfertas(html, urlPagina = null) {
  const doJsonLd = blocosJsonLd(html).flatMap((b) => produtos(b)).map((p) => ofertaDe(p, urlPagina)).filter((o) => o.titulo);
  if (doJsonLd.length) return doJsonLd.slice(0, 40);
  const moeda=meta(html,'product:price:currency')||meta(html,'og:price:currency');
  const preco = moeda&&moeda.toUpperCase()!=='BRL'?null:centavos(meta(html, 'product:price:amount') || meta(html, 'og:price:amount'));
  const titulo = texto(meta(html, 'og:title') || '');
  if (titulo && preco) return [{ titulo, marca: null, gtin: null, sku: null, preco, vendedor: null, disponivel: null, link: urlPagina, reputacao: null }];
  const shopee = shopeeBuscaDom(html, urlPagina);
  if (shopee.length) return shopee.slice(0, 40);
  const busca = amazonBuscaDom(html, urlPagina);
  if (busca.length) return busca.slice(0, 40);
  return amazonProdutoDom(html, urlPagina);
}

module.exports = { extrairOfertas, centavos };