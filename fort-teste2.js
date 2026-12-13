const puppeteer = require('puppeteer-core');
const URL = 'https://www.fortatacadista.com.br/encartes/sc/rio-do-sul/rio-do-sul-255';
(async () => {
  const exe = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser');
  const b = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,1800'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1200, height: 1800 });
  await p.goto(URL, { waitUntil: 'networkidle2', timeout: 90000 });
  await new Promise((r) => setTimeout(r, 4000));
  const info = await p.evaluate(() => {
    const imgs = [...document.images].filter((i) => i.naturalWidth > 200).map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, src: i.currentSrc.slice(0, 120), alt: (i.alt || '').slice(0, 40) }));
    const links = [...document.querySelectorAll('a')].map((a) => ({ t: (a.innerText || '').trim().slice(0, 40), href: (a.getAttribute('href') || '').slice(0, 100) })).filter((x) => /encarte|folheto|tabloide|oferta/i.test(x.t + x.href));
    const iframes = [...document.querySelectorAll('iframe')].map((f) => f.src);
    const botoes = [...document.querySelectorAll('button')].map((x) => (x.innerText || '').trim().slice(0, 30)).filter(Boolean).slice(0, 20);
    return { imgs: imgs.slice(0, 10), links: links.slice(0, 10), iframes: iframes.slice(0, 5), botoes };
  });
  console.log(JSON.stringify(info, null, 1).slice(0, 2500));
  await b.close();
})().catch((e) => { console.error('erro:', e.message); process.exit(1); });
