'use strict';
// R30 — pedidos complexos: etapas dependentes reais ("o que falta → quanto custa → qual mercado
// compensa"), refino sem repetir o assunto ("só de janeiro", "só o que está vencido"), expressões com
// significado ("até sexta", "até o próximo pagamento", "mais barata por quilo") e fonte parcial que
// ainda dá resposta útil dizendo o que faltou.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./planejador-consultas');
const H = require('./hora-sp');
const F = require('./fontes-balcao');
const S = require('./sintese-avisos');

const ag = Date.parse('2026-12-16T15:00:00Z'); // quarta

test('R30: "Veja o que falta, quanto custaria e qual mercado compensa" executa as etapas reais', async () => {
  const p = P.planejarPorRegras('Veja o que falta, quanto custaria e qual mercado compensa', { agora: ag });
  assert.equal(p.tipo, 'consultar');
  assert.ok(p.fontes.includes('cesta'));
  assert.equal(p.intencao, 'comparacao');
  const agora = Date.now(), hoje = H.dia(agora);
  const estoque = [{ nome: 'Café Melitta 500g', estado: 'acabando' }, { nome: 'Arroz 5kg', estado: 'acabou' }, { nome: 'Sabão em pó', estado: 'acabou' }, { nome: 'Feijão 1kg', estado: 'ok' }];
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort', produto: 'Café Melitta 500g', preco: 18.9, quando: agora - 3600000, validade: H.somarDias(hoje, 3) },
    { loja: 'Fort', produto: 'Arroz Tio João 5kg', preco: 27.5, quando: agora - 3600000, validade: H.somarDias(hoje, 3) },
    { loja: 'Assaí', produto: 'Café Melitta 500g', preco: 17.4, quando: agora - 3600000, validade: H.somarDias(hoje, 3) },
  ] } };
  const fontes = F.criarFontes({ estado, extras: () => ({ listaEstoque: () => estoque }), agora: () => agora,
    precosEstoque: () => ({ painel: () => [{ nome: 'Sabão em pó', preco: 32, situacao: 'normal', quando: agora }] }) });
  const r = await S.consultarFontes({ cesta: fontes.cesta }, 3000, {});
  const c = r.dados.cesta;
  assert.deepEqual(c.etapas.map((e) => e.etapa), ['o que falta', 'quanto custa', 'qual mercado compensa', 'cabe no mês']);
  assert.match(c.etapas[0].resultado, /3 item/);
  assert.equal(c.etapas[1].status, 'ok', 'os três com preço (Fort/Assaí + Amazon)');
  assert.equal(c.itens.find((i) => /Café/.test(i.nome)).melhor.loja, 'Assaí');
  assert.equal(c.itens.find((i) => /Sabão/.test(i.nome)).melhor.loja, 'Amazon');
  assert.equal(c.mercados[0].loja, 'Fort', 'o Fort cobre mais itens');
  assert.deepEqual(c.mercados[0].faltam, ['Sabão em pó']);
  assert.equal(c.totalMaisBarato, 17.4 + 27.5 + 32);
  assert.equal(c.etapas[3].status, 'sem_dados', 'sem contas: diz que o saldo livre faltou');
  assert.match(c.etapas[3].resultado, /indisponível/);
});

test('R30: "Só de janeiro" refiltra o assunto anterior sem repetir (e-mails do Nubank de jan/2026)', async () => {
  const p1 = P.planejarPorRegras('e-mails do Nubank do mês passado?', { agora: ag });
  const p2 = P.planejarPorRegras('Só de janeiro', { anterior: p1, temAnterior: true, agora: ag });
  assert.deepEqual([p2.tipo, p2.fontes, p2.filtros.remetente, p2.periodo.de, p2.periodo.ate], ['consultar', ['emails'], 'nubank', '2026-01-01', '2026-01-31']);
  assert.equal(p2.refino, true);
  const q = F.consultaGmail({ periodo: p2.periodo, filtros: p2.filtros });
  assert.match(q, /^after:2026\/01\/01 before:2026\/02\/01 from:nubank/);
  // "agora só do Itaú" troca o remetente, mantém o resto; não vira "hoje"
  const p3 = P.planejarPorRegras('agora só do itau', { anterior: p2, temAnterior: true, agora: ag });
  assert.equal(p3.filtros.remetente, 'itau');
  assert.deepEqual(p3.periodo, p2.periodo, 'refino explícito conserva janeiro mesmo no passado');
  // "só o que está vencido" nas contas
  const pc = P.planejarPorRegras('só o que está vencido', { anterior: { tipo: 'consultar', fontes: ['contas'] }, temAnterior: true, agora: ag });
  assert.deepEqual([pc.fontes, pc.filtros.situacao], [['contas'], 'vencido']);
  const agora = Date.now(), hoje = H.dia(agora);
  const contas = { doPainel: () => ({ mes: H.mes(agora), aPagar: [{ nome: 'Luz', valor: 300, data: H.somarDias(hoje, -2) }, { nome: 'Água', valor: 80, data: H.somarDias(hoje, 5) }], aReceber: [], atrasadas: [{ nome: 'Gás', valor: 120, data: H.somarDias(hoje, -40) }] }) };
  const r = await F.criarFontes({ estado: {}, contas: () => contas, agora: () => agora }).contas({ filtros: pc.filtros });
  assert.deepEqual(r.aPagar.map((x) => x.nome).sort(), ['Gás', 'Luz']);
  assert.equal(r.totais.aPagar, 420);
});

