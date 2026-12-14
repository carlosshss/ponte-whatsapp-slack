'use strict';
/**
 * C01/C02/C07/C10: conector único das lojas pelo navegador (Mercado Livre, Amazon Brasil, Shopee).
 *
 * O que faz: pesquisa, lê anúncio (para revalidar preço/estoque), mexe no carrinho da própria conta e deixa o checkout
 * pronto para o dono conferir e pagar. O que NÃO faz, por regra do código e não só por configuração:
 *  - não clica em "finalizar/pagar/comprar agora" (a confirmação é do dono, no aparelho dele);
 *  - não resolve CAPTCHA, login nem verificação em duas etapas: para e devolve `bloqueio` para o dono agir;
 *  - não sai dos domínios da própria loja (nem por redirecionamento);
 *  - não guarda cartão, CVV nem códigos.
 * Todas as operações passam pelo limitador "navegador" (1 por vez no S20) e têm prazo.
 */
const { LOJAS, urlPermitida, detectarBloqueio } = require('./lojas');
const { extrairOfertas } = require('./extrair');
const sessao = require('./sessao');
const { normalizarOferta, idExterno } = require('../compras-normalizacao');

const ACAO_FINAL = /finalizar|confirmar\s+(?:a\s+)?(?:compra|pedido|pagamento)|pagar|comprar\s+agora|fazer\s+(?:o\s+)?pedido|place\s+your\s+order|buy\s+now|pay\s+now/i;
const PRAZO_PADRAO = 90000;

const erro = (codigo, texto) => Object.assign(new Error(texto), { codigo });

function criarNavegador({ base, lancar, limitador = null, log = () => {}, prazoMs = PRAZO_PADRAO, hostsExtras = [], senha, agora = Date.now }) {
  if (typeof lancar !== 'function') throw new Error('lancar é obrigatório');

  async function comPagina(loja, { exigeSessao = false } = {}, fn) {
    if (!LOJAS[loja]) throw erro('LOJA', 'Loja desconhecida.');
    const s = sessao.carregar(base, loja, senha);
    if (exigeSessao && !s.cookies.length) return { bloqueio: { tipo: 'login', semSessao: true, motivo: s.motivo } };
    const rodar = async () => {
      const controle = new AbortController();
      const temporizador = setTimeout(() => controle.abort(), prazoMs);
      let sessaoNavegador;
      try {
        sessaoNavegador = await lancar({ loja, cookies: s.cookies, permitir: (u) => urlPermitida(loja, u, { hostsExtras }), sinal: controle.signal });
        const pagina = envolver(loja, sessaoNavegador.pagina, controle.signal);
        return await Promise.race([
          fn(pagina),
          new Promise((_, rej) => controle.signal.addEventListener('abort', () => rej(erro('PRAZO', 'A loja demorou demais para responder.')), { once: true })),
        ]);
      } finally {
        clearTimeout(temporizador);
        try { await sessaoNavegador?.fechar(); } catch { /* já fechado */ }
      }
    };
    return limitador ? limitador.executar('navegador', rodar) : rodar();
  }

  /** Página com as travas da Ponte: host permitido, bloqueio detectado e nenhuma ação final. */
  function envolver(loja, p, sinal) {
    const conferir = async () => {
      const u = await p.url();
      if (!urlPermitida(loja, u, { hostsExtras })) throw erro('REDIRECIONAMENTO', 'A página saiu do domínio da loja e foi bloqueada.');
      return detectarBloqueio(loja, u, await p.html());
    };
    return {
      async ir(url) {
        if (!urlPermitida(loja, url, { hostsExtras })) throw erro('URL', 'Endereço fora da loja.');
        sinal.throwIfAborted();
        await p.ir(url);
        return conferir();
      },
      html: () => p.html(), url: () => p.url(), conferir,
      async clicar(seletores) {
        for (const sel of [].concat(seletores)) {
          const rotulo = String(await p.textoDe(sel) ?? '');
          if (ACAO_FINAL.test(rotulo)) throw erro('ACAO_FINAL', 'A Ponte não confirma pagamento: essa etapa é sua.');
          if (await p.clicar(sel)) return true;
        }
        return false;
      },
      definirQuantidade: (sel, qtd) => p.definirQuantidade(sel, qtd),
      contar: (sel) => p.contar(sel),
    };
  }

  const normalizar = (loja) => (o) => normalizarOferta({ ...o, loja, fonte: 'navegador', lidoEm: agora() }, agora());

  /** Pesquisa na loja. Devolve ofertas normalizadas ou o bloqueio que precisa do dono. */
  async function pesquisar(loja, consulta) {
    const q = String(consulta || '').trim().slice(0, 120);
    if (q.length < 2) throw erro('CONSULTA', 'Informe o que procurar.');
    return comPagina(loja, {}, async (p) => {
      const bloqueio = await p.ir(LOJAS[loja].busca(q));
      if (bloqueio) return { loja, ofertas: [], bloqueio };
      const url = await p.url();
      const ofertas = extrairOfertas(await p.html(), url).map(normalizar(loja)).filter((o) => o.preco && (!o.link || urlPermitida(loja, o.link, { hostsExtras })));
      return { loja, ofertas, bloqueio: null };
    });
  }

  /** Lê o anúncio agora (preço, vendedor, estoque) para revalidar antes de qualquer compra. */
  async function lerAnuncio(loja, link) {
    const id = idExterno(link);
    if (!id || id.loja !== loja) throw erro('URL', 'Link não é de um anúncio desta loja.');
    return comPagina(loja, {}, async (p) => {
      const bloqueio = await p.ir(link);
      if (bloqueio) return { loja, bloqueio };
      const o = extrairOfertas(await p.html(), link)[0];
      if (!o) return { loja, bloqueio: null, anuncio: null };
      return { loja, bloqueio: null, anuncio: { ...normalizar(loja)({ ...o, link }), disponivel: o.disponivel } };
    });
  }

  async function adicionarAoCarrinho(loja, link, qtd = 1) {
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 99) throw erro('QTD', 'Quantidade inválida.');
    const id = idExterno(link);
    if (!id || id.loja !== loja) throw erro('URL', 'Link não é de um anúncio desta loja.');
    return comPagina(loja, { exigeSessao: true }, async (p) => {
      const bloqueio = await p.ir(link);
      if (bloqueio) return { loja, ok: false, bloqueio };
      const passos = LOJAS[loja].passos;
      if (qtd > 1) await p.definirQuantidade(passos.qtd, qtd);
      const clicou = await p.clicar(passos.adicionar);
      if (!clicou) return { loja, ok: false, bloqueio: null, motivo: 'botão de adicionar não encontrado (seletor a homologar)' };
      return { loja, ok: true, bloqueio: await p.conferir(), id: id.id };
    });
  }

  function lerCarrinho(loja) {
    return comPagina(loja, { exigeSessao: true }, async (p) => {
      const bloqueio = await p.ir(LOJAS[loja].carrinho);
      if (bloqueio) return { loja, bloqueio, itens: null };
      return { loja, bloqueio: null, itens: await p.contar(LOJAS[loja].passos.itensCarrinho), homologado: LOJAS[loja].homologado };
    });
  }

  /** Leva ao ponto de conferência do checkout e PARA. O link serve para o dono concluir no aparelho dele. */
  function prepararCheckout(loja) {
    return comPagina(loja, { exigeSessao: true }, async (p) => {
      const bloqueio = await p.ir(LOJAS[loja].carrinho);
      if (bloqueio) return { loja, pronto: false, bloqueio };
      const avancou = await p.clicar(LOJAS[loja].passos.continuarCompra);
      const bloqueioDepois = avancou ? await p.conferir() : null;
      return { loja, pronto: avancou && !bloqueioDepois, bloqueio: bloqueioDepois, link: await p.url(), homologado: LOJAS[loja].homologado,
        aviso: 'Confira endereço, valor e pagamento e conclua no site. A Ponte não confirma pagamento.' };
    });
  }

  return { pesquisar, lerAnuncio, adicionarAoCarrinho, lerCarrinho, prepararCheckout };
}

