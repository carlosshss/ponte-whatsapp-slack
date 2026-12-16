'use strict';
// R23 (T-0235): contrato padronizado das lojas online. Pesquisa com resposta normalizada
// (preço em centavos, vendedor, variante, quantidade, URL/identificador, prazo, frete e
// momento da coleta), indisponível distinto de zero resultados, cache com validade e
// atualização sob demanda. Estado do conector vem de evidência real (leitura confirmada),
// nunca de inclusão em um array: sem leitura confirmada não existe homologação.

const { idExterno } = require('./compras-normalizacao');
const DIA = 86400000;

function criarConectores({ nav = null, apps = null, agora = Date.now, cacheValidade = 6 * 3600000 } = {}) {
  const cache = new Map(); // chave loja|termo -> { em, ofertas, motivo }
  const estado = new Map(); // loja -> { ultimaLeitura, ultimoErro, tentativas, fonte }

  /** Anota evidência real de leitura por loja: só isso habilita a leitura. */
  function registrarLeitura(loja, { ok, fonte = 'navegador', erro = null, itens = 0 } = {}) {
    const e = estado.get(loja) || { tentativas: 0 };
    e.tentativas = (e.tentativas || 0) + 1;
    if (ok) { e.ultimaLeitura = agora(); e.ultimoErro = null; e.fonte = fonte; e.itens = itens; }
    else e.ultimoErro = String(erro || 'leitura_falhou').slice(0, 120);
    estado.set(loja, e);
    return { ...e, homologado: e.ultimaLeitura != null && !e.ultimoErro && e.itens > 0 && agora() - e.ultimaLeitura < cacheValidade };
  }

  const contratado = (loja) => ['amazon', 'mercadoLivre', 'shopee'].includes(loja);

  /** Pesquisa normalizada; falha de uma loja não inutiliza as outras. */
  async function pesquisar(termo, lojas = ['amazon', 'mercadoLivre', 'shopee'], { forcar = false } = {}) {
    const saida = [];
    for (const loja of lojas) {
      if (!contratado(loja)) { saida.push({ loja, situacao: 'sem_conector', ofertas: [], motivo: 'loja_sem_contrato' }); continue; }
      const chave = loja + '|' + String(termo).toLowerCase();
      const c = cache.get(chave);
      if (!forcar && c && agora() - c.em < cacheValidade) { saida.push({ loja, situacao: 'cache', ofertas: c.ofertas, motivo: c.motivo || null }); continue; }
      try {
        const fonte = loja === 'shopee' && apps ? apps : nav;
        if (!fonte || typeof fonte.pesquisar !== 'function') {
          registrarLeitura(loja, { ok: false, erro: 'sem_fonte' });
          saida.push({ loja, situacao: 'indisponivel', ofertas: [], motivo: 'sem_fonte_disponivel' }); continue;
        }
        const bruto = await fonte.pesquisar(loja, termo);
        if (!bruto || bruto.ok === false || bruto.erro || bruto.loginNecessario ||
            (!Array.isArray(bruto) && !Array.isArray(bruto.produtos))) throw new Error('leitura_da_loja_nao_confirmada');
        const linhas = Array.isArray(bruto && bruto.produtos) ? bruto.produtos : Array.isArray(bruto) ? bruto : [];
        const ofertas = linhas.map((p) => normalizarOferta(loja, p)).filter(Boolean);
        if (linhas.length && !ofertas.length) throw new Error('ofertas_invalidas');
        registrarLeitura(loja, { ok: true, fonte: apps && loja === 'shopee' ? 'app' : 'navegador', itens: ofertas.length });
        cache.set(chave, { em: agora(), ofertas, motivo: null });
        saida.push({ loja, situacao: ofertas.length ? 'consultada' : 'sem_resultado', ofertas, motivo: null });
      } catch (e) {
        cache.delete(chave);
        registrarLeitura(loja, { ok: false, erro: e && e.message });
        saida.push({ loja, situacao: 'falhou', ofertas: [], motivo: String((e && e.message) || 'erro').slice(0, 120) });
      }
    }
    return saida;
  }

  /** Oferta no contrato comum: preço em centavos, identidade rastreável e momento da coleta. */
  function normalizarOferta(loja, p) {
    const precoCentavos = Number.isSafeInteger(p?.preco) ? p.preco : null;
    if (!p || !p.nome || !(precoCentavos > 0)) return null;
    const id = p.url ? idExterno(p.url) : null;
    return { loja, produto: String(p.nome).slice(0, 140), variante: String(p.variante || '').slice(0, 60) || null,
      vendedor: String(p.vendedor || '').slice(0, 60) || null, preco: precoCentavos, qtd: p.qtd || 1,
      qtdLiquida: Number(p.qtdLiquida) || null, unidade: p.unidade || null,
      url: p.url || null, idExterno: id && id.loja === loja ? id.id : null,
      prazo: p.prazo || null, frete: Number.isFinite(p.frete) ? p.frete : null, disponivel: p.disponivel !== false,
      em: p.em || agora() };
  }

  function situacao(loja) {
    const e = estado.get(loja) || {};
    return { loja, homologado: e.ultimaLeitura != null && !e.ultimoErro && e.itens > 0 && agora() - e.ultimaLeitura < cacheValidade, ultimaLeitura: e.ultimaLeitura || null,
      ultimoErro: e.ultimoErro || null, tentativas: e.tentativas || 0, fonte: e.fonte || null,
      avisos: e.ultimoErro || !e.itens || agora() - e.ultimaLeitura >= cacheValidade ? ['sem_leitura_confirmada'] : [] };
  }

  return { pesquisar, normalizarOferta, registrarLeitura, situacao, limparCache: () => cache.clear(), estado: () => [...estado.keys()].map(situacao) };
}

module.exports = { criarConectores, DIA };
