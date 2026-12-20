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

test('C03 extração Amazon sem JSON-LD: lê blocos s-search-result e a página do produto sem presumir preço', () => {
  const { extrairOfertas } = require('./marketplaces/extrair');
  const busca = "<div role=\"listitem\" data-asin=\"B0TESTE123\" data-component-type=\"s-search-result\"><div data-cy=\"title-recipe\"><h2 aria-label=\"Anúncio patrocinado – Café Pilão 500 g\"><span>Café Pilão 500 g</span></h2></div><div data-cy=\"price-recipe\"><span class=\"a-price\" data-a-color=\"base\"><span class=\"a-offscreen\">R$&nbsp;35,49</span></span></div><span class=\"a-icon-alt\">4,8 de 5 estrelas</span></div><div role=\"listitem\" data-asin=\"B0TESTE124\" data-component-type=\"s-search-result\"><h2><span>Café Pilão 1 kg</span></h2><span class=\"a-price\"><span class=\"a-offscreen\">R$ 1.234,50</span></span></div><div data-component-type=\"s-search-result\" data-asin=\"SEMTITULO\"><span class=\"a-offscreen\">R$ 10,00</span></div>";
  const o = extrairOfertas(busca, 'https://www.amazon.com.br/s?k=cafe');
  assert.equal(o.length, 2, 'blocos sem título ficam de fora');
  assert.deepEqual([o[0].titulo, o[0].preco, o[0].link, o[0].reputacao], ['Café Pilão 500 g', 3549, 'https://www.amazon.com.br/dp/B0TESTE123', 4.8]);
  assert.equal(o[1].preco, 123450, 'lê milhar com ponto e vírgula decimal');
  const p = extrairOfertas("<span id=\"productTitle\"> Café Pilão 500 g </span><div id=\"corePriceDisplay_desktop_feature_div\"><span id=\"apex-pricetopay-accessibility-label\" class=\"aok-offscreen\"> R$&nbsp;35,49 </span><span class=\"a-price\"><span class=\"a-offscreen\">&nbsp;</span><span class=\"a-offscreen\">R$&nbsp;87,44</span></span></div><div id=\"availability\"> Em estoque <span>produto</span></div><span id=\"acrPopover\" title=\"4,8 de 5 estrelas\"></span><span class=\"a-icon-alt\">1,0 de 5 estrelas de outro produto</span>", 'https://www.amazon.com.br/dp/B0TESTE123');
  assert.equal(p.length, 1);
  assert.deepEqual([p[0].titulo, p[0].preco, p[0].disponivel, p[0].link, p[0].reputacao], ['Café Pilão 500 g', 3549, true, 'https://www.amazon.com.br/dp/B0TESTE123', 4.8]);
  const semPreco = extrairOfertas('<span id="productTitle">Sem preço</span>', 'https://www.amazon.com.br/dp/B0TESTE123');
  assert.equal(semPreco.length, 1); assert.equal(semPreco[0].preco, null, 'sem preço o produto não inventa oferta com valor');
  assert.equal(extrairOfertas('<div data-asin="B0TESTE125" data-component-type="s-search-result"><h2><span>Sem preço</span></h2></div>')[0].preco, null, 'preço ausente vira null, não zero');
});

