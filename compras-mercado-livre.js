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

  async function consultar(caminho, acesso) {
    const resposta = await fetch(DOMINIO + caminho, {
      headers: { authorization: 'Bearer ' + acesso, accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(7000),
    });
    if (!resposta.ok) throw new Error('O Mercado Livre não confirmou o anúncio por API.');
    return resposta.json();
  }

  async function ler(item, acesso) {
    const j = await consultar('/items/MLB' + item, acesso);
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
    return executar(item, () => ler(item, acesso));
  }

  function executar(chave, consulta) {
    if (emCurso.has(chave)) return emCurso.get(chave);
    if (emCurso.size >= 3) throw new Error('Há outras consultas em andamento. Tente novamente.');
    const trabalho = consulta().finally(() => emCurso.delete(chave));
    emCurso.set(chave, trabalho);
    return trabalho;
  }

  async function frete(oferta, cepInformado) {
    const item = itemDe(oferta), acesso = token();
    const cep = String(cepInformado || '').trim();
    if (!item || !acesso || !/^\d{5}-?\d{3}$/.test(cep)) throw new Error('Informe um CEP brasileiro de oito dígitos.');
    const codigo = cep.replace('-', '');
    return executar('frete:' + item + ':' + codigo, async () => {
      const resposta = await consultar('/items/MLB' + item + '/shipping_options?' + new URLSearchParams({ zip_code: codigo }), acesso);
      if (!Array.isArray(resposta?.options)) throw new Error('O Mercado Livre não retornou opções de entrega.');
      const opcoes = resposta.options.flatMap((opcao) => {
        if (opcao?.currency_id !== 'BRL' || !Number.isFinite(opcao.cost) || opcao.cost < 0) return [];
        const data = String(opcao.estimated_delivery_time?.date || '').slice(0, 10);
        return [{
          nome: String(opcao.name || 'Entrega').slice(0, 80),
          custo: Math.round(opcao.cost * 100), data: /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : null,
        }];
      });
      return { opcoes: opcoes.sort((a, b) => a.custo - b.custo).slice(0, 10), fonte: 'Mercado Livre', leitura: agora() };
    });
  }

  return { habilitado: () => !!token(), aceita: (oferta) => !!itemDe(oferta), conferir, frete };
}

module.exports = { criarCatalogoMercadoLivre };
