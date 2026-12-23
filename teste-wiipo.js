'use strict';
// Leitura das folhas de pagamento no Wiipo: caminho dentro do app, toques permitidos, conta em centavos, gravação e avisos. Tudo fictício.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarAppsCelular } = require('./marketplaces/apps-celular');
const W = require('./marketplaces/app-wiipo');
const { criarMotor } = require('./leitor-motor');
const { criarFolhaLeitura, AVISO_LOGIN } = require('./folha-leitura');
const folha = require('./folha');
const { wiipoFalso, folhaFalsa, FOLHAS } = require('./apoio-wiipo-falso');
const { comLeitor, ate } = require('./apoio-leitor');
const { spawn } = require('node:child_process');

const PERMITIDOS = ['holerite', 'olho', 'seletor', 'linha', 'setaProventos', 'setaDescontos', 'pdf', 'visualizador', 'soUmaVez'];
const semEspera = () => new Promise((ok) => setImmediate(ok));
const MARCA = 'a'.repeat(16);
/** Lê com o celular de mentira. Todo teste confere que nada proibido foi tocado e que o aparelho voltou ao normal. */
async function ler(c, opcoes = {}) {
  const lidas = [], logs = [];
  const apps = criarAppsCelular({ rodar: c.rodar, esperar: semEspera, log: (t) => logs.push(t), parar: opcoes.cancelar || (() => null) });
  const r = await apps.lerFolhas({ desde: '2025-12', aoLer: async (f) => { lidas.push(f); }, ...opcoes });
  assert.deepEqual(c.toques.filter((t) => !PERMITIDOS.includes(t)), [], 'só toques permitidos');
  assert.deepEqual(c.ajustes, { screen_off_timeout: '30000', screen_brightness: '77', screen_brightness_mode: '1' });
  assert.equal(c.comandos.some((x) => /input text/.test(x)), false, 'nunca digita');
  assert.ok(!/R\$|\d,\d{2}|EMPRESA/.test(logs.join('\n')), 'log sem valor nem empresa: ' + logs.join('\n'));
  return { r, lidas, logs, de: (chave) => lidas.find((f) => f.chave === chave) };
}

test('wiipo: a lista de toques permitidos é exatamente esta', () => { assert.deepEqual(Object.keys(W.TOQUES).sort(), [...PERMITIDOS].sort()); });

test('wiipo: lê todas as folhas, passa da dobra, guarda os nomes repetidos, o período das férias e volta a ocultar', async () => {
  const c = wiipoFalso(), { r, lidas, de } = await ler(c);
  assert.equal(r.codigo, null);
  assert.deepEqual(lidas.map((f) => f.chave).sort(), ['13 2026-12', 'adiantamento13 2026-11', 'ferias 2026-12', 'mensal 2026-10', 'mensal 2026-11']);
  assert.deepEqual(de('mensal 2026-11').folha, { tipo: 'mensal', competencia: '2026-11', pagoEm: '2026-12-04', liquido: 2312, // 3.227,50 - 915,50
    proventos: { 'HORAS NORMAIS': 3000, 'HORAS EXTRAS C/ 70%': 123.45, 'DSR S/HORAS EXTRAS': 23.45, 'REEMBOLSO DESPESAS VIAGEM': 80, 'TROCO DO MES': 0.6 },
    descontos: { 'IMPOSTO DE RENDA R. FONTE': 100, 'I.N.S.S.': 300, 'Empréstimo eConsignado': 250, 'Empréstimo eConsignado 2': 250, 'UNIMED CO-PARTICIPAÇÃO': 15, 'TROCO ANTERIOR': 0.5 } });
  for (const f of lidas) assert.deepEqual(folha.validar({ salarioBase: 1, folhas: [f.folha] }), { ok: true, motivo: '' });
  assert.deepEqual(de('ferias 2026-12').ferias, { inicio: '2026-12-28', fim: '2027-01-10', dias: 14, retorno: '2027-01-11', aquisitivo: { inicio: '2025-02-01', fim: '2026-01-31' }, salarioBase: 3000 });
  assert.equal(c.ultima.oculto, true, 'os valores ficaram ocultos');
  assert.ok(c.comandos.some((x) => x === 'shell rm -f /sdcard/ponte-ui.xml'), 'a cópia da tela sai do celular');
});