test('C18 hosts e bloqueios: só domínios da loja, sem porta nem credencial; login, CAPTCHA e MFA param a Ponte', () => {
  const { urlPermitida, detectarBloqueio } = require('./marketplaces/lojas');
  assert.equal(urlPermitida('amazon', 'https://www.amazon.com.br/dp/B08N5WRWNW'), true);
  assert.equal(urlPermitida('amazon', 'https://www.amazon.com.br.evil.com/dp/B08N5WRWNW'), false);
  assert.deepEqual(detectarBloqueio('shopee', 'https://shopee.com.br/verify/captcha?x=1', '<html>Tente Novamente Mais Tarde</html>'), { tipo: 'captcha' }, 'a rota de captcha real da Shopee é bloqueio');
  assert.equal(detectarBloqueio('shopee', 'https://shopee.com.br/', '<html><script>"pcmall-captcha":1</script>Ir para o conteúdo</html>'), null, 'chave de asset em script não é CAPTCHA');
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
test('C02 verificar sessão: cookies não bastam; exige página autenticada e distingue bloqueio/erro', async (t) => {
  const { criarNavegador } = require('./marketplaces/navegador');
  const { LOJAS } = require('./marketplaces/lojas');
  const sessao = require('./marketplaces/sessao');
  const base = pastaTemporaria(t);
  const sem = await criarNavegador({ base, lancar: async () => { throw new Error('nao devia abrir'); }, senha: 'senha-t' }).verificarSessao('amazon');
  assert.equal(sem.estado, 'nao_configurado');
  sessao.guardar(base, 'amazon', [{ name: 'session-id', value: 'v', domain: '.amazon.com.br', path: '/', expires: Date.now() / 1000 + 86400 }], 'senha-t');
  const url = LOJAS.amazon.verificar;
  const ok = await criarNavegador({ base, senha: 'senha-t', lancar: navegadorDeMentira({ paginas: { [url]: { html: '<title>Sua conta</title> ...' } } }).lancar }).verificarSessao('amazon');
  assert.equal(ok.estado, 'autenticado_verificado');
  const semMarca = await criarNavegador({ base, senha: 'senha-t', lancar: navegadorDeMentira({ paginas: { [url]: { html: '<title>Inicio</title>' } } }).lancar }).verificarSessao('amazon');
  assert.equal(semMarca.estado, 'aguardando_autenticacao', 'cookie sozinho não comprova conta');
  const expirada = await criarNavegador({ base, senha: 'senha-t', lancar: navegadorDeMentira({ paginas: { [url]: { redireciona: 'https://www.amazon.com.br/ap/signin' }, 'https://www.amazon.com.br/ap/signin': { html: '<html>Entrar</html>' } } }).lancar }).verificarSessao('amazon');
  assert.equal(expirada.estado, 'sessao_expirada');
  const captcha = await criarNavegador({ base, senha: 'senha-t', lancar: navegadorDeMentira({ paginas: { [url]: { html: '<h4>Digite os caracteres que você vê abaixo</h4>' } } }).lancar }).verificarSessao('amazon');
  assert.equal(captcha.estado, 'verificacao_humana_necessaria');
  const risco = await criarNavegador({ base, senha: 'senha-t', lancar: navegadorDeMentira({ paginas: { [url]: { html: '<title>Erro</title> Hubo un error accediendo a esta pagina' } } }).lancar }).verificarSessao('amazon');
  assert.equal(risco.estado, 'verificacao_humana_necessaria', 'pagina de risco do ML vira verificacao humana');
  sessao.guardar(base, 'shopee', [{ name: 'SPC_U', value: 'v', domain: '.shopee.com.br', path: '/', expires: Date.now() / 1000 + 86400 }], 'senha-t');
  const shopeeOk = await criarNavegador({ base, senha: 'senha-t', lancar: navegadorDeMentira({ paginas: { [LOJAS.shopee.verificar]: { html: '<html></html>' } }, textos: { body: 'Shopee Brasil Carrinho 0 Favoritos' } }).lancar }).verificarSessao('shopee');
  assert.equal(shopeeOk.estado, 'autenticado_verificado', 'Shopee logada tem Carrinho e não Entrar');
  const shopeeOut = await criarNavegador({ base, senha: 'senha-t', lancar: navegadorDeMentira({ paginas: { [LOJAS.shopee.verificar]: { html: '<html></html>' } }, textos: { body: 'Entrar Carrinho 0' } }).lancar }).verificarSessao('shopee');
  assert.equal(shopeeOut.estado, 'aguardando_autenticacao', 'texto com Entrar não confirma conta');
  const erro = await criarNavegador({ base, senha: 'senha-t', lancar: async () => { throw new Error('sem chromium'); } }).verificarSessao('amazon');
  assert.equal(erro.estado, 'indisponibilidade_temporaria');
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
        definirQuantidade: async (sel, q) => { registro.cliques.push('qtd:' + q); return true; },
        contar: async (sel) => clicaveis.has(sel) ? 1 : 2,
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
  // botão ambíguo também não pode avançar: somente continuar até a conferência
  const neutro = navegadorDeMentira({ paginas: { [LOJAS.amazon.carrinho]: { html: '<html>c</html>' } }, clicaveis, textos: { [passos.continuarCompra]: 'Continuar para checkout' } });
  const pronto = await criarNavegador({ base, lancar: neutro.lancar, senha: 'senha-t' }).prepararCheckout('amazon');
  assert.equal(pronto.pronto, true);
  assert.equal(pronto.homologado, false, 'seletores ainda não validados em conta real');
  assert.match(pronto.aviso, /não confirma pagamento/);
});

test('C01 conector: usa o limitador "navegador" (uma operação por vez) e respeita o prazo', async (t) => {
  const { criarNavegador, ACAO_FINAL } = require('./marketplaces/navegador');
  const { criarLimitador } = require('./limitador');
  const { LOJAS } = require('./marketplaces/lojas');
  for (const rotulo of ['Finalizar compra', 'Pagar agora', 'Comprar agora', 'Confirmar pedido', 'Fechar pedido', 'Place your order']) assert.match(rotulo, ACAO_FINAL);
  for (const rotulo of ['Adicionar ao carrinho', 'Continuar para checkout', 'Continuar']) assert.doesNotMatch(rotulo, ACAO_FINAL);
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

// ------------------------------------------------------------------ M18/C17: alertas proativos
const gastoDe = (id, estab, dia, valor) => ({ id, banco: true, pluggyId: 'p' + id, estab, dia, valor });

test('M18 assinaturas: cobrança mensal estável vira sugestão com motivo, dados e atalho; variação grande ou intervalo errado não', () => {
  const { assinaturas } = require('./alertas-proativos');
  const g = [gastoDe(1, 'Streaming X', '2026-09-10', 39.9), gastoDe(2, 'STREAMING X', '2026-10-10', 39.9), gastoDe(3, 'Streaming X', '2026-11-09', 40.5), gastoDe(4, 'Streaming X', '2026-12-10', 39.9)];
  const [a] = assinaturas(g, '2026-12-14');
  assert.match(a.titulo, /assinatura: Streaming X/);
  assert.equal(a.dados.ocorrencias, 4);
  assert.ok(a.motivo.length > 10);
  assert.equal(a.acoes[0].destino, 'dinheiro/gastos/3');
  assert.equal(assinaturas([gastoDe(1, 'Y', '2026-10-10', 10), gastoDe(2, 'Y', '2026-11-10', 80), gastoDe(3, 'Y', '2026-12-10', 10)], '2026-12-14').length, 0, 'valor muito diferente');
  assert.equal(assinaturas([gastoDe(1, 'Z', '2026-12-01', 10), gastoDe(2, 'Z', '2026-12-08', 10), gastoDe(3, 'Z', '2026-12-13', 10)], '2026-12-14').length, 0, 'intervalo semanal não é mensal');
  assert.equal(assinaturas(g.slice(0, 2), '2026-12-14').length, 0, 'duas ocorrências não bastam');
  assert.equal(assinaturas(g, '2027-03-01').length, 0, 'assinatura que parou de cobrar não alerta');
  assert.equal(assinaturas([{ id: 1, estab: 'Sem banco', dia: '2026-10-01', valor: 1 }], '2026-12-14').length, 0);
});

test('M18 anomalia e reembolso parado: só avisam com base suficiente e nunca agem sozinhos', () => {
  const { anomalias, reembolsosParados, gerar } = require('./alertas-proativos');
  const hist = ['2026-07-05', '2026-08-06', '2026-09-04', '2026-10-05', '2026-11-04'].map((d, i) => gastoDe(i + 1, 'Padaria Sol', d, 30));
  const hoje = '2026-12-14';
  const [a] = anomalias([...hist, gastoDe(9, 'Padaria Sol', hoje, 450)], hoje);
  assert.match(a.titulo, /acima do normal: Padaria Sol/);
  assert.equal(a.dados.mediana, 3000);
  assert.equal(anomalias([...hist.slice(0, 2), gastoDe(9, 'Padaria Sol', hoje, 450)], hoje).length, 0, 'histórico curto');
  assert.equal(anomalias([...hist, gastoDe(9, 'Padaria Sol', hoje, 60)], hoje).length, 0, 'abaixo de R$ 100 não alerta');
  const agora = Date.parse('2026-12-14T12:00:00Z');
  const pedidos = [{ registros: [
    { loja: 'amazon', numero: 'A1', situacao: 'devolucao_pendente', atualizadoEm: agora - 12 * 86400000 },
    { loja: 'shopee', numero: 'S1', situacao: 'devolucao_pendente', atualizadoEm: agora - 2 * 86400000 },
    { loja: 'shopee', numero: 'S2', situacao: 'reembolso_anotado', atualizadoEm: agora - 30 * 86400000 },
  ] }];
  const r = reembolsosParados(pedidos, agora);
  assert.equal(r.length, 1);
  assert.match(r[0].titulo, /Compra na Amazon/); // A7: sem o número interno do pedido
  assert.doesNotMatch(r[0].titulo, /A1/);
  assert.doesNotMatch(r[0].titulo, /\d{2}\/\d{2}/, "sem a data do pedido, o título não traz data solta");
  assert.match(r[0].texto, /A devolução foi anotada em \d{2}\/\d{2}, há 12 dias/);
  assert.equal(r[0].dados.dias, 12);
  assert.deepEqual(gerar({ gastos: [], pedidos: [], agora }), []);
  assert.ok(gerar({ gastos: hist.concat(gastoDe(9, 'Padaria Sol', hoje, 450)), pedidos, hoje, agora }).length >= 2);
});

test('M18 a opção é opt-in e a tela Hoje não quebra se a sugestão falhar', () => {
  const { OPCOES } = require('./opcoes');
  assert.equal(OPCOES.alertasProativos.padrao, false);
  const { criarPainelCasa } = require('./painel-casa');
  const estado = { extras: { gastos: null }, compras: { pedidos: [{ registros: [{ situacao: 'devolucao_pendente', atualizadoEm: 'lixo' }] }] } };
  const casa = criarPainelCasa({ estado, salvarEstado() {}, mostrarAlertasProativos: () => true });
  assert.doesNotThrow(() => casa.hoje({ ...casa.dados(), melhorias: [], estacao: null }));
});

// ------------------------------------------------------------------ M04: acesso ao painel
test('M04 login: 5 falhas bloqueiam a origem com recuo progressivo; expira sozinho; outra origem não é afetada', async () => {
  const { criarLogin } = require('./painel-login');
  const crypto = require('node:crypto');
  const salt = crypto.randomBytes(64).toString('hex');
  const reg = { salt, hash: crypto.scryptSync('senha-correta', salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex') };
  let t = 1000000;
  const logs = [];
  const l = criarLogin({ agora: () => t, log: (x) => logs.push(x) });
  const tentar = async (ip, senha) => { const e = l.iniciar(ip); if (e.espera) return { espera: e.espera }; try { return { ok: await l.validar(ip, senha, reg) }; } finally { e.terminar(); } };
  for (let i = 0; i < 5; i++) assert.equal((await tentar('1.1.1.1', 'errada')).ok, false);
  const bloqueado = await tentar('1.1.1.1', 'senha-correta');
  assert.ok(bloqueado.espera >= 29, 'mesmo com a senha certa, a origem fica bloqueada');
  assert.equal((await tentar('2.2.2.2', 'senha-correta')).ok, true, 'outra origem entra');
  assert.ok(logs.some((x) => /bloqueada/.test(x)));
  t += 31000;
  assert.equal((await tentar('1.1.1.1', 'senha-correta')).ok, true, 'depois da espera, entra e zera as falhas');
  for (let i = 0; i < 5; i++) await tentar('3.3.3.3', 'errada');
  assert.ok((await tentar('3.3.3.3', 'errada')).espera <= 30, 'primeiro bloqueio: 30 s, e tentar durante o bloqueio não conta falha');
  t += 31000;
  assert.equal((await tentar('3.3.3.3', 'errada')).ok, false);
  assert.ok((await tentar('3.3.3.3', 'errada')).espera > 30, 'errar de novo depois da espera dobra o recuo');
  t += 31 * 60000;
  assert.equal((await tentar('3.3.3.3', 'senha-correta')).ok, true, 'o contador expira em 30 minutos');
});

test('M04 login: limite global por minuto e verificação de senha em paralelo limitada; entrada malformada é recusada', async () => {
  const { criarLogin } = require('./painel-login');
  let t = 5000000;
  const l = criarLogin({ agora: () => t });
  const a = l.iniciar('a'), b = l.iniciar('b');
  assert.ok(a.terminar && b.terminar);
  assert.ok(l.iniciar('c').espera, 'terceira origem em paralelo espera');
  assert.ok(l.iniciar('a').espera, 'mesma origem em paralelo espera');
  a.terminar(); b.terminar();
  for (let i = 0; i < 48; i++) l.iniciar('x' + (i % 2)).terminar?.();
  assert.ok(l.iniciar('novo').espera, 'passou de 50 tentativas no minuto');
  t += 61000;
  assert.ok(l.iniciar('novo').terminar, 'a janela reinicia');
  assert.equal(await l.validar('q', { toString: () => 'x' }, { salt: 'a', hash: 'b' }), false);
  assert.equal(await l.validar('q', 'x'.repeat(500), { salt: 'a'.repeat(128), hash: 'a'.repeat(128) }), false, 'senha enorme não chega ao scrypt');
});

test('M04 segundo fator: código TOTP vale uma vez, aceita só a janela vizinha e exige a senha também', async () => {
  const { criarLogin } = require('./painel-login');
  const crypto = require('node:crypto');
  const segredo = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const bytes = Buffer.from('Hello!\xDE\xAD\xBE\xEF'.repeat(3), 'latin1'); // só para gerar o código esperado abaixo
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let acc = 0, bits = 0; const chave = [];
  for (const c of segredo) { acc = (acc << 5) | alfabeto.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; chave.push((acc >>> bits) & 255); } }
  const codigoEm = (ms) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(ms / 30000))); const d = crypto.createHmac('sha1', Buffer.from(chave)).update(c).digest(); const o = d.at(-1) & 15; return String((d.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'); };
  const salt = crypto.randomBytes(64).toString('hex');
  const reg = { salt, hash: crypto.scryptSync('senha-ok', salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex') };
  let t = 1700000000000;
  const l = criarLogin({ agora: () => t, totp: segredo });
  assert.equal(l.segundoFator, true);
  const tenta = async (senha, codigo) => { const e = l.iniciar('ip' + Math.random()); try { return await l.validar('ip', senha, reg, codigo); } finally { e.terminar?.(); } };
  assert.equal(await tenta('senha-ok', undefined), false, 'sem código não entra');
  assert.equal(await tenta('senha-errada', codigoEm(t)), false, 'código certo com senha errada não entra');
  assert.equal(await tenta('senha-ok', codigoEm(t)), true);
  assert.equal(await tenta('senha-ok', codigoEm(t)), false, 'o mesmo código não vale duas vezes');
  t += 30000;
  assert.equal(await tenta('senha-ok', codigoEm(t)), true, 'o código da janela seguinte vale');
  t += 5 * 30000;
  assert.equal(await tenta('senha-ok', codigoEm(t - 4 * 30000)), false, 'código de 4 janelas atrás não vale');
  assert.ok(bytes.length > 0);
});

test('M04 reautenticação: o token vale uma vez, para a operação exata, e vence em 90 segundos', () => {
  const { criarReautenticacao, sensivel } = require('./painel-reautenticacao');
  const r = criarReautenticacao();
  const corpo = { acao: 'autorizar', pedido: 'abc' };
  assert.equal(sensivel('/api/compras', corpo), true);
  assert.equal(sensivel('/api/compras', { acao: 'listar' }), false);
  assert.equal(sensivel('/api/reiniciar', {}), true);
  assert.equal(sensivel('/api/chat', { publicar: true }), true);
  const token = r.conceder('sessao1', '/api/compras', corpo);
  assert.equal(r.consumir('sessao2', token, '/api/compras', corpo), false, 'outra sessão não usa');
  assert.equal(r.consumir('sessao1', token, '/api/compras', { ...corpo, pedido: 'outro' }), false, 'outra operação não usa');
  assert.equal(r.consumir('sessao1', 'token-errado', '/api/compras', corpo), false);
  assert.equal(r.consumir('sessao1', token, '/api/compras', corpo), true, 'tentativa errada de outro não gasta o token do dono');
  assert.equal(r.consumir('sessao1', token, '/api/compras', corpo), false, 'uso único');
  const t2 = r.conceder('sessao1', '/api/compras', corpo);
  assert.notEqual(t2, token, 'cada pedido gera um token novo');
  const real = Date.now;
  try {
    const t3 = r.conceder('sessao1', '/api/compras', corpo);
    Date.now = () => real() + 91000;
    assert.equal(r.consumir('sessao1', t3, '/api/compras', corpo), false, 'venceu');
  } finally { Date.now = real; }
});

test('M16 auditoria do painel: cada ação ganha um ID, guarda só rota, código e duração, e mantém as últimas 200', async () => {
  const { criarAuditoria } = require('./auditoria-painel');
  const { EventEmitter } = require('node:events');
  const estado = {};
  const a = criarAuditoria({ estado, salvarEstado() {} });
  const res = (codigo) => Object.assign(new EventEmitter(), { statusCode: codigo, writableFinished: true, cabecalhos: {}, setHeader(k, v) { this.cabecalhos[k] = v; } });
  const r1 = res(200);
  a.observar({ method: 'POST', url: '/api/compras?x=segredo' }, r1);
  assert.match(r1.cabecalhos['X-Request-Id'], /^[0-9a-f-]{36}$/);
  r1.emit('finish'); r1.emit('close');
  a.observar({ method: 'GET', url: '/api/compras' }, res(200));
  a.observar({ method: 'POST', url: '/api/inexistente' }, res(200));
  assert.equal(estado.auditoriaPainel.length, 1);
  assert.deepEqual(Object.keys(estado.auditoriaPainel[0]).sort(), ['duracaoMs', 'em', 'id', 'resultado', 'rota']);
  assert.equal(estado.auditoriaPainel[0].rota, '/api/compras', 'a consulta com parâmetros não é gravada');
  for (let i = 0; i < 230; i++) { const r = res(204); a.observar({ method: 'POST', url: '/api/acao' }, r); r.emit('finish'); }
  assert.equal(estado.auditoriaPainel.length, 200);
  assert.equal(a.listar().length, 120);
});

// ------------------------------------------------------------------ M05: estado em disco
test('M05 estado: JSON inválido, versão estranha e campos errados são recusados sem tocar no arquivo', (t) => {
  const { abrirEstado, validarEstado } = require('./estado-disco');
  const arq = path.join(pastaTemporaria(t), 'estado.json');
  fs.writeFileSync(arq, '{"canais":');
  assert.throws(() => abrirEstado(arq, {}), SyntaxError);
  assert.equal(fs.readFileSync(arq, 'utf8'), '{"canais":', 'o original continua lá, para análise');
  assert.throws(() => validarEstado('[]'), /incompatível/);
  assert.throws(() => validarEstado('{"versaoEsquema":99}'), /incompatível/);
  assert.throws(() => validarEstado('{"canais":[]}'), /canais/);
  assert.throws(() => validarEstado('{"vistos":{"a":"x"}}'), /vistos/);
  assert.throws(() => validarEstado('{"slackProcessadas":{}}'), /slackProcessadas/);
  assert.deepEqual(validarEstado('{"canais":{}}').canais, {});
});

test('M05 estado: grava a cópia válida, recusa alteração externa e disco cheio deixa o arquivo intacto e volta quando liberar', (t) => {
  const { abrirEstado } = require('./estado-disco');
  const arq = path.join(pastaTemporaria(t), 'estado.json');
  const { estado, gravar, status } = abrirEstado(arq, { canais: {} });
  estado.canais.a = 1; gravar();
  estado.canais.b = 2; gravar();
  assert.equal(JSON.parse(fs.readFileSync(arq + '.valido', 'utf8')).canais.b, undefined, 'a cópia válida é a versão anterior');
  assert.equal(status().gravavel, true);
  // disco cheio no meio da gravação
  const original = fs.readFileSync(arq, 'utf8');
  const escrever = fs.writeFileSync;
  fs.writeFileSync = (...a) => { if (typeof a[0] === 'number') throw Object.assign(new Error('sem espaço'), { code: 'ENOSPC' }); return escrever(...a); };
  estado.canais.c = 3;
  try { assert.throws(() => gravar(), /sem espaço/); } finally { fs.writeFileSync = escrever; }
  assert.equal(fs.readFileSync(arq, 'utf8'), original, 'o arquivo principal não foi tocado');
  assert.deepEqual([status().gravavel, status().codigo], [false, 'ENOSPC']);
  assert.equal(fs.readdirSync(path.dirname(arq)).filter((f) => f.endsWith('.tmp')).length, 0, 'sem lixo temporário');
  gravar();
  assert.equal(status().gravavel, true, 'liberou espaço: volta a gravar');
  assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).canais.c, 3);
  // alguém editou o arquivo por fora: a ponte não sobrescreve
  fs.writeFileSync(arq, JSON.stringify({ canais: { editado: true }, versaoEsquema: 1 }));
  estado.canais.d = 4;
  assert.throws(() => gravar(), (e) => e.code === 'ESTADO_ALTERADO');
  assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).canais.editado, true);
});

test('M05 estado: encerramento no meio da gravação (sobra de arquivo temporário) não afeta a abertura seguinte', (t) => {
  const { abrirEstado } = require('./estado-disco');
  const pasta = pastaTemporaria(t), arq = path.join(pasta, 'estado.json');
  const a = abrirEstado(arq, { canais: {} });
  a.estado.canais.x = 1; a.gravar();
  fs.writeFileSync(arq + '.0000-aaaa.tmp', '{"canais":{"parcial":tru');
  const b = abrirEstado(arq, { canais: {} });
  assert.deepEqual(b.estado.canais, { x: 1 });
});

test('M05 recuperar: com a ponte parada instala a última versão válida e preserva o arquivo ruim', (t) => {
  const { execFileSync } = require('node:child_process');
  const pasta = pastaTemporaria(t);
  for (const f of ['estado-disco.js', 'gravacao-atomica.js']) fs.copyFileSync(path.join(__dirname, f), path.join(pasta, f));
  const { abrirEstado } = require(path.join(pasta, 'estado-disco.js'));
  const arq = path.join(pasta, 'estado.json');
  const e = abrirEstado(arq, { canais: {} });
  e.estado.canais.a = 1; e.gravar(); e.estado.canais.a = 2; e.gravar();
  fs.writeFileSync(arq, 'quebrado');
  const rodar = (...args) => { try { return { saida: execFileSync(process.execPath, [path.join(pasta, 'estado-disco.js'), ...args], { encoding: 'utf8', stdio: 'pipe' }) }; } catch (x) { return { falhou: true, saida: String(x.stdout) + String(x.stderr) }; } };
  const v = rodar('verificar');
  assert.equal(v.falhou, true);
  assert.match(v.saida, /estado\.json indisponível/);
  assert.match(v.saida, /estado\.json\.valido válido/);
  assert.equal(rodar('recuperar').falhou, true, 'exige a confirmação de ponte parada');
  assert.match(rodar('recuperar', '--ponte-parada').saida, /Original preservado em estado\.json\.anterior-/);
  assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).canais.a, 1);
  assert.ok(fs.readdirSync(pasta).some((f) => f.startsWith('estado.json.anterior-')));
});

// ------------------------------------------------------------------ M22: webhook durável
test('M22 webhook: grava antes do 200, deduplica, devolve 503 se o disco falha e reprocessa o pendente depois do reinício', async (t) => {
  const { criarReceptor } = require('./webhook');
  const base = pastaTemporaria(t);
  const recebidos = [];
  let falha = true;
  const criar = () => criarReceptor({ base, porta: 0, log() {}, aoEvento: async (e) => { if (falha) throw new Error('consumidor fora'); recebidos.push(e.chaveIdempotencia); } });
  let r = criar();
  let { porta, token } = await r.iniciar();
  const enviar = (corpo, p = porta, tk = token) => fetch('http://127.0.0.1:' + p + '/pluggy?token=' + tk, { method: 'POST', body: JSON.stringify(corpo) });
  const ev = { event: 'transactions/created', eventId: 'ev-1' };
  assert.equal((await enviar(ev)).status, 200);
  assert.equal((await (await enviar(ev)).json()).duplicado, true, 'mesmo eventId não duplica');
  assert.equal(fs.readFileSync(path.join(base, 'webhook', 'eventos.jsonl'), 'utf8').trim().split('\n').length, 1, 'gravado uma vez');
  await esperar(50);
  assert.equal(r.status().pendentes, 1, 'o consumidor falhou: o evento continua pendente, não perdido');
  await r.fechar();
  // reinício: o evento pendente é reprocessado, uma vez só
  falha = false;
  r = criar();
  ({ porta, token } = await r.iniciar());
  for (let i = 0; i < 40 && !recebidos.length; i++) await esperar(50);
  assert.equal(recebidos.length, 1);
  await esperar(30);
  assert.equal(r.status().pendentes, 0);
  assert.equal((await (await enviar(ev, porta, token)).json()).duplicado, true);
  assert.equal((await enviar({ nao: 'evento' }, porta, token)).status, 400);
  assert.equal((await enviar(ev, porta, 'tokenerrado')).status, 401);
  // falha de disco: não confirma
  fs.rmSync(path.join(base, 'webhook', 'eventos.jsonl'));
  fs.mkdirSync(path.join(base, 'webhook', 'eventos.jsonl'));
  assert.equal((await enviar({ event: 'x', eventId: 'ev-2' }, porta, token)).status, 503, 'sem gravar, não devolve 200');
  assert.equal(r.status().ok, false);
  assert.equal((await enviar({ event: 'x', eventId: 'ev-3' }, porta, token)).status, 503, 'continua recusando até o armazenamento voltar');
  await r.fechar();
});


// ------------------------------------------------------------------ P2 rodada 1: pesquisa integrada
test('P2 R1: pesquisa integra as três lojas, mantém dados parciais e isola ofertas por sessão', async () => {
  const chamadas = [];
  const navegador = { pesquisar: async (loja, q) => {
    chamadas.push([loja, q]);
    if (loja === 'shopee') return { bloqueio: { tipo: 'captcha' }, ofertas: [] };
    if (loja === 'mercadoLivre') throw new Error('falha fictícia');
    return { ofertas: [
      { loja, link: 'https://www.amazon.com.br/dp/B08N5WRWNW', titulo: 'Café 500g', preco: 1500 },
      { loja, link: 'https://www.amazon.com.br/dp/B08N5WRWNW?ref=x', titulo: 'Café 500g', preco: 1500 },
      { loja, link: 'http://www.amazon.com.br/dp/B08N5WRWNW', titulo: 'inseguro', preco: 100 },
      { loja, link: 'https://example.org/dp/B08N5WRWNW', titulo: 'externo', preco: 100 },
    ] };
  } };
  let em = 1700000000000;
  const estado = {};
  const compras = require('./compras').criarCompras({ estado, salvarEstado: () => true, siteDasLojas: true, navegador, agora: () => em });
  const origem = 'painel:a';
  assert.deepEqual(compras.buscar('cafe').ofertas, []);
  assert.equal(chamadas.length, 0, 'pesquisa existente não abre navegador');
  const r = await compras.buscarAoVivo('cafe', origem);
  assert.deepEqual(chamadas.map(x => x[0]), ['mercadoLivre','amazon'], 'Shopee fora da pesquisa padrão');
  assert.equal(r.ofertasAoVivo.length, 1);
  const [o] = r.ofertasAoVivo;
  assert.equal(o.frete, null);
  assert.equal(o.similar, true);
  assert.deepEqual(r.lojasConsultadas.map(x => x.situacao), ['indisponivel','consultada']);
  assert.equal(compras.acao({ acao:'adicionar', oferta:o.id, qtd:1, revisao:0 }, 'painel:b').ok,false);
  assert.equal(compras.acao({ acao:'adicionar', oferta:o.id, qtd:1, revisao:0 }, origem).ok,true);
  assert.equal(estado.compras.itens[0].oferta.preco,1500);
  em += 10*60000;
  assert.equal(compras.acao({ acao:'adicionar', oferta:o.id, qtd:1, revisao:1 }, origem).ok,false);
});

test('P2 R1: pesquisa concorrente da mesma origem não abre outra loja nem reutiliza resultado antigo', async () => {
  const { criarPesquisaLojas } = require('./compras-pesquisa');
  let soltar, chamadas = 0;
  const p = criarPesquisaLojas({ navegador: { pesquisar: () => { chamadas++; return new Promise(ok => { soltar = ok; }); } } });
  const primeira = p.pesquisar('cafe','painel:a',['amazon']);
  const segunda = await p.pesquisar('arroz','painel:a',['amazon']);
  assert.equal(chamadas,1);
  assert.match(segunda.motivo,/em andamento/);
  assert.deepEqual(p.vigentes('painel:a'),[]);
  soltar({ ofertas: [] });
  await primeira;
});


// P2 R1–R7: regressões adicionais; execução oficial no S20.
test('P2 R1: prazo global preserva primeira loja e não inicia a terceira após cancelar a segunda', async()=>{
  const {criarPesquisaLojas}=require('./compras-pesquisa');
  const chamadas=[];
  const p=criarPesquisaLojas({prazoMs:40,navegador:{pesquisar:async(loja,q,{sinal})=>{
    chamadas.push(loja);
    if(loja==='amazon')return new Promise(()=>{});
    return {ofertas:[{loja,link:'https://produto.mercadolivre.com.br/MLB-123456789',titulo:'Café',preco:2000}]};
  }}});
  const r=await p.pesquisar('café','painel:a');
  assert.deepEqual(chamadas,['mercadoLivre','amazon']);
  assert.equal(r.ofertas.length,1);
  assert.deepEqual(r.lojas.map(x=>x.situacao),['consultada','prazo_excedido']);
});

test('P2 R1/R6: cancelamento durante inicialização não libera vaga até fechar navegador tardio', async t=>{
  const {criarNavegador}=require('./marketplaces/navegador');
  const {criarLimitador}=require('./limitador');
  const {LOJAS}=require('./marketplaces/lojas');
  const lim=criarLimitador({limites:{navegador:1}});
  let soltar, iniciou, abertos=0, fechados=0;
  const inicio=new Promise(ok=>{iniciou=ok;});
  const sessao=()=>({fechar:async()=>{fechados++;},pagina:{ir:async()=>{},url:async()=>LOJAS.amazon.busca('café'),html:async()=>'<html></html>'}});
  const nav=criarNavegador({base:pastaTemporaria(t),limitador:lim,lancar:async()=>{
    abertos++;
    if(abertos===1){iniciou();return new Promise(ok=>{soltar=()=>ok(sessao());});}
    return sessao();
  }});
  const controle=new AbortController();
  const primeira=nav.pesquisar('amazon','café',{sinal:controle.signal});
  await inicio;controle.abort();
  await assert.rejects(primeira,e=>e.codigo==='PRAZO');
  const segunda=nav.pesquisar('amazon','café');
  await new Promise(setImmediate);
  assert.equal(abertos,1);
  soltar();await segunda;
  assert.equal(abertos,2);assert.equal(fechados,2);
});

test('P2 R1/R4: sessão não aceita nomes arbitrários nem caminhos externos',t=>{
  const s=require('./marketplaces/sessao'),base=pastaTemporaria(t);
  for(const loja of ['../fora','constructor','__proto__']){
    assert.throws(()=>s.carregar(base,loja,'senha-t'),/Loja desconhecida/);
    assert.throws(()=>s.remover(base,loja),/Loja desconhecida/);
  }
});

test('P2 R2: moeda estrangeira e disponibilidade desconhecida não são confirmação de compra',()=>{
  const {extrairOfertas}=require('./marketplaces/extrair');
  const ofertas=extrairOfertas(jsonLd([{ '@type':'Product',name:'A',offers:{price:10,priceCurrency:'USD',availability:'PreOrder'} },
    {'@type':'Product',name:'B',offers:{price:20,priceCurrency:'BRL',availability:'https://schema.org/InStock'}}]));
  assert.equal(ofertas[0].preco,null);assert.equal(ofertas[0].disponivel,null);
  assert.equal(ofertas[1].preco,2000);assert.equal(ofertas[1].disponivel,true);
  const {idExterno}=require('./compras-normalizacao');
  assert.equal(idExterno('http://www.amazon.com.br/dp/B08N5WRWNW'),null);
});

test('P2 R2: histórico deduplica leitura diária e não anuncia melhor custo sem equivalência e frete',()=>{
  const I=require('./compras-inteligencia');
  const em=1700000000000;
  const o={id:'a',loja:'amazon',nome:'Café 500g',url:'https://www.amazon.com.br/dp/B08N5WRWNW',preco:2000,frete:null,taxas:null,idExterno:{id:'B08N5WRWNW'},leitura:em,disponivel:true};
  const h=I.registrarPrecos([], [o],em);
  assert.equal(I.registrarPrecos(h,[o],em+1000).length,1);
  assert.equal(I.registrarPrecos(h,[{...o,preco:1900,leitura:em+1000}],em+1000).length,2);
  const r=I.avaliar('café 500g',[o]);
  assert.equal(r.recomendacao,null);assert.equal(r.resultados[0].custo.completo,false);
  assert.equal(I.otimizar([{id:1,qtd:2,oferta:o}],[o],em).totalEstimado,null);
  const completo={...o,frete:500,taxas:0};
  assert.equal(I.otimizar([{id:1,qtd:2,oferta:completo}],[completo],em).totalEstimado,5000);
});

test('P2 R3: revisão ao vivo é persistida, exige mesma sessão, libera só links e não repete autorização',async()=>{
  const {criarCompras}=require('./compras');
  const em=1700000000000,origem='painel:a',estado={};
  const o={loja:'amazon',link:'https://www.amazon.com.br/dp/B08N5WRWNW',titulo:'Café 500g',preco:2000,vendedor:'Loja X',disponivel:true,idExterno:{id:'B08N5WRWNW'}};
  let consultas=0;
  const compras=criarCompras({estado,salvarEstado:()=>true,agora:()=>em,siteDasLojas: true, navegador:{
    pesquisar:async loja=>({ofertas:loja==='amazon'?[o]:[]}),
    lerAnuncio:async()=>{consultas++;return {anuncio:o};}
  }});
  const r=await compras.buscarAoVivo('café',origem);
  assert.equal(compras.acao({acao:'adicionar',oferta:r.ofertasAoVivo[0].id,qtd:1,revisao:0},origem).ok,true);
  const p=compras.acao({acao:'preparar',revisao:1},origem);
  assert.equal(p.ok,true);
  const autorizar=()=>compras.acao({acao:'autorizar',pedido:p.id},origem);
  assert.equal(autorizar().ok,false);
  assert.equal((await compras.verificarRevisao(p.id,'painel:b')).ok,false);
  assert.equal(consultas,0);
  assert.equal((await compras.verificarRevisao(p.id,origem)).ok,true);
  const a=autorizar();
  assert.equal(a.ok,true);assert.deepEqual(a.links,[o.link]);
  assert.equal(autorizar().ok,false);
  const salvo=estado.compras.pedidos[0];
  assert.equal(salvo.situacao,'checkout_assistido');
  assert.equal(salvo.conferenciaViva.transacao.estado,'autorizado');
  assert.equal(salvo.registros.length,0);
  const visao=require('./compras-pedidos').revisar(salvo,origem,em);
  assert.equal(visao.conferenciaViva.transacao,undefined);
});

test('P2 R4: alteração após aprovação e estoque desconhecido impedem execução',()=>{
  const T=require('./compras-transacao');
  let t=T.pedirAutorizacao(nova(),{origem:'dono',agora:1000});
  t=T.autorizar(t,{codigo:t.autorizacao.codigo,origem:'dono',agora:1500});
  assert.equal(T.podeExecutar({...t,total:99999},1600).ok,false);
  assert.equal(T.podeExecutar(t,601000).ok,false);
  const r=T.revalidar(t,{itens:[{id:'a',preco:5000,vendedor:'Loja X',qtd:3}],total:10000,enderecoHash:'h1',pagamento:'pix'});
  assert.equal(r.ok,false);
  assert.ok(r.mudancas.some(m=>m.campo==='estoque'));
  assert.ok(r.mudancas.some(m=>m.campo==='quantidade'));
});

test('P2 R3/R4: pedido removido do histórico não reaparece como nova compra no Gmail',()=>{
  const {anotarSugestao,registroExiste}=require('./compras-pedidos');
  const atual={pedidos:Array.from({length:100},(_,i)=>({id:'p'+i,situacao:'pedido_anotado',registros:[{loja:'amazon',numero:'ORDER'+i,situacao:'recebido'}]}))};
  const r=anotarSugestao(atual,{loja:'amazon',numero:'NOVO',em:1},10);
  assert.equal(r.ok,true);assert.equal(r.proximo.pedidos.length,100);
  assert.equal(registroExiste(r.proximo,'amazon','ORDER0'),true);
  assert.equal(anotarSugestao(r.proximo,{loja:'amazon',numero:'ORDER0'},11).ok,false);
});

test('P2 R4: logs ocultam cabeçalho com vários cookies e senha com espaços',()=>{
  const {redigir}=require('./redigir');
  assert.equal(redigir('Cookie: session=segredo; outro=valor'), 'Cookie: [oculto]');
  const texto=redigir('{"senha":"frase de teste com espaços"}');
  assert.equal(texto,'{"senha":"[oculto]"}');
});

test('P2 R5: alerta de duplicidade exige lançamentos distintos e não altera os gastos',()=>{
  const {duplicidades}=require('./alertas-proativos');
  const g=[gastoDe(1,'Loja X','2026-12-14',30),gastoDe(2,'Loja X','2026-12-14',30)];
  const antes=JSON.stringify(g);
  assert.equal(duplicidades(g,'2026-12-14').length,1);
  assert.equal(duplicidades([g[0],{...g[1],pluggyId:g[0].pluggyId}],'2026-12-14').length,0);
  assert.equal(JSON.stringify(g),antes);
});

test('P2 R6: cancelar rotina não libera a fila até o executor encerrar',async()=>{
  const {criarAgendador}=require('./agendador');
  let soltar,sinal,segundo=0,em=1000;
  const estado={},a=criarAgendador({estado,salvarEstado:()=>true,log:()=>{},agora:()=>em});
  a.incluir('a',{nome:'A',intervalo:10000,atraso:0,fila:'mesma',executar:s=>{sinal=s;return new Promise(ok=>{soltar=ok;});}});
  a.incluir('b',{nome:'B',intervalo:10000,atraso:0,fila:'mesma',executar:async()=>{segundo++;}});
  a.tique();assert.equal(a.cancelar('a'),true);assert.equal(sinal.aborted,true);
  a.tique();assert.equal(segundo,0);assert.equal(estado.rotinas.a.aguardaEncerramento,true);
  soltar();await new Promise(setImmediate);
  assert.equal(estado.rotinas.a.situacao,'cancelada');
  a.tique();await new Promise(setImmediate);assert.equal(segundo,1);
});


// R15: regressões dos fluxos R8–R14. Sem rede, credenciais ou compra real.
const revisaoSync=()=>({id:'r1',revisao:1,itens:[{qtd:2,oferta:{loja:'amazon',url:'https://www.amazon.com.br/dp/B08N5WRWNW',vendedor:'Loja X',variante:'SKU-A',preco:2000}}]});
const linhaSync=(qtd=1)=>({id:'B08N5WRWNW',vendedor:'Loja X',variante:'SKU-A',qtd,preco:2000});
const leituraSync=linhas=>({loja:'amazon',homologado:true,inventarioConfirmado:true,linhas});
test('P2 R11: sincronização exige inventário inequívoco e não altera itens de terceiros',()=>{
  const S=require('./compras-sincronizacao'),p=revisaoSync();
  assert.equal(S.planejar(p,'amazon',{...leituraSync([]),homologado:false}).ok,false);
  assert.equal(S.planejar(p,'amazon',leituraSync([{...linhaSync(),variante:'outra'}])).ok,false);
  assert.equal(S.planejar(p,'amazon',leituraSync([linhaSync(3)])).ok,false);
  const r=S.planejar(p,'amazon',leituraSync([linhaSync()]));
  assert.equal(r.ok,true);assert.equal(r.faltantes.length,1);assert.equal(r.faltantes[0].qtd,1);
  assert.equal(S.corresponde('amazon',leituraSync([linhaSync(2)]),r.alvo),true);
});
test('P2 R11: falha de persistência impede clique e resultado desconhecido preserva inventário esperado',async()=>{
  const S=require('./compras-sincronizacao'),p=revisaoSync(),plano=S.planejar(p,'amazon',leituraSync([]));
  let cliques=0;
  const nav={lerCarrinho:async()=>leituraSync([]),adicionarVerificado:async()=>{cliques++;throw Error('timeout');}};
  const args={pedido:p,loja:'amazon',escopo:plano.escopo,nav,autorizado:()=>true};
  await assert.rejects(S.executar({...args,persistir:()=>{throw Error('disco');}}),/disco/);
  assert.equal(cliques,0);
  const gravacoes=[];
  const r=await S.executar({...args,persistir:x=>gravacoes.push(x)});
  assert.equal(r.situacao,'indeterminado');assert.equal(cliques,1);
  assert.deepEqual(gravacoes.map(x=>x.situacao),['executando','indeterminado']);
  assert.deepEqual(gravacoes[0].alvo,plano.alvo);
});
test('P2 R11: execução verifica estado final e não repete adições quando já corresponde',async()=>{
  const S=require('./compras-sincronizacao'),p=revisaoSync();
  let qtd=1,cliques=0;const nav={lerCarrinho:async()=>leituraSync([linhaSync(qtd)]),adicionarVerificado:async(_,i)=>{qtd+=i.qtd;cliques++;return {ok:true};}};
  const plano=S.planejar(p,'amazon',await nav.lerCarrinho()),gravacoes=[];
  assert.equal((await S.executar({pedido:p,loja:'amazon',escopo:plano.escopo,nav,autorizado:()=>true,persistir:x=>gravacoes.push(x)})).situacao,'conferido');
  const outro=S.planejar(p,'amazon',await nav.lerCarrinho());
  assert.equal((await S.executar({pedido:p,loja:'amazon',escopo:outro.escopo,nav,autorizado:()=>true,persistir:x=>gravacoes.push(x)})).situacao,'ja_corresponde');
  assert.equal(cliques,1);
});
test('P2 R11: conector não homologado impede planejamento e não acessa carrinho',async()=>{
  const {criarCompras}=require('./compras');let leituras=0;
  const c=criarCompras({estado:{},salvarEstado:()=>{},siteDasLojas: true, navegador:{lerCarrinho:async()=>{leituras++;}}});
  assert.equal((await c.planejarSincronizacao('r1','amazon','painel:a')).ok,false);assert.equal(leituras,0);
});
test('P2 R12: histórico usa instante original e não fabrica nova leitura periódica',()=>{
  const I=require('./compras-inteligencia'),em=1700000000000;
  const o={loja:'amazon',idExterno:{id:'B08N5WRWNW'},preco:2000,leitura:em};
  const h=I.registrarPrecos([], [o],em+1000);
  assert.equal(h[0].em,em);
  assert.deepEqual(I.registrarPrecos(h,[o],em+2*86400000),h);
});
test('P2 R12: oportunidades exigem observações reais e pendência externa nunca autoriza repetição',()=>{
  const {quedasDePreco,revisoesPendentes}=require('./alertas-proativos'),em=1700000000000,d=86400000;
  const h=[{chave:'amazon:A',preco:10000,em:em-2*d},{chave:'amazon:A',preco:10000,em:em-d},{chave:'amazon:A',preco:8000,em}];
  assert.equal(quedasDePreco(h,em).length,1);
  assert.equal(quedasDePreco(h.slice(1),em).length,0);
  assert.equal(quedasDePreco(h,em+2*d).length,0);
  const r=revisoesPendentes({amazon:{situacao:'indeterminado',em}});
  assert.equal(r.length,1);assert.match(r[0].texto,/não repita/);
});
test('P2 R13: Gmail revogado invalida resultados em cache',async()=>{
  const {criarSugestoesPedidos}=require('./compras-gmail');let ativo=true;
  const g=criarSugestoesPedidos({google:{configurado:()=>ativo,metadadosPedidos:async()=>[]},jaRegistrado:()=>false,agora:()=>1700000000000});
  await g.listar();ativo=false;
  await assert.rejects(g.listar(),/autorizado/);assert.equal(g.selecionar('id'),null);
});
test('P2 R13: reautenticação de sincronização vincula ação e escopo',()=>{
  const {sensivel,criarReautenticacao}=require('./painel-reautenticacao'),r=criarReautenticacao(),rota='/api/compras/sincronizar',c={acao:'executar',loja:'amazon',escopo:'a'};
  assert.equal(sensivel(rota,c),true);assert.equal(sensivel(rota,{acao:'reconciliar'}),true);
  const token=r.conceder('sessao',rota,c);
  assert.equal(r.consumir('sessao',token,rota,{...c,escopo:'b'}),false);
  assert.equal(r.consumir('sessao',token,rota,c),true);
  assert.equal(r.consumir('sessao',token,rota,c),false);
});

test('lojas: sem PONTE_SENHA a sessão é guardada cifrada com uma chave própria', (t) => {
  const s = require('./marketplaces/sessao'), base = pastaTemporaria(t), antes = process.env.PONTE_SENHA;
  delete process.env.PONTE_SENHA;
  try {
    assert.equal(s.situacao(base, 'amazon').motivo, 'sem-senha');
    s.guardar(base, 'amazon', [{ name: 'at-acbbr', value: 'valor-secreto', domain: '.amazon.com.br', path: '/' }]);
    assert.equal(s.carregar(base, 'amazon').cookies[0].value, 'valor-secreto');
    assert.doesNotMatch(fs.readFileSync(path.join(base, 'navegador-lojas', 'amazon.cookies.enc'), 'latin1'), /valor-secreto/);
  } finally { if (antes !== undefined) process.env.PONTE_SENHA = antes; }
});

test('homologação: memória funciona sem PONTE_SENHA, com chave própria, e não troca a chave de dados gravados', (t) => {
  const { criarMemoriaPreferencias } = require('./memoria-preferencias'), antes = process.env.PONTE_SENHA;
  delete process.env.PONTE_SENHA;
  try {
    const base = pastaTemporaria(t), arquivo = path.join(base, '.chave-memoria');
    const nova = criarMemoriaPreferencias({ estado: {}, salvarEstado() {}, base });
    assert.equal(nova.atualizar({ id: 'inexistente' }).texto.includes('indisponível'), false);
    assert.equal(fs.readFileSync(arquivo, 'utf8').length, 64);
    fs.unlinkSync(arquivo);
    const antiga = criarMemoriaPreferencias({ estado: { memoriaPainelCifrada: 'dado-de-outra-chave' }, salvarEstado() {}, base });
    antiga.atualizar({ id: 'inexistente' });
    assert.equal(fs.existsSync(arquivo), false, 'com dado gravado, não cria chave nova');
  } finally { if (antes !== undefined) process.env.PONTE_SENHA = antes; }
});

test('contas: conferência de meses anteriores marca só o mês pedido e dá para desfazer', () => {
  const hoje = new Date(), dia = (d) => new Date(hoje.getFullYear(), hoje.getMonth() - d, 10).toISOString().slice(0, 10);
  const linha = (n, data) => ({ n, tipo: 'despesa', nome: 'Conta ' + n, valor: 10, data, pago: false });
  const estado = { contas: { seq: 3, lanc: [linha(1, dia(2)), linha(2, dia(1)), linha(3, dia(0))], fin: {}, noCartao: [] } };
  const c = require('./contas').criarContas({ estado, salvarEstado() {} });
  assert.equal(c.doPainel().anteriores.length, 2);
  assert.equal(c.quitarMes(dia(0).slice(0, 7)), 0, 'o mês atual não entra');
  assert.equal(c.quitarMes(dia(2).slice(0, 7)), 1);
  assert.deepEqual(estado.contas.lanc.map((x) => x.pago), [true, false, false]);
  c.marcar(1, false);
  assert.equal(estado.contas.lanc[0].pago, false);
});

test('contas: editar valor e data de um mês antigo', () => {
  const estado = { contas: { seq: 1, lanc: [{ n: 1, tipo: 'despesa', nome: 'Lixo', valor: 60, data: '2026-09-11', pago: false }], fin: {}, noCartao: [] } };
  const c = require('./contas').criarContas({ estado, salvarEstado() {} });
  assert.equal(c.editar(1, { valor: '0', data: '2026-09-11' }).ok, false);
  assert.equal(c.editar(1, { valor: '75,5', data: '2026-09-15' }).ok, true);
  assert.deepEqual([estado.contas.lanc[0].valor, estado.contas.lanc[0].data], [75.5, '2026-09-15']);
});

test('documentos: o painel só entrega o original guardado, por identificador conhecido', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'orig-')), hash = 'a'.repeat(64);
  fs.mkdirSync(path.join(base, 'documentos-arquivos'));
  fs.writeFileSync(path.join(base, 'documentos-arquivos', hash + '.pdf'), 'x');
  fs.writeFileSync(path.join(base, 'documentos.json'), JSON.stringify({ m1: { arquivo: 'a.pdf', tipo: 'application/pdf', hash, original: hash + '.pdf', lidoEm: '2026-12-14T10:00:00Z' }, m2: { arquivo: 'b.pdf', hash: 'b'.repeat(64), original: '../../segredo.pdf', lidoEm: '2026-12-13T10:00:00Z' } }));
  const cat = require('./painel-documentos').criarCatalogo({ base, estado: {} }), itens = cat.listar().itens.filter((i) => i.tipo === 'leitura');
  assert.equal(cat.abrirOriginal(itens[0].id).tamanho, 1);
  assert.equal(cat.abrirOriginal(itens[1].id), null);
  assert.equal(cat.abrirOriginal('x'), null);
  fs.rmSync(base, { recursive: true, force: true });
});

