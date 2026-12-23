'use strict';
// Amazon, Mercado Livre e Shopee só pela lista (decisão do dono, 23/12/2026): nenhuma leitura de página de promoção, as ofertas
// saem da busca de cada item, o estado antigo das páginas é esquecido e o painel mostra só as ofertas da lista.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarAppsCasa } = require('./apps-casa');
const { criarMotor, alvosDe, esquecerPromocoes, LOJAS, MERCADOS } = require('./leitor-motor');
const { criarCicloLojas } = require('./ciclo-lojas');

const MIN = 60000, HORA = 3600000;
const DIA0 = Date.UTC(2026, 11, 22, 3); // 22/12/2026 00:00 em São Paulo
const SP = (h, m = 0) => DIA0 + (h * 60 + m) * MIN;
const copia = (x) => JSON.parse(JSON.stringify(x));
const folga = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); };
const quieto = async (ocioso) => { for (let i = 0; i < 400 && !(await folga(), ocioso()); i++); };

// ---------- o motor ----------
const fotosVazias = { lojasParaLer: () => [], ler: async () => [], pendentes: () => 0, guardar() {}, confirmar() {} };
const ITEM = (nome) => ({ chave: nome.toLowerCase(), nome, termo: nome, termoChave: nome.toLowerCase(), item: { nome } });
function motor({ dados = {}, t = SP(10, 45), lista = [ITEM('Cafe'), ITEM('Arroz')], pontos = null, recuperar = [] } = {}) {
  const c = { t, dados, pagina: [], buscas: [], limpou: [], eventos: [] };
  const ponto = { loja: 'x', partes: [{ nome: 'Alimentos', produtos: [] }] };
  c.m = criarMotor({ dados, agora: () => c.t, fotos: fotosVazias, lista: () => lista, recuperar,
    pontos: pontos === false ? null : { ler: () => ponto, abrir() {}, salvar() {}, limpar: (l) => c.limpou.push(l) },
    entregar: (ev) => { c.eventos.push(ev.tipo); return ev.r || {}; },
    apps: {
      lerMercado: async (loja) => ({ loja, produtos: [{ loja, produto: 'Leite 1L', preco: 5 }], codigo: null }),
      buscarNaLoja: async (loja, termo) => { c.buscas.push(loja + ' ' + termo); return { loja, produtos: [], codigo: null }; },
      promocoesDaLoja: async (loja) => { c.pagina.push(loja); return { loja, produtos: [], codigo: null }; },
    } });
  c.espera = () => quieto(c.m.ocioso);
  return c;
}
const velho = (t) => ({
  feitos: { mercados: '2026-12-22 07:00', lojas: '2026-12-22 09:00', promocoes: '2026-12-22 10:30' },
  apps: Object.fromEntries(LOJAS.map((l) => [l, { em: t - 40 * MIN, tentou: t - 40 * MIN, ultimoSucesso: t - 40 * MIN }])),
  leituras: {
    'promocoes:amazon': { ultima: { app: 'promocoes:amazon', tipo: 'promocoes', situacao: 'lendo', inicio: t - 20 * MIN, fim: null, tentativa: 1 }, ultimaBoa: null, historico: [], repetir: null },
    'promocoes:mercadoLivre': { ultima: { app: 'promocoes:mercadoLivre', tipo: 'promocoes', situacao: 'parcial', parou: 'telaApagada', codigo: 'telaApagada', inicio: t - 40 * MIN, fim: t - 30 * MIN, tentativa: 1, promocoes: { lidas: 5, total: null } }, ultimaBoa: null, historico: [], repetir: { em: t - MIN, tentativa: 2 } },
    'promocoes:shopee': { ultima: null, ultimaBoa: null, historico: [], repetir: { em: t + 5 * MIN, tentativa: 2 } },
  },
  cicloLojas: {
    amazon: { id: 'c1', inicio: t - 30 * MIN, fim: null, itens: { cafe: 'ok', arroz: 'ok' }, promocoes: null, promocoesLidas: 0, anuncios: 3, precos: [] },
    mercadoLivre: { id: 'c1', inicio: t - 30 * MIN, fim: null, itens: { cafe: 'ok', arroz: 'ok' }, promocoes: 'telaApagada', promocoesLidas: 0, anuncios: 3, precos: [] },
    shopee: { id: 'c1', inicio: t - 30 * MIN, fim: t - 10 * MIN, itens: { cafe: 'ok', arroz: 'ok' }, promocoes: 'ok', promocoesLidas: 40, anuncios: 3, precos: [] },
  },
});

