'use strict';
// A Ponte com o leitor separado: reiniciar a Ponte não para a leitura, e cada resultado é aplicado uma vez só.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { comLeitor, longe, dormir, ate } = require('./apoio-leitor');
const { criarLeitorCliente } = require('./leitor-cliente');
const { criarAppsCasa } = require('./apps-casa');

/** O lado da Ponte como processo de verdade. */
async function comPonte(fn) {
  await comLeitor((x) => fn(x, async (leitor) => {
    const p = spawn(process.execPath, [path.join(__dirname, 'apoio-ponte-falsa.js'), x.base], { env: { ...process.env, LEITOR_URL: leitor.url, NODE_TEST_CONTEXT: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
    x.filhos.push(p); // encerrado junto com o leitor
    const fim = new Promise((ok) => p.once('exit', (c, s) => ok(c ?? s)));
    await new Promise((ok) => p.stdout.once('data', ok));
    return { pid: p.pid, matar: () => { p.kill('SIGKILL'); return fim; }, morreu: () => fim };
  }, () => { try { return JSON.parse(fs.readFileSync(x.em('estado.json'), 'utf8')); } catch { return {}; } }));
}
const ofertas = (e) => (e.ofertasMercado?.hist || []).map((o) => o.produto).sort();
const CASA = { nome: 'Leite', estado: 'tem' };

test('PROVA: a Ponte reinicia no meio da leitura; o leitor é o mesmo processo, termina sem repetir página e ela recebe tudo uma vez', () => comPonte(async (x, ligarPonte, estado) => {
  fs.writeFileSync(x.em('segura-pagina-1-1'), '');
  fs.writeFileSync(x.em('pedir'), 'fort');
  const leitor = await x.ligar();
  const p1 = await ligarPonte(leitor);
  await x.viu('parado pagina-1-1');
  assert.deepEqual(ofertas(estado()), [], 'a leitura ainda está no meio');
  await p1.matar();
  fs.rmSync(x.em('segura-pagina-1-1'));
  await leitor.resultados((r) => r.some((e) => e.tipo === 'lote')); // terminou com a Ponte fora
  assert.deepEqual(ofertas(estado()), [], 'ninguém aplicou ainda');
  assert.equal((await leitor.pedir('/saude')).pid, leitor.pid);
  assert.equal(leitor.vivo(), true);

  const p2 = await ligarPonte(leitor);
  await ate(() => estado().appsLojas?.leitor?.n === 2, 'a Ponte aplicar os resultados');
  await dormir(300);
  const e = estado();
  assert.notEqual(p2.pid, p1.pid);
  assert.equal(ofertas(e).length, 12, 'promoções, Clube e as 9 páginas');
  assert.equal(new Set(ofertas(e)).size, 12);
  assert.match(e.appsLojas.ultima.texto, /^Ciclo concluído às \d\d:\d\d: 12 ofertas lidas\.$/);
  assert.equal(e.appsLojas.leituras.fort.ultima.situacao, 'completa');
  const log = x.celular();
  assert.equal(log.filter((l) => l === 'abriu fort').length, 1, 'o app foi aberto uma vez');
  assert.deepEqual(log.filter((l) => l.startsWith('encarte ')), ['encarte 0', 'encarte 1', 'encarte 2']);
  const ia = log.filter((l) => l.startsWith('ia '));
  assert.deepEqual([ia.length, new Set(ia).size], [9, 9], 'nenhuma página foi lida duas vezes');
  assert.equal((await leitor.pedir('/saude')).pid, leitor.pid);
  // e reiniciar a Ponte de novo não aplica nada outra vez
  await p2.matar();
  await ligarPonte(leitor);
  await dormir(500);
  assert.deepEqual([ofertas(estado()).length, estado().appsLojas.leitor.n], [12, 2]);
}));

test('Ponte cai entre aplicar e gravar: ao voltar aplica o mesmo resultado, e o estado fica como se fosse a primeira vez', () => comPonte(async (x, ligarPonte, estado) => {
  const leitor = await x.ligar();
  fs.writeFileSync(x.em('mudo'), '');
  fs.writeFileSync(x.em('morre-ponte-1'), '');
  fs.writeFileSync(x.em('pedir'), 'lojas');
  assert.equal(await (await ligarPonte(leitor)).morreu(), 'SIGKILL');
  assert.equal(estado().registrados, undefined, 'nada do resultado 1 foi para o disco');
  await leitor.resultados((r) => r.some((e) => e.tipo === 'lote'));
  await ligarPonte(leitor);
  await ate(() => estado().appsLojas?.leitor?.n === 6, 'a Ponte aplicar os 6 resultados');
  const e = estado();
  assert.deepEqual(e.registrados.map(([nome, preco]) => [nome, preco]), [['Leite', 5], ['Sabonete', 5]]);
  assert.deepEqual([e.appsLojas.ultima.procurados, e.appsLojas.ultima.comPreco], [2, 2]);
  assert.match(e.appsLojas.ultima.texto, /2 de 2 produtos com preço/);
  // preço bom achado com o WhatsApp ainda desligado: o aviso sai quando ele liga, uma vez
  await dormir(200);
  assert.equal(fs.existsSync(x.em('mensagens.log')), false);
  fs.rmSync(x.em('mudo'));
  await ate(() => fs.existsSync(x.em('mensagens.log')), 'o aviso de preço bom');
  await dormir(300);
  const avisos = fs.readFileSync(x.em('mensagens.log'), 'utf8').trim().split('\n');
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /Leite 1L Integral por R\$ 5,00/);
}));

/** O lado da Ponte neste processo, para conferir o que o painel e as compras recebem. */
function ponte(x, url, estado = {}, extra = {}) {
  const logs = [], cliente = criarLeitorCliente({ base: x.base, url, log: (t) => logs.push(t), limites: { tentar: 30, fora: 60, espera: 300, desistir: 200, resposta: 15000 } });
  const casa = criarAppsCasa({ estado, motorDe: cliente.motorDe, log: (t) => logs.push(t), listar: () => [CASA], ofertas: { registrarDoApp() {} }, ...extra });
  return { cliente, casa, estado, logs };
}
test('leitor fora: o painel mostra o último dado e "leitor fora desde", sem zerar nem marcar erro nos apps; pedido é recusado na hora', () => comLeitor(async (x) => {
  const leitor = await x.ligar();
  const { cliente, casa, estado } = ponte(x, leitor.url);
  cliente.iniciar();
  try {
    await ate(() => estado.appsLojas.leitor.visto, 'contato');
    assert.match(casa.atualizar('fort').mensagem, /Começando/);
    await ate(() => casa.painel().apps.find((a) => a.id === 'fort').status === 'atualizado', 'leitura do Fort');
    const antes = casa.painel();
    assert.equal(antes.leitor.texto, null);
    assert.equal(antes.apps.find((a) => a.id === 'fort').produtos, 12);
    assert.equal(Number.isFinite(antes.apps.find((a) => a.id === 'fort').compat), true);
    assert.equal(casa.conexoes()[0].estado, 'No ar');
    await leitor.matar();
    await ate(() => casa.painel().leitor.fora, 'perceber que o leitor saiu');
    const depois = casa.painel();
    assert.match(depois.leitor.texto, /^Leitor fora desde \d\d:\d\d\. Estes são os últimos dados/);
    assert.deepEqual(depois.apps.map((a) => [a.id, a.status, a.produtos, a.ultimoSucesso]), antes.apps.map((a) => [a.id, a.status, a.produtos, a.ultimoSucesso]));
    assert.deepEqual(casa.problemas(), []);
    assert.deepEqual(casa.conexoes().filter((c) => c.falhou).map((c) => c.nome), ['Leitor dos apps']);
    const r = casa.atualizar('mercados');
    assert.equal(r.ok, false);
    assert.match(r.mensagem, /leitor fora desde \d\d:\d\d/);
    assert.equal(await casa.buscarItem({ nome: 'Leite' }), null);
    await assert.rejects(cliente.apps.pedidos('shopee'), /não respondeu/);
    assert.match(casa.configurar('mercados', '6, 13').mensagem, /06:00, 13:00/);
    const de = await x.ligar({ porta: leitor.porta });
    await ate(() => !casa.painel().leitor.fora, 'a volta do leitor');
    await ate(async () => (await de.pedir('/horarios')).mercados.join() === '06:00,13:00', 'o horário escolhido com ele fora');
    assert.deepEqual(casa.horarios().mercados, ['06:00', '13:00']);
  } finally { await cliente.parar(); }
}));

test('procurar, consultas das compras e pedido repetido passam pelo leitor; a Ponte não toca no celular', () => comLeitor(async (x) => {
  const leitor = await x.ligar();
  const { cliente, casa, estado } = ponte(x, leitor.url, {}, { apps: undefined });
  cliente.iniciar();
  try {
    await ate(() => estado.appsLojas.leitor.visto, 'contato');
    fs.writeFileSync(x.em('segura-amazon-Leite'), '');
    ate(async () => (await leitor.pedir('/fila')).pedidos.filter((q) => q.item).length === 2, 'os 2 pedidos do mesmo item').then(() => fs.rmSync(x.em('segura-amazon-Leite')));
    const [texto, busca, precos, entregas] = await Promise.all([casa.procurar(['Leite']), casa.buscarItem({ nome: 'Leite' }, { registrar: false }), cliente.apps.pesquisar('shopee', 'fralda'), cliente.apps.pedidos('amazon')]);
    assert.match(texto, /R\$ 5,00/);
    assert.equal(busca.melhor.preco, 5);
    assert.deepEqual(precos.produtos, [{ nome: 'fralda', preco: 990 }]);
    assert.equal(entregas.itens[0].situacao, 'a caminho');
    assert.equal(x.celular().filter((l) => l === 'procurou amazon Leite').length, 1, 'a mesma busca não roda duas vezes');
    const lista = await leitor.pedir('/lista');
    assert.deepEqual(lista.itens.map((i) => i.nome), ['Leite']);
    const a = casa.atualizar('fort'), b = casa.atualizar('fort');
    assert.equal(b.repetido, true);
    assert.match(await a.fim, /12 ofertas lidas/);
    assert.match(await b.fim, /12 ofertas lidas/);
    assert.equal(x.celular().filter((l) => l === 'abriu fort').length, 1);
  } finally { await cliente.parar(); }
}));

test('registro novo do leitor (pasta apagada): os números recomeçam e a Ponte recomeça junto', () => comLeitor(async (x) => {
  let leitor = await x.ligar();
  const estado = {};
  const p = ponte(x, leitor.url, estado);
  p.cliente.iniciar();
  await ate(() => estado.appsLojas.leitor.visto, 'contato');
  await p.casa.atualizar('fort').fim;
  assert.equal(estado.appsLojas.leitor.n, 2);
  await ate(() => estado.appsLojas.apps.fort, 'a situação do Fort'); // vem logo depois do resultado
  await p.cliente.parar();
  await leitor.matar();
  fs.rmSync(x.em('leitor'), { recursive: true });
  // só os horários voltam (daqui a 2 horas): com os de fábrica, até 3 h depois de um deles o leitor novo recuperaria a leitura no meio do teste
  fs.mkdirSync(x.em('leitor'));
  fs.writeFileSync(x.em('leitor/estado.json'), JSON.stringify({ horarios: { mercados: longe(), lojas: longe() } }));
  leitor = await x.ligar();
  await leitor.pedir('/ler', { id: 'pedido-1', avulso: { acao: 'pedidos', loja: 'shopee' } });
  await leitor.resultados((r) => r.length);
  const q = ponte(x, leitor.url, estado);
  q.cliente.iniciar();
  try { await ate(() => estado.appsLojas.leitor.n === 1, 'recomeçar do 1'); assert.equal(estado.appsLojas.apps.fort.n, 12, 'o último dado do Fort continua'); }
  finally { await q.cliente.parar(); }
}));

test('chave leitorSeparado: desligada, a Ponte cria o celular dela como sempre; ligada, não cria nem fila de fotos', () => {
  const fonte = fs.readFileSync(path.join(__dirname, 'ponte.js'), 'utf8');
  assert.match(fonte, /const leitorCliente = cfg\.leitorSeparado === true \? /);
  assert.match(fonte, /const fotosEncarte = leitorCliente \? null : require\('\.\/marketplaces\/fotos-encarte'\)/);
  assert.match(fonte, /const appsCelular = leitorCliente \? leitorCliente\.apps : require\('\.\/marketplaces\/apps-celular'\)/);
  assert.match(fonte, /if \(!leitorCliente && statusEstado\(\)\.gravavel\) appsCelular\.restaurarTela\(\)/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(__dirname, 'config.exemplo.json'), 'utf8')).leitorSeparado, false);
});

