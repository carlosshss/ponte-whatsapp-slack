'use strict';
// R25b — planejador de consultas, perguntas complementares e rotas de modelo, pelo agente de
// produção (pedidoLivre). A IA é falsa e só "sabe" o que estiver no prompt; as fontes registram as
// opções que receberam (período, atualizar), então o teste vê o que foi REALMENTE consultado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const PC = require('./planejador-consultas');
const H = require('./hora-sp');

const AGORA = Date.parse('2026-12-16T12:00:00Z'); // quarta, 09:00 em SP

test('R25b planejador por regras: consulta, explicação, ação e complemento', () => {
  const p = (t, o = {}) => PC.planejarPorRegras(t, { agora: AGORA, ...o });
  const agenda = { tipo: 'consultar', fontes: ['agenda'], periodo: null };
  assert.equal(p('manda mensagem pro João dizendo que a conta chegou').tipo, 'outro', 'ação com palavra de fonte não vira consulta');
  assert.equal(p('me lembra de pagar a luz amanhã').tipo, 'outro');
  assert.deepEqual(p('quanto gastei com mercado mês passado?').fontes, ['gastos']);
  assert.equal(p('quanto gastei com mercado mês passado?').periodo.de, '2026-11-01');
  assert.deepEqual(p('já paguei a luz?').fontes, ['contas'], 'pergunta sobre ação continua consulta');
  assert.equal(p('oi, tudo bem?').tipo, 'outro');
  const amanha = p('e amanhã?', { anterior: agenda, temAnterior: true });
  assert.equal(amanha.tipo, 'consultar', 'antes ia para o explicativo e repetia o dado de hoje');
  assert.deepEqual(amanha.fontes, ['agenda']); assert.equal(amanha.periodo.de, '2026-12-17'); assert.ok(amanha.herdado);
  const atualiza = p('atualiza', { anterior: { tipo: 'consultar', fontes: ['financas'] }, temAnterior: true });
  assert.equal(atualiza.tipo, 'consultar'); assert.equal(atualiza.atualizar, true); assert.deepEqual(atualiza.fontes, ['financas']);
  assert.deepEqual(p('e as contas?', { anterior: agenda, temAnterior: true }).fontes, ['contas'], 'troca de assunto troca a fonte');
  assert.equal(p('por quê?', { anterior: agenda, temAnterior: true }).tipo, 'explicar');
  assert.equal(p('e a segunda?', { anterior: agenda, temAnterior: true }).tipo, 'explicar', '"a segunda" é item da lista, não segunda-feira');
});

test('R25b planejador: IA só quando as regras não têm confiança, validada contra o catálogo', async () => {
  let chamadas = 0;
  const ia = async (entrada, sistema) => { chamadas++; assert.match(sistema, /planejador de consultas/); assert.match(entrada, /PEDIDO ATUAL: gastos com mercado/); return '{"tipo":"consultar","fontes":["gastos","inexistente"],"periodo":"mês passado","atualizar":false,"motivo":"quer ver gastos"}'; };
  const claro = await PC.planejar('quanto gastei esse mês?', { agora: AGORA, ia });
  assert.equal(chamadas, 0, 'pergunta clara não gasta IA'); assert.equal(claro.via, 'regras');
  const v = await PC.planejar('gastos com mercado', { agora: AGORA, ia });
  assert.equal(chamadas, 1); assert.equal(v.via, 'ia'); assert.deepEqual(v.fontes, ['gastos'], 'fonte fora do catálogo é descartada'); assert.equal(v.periodo.de, '2026-11-01');
  const ruim = await PC.planejar('gastos com mercado', { agora: AGORA, ia: async () => 'não sei' });
  assert.equal(ruim.via, 'regras'); assert.match(ruim.motivo, /IA sem plano válido/);
  const caiu = await PC.planejar('gastos com mercado', { agora: AGORA, ia: async () => { throw new Error('timeout'); } });
  assert.equal(caiu.via, 'regras'); assert.match(caiu.motivo, /IA do planejador falhou/);
});

