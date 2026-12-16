'use strict';
// R26 — matriz de frases do dono × plano esperado. Trava o comportamento do planejador por regras
// (sem IA): se uma mudança no vocabulário fizer "manda pro João que a conta chegou" virar consulta,
// ou "e amanhã?" voltar a ser explicação, este teste aponta a frase.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./planejador-consultas');
const ag = Date.parse('2026-12-16T12:00:00Z');
const fin = { tipo: 'consultar', fontes: ['financas'] }, ag2 = { tipo: 'consultar', fontes: ['agenda'] };
const C = [
// [frase, anterior, tipo esperado, fontes que precisam estar]
['quanto eu tenho na conta?',null,'consultar',['financas']],
['quanto sobra até o fim do mês?',null,'consultar',['financas']],
['quanto posso gastar essa semana?',null,'consultar',['financas']],
['tô no vermelho?',null,'consultar',['financas']],
['qual a fatura do nubank?',null,'consultar',['financas']],
['quando vence a fatura?',null,'consultar',['financas']],
['quais contas vencem essa semana?',null,'consultar',['contas']],
['já paguei a internet?',null,'consultar',['contas']],
['tem boleto atrasado?',null,'consultar',['contas']],
['quanto gastei de mercado esse mês?',null,'consultar',['gastos']],
['onde eu posso economizar?',null,'consultar',['gastos']],
['gastei muito com ifood?',null,'consultar',['gastos']],
['o que tenho amanhã?',null,'consultar',['agenda']],
['tenho consulta essa semana?',null,'consultar',['agenda']],
['qual meu próximo compromisso?',null,'consultar',['agenda']],
['o que tá faltando em casa?',null,'consultar',['estoque']],
['acabou o café?',null,'consultar',['estoque']],
['minha encomenda da shopee chegou?',null,'consultar',['encomendas']],
['cadê meu pacote?',null,'consultar',['encomendas']],
['qual o preço do café no fort?',null,'consultar',['precos']],
['tem promoção de arroz?',null,'consultar',['precos']],
['chegou email do banco?',null,'consultar',['emails']],
['o que você está acompanhando?',null,'consultar',['acompanhamentos']],
['o que é mais urgente hoje?',null,'consultar',['pendencias']],
['organiza minha semana',null,'consultar',['pendencias']],
['como estou?',null,'consultar',['pendencias']],
['vale a pena comprar café agora?',null,'consultar',['cruzamentos']],
['e amanhã?',ag2,'consultar',['agenda']],
['e semana que vem?',ag2,'consultar',['agenda']],
['e no mês que vem?',fin,'consultar',['financas']],
['atualiza aí',fin,'consultar',['financas']],
['e agora?',fin,'consultar',['financas']],
['e os gastos?',fin,'consultar',['gastos']],
['por quê?',fin,'explicar',[]],
['explica melhor',fin,'explicar',[]],
['qual delas?',fin,'explicar',[]],
['de onde saiu esse valor?',fin,'explicar',[]],
['manda pro joão que a conta de luz chegou',null,'outro',[]],
['me lembra de pagar a fatura sexta',null,'outro',[]],
['marca dentista quinta 15h',null,'outro',[]],
['adiciona café na lista de compras',null,'outro',[]],
['compra ração pro gato',null,'outro',[]],
['pesquisa preço de geladeira',null,'outro',[]],
['acompanha o preço do café',null,'outro',[]],
['oi',null,'outro',[]],
['bom dia!',null,'outro',[]],
['obrigado',null,'outro',[]],
['salva esse documento',null,'outro',[]],
['paga a conta de luz',null,'outro',[]],
['responde a Maria que amanhã eu vejo',null,'outro',[]],
];

// R26 (auditoria): afirmação não é consulta; termo não casa palavra parecida; "estou livre" é agenda
C.push(
  ['gastei 50 no mercado', null, 'outro', []], ['paguei a luz', null, 'outro', []], ['tenho consulta amanhã às 10', null, 'outro', []],
  ['estou livre amanhã?', null, 'consultar', ['agenda']], ['mandei pro contato dele?', null, 'outro', []], ['aguardando o boleto', null, 'outro', []],
  ['já paguei a luz?', null, 'consultar', ['contas']], ['gastei quanto no ifood?', null, 'consultar', ['gastos']], ['reuniões da semana?', null, 'consultar', ['agenda']],
);

