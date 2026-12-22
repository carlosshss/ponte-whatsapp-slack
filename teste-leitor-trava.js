'use strict';
// Trava da tela em arquivo: um programa por vez no adb, e quem assume a trava de um processo morto devolve a tela primeiro.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { criarTravaDaTela, nascimento } = require('./tela-trava');
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');

const semEspera = () => new Promise((r) => setImmediate(r));
async function comPasta(f) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trava-tela-'));
  try { return await f(path.join(tmp, 'leitor', 'tela.trava'), tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
const escrever = (arq, dados) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, JSON.stringify(dados)); };
/** Um processo de verdade, vivo até `matar`. */
async function processo(codigo = 'setInterval(() => {}, 1000); console.log("ok")') {
  const p = spawn(process.execPath, ['-e', codigo], { cwd: __dirname, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok) => p.stdout.once('data', ok));
  return { pid: p.pid, matar: () => new Promise((ok) => { p.once('exit', ok); p.kill('SIGKILL'); }) };
}
function celular() {
  const c = { comandos: [], prazo: '30000', brilho: '77', modo: '1' };
  c.rodar = async (args) => {
    const x = args.join(' '); c.comandos.push(x);
    if (/get system screen_off_timeout/.test(x)) return c.prazo;
    if (/get system screen_brightness_mode/.test(x)) return c.modo;
    if (/get system screen_brightness$/.test(x)) return c.brilho;
    for (const m of x.matchAll(/put system (screen_\w+) (\d+)/g)) c[{ screen_off_timeout: 'prazo', screen_brightness: 'brilho', screen_brightness_mode: 'modo' }[m[1]]] = m[2];
    if (/dumpsys power/.test(x)) return 'mWakefulness=Awake\n showing=false\n secure=false\n';
    if (/uiautomator dump/.test(x)) return `<hierarchy><node text="x" content-desc="" package="${LOJAS_APP.amazon.pacote}" bounds="[0,0][10,10]" /></hierarchy>`;
    return '';
  };
  return c;
}

test('trava da tela: dois donos não entram juntos, e soltar libera o outro', () => comPasta(async (arq) => {
  const a = criarTravaDaTela({ arquivo: arq, quem: 'a' }), b = criarTravaDaTela({ arquivo: arq, quem: 'b', limites: { passo: 5 } });
  assert.deepEqual(a.tentar(), { herdada: null });
  assert.equal(b.tentar(), null);
  assert.equal(fs.statSync(arq).mode & 0o777, 0o600);
  let entrou = false;
  const espera = b.pegar().then(() => { entrou = true; });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(entrou, false);
  a.soltar(); await espera;
  assert.equal(b.ehMinha(), true); assert.equal(a.ehMinha(), false);
  a.soltar(); assert.equal(b.ehMinha(), true, 'quem já soltou não apaga a trava do outro');
  b.soltar(); assert.equal(fs.existsSync(arq), false);
}));

test('trava da tela: processo morto, número reaproveitado e 2 minutos sem sinal são trava velha; a viva não', () => comPasta(async (arq) => {
  const p = await processo();
  const viva = { chave: 'x', quem: 'leitor', pid: p.pid, nasceu: nascimento(p.pid), sinal: Date.now(), tela: { modo: '1', brilho: '90', prazo: '30000' } };
  try {
    escrever(arq, viva);
    const b = criarTravaDaTela({ arquivo: arq });
    assert.equal(b.tentar(), null, 'viva e com sinal');
    escrever(arq, { ...viva, sinal: Date.now() - 121000 });
    assert.deepEqual(b.tentar(), { herdada: viva.tela }, 'sem sinal'); b.soltar();
    if (viva.nasceu) { escrever(arq, { ...viva, nasceu: '1' }); assert.deepEqual(b.tentar(), { herdada: viva.tela }, 'número reaproveitado'); b.soltar(); }
    escrever(arq, viva);
  } finally { await p.matar(); }
  const c = criarTravaDaTela({ arquivo: arq });
  assert.deepEqual(c.tentar(), { herdada: viva.tela }, 'morto'); c.soltar();
}));

