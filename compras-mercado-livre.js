'use strict';

const { criarConfigMercadoLivre } = require('./compras-mercado-livre-config');
const { criarOAuthMercadoLivre } = require('./compras-mercado-livre-oauth');

const VALIDADE = 5 * 60000;
const DOMINIO = 'https://api.mercadolibre.com';
const PEDIDO = new Set(['confirmed', 'payment_required', 'payment_in_process', 'paid', 'cancelled', 'invalid', 'partially_paid']);
const ENVIO = new Set(['pending', 'handling', 'ready_to_ship', 'shipped', 'delivered', 'not_delivered', 'cancelled']);
const PAGAMENTO = new Set(['approved', 'pending', 'in_process', 'rejected', 'cancelled', 'refunded', 'charged_back', 'authorized']);
const situacao = (valor, valores) => valores.has(valor) ? valor : null;
const numeroPedido = (v) => /^\d{8,18}$/.test(String(v ?? ''));
const idExato = (v) => typeof v === 'string' || Number.isSafeInteger(v) ? String(v) : '';
const erroDaLoja = (codigo, status = 503) =>
  Object.assign(new Error('Consulta ao Mercado Livre indisponível'), { codigo, status });
const itemDoAnuncio = (link) => {
  try {
    const url = new URL(link);
    if (url.origin !== 'https://produto.mercadolivre.com.br') return null;
    return url.pathname.match(/^\/MLB-?(\d+)(?:[-_/]|$)/i)?.[1] || null;
  } catch { return null; }
};