test('nenhum horário do dia lê página de promoção, nem a volta, nem o pedido do dono', async () => {
  const c = motor({ t: SP(0, 5) });
  for (let i = 0; i < 24 * 6; i++) { c.m.tique(); await c.espera(); c.t += 10 * MIN; } // o dia inteiro, de 10 em 10 minutos
  assert.deepEqual(c.pagina, []);
  assert.ok(c.buscas.length > 0, 'a volta pela lista continua');
  assert.equal(c.dados.feitos.promocoes, undefined);
  assert.ok(!Object.keys(c.dados.leituras).some((k) => k.startsWith('promocoes')), Object.keys(c.dados.leituras).join());
  assert.ok(!c.eventos.includes('promocoes'));
  for (const alvo of ['lojas', 'tudo']) { await c.m.atualizar(alvo).fim; }
  assert.deepEqual(c.pagina, []);
  assert.equal(c.m.painel().promocoes, undefined, 'o painel do motor não traz mais horários de promoção');
});

test('estado antigo das páginas (feitos, leituras, ciclo aberto, ponto salvo) não trava, não reabre leitura e não vira problema', async () => {
  const t = SP(10, 45), dados = velho(t);
  const c = motor({ dados, t });
  assert.deepEqual(dados.feitos, { mercados: '2026-12-22 07:00', lojas: '2026-12-22 09:00' });
  assert.deepEqual(Object.keys(dados.leituras).filter((k) => k.startsWith('promocoes')), []);
  assert.ok(LOJAS.every((l) => c.limpou.includes(l)), 'o ponto de leitura das lojas era das páginas: sai');
  for (let i = 0; i < 6; i++) { c.m.tique(); await c.espera(); c.t += 10 * MIN; }
  assert.deepEqual(c.pagina, []);
  assert.deepEqual(c.m.problemas(), []);
  assert.deepEqual(c.m.situacao().fila, []);
  for (const loja of LOJAS) {
    assert.ok(dados.cicloLojas[loja].fim, loja + ': a volta que ficou aberta fecha');
    assert.equal('promocoes' in dados.cicloLojas[loja] || 'promocoesLidas' in dados.cicloLojas[loja], false, loja);
    assert.equal(dados.leituras[loja]?.repetir ?? null, null, loja + ': sem nova tentativa pendente');
    assert.notEqual(dados.leituras[loja]?.ultima?.situacao, 'lendo', loja);
  }
  assert.ok(c.m.painel().apps.every((a) => !['lendo', 'na_fila', 'parcial'].includes(a.status) || MERCADOS.includes(a.id)), 'nenhuma loja aparece lendo ou parcial por causa das páginas');
});

test('volta aberta com a página de promoção por ler fecha só com os itens, e a medição ignora o campo antigo', () => {
  const dados = { amazon: { id: 'c1', inicio: 1, fim: null, itens: { cafe: 'ok' }, promocoes: null, promocoesLidas: 0, anuncios: 2, precos: [] } };
  const ciclos = criarCicloLojas({ dados, agora: () => 2 });
  assert.equal(ciclos.pendente('amazon', 'cafe'), false);
  const m = ciclos.medir('amazon', { acabou: true });
  assert.deepEqual([m.codigo, m.parou, m.itens], [null, 'terminou', { procurados: 1, total: 1 }]);
  assert.equal(typeof ciclos.marcarPromocoes, 'undefined');
  assert.equal(typeof ciclos.promocoesPendentes, 'undefined');
  dados.amazon.promocoes = 'telaApagada'; // falha antiga da página: não conta
  assert.equal(ciclos.medir('amazon', { acabou: true }).codigo, null);
});

