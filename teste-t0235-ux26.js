'use strict';
// T-0235/UX26 — preço atual, histórico validado, melhor loja/frete e cobertura reconciliada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarPrecosEstoque, avaliar, resumirErro } = require('./precos-estoque');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const dia = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

test('UX26: falha repetida com pontuação/caixa diferente vira uma só, sem esconder o erro', () => {
  assert.equal(resumirErro('A tela do celular estava bloqueada. A tela do celular estava bloqueada! a TELA do celular estava bloqueada'),
    'A tela do celular estava bloqueada.');
  assert.equal(resumirErro('App fechou; tela bloqueada'), 'App fechou; tela bloqueada');
  assert.equal(resumirErro(''), '');
});

test('UX26: avaliar ignora histórico incompatível, kit e base diferente; usa só o validado', () => {
  const agora = Date.now();
  const item = { nome: 'Café 500g', estado: 'acabou' };
  const r = {
    atual: { loja: 'amazon', titulo: 'Café Torrado e Moído 500g', preco: 20, em: agora },
    hist: [
      { dia: dia(1), preco: 1, titulo: 'Café Solúvel 500g', compativel: false },
      { dia: dia(2), preco: 2, titulo: 'Café Torrado 1kg' },
      { dia: dia(3), preco: 15, titulo: 'Café Torrado 500g', compativel: true },
      { dia: dia(4), preco: 16, titulo: 'Café Torrado 500g', compativel: true },
      { dia: dia(5), preco: 17, titulo: 'Café Torrado 500g', compativel: true },
      { dia: dia(0), preco: 20, titulo: 'Café Torrado 500g', compativel: true },
    ],
  };
  const v = avaliar(r, item);
  assert.ok(v && v.tom, 'tem veredito');
  assert.ok(!/R\$ 1,00|R\$ 2,00/.test(v.texto), 'preço incompatível/kit não entra na série: ' + v.texto);
  assert.ok(/costuma|menor/.test(v.texto));
});

test('UX26: legado sem loja não vira preço atual nem cobertura; preserva evidência e link histórico', () => {
  const estado = { precosEstoque: { itens: { k: { nome: 'Ketchup 1kg', hist: [], atual: { titulo: 'Ketchup Heinz 1kg', preco: 12.5, url: 'https://www.amazon.com.br/dp/B0X', em: Date.now() } } } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Ketchup 1kg', marca: 'Heinz', estado: 'acabou' }], buscar: async () => null });
  const [p] = P.painel();
  assert.equal(p.estadoCotacao, 'legado');
  assert.equal(p.preco, null);
  assert.equal(p.precoUsavel, false);
  assert.equal(p.precoAnterior, 12.5);
  assert.match(p.situacao, /histórico externo|leitura antiga/i);
  assert.match(p.link, /amazon\.com\.br/);
  assert.equal(P.planoMensal().itens.every((i) => i.preco === null), true);
});

test('UX26: preço anterior mostra dia e hora de Brasília e não se confunde com preço encontrado', () => {
  const em = Date.parse('2026-12-16T12:16:00Z'); // 09:16 em Brasília
  const estado = { precosEstoque: { itens: { a: { nome: 'Arroz 1kg', hist: [], erro: 'A tela do celular estava bloqueada', atual: { loja: 'amazon', titulo: 'Arroz Tipo 1 1kg', preco: 24.9, em } } } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Arroz 1kg', estado: 'acabou' }], buscar: async () => null });
  const [p] = P.painel();
  assert.equal(p.estadoCotacao, 'anterior');
  assert.match(p.situacao, /Preço anterior — de 16\/12 às 09:16/);
  assert.doesNotMatch(p.situacao, /Preço encontrado/);
});

test('UX26: alternativas guardam loja, link, frete, hora e medida; painel entrega dados comparáveis', () => {
  const agora = Date.now();
  const estado = { precosEstoque: { itens: { x: { nome: 'Alho triturado 1kg', hist: [], atual: { loja: 'shopee', titulo: 'Alho Triturado 1kg', preco: 20.99, frete: null, em: agora,
    alternativas: [
      { loja: 'mercadoLivre', lojaNome: 'Mercado Livre', produto: 'Alho Triturado 400g', preco: 12.33, frete: 5.9, kit: false, link: 'https://lista.mercadolivre.com.br/alho', tipoLink: 'busca', unitario: { valor: 30.83, rotulo: 'kg' }, em: agora },
      { loja: 'amazon', lojaNome: 'Amazon', produto: 'Alho Triturado 1kg', preco: 22, frete: null, kit: false, link: null, tipoLink: null, unitario: { valor: 22, rotulo: 'kg' }, em: agora },
    ] } } } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Alho triturado 1kg', estado: 'aberto' }], buscar: async () => null });
  const [p] = P.painel();
  assert.equal(p.preco, 20.99);
  assert.equal(p.unidade, undefined);
  assert.equal(p.alternativas.length, 2);
  assert.equal(p.alternativas[0].em, agora);
  assert.equal(p.alternativas[1].link, null);
  const a = app();
  const trecho = a.slice(a.indexOf('function cartaoPrecoDaLista'), a.indexOf('function precosDaListaDeCompras'));
  assert.match(trecho, /casa-outras-lojas/);
  assert.match(trecho, /frete não informado/);
  assert.match(trecho, /à parte/);
  assert.match(trecho, /link do anúncio indisponível/);
  assert.match(trecho, /Abrir anúncio/);
  assert.match(trecho, /Ver busca na loja/);
  assert.match(trecho, /relacao\(a\)/);
  assert.match(trecho, /h\.compativel !== false/);
  assert.match(trecho, /Histórico de referências/);
  assert.match(trecho, /origem não informada/);
  assert.doesNotMatch(trecho, /Também encontrado/);
});

test('UX26: cobertura soma todos os estados e kits ficam separados', () => {
  const a = app();
  const precos = a.slice(a.indexOf('function precosDaCasa'), a.indexOf('function estadoPreco'));
  for (const pedaco of ['soma:', 'itens distintos', 'falhas', 'semResultado', 'pendentes', 'outrosEstados', 'kits', 'anteriores', 'legados', 'incompativeis']) assert.ok(precos.includes(pedaco), pedaco);
  assert.match(precos, /kits \? ' · ' \+ kits \+ ' kit\(s\) a conferir/);
});
