'use strict';
// Ligar, vigiar e trocar a versão do leitor sem mexer na Ponte (leitor-troca.js), com um leitor de mentira numa pasta temporária.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { criarTroca, arvore, ligado } = require('./leitor-troca');
const { vivo } = require('./tela-trava');
const { ate, dormir } = require('./apoio-leitor');

const PECA = "module.exports = 'v1';\n";
const FALSO = `'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const versao = require('./peca');
const { nascimento } = require('./marketplaces/nasc');
const em = (f) => path.join(process.env.LEITOR_BASE, 'leitor', f);
let saindo = null; const desde = Date.now(), lendo = () => fs.existsSync(em('lendo'));
const s = http.createServer((q, r) => {
  if (fs.existsSync(em('mudo'))) return;
  if (q.url === '/reiniciar-quando-puder') { saindo = true; r.end(JSON.stringify({ ok: true, agora: !lendo(), lendo: 'Lendo app do Fort' })); return; }
  r.end(JSON.stringify({ ok: true, versao, pid: process.pid, desde, anterior: path.basename(__dirname) === 'anterior' }));
}).listen(0, '127.0.0.1', () => fs.writeFileSync(em('processo.json'), JSON.stringify({ pid: process.pid, nasceu: nascimento(process.pid), porta: s.address().port })));
setInterval(() => { if (saindo && !lendo()) process.exit(0); }, 20);
setTimeout(() => process.exit(3), 60000);
`;
async function comBase(fn, { chave = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-troca-')), em = (f) => path.join(base, f), logs = [], pids = new Set();
  fs.mkdirSync(em('leitor')); fs.mkdirSync(em('marketplaces')); fs.mkdirSync(em('s20/logs'), { recursive: true });
  fs.writeFileSync(em('config.json'), JSON.stringify({ leitorSeparado: chave }, null, 2));
  fs.writeFileSync(em('leitor/token.txt'), 'x');
  fs.writeFileSync(em('leitor.js'), FALSO); fs.writeFileSync(em('peca.js'), PECA); fs.writeFileSync(em('ponte.js'), '// a Ponte');
  fs.writeFileSync(em('marketplaces/nasc.js'), fs.readFileSync(path.join(__dirname, 'tela-trava.js')));
  const t = criarTroca({ base, log: (x) => logs.push(x), esperas: { resposta: 400, sair: 3000, ligar: 2500, passo: 20 } });
  const subir = async () => { pids.add(t.subir()); return ate(t.saude, 'o leitor de mentira ligar'); };
  const olhar = async () => { const s = await t.saude(); if (s) pids.add(s.pid); return s; };
  try { await fn({ base, em, t, logs, subir, olhar }); }
  finally { const p = t.processo(); if (p) pids.add(p.pid); for (const pid of pids) if (vivo(pid)) try { process.kill(pid, 'SIGKILL'); } catch { /* já saiu */ } await dormir(30); fs.rmSync(base, { recursive: true, force: true }); }
}

test('troca do leitor: parado, a versão nova entra na hora; lendo, espera a pausa sem interromper', () => comBase(async ({ em, t, subir, olhar }) => {
  const a = await subir();
  t.guardarAnterior();
  fs.writeFileSync(em('peca.js'), "module.exports = 'v2';\n");
  assert.equal(await t.trocar('aaa'), 'leitor: versão nova no ar');
  const b = await olhar();
  assert.deepEqual([b.versao, b.pid === a.pid, vivo(a.pid)], ['v2', false, false]);
  assert.equal(JSON.parse(fs.readFileSync(em('leitor/troca.json'))).confirmada, true);
  // no meio de uma leitura
  fs.writeFileSync(em('leitor/lendo'), '');
  t.guardarAnterior();
  fs.writeFileSync(em('peca.js'), "module.exports = 'v3';\n");
  const antes = Date.now();
  assert.match(await t.trocar('bbb'), /entra na próxima pausa \(Lendo app do Fort\); a leitura não foi interrompida/);
  assert.ok(Date.now() - antes < 1500, 'a publicação não espera a leitura');
  assert.deepEqual(await t.cuidar(), { ligado: true, vivo: true });
  assert.equal((await olhar()).pid, b.pid, 'o mesmo processo segue lendo');
  fs.rmSync(em('leitor/lendo'));
  await ate(() => !vivo(b.pid), 'sair na pausa');
  assert.equal((await t.cuidar()).subiu, true);
  await ate(olhar, 'versão nova');
  assert.equal((await olhar()).versao, 'v3');
}));

test('versão nova que não liga: volta a anterior do leitor e não toca em nenhum arquivo da Ponte', () => comBase(async ({ em, t, logs, subir, olhar }) => {
  await subir();
  t.guardarAnterior();
  fs.writeFileSync(em('peca.js'), "throw new Error('quebrada');\n");
  assert.match(await t.trocar('ccc'), /não ligou; a anterior está no ar e a Ponte não foi mexida/);
  let s = await olhar();
  assert.deepEqual([s.versao, s.anterior], ['v1', true]);
  assert.equal(fs.readFileSync(em('peca.js'), 'utf8'), "throw new Error('quebrada');\n", 'os arquivos da Ponte ficam como a publicação deixou');
  assert.ok(logs.some((l) => /voltei para a anterior/.test(l)));
  // caiu: quem liga continua na anterior, e guardar de novo não troca a cópia boa pela quebrada
  process.kill(s.pid, 'SIGKILL');
  await ate(() => !t.processo(), 'cair');
  await t.cuidar();
  s = await ate(olhar, 'a anterior religar');
  assert.equal(s.versao, 'v1');
  assert.equal(t.guardarAnterior(), false);
  // a publicação seguinte, consertada, volta ao caminho normal
  fs.writeFileSync(em('peca.js'), "module.exports = 'v4';\n");
  assert.equal(await t.trocar('ddd'), 'leitor: versão nova no ar');
  s = await olhar();
  assert.deepEqual([s.versao, s.anterior], ['v4', false]);
}));

test('versão que só falha depois da pausa: o vigia tenta 3 vezes e volta para a anterior', () => comBase(async ({ em, t, subir, olhar }) => {
  const a = await subir();
  fs.writeFileSync(em('leitor/lendo'), '');
  t.guardarAnterior();
  fs.writeFileSync(em('peca.js'), "throw new Error('quebrada');\n");
  await t.trocar('eee');
  fs.rmSync(em('leitor/lendo'));
  await ate(() => !vivo(a.pid), 'sair');
  for (let i = 0; i < 3; i++) { await t.cuidar(); await dormir(300); assert.equal(await t.saude(), null); }
  await t.cuidar();
  assert.equal((await ate(olhar, 'a anterior')).versao, 'v1');
}));

test('vigia do leitor: chave desligada não liga nada; travado é encerrado e religado; processo alheio nunca é morto', () => comBase(async ({ em, t, subir, olhar, base }) => {
  assert.equal(ligado(base), false);
  assert.deepEqual(await t.cuidar(), { ligado: false });
  assert.equal(t.processo(), null);
  fs.writeFileSync(em('config.json'), '{\n  "leitorSeparado": true\n}');
  const a = await subir();
  fs.writeFileSync(em('leitor/mudo'), '');
  await t.cuidar(); await t.cuidar();
  assert.equal(vivo(a.pid), true, 'duas falhas ainda podem ser demora');
  await t.cuidar();
  fs.rmSync(em('leitor/mudo'));
  await ate(() => !vivo(a.pid), 'encerrar o travado');
  assert.notEqual((await ate(olhar, 'religar')).pid, a.pid);
  // número de processo reaproveitado: o registro aponta para outro programa
  fs.writeFileSync(em('leitor/processo.json'), JSON.stringify({ pid: process.pid, nasceu: '1', porta: 1 }));
  assert.equal(t.processo(), null);
}, { chave: false }));

test('publicador: o leitor entra na conta dos afetados, sem autorização à parte e sem ser derrubado; a árvore dele é a mesma nos dois lugares', () => {
  const { servicosAfetados } = require('./publicador-chat');
  const ler = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const arqs = [...fs.readdirSync(__dirname).filter((f) => f.endsWith('.js')), ...fs.readdirSync(path.join(__dirname, 'marketplaces')).map((f) => 'marketplaces/' + f)];
  const daArvore = arvore(__dirname);
  assert.ok(daArvore.length <= 17, 'poucos arquivos reiniciam o leitor');
  for (const f of daArvore) assert.ok(servicosAfetados([f], arqs, ler).includes('leitor'), f);
  for (const f of ['ponte.js', 'apps-casa.js', 'ofertas.js', 'leitor-cliente.js', 'util.js', 'painel-casa.js', 'mercado.js', 'package.json']) assert.ok(!servicosAfetados([f], arqs, ler).includes('leitor'), f + ' não reinicia o leitor');
  const aplicar = ler('s20/aplicar.js');
  assert.match(aplicar, /for \(const nome of \['vigia', 'ia', 'zap'\]\)/, 'a publicação nunca derruba o leitor');
  const ordem = ["['leitor.js', 'conferir']", 'leitor.guardarAnterior()', 'for (const f of Object.keys(info.arquivos)) trocar(', 'await leitor.trocar(info.commit)'].map((x) => aplicar.indexOf(x));
  assert.ok(ordem.every((p, i) => p > 0 && (!i || p > ordem[i - 1])), 'confere, guarda, troca os arquivos e só com a Ponte no ar pede a troca');
  const fila = require('./fila-publicacao');
  assert.ok(fila.SERVICOS.includes('leitor'));
  assert.match(ler('publicar.js'), /\['ia', 'zap', 'vigia', 'leitor'\]/);
  assert.match(ler('s20/iniciar.sh'), /subir_leitor\(\) \{ node leitor-troca\.js subir; \}[\s\S]*\nsubir_leitor\n/);
  assert.match(ler('s20/parar.sh'), /\nparar leitor\n/);
});

test('leitor.js conferir liga e responde sem celular; com a chave desligada, leitor.js sai sem fazer nada', () => {
  const r = spawnSync(process.execPath, ['leitor.js', 'conferir'], { cwd: __dirname, encoding: 'utf8', timeout: 30000, env: { ...process.env, NODE_TEST_CONTEXT: '' } });
  assert.deepEqual([r.status, r.stdout.trim()], [0, 'leitor: liga e responde'], r.stderr);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-desligado-'));
  try {
    const d = spawnSync(process.execPath, ['leitor.js'], { cwd: __dirname, encoding: 'utf8', timeout: 30000, env: { ...process.env, LEITOR_BASE: tmp, NODE_TEST_CONTEXT: '' } });
    assert.equal(d.status, 0);
    assert.match(d.stdout, /desligado/);
    assert.deepEqual(fs.readdirSync(tmp), []);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
