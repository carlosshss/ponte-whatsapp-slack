'use strict';
// T-0210: contato com várias lojas pelo número de avisos (W103: só uma loja foi contatada), enquete de seleção,
// "Sim, enviar" antes de mandar, sem espelhar a conversa no aviso e vendedora noutro número (W105/W106).
// Só fakes: nenhum contato, loja ou número de verdade recebe nada.
const test = require('node:test');
const assert = require('node:assert');
const CL = require('./contato-lojas');

function montar({ pesquisa = {}, comWa = () => true, inicio = Date.now(), sensiveis = [] } = {}) {
  const estado = {}, ditos = [], enquetes = [], enviados = [], pesquisas = [];
  let agora = inicio;
  const lojas = CL.criarContatoLojas({
    estado, agora: () => agora,
    avisar: async (t) => { ditos.push(String(t)); return true; },
    enquete: async (titulo, opcoes, op) => { enquetes.push({ titulo, opcoes, multipla: !!(op && op.multipla) }); return true; },
    pesquisarNumero: async ({ nome, cidade }) => { pesquisas.push({ nome, cidade }); const r = pesquisa[nome]; if (r instanceof Error) throw r; return JSON.stringify(r || { achou_loja: false, numero: '' }); },
    temWhatsapp: async (n) => comWa(n),
    comporMensagem: async () => 'Olá! Vocês têm cômoda para quarto na cor madeira mais clara?\nEnviado usando Claude',
    dadosSensiveis: () => sensiveis,
    enviar: async (loja, texto) => { enviados.push({ nome: loja.nome, numero: loja.numero, texto }); return { apelido: loja.nome.toLowerCase() }; },
  });
  return { lojas, estado, ditos, enquetes, enviados, pesquisas, passar: (ms) => { agora += ms; } };
}
const acao = (enq, inicio) => enq.opcoes.find((o) => o.startsWith(inicio));

test('T-0210 utilitários: número, privacidade, assinatura, pesquisa e agrupamento', () => {
  assert.equal(CL.numeroValido('(47) 3521-0000'), '554735210000');
  assert.equal(CL.numeroValido('+55 49 99174-0507'), '5549991740507');
  assert.equal(CL.numeroValido('55 99123-4567'), '5555991234567', 'DDD 55 também');
  assert.equal(CL.numeroValido('123'), null);
  assert.match(CL.problemaDeTexto('Meu CPF é 123.456.789-01'), /CPF/);
  assert.match(CL.problemaDeTexto('o código é 482913'), /código/);
  assert.match(CL.problemaDeTexto('a senha do site'), /senha/);
  assert.match(CL.problemaDeTexto('entregar na Rua das Flores, 10', ['Rua das Flores, 10']), /dado pessoal/);
  assert.equal(CL.problemaDeTexto('Olá, vocês têm cômoda?'), null);
  assert.equal(CL.limparMensagem('"Olá, tem cômoda?"\nEnviado usando Claude'), 'Olá, tem cômoda?');
  assert.equal(CL.limparMensagem('Oi!\n— via Claude'), 'Oi!');
  assert.deepEqual(CL.lerPesquisa('ok {"achou_loja":true,"numero":"47 99999-0001","fonte":"https://x"}'), { numero: '5547999990001', fonte: 'https://x', motivo: '', achouLoja: true });
  assert.equal(CL.lerPesquisa('lixo').numero, null);
  assert.match(CL.mensagemPadrao('perguntar se tem cômoda clara'), /^Olá, tudo bem\? Gostaria de saber se tem cômoda clara\.$/);
  const ag = CL.agruparConversas([{ acao: 'responder', texto: 'x' }, { acao: 'conversar', apelido: 'schumann', numero: '5549991551257', instrucao: 'Perguntar se tem cômoda' }, { acao: 'conversar', nome: 'Koerich', instrucao: 'Perguntar se tem cômoda' }, { acao: 'conversar', nome: 'Colombo', instrucao: 'Perguntar se tem cômoda' }]);
  assert.equal(ag.length, 2);
  assert.deepEqual(ag[1], { acao: 'contatar_lojas', objetivo: 'Perguntar se tem cômoda', lojas: [{ nome: 'schumann', numero: '5549991551257' }, { nome: 'Koerich', numero: '' }, { nome: 'Colombo', numero: '' }] });
  const um = [{ acao: 'conversar', apelido: 'caixa', instrucao: 'x' }];
  assert.strictEqual(CL.agruparConversas(um), um, 'um contato só continua como antes');
  const comArquivo = [{ acao: 'conversar', apelido: 'a', anexos: [1] }, { acao: 'conversar', apelido: 'b', instrucao: 'y' }];
  assert.strictEqual(CL.agruparConversas(comArquivo), comArquivo, 'com arquivo não agrupa');
});

