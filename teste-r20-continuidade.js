'use strict';
// R20 — continuidade REAL no balcão, pelo agente de produção (pedidoLivre), com memória gravada em
// disco cifrado e recuperada por uma NOVA instância (reinício/publicação). A IA é falsa, mas só
// "sabe" o que o agente colocar no prompt: se o contexto não chegar, ela responde como na
// homologação ("Não tenho a resposta anterior aqui") e o teste falha.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

function montar(pasta, { estado = {}, situacaoFinanceira = null } = {}) {
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  return criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    // sem PONTE_SENHA, como no S20: a chave local é quem garante a persistência
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    fontes: () => ({
      pendencias: async () => [{ faixa: 'emergencia', itens: [{ titulo: 'Ração dos gatos acabou', porque: 'um animal da casa fica sem comida' }] }, { faixa: 'semana', itens: [{ titulo: 'Barbearia', porque: 'compromisso pessoal; daqui a 2 dia(s)' }] }],
      financas: async () => ({ livre: { status: 'ok', valor: 1570 } }),
    }),
    ...(situacaoFinanceira ? { situacaoFinanceira } : {}),
  });
}

// IA falsa: responde a partir do que está no prompt, nunca da memória do teste
function iaFalsa(log) {
  return async ({ entrada, sistema }) => {
    log.push(entrada);
    const e = String(entrada);
    if (/PERGUNTA ATUAL DO DONO: por que/i.test(e)) {
      return /RESPOSTA DADA: .*ração dos gatos/is.test(e) || /ponte: .*ração dos gatos/is.test(e)
        ? 'Porque os gatos ficam sem comida hoje; a barbearia pode esperar dois dias.'
        : 'Não tenho a resposta anterior aqui.';
    }
    if (/PERGUNTA ATUAL DO DONO: e a outra/i.test(e)) {
      return /barbearia/i.test(e) ? 'A barbearia é só um compromisso pessoal; dá para manter.' : 'Qual outra?';
    }
    if (/FONTE PENDENCIAS/.test(e)) return 'A mais urgente é a *ração dos gatos*, que acabou. Depois, a barbearia daqui a 2 dias.';
    if (/^Agora:/m.test(e) || /Pedido do dono:/.test(e)) {
      const pedido = (e.match(/Pedido do dono: ([^\n]+)/) || [])[1] || '';
      return JSON.stringify([{ acao: 'responder', texto: 'Anotado: ' + pedido.slice(0, 40) }]);
    }
    void sistema;
    return 'ok';
  };
}

test('R20 continuidade: "por quê?" depois da priorização usa a resposta dada — e sobrevive a um reinício', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r20-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [], ditas = [];
  definirRemoto(iaFalsa(prompts));
  const diz = async (x) => { ditas.push(String(x)); return true; };
  try {
    const a1 = montar(pasta);
    await a1.pedidoLivre('Qual dessas pendências é mais urgente?', diz);
    assert.match(ditas.at(-1), /ração dos gatos/i, 'prioriza por consequência');
    await a1.pedidoLivre('Por que você considera essa mais urgente?', diz);
    assert.doesNotMatch(ditas.at(-1), /Não tenho a resposta anterior/, 'a homologação falhava aqui');
    assert.match(ditas.at(-1), /gatos ficam sem comida/);
    assert.ok(fs.existsSync(path.join(pasta, 'conversa.enc')), 'gravado em disco mesmo sem PONTE_SENHA');
    assert.doesNotMatch(fs.readFileSync(path.join(pasta, 'conversa.enc')).toString('latin1'), /gatos/, 'cifrado');

    // "reinício/publicação": nova instância do agente, mesma pasta
    const a2 = montar(pasta);
    await a2.pedidoLivre('E a outra?', diz);
    assert.match(ditas.at(-1), /barbearia/i, 'referência implícita resolvida após o reinício');
    await a2.pedidoLivre('Por que?', diz);
    assert.doesNotMatch(ditas.at(-1), /Não tenho/);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R20 continuidade: resposta não entregue não vira memória; esquecer remove também da análise', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r20-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [];
  definirRemoto(iaFalsa(prompts));
  try {
    const a = montar(pasta);
    await a.pedidoLivre('Qual dessas pendências é mais urgente?', async () => false); // WhatsApp não entregou
    const ditas = [];
    await a.pedidoLivre('Por que você considera essa mais urgente?', async (x) => { ditas.push(String(x)); return true; });
    assert.doesNotMatch(prompts.at(-1) || '', /RESPOSTA DADA: .*ração/is, 'o que não chegou ao dono não é tratado como dito');
    await a.pedidoLivre('Qual dessas pendências é mais urgente?', async (x) => { ditas.push(String(x)); return true; });
    await a.pedidoLivre('esquece a ração dos gatos', async (x) => { ditas.push(String(x)); return true; });
    assert.match(ditas.at(-1), /Esqueci/);
    const b = montar(pasta);
    prompts.length = 0;
    await b.pedidoLivre('Por que você considera essa mais urgente?', async (x) => { ditas.push(String(x)); return true; });
    const memoria = prompts.map((p) => String(p).split(/FONTE [A-Z]+:/)[0]).join('\n'); // a FONTE ao vivo pode citar a ração; a MEMÓRIA não
    assert.doesNotMatch(memoria, /ração dos gatos/i, 'esquecido não volta da memória, nem depois do reinício');
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R20 continuidade: dez interações seguidas mantêm assunto e respostas longas com "cartão" ficam na memória', () => {
  const { criarConversaAvisos } = require('./conversa-avisos');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r20-'));
  try {
    const arm = criarArmazenamento({ pasta, senha: 'x', nome: 'conversa.enc' });
    const c = criarConversaAvisos({ armazenamento: arm }).para('avisos');
    const longa = 'A fatura do cartão Nubank fecha dia 20. ' + 'Detalhe das compras do mês. '.repeat(60);
    for (let i = 0; i < 10; i++) { c.registrar('dono', `pergunta ${i} sobre a fatura do cartão`); c.registrar('ponte', i === 9 ? longa : `resposta ${i}`); }
    const d = criarConversaAvisos({ armazenamento: criarArmazenamento({ pasta, senha: 'x', nome: 'conversa.enc' }) }).para('avisos');
    assert.match(d.ultimaResposta(), /fatura do cartão Nubank fecha dia 20/, 'a R19 descartava: >1200 caracteres e a palavra "cartão"');
    assert.match(d.continuidade(), /pergunta 9 sobre a fatura/);
    d.registrar('dono', 'minha senha é abc'); assert.doesNotMatch(d.continuidade(), /senha/, 'segredo continua fora');
    d.registrar('ponte', 'mande para joao@exemplo.com o número 12345678901');
    assert.match(d.ultimaResposta(), /\[e-mail\].*\[número\]/, 'dado identificável mascarado, não o turno inteiro');
    assert.equal(criarConversaAvisos({ armazenamento: arm }).para('outro-canal').ultimaResposta(), null, 'isolamento entre canais');
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});
