'use strict';
// Vigia das fontes (vigia-fontes.js): prazo de frescor, aviso único com botões, silêncio, recuperação, "Ler agora". Relógio fixo; enviar e gatilhos falsos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarVigiaFontes, OPCOES } = require('./vigia-fontes');

const DIA = 86400000;
const T0 = Date.parse('2026-12-21T12:00:00-03:00');

/** Estado anonimizado: banco lido há 1 dia, apps há 1 dia, Gmail do balcão e encartes nunca lidos. */
function fixture(agora) {
  const leitura = (dias) => ({ validaEm: agora - dias * DIA, tentativaEm: agora - dias * DIA, motivo: null });
  return {
    banco: { ultimo: agora - DIA, leituras: { saldo: leitura(1), faturas: leitura(1), extrato: leitura(1) } },
    appsLojas: { apps: { fort: { em: agora - DIA, ultimoSucesso: agora - DIA, tentou: agora - DIA } } },
  };
}
function montar(t, { estado, gatilhos } = {}) {
  const relogio = { agora: T0 };
  const st = estado || fixture(T0);
  const enviados = [];
  let seq = 0;
  const vigia = criarVigiaFontes({ estado: st, agora: () => relogio.agora, gatilhos: gatilhos || {},
    enviar: async (titulo, opcoes) => { enviados.push({ titulo, opcoes, id: 'enq' + (++seq) }); return 'enq' + seq; } });
  return { vigia, st, relogio, enviados };
}
const porChave = (vigia, chave) => vigia.avaliar().find((r) => r.chave === chave);

test('fonte atrasada gera 1 aviso e a segunda avaliação não repete', async () => {
  const { vigia, st, relogio, enviados } = montar(null, { gatilhos: { banco: () => {}, 'apps-mercado': () => {} } });
  relogio.agora = T0 + 2 * DIA; // saldo, faturas, extrato e apps passam de 2 dias
  assert.equal(porChave(vigia, 'banco-saldo').estado, 'atrasada');
  const primeira = await vigia.tique();
  assert.deepEqual(primeira.sort(), ['apps-mercado', 'banco-extrato', 'banco-faturas', 'banco-saldo']);
  assert.equal(enviados.length, 4);
  const saldo = enviados.find((e) => /Banco: saldo/.test(e.titulo));
  assert.deepEqual(saldo.opcoes, [OPCOES.LER, OPCOES.SILENCIAR]);
  assert.equal(st.vigiaFontes.avisos['banco-saldo'].avisadoEm, relogio.agora);
  relogio.agora += 30 * 60000;
  assert.deepEqual(await vigia.tique(), []);
  assert.equal(enviados.length, 4);
});

test('fonte silenciada não avisa', async () => {
  const { vigia, st, relogio, enviados } = montar({});
  relogio.agora = T0 + 3 * DIA;
  st.vigiaFontes = { silenciadas: { 'banco-saldo': relogio.agora + DIA } };
  await vigia.tique();
  assert.ok(!enviados.some((e) => /Banco: saldo/.test(e.titulo)));
  assert.equal(porChave(vigia, 'banco-saldo').silenciadaAte, relogio.agora + DIA);
  assert.ok(enviados.some((e) => /Banco: extrato/.test(e.titulo)), 'as outras fontes atrasadas seguem avisando');
});

test('fonte recuperada e atrasada de novo avisa outra vez', async () => {
  const { vigia, st, relogio, enviados } = montar();
  relogio.agora = T0 + 3 * DIA;
  await vigia.tique();
  const n1 = enviados.filter((e) => /Banco: saldo/.test(e.titulo)).length;
  assert.equal(n1, 1);
  st.banco.leituras.saldo = { validaEm: relogio.agora, tentativaEm: relogio.agora, motivo: null }; // leu de novo
  await vigia.tique();
  assert.equal(st.vigiaFontes.avisos['banco-saldo'], undefined, 'recuperada: o aviso anterior sai');
  relogio.agora += 3 * DIA; // e atrasou outra vez
  await vigia.tique();
  assert.equal(enviados.filter((e) => /Banco: saldo/.test(e.titulo)).length, 2);
});

