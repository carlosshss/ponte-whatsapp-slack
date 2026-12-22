'use strict';
// Água e refeições: barra de calorias, meta automática por déficit, gráficos por dia e a pergunta da refeição de sempre. Dados fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const M = require('./bemestar-meta');
const { refeicaoHabitual, refeicaoDe, semelhanca, palavras } = require('./bemestar-habitos');
const { criarBemEstar } = require('./bemestar');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');

const HOJE = new Date(2026, 11, 22, 12, 0); // terça-feira
const perfil = (extra = {}) => ({ peso: 82, altura: 178, nascimento: '1986-05-10', sexo: 'm', atividade: 'leve', ritmo: 'moderado', ...extra });

// ---------- a conta ----------
test('meta: Mifflin-St Jeor × atividade − déficit, arredondada para cima em 10 kcal, e a conta fecha', () => {
  const c = M.calcularMeta(perfil(), HOJE); // 40 anos: 820 + 1112,5 − 200 + 5 = 1737,5
  assert.equal(c.basal, 1738); assert.equal(c.gasto, 2390); assert.equal(c.meta, 1890); assert.equal(c.deficit, 500);
  assert.deepEqual(c.limites, []);
  assert.equal(c.gasto - c.deficit, c.meta);
  assert.equal(M.calcularMeta(perfil({ ritmo: 'leve' }), HOJE).deficit, 250);
  assert.equal(M.calcularMeta(perfil({ ritmo: undefined }), HOJE).ritmo, 'moderado', 'padrão moderado');
  const mulher = M.calcularMeta({ peso: 70, altura: 165, idade: 30, idadeEm: '2026-01-01', sexo: 'f', atividade: 'moderado' }, HOJE); // 700 + 1031,25 − 150 − 161
  assert.equal(mulher.basal, 1420); assert.equal(mulher.gasto, 2201);
  assert.match(M.textoDaConta(c), /1\.738 × 1,375.*2\.390 kcal de gasto − 500 de corte.*1\.890 kcal por dia.*não substitui nutricionista/);
});

test('meta: nunca abaixo do mínimo, nem do gasto em repouso, nem com corte acima de 25%, e avisa quando o limite atua', () => {
  for (const sexo of ['m', 'f']) for (const atividade of Object.keys(M.ATIVIDADES)) for (const ritmo of ['leve', 'moderado'])
    for (const peso of [50, 60, 75, 95, 140]) for (const altura of [150, 160, 180]) for (const idade of [18, 40, 75, 95]) {
      const c = M.calcularMeta({ peso, altura, idade, idadeEm: '2026-12-22', sexo, atividade, ritmo }, HOJE);
      if (!c.ok) { assert.equal(c.motivo, 'imc'); assert.ok(peso / (altura / 100) ** 2 < 18.5); continue; }
      assert.ok(c.meta >= (sexo === 'm' ? 1500 : 1200) && c.meta >= c.basal && c.deficit <= c.gasto * 0.25, JSON.stringify(c));
      if (c.deficitPedido - c.deficit > 10) assert.ok(c.limites.length, 'limite calado: ' + JSON.stringify(c));
    }
  assert.match(M.calcularMeta({ peso: 50, altura: 150, idade: 70, sexo: 'f', atividade: 'parado' }, HOJE).limites.join(' '), /mínimo seguro de 1\.200/);
  assert.match(M.calcularMeta({ peso: 95, altura: 180, idade: 40, sexo: 'm', atividade: 'parado' }, HOJE).limites.join(' '), /gasto em repouso/);
});

test('meta: menor de 18 e IMC abaixo de 18,5 não recebem déficit; faltando dado, diz qual', () => {
  const jovem = M.calcularMeta(perfil({ nascimento: '2008-12-23' }), HOJE); // faz 18 amanhã
  assert.equal(jovem.ok, false); assert.equal(jovem.motivo, 'idade'); assert.equal(jovem.meta, undefined);
  assert.equal(M.calcularMeta(perfil({ nascimento: '2008-12-22' }), HOJE).ok, true, 'faz 18 hoje');
  assert.equal(M.calcularMeta({ idade: 15 }, HOJE).motivo, 'idade');
  const magro = M.calcularMeta(perfil({ peso: 55 }), HOJE);
  assert.equal(magro.motivo, 'imc'); assert.equal(magro.meta, undefined); assert.match(magro.texto, /nutricionista/);
  const falta = M.calcularMeta({ peso: 82 }, HOJE);
  assert.deepEqual(falta.faltam, ['altura', 'idade', 'sexo', 'atividade']); assert.match(falta.texto, /altura, idade, sexo, nível de atividade/);
});