test('R26 auditoria: período herdado de outro dia não vale; vocabulário não grava plano herdado; Marco não é março', async () => {
  const anterior = { tipo: 'consultar', fontes: ['agenda'], periodo: { de: '2026-12-10', ate: '2026-12-10', rotulo: 'ontem' } };
  const p = P.planejarPorRegras('e as contas?', { anterior, temAnterior: true, agora: ag });
  assert.equal(p.tipo, 'consultar'); assert.deepEqual(p.fontes, ['contas']); assert.equal(p.periodo, null);
  const gravados = [];
  const voc = { ler: () => null, gravar: (k, v) => gravados.push([k, v]) };
  let chamouIa = 0;
  const iaF = async () => { chamouIa++; return '{"tipo":"consultar","fontes":["emails"]}'; };
  await P.planejar('e o cartão', { anterior: { tipo: 'explicar', fontes: [] }, temAnterior: true, agora: ag, vocabulario: voc, ia: iaF });
  assert.equal(chamouIa, 1, 'regras sem confiança: a IA decide');
  assert.equal(gravados.length, 0, 'plano que depende da conversa não vira vocabulário');
  await P.planejar('o cartão', { agora: ag, vocabulario: voc, ia: iaF });
  assert.equal(gravados.length, 1, 'frase sem contexto ainda vira vocabulário');
  assert.equal(require('./hora-sp').periodoDoTexto('mensagem do Marco?', ag), null);
  assert.equal(require('./hora-sp').periodoDoTexto('dia 5/1', ag).de, '2027-01-05');
  assert.equal(new Date(require('./hora-sp').instante('2026-12-16T22:00:00')).toISOString(), '2026-12-17T01:00:00.000Z');
});

test('R26 matriz do planejador: cada frase cai no caminho e nas fontes certas', () => {
  const erros = [];
  for (const [q, a, t, fs] of C) {
    const p = P.planejarPorRegras(q, { anterior: a, temAnterior: !!a, agora: ag });
    if (p.tipo !== t || !fs.every((f) => p.fontes.includes(f))) erros.push(`"${q}" => ${p.tipo} [${p.fontes}] (esperado ${t} [${fs}])`);
  }
  assert.deepEqual(erros, [], erros.join('\n'));
  assert.ok(C.length >= 50);
});

test('R26 auditoria: preço segue a mesma embalagem; pedido novo sem situação não vira aviso', async () => {
  const V = require('./acompanhamento-verificadores');
  const reg = {};
  let ofertas = [{ loja: 'Fort', produto: 'Café Pilão 1kg', preco: 40, unitario: 40, un: 'kg' }, { loja: 'Fort', produto: 'Cafeteira elétrica', preco: 9 }];
  let entregas = [{ loja: 'shopee', pedido: 'P1', registro: 'r1', envio: 'enviado' }];
  V.registrarVerificadores({ proatividade: { registrarVerificador: (v) => { reg[v.nome] = v; } }, estado: {}, ofertasCasa: () => ({ ofertas }), compras: () => ({ resumoPosCompra: () => ({ entregas }) }) });
  const a = { entidade: { ref: 'café' }, dados: null };
  assert.equal((await reg.precos.verificar(a)).valor, 40, 'cafeteira não é café');
  ofertas = [{ loja: 'Catarinão', produto: 'Café Pilão 250g', preco: 12, unitario: 48, un: 'kg' }];
  assert.equal((await reg.precos.verificar(a)).valor, 48, '250 g a R$ 12 equivale a R$ 48 no pacote de 1 kg: não é queda');
  ofertas = [{ loja: 'Mercado', produto: 'Café Pilão 250g', preco: 12 }];
  const r = await reg.precos.verificar(a);
  assert.equal(r.valor, undefined); assert.match(r.resumo, /outras embalagens/);
  const e = { entidade: { ref: 'shopee' }, dados: null };
  await reg.encomendas.verificar(e); // base
  entregas = [...entregas, { loja: 'shopee', pedido: 'P2', registro: 'r2', situacao: 'anotado' }];
  assert.equal((await reg.encomendas.verificar(e)).mudou, false, 'pedido novo só entra na base');
  entregas = [{ ...entregas[0], envio: 'entregue' }, entregas[1]];
  assert.equal((await reg.encomendas.verificar(e)).mudou, true);
});

test('balcão: a fonte de e-mails lê o Gmail (recebidos e enviados) e diz por que não leu', async () => {
  const F = require('./fontes-balcao'), S = require('./sintese-avisos');
  const consultas = [];
  const g = { configurado: () => true, emails: async (q, n) => { consultas.push([q, n]); return [{ id: 'm1', enviado: true, de: 'eu', para: 'secretaria@unifamma.edu.br', assunto: 'Colação de grau', data: 'Wed, 16 Dec 2026', texto: 'Bom   dia', pdfs: [] }]; } };
  const r = await S.consultarFontes({ emails: F.criarFontes({ estado: {}, google: () => g }).emails }, 2000, { periodo: require('./hora-sp').periodoDoTexto('ontem', ag) });
  assert.deepEqual(r.indisponiveis, []);
  assert.equal(r.dados.emails.itens[0].enviado, true, 'enviados também contam ("já foi o e-mail?")');
  assert.equal(r.dados.emails.itens[0].trecho, 'Bom dia');
  assert.match(consultas[0][0], /^after:2026\/12\/15 before:2026\/12\/16 /, 'período vira a busca do Gmail');
  const fora = await S.consultarFontes({ emails: F.criarFontes({ estado: {} }).emails }, 2000);
  assert.match(fora.motivos.emails, /Google não está ligado/, 'sem Google o motivo é dito, não "sem dados"');
});
