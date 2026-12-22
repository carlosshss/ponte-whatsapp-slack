'use strict';
// f11-3 — Casa pelo protótipo: Lista por loja, Pedidos e janela do item. Fixture anonimizada, relógio fixo, sem rede.
// Os números vêm do payload (contagens, totais, entregas); a tela só agrupa e mostra.
const test = require('node:test');
const assert = require('node:assert/strict');
const { contagemCasa } = require('./contagem-casa');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');

const AGORA = Date.parse('2026-12-21T09:30:00-03:00');
const falta = (nome) => ({ nome, estado: 'acabou', qtd: 0, minimo: 1, emFalta: true });
const preco = (nome, loja, valor, extra = {}) => ({ nome, loja, lojaNome: loja === 'fort' ? 'Fort Atacadista' : 'Shopee', preco: valor, balde: 'confirmado', estadoCotacao: 'compativel',
  precoReferencia: 'R$ 4,98 o kg', quando: AGORA - 3600000, link: 'https://exemplo.example/' + encodeURIComponent(nome), ...extra });
const FORT = ['Café 500 g', 'Arroz 5 kg', 'Feijão 1 kg', 'Leite em pó 400 g', 'Creme de leite', 'Macarrão', 'Farinha', 'Sal grosso'];
const SHOPEE = ['Alho triturado', 'Tempero pronto', 'Sabão líquido'];
const SEM = ['Café solúvel', 'Ração de gato', 'Desinfetante'];
const ESTOQUE = [...FORT, ...SHOPEE, ...SEM].map(falta).concat([{ nome: 'Açúcar', estado: 'tem', qtd: 3, minimo: 1, emFalta: false }]);
const ENTREGAS = [
  { id: 'e1', loja: 'shopee', lojaNome: 'Shopee', etapa: 'desconhecida', numero: 'BR2200000002W', origem: 'gmail', origens: ['gmail'], pedido: 'aaaaaaaaaa', pedidoEm: Date.parse('2026-12-14T12:00:00-03:00'), atrasoDias: 0 },
  { id: 'e2', loja: 'shopee', lojaNome: 'Shopee', etapa: 'desconhecida', numero: 'S20', origem: 'gmail', origens: ['gmail'], pedidoEm: Date.parse('2026-12-13T12:00:00-03:00'), atrasoDias: 0 },
  { id: 'e3', loja: 'shopee', lojaNome: 'Shopee', etapa: 'enviado', rastreio: 'AA123456789BR', origem: 'correios', origens: ['correios'], pedidoEm: Date.parse('2026-12-12T12:00:00-03:00'), atrasoDias: 0 },
  { id: 'e4', loja: 'shopee', lojaNome: 'Shopee', etapa: 'entregue', origem: 'gmail', origens: ['gmail'], pedidoEm: Date.parse('2026-12-01T12:00:00-03:00'), atrasoDias: 0 },
];
const LINKS = [
  { id: 'l1', loja: 'mercadolivre', lojaNome: 'Mercado Livre', pedido: 'Suco em pó', titulo: 'Suco em pó', preco: 8, unitario: { valor: 0.4, rotulo: 'litro' }, situacao: 'aberto', tipo: 'produto', link: 'https://exemplo.example/suco', salvoEm: AGORA },
  { id: 'l2', loja: 'shopee', lojaNome: 'Shopee', pedido: 'Suco em pó', titulo: 'Suco em pó', preco: 30.94, situacao: 'aberto', tipo: 'produto', link: 'https://exemplo.example/suco2', salvoEm: AGORA },
  { id: 'l3', loja: 'shopee', lojaNome: 'Shopee', pedido: 'Antigo', titulo: 'Antigo', preco: 5, situacao: 'comprei', tipo: 'produto', link: 'https://exemplo.example/a', salvoEm: AGORA },
];
function payload({ totais, orcamento } = {}) {
  const precosDaLista = [...FORT.map((n, i) => preco(n, 'fort', 10 + i, i === 0 ? { tom: 'bom' } : {})), ...SHOPEE.map((n, i) => preco(n, 'shopee', 11 + i))];
  const cc = contagemCasa({ estoque: ESTOQUE, ofertas: { ofertas: [], porItem: [], fontes: [] }, agora: AGORA });
  const dia = { estoque: ESTOQUE, precos: [], precosDaLista, contagens: cc, ofertasLocais: { ofertas: [], porItem: [], fontes: [], ultimaLeitura: 0 },
    entregas: { lista: ENTREGAS, contagem: { total: 4, aCaminho: 1, atrasados: 0, semStatus: 2, entregues: 1 } }, linksCompra: LINKS, lidoEm: AGORA, ...(orcamento ? { orcamento } : {}) };
  return { dia, encomendas: [], maisCompra: [], avisos: [], ...(totais ? { totais } : {}) };
}
const TOTAIS = { gastoCasa: 2746.48, mes: { rotulo: 'dezembro de 2026' } };
const ORCAMENTO = { mes: '2026-12', total: { realizado: 2700, comprometido: 46.48 }, linhas: [] };
const telas = (d, hash = '#casa/falta') => {
  const app = carregarApp(hash);
  app.definir('globalThis.__f11 = { desenharCasaLista, desenharCasaPedidos }');
  return { app, ...app.ctx.__f11 };
};
const linhasDe = (no) => comClasse(no, 'item-linha');
const nomeDe = (l) => comClasse(l, 'item-linha-nome')[0].textContent;
const cartaoDa = (tela, loja) => comClasse(tela, 'casa-loja-cartao').find((c) => c.dataset.loja === loja);
const janelaFalsa = (app) => { app.ctx.URL = URL; /* o navegador tem URL; o contexto de teste não */ return app.definir('abrirJanelaDetalhe = (o) => { (globalThis.__janelas = globalThis.__janelas || []).push(o); return { fechar() { globalThis.__fechou = true; } }; }'); };
const abrir = (linha) => clicar(doTipo(linha, 'button').find((b) => b.classList.contains('item-linha-abrir')));