test('meta: valida cada campo; idade informada envelhece com o tempo', () => {
  const j = (x, atual) => M.juntarPerfil(atual, x, HOJE);
  assert.equal(j({ peso: '82,5' }).perfil.peso, 82.5); assert.equal(j({ altura: '1,78' }).perfil.altura, 178);
  assert.equal(j({ nascimento: '10/05/1986' }).perfil.nascimento, '1986-05-10');
  for (const ruim of [{ peso: '5' }, { peso: '<b>' }, { peso: { a: 1 } }, { altura: 900 }, { nascimento: '31/02/1990' }, { nascimento: '10/05/2030' }, { nascimento: '0' }, { sexo: 'x' }, { sexo: 'toString' }, { atividade: 'constructor' }, { ritmo: 'extremo' }, { ritmo: ['leve'] }]) assert.equal(j(ruim).ok, false, JSON.stringify(ruim));
  assert.equal(j(null).ok, false);
  const p = j({ nascimento: '40' }).perfil;
  assert.equal(M.idadeDe(p, '2026-12-22'), 40); assert.equal(M.idadeDe(p, '2028-12-22'), 42);
  assert.equal(M.juntarPerfil(p, { nascimento: '42' }, new Date(2029, 5, 1)).perfil.idadeEm, '2026-12-22', 'mandar a mesma idade não recomeça a contagem');
  assert.equal('peso' in j({ peso: '' }, { peso: 80 }).perfil, false, 'campo vazio apaga');
});

test('meta: mudar o peso recalcula só a automática; a digitada e a desligada ficam; faltando dado nada muda', () => {
  const auto = { metaKcal: 0, perfil: perfil() };
  M.ligarAutomatica(auto, HOJE); assert.equal(auto.metaKcal, 1890);
  M.guardarPerfil(auto, { peso: 78 }, HOJE); assert.equal(auto.metaKcal, 1840);
  M.guardarPerfil(auto, { altura: '' }, HOJE); assert.equal(auto.metaKcal, 1840, 'incompleto: fica como está');
  M.guardarPerfil(auto, { altura: 200, peso: 60 }, HOJE); assert.equal(auto.metaKcal, 0, 'IMC baixo: a meta com corte não continua valendo');
  const manual = { metaKcal: 2000, perfil: perfil() }; // meta antiga, de antes deste recurso
  M.guardarPerfil(manual, { peso: 60 }, HOJE); assert.equal(manual.metaKcal, 2000);
  const nada = { metaKcal: 0 };
  M.guardarPerfil(nada, perfil(), HOJE); assert.equal(nada.metaKcal, 0);
  const falta = { metaKcal: 1700 };
  assert.equal(M.ligarAutomatica(falta, HOJE).ok, true); assert.equal(falta.metaKcal, 1700);
});

// ---------- refeições de sempre ----------
const ref = (dia, hora, desc, kcal = 600, extra = {}) => ({ id: 1, dia, hora, desc, kcal, itens: [{ nome: desc, kcal, p: 1, c: 1, g: 1 }], p: 1, c: 1, g: 1, ...extra });

test('hábito: reconhece a refeição pelo texto ou horário e compara pratos sem acento, plural e quantidade', () => {
  assert.equal(refeicaoDe(ref('2026-12-01', '07:50', 'pão')), 'cafe'); assert.equal(refeicaoDe(ref('2026-12-01', '12:50', 'arroz')), 'almoco');
  assert.equal(refeicaoDe(ref('2026-12-01', '20:10', 'sopa')), 'janta'); assert.equal(refeicaoDe(ref('2026-12-01', '16:30', 'bolo')), null);
  assert.equal(refeicaoDe(ref('2026-12-01', '22:00', 'no almoço comi lasanha')), 'almoco');
  assert.equal(semelhanca(palavras('Comi 2 ovos mexidos e 1 pão'), palavras('ovo mexido com pães')), 1);
  assert.ok(semelhanca(palavras('arroz, feijão e bife'), palavras('arroz feijao bife e salada')) >= 0.6);
  assert.ok(semelhanca(palavras('arroz, feijão e frango'), palavras('arroz, feijão e bife')) < 0.6);
});

