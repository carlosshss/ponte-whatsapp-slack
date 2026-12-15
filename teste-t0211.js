'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { instrucaoMissao, problemaDeTexto } = require('./contato-lojas');

test('lojas: a missão manda informar CPF, RG, endereço etc. sem perguntar ao dono; senha, cartão e código continuam barrados', () => {
  const t = instrucaoMissao('saber o preço da cômoda', 'Olá, tem cômoda?');
  assert.match(t, /informe SEM perguntar ao dono/);
  assert.match(t, /CPF, RG, data de nascimento, endereço/);
  assert.match(t, /NUNCA informe senhas, número de cartão, códigos/);
  assert.equal(problemaDeTexto('Meu e-mail é fulano@exemplo.com', []), null);
  assert.equal(problemaDeTexto('Meu CPF é 123.456.789-09, RG 12.345.678-9, nasci em 01/02/1990, moro na Rua A, 10', []), null, 'CPF, RG, nascimento e endereço podem ir');
  assert.equal(problemaDeTexto('meu telefone é 5547988131507', []), null, 'telefone com 55 não é cartão');
  assert.match(problemaDeTexto('cartão 4539 1488 0343 6467', []), /cartão/);
  assert.match(problemaDeTexto('o código é 482913', []), /código/);
  assert.match(problemaDeTexto('minha senha é abc', []), /senha/);
});

test('lojas: o e-mail que o dono responde a uma pergunta do robô é guardado no perfil (e não some da próxima vez)', async () => {
  const { criarAgente } = require('./agente');
  const itens = []; let n = 0;
  const cofre = {
    salvar(item) { const it = { id: ++n, ...item }; itens.push(it); return it; },
    resumo: () => itens.map((i) => ({ id: i.id, tipo: i.tipo, titulo: i.titulo })),
    pegar: (id) => itens.find((i) => i.id === id) || null,
    apagar: (id) => { const i = itens.findIndex((x) => x.id === id); if (i >= 0) itens.splice(i, 1); },
    listar: () => itens,
  };
  const estado = { perfis: { carlos: { falarComo: 'Carlos Henrique', detalhes: '' } }, perfilPadrao: 'carlos', missoes: {} };
  const avisos = [];
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath, contatos: [] }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {}, cofre,
    canalDoDono: { enviar: async (t) => { avisos.push(String(t)); return true; }, enquete: async () => true } });
  const c = { apelido: 'lojas-colombo' };
  assert.equal(await agente.guardarDadoRespondido(c, 'A Colombo pediu para confirmar meu e-mail. Posso informar qual e-mail?', 'pode ser Fulano.Teste@Exemplo.com'), true);
  const perfil = itens.find((i) => i.titulo === 'perfil carlos');
  assert.equal(JSON.parse(perfil.conteudo).email, 'fulano.teste@exemplo.com');
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual e-mail?', 'fulano.teste@exemplo.com'), false, 'igual ao que já está: não repete o aviso');
  assert.equal(await agente.guardarDadoRespondido(c, 'Posso informar o e-mail?', 'sim'), false, 'resposta sem e-mail não guarda nada');
  avisos.length = 0;
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual o seu CPF?', '123.456.789-09'), true);
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual o seu RG?', 'meu rg é 12.345.678-9'), true);
  const dados = JSON.parse(itens.find((i) => i.titulo === 'perfil carlos').conteudo);
  assert.equal(dados.cpf, '12345678909'); assert.equal(dados.rg, '12.345.678-9'); assert.equal(dados.email, 'fulano.teste@exemplo.com', 'o e-mail antigo continua');
  const chat = avisos.join('\n');
  assert.ok(!chat.includes('12345678909') && !chat.includes('123.456.789') && !chat.includes('12.345.678'), 'CPF/RG nunca aparecem inteiros no chat: ' + chat);
  assert.match(chat, /CPF \(•••09\)/);
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual o seu CPF?', 'não lembro'), false);
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual a sua data de nascimento?', '15/03/1990'), true);
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual o seu endereço completo?', 'Rua das Flores, 10, Centro, Rio do Sul'), true);
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual o CEP?', '89160-000'), true);
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual o seu telefone?', '(47) 98813-1507'), true);
  const d2 = JSON.parse(itens.find((i) => i.titulo === 'perfil carlos').conteudo);
  assert.equal(d2.data_nascimento, '15/03/1990'); assert.equal(d2.endereco, 'Rua das Flores, 10, Centro, Rio do Sul'); assert.equal(d2.cep, '89160-000'); assert.equal(d2.telefone, '47988131507');
  assert.equal(d2.cpf, '12345678909', 'o que já estava continua');
  assert.equal(await agente.guardarDadoRespondido(c, 'Qual a sua senha?', 'abc12345'), false, 'senha nunca é guardada');
});

