'use strict';
/**
 * C03/C04: identifica o anúncio e normaliza quantidade e preço por unidade, sempre em código.
 * O que não dá para saber com segurança volta como null: desconhecido nunca vira zero.
 * Valores em centavos (inteiros).
 */

/** Identificador do anúncio na loja, a partir da URL. */
function idExterno(link) {
  let url;
  try { url = new URL(link); } catch { return null; }
  if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
  const host = url.hostname.replace(/^www\./, '');
  const caminho = url.pathname;
  if (/(^|\.)mercadolivre\.com\.br$/.test(host)) {
    const m = caminho.match(/MLB-?(\d{6,})/i);
    return m ? { loja: 'mercadoLivre', tipo: 'MLB', id: 'MLB' + m[1] } : null;
  }
  if (/(^|\.)amazon\.com\.br$/.test(host)) {
    const m = caminho.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i);
    return m ? { loja: 'amazon', tipo: 'ASIN', id: m[1].toUpperCase() } : null;
  }
  if (/(^|\.)shopee\.com\.br$/.test(host)) {
    const m = caminho.match(/-i\.(\d+)\.(\d+)/) || caminho.match(/^\/product\/(\d+)\/(\d+)/);
    return m ? { loja: 'shopee', tipo: 'SHOPEE', id: m[1] + '.' + m[2] } : null;
  }
  return null;
}

/** GTIN/EAN (8, 12, 13 ou 14 dígitos) com o dígito verificador do GS1. */
function gtinValido(valor) {
  const d = String(valor ?? '').trim();
  if (!/^\d+$/.test(d) || ![8, 12, 13, 14].includes(d.length)) return false;
  if (/^0+$/.test(d)) return false;
  let soma = 0;
  for (let i = d.length - 2, peso = 3; i >= 0; i--, peso = peso === 3 ? 1 : 3) soma += Number(d[i]) * peso;
  return (10 - (soma % 10)) % 10 === Number(d[d.length - 1]);
}

const numero = (s) => Number(String(s).replace(',', '.'));

function paraBase(qtd, unidade) {
  const u = String(unidade).toLowerCase();
  if (u === 'kg') return { valor: qtd, base: 'kg' };
  if (u === 'g') return { valor: qtd / 1000, base: 'kg' };
  if (u === 'l' || u === 'lt' || u === 'litro' || u === 'litros') return { valor: qtd, base: 'L' };
  if (u === 'ml') return { valor: qtd / 1000, base: 'L' };
  return { valor: qtd, base: 'un' };
}

const UN = '(kg|g|ml|l|lt|litros?|un|unidades?|uni)';
/**
 * Lê a quantidade total do título ("3 x 500 ml", "Kit 2 de 1,5 kg", "500g c/ 4", "12 unidades").
 * Devolve { quantidade, base } (base: kg, L ou un) ou null quando o título é ambíguo.
 */
function lerQuantidade(titulo) {
  const t = String(titulo ?? '').toLowerCase().replace(/\s+/g, ' ');
  const candidatos = [];
  let m;
  const mult = new RegExp('(\\d{1,3})\\s*[x×]\\s*(\\d+(?:[.,]\\d+)?)\\s*' + UN + '\\b', 'g');
  while ((m = mult.exec(t))) candidatos.push(multiplicar(numero(m[1]), numero(m[2]), m[3]));
  const comPack = new RegExp('(\\d+(?:[.,]\\d+)?)\\s*' + UN + '\\b[^\\d]{0,12}(?:c/|com|kit|pack|cx\\.?|caixa com)\\s*(\\d{1,3})\\b', 'g');
  while ((m = comPack.exec(t))) candidatos.push(multiplicar(numero(m[3]), numero(m[1]), m[2]));
  const kit = new RegExp('(?:kit|pack|combo|caixa)\\s*(?:com|c/|de)?\\s*(\\d{1,3})\\s*(?:x|un|unidades?|uni)?\\s*(?:de\\s*)?(\\d+(?:[.,]\\d+)?)\\s*' + UN + '\\b', 'g');
  while ((m = kit.exec(t))) candidatos.push(multiplicar(numero(m[1]), numero(m[2]), m[3]));
  if (!candidatos.length) {
    const simples = new RegExp('(\\d+(?:[.,]\\d+)?)\\s*' + UN + '\\b', 'g');
    const achados = [];
    while ((m = simples.exec(t))) achados.push(paraBase(numero(m[1]), m[2]));
    // dois tamanhos diferentes sem multiplicador = título ambíguo
    const distintos = new Set(achados.map((a) => a.base + ':' + a.valor));
    if (distintos.size === 1) candidatos.push(achados[0]);
  }
  const validos = candidatos.filter((c) => c && Number.isFinite(c.valor) && c.valor > 0);
  const unicos = new Set(validos.map((c) => c.base + ':' + Math.round(c.valor * 1e6)));
  if (unicos.size !== 1) return null;
  return { quantidade: validos[0].valor, base: validos[0].base };
}
function multiplicar(vezes, tamanho, unidade) {
  if (!(vezes >= 1) || !(tamanho > 0)) return null;
  const b = paraBase(tamanho, unidade);
  return { valor: b.valor * vezes, base: b.base };
}

/** Preço por kg, L ou unidade em centavos (arredondado). null se faltar preço ou quantidade. */
function precoPorUnidade(precoCentavos, q) {
  if (!Number.isSafeInteger(precoCentavos) || precoCentavos <= 0 || !q || !(q.quantidade > 0)) return null;
  return Math.round(precoCentavos / q.quantidade);
}

/** Registro único de uma oferta, com tudo que se sabe e o que não se sabe. */
function normalizarOferta(bruta, agora = Date.now()) {
  const id = idExterno(bruta.link || bruta.url);
  const preco = Number.isSafeInteger(bruta.preco) && bruta.preco > 0 ? bruta.preco : null;
  const q = lerQuantidade(bruta.titulo);
  const gtin = gtinValido(bruta.gtin) ? String(bruta.gtin).trim() : null;
  const frete = Number.isSafeInteger(bruta.frete) && bruta.frete >= 0 ? bruta.frete : null;
  return {
    loja: id?.loja || bruta.loja || null,
    idExterno: id ? { tipo: id.tipo, id: id.id } : null,
    gtin, variante: typeof bruta.sku==='string' && bruta.sku.trim() ? bruta.sku.trim().slice(0,60) : null, titulo: String(bruta.titulo ?? '').slice(0, 200), marca: bruta.marca ? String(bruta.marca).slice(0, 60) : null,
    vendedor: bruta.vendedor ? String(bruta.vendedor).slice(0, 80) : null,
    reputacao: Number.isFinite(bruta.reputacao) ? bruta.reputacao : null,
    link: bruta.link || bruta.url || null, preco, frete,
    entrega: bruta.entrega ? String(bruta.entrega).slice(0, 60) : null, freteCondicao: bruta.freteCondicao ? String(bruta.freteCondicao).slice(0, 60) : null,
    prazoDias: Number.isInteger(bruta.prazoDias) && bruta.prazoDias >= 0 ? bruta.prazoDias : null,
    quantidade: q?.quantidade ?? null, base: q?.base ?? null,
    precoUnitario: precoPorUnidade(preco, q), similar: !!bruta.similar,
    fonte: bruta.fonte || 'navegador', lidoEm: Number.isFinite(bruta.lidoEm) ? bruta.lidoEm : agora,
  };
}

module.exports = { idExterno, gtinValido, lerQuantidade, precoPorUnidade, normalizarOferta, paraBase };