/** Driver real: Chromium pelo puppeteer-core, um contexto novo por operação, só recursos da própria loja, sem imagens. */
function lancarPuppeteer({ executavel = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser'), argumentos = [] } = {}) {
  return async ({ loja, cookies, permitir, sinal }) => {
    const puppeteer = require('puppeteer-core');
    const navegador = await puppeteer.launch({ executablePath: executavel, headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', ...argumentos] });
    sinal?.addEventListener('abort', () => navegador.close().catch(() => {}), { once: true });
    const pagina = await navegador.newPage();
    await pagina.setViewport({ width: 1280, height: 900 });
    await pagina.setRequestInterception(true);
    pagina.on('request', (r) => {
      if (!permitir(r.url()) || ['image', 'font', 'media'].includes(r.resourceType())) return r.abort().catch(() => {});
      return r.continue().catch(() => {});
    });
    if (cookies.length) await pagina.setCookie(...cookies.map((c) => ({ ...c, expires: c.expires > 0 ? c.expires : undefined })));
    return {
      fechar: () => navegador.close(),
      pagina: {
        ir: (url) => pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }),
        url: async () => pagina.url(),
        html: () => pagina.content(),
        textoDe: (sel) => pagina.$eval(sel, (e) => (e.innerText || e.value || '').trim()).catch(() => null),
        clicar: async (sel) => { const e = await pagina.$(sel).catch(() => null); if (!e) return false; await e.click(); await new Promise((ok) => setTimeout(ok, 1500)); return true; },
        definirQuantidade: async (sel, qtd) => { await pagina.$eval(sel, (e, v) => { e.value = String(v); e.dispatchEvent(new Event('change', { bubbles: true })); }, qtd).catch(() => {}); },
        contar: async (sel) => (await pagina.$$(sel).catch(() => [])).length,
      },
    };
  };
}

module.exports = { criarNavegador, lancarPuppeteer, ACAO_FINAL };
