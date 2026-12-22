'use strict';
// Testes da P1 (painel): procedência dos dados, livro financeiro em centavos e correções do painel web.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

const proc = require('./procedencia');
const fin = require('./financeiro-consolidado');

// ---------- M02: procedência ----------
test('procedência: ausente nunca vira zero; estimado e velho não passam por real', () => {
  const agora = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(proc.classificarValor({ valor: null, agora }).estado, 'desconhecido');
  assert.equal(proc.classificarValor({ valor: '', agora }).estado, 'desconhecido');
  assert.equal(proc.classificarValor({ valor: 'abc', agora }).estado, 'desconhecido');
  assert.equal(proc.classificarValor({ valor: undefined, agora }).valor, null, 'sem valor não vira 0');
  assert.equal(proc.classificarValor({ valor: 0, agora }).estado, 'real', 'zero informado é um valor real');
  assert.equal(proc.classificarValor({ valor: 10, estimado: true, agora }).estado, 'estimado');
  const velho = proc.classificarValor({ valor: '12.5', em: agora - 3 * 3600000, maxIdadeMs: 3600000, agora });
  assert.equal(velho.estado, 'desatualizado');
  assert.equal(velho.valor, 12.5);
  assert.equal(proc.classificarValor({ valor: 1, em: agora - 60000, maxIdadeMs: 3600000, agora }).estado, 'real');
});

test('procedência: fonte sem leitura é desconhecida e falha posterior fica registrada', () => {
  const agora = 1_000_000_000;
  assert.equal(proc.estadoDaFonte({ agora }).estado, 'desconhecido');
  const f = proc.estadoDaFonte({ em: agora - 7200000, tentativaEm: agora - 60000, motivo: 'timeout', maxIdadeMs: 3600000, agora });
  assert.equal(f.estado, 'desatualizado');
  assert.equal(f.falhouDepoisDaUltimaLeitura, true);
  assert.equal(proc.estadoDaFonte({ em: agora - 1000, maxIdadeMs: 3600000, agora }).estado, 'real');
  assert.equal(proc.piorEstado(['real', 'estimado']), 'estimado');
  assert.equal(proc.piorEstado(['real', 'desatualizado', 'estimado']), 'desatualizado');
  assert.equal(proc.piorEstado(['real', 'desconhecido']), 'desconhecido');
});

// ---------- M03: livro em centavos ----------
const tx = (o) => ({ id: 't' + Math.random().toString(36).slice(2, 8), date: '2026-12-10T12:00:00.000Z', description: 'Compra', amount: -10, type: 'DEBIT', conta: 'Conta A', accountId: 'A', contaTipo: 'BANK', ...o });

test('centavos: conversão exata, sem ruído de ponto flutuante e sem zero presumido', () => {
  assert.equal(fin.paraCentavos(0.1 + 0.2), 30);
  assert.equal(fin.paraCentavos('12.5'), 1250);
  assert.equal(fin.paraCentavos(1.005), 101, 'meio centavo arredonda para cima');
  assert.equal(fin.paraCentavos(-3.456), -346);
  assert.equal(fin.paraCentavos(0), 0);
  for (const ruim of [null, undefined, '', 'abc', NaN, Infinity, {}, [], '1,5', 1e300]) assert.equal(fin.paraCentavos(ruim), null, String(ruim));
  assert.equal(fin.formatarCentavos(123456), 'R$ 1.234,56');
  assert.equal(fin.formatarCentavos(-5), '−R$ 0,05');
  assert.equal(fin.formatarCentavos(null), 'não disponível');
});

test('livro: soma de muitos valores quebrados fecha no centavo', () => {
  const trs = Array.from({ length: 1000 }, (_, i) => tx({ id: 'x' + i, amount: -0.1 }));
  const r = fin.resumir(fin.consolidar({ trs }).lancamentos);
  assert.equal(r.despesas.centavos, -10000, '1000 × R$ 0,10 = R$ 100,00 exatos');
  assert.equal(r.despesas.ids.length, 1000);
});

test('livro: Pix entre as próprias contas e aplicação não entram em receitas nem despesas', () => {
  const trs = [
    tx({ id: 's', amount: -500, description: 'Pix enviado|JOAO', operationType: 'PIX', accountId: 'A', conta: 'Conta A' }),
    tx({ id: 'e', amount: 500, type: 'CREDIT', description: 'Pix recebido|JOAO', operationType: 'PIX', accountId: 'B', conta: 'Conta B', date: '2026-12-10T13:00:00.000Z' }),
    tx({ id: 'a', amount: -200, description: 'Aplicação RDB' }),
    tx({ id: 'm', amount: -42.5, description: 'Mercado' }),
    tx({ id: 'r', amount: 3000, type: 'CREDIT', description: 'Salário' }),
  ];
  const { lancamentos } = fin.consolidar({ trs });
  const r = fin.resumir(lancamentos);
  assert.equal(r.receitas.centavos, 300000);
  assert.equal(r.despesas.centavos, -4250);
  assert.deepEqual(r.fora['entre-contas'].ids.sort(), ['b:e', 'b:s']);
  assert.equal(r.fora['entre-contas'].centavos, 0, 'o par se anula');
  assert.deepEqual(r.fora.aplicacao.ids, ['b:a']);
  assert.equal(r.saldo.centavos, 300000 - 4250);
});

