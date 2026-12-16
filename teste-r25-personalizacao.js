'use strict';
// R25c — inteligência transversal (cruzamentos entre fontes) e personalização (estilo pedido pelo
// dono e vocabulário aprendido pelo planejador), pelo agente de produção.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const H = require('./hora-sp');
const { cruzar } = require('./cruzamentos');
const P = require('./prioridades');

const AGORA = Date.parse('2026-12-16T12:00:00Z');

test('R25c cruzamentos: oferta para o que falta, aperto antes do salário, reposição acima do livre, gasto fora do padrão', () => {
  const financas = {
    status: 'ok', livre: { status: 'ok', valor: 20 }, disponivel: { status: 'ok', emConta: 400 },
    compromissos: { status: 'ok', contasEmAberto: [{ nome: 'Luz', valor: 300, vence: '2026-12-18', vencida: false }, { nome: 'Aluguel', valor: 900, vence: '2026-12-28', vencida: false }] },
    faturas: [{ cartao: 'Nubank', estado: 'fechada', valor: 250, vence: '2026-12-20' }],
    previsoes: { aReceberEsteMes: [{ nome: 'Salário', valor: 5000, data: '2026-12-22' }] },
  };
  const estoque = [{ nome: 'Café Melitta 500g', estado: 'acabando' }, { nome: 'Arroz 5kg', estado: 'acabou' }, { nome: 'Sabão', estado: '' }];
  const precos = [{ nome: 'Café Melitta 500g', preco: 24.5 }, { nome: 'Arroz 5kg', preco: 28 }];
  const ofertas = [{ loja: 'Fort Atacadista', produto: 'Café Melitta 500g', preco: 18.9, validade: '2026-12-21', itens: ['Café Melitta 500g'] }, { loja: 'Velha', produto: 'Arroz', preco: 1, validade: '2026-12-01', itens: ['Arroz 5kg'] }];
  const gastos = { periodo: { rotulo: 'este mês' }, porCategoria: { mercado: 900, farmacia: 40 }, comparacao: { periodo: '16/10 a 30/11', porCategoria: { mercado: 500, farmacia: 35 } } };
  const c = cruzar({ financas, estoque, precos, ofertas, gastos }, AGORA);
  const por = (t) => c.filter((x) => x.tipo === t);
  assert.equal(por('oportunidade').length, 1, 'oferta vencida não conta');
  assert.match(por('oportunidade')[0].titulo, /Café Melitta 500g está acabando e está em oferta no Fort Atacadista por R\$ 18,90 até 21\/12/);
  assert.match(por('oportunidade')[0].porque, /R\$ 5,60 abaixo do preço acompanhado/);
  const [r] = por('risco_caixa');
  assert.match(r.titulo, /Até 22\/12 \(Salário\) vencem R\$ 550,00 e há R\$ 400,00 em conta/, 'luz (18) + fatura (20) antes do salário; aluguel (28) fica de fora');
  assert.equal(r.prazo, '2026-12-18');
  assert.match(por('reposicao_acima_do_livre')[0].titulo, /cerca de R\$ 46,90 e sobram R\$ 20,00/, 'café pela oferta (18,90) + arroz pela lista (28)');
  assert.equal(por('gasto_acima_do_normal').length, 1); assert.match(por('gasto_acima_do_normal')[0].titulo, /Mercado: R\$ 900,00 .* 80% acima/);
  // na lista de prioridades: aperto de caixa é para hoje e leva o motivo do cruzamento
  const cl = P.classificar(P.coletar({ cruzamentos: c }, AGORA), AGORA);
  const rc = cl.find((i) => i.tipo === 'risco_caixa');
  assert.equal(rc.faixa, 'hoje'); assert.match(rc.porque, /não cobre o que vence antes da próxima entrada.*faltam R\$ 150,00/);
  assert.ok(cl.indexOf(rc) < cl.findIndex((i) => i.tipo === 'oportunidade'), 'risco antes de oportunidade');
  assert.deepEqual(cruzar({}, AGORA), [], 'sem dados, sem conclusão inventada');
  // R26 (auditoria): embalagem diferente não vira "economia"; reserva livre cobre as contas; saldo velho não alarma
  const outra = cruzar({ estoque: [{ nome: 'Café', estado: 'acabando' }], precos: [{ nome: 'Café', preco: 25 }], ofertas: [{ loja: 'Fort', produto: 'Café 250g', preco: 12, itens: ['Café'] }] }, AGORA);
  assert.doesNotMatch(outra[0].porque, /abaixo/);
  const comReserva = cruzar({ financas: { ...financas, disponivel: { status: 'ok', emConta: 400, reservasLivres: 20000 } } }, AGORA);
  assert.equal(comReserva.filter((x) => x.tipo === 'risco_caixa').length, 0);
  const velho = cruzar({ financas: { ...financas, atualizacao: { saldo: { em: AGORA - 3 * 86400000 } } } }, AGORA);
  assert.equal(velho.filter((x) => x.tipo === 'risco_caixa').length, 0);
  // muitas ofertas: um item só, com a lista inteira no motivo (dados reais tinham 7 linhas soltas)
  const muitos = ['Ovo', 'Arroz', 'Café', 'Leite', 'Frango'].map((n) => ({ nome: n, estado: 'acabou' }));
  const g = cruzar({ estoque: muitos, ofertas: muitos.map((m, i) => ({ loja: i % 2 ? 'Fort' : 'Catarinão', produto: m.nome, preco: 5 + i, validade: '2026-12-2' + i, itens: [m.nome] })) }, AGORA).filter((x) => x.tipo === 'oportunidade');
  assert.equal(g.length, 1); assert.match(g[0].titulo, /^5 itens que estão faltando em casa estão em oferta \(Catarinão, Fort\); a primeira oferta acaba 20\/12/);
  assert.equal(g[0].itens.length, 5); assert.match(g[0].porque, /Frango acabou e está em oferta no Catarinão por R\$ 9,00/);
  assert.deepEqual(cruzar({ financas: { status: 'indisponivel', livre: { status: 'indisponivel' } }, estoque }, AGORA), [], 'finanças fora do ar: nada sobre caixa');
});

