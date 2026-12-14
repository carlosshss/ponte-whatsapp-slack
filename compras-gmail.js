'use strict';

const { createHash } = require('node:crypto');

const FONTES = [
  { loja: 'amazon', dominio: 'amazon.com.br', pedido: /\b(\d{3}-\d{7}-\d{7})\b/i },
  { loja: 'mercadoLivre', dominio: 'mercadolivre.com.br', pedido: /\b(?:pedido|compra)\s*(?:n[º°.]?\s*|#\s*)?(\d{8,20})\b/i },
  { loja: 'shopee', dominio: 'shopee.com.br', pedido: /\bpedido\s*(?:n[º°.]?\s*|#\s*)?(\d[a-z\d]{9,23})\b/i },
];

function sugestaoDe(m) {
  const cabecalhos = Array.isArray(m?.payload?.headers) ? m.payload.headers : [];
  const ler = (nome) => String(cabecalhos.find((h) => String(h.name).toLowerCase() === nome)?.value || '');
  const dominio = ler('from').match(/@([a-z\d.-]+)>?\s*$/i)?.[1]?.toLowerCase();
  const fonte = dominio && FONTES.find((f) => dominio === f.dominio || dominio.endsWith('.' + f.dominio));
  if (!fonte) return null;
  const auth = ler('authentication-results');
  const primeiro = auth.trimStart().split(';')[0].trim();
  const dmarc = auth.match(/\bdmarc=pass\b[^;]+\bheader\.from=(["']?)([a-z\d.-]+)\1\b/i)?.[2]?.toLowerCase();
  if (primeiro !== 'mx.google.com' || dmarc !== dominio) return null;
  const numero = ler('subject').match(fonte.pedido)?.[1]?.toUpperCase();
  if (!numero) return null;
  const em = Number(m.internalDate);
  return {
    id: createHash('sha256').update(JSON.stringify([fonte.loja, numero])).digest('hex').slice(0, 20),
    loja: fonte.loja, numero, em: Number.isSafeInteger(em) && em > 0 ? em : null,
  };
}

function criarSugestoesPedidos({ google, jaRegistrado, agora = Date.now }) {
  let cache = { em: 0, itens: [] }, lendo = null;
  async function listar() {
    if (!google.configurado()) { cache={em:0,itens:[]}; throw new Error('Gmail ainda não foi autorizado.'); }
    if (cache.em + 60000 > agora()) return cache.itens.filter((i) => !jaRegistrado(i.loja, i.numero));
    if (!lendo) lendo = google.metadadosPedidos(FONTES.map((f) => f.dominio)).then((mensagens) => {
      if (!google.configurado()) { cache={em:0,itens:[]}; throw new Error('A autorização do Gmail foi removida.'); }
      const unicos = new Map();
      for (const m of mensagens) {
        const i = sugestaoDe(m);
        if (i && !unicos.has(i.id)) unicos.set(i.id, i);
      }
      cache = { em: agora(), itens: [...unicos.values()].sort((a, b) => (b.em || 0) - (a.em || 0)) };
    }).finally(() => { lendo = null; });
    await lendo;
    return cache.itens.filter((i) => !jaRegistrado(i.loja, i.numero));
  }
  function selecionar(id) {
    if (!google.configurado() || cache.em + 15 * 60000 <= agora()) return null;
    return cache.itens.find((i) => i.id === id && !jaRegistrado(i.loja, i.numero)) || null;
  }
  return { listar, selecionar };
}

module.exports = { criarSugestoesPedidos };