test('nunca lida aparece como sem leitura, nunca como atualizada, e não gera aviso de atraso', async () => {
  const { vigia, enviados } = montar();
  const gmail = porChave(vigia, 'gmail-balcao'), encartes = porChave(vigia, 'encartes');
  assert.equal(gmail.estado, 'sem_leitura');
  assert.equal(encartes.estado, 'sem_leitura');
  assert.equal(gmail.validaEm, null);
  await vigia.tique();
  assert.equal(enviados.length, 0);
  // só falhou, nunca leu: continua sem leitura
  const { vigia: v2 } = montar(null, { estado: { banco: { leituras: { saldo: { tentativaEm: T0, motivo: 'banco fora do ar' } } } } });
  assert.equal(porChave(v2, 'banco-saldo').estado, 'sem_leitura');
  assert.equal(porChave(v2, 'banco-saldo').leitura, 'erro');
});

test('"Ler agora" chama o gatilho existente; fonte sem gatilho não tem o botão', async () => {
  const chamadas = [];
  const { vigia, st, relogio, enviados } = montar(null, { gatilhos: { banco: async () => { chamadas.push('banco'); }, 'apps-mercado': () => { chamadas.push('apps'); } } });
  st.balcaoEmails = { ultimaConsulta: T0 - 10 * DIA };
  relogio.agora = T0 + 3 * DIA;
  await vigia.tique();
  const saldo = enviados.find((e) => /Banco: saldo/.test(e.titulo));
  assert.ok(saldo.opcoes.includes(OPCOES.LER));
  const r = await vigia.tocar('Ler agora', saldo.id);
  assert.deepEqual(chamadas, ['banco']);
  assert.match(r, /Pedi a leitura/);
  const gmail = enviados.find((e) => /Gmail do balcão/.test(e.titulo));
  assert.ok(gmail, 'o Gmail do balcão atrasou e avisou');
  assert.ok(!gmail.opcoes.includes(OPCOES.LER), 'sem gatilho manual, sem "Ler agora"');
  assert.ok(gmail.opcoes.includes(OPCOES.SILENCIAR));
  assert.match(await vigia.tocar('Ler agora', gmail.id), /não tem leitura manual/);
  assert.deepEqual(chamadas, ['banco']);
  assert.equal(await vigia.tocar('Ler agora', 'enquete-de-outro'), null);
});

test('sem o gatilho ligado (apps fora do ar) o botão também não aparece', async () => {
  const { vigia, relogio, enviados } = montar();
  relogio.agora = T0 + 3 * DIA;
  await vigia.tique();
  assert.deepEqual(enviados.find((e) => /Banco: saldo/.test(e.titulo)).opcoes, [OPCOES.SILENCIAR, OPCOES.DEIXAR]);
});

test('"Silenciar 1 dia" grava silenciadaAte e para de avisar de uma fonte que ainda não avisou', async () => {
  const { vigia, st, relogio, enviados } = montar(null, { gatilhos: { banco: () => {} } });
  relogio.agora = T0 + 3 * DIA;
  await vigia.tique();
  const saldo = enviados.find((e) => /Banco: saldo/.test(e.titulo));
  await vigia.tocar('Silenciar 1 dia', saldo.id);
  assert.equal(st.vigiaFontes.silenciadas['banco-saldo'], relogio.agora + DIA);
  assert.equal(vigia.painel().find((p) => p.chave === 'banco-saldo').silenciadaAte, relogio.agora + DIA);
});

test('prazo configurado no estado vale no lugar do padrão (em dias)', async () => {
  const { vigia, st, relogio, enviados } = montar();
  relogio.agora = T0 + 1.5 * DIA; // saldo lido há 2,5 dias
  st.vigiaFontes = { prazos: { 'banco-saldo': 5 } };
  assert.equal(porChave(vigia, 'banco-saldo').estado, 'atualizada');
  assert.equal(porChave(vigia, 'banco-saldo').prazo, 5 * DIA);
  assert.equal(porChave(vigia, 'banco-faturas').prazo, 2 * DIA, 'as outras ficam no padrão');
  assert.equal(porChave(vigia, 'banco-faturas').estado, 'atrasada');
  await vigia.tique();
  assert.ok(!enviados.some((e) => /Banco: saldo/.test(e.titulo)));
  st.vigiaFontes.prazos['banco-saldo'] = 'lixo'; // valor inválido: volta ao padrão
  assert.equal(porChave(vigia, 'banco-saldo').prazo, 2 * DIA);
});