test('lojas: a loja indica o vendedor (OUTRO_NUMERO) → a conversa segue com ele sozinha, sem pergunta ao dono e sem confirmar a primeira mensagem', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const contatos = [{ numero: '554733518169', apelido: 'quero-quero', permissao: 'responder', chatId: '554733518169@c.us' }];
  const estado = { missoes: { 'quero-quero': { instrucoes: ['Contato com loja. Objetivo: saber se tem cômoda em pronta entrega.'], criado: Date.now(), enviadas: [], semDadosPessoais: true, contatoLojas: 'sel1', ate: Date.now() + 3600000 } }, perfis: { carlos: { falarComo: 'Carlos Henrique', detalhes: '' } }, perfilPadrao: 'carlos' };
  const avisos = [], enviados = [], decisoes = [];
  const wa = { getNumberId: async () => ({ _serialized: 'x' }), getContacts: async () => [], getChatById: async () => ({ fetchMessages: async () => [{ fromMe: false, type: 'chat', body: 'Esse número é do administrativo. O Marcos (47 98813-1507) manda as fotos e os valores.', timestamp: Math.floor(Date.now() / 1000), id: { _serialized: 'm1' }, _data: {} }] }), getContactById: async () => ({ isBusiness: false }) };
  const agente = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos, agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, wa, avisarSlack: async () => {},
    canalDoDono: { enviar: async (t) => { avisos.push(String(t)); return true; }, enquete: async () => true },
    enqueteSelecao: async () => true, perguntar: async (t) => { decisoes.push(String(t)); return true; },
    contatoPorNumero: (n) => contatos.find((c) => c.numero === n) || null, contatoPorApelido: (a) => contatos.find((c) => c.apelido === a) || null,
    adicionarContato: async (numero, apelido) => { const c = { numero, apelido, permissao: 'responder', chatId: numero + '@c.us' }; contatos.push(c); return c; },
    enviar: async (c, texto) => { enviados.push({ apelido: c.apelido, numero: c.numero, texto }); return true; }, opcaoChat: () => false,
  });
  let rodada = 0;
  definirRemoto(async () => (++rodada === 1 ? 'OUTRO_NUMERO: 47988131507 | Marcos (vendedor) | manda as fotos e os valores' : 'RESPOSTA: Olá, Marcos! Tem cômoda em pronta entrega? Pode mandar fotos e valores?'));
  try {
    await agente.agirNaConversa(contatos[0]);
    const novo = contatos.find((c) => c.numero === '5547988131507');
    assert.ok(novo, 'contato novo criado com o número indicado');
    assert.equal(decisoes.length, 0, 'nada de pergunta ao dono: ' + decisoes.join(' | '));
    assert.deepEqual(enviados.map((x) => x.numero), ['5547988131507'], 'a mensagem foi direto ao Marcos');
    assert.match(enviados[0].texto, /Marcos/);
    assert.match(avisos.join('\n'), /A loja indicou Marcos.*a conversa seguiu com quero-quero-marcos/);
    const m2 = estado.missoes[novo.apelido];
    assert.ok(m2 && m2.semDadosPessoais && m2.vinculo === 'quero-quero', 'missão ligada à da loja, sem dados pessoais');
    assert.notEqual(m2.confirmarPrimeira, true, 'loja: não pede confirmação da primeira mensagem');
  } finally { definirRemoto(null); }
});