test('f11-3 a) as duas subtelas são funções expostas e abaCasa usa as mesmas', () => {
  const { app, desenharCasaLista, desenharCasaPedidos } = telas(payload({ totais: TOTAIS }));
  assert.equal(typeof desenharCasaLista, 'function');
  assert.equal(typeof desenharCasaPedidos, 'function');
  const d = payload({ totais: TOTAIS });
  assert.equal(texto(app.abaCasa(d, 'falta', '', '')), texto(desenharCasaLista(d, '')));
  assert.equal(texto(app.abaCasa(d, 'compras', '', '')), texto(desenharCasaPedidos(d, '')));
});

test('f11-3 b) Lista: cabeçalho com a contagem do servidor e o gasto do totais; sub-abas Lista e Pedidos; sem a linha técnica "Dados da casa lidos"', () => {
  const d = payload({ totais: TOTAIS, orcamento: ORCAMENTO });
  const { desenharCasaLista } = telas(d);
  const tela = desenharCasaLista(d, '');
  const cab = comClasse(tela, 'casa-cabecalho')[0].textContent;
  assert.match(cab, /^Casa/);
  assert.match(cab, new RegExp(d.dia.contagens.emFalta.total + ' itens para repor'));
  assert.match(cab, new RegExp(d.dia.contagens.precos.confirmados + ' com preço'));
  assert.match(cab, /gasto da casa em dezembro: R\$\s2\.746,48/);
  assert.deepEqual(doTipo(comClasse(tela, 'casa-nav'), 'a').map((a) => a.textContent.replace(/\d+$/, '')), ['Lista', 'Pedidos']);
  assert.doesNotMatch(texto(tela), /Dados da casa lidos|Leitura por fonte/);
  assert.deepEqual(doTipo(comClasse(tela, 'casa-chips'), 'button').map((b) => b.textContent), ['Por loja', 'Por nome', 'Tudo em casa']);
  assert.ok(doTipo(tela, 'button').some((b) => b.textContent === '+ Item'), 'o botão + Item está no cabeçalho');
});

