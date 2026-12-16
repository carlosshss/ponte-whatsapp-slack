'use strict';
/**
 * Controle dos apps de loja INSTALADOS no celular, pelo ADB do próprio S20 (127.0.0.1:5555).
 * - Leitura de tela: `uiautomator dump` (texto + content-desc + bounds) — sem navegador e sem PC.
 * - Toques e digitação: `input tap/swipe/text`.
 * - NUNCA digita senha, NUNCA confirma compra/pagamento. Login é feito pelo dono.
 * Pedido do dono (16/12/2026): Shopee e Mercado Livre pelos apps; tela do PC não fica aberta.
 */
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileP = promisify(execFile);

const LOJAS_APP = {
  shopee: { pacote: 'com.shopee.br', nome: 'Shopee', busca: /^search_bar|pre_search_label|busca/i },
  mercadoLivre: { pacote: 'com.mercadolibre', nome: 'Mercado Livre', busca: /search|busca/i },
  amazon: { pacote: 'com.amazon.mShop.android.shopping', nome: 'Amazon', busca: /search|busca/i },
  // Mercados locais pelos apps oficiais (pedido do dono, 16/12): encarte/jornal + ofertas exclusivas do app.
  brasilAtacadista: { pacote: 'com.valedesconto.clubebrasilatacadista', nome: 'Brasil Atacadista', mercado: true },
  fort: { pacote: 'br.com.clubemaiscomperfort', nome: 'Fort (Clube Mais)', mercado: true, lojaInicial: 'Rio do Sul' },
  catarinao: { pacote: 'br.com.sysmo.b2c.nardelli', nome: 'Catarinão', mercado: true },
};
const RE_PRECO = /^R\$\s*(\d{1,3}(?:\.\d{3})*|\d+),\d{2}$/;
const FALAR_LOGIN = /entrar|fazer login|continuar com|acessar minha conta|e-?mail,?\s*(telefone|senha)/i;