test('hábito: exige 3 dias e maioria, em 28 dias; usa mediana de horário e de calorias', () => {
  const tres = [ref('2026-12-17', '12:20', 'arroz, feijão e frango', 600), ref('2026-12-18', '12:40', 'frango com arroz e feijão', 700), ref('2026-12-21', '12:50', 'arroz feijao e frango', 650)];
  const h = refeicaoHabitual(tres, '2026-12-22', 'almoco');
  assert.equal(h.kcal, 650); assert.equal(h.hora, '12:40'); assert.equal(h.vezes, 3); assert.equal(h.itens.length, 1);
  assert.equal(refeicaoHabitual(tres.slice(1), '2026-12-22', 'almoco'), null, 'duas vezes não basta');
  assert.equal(refeicaoHabitual(tres, '2026-12-22', 'janta'), null);
  assert.equal(refeicaoHabitual(tres.map((r) => ({ ...r, dia: '2026-12-21' })), '2026-12-22', 'almoco'), null, 'três registros no mesmo dia são um dia');
  const outros = ['2026-12-14', '2026-12-15', '2026-12-16'].map((d, i) => ref(d, '12:30', ['pizza', 'lasanha', 'sushi'][i]));
  assert.equal(refeicaoHabitual([...tres, ...outros], '2026-12-22', 'almoco'), null, 'metade não é maioria');
  assert.equal(refeicaoHabitual(tres.map((r) => ({ ...r, dia: r.dia.replace('2026-12', '2026-10') })), '2026-12-22', 'almoco'), null, 'fora de 4 semanas');
  assert.equal(refeicaoHabitual(tres.map((r) => ({ ...r, desc: 'almoço ' + r.desc, hora: '' })), '2026-12-22', 'almoco').hora, '12:30', 'sem horário, o padrão');
  assert.equal(refeicaoHabitual(tres, '2026-12-26', 'almoco'), null, 'dias úteis não valem para o fim de semana');
  assert.equal(refeicaoHabitual(null, '2026-12-22', 'almoco'), null);
});

test('hábito: o dia da semana vem antes; e não pergunta quando naquele dia ele come outra coisa', () => {
  const uteis = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-21'].map((d) => ref(d, '19:30', 'sopa de legumes'));
  const sextas = ['2026-11-27', '2026-12-04', '2026-12-11'].map((d) => ref(d, '20:30', 'pizza de calabresa', 900));
  assert.match(refeicaoHabitual([...uteis, ...sextas], '2026-12-18', 'janta').desc, /pizza/);
  assert.match(refeicaoHabitual([...uteis, ...sextas], '2026-12-22', 'janta').desc, /sopa/);
  assert.equal(refeicaoHabitual([...uteis, ...sextas.slice(1)], '2026-12-18', 'janta'), null);
});

// ---------- a pergunta ----------
const historico = () => ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21'].map((d, i) => ref(d, '12:30', 'arroz, feijão e frango', 650, { id: i + 1 }));
function montar(extra = {}) {
  const c = { relogio: new Date(2026, 11, 22, 12, 30), enquetes: [], gravacoes: 0, ia: [], enviados: [], logs: [], silencio: false, pode: true, proximoId: () => 'E' + c.enquetes.length, ...extra };
  c.estado = extra.estado || { bemestar: { seq: 4, refeicoes: historico(), agua: { ativo: false, de: 9, ate: 21, cadaMin: 120, ultimo: 0, metaMl: 2000, copos: [] } } };
  c.ligar = () => { c.b = criarBemEstar({ estado: c.estado, salvarEstado: () => { c.gravacoes++; }, log: (x) => c.logs.push(x), agora: () => new Date(c.relogio), silencio: () => c.silencio, podePerguntar: () => c.pode,
    enviar: async (x) => { c.enviados.push(x); }, perguntar: async (t, o) => { c.enquetes.push([t, o]); return c.proximoId(); },
    claude: async (_m, e) => { c.ia.push(e); return '{"itens":[{"nome":"Lasanha","porcao":"1 fatia","kcal":500,"p":1,"c":1,"g":1}]}'; } }); };
  c.reiniciar = () => { c.estado = JSON.parse(JSON.stringify(c.estado)); c.ligar(); };
  c.hoje = () => c.estado.bemestar.refeicoes.filter((r) => r.dia === '2026-12-22');
  c.ligar();
  return c;
}

