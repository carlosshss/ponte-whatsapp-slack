'use strict';
// Testes dos lotes P2 (infraestrutura, compras, IA e proativo). Carregado por teste.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pastaTemporaria = (t, prefixo = 'ponte-p2-') => {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  t.after(() => fs.rmSync(p, { recursive: true, force: true }));
  return p;
};
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const adiado = () => { let ok, falha; const promessa = new Promise((a, b) => { ok = a; falha = b; }); return { promessa, ok, falha }; };

// ------------------------------------------------------------------ M12: limitador de tarefas pesadas
test('M12 limitador: respeita o limite do pool e libera na ordem de prioridade', async () => {
  const { criarLimitador } = require('./limitador');
  const l = criarLimitador({ limites: { ia: 1 } });
  const ordem = [];
  const porta = adiado();
  const primeira = l.executar('ia', async () => { ordem.push('a'); await porta.promessa; });
  const baixa = l.executar('ia', async () => { ordem.push('baixa'); }, { prioridade: 0 });
  const alta = l.executar('ia', async () => { ordem.push('alta'); }, { prioridade: 10 });
  const igual = l.executar('ia', async () => { ordem.push('igual'); }, { prioridade: 0 });
  await esperar(5);
  assert.deepEqual(ordem, ['a'], 'só uma tarefa roda por vez');
  assert.equal(l.estado().ia.esperando, 3);
  porta.ok();
  await Promise.all([primeira, baixa, alta, igual]);
  assert.deepEqual(ordem, ['a', 'alta', 'baixa', 'igual'], 'maior prioridade primeiro; empate por chegada');
  const e = l.estado().ia;
  assert.equal(e.ativos, 0);
  assert.equal(e.concluidos, 4);
});

test('M12 limitador: pools são independentes e a falha de uma tarefa libera a vaga', async () => {
  const { criarLimitador } = require('./limitador');
  const l = criarLimitador({ limites: { pesquisa: 1, ia: 1 } });
  const porta = adiado();
  const lenta = l.executar('pesquisa', () => porta.promessa);
  const rapida = await l.executar('ia', async () => 'ok');
  assert.equal(rapida, 'ok', 'a pesquisa lenta não bloqueia a conversa');
  const quebra = l.executar('ia', async () => { throw new Error('falhou'); });
  await assert.rejects(quebra, /falhou/);
  assert.equal(await l.executar('ia', async () => 'depois'), 'depois');
  assert.equal(l.estado().ia.falhas, 1);
  porta.ok();
  await lenta;
});

test('M12 limitador: pedido cancelado sai da fila sem rodar; fila cheia e espera longa falham com erro claro', async () => {
  const { criarLimitador } = require('./limitador');
  const l = criarLimitador({ limites: { ia: 1 }, tamanhoFila: 1, esperaMaximaMs: 40 });
  const porta = adiado();
  const ocupa = l.executar('ia', () => porta.promessa);
  const controle = new AbortController();
  let rodou = false;
  const cancelavel = l.executar('ia', async () => { rodou = true; }, { sinal: controle.signal });
  await assert.rejects(l.executar('ia', async () => {}), (e) => e.codigo === 'FILA_CHEIA' && e.transitorio === true);
  controle.abort();
  await assert.rejects(cancelavel, (e) => e.cancelado === true);
  assert.equal(l.estado().ia.esperando, 0);
  const esperaLonga = l.executar('ia', async () => { rodou = true; });
  await assert.rejects(esperaLonga, (e) => e.codigo === 'ESPERA_EXCEDIDA');
  porta.ok();
  await ocupa;
  assert.equal(rodou, false);
  await assert.rejects(l.executar('ia', async () => {}, { sinal: AbortSignal.abort() }), (e) => e.cancelado === true);
});

test('M12 limitador: classifica pesquisa, leitura de arquivo e conversa; limite vem do ambiente', () => {
  const { criarLimitador, classificarPergunta } = require('./limitador');
  assert.deepEqual(classificarPergunta({ ferramentas: 'WebSearch,WebFetch' }), { pool: 'pesquisa', prioridade: 0 });
  assert.deepEqual(classificarPergunta({ ferramentas: 'Read' }), { pool: 'leitura', prioridade: 5 });
  assert.deepEqual(classificarPergunta({ entrada: 'oi' }), { pool: 'ia', prioridade: 10 });
  assert.deepEqual(classificarPergunta(), { pool: 'ia', prioridade: 10 });
  const l = criarLimitador({ env: { PONTE_LIMITE_PESQUISA: '1', PONTE_LIMITE_IA: 'abc' } });
  l.executar('pesquisa', async () => {});
  l.executar('ia', async () => {});
  assert.equal(l.estado().pesquisa.limite, 1);
  assert.equal(l.estado().ia.limite, 3, 'valor inválido volta ao padrão');
});