test('T-0210 W103: as três lojas são tratadas; pesquisa avisada; sem número com motivo; enquete múltipla', async () => {
  const t = montar({
    pesquisa: { Koerich: { achou_loja: true, numero: '4735210000', fonte: 'https://koerich' }, Colombo: { achou_loja: true, numero: '47999990001', fonte: 'https://colombo' } },
    comWa: (n) => n !== '554735210000',
  });
  const ok = await t.lojas.iniciar({ lojas: [{ nome: 'Schumann', numero: '5549991551257' }, { nome: 'Koerich' }, { nome: 'Colombo' }], objetivo: 'perguntar se tem cômoda para quarto na cor madeira mais claro' });
  assert.equal(ok, true);
  assert.deepEqual(t.pesquisas.map((p) => p.nome), ['Koerich', 'Colombo'], 'só pesquisa quem não tem número');
  assert.equal(t.pesquisas[0].cidade, 'Rio do Sul, SC');
  assert.match(t.ditos[0], /🔎 Pesquisando o contato de \*Koerich\*, \*Colombo\*…/);
  const estadoTxt = t.ditos[1];
  assert.match(estadoTxt, /Schumann — \(49\) 99155-1257/);
  assert.match(estadoTxt, /Colombo — \(47\) 99999-0001 \(achei em https:\/\/colombo\)/);
  assert.match(estadoTxt, /Não achei WhatsApp:\n• Koerich: só achei telefone fixo \(47\) 3521-0000, sem WhatsApp/);
  assert.ok(!/Claude/.test(estadoTxt), 'mensagem sem assinatura');
  assert.equal(t.enquetes.length, 1);
  const e = t.enquetes[0];
  assert.equal(e.multipla, true);
  assert.equal(e.opcoes.length, 5);
  assert.ok(acao(e, '📨 Contatar') && acao(e, '➕ Incluir outra loja') && acao(e, '🔎 Pesquisar o número de novo'));
  assert.equal(t.enviados.length, 0, 'nada sai antes do Sim');

  // marcar não responde nem envia
  const sch = e.opcoes.find((o) => o.startsWith('Schumann'));
  assert.equal(await t.lojas.tocar([sch]), null);
  assert.equal(t.enviados.length, 0);
  // tocar em Contatar com Schumann marcada: resumo exato + enquete Sim/Não
  assert.equal(await t.lojas.tocar([sch, acao(e, '📨 Contatar')]), null);
  const resumo = t.ditos[t.ditos.length - 1];
  assert.match(resumo, /Confirma o envio\?\*\nPara 1 loja\(s\):\n• Schumann — \(49\) 99155-1257/);
  assert.match(resumo, /"Olá! Vocês têm cômoda para quarto na cor madeira mais clara\?"/);
  const conf = t.enquetes[1];
  assert.equal(conf.multipla, false);
  assert.equal(t.enviados.length, 0, 'nada sai antes do Sim');
  // lembrete até decidir
  t.passar(31 * 60000); t.lojas.lembrar();
  assert.match(t.ditos[t.ditos.length - 1], /Ainda espero a sua decisão.*Nada foi enviado/);
  // Sim → envia só a marcada, texto exato, e resume (inclui quem ficou sem número e por quê)
  const fim = await t.lojas.tocar([acao(conf, '✅ Sim, enviar')]);
  assert.deepEqual(t.enviados, [{ nome: 'Schumann', numero: '5549991551257', texto: 'Olá! Vocês têm cômoda para quarto na cor madeira mais clara?' }]);
  assert.match(fim, /1 de 1 enviada/);
  assert.match(fim, /✅ Schumann/);
  assert.match(fim, /⚠️ Koerich: não contatei, só achei telefone fixo/);
  // o mesmo Sim de novo não reenvia
  assert.match(await t.lojas.tocar([acao(conf, '✅ Sim, enviar')]), /não vale mais/);
  assert.equal(t.enviados.length, 1);
});

