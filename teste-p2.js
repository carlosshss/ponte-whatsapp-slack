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

// ------------------------------------------------------------------ C03/C04: normalização
test('C03 identificador do anúncio: MLB, ASIN e Shopee, e rejeita outros domínios', () => {
  const { idExterno } = require('./compras-normalizacao');
  assert.deepEqual(idExterno('https://produto.mercadolivre.com.br/MLB-1234567890-cafe-3-coracoes-_JM'), { loja: 'mercadoLivre', tipo: 'MLB', id: 'MLB1234567890' });
  assert.deepEqual(idExterno('https://www.mercadolivre.com.br/cafe/p/MLB19876543'), { loja: 'mercadoLivre', tipo: 'MLB', id: 'MLB19876543' });
  assert.deepEqual(idExterno('https://www.amazon.com.br/Produto-Qualquer/dp/b08n5wrwnw/ref=sr_1_1?x=1'), { loja: 'amazon', tipo: 'ASIN', id: 'B08N5WRWNW' });
  assert.deepEqual(idExterno('https://shopee.com.br/Cafe-Torrado-i.123456.7890123'), { loja: 'shopee', tipo: 'SHOPEE', id: '123456.7890123' });
  assert.deepEqual(idExterno('https://shopee.com.br/product/123456/7890123'), { loja: 'shopee', tipo: 'SHOPEE', id: '123456.7890123' });
  assert.equal(idExterno('https://amazon.com.br.malicioso.com/dp/B08N5WRWNW'), null);
  assert.equal(idExterno('https://www.amazon.com.br/s?k=cafe'), null);
  assert.equal(idExterno('não é url'), null);
});

test('C03 GTIN: confere o dígito verificador', () => {
  const { gtinValido } = require('./compras-normalizacao');
  assert.equal(gtinValido('7891000100103'), true);
  assert.equal(gtinValido('7891000100104'), false);
  assert.equal(gtinValido('4006381333931'), true);
  assert.equal(gtinValido('96385074'), true);
  assert.equal(gtinValido('0000000000000'), false);
  assert.equal(gtinValido('123'), false);
  assert.equal(gtinValido(null), false);
});

test('C04 quantidade e preço por unidade: kits, múltiplos e títulos ambíguos viram null', () => {
  const { lerQuantidade, precoPorUnidade, normalizarOferta } = require('./compras-normalizacao');
  assert.deepEqual(lerQuantidade('Leite Integral 3 x 1 L'), { quantidade: 3, base: 'L' });
  assert.deepEqual(lerQuantidade('Café 500g'), { quantidade: 0.5, base: 'kg' });
  assert.deepEqual(lerQuantidade('Detergente 500 ml c/ 4'), { quantidade: 2, base: 'L' });
  assert.deepEqual(lerQuantidade('Kit com 2 de 1,5 kg ração'), { quantidade: 3, base: 'kg' });
  assert.deepEqual(lerQuantidade('Fralda 12 unidades'), { quantidade: 12, base: 'un' });
  assert.equal(lerQuantidade('Produto qualquer sem medida'), null);
  assert.equal(lerQuantidade('Shampoo 300 ml e condicionador 200 ml'), null, 'dois tamanhos sem multiplicador é ambíguo');
  assert.equal(precoPorUnidade(3000, { quantidade: 0.5, base: 'kg' }), 6000);
  assert.equal(precoPorUnidade(null, { quantidade: 1 }), null);
  assert.equal(precoPorUnidade(1000, null), null);
  const o = normalizarOferta({ link: 'https://www.amazon.com.br/dp/B08N5WRWNW', titulo: 'Café 3 x 500g', preco: 4500, gtin: '7891000100103', frete: 0, vendedor: 'Loja X' }, 99);
  assert.equal(o.loja, 'amazon');
  assert.equal(o.precoUnitario, 3000);
  assert.equal(o.frete, 0, 'frete zero conhecido é diferente de desconhecido');
  assert.equal(normalizarOferta({ link: 'https://shopee.com.br/x-i.1.2', titulo: 'x', preco: 100 }).frete, null);
  assert.equal(normalizarOferta({ titulo: 'x', preco: -5, gtin: '1' }).preco, null);
  assert.equal(o.lidoEm, 99);
});

