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

function extrairOfertas(html, urlPagina = null) {
  const doJsonLd = blocosJsonLd(html).flatMap((b) => produtos(b)).map((p) => ofertaDe(p, urlPagina)).filter((o) => o.titulo);
  if (doJsonLd.length) return doJsonLd.slice(0, 40);
  const moeda=meta(html,'product:price:currency')||meta(html,'og:price:currency');
  const preco = moeda&&moeda.toUpperCase()!=='BRL'?null:centavos(meta(html, 'product:price:amount') || meta(html, 'og:price:amount'));
  const titulo = texto(meta(html, 'og:title') || '');
  return titulo && preco ? [{ titulo, marca: null, gtin: null, sku: null, preco, vendedor: null, disponivel: null, link: urlPagina, reputacao: null }] : [];
}

module.exports = { extrairOfertas, centavos };
