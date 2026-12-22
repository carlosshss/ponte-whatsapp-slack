'use strict';
// f11-2 — aba Dinheiro pelo protótipo: Mês, Contas, Extrato (com Classificar) e Longo prazo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');

const contas = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ n, nome: 'Conta ' + n, valor: 100 + n, vence: '2027-01-0' + n, fixo: n % 2 === 0 }));
const dados = () => ({
  resumo: { mes: '2026-12' }, meses: [], combustivel: [], gastos: { itens: [] }, banco: {},
  totais: { faltaPagar: { total: 2822.34, quantidade: 7, ate: '2027-01-20', rotulo: 'até 20/01', contas },
    podeGastar: { valor: 12083.62, saldo: 14905.96 },
    mes: { rotulo: 'dezembro de 2026', entrou: 15980.09, saiu: 8579.46, sobra: 7400.63 },
    categorias: [{ nome: 'casa', total: 2746.48, teto: 2500 }, { nome: 'mercado', total: 963.33, teto: 1200 }, { nome: 'carro', total: 300, teto: null }],
    semCategoria: { quantidade: 15, total: 959.71 }, gastoCasa: 2746.48 },
  dia: { categorias: [['casa', 'Casa'], ['mercado', 'Mercado']], aExplicar: [{ id: 'g1', nome: 'Milium Loja 24', valor: 300.52, acao: 'explicar' }, { id: 'g2', nome: 'Panvel', valor: 179.99, acao: 'explicar' }],
    contas: { aPagar: contas.map((c) => ({ n: c.n, nome: c.nome, valor: c.valor, data: c.vence, recorrencia: { modo: 'mensal' } })), aReceber: [], feitas: [{ n: 9, nome: 'Luz', valor: 80, tipo: 'despesa', pago: true, pagaEm: '2026-12-05', data: '2026-12-05' }],
      anteriores: [], atrasadas: [], cartoes: { lista: [], parcelas: [{ nome: 'Jim.com', cartao: 'Caixa Visa', valor: 84.39, numero: 4, total: 10, resta: 506.34 }], total: 0 },
      financiamentos: [{ nome: 'NPMCMV IMOVEL NOVO', saldoDevedor: 284098.5, pagas: 9, total: 412, valor: 2116.48, paga: true }] },
    livre: { guardado: 0.01, guardados: [] }, projecao: null } });
const montar = (hash) => { const app = carregarApp(hash); const d = dados(); return { app, d, tela: (parte = 'mes', apelido = parte) => app.ctx.telaDinheiro(d, parte, apelido) }; };

test('f11-2 a) as funções de cada sub-aba estão expostas', () => {
  const { app } = montar('#dinheiro/mes');
  for (const f of ['desenharDinheiroMes', 'desenharDinheiroContas', 'desenharDinheiroExtrato', 'desenharDinheiroLongoPrazo']) assert.equal(app.definir('typeof ' + f), 'function', f);
});

test('f11-2 b) Mês: Pode gastar agora no topo, Entrou/Saiu/Sobra e Falta pagar com 5 itens e Paguei', () => {
  const { tela } = montar('#dinheiro/mes');
  const t = texto(tela('mes'));
  assert.match(t, /Pode gastar agora[\s\S]*12\.083,62/);
  assert.match(t, /Saldo atual − R\$\s*2\.822,34 que falta pagar até 20\/01[\s\S]*Saldo atual[\s\S]*14\.905,96/);
  assert.match(t, /Entrou[\s\S]*15\.980,09[\s\S]*Saiu[\s\S]*8\.579,46[\s\S]*Sobra prevista[\s\S]*7\.400,63/);
  assert.match(t, /Falta pagar · até 20\/01[\s\S]*2\.822,34[\s\S]*Ver as 7/);
  const linhas = comClasse(tela('mes'), 'item-linha').filter((n) => /Conta \d/.test(n.textContent));
  assert.equal(linhas.length, 5);
  assert.equal(doTipo(linhas, 'button').filter((b) => b.textContent === 'Paguei').length, 5);
  assert.match(t, /Para onde foi em dezembro[\s\S]*Casa[\s\S]*passou do teto[\s\S]*teto R\$\s*2\.500,00/);
  assert.match(t, /15 gastos sem categoria[\s\S]*959,71[\s\S]*Classificar/);
});