test('pedido de painel antigo com alvo "promocoes" passa a atualizar as lojas pela lista', async () => {
  assert.deepEqual(alvosDe('promocoes'), { mercados: [], lojas: LOJAS });
  assert.deepEqual(alvosDe('promocoes:amazon'), { mercados: [], lojas: ['amazon'] });
  assert.equal(alvosDe('promocoes:fort'), null);
  const c = motor();
  const r = c.m.atualizar('promocoes');
  assert.equal(r.ok, true);
  await r.fim;
  assert.deepEqual(c.pagina, []);
  assert.equal(c.buscas.length, 6, 'dois itens, cada um nas três lojas: ' + c.buscas.join());
  assert.deepEqual(c.eventos, ['item', 'item', 'lote']);
  c.buscas.length = 0;
  await c.m.atualizar('promocoes:shopee').fim;
  assert.deepEqual(c.buscas, ['shopee Cafe', 'shopee Arroz']);
  assert.equal(c.pagina.length, 0);
  // o pedido que um reinício cortou também volta como lista
  c.buscas.length = 0;
  await c.m.retomarPedido({ alvo: 'promocoes', desde: c.t + MIN, pedido: 'p1' });
  assert.equal(c.buscas.length, 6);
  assert.deepEqual(c.pagina, []);
});

test('evento antigo de promoções, entregue antes de uma queda, é ignorado sem deixar registro', async () => {
  const ev = { tipo: 'promocoes', loja: 'amazon', r: { loja: 'amazon', produtos: [] }, ciclo: 'c', medida: { parou: 'terminou', codigo: null, promocoes: { lidas: 0 } } };
  const dados = { leituras: { 'promocoes:amazon': { ultima: { situacao: 'lendo', inicio: SP(10), tentativa: 1 }, ultimaBoa: null, historico: [], repetir: null } } };
  const c = motor({ dados, recuperar: [ev] });
  assert.deepEqual(Object.keys(dados.leituras).filter((k) => k.startsWith('promocoes')), []);
  assert.deepEqual(c.m.problemas(), []);
  const casa = criarAppsCasa({ estado: {}, listar: () => [], apps: {} });
  assert.equal(await casa.avisarAchados([]), 0);
  // o fim registrado de uma leitura só de página não escreve no "último ciclo"
  const estado = { appsLojas: { ultima: { em: 1, texto: 'x', alvo: 'lojas' } } };
  const casa2 = criarAppsCasa({ estado, listar: () => [], apps: {}, motorDe: ({ entregar }) => ({ atualizar() {}, tique() {}, painel: () => ({}), entregar }) });
  casa2.painel();
  assert.deepEqual(estado.appsLojas.ultima, { em: 1, texto: 'x', alvo: 'lojas' });
});

// ---------- as ofertas da lista, no estado ----------
const LISTA = [{ nome: 'Café Andorinha 500g' }, { nome: 'Arroz Bom 5kg' }, { nome: 'Sabão Bom 1kg' }];
const a = (produto, preco, de = null, mais = {}) => ({ produto, preco, de, frete: null, condicao: null, ...mais });
function casaCom({ estado = {}, respostas = () => ({}), lista = LISTA, t = SP(10, 0) } = {}) {
  const c = { t, estado, avisos: [], lista, buscas: [] };
  c.casa = criarAppsCasa({ estado, listar: () => c.lista, agora: () => c.t, ofertas: { registrarDoApp() {} },
    avisar: async (texto) => { c.avisos.push(texto); return true; },
    apps: {
      lerMercado: async (loja) => ({ loja, produtos: [], codigo: null }),
      buscarNaLoja: async (loja, termo) => {
        c.buscas.push(loja + ' ' + termo);
        const r = c.respostas(loja, termo);
        return r.codigo ? { loja, produtos: [], ...r } : { loja, codigo: null, produtos: (r.produtos || []).map((p) => ({ loja, ...p })) };
      } } });
  c.respostas = respostas;
  c.rodar = async (alvo = 'lojas') => { await c.casa.atualizar(alvo, { dono: false }).fim; await folga(); };
  c.ofertas = () => c.casa.painel().ofertasLojas;
  c.guardado = (loja) => c.estado.appsLojas.promocoes[loja];
  return c;
}
const doItem = (c, loja, item) => c.guardado(loja)?.itens.filter((o) => o.item === item) || [];

