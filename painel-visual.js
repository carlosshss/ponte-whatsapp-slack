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
      // acessibilidade básica: nome para botões, links e campos; um h1; região principal; alvos de toque
      const visivel = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const rotulo = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') ? (document.getElementById(e.getAttribute('aria-labelledby')) || {}).textContent : '') || e.textContent || e.title || '').trim();
      const semNome = [];
      for (const e of document.querySelectorAll('button, a[href]')) if (visivel(e) && !rotulo(e)) semNome.push(e.tagName + '.' + String(e.className || '').split(' ')[0]);
      for (const e of document.querySelectorAll('input:not([type=hidden]), select, textarea')) if (visivel(e) && !(e.labels && e.labels.length) && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.title) semNome.push(e.tagName + '[' + (e.type || '') + ']' + (e.placeholder ? ' ' + e.placeholder.slice(0, 24) : ''));
      const pequenos = [];
      if (largura < 500) for (const e of document.querySelectorAll('button, a[href], input, select')) { if (!visivel(e)) continue; const b = e.getBoundingClientRect(); if (b.height < 32 && b.width < 44 && !e.closest('nav.subnav')) pequenos.push((e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 24) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height)); }
      return { rolagem: de.scrollWidth > largura + 1, scrollWidth: de.scrollWidth, largura, largos: largos.slice(0, 6), titulo: (document.querySelector('h1,h2') || {}).textContent || '',
        textoQuebrado: (() => {
          const achados = [], raizTexto = document.getElementById('conteudo') || document.body, andar = document.createTreeWalker(raizTexto, NodeFilter.SHOW_TEXT);
          for (let n = andar.nextNode(); n && achados.length < 3; n = andar.nextNode()) {
            const m = n.nodeValue.match(/\[object [A-Za-z]+\]|\bundefined\b|\bNaN\b|\bnull\b/);
            if (m && n.parentElement && getComputedStyle(n.parentElement).display !== 'none') achados.push(m[0] + ' em «' + (n.parentElement.parentElement || n.parentElement).textContent.trim().replace(/\s+/g, ' ').slice(0, 70) + '»');
          }
          return achados;
        })(),
        a11y: { semNome: semNome.slice(0, 6), h1: document.querySelectorAll('h1').length, main: !!document.querySelector('main, [role=main]'), nav: !!document.querySelector('nav'), lang: de.lang, pequenos: pequenos.slice(0, 5) } };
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
  // Casa, contas, estoque e preços de verdade (sem rede), para as telas mostrarem dados e não só estados vazios
  estado.extras.estoque = { cafe: { qtd: null, min: 1 }, arroz: { qtd: 2, min: 1 }, 'detergente neutro de louça concentrado com nome bem comprido': { qtd: 0, min: 2 } };
  estado.mercadoProd = { itens: [{ id: 1, nome: 'Café torrado e moído extra forte 500 g', marca: 'Pilão', qtd: 500, un: 'g', base: 'g', pago: 18.9, pagoUnit: 0.0378, criado: Date.now(), ultimoCheck: Date.now() - 3600000,
    ofertas: [{ loja: 'Mercado Bom Preço Atacado', preco: 16.5, preco_unit: 0.033, unidade: 'g', total: 16.5, link: 'https://exemplo.com.br/cafe', em: Date.now() - 7200000 }] }], seq: 1, compras: [{ nome: 'Café', total: 18.9, dia: '2026-12-01', loja: 'Mercado' }], notas: [], fotosPend: [], fotosRespondidas: [] };
  const extras = require('./extras').criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '{"ofertas":[]}' });
  const contas = require('./contas').criarContas({ estado, salvarEstado() {} });
  const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, mercado, contas });
  const agora = Date.now();
  const melhoriasLista = () => [{ id: 1, titulo: 'Mostrar o consumo de energia por cômodo no painel com um título bem longo', texto: 'x', estado: 'fazendo', em: agora - 600000, hist: [] }, { id: 2, titulo: 'Cor do botão', texto: 'x', estado: 'aplicada', em: agora - 86400000, hist: [] }];
  const historicoAvisos = Array.from({ length: 12 }, (_, i) => ({ id: 'n' + i, em: agora - i * 5 * 3600000, tipos: i % 3 ? ['contas'] : ['estoque'], privado: i % 4 === 0, situacao: i % 5 === 0 ? 'falhas' : 'avisos', caixa: 'nova', quantidade: 1 + (i % 3), entregueEm: i % 5 === 0 ? null : agora - i * 5 * 3600000 + 800 }));
  const financas = { pluggyOk: () => true, transacoes: async () => trs, saldos: async () => null, nomes: () => ({}) };
  const painel = criarPainel({ base, estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas, tiposAvisos: { contas: 'Contas', estoque: 'Estoque' }, host: '127.0.0.1', porta: 0, intervaloBanco: 5,
    casa, melhoriasLista, entregaAvisos: () => ({ historico: historicoAvisos, pendentes: 1, adiadosSilencio: 0, falhas: 2, avisos: 7, grupo: 3, lotes: 0, mudo: 1 }), moverNotificacao: () => true });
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
      const problema = r.rolagem || r.erros.length || r.textoQuebrado.length || r.a11y.semNome.length || r.a11y.h1 !== 1 || !r.a11y.main || !r.a11y.lang;
      if (problema) { ruim++; console.log(`✗ ${r.destino || 'inicio'} ${r.largura}px ${r.tema}: ${r.rolagem ? `rolagem horizontal (${r.scrollWidth} > ${r.largura}) ${r.largos.join('; ')}` : ''} ${r.erros.slice(0, 1).map((e) => e.slice(0, 120)).join(' | ')}${r.a11y.semNome.length ? ' sem nome: ' + r.a11y.semNome.join('; ') : ''}${r.a11y.h1 !== 1 ? ' h1=' + r.a11y.h1 : ''}${!r.a11y.main ? ' sem main' : ''}${r.textoQuebrado.length ? ' TEXTO QUEBRADO: ' + r.textoQuebrado.join(', ') : ''}`); }
    }
    console.log(`${rs.length} telas conferidas, ${ruim} com problema.`);
    process.exit(ruim ? 1 : 0);
  }).catch((e) => { console.error(e); process.exit(2); });
}