test('wiipo: blocos em sanfona (abrir um fecha o outro) também são lidos', async () => {
  const { r, lidas } = await ler(wiipoFalso({ sanfona: true, folhas: FOLHAS().slice(3) }));
  assert.equal(r.codigo, null);
  assert.equal(lidas.length, 2);
});

test('wiipo: nada novo = só a lista: não abre folha, não mostra valores', async () => {
  const c = wiipoFalso(), conhecidas = Object.fromEntries(FOLHAS().map((f) => [W.lerTitulo(f.titulo).chave, MARCA]));
  const { r, lidas } = await ler(c, { conhecidas });
  assert.deepEqual([r.codigo, r.leuLista, r.naLista, lidas.length], [null, true, 5, 0]);
  assert.deepEqual(c.toques, ['holerite', 'seletor']);
  assert.equal(c.ultima.oculto, true);
});

test('wiipo: valores que já estavam à vista também saem ocultos', async () => {
  const c = wiipoFalso({ oculto: false }), conhecidas = Object.fromEntries(FOLHAS().map((f) => [W.lerTitulo(f.titulo).chave, MARCA]));
  await ler(c, { conhecidas });
  assert.equal(c.ultima.oculto, true);
});

test('wiipo: a última mensal só é relida se mudou', async () => {
  const uma = () => FOLHAS().slice(3, 4), marca = (await ler(wiipoFalso({ folhas: uma() }))).lidas[0].marca;
  const igual = await ler(wiipoFalso({ folhas: uma() }), { conhecidas: { 'mensal 2026-11': marca }, conferirMensal: true });
  assert.deepEqual([igual.r.codigo, igual.lidas.length], [null, 0]);
  const outra = uma(); outra[0].proventos[0][1] += 100;
  const mudou = await ler(wiipoFalso({ folhas: outra }), { conhecidas: { 'mensal 2026-11': marca }, conferirMensal: true });
  assert.deepEqual(mudou.lidas.map((f) => [f.chave, f.mudou, f.folha.liquido]), [['mensal 2026-11', true, 2313]]);
});

test('wiipo: conta que não fecha: tenta duas vezes, não entrega nada dela e segue com as outras', async () => {
  const folhas = FOLHAS(); folhas[3].sobra = 1; // um centavo a mais no total do app
  const c = wiipoFalso({ folhas }), { r, lidas, logs } = await ler(c);
  assert.deepEqual([r.codigo, r.falhas, r.faltam], ['naoFecha', ['mensal 2026-11'], 0]);
  assert.equal(lidas.length, 4);
  assert.ok(!lidas.some((f) => f.chave === 'mensal 2026-11'));
  assert.equal(logs.filter((t) => /mensal 2026-11: a conta não fechou/.test(t)).length, 2);
});

test('wiipo: o app continua na folha anterior: título trocado não vira folha errada; se na segunda vez abrir, vale', async () => {
  const sempre = await ler(wiipoFalso({ naoTroca: (f) => /outubro/.test(f.titulo) }));
  assert.deepEqual([sempre.r.codigo, sempre.r.falhas, sempre.lidas.length], ['naoFecha', ['mensal 2026-10'], 4]);
  let n = 0;
  const uma = await ler(wiipoFalso({ naoTroca: (f) => /outubro/.test(f.titulo) && n++ === 0 }));
  assert.deepEqual([uma.r.codigo, uma.lidas.length], [null, 5]);
});

test('wiipo: duas folhas com o mesmo nome na lista não são lidas, porque não dá para saber qual abriu', async () => {
  const { r, lidas } = await ler(wiipoFalso({ folhas: [...FOLHAS().slice(3), FOLHAS()[4]] }));
  assert.deepEqual([r.dobradas, lidas.map((f) => f.chave)], [['mensal 2026-10'], ['mensal 2026-11']]);
});

test('wiipo: tipo de folha que não conhecemos entra como "outro", com o nome', async () => {
  const { lidas } = await ler(wiipoFalso({ folhas: [folhaFalsa('Participação nos Lucros - julho - 2026', '15/07/2026', [['PLR', 50000]], [['IR', 1000]])] }));
  assert.deepEqual([lidas[0].chave, lidas[0].folha.tipo, lidas[0].folha.titulo, lidas[0].folha.liquido], ['outro 2026-07 participacao-nos-lucros', 'outro', 'Participação nos Lucros', 490]);
});