test('guarda a melhor oferta compatível de cada item em cada loja, com desconto de verdade', async () => {
  const c = casaCom({ respostas: (loja, termo) => {
    if (loja === 'amazon' && /Café/.test(termo)) return { produtos: [
      a('Café Andorinha 500g Torrado', 12, 20), a('Café Andorinha 500g Extra Forte', 9, 20, { frete: 0, condicao: 'com cupom' }), // as duas valem; o ranking põe o preço de cupom depois
      a('Café Andorinha 250g', 3, 10), // outro tamanho
      a('Café Outra Marca 500g', 4, 15), // outra marca
      a('Café Andorinha 500g Cápsula Barata', 8, null), // sem preço anterior: não é oferta
      a('Café Andorinha 500g Igual', 8, 8)] }; // "de" igual ao preço: não é desconto
    if (loja === 'shopee' && /Café/.test(termo)) return { produtos: [a('Café Andorinha 500g Pix', 11, 14, { condicao: 'no Pix' })] };
    return { produtos: [] };
  } });
  await c.rodar();
  const [x] = doItem(c, 'amazon', 'Café Andorinha 500g');
  assert.equal(doItem(c, 'amazon', 'Café Andorinha 500g').length, 1, 'no máximo uma por item e loja');
  assert.deepEqual({ ...x, em: undefined }, { item: 'Café Andorinha 500g', produto: 'Café Andorinha 500g Torrado', preco: 12, de: 20, frete: null, condicao: null, em: undefined });
  assert.equal(x.em, c.t);
  assert.deepEqual(doItem(c, 'shopee', 'Café Andorinha 500g').map((o) => [o.produto, o.preco, o.de, o.condicao]), [['Café Andorinha 500g Pix', 11, 14, 'no Pix']]);
  assert.deepEqual(c.guardado('mercadoLivre').itens, [], 'respondeu sem oferta');
  assert.deepEqual(Object.keys(c.guardado('amazon')).sort(), ['em', 'itens', 'tentou']);
  assert.equal(c.guardado('amazon').em, c.t);
  const o = c.ofertas();
  assert.equal(o.em, c.t);
  assert.deepEqual(o.itens.map((i) => [i.loja, i.item, i.preco]), [['amazon', 'Café Andorinha 500g', 12], ['shopee', 'Café Andorinha 500g', 11]], 'maior desconto primeiro (40% e 21%)');
});

test('painel: da maior para a menor queda de preço, e só itens que ainda estão na lista', async () => {
  const c = casaCom({ respostas: (loja, termo) => (loja === 'amazon'
    ? { produtos: [/Café/.test(termo) ? a('Café Andorinha 500g', 18, 20) : /Arroz/.test(termo) ? a('Arroz Bom 5kg', 15, 30) : a('Sabão Bom 1kg', 8, 10)] } : { produtos: [] }) });
  await c.rodar();
  assert.deepEqual(c.ofertas().itens.map((i) => i.item), ['Arroz Bom 5kg', 'Sabão Bom 1kg', 'Café Andorinha 500g']);
  c.lista = LISTA.filter((i) => !/Arroz/.test(i.nome));
  assert.deepEqual(c.ofertas().itens.map((i) => i.item), ['Sabão Bom 1kg', 'Café Andorinha 500g'], 'item que saiu da lista some do painel na hora');
  await c.rodar();
  assert.deepEqual(c.guardado('amazon').itens.map((i) => i.item).sort(), ['Café Andorinha 500g', 'Sabão Bom 1kg'], 'e do estado na busca seguinte');
});

test('loja que respondeu sem a oferta tira a antiga; loja que falhou deixa a anterior por até 36 horas', async () => {
  let vez = 1;
  const c = casaCom({ respostas: (loja, termo) => {
    if (!/Café/.test(termo)) return { produtos: [] };
    if (loja === 'amazon') return vez === 1 ? { produtos: [a('Café Andorinha 500g A', 10, 20)] } : { produtos: [a('Café Andorinha 500g A', 20, 20)] }; // some o desconto
    if (loja === 'mercadoLivre') return vez === 1 ? { produtos: [a('Café Andorinha 500g M', 10, 20)] } : { codigo: 'celular', motivo: 'O celular não respondeu' };
    return vez === 1 ? { produtos: [a('Café Andorinha 500g S', 10, 20)] } : { produtos: [] }; // saiu do ar
  } });
  await c.rodar();
  assert.deepEqual(c.ofertas().itens.map((i) => i.loja).sort(), ['amazon', 'mercadoLivre', 'shopee']);
  const primeira = c.t;
  vez = 2; c.t += 12 * HORA;
  await c.rodar();
  assert.deepEqual(c.ofertas().itens.map((i) => [i.loja, i.em]), [['mercadoLivre', primeira]], 'amazon e shopee responderam sem oferta; a que falhou segue');
  assert.equal(c.ofertas().em, c.t, 'a última busca é a das lojas que responderam');
  c.t = primeira + 36 * HORA - MIN;
  assert.equal(c.ofertas().itens.length, 1, 'antes das 36 horas');
  await c.rodar();
  assert.equal(c.ofertas().itens.length, 1);
  c.t = primeira + 36 * HORA + MIN;
  assert.deepEqual(c.ofertas().itens, [], 'depois das 36 horas some mesmo sem resposta nova');
  await c.rodar();
  assert.deepEqual(c.guardado('mercadoLivre').itens, []);
});