test('lojas: o dono manda falar com o vendedor que a loja citou (conversa já encerrada) → a nova conversa herda o objetivo, não começa do zero', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const contatos = [{ numero: '554733518169', apelido: 'quero-quero', permissao: 'responder', chatId: '554733518169@c.us' }];
  const estado = { missoes: { 'quero-quero': { instrucoes: ['Contato com loja. Objetivo: saber se tem cômoda em pronta entrega, fotos e valores.'], criado: Date.now(), enviadas: [], semDadosPessoais: true, contatoLojas: 'sel1', ate: Date.now() + 3600000 } }, perfis: { carlos: { falarComo: 'Carlos Henrique', detalhes: '' } }, perfilPadrao: 'carlos' };
  const enviados = [], decisoes = [];
  const wa = { getNumberId: async () => ({ _serialized: 'x' }), getContacts: async () => [], getContactById: async () => ({ isBusiness: false }),
    getChatById: async () => ({ fetchMessages: async () => [{ fromMe: false, type: 'chat', body: 'Esse número é do administrativo.', timestamp: Math.floor(Date.now() / 1000), id: { _serialized: 'm1' }, _data: {} }] }) };
  const agente = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos, agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, wa, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, enqueteSelecao: async () => true, perguntar: async (t) => { decisoes.push(String(t)); return true; },
    contatoPorNumero: (n) => contatos.find((c) => c.numero === n) || null, contatoPorApelido: (a) => contatos.find((c) => c.apelido === a) || null,
    adicionarContato: async (numero, apelido) => { const c = { numero, apelido, permissao: 'responder', chatId: numero + '@c.us' }; contatos.push(c); return c; },
    enviar: async (c, texto) => { enviados.push({ numero: c.numero, texto }); return true; }, opcaoChat: () => false,
  });
  const pedidos = [];
  definirRemoto(async (p) => {
    pedidos.push(p);
    if (/"acao":"conversar"/.test(p.sistema || '') && /Pedido do dono/.test(p.entrada || '')) return JSON.stringify({ acoes: [{ acao: 'conversar', apelido: 'marcos', numero: '5547988131507', instrucao: 'Falar com o Marcos' }] });
    if (pedidos.length === 1) return 'CONCLUIDO: A loja (Quero Quero) indicou o Marcos (47 98813-1507) para fotos e valores.';
    return 'RESPOSTA: Boa tarde, Marcos! A Quero Quero me passou seu contato: vocês têm cômoda em pronta entrega? Pode mandar fotos e valores?';
  });
  try {
    await agente.agirNaConversa(contatos[0]); // a IA conclui a conversa da loja
    assert.ok((estado.arquivoConversas || []).some((x) => x.apelido === 'quero-quero' && /cômoda em pronta entrega/.test(x.objetivo) && /Marcos/.test(x.resumo)), 'arquivou a conversa encerrada com objetivo e resultado');
    await agente.pedidoLivre('fala com o Marcos 47 98813-1507', async () => true);
    const m = estado.missoes.marcos;
    assert.ok(m, 'conversa com o Marcos criada');
    assert.equal(m.vinculo, 'quero-quero', 'ligada à conversa da loja');
    assert.match(m.instrucoes.join('\n'), /da conversa com quero-quero.*Objetivo: saber se tem cômoda em pronta entrega/s, 'herdou o objetivo');
    assert.equal(m.semDadosPessoais, true);
    assert.equal(decisoes.length, 0, decisoes.join(' | '));
    assert.equal(enviados.length, 1);
    assert.match(enviados[0].texto, /cômoda em pronta entrega/);
    assert.match(pedidos[pedidos.length - 1].sistema, /NUNCA improvise/);
  } finally { definirRemoto(null); }
});


function agenteDeArquivo({ contatos, estado, ia }) {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const enviados = [], decisoes = [], pedidos = [];
  const wa = { getNumberId: async () => ({ _serialized: 'x' }), getContacts: async () => [], getContactById: async () => ({ isBusiness: true }),
    getChatById: async () => ({ fetchMessages: async () => [{ fromMe: false, type: 'chat', body: 'Boa tarde, tudo certo? Seria da onde o contato?', timestamp: Math.floor(Date.now() / 1000), id: { _serialized: 'm1' }, _data: {} }] }) };
  const agente = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos, agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, wa, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, enqueteSelecao: async () => true, perguntar: async (t) => { decisoes.push(String(t)); return true; },
    contatoPorNumero: (n) => contatos.find((c) => c.numero === n) || null, contatoPorApelido: (a) => contatos.find((c) => c.apelido === a) || null,
    adicionarContato: async (numero, apelido) => { const c = { numero, apelido, permissao: 'responder', chatId: numero + '@c.us' }; contatos.push(c); return c; },
    enviar: async (c, texto) => { enviados.push({ numero: c.numero, texto }); return true; }, opcaoChat: () => false,
  });
  definirRemoto(async (p) => { pedidos.push(p); return ia(p, pedidos.length); });
  return { agente, enviados, decisoes, pedidos, fim: () => definirRemoto(null) };
}
const estadoBase = (extra = {}) => ({ missoes: {}, perfis: { carlos: { falarComo: 'Carlos Henrique', detalhes: '' } }, perfilPadrao: 'carlos', ...extra });
const missao = (instr, extra = {}) => ({ instrucoes: [instr], criado: Date.now(), enviadas: [], ate: Date.now() + 3600000, ...extra });