function criarCatalogoMercadoLivre({ base, agora = Date.now }) {
  const oauth = criarOAuthMercadoLivre({ base, agora });
  const cache = new Map();
  const emCurso = new Map();
  const configLoja = criarConfigMercadoLivre(base);
  const credenciais = configLoja.credenciais;
  const contexto = configLoja.contexto;
  const conferirContexto = (ctx) => {
    const atual = contexto();
    if (!ctx || !atual || atual.revisao !== ctx.revisao) throw erroDaLoja('sem_acesso');
  };
  const permitePedidos = (c) => c.consultarCompras === true && oauth.habilitado(c);
  const itemDe = (oferta) => oferta?.loja === 'mercadoLivre' ? itemDoAnuncio(oferta.url) : null;

  async function consultar(caminho, acesso, cabecalhos = {}) {
    const resposta = await fetch(DOMINIO + caminho, {
      headers: { authorization: 'Bearer ' + acesso, accept: 'application/json', ...cabecalhos },
      redirect: 'error', signal: AbortSignal.timeout(7000),
    });
    if (resposta.status === 401) throw erroDaLoja('credencial_recusada');
    if (resposta.status === 403) throw erroDaLoja('sem_acesso');
    if (resposta.status === 404) throw erroDaLoja('ausente');
    if (resposta.status === 429) throw erroDaLoja('limite', 429);
    if (!resposta.ok) throw erroDaLoja('indisponivel');
    return resposta.json();
  }

  async function comAcesso(ctx, executarConsulta) {
    conferirContexto(ctx);
    const acesso = await oauth.obter(ctx.credenciais);
    const executar = async (token) => {
      conferirContexto(ctx);
      const resultado = await executarConsulta(token);
      conferirContexto(ctx);
      return resultado;
    };
    try { return await executar(acesso); }
    catch (e) {
      if (e.codigo !== 'credencial_recusada') throw e;
      conferirContexto(ctx);
      try { return await executar(await oauth.obter(ctx.credenciais, acesso)); }
      catch (falha) {
        if (falha.codigo === 'credencial_recusada') throw erroDaLoja('sem_acesso');
        throw falha;
      }
    }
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
    return dados;
  }

  async function conferir(oferta) {
    const item = itemDe(oferta), ctx = contexto();
    if (!item || !ctx || !oauth.habilitado(ctx.credenciais)) throw new Error('Consulta indisponível para este anúncio.');
    const chave = ctx.revisao + ':item:' + item;
    const salvo = cache.get(chave);
    if (salvo && salvo.leitura + VALIDADE > agora()) return salvo;
    return executar(chave, async () => {
      const dados = await comAcesso(ctx, (acesso) => ler(item, acesso));
      cache.set(chave, dados);
      if (cache.size > 100) cache.delete(cache.keys().next().value);
      return dados;
    });
  }

  function executar(chave, consulta) {
    if (emCurso.has(chave)) return emCurso.get(chave);
    if (emCurso.size >= 3) throw new Error('Há outras consultas em andamento. Tente novamente.');
    const trabalho = consulta().finally(() => emCurso.delete(chave));
    emCurso.set(chave, trabalho);
    return trabalho;
  }

  async function frete(oferta, cepInformado) {
    const item = itemDe(oferta), ctx = contexto();
    const cep = String(cepInformado || '').trim();
    if (!item || !ctx || !oauth.habilitado(ctx.credenciais) || !/^\d{5}-?\d{3}$/.test(cep)) throw new Error('Informe um CEP brasileiro de oito dígitos.');
    const codigo = cep.replace('-', '');
    return executar(ctx.revisao + ':frete:' + item + ':' + codigo, async () => {
      const resposta = await comAcesso(ctx, (acesso) =>
        consultar('/items/MLB' + item + '/shipping_options?' + new URLSearchParams({ zip_code: codigo }), acesso));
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

  async function consultarPedido(numero) {
    const ctx = contexto();
    if (!ctx || !permitePedidos(ctx.credenciais) || !numeroPedido(numero)) throw erroDaLoja('sem_acesso');
    return executar(ctx.revisao + ':pedido:' + numero, () => comAcesso(ctx, async (acesso) => {
      const conta = await consultar('/users/me', acesso);
      const comprador = idExato(conta?.id);
      if (!comprador) throw erroDaLoja('sem_acesso');
      conferirContexto(ctx);
      const pedido = await consultar('/orders/' + numero, acesso);
      if (idExato(pedido?.id) !== numero || idExato(pedido?.buyer?.id) !== comprador) throw erroDaLoja('sem_acesso');

      const idEnvio = idExato(pedido.shipping?.id);
      let envio = null, consultaEnvio = false;
      if (numeroPedido(idEnvio)) {
        conferirContexto(ctx);
        try {
          const dados = await consultar('/shipments/' + idEnvio, acesso, { 'x-format-new': 'true' });
          if (idExato(dados?.id) === idEnvio) { envio = situacao(dados.status, ENVIO); consultaEnvio = true; }
        } catch { /* O marketplace pode liberar o pedido e restringir o envio. */ }
      }
      return {
        situacao: situacao(pedido.status, PEDIDO),
        pagamentos: [...new Set((Array.isArray(pedido.payments) ? pedido.payments : [])
          .map((p) => situacao(p?.status, PAGAMENTO)).filter(Boolean))],
        envio, consultaEnvio, existeEnvio: !!idEnvio, em: agora(),
      };
    }));
  }

  async function testarConexao() {
    const ctx = contexto();
    if (!ctx) throw erroDaLoja('sem_acesso');
    const conta = await executar(ctx.revisao + ':conta', () => comAcesso(ctx, (acesso) => consultar('/users/me', acesso)));
    if (!idExato(conta?.id)) throw erroDaLoja('sem_acesso');
    return { ok: true, texto: 'O Mercado Livre confirmou a credencial da conta.' };
  }

  return { habilitado: () => oauth.habilitado(credenciais()), aceita: (oferta) => !!itemDe(oferta), conferir, frete,
    aceitaPedido: (numero) => numeroPedido(numero),
    pedidosHabilitados: () => permitePedidos(credenciais()),
    consultarPedido, configLoja, testarConexao };
}

module.exports = { criarCatalogoMercadoLivre };