// ------------------------------------------------------------------ M16: redação de segredos
test('M16 redigir: oculta tokens, senhas, chaves, CPF/CNPJ e cartões, sem estragar o resto', () => {
  const { redigir } = require('./redigir');
  assert.equal(redigir('Authorization: Bearer abcdef1234567890XYZ'), 'Authorization: Bearer [oculto]');
  assert.equal(redigir('senha=MinhaSenha123 ok'), 'senha=[oculto] ok');
  assert.equal(redigir('{"access_token":"abc.def-12345"}'), '{"access_token":"[oculto]"}');
  assert.equal(redigir('url?token=0123456789abcdef&x=1'), 'url?token=[oculto]&x=1');
  assert.equal(redigir('chave sk-abcdefghijklmnopqrstuv1234 usada'), 'chave [oculto] usada');
  assert.equal(redigir('xoxb-1234567890-abcdefghij'), '[oculto]');
  assert.equal(redigir('JWT eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcdEFGH'), 'JWT [oculto]');
  assert.equal(redigir('CPF 123.456.789-09 e CNPJ 12.345.678/0001-95'), 'CPF [cpf oculto] e CNPJ [cnpj oculto]');
  assert.equal(redigir('token do webhook ' + 'a1b2c3d4'.repeat(6)), 'token do webhook [oculto]');
  // cartão: só com dígito verificador válido e bandeira conhecida
  assert.equal(redigir('cartão 4111 1111 1111 1111 recusado'), 'cartão [cartão oculto] recusado');
  assert.equal(redigir('amex 378282246310005'), 'amex [cartão oculto]');
});

test('M16 redigir: não toca em telefone, carimbo de tempo, commit nem texto comum', () => {
  const { redigir } = require('./redigir');
  for (const t of [
    'mensagem de 5511999998888 entregue', 'em 1797258264404 ms', 'commit ec6678cfbf2364ac16ec1b76b48c0348c0d26091',
    'nenhum segredo aqui', 'valor R$ 1.234,56 em 12/12/2026', '4111 1111 1111 1112 não passa no dígito verificador',
  ]) assert.equal(redigir(t), t);
  assert.equal(redigir(null), '');
  assert.equal(redigir(undefined), '');
  assert.equal(redigir(42), '42');
});

// ------------------------------------------------------------------ M05: armazém JSON resiliente
test('M05 armazém JSON: grava com cópia válida e lê de volta', (t) => {
  const { lerJsonSeguro, gravarJsonSeguro } = require('./armazem-json');
  const arq = path.join(pastaTemporaria(t), 'dados.json');
  assert.deepEqual(lerJsonSeguro(arq, [], {}), { dados: [], origem: 'padrao', corrompido: false });
  assert.equal(gravarJsonSeguro(arq, [1]), null);
  assert.equal(gravarJsonSeguro(arq, [1, 2]), null);
  assert.deepEqual(lerJsonSeguro(arq, []).dados, [1, 2]);
  assert.deepEqual(JSON.parse(fs.readFileSync(arq + '.valido', 'utf8')), [1], 'a versão anterior fica guardada');
});

test('M05 armazém JSON: arquivo ilegível usa a cópia válida e nunca é sobrescrito sem ser preservado', (t) => {
  const { lerJsonSeguro, gravarJsonSeguro } = require('./armazem-json');
  const arq = path.join(pastaTemporaria(t), 'dados.json');
  const lista = (x) => Array.isArray(x);
  gravarJsonSeguro(arq, ['a'], { validar: lista });
  gravarJsonSeguro(arq, ['a', 'b'], { validar: lista });
  fs.writeFileSync(arq, '{"quebrado":');
  const lido = lerJsonSeguro(arq, [], { validar: lista });
  assert.deepEqual(lido, { dados: ['a'], origem: 'copia', corrompido: true });
  const preservado = gravarJsonSeguro(arq, ['a', 'b', 'c'], { validar: lista });
  assert.match(preservado, /^dados\.json\.corrompido-/);
  assert.equal(fs.readFileSync(path.join(path.dirname(arq), preservado), 'utf8'), '{"quebrado":');
  assert.deepEqual(lerJsonSeguro(arq, []).dados, ['a', 'b', 'c']);
});

test('M05 armazém JSON: dados inválidos são recusados antes de tocar no disco; sem cópia o padrão avisa a corrupção', (t) => {
  const { lerJsonSeguro, gravarJsonSeguro } = require('./armazem-json');
  const arq = path.join(pastaTemporaria(t), 'dados.json');
  const lista = (x) => Array.isArray(x);
  gravarJsonSeguro(arq, [1], { validar: lista });
  assert.throws(() => gravarJsonSeguro(arq, { nao: 'lista' }, { validar: lista }), /inválidos/);
  assert.deepEqual(lerJsonSeguro(arq, []).dados, [1]);
  assert.throws(() => gravarJsonSeguro(path.join(path.dirname(arq), 'sem', 'pasta.json'), [1]), /ENOENT/);
  fs.rmSync(arq + '.valido', { force: true });
  fs.writeFileSync(arq, 'lixo');
  assert.deepEqual(lerJsonSeguro(arq, ['padrao']), { dados: ['padrao'], origem: 'padrao', corrompido: true });
  // formato errado conta como ilegível
  fs.writeFileSync(arq, JSON.stringify({ nao: 'lista' }));
  assert.equal(lerJsonSeguro(arq, [], { validar: lista }).corrompido, true);
});