test('T-0210 contatar sem marcar = todas; Não = nada; erro de envio aparece no resumo', async () => {
  const t = montar({ pesquisa: { Colombo: { numero: '47999990001' } } });
  await t.lojas.iniciar({ lojas: [{ nome: 'Schumann', numero: '5549991551257' }, { nome: 'Colombo' }], mensagem: 'Olá, tem cômoda clara?' });
  const e = t.enquetes[0];
  await t.lojas.tocar([acao(e, '📨 Contatar')]);
  assert.match(t.ditos[t.ditos.length - 1], /Para 2 loja\(s\)/);
  assert.match(await t.lojas.tocar([acao(t.enquetes[1], '❌ Não')]), /Não enviei nada/);
  assert.equal(t.enviados.length, 0);
  // de novo, agora com erro no Colombo
  await t.lojas.tocar([acao(e, '📨 Contatar')]);
  const original = t.enviados.push.bind(t.enviados);
  t.enviados.push = (x) => { if (x.nome === 'Colombo') throw new Error('o WhatsApp não confirmou o envio'); return original(x); };
  const fim = await t.lojas.tocar([acao(t.enquetes[2], '✅ Sim')]);
  assert.match(fim, /1 de 2 enviada/);
  assert.match(fim, /❌ Colombo: não consegui enviar \(o WhatsApp não confirmou o envio\)/);
});

test('T-0210 incluir outra loja e pesquisar de novo', async () => {
  const pesquisa = { Koerich: { achou_loja: true, numero: '', motivo: 'sem site' } };
  const t = montar({ pesquisa });
  await t.lojas.iniciar({ lojas: [{ nome: 'Koerich' }], mensagem: 'Olá, tem cômoda clara?' });
  assert.match(t.ditos[1], /Koerich: sem site/);
  const e = t.enquetes[0];
  assert.equal(acao(e, '📨 Contatar'), undefined, 'sem loja com WhatsApp não há Contatar');
  // pesquisar de novo: agora acha
  pesquisa.Koerich = { numero: '47988887777' };
  assert.equal(await t.lojas.tocar([acao(e, '🔎 Pesquisar')]), null);
  assert.match(t.ditos.join('\n'), /🔎 Pesquisando o contato de \*Koerich\*/);
  const e2 = t.enquetes[1];
  assert.ok(e2.opcoes.some((o) => o.startsWith('Koerich — (47) 98888-7777')));
  // enquete antiga não vale mais
  assert.match(await t.lojas.tocar([acao(e, '🔎 Pesquisar')]), /não vale mais/);
  // incluir: pede o nome, pesquisa e manda enquete nova
  assert.match(await t.lojas.tocar([acao(e2, '➕ Incluir')]), /Qual loja eu incluo/);
  assert.equal(t.lojas.esperaNome('qual o saldo do banco hoje?'), false, 'pergunta não é nome de loja');
  assert.equal(t.lojas.esperaNome('Lojas Becker, Blumenau'), true);
  pesquisa['Lojas Becker'] = { achou_loja: false, numero: '', motivo: '' };
  assert.equal(await t.lojas.receberNome('Lojas Becker, Blumenau'), null);
  assert.equal(t.pesquisas[t.pesquisas.length - 1].cidade, 'Blumenau');
  assert.match(t.ditos[t.ditos.length - 1], /Incluí \*Lojas Becker\*, mas sem WhatsApp: não achei a loja em Blumenau/);
  assert.equal(t.enquetes.length, 3);
  assert.equal(t.lojas.esperaNome('Outra'), false, 'só uma resposta por toque');
});

test('T-0210 privacidade: mensagem com CPF ou dado do perfil não sai; pesquisa que falha é avisada', async () => {
  const t = montar({ sensiveis: ['Rua das Flores, 10'], pesquisa: { X: new Error('estação fora') } });
  assert.match(await t.lojas.iniciar({ lojas: [{ nome: 'A', numero: '5547999990001' }], mensagem: 'Meu CPF 123.456.789-01' }), /Não mando essa mensagem.*CPF/);
  assert.match(await t.lojas.iniciar({ lojas: [{ nome: 'A', numero: '5547999990001' }], mensagem: 'Entregar na Rua das Flores, 10' }), /dado pessoal/);
  assert.equal(t.enquetes.length, 0);
  await t.lojas.iniciar({ lojas: [{ nome: 'X' }], mensagem: 'Oi, tem cômoda?' });
  assert.match(t.ditos.join('\n'), /X: a pesquisa na internet falhou agora/);
});