test('Mês: "De onde veio" lista cada entrada que forma o Entrou; sem detalhe avisa em vez de inventar', () => {
  const { app, d } = montar('#dinheiro/mes');
  const bloco = () => texto(comClasse(app.ctx.telaDinheiro(d, 'mes', 'mes'), 'din-pn-bloco').find((b) => /De onde veio/.test(b.textContent)));
  d.totais.mes.entradas = [{ nome: 'Salario', valor: 8283, nota: 'caiu 04/12' }, { nome: 'Bonificação', valor: 7697.09, nota: 'caiu 18/12' }];
  assert.match(bloco(), /De onde veio em dezembro[\s\S]*15\.980,09[\s\S]*Sal[aá]rio[\s\S]*8\.283,00[\s\S]*caiu 04\/12[\s\S]*Bonificação[\s\S]*7\.697,09/);
  d.totais.mes.entradas = null;
  assert.match(bloco(), /Sem o detalhe das entradas agora/);
  assert.doesNotMatch(bloco(), /R\$\s*0,00/);
});

test('Mês: tocar numa linha abre as movimentações dela numa janela; gastos vêm da lista do mês', async () => {
  const { app, d } = montar('#dinheiro/mes');
  Object.assign(d.totais.mes, { mes: '2026-12', entradas: [{ nome: 'Salário', valor: 8283, nota: 'caiu 04/12', mov: { data: '2026-12-04', valor: 8283, conta: 'Nubank', descricao: 'Transferência Recebida' } }, { nome: 'VR', valor: 800, nota: 'previsto' }] });
  app.ctx.URLSearchParams = URLSearchParams;
  app.definir(`globalThis.janelas = []; globalThis.pedidos = []; globalThis.resposta = null;
    abrirJanelaDetalhe = (o) => { janelas.push(o); return janelaDetalhe = { fechar() {} }; };
    api = async (rota) => { pedidos.push(rota); if (!resposta) throw new Error('fora'); return resposta; };`);
  const linha = (nome) => comClasse(app.ctx.telaDinheiro(d, 'mes', 'mes'), 'din-cat-abre').find((b) => b.textContent.includes(nome));
  clicar(linha('Salário'));
  let j = app.ctx.janelas.at(-1); assert.match(texto(j.corpo), /Transferência Recebida[\s\S]*04\/12 · Nubank[\s\S]*8\.283,00/);
  clicar(linha('VR')); assert.match(texto(app.ctx.janelas.at(-1).corpo), /Ainda não caiu/);
  const esperar = () => new Promise((ok) => setTimeout(ok, 5));
  clicar(linha('Mercado')); await esperar();
  assert.equal(app.ctx.pedidos[0], '/api/dados?area=gastos&gastosMes=2026-12&gastosCat=mercado&gastosTodos=1');
  j = app.ctx.janelas.at(-1); assert.match(texto(j.corpo), /Não consegui ler[\s\S]*Tentar de novo/);
  app.definir(`resposta = { gastos: { total: 3, itens: [{ id: 7, dia: '2026-12-10', valor: 50.5, desc: 'Mercado Um', cartao: '', banco: true, detalhe: 'às 10:20, débito' }, { id: 8, dia: '2026-12-10', valor: -5, desc: 'Mercado Um' }, { id: 9, dia: '2026-12-02', valor: null, desc: 'Feira' }] } }`);
  clicar(doTipo([j.corpo], 'button')[0]); await esperar();
  const t = texto(j.corpo);
  assert.match(t, /3 movimentações[\s\S]*10\/12[\s\S]*Mercado Um[\s\S]*10:20[\s\S]*50,50[\s\S]*estorno[\s\S]*02\/12[\s\S]*Feira[\s\S]*sem valor/);
});

test('f11-2 c) sem `totais` não inventa zero: mostra "Não disponível"', () => {
  const { app, d } = montar('#dinheiro/mes');
  delete d.totais;
  const t = texto(app.ctx.telaDinheiro(d, 'mes', 'mes'));
  assert.match(t, /Pode gastar agora[\s\S]*Não disponível/);
  assert.doesNotMatch(t.split('ⓘ')[0], /R\$\s*0,00/);
});