function montar(pasta, { estado = {}, memoria = null, prompts = [] } = {}) {
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  return criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }), custoDoDia: () => 0,
    ...(memoria ? { memoriaPreferencias: memoria } : {}),
    fontes: () => ({
      gastos: async () => ({ periodo: { de: H.mes() + '-01', ate: H.dia(), rotulo: 'este mês' }, total: 900, porCategoria: { mercado: 900 }, itens: [], comparacao: { periodo: 'antes', total: 500, porCategoria: { mercado: 500 } } }),
      pendencias: async () => [], financas: async () => null,
    }),
  });
}

function memoriaFalsa() {
  const itens = [];
  return { itens, anotar(t) { itens.push({ texto: t, vencida: false }); return { ok: true }; }, listar: () => ({ itens }), selecionar: () => [] };
}

test('R25c personalização: o estilo pedido pelo dono é guardado e vale nas análises seguintes', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r25c-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [], ditas = [];
  definirRemoto(async ({ entrada, sistema }) => { prompts.push(String(sistema)); return /planejador/.test(sistema) ? '{"tipo":"outro","fontes":[]}' : 'Mercado subiu.'; });
  const mem = memoriaFalsa();
  try {
    const a = montar(pasta, { memoria: mem });
    await a.pedidoLivre('Prefiro respostas curtas, em tópicos e sem emoji.', async (x) => { ditas.push(String(x)); return true; });
    assert.match(ditas.at(-1), /Anotado: daqui pra frente respondo assim/);
    assert.equal(mem.itens[0].texto, 'Prefiro respostas curtas, em tópicos e sem emoji');
    assert.equal(prompts.length, 0, 'guardar preferência não gasta IA');
    await a.pedidoLivre('quanto gastei esse mês?', async (x) => { ditas.push(String(x)); return true; });
    assert.match(prompts.at(-1), /JEITO DE RESPONDER QUE O DONO PEDIU \(siga sempre\): Prefiro respostas curtas, em tópicos e sem emoji/);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R25c vocabulário: frase ambígua do dono vai à IA uma vez; depois o planejador já sabe', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r25c-'));
  const { definirRemoto } = require('./rascunho');
  let planejamentos = 0;
  const ditas = [], estado = {};
  definirRemoto(async ({ entrada, sistema }) => {
    if (/planejador de consultas/.test(sistema)) { planejamentos++; return '{"tipo":"consultar","fontes":["gastos"],"periodo":null,"atualizar":false,"motivo":"quer o gasto do mercado"}'; }
    return /FONTE GASTOS/.test(entrada) ? 'Mercado: R$ 900 este mês.' : 'ok';
  });
  try {
    const a = montar(pasta, { estado });
    await a.pedidoLivre('gastos com mercado', async (x) => { ditas.push(String(x)); return true; });
    assert.equal(planejamentos, 1); assert.match(ditas.at(-1), /Mercado: R\$ 900/);
    await a.pedidoLivre('gastos com mercado mês passado', async (x) => { ditas.push(String(x)); return true; });
    assert.equal(planejamentos, 1, 'a mesma frase (com outro período) não volta à IA');
    assert.match(ditas.at(-1), /Mercado: R\$ 900/);
    assert.deepEqual(estado.assistenteVocabulario['gastos com mercado'].fontes, ['gastos']);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});
