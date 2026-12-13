const puppeteer = require('puppeteer-core');
const { lerOcr } = require('./ofertas');
const URL = 'https://www.fortatacadista.com.br/encartes/sc/rio-do-sul/rio-do-sul-255';
(async () => {
  const exe = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser');
  const b = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--window-size=1366,2400', '--disable-blink-features=AutomationControlled'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 2400 });
  await p.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36');
  await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
  await new Promise((r) => setTimeout(r, 4000));
  const aceitou = await p.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^Aceitar$/i.test((x.innerText || '').trim()));
    if (b) { b.click(); return true; } return false;
  });
  console.log('aceitou cookies:', aceitou);
  await new Promise((r) => setTimeout(r, 6000));
  for (let i = 0; i < 6; i++) { await p.evaluate(() => window.scrollBy(0, 1500)); await new Promise((r) => setTimeout(r, 1200)); }
  const info = await p.evaluate(() => ({
    iframes: [...document.querySelectorAll('iframe')].map((f) => (f.src || '').slice(0, 120)),
    imgs: [...document.images].filter((i) => i.naturalWidth > 500).map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, src: (i.currentSrc || i.src).slice(0, 120) })).slice(0, 8),
    texto: document.body.innerText.slice(-600),
  }));
  console.log(JSON.stringify(info, null, 1).slice(0, 1800));
  const arq = process.cwd() + '/encartes/fort-cookies.png';
  await p.screenshot({ path: arq, fullPage: true });
  await b.close();
  const ocr = await lerOcr(arq);
  const precos = ocr.split('\n').filter((l) => /R\$\s*\d+,\d{2}/.test(l));
  console.log('OCR:', ocr.length, '| precos:', precos.length);
  console.log(precos.slice(0, 12).join('\n'));
})().catch((e) => { console.error('erro:', e.message); process.exit(1); });