test('f11-2 d) Contas: A pagar com total do mesmo número, janela Nova conta e ⋯ com confirmação ao apagar', () => {
  const { app, tela } = montar('#dinheiro/contas');
  const nos = tela('mes', 'contas');
  const t = texto(nos);
  assert.match(t, /A pagar · 7[\s\S]*Pagas · 1[\s\S]*Meses anteriores/);
  assert.match(t, /Total a pagar até 20\/01: [\s\S]*2\.822,34/);
  assert.equal(comClasse(nos, 'din-linha-conta').length, 7);
  clicar(doTipo(nos, 'button').find((b) => b.textContent === '+ Nova conta'));
  assert.match(texto(app.ctx.document.body), /Nova conta/);
  assert.match(texto(app.ctx.document.body), /Despesa \(conta a pagar\)/);
  app.definir('janelaDetalhe.fechar()');
  clicar(doTipo(nos, 'button').find((b) => b.getAttribute('aria-label') === 'Mais opções de Conta 1'));
  const janela = texto(app.ctx.document.body);
  assert.match(janela, /Apagar esta conta/);
  const apagar = doTipo(app.ctx.document.body, 'button').find((b) => b.textContent === 'Apagar esta conta');
  assert.ok(apagar.classList.contains('btn-perigo'));
});

test('f11-2 e) Extrato: fila Classificar com janela de um gasto por vez', () => {
  const { app, tela } = montar('#dinheiro/extrato');
  const nos = tela('mes', 'extrato');
  assert.match(texto(nos), /15 gastos sem categoriaR\$\s*959,71[\s\S]*Classificar agora/);
  clicar(doTipo(nos, 'button').find((b) => b.textContent === 'Classificar agora'));
  const j = texto(app.ctx.document.body);
  assert.match(j, /Classificar gastos[\s\S]*300,52[\s\S]*Milium Loja 24 · 1 de 2/);
  assert.match(j, /Casa[\s\S]*Mercado[\s\S]*Ignorar este gasto[\s\S]*Pular/);
  clicar(doTipo(app.ctx.document.body, 'button').find((b) => b.textContent === 'Pular'));
  assert.match(texto(app.ctx.document.body), /Panvel · 1 de 2/);
});

test('f11-2 f) Longo prazo: financiamento da casa, compras parceladas e reservas, sem jargão', () => {
  const { tela } = montar('#dinheiro/longo-prazo');
  const t = texto(tela('longo-prazo')), acima = t.split('Detalhes do contrato')[0]; // o que é técnico fica recolhido em "Detalhes"
  assert.match(t, /Financiamento da casa[\s\S]*Quanto falta pagar[\s\S]*284\.098,50[\s\S]*Faltam 403 de 412/);
  assert.match(t, /Compras parceladas[\s\S]*Jim\.com[\s\S]*parcela 4 de 10/);
  assert.match(t, /Reservas[\s\S]*Nada guardado ainda/);
  for (const jargao of [/Saldo devedor registrado/, /conciliad/i, /evidência/i, /universo/i, /vínculo/i]) assert.doesNotMatch(acima, jargao);
});

test('f11-2 g) o Mês não repete o jargão do relatório e mostra Gastos da casa e Economia em um bloco cada', () => {
  const { tela } = montar('#dinheiro/mes');
  const nos = tela('mes'), t = texto(nos);
  for (const jargao of [/Leitura por fonte/, /Origem e atualização/, /Planejado x realizado/, /Conciliada no banco/]) assert.doesNotMatch(t.replace(/ⓘ Como calculamos[\s\S]*?(?=Falta pagar)/, ''), jargao);
  assert.deepEqual(doTipo(nos, 'details').filter((n) => n.classList.contains('din-bloco')).map((n) => n.dataset.dobra), []);
  assert.match(t, /Gastos da casa[\s\S]*Definir orçamento[\s\S]*Economia das compras/);
});

test('f11-2 h) classes novas só na seção f11-dinheiro no fim do app.css', () => {
  const css = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');
  const i = css.indexOf('/* f11-dinheiro */');
  assert.ok(i > 0);
  assert.equal(css.indexOf('.din-hero'), css.indexOf('.din-hero', i), 'classes din-hero só depois do marcador');
  for (const c of ['.din-pn-bloco', '.din-esb', '.din-trilha', '.din-seg', '.din-fin-valor']) assert.ok(css.indexOf(c) > i, c);
});

