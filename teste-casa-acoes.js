'use strict';
// G1 — ações da Casa ponta a ponta: cada ação do painel responde sucesso/erro e muda o estado
// na releitura. Onde o módulo real é leve, usa o real; onde ele fala com o mundo (contas, banco,
// busca, apps, avisos), usa um duplo fiel à superfície que o painel chama.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarEquipamentos } = require('./equipamentos');
const { criarPainelCasa } = require('./painel-casa');

function montarCasa(estado = {}, { equipamentos = true, contas = false, banco = false, busca = false, financas = false, apps = false, avisos = false, proatividade = false } = {}) {
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({
    estado, salvarEstado() {}, extras, mercado,
    equipamentos: equipamentos ? criarEquipamentos({ estado, salvarEstado() {} }) : null,
    contas: contas ? {
      marcar: (id, pago) => (pago ? `Conta ${id} marcada como paga.` : 'Desfeito.'),
      quitarMes: (mes) => 2, nova: ({ nome }) => ({ ok: true, texto: `Conta ${nome} criada.` }),
      apagarLancamento: (id) => ({ ok: true, texto: `Lançamento ${id} apagado.` }), editar: (id) => ({ ok: true, texto: `Conta ${id} salva.` }),
      configurarRecorrencia: (id) => ({ ok: true, texto: `Recorrência da conta ${id} salva.` }), copiarMes: () => 2, irNoCartao: () => 'Anotado.',
      doPainel: () => ({ aPagar: [], cartoes: { lista: [] }, aReceber: [], atrasadas: [], podeCopiar: 0 }),
      historicoEnergia: () => [], livre: () => ({ livre: 100 }), projecao: () => null,
    } : null,
    banco: banco ? { comando: (t) => (t ? 'Anotado.' : '') } : null,
    busca: busca ? { painel: () => ({ faltando: [], recebidas: [] }), pedirPeloPainel: (nome) => `Pedi a conta de ${nome}.`, comando: (t) => (t ? 'Anotado.' : '') } : null,
    financas: financas ? { contaNossa: (nome, sim) => (sim ? `Conto ${nome} como nossa.` : `Tiro ${nome} das contas da casa.`) } : null,
    appsCasa: apps ? () => ({
      atualizar: (alvo) => ({ ok: true, mensagem: `Atualizando ${alvo || 'tudo'} pelos apps.` }),
      configurar: (grupo, horarios) => ({ ok: true, mensagem: `Horários de ${grupo} salvos.` }),
      procurar: async () => true, problemas: () => [], painel: () => null, horarios: () => null,
    }) : () => null,
    conversaBalcao: () => null,
    avisosDoBalc: () => (avisos ? { ligado: () => true, tipos: () => [], comando: async (t) => (t ? 'Feito.' : '') } : null),
    assistenteDoBalc: () => ({ proatividade: proatividade ? {
      listar: () => [], encerrar: (id) => ({ assunto: 'assunto ' + id }),
      pausar: (id) => ({ assunto: 'assunto ' + id }), retomar: (id) => ({ assunto: 'assunto ' + id }),
    } : { listar: () => [] }, consumo: () => null }),
  });
  return { estado, extras, mercado, painel };
}

test('Casa G1: situação do estoque muda e aparece na releitura', () => {
  const { estado, extras, painel } = montarCasa({});
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Café', estado: 'acabando' }).ok, true);
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Café', estado: 'tem' }).ok, false, 'repetido é erro claro');
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: '' }).ok, false);
  assert.equal(painel.acao({ acao: 'estoque', nome: 'Café', estado: 'acabou' }).ok, true);
  assert.equal(painel.acao({ acao: 'estoque', nome: 'Café', estado: 'tem' }).ok, true);
  assert.equal(extras.listaEstoque()[0].estado, 'tem');
  assert.equal(painel.dados().estoque.find((e) => e.nome === 'café').estado, 'tem');
  assert.equal(painel.acao({ acao: 'estoqueQtd', nome: 'Café', qtd: '3' }).ok, true);
  assert.equal(extras.listaEstoque()[0].qtd, 3);
  assert.equal(painel.acao({ acao: 'estoqueQtd', nome: 'Café', qtd: 'x' }).ok, false);
  assert.equal(painel.acao({ acao: 'estoqueTirar', nome: 'Café' }).ok, true);
  assert.equal(extras.listaEstoque().length, 0);
  assert.equal(painel.acao({ acao: 'estoqueTirar', nome: 'Café' }).ok, false);
});

