'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');
/**
 * Leitura dos apps de mercado e de loja INSTALADOS no celular, pelo ADB do próprio S20.
 * O que este módulo faz: abre o app, rola, lê o texto da tela e, nas lojas, abre a busca por link.
 * O que ele nunca faz: login, senha, carrinho, compra ou pagamento. Os únicos toques são os de
 * chegar às ofertas do mercado (escolher a loja do Fort e a aba de ofertas), e só com o app
 * em primeiro plano. A tela fica acesa no brilho mínimo durante a leitura e é apagada no fim; o prazo
 * de apagar sozinha é esticado só nesse período e devolvido depois.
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
const { criarFalhasApps } = require('./falhas-apps');

const LOJAS_APP = {
  shopee: { pacote: 'com.shopee.br', nome: 'Shopee', busca: (q) => `https://shopee.com.br/search?keyword=${q}&sortBy=price&order=asc`, promocoes: 'https://shopee.com.br/flash_sale' },
  mercadoLivre: { pacote: 'com.mercadolibre', nome: 'Mercado Livre', busca: (q) => `https://lista.mercadolivre.com.br/${q}_OrderId_PRICE`, promocoes: 'https://www.mercadolivre.com.br/ofertas/supermercado' },
  amazon: { pacote: 'com.amazon.mShop.android.shopping', nome: 'Amazon', busca: (q) => `https://www.amazon.com.br/s?k=${q}&s=price-asc-rank`, promocoes: 'https://www.amazon.com.br/deals?bubble-id=deals-collection-grocery' },
  brasilAtacadista: { pacote: 'com.valedesconto.clubebrasilatacadista', nome: 'Brasil Atacadista', mercado: true },
  fort: { pacote: 'br.com.clubemaiscomperfort', nome: 'Fort (Clube Mais)', mercado: true, lojaInicial: 'Rio do Sul' },
  catarinao: { pacote: 'br.com.sysmo.b2c.nardelli', nome: 'Catarinão', mercado: true },
};
/**
 * As páginas de promoção de cada loja (mercado, limpeza, higiene e bebê), medidas no aparelho em 23/12/2026. Cada app é de um jeito:
 * - Amazon: um link por departamento. Colunas com o botão do carrinho nas pontas; o dedo desce no vão entre elas (x=540). A
 *   árvore da tela traz também a linha seguinte, então cada tela anda dois gestos. A lista cresce sozinha até um botão "Ver mais ofertas".
 * - Mercado Livre: um link por lista de ofertas do Full Super. Se o link mudar, chega-se por toques: `icone` na vitrine e "Ver mais".
 * - Shopee: uma página só (oferta relâmpago), com abas; a do mercado é a `aba` "Mercado e Pets". Não há aba de limpeza.
 * `telas` é o limite por página: as listas da Amazon passam de cem produtos.
 */
const ML_OFERTAS = (nome) => `https://lista.mercadolivre.com.br/supermercado/market/_Deal_${nome}_Container_${nome}`;
const PROMOCOES = {
  amazon: { gesto: 'input swipe 540 1900 540 900 400; sleep 0.5; input swipe 540 1900 540 900 400', espera: 1300, maisOfertas: /^Ver mais ofertas$/,
    paginas: [['Alimentos', 'grocery'], ['Limpeza e cuidados pessoais', 'health-and-personal-care'], ['Bebês', 'baby'], ['Beleza', 'beauty']]
      .map(([nome, id]) => ({ nome, url: `https://www.amazon.com.br/deals?bubble-id=deals-collection-${id}`, telas: 15 })) },
  mercadoLivre: { gesto: 'input swipe 540 1900 540 700 450', espera: 1500,
    paginas: [['Mercearia', 'cpg-ofertas-mercearia', 'Mercearia'], ['Limpeza', 'cpg-limpeza-ofertas', 'Limpeza'], ['Higiene e cuidados pessoais', 'cpg-higiene-e-beleza-ofertas-v2', 'Higiene e Cuidados Pessoais'], ['Bebês', 'cpg-ofertas-bebes', 'Bebês e Crianças']]
      .map(([nome, id, icone]) => ({ nome, url: ML_OFERTAS(id), icone, telas: 20 })) },
  shopee: { gesto: 'input swipe 600 1900 600 900 500', espera: 1500,
    paginas: ['Mercado e Pets', 'Beleza e Cuidado Pessoal', 'Cuidados para o Bebê'].map((aba) => ({ nome: aba, url: LOJAS_APP.shopee.promocoes, aba, telas: 15 })) },
};
/** Teto de promoções por loja e quantas telas seguidas sem novidade encerram uma página. */
const MAX_PROMOCOES = 500, PACIENCIA_PROMOCOES = 3;
const MERCADOS = ['fort', 'catarinao', 'brasilAtacadista'];
const LOJAS = ['amazon', 'mercadoLivre', 'shopee'];
const RE_PRECO = /^R\$\s*(\d{1,3}(?:\.\d{3})*|\d+),\d{2}$/;
const FALAR_LOGIN = /entrar|fazer login|continuar com|acessar minha conta|e-?mail,?\s*(telefone|senha)/i;
const MAX_TELAS = 15;
const MAX_TELAS_MERCADO = 150;

/** Limites e gestos do leitor de encartes (lerEncarte). */
const LIMITES_ENCARTE = { maxPaginas: 30, maxEncartes: 8, diasLidas: 7, maxDigests: 300 };
// ESPERA_ABRIR_APP: tempo dado ao app para sair do launcher; ESPERA_PRONTO: depois disso, até aparecer o sinal próprio dele
const TENTATIVAS_ABRIR_APP = 2, ESPERA_ABRIR_APP = 12000, ESPERA_PRONTO = 30000, PASSO_ABRIR_APP = 2000;
/**
 * O S20 não tem senha, mas apaga a tela depois de 30 s sem toque, e a leitura passa mais que isso parada.
 * Durante a leitura o prazo vira TELA_LEITURA. O número é incomum de propósito: se a ponte cair no meio, a leitura
 * seguinte reconhece o resto e devolve o prazo guardado em disco (ou TELA_NORMAL).
 */