test('pergunta: sai uma vez no horário habitual, sobrevive a reinício e só quando ainda não anotou', async () => {
  const c = montar();
  c.relogio = new Date(2026, 11, 22, 12, 29); await c.b.tique(); assert.equal(c.enquetes.length, 0, 'antes da hora');
  c.relogio = new Date(2026, 11, 22, 12, 30); await c.b.tique();
  assert.equal(c.enquetes.length, 1);
  assert.match(c.enquetes[0][0], /Almoço.*arroz, feijão e frango.*650 kcal/); assert.deepEqual(c.enquetes[0][1], ['Comi isso', 'Outra coisa', 'Não comi']);
  await c.b.tique(); c.reiniciar(); await c.b.tique(); assert.equal(c.enquetes.length, 1, 'uma vez só');
  const ja = montar(); ja.estado.bemestar.refeicoes.push(ref('2026-12-22', '12:10', 'pastel')); await ja.b.tique(); assert.equal(ja.enquetes.length, 0);
  const tarde = montar({ relogio: new Date(2026, 11, 22, 15, 30) }); await tarde.b.tique(); assert.equal(tarde.enquetes.length, 0, 'passou da janela');
  const sem = montar({ estado: { bemestar: {} } }); sem.estado.bemestar.agua.ativo = false; await sem.b.tique(); assert.equal(sem.enquetes.length, 0, 'sem padrão não pergunta');
});

test('pergunta: respeita silêncio, tipo desligado e canal fora do ar, e pergunta depois se ainda der tempo', async () => {
  const c = montar({ silencio: true });
  await c.b.tique(); c.silencio = false; c.pode = false; await c.b.tique();
  assert.equal(c.enquetes.length, 0); assert.deepEqual(c.estado.bemestar.perguntas, []);
  c.pode = true; const id = c.proximoId; c.proximoId = () => null; await c.b.tique();
  assert.deepEqual(c.estado.bemestar.perguntas, [], 'não saiu: não conta como perguntada');
  c.proximoId = id; await c.b.tique(); assert.equal(c.estado.bemestar.perguntas.length, 1);
  const semCanal = criarBemEstar({ estado: { bemestar: { refeicoes: historico(), agua: { ativo: false, copos: [] } } }, salvarEstado() {}, claude: null, enviar: null, agora: () => new Date(2026, 11, 22, 12, 30) });
  await semCanal.tique();
});

test('pergunta: água com erro não segura a refeição', async () => {
  const c = montar(); Object.assign(c.estado.bemestar.agua, { ativo: true });
  c.b = criarBemEstar({ estado: c.estado, salvarEstado() {}, agora: () => new Date(c.relogio), claude: null, enviar: async () => { throw new Error('caiu'); }, perguntar: async (...a) => { c.enquetes.push(a); return 'E1'; } });
  await assert.rejects(c.b.tique(), /caiu/); assert.equal(c.enquetes.length, 1);
});

test('"Comi isso" registra as calorias de sempre uma vez só, mesmo com toque repetido e reinício', async () => {
  const c = montar(); await c.b.tique(); c.reiniciar();
  assert.match(c.b.tocar('Comi isso', 'E1'), /Anotado: Almoço, 650 kcal/);
  assert.equal(c.hoje().length, 1); assert.equal(c.hoje()[0].kcal, 650); assert.equal(c.hoje()[0].hora, '12:30');
  assert.match(c.b.tocar('Comi isso', 'E1'), /já está anotado, não somei de novo/); c.reiniciar(); c.b.tocar('Comi isso', 'E1'); c.b.tocar('Outra coisa', 'E1'); c.b.tocar('Não comi', 'E1');
  assert.equal(c.hoje().length, 1); assert.equal(c.ia.length, 0, 'sem IA'); assert.equal(c.b.respostaEsperada('lasanha'), null);
  assert.equal(c.b.tocar('Bebi 250 ml', 'X'), undefined, 'enquete de outro assunto segue o caminho dela'); assert.equal(c.b.tocar('Outra coisa', 'X'), undefined);
});