test('Casa G1: novo item em Preços entra no estoque e agenda a busca uma vez', () => {
  const { extras, mercado, painel } = montarCasa({});
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Arroz 5 kg', estado: 'tem', buscar: true, alvo: '25' }).ok, true);
  assert.equal(extras.listaEstoque().length, 1);
  assert.equal(mercado.listaPainel().length, 1);
  const [p] = mercado.listaPainel();
  assert.equal(p.nome, 'Arroz 5 kg');
  assert.equal(p.alvo, 25);
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Arroz 5 kg', estado: 'tem', buscar: true }).ok, false, 'repetido não duplica busca');
  assert.equal(mercado.listaPainel().length, 1);
});

test('Casa G1: lotes e validade mudam o estoque e a releitura', () => {
  const { estado, painel } = montarCasa({});
  painel.acao({ acao: 'estoqueNovo', nome: 'Leite', estado: 'tem' });
  assert.equal(painel.acao({ acao: 'loteNovo', nome: 'Leite', qtd: 6, entrada: '2026-12-10', validade: '2026-12-25' }).ok, true);
  assert.equal(painel.acao({ acao: 'loteNovo', nome: 'Leite', qtd: 0 }).ok, false);
  assert.equal(estado.extras.estoque.leite.lotes.length, 1);
  const lote = estado.extras.estoque.leite.lotes[0];
  assert.equal(painel.acao({ acao: 'estoqueValidade', nome: 'Leite', lote: lote.id, validade: '2026-12-31' }).ok, true);
  assert.equal(estado.extras.estoque.leite.lotes[0].validade, '2026-12-31');
  assert.equal(painel.acao({ acao: 'estoqueValidade', nome: 'Leite', lote: 'nao-existe', validade: '2026-12-31' }).ok, false);
  assert.equal(painel.acao({ acao: 'estoqueValidade', nome: 'Leite', lote: lote.id, validade: '31/12/2026' }).ok, false, 'data fora do padrão é erro');
  assert.equal(painel.acao({ acao: 'estoqueValidade', nome: 'Leite', validade: '2026-12-20' }).ok, true, 'validade do produto inteiro');
  assert.equal(painel.acao({ acao: 'loteBaixa', nome: 'Leite', lote: lote.id, qtd: 2, motivo: 'perda' }).ok, true);
  assert.equal(estado.extras.estoque.leite.lotes[0].qtd, 4);
  assert.equal(painel.acao({ acao: 'loteBaixa', nome: 'Leite', lote: lote.id, qtd: 99, motivo: 'perda' }).ok, false);
  assert.equal(painel.acao({ acao: 'loteBaixa', nome: 'Leite', lote: lote.id, qtd: 1, motivo: 'consumido' }).ok, false, 'baixa só de vencimento, perda ou descarte');
  const lotes = painel.dados().lotes;
  assert.equal(lotes.itens.length, 1);
  assert.equal(lotes.itens[0].lotes[0].qtd, 4);
});

test('Casa G1: orçamento só aceita mês e valor válidos e muda o mês certo', () => {
  const { estado, painel } = montarCasa({});
  const r = painel.acao({ acao: 'orcamentoDefinir', mes: '2026-12', categoria: 'alimentacao', valor: 500 });
  assert.equal(r.ok, true);
  assert.equal(painel.acao({ acao: 'orcamentoDefinir', mes: 'dezembro', categoria: 'alimentacao', valor: 500 }).ok, false);
  assert.equal(require('./orcamento').doPainel(estado, '2026-12').linhas.find((l) => l.categoria === 'alimentacao').previsto, 500);
  assert.equal(painel.acao({ acao: 'orcamentoDefinir', mes: '2026-11', categoria: 'alimentacao', valor: 400 }).ok, true);
  assert.equal(require('./orcamento').doPainel(estado, '2026-11').linhas.find((l) => l.categoria === 'alimentacao').previsto, 400);
  assert.equal(painel.acao({ acao: 'orcamentoDefinir', mes: '2026-12', categoria: 'mercado', valor: -5 }).ok, false, 'valor negativo é erro');
  assert.ok(painel.dados().orcamento);
});

