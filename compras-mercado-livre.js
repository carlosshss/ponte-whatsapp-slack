'use strict';

const { lerSegredos } = require('./cripto');

const VALIDADE = 5 * 60000;
const DOMINIO = 'https://api.mercadolibre.com';
const itemDoAnuncio = (link) => {
  try {
    const url = new URL(link);
    if (url.origin !== 'https://produto.mercadolivre.com.br') return null;
    return url.pathname.match(/^\/MLB-?(\d+)(?:[-_/]|$)/i)?.[1] || null;
  } catch { return null; }
};

function criarCatalogoMercadoLivre({ base, agora = Date.now }) {
  const cache = new Map();
  const emCurso = new Map();
  const token = () => {
    try { return String(lerSegredos(base)?.mercadoLivre?.accessToken || '').trim(); }
    catch { return ''; }
  };
  const itemDe = (oferta) => oferta?.loja === 'mercadoLivre' ? itemDoAnuncio(oferta.url) : null;

  async function ler(item, acesso) {
    const resposta = await fetch(DOMINIO + '/items/MLB' + item, {
      headers: { authorization: 'Bearer ' + acesso, accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(7000),
    });
    if (!resposta.ok) throw new Error('O Mercado Livre não confirmou o anúncio por API.');
    const j = await resposta.json();
    if (j.id !== 'MLB' + item || j.currency_id !== 'BRL' || !Number.isFinite(j.price) || j.price <= 0) {
      throw new Error('O Mercado Livre não retornou um preço em reais para este anúncio.');
    }
    const dados = {
      preco: Math.round(j.price * 100), situacao: ['active', 'paused', 'closed', 'under_review', 'inactive'].includes(j.status) ? j.status : null,
      leitura: agora(), fonte: 'Catálogo do Mercado Livre',
    };
    cache.set(item, dados);
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return dados;
  }

  async function conferir(oferta) {
    const item = itemDe(oferta), acesso = token();
    if (!item || !acesso) throw new Error('Consulta indisponível para este anúncio.');
    const salvo = cache.get(item);
    if (salvo && salvo.leitura + VALIDADE > agora()) return salvo;
    if (emCurso.has(item)) return emCurso.get(item);
    if (emCurso.size >= 3) throw new Error('Há outras consultas em andamento. Tente novamente.');
    const consulta = ler(item, acesso).finally(() => emCurso.delete(item));
    emCurso.set(item, consulta);
    return consulta;
  }

  return { habilitado: () => !!token(), aceita: (oferta) => !!itemDe(oferta), conferir };
}

module.exports = { criarCatalogoMercadoLivre };
