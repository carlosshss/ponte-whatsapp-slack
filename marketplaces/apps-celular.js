'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');
/**
 * Leitura dos apps de mercado e de loja INSTALADOS no celular, pelo ADB do próprio S20.
 * O que este módulo faz: abre o app, rola, lê o texto da tela e, nas lojas, abre a busca por link.
 * O que ele nunca faz: login, senha, carrinho, compra ou pagamento. Os únicos toques são os de
 * chegar às ofertas do mercado (escolher a loja do Fort e a aba de ofertas), e só com o app
 * em primeiro plano. A tela fica acesa no brilho mínimo durante a leitura e é apagada no fim.
 */
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const execFileP = promisify(execFile);
const L = require('./apps-leitores');

const LOJAS_APP = {
  shopee: { pacote: 'com.shopee.br', nome: 'Shopee', busca: (q) => `https://shopee.com.br/search?keyword=${q}&sortBy=price&order=asc`, promocoes: 'https://shopee.com.br/flash_sale' },
  mercadoLivre: { pacote: 'com.mercadolibre', nome: 'Mercado Livre', busca: (q) => `https://lista.mercadolivre.com.br/${q}_OrderId_PRICE`, promocoes: 'https://www.mercadolivre.com.br/ofertas/supermercado' },
  amazon: { pacote: 'com.amazon.mShop.android.shopping', nome: 'Amazon', busca: (q) => `https://www.amazon.com.br/s?k=${q}&s=price-asc-rank`, promocoes: 'https://www.amazon.com.br/deals?bubble-id=deals-collection-grocery' },
  brasilAtacadista: { pacote: 'com.valedesconto.clubebrasilatacadista', nome: 'Brasil Atacadista', mercado: true },
  fort: { pacote: 'br.com.clubemaiscomperfort', nome: 'Fort (Clube Mais)', mercado: true, lojaInicial: 'Rio do Sul' },
  catarinao: { pacote: 'br.com.sysmo.b2c.nardelli', nome: 'Catarinão', mercado: true },
};
const MERCADOS = ['fort', 'catarinao', 'brasilAtacadista'];
const LOJAS = ['amazon', 'mercadoLivre', 'shopee'];
const RE_PRECO = /^R\$\s*(\d{1,3}(?:\.\d{3})*|\d+),\d{2}$/;
const FALAR_LOGIN = /entrar|fazer login|continuar com|acessar minha conta|e-?mail,?\s*(telefone|senha)/i;
const MAX_TELAS = 15;
const MAX_TELAS_MERCADO = 150;

/** Limites e gestos do leitor de encartes (lerEncarte). */
const LIMITES_ENCARTE = { maxPaginas: 30, maxEncartes: 8, diasLidas: 7, maxDigests: 300 };
const TENTATIVAS_ABRIR_APP = 2, ESPERA_ABRIR_APP = 12000;
const GESTOS_ENCARTE = {
  horizontal: { gestos: ['input swipe 900 1200 180 1200 350', 'input swipe 1040 1200 60 1200 700'], espera: 1800 },
  vertical: { gestos: ['input swipe 540 1800 540 500 500', 'input swipe 540 2100 540 300 900'], espera: 2200 },
  botao: { gestos: ['input tap 1030 1200', 'input swipe 900 1200 180 1200 350'], espera: 1800 },
};
const RE_INDICADOR = /^(?:p[áa]g(?:ina|\.)?\s*)?(\d{1,3})\s*(?:de|\/)\s*(\d{1,3})$/i;
/**
 * Indicador "N de M" (ou "N/M", "Página N de M") numa linha só da tela. A linha precisa ser só isso:
 * "Guia 1 de 3" das abas e frases com número no meio não contam. Devolve { n, m } ou null.
 */
function indicadorDePagina(nos) {
  for (const no of nos || []) {
    for (const campo of [no.desc, no.texto]) {
      for (const linha of String(campo || '').split('\n')) {
        const m = RE_INDICADOR.exec(linha.trim());
        if (m && Number(m[1]) >= 1 && Number(m[1]) <= Number(m[2])) return { n: Number(m[1]), m: Number(m[2]) };
      }
    }
  }
  return null;
}
/**
 * Impressão digital de uma captura PNG sem a barra de status (relógio, bateria, rede) e sem a barra de
 * navegação: senão a mesma página vira "outra" a cada minuto. Hash das linhas do meio da imagem ainda
 * filtradas (o filtro de uma linha só depende das linhas de cima, que ficam fora das margens).
 * Se o buffer não for um PNG 8 bits sem entrelaçamento, vale a imagem inteira.
 */
function digestDaPagina(buf, margemTopo = 150, margemBase = 150) {
  const inteiro = () => crypto.createHash('sha1').update(buf).digest('hex');
  try {
    if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return inteiro();
    const largura = buf.readUInt32BE(16), altura = buf.readUInt32BE(20), prof = buf[24], tipo = buf[25], entrelaca = buf[28];
    const canais = { 0: 1, 2: 3, 4: 2, 6: 4 }[tipo];
    if (prof !== 8 || !canais || entrelaca || altura < margemTopo + margemBase + 50) return inteiro();
    const partes = [];
    for (let o = 8; o + 8 <= buf.length;) {
      const n = buf.readUInt32BE(o), nome = buf.toString('latin1', o + 4, o + 8);
      if (nome === 'IDAT') partes.push(buf.subarray(o + 8, o + 8 + n));
      if (nome === 'IEND') break;
      o += 12 + n;
    }
    const cru = zlib.inflateSync(Buffer.concat(partes));
    const linha = 1 + largura * canais;
    if (cru.length < linha * altura) return inteiro();
    return crypto.createHash('sha1').update(cru.subarray(linha * margemTopo, linha * (altura - margemBase))).digest('hex');
  } catch { return inteiro(); }
}
const MOTIVO_PIOR = ['erro', 'teto', 'repetiu', 'fim'];