function criarAppsCelular({ adb = 'adb', serial = process.env.ANDROID_SERIAL || '127.0.0.1:5555', log = () => {}, esperar = (ms) => new Promise((r) => setTimeout(r, ms)), agora = Date.now } = {}) {
  const sh = async (comando) => {
    const partes = comando.split(' ').filter(Boolean);
    const { stdout } = await execFileP(adb, ['-s', serial, 'shell', ...partes], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    return String(stdout || '');
  };
  const arquivoTela = '/sdcard/ponte-ui.xml';
  async function disponivel() {
    try {
      const { stdout } = await execFileP(adb, ['-s', serial, 'get-state'], { encoding: 'utf8' });
      return String(stdout).trim() === 'device';
    } catch { return false; }
  }
  /** Árvore da tela: [{ texto, desc, x, y }] na ordem de leitura. */
  async function capturarTela() {
    await sh('uiautomator dump ' + arquivoTela);
    const xml = await sh('cat ' + arquivoTela);
    return [...xml.matchAll(/<node([^>]+)>/g)].map((m) => {
      const a = m[1];
      const pega = (nome) => ((a.match(new RegExp(nome + '="([^"]*)"')) || [])[1] || '').trim();
      const b = pega('bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
      return { texto: pega('text'), desc: pega('content-desc'), clicavel: /clickable="true"/.test(a),
        x: b ? Math.round((Number(b[1]) + Number(b[3])) / 2) : null, y: b ? Math.round((Number(b[2]) + Number(b[4])) / 2) : null };
    }).filter((n) => n.texto || n.desc);
  }
  async function tocar(x, y) { await sh(`input tap ${x} ${y}`); }
  async function digitar(texto) {
    // `input text` aceita %s no lugar do espaço; o resto tem que escapar
    const esc = String(texto).replace(/([\\'"()&;|<>~*?`$])/g, '\\$1').replace(/\s+/g, '%s');
    await sh('input text ' + esc);
  }
  const centro = (no) => (no && Number.isFinite(no.x) ? tocar(no.x, no.y) : null);
  async function abrirApp(loja) {
    const l = LOJAS_APP[loja];
    if (!l) throw new Error('loja desconhecida: ' + loja);
    await despertar();
    await sh(`monkey -p ${l.pacote} -c android.intent.category.LAUNCHER 1`);
    await esperar(9000);
    return true;
  }
  /** Tela de bloqueio trava tudo: acorda e desliza; se pedir senha/padrão, avisa (o dono desbloqueia). */
  async function despertar() {
    await sh('input keyevent KEYCODE_WAKEUP');
    await esperar(1500);
    await sh('input keyevent 82');
    await sh('input swipe 540 1700 540 500 250');
    await esperar(3000);
    const tela = await capturarTela();
    const bloqueada = tela.some((n) => /toque para|deslize|digite a senha|padr[ãa]o|PIN|bateria em \d+ por cento/i.test(n.texto || n.desc || ''));
    return { desbloqueado: !bloqueada };
  }
  /** Ofertas de mercado no app (encarte/jornal + exclusivas): abre, trata a primeira tela e rola a lista. */
  async function ofertasDoApp(loja) {
    const l = LOJAS_APP[loja];
    if (!l || !l.mercado) throw new Error('não é app de mercado: ' + loja);
    await despertar();
    await sh(`monkey -p ${l.pacote} -c android.intent.category.LAUNCHER 1`);
    await esperar(11000);
    let tela = await capturarTela();
    if (loja === 'fort') {
      // Abertura do zero (pedido do dono): clica na logo e escolhe a primeira loja (Rio do Sul).
      const logo = tela.find((n) => /fort|clube mais|selecione sua loja/i.test((n.desc || '') + (n.texto || '')));
      if (logo && logo.x != null) { await tocar(logo.x, logo.y); await esperar(6000); tela = await capturarTela(); }
      const loja1 = tela.find((n) => /rio do sul/i.test((n.desc || '') + (n.texto || '')));
      if (loja1 && loja1.x != null) { await tocar(loja1.x, loja1.y); await esperar(8000); tela = await capturarTela(); }
    }
    const { ofertasDaTela } = require('../apps-ofertas');
    let ofertas = ofertasDaTela(tela);
    for (let i = 0; i < 2; i++) {
      await sh('input swipe 540 1500 540 700 450'); await esperar(4500);
      tela = await capturarTela(); ofertas = ofertas.concat(ofertasDaTela(tela));
    }
    const vistas = new Set();
    return { loja, ofertas: ofertas.filter((o) => { const k = o.produto + '|' + o.preco; if (vistas.has(k)) return false; vistas.add(k); return true; }) };
  }
  /** Uma busca no app: toca na barra, digita e confirma. Devolve os produtos que aparecem na tela. */
  async function pesquisar(loja, termo) {
    const l = LOJAS_APP[loja];
    if (!l) throw new Error('loja desconhecida: ' + loja);
    await abrirApp(loja);
    let tela = await capturarTela();
    if (travada(tela)) return { loja, produtos: [], motivo: 'bloqueado', tela: resumo(tela) };
    const barra = tela.find((n) => (n.desc && l.busca.test(n.desc)) || /buscar|pesquis/i.test(n.texto));
    if (!barra) {
      // já está numa tela de resultado (app aberto de antes): lê direto
      const jaTem = produtosDaTela(tela);
      return { loja, produtos: jaTem, motivo: jaTem.length ? null : (exigeLogin(tela) ? 'login' : 'sem-campo-de-busca'), tela: resumo(tela) };
    }
    await centro(barra); await esperar(3500);
    await digitar(termo); await esperar(1200);
    await sh('input keyevent 66'); await esperar(12000);
    await sh('input swipe 540 1500 540 700 400'); await esperar(3500);
    tela = await capturarTela();
    let produtos = produtosDaTela(tela);
    if (!produtos.length) { await sh('input swipe 540 1600 540 800 400'); await esperar(3500); tela = await capturarTela(); produtos = produtosDaTela(tela); }
    return { loja, produtos, motivo: exigeLogin(tela) ? 'login' : null, tela: resumo(tela) };
  }
  /** Preço na tela ("R$ 22,96") junto com o texto de produto mais próximo acima dele.
   *  O app do Mercado Livre expõe preço no formato de acessibilidade (`R$[space]53[decimals]19`):
   *  o texto é decodificado antes de comparar. */
  function produtosDaTela(tela) {
    const decodificar = (t) => String(t || '')
      .replace(/\[space\]|\[gap_currency\]/gi, ' ').replace(/\[decimals\]/gi, ',')
      .replace(/\[thousands\]/gi, '.').replace(/\[currency\]/gi, 'R$').replace(/\s+/g, ' ').trim();
    const itens = tela.map((n) => ({ ...n, texto: decodificar(n.texto) }));
    const produtos = [], usados = new Set();
    const titulo = (t) => t.length >= 20 && !RE_PRECO.test(t) && !/^R\$/.test(t)
      && !/^(ver loja|anúncio|mais lojas|filtro|relevância|cupom|com cupom|frete|ofertas?|enviado|entrega|-?\d+ ?%$|\d+\s*vendid)/i.test(t)
      && !/^\W*!|avali|avaliação|\d+[.,]?\d*\s*mil\s*avali/i.test(t)
      // rótulos de botão do app da Amazon não são título de produto
      && !/salvar um produto|patrocinad|feedback|ver informa|adicionar ao carrinho|comprar agora|lista de desejos|compartilhar|compartilhe|avalia[çc][õo]es do produto/i.test(t);
    // Cada título pega o preço mais próximo abaixo dele na mesma coluna (os cartões são uma grade).
    for (const t of itens) {
      if (!titulo(t.texto)) continue;
      let melhor = null, dy = 1e9;
      for (const p of itens) {
        if (usados.has(p) || !RE_PRECO.test(p.texto)) continue;
        const d = p.y - t.y;
        if (d > 10 && d < 450 && Math.abs(p.x - t.x) < 320 && d < dy) { melhor = p; dy = d; }
      }
      if (!melhor) continue;
      const preco = Math.round(Number(melhor.texto.replace(/[^\d,]/g, '').replace(/\./g, '').replace(',', '.')) * 100);
      if (!(preco > 0)) continue;
      usados.add(melhor);
      produtos.push({ nome: t.texto.slice(0, 140), preco, x: melhor.x, y: melhor.y });
    }
    return produtos.slice(0, 20);
  }
  /** O app está pedindo login? (nunca respondemos: só avisamos o dono) */
  const exigeLogin = (tela) => tela.some((n) => FALAR_LOGIN.test(n.texto || '') && (n.texto || '').length < 60) && !tela.some((n) => RE_PRECO.test(n.texto));
  const travada = (tela) => tela.some((n) => /toque para|deslize|digite a senha|padr[ãa]o|bateria em \d+ por cento/i.test(n.texto || n.desc || ''));
  const resumo = (tela) => tela.slice(0, 25).map((n) => n.texto || n.desc);
  /** Tela de pedidos/entregas do app: linhas com nome do pedido e situação. */
  async function pedidos(loja) {
    const l = LOJAS_APP[loja];
    if (!l) throw new Error('loja desconhecida: ' + loja);
    await abrirApp(loja);
    let tela = await capturarTela();
    const alvo = tela.find((n) => /meus pedidos|compras|minhas compras|pedidos/i.test(n.texto || n.desc || ''));
    if (!alvo) return { loja, itens: [], motivo: exigeLogin(tela) ? 'login' : 'sem-entrada-de-pedidos' };
    await centro(alvo); await esperar(8000);
    tela = await capturarTela();
    if (exigeLogin(tela)) return { loja, itens: [], motivo: 'login' };
    return { loja, itens: itensDeEntrega(tela), motivo: null };
  }
  function itensDeEntrega(tela) {
    const situacoes = /entregue|a caminho|em tr[âa]nsito|enviado|saiu para entrega|aguardando|preparando|cancelad|devolvido|pagamento/i;
    const itens = [];
    for (let i = 0; i < tela.length; i++) {
      const n = tela[i];
      if (!situacoes.test(n.texto || '')) continue;
      let nome = '';
      for (let j = i - 1; j >= 0 && i - j <= 5; j--) { const t = tela[j].texto || ''; if (t.length >= 6 && !situacoes.test(t)) { nome = t; break; } }
      itens.push({ nome: nome.slice(0, 120) || '(sem título)', situacao: (n.texto || '').slice(0, 80) });
    }
    return itens.slice(0, 20);
  }
  return { disponivel, capturarTela, despertar, abrirApp, ofertasDoApp, pesquisar, pedidos, produtosDaTela, itensDeEntrega, exigeLogin, tocar, digitar, sh, agora };
}
module.exports = { criarAppsCelular, LOJAS_APP };