test('wiipo: PDF que não abre: a folha de férias vale sem o período, e isso fica dito', async () => {
  const { r, lidas } = await ler(wiipoFalso({ pdfFalha: true, folhas: FOLHAS().slice(1, 2) }));
  assert.deepEqual([r.codigo, lidas[0].ferias, lidas[0].semPeriodo, lidas[0].folha.liquido], [null, null, true, 1706.67]);
});

test('wiipo: login, atualização, termos e oferta por cima: sai com código próprio e sem tocar em nada', async () => {
  for (const [inicial, codigo] of [['login', 'login'], ['atualizar', 'atualizar'], ['termos', 'telaEstranha']]) {
    const c = wiipoFalso({ inicial }), { r, lidas } = await ler(c);
    assert.deepEqual([r.codigo, r.leuLista, lidas.length, c.toques], [codigo, false, 0, []], inicial);
  }
  const c = wiipoFalso({ oferta: true }), { r } = await ler(c);
  assert.deepEqual([r.codigo, c.toques], ['telaEstranha', []]);
  // no meio da leitura: o que já foi lido fica
  let n = 0;
  const meio = wiipoFalso({ atrapalha: (x) => { if (x.aberta === 3 && ++n > 6) x.onde = 'termos'; } }), m = await ler(meio);
  assert.equal(m.r.codigo, 'telaEstranha');
  assert.ok(m.lidas.length >= 1 && !m.lidas.some((f) => f.chave === 'mensal 2026-11'));
});

test('wiipo: cancelar no meio também oculta os valores', async () => {
  let parou = false;
  const c = wiipoFalso(), { r } = await ler(c, { aoLer: async () => { parou = true; }, cancelar: () => (parou ? 'cancelado' : null) });
  assert.equal(r.codigo, 'cancelado');
  assert.equal(c.ultima.oculto, true);
});

// ---------- fila ----------
const CEDO = Date.parse('2026-12-23T06:00:00-03:00');
function motorFalso({ lerFolhas, folhas = () => [], dados = {}, hora = CEDO, querSair } = {}) {
  const x = { t: hora, evs: [], ordem: [], dados: { feitos: { mercados: '2026-12-22 18:00', lojas: '2026-12-22 20:00' }, ...dados } };
  x.ligar = () => criarMotor({ dados: x.dados, agora: () => x.t, folhas, querSair, entregar: async (ev) => { x.evs.push(ev); return ev; }, lista: () => null,
    fotos: { lojasParaLer: () => [], ler: async () => [], pendentes: () => 0, guardar() {}, confirmar() {} },
    apps: { lerFolhas: async (o) => { x.ordem.push('folha'); return lerFolhas(o); }, lerMercado: async (loja) => { x.ordem.push(loja); return { loja, produtos: [], capturas: [], codigo: 'semProduto', motivo: 'x' }; } } });
  x.motor = x.ligar();
  x.parado = () => ate(() => x.motor.ocioso(), 'fila parada');
  return x;
}
const feito = (mais = {}) => ({ codigo: null, motivo: null, leuLista: true, naLista: 5, lidas: 0, faltam: 0, falhas: [], dobradas: [], titulos: [], ...mais });

test('folhas na fila: uma conferência por dia às 06:30; sem a Ponte guardar folhas, nenhuma', async () => {
  const x = motorFalso({ lerFolhas: async () => feito() });
  x.motor.tique(); await x.parado();
  assert.deepEqual(x.ordem, [], 'antes da hora');
  x.t = Date.parse('2026-12-23T06:31:00-03:00');
  for (let i = 0; i < 3; i++) { x.motor.tique(); await x.parado(); x.t += 60000; }
  assert.deepEqual(x.ordem, ['folha']);
  x.t = Date.parse('2026-12-24T06:30:00-03:00');
  x.motor.tique(); await x.parado();
  assert.equal(x.ordem.filter((o) => o === 'folha').length, 2);
  const sem = motorFalso({ lerFolhas: async () => feito(), folhas: () => null, hora: Date.parse('2026-12-23T06:31:00-03:00') });
  sem.motor.tique(); await sem.parado();
  assert.deepEqual(sem.ordem, []);
  assert.equal(sem.motor.atualizar('folha').ok, false);
});