function montar(pasta, { estado = {}, chamadas = [], cfg = {} } = {}) {
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  const registra = (nome, valor) => async (op = {}) => { chamadas.push({ nome, periodo: op.periodo ? op.periodo.rotulo : null, de: op.periodo ? op.periodo.de : null, atualizar: !!op.atualizar }); return typeof valor === 'function' ? valor(op) : valor; };
  return criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1, ...cfg }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    custoDoDia: () => 0,
    fontes: () => ({
      agenda: registra('agenda', (op) => (op.periodo && op.periodo.de === H.somarDias(H.dia(), 1) ? [{ texto: 'Dentista', quando: op.periodo.de + 'T17:00:00Z' }] : [{ texto: 'Barbearia', quando: H.dia() + 'T20:00:00Z' }])),
      contas: registra('contas', { mes: H.mes(), aPagar: [{ nome: 'Luz', valor: 180, data: H.dia() }], aReceber: [] }),
      financas: registra('financas', (op) => ({ status: 'ok', livre: { status: 'ok', valor: op.atualizar ? 1700 : 1570 }, disponivel: { status: 'ok' }, compromissos: { status: 'ok' }, faturas: [], releitura: op.atualizar ? 'saldo relido agora' : undefined })),
      pendencias: registra('pendencias', []),
    }),
  });
}