test('trava da tela: cinco processos assumindo a mesma trava velha nunca ficam dois com ela', () => comPasta(async (arq, tmp) => {
  escrever(arq, { chave: 'velha', quem: 'morto', pid: 999999999, nasceu: '1', sinal: Date.now(), tela: null });
  const uso = path.join(tmp, 'uso.txt');
  const codigo = `const t = require('./tela-trava').criarTravaDaTela({ arquivo: ${JSON.stringify(arq)}, limites: { passo: 5 } }); const fs = require('fs');
    t.pegar().then(async () => { fs.appendFileSync(${JSON.stringify(uso)}, '+'); await new Promise((r) => setTimeout(r, 25)); fs.appendFileSync(${JSON.stringify(uso)}, '-'); t.soltar(); });`;
  await Promise.all(Array.from({ length: 5 }, () => new Promise((ok, erro) => spawn(process.execPath, ['-e', codigo], { cwd: __dirname, stdio: 'inherit' }).once('exit', (c) => (c ? erro(new Error('saiu ' + c)) : ok())))));
  assert.equal(fs.readFileSync(uso, 'utf8'), '+-'.repeat(5));
}));

test('quem assume a trava velha devolve brilho e tempo de tela antes de ler, e guarda o valor certo', () => comPasta(async (arq) => {
  const c = celular(); Object.assign(c, { prazo: '601000', brilho: '1', modo: '0' }); // o que a leitura morta deixou
  escrever(arq, { chave: 'x', quem: 'leitor', pid: 999999999, nasceu: '1', sinal: Date.now(), tela: { modo: '1', brilho: '90', prazo: '45000' } });
  const trava = criarTravaDaTela({ arquivo: arq });
  const apps = criarAppsCelular({ rodar: c.rodar, esperar: semEspera, trava });
  let durante = null;
  await apps.comTela(async () => { durante = [trava.ler().tela, c.brilho, c.prazo]; });
  assert.deepEqual(durante, [{ modo: '1', brilho: '90', prazo: '45000' }, '1', '601000']);
  assert.deepEqual([c.modo, c.brilho, c.prazo], ['1', '90', '45000']);
  assert.equal(fs.existsSync(arq), false);
}));

test('todo uso do adb passa pela trava: leitura, entregas e preços das compras; sem ela o comando é recusado', () => comPasta(async (arq) => {
  const c = celular(), outro = criarTravaDaTela({ arquivo: arq, quem: 'leitor' });
  const apps = criarAppsCelular({ rodar: c.rodar, esperar: semEspera, trava: criarTravaDaTela({ arquivo: arq, limites: { passo: 2, espera: 20 } }) });
  outro.tentar();
  assert.equal(await apps.restaurarTela(), false);
  const compras = require('./compras-apps').criarAppsCompras({ apps });
  assert.equal((await compras.entregas(['shopee']))[0].motivo, 'indisponivel');
  assert.equal((await compras.precos('café', ['shopee']))[0].motivo, 'indisponivel');
  await assert.rejects(apps.sh('input tap 1 1'), /sem a trava/);
  assert.deepEqual(c.comandos, [], 'nenhum comando saiu enquanto o outro lia');
  outro.soltar();
  await compras.entregas(['amazon']);
  assert.ok(c.comandos.length > 5);
  assert.match(fs.readFileSync(path.join(__dirname, 'apps-prototipo.js'), 'utf8'), /trava: criarTravaDaTela/);
  assert.match(fs.readFileSync(path.join(__dirname, 'ponte.js'), 'utf8'), /trava: require\('\.\/tela-trava'\)/);
}));

test('perdeu a trava no meio (celular congelado): para de tocar no aparelho e não mexe nos ajustes do outro', () => comPasta(async (arq) => {
  const c = celular(), apps = criarAppsCelular({ rodar: c.rodar, esperar: semEspera, trava: criarTravaDaTela({ arquivo: arq }) });
  let antes = 0;
  await assert.rejects(apps.comTela(async () => { escrever(arq, { chave: 'outro', quem: 'leitor', pid: process.pid, sinal: Date.now() }); antes = c.comandos.length; await apps.tocar(1, 1); }), /sem a trava/);
  assert.equal(c.comandos.length, antes);
  assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).chave, 'outro');
}));