test('M05 agenda de contatos: arquivo corrompido não apaga os contatos antigos', (t) => {
  const { criarAgenda } = require('./agenda');
  const arq = path.join(pastaTemporaria(t), 'agenda.json');
  const logs = [];
  const a = criarAgenda({ arquivo: arq, log: (x) => logs.push(x) });
  a.importar([{ nome: 'Ana', numeros: ['5547999990001'] }]);
  a.importar([{ nome: 'Bia', numeros: ['5547999990002'] }]);
  fs.writeFileSync(arq, 'corrompido');
  const nova = criarAgenda({ arquivo: arq, log: (x) => logs.push(x) });
  assert.equal(nova.total(), 1, 'usa a última cópia válida (Ana) em vez de zerar');
  assert.ok(logs.some((l) => /ilegível/.test(l)));
  nova.importar([{ nome: 'Caio', numeros: ['5547999990003'] }]);
  assert.ok(fs.readdirSync(path.dirname(arq)).some((f) => f.startsWith('agenda.json.corrompido-')), 'o arquivo ruim foi preservado');
  assert.equal(criarAgenda({ arquivo: arq }).total(), 2);
});

// ------------------------------------------------------------------ M10/M21: agendador
test('M10 agendador: prioridade escolhe a vaga, a fila impede sobreposição e o histórico guarda a execução', async () => {
  const { criarAgendador } = require('./agendador');
  const estado = {};
  const ordem = [];
  const ag = criarAgendador({ estado, salvarEstado() {}, log() {}, agora: () => 1000 });
  const porta = adiado();
  ag.incluir('comum', { nome: 'Comum', intervalo: 1000, atraso: 0, fila: 'a', executar: async () => { ordem.push('comum'); } });
  ag.incluir('urgente', { nome: 'Urgente', intervalo: 1000, atraso: 0, fila: 'b', prioridade: 5, executar: async () => { ordem.push('urgente'); await porta.promessa; } });
  ag.incluir('mesma-fila', { nome: 'Mesma fila', intervalo: 1000, atraso: 0, fila: 'b', executar: async () => { ordem.push('mesma-fila'); } });
  ag.tique();
  await esperar(5);
  assert.deepEqual(ordem, ['urgente', 'comum'], 'urgente primeiro; "mesma-fila" espera a fila b liberar');
  porta.ok();
  await esperar(5);
  const lista = ag.listar();
  assert.equal(lista.find((r) => r.nome === 'Urgente').situacao, 'concluída');
  assert.equal(lista.find((r) => r.nome === 'Urgente').historico.length, 1);
  assert.equal(lista.find((r) => r.nome === 'Mesma fila').historico, undefined);
});

test('M10 agendador: o histórico guarda só as 10 últimas execuções; falha registra recuo e a seguinte recupera', async () => {
  const { criarAgendador } = require('./agendador');
  const estado = {};
  let t = 0, n = 0;
  const ag = criarAgendador({ estado, salvarEstado() {}, log() {}, agora: () => t });
  ag.incluir('x', { nome: 'X', intervalo: 100, atraso: 0, executar: async () => { n++; if (n === 2) throw new Error('quebrou'); } });
  const r = estado.rotinas.x;
  const ciclo = async () => { t += 100000; ag.tique(); await esperar(2); };
  await ciclo();
  await ciclo();
  assert.equal(r.situacao, 'falhou');
  assert.equal(r.falhas, 1);
  assert.deepEqual(r.historico.map((h) => h.situacao), ['concluída', 'falhou']);
  for (let i = 0; i < 10; i++) await ciclo();
  assert.equal(r.situacao, 'concluída');
  assert.equal(r.falhas, 0, 'uma execução boa zera as falhas');
  assert.equal(r.historico.length, 10);
  assert.ok(r.historico.every((h) => h.situacao === 'concluída'), 'a falha antiga saiu da janela');
});

test('M10 agendador: rotina que depende do WhatsApp espera sem consumir vaga e as demais seguem', async () => {
  const { criarAgendador } = require('./agendador');
  const estado = {};
  let waPronto = false;
  const rodou = [];
  const ag = criarAgendador({ estado, salvarEstado() {}, log() {}, agora: () => 5000 });
  ag.incluir('busca', { nome: 'Busca', intervalo: 1000, atraso: 0, disponivel: () => waPronto, executar: async () => { rodou.push('busca'); } });
  ag.incluir('banco', { nome: 'Banco', intervalo: 1000, atraso: 0, executar: async () => { rodou.push('banco'); } });
  ag.tique();
  await esperar(2);
  assert.deepEqual(rodou, ['banco'], 'o banco sincroniza sem WhatsApp');
  assert.equal(ag.listar().find((r) => r.nome === 'Busca').situacao, 'aguarda dependência');
  waPronto = true;
  ag.tique();
  await esperar(2);
  assert.deepEqual(rodou, ['banco', 'busca']);
});