test('folhas na fila: espera o que está lendo, dá a vez aos mercados entre uma folha e outra e continua depois', async () => {
  let vez = 0;
  const x = motorFalso({ hora: Date.parse('2026-12-23T06:59:00-03:00'), lerFolhas: async (o) => {
    if (vez++) return feito({ lidas: 1 });
    x.t = Date.parse('2026-12-23T07:00:00-03:00');
    x.motor.tique(); // chegou o horário dos mercados com a folha sendo lida
    assert.equal(o.parar(), 'cedeu');
    return feito({ codigo: 'cedeu', lidas: 1, faltam: 3 });
  } });
  x.motor.tique(); await x.parado();
  x.motor.tique(); await x.parado();
  assert.deepEqual(x.ordem, ['folha', 'fort', 'catarinao', 'brasilAtacadista', 'folha']);
});

test('folhas na fila: falha que passa sozinha repete pelo mecanismo que já existe, no máximo 3 vezes; login não repete', async () => {
  for (const [codigo, vezes] of [['telaApagada', 4], ['login', 1]]) {
    const x = motorFalso({ hora: Date.parse('2026-12-23T06:30:00-03:00'), lerFolhas: async () => feito({ codigo, leuLista: false }) });
    for (let i = 0; i < 100; i++) { x.motor.tique(); await x.parado(); x.t += 60000; }
    assert.equal(x.ordem.filter((o) => o === 'folha').length, vezes, codigo);
  }
});

test('folhas na fila: folha entregue não volta a ser pedida; a que falhou 3 vezes só a pedido', async () => {
  const pedidos = [];
  const x = motorFalso({ lerFolhas: async (o) => { pedidos.push(o); if (pedidos.length === 1) await o.aoLer({ chave: 'mensal 2026-10', marca: MARCA, folha: {} }); return feito({ codigo: 'naoFecha', falhas: ['mensal 2026-11'] }); } });
  for (let i = 0; i < 4; i++) { x.t = Date.parse(`2026-12-${23 + i}T06:30:00-03:00`); x.motor.tique(); await ate(() => pedidos.length > i, 'conferência ' + i); await x.parado(); }
  assert.equal(pedidos[0].desde, '2025-12');
  assert.deepEqual(pedidos.map((o) => o.pular), [[], [], [], ['mensal 2026-11']]);
  await x.motor.atualizar('folha').fim; await x.motor.atualizar('folha').fim;
  assert.deepEqual(pedidos.at(-1).pular, []);
});

// ---------- gravação e avisos ----------
const evFolha = (competencia, pagoEm, mais = {}) => { const chave = 'mensal ' + competencia, liquido = 900 + (mais.a || 0); return { tipo: 'folha', chave, marca: W.marcaDe({ chave, liquidoCent: liquido * 100, pagoEm }), mudou: !!mais.mudou, folha: { tipo: 'mensal', competencia, pagoEm, liquido, proventos: { 'HORAS NORMAIS': 1000 + (mais.a || 0) }, descontos: { 'I.N.S.S.': 100 } } }; };
async function comPasta(fn, { arquivo = true, dados = {} } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-wiipo-')), x = { base, dados, avisos: [], logs: [], pronto: true, t: Date.parse('2027-01-05T06:40:00-03:00') };
  const inicial = { fonte: 'à mão', salarioBase: 1000, ferias: { inicio: '2026-12-28', fim: '2027-01-10', dias: 14, retorno: '2027-01-11' }, admissao: '2020-01-01', folhas: [evFolha('2026-11', '2026-12-04').folha] };
  if (arquivo) folha.gravar(base, inicial);
  x.nova = () => criarFolhaLeitura({ dados: x.dados, folha, base, agora: () => x.t, log: (t) => x.logs.push(t), podeAvisar: () => x.pronto, avisar: async (t) => { x.avisos.push(t); return true; } });
  try { await fn(x, inicial); } finally { fs.rmSync(base, { recursive: true, force: true }); }
}
const FIM = { tipo: 'folhaFim', codigo: null, leuLista: true, faltam: 0, falhas: [] }, LOGIN = { tipo: 'folhaFim', codigo: 'login', leuLista: false, faltam: 0, falhas: [] };

