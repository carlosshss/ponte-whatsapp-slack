const puppeteer = require('puppeteer-core');
const URL = 'https://www.fortatacadista.com.br/encartes/sc/rio-do-sul/rio-do-sul-255';
(async () => {
  const exe = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser');
  const b = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,2000'] });
  const p = await b.newPage();
  const vistos = new Set();
  p.on('response', (r) => {
    const u = r.url();
    if (/encarte|folheto|flyer|tabloide|\.pdf|\.png|\.jpg|graphql/i.test(u) && !vistos.has(u)) {
      vistos.add(u);
      console.log('RESP', r.status(), u.slice(0, 180));
    }
  });
  await p.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await new Promise((r) => setTimeout(r, 12000));
  console.log('--- clicando no que parecer encarte ---');
  for (const t of ['Encartes disponíveis', 'Mostrar mais', 'Mercearia', 'Ofertas']) {
    const el = await p.evaluateHandle((txt) => [...document.querySelectorAll('button,a,div')].find((e) => (e.innerText || '').trim() === txt), t);
    try { if (el.asElement()) { await el.asElement().click(); console.log('cliquei:', t); await new Promise((r) => setTimeout(r, 4000)); } } catch { /* sem elemento */ }
  }
  await new Promise((r) => setTimeout(r, 5000));
  console.log('texto agora:', JSON.stringify((await p.evaluate(() => document.body.innerText)).slice(0, 700)));
  await b.close();
})().catch((e) => { console.error('erro:', e.message); process.exit(1); });
