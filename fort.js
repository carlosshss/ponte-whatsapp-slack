// Leitor do encarte do Fort pelo link: abre a página no Chromium do celular, tira print e passa
// no OCR local (Tesseract). Sem Codex e sem IA.
//
// Aviso honesto: a página do Fort é uma loja (osuper) — o folheto de ofertas é carregado por
// JavaScript e hoje o print sai só com a navegação. Quando o site expõe o folheto, isso lê;
// quando não, o chamador avisa o dono para mandar o print/PDF, que o OCR lê do mesmo jeito.
const fs = require('fs');
const path = require('path');
const { lerOcr, extrairOfertas } = require('./ofertas');

const URL_FORT = 'https://www.fortatacadista.com.br/encartes/sc/rio-do-sul/rio-do-sul-255';

function acharChromium(base) {
  const candidatos = [
    process.env.NAVEGADOR,
    process.env.PREFIX ? path.join(process.env.PREFIX, 'bin', 'chromium-browser') : null,
    '/data/data/com.termux/files/usr/bin/chromium-browser',
    'chromium',
    'chromium-browser',
    'google-chrome',
  ].filter(Boolean);
  return candidatos.find((c) => !path.isAbsolute(c) || fs.existsSync(c)) || 'chromium';
}

/** Abre o link, tira print e devolve as ofertas lidas pelo OCR. */
async function lerEncarte({ base = __dirname, url = URL_FORT, log = () => {}, timeoutMs = 120000 } = {}) {
  const puppeteer = require('puppeteer-core');
  const pasta = path.join(base, 'encartes');
  fs.mkdirSync(pasta, { recursive: true });
  const arq = path.join(pasta, 'fort-' + new Date().toISOString().slice(0, 10) + '.png');
  let b = null;
  try {
    b = await puppeteer.launch({
      executablePath: acharChromium(base),
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,3000'],
    });
    const p = await b.newPage();
    await p.setViewport({ width: 1200, height: 3000 });
    await p.goto(url, { waitUntil: 'networkidle2', timeout: timeoutMs });
    for (let i = 0; i < 3; i++) { await p.evaluate(() => window.scrollBy(0, 2000)); await new Promise((r) => setTimeout(r, 1200)); }
    await p.screenshot({ path: arq, fullPage: true });
    const texto = await lerOcr(arq);
    const ofertas = extrairOfertas(texto);
    log(`fort: print ${arq} (${texto.length} caracteres de OCR, ${ofertas.length} oferta(s))`);
    return { ofertas, texto, arquivo: arq, url };
  } finally {
    if (b) await b.close().catch(() => {});
  }
}

module.exports = { lerEncarte, URL_FORT, acharChromium };