// ------------------------------------------------------------------ C05/C06: comparação
test('C05 custo efetivo: frete e taxa desconhecidos deixam o total parcial e não ganham de uma oferta completa', () => {
  const { custoEfetivo, comparar } = require('./compras-comparacao');
  const completa = { loja: 'amazon', titulo: 'Café 500g', marca: 'Pilão', base: 'kg', quantidade: 0.5, preco: 2000, frete: 500, taxas: 0 };
  const parcial = { loja: 'shopee', titulo: 'Café 500g', marca: 'Pilão', base: 'kg', quantidade: 0.5, preco: 1500, frete: null, taxas: null };
  assert.deepEqual(custoEfetivo(completa), { total: 2500, completo: true, desconhecidos: [], componentes: { preco: 2000, frete: 500, taxas: 0, cupom: 0, cashback: 0 }, cupom: { elegivel: false, desconto: 0, motivo: 'Sem cupom.' } });
  const p = custoEfetivo(parcial);
  assert.equal(p.completo, false);
  assert.deepEqual(p.desconhecidos, ['frete', 'taxas']);
  const r = comparar({ marca: 'Pilão', base: 'kg', quantidade: 0.5, titulo: 'Café 500g' }, [parcial, completa]);
  assert.equal(r.itens[0].oferta.loja, 'amazon', 'oferta completa vem antes da parcial mais barata');
  assert.equal(custoEfetivo({ preco: null }).total, null);
});

test('C06 cupons: validade, mínimo, loja, teto e tipo; a elegibilidade declarada não é verificada pela Ponte', () => {
  const { avaliarCupom, custoEfetivo } = require('./compras-comparacao');
  const o = { loja: 'amazon', preco: 10000, frete: 0, taxas: 0 };
  const base = { tipo: 'percentual', valor: 10, validade: '2026-12-31' };
  assert.equal(avaliarCupom(base, o, '2026-12-14').desconto, 1000);
  assert.equal(avaliarCupom(base, o, '2026-12-14').verificado, false);
  assert.equal(avaliarCupom({ ...base, teto: 500 }, o, '2026-12-14').desconto, 500);
  assert.equal(avaliarCupom(base, o, '2027-01-01').elegivel, false);
  assert.equal(avaliarCupom({ ...base, minimo: 20000 }, o, '2026-12-14').elegivel, false);
  assert.equal(avaliarCupom({ ...base, lojas: ['shopee'] }, o, '2026-12-14').elegivel, false);
  assert.equal(avaliarCupom({ tipo: 'fixo', valor: 99999999 }, o, '2026-12-14').desconto, 10000, 'desconto nunca passa do preço');
  assert.equal(avaliarCupom({ tipo: 'percentual', valor: 150 }, o).elegivel, false);
  assert.equal(avaliarCupom({ ...base, validade: '31/12/2026' }, o).elegivel, false);
  assert.equal(custoEfetivo(o, { cupom: base, cashback: 200, hoje: '2026-12-14' }).total, 8800);
});

test('C05 compatibilidade: voltagem, unidade, tamanho, marca e GTIN separam exato de similar ou excluem', () => {
  const { compativel, classificar, comparar } = require('./compras-comparacao');
  assert.equal(compativel({ titulo: 'Ventilador 127V' }, { titulo: 'Ventilador 220V' }).compativel, false);
  assert.equal(compativel({ titulo: 'Ventilador 127V' }, { titulo: 'Ventilador bivolt' }).compativel, true);
  assert.equal(compativel({ base: 'kg', quantidade: 1 }, { base: 'L', quantidade: 1 }).compativel, false);
  assert.equal(compativel({ base: 'kg', quantidade: 1 }, { base: 'kg', quantidade: 3 }).compativel, false);
  assert.equal(classificar({ gtin: '1' }, { gtin: '1' }), 'exata');
  assert.equal(classificar({ gtin: '1' }, { gtin: '2' }), 'similar');
  assert.equal(classificar({ marca: 'A', base: 'kg', quantidade: 1 }, { marca: 'a', base: 'kg', quantidade: 1 }), 'exata');
  const ref = { titulo: 'Ventilador 127V', marca: 'A' };
  const r = comparar(ref, [{ loja: 'amazon', titulo: 'Ventilador 220V', marca: 'A', preco: 100, frete: 0, taxas: 0 }, { loja: 'shopee', titulo: 'Ventilador 127V', marca: 'B', preco: 90, frete: 0, taxas: 0 }]);
  assert.equal(r.excluidas.length, 1);
  assert.match(r.excluidas[0].motivos[0], /Voltagem/);
  assert.equal(r.itens[0].tipo, 'similar');
});