const temTexto = (n, re) => re.test(n.desc) || re.test(n.texto);
/** Onde tocar em cada mercado para chegar às ofertas. Devolve o passo seguinte, ou null. */
const CAMINHOS = {
  fort: {
    chegou: (nos) => nos.some((n) => n.desc === 'Promoções' && n.y1 < 300),
    passo: (nos) => {
      if (nos.some((n) => /^Selecione sua loja preferida/.test(n.desc))) {
        const cartao = nos.filter((n) => n.clicavel && !n.desc && !n.texto && n.x2 - n.x1 > 800 && n.y2 - n.y1 > 250).sort((a, b) => a.y1 - b.y1)[0];
        return cartao ? { tocar: cartao } : null;
      }
      if (nos.some((n) => n.desc === 'Selecione uma loja')) {
        const loja = nos.find((n) => n.clicavel && /^Rio do Sul\b/.test(n.desc));
        return loja ? { tocar: loja } : { rolar: true, motivo: 'semLoja' };
      }
      const aba = nos.find((n) => n.clicavel && n.y1 > 1800 && /(^|\n)Promoções$/.test(n.desc));
      return aba ? { tocar: aba } : null;
    },
  },
  catarinao: {
    chegou: (nos) => nos.some((n) => n.texto === 'Promoções' && n.y2 > 0 && n.y1 < 300),
    passo: (nos) => {
      const atalho = nos.find((n) => n.texto === 'Promoções' && n.y1 >= 300 && n.y2 > n.y1);
      return atalho ? { tocar: atalho } : null;
    },
  },
  brasilAtacadista: {
    chegou: (nos) => nos.some((n) => /^Guia \d de \d/.test(n.desc)),
    passo: (nos) => {
      const aba = nos.find((n) => n.clicavel && n.y1 > 1800 && n.desc === 'Descontos');
      return aba ? { tocar: aba } : null;
    },
  },
};