test('folhas gravadas: as lidas à mão não duplicam nem avisam; a primeira carga não avisa; a nova avisa uma vez', () => comPasta(async (x, inicial) => {
  const F = x.nova();
  assert.deepEqual(F.temos(), [{ chave: 'mensal 2026-11', marca: evFolha('2026-11', '2026-12-04').marca }], 'a marca é a mesma que o leitor calcula');
  F.receber(evFolha('2026-11', '2026-12-04')); F.receber(evFolha('2026-10', '2026-11-06')); F.receber(FIM);
  await semEspera();
  assert.deepEqual(folha.ler(x.base).folhas.map((f) => f.competencia), ['2026-10', '2026-11']);
  assert.deepEqual(x.avisos, []);
  F.receber(evFolha('2026-12', '2027-01-07')); F.receber(evFolha('2026-12', '2027-01-07')); F.receber(FIM);
  await semEspera();
  assert.deepEqual(x.avisos, ['Saiu a folha de dezembro: R$ 900,00 líquidos, cai em 07/01']);
  const d = folha.ler(x.base);
  assert.deepEqual([d.folhas.length, d.fonte, d.salarioBase, d.ferias, d.admissao], [3, 'à mão', 1000, inicial.ferias, '2020-01-01'], 'os campos do topo continuam');
  assert.equal(fs.statSync(path.join(x.base, 'folha.json')).mode & 0o777, 0o600);
  F.receber(evFolha('2026-12', '2027-01-07', { mudou: true, a: 10 }));
  await semEspera();
  assert.deepEqual([folha.ler(x.base).folhas.length, folha.ler(x.base).folhas.at(-1).liquido, x.avisos.length], [3, 910, 1], 'a que mudou é trocada, sem aviso');
  assert.ok(!/900|1000|910/.test(x.logs.join('\n')), 'log sem valores');
}));

test('folhas gravadas: aumento atualiza o salário base; mês menor ou folha antiga não mexem nele', () => comPasta(async (x) => {
  const F = x.nova(), com = (competencia, pagoEm, horas) => { const ev = evFolha(competencia, pagoEm); ev.folha = { ...ev.folha, proventos: { 'HORAS NORMAIS': horas }, descontos: { 'I.N.S.S.': 100 }, liquido: horas - 100 }; return ev; };
  const base = () => folha.ler(x.base).salarioBase;
  F.receber(com('2026-12', '2027-01-07', 600)); assert.equal(base(), 1000, 'mês com férias');
  F.receber(com('2026-08', '2026-09-04', 1500)); assert.equal(base(), 1000, 'folha antiga');
  F.receber(com('2027-01', '2027-02-05', 1200)); assert.equal(base(), 1200, 'aumento');
}));

test('wiipo: abrindo, a tela animada sem texto não gasta as tentativas; se nunca sai dela, para sem tocar', async () => {
  let n = 0;
  const c = wiipoFalso({ inicial: 'abrindo', atrapalha: (x) => { if (x.onde === 'abrindo' && ++n > 25) x.onde = 'inicio'; } }), { r, lidas } = await ler(c);
  assert.deepEqual([r.codigo, lidas.length], [null, 5]);
  const presa = wiipoFalso({ inicial: 'abrindo' }), fim = await ler(presa);
  assert.deepEqual([fim.r.codigo, presa.toques], ['telaEstranha', []]);
});

test('folhas gravadas: uma ruim não impede as boas; arquivo ilegível não é regravado', () => comPasta(async (x) => {
  const F = x.nova(), ruim = evFolha('2026-09', '2026-10-06'); ruim.folha.liquido = 901;
  assert.equal(F.receber(ruim).guardada, false);
  assert.match(F.painel({}).problema, /não pôde ser guardada/);
  assert.equal(F.receber(evFolha('2026-08', '2026-09-04')).guardada, true);
  assert.deepEqual(folha.ler(x.base).folhas.map((f) => f.competencia), ['2026-08', '2026-11']);
  fs.writeFileSync(path.join(x.base, 'folha.json'), '{quebrado');
  assert.equal(F.temos(), null);
  assert.equal(F.receber(evFolha('2026-07', '2026-08-06')).guardada, false);
  assert.equal(fs.readFileSync(path.join(x.base, 'folha.json'), 'utf8'), '{quebrado');
}));