// ---------- integração no agente (IA, WhatsApp e envio falsos)
function agenteFalso({ contatos = [], missoes = {}, ia }) {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const estado = { missoes, perfis: { carlos: { falarComo: 'Carlos Henrique', detalhes: '' } }, perfilPadrao: 'carlos' };
  const avisos = [], enquetes = [], enviados = [], pedidosIA = [];
  const cfg = { claudeCaminho: process.execPath, contatos, agenteEsperaSegundos: 1 };
  const porNumero = (n) => contatos.find((c) => c.numero === n) || null;
  const porApelido = (a) => contatos.find((c) => c.apelido === a) || null;
  const wa = { getNumberId: async () => ({ _serialized: 'x' }), getContacts: async () => [], getChatById: async () => ({ fetchMessages: async () => [] }), getContactById: async () => ({ isBusiness: true }) };
  const agente = criarAgente({
    cfg, estado, salvarEstado() {}, log() {}, wa, avisarSlack: async () => {},
    canalDoDono: { enviar: async (t) => { avisos.push(String(t)); return true; }, enquete: async () => true },
    enqueteSelecao: async (titulo, opcoes, op) => { enquetes.push({ titulo, opcoes, multipla: !!op?.multipla }); return true; },
    perguntar: async () => false,
    contatoPorNumero: porNumero, contatoPorApelido: porApelido,
    adicionarContato: async (numero, apelido) => { const c = { numero, apelido, permissao: 'responder', chatId: numero + '@c.us' }; contatos.push(c); return c; },
    enviar: async (c, texto) => { enviados.push({ apelido: c.apelido, numero: c.numero, texto }); return true; },
    opcaoChat: () => false,
  });
  definirRemoto(async (p) => { pedidosIA.push(p); return ia(p); });
  return { agente, estado, avisos, enquetes, enviados, pedidosIA, fim: () => definirRemoto(null) };
}

test('T-0210 W103 no agente: três "conversar" viram contato com as três lojas, sem o erro genérico, e só envia após o Sim', async () => {
  const t = agenteFalso({
    ia: (p) => {
      if (p.ferramentas && /WebSearch/.test(p.ferramentas)) return /Loja: Koerich/.test(p.entrada) ? '{"achou_loja":true,"numero":"","motivo":"sem site nem WhatsApp"}' : '{"achou_loja":true,"numero":"47999990001","fonte":"https://colombo"}';
      if (p.sistema === CL.SISTEMA_MENSAGEM) return 'Olá! Vocês têm cômoda para quarto na cor madeira mais clara?\nO envio foi feito usando Claude';
      return JSON.stringify({ acoes: [
        { acao: 'conversar', apelido: 'schumann', numero: '5549991551257', instrucao: 'Perguntar se tem cômoda para quarto na cor madeira mais claro' },
        { acao: 'conversar', nome: 'Koerich', apelido: 'koerich', instrucao: 'Perguntar se tem cômoda para quarto na cor madeira mais claro' },
        { acao: 'conversar', nome: 'Colombo', apelido: 'colombo', instrucao: 'Perguntar se tem cômoda para quarto na cor madeira mais claro' },
      ] });
    },
  });
  const ditas = [];
  try {
    await t.agente.pedidoLivre('Schumann, Koerich, Colombo entra em contato perguntando se tem cômoda para quarto na cor madeira mais claro', async (x) => { ditas.push(String(x)); return true; });
    const tudo = ditas.join('\n');
    assert.ok(!/Não consegui confirmar o resultado de uma etapa/.test(tudo), tudo);
    assert.match(tudo, /🔎 Pesquisando o contato de \*koerich\*, \*Colombo\*…|🔎 Pesquisando o contato de \*Koerich\*, \*Colombo\*…/);
    assert.match(tudo, /Koerich: sem site nem WhatsApp/);
    assert.equal(t.enviados.length, 0, 'nada vai a loja antes do Sim');
    assert.equal(t.enquetes.length, 1);
    const e = t.enquetes[0];
    assert.equal(e.multipla, true);
    assert.equal(e.opcoes.filter((o) => / — \(\d\d\)/.test(o)).length, 2, 'Schumann e Colombo com WhatsApp');
    assert.equal(await t.agente.tocarSelecaoLojas([e.opcoes.find((o) => o.startsWith('📨'))]), null);
    assert.match(t.avisos.join('\n'), /Confirma o envio\?\*\nPara 2 loja/);
    const sim = t.enquetes[1].opcoes.find((o) => o.startsWith('✅'));
    const fim = await t.agente.tocarSelecaoLojas([sim]);
    assert.match(fim, /2 de 2 enviada/);
    assert.match(fim, /⚠️ Koerich: não contatei/);
    assert.deepEqual(t.enviados.map((x) => x.numero), ['5549991551257', '5547999990001']);
    for (const x of t.enviados) assert.equal(x.texto, 'Olá! Vocês têm cômoda para quarto na cor madeira mais clara?', 'sem assinatura');
    const m = t.estado.missoes.schumann;
    assert.ok(m && m.semDadosPessoais && /Objetivo: Perguntar se tem cômoda/.test(m.instrucoes[0]) && /menu automático/.test(m.instrucoes[0]));
    // voto que não é desta seleção segue o caminho normal
    assert.equal(await t.agente.tocarSelecaoLojas(['Tomei']), undefined);
  } finally { t.fim(); }
});

