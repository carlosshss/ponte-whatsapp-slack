'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { instrucaoMissao, problemaDeTexto } = require('./contato-lojas');

test('lojas: a missão deixa informar e-mail/endereço sem perguntar ao dono, mas CPF, código e senha continuam barrados', () => {
  const t = instrucaoMissao('saber o preço da cômoda', 'Olá, tem cômoda?');
  assert.match(t, /informe SEM perguntar ao dono/);
  assert.match(t, /Nunca informe CPF, RG, data de nascimento, cartão/);
  assert.doesNotMatch(t, /endereço, e-mail, data de nascimento, telefone\)/);
  assert.equal(problemaDeTexto('Meu e-mail é fulano@exemplo.com', []), null, 'e-mail não é mais bloqueado por si só');
  assert.match(problemaDeTexto('Meu CPF é 123.456.789-09', []), /CPF/);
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
});