test('P3 R11: busca ao vivo pelo WhatsApp entende o pedido em linguagem natural e consulta as três lojas', async () => {
  const { criarCompras, interpretarBuscaAoVivo, lojasDoPedido } = require('./compras');
  assert.equal(interpretarBuscaAoVivo('Pesquisa ketchup Heinz nas três lojas e me diz onde compensa comprar.'), 'ketchup Heinz');
  assert.equal(interpretarBuscaAoVivo('pesquisar ao vivo café'), 'cafe');
  assert.equal(interpretarBuscaAoVivo('pesquisar nas lojas café'), null);
  assert.equal(interpretarBuscaAoVivo('pesquisar café na shopee'), 'cafe');
  // As lojas que ele citou é que são consultadas: "três lojas" = três mesmo; sem citar, vale o padrão.
  assert.deepEqual(lojasDoPedido('Pesquisa ketchup Heinz nas três lojas'), ['mercadoLivre', 'amazon', 'shopee']);
  assert.deepEqual(lojasDoPedido('pesquisar café na shopee'), ['shopee']);
  assert.deepEqual(lojasDoPedido('buscar café pilão na amazon'), ['amazon']);
  assert.deepEqual(lojasDoPedido('pesquisar preço de fralda na amazon e no mercado livre'), ['amazon', 'mercadoLivre']);
  assert.deepEqual(lojasDoPedido('pesquisar ao vivo café'), null, 'sem loja citada vale o padrão da pesquisa');
  const chamadas = [];
  const nav = { async pesquisar(loja) { chamadas.push(loja); return loja === 'amazon'
    ? { loja, bloqueio: null, ofertas: [{ loja, titulo: 'Ketchup Heinz 397g', preco: 1290, link: 'https://www.amazon.com.br/dp/B0TESTE123', disponivel: true }] }
    : { loja, bloqueio: null, ofertas: [] }; } };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav });
  const texto = await c.comandoAoVivo('x', 'Pesquisa ketchup Heinz nas três lojas e me diz onde compensa comprar.', 'meu:teste');
  assert.match(texto, /Pesquisa ao vivo — ketchup Heinz/);
  assert.match(texto, /Ketchup Heinz 397g/);
  assert.match(texto, /12,90/);
  assert.equal(chamadas.sort().join(','), 'amazon,mercadoLivre,shopee', '"nas três lojas" consulta as três de verdade');
  assert.equal(await c.comandoAoVivo('x', 'Pesquisa ketchup Heinz nas três lojas', null), null, 'sem origem não abre navegador');
});