test('aviso que não saiu (enviar devolve null) não é gravado e tenta de novo', async () => {
  const st = fixture(T0);
  let ligado = false;
  const vigia = criarVigiaFontes({ estado: st, agora: () => T0 + 3 * DIA, enviar: async () => (ligado ? 'x' : null) });
  assert.deepEqual(await vigia.tique(), []);
  assert.equal(Object.keys(st.vigiaFontes.avisos).length, 0);
  ligado = true;
  assert.ok((await vigia.tique()).length > 0);
});

test('o painel recebe chave, nome, estado, validaEm, prazo e silenciadaAte', () => {
  const { vigia } = montar();
  const p = vigia.painel().find((x) => x.chave === 'banco-saldo');
  assert.deepEqual(Object.keys(p).sort(), ['chave', 'estado', 'motivo', 'nome', 'prazo', 'silenciadaAte', 'validaEm']);
  assert.equal(p.estado, 'atualizada');
});

test('L06: painel recebe atraso e checagem e o agendador respeita a manhã', async t => {
  const { vigia, st, relogio } = montar();
  relogio.agora += 3 * DIA;
  t.mock.timers.enable({ apis: ['Date'], now: relogio.agora });
  st.coerencia = { dia: '2026-12-21', ok: false, divergencias: [{ numero: 'teste' }] };
  const painel = require('./painel').criarPainel({ estado: st, base: require('os').tmpdir(), salvarEstado() {}, log() {},
    opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, porta: 0, vigiaFontes: vigia.painel });
  const d = await painel.dados();
  assert.equal(d.vigiaFontes.find(x => x.chave === 'banco-saldo').estado, 'atrasada');
  assert.deepEqual(d.coerencia, st.coerencia);
  const fonte = require('node:fs').readFileSync(require.resolve('./ponte'), 'utf8');
  const agenda = new Map();
  const coerencia = require('./coerencia').criarCoerencia({ estado: st, agora: () => relogio.agora });
  const registros = fonte.split('\n').filter(l => /rotinas\.incluir\('(vigia-fontes|coerencia)'/.test(l));
  require('node:vm').runInNewContext(registros.join('\n'), { rotinas: { incluir: (k,v) => agenda.set(k,v) }, coerencia, vigiaFontes: vigia, avisos: { pronto: () => true } });
  for (const k of ['vigia-fontes','coerencia']) assert.equal(agenda.get(k).intervalo, 1800000);
  assert.equal(agenda.get('coerencia').disponivel(), false);
  relogio.agora -= 3 * 3600000;
  assert.equal(agenda.get('coerencia').disponivel(), true);
  // Prova de fonte limitada à ordem do roteamento após o aspirador.
  const toque = fonte.slice(fonte.indexOf('async function toqueExato('));
  assert.match(toque, /vigiaFontes\.tocar\(opcao, idEnquete\).*if \(rv\) return rv;[\s\S]*menu\.tocar/);
});

test('L14: deixar como está não silencia e uma nova leitura normaliza o painel', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const { vigia, st, relogio, enviados } = montar();
  relogio.agora += 3 * DIA;
  await vigia.tique();
  const saldo = enviados.find(e => /Banco: saldo/.test(e.titulo));
  assert.match(await vigia.tocar(OPCOES.DEIXAR, saldo.id), /Deixo como está/);
  assert.equal(porChave(vigia, 'banco-saldo').silenciadaAte, null);
  st.banco.leituras.saldo.validaEm = relogio.agora;
  await vigia.tique();
  assert.equal(porChave(vigia, 'banco-saldo').estado, 'atualizada');
  assert.equal(vigia.painel().find(f => f.chave === 'banco-saldo').silenciadaAte, null);
});

test.todo('L14: silêncio vencido volta a avisar uma única vez', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const { vigia, relogio, enviados } = montar();
  relogio.agora += 3 * DIA;
  await vigia.tique();
  const saldos = () => enviados.filter(e => /Banco: saldo/.test(e.titulo));
  await vigia.tocar(OPCOES.SILENCIAR, saldos()[0].id);
  relogio.agora += 25 * 3600000;
  await vigia.tique();
  await vigia.tique();
  assert.equal(porChave(vigia, 'banco-saldo').silenciadaAte, null);
  assert.equal(saldos().length, 2);
});