test('T-0210 a IA pode pedir contatar_lojas direto (parser) e da_conversa chega ao conversar', () => {
  const u = require('./util');
  const [a] = u.interpretarPedidoAgente(JSON.stringify({ acoes: [{ acao: 'contatar_lojas', lojas: [{ nome: 'Schumann', numero: '(49) 99155-1257' }, { nome: 'Koerich', cidade: 'Rio do Sul' }, 'lixo'], objetivo: 'cômoda clara', mensagem: 'Olá, tem cômoda clara?' }] }));
  assert.deepEqual(a, { acao: 'contatar_lojas', lojas: [{ nome: 'Schumann', numero: '49991551257', cidade: '' }, { nome: 'Koerich', numero: '', cidade: 'Rio do Sul' }], objetivo: 'cômoda clara', mensagem: 'Olá, tem cômoda clara?' });
  assert.equal(CL.numeroValido(a.lojas[0].numero), '5549991551257');
  assert.deepEqual(u.interpretarPedidoAgente('{"acao":"contatar_lojas","lojas":[]}'), []);
  const [c] = u.interpretarPedidoAgente(JSON.stringify({ acao: 'conversar', numero: '5549991740507', apelido: 'schumann-vendedora', da_conversa: 'Schumann', instrucao: 'x' }));
  assert.equal(c.da_conversa, 'schumann');
});

test('T-0210 conversar que falha não esconde o motivo e não impede o próximo contato', async () => {
  const t = agenteFalso({
    contatos: [{ apelido: 'caixa', numero: '5547999990009', permissao: 'responder', chatId: 'c@c.us' }],
    ia: (p) => /conversa no WhatsApp em nome do dono/.test(p.sistema) ? 'NADA: esperando' : JSON.stringify({ acoes: [{ acao: 'conversar', nome: 'Fulano Inexistente', apelido: 'fulano', instrucao: 'x' }, { acao: 'responder', texto: 'Feito o resto.' }] }),
  });
  const ditas = [];
  try {
    await t.agente.pedidoLivre('manda pro Fulano Inexistente', async (x) => { ditas.push(String(x)); return true; });
    const tudo = ditas.join('\n');
    assert.match(tudo, /Não consegui falar com \*Fulano Inexistente\*: Não achei "Fulano Inexistente" na agenda/);
    assert.match(tudo, /Feito o resto\./, 'a etapa seguinte rodou');
    assert.ok(!/Não consegui confirmar o resultado de uma etapa/.test(tudo));
  } finally { t.fim(); }
});