test('Casa G1: recorrência configura, pausa e retoma; item recorrente aparece', () => {
  const { estado, extras, painel } = montarCasa({});
  painel.acao({ acao: 'estoqueNovo', nome: 'Ração', estado: 'tem' });
  assert.equal(painel.acao({ acao: 'estoqueRecorrente', nome: 'Ração', ligado: true }).ok, true);
  assert.equal(extras.listaEstoque()[0].recorrente, true);
  assert.equal(painel.acao({ acao: 'recorrenciaConfigurar', nome: 'Ração', qtd: 1, aCadaDias: 15 }).ok, true);
  assert.equal(estado.extras.estoque['ração'].recorrencia.aCadaDias, 15);
  assert.equal(painel.acao({ acao: 'recorrenciaPausar', nome: 'Ração', ativo: false }).ok, true);
  assert.equal(estado.extras.estoque['ração'].recorrencia.ativo, false);
  assert.equal(painel.acao({ acao: 'recorrenciaPausar', nome: 'Ração', ativo: true }).ok, true);
  assert.equal(estado.extras.estoque['ração'].recorrencia.ativo, true);
  assert.equal(painel.acao({ acao: 'estoqueRecorrente', nome: 'Ração', ligado: false }).ok, true);
  assert.ok(!extras.listaEstoque()[0].recorrente);
  assert.equal(painel.acao({ acao: 'recorrenciaConfigurar', nome: 'Não existe', qtd: 1 }).ok, false);
  assert.ok(painel.dados().recorrencia);
});

test('Casa G1: equipamentos nascem, editam, ganham manutenção e preventiva, e somem', () => {
  const { estado, painel } = montarCasa({});
  const novo = painel.acao({ acao: 'equipamentoNovo', nome: 'Geladeira', marca: 'Brastemp', garantiaMeses: 12, compradoEm: '2026-06-01' });
  assert.equal(novo.ok, true);
  const id = estado.equipamentos.itens[0].id;
  assert.equal(painel.acao({ acao: 'equipamentoNovo', nome: 'Geladeira' }).ok, false, 'repetido é erro');
  assert.equal(painel.acao({ acao: 'equipamentoEditar', id, nome: 'Geladeira', local: 'Cozinha' }).ok, true);
  assert.equal(estado.equipamentos.itens[0].local, 'Cozinha');
  assert.equal(painel.acao({ acao: 'manutencaoRegistrar', id, tipo: 'limpeza', em: '2026-12-01' }).ok, true);
  assert.equal(painel.acao({ acao: 'preventivaConfigurar', id, tipo: 'limpeza', aCadaMeses: 6 }).ok, true);
  assert.equal(painel.acao({ acao: 'preventivaConfigurar', id, tipo: 'limpeza', aCadaMeses: 6 }).ok, true, 'reconfigurar a mesma preventiva só atualiza');
  assert.equal(painel.acao({ acao: 'preventivaRemover', id, tipo: 'limpeza' }).ok, true);
  assert.equal(painel.acao({ acao: 'equipamentoRemover', id }).ok, true);
  assert.equal(estado.equipamentos.itens.length, 0);
  assert.equal(painel.acao({ acao: 'equipamentoRemover', id }).ok, false);
  assert.equal(painel.dados().equipamentos.length, 0);
});

test('Casa G1: links colam só de loja conhecida e as marcações valem na releitura', () => {
  const { estado, painel } = montarCasa({});
  assert.equal(painel.acao({ acao: 'linkColar', link: 'https://loja-desconhecida.example/x', produto: 'Fone' }).ok, false);
  const c = painel.acao({ acao: 'linkColar', link: 'https://www.amazon.com.br/s?k=fone+de+ouvido', produto: 'Fone de ouvido' });
  assert.equal(c.ok, true);
  assert.equal(estado.linksCompra.length, 1);
  const id = estado.linksCompra[0].id;
  assert.equal(painel.acao({ acao: 'linkMarcar', id, situacao: 'comprei' }).ok, true);
  assert.equal(estado.linksCompra[0].situacao, 'comprei');
  assert.equal(painel.acao({ acao: 'linkMarcar', id, situacao: 'aberto' }).ok, true);
  assert.equal(estado.linksCompra[0].situacao, 'aberto');
  assert.equal(painel.acao({ acao: 'linkMarcar', id, situacao: 'descartado' }).ok, true);
  assert.equal(painel.acao({ acao: 'linkMarcar', id, situacao: 'estranha' }).ok, false);
  assert.equal(painel.dados().linksCompra.length, 1);
});