// ---------- Dinheiro simples: uma resposta por bloco, detalhe em janela ----------
const quieto = (app) => { app.ctx.URLSearchParams = URLSearchParams; app.ctx.desenhar = () => { app.redesenhos = (app.redesenhos || 0) + 1; }; app.definir("csrf = 'c1'; D = {};"); return app; };
const passo = () => new Promise((r) => setImmediate(r));
const extratoFalso = (mais = {}) => ({ itens: [
  { id: 'b:1', data: '2026-12-20', descricao: 'Mercado Sol', conta: 'Banco Alfa', categoria: 'mercado', centavos: -5110, classe: 'despesa' },
  { id: 'b:2', data: '2026-12-20', descricao: 'Pix recebido', conta: 'Banco Alfa', centavos: 40000, classe: 'receita' },
  { id: 'b:3', data: '2026-12-19', descricao: 'Feira', centavos: null, procedencia: 'desconhecido', fora: 'sem-valor' }],
total: 3, pagina: 1, paginas: 1, filtros: {}, avisos: [], fontes: { extrato: { estado: 'real' }, gastos: { estado: 'real' } }, parcelasFuturas: null,
resumo: { receitas: { centavos: 40000, quantidade: 1 }, despesas: { centavos: -5110, quantidade: 1 }, saldo: { centavos: 34890 }, parcial: true, semValor: 1, fora: { 'entre-contas': { centavos: 7000, quantidade: 2 } } }, ...mais });
const comExtrato = (app, painel) => { app.ctx.__p = painel; app.definir('extratoPainel = { consulta: consultaExtrato(), ...globalThis.__p };'); };

test('Extrato: entrar em #dinheiro/extrato (e nos nomes antigos) pede o extrato; antes ele nunca era pedido e o "Carregando" ficava para sempre', () => {
  for (const hash of ['#dinheiro/extrato', '#dinheiro/gastos', '#dinheiro/banco']) assert.equal(montar(hash).app.definir('naTelaDoExtrato()'), true, hash);
  for (const hash of ['#dinheiro/mes', '#dinheiro/contas', '#dinheiro/longo-prazo', '#casa/lista']) assert.equal(montar(hash).app.definir('naTelaDoExtrato()'), false, hash);
});

test('Extrato: pedido da sessão anterior não segura o da sessão nova', async () => {
  const app = quieto(montar('#dinheiro/extrato').app), fim = [];
  app.ctx.api = () => new Promise((ok) => fim.push(ok));
  app.definir('carregarExtrato(); carregarExtrato();');
  assert.equal(fim.length, 1, 'o mesmo pedido é reaproveitado na mesma sessão');
  app.definir("csrf = 'c2'; carregarExtrato();");
  assert.equal(fim.length, 2, 'sessão nova faz o próprio pedido');
  fim[0](extratoFalso({ total: 99 })); await passo();
  assert.equal(app.definir('extratoPainel.dados'), null, 'a resposta da sessão velha é descartada');
  fim[1](extratoFalso()); await passo();
  assert.equal(app.definir('extratoPainel.situacao'), 'pronto');
});

test('Extrato: carregando parece uma lista e avisa quem usa leitor de tela; a falha oferece "Tentar de novo"', async () => {
  const { app, tela } = montar('#dinheiro/extrato'); quieto(app);
  const cinza = comClasse(tela('mes', 'extrato'), 'din-esqueleto')[0];
  assert.equal(cinza.attrs.role, 'status'); assert.match(cinza.textContent, /Carregando o extrato…/);
  assert.equal(comClasse(cinza, 'esq-linha').length, 6);
  let pedidos = 0; app.ctx.api = async () => { pedidos++; if (pedidos === 1) throw new Error('fora do ar'); return extratoFalso(); };
  app.definir('carregarExtrato()'); await passo();
  const falha = comClasse(tela('mes', 'extrato'), 'din-falha')[0];
  assert.equal(falha.attrs.role, 'alert'); assert.match(falha.textContent, /Não consegui carregar o extrato\./);
  clicar(doTipo(falha, 'button').find((b) => b.textContent === 'Tentar de novo'));
  assert.equal(comClasse(tela('mes', 'extrato'), 'din-esqueleto').length, 1, 'volta a lista cinza enquanto tenta');
  await passo();
  assert.equal(pedidos, 2); assert.match(texto(tela('mes', 'extrato')), /Mercado Sol/);
  comExtrato(app, { situacao: 'pronto', dados: { carregando: true }, desde: Date.now() - 60000 });
  assert.match(texto(tela('mes', 'extrato')), /O banco está demorando[\s\S]*Tentar de novo[\s\S]*Carregando o extrato…/);
});