test('folhas gravadas: caiu depois de gravar o arquivo e antes do estado: não duplica e o aviso sai uma vez', () => comPasta(async (x) => {
  let F = x.nova(), disco = null;
  F = criarFolhaLeitura({ dados: x.dados, folha, base: x.base, agora: () => x.t, avisar: async () => false, podeAvisar: () => false, salvar: () => { disco = JSON.stringify(x.dados); } });
  F.receber(FIM); F.receber(evFolha('2026-12', '2027-01-07'));
  x.dados = JSON.parse(disco); // o que estava no disco na queda: antes de contar a folha como recebida
  F = x.nova();
  F.receber(evFolha('2026-12', '2027-01-07'));
  await semEspera();
  F.receber(evFolha('2026-12', '2027-01-07'));
  await semEspera();
  assert.equal(folha.ler(x.base).folhas.length, 2);
  assert.equal(x.avisos.length, 1);
}));

test('login vencido: um aviso só, mesmo com reinício e WhatsApp fora; volta a valer depois de uma leitura boa', () => comPasta(async (x) => {
  x.pronto = false;
  let F = x.nova();
  F.receber(LOGIN); F.receber(LOGIN);
  await semEspera();
  assert.deepEqual(x.avisos, []);
  x.dados = JSON.parse(JSON.stringify(x.dados)); x.pronto = true; F = x.nova();
  F.tique(); F.tique(); await semEspera(); F.receber(LOGIN); await semEspera();
  assert.deepEqual(x.avisos, [AVISO_LOGIN]);
  F.receber(FIM); F.receber(LOGIN); await semEspera();
  assert.equal(x.avisos.length, 2);
}));

test('leitor separado: a queda no meio não perde nem repete folha, e a Ponte grava cada uma uma vez', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('com-folhas'), ''); fs.writeFileSync(x.em('pedir'), 'folha'); fs.writeFileSync(x.em('morre-folha-10'), '');
  fs.writeFileSync(x.em('morre-ponte-2'), ''); // a Ponte também cai, ao gravar o segundo resultado
  const p = await x.ligar();
  const ponte = (url) => { const f = spawn(process.execPath, [path.join(__dirname, 'apoio-ponte-falsa.js'), x.base], { env: { ...process.env, LEITOR_URL: url, NODE_TEST_CONTEXT: '' }, stdio: 'ignore' }); x.filhos.push(f); return f; };
  const p1 = ponte(p.url);
  await p.morreu();
  const q = await x.ligar({ porta: p.porta });
  await ate(() => p1.exitCode !== null || p1.signalCode !== null, 'a Ponte caiu');
  ponte(q.url);
  await ate(() => folha.ler(x.base)?.folhas.length === 3, 'as três folhas no arquivo');
  await ate(async () => (await q.pedir('/resultados?desde=0')).resultados.some((r) => r.tipo === 'folhaFim'), 'fim da conferência');
  assert.deepEqual(x.celular().filter((l) => /^folha /.test(l)), ['folha 12', 'folha 11', 'folha 10'], 'nenhuma lida duas vezes');
  assert.deepEqual(folha.ler(x.base).folhas.map((f) => f.competencia), ['2026-10', '2026-11', '2026-12']);
  assert.ok(!fs.existsSync(x.em('mensagens.log')), 'a primeira carga não avisa');
  assert.ok(!/900|1000/.test(fs.readFileSync(x.em('leitor.log'), 'utf8').replace(/\d{6,}/g, '')), 'sem valores no log');
}));

test('painel: onde aparecem as leituras dos apps, a última conferência das folhas, o problema e "Ler agora"', () => {
  const { carregarApp, texto, doTipo } = require('./painel-dom-fixture');
  const { montarPainel } = require('./leitor-motor');
  const app = carregarApp('#casa'), base = montarPainel({ apps: {}, leituras: {}, feitos: {}, horarios: {} }, {}, () => CEDO);
  const ver = (f) => app.ctx.quadroAppsLojas({ ...base, folha: f }), botaoDe = (q) => doTipo(q, 'button').find((b) => /Ler agora/.test(b.textContent));
  const bom = ver({ em: CEDO, lendo: false, naFila: false, problema: null });
  assert.match(texto(bom), /Folhas de pagamento: conferidas/);
  assert.ok(botaoDe(bom));
  assert.match(texto(ver({ em: CEDO, problema: AVISO_LOGIN })), /O wiipo pediu login de novo/);
  assert.match(texto(ver({ em: 0, lendo: true })), /Folhas de pagamento: lendo agora/);
  assert.equal(botaoDe(ver(null)), undefined, 'sem a leitura das folhas, nada aparece');
  assert.equal(base.folha.proximoEm, Date.parse('2026-12-23T06:30:00-03:00'));
});