test('f11-3 c) o gasto da casa é o total conhecido do orçamento, o mesmo do Dinheiro; sem orçamento válido, não aparece', () => {
  const orcamento = { mes: '2026-12', total: { realizado: 1000, comprometido: 183.43 }, linhas: [] };
  const cabecalho = (d) => comClasse(telas(d).desenharCasaLista(d, ''), 'casa-cabecalho')[0].textContent;
  assert.match(cabecalho(payload({ totais: { ...TOTAIS, gastoCasa: 555.5 }, orcamento })), /em dezembro: R\$\s1\.183,43/, 'o orçamento manda; totais.gastoCasa é só a categoria "casa"');
  assert.match(cabecalho(payload({ orcamento })), /em dezembro: R\$\s1\.183,43/);
  assert.doesNotMatch(cabecalho(payload()), /gasto da casa/);
});

test('casa: categoria "casa" zerada não vira gasto zero; Pedidos mostra os R$ 1.615,30 do orçamento no cabeçalho e no cartão', () => {
  const d = payload({ totais: { ...TOTAIS, gastoCasa: 0 }, orcamento: { mes: '2026-12', total: { realizado: 1500.1, comprometido: 115.2 }, linhas: [] } });
  const tela = telas(d, '#casa/compras').desenharCasaPedidos(d, '');
  assert.match(comClasse(tela, 'casa-cabecalho')[0].textContent, /gasto da casa em dezembro: R\$\s1\.615,30/);
  assert.match(texto(comClasse(tela, 'casa-gasto')), /R\$\s1\.615,30/);
});

test('casa: orçamento que falhou, ausente ou com mês inválido não mostra valor nenhum (nem zero nem totais.gastoCasa); zero de verdade aparece', () => {
  const total = { realizado: 1500.1, comprometido: 115.2 };
  for (const orcamento of [{ falhou: true, motivo: 'sem leitura', mes: '2026-12', total }, undefined, { mes: '', total }, { mes: '2026-13', total }, { mes: '2026-12' }]) {
    const d = payload({ totais: TOTAIS, orcamento });
    const { desenharCasaLista, desenharCasaPedidos } = telas(d);
    const pedidos = desenharCasaPedidos(d, '');
    for (const tela of [desenharCasaLista(d, ''), pedidos]) assert.doesNotMatch(comClasse(tela, 'casa-cabecalho')[0].textContent, /gasto da casa|R\$/);
    assert.equal(comClasse(pedidos, 'casa-gasto').length, 0);
  }
  const zero = payload({ orcamento: { mes: '2026-12', total: { realizado: 0, comprometido: 0 }, linhas: [] } });
  assert.match(comClasse(telas(zero).desenharCasaPedidos(zero, ''), 'casa-cabecalho')[0].textContent, /gasto da casa em dezembro: R\$\s0,00/);
});