test('Casa G1: atualização dos apps responde e configura horários', () => {
  const { painel } = montarCasa({}, { apps: true });
  const a = painel.acao({ acao: 'appsAtualizar', alvo: 'tudo' });
  assert.equal(a.ok, true);
  assert.match(a.texto, /apps/);
  const h = painel.acao({ acao: 'appsHorarios', grupo: 'lojas', horarios: '7, 12, 18' });
  assert.equal(h.ok, true);
  assert.match(h.texto, /Horários/);
});

test('Casa G1: buscas de preço respondem e mudam a releitura', () => {
  const { mercado, painel } = montarCasa({});
  const item = mercado.acompanhar('Açúcar 1 kg');
  assert.ok(item);
  assert.equal(painel.acao({ acao: 'precoAlvo', id: item.id, alvo: '6,00' }).ok, true);
  assert.equal(painel.acao({ acao: 'precoAlvo', id: item.id, alvo: 'gratis' }).ok, false);
  assert.equal(painel.acao({ acao: 'precoAlvo', id: item.id, alvo: '' }).ok, true, 'alvo vazio remove');
  assert.equal(painel.acao({ acao: 'pausarProduto', id: item.id }).ok, true);
  assert.equal(mercado.listaPainel()[0].pausado, true);
  assert.equal(painel.acao({ acao: 'retomarProduto', id: item.id }).ok, true);
  assert.equal(mercado.listaPainel()[0].pausado, false);
  assert.equal(painel.acao({ acao: 'procurar', id: item.id }).ok, true);
  assert.equal(painel.acao({ acao: 'procurar', id: item.id }).ok, true, 'já na fila responde, não trava');
  assert.equal(painel.acao({ acao: 'procurarTudo' }).ok, true);
  assert.equal(painel.acao({ acao: 'pararProduto', id: item.id }).ok, true);
  assert.equal(mercado.listaPainel().length, 0);
  assert.equal(painel.acao({ acao: 'pararProduto', id: item.id }).ok, false);
  assert.equal(painel.dados().precos.length, 0);
});

test('Casa G1: vigia de anúncio confere e para; sem o site, o link fica no painel', () => {
  const { estado, painel } = montarCasa({ extras: { vigias: [{ id: 7, url: 'https://www.amazon.com.br/dp/B0ABCDEF12', alvo: 10 }] } });
  assert.equal(painel.acao({ acao: 'conferirVigia', id: 7 }).ok, true);
  assert.equal(painel.acao({ acao: 'conferirVigia', id: 99 }).ok, false);
  assert.equal(painel.acao({ acao: 'pararVigia', id: 7 }).ok, true);
  assert.equal(estado.extras.vigias.length, 0);
  assert.equal(painel.acao({ acao: 'pararVigia', id: 7 }).ok, false);
});

test('Casa G1: nomes próximos só juntam e separam com o toque do dono', () => {
  const { estado, extras, mercado, painel } = montarCasa({});
  extras.marcarEstoque('Tapioca 1kg', 'tem', { criar: true });
  const item = mercado.acompanhar('Massa tapioca 1kg');
  assert.equal(painel.acao({ acao: 'juntarProduto', id: item.id, destino: 'Tapioca 1kg' }).ok, true);
  assert.equal(mercado.listaPainel()[0].nome, 'tapioca 1kg');
  assert.equal(extras.listaEstoque().length, 1, 'estoque não duplica');
  assert.equal(painel.acao({ acao: 'juntarProduto', id: item.id, destino: 'Farinha' }).ok, false, 'só junta nome parecido');
  const separado = painel.acao({ acao: 'separarProduto', id: item.id });
  assert.equal(separado.ok, false, 'nome único não separa');
  extras.marcarEstoque('Molho de tomate', 'tem', { criar: true });
  extras.marcarEstoque('Sabão de lava-louça', 'tem', { criar: true });
  const junto = mercado.acompanhar('Molho de tomates, sabão de lava-loça');
  assert.ok(junto);
  const s = painel.acao({ acao: 'separarProduto', id: junto.id });
  assert.equal(s.ok, true);
  assert.match(s.texto, /Molho de tomates/);
  assert.match(s.texto, /Sabão de lava-louça/);
  assert.equal(extras.listaEstoque().length, 3, 'as partes viram itens do estoque');
  assert.equal(painel.acao({ acao: 'separarProduto', id: 9999 }).ok, false);
});