test('arquivo: conversa que acaba (concluída, parada ou com prazo vencido) vai para o arquivo com assunto e resultado; nada é apagado', async () => {
  const contatos = [{ numero: '554733518169', apelido: 'quero-quero', permissao: 'responder', chatId: '554733518169@c.us' }];
  const estado = estadoBase({ missoes: { 'quero-quero': missao('Contato com loja. Objetivo: saber se tem cômoda em pronta entrega. A primeira mensagem JÁ FOI ENVIADA pela ponte: "oi"', { semDadosPessoais: true, contatoLojas: 's1' }) } });
  let rodada = 0;
  const t = agenteDeArquivo({ contatos, estado, ia: () => (++rodada === 1 ? 'CONCLUIDO: Tem cômoda; o CPF 123.456.789-09 e o cartão 4539 1488 0343 6467 não devem ficar. Preço R$ 899.' : JSON.stringify({ acoes: [{ acao: 'parar', apelido: 'quero-quero' }] })) });
  try {
    await t.agente.agirNaConversa(contatos[0]);
    const x = estado.arquivoConversas.find((i) => i.apelido === 'quero-quero');
    assert.ok(x, 'arquivada'); assert.equal(x.motivo, 'concluída'); assert.match(x.objetivo, /^saber se tem cômoda em pronta entrega/);
    assert.match(x.resumo, /Preço R\$ 899/); assert.ok(!/123\.456|4539/.test(JSON.stringify(x)), 'CPF e cartão não vão para o arquivo: ' + JSON.stringify(x));
    assert.equal(estado.missoes['quero-quero'], undefined, 'a conversa ativa acabou');
    // parada pelo dono
    estado.missoes['quero-quero'] = missao('Objetivo: voltar a falar da cômoda. A primeira mensagem JÁ FOI ENVIADA pela ponte: "x"', { semDadosPessoais: true, contatoLojas: 's2' });
    await t.agente.peloMenu.encerrar('quero-quero');
    assert.ok(estado.arquivoConversas.some((i) => i.motivo === 'parada pelo dono'), 'parada também arquiva');
    assert.equal(estado.arquivoConversas.length, 2);
  } finally { t.fim(); }
});

