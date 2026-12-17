// Suíte em fatias paralelas: `node --test teste.js` continua sendo o comando de sempre, mas o teste.js divide os testes
// entre N processos (os pesados primeiro, espalhados) e só passa se TODAS as fatias passarem.
// TESTE_PROCESSOS=1 volta ao modo de um processo só. Uma fatia que falha mostra quais testes falharam.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Module = require('node:module');
const { spawn } = require('node:child_process');

const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };

function preparar() {
  if (global.__fatiasPreparadas) return; global.__fatiasPreparadas = true;
  const env = process.env;
  if (process.execArgv.some((a) => /^--test-(?:name|skip)-pattern/.test(a)) || env.TESTE_PROCESSOS === '1') return; // rodando só alguns testes (filtro por nome): sem fatias
  const total = env.TESTE_FATIA ? Number(env.TESTE_FATIA.split('/')[1]) : Math.max(1, Math.min(6, Number(env.TESTE_PROCESSOS) || Math.min(8, (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length) || 4)));
  const minha = env.TESTE_FATIA ? Number(env.TESTE_FATIA.split('/')[0]) : 0;
  if (!(total > 1)) return;
  let pesados = [];
  try { pesados = JSON.parse(fs.readFileSync(path.join(__dirname, 'teste-fatias-pesados.json'), 'utf8')); } catch { /* sem lista: só pelo hash */ }
  const lugar = new Map(pesados.map((n, i) => [n, i % total]));
  const dela = (nome) => /^aspirador/.test(nome) ? (minha === 0 && !env.TESTE_FATIA) : nome.startsWith('suíte em ') ? (minha === 0 && !env.TESTE_FATIA) : (lugar.has(nome) ? lugar.get(nome) : hash(nome) % total) === minha;
  const original = Module._load;
  const embrulhados = new Map();
  Module._load = function (pedido, ...resto) {
    const m = original.call(this, pedido, ...resto);
    if (pedido !== 'node:test' || typeof m !== 'function') return m;
    if (embrulhados.has(m)) return embrulhados.get(m);
    const f = function (...a) {
      const nome = typeof a[0] === 'string' ? a[0] : '';
      if (nome && !dela(nome)) {
        const opcoes = a[1] && typeof a[1] === 'object' ? { ...a[1], skip: 'em outra fatia' } : { skip: 'em outra fatia' };
        return m.call(this, nome, opcoes, typeof a[1] === 'function' ? a[1] : a[2]);
      }
      return m.apply(this, a);
    };
    for (const k of Object.keys(m)) f[k] = (k === 'test' || k === 'it') ? f : m[k];
    embrulhados.set(m, f);
    return f;
  };
  if (env.TESTE_FATIA) return; // fatia filha: só roda a sua parte
  // processo principal: roda a fatia 0 e lança as outras já, para correrem juntas
  const raiz = path.resolve(path.dirname(require.main ? require.main.filename : process.argv[1]));
  const arquivo = path.join(raiz, 'teste.js');
  const filhos = [];
  for (let i = 1; i < total; i++) {
    const e = { ...env, TESTE_FATIA: `${i}/${total}` }; delete e.NODE_TEST_CONTEXT;
    const p = spawn(process.execPath, [arquivo], { cwd: raiz, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = ''; p.stdout.on('data', (d) => { saida += d; }); p.stderr.on('data', (d) => { saida += d; });
    filhos.push(new Promise((ok) => { p.on('close', (codigo, sinal) => ok({ i, codigo, sinal, saida })); p.on('error', (err) => ok({ i, codigo: -1, saida: String(err.message) })); }));
  }
  global.__fatiasFilhas = filhos; global.__fatiasTotal = total;
}

/** Só nomes de testes e estado do processo: não publica mensagens de erro, fixture nem stack. */
function diagnosticosFatias(ruins) {
  return ruins.flatMap((x) => {
    const nomes = [...new Set(String(x.saida || '').split(/\r?\n/).map((l) => {
      const m = l.match(/^\s*(?:✖\s+|not ok\s+\d+\s*-\s*)(.+?)\s*$/);
      if (!m || /^failing tests:?$/i.test(m[1]) || /#\s*(?:SKIP|TODO)\b/i.test(m[1])) return '';
      return m[1].replace(/\s+\([\d.]+ms\)$/, '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160);
    }).filter(Boolean))].slice(0, 20);
    const estado = x.sinal ? 'sinal ' + x.sinal : 'código ' + (x.codigo == null ? 'desconhecido' : x.codigo);
    return nomes.length ? nomes.map((nome) => 'fatia ' + x.i + ': ' + nome)
      : ['fatia ' + x.i + ': processo terminou sem nomes de testes (' + estado + ')'];
  });
}

/** Registrar no fim do teste.js: o teste que espera as outras fatias. */
function esperarFilhas(test, assert) {
  if (!global.__fatiasFilhas) return;
  test(`suíte em ${global.__fatiasTotal} fatias paralelas: as outras ${global.__fatiasTotal - 1} fatias também passam`, { timeout: 15 * 60000 }, async () => {
    const r = await Promise.all(global.__fatiasFilhas);
    const ruins = r.filter((x) => x.codigo !== 0);
    const resumo = r.map((x) => { const m = (x.saida.match(/(?:ℹ|#) pass (\d+)/) || [])[1], f = (x.saida.match(/(?:ℹ|#) fail (\d+)/) || [])[1]; return `fatia ${x.i}: ${m ?? '?'} passam, ${f ?? '?'} falham`; }).join(' · ');
    console.log('   ' + resumo);
    if (ruins.length) {
      const falhas = diagnosticosFatias(ruins);
      for (const l of falhas) console.log('FALHA_FATIA: ' + l);
      assert.fail('Uma ou mais fatias falharam:\n' + falhas.join('\n'));
    }
  });
}
module.exports = { preparar, esperarFilhas, diagnosticosFatias };