test('"Comi isso" depois de já ter escrito o almoço não soma de novo; pergunta vencida avisa', async () => {
  const c = montar(); await c.b.tique();
  await c.b.registrarTexto('pastel'); assert.equal(c.hoje().length, 1);
  assert.match(c.b.tocar('Comi isso', 'E1'), /já anotou essa refeição de hoje/); assert.equal(c.hoje().length, 1);
  assert.match(c.b.tocar('Comi isso', 'VELHA'), /já venceu/); assert.equal(c.hoje().length, 1);
});

test('se cair entre mandar a enquete e guardar o código, o toque ainda vale e nada repete', async () => {
  const c = montar(); c.proximoId = () => { throw new Error('conexão caiu'); };
  await assert.rejects(c.b.tique()); c.reiniciar(); await c.b.tique(); assert.equal(c.enquetes.length, 1);
  assert.match(c.b.tocar('Comi isso', 'QUALQUER'), /Anotado/); c.b.tocar('Comi isso', 'QUALQUER'); assert.equal(c.hoje().length, 1);
});

test('"Não comi" não registra nem pergunta de novo', async () => {
  const c = montar(); await c.b.tique();
  assert.match(c.b.tocar('Não comi', 'E1'), /não anotei nada/); c.reiniciar(); await c.b.tique();
  assert.equal(c.hoje().length, 0); assert.equal(c.enquetes.length, 1);
});

test('"Outra coisa" espera o texto, sobrevive a reinício e registra uma vez pelo caminho de sempre', async () => {
  const c = montar(); await c.b.tique();
  assert.match(c.b.tocar('Outra coisa', 'E1'), /O que você comeu/); c.reiniciar();
  for (const t of ['saldo', 'quanto gastei hoje?', 'me lembra de pagar a luz', 'https://exemplo.example', 'meu peso 82', 'ok']) assert.equal(c.b.respostaEsperada(t), null, t);
  assert.deepEqual(c.b.respostaEsperada('lasanha e salada'), { registrar: true });
  const p1 = c.b.registrarTexto('lasanha e salada');
  assert.equal(c.b.respostaEsperada('lasanha e salada'), null, 'a segunda mensagem não responde de novo'); assert.match(c.b.tocar('Comi isso', 'E1'), /Já estou anotando/);
  assert.match(await p1, /500 kcal/);
  assert.equal(c.hoje().length, 1); assert.equal(c.hoje()[0].ref, 'almoco'); assert.equal(c.b.respostaEsperada('mais lasanha'), null);
  assert.match(c.b.tocar('Comi isso', 'E1'), /não somei de novo/); assert.equal(c.hoje().length, 1);
});

test('"Outra coisa": falha da IA mantém a pergunta aberta; "não comi" e o prazo encerram', async () => {
  const c = montar(); await c.b.tique(); c.b.tocar('Outra coisa', 'E1');
  const b = criarBemEstar({ estado: c.estado, salvarEstado() {}, agora: () => new Date(c.relogio), enviar: null, claude: async () => { throw new Error('limite'); } });
  await assert.rejects(b.registrarTexto('lasanha')); assert.deepEqual(b.respostaEsperada('lasanha'), { registrar: true });
  c.relogio = new Date(2026, 11, 22, 13, 31); assert.equal(c.b.respostaEsperada('lasanha'), null, 'uma hora depois não vale mais');
  c.b.tocar('Outra coisa', 'E1'); assert.match(c.b.respostaEsperada('não comi nada').texto, /não anotei/); assert.equal(c.b.respostaEsperada('lasanha'), null); assert.equal(c.hoje().length, 0);
});

test('WhatsApp: peso, altura, idade e meta automática; "meta calorias 2000" e "desligar" seguem; nada pessoal no log', async () => {
  const c = montar(), B = c.estado.bemestar, cmd = (x) => c.b.comando(x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), x);
  assert.match(await cmd('meta calorias 2000'), /Meta diária: 2000 kcal/); assert.equal(B.metaModo, 'manual');
  assert.match(await cmd('meu peso 82'), /Sua meta digitada não mudou.*meta calorias automática/); assert.equal(B.metaKcal, 2000);
  assert.match(await cmd('meta calorias automática'), /Falta: \*minha altura 178\*/); assert.equal(B.metaKcal, 2000, 'faltando dado, fica como está');
  for (const x of ['minha altura 1,78', 'minha idade 40', 'sexo masculino']) await cmd(x);
  assert.equal(B.metaKcal, 2000);
  assert.match(await cmd('atividade leve'), /1\.890 kcal por dia/); assert.equal(B.metaKcal, 1890);
  assert.match(await cmd('meu peso 78 kg'), /1\.840/); assert.equal(B.metaKcal, 1840);
  assert.match(await cmd('déficit leve'), /2\.090/);
  assert.match(await cmd('meta calorias desligar'), /desligada/); await cmd('meu peso 80'); assert.equal(B.metaKcal, 0);
  assert.equal(await cmd('peso do carro 82'), null);
  const { permitido } = require('./catalogo-comandos');
  for (const x of ['meu peso 82,5', 'minha altura 178', 'minha idade 40', 'sexo feminino', 'atividade moderada', 'déficit leve', 'meta calorias automática']) assert.equal(permitido(x), 'livre', x);
  assert.deepEqual(c.logs, []);
});