test('Extrato: só busca, mês e "Filtros" à vista; lista por dia; o resto abre em janela', () => {
  const { app, tela } = montar('#dinheiro/extrato'); quieto(app);
  comExtrato(app, { situacao: 'pronto', dados: extratoFalso() });
  let nos = tela('mes', 'extrato');
  const barra = comClasse(nos, 'din-barra')[0], filtros = comClasse(barra, 'din-filtros')[0], abrir = comClasse(barra, 'din-abre-filtros')[0];
  assert.deepEqual(barra.children.map((n) => n.attrs['data-foco'] || n.attrs.id), ['extrato-q', 'extrato-mes', 'filtros-extrato', 'filtros-extrato'], 'sem "Limpar" quando não há filtro');
  assert.equal(filtros.hidden, true); assert.equal(abrir.textContent, 'Filtros'); assert.equal(abrir.attrs['aria-expanded'], 'false');
  clicar(abrir); assert.equal(filtros.hidden, false); assert.equal(abrir.attrs['aria-expanded'], 'true');
  const t = texto(nos);
  assert.equal(t.split('51,10').length - 1, 2, 'total uma vez e a linha uma vez');
  assert.match(t, /20\/12, domingo[\s\S]*Mercado Sol[\s\S]*Pix recebido[\s\S]*19\/12, sábado[\s\S]*Feira[\s\S]*sem valor/);
  assert.match(t, /total parcial: 1 sem valor/); assert.doesNotMatch(t, /R\$\s*0,00/);
  clicar(doTipo(nos, 'button').find((b) => /^Fora do total/.test(b.textContent)));
  assert.match(texto(app.ctx.document.body), /Entre suas contas[\s\S]*70,00[\s\S]*o dinheiro só mudou de lugar/);
  // banco nunca lido e lista vazia: "Não disponível", nunca zero
  const zero = { centavos: 0, quantidade: 0 };
  comExtrato(app, { situacao: 'pronto', dados: extratoFalso({ itens: [], total: 0, fontes: { extrato: { estado: 'desconhecido', em: null }, gastos: { estado: 'real' } }, resumo: { receitas: zero, despesas: zero, saldo: zero, fora: {} } }) });
  const vazia = texto(tela('mes', 'extrato'));
  assert.match(vazia, /O banco ainda não foi lido[\s\S]*Entrou\s*Não disponível[\s\S]*Nenhum lançamento neste período/); assert.doesNotMatch(vazia, /R\$\s*0,00/);
  // com filtros: a contagem aparece no botão e "Limpar" volta ao mês atual
  app.rascunhos.set('extrato-fonte', 'cartao'); app.rascunhos.set('extrato-indicador', 'despesas');
  comExtrato(app, { situacao: 'pronto', dados: extratoFalso({ filtros: { indicador: 'despesas' } }) });
  nos = tela('mes', 'extrato');
  assert.equal(comClasse(nos, 'din-abre-filtros')[0].textContent, 'Filtros · 2');
  app.ctx.api = () => new Promise(() => {});
  clicar(doTipo(nos, 'button').find((b) => b.textContent === 'Limpar'));
  assert.equal(app.rascunhos.get('extrato-fonte'), undefined); assert.equal(app.rascunhos.get('extrato-indicador'), undefined);
});

test('Extrato: uma lista por vez; cada endereço antigo abre a sua', () => {
  const vistas = { extrato: 'Entradas e saídas', gastos: 'Só gastos', banco: 'Por mês' };
  for (const [apelido, nome] of Object.entries(vistas)) {
    const { app, tela } = montar('#dinheiro/' + apelido); quieto(app);
    comExtrato(app, { situacao: 'pronto', dados: extratoFalso() });
    const nos = tela('mes', apelido), marcado = doTipo(comClasse(nos, 'din-seg')[0], 'button').filter((b) => b.attrs['aria-pressed'] === 'true');
    assert.deepEqual(marcado.map((b) => b.textContent), [nome]);
    assert.equal(comClasse(nos, 'din-lista').length, apelido === 'banco' ? 0 : 1);
    assert.equal(/Mercado Sol/.test(texto(nos)), apelido === 'extrato', 'os gastos anotados não se misturam com o extrato');
    clicar(doTipo(nos, 'button').find((b) => b.textContent === 'Só gastos'));
    assert.match(texto(comClasse(tela('mes', apelido), 'din-gastos-total')), /Nenhum gasto/);
  }
});

