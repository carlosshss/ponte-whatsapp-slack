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
  // abre o seletor de loja
  const abriu = await p.evaluate(() => {
    const alvo = [...document.querySelectorAll('button,a,div')].find((e) => /Balneário Camboriu/i.test(e.innerText || '') && (e.innerText || '').length < 80);
    if (alvo) { alvo.click(); return alvo.innerText.slice(0, 40); }
    return null;
  });
  console.log('seletor clicado:', abriu);
  await new Promise((r) => setTimeout(r, 3000));
  const modal = await p.evaluate(() => {
    const d = document.querySelector('[role="dialog"], dialog, .modal, [class*="modal"]') || document.body;
    const selects = [...document.querySelectorAll('select')].map((s) => ({ name: s.name, opts: [...s.options].slice(0, 8).map((o) => o.text) }));
    const botoes = [...document.querySelectorAll('button')].map((x) => (x.innerText || '').trim()).filter(Boolean).slice(0, 25);
    return { texto: (d.innerText || '').slice(0, 500), selects, botoes };
  });
  console.log(JSON.stringify(modal, null, 1).slice(0, 1800));
  const arq = process.cwd() + '/encartes/fort-modal.png';
  await p.screenshot({ path: arq, fullPage: false });
  await b.close();
  const ocr = await lerOcr(arq);
  console.log('OCR modal:', ocr.slice(0, 300));
})().catch((e) => { console.error('erro:', e.message); process.exit(1); });
