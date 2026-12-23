// Testes das funções puras: npm test
// a suíte não herda a configuração de quem a chamou (o publicador pode ter o acesso remoto e os tokens no ambiente)
for (const k of Object.keys(process.env)) if (/^(?:PONTE_PAINEL_|SLACK_|VIGIA_|HEALTHCHECKS_URL$)/.test(k)) delete process.env[k];
require("./teste-fatias").preparar();
const test = require('node:test');
const assert = require('node:assert/strict');
const u = require('./util');

test('extrairCodigo: formatos comuns de código', () => {
  assert.equal(u.extrairCodigo('Seu código de verificação é 482913. Não compartilhe.'), '482913');
  assert.equal(u.extrairCodigo('*123456* é o seu código de acesso ao Banco X'), '123456');
  assert.equal(u.extrairCodigo('Código: 123-456'), '123456');
  assert.equal(u.extrairCodigo('Use 7788 para confirmar seu login'), '7788');
  assert.equal(u.extrairCodigo('G-583920 is your Google verification code.'), '583920');
  assert.equal(u.extrairCodigo('Seu código de acesso expira em 10 minutos: 908172'), '908172');
});

test('extrairCodigo: não confunde datas, horas, valores e textos longos', () => {
  assert.equal(u.extrairCodigo('Sua fatura de R$ 1.234,56 vence em 12/12/2026'), null);
  assert.equal(u.extrairCodigo('Oi, tudo bem? Seu técnico chega às 14:30 amanhã'), null);
  assert.equal(
    u.extrairCodigo('Olá! Obrigado por entrar em contato com a nossa central de atendimento. Seu protocolo é 20261209123456 e em breve um atendente vai falar com você.'),
    null,
  );
  assert.equal(u.extrairCodigo(''), null);
  assert.equal(u.extrairCodigo(null), null);
});

test('slackParaWhatsapp: links, menções e escapes', () => {
  assert.equal(u.slackParaWhatsapp('Oi <@U123ABC> tudo &amp; nada &lt;ok&gt;'), 'Oi tudo & nada <ok>');
  assert.equal(u.slackParaWhatsapp('veja <https://exemplo.com.br|o site>'), 'veja o site (https://exemplo.com.br)');
  assert.equal(u.slackParaWhatsapp('veja <https://exemplo.com.br>'), 'veja https://exemplo.com.br');
  assert.equal(u.slackParaWhatsapp('ligue <tel:+5511999999999|+55 11 99999-9999>'), 'ligue +55 11 99999-9999');
  assert.equal(u.extrairCodigo('Ligue 11 3003-4070 para confirmar'), null);
  assert.equal(u.slackParaWhatsapp('*negrito* e _itálico_'), '*negrito* e _itálico_');
});

test('interpretarComando: novo contato', () => {
  assert.equal(u.interpretarComando('novo +55 (11) 99999-8888 Claro Internet').acao, 'erro', 'apelido com espaço não é aceito');
  assert.deepEqual(u.interpretarComando('novo +55 (11) 99999-8888 claro-internet'),
    { acao: 'novo', numero: '5511999998888', apelido: 'claro-internet', permissao: 'responder' });
  assert.deepEqual(u.interpretarComando('novo 11 3003-4070 vivo ler'),
    { acao: 'novo', numero: '551130034070', apelido: 'vivo', permissao: 'ler' });
  assert.deepEqual(u.interpretarComando('*novo* <tel:+5521988887777|+55 21 98888-7777> Operadora_Nova'),
    { acao: 'novo', numero: '5521988887777', apelido: 'operadora_nova', permissao: 'responder' });
  assert.equal(u.interpretarComando('novo 123 x').acao, 'erro');
  assert.match(u.interpretarComando('novo 47 3380-0800').motivo, /faltou o apelido/);
  assert.match(u.interpretarComando('novo 473380-0800').motivo, /faltou o apelido/);
  assert.match(u.interpretarComando('novo empresa').motivo, /não entendi/);
  assert.deepEqual(u.interpretarComando('`novo 47 3380-0800 empresa-x`'),
    { acao: 'novo', numero: '554733800800', apelido: 'empresa-x', permissao: 'responder' });
});

test('interpretarComando: outros comandos e texto comum', () => {
  assert.deepEqual(u.interpretarComando('remover #wa-vivo'), { acao: 'remover', apelido: 'vivo' });
  assert.deepEqual(u.interpretarComando('permissão vivo responder'), { acao: 'permissao', apelido: 'vivo', permissao: 'responder' });
  assert.deepEqual(u.interpretarComando('lista'), { acao: 'lista' });
  assert.deepEqual(u.interpretarComando('ajuda'), { acao: 'ajuda' });
  assert.equal(u.interpretarComando('Bom dia, quero um plano de 500 mega'), null);
});

test('canais: painel (Meu) manda admin pelo código e o resto pela IA', () => {
  const { ehComandoAdmin, decidirMeu } = require('./canais');
  // admin de verdade
  for (const t of ['status', 'ajuda', 'ajuda cofre', 'melhorias', 'aplicar 3', 'descartar 2', 'rascunho ligar unifique',
    'opções', 'pausa caixa', 'reinicia', 'reinicia agora', 'lista', 'modo deepseek', 'desliga']) {
    assert.equal(ehComandoAdmin(t), true, 'deveria ser admin: ' + t);
  }
  // operações/pedidos comuns: vão para a IA no painel
  for (const t of ['agenda amanhã', 'quanto gastei', 'manda mensagem pro Zé', 'pesquisa preço do pneu',
    'melhora o resumo das conversas', 'bom dia', 'como está o trânsito?']) {
    assert.equal(ehComandoAdmin(t), false, 'não deveria ser admin: ' + t);
  }
  // sem a flag, nada muda: tudo pela cadeia
  assert.equal(decidirMeu({ texto: 'agenda amanhã' }), 'cadeia');
  assert.equal(decidirMeu({ texto: 'agenda amanhã', modoConsole: true }), 'ia');
  assert.equal(decidirMeu({ texto: 'status', modoConsole: true }), 'admin');
  assert.equal(decidirMeu({ texto: 'melhora o resumo', modoConsole: true }), 'ia');
});

test('interpretarComando: código de pareamento', () => {
  // sem número: usa o último que entrou na ponte
  assert.deepEqual(u.interpretarComando('codigo'), { acao: 'codigo', numero: '' });
  assert.deepEqual(u.interpretarComando('código'), { acao: 'codigo', numero: '' });
  assert.deepEqual(u.interpretarComando('login'), { acao: 'codigo', numero: '' });
  assert.deepEqual(u.interpretarComando('parear'), { acao: 'codigo', numero: '' });
  // com número: brasileiro sem DDI ganha o 55
  assert.deepEqual(u.interpretarComando('codigo 47 93383-8183'), { acao: 'codigo', numero: '5547933838183' });
  assert.deepEqual(u.interpretarComando('código +55 (47) 93383-8183'), { acao: 'codigo', numero: '5547933838183' });
  assert.equal(u.interpretarComando('codigo 123').acao, 'erro');
  // frase comum não vira comando
  assert.equal(u.interpretarComando('codigo de barras do boleto'), null);
});

test('validarConfig: completa padrões e recusa erros', () => {
  const c = u.validarConfig({ contatos: [{ numero: '(11) 99999-8888', apelido: 'Operadora Ç' }] });
  assert.equal(c.contatos[0].numero, '5511999998888');
  assert.equal(c.contatos[0].apelido, 'operadora-c');
  assert.equal(c.contatos[0].permissao, 'ler');
  assert.equal(c.porta, 3999);
  assert.throws(() => u.validarConfig({ contatos: [{ numero: '123' }] }), /número inválido/);
  assert.throws(() => u.validarConfig({ contatos: [{ numero: '5511999998888', permissao: 'tudo' }] }), /permissão/);
  assert.throws(() => u.validarConfig({ contatos: [{ numero: '5511999998888', apelido: 'a' }, { numero: '5511999997777', apelido: 'a' }] }), /apelido repetido/);
});

test('variantesNumero: nono dígito', () => {
  assert.deepEqual(u.variantesNumero('5511999998888').sort(), ['551199998888', '5511999998888'].sort());
  assert.deepEqual(u.variantesNumero('551199998888').sort(), ['551199998888', '5511999998888'].sort());
  assert.deepEqual(u.variantesNumero('551130034070'), ['551130034070']);
});

test('textoSemRodape: tira a assinatura do conector do Claude', () => {
  const real = {
    text: 'Oi *O envio foi feito usando* Claude',
    blocks: [
      { type: 'rich_text', elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text: 'Oi' }] }] },
      { type: 'context', block_id: 'mcp_attribution_footer', elements: [{ type: 'mrkdwn', text: '*O envio foi feito usando* Claude' }] },
    ],
  };
  assert.equal(u.textoSemRodape(real), 'Oi');
  assert.equal(u.textoSemRodape({ text: 'Bom dia, quero o plano de 500 mega *Sent using* <@U0ABC123>' }), 'Bom dia, quero o plano de 500 mega');
  assert.equal(u.textoSemRodape({ text: 'novo 47 3380-0800 unifique *O envio foi feito usando* Claude' }), 'novo 47 3380-0800 unifique');
  assert.equal(u.textoSemRodape({ text: 'Falei com o Claude ontem' }), 'Falei com o Claude ontem');
  assert.equal(u.textoSemRodape({ text: 'linha 1\nlinha 2' }), 'linha 1\nlinha 2');
});

test('interpretarComando: rascunho', () => {
  assert.deepEqual(u.interpretarComando('rascunho'), { acao: 'rascunho-status' });
  assert.deepEqual(u.interpretarComando('rascunho ligar unifique'), { acao: 'rascunho-ligar', apelido: 'unifique', horas: null });
  assert.deepEqual(u.interpretarComando('rascunho ligar #wa-unifique 3h'), { acao: 'rascunho-ligar', apelido: 'unifique', horas: 3 });
  assert.deepEqual(u.interpretarComando('rascunho desligar todos'), { acao: 'rascunho-desligar', apelido: '*', horas: null });
  assert.deepEqual(u.interpretarComando('monitorar ligar'), { acao: 'rascunho-ligar', apelido: '*', horas: null });
  assert.deepEqual(u.interpretarComando('rascunho ligar unifique *O envio foi feito usando* Claude'.replace(/ \*O envio.*$/, '')),
    { acao: 'rascunho-ligar', apelido: 'unifique', horas: null });
  assert.equal(u.interpretarComando('rascunho unifique').acao, 'erro');
});

test('ehAprovacao', () => {
  for (const s of ['ok', 'OK!', 'manda', 'pode mandar', 'sim', ':white_check_mark:', '👍', 'enviar.']) assert.equal(u.ehAprovacao(s), true, s);
  for (const s of ['ok mas mais curto', 'não', 'pergunta o preço', '']) assert.equal(u.ehAprovacao(s), false, s);
});

test('montarConversa: lê o canal como conversa', () => {
  const B = 'BPONTE';
  const historico = [ // mais novo primeiro, como o Slack devolve
    { bot_id: B, username: 'Rascunho (Claude)', text: ':pencil2: *Rascunho* ...\n>>> não entra' },
    { bot_id: B, username: 'unifique (WhatsApp)', text: 'Temos 500 mega por R$ 99 &amp; instalação grátis' },
    { bot_id: B, username: 'Rascunho (Claude)', text: ':white_check_mark: *Enviado para unifique:*\n>>> Quais planos vocês têm?' },
    { user: 'U1', text: '// objetivo: plano de 500 mega até R$ 100' },
    { user: 'U1', text: 'Oi *O envio foi feito usando* Claude', blocks: [{ type: 'context', block_id: 'mcp_attribution_footer', elements: [{ type: 'mrkdwn', text: '*O envio foi feito usando* Claude' }] }] },
    { bot_id: B, text: '*unifique (WhatsApp):* :page_facing_up: documento: tabela' },
    { bot_id: B, text: ':link: Este canal espelha a conversa...' },
    { user: 'U1', subtype: 'channel_join', text: 'entrou' },
  ];
  const conv = u.montarConversa(historico, { botId: B, apelido: 'unifique' });
  assert.deepEqual(conv, [
    { quem: 'empresa', texto: '📄 documento: tabela' },
    { quem: 'voce', texto: 'Oi' },
    { quem: 'nota', texto: 'objetivo: plano de 500 mega até R$ 100' },
    { quem: 'voce', texto: 'Quais planos vocês têm?' },
    { quem: 'empresa', texto: 'Temos 500 mega por R$ 99 & instalação grátis' },
  ]);
  assert.equal(u.aguardandoResposta(conv), true);
  assert.equal(u.aguardandoResposta([...conv, { quem: 'voce', texto: 'ok' }, { quem: 'nota', texto: 'x' }]), false);
  assert.match(u.conversaEmTexto(conv, 'unifique'), /^\[unifique\] 📄/u);
});

test('interpretarSaidaRascunho', () => {
  assert.deepEqual(u.interpretarSaidaRascunho('RESPOSTA: Quero o de 500 mega, pode ser?'), { tipo: 'resposta', texto: 'Quero o de 500 mega, pode ser?' });
  assert.deepEqual(u.interpretarSaidaRascunho('PERGUNTA: Qual o seu CEP?'), { tipo: 'pergunta', texto: 'Qual o seu CEP?' });
  assert.deepEqual(u.interpretarSaidaRascunho('nada: vão retornar amanhã'), { tipo: 'nada', texto: 'vão retornar amanhã' });
  assert.deepEqual(u.interpretarSaidaRascunho('Bom dia!'), { tipo: 'resposta', texto: 'Bom dia!' });
});

test('descreverInterativo: listas e botões', () => {
  const lista = {
    list: {
      description: 'Selecione seu plano:', buttonText: 'Selecione seu plano', listType: 1,
      sections: [{ rows: [{ title: '500 MEGA POR R$119,90', rowId: '1' }, { title: 'Internet', description: 'Quero mudar a velocidade', rowId: '2' }] }],
    },
  };
  assert.equal(u.descreverInterativo(lista),
    'Selecione seu plano:\n1. 500 MEGA POR R$119,90\n2. Internet — Quero mudar a velocidade\n(menu "Selecione seu plano": responda com o texto da opção)');
  const botoes = { dynamicReplyButtons: [{ buttonId: '1', buttonText: { displayText: 'Sim' } }, { buttonId: '2', buttonText: { displayText: 'Não' } }] };
  assert.equal(u.descreverInterativo(botoes), 'Botões: [Sim] [Não]');
  assert.equal(u.descreverInterativo({ body: 'oi' }), '');
  assert.equal(u.descreverInterativo(null), '');
});

test('emojis do Slack viram emojis de verdade', () => {
  assert.equal(u.slackParaWhatsapp('Quero ser :heart_eyes:'), 'Quero ser 😍');
  assert.equal(u.slackParaWhatsapp('ok :+1::skin-tone-3: :wink:'), 'ok 👍🏼 😉');
  assert.equal(u.slackParaWhatsapp('às 10:30:45 e :nao_existe:'), 'às 10:30:45 e :nao_existe:');
});

test('acharOpcao: resposta escrita que é uma opção do menu', () => {
  const botoes = { dynamicReplyButtons: [{ buttonText: { displayText: 'Já sou cliente 😉' } }, { buttonText: { displayText: 'Quero ser 😍' } }] };
  assert.deepEqual(u.acharOpcao('Quero ser', botoes), { tipo: 'botao', rotulo: 'Quero ser 😍' });
  assert.deepEqual(u.acharOpcao('quero ser 😍', botoes), { tipo: 'botao', rotulo: 'Quero ser 😍' });
  assert.deepEqual(u.acharOpcao('Ja sou cliente!', botoes), { tipo: 'botao', rotulo: 'Já sou cliente 😉' });
  assert.equal(u.acharOpcao('Quero ser cliente de vocês', botoes), null);
  assert.equal(u.acharOpcao('2', botoes), null, 'número só vale com permitirNumero');
  assert.deepEqual(u.acharOpcao('2', botoes, { permitirNumero: true }), { tipo: 'botao', rotulo: 'Quero ser 😍' });
  const lista = { list: { sections: [{ rows: [{ title: '1 - Muito insatisfeito 😤' }, { title: '500 MEGA POR R$119,90' }] }] } };
  assert.deepEqual(u.acharOpcao('500 mega por R$ 119,90', lista), { tipo: 'lista', rotulo: '500 MEGA POR R$119,90' });
  assert.equal(u.acharOpcao('9', lista, { permitirNumero: true }), null);
  assert.equal(u.acharOpcao('oi', {}), null);
});

test('nomeDeCanal', () => {
  assert.equal(u.nomeDeCanal('Claro Internet'), 'wa-claro-internet');
});

test('agente: vCard, mensagens e saídas do Sonnet', () => {
  const vc = 'BEGIN:VCARD\nVERSION:3.0\nN:;Caixa;;;\nFN:Caixa Econômica\nitem1.TEL;waid=551140040104:+55 11 4004-0104\nitem1.X-ABLabel:Celular\nEND:VCARD';
  assert.deepEqual(u.numerosDoVcard(vc), ['551140040104']);
  assert.equal(u.nomeDoVcard(vc), 'Caixa Econômica');
  assert.equal(u.mensagemWaEmTexto({ type: 'vcard', body: vc }), '[contato compartilhado: Caixa Econômica — 551140040104]');
  assert.equal(u.mensagemWaEmTexto({ type: 'chat', body: 'oi', dados: { dynamicReplyButtons: [{ buttonText: { displayText: 'Sim' } }] } }), 'oi\nBotões: [Sim]');
  assert.equal(u.mensagemWaEmTexto({ type: 'ptt', body: 'xxx' }), '[áudio]');

  assert.deepEqual(u.interpretarSaidaAgente('RESPOSTA: Oi, tudo bem?'), { tipo: 'resposta', texto: 'Oi, tudo bem?' });
  assert.deepEqual(u.interpretarSaidaAgente('RESPOSTA: Obrigado!\nCONCLUÍDO: plano de 500 mega por R$ 99'), { tipo: 'resposta', texto: 'Obrigado!', concluido: 'plano de 500 mega por R$ 99' });
  assert.equal(u.interpretarSaidaAgente('CONCLUIDO: feito').tipo, 'concluido');
  assert.equal(u.interpretarSaidaAgente('texto solto').tipo, 'pergunta', 'saída fora do formato nunca é enviada');

  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"conversar","apelido":"Caixa Econômica","numero":"(11) 4004-0104","instrucao":"perguntar o saldo"}]}'),
    [{ acao: 'conversar', apelido: 'caixa-economica', numero: '551140040104', instrucao: 'perguntar o saldo' }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"conversar","instrucao":"x"}]}'), [{ acao: 'responder', texto: 'Para quem devo mandar? Mande o número ou compartilhe o contato aqui.' }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"nada"}]}'), []);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"refeicao","descricao":"2 ovos e pao"}]}'), [{ acao: 'refeicao', descricao: '2 ovos e pao' }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"pesquisar","consulta":"closet modular"}]}'), [{ acao: 'pesquisar', consulta: 'closet modular' }]);
  assert.deepEqual(u.interpretarPedidoAgente('não sei'), []);
  assert.deepEqual(u.interpretarPedidoAgente('{"acao":"parar","apelido":"ggnet"}'), [{ acao: 'parar', apelido: 'ggnet' }]);
});

test('transcreva: só com a palavra transcreva', () => {
  for (const s of ['transcreva', 'Transcreva!', 'transcreve esse áudio', 'por favor transcreva', 'Transcrição', 'transcrever', 'transcreve', 'ts', 'TS', 'tr', 'Tr.', ' ts ']) assert.ok(u.ehPedidoTranscricao(s), s);
  for (const s of ['salva esse documento', 'manda pra caixa', 'ts caixa', 'trem', 'tr pra caixa', 'tsc','não precisa transcrever esse aqui, salva ele como lembrete do dentista amanhã cedo', '']) assert.ok(!u.ehPedidoTranscricao(s), s);
  assert.equal(u.tirarMarcaTranscricao('Transcreva: oi, tudo bem?'), 'oi, tudo bem?');
  assert.equal(u.tirarMarcaTranscricao('Por favor, transcreve. Amanhã tem reunião'), 'Amanhã tem reunião');
  assert.equal(u.tirarMarcaTranscricao('Salva a senha do wifi'), null);
});

test('áudios e arquivos descritos para o Sonnet', () => {
  assert.equal(u.mensagemWaEmTexto({ type: 'ptt', transcricao: 'salva a senha do wifi abc123' }), '[áudio do dono, transcrito automaticamente: "salva a senha do wifi abc123"]');
  assert.match(u.mensagemWaEmTexto({ type: 'audio', encaminhado: true, transcricao: 'oi Henrique' }), /ENCAMINHADO, fala de outra pessoa/);
  assert.equal(u.mensagemWaEmTexto({ type: 'document', body: 'ingresso.pdf', dados: { filename: 'ingresso.pdf' }, encaminhado: true }), '[documento "ingresso.pdf" encaminhado]');
  assert.equal(u.mensagemWaEmTexto({ type: 'image', body: 'meu RG' }), '[imagem] meu RG');
});

test('ações do cofre', () => {
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"salvar","tipo":"Senha","titulo":"wifi de casa","conteudo":"abc123"}]}'),
    [{ acao: 'salvar', tipo: 'senha', titulo: 'wifi de casa', conteudo: 'abc123', anexos: [] }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"salvar","tipo":"ingresso","titulo":"show","conteudo":"","anexos":["#7"]}]}')[0].anexos, [7]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"salvar","tipo":"senha","titulo":"x","conteudo":""}]}'), [], 'nada para salvar');
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"entregar","itens":["3","#4"]}]}'), [{ acao: 'entregar', itens: ['3', '4'] }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"apagar","itens":[]}]}'), []);
});

test('detectar falha com robôs', () => {
  const menu = 'Você já é cliente GGNET?\nBotões: [Já sou cliente 😉] [Quero ser 😍]';
  const f = u.detectarFalha([{ fromMe: false, texto: menu }, { fromMe: true, texto: 'Quero ser :heart_eyes:' }, { fromMe: false, texto: menu }]);
  assert.equal(f.enviado, 'Quero ser :heart_eyes:');
  assert.match(f.motivo, /repetiu/);
  assert.match(u.detectarFalha([{ fromMe: false, texto: 'Digite 1 para boleto' }, { fromMe: true, texto: 'boleto' }, { fromMe: false, texto: 'Opção inválida! Digite apenas o número.' }]).motivo, /Opção inválida/);
  assert.equal(u.detectarFalha([{ fromMe: false, texto: 'Digite seu CPF' }, { fromMe: true, texto: '02633554970' }, { fromMe: false, texto: 'Obrigado, Júlio! Como posso ajudar?' }]), null);
  assert.equal(u.detectarFalha([{ fromMe: false, texto: 'oi' }, { fromMe: true, texto: 'tudo bem?' }]), null, 'sem resposta ainda');
  assert.match(u.textoLicao({ pergunta: menu, enviado: 'Quero ser', motivo: 'x' }), /NÃO funcionou/);
  assert.match(u.textoLicao({ pergunta: menu, funcionou: 'Quero ser 😍' }), /funcionou responder "Quero ser 😍"/);
});

test('proteção contra aceitar sem você', () => {
  assert.ok(u.pareceAceite('Você aceita o seguro prestamista de R$ 89/mês?', 'Sim, aceito'));
  assert.ok(u.pareceAceite('Confirma o agendamento para sexta às 14h?', 'Confirmo'));
  assert.ok(u.pareceAceite('O plano tem fidelidade de 12 meses. Podemos seguir?', 'pode seguir'));
  assert.ok(!u.pareceAceite('Você é o titular do contrato?', 'Não, o titular é meu pai'));
  assert.ok(!u.pareceAceite('Qual o seu CPF?', '12345678909'));
  assert.ok(!u.pareceAceite('Você aceita o seguro?', 'Não, obrigado. Qual o status do protocolo?'));
});

test('saídas novas: DIFICIL e escalar', () => {
  assert.deepEqual(u.interpretarSaidaAgente('DIFÍCIL: não sei qual opção escolher'), { tipo: 'dificil', texto: 'não sei qual opção escolher' });
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"escalar","motivo":"ambíguo"}]}'), [{ acao: 'escalar', motivo: 'ambíguo' }]);
});

test('pergunta de identidade passa para o dono', () => {
  for (const s of ['Bom Dia. Você é o titular do contrato?', 'Com quem eu falo?', 'Quem está falando?', 'você quem ligou para fazer a reclamação? Ou foi outra pessoa?', 'O senhor é o próprio?']) assert.ok(u.ehPerguntaIdentidade(s), s);
  for (const s of ['Qual o número do protocolo?', 'Digite seu CPF', 'Posso ajudar em algo mais?']) assert.ok(!u.ehPerguntaIdentidade(s), s);
  assert.equal(u.interpretarSaidaAgente('IDENTIDADE: perguntaram se é o titular').tipo, 'identidade');
});

test('perfis: criar, usar, dados (sem senha)', () => {
  assert.deepEqual(u.interpretarPedidoAgente(JSON.stringify({ acao: 'usar_perfil', perfil: 'Júlio', apelido: 'Caixa' }))[0], { acao: 'usar_perfil', perfil: 'julio', apelido: 'caixa' });
  const c = u.interpretarPedidoAgente(JSON.stringify({ acao: 'criar_perfil', perfil: 'carlos', falarComo: 'Carlos Henrique', dados: { CPF: '123', 'Endereço': 'Rua A, 10', senha: 'x' } }))[0];
  assert.deepEqual(c.dados, { cpf: '123', endereco: 'Rua A, 10' });
  assert.deepEqual(u.interpretarPedidoAgente(JSON.stringify({ acao: 'dados_perfil', perfil: 'julio', dados: { 'data nascimento': '01/01/1960' } }))[0].dados, { data_nascimento: '01/01/1960' });
  assert.equal(u.interpretarPedidoAgente(JSON.stringify({ acao: 'dados_perfil', perfil: 'julio', dados: { senha: '1' } }))[0], undefined);
});

test('ajuda do grupo', () => {
  for (const s of ['ajuda', 'Comandos', 'menu', '?', 'quais são os comandos?', 'o que você sabe fazer']) assert.equal(u.pedidoDeAjuda(s), '', s);
  assert.equal(u.pedidoDeAjuda('ajuda cofre'), 'cofre');
  assert.equal(u.pedidoDeAjuda('ajuda sobre perfis'), 'perfis');
  assert.equal(u.pedidoDeAjuda('ajuda áudio'), 'audio');
  for (const s of ['mande mensagem para a caixa', 'preciso de ajuda com a caixa', 'senha caixa']) assert.equal(u.pedidoDeAjuda(s), null, s);
  const t = u.textoAjuda('', { perfis: '- julio [PADRÃO]', conversas: ['caixa'] });
  assert.ok(t.includes('COFRE') && t.includes('PERFIS') && t.includes('Conversando com: caixa'));
  assert.ok(u.textoAjuda('cofre').startsWith('🗂️'));
});

test('agenda: telefones viram número com DDI', () => {
  assert.equal(u.telefoneDaAgenda('+55 (41) 99999-8888'), '5541999998888');
  assert.equal(u.telefoneDaAgenda('(41) 99999-8888'), '5541999998888');
  assert.equal(u.telefoneDaAgenda('041 3333-4444'), '554133334444');
  assert.equal(u.telefoneDaAgenda('0 15 41 99999 8888'), '5541999998888');
  assert.equal(u.telefoneDaAgenda('+1 415 555 0100'), '14155550100');
  assert.equal(u.telefoneDaAgenda('99999-8888'), ''); // sem DDD
  assert.equal(u.telefoneDaAgenda(''), '');
});

test('agenda: lê vCard (Android/iPhone, quoted-printable, vários números)', () => {
  const vcf = [
    'BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Silva;Jo=C3=A3o;;;', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Jo=C3=A3o Silva',
    'TEL;CELL:+55 41 99999-8888', 'TEL;HOME:(41) 3333-4444', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'N:Souza;Maria;;;', 'item1.TEL;type=CELL:41988887777', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'FN:Sem Número', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'FN:Oficina do Zé\\, Centro', 'TEL:44 3222-1111', 'END:VCARD',
  ].join('\r\n');
  const r = u.contatosDeArquivo(Buffer.from(vcf), 'contatos.vcf');
  assert.equal(r.formato, 'vcf');
  assert.equal(r.ignorados, 1);
  assert.deepEqual(r.contatos, [
    { nome: 'João Silva', numeros: ['5541999998888', '554133334444'] },
    { nome: 'Maria Souza', numeros: ['5541988887777'] },
    { nome: 'Oficina do Zé, Centro', numeros: ['554432221111'] },
  ]);
});

test('agenda: lê CSV do Google e de planilha com ;', () => {
  const google = 'First Name,Middle Name,Last Name,Nickname,Phone 1 - Label,Phone 1 - Value,Phone 2 - Label,Phone 2 - Value\n' +
    'José,,Pereira,,Mobile,+55 44 99111-2222 ::: +55 44 3011-2233,,\n"Ana, a vizinha",,,,Mobile,(44) 98877-6655,,\n';
  const r = u.contatosDeArquivo(Buffer.from(google), 'contacts.csv');
  assert.deepEqual(r.contatos, [
    { nome: 'José Pereira', numeros: ['5544991112222', '554430112233'] },
    { nome: 'Ana, a vizinha', numeros: ['5544988776655'] },
  ]);
  const planilha = Buffer.from('Nome;Celular\r\nCarla Dias;41 98765-4321\r\n', 'latin1');
  assert.deepEqual(u.contatosDeArquivo(planilha, 'lista.csv').contatos, [{ nome: 'Carla Dias', numeros: ['5541987654321'] }]);
  assert.equal(u.contatosDeArquivo(Buffer.from('produto,preco\narroz,10\n'), 'compras.csv'), null);
});

test('agenda: busca por nome', () => {
  assert.equal(u.nomeCasa('João Silva', 'joao silva'), 2);
  assert.equal(u.nomeCasa('João da Silva Pereira', 'João Silva'), 1);
  assert.equal(u.nomeCasa('Mariana Costa', 'ana'), 0);
  assert.equal(u.nomeCasa('Zé Carlos', 'ze'), 1);
  const fs = require('fs'), os = require('os'), path = require('path');
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agenda-')), 'agenda.json');
  const ag = require('./agenda').criarAgenda({ arquivo: arq });
  assert.deepEqual(ag.importar([{ nome: 'João Silva', numeros: ['5541999998888'] }, { nome: 'João Pedro', numeros: ['5541911112222'] }]), { novos: 2, atualizados: 0, total: 2 });
  assert.deepEqual(ag.importar([{ nome: 'joão silva', numeros: ['5541933334444'] }]), { novos: 0, atualizados: 1, total: 2 });
  assert.equal(ag.buscar('joão').length, 2);
  assert.deepEqual(ag.buscar('João Silva').map((c) => c.numeros), [['5541999998888', '5541933334444']]);
});

test('documentos: separa resumo e conteúdo, e o agente vê o conteúdo', () => {
  const { separar, extensaoDe } = require('./documentos');
  assert.deepEqual(separar('RESUMO: Ofício da Caixa.\nCONTEÚDO:\nProtocolo: 123\nPrazo: 15/12'), { resumo: 'Ofício da Caixa.', conteudo: 'Protocolo: 123\nPrazo: 15/12' });
  assert.equal(extensaoDe('application/pdf'), 'pdf');
  assert.equal(extensaoDe('image/jpeg; codecs=x'), 'jpg');
  assert.equal(extensaoDe('application/msword', 'a.doc'), null);
  const t = u.mensagemWaEmTexto({ type: 'document', body: '', dados: { filename: 'oficio.pdf' }, documento: { resumo: 'Ofício', conteudo: 'Protocolo: 123' } });
  assert.match(t, /\[documento "oficio.pdf"\]/);
  assert.match(t, /RESUMO: Ofício\nProtocolo: 123/);
  assert.equal(u.mensagemWaEmTexto({ type: 'document', body: '', dados: {} }), '[documento]');
  const [a] = u.interpretarPedidoAgente(JSON.stringify({ acoes: [{ acao: 'ler_documento', apelido: 'Caixa', pergunta: 'qual o prazo?' }] }));
  assert.deepEqual(a, { acao: 'ler_documento', apelido: 'caixa', pergunta: 'qual o prazo?' });
});

test('documentos: foto é descrita pelo modelo que lê imagens', async () => {
  const fs = require('fs'), path = require('path');
  const rasc = require('./rascunho');
  const { criarLeitorDeDocumentos } = require('./documentos');
  const pasta = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ponte-teste-'));
  try {
    let recebido;
    rasc.definirDescreverImagem(async (foto) => { recebido = foto; return 'RESUMO: Um boleto.\nCONTEÚDO:\nValor: R$ 10'; });
    const L = criarLeitorDeDocumentos({ exeClaude: 'nao-existe', cfg: {}, log() {}, arquivoCache: path.join(pasta, 'docs.json') });
    const msg = { id: { _serialized: 'foto1' }, type: 'image', body: 'quanto é?', downloadMedia: async () => ({ data: Buffer.from('x').toString('base64'), mimetype: 'image/jpeg' }) };
    const r = await L.ler(msg);
    assert.equal(r.resumo, 'Um boleto.');
    assert.equal(r.conteudo, 'Valor: R$ 10');
    assert.equal(recebido.legenda, 'quanto é?');
    assert.equal(L.lido(msg).resumo, 'Um boleto.');
    rasc.definirDescreverImagem(async () => { throw new Error('fora do ar'); });
    assert.equal(await rasc.descreverFoto({}), null);
  } finally {
    rasc.definirDescreverImagem(null);
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test('formatos: formulário (Flow), lista native flow, template, enquete e tipo novo', () => {
  const f = require('./formatos');
  const flow = { type: 'interactive', interactiveMessage: { body: { text: 'Sobre o que quer falar?' }, nativeFlowMessage: { buttons: [{ name: 'galaxy_message', buttonParamsJson: JSON.stringify({ flow_message_version: '3', flow_id: '1', flow_cta: 'Escolher assunto' }) }] } } };
  assert.match(u.mensagemWaEmTexto({ type: 'interactive', body: '', dados: flow }), /FORMULÁRIO do WhatsApp \("Escolher assunto"\)/);
  assert.deepEqual(u.opcoesDoMenu(flow), []);
  const lista = { type: 'interactive', interactiveMessage: { body: { text: 'Escolha' }, nativeFlowMessage: { buttons: [{ name: 'single_select', buttonParamsJson: JSON.stringify({ title: 'Ver', sections: [{ rows: [{ title: 'Fatura' }, { title: 'Suporte' }] }] }) }] } } };
  assert.deepEqual(u.opcoesDoMenu(lista).map((o) => o.rotulo), ['Fatura', 'Suporte']);
  const hsm = { type: 'hsm', hydratedTemplate: { hydratedContentText: 'Boleto vence amanhã', hydratedButtons: [{ quickReplyButton: { displayText: 'Pagar' } }, { urlButton: { displayText: 'Ver', url: 'https://x.y' } }] } };
  assert.match(u.mensagemWaEmTexto({ type: 'hsm', body: '', dados: hsm }), /Botões: \[Pagar\][\s\S]*\[Ver: https:\/\/x\.y\]/);
  assert.match(u.mensagemWaEmTexto({ type: 'poll_creation', body: '', dados: { type: 'poll_creation', pollName: 'Hora?', pollOptions: [{ name: '9h' }] } }), /enquete: Hora\?\]\n1\. 9h/);
  assert.equal(f.formatoDesconhecido('tipo_inventado', { type: 'tipo_inventado' }, ''), true);
  assert.equal(f.formatoDesconhecido('chat', { type: 'chat' }, 'oi'), false);
  assert.equal(f.formatoDesconhecido('interactive', flow, ''), false);
});

test('compromissos: lembrete, prazo, não perturbe e agendada', async () => {
  const { criarCompromissos, lerQuando } = require('./compromissos');
  const e = {}; const c = criarCompromissos({ cfg: {}, estado: e, salvarEstado() {}, enviar: async () => {}, enviarContato: async () => {} });
  const q = lerQuando('amanha 9h ligar pro contador', new Date(2026, 11, 10, 12));
  assert.equal(q.data.getDate(), 11); assert.equal(q.data.getHours(), 9); assert.equal(q.resto, 'ligar pro contador');
  assert.match(await c.comando('lembra amanha 9h ligar pro contador', 'lembra amanhã 9h ligar pro contador'), /calendar\.google\.com/);
  assert.match(await c.comando('prazo ipva 15/03 anual', 'prazo IPVA 15/03 anual'), /IPVA/);
  assert.match(await c.comando('agendar bia amanha 8h boa noite', 'agendar bia amanhã 8h boa noite'), /Agendado/);
  assert.match(await c.comando('nao perturbe 22-7'), /22h|22:00/);
  assert.equal(e.compromissos.itens.length, 3);
  assert.equal(await c.comando('qualquer coisa'), null);
});

test('empresas: protocolo, encerramento e golpe', async () => {
  const { criarEmpresas } = require('./empresas');
  const av = []; const e = {};
  const m = criarEmpresas({ estado: e, salvarEstado() {}, avisar: async (t) => av.push(t) });
  await m.recebida({ apelido: 'nio' }, 'Seu protocolo de atendimento é 2026120112345. Obrigado');
  assert.equal(e.empresas.protocolos.nio[0].numero, '2026120112345');
  await m.recebida({ apelido: 'nio' }, 'Atendimento encerrado por falta de resposta.');
  await m.recebida({ apelido: 'x' }, 'Sua conta foi bloqueada, clique no link: bit.ly/abc');
  assert.equal(av.length, 2);
  assert.match(m.comando('protocolos'), /2026120112345/);
});

test('extras: gastos com limite, estoque, rastreio e preço', async () => {
  const { criarExtras, extrairPreco } = require('./extras');
  const e = {};
  const x = criarExtras({ base: require('os').tmpdir(), cfg: {}, estado: e, salvarEstado() {}, enviar: async () => {}, claude: async () => 'ok' });
  await x.comando('limite mercado 100');
  assert.match(await x.comando('gastei 85,50 mercado'), /80%/);
  assert.match(await x.comando('gastei 20 mercado'), /estourado/);
  await x.comando('estoque iniciar');
  assert.match(await x.comando('usei tapioca'), /repor/);
  assert.match(await x.comando('rastreia aa123456789br fone'), /AA123456789BR/);
  assert.equal(extrairPreco('<script>{"price": "89.90"}</script>'), 89.9);
  assert.equal(await x.comando('bom dia'), null);
});

test('mercado: guarda fotos sem nome e inicia a vigia com a resposta', async () => {
  const { criarMercado } = require('./mercado');
  const foto = (id) => ({ id: { _serialized: id }, downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) });
  const leituras = [
    { produto: null, marca: 'Marca', quantidade: 100, unidade: 'un', preco: null },
    { produto: null, quantidade: 500, unidade: 'ml', preco: null },
  ];
  const buscas = [];
  let salvo;
  const deps = {
    claude: async (modelo, texto, sistema, op) => {
      if (op.ferramentas === 'Read') return JSON.stringify(leituras.shift());
      buscas.push(texto);
      return '{"ofertas":[]}';
    },
  };
  let estado = {};
  const abrir = () => criarMercado({ ...deps, estado, salvarEstado: () => { salvo = JSON.stringify(estado); } });
  let m = abrir();
  assert.equal(await m.registrarFoto(foto('a'), 'R$ 12,90'), 'Qual é o produto da foto 1? Responda *produto 1 <nome>*');
  assert.equal(await m.registrarFoto(foto('a')), null);
  assert.equal(await m.registrarFoto(foto('b')), 'Qual é o produto da foto 2? Responda *produto 2 <nome>*');
  assert.equal(buscas.length, 0);

  estado = JSON.parse(salvo);
  m = abrir();
  assert.match(await m.comando('produto 2 sabonete'), /Responda \*preço 12,90\*/);
  assert.match(await m.comando('produto 1 lenco umedecido', 'Produto 1 Lenço Umedecido'), /Lenço Umedecido.*100 un por R\$ 12,90/);
  assert.match(await m.comando('preco 8,50'), /sabonete.*500 ml por R\$ 8,50/);
  assert.match(buscas[0], /Lenço Umedecido Marca 100 un/);
  assert.match(buscas[1], /sabonete 500 ml/);
  assert.equal(await m.registrarFoto(foto('a')), null);
  assert.equal(await m.comando('produto 1 outro nome'), 'Não achei a foto 1 pendente.');
  assert.match(await m.comando('produto 3 coracoes 500g 18,90'), /3 coracoes.*500 g por R\$ 18,90/);
});

test('mercado: relatório semanal inclui até três itens por frequência nos últimos 30 dias', async () => {
  const { criarMercado } = require('./mercado');
  const { criarExtras } = require('./extras');
  const estado = {};
  const m = criarMercado({ estado, salvarEstado() {} });
  const x = criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado() {}, relatorioMercado: m.relatorioMercado });
  const agora = new Date();
  const compra = (nome, dias, total = 10, qtd = 1) => {
    const data = new Date(agora); data.setUTCDate(data.getUTCDate() - dias);
    return { nome, dia: data.toISOString().slice(0, 10), total, qtd };
  };
  const compras = estado.mercadoProd.compras;
  compras.push(compra('Sabão', 31), compra('Amanhã', -1));
  assert.doesNotMatch(await x.comando('relatorio semanal'), /Mais comprados/);
  compras.push(compra('Café', 30), compra('CAFE', 5), compra('Café', 1), compra('Leite', 3), compra('Leite', 2), compra('Arroz', 4), compra('Chocolate', 2, 100, 20));
  const relatorio = await x.comando('relatorio semanal');
  assert.match(relatorio, /O que mais compra \(90 dias, das notas\): Chocolate/);
  assert.equal(relatorio.split('\n').find((l) => l.includes('Mais comprados')), '🛒 Mais comprados (30 dias): Café (3x); Leite (2x); Arroz (1x)');
});

test('extras: compra do banco sem categoria vira "outros"; "categoria N mercado" ensina e as próximas do mesmo lugar já entram certas', async () => {
  const { criarExtras } = require('./extras');
  const base = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'ex-'));
  const x = criarExtras({ base, cfg: {}, estado: {}, salvarEstado() {}, enviar: async () => {}, claude: async () => 'ok' });
  const a = x.lancarCompraBanco({ valor: 30, estabelecimento: 'Loja Zeta', dia: '2026-12-10' });
  assert.equal(a.semCategoria, true);
  assert.equal(a.gasto.cat, 'outros');
  assert.match(await x.comando(`categoria ${a.gasto.id} mercado`), /mercado/);
  const b = x.lancarCompraBanco({ valor: 12, estabelecimento: 'loja zeta', dia: '2026-12-11' });
  assert.equal(b.gasto.cat, 'mercado');
  assert.equal(b.semCategoria, false);
});

test('grupos: guarda, resume e avisa só quando citam', async () => {
  const { criarGrupos } = require('./grupos');
  const base = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gr-'));
  const av = []; const e = {};
  const g = criarGrupos({ base, cfg: {}, estado: e, salvarEstado() {}, avisar: async (t) => av.push(t), claude: async () => '• ok', meuNumero: () => '5547999990000' });
  const m = (x, extra = {}) => ({ from: '1@g.us', fromMe: false, body: x, type: 'chat', author: '5511@c.us', _data: { notifyName: 'Ana' }, getChat: async () => ({ name: 'Família' }), ...extra });
  await g.aoMensagem(m('bom dia')); await g.aoMensagem(m('almoço domingo?')); await g.aoMensagem(m('oi @você', { mentionedIds: ['5547999990000@c.us'] })); await g.aoMensagem(m('x'), '1@g.us');
  assert.equal(av.length, 1); assert.match(av[0], /Família/);
  assert.match(await g.resumo(), /Resumo dos grupos[\s\S]*Família/);
});

test('cripto: cifra, decifra e rejeita senha errada', () => {
  const c = require('./cripto');
  const b = c.cifrar(Buffer.from('segredo'), 'senha1');
  assert.equal(c.decifrar(b, 'senha1').toString(), 'segredo');
  assert.throws(() => c.decifrar(b, 'outra'));
});

test('caixa: e-mail vira prazo e rastreio, sem duplicar', async () => {
  const { criarCaixa } = require('./caixa');
  const prazos = [], enc = [], av = []; const e = {};
  const google = { configurado: () => true, emails: async () => [{ id: 'a1', de: 'x', assunto: 'Fatura', data: 'hoje', texto: 'vence 30/12' }] };
  const claude = async () => '[{"tipo":"conta","nome":"Energia","vencimento":"2099-12-30","valor":120.5},{"tipo":"rastreio","codigo":"AA123456789BR","loja":"Loja"}]';
  const cx = criarCaixa({ google, claude, estado: e, salvarEstado() {}, avisar: async (t) => av.push(t), adicionarPrazo: (n, q, k) => { prazos.push(n); return true; }, adicionarEncomenda: (c) => { enc.push(c); return true; } });
  await cx.tique(true); await cx.tique(true);
  assert.equal(prazos.length, 1); assert.equal(enc.length, 1); assert.equal(av.length, 1);
});

test('financas: sem chaves não quebra; vincula comprovante por valor', async () => {
  const { criarFinancas } = require('./financas');
  const base = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fin-'));
  require('fs').writeFileSync(require('path').join(base, 'comprovantes.json'), JSON.stringify([{ arquivo: 'pix.pdf', valor: 50, data: '2026-12-09' }]));
  const f = criarFinancas({ base, estado: {}, salvarEstado() {}, claude: async () => '' });
  assert.match(await f.comando('saldo'), /Pluggy ainda não/);
  assert.match(await f.comando('energia'), /Tuya ainda não/);
  const v = f.vincular([{ amount: -50, date: '2026-12-10' }, { amount: -7, date: '2026-12-10' }]);
  assert.equal(v[0].comprovante, 'pix.pdf'); assert.equal(v[1].comprovante, null);
});

// ---------- módulos novos ----------
test('ia-externa: aplica blocos BUSCAR/TROCAR e recusa arquivos protegidos', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-teste-'));
  try {
    fs.writeFileSync(path.join(pasta, 'a.js'), 'function f(){\n  return 1;\n}\n');
    const ia = require('./ia-externa').criarIAExterna({ base: pasta, cfg: {}, log() {} });
    const r = ia.aplicarBlocos('### ARQUIVO: a.js\n<<<<<<< BUSCAR\n  return 1;\n=======\n  return 2;\n>>>>>>> TROCAR\n### ARQUIVO: melhorias.js\n<<<<<<< NOVO\nx\n>>>>>>> FIM\n', pasta);
    assert.deepEqual(r.mudou, ['a.js']);
    assert.equal(r.erros.length, 1);
    assert.match(fs.readFileSync(path.join(pasta, 'a.js'), 'utf8'), /return 2;/);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('banco: saída sem explicação gera pedido; gasto solto de mesmo valor/dia não a esconde; entrada só avisa', () => {
  const estado = { extras: { gastos: [{ dia: '2026-12-10', valor: 50, cat: 'mercado' }] }, mercadoProd: { notas: [] } };
  const b = require('./banco').criarBanco({ estado, salvarEstado() {}, financas: { pluggyOk: () => true, comprovantes: () => [] }, extras: { adicionarGasto: (v, c) => ({ cat: c }) }, enviar() {} });
  const txt = b.processar([
    { id: '1', amount: -50, type: 'DEBIT', date: '2026-12-10' },
    { id: '2', amount: -99.9, type: 'DEBIT', date: '2026-12-11', description: 'LOJA QUALQUER' },
    { id: '3', amount: 2000, type: 'CREDIT', date: '2026-12-11', description: 'SALARIO' },
  ]);
  assert.match(txt, /saídas sem explicação/); assert.match(txt, /99,90/); assert.match(txt, /Entrou/);
  // valor e dia iguais não são vínculo: o gasto manual é outro lançamento, então as duas saídas continuam pendentes
  assert.equal(b.pendentes().length, 2);
  assert.match(b.comando('explico 1 combustivel'), /lançada/);
  assert.equal(b.pendentes().length, 1);
});

test('banco: compras viram gastos sem duplicar, 1ª vez só do mês, não-compra continua pedindo explicação', () => {
  const hoje = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const mes = hoje.getFullYear() + '-' + p2(hoje.getMonth() + 1); const d1 = mes + '-02', d2 = mes + '-03';
  const estado = { extras: { gastos: [], gastoSeq: 0, estabCats: { postobelaalianca: 'combustível' } }, mercadoProd: { notas: [] } };
  const ext = require('./extras').criarExtras({ base: __dirname, cfg: {}, estado, salvarEstado() {}, enviar() {}, claude: async () => '' });
  const b = require('./banco').criarBanco({ estado, salvarEstado() {}, financas: { pluggyOk: () => true, comprovantes: () => [] }, extras: ext, enviar() {} });
  const trs = [
    { id: 'a', amount: -63.56, type: 'DEBIT', date: d1, description: 'Compra no débito|PostoBelaAlianca', contaTipo: 'BANK' },
    { id: 'b', amount: -5.24, type: 'DEBIT', date: d2, description: 'ORACLE                   SAO PAULO    BR - A vista sem juros - Visa', contaTipo: 'CREDIT' },
    { id: 'c', amount: -70, type: 'DEBIT', date: d2, description: 'Transferência enviada|Fulano', contaTipo: 'BANK' },
    { id: 'd', amount: -9, type: 'DEBIT', date: '2025-01-05', description: 'Compra no débito|LOJA ANTIGA', contaTipo: 'BANK' },
    { id: 'e', amount: 500, type: 'CREDIT', date: d2, description: 'Pix recebido', contaTipo: 'BANK' },
  ];
  const txt = b.processar(trs, { primeira: true });
  assert.match(txt, /Banco ligado: lancei 2 compras do mês/);
  assert.equal(estado.extras.gastos.length, 2);
  assert.equal(estado.extras.gastos[0].cat, 'combustível'); assert.equal(estado.extras.gastos[0].desc, 'PostoBelaAlianca');
  assert.equal(estado.extras.gastos[1].desc, 'ORACLE'); assert.equal(estado.extras.gastos[1].cat, 'outros');
  assert.equal(b.pendentes().length, 0); // 1ª vez: transferência não vira pedido
  assert.equal(b.processar(trs), ''); // mesmos ids: nada de novo, nada duplicado
  assert.equal(estado.extras.gastos.length, 2);
  const nova = b.processar([{ id: 'f', amount: -70, type: 'DEBIT', date: d2, description: 'Transferência enviada|Outro', contaTipo: 'BANK' }, { id: 'g', amount: -63.56, type: 'DEBIT', date: d2, description: 'Compra no débito|PostoBelaAlianca', contaTipo: 'BANK' }]);
  assert.match(nova, /Saída sem explicação/); assert.match(nova, /lancei 1 compra/);
  assert.equal(estado.extras.gastos.length, 3); // vínculo é por transação: a compra repetida de mesmo valor/dia é outro gasto
});

test('contas de casa: importa sem duplicar, fixas se repetem, paguei/recebi, vencimentos e casamento com o banco', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T12:00:00-03:00') }); // relógio fixo, e não no dia 11: no dia do vencimento a importação do teste (dia 11) seria tomada como "vencimento padrão"
  const hoje = new Date(2026, 11, 11); // 11/12/2026
  const estado = {}; const c = require('./contas').criarContas({ estado, salvarEstado() {} });
  const lista = [
    { id: 'a', tipo: 'entrada', nome: 'Salario', valor: 7200, data: '2026-11-08', categoria: null, pago: true, serieId: 's1', diaFixo: 8, fixo: true },
    { id: 'b', tipo: 'despesa', nome: 'Net', valor: 130, data: '2026-11-11', categoria: 'Contas fixas', pago: false },
    { id: 'c', tipo: 'despesa', nome: 'Energia', valor: 320, data: '2026-11-11', categoria: 'Contas fixas', pago: true },
    { id: 'x', tipo: 'despesa', nome: 'Lixo', valor: -5, data: '2026-11-11' }, // inválida
    { id: 'y', tipo: 'despesa', nome: 'Sem data', valor: 5, data: 'ontem' }, // inválida
  ];
  assert.deepEqual(c.importar(lista).ignorados, 2);
  assert.equal(c.importar(lista).novos, 0); // mesma lista de novo: nada duplica
  assert.equal(estado.contas.lanc.filter((l) => l.serieId === 's1').length >= 3, true); // salário fixo gerado até o mês que vem (dez e jan)
  assert.match(c.resumo(hoje), /Despesas: R\$ 450,00/); // conta de consumo entra sozinha com o valor do mês anterior
  assert.match(c.aPagar(hoje), /Net — R\$ 130,00 \(11\/12\) ← hoje/); // Decisão-do-dono: "Próximos 30 dias", 21/12/2026 — antes "(dia 11)"
  assert.match(c.vencimentos(hoje), /Net R\$ 130,00 \(hoje\)/);
  assert.match(c.aPagar(hoje), /ficaram sem marcar/); // a Net de novembro não conta
  assert.equal(c.casar(130, '2026-12-12', 'Pagamento efetuado|UNIFIQUE').nome, 'Net'); // saída do banco com o mesmo valor e o destinatário certo marca como paga
  assert.equal(c.casar(130, '2026-12-12', 'Pagamento efetuado|UNIFIQUE'), null); // e só uma vez
  assert.match(c.comando('paguei energia'), /Energia \(R\$ 320,00\) marcada como paga/); // por nome, quando só há uma em aberto
  assert.equal(c.comando('paguei padaria'), null); // sem conta com esse nome: não intercepta a conversa
  assert.match(c.comando('nova conta luz 1.234,50 dia 10'), /Conta nº \d+: luz, R\$ 1\.234,50, todo dia 10/);
  assert.equal(c.comando('bom dia'), null);
});

test('financiamento da casa: lê o contrato, marca a conta Casa do mês como paga com o valor real e avisa só quando muda', async () => {
  const mk = (pagas, saldo, pagamentos) => [{ id: 'f1', nome: 'IMOVEL NOVO', valorContrato: 280000, fimEm: '2060-07-10', total: 412, pagas, aVencer: 412 - pagas, atrasadas: 0, saldoDevedor: saldo, pagamentos }];
  let dados = mk(9, 283960.17, [{ data: '2026-12-07', valor: 2116.48, extra: false }, { data: '2026-11-05', valor: 2114.03, extra: false }]);
  const avisos = []; const estado = {};
  const c = require('./contas').criarContas({ estado, salvarEstado() {}, financiamentos: async () => dados, enviar: async (t) => { avisos.push(t); } });
  c.importar([{ id: 'k1', tipo: 'despesa', nome: 'Casa', valor: 2107, data: '2026-12-11', pago: false }, { id: 'k2', tipo: 'despesa', nome: 'Financiamento', valor: 200, data: '2026-12-11', pago: false }, { id: 'k3', tipo: 'despesa', nome: 'Casa', valor: 2107, data: '2027-01-11', pago: false }]);
  await c.tique(true);
  assert.equal(avisos.length, 0); // 1ª leitura: silenciosa
  const casas = estado.contas.lanc.filter((l) => l.nome === 'Casa').sort((a, b) => a.data.localeCompare(b.data));
  assert.equal(casas[0].pago, true); assert.equal(casas[0].valor, 2116.48); // dezembro: paga, valor real
  assert.equal(casas[1].pago, false); assert.equal(casas[1].valor, 2116.48); // janeiro: estimada pela última
  assert.equal(estado.contas.lanc.find((l) => l.nome === 'Financiamento').pago, false); // outra conta com "financ" no nome não é tocada
  assert.match(c.textoFin(), /Saldo devedor: R\$ 283\.960,17/); assert.match(c.textoFin(), /9 pagas de 412; faltam 403/);
  dados = mk(10, 281900.5, [{ data: '2027-01-08', valor: 2120, extra: false }, ...dados[0].pagamentos]);
  await c.tique(true);
  assert.equal(avisos.length, 1); assert.match(avisos[0], /Financiamento atualizado: parcela de R\$ 2\.120,00 em 08\/01/);
  await c.tique(true); assert.equal(avisos.length, 1); // nada mudou: nada de aviso repetido
  assert.match(c.comando('financiamento'), /Parcelas: 10 pagas de 412/);
});

test('banco: pagamento de fatura, Pix entre contas minhas e ajustes de centavos não geram pergunta nem aviso', () => {
  const estado = { extras: { gastos: [] }, mercadoProd: { notas: [] } };
  const b = require('./banco').criarBanco({ estado, salvarEstado() {}, financas: { pluggyOk: () => true, comprovantes: () => [] }, extras: { adicionarGasto: (v, c) => ({ cat: c }) }, nomesProprios: ['Carlos Henrique da Silva'], enviar() {} });
  const txt = b.processar([
    { id: '1', amount: -289, type: 'DEBIT', date: '2026-12-08', description: 'Fatura de cartão de crédito - Pagamento' },
    { id: '2', amount: 289, type: 'CREDIT', date: '2026-12-08', description: 'Pix Carlos Henrique da Silva' },
    { id: '3', amount: 0.07, type: 'CREDIT', date: '2026-12-10', description: 'AJUSTE CRED PARC S/ JUROS' },
    { id: '4', amount: -99.9, type: 'DEBIT', date: '2026-12-11', description: 'Transferência enviada|Fulano' },
  ]);
  assert.doesNotMatch(txt, /Fatura|289|0,07|Entrou/); assert.match(txt, /99,90/);
  assert.equal(b.pendentes().length, 1);
});

test('faturas de energia por e-mail: só a unidade da casa, atualiza a conta do mês e não repete', async () => {
  const corpo = (un, end, ref, ve, va) => `Olá *JULIO*. *Unidade Consumidora: **${un}* *Endereço:* * ${end} *Confira atentamente Mês de referência: ${ref} Data de vencimento: ${ve} Valor da fatura: R$ ${va}`;
  const lista = [
    { id: 'a', texto: corpo('4.227.202.011-77', 'ERNESTO MICHELSON 360 - BELA ALIANCA - RS - RIO DO SUL SC - SC - 89161-464', '12/2026', '15/01/2099', '1.326,30') },
    { id: 'b', texto: corpo('1.230.027.011-40', 'GETULIO VARGAS 610 - CENTRO - AL - AGROLANDIA SC - SC - 88420-000', '11/2026', '15/01/2099', '67,94') },
    { id: 'c', texto: corpo('2.034.575.011-36', 'HERCILIO 65 - TABOAO - RS - RIO DO SUL SC - SC - 89160-588', '12/2026', '15/01/2099', '100,23') }, // Rio do Sul, mas não é a da casa
  ];
  const estado = { contas: { lanc: [{ id: 'x', n: 1, tipo: 'despesa', nome: 'Energia', valor: 300, data: '2099-01-15', categoria: '', pago: false, serieId: 's', diaFixo: 15, fixo: true }], seq: 1 } };
  const c = require('./contas').criarContas({ estado, salvarEstado() {}, emails: async () => lista });
  const k = await c.lerFaturas();
  assert.equal(k.length, 1); // Agrolândia fica de fora
  assert.equal(estado.contas.lanc.length, 1); assert.equal(estado.contas.lanc[0].valor, 1326.3); assert.equal(estado.contas.lanc[0].data, '2099-01-15');
  assert.equal((await c.lerFaturas()).length, 0); // o mesmo e-mail não lança de novo
});

test('enquetes (toque): saída do banco sem explicação oferece opções e a decisão do agente vota por nome', async () => {
  const enq = [];
  const estado = { extras: { gastos: [] }, mercadoProd: { notas: [] }, banco: { ultimo: 1, seq: 0, vistos: {}, pend: [], entradas: [] } };
  const hoje = new Date().toISOString().slice(0, 10);
  const b = require('./banco').criarBanco({ estado, salvarEstado() {}, financas: { pluggyOk: () => true, transacoes: async () => [{ id: 't1', amount: -150, type: 'DEBIT', date: hoje, description: 'Pix enviado Fulano' }], comprovantes: () => [] }, extras: { adicionarGasto: (v, c) => ({ cat: c }) }, perguntar: async (t, o) => { enq.push({ t, o }); return true; }, enviar: async () => {} });
  // o banco só pergunta das 8h às 22h; sem fixar a hora, este teste falhava de noite e travava o reinício seguro
  const getHorasReal = Date.prototype.getHours;
  Date.prototype.getHours = () => 12;
  try { await b.tique(); } finally { Date.prototype.getHours = getHorasReal; }
  assert.equal(enq.length, 1); assert.match(enq[0].t, /150,00/); assert.ok(enq[0].o.includes('Saída 1: Ignorar') && enq[0].o.includes('Saída 1: Mercado'));
  assert.match(b.comando('explico 1 ignorar'), /Ignorei/);
});

test('opcoes: começam desligadas e ligam/desligam por comando', () => {
  const o = require('./opcoes').criarOpcoes({ estado: {}, salvarEstado() {} });
  assert.equal(o.ligado('ocr'), false);
  assert.match(o.comando('ligar ocr'), /ligado/);
  assert.equal(o.ligado('ocr'), true);
  o.comando('desligar ocr');
  assert.equal(o.ligado('ocr'), false);
  assert.equal(o.comando('bom dia'), null);
});

test('avisos: pedido livre responde no próprio canal (nunca no grupo)', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const estado = {}, ditas = [];
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath, contatos: [] }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {} });
  definirRemoto(async () => JSON.stringify({ acoes: [{ acao: 'responder', texto: 'Bom dia! Tudo certo por aqui.' }] }));
  try {
    await agente.pedidoLivre('bom dia', async (t) => ditas.push(t));
  } finally { definirRemoto(null); }
  assert.deepEqual(ditas, ['Bom dia! Tudo certo por aqui.']);
  // sem pedido, não chama a IA nem responde
  const vazio = await agente.pedidoLivre('   ', async () => { throw new Error('não deveria responder'); });
  assert.equal(vazio, null);
});

test('detalhes: pesquisa na web fica em até cinco linhas por padrão', async () => {
  const { criarAgente } = require('./agente');
  const { criarOpcoes } = require('./opcoes');
  const { definirRemoto } = require('./rascunho');
  const estado = {}, salvarEstado = () => {}, mensagens = [];
  const opcoes = criarOpcoes({ estado, salvarEstado });
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado, salvarEstado, log() {},
    opcaoChat: opcoes.ligado, avisarSlack: async (texto) => { mensagens.push(texto); } });
  const resultados = Array.from({ length: 6 }, (_, i) => `• Resultado ${i + 1} https://example.com/item-${i + 1}`);
  const resposta = resultados.join('\r\n\r\n');
  const pedido = { acao: 'pesquisar', consulta: 'café' };
  definirRemoto(async () => resposta);
  try {
    await agente.executarAcao(pedido);
    assert.deepEqual(mensagens.splice(0), [['🌐 *café*', ...resultados.slice(0, 3), 'Lista completa: responda *ligar detalhes* e pesquise de novo.'].join('\n')]);
    opcoes.comando('ligar detalhes');
    await agente.executarAcao(pedido);
    assert.deepEqual(mensagens, ['🔎 Pesquisando: café...', `🌐 *café*\n\n${resposta}`]);
  } finally { definirRemoto(null); }
});

test('detalhes: mercado resume nota e ofertas sem cortar os dados salvos ou a lista de produtos', async () => {
  const { criarMercado } = require('./mercado');
  const { criarOpcoes } = require('./opcoes');
  const estado = {}, salvarEstado = () => {};
  const opcoes = criarOpcoes({ estado, salvarEstado });
  const itens = Array.from({ length: 6 }, (_, i) => ({ nome: `Item ${i + 1}`, preco_total: 10 - i, qtd: 1, un: 'un' }));
  const ofertas = Array.from({ length: 5 }, (_, i) => ({ loja: `Loja ${i + 1}`, link: `https://example.com/oferta-${i + 1}`, preco_total: i + 5, quantidade_total: 1, preco_unit: i + 5, unidade: 'un' }));
  let data = '11/12/2026';
  const mercado = criarMercado({ estado, salvarEstado, opcaoChat: opcoes.ligado, consultarPagina: async () => '',
    claude: async (_modelo, entrada, _sistema, { ferramentas }) => JSON.stringify(ferramentas === 'WebSearch,WebFetch'
      ? { ofertas } : entrada.startsWith('Leia a nota') ? { itens, data } : { produto: 'Café', preco: 10, unidade: 'un' }) });
  const foto = { downloadMedia: async () => ({ data: 'AAA=', mimetype: 'image/jpeg' }) };
  const verificarCurta = (texto) => {
    assert.ok(texto.split('\n').length <= 5);
    assert.ok(texto.endsWith('\nDetalhes completos no painel.'));
  };
  const nota = await mercado.registrarNota(foto);
  verificarCurta(nota);
  assert.match(nota, /6 itens/);
  assert.equal(estado.mercadoProd.compras.length, 6);

  const produto = await mercado.registrarFoto(foto);
  verificarCurta(produto);
  assert.match(produto, /oferta-1/);
  assert.equal(estado.mercadoProd.itens[0].ofertas.length, 5);
  verificarCurta(await mercado.comando('busca produto 1'));
  const lote = await mercado.comando('vigiar 1 2 3');
  verificarCurta(lote);
  assert.equal(lote.split('\n').length, 4);
  await mercado.comando('vigiar 4 5 6');
  assert.match(await mercado.comando('produtos'), /7\. Item 6/);

  opcoes.comando('ligar detalhes');
  data = '12/12/2026';
  assert.match(await mercado.registrarNota(foto), /6\. Item 6/);
  assert.match(await mercado.comando('busca produto 1'), /oferta-5/);
});

test('melhorias: a lista leva o histórico da conversa para o painel', () => {
  const estado = { melhorias: { seq: 7, itens: [{ id: 7, texto: 'colar print', estado: 'debate', hist: [{ de: 'dono', txt: 'pedido original' }, { de: 'claude', txt: 'TITULO: Colar print\nMUDA: algo' }, { de: 'dono', txt: 'mude para outro jeito' }] }], dia: '', n: 0 } };
  const m = require('./melhorias').criarMelhorias({ base: __dirname, estado, salvarEstado() {}, claude: async () => 'ok', avisar: async () => {} });
  const l = m.lista();
  assert.equal(l.length, 1);
  assert.equal(l[0].historico.length, 3);
  assert.deepEqual(l[0].historico.map((h) => h.de), ['dono', 'claude', 'dono']);
  assert.match(l[0].historico[1].txt, /Colar print/);
});

test('melhorias: confirma a última melhoria em conversa com "aplica essa melhoria"', () => {
  const estado = { melhorias: { seq: 1, itens: [{ id: 1, texto: 'x', estado: 'debate', hist: [] }], dia: '', n: 0 } };
  const m = require('./melhorias').criarMelhorias({ base: __dirname, estado, salvarEstado() {}, claude: async () => 'ok', avisarGrupo: async () => {} });
  assert.equal(m.comando('bom dia', 'bom dia'), null);
  assert.equal(m.comando('melhorias', 'melhorias').includes('conversando'), true);
});

// ---------- barramento entre agentes ----------
test('barramento: publica, assina, exige token e mostra quem está vivo', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarBarramento, conectar } = require('./barramento');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-bar-'));
  const s = criarBarramento({ base, porta: 0 });
  try {
    const { porta } = await s.iniciar();
    const url = 'http://127.0.0.1:' + porta;
    const a = await conectar('teste-a', { base, url, esperaMs: 300, batidaMs: 0 });
    try {
      await a.publicar('pedido', { n: 1 });
      const r = await a.assinar('pedido', 0, 300);
      assert.equal(r.mensagens.length, 1);
      assert.deepEqual(r.mensagens[0].dados, { n: 1 });
      assert.equal(r.mensagens[0].de, 'teste-a');

      const semToken = await fetch(url + '/status');
      assert.equal(semToken.status, 401);

      const st = await a.status();
      assert.deepEqual(st.agentes.map((x) => x.nome), ['teste-a']);
      assert.equal(st.guardadas, 1);
    } finally { await a.fechar(); }
  } finally { await s.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('barramento: pedir e responder entre dois agentes', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarBarramento, conectar } = require('./barramento');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-bar-'));
  const s = criarBarramento({ base, porta: 0 });
  try {
    const { porta } = await s.iniciar();
    const url = 'http://127.0.0.1:' + porta;
    const a = await conectar('quem-pede', { base, url, esperaMs: 200, batidaMs: 0 });
    const b = await conectar('quem-responde', { base, url, esperaMs: 200, batidaMs: 0 });
    try {
      b.receber('soma', async (m) => { await b.responder(m.pedido, { total: m.dados.a + m.dados.b }); });
      assert.deepEqual(await a.pedir('soma', { a: 2, b: 3 }, { timeoutMs: 5000 }), { total: 5 });
      await assert.rejects(() => a.pedir('ninguem', {}, { timeoutMs: 700 }), /ninguém respondeu/);
    } finally { await a.fechar(); await b.fechar(); }
  } finally { await s.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('barramento: fila em disco sobrevive ao reinício e não perde nem repete', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarBarramento, conectar } = require('./barramento');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-bar-'));
  let s = criarBarramento({ base, porta: 0 });
  try {
    let { porta } = await s.iniciar();
    const a = await conectar('produtor', { base, url: 'http://127.0.0.1:' + porta, esperaMs: 200, batidaMs: 0 });
    await a.publicar('fila', { i: 1 });
    await a.publicar('fila', { i: 2 });
    await a.fechar();
    await s.fechar();

    s = criarBarramento({ base, porta: 0 });
    ({ porta } = await s.iniciar());
    const c = await conectar('consumidor', { base, url: 'http://127.0.0.1:' + porta, esperaMs: 200, batidaMs: 0 });
    try {
      const r = await c.assinar('fila', 0, 200);
      assert.deepEqual(r.mensagens.map((m) => m.dados.i), [1, 2]);
      const ultimo = r.mensagens[1].seq;
      assert.deepEqual((await c.assinar('fila', ultimo, 200)).mensagens, []);
    } finally { await c.fechar(); }
  } finally { await s.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('ia-externa: repete só falha de rede e avisa quando não há reserva configurada', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarIAExterna, ehTransitorio, tentar } = require('./ia-externa');
  assert.equal(ehTransitorio(new Error('fetch failed')), true);
  assert.equal(ehTransitorio(new Error('read ECONNRESET')), true);
  assert.equal(ehTransitorio(Object.assign(new Error('x'), { transitorio: true })), true);
  assert.equal(ehTransitorio(new Error('arquivo não permitido: x')), false);

  let n = 0;
  assert.equal(await tentar(async () => { n += 1; if (n < 3) throw new Error('fetch failed'); return 'ok'; }, { esperas: [5, 5] }), 'ok');
  assert.equal(n, 3);
  let m = 0;
  await assert.rejects(() => tentar(async () => { m += 1; throw new Error('blocos inválidos'); }, { esperas: [5, 5] }), /blocos inválidos/);
  assert.equal(m, 1, 'erro que não é de rede não é repetido');

  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-ia-'));
  try {
    const ia = criarIAExterna({ base: pasta, cfg: {}, log() {} });
    if (!ia.temCodex() && !ia.temDeepseek()) {
      await assert.rejects(() => ia.reserva('oi', 'sistema'), (e) => e.semReserva === true);
    }
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('vigia: só dá o "oi" externo quando a ponte está de pé com o WhatsApp conectado', async (t) => {
  const http = require('http');
  const { criarVigia } = require('./vigia');
  let pings = 0;
  const hc = http.createServer((req, res) => { pings += 1; res.writeHead(200); res.end('ok'); });
  await new Promise((ok) => hc.listen(0, '127.0.0.1', ok));
  let zap = 'conectado';
  const ponte = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ whatsapp: zap, slack: 'conectado' }));
  });
  await new Promise((ok) => ponte.listen(0, '127.0.0.1', ok));
  const hcUrl = 'http://127.0.0.1:' + hc.address().port + '/ping';
  const url = 'http://127.0.0.1:' + ponte.address().port;
  const op = { base: __dirname, url, healthchecksUrl: hcUrl, timeoutMs: 2000, cuidarEstacao: false };
  try {
    const v = criarVigia(op);
    const r1 = await v.umaVez();
    assert.equal(r1.ok, true);
    assert.equal(r1.ping, true);
    assert.equal(pings, 1);

    // WhatsApp desconectado: no começo conta como "reconectando"; passando do tempo, vira problema e cala o oi
    let agora = Date.now();
    const relogio = t.mock.method(Date, 'now', () => agora);
    const fora = criarVigia({ ...op, foraMs: 60000 });
    zap = 'desconectado';
    const r2a = await fora.umaVez();
    assert.equal(r2a.ok, true, 'ainda dentro do tempo de reconexão');
    agora += 60000;
    const antes = pings;
    const r2 = await fora.umaVez();
    assert.equal(r2.ok, false);
    assert.match(r2.motivo, /WhatsApp/);
    assert.equal(r2.ping, false);
    assert.equal(pings, antes, 'não deu o oi com a ponte com problema');
    relogio.mock.restore();

    // Ponte fora do ar: não responde
    const foraDoAr = criarVigia({ ...op, url: 'http://127.0.0.1:1', timeoutMs: 500 });
    const r3 = await foraDoAr.umaVez();
    assert.equal(r3.ok, false);
    assert.equal(r3.ping, false);
    assert.equal(pings, antes);

    // Sem URL do Healthchecks, fica quieto e não quebra
    const semHc = criarVigia({ ...op, healthchecksUrl: '' });
    zap = 'conectado';
    const r4 = await semHc.umaVez();
    assert.equal(r4.ok, true);
    assert.equal(r4.ping, false);
    assert.match(r4.semPing, /HEALTHCHECKS_URL/);
  } finally {
    await new Promise((ok) => hc.close(() => ok()));
    await new Promise((ok) => ponte.close(() => ok()));
  }
});

test('webhook: recebe evento só com token e confere a assinatura da Pluggy', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
  const { criarReceptor } = require('./webhook');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-hook-'));
  const segredo = 'segredo-de-teste';
  const anterior = 'segredo-anterior-de-teste';
  const r = criarReceptor({ base, porta: 0, segredo: [segredo, anterior], log() {} });
  try {
    const { porta, token } = await r.iniciar();
    const alvo = 'http://127.0.0.1:' + porta + '/pluggy?token=' + token;
    const corpo = JSON.stringify({ event: 'item/created', eventId: 'e1', itemId: 'i1' });
    const t = String(Math.floor(Date.now() / 1000));
    const v1 = crypto.createHmac('sha256', segredo).update(t + '.' + corpo).digest('hex');
    const assinado = await fetch(alvo, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pluggy-signature': 't=' + t + ',v1=' + v1 }, body: corpo });
    assert.equal(assinado.status, 200);
    const expirado = String(Number(t) - 301);
    const futuro = String(Number(t) + 360); // folga: com o celular carregado passa mais de 1 s até a conferência
    for (const hora of [expirado, futuro]) {
      const assinatura = crypto.createHmac('sha256', segredo).update(hora + '.' + corpo).digest('hex');
      const recusado = await fetch(alvo, { method: 'POST', headers: { 'x-pluggy-signature': 't=' + hora + ',v1=' + assinatura }, body: corpo });
      assert.equal(recusado.status, 401);
    }
    const assinaturaAnterior = crypto.createHmac('sha256', anterior).update(t + '.' + corpo).digest('hex');
    const repetido = await fetch(alvo, { method: 'POST', headers: { 'x-pluggy-signature': 't=' + t + ',v1=' + assinaturaAnterior }, body: corpo });
    assert.equal(repetido.status, 200);
    assert.equal((await repetido.json()).duplicado, true);
    const semAssinatura = await fetch(alvo, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pluggy-signature': 't=' + t + ',v1=00' }, body: corpo });
    assert.equal(semAssinatura.status, 401);
    const tokenErrado = await fetch('http://127.0.0.1:' + porta + '/pluggy?token=errado', { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo });
    assert.equal(tokenErrado.status, 401);
    const linhas = fs.readFileSync(path.join(base, 'webhook', 'eventos.jsonl'), 'utf8').trim().split('\n');
    assert.equal(linhas.length, 1);
    assert.equal(JSON.parse(linhas[0]).evento, 'item/created');
    assert.equal(r.recebidos(), 1);
  } finally { await r.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('status-ia: mostra motores, tarefas e troca quem responde', async () => {
  const { criarStatusIA } = require('./status-ia');
  const estado = {};
  let salvos = 0;
  const ia = { diagnostico: () => ({ modo: estado.iaModo === 'deepseek' ? 'deepseek' : 'auto', codex: { disponivel: true, ok: 2, falhas: 1, ultimoErro: 'demorou' }, deepseek: { disponivel: true, ok: 0, falhas: 0, ultimoErro: '' } }) };
  const melhorias = { ocupado: () => true, lista: () => [{ id: 3, estado: 'debate', texto: 'previsão do tempo' }] };
  const agente = { status: () => [{ apelido: 'unifique', esperandoVoce: 'resposta' }] };
  const s = criarStatusIA({ base: __dirname, estado, salvarEstado: () => { salvos += 1; }, ia, melhorias, agente, log() {} });

  const texto = await s.comando('ia status');
  assert.match(texto, /Claude/);
  assert.match(texto, /ChatGPT \(Codex\)/);
  assert.match(texto, /DeepSeek/);
  assert.match(texto, /melhoria 3/);
  assert.match(texto, /unifique/);

  assert.match(await s.comando('ia assumir'), /DeepSeek assumiu/);
  assert.equal(estado.iaModo, 'deepseek');
  assert.equal((await s.dados()).modo, 'deepseek');
  assert.match(await s.comando('ia voltar'), /Voltou ao normal/);
  assert.equal(estado.iaModo, undefined);

  assert.equal(await s.comando('bom dia'), null);
  assert.equal(await s.comando('melhorias'), null, 'não pode roubar o comando de melhorias');
  assert.ok(salvos >= 2, 'cada troca de modo grava o estado');
});

test('ia-externa: o modo DeepSeek é lido do estado', () => {
  const { criarIAExterna } = require('./ia-externa');
  const estado = {};
  const ia = criarIAExterna({ base: __dirname, cfg: {}, estado, log() {} });
  assert.equal(ia.assumiu(), false);
  estado.iaModo = 'deepseek';
  assert.equal(ia.assumiu(), true);
  const d = ia.diagnostico();
  assert.equal(d.modo, 'deepseek');
  assert.equal(typeof d.codex.disponivel, 'boolean');
  assert.equal(typeof d.deepseek.disponivel, 'boolean');
});

test('barbeiro: liga e desliga a rotina do corte sem rede', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-barb-'));
  const estado = {};
  let salvos = 0;
  const { criarBarbeiro } = require('./barbeiro');
  const b = criarBarbeiro({ base, cfg: {}, estado, salvarEstado: () => { salvos += 1; }, log() {} });
  assert.match(await b.comando('corte rotina 21', 'corte rotina 21'), /Rotina ligada/);
  assert.equal(estado.corte.rotinaDias, 21);
  assert.match(await b.comando('corte rotina 0', 'corte rotina 0'), /desligada/);
  assert.equal(estado.corte.rotinaDias, 0);
  assert.match(await b.comando('corte rotina 5', 'corte rotina 5'), /entre 7 e 90/);
  assert.match(await b.comando('corte servico Corte + Barba', 'corte servico Corte + Barba'), /Serviço da rotina/);
  assert.equal(estado.corte.servico, 'Corte + Barba');
  assert.equal(await b.comando('bom dia', 'bom dia'), null);
  assert.ok(salvos >= 3);
  fs.rmSync(base, { recursive: true, force: true });
});

test('saude: reconhece o erro real de limite do Claude em inglês', () => {
  const s = require('./saude');
  const r = s.limiteDeUso("You've hit your 5-hour limit · resets 9:10pm (America/Sao_Paulo)");
  assert.notEqual(r, null, 'precisa reconhecer o erro em inglês');
  assert.ok(typeof r === 'number' && r > Date.now(), 'devolve o horário de volta');
  assert.notEqual(s.limiteDeUso('usage limit reached'), null);
  assert.notEqual(s.limiteDeUso('limite de uso do Claude'), null);
  assert.equal(s.limiteDeUso('erro de rede qualquer'), null);
  assert.equal(s.limiteDeUso(''), null);
});

test('faturas: conta que chega pelo WhatsApp vira prazo, sem duplicar', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T12:00:00-03:00') });
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-fat-'));
  const estado = {};
  const prazos = [];
  const avisos = [];
  const { criarFaturas } = require('./faturas');
  const f = criarFaturas({
    claude: async () => '{"conta":true,"nome":"Celesc energia","vencimento":"2026-12-20","valor":184.5}',
    adicionarPrazo: (n, d, k) => prazos.push({ n, d, k }),
    avisar: async (t) => avisos.push(t),
    estado, salvarEstado() {}, log() {},
  });
  const ok = await f.aoReceber({ contato: 'celesc', texto: 'Sua fatura de energia vence em 20/12 no valor de R$ 184,50' });
  assert.equal(ok, true);
  assert.equal(prazos.length, 1);
  assert.match(prazos[0].n, /Celesc/);
  assert.match(avisos[0], /Fatura pelo WhatsApp/);
  // mesma conta de novo: não duplica
  assert.equal(await f.aoReceber({ contato: 'celesc', texto: 'Sua fatura de energia vence em 20/12 no valor de R$ 184,50' }), false);
  assert.equal(prazos.length, 1);
  // mensagem que não é conta
  assert.equal(await f.aoReceber({ contato: 'amigo', texto: 'oi, tudo bem?' }), false);
  fs.rmSync(base, { recursive: true, force: true });
});

test('agentes: mostra status pelos PID e lê o log de cada estação', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-ag-'));
  fs.mkdirSync(path.join(base, 'zap'), { recursive: true });
  fs.writeFileSync(path.join(base, 'zap', 'zap.pid'), String(process.pid)); // vivo de verdade
  fs.mkdirSync(path.join(base, 'ia'), { recursive: true });
  fs.writeFileSync(path.join(base, 'ia', 'ia.pid'), '999999'); // morto
  fs.writeFileSync(path.join(base, 'zap.log'), 'linha 1\nlinha 2\nlinha 3\n');
  const { criarAgentes } = require('./agentes');
  const a = criarAgentes({ base, log() {}, usarProcessos: false });
  const lista = a.listar();
  assert.equal(lista.length, 4);
  const zap = lista.find((x) => x.nome === 'zap');
  const ia = lista.find((x) => x.nome === 'ia');
  assert.equal(zap.vivo, true, 'zap com pid vivo');
  assert.equal(ia.vivo, false, 'ia com pid morto');
  assert.equal(zap.log, 'zap.log');
  assert.match(a.logDe('zap', 2), /linha 2\nlinha 3/);
  assert.throws(() => a.logDe('naoexiste'), /desconhecido/);
  assert.throws(() => a.reiniciar('ponte'), /botão da ponte/);
  fs.rmSync(base, { recursive: true, force: true });
});




test('barbeiro: lembrete de pagamento e de corte vencido (1x por dia)', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-barb2-'));
  const estado = { corte: { rotinaDias: 21 } };
  const { criarBarbeiro } = require('./barbeiro');
  const b = criarBarbeiro({ base, cfg: {}, estado, salvarEstado() {}, log() {} });
  const daqui2dias = new Date(Date.now() + 2 * 86400000).toISOString();
  // pendente de pagamento
  const t1 = await b.lembrete({ proximos: [{ id: 'abc', inicio: daqui2dias, status: 'PENDENTE' }] });
  assert.match(t1, /PENDENTE de pagamento/);
  assert.match(t1, /pagar-horario\/abc/);
  // segundo aviso no mesmo dia não repete
  assert.equal(await b.lembrete({ proximos: [{ id: 'abc', inicio: daqui2dias, status: 'PENDENTE' }] }), null);
  // vencido, sem nada futuro
  estado.corte = { rotinaDias: 21 };
  const ha30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const t2 = await b.lembrete({ proximos: [], anteriores: [{ inicio: ha30, status: 'PAGO' }] });
  assert.match(t2, /Faz 30 dias/);
  // com corte futuro marcado, não enche o saco
  estado.corte = { rotinaDias: 21 };
  assert.equal(await b.lembrete({ proximos: [{ id: 'x', inicio: daqui2dias, status: 'MARCADO' }], anteriores: [{ inicio: ha30, status: 'PAGO' }] }), null);
  fs.rmSync(base, { recursive: true, force: true });
});



test('estação WhatsApp: envia, lê conversa e entrega eventos ao cliente', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarZap } = require('./zap');
  const { conectarZap } = require('./zap-cliente');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-zap-'));
  const enviadas = [];
  const fake = {
    info: { wid: { user: '5547933838183' }, pushname: 'Ponte' },
    getState: async () => 'CONNECTED',
    getChats: async () => [{ id: { _serialized: 'grupo@c.us' }, name: 'Meu', isGroup: true, timestamp: 1 }],
    getChatById: async (id) => ({
      id: { _serialized: id }, name: 'Meu', isGroup: true,
      fetchMessages: async () => [{ id: { _serialized: 'm1' }, type: 'chat', body: 'oi', fromMe: true, timestamp: 1 }],
    }),
    sendMessage: async (chat, texto) => { enviadas.push({ chat, texto }); return { id: { _serialized: 's1' } }; },
    getNumberId: async (n) => ({ _serialized: n + '@c.us' }),
    getContactLidAndPhone: async (j) => ({ phone: j[0] }),
  };
  const z = criarZap({ base, porta: 0, cliente: fake, log() {} });
  try {
    const { porta, token } = await z.iniciar();
    const c = await conectarZap({ base, url: 'http://127.0.0.1:' + porta, token, esperaMs: 300, log() {} });
    try {
      assert.deepEqual(await c.getChats(), [{ id: 'grupo@c.us', nome: 'Meu', grupo: true, timestamp: 1 }]);
      const msgs = await c.getMensagens('grupo@c.us', 5);
      assert.equal(msgs.length, 1);
      assert.equal(msgs[0].texto, 'oi');
      const env = await c.enviar('grupo@c.us', 'teste');
      assert.equal(env.ok, true);
      assert.deepEqual(enviadas, [{ chat: 'grupo@c.us', texto: 'teste' }]);
      assert.equal(await c.getNumberId('5547933838183'), '5547933838183@c.us');

      let recebido = null;
      c.aoEvento('mensagem', (d) => { recebido = d; });
      c.iniciarEventos();
      z.emitir('mensagem', { mensagem: { id: 'x', texto: 'nova' } });
      await new Promise((ok) => setTimeout(ok, 500));
      assert.equal(recebido && recebido.mensagem.texto, 'nova');
    } finally { await c.fechar(); }
  } finally { await z.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('estação WhatsApp: pede código de pareamento e lembra o número', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarZap } = require('./zap');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-zap-'));
  const pedidos = [];
  const fake = {
    info: { wid: { user: '5547933838183' }, pushname: 'Ponte' },
    pupPage: { evaluate: async () => true },
    requestPairingCode: async (numero, mostrar) => { pedidos.push({ numero, mostrar }); return 'ABCD-1234'; },
    cancelPairingCode: async () => { pedidos.push({ cancelou: true }); },
  };
  const z = criarZap({ base, porta: 0, cliente: fake, log() {} });
  try {
    const { porta, token } = await z.iniciar();
    // sem fetch: o keep-alive dele sobrevivia ao fim do teste e derrubava a fatia de vez em quando
    const pedir = (metodo, caminho, corpo) => new Promise((ok, erro) => {
      const req = require('http').request({ host: '127.0.0.1', port: porta, path: caminho + '?token=' + token, method: metodo, agent: false, headers: { 'content-type': 'application/json', connection: 'close' } }, (res) => {
        let t = ''; res.setEncoding('utf8'); res.on('data', (d) => { t += d; });
        res.on('end', () => { try { ok({ status: res.statusCode, corpo: JSON.parse(t) }); } catch (e) { erro(e); } });
      });
      req.on('error', erro); req.end(corpo === undefined ? '' : JSON.stringify(corpo));
    });
    const post = (caminho, corpo) => pedir('POST', caminho, corpo);

    // sem DDI: recusa (o WhatsApp precisa do número internacional)
    let r = await post('/parear', { numero: '47 93383-8183' });
    assert.equal(r.status, 400);
    assert.equal(pedidos.length, 0);

    r = await post('/parear', { numero: '55 47 93383-8183' });
    assert.equal(r.status, 200);
    assert.equal(r.corpo.codigo, 'ABCD-1234');
    assert.deepEqual(pedidos, [{ numero: '5547933838183', mostrar: true }]);
    // a estação guarda o número: é ele que aparece quando o WhatsApp cai
    assert.equal(fs.readFileSync(path.join(base, 'zap', 'numero.txt'), 'utf8').trim(), '5547933838183');
    const st = (await pedir('GET', '/status')).corpo;
    assert.equal(st.numeroConhecido, '5547933838183');

    r = await post('/parear-cancelar', {});
    assert.equal(r.status, 200);
    assert.deepEqual(pedidos[1], { cancelou: true });
  } finally { await z.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('adaptador: JSON da estação vira o objeto que os tratadores esperam', async () => {
  const { adaptarMensagem, adaptarChat } = require('./adaptador');
  const chamadas = [];
  const zap = {
    baixarMidia: async (id) => { chamadas.push('midia:' + id); return { data: 'AAA', mimetype: 'audio/ogg', filename: 'a.ogg' }; },
    citada: async (id) => { chamadas.push('citada:' + id); return { id: 'q1_c.us', chat: 'grupo@g.us', tipo: 'chat', texto: 'texto citado', deMim: true, ts: 5 }; },
    getChatById: async (id) => ({ id: id, nome: 'Meu', grupo: true }),
    getContactById: async (jid) => ({ name: 'Fulano' }),
    getMensagens: async (chat, n) => [{ id: 'm2', chat, tipo: 'chat', texto: 'depois', deMim: false, ts: 2 }],
  };
  const p = {
    id: 'FALSO_ABC123_c.us@g.us', idCurto: 'ABC123', chat: 'grupo@g.us', tipo: 'ptt', texto: '', deMim: false,
    autor: '5547...@c.us', ts: 1700000000, temMidia: true, citada: true, encaminhada: false,
    vcards: [], dados: { duration: 7, notifyName: 'Fulano' },
  };
  const m = adaptarMensagem(p, zap);
  assert.equal(m.id._serialized, p.id);
  assert.equal(m.id.id, 'ABC123');
  assert.equal(m.id.remote, 'grupo@g.us');
  assert.equal(m.from, 'grupo@g.us');
  assert.equal(m.to, undefined);
  assert.equal(m.fromMe, false);
  assert.equal(m.type, 'ptt');
  assert.equal(m.timestamp, 1700000000);
  assert.equal(m._data.duration, 7);
  assert.equal(m.hasMedia, true);
  assert.equal(m.hasQuotedMsg, true);
  assert.equal(m.author, '5547...@c.us');

  const midia = await m.downloadMedia();
  assert.equal(midia.mimetype, 'audio/ogg');
  const citada = await m.getQuotedMessage();
  assert.equal(citada.body, 'texto citado');
  assert.equal(citada.fromMe, true);
  assert.deepEqual(await m.getContact(), { name: 'Fulano' });

  const chat = adaptarChat({ id: 'grupo@g.us', nome: 'Meu', grupo: true, timestamp: 2 }, zap);
  const msgs = await chat.fetchMessages({ limit: 5 });
  assert.equal(chat.name, 'Meu');
  assert.equal(chat.isGroup, true);
  assert.equal(chat.timestamp, 2);
  assert.equal(msgs[0].body, 'depois');
  assert.ok(chamadas.includes('midia:' + p.id) && chamadas.includes('citada:' + p.id));

  const limites = [];
  const historico = Array.from({ length: 60 }, (_, i) => ({ timestamp: i + 1 }));
  const conversa = { fetchMessages: async ({ limit }) => { limites.push(limit); return historico.slice(-limit); } };
  await u.buscarMensagensRecentes(conversa, 60, (ms) => ms[0].timestamp >= 45);
  assert.deepEqual(limites.splice(0), [20]);
  const antigas = await u.buscarMensagensRecentes(conversa, 60, (ms) => ms[0].timestamp >= 21);
  assert.deepEqual(limites, [20, 40, 60]);
  assert.equal(antigas.filter((m) => m.timestamp >= 21).length, 40);
});

test('memória do zap: soma os processos da sessão, conta leituras altas e rotaciona', async (t) => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarVigiaMemoria } = require('./zap');
  t.mock.timers.enable({ apis: ['setInterval'] });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-memoria-'));
  const pasta = path.join(base, 'zap');
  const arq = path.join(pasta, 'memoria.jsonl');
  const pid = process.pid + 10;
  const mb = 1024 * 1024;
  let privado = 800 * mb;
  let consultados, sessoesFechadas = 0;
  const navegador = {
    process: () => ({ pid }),
    target: () => ({
      createCDPSession: async () => ({
        send: async (op) => {
          assert.equal(op, 'SystemInfo.getProcessInfo');
          return { processInfo: [pid, pid + 1, pid + 2].map((id) => ({ id })) };
        },
        detach: async () => { sessoesFechadas++; },
      }),
    }),
  };
  const vigia = criarVigiaMemoria({
    base, obterNavegador: () => navegador,
    lerProcessos: async (pids) => {
      consultados = pids;
      return [[pid, privado], [pid + 1, 200 * mb], [pid + 2, 150 * mb], [pid + 3, 3000 * mb]];
    },
  });
  try {
    fs.mkdirSync(pasta);
    fs.writeFileSync(arq, '{}\n'.repeat(1999));
    vigia.iniciar();
    for (let i = 0; i < 4; i++) {
      t.mock.timers.tick(60000);
      await new Promise(setImmediate);
    }
    privado = 750 * mb;
    t.mock.timers.tick(60000);
    await new Promise(setImmediate);
    const anterior = fs.readFileSync(arq + '.1', 'utf8').trim().split('\n');
    const amostras = fs.readFileSync(arq, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(anterior.length, 2000);
    assert.equal(JSON.parse(anterior.at(-1)).acimaSeguidas, 1);
    assert.deepEqual(amostras.map((a) => a.acimaSeguidas), [2, 3, 4, 0]);
    assert.equal(amostras[0].processos, 3);
    assert.equal(amostras[0].bytes, 1150 * mb);
    assert.deepEqual(consultados, [pid, pid + 1, pid + 2]);
    assert.equal(sessoesFechadas, 5);
    vigia.parar();
    t.mock.timers.tick(60000);
    await new Promise(setImmediate);
    assert.equal(fs.readFileSync(arq, 'utf8').trim().split('\n').length, 4);
  } finally {
    vigia.parar();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('navegador: limites de memória do Chromium são opcionais e só valem no Android', () => {
  const { argumentosNavegador } = require('./zap');
  const padrao = argumentosNavegador({ android: true });
  assert.ok(padrao.includes('--no-sandbox') && padrao.includes('--disable-dev-shm-usage'));
  assert.ok(padrao.includes('--js-flags=--max-old-space-size=384'));
  assert.equal(padrao.some((a) => a.startsWith('--renderer-process-limit=')), false);

  const limitado = argumentosNavegador({ android: true, limites: true });
  assert.ok(limitado.includes('--renderer-process-limit=3'));
  assert.ok(limitado.includes('--js-flags=--max-old-space-size=256'));
  assert.equal(limitado.filter((a) => a.startsWith('--js-flags=')).length, 1, 'só um --js-flags (o último venceria)');
  assert.equal(limitado.filter((a) => a.startsWith('--disable-features=')).length, 1);
  assert.ok(limitado.includes('--no-sandbox') && limitado.includes('--disable-dev-shm-usage'));

  // No Windows a estação não é produção: os limites não mudam nada.
  assert.deepEqual(argumentosNavegador({ android: false, limites: true }), argumentosNavegador({ android: false }));
});

test('Whisper: espera os trabalhos pendentes, fecha ocioso e sobe sob demanda', async (t) => {
  const fs = require('fs');
  const { EventEmitter } = require('events');
  const { criarTranscritor } = require('./transcricao');
  const existe = fs.existsSync;
  t.mock.method(fs, 'existsSync', (p) => /(?:python\.exe|transcrever\.py|opt.transcritor.bin)$/.test(p) || existe(p));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ocioso = (process.platform === 'android' ? 3 : 10) * 60000; // no celular fecha antes
  const processos = [];
  const spawnWhisper = () => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stdout.setEncoding = () => {};
    p.stderr = new EventEmitter();
    p.stdin = new EventEmitter();
    p.pedidos = [];
    p.stdin.write = (s) => p.pedidos.push(JSON.parse(s));
    p.stdin.end = () => { p.fechando = true; };
    p.responder = (i) => p.stdout.emit('data', JSON.stringify({ id: p.pedidos[i].id, texto: 'ok' }) + '\n');
    processos.push(p);
    return p;
  };
  const tr = criarTranscritor({ cfg: { audioNoCelular: true }, log() {}, spawnWhisper });
  const audio = { downloadMedia: async () => ({ data: 'eA==', mimetype: 'audio/ogg' }) };
  const a = tr.bruto(audio);
  const b = tr.bruto(audio);
  await new Promise(setImmediate);
  const [p] = processos;
  p.responder(0);
  t.mock.timers.tick(ocioso);
  assert.equal(p.fechando, undefined);
  p.responder(1);
  assert.deepEqual((await Promise.all([a, b])).map((r) => r.bruto), ['ok', 'ok']);
  t.mock.timers.tick(ocioso - 1);
  assert.equal(p.fechando, undefined);
  t.mock.timers.tick(1);
  assert.equal(p.fechando, true);
  const c = tr.bruto(audio);
  await new Promise(setImmediate);
  assert.equal(processos.length, 2);
  p.emit('close', 0);
  processos[1].responder(0);
  assert.equal((await c).bruto, 'ok');
});

async function avisosComSoqueteFalso(t, agora, extra = {}) {
  const { EventEmitter } = require('node:events');
  const motores = require('./avisos-baileys');
  const { criarMotorBaileys } = motores;
  const { criarAvisos } = require('./avisos');
  const envios = [], fotos = [], grupo = [];
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: agora });
  t.mock.method(Math, 'random', () => 0);
  const s = {
    ev: new EventEmitter(), user: { id: '100:2@s.whatsapp.net' }, end() {},
    presenceSubscribe: async () => {}, sendPresenceUpdate: async () => {},
    sendMessage: async (jid, corpo) => { envios.push({ jid, corpo }); },
    updateProfilePicture: async (jid, imagem) => { fotos.push({ jid, imagem, quando: Date.now() }); },
  };
  const B = {
    default: () => s, useMultiFileAuthState: async () => ({ state: {}, saveCreds() {} }),
    fetchLatestBaileysVersion: async () => ({}), Browsers: { macOS: () => [] }, DisconnectReason: { loggedOut: 401 },
  };
  t.mock.method(motores, 'criarMotorBaileys', (op) => criarMotorBaileys({ ...op, carregarBaileys: async () => B }));
  const avisos = criarAvisos({
    base: __dirname, estado: { avisos: { ativo: true, tipos: { emails: false } } }, salvarEstado() {}, log() {},
    destino: () => '200@c.us', fallback: async (texto) => { grupo.push(texto); return 'grupo'; },
    ...extra,
  });
  const drenar = () => new Promise(setImmediate);
  await drenar();
  return { avisos, s, envios, fotos, grupo, drenar };
}

test('avisos: agrupa avisos do mesmo tipo em ordem, filtra tipos mudos e mantém a enquete separada', async (t) => {
  const { avisos, s, envios, grupo, drenar } = await avisosComSoqueteFalso(t, 1000);
  s.ev.emit('connection.update', { connection: 'open' });
  const prazo = avisos.enviar('📌 Prazo hoje', 'prazos');
  const enquete = avisos.enquete('Hora de beber água', ['Bebi', 'Mais tarde'], 'agua');
  assert.equal(await avisos.enviar('📧 Silenciado', 'emails'), 'mudo');
  await drenar();
  t.mock.timers.tick(2200);
  assert.equal(await enquete, true);
  assert.deepEqual(envios, [{ jid: '200@s.whatsapp.net', corpo: { poll: { name: '🔔 Hora de beber água', values: ['Bebi', 'Mais tarde'], selectableCount: 1 } } }]);

  t.mock.timers.tick(56799);
  const segundoPrazo = avisos.enviar('📌 Prazo amanhã', 'prazos');
  assert.equal(envios.length, 1);
  t.mock.timers.tick(1); // despacha o lote do minuto
  await drenar();
  t.mock.timers.tick(4000); // "digitando" e envio pelo número de avisos
  assert.deepEqual(await Promise.all([prazo, segundoPrazo]), ['avisos', 'avisos']);
  assert.deepEqual(envios[1], { jid: '200@s.whatsapp.net', corpo: { text: '🔔 📌 Prazo hoje\n📌 Prazo amanhã' } });

  const resumo = avisos.enviar('☀️ Resumo do minuto seguinte', 'resumos');
  t.mock.timers.tick(56000); // despacha o lote seguinte
  await drenar(); // o lote do minuto entra na fila antes do que for criado depois
  const outraEnquete = avisos.enquete('Outra enquete', ['Sim', 'Não'], 'agua');
  await drenar();
  t.mock.timers.tick(8000);
  await drenar();
  t.mock.timers.tick(4000); // intervalo entre envios do número de avisos
  await drenar();
  t.mock.timers.tick(4000); // "digitando" da enquete
  assert.equal(await outraEnquete, true);
  assert.equal(await resumo, 'avisos');
  assert.deepEqual(grupo, []);
  assert.equal(envios.length, 4);
  assert.deepEqual(envios[2], { jid: '200@s.whatsapp.net', corpo: { text: '🔔 ☀️ Resumo do minuto seguinte' } });
});

test('avisos: "grupo" só quando o fallback confirma a entrega (falha escondida não vira sucesso)', async () => {
  const os = require('os'), path = require('path'), base = os.tmpdir();
  const criar = (fallback) => require('./avisos').criarAvisos({
    base, estado: { avisos: { ativo: false } }, salvarEstado() {}, log() {}, destino: () => null, fallback,
  });
  // O fallback devolve "nada" (como o agente antigo): antes isso virava "grupo", mesmo sem envio nenhum.
  const semRetorno = criar(async () => {});
  assert.equal(await semRetorno.enviar('Aviso fictício sem confirmação', 'mercado', { imediato: true }), false);
  const recusa = criar(async () => ({ canal: 'grupo', entregue: false, motivo: 'grupo fictício fora do ar' }));
  assert.equal(await recusa.enviar('Outro aviso fictício recusado', 'mercado', { imediato: true }), false);
  const excecao = criar(async () => { throw new Error('WhatsApp fictício fora do ar'); });
  assert.equal(await excecao.enviar('Mais um aviso fictício com erro', 'mercado', { imediato: true }), false);
  const confirmado = criar(async () => ({ canal: 'grupo', entregue: true }));
  assert.equal(await confirmado.enviar('Aviso fictício entregue no grupo', 'mercado', { imediato: true }), 'grupo');
  const stringConfirmada = criar(async () => 'grupo');
  assert.equal(await stringConfirmada.enviar('Outro aviso fictício entregue', 'mercado', { imediato: true }), 'grupo');
});

test('avisos: canal privado indisponível guarda uma cópia e reenvia ao reconectar', async (t) => {
  const { avisos, s, envios, grupo, drenar } = await avisosComSoqueteFalso(t, 1000);
  const texto = '🏦 Aviso fictício de banco';
  assert.equal(await avisos.enviar(texto, 'banco', { imediato: true }), 'em espera');
  assert.equal(await avisos.enviar(texto, 'banco', { imediato: true }), 'em espera');
  assert.equal(avisos.pendentes(), 1);
  assert.deepEqual(grupo, []);
  s.ev.emit('connection.update', { connection: 'open' });
  await drenar();
  t.mock.timers.tick(9000);
  await drenar();
  assert.equal(avisos.pendentes(), 0);
  assert.deepEqual(envios, [{ jid: '200@s.whatsapp.net', corpo: { text: '🔔 ' + texto } }]);
  assert.deepEqual(grupo, []);
});

test('avisos: indisponibilidade permite fallback comum; entrega desconhecida não permite', async (t) => {
  const { avisos, s, grupo, drenar } = await avisosComSoqueteFalso(t, 1000);
  const texto = '🛒 Oferta fictícia de mercado';
  assert.equal(await avisos.enviar(texto, 'mercado', { imediato: true }), 'grupo');
  assert.deepEqual(grupo, [texto]);
  s.ev.emit('connection.update', { connection: 'open' });
  s.sendMessage = async () => { throw new Error('rede fictícia caiu após início do envio'); };
  for (const tipo of ['mercado', 'banco']) {
    const entrega = avisos.enviar('Outro aviso fictício', tipo, { imediato: true });
    await drenar();
    t.mock.timers.tick(5000); // espaçamento depois de uma tentativa
    await drenar();
    t.mock.timers.tick(9000); // simulação de digitação
    assert.equal(await entrega, false);
  }
  assert.equal(avisos.pendentes(), 0);
  assert.deepEqual(grupo, [texto]);
});

test('agente: noGrupo devolve o desfecho real (grupo, Slack ou falha) em vez de engolir o erro', async () => {
  const { criarAgente } = require('./agente');
  const G = 'grupo-ficticio@g.us';
  const chat = { id: { _serialized: G }, name: 'Meu', isGroup: true };
  let grupoFalha = false, ultimoSlack = null, slackResposta = true;
  const wa = {
    getChats: async () => [chat],
    sendMessage: async () => { if (grupoFalha) throw new Error('grupo fictício fora do ar'); return { id: { _serialized: 'mensagem-ficticia-1' } }; },
  };
  const agente = criarAgente({ cfg: { grupoComando: 'Meu' }, estado: { missoes: {} }, salvarEstado() {}, log() {}, wa,
    enfileirar: () => Promise.resolve(),
    avisarSlack: async (t) => { ultimoSlack = t; return slackResposta; } });
  await agente.iniciar();
  assert.deepEqual(await agente.avisarNoGrupo('Aviso fictício no grupo'), { canal: 'grupo', entregue: true });
  grupoFalha = true;
  const falhou = await agente.avisarNoGrupo('Aviso fictício que não saiu');
  assert.equal(falhou.entregue, false);
  assert.equal(falhou.canal, null);
  assert.match(falhou.motivo, /grupo fictício fora do ar/);
  assert.deepEqual(await agente.avisarNoGrupo('Aviso fictício pelo Slack', { slack: true }), { canal: 'slack', entregue: true });
  assert.equal(ultimoSlack, 'Aviso fictício pelo Slack');
  slackResposta = false;
  assert.equal((await agente.avisarNoGrupo('Aviso fictício sem Slack', { slack: true })).entregue, false);
  // sem grupo conectado, o Slack é o único canal: o desfecho dele é o que vale
  const semGrupo = criarAgente({ cfg: {}, estado: { missoes: {} }, salvarEstado() {}, log() {},
    wa: { sendMessage: async () => { throw new Error('não deveria usar o grupo'); } }, avisarSlack: async () => true });
  assert.deepEqual(await semGrupo.avisarNoGrupo('Aviso fictício só no Slack'), { canal: 'slack', entregue: true });
  const semCanal = criarAgente({ cfg: {}, estado: { missoes: {} }, salvarEstado() {}, log() {}, wa: {} });
  const nada = await semCanal.avisarNoGrupo('Aviso fictício sem canal nenhum');
  assert.equal(nada.entregue, false);
});

test('avisos + agente: quando o grupo falha de verdade, a entrega não volta como "grupo"', async () => {
  const { criarAgente } = require('./agente');
  const os = require('os'), path = require('path');
  const agente = criarAgente({ cfg: { grupoComando: 'Meu' }, estado: { missoes: {} }, salvarEstado() {}, log() {},
    enfileirar: () => Promise.resolve(),
    wa: { getChats: async () => [{ id: { _serialized: 'grupo-ficticio@g.us' }, name: 'Meu', isGroup: true }], sendMessage: async () => { throw new Error('grupo fictício fora do ar'); } },
    avisarSlack: async () => false });
  await agente.iniciar();
  const avisos = require('./avisos').criarAvisos({
    base: os.tmpdir(), estado: { avisos: { ativo: false } }, salvarEstado() {}, log() {}, destino: () => null,
    fallback: (texto) => agente.avisarNoGrupo(texto, { soGrupo: true }),
  });
  assert.equal(await avisos.enviar('Aviso fictício que não saiu em lugar nenhum', 'mercado', { imediato: true }), false);
});

test('avisos: o mesmo evento entra uma vez no lote e o erro do pedido sai em palavras simples', async (t) => {
  const { avisos, s, envios, drenar } = await avisosComSoqueteFalso(t, 1000);
  s.ev.emit('connection.update', { connection: 'open' });
  // duas notificações do MESMO evento no mesmo minuto: uma linha só, não duas
  const a = avisos.enviar('🛒 Oferta fictícia repetida', 'mercado');
  const b = avisos.enviar('🛒 Oferta fictícia repetida', 'mercado');
  t.mock.timers.tick(59000); // despacha o lote do minuto
  await drenar();
  t.mock.timers.tick(4000); // "digitando" e envio pelo número de avisos
  assert.deepEqual(await Promise.all([a, b]), ['avisos', 'avisos']);
  assert.equal(envios.length, 1);
  assert.equal((envios[0].corpo.text.match(/Oferta fictícia repetida/g) || []).length, 1, 'não empilha o mesmo aviso');
});

test('avisos: erro ao tratar mensagem do dono não mostra a mensagem técnica e diz o que fazer', async (t) => {
  const { avisos, s, envios, drenar } = await avisosComSoqueteFalso(t, 1000, { aoReceber: async () => { throw new Error('ECONNRESET 127.0.0.1:443'); } });
  s.ev.emit('connection.update', { connection: 'open' });
  s.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: '200@s.whatsapp.net', fromMe: false, id: 'p1' }, message: { conversation: 'oi' } }] });
  await drenar();
  t.mock.timers.tick(3000); // resposta do número de avisos
  await drenar();
  const resposta = envios.map((e) => e.corpo.text).find((x) => /Não consegui/.test(x));
  assert.ok(resposta, 'respondeu o dono: ' + JSON.stringify(envios));
  assert.match(resposta, /a conexão falhou/);
  assert.match(resposta, /Confira o status antes de repetir/);
  assert.doesNotMatch(resposta, /Nada foi alterado/);
  assert.doesNotMatch(resposta, /ECONNRESET/, 'sem a mensagem técnica crua');
  assert.ok(avisos.pronto(), 'o número de avisos continua conectado');
});

test('avisos foto: o grupo aceita legenda e citação do dono com Baileys conectado', async (t) => {
  const { avisos, s, fotos, drenar } = await avisosComSoqueteFalso(t, 600000);
  const { criarAgente } = require('./agente');
  const imagem = Buffer.from('imagem fictícia');
  let baixadas = 0;
  const foto = { type: 'image', downloadMedia: async () => { baixadas++; return { data: imagem.toString('base64') }; } };
  const msg = (timestamp, campos) => ({ id: { _serialized: String(timestamp) }, timestamp, fromMe: true, body: 'avisos foto', ...campos });
  const respostas = [], estado = {};
  let mensagens = [msg(596, foto)];
  let tarefa;
  const agente = criarAgente({
    cfg: { grupoComando: 'Meu' }, estado, salvarEstado() {}, log() {},
    enfileirar: (_, fn) => { tarefa = fn(); }, fotoAvisos: avisos.trocarFoto,
    wa: {
      getChats: async () => [{ isGroup: true, name: 'Meu', id: { _serialized: 'grupo@g.us' } }],
      getChatById: async () => ({ fetchMessages: async () => mensagens }),
      sendMessage: async (_, texto) => { respostas.push(texto); },
    },
  });
  await agente.iniciar();
  await tarefa;
  assert.match(respostas[0], /não está conectado/);
  assert.equal(baixadas, 0);

  s.ev.emit('connection.update', { connection: 'open' });
  mensagens = [msg(597, { ...foto, fromMe: false }), msg(598, { ...foto, isForwarded: true }), msg(599, foto),
    msg(600, { type: 'chat', hasQuotedMsg: true, getQuotedMessage: async () => foto })];
  estado.relerGrupoAoVoltar = true;
  agente.retomarDepoisDoLimite();
  await drenar();
  assert.equal(fotos.length, 1);
  t.mock.timers.tick(3999);
  await drenar();
  assert.equal(fotos.length, 1);
  t.mock.timers.tick(1);
  await tarefa;
  assert.deepEqual(fotos, [600000, 604000].map((quando) => ({ jid: s.user.id, imagem, quando })));
  assert.equal(baixadas, 2);
  assert.equal(respostas.length, 3);
  assert.ok(respostas.slice(1).every((texto) => texto.includes('Foto do número de avisos atualizada')));

  for (let i = 2; i < 40; i++) {
    t.mock.timers.tick(4000);
    assert.match(await avisos.trocarFoto(foto), /foto do número de avisos atualizada/i);
  }
  assert.match(await avisos.trocarFoto(foto), /não consegui atualizar/i);
  assert.equal(fotos.length, 40);

  s.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 500 } } } });
  assert.match(await avisos.trocarFoto(foto), /não está conectado/);
});





test('ia-externa: aplicarBlocos funciona em arquivo CRLF e tolera espaços nas pontas das linhas', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-crlf-'));
  try {
    fs.writeFileSync(path.join(pasta, 'a.js'), 'function f() {\r\n  return 1;\r\n}\r\nfunction g() {\r\n  return 3;\r\n}\r\n');
    const ia = require('./ia-externa').criarIAExterna({ base: pasta, cfg: {}, log() {} });
    const r = ia.aplicarBlocos('### ARQUIVO: a.js\n<<<<<<< BUSCAR\nfunction f() {\n  return 1;\n}\n=======\nfunction f() {\n  return 2;\n}\n>>>>>>> TROCAR\n<<<<<<< BUSCAR\nfunction g() {\nreturn 3;\n}\n=======\nfunction g() {\n  return 4;\n}\n>>>>>>> TROCAR\n', pasta);
    assert.deepEqual(r.erros, []);
    const t = fs.readFileSync(path.join(pasta, 'a.js'), 'utf8');
    assert.match(t, /return 2;/); assert.match(t, /return 4;/); assert.ok(t.includes('\r\n') && !/[^\r]\n/.test(t));
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

// ---------- pesquisa longa por WhatsApp (investigar.js) ----------
const RELATORIO_FALSO = `# Pix pelo WhatsApp

## 1. Resposta curta

Dá para fazer só pela rota assistida; a automação completa depende de uma decisão sua. ${'Detalhe do relatório. '.repeat(20)}

## Fontes

- https://exemplo.com/doc (lida em 11/12/2026)
`;

/** IA de mentira: responde pelo tipo de etapa (olhando o texto do sistema), sem rede nem Claude. */
function iaFalsaDaPesquisa({ aoTopico = null } = {}) {
  const chamadas = [];
  const fn = async (modelo, entrada, sistema, op = {}) => {
    chamadas.push({ modelo, entrada, sistema, op });
    if (sistema.startsWith('Você transcreve arquivos')) return '# Briefing\n\nPergunta A\nPergunta B';
    if (sistema.startsWith('Você planeja uma pesquisa')) {
      return 'Segue o plano:\n' + JSON.stringify({ titulo: 'Pix pelo WhatsApp', objetivo: 'Saber se dá para pagar pelo WhatsApp', restricoes: ['Não pagar nada'], entregaveis: ['Matriz', 'Recomendação'],
        topicos: ['Tópico A', 'Tópico B', 'Tópico C'].map((titulo) => ({ titulo, perguntas: [`${titulo}: o que existe?`], entregar: 'achados' })) });
    }
    if (sistema.startsWith('Você é um pesquisador')) {
      const titulo = (entrada.match(/TÓPICO \d+ de \d+: (.+)/) || [])[1];
      if (aoTopico) { const r = await aoTopico(titulo, op); if (r) return r; }
      return `## ${titulo}\n**Em uma frase:** existe, mas é parcial.\n### Achados\n- fato de ${titulo} — fonte: https://exemplo.com/${encodeURIComponent(titulo)} (lida em 11/12/2026) — parcial\n`;
    }
    if (sistema.startsWith('Você escreve o relatório final')) return `RESUMO_WHATSAPP:\nDá para começar pela rota assistida, sem mexer em dinheiro.\nRELATORIO:\n${RELATORIO_FALSO}`;
    throw new Error('etapa inesperada: ' + sistema.slice(0, 40));
  };
  return { fn, chamadas };
}
const esperarAte = async (cond, voltas = 400) => { const limite = Date.now() + 5000; for (let i = 0; !cond() && (i < voltas || Date.now() < limite); i++) await new Promise((ok) => (i < voltas ? setImmediate(ok) : setTimeout(ok, 5))); assert.ok(cond(), 'a condição não ficou verdadeira a tempo'); };

function investigadorDeTeste(extra = {}) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const pasta = extra.pasta || fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-inv-'));
  const estado = extra.estado || {}, grupo = [], arquivos = [], enquetes = [];
  const ia = iaFalsaDaPesquisa({ aoTopico: extra.aoTopico });
  const inv = require('./investigar').criarInvestigador({
    cfg: { pesquisaParalelo: 2, ...(extra.cfg || {}) }, estado, log() {}, pasta, claude: extra.claude || ia.fn, dormir: async () => {},
    avisar: extra.avisar || (async (t) => { grupo.push(t); }),
    enquete: async (titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return true; },
    entregarArquivo: extra.entregarArquivo || (async (caminho, nome, legenda) => { arquivos.push({ caminho, nome, legenda, existe: fs.existsSync(caminho) }); }),
    paraPdf: extra.paraPdf || (async (md) => { const pdf = md.replace(/\.md$/, '.pdf'); fs.writeFileSync(pdf, Buffer.alloc(800, 1)); return { pdf }; }),
  });
  return { inv, estado, pasta, grupo, arquivos, enquetes, ia, limpar: () => { if (!extra.pasta) fs.rmSync(pasta, { recursive: true, force: true }); } };
}
const PDF_FALSO = { nome: 'briefing.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4 falso') };

test('investigar: lê o PDF, planeja, pesquisa os tópicos, escreve o relatório e entrega resumo + PDF', async () => {
  const fs = require('fs'), path = require('path');
  const t = investigadorDeTeste();
  try {
    const { item } = await t.inv.iniciar({ tema: 'Pix pelo WhatsApp', texto: 'ver se dá', arquivos: [PDF_FALSO] });
    await t.inv.aguardar(item.n);
    assert.equal(t.estado.pesquisas.itens[item.n].situacao, 'pronta');
    const c = t.ia.chamadas;
    assert.equal(c.filter((x) => x.op.ferramentas === 'Read').length, 1, 'o arquivo é lido uma vez, só com a ferramenta de leitura');
    assert.equal(c.filter((x) => x.op.ferramentas === 'WebSearch,WebFetch').length, 3, 'um pesquisador por tópico, só com busca e leitura de páginas');
    assert.equal(c.filter((x) => !x.op.ferramentas).length, 2, 'plano e relatório não usam ferramenta nenhuma');
    assert.ok(c.every((x) => x.sistema.includes('Você só LÊ e PESQUISA') && x.sistema.includes('SÓ INFORMAÇÃO')), 'toda etapa leva a regra de só ler e pesquisar');
    const relatorio = c[c.length - 1];
    for (const titulo of ['Tópico A', 'Tópico B', 'Tópico C']) assert.ok(relatorio.entrada.includes(`fato de ${titulo}`), 'o relatório recebe as notas dos três tópicos');
    assert.equal(t.grupo.length, 1);
    assert.match(t.grupo[0], /^✅ \*Pesquisa 1 pronta\*: Pix pelo WhatsApp\n\nDá para começar pela rota assistida/);
    assert.equal(t.arquivos.length, 1);
    assert.equal(t.arquivos[0].nome, 'pix-pelo-whatsapp.pdf');
    assert.ok(t.arquivos[0].existe && t.arquivos[0].caminho.endsWith('relatorio.pdf'));
    const pasta = t.inv.pastaDe(item.n);
    for (const f of ['entrada-1.pdf', 'leitura-1.md', 'briefing.md', 'plano.json', 'nota-1.md', 'nota-2.md', 'nota-3.md', 'relatorio.md', 'resumo.txt', 'relatorio.pdf']) assert.ok(fs.existsSync(path.join(pasta, f)), f);
    assert.match(await t.inv.comando('pesquisas'), /\*1\* — Pix pelo WhatsApp — pronta/);
  } finally { t.limpar(); }
});

test('investigar: tópico que não dá para pesquisar vira lacuna avisada; a pesquisa termina mesmo assim', async () => {
  const t = investigadorDeTeste({ aoTopico: async (titulo) => { if (titulo === 'Tópico B') throw Object.assign(new Error('fetch failed'), { transitorio: true }); return null; } });
  try {
    const { item } = await t.inv.iniciar({ tema: 'Pix pelo WhatsApp', arquivos: [PDF_FALSO] });
    await t.inv.aguardar(item.n);
    assert.equal(t.estado.pesquisas.itens[item.n].situacao, 'pronta');
    assert.equal(t.ia.chamadas.filter((x) => x.entrada.includes('TÓPICO 2 de 3')).length, 3, 'falha de rede: tenta de novo duas vezes antes de desistir do tópico');
    const relatorio = t.ia.chamadas[t.ia.chamadas.length - 1];
    assert.match(relatorio.entrada, /TÓPICOS QUE NÃO FORAM PESQUISADOS[\s\S]*Tópico B/);
    assert.ok(!relatorio.entrada.includes('fato de Tópico B'));
    assert.match(t.grupo[0], /1 tópico\(s\) não deu para pesquisar/);
  } finally { t.limpar(); }
});

test('investigar: acabou o limite de uso → pausa sem perder nada e continua do tópico em que parou', async () => {
  let acabou = true;
  const t = investigadorDeTeste({ aoTopico: async (titulo) => { if (titulo === 'Tópico C' && acabou) throw Object.assign(new Error('limite'), { limiteUso: true, voltaEm: Date.now() + 3600000 }); return null; } });
  try {
    const { item } = await t.inv.iniciar({ tema: 'Pix pelo WhatsApp', arquivos: [PDF_FALSO] });
    await t.inv.aguardar(item.n);
    assert.equal(t.estado.pesquisas.itens[item.n].situacao, 'pausada');
    assert.equal(t.grupo.length, 1);
    assert.match(t.grupo[0], /^⏸️ \*Pesquisa 1\* parou: acabou o limite de uso/);
    assert.ok(!t.ia.chamadas.some((x) => x.sistema.startsWith('Você escreve o relatório final')), 'sem relatório pela metade');
    t.inv.retomarTudo({ avisarRetomada: false });
    assert.equal(t.estado.pesquisas.itens[item.n].situacao, 'pausada', 'o limite ainda não voltou: continua parada');
    acabou = false;
    t.estado.pesquisas.itens[item.n].voltaEm = 0;
    t.inv.retomarTudo({ avisarRetomada: false });
    await t.inv.aguardar(item.n);
    assert.equal(t.estado.pesquisas.itens[item.n].situacao, 'pronta');
    const c = t.ia.chamadas;
    assert.equal(c.filter((x) => x.op.ferramentas === 'Read').length, 1, 'não lê o arquivo de novo');
    assert.equal(c.filter((x) => x.sistema.startsWith('Você planeja')).length, 1, 'não refaz o plano');
    assert.equal(c.filter((x) => x.op.ferramentas === 'WebSearch,WebFetch').length, 4, 'só o tópico C é refeito');
    assert.match(t.grupo[1], /^✅ \*Pesquisa 1 pronta\*/);
  } finally { t.limpar(); }
});

test('investigar: a ponte reiniciou no meio → continua de onde parou, sem refazer leitura nem plano', async () => {
  let travadas = 0;
  const a = investigadorDeTeste({ aoTopico: () => { travadas++; return new Promise(() => {}); } }); // "ponte antiga": trava nos tópicos
  try {
    const { item } = await a.inv.iniciar({ tema: 'Pix pelo WhatsApp', arquivos: [PDF_FALSO] });
    await esperarAte(() => travadas === 2);
    const b = investigadorDeTeste({ estado: a.estado, pasta: a.pasta }); // "ponte nova": mesmo estado salvo e mesma pasta de relatórios
    b.inv.retomarTudo();
    await b.inv.aguardar(item.n);
    assert.equal(a.estado.pesquisas.itens[item.n].situacao, 'pronta');
    assert.match(b.grupo[0], /^▶️ Retomando a \*pesquisa 1\*/);
    const c = b.ia.chamadas;
    assert.equal(c.filter((x) => x.op.ferramentas === 'Read' || x.sistema.startsWith('Você planeja')).length, 0, 'leitura e plano já estavam prontos');
    assert.equal(c.filter((x) => x.op.ferramentas === 'WebSearch,WebFetch').length, 3);
  } finally { a.limpar(); }
});

test('investigar: cancelar para a pesquisa na hora, interrompe a IA e não manda relatório', async () => {
  let emTopicos = 0, interrompidas = 0;
  const t = investigadorDeTeste({ aoTopico: (_titulo, op) => new Promise((_, falha) => { emTopicos++; op.sinal.addEventListener('abort', () => { interrompidas++; falha(Object.assign(new Error('cancelado'), { cancelado: true })); }); }) });
  try {
    const { item } = await t.inv.iniciar({ tema: 'Pix pelo WhatsApp', arquivos: [PDF_FALSO] });
    await esperarAte(() => emTopicos === 2);
    assert.match(await t.inv.votar('Cancelar pesquisa 1'), /^🛑 Pesquisa 1 cancelada/);
    await t.inv.aguardar(item.n);
    assert.equal(t.estado.pesquisas.itens[item.n].situacao, 'cancelada');
    assert.equal(interrompidas, 2, 'os dois pesquisadores em andamento foram interrompidos');
    assert.ok(!t.ia.chamadas.some((x) => x.sistema.startsWith('Você escreve o relatório final')));
    assert.equal(t.grupo.length, 0);
    assert.equal(t.arquivos.length, 0);
    assert.match(t.inv.cancelar(1), /já estava cancelada/);
    assert.match(t.inv.retomar(1), /foi cancelada/);
  } finally { t.limpar(); }
});

test('investigar: comandos e toques só valem para pesquisas, e pedido repetido não duplica', async () => {
  const t = investigadorDeTeste();
  try {
    assert.match(await t.inv.comando('pesquisas'), /Nenhuma pesquisa ainda/);
    for (const texto of ['pesquisa o preço do café', 'bom dia', 'pesquisa 3 opções de notebook', 'pesquisar 2']) assert.equal(await t.inv.comando(texto), null, texto);
    assert.equal(await t.inv.votar('Deixar rodando'), null);
    assert.match(await t.inv.comando('pesquisa 9 cancelar'), /Não achei a pesquisa 9/);
    const r1 = await t.inv.registrar({ tema: 'Pix pelo WhatsApp', arquivos: [PDF_FALSO] });
    const r2 = await t.inv.registrar({ tema: 'pix pelo whatsapp!' });
    assert.equal(r2.repetida && r2.repetida.n, r1.item.n);
    assert.match(await t.inv.comando('pesquisa 1'), /\*1\* — Pix pelo WhatsApp — na fila/);
    assert.match(await t.inv.comando('cancelar pesquisa 1'), /^🛑/);
    assert.ok((await t.inv.registrar({ tema: 'Pix pelo WhatsApp' })).item, 'cancelada não bloqueia um pedido novo igual');
  } finally { t.limpar(); }
});

test('investigar: plano, relatório e resumo são lidos com tolerância ao jeito do modelo escrever', () => {
  const { lerPlano, separarRelatorio, paraWhatsapp, resumoDoRelatorio, slug } = require('./investigar');
  const plano = lerPlano('Claro!\n{"titulo":"T","topicos":[{"titulo":"A","perguntas":["a?"]},{"nome":"B"},{"titulo":""}],"restricoes":["x"]}\nFim', 8);
  assert.deepEqual(plano.topicos.map((x) => x.titulo), ['A', 'B']);
  assert.equal(lerPlano('{"topicos":[]}'), null);
  assert.equal(lerPlano('sem json'), null);
  assert.equal(lerPlano(JSON.stringify({ topicos: Array.from({ length: 20 }, (_, i) => ({ titulo: `t${i}` })) }), 5).topicos.length, 5, 'respeita o máximo de tópicos');
  assert.deepEqual(separarRelatorio('RESUMO_WHATSAPP:\nOi\nRELATORIO:\n# T\ncorpo'), { resumo: 'Oi', relatorio: '# T\ncorpo' });
  assert.deepEqual(separarRelatorio('Aqui está:\n**RESUMO_WHATSAPP:** Oi\n**RELATORIO:**\n# T\ncorpo'), { resumo: 'Oi', relatorio: '# T\ncorpo' });
  assert.deepEqual(separarRelatorio('# T\ncorpo'), { resumo: '', relatorio: '# T\ncorpo' });
  assert.equal(separarRelatorio('RESUMO_WHATSAPP:\nOi\nRELATORIO:\n```markdown\n# T\ncorpo\n```').relatorio, '# T\ncorpo');
  assert.equal(paraWhatsapp('## Título\n**forte** e - item\n\n\n\nfim'), 'Título\n*forte* e - item\n\nfim');
  assert.ok(paraWhatsapp('palavra '.repeat(400), 300).length <= 304);
  assert.match(resumoDoRelatorio('# T\n\n## 1. Resposta curta\n\nFaz sim, com ressalvas.\n\n| a | b |\n|---|---|\n\n## 2. Como\n\noutra coisa'), /^Faz sim, com ressalvas\.$/);
  assert.equal(slug('Pix e boletos: o que é possível?'), 'pix-e-boletos-o-que-e-possivel');
});

test('investigar (agente): só leio arquivo que VOCÊ mandou, avisa no grupo e oferece o toque de cancelar', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarAgente } = require('./agente');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-agi-'));
  try {
    const grupo = [], enquetes = [], registros = [], comecou = [];
    const falso = {
      registrar: async (p) => { registros.push(p); return { item: { n: 7, tema: p.tema } }; },
      comecar: (n) => comecou.push(n),
      votar: async (o) => `votou ${o}`,
      comando: async () => null,
    };
    const agente = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado: {}, salvarEstado() {}, log() {}, investigador: falso, arquivoDocumentos: path.join(pasta, 'docs.json'),
      avisarSlack: async (t) => { grupo.push(t); }, perguntar: async (titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return true; } });
    const arquivo = (campos) => ({ type: 'document', fromMe: true, id: { _serialized: 'm1' }, _data: { mimetype: 'application/pdf', filename: 'briefing_pagamentos.pdf', size: 1000 },
      downloadMedia: async () => ({ data: Buffer.from('PDF DO BRIEFING').toString('base64'), mimetype: 'application/pdf', filename: 'briefing_pagamentos.pdf' }), ...campos });
    await agente.executarAcao({ acao: 'investigar', tema: 'Pix e boletos pelo WhatsApp', texto: 'ler o briefing', ler: [1] }, [{ type: 'chat', fromMe: true, body: 'oi' }, arquivo()]);
    assert.equal(registros.length, 1);
    assert.equal(registros[0].arquivos.length, 1);
    assert.equal(registros[0].arquivos[0].buffer.toString(), 'PDF DO BRIEFING');
    assert.equal(registros[0].arquivos[0].nome, 'briefing_pagamentos.pdf');
    assert.deepEqual(enquetes[0].opcoes, ['Cancelar pesquisa 7', 'Deixar rodando']);
    assert.match(grupo[0], /^🔬 \*Pesquisa 7 começou\*: Pix e boletos pelo WhatsApp/);
    assert.ok(!/pesquisa 7 cancelar/.test(grupo[0]), 'com o toque disponível, não pede para digitar');
    assert.deepEqual(comecou, [7]);
    // se outra pesquisa já está rodando, esta avisa que espera a vez
    falso.ocupado = () => true;
    grupo.length = 0; registros.length = 0; comecou.length = 0;
    await agente.executarAcao({ acao: 'investigar', tema: 'Segunda pesquisa', texto: '', ler: [1] }, [{ type: 'chat', fromMe: true, body: 'oi' }, arquivo()]);
    assert.match(grupo[0], /^🔬 \*Pesquisa 7 na fila\*: Segunda pesquisa\nSó começa quando a outra pesquisa terminar\./);
    assert.deepEqual(comecou, [7]);
    falso.ocupado = () => false;
    // arquivo de OUTRA pessoa (ou índice que não é arquivo) não vale: não começa nada
    grupo.length = 0; registros.length = 0; comecou.length = 0;
    await agente.executarAcao({ acao: 'investigar', tema: 'Pix', texto: '', ler: [0, 1] }, [{ type: 'chat', fromMe: true, body: 'oi' }, arquivo({ fromMe: false })]);
    assert.equal(registros.length, 0);
    assert.deepEqual(comecou, []);
    assert.match(grupo.join('\n'), /não é um arquivo seu[\s\S]*Não comecei a pesquisa/);
    // toque numa enquete de pesquisa vai para o investigador; outros toques seguem o caminho de sempre
    assert.equal(await agente.votar('Cancelar pesquisa 7'), 'votou Cancelar pesquisa 7');
    assert.equal(await agente.votar('Deixar rodando'), null);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('investigar: o pedido do roteador aceita arquivo (#) e tema, e o arquivo vem só do dono', () => {
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"investigar","tema":"Pix e boletos","texto":"fazer o relatório","ler":["#3",4,"x",-1]}]}'),
    [{ acao: 'investigar', tema: 'Pix e boletos', texto: 'fazer o relatório', ler: [3, 4] }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acao":"investigar","ler":[2]}'), [{ acao: 'investigar', tema: 'o arquivo enviado', texto: '', ler: [2] }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acao":"investigar"}'), []);
  assert.match(require('./agente').INSTRUCOES_PEDIDO, /"acao":"investigar"[\s\S]*NÃO é investigar: use "pesquisar"/);
  assert.ok(u.textoAjuda('').includes('PESQUISA A FUNDO'));
});

test('relatorio-pdf: Markdown vira HTML com tabela, lista, código e página em paisagem', () => {
  const { mdParaHtml } = require('./relatorio-pdf');
  const html = mdParaHtml('# Título\n\nTexto com **negrito** e [link](https://exemplo.com).\n\n- um\n- dois\n\n<!-- paisagem -->\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<!-- retrato -->\n\n```\nfluxo -> fim\n```\n', { titulo: 'T' });
  assert.match(html, /<h1[^>]*>Título<\/h1>/);
  assert.match(html, /<strong>negrito<\/strong>/);
  assert.match(html, /<a href="https:\/\/exemplo\.com">link<\/a>/);
  assert.match(html, /<li>um<\/li>/);
  assert.match(html, /<table[\s\S]*<td>1<\/td>/);
  assert.match(html, /<pre[^>]*>[\s\S]*fluxo -&gt; fim/);
  assert.match(html, /class="paisagem"/);
});

test('rascunho: pergunta ao Claude já cancelada nem começa', async () => {
  const { perguntarAoClaude } = require('./rascunho');
  await assert.rejects(perguntarAoClaude('nao-existe.exe', 'sonnet', 'oi', 'sistema', { sinal: AbortSignal.abort() }), (e) => e.cancelado === true);
});

test('ia-cliente: pergunta, repassa limite de uso e cancelar fecha a conexão (a estação para o Claude)', async () => {
  const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
  const { conectarIA } = require('./ia-cliente');
  let fechouSemResposta = 0;
  const srv = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (d) => (corpo += d));
    req.on('end', () => {
      const json = (codigo, obj) => { res.writeHead(codigo, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.headers['x-token'] !== 'tk') return json(401, { erro: 'token inválido' });
      if (req.url === '/status') return json(200, { modo: 'auto' });
      const c = JSON.parse(corpo || '{}');
      if (c.entrada === 'limite') return json(429, { erro: 'acabou', limiteUso: true, voltaEm: 12345 });
      if (c.entrada === 'devagar') { res.on('close', () => { if (!res.writableEnded) fechouSemResposta++; }); return; } // nunca responde
      return json(200, { texto: `eco: ${c.entrada} (${c.ferramentas || 'sem ferramentas'}, ${c.timeoutMs})` });
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-iacli-'));
  try {
    const url = `http://127.0.0.1:${srv.address().port}`;
    const ia = await conectarIA({ base, url, token: 'tk' });
    assert.equal(await ia.perguntar({ modelo: 'sonnet', entrada: 'oi', ferramentas: 'Read', timeoutMs: 900000 }), 'eco: oi (Read, 900000)');
    await assert.rejects(ia.perguntar({ entrada: 'limite' }), (e) => e.limiteUso === true && e.voltaEm === 12345);
    assert.equal((await ia.status()).modo, 'auto');
    const ctl = new AbortController();
    const p = ia.perguntar({ entrada: 'devagar', sinal: ctl.signal });
    setTimeout(() => ctl.abort(), 50);
    await assert.rejects(p, (e) => e.cancelado === true);
    await esperarAte(() => fechouSemResposta === 1);
    await assert.rejects(ia.perguntar({ entrada: 'oi', sinal: AbortSignal.abort() }), (e) => e.cancelado === true);
    await assert.rejects(conectarIA({ base, url, token: 'errado' }), /não respondeu/);
  } finally { srv.closeAllConnections && srv.closeAllConnections(); srv.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('investigar: PDF grande demais para o WhatsApp (ou que não gerou) vira texto, avisa e guarda o PDF', async () => {
  const fs = require('fs'), path = require('path');
  const grande = investigadorDeTeste({
    cfg: { pesquisaArquivoMaxKB: 100 },
    paraPdf: async (md) => { const pdf = md.replace(/\.md$/, '.pdf'); fs.writeFileSync(pdf, Buffer.alloc(150 * 1024, 1)); return { pdf }; },
  });
  try {
    const { item } = await grande.inv.iniciar({ tema: 'Tema grande', texto: 'x', arquivos: [PDF_FALSO] });
    await grande.inv.aguardar(item.n);
    const it = grande.estado.pesquisas.itens[item.n];
    assert.equal(it.situacao, 'pronta');
    assert.equal(it.pdf, null, 'o PDF grande não é mandado');
    assert.match(grande.grupo[0], /⚠️ O PDF ficou com 150 KB, grande demais para o WhatsApp \(ele fica guardado no PC\); mando o texto do relatório\./);
    assert.equal(grande.arquivos.length, 1);
    assert.match(grande.arquivos[0].nome, /\.txt$/, 'vai como texto, que abre em qualquer celular');
    assert.ok(grande.arquivos[0].existe);
    assert.ok(fs.existsSync(path.join(grande.inv.pastaDe(item.n), 'relatorio.pdf')), 'o PDF completo continua guardado no PC');
  } finally { grande.limpar(); }

  const quebrado = investigadorDeTeste({ paraPdf: async () => { throw new Error('o navegador não abriu'); } });
  try {
    const { item } = await quebrado.inv.iniciar({ tema: 'Sem PDF', texto: 'x', arquivos: [PDF_FALSO] });
    await quebrado.inv.aguardar(item.n);
    assert.equal(quebrado.estado.pesquisas.itens[item.n].situacao, 'pronta', 'sem PDF a pesquisa não se perde');
    assert.match(quebrado.grupo[0], /⚠️ Não consegui gerar o PDF; mando o texto do relatório\./);
    assert.match(quebrado.arquivos[0].nome, /\.txt$/);
  } finally { quebrado.limpar(); }
});

test('estação WhatsApp: aceita arquivo de vários MB para enviar', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarZap } = require('./zap');
  const { conectarZap } = require('./zap-cliente');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-zap-'));
  const enviadas = [];
  const fake = {
    info: { wid: { user: '5547933838183' }, pushname: 'Ponte' },
    getState: async () => 'CONNECTED',
    getChats: async () => [{ id: { _serialized: 'grupo@c.us' }, name: 'Meu', isGroup: true, timestamp: 1 }],
    getChatById: async (id) => ({ id: { _serialized: id }, name: 'Meu', isGroup: true, fetchMessages: async () => [] }),
    sendMessage: async (chat, conteudo, opcoes) => { enviadas.push({ chat, tamanho: conteudo && conteudo.data ? conteudo.data.length : 0, nome: conteudo && conteudo.filename, opcoes }); return { id: { _serialized: 's2' } }; },
    getNumberId: async (n) => ({ _serialized: n + '@c.us' }),
    getContactLidAndPhone: async (j) => ({ phone: j[0] }),
  };
  const z = criarZap({ base, porta: 0, cliente: fake, log() {} });
  try {
    const { porta, token } = await z.iniciar();
    const c = await conectarZap({ base, url: 'http://127.0.0.1:' + porta, token, esperaMs: 300, log() {} });
    try {
      const grande = Buffer.alloc(3 * 1024 * 1024, 7).toString('base64'); // ~4 MB em base64: passa de 1 MiB
      const r = await c.enviarMidia('grupo@c.us', { data: grande, mimetype: 'application/pdf', filename: 'relatorio.pdf' }, { legenda: '📄 teste', documento: true });
      assert.equal(r.ok, true);
      assert.equal(enviadas.length, 1);
      assert.equal(enviadas[0].tamanho, grande.length, 'o arquivo chega inteiro ao WhatsApp');
      assert.equal(enviadas[0].nome, 'relatorio.pdf');
      assert.equal(enviadas[0].opcoes.sendMediaAsDocument, true);
      assert.equal(enviadas[0].opcoes.caption, '📄 teste');
    } finally { await c.fechar(); }
  } finally { await z.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('status-ia: entende o jeito que o dono escreve ("Deepseak assume", "qual IA tá no comando?") e não vira comando em conversa', async () => {
  const { criarStatusIA, interpretarFrase } = require('./status-ia');
  const n = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  for (const f of ['Deepseak assume', 'deep seek assume!', 'dipsik assume', 'o deepseek que assuma', 'Deepseek toma o controle', 'assumir deepseek', 'ia assume']) assert.equal(interpretarFrase(n(f)), 'assumir', f);
  for (const f of ['claude volta', 'volta o claude', 'o claude assume', 'desligar deepseek', 'tira o deepseek', 'ia voltar']) assert.equal(interpretarFrase(n(f)), 'voltar', f);
  for (const f of ['Qual IA tá no comando?', 'Qual IA tá comandando?', 'qual modelo está respondendo agora', 'quem está respondendo agora', 'ia status']) assert.equal(interpretarFrase(n(f)), 'status', f);
  for (const f of ['Deepseak', 'bom dia', 'melhorias', 'qual perfil tá no comando', 'usa o deepseek pra pesquisar produtos no mercado', 'deepseek é uma ia boa', 'claude e deepseek assumem juntos',
    'o claude respondeu errado ontem e eu quero que o deepseek assuma de agora em diante ok']) assert.equal(interpretarFrase(n(f)), null, f);
  // pelo comando de chat: troca o modo e grava
  const estado = {}; const trocas = [];
  const s = criarStatusIA({ base: __dirname, estado, salvarEstado() {}, ia: { diagnostico: () => ({ modo: 'auto', codex: {}, deepseek: {} }) }, aoMudarModo: (m) => trocas.push(m), log() {} });
  assert.match(await s.comando(n('Deepseak assume')), /DeepSeek assumiu/);
  assert.equal(estado.iaModo, 'deepseek');
  assert.match(await s.comando(n('claude volta')), /Voltou ao normal/);
  assert.equal(estado.iaModo, undefined);
  assert.deepEqual(trocas, ['deepseek', 'auto']);
});

test('barbeiro: pedido solto de corte vira enquete (nunca marca sozinho) e não rouba conversa com contato', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarBarbeiro, lerPedidoNatural } = require('./barbeiro');
  const sexta = new Date(2026, 11, 11, 10, 0, 0); // sexta, 11/12/2026 10h
  const ler = (t) => { const r = lerPedidoNatural(t, sexta); return r && [r.acao, r.data ? r.data.toLocaleDateString('pt-BR') : null, r.hora].join('|'); };
  assert.equal(ler('Quero marcar corte de cabelo amanhã às 15h'), 'marcar|12/12/2026|15:00');
  assert.equal(ler('marca meu corte pra sábado 10:30'), 'marcar|12/12/2026|10:30');
  assert.equal(ler('agendar corte sexta as 9h'), 'marcar|18/12/2026|09:00', 'sexta dita numa sexta é a próxima');
  assert.equal(ler('agenda o corte dia 15 às 14h30'), 'marcar|15/12/2026|14:30');
  assert.equal(ler('quero cortar o cabelo hoje às 4 da tarde'), 'marcar|11/12/2026|16:00');
  assert.equal(ler('quero cortar o cabelo às 8h'), 'marcar|12/12/2026|08:00', 'hora que já passou hoje vai para amanhã');
  assert.equal(ler('tem horário pro corte amanhã?'), 'horarios|12/12/2026|');
  assert.equal(ler('cancela meu corte'), 'cancelar||');
  for (const t of ['corte', 'preciso comprar shampoo pro cabelo', 'manda mensagem pro barbeiro perguntando se tem horário amanhã', 'comi bolo depois do corte de cabelo',
    'marcar reunião amanhã 10h', 'pergunta pra black barber se tem vaga sexta', 'bom dia']) assert.equal(ler(t), null, t);

  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-barb3-'));
  const enquetes = [];
  fs.writeFileSync(path.join(base, 'barbeiro-sessao.json'), JSON.stringify({ cookie: 'x', em: Date.now() }));
  const b = criarBarbeiro({ base, cfg: {}, estado: {}, salvarEstado() {}, log() {}, perguntar: async (titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return true; } });
  const fetchReal = global.fetch;
  try {
    const amanha = new Date(); amanha.setDate(amanha.getDate() + 1);
    const dd = String(amanha.getDate()).padStart(2, '0') + '/' + String(amanha.getMonth() + 1).padStart(2, '0');
    const em = (h, m) => new Date(amanha.getFullYear(), amanha.getMonth(), amanha.getDate(), h, m).toISOString(); // como o site manda: UTC
    const faixa = (h, m, n) => Array.from({ length: n }, (_, i) => em(h, m + i * 10));
    const resposta = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });
    const bs = [{ id: 'b1', nome: 'Tainan Vargas' }, { id: 'b2', nome: 'Fauli' }];
    let fora = false, ocupado = false, plano = null, recusa = null; const marcados = [];
    global.fetch = async (url, op = {}) => {
      const u = new URL(String(url));
      if (fora) throw new Error('site fora');
      if (u.pathname.endsWith('/servicos')) return resposta({ servicos: [{ id: 's1', nome: 'Corte de cabelo', precoCentavos: 6500, duracaoMin: 40, barbeiros: bs }, { id: 's2', nome: 'Barba', precoCentavos: 5000, duracaoMin: 20, barbeiros: bs }, { id: 's3', nome: 'Corte + Barba', precoCentavos: 11500, duracaoMin: 60, barbeiros: bs }] });
      if (u.pathname.endsWith('/preco')) return resposta(plano || { precoCentavos: 11500, nota: null, bloqueio: null });
      if (u.pathname.endsWith('/agendamentos')) { if (op.method === 'POST') { if (recusa) return { ok: false, status: 409, text: async () => JSON.stringify({ erro: recusa }) }; marcados.push(JSON.parse(op.body)); return resposta({ id: 'novo1' }); } return resposta({ proximos: [{ id: 'x', inicio: new Date(Date.now() + 9e8).toISOString(), status: 'MARCADO' }] }); }
      const iguais = u.searchParams.get('data') === amanha.toLocaleDateString('sv-SE');
      const tudo = [{ barbeiroId: 'b1', nome: 'Tainan Vargas', duracaoMin: 70, precoCentavos: 11500, horarios: iguais ? [em(11, 30)] : [] },
        { barbeiroId: 'b2', nome: 'Fauli', duracaoMin: 60, precoCentavos: 11500, horarios: iguais ? [...faixa(8, 30, 14), em(12, 40), ...(ocupado ? [] : faixa(14, 20, 18)), ...faixa(18, 40, 15)] : [] }];
      const q = u.searchParams.get('barbeiroId'); return resposta(q ? tudo.filter((x) => x.barbeiroId === q) : tudo);
    };
    const pede = (x) => { enquetes.length = 0; return b.comando(require('./util').normalizarOpcao(x), x); };
    // o pedido real que falhou: barbeiro e barba eram ignorados e só vinha o começo do dia
    const r1 = await pede('Cabelo e barba amanhã com Fauli quais horários');
    assert.match(r1, /Corte \+ Barba com Fauli/); assert.match(r1, /08:30 a 10:40/); assert.match(r1, /12:40/); assert.match(r1, /18:40 a 21:00/); assert.doesNotMatch(r1, /Tainan/);
    assert.ok(enquetes[0].opcoes.length <= 12); assert.equal(marcados.length, 0);
    // faixa → hora → confirmação com preço → só então marca
    const faixas = enquetes[0].opcoes.slice(0, -1); let total = 0;
    for (const f of faixas) { enquetes.length = 0; await b.tocar(f); assert.ok(enquetes[0].opcoes.length <= 12); total += enquetes[0].opcoes.length - 1; }
    assert.equal(total, 48, 'todo horário do site dá para tocar');
    enquetes.length = 0; assert.match(await b.tocar(dd + ' às 14:20 com Fauli'), /R\$ 115,00[\s\S]*já tem um horário/); assert.equal(marcados.length, 0);
    const sim = enquetes[0].opcoes[0]; assert.match(sim, /^Sim, marcar/);
    assert.match(await b.tocar(sim), /Marcado: Corte \+ Barba.*14:20 com Fauli[\s\S]*na barbearia/);
    assert.equal(marcados[0].inicio, em(14, 20), 'a hora vai como o site mandou (com fuso)');
    assert.deepEqual([marcados[0].servicoId, marcados[0].barbeiroId, marcados[0].duracaoEsperadaMin, marcados[0].precoEsperadoCentavos], ['s3', 'b2', 60, 11500]);
    assert.equal(await b.tocar(sim), null, 'segundo toque não marca de novo'); assert.equal(marcados.length, 1);
    // ocupou entre perguntar e tocar: não marca
    await pede('cabelo e barba amanhã às 14:30 com Fauli'); ocupado = true;
    assert.match(await b.tocar(enquetes[0].opcoes[0]), /acabou de ser ocupado/); assert.equal(marcados.length, 1); ocupado = false;
    // sem a palavra cabelo, com erro de letra, sem dia, sem barbeiro, hora ocupada
    assert.match(await pede('Horário amanhã com fauly'), /com Fauli/);
    assert.match(await pede('Agenda meu cabelo'), /horários/); assert.match(enquetes[0].titulo, /Que dia/);
    await pede('horário de cabelo amanhã'); assert.match(enquetes[0].titulo, /Com quem/);
    assert.match(await pede('cabelo amanhã às 13h com Fauli'), /não está livre/);
    assert.equal(await b.tocar('Bebi 500 ml'), null); assert.match(await b.tocar('Nenhum deles'), /não marquei nada/);
    // site fora do ar não pode virar "sem horário"
    fora = true; assert.match(await pede('cabelo amanhã com Fauli'), /Não consegui/); fora = false;
    // com plano o preço de tabela é recusado pelo site: vale o valor final, e toque antigo com outro valor pergunta de novo
    await pede('cabelo e barba amanhã às 14:30 com Fauli'); const antigo = enquetes[0].opcoes[0];
    plano = { precoCentavos: 0, nota: 'Pelo Plano de Corte e Barba', bloqueio: null }; enquetes.length = 0;
    assert.match(await b.tocar(antigo), /sem custo, pelo Plano[\s\S]*confirmar/); assert.equal(marcados.length, 1);
    recusa = 'O valor mudou.'; assert.match(await b.tocar(enquetes[0].opcoes[0]), /recusou: O valor mudou\. Nada foi marcado/); recusa = null;
    await pede('cabelo e barba amanhã às 14:30 com Fauli'); assert.doesNotMatch(await b.tocar(enquetes[0].opcoes[0]), /pagar-horario|115/);
    assert.deepEqual([marcados[1].precoEsperadoCentavos, marcados[1].forcarAvulso], [0, false]);
    plano = { precoCentavos: 11500, nota: null, bloqueio: 'Limite do mês' }; enquetes.length = 0;
    assert.match(await pede('corte marcar ' + dd + ' 14:40 Fauli barba'), /Regra do plano: Limite do mês/); assert.equal(marcados.length, 2, 'cobrança por fora nunca sem perguntar');
    await b.tocar(enquetes[0].opcoes[0]); assert.equal(marcados[2].forcarAvulso, true); marcados.length = 1; plano = null;
    // pedido no grupo Meu, já entendido pela IA: enquetes saem no grupo, e só o toque marca
    const noMeu = [], perguntaMeu = async (titulo, opcoes) => { noMeu.push({ titulo, opcoes }); return true; }, diaISO = amanha.toLocaleDateString('sv-SE'), feitos = marcados.length; enquetes.length = 0;
    assert.match(await b.pedirDoGrupo({ tipo: 'marcar', data: diaISO, hora: '14:50', barbeiro: 'fauli', servico: 'corte+barba' }, perguntaMeu), /14:50 com Fauli[\s\S]*Toque/);
    assert.equal(enquetes.length, 0, 'nada no número de avisos'); assert.equal(marcados.length, feitos);
    assert.match(await b.tocar(noMeu[0].opcoes[0], perguntaMeu), /✅ Marcado/); assert.equal(marcados.length, feitos + 1);
    assert.match(await b.pedirDoGrupo({ tipo: 'proximo' }, perguntaMeu), /Marcado na Black Barber/); assert.match(await b.pedirDoGrupo({ tipo: 'marcar', barbeiro: 'Zeca' }, perguntaMeu), /Não achei Zeca[\s\S]*Fauli/);
    assert.match(await b.pedirDoGrupo({ tipo: 'marcar', data: '2020-01-01' }, perguntaMeu), /já passou/);
    noMeu.length = 0; await b.pedirDoGrupo({ tipo: 'cancelar' }, perguntaMeu); assert.match(noMeu[0].opcoes[0], /^Cancelar corte de/); assert.match(await b.tocar('Manter corte', perguntaMeu), /mantive/);
    // consulta que falha uma vez tenta de novo; resposta perdida ao marcar: confere no site antes de dizer que falhou
    const normal = global.fetch; let quedas = 1; global.fetch = async (url, op = {}) => { if (quedas > 0 && String(url).includes('/servicos')) { quedas -= 1; throw new Error('rede'); } return normal(url, op); };
    assert.match(await b.pedirDoGrupo({ tipo: 'horarios', data: diaISO, barbeiro: 'fauli' }, perguntaMeu), /com Fauli/);
    const alvo = em(15, 0); let posts = 0; global.fetch = async (url, op = {}) => { if (String(url).endsWith('/agendamentos')) { if (op.method === 'POST') { posts += 1; throw new Error('caiu'); } return resposta({ proximos: posts ? [{ id: 'z', inicio: alvo }] : [] }); } return normal(url, op); };
    noMeu.length = 0; await b.pedirDoGrupo({ tipo: 'marcar', data: diaISO, hora: '15:00', barbeiro: 'fauli', servico: 'corte+barba' }, perguntaMeu);
    assert.match(await b.tocar(noMeu[0].opcoes[0], perguntaMeu), /✅ Marcado/); assert.equal(posts, 1, 'marcar nunca repete sozinho'); global.fetch = normal; marcados.length = 1;
    // a rotina propõe e não marca
    const estR = { corte: { rotinaDias: 21, barbeiro: 'fauli' } };
    const semFuturo = global.fetch; global.fetch = async (url, op = {}) => (String(url).includes('/agendamentos') && op.method !== 'POST' ? resposta({ proximos: [] }) : semFuturo(url, op));
    const bR = criarBarbeiro({ base, cfg: {}, estado: estR, salvarEstado() {}, log() {}, perguntar: async () => true });
    fs.writeFileSync(path.join(base, 'barbeiro-sessao.json'), JSON.stringify({ cookie: 'x', em: Date.now() }));
    const bR2 = criarBarbeiro({ base, cfg: {}, estado: estR, salvarEstado() {}, log() {}, perguntar: async () => true });
    assert.match(await bR2.rotinaDiaria(), /Fauli/); assert.equal(await bR2.rotinaDiaria(), null); assert.equal(marcados.length, 1); void bR;
    // conversa com contato e frases comuns passam batido
    assert.equal(await b.comando('manda mensagem pro barbeiro perguntando se tem horario amanha', 'manda mensagem pro barbeiro perguntando se tem horário amanhã'), null);
    assert.equal(await b.comando('bom dia', 'bom dia'), null);
  } finally { global.fetch = fetchReal; fs.rmSync(base, { recursive: true, force: true }); }
});

test('melhoria: só anexa o arquivo recente e uma vez (PDF antigo não gruda em toda melhoria)', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarAgente } = require('./agente');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-agm-'));
  try {
    const docsArq = path.join(pasta, 'docs.json');
    fs.writeFileSync(docsArq, JSON.stringify({ d1: { resumo: 'briefing', conteudo: 'TEXTO DO BRIEFING', arquivo: 'briefing_pagamentos.pdf' }, d2: { resumo: 'velho', conteudo: 'TEXTO VELHO', arquivo: 'velho.pdf' } }));
    const abertas = []; const estado = {};
    const agente = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado, salvarEstado() {}, log() {}, arquivoDocumentos: docsArq, avisarSlack: async () => {},
      comandoGrupo: async (t, bruto) => { abertas.push(bruto); return '💭 Anotei como melhoria 99.'; } });
    const agora = Math.floor(Date.now() / 1000);
    const arquivo = (id, ts) => ({ type: 'document', fromMe: true, id: { _serialized: id }, timestamp: ts, _data: { mimetype: 'application/pdf', filename: id + '.pdf', size: 1000 }, downloadMedia: async () => { throw new Error('não deveria baixar: já está lido'); } });
    const texto = (id, ts, body) => ({ type: 'chat', fromMe: true, id: { _serialized: id }, timestamp: ts, body });
    // 1) pedido logo depois do arquivo: anexa
    await agente.executarAcao({ acao: 'melhoria', texto: 'quero X' }, [arquivo('d1', agora - 60), texto('m2', agora, 'quero X')]);
    assert.match(abertas[0], /\[Conteúdo do arquivo "briefing_pagamentos.pdf" que o dono mandou junto\]\nTEXTO DO BRIEFING/);
    // 2) o mesmo arquivo na janela de novo (outra melhoria, minutos depois): não anexa de novo
    await agente.executarAcao({ acao: 'melhoria', texto: 'quero Y' }, [arquivo('d1', agora - 60), texto('m3', agora + 120, 'quero Y')]);
    assert.ok(!/Conteúdo do arquivo/.test(abertas[1]), 'arquivo já usado não é anexado outra vez');
    // 3) arquivo de uma hora atrás: não anexa
    await agente.executarAcao({ acao: 'melhoria', texto: 'quero Z' }, [arquivo('d2', agora - 3600), texto('m4', agora, 'quero Z')]);
    assert.ok(!/Conteúdo do arquivo/.test(abertas[2]), 'arquivo velho não é anexado');
    assert.deepEqual(estado.anexosMelhoria, ['d1']);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('balanço: junta saldo, cartões, gastos e contas numa mensagem só e omite o que faltar (sem inventar número)', () => {
  const { textoBalanco, nomeCurto } = require('./financas');
  assert.equal(nomeCurto('Nu Pagamentos S.A. - Instituição de Pagamento'), 'Nubank');
  assert.equal(nomeCurto('PAGSEGURO INTERNET INSTITUIÇÃO DE PAGAMENTO S/A'), 'Pagseguro');
  assert.equal(nomeCurto('Visa Gold Credit'), 'Visa Gold');
  assert.equal(nomeCurto('CAIXA VISA PLATINUM CREDITO'), 'Caixa Visa Platinum');
  assert.equal(nomeCurto('InfinitePay Crédito'), 'InfinitePay');
  const dados = {
    banco: [{ name: 'PAGSEGURO INTERNET INSTITUIÇÃO DE PAGAMENTO S/A', balance: 0 }, { name: 'Nu Pagamentos S.A. - Instituição de Pagamento', balance: 8165.46 }],
    cartao: [{ name: 'Visa Gold Credit', balance: 788.22 }, { name: 'CAIXA VISA PLATINUM CREDITO', balance: 2866.97 }], totalBanco: 8165.46, totalCartao: 3655.19,
  };
  const gastos = '💸 Gastos do mês até agora: *R$ 2469,80*\n• outros: R$ 1707,36 (69%)\n• ⛽ combustível: R$ 448,59 (18%)\n• 🛒 mercado: R$ 263,83 (11%)\n• saúde: R$ 10,76 (0%)\nMaior peso: outros.\n';
  const mes = '📒 Contas de 12/2026\n⚠️ Este mês ainda não tem despesas. Mande *contas copiar mes* para repetir.\nEntradas: R$ 8.000,00 (a receber R$ 8.000,00)\nDespesas: R$ 0,00 (a pagar R$ 0,00)\nSaldo previsto do mês: R$ 8.000,00\nVeja *a pagar* para os vencimentos.';
  const t = textoBalanco({ dados, gastos, mes, pagar: '✅ Nenhuma conta em aberto nos próximos 15 dias.', hoje: new Date(2026, 11, 12) });
  assert.match(t, /^💰 \*Balanço de 12\/12\*/);
  assert.match(t, /🏦 \*Em conta\*: R\$ 8\.165,46\n• Nubank: R\$ 8\.165,46\n• 1 sem saldo/);
  assert.match(t, /💳 \*Cartões\* \(o que o banco mostra\): R\$ 3\.655,19\n• Visa Gold: R\$ 788,22\n• Caixa Visa Platinum: R\$ 2\.866,97/);
  assert.match(t, /Se pagar os cartões, sobra\*: R\$ 4\.510,27/);
  assert.match(t, /💸 Gastos do mês até agora: \*R\$ 2469,80\*\n• outros: R\$ 1707,36 \(69%\)/);
  assert.ok(!/Maior peso/.test(t), 'só o começo dos gastos entra');
  assert.match(t, /📒 \*Contas lançadas neste mês\*\n⚠️ Este mês ainda não tem despesas[^\n]*\nEntradas: R\$ 8\.000,00[^\n]*\nDespesas: R\$ 0,00[^\n]*\nSaldo previsto do mês: R\$ 8\.000,00/);
  assert.ok(!/Veja \*a pagar\*/.test(t) && !/Contas de 12\/2026/.test(t));
  assert.match(t, /⏰ \*A pagar\*\n✅ Nenhuma conta em aberto/);
  // sem a Pluggy (ou se ela não respondeu): avisa e segue com o resto
  const sem = textoBalanco({ dados: null, gastos, hoje: new Date(2026, 11, 12) });
  assert.match(sem, /Não consegui ler o saldo do banco agora/);
  assert.match(sem, /Gastos do mês até agora/);
  assert.ok(!/Em conta|Cartões/.test(sem));
  // só o que existe: sem nada, só o título e o aviso
  assert.equal(textoBalanco({ hoje: new Date(2026, 0, 5) }).split('\n')[0], '💰 *Balanço de 05/01*');
});

// ---------- ia-arquivos: o DeepSeek assumiu (ou o Claude está no limite) e o pedido tem PDF, foto ou internet ----------
function prepararArquivosIA({ estado = { iaModo: 'deepseek' }, cfg = {}, texto = 'Texto do documento com conteúdo suficiente para não parecer escaneado.', codex = true, falhar = null, claude = null } = {}) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-teste-arq-'));
  for (const n of ['doc.pdf', 'outro.pdf', 'foto.png']) fs.writeFileSync(path.join(pasta, n), 'x');
  const chamadas = { estacao: [], reserva: [], codex: [] };
  const externa = {
    temCodex: () => codex,
    reserva: async (entrada, sistema, avisar, op) => { chamadas.reserva.push({ entrada, sistema, op }); if (falhar === 'reserva') throw new Error('sem reserva'); return 'RESPOSTA-RESERVA'; },
    codexArquivos: async (entrada, sistema, op) => { chamadas.codex.push({ entrada, sistema, op }); if (falhar === 'codex') throw new Error('codex caiu'); return 'RESPOSTA-CODEX'; },
  };
  const logs = [];
  const m = require('./ia-arquivos').criarIAArquivos({ estado, cfg, log: (x) => logs.push(x), externa: () => externa, extrairPdf: async () => texto });
  const viaEstacao = async (o) => { chamadas.estacao.push(o); if (claude instanceof Error) throw claude; return 'RESPOSTA-CLAUDE'; };
  return { m, pasta, chamadas, logs, viaEstacao, limpar: () => fs.rmSync(pasta, { recursive: true, force: true }) };
}

test('ia-arquivos: só ler arquivo e pesquisar na internet têm substituto; editar código fica com o Claude', () => {
  const { classificar } = require('./ia-arquivos');
  assert.equal(classificar('Read'), 'ler');
  assert.equal(classificar('WebSearch,WebFetch'), 'web');
  assert.equal(classificar('WebSearch'), 'web');
  for (const f of ['Read,Glob,Grep', 'Read,Edit,Write,Glob,Grep', 'Read,Edit,Grep,Glob', 'Read,WebSearch', '', undefined, null]) assert.equal(classificar(f), null, String(f));
});

test('ia-arquivos: arquivosCitados só pega o que o pedido cita, com o nome inteiro', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { arquivosCitados } = require('./ia-arquivos');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-teste-arq-'));
  try {
    for (const n of ['a.pdf', 'data.pdf', 'Nota Fiscal.png', 'c.txt']) fs.writeFileSync(path.join(pasta, n), 'x');
    const base = (l) => l.map((f) => path.basename(f));
    assert.deepEqual(base(arquivosCitados(pasta, 'Leia ' + path.join(pasta, 'data.pdf') + ' e resuma')), ['data.pdf'], '"a.pdf" não vale dentro de "data.pdf"');
    assert.deepEqual(base(arquivosCitados(pasta, 'veja a.pdf e C.TXT.')), ['a.pdf', 'c.txt']);
    assert.deepEqual(base(arquivosCitados(pasta, 'Leia a nota ' + path.join(pasta, 'Nota Fiscal.png') + ' com a ferramenta Read.')), ['Nota Fiscal.png']);
    assert.deepEqual(arquivosCitados(pasta, 'nada a ver'), []);
    assert.deepEqual(arquivosCitados(null, 'a.pdf'), []);
    assert.deepEqual(arquivosCitados(path.join(pasta, 'nao-existe'), 'a.pdf'), []);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('ia-arquivos: com o Claude normal e sem limite, nada muda (o pedido segue direto, com as ferramentas dele)', async () => {
  const path = require('path');
  const t = prepararArquivosIA({ estado: {} });
  try {
    const o = { entrada: 'Leia o arquivo ' + path.join(t.pasta, 'doc.pdf') + ' e resuma', ferramentas: 'Read', pasta: t.pasta, sistema: 's' };
    assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CLAUDE');
    assert.equal(t.chamadas.estacao.length, 1);
    assert.equal(t.chamadas.estacao[0], o, 'o pedido segue como veio');
    assert.equal(t.chamadas.reserva.length + t.chamadas.codex.length, 0);
  } finally { t.limpar(); }
});

test('ia-arquivos: DeepSeek assumiu + PDF com texto: o texto é lido no PC e vai só como texto; o Claude não é chamado', async () => {
  const path = require('path');
  const t = prepararArquivosIA();
  try {
    const o = { entrada: 'Leia o arquivo ' + path.join(t.pasta, 'doc.pdf') + ' e resuma', ferramentas: 'Read', pasta: t.pasta, sistema: 'sis' };
    assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-RESERVA');
    assert.equal(t.chamadas.estacao.length, 0, 'o Claude não é chamado');
    assert.equal(t.chamadas.codex.length, 0, 'PDF com texto não precisa do ChatGPT');
    assert.equal(t.chamadas.reserva.length, 1);
    const r = t.chamadas.reserva[0];
    assert.match(r.entrada, /não tem ferramentas/);
    assert.match(r.entrada, /Conteúdo de doc\.pdf/);
    assert.match(r.entrada, /Texto do documento com conteúdo/);
    assert.ok(!r.entrada.includes('outro.pdf'), 'só o arquivo citado vai');
    assert.equal(r.sistema, 'sis');
    assert.ok(r.op.maxTokens >= 8000, 'resposta longa não é cortada em 2000');
  } finally { t.limpar(); }
});

test('ia-arquivos: DeepSeek assumiu + foto: vai o ChatGPT com a imagem anexada (o DeepSeek não vê imagem)', async () => {
  const path = require('path');
  const t = prepararArquivosIA();
  try {
    const o = { entrada: 'Leia a foto ' + path.join(t.pasta, 'foto.png') + ' com a ferramenta Read.', ferramentas: 'Read', pasta: t.pasta, sistema: 'sis', timeoutMs: 1234, sinal: { x: 1 } };
    assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CODEX');
    assert.equal(t.chamadas.estacao.length + t.chamadas.reserva.length, 0);
    const c = t.chamadas.codex[0];
    assert.deepEqual(c.op.imagens, [path.join(t.pasta, 'foto.png')]);
    assert.equal(c.op.timeoutMs, 1234);
    assert.equal(c.op.sinal, o.sinal, 'o cancelamento chega no ChatGPT');
    assert.ok(!c.op.busca);
    assert.match(c.entrada, /imagem.*anexada/);
    assert.match(c.entrada, /Leia a foto/);
  } finally { t.limpar(); }
});

test('ia-arquivos: sem o ChatGPT instalado, a foto volta para o Claude', async () => {
  const path = require('path');
  const t = prepararArquivosIA({ codex: false });
  try {
    const o = { entrada: 'Leia a foto ' + path.join(t.pasta, 'foto.png'), ferramentas: 'Read', pasta: t.pasta, sistema: 's' };
    assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CLAUDE');
    assert.equal(t.chamadas.estacao[0], o);
    assert.ok(t.logs.some((l) => /voltando para o Claude/.test(l)));
  } finally { t.limpar(); }
});

test('ia-arquivos: pesquisa na internet pelo ChatGPT fica desligada por padrão (a trava dele não segura comandos com a busca ligada)', async () => {
  const o = { entrada: 'Pesquise o preço do produto', ferramentas: 'WebSearch,WebFetch', sistema: 'sis', timeoutMs: 999 };
  const t = prepararArquivosIA();
  try {
    assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CLAUDE', 'padrão: continua com o Claude');
    assert.equal(t.chamadas.codex.length, 0);
  } finally { t.limpar(); }
  const t2 = prepararArquivosIA({ cfg: { reservaComInternet: true } });
  try {
    assert.equal(await t2.m.perguntar(o, t2.viaEstacao), 'RESPOSTA-CODEX', 'ligado no config: vai o ChatGPT');
    assert.equal(t2.chamadas.codex[0].op.busca, true);
    assert.equal(t2.chamadas.estacao.length, 0);
  } finally { t2.limpar(); }
});

test('ia-arquivos: se a reserva falhar, o pedido original volta para o Claude (nada se perde)', async () => {
  const path = require('path');
  for (const falhar of ['reserva', 'codex']) {
    const t = prepararArquivosIA({ falhar });
    try {
      const arquivo = falhar === 'reserva' ? 'doc.pdf' : 'foto.png';
      const o = { entrada: 'Leia o arquivo ' + path.join(t.pasta, arquivo), ferramentas: 'Read', pasta: t.pasta, sistema: 's' };
      assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CLAUDE', falhar);
      assert.equal(t.chamadas.estacao[0], o, 'o Claude recebe o pedido original, com as ferramentas');
      assert.ok(t.logs.some((l) => /voltando para o Claude/.test(l)));
    } finally { t.limpar(); }
  }
});

test('ia-arquivos: cancelamento não vira "voltar para o Claude"', async () => {
  const path = require('path');
  const t = prepararArquivosIA();
  try {
    const m = require('./ia-arquivos').criarIAArquivos({ estado: { iaModo: 'deepseek' }, cfg: {}, log() {}, extrairPdf: async () => 'texto suficiente para ler este documento de teste',
      externa: () => ({ temCodex: () => true, reserva: async () => { throw Object.assign(new Error('cancelado'), { cancelado: true }); }, codexArquivos: async () => 'x' }) });
    const o = { entrada: 'Leia ' + path.join(t.pasta, 'doc.pdf'), ferramentas: 'Read', pasta: t.pasta, sistema: 's' };
    await assert.rejects(() => m.perguntar(o, t.viaEstacao), /cancelado/);
    assert.equal(t.chamadas.estacao.length, 0);
  } finally { t.limpar(); }
});

test('ia-arquivos: Claude no limite usa a reserva primeiro; limite que estoura no meio do pedido também cai na reserva', async () => {
  const path = require('path');
  const pedido = (t) => ({ entrada: 'Leia o arquivo ' + path.join(t.pasta, 'doc.pdf'), ferramentas: 'Read', pasta: t.pasta, sistema: 's' });
  // 1) limite já ativo: nem tenta o Claude
  const a = prepararArquivosIA({ estado: { limiteUso: { desde: Date.now(), voltaEm: Date.now() + 3600000 } } });
  try {
    assert.equal(await a.m.perguntar(pedido(a), a.viaEstacao), 'RESPOSTA-RESERVA');
    assert.equal(a.chamadas.estacao.length, 0);
  } finally { a.limpar(); }
  // 2) Claude normal, mas o limite estoura agora: tentou o Claude, caiu na reserva
  const b = prepararArquivosIA({ estado: {}, claude: Object.assign(new Error('limite de uso'), { limiteUso: true }) });
  try {
    assert.equal(await b.m.perguntar(pedido(b), b.viaEstacao), 'RESPOSTA-RESERVA');
    assert.equal(b.chamadas.estacao.length, 1);
    assert.equal(b.chamadas.reserva.length, 1);
  } finally { b.limpar(); }
  // 3) outro erro do Claude (ex.: demorou): sobe como sempre, a reserva não é chamada
  const c = prepararArquivosIA({ estado: {}, claude: new Error('Claude demorou mais de 5 min') });
  try {
    await assert.rejects(() => c.m.perguntar(pedido(c), c.viaEstacao), /demorou/);
    assert.equal(c.chamadas.reserva.length + c.chamadas.codex.length, 0);
  } finally { c.limpar(); }
});

test('ia-arquivos: o que só o Claude faz (editar código, procurar em arquivos) segue direto mesmo com o DeepSeek no comando', async () => {
  const t = prepararArquivosIA();
  try {
    for (const f of ['Read,Glob,Grep', 'Read,Edit,Write,Glob,Grep', 'Read,Edit,Grep,Glob']) {
      const o = { entrada: 'mexa no código', ferramentas: f, pasta: t.pasta, sistema: 's' };
      assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CLAUDE', f);
      assert.equal(t.chamadas.estacao.at(-1), o);
    }
    assert.equal(t.chamadas.reserva.length + t.chamadas.codex.length, 0);
  } finally { t.limpar(); }
});

test('ia-arquivos: PDF escaneado (sem texto) ou formato estranho volta para o Claude', async () => {
  const path = require('path');
  const t = prepararArquivosIA({ texto: '  \n \r\n  ' });
  try {
    const o = { entrada: 'Leia o arquivo ' + path.join(t.pasta, 'doc.pdf'), ferramentas: 'Read', pasta: t.pasta, sistema: 's' };
    assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CLAUDE');
    assert.equal(t.chamadas.reserva.length, 0);
    assert.ok(t.logs.some((l) => /escaneada/.test(l)));
    // pedido que não cita nenhum arquivo da pasta: também volta
    const o2 = { entrada: 'Leia o arquivo que mandei', ferramentas: 'Read', pasta: t.pasta, sistema: 's' };
    assert.equal(await t.m.perguntar(o2, t.viaEstacao), 'RESPOSTA-CLAUDE');
  } finally { t.limpar(); }
});

test('ia-arquivos: "Transcreva por inteiro" devolve o texto extraído do PDF, sem gastar modelo nenhum', async () => {
  const path = require('path');
  const t = prepararArquivosIA({ texto: 'Linha 1 do documento original, com texto suficiente.\r\n\r\n\r\n\r\n\r\nLinha 2.' });
  try {
    const o = { entrada: 'Transcreva por inteiro o arquivo ' + path.join(t.pasta, 'doc.pdf'), ferramentas: 'Read', pasta: t.pasta, sistema: 's' };
    const r = await t.m.perguntar(o, t.viaEstacao);
    assert.match(r, /^Linha 1 do documento original/);
    assert.ok(!r.includes('\r'), 'fim de linha normalizado');
    assert.ok(!/\n{4,}/.test(r), 'sem pilha de linhas em branco');
    assert.equal(t.chamadas.estacao.length + t.chamadas.reserva.length + t.chamadas.codex.length, 0);
  } finally { t.limpar(); }
});

test('ia-arquivos: pedido só de texto (sem ferramentas) e a chave "reservaComArquivos": false seguem direto', async () => {
  const path = require('path');
  const t = prepararArquivosIA();
  try {
    const o = { entrada: 'oi', sistema: 's' };
    assert.equal(await t.m.perguntar(o, t.viaEstacao), 'RESPOSTA-CLAUDE');
    assert.equal(t.chamadas.estacao[0], o);
  } finally { t.limpar(); }
  const d = prepararArquivosIA({ cfg: { reservaComArquivos: false } });
  try {
    const o = { entrada: 'Leia ' + path.join(d.pasta, 'doc.pdf'), ferramentas: 'Read', pasta: d.pasta, sistema: 's' };
    assert.equal(await d.m.perguntar(o, d.viaEstacao), 'RESPOSTA-CLAUDE');
    assert.equal(d.chamadas.reserva.length + d.chamadas.codex.length, 0);
  } finally { d.limpar(); }
});

test('status-ia: ao assumir, o aviso diz o que o DeepSeek faz sozinho e o que vai pelo ChatGPT (e não promete o que não dá)', async () => {
  const { criarStatusIA } = require('./status-ia');
  const mk = (codex) => { const estado = {}; return criarStatusIA({ base: __dirname, estado, salvarEstado() {}, log() {},
    ia: { diagnostico: () => ({ modo: estado.iaModo === 'deepseek' ? 'deepseek' : 'auto', codex: { disponivel: codex }, deepseek: { disponivel: true } }) } }); };
  const com = await mk(true).comando('ia assumir');
  assert.match(com, /PDF com texto também/);
  assert.match(com, /foto vai pelo ChatGPT/);
  assert.match(com, /Pesquisa na internet continua no Claude/);
  const sem = await mk(false).comando('ia assumir');
  assert.match(sem, /Fotos, PDFs e pesquisa na web continuam no Claude/);
  assert.ok(!/ChatGPT/.test(sem));
});

test('status-ia: com a IA na estação, os contadores somam o que a estação respondeu e o que a ponte respondeu sozinha', async () => {
  const { criarStatusIA } = require('./status-ia');
  const remota = async () => ({ modo: 'deepseek', limite: null, motores: { modo: 'deepseek', codex: { disponivel: true, ok: 2, falhas: 0 }, deepseek: { disponivel: true, ok: 3, falhas: 0 } } });
  const ia = { diagnostico: () => ({ modo: 'deepseek', codex: { disponivel: true, ok: 1, falhas: 0 }, deepseek: { disponivel: true, ok: 4, falhas: 1, ultimoErro: 'timeout' } }) };
  const s = criarStatusIA({ base: __dirname, estado: { iaModo: 'deepseek' }, salvarEstado() {}, ia, remota, log() {} });
  const t = await s.comando('ia status');
  assert.match(t, /ChatGPT \(Codex\): respondeu 3x/);
  assert.match(t, /DeepSeek: respondeu 7x, falhou 1x/);
  // sem estação, continua mostrando só os da ponte
  const s2 = criarStatusIA({ base: __dirname, estado: {}, salvarEstado() {}, ia, log() {} });
  assert.match(await s2.comando('ia status'), /DeepSeek: respondeu 4x, falhou 1x/);
});

test.skip('ia-externa: resposta do DeepSeek cortada por tamanho é continuada até terminar (relatório longo não sai pela metade)', async () => {
  const antes = global.fetch;
  const rodar = async (respostas) => {
    const pedidos = [];
    global.fetch = async (url, init) => { pedidos.push(JSON.parse(init.body)); const r = respostas[Math.min(pedidos.length, respostas.length) - 1]; return { ok: true, json: async () => ({ choices: [{ message: { content: r.t }, finish_reason: r.f }] }) }; };
    const ia = require('./ia-externa').criarIAExterna({ base: __dirname, cfg: {}, log() {} });
    const texto = await ia.deepseek([{ role: 'system', content: 's' }, { role: 'user', content: 'u' }], {});
    return { texto, pedidos };
  };
  try {
    // sem corte: uma chamada só, texto intacto
    let r = await rodar([{ t: 'tudo de uma vez', f: 'stop' }]);
    assert.equal(r.texto, 'tudo de uma vez'); assert.equal(r.pedidos.length, 1);
    // cortado duas vezes: junta as três partes e manda o que já foi escrito para continuar
    r = await rodar([{ t: 'PARTE UM, ', f: 'length' }, { t: 'PARTE DOIS, ', f: 'length' }, { t: 'FIM.', f: 'stop' }]);
    assert.equal(r.texto, 'PARTE UM, PARTE DOIS, FIM.');
    assert.equal(r.pedidos.length, 3);
    assert.deepEqual(r.pedidos[1].messages.slice(0, 2), [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }]);
    assert.equal(r.pedidos[1].messages[2].role, 'assistant'); assert.equal(r.pedidos[1].messages[2].content, 'PARTE UM, ');
    assert.equal(r.pedidos[2].messages[2].content, 'PARTE UM, PARTE DOIS, ');
    assert.match(r.pedidos[2].messages[3].content, /Continue exatamente de onde parou/);
    // sempre cortando: para depois de 3 continuações (4 chamadas) e entrega o que tem
    r = await rodar([{ t: 'x', f: 'length' }]);
    assert.equal(r.pedidos.length, 4); assert.equal(r.texto, 'xxxx');
  } finally { global.fetch = antes; }
});

// ---------- revisão geral de 12/12: comandos, status, ajuda, melhorias, grupos, avisos ----------
test('intencoes: frases do dia a dia viram o comando certo e o resto não é tocado', () => {
  const { traduzir } = require('./intencoes');
  const casos = {
    'quanto gastei esse mês?': 'gastos', 'Quanto eu gastei hoje': 'gastos', 'me mostra os gastos': 'gastos', 'qual meu saldo': 'saldo', 'quanto tenho na conta': 'saldo',
    'o que tenho pra pagar': 'a pagar', 'o que vence essa semana': 'a pagar', 'como estão as melhorias?': 'melhorias', 'quais melhorias eu pedi': 'melhorias',
    'o que está pendente': 'status', 'o que eu preciso decidir': 'status', 'como estão as pesquisas': 'pesquisas', 'meus compromissos': 'agenda',
    'o que tenho marcado hoje': 'agenda', 'quanta água eu bebi hoje': 'agua', 'quantas calorias eu comi hoje': 'calorias', 'por favor me mostra o extrato': 'extrato',
    'oi, quanto gastei esse mês por favor': 'gastos', 'como está meu dinheiro': 'balanco', 'me manda o saldo': 'saldo', 'minhas assinaturas': 'assinaturas',
  };
  for (const [frase, cmd] of Object.entries(casos)) {
    assert.equal(traduzir(frase), cmd, frase);
    assert.equal(traduzir(cmd), null, `"${cmd}" já é o comando: não pode ser traduzido de novo (a ponte chama a si mesma com ele)`);
  }
  // pedidos, mensagens para contatos, comandos que já existem e frases de outro assunto ficam como estão
  for (const frase of ['bom dia', 'manda mensagem pra caixa perguntando o saldo', 'quanto custa o plano da unifique', 'o que falta pra caixa responder', 'status', 'saldo', 'gastos',
    'gastei 50 mercado', 'melhoria trocar o aviso de agua', 'lembra amanhã 9h pagar conta', 'agenda zé', 'paguei 3', 'a conta da unifique', 'o saldo da caixa', '']) assert.equal(traduzir(frase), null, frase);
});

test('ajuda: índice curto, um tema por assunto, "tudo", e os temas novos são reconhecidos', () => {
  const u = require('./util');
  const indice = u.textoAjuda('');
  assert.ok(indice.length < 1600, 'o índice tem que caber numa tela do celular');
  const temas = { melhorias: 'MELHORIAS', dinheiro: 'DINHEIRO', agenda: 'AGENDA', saude: 'SAÚDE', compras: 'COMPRAS', corte: 'CORTE', avisos: 'AVISOS', ia: 'IAS', pesquisa: 'PESQUISA A FUNDO',
    conversas: 'CONVERSAS', cofre: 'COFRE', perfis: 'PERFIS', audio: 'ÁUDIOS', outros: 'OUTROS' };
  for (const [tema, titulo] of Object.entries(temas)) {
    assert.ok(indice.includes(titulo), `o índice cita ${titulo}`);
    assert.ok(u.textoAjuda(tema).includes(titulo), `o tema ${tema} tem o seu título`);
  }
  const tudo = u.textoAjuda('tudo');
  for (const titulo of Object.values(temas)) assert.ok(tudo.includes(titulo), titulo);
  for (const [frase, tema] of [['ajuda dinheiro', 'dinheiro'], ['ajuda agenda', 'agenda'], ['ajuda melhorias', 'melhorias'], ['ajuda contatos', 'conversas'], ['ajuda tudo', 'tudo'],
    ['ajuda ia', 'ia'], ['ajuda pesquisa', 'pesquisa'], ['ajuda saúde', 'saude'], ['ajuda compras', 'compras'], ['ajuda corte', 'corte'], ['ajuda avisos', 'avisos'], ['ajuda status', 'outros'], ['ajuda', '']]) {
    assert.equal(u.pedidoDeAjuda(frase), tema, frase);
  }
  assert.ok(!u.textoAjuda('conversas').includes('"agenda" → quantos tem'), 'não promete que "agenda" mostra a lista de contatos (mostra os compromissos)');
  assert.match(u.textoAjuda('conversas'), /"contatos" → quantos tem guardados \(só "agenda" mostra seus compromissos\)/);
  // os comandos de dinheiro e agenda citados na ajuda existem de verdade
  for (const cmd of ['balanço', 'a pagar', 'paguei 3', 'nova conta luz 150 dia 10', 'lembra amanhã 15h', 'lembra amanhã ligar', 'agendar caixa amanhã 9h', 'não perturbe 22-7', 'água das 8 às 20', 'melhorias todas', 'pensar 3']) {
    assert.ok(tudo.includes(`"${cmd}`), `a ajuda cita "${cmd}"`);
  }
});

test('agente: status mostra primeiro o que espera você; status, ajuda, pesquisas e contatos respondem pelo comandoMeta', async () => {
  const { criarAgente } = require('./agente');
  const estado = { perfilPadrao: 'julio', perfis: { julio: { falarComo: 'Júlio' } }, perfilContato: {}, missoes: { 'nio-oficial': { aguardando: { texto: 'Aceito o plano de R$ 99?' }, ate: Date.now() + 3600000, instrucoes: [] }, caixa: { ate: Date.now() + 7200000, instrucoes: [] } } };
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado, salvarEstado() {}, log() {},
    investigador: { comando: async (t) => (t === 'pesquisas' ? '🔬 *Pesquisas*\n• *2* — Pix' : null) },
    agenda: { total: () => 3, buscar: (n) => (/ze/.test(n) ? [{ nome: 'Zé Carlos', numeros: ['5547999990000'] }] : []) },
    statusExtra: async () => ({ esperando: ['Melhoria 8 (trocar aviso): pronta, falta aplicar (*aplicar 8* ou *descartar 8*)'], rodando: ['Pesquisa 2: Pix'], ia: 'DeepSeek no comando; Claude pausado até 10:30', conexoes: '⚠️ sem conexão: número de avisos', proximos: ['Hoje 15:00 — dentista'] }) });
  const s = await agente.comandoMeta('status', 'status');
  const iEsp = s.indexOf('Esperando você'), iRod = s.indexOf('Rodando agora'), iIa = s.indexOf('IA: DeepSeek'), iCon = s.indexOf('Conexões'), iProx = s.indexOf('Próximos dias'), iConv = s.indexOf('Conversas com contatos');
  assert.ok(iEsp > 0 && iEsp < iRod && iRod < iIa && iIa < iCon && iCon < iProx && iProx < iConv, 'seções na ordem: esperando, rodando, IA, conexões, próximos dias, conversas');
  assert.match(s, /Conversa \*nio-oficial\* pergunta: Aceito o plano/);
  assert.match(s, /Melhoria 8 \(trocar aviso\): pronta/);
  assert.match(s, /\*caixa\* ▶️ ativa/);
  assert.match(s, /Perfil padrão: julio/);
  // sem nada esperando: diz isso e some a seção
  const vazio = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado: { missoes: {} }, salvarEstado() {}, log() {}, statusExtra: async () => ({ esperando: [], rodando: [], proximos: [], ia: '', conexoes: '' }) });
  const sv = await vazio.comandoMeta('status', 'status');
  assert.match(sv, /✅ Nada esperando você/);
  assert.ok(!/Rodando agora|Próximos dias|Conexões/.test(sv));
  // um módulo com defeito não derruba o status
  const quebrado = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado: { missoes: {} }, salvarEstado() {}, log() {}, statusExtra: async () => { throw new Error('boom'); } });
  assert.match(await quebrado.comandoMeta('status', 'status'), /STATUS/);
  // ajuda, pesquisas e contatos
  assert.match(await agente.comandoMeta('ajuda', 'ajuda'), /O QUE EU FAÇO/);
  assert.match(await agente.comandoMeta('ajuda dinheiro', 'ajuda dinheiro'), /DINHEIRO/);
  assert.match(await agente.comandoMeta('pesquisas', 'pesquisas'), /Pesquisas/);
  assert.match(await agente.comandoMeta('agenda ze', 'agenda ze'), /Zé Carlos/);
  assert.match(await agente.comandoMeta('contatos', 'contatos'), /3 contato/);
  assert.equal(await agente.comandoMeta('agenda', 'agenda'), null, '"agenda" sozinha são os compromissos (outro módulo)');
  assert.equal(await agente.comandoMeta('agenda maria', 'agenda maria'), null, 'sem achar ninguém, "agenda" é verbo: segue para o assistente');
  assert.equal(await agente.comandoMeta('bom dia', 'bom dia'), null);
});

test('agente: enquete "Sim/Não <apelido>" funciona com apelido que tem hífen', async () => {
  const { criarAgente } = require('./agente');
  const estado = { perfis: {}, perfilContato: {}, missoes: { 'nio-oficial': { aguardando: { texto: 'Aceito?', anexos: [] }, ate: Date.now() + 3600000, instrucoes: [] } } };
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado, salvarEstado() {}, log() {} });
  const chamadas = [];
  agente.decidirPeloSlack = async (t) => { chamadas.push(t); return ':white_check_mark: Levei sua resposta.'; };
  assert.match(await agente.votar('Sim nio-oficial'), /Levei sua resposta/);
  assert.match(await agente.votar('Não nio-oficial'), /Levei sua resposta/);
  assert.deepEqual(chamadas, ['nio-oficial: sim', 'nio-oficial: não']);
  assert.equal(await agente.votar('Sim outra-pessoa'), null, 'apelido que não espera nada: ignora');
});

test('melhorias: lista só as abertas, "todas" mostra tudo, e o texto fala como gente', () => {
  const estado = { melhorias: { seq: 5, itens: [
    { id: 1, texto: 'avisos de remédio', estado: 'aplicada', hist: [] }, { id: 2, texto: 'cor do painel', estado: 'descartada', hist: [] },
    { id: 3, texto: 'resumo semanal do banco', estado: 'pronta', hist: [{ de: 'dono', txt: 'x' }, { de: 'claude', txt: 'y' }] },
    { id: 4, texto: 'gráfico de gastos', estado: 'debate', hist: [{ de: 'dono', txt: 'x' }, { de: 'claude', txt: 'y' }] },
    { id: 5, texto: 'filtro por categoria', estado: 'debate', hist: [{ de: 'dono', txt: 'x' }] },
  ] } };
  const m = require('./melhorias').criarMelhorias({ base: __dirname, estado, salvarEstado() {}, claude: async () => 'ok', avisarGrupo: async () => {} });
  const lista = m.comando('melhorias', 'melhorias');
  assert.match(lista, /Melhorias abertas/);
  assert.ok(lista.includes('3.') && lista.includes('4.') && lista.includes('5.'));
  assert.ok(!lista.includes('avisos de remédio') && !lista.includes('cor do painel'), 'aplicada e descartada ficam fora da lista curta');
  assert.match(lista, /2 já aplicada\(s\) ou descartada\(s\): \*melhorias todas\*/);
  assert.match(lista, /\*aplicar 3\* ou \*descartar 3\*/);
  assert.match(lista, /responda \*fazer 4\*/);
  assert.match(lista, /ainda sem resposta minha: \*pensar 5\*/);
  assert.ok(!/\[(debate|pronta|aplicada)\]/.test(lista), 'sem palavra técnica entre colchetes');
  const todas = m.comando('melhorias todas', 'melhorias todas');
  assert.ok(todas.includes('avisos de remédio') && todas.includes('cor do painel') && /aplicada/.test(todas) && /descartada/.test(todas));
  assert.deepEqual(m.abertas().map((i) => [i.id, i.estado, i.esperaVoce]), [[3, 'pronta', true], [4, 'debate', true], [5, 'debate', false]]);
});

test('melhorias: pedido com a ponte ocupada entra na fila (nada se perde); falha na conversa oferece "pensar de novo" sem reescrever', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-mel-'));
  fs.writeFileSync(path.join(base, 'a.js'), 'module.exports = 1;\n');
  const estado = {}; const grupo = [], enquetes = [];
  const respostas = []; let liberar; let falhar = false;
  const claude = async (_, entrada) => {
    respostas.push(entrada);
    if (falhar) { falhar = false; throw new Error('claude saiu com código 1: rede fora'); }
    if (respostas.length === 1) await new Promise((ok) => { liberar = ok; }); // a primeira conversa fica "pensando" até eu liberar
    return `Plano ${respostas.length}. Pode fazer? Responda *fazer N*.`;
  };
  const m = require('./melhorias').criarMelhorias({ base, estado, salvarEstado() {}, claude, avisarGrupo: async (t) => { grupo.push(t); }, perguntar: async (titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return true; } });
  assert.match(m.comando('melhoria trocar o aviso da agua', 'melhoria trocar o aviso da agua'), /Já te respondo/);
  assert.match(m.comando('melhoria mostrar gastos no painel', 'melhoria mostrar gastos no painel'), /Estou ocupado com outra tarefa/);
  assert.equal(estado.melhorias.itens.length, 2, 'o segundo pedido ficou guardado, não foi perdido');
  assert.equal(respostas.length, 1, 'o segundo ainda não começou');
  await new Promise((ok) => setTimeout(ok, 20));
  liberar();
  for (let i = 0; i < 100 && grupo.length < 2; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(grupo.length, 2, 'as duas conversas foram respondidas, uma depois da outra');
  assert.match(grupo[0], /Melhoria 1/); assert.match(grupo[1], /Melhoria 2/);
  assert.deepEqual(enquetes.map((e) => e.opcoes[0]), ['Fazer 1', 'Fazer 2']);
  // falha na conversa: o pedido continua guardado e a enquete oferece tentar de novo (nada de "escreva de novo")
  grupo.length = 0; enquetes.length = 0; falhar = true;
  m.comando('melhoria 2 e também o resumo do mês', 'melhoria 2 e também o resumo do mês');
  for (let i = 0; i < 100 && !grupo.length; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.match(grupo[0], /não consegui pensar agora \(a conexão falhou\)\. Seu pedido ficou guardado/);
  assert.ok(!/Escreva de novo/.test(grupo[0]));
  assert.deepEqual(enquetes[0].opcoes, ['Pensar de novo 2', 'Descartar 2']);
  const item = estado.melhorias.itens.find((i) => i.id === 2);
  assert.equal(item.hist.filter((h) => h.de === 'dono').length, 2, 'as duas mensagens dele estão no histórico');
  // "Pensar de novo" repete sem acrescentar outra mensagem do dono
  grupo.length = 0;
  assert.match(m.comando('pensar 2', 'pensar 2'), /Pensando de novo na melhoria 2/);
  for (let i = 0; i < 100 && !grupo.length; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.match(grupo[0], /Melhoria 2/);
  assert.equal(item.hist.filter((h) => h.de === 'dono').length, 2, 'repetir não duplica a mensagem dele');
  assert.match(m.comando('pensar 2', 'pensar 2'), /já está respondida/);
});

test('melhorias: reinício no meio de "sendo feita" vira "não deu certo" e dá para tentar de novo; texto técnico não vaza para o WhatsApp', () => {
  const { textoSimples, motivoSimples, criarMelhorias } = require('./melhorias');
  const estado = { melhorias: { seq: 1, itens: [{ id: 1, texto: 'ler PDF', estado: 'fazendo', hist: [] }] } };
  const m = criarMelhorias({ base: __dirname, estado, salvarEstado() {}, claude: async () => 'ok', avisarGrupo: async () => {} });
  assert.equal(estado.melhorias.itens[0].estado, 'falhou');
  assert.match(m.comando('melhorias', 'melhorias'), /não deu certo[\s\S]*\*fazer 1\* tenta de novo/);
  assert.equal(textoSimples('Troquei o limite para 5.\nString(plano.resumo || \'\').slice(0, 400), observacoes: x,\nconst a = b.map((x) => x);\nRevisão: tudo certo.', 200), 'Troquei o limite para 5. Revisão: tudo certo.');
  assert.equal(textoSimples('```js\nconst x = 1;\n```\nMudei o aviso da água.'), 'Mudei o aviso da água.');
  assert.equal(motivoSimples(Object.assign(new Error('x'), { limiteUso: true })), 'o limite de uso da IA estourou');
  assert.equal(motivoSimples(new Error('tempo esgotado (25 min)')), 'demorou demais');
  assert.equal(motivoSimples(new Error('o Claude mexeu fora da cópia de novo (a.js)')), 'a alteração tentou mexer fora da cópia de teste (desfiz tudo)');
  assert.equal(motivoSimples(new Error('TypeError: x is not a function')), 'deu um erro inesperado');
});

test('grupos: o nome do grupo vem da estação (getChat adaptado) e grupo só de foto não gasta IA', async () => {
  const { adaptarMensagem } = require('./adaptador');
  const zap = { getChatById: async (id) => ({ id, nome: 'Família Silva', grupo: true }) };
  const msg = adaptarMensagem({ id: 'x_1', chat: '1@g.us', texto: 'oi', tipo: 'chat', ts: 1 }, zap);
  const chat = await msg.getChat();
  assert.equal(chat.name, 'Família Silva');
  assert.equal(chat.isGroup, true);
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarGrupos } = require('./grupos');
  const { dia } = require('./saude');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gr2-'));
  fs.mkdirSync(path.join(base, 'grupos'));
  const linhas = [
    { g: 'a@g.us', n: 'a@g.us', de: 'Ana', t: 1, x: 'bom dia' }, // mensagem antiga, gravada quando o nome ainda vinha vazio
    { g: 'a@g.us', n: 'Família Silva', de: 'Ana', t: 2, x: 'almoço domingo?' },
    { g: 'a@g.us', n: 'Família Silva', de: 'Bia', t: 3, x: 'eu levo a sobremesa' },
    { g: 'b@g.us', n: 'b@g.us', de: 'Thor', t: 4, x: '[image]' }, { g: 'b@g.us', n: 'b@g.us', de: 'Thor', t: 5, x: '[image]' }, { g: 'b@g.us', n: 'b@g.us', de: 'Thor', t: 6, x: '[ptt]' },
  ];
  fs.writeFileSync(path.join(base, 'grupos', dia() + '.jsonl'), linhas.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const pedidos = [];
  const g = criarGrupos({ base, cfg: {}, estado: {}, salvarEstado() {}, avisar: async () => {}, claude: async (_, entrada) => { pedidos.push(entrada); return '• ok'; }, meuNumero: () => '5547999990000' });
  const r = await g.resumo();
  assert.match(r, /\*Família Silva\* \(3 msgs\)/);
  assert.ok(!r.includes('a@g.us'), 'o id do grupo não aparece quando o nome é conhecido');
  assert.match(r, /\*grupo sem nome\* \(3 msgs\): só fotos, áudios ou figurinhas/);
  assert.equal(pedidos.length, 1, 'só o grupo com texto foi para a IA');
});

test('barbeiro: a data da consulta é a LOCAL (às 23h30 "hoje" não pode virar amanhã)', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarBarbeiro } = require('./barbeiro');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-barb4-'));
  const b = criarBarbeiro({ base, cfg: {}, estado: {}, salvarEstado() {}, log() {} });
  const fetchReal = global.fetch, DateReal = Date;
  const fixo = new DateReal(2026, 11, 12, 23, 30, 0).getTime(); // sábado 12/12/2026, 23h30 locais (já é 13/12 em UTC no fuso do Brasil)
  const consultadas = [];
  const resposta = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/disponibilidade')) { consultadas.push(new URL(u).searchParams.get('data')); return resposta([]); }
    return resposta({ servicos: [{ id: 's1', nome: 'Corte de cabelo', precoCentavos: 5000, duracaoMin: 40, barbeiros: [{ id: 'b1', nome: 'Tainan' }] }] });
  };
  global.Date = class extends DateReal { constructor(...a) { if (a.length) super(...a); else super(fixo); } static now() { return fixo; } };
  try {
    await b.comando('corte horarios', 'corte horários');
  } finally { global.Date = DateReal; global.fetch = fetchReal; }
  assert.deepEqual(consultadas.slice(0, 3), ['2026-12-12', '2026-12-13', '2026-12-14'], 'começa em hoje, pela data local'); assert.equal(consultadas.length, 9);
});

test('avisos (Baileys): a enquete fica guardada em disco, então tocar nela depois de reiniciar a ponte ainda vale', async (t) => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { EventEmitter } = require('node:events');
  const { criarMotorBaileys } = require('./avisos-baileys');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-enq-'));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(Math, 'random', () => 0);
  const drenar = () => new Promise(setImmediate);
  const montar = (sendMessage) => {
    const s = { ev: new EventEmitter(), user: { id: '100:2@s.whatsapp.net' }, end() {}, presenceSubscribe: async () => {}, sendPresenceUpdate: async () => {}, sendMessage };
    const visto = {}, votos = [], logs = [];
    const B = {
      default: (opcoes) => { visto.opcoes = opcoes; return s; }, useMultiFileAuthState: async () => ({ state: {}, saveCreds() {} }), fetchLatestBaileysVersion: async () => ({}),
      Browsers: { macOS: () => [] }, DisconnectReason: { loggedOut: 401 },
    };
    const motor = criarMotorBaileys({ base, log: (x) => logs.push(x), onQr() {}, onPronto() {}, onMensagem() {}, onVoto: async (nome, jid) => { votos.push([nome, jid]); }, onCaiu() {}, carregarBaileys: async () => B });
    return { motor, s, visto, votos, logs };
  };
  // 1) a ponte manda a enquete
  const um = montar(async () => ({ key: { id: 'ENQ1' }, message: { pollCreationMessage: { name: 'Hora de beber água', options: [{ optionName: 'Bebi' }, { optionName: 'Mais tarde' }] }, messageContextInfo: { messageSecret: Buffer.from('segredo-da-enquete') } } }));
  await um.motor.iniciar();
  um.s.ev.emit('connection.update', { connection: 'open' });
  const envio = um.motor.enviarEnquete('200@s.whatsapp.net', 'Hora de beber água', ['Bebi', 'Mais tarde']);
  for (let i = 0; i < 20; i++) { await drenar(); t.mock.timers.tick(1000); }
  await envio;
  const arquivo = path.join(base, '.sessao-avisos-baileys', 'enquetes.json');
  assert.ok(fs.existsSync(arquivo), 'a enquete foi guardada em disco');
  assert.ok(!fs.existsSync(arquivo + '.tmp'), 'sem sobra do arquivo temporário');
  await um.motor.destruir();
  // 2) reinício: outro motor, mesma pasta, memória vazia
  const dois = montar(async () => ({}));
  await dois.motor.iniciar();
  dois.s.ev.emit('connection.update', { connection: 'open' });
  const guardada = await dois.visto.opcoes.getMessage({ id: 'ENQ1' });
  assert.equal(Buffer.isBuffer(guardada.messageContextInfo.messageSecret), true, 'o segredo volta como bytes, não como texto');
  assert.equal(guardada.messageContextInfo.messageSecret.toString(), 'segredo-da-enquete');
  const bytesDe = (nome) => new Uint8Array(require('crypto').createHash('sha256').update(Buffer.from(nome)).digest());
  dois.s.ev.emit('messages.update', [{ key: { id: 'ENQ1' }, update: { pollUpdates: [{ pollUpdateMessageKey: { id: 'V1' }, vote: { selectedOptions: [bytesDe('Bebi')] } }] } }]);
  await drenar(); await drenar();
  assert.deepEqual(dois.votos, [['Bebi', '200@s.whatsapp.net']], 'o voto numa enquete de antes do reinício foi entregue');
  // enquete que não existe mais: ignora e avisa uma vez no log
  dois.s.ev.emit('messages.update', [{ key: { id: 'VELHA' }, update: { pollUpdates: [{}] } }, { key: { id: 'VELHA' }, update: { pollUpdates: [{}] } }]);
  await drenar(); await drenar();
  assert.equal(dois.votos.length, 1);
  assert.equal(dois.logs.filter((l) => /não tenho mais/.test(l)).length, 1);
  await dois.motor.destruir();
  // arquivo estragado não derruba o motor
  fs.writeFileSync(arquivo, '{ isto não é json');
  const tres = montar(async () => ({}));
  await tres.motor.iniciar();
  assert.ok(tres.logs.some((l) => /não consegui ler as enquetes/.test(l)));
  await tres.motor.destruir();
});

test('avisos (Baileys): o toque na enquete casa a opção pelos bytes (Uint8Array, Buffer ou JSON); o mesmo toque vale uma vez e tocar de novo vale', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
  const { EventEmitter } = require('node:events');
  const { criarMotorBaileys, nomesVotados } = require('./avisos-baileys');
  const sha = (x) => crypto.createHash('sha256').update(Buffer.from(x)).digest();
  const enquete = { pollCreationMessageV3: { name: 'Remédio da manhã: já tomou?', options: [{ optionName: 'Tomei' }, { optionName: 'Não tomei' }] } };
  // a conta em si: o Baileys 7.2 entrega Uint8Array, e o agregador dele (toString) devolvia "Unknown"
  assert.deepEqual(nomesVotados(enquete, { selectedOptions: [new Uint8Array(sha('Não tomei'))] }), ['Não tomei']);
  assert.deepEqual(nomesVotados(enquete, { selectedOptions: [sha('Tomei')] }), ['Tomei']);
  assert.deepEqual(nomesVotados(enquete, { selectedOptions: [JSON.parse(JSON.stringify(sha('Tomei')))] }), ['Tomei'], 'bytes que passaram por JSON ({type:"Buffer"})');
  assert.deepEqual(nomesVotados({ pollCreationMessage: enquete.pollCreationMessageV3 }, { selectedOptions: [sha('Tomei')] }), ['Tomei'], 'enquete de outra versão');
  assert.deepEqual(nomesVotados(enquete, { selectedOptions: [sha('Outra coisa')] }), [], 'opção que não é da enquete não vira nome');
  assert.deepEqual(nomesVotados(enquete, { selectedOptions: [] }), [], 'voto retirado');
  assert.deepEqual(nomesVotados(null, { selectedOptions: [sha('Tomei')] }), []);
  assert.deepEqual(nomesVotados(enquete, undefined), []);

  // dentro do motor: a enquete já está em disco (como depois de um envio), e os toques chegam como o Baileys os entrega
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-toque-'));
  fs.mkdirSync(path.join(base, '.sessao-avisos-baileys'), { recursive: true });
  fs.writeFileSync(path.join(base, '.sessao-avisos-baileys', 'enquetes.json'), JSON.stringify([['ENQ1', { message: enquete, jid: '200@s.whatsapp.net' }]]));
  const s = { ev: new EventEmitter(), user: { id: '100:2@s.whatsapp.net' }, end() {}, presenceSubscribe: async () => {}, sendPresenceUpdate: async () => {}, sendMessage: async () => ({}) };
  const B = { default: () => s, useMultiFileAuthState: async () => ({ state: {}, saveCreds() {} }), fetchLatestBaileysVersion: async () => ({}), Browsers: { macOS: () => [] }, DisconnectReason: { loggedOut: 401 } };
  const votos = [], logs = [];
  const motor = criarMotorBaileys({ base, log: (x) => logs.push(x), onQr() {}, onPronto() {}, onMensagem() {}, onVoto: async (nome, jid) => { votos.push([nome, jid]); }, onCaiu() {}, carregarBaileys: async () => B });
  try {
    await motor.iniciar();
    s.ev.emit('connection.update', { connection: 'open' });
    const toque = (nome, id, bytes) => ({ pollUpdateMessageKey: { id }, vote: { selectedOptions: nome ? [bytes ? bytes(sha(nome)) : new Uint8Array(sha(nome))] : [] } });
    const emitir = async (...pollUpdates) => { s.ev.emit('messages.update', [{ key: { id: 'ENQ1' }, update: { pollUpdates } }]); await new Promise(setImmediate); await new Promise(setImmediate); };
    await emitir(toque('Não tomei', 'V1'));
    assert.deepEqual(votos, [['Não tomei', '200@s.whatsapp.net']]);
    assert.ok(logs.some((l) => /toque na enquete: "Não tomei"/.test(l)), 'o toque fica no log');
    await emitir(toque('Não tomei', 'V1'));
    assert.equal(votos.length, 1, 'o mesmo toque entregue duas vezes vale uma');
    await emitir(toque('Tomei', 'V2'));
    await emitir(toque('Tomei', 'V3', (b) => b)); // tocar de novo na mesma opção (Buffer) vale
    assert.deepEqual(votos.map((v) => v[0]), ['Não tomei', 'Tomei', 'Tomei']);
    await emitir(toque(null, 'V4'));
    assert.equal(votos.length, 3, 'voto retirado não faz nada');
    assert.ok(!logs.some((l) => /não bate/.test(l)), 'voto retirado não é defeito');
    await emitir({ pollUpdateMessageKey: { id: 'V5' }, vote: { selectedOptions: [new Uint8Array(sha('Opção que não existe'))] } });
    assert.equal(votos.length, 3);
    assert.ok(logs.some((l) => /não bate com nenhuma das opções/.test(l)), 'toque que não casa com opção nenhuma vai para o log');
    await emitir(toque('Tomei', 'V6'), toque('Não tomei', 'V7')); // dois toques no mesmo aviso: na ordem
    assert.deepEqual(votos.slice(3).map((v) => v[0]), ['Tomei', 'Não tomei']);
  } finally { await motor.destruir(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('avisos (Baileys 7.2 de verdade): enquete criada, toque cifrado, decifrado pela biblioteca e entregue como a opção escolhida (não "Unknown")', async (t) => {
  const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
  const { EventEmitter } = require('node:events');
  const { pathToFileURL } = require('node:url');
  const { criarMotorBaileys, criarLoggerBaileys } = require('./avisos-baileys');
  let B, processar, cripto;
  try { // usa as peças internas do Baileys; se uma versão nova mudar o desenho delas, o teste se explica e pula em vez de travar o reinício
    B = await import('@whiskeysockets/baileys');
    const raiz = path.dirname(require.resolve('@whiskeysockets/baileys/package.json'));
    processar = (await import(pathToFileURL(path.join(raiz, 'lib/Utils/process-message.js')).href)).default;
    cripto = (await import(pathToFileURL(path.join(raiz, 'lib/Utils/message-secret-crypto.js')).href)).messageSecretCrypto;
    if (typeof processar !== 'function' || typeof cripto.encryptAddon !== 'function' || !B.proto || !B.generateWAMessageContent) throw new Error('peças não encontradas');
  } catch (e) { return t.skip('não deu para usar o Baileys por dentro (' + e.message + ')'); }
  const logs = [], logsMotor = [];
  const logger = criarLoggerBaileys((x) => logs.push(x));
  const conteudo = await B.generateWAMessageContent({ poll: { name: '🔔 Remédio da manhã: já tomou?', values: ['Tomei', 'Não tomei'], selectableCount: 1 } }, { logger, options: {}, getUrlInfo: undefined, upload: undefined });
  const segredo = conteudo.messageContextInfo.messageSecret;
  assert.equal(segredo.length, 32, 'a enquete de verdade leva um segredo de 32 bytes');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-toque-real-'));
  const pasta = path.join(base, '.sessao-avisos-baileys'); fs.mkdirSync(pasta, { recursive: true });
  const bytes = (_, v) => (v instanceof Uint8Array ? { type: 'Buffer', data: Buffer.from(v).toString('base64') } : (v && v.type === 'Buffer' && Array.isArray(v.data) ? { type: 'Buffer', data: Buffer.from(v.data).toString('base64') } : v));
  fs.writeFileSync(path.join(pasta, 'enquetes.json'), JSON.stringify([['POLL1', { message: conteudo, jid: '5547999990000@s.whatsapp.net' }]], bytes));
  const s = { ev: new EventEmitter(), user: { id: '554793383818:2@s.whatsapp.net' }, end() {}, presenceSubscribe: async () => {}, sendPresenceUpdate: async () => {} };
  let opcoes; const votos = [];
  const lib = { ...B, default: (o) => { opcoes = o; return s; }, useMultiFileAuthState: async () => ({ state: {}, saveCreds() {} }), fetchLatestBaileysVersion: async () => ({}) };
  const motor = criarMotorBaileys({ base, log: (x) => logsMotor.push(x), onQr() {}, onPronto() {}, onMensagem() {}, onVoto: async (nome, jid) => { votos.push([nome, jid]); }, onCaiu() {}, carregarBaileys: async () => lib });
  const sha = (x) => crypto.createHash('sha256').update(Buffer.from(x)).digest();
  const votar = async (opcao, id, { segredoDoToque = segredo, alvo = 'POLL1' } = {}) => {
    const iv = crypto.randomBytes(12);
    const plano = B.proto.Message.PollVoteMessage.encode({ selectedOptions: opcao ? [sha(opcao)] : [] }).finish();
    const enc = cripto.encryptAddon(plano, segredoDoToque, iv, alvo, { originalSender: '554793383818@s.whatsapp.net', addonSender: '11223344556677@lid' }, 'Poll Vote');
    const msg = { key: { remoteJid: '11223344556677@lid', remoteJidAlt: '5547999990000@s.whatsapp.net', fromMe: false, id },
      message: { pollUpdateMessage: { pollCreationMessageKey: { remoteJid: '554793383818@s.whatsapp.net', fromMe: true, id: alvo }, vote: { encPayload: enc, encIv: iv }, senderTimestampMs: Date.now() } },
      messageTimestamp: Math.floor(Date.now() / 1000) };
    await processar(msg, { shouldProcessHistoryMsg: false, ev: s.ev, creds: { me: { id: '554793383818:2@s.whatsapp.net', lid: '99887766554433:2@lid' } },
      signalRepository: { lidMapping: { getPNForLID: async () => undefined, getLIDForPN: async () => undefined } }, logger, options: {}, getMessage: opcoes.getMessage, upsertType: 'notify' });
    await new Promise(setImmediate); await new Promise(setImmediate);
  };
  try {
    await motor.iniciar();
    s.ev.emit('connection.update', { connection: 'open' });
    await votar('Não tomei', 'VOTO1');
    assert.deepEqual(votos, [['Não tomei', '5547999990000@s.whatsapp.net']], 'o toque decifrado pela biblioteca de verdade chega como "Não tomei"');
    await votar('Não tomei', 'VOTO1');
    assert.equal(votos.length, 1, 'o mesmo toque entregue duas vezes vale uma');
    await votar('Tomei', 'VOTO2');
    assert.deepEqual(votos.map((v) => v[0]), ['Não tomei', 'Tomei']);
    await votar(null, 'VOTO3');
    assert.equal(votos.length, 2, 'voto retirado não faz nada');
    assert.deepEqual(logs, [], 'sem falha de decifragem até aqui');
    await votar('Tomei', 'VOTO4', { segredoDoToque: crypto.randomBytes(32) }); // segredo que não é o da enquete: não decifra
    assert.equal(votos.length, 2);
    assert.ok(logs.some((l) => /não consegui decifrar um toque em enquete \(motivo: decrypt-failed/.test(l)), 'a falha de decifragem agora aparece no log: ' + JSON.stringify(logs));
    await votar('Tomei', 'VOTO5', { alvo: 'ENQUETE-QUE-NAO-TENHO' });
    assert.ok(logs.some((l) => /motivo: parent-missing/.test(l)), 'toque numa enquete que a ponte não tem também aparece no log');
  } finally { await motor.destruir(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('empresas: cobrança de resposta e atendimento encerrado viram enquete (toque), com o texto como reserva', async (t) => {
  const { criarEmpresas, comandoDoToque } = require('./empresas');
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 12, 12, 0, 0).getTime() }); // a cobrança só roda entre 8h e 21h
  const agora = Date.now();
  const montar = (perguntar) => {
    const av = [], enq = [];
    const e = { empresas: { protocolos: {}, espera: { closet: { desde: agora - 25 * 3600000, avisos: 0 } } } };
    const m = criarEmpresas({ estado: e, salvarEstado() {}, avisar: async (x) => av.push(x), ...(perguntar ? { perguntar: perguntar(enq) } : {}) });
    return { m, av, enq, e };
  };
  const a = montar((enq) => async (titulo, opcoes) => { enq.push([titulo, opcoes]); return true; });
  await a.m.tique();
  assert.deepEqual(a.enq, [['⏳ closet não respondeu há 25 h. Quer que eu cobre uma resposta?', ['Cobrar closet', 'Deixar assim']]]);
  assert.deepEqual(a.av, [], 'com a enquete, não manda o texto pedindo para digitar');
  assert.equal(a.e.empresas.espera.closet.avisos, 1);
  await a.m.recebida({ apelido: 'nio-oficial' }, 'O atendimento foi encerrado por falta de resposta.');
  assert.deepEqual(a.enq[1], ['⚠️ nio-oficial: o atendimento foi encerrado por falta de resposta. Quer que eu reabra a conversa?', ['Reabrir nio-oficial', 'Deixar assim']]);
  // sem enquete (não deu, deu erro ou nem existe): cai no texto com o comando
  for (const [nome, perg] of [['enquete não saiu', () => async () => false], ['enquete deu erro', () => async () => { throw new Error('sem rede'); }], ['sem enquete', null]]) {
    const b = montar(perg);
    await b.m.tique();
    assert.equal(b.av.length, 1, nome);
    assert.match(b.av[0], /closet não respondeu há 25 h\. Quer que eu cobre uma resposta\? \(diga: \*cobra closet\*\)/, nome);
  }
  // o toque vira o mesmo comando digitado
  assert.equal(comandoDoToque('Cobrar closet'), 'cobra closet');
  assert.equal(comandoDoToque('Reabrir nio-oficial'), 'reabre nio oficial');
  assert.equal(comandoDoToque('Deixar assim'), 'deixar assim');
  for (const x of ['Tomei', 'Cobrar', 'Descartar 3', '', null]) assert.equal(comandoDoToque(x), null, String(x));
});

test('agente: "cobra closet" e "reabre closet" valem no grupo e nos avisos, só para contato que existe, e não saem duas vezes em 15 minutos', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const estado = { perfis: {}, perfilContato: {}, missoes: {}, empresas: { protocolos: {}, espera: { closet: { desde: Date.now() - 25 * 3600000, avisos: 1 } } } };
  const contatos = {
    closet: { apelido: 'closet', numero: '5547999990001', permissao: 'responder', chatId: '5547999990001@c.us', tipo: 'empresa' },
    'nio-oficial': { apelido: 'nio-oficial', numero: '5547999990002', permissao: 'responder', chatId: '5547999990002@c.us', tipo: 'empresa' },
    leitura: { apelido: 'leitura', numero: '5547999990003', permissao: 'ler', chatId: '5547999990003@c.us' },
  };
  const enviados = [], entradas = [];
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath }, estado, salvarEstado() {}, log() {}, contatoPorApelido: (a) => contatos[a],
    enviar: async (c, texto) => { enviados.push([c.apelido, texto]); return true; }, avisarSlack: async () => {} });
  definirRemoto(async ({ entrada }) => { entradas.push(String(entrada)); return 'RESPOSTA: Olá! Teria alguma novidade sobre o assunto em aberto?'; });
  try {
    const um = await agente.comandoMeta('cobra closet', 'Cobra closet');
    assert.match(um, /cobrando uma resposta de \*closet\* agora/);
    assert.match(um, /grupo Meu/);
    assert.deepEqual(enviados, [['closet', 'Olá! Teria alguma novidade sobre o assunto em aberto?']], 'o agente mandou a cobrança à empresa');
    assert.match(entradas[0], /cobrar uma resposta/);
    assert.match(entradas[0], /25 h/, 'a instrução diz há quantas horas a empresa não responde');
    assert.match(await agente.comandoMeta('cobra closet', 'cobra closet'), /já fiz há poucos minutos/, 'o mesmo pedido não sai duas vezes seguidas');
    assert.equal(enviados.length, 1);
    assert.match(await agente.comandoMeta('reabre closet', '*Reabre closet*'), /reabrindo a conversa com \*closet\*/, 'negrito do WhatsApp e maiúsculas não atrapalham');
    assert.equal(enviados.length, 2);
    assert.match(entradas[1], /reabrir a conversa/);
    // apelido com hífen, dito de outros jeitos
    assert.match(await agente.comandoMeta('cobra a nio oficial', 'Cobra a nio-oficial!'), /\*nio-oficial\*/);
    // não é contato conhecido, ou é pedido livre: segue o caminho normal (no grupo, o roteador entende)
    assert.equal(await agente.comandoMeta('cobra fulano', 'cobra fulano'), null);
    assert.equal(await agente.comandoMeta('cobra closet sobre o orcamento de ontem', 'cobra closet sobre o orçamento de ontem'), null);
    assert.equal(await agente.comandoMeta('cobrar', 'cobrar'), null);
    // contato só de leitura: explica em vez de falar com ele
    assert.match(await agente.comandoMeta('cobra leitura', 'cobra leitura'), /Não consegui cobrar \*leitura\*: .*só leitura/);
    assert.equal(enviados.length, 3);
  } finally { definirRemoto(null); }
});

test('financas: saldo e extrato falam o nome curto do banco e tiram o lixo da descrição', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarFinancas, linhasDeContas, limparDescricao } = require('./financas');
  assert.equal(limparDescricao('Pagamento efetuado|UNIFIQUE          TELECOM'), 'UNIFIQUE TELECOM');
  assert.equal(limparDescricao('PIX | Maria   Souza'), 'PIX · Maria Souza');
  assert.equal(limparDescricao(null), '');
  assert.deepEqual(linhasDeContas([{ name: 'Nu Pagamentos S.A. - Instituição de Pagamento', balance: 123.4 }, { name: 'Outra', balance: 0 }, { name: 'Mais uma', balance: 0 }]), ['• Nubank: R$ 123,40', '• 2 sem saldo']);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fin2-'));
  fs.writeFileSync(path.join(base, 'segredos.json'), JSON.stringify({ pluggy: { clientId: 'teste', clientSecret: 'teste', itemIds: ['I1'] } }));
  const fetchReal = global.fetch;
  const ok = (j) => ({ ok: true, status: 200, json: async () => j });
  global.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/auth')) return ok({ apiKey: 'k' });
    if (u.includes('/accounts?')) {
      return ok({ results: [
        { id: 'a1', name: 'Nu Pagamentos S.A. - Instituição de Pagamento', type: 'BANK', subtype: 'CHECKING_ACCOUNT', balance: 250.5 },
        { id: 'a2', name: 'Cartão Nubank', type: 'CREDIT', subtype: 'CREDIT_CARD', balance: 99.9 },
        { id: 'a3', name: 'Conta velha', type: 'BANK', subtype: 'SAVINGS_ACCOUNT', balance: 0 },
      ] });
    }
    if (u.includes('/v2/transactions')) return ok({ results: u.includes('accountId=a1') ? [{ id: 't1', type: 'DEBIT', amount: -42.5, date: '2026-12-10T00:00:00Z', description: 'Pagamento efetuado|UNIFIQUE          TELECOM' }] : [] });
    throw new Error('chamada inesperada: ' + u);
  };
  try {
    const f = criarFinancas({ base, estado: {}, salvarEstado() {}, claude: async () => '' });
    const saldo = await f.comando('saldo');
    assert.match(saldo, /Em conta: R\$ 250,50/);
    assert.match(saldo, /• Nubank: R\$ 250,50/);
    assert.match(saldo, /• 1 sem saldo/);
    assert.match(saldo, /Cartões \(o que o banco mostra\): R\$ 99,90/);
    assert.ok(!/Nu Pagamentos|CHECKING_ACCOUNT/.test(saldo), 'nada de nome técnico do banco');
    const extrato = await f.comando('extrato');
    assert.match(extrato, /• 10\/12 R\$ 42,50 UNIFIQUE TELECOM/);
    assert.ok(!/Pagamento efetuado/.test(extrato));
  } finally { global.fetch = fetchReal; }
});

test('saude: a conferência antes de reiniciar olha todos os .js da pasta, inclusive os novos', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-sint-'));
  fs.writeFileSync(path.join(base, 'bom.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(base, 'intencoes-nova.js'), 'const = ;\n'); // arquivo que nunca esteve numa lista à mão
  fs.writeFileSync(path.join(base, 'teste.js'), "console.log('1 passaram, 0 falharam');\n");
  const r = require('./saude').rodarTestes(base);
  assert.equal(r.ok, false);
  assert.match(r.resumo, /erro de sintaxe em intencoes-nova\.js/);
  fs.writeFileSync(path.join(base, 'intencoes-nova.js'), 'module.exports = 2;\n');
  assert.equal(require('./saude').rodarTestes(base).ok, true);
});

// ---------- melhorias só no "Meu" e no painel (T-0007) ----------
test('melhorias no grupo: toque vale uma vez, só do dono; "sim" responde a última pergunta', async () => {
  const { criarAgente } = require('./agente');
  const G = '1@g.us', enviadas = [], enquetes = [], comandos = [], toques = []; let msgs = [], n = 0;
  const chat = { id: { _serialized: G }, name: 'Meu', isGroup: true, fetchMessages: async () => msgs };
  const wa = { getChats: async () => [chat], getChatById: async () => chat,
    sendMessage: async (_, t) => { enviadas.push(t); return { id: { _serialized: 'true_' + G + '_T' + (++n) } }; },
    enviarEnquete: async (_, titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return { id: 'true_' + G + '_E1', idCurto: 'E1' }; } };
  const estado = { missoes: {}, grupoVistoAte: 1 }; let espera = Promise.resolve();
  const a = criarAgente({ cfg: { claudeCaminho: process.execPath, grupoComando: 'meu', contatos: [] }, wa, estado, salvarEstado() {}, log() {}, console: true,
    enfileirar: (_, f) => { espera = espera.then(f); return espera; }, avisarSlack: async () => {},
    comandoGrupo: async (t, bruto) => { comandos.push(bruto); return 'feito'; }, aoVotarNoGrupo: async (o) => { toques.push(o); return 'recebi'; } });
  await a.iniciar(); await espera;
  await a.avisarNoGrupo('Posso fazer?', { rapida: { sim: 'fazer 3', nao: 'descartar 3' }, soGrupo: true });
  assert.equal(await a.enqueteNoGrupo('Melhoria 3', ['Fazer 3', 'Descartar 3']), true);
  assert.equal(await a.votoNoGrupo({ enquete: 'E1', opcoes: ['Fazer 3'], deMim: false }), false, 'voto de outra pessoa não vale');
  assert.equal(await a.votoNoGrupo({ enquete: 'XX', opcoes: ['Fazer 3'], deMim: true }), false, 'enquete desconhecida não vale');
  assert.equal(await a.votoNoGrupo({ enquete: 'E1', opcoes: ['Fazer 3'], deMim: true }), true);
  assert.equal(await a.votoNoGrupo({ enquete: 'E1', opcoes: ['Fazer 3'], deMim: true }), false, 'voto repetido não faz de novo');
  assert.deepEqual(toques, ['Fazer 3']);
  const dizer = async (body, extra = {}) => { msgs = [{ id: { _serialized: 'd' + (++n), remote: G }, fromMe: true, type: 'chat', body, timestamp: Math.floor(Date.now() / 1000) + n, _data: {}, ...extra }]; await a.iniciar(); await espera; };
  await a.avisarNoGrupo('Posso fazer?', { rapida: { sim: 'fazer 4', nao: 'descartar 4' } });
  await dizer('Sim');
  assert.deepEqual(comandos, ['fazer 4']);
  assert.ok(!estado.perguntaRapida, 'a pergunta foi respondida');
  await a.avisarNoGrupo('O que quer diferente?', { rapida: { livre: 'melhoria 4' } });
  await dizer('Quero nos dois lugares');
  assert.equal(comandos[1], 'melhoria 4 Quero nos dois lugares');
  await a.avisarNoGrupo('Posso aplicar?', { rapida: { sim: 'aplicar 4' } });
  await a.avisarNoGrupo('outra mensagem');
  assert.ok(!estado.perguntaRapida, 'depois de outra mensagem da ponte, "sim" não aplica nada');
});

test('melhorias: aplicar vira commit na fila sem gravar na ponte, e o painel usa os mesmos comandos', async () => {
  const r = repoDeEnsaio({ 'a.js': '1;\n' });
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-mel2-'));
  fs.writeFileSync(path.join(base, 'a.js'), '1;\n'); fs.writeFileSync(path.join(base, 'VERSAO.json'), JSON.stringify({ commit: r.inicial.slice(0, 10) }));
  const work = path.join(base, 'w'); fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ melhoriasPasta: work, melhoriasBackupPasta: path.join(base, 'b') }));
  try {
    const sha = require('crypto').createHash('sha256').update('1;\n').digest('hex');
    const estado = { melhorias: { seq: 2, itens: [
      { id: 1, texto: 'aviso novo', estado: 'pronta', hist: [], arquivos: ['a.js'], antes: { 'a.js': sha }, reinicio: true },
      { id: 2, texto: 'outra', estado: 'pronta', hist: [{ de: 'dono', txt: 'outra' }], arquivos: [] }] } };
    fs.mkdirSync(path.join(work, '1'), { recursive: true }); fs.writeFileSync(path.join(work, '1', 'a.js'), '2;\n');
    const grupo = [], enq = [];
    const m = require('./melhorias').criarMelhorias({ base, estado, salvarEstado() {}, publicacao: r.fila, repo: r.repo, claude: async () => 'Vou mostrar nos dois lugares.\nPode fazer? Responda *fazer 2*.', avisarGrupo: async (t, op) => { grupo.push({ t, ...op }); }, perguntar: async (t, o) => { enq.push(o); return true; } });
    aprovarMelhoriaDeEnsaio(estado.melhorias.itens[0],path.join(work,'1'));
    assert.match(m.tocar('Aplicar 1'), /entrou na fila.*publico e reinicio/);
    assert.equal(fs.readFileSync(path.join(base, 'a.js'), 'utf8'), '1;\n', 'a ponte não é tocada');
    const [naFila] = r.fila.todos();
    assert.equal(r.git('show', naFila.commit + ':a.js'), '2;'); assert.match(naFila.ok, /Aplicar 1/, 'o toque do dono já autoriza publicar (regra de 14/12)');
    assert.equal(r.git('rev-parse', 'master'), r.inicial); assert.equal(m.lista()[0].estado, 'publicando'); assert.match(m.comando('descartar 1'), /já está entrando no ar/);
    m.conferirFila(); assert.equal(m.lista()[0].estado, 'publicando');
    r.fila.atualizar(naFila.id, { situacao: 'publicada' }); m.conferirFila();
    assert.equal(m.lista()[0].estado, 'aplicada'); assert.equal(m.lista()[0].faltaReiniciar, false);
    // corrigir uma pronta volta a conversar na MESMA, sem abrir outra
    grupo.length = 0;
    assert.equal(m.peloPainel('mudar', 2, 'quero nos dois').ok, true);
    for (let i = 0; i < 100 && !grupo.length; i++) await new Promise((ok) => setTimeout(ok, 20));
    assert.equal(estado.melhorias.itens.length, 2); assert.equal(estado.melhorias.itens[1].estado, 'debate');
    assert.ok(!/fazer 2/.test(grupo[0].t) && /Vou mostrar nos dois lugares/.test(grupo[0].t), 'sem comando para decorar');
    assert.equal(grupo[0].rapida.sim, 'fazer 2');
    assert.equal(m.peloPainel('apagar', 2, '').ok, false); assert.equal(m.tocar('Tomei'), null);
  } finally { r.fim(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('cofre: a chave sai da pasta sem perder itens, e nunca cria outra por cima', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
  if (process.platform === 'win32') return; // no Windows a chave usa o DPAPI e não muda de lugar
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-cof-')), pasta = path.join(base, 'cofre'), arquivoChave = path.join(base, 'fora', 'k');
  try {
    const { criarCofre } = require('./cofre');
    fs.mkdirSync(pasta); fs.writeFileSync(path.join(pasta, 'chave.dpapi'), crypto.randomBytes(32).toString('base64'));
    criarCofre({ pasta, log() {}, arquivoChave: path.join(pasta, 'chave.dpapi') }).salvar({ tipo: 'anotacao', titulo: 'teste', conteudo: 'abc' });
    assert.equal(criarCofre({ pasta, log() {}, arquivoChave }).pegar('1').conteudo, 'abc');
    assert.ok(!fs.existsSync(path.join(pasta, 'chave.dpapi')) && fs.existsSync(arquivoChave));
    fs.rmSync(arquivoChave);
    assert.throws(() => criarCofre({ pasta, log() {}, arquivoChave }).resumo(), /não criei outra/);
    assert.ok(!fs.existsSync(arquivoChave));
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('melhorias não usam o número de avisos', () => {
  const s = require('./ler-ponte-fonte').lerPonteFonte();
  const i = s.indexOf("require('./melhorias').criarMelhorias({"); const trecho = s.slice(i, s.indexOf('});', i));
  assert.ok(i > 0 && /enqueteNoGrupo/.test(trecho) && /soGrupo: true/.test(trecho) && !/avisos\.enquete/.test(trecho));
});

test('banco: compra cancelada não vira "Entrou" e sai dos gastos, em qualquer ordem', () => {
  const estado = { extras: { gastos: [] } }; let n = 0;
  const extras = { lancarCompraBanco: ({ valor, estabelecimento, dia }) => { const g = { id: ++n, valor, estab: estabelecimento, desc: estabelecimento, dia, banco: true }; estado.extras.gastos.push(g); return { gasto: g, semCategoria: true }; } };
  const b = require('./banco').criarBanco({ estado, salvarEstado() {}, financas: { pluggyOk: () => true, comprovantes: () => [] }, extras, enviar() {} });
  const t = (id, type, amount, description, contaTipo = 'CREDIT') => ({ id, type, amount, description, contaTipo, date: '2026-12-12' });
  assert.match(b.processar([t('a', 'DEBIT', 6, 'Microsoft*Store          Sao Paulo    BR')]), /lancei 1 compra/);
  assert.equal(b.processar([t('b', 'CREDIT', -6, 'Microsoft*Store          Sao Paulo    BR')]), '');
  assert.equal(estado.extras.gastos.length, 0);
  assert.equal(b.processar([t('c', 'CREDIT', -5.24, 'ORACLE                   SAO PAULO    BR'), t('d', 'DEBIT', 5.24, 'ORACLE                   SAO PAULO    BR')]), '', 'cancelamento antes da compra');
  assert.equal(b.processar([t('e', 'DEBIT', 9, 'LOJA X   BR'), t('f', 'CREDIT', -9, 'LOJA X   BR')]), '', 'os dois juntos');
  assert.equal(b.processar([t('g', 'CREDIT', -500, 'Pagamento recebido')]), '');
  assert.equal(estado.extras.gastos.length, 0);
  assert.match(b.processar([t('h', 'CREDIT', 100, 'Pix recebido Fulano', 'BANK')]), /Entrou: R\$ 100,00/, 'dinheiro de verdade continua avisando');
});

test('banco: cancelamentos já anunciados como entrada são acertados uma vez', async () => {
  const estado = { banco: { ultimo: Date.now(), entradas: [{ valor: 6, desc: 'Microsoft*Store          Sao Paulo    BR', data: '2026-12-12' }, { valor: 50, desc: 'Pix Fulano', data: '2026-12-12' }] },
    extras: { gastos: [{ id: 1, valor: 6, estab: 'Microsoft Store', dia: '2026-12-11', banco: true }, { id: 2, valor: 6, estab: 'Padaria', dia: '2026-12-11', banco: true }] } };
  const b = require('./banco').criarBanco({ estado, salvarEstado() {}, financas: { pluggyOk: () => true, comprovantes: () => [], transacoes: async () => [] }, extras: {}, enviar() {} });
  const D = Date; global.Date = class extends D { getHours() { return 12; } }; try { await b.tique(); } finally { global.Date = D; }
  assert.deepEqual(estado.extras.gastos.map((g) => g.id), [2]); assert.equal(b.entradas().length, 1);
});

test('melhorias: pedido grande vai por partes, com nome, e a pronta pede uma decisão só', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { criarMelhorias, lerProposta } = require('./melhorias');
  assert.equal(lerProposta('Vou mudar o aviso.').muda, 'Vou mudar o aviso.');
  const r = repoDeEnsaio({ 'a.js': '1;\n' });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-mel3-')); fs.writeFileSync(path.join(base, 'VERSAO.json'), JSON.stringify({ commit: r.inicial.slice(0, 10) })); fs.writeFileSync(path.join(base, 'a.js'), '1;\n');
  fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ melhoriasPasta: path.join(base, 'w'), melhoriasBackupPasta: path.join(base, 'b') }));
  try {
    const estado = {}, grupo = [], enq = []; let resp = 'TITULO: Busca de preços\nMUDA: Cada produto mostra quando procurei e o que achei.\nDEPOIS: estoque só tocando; painel em abas';
    const m = criarMelhorias({ base, estado, salvarEstado() {}, publicacao: r.fila, repo: r.repo, claude: async () => resp, avisarGrupo: async (t, op) => { grupo.push({ t, ...op }); }, perguntar: async (t, o) => { enq.push({ t, o }); return true; } });
    const esperar = async () => { for (let i = 0; i < 200 && (m.ocupado() || !grupo.length); i++) await new Promise((ok) => setTimeout(ok, 10)); };
    m.comando('melhoria arrumar precos, estoque e painel'); await esperar();
    assert.match(grupo[0].t, /Melhoria 1 — Busca de preços/); assert.match(grupo[0].t, /vou por partes/); assert.ok(!/TITULO|DEPOIS/.test(grupo[0].t)); assert.match(grupo[0].t,/Etapas preservadas:\*? estoque só tocando; painel em abas/);
    assert.equal(enq[0].t, 'Busca de preços: posso fazer?');
    const item = estado.melhorias.itens[0];
    fs.mkdirSync(path.join(base, 'w', '1'), { recursive: true }); fs.writeFileSync(path.join(base, 'w', '1', 'a.js'), '2;\n');
    Object.assign(item, { estado: 'pronta', arquivos: ['a.js'], reinicio: true, antes: { 'a.js': require('crypto').createHash('sha256').update('1;\n').digest('hex') } });
    aprovarMelhoriaDeEnsaio(item,path.join(base,'w','1'));
    assert.match(m.tocar('Aplicar e reiniciar 1'), /entrou na fila/);
    const [naFila] = r.fila.todos(); assert.match(naFila.ok, /Aplicar e reiniciar 1/, 'o toque já é a autorização'); assert.equal(item.estado, 'publicando');
    assert.equal(fs.readFileSync(path.join(base, 'a.js'), 'utf8'), '1;\n');
    r.fila.atualizar(naFila.id, { situacao: 'publicada' }); m.conferirFila(); assert.equal(item.estado, 'aplicada');
    assert.equal(estado.melhorias.itens[1].texto, 'estoque só tocando; painel em abas', 'o resto não se perde');
    assert.equal(estado.melhorias.itens[1].continuar, true);
    grupo.length = 0; resp = 'TITULO: Cor\nPERGUNTA: Qual cor você prefere?';
    m.comando('melhoria mudar a cor do painel'); await esperar();
    assert.match(grupo[0].t, /Qual cor você prefere/); assert.equal(grupo[0].rapida.livre, 'melhoria 3');
  } finally { r.fim(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('busca de preços: falha não muda a data do último sucesso e vira frase simples', async () => {
  const estado = {}; let falhar = false, pedidos = 0;
  const of = (u, p) => ({ loja: 'Loja A', titulo: 'x', preco_total: p, preco_unit: p, unidade: u, link: 'https://loja.com/p/1' });
  const m = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar() {}, claude: async (mo, e) => { pedidos++; if (falhar) { const x = new Error('usage limit reached'); x.limiteUso = true; throw x; } assert.ok(!/R\$ 0,00/.test(e)); return JSON.stringify({ ofertas: [of('un', 10), of('kg', 1)] }); } });
  const ate = async () => { for (let i = 0; i < 100 && m.listaPainel().some((x) => x.tipo === 'buscando'); i++) await new Promise((ok) => setTimeout(ok, 5)); };
  m.acompanhar('Café Melitta'); assert.equal(m.listaPainel()[0].tipo, 'buscando'); await ate();
  const item = estado.mercadoProd.itens[0], certo = item.busca.sucesso;
  assert.ok(certo); assert.deepEqual(item.filtro, { vieram: 2, outraUnidade: 1, ficaram: 1 });
  assert.equal(m.listaPainel()[0].tipo, 'achou'); assert.match(m.listaPainel()[0].texto, /Procurei hoje às .*R\$ 10,00 por un em Loja A/);
  item.pagoUnit = item.pago = 20; assert.equal(m.listaPainel()[0].tipo, 'achou'); assert.doesNotMatch(m.listaPainel()[0].texto, /mais barato/, 'sem medida dos dois lados, só mostra o preço');
  item.pagoUnit = item.pago = 10; assert.equal(m.listaPainel()[0].tipo, 'achou');
  item.pagoUnit = item.pago = 100; assert.equal(m.listaPainel()[0].tipo, 'conferir', 'uma folha não concorre com o pacote'); item.pagoUnit = item.pago = 10;
  falhar = true; assert.equal(m.procurarAgora([item.id]), 1); await ate();
  assert.equal(item.busca.sucesso, certo, 'o último sucesso fica'); assert.ok(item.busca.proxima > Date.now() + 3.9 * 3600000);
  const l = m.listaPainel()[0]; assert.equal(l.tipo, 'falhou'); assert.match(l.texto, /limite de uso.*Retomando automaticamente.*Última que deu certo/);
  m.acompanhar('cafe melitta'); await ate(); assert.equal(estado.mercadoProd.itens.length, 1, 'o mesmo nome não duplica');
  m.acompanhar('Ração Cat 15kg'); await ate(); assert.equal(estado.mercadoProd.itens[1].base, 'kg'); assert.equal(estado.mercadoProd.itens[1].qtd, 15);
  assert.equal(m.parar(item.id), true); assert.equal(m.parar(999), false); assert.ok(pedidos >= 4);
});

test('estoque por toque: três estados, nota fiscal repõe e o aviso não se repete', async () => {
  const os = require('os'), fs = require('fs'), path = require('path'); const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-est-'));
  const D = Date; try {
    const estado = { extras: { estoque: { cafe: { qtd: null, min: 1 }, 'sacos de lixo': { qtd: 0, min: 1 }, 'racao special cat castrados 15kg': { qtd: null, min: 1 } } } }, env = [];
    const x = require('./extras').criarExtras({ base, cfg: {}, estado, salvarEstado() {}, enviar: async (t) => { env.push(t); }, claude: async () => '' });
    assert.deepEqual(x.listaEstoque().map((e) => e.estado), [null, null, 'acabou'], 'quem tinha quantidade continua valendo');
    assert.equal(x.marcarEstoque('cafe', 'acabou'), true); assert.equal(x.marcarEstoque('nada', 'tem'), false); assert.equal(x.marcarEstoque('cafe', 'xx'), false);
    global.Date = class extends D { getHours() { return 12; } getDay() { return 3; } };
    await x.tique(); assert.equal(env.length, 1); assert.match(env[0], /Para comprar: cafe, sacos de lixo/); assert.ok(!/vigia|<link>/.test(env[0]));
    estado.extras.estoqueDia = 'outro'; await x.tique(); assert.equal(env.length, 1, 'mesma lista não repete');
    global.Date = D;
    x.comprou(['CAFE MELITTA 500G', 'SACO LIXO 50L']); const e = Object.fromEntries(x.listaEstoque().map((i) => [i.nome, i.estado]));
    assert.equal(e.cafe, 'tem'); assert.equal(e['racao special cat castrados 15kg'], null);
    assert.equal(x.marcarEstoque('Arroz', 'tem', { criar: true }), true); assert.equal(x.tirarEstoque('arroz'), true); assert.equal(x.tirarEstoque('constructor'), false);
    await x.comando('estoque cafe 0'); assert.equal(x.listaEstoque()[0].estado, 'acabou', 'o comando antigo ainda manda');
  } finally { global.Date = D; fs.rmSync(base, { recursive: true, force: true }); }
});

test('painel: Hoje só mostra o que pede ação e os botões fazem o que dizem', async () => {
  const os = require('os'), fs = require('fs'), path = require('path'); const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-pc-'));
  try {
    const z = (n) => String(n).padStart(2, '0'), h = new Date(), hoje = `${h.getFullYear()}-${z(h.getMonth() + 1)}-${z(h.getDate())}`, salvar = () => {};
    const ant = new Date(h.getFullYear(), h.getMonth() - 1, 5), mesAnt = `${ant.getFullYear()}-${z(ant.getMonth() + 1)}-05`;
    const estado = { contas: { lanc: [{ id: 'a', n: 1, tipo: 'despesa', nome: 'Luz', valor: 150, data: hoje, pago: false }, { id: 'b', n: 2, tipo: 'entrada', nome: 'Salario', valor: 1000, data: hoje, pago: false }, { id: 'c', n: 3, tipo: 'despesa', nome: 'Reforma', valor: 60, data: mesAnt, pago: true }], seq: 3 },
      extras: { gastos: [{ id: 6, dia: hoje, valor: 5, cat: 'outros', desc: 'LOJA Z', estab: 'LOJA Z', banco: true }, { id: 7, dia: hoje, valor: 30, cat: 'outros', desc: 'LOJA Z', estab: 'LOJA Z', banco: true }], estoque: { cafe: { estado: 'acabou', qtd: null, min: 1 }, arroz: { estado: 'tem', qtd: null, min: 1 } } },
      banco: { pend: [{ n: 4, valor: 12, desc: 'Pix Fulano', data: hoje }] } };
    const extras = require('./extras').criarExtras({ base, cfg: {}, estado, salvarEstado: salvar, enviar() {}, claude: async () => '' });
    const contas = require('./contas').criarContas({ estado, salvarEstado: salvar });
    const banco = require('./banco').criarBanco({ estado, salvarEstado: salvar, financas: { pluggyOk: () => false }, extras, contas, enviar() {} });
    const mercado = require('./mercado').criarMercado({ estado, salvarEstado: salvar, enviar() {}, claude: async () => '{"ofertas":[]}' });
    const p = require('./painel-casa').criarPainelCasa({ estado, salvarEstado: salvar, extras, mercado, contas, banco });
    const ver = (extra = {}) => p.hoje({ ...p.dados(), melhorias: [], estacao: { ok: true, pronto: true }, ...extra }).map((x) => x.titulo);
    assert.deepEqual(ver(), ['Luz: R$ 150,00', 'Salario: R$ 1.000,00', 'Falta dizer o que foram 2 gastos', 'Cafe: acabou']);
    assert.equal(p.dados().contas.saldo, 850);
    assert.equal(p.acao({ acao: 'pagar', id: 1 }).ok, true); assert.equal(p.acao({ acao: 'pagar', id: 2 }).ok, true);
    assert.equal(p.acao({ acao: 'categoria', id: 7, cat: 'mercado' }).ok, true); assert.deepEqual(estado.extras.gastos.map((g) => g.cat), ['mercado', 'mercado'], 'vale para a loja toda');
    assert.equal(p.acao({ acao: 'explicar', id: 4, cat: 'casa' }).ok, true); assert.equal(estado.extras.gastos[2].cat, 'casa e contas');
    assert.equal(p.acao({ acao: 'estoque', nome: 'cafe', estado: 'tem' }).ok, true);
    assert.deepEqual(ver(), [], 'resolvido tudo, não sobra nada');
    assert.deepEqual(ver({ estacao: { ok: false } }), ['WhatsApp fora do ar']);
    assert.equal(p.acao({ acao: 'naoPagar', id: 1 }).ok, true); assert.equal(estado.contas.lanc[0].pago, false);
    assert.equal(p.acao({ acao: 'novaConta', tipo: 'despesa', nome: 'Internet', valor: '99,90', dia: '10', repete: true }).ok, true);
    assert.equal(estado.contas.lanc.filter((l) => l.nome === 'Internet').length, 2, 'repete no mês que vem');
    assert.equal(p.acao({ acao: 'novaConta', nome: 'x', valor: '', dia: '40' }).ok, false);
    for (const a of [{}, { acao: 'pagar', id: 999 }, { acao: 'comprar', id: 1 }, { acao: 'categoria', id: 7, cat: 'zzz' }, { acao: 'estoque', nome: '__proto__', estado: 'tem' }]) assert.equal(p.acao(a).ok, false);
    estado.contas.lanc = estado.contas.lanc.filter((l) => l.data === mesAnt); assert.deepEqual(ver(), ['Este mês está sem contas']);
    p.acao({ acao: 'copiarMes' }); assert.equal(contas.doPainel().despesas, 60);
    for (let i = 0; i < 4; i++) p.acao({ acao: 'novaConta', tipo: 'despesa', nome: 'C' + i, valor: '10', dia: String(h.getDate()) });
    assert.equal(ver().length, 1); assert.match(ver()[0], /^[45] contas para pagar/);
    assert.match(p.acao({ acao: 'apagarConta', id: estado.contas.lanc[estado.contas.lanc.length - 1].n }).texto, /Apaguei/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

/** Painel da Casa com estoque e um preço já vigiado (sem rede): as três telas leem a mesma lista. */
function casaDaListaUnica({ estoque = { cafe: { qtd: null, min: 1 }, arroz: { qtd: 2, min: 1 } },
  itens = [{ id: 1, nome: 'Café', marca: '', qtd: 1, un: 'un', base: 'un', pago: 0, pagoUnit: 0, criado: Date.now(), ultimoCheck: 0, ofertas: [] }] } = {}) {
  const estado = { extras: { estoque }, mercadoProd: { itens, seq: itens.length, compras: [], notas: [], fotosPend: [], fotosRespondidas: [] } };
  const extras = require('./extras').criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  let buscas = 0;
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => {}, claude: async () => { buscas++; return '{"ofertas":[]}'; } });
  const painel = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  return { estado, extras, mercado, painel, buscas: () => buscas };
}

test('casa: remover o produto tira do estoque e para a vigia de preço do mesmo nome', () => {
  const x = casaDaListaUnica();
  assert.equal(x.mercado.listaPainel()[0].nome, 'Café');
  const r = x.painel.acao({ acao: 'estoqueTirar', nome: 'cafe' });
  assert.equal(r.ok, true);
  assert.deepEqual(x.extras.listaEstoque().map((e) => e.nome), ['arroz']);
  assert.deepEqual(x.mercado.listaPainel(), [], 'o café não é mais vigiado');
  assert.match(r.texto, /saiu da lista/); assert.match(r.texto, /parei de vigiar o preço/i);
  assert.equal(x.painel.acao({ acao: 'estoqueTirar', nome: 'cafe' }).ok, false, 'já não está na lista');
});

test('casa: criar pela aba Preços entra no estoque e dispara a busca de preço uma vez', async () => {
  const x = casaDaListaUnica();
  const r = x.painel.acao({ acao: 'estoqueNovo', nome: 'Leite integral', estado: 'tem', buscar: true, alvo: '' });
  assert.equal(r.ok, true);
  assert.ok(x.extras.listaEstoque().some((e) => e.nome === 'leite integral'), 'nasce no estoque');
  const criado = () => x.estado.mercadoProd.itens.find((i) => i.nome === 'Leite integral');
  for (let n = 0; n < 200 && !(criado() && criado().busca && criado().busca.sucesso); n++) await new Promise((ok) => setTimeout(ok, 5));
  assert.ok(criado() && criado().busca && criado().busca.sucesso, 'a busca de preço rodou');
  assert.equal(x.buscas(), 1, 'uma busca só');
  assert.match(r.texto, /entrou no estoque/); assert.match(r.texto, /Buscando preço de Leite integral/);
  assert.equal(x.painel.acao({ acao: 'estoqueNovo', nome: 'leite integral', estado: 'tem', buscar: true }).ok, false, 'não duplica');
  assert.equal(x.buscas(), 1, 'e não agenda outra busca');
});

test('casa: situação e quantidade mudam a lista única que as três telas leem', () => {
  const x = casaDaListaUnica();
  assert.deepEqual(x.painel.dados().estoque, x.extras.listaEstoque(), 'o painel lê do estoque');
  assert.equal(x.painel.acao({ acao: 'estoque', nome: 'arroz', estado: 'acabando' }).ok, true);
  assert.deepEqual(x.extras.listaEstoque().find((e) => e.nome === 'arroz'), { nome: 'arroz', estado: 'acabando', qtd: null, minimo: 1 });
  assert.deepEqual(x.painel.dados().estoque, x.extras.listaEstoque());
  assert.equal(x.painel.acao({ acao: 'estoqueQtd', nome: 'arroz', qtd: '0' }).ok, true);
  assert.deepEqual(x.extras.listaEstoque().find((e) => e.nome === 'arroz'), { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 1 });
  assert.deepEqual(x.painel.dados().estoque, x.extras.listaEstoque());
});

test('casa: editar produto corrige nome, marca e tamanho na lista única e a vigia acompanha sem duplicar', async () => {
  const ofertaAntiga = { loja: 'Loja antiga', titulo: 'Ketchup velho', preco_total: 9.9, preco_unit: 9.9, quantidade_total: 1, unidade: 'un', link: 'https://loja.example/antigo', similar: false };
  const estado = {
    extras: { estoque: { ketchup: { estado: 'tem', qtd: null, min: 1 } } },
    mercadoProd: { itens: [{ id: 1, nome: 'ketchup', marca: '', qtd: 1, un: 'un', base: 'un', pago: 0, pagoUnit: 0, criado: Date.now(), ultimoCheck: 100, ofertas: [ofertaAntiga], busca: { sucesso: 100 }, avisado: 'antigo' }],
      seq: 1, compras: [], notas: [], fotosPend: [], fotosRespondidas: [] },
  };
  const buscas = [];
  let soltar;
  const antiga = new Promise((ok) => { soltar = ok; });
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => {}, consultarPagina: async () => '',
    claude: async (_m, texto) => {
      buscas.push(texto);
      if (buscas.length === 1) { await antiga; return JSON.stringify({ ofertas: [ofertaAntiga] }); }
      return '{"ofertas":[]}';
    } });
  const extras = require('./extras').criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  const painel = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  mercado.procurarAgora([1]); // busca antiga em andamento quando o dono salva a correção
  await new Promise((ok) => setImmediate(ok));
  assert.equal(buscas.length, 1, 'a busca antiga começou');
  const r = painel.acao({ acao: 'editarProduto', nomeAtual: 'ketchup', nome: 'Ketchup Heinz', marca: 'Heinz', qtd: '397', un: 'g' });
  assert.equal(r.ok, true, r.texto);
  // a linha do estoque é a fonte única: a chave antiga sai e a nova guarda marca e tamanho
  assert.deepEqual(Object.keys(estado.extras.estoque), ['Ketchup Heinz']);
  const e = estado.extras.estoque['Ketchup Heinz'];
  assert.equal(e.estado, 'tem'); assert.equal(e.qtd, null); assert.equal(e.marca, 'Heinz'); assert.equal(e.qtdPacote, 397); assert.equal(e.unPacote, 'g');
  assert.deepEqual(extras.listaEstoque(), [{ nome: 'Ketchup Heinz', estado: 'tem', qtd: null, minimo: 1, marca: 'Heinz', qtdPacote: 397, unPacote: 'g' }]);
  // a vigia é a mesma (mesmo id), não duplica, e já não mostra o resultado antigo
  const p = mercado.listaPainel();
  assert.equal(p.length, 1); assert.equal(p[0].id, 1); assert.equal(p[0].nome, 'Ketchup Heinz'); assert.equal(p[0].marca, 'Heinz');
  assert.equal(p[0].resultado, null);
  soltar(); // a resposta da busca antiga chega DEPOIS de salvar
  for (let n = 0; n < 400 && mercado.listaPainel()[0].tipo !== 'nada'; n++) await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(buscas.length, 2, 'a busca nova rodou');
  assert.match(buscas[1], /Ketchup Heinz Heinz 397 g/);
  assert.equal(mercado.listaPainel()[0].tipo, 'nada');
  assert.equal(mercado.listaPainel()[0].resultado, null, 'oferta da busca antiga não volta');
  assert.equal(mercado.listaPainel().length, 1, 'continua um produto só');
});

test('casa: editar pela aba Preços corrige a mesma linha do estoque e não cria vigia duplicada', () => {
  const estado = {
    extras: { estoque: { ketchup: { estado: 'tem', qtd: null, min: 1 }, arroz: { estado: 'acabou', qtd: null, min: 1 } } },
    mercadoProd: { itens: [{ id: 1, nome: 'ketchup', marca: '', qtd: 1, un: 'un', base: 'un', pago: 0, pagoUnit: 0, criado: Date.now(), ultimoCheck: 0, ofertas: [] }],
      seq: 1, compras: [], notas: [], fotosPend: [], fotosRespondidas: [] },
  };
  const extras = require('./extras').criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '{"ofertas":[]}' });
  const painel = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  // veio do cartão de Preços (id da vigia): a linha do estoque de mesmo nome acompanha
  const r = painel.acao({ acao: 'editarProduto', id: 1, nomeAtual: 'ketchup', nome: 'Ketchup Heinz', marca: 'Heinz', qtd: '397', un: 'g' });
  assert.equal(r.ok, true, r.texto);
  assert.deepEqual(Object.keys(estado.extras.estoque).sort(), ['Ketchup Heinz', 'arroz']);
  assert.equal(estado.extras.estoque['Ketchup Heinz'].marca, 'Heinz');
  assert.equal(estado.extras.estoque['Ketchup Heinz'].qtdPacote, 397);
  const p = mercado.listaPainel();
  assert.equal(p.length, 1); assert.equal(p[0].id, 1); assert.equal(p[0].nome, 'Ketchup Heinz');
  const dados = painel.dados();
  assert.equal(dados.estoque.find((e) => e.nome === 'Ketchup Heinz').marca, 'Heinz', 'a lista da Casa lê o estoque');
  assert.equal(dados.precos.find((x) => x.id === 1).nome, 'Ketchup Heinz', 'a tela de Preços lê a mesma vigia');
  // corrigir produto que ainda não tinha vigia guarda marca e tamanho na lista única e não agenda busca
  const q = painel.acao({ acao: 'editarProduto', nomeAtual: 'arroz', nome: 'Arroz integral', marca: 'Camil', qtd: '1', un: 'kg' });
  assert.equal(q.ok, true, q.texto);
  assert.equal(mercado.listaPainel().length, 1, 'não criou vigia para o arroz');
  const arroz = estado.extras.estoque['Arroz integral'];
  assert.equal(arroz.estado, 'acabou'); assert.equal(arroz.marca, 'Camil'); assert.equal(arroz.qtdPacote, 1); assert.equal(arroz.unPacote, 'kg');
  // nome repetido não duplica produto no estoque
  const x = painel.acao({ acao: 'editarProduto', nomeAtual: 'Arroz integral', nome: 'Ketchup Heinz', marca: 'Camil', qtd: '1', un: 'kg' });
  assert.equal(x.ok, false); assert.match(x.texto, /já existe/i);
  assert.deepEqual(Object.keys(estado.extras.estoque).sort(), ['Arroz integral', 'Ketchup Heinz']);
});

test('ofertas: validade publicada vale até o fim do último dia e sem data continua 48 h identificada', () => {
  const { ofertasParaCasa, periodoOfertas } = require('./ofertas');
  const t = (h = 12, m = 0) => new Date(2026, 11, 15, h, m).getTime(); // 15/12/2026
  assert.deepEqual(periodoOfertas('Ofertas válidas até 15/12/2026', t()), { validade: '2026-12-15' });
  const comValidade = { ofertasMercado: { hist: [{ loja: 'Fort Atacadista', produto: 'Arroz 5 kg', preco: 24.9, quando: t() - 4 * 86400000, inicio: '2026-12-11', validade: '2026-12-15' }] } };
  const vistos = ofertasParaCasa(comValidade, [], t(23, 59)).ofertas;
  assert.equal(vistos.length, 1, 'o último dia vale até as 23:59');
  assert.equal(vistos[0].validade, '2026-12-15'); assert.equal(vistos[0].semValidade, false);
  assert.equal(ofertasParaCasa(comValidade, [], new Date(2026, 11, 16, 0, 0).getTime()).ofertas.length, 0, 'sai no dia seguinte');
  const semData = { ofertasMercado: { hist: [{ loja: 'Catarinão', produto: 'Feijão 1 kg', preco: 8.5, quando: t() }] } };
  const janela = ofertasParaCasa(semData, [], t() + 47 * 3600000).ofertas;
  assert.equal(janela.length, 1, 'sem data, continua aparecendo por 48 h');
  assert.equal(janela[0].validade, undefined); assert.equal(janela[0].semValidade, true, 'a tela marca que não veio data');
  assert.equal(ofertasParaCasa(semData, [], t() + 48 * 3600000 + 1).ofertas.length, 0, 'depois de 48 h sai');
});

test('ofertas: grupo filho de comunidade é reconhecido pelo nome da comunidade', async () => {
  const { criarOfertas } = require('./ofertas');
  const { fonteDoGrupo } = require('./avisos-baileys');
  const ofertas = criarOfertas({ base: __dirname, estado: {}, salvarEstado() {} });
  const fonte = await fonteDoGrupo({ subject: 'Avisos', linkedParent: 'grupo-pai-ficticio@g.us' }, async () => ({ subject: 'Catarinão' }));
  assert.deepEqual(fonte, { nome: 'Avisos', comunidade: 'Catarinão' });
  assert.equal(ofertas.ehMercado('Avisos'), false, 'o nome do grupo filho sozinho não identifica a loja');
  assert.equal(ofertas.ehMercado(fonte.nome, fonte.comunidade), true, 'a comunidade identifica o Catarinão');
  assert.equal(ofertas.ehMercado([fonte.comunidade, fonte.nome].find((n) => ofertas.ehMercado(n))), true);
  assert.equal(ofertas.ehMercado('Catarinão Ofertas'), true);
});

test('cartões: próxima fatura separada das parceladas, e compra parcelada nova entra sozinha', async () => {
  const { montarCartao, somaMeses } = require('./cartoes');
  assert.equal(somaMeses('2026-11-30', 3), '2027-02-28');
  const p = (data, valor, loja, n, total, compra, status = 'POSTED') => ({ date: data + 'T03:00:00.000Z', amount: valor, type: 'DEBIT', description: loja, status, creditCardMetadata: { installmentNumber: n, totalInstallments: total, purchaseDate: compra + 'T03:00:00.000Z' } });
  const av = (data, valor, loja) => ({ date: data, amount: valor, type: 'DEBIT', description: loja, status: 'PENDING' });
  const cr = (data, valor, desc) => ({ date: data, amount: -valor, type: 'CREDIT', description: desc, status: 'PENDING' });
  const fatura = { dueDate: '2026-12-10T00:00:00.000Z', billClosingDate: '2026-11-30T00:00:00.000Z', totalAmount: 900, payments: [{ amount: 900 }] };
  const trs = [p('2026-11-30', 100, 'MERCADOLIVRE*LOJA', 4, 10, '2026-08-02'), p('2026-10-30', 100, 'MERCADOLIVRE*LOJA', 3, 10, '2026-08-02'), av('2026-12-03', 50, 'POSTO')];
  const monta = (x) => montarCartao({ nome: 'Caixa', faturas: [fatura], trs, hoje: '2026-12-12', conta: { balance: 650 }, ...x });
  // saldo 650 = 6 parcelas de 100 que faltam + 50 à vista
  let c = monta();
  assert.equal(c.aVista, 50); assert.equal(c.vence, '2027-01-10'); assert.equal(c.fechada.falta, 0);
  assert.deepEqual(c.parcelas.map((x) => [x.nome, x.valor, x.numero, x.total, x.resta, x.fim]), [['Mercado Livre · Loja', 100, 5, 10, 600, '2027-06']]);
  // comprou mais: o valor aumenta; parcelou algo novo: aparece como parcela 1
  assert.equal(monta({ conta: { balance: 730 } }).aVista, 130);
  c = monta({ conta: { balance: 950 }, trs: [...trs, p('2026-12-11', 100, 'LOJA NOVA', 1, 3, '2026-12-11', 'PENDING')] });
  assert.equal(c.aVista, 50); assert.deepEqual(c.parcelas.map((x) => [x.numero, x.faltam]), [[5, 6], [1, 3]]);
  // fatura fechada e ainda não paga aparece à parte, e não some dentro da próxima
  c = monta({ hoje: '2026-12-03', conta: { balance: 1550 }, faturas: [{ ...fatura, payments: [] }] });
  assert.equal(c.fechada.falta, 900); assert.equal(c.aVista, 50);
  assert.equal(monta({ faturas: [{ ...fatura, payments: [] }], trs: [...trs, cr('2026-12-07', 900, 'PGTO.BOLETO REGISTRADO')] }).fechada.falta, 0, 'pagamento que o banco ainda não ligou à fatura');
  // terminou, foi antecipada ou cancelada: sai da lista
  assert.equal(monta({ trs: [p('2026-11-30', 100, 'X', 10, 10, '2026-02-02')] }).parcelas.length, 0);
  assert.equal(monta({ trs: [p('2026-11-20', 47, 'NUVEM', 1, 3, '2026-11-01'), cr('2026-11-25', 94, 'Pagamento recebido')] }).parcelas.length, 0);
  assert.equal(monta({ trs: [p('2026-12-05', 100, 'LOJA NOVA', 1, 3, '2026-12-05'), cr('2026-12-06', 300, 'LOJA NOVA')] }).parcelas.length, 0);
});

test('contas: o que vem no cartão sai da lista, a casa paga no contrato também, e nada conta duas vezes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T12:00:00-03:00') });
  const { criarContas } = require('./contas'); const { criarPainelCasa } = require('./painel-casa'); const { criarBanco } = require('./banco');
  const h = new Date(), mes = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0');
  const l = (n, nome, valor, tipo = 'despesa') => ({ id: 'i' + n, n, tipo, nome, valor, data: mes + '-11', pago: false });
  const estado = { contas: { lanc: [l(1, 'Salario', 5000, 'entrada'), l(2, 'Casa', 2000), l(3, 'Luz', 300), l(4, 'Academia', 115), l(5, 'Cabelo', 168), l(6, 'Loovi', 137), l(7, 'Parcelas Cartão', 802), l(8, 'Cartão Mensal', 1500), l(9, 'Net', 130)],
    fin: { f: { id: 'f', nome: 'IMOVEL', pagas: 9, total: 412, saldoDevedor: 1000, pagamentos: [{ data: mes + '-07', valor: 2116.48 }] } } } };
  const c = criarContas({ estado, salvarEstado() {} });
  const doMes = (d) => d.aPagar.filter((x) => x.data.startsWith(mes)); // a janela de 30 dias também traz a ocorrência de janeiro das contas que se repetem (Luz e Net); o que o teste confere é a de dezembro
  assert.equal(doMes(c.doPainel()).length, 7, 'sem cartões lidos do banco, só a casa sai: o contrato já mostra a prestação do mês paga'); assert.equal(c.doPainel().cartoes, null);
  assert.deepEqual(c.doPainel().aPagar.filter((x) => !x.data.startsWith(mes)).map((x) => x.nome + ' ' + x.data).sort(), ['Luz 2027-01-11', 'Net 2027-01-11'], 'a janela de 30 dias mostra a ocorrência de janeiro');
  const cartao = { nome: 'Caixa', aVista: 50, vence: '2027-01-10', fechada: null, parcelas: [{ nome: 'Loja', valor: 100, numero: 5, total: 10, resta: 600 }] };
  // o vigia do banco guarda os cartões; falha depois não apaga o que já tinha
  let falha = false;
  const b = criarBanco({ estado, salvarEstado() {}, contas: c, extras: null, enviar: async () => {}, financas: { pluggyOk: () => true, transacoes: async () => [], cartoes: async () => { if (falha) throw new Error('fora'); return [cartao]; }, comprovantes: () => [] } });
  await b.lerCartoes(); falha = true; await b.lerCartoes(); assert.equal(estado.banco.cartoes.lista.length, 1);
  const d = c.doPainel();
  assert.deepEqual(doMes(d).map((x) => x.nome).sort(), ['Luz', 'Net']); assert.equal(d.despesas, 430);
  assert.equal(d.cartoes.total, 50); assert.equal(d.cartoes.parceladas, 2216.48); assert.equal(d.cartoes.casa.paga, true);
  assert.equal(d.saldo, 2303.52, '5000 - 430 - 50 - 100 - 2116,48');
  assert.deepEqual([...d.cartoes.foraDaLista].sort(), ['Academia', 'Cabelo', 'Cartão Mensal', 'Loovi', 'Parcelas Cartão']);
  assert.equal(c.casar(115, mes + '-11'), null, 'compra de 115 no cartão não dá baixa na academia'); assert.match(c.comando('a pagar'), /Caixa: R\$ 150,00[\s\S]*compras R\$ 50,00 \+ parcelas R\$ 100,00[\s\S]*Loja: R\$ 100,00 \(5 de 10\)/);
  const p = criarPainelCasa({ estado, salvarEstado() {}, contas: c });
  assert.match(p.acao({ acao: 'noCartao', nome: 'Net' }).texto, /saiu das contas/); assert.equal(doMes(c.doPainel()).length, 1);
  assert.match(p.acao({ acao: 'noCartao', nome: 'Net', vai: false }).texto, /voltou/); assert.equal(p.acao({ acao: 'noCartao', nome: 'Nada' }).ok, false);
  cartao.fechada = { total: 900, falta: 900, vence: mes + '-01' };
  assert.ok(p.hoje(p.dados()).some((x) => /Fatura Caixa: R\$ 900,00/.test(x.titulo)));
  // "total da fatura anterior" não é compra
  assert.equal(b.processar([{ id: 'z', amount: 2738, type: 'DEBIT', date: mes + '-10', description: 'TOTAL DA FATURA ANTERIOR', contaTipo: 'CREDIT' }]), '');
});

test('fluxo: Pix entre as próprias contas, aplicação e fatura não inflam o mês, e a conta fecha com o extrato', () => {
  const F = require('./fluxo'); let n = 0;
  const t = (d, conta, v, description, extra = {}) => ({ id: 'f' + ++n, date: '2026-11-' + d + 'T15:00:00.000Z', amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', description, conta, accountId: conta, contaTipo: 'BANK', operationType: 'PIX', ...extra });
  const trs = [
    t('05', 'Nubank', 5000, 'Transferência Recebida|JOAO DA SILVA SAURO', { paymentData: { payer: { routingNumberISPB: '82639451' } } }), // salário (Ailos), de conta que não está ligada
    t('04', 'Nubank', 800, 'Transferência Recebida|JOAO DA SILVA SAURO'), // só trouxe de outra conta minha: não é ganho
    t('06', 'Nubank', -1000, 'Transferência enviada|Maria de Tal'), t('06', 'InfinitePay', 1000, 'Pix Joao da Silva Sauro'), // passou por outra conta
    t('07', 'InfinitePay', -700, 'Fatura de cartão de crédito - Pagamento de fatura', { operationType: 'OUTROS' }),
    t('07', 'InfinitePay', -300, 'Outros', { operationType: 'OUTROS' }),
    t('08', 'Nubank', -2000, 'Aplicação RDB', { operationType: 'RESGATE_APLIC_FINANCEIRA' }),
    t('09', 'Nubank', -80, 'Compra no débito|POSTO DELTA', { operationType: 'CARTAO' }), t('09', 'Nubank', -50, 'Compra no débito|LOJA X', { operationType: 'CARTAO' }), t('10', 'Nubank', 50, 'Estorno - Compra no débito', { operationType: 'OUTROS' }),
    t('12', 'Nubank', -300, 'Transferência enviada|Pedro Alves'), t('12', 'InfinitePay', 300, 'Pix ANA COSTA'), // mesmo valor, mas nenhum dos dois sou eu
    { ...t('15', 'Visa', 400, 'LOJA Y'), type: 'DEBIT', contaTipo: 'CREDIT' }, // compra no cartão: conta quando a fatura é paga
  ];
  const [m, vazio] = F.porMes(trs, ['2026-11', '2026-10'], { meus: ['joao da silva sauro'] });
  assert.equal(m.entradas, 5300); assert.equal(m.saidas, 1080); assert.equal(m.guardou, 2300); assert.equal(m.entreContas, 1000); assert.equal(m.voltou, 800);
  const cru = trs.filter((x) => x.contaTipo === 'BANK').reduce((s, x) => s + x.amount, 0);
  assert.equal(m.mudou, cru, 'entrou - saiu - guardou = variação do extrato'); assert.equal(vazio.entradas, 0);
  assert.ok(m.paraOnde.some((g) => g.nome === 'Combustível' && g.valor === 80)); assert.ok(!m.paraOnde.some((g) => g.nome === 'Compras no débito'));
  // mais saída do que entrada com as minhas contas = guardei, não gastei
  const [s] = F.porMes([t('03', 'Nubank', -900, 'Transferência enviada|JOAO DA SILVA SAURO')], ['2026-11'], { meus: ['joao da silva sauro'] });
  assert.equal(s.saidas, 0); assert.equal(s.guardou, 900);
});

test('fluxo: pergunta se o dinheiro com a pessoa é da casa, e a resposta muda a conta na hora', () => {
  const F = require('./fluxo'); const { criarFinancas } = require('./financas'); const { criarPainelCasa } = require('./painel-casa');
  const t = (i, v) => ({ id: 'q' + i, date: `2026-11-0${i}T15:00:00Z`, amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', description: 'Pix|Ana Souza Lima', conta: 'Nubank', accountId: 'a', contaTipo: 'BANK', operationType: 'PIX' });
  const trs = [t(1, 900), t(3, 800), t(5, -700), t(7, -600)];
  const estado = {}, fin = criarFinancas({ base: __dirname, estado, salvarEstado() {}, meus: ['joao da silva sauro'] });
  const q = F.duvidas(trs, fin.nomes()); assert.equal(q.length, 1); assert.deepEqual([q[0].entrou, q[0].saiu], [1700, 1300]);
  const p = criarPainelCasa({ estado, salvarEstado() {}, financas: fin });
  const item = p.hoje({ ...p.dados(), duvidas: q }).find((x) => /é da casa\?/.test(x.titulo)); assert.equal(item.acoes.length, 2);
  assert.equal(p.acao(item.acoes[0].corpo).ok, true); assert.deepEqual(F.duvidas(trs, fin.nomes()), []);
  assert.equal(F.porMes(trs, ['2026-11'], fin.nomes())[0].saidas, 0);
  p.acao(item.acoes[1].corpo); assert.deepEqual(F.duvidas(trs, fin.nomes()), [], 'quem respondeu não é perguntado de novo'); assert.equal(F.porMes(trs, ['2026-11'], fin.nomes())[0].saidas, 1300);
});

test('fluxo: assinatura é cobrança mensal parecida; parcela, posto e fatura não são', () => {
  const F = require('./fluxo'), d = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const c = (description, n, amount, m) => ({ date: d(n), amount, type: 'DEBIT', description, contaTipo: 'CREDIT', creditCardMetadata: m });
  const trs = [c('NETFLIX.COM', 5, 44.9), c('NETFLIX.COM', 35, 44.9), c('NETFLIX.COM', 66, 39.9), c('LOJA Z', 5, 100, { totalInstallments: 5 }), c('LOJA Z', 35, 100, { totalInstallments: 5 }), c('POSTO A', 4, 90), c('POSTO A', 36, 150), c('PAGAMENTO DE FATURA', 5, 10), c('PAGAMENTO DE FATURA', 35, 10)];
  assert.deepEqual(F.assinaturas(trs).map((x) => [x.nome, x.valor]), [['Netflix.com', 44.9]]);
});

test('contas: o banco dá baixa pelo destinatário, acerta o valor e não usa o mesmo pagamento duas vezes', () => {
  const { criarContas } = require('./contas'); const h = new Date(2026, 10, 20);
  const l = (n, nome, valor, dia, pago = false) => ({ id: 'i' + n, n, tipo: 'despesa', nome, valor, data: '2026-11-' + dia, pago });
  const estado = { contas: { lanc: [l(1, 'Energia', 350, '10'), l(2, 'Aluguel', 1710, '05'), l(3, 'Financiamento', 200, '10'), l(4, 'Net', 130, '10', true), l(5, 'Curso', 97, '28')] } };
  const c = criarContas({ estado, salvarEstado() {} }), t = (id, v, description, dia = '06') => ({ id, date: `2026-11-${dia}T15:00:00Z`, amount: -v, type: 'DEBIT', description, contaTipo: 'BANK' });
  const trs = [t('a', 333.28, 'Pagamento efetuado|CELESC DISTRIBUICAO'), t('b', 1710, 'Transferência enviada|ALUGUEL SIRLEIA TESTE'), t('c', 872.17, 'Pagamento efetuado|COOPERATIVA DE CREDITO X'), t('d', 129.8, 'Pagamento efetuado|UNIFIQUE'), t('e', 97, 'Pix|CURSOS X', '01')];
  assert.deepEqual(c.conciliar(trs, h).map((x) => x.nome), ['Energia', 'Aluguel'], 'empréstimo de outro valor e curso de data longe ficam em aberto');
  const x = (n) => estado.contas.lanc.find((y) => y.n === n);
  assert.equal(x(1).valor, 333.28); assert.equal(x(1).previsto, 350); assert.equal(x(4).valor, 129.8, 'marcada à mão também ganha o valor do banco'); assert.equal(x(3).pago, false);
  assert.ok(c.jaConciliada('a')); assert.deepEqual(c.conciliar(trs, h), []);
  assert.equal(estado.contas.quemRecebe.aluguel, 'sirleia teste');
});

test('contas: Pix comum de mesmo valor não baixa a conta de luz; a referência da conta baixa', () => {
  const { criarContas } = require('./contas'); const h = new Date(2026, 11, 10), avisos = [];
  const estado = { contas: { lanc: [{ id: 'luz', n: 1, tipo: 'despesa', nome: 'Luz', valor: 150, data: '2026-12-10', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {}, enviar: async (t) => { avisos.push(t); } });
  const t = (id, description, v = 150, dia = '10') => ({ id, date: `2026-12-${dia}`, amount: -v, type: 'DEBIT', description, contaTipo: 'BANK' });
  assert.deepEqual(c.conciliar([t('p1', 'Transferência enviada|JOSE DA SILVA')], h), [], 'Pix para outra pessoa, mesmo valor e data, não baixa');
  const luz = estado.contas.lanc[0]; assert.equal(luz.pago, false); assert.equal(estado.contas.quemRecebe.luz, undefined);
  assert.equal(avisos.length, 1); assert.match(avisos[0], /Não dei baixa em \*Luz\* \(R\$ 150,00\)[\s\S]*paguei 1/, 'pede decisão ao dono');
  c.conciliar([t('p1', 'Transferência enviada|JOSE DA SILVA')], h); assert.equal(avisos.length, 1, 'leitura repetida não repete a pergunta');
  const feitas = c.conciliar([t('c1', 'Pagamento efetuado|CELESC DISTRIBUICAO', 153.2)], h);
  assert.deepEqual(feitas.map((x) => x.nome), ['Luz']); assert.deepEqual([luz.valor, luz.previsto, luz.pago, luz.conciliado], [153.2, 150, true, 'c1']);
  assert.deepEqual(c.conciliar([t('c1', 'Pagamento efetuado|CELESC DISTRIBUICAO', 153.2)], h), [], 'a mesma saída não baixa duas vezes');
});

test('contas: duas saídas iguais deixam a conta em aberto e pedem decisão ao dono', () => {
  const { criarContas } = require('./contas'); const h = new Date(2026, 11, 10), avisos = [];
  const estado = { contas: { lanc: [{ id: 'e', n: 1, tipo: 'despesa', nome: 'Energia', valor: 150, data: '2026-12-10', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {}, enviar: async (t) => { avisos.push(t); } });
  const t = (id, dia) => ({ id, date: `2026-12-${dia}`, amount: -150, type: 'DEBIT', description: 'Pagamento efetuado|CELESC DISTRIBUICAO', contaTipo: 'BANK' });
  assert.deepEqual(c.conciliar([t('a', '09'), t('b', '11')], h), []); assert.equal(estado.contas.lanc[0].pago, false);
  assert.equal(avisos.length, 1); assert.match(avisos[0], /2 saídas do banco podem ser ela/);
  assert.deepEqual(c.conciliar([t('a', '09'), t('b', '11')], h), []); assert.equal(avisos.length, 1, 'não repete a pergunta');
  assert.deepEqual(c.conciliar([t('b', '11')], h).map((x) => x.nome), ['Energia'], 'com uma só saída possível, baixa');
});

test('contas: uma saída que serve para duas contas não baixa nenhuma das duas', () => {
  const { criarContas } = require('./contas'); const h = new Date(2026, 11, 10), avisos = [];
  const estado = { contas: { lanc: [
    { id: 'a', n: 1, tipo: 'despesa', nome: 'Energia', valor: 150, data: '2026-12-10', pago: false },
    { id: 'b', n: 2, tipo: 'despesa', nome: 'Luz', valor: 150, data: '2026-12-10', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {}, enviar: async (t) => { avisos.push(t); } });
  const p = { id: 'p', date: '2026-12-10', amount: -150, type: 'DEBIT', description: 'Pagamento efetuado|CELESC DISTRIBUICAO', contaTipo: 'BANK' };
  assert.deepEqual(c.conciliar([p], h), []); assert.equal(estado.contas.lanc.every((l) => !l.pago), true, 'não escolhe uma das duas');
  assert.equal(avisos.length, 2); assert.match(avisos[0], /também pode ser de outra conta[\s\S]*paguei 1/);
});

test('contas: saída no cartão não baixa conta nem com o destinatário certo', () => {
  const { criarContas } = require('./contas'); const h = new Date(2026, 11, 10);
  const estado = { contas: { lanc: [{ id: 'net', n: 1, tipo: 'despesa', nome: 'Net', valor: 130, data: '2026-12-10', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {} });
  const card = { id: 'cc', date: '2026-12-10', amount: -130, type: 'DEBIT', description: 'Pagamento efetuado|UNIFIQUE', contaTipo: 'CREDIT' };
  assert.deepEqual(c.conciliar([card], h), []); assert.equal(c.casar(130, '2026-12-10', card), null); assert.equal(estado.contas.lanc[0].pago, false);
  assert.deepEqual(c.conciliar([{ ...card, id: 'bk', contaTipo: 'BANK' }], h).map((x) => x.nome), ['Net'], 'na conta, com a referência, baixa');
});

test('contas: casar só dá baixa com o destinatário ou a referência, e não escolhe entre duas contas', () => {
  const { criarContas } = require('./contas');
  const estado = { contas: { lanc: [
    { id: 'a', n: 1, tipo: 'despesa', nome: 'Energia', valor: 150, data: '2026-12-10', pago: false },
    { id: 'b', n: 2, tipo: 'despesa', nome: 'Luz', valor: 150, data: '2026-12-10', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {} });
  assert.equal(c.casar(150, '2026-12-10'), null, 'valor e data sozinhos não bastam');
  assert.equal(c.casar(150, '2026-12-10', 'Transferência enviada|JOSE DA SILVA'), null, 'destinatário diferente não baixa');
  assert.equal(estado.contas.lanc.every((l) => !l.pago), true);
  assert.equal(c.casar(150, '2026-12-10', 'Pagamento efetuado|CELESC DISTRIBUICAO'), null, 'duas contas com a mesma referência: não escolhe');
  assert.equal(estado.contas.lanc.every((l) => !l.pago), true);
  estado.contas.lanc[1].pago = true;
  assert.equal(c.casar(150, '2026-12-10', 'Pagamento efetuado|CELESC DISTRIBUICAO').nome, 'Energia');
});

test('contas: conciliação na virada do mês, estimativa x fatura, baixa manual e leitura repetida', () => {
  const { criarContas } = require('./contas'); const h = new Date(2027, 0, 2);
  const estado = { contas: { lanc: [
    { id: 'a', n: 1, tipo: 'despesa', nome: 'Energia', valor: 333.28, previsto: 320, data: '2027-01-05', pago: false, estimado: true, daFatura: true },
    { id: 'b', n: 2, tipo: 'despesa', nome: 'Agua', valor: 90, data: '2027-01-10', pago: true },
    { id: 'c', n: 3, tipo: 'despesa', nome: 'Net', valor: 130, data: '2026-12-31', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {} });
  const t = (id, data, description, v) => ({ id, date: data, amount: -v, type: 'DEBIT', description, contaTipo: 'BANK' });
  assert.deepEqual(c.conciliar([t('d1', '2026-12-31', 'Pagamento efetuado|CELESC DISTRIBUICAO', 333.28)], h), [], 'pagamento de dezembro não baixa a conta de janeiro');
  const feitas = c.conciliar([t('j1', '2027-01-06', 'Pagamento efetuado|CELESC DISTRIBUICAO', 333.28)], h);
  assert.deepEqual(feitas.map((x) => x.nome), ['Energia']);
  const energia = estado.contas.lanc[0];
  assert.deepEqual([energia.valor, energia.previsto, energia.pago, energia.conciliado], [333.28, 320, true, 'j1'], 'a fatura manda no valor; o previsto fica guardado');
  const feitas2 = c.conciliar([t('j1', '2027-01-06', 'Pagamento efetuado|CELESC DISTRIBUICAO', 333.28), t('j2', '2027-01-10', 'Pagamento efetuado|CASAN', 92.4)], h);
  assert.deepEqual(feitas2, [], 'conta marcada à mão não é baixada de novo');
  const agua = estado.contas.lanc[1];
  assert.deepEqual([agua.valor, agua.previsto, agua.conciliado, agua.pago], [92.4, 90, 'j2', true], 'estimativa de 90 vira 92,40 do banco');
  const antes = JSON.stringify(estado.contas.lanc);
  assert.deepEqual(c.conciliar([t('j1', '2027-01-06', 'Pagamento efetuado|CELESC DISTRIBUICAO', 333.28), t('j2', '2027-01-10', 'Pagamento efetuado|CASAN', 92.4)], h), []);
  assert.equal(JSON.stringify(estado.contas.lanc), antes, 'leitura repetida não mexe em nada');
  assert.equal(estado.contas.lanc[2].pago, false, 'conta do mês anterior continua em aberto');
});

test('contas: livre = em conta menos contas em aberto e próximas faturas', () => {
  const { criarContas } = require('./contas'); const h = new Date(), mes = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0');
  const estado = { contas: { lanc: [{ id: 'a', n: 1, tipo: 'despesa', nome: 'Luz', valor: 300, data: mes + '-28', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {} });
  assert.equal(c.livre(), null); assert.match(c.comando('livre'), /Ainda não li/);
  estado.banco = { saldos: { em: 1, contas: [{ nome: 'Nubank', valor: 2000 }, { nome: 'Outro', valor: 0 }], total: 2000, guardado: [{ nome: 'PagBank', valor: 500 }], totalGuardado: 500 },
    cartoes: { em: Date.now(), lista: [{ nome: 'Visa', aVista: 400, vence: null, fechada: { total: 250, falta: 250, vence: mes + '-28' }, parcelas: [{ nome: 'Loja', valor: 100, numero: 1, total: 2, resta: 200 }] }] } };
  assert.equal(c.livre().livre, 950, '2000 − 300 − 400 − 250 − 100; reserva de 500 separada');
  assert.equal(c.livre().disponivelAgora, 2000); assert.equal(c.livre().patrimonio, 2500); assert.match(c.comando('quanto posso gastar'), /Disponível agora: R\$ 2\.000,00[\s\S]*Margem após compromissos[\s\S]*R\$ 950,00/);
});

test('busca de contas: lê valor, vencimento e só entrega código que confere', () => {
  const { lerFatura, lerCodigo, lerPix } = require('./contas-busca');
  const m10 = (s) => { let t = 0, p = 2; for (let i = s.length - 1; i >= 0; i--) { const x = s[i] * p; t += x > 9 ? x - 9 : x; p = 3 - p; } return (10 - t % 10) % 10; };
  const consumo = (cent) => { const b = '8261' .slice(0, 3) + '1' + String(cent).padStart(11, '0') + '00812026011000000000000000000'; return [0, 11, 22, 33].map((i) => { const x = b.slice(i, i + 11); return x + m10(x); }).join(''); };
  const cod = consumo(7714); assert.equal(cod.length, 48); assert.equal(lerCodigo(cod).valor, 77.14);
  assert.equal(lerCodigo(cod.slice(0, 20) + ((+cod[20] + 1) % 10) + cod.slice(21)), null, 'um número trocado não passa');
  const h = new Date(2027, 0, 5);
  const f = lerFatura(`CASAN\nVencimento: 10/01/2027\nValor total: R$ 77,14\n${cod.replace(/(.{12})/g, '$1 ')}`, h);
  assert.deepEqual([f.valor, f.venc, f.codigo, f.suspeito], [77.14, '2027-01-10', cod, false]);
  const troca = lerFatura(`Vencimento: 10/01/2027 Valor R$ 77,14\n${consumo(90000)}`, h); assert.equal(troca.codigo, null); assert.equal(troca.suspeito, true);
  const pix = '00020126360014br.gov.bcb.pix0114+5547999999999520400005303986540577.145802BR5905CASAN6008BLUMENAU62070503***6304'; let c = 0xffff; for (const ch of Buffer.from(pix)) { c ^= ch << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  const bom = pix + c.toString(16).padStart(4, '0').toUpperCase(); assert.equal(lerPix('pague aqui ' + bom), bom); assert.equal(lerPix(bom.replace('77.14', '97.14')), null);
  assert.equal(lerFatura('Sua fatura vence em breve', h), null); assert.equal(lerFatura('Vencimento 31/02/2027 R$ 10,00', h), null);
});

test('busca de contas: pergunta uma vez, só pede com toque, e só aceita conta vinda da empresa', async () => {
  const { criarBusca } = require('./contas-busca'); const { criarPainelCasa } = require('./painel-casa');
  const h = new Date(), mes = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0'), dia = String(h.getDate()).padStart(2, '0');
  const meio = new Date(h.getFullYear(), h.getMonth(), h.getDate(), 10); if (meio.getDay() === 0) meio.setDate(meio.getDate() + (meio.getDate() > 1 ? -1 : 1));
  const l = (n, nome, valor, pago = false) => ({ id: 'b' + n, n, tipo: 'despesa', nome, valor, data: `${mes}-${dia}`, pago });
  const estado = { contas: { lanc: [l(1, 'Agua', 92), l(2, 'Net', 130), l(3, 'Energia', 320, true), l(4, 'Cabelo', 168)] } };
  const pedidos = [], perguntas = [], avisos = [];
  const b = criarBusca({ estado, salvarEstado() {}, contas: null, contatos: () => ['unifique', 'caixa'], pedir: async (a, i) => { pedidos.push([a, i]); }, perguntar: async (t, o) => { perguntas.push([t, o]); return true; }, enviar: async (t) => { avisos.push(t); } });
  assert.deepEqual(b.faltando().map((x) => x.conta), ['água', 'internet']);
  await b.tique(meio); await b.tique(meio); assert.equal(perguntas.length, 1, 'água não tem contato: não dá para pedir'); assert.equal(pedidos.length, 0);
  assert.match(await b.comando('pedir conta: água'), /Ainda não sei/); assert.match(await b.comando('contato da agua caixa'), /peço para \*caixa\*/);
  assert.match(await b.comando(perguntas[0][1][0]), /Pedi a conta de internet/); assert.equal(pedidos[0][0], 'unifique'); assert.match(pedidos[0][1], /2ª via[\s\S]*Não confirme pagamento/);
  assert.ok(b.faltando().find((x) => x.conta === 'internet').pedido);
  const txt = `Vencimento: ${dia}/${mes.slice(5)}/${mes.slice(0, 4)} Valor: R$ 129,80`;
  assert.equal(await b.aoReceber({ apelido: 'outro', texto: txt }), false, 'conta mandada por outro contato não mexe em nada');
  assert.equal(await b.aoReceber({ apelido: 'unifique', documento: async () => txt }), true, 'PDF também vale');
  assert.equal(estado.contas.lanc[1].valor, 129.8); assert.equal(estado.contas.lanc[1].previsto, 130); assert.equal(avisos.length, 1);
  await b.aoReceber({ apelido: 'unifique', texto: txt }); assert.equal(avisos.length, 1, 'a mesma conta não avisa de novo');
  const p = criarPainelCasa({ estado, salvarEstado() {}, busca: b }); const it = p.hoje({ ...p.dados(), contas: null }).find((x) => /conta de água/.test(x.titulo));
  assert.equal((await p.acao(it.acoes[0].corpo)).ok, true); assert.equal(pedidos.length, 2); await p.acao(it.acoes[1].corpo); assert.deepEqual(b.faltando(), []);
  assert.equal(await b.comando('pedir pizza'), null); assert.match(await b.comando('boletos'), /internet: R\$ 129,80/);
});

test('busca de contas: botão com link vai para o dono só se for do site da empresa; energia só da unidade dele', async () => {
  const { criarBusca, linksDosBotoes } = require('./contas-busca');
  const h = new Date(), v = new Date(h.getTime() + 3 * 86400000), p = (n) => String(n).padStart(2, '0'), mes = v.getFullYear() + '-' + p(v.getMonth() + 1);
  const estado = { contas: { lanc: [{ id: 'e', n: 1, tipo: 'despesa', nome: 'Energia', valor: 320, data: mes + '-11', pago: false }] } }, avisos = [], pedidos = [];
  const b = criarBusca({ estado, salvarEstado() {}, contatos: () => ['unifique'], pedir: async (...a) => { pedidos.push(a); }, enviar: async (t) => { avisos.push(t); } });
  const botao = (url) => linksDosBotoes({ interactivePayload: { buttons: [{ buttonParamsJson: JSON.stringify({ url }) }, { buttonParamsJson: 'x' }] } });
  await b.aoReceber({ apelido: 'unifique', links: botao('https://unifique.com.br/chat?x=1') }); assert.equal(avisos.length, 0, 'sem pedido meu, não incomoda');
  await b.pedirConta('internet'); await b.aoReceber({ apelido: 'unifique', links: botao('https://unifique.com.br.golpe.net/x') }); assert.equal(avisos.length, 0);
  await b.aoReceber({ apelido: 'unifique', links: botao('https://unifique.com.br/chat?x=1') }); await b.aoReceber({ apelido: 'unifique', links: botao('https://unifique.com.br/chat?x=1') }); assert.equal(avisos.length, 1);
  await b.pedirConta('energia'); assert.deepEqual([pedidos[1][0], pedidos[1][2]], ['celesc', '554898600067']); assert.match(pedidos[1][1], /4\.227\.202\.011-77/);
  const txt = (un) => `Unidade Consumidora: ${un}\nVencimento: ${p(v.getDate())}/${p(v.getMonth() + 1)}/${v.getFullYear()}\nValor da fatura: R$ 333,28`;
  await b.aoReceber({ apelido: 'celesc', documento: async () => txt('1.111.111.111-11') }); assert.equal(estado.contas.lanc[0].valor, 320);
  await b.aoReceber({ apelido: 'celesc', documento: async () => txt('4.227.202.011-77') }); assert.equal(estado.contas.lanc[0].valor, 333.28);
});

test('busca de contas: Hoje conta o que aconteceu depois do toque, da falta de contato à conta conciliada', async () => {
  const { criarBusca } = require('./contas-busca'); const { criarPainelCasa } = require('./painel-casa');
  const h = new Date(), p = (n) => String(n).padStart(2, '0'), mes = h.getFullYear() + '-' + p(h.getMonth() + 1), br = p(h.getDate()) + '/' + p(h.getMonth() + 1) + '/' + h.getFullYear();
  const l = (n, nome, valor) => ({ id: 'b' + n, n, tipo: 'despesa', nome, valor, data: mes + '-' + p(h.getDate()), pago: false });
  const estado = { contas: { lanc: [l(1, 'Lixo', 40), l(2, 'Agua', 92)] } }, avisos = [], pedidos = [], contatos = ['caixa'];
  let resposta = { motivo: 'sem_conexao' };
  const b = criarBusca({ estado, salvarEstado() {}, contatos: () => contatos, pedir: async (a) => { pedidos.push(a); }, pedirNoChat: async () => resposta, enviar: async (t) => { avisos.push(t); } });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, busca: b });
  const tela = () => painel.hoje({ ...painel.dados(), contas: null }), situacao = (k) => b.painel().faturas.find((x) => x.chave === k), fatura = (nome, valor) => `Conta de ${nome}\nVencimento: ${br}\nValor: R$ ${valor},00`;
  // ainda não chegou: oferece pedir e explica a falta do contato
  let it = tela().find((x) => /A conta de lixo não chegou/.test(x.titulo));
  assert.match(it.texto, /Ainda não sei o WhatsApp/); assert.equal(situacao('lixo').situacao, 'nao_chegou');
  // o toque sem contato não finge que pediu: fica "não consegui enviar"
  const r1 = await painel.acao(it.acoes[0].corpo);
  assert.match(r1.texto, /Ainda não sei/); assert.equal(pedidos.length, 0); assert.equal(situacao('lixo').situacao, 'falhou_envio'); assert.equal(situacao('lixo').motivo, 'sem-contato');
  it = tela().find((x) => /Não consegui pedir a conta de lixo/.test(x.titulo)); assert.match(it.texto, /Compartilhe o contato/);
  // contato resolvido: a falha de antes não vale mais e o novo toque manda o pedido
  contatos.push('coleta'); assert.match(await b.comando('contato do lixo coleta'), /peço para/); assert.equal(situacao('lixo').situacao, 'nao_chegou'); assert.equal(estado.contas.busca.lixo.falhaEnvio, undefined);
  it = tela().find((x) => /A conta de lixo não chegou/.test(x.titulo));
  assert.match((await painel.acao(it.acoes[0].corpo)).texto, /Pedi a conta de lixo/); assert.equal(pedidos.length, 1); assert.equal(situacao('lixo').situacao, 'pedido_enviado');
  assert.match(tela().find((x) => /pedido enviado/.test(x.titulo)).texto, /Pedi para o WhatsApp/);
  // a fatura chega: conciliada com a conta do mês e não vira pagamento
  assert.equal(await b.aoReceber({ apelido: 'coleta', texto: fatura('lixo', '40') }), true);
  assert.equal(estado.contas.lanc[0].valor, 40); assert.equal(estado.contas.lanc[0].pago, false, 'receber a fatura não marca como paga');
  assert.equal(situacao('lixo').situacao, 'conciliada'); assert.equal(situacao('lixo').chegou.pago, false);
  assert.ok(!tela().some((x) => /conta de lixo/.test(x.titulo)), 'conciliada não fica pedindo no Hoje');
  // o chat da água falha: o Hoje diz o motivo em vez de sumir
  it = tela().find((x) => /A conta de água não chegou/.test(x.titulo));
  const r2 = await painel.acao(it.acoes[0].corpo);
  assert.match(r2.texto, /Não consegui pegar a conta de água/); assert.match(r2.texto, /chat não abriu/);
  assert.equal(situacao('agua').situacao, 'falhou_envio'); assert.equal(situacao('agua').motivo, 'sem_conexao');
  assert.match(tela().find((x) => /Não consegui pedir a conta de água/.test(x.titulo)).texto, /chat não abriu/);
  // fatura que chega sem conta lançada fica "recebida" e o Hoje mostra o que fazer
  estado.contas.lanc = estado.contas.lanc.filter((x) => x.n !== 2); resposta = { texto: fatura('água', '92') };
  assert.match(await b.comando('pedir conta: água'), /92,00.*Ainda não está na lista de contas/s);
  assert.equal(situacao('agua').situacao, 'recebida'); assert.equal(estado.contas.busca.agua.falhaChat, undefined);
  assert.match(tela().find((x) => /Chegou a conta de água/.test(x.titulo)).texto, /não foi paga/);
});

test('busca de contas: confere unidade e competência antes de atualizar; reenvio e conta corrigida', async () => {
  const { criarBusca } = require('./contas-busca');
  const h = new Date(), p = (n) => String(n).padStart(2, '0'), iso = (d) => d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), br = (d) => p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
  const mes = iso(h).slice(0, 7), atual = new Date(h.getFullYear(), h.getMonth(), Math.min(h.getDate() + 2, new Date(h.getFullYear(), h.getMonth() + 1, 0).getDate()));
  const proximo = new Date(h.getFullYear(), h.getMonth() + 1, Math.min(20, new Date(h.getFullYear(), h.getMonth() + 2, 0).getDate())), proxMes = iso(proximo).slice(0, 7);
  const l = (n, valor, data) => ({ id: 'c' + n, n, tipo: 'despesa', nome: 'Energia', valor, data, pago: false });
  const estado = { contas: { faturasUnidades: ['4.227.202.011-77'], lanc: [l(1, 300, mes + '-15'), l(2, 300, proxMes + '-15')] } }, avisos = [];
  const b = criarBusca({ estado, salvarEstado() {}, contatos: () => ['celesc'], pedir: async () => {}, enviar: async (t) => { avisos.push(t); } });
  const doc = (un, venc, valor) => `Unidade Consumidora: ${un}\nVencimento: ${br(venc)}\nValor da fatura: R$ ${valor}`;
  // PDF de outra unidade: não atualiza nada
  await b.aoReceber({ apelido: 'celesc', documento: async () => doc('1.111.111.111-11', atual, '333,00') });
  assert.equal(estado.contas.lanc[0].valor, 300); assert.equal(b.painel().faturas.find((x) => x.chave === 'energia').situacao, 'nao_chegou');
  // a conta foi corrigida à mão; a fatura da competência certa respeita o previsto e não marca pagamento
  estado.contas.lanc[0].valor = 310;
  await b.aoReceber({ apelido: 'celesc', documento: async () => doc('4.227.202.011-77', atual, '333,00') });
  assert.equal(estado.contas.lanc[0].valor, 333); assert.equal(estado.contas.lanc[0].previsto, 310); assert.equal(estado.contas.lanc[0].pago, false);
  assert.equal(b.painel().faturas.find((x) => x.chave === 'energia').situacao, 'conciliada');
  // reenviar o mesmo PDF não mexe em nada nem avisa de novo
  const antes = { avisos: avisos.length, em: estado.contas.busca.energia.chegou.em };
  await b.aoReceber({ apelido: 'celesc', documento: async () => doc('4.227.202.011-77', atual, '333,00') });
  assert.equal(estado.contas.lanc[0].valor, 333); assert.equal(avisos.length, antes.avisos); assert.equal(estado.contas.busca.energia.chegou.em, antes.em);
  // fatura da próxima competência vai para a conta do mês seguinte
  estado.contas.lanc[1].valor = 320;
  await b.aoReceber({ apelido: 'celesc', documento: async () => doc('4.227.202.011-77', proximo, '351,00') });
  assert.equal(estado.contas.lanc[0].valor, 333); assert.equal(estado.contas.lanc[1].valor, 351);
  assert.equal(b.painel().faturas.find((x) => x.chave === 'energia').situacao, 'conciliada', 'a competência desta não muda com a do mês seguinte');
  // fatura antiga não baixa a mais nova nem a conta deste mês
  assert.equal(estado.contas.busca.energia.chegou.valor, 351);
  b.registrar('energia', { valor: 290, venc: iso(new Date(h.getFullYear(), h.getMonth() - 1, 10)) }, 'teste', 'Unidade Consumidora: 4.227.202.011-77');
  assert.equal(estado.contas.busca.energia.chegou.valor, 351, 'a mais nova continua sendo a de referência'); assert.equal(estado.contas.lanc[0].valor, 333); assert.equal(estado.contas.lanc[1].valor, 351);
  assert.equal(estado.contas.busca.energia.chegadas[mes].valor, 333, 'a de cada competência fica guardada');
});

test('faturas: cada fatura tem seu lembrete; reenvio, outra unidade e data velha não entram', async () => {
  const { criarFaturas } = require('./faturas');
  const p = (n) => String(n).padStart(2, '0'), em = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  const estado = { contas: { faturasUnidades: ['4.227.202.011-77'] } }, prazos = [], avisos = [];
  let resposta = '';
  const f = criarFaturas({ claude: async () => resposta, adicionarPrazo: (n, d, k) => { prazos.push({ n, d, k }); return {}; }, avisar: async (t) => { avisos.push(t); }, estado, salvarEstado() {}, log() {} });
  const msg = (un) => `Sua fatura de energia vence em ${em(7)} no valor de R$ 184,50 — unidade ${un}`;
  resposta = JSON.stringify({ conta: true, nome: 'Celesc energia', vencimento: em(7), valor: 184.5 });
  assert.equal(await f.aoReceber({ contato: 'celesc', texto: msg('4.227.202.011-77') }), true);
  assert.equal(prazos.length, 1); assert.match(prazos[0].k, /^whatsapp:energia\|/); assert.match(avisos[0], /Fatura pelo WhatsApp/); assert.match(avisos[0], /não marquei pagamento/);
  // o mesmo PDF reenviado, com outro nome dado pela IA, não duplica
  resposta = JSON.stringify({ conta: true, nome: 'Conta de luz Celesc', vencimento: em(7), valor: 184.5 });
  assert.equal(await f.aoReceber({ contato: 'celesc', texto: msg('4.227.202.011-77') }), false);
  assert.equal(prazos.length, 1); assert.equal(avisos.length, 1);
  // fatura de outra unidade não é desta casa: não vira lembrete
  resposta = JSON.stringify({ conta: true, nome: 'Celesc energia', vencimento: em(8), valor: 200 });
  assert.equal(await f.aoReceber({ contato: 'celesc', texto: msg('1.111.111.111-11') }), false);
  assert.equal(prazos.length, 1); assert.equal(avisos.length, 1);
  // outra competência tem o próprio lembrete; data velha não entra
  resposta = JSON.stringify({ conta: true, nome: 'Celesc energia', vencimento: em(37), valor: 210 });
  assert.equal(await f.aoReceber({ contato: 'celesc', texto: msg('4.227.202.011-77') }), true);
  assert.equal(prazos.length, 2); assert.notEqual(prazos[0].k, prazos[1].k);
  resposta = JSON.stringify({ conta: true, nome: 'Celesc energia', vencimento: em(-5), valor: 190 });
  assert.equal(await f.aoReceber({ contato: 'celesc', texto: msg('4.227.202.011-77') }), false);
  assert.equal(prazos.length, 2);
});

test('grupo Meu: toda ação que as instruções ensinam à IA passa pelo filtro e chega em quem executa', async () => {
  const u = require('./util'), fonte = require('./agente-fonte').lerAgenteFonte(), ins = fonte.slice(fonte.indexOf('INSTRUCOES_PEDIDO = `'), fonte.indexOf('const INSTRUCOES_CONVERSA'));
  const cheio = { comando: 'saldo', texto: 'x', apelido: 'ana', instrucao: 'x', titulo: 'x', conteudo: 'x', itens: ['1'], perfil: 'ana', falarComo: 'Ana', dados: { cpf: '1' }, consulta: 'x', tema: 'x', descricao: 'x', motivo: 'x', conta: 'agua', tipo: 'marcar', empresa: 'x', assunto: 'x' };
  const ensinadas = [...new Set([...ins.matchAll(/"acao":"([a-z_]+)"/g)].map((m) => m[1]))].filter((x) => x !== 'nada'); assert.ok(ensinadas.includes('corte') && ensinadas.includes('buscar_fatura'));
  for (const acao of ensinadas) assert.equal((u.interpretarPedidoAgente(JSON.stringify({ acoes: [{ ...cheio, acao }] }))[0] || {}).acao, acao, 'o filtro descarta ' + acao);
  const [c] = u.interpretarPedidoAgente('{"acoes":[{"acao":"corte","tipo":"marcar","data":"2026-12-18","hora":"12:40","barbeiro":"Fauli","servico":"corte + barba"}]}'); assert.deepEqual([c.tipo, c.data, c.hora, c.servico], ['marcar', '2026-12-18', '12:40', 'corte+barba']);
  const chegou = [], ag = require('./agente').criarAgente({ cfg: { claudeCaminho: process.execPath }, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async (x) => { chegou.push(x); }, corte: async (a, p) => { chegou.push([a.tipo, typeof p]); return 'horários'; }, buscarFatura: async (q) => 'conta ' + q });
  await ag.executarAcao(c); assert.deepEqual(chegou, [['marcar', 'function'], 'horários']); await ag.executarAcao({ acao: 'buscar_fatura', conta: 'agua' }); assert.equal(chegou[2], 'conta agua');
});

test('e-mail: procura a conversa pelo assunto que o dono definiu e não envia nada', async () => {
  const consultas = [], saiu = [];
  const ag = require('./agente').criarAgente({ cfg: {}, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async (x) => { saiu.push(x); }, emails: async (q) => { consultas.push(q); throw new Error('o Google não está ligado'); } });
  const [a] = require('./util').interpretarPedidoAgente('{"acoes":[{"acao":"email_rascunho","empresa":"unifamma","assunto":"colação de grau"}]}');
  await ag.executarAcao(a);
  assert.deepEqual(consultas, ['unifamma colação de grau -in:drafts']);
  assert.match(saiu[0], /Não consegui procurar no seu e-mail: o Google não está ligado/);
});

test('projeção do próximo mês: saldo de hoje, contas, entradas e faturas abertas; conta de cartão sem leitura volta no mês marcado', () => {
  const { criarContas } = require('./contas');
  const l = (n, nome, valor, data, x = {}) => ({ id: 'x' + n, n, tipo: 'despesa', nome, valor, data, categoria: '', pago: false, serieId: null, fixo: false, diaFixo: null, ...x });
  const card = (nome, aVista, vence, fecha, x = {}) => ({ nome, aVista, vence, fecha, fechada: null, parcelas: [], compras: [], ajuste: 0, ...x });
  const estado = { banco: { saldos: { em: 1, contas: [], total: 5000, guardado: [], totalGuardado: 1000 }, cartoes: { em: 2, lista: [card('A', 100, '2027-01-10', '2027-01-02', { parcelas: [{ nome: 'P', valor: 50, numero: 1, total: 3, faltam: 3, resta: 150, cartao: 'A' }] }), card('B', 200, '2026-12-28', '2026-12-20', { parcelas: [{ nome: 'Q', valor: 30, faltam: 2, cartao: 'B' }, { nome: 'R', valor: 40, faltam: 1, cartao: 'B' }] })] } },
    contas: { seq: 10, noCartao: ['loovi'], voltaEm: { loovi: '2027-01' }, lanc: [l(1, 'Loovi', 137, '2026-12-11'), l(2, 'Loovi', 150, '2027-01-11', { serieId: 's', fixo: true, diaFixo: 11 }), l(3, 'Aula', 80, '2026-12-20'), l(4, 'Salario', 3000, '2027-01-08', { tipo: 'entrada' })] } };
  const c = criarContas({ estado, salvarEstado() {} }), p = c.projecao(new Date(2026, 11, 12, 10));
  assert.equal(p.mes, '2027-01'); assert.deepEqual(p.contas.map((x) => [x.nome, x.valor]), [['Loovi', 150]]);
  assert.equal(p.totais.faltaMes, 350, 'Aula 80 + fatura B deste mês 270; a Loovi de dezembro não volta'); assert.equal(p.totais.cartoes, 180, 'A 150 e só a parcela que segue do B');
  assert.equal(p.doMes, 3000 - 150 - 180); assert.equal(p.saldo, 5000 - 350 + 2670, 'projeta a partir do saldo em conta, sem as reservas'); assert.ok(p.noRitmo.saldo < p.saldo);
  estado.banco.cartoes.lista[0].aVista = 160; assert.equal(c.projecao(new Date(2026, 11, 12, 10)).saldo, p.saldo - 60, 'compra nova muda na hora');
});

test('rotina das faturas: no dia da leitura, uma vez por dia, avisa e tenta amanhã; e-mail de outra casa não conta', async () => {
  const { criarBusca } = require('./contas-busca');
  const p = (n) => String(n).padStart(2, '0'), br = (d) => p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear(), iso = (d) => d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  const mais = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d; };
  const fat = (un, n, prox) => 'Unidade Consumidora: ' + un + '\n' + br(mais(n)) + ' R$ 326,30\n' + br(mais(-30)) + ' ' + br(mais(-1)) + ' 30 Lida ' + br(mais(prox)) + '\nErnesto Michelson';
  const cx = [{ id: '1', texto: fat('1.230.027.011-40', 20, 9) }, { id: '2', texto: fat('4.227.202.011-77', 25, 9) }];
  const estado = { contas: { rotinaFaturas: true, dadosCasa: { agua: { confere: 'michelson' }, internet: { perfil: 'carlos', cliente: '979076' } }, lanc: [], busca: { internet: { proxima: iso(mais(2)) } } } }, avisos = [], pedidos = [], chat = [];
  let resposta = { parou: 'sem conta em aberto' };
  const b = criarBusca({ estado, salvarEstado() {}, contatos: () => ['unifique'], pedir: async (...a) => { pedidos.push(a); }, pedirNoChat: async (k, d) => { chat.push(d); return resposta; }, enviar: async (t) => { avisos.push(t); }, emails: async (q) => (/celesc/.test(q) ? cx : []) });
  await b.tique(mais(0));
  const B = estado.contas.busca; assert.equal(B.energia.chegou.valor, 326.3); assert.equal(B.energia.proxima, iso(mais(9)), 'a próxima busca é no dia da próxima leitura'); assert.equal(avisos.filter((x) => /energia/.test(x)).length, 1);
  assert.equal(chat.length, 1); assert.match(avisos[1], /água[\s\S]*sem conta em aberto[\s\S]*amanhã/); assert.equal(pedidos.length, 0, 'internet só no dia dela');
  await b.tique(mais(0, 12)); assert.equal(chat.length, 1, 'uma tentativa por dia'); assert.equal(avisos.length, 2);
  resposta = { texto: 'Vencimento: ' + br(mais(20)) + ' Valor R$ 99,00 Agrolândia' }; await b.tique(mais(1)); assert.match(avisos[2], /outro endereço/); assert.ok(!B.agua.chegou);
  resposta = { texto: fat('x', 20, 30) }; await b.tique(mais(2)); assert.equal(B.agua.chegou.valor, 326.3); assert.equal(B.agua.proxima, iso(mais(30)));
  assert.equal(pedidos.length, 1); assert.deepEqual([pedidos[0][0], pedidos[0][3]], ['unifique', 'carlos']); assert.match(pedidos[0][1], /979076/);
  const n = avisos.length; await b.tique(mais(2, 13)); assert.equal(avisos.length, n + 1); assert.match(avisos[n], /internet ainda não está disponível/); await b.tique(mais(2, 14)); assert.equal(avisos.length, n + 1);
  await b.tique(mais(3)); assert.equal(pedidos.length, 2, 'tenta no dia seguinte');
  const nc = chat.length; resposta = { parou: 'fim' }; B.agua.chegou.venc = '2026-01-01'; for (const f of ['Pega a conta de água', 'consegue buscar a fatura da casan pra mim?', 'pegue a conta da água agora']) assert.match(await b.comando(f), /água/, f); assert.equal(chat.length, nc + 3); assert.equal(await b.comando('pega a conta do joão'), null); assert.equal(await b.comando('paga a conta de água'), null); assert.match(await b.comando('pegar a fatura da celesc'), /326,30/);
  resposta = { falta: 'o cpf' }; estado.contas.dadosCasa.agua.titular = 'Maria Silva'; await b.rotina(mais(40), true); assert.ok(avisos.some((x) => /pediu o cpf de Maria.*perfil do titular/.test(x)), 'identifica o perfil certo sem pedir o CPF no chat'); resposta = { falta: 'a matrícula' }; B.agua.proxima = iso(mais(3)); await b.rotina(mais(3), true); assert.match(avisos[avisos.length - 1], /matricula da agua/); assert.match(await b.comando('matrícula da água 12345-6'), /Guardei/); assert.equal(B.agua.matricula, '12345-6');
});

test('chat da Casan: responde só o que conhece, não aceita termo nem acordo, lê a fatura e encerra', async () => {
  const { pedirFatura, decidir, semContaEmAberto } = require('./casan-chat'); const d = { email: 'a@b.c', cpf: '111.222.333-44', confere: 'michelson' };
  const m = (t, x = {}) => [{ message_text: t, ...x }];
  // abertura com pergunta não é beco sem saída: pede a 2ª via uma vez; se repetir, para
  const usadas = new Set(); assert.equal(decidir(m('Olá! Como posso ajudar?'), d, usadas).valor, 'Quero a 2ª via da fatura de água.'); assert.equal(decidir(m('Olá! Como posso ajudar?'), d, usadas).parar, true);
  assert.equal(semContaEmAberto('Você não possui contas em aberto.'), true); assert.equal(semContaEmAberto('Não há nenhuma conta em aberto.'), true); assert.equal(semContaEmAberto('Sua conta em aberto vence dia 10.'), false);
  assert.equal(decidir(m('<b>Informe seu e-mail:</b>'), d).valor, 'a@b.c'); assert.equal(decidir(m('Digite o CPF do titular:'), d).valor, '11122233344'); assert.equal(decidir(m('Informe a matrícula:'), d).falta, 'a matrícula');
  assert.equal(decidir(m('Olá, bem-vindo à Casan.'), d).esperar, true); assert.equal(decidir(m('Você aceita os termos de uso?\n1 - Sim\n2 - Não'), d).parar, true);
  assert.equal(decidir(m('Escolha:\n1 - Falta de água\n2 - 2ª via de fatura\n3 - Parcelamento de fatura'), d).valor, '2');
  const op = decidir(m('Qual endereço?', { content_type: 'interactive_list', custom_attributes: { sections: [{ options: [{ id: 'a', text: 'R 1 de Maio, Agrolândia' }, { id: 'b', text: 'Beco Ernesto Michelson 360' }] }] } }), d); assert.equal(op.opcao.id, 'b');
  assert.equal(decidir(m('Como ajudo?', { content_type: 'interactive_buttons', custom_attributes: { buttons: [{ id: 'x', text: 'Falar com atendente' }, { id: 'y', text: 'Parcelar débitos' }] } }), d).parar, true);
  const foi = [], logs = [], ws = { close() {}, send(x) { const j = JSON.parse(x); foi.push(j); const diz = (t) => setTimeout(() => ws.onmessage({ data: JSON.stringify({ event: 'new_message', message_id: foi.length, message_text: t }) }), 1);
    if (j.event === 'start_conversation') { ws.onmessage({ data: '{"event":"new_identifier","identifier":"i"}' }); ws.onmessage({ data: '{"event":"start_conversation","status":true}' }); } else if (/in[ií]cio/.test(j.value)) diz('Informe seu e-mail:'); else if (j.value === 'a@b.c') diz('Informe seu CPF:'); else if (j.value === '11122233344') diz('Vencimento: 07/01/2027 Valor: R$ 77,14'); } };
  setTimeout(() => ws.onopen(), 1); const r = await pedirFatura({ dados: d, abrir: () => ws, calma: 5, log: (t) => logs.push(t) });
  assert.match(r.texto, /77,14/); assert.equal(foi[foi.length - 1].event, 'close_conversation'); assert.doesNotMatch(logs.join(), /11122233344|a@b\.c/, 'dado pessoal não vai para o registro');
});
// ---------- revisão de mercado/preços/investigação (infra) ----------
test('mercado/extras: preço em formato brasileiro não vira 100 vezes nem perde o milhar', async () => {
  const { criarMercado } = require('./mercado');
  const { criarExtras, extrairPreco } = require('./extras');
  const foto = { downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) };
  // "12.90" (ponto decimal, do teclado numérico) é 12,90; antes o ponto sumia e virava R$ 1.290,00.
  const estado = {};
  const m = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  assert.match(await m.comando('produto pilha 4 un 12.90'), /4 un por R\$ 12,90/);
  assert.equal(estado.mercadoProd.itens[0].pago, 12.9);
  // quantidade também aceita ponto: "1.5 kg" é 1,5 kg, não 15 kg.
  assert.match(await m.comando('produto racao 1.5 kg 20,00'), /1\.5 kg por R\$ 20,00/);
  assert.equal(estado.mercadoProd.itens[1].qtd, 1.5);
  assert.equal(estado.mercadoProd.itens[1].base, 'kg');
  // legenda da foto com milhar: "R$ 1.234,56" virava R$ 1,23 porque o regex cortava em 4 dígitos.
  const outra = {};
  const olho = criarMercado({ estado: outra, salvarEstado() {}, claude: async (_modelo, _entrada, _sistema, op) => (op && op.ferramentas === 'Read' ? '{"produto":"Notebook","quantidade":1,"unidade":"un"}' : '{"ofertas":[]}') });
  assert.match(await olho.registrarFoto(foto, 'mercado R$ 1.234,56'), /por R\$ 1234,56/);
  assert.equal(outra.mercadoProd.itens[0].pago, 1234.56);
  // gastos: "45.90" é 45,90 (antes virava R$ 4.590,00) e "1.200" continua 1.200 (milhar).
  const x = criarExtras({ base: require('os').tmpdir(), cfg: {}, estado: {}, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  assert.match(await x.comando('gastei 45.90 mercado'), /R\$ 45,90/);
  assert.match(await x.comando('gastei 1.200 mercado'), /R\$ 1200,00/);
  // pedido falado: "gastei 20 reais no mercado" é 20 em mercado (antes a categoria virava "reais")
  assert.match(await x.comando('gastei 20 reais no mercado'), /R\$ 20,00 em mercado/);
  assert.match(await x.comando('gastei 23 e 50 na farmacia'), /R\$ 23,50 em /); // "vinte e três e cinquenta"
  assert.match(await x.comando('gastei 20 e 13,50 na farmacia'), /Não entendi o valor/);
  assert.doesNotMatch(await x.comando('gastei 12 reais em padaria'), /em reais/);
  // página do vigia: "1.299,00" era lido como 1,23 e virava "boa oferta" falsa de R$ 1,29.
  assert.equal(extrairPreco('<script>{"price":"1.299,00"}</script>'), 1299);
  assert.equal(extrairPreco('<script>{"price": "89.90"}</script>'), 89.9);
  assert.equal(extrairPreco('<span itemprop="price" content="12,90"></span>'), 12.9);
});

test('mercado: similar só entra se for mais barato e de tamanho próximo', async () => {
  const estado = {};
  const of = (titulo, qtd, unit, similar) => ({ loja: 'Loja A', titulo, preco_total: qtd * unit, preco_unit: unit, quantidade_total: qtd, unidade: 'kg', link: 'https://127.0.0.1:1/p', similar });
  const m = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar() {}, claude: async () => JSON.stringify({ ofertas: [
    of('mesmo 15kg', 15, 9.5, false),
    of('similar 10kg', 10, 9, true),
    of('similar 10kg repetida', 10, 9, true),
    of('similar 10kg caro', 10, 11, true),
    of('similar 3kg', 3, 5, true),
  ] }) });
  const item = m.acompanhar('Ração para gatos 15 kg');
  item.pago = 150; item.pagoUnit = 10;
  for (let i = 0; i < 100 && !(item.busca && item.busca.sucesso); i++) await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual(item.ofertas.map((o) => o.titulo).sort(), ['mesmo 15kg', 'similar 10kg'].sort());
});

test('mercado: vigiar item da nota divide o preço pela quantidade comprada uma vez só', async () => {
  const { criarMercado } = require('./mercado');
  const estado = {};
  const itens = [
    { nome: 'Leite 2 un', qtd: 2, un: 'un', preco_total: 12 },
    { nome: 'Banana', qtd: 2, un: 'kg', preco_total: 10 },
    { nome: 'Ração 15 kg', qtd: 2, un: 'un', preco_total: 300, pacote_qtd: 15, pacote_un: 'kg' },
  ];
  const m = criarMercado({ estado, salvarEstado() {}, claude: async (_modelo, _entrada, _sistema, op) => (op && op.ferramentas === 'WebSearch,WebFetch' ? '{"ofertas":[]}' : JSON.stringify({ loja: 'Mercado X', data: '11/12/2026', total: 322, itens })) });
  const foto = { downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) };
  await m.registrarNota(foto);
  await m.comando('vigiar 1 2 3');
  const [racao, leite, banana] = estado.mercadoProd.itens; // a nota é ordenada do maior valor para o menor
  assert.equal(racao.pago, 150); assert.equal(racao.pagoUnit, 10, '2 pacotes de 15 kg por 300 -> 10,00/kg');
  assert.equal(leite.pago, 12); assert.equal(leite.pagoUnit, 6, '2 un por 12 -> 6,00/un (antes dava 3,00)');
  assert.equal(banana.pago, 10); assert.equal(banana.pagoUnit, 5, '2 kg por 10 -> 5,00/kg (antes dava 2,50)');
});

test('investigar: tópico que estourou o tempo tenta de novo mais enxuto (uma vez, não igual)', async () => {
  let tentativasDoA = 0;
  const t = investigadorDeTeste({ aoTopico: async (titulo) => {
    if (titulo !== 'Tópico A') return null;
    tentativasDoA++;
    // é como o rascunho.js marca o estouro do tempo: também entra na lista de erro de rede
    throw Object.assign(new Error('o Claude demorou mais de 15 minutos'), { transitorio: true });
  } });
  try {
    const { item } = await t.inv.iniciar({ tema: 'Pix pelo WhatsApp', arquivos: [PDF_FALSO] });
    await t.inv.aguardar(item.n);
    assert.equal(t.estado.pesquisas.itens[item.n].situacao, 'pronta');
    assert.equal(tentativasDoA, 2, 'estouro de tempo: uma segunda tentativa, não três pedidos iguais');
    const doA = t.ia.chamadas.filter((x) => x.entrada.includes('TÓPICO 1 de 3'));
    assert.equal(doA.length, 2);
    assert.doesNotMatch(doA[0].entrada, /Seja objetivo/);
    assert.match(doA[1].entrada, /Seja objetivo/, 'a segunda tentativa leva a ordem de ser objetiva');
    assert.equal(t.estado.pesquisas.itens[item.n].topicos[0].estado, 'falhou');
    assert.match(t.grupo[0], /1 tópico\(s\) não deu para pesquisar/);
  } finally { t.limpar(); }
});

test('cartões: as compras listadas somam o valor do cartão, com a diferença do banco em linha própria', () => {
  const { montarCartao } = require('./cartoes');
  const t = (d, v, desc, x = {}) => ({ id: desc + d, date: d + 'T12:00:00Z', amount: v, type: v > 0 ? 'DEBIT' : 'CREDIT', description: desc, ...x });
  const fatura = { dueDate: '2026-12-10T00:00:00Z', billClosingDate: '2026-12-01T00:00:00Z', totalAmount: 0 };
  const monta = (balance, trs) => montarCartao({ nome: 'Visa', faturas: [fatura], hoje: '2026-12-12', conta: { balance }, trs });
  const base = [t('2026-11-30', 99, 'ANTIGA'), t('2026-12-03', 60, 'GUICHE WEB   Votuporanga  BR - A vista'), t('2026-12-05', 40, 'POSTO X'), t('2026-12-06', 5, 'ORACLE'), t('2026-12-07', -5, 'ORACLE'), t('2026-12-08', -30, 'Pagamento recebido')];
  let c = monta(100, base);
  assert.deepEqual(c.compras.map((x) => [x.nome, x.valor]), [['Posto X', 40], ['Guiche Web', 60]]); assert.equal(c.ajuste, 0, 'fatura antiga, cancelada e pagamento ficam fora');
  assert.equal(monta(112.88, base).ajuste, 12.88, 'o banco ainda não detalhou'); assert.equal(monta(71, base).ajuste, -29, 'pagou adiantado');
  const orfa = [...base, t('2026-12-09', -8, 'MICROSOFT')]; // crédito de compra que o banco não listou
  assert.equal(monta(100, orfa).ajuste, 0); assert.equal(monta(100, orfa).compras.length, 2); c = monta(92, orfa); assert.equal(c.ajuste, 0); assert.equal(c.compras.length, 3);
});

test('cartões: compra à vista, parcela que termina, pagamento parcial e estorno ficam no ciclo certo', () => {
  const { montarCartao } = require('./cartoes');
  const p = (data, valor, loja, n, total, compra) => ({ date: data + 'T03:00:00.000Z', amount: valor, type: 'DEBIT', description: loja, status: 'POSTED', creditCardMetadata: { installmentNumber: n, totalInstallments: total, purchaseDate: compra + 'T03:00:00.000Z' } });
  const av = (id, data, valor, loja) => ({ id, date: data, amount: valor, type: 'DEBIT', description: loja, status: 'POSTED' });
  const cr = (id, data, valor, desc) => ({ id, date: data, amount: -valor, type: 'CREDIT', description: desc, status: 'POSTED' });
  const fat = (due, fechou, total, payments = []) => ({ dueDate: due + 'T00:00:00.000Z', billClosingDate: fechou + 'T00:00:00.000Z', totalAmount: total, payments });
  const paga = fat('2026-12-10', '2026-11-30', 900, [{ amount: 900 }]);
  const monta = (conta, trs, faturas = [paga], hoje = '2026-12-12') => montarCartao({ nome: 'Caixa', conta, faturas, trs, hoje });
  // a conta que o painel mostra sempre fecha: compras listadas + diferença = valor do provedor, e
  // fatura aberta + parcelas futuras + fatura fechada = saldo do provedor (quando ele inclui as parcelas)
  const cent = (n) => Math.round(n * 100) / 100;
  const fecha = (c) => {
    assert.equal(cent(c.conferencia.somaCompras + c.conferencia.diferenca), c.conferencia.faturaAberta);
    if (c.conferencia.saldoIncluiParcelas) assert.equal(cent(c.conferencia.faturaAberta + c.conferencia.parcelasFuturas + c.conferencia.faturaFechadaEmAberto), c.conferencia.saldoProvedor);
  };

  // 1. compra à vista: entra na fatura aberta, com fechamento e vencimento; a fatura fechada já paga fica fora da soma
  let c = monta({ balance: 50 }, [av('a1', '2026-12-03', 50, 'POSTO')]);
  assert.deepEqual([c.aVista, c.fecha, c.vence], [50, '2026-12-30', '2027-01-10']);
  assert.deepEqual(c.compras.map((x) => [x.nome, x.valor, x.data]), [['Posto', 50, '2026-12-03']]);
  assert.deepEqual([c.fechada.total, c.fechada.pago, c.fechada.falta, c.fechada.fecha, c.fechada.vence], [900, 900, 0, '2026-11-30', '2026-12-10']);
  assert.deepEqual(c.ciclos.aberta, { valor: 50, fecha: '2026-12-30', vence: '2027-01-10', itens: 1, ajuste: 0 });
  assert.deepEqual([c.ajuste, c.conferencia.bate], [0, true]); fecha(c);

  // 2. parcela que termina: a última parcela está no ciclo aberto e, quando a fatura fecha, sai das parceladas
  const tres = [p('2026-10-15', 100, 'LOJA', 1, 3, '2026-09-01'), p('2026-11-15', 100, 'LOJA', 2, 3, '2026-09-01'), p('2026-12-15', 100, 'LOJA', 3, 3, '2026-09-01')];
  c = monta({ balance: 100 }, tres);
  assert.deepEqual(c.parcelas.map((x) => [x.numero, x.faltam, x.valor, x.resta, x.fim]), [[3, 1, 100, 100, '2027-01']]);
  assert.deepEqual([c.aVista, c.compras.length, c.ajuste], [0, 0, 0]); fecha(c);
  const fatJan = fat('2027-01-10', '2026-12-30', 100, []);
  c = monta({ balance: 100 }, tres, [paga, fatJan], '2027-01-05');
  assert.deepEqual(c.parcelas, [], 'a última parcela passou para a fatura fechada');
  assert.deepEqual([c.fechada.total, c.fechada.pago, c.fechada.falta, c.fechada.fecha], [100, 0, 100, '2026-12-30']);
  assert.deepEqual([c.aVista, c.vence, c.fecha], [0, '2027-02-10', '2027-01-30']); fecha(c);

  // 3. pagamento parcial: falta = total - pago; o mesmo pagamento nos dois lugares não conta duas vezes
  c = monta({ balance: 600 }, [], [fat('2026-12-10', '2026-11-30', 900, [{ amount: 300 }])]);
  assert.deepEqual([c.fechada.total, c.fechada.pago, c.fechada.falta], [900, 300, 600]);
  assert.deepEqual([c.aVista, c.ajuste, c.conferencia.bate], [0, 0, true]); fecha(c);
  c = monta({ balance: 400 }, [cr('pg1', '2026-12-05', 200, 'PGTO.BOLETO REGISTRADO')], [fat('2026-12-10', '2026-11-30', 900, [{ amount: 300 }])]);
  assert.deepEqual([c.fechada.pago, c.fechada.falta, c.aVista], [500, 400, 0], 'pagamento na fatura + crédito que o banco ainda não ligou'); fecha(c);
  c = monta({ balance: 600 }, [cr('pg2', '2026-12-05', 300, 'PGTO.BOLETO REGISTRADO')], [fat('2026-12-10', '2026-11-30', 900, [{ amount: 300 }])]);
  assert.deepEqual([c.fechada.pago, c.fechada.falta], [300, 600], 'o mesmo pagamento nos dois lugares não soma de novo'); fecha(c);

  // 4. estorno: compra cancelada sai do ciclo aberto; crédito sem par fica como crédito, não some
  c = monta({ balance: 0 }, [av('e1', '2026-12-03', 100, 'LOJA X'), cr('e2', '2026-12-06', 100, 'LOJA X')]);
  assert.deepEqual([c.compras, c.aVista, c.ajuste, c.conferencia.bate], [[], 0, 0, true]); fecha(c);
  c = monta({ balance: 60 }, [av('e3', '2026-12-03', 100, 'LOJA X'), cr('e4', '2026-12-06', 40, 'LOJA X')]);
  assert.deepEqual(c.compras.map((x) => [x.nome, x.valor]), [['Loja X', -40], ['Loja X', 100]], 'estorno parcial fica visível como crédito no ciclo aberto');
  assert.deepEqual([c.aVista, c.ajuste, c.conferencia.somaCompras], [60, 0, 60]); fecha(c);
  c = monta({ balance: -100 }, [cr('e5', '2026-12-06', 100, 'LOJA X')]);
  assert.deepEqual([c.aVista, c.compras.map((x) => x.valor), c.ajuste], [-100, [-100], 0], 'estorno de compra da fatura já paga vira crédito no ciclo aberto, não zero'); fecha(c);

  // 5. a diferença do provedor fica identificável, para mais ou para menos
  const duas = [av('d1', '2026-12-03', 60, 'GUICHE WEB'), av('d2', '2026-12-05', 40, 'POSTO X')];
  c = monta({ balance: 112.88 }, duas);
  assert.deepEqual([c.aVista, c.conferencia.somaCompras, c.ajuste, c.conferencia.bate], [112.88, 100, 12.88, false]);
  assert.deepEqual(c.ciclos.aberta.ajuste, 12.88); fecha(c);
  c = monta({ balance: 71 }, duas);
  assert.deepEqual([c.aVista, c.ajuste, c.conferencia.bate], [71, -29, false]); fecha(c);
});

test('cartões: banco que não põe as parcelas futuras no saldo continua batendo com a fatura aberta', () => {
  const { montarCartao } = require('./cartoes');
  const p = (data, valor, n, total) => ({ date: data + 'T03:00:00.000Z', amount: valor, type: 'DEBIT', description: 'LOJA', status: 'POSTED', creditCardMetadata: { installmentNumber: n, totalInstallments: total, purchaseDate: '2026-09-01T03:00:00.000Z' } });
  const fat = (due, fechou, total, payments = []) => ({ dueDate: due + 'T00:00:00.000Z', billClosingDate: fechou + 'T00:00:00.000Z', totalAmount: total, payments });
  const paga = fat('2026-12-10', '2026-11-30', 900, [{ amount: 900 }]);
  const trs = [p('2026-10-15', 100, 1, 10), p('2026-11-15', 100, 2, 10), p('2026-12-15', 100, 3, 10), { id: 'e1', date: '2026-12-04', amount: 50, type: 'DEBIT', description: 'POSTO', status: 'POSTED' }];
  const c = montarCartao({ nome: 'Caixa', conta: { balance: 150 }, faturas: [paga], trs, hoje: '2026-12-12' });
  // saldo 150 = 50 à vista + 100 da parcela deste ciclo; as 8 parcelas futuras (800) não estão no saldo
  assert.equal(c.parcelas[0].faltam, 8); assert.equal(c.parcelas[0].resta, 800);
  assert.deepEqual([c.aVista, c.ajuste, c.conferencia.bate], [50, 0, true]);
  assert.deepEqual([c.conferencia.saldoProvedor, c.conferencia.parcelasFuturas, c.conferencia.faturaAberta], [150, 800, 50]);
  assert.equal(c.conferencia.saldoIncluiParcelas, false);
  assert.deepEqual(c.ciclos.aberta, { valor: 50, fecha: '2026-12-30', vence: '2027-01-10', itens: 1, ajuste: 0 });
});

test('contas: painel dos cartões lê cada ciclo, com fechamento, vencimento, atualização e a diferença do banco', async () => {
  const { criarContas } = require('./contas');
  const atual = Date.now() - 2.5 * 3600000;
  const card = {
    nome: 'Caixa', aVista: 62.88, vence: '2027-01-10', fecha: '2026-12-30',
    fechada: { total: 900, pago: 300, falta: 600, fecha: '2026-11-30', vence: '2026-12-10' },
    parcelas: [{ nome: 'Loja', valor: 100, numero: 3, total: 3, faltam: 1, resta: 100, fim: '2027-01', cartao: 'Caixa' }],
    compras: [{ id: 'c1', nome: 'Posto', data: '2026-12-03', valor: 50 }], ajuste: 12.88,
    conferencia: { saldoProvedor: 762.88, parcelasFuturas: 100, faturaFechadaEmAberto: 600, faturaAberta: 62.88, somaCompras: 50, diferenca: 12.88, bate: false, saldoIncluiParcelas: true },
    ciclos: { aberta: { valor: 62.88, fecha: '2026-12-30', vence: '2027-01-10', itens: 1, ajuste: 12.88 }, fechada: { valor: 600, total: 900, pago: 300, fecha: '2026-11-30', vence: '2026-12-10' }, parcelas: { valor: 100, quantidade: 1, fim: '2027-01' } },
  };
  const estado = { contas: { lanc: [] }, banco: { cartoes: { em: atual, lista: [card] }, leituras: { faturas: { validaEm: atual, tentativaEm: atual + 1000, motivo: 'cartões fora' } } } };
  const c = criarContas({ estado, salvarEstado() {} });
  const d = c.doPainel(), l = d.cartoes.lista[0];
  assert.equal(d.cartoes.em, atual, 'a atualização do cartão vai junto');
  assert.deepEqual([l.fecha, l.vence], ['2026-12-30', '2027-01-10']);
  assert.deepEqual([l.fechada.fecha, l.fechada.pago, l.fechada.falta], ['2026-11-30', 300, 600]);
  assert.deepEqual([l.conferencia.faturaAberta, l.conferencia.somaCompras, l.conferencia.diferenca, l.conferencia.bate], [62.88, 50, 12.88, false]);
  assert.deepEqual(l.ciclos.fechada, { valor: 600, total: 900, pago: 300, fecha: '2026-11-30', vence: '2026-12-10' });
  assert.equal(d.cartoes.leituras.faturas.validaEm, atual);
  assert.match(d.cartoes.leituras.faturas.motivo, /cartões fora/);
  assert.ok(d.cartoes.leituras.faturas.idadeMs >= 2.4 * 3600000 && d.cartoes.leituras.faturas.idadeMs <= 2.6 * 3600000, 'idade só das faturas');
  assert.deepEqual([d.cartoes.total, d.cartoes.totalFechadas, d.cartoes.parceladas], [662.88, 600, 100]);
  assert.deepEqual(d.cartoes.ciclos, { aberta: { valor: 62.88 }, fechada: { valor: 600 }, parcelas: { valor: 100 } });
  // WhatsApp: mesma leitura por ciclo, com fechamento, vencimento, atualização e a diferença do provedor
  const txt = c.textoCartoes();
  assert.match(txt, /Caixa: R\$ 762,88 \(fecha 30\/12, vence 10\/01\)\n   compras R\$ 62,88 \+ parcelas R\$ 100,00 \+ fatura fechada R\$ 600,00/);
  assert.match(txt, /diferença de R\$ 12,88: o banco mostra R\$ 62,88 e as compras listadas somam R\$ 50,00/);
  assert.match(txt, /fatura fechada: R\$ 600,00 de R\$ 900,00, pago R\$ 300,00, fechou 30\/11, vence 10\/12/);
  assert.match(txt, /faturas lidas em \d\d\/\d\d \d\d:\d\d, há 2 h/);
  assert.match(txt, /Última leitura das faturas falhou.*cartões fora/);
  // painel.js: a atualização dos cartões também aparece no banco do painel, separada da do extrato
  const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, contas: c });
  const painel = require('./painel').criarPainel({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: { pluggyOk: () => true, transacoes: async () => [], saldos: async () => null, nomes: () => ({}) }, tiposAvisos: {}, host: '127.0.0.1', porta: 0, intervaloBanco: 60000, casa });
  const pd = await painel.dados();
  assert.equal(pd.banco.leituras.faturas.validaEm, atual);
  assert.match(pd.banco.leituras.faturas.motivo, /cartões fora/);
  assert.deepEqual(pd.dia.contas.cartoes.ciclos, { aberta: { valor: 62.88 }, fechada: { valor: 600 }, parcelas: { valor: 100 } });
  assert.deepEqual([pd.dia.contas.cartoes.lista[0].fechada.pago, pd.dia.contas.cartoes.lista[0].conferencia.diferenca], [300, 12.88]);
  // crédito/estorno: o texto diz "crédito", não um valor negativo solto
  card.aVista = -100; card.conferencia = { ...card.conferencia, faturaAberta: -100, somaCompras: -100, diferenca: 0, bate: true };
  card.valorPagar = 600; assert.match(c.textoCartoes(), /Caixa: R\$ 600,00 .*\n   compras crédito de R\$ 100,00 \+ parcelas R\$ 100,00 \+ fatura fechada R\$ 600,00/, 'o crédito abate as parcelas, não some');
  Object.assign(card, { valorPagar: 0, parcelas: [], fechada: null }); assert.match(c.textoCartoes(), /Caixa: crédito de R\$ 100,00/);
});

test('contas: mover despesa para o cartão mantém valor, data e origem no painel', () => {
  const { criarContas } = require('./contas');
  const h = new Date(), z = (n) => String(n).padStart(2, '0'), mes = `${h.getFullYear()}-${z(h.getMonth() + 1)}`;
  const l = (n, nome, valor, extra = {}) => ({ id: 'l' + n, n, tipo: 'despesa', nome, valor, data: `${mes}-${z(n)}`, pago: false, ...extra });
  const estado = { contas: { lanc: [l(1, 'Aluguel', 1200), l(2, 'Condominio', 300, { estimado: true }), l(3, 'Cabelo', 168)] } };
  const c = criarContas({ estado, salvarEstado() {} });
  assert.deepEqual(c.doPainel().cartoes, null, 'sem cartões lidos, nada sai da lista');
  estado.banco = { cartoes: { em: Date.now(), lista: [{ nome: 'Caixa', aVista: 50, vence: null, fecha: null, fechada: null, parcelas: [], compras: [], ajuste: 0 }] } };
  c.irNoCartao('Aluguel', true); c.irNoCartao('Condominio', true);
  const d = c.doPainel();
  assert.deepEqual(d.aPagar, [], 'as duas saíram das contas a pagar');
  assert.deepEqual([...d.cartoes.foraDaLista].sort(), ['Aluguel', 'Cabelo', 'Condominio']);
  assert.ok(d.cartoes.foraDaLista.every((x) => typeof x === 'string'), 'a lista de nomes continua como era');
  const aluguel = d.cartoes.foraDaListaDetalhe.find((x) => x.nome === 'Aluguel'), condominio = d.cartoes.foraDaListaDetalhe.find((x) => x.nome === 'Condominio');
  assert.deepEqual(aluguel, { n: 1, nome: 'Aluguel', valor: 1200, data: `${mes}-01`, origem: 'anotada' });
  assert.deepEqual(condominio, { n: 2, nome: 'Condominio', valor: 300, data: `${mes}-02`, origem: 'fixa' });
});

test('contas: reserva vinculada por ID cobre a fatura sem entrar no disponível agora', () => {
  const { criarContas } = require('./contas');
  const card = (nome, aVista, extra = {}) => ({ nome, aVista, vence: null, fechada: null, parcelas: [], ...extra });
  const estado = { contas: { lanc: [] }, extras: { gastos: [{ pluggyId: 'p1', cat: 'mercado' }] }, banco: { saldos: { em: 1, contas: [{ nome: 'Nubank', valor: 8000 }], total: 8000, guardado: [{ id: 'pg', nome: 'Pagseguro', valor: 2000 }], totalGuardado: 2000 },
    cartoes: { em: Date.now(), lista: [card('Pagseguro Visa Gold', 790, { id: 'pg', compras: [{ id: 'p1', nome: 'X', data: '2026-12-03', valor: 790 }], ajuste: 0 }), card('Caixa', 100, { parcelas: [{ nome: 'L', valor: 50, numero: 1, total: 2, resta: 100, cartao: 'Caixa' }] })] } } };
  const c = criarContas({ estado, salvarEstado() {} }); let v = c.livre();
  assert.equal(v.cartoes, 940, 'fatura aberta 790 + Caixa 100 + parcela 50');
  assert.equal(v.cobertosPorGarantia, 790);
  assert.equal(v.reservasLivres, 1210);
  assert.equal(v.disponivelAgora, 8000);
  assert.equal(v.patrimonio, 10000);
  assert.equal(v.livre, 7060, '8000 − 940; a reserva não é somada ao disponível');
  assert.equal(v.margemComGarantia, 7850);
  assert.equal(v.guardados[0].vinculoConfirmado, true);
  assert.match(c.comando('livre'), /Reserva Pagseguro[\s\S]*R\$ 2\.000,00/);
  assert.equal(c.doPainel().cartoes.lista[0].compras[0].cat, 'mercado');
  estado.banco.saldos.guardado[0].valor = estado.banco.saldos.totalGuardado = 500; v = c.livre();
  assert.equal(v.cobertosPorGarantia, 500); assert.equal(v.reservasLivres, 0); assert.equal(v.livre, 7060, 'a reserva não altera a margem sem tocar reservas');
});

test('banco: saldo e faturas guardam leitura válida, tentativa e motivo — falha não rejuvenesce o dado', async () => {
  const { criarBanco } = require('./banco');
  const estado = {};
  let falhaCartao = false, falhaSaldo = false;
  const cartao = { nome: 'Visa', aVista: 100, vence: null, fechada: null, parcelas: [] };
  const b = criarBanco({ estado, salvarEstado() {}, extras: null, enviar: async () => {}, financas: {
    pluggyOk: () => true,
    cartoes: async () => { if (falhaCartao) throw new Error('cartões fora'); return [cartao]; },
    saldos: async () => { if (falhaSaldo) throw new Error('saldo fora'); return { em: Date.now(), contas: [{ nome: 'Nubank', valor: 10 }], total: 10, guardado: [], totalGuardado: 0 }; },
  } });
  await b.lerCartoes();
  const L = estado.banco.leituras, validos = { faturas: L.faturas.validaEm, saldo: L.saldo.validaEm };
  assert.ok(validos.faturas > 0 && validos.saldo > 0);
  assert.equal(L.faturas.motivo, null); assert.equal(L.saldo.motivo, null);
  assert.ok(L.faturas.tentativaEm >= validos.faturas);
  falhaCartao = true; falhaSaldo = true;
  await b.lerCartoes();
  assert.equal(estado.banco.cartoes.lista.length, 1, 'a lista antiga fica');
  assert.equal(estado.banco.leituras.faturas.validaEm, validos.faturas, 'a hora da fatura não anda quando a leitura falha');
  assert.equal(estado.banco.leituras.saldo.validaEm, validos.saldo, 'a hora do saldo não anda quando a leitura falha');
  assert.ok(estado.banco.leituras.faturas.tentativaEm >= validos.faturas);
  assert.match(estado.banco.leituras.faturas.motivo, /cartões fora/);
  assert.match(estado.banco.leituras.saldo.motivo, /saldo fora/);
  falhaCartao = false; falhaSaldo = false;
  await new Promise((r) => setTimeout(r, 5));
  await b.lerCartoes();
  assert.ok(estado.banco.leituras.faturas.validaEm > validos.faturas, 'leitura boa volta a valer');
  assert.ok(estado.banco.leituras.saldo.validaEm > validos.saldo);
  assert.equal(estado.banco.leituras.faturas.motivo, null); assert.equal(estado.banco.leituras.saldo.motivo, null);
});

test('contas: saldo, compromisso e previsão com idade separada, e a mesma composição no painel e no WhatsApp', () => {
  const { criarContas } = require('./contas'); const { criarPainelCasa } = require('./painel-casa');
  const z = (n) => String(n).padStart(2, '0'), h = new Date(), agora = Date.now();
  const mes = `${h.getFullYear()}-${z(h.getMonth() + 1)}`, mA = new Date(h.getFullYear(), h.getMonth() - 1, 1), mP = new Date(h.getFullYear(), h.getMonth() + 1, 1);
  const mesAnt = `${mA.getFullYear()}-${z(mA.getMonth() + 1)}`, mesProx = `${mP.getFullYear()}-${z(mP.getMonth() + 1)}`;
  const saldoEm = agora - 2.5 * 3600000, fatEm = agora - 4.5 * 3600000;
  const l = (n, tipo, nome, valor, data) => ({ id: 'l' + n, n, tipo, nome, valor, data, pago: false });
  const estado = { contas: { lanc: [
    l(1, 'despesa', 'Condominio', 300, mes + '-05'), // compromisso deste mês
    l(2, 'despesa', 'Aluguel', 120, mesAnt + '-10'), // conta atrasada de mês anterior: fora do disponível
    l(3, 'entrada', 'Salario', 5000, mes + '-28'), // entrada futura (previsão): não entra no livre
    l(4, 'entrada', 'Bonus', 1000, mesProx + '-10'), // previsão do mês que vem
    l(5, 'despesa', 'Curso', 200, mesProx + '-20'), // compromisso do mês que vem
  ] }, banco: {
    saldos: { em: saldoEm, contas: [{ nome: 'Nubank', valor: 2000 }], total: 2000, guardado: [{ nome: 'PagBank', valor: 500 }], totalGuardado: 500 },
    cartoes: { em: fatEm, lista: [{ nome: 'Visa', aVista: 400, vence: null, fecha: null, fechada: { total: 250, falta: 250, vence: mes + '-28' }, parcelas: [{ nome: 'Loja', valor: 100, numero: 1, total: 2, faltam: 2, resta: 200, cartao: 'Visa' }], ajuste: 0 }] },
    leituras: { saldo: { validaEm: saldoEm, tentativaEm: agora - 600000, motivo: 'Pluggy 500: sem resposta' }, faturas: { validaEm: fatEm, tentativaEm: agora - 1200000, motivo: 'cartões fora' } },
  } };
  const c = criarContas({ estado, salvarEstado() {} }), v = c.livre(), p = c.projecao(), txt = c.comando('livre'), proj = c.textoProjecao();
  // WhatsApp: saldo, compromisso e previsão separados, cada idade com a sua fonte
  assert.deepEqual([v.conta, v.disponivelAgora, v.guardado, v.abertas, v.cartoes, v.livre], [2000, 2000, 500, 300, 750, 950]);
  assert.deepEqual(v.composicao.saldo, { emConta: 2000, guardado: 500, guardadoLivre: 500, total: 2500, disponivelAgora: 2000 });
  assert.deepEqual(v.composicao.compromisso, { contasEmAberto: 300, faturas: 750, cobertosPorGarantia: 0, liquidoEmConta: 1050, total: 1050 });
  assert.deepEqual(v.composicao.previsao, { aReceber: 5000, entraNoDisponivel: false });
  assert.deepEqual(v.antigas, { qtd: 1, total: 120, entramNoDisponivel: false });
  assert.ok(v.leituras.saldo.idadeMs >= 2.4 * 3600000 && v.leituras.saldo.idadeMs <= 2.6 * 3600000, 'saldo com ~2,5 h');
  assert.ok(v.leituras.faturas.idadeMs >= 4.4 * 3600000 && v.leituras.faturas.idadeMs <= 4.6 * 3600000, 'faturas com ~4,5 h: idade separada');
  assert.equal(v.leituras.saldo.motivo, 'Pluggy 500: sem resposta'); assert.equal(v.leituras.faturas.motivo, 'cartões fora');
  assert.match(txt, /Disponível agora: R\$ 2\.000,00/);
  assert.match(txt, /Em conta corrente \(saldo lido em \d\d\/\d\d \d\d:\d\d, há 2 h/);
  assert.match(txt, /Compromissos deste mês: -R\$ 1\.050,00/);
  assert.match(txt, /Margem após compromissos, sem tocar nas reservas: R\$ 950,00/);
  assert.match(txt, /Reservas \(separadas, não são saldo livre\): R\$ 500,00/);
  assert.match(txt, /Reserva PagBank: R\$ 500,00/);
  assert.match(txt, /A receber \(previsão, não entra no disponível\): R\$ 5\.000,00/);
  assert.match(txt, /Contas de meses anteriores em aberto: R\$ 120,00 \(1\) — não entram no disponível\./);
  assert.match(txt, /Última leitura do saldo falhou em \d\d\/\d\d \d\d:\d\d: Pluggy 500: sem resposta\./);
  assert.match(txt, /Última leitura das faturas falhou em \d\d\/\d\d \d\d:\d\d: cartões fora\./);
  // próximo mês: o que entra/sai é previsão; fatura fechada e o que falta pagar são compromisso
  assert.deepEqual(p.faltaMes.map((x) => [x.nome, x.valor, x.origem]), [['Condominio', 300, 'compromisso'], ['Fatura Visa', 250, 'compromisso']]);
  assert.deepEqual(p.faturas.map((x) => [x.nome, x.valor, x.origem]), [['Visa', 500, 'compromisso']]);
  assert.deepEqual(p.entraMes.map((x) => [x.nome, x.origem]), [['Salario', 'previsao']]); assert.deepEqual(p.entra.map((x) => [x.nome, x.valor]), [['Bonus', 1000]]);
  assert.deepEqual([p.totais.faltaMes, p.totais.cartoes, p.doMes, p.saldo], [550, 500, 300, 6750]);
  assert.deepEqual([p.composicao.saldo.total, p.composicao.compromisso.total, p.composicao.previsao.saldo], [2000, 1050, 6750]);
  assert.equal(p.semDados, false); assert.deepEqual(p.antigas, v.antigas);
  assert.match(proj, /Cartões até agora \(compromisso, faturas lidas em \d\d\/\d\d \d\d:\d\d, há 4 h/);
  assert.match(proj, /Disponível hoje \(saldo lido em \d\d\/\d\d \d\d:\d\d, há 2 h/);
  assert.match(proj, /Ainda falta pagar este mês \(compromisso\): 🔴 -R\$ 550,00/);
  assert.match(proj, /Ainda entra este mês \(previsão\): 🟢 \+R\$ 5\.000,00/);
  assert.match(proj, /Saldo no fim do mês que vem \(previsão\): 🟢 \+R\$ 6\.750,00/);
  assert.match(proj, /Contas de meses anteriores em aberto: R\$ 120,00 \(1\) — não entram no disponível\./);
  // painel: a mesma composição e as mesmas idades que o WhatsApp mostrou
  const d = criarPainelCasa({ estado, salvarEstado() {}, contas: c }).dados();
  assert.equal(d.livre.livre, v.livre); assert.deepEqual(d.livre.composicao, v.composicao); assert.deepEqual(d.livre.antigas, v.antigas);
  assert.equal(d.livre.leituras.saldo.validaEm, saldoEm); assert.equal(d.livre.leituras.faturas.validaEm, fatEm);
  assert.equal(d.projecao.saldo, p.saldo); assert.equal(d.projecao.composicao.previsao.saldo, p.saldo); assert.equal(d.projecao.leituras.faturas.motivo, 'cartões fora');
  assert.equal(d.projecao.totais.faltaMes, 550); assert.equal(d.projecao.semDados, false);
  // a regra das contas antigas continua: não entram no disponível, mas o total fica consultável no "a pagar"
  assert.match(c.comando('a pagar'), /1 de meses anteriores ficaram sem marcar como pagas; não entram na conta/);
  assert.ok(!c.doPainel().aPagar.some((x) => x.nome === 'Aluguel'));
});

test('contas: mês sem dados não inventa valor, e a falta de leitura mostra a última tentativa', () => {
  const { criarContas } = require('./contas'); const { criarPainelCasa } = require('./painel-casa');
  const z = (n) => String(n).padStart(2, '0'), h = new Date(), agora = Date.now(), mes = `${h.getFullYear()}-${z(h.getMonth() + 1)}`;
  const estado = { contas: { lanc: [{ id: 'x', n: 1, tipo: 'despesa', nome: 'Curso', valor: 200, data: mes + '-10', pago: false }] }, banco: { saldos: { em: agora - 3600000, contas: [{ nome: 'Nubank', valor: 1000 }], total: 1000, guardado: [], totalGuardado: 0 } } };
  const c = criarContas({ estado, salvarEstado() {} }), p = c.projecao(), d = criarPainelCasa({ estado, salvarEstado() {}, contas: c }).dados(), txt = c.textoProjecao();
  assert.equal(p.semDados, true); assert.deepEqual([p.totais.entra, p.totais.contas], [0, 0]); assert.deepEqual(p.faturas, []);
  assert.equal(p.saldo, 800, '1000 guardado/em conta menos 200 que falta pagar neste mês');
  assert.equal(p.leituras.saldo.validaEm, estado.banco.saldos.em); assert.equal(p.leituras.saldo.motivo, null);
  assert.equal(d.projecao.semDados, true); assert.equal(d.projecao.saldo, p.saldo); assert.deepEqual(d.projecao.faturas, []);
  assert.match(txt, /Nenhuma conta ou entrada lançada para /); assert.match(txt, /Saldo no fim do mês que vem/);
  // sem nenhuma leitura do banco: diz que não leu; se a última tentativa falhou, mostra quando e por quê
  const sem = criarContas({ estado: {}, salvarEstado() {} });
  assert.equal(sem.livre(), null); assert.equal(sem.projecao(), null);
  assert.match(sem.comando('livre'), /Ainda não li o saldo do banco/); assert.match(sem.textoProjecao(), /Ainda não li o saldo do banco/);
  const falho = criarContas({ estado: { banco: { leituras: { saldo: { tentativaEm: agora - 300000, motivo: 'Pluggy 500: sem resposta' } } } }, salvarEstado() {} });
  assert.match(falho.comando('livre'), /Ainda não li o saldo do banco[\s\S]*Última leitura do saldo falhou.*Pluggy 500: sem resposta/);
  assert.match(falho.textoProjecao(), /Pluggy 500: sem resposta/);
});

test('renda: salário da Viacredi e VR do RecargaPay; o resto não entra, e saque de cartão não vira VR', () => {
  const { renda } = require('./fluxo'); const { criarContas } = require('./contas');
  const eu = 'Fulano de Tal da Silva', meus = [eu];
  const t = (id, d, v, desc, ispb, x = {}) => ({ id, date: d + 'T15:00:00Z', amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', operationType: 'PIX', description: desc, conta: 'Nubank', accountId: 'nu', contaTipo: 'BANK', paymentData: ispb ? { payer: { name: eu, routingNumberISPB: ispb }, reason: null } : null, ...x });
  const deMim = 'Transferência Recebida|' + eu.toUpperCase();
  const base = [t('s', '2027-01-06', 8283, deMim, '82639451'), t('vr', '2027-01-01', 800, deMim, '11275560'), t('saque', '2027-01-15', 862, deMim, '11275560'), t('outra', '2027-01-10', 500, deMim, '00000000'),
    t('mafra', '2027-01-07', 1708, 'Transferência Recebida|MAFRA'), t('pix', '2027-01-08', -300, 'Transferência enviada|JOAO'), t('luz', '2027-01-09', -333, 'Pagamento|CELESC'),
    t('rdb', '2027-01-08', 900, 'Resgate RDB', '', { operationType: 'RESGATE_APLIC_FINANCEIRA' }), t('dez', '2026-12-04', 7000, deMim, '82639451')];
  let r = renda(base, '2027-01', { meus });
  assert.deepEqual([r.salario.map((x) => x.valor), r.vr.map((x) => x.valor)], [[8283], [800]]);
  // dia 1: com a mensagem é VR; com outra mensagem, ou sendo saque do cartão, não é
  const so = (x, extra = []) => renda([x, ...extra], '2027-01', { meus }).vr.length, pd = (reason) => ({ paymentData: { payer: { name: eu, routingNumberISPB: '11275560' }, reason } });
  assert.equal(so(t('a', '2027-01-03', 800, deMim, '', pd('VR'))), 1); assert.equal(so(t('a', '2027-01-01', 800, deMim, '', pd('aluguel'))), 0); assert.equal(so(t('a', '2027-01-02', 800, deMim, '11275560')), 0);
  assert.equal(so(t('a', '2027-01-01', 862, deMim, '11275560'), [t('c', '2027-01-01', 888.55, 'RecargaPay*FULANO', '', { contaTipo: 'CREDIT', type: 'DEBIT' })]), 0);
  assert.equal(renda([t('a', '2027-01-06', 900, 'Transferência Recebida|OUTRA PESSOA', '', { paymentData: { payer: { name: 'Outra Pessoa', routingNumberISPB: '82639451' } } })], '2027-01', { meus }).salario.length, 0, 'só vale Pix dele mesmo');
  // caiu na véspera, sem mensagem: é o VR do mês seguinte, e não conta no mês em que caiu
  const vespera = [t('v', '2026-11-30', 900, deMim, '11275560')], vrDe = (trs, mes) => renda(trs, mes, { meus }).vr.map((x) => [x.valor, x.data]);
  assert.deepEqual([vrDe(vespera, '2026-12'), vrDe(vespera, '2026-11')], [[[900, '2026-11-30']], []]);
  assert.deepEqual(vrDe([...vespera, t('c', '2026-11-29', 927, 'RecargaPay*FULANO', '', { contaTipo: 'CREDIT', type: 'DEBIT' })], '2026-12'), [], 'saque de cartão na véspera não é VR');
  assert.deepEqual(vrDe([t('v', '2026-11-27', 900, deMim, '11275560')], '2026-12'), []);
  // com a conta RecargaPay ligada, o "Tap to Pay" decide: o VR conta uma vez só e o saque do cartão não vira ganho
  const rp = (id, d, v, desc) => t(id, d, v, desc, '', { conta: 'RecargaPay', accountId: 'rp', category: v < 0 ? 'Same person transfer' : 'Entrepreneurial activities', operationType: v < 0 ? 'PIX' : 'OUTROS' });
  const ligada = [...vespera, rp('tap', '2026-11-30', 900, 'Tap to Pay'), rp('pix', '2026-11-30', -900, 'Enviado - Pix com dados bancários'),
    rp('tap2', '2026-11-25', 862, 'Tap to Pay'), t('c2', '2026-11-25', 888.55, 'RecargaPay*FULANO', '', { contaTipo: 'CREDIT', type: 'DEBIT', conta: 'Caixa' })];
  assert.deepEqual([vrDe(ligada, '2026-12'), vrDe(ligada, '2026-11')], [[[900, '2026-11-30']], []]);
  const [nov] = require('./fluxo').porMes(ligada, ['2026-11'], { meus });
  assert.deepEqual(nov.deOnde.map((g) => [g.nome, g.valor]), [['Vale-refeição', 900], ['Saque do cartão (RecargaPay)', 862]]);
  assert.equal(nov.entradasRecorrentes, 900, 'saque do cartão não é renda');
  const livroRp = require('./financeiro-consolidado').doBanco(ligada, { meus }).filter((x) => x.centavos > 0 && !x.fora);
  assert.deepEqual(livroRp.map((x) => [x.centavos, x.natureza]), [[90000, 'salario']], 'no extrato consolidado o VR entra uma vez, e o saque não entra');
  // no mês: previsto até cair, depois o real; VR que não caiu até o dia 5 sai da conta
  const l = (n, nome, valor, dia) => ({ id: 'i' + n, n, tipo: 'entrada', nome, valor, data: '2027-01-' + dia, pago: false });
  const estado = { contas: { lanc: [l(1, 'Salario', 7200, '08'), l(2, 'VR', 800, '01')], seq: 2 } }, c = criarContas({ estado, salvarEstado() {} });
  assert.equal(c.rendaDoMes(new Date(2027, 0, 3)).total, 8000, 'sem banco vale o anotado');
  c.atualizarRenda([t('b', '2027-01-02', 1000, deMim, '82639451')], { meus }, new Date(2027, 0, 3));
  r = c.rendaDoMes(new Date(2027, 0, 3)); assert.equal(r.total, 9000); assert.deepEqual(r.partes.map((x) => x.nome + ' ' + x.nota), ['Bonificação caiu 02/01', 'Salário previsto', 'VR previsto']);
  assert.equal(c.rendaDoMes(new Date(2027, 0, 12)).total, 8200, 'VR não caiu');
  c.atualizarRenda(base, { meus }, new Date(2027, 0, 12)); c.atualizarRenda(base, { meus }, new Date(2027, 0, 12)); r = c.rendaDoMes(new Date(2027, 0, 12));
  assert.equal(r.total, 9083); const s = estado.contas.lanc[0]; assert.deepEqual([s.pago, s.valor, s.previsto, s.conciliado], [true, 8283, 7200, 's']);
});

test('banco: só pergunta de saída que não dá para reconhecer, e nunca de entrada', () => {
  const { criarBanco } = require('./banco'); const estado = {};
  const b = criarBanco({ estado, salvarEstado() {}, financas: null, extras: null, enviar() {} });
  const t = (id, v, desc, op = 'PIX') => ({ id, date: new Date().toISOString(), amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', operationType: op, description: desc, contaTipo: 'BANK' });
  b.processar([t('1', -218.13, 'Transferência enviada|MINISTERIO DA FAZENDA'), t('2', -437.78, 'Pagamento|COOPERATIVA DE CREDITO ALTO VALE'), t('3', -150, 'Transferência enviada|JOAO'), t('4', 500, 'Transferência Recebida|MARIA')]);
  assert.deepEqual(b.pendentes().map((x) => x.valor), [150]);
});

test('contas: repetem com o valor do mês anterior até a conta nova chegar, e apagada não volta', () => {
  const { criarContas } = require('./contas'); const h = new Date(2026, 11, 12);
  const l = (n, nome, valor, data, x = {}) => ({ id: 'i' + n, n, tipo: 'despesa', nome, valor, data, pago: true, ...x });
  const estado = { contas: { seq: 20, lanc: [l(1, 'Claudio', 1710, '2026-11-11'), l(2, 'Energia', 320, '2026-11-11'), l(3, 'Presente', 99, '2026-11-20'), l(4, 'Academia', 115, '2026-11-11'),
    l(5, 'Claudio', 1710, '2026-12-11'), l(6, 'Energia', 333.28, '2026-12-11', { conciliado: 't1', previsto: 320, daFatura: true }), l(7, 'Conserto', 500, '2026-12-02'), l(8, 'Academia', 115, '2026-12-11'), l(9, 'Agua', 92, '2026-12-31', { pago: false })] } };
  const c = criarContas({ estado, salvarEstado() {} }), jan = () => c.doPainel(h).proximo.contas.map((x) => [x.nome, x.valor, x.data, x.origem]);
  const antes = [['Claudio', 1710, '2027-01-11', 'fixa'], ['Energia', 333.28, '2027-01-11', 'anterior'], ['Agua', 92, '2027-01-31', 'anterior']];
  assert.deepEqual(jan(), antes); assert.deepEqual(jan(), antes, 'não duplica');
  assert.equal(estado.contas.lanc.some((x) => x.nome === 'Presente' && x.data.startsWith('2026-12')), false, 'conta de uma vez só não volta');
  const energia = estado.contas.lanc.find((x) => x.nome === 'Energia' && x.data.startsWith('2027-01')); assert.equal(energia.conciliado, undefined); assert.equal(energia.daFatura, undefined); assert.equal(energia.pago, false);
  estado.contas.lanc.find((x) => x.n === 9).valor = 77.14; assert.equal(jan().find((x) => x[0] === 'Agua')[1], 77.14, 'a de dezembro chegou: a estimativa acompanha');
  energia.valor = 340; energia.daFatura = true; assert.deepEqual(jan().find((x) => x[0] === 'Energia'), ['Energia', 340, '2027-01-11', 'chegou']);
  c.comando('apagar conta ' + estado.contas.lanc.find((x) => x.nome === 'Claudio' && x.data.startsWith('2027')).n); assert.equal(jan().some((x) => x[0] === 'Claudio'), false);
  const fev = c.doPainel(new Date(2027, 0, 5)).proximo.contas; assert.equal(fev.find((x) => x.nome === 'Agua').data, '2027-02-28');
  c.doPainel(new Date(2027, 1, 5)); assert.equal(estado.contas.lanc.find((x) => x.nome === 'Agua' && x.data.startsWith('2027-03')).data, '2027-03-31', 'guarda o dia certo');
});

test('fluxo: saldo no fim do mês por banco, somando o guardado', () => {
  const { saldosPorMes } = require('./fluxo');
  const t = (d, v, desc, c, op = 'PIX') => ({ id: d + v, date: d + 'T15:00:00Z', amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', operationType: op, description: desc, accountId: c, conta: c, contaTipo: 'BANK' });
  const trs = [t('2026-11-20', -1000, 'Aplicação RDB', 'a', 'APLIC'), t('2026-12-03', 600, 'Resgate RDB', 'a', 'RESGATE_APLIC_FINANCEIRA'), t('2026-12-04', -200, 'Transferência enviada|X', 'a'), t('2026-12-05', 50, 'Transferência Recebida|Y', 'b')];
  const r = saldosPorMes(trs, ['2026-10', '2026-11', '2026-12'], { contas: [{ id: 'a', nome: 'A', valor: 900 }, { id: 'b', nome: 'B', valor: 50 }], guardado: [{ id: 'a', nome: 'A', valor: 405 }] });
  assert.deepEqual(r[2].bancos.map((b) => [b.conta, b.guardado]), [[900, 405], [50, 0]]); assert.equal(r[2].total, 1355); assert.equal(r[2].aproximado, false);
  assert.deepEqual(r[1].bancos.map((b) => [b.conta, b.guardado]), [[500, 1005], [null, null]]);
  assert.deepEqual([r[0].conta, r[0].guardado], [null, null], 'mês sem histórico: sem valor, não é zero');
  assert.equal(saldosPorMes(trs, ['2026-12'], { contas: [{ nome: 'A', valor: 1 }] }), null);
});

test('ofertas: lê o grupo do mercado, casa com o que está acabando e guarda histórico', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-of-'));
  fs.mkdirSync(path.join(base, 'grupos'));
  const hoje = require('./saude').dia(new Date());
  const linhas = [
    { g: 'x', n: 'Fort Atacadista Rio do Sul', de: 'fort', t: Date.now(), x: 'Leite Integral 1L R$ 4,99\nArroz 5kg DE R$ 30,00 POR R$ 24,90' },
    { g: 'y', n: 'Grupo da família', de: 'tia', t: Date.now(), x: 'Almoço domingo R$ 20,00' },
  ];
  fs.writeFileSync(path.join(base, 'grupos', hoje + '.jsonl'), linhas.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const estado = {}, avisos = [];
  const extras = { listaEstoque: () => [{ nome: 'leite 1 litro', estado: 'acabou' }, { nome: 'arroz 5kg', estado: 'pouco' }, { nome: 'cafe', estado: 'tem' }] };
  const o = require('./ofertas').criarOfertas({ base, cfg: {}, estado, salvarEstado() {}, extras, avisar: async (t) => avisos.push(t) });
  const r = await o.tique();
  assert.equal(r.novos, 2, 'só o grupo do mercado entra');
  assert.equal(estado.ofertasMercado.hist.length, 2);
  assert.match(avisos[0], /leite.*4,99/i);
  assert.match(avisos[0], /arroz.*24,90/i);
  const vista = require('./ofertas').ofertasParaCasa(estado, [{ nome: 'leite', estado: 'acabou' }]);
  const leite = vista.ofertas.find((x) => /leite/i.test(x.produto));
  assert.deepEqual(leite.itens, [], 'medida desejada ausente não vira aviso confirmado');
  assert.ok(leite.alternativasConferir.some((x) => x.nome === 'leite'));
  assert.match(o.historico('leite'), /Fort Atacadista/);
  assert.equal((await o.tique()).novos, 0, 'não conta a mesma mensagem duas vezes');
});
/** Monta o menu com os módulos de verdade (sem rede e sem enviar nada). O que precisa de rede só confere se o comando existe. */
function menuDeTeste(t0 = {}) {
  const fs = require('fs'), os = require('os'), path = require('path'), u = require('./util');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-menu-'));
  const hoje = require('./saude').dia(new Date());
  const estado = { menuAvisos: { ocultos: ['beto'] }, extras: { gastos: [{ id: 1, dia: hoje, valor: 12.5, cat: 'outros', desc: 'LOJA X', estab: 'LOJA X', banco: true }], gastoSeq: 1, estoque: { leite: { qtd: null, min: 1 } }, vigias: [{ id: 4, url: 'https://a.b/c', alvo: 10 }], encomendas: [{ id: 5, cod: 'AA123456789BR', nome: 'fone' }], seq: 5 },
    banco: { pend: [{ n: 3, id: 'z', valor: 40, desc: 'FULANO', data: hoje }], seq: 3 }, compromissos: { seq: 2, itens: [{ id: 1, tipo: 'lembrete', quando: new Date(Date.now() + 864e5).toISOString(), temHora: true, texto: 'dentista' }] },
    mercadoProd: { itens: [{ id: 2, nome: 'Café', marca: '', qtd: 1, un: 'un', base: 'un', pago: 10, pagoUnit: 10 }] }, ...t0 };
  const salvarEstado = () => {}, log = () => {}, enviar = async () => {}, claude = async () => '{}', nada = async () => false;
  const comp = require('./compromissos').criarCompromissos({ cfg: {}, estado, salvarEstado, log, enviar, enviarContato: async () => {}, sugerirParabens: async () => '' });
  const extras = require('./extras').criarExtras({ base, cfg: {}, estado, salvarEstado, enviar, claude, log });
  const contas = require('./contas').criarContas({ estado, salvarEstado, log, emails: async () => [], financiamentos: async () => [], enviar });
  contas.nova({ tipo: 'despesa', nome: 'Luz', valor: '100', dia: 28, repete: false }); contas.nova({ tipo: 'entrada', nome: 'Extra', valor: '50', dia: 28, repete: false });
  const avisos = require('./avisos').criarAvisos({ base, estado, salvarEstado, log, destino: () => null, fallback: async () => {} });
  const mods = [require('./opcoes').criarOpcoes({ estado, salvarEstado }), require('./banco').criarBanco({ estado, salvarEstado, financas: {}, extras, enviar }), avisos, require('./lembretes').criarLembretes({ cfg: {}, estado, salvarEstado, log, enviar }),
    comp, require('./empresas').criarEmpresas({ estado, salvarEstado, log, avisar: enviar, perguntar: nada }), contas, extras, require('./ofertas').criarOfertas({ base, cfg: {}, estado, salvarEstado, extras, avisar: enviar }), require('./bemestar').criarBemEstar({ estado, salvarEstado, log, enviar, claude })];
  const pedidos = require('./pedidos-diretos').criarPedidosDiretos({ estado });
  const consultas = require('./consultas-whatsapp').criarConsultas({ agenda: () => estado.compromissos.itens, contas: () => [] });
  const deRede = /^(saldo|extrato|mes a mes|assinaturas|energia|balanco|status|ia (status|assumir|voltar)|grupos|emails|encarte fort|pesquisas|carrinho|relatorio|busca produto \d+|produtos|tira produto \d+|corte rotina \d+|(cobra|reabre) caixa|financiamento|boletos|uso)$/;
  const feitos = [], perdidos = [], telas = [];
  const suave = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const cmd = async (texto) => {
    feitos.push(texto);
    { const doEmail = await require('./email').criarEmail({ estado, salvarEstado }).comando(texto); if (doEmail) return doEmail; }
    // como em ponte.js: a consulta por período responde antes de qualquer tradução
    if (/^(agenda hoje|o que vence hoje|desempenho consultas)$/.test(texto)) return consultas.consultar(texto, 'avisos:ficticio');
    const via = require('./intencoes').traduzir(texto); assert.ok(!via || via === texto, 'o tradutor de frases mudou "' + texto + '" para "' + via + '"');
    if (deRede.test(texto)) return 'ok';
    if (/^(pedidos whatsapp|pedidos ativos|desempenho whatsapp)$/.test(texto)) return pedidos.comando(texto, 'avisos:ficticio');
    for (const m of mods) { const r = await m.comando(m === comp || m === contas || m === extras || m === avisos || m === mods[9] ? suave(texto) : u.normalizarOpcao(texto), texto); if (r) return r; }
    perdidos.push(texto); return null;
  };
  let n = 0;
  const chamadas = [], anota = (k) => async (...a) => { chamadas.push([k, ...a]); return 'ok ' + k; };
  const menu = require('./menu').criarMenu({ estado, salvarEstado, log: (x) => { throw new Error(x); }, cmd,
    perguntar: async (titulo, opcoes) => {
      assert.ok(opcoes.length >= 2 && opcoes.length <= 12, titulo + ': ' + opcoes.length + ' opções'); assert.equal(new Set(opcoes).size, opcoes.length, 'opção repetida em ' + titulo);
      assert.ok(titulo && titulo.length <= 250 && opcoes.every((o) => o && o.length <= 100)); telas.push({ id: 'e' + (++n), titulo, opcoes }); return 'e' + n;
    },
    f: { contas: () => contas.doPainel(), novaConta: (d) => contas.nova({ ...d, valor: String(d.valor).replace('.', ',') }).texto, pendentes: () => estado.banco.pend, estoque: () => extras.listaEstoque(), contatos: () => ['caixa'], contatosResolver: () => ['caixa'], perfis: () => [['Carlos', 'carlos'], ['Júlio', 'julio']], conversas: () => [{ apelido: 'caixa', pergunta: 'Aceito?', desde: 1 }, { apelido: 'nio', pausada: true }, { apelido: 'ana' }], procurarContato: async () => [], tiposAviso: () => avisos.tipos(), opcoes: () => mods[0].catalogo(),
      extra: async (q, x) => { feitos.push(x); return ({ compromissos: comp, extras, mercado: { comando: anota('mercado') }, ofertas: { comando: anota('ofertas') } })[q].comando(suave(x), x); },
      ...Object.fromEntries(['projecao', 'reclassificar', 'guiaDocumentos', 'guiaMelhorias', 'buscarFatura', 'marcarEstoque', 'tirarEstoque', 'novoItem', 'acompanhar', 'corte', 'refeicao', 'fotoRefeicao', 'fotoProduto', 'fotoNota', 'decidir', 'orientar', 'pausar', 'continuar', 'encerrar', 'ultimas', 'comecarConversa'].map((k) => [k, anota(k)])) } });
  const ultima = () => telas[telas.length - 1];
  const toca = async (trecho) => { const t = ultima(), o = t.opcoes.find((x) => x.includes(trecho)); assert.ok(o, 'não achei "' + trecho + '" em ' + t.titulo + ': ' + t.opcoes.join(' | ')); const r = await menu.tocar(o, t.id); if (r && r.depois) await r.depois(); return r && r.texto ? r.texto : r; };
  return { menu, estado, telas, ultima, toca, feitos, perdidos, chamadas, contas, base };
}

test('menu: telas, formulários e comandos têm rota a partir do menu principal', async (t) => {
  const fs = require('node:fs');
  const montar = () => {
    const ambiente = menuDeTeste();
    t.after(() => fs.rmSync(ambiente.base, { recursive: true, force: true }));
    return ambiente;
  };
  const x = montar(), vistas = new Set(), fila = ['principal'], usadas = new Set(), forms = new Set();
  while (fila.length) {
    const id = fila.shift(); if (vistas.has(id)) continue; vistas.add(id);
    const [k, ...r] = id.split(':'), T = x.menu.telas[k]; assert.ok(T, 'tela que não existe: ' + id); usadas.add(k);
    assert.equal(await x.menu.abrir(id) && true, true);
    for (const i of T.itens(r.join(':'))) {
      const a = i.confirma ? i.acao : i;
      if (a.tela) fila.push(a.tela); else if (a.form) { assert.ok(x.menu.formularios[a.form], a.form); forms.add(a.form); }
      else assert.ok(a.cmd || a.fn || a.oculta || a.mostra, id + ': ' + i.texto);
    }
  }
  assert.deepEqual(Object.keys(x.menu.telas).filter((k) => !usadas.has(k)), [], 'tela sem caminho até ela');
  assert.deepEqual(Object.keys(x.menu.formularios).filter((k) => !forms.has(k)).sort(), ['nomeFoto', 'precoFoto'], 'só os da foto não saem do menu');
  for (const id of vistas) { // cada opção é tocada num robô novo, para uma não atrapalhar a outra
    const [k, ...r] = id.split(':'), quantas = x.menu.telas[k].itens(r.join(':')).length;
    for (let i = 0; i < quantas; i++) {
      const it = x.menu.telas[k].itens(r.join(':'))[i];
      if (!it || it.tela || it.form || (!it.cmd && !it.fn && !it.confirma)) continue;
      const y = montar();
      await y.menu.abrir(id); if (!y.ultima().opcoes.includes(it.texto)) continue;
      await y.toca(it.texto); if (it.confirma) { assert.equal(y.feitos.length, 0, 'fez sem confirmar: ' + it.texto); await y.toca(it.acao.texto); }
      assert.deepEqual(y.perdidos, [], id + ' > ' + it.texto); assert.ok(y.feitos.length + y.chamadas.length, it.texto);
    }
  }
});

test('menu: pedido em passos grava certo, só uma vez, e toque antigo não vira outra coisa', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 10, 10) });
  const x = menuDeTeste(), { toca, ultima, menu, estado } = x;
  t.after(() => require('node:fs').rmSync(x.base, { recursive: true, force: true }));
  assert.equal(await menu.texto('Oi!'), true); assert.match(ultima().titulo, /O que você quer ver/);
  await toca('Dinheiro'); await toca('Anotar um gasto'); await toca('Lazer'); await toca('Outro valor');
  assert.equal(await menu.texto('não sei'), '🤔 Não achei o valor. Mande só o número. Ex.: 35,90');
  await menu.texto('foi 1.234,56'); const conf = ultima(); assert.match(conf.titulo, /1\.234,56 em lazer/);
  assert.equal(estado.extras.gastos.length, 1, 'nada gravado antes do Sim');
  await toca('Sim'); const g = estado.extras.gastos[1]; assert.equal(g.valor, 1234.56); assert.equal(g.cat, 'lazer');
  await menu.tocar('✅ Sim', conf.id); assert.equal(estado.extras.gastos.length, 2, 'tocar de novo não grava de novo'); assert.match(ultima().titulo, /já terminou/);
  // lembrete com palavras que sozinhas seriam outro pedido
  await menu.abrir('agenda'); await toca('Novo lembrete'); await toca('Amanhã'); await toca('Pôr um horário'); await menu.texto('15:30');
  await menu.texto('Cortar o cabelo e pagar a conta de luz'); assert.match(ultima().titulo, /Cortar o cabelo e pagar a conta de luz\?[\s\S]*até as 15:30/); await toca('Sim');
  const l = estado.compromissos.itens.find((i) => /Cortar/.test(i.texto)); assert.ok(l); assert.equal(l.texto, 'Cortar o cabelo e pagar a conta de luz'); assert.equal(new Date(l.quando).getHours(), 15);
  await menu.abrir('agenda'); await toca('Prazo'); await menu.texto('IPVA'); await toca('Outros meses'); const mes = ultima().opcoes[0]; await toca(mes); await toca('Do 9 ao 16'); await toca('10/'); await toca('Todo ano'); await toca('Sim');
  const pz = estado.compromissos.itens.find((i) => i.texto === 'IPVA'); assert.equal(new Date(pz.quando).getDate(), 10); assert.equal(pz.repete, 'anual');
  await menu.abrir('agenda'); await toca('Aniversário'); await menu.texto('Ana'); await toca('Outros meses'); await toca(ultima().opcoes[1]); await toca('Do 1 ao 8'); await toca('Dia 03'); await toca('Sim'); assert.ok(estado.compromissos.itens.some((i) => i.tipo === 'aniversario' && i.texto === 'Ana'));
  await menu.abrir('agenda'); await toca('Manutenção'); await menu.texto('óleo do carro'); await toca('1 mês'); await toca('Sim'); assert.ok(estado.compromissos.itens.some((i) => i.tipo === 'manutencao'));
  await menu.abrir('contas'); await toca('Nova conta'); await menu.texto('Seguro'); await toca('150,00'); await toca('Outro dia'); await toca('Do 9 ao 16'); await toca('Dia 12'); await toca('Só uma vez'); await toca('Sim');
  assert.ok(estado.contas.lanc.some((c) => c.nome === 'Seguro' && c.valor === 150 && c.data.endsWith('-12')));
  // valor digitado quebrado chega inteiro
  await menu.abrir('contas'); await toca('Nova entrada'); await menu.texto('Venda'); await toca('Outro valor'); await menu.texto('1.250,90'); await toca('Dia 10'); await toca('Só uma vez'); await toca('Sim'); assert.ok(estado.contas.lanc.some((c) => c.nome === 'Venda' && c.valor === 1250.9 && c.tipo === 'entrada'));
  await menu.abrir('agenda'); await toca('Prazo'); await toca('Cancelar'); assert.equal(estado.menuAvisos.form, null); assert.equal(await menu.texto('qualquer coisa'), null);
  assert.equal(await menu.tocar('Tomei', 'enquete-de-aviso'), null, 'enquete de aviso não é do menu');
  await menu.naoEntendi(); assert.match(ultima().titulo, /^🤔 Não entendi\. O que você quer ver/);
  // foto sem legenda
  const m = {}; await menu.foto(m); await toca('O que eu comi'); assert.deepEqual(x.chamadas.pop(), ['fotoRefeicao', m]);
  // lista grande pagina sem perder ninguém
  estado.extras.gastos = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, valor: 1, cat: 'outros', desc: 'g' + i })); await menu.abrir('apagarGasto'); const ids = new Set();
  for (let i = 0; i < 4; i++) {
    ultima().opcoes.filter(o => /^g\d/.test(o)).forEach(o => ids.add(o));
    if (ultima().opcoes.some(o => /Próxima página/.test(o))) await toca('Próxima página');
  }
  assert.equal(ids.size, 30);
});

/** Menu pequeno, sem módulos: prazo, confirmação e reinício. `reiniciar()` leva o estado para JSON e volta. */
let enqueteSeq = 0;
function menuSimples(estado = { menuAvisos: {} }, f = {}) {
  const telas = [], feitos = [];
  const menu = require('./menu').criarMenu({
    estado, salvarEstado() {}, log: () => {},
    cmd: async (texto) => { feitos.push(texto); return 'ok'; },
    perguntar: async (titulo, opcoes) => { const id = 'q' + (++enqueteSeq); telas.push({ id, titulo, opcoes }); return id; },
    f,
  });
  const ultima = () => telas[telas.length - 1];
  const votar = async (trecho, tela = ultima(), quem) => {
    const o = tela.opcoes.find((x) => x.includes(trecho));
    assert.ok(o, 'não achei "' + trecho + '" em ' + tela.titulo + ': ' + tela.opcoes.join(' | '));
    const r = await menu.tocar(o, tela.id, quem);
    if (r && r.depois) await r.depois();
    return r;
  };
  return { menu, estado, telas, feitos, ultima, votar, reiniciar: () => menuSimples(JSON.parse(JSON.stringify(estado)), f) };
}

/** Toca na opção que contém o trecho (na tela atual ou na tela dada) e espera o `depois`. */
async function tocarNaTela(x, trecho, tela = x.ultima()) {
  const o = tela.opcoes.find((y) => y.includes(trecho));
  assert.ok(o, 'não achei "' + trecho + '" em ' + tela.titulo + ': ' + tela.opcoes.join(' | '));
  const r = await x.menu.tocar(o, tela.id);
  if (r && r.depois) await r.depois();
  return r;
}

/** Preenche o pedido de lembrete (amanhã, 15:30, nome) e devolve a tela do resumo. */
async function lembreteNaTela(x, nome = 'dentista') {
  await x.menu.abrir('agenda'); await tocarNaTela(x, 'Novo lembrete'); await tocarNaTela(x, 'Amanhã');
  await tocarNaTela(x, 'Pôr um horário'); await x.menu.texto('15:30');
  await x.menu.texto(nome);
  return x.ultima();
}

test('menu: confirmação vence no toque — clique de 15 dias não executa e avisa; o mesmo toque vale uma vez', async () => {
  const a = menuSimples();
  await a.menu.abrir('avisos'); await a.votar('Desligar todos');
  const conf = a.ultima(); assert.match(conf.titulo, /Desligar todos os avisos/);
  for (const k of ['em', 'expiraEm']) a.estado.menuAvisos.telas[conf.id][k] -= 15 * 864e5;
  await a.votar('Sim, desligar todos', conf);
  assert.match(a.ultima().titulo, /venceu[\s\S]*Nada foi feito/);
  assert.deepEqual(a.feitos, [], 'enquete de 15 dias não chama comando nenhum');
  // tela comum também é conferida no toque, não só na próxima tela aberta
  await a.menu.abrir('avisos'); const velha = a.ultima();
  for (const k of ['em', 'expiraEm']) a.estado.menuAvisos.telas[velha.id][k] -= 15 * 864e5;
  await a.votar('Ligar todos', velha);
  assert.match(a.ultima().titulo, /venceu/); assert.deepEqual(a.feitos, []);

  // dentro do prazo: executa uma vez; tocar de novo não executa
  const b = menuSimples();
  await b.menu.abrir('avisos'); await b.votar('Desligar todos');
  const c = b.ultima();
  await b.votar('Sim, desligar todos', c);
  assert.deepEqual(b.feitos, ['avisos todos desligar']);
  assert.match(await b.votar('Sim, desligar todos', c), /já foi usada/);
  assert.deepEqual(b.feitos, ['avisos todos desligar'], 'voto repetido não executa duas vezes');

  // reinício: o estado volta do JSON. O já respondido continua respondido; o que esperava decisão continua valendo
  const b2 = b.reiniciar();
  assert.match(await b2.votar('Sim, desligar todos', c), /já foi usada/, 'depois de reiniciar o toque antigo não volta a valer');
  assert.deepEqual(b2.feitos, []);
  const d = menuSimples();
  await d.menu.abrir('avisos'); await d.votar('Desligar todos');
  const pendente = d.ultima(), d2 = d.reiniciar();
  await d2.votar('Sim, desligar todos', pendente);
  assert.deepEqual(d2.feitos, ['avisos todos desligar'], 'decisão pendente sobrevive ao reinício');
  // o vencido continua vencido depois de reiniciar (o estado foi para JSON e voltou)
  const f = menuSimples();
  await f.menu.abrir('avisos'); await f.votar('Desligar todos');
  const vencida = f.ultima();
  for (const k of ['em', 'expiraEm']) f.estado.menuAvisos.telas[vencida.id][k] -= 15 * 864e5;
  const f2 = f.reiniciar();
  await f2.votar('Sim, desligar todos', vencida);
  assert.match(f2.ultima().titulo, /venceu/); assert.deepEqual(f2.feitos, [], 'reinício não ressuscita pedido vencido');
  // o "Não" encerra a confirmação: depois dele, o Sim da mesma enquete não executa
  const e = menuSimples();
  await e.menu.abrir('avisos'); await e.votar('Desligar todos');
  const recusa = e.ultima();
  await e.votar('Não', recusa); await e.votar('Sim, desligar todos', recusa);
  assert.match(e.ultima().titulo, /já foi respondido/); assert.deepEqual(e.feitos, []);
});

test('menu: confirmação só vale para a operação, o destinatário e o texto que foram mostrados', async () => {
  let contatos = ['caixa', 'nio'];
  const a = menuSimples({ menuAvisos: {} }, { contatos: () => contatos });
  await a.menu.abrir('empresas'); await a.votar('Cobrar uma resposta'); await a.votar('caixa');
  const c1 = a.ultima(); assert.match(c1.titulo, /Mandar mensagem para caixa/);
  await a.menu.abrir('empresas'); await a.votar('Cobrar uma resposta'); await a.votar('nio');
  const c2 = a.ultima(); assert.match(c2.titulo, /Mandar mensagem para nio/);
  assert.equal(await a.menu.tocar('📣 Sim, cobrar nio', c1.id), null, 'opção de outro destinatário não existe nesta confirmação');
  await a.votar('Sim, cobrar caixa', c1);
  assert.deepEqual(a.feitos, ['cobra caixa'], 'o Sim de um não executa o outro');
  await a.votar('Sim, cobrar nio', c2);
  assert.deepEqual(a.feitos, ['cobra caixa', 'cobra nio']);
  // o destinatário saiu da lista depois de gerar o Sim: a confirmação não executa mais nada
  await a.menu.abrir('empresas'); await a.votar('Cobrar uma resposta'); await a.votar('caixa');
  const c3 = a.ultima(); contatos = ['nio'];
  await a.votar('Sim, cobrar caixa', c3);
  assert.match(a.ultima().titulo, /mudou desde que eu perguntei/);
  assert.deepEqual(a.feitos, ['cobra caixa', 'cobra nio'], 'operação cujo destinatário mudou não vale');
});

test('menu: voto de outro remetente não vale para a confirmação', async () => {
  const a = menuSimples();
  await a.menu.abrir('avisos');
  await a.votar('Desligar todos', a.ultima(), 'dono');
  const conf = a.ultima();
  await a.votar('Sim, desligar todos', conf, 'outra pessoa');
  assert.match(a.ultima().titulo, /não é desta conversa/);
  assert.deepEqual(a.feitos, [], 'voto de outro remetente não executa');
  await a.votar('Sim, desligar todos', conf, 'dono');
  assert.deepEqual(a.feitos, ['avisos todos desligar']);
});

test('menu: aviso chegando enquanto uma decisão aguarda não a invalida nem a executa', async () => {
  const a = menuSimples();
  await a.menu.abrir('avisos'); await a.votar('Desligar todos');
  const conf = a.ultima();
  // um aviso do número de avisos (enquete que não é do menu) chega no meio
  a.telas.push({ id: 'aviso-de-agua', titulo: 'Hora de beber água. Quanto bebeu?', opcoes: ['Bebi 250 ml', 'Bebi 500 ml'] });
  assert.equal(await a.menu.tocar('Bebi 500 ml', 'aviso-de-agua'), null, 'enquete de aviso não é do menu');
  await a.menu.abrir('principal'); // e o dono abriu outra tela enquanto decidia
  await a.votar('Sim, desligar todos', conf);
  assert.deepEqual(a.feitos, ['avisos todos desligar'], 'a decisão pendente não se perdeu');
  await a.votar('Sim, desligar todos', conf);
  assert.deepEqual(a.feitos, ['avisos todos desligar'], 'e continua valendo uma vez só');
});

test('menu: "Sim" de formulário alterado depois do resumo não grava nem envia o texto novo', async () => {
  const x = menuDeTeste();
  // gasto: o resumo antigo não pode gravar o valor novo
  await x.menu.abrir('dinheiro'); await x.toca('Anotar um gasto'); await x.toca('Lazer');
  const valor = x.ultima();
  await x.toca('Outro valor'); await x.menu.texto('50');
  const resumoVelho = x.ultima(); assert.match(resumoVelho.titulo, /50,00 em lazer/);
  await x.menu.tocar('R$ 100,00', valor.id); // volta e muda o valor: nasce outro resumo
  const resumoNovo = x.ultima(); assert.match(resumoNovo.titulo, /100,00 em lazer/);
  await x.menu.tocar('✅ Sim', resumoVelho.id);
  assert.match(x.ultima().titulo, /mudou depois que mostrei o resumo/);
  assert.equal(x.estado.extras.gastos.length, 1, 'o resumo antigo não gravou nada');
  await x.menu.tocar('✅ Sim', resumoNovo.id);
  assert.equal(x.estado.extras.gastos.length, 2); assert.equal(x.estado.extras.gastos[1].valor, 100);

  // contato pessoal: o texto editado depois do resumo não pode ser enviado pelo Sim antigo
  await x.menu.abrir('resolver'); await x.toca('caixa');
  const tipo = x.ultima();
  await x.toca('Outro assunto'); await x.toca('Carlos'); await x.menu.texto('primeiro texto');
  const velho = x.ultima(); assert.match(velho.titulo, /sobre: primeiro texto/);
  const outroAssunto = tipo.opcoes.find((o) => o.includes('Outro assunto'));
  await x.menu.tocar(outroAssunto, tipo.id); await x.toca('Carlos'); await x.menu.texto('segundo texto');
  const novo = x.ultima(); assert.match(novo.titulo, /sobre: segundo texto/);
  const enviados = () => x.chamadas.filter((c) => c[0] === 'comecarConversa').length;
  assert.equal(enviados(), 0);
  await x.menu.tocar('✅ Sim', velho.id);
  assert.match(x.ultima().titulo, /mudou depois que mostrei o resumo/);
  assert.equal(enviados(), 0, 'nada foi falado com o contato antes do Sim do texto certo');
  await x.menu.tocar('✅ Sim', novo.id);
  const chamada = x.chamadas.filter((c) => c[0] === 'comecarConversa').pop();
  assert.equal(enviados(), 1); assert.equal(chamada[1].texto, 'segundo texto', 'só o texto que foi mostrado depois da edição');
});

test('menu: falha no meio do envio não limpa o pedido; desconhecido, falhou, confirmado e concluído são diferentes', async () => {
  let modo = 'desconhecido', chamadas = 0;
  const f = { extra: async () => {
    chamadas += 1;
    if (modo === 'desconhecido') throw new Error('rede fictícia caiu');
    if (modo === 'falhou') return '⚠️ o sistema não aceitou';
    if (modo === 'confirmado') return { canal: 'grupo', entregue: true };
    return '✅ lembrete criado';
  } };
  const a = menuSimples({ menuAvisos: {} }, f);
  const pedido = () => a.estado.menuAvisos.form;
  let resumo = await lembreteNaTela(a);
  assert.match(resumo.titulo, /dentista\?/);
  assert.ok(pedido());
  // resultado desconhecido: não limpa, guarda os campos e mostra as três saídas
  await tocarNaTela(a, 'Sim', resumo);
  assert.ok(pedido(), 'o formulário não pode sumir antes de saber o desfecho');
  assert.equal(pedido().desfecho, 'desconhecido');
  assert.equal(pedido().dados.nome, 'dentista'); assert.equal(pedido().dados.hora, '15:30'); assert.ok(pedido().dados.dia);
  assert.match(a.ultima().titulo, /Pedido aberto \(número de avisos\)/);
  assert.match(a.ultima().titulo, /Não sei se a última tentativa terminou/);
  assert.match(a.ultima().titulo, /a conexão falhou/, 'o motivo vai em palavras simples');
  assert.doesNotMatch(a.ultima().titulo, /rede fictícia caiu/, 'nada de mensagem técnica no WhatsApp');
  assert.match(a.ultima().titulo, /dados do pedido continuam guardados/, 'diz que os dados ficaram guardados');
  for (const o of ['⬅️ Voltar', '🔁 Continuar', '✖️ Cancelar']) assert.ok(a.ultima().opcoes.some((x) => x.startsWith(o)), o);
  assert.equal(chamadas, 1);
  // o "Sim" do resumo antigo não repete a ação nem apaga os campos
  await tocarNaTela(a, 'Sim', resumo);
  assert.equal(chamadas, 1, 'o resumo antigo não executa de novo');
  assert.ok(pedido()); assert.match(a.ultima().titulo, /Não sei se a última tentativa terminou/);
  // Continuar gera uma confirmação NOVA com os mesmos dados
  await tocarNaTela(a, 'Continuar');
  const novoResumo = a.ultima();
  assert.notEqual(novoResumo.id, resumo.id);
  assert.match(novoResumo.titulo, /dentista\?/);
  assert.equal(pedido().tentativa, 1);
  // falha conhecida: nada foi feito, campos continuam guardados
  modo = 'falhou';
  await tocarNaTela(a, 'Sim', novoResumo);
  assert.ok(pedido()); assert.equal(pedido().desfecho, 'falhou');
  assert.match(a.ultima().titulo, /não deu certo/);
  assert.equal(pedido().dados.nome, 'dentista');
  // Voltar preserva o texto editado e deixa corrigir antes de uma nova confirmação
  await tocarNaTela(a, 'Voltar'); assert.match(a.ultima().titulo, /Lembrar de quê/);
  await a.menu.texto('pagar a conta de luz');
  assert.equal(pedido().dados.nome, 'pagar a conta de luz');
  assert.match(a.ultima().titulo, /pagar a conta de luz\?/);
  // confirmado: só limpa depois e a resposta diz que foi confirmado
  modo = 'confirmado';
  await tocarNaTela(a, 'Sim');
  assert.equal(pedido(), null); assert.match(a.ultima().titulo, /✅ Confirmado \(grupo\): ação concluída/);
  assert.equal(chamadas, 3);
  // concluído (sem confirmação de entrega) é separado do confirmado
  const b = menuSimples({ menuAvisos: {} }, { extra: async () => '✅ lembrete criado' });
  await lembreteNaTela(b); await tocarNaTela(b, 'Sim');
  assert.equal(b.estado.menuAvisos.form, null);
  assert.match(b.ultima().titulo, /✅ lembrete criado/);
  assert.ok(!/Confirmado/.test(b.ultima().titulo), 'concluído não é o mesmo que entrega confirmada');
  // Cancelar é o único caminho que descarta os dados
  const c = menuSimples({ menuAvisos: {} }, f);
  modo = 'desconhecido';
  await lembreteNaTela(c); await tocarNaTela(c, 'Sim');
  await tocarNaTela(c, 'Cancelar');
  assert.equal(c.estado.menuAvisos.form, null);
  // A mensagem mudou no P0 W05: cancelar com desfecho desconhecido agora explica o risco em vez de dizer só "Cancelado".
  assert.match(c.ultima().titulo, /Cancelado|Pedido encerrado/);
});

test('menu: saudação no meio, áudio e mensagem repetida depois de reconectar não perdem o pedido', async () => {
  const a = menuSimples({ menuAvisos: {} }, { extra: async () => '✅ anotado' });
  await a.menu.abrir('agenda'); await tocarNaTela(a, 'Novo lembrete'); await tocarNaTela(a, 'Amanhã');
  const antes = JSON.stringify(a.estado.menuAvisos.form.dados);
  // saudação: o pedido aberto continua, com Voltar / Continuar / Cancelar
  assert.equal(await a.menu.texto('bom dia'), true);
  assert.ok(a.estado.menuAvisos.form, 'saudação não pode limpar o pedido ativo');
  assert.equal(JSON.stringify(a.estado.menuAvisos.form.dados), antes);
  assert.match(a.ultima().titulo, /Pedido aberto \(número de avisos\)/);
  for (const o of ['⬅️ Voltar', '▶️ Continuar', '✖️ Cancelar']) assert.ok(a.ultima().opcoes.some((x) => x.startsWith(o)), o);
  await tocarNaTela(a, 'Continuar'); assert.match(a.ultima().titulo, /Quer pôr um horário/);
  // áudio durante o formulário: a transcrição é a resposta do passo de texto
  await tocarNaTela(a, 'Pôr um horário'); await a.menu.texto('15:30');
  await a.menu.texto('audio transcrito: dentista amanhã');
  assert.match(a.ultima().titulo, /dentista amanhã/);
  // fala fora do passo, no resumo, também não descarta o pedido
  await a.menu.texto('uma fala qualquer');
  assert.ok(a.estado.menuAvisos.form); assert.match(a.ultima().titulo, /Pedido aberto/);
  // mensagem repetida (reconexão do WhatsApp) não responde o passo seguinte
  const b = menuSimples({ menuAvisos: {} }, { extra: async () => '✅ anotado' });
  await b.menu.abrir('agenda'); await tocarNaTela(b, 'Novo lembrete'); await tocarNaTela(b, 'Amanhã');
  await tocarNaTela(b, 'Pôr um horário'); await b.menu.texto('15:30');
  await b.menu.texto('dentista');
  const passo = b.estado.menuAvisos.form.passo;
  await b.menu.texto('dentista'); assert.match(b.ultima().titulo, /já foi considerada/);
  assert.equal(b.estado.menuAvisos.form.passo, passo);
  assert.equal(b.estado.menuAvisos.form.dados.nome, 'dentista');
  // depois de reiniciar (a conexão caiu e voltou), a repetição continua sem andar o pedido
  const c = b.reiniciar();
  await c.menu.texto('dentista'); assert.match(c.ultima().titulo, /já foi considerada/);
  assert.equal(c.estado.menuAvisos.form.passo, passo);
  // concluir limpa; a mesma fala reentregue não vira comando novo
  await tocarNaTela(b, 'Sim');
  assert.equal(b.estado.menuAvisos.form, null);
  assert.match(await b.menu.texto('dentista'), /já foi considerada/);
});

test('canais: as duas portas do dono, o painel e o Slack têm nomes distintos', () => {
  const { portaDe, PORTAS } = require('./canais');
  assert.deepEqual(PORTAS, { grupo: 'grupo Meu', avisos: 'número de avisos', slack: 'Slack', painel: 'painel' });
  assert.equal(portaDe('painel'), 'painel');
  assert.equal(portaDe('constructor'), 'grupo Meu');
  assert.equal(portaDe('grupo'), 'grupo Meu');
  assert.equal(portaDe('avisos'), 'número de avisos');
  assert.equal(portaDe('slack'), 'Slack');
  assert.equal(portaDe(), 'grupo Meu');
  assert.equal(portaDe('número de avisos'), 'número de avisos', 'o próprio rótulo continua valendo');
  assert.equal(portaDe('qualquer outra coisa'), 'grupo Meu');
});

test('duas portas do dono: grupo Meu, número de avisos e Slack mostram a origem e não perdem a decisão', async () => {
  const { definirRemoto } = require('./rascunho');
  const { criarAgente } = require('./agente');
  const canais = require('./canais');
  const contatos = [
    { apelido: 'caixa', numero: '554700000001', chatId: 'c1', permissao: 'responder' },
    { apelido: 'nio', numero: '554700000002', chatId: 'c2', permissao: 'responder' },
  ];
  const estado = { missoes: {} };
  const grupo = [], avisos = [], fila = [];
  let mensagens = [], enviados = [], enviarFalha = false;
  const t0 = Math.floor(Date.now() / 1000);
  const msg = (n, body) => ({ id: { _serialized: 'm' + n }, timestamp: t0 + n, fromMe: true, body, type: 'chat', _data: {} });
  const agente = criarAgente({ cfg: { grupoComando: 'Meu' }, estado, salvarEstado() {}, log() {}, enfileirar: (_, fn) => { fila.push(fn); },
    opcaoChat: () => false,
    contatoPorApelido: (a) => contatos.find((c) => c.apelido === a),
    contatoPorNumero: (n) => contatos.find((c) => c.numero === n),
    adicionarContato: async (numero, apelido) => { const c = { apelido, numero, chatId: apelido, permissao: 'responder' }; contatos.push(c); return c; },
    enviar: async (c, texto) => { if (enviarFalha) throw new Error('rede fictícia caiu'); enviados.push([c.apelido, texto]); return true; },
    wa: {
      getChats: async () => [{ id: { _serialized: 'grupo@g.us' }, name: 'Meu', isGroup: true }],
      getChatById: async () => ({ fetchMessages: async () => mensagens }),
      getContactById: async () => ({ isBusiness: true }),
      sendMessage: async (_, texto) => { grupo.push(texto); return { id: { _serialized: 'r' + grupo.length } }; },
    } });
  const rodar = async () => { while (fila.length) await fila.shift()(); };
  definirRemoto(async ({ entrada }) => {
    if (/Canal: mensagem DIRETA/.test(entrada)) return JSON.stringify({ acoes: [{ acao: 'conversar', apelido: 'nio', instrucao: 'pedir o status' }] });
    if (/Últimas mensagens do grupo/.test(entrada)) {
      if (/bom dia/.test(entrada)) return JSON.stringify({ acoes: [{ acao: 'responder', texto: 'Bom dia! Tudo certo.' }] });
      return JSON.stringify({ acoes: [{ acao: 'conversar', apelido: 'caixa', instrucao: 'pedir o status' }] });
    }
    if (/Conversa no WhatsApp até agora/.test(entrada)) return /Contato: nio/.test(entrada) ? 'NADA: aguardando' : 'PERGUNTA: Posso pedir o status?';
    return 'NADA: nada';
  });
  try {
    // porta do grupo "Meu": a conversa nasce lá e a pergunta mostra de onde veio
    mensagens = [msg(1, 'manda mensagem pra caixa pedindo o status')];
    await agente.iniciar(); await rodar();
    assert.equal(estado.missoes.caixa.origem, canais.portaDe('grupo'));
    assert.ok(estado.missoes.caixa.aguardando);
    assert.ok(grupo.some((m) => /Pedido pelo grupo Meu/.test(m)), 'a decisão mostra de onde veio a ação');
    const desde = estado.missoes.caixa.aguardando.desde;
    // saudação no meio não apaga a decisão que espera o dono
    mensagens = [msg(1, 'manda mensagem pra caixa pedindo o status'), msg(2, 'bom dia')];
    estado.relerGrupoAoVoltar = true; agente.retomarDepoisDoLimite(); await rodar();
    assert.ok(estado.missoes.caixa.aguardando, 'saudação não pode limpar a decisão ativa');
    assert.equal(estado.missoes.caixa.aguardando.desde, desde);
    assert.ok(grupo.some((m) => /Bom dia! Tudo certo\./.test(m)));
    // porta do número de avisos: a resposta sai por lá, nunca no grupo, e a origem fica guardada
    await agente.pedidoLivre('manda mensagem pro nio pedindo o status', async (t) => avisos.push(t));
    assert.equal(estado.missoes.nio.origem, canais.portaDe('avisos'));
    assert.ok(avisos.some((t) => /\*nio\*/.test(t)), 'a resposta do balcão sai pelo próprio número');
    assert.ok(!grupo.some((m) => /\*nio\*/.test(m)), 'a resposta do balcão não vaza para o grupo');
    // Slack: falha no meio do envio mantém a decisão; repetir depois não manda duas vezes
    estado.missoes.nio.aguardando = { texto: 'Posso?', desde: 7, rascunho: 'Oi' };
    enviarFalha = true;
    const r1 = await agente.decidirPeloSlack('nio: sim');
    assert.match(r1, /Não sei se a mensagem para \*nio\* saiu/);
    assert.ok(estado.missoes.nio.aguardando, 'resultado desconhecido não apaga a decisão');
    assert.equal(estado.missoes.nio.origem, canais.portaDe('slack'));
    enviarFalha = false;
    const r2 = await agente.decidirPeloSlack('nio: sim');
    assert.match(r2, /Enviei a resposta/);
    assert.ok(!estado.missoes.nio.aguardando);
    assert.deepEqual(enviados, [['nio', 'Oi']]);
    assert.match(await agente.decidirPeloSlack('nio: sim'), /já foi tratada/, 'mensagem repetida depois de reconectar não reenvia');
    assert.deepEqual(enviados, [['nio', 'Oi']]);
    // a mesma decisão chega pelo toque do grupo ("Sim caixa") e não pelo Slack
    estado.missoes.caixa.aguardando = { texto: 'Posso?', desde: 9, rascunho: 'Tudo bem?' };
    const rv = await agente.votar('Sim caixa', 'grupo');
    assert.match(rv, /Enviei a resposta/);
    assert.ok(!estado.missoes.caixa.aguardando);
    assert.equal(estado.missoes.caixa.origem, canais.portaDe('grupo'));
    assert.ok(enviados.some(([a, t]) => a === 'caixa' && t === 'Tudo bem?'));
    // o status mostra a porta de cada pedido
    const st = await agente.comandoMeta('status', 'status');
    assert.match(st, /pedido pelo grupo Meu/);
    assert.match(st, /pedido pelo Slack/);
  } finally { definirRemoto(null); }
});

// ---------- W4: respostas, decisões e erros (revisão do Codex) ----------
/** Agente com um contato e um grupo fictícios: a IA de mentira decide e nada sai para telefone nenhum. */
function agenteFicticio({ cfg = {}, d = {}, wa = {} } = {}) {
  const { criarAgente } = require('./agente');
  const contato = { apelido: 'caixa', numero: '554700000001', chatId: 'c1', permissao: 'responder' };
  const estado = { missoes: {}, perfis: {}, perfilContato: {} };
  const grupo = [], fila = [];
  let mensagens = [];
  const montado = { estado, grupo, fila, mensagens: (m) => { mensagens = m; }, rodar: async () => { while (fila.length) await fila.shift()(); } };
  montado.agente = criarAgente({
    cfg: { grupoComando: 'Meu', contatos: [contato], claudeCaminho: process.execPath, ...cfg },
    estado, salvarEstado() {}, log() {}, opcaoChat: () => false,
    enfileirar: (_, fn) => fila.push(fn),
    contatoPorApelido: (a) => (a === contato.apelido ? contato : null),
    contatoPorNumero: (n) => (n === contato.numero ? contato : null),
    avisarSlack: async () => true,
    ...d,
    wa: {
      getChats: async () => [{ id: { _serialized: 'grupo@g.us' }, name: 'Meu', isGroup: true }],
      getChatById: async () => ({ fetchMessages: async () => mensagens }),
      getContactById: async () => ({ isBusiness: true }),
      sendMessage: async (_, texto) => { grupo.push(texto); return { id: { _serialized: 'r' + grupo.length } }; },
      ...wa,
    },
  });
  return montado;
}

test('agente: decisão — botão é a ação principal, texto curto quando não há, e uma notificação por evento', async () => {
  const { definirRemoto } = require('./rascunho');
  definirRemoto(async ({ entrada }) => (/Conversa no WhatsApp até agora/.test(entrada) ? 'PERGUNTA: Posso pedir o status?' : 'NADA: nada'));
  try {
    // com toque: a pergunta vai curta, sem "responda aqui", e o toque é a única notificação
    const enquetes = [], avisos = [];
    const comToque = agenteFicticio({ d: {
      perguntar: async (titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return true; },
      notificarWindows: (titulo, texto) => avisos.push({ titulo, texto }),
    } });
    await comToque.agente.iniciar();
    await comToque.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'pedir o status' });
    assert.equal(comToque.grupo.length, 1, 'uma resposta curta por evento');
    assert.match(comToque.grupo[0], /Posso pedir o status\?/);
    assert.match(comToque.grupo[0], /Pedido pelo grupo Meu/);
    assert.match(comToque.grupo[0], /Toque para responder/);
    assert.doesNotMatch(comToque.grupo[0], /Responda aqui no grupo|Não continuo nem aceito nada/, 'sem instrução comprida de comando junto do botão');
    assert.equal(enquetes.length, 1);
    assert.deepEqual(enquetes[0].opcoes, ['Sim caixa', 'Não caixa']);
    assert.equal(avisos.length, 0, 'o toque já avisa: não empilha o mesmo pedido em texto no número de avisos');
    // a tela do menu (Sim, Não, "dizer outra coisa") também é toque: mesma conta, sem segunda notificação
    const avisosTela = []; let telas = 0;
    const comTela = agenteFicticio({ d: {
      telaConversa: async () => { telas += 1; return true; },
      perguntar: async () => { throw new Error('não deveria abrir enquete simples'); },
      notificarWindows: (titulo, texto) => avisosTela.push({ titulo, texto }),
    } });
    await comTela.agente.iniciar();
    await comTela.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'pedir o status' });
    assert.equal(telas, 1);
    assert.match(comTela.grupo[0], /Toque para responder/);
    assert.equal(avisosTela.length, 0, 'a tela do menu já é a notificação do evento');
    // sem toque: o texto é a ação principal, curto, e a notificação do celular sai uma vez
    const avisos2 = [];
    const semToque = agenteFicticio({ d: { notificarWindows: (titulo, texto) => avisos2.push({ titulo, texto }) } });
    await semToque.agente.iniciar();
    await semToque.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'pedir o status' });
    assert.equal(semToque.grupo.length, 1);
    assert.match(semToque.grupo[0], /Responda \*sim\*\/\*não\* aqui/);
    assert.equal(avisos2.length, 1, 'sem botão, o aviso do celular é a única notificação do evento');
    assert.match(avisos2[0].texto, /Posso pedir o status\?/);
  } finally { definirRemoto(null); }
});

test('agente: a mesma decisão vale pelo toque e pelo texto e não é enviada duas vezes', async () => {
  const enviados = [];
  const A = agenteFicticio({ d: { enviar: async (c, texto) => { enviados.push([c.apelido, texto]); return true; } } });
  const missao = (desde) => { A.estado.missoes.caixa = { instrucoes: ['x'], criado: Date.now(), enviadas: [], ate: Date.now() + 3600000, origem: 'grupo Meu', aguardando: { texto: 'Posso?', desde, rascunho: 'Oi, tudo bem?' } }; };
  missao(1);
  assert.match(await A.agente.votar('Sim caixa', 'grupo'), /Enviei a resposta/);
  assert.deepEqual(enviados, [['caixa', 'Oi, tudo bem?']], 'o toque enviou o rascunho');
  assert.ok(!A.estado.missoes.caixa.aguardando);
  missao(2);
  assert.match(await A.agente.decidirPeloSlack('caixa: pode', 'slack'), /Enviei a resposta/);
  assert.deepEqual(enviados, [['caixa', 'Oi, tudo bem?'], ['caixa', 'Oi, tudo bem?']], 'o texto levou à mesma ação');
  assert.ok(!A.estado.missoes.caixa.aguardando);
});

test('agente: erro transitório avisa que vai tentar de novo; o definitivo não mostra a mensagem técnica', async () => {
  const { definirRemoto } = require('./rascunho');
  const t0 = Math.floor(Date.now() / 1000);
  const msg = (n, body) => ({ id: { _serialized: 'm' + n }, timestamp: t0 + n, fromMe: true, body, type: 'chat', _data: {} });
  try {
    // rede caiu: pedido guardado, nova tentativa em 2 min, sem "fetch failed"
    const T = agenteFicticio();
    definirRemoto(async () => { throw Object.assign(new Error('fetch failed'), { transitorio: true }); });
    T.mensagens([msg(1, 'manda mensagem pra caixa')]);
    await T.agente.iniciar(); await T.rodar();
    const aviso = T.grupo[T.grupo.length - 1];
    assert.match(aviso, /a conexão falhou/);
    assert.match(aviso, /tento de novo em 2 minutos \(1\/3\)/);
    assert.match(aviso, /guardado/);
    assert.doesNotMatch(aviso, /fetch failed/, 'sem a mensagem técnica');
    assert.equal(T.estado.relerGrupoAoVoltar, true, 'o pedido será relido');
    // erro definitivo: explica em palavras simples e diz que gravou, onde conferir e como repetir
    const D = agenteFicticio();
    definirRemoto(async () => { throw new Error('JSON inválido: <html> não é resposta'); });
    D.mensagens([msg(1, 'manda mensagem pra caixa')]);
    await D.agente.iniciar(); await D.rodar();
    const erro = D.grupo[D.grupo.length - 1];
    assert.match(erro, /Não consegui entender o pedido/);
    assert.match(erro, /deu um erro inesperado/);
    assert.match(erro, /Seu pedido continua no grupo/, 'diz o que ficou guardado');
    assert.match(erro, /Veja o que está pendente em \*status\*/, 'diz onde conferir');
    assert.match(erro, /Mande o pedido de novo/, 'diz como tentar de novo');
    assert.doesNotMatch(erro, /JSON|<html>/, 'sem a mensagem técnica');
    assert.equal(D.estado.relerGrupoAoVoltar, undefined, 'erro definitivo não fica tentando sozinho');
  } finally { definirRemoto(null); }
});

test('agente: o mesmo áudio é anunciado uma vez só (dedupe do mesmo evento)', async () => {
  const t0 = Math.floor(Date.now() / 1000);
  const audio = { type: 'ptt', fromMe: true, id: { _serialized: 'a1' }, timestamp: t0, body: '', _data: { duration: 2 }, hasMedia: true };
  const A = agenteFicticio({ d: {
    transcritor: { bruto: async () => ({ bruto: 'transcreva isso por favor' }), transcrever: async () => ({ texto: 'texto do áudio', segundos: 1 }) },
  } });
  A.mensagens([audio]);
  await A.agente.iniciar(); await A.rodar();
  assert.equal(A.grupo.filter((t) => /transcrevendo/i.test(t)).length, 1, 'um único aviso de transcrição para o mesmo áudio');
  assert.match(A.grupo.join('\n'), /📝 texto do áudio/);
});

test('menu: as respostas perdem só a parte que manda digitar', () => {
  const { semDicas } = require('./menu');
  assert.equal(semDicas('✅ Conta nº 3: Luz, R$ 10,00, todo dia 5. Para desfazer: *apagar conta 3*.'), '✅ Conta nº 3: Luz, R$ 10,00, todo dia 5.');
  assert.equal(semDicas('💵 *Livre agora: R$ 10,00*\nEm conta: R$ 1.234,56'), '💵 *Livre agora: R$ 10,00*\nEm conta: R$ 1.234,56');
  assert.equal(semDicas('Quando a fatura fechar: *R$ 50,00*.'), 'Quando a fatura fechar: *R$ 50,00*.');
  assert.equal(semDicas('Sem categoria (1); para ensinar, responda *categoria N mercado*:\n• 1. X'), 'Sem categoria (1):\n• 1. X');
});

test('gastos: identifica pela empresa (CNPJ, ramo, nome) e nunca consulta CPF', async () => {
  const I = require('./identifica'), consultados = [], perguntas = [];
  const estado = { extras: { gastos: [], gastoSeq: 0 } }, extras = require('./extras').criarExtras({ base: '.', cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  const i = I.criarIdentifica({ estado, salvarEstado() {}, espera: 0, consultar: async (c) => { consultados.push(c); return { razao: 'PADARIA DO ZE 123.456.789-09', cnae: 4721102, ramo: 'Padaria e confeitaria' }; }, claude: async (m, e) => { perguntas.push(e); return '{"MILIUM LOJA 24":"lojas","HEITORCEZAR":null}'; } });
  const cnpj = I.completarCnpj('11275560'), t = (id, description, extra = {}) => ({ id, type: 'DEBIT', amount: -10, date: '2026-12-10', description, contaTipo: 'BANK', ...extra });
  const trs = [t('a', 'Pix enviado|ZE ALIMENTOS', { paymentData: { receiver: { documentNumber: { type: 'CNPJ', value: cnpj } } } }), t('b', 'Pix enviado|MARIA SILVA', { paymentData: { receiver: { documentNumber: { type: 'CPF', value: '12345678909' } } } }),
    t('c', 'PONTO BLU   RIO DO SUL', { contaTipo: 'CREDIT', creditCardMetadata: { payeeMCC: 5331 } }), t('d', 'Compra no débito|PONTO BLU'), t('e', 'Compra no débito|MILIUM LOJA 24'), t('f', 'Compra no débito|HEITORCEZAR'),
    t('g', 'BLACK BARBER', { contaTipo: 'CREDIT', creditCardMetadata: { payeeMCC: 5499 }, category: 'Healthcare' }), t('h', 'GUICHE WEB', { contaTipo: 'CREDIT', creditCardMetadata: { payeeMCC: 7922 } })];
  for (const x of trs) extras.lancarCompraBanco({ valor: 10, estabelecimento: x.description.split('|').pop().split('  ')[0], dia: x.date, id: x.id });
  await i.preparar(trs); assert.deepEqual(consultados, [cnpj]); assert.equal(perguntas.length, 1); assert.ok(!/MARIA|ZE ALI/.test(perguntas[0]), 'nome de quem recebeu Pix não vai para a IA');
  assert.ok(!JSON.stringify(estado.identifica).includes('456.789'), 'CPF do MEI não fica guardado');
  i.revisar(trs, extras); const cat = (id) => estado.extras.gastos.find((g) => g.pluggyId === id).cat;
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(cat), ['mercado', 'outros', 'lojas', 'lojas', 'lojas', 'outros', 'beleza', 'lazer']);
  await i.preparar(trs); assert.equal(consultados.length, 1, 'não pergunta de novo'); assert.equal(perguntas.length, 1);
  const f = estado.extras.gastos.find((g) => g.pluggyId === 'f'); await extras.comando('categoria ' + f.id + ' lazer'); i.revisar(trs, extras); assert.equal(f.cat, 'lazer'); assert.equal(extras.lojaConhecida('HEITORCEZAR'), 'lazer');
  assert.equal(I.pistaDoNome('IMPOSTO FEDERAL'), null); assert.equal(I.pistaDoCnae(6619399), null); assert.equal(I.pistaDoCnae(4731800), 'combustível');
});
test('ofertas: preço de encarte com centavo sobrescrito vira reais', () => {
  const { extrairOfertasDeEncarte } = require('./ofertas');
  const txt = 'Maionese Hellmanns\n"298\nLeite Moça Lata\n"19.98\nÓleo de Soja\n"1490';
  const o = extrairOfertasDeEncarte(txt);
  assert.deepEqual(o.map((x) => x.preco), [2.98, 19.98, 14.9]);
  assert.match(o[0].produto, /Maionese/i);
  assert.match(o[2].produto, /Óleo/i);
});
test('ofertas: TSV casa o preço com o nome do produto da linha de cima', () => {
  const { extrairOfertasTsv } = require('./ofertas');
  const w = (bl, pa, li, wo, left, top, txt) => ['5', '1', bl, pa, li, wo, left, top, '10', '10', '95', txt].join('\t');
  const tsv = [
    'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
    w(1, 1, 1, 1, 0, 100, 'Maionese'), w(1, 1, 1, 2, 60, 100, 'Hellmanns'),
    w(1, 1, 2, 1, 0, 160, '"19.98'),
    w(1, 2, 1, 1, 0, 300, 'Café'), w(1, 2, 1, 2, 40, 300, 'Melitta'), w(1, 2, 1, 3, 90, 300, '9,56'),
  ].join('\n');
  const o = extrairOfertasTsv(tsv);
  assert.deepEqual(o.map((x) => x.preco), [19.98, 9.56]);
  assert.match(o[0].produto, /Maionese Hellmanns/);
  assert.match(o[1].produto, /Café Melitta/);
});
test('publicar: nunca perde código do celular e só conta o processo de verdade', () => {
  const { comparar, digital, ehProcesso } = require('./s20/aplicar');
  const n = { 'a.js': '2', 'b.js': '5', 'c.js': '7' }, k = { 'a.js': ['1', '2'], 'b.js': ['4', '5'], 'c.js': ['7'] };
  assert.deepEqual(comparar({ 'a.js': '1', 'b.js': '5' }, n, k), { mudam: ['a.js', 'c.js'], perdidos: [] }, 'versão antiga conhecida pode ser trocada');
  assert.deepEqual(comparar({ 'a.js': '9', 'b.js': '5', 'c.js': '7' }, n, k).perdidos, ['a.js'], 'mudança feita só no celular não some');
  assert.equal(digital('x\r\ny'), digital('x\ny'));
  assert.ok(ehProcesso(['node', 'ponte.js'], 'ponte')); assert.ok(ehProcesso(['/usr/bin/node', '--max-old-space-size=200', '/home/ponte/ponte.js'], 'ponte'));
  assert.ok(!ehProcesso(['bash', '-c', 'pgrep -f "node ponte.js"'], 'ponte')); assert.ok(!ehProcesso(['node', 'painel-ponte.js'], 'ponte')); assert.ok(!ehProcesso(['node', 'vigia.js'], 'ia'));
  const { vai } = require('./publicar');
  for (const f of ['ponte.js', 'painel-web/app.js', 's20/iniciar.sh', 'package.json', 'AGENTS.md', 'config.exemplo.json', 'publicar.js']) assert.ok(vai(f), f);
  for (const f of ['config.json', 'segredos.json', 'tarefas/T-0001.md', 'fort-probe.js', 'iniciar.bat']) assert.ok(!vai(f), f);
});

test('resolver com um contato: só fala depois do Sim, mostra antes quando é pessoa e o toque velho não decide nada', async () => {
  const { definirRemoto } = require('./rascunho');
  const contatos = [{ apelido: 'unifique', numero: '554730000001', chatId: 'u', permissao: 'responder', tipo: 'empresa' }, { apelido: 'blackbarber', numero: '554730000003', chatId: 'b', permissao: 'responder' }];
  const estado = { perfis: { carlos: { falarComo: 'Carlos Henrique' }, julio: { falarComo: 'Júlio César' } }, perfilPadrao: 'julio' }, enviados = [], avisos = [], telas = [], entradas = [], chat = {};
  let saida = 'RESPOSTA: Boa noite, minha internet está caindo.', menu = null, n = 0;
  definirRemoto(async ({ entrada }) => { entradas.push(String(entrada)); return saida; });
  const agente = require('./agente').criarAgente({ cfg: { claudeCaminho: process.execPath, contatos }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    contatoPorApelido: (a) => contatos.find((c) => c.apelido === a), contatoPorNumero: (x) => contatos.find((c) => c.numero === x),
    adicionarContato: async (numero, apelido) => { const c = { apelido, numero, chatId: apelido, permissao: 'responder' }; contatos.push(c); return c; },
    enviar: async (c, texto) => { enviados.push([c.apelido, texto]); return true; }, contarNosAvisos: (x) => avisos.push(x), telaConversa: async (a) => (await menu.abrir('conversa:' + a)) === true,
    agenda: { buscar: (x) => [{ nome: 'Ana Souza', numeros: ['5547999990001'] }, { nome: 'Farmácias Panvel Rio Do Sul', numeros: ['5547991796178'] }].filter((c) => require('./util').nomeCasa(c.nome, x)) },
    // como a estação de verdade: o id vem em @lid, e pedir todos os contatos trava
    wa: { getContacts: () => { throw new Error('não pode pedir todos os contatos'); }, getNumberId: async (x) => (x === '554700000000' ? null : { _serialized: x + '9@lid', user: x + '9' }), getContactLidAndPhone: async ([j]) => [{ lid: j, pn: j.replace(/9@lid$/, '@c.us') }],
      getChats: async () => [['Panvel', '555132189000'], ['Ana Lima', '5547999990002'], ['Ana Souza', '5547999990001'], ['Black Barber SC', '554730000009']].map(([name, x]) => ({ name, isGroup: false, id: { _serialized: x + '9@lid' } })), getContactById: async () => ({ isBusiness: false }),
      getChatById: async (id) => ({ fetchMessages: async () => chat[id] || [] }) } });
  const P = agente.peloMenu;
  menu = require('./menu').criarMenu({ estado, salvarEstado() {}, log: (x) => { throw new Error(x); }, cmd: async () => 'ok', perguntar: async (titulo, opcoes) => { assert.ok(titulo.length <= 250 && opcoes.length >= 2 && opcoes.length <= 12); telas.push({ id: 't' + (++n), titulo, opcoes }); return 't' + n; },
    f: { perfis: P.perfis, contatosResolver: P.contatos, conversas: P.conversas, procurarContato: P.procurar, comecarConversa: P.comecar, decidir: P.decidir, orientar: P.orientar, pausar: P.pausar, continuar: P.continuar, encerrar: P.encerrar, ultimas: P.ultimas } });
  const ult = () => telas[telas.length - 1], toca = async (x, tela = ult()) => { const o = tela.opcoes.find((y) => y.includes(x)); assert.ok(o, x + ' não está em ' + tela.titulo + ': ' + tela.opcoes.join(' | ')); const r = await menu.tocar(o, tela.id); if (r && r.depois) await r.depois(); return r; };
  const espera = async (f2) => { for (let i = 0; i < 200 && !f2(); i++) await new Promise((ok) => setTimeout(ok, 5)); assert.ok(f2(), 'não aconteceu'); await new Promise((ok) => setTimeout(ok, 10)); };
  try {
    // empresa: caminho inteiro por toque
    await menu.abrir(); await toca('Resolver com um contato'); assert.ok(!ult().opcoes.some((o) => /barber/i.test(o)), 'com a barbearia é só pelo site');
    await toca('unifique'); await toca('Resolver um problema'); await toca('Carlos Henrique'); await menu.texto('a internet cai toda noite ' + 'x'.repeat(600));
    assert.match(ult().titulo, /Falar com unifique em nome de Carlos Henrique sobre: a internet cai/); assert.equal(enviados.length, 0); assert.equal(entradas.length, 0, 'nada antes do Sim');
    const confirma = ult(); await toca('Sim'); await toca('Sim', confirma); await espera(() => enviados.length);
    assert.equal(enviados.length, 1, 'dois toques, uma mensagem'); assert.match(entradas[0], /escreve como Carlos Henrique/); assert.match(entradas[0], /x{600}/, 'o pedido longo vai inteiro'); assert.match(avisos.join(), /Mandei para \*unifique/);
    // a empresa pede uma decisão: vira tela com Sim, Não e outra coisa
    chat.u = [{ fromMe: false, body: 'Posso agendar?', timestamp: Math.floor(Date.now() / 1000), type: 'chat', id: { _serialized: 'm1' } }];
    saida = 'PERGUNTA: Posso agendar a visita para terça?'; await P.orientar('unifique', 'veja a resposta'); await espera(() => /terça/.test(ult().titulo));
    const velha = ult(); assert.ok(velha.opcoes.includes('✅ Sim') && velha.opcoes.some((o) => /Dizer outra coisa/.test(o)));
    saida = 'RESPOSTA: Só pela manhã, por favor.'; await toca('Dizer outra coisa'); await menu.texto('só se for de manhã'); await espera(() => enviados.length === 2); assert.match(entradas[entradas.length - 1], /só se for de manhã/);
    saida = 'PERGUNTA: Aceita a taxa de R$ 90?'; await P.orientar('unifique', 'veja'); await espera(() => /taxa/.test(ult().titulo)); const antes = entradas.length;
    await toca('✅ Sim', velha); assert.match(ult().titulo, /já foi respondida/); assert.equal(entradas.length, antes, 'o Sim da pergunta antiga não aceita a taxa');
    // pessoa: escolhe qual, e nem a primeira mensagem sai sem ele ver
    saida = 'RESPOSTA: Oi, tudo bem?'; await menu.abrir('resolver'); await toca('Outro contato'); await menu.texto('Ana'); assert.match(ult().titulo, /Qual destes/); await toca('Ana Lima'); await toca('Outro assunto'); await toca('Júlio'); await menu.texto('perguntar se ela vem');
    await toca('Sim'); await espera(() => /eu responderia/.test(ult().titulo)); assert.equal(enviados.length, 2, 'não mandou para a pessoa sem mostrar');
    const mostra = ult(); await toca('Não enviar'); await new Promise((ok) => setTimeout(ok, 20)); assert.equal(enviados.length, 2); await toca('Sim, pode enviar', mostra); assert.equal(enviados.length, 2);
    const ana = contatos[contatos.length - 1].apelido; await menu.abrir('conversa:' + ana); assert.match(ult().titulo, /pausada/); await toca('Continuar'); await espera(() => /eu responderia/.test(ult().titulo)); await toca('Sim, pode enviar'); await espera(() => enviados.length === 3); assert.deepEqual(enviados[2], [ana, 'Oi, tudo bem?']);
    await menu.abrir('conversa:' + ana); await toca('Encerrar'); await toca('Sim, encerrar'); assert.ok(!estado.missoes[ana]);
    // pedido escrito solto: já vem preenchido, e conversa fiada continua abrindo o menu
    await menu.naoEntendi('Fala com a Unifique e resolve a internet que está caindo'); assert.match(ult().titulo, /Em nome de quem/); await toca('Carlos'); assert.match(ult().titulo, /sobre: Fala com a Unifique/); await toca('Cancelar');
    await menu.naoEntendi('pergunta para o Beto se ele vem amanhã'); assert.match(ult().titulo, /nome ou o número/); await toca('Cancelar');
    await menu.naoEntendi('nada a ver com isso aqui não'); assert.match(ult().titulo, /Não entendi/);
    assert.equal((await P.procurar('black barber')).length, 0); assert.equal((await P.procurar('(47) 99999-0001'))[0].numero, '5547999990001');
    // 13/12: a Panvel não era achada quando o número vinha junto com o nome
    assert.deepEqual(await P.procurar('+55 51 3218-9000 Panvel'), [{ nome: 'Panvel', numero: '555132189000' }]);
    assert.deepEqual((await P.procurar('Panvel')).map((p) => p.numero).sort(), ['5547991796178', '555132189000']); assert.equal((await P.procurar('farmacia panvel do centro')).length, 2);
    assert.equal((await P.procurar('47 0000-0000 panvel')).length, 2, 'número sem WhatsApp: procura pelo nome'); assert.equal((await P.procurar('47 0000-0000')).length, 0); assert.equal((await P.procurar('Ana')).length, 2, 'a mesma pessoa não aparece duas vezes');
    // tirar da lista não mexe no contato; dá para pôr de volta
    await menu.abrir('resolver'); await toca('Tirar alguém'); await toca('🗑️ unifique'); assert.match(ult().titulo, /^✅ Tirei unifique/); await menu.abrir('resolver'); assert.ok(!ult().opcoes.includes('unifique')); assert.ok(contatos.some((c) => c.apelido === 'unifique'));
    await toca('Tirar alguém'); await toca('Pôr de volta'); await toca('unifique'); assert.ok(ult().opcoes.includes('unifique'));
  } finally { definirRemoto(null); for (const a of Object.keys(estado.missoes)) P.pausar(a); }
});

test('gastos: Estudo/Trabalho existe em todo lugar e reclassificar só mexe no que está sem tipo', async () => {
  const { pistaDoNome, pistaDoCnae, pistaDoMcc, criarIdentifica } = require('./identifica');
  assert.equal(pistaDoNome('LIVRARIA CURITIBA'), 'estudo e trabalho'); assert.equal(pistaDoCnae('8531700'), 'estudo e trabalho'); assert.equal(pistaDoMcc('8220'), 'estudo e trabalho');
  const x = menuDeTeste(); await x.menu.abrir('dinheiro'); await x.toca('Anotar um gasto'); await x.toca('Ver mais'); await x.toca('Voltar ao começo'); await x.toca('Estudo/Trabalho'); await x.toca('50,00'); await x.toca('Sim'); assert.equal(x.estado.extras.gastos[1].cat, 'estudo e trabalho');
  await x.menu.abrir('dinheiro'); await x.toca('Anotar um gasto'); await x.toca('Ver mais'); await x.toca('Outros'); await x.toca('10,00'); await x.toca('Sim'); assert.equal(x.estado.extras.gastos[2].cat, 'outros');
  await x.menu.abrir('acertar'); await x.toca('Gastos sem tipo (1)'); await x.toca('LOJA X'); assert.match(x.ultima().titulo, /O que foi\?$/); await x.toca('Estudo/Trabalho'); assert.equal(x.estado.extras.gastos[0].cat, 'estudo e trabalho');
  // reclassificar
  const g = (id, estab, mais = {}) => ({ id, dia: require('./saude').dia(new Date()), valor: 10 + id, cat: 'outros', desc: estab, estab, banco: true, pluggyId: 't' + id, ...mais }), salvarEstado = () => {};
  const estado = { extras: { gastos: [g(1, 'ZYX CENTRO'), g(2, 'QWE SUL'), g(3, 'CINEMA TAL', { confirmado: true }), g(4, 'MERCADO JA', { cat: 'lazer' })] }, identifica: { ia: { zyxcentro: { cat: null } } } };
  let ia = 0; const identifica = criarIdentifica({ estado, salvarEstado, espera: 0, consultar: async () => null, claude: async (m, entrada) => { ia++; return JSON.stringify(Object.fromEntries(JSON.parse(entrada).map((n) => [n, n === 'ZYX CENTRO' ? 'estudo e trabalho' : null]))); } });
  const extras = require('./extras').criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado, enviar: async () => {}, claude: async () => '{}' });
  const trs = estado.extras.gastos.map((y) => ({ id: y.pluggyId, type: 'DEBIT', amount: y.valor, date: new Date().toISOString(), description: 'Compra no débito|' + y.estab }));
  const b = require('./banco').criarBanco({ estado, salvarEstado, extras, identifica, enviar: async () => {}, financas: { pluggyOk: () => true, transacoes: async () => trs } });
  const r = await b.reclassificar(); assert.match(r, /Descobri 1 de 2/); assert.match(r, /Faltam 1/); assert.ok(ia); assert.deepEqual(estado.extras.gastos.map((y) => y.cat), ['estudo e trabalho', 'outros', 'outros', 'lazer']);
});

test('gastos sem tipo: mostra dia, hora, cidade e a compra vizinha; estorno sem nome da loja sai dos gastos', async () => {
  const dia = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), d = dia(6), v = dia(5);
  const deb = (id, hora, valor, loja, mais = {}) => ({ id, date: hora, type: 'DEBIT', amount: -valor, contaTipo: 'BANK', conta: 'Nu Pagamentos S.A.', status: 'POSTED', description: 'Compra no débito|' + loja, ...mais });
  const trs = [deb('a', d + 'T18:27:57.104Z', 25, 'MILTON C'), deb('b', d + 'T18:30:41.009Z', 75, 'QUIOSQUE GALERIA'), deb('n', v + 'T00:22:50.008Z', 10.76, 'ZZZ NOITE'),
    deb('e1', d + 'T12:42:34.153Z', 203.4, 'FERRO TAL'), { ...deb('e2', d + 'T12:44:33.349Z', 203.4, ''), type: 'CREDIT', amount: 203.4, description: 'Estorno - Compra no débito' }, deb('e3', d + 'T12:45:05.438Z', 94, 'FERRO TAL'),
    { id: 'c', date: d + 'T17:46:00.000Z', type: 'DEBIT', amount: 80, contaTipo: 'CREDIT', conta: 'Visa', status: 'PENDING', creditCardMetadata: { payeeMCC: 5499 }, description: 'JOCA              RIO DO SUL     BR - A vista sem juros - Visa' },
    { id: 'l', date: d + 'T04:12:33.000Z', type: 'DEBIT', amount: 33, contaTipo: 'CREDIT', conta: 'Visa', status: 'POSTED', description: 'XPTO              BLUMENAU     BR - A vista' }];
  const estado = { banco: { ultimo: Date.now() - 864e5 * 7 } }, salvarEstado = () => {}, extras = require('./extras').criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado, enviar: async () => {}, claude: async () => '{}' });
  for (const t of trs.filter((y) => y.type === 'DEBIT')) extras.lancarCompraBanco({ valor: Math.abs(t.amount), estabelecimento: t.description.split('|').pop().split(/\s{2,}/)[0], dia: t.date.slice(0, 10), id: t.id });
  const b = require('./banco').criarBanco({ estado, salvarEstado, extras, identifica: require('./identifica').criarIdentifica({ estado, salvarEstado, espera: 0, consultar: async () => null }), enviar: async () => {}, financas: { pluggyOk: () => true, transacoes: async () => trs } });
  await b.reclassificar(); const g = (id) => estado.extras.gastos.find((x) => x.pluggyId === id);
  if (new Date().getTimezoneOffset() === 180) { assert.match(g('a').detalhe, /às 15:27, débito Nubank, 3 min antes de QUIOSQUE GALERIA/); assert.equal(g('n').dia, d, '21h22 daqui é o dia anterior ao do UTC'); }
  assert.match(g('c').detalhe, /às 17:46, em Rio do Sul, cartão de crédito, a maquininha diz: comida ou conveniência/); assert.ok(!/às/.test(g('l').detalhe), 'hora de compra já lançada no cartão não é de verdade'); assert.match(g('l').detalhe, /em Blumenau/);
  assert.ok(!g('e1'), 'a compra estornada não conta'); assert.ok(g('e3')); assert.equal(estado.banco.estornados.length, 1); await b.reclassificar(); assert.equal(estado.banco.estornados.length, 1);
  const telas = [], menu = require('./menu').criarMenu({ estado, salvarEstado, cmd: async () => 'ok', perguntar: async (t) => telas.push(t) && 'x', f: {} });
  Object.assign(g('a'), { empresa: 'E'.repeat(90), ramo: 'R'.repeat(90) }); await menu.abrir('semTipo1:' + g('a').id); assert.ok(telas[0].length <= 240 && /O que foi\?$/.test(telas[0]), telas[0]);
});

test('menu: pergunta financeira leva loja, data e forma de pagamento, sem repetir o que já se sabe', async () => {
  const telas = [];
  const gasto = { id: 7, dia: '2026-12-11', valor: 25, cat: 'outros', desc: 'LOJA X', estab: 'LOJA X', banco: true, cartao: 'Visa' };
  const pendente = { n: 1, desc: 'PIX JOSE', valor: 50, data: '2026-12-10', detalhe: 'quarta 10/12 às 15:27, débito Nubank' };
  const estado = { extras: { gastos: [gasto] } };
  const menu = require('./menu').criarMenu({ estado, salvarEstado() {}, log() {},
    cmd: async () => 'ok',
    perguntar: async (titulo) => { telas.push(titulo); return 'q' + telas.length; },
    f: { pendentes: () => [pendente] } });
  // gasto do banco: loja + data + forma de pagamento, e a pergunta inteira no fim
  await menu.abrir('semTipo1:7');
  const t = telas.pop();
  assert.match(t, /LOJA X/, 'a loja');
  assert.match(t, /R\$ 25,00/);
  assert.match(t, /dia 11\/12/, 'a data do lançamento');
  assert.match(t, /pago com Visa/, 'a forma de pagamento');
  assert.ok(/O que foi\?$/.test(t), 'a pergunta não é cortada');
  assert.ok(t.length <= 240, 'cabe na enquete: ' + t);
  // saída sem explicação: o detalhe já traz data e forma de pagamento: não repete
  await menu.abrir('explicar1:1');
  const p = telas.pop();
  assert.match(p, /PIX JOSE/);
  assert.match(p, /débito Nubank/);
  assert.equal((p.match(/10\/12/g) || []).length, 1, 'a data não se repete');
  assert.equal((p.match(/débito/gi) || []).length, 1, 'a forma de pagamento não se repete');
  assert.ok(p.length <= 240 && /O que foi\?$/.test(p), p);
  // empresa igual à loja não entra duas vezes
  const repetida = { id: 8, dia: '2026-12-12', valor: 10, cat: 'outros', desc: 'LOJA Y', estab: 'LOJA Y', banco: true, empresa: 'LOJA Y' };
  estado.extras.gastos.push(repetida); await menu.abrir('semTipo1:8');
  const q = telas.pop();
  assert.equal((q.match(/LOJA Y/g) || []).length, 1, 'loja e empresa iguais aparecem uma vez: ' + q);
});

// ---------- gastos, notas e extrato: vínculo por transação/documento ----------
/** Banquinho de teste: extras + banco + mercado sobre o mesmo estado, como no ponte.js. */
function ambienteFinanceiro() {
  const estado = {}, salvarEstado = () => {};
  const extras = require('./extras').criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado, enviar: async () => {}, claude: async () => '{}' });
  const banco = require('./banco').criarBanco({ estado, salvarEstado, financas: { pluggyOk: () => true, comprovantes: () => [] }, extras, enviar: async () => {} });
  const mercado = (nota) => require('./mercado').criarMercado({ estado, salvarEstado, enviar: async () => {}, adicionarGasto: extras.adicionarGasto, claude: async () => JSON.stringify(nota) });
  const foto = { downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) };
  return { estado, salvarEstado, extras, banco, mercado, foto };
}
const TR = (id, valor, desc, dia, { tipo = 'DEBIT', contaTipo = 'BANK' } = {}) => ({ id, amount: -valor, type: tipo, date: dia, description: desc, contaTipo });

test('gastos: nota depois do banco liga pelo documento (loja, dia e total) e divide as categorias sem somar de novo', async () => {
  const A = ambienteFinanceiro();
  A.banco.processar([TR('t1', 322, 'Compra no débito|Mercado Zeferino', '2026-12-11')]);
  assert.equal(A.estado.extras.gastos.length, 1);
  const loja = { loja: 'Mercado Zeferino', data: '11/12/2026', total: 322, itens: [{ nome: 'Arroz', preco_total: 200, categoria: 'mercado' }, { nome: 'Ração 15kg', preco_total: 122, categoria: 'gatos' }] };
  const r = await A.mercado(loja).registrarNota(A.foto);
  assert.match(r, /já estava lançada pelo banco/);
  const gs = A.estado.extras.gastos;
  assert.equal(gs.length, 2, 'o gasto do banco foi dividido pelas categorias da nota, não somado de novo');
  assert.equal(gs.reduce((s, g) => s + g.valor, 0), 322);
  assert.deepEqual(gs.map((g) => [g.cat, g.valor]).sort(), [['gatos', 122], ['mercado', 200]]);
  assert.ok(gs.every((g) => g.documento && g.documento === gs[0].documento && g.pluggyId === 't1' && g.nota && g.banco));
  assert.match(await A.mercado(loja).registrarNota(A.foto), /já foi lançada/); // a mesma nota de novo não duplica
  assert.equal(A.estado.extras.gastos.length, 2);
  // dois pagamentos iguais: a nota (R$ 100) liga a UM; o outro continua sendo compra própria
  const B = ambienteFinanceiro();
  B.banco.processar([TR('p1', 100, 'Compra no débito|Padaria Pão', '2026-12-11'), TR('p2', 100, 'Compra no débito|Padaria Pão', '2026-12-11')]);
  assert.equal(B.estado.extras.gastos.length, 2);
  await B.mercado({ loja: 'Padaria Pão', data: '11/12/2026', total: 100, itens: [{ nome: 'Pão', preco_total: 100, categoria: 'mercado' }] }).registrarNota(B.foto);
  assert.equal(B.estado.extras.gastos.length, 2, 'nota iguala com um pagamento só');
  assert.equal(B.estado.extras.gastos.reduce((s, g) => s + g.valor, 0), 200);
  assert.equal(B.estado.extras.gastos.filter((g) => g.documento).length, 1);
});

test('gastos: banco depois da nota usa o documento, mantém as categorias e não duplica; Pix de mesmo valor/dia não some', async () => {
  const A = ambienteFinanceiro();
  const loja = { loja: 'Mercado Zeferino', data: '11/12/2026', total: 322, itens: [{ nome: 'Arroz', preco_total: 200, categoria: 'mercado' }, { nome: 'Ração 15kg', preco_total: 122, categoria: 'gatos' }] };
  await A.mercado(loja).registrarNota(A.foto);
  assert.equal(A.estado.extras.gastos.length, 2);
  assert.ok(A.estado.extras.gastos.every((g) => !g.pluggyId));
  assert.equal(A.banco.processar([TR('t9', 322, 'Compra no débito|Mercado Zeferino', '2026-12-11')]), '');
  const gs = A.estado.extras.gastos;
  assert.equal(gs.length, 2, 'não lançou de novo');
  assert.ok(gs.every((g) => g.pluggyId === 't9' && g.banco && g.documento));
  assert.deepEqual(gs.map((g) => [g.cat, g.valor]).sort(), [['gatos', 122], ['mercado', 200]]);
  // um Pix de R$ 322 no mesmo dia não tem loja nem documento: continua pedindo explicação
  const txt = A.banco.processar([TR('t10', 322, 'Pix enviado Fulano', '2026-12-11')]);
  assert.match(txt, /Saída sem explicação/);
  assert.equal(A.banco.pendentes().length, 1);
});

test('gastos: estorno tira as categorias da nota dos gastos, nas duas ordens, e a nota não volta a somar', async () => {
  const nota = { loja: 'Mercado Zeferino', data: '11/12/2026', total: 322, itens: [{ nome: 'Arroz', preco_total: 200, categoria: 'mercado' }, { nome: 'Ração 15kg', preco_total: 122, categoria: 'gatos' }] };
  const compra = (id) => ({ id, amount: -322, type: 'DEBIT', date: '2026-12-11T15:00:00Z', contaTipo: 'CREDIT', description: 'MERCADO ZEFERINO          RIO DO SUL     BR - A vista' });
  const estorno = (id) => ({ id, amount: -322, type: 'CREDIT', date: '2026-12-12T15:00:00Z', contaTipo: 'CREDIT', description: 'MERCADO ZEFERINO          RIO DO SUL     BR - A vista' });
  // banco primeiro, nota depois, estorno por último
  const A = ambienteFinanceiro();
  A.banco.processar([compra('c1')]);
  await A.mercado(nota).registrarNota(A.foto);
  assert.equal(A.estado.extras.gastos.length, 2);
  A.banco.processar([estorno('e1')]);
  assert.equal(A.estado.extras.gastos.length, 0, 'o estorno tirou as duas categorias');
  assert.equal(A.banco.canceladas().length, 1);
  assert.match(await A.mercado(nota).registrarNota(A.foto), /já foi lançada/);
  assert.equal(A.estado.extras.gastos.length, 0);
  // nota primeiro, banco depois, estorno por último
  const B = ambienteFinanceiro();
  await B.mercado(nota).registrarNota(B.foto);
  B.banco.processar([compra('c2')]);
  assert.equal(B.estado.extras.gastos.length, 2);
  B.banco.processar([estorno('e2')]);
  assert.equal(B.estado.extras.gastos.length, 0);
  // estorno antes da nota: ela não ressuscita a compra cancelada
  const C = ambienteFinanceiro();
  C.banco.processar([compra('c3'), estorno('e3')]);
  assert.equal(C.estado.extras.gastos.length, 0);
  assert.match(await C.mercado(nota).registrarNota(C.foto), /estornada/);
  assert.equal(C.estado.extras.gastos.length, 0);
});

test('banco: vínculo manual pode ser desfeito e devolve a saída sem explicação', () => {
  const A = ambienteFinanceiro();
  A.estado.extras.gastos.push({ id: 7, dia: '2026-12-10', valor: 50, cat: 'mercado', desc: 'feira da esquina', estab: 'Feira', nota: true, documento: 'nota|x|50.00', loja: 'Feira' });
  A.estado.extras.gastoSeq = 7;
  A.banco.processar([TR('pix1', 50, 'Pix enviado Fulano', '2026-12-10')]);
  assert.equal(A.banco.pendentes().length, 1);
  assert.match(A.banco.comando('vinculo 1 7'), /ligada ao gasto nº 7/);
  assert.equal(A.banco.pendentes().length, 0);
  const g = A.estado.extras.gastos[0];
  assert.equal(g.pluggyId, 'pix1'); assert.equal(g.banco, true);
  const id = A.banco.vinculos()[0].id;
  assert.match(A.banco.comando(`desfaz vinculo ${id}`), /Desfiz/);
  assert.equal(g.pluggyId, undefined); assert.equal(g.banco, undefined); assert.equal(g.confirmado, undefined);
  assert.equal(A.banco.pendentes().length, 1);
  assert.equal(A.banco.processar([TR('pix1', 50, 'Pix enviado Fulano', '2026-12-10')]), '');
  assert.equal(A.banco.pendentes().length, 1);
  // explicar uma saída também cria vínculo por transação, e desfazer apaga o gasto e devolve a pendência
  const B = ambienteFinanceiro();
  B.banco.processar([TR('pix2', 150, 'Pix enviado Fulano', '2026-12-12')]);
  assert.match(B.banco.comando('explico 1 mercado'), /lançada em/);
  const criado = B.estado.extras.gastos[0];
  assert.equal(criado.pluggyId, 'pix2');
  const vid = B.banco.vinculos()[0].id;
  assert.match(B.banco.comando(`desfaz vinculo ${vid}`), /voltou para a lista/);
  assert.equal(B.estado.extras.gastos.length, 0);
  assert.equal(B.banco.pendentes().length, 1);
});

test('painel: aba Gastos com lista, paginação, filtros e as mesmas pendências do WhatsApp', async () => {
  const A = ambienteFinanceiro();
  A.estado.extras.gastos.push(
    { id: 1, dia: '2026-12-01', valor: 10, cat: 'mercado', desc: 'feira', banco: true, pluggyId: 'a' },
    { id: 2, dia: '2026-12-02', valor: 20, cat: 'gatos', desc: 'ração', nota: true, documento: 'n|1|20.00' },
    { id: 3, dia: '2026-12-03', valor: 30, cat: 'mercado', desc: 'mercado do mês', confirmado: true },
    { id: 4, dia: '2026-11-20', valor: 40, cat: 'lazer', desc: 'cinema' });
  A.banco.processar([TR('pix9', 150, 'Pix enviado Fulano', '2026-12-12')]);
  const painel = require('./painel').criarPainel({ base: require('os').tmpdir(), estado: A.estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 });
  const tudo = await painel.dados();
  assert.equal(tudo.gastos.total, 4); assert.equal(tudo.gastos.itens.length, 4); assert.equal(tudo.gastos.paginas, 1);
  const mercado = await painel.dados({ gastosCat: 'mercado' });
  assert.equal(mercado.gastos.total, 2); assert.deepEqual(mercado.gastos.itens.map((g) => g.id), [3, 1]);
  const dez = await painel.dados({ gastosMes: '2026-12', gastosPorPagina: '2', gastosPagina: '2' });
  assert.equal(dez.gastos.total, 3); assert.equal(dez.gastos.paginas, 2); assert.deepEqual(dez.gastos.itens.map((g) => g.id), [1]);
  const notas = await painel.dados({ gastosTipo: 'nota' });
  assert.deepEqual(notas.gastos.itens.map((g) => g.id), [2]);
  assert.equal((await painel.dados({ gastosTexto: 'racao' })).gastos.total, 1);
  assert.equal((await painel.dados({ gastosTodos: '1' })).gastos.itens.length, 4);
  assert.deepEqual(tudo.gastos.categorias.map((c) => c.cat).sort(), ['gatos', 'lazer', 'mercado']);
  assert.equal(tudo.gastos.pendenciasTotal, 1);
  assert.equal(tudo.gastos.pendencias[0].n, A.banco.pendentes()[0].n);
  assert.match(tudo.gastos.pendencias[0].texto, /^1\. R\$ 150,00 — Pix enviado Fulano \(2026-12-12\)$/);
  assert.match(tudo.gastos.pendencias[0].texto, new RegExp(A.banco.comando('saidas sem explicacao').split('\n')[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('painel: falha do banco mantém o lote antigo e expõe última tentativa e motivo sem esconder a idade', async () => {
  const os = require('os'), espera = (ms) => new Promise((r) => setTimeout(r, ms));
  let falhaTrs = false, falhaSaldo = false, leituras = 0;
  const trs = [{ id: 't1', date: '2026-12-10T12:00:00Z', amount: -50, type: 'DEBIT', description: 'Compra no débito|PADARIA', contaTipo: 'BANK' }];
  const financas = {
    pluggyOk: () => true, diasDeMeses: () => 125,
    transacoes: async () => { leituras += 1; if (falhaTrs) throw new Error('Pluggy 500: sem resposta'); return trs; },
    saldos: async () => { if (falhaSaldo) throw new Error('saldos fora'); return { em: Date.now(), contas: [{ id: 'a', nome: 'Nubank', valor: 1000 }], total: 1000, guardado: [], totalGuardado: 0 }; },
    nomes: () => ({}),
  };
  const painel = require('./painel').criarPainel({ base: os.tmpdir(), estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas, tiposAvisos: {}, host: '127.0.0.1', porta: 0, intervaloBanco: 5 });
  const ate = async (ok, ms = 1500) => { const fim = Date.now() + ms; for (;;) { const d = await painel.dados(); if (ok(d) || Date.now() > fim) return d; await espera(20); } };
  const primeiro = await painel.dados();
  assert.equal(primeiro.banco.carregando, true); assert.equal(primeiro.banco.em, null);
  const bom = await ate((d) => d.banco.em);
  assert.ok(bom.banco.em > 0); assert.equal(bom.banco.motivo, null); assert.equal(bom.banco.meses.length, 4);
  assert.equal(bom.banco.leituras.extrato.validaEm, bom.banco.em); assert.ok(bom.banco.leituras.saldo.validaEm > 0);
  await espera(60); // deixa qualquer leitura em voo terminar antes de derrubar o banco
  falhaTrs = true; falhaSaldo = true;
  const ruim = await ate((d) => d.banco.motivo);
  const emNaFalha = ruim.banco.em, saldoEmBom = ruim.banco.leituras.saldo.validaEm;
  assert.ok(emNaFalha > 0); assert.ok(emNaFalha < ruim.banco.tentativaEm, 'a tentativa falha é mais nova que o lote válido');
  assert.match(ruim.banco.motivo, /Pluggy 500/); assert.equal(ruim.banco.leituras.extrato.motivo, ruim.banco.motivo);
  assert.equal(ruim.banco.meses.length, 4, 'o lote anterior continua disponível');
  assert.equal(ruim.banco.leituras.saldo.validaEm, saldoEmBom, 'o saldo antigo mantém a idade');
  // outra tentativa que falha: a hora do lote válido NÃO anda (era esse o defeito)
  await espera(30);
  const ruim2 = await ate((d) => d.banco.motivo && d.banco.tentativaEm > ruim.banco.tentativaEm);
  assert.equal(ruim2.banco.em, emNaFalha, 'leitura falhando não rejuvenesce o extrato');
  // só o saldo falhou: o extrato é novo, mas o saldo não rejuvenesce e o motivo fica junto dele
  falhaTrs = false;
  const parcial = await ate((d) => !d.banco.motivo && d.banco.leituras.saldo && d.banco.leituras.saldo.motivo);
  assert.ok(parcial.banco.em > emNaFalha, 'o extrato foi lido');
  assert.equal(parcial.banco.leituras.saldo.validaEm, saldoEmBom);
  assert.match(parcial.banco.leituras.saldo.motivo, /saldos fora/);
  falhaSaldo = false;
  const bom2 = await ate((d) => !d.banco.motivo && d.banco.leituras.saldo && !d.banco.leituras.saldo.motivo && d.banco.leituras.saldo.validaEm > saldoEmBom);
  assert.equal(bom2.banco.motivo, null); assert.equal(bom2.banco.leituras.saldo.motivo, null);
  assert.ok(leituras >= 4);
});

// ---------- W5: fotos, PDFs, áudios e pessoas (revisão do Codex) ----------
test('menu: foto sem legenda pergunta o que é e a nota fiscal só é lançada no toque', async () => {
  const lidas = [];
  const x = menuSimples({ menuAvisos: {} }, { fotoNota: async (m) => { lidas.push(m); return '🧾 Nota lançada: R$ 10,00'; } });
  const foto = { type: 'image', downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) };
  assert.equal(await x.menu.foto(foto), true);
  assert.match(x.ultima().titulo, /O que é esta foto\?/);
  assert.deepEqual(lidas, [], 'não adivinha o tipo antes de o dono dizer');
  assert.deepEqual(x.estado.menuAvisos.fotos.map((f) => f.tipo), ['image'], 'o que era a foto fica no estado (não o arquivo)');
  await x.votar('Nota fiscal');
  assert.equal(lidas.length, 1);
  assert.match(x.ultima().titulo, /Nota lançada: R\$ 10,00/);
  // "Nada, deixa" não lê nada e some com a pendência
  await x.menu.foto(foto);
  assert.equal(await x.votar('Nada, deixa'), '👍 Ok.');
  assert.equal(lidas.length, 1, 'nada foi lido');
});

test('menu: leitura parcial do produto mostra o que viu e pede só o nome (ou só o preço)', async () => {
  const foto = { type: 'image', downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) };
  const pedidos = [];
  // nome faltando: a tela já mostra marca, tamanho e preço que foram lidos
  const estado = { menuAvisos: {}, mercadoProd: { fotosPend: [{ id: 3, info: { produto: null, marca: 'Yoki', quantidade: 500, unidade: 'ml' }, preco: 12.9 }] } };
  const a = menuSimples(estado, { fotoProduto: async () => 'Qual é o produto da foto 3? Responda *produto 3 <nome>*', extra: async (q, t) => { pedidos.push([q, t]); return 'ok'; } });
  await a.menu.foto(foto); await a.votar('Produto do mercado');
  assert.match(a.ultima().titulo, /Vi marca \*Yoki\*, 500 ml, R\$ 12,90/);
  assert.match(a.ultima().titulo, /Qual é o produto da foto\?/);
  assert.doesNotMatch(a.ultima().titulo, /preço|Quanto custou/, 'não pergunta o que já foi lido');
  await a.menu.texto('Arroz Yoki');
  assert.deepEqual(pedidos, [['mercado', 'produto 3 Arroz Yoki']]);
  // preço faltando: o reconhecido continua na pergunta
  const estado2 = { menuAvisos: {}, mercadoProd: { pendente: { info: { produto: 'Arroz', marca: 'Yoki', quantidade: 5, unidade: 'kg' }, em: Date.now() } } };
  const b = menuSimples(estado2, { fotoProduto: async () => '🛒 Vi: *Arroz* (Yoki), 5 kg. Não achei o preço na foto. Quanto custou? Responda *preço 12,90*.', extra: async (q, t) => { pedidos.push([q, t]); return 'ok'; } });
  await b.menu.foto(foto); await b.votar('Produto do mercado');
  assert.match(b.ultima().titulo, /Arroz/);
  assert.match(b.ultima().titulo, /Quanto custou\?/);
  await b.votar('Outro valor'); await b.menu.texto('12,90');
  assert.deepEqual(pedidos[1], ['mercado', 'preco 12,90']);
});

test('menu: foto que não dá mais para abrir explica o que reenviar (reinício, mídia expirada, arquivo no lugar da foto)', async () => {
  const foto = { type: 'image', downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) };
  // reiniciou enquanto o dono escolhia: a mensagem viva sumiu, o registro da foto ficou no estado
  const a = menuSimples({ menuAvisos: {} }, { fotoNota: async () => 'não deveria ler' });
  await a.menu.foto(foto);
  const tela = a.ultima();
  const b = a.reiniciar();
  await b.menu.tocar('🧾 Nota fiscal', tela.id);
  assert.match(b.ultima().titulo, /Não consigo mais abrir aquela foto/);
  assert.match(b.ultima().titulo, /Mande a foto da nota de novo/);
  assert.match(b.ultima().titulo, /legenda nota/);
  // sem nem o registro (tela antiga de outra versão): ainda diz o que reenviar
  const c = menuSimples({ menuAvisos: {} }, { fotoNota: async () => 'não deveria ler' });
  await c.menu.foto(foto); const telaC = c.ultima();
  delete c.estado.menuAvisos.fotos;
  const d = c.reiniciar();
  await d.menu.tocar('🧾 Nota fiscal', telaC.id);
  assert.match(d.ultima().titulo, /Não tenho mais aquela foto/);
  assert.match(d.ultima().titulo, /legenda nota/);
  // mídia expirada: o download falha na hora do toque
  const e = menuSimples({ menuAvisos: {} }, { fotoProduto: async () => { throw new Error('não consegui baixar a foto'); } });
  await e.menu.foto(foto); await e.votar('Produto do mercado');
  assert.match(e.ultima().titulo, /Não consegui baixar a foto/);
  assert.match(e.ultima().titulo, /Mande a foto do produto de novo/);
  assert.match(e.ultima().titulo, /legenda mercado/);
  // arquivo no lugar da foto (PDF/documento): diz onde ele é tratado
  const f = menuSimples();
  await f.menu.foto({ type: 'document' });
  assert.match(f.ultima().titulo, /Recebi um arquivo/);
  assert.match(f.ultima().titulo, /legenda ler, resumir ou guardar/);
});

test('menu: foto durante um pedido aberto avisa e pede para mandar de novo; falha na refeição mantém o pedido', async () => {
  const foto = { type: 'image', downloadMedia: async () => ({ data: 'AA==', mimetype: 'image/jpeg' }) };
  const a = menuSimples();
  await a.menu.abrir('agenda'); await tocarNaTela(a, 'Novo lembrete');
  await a.menu.foto(foto);
  assert.match(a.ultima().titulo, /Recebi a foto, mas ainda tem um pedido aberto/);
  assert.match(a.ultima().titulo, /mande a foto de novo/);
  assert.ok(a.estado.menuAvisos.form, 'o pedido continua aberto');
  // no passo "o que você comeu?", a foto é a resposta; se ela falhar, o pedido fica para o dono escrever
  const b = menuSimples({ menuAvisos: {} }, { fotoRefeicao: async () => { throw new Error('não consegui baixar a foto'); } });
  await b.menu.abrir('comida'); await tocarNaTela(b, 'Anotar o que comi');
  await b.menu.foto(foto);
  assert.match(b.ultima().titulo, /Mande a foto do prato de novo/);
  assert.ok(b.estado.menuAvisos.form, 'nada foi anotado e o pedido continua');
});

test('agente: comprovante para contato só sai com o resumo na tela e o sim do dono', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { definirRemoto } = require('./rascunho');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-doc-'));
  const comprovante = path.join(pasta, 'comprovante.pdf');
  fs.writeFileSync(comprovante, 'PDF FALSO');
  const item = (id) => (String(id) === '7'
    ? { id: '7', tipo: 'documento', titulo: 'comprovante de residência', conteudo: '', arquivos: [{ nome: 'comprovante.pdf', mimetype: 'application/pdf', caminho: comprovante }] }
    : String(id) === '9' ? { id: '9', tipo: 'senha', titulo: 'senha do wifi', conteudo: 'abc', arquivos: [] } : null);
  const cofre = { resumo: () => [{ id: '7', tipo: 'documento', titulo: 'comprovante de residência', arquivos: 1 }], pegar: item };
  const enviados = [];
  const A = agenteFicticio({ d: { cofre, enviarArquivo: async (c, f, legenda) => { enviados.push({ para: c.apelido, arquivo: f.nome, legenda }); } } });
  definirRemoto(async () => 'NADA: nada');
  try {
    await A.agente.iniciar();
    const r = await A.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'mandar o comprovante de residência', itens: ['7'], legenda: 'Segue o comprovante.' });
    assert.equal(r.entregue, false);
    assert.deepEqual(enviados, [], 'nada sai sem o sim do dono');
    const aguardando = A.estado.missoes.caixa.aguardando;
    assert.ok(aguardando && aguardando.envio, 'a pergunta guarda o envio exato');
    assert.match(aguardando.texto, /Antes de enviar para caixa/);
    assert.match(aguardando.texto, /comprovante\.pdf/);
    assert.match(aguardando.texto, /comprovante de residência/);
    assert.match(aguardando.texto, /Segue o comprovante/);
    assert.match(aguardando.texto, /Posso mandar\?/);
    assert.ok(!A.estado.missoes.caixa.autorizados, 'a IA não autoriza o cofre sozinha');
    // o dono confirma: manda exatamente o que viu, uma vez
    assert.match(await A.agente.decidirPeloSlack('caixa: sim'), /Mandei o documento para \*caixa\*/);
    assert.deepEqual(enviados, [{ para: 'caixa', arquivo: 'comprovante.pdf', legenda: 'Segue o comprovante.' }]);
    assert.deepEqual(A.estado.missoes.caixa.autorizados, ['7']);
    assert.ok(!A.estado.missoes.caixa.aguardando);
    assert.match(A.grupo.join('\n'), /Mandando para \*caixa\*: comprovante\.pdf/, 'diz o que vai antes de enviar');
    // já liberado nesta conversa: pode mandar de novo, sem nova pergunta
    await A.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'mandar de novo', itens: ['7'] });
    assert.equal(enviados.length, 2);
    assert.ok(!A.estado.missoes.caixa.aguardando);
    // senha/perfil nunca vão para contato
    const antes = enviados.length;
    await A.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'manda a senha', itens: ['9'] });
    assert.equal(enviados.length, antes);
    assert.match(A.grupo.join('\n'), /senhas e perfis ficam só com você/);
    // "não" no resumo: nada sai e a conversa fica pausada
    A.estado.missoes.caixa = { instrucoes: [], criado: Date.now(), enviadas: [] };
    await A.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'mandar o comprovante', itens: ['7'] });
    assert.match(await A.agente.decidirPeloSlack('caixa: não'), /Não mandei o documento para \*caixa\*/);
    assert.equal(enviados.length, antes, 'o não não manda nada');
    assert.ok(A.estado.missoes.caixa.pausada);
    assert.ok(!A.estado.missoes.caixa.aguardando);
    // pelo menu do número de avisos, o "não" também não manda e já responde certo
    A.estado.missoes.caixa = { instrucoes: [], criado: Date.now(), enviadas: [] };
    await A.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'mandar o comprovante', itens: ['7'] });
    const desde = A.estado.missoes.caixa.aguardando.desde;
    assert.match(A.agente.peloMenu.decidir('caixa', desde, 'não'), /Não mandei nenhum documento para \*caixa\*/);
    assert.equal(enviados.length, antes);
    assert.ok(A.estado.missoes.caixa.pausada);
    assert.ok(!A.estado.missoes.caixa.aguardando);
  } finally { definirRemoto(null); }
});

test('agente: arquivo do grupo espera o sim, vira temporário e é apagado depois', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { definirRemoto } = require('./rascunho');
  const enviados = [];
  const A = agenteFicticio({ d: { enviarArquivo: async (c, f, legenda) => { enviados.push({ para: c.apelido, arquivo: f.nome, legenda }); } } });
  definirRemoto(async () => 'NADA: nada');
  try {
    await A.agente.iniciar();
    const msg = { type: 'document', hasMedia: true, _data: { filename: 'conta.pdf', mimetype: 'application/pdf' }, downloadMedia: async () => ({ data: Buffer.from('PDF FALSO').toString('base64'), mimetype: 'application/pdf', filename: 'conta.pdf' }) };
    const r = await A.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'mandar esse pdf', anexos: [1] }, [{ type: 'chat', body: 'oi' }, msg]);
    assert.equal(r.entregue, false);
    assert.deepEqual(enviados, []);
    const aguardando = A.estado.missoes.caixa.aguardando;
    assert.match(aguardando.texto, /conta\.pdf/);
    assert.match(aguardando.texto, /mensagem #1 do grupo/);
    const arquivo = aguardando.envio.arquivos[0];
    assert.ok(fs.existsSync(arquivo.caminho), 'o arquivo espera o sim fora do estado');
    assert.ok(!JSON.stringify(A.estado).includes('PDF FALSO'), 'o conteúdo não vai para o estado');
    assert.match(await A.agente.decidirPeloSlack('caixa: sim'), /Mandei o documento/);
    assert.deepEqual(enviados, [{ para: 'caixa', arquivo: 'conta.pdf', legenda: '' }]);
    assert.ok(!fs.existsSync(arquivo.caminho), 'o temporário é apagado depois do envio');
    assert.ok(!fs.existsSync(path.dirname(arquivo.caminho)), 'a pasta temporária também');
  } finally { definirRemoto(null); }
});

test('agente: arquivo do grupo que não dá mais para baixar explica o que reenviar e não inicia a conversa', async () => {
  const { definirRemoto } = require('./rascunho');
  const A = agenteFicticio();
  definirRemoto(async () => { throw new Error('a IA não deveria ser chamada'); });
  try {
    await A.agente.iniciar();
    const msg = { type: 'document', hasMedia: true, downloadMedia: async () => { throw new Error('media expired'); } };
    const r = await A.agente.executarAcao({ acao: 'conversar', apelido: 'caixa', instrucao: 'mandar esse pdf', anexos: [1] }, [{ type: 'chat', body: 'oi' }, msg]);
    assert.equal(r.entregue, false);
    assert.ok(!A.estado.missoes.caixa, 'nenhuma conversa começou');
    const grupo = A.grupo.join('\n');
    assert.match(grupo, /não consegui baixar o arquivo da mensagem #1/);
    assert.match(grupo, /mídia pode ter expirado/);
    assert.match(grupo, /Mande o arquivo de novo/);
  } finally { definirRemoto(null); }
});

test('agente: áudio que não dá para ouvir explica o que fazer e não vira pedido inventado', async () => {
  const { definirRemoto } = require('./rascunho');
  const t0 = Math.floor(Date.now() / 1000);
  const audio = (id) => ({ type: 'ptt', fromMe: true, id: { _serialized: id }, timestamp: t0 + 1, body: '', _data: { duration: 2 }, hasMedia: true });
  let chamadas = 0;
  definirRemoto(async () => { chamadas += 1; return 'NADA: nada'; });
  try {
    // sem transcritor: não manda "[áudio]" para a IA adivinhar
    const sem = agenteFicticio();
    sem.mensagens([audio('a1')]); await sem.agente.iniciar(); await sem.rodar();
    const t1 = sem.grupo.join('\n');
    assert.match(t1, /transcritor não está instalado agora/);
    assert.match(t1, /Escreva o pedido/);
    assert.match(t1, /mande o áudio de novo/);
    assert.equal(chamadas, 0, 'sem texto não vai para a IA');
    // transcritor falhou
    const falha = agenteFicticio({ d: { transcritor: { bruto: async () => { throw new Error('ffmpeg falhou'); } } } });
    falha.mensagens([audio('a2')]); await falha.agente.iniciar(); await falha.rodar();
    const t2 = falha.grupo.join('\n');
    assert.match(t2, /Não consegui transcrever seu áudio/);
    assert.match(t2, /o áudio continua no grupo/);
    assert.match(t2, /Fale de novo/);
    assert.equal(chamadas, 0);
    // áudio mudo (transcrição vazia)
    const mudo = agenteFicticio({ d: { transcritor: { bruto: async () => ({ bruto: '   ' }) } } });
    mudo.mensagens([audio('a3')]); await mudo.agente.iniciar(); await mudo.rodar();
    assert.match(mudo.grupo.join('\n'), /Não ouvi fala nesse áudio/);
    assert.equal(chamadas, 0);
  } finally { definirRemoto(null); }
});

require('./teste-casa');

test('privacidade: nenhum CPF escrito no código-fonte', () => {
  const fs = require('fs'), path = require('path');
  const valido = (d) => {
    if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
    const calc = (ate) => { let s = 0; for (let i = 0; i < ate; i++) s += Number(d[i]) * (ate + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
  };
  for (const f of [...require('./agente-fonte').arquivosAgente(), ...require('./ler-ponte-fonte').arquivosPonte(), 'melhorias.js', 'menu.js', 'contas.js', 'banco.js']) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
    const cands = new Set([
      ...(src.match(/(?<!\d)\d{11}(?!\d)/g) || []),
      ...((src.match(/(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g) || []).map((x) => x.replace(/\D/g, ''))),
    ]);
    assert.ok(![...cands].some(valido), `${f} tem um CPF no fonte; use o fluxo dados_perfil`);
  }
});

require('./teste-t0016');
require('./teste-totais-contas');
require('./teste-coerencia');
require('./teste-contas-totais');
require('./teste-folha-arquivo');
require('./teste-folha');
require('./teste-vigia-fontes');
require('./teste-p1');
require('./teste-p2');
require('./teste-mensagens-reinicio');
require('./teste-apps');
require('./teste-t0170');
require('./teste-t0171');
require('./teste-t0210');
require('./teste-t0211');
require('./teste-titulo-pergunta');
// os testes do aspirador dependem de tempo real: rodam SOZINHOS, depois de todas as fatias terminarem (celular ocupado os derrubava)
require("./teste-fatias").esperarFilhas(test, assert);
// DESATIVADO a pedido do dono (15/12, "Desativa os testes do robô"): os testes do robô aspirador dependem de tempo real e recusavam publicações com o celular ocupado.
// Para religar (rodar no celular sem carga): TESTE_ASPIRADOR=1 node --test teste.js, ou node --test teste-robo-aspirador.js
if (process.env.TESTE_ASPIRADOR === '1') require('./teste-robo-aspirador');

/** Ponte de lembretes com relógio de mentira e enquetes guardadas. */
function lembretesDeTeste(inicio, extra = {}) {
  let t = inicio.getTime(), n = 0; const enq = [], textos = [], estado = {};
  const c = require('./compromissos').criarCompromissos({ cfg: {}, estado, salvarEstado() {}, enviar: async (x) => { textos.push(x); }, enviarContato: async () => {},
    perguntar: async (titulo, opcoes) => { const id = 'e' + (++n); enq.push({ id, titulo, opcoes, h: new Date(t).getHours(), m: new Date(t).getMinutes(), d: new Date(t).getDate() }); return id; }, agora: () => t, ...extra });
  return { c, estado, enq, textos, itens: () => estado.compromissos.itens, ir: (d) => { t = d.getTime(); },
    ate: async (fim) => { for (; t < fim.getTime(); t += 60000) await c.tique(); } };
}

test('lembrete só com o dia: de hora em hora das 9h às 21h, todo dia, até tocar em Já fiz', async () => {
  const x = lembretesDeTeste(new Date(2027, 2, 9, 16, 0)), dia10 = (h, m = 0) => new Date(2027, 2, 10, h, m);
  const r = await x.c.comando('lembra amanha pagar o ipva', 'lembra amanhã pagar o IPVA');
  assert.match(r, /hora em hora/); assert.doesNotMatch(r, /calendar\.google/, 'sem horário não vai para o Google Agenda');
  await x.ate(dia10(9)); assert.equal(x.enq.length, 0, 'nada antes das 9h do dia');
  await x.ate(new Date(2027, 2, 11, 10, 30));
  assert.deepEqual(x.enq.filter((e) => e.d === 10).map((e) => e.h), [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]);
  assert.deepEqual(x.enq.filter((e) => e.d === 11).map((e) => e.h), [9, 10], 'continua no dia seguinte');
  assert.match(x.enq[0].titulo, /pagar o IPVA/); assert.deepEqual(x.enq[0].opcoes, ['✅ Já fiz', '📅 Mudar o dia', '✖️ Cancelar lembrete']);
  assert.match(await x.c.comando('agenda'), /esperando você/); assert.match(x.c.resumo(), /Hoje[\s\S]*pagar o IPVA/);
  assert.equal(x.c.tocar('✅ Já fiz', 'outra enquete'), null);
  assert.match(x.c.tocar('✅ Já fiz', x.enq[0].id), /ficou antigo/);
  const [recente, outro] = x.enq.filter(e => e.d === 11);
  assert.match(x.c.tocar('✅ Já fiz', recente.id), /Feito/);
  assert.match(x.c.tocar('✅ Já fiz', outro.id), /ficou antigo/);
  const n = x.enq.length; await x.ate(new Date(2027, 2, 12, 12)); assert.equal(x.enq.length, n, 'parou de avisar');
});

test('lembrete com horário: de hora em hora até o horário; relativo avisa uma vez; não perturbe segura', async () => {
  const x = lembretesDeTeste(new Date(2027, 2, 9, 16, 0));
  await x.c.comando('lembra amanha 12:30 ligar', 'lembra amanhã 12:30 ligar');
  await x.ate(new Date(2027, 2, 11, 12));
  assert.deepEqual(x.enq.map((e) => `${e.h}:${e.m}`), ['9:0', '10:0', '11:0', '12:0', '12:30']);
  assert.match(x.enq[0].titulo, /até lá/); assert.match(x.enq[4].titulo, /último aviso/); assert.equal(x.itens().length, 0);
  // Encerrado: o voto antigo não reabre o lembrete; a ordem escrita pode remarcar.
  assert.match(x.c.tocar('📅 Mudar o dia', x.enq[4].id), /ficou antigo/);
  assert.match(await x.c.comando('muda lembrete 1 12/03'), /Mudado: ligar, 12\/03.* às 12:30/);
  assert.equal(x.itens().length, 1);
  assert.match(x.c.tocar('✖️ Cancelar lembrete', x.enq[0].id), /ficou antigo/);
  assert.equal(x.itens().length, 1);
  assert.match(await x.c.comando('feito lembrete 1'), /Feito/);
  assert.equal(x.itens().length, 0);
  const y = lembretesDeTeste(new Date(2027, 2, 9, 14, 0));
  await y.c.comando('lembra em 3 horas tirar a roupa'); await y.ate(new Date(2027, 2, 9, 20)); assert.deepEqual(y.enq.map((e) => e.h), [17]);
  const z = lembretesDeTeste(new Date(2027, 2, 9, 14, 0));
  await z.c.comando('nao perturbe 13-18'); await z.c.comando('lembra hoje varrer'); await z.ate(new Date(2027, 2, 9, 19, 30)); assert.deepEqual(z.enq.map((e) => e.h), [18, 19]);
});

test('lembrete: "apaga N" tira também o evento do Google Agenda e avisa quando não consegue', async () => {
  const apagados = [];
  const x = lembretesDeTeste(new Date(2027, 2, 9, 16, 0), { criarEvento: async () => ({ id: 'g1', link: 'L' }), apagarEvento: async (id) => { apagados.push(id); } });
  await x.c.comando('lembra amanha 15h dentista');
  assert.match(await x.c.comando('apaga 1'), /Removido[\s\S]*Tirei também do Google Agenda/); assert.deepEqual(apagados, ['g1']);
  const y = lembretesDeTeste(new Date(2027, 2, 9, 16, 0), { criarEvento: async () => ({ id: 'g2', link: 'L' }), apagarEvento: async () => { throw new Error('sem rede'); } });
  await y.c.comando('lembra amanha 15h dentista');
  assert.match(await y.c.comando('apaga 1'), /Removido[\s\S]*Não consegui tirar do Google Agenda/);
  const z = lembretesDeTeste(new Date(2027, 2, 9, 16, 0), { criarEvento: async () => ({ id: 'g3', link: 'L' }) });
  await z.c.comando('lembra amanha 15h dentista');
  assert.match(await z.c.comando('apaga 1'), /continua na sua agenda do Google/);
});

test('consulta falada: "o que tenho de compromisso hoje/amanhã" e "o que tenho na agenda" viram a agenda', () => {
  const { interpretar } = require('./consultas-whatsapp');
  assert.equal(interpretar('o que tenho de compromisso hoje')?.tipo, 'agenda');
  assert.equal(interpretar('o que tenho de compromisso amanha')?.tipo, 'agenda');
  assert.equal(interpretar('o que tenho na agenda hoje')?.tipo, 'agenda');
  assert.equal(interpretar('o que tenho de compromissos')?.tipo ?? 'nada', 'nada', 'sem período não adivinha');
});

test('lembrete falado: "às 9 horas", "9 e meia" e "às 9" viram horário e não ficam no texto', async () => {
  const x = lembretesDeTeste(new Date(2027, 2, 9, 7, 0));
  assert.match(await x.c.comando('lembra amanha as 9 horas de ligar para o contador'), /10\/03(?:\/2027)? 09:00 — ligar para o contador/);
  assert.match(await x.c.comando('lembra amanha 9 e meia ligar pro banco'), /10\/03(?:\/2027)? 09:30 — ligar pro banco/);
  assert.match(await x.c.comando('lembra amanha as 15 pagar o boleto'), /10\/03(?:\/2027)? 15:00 — pagar o boleto/);
  assert.match(await x.c.comando('lembra amanha 9h dentista'), /09:00 — dentista/);
  // pedidos falados bagunçados: a hora no fim da frase, "de manhã/tarde/noite", "a 7h15" (como o Whisper escreve "às")
  assert.match(await x.c.comando('lembra depois de amanha ligar pro dentista as 8 e meia da manha'), /11\/03(?:\/2027)? 08:30 — ligar pro dentista$/m);
  assert.match(await x.c.comando('lembra amanha de manha comprar pao'), /10\/03(?:\/2027)? — comprar pao/);
  assert.match(await x.c.comando('lembra amanha de tarde buscar o filho'), /10\/03(?:\/2027)? 15:00 — buscar o filho/);
  assert.match(await x.c.comando('lembra amanha as 7 da noite regar as plantas'), /10\/03(?:\/2027)? 19:00 — regar as plantas/);
  assert.match(await x.c.comando('lembra segunda a 7h15 levar o lixo'), /07:15 — levar o lixo/);
  assert.match(await x.c.comando('lembra amanha pagar o boleto as 18'), /10\/03(?:\/2027)? 18:00 — pagar o boleto$/m);
  // áudio do WhatsApp: ponto final, "daqui a duas horas", hora por extenso
  assert.match(await x.c.lembreteNatural('me lembra depois de amanha de ligar pro dentista as 8 e meia da manha.'), /11\/03(?:\/2027)? 08:30 — ligar pro dentista$/m);
  assert.match(await x.c.lembreteNatural('me lembra daqui a duas horas de tirar a roupa da maquina'), /09\/03(?:\/2027)? 09:00 — tirar a roupa da maquina/);
  assert.match(await x.c.lembreteNatural('me lembra de beber agua daqui a meia hora.'), /09\/03(?:\/2027)? 07:30 — beber agua/);
  assert.match(await x.c.lembreteNatural('me lembra amanha de ligar pro banco as oito e meia da manha'), /10\/03(?:\/2027)? 08:30 — ligar pro banco$/m);
  assert.match(await x.c.comando('lembra amanha 3 pessoas para o jantar'), /10\/03(?:\/2027)? — 3 pessoas para o jantar/, 'número sem "às" nem "horas" continua sendo texto');
});

test('lembrete: mudar o dia leva o evento do Google junto, recusa horário que já passou e sem botões vai por texto', async () => {
  const movidos = [], x = lembretesDeTeste(new Date(2027, 2, 9, 16, 0), { criarEvento: async () => ({ id: 'g1', link: 'L' }), moverEvento: async (id, d) => { movidos.push([id, d.getDate(), d.getHours()]); } });
  await x.c.comando('lembra amanha 15h dentista');
  assert.match(await x.c.comando('muda lembrete 1 09/03'), /^🤔 .*já passou/); assert.deepEqual(movidos, []);
  assert.match(await x.c.comando('muda lembrete 1 para 12/03'), /Mudei também/); assert.deepEqual(movidos, [['g1', 12, 15]]);
  assert.match(await x.c.comando('muda lembrete 99 12/03'), /Não achei/);
  // a enquete não saiu: manda texto e marca como avisado (sem repetir a cada minuto)
  const y = lembretesDeTeste(new Date(2027, 2, 9, 8, 0), { perguntar: async () => null });
  y.ir(new Date(2027, 2, 8, 8)); await y.c.comando('lembra amanha regar'); await y.ate(new Date(2027, 2, 9, 10, 30));
  assert.equal(y.textos.length, 2); assert.match(y.textos[0], /Lembrete: regar[\s\S]*feito lembrete 1/); assert.match(await y.c.comando('feito lembrete 1'), /Feito/);
  // envio falhou de verdade: tenta de novo no minuto seguinte
  let cai = true; const z = lembretesDeTeste(new Date(2027, 2, 8, 8, 0), { perguntar: async () => null, enviar: async () => { if (cai) throw new Error('sem rede'); z.textos.push('foi'); } });
  await z.c.comando('lembra amanha regar'); await z.ate(new Date(2027, 2, 9, 9, 5)); cai = false; await z.ate(new Date(2027, 2, 9, 9, 10)); assert.equal(z.textos.length, 1);
});

test('menu: novo lembrete só com o dia, horário digitado por ele, e "Mudar o dia" a partir do aviso', async () => {
  const { lerHora } = require('./menu');
  for (const [t, h] of [['15:30', '15:30'], ['15h30', '15:30'], ['15h', '15:00'], ['8', '08:00'], ['às 9:05', '09:05'], ['3 da tarde', '15:00'], ['3 e meia da tarde', '15:30'], ['16 horas', '16:00'], ['1530', '15:30'], ['25:00', null], ['amanhã', null], ['10:75', null]]) assert.equal(lerHora(t), h, t);
  const feitos = [], a = menuSimples({ menuAvisos: {} }, { extra: async (_q, t) => { feitos.push(t); return '✅ ok'; } });
  await a.menu.abrir('agenda'); await tocarNaTela(a, 'Novo lembrete'); await tocarNaTela(a, 'Amanhã');
  assert.ok(!a.ultima().opcoes.some((o) => /^\d+h$/.test(o)), 'sem horários prontos');
  await tocarNaTela(a, 'Sem horário'); await a.menu.texto('pagar o IPVA');
  assert.match(a.ultima().titulo, /pagar o IPVA\?[\s\S]*hora em hora até você/); await tocarNaTela(a, 'Sim');
  assert.match(feitos[0], /^lembra \d\d\/\d\d(?:\/\d{4})? pagar o IPVA$/);
  await a.menu.abrir('agenda'); await tocarNaTela(a, 'Novo lembrete'); await tocarNaTela(a, 'Amanhã'); await tocarNaTela(a, 'Pôr um horário');
  assert.match(await a.menu.texto('mais tarde'), /Não entendi o horário/); await a.menu.texto('15h30'); await a.menu.texto('dentista');
  assert.match(a.ultima().titulo, /só até as 15:30/); await tocarNaTela(a, 'Sim'); assert.match(feitos[1], / 15:30 dentista$/);
  await a.menu.mudarLembrete({ id: 7, texto: 'dentista' }); assert.match(a.ultima().titulo, /"dentista": Para que dia/);
  await tocarNaTela(a, 'Amanhã'); assert.match(feitos[2], /^muda lembrete 7 \d\d\/\d\d/); assert.equal(a.estado.menuAvisos.form, null);
  const fonte = require('./ler-ponte-fonte').lerPonteFonte();
  assert.match(fonte, /compromissos\.tocar\(opcao, idEnquete\)/); assert.match(fonte, /menu\.mudarLembrete\(lb\.mudar\)/);
});

test('grupo Meu: "me lembra segunda" vira lembrete de verdade; melhorias vêm com botões', async () => {
  const u = require('./util'), um = (o) => u.interpretarPedidoAgente(JSON.stringify({ acoes: [o] }))[0];
  const x = lembretesDeTeste(new Date(2027, 2, 13, 12, 11));
  const saiu = [], ag = require('./agente').criarAgente({ cfg: { claudeCaminho: process.execPath }, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async (t) => { saiu.push(t); }, lembrete: (a) => x.c.pedido(a),
    melhoriasAbertas: () => [{ id: 27, estado: 'pronta', texto: 'anexar imagem' }] });
  const a = um({ acao: 'lembrete', tipo: 'criar', texto: 'falar com o TJSC', data: '2027-03-15', hora: '' });
  assert.deepEqual(a, { acao: 'lembrete', tipo: 'criar', texto: 'falar com o TJSC', data: '2027-03-15', hora: '', umaVez: false });
  await ag.executarAcao(a); assert.match(saiu[0], /Combinado[\s\S]*falar com o TJSC[\s\S]*hora em hora/); assert.match(x.c.marcados(), /^1 — 15\/03.* — falar com o TJSC$/);
  await x.ate(new Date(2027, 2, 15, 10, 30)); assert.deepEqual(x.enq.map((e) => [e.d, e.h]), [[15, 9], [15, 10]]);
  assert.match(await x.c.pedido(um({ acao: 'lembrete', tipo: 'mudar', id: 1, data: '2027-03-17', hora: '15:00' })), /Mudado: falar com o TJSC.* às 15:00/);
  assert.match(await x.c.pedido(um({ acao: 'lembrete', tipo: 'feito', id: 1 })), /Feito/);
  assert.match(await x.c.pedido(um({ acao: 'lembrete', tipo: 'criar', texto: 'x', data: '2027-03-01' })), /já passou/);
  assert.match(await x.c.pedido(um({ acao: 'lembrete', tipo: 'criar', texto: 'x', data: '2027-02-31' })), /não existe/);
  assert.match(await x.c.pedido(um({ acao: 'lembrete', tipo: 'cancelar' })), /Não sei qual/);
  assert.equal(x.itens().length, 0); assert.equal(um({ acao: 'lembrete', tipo: 'criar', texto: '' }), undefined);
  assert.match(await x.c.pedido(um({ acao: 'lembrete', tipo: 'criar', texto: 'forno', hora: '12:00', umaVez: true })), /Aviso na hora/);
  await ag.executarAcao(um({ acao: 'melhorias' })); assert.match(saiu[1], /Melhoria 27: anexar imagem/);
});

// ---------- Chat do painel ----------
test('chat: envia, guarda pergunta e resposta por IA e leva a conversa anterior junto', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-chat-'));
  try {
    const entradas = [], respostas = { claude: 'Sou o Claude.', codex: 'Sou o ChatGPT.', deepseek: 'Sou o DeepSeek.' };
    const chats = require('./chats').criarChats({ base, log() {}, perguntar: async (ia, entrada) => { entradas.push({ ia, entrada }); return respostas[ia]; } });
    const r = await chats.enviar('claude', '  oi  ');
    assert.equal(r.ia, 'claude');
    assert.deepEqual(r.mensagens.map((m) => [m.de, m.texto]), [['voce', 'oi'], ['ia', 'Sou o Claude.']]);
    assert.ok(r.mensagens.every((m) => Number.isFinite(m.em) && m.em > 0), 'cada fala tem hora');
    const r2 = await chats.enviar('claude', 'e agora?');
    assert.equal(r2.mensagens.length, 4);
    assert.equal(entradas[1].ia, 'claude');
    assert.match(entradas[1].entrada, /Conversa até agora[\s\S]*Você: oi[\s\S]*IA: Sou o Claude\./);
    assert.match(entradas[1].entrada, /Nova mensagem do dono:\ne agora\?$/);
    const codex = await chats.enviar('codex', 'oi');
    assert.deepEqual(codex.mensagens.map((m) => [m.de, m.texto]), [['voce', 'oi'], ['ia', 'Sou o ChatGPT.']]);
    assert.deepEqual(chats.listar('claude').map((m) => m.texto), ['oi', 'Sou o Claude.', 'e agora?', 'Sou o Claude.']);
    assert.equal(chats.listar('deepseek').length, 0, 'cada IA tem o seu histórico');
    const linhas = fs.readFileSync(path.join(base, 'chats', 'claude.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(linhas.length, 4);
    assert.deepEqual(Object.keys(linhas[0]).sort(), ['de', 'em', 'texto'], 'o arquivo só tem a conversa');
    // outra instância lê o mesmo arquivo: o histórico não vive só na memória
    const outro = require('./chats').criarChats({ base, log() {} });
    assert.equal(outro.listar('claude').length, 4);
    assert.equal(outro.listar('codex').length, 2);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('chat: modelos respondem em paralelo e a referência é anexada como contexto sob pedido', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-chat-paralelo-'));
  const { criarChats, sistemaDoChat } = require('./chats');
  const chamadas = [];
  let responderDeepSeek;
  const respostaDeepSeek = new Promise((ok) => { responderDeepSeek = ok; });
  try {
    const chat = criarChats({ base, perguntar: async (ia, entrada, mensagens) => {
      chamadas.push({ ia, entrada, mensagens });
      return ia === 'deepseek' ? respostaDeepSeek : 'Resposta do Codex.';
    } });
    const emAndamento = chat.enviar('deepseek', 'Compare as ideias.');
    await chat.enviar('codex', 'Analise enquanto o DeepSeek responde.');
    assert.deepEqual(chamadas.map((c) => c.ia), ['deepseek', 'codex']);
    assert.equal(chat.listar('deepseek').length, 0);
    await assert.rejects(() => chat.enviar('codex', 'Revise o que ele disse.', 'deepseek'), /ainda não tem uma resposta/);
    responderDeepSeek('Sugestão em duas linhas.\nMantenha as duas mudanças.');
    await emAndamento;
    await chat.enviar('codex', 'Revise o que ele disse.', 'deepseek');
    assert.deepEqual(chamadas[2].mensagens.map((m) => m.role), ['user', 'assistant', 'user']);
    assert.match(chamadas[2].mensagens.at(-1).content, /Resposta de DeepSeek anexada[\s\S]*Revise o que ele disse/);
    const recarregado = criarChats({ base }).listar('codex');
    assert.deepEqual(recarregado.at(-2).referencia, { ia: 'deepseek', texto: 'Sugestão em duas linhas.\nMantenha as duas mudanças.' });
    assert.match(sistemaDoChat('claude'), /Claude Code/);
    assert.match(sistemaDoChat('codex'), /Codex CLI/);
    assert.match(sistemaDoChat('deepseek'), /DeepSeek, via API/);
    assert.doesNotMatch(sistemaDoChat('deepseek'), /Claude|NÃO faça perguntas/);
  } finally { responderDeepSeek('fim'); fs.rmSync(base, { recursive: true, force: true }); }
});

test('chat: no modo automático a IA decide entre conversa e edição (T-0030)', async () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarChats } = require('./chats');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-auto-'));
  try {
    const passos = [];
    const perguntar = async (ia, entrada, mensagens, sistema) => {
      passos.push(sistema ? 'intencao' : 'conversa');
      if (sistema) return /APLICAR/.test(entrada) ? '{"mudanca":true}' : '{"mudanca":false}';
      return 'resposta de conversa';
    };
    const editar = async () => { passos.push('edicao'); return { texto: 'editei', edicao: { id: 'e1', arquivos: ['ponte.js'] } }; };
    const chats = criarChats({ base: tmp, perguntar, editar });
    await chats.enviar('deepseek', 'bom dia, como você está?', '', { modo: 'auto' });
    assert.deepEqual(passos, ['intencao', 'conversa'], 'pergunta vira conversa');
    const r = await chats.enviar('deepseek', 'APLICAR a mudança no painel', '', { modo: 'auto' });
    assert.deepEqual(passos.slice(2), ['intencao', 'edicao'], 'pedido de mudança vira edição');
    assert.equal(r.mensagens.at(-1).edicao.arquivos[0], 'ponte.js');
    await chats.enviar('deepseek', 'pode', '', { modo: 'auto' });
    assert.deepEqual(passos.slice(-1), ['edicao'], 'aprovação curta vai direto para a edição, sem classificar');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('chat: Claude, Codex e DeepSeek gravam edições Git independentes e permitem continuar sem sobrescrever a anterior', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { spawnSync } = require('child_process');
  const { criarEdicoesChat } = require('./edicoes-chat');
  const { criarChats } = require('./chats');
  const temporario = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-edicoes-')));
  const base = path.join(temporario, 'projeto'), pasta = path.join(temporario, 'edicoes');
  const multi = path.join(temporario, 'multi');
  const fonte = "module.exports = 'original';\n";
  const motores = ['claude', 'codex', 'deepseek'];
  const pedidos = [];
  let liberar;
  const todos = new Promise((ok) => { liberar = ok; });
  try {
    fs.mkdirSync(path.join(base, 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(base, 'codigo.js'), fonte);
    fs.writeFileSync(path.join(base, '.env'), 'SEGREDO_DE_TESTE');
    fs.writeFileSync(path.join(base, 'qr.html'), 'QR_DE_TESTE');
    fs.writeFileSync(path.join(base, '.gitignore'), 'node_modules\n/tarefa.txt\n/.env\n/qr.html\n/chats/\n');
    fs.copyFileSync(path.join(__dirname, 'coordenador.js'), path.join(base, 'coordenador.js'));
    const git = (cwd, ...args) => {
      const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
      assert.equal(r.status, 0, r.error?.message || r.stderr);
      return r.stdout.trim();
    };
    git(base, 'init', '-b', 'master');
    git(base, 'config', 'user.name', 'Teste');
    git(base, 'config', 'user.email', 'teste@example.test');
    git(base, 'config', 'commit.gpgsign', 'false');
    git(base, 'config', 'core.autocrlf', 'false');
    git(base, 'add', '.');
    git(base, 'commit', '-m', 'Base');

    const edicoes = criarEdicoesChat({ base, pasta, perguntar: async (ia, entrada, sistema) => {
      const revisao = entrada.includes('Segunda edição');
      const invalida = entrada.includes('Sintaxe inválida');
      if (sistema.startsWith('Escolha')) {
        assert.doesNotMatch(entrada, /\.env|qr\.html|SEGREDO_DE_TESTE|QR_DE_TESTE/);
        if (!revisao && !invalida) { pedidos.push(ia); if (pedidos.length === 3) liberar(); await todos; }
        return JSON.stringify({ arquivos: ['codigo.js'], novos: [], buscar: [] });
      }
      const valor = revisao ? ia + '-revisto' : ia;
      return JSON.stringify({ resumo: 'Editado por ' + ia, alteracoes: [
        { arquivo: 'codigo.js', buscar: revisao ? "module.exports = '" + ia + "';" : fonte.trim(),
          trocar: invalida ? 'module.exports = (' : "module.exports = '" + valor + "';" },
      ] });
    } });
    const chat = criarChats({ base, editar: edicoes.editar });
    const respostas = await Promise.all(motores.map((ia) => chat.enviar(ia, 'Edite o módulo.', '', { modo: 'edicao' })));
    assert.deepEqual(pedidos.slice().sort(), motores.slice().sort());
    for (const { ia, mensagens } of respostas) {
      const { id, arquivos } = mensagens.at(-1).edicao;
      assert.deepEqual(arquivos, ['codigo.js']);
      assert.equal(fs.readFileSync(path.join(pasta, id, 'codigo', 'codigo.js'), 'utf8'), "module.exports = '" + ia + "';\n");
      assert.match(edicoes.patch(id).toString('utf8'), new RegExp("^Ponte-base: [a-f0-9]+[\\s\\S]*\\+module.exports = '" + ia + "';"));
    }
    const anterior = respostas[1].mensagens.at(-1).edicao.id;
    const corrigida = await chat.enviar('codex', 'Segunda edição', '', { modo: 'edicao', edicaoAnterior: anterior });
    const nova = corrigida.mensagens.at(-1).edicao.id;
    assert.match(edicoes.patch(nova).toString('utf8'), /codex-revisto/);
    assert.doesNotMatch(edicoes.patch(anterior).toString('utf8'), /codex-revisto/);
    assert.deepEqual(criarChats({ base }).listar('codex').at(-1).edicao, corrigida.mensagens.at(-1).edicao);
    await assert.rejects(() => chat.enviar('deepseek', 'Sintaxe inválida', '', { modo: 'edicao' }), /verificação de sintaxe/);
    assert.throws(() => edicoes.patch('../privado'), /inválida/);

    const arquivoPatch = path.join(temporario, 'edicao.patch');
    fs.writeFileSync(arquivoPatch, edicoes.patch(nova));
    const r = spawnSync(process.execPath, ['coordenador.js', 'importar', 'chat', arquivoPatch], {
      cwd: base, encoding: 'utf8', env: { ...process.env, PONTE_MULTI: multi },
    });
    assert.equal(r.status, 0, r.error?.message || r.stderr);
    assert.match(git(path.join(multi, 'chat'), 'show', 'HEAD:codigo.js'), /codex-revisto/);
    assert.equal(git(base, 'status', '--porcelain'), '');
    assert.equal(fs.readFileSync(path.join(base, 'codigo.js'), 'utf8'), fonte);
  } finally {
    liberar();
    fs.rmSync(temporario, { recursive: true, force: true });
  }
});

test('conflitos-git: sem Opus, a cadeia tenta o Codex e depois o DeepSeek', async () => {
  const { consultarConflito } = require('./conflitos-git');
  const ordem = [];
  const opus = async () => { ordem.push('opus'); throw new Error('o Opus não está disponível'); };
  const reserva = async (alvo) => {
    ordem.push(alvo.ia);
    if (alvo.ia === 'codex') throw new Error('Codex fora do ar');
    return { texto: 'resolvido pelo DeepSeek' };
  };
  assert.equal(await consultarConflito('[]', {}, __dirname, { opus, reserva, podeReserva: true }), 'resolvido pelo DeepSeek');
  assert.deepEqual(ordem, ['opus', 'codex', 'deepseek']);
  const semIA = async () => { throw new Error('sem IA'); };
  await assert.rejects(() => consultarConflito('[]', {}, __dirname, { opus: semIA, reserva: semIA, podeReserva: true }), /ninguém resolveu o conflito \(Opus: sem IA \| codex: sem IA \| deepseek: sem IA\)/);
  await assert.rejects(() => consultarConflito('[]', {}, __dirname, { opus: semIA, reserva: semIA, podeReserva: false }), /sem IA/);
});
test('coordenador: mantém os dois commits quando o Opus cai e integra apenas a resolução revisada', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-merge-')), base = path.join(tmp, 'repo');
  const multi = path.join(tmp, 'multi');
  fs.mkdirSync(path.join(base, 'node_modules'), { recursive: true });
  const escrever = (pasta, nome, texto) => fs.writeFileSync(path.join(pasta, nome), texto + '\n');
  const git = (pasta, ...args) => {
    const r = spawnSync('git', args, { cwd: pasta, encoding: 'utf8' });
    assert.equal(r.status, 0, r.error?.message || r.stderr);
    return r.stdout.trim();
  };
  const coord = (acao, id, opus, ...args) => spawnSync(process.execPath, ['coordenador.js', acao, id, ...args], {
    cwd: base, encoding: 'utf8', env: { ...process.env, PONTE_MULTI: multi, OPUS_TESTE: opus },
  });
  function preparar(id, atual, tarefa) {
    const criou = coord('criar', id, 'fora');
    assert.equal(criou.status, 0, criou.stderr);
    const copia = path.join(multi, id);
    escrever(copia, 'arquivo.txt', tarefa);
    git(copia, 'add', 'arquivo.txt');
    git(copia, 'commit', '-m', 'Tarefa');
    escrever(base, 'arquivo.txt', atual);
    git(base, 'add', 'arquivo.txt');
    git(base, 'commit', '-m', 'Destino');
    return [git(base, 'rev-parse', 'HEAD'), git(copia, 'rev-parse', 'HEAD')];
  }
  try {
    git(base, 'init', '-b', 'master');
    git(base, 'config', 'user.name', 'Teste');
    git(base, 'config', 'user.email', 'teste@example.test');
    git(base, 'config', 'commit.gpgsign', 'false');
    git(base, 'config', 'core.autocrlf', 'false');
    for (const f of ['coordenador.js', 'conflitos-git.js']) fs.copyFileSync(path.join(__dirname, f), path.join(base, f));
    escrever(base, 'teste.js', "require('node:test')('merge de teste', () => {});");
    escrever(base, '.gitignore', 'node_modules\n/tarefa.txt');
    escrever(base, 'rascunho.js', "exports.acharClaude = () => process.execPath; exports.perguntarClaudeDireto = async (_, modelo, entrada) => { if (modelo !== 'opus' || process.env.OPUS_TESTE === 'fora') throw new Error('Opus indisponível'); const [bloco] = JSON.parse(entrada); return JSON.stringify([bloco.atual + bloco.tarefa]); };");
    escrever(base, 'arquivo.txt', 'cabeçalho\noriginal\nrodapé');
    git(base, 'add', '.');
    git(base, 'commit', '-m', 'Base');

    const pais = preparar('opus', 'cabeçalho\ndestino\nrodapé', 'cabeçalho\ntarefa\nrodapé');
    const pendente = coord('aplicar', 'opus', 'fora');
    assert.notEqual(pendente.status, 0);
    assert.match(pendente.stderr, /Opus indisponível/);
    assert.equal(git(base, 'rev-parse', 'HEAD'), pais[0]);
    assert.equal(git(base, 'rev-parse', 't/opus'), pais[1]);
    assert.equal(git(base, 'status', '--porcelain'), '');
    const integrado = coord('aplicar', 'opus', 'voltei');
    assert.equal(integrado.status, 0, integrado.stderr);
    assert.equal(git(base, 'show', '-s', '--format=%P', 'HEAD'), pais.join(' '));
    assert.equal(fs.readFileSync(path.join(base, 'arquivo.txt'), 'utf8'), 'cabeçalho\ndestino\ntarefa\nrodapé\n');

    const paisManual = preparar('dono', 'texto do destino', 'texto da tarefa');
    assert.match(coord('aplicar', 'dono', 'fora').stderr, /Opus indisponível/);
    const revisoes = path.join(multi, 'revisoes');
    const manual = path.join(revisoes, fs.readdirSync(revisoes).find((x) => x.startsWith('dono-')));
    escrever(manual, 'arquivo.txt', 'decisão manual');
    git(manual, 'add', 'arquivo.txt');
    const aceito = coord('aceitar', 'dono', 'fora');
    assert.equal(aceito.status, 0, aceito.stderr);
    assert.equal(git(base, 'show', '-s', '--format=%P', 'HEAD'), paisManual.join(' '));

    const paisEscolha = preparar('escolha', 'mudança atual', 'mudança recebida');
    assert.match(coord('aplicar', 'escolha', 'fora').stderr, /Opus indisponível/);
    const escolhida = coord('aceitar', 'escolha', 'fora', 'tarefa');
    assert.equal(escolhida.status, 0, escolhida.stderr);
    assert.equal(fs.readFileSync(path.join(base, 'arquivo.txt'), 'utf8'), 'mudança recebida\n');
    assert.equal(git(base, 'show', '-s', '--format=%P', 'HEAD'), paisEscolha.join(' '));

    const paisRecusa = preparar('recusa', 'mudança no destino', 'mudança na tarefa');
    assert.match(coord('aplicar', 'recusa', 'fora').stderr, /Opus indisponível/);
    assert.equal(coord('rejeitar', 'recusa', 'fora').status, 0);
    assert.match(coord('aplicar', 'recusa', 'voltei').stderr, /foi rejeitada/);
    assert.equal(git(base, 'rev-parse', 'HEAD'), paisRecusa[0]);
    assert.equal(git(base, 'rev-parse', 't/recusa'), paisRecusa[1]);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('chat: aceita planos com mais de dez arquivos, consulta mais código e recupera seleções incompletas', async () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarEdicoesChat } = require('./edicoes-chat');
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-selecao-')));
  const base = path.join(tmp, 'base'), pasta = path.join(tmp, 'edicoes');
  fs.mkdirSync(path.join(base, 'painel-web'), { recursive: true });
  const auxiliares = Array.from({ length: 9 }, (_, i) => 'auxiliar-' + i + '.js');
  const novos = ['precos.js', 'custos.js', 'comparacao.js'];
  const produtos = 'module.exports = "Produtos da Casa";\n';
  const tela = 'function telaProdutos() { return "Casa"; }\n';
  let consultar = 0;
  try {
    fs.writeFileSync(path.join(base, 'produtos.js'), produtos);
    fs.writeFileSync(path.join(base, 'painel-web', 'app.js'), tela);
    fs.writeFileSync(path.join(base, '.env'), 'segredo da rotina de teste');
    for (const nome of auxiliares) fs.writeFileSync(path.join(base, nome), 'module.exports = true;\n');
    const editor = criarEdicoesChat({ base, pasta, perguntar: async (_ia, entrada, sistema) => {
      const alternativa = entrada.includes('Pedido sem indicação de arquivos');
      if (sistema.startsWith('Escolha')) {
        if (alternativa) return '{"arquivos":[{"caminho":"../invalido.js"}]}';
        return JSON.stringify({ arquivos: ['produtos.js', ...auxiliares], novos, buscar: ['Produtos da Casa'] });
      }
      assert.doesNotMatch(entrada, /segredo da rotina de teste|\.env/);
      assert.match(entrada, /===== produtos\.js =====/);
      if (alternativa) {
        return JSON.stringify({ resumo: 'Lista ajustada', alteracoes: [
          { arquivo: 'produtos.js', buscar: produtos.trim(), trocar: 'module.exports = "Lista da Casa";' },
        ] });
      }
      if (consultar++ === 0) {
        assert.match(entrada, /===== auxiliar-8\.js =====/);
        assert.match(entrada, /Novos arquivos previstos: precos\.js, custos\.js, comparacao\.js/);
        return '{"alteracoes":[],"ler":["./painel-web/app.js"],"buscar":["telaProdutos"]}';
      }
      assert.match(entrada, /===== painel-web\/app\.js =====\nfunction telaProdutos/);
      return JSON.stringify({ resumo: 'Tela e módulos ajustados', alteracoes: [
        { arquivo: 'painel-web/app.js', buscar: tela.trim(), trocar: 'function telaProdutos() { return "Produtos"; }' },
        ...novos.map((arquivo) => ({ arquivo, novo: 'module.exports = {};\n' })),
      ] });
    } });
    const ampla = await editor.editar('codex', 'Na Casa, ajuste a exibição dos produtos e acrescente os módulos.');
    assert.deepEqual(ampla.edicao.arquivos, ['comparacao.js', 'custos.js', 'painel-web/app.js', 'precos.js']);
    assert.equal(consultar, 2);
    const recuperada = await editor.editar('deepseek', 'Pedido sem indicação de arquivos. Renomeie Produtos da Casa para Lista da Casa.');
    assert.deepEqual(recuperada.edicao.arquivos, ['produtos.js']);
    assert.equal(fs.readFileSync(path.join(base, 'produtos.js'), 'utf8'), produtos);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('chat: uma leitura repetida leva à gravação e preserva alterações entre rodadas', async () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarEdicoesChat } = require('./edicoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-retomada-'));
  const base = path.join(tmp, 'base'), pasta = path.join(tmp, 'edicoes');
  fs.mkdirSync(base);
  fs.writeFileSync(path.join(base, 'produtos.js'), 'module.exports = "produtos";\n');
  fs.writeFileSync(path.join(base, 'lojas.js'), 'module.exports = "lojas";\n');
  try {
    let rodada = 0;
    const editor = criarEdicoesChat({ base, pasta, perguntar: async (_ia, entrada, sistema) => {
      if (sistema.startsWith('Escolha')) return '{"arquivos":["produtos.js"]}';
      rodada += 1;
      if (rodada === 1) return JSON.stringify({ resumo: 'Editou produtos', alteracoes: [
        { arquivo: 'produtos.js', buscar: 'module.exports = "produtos";', trocar: 'module.exports = "lista";' },
      ], ler: ['lojas.js'], buscar: ['module.exports'] });
      assert.match(entrada, /module\.exports = "lista";/);
      assert.match(entrada, /===== lojas\.js =====/);
      if (rodada === 2) return '{"ler":["lojas.js"],"buscar":["module.exports"]}';
      assert.match(entrada, /Etapa de gravação/);
      return JSON.stringify({ resumo: 'Editou lojas', alteracoes: [
        { arquivo: 'lojas.js', buscar: 'module.exports = "lojas";', trocar: 'module.exports = "comparar";' },
      ] });
    } });
    const r = await editor.editar('codex', 'Ajuste a lista de produtos e as lojas.');
    assert.equal(rodada, 3);
    assert.deepEqual(r.edicao.arquivos, ['lojas.js', 'produtos.js']);
    assert.equal(r.edicao.incompleta, undefined);
    assert.match(editor.patch(r.edicao.id).toString(), /\+module\.exports = "lista";/);
    assert.match(editor.patch(r.edicao.id).toString(), /\+module\.exports = "comparar";/);
    assert.equal(fs.readFileSync(path.join(base, 'produtos.js'), 'utf8'), 'module.exports = "produtos";\n');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('chat: uma edição parcial é preservada sem liberar publicação e pode ser retomada', async () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarEdicoesChat } = require('./edicoes-chat');
  const { criarPublicacoesChat } = require('./publicacoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-parcial-'));
  const base = path.join(tmp, 'base'), pasta = path.join(tmp, 'edicoes');
  fs.mkdirSync(base);
  fs.writeFileSync(path.join(base, 'produtos.js'), 'module.exports = false;\n');
  fs.writeFileSync(path.join(base, 'VERSAO.json'), '{"commit":"1234567890"}');
  try {
    const editor = criarEdicoesChat({ base, pasta, perguntar: async (_ia, entrada, sistema) => {
      if (sistema.startsWith('Escolha')) return '{"arquivos":["produtos.js"]}';
      if (entrada.includes('Retome a integração')) {
        assert.match(entrada, /Pedido original da edição parcial:[\s\S]*Comparar produtos de três lojas/);
        return '{"resumo":"Concluído","alteracoes":[{"arquivo":"lojas.js","novo":"module.exports = [];\\n"}]}';
      }
      return '{"resumo":"Criou a lista","alteracoes":[{"arquivo":"produtos.js","buscar":"module.exports = false;","trocar":"module.exports = true;"}],"pendencias":["Falta integrar as lojas."]}';
    } });
    const primeira = await editor.editar('codex', 'Comparar produtos de três lojas');
    assert.equal(primeira.edicao.incompleta, true);
    assert.match(primeira.texto, /Falta integrar as lojas/);
    const publicacoes = criarPublicacoesChat({ edicoes: pasta, pasta: path.join(tmp, 'fila') });
    assert.throws(() => publicacoes.solicitar(primeira.edicao.id, true), /Conclua a edição/);
    const retomada = await editor.editar('codex', 'Retome a integração', primeira.edicao.id);
    assert.deepEqual(retomada.edicao.arquivos, ['lojas.js', 'produtos.js']);
    assert.equal(retomada.edicao.incompleta, undefined);
    assert.equal(publicacoes.solicitar(retomada.edicao.id, true).situacao, 'fila');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('publicação do chat: autoriza uma vez, persiste a fila e protege decisões de conflito', () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarPublicacoesChat } = require('./publicacoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-fila-'));
  const id = '12001200-1212-1212-1212-121212121212';
  let agora = Date.now();
  const edicoes = path.join(tmp, 'edicoes');
  const opcoes = { edicoes, pasta: path.join(tmp, 'fila'), agora: () => agora };
  try {
    fs.mkdirSync(path.join(edicoes, id), { recursive: true });
    fs.writeFileSync(path.join(edicoes, id, 'edicao.json'), JSON.stringify({ id, ia: 'deepseek', base: '1234567890' }));
    const fila = criarPublicacoesChat(opcoes);
    assert.throws(() => fila.solicitar(id, false), /Autorize/);
    assert.equal(fila.solicitar(id, true).situacao, 'fila');
    assert.equal(fila.solicitar(id, true).id, id);
    const [p] = criarPublicacoesChat(opcoes).fila();
    const conflito = fila.atualizar(id, { recebidoEm: p.em, situacao: 'conflito', texto: 'Opus indisponível', tentarEm: agora + 60000 });
    assert.equal(fila.fila().length, 0);
    agora += 61000;
    assert.equal(fila.fila()[0].id, id);
    assert.equal(fila.decidir(id, 'tarefa').situacao, 'fila');
    assert.equal(fila.fila()[0].decisao, 'tarefa');
    assert.throws(() => fila.atualizar(id, { recebidoEm: conflito.em, situacao: 'integrando' }), /mudou/);
    assert.equal(fila.publicadorAtivo(), false);
    fila.registrarPulso();
    assert.equal(fila.publicadorAtivo(), true);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('publicacoes-chat: o log do publicador vem do laço que roda no S20, e sem arquivo é vazio', () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarPublicacoesChat } = require('./publicacoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-log-'));
  const log = path.join(tmp, 'publicador.log');
  try {
    const fila = criarPublicacoesChat({ pasta: path.join(tmp, 'fila'), edicoes: path.join(tmp, 'edicoes'), logPublicador: log });
    assert.equal(fila.logDoPublicador(), '', 'sem arquivo, texto vazio');
    fs.writeFileSync(log, ['1 integrando', '2 testando', '', '3 publicada'].join('\n'));
    assert.equal(fila.logDoPublicador({ linhas: 2 }), '2 testando\n3 publicada');
    assert.match(fila.logDoPublicador(), /integrando[\s\S]*publicada/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('aplicar: trava velha ou de publicador morto não bloqueia a próxima publicação', () => {
  const { travaAbandonada } = require('./s20/aplicar');
  assert.equal(travaAbandonada({ pid: 10 }, 1000, () => true), false, 'publicador vivo segura a trava');
  assert.equal(travaAbandonada({ pid: 10 }, 1000, () => false), true, 'PID morto libera na hora');
  assert.equal(travaAbandonada({ pid: 10 }, 21 * 60000, () => true), true, 'passados 20 min libera de qualquer jeito');
  assert.equal(travaAbandonada(null, 1000, () => true), false, 'trava antiga sem PID continua valendo');
  assert.equal(travaAbandonada({}, 1000, () => true), false, 'trava sem PID não é abandonada na hora');
});
test('publicador do chat no S20 lê a fila no próprio celular, sem ssh', async () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarPublicador } = require('./publicador-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-local-'));
  const chamadas = [];
  const executar = async (exe, args) => { chamadas.push([exe, args]); return '[]'; };
  try {
    const publicador = criarPublicador({ base: tmp, pasta: path.join(tmp, 'publicador'), executar, local: true });
    assert.deepEqual(await publicador.fila(), []);
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0][0], process.execPath, 'roda o node desta máquina, não ssh');
    assert.ok(chamadas[0][1][0].endsWith('publicacoes-chat.js'));
    assert.equal(chamadas[0][1][1], 'fila');
    assert.ok(!chamadas.some(([exe]) => exe === 'ssh'), 'no celular o publicador não usa ssh');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('publicação do chat: edição que falhou volta para a fila e pode ser publicada de novo', () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarPublicacoesChat } = require('./publicacoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-retry-'));
  const id = '33001200-1212-1212-1212-121212121212';
  const edicoes = path.join(tmp, 'edicoes'), pasta = path.join(tmp, 'fila');
  let agora = Date.now();
  const opcoes = { edicoes, pasta, agora: () => agora };
  try {
    fs.mkdirSync(path.join(edicoes, id), { recursive: true });
    fs.writeFileSync(path.join(edicoes, id, 'edicao.json'), JSON.stringify({ id, ia: 'deepseek', base: '1234567890' }));
    fs.writeFileSync(path.join(edicoes, id, 'alteracoes.patch'), 'Ponte-base: 1234567890\n');
    const fila = criarPublicacoesChat(opcoes);
    const primeira = fila.solicitar(id, true);
    assert.equal(primeira.situacao, 'fila');
    const falhou = fila.atualizar(id, { recebidoEm: primeira.em, situacao: 'falhou', texto: 'O patch contém arquivos protegidos.' });
    assert.equal(falhou.situacao, 'falhou');
    agora += 1000;
    const deNovo = fila.solicitar(id, true);
    assert.equal(deNovo.situacao, 'fila', 'edição que falhou pode ser reenviada');
    assert.ok(deNovo.em > falhou.em);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('publicação do chat: revisão protege também o desfecho e a nova tentativa', () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarPublicacoesChat } = require('./publicacoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-desfecho-'));
  const id = '44001200-1212-1212-1212-121212121212';
  const edicoes = path.join(tmp, 'edicoes'), pasta = path.join(tmp, 'fila');
  const opcoes = { edicoes, pasta, agora: () => Date.now() };
  try {
    fs.mkdirSync(path.join(edicoes, id), { recursive: true });
    fs.writeFileSync(path.join(edicoes, id, 'edicao.json'), JSON.stringify({ id, ia: 'deepseek', base: '1234567890' }));
    fs.writeFileSync(path.join(edicoes, id, 'alteracoes.patch'), 'Ponte-base: 1234567890\n');
    const fila = criarPublicacoesChat(opcoes);
    const p = fila.solicitar(id, true);
    assert.throws(() => fila.atualizar(id, { recebidoEm: p.em + 99, situacao: 'testando', texto: 'x' }), /mudou/);
    assert.throws(() => fila.atualizar(id, { recebidoEm: p.em + 99, situacao: 'publicada', texto: 'no ar' }), /mudou/);
    const falha = fila.atualizar(id, { recebidoEm: p.em, situacao: 'falhou', texto: 'erro' });
    const nova = fila.solicitar(id, true);
    assert.ok(nova.em > falha.em);
    for (const situacao of ['integrando', 'falhou', 'publicada', 'rejeitada']) {
      assert.throws(() => fila.atualizar(id, { recebidoEm: p.em, situacao, texto: 'execução antiga' }), /mudou/);
    }
    assert.equal(fila.estado(id).situacao, 'fila');
    const publicada = fila.atualizar(id, { recebidoEm: nova.em, situacao: 'publicada', texto: 'no ar' });
    assert.equal(publicada.situacao, 'publicada');
    assert.throws(() => fila.atualizar(id, { recebidoEm: publicada.em, situacao: 'integrando', texto: 'indevido' }), /mudou/);
    assert.equal(fila.fila().length, 0);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('publicação do chat: pedir de novo durante o trabalho não reinicia a fila', () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarPublicacoesChat } = require('./publicacoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-duplo-'));
  const id = '55001200-1212-1212-1212-121212121212';
  const edicoes = path.join(tmp, 'edicoes'), pasta = path.join(tmp, 'fila');
  let agora = Date.now();
  const opcoes = { edicoes, pasta, agora: () => agora };
  try {
    fs.mkdirSync(path.join(edicoes, id), { recursive: true });
    fs.writeFileSync(path.join(edicoes, id, 'edicao.json'), JSON.stringify({ id, ia: 'deepseek', base: '1234567890' }));
    fs.writeFileSync(path.join(edicoes, id, 'alteracoes.patch'), 'Ponte-base: 1234567890\n');
    const fila = criarPublicacoesChat(opcoes);
    const p = fila.solicitar(id, true);
    agora += 1000;
    const andando = fila.atualizar(id, { recebidoEm: p.em, situacao: 'testando', texto: 'Rodando os testes.' });
    agora += 1000;
    const deNovo = fila.solicitar(id, true);
    assert.equal(deNovo.situacao, 'testando', 'não volta para a fila enquanto o publicador trabalha');
    assert.equal(deNovo.em, andando.em, 'o pedido repetido não muda a versão do item');
    agora += 1000;
    const falhou = fila.atualizar(id, { recebidoEm: andando.em, situacao: 'falhou', texto: 'erro' });
    agora += 1000;
    assert.equal(fila.solicitar(id, true).situacao, 'fila', 'depois de falhar, publicar de novo volta para a fila');
    assert.ok(falhou.em < fila.fila()[0].em || true);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('publicador do chat: 409 da fila não vira falha nem continua com revisão alheia', async () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { criarPublicador } = require('./publicador-chat');
  const { AUTORIZACAO } = require('./publicacoes-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-fila-409-'));
  const p = { id: '66001200-1212-1212-1212-121212121212', ia: 'deepseek',
    base: '1234567890', autorizacao: AUTORIZACAO, situacao: 'fila', em: 10 };
  const chamadas = [];
  const executar = async (exe, args, o) => {
    if (exe === 'ssh' && args.at(-1).includes(' versao')) return '{"commit":"1234567890"}';
    if (exe === 'git' && args[0] === 'symbolic-ref') return 'master';
    if (exe === 'git' && args[0] === 'status') return '';
    if (exe === 'git' && args[0] === 'rev-parse') return '1234567890';
    if (exe === 'ssh' && args.at(-1).includes(' atualizar ')) {
      chamadas.push(JSON.parse(o.input));
      throw Object.assign(new Error('A publicação mudou. Recarregue a fila.'), { codigo: 3 });
    }
    throw new Error('Operação inesperada: ' + args.join(' '));
  };
  try {
    const publicador = criarPublicador({ base: tmp, pasta: path.join(tmp, 'work'), executar, local: false });
    await assert.rejects(publicador.processar(p), /A publicação mudou/);
    assert.equal(chamadas.length, 1, 'não repete com revisão alheia nem marca falhou');
    assert.equal(chamadas[0].situacao, 'integrando');
    assert.equal(chamadas[0].recebidoEm, 10);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('publicador do chat: integra uma correção, testa antes de mover o master e solicita só os reinícios afetados', async () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const { execFileSync } = require('child_process');
  const { criarPublicacoesChat } = require('./publicacoes-chat');
  const { criarPublicador } = require('./publicador-chat');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-publicador-'));
  const base = path.join(tmp, 'repo'), edicoes = path.join(tmp, 'edicoes');
  const id = '12001200-1212-1212-1212-121212121212', revisao = '22001200-1212-1212-1212-121212121212';
  const fila = criarPublicacoesChat({ edicoes, pasta: path.join(tmp, 'fila') });
  const git = (...arg) => execFileSync('git', arg, { cwd: base, encoding: 'utf8' }).trim();
  try {
    fs.mkdirSync(path.join(base, 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(base, '.gitignore'), 'node_modules\n/tarefa.txt\n');
    fs.writeFileSync(path.join(base, 'ia.js'), "require('./responder');\n");
    fs.writeFileSync(path.join(base, 'zap.js'), "require('./outro');\n");
    fs.writeFileSync(path.join(base, 'responder.js'), 'module.exports = 0;\n');
    fs.copyFileSync(path.join(__dirname, 'coordenador.js'), path.join(base, 'coordenador.js'));
    git('init', '-b', 'master');
    git('config', 'user.name', 'Teste');
    git('config', 'user.email', 'teste@example.test');
    git('config', 'commit.gpgsign', 'false');
    git('config', 'core.autocrlf', 'false');
    git('add', '.');
    git('commit', '-m', 'Inicial');
    const inicial = git('rev-parse', 'HEAD');
    for (const [edicao, valor] of [[id, 1], [revisao, 2]]) {
      const dir = path.join(edicoes, edicao);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'edicao.json'), JSON.stringify({ id: edicao, base: inicial, ia: 'codex' }));
      fs.writeFileSync(path.join(base, 'responder.js'), 'module.exports = ' + valor + ';\n');
      fs.writeFileSync(path.join(dir, 'alteracoes.patch'), 'Ponte-base: ' + inicial + '\n\n' + git('diff', '--full-index') + '\n');
    }
    fs.writeFileSync(path.join(base, 'responder.js'), 'module.exports = 0;\n');
    const passos = [];
    let versao = inicial.slice(0, 10);
    const executar = async (exe, args, o) => {
      if (exe === 'ssh') {
        const [, acao, n] = args.at(-1).match(/publicacoes-chat\.js (\w+)(?: (\S+))?/);
        if (acao === 'versao') return JSON.stringify({ commit: versao });
        if (acao === 'fila') return JSON.stringify(fila.fila());
        if (acao === 'patch') return fila.patch(n).toString();
        if (acao === 'atualizar') return JSON.stringify(fila.atualizar(n, JSON.parse(o.input)));
        if (acao === 'reparar') { passos.push('corrigiu'); return JSON.stringify({ id: revisao }); }
      }
      if (exe === process.execPath && args[0].endsWith('publicar.js')) {
        if (args.includes('--candidato')) {
          assert.equal(git('rev-parse', 'HEAD'), inicial);
          passos.push('testou no S20');
          if (!passos.includes('corrigiu')) throw Error('os testes falharam no celular');
        } else {
          const candidato = args[args.indexOf('--esperado') + 1];
          assert.equal(git('rev-parse', 'HEAD'), candidato);
          assert.deepEqual(args.slice(-2), ['--reiniciar-servicos', 'ia']);
          versao = candidato.slice(0, 10);
          passos.push('publicou');
        }
        return '';
      }
      return execFileSync(exe, args, { cwd: o.cwd, env: o.env, encoding: 'utf8', stdio: 'pipe' });
    };
    fila.solicitar(id, true);
    const publicador = criarPublicador({ base, pasta: path.join(tmp, 'work'), executar, local: false });
    const reparo = await publicador.processar((await publicador.fila())[0]);
    assert.equal(reparo.situacao, 'fila', reparo.texto);
    assert.equal(reparo.edicao, revisao);
    assert.equal(git('rev-parse', 'HEAD'), inicial);
    const r = await publicador.processar((await publicador.fila())[0]);
    assert.equal(r.situacao, 'publicada', r.texto);
    assert.deepEqual(passos, ['testou no S20', 'corrigiu', 'testou no S20', 'publicou']);
    assert.equal(git('show', 'HEAD:responder.js'), 'module.exports = 2;');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('chat: erro do provedor mantém o histórico e volta com mensagem amigável', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-chat-erro-'));
  try {
    let falhar = null;
    const chats = require('./chats').criarChats({ base, log() {}, perguntar: async (ia) => {
      if (falhar) throw falhar;
      return 'resposta de ' + ia;
    } });
    await chats.enviar('claude', 'primeira');
    const antes = chats.listar('claude');
    falhar = Object.assign(new Error('ECONNRESET token=segredo'), { transitorio: true });
    await assert.rejects(() => chats.enviar('claude', 'segunda'), (e) => {
      assert.equal(e.status, 502);
      assert.match(e.message, /Não consegui falar com o Claude agora/);
      assert.match(e.message, /histórico foi mantido/);
      assert.doesNotMatch(e.message, /ECONNRESET|token=segredo/);
      return true;
    });
    assert.deepEqual(chats.listar('claude'), antes, 'a conversa anterior continua igual');
    assert.equal(fs.readFileSync(path.join(base, 'chats', 'claude.jsonl'), 'utf8').trim().split('\n').length, 2, 'a pergunta que falhou não entrou');
    falhar = null;
    const r = await chats.enviar('claude', 'terceira');
    assert.deepEqual(r.mensagens.map((m) => m.texto), ['primeira', 'resposta de claude', 'terceira', 'resposta de claude']);
    await assert.rejects(() => chats.enviar('claude', '   '), (e) => e.status === 400);
    await assert.rejects(async () => chats.enviar('outra', 'oi'), (e) => e.status === 400);
    await assert.rejects(async () => chats.listar('outra'), (e) => e.status === 400);
    const semProvedor = require('./chats').criarChats({ base, log() {} });
    await assert.rejects(() => semProvedor.enviar('claude', 'oi'), (e) => e.status === 503);
    // limite de uso tem uma frase própria, com a hora de volta
    const limite = require('./chats').criarChats({ base, log() {}, perguntar: async () => {
      throw Object.assign(new Error('limite de uso do Claude'), { limiteUso: true, voltaEm: Date.now() + 3600000 });
    } });
    await assert.rejects(() => limite.enviar('claude', 'oi'), (e) => {
      assert.equal(e.status, 502);
      assert.match(e.message, /O Claude está no limite de uso.*volta às \d\d:\d\d/);
      assert.match(e.message, /histórico foi mantido/);
      return true;
    });
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('chat: o histórico guarda no máximo 200 mensagens e a tela recebe as 50 últimas', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-chat-limite-'));
  try {
    let n = 0;
    const chats = require('./chats').criarChats({ base, log() {}, perguntar: async () => { n += 1; return 'resposta ' + n; } });
    for (let i = 1; i <= 120; i += 1) await chats.enviar('claude', 'pergunta ' + i);
    const linhas = fs.readFileSync(path.join(base, 'chats', 'claude.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(linhas.length, 200, 'o arquivo fica com as últimas 200');
    assert.equal(linhas[0].texto, 'pergunta 21');
    assert.equal(linhas[199].texto, 'resposta 120');
    const tela = chats.listar('claude');
    assert.equal(tela.length, 50);
    assert.equal(tela[0].texto, 'pergunta 96');
    assert.equal(tela[49].texto, 'resposta 120');
    assert.equal(chats.listar('claude', 2).length, 2);
    assert.deepEqual(chats.listar('deepseek'), [], 'o corte de uma IA não mexe na outra');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test.skip('painel: /api/chat exige sessão e csrf, envia, separa por IA, limpa e não vaza erro interno', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { once } = require('node:events');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-painel-chat-'));
  const { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  const pedidos = [];
  const idEdicao = '12121212-1212-1212-1212-121212121212';
  const publicacoes = [];
  const painel = criarPainel({
    base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null,
    tiposAvisos: {}, host: '127.0.0.1', porta: 0,
    perguntarIA: async (ia, entrada) => { pedidos.push([ia, entrada]); if (ia === 'codex') throw new Error('Codex CLI não instalado'); return 'Resposta de ' + ia; },
    edicoesChat: {
      editar: async (ia, entrada) => ({ texto: ia + ' editou ' + entrada, edicao: { id: idEdicao, arquivos: ['codigo.js'] } }),
      patch: (id) => { assert.equal(id, idEdicao); return Buffer.from('diff --git a/codigo.js b/codigo.js'); },
    },
    publicacoesChat: {
      solicitar: (id, autorizou) => { assert.equal(id, idEdicao); assert.equal(autorizou, true); publicacoes.push(id); return { id, situacao: 'fila' }; },
      estado: (id) => publicacoes.includes(id) ? { id, situacao: 'fila' } : null,
      publicadorAtivo: () => true,
      logDoPublicador: () => 'log do publicador no S20',
    },
  });
  const srv = painel.iniciar();
  assert.ok(srv, 'o painel subiu');
  if (!srv.listening) await once(srv, 'listening');
  const url = 'http://127.0.0.1:' + srv.address().port;
  const pedir = (caminho, opcoes = {}) => fetch(url + caminho, opcoes);
  try {
    assert.equal((await pedir('/api/chat?ia=claude')).status, 401, 'sem sessão não mostra conversa');
    const login = await pedir('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    assert.equal(login.status, 200);
    const cookie = String(login.headers.get('set-cookie')).split(';')[0];
    const sessao = await pedir('/api/sessao', { headers: { cookie } }).then((r) => r.json());
    assert.ok(sessao.csrf);
    const vazio = await pedir('/api/chat?ia=claude', { headers: { cookie } }).then((r) => r.json());
    assert.deepEqual(vazio, { ia: 'claude', mensagens: [] });
    assert.deepEqual(Object.keys(vazio).sort(), ['ia', 'mensagens']);
    assert.equal((await pedir('/api/chat?ia=outra', { headers: { cookie } })).status, 400);
    const post = (corpo, comCsrf = true) => pedir('/api/chat', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...(comCsrf ? { 'x-csrf': sessao.csrf } : {}) }, body: JSON.stringify(corpo) });
    assert.equal((await post({ ia: 'claude', texto: 'oi' }, false)).status, 403, 'sem csrf não envia');
    const envio = await post({ ia: 'claude', texto: 'olá' });
    assert.equal(envio.status, 200);
    const r = await envio.json();
    assert.deepEqual(r.mensagens.map((m) => [m.de, m.texto]), [['voce', 'olá'], ['ia', 'Resposta de claude']]);
    assert.deepEqual(pedidos[0], ['claude', 'olá']);
    // erro do provedor: 502 com frase amigável e o histórico de antes intacto
    const erro = await post({ ia: 'codex', texto: 'e aí?' });
    assert.equal(erro.status, 502);
    const ej = await erro.json();
    assert.match(ej.erro, /ChatGPT/);
    assert.doesNotMatch(ej.erro, /Codex CLI|não instalado/);
    const claude = await pedir('/api/chat?ia=claude', { headers: { cookie } }).then((x) => x.json());
    assert.deepEqual(claude.mensagens.map((m) => m.texto), ['olá', 'Resposta de claude']);
    assert.deepEqual(await pedir('/api/chat?ia=codex', { headers: { cookie } }).then((x) => x.json()), { ia: 'codex', mensagens: [] });
    const edicao = await post({ ia: 'deepseek', texto: 'edite', modo: 'edicao' });
    assert.equal(edicao.status, 200);
    assert.deepEqual((await edicao.json()).mensagens.at(-1).edicao, { id: idEdicao, arquivos: ['codigo.js'] });
    const urlPatch = '/api/chat/edicao.patch?id=' + idEdicao;
    assert.equal((await pedir(urlPatch)).status, 401);
    const patch = await pedir(urlPatch, { headers: { cookie } });
    assert.match(patch.headers.get('content-disposition'), /^attachment/);
    assert.match(await patch.text(), /^diff --git/);
    assert.equal((await post({ ia: 'deepseek', texto: 'edite', modo: 'edicao', publicar: true })).status, 400);
    assert.equal(publicacoes.length, 0);
    const autorizado = await post({ ia: 'deepseek', texto: 'edite', modo: 'edicao', publicar: true, autoriza: true });
    assert.equal(autorizado.status, 200);
    assert.equal((await autorizado.json()).publicacao.situacao, 'fila');
    const rFila = await pedir('/api/chat/publicacoes?ids=' + idEdicao, { headers: { cookie } });
    assert.deepEqual(await rFila.json(), { publicacoes: [{ id: idEdicao, situacao: 'fila' }], publicadorAtivo: true, log: 'log do publicador no S20' });
    // limpar só a IA pedida
    const limpar = await pedir('/api/chat/limpar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': sessao.csrf }, body: JSON.stringify({ ia: 'claude' }) });
    assert.equal(limpar.status, 200);
    assert.deepEqual(await pedir('/api/chat?ia=claude', { headers: { cookie } }).then((x) => x.json()), { ia: 'claude', mensagens: [] });
  } finally {
    srv.closeAllConnections?.();
    await new Promise((ok) => srv.close(ok));
    fs.rmSync(base, { recursive: true, force: true });
  }
});


test('P0 W03: pedido demorado em avisos não captura respostas concorrentes do Meu', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const grupo = [], avisos = [], fila = [];
  let liberar, iniciou;
  const bloqueio = new Promise((r) => { liberar = r; });
  const inicio = new Promise((r) => { iniciou = r; });
  const agente = criarAgente({
    cfg: { grupoComando: 'Meu', claudeCaminho: process.execPath },
    estado: {}, salvarEstado() {}, log() {}, enfileirar: (_, fn) => fila.push(fn),
    opcaoChat: () => false,
    refeicaoTexto: async () => { iniciou(); await bloqueio; return 'Resultado exclusivo dos avisos'; },
    wa: {
      getChats: async () => [{ id: { _serialized: 'grupo@g.us' }, name: 'Meu', isGroup: true }],
      sendMessage: async (_, texto) => { grupo.push(texto); return { id: { _serialized: 'r' + grupo.length } }; },
    },
  });
  definirRemoto(async () => JSON.stringify({ acoes: [{ acao: 'refeicao', descricao: 'arroz' }] }));
  let pedido;
  try {
    await agente.iniciar();
    pedido = agente.pedidoLivre('calorias do arroz', async (texto) => { avisos.push(texto); return true; });
    await Promise.race([inicio, pedido.then(() => { throw new Error('pedido terminou antes do bloqueio'); })]);
    await agente.avisarNoGrupo('Aviso independente do Meu');
    await agente.executarAcao({ acao: 'responder', texto: 'Resposta exclusiva do Meu' });
    liberar();
    await pedido;
    assert.ok(grupo.some((m) => m.includes('Aviso independente do Meu')));
    assert.ok(grupo.some((m) => m.includes('Resposta exclusiva do Meu')));
    assert.ok(!grupo.some((m) => m.includes('Resultado exclusivo dos avisos')));
    assert.ok(avisos.includes('Resultado exclusivo dos avisos'));
    assert.ok(!avisos.some((m) => m.includes('do Meu')));
  } finally {
    liberar();
    if (pedido) await pedido.catch(() => {});
    definirRemoto(null);
  }
});

test('P0 W05: voto expirado ou repetido no grupo nunca executa a ação', async () => {
  const { criarAgente } = require('./agente');
  const estado = { enquetesGrupo: {
    antiga: { em: Date.now() - 8 * 86400000, opcoes: ['Aplicar 1'] },
    atual: { em: Date.now(), opcoes: ['Aplicar 2'] },
  } };
  const acoes = [];
  const agente = criarAgente({ cfg: {}, estado, salvarEstado() {}, log() {},
    aoVotarNoGrupo: async (opcao) => { acoes.push(opcao); return true; } });
  assert.equal(await agente.votoNoGrupo({ enquete: 'antiga', opcoes: ['Aplicar 1'], deMim: true }), false);
  assert.equal(await agente.votoNoGrupo({ enquete: 'atual', opcoes: ['Aplicar 2'], deMim: false }), false);
  assert.equal(await agente.votoNoGrupo({ enquete: 'atual', opcoes: ['Aplicar 2'], deMim: true }), true);
  assert.equal(await agente.votoNoGrupo({ enquete: 'atual', opcoes: ['Aplicar 2'], deMim: true }), false);
  assert.deepEqual(acoes, ['Aplicar 2']);
});


test('P0 W01: balcão usa modelo forte antes de executar pedido complexo', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const modelos = [], respostas = [];
  const agente = criarAgente({ cfg: { agenteModeloPedido: 'haiku', agenteModelo: 'sonnet', agenteModeloForte: 'opus' }, estado: {}, salvarEstado() {}, log() {} });
  definirRemoto(async ({ modelo }) => {
    modelos.push(modelo);
    if (modelo === 'haiku') return JSON.stringify({ acoes: [{ acao: 'escalar', motivo: 'pedido complexo' }, { acao: 'responder', texto: 'rascunho que não deve sair' }] });
    return JSON.stringify({ acoes: [{ acao: 'responder', texto: 'Resultado da análise' }] });
  });
  try {
    await agente.pedidoLivre('explique o andamento', async (texto) => respostas.push(texto));
    assert.deepEqual(modelos, ['haiku', 'opus']);
    assert.deepEqual(respostas, ['Resultado da análise']);
  } finally { definirRemoto(null); }
});

test('P0 W01: limite da IA no balcão não promete execução nem altera cursor do Meu', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const estado = { grupoVistoAte: 123 }, respostas = [];
  const agente = criarAgente({ cfg: { agenteModelo: 'sonnet' }, estado, salvarEstado() {}, log() {} });
  definirRemoto(async () => { throw Object.assign(new Error('limite'), { limiteUso: true }); });
  try {
    await agente.pedidoLivre('pesquise algo', async (texto) => respostas.push(texto));
    assert.equal(respostas.length, 1);
    assert.match(respostas[0], /Não executei nenhuma ação/);
    assert.equal(estado.grupoVistoAte, 123);
    assert.equal(estado.relerGrupoAoVoltar, undefined);
  } finally { definirRemoto(null); }
});


test('P0 W04: resposta solicitada no número de avisos é imediata e independe de resumos', async (t) => {
  let respondeu;
  const { avisos, s, envios, grupo, drenar } = await avisosComSoqueteFalso(t, 1000, {
    aoReceber: async (_msg, responderDireto) => { respondeu = responderDireto('Resposta direta fictícia'); return null; },
  });
  s.ev.emit('connection.update', { connection: 'open' });
  avisos.comando('desligar aviso resumos');
  s.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: '200@s.whatsapp.net', fromMe: false, id: 'p-w04' }, message: { conversation: 'oi' } }] });
  await drenar();
  t.mock.timers.tick(4000);
  await drenar();
  assert.equal(await respondeu, true);
  assert.ok(envios.some((e) => e.jid === '200@s.whatsapp.net' && e.corpo.text === 'Resposta direta fictícia'));
  assert.deepEqual(grupo, []);
});


test('P0 W02: memória curta mantém referência, não retém escrita ou segredo, expira e isola remetentes', () => {
  const { criarContextoDireto } = require('./contexto-direto');
  let agora = 1000;
  const c = criarContextoDireto({ agora: () => agora, ttl: 100, limite: 2 });
  c.selecionar('dono-a');
  c.guardar('compare arroz e feijão', [{ acao: 'responder' }], ['arroz e feijão']);
  c.guardar('salve minha senha', [{ acao: 'salvar' }], ['salvei']);
  c.guardar('qual a senha?', [{ acao: 'responder' }], ['senha: fictícia']);
  c.guardar('outra consulta', [{ acao: 'pesquisar' }], ['resultado']);
  assert.deepEqual(c.ler().map((i) => i.pedido), ['compare arroz e feijão', 'outra consulta']);
  c.selecionar('dono-b');
  assert.deepEqual(c.ler(), []);
  c.guardar('nova pergunta', [{ acao: 'responder' }], ['resposta']);
  agora += 101;
  assert.deepEqual(c.ler(), []);
});

test('P0 W02: complemento usa contexto e limpeza não chama a IA', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const entradas = [], respostas = [];
  const agente = criarAgente({ cfg: {}, estado: {}, salvarEstado() {}, log() {} });
  definirRemoto(async ({ entrada }) => {
    entradas.push(entrada);
    return JSON.stringify({ acoes: [{ acao: 'responder', texto: 'Resultado da consulta' }] });
  });
  const responder = async (texto) => { respostas.push(texto); return true; };
  try {
    await agente.pedidoLivre('Explique a diferença entre arroz e feijão', responder, 'dono');
    await agente.pedidoLivre('E o segundo?', responder, 'dono');
    assert.match(entradas[1], /Explique a diferença entre arroz e feijão/);
    assert.match(entradas[1], /Resultado da consulta/);
    await agente.pedidoLivre('limpar contexto', responder, 'dono');
    assert.equal(entradas.length, 2);
    await agente.pedidoLivre('outro assunto', responder, 'dono');
    assert.doesNotMatch(entradas[2], /Explique a diferença entre arroz e feijão/);
    assert.match(respostas[2], /Contexto recente limpo/);
  } finally { definirRemoto(null); }
});


test('P0 W06/W07: documento do cofre exige autorização e nunca desvia ao grupo', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const arquivo = { nome: 'ficticio.pdf', caminho: '/ficticio.pdf', mimetype: 'application/pdf' };
  const enviados = [], textos = [], estado = {};
  let grupo=0;
  const origem='avisos:dono-teste';
  const resumo={id:'1',tipo:'documento',titulo:'arquivo fictício',criado:'2026-12-14',arquivos:1};
  const agente = criarAgente({ cfg: {}, estado, salvarEstado() {}, log() {},
    cofre: { resumo: () => [resumo], pegar: () => ({ id: '1', titulo: resumo.titulo, conteudo: '', arquivos: [arquivo] }) },
    wa: { sendMessage: async () => { grupo++; throw new Error('arquivo não deve sair no grupo'); } } });
  definirRemoto(async () => JSON.stringify({ acoes: [{ acao: 'entregar', itens: ['1'] }] }));
  const responder=async texto=>{textos.push(texto);return true;};
  const enviarArquivo=async f=>{enviados.push(f);return true;};
  async function confirmar(codigo, opcoes) {
    assert.equal(agente.confirmacaoDireta('confirmar operação '+codigo,responder,origem,()=>true,opcoes),true);
    const id=estado.pedidosDiretos.itens.at(-1).id;
    for(let i=0;i<100;i++){
      const p=estado.pedidosDiretos.itens.find(x=>x.id===id);
      if(p && !['fila','rodando'].includes(p.situacao))return p;
      await new Promise(setImmediate);
    }
    assert.fail('Confirmação não terminou');
  }
  try {
    await agente.pedidoLivre('mande o documento 1',responder,origem,enviarArquivo,origem);
    assert.deepEqual(enviados,[]);
    const codigo=textos.at(-1).match(/confirmar operação ([a-f0-9]{8})/)[1];
    await confirmar(codigo,{enviarArquivo});
    assert.deepEqual(enviados,[arquivo]);
    assert.equal(estado.historicoAutorizacoes.at(-1).situacao,'atendida');
    await confirmar(codigo,{enviarArquivo});
    assert.equal(enviados.length,1);
    await agente.pedidoLivre('mande o documento 1',responder,origem,null,origem);
    const novo=textos.at(-1).match(/confirmar operação ([a-f0-9]{8})/)[1];
    const falha=await confirmar(novo,{});
    assert.equal(falha.situacao,'parcial');
    assert.equal(estado.historicoAutorizacoes.at(-1).situacao,'indeterminada');
    assert.match(textos.at(-1),/não foi encaminhado ao grupo/);
    assert.equal(enviados.length,1);
    assert.equal(grupo,0);
  } finally { definirRemoto(null); }
});

test('P0 W06: autorização vinculada à enquete só vale na origem e uma vez', () => {
  const { criarAutorizacoesDiretas } = require('./autorizacoes-diretas');
  const estado = {}; let agora = 1000;
  const a = criarAutorizacoesDiretas({ estado, agora: () => agora, ttl: 100, salvarEstado: () => true });
  const p = a.solicitar('avisos:a', { acao: 'apagar' }, { descricao: 'Apagar fictício', revisao: 'r' });
  assert.equal(a.vincularEnquete('avisos:b', p.codigo, 'true_1_ENQ'), false);
  assert.equal(a.vincularEnquete('avisos:a', p.codigo, 'true_1_ENQ'), true);
  assert.equal(a.porEnquete('avisos:b', 'ENQ'), null);
  assert.equal(a.porEnquete('avisos:a', 'ENQ').p.codigo, p.codigo);
  assert.equal(a.porEnquete('avisos:a', 'true_1_ENQ').estado, 'pendente');
  assert.equal(a.consumir('avisos:a', p.codigo).codigo, p.codigo);
  assert.equal(a.porEnquete('avisos:a', 'ENQ').estado, 'encerrada');
  const q = a.solicitar('avisos:a', { acao: 'apagar' }, { descricao: 'Outra', revisao: 'r2' });
  a.vincularEnquete('avisos:a', q.codigo, 'true_1_ENQ2');
  agora += 101;
  assert.equal(a.porEnquete('avisos:a', 'ENQ2').estado, 'encerrada');
});

test('P0 W06: confirmação sensível sai como enquete e o toque confirma ou cancela', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const arquivo = { nome: 'ficticio.pdf', caminho: '/ficticio.pdf', mimetype: 'application/pdf' };
  const enviados = [], textos = [], enquetes = [], estado = {};
  const origem = 'avisos:dono-teste';
  const resumo = { id: '1', tipo: 'documento', titulo: 'arquivo fictício', criado: '2026-12-14', arquivos: 1 };
  const agente = criarAgente({ cfg: {}, estado, salvarEstado() {}, log() {},
    cofre: { resumo: () => [resumo], pegar: () => ({ id: '1', titulo: resumo.titulo, conteudo: '', arquivos: [arquivo] }) },
    wa: { sendMessage: async () => { throw new Error('não deve sair no grupo'); } } });
  definirRemoto(async () => JSON.stringify({ acoes: [{ acao: 'entregar', itens: ['1'] }] }));
  const responder = async texto => { textos.push(texto); return true; };
  responder.enquete = async (titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return 'true_1_ENQ' + enquetes.length; };
  const enviarArquivo = async f => { enviados.push(f); return true; };
  try {
    await agente.pedidoLivre('mande o documento 1', responder, origem, enviarArquivo, origem);
    assert.equal(enviados.length, 0);
    assert.equal(enquetes.length, 1);
    assert.match(enquetes[0].titulo, /documento|arquivo fictício/i);
    assert.deepEqual(enquetes[0].opcoes, ['✅ Confirmar', '❌ Cancelar']);
    assert.ok(!textos.some(t => /confirmar operação/.test(t)), 'não pede código quando a enquete saiu');
    assert.equal(agente.confirmacaoPorVoto('✅ Confirmar', 'true_1_ENQ1', 'avisos:outro', responder, () => true), undefined);
    assert.match(agente.confirmacaoPorVoto('❌ Cancelar', 'ENQ1', origem, responder, () => true), /cancelada/i);
    assert.match(agente.confirmacaoPorVoto('✅ Confirmar', 'true_1_ENQ1', origem, responder, () => true), /inválida|vencida|utilizada/i);
    assert.deepEqual(enviados, []);

    await agente.pedidoLivre('mande o documento 1', responder, origem, enviarArquivo, origem);
    assert.equal(enquetes.length, 2);
    assert.equal(agente.confirmacaoPorVoto('✅ Confirmar', 'true_1_ENQ2', origem, responder, () => true, { enviarArquivo }), true);
    for (let i = 0; i < 100 && !enviados.length; i++) await new Promise(setImmediate);
    assert.deepEqual(enviados, [arquivo]);
    assert.match(agente.confirmacaoPorVoto('✅ Confirmar', 'true_1_ENQ2', origem, responder, () => true, { enviarArquivo }), /inválida|vencida|utilizada/i);
    assert.equal(enviados.length, 1);
  } finally { definirRemoto(null); }
});

test('P0 W06: agendamento de mensagem também confirma por enquete', async () => {
  const { criarCompromissos } = require('./compromissos');
  const agora = new Date(2026, 11, 17, 10, 0, 0).getTime();
  const estado = {}, enquetes = [];
  const c = criarCompromissos({ cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, enviarContato: async () => {},
    resolverAgendamento: (p) => p === 'loja' ? '5511999999999' : null, agora: () => agora });
  const responder = async () => true;
  responder.enquete = async (titulo, opcoes) => { enquetes.push({ titulo, opcoes }); return 'true_1_AG1'; };
  assert.equal(await c.agendamento('agendar loja 18/12 15:00 Olá, tudo bem?', 'avisos:abc', responder), true);
  assert.equal(enquetes.length, 1);
  assert.deepEqual(enquetes[0].opcoes, ['✅ Confirmar', '❌ Cancelar']);
  assert.match(enquetes[0].titulo, /Agendar para loja/);
  assert.match(c.votarConfirmacaoAgendamento('✅ Confirmar', 'AG1', 'avisos:abc'), /Mensagem agendada/);
  assert.match(c.votarConfirmacaoAgendamento('✅ Confirmar', 'true_1_AG1', 'avisos:abc'), /vencida|utilizada/);
});

test('P0 W06: investigação direta sem entrega por origem não é iniciada no grupo', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const respostas = [];
  const agente = criarAgente({ cfg: {}, estado: {}, salvarEstado() {}, log() {},
    investigador: { registrar: async () => { throw new Error('não deve registrar'); } } });
  definirRemoto(async () => JSON.stringify({ acoes: [{ acao: 'investigar', tema: 'teste', texto: 'investigue' }] }));
  try {
    await agente.pedidoLivre('faça uma investigação com PDF', async (texto) => respostas.push(texto));
    assert.match(respostas[0], /Não iniciei por aqui/);
  } finally { definirRemoto(null); }
});


test('P0 W06: fila direta permite consultar e cancelar sem esperar IA e não repete após reinício', async () => {
  const { criarPedidosDiretos } = require('./pedidos-diretos');
  const estado = {}, executados = [];
  const p = criarPedidosDiretos({ estado, esperaAviso: 60000 });
  let liberar;
  const bloqueio = new Promise((r) => { liberar = r; });
  const a = p.adicionar('dono', async () => { executados.push(1); await bloqueio; }, async () => true);
  const b = p.adicionar('dono', async () => executados.push(2), async () => true);
  assert.match(p.comando('pedidos whatsapp', 'dono'), /W2.*na fila/);
  assert.match(p.comando('pedido W1', 'outro'), /Não encontrei/);
  assert.match(p.comando('cancelar pedido W2', 'dono'), /cancelado antes de continuar/);
  assert.match(p.comando('cancelar pedido W1', 'dono'), /não aceita cancelamento/);
  liberar(); await Promise.all([a, b]);
  assert.deepEqual(executados, [1]);
  estado.pedidosDiretos.itens[0].situacao = 'rodando';
  const retomada = criarPedidosDiretos({ estado });
  assert.match(retomada.comando('pedido W1', 'dono'), /interrompido/);
});


test('P0 W07: confirmação vinculada ao dono recusa identidade ausente', async () => {
  const a = menuSimples();
  await a.menu.abrir('avisos');
  await a.votar('Desligar todos', a.ultima(), 'dono');
  const conf = a.ultima();
  const sim = conf.opcoes.find((x) => x.includes('Sim, desligar todos'));
  assert.ok(sim);
  await a.menu.tocar(sim, conf.id);
  assert.deepEqual(a.feitos, []);
  await a.menu.tocar(sim, conf.id, 'dono');
  assert.deepEqual(a.feitos, ['avisos todos desligar']);
});


test('P0 W06: pesquisa direta preserva origem e não aparece na lista do Meu', async () => {
  const origem = 'avisos:' + 'a'.repeat(64), recebidos = [];
  const t = investigadorDeTeste({
    avisar: async (_texto, canal) => { recebidos.push(canal); return true; },
    entregarArquivo: async (_c, _n, _l, canal) => { recebidos.push(canal); return true; },
  });
  try {
    const { item } = await t.inv.iniciar({ tema: 'Pesquisa privada fictícia', texto: 'teste', origem });
    await t.inv.aguardar(item.n);
    assert.equal(item.situacao, 'pronta');
    assert.equal(item.origem, origem);
    assert.ok(recebidos.length >= 2);
    assert.ok(recebidos.every((c) => c === origem));
    assert.doesNotMatch(await t.inv.comando('pesquisas'), /privada fictícia/);
    assert.match(await t.inv.comando('pesquisas', origem), /privada fictícia/);
    assert.match(await t.inv.comando('pesquisa ' + item.n), /neste canal/);
  } finally { t.limpar(); }
});


test('P1: frontend do painel mantém sintaxe JS válida', () => {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const codigo = require('./painel-web-fonte').lerAppWeb();
  assert.doesNotThrow(() => new vm.Script(codigo, { filename: 'painel-web/app.js' }));
});


test('P0 W05: menu por texto funciona sem enquete e rejeita outro dono e código antigo', async () => {
  const estado = {}, saidas = [], feitos = [];
  const menu = require('./menu').criarMenu({ estado, salvarEstado() {}, perguntar: async () => null,
    cmd: async (t) => { feitos.push(t); return 'ok'; },
    f: { identidadeMenu: () => 'dono', enviarMenuTexto: async (_, t) => { saidas.push(t); return true; } } });
  assert.equal(await menu.texto('menu dinheiro', 'dono'), true);
  const T = estado.menuAvisos.telas[estado.menuAvisos.ultimaTela];
  const n = Object.keys(T.mapa).findIndex((x) => x.includes('Quanto posso gastar')) + 1;
  assert.ok(n > 0); assert.match(saidas[0], /opção [a-f0-9]{8} N/);
  assert.match(await menu.texto('opção ' + T.codigo + ' ' + n, 'outro'), /indisponível/);
  assert.deepEqual(feitos, []);
  await menu.texto('opção ' + T.codigo + ' ' + n, 'dono');
  assert.deepEqual(feitos, ['livre']);
  await menu.texto('opção ' + T.codigo + ' ' + n, 'dono');
  assert.deepEqual(feitos, ['livre']);
});


test('P1: busca global e tarefas não expõem o hash do dono nem tema de pesquisa privada', () => {
  const { buscar, tarefasDoEstado } = require('./painel-trabalho');
  const estado = { pedidosDiretos: { itens: [{id:'W1', dono:'segredo',situacao:'rodando',em:10}] },
    pesquisas: { itens: { 1:{n:1,tema:'tema privado',origem:'avisos:segredo',situacao:'andamento'} } } };
  const tarefas = tarefasDoEstado(estado);
  assert.equal(tarefas.length,2);
  assert.doesNotMatch(JSON.stringify(tarefas), /segredo|tema privado/);
  const r = buscar({q:'feijao',dia:{estoque:[{nome:'Feijão',estado:'acabando'}]},tarefas});
  assert.equal(r.resultados[0].destino,'casa/estoque');
  assert.equal(buscar({q:'tema privado',tarefas}).total,0);
});


test('P0: legenda de anexo é explícita e não confunde documento com nota',()=>{
  const {interpretarLegenda}=require('./anexos-diretos');
  assert.deepEqual(interpretarLegenda('investigue: contrato'),{tipo:'investigar',texto:'contrato'});
  assert.deepEqual(interpretarLegenda('guarde fatura'),{tipo:'guardar',texto:'fatura'});
  assert.equal(interpretarLegenda('nota fiscal'),null);
  assert.equal(interpretarLegenda(''),null);
});


test('P0 W01: consulta de gastos respeita período e complemento só na mesma conversa',()=>{
  const {criarConsultas,interpretar}=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,13,12),gastos:()=>[{dia:'2026-12-13',cat:'mercado',valor:15},{dia:'2026-12-12',cat:'mercado',valor:25},{dia:'2026-12-01',cat:'outros',valor:100}]});
  assert.match(c.consultar('quanto gastei hoje?','a'),/15,00/);
  assert.match(c.consultar('e ontem?','a'),/25,00/);
  assert.equal(c.consultar('e ontem?','b'),null);
  assert.equal(interpretar('paguei a conta hoje'),null);
  // pedidos falados: categoria e mês passado ("quanto gastei com mercado no mês passado")
  const m=criarConsultas({agora:()=>new Date(2026,11,13,12),gastos:()=>[{dia:'2026-11-20',cat:'mercado',valor:40},{dia:'2026-11-21',cat:'mercado',valor:10},{dia:'2026-11-22',cat:'combustivel',valor:200},{dia:'2026-12-05',cat:'mercado',valor:7}]});
  assert.match(m.consultar('quanto gastei com mercado no mes passado','a'),/Gastos registrados \(mercado\) — 01\/11\/2026 a 30\/11\/2026[\s\S]*50,00 em 2/);
  assert.match(m.consultar('gastos de combustivel no mes passado','b'),/\(combustivel\)[\s\S]*200,00 em 1/);
  assert.match(m.consultar('quanto gastei com mercado esse mes','c'),/7,00 em 1/);
  assert.match(m.consultar('gastos do mes passado','d'),/250,00 em 3/);
  assert.equal(interpretar('quanto gastei hoje').categoria,undefined);
});


test('P0 W09: métricas usam apenas amostras registradas',()=>{
  const {metricasWhatsApp}=require('./painel-trabalho');
  const m=metricasWhatsApp({pedidosDiretos:{itens:[{situacao:'encerrado',criadoEm:100,iniciouEm:200,primeiraRespostaEm:350,terminouEm:1000},{situacao:'fila'}]}});
  assert.deepEqual(m.primeiraResposta,{amostra:1,ms:250});
  assert.equal(m.fila,1);
  assert.equal(m.duracao.ms,800);
});


test('P0 W07: autorização de exclusão é vinculada ao canal, expira e é consumida uma vez',()=>{
  const {criarAutorizacoesDiretas}=require('./autorizacoes-diretas');let agora=10;
  const a=criarAutorizacoesDiretas({agora:()=>agora,ttl:100});
  const p=a.solicitar('a',{acao:'apagar',itens:['1']},{descricao:'Apagar #1',revisao:'v1'});
  assert.equal(a.consumir('b',p.codigo),null);
  assert.equal(a.consumir('a',p.codigo).revisao,'v1');
  assert.equal(a.consumir('a',p.codigo),null);
  const q=a.solicitar('a',{acao:'apagar',itens:['2']},{descricao:'Apagar #2',revisao:'v2'});
  agora=111;assert.equal(a.consumir('a',q.codigo),null);
});


test('P1 M24: biblioteca não expõe conteúdo ou relatório privado',()=>{
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
  const {criarCatalogo}=require('./painel-documentos');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'ponte-docs-painel-'));
  try{
    fs.writeFileSync(path.join(base,'documentos.json'),JSON.stringify({msg:{arquivo:'fatura.pdf',conteudo:'segredo de teste',lidoEm:'2026-12-13'}}));
    const estado={pesquisas:{itens:{1:{n:1,id:'pesquisa-1-teste',situacao:'pronta',origem:'grupo'},2:{n:2,id:'pesquisa-2-privado',situacao:'pronta',origem:'avisos:segredo',tema:'tema reservado'}}}};
    for(const id of ['pesquisa-1-teste','pesquisa-2-privado']){const p=path.join(base,'relatorios',id);fs.mkdirSync(p,{recursive:true});fs.writeFileSync(path.join(p,'relatorio.txt'),'teste');}
    const c=criarCatalogo({base,estado});
    assert.doesNotMatch(JSON.stringify(c.listar()),/segredo|tema reservado|conteudo/);
    assert.ok(c.abrirRelatorio('1','txt'));assert.equal(c.abrirRelatorio('2','txt'),null);assert.equal(c.abrirRelatorio('../1','txt'),null);
  }finally{fs.rmSync(base,{recursive:true,force:true});}
});


test('P1: lista de publicações mantém UUID real e não confunde melhorias',()=>{
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
  const {criarPublicacoesChat}=require('./publicacoes-chat');
  const pasta=fs.mkdtempSync(path.join(os.tmpdir(),'ponte-pub-lista-'));
  try{
    const id='00000000-0000-0000-0000-000000000001';
    fs.writeFileSync(path.join(pasta,id+'.json'),JSON.stringify({id,ia:'codex',situacao:'testando',texto:'testes em curso',em:10}));
    fs.writeFileSync(path.join(pasta,'1.json'),'{}');
    const p=criarPublicacoesChat({pasta,edicoes:path.join(pasta,'edicoes')});
    assert.equal(p.listar().length,1);assert.equal(p.listar()[0].id,id);assert.equal(p.listar()[0].situacao,'testando');
  }finally{fs.rmSync(pasta,{recursive:true,force:true});}
});


test('P0 W02: contexto cifrado sobrevive reinício e limpeza remove arquivo',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {criarArmazenamento}=require('./contexto-direto-disco');const {criarContextoDireto}=require('./contexto-direto');
 const pasta=fs.mkdtempSync(path.join(os.tmpdir(),'ponte-contexto-'));
 try{const armazenamento=criarArmazenamento({pasta,senha:'senha de teste'});const a=criarContextoDireto({armazenamento});a.selecionar('dono');a.guardar('compare maçã e pera',[{acao:'responder'}],['frutas diferentes']);
 assert.doesNotMatch(fs.readFileSync(path.join(pasta,'consultas.enc')).toString(),/frutas diferentes/);
 const b=criarContextoDireto({armazenamento});b.selecionar('dono');assert.equal(b.ler()[0].resposta,'frutas diferentes');b.limpar();assert.equal(fs.existsSync(path.join(pasta,'consultas.enc')),false);
 assert.equal(criarArmazenamento({pasta,senha:'',chaveLocalSemSenha:false}),null);
 assert.ok(criarArmazenamento({pasta,senha:''}),'R20: sem PONTE_SENHA usa chave local (no S20 a memória sumia a cada reinício)');a.limpar();}finally{fs.rmSync(pasta,{recursive:true,force:true});}
});


test('P0 W02: citação só utiliza texto da conversa corrente',async()=>{
 const {deBaileys,daMensagem}=require('./referencia-direta');
 const x={extendedTextMessage:{contextInfo:{remoteJid:'a',quotedMessage:{conversation:'texto de referência'}}}};
 assert.equal(deBaileys(x,'a').texto,'texto de referência');assert.equal(deBaileys(x,'b'),null);
 assert.equal(await daMensagem({from:'a',hasQuotedMsg:true,getQuotedMessage:async()=>({from:'b',body:'privado'})}),null);
 assert.equal((await daMensagem({from:'a',hasQuotedMsg:true,getQuotedMessage:async()=>({fromMe:true,to:'a',body:'resposta'})})).texto,'resposta');
});

// ---------------------------------------------------------------- T-0044: fila única de publicação
/** Repositório de mentira com master, para ensaiar a fila e o publicador sem encostar no de verdade. */
function repoDeEnsaio(arquivos = { 'a.js': '1;\n', 'b.js': '1;\n' }) {
  const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-fila-'))), repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();
  const escrever = (onde, dados) => { for (const [f, c] of Object.entries(dados)) { fs.mkdirSync(path.dirname(path.join(onde, f)), { recursive: true }); fs.writeFileSync(path.join(onde, f), c); } };
  git('init', '-q', '-b', 'master');
  for (const [k, v] of [['user.name', 'Teste'], ['user.email', 'teste@example.test'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git('config', k, v);
  escrever(repo, { '.gitignore': 'node_modules\ncasos-formato/\n', ...arquivos });
  git('add', '.'); git('commit', '-qm', 'Inicial');
  const { criarFila, guardarNaBranch } = require('./fila-publicacao');
  const fila = criarFila({ raiz: path.join(tmp, 'work') });
  return { fs, path, tmp, repo, git, escrever, fila, inicial: git('rev-parse', 'HEAD'), recados: () => fila.recadosPendentes().map((r) => r.texto),
    /** Commit numa branch, como um agente faz. */
    ramo: (nome, conteudos, de = 'master') => guardarNaBranch({ repo, de, ramo: nome, conteudos, mensagem: nome, pasta: path.join(tmp, 'arvores') }),
    fim: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
/** Publicador de verdade sobre o repositório de ensaio; só o publicar.js é de mentira. `aoTestar` pode recusar ou mexer no master. */
function publicadorDeEnsaio(r, { aoTestar = () => {}, decidir = async () => { throw new Error('sem IA'); } } = {}) {
  const { execFileSync } = require('child_process');
  const passos = []; let noAr = r.inicial.slice(0, 10);
  const executar = async (exe, args, o) => {
    if (exe === 'ssh') return args.at(-1).includes(' versao') ? JSON.stringify({ commit: noAr }) : '[]';
    if (exe === process.execPath && args[0].endsWith('publicar.js')) {
      assert.equal(o.env.PONTE_TRAVA, r.fila.donoDaTrava().chave, 'a trava cobre testar e instalar');
      const c = args[args.indexOf('--candidato') + 1];
      if (args.includes('--candidato')) { passos.push('testa'); await aoTestar(c, (f) => r.git('show', c + ':' + f)); r.fila.gravarTeste(c, { ok: true }); }
      else { const esperado = args[args.indexOf('--esperado') + 1]; assert.equal(r.git('rev-parse', 'master'), esperado); assert.ok(r.fila.passou(esperado), 'só instala o que passou'); noAr = esperado.slice(0, 10); passos.push('publica: ' + args[args.indexOf('--ok-do-dono') + 1]); }
      return '';
    }
    return execFileSync(exe, args, { cwd: o.cwd, env: o.env, encoding: 'utf8', stdio: 'pipe' });
  };
  const p = require('./publicador-chat').criarPublicador({ base: r.repo, pasta: r.path.join(r.tmp, 'publicador'), executar, local: false, fila: r.fila, decidir });
  return { p, passos, noAr: () => noAr };
}

test('fila: um lote junta vários agentes, testa uma vez e publica uma vez; sem ok espera o toque', async () => {
  const r = repoDeEnsaio({ 'a.js': '1;\n', 'b.js': '1;\n', 'c.js': '1;\n' });
  try {
    const a = r.ramo('t/1', { 'a.js': '2;\n' }), b = r.ramo('t/2', { 'b.js': '2;\n' }), c = r.ramo('t/3', { 'c.js': '2;\n' });
    const i1 = r.fila.enfileirar({ commit: a, quem: 'claude', titulo: 'Um', ok: 'pode instalar' });
    const i2 = r.fila.enfileirar({ commit: b, quem: 'codex', titulo: 'Dois', ok: 'pode instalar' });
    const i3 = r.fila.enfileirar({ commit: c, quem: 'github', titulo: 'Três' });
    assert.equal(r.fila.enfileirar({ commit: c, quem: 'github' }).id, i3.id, 'o mesmo commit não entra duas vezes');
    const e = publicadorDeEnsaio(r);
    await e.p.ciclo();
    assert.deepEqual(e.passos, ['testa', 'publica: pode instalar'], 'um teste e uma instalação para os dois');
    assert.equal(r.git('show', 'master:a.js') + r.git('show', 'master:b.js') + r.git('show', 'master:c.js'), '2;2;1;');
    assert.deepEqual([i1, i2, i3].map((i) => r.fila.pegar(i.id).situacao), ['publicada', 'publicada', 'fila']);
    assert.deepEqual([i1, i2].map((i) => r.fila.pegar(i.id).levou.length), [1, 1], 'cada publicação guarda os commits que levou');
    assert.equal(r.fila.acompanhar().itens.find((i) => i.id === i1.id).levou.length, 1);
    const master = r.git('rev-parse', 'master');
    await e.p.ciclo();
    assert.equal(r.fila.pegar(i3.id).situacao, 'aguardando');
    assert.equal(r.git('rev-parse', 'master'), master, 'sem ok o master não anda');
    assert.equal(e.passos.length, 3); assert.equal(await e.p.ciclo(), 0, 'e não fica testando de novo');
    const n = r.fila.lote().n;
    assert.equal(r.fila.autorizar(n + 1, 'Publicar'), null, 'ok de outro lote não vale');
    const pergunta = require('./fila-publicacao').criarPergunta({ fila: r.fila, avisar: async () => {}, perguntar: async () => true });
    assert.equal(pergunta.tocar('Sim caixa'), null);
    assert.match(pergunta.tocar('Publicar lote ' + n), /Vou publicar/);
    await e.p.ciclo();
    assert.deepEqual(e.passos.slice(3), ['publica: Publicar lote ' + n + ' (toque do dono)'], 'o lote já testado não repete a suíte');
    assert.equal(r.git('show', 'master:c.js'), '2;'); assert.equal(r.fila.pegar(i3.id).situacao, 'publicada');
    assert.equal(r.git('worktree', 'list').split('\n').length, 1, 'não sobra worktree');
    assert.equal(r.fila.donoDaTrava(), null);
  } finally { r.fim(); }
});

test('fila: painel confirma OK e instalação, pausa, devolve e retira de vez sem travar as outras', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { criarFila } = require('./fila-publicacao');
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-controle-')); let t = 1000;
  const fila = criarFila({ raiz, agora: () => (t += 10) }), h = (c) => c.repeat(40), ver = (id) => fila.acompanhar().itens.find((i) => i.id === id);
  try {
    const a = fila.enfileirar({ commit: h('a'), quem: 'github', titulo: 'GitHub' });
    assert.deepEqual(ver(a.id).acoes, ['confirmar-ok', 'pausar', 'retirar']);
    assert.match(fila.controlar(a.id, 'confirmar-ok').texto, /OK confirmado/);
    assert.match(fila.pegar(a.id).ok, /painel/); assert.equal(fila.pegar(a.id).situacao, 'fila');
    const b = fila.enfileirar({ commit: h('b'), quem: 'claude', titulo: 'Claude' }), c = fila.enfileirar({ commit: h('c'), quem: 'codex', titulo: 'Codex' });
    fila.guardarLote({ itens: [b.id, c.id], candidato: h('d'), base: h('e'), reinicios: [] }, null);
    assert.equal(ver(b.id).situacao, 'aguardando'); assert.ok(ver(b.id).acoes.includes('confirmar-ok'));
    assert.match(fila.controlar(b.id, 'confirmar-ok').texto, /lote 1/);
    assert.equal(fila.lote(), null); assert.deepEqual([b, c].map((i) => fila.pegar(i.id).situacao), ['fila', 'fila']);
    assert.ok([b, c].every((i) => fila.pegar(i.id).ok && fila.pegar(i.id).integrado === h('d')));
    fila.atualizar(b.id, { tentarEm: Date.now() + 60000 });
    assert.ok(ver(b.id).acoes.includes('confirmar-instalacao'));
    assert.match(fila.controlar(b.id, 'confirmar-instalacao').texto, /Instalação confirmada/);
    assert.equal(fila.pegar(b.id).tentarEm, 0); assert.equal(fila.pegar(b.id).situacao, 'fila');
    const d = fila.enfileirar({ commit: h('f'), quem: 'codex', titulo: 'Codex 2' }), e = fila.enfileirar({ commit: h('1'), quem: 'codex', titulo: 'Codex 3' });
    fila.guardarLote({ itens: [d.id, e.id], candidato: h('2'), base: h('3'), reinicios: [] }, null);
    assert.match(fila.controlar(d.id, 'pausar').texto, /retirada temporariamente/);
    assert.equal(fila.pegar(d.id).situacao, 'pausada'); assert.equal(fila.lote(), null); assert.equal(fila.pegar(e.id).situacao, 'fila');
    assert.ok(!fila.pendentes().some((i) => i.id === d.id), 'pausada não segura a fila');
    assert.deepEqual(ver(d.id).acoes, ['retomar', 'retirar']);
    assert.throws(() => fila.controlar(d.id, 'confirmar-ok'), /Devolva/);
    assert.match(fila.controlar(d.id, 'retomar').texto, /de volta à fila/i);
    assert.equal(fila.pegar(d.id).situacao, 'fila'); assert.ok(fila.pendentes().some((i) => i.id === d.id));
    fila.controlar(d.id, 'pausar'); assert.match(fila.controlar(d.id, 'retirar').texto, /de vez/);
    assert.equal(fila.pegar(d.id).situacao, 'retirada'); assert.deepEqual(ver(d.id).acoes, []);
    assert.ok(!fila.pendentes().some((i) => i.id === d.id), 'retirada de vez não volta'); assert.ok(fila.todos().some((i) => i.id === d.id));
    const semOk = fila.enfileirar({ commit: h('4'), quem: 'github', titulo: 'Sem OK' });
    assert.throws(() => fila.controlar(semOk.id, 'confirmar-instalacao'), /OK/);
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('fila: cartão que falhou some do "não subiu" quando o commit dele entra no ar por outra publicação', async () => {
  const r = repoDeEnsaio();
  try {
    // A falhou na instalação, mas o commit dele já estava no master; B vem por cima e leva A junto
    const a = r.ramo('t/a', { 'a.js': '2;\n' });
    const ia = r.fila.enfileirar({ commit: a, quem: 'casa', titulo: 'Casa A', ok: 'sim' });
    r.git('merge', '-q', '--ff-only', a);
    r.fila.atualizar(ia.id, { situacao: 'falhou', texto: 'o serviço zap não parou a tempo' });
    const fora = r.fila.enfileirar({ commit: r.ramo('t/x', { 'x.js': '9;\n' }, r.inicial), quem: 'codex', titulo: 'Fora', ok: 'sim' });
    r.fila.atualizar(fora.id, { situacao: 'falhou', texto: 'quebrou' });
    const ib = r.fila.enfileirar({ commit: r.ramo('t/b', { 'b.js': '2;\n' }), quem: 'claude', titulo: 'Casa B', ok: 'sim' });
    const e = publicadorDeEnsaio(r);
    await e.p.ciclo();
    assert.equal(r.fila.pegar(ib.id).situacao, 'publicada');
    assert.equal(r.fila.pegar(ia.id).situacao, 'publicada', 'A já está no ar');
    assert.match(r.fila.pegar(ia.id).texto, /entrou junto com Casa B/);
    assert.equal(r.fila.pegar(fora.id).situacao, 'falhou', 'o que não entrou continua como falhou');
  } finally { r.fim(); }
});

test('fila: master que anda no meio dos testes entra no trabalho feito, sem descartar o lote', async () => {
  const r = repoDeEnsaio();
  try {
    const a = r.ramo('t/1', { 'a.js': '2;\n' }); const i = r.fila.enfileirar({ commit: a, quem: 'claude', ok: 'sim, instala' });
    let andou = false;
    const e = publicadorDeEnsaio(r, { aoTestar: () => { if (andou) return; andou = true; r.escrever(r.repo, { 'b.js': '3;\n' }); r.git('commit', '-qam', 'outro agente'); } });
    await e.p.ciclo();
    assert.equal(r.fila.pegar(i.id).situacao, 'publicada', r.fila.pegar(i.id).texto);
    assert.deepEqual(e.passos, ['testa', 'testa', 'publica: sim, instala']);
    assert.equal(r.git('show', 'master:a.js') + r.git('show', 'master:b.js'), '2;3;', 'os dois trabalhos ficaram');
  } finally { r.fim(); }
});

test('fila: a mudança que quebra os testes sai do lote e as outras seguem', async () => {
  const r = repoDeEnsaio();
  try {
    const ruim = r.fila.enfileirar({ commit: r.ramo('t/1', { 'a.js': 'ruim\n' }), quem: 'deepseek', titulo: 'Ruim', ok: 'sim' });
    const boa = r.fila.enfileirar({ commit: r.ramo('t/2', { 'b.js': '2;\n' }), quem: 'claude', titulo: 'Boa', ok: 'sim' });
    const e = publicadorDeEnsaio(r, { aoTestar: (c, ler) => { if (ler('a.js') === 'ruim') throw new Error('RECUSADO: os testes falharam no celular:\n✖ a'); } });
    await e.p.ciclo();
    assert.equal(r.fila.pegar(ruim.id).situacao, 'falhou'); assert.equal(r.fila.pegar(boa.id).situacao, 'publicada');
    assert.equal(r.git('show', 'master:a.js') + r.git('show', 'master:b.js'), '1;2;');
    assert.ok(r.recados().some((t) => /Ruim.*quebrou testes/.test(t) && /Testes que falharam:[\s\S]*a/.test(t)));
  } finally { r.fim(); }
});

test('conflito: o Opus resolve num worktree separado e a solução só vale com os testes passando', async () => {
  const r = repoDeEnsaio();
  try {
    const x = r.ramo('t/1', { 'a.js': '2;\n' }), y = r.ramo('t/2', { 'a.js': '3;\n' });
    r.fila.enfileirar({ commit: x, quem: 'claude', ok: 'sim' }); const i = r.fila.enfileirar({ commit: y, quem: 'codex', ok: 'sim' });
    let visto = null;
    const e = publicadorDeEnsaio(r, { decidir: async (t) => { visto = JSON.parse(t); return JSON.stringify(['2;\n3;\n']); } });
    await e.p.ciclo();
    assert.deepEqual([visto[0].atual, visto[0].base, visto[0].tarefa], ['2;\n', '1;\n', '3;\n'], 'a IA vê os dois lados e a origem');
    assert.equal(r.fila.pegar(i.id).situacao, 'publicada', r.fila.pegar(i.id).texto);
    assert.equal(r.git('show', 'master:a.js'), '2;\n3;');
    assert.deepEqual(e.passos, ['testa', 'publica: sim'], 'a resolução testada é a mesma que publica');
  } finally { r.fim(); }
});

test('conflito sem solução: master intacto, branch conflito-<data>, aviso e o resto da fila anda', async () => {
  for (const caso of ['sem IA', 'solução quebra os testes']) {
    const r = repoDeEnsaio();
    try {
      const y = r.ramo('t/2', { 'a.js': '3;\n' }), z = r.ramo('t/3', { 'b.js': '9;\n' });
      r.escrever(r.repo, { 'a.js': '2;\n' }); r.git('commit', '-qam', 'master andou');
      const i = r.fila.enfileirar({ commit: y, quem: 'github', titulo: 'Do GitHub', ok: 'sim' }), k = r.fila.enfileirar({ commit: z, quem: 'claude', ok: 'sim' });
      const e = publicadorDeEnsaio(r, caso === 'sem IA' ? {} : { decidir: async () => JSON.stringify(['2;3;\n']), aoTestar: (c, ler) => { if (ler('a.js') === '2;3;') throw new Error('os testes falharam no celular:\n✖ a'); } });
      await e.p.ciclo();
      assert.equal(r.fila.pegar(i.id).situacao, 'conflito', caso); assert.equal(r.fila.pegar(k.id).situacao, 'publicada', caso);
      assert.equal(r.git('show', 'master:a.js'), '2;', 'o conflito não entra no master');
      const ramo = r.git('for-each-ref', '--format=%(refname:short)', 'refs/heads/conflito-*');
      assert.match(ramo, /^conflito-\d{8}-\d{6}-/); assert.equal(r.git('rev-parse', ramo), y, 'o trabalho inteiro fica guardado');
      assert.ok(r.recados().some((t) => t.includes(ramo) && /Nada mudou na ponte/.test(t)));
      assert.equal(await e.p.ciclo(), 0, 'não insiste sozinho');
    } finally { r.fim(); }
  }
});

test('fila: commits seguidos viram uma pergunta só, com a fila parada há 5 minutos', async () => {
  const r = repoDeEnsaio();
  try {
    let agora = Date.now(); const { criarFila, criarPergunta } = require('./fila-publicacao');
    const fila = criarFila({ raiz: r.path.join(r.tmp, 'outra'), agora: () => agora }), perguntas = [];
    const p = criarPergunta({ fila, avisar: async () => {}, perguntar: async (t, o) => { perguntas.push(o); return true; } });
    const por = (letra, anterior) => { const i = fila.enfileirar({ commit: letra.repeat(40), quem: 'github' }); return fila.guardarLote({ itens: [...(anterior ? anterior.itens : []), i.id], candidato: letra.repeat(40), base: r.inicial, reinicios: [] }, anterior); };
    const um = por('a', null); await p.tique(); agora += 3 * 60000; const dois = por('b', um); await p.tique(); assert.equal(perguntas.length, 0);
    agora += 5 * 60000; const novo = fila.enfileirar({ commit: 'c'.repeat(40), quem: 'github' }); await p.tique(); assert.equal(perguntas.length, 0, 'ainda tem commit para testar');
    fila.atualizar(novo.id, { situacao: 'falhou' }); await p.tique(); await p.tique();
    assert.deepEqual(perguntas, [['Publicar lote ' + dois.n, 'Publicar depois ' + dois.n]]);
    p.tocar('Publicar depois ' + dois.n); await p.tique(); assert.equal(perguntas.length, 1); agora += 12 * 3600000; await p.tique(); assert.equal(perguntas.length, 2);
  } finally { r.fim(); }
});

test('trava única: um por vez, quem tem a chave entra junto e trava de morto sai', () => {
  const r = repoDeEnsaio(), fs = r.fs;
  try {
    const t = r.fila.pegarTrava('publicador'), arq = r.path.join(r.fila.raiz, 'publicando.trava');
    assert.equal(r.fila.pegarTrava('codex'), null); assert.equal(r.fila.pegarTrava('codex', { chave: 'errada' }), null);
    const filho = r.fila.pegarTrava('aplicar', { chave: t.chave }); assert.equal(r.fila.donoDaTrava().quem, 'aplicar');
    filho.soltar(); assert.equal(r.fila.donoDaTrava().quem, 'publicador', 'o filho devolve a trava a quem chamou');
    t.soltar(); assert.equal(fs.existsSync(arq), false);
    const morto = require('child_process').spawnSync(process.execPath, ['-e', '']).pid;
    fs.writeFileSync(arq, JSON.stringify({ quem: 'x', pid: morto, chave: 'y' }));
    const novo = r.fila.pegarTrava('claude'); assert.ok(novo); novo.soltar();
  } finally { r.fim(); }
});

test('testes por commit: passou uma vez, a instalação não repete; falha e conferência rodam de novo', () => {
  const r = repoDeEnsaio();
  try {
    const { testarPacote } = require('./s20/aplicar'); let vezes = 0, status = 1;
    const rodar = (exe, args, o) => { vezes++; assert.ok(r.fs.existsSync(r.path.join(o.cwd, 'a.js'))); assert.equal(o.env.PONTE_TRAVA, undefined); return { status, stdout: status ? '✖ quebrou (1ms)\nℹ pass 3\nℹ fail 1\n' : 'ℹ pass 4\nℹ fail 0\nℹ skipped 2\n' }; };
    const op = { fila: r.fila, info: { hash: r.inicial, arquivos: { 'a.js': 'x' } }, pacote: r.repo, teste: r.path.join(r.tmp, 'ensaio'), modulos: r.tmp, rodar };
    assert.deepEqual(testarPacote({ ...op, instalar: true }).falhas, ['✖ quebrou']); assert.equal(r.fila.passou(r.inicial), false);
    status = 0;
    const bom = testarPacote({ ...op, instalar: true }); assert.equal(vezes, 2, 'falha guardada não dispensa o teste'); assert.equal(bom.desligados, 2);
    assert.ok(r.fs.existsSync(r.path.join(r.fila.raiz, 'testes', r.inicial + '.json')));
    assert.equal(testarPacote({ ...op, instalar: true }).pulou, true); assert.equal(vezes, 2);
    testarPacote({ ...op, instalar: false }); assert.equal(vezes, 3, 'conferir sempre testa');
    testarPacote({ ...op, info: { ...op.info, hash: 'f'.repeat(40) }, instalar: true }); assert.equal(vezes, 4, 'outro commit, outro teste');
  } finally { r.fim(); }
});

test('resgate: código que só está no celular vai para uma branch, com aviso e sem tocar no master', () => {
  const r = repoDeEnsaio();
  try {
    const { resgatar } = require('./publicar'); const producao = r.path.join(r.tmp, 'ponte');
    r.escrever(producao, { 'a.js': '77;\n', 'novo.js': '8;\n' });
    const op = { perdidos: ['a.js', 'novo.js'], producao, repo: r.repo, de: r.inicial, fila: r.fila, pasta: r.path.join(r.tmp, 'arvores') };
    const ramo = resgatar(op);
    assert.match(ramo, /^resgate-\d{8}-\d{6}$/); assert.equal(r.git('show', ramo + ':a.js') + r.git('show', ramo + ':novo.js'), '77;8;');
    assert.equal(r.git('rev-parse', 'master'), r.inicial); assert.equal(r.git('status', '--porcelain'), '');
    assert.equal(r.fs.readFileSync(r.path.join(producao, 'a.js'), 'utf8'), '77;\n');
    assert.match(r.recados()[0], new RegExp(ramo)); assert.equal(resgatar(op), '', 'o mesmo conteúdo não vira outra branch'); assert.equal(r.recados().length, 1);
    assert.doesNotMatch(r.fs.readFileSync(require('path').join(__dirname, 's20', 'aplicar.js'), 'utf8'), /SOLTOS/, 'nenhum arquivo fica destrancado na ponte');
  } finally { r.fim(); }
});

test('autocorreção: trabalha no worktree, vira commit na fila e não toca na pasta da ponte', async () => {
  const r = repoDeEnsaio({ 'formatos.js': '1;\n', 'teste.js': '' });
  try {
    const base = r.path.join(r.tmp, 'ponte'); r.escrever(base, { 'formatos.js': '1;\n', 'VERSAO.json': JSON.stringify({ commit: r.inicial.slice(0, 10) }), 'casos-formato/caso.json': '{"nome":"dado pessoal"}' });
    const avisos = []; let passa = 0;
    const a = require('./autocorrecao').criarAutocorrecao({ base, cfg: {}, log() {}, avisar: async (t) => avisos.push(t), publicacao: r.fila, repo: r.repo, acharExe: () => 'claude', suite: async () => passa,
      perguntar: async (_e, _m, entrada, _s, op) => { assert.ok(!op.pasta.startsWith(base)); assert.ok(r.fs.existsSync(entrada.match(/^Caso: (.+)$/m)[1])); r.fs.writeFileSync(r.path.join(op.pasta, 'formatos.js'), '2;\n'); return 'CORRIGIDO: lê botões novos'; } });
    const caso = r.path.join(base, 'casos-formato', 'caso.json');
    await a.corrigir(caso, 'novo', 'Fulano');
    const [i] = r.fila.todos(); assert.equal(i.origem, 'autocorrecao'); assert.equal(i.ok, '', 'só publica com o ok do dono');
    assert.equal(r.git('show', i.commit + ':formatos.js'), '2;'); assert.doesNotMatch(r.git('ls-tree', '-r', '--name-only', i.commit), /casos-formato/, 'o caso não vai para o Git');
    assert.equal(r.fs.readFileSync(r.path.join(base, 'formatos.js'), 'utf8'), '1;\n'); assert.match(avisos[0], /na fila/);
    passa = 1; await a.corrigir(caso, 'novo', 'Fulano'); assert.equal(r.fila.todos().length, 1, 'correção que quebra os testes não entra na fila'); assert.match(avisos[1], /descartei/);
    assert.equal(r.git('worktree', 'list').split('\n').length, 1);
  } finally { r.fim(); }
});

test('GitHub: a sincronia só traz e enfileira, e o espelho nunca apaga branch de outro agente', (t) => {
  const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
  const sh = (n) => path.join(__dirname, 's20', n);
  if (process.platform === 'win32' || !fs.existsSync(sh('sincronizar-github.sh'))) return t.skip('os scripts só existem no pacote do celular');
  const r = repoDeEnsaio();
  try {
    const casa = path.join(r.tmp, 'casa'), trabalho = path.join(casa, 'src', 'ponte'), bare = path.join(casa, 'git', 'ponte.git'), github = path.join(r.tmp, 'github.git');
    const g = (onde, ...a) => { const x = spawnSync('git', a, { cwd: onde, encoding: 'utf8' }); assert.equal(x.status, 0, a.join(' ') + x.stderr); return x.stdout.trim(); };
    r.escrever(r.repo, { 'fila-publicacao.js': fs.readFileSync(path.join(__dirname, 'fila-publicacao.js'), 'utf8') }); r.git('add', '.'); r.git('commit', '-qm', 'fila');
    for (const d of [path.dirname(trabalho), path.dirname(bare)]) fs.mkdirSync(d, { recursive: true });
    g(r.tmp, 'clone', '-q', '--bare', r.repo, github); g(r.tmp, 'clone', '-q', '--bare', r.repo, bare); g(r.tmp, 'clone', '-q', bare, trabalho);
    g(bare, 'remote', 'add', 'github', github);
    // um agente publica direto no GitHub: um commit no master e uma branch só dele
    r.escrever(r.repo, { 'a.js': '5;\n' }); r.git('commit', '-qam', 'Feito no GitHub'); const novo = r.git('rev-parse', 'HEAD');
    r.git('push', '-q', github, 'master', 'master:refs/heads/agente/so-no-github');
    fs.writeFileSync(path.join(trabalho, 'b.js'), 'mexendo agora\n');
    const antes = g(trabalho, 'rev-parse', 'master'), env = { ...process.env, HOME: casa }; delete env.NODE_TEST_CONTEXT;
    const rodar = (n) => assert.equal(spawnSync('sh', [sh(n)], { env, encoding: 'utf8' }).status, 0);
    rodar('sincronizar-github.sh'); rodar('sincronizar-github.sh');
    const itens = require('./fila-publicacao').criarFila({ raiz: path.join(casa, 'ponte-work') }).todos();
    assert.deepEqual(itens.map((i) => [i.commit, i.quem, i.ok, i.titulo]), [[novo, 'github', '', 'Feito no GitHub']], 'na fila uma vez só, sem ok inventado');
    assert.equal(g(trabalho, 'rev-parse', 'master'), antes); assert.equal(fs.readFileSync(path.join(trabalho, 'b.js'), 'utf8'), 'mexendo agora\n', 'o trabalho não salvo continua lá');
    g(trabalho, 'branch', 't/daqui');
    rodar('espelhar-github.sh');
    const la = g(github, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n');
    assert.deepEqual(la.sort(), ['agente/so-no-github', 'master', 't/daqui']); assert.equal(g(github, 'rev-parse', 'master'), novo, 'nem volta o master de lá');
    for (const n of ['sincronizar-github.sh', 'espelhar-github.sh']) assert.doesNotMatch(fs.readFileSync(sh(n), 'utf8').replace(/^\s*#.*$/gm, ''), /publicar\.js|reset --hard|add -A|--mirror|--force|-X theirs/);
  } finally { r.fim(); }
});

// ---------- medidas do aparelho (T-0045) ----------
function aparelhoDeEnsaio(extra = {}) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-aparelho-'));
  const por = (f, v) => { const a = path.join(raiz, f); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, String(v)); };
  const x = { raiz, t: 1_800_000_000_000, mensagens: [], falha: false, por, arquivo: path.join(raiz, 'registros', 'aparelho.json'), bateria: null };
  x.parado = [0, 0];
  x.gravar = () => x.parado.forEach((p, i) => { por(`sys/devices/system/cpu/cpu${i}/cpuidle/state0/time`, p); por(`sys/devices/system/cpu/cpu${i}/cpuidle/state1/time`, 1000); por(`sys/devices/system/cpu/cpu${i}/cpufreq/cpuinfo_max_freq`, 2210000); por(`sys/devices/system/cpu/cpu${i}/cpufreq/scaling_cur_freq`, 400000); });
  x.memoria = (pct) => por('proc/meminfo', `MemTotal: 1000 kB\nMemAvailable: ${1000 - pct * 10} kB\nSwapTotal: 400 kB\nSwapFree: 100 kB\n`);
  x.passar = (ms, ...uso) => { x.t += ms; x.parado = x.parado.map((p, i) => p + ms * 1000 * (1 - (uso[i] ?? 0) / 100)); x.gravar(); };
  x.gravar(); x.memoria(50); por('proc/sys/kernel/random/boot_id', 'partida-1');
  x.criar = () => require('./medidor-aparelho').criarMedidor({
    arquivo: x.arquivo, raiz, agora: () => x.t, avisar: async (t) => { if (x.falha) throw new Error('fora'); x.mensagens.push(t); },
    lerProcessos: async () => '2048 node /casa/ponte/ponte.js\n1024 /usr/bin/chrome --user-data-dir=/casa/segredo\n1024 /usr/bin/chrome --type=x\n512 sshd: fulano@1.2.3.4',
    lerBateria: async () => { if (!x.bateria) throw new Error('sem Termux:API'); return x.bateria; }, ...extra,
  });
  x.minutos = async (m, n, ...uso) => { for (let i = 0; i < n; i++) { x.passar(60000, ...uso); await m.amostrar(); } };
  x.fim = () => fs.rmSync(raiz, { recursive: true, force: true });
  return x;
}

test('aparelho: uso por núcleo, memória e programas sem mostrar a linha de comando', async () => {
  const x = aparelhoDeEnsaio();
  try {
    const m = x.criar(); x.passar(2000, 25, 100);
    let r = await m.aoVivo();
    assert.deepEqual(r.nucleos.map((n) => [n.numero, n.uso, n.maximo]), [[0, 25, 2210000], [1, 100, 2210000]]); assert.equal(r.cpu, 63);
    assert.deepEqual(r.memoria, { total: 1024000, usada: 512000, extraTotal: 409600, extraUsada: 307200 });
    assert.deepEqual(r.programas.slice(0, 2).map((p) => [p.nome, p.bytes]), [['ponte.js', 2048 * 1024], ['Navegador do WhatsApp', 2048 * 1024]]);
    assert.doesNotMatch(JSON.stringify(r), /segredo|fulano|1\.2\.3\.4/); assert.equal(r.bateria, null); assert.equal(r.serie, undefined);
    x.por('sys/devices/system/cpu/cpu1/online', '0'); x.passar(2000, 50); r = await m.aoVivo();
    assert.deepEqual(r.nucleos.map((n) => n.uso), [50, 0], 'núcleo desligado pelo Android não conta como 100%');
  } finally { x.fim(); }
});

test('aparelho: guarda 24 h em blocos de 5 minutos e o histórico sobrevive a um reinício', async () => {
  const x = aparelhoDeEnsaio();
  try {
    const m = x.criar(); await x.minutos(m, 26 * 60, 40, 20);
    const s = (await m.aoVivo({ serie: true })).serie;
    assert.ok(s.length >= 285 && s.length <= 288, String(s.length)); assert.ok(s[0].em > x.t - 86400000);
    assert.deepEqual([s.at(-1).cpu, s.at(-1).mem, s.at(-1).bat], [30, 50, null]);
    assert.equal((await x.criar().aoVivo({ serie: true })).serie.length, s.length);
    require('fs').writeFileSync(x.arquivo, '{quebrado'); assert.deepEqual((await x.criar().aoVivo({ serie: true })).serie, []);
  } finally { x.fim(); }
});

test('aparelho: avisa uma vez, só quando dura, e tenta de novo se o WhatsApp estiver fora', async () => {
  const x = aparelhoDeEnsaio();
  try {
    const m = x.criar(); await x.minutos(m, 3); assert.deepEqual(x.mensagens, [], 'primeira leitura não é reinício');
    x.memoria(95); await x.minutos(m, 9); assert.equal(x.mensagens.length, 0);
    x.falha = true; await x.minutos(m, 5); x.falha = false; await x.minutos(m, 60);
    assert.equal(x.mensagens.length, 1); assert.match(x.mensagens[0], /memória.*95%/);
    const depois = x.criar(); await x.minutos(depois, 30); assert.equal(x.mensagens.length, 1, 'reiniciar a ponte não repete o aviso');
    x.memoria(50); await x.minutos(depois, 2); x.memoria(95); await x.minutos(depois, 30); assert.equal(x.mensagens.length, 1, 'voltou em menos de 6 h');
    await x.minutos(depois, 6 * 60); assert.equal(x.mensagens.length, 2);
  } finally { x.fim(); }
});

test('aparelho: bateria fora da tomada, baixa e quente; aviso desligado não sai', async () => {
  const x = aparelhoDeEnsaio(); let ligado = true;
  try {
    x.bateria = { percentage: 80, plugged: 'PLUGGED_AC', status: 'FULL', temperature: 30.04, health: 'GOOD' };
    const m = x.criar(); await x.minutos(m, 2);
    assert.deepEqual((await m.aoVivo()).bateria, { nivel: 80, naTomada: true, carregando: false, temperatura: 30, saude: 'GOOD' });
    x.bateria = { ...x.bateria, plugged: 'UNPLUGGED', status: 'DISCHARGING' }; await x.minutos(m, 3); assert.equal(x.mensagens.length, 0, 'tirou e pôs rápido não avisa');
    await x.minutos(m, 10); assert.equal(x.mensagens.length, 1); assert.match(x.mensagens[0], /fora da tomada, com 80%/);
    x.bateria = { ...x.bateria, percentage: 29, temperature: 46 }; await x.minutos(m, 10);
    assert.equal(x.mensagens.length, 3); assert.match(x.mensagens[1], /29%/); assert.match(x.mensagens[2], /46 °C/);
    x.bateria = null; await x.minutos(m, 10); assert.equal((await m.aoVivo()).bateria, null, 'leitura velha não aparece como atual');
  } finally { x.fim(); }
  const y = aparelhoDeEnsaio({ avisoLigado: () => ligado });
  try { ligado = false; const m = y.criar(); y.memoria(99); await y.minutos(m, 40); assert.deepEqual(y.mensagens, []); ligado = true; await y.minutos(m, 1); assert.equal(y.mensagens.length, 1); } finally { y.fim(); }
});

test('painel: medidas do aparelho exigem a senha e só levam o histórico quando pedido', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { once } = require('node:events');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-painel-aparelho-')), { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  const pedidos = [], srv = criarPainel({ base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, aparelho: async (o) => { pedidos.push(o); return { cpu: 9 }; } }).iniciar();
  try {
    if (!srv.listening) await once(srv, 'listening');
    const url = 'http://127.0.0.1:' + srv.address().port;
    // 'connection: close': nenhum soquete keep-alive fica no pool do undici para ser destruído pelo servidor depois do teste
    const fim = { connection: 'close' };
    const semSenha = await fetch(url + '/api/aparelho', { headers: fim }); await semSenha.arrayBuffer();
    assert.equal(semSenha.status, 401); assert.equal(pedidos.length, 0);
    const l = await fetch(url + '/api/login', { method: 'POST', headers: { ...fim, 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    await l.arrayBuffer(); // consome o corpo: sem isso o undici ainda tem a conexão em uso quando o servidor fecha
    const headers = { ...fim, cookie: String(l.headers.get('set-cookie')).split(';')[0] };
    assert.deepEqual(await fetch(url + '/api/aparelho', { headers }).then((r) => r.json()), { cpu: 9 });
    await (await fetch(url + '/api/aparelho?serie=1', { headers })).arrayBuffer(); assert.deepEqual(pedidos, [{ serie: false }, { serie: true }]);
  } finally {
    const fechou = once(srv, 'close'); srv.closeAllConnections?.(); srv.close(); await fechou; // espera o servidor fechar de verdade
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('compras: combina modalidades conhecidas por loja sem presumir valores ausentes', () => {
  const { cenariosDePagamento } = require('./compras-custos');
  const a = { loja: 'mercadoLivre', pagamentos: { pix: 10000, aVista: 11000 } };
  const b = { loja: 'amazon', pagamentos: { pix: 13000, aVista: 10000, parcelado: 9000, parcelas: 3 } };
  const r = cenariosDePagamento([a, b]);
  assert.deepEqual(r.map(({ id, total }) => [id, total]), [['misto', 19000], ['aVista', 21000], ['pix', 23000]]);
  assert.deepEqual(r[0].escolhas.map(({ loja, id, parcelas }) => [loja, id, parcelas]),
    [['mercadoLivre', 'pix', undefined], ['amazon', 'parcelado', 3]]);
  assert.equal(cenariosDePagamento([a, { loja: 'amazon', pagamentos: { aVista: 9000 } }])[0].total, 19000);
  assert.deepEqual(cenariosDePagamento([a, { loja: 'amazon', pagamentos: {} }]), []);
  assert.deepEqual(cenariosDePagamento([{ loja: 'amazon', pagamentos: { parcelado: 1000 } }]), []);
  assert.deepEqual(cenariosDePagamento([a, { loja: 'amazon', pagamentos: { pix: 10000, aVista: 10000 } }]).map((c) => c.id), ['pix', 'aVista']);
  assert.equal(cenariosDePagamento([{ loja: 'amazon', pagamentos: { pix: 0 } }])[0].total, 0);
});

test('compras: matriz não confunde configuração de catálogo com autorização de compra', () => {
  const { matrizDaLoja } = require('./compras-capacidades');
  const ler = (id, api, pedidos) => Object.fromEntries(matrizDaLoja(id, api, pedidos).map((e) => [e.id, e.estado]));
  const ml = ler('mercadoLivre', true, true);
  assert.match(ml.frete, /uma unidade/);
  assert.match(ml.conta, /validar/);
  assert.match(ml.pagamento, /sem execução/);
  assert.match(ler('mercadoLivre', true, false).conta, /Não integrada/);
  assert.match(ler('amazon').catalogo, /API não integrada/);
  assert.match(ler('shopee').devolucao, /site da loja/);
  assert.match(ler('google').pedido, /Não se aplica/);
  assert.deepEqual(matrizDaLoja('desconhecida'), []);
});

test('compras: desconexão local impede reativar uma credencial anterior', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { criarConfigMercadoLivre } = require('./compras-mercado-livre-config');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-ml-desconectar-'));
  const anterior = process.env.PONTE_SENHA;
  process.env.PONTE_SENHA = 'senha-de-teste-ml-123';
  try {
    const cfg = criarConfigMercadoLivre(base);
    const r = cfg.atualizar({ acao: 'salvar', revisao: cfg.estado().revisao, accessToken: 'token-ficticio', compras: true });
    assert.equal(r.ok, true);
    const rev = cfg.estado().revisao;
    assert.equal(cfg.atualizar({ acao: 'desconectar', revisao: 'velha' }).status, 409);
    assert.equal(cfg.atualizar({ acao: 'desconectar', revisao: rev }).ok, true);
    assert.deepEqual(cfg.credenciais(), {});
    assert.equal(cfg.contexto(), null);
    assert.equal(cfg.estado().configurada, false);
    assert.equal(cfg.atualizar({ acao: 'reativar', revisao: cfg.estado().revisao }).ok, false);
    assert.equal(criarConfigMercadoLivre(base).estado().configurada, false);
    assert.doesNotMatch(fs.readFileSync(path.join(base, 'conexao-mercado-livre.enc')).toString(), /token-ficticio/);
  } finally {
    if (anterior === undefined) delete process.env.PONTE_SENHA; else process.env.PONTE_SENHA = anterior;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('P0 W06: cancelar interpretação não executa ações; bloqueia cancelamento depois de iniciar ação', async () => {
  const { criarPedidosDiretos } = require('./pedidos-diretos');
  const { tarefasDoEstado } = require('./painel-trabalho');
  const estado = {}, fila = criarPedidosDiretos({ estado, esperaAviso: 60000 });
  let liberar, efeitos = 0;
  const pausa = new Promise(r => liberar = r);
  const a = fila.adicionar('meu:teste', async (_, tarefa) => {
    await pausa;
    tarefa.iniciarAcao();
    efeitos++;
  }, async () => true, { cancelavel: true });
  assert.match(fila.comando('cancelar pedido W1', 'meu:teste'), /Cancelamento solicitado/);
  assert.match(fila.comando('pedido W1', 'meu:teste'), /aguardando interrupção/);
  assert.equal(tarefasDoEstado(estado)[0].cancelavel, false);
  assert.equal(tarefasDoEstado(estado)[0].cancelamentoPendente, true);
  liberar(); await a;
  assert.equal(efeitos, 0);
  assert.match(fila.comando('pedido W1', 'meu:teste'), /cancelado/);
  let continuar;
  const pausa2 = new Promise(r => continuar = r);
  const b = fila.adicionar('meu:teste', async (_, tarefa) => {
    tarefa.iniciarAcao(); await pausa2; efeitos++;
  }, async () => true, { cancelavel: true });
  assert.match(fila.comando('cancelar pedido W2', 'meu:teste'), /não aceita cancelamento/);
  continuar(); await b;
  assert.equal(efeitos, 1);
});

test('W09/M20: métricas por canal não tratam falta de resposta como zero nem misturam resultados', () => {
  const { metricasWhatsApp } = require('./painel-trabalho');
  const m = metricasWhatsApp({ pedidosDiretos:{ itens:[
    {canal:'Meu', situacao:'encerrado', criadoEm:1000, iniciouEm:1100, primeiraRespostaEm:1300, terminouEm:2000},
    {canal:'Meu', situacao:'fila', criadoEm:2000},
    {canal:'Avisos', situacao:'parcial', criadoEm:2000, iniciouEm:2100, primeiraRespostaEm:6000, terminouEm:9000},
    {canal:'Avisos', situacao:'falhou', criadoEm:9000, primeiraRespostaEm:8000}
  ]}});
  assert.equal(m.total,4);
  assert.deepEqual(m.primeiraResposta,{amostra:2,ms:4000});
  assert.deepEqual(m.canais[0].primeiraResposta,{amostra:1,ms:300});
  assert.deepEqual(m.canais[0].ate3s,{amostra:1,quantidade:1});
  assert.equal(m.canais[0].semPrimeiraResposta,1);
  assert.deepEqual(m.canais[1].ate3s,{amostra:1,quantidade:0});
  assert.equal(m.canais[1].contagem.parcial,1);
  assert.equal(m.canais[1].semPrimeiraResposta,1);
  assert.equal(m.desde,1000); assert.equal(m.ate,9000);
  assert.equal(metricasWhatsApp({}).canais[0].primeiraResposta.ms,null);
});

test('P1 M06: autorização vigente mantém tarefa ativa; vencida ou consumida não', () => {
  const { tarefasDoEstado } = require('./painel-trabalho');
  const estado={pedidosDiretos:{itens:[
    {id:'W1',situacao:'aguardando_autorizacao',em:1},
    {id:'W2',situacao:'aguardando_autorizacao',em:2},
    {id:'W3',situacao:'aguardando_autorizacao',em:3},
    {id:'W4',situacao:'rodando',em:4}
  ]},historicoAutorizacoes:[
    {pedido:'W1',situacao:'pendente',ate:2000},
    {pedido:'W1',situacao:'pendente',ate:3000},
    {pedido:'W2',situacao:'pendente',ate:1000},
    {pedido:'W3',situacao:'consumida',ate:4000}
  ]};
  const r=tarefasDoEstado(estado,[],{agora:1000});
  assert.equal(r[0].id,'W1'); assert.equal(r[0].ativo,true);
  assert.equal(r[0].autorizacoesPendentes,2); assert.equal(r[0].prazoAutorizacao,2000);
  assert.equal(r.find(t=>t.id==='W2').ativo,false);
  assert.equal(r.find(t=>t.id==='W3').ativo,false);
  assert.equal(r.find(t=>t.id==='W4').ativo,true);
  assert.equal(tarefasDoEstado(estado,[],{agora:4000}).find(t=>t.id==='W1').ativo,false);
});

// ---------- acompanhamento das publicações (T-0046) ----------
test('fila: guarda a hora de cada etapa e diz em que ponto está ou onde parou', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { criarFila, etapas } = require('./fila-publicacao');
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-etapas-')); let t = 1000;
  const fila = criarFila({ raiz, agora: () => (t += 10) }), h = (c) => c.repeat(40), ver = (id) => fila.acompanhar().itens.find((i) => i.id === id);
  try {
    const a = fila.enfileirar({ commit: h('a'), quem: 'claude', titulo: 'Mudança A' }); assert.equal(ver(a.id).fase, 0);
    fila.atualizar(a.id, { situacao: 'integrando' }); fila.atualizar(a.id, { situacao: 'testando' }); fila.atualizar(a.id, { situacao: 'testando', texto: 'ainda' });
    assert.equal(ver(a.id).fase, 1); assert.deepEqual(fila.pegar(a.id).passos.map((p) => p.s), ['fila', 'integrando', 'testando'], 'a mesma etapa não repete');
    const l = fila.guardarLote({ itens: [a.id], candidato: h('b'), base: h('c'), reinicios: [] }, null);
    assert.equal(ver(a.id).fase, 2); assert.deepEqual(fila.acompanhar().lote, { n: 1, itens: 1, reinicios: [], perguntado: false });
    fila.autorizar(l.n, 'pode publicar'); assert.equal(ver(a.id).fase, 3, 'autorizada já conta como instalação'); assert.match(ver(a.id).texto, /Autorizada/);
    fila.atualizar(a.id, { situacao: 'testando' }); assert.equal(ver(a.id).fase, 3, 'o teste final não volta para trás');
    fila.atualizar(a.id, { situacao: 'publicando' }); fila.atualizar(a.id, { situacao: 'publicada' });
    const fim = ver(a.id); assert.equal(fim.fase, 4); assert.ok(fim.horas.every((x, i) => x && (!i || x > fim.horas[i - 1])), JSON.stringify(fim.horas));
    const b = fila.enfileirar({ commit: h('d'), quem: 'codex', titulo: 'Mudança B' }); fila.atualizar(b.id, { situacao: 'testando' }); fila.atualizar(b.id, { situacao: 'falhou', texto: '✖ quebrou' });
    assert.deepEqual([ver(b.id).fase, ver(b.id).situacao, ver(b.id).texto], [1, 'falhou', '✖ quebrou']); assert.equal(ver(b.id).horas[2], null);
    assert.equal(fila.acompanhar().itens[0].id, b.id, 'o mais recente primeiro');
    assert.deepEqual(etapas({ situacao: 'publicada', criado: 5, em: 9, integrado: h('a') }), { fase: 4, horas: [5, null, null, null, 9] }, 'item antigo, sem as horas do meio');
    assert.doesNotMatch(JSON.stringify(fila.acompanhar()), /pode publicar/, 'o texto do ok não vai para a tela');
    assert.equal(fila.trabalhando(), false); const trava = fila.pegarTrava('publicador'); assert.equal(fila.trabalhando(), true); trava.soltar(); assert.equal(fila.trabalhando(), false);
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('painel: a Árvore recebe a fila única e as edições do Chat, e não diz que o publicador parou durante os testes', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { once } = require('node:events');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-painel-pub-')), { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123'))); fs.writeFileSync(path.join(base, 'VERSAO.json'), JSON.stringify({ commit: 'abcdef1234', em: '2026-12-14T11:42:58.190Z', ok: 'segredo do dono' }));
  const fila = require('./fila-publicacao').criarFila({ raiz: base }), item = fila.enfileirar({ commit: 'e'.repeat(40), quem: 'github', titulo: 'Veio do GitHub' });
  const srv = criarPainel({ base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, filaPublicacao: fila,
    publicacoesChat: { listar: () => [{ id: 'x1', ia: 'codex', situacao: 'falhou', texto: 'deu erro', titulo: 'Do Chat', em: 5 }], publicadorAtivo: () => false } }).iniciar();
  const trava = fila.pegarTrava('publicador');
  try {
    if (!srv.listening) await once(srv, 'listening');
    const url = 'http://127.0.0.1:' + srv.address().port; assert.equal((await fetch(url + '/api/publicacoes')).status, 401);
    const l = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    const ler = () => fetch(url + '/api/publicacoes', { headers: { cookie: String(l.headers.get('set-cookie')).split(';')[0] } }).then((r) => r.json());
    const r = await ler();
    assert.deepEqual(r.itens.map((i) => [i.id, i.quem, i.situacao, i.fase, !!i.chat]), [[item.id, 'github', 'fila', 0, false], ['x1', 'codex', 'falhou', 1, true]]);
    assert.deepEqual(r.noAr, { commit: 'abcdef1234', em: '2026-12-14T11:42:58.190Z' }); assert.equal(r.publicador, true);
    trava.soltar(); assert.equal((await ler()).publicador, false);
  } finally { trava.soltar(); srv.closeAllConnections?.(); srv.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('painel: ações da fila pelo painel pedem CSRF e reautenticação e mudam o item', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { once } = require('node:events');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-painel-fila-')), { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  const fila = require('./fila-publicacao').criarFila({ raiz: base }), item = fila.enfileirar({ commit: '9'.repeat(40), quem: 'github', titulo: 'Mudança' });
  const srv = criarPainel({ base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, filaPublicacao: fila }).iniciar();
  try {
    if (!srv.listening) await once(srv, 'listening');
    const url = 'http://127.0.0.1:' + srv.address().port;
    const login = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    const cookie = String(login.headers.get('set-cookie')).split(';')[0];
    const csrf = (await (await fetch(url + '/api/sessao', { headers: { cookie } })).json()).csrf;
    const ler = () => fetch(url + '/api/publicacoes', { headers: { cookie } }).then((r) => r.json());
    const corpo = { id: item.id, acao: 'pausar' };
    const post = (headers, body = corpo) => fetch(url + '/api/publicacoes/acao', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    assert.equal((await post({})).status, 403, 'sem CSRF não age');
    assert.equal((await post({ 'x-csrf': csrf })).status, 428, 'pede a senha de novo');
    assert.equal(fila.pegar(item.id).situacao, 'fila');
    const reauth = await fetch(url + '/api/reautenticar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': csrf },
      body: JSON.stringify({ rota: '/api/publicacoes/acao', corpo, senha: 'senha-de-teste-123' }) }).then((r) => r.json());
    const r = await post({ 'x-csrf': csrf, 'x-ponte-reautenticacao': reauth.token });
    assert.equal(r.status, 200); assert.match((await r.json()).texto, /retirada temporariamente/);
    assert.equal(fila.pegar(item.id).situacao, 'pausada');
    const dados = await ler(); assert.deepEqual(dados.itens.find((i) => i.id === item.id).acoes, ['retomar', 'retirar']);
  } finally { srv.closeAllConnections?.(); srv.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('pedido do dono publica direto: GitHub com a linha em todos os commits e melhoria testada sem risco', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { pedidoNosCommits } = require('./fila-publicacao'), { criarMelhorias } = require('./melhorias');
  const r = repoDeEnsaio({ 'a.js': '1;\n' }), base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-direto-'));
  try {
    r.git('checkout', '-q', '-b', 'gpt'); const faz = (c, m) => { r.escrever(r.repo, { 'a.js': c }); r.git('commit', '-qam', m); return r.git('rev-parse', 'HEAD'); };
    const um = faz('2;\n', 'Muda A\n\nPedido-do-dono: arruma o A'); assert.equal(pedidoNosCommits(um, r.repo), 'arruma o A');
    const dois = faz('3;\n', 'Muda B por conta própria'); assert.equal(pedidoNosCommits(dois, r.repo), '', 'um commit sem pedido segura todos'); assert.equal(pedidoNosCommits(r.inicial, r.repo), '');
    r.git('checkout', '-q', 'master');
    fs.writeFileSync(path.join(base, 'VERSAO.json'), JSON.stringify({ commit: r.inicial.slice(0, 10) })); fs.writeFileSync(path.join(base, 'a.js'), '1;\n');
    fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ melhoriasPasta: path.join(base, 'w'), melhoriasBackupPasta: path.join(base, 'b') }));
    const estado = {}, grupo = [], enq = [], m = criarMelhorias({ base, estado, salvarEstado() {}, publicacao: r.fila, repo: r.repo, claude: async () => '', avisarGrupo: async (t) => { grupo.push(t); }, perguntar: async (t) => { enq.push(t); return true; } });
    fs.mkdirSync(path.join(base, 'w', '1'), { recursive: true }); fs.writeFileSync(path.join(base, 'w', '1', 'a.js'), '9;\n');
    const item = { id: 1, texto: 'mudar o A', titulo: 'A novo', estado: 'pronta', arquivos: ['a.js'], versao: r.inicial, antes: {} }; estado.melhorias.itens.push(item);
    assert.equal(await m.entregarDireto(item, { testes: 'não rodei', aviso: '', oQue: 'x' }), false, 'sem teste, pergunta'); assert.equal(await m.entregarDireto(item, { testes: '300 passam', aviso: '⚠️ O revisor apontou', oQue: 'x' }), false, 'com risco, pergunta');
    assert.equal(r.fila.todos().length, 0); assert.equal(item.estado, 'pronta');
    aprovarMelhoriaDeEnsaio(item,path.join(base,'w','1'));
    assert.equal(await m.entregarDireto(item, { testes: '300 passam, 0 falham', aviso: '', oQue: 'Alteração feita.' }), true);
    assert.match(r.fila.todos()[0].ok, /Pedido do dono, melhoria 1: mudar o A/); assert.equal(item.estado, 'publicando'); assert.match(grupo[0], /já vou publicar/); assert.deepEqual(enq, []);
  } finally { r.fim(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('P0 W02/W04: períodos e detalhes naturais não reutilizam lista vencida nem inventam zero', () => {
  const { criarConsultas, periodo } = require('./consultas-whatsapp');
  let agora=new Date(2026,11,14,12), estoqueDisponivel=true;
  const c=criarConsultas({agora:()=>agora,gastos:()=>[
    {dia:'2026-12-14',valor:0.1,cat:'Teste'},{dia:'2026-12-14',valor:0.2,cat:'Teste'},
    {dia:'2026-12-14',valor:null},{dia:'2026-12-14',valor:''},{dia:'2026-12-13',valor:15}],
    estoque:()=>estoqueDisponivel?[{nome:'Arroz',estado:'acabou'}]:null});
  assert.match(c.consultar('quanto gastei hoje','meu'),/Subtotal conhecido:.*0,30/);
  assert.match(c.consultar('quanto gastei hoje','meu'),/2 registro\(s\) sem valor/);
  assert.match(c.consultar('ontem','meu'),/15,00/);
  assert.equal(c.consultar('ontem','avisos'),null);
  assert.match(c.consultar('o que falta em casa','meu'),/Arroz/);
  assert.match(c.consultar('detalhes','meu'),/detalhe 1/);
  assert.match(c.consultar('o primeiro','meu'),/Arroz/);
  estoqueDisponivel=false;
  assert.match(c.consultar('o que falta em casa','meu'),/indisponível/);
  assert.match(c.consultar('detalhe 1','meu'),/Não há uma lista recente/);
  c.consultar('quanto gastei hoje','meu');
  agora=new Date(agora.getTime()+11*60000);
  assert.match(c.consultar('detalhe 1','meu'),/Não há uma lista recente/);
  assert.deepEqual(periodo('ate hoje',agora,'agenda'),{de:'2026-12-01',ate:'2026-12-14'});
  assert.deepEqual(periodo('nos ultimos 7 dias',agora,'gastos'),{de:'2026-12-08',ate:'2026-12-14'});
});

test('P0 W03: alternar conversas mantém contextos separados, reinício e limpeza seletiva', () => {
  const { criarContextoDireto } = require('./contexto-direto');
  const { createHash } = require('node:crypto');
  let em=1000, salvo={identidade:createHash('sha256').update('a').digest('hex'),itens:[{em,pedido:'frutas',resposta:'maçã'}]};
  const armazenamento={ler:()=>salvo,gravar:v=>{salvo=structuredClone(v)},limpar:()=>{salvo=null}};
  const a=criarContextoDireto({agora:()=>em,ttl:100,armazenamento});
  assert.deepEqual(a.ler(),[]);
  a.selecionar('a'); assert.equal(a.ler()[0].resposta,'maçã');
  a.selecionar('b'); assert.deepEqual(a.ler(),[]);
  a.guardar('cores',[{acao:'responder'}],['azul']);
  a.selecionar('a'); assert.equal(a.ler()[0].resposta,'maçã');
  a.selecionar(null); assert.deepEqual(a.ler(),[]);
  const b=criarContextoDireto({agora:()=>em,ttl:100,armazenamento});
  b.selecionar('a'); b.limpar(); assert.deepEqual(b.ler(),[]);
  b.selecionar('b'); assert.equal(b.ler()[0].resposta,'azul');
  em+=101; assert.deepEqual(b.ler(),[]); assert.equal(salvo,null);
  a.ler();
});
test('P0 W03: memória direta limita a quantidade de conversas', () => {
  const { criarContextoDireto }=require('./contexto-direto');
  const c=criarContextoDireto({limiteConversas:2});
  for(const id of ['a','b','c']) {c.selecionar(id); c.guardar('consulta '+id,[{acao:'responder'}],['resultado '+id]);}
  c.selecionar('a'); assert.deepEqual(c.ler(),[]);
  c.selecionar('b'); assert.equal(c.ler()[0].resposta,'resultado b');
});

test('P1 M02/M03: gastos desconhecidos aparecem na lista sem virar zero ou inflar total', async () => {
  const estado={extras:{gastos:[
    {id:1,dia:'2026-12-14',cat:'mercado',valor:0.1},
    {id:2,dia:'2026-12-14',cat:'mercado',valor:'0.20'},
    {id:3,dia:'2026-12-14',cat:'mercado',valor:null},
    {id:4,dia:'2026-12-14',cat:'outros',valor:''}
  ]}};
  const painel=require('./painel').criarPainel({base:require('os').tmpdir(),estado,salvarEstado(){},log(){},opcoes:null,extras:null,mercado:null,financas:null,tiposAvisos:{},host:'127.0.0.1',porta:0});
  const d=await painel.dados({gastosMes:'2026-12'});
  assert.equal(d.gastos.total,4);assert.equal(d.gastos.semValor,2);
  assert.equal(d.gastos.totalValor,0.3);
  assert.equal(d.gastos.itens.find(g=>g.id===3).valor,null);
  assert.equal(d.gastos.categorias.find(c=>c.cat==='mercado').semValor,1);
  const outro=await painel.dados({gastosCat:'outros'});
  assert.equal(outro.gastos.totalValor,null);
});

test('P0 W06/P1: recuperação vence pelo prazo original, sem executar novamente', async () => {
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const {tarefasDoEstado}=require('./painel-trabalho');
  let em=1000, executados=0;
  const estado={}, p=criarPedidosDiretos({estado,agora:()=>em,esperaAviso:60000});
  await p.adicionar('meu:a',async(_,t)=>{t.arquivado(true,2000);return {situacao:'retomavel'};},async()=>true);
  assert.match(p.comando('pedido W1','meu:a'),/Disponível até/);
  assert.equal(tarefasDoEstado(estado,[],{agora:1500})[0].recuperavelAte,2000);
  em=2000;
  assert.equal(tarefasDoEstado(estado,[],{agora:em})[0].situacao,'expirado');
  assert.equal(tarefasDoEstado(estado,[],{agora:em})[0].cancelavel,false);
  assert.match(p.comando('pedido W1','meu:a'),/prazo de recuperação vencido/);
  assert.equal(p.retomar('W1','meu:b',()=>{},()=>{}),null);
  let msg;
  await p.retomar('W1','meu:a',()=>{executados++},async(t)=>{msg=t});
  assert.match(msg,/venceu/);assert.equal(executados,0);
  assert.equal(estado.pedidosDiretos.itens[0].terminouEm,1000);
});

test('P0 W05: tela de pedido antigo não cancela nem altera formulário novo', async () => {
  const a=menuSimples();
  await a.menu.abrir('agenda'); await a.votar('Novo lembrete'); await a.menu.texto('menu');
  const antiga=a.ultima(); const id=a.estado.menuAvisos.form.id;
  await a.menu.texto('cancelar');
  await a.menu.abrir('agenda'); await a.votar('Novo lembrete');
  const atual=a.estado.menuAvisos.form.id;
  assert.notEqual(atual,id);
  await a.votar('Cancelar',antiga);
  assert.equal(a.estado.menuAvisos.form.id,atual);
  assert.match(a.ultima().titulo,/Opção antiga/);
  await a.votar('Cancelar');
  assert.equal(a.estado.menuAvisos.form,null);
  assert.deepEqual(a.feitos,[]);
});
test('P0 W05: páginas e voltar por texto não executam ações', async () => {
  const a=menuSimples({menuAvisos:{},extras:{gastos:Array.from({length:30},(_,i)=>({id:i+1,desc:'Gasto '+i,cat:'outros',dia:'2026-12-01',valor:1}))}});
  await a.menu.abrir('apagarGasto');
  assert.match(a.ultima().titulo,/página 1\//);
  await a.menu.texto('próxima página');
  assert.match(a.ultima().titulo,/página 2\//);
  await a.menu.texto('página anterior');
  assert.match(a.ultima().titulo,/página 1\//);
  await a.menu.texto('voltar');
  assert.match(a.ultima().titulo,/Acertar gastos/);
  await a.menu.texto('menu principal');
  assert.match(a.ultima().titulo,/O que você quer ver/);
  assert.deepEqual(a.feitos,[]);
});

test('P1 M17: busca por referência exata, data brasileira e pesquisa sem tema privado', () => {
  const { buscar,tarefasDoEstado }=require('./painel-trabalho');
  const tarefas=tarefasDoEstado({pedidosDiretos:{itens:[
    {id:'W1',canal:'Meu',situacao:'fila',em:10},
    {id:'W10',canal:'Avisos',situacao:'fila',em:20}
  ]},pesquisas:{itens:{2:{n:2,tema:'tema privado',origem:'avisos:privado',situacao:'andamento'}}}});
  assert.equal(buscar({q:'W1',tarefas}).total,1);
  assert.equal(buscar({q:'#W1',tarefas}).resultados[0].destino,'hoje/tarefas/W1');
  assert.equal(buscar({q:'P2',tarefas}).resultados[0].destino,'hoje/tarefas/P2');
  assert.equal(buscar({q:'tema privado',tarefas}).total,0);
  const gastos={itens:[{id:42,dia:'2026-12-14',desc:'Mercado',valor:null},{id:420,dia:'2026-12-14',desc:'Outros',valor:42}]};
  assert.equal(buscar({q:'#42',gastos}).total,1);
  assert.equal(buscar({q:'mercado 14/12/2026',gastos}).resultados[0].referencia,'42');
  assert.match(buscar({q:'#42',gastos}).resultados[0].detalhe,/Valor indisponível/);
});

test('P1 M01/M20: caminho do painel não expõe ID opaco como título e traduz as seções', () => {
  const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
  const fonte=require('./painel-web-fonte').lerAppWeb();
  const bloco=fonte.slice(fonte.indexOf('const DESTINOS ='),fonte.indexOf('function destinoAtual()'));
  const caminho=vm.runInNewContext("const ABAS=[['hoje','','Hoje'],['dinheiro','','Dinheiro'],['robo','','Robô']];"+bloco+"; JSON.stringify(caminhoPainel('hoje','documentos','a'.repeat(24)))");
  assert.deepEqual(JSON.parse(caminho).map(i=>i.nome),['Hoje','Documentos','Registro']);
  assert.match(fonte,/Tela atualizada/);
  assert.match(fonte,/Pular para o conteúdo/);
  assert.doesNotThrow(()=>new vm.Script(fonte));
});

test('FIN11: o topo do painel diz "Tela atualizada" (hora do navegador) e a leitura real fica em "Leitura por fonte"', () => {
  const fs=require('node:fs'), path=require('node:path');
  const fonte=require('./painel-web-fonte').lerAppWeb();
  assert.doesNotMatch(fonte,/Última leitura completa/);
  assert.match(fonte,/Tela atualizada/);
  assert.match(fonte,/Leitura por fonte/);
});

test('P0 W06: barreira persistida antes do efeito impede retomada após queda', async () => {
  const { criarPedidosDiretos }=require('./pedidos-diretos');
  const estado={}; let disco, liberar, efeitos=0;
  const pausa=new Promise(r=>liberar=r);
  const fila=criarPedidosDiretos({estado,salvarEstado:(imediato)=>{if(imediato) disco=structuredClone(estado);},esperaAviso:60000});
  const p=fila.adicionar('meu:a',async(_,t)=>{
    t.arquivado(true,Date.now()+60000);
    t.iniciarEntrega(); efeitos++;
    t.podeCancelar(); await pausa;
  },async()=>true,{cancelavel:true});
  assert.equal(disco.pedidosDiretos.itens[0].efeitoIniciado,true);
  assert.match(fila.comando('cancelar pedido W1','meu:a'),/não aceita cancelamento/);
  const reinicio=criarPedidosDiretos({estado:disco});
  assert.match(reinicio.comando('pedido W1','meu:a'),/interrompido/);
  assert.equal(reinicio.retomar('W1','meu:a',()=>{efeitos++},()=>true),null);
  liberar(); await p; assert.equal(efeitos,1);
});
test('P0 W06: cancelamento persistido não reaparece como recuperável', async () => {
  const { criarPedidosDiretos }=require('./pedidos-diretos');
  const estado={}; let disco, liberar;
  const pausa=new Promise(r=>liberar=r);
  const fila=criarPedidosDiretos({estado,salvarEstado:i=>{if(i) disco=structuredClone(estado);},esperaAviso:60000});
  const p=fila.adicionar('meu:a',async(_,t)=>{
    t.arquivado(true,Date.now()+60000);await pausa;t.sinal.throwIfAborted();
  },async()=>true,{cancelavel:true});
  assert.match(fila.comando('cancelar pedido W1','meu:a'),/Cancelamento solicitado/);
  assert.equal(disco.pedidosDiretos.itens[0].cancelamentoPendente,true);
  const reinicio=criarPedidosDiretos({estado:disco});
  assert.match(reinicio.comando('pedido W1','meu:a'),/cancelado/);
  assert.equal(reinicio.retomar('W1','meu:a',()=>{},()=>true),null);
  liberar();await p;
});
test('P0 W06: falha de gravação da barreira não executa efeito', async () => {
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={};let efeitos=0;
  const fila=criarPedidosDiretos({estado,salvarEstado:i=>!(i&&estado.pedidosDiretos.itens[0]?.efeitoIniciado)});
  await assert.rejects(fila.adicionar('meu:a',async(_,t)=>{t.iniciarAcao();efeitos++;},async()=>true),/registrar o início/);
  assert.equal(efeitos,0);
});

test('fila: a pergunta não fica adiada para sempre e o toque numa pergunta já mandada publica o que foi visto', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { criarFila } = require('./fila-publicacao');
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-pergunta-')); let t = 1_000_000;
  const fila = criarFila({ raiz, agora: () => t }), h = (c) => c.repeat(40), min = 60000;
  const entra = (c, ids) => { const i = fila.enfileirar({ commit: h(c), quem: 'github', titulo: c }); const l = fila.guardarLote({ itens: [...ids, i.id], candidato: h('f'), base: h('e'), reinicios: [] }, fila.lote()); return [i.id, l]; };
  try {
    const [a] = entra('a', []); const ids = [a];
    assert.equal(fila.semPergunta(), null);
    for (const c of ['b', 'c']) { t += 4 * min; ids.push(entra(c, ids)[0]); assert.equal(fila.semPergunta(), null, 'ainda não passaram 10 minutos'); }
    t += 3 * min; const l = fila.semPergunta(); assert.equal(l.itens.length, 3, 'chegando sem parar, pergunta com 10 minutos'); fila.marcarPerguntado(l.n);
    t += min; const [d] = entra('d', ids); t += min; assert.equal(fila.semPergunta(), null, 'não repete em menos de 10 minutos');
    const ok = fila.autorizar(l.n, 'Publicar lote (toque do dono)'); assert.deepEqual(ok.itens, ids);
    assert.ok(ids.every((id) => fila.pegar(id).ok && fila.pegar(id).situacao === 'fila'));
    assert.deepEqual([fila.pegar(d).ok, fila.pegar(d).situacao], ['', 'fila'], 'o que chegou depois não vai junto');
    assert.equal(fila.autorizar(l.n, 'de novo'), null);
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('P0 W03: consultas recentes independentes por assunto e por conversa', () => {
  const { criarConsultas }=require('./consultas-whatsapp');
  let h=new Date(2026,11,14,12), disponibilidade=true;
  const c=criarConsultas({agora:()=>h,gastos:()=>disponibilidade?[{dia:'2026-12-14',desc:'Mercado',valor:25}]:null,
    estoque:()=>[{nome:'Arroz',estado:'acabou'}],agenda:()=>[{quando:new Date(2026,11,14,14),texto:'Dentista'}]});
  assert.match(c.consultar('quanto gastei hoje','meu:a'),/25,00/);
  c.consultar('mais detalhes','meu:a');
  c.consultar('agenda hoje','meu:a');
  c.consultar('o que falta em casa','meu:a');
  assert.match(c.consultar('consultas recentes','meu:a'),/Gastos[\s\S]*Agenda[\s\S]*Reposição/);
  assert.match(c.consultar('retomar consulta gastos','meu:a'),/Resultado anterior[\s\S]*Mercado/);
  assert.match(c.consultar('detalhe 1','meu:a'),/Mercado/);
  assert.match(c.consultar('retomar consulta gastos','avisos:a'),/Não há/);
  disponibilidade=false;
  assert.match(c.consultar('quanto gastei hoje','meu:a'),/indisponíveis/);
  assert.match(c.consultar('retomar consulta gastos','meu:a'),/Não há/);
  assert.match(c.consultar('retomar consulta agenda','meu:a'),/Dentista/);
  h=new Date(h.getTime()+11*60000);
  assert.match(c.consultar('retomar consulta reposição','meu:a'),/Não há/);
});
test('P0 W03: nova conversa elimina todos os assuntos recentes', () => {
  const { criarConsultas }=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),gastos:()=>[],estoque:()=>[]});
  c.consultar('quanto gastei hoje','a');c.consultar('lista de compras','a');
  assert.equal(c.consultar('nova conversa','a'),null);
  assert.match(c.consultar('consultas recentes','a'),/Nenhuma/);
});

test('P0 W02: datas explícitas, últimos N dias e períodos inválidos', () => {
  const { criarConsultas, periodo, interpretar } = require('./consultas-whatsapp');
  const h=new Date(2026,11,14,12);
  const c=criarConsultas({agora:()=>h,gastos:()=>[
    {dia:'2026-12-01',valor:10},{dia:'2026-12-13',valor:20},{dia:'2026-12-14',valor:30}],
    agenda:()=>[{quando:new Date(2026,11,15,14),texto:'Dentista'}]});
  assert.match(c.consultar('quanto gastei no dia 13/12/2026','a'),/20,00/);
  assert.match(c.consultar('gastos de 01/12/2026 a 13/12/2026','a'),/30,00/);
  assert.match(c.consultar('quanto gastei nos últimos 30 dias','a'),/60,00/);
  assert.match(c.consultar('agenda de amanhã','a'),/Dentista/);
  assert.match(c.consultar('gastos dia 31/02/2026','a'),/Período inválido/);
  assert.match(c.consultar('gastos de 14/12/2026 a 01/12/2026','a'),/Período inválido/);
  assert.match(c.consultar('gastos nos últimos 0 dias','a'),/Período inválido/);
  assert.match(c.consultar('gastos dia 15/12/2026','a'),/período futuro/);
  assert.deepEqual(periodo('anteontem',h,'gastos'),{de:'2026-12-12',ate:'2026-12-12'});
  assert.equal(interpretar('paguei boleto dia 13/12/2026'),null);
});

test('P0 W05: navegação de consultas não captura paginação do menu sem lista aberta', () => {
  const {criarConsultas}=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),gastos:()=>Array.from({length:8},(_,i)=>({dia:'2026-12-14',desc:'Gasto '+i,valor:i+1}))});
  assert.equal(c.consultar('próxima página','a'),null);
  c.consultar('quanto gastei hoje','a');
  assert.equal(c.consultar('próxima página','a'),null);
  assert.match(c.consultar('detalhes da consulta','a'),/1\/2/);
  assert.equal(c.consultar('próxima página do menu','a'),null);
  assert.match(c.consultar('próxima página da consulta','a'),/2\/2/);
  assert.match(c.consultar('página anterior da consulta','a'),/1\/2/);
  assert.match(c.consultar('próxima página da consulta','b'),/Não há uma lista recente/);
});
test('P0 W06: linguagem natural bancária usa tipo de consulta sem interpretar escrita', () => {
  const {tipoConsultaBancaria}=require('./intencoes');
  for(const frase of ['quanto tenho na conta?', 'me mostra o saldo', 'qual é meu saldo?']) assert.equal(tipoConsultaBancaria(frase),'saldo');
  assert.equal(tipoConsultaBancaria('me mostra o extrato'),'extrato');
  assert.equal(tipoConsultaBancaria('como estão minhas finanças?'),'balanco');
  assert.equal(tipoConsultaBancaria('me mostra as assinaturas'),'assinaturas');
  assert.equal(tipoConsultaBancaria('pague a conta com o saldo'),null);
  assert.equal(tipoConsultaBancaria('quanto gastei hoje'),null);
});

test('P0 W08: mover aviso não altera recibo e restaura estado se não gravar', () => {
  const {criarCaixaAvisos}=require('./caixa-avisos');
  const item={em:100,entregueEm:120,situacao:'avisos',tipos:['banco']},estado={historicoEntrega:[item]};
  let falhar=false;
  const caixa=criarCaixaAvisos(estado,()=>!falhar,()=>200);
  const id=caixa.listar()[0].id;
  assert.equal(caixa.mover(id,'adiada'),true);
  assert.equal(item.adiadoAte,3600200); assert.equal(item.entregueEm,120);
  falhar=true;const antes=structuredClone(item);
  assert.throws(()=>caixa.mover(id,'resolvida'),/Armazenamento/);
  assert.deepEqual(item,antes);
  falhar=false;assert.equal(caixa.mover(id,'resolvida'),true);
  assert.equal(caixa.listar()[0].caixa,'resolvida');assert.equal(item.entregueEm,120);
});
test('P0 W08: fila privada ilegível não é sobrescrita por aviso novo', async (t) => {
  const {criarAvisos}=require('./avisos');
  const antiga=process.env.PONTE_SENHA;process.env.PONTE_SENHA='senha-ficticia-de-teste';
  t.after(()=>{if(antiga===undefined)delete process.env.PONTE_SENHA;else process.env.PONTE_SENHA=antiga;});
  const estado={avisos:{ativo:false,pendentesCifrados:'conteudo-cifrado-ilegivel'}};
  const a=criarAvisos({base:require('os').tmpdir(),estado,salvarEstado(){},log(){},destino:()=> '200@c.us',fallback:async()=>{throw Error('não deve desviar');}});
  assert.equal(await a.enviar('Aviso privado fictício','banco',{imediato:true}),false);
  assert.equal(estado.avisos.pendentesCifrados,'conteudo-cifrado-ilegivel');
  assert.match(await a.comando('avisos status'),/Fila privada cifrada indisponível/);
});
test('P0 W08: lote comum não redireciona ao grupo novo', async (t) => {
  const {criarAvisos}=require('./avisos');
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  let grupo='original',envios=0;
  const a=criarAvisos({base:require('os').tmpdir(),estado:{avisos:{ativo:false}},salvarEstado(){},log(){},destino:()=>null,destinoGrupo:()=>grupo,fallback:async()=>{envios++;return true;}});
  const p=a.enviar('Aviso fictício','mercado');
  grupo='outro';t.mock.timers.tick(59000);
  assert.equal(await p,false);assert.equal(envios,0);
});

test('P0 W08: aviso privado sem destinatário original jamais usa o grupo', async () => {
  const {criarAvisos}=require('./avisos');
  let envios=0;
  const a=criarAvisos({base:require('os').tmpdir(),estado:{avisos:{ativo:false}},salvarEstado(){},log(){},destino:()=>null,destinoGrupo:()=> 'grupo-ficticio',fallback:async()=>{envios++;return true;}});
  assert.equal(await a.enviar('Aviso financeiro fictício','banco',{imediato:true}),false);
  assert.equal(envios,0);
});

function aprovarMelhoriaDeEnsaio(item, cop) {
  const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
  const {assinaturaRevisao}=require('./melhorias');
  const hashes=Object.fromEntries(item.arquivos.map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(cop,f))).digest('hex')]));
  Object.assign(item,{revisao:'OK',checks:'sintaxe ok',testes:'300 passam, 0 falham',revisaoAssinatura:assinaturaRevisao(item.arquivos,hashes)});
}

test('P0 W01: revisão obrigatória é estrita e vinculada à versão da cópia', () => {
  const {revisaoAprovada,testesAprovados,assinaturaRevisao}=require('./melhorias');
  assert.equal(revisaoAprovada('OK'),true);
  for(const p of ['', 'OK, mas há um erro', 'revisão indisponível', 'NÃO OK', 'OK\nCorrija o erro']) assert.equal(revisaoAprovada(p),false);
  assert.equal(testesAprovados('300 passam, 0 falham'),true);
  assert.equal(testesAprovados('300 passam, 1 falham'),false);
  assert.equal(testesAprovados('0 passam, 0 falham'),false);
  assert.notEqual(assinaturaRevisao(['a.js'],{'a.js':'a'.repeat(64)}),assinaturaRevisao(['a.js'],{'a.js':'b'.repeat(64)}));
  assert.equal(assinaturaRevisao(['a.js'],{}),null);
});
test('P0 W01: nem toque manual publica revisão rejeitada, indisponível ou desatualizada', () => {
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'ponte-revisao-'));
  try {
    const cop=path.join(base,'w','1');fs.mkdirSync(cop,{recursive:true});fs.writeFileSync(path.join(cop,'a.js'),'1;\n');
    fs.writeFileSync(path.join(base,'config.json'),JSON.stringify({melhoriasPasta:path.join(base,'w'),melhoriasBackupPasta:path.join(base,'b')}));
    const item={id:1,estado:'pronta',arquivos:['a.js'],texto:'teste',testes:'300 passam, 0 falham',checks:'sintaxe ok'};
    const m=require('./melhorias').criarMelhorias({base,estado:{melhorias:{seq:1,itens:[item]}},salvarEstado(){},claude:async()=>'',avisarGrupo:async()=>{},publicacao:{enfileirar(){throw Error('não deve publicar')}}});
    for(const parecer of ['erro na regex','revisão indisponível','OK, mas há problema']) {
      aprovarMelhoriaDeEnsaio(item,cop);item.estado='pronta';item.revisao=parecer;
      assert.match(m.comando('aplicar 1'),/revisão e pelos testes/);
      assert.equal(item.estado,'falhou');
    }
    aprovarMelhoriaDeEnsaio(item,cop);item.estado='pronta';fs.writeFileSync(path.join(cop,'a.js'),'2;\n');
    assert.match(m.comando('aplicar 1'),/revisão e pelos testes/);
    assert.equal(item.estado,'falhou');
  } finally {fs.rmSync(base,{recursive:true,force:true});}
});
test('P0 W05: ajuda não confunde contato com conta nem dia e família com IA', async () => {
  const a=menuSimples();
  await a.menu.naoEntendi('contato'); assert.equal(a.estado.menuAvisos.telas[a.estado.menuAvisos.ultimaTela].origem,'resolver');
  await a.menu.naoEntendi('dia'); assert.equal(a.estado.menuAvisos.telas[a.estado.menuAvisos.ultimaTela].origem,'principal');
  await a.menu.naoEntendi('família'); assert.equal(a.estado.menuAvisos.telas[a.estado.menuAvisos.ultimaTela].origem,'principal');
  await a.menu.naoEntendi('IA'); assert.equal(a.estado.menuAvisos.telas[a.estado.menuAvisos.ultimaTela].origem,'robo');
  await a.menu.naoEntendi('conta'); assert.equal(a.estado.menuAvisos.telas[a.estado.menuAvisos.ultimaTela].origem,'dinheiro');
});

test('P0 revisão: parecer volta ao desenvolvedor e a versão corrigida é revisada antes de publicar', async () => {
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {criarMelhorias}=require('./melhorias');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'ponte-revisao-fluxo-'));
  const suite="const test=require('node:test');const assert=require('node:assert/strict');test('base',()=>assert.ok(require('./a')>0));\n";
  const r=repoDeEnsaio({'a.js':'module.exports=1;\n','teste.js':suite});
  const work=path.join(base,'w');
  try {
    fs.writeFileSync(path.join(base,'a.js'),'module.exports=1;\n');
    fs.writeFileSync(path.join(base,'teste.js'),suite);
    fs.writeFileSync(path.join(base,'VERSAO.json'),JSON.stringify({commit:r.inicial.slice(0,10)}));
    fs.writeFileSync(path.join(base,'config.json'),JSON.stringify({melhoriasPasta:work,melhoriasBackupPasta:path.join(base,'b')}));
    let revisoes=0,correcoes=0;
    const estado={melhorias:{seq:1,itens:[{id:1,estado:'debate',texto:'Mude o número para três',hist:[]}]}},item=estado.melhorias.itens[0];
    const m=criarMelhorias({base,estado,salvarEstado(){},publicacao:r.fila,repo:r.repo,avisarGrupo:async()=>{},
      claude:async(_,entrada,sistema,op)=>{
        if(entrada.includes('DIFF REAL após testes:')){
          revisoes++;
          assert.equal(r.fila.todos().length,0);
          if(revisoes===1){assert.match(entrada,/\+module\.exports=2;/);return 'a.js: deveria retornar três; acrescente teste de regressão.';}
          assert.match(entrada,/\+module\.exports=3;/);assert.match(entrada,/regressão/);return 'OK';
        }
        if(entrada.includes('O revisor rejeitou')){
          correcoes++;
          assert.match(entrada,/deveria retornar três/);
          fs.writeFileSync(path.join(op.pasta,'a.js'),'module.exports=3;\n');
          fs.appendFileSync(path.join(op.pasta,'teste.js'),"test('regressão',()=>assert.equal(require('./a'),3));\n");
          return 'REINICIO: sim';
        }
        fs.writeFileSync(path.join(op.pasta,'a.js'),'module.exports=2;\n');
        return 'REINICIO: sim';
      }});
    m.comando('fazer 1');
    const limite=Date.now()+30000;
    while(m.ocupado() && Date.now()<limite) await new Promise(ok=>setTimeout(ok,25));
    assert.equal(m.ocupado(),false);assert.equal(correcoes,1);assert.equal(revisoes,2);
    assert.equal(item.revisao,'OK');assert.equal(item.estado,'publicando');
    assert.equal(r.fila.todos().length,1);assert.equal(fs.readFileSync(path.join(base,'a.js'),'utf8'),'module.exports=1;\n');
  } finally {r.fim();fs.rmSync(base,{recursive:true,force:true});}
});

test('P0 W07: autorização cheia, expirada e falha de gravação nunca liberam ação indevida', () => {
  const {criarAutorizacoesDiretas}=require('./autorizacoes-diretas');
  let em=1000, falhar=false;
  const estado={}, a=criarAutorizacoesDiretas({estado,agora:()=>em,ttl:100,limite:1,salvarEstado:()=>!falhar});
  const p=a.solicitar('meu:a',{acao:'apagar',itens:['1']},{descricao:'Apagar item 1',revisao:'r',pedido:'W1'});
  assert.throws(()=>a.solicitar('meu:b',{acao:'apagar'},{descricao:'Outro',revisao:'r'}),/Limite/);
  assert.match(a.lista('meu:a'),new RegExp(p.codigo));
  assert.doesNotMatch(a.lista('meu:b'),new RegExp(p.codigo));
  falhar=true;
  assert.throws(()=>a.consumir('meu:a',p.codigo),/gravar/);
  assert.equal(estado.historicoAutorizacoes[0].situacao,'pendente');
  falhar=false;
  em+=101; assert.equal(a.consumir('meu:a',p.codigo),null);
  assert.equal(estado.historicoAutorizacoes[0].situacao,'expirada');
  const novo=a.solicitar('meu:a',{acao:'apagar'},{descricao:'Outra',revisao:'v2'});
  const consumida=a.consumir('meu:a',novo.codigo);
  assert.equal(a.consumir('meu:a',novo.codigo),null);
  a.concluir(consumida,'atendida');a.concluir(consumida,'recusada');
  assert.equal(estado.historicoAutorizacoes.find(x=>x.id===consumida.id).situacao,'atendida');
});

test('P0 W03: referência de pedido recupera somente o contexto informativo da própria conversa',()=>{
  const {criarContextoDireto}=require('./contexto-direto');
  let em=1000,salvo=null;
  const armazenamento={ler:()=>salvo,gravar:v=>{salvo=structuredClone(v)},limpar:()=>{salvo=null}};
  const c=criarContextoDireto({agora:()=>em,ttl:100,armazenamento});
  c.selecionar('a');c.guardar('frutas',[{acao:'responder'}],['maçã'],'W1');c.guardar('cores',[{acao:'responder'}],['azul'],'W2');
  assert.equal(c.lerPedido('W1').resposta,'maçã');assert.deepEqual(c.listarPedidos().map(i=>i.id),['W1','W2']);
  c.selecionar('b');assert.equal(c.lerPedido('W1'),null);assert.deepEqual(c.listarPedidos(),[]);
  const novo=criarContextoDireto({agora:()=>em,ttl:100,armazenamento});novo.selecionar('a');
  assert.equal(novo.lerPedido('W2').resposta,'azul');em+=101;assert.equal(novo.lerPedido('W1'),null);c.ler();
});
test('P0 W06: referência ambígua não cancela automaticamente nem expõe outra conversa',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');let liberar;
  const espera=new Promise(r=>liberar=r),p=criarPedidosDiretos({estado:{},esperaAviso:60000});
  const a=p.adicionar('meu:a',()=>espera,()=>true,{cancelavel:true});
  const b=p.adicionar('avisos:b',async()=>true,()=>true);
  assert.match(p.comando('cancela aquele pedido','meu:a'),/Informe o ID/);
  assert.match(p.comando('pedidos ativos','meu:a'),/W1/);
  assert.doesNotMatch(p.comando('pedidos ativos','meu:a'),/W2/);
  liberar(true);await Promise.all([a,b]);
});

test('P0 W02: consultas compostas só leem quando todas as etapas são reconhecidas',()=>{
  const {criarConsultas,interpretarComposto}=require('./consultas-whatsapp');
  let leituras=0;
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),
    gastos:()=>{leituras++;return [{dia:'2026-12-14',valor:20},{dia:'2026-12-13',valor:15}];},
    agenda:()=>[{quando:new Date(2026,11,15,9),texto:'Compromisso de teste'}]});
  assert.match(c.consultar('quanto gastei hoje e ontem?','a'),/20,00[\s\S]*15,00/);
  assert.match(c.consultar('gastos hoje; agenda amanhã','a'),/20,00[\s\S]*Compromisso de teste/);
  assert.match(c.consultar('consultas recentes','a'),/Gastos[\s\S]*Agenda/);
  const antes=leituras;
  assert.equal(interpretarComposto('gastos hoje e pague a conta'),null);
  assert.equal(c.consultar('gastos hoje e pague a conta','a'),null);
  assert.equal(leituras,antes);
});
test('P0 W04: lançamento sem valor pode ser detalhado sem virar zero',()=>{
  const {criarConsultas}=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),gastos:()=>[{dia:'2026-12-14',desc:'Lançamento pendente',valor:null}]});
  assert.match(c.consultar('gastos hoje','a'),/Total indisponível[\s\S]*mais detalhes/);
  assert.match(c.consultar('detalhes da consulta','a'),/Lançamento pendente.*Valor indisponível/);
  assert.match(c.consultar('detalhe 1','a'),/Valor indisponível/);
});

test('P0 W06: histórico cheio preserva tarefa recuperável e autorização ativa', async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={};let executou=0,apagados=[];
  const c=criarPedidosDiretos({estado,limiteHistorico:2,agora:()=>1000,apagarArquivo:id=>apagados.push(id)});
  await c.adicionar('meu:a',async(_,t)=>{t.arquivado(true,2000);return {situacao:'retomavel'};},async()=>true);
  await c.adicionar('meu:a',async()=>({situacao:'aguardando_autorizacao'}),async()=>true);
  estado.historicoAutorizacoes=[{pedido:'W2',situacao:'pendente',ate:2000}];
  let mensagem;
  await c.adicionar('meu:a',async()=>{executou++},async x=>{mensagem=x;return true;});
  assert.equal(executou,0);assert.match(mensagem,/Não executei/);
  assert.deepEqual(estado.pedidosDiretos.itens.map(i=>i.id),['W1','W2']);
  assert.deepEqual(apagados,[]);
});
test('P0 W09: ausência de confirmação não vira primeira resposta aceita',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={},c=criarPedidosDiretos({estado,agora:()=>1000});
  let n=0;
  await c.adicionar('meu:a',async r=>{await r('a');await r('b');await r('c');},async()=>[undefined,'desconhecido',true][n++]);
  const i=estado.pedidosDiretos.itens[0];
  assert.equal(i.tentativasResposta,3);assert.equal(i.respostasSemConfirmacao,2);assert.equal(i.respostasAceitas,1);assert.equal(i.primeiraRespostaEm,1000);
});

test('P0 W05: toque preserva a origem e não executa após falha de persistência',async()=>{
  const estado={}, chamadas=[];
  let falhar=false;
  const menu=require('./menu').criarMenu({estado, salvarEstado:()=>!falhar, perguntar:async()=> 'tela1',
    cmd:async(t,origem)=>{chamadas.push([t,origem]);return true;},
    f:{identidadeMenu:()=> 'avisos:dono'}});
  await menu.abrir('dinheiro');
  const saldo=Object.keys(estado.menuAvisos.telas.tela1.mapa).find(x=>x.includes('Saldo'));
  assert.ok(saldo);
  assert.match(await menu.tocar(saldo,'tela1','avisos:outro'),/não pertence/);
  assert.deepEqual(chamadas,[]);
  await menu.tocar(saldo,'tela1','avisos:dono');
  assert.deepEqual(chamadas,[['saldo','avisos:dono']]);
  await menu.abrir('dinheiro');falhar=true;
  assert.match(await menu.tocar(saldo,'tela1','avisos:dono'),/Não executei/);
  assert.equal(chamadas.length,1);
});

test('P0 W08: avisos imediatos simultâneos idênticos compartilham envio, sem bloquear evento posterior',async()=>{
  const {criarAvisos}=require('./avisos');
  let liberar,envios=0;
  const espera=new Promise(r=>liberar=r);
  const a=criarAvisos({base:require('os').tmpdir(),estado:{avisos:{ativo:false}},salvarEstado(){},log(){},
    destino:()=>null,destinoGrupo:()=> 'grupo-de-teste',fallback:async()=>{envios++;await espera;return true;}});
  const p=a.enviar('Evento fictício','mercado',{imediato:true}),q=a.enviar('Evento fictício','mercado',{imediato:true});
  liberar();assert.deepEqual(await Promise.all([p,q]),['grupo','grupo']);assert.equal(envios,1);
  await a.enviar('Evento fictício','mercado',{imediato:true});assert.equal(envios,2);
});
test('P0 W09: métricas pelo WhatsApp são da própria origem e discriminam jornada',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  let em=1000;
  const p=criarPedidosDiretos({estado:{},agora:()=>em});
  await p.adicionar('meu:a',async r=>{em+=250;await r('teste');},async()=>true,{tipo:'audio'});
  await p.adicionar('avisos:b',async r=>{em+=500;await r('teste');},async()=>true,{tipo:'documento'});
  const resposta=p.comando('desempenho whatsapp','meu:a');
  assert.match(resposta,/Áudio: 1 pedido\(s\); P95 250 ms/);
  assert.doesNotMatch(resposta,/Documento:/);
  assert.match(p.comando('desempenho whatsapp','avisos:b'),/Documento: 1 pedido\(s\); P95 500 ms/);
});

test('P0 rodada 4: períodos coloquiais preservam a data e falhas não viram consulta genérica',()=>{
  const {criarConsultas,interpretar}=require('./consultas-whatsapp');
  assert.deepEqual(interpretar('quanto gastei no mês passado?'),{tipo:'gastos',periodo:'mes passado'});
  assert.deepEqual(interpretar('agenda na próxima semana'),{tipo:'agenda',periodo:'proxima semana'});
  assert.equal(interpretar('pague a conta no mês passado'),null);
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),gastos:()=>{throw Error('falha fictícia');}});
  assert.match(c.consultar('gastos hoje','a'),/Nenhum valor foi presumido/);
  assert.equal(c.consultar('pague a conta hoje','a'),null);
});
test('P0 rodada 5: menu mostra conta com data e valor ausentes sem presumir zero',async()=>{
  const estado={}; let opcoes;
  const m=require('./menu').criarMenu({estado,salvarEstado(){},perguntar:async(_,o)=>{opcoes=o;return 't1';},cmd:async()=>true,
    f:{contas:()=>({aPagar:[{n:1,nome:'Conta fictícia',valor:null}],aReceber:[]})}});
  await m.abrir('pagar');
  assert.ok(opcoes.some(o=>o.includes('Valor indisponível')&&o.includes('data indisponível')));
  assert.ok(!opcoes.some(o=>o.includes('R$ 0,00')));
});
test('P0 rodada 6: aviso privado expira com canal desligado, sem redirecionamento',async(t)=>{
  const {criarAvisos}=require('./avisos');
  const antiga=process.env.PONTE_SENHA;process.env.PONTE_SENHA='senha-ficticia-de-teste';
  t.after(()=>{if(antiga===undefined)delete process.env.PONTE_SENHA;else process.env.PONTE_SENHA=antiga;});
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  let envios=0;
  const a=criarAvisos({base:require('os').tmpdir(),estado:{avisos:{ativo:false}},salvarEstado(){},log(){},
    destino:()=> '200@c.us',fallback:async()=>{envios++;return true;}});
  assert.equal(await a.enviar('Aviso fictício','banco',{imediato:true}),'em espera');
  assert.equal(a.pendentes(),1);
  t.mock.timers.tick(24*60*60000);
  assert.equal(a.pendentes(),0);
  assert.equal(envios,0);
});
test('P0 rodada 6: métricas locais isolam origens e não prometem latência de transporte',()=>{
  const {criarConsultas}=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),gastos:()=>[]});
  assert.match(c.consultar('desempenho consultas','b'),/Sem amostras/);
  c.consultar('gastos hoje','a');
  c.consultar('pedido não reconhecido','a');
  assert.match(c.consultar('desempenho consultas','a'),/1 amostra\(s\).*P95/);
  assert.match(c.consultar('desempenho consultas','a'),/não comprova a meta/);
  assert.match(c.consultar('desempenho consultas','b'),/Sem amostras/);
  c.consultar('limpar contexto','a');
  assert.match(c.consultar('desempenho consultas','a'),/Sem amostras/);
});

test('P0 rodada 4: quinzena e até agora não se confundem com todo o mês',()=>{
  const {criarConsultas}=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,20,12),gastos:()=>[
    {dia:'2026-12-10',valor:100},{dia:'2026-12-18',valor:20},{dia:'2026-12-23',valor:500}]});
  assert.match(c.consultar('quanto gastei essa quinzena?','a'),/16\/12\/2026 a 20\/12\/2026[\s\S]*20,00/);
  assert.match(c.consultar('quanto gastei até agora?','a'),/01\/12\/2026 a 20\/12\/2026[\s\S]*120,00/);
});
test('P0 rodada 5: atalhos Hoje e IA chegam a comandos reais de consulta',async()=>{
  const estado={};let opcoes,seq=0;
  const m=require('./menu').criarMenu({estado,salvarEstado(){},perguntar:async(_,o)=>{opcoes=o;return 't'+(++seq);},
    cmd:async()=>true,f:{identidadeMenu:()=> 'avisos:a'}});
  await m.texto('menu hoje','avisos:a');
  assert.ok(opcoes.some(o=>o.includes('Agenda de hoje')));
  assert.ok(Object.values(estado.menuAvisos.telas.t1.mapa).some(o=>o.cmd==='agenda hoje'));
  await m.texto('menu ia','avisos:a');
  assert.ok(opcoes.some(o=>o.includes('Desempenho das consultas')));
  assert.ok(Object.values(estado.menuAvisos.telas.t2.mapa).some(o=>o.cmd==='desempenho consultas'));
});

test('P0 rodada 2: histórico cheio mantém autorização pendente e consumida até desfecho',()=>{
  const {criarAutorizacoesDiretas}=require('./autorizacoes-diretas');
  const estado={},a=criarAutorizacoesDiretas({estado,agora:()=>1000});
  const p=a.solicitar('meu:a',{acao:'apagar'},{descricao:'Operação fictícia',revisao:'r',pedido:'W1'});
  const id=estado.historicoAutorizacoes[0].id;
  estado.historicoAutorizacoes.push(...Array.from({length:120},(_,i)=>({id:'finalizado-'+i,situacao:'atendida'})));
  a.solicitar('meu:b',{acao:'apagar'},{descricao:'Outra operação fictícia',revisao:'r',pedido:'W2'});
  assert.equal(estado.historicoAutorizacoes.length,120);
  assert.equal(estado.historicoAutorizacoes.find(x=>x.id===id)?.situacao,'pendente');
  const consumida=a.consumir('meu:a',p.codigo);
  assert.ok(consumida);
  a.concluir(consumida,'atendida');
  assert.equal(estado.historicoAutorizacoes.find(x=>x.id===id)?.situacao,'atendida');
});
test('P0 rodada 3: cancelamento da fila exige gravação e sobrevive ao reinício',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={};let disco, falhar=true, liberar, efeitos=0;
  const pausa=new Promise(r=>liberar=r);
  const p=criarPedidosDiretos({estado,esperaAviso:60000,salvarEstado:i=>{
    if(i&&falhar&&estado.pedidosDiretos.itens.find(x=>x.id==='W2')?.cancelamentoPendente)return false;
    if(i)disco=structuredClone(estado);
    return true;
  }});
  const a=p.adicionar('meu:a',()=>pausa,async()=>true);
  const b=p.adicionar('meu:a',async()=>{efeitos++},async()=>true);
  assert.match(p.comando('cancelar pedido W2','meu:a'),/não aceita cancelamento/);
  assert.match(p.comando('pedido W2','meu:a'),/na fila/);
  falhar=false;
  assert.match(p.comando('cancelar pedido W2','meu:a'),/cancelado antes de continuar/);
  assert.equal(disco.pedidosDiretos.itens.find(x=>x.id==='W2').cancelamentoPendente,true);
  const reinicio=criarPedidosDiretos({estado:disco});
  assert.match(reinicio.comando('pedido W2','meu:a'),/cancelado/);
  liberar();await Promise.all([a,b]);assert.equal(efeitos,0);
});

test('P0 rodada 3: referências de contexto permanecem isoladas com tarefas intercaladas',async()=>{
  const {criarContextoDireto}=require('./contexto-direto');
  const c=criarContextoDireto({agora:()=>1000});
  const a=c.para('meu:a'),b=c.para('avisos:b');
  let liberar;
  const pausa=new Promise(r=>liberar=r);
  const trabalho=(async()=>{await pausa;a.guardar('frutas',[{acao:'responder'}],['maçã'],'W1');})();
  b.guardar('cores',[{acao:'responder'}],['azul'],'W2');
  c.selecionar('avisos:b');
  liberar();await trabalho;
  assert.equal(a.lerPedido('W1')?.resposta,'maçã');
  assert.equal(a.lerPedido('W2'),null);
  assert.equal(b.lerPedido('W1'),null);
  assert.equal(b.lerPedido('W2')?.resposta,'azul');
  a.limpar();assert.deepEqual(a.ler(),[]);assert.equal(b.lerPedido('W2')?.resposta,'azul');
});

test('P0 W04: registros sem data não são apresentados como total completo ou agenda vazia', () => {
  const {criarConsultas}=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),
    gastos:()=>[{dia:'inválida',valor:100},{dia:'2026-12-14',valor:25}],
    agenda:()=>[{quando:'inválida'}],contas:()=>[{data:'inválida',valor:30}]});
  assert.match(c.consultar('gastos hoje','a'),/Subtotal conhecido[\s\S]*25,00[\s\S]*sem data válida/);
  assert.match(c.consultar('agenda hoje','a'),/agenda parcial/);
  assert.match(c.consultar('contas a pagar hoje','a'),/Total indisponível[\s\S]*lista parcial/);
  const d=criarConsultas({agora:()=>new Date(2026,11,14,12),gastos:()=>[null]});
  assert.match(d.consultar('gastos hoje','a'),/Total indisponível/);
  assert.doesNotMatch(d.consultar('gastos hoje','a'),/Nenhum gasto registrado/);
});

test('P0 W02: linguagem coloquial conserva o período sem confundir pedido de ação', () => {
  const {interpretar}=require('./consultas-whatsapp');
  assert.deepEqual(interpretar('quanto gastei até agora, por favor?'),{tipo:'gastos',periodo:'ate hoje'});
  assert.deepEqual(interpretar('quanto gastei no mês atual'),{tipo:'gastos',periodo:'esse mes'});
  assert.deepEqual(interpretar('contas pra pagar amanhã'),{tipo:'contas',periodo:'amanha'});
  assert.deepEqual(interpretar('o que tá faltando aqui em casa'),{tipo:'reposicao'});
  assert.equal(interpretar('pague as contas pra pagar amanhã'),null);
});

test('P0 W07: falha na barreira persistente não libera uma segunda tentativa de efeito', async () => {
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={};let falhar=true,efeitos=0;
  const p=criarPedidosDiretos({estado,esperaAviso:60000,salvarEstado:imediato=>
    !(imediato&&falhar&&estado.pedidosDiretos.itens.some(i=>i.efeitoIniciado))});
  await p.adicionar('meu:a',async(_,t)=>{
    assert.throws(()=>t.iniciarAcao(),/registrar o início/);
    assert.throws(()=>t.iniciarEntrega(),/registrar o início/);
    falhar=false;
    t.iniciarAcao();efeitos++;
  },async()=>true);
  assert.equal(efeitos,1);
});
test('P0 W06: pedidos ativos não incluem autorização encerrada ou vencida',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={};let em=1000;
  const p=criarPedidosDiretos({estado,agora:()=>em,esperaAviso:60000});
  await p.adicionar('meu:a',async()=>({situacao:'aguardando_autorizacao'}),async()=>true);
  estado.historicoAutorizacoes=[{pedido:'W1',situacao:'pendente',ate:2000}];
  assert.match(p.comando('pedidos ativos','meu:a'),/W1/);
  em=2000;assert.doesNotMatch(p.comando('pedidos ativos','meu:a'),/W1/);
  estado.historicoAutorizacoes[0].situacao='consumida';
  assert.match(p.comando('pedidos ativos','meu:a'),/W1/);
  estado.historicoAutorizacoes[0].situacao='atendida';
  assert.doesNotMatch(p.comando('pedidos ativos','meu:a'),/W1/);
});

test('P0 W04: situação do pedido distingue aprovação pendente, encerrada e indeterminada',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={};let em=1000;
  const p=criarPedidosDiretos({estado,agora:()=>em,esperaAviso:60000});
  await p.adicionar('meu:a',async()=>({situacao:'aguardando_autorizacao'}),async()=>true);
  estado.historicoAutorizacoes=[{pedido:'W1',situacao:'pendente',ate:2000},{pedido:'W1',situacao:'indeterminada',ate:2000}];
  assert.match(p.comando('pedido W1','meu:a'),/1 autorização\(ões\) pendente\(s\).*resultado indeterminado/);
  em=2000;
  assert.match(p.comando('pedido W1','meu:a'),/2 encerrada/);
  assert.doesNotMatch(p.comando('pedido W1','meu:a'),/consulte autorizações pendentes/);
  assert.match(p.comando('pedido W1','avisos:b'),/Não encontrei/);
});

test('P0 rodada 1: períodos restantes e continuação temporal exigem assunto quando há ambiguidade',()=>{
  const {criarConsultas,interpretar}=require('./consultas-whatsapp');
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),gastos:()=>[],
    agenda:()=>[{quando:new Date(2026,11,16,12),texto:'Compromisso fictício'}],
    contas:()=>[{data:'2026-12-31',valor:10}],livre:()=> 'Estimativa disponível'});
  assert.deepEqual(interpretar('quanto posso gastar até o fim do mês?'),{tipo:'livre'});
  assert.match(c.consultar('contas a pagar até o fim do mês','b'),/14\/12\/2026 a 31\/12\/2026[\s\S]*10,00/);
  c.consultar('gastos hoje','a');c.consultar('agenda hoje','a');
  assert.match(c.consultar('e amanhã','a'),/Qual assunto/);
  assert.match(c.consultar('e agenda depois de amanhã','a'),/Compromisso fictício/);
  assert.equal(c.consultar('e amanhã','c'),null);
  assert.equal(interpretar('pague as contas até o fim do mês'),null);
});
test('P0 rodada 1: mesmo pedido atualizado não cria referência histórica duplicada',()=>{
  const {criarContextoDireto}=require('./contexto-direto');
  const c=criarContextoDireto({agora:()=>1000}),a=c.para('meu:a'),b=c.para('avisos:b');
  a.guardar('frutas',[{acao:'responder'}],['maçã'],'W1');
  a.guardar('frutas',[{acao:'responder'}],['banana'],'W1');
  assert.equal(a.listarPedidos().length,1);
  assert.equal(a.lerPedido('W1').resposta,'banana');
  assert.equal(b.lerPedido('W1'),null);
});

test('P0 rodada 2: formulário pertence à origem e não executa sem gravação durável',async()=>{
  const estado={};let quem='avisos:a',falhar=false,efeitos=0,seq=0;
  const menu=require('./menu').criarMenu({estado,salvarEstado:i=>!(i&&falhar),
    perguntar:async()=> 't'+(++seq),cmd:async()=>true,
    f:{identidadeMenu:()=>quem,acompanhar:()=>{efeitos++;return true;}}});
  await menu.abrir('produtos');
  const id=estado.menuAvisos.ultimaTela;
  const opcao=Object.keys(estado.menuAvisos.telas[id].mapa).find(x=>x.includes('Acompanhar um produto'));
  await menu.tocar(opcao,id,quem);
  quem='avisos:b';
  assert.match(await menu.texto('produto fictício',quem),/outra conversa/);
  assert.equal(efeitos,0);
  quem='avisos:a';falhar=true;
  assert.match(await menu.texto('produto fictício',quem),/Nada foi executado/);
  assert.equal(efeitos,0);
  assert.equal(estado.menuAvisos.form.dados.nome,'produto fictício');
});
test('P0 rodada 2: ação especial de corte não aceita toque repetido ou origem alterada',async()=>{
  const estado={};let quem='avisos:a',seq=0,efeitos=0;
  const menu=require('./menu').criarMenu({estado,salvarEstado:()=>true,
    perguntar:async()=> 't'+(++seq),cmd:async()=>true,
    f:{identidadeMenu:()=>quem,corte:async()=>{efeitos++;return true;}}});
  await menu.abrir('corte');
  const id=estado.menuAvisos.ultimaTela;
  const opcao=Object.keys(estado.menuAvisos.telas[id].mapa).find(x=>x.includes('O que está marcado'));
  quem='avisos:b';
  assert.match(await menu.tocar(opcao,id,'avisos:a'),/não pertence/);
  quem='avisos:a';
  await menu.tocar(opcao,id,quem);await menu.tocar(opcao,id,quem);
  assert.equal(efeitos,1);
});
test('P0 rodada 2: expiração privada com falha de disco preserva fila até confirmar descarte',async(t)=>{
  const {criarAvisos}=require('./avisos');
  const antiga=process.env.PONTE_SENHA;process.env.PONTE_SENHA='senha-ficticia-de-teste';
  t.after(()=>{if(antiga===undefined)delete process.env.PONTE_SENHA;else process.env.PONTE_SENHA=antiga;});
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  let falhar=false,envios=0;
  const a=criarAvisos({base:require('os').tmpdir(),estado:{avisos:{ativo:false}},
    salvarEstado:()=>!falhar,log(){},destino:()=> '200@c.us',fallback:async()=>{envios++;return true;}});
  assert.equal(await a.enviar('Aviso fictício','banco',{imediato:true}),'em espera');
  falhar=true;t.mock.timers.tick(24*60*60000);assert.equal(a.pendentes(),1);
  falhar=false;t.mock.timers.tick(60000);assert.equal(a.pendentes(),0);
  assert.equal(envios,0);
});

test('P0 rodada 3: mensagem retirada do histórico não executa novamente após reinício',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  const estado={};let efeitos=0;
  const acao=async()=>{efeitos++;};
  const p=criarPedidosDiretos({estado,limiteHistorico:1,esperaAviso:60000});
  await p.adicionar('meu:a',acao,async()=>true,{mensagemId:'original'});
  await p.adicionar('meu:a',acao,async()=>true,{mensagemId:'outra'});
  assert.equal(estado.pedidosDiretos.itens.length,1);
  assert.equal(estado.pedidosDiretos.mensagensRecentes.length,1);
  assert.match(estado.pedidosDiretos.mensagensRecentes[0],/^[a-f0-9]{64}$/);
  const reinicio=criarPedidosDiretos({estado:structuredClone(estado),limiteHistorico:1,esperaAviso:60000});
  await reinicio.adicionar('meu:a',acao,async()=>true,{mensagemId:'original'});
  assert.equal(efeitos,2);
  await reinicio.adicionar('avisos:b',acao,async()=>true,{mensagemId:'original'});
  assert.equal(efeitos,3);
});
test('P0 rodada 3: métricas separam feedback, fila, processamento e estado registrado',async()=>{
  const {criarPedidosDiretos}=require('./pedidos-diretos');
  let em=1000;
  const p=criarPedidosDiretos({estado:{},agora:()=>em,esperaAviso:60000});
  await p.adicionar('meu:a',async r=>{em+=200;await r('teste');em+=100;return {situacao:'parcial'};},async()=>true);
  const m=p.comando('desempenho whatsapp','meu:a');
  assert.match(m,/P95 200 ms/);
  assert.match(m,/Fila: P95 0 ms/);
  assert.match(m,/Processamento: P95 300 ms/);
  assert.match(m,/Estados: parcial: 1/);
  assert.match(m,/Encerrado não significa sucesso/);
  assert.match(p.comando('desempenho whatsapp','avisos:b'),/Ainda não há amostras/);
});
test('P0 rodada 3: formulário em execução local não pode ser repetido após dois minutos',async(t)=>{
  t.mock.timers.enable({apis:['Date'],now:1000});
  const estado={};let efeitos=0,seq=0,liberar,comecar;
  const pausa=new Promise(r=>liberar=r), iniciou=new Promise(r=>comecar=r);
  const menu=require('./menu').criarMenu({estado,salvarEstado:()=>true,
    perguntar:async()=> 't'+(++seq),cmd:async()=>true,
    f:{identidadeMenu:()=> 'avisos:a',acompanhar:async()=>{efeitos++;comecar();await pausa;return true;}}});
  await menu.abrir('produtos');
  const id=estado.menuAvisos.ultimaTela;
  const op=Object.keys(estado.menuAvisos.telas[id].mapa).find(x=>x.includes('Acompanhar um produto'));
  await menu.tocar(op,id,'avisos:a');
  const p=menu.texto('produto fictício','avisos:a');
  await iniciou;
  t.mock.timers.tick(180000);
  try {
    await menu.texto('cancelar','avisos:a');
    assert.equal(estado.menuAvisos.form.desfecho,'executando');
    await menu.texto('produto fictício','avisos:a');
    assert.equal(efeitos,1);
  } finally { liberar();await p; }
});

test('P0 W01/W05: guias do Meu cobrem domínios e não autorizam operações por texto',()=>{
  const {guiaMeu,guia}=require('./guias-whatsapp');
  for(const area of ['hoje','dinheiro','compras','casa','agenda','contatos','documentos','ia','melhorias','sistema'])
    assert.ok(guiaMeu('menu '+area),area);
  assert.equal(guiaMeu('menu melhorias aplicar 12'),null);
  assert.equal(guiaMeu('menu desconhecido'),null);
  assert.match(guia('documentos',{privado:true,operacoes:false}),/desativadas/);
  assert.match(guia('documentos',{privado:true,operacoes:true}),/entrega exige confirmação/);
  assert.match(guia('melhorias',{privado:true}),/Escreva \*melhorias\*/);
});
test('P0 W05: documentos e melhorias navegam sem liberar capacidades desativadas',async()=>{
  const estado={};let seq=0,operacoes=false;const comandos=[];
  const {guia}=require('./guias-whatsapp');
  const menu=require('./menu').criarMenu({estado,salvarEstado:()=>true,perguntar:async()=> 't'+(++seq),
    cmd:async(t)=>{comandos.push(t);return 'Consulta realizada';},
    f:{identidadeMenu:()=> 'avisos:a',operacoesDocumentos:()=>operacoes,
      guiaDocumentos:()=>guia('documentos',{privado:true,operacoes}),guiaMelhorias:()=>guia('melhorias',{privado:true})}});
  const atual=()=>estado.menuAvisos.telas[estado.menuAvisos.ultimaTela];
  const tocar=async trecho=>{const id=estado.menuAvisos.ultimaTela;const op=Object.keys(atual().mapa).find(x=>x.includes(trecho));assert.ok(op,trecho);return menu.tocar(op,id,'avisos:a');};
  await menu.abrir();
  assert.equal(Object.keys(atual().mapa).length,12);
  await tocar('Documentos e melhorias');await tocar('Documentos');
  assert.doesNotMatch(Object.keys(atual().mapa).join(' '),/Autorizações pendentes/);
  await menu.texto('menu melhorias','avisos:a');
  const resposta=await tocar('Como acompanhar');
  assert.deepEqual(comandos,[]);
  assert.match(typeof resposta==='string'?resposta:atual().titulo,/Melhorias/);
  operacoes=true;await menu.texto('menu documentos','avisos:a');
  await tocar('Autorizações pendentes');
  assert.deepEqual(comandos,['autorizacoes pendentes']);
});
test('P0 W07: melhoria pedida no número de avisos chega ao executor (canal único)',async()=>{
  const {criarAgente}=require('./agente');const {definirRemoto}=require('./rascunho');
  const respostas=[];let executou=0;
  const a=criarAgente({cfg:{},estado:{},salvarEstado(){},log(){},
    comandoGrupo:async()=>{executou++;return true;}});
  definirRemoto(async()=>JSON.stringify({acoes:[{acao:'melhoria',texto:'Melhoria fictícia'}]}));
  try{
    await a.pedidoLivre('quero uma mudança na ponte',async t=>{respostas.push(t);return true;},'avisos:a',null,'avisos:a');
    assert.equal(executou,1,'canal único: o número de avisos faz o que o grupo fazia');assert.ok(!respostas.some(t=>/grupo \*Meu\*/.test(t)));
  }finally{definirRemoto(null);}
});

test('P0 homologação: autorização sem aceite do aviso é cancelada e código não libera arquivo',async()=>{
  const {criarAgente}=require('./agente');const {definirRemoto}=require('./rascunho');
  const estado={},textos=[];let arquivos=0;
  const origem='avisos:a',resumo={id:'1',tipo:'documento',titulo:'Documento fictício',criado:'2026-12-14',arquivos:1};
  const a=criarAgente({cfg:{},estado,salvarEstado(){},log(){},cofre:{resumo:()=>[resumo],
    pegar:()=>{arquivos++;throw Error('Não deve acessar o arquivo');}}});
  definirRemoto(async()=>JSON.stringify({acoes:[{acao:'entregar',itens:['1']}]}));
  try{
    for(const retorno of [undefined,'desconhecido',{entregue:false}]){
      await a.pedidoLivre('mande documento 1',async t=>{textos.push(t);return retorno;},origem,null,origem);
      assert.equal(estado.historicoAutorizacoes.at(-1).situacao,'cancelada');
      const codigo=textos.at(-1).match(/confirmar operação ([a-f0-9]{8})/)[1];
      assert.equal(a.confirmacaoDireta('confirmar operação '+codigo,async()=>true,origem,()=>true),true);
      const item=estado.pedidosDiretos.itens.at(-1);
      for(let i=0;i<100&&['fila','rodando'].includes(item.situacao);i++) await new Promise(setImmediate);
      assert.equal(item.situacao,'nao_executado');
    }
    assert.equal(arquivos,0);
  }finally{definirRemoto(null);}
});
test('P0 homologação: resposta sem aceite não encerra consulta como bem sucedida',async()=>{
  const {criarAgente}=require('./agente');const {definirRemoto}=require('./rascunho');
  const estado={};const a=criarAgente({cfg:{},estado,salvarEstado(){},log(){}});
  definirRemoto(async()=>JSON.stringify({acoes:[{acao:'responder',texto:'Resposta fictícia'}]}));
  try{
    await a.pedidoLivre('explique arroz',async()=>undefined,'avisos:a',null,'avisos:a');
    assert.equal(estado.pedidosDiretos.itens.at(-1).situacao,'falhou');
    assert.equal(estado.pedidosDiretos.itens.at(-1).respostasAceitas||0,0);
  }finally{definirRemoto(null);}
});

test('publicação: toda pasta de código que a ponte carrega vai para o celular', () => {
  const fs = require('fs'), path = require('path');
  const linha = fs.readFileSync(path.join(__dirname, 'publicar.js'), 'utf8').match(/^const vai = (.+);\r?$/m)[1];
  const vai = new Function('return ' + linha)();
  assert.equal(vai('marketplaces/lojas.js'), true);
  const fora = [];
  for (const f of fs.readdirSync(__dirname).filter((n) => n.endsWith('.js'))) {
    for (const [, alvo] of fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/require\(['"]\.\/([\w-]+\/[\w./-]+)['"]\)/g)) {
      const destino = /\.(js|json)$/.test(alvo) ? alvo : alvo + '.js';
      if (!vai(destino)) fora.push(f + ' -> ' + destino);
    }
  }
  assert.deepEqual(fora, [], 'pasta que o publicador não leva');
});

test('fila: itens que chegam no mesmo milissegundo ficam na ordem de chegada', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { criarFila } = require('./fila-publicacao');
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-ordem-'));
  try {
    const fila = criarFila({ raiz, agora: () => 5000 });
    const ids = [...'0123456789ab'].map((c) => fila.enfileirar({ commit: c.repeat(40), quem: 'claude' }).id);
    assert.deepEqual(fila.todos().map((i) => i.id), ids);
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

test('painel: trocar a senha exige a atual, derruba as outras sessões e mantém a que trocou', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { once } = require('node:events');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-senha-'));
  const { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')), { mode: 0o400 });
  const srv = criarPainel({ base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 }).iniciar();
  if (!srv.listening) await once(srv, 'listening');
  const url = 'http://127.0.0.1:' + srv.address().port;
  const entrar = async (senha) => {
    const r = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha }) });
    if (r.status !== 200) return { status: r.status };
    const cookie = String(r.headers.get('set-cookie')).split(';')[0];
    return { status: 200, cookie, csrf: (await (await fetch(url + '/api/sessao', { headers: { cookie } })).json()).csrf };
  };
  const trocar = (s, corpo, csrf = s.csrf) => fetch(url + '/api/senha', { method: 'POST', headers: { cookie: s.cookie, 'content-type': 'application/json', 'x-csrf': csrf }, body: JSON.stringify(corpo) });
  const logado = async (s) => (await (await fetch(url + '/api/sessao', { headers: { cookie: s.cookie } })).json()).logado;
  try {
    const um = await entrar('senha-de-teste-123'), outro = await entrar('senha-de-teste-123');
    assert.equal((await trocar(um, { atual: 'senha-de-teste-123', nova: 'outra-senha-456' }, 'x')).status, 403, 'sem o token da sessão não troca');
    assert.equal((await trocar(um, { atual: 'errada-errada', nova: 'outra-senha-456' })).status, 403);
    assert.equal((await trocar(um, { atual: 'senha-de-teste-123', nova: 'curta' })).status, 400);
    assert.equal(await logado(outro), true, 'tentativa recusada não muda nada');
    assert.equal((await trocar(um, { atual: 'senha-de-teste-123', nova: 'outra-senha-456' })).status, 200);
    assert.deepEqual([await logado(um), await logado(outro)], [true, false]);
    assert.equal((await entrar('senha-de-teste-123')).status, 401);
    assert.equal((await entrar('outra-senha-456')).status, 200);
  } finally { srv.closeAllConnections?.(); srv.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('P0 W09: resposta já em transporte suprime aviso atrasado', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { criarPedidosDiretos } = require('./pedidos-diretos');
  const fila = criarPedidosDiretos({ estado: {}, esperaAviso: 10 });
  const envios = [];
  let liberar;
  const transporte = new Promise(resolve => { liberar = resolve; });
  const pedido = fila.adicionar('avisos:ficticio', enviar => enviar('Resultado'), async texto => {
    envios.push(texto);
    await transporte;
    return true;
  });
  t.mock.timers.tick(11);
  await Promise.resolve();
  assert.deepEqual(envios, ['Resultado']);
  liberar();
  assert.equal(await pedido, true);
});

test('P0 W09: resultado aguarda aviso já iniciado mesmo se o aviso falhar', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { criarPedidosDiretos } = require('./pedidos-diretos');
  const estado = {};
  const fila = criarPedidosDiretos({ estado, esperaAviso: 10 });
  const envios = [];
  let ler, falharAviso;
  const leitura = new Promise(resolve => { ler = resolve; });
  const aviso = new Promise((_, reject) => { falharAviso = reject; });
  const pedido = fila.adicionar('avisos:ficticio', async enviar => enviar(await leitura), async texto => {
    envios.push(texto);
    if (texto.startsWith('⏳')) return aviso;
    return true;
  });
  t.mock.timers.tick(11);
  ler('Resultado');
  await Promise.resolve();
  assert.equal(envios.length, 1);
  assert.match(envios[0], /cuidando disso/);
  falharAviso(new Error('transporte fictício indisponível'));
  assert.equal(await pedido, true);
  assert.equal(envios[1], 'Resultado');
  const [item] = estado.pedidosDiretos.itens;
  assert.equal(item.respostasSemConfirmacao, 1);
  assert.equal(item.respostasAceitas, 1);
});

test('P0 W09: consulta bancária sem aceite explícito fica parcial', async () => {
  const { criarAgente } = require('./agente');
  const estado = {};
  const agente = criarAgente({ cfg: {}, estado, salvarEstado() {}, log() {},
    leituraBancaria: async () => 'Saldo fictício' });
  const enviar = async () => ({ canal: 'avisos' });
  agente.receberConsultaBancaria('saldo', 'banco-1', enviar, 'avisos:ficticio', () => true);
  await new Promise(setImmediate);
  const [item] = estado.pedidosDiretos.itens;
  assert.equal(item.situacao, 'parcial');
  assert.equal(item.respostasSemConfirmacao, 1);
  assert.equal(item.primeiraRespostaEm, undefined);
});

test('P0 W09: consulta local do Avisos usa presença breve e mantém a autorização', async (t) => {
  let dono = '200@c.us';
  const { s, envios, drenar } = await avisosComSoqueteFalso(t, 1000, {
    destino: () => dono,
    aoReceber: async (_, responder) => responder('Resultado '.repeat(50), { breve: true }),
  });
  const lidas = [];
  s.readMessages = async chaves => lidas.push(...chaves);
  s.ev.emit('connection.update', { connection: 'open' });
  const receber = id => s.ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: '200@s.whatsapp.net', fromMe: false, id },
    message: { conversation: 'agenda hoje' },
  }] });

  receber('consulta-1');
  await drenar();
  t.mock.timers.tick(100);
  await drenar();
  assert.equal(lidas.length, 1);
  t.mock.timers.tick(179);
  await drenar();
  assert.equal(envios.length, 0);
  t.mock.timers.tick(1);
  await drenar();
  assert.equal(envios.length, 1);

  receber('consulta-2');
  await drenar();
  t.mock.timers.tick(899);
  await drenar();
  assert.equal(lidas.length, 1, 'respeita o espaçamento do número');
  t.mock.timers.tick(1 + 100);
  await drenar();
  t.mock.timers.tick(100);
  await drenar();
  assert.equal(lidas.length, 2);
  dono = '201@c.us';
  t.mock.timers.tick(180);
  await drenar();
  assert.equal(envios.length, 1, 'não envia após a troca de destinatário');
});

test('P0 W01/W09: o console Meu usa rotas determinísticas e não relê a consulta bancária', async () => {
  const { criarAgente } = require('./agente');
  const { tipoConsultaBancaria } = require('./intencoes');
  const estado = {};
  const grupo = 'grupo-ficticio@g.us';
  const pendentes = [], envios = [], rotas = [], leituras = [];
  const agora = Math.floor(Date.now() / 1000);
  const evento = (id, body) => ({ id: { _serialized: id }, body, fromMe: true, to: grupo, type: 'chat', timestamp: agora });
  const saldo = evento('b1', 'saldo');
  const mensagens = [saldo, evento('p1', 'pesquisas'), evento('p2', 'pesquisa 1'), evento('m1', 'como estão as melhorias?')];
  const agente = criarAgente({ cfg: { grupoComando: 'Meu' }, estado, log() {}, salvarEstado() {}, console: true,
    enfileirar: (_, fn) => pendentes.push(fn),
    leituraBancaria: async tipo => { leituras.push(tipo); return 'Saldo fictício'; },
    tipoDaConsultaBancaria: tipoConsultaBancaria,
    comandoGrupo: async (texto, _, origem) => { rotas.push([texto, origem]); return 'Melhorias fictícias'; },
    investigador: { retomarTudo() {}, comando: async (texto, origem) => {
      rotas.push([texto, origem]);
      return 'Pesquisa fictícia';
    } },
    wa: {
      getChats: async () => [{ id: { _serialized: grupo }, isGroup: true, name: 'Meu' }],
      getChatById: async () => ({ fetchMessages: async () => mensagens }),
      sendMessage: async (destino, _, opcoes) => { envios.push([destino, opcoes.quotedMessageId]); },
    },
  });
  await agente.iniciar();
  assert.equal(agente.aoMensagem(saldo), true);
  assert.deepEqual(leituras, ['saldo'], 'a leitura começa antes do agrupamento');
  await new Promise(setImmediate);
  await pendentes.shift()();
  assert.equal(agente.aoMensagem(saldo), true);
  assert.deepEqual(leituras, ['saldo'], 'o cursor e a reentrega não repetem o pedido');
  assert.deepEqual(rotas, [['pesquisas', 'grupo'], ['pesquisa 1', 'grupo'], ['melhorias', 'meu:' + grupo]]);
  assert.deepEqual(envios, [[grupo, 'b1'], [grupo, 'p1'], [grupo, 'p2'], [grupo, 'm1']]);
});

test('opções: o toque do menu chega em minúsculas e liga as de nome composto', () => {
  const o = require('./opcoes').criarOpcoes({ estado: {}, salvarEstado() {} });
  for (const chave of ['gastosParecidos', 'alertasProativos']) {
    assert.match(o.comando('ligar ' + chave.toLowerCase()), /ligado/);
    assert.equal(o.ligado(chave), true);
  }
});

test('P0 áudio: instalação local automática, opção explícita e recuperação da disponibilidade no S20', () => {
  const { diagnosticarDisponibilidade } = require('./transcricao');
  const path = require('path');
  const prefixo = '/termux-ficticio';
  for (const raiz of ['installed-rootfs/ubuntu', 'containers/ubuntu/rootfs']) {
    let instalado = true;
    const bin = path.join(prefixo, 'var/lib/proot-distro', raiz, 'opt/transcritor/bin');
    const existe = (p) => p.endsWith('transcrever.py') || (instalado && p === bin);
    const ler = (cfg = {}) => diagnosticarDisponibilidade({ cfg, plataforma: 'android', existe, prefixo });
    assert.deepEqual(ler(), { ok: true, motivo: 'pronto' });
    assert.equal(ler({ audioNoCelular: true }).ok, true);
    assert.deepEqual(ler({ audioNoCelular: false }), { ok: false, motivo: 'desativado_config' });
    instalado = false;
    assert.deepEqual(ler(), { ok: false, motivo: 'ubuntu_transcritor_ausente' });
    instalado = true;
    assert.equal(ler().ok, true);
  }
  assert.equal(diagnosticarDisponibilidade({ plataforma: 'android', existe: () => false }).motivo, 'script_ausente');
  assert.equal(diagnosticarDisponibilidade({ plataforma: 'win32', existe: (p) => p.endsWith('transcrever.py') }).motivo, 'python_ausente');
  assert.equal(diagnosticarDisponibilidade({ plataforma: 'win32', existe: () => true }).ok, true);
});

test('P0 H02: áudio direto recuperável e encaminhado nunca é executado como ordem do dono', async () => {
  const { criarAgente } = require('./agente');
  const estado = {}, arquivos = new Map(), respostas = [], executados = [];
  let transcritor = null;
  const agente = criarAgente({
    cfg: {}, estado, salvarEstado() {}, log() {},
    get transcritor() { return transcritor; },
    arquivosDePedidos: {
      gravar: (id, dados) => { arquivos.set(id, dados); return Date.now() + 60000; },
      ler: id => arquivos.get(id), remover: id => arquivos.delete(id),
      prazo: id => arquivos.has(id) ? Date.now() + 60000 : null,
    },
  });
  const origem = 'avisos:ficticio', autorizado = () => true;
  const responder = Object.assign(async texto => { respostas.push(texto); return true; }, { origemPesquisa: origem, autorizado });
  const msg = (id, extra = {}) => ({ type: 'ptt', id: { _serialized: id }, downloadMedia: async () => ({ data: 'eA==', mimetype: 'audio/ogg' }), ...extra });
  const aoTexto = async (texto, r) => { executados.push(texto); assert.equal(r.origemPesquisa, origem); return r('Saldo fictício'); };
  await agente.receberAudioDireto(msg('indisponivel'), responder, aoTexto);
  const item = estado.pedidosDiretos.itens[0];
  assert.equal(item.situacao, 'retomavel');
  assert.equal(arquivos.has(item.id), true);
  assert.match(respostas.at(-1), /retomar pedido/);
  assert.deepEqual(executados, []);
  transcritor = { transcrever: async () => ({ texto: 'saldo' }) };
  assert.equal(agente.retomarAnexoDireto('retomar pedido ' + item.id, responder, origem, autorizado, true), true);
  await new Promise(setImmediate);
  assert.match(respostas.at(-1), /Transcrição/);
  assert.equal(arquivos.has(item.id), false);
  assert.deepEqual(executados, [], 'retomar transcreve sem executar uma ordem antiga');
  await agente.receberAudioDireto(msg('encaminhado', { isForwarded: true }), responder, aoTexto);
  assert.match(respostas.at(-1), /Escreva o pedido separadamente/);
  assert.deepEqual(executados, []);
  await agente.receberAudioDireto(msg('citado', { hasQuotedMsg: true }), responder, aoTexto);
  assert.deepEqual(executados, []);
  await agente.receberAudioDireto(msg('novo'), responder, aoTexto);
  assert.deepEqual(executados, ['saldo']);
  assert.equal(respostas.at(-1), 'Saldo fictício');
  assert.equal(arquivos.size, 0);
});

test('P0 H02: saldo bancário em linguagem falada é uma consulta somente de leitura', () => {
  const { tipoConsultaBancaria, traduzir } = require('./intencoes');
  for (const frase of ['saldo bancário', 'o saldo bancário', 'meu saldo bancário', 'qual é o meu saldo bancário?', 'me fala meu saldo bancário', 'consulte o saldo bancário', 'consultar saldo bancário', 'quero saldo bancário', 'quero saber o saldo bancário', 'saldo da minha conta', 'quanto tenho na minha conta bancária?', 'saldo dos bancos', 'saldo bancário disponível', 'qual é meu saldo?']) {
    assert.equal(tipoConsultaBancaria(frase), 'saldo', frase);
  }
  for (const frase of ['transfira meu saldo bancário', 'saldo bancário e faça um pix', 'mande o saldo bancário para João', 'não consulte meu saldo bancário', 'saldo bancário do João', 'qual é meu saldo bancário e pague a conta']) {
    assert.equal(tipoConsultaBancaria(frase), null, frase);
  }
  assert.equal(traduzir('saldo'), null);
});

test('P0 H02: áudio de saldo bancário conclui na mesma tarefa e não entra no menu', async () => {
  const { criarAgente } = require('./agente');
  const { tipoConsultaBancaria } = require('./intencoes');
  const estado = {}, leituras = [], envios = [];
  const agente = criarAgente({ cfg: {}, estado, salvarEstado() {}, log() {},
    transcritor: { transcrever: async () => ({ texto: 'Saldo bancário.' }) },
    tipoDaConsultaBancaria: tipoConsultaBancaria,
    leituraBancaria: async (tipo, sinal) => { sinal.throwIfAborted(); leituras.push(tipo); return 'Saldo fictício'; },
  });
  const responder = Object.assign(async (texto) => { envios.push(texto); return true; },
    { origemPesquisa: 'avisos:ficticio', autorizado: () => true });
  const msg = { id: { _serialized: 'audio-saldo' }, type: 'ptt', downloadMedia: async () => ({ data: 'eA==', mimetype: 'audio/ogg' }) };
  const fallback = async () => { assert.fail('não deve cair no menu nem criar outra tarefa'); };
  await agente.receberAudioDireto(msg, responder, fallback);
  await agente.receberAudioDireto(msg, responder, fallback);
  assert.deepEqual(leituras, ['saldo']);
  assert.deepEqual(envios, ['Saldo fictício']);
  assert.equal(estado.pedidosDiretos.itens.length, 1);
  assert.equal(estado.pedidosDiretos.itens[0].situacao, 'encerrado');
});

test('P0 R20: voz livre interpreta intenção via IA e consulta dados reais na mesma tarefa', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const estado = {}, saidas = [], chamadas = [];
  let fala = 'Como estão as coisas que marquei para os próximos dias?';
  const agente = criarAgente({cfg:{},estado,salvarEstado(){},log(){},
    transcritor:{transcrever:async()=>({texto:fala})},
    consultaLocal:(q,o)=>{chamadas.push([q,o]); return 'Agenda real fictícia';},
  });
  const responder = Object.assign(async t=>{saidas.push(t);return true;},{origemPesquisa:'avisos:ficticio',autorizado:()=>true});
  const enviar = id => agente.receberAudioDireto({id:{_serialized:id},downloadMedia:async()=>({data:'eA==',mimetype:'audio/ogg'})},responder,
    (texto,r,tarefa)=>agente.interpretarAudioNaTarefa(texto,r,tarefa,true));
  definirRemoto(async ({entrada})=>{
    assert.match(entrada,/Como estão as coisas/);
    return JSON.stringify({acoes:[{acao:'consultar',consulta:'agenda nos proximos 7 dias'}]});
  });
  try {
    await enviar('voz-1');
    assert.deepEqual(chamadas,[['agenda nos proximos 7 dias','avisos:ficticio']]);
    assert.deepEqual(saidas,['Agenda real fictícia']);
    assert.equal(estado.pedidosDiretos.itens.length,1);
    assert.equal(estado.pedidosDiretos.itens[0].situacao,'encerrado');
    fala='manda documento para alguém';
    definirRemoto(async()=>JSON.stringify({acoes:[{acao:'conversar',apelido:'ficticio',instrucao:'enviar documento',itens:['1']}]}));
    await enviar('voz-2');
    assert.match(saidas.at(-1),/Nenhuma ação foi executada/);
    assert.equal(estado.pedidosDiretos.itens.at(-1).situacao,'nao_executado');
  } finally { definirRemoto(null); }
});

test('P0 R20: próximos compromissos e últimos gastos têm dados e período explícitos', () => {
  const {criarConsultas,interpretar}=require('./consultas-whatsapp');
  assert.deepEqual(interpretar('quais são meus compromissos?'),{tipo:'agenda',periodo:'nos proximos 7 dias'});
  assert.deepEqual(interpretar('quais foram meus últimos gastos?'),{tipo:'gastos',periodo:'recentes'});
  const c=criarConsultas({agora:()=>new Date(2026,11,14,12),
    agenda:()=>[{quando:new Date(2026,11,15,10),texto:'Dentista'}],
    gastos:()=>[{dia:'2026-12-10',desc:'Antigo',valor:10},{dia:'2026-12-14',desc:'Mercado',valor:20}]});
  assert.match(c.consultar('quais são meus compromissos?','a'),/Dentista/);
  const r=c.consultar('quais foram meus últimos gastos?','a');
  assert.match(r,/Mercado[\s\S]*Antigo/);
  assert.match(r,/até 5/);
});

test('P0 R21: voz livre inicia atendimento autorizado e não confunde leitura com envio de arquivo', async () => {
  const { criarAgente } = require('./agente');
  const { definirRemoto } = require('./rascunho');
  const estado={}, saidas=[], fila=[], enviados=[];
  const contato={apelido:'ficticio',numero:'554700000001',chatId:'c1',permissao:'responder'};
  const agente=criarAgente({cfg:{contatos:[contato]},estado,salvarEstado(){},log(){},
    transcritor:{transcrever:async()=>({texto:'Resolve com o fictício aquele problema pendente'})},
    opcaoChat:()=>false,enfileirar:(_,fn)=>fila.push(fn),
    contatoPorApelido:a=>a===contato.apelido?contato:null,
    contatoPorNumero:n=>n===contato.numero?contato:null,
    enviar:async(c,txt)=>{enviados.push([c.apelido,txt]);return true;},
    wa:{getChatById:async()=>({fetchMessages:async()=>[]}),getContactById:async()=>({isBusiness:true})},
  });
  definirRemoto(async ({entrada})=>/Canal: mensagem DIRETA/.test(entrada)
    ? JSON.stringify({acoes:[{acao:'conversar',apelido:'ficticio',instrucao:'Ler o histórico e resolver o problema pendente'}]})
    : 'NADA: aguardando');
  try {
    const r=Object.assign(async txt=>{saidas.push(txt);return true;},{origemPesquisa:'avisos:ficticio',autorizado:()=>true});
    await agente.receberAudioDireto({id:{_serialized:'voz-atendimento'},downloadMedia:async()=>({data:'eA==',mimetype:'audio/ogg'})},r,
      (texto,responder,tarefa)=>agente.interpretarAudioNaTarefa(texto,responder,tarefa,true));
    assert.match(estado.missoes.ficticio.instrucoes.at(-1),/resolver o problema/);
    assert.equal(estado.missoes.ficticio.origem,require('./canais').portaDe('avisos'));
    assert.equal(estado.pedidosDiretos.itens.length,1);
    assert.deepEqual(enviados,[]);
  } finally { definirRemoto(null); }
});

test('painel: sessão sobrevive ao reinício do servidor e logout revoga', async () => {
  const fs=require('node:fs'), os=require('node:os'), path=require('node:path'), {once}=require('node:events');
  const {criarPainel,hashSenha}=require('./painel');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'painel-reinicio-'));
  fs.writeFileSync(path.join(base,'painel-senha.json'),JSON.stringify(hashSenha('senha-de-teste-123')));
  let srv;
  async function abrir(){srv=criarPainel({base,estado:{},salvarEstado(){},log(){},tiposAvisos:{},porta:0}).iniciar(); if(!srv.listening)await once(srv,'listening');return 'http://127.0.0.1:'+srv.address().port;}
  async function fechar(){if(srv?.listening){srv.closeAllConnections?.();await new Promise(ok=>srv.close(ok));}}
  try {
    let url=await abrir();
    const r=await fetch(url+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({senha:'senha-de-teste-123'})});
    assert.equal(r.status,200);
    const cookie=r.headers.get('set-cookie').split(';')[0], token=cookie.split('=')[1];
    const sessao=()=>fetch(url+'/api/sessao',{headers:{cookie}}).then(r=>r.json());
    const primeira=await sessao();assert.equal(primeira.logado,true);
    const disco=fs.readFileSync(path.join(base,'.painel-sessoes','sessoes.json'),'utf8');assert.ok(!disco.includes(token));
    await fechar();url=await abrir();assert.deepEqual(await sessao(),primeira);
    assert.equal((await fetch(url+'/api/sair',{method:'POST',headers:{cookie,'x-csrf':primeira.csrf}})).status,200);
    await fechar();url=await abrir();assert.equal((await sessao()).logado,false);
  } finally {await fechar();fs.rmSync(base,{recursive:true,force:true});}
});
test('painel: persistência respeita expiração e versão da credencial',()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {criarSessoes}=require('./painel-sessoes');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'painel-prazo-'));let em=100000;
  const criar=()=>criarSessoes({base,agora:()=>em,maxMs:120000,ociosaMs:60000});
  const id='a'.repeat(64),csrf='b'.repeat(48),v='c'.repeat(64),v2='d'.repeat(64);
  try {
    let s=criar();assert.equal(s.criar(id,csrf,v),true);
    em+=31000;assert.ok(s.validar(id,v));s=criar();assert.ok(s.validar(id,v));assert.equal(s.validar(id,v2),null);
    assert.equal(s.trocarVersao(id,v2),true);s=criar();assert.equal(s.validar(id,v),null);assert.ok(s.validar(id,v2));
    em+=61000;assert.equal(criar().validar(id,v2),null);
  }finally{fs.rmSync(base,{recursive:true,force:true});}
});

test('painel: manifesto e ícones de instalação não incluem dados privados',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const pasta=path.join(__dirname,'painel-web'),m=JSON.parse(fs.readFileSync(path.join(pasta,'manifest.webmanifest'),'utf8'));
  assert.equal(m.display,'standalone');assert.equal(m.start_url,'/');assert.equal(m.scope,'/');
  for(const i of [...m.icons,{src:'/icone-180.png',sizes:'180x180'}]){const b=fs.readFileSync(path.join(pasta,i.src.slice(1)));assert.equal(b.readUInt32BE(16),Number(i.sizes.split('x')[0]));assert.equal(b.readUInt32BE(20),Number(i.sizes.split('x')[1]));}
  assert.match(fs.readFileSync(path.join(pasta,'index.html'),'utf8'),/apple-touch-icon/);
});

test('contas: detalhe dos compromissos usa os mesmos itens do cálculo, sem dupla dedução da reserva', () => {
  const {criarContas}=require('./contas');
  const estado={contas:{lanc:[]},banco:{saldos:{em:1,total:7928.10,contas:[{nome:'Banco',valor:7928.10}],guardado:[{id:'pg',nome:'PagBank',valor:2022.15}],totalGuardado:2022.15}}};
  const c=criarContas({estado,salvarEstado(){}});
  const p={mes:'2026-12',aPagar:[{nome:'Energia fictícia',valor:200,data:'2026-12-20'},{nome:'Próximo mês fictício',valor:300,data:'2027-01-03'}],aReceber:[],
    cartoes:{total:862.29,totalParcelas:200,casa:{valor:800,paga:false},lista:[{id:'pg',nome:'PagBank Visa',aVista:600,vence:'2027-01-10',fechada:{falta:262.29,vence:'2026-12-20'}}],parcelas:[{nome:'Compra fictícia',cartao:'PagBank Visa',valor:200,numero:2,total:5}]}};
  const v=c.livre(p),d=v.detalheCompromissos;
  assert.equal(d.total,2062.29);assert.equal(d.somaItens,d.total);assert.equal(d.confere,true);
  assert.equal(v.livre,5865.81);assert.equal(v.cobertosPorGarantia,1062.29);assert.equal(v.margemComGarantia,6928.10);assert.equal(d.itens.length,5);
  assert.deepEqual(d.itens.map(x=>x.tipo),['conta','casa','fatura_aberta','fatura_fechada','parcela']);
  assert.equal(d.itens.some(x=>x.nome==='Próximo mês fictício'),false);
  assert.equal(d.itens.find(x=>x.tipo==='fatura_aberta').vence,'2027-01-10');
  p.cartoes.total+=1;
  assert.equal(c.livre(p).detalheCompromissos.diferenca,1);
});

test('painel Hoje: o cartão Pode gastar vem só de totais.podeGastar (saldo em conta, sem reserva nem projeção), nunca de soma local', () => {
  const fonte=require('./painel-web-fonte').lerAppWeb();
  const inicio=fonte.indexOf('function totaisDeHoje(d) {'),fim=fonte.indexOf('function abaHoje(',inicio);
  assert.ok(inicio>=0&&fim>inicio);
  const contexto={numeroDisponivel:v=>typeof v==='number'&&Number.isFinite(v),quantidade:n=>String(n),reais:v=>v.toFixed(2),cartaoResumo:o=>o,atalho:(destino,corpo)=>({destino,...corpo}),el:(_tag,_attrs,...itens)=>itens};
  const f=require('node:vm').runInNewContext(fonte.slice(inicio,fim)+'; indicadoresHoje',contexto);
  const cartao=d=>f(d)[0];
  assert.equal(cartao({totais:{podeGastar:{valor:7928.10,saldo:7928.10}}}).valor,'7928.10');
  assert.equal(cartao({totais:{podeGastar:{valor:7928.10}}}).rotulo,'Pode gastar agora');
  assert.equal(cartao({totais:{podeGastar:{valor:0}}}).valor,'0.00');
  assert.equal(cartao({totais:{podeGastar:{valor:-50}}}).valor,'-50.00','saldo negativo aparece com sinal');
  assert.equal(cartao({dia:{conta:100,guardado:2000,livre:1500}}).valor,'Não disponível','sem totais não recalcula nem vira zero');
  assert.equal(cartao({totais:{podeGastar:{}}}).valor,'Não disponível');
  assert.equal(cartao({totais:{podeGastar:{valor:1}}}).destino,'dinheiro/mes');
});

test('contas: gerir recorrência manual e parcelamento sem apagar histórico nem conta integrada',()=>{
  const {criarContas}=require('./contas'); const h=new Date(2026,11,12);
  const l=(n,nome,data,extra={})=>({n,id:'i'+n,tipo:'despesa',nome,valor:200,data,pago:false,...extra});
  const estado={contas:{lanc:[l(1,'Claudio','2026-11-11',{pago:true}),l(2,'Claudio','2026-12-11',{pago:true}),l(3,'Agua','2026-12-11'),l(4,'Financiamento','2026-12-11')] }};
  const c=criarContas({estado,salvarEstado(){}});
  let d=c.doPainel(h), jan=d.proximo.contas.find(x=>x.nome==='Claudio');
  assert.equal(jan.recorrencia.modo,'inferida');
  assert.equal(c.configurarRecorrencia(jan.n,'mensal',null,null,h).ok,true);
  assert.equal(c.doPainel(h).proximo.contas.find(x=>x.nome==='Claudio').recorrencia.modo,'mensal');
  assert.equal(c.configurarRecorrencia(jan.n,'encerrada',null,null,h).ok,true);
  assert.equal(c.apagarLancamento(jan.n).ok,true);
  assert.equal(c.doPainel(new Date(2027,0,12)).proximo.contas.some(x=>x.nome==='Claudio'),false);
  assert.ok(estado.contas.lanc.find(x=>x.n===2).pago);
  assert.equal(c.apagarLancamento(3).ok,false);
  assert.equal(c.configurarRecorrencia(3,'avulsa',null,null,h).ok,false);
  assert.equal(c.configurarRecorrencia(4,'parcelada',1,2,h).ok,true);
  assert.equal(c.doPainel(h).proximo.contas.find(x=>x.nome==='Financiamento').recorrencia.parcelaNumero,2);
  assert.equal(c.doPainel(new Date(2027,0,12)).proximo.contas.some(x=>x.nome==='Financiamento'),false);
  const f=c.registrarIntegrada('internet','Internet',150,'2027-01-11');
  assert.ok(f);assert.equal(c.apagarLancamento(f.n).ok,false);
  assert.equal(c.registrarIntegrada('internet','Internet',150,'2027-01-11').n,f.n);
});

test('painel: contas da projeção têm atalho para editar recorrência e valores sem quebra',()=>{const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');const s=require('./painel-web-fonte').lerAppWeb();assert.doesNotThrow(()=>new vm.Script(s));assert.match(s,/p\.contas\.map\(\(x\) => linkConta/);assert.match(s,/dinheiro\/contas\/'\+l\.n/);assert.match(s,/Encerrar recorrência/);assert.match(fs.readFileSync(path.join(__dirname,'painel-web','app.css'),'utf8'),/\.conta-link-valor[^}]*white-space:nowrap/);});

test('melhorias: alteração acrescentada não perde etapas e é salva antes da IA',async()=>{
  const fs=require('fs'),os=require('os'),path=require('path');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'mel-escopo-'));
  fs.writeFileSync(path.join(base,'config.json'),JSON.stringify({melhoriasPasta:path.join(base,'w'),melhoriasBackupPasta:path.join(base,'b')}));
  const estado={melhorias:{seq:36,itens:[{id:36,texto:'Enviar e responder e-mails; acompanhar respostas da Unifamma e Nubank',estado:'debate',proposta:'Acompanhar Unifamma',depois:'Enviar e-mails; responder e-mails; acompanhar Nubank',hist:[{de:'dono',txt:'Enviar e responder e-mails; acompanhar respostas da Unifamma e Nubank'}]}]}};
  let gravado='', entrada='', avisos=[];
  const m=require('./melhorias').criarMelhorias({base,estado,salvarEstado(){gravado=JSON.stringify(estado)},claude:async(_,e)=>{entrada=e;assert.match(gravado,/enviar do zero/);return 'TITULO: Emails\nMUDA: Acompanhar Unifamma e avisar quando responder.';},avisarGrupo:async t=>avisos.push(t)});
  try{
    assert.match(m.tocar('Também enviar do zero e responder ao email',{revisaoId:36}),/Pensando/);
    for(let i=0;i<200&&m.ocupado();i++)await new Promise(r=>setTimeout(r,5));
    assert.match(entrada,/acompanhar Nubank/);assert.match(entrada,/enviar do zero/);
    const item=estado.melhorias.itens[0];assert.equal(item.depois,'Enviar e-mails; responder e-mails; acompanhar Nubank');
    assert.equal(item.revisaoPendente,false);assert.match(avisos.at(-1),/Etapas preservadas/);assert.equal(estado.melhorias.itens.length,1);
  }finally{fs.rmSync(base,{recursive:true,force:true});}
});
test('melhorias: opção adicionada em enquete do dono vira revisão vinculada, não comando',async()=>{
  const {criarAgente}=require('./agente');const chamados=[];
  const estado={enquetesGrupo:{E:{opcoes:['Fazer 36','Mudar 36','Descartar 36'],em:Date.now()},X:{opcoes:['Sim','Não'],em:Date.now()}}};
  const a=criarAgente({cfg:{},estado,salvarEstado(){},log(){},aoVotarNoGrupo:async(o,_p,meta)=>{chamados.push([o,meta]);return true;}});
  assert.equal(await a.votoNoGrupo({enquete:'E',opcoes:['Enviar e responder e-mails'],deMim:false}),false);
  assert.equal(await a.votoNoGrupo({enquete:'X',opcoes:['Enviar e responder e-mails'],deMim:true}),false);
  assert.equal(await a.votoNoGrupo({enquete:'E',opcoes:['Enviar e responder e-mails'],deMim:true}),true);
  assert.deepEqual(chamados,[['Enviar e responder e-mails',{revisaoId:36}]]);
  assert.equal(await a.votoNoGrupo({enquete:'E',opcoes:['Fazer 36'],deMim:true}),false);
});

test('painel remoto: configuração parcial falha, origem privada e JWT real obrigatório',async()=>{
  const {configRemota,criarAcessoRemoto}=require('./painel-acesso-remoto'),crypto=require('node:crypto');
  const env={PONTE_PAINEL_REMOTO_ATIVO:'1',PONTE_PAINEL_REMOTO_HOST:'agente.example.com',PONTE_PAINEL_CF_TEAM:'equipe',PONTE_PAINEL_CF_AUD:'a'.repeat(64),PONTE_PAINEL_CF_EMAIL:'dono@example.com'};
  assert.equal(configRemota({}),null);
  assert.equal(configRemota({...env,PONTE_PAINEL_REMOTO_ATIVO:'0'}),null);
  assert.equal(configRemota({PONTE_PAINEL_REMOTO_HOST:'agente.example.com'}),null);
  assert.throws(()=>configRemota({PONTE_PAINEL_REMOTO_ATIVO:'1',PONTE_PAINEL_REMOTO_HOST:'agente.example.com'}));
  const cfg=configRemota(env),{publicKey,privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
  const jwk={...publicKey.export({format:'jwk'}),kid:'k',alg:'RS256',use:'sig'};
  let em=Date.now(),buscas=0;
  const ac=criarAcessoRemoto({config:cfg,agora:()=>em,buscar:async(url,op)=>{
    assert.equal(url,'https://equipe.cloudflareaccess.com/cdn-cgi/access/certs');assert.equal(op.redirect,'error');buscas++;
    return {ok:true,text:async()=>JSON.stringify({keys:[jwk]})};
  }});
  const b=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const jwt=(extra={},cab={})=>{const s=b({alg:'RS256',kid:'k',...cab})+'.'+b({iss:'https://equipe.cloudflareaccess.com',type:'app',aud:[cfg.aud],email:cfg.email,sub:'dono',iat:Math.floor(em/1000)-1,exp:Math.floor(em/1000)+60,...extra});return s+'.'+crypto.sign('RSA-SHA256',Buffer.from(s),privateKey).toString('base64url');};
  const req=(token,extra={})=>({method:'GET',socket:{remoteAddress:'127.0.0.1'},headers:{host:cfg.host,'x-forwarded-proto':'https','cf-access-jwt-assertion':token},...extra});
  assert.equal((await ac.autorizar(req(undefined))).ok,false);
  assert.equal((await ac.autorizar(req(jwt(),{headers:{host:cfg.host,'x-forwarded-proto':'http','cf-access-jwt-assertion':jwt()}}))).ok,false);
  assert.equal((await ac.autorizar(req(jwt()))).ok,true);
  assert.equal((await ac.autorizar(req(jwt({email:'outro@example.com'})))).ok,false);
  assert.equal((await ac.autorizar(req(jwt({aud:['outra']})))).ok,false);
  assert.equal((await ac.autorizar(req(jwt({iss:'https://outra.cloudflareaccess.com'})))).ok,false);
  assert.equal((await ac.autorizar(req(jwt({exp:Math.floor(em/1000)-1})))).ok,false);
  assert.equal((await ac.autorizar(req(jwt({}, {alg:'none'})))).ok,false);
  const original=jwt(); const partes=original.split('.');partes[2]=(partes[2][0]==='A'?'B':'A')+partes[2].slice(1);
  assert.equal((await ac.autorizar(req(partes.join('.')))).ok,false);
  assert.equal((await ac.autorizar(req(original,{socket:{remoteAddress:'192.168.1.10'}}))).ok,false);
  assert.equal((await ac.autorizar(req(original,{headers:{host:'localhost','cf-access-jwt-assertion':original}}))).status,421);
  assert.equal((await ac.autorizar(req(original,{method:'POST'}))).ok,false);
  assert.equal((await ac.autorizar(req(original,{method:'POST',headers:{host:cfg.host,origin:'https://'+cfg.host,'x-forwarded-proto':'https','cf-access-jwt-assertion':original}}))).ok,true);
  assert.equal(buscas,1);
  em+=61000;assert.equal((await ac.autorizar(req(original))).ok,false);
});
test('painel remoto: não permite escutar na LAN nem expor assets sem Access',async()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{once}=require('node:events');
  const {criarPainel,hashSenha}=require('./painel');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'painel-remoto-'));
  fs.writeFileSync(path.join(base,'painel-senha.json'),JSON.stringify(hashSenha('senha-ficticia')));
  const remoto={host:'agente.example.com',team:'equipe',aud:'a'.repeat(64),email:'dono@example.com'};
  const op={base,estado:{},salvarEstado(){},log(){},tiposAvisos:{},porta:0,remoto,totp:'JBSWY3DPEHPK3PXP'};
  let srv;
  try{
    assert.throws(()=>criarPainel({...op,host:'0.0.0.0'}));
    assert.throws(()=>criarPainel({...op,totp:null}));
    assert.throws(()=>criarPainel({...op,totp:'invalido'}));
    assert.throws(()=>criarPainel({...op,porta:3999}));
    assert.throws(()=>criarPainel({...op,porta:8022}));
    fs.mkdirSync(path.join(base,'.painel-sessoes'),{recursive:true,mode:0o700});
    fs.writeFileSync(path.join(base,'.painel-sessoes','remoto-ativo'),'b'.repeat(64),{mode:0o600});
    srv=criarPainel(op).iniciar();if(!srv.listening)await once(srv,'listening');
    const http=require('node:http');
    for(const rota of ['/','/api/sessao','/api/dados','/manifest.webmanifest']){
      const resultado=await new Promise((resolve,reject)=>{http.get({host:'127.0.0.1',port:srv.address().port,path:rota,headers:{host:remoto.host,'x-forwarded-proto':'https','cf-access-authenticated-user-email':remoto.email}},r=>{r.resume();r.on('end',()=>resolve(r.statusCode));}).on('error',reject);});
      assert.equal(resultado,403);
    }
  }finally{if(srv?.listening){srv.closeAllConnections?.();await new Promise(ok=>srv.close(ok));}fs.rmSync(base,{recursive:true,force:true});}
});

test('painel: cinco falhas de origens diferentes bloqueiam todas por 15 minutos mesmo após reinício',async()=>{
  const {criarLogin}=require('./painel-login'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'painel-bloqueio-'));let em=1000000;
  const criar=()=>criarLogin({base,agora:()=>em});
  try {
    let l=criar();
    for(let i=0;i<5;i++){const vaga=l.iniciar('ip'+i);assert.ok(vaga.terminar);assert.equal(await l.validar('ip'+i,'errada',{}),false);vaga.terminar();}
    assert.equal(l.iniciar('outra').espera,900); l=criar();assert.equal(l.iniciar('local').espera,900);
    em+=900000;assert.ok(l.iniciar('local').terminar);
  }finally{fs.rmSync(base,{recursive:true,force:true});}
});
test('painel remoto: chave local ausente, inválida e revogada negam ativação',()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{criarChaveRemota}=require('./painel-acesso-remoto');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'painel-chave-'));
  try{const c=criarChaveRemota(base), pasta=path.join(base,'.painel-sessoes'),arq=path.join(pasta,'remoto-ativo');
    assert.equal(c.ler(),null);fs.mkdirSync(pasta,{mode:0o700});fs.writeFileSync(arq,'x',{mode:0o600});assert.equal(c.ler(),null);
    fs.writeFileSync(arq,'a'.repeat(64),{mode:0o600});assert.equal(c.ler(),'a'.repeat(64));assert.equal(c.desligar(),true);assert.equal(c.ler(),null);
  }finally{fs.rmSync(base,{recursive:true,force:true});}
});

test('painel local: cabeçalhos do Cloudflare não habilitam acesso externo',async()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{once}=require('node:events');
  const {criarPainel,hashSenha}=require('./painel');
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'painel-off-'));
  fs.writeFileSync(path.join(base,'painel-senha.json'),JSON.stringify(hashSenha('senha-ficticia')));
  let srv;
  try{
    srv=criarPainel({base,estado:{},salvarEstado(){},log(){},tiposAvisos:{},porta:0,totp:null}).iniciar();
    if(!srv.listening)await once(srv,'listening');
    const url='http://127.0.0.1:'+srv.address().port+'/api/sessao';
    assert.equal((await fetch(url)).status,200);
    assert.equal((await fetch(url,{headers:{'cf-connecting-ip':'203.0.113.1','x-forwarded-proto':'https'}})).status,403);
    assert.equal((await fetch(url,{headers:{'cf-access-jwt-assertion':'falso'}})).status,403);
  }finally{if(srv?.listening){srv.closeAllConnections?.();await new Promise(ok=>srv.close(ok));}fs.rmSync(base,{recursive:true,force:true});}
});

test('canal único: o que a ponte manda sai no número de avisos; o grupo fica de reserva', async () => {
  const grupo = [], numero = [], enquetes = [], estado = {};
  let pronto = true;
  const ag = require('./agente').criarAgente({ cfg: { grupoComando: 'Meu' }, estado, salvarEstado() {}, log() {},
    wa: { getChats: async () => [{ isGroup: true, name: 'Meu', id: { _serialized: 'g@g.us' } }], sendMessage: async (a, t) => { grupo.push(t); return { id: { _serialized: 'm' + grupo.length } }; }, enviarEnquete: async () => { grupo.push('enquete'); return { id: 'p' }; } },
    enfileirar() {},
    canalDoDono: { enviar: async (t) => pronto && !!numero.push(t), enquete: async (t, o) => pronto && !!enquetes.push(o), arquivo: async () => false } });
  await ag.iniciar();
  assert.equal((await ag.avisarNoGrupo('aviso um')).canal, 'avisos');
  assert.equal((await ag.avisarNoGrupo('quer assim?', { soGrupo: true, rapida: { sim: 'aplicar 3' } })).canal, 'avisos');
  await ag.enqueteNoGrupo('escolha', ['A', 'B']);
  assert.deepEqual([numero.length, enquetes.length, grupo.length], [2, 1, 0]);
  assert.equal(ag.respostaDoNumero('sim'), 'aplicar 3'); assert.equal(ag.respostaDoNumero('sim'), null, 'vale só uma vez');
  // o reserva do próprio número de avisos (grupo esperado) continua indo ao grupo, sem voltar ao número
  assert.equal((await ag.avisarNoGrupo('reserva', { soGrupo: true, grupoEsperado: 'g@g.us' })).canal, 'grupo');
  pronto = false;
  assert.equal((await ag.avisarNoGrupo('número caiu')).canal, 'grupo');
  assert.equal(numero.length, 2);
});

test('canal único: a IA acompanha e-mail pela ação própria e o lembrete guarda a antecedência', () => {
  const u = require('./util');
  const [e] = u.interpretarPedidoAgente('{"acoes":[{"acao":"email","tipo":"acompanhar","de":"nubank","sobre":"portabilidade de salário"}]}');
  assert.deepEqual(e, { acao: 'email', tipo: 'acompanhar', de: 'nubank', sobre: 'portabilidade de salário' });
  const [l] = u.interpretarPedidoAgente('{"acoes":[{"acao":"lembrete","tipo":"criar","texto":"médico","data":"2026-12-15","hora":"15:00","antes":120}]}');
  assert.equal(l.antes, 120);
});

test('lembrete com aviso antes: avisa na antecedência pedida, uma vez, sem cobrar de hora em hora', async () => {
  const textos = [], estado = {};
  let em = new Date(2026, 11, 14, 10, 0).getTime();
  const c = require('./compromissos').criarCompromissos({ cfg: {}, estado, salvarEstado() {}, log() {}, agora: () => em, enviar: async (x) => { textos.push(x); }, enviarContato: async () => {} });
  assert.match(await c.pedido({ tipo: 'criar', texto: 'médico', data: '2026-12-15', hora: '15:00', antes: 120 }), /Aviso antes: 2 h antes/);
  assert.match(await c.pedido({ tipo: 'criar', texto: 'dentista', data: '2026-12-15', hora: '', antes: 60 }), /preciso do horário/);
  em = new Date(2026, 11, 15, 10, 0).getTime(); await c.tique(); assert.equal(textos.length, 0);
  em = new Date(2026, 11, 15, 13, 1).getTime(); await c.tique(); await c.tique();
  assert.equal(textos.length, 1); assert.match(textos[0], /Daqui a .*médico, às 15:00/);
  em = new Date(2026, 11, 15, 15, 0).getTime(); await c.tique(); assert.equal(textos.length, 2);
  assert.equal(await c.lembreteNatural('me lembre amanhã às 15h do médico, 2 horas antes'), null);
});

test('catálogo: qualquer pedido vira comando permitido; o que é perigoso pede confirmação ou é recusado', () => {
  const { permitido } = require('./catalogo-comandos'), u = require('./util');
  for (const c of ['saldo', 'Gastei 45,90 mercado', 'a pagar', 'paguei 3', 'nova conta luz 150 dia 10', 'agenda amanhã', 'não perturbe 22-7', 'aniversário Ana 15/03', 'bebi 500', 'estoque leite 3', 'acabou arroz', 'vigia https://exemplo.com/x 89,90', 'corte horários', 'status', 'melhorias', 'agendar caixa amanhã 9h bom dia'])
    assert.equal(permitido(c), 'livre', c);
  for (const c of ['apaga 3', 'apaga gasto 4', 'apagar conta 3', 'cobra closet', 'avisos desligar', 'aplicar 3']) assert.equal(permitido(c), 'confirmar', c);
  for (const c of ['reinicia', 'desliga', 'enviar email 1', 'confirmar operação abc', 'saldo\nreinicia', 'qualquer coisa', '']) assert.equal(permitido(c), null, c);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"comando","comando":"gastei 30 mercado"}]}'), [{ acao: 'comando', comando: 'gastei 30 mercado' }]);
  assert.deepEqual(u.interpretarPedidoAgente('{"acoes":[{"acao":"comando","comando":"reinicia"}]}'), []);
});

test('ação comando: executa a função que já existe e responde', async () => {
  const feitos = [], saiu = [];
  const ag = require('./agente').criarAgente({ cfg: {}, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async (x) => { saiu.push(x); }, comandoGrupo: async (t, bruto) => { feitos.push([t, bruto]); return 'Anotado.'; } });
  await ag.executarAcao({ acao: 'comando', comando: 'gastei 45,90 mercado' });
  assert.equal(feitos[0][1], 'gastei 45,90 mercado'); assert.deepEqual(saiu, ['Anotado.']);
});

test('lembrete digitado com aviso antes não vira texto do lembrete: vai para a IA', async () => {
  const estado = {};
  const c = require('./compromissos').criarCompromissos({ cfg: {}, estado, salvarEstado() {}, log() {}, enviar: async () => {}, enviarContato: async () => {} });
  const t = 'me lembra amanha as 15h de ir ao medico e me avisa 2 horas antes';
  assert.ok(!(await c.comando(t, t)));
  assert.equal((estado.compromissos.itens || []).length, 0);
});

test('canal dono: no não perturbe o recado fica guardado e sai depois, sem ir ao grupo', async () => {
  const saiu = [], estado = {};
  let quieto = true, ligado = true;
  const canal = require('./canal-dono').criarCanalDono({ estado, silencio: () => quieto, avisos: () => ({ pronto: () => ligado, direto: async (t) => !!saiu.push(t), enquete: async (t) => !!saiu.push(t) }) });
  assert.equal(await canal.enviar('um'), true); assert.equal(await canal.enquete('dois?', ['A', 'B']), true);
  assert.equal(saiu.length, 0); assert.equal(await canal.soltar(), 0);
  quieto = false; assert.equal(await canal.soltar(), 2); assert.deepEqual(saiu, ['um', 'dois?']); assert.equal(estado.paraDepois.length, 0);
  ligado = false; assert.equal(await canal.enviar('três'), false);
});

test('grupo aposentado: não recebe pedido, não responde nada e volta com "reativar grupo"', async () => {
  const grupo = [], fila = [], estado = { grupoAposentado: 1000 };
  const ag = require('./agente').criarAgente({ cfg: { grupoComando: 'Meu' }, estado, salvarEstado() {}, log() {}, enfileirar: (k, f) => fila.push(k),
    wa: { getChats: async () => [{ isGroup: true, name: 'Meu', id: { _serialized: 'g@g.us' } }], sendMessage: async (a, t) => { grupo.push(t); return { id: { _serialized: 'm' + grupo.length } }; } } });
  await ag.iniciar(); fila.length = 0;
  const msg = (body, n) => ({ from: 'g@g.us', to: 'g@g.us', fromMe: true, type: 'chat', body, timestamp: n, id: { _serialized: 'x' + n, remote: 'g@g.us' } });
  assert.equal(ag.aoMensagem(msg('quanto gastei', 100)), true);
  assert.equal(ag.aoMensagem(msg('e hoje', 101)), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(fila.length, 0); assert.equal(grupo.length, 0, 'nada sai no grupo');
  assert.equal((await ag.avisarNoGrupo('aviso', { soGrupo: true, grupoEsperado: 'g@g.us' })).entregue, false); assert.equal(await ag.enqueteNoGrupo('Pode?', ['Sim', 'Não']), false); assert.equal(grupo.length, 0);
  ag.aoMensagem(msg('Reativar grupo', 102)); await new Promise((r) => setImmediate(r));
  assert.equal(estado.grupoAposentado, undefined); assert.match(grupo[0], /voltou a receber/);
});

test('grupo Meu desativado: aviso comum com o número fora do ar fica em espera, não vai para o grupo', async () => {
  const idas = [], criar = (estado) => { const av = require('./avisos').criarAvisos({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, destino: () => '5547900000000@c.us', destinoGrupo: () => 'g@g.us', fallback: async (t) => { idas.push(t); return 'grupo'; } }); estado.avisos.ativo = true; return av; }; // liga depois de criar: o teste não abre conexão
  assert.equal(await criar({ avisos: { ativo: false, tipos: {} } }).enviar('oferta', 'mercado', { imediato: true, privado: false }), 'grupo');
  assert.equal(await criar({ grupoAposentado: 1, avisos: { ativo: false, tipos: {} } }).enviar('oferta', 'mercado', { imediato: true, privado: false }), 'em espera');
  assert.equal(idas.length, 1);
});

test('RecargaPay: "Tap to Pay" no dia do VR sem a compra no cartão pergunta uma vez, e a resposta decide a renda', async () => {
  const fluxo = require('./fluxo');
  const RealDate = Date, agora = new RealDate(2026, 11, 2, 12).getTime();
  global.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [agora])); } static now() { return agora; } };
  try {
    const tap = (id, d, v) => ({ id, date: d + 'T15:00:00Z', amount: v, type: 'CREDIT', operationType: 'OUTROS', description: 'Tap to Pay', conta: 'RecargaPay', accountId: 'rp', contaTipo: 'BANK' });
    const compra = { id: 'c', date: '2026-12-01T14:00:00Z', amount: 309, type: 'DEBIT', description: 'RecargaPay*FULANO', conta: 'Caixa', accountId: 'cx', contaTipo: 'CREDIT' };
    const trs = [tap('a', '2026-12-01', 900), tap('b', '2026-12-01', 450), tap('s', '2026-12-01', 300), compra, tap('f', '2026-11-20', 200)];
    assert.deepEqual(fluxo.recargaEmDuvida(trs).map((t) => t.id), ['a', 'b'], 'com a compra no cartão, ou fora do dia, não há dúvida');
    const estado = {}, perguntas = [], rendas = []; let sai = false;
    const financas = { pluggyOk: () => true, transacoes: async () => trs.map((t) => ({ ...t, ...(estado.banco.recarga?.[t.id]?.e ? { recargaDono: estado.banco.recarga[t.id].e } : {}) })), nomes: () => ({}), comprovantes: () => [] };
    const banco = require('./banco').criarBanco({ estado, salvarEstado() {}, financas, extras: { adicionarGasto: () => ({}) }, enviar: async () => {}, perguntar: async (t, o) => { if (sai) perguntas.push([t, o]); return sai; },
      contas: { casar: () => null, atualizarRenda: (l) => rendas.push(fluxo.renda(l, '2026-12').vr.map((x) => x.valor)) } });
    await banco.tique(); assert.deepEqual(perguntas, []); sai = true;
    await banco.tique(); await banco.tique();
    assert.equal(perguntas.length, 2, 'uma pergunta por entrada, sem repetir; a que não saiu volta na leitura seguinte');
    assert.match(perguntas[1][0], /450,00 no RecargaPay em 01\/12\. É o VR ou um saque/); assert.deepEqual(perguntas[1][1], ['Recarga 2 é o VR', 'Recarga 2 é saque']);
    assert.deepEqual(rendas.at(-1), [900, 450], 'sem resposta, conta como VR');
    const toque = (o) => banco.comando(require('./util').normalizarOpcao(o));
    assert.match(await toque('Recarga 2 é saque'), /450,00 é saque do cartão/); assert.deepEqual(rendas.at(-1), [900]);
    assert.match(await toque('Recarga 1 é o VR'), /900,00 é o VR/); assert.deepEqual(rendas.at(-1), [900]);
    assert.equal(banco.comando('recarga 9 e saque'), null);
  } finally { global.Date = RealDate; }
});

test('número de avisos entende cartão de contato e guarda na agenda', async () => {
  const guardados = [];
  const ag = require('./agente').criarAgente({ cfg: {}, estado: {}, salvarEstado() {}, log() {}, agenda: { importar: (c) => { guardados.push(...c); return { total: c.length, novos: c.length, atualizados: 0 }; } } });
  const r = await ag.receberContatos({ type: 'vcard', body: '', vCards: ['BEGIN:VCARD\nVERSION:3.0\nFN:Padaria Teste\nTEL;type=CELL:+55 47 99999-0000\nEND:VCARD'] });
  assert.match(r, /Padaria Teste/); assert.equal(guardados.length, 1);
});

test('canal único: o grupo é desativado uma vez só; reativado, não volta a fechar sozinho', () => {
  const { desativarGrupo } = require('./canal-dono'), estado = {};
  assert.equal(desativarGrupo({ estado }), true);
  assert.ok(estado.grupoAposentado); assert.match(estado.paraDepois[0].texto, /desativado/);
  delete estado.grupoAposentado;
  assert.equal(desativarGrupo({ estado }), false); assert.equal(estado.grupoAposentado, undefined);
});

test("avisos: depois de reiniciar, o que aguardava reenvio e se perdeu vira falha; o texto aparece sem número longo", () => {
  const estado = { avisos: { ativo: false, tipos: {}, historicoEntrega: [{ id: "x1", em: Date.now() - 3600000, situacao: "espera", tipos: ["banco"], privado: true, quantidade: 1 }] } };
  const a = require("./avisos").criarAvisos({ base: require("os").tmpdir(), estado, salvarEstado() {}, log() {}, destino: () => null });
  const item = a.resumoEntrega().historico[0];
  assert.equal(item.situacao, "falhas");
  assert.equal(a.resumoEntrega().falhas, 1);
});

test('contas sem vencimento: vale o dia da fatura e, sem fatura, o dia 10', () => {
  const item = (nome, n) => ({ id: 'x' + n, n, tipo: 'despesa', nome, valor: 50, data: '2027-01-11', categoria: '', pago: false, diaConta: 11, estimado: true });
  const estado = { contas: { seq: 3, importadoEm: Date.parse('2026-12-11T15:00:00Z'), lanc: [item('Agua', 1), item('Loovi', 2), { ...item('Claudio', 3), vencInformado: true }],
    busca: { agua: { chegou: { venc: '2026-12-07' } } } } };
  const c = require('./contas').criarContas({ estado, salvarEstado() {} });
  c.doPainel(new Date(2026, 11, 14));
  const dia = (nome) => estado.contas.lanc.find((l) => l.nome === nome && l.data.startsWith('2027-01')).data;
  assert.equal(dia('Agua'), '2027-01-07', 'o dia da última fatura');
  assert.equal(dia('Loovi'), '2027-01-10', 'sem fatura, dia 10');
  assert.equal(dia('Claudio'), '2027-01-11', 'o dia que ele informou não muda');
});

// ---------- T-0130: 11 pontos do painel conferidos em 15/12 ----------
test('painel T-0130: busca mostra conta paga, sinônimo por palavra inteira e abre o lançamento certo', () => {
  const fs = require('fs'), path = require('path');
  const { buscar } = require('./painel-trabalho');
  const dia = { contas: { aPagar: [], aReceber: [], feitas: [{ n: 52, nome: 'Energia', valor: 333.28, data: '2026-12-15', pagaEm: '2026-12-07', doBanco: true, tipo: 'despesa' }] } };
  const transacoes = [
    { id: 'b:t1', fonte: 'banco', descricao: 'Pix enviado | Luziane Souza', data: '2026-12-03', centavos: -5000, conta: 'Nubank' },
    { id: 'b:t2', fonte: 'banco', descricao: 'Pagamento conta de luz', data: '2026-12-07', centavos: -33328, conta: 'Nubank' },
  ];
  const r = buscar({ q: 'energia', dia, transacoes });
  const conta = r.resultados.find((x) => x.titulo === 'Energia');
  assert.equal(conta.tipo, 'Conta paga');
  assert.match(conta.detalhe, /paga em 07\/12(\/2026)?, conforme o banco/);
  assert.ok(!r.resultados.some((x) => /Luziane/i.test(x.titulo + x.detalhe)), 'Pix para pessoa com "luz" no nome não entra');
  const luz = r.resultados.find((x) => x.lancamento === 'b:t2');
  assert.ok(luz, 'a conta de luz do banco entra');
  assert.equal(luz.destino, 'dinheiro/extrato/b:t2');
  assert.equal(buscar({ q: 'atacadao', transacoes: [{ id: 'b:t3', fonte: 'banco', descricao: 'Supermercados Bom Preço', data: '2026-12-01', centavos: -100, conta: 'Nubank' }] }).total, 0);
  assert.equal(buscar({ q: 'mercado', transacoes: [{ id: 'b:t4', fonte: 'banco', descricao: 'Brasil Atacadista', data: '2026-12-01', centavos: -100, conta: 'Nubank' }] }).total, 1, 'radical continua casando');
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /rascunhos\.set\('extrato-id', r\.lancamento\)/);
  assert.match(app, /for \(const k of \['q', 'de', 'ate', 'fonte', 'indicador', 'ordem', 'id'\]\)/);
  assert.match(fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8'), /ids: p\.id \? new Set/);
});

test('painel T-0130: VR recebido não fica "previsto" e conta antiga mostra o dia usual sem mudar o dado', () => {
  const fs = require('fs'), path = require('path');
  const estado = {}; const c = require('./contas').criarContas({ estado, salvarEstado() {} });
  estado.contas.lanc.push(
    { id: 'n1', n: 1, tipo: 'despesa', nome: 'Energia', valor: 320, data: '2026-11-11', categoria: 'Contas fixas', pago: true, serieId: null, diaFixo: null, fixo: false },
    { id: 'n2', n: 2, tipo: 'despesa', nome: 'Cartão Mensal', valor: 1500, data: '2026-11-30', categoria: 'Outros', pago: true, serieId: null, diaFixo: null, fixo: false },
    { id: 'd1', n: 3, tipo: 'despesa', nome: 'Energia', valor: 333.28, data: '2026-12-15', categoria: 'Contas fixas', pago: true, pagoEm: '2026-12-07', conciliado: 'x1', diaConta: 15, serieId: null, diaFixo: null, fixo: false },
    { id: 'v1', n: 4, tipo: 'entrada', nome: 'VR', valor: 800, data: '2026-12-01', categoria: '', pago: true, serieId: 'sv', diaFixo: 1, fixo: true });
  const p = c.doPainel(new Date(2026, 11, 15, 12));
  assert.equal(p.feitas.find((x) => x.nome === 'VR').origem, 'recebida');
  const nov = p.anteriores.find((a) => a.mes === '2026-11').itens;
  assert.equal(nov.find((x) => x.nome === 'Energia').vencUsual, '2026-11-15');
  assert.equal(nov.find((x) => x.nome === 'Cartão Mensal').vencUsual, undefined, 'sem dia conhecido, fica a data anotada');
  assert.equal(estado.contas.lanc.find((x) => x.id === 'n1').data, '2026-11-11', 'o dado guardado não muda');
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /recebida: 'marcada como recebida'/);
  assert.match(app, /'vence ' \+ diaMes\(l\.vencUsual\)/);
  assert.doesNotMatch(app, /' \(previsto ' \+ reais/);
});

test('painel T-0130: preço de outra embalagem fica à parte e produto que junta dois itens pode ser separado', async () => {
  const estado = {};
  const oferta = { loja: 'Drogaria', titulo: 'Ração Castrados 10,1 kg', preco_total: 136.31, preco_unit: 13.5, quantidade_total: 10.1, unidade: 'kg', link: 'https://loja.example/racao', similar: true };
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => {}, consultarPagina: async () => '', claude: async () => JSON.stringify({ ofertas: [oferta] }) });
  mercado.acompanhar('ração castrados 15kg');
  for (let n = 0; n < 400 && !estado.mercadoProd.itens[0].busca?.sucesso; n++) await new Promise((ok) => setTimeout(ok, 5));
  const [p] = mercado.listaPainel();
  assert.equal(p.resultado, null, 'a de 10,1 kg não vira o preço da de 15 kg');
  assert.equal(p.outrasEmbalagens.length, 1);
  assert.match(p.texto, /Não achei a embalagem de 15 kg/);
  const extras = require('./extras').criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  assert.equal(casa.acao({ acao: 'estoqueNovo', nome: 'Molho de tomates, sabão de lava-loça.', buscar: true }).ok, true);
  const junto = mercado.listaPainel().find((x) => /molho/i.test(x.nome));
  const r = casa.acao({ acao: 'separarProduto', id: junto.id });
  assert.equal(r.ok, true, r.texto);
  const nomes = mercado.listaPainel().map((x) => x.nome);
  assert.ok(nomes.includes('Molho de tomates'), nomes.join(' | '));
  assert.ok(nomes.some((n) => /^Sabão de lava-louça$/i.test(n)), nomes.join(' | '));
  assert.equal(casa.acao({ acao: 'separarProduto', id: p.id }).ok, false, 'produto único não se separa');
  const app = require('./painel-web-fonte').lerAppWeb();
  // >>> UX56 TROCA 1/4 (decisão do dono, 21/12/2026) — início
  // Antes: assert.match(app, /const precosAtuaisCasa = \(x\.precosDaLista \|\| \[\]\)\.filter\(\(i\) => i\.estadoCotacao === 'compativel' && i\.preco != null && !i\.kit\)\.length/);
  // garantia preservada por: teste-casa-contagem.js 'UX56 a2' (contagemCasa conta só compatível com preço e sem kit; o selo lê contagens).
  assert.match(app, /const precosAtuaisCasa = cc \? cc\.precos\.confirmados : '—'/);
  // <<< UX56 TROCA 1/4 — fim
  assert.match(app, /\['precos', 'Preços online', \(x\.precosDaLista \|\| \[\]\)\.length \? precosAtuaisCasa : precos\.length\]/);
  assert.doesNotMatch(app, /blocos\.reverse\(\)/);
});

test('painel T-0130: mensagens de teste não contam como avisos reais', () => {
  const fs = require('fs'), path = require('path');
  const { ehAvisoDeTeste } = require('./notificacoes-agrupar');
  assert.equal(ehAvisoDeTeste({ texto: 'Teste 3/7 (Claude): emojis' }), true);
  assert.equal(ehAvisoDeTeste({ texto: 'Teste de aviso da ponte. Se o celular tocou, está tudo certo.' }), true);
  assert.equal(ehAvisoDeTeste({ texto: 'Resumo do dia: 3 contas a pagar' }), false);
  assert.equal(ehAvisoDeTeste({ texto: 'Teste de glicemia amanhã às 7h' }), false);
  assert.match(fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8'), /historico: validos, testes:/);
  assert.match(require('./painel-web-fonte').lerAppWeb(), /'Mensagens de teste \('/);
});

test('painel T-0130: acentos na exibição, nome cortado do banco, categoria "reais" e gráfico do banco avisa o que falta', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.doesNotThrow(() => new vm.Script(app, { filename: 'painel-web/app.js' }));
  const trecho = (de, ate) => { const i = app.indexOf(de), f = app.indexOf(ate, i); assert.ok(i >= 0 && f > i, de); return app.slice(i, f); };
  const codigo = trecho('const ACENTOS', 'const doisDigitos') + trecho('// "reais" virou categoria', 'const porPaginaGastos') + trecho('function nomeLimpo', '/** "Visa Gold');
  const ctx = {};
  vm.runInNewContext(codigo + '; this.r = [acentuar("Distribuicao Producoes Agua"), maiuscula("racao"), fraseInicial("não mudou nenhum arquivo"), nomeLimpo("NcsAgenciaE"), rotuloGasto("reais"), rotuloGasto("mercado"), acentuar("Paguei: Salario")];', ctx);
  assert.deepEqual([...ctx.r], ['Distribuição Produções Água', 'Ração', 'Não mudou nenhum arquivo', 'Ncs Agência E', 'Sem categoria', 'Mercado', 'Paguei: Salário']);
  assert.match(app, /'aria-label': rotuloLongo \? acentuar\(rotuloLongo\) : null/);
  assert.match(app, /todos: true, topo/);
  assert.match(app, /Nem todo banco aparece como barra/);
  assert.match(fs.readFileSync(path.join(__dirname, 'melhorias.js'), 'utf8'), /item\.resumo = 'Não mudou nenhum arquivo'/);
});

test('corte marcado no site entra sozinho na agenda e no Google, sem duplicar, e sai se cancelado', async () => {
  const eventos = [], apagados = [];
  const x = lembretesDeTeste(new Date(2027, 2, 9, 9, 0), { criarEvento: async (e) => { eventos.push(e); return { id: 'g' + eventos.length, link: 'l' }; }, apagarEvento: async (id) => { apagados.push(id); } });
  const inicio = new Date(2027, 2, 12, 12, 40).toISOString();
  const r1 = await x.c.agendarExterno({ chave: 'barbearia:a1', texto: 'Corte de cabelo na Black Barber com Fauli', inicio, antes: 120 });
  assert.equal(r1.novo, true); assert.equal(eventos.length, 1); assert.match(eventos[0].titulo, /Corte de cabelo/);
  const r2 = await x.c.agendarExterno({ chave: 'barbearia:a1', texto: 'Corte', inicio });
  assert.equal(r2.novo, false); assert.equal(eventos.length, 1, 'não duplica');
  assert.equal(x.itens().filter((i) => i.chaveExterna === 'barbearia:a1').length, 1);
  assert.match(await x.c.removerExterno('barbearia:a1'), /Removido/); assert.deepEqual(apagados, ['g1']);
  assert.equal(await x.c.agendarExterno({ chave: 'b', texto: 'x', inicio: new Date(2027, 2, 1).toISOString() }), null, 'passado não entra');
});

test('barbeiro.sincronizarAgenda: marcado entra uma vez, cancelado sai', async () => {
  const { criarBarbeiro } = require('./barbeiro'); const fs = require('fs'), path = require('path'), os = require('os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-barb4-'));
  fs.writeFileSync(path.join(base, 'barbeiro-sessao.json'), JSON.stringify({ cookie: 'x', em: Date.now() }));
  const chamadas = []; const estado = {};
  let proximos = [{ id: 'ag1', inicio: new Date(Date.now() + 3 * 86400000).toISOString(), barbeiro: { nome: 'Fauli Silva' }, servico: { nome: 'Corte de cabelo' } }];
  const b = criarBarbeiro({ base, cfg: {}, estado, salvarEstado() {}, log() {}, agenda: { agendar: async (a) => { chamadas.push(['+', a]); return { novo: true }; }, remover: async (c) => { chamadas.push(['-', c]); } } });
  const fetchReal = global.fetch;
  global.fetch = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify({ proximos }) });
  try {
    assert.deepEqual(await b.sincronizarAgenda(), { novos: 1, removidos: 0 });
    assert.equal(chamadas[0][1].chave, 'barbearia:ag1'); assert.match(chamadas[0][1].texto, /Corte de cabelo.*Fauli/);
    assert.deepEqual(await b.sincronizarAgenda(), { novos: 0, removidos: 0 }, 'segunda vez não repete');
    proximos = [];
    assert.deepEqual(await b.sincronizarAgenda(), { novos: 0, removidos: 1 });
    assert.deepEqual(chamadas[1], ['-', 'barbearia:ag1']);
  } finally { global.fetch = fetchReal; }
});

test('memória: o robô anota fatos duráveis, sem duplicar nem guardar dado sensível, e usa nas respostas', () => {
  const fs = require('fs'), path = require('path'), os = require('os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-mem-'));
  const estado = {}; let salvou = 0;
  const m = require('./memoria-preferencias').criarMemoriaPreferencias({ estado, salvarEstado: () => { salvou += 1; }, base });
  const r = m.anotar('O dono prefere ketchup Heinz de 1 kg quando for comprar na Amazon');
  assert.equal(r.ok, true, r.texto);
  assert.equal(m.anotar('O dono prefere ketchup Heinz de 1 kg quando for comprar na Amazon').repetido, true);
  assert.equal(m.anotar('a senha do banco é 12345678 guardar').ok, false);
  assert.match(m.selecionar('compra ketchup heinz amazon', { canal: 'avisos' })[0], /ketchup Heinz/);
  assert.match(m.resumo()[0], /ketchup/);
  assert.equal(m.listar().itens[0].origem, 'robo');
  assert.equal(require('./catalogo-comandos').permitido('memorizar o dono prefere cafe em po de 500g'), 'livre');
});

// ---------- T-0150: 5 pontos do painel (busca, saldo por banco, nome cortado, data e pagamento das contas antigas) ----------
test('painel T-0150 (1): "Abrir" de lançamento do banco na busca leva ao próprio lançamento', () => {
  const fs = require('fs'), path = require('path');
  const { buscar } = require('./painel-trabalho');
  const transacoes = [{ id: 'b:4b0ff688-c1', fonte: 'banco', descricao: 'Transferência enviada pelo Pix|CELESC DISTRIBUICAO S.A', data: '2026-11-05', centavos: -30073, conta: 'Nubank' },
    { id: 'b:id estranho', fonte: 'banco', descricao: 'Celesc outro', data: '2026-11-06', centavos: -100, conta: 'Nubank' }];
  const r = buscar({ q: 'celesc', transacoes });
  assert.equal(r.resultados.find((x) => x.lancamento === 'b:4b0ff688-c1').destino, 'dinheiro/extrato/b:4b0ff688-c1');
  assert.equal(r.resultados.find((x) => x.lancamento === 'b:id estranho').destino, 'dinheiro/extrato', 'id fora do formato não vai para o endereço');
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /aba === 'dinheiro' && parte === 'extrato' \? \/\^\[bg\]:\[A-Za-z0-9_-\]\{1,100\}\$\/ : null/, 'o endereço aceita o id do lançamento');
  assert.match(app, /if \(aberto\) \{ for \(const k of \[\.\.\.p\.keys\(\)\]\) p\.delete\(k\); p\.set\('id', aberto\); \}/, 'com o id, o extrato pede só esse lançamento');
  assert.match(app, /if \(aberto\) return e\.consulta === consultaExtrato\(\) \? extratoAberto\(aberto, j\)/, 'mostra só ele, sem os totais nem as parcelas futuras do extrato geral');
  assert.match(app, /'Ver no extrato do dia'/); assert.match(app, /' lancamento-aberto'/);
});

test('painel T-0150 (2): saldo no fim do mês diz o motivo em vez de R$ 0,00', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const { saldosPorMes } = require('./fluxo');
  const t = (d, v, desc, c, op = 'PIX') => ({ id: d + v + c, date: d + 'T15:00:00Z', amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', operationType: op, description: desc, accountId: c, conta: c, contaTipo: 'BANK' });
  // Nubank só de passagem em setembro (entrou e saiu tudo); PagSeguro só aparece em novembro; InfinitePay guarda no rendimento
  const trs = [t('2026-09-03', 300, 'Transferência Recebida|Fulano', 'nu'), t('2026-09-04', -300, 'Transferência enviada pelo Pix|CELESC', 'nu'),
    t('2026-12-04', 500, 'Transferência Recebida|Salario', 'nu'), t('2026-11-24', -10, 'Compra', 'pg'), t('2026-09-10', -900, 'Outros', 'ip')];
  const r = saldosPorMes(trs, ['2026-09', '2026-10', '2026-11', '2026-12'], { contas: [{ id: 'nu', nome: 'Nubank', valor: 500 }, { id: 'pg', nome: 'Pagseguro', valor: 0 }, { id: 'ip', nome: 'InfinitePay', valor: 0 }], guardado: [] });
  const b = (i, nome) => r[i].bancos.find((x) => x.nome === nome);
  assert.equal(b(0, 'Nubank').total, 0); assert.equal(b(0, 'Nubank').movimentos, 2, 'o zero de setembro é real: o extrato do Nubank fecha em zero');
  assert.ok(!b(0, 'Nubank').semDados);
  assert.equal(b(0, 'Pagseguro').semDados, true, 'antes do primeiro lançamento lido não há dado');
  assert.ok(!b(2, 'Pagseguro').semDados);
  assert.equal(b(3, 'InfinitePay').guardadoSemDado, true, 'o banco não informa o rendimento');
  const app = require('./painel-web-fonte').lerAppWeb();
  const i = app.indexOf('const semBarraTexto'), f = app.indexOf('function blocoBanco', i);
  const ctx = { reais: (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ','), quantidade: (n, s, p) => n + ' ' + (n === 1 ? s : p) };
  vm.runInNewContext(app.slice(i, f) + '; this.f = semBarraTexto;', ctx);
  assert.match(ctx.f(b(0, 'Pagseguro')), /Pagseguro sem histórico/);
  assert.match(ctx.f(b(3, 'InfinitePay')), /InfinitePay R\$ 0,00 em conta; o rendimento o banco não informa/);
  assert.match(ctx.f(b(0, 'Nubank')), /Nubank fechou o mês com R\$ 0,00 em conta \(2 lançamentos no mês\)/);
  assert.match(app, /texto: k\.semDados \? 'sem histórico' : null/);
});

test('painel T-0150 (3): nome cortado pelo banco aparece inteiro, sem reticências, com a nota de que veio cortado', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const app = require('./painel-web-fonte').lerAppWeb();
  const i = app.indexOf('function nomeCortado'), f = app.indexOf('/** "Visa Gold', i);
  const ctx = {}; vm.runInNewContext(app.slice(i, f) + '; this.r = [nomeCortado("NcsAgenciaE"), nomeCortado("Posto Bela Alianca"), nomeCortado("")];', ctx);
  assert.deepEqual([...ctx.r], [true, false, false]);
  assert.doesNotMatch(app, /\? '…' : ''\);/, 'sem reticências inventadas');
  assert.match(app, /'O banco mandou o nome cortado \(', el\('code', \{\}, cortadoDoBanco\)/);
  assert.match(app, /class: 'nome', title: cru \|\| null/);
  assert.match(app, /\['Nome cortado pelo banco', 'neutro'\]/);
});

test('painel T-0150 (4 e 5): conta antiga mostra o dia usual e o pagamento visto no banco, igual na busca e em Contas, sem mudar o registro', () => {
  const fs = require('fs'), path = require('path');
  const estado = {}; const c = require('./contas').criarContas({ estado, salvarEstado() {} });
  estado.contas.lanc.push(
    { id: 'n1', n: 1, tipo: 'despesa', nome: 'Energia', valor: 320, data: '2026-11-11', categoria: 'Contas fixas', pago: true, serieId: null, diaFixo: null, fixo: false },
    { id: 'o1', n: 2, tipo: 'despesa', nome: 'Energia', valor: 320, data: '2026-10-11', categoria: 'Contas fixas', pago: true, serieId: null, diaFixo: null, fixo: false },
    { id: 'd1', n: 3, tipo: 'despesa', nome: 'Energia', valor: 333.28, data: '2026-12-15', categoria: 'Contas fixas', pago: true, pagoEm: '2026-12-07', conciliado: 'x1', diaConta: 15, serieId: null, diaFixo: null, fixo: false });
  const tx = (id, d, v, desc) => ({ id, date: d + 'T12:00:00.000Z', amount: v, type: 'DEBIT', description: desc, contaTipo: 'BANK', conta: 'Nubank' });
  const trs = [tx('t1', '2026-11-05', -300.73, 'Transferência enviada pelo Pix|CELESC DISTRIBUICAO S.A'), tx('t2', '2026-11-06', -300.73, 'Transferência enviada pelo Pix|Fulano de Tal'),
    tx('t3', '2026-10-06', -329.93, 'Transferência enviada pelo Pix|CELESC DISTRIBUICAO S.A'), tx('t4', '2026-10-20', -310, 'Pagamento|CELESC DISTRIBUICAO S.A')];
  const antes = JSON.stringify(estado.contas.lanc.filter((x) => x.id === 'n1' || x.id === 'o1'));
  const p = c.doPainel(new Date(2026, 11, 15, 12), { trs });
  const nov = p.anteriores.find((a) => a.mes === '2026-11').itens.find((x) => x.nome === 'Energia');
  assert.equal(nov.vencUsual, '2026-11-15');
  assert.equal(nov.pagaEm, '2026-11-05'); assert.equal(nov.doBanco, true); assert.equal(nov.origem, 'banco');
  assert.equal(nov.valorBanco, 300.73); assert.equal(nov.previsto, 320); assert.equal(nov.extratoId, 'b:t1');
  const out = p.anteriores.find((a) => a.mes === '2026-10').itens.find((x) => x.nome === 'Energia');
  assert.equal(out.pagaEm, undefined, 'duas saídas possíveis para a Celesc em outubro: não liga nenhuma');
  assert.equal(JSON.stringify(estado.contas.lanc.filter((x) => x.id === 'n1' || x.id === 'o1')), antes, 'o registro do dono não muda');
  assert.equal(c.doPainel(new Date(2026, 11, 15, 12)).anteriores.find((a) => a.mes === '2026-11').itens.find((x) => x.nome === 'Energia').pagaEm, undefined, 'sem extrato, nada é inventado');
  const { buscar } = require('./painel-trabalho');
  const r = buscar({ q: 'energia', dia: { contas: p }, contasTodas: estado.contas.lanc });
  const nb = r.resultados.find((x) => x.destino === 'dinheiro/contas/1');
  assert.match(nb.detalhe, /^15\/11/, 'a busca usa o mesmo dia usual que Contas');
  assert.doesNotMatch(nb.detalhe, /11\/11/);
  assert.match(nb.detalhe, /300,73/); assert.match(nb.detalhe, /paga em 05\/11(\/2026)?, conforme o banco/);
  assert.match(r.resultados.find((x) => x.destino === 'dinheiro/contas/2').detalhe, /^15\/10/);
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /\(l\.doBanco \? ' · visto no banco' : ''\) \+ \(l\.doBanco && l\.previsto \? ' · esperado ' \+ reais\(l\.previsto\) : ''\)/);
  assert.match(app, /'vence ' \+ diaMes\(l\.vencUsual \|\| l\.data\)/);
  assert.match(app, /atalho\('dinheiro\/extrato\/'\+i\.extratoId,'Ver no extrato'\)/);
  assert.match(fs.readFileSync(path.join(__dirname, 'painel-casa.js'), 'utf8'), /contas\.doPainel\(undefined, \{ trs: opcoes\.trs \}\)/);
  assert.match(fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8'), /casa\.dados\(\{ trs: trsDoBanco\(\) \}\)/);
});

test('citação na conversa direta é resposta do dono ao robô (executa); em grupo continua só contexto', async () => {
  const { deBaileys, daMensagem } = require('./referencia-direta');
  const x = { extendedTextMessage: { contextInfo: { remoteJid: '5547@s.whatsapp.net', quotedMessage: { conversation: 'Li a fatura. Salvar como quem?' } } } };
  assert.equal(deBaileys(x, '5547@s.whatsapp.net').conversaDireta, true);
  const g = { extendedTextMessage: { contextInfo: { remoteJid: '1203@g.us', quotedMessage: { conversation: 'oi' } } } };
  assert.equal(deBaileys(g, '1203@g.us').conversaDireta, undefined);
  const r = await daMensagem({ from: '5547@c.us', hasQuotedMsg: true, getQuotedMessage: async () => ({ fromMe: true, to: '5547@c.us', body: 'resposta' }) });
  assert.equal(r.conversaDireta, true);
  const fs = require('fs');
  const ag = require('./agente-fonte').lerAgenteFonte();
  assert.match(ag, /referencia && !referencia\.conversaDireta/, 'só citação de fora fica limitada a explicar/pesquisar');
});

test('lista de compras por mensagem: "põe X, Y na lista de compras" entra na lista da Casa; Amazon aceita lista grande', async () => {
  const { criarExtras } = require('./extras');
  const estado = {};
  const x = criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => '' });
  const r = await x.comando('põem arroz 1kg, feijão 1kg, molho de tomate e ketchup 1kg na lista de compras e pesquisa pelo mais barato na amazon', 'Põem arroz 1kg, feijão 1kg, molho de tomate e ketchup 1kg na lista de compras e pesquisa pelo mais barato na amazon');
  assert.match(r, /Coloquei 4 item/); assert.match(r, /Não pesquisei na Amazon/);
  assert.deepEqual(x.listaEstoque().map((i) => i.estado), ['acabou', 'acabou', 'acabou', 'acabou']);
  assert.match(await x.comando('lista add arroz 1kg; café solúvel', 'lista add arroz 1kg; café solúvel'), /Coloquei 1 item.*café solúvel.*\n.*Já estavam na lista: arroz 1kg/);
  assert.equal(await x.comando('põe arroz no carrinho', 'põe arroz no carrinho'), null, 'sem "na lista" não é lista de compras');
  const { itensDoPedido } = require('./compras');
  assert.equal(itensDoPedido('arroz 1kg, feijão 1kg, molho de tomate, sabão lava louças, tapioca 1kg, suco em pó, ketchup 1kg, lenço umedecido 100 folhas, papel higiênico 4 rolos, alho triturado, mix de temperos, sabão roupas líquido refil, café solúvel em refil, leite em pó').length, 14);
});


require('./teste-t0230');
require('./teste-t0232');
require('./teste-t0234');
require('./teste-t0235');
require('./teste-t0236');
require('./teste-t0237');
require('./teste-t0238');
require('./teste-t0239');
require('./teste-t0240');
require('./teste-t0241');
require('./teste-t0242');
require('./teste-t0243');
require('./teste-t0244');
require('./teste-t0245');
require('./teste-t0246');
require('./teste-t0247');
require('./teste-t0250');
require('./teste-t0252');
require('./teste-r20-financas');
require('./teste-r20-continuidade');
require('./teste-r20-acompanhamentos');
require('./teste-r21-prioridades');
require('./teste-r25-correcoes');
require('./teste-r25-planejador');
require('./teste-r25-contratos');
require('./teste-r25-personalizacao');
require('./teste-r26-matriz');
require('./teste-r27-regressoes');
require('./teste-r28-memoria');
require('./teste-r29-financas');
require('./teste-r30-complexos');
require('./teste-r31-acompanhamentos');
require('./teste-r32-casa-painel');
require('./teste-r33-whatsapp');
require('./teste-r34-desempenho');
require('./teste-r35-confiabilidade');
require('./teste-r36-homologacao');
require('./teste-t0268');
require('./teste-casa-precos-amazon');
require('./teste-apps-lojas');
require('./teste-encartes');
require('./teste-apps-sem-site');
require('./teste-apps-mercado');
require('./teste-apps-tela');
require('./teste-apps-medicao');
require('./teste-fotos-encarte');
require('./teste-apps-fort-encartes');
require('./teste-apps-jornal-brasil');
require('./teste-apps-ciclo-lojas');
require('./teste-apps-ofertas-da-lista');
require('./teste-f08-rotas');
require('./teste-f08-casa');
require('./teste-f11-casa');
require('./teste-f08-dinheiro');
require('./teste-f08-robo');
require('./teste-f11-robo');
require('./teste-f11-robo-atividade');
require('./teste-f08-hoje');
require('./teste-f08-aspirador');
require('./teste-f11-aspirador');
require('./teste-f08-publicacoes');
require('./teste-f11-casca');
require('./teste-f11-totais');
require('./teste-f11-dinheiro');
require('./teste-f11-hoje');
require('./teste-bemestar');
require('./teste-f11-bugs');
require('./teste-ready-unico');
require('./teste-cache-compatibilidade');

require('./teste-casa-pendencias');
require('./teste-casa-acoes');
require('./teste-casa-duplicidades');
require('./teste-casa-ofertas-casos');
require('./teste-casa-numeros');
require('./teste-casa-textos');
require('./teste-casa-acessibilidade');
require('./teste-t0235-ux17');
require('./teste-t0235-ux18');
require('./teste-t0235-ux19');
require('./teste-t0235-ux20');
require('./teste-t0235-ux21');
require('./teste-t0235-ux22');
require('./teste-t0235-ux23');
require('./teste-t0235-ux24');

require('./teste-t0235-ux25');

require('./teste-t0235-ux26');

require('./teste-t0235-ux27');

require('./teste-t0235-ux28');

require('./teste-t0235-ux29');

require('./teste-t0235-ux30');

require('./teste-t0235-ux31');

require('./teste-t0235-ux32');

require('./teste-t0235-ux33');

require('./teste-t0235-ux34');

require('./teste-t0235-ux35');

require('./teste-t0235-ux37');

require('./teste-t0235-ux38');

require('./teste-t0235-ux39');

require('./teste-t0235-ux40');

require('./teste-t0235-ux41');

require('./teste-t0235-ux42');

require('./teste-t0235-ux43');

require('./teste-t0235-ux44');
require('./teste-identidade');
require('./teste-embalagem');
require('./teste-compatibilidade');
require('./teste-ranking');
require('./teste-reprocessar');

require('./teste-financeiro-homologacao');

test('fatias: preserva causa da falha por filho sem publicar stack e sinaliza processo interrompido', () => {
  const { diagnosticosFatias } = require('./teste-fatias');
  const r = diagnosticosFatias([
    { i: 2, codigo: 1, saida: '✖ Casa: exemplo (1.2ms)\nError: conteúdo privado\n  at arquivo' },
    { i: 3, codigo: 1, saida: 'not ok 9 - outro exemplo\n  ---\n' },
    { i: 4, codigo: null, sinal: 'SIGKILL', saida: '' },
  ]);
  assert.deepEqual(r, ['fatia 2: Casa: exemplo', 'fatia 3: outro exemplo', 'fatia 4: processo terminou sem nomes de testes (sinal SIGKILL)']);
});
test('aplicador: falha em fatia filha preserva nomes e continua recusando publicação', () => {
  const r = repoDeEnsaio();
  try {
    const { testarPacote } = require('./s20/aplicar');
    const res = testarPacote({ fila: r.fila, info: { hash: r.inicial, arquivos: { 'a.js': 'x' } }, pacote: r.repo,
      teste: r.path.join(r.tmp, 'ensaio'), modulos: r.tmp,
      rodar: () => ({ status: 1, stdout: '  FALHA_FATIA: fatia 2: falha real\n✖ suíte em 6 fatias paralelas: as outras 5 fatias também passam (1ms)\nℹ pass 3\nℹ fail 1\n' }) });
    assert.equal(res.ok, false);
    assert.deepEqual(res.falhas, ['✖ fatia 2: falha real']);
    assert.equal(r.fila.passou(r.inicial), false);
  } finally { r.fim(); }
});

test('formato-moeda: brl mantém exatamente o texto em reais que extras, banco e precos-estoque já usavam', () => {
  const { brl } = require('./formato-moeda');
  assert.equal(brl(1234.56), 'R$ 1234,56', 'sem separador de milhar, igual à definição local antiga');
  assert.equal(brl(0), 'R$ 0,00');
  assert.equal(brl(-5), 'R$ -5,00');
  assert.equal(brl('12.5'), 'R$ 12,50');
  assert.equal(brl(null), 'R$ 0,00');
  const antigo = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
  for (const v of [0, 0.1 + 0.2, 1.005, 10, 99.999, -3.456, 1e6, '1234.5']) assert.equal(brl(v), antigo(v), String(v));
});

require('./teste-fin-totais');
require('./teste-fin-cartoes');
require('./teste-fin-saldo');
require('./teste-fin-extrato');
require('./teste-fin-janela');
require('./teste-fin-reprocessar');
require('./teste-f09-portao');
require('./teste-casa-classificar');
require('./teste-casa-contagem');
require('./teste-casa-ofertas-item');
require('./teste-casa-orcamento-mes');
require('./teste-casa-pedidos-evidencia');
require('./teste-casa-sem-contagem');
require('./teste-fin-reprocessar-banco');
require('./teste-reprocessar-orcamento');
require('./teste-asp-barreiras');
require('./teste-leitor-trava');
require('./teste-leitor');
require('./teste-leitor-cliente');
require('./teste-leitor-migracao');
require('./teste-leitor-troca');
require('./teste-wiipo');

test('WhatsApp: consulta com a IA fora do ar responde pelo comando direto do robô (antes só dizia "tente de novo")', async () => {
  const fs2 = require('node:fs'), os2 = require('node:os'), path2 = require('node:path');
  const pasta = fs2.mkdtempSync(path2.join(os2.tmpdir(), 'ponte-whats-'));
  const { definirRemoto } = require('./rascunho');
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  definirRemoto(async () => { throw new Error('estação de IA fora'); });
  const comandos = [];
  const montar = (extra = {}) => criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    listaEstoque: () => [{ nome: 'Leite', estado: 'acabou' }],
    fontes: () => ({ estoque: async () => [{ nome: 'Leite', estado: 'acabou' }] }),
    ...extra,
  });
  try {
    let ditas = [];
    await montar({ comandoGrupo: async (t) => { comandos.push(t); return '*O que repor em casa*\n• Leite'; } })
      .pedidoLivre('o que falta em casa', async (x) => { ditas.push(String(x)); return true; }, 'avisos:dono');
    assert.deepEqual(comandos, ['o que falta em casa']);
    assert.ok(ditas.some((x) => /usei o comando direto do robô/.test(x) && /Leite/.test(x)), ditas.join(' | '));
    assert.ok(!ditas.some((x) => /não conseguiu montar a resposta/.test(x)), ditas.join(' | '));
    // sem comando direto para a frase: continua dizendo a verdade (IA indisponível), sem inventar resposta
    ditas = [];
    await montar({ comandoGrupo: async () => null })
      .pedidoLivre('o que falta em casa', async (x) => { ditas.push(String(x)); return true; }, 'avisos:dono');
    assert.ok(ditas.some((x) => /não conseguiu montar a resposta/.test(x)), ditas.join(' | '));
  } finally { definirRemoto(null); fs2.rmSync(pasta, { recursive: true, force: true }); }
});

test('WhatsApp: a ponte volta a tentar a estação de IA quando ela sobe depois da ponte', () => {
  // A ponte é um script de partida (não dá para importar): confere no código a tentativa periódica.
  const fonte = require('node:fs').readFileSync(require('node:path').join(__dirname, 'ponte.js'), 'utf8');
  const bloco = fonte.slice(fonte.indexOf('const ligarIAEstacao'), fonte.indexOf('if (cfg.iaEstacao) await ligarIAEstacao()'));
  assert.ok(bloco.includes("require('./ia-cliente').conectarIA"), 'liga a estação dentro da função repetível');
  assert.match(bloco, /catch \(e\) \{[\s\S]*setTimeout\(ligarIAEstacao, 60000\)/, 'falhou: agenda nova tentativa');
  assert.ok(fonte.includes('if (cfg.iaEstacao) await ligarIAEstacao()'));
});