test('item que não é da lista não guarda oferta, e a busca avulsa não mexe nas ofertas da lista', async () => {
  const c = casaCom({ respostas: (loja) => ({ produtos: loja === 'amazon' ? [a('Café Andorinha 500g', 10, 20)] : [] }) });
  await c.rodar();
  const antes = copia(c.estado.appsLojas.promocoes);
  c.respostas = () => ({ produtos: [a('Pilha Alcalina AA 4un', 5, 9)] });
  await c.casa.procurar(['pilha alcalina aa']);
  assert.deepEqual(copia(c.estado.appsLojas.promocoes.amazon.itens), antes.amazon.itens);
  assert.ok(Object.values(c.estado.appsLojas.promocoes).every((x) => x.itens.every((o) => !/Pilha/.test(o.produto))));
});

test('o aviso, o histórico e o preço bom continuam como estavam: nada novo, nada duplicado', async () => {
  let preco = 20;
  const c = casaCom({ lista: [LISTA[0]], respostas: (loja) => ({ produtos: loja === 'amazon' ? [a('Café Andorinha 500g', preco, 30)] : [] }) });
  await c.rodar();
  assert.deepEqual(c.avisos, [], 'primeira leitura: sem histórico, sem aviso, mesmo com oferta guardada');
  assert.equal(c.ofertas().itens.length, 1);
  c.t += 24 * HORA; preco = 10;
  await c.rodar();
  assert.equal(c.avisos.length, 1);
  assert.match(c.avisos[0], /Café Andorinha 500g por R\$ 10,00/);
  c.t += 24 * HORA;
  await c.rodar();
  assert.equal(c.avisos.length, 1, 'o mesmo preço não avisa de novo');
  assert.deepEqual(Object.keys(c.estado.appsLojas.historico), ['cafe andorinha 500g|g']);
  // preço de cupom aparece com a condição escrita e não gera aviso por conta da oferta
  const d = casaCom({ lista: [LISTA[0]], respostas: (loja) => ({ produtos: loja === 'shopee' ? [a('Café Andorinha 500g', 5, 20, { condicao: 'com cupom' })] : [] }) });
  await d.rodar();
  assert.equal(d.ofertas().itens[0].condicao, 'com cupom');
  assert.deepEqual(d.avisos, []);
});

test('estado antigo das promoções de página: sai o que era delas e o painel começa limpo', () => {
  const t = SP(11);
  const estado = { appsLojas: { promocoes: {
    amazon: { em: t - HORA, tentou: t - HORA, vistas: 301, paginas: [{ nome: 'Alimentos', em: t, lidas: 5 }], outras: [{ produto: 'Biscoito', preco: 5, de: 9, pagina: 'Alimentos' }],
      itens: [{ produto: 'Café Andorinha 500g', preco: 10, de: 20, frete: null, condicao: null, pagina: 'Alimentos', item: 'Café Andorinha 500g' }] },
    shopee: { em: 0, vistas: 0, paginas: [], itens: [], outras: [] },
    mercadoLivre: { em: t, tentou: t, itens: [{ item: 'Café Andorinha 500g', produto: 'Café ML', preco: 9, de: 12, frete: null, condicao: null, em: t }] },
  }, feitos: { promocoes: '2026-12-22 10:30' }, leituras: { 'promocoes:amazon': { ultima: null, repetir: null, historico: [] } },
  cicloLojas: { amazon: { id: 'x', inicio: t, fim: t, itens: {}, promocoes: 'ok', promocoesLidas: 10, anuncios: 0, precos: [] } } } };
  const casa = criarAppsCasa({ estado, listar: () => LISTA, agora: () => t, apps: {} });
  const P = estado.appsLojas.promocoes;
  assert.deepEqual(P.amazon, { em: 0, tentou: 0, itens: [] }, 'a hora e o que era da página não valem como busca por item');
  assert.deepEqual(P.shopee, { em: 0, tentou: 0, itens: [] });
  assert.deepEqual(Object.keys(P.mercadoLivre).sort(), ['em', 'itens', 'tentou'], 'o que já é oferta de item fica');
  assert.equal(P.mercadoLivre.itens.length, 1);
  assert.equal(estado.appsLojas.feitos.promocoes, undefined);
  assert.deepEqual(Object.keys(estado.appsLojas.leituras), []);
  assert.equal('promocoes' in estado.appsLojas.cicloLojas.amazon, false);
  const o = casa.painel().ofertasLojas;
  assert.deepEqual(o.itens.map((i) => [i.loja, i.produto]), [['mercadoLivre', 'Café ML']]);
  assert.equal(o.em, t);
  esquecerPromocoes(estado.appsLojas); // pode rodar de novo sem estragar nada
  assert.equal(estado.appsLojas.promocoes.mercadoLivre.itens.length, 1);
});

