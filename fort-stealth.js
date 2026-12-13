const puppeteer = require('puppeteer-core');
const { lerOcr } = require('./ofertas');
const URL = 'https://www.fortatacadista.com.br/encartes/sc/rio-do-sul/rio-do-sul-255';
(async () => {
  const exe = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser');
  const b = await puppeteer.launch({
    executablePath: exe, headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--window-size=1366,2400',
      '--disable-blink-features=AutomationControlled', '--lang=pt-BR'],
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 2400 });
  await p.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36');
  await p.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'languages', { get: () => ['pt-BR', 'pt'] });
  });
  await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
  await new Promise((r) => setTimeout(r, 6000));
  for (let i = 0; i < 5; i++) { await p.evaluate(() => window.scrollBy(0, 1800)); await new Promise((r) => setTimeout(r, 1200)); }
  const info = await p.evaluate(() => {
    const imgs = [...document.images].map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, src: (i.currentSrc || i.src).slice(0, 140) })).filter((x) => x.w > 100 || x.h > 100);
    const canvas = document.querySelectorAll('canvas').length;
    const pdf = [...document.querySelectorAll('embed,object,iframe')].map((e) => (e.src || e.data || '').slice(0, 120));
    const texto = document.body.innerText;
    return { nImgs: imgs.length, imgs: imgs.slice(0, 8), canvas, pdf, trechoEncarte: (texto.match(/Encartes disponíveis[^]*?$/) || [''])[0].slice(0, 300) };
  });
  console.log(JSON.stringify(info, null, 1).slice(0, 2000));
  const arq = process.cwd() + '/encartes/fort-stealth.png';
  await p.screenshot({ path: arq, fullPage: true });
  await b.close();
  const ocr = await lerOcr(arq);
  const precos = ocr.split('\n').filter((l) => /R\$|\d+,\d{2}/.test(l));
  console.log('OCR:', ocr.length, '| linhas com preco:', precos.length);
  console.log(precos.slice(0, 10).join('\n'));
})().catch((e) => { console.error('erro:', e.message); process.exit(1); });