// ------------------------------------------------------------------ C09–C11: transação
const itensDeTeste = () => [{ id: 'a', loja: 'amazon', qtd: 2, preco: 5000, vendedor: 'Loja X' }];
const nova = (extra = {}) => require('./compras-transacao').criar({ itens: itensDeTeste(), total: 10000, enderecoHash: 'h1', pagamento: 'pix', ...extra }, 1000);

test('C11 transação: estados só avançam pelas transições permitidas e confirmar exige evidência da loja', () => {
  const T = require('./compras-transacao');
  let t = nova();
  assert.equal(t.estado, 'rascunho');
  assert.throws(() => T.transitar(t, 'executando'), (e) => e.codigo === 'TRANSICAO_INVALIDA');
  assert.throws(() => T.transitar(t, 'inexistente'), (e) => e.codigo === 'ESTADO_INVALIDO');
  assert.throws(() => T.criar({ itens: [], total: 100 }), (e) => e.codigo === 'SEM_ITENS');
  assert.throws(() => T.criar({ itens: itensDeTeste(), total: null }), (e) => e.codigo === 'TOTAL_INVALIDO');
  t = T.transitar(T.transitar(t, 'preparado'), 'cancelado');
  assert.deepEqual(T.TRANSICOES.cancelado, []);
  assert.throws(() => T.transitar(t, 'preparado'), /Não é possível/);
  const exec = { ...nova(), estado: 'executando' };
  assert.throws(() => T.transitar(exec, 'confirmado'), (e) => e.codigo === 'SEM_EVIDENCIA');
  assert.throws(() => T.transitar(exec, 'confirmado', { evidencia: { pedido: '' , fonte: 'amazon' } }), (e) => e.codigo === 'SEM_EVIDENCIA');
  assert.equal(T.transitar(exec, 'confirmado', { evidencia: { pedido: '701-123', fonte: 'amazon' }, agora: 5 }).evidencia.pedido, '701-123');
});

test('C09 autorização: uso único, só de quem pediu, com prazo e presa ao conteúdo exato', () => {
  const T = require('./compras-transacao');
  let t = T.pedirAutorizacao(nova(), { origem: 'dono@meu', agora: 1000 });
  assert.equal(t.estado, 'aguardando_autorizacao');
  const codigo = t.autorizacao.codigo;
  assert.throws(() => T.pedirAutorizacao(nova(), {}), (e) => e.codigo === 'SEM_ORIGEM');
  assert.throws(() => T.autorizar(t, { codigo: 'errado', origem: 'dono@meu', agora: 2000 }), (e) => e.codigo === 'CODIGO');
  assert.throws(() => T.autorizar(t, { codigo, origem: 'outro@encaminhado', agora: 2000 }), (e) => e.codigo === 'ORIGEM');
  assert.throws(() => T.autorizar(t, { codigo, origem: 'dono@meu', agora: 1000 + 10 * 60000 + 1 }), (e) => e.codigo === 'EXPIRADA');
  const alterada = { ...t, total: 99999 };
  assert.throws(() => T.autorizar(alterada, { codigo, origem: 'dono@meu', agora: 2000 }), (e) => e.codigo === 'CONTEUDO_MUDOU');
  const ok = T.autorizar(t, { codigo, origem: 'dono@meu', agora: 2000 });
  assert.equal(ok.estado, 'autorizado');
  assert.throws(() => T.autorizar(ok, { codigo, origem: 'dono@meu', agora: 2001 }), (e) => e.codigo === 'SEM_PEDIDO', 'replay não reaproveita');
  assert.throws(() => T.autorizar({ ...t, autorizacao: { ...t.autorizacao, usada: true } }, { codigo, origem: 'dono@meu', agora: 2000 }), (e) => e.codigo === 'JA_USADA');
});