test('busca ao vivo: frete grátis vem primeiro, mostra o frete e só traz o item pedido; "buscar X na amazon" também vale', async () => {
  const { criarCompras, interpretarBuscaAoVivo } = require('./compras');
  assert.equal(interpretarBuscaAoVivo('buscar café pilão na amazon'), 'cafe pilao');
  assert.equal(interpretarBuscaAoVivo('pesquisar preço de fralda na amazon e no mercado livre'), 'fralda');
  assert.equal(interpretarBuscaAoVivo('comparar preço arroz'), null);
  const nav = { async pesquisar(loja) { return loja === 'amazon'
    ? { loja, bloqueio: null, ofertas: [
      { loja, titulo: 'Café Pilão 500g barato com frete', preco: 2000, frete: 500, link: 'https://www.amazon.com.br/dp/B0AAAAAAA1' },
      { loja, titulo: 'Café Pilão 500g com frete grátis', preco: 2600, frete: 0, entrega: 'seg., 21 de dez.', freteCondicao: 'no seu primeiro pedido', link: 'https://www.amazon.com.br/dp/B0AAAAAAA2' },
      { loja, titulo: 'Cappuccino Pilão 200g', preco: 900, frete: 0, link: 'https://www.amazon.com.br/dp/B0AAAAAAA3' }] }
    : { loja, bloqueio: null, ofertas: [] }; } };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav });
  const r = await c.buscarAoVivo('café pilão 500g', 'painel:t');
  assert.deepEqual(r.ofertasAoVivo.map((o) => o.url.slice(-1)), ['2', '1'], 'cappuccino de 200g não é o item pedido; grátis antes do mais barato');
  const texto = await c.comandoAoVivo('x', 'buscar café pilão 500g na amazon', 'meu:teste');
  assert.ok(texto.indexOf('frete grátis') < texto.indexOf('frete R$'), 'frete grátis aparece primeiro');
  assert.match(texto, /seg\., 21 de dez\. — no seu primeiro pedido/);
  assert.match(texto, /total R\$\s*25,00/);
  assert.doesNotMatch(texto, /Cappuccino/);
});