test('Casa G1: correção de nome aceita ou recusa e muda a releitura', () => {
  const { extras, painel } = montarCasa({});
  extras.marcarEstoque('heinz', 'tem', { criar: true });
  assert.equal(painel.acao({ acao: 'nomeCorrigir', nome: 'heinz' }).ok, true);
  assert.equal(extras.listaEstoque()[0].nome, 'Heinz');
  assert.equal(painel.acao({ acao: 'nomeCorrigir', nome: 'Zodrix especial' }).ok, false, 'sem sugestão não mexe');
  assert.equal(painel.acao({ acao: 'nomeRecusar', nome: 'Zodrix especial' }).ok, false);
  extras.marcarEstoque('cafe 500g', 'tem', { criar: true });
  assert.equal(painel.acao({ acao: 'nomeRecusar', nome: 'cafe 500g' }).ok, true);
  assert.equal(extras.listaEstoque().find((e) => e.nome === 'cafe 500g') !== undefined, true, 'recusar não renomeia');
});

test('Casa G1: edição de produto e apelido de loja salvam e aparecem', () => {
  const { estado, extras, mercado, painel } = montarCasa({});
  extras.marcarEstoque('Arroz branco', 'tem', { criar: true });
  const item = mercado.acompanhar('Arroz branco');
  const e = painel.acao({ acao: 'editarProduto', id: item.id, nomeAtual: 'Arroz branco', nome: 'Arroz branco 5 kg', marca: 'Camil', qtd: '5', un: 'kg' });
  assert.equal(e.ok, true);
  assert.equal(extras.listaEstoque()[0].nome, 'Arroz branco 5 kg');
  assert.equal(painel.acao({ acao: 'editarProduto', nomeAtual: 'Arroz branco 5 kg', nome: 'Farinha', qtd: '1', un: 'kg' }).ok, true, 'sem vigia, edita o estoque');
  assert.equal(extras.listaEstoque()[0].nome, 'Farinha');
  assert.equal(painel.acao({ acao: 'editarProduto', nomeAtual: 'Farinha', nome: '', qtd: '1', un: 'kg' }).ok, false);
  const a = painel.acao({ acao: 'lojaApelido', loja: 'Sol', apelido: 'Padaria da esquina' });
  assert.equal(a.ok, true);
  assert.equal(estado.apelidosLojas['sol'], 'Padaria da esquina');
  assert.equal(painel.acao({ acao: 'lojaApelido', loja: '', apelido: 'X' }).ok, false);
});

test('Casa G1: gasto sem categoria vira categoria e a releitura esvazia', () => {
  const { estado, painel } = montarCasa({ extras: { gastos: [{ id: 3, banco: true, valor: 40, cat: 'outros', dia: new Date().toISOString().slice(0, 10), estab: 'Mercado X' }] } });
  const antes = painel.dados().aExplicar;
  assert.equal(antes.length, 1);
  assert.equal(painel.acao({ acao: 'categoria', id: 3, cat: 'mercado' }).ok, true);
  assert.equal(estado.extras.gastos[0].cat, 'mercado');
  assert.equal(estado.extras.gastos[0].confirmado, true);
  assert.equal(painel.dados().aExplicar.length, 0);
  assert.equal(painel.acao({ acao: 'categoria', id: 99, cat: 'mercado' }).ok, false);
});

test('Casa G1: dinheiro, banco, busca e finanças respondem pelas suas ações', async () => {
  const { painel } = montarCasa({}, { contas: true, banco: true, busca: true, financas: true });
  assert.match(painel.acao({ acao: 'pagar', id: 5 }).texto, /marcada como paga/);
  assert.match(painel.acao({ acao: 'naoPagar', id: 5 }).texto, /Desfeito/);
  assert.equal(painel.acao({ acao: 'quitarMes', mes: '2026-12' }).ok, true);
  assert.match(painel.acao({ acao: 'novaConta', nome: 'Luz', valor: 90, dia: '10' }).texto, /criada/);
  assert.match(painel.acao({ acao: 'apagarConta', id: 5 }).texto, /apagado/);
  assert.match(painel.acao({ acao: 'editarConta', id: 5, nome: 'Luz' }).texto, /salva/);
  assert.match(painel.acao({ acao: 'recorrenciaConta', id: 5, modo: 'todo mês' }).texto, /Recorrência/);
  assert.equal(painel.acao({ acao: 'copiarMes' }).ok, true);
  assert.match(painel.acao({ acao: 'noCartao', nome: 'Luz', vai: true }).texto, /Anotado/);
  assert.match((await painel.acao({ acao: 'pedirConta', nome: 'Celesc' })).texto, /Pedi a conta de Celesc/);
  assert.match((await painel.acao({ acao: 'naoPedirConta', nome: 'Celesc' })).texto, /Anotado/);
  assert.match(painel.acao({ acao: 'contaNossa', nome: 'Maria', sim: true }).texto, /nossa/);
  assert.match(painel.acao({ acao: 'contaNossa', nome: 'Maria', sim: false }).texto, /Tiro/);
});