test('C10 revalidação: preço, vendedor, estoque, endereço e pagamento mudados voltam a pedir autorização', () => {
  const T = require('./compras-transacao');
  const t = nova();
  const igual = { itens: [{ id: 'a', preco: 5000, vendedor: 'Loja X', disponivel: true }], total: 10000, enderecoHash: 'h1', pagamento: 'pix' };
  assert.equal(T.revalidar(t, igual).ok, true);
  assert.equal(T.revalidar(t, { ...igual, itens: [{ ...igual.itens[0], preco: 5040 }], total: 10080 }).ok, true, 'variação pequena (até 1% ou R$ 1) é tolerada');
  const campos = (atual) => T.revalidar(t, atual).mudancas.map((m) => m.campo);
  assert.ok(campos({ ...igual, itens: [{ ...igual.itens[0], preco: 6000 }], total: 12000 }).includes('preco'));
  assert.ok(campos({ ...igual, itens: [{ ...igual.itens[0], vendedor: 'Outro' }] }).includes('vendedor'));
  assert.ok(campos({ ...igual, itens: [{ ...igual.itens[0], disponivel: false }] }).includes('estoque'));
  assert.ok(campos({ ...igual, enderecoHash: 'h2' }).includes('endereco'));
  assert.ok(campos({ ...igual, pagamento: 'cartao' }).includes('pagamento'));
  assert.ok(campos({ ...igual, itens: [] }).includes('item'));
  assert.ok(campos({ ...igual, total: null }).includes('total'), 'total desconhecido bloqueia');
});

test('C11 execução: mudança antes de executar volta para autorização; timeout vira estado desconhecido e bloqueia repetição', () => {
  const T = require('./compras-transacao');
  let t = T.pedirAutorizacao(nova(), { origem: 'dono', agora: 1000 });
  t = T.autorizar(t, { codigo: t.autorizacao.codigo, origem: 'dono', agora: 1500 });
  assert.equal(T.podeExecutar(t, 1600).ok, true);
  assert.equal(T.podeExecutar(t, 1500 + 10 * 60000 + 1).ok, false, 'autorização vencida');
  const atual = { itens: [{ id: 'a', preco: 5000, vendedor: 'Loja X', disponivel: true }], total: 10000, enderecoHash: 'h1', pagamento: 'pix' };
  const mudou = T.iniciarExecucao(t, { ...atual, total: 20000, itens: [{ id: 'a', preco: 10000, vendedor: 'Loja X' }] }, 1700);
  assert.equal(mudou.executar, false);
  assert.equal(mudou.t.estado, 'aguardando_autorizacao');
  assert.equal(mudou.t.autorizacao, null, 'a aprovação anterior não vale mais');
  const vai = T.iniciarExecucao(t, atual, 1700);
  assert.equal(vai.executar, true);
  assert.equal(vai.t.estado, 'executando');
  assert.match(vai.t.chaveIdempotencia, /^[a-f0-9]{64}$/);
  const desconhecido = T.marcarDesconhecido(vai.t, 1800);
  assert.equal(desconhecido.estado, 'estado_desconhecido');
  assert.equal(T.podeExecutar(desconhecido, 1900).ok, false);
  assert.throws(() => T.iniciarExecucao(desconhecido, atual, 1900), (e) => e.codigo === 'NAO_EXECUTAR');
  assert.throws(() => T.transitar(desconhecido, 'executando'), (e) => e.codigo === 'TRANSICAO_INVALIDA', 'não existe retentativa automática');
  assert.equal(T.transitar(desconhecido, 'confirmado', { evidencia: { pedido: 'X1', fonte: 'consulta na loja' } }).estado, 'confirmado');
  assert.throws(() => T.iniciarExecucao(nova(), atual), (e) => e.codigo === 'NAO_EXECUTAR', 'sem autorização não executa');
});

// ------------------------------------------------------------------ C01/C02/C18: conector pelo navegador
const jsonLd = (obj) => `<html><head><script type="application/ld+json">${JSON.stringify(obj)}</script></head><body></body></html>`;