// ---------- o painel ----------
test('painel: "Ofertas da sua lista nas lojas online", sem outras promoções nem páginas', () => {
  const { carregarApp, texto, doTipo } = require('./painel-dom-fixture');
  const app = carregarApp().ctx;
  const bloco = app.ofertasDaListaNasLojas({ em: SP(10, 40), lojas: { amazon: SP(10, 40), mercadoLivre: 0, shopee: 0 }, itens: [
    { loja: 'amazon', item: 'Arroz Bom 5kg', produto: 'Arroz Bom 5kg Tipo 1', preco: 15, de: 30, frete: 0, condicao: 'com cupom', em: SP(10, 40) },
    { loja: 'shopee', item: 'Café Andorinha 500g', produto: 'Café Andorinha 500g', preco: 18, de: 20, frete: null, condicao: null, em: SP(10, 40) }] });
  const t = texto(bloco);
  assert.match(t, /Arroz Bom 5kg Tipo 1.*Amazon.*antes R\$\s30,00.*com cupom.*R\$\s15,00/s);
  assert.match(t, /Café Andorinha 500g.*Shopee.*antes R\$\s20,00.*R\$\s18,00/s);
  assert.ok(t.indexOf('Arroz') < t.indexOf('Café'), 'na ordem recebida (o servidor ordena pelo maior desconto)');
  assert.match(t, /Última busca: .*10:40/);
  assert.doesNotMatch(t, /Outras promoções|outras promoções|Da sua lista \(|promoções vistas|Alimentos/);
  const botoes = doTipo(bloco, 'button');
  assert.deepEqual(botoes.map((b) => b.textContent), ['Procurar de novo']);
  assert.notEqual(botoes[0].attrs.disabled, 'true');
  const ocupado = doTipo(app.ofertasDaListaNasLojas({ em: 0, lojas: {}, itens: [] }, true), 'button');
  assert.ok(ocupado[0].disabled || 'disabled' in ocupado[0].attrs, 'não pede de novo enquanto as lojas estão na fila');
});

test('painel: vazio diz que nenhum item está em oferta, e sem busca ainda diz isso também', () => {
  const { carregarApp, texto } = require('./painel-dom-fixture');
  const app = carregarApp().ctx;
  assert.match(texto(app.ofertasDaListaNasLojas({ em: SP(9), lojas: {}, itens: [] })), /Nenhum item da sua lista está em oferta nas lojas agora\./);
  const nunca = texto(app.ofertasDaListaNasLojas({ em: 0, lojas: {}, itens: [] }));
  assert.match(nunca, /Nenhum item da sua lista está em oferta nas lojas agora\./);
  assert.match(nunca, /Ainda não procurei nas lojas/);
  assert.equal(app.ofertasDaListaNasLojas(null), null);
  assert.equal(app.promocoesDasLojas, undefined, 'a função das páginas saiu');
});

test('a tela de preços e ofertas usa o bloco novo e o botão pede a atualização das lojas pela lista', () => {
  const fonte = require('fs').readFileSync(require('path').join(__dirname, 'painel-web', 'app-casa-telas.js'), 'utf8');
  assert.match(fonte, /blocoCasa\('casa-bloco-ofertas-lojas', 'Ofertas da sua lista nas lojas online'/);
  assert.match(fonte, /botao\('Procurar de novo', \{ acao: 'appsAtualizar', alvo: 'lojas' \}/);
  assert.doesNotMatch(fonte, /Promoções das lojas online|Ler promoções agora|alvo: 'promocoes'/);
});