test('leitor fora por mais tempo que o combinado: a Ponte pede para religar, de tempos em tempos, e para quando ele volta', async () => {
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'leitor-religar-'));
  fs.mkdirSync(path.join(base, 'leitor')); fs.writeFileSync(path.join(base, 'leitor', 'token.txt'), 'x');
  let vezes = 0;
  const http = require('node:http').createServer((q, r) => { r.setHeader('content-type', 'application/json'); setTimeout(() => r.end(JSON.stringify({ serie: 's', n: 0, resultados: [], versao: 1 })), 20); });
  await new Promise((ok) => http.listen(0, '127.0.0.1', ok));
  const { port } = http.address();
  await new Promise((ok) => http.close(ok)); // porta livre: ninguém responde ainda
  // relógio do teste: num celular ocupado, 60 ms de verdade podiam passar dos 100 do limite. Os prazos são os de fábrica (3 min e 1 min)
  let t = Date.parse('2026-12-22T12:00:00Z');
  const linhas = [];
  const c = criarLeitorCliente({ base, url: 'http://127.0.0.1:' + port, agora: () => t, log: (x) => linhas.push(x), limites: { espera: 50, tentar: 10 },
    religar: async () => { if (++vezes === 2) await new Promise((ok) => http.listen(port, '127.0.0.1', ok)); } });
  c.motorDe({ dados: { apps: {}, feitos: {}, horarios: {}, leituras: {} }, salvar() {}, lista: () => [], entregar() {}, contarCompativeis: () => 0, depoisDasFotos: async () => {} });
  c.iniciar();
  try {
    await ate(() => linhas.some((x) => /não respondeu/.test(x)), 'perceber que ele está fora');
    t += 179000; await dormir(100);
    assert.equal(vezes, 0, 'um reinício rápido dele não conta');
    t += 1000; await ate(() => vezes === 1, 'religar com 3 minutos fora');
    t += 59000; await dormir(100);
    assert.equal(vezes, 1, 'não insiste antes de 1 minuto');
    t += 1000; await ate(() => vezes === 2, 'religar duas vezes');
    await ate(() => linhas.some((x) => /respondendo de novo/.test(x)), 'perceber que ele voltou');
    t += 600000; await dormir(400);
    assert.equal(vezes, 2, 'voltou a responder: não religa mais');
  } finally { await c.parar(); http.closeAllConnections(); await new Promise((ok) => http.close(ok)); fs.rmSync(base, { recursive: true, force: true }); }
});