test('C03 extração: lê ofertas do JSON-LD, ignora bloco quebrado e usa meta tags só na falta dele', () => {
  const { extrairOfertas } = require('./marketplaces/extrair');
  const html = jsonLd([{ '@type': 'Product', name: 'Café Pilão 500g', brand: { name: 'Pilão' }, gtin13: '7891000100103', sku: 'X1',
    offers: { '@type': 'Offer', price: '19,90', availability: 'https://schema.org/InStock', seller: { name: 'Loja X' }, url: 'https://www.amazon.com.br/dp/B08N5WRWNW' } },
    { '@type': 'Product', name: 'Sem estoque', offers: { price: 10, availability: 'OutOfStock' } }])
    + '<script type="application/ld+json">{quebrado</script>';
  const o = extrairOfertas(html, 'https://www.amazon.com.br/s?k=cafe');
  assert.equal(o.length, 2);
  assert.deepEqual([o[0].titulo, o[0].marca, o[0].gtin, o[0].preco, o[0].vendedor, o[0].disponivel], ['Café Pilão 500g', 'Pilão', '7891000100103', 1990, 'Loja X', true]);
  assert.equal(o[1].disponivel, false);
  const lista = extrairOfertas(jsonLd({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', item: { '@type': 'Product', name: 'A', offers: { price: 5 } } }] }));
  assert.equal(lista[0].preco, 500);
  const meta = '<meta property="og:title" content="Produto Meta"><meta property="product:price:amount" content="1.234,50">';
  assert.deepEqual(extrairOfertas(meta).map((x) => [x.titulo, x.preco]), [['Produto Meta', 123450]]);
  assert.deepEqual(extrairOfertas('<html>nada</html>'), []);
  assert.equal(extrairOfertas(jsonLd({ '@type': 'Product', name: 'Preço torto', offers: { price: 'abc' } }))[0].preco, null);
});

test('C18 hosts e bloqueios: só domínios da loja, sem porta nem credencial; login, CAPTCHA e MFA param a Ponte', () => {
  const { urlPermitida, detectarBloqueio } = require('./marketplaces/lojas');
  assert.equal(urlPermitida('amazon', 'https://www.amazon.com.br/dp/B08N5WRWNW'), true);
  assert.equal(urlPermitida('amazon', 'https://www.amazon.com.br.evil.com/dp/B08N5WRWNW'), false);
  assert.equal(urlPermitida('amazon', 'http://www.amazon.com.br/'), false);
  assert.equal(urlPermitida('amazon', 'https://www.amazon.com.br:8443/'), false);
  assert.equal(urlPermitida('amazon', 'https://user:pw@www.amazon.com.br/'), false);
  assert.equal(urlPermitida('amazon', 'https://www.mercadolivre.com.br/'), false);
  assert.equal(urlPermitida('shopee', 'https://127.0.0.1/'), false);
  assert.equal(urlPermitida('shopee', 'https://169.254.169.254/latest/meta-data'), false);
  assert.equal(urlPermitida('mercadoLivre', 'https://http2.mlstatic.com/x.jpg'), true);
  assert.equal(urlPermitida('inexistente', 'https://a.com'), false);
  assert.equal(urlPermitida('amazon', 'http://127.0.0.1:9/x', { hostsExtras: ['127.0.0.1:9'] }), true);
  assert.deepEqual(detectarBloqueio('amazon', 'https://www.amazon.com.br/ap/signin?x=1', '<html>Entrar</html>'), { tipo: 'login' });
  assert.deepEqual(detectarBloqueio('amazon', 'https://www.amazon.com.br/dp/X', '<h4>Digite os caracteres que você vê abaixo</h4>'), { tipo: 'captcha' });
  assert.deepEqual(detectarBloqueio('shopee', 'https://shopee.com.br/buyer/login', 'Enviamos um código de verificação'), { tipo: 'mfa' });
  assert.equal(detectarBloqueio('amazon', 'https://www.amazon.com.br/dp/B08N5WRWNW', '<html>Produto normal</html>'), null);
});

test('C02 sessão da loja: cookies só da loja, cifrados, sem valor no estado e exigem a senha', (t) => {
  const sessao = require('./marketplaces/sessao');
  const base = pastaTemporaria(t);
  const futuro = Date.now() / 1000 + 86400;
  const cookies = [
    { name: 'session-id', value: 'SEGREDO-AMZ-123', domain: '.amazon.com.br', path: '/', expires: futuro, httpOnly: true, secure: true },
    { name: 'outro', value: 'x', domain: '.google.com', path: '/', expires: futuro },
    { name: 'velho', value: 'y', domain: '.amazon.com.br', path: '/', expires: 5 },
  ];
  assert.throws(() => sessao.guardar(base, 'amazon', cookies, ''), /PONTE_SENHA/);
  assert.throws(() => sessao.guardar(base, 'amazon', [cookies[1]], 'senha-de-teste'), /Nenhum cookie/);
  assert.deepEqual(sessao.guardar(base, 'amazon', cookies, 'senha-de-teste'), { loja: 'amazon', cookies: 1 });
  const arquivo = path.join(base, 'navegador-lojas', 'amazon.cookies.enc');
  assert.equal(fs.readFileSync(arquivo).includes('SEGREDO-AMZ-123'), false, 'nada em texto puro no disco');
  assert.equal(sessao.carregar(base, 'amazon', 'senha-de-teste').cookies[0].value, 'SEGREDO-AMZ-123');
  assert.equal(sessao.carregar(base, 'amazon', 'senha-errada').motivo, 'ilegivel');
  assert.equal(sessao.carregar(base, 'amazon', '').motivo, 'sem-senha');
  assert.equal(sessao.carregar(base, 'shopee', 'senha-de-teste').motivo, 'sem-sessao');
  const s = sessao.situacao(base, 'amazon', 'senha-de-teste');
  assert.equal(s.ativa, true);
  assert.equal(JSON.stringify(s).includes('SEGREDO'), false);
  assert.equal(sessao.remover(base, 'amazon'), true);
  assert.equal(sessao.remover(base, 'amazon'), false);
});

/** Navegador de mentira: páginas por URL e registro do que foi clicado. */
function navegadorDeMentira({ paginas = {}, textos = {}, clicaveis = new Set() } = {}) {
  const registro = { cliques: [], lancamentos: 0, fechados: 0, urls: [], cookies: null };
  let atual = '';
  const lancar = async ({ cookies, permitir }) => {
    registro.lancamentos++; registro.cookies = cookies;
    return {
      fechar: async () => { registro.fechados++; },
      pagina: {
        ir: async (u) => { registro.urls.push(u); atual = paginas[u]?.redireciona || u; if (!permitir(atual) ) atual = atual; },
        url: async () => atual,
        html: async () => paginas[atual]?.html ?? paginas[registro.urls.at(-1)]?.html ?? '',
        textoDe: async (sel) => textos[sel] ?? 'Adicionar ao carrinho',
        clicar: async (sel) => { if (!clicaveis.has(sel)) return false; registro.cliques.push(sel); return true; },
        definirQuantidade: async (sel, q) => { registro.cliques.push('qtd:' + q); },
        contar: async () => 2,
      },
    };
  };
  return { lancar, registro };
}

test('C01 conector: pesquisa normaliza ofertas, descarta link de fora da loja e fecha o navegador sempre', async (t) => {
  const { criarNavegador } = require('./marketplaces/navegador');
  const { LOJAS } = require('./marketplaces/lojas');
  const url = LOJAS.amazon.busca('café pilão');
  const html = jsonLd([
    { '@type': 'Product', name: 'Café Pilão 3 x 500g', offers: { price: 45, seller: 'Loja X', url: 'https://www.amazon.com.br/dp/B08N5WRWNW' } },
    { '@type': 'Product', name: 'Link de fora', offers: { price: 10, url: 'https://golpe.example.com/dp/B000000000' } },
  ]);
  const { lancar, registro } = navegadorDeMentira({ paginas: { [url]: { html } } });
  const nav = criarNavegador({ base: pastaTemporaria(t), lancar, agora: () => 7 });
  const r = await nav.pesquisar('amazon', 'café pilão');
  assert.equal(r.bloqueio, null);
  assert.equal(r.ofertas.length, 1);
  assert.deepEqual([r.ofertas[0].loja, r.ofertas[0].idExterno.id, r.ofertas[0].preco, r.ofertas[0].precoUnitario, r.ofertas[0].lidoEm], ['amazon', 'B08N5WRWNW', 4500, 3000, 7]);
  assert.equal(registro.fechados, 1);
  await assert.rejects(nav.pesquisar('amazon', 'a'), (e) => e.codigo === 'CONSULTA');
  await assert.rejects(nav.pesquisar('loja-fantasma', 'cafe'), (e) => e.codigo === 'LOJA');
  assert.equal(registro.fechados, 1, 'consulta recusada não abre navegador');
});

test('C01 conector: CAPTCHA, login e sessão ausente param sem insistir; redirecionamento para fora é bloqueado', async (t) => {
  const { criarNavegador } = require('./marketplaces/navegador');
  const { LOJAS } = require('./marketplaces/lojas');
  const urlBusca = LOJAS.shopee.busca('tenis');
  const link = 'https://shopee.com.br/Tenis-i.11.22';
  const { lancar, registro } = navegadorDeMentira({ paginas: {
    [urlBusca]: { html: '<html>Verifique que você não é um robô. captcha</html>' },
    [link]: { redireciona: 'https://phishing.example.com/login', html: '<html>login</html>' },
  } });
  const nav = criarNavegador({ base: pastaTemporaria(t), lancar, senha: 'x' });
  const r = await nav.pesquisar('shopee', 'tenis');
  assert.deepEqual(r.bloqueio, { tipo: 'captcha' });
  assert.deepEqual(r.ofertas, []);
  const semSessao = await nav.adicionarAoCarrinho('shopee', link, 1);
  assert.equal(semSessao.bloqueio.tipo, 'login');
  assert.equal(semSessao.bloqueio.semSessao, true);
  assert.equal(registro.lancamentos, 1, 'sem sessão nem abre o navegador para o carrinho');
  await assert.rejects(nav.lerAnuncio('shopee', link), (e) => e.codigo === 'REDIRECIONAMENTO');
  assert.equal(registro.fechados, registro.lancamentos);
});

test('C10 conector: adiciona ao carrinho com a sessão guardada e NUNCA clica em finalizar, pagar ou comprar agora', async (t) => {
  const { criarNavegador } = require('./marketplaces/navegador');
  const { LOJAS } = require('./marketplaces/lojas');
  const sessao = require('./marketplaces/sessao');
  const base = pastaTemporaria(t);
  sessao.guardar(base, 'amazon', [{ name: 's', value: 'v', domain: '.amazon.com.br', expires: Date.now() / 1000 + 9999 }], 'senha-t');
  const link = 'https://www.amazon.com.br/dp/B08N5WRWNW';
  const passos = LOJAS.amazon.passos;
  const clicaveis = new Set([passos.adicionar[0], passos.continuarCompra]);
  const { lancar, registro } = navegadorDeMentira({ paginas: { [link]: { html: '<html>produto</html>' }, [LOJAS.amazon.carrinho]: { html: '<html>carrinho</html>' } }, clicaveis });
  const nav = criarNavegador({ base, lancar, senha: 'senha-t' });
  const add = await nav.adicionarAoCarrinho('amazon', link, 3);
  assert.equal(add.ok, true);
  assert.equal(registro.cookies.length, 1, 'a sessão guardada foi entregue ao navegador');
  assert.deepEqual(registro.cliques, ['qtd:3', passos.adicionar[0]]);
  await assert.rejects(nav.adicionarAoCarrinho('amazon', link, 0), (e) => e.codigo === 'QTD');
  await assert.rejects(nav.adicionarAoCarrinho('amazon', 'https://www.amazon.com.br/s?k=x', 1), (e) => e.codigo === 'URL');
  // o botão do checkout diz "Finalizar compra": a Ponte recusa em vez de clicar
  const final = navegadorDeMentira({ paginas: { [LOJAS.amazon.carrinho]: { html: '<html>c</html>' } }, clicaveis, textos: { [passos.continuarCompra]: 'Finalizar compra' } });
  const nav2 = criarNavegador({ base, lancar: final.lancar, senha: 'senha-t' });
  await assert.rejects(nav2.prepararCheckout('amazon'), (e) => e.codigo === 'ACAO_FINAL');
  assert.deepEqual(final.registro.cliques, []);
  // botão neutro ("Fechar pedido"): avança até a conferência e para
  const neutro = navegadorDeMentira({ paginas: { [LOJAS.amazon.carrinho]: { html: '<html>c</html>' } }, clicaveis, textos: { [passos.continuarCompra]: 'Fechar pedido' } });
  const pronto = await criarNavegador({ base, lancar: neutro.lancar, senha: 'senha-t' }).prepararCheckout('amazon');
  assert.equal(pronto.pronto, true);
  assert.equal(pronto.homologado, false, 'seletores ainda não validados em conta real');
  assert.match(pronto.aviso, /não confirma pagamento/);
});

test('C01 conector: usa o limitador "navegador" (uma operação por vez) e respeita o prazo', async (t) => {
  const { criarNavegador, ACAO_FINAL } = require('./marketplaces/navegador');
  const { criarLimitador } = require('./limitador');
  const { LOJAS } = require('./marketplaces/lojas');
  for (const rotulo of ['Finalizar compra', 'Pagar agora', 'Comprar agora', 'Confirmar pedido', 'Place your order']) assert.match(rotulo, ACAO_FINAL);
  for (const rotulo of ['Adicionar ao carrinho', 'Fechar pedido', 'Continuar']) assert.doesNotMatch(rotulo, ACAO_FINAL);
  const limitador = criarLimitador({ limites: { navegador: 1 } });
  let ativos = 0, maximo = 0;
  const lancar = async () => {
    ativos++; maximo = Math.max(maximo, ativos);
    return { fechar: async () => { ativos--; }, pagina: { ir: async () => { await esperar(15); }, url: async () => LOJAS.amazon.busca('xx'), html: async () => '<html></html>', textoDe: async () => '', clicar: async () => false, definirQuantidade: async () => {}, contar: async () => 0 } };
  };
  const nav = criarNavegador({ base: pastaTemporaria(t), lancar, limitador });
  await Promise.all([nav.pesquisar('amazon', 'xx'), nav.pesquisar('amazon', 'yy'), nav.pesquisar('amazon', 'zz')]);
  assert.equal(maximo, 1);
  const lento = criarNavegador({ base: pastaTemporaria(t), prazoMs: 30, lancar: async () => ({ fechar: async () => {}, pagina: { ir: () => new Promise(() => {}), url: async () => '', html: async () => '', textoDe: async () => '', clicar: async () => false, definirQuantidade: async () => {}, contar: async () => 0 } }) });
  await assert.rejects(lento.pesquisar('amazon', 'xx'), (e) => e.codigo === 'PRAZO');
});

test('C01 driver real (Chromium): bloqueia host de fora, não baixa imagem e lê a página local', { skip: !fs.existsSync(process.env.NAVEGADOR || '/usr/bin/google-chrome') }, async (t) => {
  const http = require('node:http');
  const { lancarPuppeteer } = require('./marketplaces/navegador');
  let acessouFora = false;
  const servidor = http.createServer((req, res) => {
    if (req.url === '/fora') { acessouFora = true; return res.end('x'); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<html><body><button id="a">Adicionar</button><img src="/imagem.png"><script>fetch("http://127.0.0.1:' + servidor.address().port + '/fora").catch(()=>{})</script></body></html>');
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  t.after(() => servidor.close());
  const porta = servidor.address().port;
  const lancar = lancarPuppeteer({ executavel: process.env.NAVEGADOR || '/usr/bin/google-chrome' });
  const s = await lancar({ loja: 'amazon', cookies: [], permitir: (u) => new URL(u).pathname === '/' || u.startsWith('about:') });
  try {
    await s.pagina.ir('http://127.0.0.1:' + porta + '/');
    await esperar(300);
    assert.match(await s.pagina.html(), /Adicionar/);
    assert.equal(await s.pagina.textoDe('#a'), 'Adicionar');
    assert.equal(await s.pagina.contar('button'), 1);
    assert.equal(acessouFora, false, 'requisição fora do permitido foi abortada pelo navegador');
  } finally { await s.fechar(); }
});

test('C01 matriz das lojas: com sessão do navegador ela declara o que faz e o que continua com o dono', () => {
  const { matrizDaLoja } = require('./compras-capacidades');
  const sem = matrizDaLoja('amazon');
  const com = matrizDaLoja('amazon', false, false, true);
  const celula = (m, id) => m.find((e) => e.id === id).estado;
  assert.match(celula(sem, 'carrinho'), /não integrada/);
  assert.match(celula(com, 'carrinho'), /navegador autorizado; a validar no S20/);
  assert.match(celula(com, 'pagamento'), /Você confirma no site/);
  assert.equal(celula(matrizDaLoja('google', false, false, true), 'carrinho'), 'Não se aplica à fonte de pesquisa', 'fonte de pesquisa não ganha carrinho');
});