test('Casa G1: assistente e acompanhamentos respondem sem derrubar', async () => {
  const { estado, painel } = montarCasa({}, { avisos: true, proatividade: true });
  assert.equal(painel.acao({ acao: 'assistenteConfig', campo: 'maxProativosDia', valor: '5' }).ok, true);
  assert.equal(estado.assistenteCfg.maxProativosDia, 5);
  assert.equal(painel.acao({ acao: 'assistenteConfig', campo: 'qualquer', valor: '5' }).ok, false);
  assert.match(painel.acao({ acao: 'acompanhamentoEncerrar', id: 'a1' }).texto, /encerrado/);
  assert.match(painel.acao({ acao: 'acompanhamentoPausar', id: 'a1' }).texto, /pausado/);
  assert.match(painel.acao({ acao: 'acompanhamentoRetomar', id: 'a1' }).texto, /retomado/);
  assert.equal((await painel.acao({ acao: 'avisosLigar' })).ok, true);
  assert.equal((await painel.acao({ acao: 'avisoSilencio', tipo: 'mercado', valor: '2' })).ok, true);
  assert.equal((await painel.acao({ acao: 'avisoLimite', tipo: 'mercado', valor: '3' })).ok, true);
});

test('Casa G1: ação desconhecida e alvos inexistentes respondem erro, nunca exceção', () => {
  const { painel } = montarCasa({});
  assert.deepEqual(painel.acao({ acao: 'naoExiste' }), { ok: false, texto: 'ação desconhecida' });
  for (const c of [
    { acao: 'pagar', id: 1 }, { acao: 'categoria', id: 1, cat: 'mercado' }, { acao: 'explicar', id: 1 },
    { acao: 'estoqueQtd', nome: 'Nada', qtd: '1' }, { acao: 'loteNovo', nome: 'Nada', qtd: 1 },
    { acao: 'linkMarcar', id: 'x', situacao: 'comprei' },
    { acao: 'manutencaoRegistrar', id: 999, tipo: 'x' }, { acao: 'equipamentoEditar', id: 999 },
  ]) {
    const r = painel.acao(c);
    assert.equal(r.ok, false, JSON.stringify(c));
    assert.ok(r.texto, JSON.stringify(c));
  }
});

test('Casa G1: importar reposição no carrinho pula o que já está a caminho', () => {
  const { criarCompras } = require('./compras');
  const extras = { listaEstoque: () => [
    { nome: 'cafe', estado: 'acabou', qtd: 0, minimo: 1 },
    { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 1 },
  ] };
  const estado = { extras: { estoque: {} }, compras: { seq: 0, revisao: 0, itens: [], pedidos: [
    { id: 'p1', itens: [{ id: 1, nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', referencia: 'cafe', preco: 1000, url: 'https://www.amazon.com.br/dp/B012345678' } }],
      // Decisão do dono 21/12/2026: pedido sem leitura não é "a caminho"; fixture com leitura de envio (antes: anotado sem leitura)
      registros: [{ id: 'r1', loja: 'amazon', numero: 'AMZ1', situacao: 'anotado', em: Date.now(), leituraLoja: { situacao: 'confirmed', envio: 'shipped', pagamentos: ['approved'], em: Date.now() - 60000 } }] },
  ] } };
  const compras = criarCompras({ estado, salvarEstado() {}, extras, mercado: null, contas: null, navegador: null });
  const r = compras.acao({ acao: 'importar', revisao: 0 });
  assert.equal(r.ok, true);
  assert.match(r.texto, /1 item importado/);
  assert.ok(estado.compras.itens.some((i) => i.nome === 'arroz'));
  assert.ok(!estado.compras.itens.some((i) => i.nome === 'cafe'), 'café já está a caminho');
});