test('avisos: o tipo "refeicoes" existe, desliga pelo WhatsApp e bloqueia a pergunta', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-ref-'));
  try {
    const estado = {}, a = require('./avisos').criarAvisos({ base, estado, salvarEstado() {}, log() {}, destino: () => null, fallback: async () => {} });
    assert.ok(require('./avisos').TIPOS.refeicoes);
    assert.match(await a.comando('desligar aviso refeicoes'), /Desligado: refeicoes/); assert.equal(estado.avisos.tipos.refeicoes, false);
    assert.equal(a.podePerguntar('refeicoes'), false); assert.equal(await a.pergunta('x', ['a', 'b'], 'refeicoes'), null);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('ponte: o toque da refeição é tratado pelo código da enquete antes da IA, e o peso antes do pedido livre', () => {
  const fonte = fs.readFileSync(path.join(__dirname, 'ponte.js'), 'utf8');
  const voto = fonte.slice(fonte.indexOf('aoVotar: async (opcao, idEnquete, quem, info)'), fonte.indexOf('return agente.toqueLivre('));
  assert.ok(voto.includes('bemestar.tocar(opcao, idEnquete)'));
  const texto1 = fonte.slice(fonte.indexOf('async function receberAviso(msg'), fonte.indexOf('async function receberAvisoComLog'));
  assert.ok(texto1.indexOf('comandoMeta(texto)') > 0 && texto1.indexOf('comandoMeta(texto)') < texto1.indexOf('agente.pedidoLivre(texto, responderPedido'));
  assert.equal(texto1.split('refeicaoEsperada(); if').length - 1, 2, 'nos dois caminhos do texto');
});

// ---------- painel ----------
test('resumo do painel: 14 dias, dia sem registro é null e nunca zero', () => {
  const B = { refeicoes: [ref('2026-12-20', '12:00', 'arroz', 700), ref('2026-12-20', '20:00', 'sopa', 300), ref('2026-12-22', '08:00', 'pão', 200)], agua: { metaMl: 2000, copos: [{ dia: '2026-12-21', ml: 250 }, { dia: '2026-12-21', ml: 250 }] }, metaKcal: 1900 };
  const r = M.resumoPainel(B, HOJE);
  assert.equal(r.dias.length, 14); assert.deepEqual(r.dias.slice(-3), [{ dia: '2026-12-20', kcal: 1000, aguaMl: null }, { dia: '2026-12-21', kcal: null, aguaMl: 500 }, { dia: '2026-12-22', kcal: 200, aguaMl: null }]);
  assert.equal(r.dias[0].dia, '2026-12-09'); assert.equal(r.kcal, 200); assert.equal(r.refeicoes, 1); assert.equal(r.aguaMl, 0); assert.equal(r.metaModo, 'manual'); assert.equal(r.lista[0].nome, 'pão');
  const vazio = M.resumoPainel(undefined, HOJE); assert.equal(vazio.metaModo, ''); assert.equal(vazio.conta, null); assert.ok(vazio.dias.every((d) => d.kcal === null));
});

test('POST /api/bemestar: exige sessão e CSRF, valida no servidor e não põe dado pessoal no log', async (t) => {
  const { criarPainel, hashSenha } = require('./painel');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-bem-')), logs = [], estado = { bemestar: { metaKcal: 1700 } };
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-ficticia')));
  let gravou = 0;
  const srv = criarPainel({ base, estado, salvarEstado: () => { gravou++; }, log: (x) => logs.push(x), opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, porta: 0 }).iniciar();
  t.after(() => { srv.close(); fs.rmSync(base, { recursive: true, force: true }); });
  await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)));
  const url = 'http://127.0.0.1:' + srv.address().port, manda = async (corpo, h = {}, rota = '/api/bemestar') => { const r = await fetch(url + rota, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) }); return { status: r.status, cookie: r.headers.get('set-cookie'), j: await r.json() }; };
  assert.equal((await manda({ acao: 'desligar' })).status, 401);
  const cookie = (await manda({ senha: 'senha-ficticia' }, {}, '/api/login')).cookie.split(';')[0];
  const { csrf } = await (await fetch(url + '/api/sessao', { headers: { cookie } })).json(), h = { cookie, 'x-csrf': csrf };
  assert.equal((await manda({ acao: 'desligar' }, { cookie })).status, 403); assert.equal(estado.bemestar.metaKcal, 1700);
  const antes = gravou, dados = { peso: '82,5', altura: '178', nascimento: '10/05/1986', sexo: 'm', atividade: 'leve', ritmo: 'moderado' };
  const previa = await manda({ acao: 'calcular', perfil: dados }, h);
  assert.equal(previa.status, 200); assert.equal(previa.j.conta.ok, true); assert.equal(estado.bemestar.perfil, undefined, 'calcular não grava'); assert.equal(gravou, antes);
  const auto = await manda({ acao: 'automatica', perfil: dados }, h);
  assert.equal(auto.status, 200); assert.equal(estado.bemestar.metaModo, 'auto'); assert.equal(auto.j.bemEstar.metaKcal, estado.bemestar.metaKcal); assert.equal(gravou, antes + 1);
  for (const ruim of [{}, { acao: 'x' }, { acao: 'manual', kcal: '50' }, { acao: 'manual', kcal: { a: 1 } }, { acao: 'automatica', perfil: { peso: 9999 } }, { acao: 'automatica', perfil: 'x' }]) assert.equal((await manda(ruim, h)).status, 400, JSON.stringify(ruim));
  assert.equal((await manda({ acao: 'manual', kcal: '2.000' }, h)).status, 200); assert.equal(estado.bemestar.metaKcal, 2000);
  assert.equal((await manda({ acao: 'desligar' }, h)).status, 200); assert.equal(estado.bemestar.metaKcal, 0);
  assert.doesNotMatch(logs.join('\n'), /82|178|1986|2\.?000|sexo/);
});