test('Amazon por voz/texto: "ketchup 1 kg mais barato" e "põe arroz 1 quilo e feijão 1kg no carrinho" — só a Amazon, frete grátis primeiro, carrinho conferido, nunca compra', async () => {
  const { criarCompras, interpretarAmazon } = require('./compras');
  assert.deepEqual(interpretarAmazon('ketchup 1 kg mais barato'), { tipo: 'barato', itens: ['ketchup 1kg'] });
  assert.deepEqual(interpretarAmazon('Qual o ketchup Heinz 1 kg mais barato na Amazon?'), { tipo: 'barato', itens: ['ketchup heinz 1kg'] });
  assert.deepEqual(interpretarAmazon('busca café pilão, café melitta e café 3 corações mais barato na amazon').itens, ['cafe pilao', 'cafe melitta', 'cafe 3 coracoes']);
  assert.deepEqual(interpretarAmazon('põe arroz 1 quilo, feijão 1kg e molho de tomate no carrinho'), { tipo: 'carrinho', itens: ['arroz 1kg', 'feijao 1kg', 'molho de tomate'] });
  assert.deepEqual(interpretarAmazon('coloca no carrinho da amazon: sabão de máquina de lavar louça meio quilo').itens, ['sabao de maquina de lavar louca 500g']);
  assert.deepEqual(interpretarAmazon('busca o café mais barato de 3 marcas diferentes'), { tipo: 'barato', itens: ['cafe'], marcas: 3 });
  assert.deepEqual(interpretarAmazon('busca sabão de máquina de lavar louça mais barato de 1 quilo, meio quilo, umas coisas assim'), { tipo: 'barato', itens: ['sabao de maquina de lavar louca 1kg', 'sabao de maquina de lavar louca 500g'] });
  // jeitos de falar do dia a dia (áudio): "de um quilo", "me traz o link", "por favor", "na amazon" no fim
  for (const [x, itens] of [['ketchup de um quilo mais barato', ['ketchup 1kg']], ['ketchup mais barato de 1 kg na amazon', ['ketchup 1kg']], ['qual o ketchup mais barato de 1 quilo', ['ketchup 1kg']],
    ['põe arroz de um quilo e feijão de um quilo e molho de tomate no carrinho e me traz o link', ['arroz 1kg', 'feijao 1kg', 'molho de tomate']], ['por favor põe sabão em pó no carrinho', ['sabao em po']],
    ['joga leite 1 litro no carrinho', ['leite 1l']], ['busca sabão em pó mais barato de um quilo, meio quilo, umas coisas assim', ['sabao em po 1kg', 'sabao em po 500g']]]) assert.deepEqual(interpretarAmazon(x).itens, itens, x);
  for (const x of ['põe esse produto no carrinho', 'quanto gastei no mercado', 'me lembra de comprar arroz', 'mais barato']) assert.equal(interpretarAmazon(x), null, x);
  for (const x of ['carrinho', 'saldo', 'buscar café na amazon', 'o mais barato é o heinz']) assert.equal(interpretarAmazon(x), null, x);
  const lojasVistas = [], adicionados = [];
  let noCarrinho = 2;
  const nav = {
    async pesquisar(loja, q) { lojasVistas.push(loja); const ok = (n, p, f, id) => ({ loja, titulo: n, preco: p, frete: f, link: 'https://www.amazon.com.br/dp/B0' + id });
      if (/arroz/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Arroz Tio João 1kg', 700, 0, 'ARROZ001'), ok('Arroz Camil 5kg', 2500, 0, 'ARROZ002'), ok('Arroz Prato Fino 1kg', 500, 990, 'ARROZ003')] };
      return { loja, bloqueio: null, ofertas: [] }; },
    async adicionarAoCarrinho(loja, link, qtd) { adicionados.push([loja, link, qtd]); noCarrinho++; return { loja, ok: true, bloqueio: null, situacao: 'clique_enviado' }; },
    async lerCarrinho() { return { loja: 'amazon', bloqueio: null, itens: noCarrinho }; },
    async conferirNoCarrinho(loja, ids) { return { loja, lido: true, presentes: ids.filter((x) => adicionados.some((a) => a[1].endsWith(x))) }; },
  };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav });
  const barato = await c.comandoAoVivo('x', 'arroz 1 kg mais barato na amazon', 'meu:t');
  assert.match(barato, /Arroz Tio João 1kg/); assert.doesNotMatch(barato, /5kg/);
  assert.ok(barato.indexOf('Tio João') < barato.indexOf('Prato Fino'), 'frete grátis antes do mais barato com frete');
  assert.match(barato, /Nada foi comprado/); assert.deepEqual(adicionados, [], 'só procurar não mexe no carrinho');
  const cart = await c.comandoAoVivo('x', 'põe arroz 1 quilo e feijão 1kg no carrinho', 'meu:t');
  assert.deepEqual(adicionados, [['amazon', 'https://www.amazon.com.br/dp/B0ARROZ001', 1]], 'só o item achado vai; o que não existe não é inventado');
  assert.match(cart, /✅ \*arroz 1kg\*/); assert.match(cart, /⚠️ \*feijao 1kg\*: não achei na Amazon/);
  assert.match(cart, /todos os 1 apareceram/); assert.match(cart, /amazon\.com\.br\/gp\/cart\/view\.html/); assert.match(cart, /Não finalizei nem comprei nada/);
  assert.deepEqual([...new Set(lojasVistas)], ['amazon'], 'nenhuma outra loja é consultada');
  // "café mais barato de 3 marcas diferentes": uma oferta por marca, a mais barata de cada
  const cafes = { async pesquisar(loja) { const o = (n, p, f, id) => ({ loja, titulo: n, preco: p, frete: f, link: 'https://www.amazon.com.br/dp/B0' + id });
    return { loja, bloqueio: null, ofertas: [o('Café Pilão Extra Forte 500g', 2400, 0, 'CAFE0001'), o('Café Pilão Tradicional 250g', 1300, 0, 'CAFE0002'), o('Café Melitta Tradicional 500g', 2200, 0, 'CAFE0003'), o('Café 3 Corações Gourmet 500g', 2600, 0, 'CAFE0004'), o('Café Santa Clara 500g', 2100, 0, 'CAFE0005')] }; } };
  const cc = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: cafes });
  const tres = await cc.comandoAoVivo('x', 'busca o café mais barato de 3 marcas diferentes', 'meu:t');
  assert.match(tres, /R\$\s*48,00\/kg/, 'mostra o preço por kg');
  assert.match(tres, /o mais barato de 3 marca/); assert.equal((tres.match(/amazon\.com\.br\/dp\//g) || []).length, 3, 'três ofertas');
  assert.equal((tres.match(/Pilão/g) || []).length, 1, 'não repete a mesma marca');
  // "ketchup heinz 1kg" acha o "Heinz Ketchup Tradicional 1,033KG" (Amazon), mas não o de 743 g
  const { soDoItem } = require('./compras-pesquisa');
  const ket = soDoItem([{ nome: 'Heinz Ketchup Tradicional 1,033KG' }, { nome: 'Heinz Ketchup Tradicional 743g' }, { nome: 'Arrifana Ketchup 1 Kg' }, { nome: 'Ketchup Heinz 500 g' }], 'ketchup heinz 1kg');
  assert.deepEqual(ket.map((o) => o.nome), ['Heinz Ketchup Tradicional 1,033KG']);
  assert.equal(soDoItem([{ nome: 'Suco 900ml' }, { nome: 'Suco 1l' }, { nome: 'Suco 2l' }], 'suco 1l').length, 1, '900 ml e 2 l ficam de fora; só 1 l confere');
  const kit = await criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: { async pesquisar(loja) { const o = (n, p, f, id) => ({ loja, titulo: n, preco: p, frete: f, link: 'https://www.amazon.com.br/dp/B0' + id });
    return { loja, bloqueio: null, ofertas: [o('Heinz Ketchup Tradicional 1,033KG - 12 UNI', 20925, 5706, 'KIT00001'), o('Heinz Ketchup Tradicional 1,033KG', 2090, 0, 'KIT00002')] }; } } }).comandoAoVivo('x', 'ketchup heinz 1kg mais barato', 'meu:t');
  assert.match(kit, /KIT00002/); assert.doesNotMatch(kit, /12 UNI/, 'o fardo de 12 não entra quando ele pediu 1 kg');
  const so = { async pesquisar(loja) { return { loja, bloqueio: null, ofertas: [{ loja, titulo: 'Kit 6 Detergente Líquido Coco frasco 500ml', preco: 3999, frete: 0, link: 'https://www.amazon.com.br/dp/B0KITSO001' }, { loja, titulo: 'Finish Detergente Lava Louças em Pó 500ml', preco: 2000, frete: 0, link: 'https://www.amazon.com.br/dp/B0LOUCA001' }] }; } };
  const ck = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: { ...so, adicionarAoCarrinho: async () => { throw new Error('não podia adicionar kit'); }, lerCarrinho: async () => ({ itens: 0 }) } });
  assert.match(await ck.comandoAoVivo('x', 'detergente liquido 500ml mais barato', 'meu:t'), /só achei kit\/pacote/);
  const pk = await ck.comandoAoVivo('x', 'põe detergente liquido 500ml no carrinho', 'meu:t');
  assert.match(pk, /não pus no carrinho/); assert.doesNotMatch(pk, /LOUCA001/, 'lava-louças não entra quando ele pediu detergente líquido');
  // "2 caixas de leite": a quantidade vai ao carrinho; "3 corações" segue sendo nome
  const qs = require('./compras');
  assert.deepEqual(interpretarAmazon('adiciona 2 caixas de leite 1 litro no carrinho').itens, ['2 caixas de leite 1l']);
  const antesQ = adicionados.length;
  await c.comandoAoVivo('x', 'põe 2 pacotes de arroz 1kg no carrinho', 'meu:t');
  assert.equal(adicionados.at(-1)[2], 2, 'quantidade 2 chega ao navegador'); assert.equal(adicionados.length, antesQ + 1);
  assert.deepEqual(interpretarAmazon('põe café 3 corações no carrinho').itens, ['cafe 3 coracoes']);
  // foto do produto + legenda: mesmo fluxo; "parecidos" ignora a marca; "adiciona" põe no carrinho
  const termos = [];
  const nav2 = { ...nav, async pesquisar(loja, q) { termos.push(q); return nav.pesquisar(loja, 'arroz'); } };
  const mercado = { async lerFoto() { return { produto: 'Arroz', marca: 'Tio João', quantidade: 1, unidade: 'kg' }; } };
  const f = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav2, mercado });
  const a = await f.amazonDaFoto({}, 'procura produtos parecidos com esse aqui na Amazon', 'meu:t');
  assert.match(a, /Vi na foto: \*Arroz 1kg\* \(qualquer marca\)/); assert.doesNotMatch(a, /Tio João 1kg\*/); assert.equal(termos.at(-1), 'Arroz 1kg');
  const antes = adicionados.length;
  const b = await f.amazonDaFoto({}, 'adiciona este produto aqui, o mais barato que tiver na Amazon', 'meu:t');
  assert.match(b, /Vi na foto: \*Arroz Tio João 1kg\*/); assert.equal(adicionados.length, antes + 1, 'adicionar põe no carrinho'); assert.match(b, /Não finalizei nem comprei nada/);
  const c2 = await criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav2, mercado: { async lerFoto() { return { ehProduto: false }; } } }).amazonDaFoto({}, 'procura na amazon', 'meu:t');
  assert.match(c2, /Não consegui reconhecer o produto/);
});

