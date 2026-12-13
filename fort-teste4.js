const puppeteer = require('puppeteer-core');
const { lerOcr } = require('./ofertas');
const URL = 'https://www.fortatacadista.com.br/encartes';
(async () => {
  const exe = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser');
  const b = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,3000'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1200, height: 3000 });
  await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
  await new Promise((r) => setTimeout(r, 5000));
  const arq = process.cwd() + '/encartes/fort-encartes.png';
  await p.screenshot({ path: arq, fullPage: true });
  console.log('texto:', JSON.stringify((await p.evaluate(() => document.body.innerText)).slice(0, 300)));
  await b.close();
  const ocr = await lerOcr(arq);
  const linhas = ocr.split('\n').filter((l) => /R\$|\d+,\d{2}/.test(l));
  console.log('OCR:', ocr.length, '| linhas com preco:', linhas.length);
  console.log(linhas.slice(0, 12).join('\n'));
})().catch((e) => { console.error('erro:', e.message); process.exit(1); });