test('R30: "até sexta", "até o próximo pagamento" e "mais barata por quilo" mantêm o significado', async () => {
  const p = P.planejarPorRegras('quais contas vencem até sexta?', { agora: ag });
  assert.deepEqual([p.periodo.de, p.periodo.ate], ['2026-12-16', '2026-12-18']);
  const pp = P.planejarPorRegras('quanto posso gastar até o próximo pagamento?', { agora: ag });
  assert.equal(pp.periodo.ateEvento, 'pagamento');
  const lanc = { '2027-01': [{ nome: 'Salário', valor: 5000, data: '2027-01-05' }] };
  const contas = { doPainel: (d) => ({ aReceber: lanc[H.mes(d.getTime())] || [], aPagar: [] }) };
  const fontes = F.criarFontes({ estado: {}, contas: () => contas, agora: () => ag });
  const resolvido = fontes.resolverPeriodo(pp.periodo);
  assert.equal(resolvido.ate, '2027-01-04');
  assert.match(resolvido.rotulo, /05\/01/);
  const semSalario = F.criarFontes({ estado: {}, contas: () => ({ doPainel: () => ({ aReceber: [], aPagar: [] }) }), agora: () => ag }).resolverPeriodo(pp.periodo);
  assert.match(semSalario.rotulo, /não achei o próximo pagamento/);
  // por quilo: ordem pelo preço por unidade, não pelo preço da embalagem
  const pq = P.planejarPorRegras('qual a oferta de café mais barata por quilo?', { agora: ag });
  assert.deepEqual([pq.ordenacao, pq.filtros.produto], ['unitario', 'cafe']);
  const agora = Date.now(), hoje = H.dia(agora);
  const estado = { ofertasMercado: { hist: [
    { loja: 'A', produto: 'Café Pilão 250g', preco: 10, quando: agora - 1000, validade: H.somarDias(hoje, 2) },
    { loja: 'B', produto: 'Café Pilão 1kg', preco: 36, quando: agora - 1000, validade: H.somarDias(hoje, 2) },
  ] } };
  const r = await F.criarFontes({ estado, agora: () => agora, extras: () => ({ listaEstoque: () => [] }) }).precos({ filtros: pq.filtros, ordenacao: pq.ordenacao });
  assert.equal(r.ofertasLocais[0].loja, 'B', 'R$ 36/kg vence R$ 40/kg, mesmo a embalagem sendo mais cara');
});

test('R30: matriz — curto, natural, composto, continuação, correção, negativa e ambíguo', () => {
  const agd = { tipo: 'consultar', fontes: ['agenda'] };
  const casos = [
    ['tenho compromisso amanhã?', null, 'consultar', ['agenda'], ['financas']],
    ['saldo?', null, 'consultar', ['financas'], []],
    ['quanto gastei essa semana e quais contas vencem?', null, 'consultar', ['gastos', 'contas'], []],
    ['e depois de amanhã?', agd, 'consultar', ['agenda'], ['financas']],
    ['não, quis dizer a semana que vem', agd, 'consultar', ['agenda'], []],
    ['não quero saber de contas agora', null, 'outro', [], []],
    ['manda pro João que a conta chegou', null, 'outro', [], []],
    ['Monta a lista de compras e compara os mercados.', null, 'consultar', ['cesta'], []],
  ];
  for (const [frase, anterior, tipo, tem, naoTem] of casos) {
    const p = P.planejarPorRegras(frase, { anterior, temAnterior: !!anterior, agora: ag });
    assert.equal(p.tipo, tipo, frase);
    for (const f of tem) assert.ok(p.fontes.includes(f), `${frase}: falta ${f}`);
    for (const f of naoTem) assert.ok(!p.fontes.includes(f), `${frase}: não devia ler ${f}`);
  }
});

test('R30: fontes parciais → o contexto diz exatamente o que faltou e o que veio', async () => {
  const r = await S.consultarFontes({ estoque: async () => [{ categoria: 'mercearia', linhas: ['em falta: café'] }], precos: async () => { throw new Error('a Amazon pediu verificação'); }, cesta: async () => null }, 2000, {});
  const txt = S.consolidar('o que falta e quanto custa?', r);
  assert.match(txt, /FONTE ESTOQUE/);
  assert.match(txt, /INDISPONÍVEIS.*precos \(a Amazon pediu verificação\).*cesta \(sem dados\)/);
  assert.equal(r.estados.precos.estado, 'erro');
});

test('R30: contas vencidas combinam período, banco, pagamento e duplicatas', async () => {
  const x = { nome: 'Itaú', data: '2025-11-10', valor: 5 };
  const contas = () => ({ doPainel: () => ({ mes: '2025-11', atrasadas: [x, { ...x, data: '2025-10-31' }],
    aPagar: [x, { ...x, nome: 'Outro' }, { ...x, pago: true, valor: 8 }], aReceber: [x] }) });
  const agora = () => Date.parse('2025-12-15T15:00:00Z');
  const p = P.planejarPorRegras('Quais contas vencidas de novembro?', { agora: agora() });
  assert.equal(p.filtros.situacao, 'vencido');
  const r = await F.criarFontes({ estado: {}, contas, agora }).contas({ periodo: { de: '2025-11-01', ate: '2025-11-30' }, filtros: { ...p.filtros, termo: 'itau' } });
  assert.deepEqual(r.aPagar, [x]);
  assert.deepEqual(r.aReceber, []);
  assert.equal(r.totais.aPagar, 5);
});
