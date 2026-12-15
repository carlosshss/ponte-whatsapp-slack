'use strict';
// T-0210: contato com várias lojas pelo número de avisos (W103: só uma loja foi contatada), enquete de seleção,
// "Sim, enviar" antes de mandar, sem espelhar a conversa no aviso e vendedora noutro número (W105/W106).
// Só fakes: nenhum contato, loja ou número de verdade recebe nada.
const test = require('node:test');
const assert = require('node:assert');
const CL = require('./contato-lojas');

function montar({ pesquisa = {}, comWa = () => true, inicio = Date.now(), sensiveis = [], estado = {}, conhecidos = {} } = {}) {
  const ditos = [], enquetes = [], enviados = [], pesquisas = [], logs = [], conhecidoChamado = [];
  let agora = inicio;
  const lojas = CL.criarContatoLojas({
    estado, agora: () => agora, log: (x) => logs.push(String(x)),
    conhecido: async (nome) => { conhecidoChamado.push(nome); return conhecidos[nome] || null; },
    avisar: async (t) => { ditos.push(String(t)); return true; },
    enquete: async (titulo, opcoes, op) => { enquetes.push({ titulo, opcoes, multipla: !!(op && op.multipla) }); return true; },
    pesquisarNumero: async ({ nome, cidade }) => { pesquisas.push({ nome, cidade }); const r = pesquisa[nome]; if (r instanceof Error) throw r; return JSON.stringify(r || { achou_loja: false, numero: '' }); },
    temWhatsapp: async (n) => comWa(n),
    comporMensagem: async () => 'Olá! Vocês têm cômoda para quarto na cor madeira mais clara?\nEnviado usando Claude',
    dadosSensiveis: () => sensiveis,
    enviar: async (loja, texto) => { enviados.push({ nome: loja.nome, numero: loja.numero, texto }); return { apelido: loja.nome.toLowerCase() }; },
  });
  return { lojas, estado, ditos, enquetes, enviados, pesquisas, logs, conhecidoChamado, passar: (ms) => { agora += ms; } };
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
function agenteFalso({ contatos = [], missoes = {}, ia, deps = {} }) {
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
    ...deps,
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

// ---------- T-0220: lista de lojas permanente (pedido do dono, 15/12: "primeiro eu quero adicionar na lista; depois eu vejo
// quais lojas contatar e decido o que vai ser feito"). Só fakes: nenhuma loja recebe nada.
const BERLANDA = '5549991494796';

test('T-0220 salva sozinha toda loja com WhatsApp achado numa seleção (sem duplicar) e o log não leva nome nem número', async () => {
  const t = montar({
    pesquisa: { Koerich: { achou_loja: true, numero: '', motivo: 'sem site' }, Colombo: { achou_loja: true, numero: '47999990001', fonte: 'https://colombo' } },
  });
  await t.lojas.iniciar({ lojas: [{ nome: 'Schumann', numero: '5549991551257' }, { nome: 'Koerich' }, { nome: 'Colombo' }], mensagem: 'Olá, tem cômoda?' });
  const l = t.lojas.lista();
  assert.deepEqual(l.map((x) => [x.nome, x.numero]).sort(), [['Colombo', '5547999990001'], ['Schumann', '5549991551257']], 'Koerich sem WhatsApp não entra');
  const col = l.find((x) => x.nome === 'Colombo');
  assert.equal(col.fonte, 'internet: https://colombo');
  assert.ok(col.adicionadaEm > 0 && col.ultimoContato === null);
  // outra seleção com as mesmas lojas: não duplica
  await t.lojas.iniciar({ lojas: [{ nome: 'Lojas Colombo' }, { nome: 'Schumann', numero: '(49) 99155-1257' }], mensagem: 'Olá, tem mesa?' });
  assert.equal(t.lojas.lista().length, 2);
  assert.ok(!t.logs.join('\n').match(/Colombo|Schumann|99155|99999/), 'log sem nomes nem números: ' + t.logs.join(' | '));
});

test('T-0220 adicionar só salva: com número, só nome (pesquisa), sem WhatsApp achado (não salva), repetida (não duplica)', async () => {
  const pesquisa = { 'Moveis Rio do Sul': { achou_loja: true, numero: '47 98888-7777', fonte: 'https://moveis' }, Fantasma: { achou_loja: false, numero: '', motivo: '' } };
  const t = montar({ pesquisa });
  // com número (comando digitado ou do Claude)
  const r1 = await t.lojas.comando('lojas add Berlanda 49 99149-4796');
  assert.equal(r1, '✅ Berlanda salva na lista de lojas (49) 99149-4796. Você tem 1 loja salva. Nada foi enviado.');
  assert.equal(t.pesquisas.length, 0, 'com número não pesquisa');
  assert.equal(t.enquetes.length, 0, 'adicionar não abre seleção nem pergunta o que fazer');
  assert.equal(t.enviados.length, 0);
  assert.ok(!/o que (eu )?(fa[çc]o|quer)/i.test(r1 + t.ditos.join('\n')));
  // só o nome: avisa que pesquisa e salva
  const r2 = await t.lojas.comando('lojas add Moveis Rio do Sul, Rio do Sul');
  assert.match(t.ditos.join('\n'), /🔎 Pesquisando o contato de \*Moveis Rio do Sul\*…/);
  assert.equal(r2, '✅ Moveis Rio do Sul salva na lista de lojas (47) 98888-7777 — Rio do Sul. Você tem 2 lojas salvas. Nada foi enviado.');
  assert.equal(t.pesquisas[0].cidade, 'Rio do Sul');
  // não achou: diz por quê e NÃO salva
  const r3 = await t.lojas.adicionar({ nome: 'Fantasma' });
  assert.match(r3, /^⚠️ Não salvei \*Fantasma\* na lista de lojas: não achei a loja em Rio do Sul, SC\. Se souber o número/);
  assert.equal(t.lojas.lista().length, 2);
  // repetida: por nome e por número
  assert.match(await t.lojas.comando('lojas add berlanda'), /^ℹ️ \*Berlanda\* já está na lista de lojas — \(49\) 99149-4796\. Você tem 2 lojas salvas/);
  assert.match(await t.lojas.adicionar({ nome: 'Berlanda Móveis', numero: BERLANDA }), /já está na lista/);
  assert.equal(t.lojas.lista().length, 2);
  // número novo para loja parecida: atualiza (sem duplicar)
  assert.match(await t.lojas.adicionar({ nome: 'Berlanda', numero: '0800 642 4242' }), /^✅ Berlanda atualizada na lista de lojas 0800 642 4242/);
  assert.equal(t.lojas.lista().length, 2);
  // ordem não vira loja
  assert.match(await t.lojas.adicionar({ nome: 'Adiciona ela na lista de lojas' }), /parece uma ordem/);
});

test('T-0220 "lojas": lista + enquete múltipla; marcar não responde; remover pede o toque e só tira as marcadas', async () => {
  const t = montar();
  assert.match(await t.lojas.comando('lojas'), /lista de lojas está vazia/);
  await t.lojas.adicionar({ nome: 'Berlanda', numero: BERLANDA });
  await t.lojas.adicionar({ nome: 'Koerich', numero: '47 99999-0001', cidade: 'Rio do Sul' });
  for (const pedido of ['lojas', 'Minhas lojas', 'lista de lojas']) assert.equal(await t.lojas.comando(pedido), true, pedido);
  const texto = t.ditos[t.ditos.length - 1];
  assert.match(texto, /📋 \*Lista de lojas\* \(2\)/);
  assert.match(texto, /Berlanda — \(49\) 99149-4796/);
  assert.match(texto, /Koerich — \(47\) 99999-0001 — Rio do Sul/);
  const e = t.enquetes[t.enquetes.length - 1];
  assert.equal(e.multipla, true);
  assert.equal(e.opcoes.length, 5);
  assert.ok(acao(e, '📨 Contatar as marcadas') && acao(e, '🗑️ Remover da lista') && acao(e, '➕ Incluir outra loja'));
  const ber = e.opcoes.find((o) => o.startsWith('Berlanda'));
  assert.equal(await t.lojas.tocar([ber]), null, 'marcar não responde');
  // remover: pede confirmação por toque
  assert.equal(await t.lojas.tocar([ber, acao(e, '🗑️ Remover')]), true);
  assert.match(t.ditos[t.ditos.length - 1], /Tirar da lista de lojas\?\*\n• Berlanda — \(49\) 99149-4796/);
  const conf = t.enquetes[t.enquetes.length - 1];
  assert.equal(conf.multipla, false);
  assert.equal(t.lojas.lista().length, 2, 'nada sai antes do toque');
  assert.match(await t.lojas.tocar([acao(conf, '❌ Não remover')]), /Não tirei nada/);
  assert.equal(t.lojas.lista().length, 2);
  await t.lojas.comando('lojas remover Berlanda');
  const conf2 = t.enquetes[t.enquetes.length - 1];
  assert.match(await t.lojas.tocar([acao(conf2, '🗑️ Sim, remover')]), /Tirei da lista: Berlanda\. Você tem 1 loja salva\./);
  assert.deepEqual(t.lojas.lista().map((x) => x.nome), ['Koerich']);
  assert.match(await t.lojas.tocar([acao(conf2, '🗑️ Sim, remover')]), /não vale mais/, 'toque repetido não faz nada');
  assert.match(await t.lojas.comando('lojas remover Inexistente'), /Não achei "Inexistente"/);
});

test('T-0220 contatar as marcadas sem mensagem: pergunta o assunto → resumo exato → Sim → envia pelo número salvo', async () => {
  const t = montar();
  await t.lojas.adicionar({ nome: 'Berlanda', numero: BERLANDA });
  await t.lojas.adicionar({ nome: 'Koerich', numero: '47 99999-0001' });
  await t.lojas.comando('lojas contatar');
  const e = t.enquetes[t.enquetes.length - 1];
  const ber = e.opcoes.find((o) => o.startsWith('Berlanda'));
  const pergunta = await t.lojas.tocar([ber, acao(e, '📨 Contatar')]);
  assert.match(pergunta, /^✉️ O que eu digo para a loja marcada \(Berlanda\)\? Responda com o assunto/);
  assert.equal(t.enviados.length, 0);
  // a próxima mensagem do dono (mesmo com "?") é o assunto
  assert.equal(t.lojas.esperaNome('perguntando se tem cômoda de madeira clara?'), true);
  assert.equal(await t.lojas.receberNome('perguntando se tem cômoda de madeira clara?'), null);
  const resumo = t.ditos[t.ditos.length - 1];
  assert.match(resumo, /Confirma o envio\?\*\nPara 1 loja\(s\):\n• Berlanda — \(49\) 99149-4796/);
  assert.match(resumo, /"Olá! Vocês têm cômoda para quarto na cor madeira mais clara\?"/);
  assert.ok(!/Claude/.test(resumo), 'sem assinatura');
  assert.equal(t.enviados.length, 0, 'nada sai antes do Sim');
  assert.equal(t.lojas.esperaNome('outra coisa'), false, 'só uma resposta');
  const fim = await t.lojas.tocar([acao(t.enquetes[t.enquetes.length - 1], '✅ Sim, enviar')]);
  assert.match(fim, /1 de 1 enviada/);
  assert.deepEqual(t.enviados, [{ nome: 'Berlanda', numero: BERLANDA, texto: 'Olá! Vocês têm cômoda para quarto na cor madeira mais clara?' }]);
  assert.equal(t.pesquisas.length, 0, 'número salvo: não pesquisou');
  assert.ok(t.lojas.lista().find((x) => x.nome === 'Berlanda').ultimoContato > 0);
  assert.equal(t.lojas.lista().find((x) => x.nome === 'Koerich').ultimoContato, null);
  // cancelar o assunto: nada sai
  await t.lojas.comando('lojas');
  const e2 = t.enquetes[t.enquetes.length - 1];
  assert.match(await t.lojas.tocar([acao(e2, '📨 Contatar')]), /as 2 lojas marcadas/, 'sem marcar = todas da enquete');
  assert.match(await t.lojas.receberNome('cancelar'), /Não contatei nenhuma loja/);
  assert.equal(t.enviados.length, 1);
  // assunto com CPF não vira mensagem (desmarca e marca de novo o Contatar na mesma enquete)
  assert.equal(await t.lojas.tocar([e2.opcoes[0]]), null);
  assert.match(await t.lojas.tocar([e2.opcoes[0], acao(e2, '📨 Contatar')]), /O que eu digo/);
  assert.match(await t.lojas.receberNome('manda meu CPF 123.456.789-01 para reservar'), /Não mando isso a lojas: tem um número que parece CPF/);
  assert.equal(t.enviados.length, 1);
  assert.equal(t.lojas.esperaNome('qualquer'), false);
});

test('T-0220 pedido com mensagem usa o número salvo da lista, sem pesquisar nem procurar na agenda', async () => {
  const t = montar();
  await t.lojas.adicionar({ nome: 'Berlanda', numero: BERLANDA });
  await t.lojas.iniciar({ lojas: [{ nome: 'berlanda' }], objetivo: 'perguntar se tem cômoda' });
  assert.equal(t.pesquisas.length, 0);
  assert.deepEqual(t.conhecidoChamado, []);
  assert.match(t.ditos.join('\n'), /berlanda — \(49\) 99149-4796 \(da lista de lojas\)/);
  assert.ok(t.enquetes[0].opcoes.some((o) => o.startsWith('berlanda — (49) 99149-4796')));
  // se o número salvo perdeu o WhatsApp, aí sim pesquisa
  const t2 = montar({ comWa: (n) => n !== BERLANDA, pesquisa: { Berlanda: { numero: '49 99999-1111' } } });
  await t2.lojas.adicionar({ nome: 'Berlanda', numero: '47 98888-0000' });
  t2.estado.contatoLojas.lista[0].numero = BERLANDA; // simula o número que deixou de ter WhatsApp
  await t2.lojas.iniciar({ lojas: [{ nome: 'Berlanda' }], mensagem: 'Oi, tem cômoda?' });
  assert.equal(t2.pesquisas.length, 1);
  assert.equal(t2.lojas.lista()[0].numero, '5549999991111', 'a lista fica com o número novo');
});

test('T-0220 a lista sobrevive a reinício e ao vencimento das seleções', async () => {
  const inicio = Date.now();
  const t = montar({ inicio });
  await t.lojas.adicionar({ nome: 'Berlanda', numero: BERLANDA, cidade: 'Rio do Sul' });
  const salvo = JSON.parse(JSON.stringify(t.estado)); // o que vai para o estado.json
  const t2 = montar({ inicio: inicio + 40 * 86400000, estado: salvo });
  t2.lojas.lembrar(); // limpeza de seleções vencidas
  assert.deepEqual(t2.lojas.lista().map((x) => [x.nome, x.numero, x.cidade]), [['Berlanda', BERLANDA, 'Rio do Sul']]);
  assert.equal(await t2.lojas.comando('lojas'), true);
  assert.ok(t2.enquetes[0].opcoes.some((o) => o.startsWith('Berlanda — (49) 99149-4796 — Rio do Sul')));
});

test('T-0220 cartão de contato quando o robô espera "Qual loja eu salvo?" vai direto para a lista', async () => {
  const t = montar();
  await t.lojas.adicionar({ nome: 'Koerich', numero: '47 99999-0001' });
  await t.lojas.comando('lojas');
  const e = t.enquetes[t.enquetes.length - 1];
  assert.match(await t.lojas.tocar([acao(e, '➕ Incluir')]), /Qual loja eu salvo na lista\?/);
  assert.equal(t.lojas.esperandoInclusao(), true);
  assert.equal(await t.lojas.receberContatos([{ nome: 'Berlanda', numeros: ['+55 49 99149-4796'] }]), true);
  assert.match(t.ditos[t.ditos.length - 1], /✅ Berlanda salva na lista de lojas \(49\) 99149-4796\. Você tem 2 lojas salvas\. Nada foi enviado\./);
  // por texto também
  await t.lojas.tocar([acao(e, '📨 Contatar')]); await t.lojas.receberNome('cancelar');
  const e2 = t.enquetes[t.enquetes.length - 1];
  await t.lojas.tocar([acao(e2, '➕ Incluir')]);
  assert.equal(t.lojas.esperaNome('Lojas Becker, Blumenau 47 3333-2222'), true);
  assert.match(await t.lojas.receberNome('Lojas Becker, Blumenau 47 3333-2222'), /✅ Lojas Becker salva na lista de lojas \(47\) 3333-2222 — Blumenau/);
});

test('T-0220 no agente: cartão sem contexto guarda na agenda e pergunta "Pôr na lista de lojas?" por toque (sem "é só dizer o que fazer")', async () => {
  const agenda = [];
  const t = agenteFalso({ ia: () => '{"acoes":[]}', deps: { agenda: { importar: (c) => { agenda.push(...c); return { total: agenda.length }; } } } });
  try {
    const vcard = 'BEGIN:VCARD\nVERSION:3.0\nFN:Berlanda\nTEL;type=CELL;waid=5549991494796:+55 49 99149-4796\nEND:VCARD';
    const r = await t.agente.receberContatos({ type: 'vcard', body: vcard, vCards: [vcard] });
    assert.deepEqual(r, { jaRespondido: true });
    assert.equal(agenda.length, 1, 'continua guardando na agenda');
    const dito = t.avisos.join('\n');
    assert.match(dito, /📇 Guardei na agenda: Berlanda/);
    assert.match(dito, /📋 Pôr \*Berlanda\* na lista de lojas\? Toque em \*Sim\* ou \*Não\*/);
    assert.ok(!/só dizer o que fazer|manda mensagem para/.test(dito), dito);
    const e = t.enquetes[t.enquetes.length - 1];
    assert.equal(e.multipla, false);
    assert.deepEqual(e.opcoes.map((o) => o.replace(/ \(#.*$/, '')), ['📋 Sim, pôr na lista de lojas', '❌ Não pôr']);
    const fim = await t.agente.tocarSelecaoLojas([e.opcoes[0]]);
    assert.equal(fim, '✅ Berlanda salva na lista de lojas (49) 99149-4796. Você tem 1 loja salva. Nada foi enviado.');
    assert.equal(t.enviados.length, 0);
    assert.equal(t.estado.contatoLojas.lista[0].fonte, 'cartão de contato');
    // "Não" deixa só na agenda
    const r2 = await t.agente.receberContatos({ type: 'vcard', body: '', vCards: ['BEGIN:VCARD\nFN:Padaria X\nTEL:+55 47 99999-0002\nEND:VCARD'] });
    assert.deepEqual(r2, { jaRespondido: true });
    assert.match(await t.agente.tocarSelecaoLojas([t.enquetes[t.enquetes.length - 1].opcoes[1]]), /ficou só na agenda/);
    assert.equal(t.estado.contatoLojas.lista.length, 1);
  } finally { t.fim(); }
});

test('T-0220 no agente: "adiciona a Berlanda na lista de lojas" vira "lojas add" e só salva (não pergunta o que fazer, não contata)', async () => {
  let ag = null;
  const t = agenteFalso({
    ia: (p) => /Pedido do dono: adiciona a Berlanda/.test(p.entrada) ? JSON.stringify({ acoes: [{ acao: 'comando', comando: 'lojas add Berlanda 5549991494796' }] }) : '{"acoes":[]}',
    deps: { comandoGrupo: (tx, bruto, origem) => ag.comandoMeta(tx, bruto, origem) },
  });
  ag = t.agente;
  try {
    const ditas = [];
    await t.agente.pedidoLivre('adiciona a Berlanda na lista de lojas', async (x) => { ditas.push(String(x)); return true; });
    const pedidoIA = t.pedidosIA.find((p) => /Pedido do dono/.test(p.entrada));
    assert.match(pedidoIA.sistema, /Adicionar na lista NUNCA pergunta o que fazer com a loja/);
    assert.match(pedidoIA.sistema, /NÃO é contatar_lojas nem conversar: use o comando "lojas add"/);
    assert.deepEqual(ditas, ['✅ Berlanda salva na lista de lojas (49) 99149-4796. Você tem 1 loja salva. Nada foi enviado.']);
    assert.equal(t.enviados.length, 0);
    assert.equal(t.enquetes.length, 0);
    // o parser aceita os comandos da lista (catálogo)
    const u = require('./util');
    for (const c of ['lojas', 'lojas add Berlanda, Rio do Sul 49 99149-4796', 'lojas remover Berlanda', 'lojas contatar', 'minhas lojas']) assert.deepEqual(u.interpretarPedidoAgente(JSON.stringify({ acao: 'comando', comando: c })), [{ acao: 'comando', comando: c }], c);
    // "lojas" pelo Claude mostra a lista e a enquete
    const r = await t.agente.comandoMeta('lojas', 'lojas');
    assert.equal(r, true);
    assert.ok(t.enquetes[0].opcoes.some((o) => o.startsWith('Berlanda — (49) 99149-4796')));
  } finally { t.fim(); }
});

test('T-0220 citação de cartão de contato chega ao Claude como texto (nome e telefone)', () => {
  const r = require('./referencia-direta').deBaileys({ extendedTextMessage: { text: 'põe na lista de lojas', contextInfo: { stanzaId: 'A1', quotedMessage: { contactMessage: { displayName: 'Berlanda', vcard: 'BEGIN:VCARD\nFN:Berlanda\nTEL;waid=5549991494796:+55 49 99149-4796\nEND:VCARD' } } } } }, '554799990000@s.whatsapp.net');
  assert.equal(r.tipo, 'cartão de contato');
  assert.equal(r.conversaDireta, true);
  assert.match(r.texto, /Cartão de contato: Berlanda[\s\S]*5549991494796/);
});