test('documentos sem nome ganham nome pelo que foi lido, sem números longos', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nome-'));
  fs.writeFileSync(path.join(base, 'documentos.json'), JSON.stringify({ m1: { arquivo: '', tipo: 'image/jpeg', resumo: 'Um comprovante de pagamento do CPF 123.456.789-00. Valor pago.', lidoEm: '2026-12-10T12:00:00Z' } }));
  const item = require('./painel-documentos').criarCatalogo({ base, estado: {} }).listar().itens.find((i) => i.tipo === 'leitura');
  assert.match(item.titulo, /^Comprovante de pagamento do CPF •••, 10\/12$/);
  assert.equal(item.categoria, 'comprovante');
  fs.rmSync(base, { recursive: true, force: true });
});

test('P3 R5: extração dos cartões da busca Shopee (HTML do Chrome normal) com preço da vista e link -i.', () => {
  const { extrairOfertas } = require('./marketplaces/extrair');
  const html = '<div><a href="/Café-Pilão-Trad-500g-i.123.456?x=1"><div><span>R$</span><span>24,80</span><span>R$ 28,00</span></div></a></div>'
    + '<div><a aria-label="View product: Pilão Extra Forte 250g" href="/x-i.123.789"><span>R$ 19,49</span></a></div>';
  const o = extrairOfertas(html, 'https://shopee.com.br/search?keyword=cafe');
  assert.equal(o.length, 2);
  assert.equal(o[0].titulo, 'Café Pilão Trad 500g');
  assert.equal(o[0].preco, 2480);
  assert.match(o[0].link, /^https:\/\/shopee\.com\.br\/.*-i\.123\.456/);
  assert.equal(o[1].titulo, 'Pilão Extra Forte 250g');
  assert.equal(o[1].preco, 1949);
});


test('P3 inventário: diagnóstico só lê, não homologa e rejeita candidatos instáveis', async t=>{
  const {criarNavegador}=require('./marketplaces/navegador');
  const {LOJAS}=require('./marketplaces/lojas');
  const base=pastaTemporaria(t), loja='amazon';
  require('./marketplaces/sessao').guardar(base,loja,[{name:'s',value:'v',domain:'.amazon.com.br',expires:Date.now()/1000+9999}],'senha-t');
  const spec={linha:'.linha',vazio:'.vazio',link:'a',vendedor:'.vendedor',variante:'.sku',quantidade:'select',preco:'.unitario'};
  const linha={id:'B08N5WRWNW',vendedor:'Loja X',variante:'SKU-A',qtd:2,preco:2000};
  let leituras=0,instavel=false,duplicado=false,bloqueio=false;
  const lancar=async()=>({fechar:async()=>{},pagina:{
    ir:async()=>{},url:async()=>LOJAS[loja].carrinho,html:async()=>bloqueio?'captcha':'<html>carrinho</html>',
    contar:async()=>duplicado?2:1,mapearInventario:async()=>({candidatos:[{seletor:'.sku'}]}),
    lerInventario:async()=>{leituras++;return duplicado?[linha,linha]:[{...linha,qtd:instavel?leituras:2}];},
    clicar:async()=>assert.fail('diagnóstico não pode clicar'),definirQuantidade:async()=>assert.fail('diagnóstico não pode alterar quantidade')
  }});
  const nav=criarNavegador({base,lancar,senha:'senha-t'});
  const mapa=await nav.diagnosticarInventario(loja);
  assert.equal(mapa.situacao,'mapa_estrutural');assert.equal(mapa.homologado,false);assert.equal(leituras,0);
  const r=await nav.diagnosticarInventario(loja,{spec});
  assert.equal(r.situacao,'candidato_estavel');assert.deepEqual(r.linhasCandidatas,[linha]);assert.equal(r.homologado,false);
  assert.equal((await nav.lerCarrinho(loja)).inventarioConfirmado,false);
  instavel=true;
  assert.equal((await nav.diagnosticarInventario(loja,{spec})).linhasCandidatas,null);
  instavel=false;duplicado=true;
  assert.equal((await nav.diagnosticarInventario(loja,{spec})).linhasCandidatas,null);
  await assert.rejects(nav.diagnosticarInventario(loja,{spec:{linha:'.linha'}}),e=>e.codigo==='CONTRATO');
  bloqueio=true;
  assert.equal((await nav.diagnosticarInventario(loja,{spec})).bloqueio.tipo,'captcha');
});