test('livro: compra no cartão conta uma vez; o pagamento da fatura fica de fora', () => {
  const trs = [
    tx({ id: 'c1', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', amount: 120, description: 'Loja X' }),
    tx({ id: 'c2', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', amount: 80, description: 'Loja Y' }),
    tx({ id: 'pg', amount: -200, description: 'Pagamento de fatura Cartão' }),
  ];
  const { lancamentos, avisos } = fin.consolidar({ trs });
  const r = fin.resumir(lancamentos);
  assert.equal(r.despesas.centavos, -20000, 'R$ 200 de gasto, não R$ 400');
  assert.deepEqual(r.fora.fatura.ids, ['b:pg']);
  assert.equal(avisos.some((a) => a.tipo === 'fatura-sem-compras'), false);
});

test('livro: sem as compras do cartão, o pagamento da fatura volta a contar e avisa', () => {
  const trs = [tx({ id: 'pg', amount: -350, description: 'Pagamento de fatura Cartão' })];
  const { lancamentos, avisos } = fin.consolidar({ trs });
  assert.equal(fin.resumir(lancamentos).despesas.centavos, -35000, 'o gasto não some só porque falta o detalhe');
  assert.deepEqual(avisos.find((a) => a.tipo === 'fatura-sem-compras').ids, ['b:pg']);
});

test('livro: estorno reduz a despesa e a compra continua rastreável', () => {
  const trs = [
    tx({ id: 'compra', contaTipo: 'CREDIT', conta: 'Cartão', amount: 100, description: 'Loja Z' }),
    tx({ id: 'volta', contaTipo: 'CREDIT', conta: 'Cartão', amount: -100, type: 'CREDIT', description: 'Estorno Loja Z' }),
    tx({ id: 'parcial', contaTipo: 'CREDIT', conta: 'Cartão', amount: 60, description: 'Loja W' }),
    tx({ id: 'volta2', contaTipo: 'CREDIT', conta: 'Cartão', amount: -25.5, description: 'Estorno parcial Loja W' }),
  ];
  const r = fin.resumir(fin.consolidar({ trs }).lancamentos);
  assert.equal(r.estornos.centavos, 12550);
  assert.equal(r.despesas.centavos, -(10000 + 6000) + 12550);
  assert.deepEqual(r.despesas.ids.sort(), ['b:compra', 'b:parcial', 'b:volta', 'b:volta2']);
});

test('livro: valor ausente deixa o total parcial e nunca vira zero', () => {
  const trs = [tx({ id: 'ok', amount: -10 }), tx({ id: 'sem', amount: null }), tx({ id: 'txt', amount: 'abc' })];
  const gastos = [{ id: 1, dia: '2026-12-01', valor: null, desc: 'Sem preço' }, { id: 2, dia: '2026-12-02', valor: '7.5', desc: 'Pão' }];
  const { lancamentos } = fin.consolidar({ trs, gastos });
  const r = fin.resumir(lancamentos);
  assert.equal(r.parcial, true);
  assert.deepEqual(r.semValor.sort(), ['b:sem', 'b:txt', 'g:1']);
  assert.equal(r.despesas.centavos, -1000 - 750);
  assert.equal(r.procedencia, 'desconhecido');
  const sem = lancamentos.find((x) => x.id === 'b:sem');
  assert.equal(sem.centavos, null);
  assert.equal(sem.procedencia, 'desconhecido');
  assert.equal(fin.resumir([]).parcial, false);
  assert.equal(fin.resumir([]).despesas.centavos, 0);
});

test('livro: gasto do banco, nota e vínculo não contam duas vezes', () => {
  const trs = [tx({ id: 'PLG1', amount: -89.9, description: 'Farmácia' })];
  const gastos = [
    { id: 10, dia: '2026-12-10', valor: 89.9, desc: 'Farmácia', cat: 'saúde', banco: true, pluggyId: 'PLG1' },
    { id: 11, dia: '2026-12-10', valor: 50, desc: 'Nota mercado', nota: true, documento: 'NF-123' },
    { id: 12, dia: '2026-12-10', valor: 50, desc: 'Mercado (banco)', banco: true, documento: 'NF-123' },
    { id: 13, dia: '2026-12-11', valor: 20, desc: 'Padaria', vinculo: 'v1' },
    { id: 14, dia: '2026-12-11', valor: 20, desc: 'Padaria nota', nota: true, vinculo: 'v1' },
  ];
  const { lancamentos } = fin.consolidar({ trs, gastos });
  const r = fin.resumir(lancamentos);
  assert.equal(r.despesas.centavos, -(8990 + 5000 + 2000), 'cada compra uma vez');
  const banco = lancamentos.find((x) => x.id === 'b:PLG1');
  assert.deepEqual(banco.ligados, ['g:10']);
  assert.equal(banco.categoria, 'saúde', 'a categoria anotada enriquece o extrato');
  assert.equal(lancamentos.find((x) => x.id === 'g:10').fora, 'duplicada');
  assert.equal(lancamentos.find((x) => x.id === 'g:12').fora, 'duplicada');
  assert.equal(lancamentos.find((x) => x.id === 'g:14').duplicaDe, 'g:13');
  assert.deepEqual(r.fora.duplicada.ids.sort(), ['g:10', 'g:12', 'g:14']);
});

test('livro: valores parecidos de fontes diferentes só avisam, não somem', () => {
  const trs = [tx({ id: 'b1', amount: -30, date: '2026-12-05T12:00:00.000Z', description: 'Lanche' })];
  const gastos = [{ id: 1, dia: '2026-12-05', valor: 30, desc: 'Lanche à mão' }];
  const { lancamentos, avisos } = fin.consolidar({ trs, gastos });
  assert.equal(fin.resumir(lancamentos).despesas.centavos, -6000, 'sem ligação explícita, os dois contam');
  assert.equal(avisos[0].tipo, 'possivel-duplicata');
  assert.deepEqual(lancamentos.find((x) => x.id === 'g:1').possivelDuplicata, ['b:b1']);
});

test('livro: filtros, ordenação e páginas', () => {
  const trs = [];
  for (let i = 1; i <= 120; i++) trs.push(tx({ id: 'n' + i, amount: -i, date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T12:00:00.000Z`, description: i % 2 ? 'Mercado Bom' : 'Posto Shell', conta: i % 3 ? 'Conta A' : 'Conta B' }));
  const { lancamentos } = fin.consolidar({ trs });
  const so = fin.filtrar(lancamentos, { q: 'mercado' });
  assert.equal(so.length, 60);
  assert.equal(fin.filtrar(lancamentos, { q: 'MERCADO', conta: 'conta b' }).length, 20);
  assert.equal(fin.filtrar(lancamentos, { de: '2026-11-10', ate: '2026-11-12' }).every((x) => x.data >= '2026-11-10' && x.data <= '2026-11-12'), true);
  assert.equal(fin.filtrar(lancamentos, { de: 'lixo' }).length, 120, 'data inválida é ignorada');
  const p1 = fin.paginar(lancamentos, { ordem: 'valor-desc', pagina: 1, por: 50 });
  assert.equal(p1.itens.length, 50);
  assert.equal(p1.paginas, 3);
  assert.equal(p1.itens[0].centavos, -12000);
  const p3 = fin.paginar(lancamentos, { ordem: 'valor-desc', pagina: 99, por: 50 });
  assert.equal(p3.pagina, 3);
  assert.equal(p3.itens.length, 20);
  assert.equal(fin.paginar(lancamentos, { ordem: 'qualquer-coisa', por: 5000 }).porPagina, 200);
  assert.equal(fin.paginar(lancamentos, { ordem: 'qualquer-coisa' }).ordem, 'data-desc');
});

test('livro: parcelas futuras são estimativas e não repetem o que já foi lançado', () => {
  const mk = (n) => tx({ id: 'pc' + n, contaTipo: 'CREDIT', conta: 'Cartão', amount: 100, description: 'Notebook ' + n + '/4', date: `2026-${String(9 + n).padStart(2, '0')}-15T12:00:00.000Z`, creditCardMetadata: { installmentNumber: n, totalInstallments: 4 } });
  const { lancamentos } = fin.consolidar({ trs: [mk(1), mk(2), mk(3)] });
  const fut = fin.parcelasFuturas(lancamentos, { hoje: '2026-12-14' });
  assert.equal(fut.length, 1, 'só a parcela 4/4 falta');
  assert.equal(fut[0].parcela.n, 4);
  assert.equal(fut[0].data, '2027-01-15');
  assert.equal(fut[0].centavos, -10000);
  assert.equal(fut[0].procedencia, 'estimado');
  assert.equal(fut[0].origem, 'b:pc3');
  assert.equal(fin.parcelasFuturas([{ ...lancamentos[0], parcela: { n: 1, de: 12 }, data: '2026-12-31', fora: null }], { hoje: '2026-12-14' })[1].data, '2027-02-28', 'fim de mês não estoura');
});

test('livro: contas a pagar são conciliadas com o extrato sem reaproveitar lançamento', () => {
  const trs = [tx({ id: 'luz', amount: -150.25, date: '2026-12-09T12:00:00.000Z', description: 'Celesc' }), tx({ id: 'luz2', amount: -150.25, date: '2026-12-20T12:00:00.000Z', description: 'Celesc' })];
  const { lancamentos } = fin.consolidar({ trs });
  const contas = [
    { id: 'c1', tipo: 'despesa', nome: 'Luz', valor: 150.25, data: '2026-12-10', pago: true },
    { id: 'c2', tipo: 'despesa', nome: 'Luz (outra)', valor: 150.25, data: '2026-12-10', pago: true },
    { id: 'c3', tipo: 'despesa', nome: 'Água', valor: 80, data: '2026-12-15', pago: false },
    { id: 'c4', tipo: 'receita', nome: 'Aluguel recebido', valor: 900, data: '2026-12-05', pago: true },
    { id: 'c5', tipo: 'despesa', nome: 'Sem valor', valor: null, data: '2026-12-05', pago: false },
  ];
  const r = fin.conciliarContas(contas, lancamentos);
  assert.deepEqual(r.map((x) => x.situacao), ['conciliada', 'paga-sem-extrato', 'aberta', 'paga-sem-extrato', 'sem-valor']);
  assert.equal(r[0].extratoId, 'b:luz');
  assert.equal(r[4].centavos, null);
  assert.equal(r[4].procedencia, 'desconhecido');
});

// ---------- M01: painel web ----------
async function painelDeTeste({ base: baseDada, ...extra } = {}) {
  const base = baseDada || fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-p1-'));
  const { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  fs.cpSync(path.join(__dirname, 'painel-web'), path.join(base, 'painel-web'), { recursive: true });
  const painel = criarPainel({ base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, ...extra });
  const srv = painel.iniciar();
  if (!srv.listening) await once(srv, 'listening');
  const url = 'http://127.0.0.1:' + srv.address().port;
  const entrar = async () => {
    const r = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    const cookie = String(r.headers.get('set-cookie')).split(';')[0];
    const s = await fetch(url + '/api/sessao', { headers: { cookie } }).then((x) => x.json());
    return { cookie, csrf: s.csrf };
  };
  return { url, srv, base, entrar, fechar: () => { srv.close(); fs.rmSync(base, { recursive: true, force: true }); } };
}

test('painel: o tema é aplicado por arquivo próprio, porque a política de segurança bloqueia script no HTML', async () => {
  const html = fs.readFileSync(path.join(__dirname, 'painel-web', 'index.html'), 'utf8');
  assert.doesNotMatch(html.replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, ''), /<script/i, 'nenhum script embutido no HTML');
  assert.match(html, /<script src="\/tema\.js"><\/script>/, 'carrega o tema antes da folha de estilo, sem defer');
  assert.ok(html.indexOf('/tema.js') < html.indexOf('/app.css'));
  const p = await painelDeTeste();
  try {
    const r = await fetch(p.url + '/tema.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
    assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
    assert.doesNotMatch(r.headers.get('content-security-policy'), /unsafe-inline.*script-src|script-src[^;]*unsafe-inline/);
    assert.match(await r.text(), /localStorage\.getItem\('tema'\)/);
    assert.equal((await fetch(p.url + '/painel.js')).status, 404, 'só os arquivos do painel são servidos');
    assert.equal((await fetch(p.url + '/../painel.js')).status, 404);
  } finally { p.fechar(); }
});

test('painel: o resumo de Hoje não mostra ✓ quando os dados estão indisponíveis', () => {
  // f11-4: o quadro com ☼/✓ saiu; sem dados, "Precisa de você" diz que estão indisponíveis e não mostra ✓
  const { carregarApp, texto } = require('./painel-dom-fixture');
  const tela = texto(carregarApp('#hoje').ctx.abaHoje({ hoje: [] }, '', ''));
  assert.match(tela, /Dados indisponíveis no momento/);
  assert.doesNotMatch(tela, /✓|Nada precisa de você/);
});

test('painel: /api/financeiro exige sessão e devolve centavos, fontes, filtros e o caminho até os lançamentos', async () => {
  const trs = [
    tx({ id: 'sal', amount: 3000, type: 'CREDIT', description: 'Salário', date: '2026-12-01T12:00:00.000Z' }),
    tx({ id: 'mer', amount: -150.5, description: 'Mercado Bom', date: '2026-12-03T12:00:00.000Z' }),
    tx({ id: 'app', amount: -400, description: 'Aplicação RDB', date: '2026-12-04T12:00:00.000Z' }),
    tx({ id: 'cc', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', amount: 99.99, description: 'Loja Cartão', date: '2026-12-05T12:00:00.000Z' }),
    tx({ id: 'sem', amount: null, description: 'Sem valor', date: '2026-12-06T12:00:00.000Z' }),
  ];
  const estado = { extras: { gastos: [{ id: 1, dia: '2026-12-07', valor: '12.34', desc: 'Pão', cat: 'mercado' }] }, contas: { lanc: [{ id: 'c1', tipo: 'despesa', nome: 'Luz', valor: 150.5, data: '2026-12-03', pago: true }] } };
  const p = await painelDeTeste({ estado, intervaloBanco: 5, financas: { pluggyOk: () => true, transacoes: async () => trs, saldos: async () => null, nomes: () => ({}) } });
  try {
    assert.equal((await fetch(p.url + '/api/financeiro')).status, 401, 'sem sessão não mostra dinheiro');
    const { cookie } = await p.entrar();
    const pedir = (q = '') => fetch(p.url + '/api/financeiro' + q, { headers: { cookie } }).then((r) => r.json());
    let j = await pedir();
    for (let i = 0; i < 40 && !j.fontes.extrato.lancamentos; i++) { await new Promise((r) => setTimeout(r, 25)); j = await pedir(); }
    assert.equal(j.unidade, 'centavos');
    assert.equal(j.fontes.extrato.estado, 'real');
    assert.equal(j.fontes.extrato.conectado, true);
    assert.equal(j.resumo.receitas.centavos, 300000);
    assert.equal(j.resumo.despesas.centavos, -(15050 + 9999 + 1234));
    assert.equal(j.resumo.fora.aplicacao.centavos, -40000);
    assert.equal(j.resumo.parcial, true, 'um lançamento sem valor deixa o total parcial');
    assert.equal(j.resumo.semValor, 1);
    assert.equal(j.resumo.procedencia, 'desconhecido');
    assert.equal(j.conciliacao.conciliada, 1);
    assert.equal(j.total, 6);
    assert.equal(typeof j.itens[0].centavos === 'number' || j.itens[0].centavos === null, true);
    // do indicador ao registro: a lista passa a mostrar só o que compõe o valor
    const dep = await pedir('?indicador=despesas&ordem=valor-desc');
    assert.deepEqual(dep.itens.map((x) => x.id), ['b:mer', 'b:cc', 'g:1']);
    assert.equal(dep.itens.reduce((a, x) => a + x.centavos, 0), j.resumo.despesas.centavos, 'a lista fecha com o indicador');
    assert.deepEqual((await pedir('?indicador=fora:aplicacao')).itens.map((x) => x.id), ['b:app']);
    assert.deepEqual((await pedir('?indicador=sem-valor')).itens.map((x) => x.id), ['b:sem']);
    assert.equal((await pedir('?indicador=qualquer')).total, 6, 'indicador desconhecido não filtra nem quebra');
    const filtro = await pedir('?q=bom&por=1&pagina=1');
    assert.equal(filtro.total, 1);
    assert.equal(filtro.itens.length, 1);
    assert.equal((await pedir('?de=2026-12-05&ate=2026-12-06')).total, 2);
    assert.doesNotMatch(JSON.stringify(j), /senha|token|cpf/i);
  } finally { p.fechar(); }
});

test('painel: /api/financeiro com o banco desconectado não inventa zero', async () => {
  const p = await painelDeTeste({ estado: {} });
  try {
    const { cookie } = await p.entrar();
    const j = await fetch(p.url + '/api/financeiro', { headers: { cookie } }).then((r) => r.json());
    assert.equal(j.fontes.extrato.conectado, false);
    assert.equal(j.fontes.extrato.estado, 'desconhecido');
    assert.equal(j.fontes.gastos.estado, 'desconhecido');
    assert.equal(j.total, 0);
    assert.equal(j.resumo.parcial, false);
    assert.equal(j.resumo.receitas.quantidade, 0);
  } finally { p.fechar(); }
});

// ---------- M02: matriz Fonte → Campo → Endpoint → Tela ----------
test('painel: matriz de dados cobre tudo o que /api/dados devolve e só cita endpoints e telas que existem', async () => {
  const { MATRIZ, markdown } = require('./painel-matriz');
  const { criarPainel } = require('./painel');
  const painel = criarPainel({ base: os.tmpdir(), estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 });
  const d = await painel.dados();
  const citados = new Set(MATRIZ.filter((m) => m.endpoint === '/api/dados' || m.endpoint.startsWith('/api/dados?')).map((m) => m.campo.split('.')[0].split(' ')[0]));
  const faltam = Object.keys(d).filter((k) => !citados.has(k));
  assert.deepEqual(faltam, [], 'campos de /api/dados sem linha na matriz: ' + faltam.join(', '));
  const fonte = fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8');
  for (const e of new Set(MATRIZ.map((m) => m.endpoint).filter(Boolean))) {
    const rota = e.split('?')[0];
    assert.ok(fonte.includes("'" + rota + "'") || fonte.includes('\\/api\\/' + rota.replace('/api/', '').replace(/\/$/, '')), 'endpoint inexistente em painel.js: ' + e);
  }
  const telas = new Set(require('./painel-web-destinos'));
  for (const m of MATRIZ.filter((x) => x.tela)) assert.ok(telas.has(m.tela), 'tela inexistente: ' + m.tela + ' (' + m.campo + ')');
  assert.ok(MATRIZ.filter((m) => m.exposicao === 'nenhuma').every((m) => m.nota), 'o que fica de fora diz o motivo');
  assert.equal(fs.readFileSync(path.join(__dirname, 'PAINEL-MATRIZ.md'), 'utf8'), markdown(), 'PAINEL-MATRIZ.md está desatualizado: rode node painel-matriz.js --md');
});

// ---------- M06: central de tarefas ----------
test('tarefas: cada origem recebe categoria, prioridade, prazo, responsável, próxima ação e as ações que existem de verdade', () => {
  const { enriquecer } = require('./tarefas-central');
  const trabalho = require('./painel-trabalho');
  const agora = Date.parse('2026-12-14T15:00:00Z');
  const estado = {
    pedidosDiretos: { itens: [
      { id: 'W1', tipo: 'consulta', canal: 'Meu', situacao: 'fila', criadoEm: agora - 1000, em: agora - 1000, cancelavel: true },
      { id: 'W2', tipo: 'consulta', canal: 'Meu', situacao: 'encerrado', criadoEm: agora - 90000, em: agora - 90000 },
    ] },
    historicoAutorizacoes: [{ situacao: 'pendente', ate: agora + 3 * 3600000, pedido: 'W1' }],
    pesquisas: { itens: { 1: { n: 1, tema: 'Cafeteira', situacao: 'rodando', origem: 'grupo', em: agora - 5000 } } },
    compromissos: { itens: [{ id: 7, tipo: 'lembrete', texto: 'Ligar para o dentista', quando: new Date(agora + 86400000).toISOString() }] },
  };
  const dia = { contas: { aPagar: [{ n: 3, nome: 'Internet', data: '2026-12-10' }, { n: 4, nome: 'Água', data: '2026-12-14' }] } };
  const bruto = trabalho.tarefasDoEstado(estado, [], { dia, agora });
  const lista = enriquecer([...bruto, bruto[0]], { agora });
  assert.equal(new Set(lista.map((t) => t.chave)).size, lista.length, 'sem repetição por origem+id');
  const por = (id) => lista.find((t) => t.id === id);
  const w1 = por('W1');
  assert.equal(w1.categoria, 'Pedidos do WhatsApp');
  assert.equal(w1.prioridade, 'alta', 'autorização que vence em menos de 24 h');
  assert.equal(w1.responsavel, 'dono');
  assert.equal(w1.prazo, agora + 3 * 3600000);
  assert.equal(w1.registro, 'hoje/tarefas/W1');
  assert.deepEqual(w1.acoes.cancelar, { onde: 'aqui', rota: '/api/tarefas/cancelar' });
  assert.equal(w1.acoes.concluir, null, 'não finge poder concluir um pedido do WhatsApp');
  assert.equal(por('W2').prioridade, 'baixa');
  assert.equal(por('W2').responsavel, 'ninguem');
  assert.equal(por('W2').acoes.cancelar, null);
  assert.equal(por('P1').categoria, 'Pesquisas');
  assert.equal(por('P1').responsavel, 'robo');
  const lembrete = por('A7');
  assert.equal(lembrete.categoria, 'Agenda');
  assert.deepEqual([lembrete.acoes.concluir.acao, lembrete.acoes.adiar.acao, lembrete.acoes.cancelar.acao], ['agendaFeito', 'agendaMudar', 'agendaCancelar']);
  assert.equal(por('C3').prioridade, 'alta', 'conta vencida');
  assert.ok(por('C3').prazo < agora);
  assert.equal(por('C4').prioridade, 'normal');
  assert.equal(por('C3').acoes.concluir.acao, 'pagar');
  assert.ok(lista.every((t) => t.proximaAcao && t.categoria && ['alta', 'normal', 'baixa'].includes(t.prioridade)));
  const ordem = lista.map((t) => t.prioridade);
  assert.deepEqual(ordem, [...ordem].sort((a, b) => ({ alta: 0, normal: 1, baixa: 2 }[a] - { alta: 0, normal: 1, baixa: 2 }[b])), 'prioridade alta primeiro');
  assert.deepEqual(enriquecer(null), []);
  assert.deepEqual(enriquecer([null, 5, undefined]), []);
});

// ---------- M24: biblioteca de documentos ----------
test('documentos: categoria por metadados, cópias repetidas viram um registro e o conteúdo nunca sai', () => {
  const { criarCatalogo, categorizarDocumento } = require('./painel-documentos');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-docs-'));
  try {
    const hash = 'a'.repeat(64), hash2 = 'b'.repeat(64);
    fs.writeFileSync(path.join(base, 'documentos.json'), JSON.stringify({
      a1: { arquivo: 'boleto-condominio.pdf', lidoEm: '2026-12-10T10:00:00Z', tipo: 'application/pdf', hash, resumo: 'SEGREDO-RESUMO', conteudo: 'CPF 123.456.789-00 SEGREDO' },
      a2: { arquivo: 'boleto-condominio (1).pdf', lidoEm: '2026-12-12T10:00:00Z', tipo: 'application/pdf', hash, resumo: 'SEGREDO-RESUMO' },
      a3: { arquivo: 'boleto-condominio (2).pdf', lidoEm: '2026-12-13T10:00:00Z', tipo: 'application/pdf', hash },
      b1: { arquivo: 'Fatura Cartão Caixa.pdf', lidoEm: '2026-12-11T10:00:00Z', tipo: 'application/pdf', hash: hash2 },
      c1: { arquivo: 'foto.jpg', lidoEm: '2026-12-09T10:00:00Z', tipo: 'image/jpeg' },
    }));
    const estado = {
      extras: { gastos: [{ id: 5, dia: '2026-12-08', valor: 10, cat: 'mercado', nota: true, documento: 'NF-1', loja: 'Mercado Bom' }] },
      pesquisas: { itens: { 3: { n: 3, tema: 'Relatório de cafeteiras', situacao: 'pronta', origem: 'privado', id: 'pesquisa-3-x' } } },
    };
    const { itens, cache } = criarCatalogo({ base, estado }).listar();
    assert.equal(cache, 'ok');
    const boleto = itens.find((i) => i.categoria === 'boleto');
    assert.equal(boleto.copias, 3, 'três vezes o mesmo arquivo');
    assert.equal(boleto.data, '2026-12-13T10:00:00Z', 'fica o registro mais recente');
    assert.equal(boleto.identificador, hash.slice(0, 12));
    assert.equal(boleto.origem, 'leitura-whatsapp');
    assert.equal(itens.filter((i) => i.categoria === 'boleto').length, 1, 'sem repetir na lista');
    assert.equal(itens.find((i) => i.titulo === 'Fatura Cartão Caixa.pdf').categoria, 'fatura');
    assert.equal(itens.find((i) => i.titulo === 'foto.jpg').categoria, 'outros');
    assert.equal(itens.find((i) => i.tipo === 'nota').categoria, 'nota-fiscal');
    const priv = itens.find((i) => i.tipo === 'relatorio');
    assert.equal(priv.titulo, 'Pesquisa privada 3', 'pesquisa privada não mostra o tema');
    assert.deepEqual(priv.arquivos, []);
    const bruto = JSON.stringify(itens);
    assert.doesNotMatch(bruto, /SEGREDO|123\.456|cafeteiras/, 'nenhum conteúdo, resumo ou CPF na biblioteca');
    assert.equal(categorizarDocumento('Comprovante Pix.png', '', 'leitura'), 'comprovante');
    assert.equal(categorizarDocumento('NF-e 123.pdf', '', 'leitura'), 'nota-fiscal');
    assert.equal(categorizarDocumento('x', '', 'relatorio'), 'relatorio');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// ---------- M15: central de notificações ----------
test('notificações: eventos repetidos agrupam por categoria, canal e situação; falha nunca vira entrega confirmada', () => {
  const { agruparEventos } = require('./notificacoes-agrupar');
  const h = 3600000, t0 = Date.parse('2026-12-14T12:00:00Z');
  const ev = (id, horas, o = {}) => ({ id, em: t0 - horas * h, tipos: ['contas'], privado: false, situacao: 'avisos', caixa: 'nova', quantidade: 1, entregueEm: t0 - horas * h + 1000, ...o });
  const historico = [
    ev('a', 0), ev('b', 1), ev('c', 2), // mesmo grupo
    ev('f', 1.5, { situacao: 'falhas', entregueEm: null }), // outra situação: grupo próprio
    ev('d', 10), // longe demais do grupo anterior (mais de 6 h do mais antigo)
    ev('e', 3, { tipos: ['estoque'] }),
    ev('g', 3.5, { privado: true }),
    ev('p', 4, { situacao: 'espera', entregueEm: null, caixa: 'lida' }),
  ];
  const g = agruparEventos(historico);
  const por = (id) => g.find((x) => x.ids.includes(id));
  assert.deepEqual(por('a').ids, ['a', 'b', 'c']);
  assert.equal(por('a').repeticoes, 3);
  assert.equal(por('a').confirmadas, 3);
  assert.equal(por('a').naoConfirmadas, 0);
  assert.equal(por('a').ultimaEm, t0);
  assert.equal(por('a').primeiraEm, t0 - 2 * h);
  assert.equal(por('f').repeticoes, 1);
  assert.equal(por('f').confirmadas, 0, 'falha de transporte não é entrega');
  assert.equal(por('f').naoConfirmadas, 1);
  assert.notEqual(por('d'), por('a'), 'fora da janela de 6 h');
  assert.notEqual(por('e'), por('a'), 'outra categoria');
  assert.notEqual(por('g'), por('a'), 'canal privado separado do comum');
  assert.equal(por('p').caixa, 'lida');
  assert.equal(g.reduce((n, x) => n + x.ids.length, 0), historico.length, 'nenhum evento se perde nem se repete');
  assert.deepEqual(agruparEventos(null), []);
  assert.deepEqual(agruparEventos([null, 3]), []);
  const misto = agruparEventos([ev('m1', 0), ev('m2', 1, { entregueEm: null, situacao: 'avisos' })]);
  assert.equal(misto[0].confirmadas, 1);
  assert.equal(misto[0].naoConfirmadas, 1, 'um confirmado e um sem confirmação ficam contados separados');
});

test('notificações: o painel age em grupo pela mesma caixa e informa quando só parte foi aplicada', async () => {
  const movidos = [];
  const historico = [{ id: 'n1', em: Date.now(), tipos: ['contas'], situacao: 'avisos', caixa: 'nova', entregueEm: Date.now() }, { id: 'n2', em: Date.now() - 1000, tipos: ['contas'], situacao: 'avisos', caixa: 'nova', entregueEm: null }];
  const p = await painelDeTeste({ entregaAvisos: () => ({ historico }), moverNotificacao: (id, acao) => { if (id === 'ruim') return false; movidos.push([id, acao]); return true; } });
  try {
    const { cookie, csrf } = await p.entrar();
    const post = (corpo, comCsrf = true) => fetch(p.url + '/api/notificacoes', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...(comCsrf ? { 'x-csrf': csrf } : {}) }, body: JSON.stringify(corpo) });
    assert.equal((await post({ ids: ['n1'], acao: 'lida' }, false)).status, 403, 'sem csrf não muda a caixa');
    const dados = await fetch(p.url + '/api/dados?area=notificacoes', { headers: { cookie } }).then((r) => r.json());
    assert.equal(dados.entregaAvisos.grupos.length, 1);
    assert.deepEqual(dados.entregaAvisos.grupos[0].ids, ['n1', 'n2']);
    assert.equal(dados.entregaAvisos.grupos[0].confirmadas, 1);
    assert.equal(dados.entregaAvisos.historico.length, 2, 'o histórico original continua inteiro');
    const ok = await post({ ids: ['n1', 'n2'], acao: 'resolvida' });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).aplicadas, 2);
    assert.deepEqual(movidos, [['n1', 'resolvida'], ['n2', 'resolvida']]);
    const parcial = await post({ ids: ['n1', 'ruim', 'n2'], acao: 'arquivada' });
    assert.equal(parcial.status, 400);
    const j = await parcial.json();
    assert.equal(j.aplicadas, 1);
    assert.match(j.erro, /Só 1 de 3/);
    assert.equal((await post({ ids: [], acao: 'lida' })).status, 400);
    assert.equal((await post({ ids: Array.from({ length: 101 }, (_, i) => 'x' + i), acao: 'lida' })).status, 400, 'limite de 100 por pedido');
    assert.equal((await post({ ids: ['n1', 5], acao: 'lida' })).status, 400, 'id que não é texto é recusado');
    assert.equal((await post({ id: 'n1', acao: 'lida' })).status, 200, 'o formato antigo (um id) continua valendo');
  } finally { p.fechar(); }
});

// ---------- M17: busca global ----------
test('busca: exige sessão, acha lançamentos do banco e do cartão, leva ao Extrato e não devolve segredo nem conteúdo de documento', async () => {
  const trs = [
    tx({ id: 'b1', amount: -77.7, description: 'Pet Shop Gatinho Feliz', date: '2026-12-02T12:00:00.000Z' }),
    tx({ id: 'b2', contaTipo: 'CREDIT', conta: 'Cartão', amount: 33.3, description: 'Gatinho Ração', date: '2026-12-03T12:00:00.000Z' }),
    tx({ id: 'b3', amount: null, description: 'Gatinho sem valor', date: '2026-12-04T12:00:00.000Z' }),
  ];
  const base0 = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-busca-'));
  fs.writeFileSync(path.join(base0, 'documentos.json'), JSON.stringify({ d1: { arquivo: 'Contrato gatinho.pdf', lidoEm: '2026-12-01T10:00:00Z', tipo: 'application/pdf', hash: 'c'.repeat(64), resumo: 'TOKEN-SECRETO-XYZ', conteudo: 'CPF 111.222.333-44' } }));
  const estado = { extras: { gastos: [{ id: 1, dia: '2026-12-05', valor: 10, desc: 'Gatinho brinquedo', cat: 'pet' }] } };
  const p = await painelDeTeste({ base: base0, estado, intervaloBanco: 5, financas: { pluggyOk: () => true, transacoes: async () => trs, saldos: async () => null, nomes: () => ({}) } });
  try {
    assert.equal((await fetch(p.url + '/api/busca?q=gatinho')).status, 401, 'sem sessão não busca');
    const { cookie } = await p.entrar();
    for (let i = 0; i < 40; i++) { const f = await fetch(p.url + '/api/financeiro', { headers: { cookie } }).then((r) => r.json()); if (f.fontes.extrato.lancamentos) break; await new Promise((r) => setTimeout(r, 25)); }
    const j = await fetch(p.url + '/api/busca?q=gatinho', { headers: { cookie } }).then((r) => r.json());
    const tipos = j.resultados.map((r) => r.tipo).sort();
    assert.deepEqual(tipos, ['Compra no cartão', 'Documento', 'Gasto', 'Lançamento do banco', 'Lançamento do banco'].sort());
    const banco = j.resultados.find((r) => r.tipo === 'Lançamento do banco' && /Pet Shop/.test(r.titulo));
    assert.equal(banco.destino, 'dinheiro/extrato/b:b1', 'abre o lançamento, não o extrato geral');
    assert.match(banco.detalhe, /77,70/);
    assert.match(j.resultados.find((r) => /sem valor/.test(r.titulo)).detalhe, /Valor indisponível/, 'sem valor não vira zero');
    assert.equal(j.grupos.find((g) => g.chave === 'dinheiro').total, 4);
    assert.doesNotMatch(JSON.stringify(j), /TOKEN-SECRETO|111\.222|senha|csrf/i, 'a busca não devolve conteúdo de documento nem segredo');
    const so = await fetch(p.url + '/api/busca?q=gatinho&dominio=documentos', { headers: { cookie } }).then((r) => r.json());
    assert.equal(so.total, 1);
    assert.equal((await fetch(p.url + '/api/busca?q=g', { headers: { cookie } }).then((r) => r.json())).total, 0, 'termo curto não busca');
  } finally { p.fechar(); fs.rmSync(base0, { recursive: true, force: true }); }
});

// ---------- M20: interação num navegador de verdade (pula se não houver Chromium) ----------
function acharChromium() {
  const candidatos = [process.env.PONTE_CHROMIUM, '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].filter(Boolean);
  return candidatos.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
}
const CHROMIUM = acharChromium();

test('painel no navegador: duplo clique não repete, rolagem e texto digitado sobrevivem à atualização, teclado alcança os controles', { skip: CHROMIUM ? false : 'sem Chromium neste ambiente', timeout: 120000 }, async () => {
  const puppeteer = require('puppeteer-core');
  const agora = Date.now();
  const historico = Array.from({ length: 40 }, (_, i) => ({ id: 'n' + i, em: agora - i * 7 * 3600000, tipos: ['cat' + i], situacao: 'avisos', caixa: 'nova', quantidade: 1, entregueEm: agora - i * 7 * 3600000 + 500 }));
  let chamadas = 0;
  const p = await painelDeTeste({
    entregaAvisos: () => ({ historico, grupos: undefined, pendentes: 0, adiadosSilencio: 0, falhas: 0 }),
    moverNotificacao: (id, acao) => { chamadas++; const i = historico.find((x) => x.id === id); if (i) i.caixa = acao; return !!i; },
    tiposAvisos: Object.fromEntries(historico.map((_, i) => ['cat' + i, 'Categoria ' + i])),
  });
  const navegador = await puppeteer.launch({ executablePath: CHROMIUM, args: ['--no-sandbox', '--disable-gpu'], headless: true });
  try {
    const { cookie } = await p.entrar();
    const corte = cookie.indexOf('='), nome = cookie.slice(0, corte), valor = cookie.slice(corte + 1);
    const pagina = await navegador.newPage();
    const errosDaPagina = [];
    pagina.on('pageerror', (e) => errosDaPagina.push(String(e.message).slice(0, 200)));
    await pagina.setViewport({ width: 390, height: 800 });
    await pagina.setCookie({ name: nome, value: valor, url: p.url });
    await pagina.goto(p.url + '/#robo/notificacoes', { waitUntil: 'load' });
    await pagina.waitForSelector('#notificacoes article', { timeout: 10000 });
    const textoDaTela = await pagina.evaluate(() => document.getElementById('conteudo').innerText);
    assert.doesNotMatch(textoDaTela, /\[object |\bnull\b|\bundefined\b|\bNaN\b/, 'a tela não escreve valores internos');

    // 1) texto digitado no filtro e rolagem sobrevivem a uma atualização que muda os dados
    await pagina.type('input[data-foco="historico-avisos-busca"]', 'categoria 1');
    await pagina.evaluate(() => window.scrollTo(0, 400));
    const antes = await pagina.evaluate(() => ({ y: scrollY, texto: document.querySelector('input[data-foco="historico-avisos-busca"]').value }));
    assert.ok(antes.y > 100, 'a página rolou (' + antes.y + ')');
    historico.push({ id: 'novo', em: Date.now(), tipos: ['cat1'], situacao: 'avisos', caixa: 'nova', quantidade: 1, entregueEm: Date.now() });
    await pagina.evaluate(() => carregar({ emFundo: true }));
    await pagina.waitForFunction(() => !!document.querySelector('#notificacoes article'));
    await new Promise((r) => setTimeout(r, 400));
    const depois = await pagina.evaluate(() => ({ y: scrollY, texto: document.querySelector('input[data-foco="historico-avisos-busca"]').value }));
    assert.equal(depois.texto, 'categoria 1', 'o que o dono digitou não se perde');
    // um evento novo entra na lista filtrada acima do que está na tela: o navegador pode ajustar a rolagem pela altura dele, mas nunca volta ao topo
    assert.ok(depois.y > 100 && Math.abs(depois.y - antes.y) <= 80, 'rolagem preservada: ' + antes.y + ' → ' + depois.y);

    // 2) duplo clique: a operação roda uma vez só
    const botaoLer = await pagina.$('#notificacoes article:not([hidden]) button[data-acao]');
    assert.ok(botaoLer, 'há um botão de ação visível');
    let pedidosPost = 0;
    pagina.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/notificacoes')) pedidosPost++; });
    await pagina.evaluate((b) => { b.click(); b.click(); b.click(); }, botaoLer);
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(pedidosPost, 1, 'três cliques seguidos viram um pedido ao servidor');
    assert.ok(chamadas >= 1, 'e o pedido foi aplicado na caixa');
    assert.deepEqual(errosDaPagina, [], 'nenhum erro de script na página');

    // 3) teclado: Tab sai da página, passa pela navegação e chega a um botão com foco visível
    await pagina.evaluate(() => { window.scrollTo(0, 0); document.activeElement.blur(); });
    const visitados = [];
    for (let i = 0; i < 12; i++) {
      await pagina.keyboard.press('Tab');
      visitados.push(await pagina.evaluate(() => { const e = document.activeElement, c = getComputedStyle(e); return { tag: e.tagName, nome: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 20), contorno: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 || c.boxShadow !== 'none' }; }));
    }
    assert.ok(visitados.every((v) => ['A', 'BUTTON', 'INPUT', 'SELECT', 'SUMMARY'].includes(v.tag)), 'o foco só para em controles: ' + JSON.stringify(visitados.map((v) => v.tag)));
    assert.ok(visitados.filter((v) => v.contorno).length >= visitados.length - 1, 'o foco é visível em quase todos os controles');
    assert.equal(new Set(visitados.map((v) => v.nome + v.tag)).size >= 8, true, 'o foco anda de verdade, sem ficar preso');
  } finally { await navegador.close(); p.fechar(); }
});

test('painel: com usuário definido, só entra com usuário e senha certos', async () => {
  const antes = process.env.PONTE_PAINEL_USUARIO;
  process.env.PONTE_PAINEL_USUARIO = 'carlos';
  const p = await painelDeTeste();
  const tentar = (corpo) => fetch(p.url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }).then((r) => r.status);
  try {
    assert.equal((await fetch(p.url + '/api/sessao').then((r) => r.json())).pedeUsuario, true);
    assert.equal(await tentar({ senha: 'senha-de-teste-123' }), 401, 'sem usuário');
    assert.equal(await tentar({ usuario: 'outro', senha: 'senha-de-teste-123' }), 401, 'usuário errado');
    assert.equal(await tentar({ usuario: ' Carlos ', senha: 'senha-de-teste-123' }), 200);
  } finally {
    p.fechar();
    if (antes === undefined) delete process.env.PONTE_PAINEL_USUARIO; else process.env.PONTE_PAINEL_USUARIO = antes;
  }
});

test('homologação: acertar a senha zera a contagem do bloqueio', async () => {
  const { criarLogin } = require('./painel-login'), { hashSenha } = require('./painel');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-login-'));
  try {
    const login = criarLogin({ base }), reg = hashSenha('senha-de-teste-123');
    const tentar = async (s, ip) => { const v = login.iniciar(ip); if (v.espera) return 'espera'; try { return await login.validar(ip, s, reg); } finally { v.terminar(); } };
    for (const ip of ['1', '2', '3', '4']) assert.equal(await tentar('errada', ip), false);
    assert.equal(await tentar('senha-de-teste-123', '5'), true);
    assert.equal(await tentar('errada', '6'), false);
    assert.equal(await tentar('senha-de-teste-123', '7'), true, 'um erro depois do acerto não bloqueia');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('extrato: pagamento da fatura do cartão fica fora; estorno continua', () => {
  const fc = require('./financeiro-consolidado');
  const linha = (description, amount) => fc.doBanco([{ id: description, date: '2026-12-10T12:00:00Z', description, amount, type: amount < 0 ? 'CREDIT' : 'DEBIT', contaTipo: 'CREDIT', conta: 'Cartão' }])[0];
  for (const [d, v] of [['PGTO.BOLETO REGISTRADO', -500], ['PAGTO.BOLETO', -50], ['Pagamento recebido via Saldo', -80], ['TOTAL DA FATURA ANTERIOR', 900]]) assert.equal(linha(d, v).fora, 'fatura', d);
  for (const d of ['Pagamento recebido via Estorno', 'Loja X']) assert.equal(linha(d, -30).fora, null, d);
});

test('painel Dinheiro > Visão geral: duas colunas sem buraco, sem número repetido e sem bloco órfão', () => {
  const vm = require('node:vm');
  const fonte = require('./painel-web-fonte').lerAppWeb();
  const css = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');
  const trecho = (de, ate) => { const a = fonte.indexOf(de), b = fonte.indexOf(ate, a); assert.ok(a >= 0 && b > a, de); return fonte.slice(a, b); };
  // DOM mínimo: classes, filhos e seletores de classe (".a.b, .c")
  const casa = (no, sel) => sel.split(',').some((s) => s.trim().split('.').filter(Boolean).every((c) => no.cls.has(c)));
  const busca = (no, sel) => { for (const f of no.kids) { if (f.cls && (casa(f, sel) || busca(f, sel))) return f.cls && casa(f, sel) ? f : busca(f, sel); } return null; };
  const el = (tag, attrs = {}, ...filhos) => {
    const no = { tag, cls: new Set(String(attrs.class || '').split(/\s+/).filter(Boolean)), kids: filhos.flat(3).filter((f) => f != null && f !== false) };
    no.matches = (s) => casa(no, s); no.querySelector = (s) => busca(no, s); no.prepend = (f) => no.kids.unshift(f);
    no.classList = { add: (...c) => c.forEach((x) => no.cls.add(x)) };
    return no;
  };
  const ctx = { el, numeroDisponivel: (v) => typeof v === 'number' && Number.isFinite(v),
    totalConhecido: (i) => Array.isArray(i) ? i.reduce((s, x) => s + x.valor, 0) : null, reais: (v) => 'R$ ' + v.toFixed(2),
    quantidade: (n, a, b) => n + ' ' + (n === 1 ? a : b), icone: (t) => el('span', {}, t),
    atalho: (destino, texto, classe) => el('a', { class: classe }, texto),
    resumoArea: (destino, titulo, valor) => el('a', { class: 'resumo-area', titulo }, titulo, valor),
    fontesFinanceiras: () => el('details', { class: 'cartao fontes-financeiras' }) };
  vm.runInNewContext(trecho('function indicadoresFinanceiros(', 'function telaFinanciamentos(') + trecho('function visaoDinheiro(', 'function dinheiroComAtalhos(') + '; this.visao = visaoDinheiro;', ctx);
  const titulos = (no) => no ? no.kids.filter((k) => k.cls?.has('resumo-area')).map((k) => k.kids[0]) : [];
  const montar = (contas) => {
    const agora = el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'Quanto posso gastar agora'), el('div', { class: 'cartao dinheiro-agora' }));
    const falta = el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'O que falta pagar'), el('div', { class: 'cartao' }));
    const mes = el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'Como o mês fecha'), el('div', { class: 'cartao resumo-mes' }));
    const d = { dia: { livre: { conta: 3100, guardado: 2000, abertas: 1100, cartoes: 862.29 }, contas, aExplicar: [{}] } };
    return { agora, falta, mes, r: ctx.visao(d, [agora, falta, mes]) };
  };
  const contas = { aPagar: [{ valor: 90 }], aReceber: [{ valor: 350 }], saldo: 5930, cartoes: { casa: { saldoDevedor: 150000 } } };
  const { agora, falta, mes, r } = montar(contas);
  const [visao, fontes] = r;
  assert.ok(visao.cls.has('dinheiro-visao') && visao.cls.has('duas-colunas'));
  assert.ok(fontes.cls.has('fontes-financeiras'));
  const [esq, dir] = visao.kids;
  assert.equal(visao.kids.length, 2);
  assert.ok(esq.cls.has('dinheiro-coluna') && dir.cls.has('dinheiro-coluna'));
  // esquerda: saldo, o que resolver e os números que só aparecem aqui; direita: falta pagar e como o mês fecha
  assert.equal(esq.kids[0], agora); assert.ok(esq.kids[1].cls.has('dinheiro-pendencias'));
  const extras = esq.kids[2]; assert.ok(extras.cls.has('financeiro-indicadores'));
  assert.deepEqual(dir.kids, [falta, mes]);
  // cada coluna tem um cartão que estica até o fim: as duas terminam na mesma altura
  assert.ok(agora.cls.has('dinheiro-cresce') && mes.cls.has('dinheiro-cresce'));
  // no celular a ordem de importância vem das classes
  assert.deepEqual([agora, esq.kids[1], falta, mes, extras].map((n) => [...n.cls].find((c) => /^ordem-/.test(c))), ['ordem-1', 'ordem-2', 'ordem-3', 'ordem-3', 'ordem-4']);
  // sem repetir o que os cartões de cima já mostram
  assert.deepEqual(titulos(extras), ['A receber', 'Saldo devedor da casa']);
  const repetidos = ['Saldo em conta', 'Reservas guardadas', 'Contas em aberto do mês', 'Faturas e parcelas a pagar', 'Resultado previsto do mês'];
  assert.equal(titulos(extras).some((t) => repetidos.includes(t)), false);
  assert.equal(new Set(titulos(extras)).size, titulos(extras).length);
  // sem a casa sobra 1 bloco: o CSS faz o último ímpar ocupar a linha inteira
  assert.deepEqual(titulos(montar({ ...contas, cartoes: null }).r[0].kids[0].kids[2]), ['A receber']);
  assert.match(css, /\.resumo-areas\.financeiro-indicadores \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.match(css, /\.resumo-areas\.financeiro-indicadores > :last-child:nth-child\(odd\) \{ grid-column: 1 \/ -1; \}/);
  // mês ainda sem contas: "Como o mês fecha" não mostra a sobra, então o resultado previsto fica nos blocos
  assert.ok(titulos(montar({ ...contas, podeCopiar: 3 }).r[0].kids[0].kids[2]).includes('Resultado previsto do mês'));
  // estrutura do CSS: colunas viram uma só no celular; no computador, altura independente
  assert.match(css, /\.dinheiro-visao > \.dinheiro-coluna \{ display: contents; \}/);
  assert.match(css, /@media \(min-width: 1020px\) \{\s*\.dinheiro-visao\.duas-colunas \{ grid-template-columns: [^}]+\}\s*\.dinheiro-visao\.duas-colunas > \.dinheiro-coluna \{ display: flex; flex-direction: column;/);
  assert.ok(css.includes('.dinheiro-visao.duas-colunas { grid-template-columns: minmax(0, .84fr) minmax(0, 1.16fr); align-items: start; }'));
  assert.doesNotMatch(css, /dinheiro-cresce[^{]*\{[^}]*flex: 1/);
  // a fileira antiga de 7 blocos repetidos não volta
  assert.doesNotMatch(fonte, /O mesmo de "O que falta pagar"/);
});

test('painel: serve os arquivos do app dividido (200, text/javascript) e só os da lista fixa; o resto dá 404', async () => {
  const http = require('node:http');
  const { arquivosAppWeb } = require('./painel-web-fonte');
  const nomes = arquivosAppWeb();
  assert.equal(nomes.length, 13);
  assert.equal(nomes[nomes.length - 1], 'app.js', 'o app.js (listeners e iniciar) é o último');
  const html = fs.readFileSync(path.join(__dirname, 'painel-web', 'index.html'), 'utf8');
  for (const n of nomes) assert.match(html, new RegExp('<script src="/' + n.replace('.', '\\.') + '" defer></script>'), n + ' com defer');
  const p = await painelDeTeste();
  // caminho cru, sem o navegador/fetch normalizar "..": o servidor é quem recusa
  const cru = (caminho) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: p.srv.address().port, path: caminho, method: 'GET' }, (res) => { res.resume(); res.on('end', () => resolve(res)); });
    r.on('error', reject); r.end();
  });
  try {
    for (const n of nomes) {
      const r = await fetch(p.url + '/' + n);
      assert.equal(r.status, 200, n);
      assert.match(r.headers.get('content-type'), /^text\/javascript/, n);
      assert.equal(await r.text(), fs.readFileSync(path.join(__dirname, 'painel-web', n), 'utf8'), n + ' sai igual ao do disco');
    }
    for (const ruim of ['/../painel.js', '/app-x/../a.js', '/app-inexistente.js', '/app-NUCLEO.js', '/app-nucleo.js/x', '/app-.js', '/%2e%2e/painel.js', '/app-nucleo.JS']) {
      assert.equal((await cru(ruim)).statusCode, 404, ruim);
    }
    // arquivo da lista que sumiu do disco: 404, sem derrubar o painel
    fs.rmSync(path.join(p.base, 'painel-web', 'app-aspirador.js'));
    assert.equal((await cru('/app-aspirador.js')).statusCode, 404);
    assert.equal((await cru('/app-casa.js')).statusCode, 200);
  } finally { p.fechar(); }
});

test('painel: estáticos com gzip quando pedido, ETag com 304 no JS/CSS, index.html sempre no-store e nada fora da lista', async () => {
  const http = require('node:http');
  const zlib = require('node:zlib');
  const p = await painelDeTeste();
  const pega = (caminho, headers = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: p.srv.address().port, path: caminho, method: 'GET', headers }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes) }));
    });
    r.on('error', reject); r.end();
  });
  try {
    const disco = fs.readFileSync(path.join(__dirname, 'painel-web', 'app-nucleo.js'));
    const gz = await pega('/app-nucleo.js', { 'accept-encoding': 'gzip' });
    assert.equal(gz.status, 200);
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.match(gz.headers['vary'], /Accept-Encoding/i);
    assert.match(gz.headers['content-type'], /^text\/javascript/);
    assert.equal(gz.headers['cache-control'], 'no-cache');
    assert.equal(gz.headers['x-content-type-options'], 'nosniff', 'cabeçalhos de segurança mantidos');
    assert.ok(gz.headers['content-security-policy']);
    assert.ok(gz.corpo.length < disco.length);
    assert.ok(zlib.gunzipSync(gz.corpo).equals(disco), 'descomprimido é igual ao do disco');
    const cruo = await pega('/app-nucleo.js');
    assert.equal(cruo.status, 200);
    assert.equal(cruo.headers['content-encoding'], undefined);
    assert.ok(cruo.corpo.equals(disco), 'sem Accept-Encoding vem cru');
    const etag = gz.headers['etag'];
    assert.match(etag, /^"[A-Za-z0-9_-]+"$/);
    assert.equal(cruo.headers['etag'], etag, 'o ETag é do conteúdo cru, igual com e sem gzip');
    const r304 = await pega('/app-nucleo.js', { 'if-none-match': etag, 'accept-encoding': 'gzip' });
    assert.equal(r304.status, 304);
    assert.equal(r304.corpo.length, 0);
    assert.equal((await pega('/app-nucleo.js', { 'if-none-match': '"outro"' })).status, 200);
    // o CSS também revalida
    const css = await pega('/app.css');
    assert.equal(css.headers['cache-control'], 'no-cache');
    assert.equal((await pega('/app.css', { 'if-none-match': css.headers['etag'] })).status, 304);
    // arquivo mudou (na pasta temporária do teste): ETag novo e 200
    const alvo = path.join(p.base, 'painel-web', 'app-nucleo.js');
    const novo = Buffer.concat([disco, Buffer.from('\n// mudou\n')]);
    fs.writeFileSync(alvo, novo);
    const futuro = new Date(Date.now() + 5000); fs.utimesSync(alvo, futuro, futuro);
    const depois = await pega('/app-nucleo.js', { 'if-none-match': etag, 'accept-encoding': 'gzip' });
    assert.equal(depois.status, 200);
    assert.notEqual(depois.headers['etag'], etag);
    assert.ok(zlib.gunzipSync(depois.corpo).equals(novo));
    // index.html: no-store, nunca 304
    const idx = await pega('/', { 'accept-encoding': 'gzip' });
    assert.equal(idx.status, 200);
    assert.equal(idx.headers['cache-control'], 'no-store');
    const idxCru = await pega('/index.html');
    assert.equal(idxCru.status, 200);
    for (const inm of [idx.headers['etag'], idxCru.headers['etag'], '*', '"x"']) {
      if (!inm) continue;
      const r = await pega('/index.html', { 'if-none-match': inm });
      assert.equal(r.status, 200);
      assert.equal(r.headers['cache-control'], 'no-store');
    }
    // ícone: sem compressão
    const png = await pega('/icone-192.png', { 'accept-encoding': 'gzip' });
    assert.equal(png.status, 200);
    assert.equal(png.headers['content-encoding'], undefined);
    // fora da lista: 404 também com gzip
    for (const ruim of ['/../painel.js', '/app-chat.js', '/%2e%2e/painel.js']) {
      const r = await pega(ruim, { 'accept-encoding': 'gzip' });
      assert.equal(r.status, 404, ruim);
      assert.equal(r.headers['content-encoding'], undefined, ruim);
    }
  } finally { p.fechar(); }
});