const resumo = (extra = {}) => ({ aguaMl: 500, metaAguaMl: 2000, refeicoes: 1, kcal: 328, metaKcal: 1900, metaModo: 'auto', lista: [{ id: 1, hora: '08:05', nome: 'pão com ovo', kcal: 328 }],
  dias: M.resumoPainel({ refeicoes: [ref('2026-12-18', '12:00', 'a', 700), ref('2026-12-19', '12:00', 'a', 900), ref('2026-12-22', '08:05', 'b', 328)], agua: { copos: [{ dia: '2026-12-22', ml: 500 }] } }, HOJE).dias,
  perfil: { peso: 82.5, altura: 178, nascimento: '1986-05-10', idade: 40, sexo: 'm', atividade: 'leve', ritmo: 'moderado' }, conta: { ok: true, texto: 'Conta fictícia.' }, ...extra });
const telaHoje = (b) => { const app = carregarApp('#hoje'); app.ctx.document.createElementNS = (_, t) => app.ctx.document.createElement(t); return { app, tela: app.ctx.abaHoje({ hoje: [], dia: {}, compromissos: [], totais: {}, bemEstar: b }, '', '') }; };
const abrir = (b) => { const { app, tela } = telaHoje(b); clicar(doTipo(tela, 'button').find((x) => x.attrs['data-foco'] === 'hoje-agua')); return { app, janela: comClasse(app.ctx.document.body, 'janela-detalhe')[0] }; };