test('f11-3 d) Lista por loja: um cartão por loja (maior primeiro), 5 linhas, "Ver os N", Sem preço ainda, cada linha com preço e "Comprei"', () => {
  const d = payload({ totais: TOTAIS });
  const tela = telas(d).desenharCasaLista(d, '');
  const cartoes = comClasse(comClasse(tela, 'casa-lojas')[0], 'casa-loja-cartao');
  assert.deepEqual(cartoes.map((c) => c.dataset.loja), ['Fort Atacadista', 'Shopee', 'sem-preco']);
  const fort = cartaoDa(tela, 'Fort Atacadista'), linhas = linhasDe(fort);
  assert.equal(linhas.length, FORT.length);
  assert.equal(linhas.filter((l) => !l.hidden).length, 5, 'só 5 à vista');
  assert.match(comClasse(fort, 'casa-loja-cab')[0].textContent, /Fort Atacadista8 itens/);
  const ver = comClasse(fort, 'casa-loja-ver')[0];
  assert.equal(ver.textContent, 'Ver os 8 ›');
  clicar(ver);
  assert.equal(linhas.filter((l) => !l.hidden).length, 8, 'Ver os 8 abre o resto');
  for (const l of linhas) {
    assert.match(l.textContent, /R\$/, 'preço na linha');
    assert.deepEqual(doTipo(comClasse(l, 'item-linha-direita')[0], 'button').map((b) => b.textContent), ['Comprei']);
  }
  const cafe = linhas.find((l) => nomeDe(l) === 'Café 500 g');
  assert.match(cafe.textContent, /Preço bom/, 'selo só quando o preço está bom');
  assert.equal(linhas.filter((l) => /Preço bom/.test(l.textContent)).length, 1);
  assert.deepEqual(linhas.map(nomeDe), [...FORT].sort((a, b) => a.localeCompare(b, 'pt-BR')), 'ordem alfabética dentro da loja');
  const sem = cartaoDa(tela, 'sem-preco');
  assert.match(comClasse(sem, 'casa-loja-cab')[0].textContent, /Sem preço ainda3 itens/);
  assert.ok(doTipo(sem, 'button').some((b) => b.textContent === 'Buscar preços'));
  assert.match(texto(comClasse(sem, 'casa-sem-preco-resumo')), /Toque num item para anotar a quantidade ou o preço/);
  assert.equal(linhasDe(sem).length, 3);
});

