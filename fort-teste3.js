const puppeteer = require('puppeteer-core');
const { lerOcr } = require('./ofertas');
const URL = 'https://www.fortatacadista.com.br/encartes/sc/rio-do-sul/rio-do-sul-255';
(async () => {
  const exe = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser');
  const b = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,3000'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1200, height: 3000 });
  await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
  for (let i = 0; i < 4; i++) { await p.evaluate(() => window.scrollBy(0, 2500)); await new Promise((r) => setTimeout(r, 1500)); }
  const bgs = await p.evaluate(() => [...document.querySelectorAll('*')].map((e) => getComputedStyle(e).backgroundImage).filter((x) => /url\(/.test(x)).slice(0, 10));
  console.log('background-images:', bgs.slice(0, 5));
  const arq = process.cwd() + '/encartes/fort-full.png';
  await p.screenshot({ path: arq, fullPage: true });
  await b.close();
  const ocr = await lerOcr(arq);
  const linhas = ocr.split('\n').filter((l) => /R\$|\d+,\d{2}/.test(l));
  console.log('OCR:', ocr.length, 'caracteres | linhas com preco:', linhas.length);
  console.log(linhas.slice(0, 12).join('\n'));
})().catch((e) => { console.error('erro:', e.message); process.exit(1); });