test('P3: contratos de inventário e condições não transformam dados ambíguos em valores confirmados',()=>{
  const I=require('./marketplaces/inventario'),C=require('./marketplaces/condicoes');
  const l={link:'https://www.amazon.com.br/dp/B08N5WRWNW',vendedor:'Loja X',variante:'A',quantidade:'2',preco:'R$ 20,00'};
  assert.equal(I.normalizarLinhas('amazon',[l])[0].preco,2000);
  assert.equal(I.normalizarLinhas('amazon',[l,l]),null);
  assert.equal(I.normalizarLinhas('shopee',[l]),null);
  const linhas=I.normalizarLinhas('amazon',[l]);
  const r=C.normalizarResumo({subtotal:'R$ 40,00',frete:'R$ 5,00',taxas:'R$ 0,00',desconto:'R$ 2,00',total:'R$ 43,00',cashback:'R$ 3,00'},linhas);
  assert.equal(r.valorAPagar,4300);assert.equal(r.custoAposCashback,4000);
  assert.equal(C.normalizarResumo({subtotal:'R$ 40,00',total:'R$ 40,00'},linhas).conciliado,false);
});
test('P3: pedido requer identidade exata e estado explícito',()=>{
  const P=require('./marketplaces/pedidos'),l={numero:'123-ABC',situacao:'Entregue',rastreio:'AB123456789BR'};
  assert.equal(P.normalizarPedido([l],'123-ABC',7).envio,'delivered');
  assert.equal(P.normalizarPedido([l],'123',7),null);
  assert.equal(P.normalizarPedido([l,l],'123-ABC',7),null);
  assert.equal(P.normalizarPedido([{numero:'123-ABC',situacao:'desconhecido'}],'123-ABC',7),null);
});
test('P3: cashback não decide o menor desembolso e cotação expirada não vence',()=>{
  const I=require('./compras-inteligencia'),em=1700000000000,escopo='cesta';
  const c=(id,total,cashback,t=em)=>({id,escopo,em:t,homologado:true,resumo:{subtotal:total,frete:0,taxas:0,desconto:0,total,cashback,conciliado:true}});
  const r=I.compararCestas([c('a',2000,1000),c('b',1500,0),c('vencido',500,0,em-3600000)],{escopo,agora:em});
  assert.equal(r.melhor,'b');
});

test('P3 fechamento: cupom só confirma economia em condições conciliadas e mesma cesta',()=>{
  const C=require('./marketplaces/cupons');
  const antes={conciliado:true,subtotal:10000,frete:1000,taxas:0,total:11000};
  const depois={...antes,cupom:'TESTE10',desconto:1000,total:10000};
  assert.equal(C.conferirAplicacao('TESTE10',antes,depois).economia,1000);
  assert.equal(C.conferirAplicacao('TESTE10',antes,{...depois,frete:500}),null);
  assert.equal(C.conferirAplicacao('OUTRO',antes,depois),null);
  const em=1700000000000;
  assert.equal(C.compararCupons([{codigo:'TESTE10',confirmado:true,total:10000,escopo:'a',em},{codigo:'OUTRO',confirmado:false,total:1,escopo:'a',em}],{escopo:'a',agora:em}).melhor,'TESTE10');
});
test('P3 fechamento: cashback não credita automaticamente nem permite crédito superior ao previsto',()=>{
  const C=require('./compras-cashback'),em=Date.parse('2026-12-15T12:00:00Z');
  const r=C.atualizar({}, {etapa:'previsto',valor:'10,00',validade:'2026-12-31'},em);
  assert.equal(r.cashbackP3.situacao,'previsto');
  assert.equal(C.atualizar(r,{etapa:'creditado',valor:'11,00',dia:'2026-12-15'},em),null);
  assert.equal(C.atualizar(r,{etapa:'creditado',valor:'9,00',dia:'2026-12-15'},em).cashbackP3.creditado,900);
});
test('P3 fechamento: otimização agrupa cestas de lojas distintas sem repetir itens',()=>{
  const C=require('./compras-cestas'),em=1700000000000;
  const cot=(loja,itens,total)=>({loja,itens,escopo:'e',em,homologado:true,resumo:{conciliado:true,total}});
  const r=C.otimizarCestas([{id:1},{id:2}],[cot('amazon',[1,2],5000),cot('shopee',[1],1500),cot('mercadoLivre',[2],2000)],{escopo:'e',agora:em});
  assert.equal(r.melhor.total,3500);
  assert.equal(r.melhor.partes.length,2);
  assert.equal(C.otimizarCestas([{id:1},{id:2}],[cot('amazon',[1],100)],{escopo:'e',agora:em}).melhor,null);
});
test('P3 fechamento: perfil incompleto não homologa nenhuma operação',()=>{
  const C=require('./marketplaces/contratos-p3');
  const r=C.auditar('amazon',{});
  assert.equal(r.homologado,false);
  assert.ok(r.faltam.includes('inventario'));
});
test('P3 fechamento: recuperação distingue inventário original e alvo sem repetir operações',()=>{
  const S=require('./compras-sincronizacao');
  const l={id:'B08N5WRWNW',vendedor:'Loja',variante:'A',qtd:1,preco:1000};
  const leitura={loja:'amazon',homologado:true,inventarioConfirmado:true,linhas:[l]};
  const p=S.planejarEdicao('amazon',leitura,l,2);
  assert.equal(S.classificarRecuperacao('amazon',leitura,{...p,situacao:'executando'}),'sem_alteracao');
  assert.equal(S.classificarRecuperacao('amazon',{...leitura,linhas:[{...l,qtd:2}]},{...p,situacao:'indeterminado'}),'conferido');
});
test('P3 fechamento: parcelas exigem quantidade e total explícitos e reembolso não é crédito bancário',()=>{
  const C=require('./marketplaces/condicoes'),P=require('./marketplaces/pedidos');
  assert.equal(C.normalizarPagamento({parceladoTotal:'R$ 99,00'}).parcelado,null);
  assert.equal(C.normalizarPagamento({parceladoTotal:'R$ 99,00',parcelas:'3'}).parcelado,9900);
  assert.equal(P.normalizarPedido([{numero:'ABC-123',situacao:'Reembolso em processamento'}],'ABC-123',7).devolucao,'refund_pending');
});

test('P3 R06: modelos por loja não habilitam capacidades e perfil incompleto falha fechado',()=>{
  const P=require('./marketplaces/perfis-p3'),C=require('./marketplaces/contratos-p3'),{LOJAS}=require('./marketplaces/lojas');
  for(const loja of ['amazon','mercadoLivre','shopee']){
    const modelo=C.modelo(loja),a=C.auditar(loja,modelo);
    assert.equal(modelo.quantidadeAnuncio,P.candidatos(loja).quantidadeAnuncio);
    assert.equal(a.homologado,false);
    assert.ok(a.faltam.includes('inventario'));
    const cfg=P.configurarRevisado(loja,LOJAS[loja],{perfil:modelo,habilitar:{}});
    assert.equal(cfg.homologado,false);
    assert.equal(cfg.freteHomologado,false);
    assert.throws(()=>P.configurarRevisado(loja,LOJAS[loja],{perfil:modelo,habilitar:{inventario:true}}),/Perfil revisado incompleto/);
  }
});
test('P3 R06: perfil limpa placeholders sem completar campos obrigatórios',()=>{
  const {limparPerfil}=require('./marketplaces/perfis-p3');
  const perfil=limparPerfil({inventario:{linha:'.linha',vendedor:null},pedido:{envio:null,numero:'.numero'}});
  assert.deepEqual(perfil,{inventario:{linha:'.linha'},pedido:{numero:'.numero'}});
});
test('P3 R06: adição parcial conferida não admite preço diferente, remoção ou item extra',()=>{
  const S=require('./compras-sincronizacao');
  const a={id:'B08N5WRWNW',vendedor:'Loja',variante:'A',qtd:1,preco:1000};
  const b={id:'B012345678',vendedor:'Loja',variante:'B',qtd:1,preco:2000};
  const p={id:'r',revisao:1,itens:[{qtd:3,oferta:{loja:'amazon',url:'https://www.amazon.com.br/dp/'+a.id,vendedor:a.vendedor,variante:a.variante,preco:a.preco}},{qtd:1,oferta:{loja:'amazon',url:'https://www.amazon.com.br/dp/'+b.id,vendedor:b.vendedor,variante:b.variante,preco:b.preco}}]};
  const leitura=linhas=>({loja:'amazon',homologado:true,inventarioConfirmado:true,linhas});
  const plano=S.planejar(p,'amazon',leitura([a]));
  assert.equal(plano.ok,true);
  const pendente={...plano,operacao:'adicao',situacao:'indeterminado'};
  assert.equal(S.classificarRecuperacao('amazon',leitura([{...a,qtd:2}]),pendente),'parcial_conferido');
  assert.equal(S.classificarRecuperacao('amazon',leitura([]),pendente),'divergente');
  assert.equal(S.classificarRecuperacao('amazon',leitura([{...a,qtd:2,preco:900}]),pendente),'divergente');
  assert.equal(S.classificarRecuperacao('amazon',leitura([a,{...b,id:'B987654321'}]),pendente),'divergente');
  assert.equal(S.classificarRecuperacao('amazon',leitura([{...a,qtd:2}]),{...pendente,operacao:'edicao'}),'divergente');
});

test('P3 R09: inventário e leitura de cupons não autorizam mutações',()=>{
  const {configurarRevisado}=require('./marketplaces/perfis-p3');
  const {LOJAS}=require('./marketplaces/lojas');
  const perfil={inventario:{linha:'.linha',vazio:'.vazio',link:'a',vendedor:'.vendedor',variante:'.variante',quantidade:'input',preco:'.preco'},cuponsCarrinho:{linha:'.cupom',codigo:'.codigo',descricao:'.descricao'}};
  const registro={perfil,habilitar:{inventario:true,cupons:true},evidencias:{inventario:'evidencia-inventario-teste',cupons:'evidencia-cupons-teste'}};
  const cfg=configurarRevisado('amazon',LOJAS.amazon,registro);
  assert.equal(cfg.homologado,true);
  assert.equal(cfg.cuponsHomologados,true);
  assert.equal(cfg.adicaoHomologada,false);
  assert.equal(cfg.edicaoHomologada,false);
  assert.equal(cfg.aplicarCupomHomologado,false);
  assert.throws(()=>configurarRevisado('amazon',LOJAS.amazon,{...registro,habilitar:{...registro.habilitar,adicao:true}}),/Perfil revisado incompleto/);
  assert.throws(()=>configurarRevisado('amazon',LOJAS.amazon,{...registro,habilitar:{...registro.habilitar,aplicarCupom:true}}),/Perfil revisado incompleto/);
});

