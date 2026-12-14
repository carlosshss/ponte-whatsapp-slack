'use strict';
// Conferência visual do painel (P1/M01/M20): sobe o painel com dados de teste, abre cada tela em 390, 768 e 1440 px
// nos temas claro e escuro, mede rolagem horizontal e guarda capturas. Não toca na produção: base temporária, porta 0.
// Uso: node painel-visual.js [pasta-das-capturas]   (precisa de Chromium; PONTE_CHROMIUM aponta o executável)
const fs = require('fs'), os = require('os'), path = require('path');
const { once } = require('node:events');

const LARGURAS = [390, 768, 1440];
const TEMAS = ['claro', 'escuro'];
const SENHA = 'senha-de-teste-123';

function dadosDeTeste() {
  const h = new Date(), z = (n) => String(n).padStart(2, '0'), mes = `${h.getFullYear()}-${z(h.getMonth() + 1)}`;
  const d = (n) => `${mes}-${z(n)}T12:00:00.000Z`;
  const tx = (o) => ({ id: 't' + Math.random().toString(36).slice(2, 8), date: d(3), description: 'Compra', amount: -10, type: 'DEBIT', conta: 'Conta A', accountId: 'A', contaTipo: 'BANK', ...o });
  const trs = [
    tx({ id: 'sal', amount: 5000, type: 'CREDIT', description: 'Salário da empresa com um nome muito comprido para conferir a quebra de linha em tela pequena', date: d(1) }),
    tx({ id: 'mer', amount: -150.5, description: 'Mercado Bom Preço', date: d(3) }),
    tx({ id: 'app', amount: -400, description: 'Aplicação RDB', date: d(4) }),
    tx({ id: 'cc', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', amount: 99.99, description: 'Notebook 2/4', date: d(5), creditCardMetadata: { installmentNumber: 2, totalInstallments: 4 } }),
    tx({ id: 'sem', amount: null, description: 'Lançamento sem valor', date: d(6) }),
  ];
  return { trs, extras: { gastos: [{ id: 1, dia: `${mes}-07`, valor: '12.34', desc: 'Pão', cat: 'mercado' }] }, contas: { lanc: [
    { id: 'l1', n: 1, tipo: 'despesa', nome: 'Aluguel', valor: 1200, data: `${mes}-05`, pago: false },
    { id: 'l2', n: 2, tipo: 'despesa', nome: 'Condomínio com um nome bem comprido para testar quebra de linha no celular', valor: 300.5, data: `${mes}-08`, pago: true },
    { id: 'l3', n: 3, tipo: 'receita', nome: 'Salário', valor: 5000, data: `${mes}-01`, pago: true },
  ] } };
}

async function medir({ navegador, url, cookie, destino, largura, tema, pasta }) {
  {
    const ctx = await navegador.newContext({ viewport: { width: largura, height: largura < 500 ? 844 : 900 }, deviceScaleFactor: 1, colorScheme: tema === 'escuro' ? 'dark' : 'light' });
    await ctx.addCookies([{ name: cookie.nome, value: cookie.valor, url }]);
    await ctx.addInitScript((t) => { try { localStorage.setItem('tema', t); } catch {} }, tema);
    const pagina = await ctx.newPage();
    const erros = [];
    pagina.on('pageerror', (e) => erros.push(String(e.message || e)));
    pagina.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
    await pagina.goto(url + '/#' + destino, { waitUntil: 'load' });
    await pagina.waitForTimeout(destino === 'dinheiro/extrato' ? 1500 : 700);
    const r = await pagina.evaluate(() => {
      const de = document.documentElement, largura = de.clientWidth;
      const largos = [];
      for (const e of document.body.querySelectorAll('*')) {
        const b = e.getBoundingClientRect();
        if (b.width > 0 && b.right > largura + 1 && getComputedStyle(e).position !== 'fixed') {
          let pai = e.parentElement, cortado = false;
          while (pai && pai !== document.body) { const o = getComputedStyle(pai).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { cortado = true; break; } pai = pai.parentElement; }
          if (!cortado) largos.push((e.tagName + '.' + String(e.className || '').split(' ')[0]).slice(0, 60) + ' ' + Math.round(b.right));
        }
      }
      return { rolagem: de.scrollWidth > largura + 1, scrollWidth: de.scrollWidth, largura, largos: largos.slice(0, 6), titulo: (document.querySelector('h1,h2') || {}).textContent || '' };
    });
    if (pasta) { fs.mkdirSync(pasta, { recursive: true }); await pagina.screenshot({ path: path.join(pasta, `${destino.replace(/\//g, '_') || 'inicio'}-${largura}-${tema}.png`), fullPage: false }); }
    await ctx.close();
    // 503/404 vêm de integrações que o teste deixa de fora de propósito; o que importa aqui são erros do próprio painel
    return { ...r, erros: erros.filter((e) => !/Failed to load resource/.test(e)) };
  }
}

async function principal(pasta, destinos) {
  const { chromium } = require('playwright');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-visual-'));
  const { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha(SENHA)));
  fs.cpSync(path.join(__dirname, 'painel-web'), path.join(base, 'painel-web'), { recursive: true });
  const estado = dadosDeTeste();
  const trs = estado.trs; delete estado.trs;
  const financas = { pluggyOk: () => true, transacoes: async () => trs, saldos: async () => null, nomes: () => ({}) };
  const painel = criarPainel({ base, estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas, tiposAvisos: {}, host: '127.0.0.1', porta: 0, intervaloBanco: 5 });
  const srv = painel.iniciar();
  if (!srv.listening) await once(srv, 'listening');
  const url = 'http://127.0.0.1:' + srv.address().port;
  const resultados = [];
  try {
    const login = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: SENHA }) });
    const [nome, valor] = String(login.headers.get('set-cookie')).split(';')[0].split('=');
    const cookie = { nome, valor: valor || '' };
    const navegador = await chromium.launch({ executablePath: process.env.PONTE_CHROMIUM || undefined });
    try {
      for (const destino of destinos) for (const largura of LARGURAS) for (const tema of TEMAS) {
        const r = await medir({ navegador, url, cookie, destino, largura, tema, pasta });
        resultados.push({ destino, largura, tema, ...r });
      }
    } finally { await navegador.close(); }
  } finally { srv.close(); fs.rmSync(base, { recursive: true, force: true }); }
  return resultados;
}

module.exports = { principal, LARGURAS };

if (require.main === module) {
  const abas = process.argv[3] ? process.argv[3].split(',') : require('./painel-web-destinos');
  principal(process.argv[2] || path.join(os.tmpdir(), 'painel-visual'), abas).then((rs) => {
    let ruim = 0;
    const resumo = path.join(process.argv[2] || os.tmpdir(), 'resultado.json');
    try { fs.mkdirSync(path.dirname(resumo), { recursive: true }); fs.writeFileSync(resumo, JSON.stringify(rs, null, 1)); } catch { /* só evidência */ }
    for (const r of rs) {
      const problema = r.rolagem || r.erros.length;
      if (problema) { ruim++; console.log(`✗ ${r.destino || 'inicio'} ${r.largura}px ${r.tema}: ${r.rolagem ? `rolagem horizontal (${r.scrollWidth} > ${r.largura}) ${r.largos.join('; ')}` : ''} ${r.erros.slice(0, 1).map((e) => e.slice(0, 120)).join(' | ')}`); }
    }
    console.log(`${rs.length} telas conferidas, ${ruim} com problema.`);
    process.exit(ruim ? 1 : 0);
  }).catch((e) => { console.error(e); process.exit(2); });
}