const TELA_LEITURA = '601000', TELA_NORMAL = '30000', TENTATIVAS_LIBERAR = 5;
/** O sinal de que cada mercado terminou de carregar. Cada app tem o seu. */
const PRONTO = {
  fort: (nos) => nos.some((n) => /(^|\n)Promoções$/.test(n.desc || '')),
  catarinao: (nos) => nos.some((n) => n.texto === 'Promoções') && nos.some((n) => n.texto === 'Encartes' || /^Em Promoção$/i.test(n.texto || '')),
  brasilAtacadista: (nos) => nos.some((n) => /^Guia \d+ de \d+/i.test(n.desc || '') || (n.clicavel && /^Descontos$/i.test(n.desc || ''))),
};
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
/** Foto sem conteúdo (tela apagada ou em branco): no miolo, toda linha tem uma cor só. Na dúvida, false. */
function fotoVazia(buf, margem = 150) {
  try {
    if (!buf || buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return false;
    const largura = buf.readUInt32BE(16), altura = buf.readUInt32BE(20), canais = { 0: 1, 2: 3, 4: 2, 6: 4 }[buf[25]];
    if (buf[24] !== 8 || !canais || buf[28] || altura < margem * 2 + 50) return false;
    const partes = [];
    for (let o = 8; o + 8 <= buf.length;) {
      const n = buf.readUInt32BE(o), nome = buf.toString('latin1', o + 4, o + 8);
      if (nome === 'IDAT') partes.push(buf.subarray(o + 8, o + 8 + n));
      if (nome === 'IEND') break;
      o += 12 + n;
    }
    const cru = zlib.inflateSync(Buffer.concat(partes)), linha = 1 + largura * canais;
    if (cru.length < linha * altura) return false;
    // linhas ainda filtradas: numa cor só, do 2º pixel em diante todos os pixels são iguais em qualquer filtro
    for (let y = margem; y < altura - margem; y++) {
      const i = y * linha + 1 + canais;
      for (let x = i + canais; x < (y + 1) * linha; x++) if (cru[x] !== cru[x - canais]) return false;
    }
    return true;
  } catch { return false; }
}
/**
 * O encarte do Fort abre numa folha por cima da lista, e a borda dela deixa ver a lista atrás: com a lista rolada, a mesma
 * página muda 8 linhas em volta de y=250 (medido em 22/12/2026). A impressão digital do Fort começa abaixo disso.
 */
const MARGEM_TOPO = { fort: 300 };
/** A rolagem do Jornal às vezes dispara e a foto seguinte não se encosta na anterior: volta uns 480 px e fotografa o que ficou no meio. */
const VOLTAR_UM_POUCO = 'input swipe 540 900 540 1400 500';
/** O último cartão do Jornal termina acima do menu de baixo: a lista acabou mesmo (medido em 22/12/2026: 1984 e 1998). */
function fimDoJornal(nos) {
  const menu = (nos || []).find((n) => /(^|\n)Jornal$/.test(n.desc || '') && n.clicavel && n.y1 > 1800);
  const cartoes = (nos || []).filter((n) => n.clicavel && n.x2 - n.x1 > 800 && n.y1 >= 200);
  return !!menu && cartoes.length > 0 && Math.max(...cartoes.map((n) => n.y2)) <= menu.y1;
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

function criarAppsCelular({ adb = 'adb', serial = process.env.ANDROID_SERIAL || '127.0.0.1:5555', log = () => {}, esperar = (ms) => new Promise((r) => setTimeout(r, ms)), agora = Date.now, rodar = null, pastaCapturas = null, arquivoTempoDeTela = null, capturarPng = null, limitesEncarte = {}, paginasLidas = null, pastaLogs = null, fotos = null, trava = null, aoUsar = () => {}, pontos = null, parar = () => null } = {}) {
  // pontos (só o leitor separado usa): { ler(loja), salvar(loja, ponto) } guarda até onde a leitura foi, para um processo
  // novo continuar. parar(): código quando alguém cancelou a leitura; conferido a cada tela.
  const falhas = criarFalhasApps({ pasta: pastaLogs ? path.join(pastaLogs, 'falhas-apps') : null, agora, log });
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
  /** Com a trava em arquivo (tela-trava.js), só quem está com ela mexe no celular. */
  function exigirTrava() {
    if (trava && !trava.ehMinha()) throw Object.assign(new Error('sem a trava da tela: outro programa está com o celular'), { codigo: 'celular' });
  }
  async function executar(args) {
    if (args[0] !== 'get-state') exigirTrava();
    try { const r = await chamar(args); aoUsar(); return r; }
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
  /** Bateria e tela, só para informar. É consulta: não toca na tela e por isso não espera a trava. */
  async function situacaoDoAparelho() {
    const t = await chamar(['shell', 'dumpsys battery | grep -E "level|powered: true"; dumpsys power | grep mWakefulness=; true']);
    const nivel = /level: (\d+)/.exec(t), tela = /mWakefulness=(\w+)/.exec(t);
    return { bateria: nivel ? Number(nivel[1]) : null, naTomada: /powered: true/.test(t), tela: tela ? (tela[1] === 'Awake' ? 'acesa' : 'apagada') : null };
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
  // o prazo normal de apagar a tela, para devolver mesmo se a ponte cair no meio
  const arquivoPrazo = arquivoTempoDeTela;
  const pastaImagens = pastaCapturas || path.join(os.tmpdir(), 'ponte-encartes');
  const digest = digestDaPagina;
  let seqImagem = 0;
  const tirarPrint = async () => { exigirTrava(); return fotografar(); };
  const fotografar = capturarPng || (rodar ? async () => Buffer.from('captura-falsa') : () => new Promise((ok, falha) => {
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
   * apaga a tela e devolve o brilho e o tempo de tela ao que eram. Nenhuma outra configuração do Android é tocada.
   */
  async function comTela(fn) {
    if (donoDaTela && contextoTela.getStore() === donoDaTela) return fn();
    return naVez(() => lerComTela(fn));
  }
  /** Um de cada vez neste processo e, com a trava em arquivo, entre os processos. */
  async function naVez(fn, pegar = () => trava.pegar({ aoEsperar: aoUsar })) {
    const anterior = depoisDaTela;
    let liberar;
    depoisDaTela = new Promise((resolve) => { liberar = resolve; });
    await anterior;
    donoDaTela = {};
    try {
      const posse = trava ? await pegar() : { herdada: null };
      if (!posse) return false;
      return await contextoTela.run(donoDaTela, async () => { await devolverTela(posse.herdada); return fn(); });
    } finally { if (trava) trava.soltar(); donoDaTela = null; liberar(); }
  }
  /** Devolve os ajustes de tela que um processo morto deixou mudados (vêm escritos na trava dele). */
  async function devolverTela(t) {
    if (!t) return;
    try {
      if (/^\d{4,}$/.test(t.prazo) && t.prazo !== TELA_LEITURA) await sh('settings put system screen_off_timeout ' + t.prazo);
      if (/^\d{1,3}$/.test(t.brilho)) await sh('settings put system screen_brightness ' + t.brilho);
      if (/^[01]$/.test(t.modo)) await sh('settings put system screen_brightness_mode ' + t.modo);
      log('apps: brilho e tempo de tela devolvidos depois de uma leitura interrompida');
    } catch (e) { log('! apps: não devolvi os ajustes de tela: ' + e.message); }
  }
  /** O processo vai sair com uma leitura aberta: devolve a tela agora, apaga e solta a trava. */
  async function largarTela() {
    if (!trava || !trava.ehMinha()) return false;
    await devolverTela(trava.ler()?.tela);
    try { await sh('input keyevent HOME; input keyevent SLEEP'); } catch { /* o próximo a usar a tela confere */ }
    trava.soltar();
    return true;
  }

  /** A tela agora: { acesa, trancada, senha }. null = o celular não disse (nunca presumir). */
  async function estadoDaTela() {
    const t = await sh('dumpsys power | grep mWakefulness=; dumpsys window policy | grep -E "^ +(showing|secure)="; true');
    const ler = (re) => { const m = re.exec(t); return m ? m[1] : null; };
    const acorda = ler(/mWakefulness=(\w+)/), mostra = ler(/\bshowing=(true|false)/), senha = ler(/\bsecure=(true|false)/);
    return { acesa: acorda && acorda === 'Awake', trancada: mostra && mostra === 'true', senha: senha === 'true' };
  }
  /**
   * Acende e libera a tela, conferindo em vez de esperar um tempo fixo. Sem senha basta deslizar.
   * Só diz "bloqueado" quando há senha de verdade; se não liberar, "telaApagada".
   */
  async function liberarTela() {
    for (let i = 0; i < TENTATIVAS_LIBERAR; i++) {
      await sh('input keyevent KEYCODE_WAKEUP');
      await esperar(1200);
      await sh('wm dismiss-keyguard');
      await esperar(1500);
      const e = await estadoDaTela();
      if (e.acesa === null || (e.acesa && !e.trancada)) return;
      if (e.trancada && e.senha) throw Object.assign(new Error('a tela tem senha'), { codigo: 'bloqueado' });
      if (e.acesa && e.trancada) { await sh('input swipe 540 1900 540 500 250'); await esperar(1200); }
    }
    const fim = await estadoDaTela();
    if (fim.acesa && !fim.trancada) return;
    throw Object.assign(new Error(`a tela não liberou depois de ${TENTATIVAS_LIBERAR} tentativas`), { codigo: 'telaApagada' });
  }
  /** Guarda o prazo normal de apagar a tela e estica durante a leitura. Devolve o valor a restaurar ('' = não mexer). */
  async function esticarTela() {
    let antes = (await sh('settings get system screen_off_timeout')).trim();
    if (antes === TELA_LEITURA) antes = prazoGuardado() || TELA_NORMAL; // resto de uma leitura interrompida
    if (!/^\d{4,}$/.test(antes)) return '';
    if (arquivoPrazo) try { fs.writeFileSync(arquivoPrazo, antes); } catch (e) { log('! apps: não guardei o tempo de tela: ' + e.message); }
    await sh('settings put system screen_off_timeout ' + TELA_LEITURA);
    return antes;
  }
  function prazoGuardado() {
    try { const v = fs.readFileSync(arquivoPrazo, 'utf8').trim(); return /^\d{4,}$/.test(v) && v !== TELA_LEITURA ? v : ''; } catch { return ''; }
  }
  /** Ao ligar: se a última leitura caiu no meio, devolve o tempo de tela. Sem leitura em curso e sem resto, não faz nada. */
  async function restaurarTela() {
    if (donoDaTela) return false;
    if (trava) return naVez(conferirPrazo, () => trava.tentar()).catch((e) => { log('! apps: não conferi o tempo de tela: ' + e.message); return false; });
    return conferirPrazo();
  }
  async function conferirPrazo() {
    const outraLeitura = () => donoDaTela && contextoTela.getStore() !== donoDaTela;
    try {
      if ((await sh('settings get system screen_off_timeout')).trim() !== TELA_LEITURA || outraLeitura()) return false;
      await sh('settings put system screen_off_timeout ' + (prazoGuardado() || TELA_NORMAL));
      log('apps: tempo de tela devolvido depois de uma leitura interrompida');
      return true;
    } catch (e) { log('! apps: não conferi o tempo de tela: ' + e.message); return false; }
  }

  async function lerComTela(fn) {
    let modo = '', brilho = '', prazo = '';
    try {
      try {
        modo = (await sh('settings get system screen_brightness_mode')).trim();
        brilho = (await sh('settings get system screen_brightness')).trim();
      } catch { throw Object.assign(new Error('sem resposta do celular'), { codigo: 'celular' }); }
      // brilho 1 no modo manual é resto de uma leitura interrompida: o normal é o automático
      if (modo === '0' && brilho === '1') modo = '1';
      await sh('settings put system screen_brightness_mode 0; settings put system screen_brightness 1');
      if (trava) trava.anotar({ modo, brilho, prazo: '' });
      prazo = await esticarTela();
      if (trava) trava.anotar({ modo, brilho, prazo });
      await liberarTela();
      return await fn();
    } finally {
      if (trava && !trava.ehMinha()) { log('! apps: outro programa assumiu a tela; ele devolve os ajustes'); prazo = brilho = modo = ''; }
      try { if (prazo) await sh('settings put system screen_off_timeout ' + prazo); } catch (e) { log('! apps: não devolvi o tempo de tela: ' + e.message); }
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
    const parada = parar();
    if (parada) return { codigo: parada };
    let nos = await capturarTela();
    const pacote = LOJAS_APP[loja].pacote;
    // só o sistema na tela: apagou, está na de deslizar ou a barra de notificações desceu. Libera e olha de novo.
    const soSistema = () => nos.some((n) => /keyguard|systemui/i.test(n.pacote)) && nos.every((n) => !n.pacote || /keyguard|systemui/i.test(n.pacote));
    for (let i = 0; i < 2 && soSistema(); i++) {
      log(`! apps: ${loja}: a tela apagou ou foi coberta; liberando e seguindo`);
      try { await liberarTela(); } catch (e) { if (e.codigo) return { codigo: e.codigo }; throw e; }
      await sh('cmd statusbar collapse');
      await esperar(1000);
      nos = await capturarTela();
    }
    if (nos.some((n) => n.pacote === pacote)) return { nos };
    if (soSistema()) return { codigo: 'telaApagada' };
    if (nos.some((n) => /launcher/i.test(n.pacote))) return { codigo: 'naoAbriu' };
    return { codigo: 'aviso' };
  }
  const falhou = (loja, codigo) => ({ loja, produtos: [], codigo, motivo: L.fraseDoMotivo(loja, codigo) });
  async function protegido(loja, fn) {
    try { return await comTela(fn); }
    catch (e) {
      log(`! apps: ${loja}: ${e.message}`);
      return { ...falhou(loja, e.codigo || 'celular'), ...(e.evidencia ? { evidencia: e.evidencia } : {}), ...(e.abriu ? { abriu: true } : {}) };
    }
  }
  /** A última foto e a árvore da tela no momento da falha (antes de apagar a tela). Nunca lança. */
  async function provaDaFalha(loja, codigo) {
    if (!pastaLogs) return null;
    let png = null;
    if (codigo !== 'bloqueado') try { png = await tirarPrint(); } catch { /* sem foto, fica a árvore */ }
    return falhas.guardar({ loja, codigo, png, xml: ultimoXml });
  }
  /** Roda a leitura dentro da tela ligada; se ela falhar, guarda a prova antes de a tela apagar. */
  const lerComProva = (loja, fn) => protegido(loja, async () => {
    try { return await fn(); }
    catch (e) { e.evidencia = await provaDaFalha(loja, e.codigo || 'celular'); throw e; }
  });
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
  /**
   * Rola uma lista de ofertas até o fim e devolve { produtos, parou, total }. Falha no meio não joga fora o que já foi
   * lido: `parou` traz o código dela. `totalDe` lê o total que o app mostra (só alguns mostram).
   */
  async function lerLista(loja, { maxTelas = MAX_TELAS_MERCADO, paciencia = 3, topo = true, totalDe = null } = {}) {
    const achados = new Map();
    let paradas = 0, parou = 'teto', total = null, limite = maxTelas;
    if (topo) await voltarTopo();
    for (let t = 0; t < limite; t++) {
      let codigo, nos;
      try {
        const v = await olhar(loja);
        await registrarFechou(loja, v);
        nos = v.nos;
        codigo = v.codigo || L.pedidoDaTela(nos);
        if (codigo) throw Object.assign(new Error(codigo), { codigo });
      } catch (e) {
        if (!achados.size) throw e;
        log(`! apps: ${loja}: lista interrompida com ${achados.size} ofertas: ${e.message}`);
        parou = e.codigo || 'erro';
        break;
      }
      if (totalDe && total === null && (total = totalDe(nos)) !== null) limite = Math.max(maxTelas, Math.min(500, Math.ceil(total / 3) + 10));
      paradas = juntar(achados, L.lerOfertas(loja, nos, { agora: agora() })) ? 0 : paradas + 1;
      if (paradas >= paciencia) { parou = 'fim'; break; }
      if (t + 1 < limite) { await sh('input swipe 540 1800 540 700 450'); await esperar(1200); }
    }
    if (parou === 'fim' && total !== null && achados.size < total * 0.95) parou = 'parouDeCarregar';
    return { produtos: [...achados.values()], parou, total };
  }
  /**
   * Junta uma parte da lista (aba, guia) à coleta da leitura, na hora: o que veio não se perde se o resto falhar.
   * Parte que já estava no ponto de retomada não é lida de novo.
   */
  async function somarParte(c, nome, ler) {
    const guardada = c.ponto?.partes.find((p) => p.nome === nome);
    const r = guardada || await ler();
    if (c.ponto && !guardada && LISTA_INTEIRA.has(r.parou)) { c.ponto.partes.push({ nome, produtos: r.produtos, total: r.total, parou: r.parou }); await pontos.salvar(c.ponto); }
    c.produtos.push(...r.produtos);
    c.partes.push({ nome, lidas: r.produtos.length, total: r.total, parou: r.parou });
  }
  const LISTA_INTEIRA = new Set(['fim', 'teto', 'parouDeCarregar']);
  const PIOR_LISTA = ['fim', 'teto', 'parouDeCarregar', 'erro'];
  /** Resumo das partes: o total só existe se a primeira parte (a lista principal) informar o dela. */
  function resumoDasPartes(partes) {
    if (!partes.length) return null;
    const peso = (p) => { const i = PIOR_LISTA.indexOf(p.parou); return i < 0 ? 99 : i; };
    const pior = partes.reduce((a, b) => (peso(b) > peso(a) ? b : a));
    return { lidas: partes[0].total !== null ? partes[0].lidas : partes.reduce((n, p) => n + p.lidas, 0), total: partes[0].total, parou: pior.parou, partes };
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
    await tentar('crash', `logcat -d -b crash | grep ${pacote}; true`, (t) => t.split(/\r?\n/).filter(Boolean).slice(-5).join('\n'));
  }
  /** App que já tinha aberto e voltou ao launcher no meio da leitura: mesmo diagnóstico, uma vez por leitura. */
  async function registrarFechou(loja, v) {
    if (!v || v.codigo !== 'naoAbriu') return;
    const dono = contextoTela.getStore();
    if (dono) { dono.fechou = dono.fechou || new Set(); if (dono.fechou.has(loja)) return; dono.fechou.add(loja); }
    log(`! apps: ${loja}: o app fechou durante a leitura (voltou ao launcher)`);
    await diagnosticoNaoAbriu(loja);
  }
  /** Abre o app do mercado e espera o sinal próprio dele (PRONTO), não um tempo fixo. Sem sinal até o prazo, devolve a tela que tem. */
  async function abrirApp(loja) {
    const l = LOJAS_APP[loja], pronto = PRONTO[loja];
    let carregando = 0;
    const abrir = async () => { await sh(`monkey -p ${l.pacote} -c android.intent.category.LAUNCHER 1`); await esperar(ESPERA_ABRIR_APP); };
    // processo preso de uma leitura anterior costuma voltar ao launcher sem abrir: começa do zero
    try { await sh(`am force-stop ${l.pacote}`); } catch { /* sem force-stop a abertura segue */ }
    await abrir();
    let aberturas = 1;
    for (let toques = 0; toques < 12;) {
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
          if (cartao) { toques++; await tocarEm(cartao, 4000); continue; }
        }
        if (nos.some((n) => n.desc === 'Selecione uma loja')) {
          const lojaNo = nos.find((n) => n.clicavel && /^Rio do Sul\b/.test(n.desc));
          toques++;
          if (lojaNo) { await tocarEm(lojaNo, 4000); continue; }
          await sh('input swipe 540 1800 540 900 450'); await esperar(2000); continue;
        }
      }
      if (!pronto || pronto(nos) || carregando >= ESPERA_PRONTO) {
        if (pronto && !pronto(nos)) log(`! apps: ${loja}: o app abriu, mas não mostrou o começo em ${Math.round(ESPERA_PRONTO / 1000)} s`);
        return nos;
      }
      carregando += PASSO_ABRIR_APP;
      await esperar(PASSO_ABRIR_APP);
    }
    return telaOuFalha(loja);
  }
  /** Página já lida vale 7 dias, ou enquanto o encarte valer quando a validade dele é conhecida (quem sabe é `fotos`). */
  const aindaLida = (loja, d) => {
    const em = paginasLidas?.[loja]?.[d];
    return (typeof em === 'number' && agora() - em < limites.diasLidas * 86400000) || !!fotos?.valePagina?.(loja, d);
  };
  /** Lê as páginas do encarte que está aberto, da atual até o fim. Nunca lança: erro vira parou 'erro'. */
  async function lerPaginas(loja, { modo, maxPaginas, capasVistas = null, aoVirar = async () => {} }) {
    const { gestos, espera } = GESTOS_ENCARTE[modo] || GESTOS_ENCARTE.horizontal;
    const capturas = [], vistos = new Set(), digests = {};
    let parou = 'fim', puladas = 0, esperando = 0, total = null, capa = null;
    const jaLidas = [];
    let repetido = false, saltou = false, voltas = 0;
    // no Jornal do Brasil o que já foi lido é reconhecido pelo desenho, em qualquer altura; nos outros, pela página inteira
    const jornal = fotos?.abrirJornal?.(loja) || null;
    const fechar = (parou) => { if (jornal) jaLidas.push(...jornal.fechar(parou === 'fim')); return parou; };
    const guardar = async () => {
      saltou = false;
      let buf = await tirarPrint();
      if (fotoVazia(buf)) { // tela apagada ou página ainda em branco: nunca vira página lida
        await liberarTela(); await esperar(2500);
        buf = await tirarPrint();
        if (fotoVazia(buf)) throw new Error('a foto do encarte saiu vazia');
      }
      if (!buf || !buf.length) return false;
      const d = digest(buf, MARGEM_TOPO[loja]);
      if (vistos.has(d)) return false;
      if (!vistos.size && capasVistas) {
        if (capasVistas.has(d)) { repetido = true; return false; }
        capasVistas.add(d);
      }
      vistos.add(d);
      capa = capa || d;
      const visto = jornal?.olhar(buf, d);
      if (visto) {
        saltou = visto.saltou;
        if (!visto.foto) { if (visto.esperando) esperando++; else puladas++; await aoVirar(vistos.size); return true; }
        buf = visto.foto;
      }
      // já lida e ainda valendo: conta para virar a página e achar o fim, mas não vai para a leitura
      if (!visto && (aindaLida(loja, d) || (MARGEM_TOPO[loja] && aindaLida(loja, digest(buf))))) { puladas++; jaLidas.push(d); await aoVirar(vistos.size); return true; }
      if (fotos?.pendente(loja, d)) { esperando++; await aoVirar(vistos.size); return true; } // a foto já está na fila da IA: não fotografa de novo
      const arq = await salvarCaptura(loja, buf);
      fotos?.guardar({ loja, arq, digest: d, capa, pagina: vistos.size, trecho: visto?.trecho || null }); // na fila já: um reinício agora não perde a foto
      capturas.push(arq); digests[arq] = d; // só vira "lida" em marcarLidas, depois da leitura da imagem dar certo
      await aoVirar(vistos.size);
      return true;
    };
    try {
      if (!(await guardar())) return { capturas, digests, jaLidas, puladas, esperando, total, parou: repetido ? 'fim' : 'erro', repetido };
      for (;;) {
        if (parar()) throw Object.assign(new Error('parado a pedido'), { codigo: parar() });
        let tela = null;
        try { tela = await capturarTela(); } catch { /* sem a árvore da tela: o digest decide */ }
        const ind = indicadorDePagina(tela);
        if (ind) total = ind.m;
        if (ind && ind.n >= ind.m) { parou = 'fim'; break; }
        if (vistos.size - voltas >= maxPaginas) { parou = 'teto'; break; }
        let virou = false;
        // se a página não mudar, um 2º gesto antes de concluir que acabou
        for (const g of gestos) {
          await sh(g); await esperar(espera);
          if (await guardar()) { virou = true; break; }
        }
        if (!virou) { parou = loja === 'brasilAtacadista' && fimDoJornal(tela) ? 'fim' : 'repetiu'; break; }
        if (saltou) {
          await sh(VOLTAR_UM_POUCO); await esperar(espera);
          if (await guardar()) voltas++;
        }
      }
    } catch (e) {
      log(`! apps: encarte ${loja}: ${e.message}`);
      return { capturas, digests, jaLidas, puladas, esperando, total, capa, parou: fechar('erro'), codigo: e.codigo || null };
    }
    return { capturas, digests, jaLidas, puladas, esperando, total, capa, parou: fechar(parou) };
  }
  /** Tira do estado os digests com mais de `diasLidas` dias e deixa só os `maxDigests` mais recentes da loja. */
  function podarLidas(loja) {
    const memoria = paginasLidas && paginasLidas[loja];
    if (!memoria) return;
    const vivos = Object.entries(memoria).filter(([d, t]) => typeof t === 'number' && aindaLida(loja, d)).sort((a, b) => b[1] - a[1]).slice(0, limites.maxDigests);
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
   * `maxEncartes` da lista. Devolve as capturas e o resumo { vistos, encartes, paginas, puladas, parou, porEncarte } (puladas: páginas já lidas na semana, que não geram captura),
   * com parou em fim | repetiu | teto | erro (o pior vence), ou null se não havia encarte.
   */
  async function lerEncarte(loja, { modo = 'horizontal', encartes = [null], abrir = async () => {}, voltar = async () => {}, maxPaginas = limites.maxPaginas, maxEncartes = limites.maxEncartes, semRepetir = false, ponto = null } = {}) {
    const lista = encartes.slice(0, maxEncartes);
    const capturas = [], porEncarte = [], digests = {}, jaLidas = [], capasVistas = semRepetir ? new Set() : null;
    let repetidos = 0;
    let codigo = null;
    const motivos = encartes.length > lista.length ? ['teto'] : [];
    const nomeDe = (item) => (typeof item === 'string' ? item : item?.texto || null);
    // continua de onde outro processo parou: encarte terminado não é aberto de novo (vale se a lista ainda é a mesma)
    if (ponto && ponto.encartes?.total !== encartes.length) ponto.encartes = { total: encartes.length, prontos: [], atual: null };
    const prontos = new Map((ponto?.encartes.prontos || []).filter((p) => p.nome === nomeDe(lista[p.i])).map((p) => [p.i, p]));
    for (const p of prontos.values()) if (p.capa && capasVistas) capasVistas.add(p.capa);
    for (const [i, item] of lista.entries()) {
      const pronto = prontos.get(i);
      if (pronto) {
        if (pronto.repetido) { repetidos++; continue; }
        jaLidas.push(...pronto.jaLidas); porEncarte.push(pronto.resumo); motivos.push(pronto.resumo.parou);
        continue;
      }
      const aoVirar = async (pagina) => { if (ponto) { ponto.encartes.atual = { i, nome: nomeDe(item), pagina }; await pontos.salvar(ponto); } };
      const terminou = async (p) => { if (ponto) { ponto.encartes.prontos.push({ i, nome: nomeDe(item), ...p }); ponto.encartes.atual = null; await pontos.salvar(ponto); } };
      let r = { capturas: [], digests: {}, puladas: 0, parou: 'erro' };
      try { await abrir(item); r = await lerPaginas(loja, { modo, maxPaginas, capasVistas, aoVirar }); }
      catch (e) { log(`! apps: encarte ${loja}: ${e.message}`); r.codigo = e.codigo || null; }
      try { await voltar(item); } catch (e) { log(`! apps: encarte ${loja}: não voltei à lista: ${e.message}`); r.parou = 'erro'; r.codigo = r.codigo || e.codigo || null; }
      if (r.repetido && r.parou !== 'erro') { repetidos++; log(`apps: ${loja}: encarte já lido nesta leitura (mesma capa); não conta de novo`); await terminou({ repetido: true }); continue; }
      capturas.push(...r.capturas); Object.assign(digests, r.digests); jaLidas.push(...(r.jaLidas || []));
      porEncarte.push({ nome: nomeDe(item), paginas: r.capturas.length, puladas: r.puladas || 0, esperando: r.esperando || 0, total: r.total ?? null, parou: r.parou });
      motivos.push(r.parou);
      if (r.codigo) codigo = r.codigo;
      if (r.parou === 'erro') { await provaDaFalha(loja, 'encarte'); break; } // a tela está num estado desconhecido: não toca em mais nada
      await terminou({ capa: r.capa, jaLidas: r.jaLidas || [], resumo: porEncarte.at(-1) });
    }
    podarLidas(loja);
    const lidos = porEncarte.filter((e) => e.paginas + e.puladas + e.esperando > 0).length;
    const puladas = porEncarte.reduce((s, e) => s + e.puladas, 0);
    const esperando = porEncarte.reduce((s, e) => s + e.esperando, 0);
    const resumo = { vistos: encartes.length - repetidos, encartes: lidos, paginas: porEncarte.reduce((s, e) => s + e.paginas, 0), puladas, esperando, parou: MOTIVO_PIOR.find((m) => motivos.includes(m)) || null, porEncarte, ...(codigo ? { codigo } : {}) };
    log(`apps: ${loja}: encartes lidos ${resumo.encartes}, páginas ${resumo.paginas}${puladas ? `, já vistas ${puladas}` : ''}${esperando ? `, esperando a IA ${esperando}` : ''}, parou: ${resumo.parou || 'sem encarte'}`);
    return { capturas, digests, jaLidas, resumo };
  }
  const tituloDosFolhetos = (ns) => ns.find((n) => /Encartes disponíveis/.test(n.desc || ''));
  /** Capas de encarte à vista: os cartões grandes abaixo do título da lista (que também rola), ou da barra do app se ele já saiu. */
  const cartoesDeFolheto = (ns) => {
    const topo = tituloDosFolhetos(ns)?.y2 ?? 200;
    return ns.filter((n) => n.clicavel && n.y1 >= topo && n.x2 - n.x1 > 300 && n.y2 - n.y1 > 300).sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  };
  /**
   * Quanto a lista de folhetos andou de verdade entre duas telas. O gesto pede PASSO_LISTA, mas perto do fim ela anda menos
   * (387 px na medição de 22/12/2026). Vale o deslocamento do título; sem ele, o do cartão da mesma coluna mais próximo do gesto.
   */
  function quantoAndou(antes, depois) {
    const a = cartoesDeFolheto(antes), b = cartoesDeFolheto(depois), ta = tituloDosFolhetos(antes), tb = tituloDosFolhetos(depois);
    if (ta && tb && ta.y1 > tb.y1) return ta.y1 - tb.y1;
    if (a.length === b.length && b.every((n, i) => n.y1 === a[i].y1 && n.x1 === a[i].x1)) return 0;
    const linhas = a.flatMap((n) => a.filter((m) => m.x1 === n.x1 && m.y1 > n.y1).map((m) => m.y1 - n.y1));
    const linha = linhas.length ? Math.min(...linhas) : 0;
    const possiveis = a.flatMap((n) => b.filter((m) => m.x1 === n.x1).flatMap((m) => [0, 1, 2, 3].map((k) => n.y1 - m.y1 + k * linha))).filter((d) => d > 0 && d <= PASSO_LISTA + 200);
    return possiveis.length ? possiveis.reduce((x, y) => (Math.abs(y - PASSO_LISTA) < Math.abs(x - PASSO_LISTA) ? y : x)) : PASSO_LISTA;
  }
  const ROLAR_LISTA = 'input swipe 540 2000 540 560 500', PASSO_LISTA = 1440; // ~60% da tela
  const guardarEncartes = (c, lido) => { c.capturas.push(...lido.capturas); Object.assign(c.digests, lido.digests); c.jaLidas.push(...lido.jaLidas); c.encartes = lido.resumo; };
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
   * A tela de Folhetos rola: no 1º dump só aparecem os cartões de cima. Rola até a lista parar de crescer (ou chegar a
   * maxEncartes) e devolve um item por cartão. O mesmo cartão é reconhecido pelo texto ou, sem texto (é o caso no aparelho),
   * pela coluna e pela altura na lista inteira. `abrirCard` volta ao topo, rola até o cartão e toca.
   */
  async function listarFolhetos(primeira) {
    const cards = [];
    let nos = primeira, deslocado = 0;
    for (let rolagens = 0; ; rolagens++) {
      let novos = 0;
      for (const n of cartoesDeFolheto(nos)) {
        const texto = String(n.desc || n.texto || '').trim(), abs = n.y1 + deslocado;
        if (cards.some((c) => (texto || c.texto ? c.texto === texto : c.x1 === n.x1 && Math.abs(c.abs - abs) < 150))) continue;
        novos++;
        cards.push({ texto, rolagens, x1: n.x1, y1: n.y1, abs });
      }
      if ((rolagens > 0 && !novos) || cards.length >= limites.maxEncartes || rolagens >= 12) break;
      await sh(ROLAR_LISTA); await esperar(1500);
      const antes = nos;
      nos = await telaOuFalha('fort');
      deslocado += quantoAndou(antes, nos);
    }
    log(`apps: fort: ${cards.length} encartes na lista (${cards.map((c) => c.texto || '(sem texto)').join(' | ')})`);
    const abrirCard = async (card) => {
      await voltarTopo();
      for (let i = 0; i < card.rolagens; i++) { await sh(ROLAR_LISTA); await esperar(1500); }
      const vis = cartoesDeFolheto(await telaOuFalha('fort'));
      const alvo = (card.texto && vis.find((n) => String(n.desc || n.texto || '').trim() === card.texto))
        || vis.sort((a, b) => (Math.abs(a.y1 - card.y1) + Math.abs(a.x1 - card.x1)) - (Math.abs(b.y1 - card.y1) + Math.abs(b.x1 - card.x1)))[0]; // dois na mesma linha: a coluna decide
      if (!alvo) throw new Error('o cartão do encarte não apareceu na lista');
      await tocarEm(alvo, 4500);
    };
    return { cards, abrirCard };
  }
  /** O total que o Fort mostra ao lado do título: "• 526 produtos". */
  const totalDoFort = (nos) => { for (const n of nos) { const m = /^\W*(\d[\d.]*) produtos?$/i.exec(String(n.desc || n.texto || '').trim()); if (m) return Number(m[1].replace(/\./g, '')); } return null; };
  // As leituras recebem a coleta `c` e vão enchendo: se falharem no meio, lerMercado aproveita o que já está nela.
  async function lerFort(c) {
    let nos = await abrirApp('fort');
    c.abriu = true;
    let naPromo = nos.some((n) => n.desc === 'Promoções' && n.y1 < 300);
    if (!naPromo) {
      for (let i = 0; i < 4 && !naPromo; i++) {
        const aba = acharBotao(nos, /(^|\n)Promoções$/);
        if (aba) { await tocarEm(aba, 3500); nos = await esperarTela('fort', (ns) => ns.some((n) => n.desc === 'Promoções' && n.y1 < 300)); naPromo = nos.some((n) => n.desc === 'Promoções' && n.y1 < 300); }
        else { await sh('input keyevent BACK'); await esperar(2000); nos = await telaOuFalha('fort'); naPromo = nos.some((n) => n.desc === 'Promoções' && n.y1 < 300); }
      }
    }
    if (!naPromo) throw Object.assign(new Error('semCaminho'), { codigo: 'semCaminho' });
    const todos = nos.find((n) => n.clicavel && n.desc === 'Todos');
    if (todos) { await tocarEm(todos, 1800); }
    await somarParte(c, 'Promoções', () => lerLista('fort', { paciencia: 2, totalDe: totalDoFort }));
    // Clube Mais e Folhetos (Jornal/encarte)
    let atual = await telaOuFalha('fort');
    const clube = acharBotao(atual, /^Clube$/);
    if (clube) {
      await tocarEm(clube, 4000);
      let cn = await esperarTela('fort', (ns) => ns.some((n) => /Clube Mais|Ofertas do Clube Mais/.test(n.desc || '')));
      await somarParte(c, 'Clube', () => lerLista('fort', { paciencia: 2 }));
      await voltarTopo();
      cn = await telaOuFalha('fort');
      const folhetos = cn.find((n) => n.clicavel && /^Folhetos\b/.test(n.desc || '')) || cn.find((n) => n.clicavel && /^Folhetos/.test(n.desc || ''));
      if (folhetos) {
        await tocarEm(folhetos, 4000);
        const fnos = await esperarTela('fort', (ns) => ns.some((n) => /Encartes disponíveis/.test(n.desc || '')));
        guardarXmlFolhetos();
        const { cards, abrirCard } = await listarFolhetos(fnos);
        const lido = await lerEncarte('fort', {
          modo: 'vertical', encartes: cards, semRepetir: true, ponto: c.ponto,
          abrir: abrirCard,
          voltar: async () => {
            await sh('input keyevent BACK'); await esperar(2500);
            const volta = await telaOuFalha('fort');
            const aindaLista = volta.some((n) => /Encartes disponíveis/.test(n.desc || '')) || cartoesDeFolheto(volta).length > 0;
            if (!aindaLista) { await sh('input keyevent BACK'); await esperar(1500); }
          },
        });
        guardarEncartes(c, lido);
      }
    }
  }
  /**
   * Lista de promoções do Catarinão: cresce de 20 em 20 conforme rola, e a árvore da tela guarda tudo o que já carregou.
   * Medido no aparelho em 22/12/2026: cada grupo pede umas 6 roladas, e o app diz o total ("808 produtos encontrados").
   * Rola 4 vezes por leitura; termina no total, ou depois de `paciencia` leituras sem produto novo.
   */
  async function lerListaCatarinao({ rolagens = 4, paciencia = 4, maxLeituras = 110 } = {}) {
    await voltarTopo();
    // uma tela com menos itens que a anterior não é fim de lista (em geral é um produto aberto sem querer; ver abaixo)
    const achados = new Map();
    let maior = 0, pedacos = 0, desvios = 0, semPreco = 0, total = null, paradas = 0, parou = 'teto';
    const lidas = () => Math.max(maior, achados.size);
    for (let t = 0; t < maxLeituras; t++) {
      let v;
      try { v = await olhar('catarinao'); }
      catch (e) { if (!achados.size) throw e; log('! apps: catarinao: lista interrompida: ' + e.message); parou = 'erro'; break; }
      await registrarFechou('catarinao', v);
      const codigo = v.codigo || L.pedidoDaTela(v.nos);
      if (codigo) { if (!achados.size) throw Object.assign(new Error(codigo), { codigo }); parou = codigo; break; }
      // com o app lento, a rolagem às vezes vira toque e abre um produto (22/12/2026: 3 minutos rolando dentro dele); BACK volta ao mesmo ponto da lista
      if (v.nos.some((n) => /^Veja também$/i.test(String(n.texto || '').trim()))) {
        if (++desvios > 15) { parou = 'erro'; break; }
        await sh('input keyevent BACK'); await esperar(3000);
        continue;
      }
      for (const n of v.nos) { const m = /^(\d[\d.]*) produtos encontrados$/i.exec(String(n.texto || '').trim()); if (m) total = Number(m[1].replace(/\./g, '')); }
      const agoraLidos = L.lerOfertas('catarinao', v.nos, { agora: agora() });
      const antes = achados.size;
      for (const p of agoraLidos) { const k = p.produto.toLowerCase() + '|' + p.preco; if (!achados.has(k)) achados.set(k, p); }
      // "pack virtual": o app mostra o produto com "Saiba Mais" no lugar do preço (46 dos 808 em 22/12/2026); conta como visto
      const packs = v.nos.filter((n) => /^Saiba Mais$/i.test(String(n.texto || '').trim())).length, maisPacks = packs > semPreco;
      semPreco = Math.max(semPreco, packs);
      const pedaco = agoraLidos.length < maior;
      if (pedaco && pedacos < 20) pedacos++;
      else paradas = agoraLidos.length > maior || achados.size > antes || maisPacks ? 0 : paradas + 1;
      maior = Math.max(maior, agoraLidos.length);
      if (total !== null && lidas() + semPreco >= total) { parou = 'fim'; break; }
      if (paradas >= paciencia) { parou = total === null || lidas() + semPreco >= total * 0.95 ? 'fim' : 'parouDeCarregar'; break; }
      for (let i = 0; i < rolagens; i++) { await sh('input swipe 540 1800 540 700 300'); await esperar(600); }
      await esperar(900);
    }
    log(`apps: catarinao: ${lidas()} de ${total === null ? 'total desconhecido' : total} promoções${semPreco ? ` (${semPreco} o app mostra sem preço)` : ''}, parou: ${parou}`);
    return { produtos: [...achados.values()], lista: { lidas: lidas(), total, parou, ...(semPreco ? { semPreco } : {}) } };
  }
  /**
   * Espera a página do encarte parar de mudar: a mesma imagem duas vezes seguidas, sem a barra do relógio. A conta é
   * feita no próprio celular (não traz a foto). O "Carregando..." do Catarinão fica na árvore mesmo com a página pronta.
   */
  async function esperarFotoParada(vezes = 12) {
    let antes = null;
    for (let i = 0; i < vezes; i++) {
      const d = (/^[0-9a-f]{32}/.exec((await sh('screencap | tail -c +1100000 | md5sum')).trim()) || [])[0];
      if (!d) { await esperar(3000); return false; }
      if (d === antes) return true;
      antes = d;
      await esperar(1200);
    }
    return false;
  }
  const RE_CODIGO_IMAGEM = /^[A-Za-z0-9+/]{16,}=*$/;
  /** Nomes dos encartes à vista: a coluna de texto ao lado da miniatura, em maiúsculas ou não. */
  const encartesDoCatarinao = (ns) => ns.filter((n) => n.x1 >= 200 && n.x1 <= 300 && n.y1 > 400 && n.y1 < 2150 && String(n.texto || '').trim().length > 3 && !/^Novo$/i.test(n.texto) && !/^V[áa]lid|^At[ée] \d/i.test(n.texto) && !RE_CODIGO_IMAGEM.test(n.texto));
  /** Todos os encartes da lista, rolando enquanto aparecer nome novo. */
  async function listarEncartesCatarinao(primeira) {
    const nomes = [];
    let nos = primeira;
    for (let i = 0; i < 6; i++) {
      const novos = encartesDoCatarinao(nos).map((n) => n.texto.trim()).filter((t) => !nomes.includes(t));
      nomes.push(...novos);
      if (!novos.length || nomes.length < 7) break;
      await sh('input swipe 540 1900 540 900 500'); await esperar(1500);
      nos = await telaOuFalha('catarinao');
    }
    log(`apps: catarinao: ${nomes.length} encartes na lista (${nomes.join(' | ')})`);
    return nomes;
  }
  async function abrirEncarteCatarinao(nome) {
    const achar = async () => encartesDoCatarinao(await telaOuFalha('catarinao')).find((n) => n.texto.trim() === nome);
    let alvo = await achar();
    if (!alvo) await voltarTopo();
    for (let i = 0; i < 6 && !(alvo = alvo || await achar()); i++) { await sh('input swipe 540 1900 540 900 500'); await esperar(1500); }
    if (!alvo) throw new Error('o encarte "' + nome + '" não apareceu na lista');
    await tocarEm({ x: 540, y: alvo.y }, 3000);
    await esperarFotoParada();
  }
  /**
   * Catarinão: a tela inicial tem os atalhos Promoções e Encartes. "Voltar" na inicial sai do app, então só voltamos
   * de uma tela que sabemos ser outra; se mesmo assim o app sair, reabre uma vez e vai direto aos Encartes.
   */
  async function lerCatarinao(c) {
    let nos = await abrirApp('catarinao');
    c.abriu = true;
    if (c.ponto?.lista) { c.produtos.push(...c.ponto.lista.produtos); c.lista = c.ponto.lista.lista; } // já lida: da inicial, direto aos Encartes
    else nos = await lerPromocoesCatarinao(c, nos);
    const tile = atalhoEncartes(nos);
    if (tile) {
      await tocarEm(tile, 3500);
      const en = await esperarTela('catarinao', (ns) => encartesDoCatarinao(ns).length > 0 && !emPromocoesCatarinao(ns));
      const nomes = await listarEncartesCatarinao(en);
      const lido = await lerEncarte('catarinao', {
        modo: 'horizontal', encartes: nomes, maxEncartes: limitesEncarte?.maxEncartes ?? 20, ponto: c.ponto,
        abrir: abrirEncarteCatarinao,
        voltar: async () => { await sh('input keyevent BACK'); await esperar(3000); },
      });
      guardarEncartes(c, lido);
    }
  }
  const emPromocoesCatarinao = (ns) => ns.some((n) => /^Promoções$/.test(n.texto || '') && n.y1 > 0 && n.y1 < 300);
  const atalhoEncartes = (ns) => ns.find((n) => /^Encartes$/.test(n.texto || '') && n.y1 > 500 && n.y1 < 1300);
  /** A lista de promoções e a volta para a tela inicial. Devolve a tela em que ficou. */
  async function lerPromocoesCatarinao(c, nos) {
    const emPromocoes = emPromocoesCatarinao;
    if (!nos.some((n) => /^Promoções$/.test(n.texto || '') && n.y1 < 300)) {
      const p = nos.find((n) => /^Promoções$/.test(n.texto || '') && n.y1 > 300);
      if (p) { await tocarEm(p, 4000); nos = await esperarTela('catarinao', (ns) => ns.some((n) => /^Promoções$/.test(n.texto || '') && n.y1 < 300)); }
    }
    const tab = nos.find((n) => /^Em Promoção$/i.test(n.texto || '') && n.y1 > 0);
    if (tab) { await tocarEm(tab, 3000); nos = await esperarTela('catarinao', (ns) => ns.some((n) => /produtos encontrados/i.test(n.texto || '')) || ns.some((n) => /^Em Promoção$/i.test(n.texto || '')), { tentativas: 4, ms: 1200 }); }
    if (!emPromocoes(nos) && !atalhoEncartes(nos)) throw Object.assign(new Error('semCaminho'), { codigo: 'semCaminho' });
    if (emPromocoes(nos)) { const l = await lerListaCatarinao(); c.produtos.push(...l.produtos); c.lista = l.lista; if (c.ponto && LISTA_INTEIRA.has(l.lista.parou)) { c.ponto.lista = l; await pontos.salvar(c.ponto); } }
    // Encartes (Jornal)
    if (c.produtos.length || emPromocoes(nos)) {
      await voltarTopo();
      nos = await telaOuFalha('catarinao');
      for (let i = 0; i < 4 && !atalhoEncartes(nos); i++) {
        if (PRONTO.catarinao(nos) && !emPromocoes(nos)) break; // já é a inicial: voltar sairia do app
        await sh('input keyevent BACK'); await esperar(2500);
        const v = await olhar('catarinao');
        if (v.codigo === 'naoAbriu') { log('! apps: catarinao: o "voltar" saiu do app; reabrindo para ler os encartes'); nos = await abrirApp('catarinao'); break; }
        if (v.codigo) throw Object.assign(new Error(v.codigo), { codigo: v.codigo });
        nos = v.nos;
      }
    }
    return nos;
  }
  async function lerBrasil(c) {
    let nos = await abrirApp('brasilAtacadista');
    c.abriu = true;
    let naTela = nos.some((n) => /^Guia \d+ de \d+/i.test(n.desc || ''));
    if (!naTela) {
      const aba = acharBotao(nos, /^Descontos$/i);
      if (aba) { await tocarEm(aba, 3500); nos = await esperarTela('brasilAtacadista', (ns) => ns.some((n) => /^Guia \d+ de \d+/i.test(n.desc || ''))); naTela = nos.some((n) => /^Guia \d+ de \d+/i.test(n.desc || '')); }
    }
    if (!naTela) throw Object.assign(new Error('semCaminho'), { codigo: 'semCaminho' });
    const primeira = nos.find((n) => /^Guia \d+ de \d+/i.test(n.desc || ''));
    const total = Number((primeira.desc.match(/^Guia \d+ de (\d+)/i) || [])[1]) || 1;
    for (let gi = 1; gi <= total; gi++) {
      if (c.ponto?.partes.some((p) => p.nome === `Guia ${gi} de ${total}`)) { await somarParte(c, `Guia ${gi} de ${total}`); continue; }
      const atual = await telaOuFalha('brasilAtacadista');
      const g = atual.find((n) => new RegExp('^Guia ' + gi + ' de ' + total + '\\b').test(n.desc || ''));
      if (!g && gi > 1) break;
      if (g) await tocarEm(g, 3000);
      await somarParte(c, `Guia ${gi} de ${total}`, () => lerLista('brasilAtacadista', { paciencia: 2 })); // este app não diz quantas ofertas há
    }
    // Jornal de ofertas (imagens)
    nos = await telaOuFalha('brasilAtacadista');
    let j = acharBotao(nos, /^Jornal$/i) || nos.find((n) => n.clicavel && /(^|\n)Jornal$/.test(n.desc || ''));
    if (j) {
      // o Jornal é um encarte só, de rolagem vertical
      const lido = await lerEncarte('brasilAtacadista', { modo: 'vertical', encartes: [j], ponto: c.ponto, abrir: async (n) => { await tocarEm(n, 3500); await esperar(1500); } });
      guardarEncartes(c, lido);
    }
  }
  /** Ofertas do app de um mercado (Promoções, Clube, todas as abas e Jornal/encarte) e rola até o fim. */
  function lerMercado(loja) {
    const l = LOJAS_APP[loja];
    if (!l || !l.mercado) throw new Error('não é app de mercado: ' + loja);
    return lerComProva(loja, async () => {
      const c = { produtos: [], capturas: [], digests: {}, jaLidas: [], partes: [], lista: null, encartes: null, abriu: false, ponto: pontos?.ler(loja) || null };
      let falha = null;
      try { await (loja === 'fort' ? lerFort(c) : loja === 'catarinao' ? lerCatarinao(c) : lerBrasil(c)); }
      catch (e) {
        e.codigo = e.codigo || 'celular';
        // o que já foi lido fica; sem nada lido, a falha sobe inteira
        if (!c.produtos.length && !c.capturas.length) { e.abriu = c.abriu; throw e; }
        falha = e;
      }
      const uniq = new Map();
      juntar(uniq, c.produtos);
      const produtos = [...uniq.values()], lista = c.lista || resumoDasPartes(c.partes);
      const base = { loja, produtos, capturas: c.capturas, digests: c.digests, jaLidas: c.jaLidas, encartes: c.encartes, lista, abriu: c.abriu };
      if (falha) {
        log(`! apps: ${loja}: parou no meio (${falha.message}); ficam ${produtos.length} ofertas e ${c.capturas.length} páginas`);
        return { ...base, parcial: true, codigo: falha.codigo, motivo: L.fraseDoMotivo(loja, falha.codigo), evidencia: await provaDaFalha(loja, falha.codigo) };
      }
      // tudo o que o app mostrou já era conhecido (só páginas de encarte já lidas) também é leitura boa
      if (!produtos.length && !c.capturas.length && !(c.encartes && c.encartes.paginas + c.encartes.puladas + c.encartes.esperando)) return { ...falhou(loja, 'semProduto'), abriu: true, encartes: c.encartes, evidencia: await provaDaFalha(loja, 'semProduto') };
      return { ...base, codigo: null, motivo: null };
    });
  }

  /** Uma página de loja (busca ou promoções), aberta por link. Parou no meio: devolve o que leu com `parcial` e o código. */
  async function paginaDaLoja(loja, url, ler, telas) {
    const l = LOJAS_APP[loja];
    return lerComProva(loja, async () => {
      await sh(`am start -a android.intent.action.VIEW -d '${url}' -p ${l.pacote}`);
      await esperar(11000);
      const achados = new Map();
      const falha = async (codigo) => ({ ...falhou(loja, codigo), ...(codigo === 'semProduto' ? {} : { evidencia: await provaDaFalha(loja, codigo) }) });
      let codigo = null;
      for (let t = 0; t < telas; t++) {
        const v = await olhar(loja);
        await registrarFechou(loja, v);
        if (v.codigo) { if (achados.size) { codigo = v.codigo; break; } return falha(v.codigo); }
        if (!achados.size) { const pedido = L.pedidoDaTela(v.nos); if (pedido) return falha(pedido); }
        juntar(achados, ler(loja, v.nos));
        if (t + 1 < telas) { await sh('input swipe 540 1800 540 800 450'); await esperar(3000); }
      }
      if (!achados.size) return falha('semProduto');
      return { loja, produtos: [...achados.values()], codigo: null, motivo: null, ...(codigo ? { parcial: true, parou: codigo } : {}) };
    });
  }
  /** Produtos com preço que o app de uma loja mostra para o termo. */
  function buscarNaLoja(loja, termo) {
    const l = LOJAS_APP[loja];
    if (!l || l.mercado) throw new Error('não é app de loja: ' + loja);
    return paginaDaLoja(loja, l.busca(codificar(termo)), L.lerBusca, 3);
  }
  /** Promoções do app de uma loja (as páginas estão em PROMOCOES). */
  function promocoesDaLoja(loja, { ponto = { loja, partes: [] }, ceder = () => false } = {}) {
    const l = LOJAS_APP[loja];
    if (!l || l.mercado) throw new Error('não é app de loja: ' + loja);
    return lerComProva(loja, () => lerPromocoesDaLoja(loja, ponto, ceder));
  }
  /**
   * Todas as páginas de promoção da loja, uma depois da outra. `ponto.partes` tem as que já estão prontas (não são lidas de
   * novo) e recebe cada uma que termina. Devolve { produtos (com `pagina`), paginas: [{ nome, lidas, telas, segundos, parou }], codigo }.
   */
  async function lerPromocoesDaLoja(loja, ponto, ceder) {
    let codigo = null, evidencia = null, cortada = null;
    const paginas = PROMOCOES[loja].paginas, pronta = (p) => ponto.partes.some((x) => x.nome === p.nome);
    for (const [i, pagina] of paginas.entries()) {
      if (pronta(pagina)) continue;
      const r = await lerPaginaDePromocoes(loja, pagina);
      log(`apps: ${loja}: promoções de ${pagina.nome}: ${r.produtos.length} em ${r.telas} telas e ${r.segundos} s, parou: ${r.parou}`);
      if (PAGINA_LIDA.has(r.parou)) { ponto.partes.push(r); if (pontos) await pontos.salvar(ponto); }
      else {
        codigo = r.parou; evidencia = evidencia || await provaDaFalha(loja, r.parou);
        if (codigo !== 'semCaminho') { cortada = r; break; } // página que não apareceu não impede as outras; o resto (login, tela, celular) impede
      }
      if (ceder() && paginas.slice(i + 1).some((p) => !pronta(p))) { codigo = 'cedeu'; break; }
    }
    const lidas = [...ponto.partes, ...(cortada ? [cortada] : [])], mapa = new Map();
    for (const r of lidas) juntar(mapa, r.produtos.map((p) => ({ ...p, pagina: r.nome })));
    return { loja, produtos: [...mapa.values()].slice(0, MAX_PROMOCOES), paginas: lidas.map(({ nome, produtos, telas, segundos, parou }) => ({ nome, lidas: produtos.length, telas, segundos, parou })),
      codigo, motivo: codigo && codigo !== 'cedeu' ? L.fraseDoMotivo(loja, codigo) : null, ...(codigo && mapa.size ? { parcial: true } : {}), ...(evidencia ? { evidencia } : {}) };
  }
  const PAGINA_LIDA = new Set(['fim', 'semNovidade', 'teto']);
  /** Uma página: abre, rola e junta. `parou`: fim (a lista não anda mais) | semNovidade | teto | código da falha. Não lança: o que leu volta junto. */
  async function lerPaginaDePromocoes(loja, pagina) {
    const c = PROMOCOES[loja], achados = new Map(), inicio = agora();
    let telas = 0, paradas = 0, vazias = 0, antes = '', parou = 'teto';
    try {
      let nos = await abrirPaginaDePromocoes(loja, pagina);
      while (nos) {
        telas++;
        const lidos = L.lerPromocoes(loja, nos);
        paradas = juntar(achados, lidos) ? 0 : paradas + 1;
        if (telas >= pagina.telas) break;
        const mais = c.maisOfertas && nos.find((n) => c.maisOfertas.test(n.desc || n.texto) && n.y2 > n.y1 && n.y2 < 2110);
        const agoraEsta = nos.filter((n) => n.texto.length >= 12).map((n) => n.texto + n.y1).join('|');
        if (!lidos.length && ++vazias > 1) {
          // a rolagem virou toque e abriu outra tela, ou a lista ainda carrega: espera uma vez e só então volta
          if (vazias > 5) { parou = 'semNovidade'; break; }
          if (vazias % 2) await sh('input keyevent BACK');
        } else if (mais) await tocar(mais.x, mais.y);
        else if (agoraEsta === antes && paradas) { parou = 'fim'; break; }
        else if (paradas >= PACIENCIA_PROMOCOES) { parou = 'semNovidade'; break; }
        else if (lidos.length) { vazias = 0; await sh(c.gesto); }
        antes = mais ? '' : agoraEsta;
        await esperar(lidos.length ? c.espera : 3000);
        nos = await telaDaLoja(loja);
      }
      if (!achados.size) parou = 'semCaminho';
    } catch (e) { log(`! apps: ${loja}: promoções de ${pagina.nome}: ${e.message}`); parou = e.codigo || 'celular'; }
    return { nome: pagina.nome, produtos: [...achados.values()], total: null, telas, segundos: Math.round((agora() - inicio) / 1000), parou };
  }
  /** A tela da loja. Sem promoção à vista, confere se o app pede login, atualização ou verificação: aí a leitura da loja para. */
  async function telaDaLoja(loja) {
    const v = await olhar(loja);
    await registrarFechou(loja, v);
    const codigo = v.codigo || (L.lerPromocoes(loja, v.nos).length ? null : L.pedidoDaTela(v.nos));
    if (codigo) throw Object.assign(new Error(codigo), { codigo });
    return v.nos;
  }
  /** Abre a página e espera aparecer promoção. Devolve a tela, ou null se ela não apareceu. */
  async function abrirPaginaDePromocoes(loja, pagina) {
    const abrir = async (url) => { await sh(`am start -a android.intent.action.VIEW -d '${url}' -p ${LOJAS_APP[loja].pacote}`); await esperar(8000); };
    const comPromocao = async (vezes) => {
      for (let i = 0; i < vezes; i++) { const nos = await telaDaLoja(loja); if (L.lerPromocoes(loja, nos).length) return nos; await esperar(2500); }
      return null;
    };
    await abrir(pagina.url);
    if (pagina.aba) return (await comPromocao(5)) && (await tocarNaAba(loja, pagina.aba)) ? comPromocao(3) : null;
    const nos = await comPromocao(5);
    if (nos || !pagina.icone) return nos;
    log(`! apps: ${loja}: o link das ofertas de ${pagina.nome} não abriu a lista; indo pela vitrine`);
    await abrir(LOJAS_APP[loja].promocoes);
    const icone = await acharNaFileira(loja, (n) => n.id === 'mkt_prox_store_picture' && n.desc === pagina.icone, 675);
    if (!icone) return null;
    await tocarEm(icone, 6000);
    const dep = await telaDaLoja(loja), titulo = dep.find((n) => n.desc === 'Ofertas' && n.texto && n.y1 > 420);
    const verMais = titulo && dep.find((n) => n.desc === 'Ver mais' && Math.abs(n.y - titulo.y) < 60);
    if (!verMais) return null;
    await tocarEm(verMais, 6000);
    return comPromocao(3);
  }
  /** Procura numa fileira que anda para o lado (ícones ou abas), rolando até 5 vezes. */
  async function acharNaFileira(loja, ehEle, y) {
    for (let i = 0; i < 6; i++) {
      const n = (await telaDaLoja(loja)).find((x) => ehEle(x) && x.x1 >= 0 && x.x2 <= 1070 && x.x2 > x.x1);
      if (n) return n;
      await sh(`input swipe 800 ${y} 250 ${y} 500`); await esperar(1500);
    }
    return null;
  }
  /** Shopee: a dica "Pesquise aqui…" cobre as abas na primeira vez; "Feito" só a fecha. */
  async function tocarNaAba(loja, aba) {
    const feito = (await telaDaLoja(loja)).find((n) => /^FEITO$/i.test(n.texto));
    if (feito) await tocarEm(feito, 1500);
    const n = await acharNaFileira(loja, (x) => x.texto === aba && x.y1 > 420 && x.y1 < 640 && x.x2 < 960, 474);
    if (!n) return false;
    await tocarEm(n, 5000);
    return true;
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
  return { disponivel, aparelho: situacaoDoAparelho, restaurarTela, largarTela, capturarTela, comTela, lerMercado, buscarNaLoja, promocoesDaLoja, ofertasDoApp, pesquisar, pedidos, lerEncarte, marcarLidas, produtosDaTela, itensDeEntrega, exigeLogin, tocar, sh, agora };
}
module.exports = { criarAppsCelular, indicadorDePagina, digestDaPagina, fotoVazia, LIMITES_ENCARTE, LOJAS_APP, PROMOCOES, MERCADOS, LOJAS, CAMINHOS, codificar, MAX_TELAS_MERCADO };