test('Amazon pelo número de avisos: avisa que começou a pesquisar (com tempo) e que está pondo no carrinho', async () => {
  const { criarCompras } = require('./compras');
  const avisos = [];
  const nav = { async pesquisar(loja) { return { loja, bloqueio: null, ofertas: [{ loja, titulo: 'Arroz 1kg', preco: 700, frete: 0, link: 'https://www.amazon.com.br/dp/B0ARROZ001' }] }; },
    async adicionarAoCarrinho() { return { ok: true, bloqueio: null }; }, async lerCarrinho() { return { itens: 1, bloqueio: null }; }, async conferirNoCarrinho(l, ids) { return { lido: true, presentes: ids }; } };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav, avisar: async (o, t) => { avisos.push([o, t]); } });
  await c.comandoAoVivo('x', 'mais barato amazon arroz 1kg; feijão 1kg; leite; café; açúcar', 'avisos:abc');
  assert.match(avisos[0][1], /Pesquisando na Amazon: 5 item.*Levo uns 2 min/);
  await c.comandoAoVivo('x', 'põe arroz 1kg no carrinho', 'avisos:abc');
  assert.match(avisos[1][1], /pondo no carrinho/);
  await c.comandoAoVivo('x', 'mais barato amazon arroz 1kg', 'meu:t');
  assert.equal(avisos.length, 2, 'fora do número de avisos não avisa por aqui');
});


test('Amazon: uma enquete por item com até 3 ofertas + "Pedir alteração"; tocar já põe no carrinho; item sem oferta recebe cartão "não achei"', async () => {
  const { criarCompras } = require('./compras');
  const adicionados = [], enquetes = [], cartoes = [];
  const nav = {
    async pesquisar(loja, q) { const ok = (n, p, id) => ({ loja, titulo: n, preco: p, frete: 0, link: 'https://www.amazon.com.br/dp/B0' + id });
      if (/arroz/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Arroz Tio João Tipo 1 1kg', 600, 'ARROZ001'), ok('Arroz Camil Tipo 1 1kg', 650, 'ARROZ002'), ok('Arroz Prato Fino 1kg', 700, 'ARROZ003'), ok('Arroz Namorado 1kg', 800, 'ARROZ004')] };
      if (/feijao/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Feijão Camil Carioca 1kg', 900, 'FEIJAO01')] };
      return { loja, bloqueio: null, ofertas: [] }; },
    async adicionarAoCarrinho(l, link) { adicionados.push(link); return { ok: true, bloqueio: null }; },
    async lerCarrinho() { return { itens: adicionados.length, bloqueio: null }; }, async conferirNoCarrinho(l, ids) { return { lido: true, presentes: ids }; },
  };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav, atrasoEnquete: 5, intervaloEnquete: 1,
    enquete: async (t, o, opts) => { enquetes.push({ t, o, opts }); return true; }, avisar: async (orig, txt) => { cartoes.push(txt); return true; } });
  assert.equal(await c.comandoAoVivo('x', 'mais barato amazon arroz 1kg', 'meu:t').then(() => enquetes.length), 0, 'fora do número de avisos não manda enquete');
  await c.comandoAoVivo('x', 'mais barato amazon arroz 1kg; feijão 1kg; ketchup 1kg', 'avisos:abc');
  // espera o agendamento terminar (sem sleep fixo: a suíte paralela pode atrasar o disparo)
  const limite = Date.now() + 10000;
  while ((enquetes.length < 2 || !cartoes.some((t) => /ketchup 1kg/.test(t))) && Date.now() < limite) await new Promise((r) => setTimeout(r, 10));
  assert.equal(enquetes.length, 2, 'uma enquete por item achado');
  assert.ok(enquetes[0].opts && typeof enquetes[0].opts === 'object' && !enquetes[0].opts.multipla, 'seleção única; 3º argumento nunca nulo (nulo quebrava a enquete de verdade)');
  const [arroz, feijao] = [enquetes[0].o, enquetes[1].o];
  assert.equal(arroz.length, 4, '3 ofertas + alterar'); assert.match(arroz[0], /^1.{1,6}Arroz Tio João.*R\$\s6,00/); assert.match(arroz[1], /^2.{1,6}Arroz Camil/); assert.match(arroz[2], /^3.{1,6}Arroz Prato Fino/);
  assert.doesNotMatch(arroz.join(), /Namorado/); assert.match(arroz[3], /Pedir alteração/); assert.ok(arroz.every((x) => x.length <= 100));
  assert.equal(feijao.length, 2, 'só 1 oferta disponível + alterar'); assert.match(feijao[0], /Feijão Camil/);
  assert.ok(cartoes.some((t) => /ketchup 1kg/.test(t) && /não achei/.test(t)), 'cartão do que não achou');
  assert.equal(await c.tocarEscolha(['outra coisa']), undefined);
  assert.match(await c.tocarEscolha([arroz[3]]), /me diga o que mudar/); assert.equal(adicionados.length, 0, 'alterar não põe nada');
  const r = await c.tocarEscolha([arroz[1]]);
  assert.match(r, /✅ \*arroz 1kg\*/); assert.match(r, /Camil/); assert.deepEqual(adicionados, ['https://www.amazon.com.br/dp/B0ARROZ002']);
  assert.match(await c.tocarEscolha([arroz[0]]), /já foi tratado/); assert.equal(adicionados.length, 1, 'não repete');
  assert.match(await c.tocarEscolha([feijao[0]]), /✅ \*feijao 1kg\*/); assert.equal(adicionados.length, 2);
  assert.match(await c.tocarEscolha(['✏️ Pedir alteração deste item (#zz)']), /expirou/);
});

test('Amazon: filtro tolerante (OMO sem a palavra "roupas" entra e fica à frente do Uau), kit não vira opção, "A ou B" pesquisa as duas, "100 folhas" não derruba lenço', async () => {
  const { criarCompras } = require('./compras');
  const consultas = [], enquetes = [];
  const nav = { async pesquisar(loja, q) { consultas.push(q); const ok = (n, p, id) => ({ loja, titulo: n, preco: p, frete: 0, link: 'https://www.amazon.com.br/dp/B0' + id });
      if (/sabao/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Sabão Líquido Refil Uau Lava Roupas Perfumes Rosas 800 ml', 1999, 'UAU00001'), ok('Sabão Líquido OMO Lavagem Perfeita, Refil, 900ml', 1299, 'OMO00001'), ok('Kit com 3 Sabão Líquido Lava Roupas Omo Refil 900ml', 5414, 'KIT00001'), ok('Detergente Lava Louças Ypê 500ml', 300, 'YPE00001')] };
      if (/lenco/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Lenços Umedecidos Huggies Max Cuidado 96 Unidades', 1500, 'LENC0001'), ok('Lenços Umedecidos Pom Pom 100 Unidades', 1200, 'LENC0002')] };
      if (/leite em po/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Leite em Pó Integral Ninho 400g', 2500, 'NINHO001')] };
      if (/leite liquido/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Leite Líquido Integral Piracanjuba 4l', 3200, 'PIRA0001')] };
      return { loja, bloqueio: null, ofertas: [] }; },
    async adicionarAoCarrinho() { return { ok: true, bloqueio: null }; }, async lerCarrinho() { return { itens: 0, bloqueio: null }; }, async conferirNoCarrinho(l, ids) { return { lido: true, presentes: ids }; } };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav, atrasoEnquete: 5, intervaloEnquete: 1, enquete: async (t, o) => { enquetes.push({ t, o }); return true; }, avisar: async () => true });
  await c.comandoAoVivo('x', 'mais barato amazon sabao roupas liquido refil; lenco umedecido 100 folhas; leite em po ou leite liquido 4l', 'avisos:abc');
  await new Promise((r) => setTimeout(r, 150));
  const sabao = enquetes.find((e) => /sabao/.test(e.t)).o;
  assert.match(sabao[0], /OMO/); assert.match(sabao[1], /Uau/); assert.doesNotMatch(sabao.join(), /Kit|Ypê/i);
  const lenco = enquetes.find((e) => /lenco/.test(e.t)).o; assert.ok(lenco.length >= 3, 'dois lenços + alterar');
  const leite = enquetes.find((e) => /leite/.test(e.t)).o; assert.match(leite.join(' '), /Ninho/); assert.match(leite.join(' '), /Piracanjuba/);
  assert.ok(consultas.some((q) => /leite em po/.test(q)) && consultas.some((q) => /leite liquido/.test(q)), 'as duas alternativas foram pesquisadas');
});

test('Amazon: mais barato de verdade (frete "a confirmar" não vai para o fim), utensílio não é o alimento, plural acha singular, rótulo traz o preço por kg', async () => {
  const { criarCompras } = require('./compras');
  const enquetes = [];
  const nav = { async pesquisar(loja, q) { const ok = (n, p, id, frete) => ({ loja, titulo: n, preco: p, frete, link: 'https://www.amazon.com.br/dp/B0' + id });
      if (/suco/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Suco Detox Blessy Melancia em Pó 210g', 15381, 'DETOX001', 0), ok('Suco em Pó Tang Laranja 18g', 120, 'TANG0001', undefined), ok('Suco em Pó Fresh Uva 25g', 150, 'FRESH001', undefined)] };
      if (/alho/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Triturador de Alho Manual em Aço Inox', 1090, 'TRIT0001', 0), ok('Alho Triturado Sem Sal Pote 200g', 890, 'ALHO0001', 0)] };
      if (/tempero/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Mix de Tempero Baiano Kitano 40g', 590, 'TEMP0001', 0)] };
      return { loja, bloqueio: null, ofertas: [] }; },
    async adicionarAoCarrinho() { return { ok: true, bloqueio: null }; }, async lerCarrinho() { return { itens: 0, bloqueio: null }; }, async conferirNoCarrinho(l, ids) { return { lido: true, presentes: ids }; } };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav, atrasoEnquete: 5, intervaloEnquete: 1, enquete: async (t, o) => { enquetes.push({ t, o }); return true; }, avisar: async () => true });
  await c.comandoAoVivo('x', 'mais barato amazon suco em po; alho triturado; mix de temperos', 'avisos:abc');
  await new Promise((r) => setTimeout(r, 150));
  const suco = enquetes.find((e) => /suco/.test(e.t)).o; assert.match(suco[0], /Fresh/); assert.match(suco[1], /Tang/); assert.doesNotMatch(suco.join(), /Detox/); // suplemento detox não é suco em pó (relatório da Casa, 16/12)
  const alho = enquetes.find((e) => /alho/.test(e.t)).o; assert.match(alho[0], /Alho Triturado/); assert.doesNotMatch(alho.join(), /Triturador/);
  const tempero = enquetes.find((e) => /tempero/.test(e.t)); assert.ok(tempero && /Tempero Baiano/.test(tempero.o[0]), 'mix de temperos acha "Mix de Tempero"');
  assert.match(alho[0], /\/kg\)/, 'mostra o preço por kg quando o anúncio tem a medida'); assert.ok(alho.every((x) => x.length <= 100));
});

test('Amazon: só utensílio vira "não achei" (não "kit"); "suco em pó" também pesquisa "refresco em pó"', async () => {
  const { criarCompras } = require('./compras');
  const consultas = [], cartoes = [], enquetes = [];
  const nav = { async pesquisar(loja, q) { consultas.push(q); const ok = (n, p, id) => ({ loja, titulo: n, preco: p, frete: 0, link: 'https://www.amazon.com.br/dp/B0' + id });
      if (/alho/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Triturador de Alho Manual em Aço Inox', 1090, 'TRIT0001')] };
      if (/refresco/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Refresco em Pó Tang Laranja 18g', 120, 'TANG0001')] };
      if (/suco/.test(q)) return { loja, bloqueio: null, ofertas: [ok('Suco Detox Blessy Melancia em Pó 210g', 15381, 'DETOX001')] };
      return { loja, bloqueio: null, ofertas: [] }; },
    async adicionarAoCarrinho() { return { ok: true, bloqueio: null }; }, async lerCarrinho() { return { itens: 0, bloqueio: null }; }, async conferirNoCarrinho(l, ids) { return { lido: true, presentes: ids }; } };
  const c = criarCompras({ estado: {}, salvarEstado() {}, siteDasLojas: true, navegador: nav, atrasoEnquete: 5, intervaloEnquete: 1, enquete: async (t, o) => { enquetes.push({ t, o }); return true; }, avisar: async (o, t) => { cartoes.push(t); return true; } });
  const texto = await c.comandoAoVivo('x', 'mais barato amazon alho triturado; suco em po', 'avisos:abc');
  await new Promise((r) => setTimeout(r, 150));
  assert.match(texto, /\*alho triturado\*: não achei/); assert.doesNotMatch(texto, /kit\/pacote/);
  assert.ok(cartoes.some((t) => /alho triturado/.test(t) && /não achei/.test(t)));
  assert.ok(consultas.includes('refresco em po'), 'pesquisou o nome de prateleira');
  const suco = enquetes.find((e) => /suco/.test(e.t)).o; assert.match(suco[0], /Tang/);
});