test('T-0210 W105/W106: loja passa para a vendedora noutro número; "responde esse número" + assunto prepara a mensagem com o objetivo, pede o Sim e não espelha', async () => {
  const objetivo = 'perguntar se tem cômoda para quarto na cor madeira mais claro';
  const contatos = [{ apelido: 'schumann', numero: '5549991551257', permissao: 'responder', chatId: 's@c.us' }];
  const missoes = { schumann: { instrucoes: [CL.instrucaoMissao(objetivo, 'Olá! Vocês têm cômoda?')], criado: Date.now(), enviadas: [], ate: Date.now() + 3600000, semDadosPessoais: true, contatoLojas: '1' } };
  const conversas = [];
  const t = agenteFalso({
    contatos, missoes,
    ia: (p) => {
      if (/conversa no WhatsApp em nome do dono/.test(p.sistema)) { conversas.push(p.entrada); return 'RESPOSTA: Oi! Tudo bem? Sobre a cômoda de quarto em madeira clara: quais modelos vocês têm, preços e prazo de entrega?'; }
      return JSON.stringify({ acoes: [{ acao: 'conversar', numero: '5549991740507', apelido: 'schumann-vendedora', da_conversa: 'schumann', instrucao: 'Cômoda do quarto que o dono quer comprar: modelos, preços e prazo' }] });
    },
  });
  const ditas = [];
  try {
    await t.agente.pedidoLivre('Côm oda do quarto da que quero comprar', async (x) => { ditas.push(String(x)); return true; });
    const pedidoIA = t.pedidosIA.find((p) => /Pedido do dono/.test(p.entrada));
    assert.match(pedidoIA.sistema, /"da_conversa"/);
    assert.match(pedidoIA.entrada, /schumann — 5549991551257 — conversando sozinho/);
    const m = t.estado.missoes['schumann-vendedora'];
    assert.ok(m, 'conversa aberta com o número da vendedora');
    assert.equal(m.vinculo, 'schumann');
    assert.equal(m.semDadosPessoais, true);
    assert.match(conversas[0], /\[da conversa com schumann, que passou o atendimento para este número\].*Objetivo: perguntar se tem cômoda/);
    assert.equal(t.enviados.length, 0, 'primeira mensagem à vendedora espera o Sim do dono');
    assert.match(m.aguardando.rascunho, /cômoda de quarto em madeira clara/);
    const tudo = ditas.concat(t.avisos).join('\n');
    assert.match(tudo, /Para \*schumann-vendedora\* eu responderia/);
    assert.ok(!/nada a enviar agora/.test(tudo));
    // o Sim por toque manda exatamente o rascunho, sem espelhar o texto no aviso
    const r = await t.agente.votar('Sim schumann-vendedora', 'avisos');
    assert.ok(r);
    assert.deepEqual(t.enviados.map((x) => [x.numero, x.texto]), [['5549991740507', 'Oi! Tudo bem? Sobre a cômoda de quarto em madeira clara: quais modelos vocês têm, preços e prazo de entrega?']]);
    assert.ok(!t.avisos.some((x) => /→ \*schumann-vendedora\*/.test(x)), 'sem eco do texto: ' + t.avisos.join(' | '));
    assert.equal(m.confirmarPrimeira, undefined);
    // a vendedora responde: o texto dela não é repetido no aviso
    const antes = t.avisos.length;
    await t.agente.aoChegarDoContato(contatos.find((c) => c.apelido === 'schumann-vendedora'), { fromMe: false, type: 'chat', body: 'Temos 3 modelos, a partir de R$ 899', _data: {} });
    assert.ok(!t.avisos.slice(antes).some((x) => /R\$ 899/.test(x)));
    t.agente.aoResponderVoce(contatos.find((c) => c.apelido === 'schumann-vendedora')); // sem timer pendurado no teste
  } finally { t.fim(); }
});

test('T-0210 pedido sem nada a enviar diz o motivo e pergunta (não para em silêncio)', async () => {
  const contatos = [{ apelido: 'loja', numero: '5547999990002', permissao: 'responder', chatId: 'l@c.us' }];
  const t = agenteFalso({
    contatos, missoes: {},
    ia: (p) => /conversa no WhatsApp em nome do dono/.test(p.sistema) ? 'NADA: o atendimento já passou para um vendedor noutro número' : JSON.stringify({ acoes: [{ acao: 'conversar', apelido: 'loja', instrucao: 'continua' }] }),
  });
  const ditas = [];
  try {
    await t.agente.pedidoLivre('continua com a loja', async (x) => { ditas.push(String(x)); return true; });
    const tudo = ditas.concat(t.avisos).join('\n');
    assert.match(tudo, /📭 Não mandei nada para \*loja\* agora: o atendimento já passou para um vendedor noutro número\. Se quiser que eu mande algo, diga o quê/);
    assert.ok(!t.estado.missoes.loja.aguardando, 'só avisa e pergunta; a conversa não trava');
  } finally { t.fim(); }
});