test('arquivo: quando volta a falar com o mesmo contato, o prompt traz o que já foi tratado; o pedido do dono traz as conversas dos nomes citados', async () => {
  const contatos = [{ numero: '554733518169', apelido: 'quero-quero', permissao: 'responder', chatId: '554733518169@c.us' }];
  const antigo = Date.now() - 20 * 24 * 3600000;
  const estado = estadoBase({ missoes: { 'quero-quero': missao('Objetivo: pedir parcelamento da cômoda. A primeira mensagem JÁ FOI ENVIADA pela ponte: "x"', { semDadosPessoais: true, contatoLojas: 's3' }) },
    arquivoConversas: [{ apelido: 'quero-quero', numero: '554733518169', tipo: 'loja', objetivo: 'saber se tem cômoda em pronta entrega', resumo: 'Tem, R$ 899, entrega em 3 dias; fala com o Marcos', motivo: 'concluída', em: antigo, instrucoes: [] }] });
  const t = agenteDeArquivo({ contatos, estado, ia: (p) => (/"acao":"conversar"/.test(p.sistema || '') && /Pedido do dono/.test(p.entrada || '') ? JSON.stringify({ acoes: [{ acao: 'responder', texto: 'ok' }] }) : 'NADA: aguardando') });
  try {
    await t.agente.agirNaConversa(contatos[0]);
    const conversa = t.pedidos.find((p) => /Pedidos do dono para esta conversa/.test(p.entrada || ''));
    assert.match(conversa.entrada, /Conversas anteriores com este contato, arquivadas/);
    assert.match(conversa.entrada, /assunto: saber se tem cômoda em pronta entrega · resultado: Tem, R\$ 899, entrega em 3 dias; fala com o Marcos/);
    await t.agente.pedidoLivre('o que já tratei com a Quero Quero?', async () => true);
    const roteador = t.pedidos.find((p) => /Pedido do dono: o que já tratei/.test(p.entrada || ''));
    assert.match(roteador.entrada, /Conversas anteriores arquivadas \(o que já foi tratado/);
    assert.match(roteador.entrada, /quero-quero \(loja\) · assunto: saber se tem cômoda/);
    assert.match(roteador.sistema, /Antes de "conversar" com alguém NOVO/);
  } finally { t.fim(); }
});

test('arquivo: o contexto vale 30 dias para seguir com quem a loja indicou (29 dias serve, 31 não)', async () => {
  for (const [dias, deveHerdar] of [[29, true], [31, false]]) {
    const contatos = [];
    const estado = estadoBase({ arquivoConversas: [{ apelido: 'quero-quero', numero: '554733518169', tipo: 'loja', objetivo: 'saber se tem cômoda em pronta entrega', resumo: 'A loja indicou o Marcos (47 98813-1507)', motivo: 'concluída', em: Date.now() - dias * 24 * 3600000,
      instrucoes: ['Objetivo: saber se tem cômoda em pronta entrega. A primeira mensagem JÁ FOI ENVIADA pela ponte: "oi"'], semDadosPessoais: true, contatoLojas: 'sel1' }] });
    const t = agenteDeArquivo({ contatos, estado, ia: (p) => (/"acao":"conversar"/.test(p.sistema || '') && /Pedido do dono/.test(p.entrada || '') ? JSON.stringify({ acoes: [{ acao: 'conversar', apelido: 'marcos', numero: '5547988131507', instrucao: 'Falar com o Marcos sobre a cômoda' }] }) : 'RESPOSTA: Boa tarde, Marcos! Vim pela Quero Quero: tem cômoda em pronta entrega?') });
    try {
      await t.agente.pedidoLivre('fala com o Marcos 47 98813-1507 sobre a cômoda', async () => true);
      const m = estado.missoes.marcos;
      assert.ok(m, dias + ' dias: conversa criada');
      assert.equal(m.vinculo === 'quero-quero', deveHerdar, dias + ' dias: herdar=' + deveHerdar);
    } finally { t.fim(); }
  }
});

test('gafe: resposta que pede desculpa por "número errado" ou pergunta ao contato "qual é o assunto" não sai; o dono decide', async () => {
  for (const texto of ['Tudo certo sim, e com você? Então, queria saber qual é o assunto que você precisava tratar comigo.', 'Opa, esquece a mensagem, foi no número errado!', 'Olá! Em que posso ajudar?']) {
    const contatos = [{ numero: '5547988131507', apelido: 'marcos', permissao: 'responder', chatId: '5547988131507@c.us' }];
    const estado = estadoBase({ missoes: { marcos: missao('Falar com o Marcos sobre a cômoda em pronta entrega') } });
    const t = agenteDeArquivo({ contatos, estado, ia: () => 'RESPOSTA: ' + texto });
    try {
      await t.agente.agirNaConversa(contatos[0]);
      assert.equal(t.enviados.length, 0, 'nada enviado: ' + texto);
      assert.equal(estado.missoes.marcos.pausada, true);
    } finally { t.fim(); }
  }
  // resposta normal sai
  const contatos = [{ numero: '5547988131507', apelido: 'marcos', permissao: 'responder', chatId: '5547988131507@c.us' }];
  const estado = estadoBase({ missoes: { marcos: missao('Falar com o Marcos sobre a cômoda em pronta entrega') } });
  const t = agenteDeArquivo({ contatos, estado, ia: () => 'RESPOSTA: Boa tarde! Venho da Quero Quero: vocês têm cômoda em pronta entrega?' });
  try { await t.agente.agirNaConversa(contatos[0]); assert.equal(t.enviados.length, 1); } finally { t.fim(); }
});