test('f11-3 e) Por nome e Tudo em casa: os botões só trocam o painel; Tudo traz também o que está em estoque', () => {
  const d = payload({ totais: TOTAIS });
  const tela = telas(d).desenharCasaLista(d, '');
  const painel = (k) => comClasse(tela, 'casa-lojas').concat(comClasse(tela, 'casa-lista-nome'), comClasse(tela, 'casa-lista-tudo')).find((p) => p.dataset.visao === k);
  assert.ok(!painel('loja').hidden && painel('nome').hidden && painel('tudo').hidden);
  const chip = (t) => doTipo(comClasse(tela, 'casa-chips'), 'button').find((b) => b.textContent === t);
  clicar(chip('Por nome'));
  assert.ok(painel('loja').hidden && !painel('nome').hidden);
  assert.equal(chip('Por nome').attrs['aria-pressed'], 'true');
  assert.deepEqual(linhasDe(painel('nome')).map(nomeDe), [...FORT, ...SHOPEE, ...SEM].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  clicar(chip('Tudo em casa'));
  assert.ok(!painel('tudo').hidden);
  const acucar = linhasDe(painel('tudo')).find((l) => nomeDe(l) === 'Açúcar');
  assert.ok(acucar, 'o que está em estoque aparece em Tudo');
  assert.match(acucar.textContent, /Em estoque/);
  assert.equal(doTipo(acucar, 'button').filter((b) => b.textContent === 'Comprei').length, 0, 'Comprei só para o que falta');
});

test('f11-3 f) janela do item: preço, loja, "Comprei" como ação principal, "Ver na loja" e o corpo com quantidade e embalagem; tocar na linha abre', () => {
  const d = payload({ totais: TOTAIS });
  const { app, desenharCasaLista } = telas(d);
  janelaFalsa(app);
  const tela = desenharCasaLista(d, '');
  abrir(linhasDe(cartaoDa(tela, 'Fort Atacadista')).find((l) => nomeDe(l) === 'Arroz 5 kg'));
  const j = app.ctx.__janelas.at(-1);
  assert.equal(j.titulo, 'Arroz 5 kg');
  assert.match(j.valor, /R\$\s11,00/);
  assert.match(j.apoio, /Fort Atacadista/);
  const botoes = doTipo(j.acoes, 'button').map((b) => b.textContent);
  assert.deepEqual(botoes, ['Comprei']);
  assert.ok(doTipo(j.acoes, 'button')[0].classList.contains('btn-principal'));
  assert.deepEqual(doTipo(j.acoes, 'a').map((a) => a.textContent), ['Ver na loja']);
  assert.match(texto(j.corpo), /Quantidade disponível/);
  assert.ok(doTipo(j.corpo, 'button').some((b) => b.textContent === 'Remover item'), 'remover continua na janela, com confirmação');
});

test('f11-3 g) "+ Item" abre a janela com o formulário de novo item', () => {
  const d = payload();
  const { app, desenharCasaLista } = telas(d);
  janelaFalsa(app);
  clicar(doTipo(desenharCasaLista(d, ''), 'button').find((b) => b.textContent === '+ Item'));
  const j = app.ctx.__janelas.at(-1);
  assert.equal(j.titulo, 'Novo item');
  assert.ok(doTipo(j.corpo, 'button').some((b) => b.textContent === 'Adicionar'));
});

test('f11-3 h) Lista guarda as telas que saíram do meio: Lotes, Compras recorrentes, Manutenção recolhidos, e o atalho para ofertas e preços', () => {
  const d = payload();
  const tela = telas(d).desenharCasaLista(d, '');
  const blocos = doTipo(tela, 'details').filter((x) => x.classList.contains('casa-bloco'));
  assert.deepEqual(blocos.map((b) => b.children[0].textContent), ['Lotes e validade', 'Compras recorrentes', 'Manutenção e garantias']);
  assert.ok(blocos.every((b) => b.attrs.open === undefined));
  assert.ok(doTipo(comClasse(tela, 'casa-ofertas-atalho'), 'a').some((a) => /onde-comprar$/.test(a.attrs.href)));
});

test('f11-3 i) Pedidos: A caminho com selo e "Abrir ›", Links salvos só em aberto com "Comprei", Gasto da casa, Recebidos e Notas fiscais recolhidos', () => {
  const d = payload({ totais: TOTAIS, orcamento: ORCAMENTO });
  const { app, desenharCasaPedidos } = telas(d, '#casa/compras');
  janelaFalsa(app);
  const tela = desenharCasaPedidos(d, '');
  const cab = comClasse(tela, 'casa-cabecalho')[0].textContent;
  assert.match(cab, /3 pedidos a caminho · gasto da casa em dezembro: R\$\s2\.746,48/);
  const caminho = comClasse(tela, 'casa-a-caminho')[0], linhas = linhasDe(caminho);
  assert.match(comClasse(caminho, 'casa-loja-cab')[0].textContent, /A caminho3/);
  assert.equal(linhas.length, 3, 'o entregue não está em A caminho');
  assert.match(linhas[0].textContent, /Shopee · pedido de 14\/12/);
  assert.match(linhas[0].textContent, /confirmado por e-mail/);
  assert.match(linhas[0].textContent, /Sem rastreio/);
  assert.match(linhas[2].textContent, /Enviado/);
  assert.ok(linhas.every((l) => doTipo(l, 'button').some((b) => b.textContent === 'Abrir ›')));
  const salvos = comClasse(tela, 'casa-links-salvos')[0];
  assert.match(comClasse(salvos, 'casa-loja-cab')[0].textContent, /Links salvos2/);
  const ls = linhasDe(salvos);
  assert.deepEqual(ls.map(nomeDe), ['Suco em pó', 'Suco em pó']);
  assert.match(ls[0].textContent, /Mercado Livre.*R\$\s8,00/);
  assert.ok(ls.every((l) => doTipo(l, 'button').some((b) => b.textContent === 'Comprei')));
  assert.match(texto(comClasse(tela, 'casa-gasto')), /Gasto da casa em dezembroo orçamento fica no DinheiroR\$\s2\.746,48/);
  const recolhidos = doTipo(comClasse(tela, 'casa-recolhidos')[0], 'details');
  assert.deepEqual(recolhidos.map((x) => x.children[0].textContent), ['Recebidos · os já entregues (1)', 'Notas fiscais · histórico das compras com nota']);
  assert.ok(recolhidos.every((x) => x.attrs.open === undefined));
  // abrir um pedido mostra o detalhe na janela
  abrir(linhas[0]);
  assert.match(app.ctx.__janelas.at(-1).titulo, /Shopee · pedido de 14\/12/);
});

test('f11-3 j) Pedidos: "Salvar" abre a janela "Salvar um link" com loja e tipo reconhecidos; "Descartar" fica na janela do link, em vermelho e com confirmação', () => {
  const d = payload();
  const { app, desenharCasaPedidos } = telas(d, '#casa/compras');
  janelaFalsa(app);
  const tela = desenharCasaPedidos(d, '');
  const salvos = comClasse(tela, 'casa-links-salvos')[0];
  assert.ok(!doTipo(salvos, 'button').some((b) => b.textContent === 'Descartar'), 'Descartar não fica na linha');
  const campo = comClasse(salvos, 'casa-link-rapido')[0].children[0];
  campo.value = 'https://shopee.com.br/produto-i.1.2';
  clicar(doTipo(salvos, 'button').find((b) => b.textContent === 'Salvar'));
  const j = app.ctx.__janelas.at(-1);
  assert.equal(j.titulo, 'Salvar um link');
  assert.match(texto(j.corpo), /Loja reconhecidaShopee ✓/);
  assert.match(texto(j.corpo), /Tipo de linklink direto do produto/);
  assert.deepEqual(doTipo(j.acoes, 'button').map((b) => b.textContent), ['Salvar link']);
  abrir(linhasDe(salvos)[0]);
  const jl = app.ctx.__janelas.at(-1);
  assert.equal(jl.titulo, 'Suco em pó');
  const rotulos = doTipo(jl.acoes, 'button').map((b) => [b.textContent, b.classList.contains('btn-principal'), b.classList.contains('btn-perigo')]);
  assert.deepEqual(rotulos, [['Comprei', true, false], ['Descartar', false, true]]);
  assert.deepEqual(doTipo(jl.acoes, 'a').map((a) => a.textContent), ['Ver na loja']);
});

test('f11-3 k) o que saiu do meio da leitura continua em Pedidos, em blocos recolhidos (nenhuma função some)', () => {
  const d = payload();
  const { app, desenharCasaPedidos } = telas(d, '#casa/compras');
  const tela = desenharCasaPedidos(d, '');
  const titulos = doTipo(tela, 'details').filter((x) => x.classList.contains('casa-bloco')).map((x) => x.children[0].textContent);
  for (const t of ['Todos os links', 'Orçamento da casa', 'Economia das compras', 'Lista para comprar']) assert.ok(titulos.some((x) => x.startsWith(t)), t);
  app.definir('painelCompras = { dados: { revisao: "r", capacidade: [{ id: "amazon", nome: "Amazon", matriz: [] }], itens: [], catalogo: [], grupos: [], pedidos: [] }, erro: false, id: "" }');
  assert.ok(doTipo(desenharCasaPedidos(d, ''), 'details').some((x) => x.children[0].textContent === 'O que cada loja permite'), 'O que cada loja permite');
});

test('f11-3 l) sem jargão do relatório de homologação nas duas telas', () => {
  const d = payload({ totais: TOTAIS });
  const { desenharCasaLista, desenharCasaPedidos } = telas(d);
  const t = texto(desenharCasaLista(d, '')) + texto(desenharCasaPedidos(d, ''));
  for (const jargao of [/Leitura por fonte/, /Dados da casa lidos/, /Pago ou registrado/, /excluída, não zero/, /fora do escopo doméstico/, /classificação doméstica/, /categoria bancária/, /Origem do valor/, /Saldo devedor/]) assert.doesNotMatch(t, jargao);
});

test('f11-3 m) sem dados da casa as subtelas avisam e oferecem tentar de novo; pedido aberto segue como registro dentro de Pedidos', () => {
  const sem = { dia: null, encomendas: [], maisCompra: [], avisos: [] };
  const { desenharCasaLista, desenharCasaPedidos } = telas(sem);
  for (const f of [desenharCasaLista, desenharCasaPedidos]) {
    const t = f(sem, '');
    assert.match(texto(t), /não estão disponíveis nesta leitura/);
    assert.ok(doTipo(t, 'button').some((b) => b.textContent === 'Tentar novamente'));
  }
});