const codificar = (termo) => encodeURIComponent(String(termo || '').trim()).replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function criarAppsCelular({ adb = 'adb', serial = process.env.ANDROID_SERIAL || '127.0.0.1:5555', log = () => {}, esperar = (ms) => new Promise((r) => setTimeout(r, ms)), agora = Date.now, rodar = null, pastaCapturas = null, capturarPng = null, limitesEncarte = {}, paginasLidas = null, pastaLogs = null } = {}) {
  const limites = { ...LIMITES_ENCARTE, ...limitesEncarte };
  let aparelho = serial, procurando = null;
  const chamar = rodar || (async (args, semAparelho = false) => {
    const { stdout } = await execFileP(adb, [...(semAparelho ? [] : ['-s', aparelho]), ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 45000 });
    return String(stdout || '');
  });
  /** Depois de reiniciar o celular o adb troca o nome do aparelho (127.0.0.1:5555 vira emulator-5554): procura o que está ligado. */
  async function acharAparelho() {
    if (procurando) return procurando;
    procurando = (async () => {
      try {
        const saida = await chamar(['devices'], true);
        const linha = String(saida).split(/\r?\n/).map((l) => l.trim()).find((l) => /^\S+\s+device\b/.test(l));
        return linha ? linha.split(/\s+/)[0] : null;
      } catch { return null; }
    })().finally(() => { procurando = null; });
    return procurando;
  }
  async function executar(args) {
    try { return await chamar(args); }
    catch (e) {
      const motivo = String((e && (e.stderr || e.message)) || '');
      if (!/device\b.*not found|no devices\/emulators found/i.test(motivo)) throw e;
      const outro = await acharAparelho();
      if (outro && outro !== aparelho) {
        aparelho = outro;
        log('! apps: o celular está respondendo como ' + aparelho);
        return await chamar(args);
      }
      // adb fora (o celular não aparece): religa no alvo configurado e repete UMA vez; se falhar de novo, o erro sobe
      log('! apps: adb sem o celular; adb connect ' + serial);
      try { await chamar(['connect', serial], true); } catch (e2) { log('! apps: adb connect falhou: ' + String((e2 && (e2.stderr || e2.message)) || e2).slice(0, 120)); }
      return await chamar(args);
    }
  }
  const sh = (comando) => executar(['shell', comando]);
  const arquivoTela = '/sdcard/ponte-ui.xml';
  async function disponivel() {
    try { return String(await executar(['get-state'])).trim() === 'device'; } catch { return false; }
  }
  /** Árvore da tela: nós com texto, descrição, id, pacote e posição, na ordem de leitura. */
  let ultimoXml = '';
  async function capturarTela() {
    for (let tentativa = 0; ; tentativa++) {
      // o arquivo antigo sai antes: se a leitura falhar, não devolvemos a tela anterior como se fosse esta
      const xml = await sh(`rm -f ${arquivoTela}; uiautomator dump ${arquivoTela} >/dev/null 2>&1; cat ${arquivoTela} 2>/dev/null; true`);
      if (/<hierarchy/.test(xml)) { ultimoXml = xml; return L.nosDoXml(xml); }
      if (tentativa >= 2) throw Object.assign(new Error('a tela não pôde ser lida'), { codigo: 'celular' });
      await esperar(2500);
    }
  }
  async function tocar(x, y) { await sh(`input tap ${Math.round(x)} ${Math.round(y)}`); }
  const pastaImagens = pastaCapturas || path.join(os.tmpdir(), 'ponte-encartes');
  const digest = digestDaPagina;
  let seqImagem = 0;
  const tirarPrint = capturarPng || (rodar ? async () => Buffer.from('captura-falsa') : () => new Promise((ok, falha) => {
    execFile(adb, ['-s', aparelho, 'exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 30000 }, (e, stdout) => e ? falha(e) : ok(Buffer.from(stdout || [])));
  }));
  async function salvarCaptura(loja, buf) {
    fs.mkdirSync(pastaImagens, { recursive: true });
    const arq = path.join(pastaImagens, `app-${loja}-${agora()}-${++seqImagem}.png`);
    fs.writeFileSync(arq, buf);
    return arq;
  }
  async function telaOuFalha(loja) {
    const v = await olhar(loja);
    await registrarFechou(loja, v);
    if (v.codigo) throw Object.assign(new Error(v.codigo), { codigo: v.codigo });
    const pedido = L.pedidoDaTela(v.nos);
    if (pedido) throw Object.assign(new Error(pedido), { codigo: pedido });
    return v.nos;
  }
  const acharBotao = (nos, re) => nos.find((n) => n.clicavel && n.y1 > 1900 && re.test(n.desc || ''));
  async function tocarEm(n, ms = 3500) { await tocar(n.x, n.y); await esperar(ms); }
  async function esperarTela(loja, pred, { tentativas = 5, ms = 1200 } = {}) {
    let nos = [];
    for (let i = 0; i < tentativas; i++) {
      nos = await telaOuFalha(loja);
      if (!pred || pred(nos)) return nos;
      await esperar(ms);
    }
    return nos;
  }

  const contextoTela = new AsyncLocalStorage();
  let donoDaTela = null;
  let depoisDaTela = Promise.resolve();
  /**
   * Acende a tela no brilho mínimo, roda fn e, aconteça o que acontecer, volta à tela inicial,
   * apaga a tela e devolve o brilho ao que era. Nenhuma outra configuração do Android é tocada.
   */
  async function comTela(fn) {
    if (donoDaTela && contextoTela.getStore() === donoDaTela) return fn();
    const anterior = depoisDaTela;
    let liberar;
    depoisDaTela = new Promise((resolve) => { liberar = resolve; });
    await anterior;
    donoDaTela = {};
    try { return await contextoTela.run(donoDaTela, () => lerComTela(fn)); }
    finally { donoDaTela = null; liberar(); }
  }

  async function lerComTela(fn) {
    let modo = '', brilho = '';
    try {
      try {
        modo = (await sh('settings get system screen_brightness_mode')).trim();
        brilho = (await sh('settings get system screen_brightness')).trim();
      } catch { throw Object.assign(new Error('sem resposta do celular'), { codigo: 'celular' }); }
      // brilho 1 no modo manual é resto de uma leitura interrompida: o normal é o automático
      if (modo === '0' && brilho === '1') modo = '1';
      await sh('settings put system screen_brightness_mode 0; settings put system screen_brightness 1');
      await sh('input keyevent KEYCODE_WAKEUP');
      await esperar(1200);
      await sh('wm dismiss-keyguard');
      await esperar(1500);
      return await fn();
    } finally {
      try {
        await sh('input keyevent HOME');
        await esperar(800);
      } catch (e) { log('! apps: não voltei à tela inicial: ' + e.message); }
      try { await sh('input keyevent SLEEP'); } catch (e) { log('! apps: não apaguei a tela: ' + e.message); }
      try {
        if (/^\d{1,3}$/.test(brilho)) await sh('settings put system screen_brightness ' + brilho);
        if (/^[01]$/.test(modo)) await sh('settings put system screen_brightness_mode ' + modo);
      } catch (e) { log('! apps: não devolvi o brilho: ' + e.message); }
    }
  }

  /** Lê a tela e confere que ela é do app esperado. Devolve { nos } ou { codigo } com o motivo. */
  async function olhar(loja) {
    const nos = await capturarTela();
    const pacote = LOJAS_APP[loja].pacote;
    if (nos.some((n) => n.pacote === pacote)) return { nos };
    if (nos.some((n) => /keyguard|systemui/i.test(n.pacote)) && nos.every((n) => !n.pacote || /keyguard|systemui/i.test(n.pacote))) return { codigo: 'bloqueado' };
    if (nos.some((n) => /launcher/i.test(n.pacote))) return { codigo: 'naoAbriu' };
    return { codigo: 'aviso' };
  }
  const falhou = (loja, codigo) => ({ loja, produtos: [], codigo, motivo: L.fraseDoMotivo(loja, codigo) });
  async function protegido(loja, fn) {
    try { return await comTela(fn); }
    catch (e) {
      log(`! apps: ${loja}: ${e.message}`);
      return falhou(loja, e.codigo || 'celular');
    }
  }
  const juntar = (mapa, lista) => {
    let novos = 0;
    for (const p of lista) {
      const k = p.produto.toLowerCase() + '|' + p.preco;
      const antes = mapa.get(k);
      if (!antes) { mapa.set(k, p); novos++; } else if (!antes.validade && p.validade) antes.validade = p.validade;
    }
    return novos;
  };

  async function voltarTopo() {
    for (let i = 0; i < 5; i++) { await sh('input swipe 540 700 540 2000 130'); await esperar(450); }
    await esperar(700);
  }
  async function lerLista(loja, { maxTelas = MAX_TELAS_MERCADO, paciencia = 3, topo = true } = {}) {
    const achados = new Map();
    const juntarAqui = (lista) => {
      let novos = 0;
      for (const p of lista) {
        const k = p.produto.toLowerCase() + '|' + p.preco;
        const antes = achados.get(k);
        if (!antes) { achados.set(k, p); novos++; } else if (!antes.validade && p.validade) antes.validade = p.validade;
      }
      return novos;
    };
    if (topo) await voltarTopo();
    let paradas = 0;
    for (let t = 0; t < maxTelas && paradas < paciencia; t++) {
      const v = await olhar(loja);
      await registrarFechou(loja, v);
      if (v.codigo) { if (achados.size) break; throw Object.assign(new Error(v.codigo), { codigo: v.codigo }); }
      const pedido = L.pedidoDaTela(v.nos);
      if (pedido) throw Object.assign(new Error(pedido), { codigo: pedido });
      const lidos = L.lerOfertas(loja, v.nos, { agora: agora() });
      paradas = juntarAqui(lidos) ? 0 : paradas + 1;
      if (t + 1 < maxTelas && paradas < paciencia) {
        await sh('input swipe 540 1800 540 700 450');
        await esperar(1200);
      }
    }
    return [...achados.values()];
  }
  /** Quando o app não abre: grava no log o que o aparelho mostra, para achar a causa. Nunca lança. */
  async function diagnosticoNaoAbriu(loja) {
    const pacote = LOJAS_APP[loja].pacote;
    const tentar = async (rotulo, comando, filtro = (t) => t) => {
      try { log(`! apps: ${loja}: diagnóstico ${rotulo}: ${filtro(String(await sh(comando) || '')).trim().replace(/\s*\n\s*/g, ' | ').slice(0, 600) || '(vazio)'}`); }
      catch (e) { log(`! apps: ${loja}: diagnóstico ${rotulo} falhou: ${String((e && e.message) || e).slice(0, 120)}`); }
    };
    await tentar('foco', 'dumpsys window | grep -E "mCurrentFocus|mFocusedApp"');
    await tentar('instalado', `pm list packages ${pacote}`);
    await tentar('crash', `logcat -d -b crash | grep ${pacote}`, (t) => t.split(/\r?\n/).filter(Boolean).slice(-5).join('\n'));
  }
  /** App que já tinha aberto e voltou ao launcher no meio da leitura: mesmo diagnóstico, uma vez por leitura. */
  async function registrarFechou(loja, v) {
    if (!v || v.codigo !== 'naoAbriu') return;
    const dono = contextoTela.getStore();
    if (dono) { dono.fechou = dono.fechou || new Set(); if (dono.fechou.has(loja)) return; dono.fechou.add(loja); }
    log(`! apps: ${loja}: o app fechou durante a leitura (voltou ao launcher)`);
    await diagnosticoNaoAbriu(loja);
  }
  async function abrirApp(loja) {
    const l = LOJAS_APP[loja];
    const abrir = async () => { await sh(`monkey -p ${l.pacote} -c android.intent.category.LAUNCHER 1`); await esperar(ESPERA_ABRIR_APP); };
    // processo preso de uma leitura anterior costuma voltar ao launcher sem abrir: começa do zero
    try { await sh(`am force-stop ${l.pacote}`); } catch { /* sem force-stop a abertura segue */ }
    await abrir();
    let aberturas = 1;
    for (let i = 0; i < 12; i++) {
      const v = await olhar(loja);
      if (v.codigo === 'naoAbriu' && aberturas < TENTATIVAS_ABRIR_APP) {
        aberturas++;
        await abrir();
        continue;
      }
      if (v.codigo === 'naoAbriu') await diagnosticoNaoAbriu(loja);
      if (v.codigo) throw Object.assign(new Error(v.codigo), { codigo: v.codigo });
      const pedido = L.pedidoDaTela(v.nos);
      if (pedido) throw Object.assign(new Error(pedido), { codigo: pedido });
      const nos = v.nos;
      if (loja === 'fort') {
        if (nos.some((n) => /^Selecione sua loja preferida/.test(n.desc))) {
          const cartao = nos.filter((n) => n.clicavel && !n.desc && !n.texto && n.x2 - n.x1 > 800 && n.y2 - n.y1 > 250).sort((a, b) => a.y1 - b.y1)[0];
          if (cartao) { await tocarEm(cartao, 4000); continue; }
        }
        if (nos.some((n) => n.desc === 'Selecione uma loja')) {
          const lojaNo = nos.find((n) => n.clicavel && /^Rio do Sul\b/.test(n.desc));
          if (lojaNo) { await tocarEm(lojaNo, 4000); continue; }
          await sh('input swipe 540 1800 540 900 450'); await esperar(2000); continue;
        }
      }
      return nos;
    }
    return telaOuFalha(loja);
  }
  /** Lê as páginas do encarte que está aberto, da atual até o fim. Nunca lança: erro vira parou 'erro'. */
  async function lerPaginas(loja, { modo, maxPaginas }) {
    const { gestos, espera } = GESTOS_ENCARTE[modo] || GESTOS_ENCARTE.horizontal;
    const capturas = [], vistos = new Set(), digests = {};
    let parou = 'fim', puladas = 0;
    const memoria = paginasLidas ? (paginasLidas[loja] || {}) : null;
    const janela = limites.diasLidas * 86400000;
    const guardar = async () => {
      const buf = await tirarPrint();
      if (!buf || !buf.length) return false;
      const d = digest(buf);
      if (vistos.has(d)) return false;
      vistos.add(d);
      // já lida nos últimos dias: conta para virar a página e achar o fim, mas não vai para a leitura
      if (memoria && typeof memoria[d] === 'number' && agora() - memoria[d] < janela) { puladas++; return true; }
      const arq = await salvarCaptura(loja, buf);
      capturas.push(arq); digests[arq] = d; // só vira "lida" em marcarLidas, depois da leitura da imagem dar certo
      return true;
    };
    try {
      if (!(await guardar())) return { capturas, digests, puladas, parou: 'erro' };
      for (;;) {
        let tela = null;
        try { tela = await capturarTela(); } catch { /* sem a árvore da tela: o digest decide */ }
        const ind = indicadorDePagina(tela);
        if (ind && ind.n >= ind.m) { parou = 'fim'; break; }
        if (vistos.size >= maxPaginas) { parou = 'teto'; break; }
        let virou = false;
        // se a página não mudar, um 2º gesto antes de concluir que acabou
        for (const g of gestos) {
          await sh(g); await esperar(espera);
          if (await guardar()) { virou = true; break; }
        }
        if (!virou) { parou = 'repetiu'; break; }
      }
    } catch (e) {
      log(`! apps: encarte ${loja}: ${e.message}`);
      parou = 'erro';
    }
    return { capturas, digests, puladas, parou };
  }
  /** Tira do estado os digests com mais de `diasLidas` dias e deixa só os `maxDigests` mais recentes da loja. */
  function podarLidas(loja) {
    const memoria = paginasLidas && paginasLidas[loja];
    if (!memoria) return;
    const corte = agora() - limites.diasLidas * 86400000;
    const vivos = Object.entries(memoria).filter(([, t]) => typeof t === 'number' && t > corte).sort((a, b) => b[1] - a[1]).slice(0, limites.maxDigests);
    for (const k of Object.keys(memoria)) delete memoria[k];
    for (const [k, t] of vivos) memoria[k] = t;
  }
  /** Marca páginas como lidas (digest -> agora) e poda. Só para as que a leitura da imagem concluiu. */
  function marcarLidas(loja, digests = []) {
    if (!paginasLidas) return 0;
    const memoria = (paginasLidas[loja] = paginasLidas[loja] || {});
    let n = 0;
    for (const d of digests) if (d) { memoria[d] = agora(); n++; }
    podarLidas(loja);
    return n;
  }
  /**
   * Leitor único de encartes (Fort, Catarinão, Brasil). `encartes` é a lista (cartões, linhas ou o
   * Jornal), `abrir(item)` abre um e `voltar(item)` volta à lista. Vira as páginas até o fim e para por
   * "N de M" chegando a M, imagem repetida (depois de 2 gestos) ou teto de páginas. Lê até
   * `maxEncartes` da lista. Devolve as capturas e o resumo { encartes, paginas, puladas, parou, porEncarte } (puladas: páginas já lidas na semana, que não geram captura),
   * com parou em fim | repetiu | teto | erro (o pior vence), ou null se não havia encarte.
   */
  async function lerEncarte(loja, { modo = 'horizontal', encartes = [null], abrir = async () => {}, voltar = async () => {}, maxPaginas = limites.maxPaginas, maxEncartes = limites.maxEncartes } = {}) {
    const lista = encartes.slice(0, maxEncartes);
    const capturas = [], porEncarte = [], digests = {};
    let motivos = encartes.length > lista.length ? ['teto'] : [];
    for (const item of lista) {
      let r = { capturas: [], digests: {}, puladas: 0, parou: 'erro' };
      try { await abrir(item); r = await lerPaginas(loja, { modo, maxPaginas }); }
      catch (e) { log(`! apps: encarte ${loja}: ${e.message}`); }
      try { await voltar(item); } catch (e) { log(`! apps: encarte ${loja}: não voltei à lista: ${e.message}`); r.parou = 'erro'; }
      capturas.push(...r.capturas); Object.assign(digests, r.digests);
      porEncarte.push({ paginas: r.capturas.length, puladas: r.puladas || 0, parou: r.parou });
      motivos.push(r.parou);
      if (r.parou === 'erro') break; // a tela está num estado desconhecido: não toca em mais nada
    }
    podarLidas(loja);
    const lidos = porEncarte.filter((e) => e.paginas + e.puladas > 0).length;
    const puladas = porEncarte.reduce((s, e) => s + e.puladas, 0);
    const resumo = { encartes: lidos, paginas: capturas.length, puladas, parou: MOTIVO_PIOR.find((m) => motivos.includes(m)) || null, porEncarte };
    log(`apps: ${loja}: encartes lidos ${resumo.encartes}, páginas ${resumo.paginas}${puladas ? `, já vistas ${puladas}` : ''}, parou: ${resumo.parou || 'sem encarte'}`);
    return { capturas, digests, resumo };
  }
  const cartoesDeFolheto = (ns) => ns.filter((n) => n.clicavel && n.y1 > 900 && n.x2 - n.x1 > 300 && n.y2 - n.y1 > 300).sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  const ROLAR_LISTA = 'input swipe 540 2000 540 560 500', PASSO_LISTA = 1440; // ~60% da tela
  let diaXmlFolhetos = null;
  /** Diagnóstico: o XML da tela de Folhetos, na 1ª leitura de cada dia. Sem pasta de logs, não grava. */
  function guardarXmlFolhetos() {
    try {
      if (!pastaLogs || !ultimoXml || !fs.existsSync(pastaLogs)) return;
      const dia = new Date(agora()).toLocaleDateString('sv', { timeZone: 'America/Sao_Paulo' });
      if (diaXmlFolhetos === dia) return;
      fs.writeFileSync(path.join(pastaLogs, 'fort-folhetos.xml'), ultimoXml);
      diaXmlFolhetos = dia;
    } catch (e) { log('! apps: fort: não gravei o XML dos folhetos: ' + e.message); }
  }
  /**
   * A tela de Folhetos rola: no 1º dump só aparecem os cartões de cima. Rola ~60% da tela até a lista
   * parar de crescer (ou chegar a maxEncartes) e devolve um item por cartão, com uma chave estável (o texto do
   * cartão, ou a posição absoluta acumulada pela rolagem) e `abrirCard`, que volta ao topo, rola até o cartão e toca.
   */
  async function listarFolhetos(primeira) {
    const cards = [], chaves = new Set();
    let nos = primeira, deslocado = 0, anteriores = cartoesDeFolheto(primeira), rolagens = 0;
    for (;;) {
      const visiveis = cartoesDeFolheto(nos);
      let novos = 0;
      for (const n of visiveis) {
        const texto = String(n.desc || n.texto || '').trim();
        const abs = n.y1 + deslocado;
        const chave = texto ? 'd:' + texto : 'p:' + Math.round(n.x1 / 40) + ',' + Math.round(abs / 40);
        if (chaves.has(chave)) continue;
        chaves.add(chave); novos++;
        cards.push({ chave, texto, rolagens, y1: n.y1, abs, x: n.x, y: n.y });
      }
      if ((rolagens > 0 && !novos) || cards.length >= limites.maxEncartes || rolagens >= 12) break;
      await sh(ROLAR_LISTA); await esperar(1500);
      nos = await telaOuFalha('fort');
      rolagens++;
      // lista que não mudou = não andou; senão, vale o tamanho do gesto (só serve para a chave por posição, quando o cartão não tem texto)
      const agoraVis = cartoesDeFolheto(nos);
      const igual = agoraVis.length === anteriores.length && agoraVis.every((n, i) => n.y1 === anteriores[i].y1);
      deslocado += igual ? 0 : PASSO_LISTA;
      anteriores = agoraVis;
    }
    log(`apps: fort: ${cards.length} encartes na lista (${cards.map((c) => c.texto || '(sem texto)').join(' | ')})`);
    const abrirCard = async (card) => {
      await voltarTopo();
      for (let i = 0; i < card.rolagens; i++) { await sh(ROLAR_LISTA); await esperar(1500); }
      const vis = cartoesDeFolheto(await telaOuFalha('fort'));
      const alvo = (card.texto && vis.find((n) => String(n.desc || n.texto || '').trim() === card.texto))
        || vis.sort((a, b) => Math.abs(a.y1 - card.y1) - Math.abs(b.y1 - card.y1))[0];
      if (!alvo) throw new Error('o cartão do encarte não apareceu na lista');
      await tocarEm(alvo, 4500);
    };
    return { cards, abrirCard };
  }
  async function lerFort() {
    let nos = await abrirApp('fort');
    let naPromo = nos.some((n) => n.desc === 'Promoções' && n.y1 < 300);
    if (!naPromo) {
      for (let i = 0; i < 4 && !naPromo; i++) {
        const aba = acharBotao(nos, /(^|\n)Promoções$/);
        if (aba) { await tocarEm(aba, 3500); nos = await esperarTela('fort', (ns) => ns.some((n) => n.desc === 'Promoções' && n.y1 < 300)); naPromo = nos.some((n) => n.desc === 'Promoções' && n.y1 < 300); }
        else { await sh('input keyevent BACK'); await esperar(2000); nos = await telaOuFalha('fort'); naPromo = nos.some((n) => n.desc === 'Promoções' && n.y1 < 300); }
      }
    }
    if (!naPromo) throw Object.assign(new Error('semCaminho'), { codigo: 'semCaminho' });
    const produtos = [];
    const todos = nos.find((n) => n.clicavel && n.desc === 'Todos');
    if (todos) { await tocarEm(todos, 1800); }
    produtos.push(...await lerLista('fort', { paciencia: 2 }));
    // Clube Mais e Folhetos (Jornal/encarte)
    let atual = await telaOuFalha('fort');
    const clube = acharBotao(atual, /^Clube$/);
    const capturas = [], digests = {};
    let encartes = null;
    if (clube) {
      await tocarEm(clube, 4000);
      let cn = await esperarTela('fort', (ns) => ns.some((n) => /Clube Mais|Ofertas do Clube Mais/.test(n.desc || '')));
      produtos.push(...await lerLista('fort', { paciencia: 2 }));
      await voltarTopo();
      cn = await telaOuFalha('fort');
      const folhetos = cn.find((n) => n.clicavel && /^Folhetos\b/.test(n.desc || '')) || cn.find((n) => n.clicavel && /^Folhetos/.test(n.desc || ''));
      if (folhetos) {
        await tocarEm(folhetos, 4000);
        const fnos = await esperarTela('fort', (ns) => ns.some((n) => /Encartes disponíveis/.test(n.desc || '')));
        guardarXmlFolhetos();
        const { cards, abrirCard } = await listarFolhetos(fnos);
        const lido = await lerEncarte('fort', {
          modo: 'vertical', encartes: cards,
          abrir: abrirCard,
          voltar: async () => {
            await sh('input keyevent BACK'); await esperar(2500);
            const volta = await telaOuFalha('fort');
            const aindaLista = volta.some((n) => /Encartes disponíveis/.test(n.desc || '')) || cartoesDeFolheto(volta).length > 0;
            if (!aindaLista) { await sh('input keyevent BACK'); await esperar(1500); }
          },
        });
        capturas.push(...lido.capturas); Object.assign(digests, lido.digests); encartes = lido.resumo;
      }
    }
    return { produtos, capturas, digests, encartes };
  }
  async function lerCatarinao() {
    let nos = await abrirApp('catarinao');
    if (!nos.some((n) => /^Promoções$/.test(n.texto || '') && n.y1 < 300)) {
      const p = nos.find((n) => /^Promoções$/.test(n.texto || '') && n.y1 > 300);
      if (p) { await tocarEm(p, 4000); nos = await esperarTela('catarinao', (ns) => ns.some((n) => /^Promoções$/.test(n.texto || '') && n.y1 < 300)); }
    }
    const tab = nos.find((n) => /^Em Promoção$/i.test(n.texto || '') && n.y1 > 0);
    if (tab) { await tocarEm(tab, 3000); nos = await esperarTela('catarinao', (ns) => ns.some((n) => /produtos encontrados/i.test(n.texto || '')) || ns.some((n) => /^Em Promoção$/i.test(n.texto || '')), { tentativas: 4, ms: 1200 }); }
    const produtos = await lerLista('catarinao', { paciencia: 5 });
    // Encartes (Jornal)
    await sh('input keyevent BACK'); await esperar(2500);
    nos = await telaOuFalha('catarinao');
    for (let i = 0; i < 3 && !nos.some((n) => /^Encartes$/.test(n.texto || '') && n.y1 > 500 && n.y1 < 1300); i++) {
      await sh('input keyevent BACK'); await esperar(1500); nos = await telaOuFalha('catarinao');
    }
    const capturas = [], digests = {};
    let encartes = null;
    const tile = nos.find((n) => /^Encartes$/.test(n.texto || '') && n.y1 > 500 && n.y1 < 1300);
    if (tile) {
      await tocarEm(tile, 3500);
      const en = await esperarTela('catarinao', (ns) => ns.some((n) => /OFERTAS DE DEZEMBRO|TABLÓIDE|PROMOÇÃO|FESTIVAL/i.test(n.texto || '')));
      const linhas = en.filter((n) => n.texto && /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9][A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9\s]{4,}$/.test(n.texto) && n.y1 > 400 && n.y1 < 2100 && !/^Novo$/.test(n.texto));
      const lido = await lerEncarte('catarinao', {
        modo: 'horizontal', encartes: linhas,
        abrir: async (linha) => {
          await tocarEm({ x: 540, y: linha.y }, 4500);
          for (let t = 0; t < 6; t++) {
            let d = null; try { d = await telaOuFalha('catarinao'); } catch { /* ainda carregando */ }
            if (d && !d.some((n) => /Carregando/.test(n.texto || ''))) break;
            await esperar(3000);
          }
        },
        voltar: async () => { await sh('input keyevent BACK'); await esperar(3000); },
      });
      capturas.push(...lido.capturas); Object.assign(digests, lido.digests); encartes = lido.resumo;
    }
    return { produtos, capturas, digests, encartes };
  }
  async function lerBrasil() {
    let nos = await abrirApp('brasilAtacadista');
    let naTela = nos.some((n) => /^Guia \d+ de \d+/i.test(n.desc || ''));
    if (!naTela) {
      const aba = acharBotao(nos, /^Descontos$/i);
      if (aba) { await tocarEm(aba, 3500); nos = await esperarTela('brasilAtacadista', (ns) => ns.some((n) => /^Guia \d+ de \d+/i.test(n.desc || ''))); naTela = nos.some((n) => /^Guia \d+ de \d+/i.test(n.desc || '')); }
    }
    if (!naTela) throw Object.assign(new Error('semCaminho'), { codigo: 'semCaminho' });
    const primeira = nos.find((n) => /^Guia \d+ de \d+/i.test(n.desc || ''));
    const total = Number((primeira.desc.match(/^Guia \d+ de (\d+)/i) || [])[1]) || 1;
    const produtos = [];
    for (let gi = 1; gi <= total; gi++) {
      const atual = await telaOuFalha('brasilAtacadista');
      const g = atual.find((n) => new RegExp('^Guia ' + gi + ' de ' + total + '\\b').test(n.desc || ''));
      if (!g && gi > 1) break;
      if (g) await tocarEm(g, 3000);
      produtos.push(...await lerLista('brasilAtacadista', { paciencia: 2 }));
    }
    // Jornal de ofertas (imagens)
    nos = await telaOuFalha('brasilAtacadista');
    let j = acharBotao(nos, /^Jornal$/i) || nos.find((n) => n.clicavel && /(^|\n)Jornal$/.test(n.desc || ''));
    let capturas = [], digests = {}, encartes = null;
    if (j) {
      // o Jornal é um encarte só, de rolagem vertical
      const lido = await lerEncarte('brasilAtacadista', { modo: 'vertical', encartes: [j], abrir: async (n) => { await tocarEm(n, 3500); await esperar(1500); } });
      capturas = lido.capturas; digests = lido.digests; encartes = lido.resumo;
    }
    return { produtos, capturas, digests, encartes };
  }
  /** Ofertas do app de um mercado (Promoções, Clube, todas as abas e Jornal/encarte) e rola até o fim. */
  function lerMercado(loja) {
    const l = LOJAS_APP[loja];
    if (!l || !l.mercado) throw new Error('não é app de mercado: ' + loja);
    return protegido(loja, async () => {
      const r = loja === 'fort' ? await lerFort() : loja === 'catarinao' ? await lerCatarinao() : await lerBrasil();
      const uniq = new Map();
      for (const p of r.produtos) { const k = p.produto.toLowerCase() + '|' + p.preco; if (!uniq.has(k)) uniq.set(k, p); }
      const produtos = [...uniq.values()];
      const capturas = r.capturas || [];
      if (!produtos.length && !capturas.length) return falhou(loja, 'semProduto');
      return { loja, produtos, capturas, digests: r.digests || {}, encartes: r.encartes || null, codigo: null, motivo: null };
    });
  }

  async function paginaDaLoja(loja, url, ler, telas) {
    const l = LOJAS_APP[loja];
    return protegido(loja, async () => {
      await sh(`am start -a android.intent.action.VIEW -d '${url}' -p ${l.pacote}`);
      await esperar(11000);
      const achados = new Map();
      for (let t = 0; t < telas; t++) {
        const v = await olhar(loja);
        await registrarFechou(loja, v);
        if (v.codigo) { if (achados.size) break; return falhou(loja, v.codigo); }
        if (!achados.size) { const pedido = L.pedidoDaTela(v.nos); if (pedido) return falhou(loja, pedido); }
        juntar(achados, ler(loja, v.nos));
        if (t + 1 < telas) { await sh('input swipe 540 1800 540 800 450'); await esperar(3000); }
      }
      if (!achados.size) return falhou(loja, 'semProduto');
      return { loja, produtos: [...achados.values()], codigo: null, motivo: null };
    });
  }
  /** Produtos com preço que o app de uma loja mostra para o termo. */
  function buscarNaLoja(loja, termo) {
    const l = LOJAS_APP[loja];
    if (!l || l.mercado) throw new Error('não é app de loja: ' + loja);
    return paginaDaLoja(loja, l.busca(codificar(termo)), L.lerBusca, 3);
  }
  /** Página de promoções do app de uma loja. */
  function promocoesDaLoja(loja) {
    const l = LOJAS_APP[loja];
    if (!l || l.mercado) throw new Error('não é app de loja: ' + loja);
    return paginaDaLoja(loja, l.promocoes, L.lerPromocoes, 3);
  }

  // Formatos antigos, ainda usados pelas compras (compras-apps.js).
  async function ofertasDoApp(loja) {
    const r = await lerMercado(loja);
    return { loja, ofertas: r.produtos, motivo: r.motivo };
  }
  async function pesquisar(loja, termo) {
    const r = await buscarNaLoja(loja, termo);
    const motivo = { semProduto: null, celular: 'indisponivel' };
    return { loja, produtos: r.produtos.slice(0, 20).map((p) => ({ nome: p.produto, preco: Math.round(p.preco * 100) })), motivo: r.codigo && r.codigo in motivo ? motivo[r.codigo] : r.codigo };
  }
  /**
   * Preço na tela ("R$ 22,96") junto com o texto de produto mais próximo acima dele. Com a loja
   * informada, usa o leitor próprio do app; sem ela, o casamento genérico por posição.
   */
  function produtosDaTela(tela, loja = null) {
    if (loja) return L.lerBusca(loja, tela);
    const decodificar = (t) => String(t || '')
      .replace(/\[space\]|\[gap_currency\]/gi, ' ').replace(/\[decimals\]/gi, ',')
      .replace(/\[thousands\]/gi, '.').replace(/\[currency\]/gi, 'R$').replace(/\s+/g, ' ').trim();
    const itens = tela.map((n) => ({ ...n, texto: decodificar(n.texto) }));
    const produtos = [], usados = new Set();
    const titulo = (t) => t.length >= 20 && !/^R\$/.test(t)
      && !/^(ver loja|anúncio|mais lojas|filtro|relevância|cupom|com cupom|frete|ofertas?|enviado|entrega|-?\d+ ?%$|\d+\s*vendid)/i.test(t)
      && !/^\W*!|avali|avaliação|\d+[.,]?\d*\s*mil\s*avali/i.test(t)
      && !/salvar um produto|patrocinad|feedback|ver informa|adicionar ao carrinho|comprar agora|lista de desejos|compartilhar|compartilhe|avalia[çc][õo]es do produto/i.test(t);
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
  /** Tela de pedidos/entregas do app: linhas com nome do pedido e situação. */
  async function pedidos(loja) {
    const l = LOJAS_APP[loja];
    if (!l) throw new Error('loja desconhecida: ' + loja);
    try {
      return await comTela(async () => {
        await sh(`monkey -p ${l.pacote} -c android.intent.category.LAUNCHER 1`);
        await esperar(9000);
        let v = await olhar(loja);
        await registrarFechou(loja, v);
        if (v.codigo) return { loja, itens: [], motivo: v.codigo };
        const alvo = v.nos.find((n) => temTexto(n, /^(meus pedidos|minhas compras|compras|pedidos)$/i) && n.y2 > n.y1);
        if (!alvo) return { loja, itens: [], motivo: exigeLogin(v.nos) ? 'login' : 'sem-entrada-de-pedidos' };
        await tocar(alvo.x, alvo.y);
        await esperar(8000);
        v = await olhar(loja);
        await registrarFechou(loja, v);
        if (v.codigo) return { loja, itens: [], motivo: v.codigo };
        if (exigeLogin(v.nos)) return { loja, itens: [], motivo: 'login' };
        return { loja, itens: itensDeEntrega(v.nos), motivo: null };
      });
    } catch (e) { log(`! apps: ${loja}: ${e.message}`); return { loja, itens: [], motivo: 'indisponivel' }; }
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
  return { disponivel, capturarTela, comTela, lerMercado, buscarNaLoja, promocoesDaLoja, ofertasDoApp, pesquisar, pedidos, lerEncarte, marcarLidas, produtosDaTela, itensDeEntrega, exigeLogin, tocar, sh, agora };
}
module.exports = { criarAppsCelular, indicadorDePagina, digestDaPagina, LIMITES_ENCARTE, LOJAS_APP, MERCADOS, LOJAS, CAMINHOS, codificar, MAX_TELAS_MERCADO };