test('Hoje: Refeições vira barra de calorias com a quantidade; sem meta, sem barra; nada de "Registre pelo WhatsApp"', () => {
  const bloco = (b) => comClasse(telaHoje(b).tela, 'block').find((x) => x.attrs.id === 'agua');
  const com = bloco(resumo());
  assert.match(texto(com), /328 de 1\.900 kcal \| 1 refeição/); assert.equal(comClasse(com, 'track').length, 2); assert.doesNotMatch(texto(com), /Registre pelo WhatsApp|almocei/);
  assert.match(comClasse(com, 'fill')[1].attrs.style, /17%/);
  const sem = bloco(resumo({ metaKcal: 0, metaModo: '', refeicoes: 2 }));
  assert.match(texto(sem), /328 kcal \| 2 refeições/); assert.equal(comClasse(sem, 'track').length, 1);
  assert.equal(comClasse(bloco(resumo({ kcal: 2100 })), 'passou').length, 1);
  assert.match(texto(bloco(null)), /Não disponível.*Não disponível/s);
});

test('janela: refeições do dia, dois gráficos com lacuna (nunca zero), meta e a conta', () => {
  const { janela } = abrir(resumo()), txt = texto(janela);
  assert.match(txt, /Água hoje/); assert.match(txt, /faltam 1\.572 kcal/); assert.match(txt, /08:05.*pão com ovo.*328 kcal/i); assert.match(txt, /Minha meta.*Automática: 1\.900 kcal/s); assert.match(txt, /Conta fictícia/);
  const graficos = doTipo(janela, 'svg'); assert.equal(graficos.length, 2);
  assert.match(graficos[0].attrs['aria-label'], /Calorias por dia, últimos 14 dias\. 3 dias com registro; meta de 1\.900 kcal/);
  assert.equal(doTipo(graficos[0], 'circle').length, 3, 'ponto só onde há registro'); assert.equal(doTipo(graficos[0], 'polyline').length, 1, 'a linha não atravessa a lacuna');
  assert.equal(doTipo(graficos[0], 'line').filter((l) => l.attrs.class === 'meta').length, 1);
  assert.equal((texto(doTipo(janela, 'table')[0]).match(/sem registro/g) || []).length, 11); assert.doesNotMatch(txt, /null|undefined|NaN|—/);
});

test('janela sem meta e sem histórico: diz que não há registro, não desenha gráfico nem inventa zero', () => {
  const { janela } = abrir({ ...M.resumoPainel({ agua: { metaMl: 2000 } }, HOJE) }), txt = texto(janela);
  assert.equal(doTipo(janela, 'svg').length, 0); assert.equal((txt.match(/Nada registrado nos últimos 14 dias/g) || []).length, 2);
  assert.match(txt, /Você está sem meta de calorias/); assert.match(txt, /Preencha os dados/); assert.doesNotMatch(txt, /Desligar a meta/);
});

test('janela: salvar a meta manda ao servidor e redesenha com os números novos', async () => {
  const { app, janela } = abrir(resumo()); const pedidos = [];
  app.ctx.fetch = async (rota, o) => { if (o.body) pedidos.push([rota, JSON.parse(o.body), o.headers['x-csrf']]); return { ok: true, status: 200, json: async () => ({ ok: true, texto: 'Feito.', bemEstar: resumo({ metaKcal: 2100, metaModo: 'manual' }) }) }; };
  app.definir("csrf = 'c1'; carregar = async () => {}");
  const kcal = doTipo(janela, 'input').find((x) => x.attrs['data-foco'] === 'meta-kcal'); kcal.value = '2100';
  const form = doTipo(janela, 'form').find((f) => f.className === 'meta-digitada');
  for (const f of form.listeners.submit) f({ preventDefault() {} });
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  assert.deepEqual(pedidos, [['/api/bemestar', { acao: 'manual', kcal: '2100' }, 'c1']]);
  assert.match(texto(janela), /Digitada por você: 2\.100 kcal/);
});

test('o arquivo novo do painel está registrado, abaixo de 900 linhas e sem nome global repetido', () => {
  const { arquivosAppWeb } = require('./painel-web-fonte'), nomes = new Map(), nomesDe = (s) => [...s.matchAll(/^(?:async )?(?:function|const|let|class)\s+([\w$]+)/gm)].map((m) => m[1]);
  assert.ok(arquivosAppWeb().includes('app-bemestar.js'));
  for (const arq of arquivosAppWeb()) {
    const s = fs.readFileSync(path.join(__dirname, 'painel-web', arq), 'utf8');
    assert.ok(s.split('\n').length < 900, arq);
    for (const n of nomesDe(s)) { assert.ok(!nomes.has(n) || nomes.get(n) === arq, n + ' em ' + nomes.get(n) + ' e ' + arq); nomes.set(n, arq); }
  }
});