test('T-0210 número 0800 que o dono passa é usado (e conferido); loja parecida é atualizada, não duplicada; instrução não vira loja', async () => {
  assert.equal(CL.numeroValido('+55 800 642 4242'), '558006424242');
  assert.equal(CL.numeroValido('0800 642 4242'), '558006424242');
  const pesquisa = { 'Lojas Colombo': { achou_loja: true, numero: '', motivo: 'sem site' } };
  const t = montar({ pesquisa, comWa: (n) => n === '558006424242' });
  await t.lojas.iniciar({ lojas: [{ nome: 'Lojas Colombo' }, { nome: 'Adiciona ela na lista de lojas' }], mensagem: 'Olá, tem cômoda clara?' });
  const texto1 = t.ditos.join('\n');
  assert.match(texto1, /Ignorei .*Adiciona ela na lista de lojas.*parece uma ordem/);
  assert.doesNotMatch(texto1, /• Adiciona ela/, 'a ordem não aparece como loja');
  const e = t.enquetes[t.enquetes.length - 1];
  assert.match(await t.lojas.tocar([acao(e, '➕ Incluir')]), /Qual loja eu incluo/);
  assert.match(await t.lojas.receberNome('Adiciona ela na lista'), /parece uma ordem/);
});

test('T-0210 "+55 800 642 4242 Colombo": o número dado vale para a loja parecida; se não tem WhatsApp, diz isso', async () => {
  const pesquisa = { 'Lojas Colombo': { achou_loja: true, numero: '', motivo: 'sem site' } };
  const t = montar({ pesquisa, comWa: (n) => n === '558006424242' });
  await t.lojas.iniciar({ lojas: [{ nome: 'Lojas Colombo' }], mensagem: 'Olá, tem cômoda clara?' });
  let e = t.enquetes[t.enquetes.length - 1];
  await t.lojas.tocar([acao(e, '➕ Incluir')]);
  assert.equal(await t.lojas.receberNome('+55 800 642 4242 Colombo'), null);
  const ult = t.ditos[t.ditos.length - 1];
  assert.match(ult, /Atualizei \*Lojas Colombo\* com o número 0800 642 4242/);
  e = t.enquetes[t.enquetes.length - 1];
  assert.ok(e.opcoes.some((o) => o.startsWith('Lojas Colombo — 0800 642 4242')), 'enquete traz a loja com o 0800');
  assert.equal(e.opcoes.filter((o) => /Colombo/.test(o)).length, 1, 'sem duplicar');
  // número sem WhatsApp: avisa que o número dele foi tentado
  const t2 = montar({ pesquisa, comWa: () => false });
  await t2.lojas.iniciar({ lojas: [{ nome: 'Lojas Colombo' }], mensagem: 'Olá, tem cômoda clara?' });
  await t2.lojas.tocar([acao(t2.enquetes[t2.enquetes.length - 1], '➕ Incluir')]);
  await t2.lojas.receberNome('+55 800 642 4242 Colombo');
  assert.match(t2.ditos[t2.ditos.length - 1], /0800 642 4242.*não tem WhatsApp/);
});

test('T-0210 cartão de contato como resposta ao "Qual loja eu incluo?" vira loja da seleção com o número do cartão', async () => {
  const t = montar({ comWa: () => true });
  await t.lojas.iniciar({ lojas: [{ nome: 'Schumann', numero: '5549991551257' }], mensagem: 'Olá, tem cômoda?' });
  assert.equal(t.lojas.esperandoInclusao(), false);
  assert.equal(await t.lojas.receberContatos([{ nome: 'Berlanda', numeros: ['5549991494796'] }]), null, 'sem estar esperando, não faz nada (o cartão segue para a agenda)');
  let e = t.enquetes[t.enquetes.length - 1];
  await t.lojas.tocar([acao(e, '➕ Incluir')]);
  assert.equal(t.lojas.esperandoInclusao(), true);
  assert.equal(await t.lojas.receberContatos([{ nome: 'Berlanda', numeros: ['5549991494796'] }]), true);
  e = t.enquetes[t.enquetes.length - 1];
  assert.ok(e.opcoes.some((o) => o.startsWith('Berlanda — (49) 99149-4796')), 'Berlanda entra na enquete com o número do cartão');
  assert.ok(e.opcoes.some((o) => o.startsWith('Schumann')), 'a outra loja continua');
  assert.match(t.ditos[t.ditos.length - 1], /Incluí \*Berlanda\* com o número do cartão/);
  assert.equal(t.lojas.esperandoInclusao(), false, 'uma resposta só');
  assert.equal(t.pesquisas.length, 0, 'tinha o número: não precisou pesquisar na internet');
});