test('Mês: Gastos da casa em um bloco, mês por nome, com e sem orçamento', () => {
  const { app, d, tela } = montar('#dinheiro/mes');
  const bloco = (orc) => { d.dia.orcamento = orc; return comClasse(tela('mes'), 'din-casa')[0]; };
  const linhas = [{ categoria: 'alimentacao', previsto: 0, realizado: 1615.3, restante: 0 }];
  const sem = bloco({ mes: '2026-12', total: { realizado: 1615.3, comprometido: 0, previsto: 0, restante: 0 }, linhas, aClassificar: { quantidade: 6, total: 422.48, itens: [] } });
  assert.match(texto(sem), /Gastos da casa[\s\S]*Dezembro de 2026[\s\S]*1\.615,30[\s\S]*Sem orçamento definido[\s\S]*Definir orçamento[\s\S]*6 gastos para classificar · R\$\s*422,48/);
  assert.doesNotMatch(texto(sem), /2026-12/); assert.equal(comClasse(sem, 'din-trilha').length, 0, 'sem orçamento não há barra');
  assert.equal(comClasse(sem, 'btn-principal').length, 1, 'uma ação principal');
  const com = bloco({ mes: '2026-12', total: { realizado: 1615.3, comprometido: 0, previsto: 2000, restante: 384.7 }, linhas: [{ ...linhas[0], definido: true, previsto: 2000, restante: 384.7 }] });
  assert.match(texto(com), /Sobram R\$\s*384,70 do orçamento de R\$\s*2\.000,00/); assert.equal(comClasse(com, 'din-enche')[0].attrs.style, 'width:81%');
  const passou = bloco({ mes: '2026-12', total: { realizado: 1615.3, comprometido: 0, previsto: 1500, restante: -115.3 }, linhas: [{ ...linhas[0], definido: true, previsto: 1500, restante: -115.3 }] });
  assert.match(texto(passou), /Passou R\$\s*115,30 do orçamento/);
  assert.match(texto(bloco(undefined)), /Não disponível/); assert.doesNotMatch(texto(bloco(undefined)), /R\$\s*0,00/);
  // trocar de mês força o redesenho (a tela é comparada pelos dados, que não mudaram)
  const nos = bloco({ mes: '2026-12', total: { realizado: 1, comprometido: 0, previsto: 0, restante: 0 }, linhas }); quieto(app);
  app.definir("telaAtual = 'algo'"); clicar(doTipo(nos, 'button').find((b) => b.attrs['aria-label'] === 'Mês anterior'));
  assert.equal(app.rascunhos.get('orc-ver'), '2026-11'); assert.equal(app.definir('telaAtual'), ''); assert.equal(app.redesenhos, 1);
});

test('Contas e Longo prazo: Paguei é a ação de cada linha; cartões, contrato e fontes abrem em janela', () => {
  const { app, tela } = montar('#dinheiro/contas'), nos = tela('contas');
  assert.equal(doTipo(nos, 'button').filter((b) => b.textContent === 'Paguei').length, 7);
  assert.match(texto(nos), /Total a pagar até 20\/01: R\$\s*2\.822,34/);
  assert.equal(doTipo(nos, 'details').length, 0);
  clicar(doTipo(nos, 'button').find((b) => /Faturas, compras e parcelas/.test(b.attrs['aria-label'] || b.textContent)));
  assert.match(texto(app.ctx.document.body), /Cartões e faturas[\s\S]*Jim\.com/);
  const lp = montar('#dinheiro/longo-prazo'), n2 = lp.tela('longo-prazo');
  assert.match(texto(n2), /Mais detalhes[\s\S]*Contrato do financiamento/);
  clicar(doTipo(n2, 'button').find((b) => /Contrato do financiamento/.test(b.attrs['aria-label'] || b.textContent)));
  assert.match(texto(lp.app.ctx.document.body), /Contrato do financiamento[\s\S]*284\.098,50/);
});