// IA falsa: responde só com o que está no prompt
function iaFalsa(prompts, modelos = []) {
  return async ({ entrada, sistema, modelo }) => {
    const e = String(entrada); prompts.push(e); modelos.push(modelo || 'padrão');
    if (/planejador de consultas/.test(sistema)) return '{"tipo":"outro","fontes":[]}';
    if (/PERGUNTA ATUAL DO DONO: por qu/i.test(e)) return /Dentista|Barbearia/.test(e) ? 'Porque é o único compromisso do dia.' : 'Não tenho a resposta anterior aqui.';
    if (/FONTE AGENDA/.test(e)) { const nomes = [...e.matchAll(/"texto":"([^"]+)"/g)].map((m) => m[1]); return `Na agenda (${(e.match(/PERÍODO DE REFERÊNCIA: ([^(\n]+)/) || [])[1].trim()}): ${nomes.join(', ') || 'nada'}.`; }
    if (/FONTE CONTAS/.test(e)) return 'Conta de luz de R$ 180 vence hoje.';
    if (/FONTE FINANCAS/.test(e)) return `Sobram R$ ${(e.match(/"valor":(\d+)/) || [])[1]}.${/saldo relido agora/.test(e) ? ' (relido agora)' : ''}`;
    if (/Pedido do dono:/.test(e)) return JSON.stringify([{ acao: 'responder', texto: 'ok' }]);
    return 'ok';
  };
}

test('R25b balcão: "e amanhã?" consulta a agenda de amanhã (não repete hoje), "por quê?" não relê, "e as contas?" troca a fonte', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r25b-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [], chamadas = [], ditas = [];
  definirRemoto(iaFalsa(prompts));
  const diz = async (x) => { ditas.push(String(x)); return true; };
  try {
    const a1 = montar(pasta, { chamadas });
    await a1.pedidoLivre('o que tenho na agenda hoje?', diz);
    assert.match(ditas.at(-1), /Na agenda \(hoje\): Barbearia/);
    assert.deepEqual(chamadas.map((c) => c.nome), ['agenda']);
    await a1.pedidoLivre('e amanhã?', diz);
    assert.match(ditas.at(-1), /Na agenda \(amanhã\): Dentista/, 'pergunta complementar com outro período lê de novo');
    assert.equal(chamadas.at(-1).de, H.somarDias(H.dia(), 1));
    const antes = chamadas.length;
    await a1.pedidoLivre('por quê?', diz);
    assert.equal(chamadas.length, antes, 'explicação não consulta fonte');
    assert.match(ditas.at(-1), /único compromisso/);
    // reinício: o plano anterior está no disco cifrado, a nova instância herda o assunto
    const a2 = montar(pasta, { chamadas });
    await a2.pedidoLivre('e na sexta?', diz);
    assert.equal(chamadas.at(-1).nome, 'agenda', 'herdou a fonte depois do reinício');
    assert.equal(chamadas.at(-1).periodo, 'sexta');
    await a2.pedidoLivre('e as contas?', diz);
    assert.deepEqual(chamadas.at(-1).nome, 'contas');
    assert.match(ditas.at(-1), /luz de R\$ 180/);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R25b balcão: "atualiza" relê a origem e a resposta diz que foi relido', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r25b-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [], chamadas = [], ditas = [];
  definirRemoto(iaFalsa(prompts));
  const diz = async (x) => { ditas.push(String(x)); return true; };
  try {
    const a = montar(pasta, { chamadas });
    await a.pedidoLivre('como está minha situação financeira?', diz);
    assert.match(ditas.at(-1), /Sobram R\$ 1570/);
    await a.pedidoLivre('atualiza', diz);
    assert.equal(chamadas.at(-1).nome, 'financas'); assert.equal(chamadas.at(-1).atualizar, true);
    assert.match(ditas.at(-1), /Sobram R\$ 1700\. \(relido agora\)/);
    assert.match(prompts.at(-1), /PLANO DA CONSULTA: consultar em financas · relendo as origens/);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R25b rotas: analisar vai ao avançado; se ele falha, o reserva responde e a métrica registra', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r25b-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [], modelos = [], ditas = [], estado = {};
  const base = iaFalsa(prompts, modelos);
  definirRemoto(async (o) => { if (o.modelo === 'opus-teste') { modelos.push('opus-teste'); throw new Error('529 overloaded'); } return base(o); });
  try {
    const a = montar(pasta, { estado, cfg: { agenteModeloPedido: 'opus-teste', modeloEconomico: 'haiku-teste', agenteModelo: 'sonnet-teste' } });
    await a.pedidoLivre('o que tenho na agenda hoje?', async (x) => { ditas.push(String(x)); return true; });
    assert.match(ditas.at(-1), /Na agenda \(hoje\)/, 'o dono recebeu a resposta mesmo com o avançado fora');
    assert.deepEqual(modelos.slice(-2), ['opus-teste', 'haiku-teste'], 'avançado primeiro, depois o econômico');
    const m = estado.iaUso.modelos;
    assert.equal(m['opus-teste'].erro, 1); assert.equal(m['haiku-teste'].fallback, 1); assert.equal(m['haiku-teste'].rotas.analisar, 1);
    // fora do ar por uma janela: a próxima análise já começa pelo econômico
    await a.pedidoLivre('e amanhã?', async (x) => { ditas.push(String(x)); return true; });
    assert.equal(modelos.at(-1), 'haiku-teste'); assert.notEqual(modelos.at(-2), 'opus-teste');
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R25b orçamento: acima do teto de custo do dia, toda rota usa o econômico', () => {
  let custo = 0.5;
  const o = require('./ia-orcamento').criarOrcamentoIa({ custoDoDia: () => custo, tetoCustoDia: () => 1 });
  const mods = { economico: 'haiku', avancado: 'opus', padrao: 'sonnet' };
  assert.deepEqual(o.rota('analisar', mods).modelos, ['opus', 'haiku', 'sonnet']);
  custo = 1.2;
  const r = o.rota('analisar', mods);
  assert.deepEqual(r.modelos, ['haiku', 'sonnet']); assert.equal(r.economia, true);
  const m = o.metricas(); assert.equal(m.custoDoDia, 1.2); assert.equal(m.tetoCustoDia, 1);
  const leitor = require('./ia-orcamento').criarLeitorDeCusto(path.join(os.tmpdir(), 'nao-existe-' + Date.now() + '.jsonl'));
  assert.equal(leitor(), null, 'sem registro de uso o custo é desconhecido, não zero');
});
