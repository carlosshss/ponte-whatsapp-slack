'use strict';
// R36 — homologação: as mensagens de teste do roteiro R27–R36, em sequência, na MESMA conversa, com
// IA, fontes e transporte simulados (nada sai do aparelho). Confere o roteamento (fontes, período,
// filtros, releitura), a memória entre perguntas, os acompanhamentos, a preferência anotada, a
// formatação para o WhatsApp e no máximo um aviso de espera por pedido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

function montar(pasta) {
  const estado = {}, chamadas = [];
  const { criarProatividade } = require('./proatividade');
  const { registrarVerificadores } = require('./acompanhamento-verificadores');
  const prog = criarProatividade({ estado, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async () => 'avisos', perguntar: async () => true });
  const estoque = [{ nome: 'Café moído 500g', estado: 'acabando' }, { nome: 'Leite', estado: 'acabou' }];
  const precos = [{ produto: 'Café moído 500g', loja: 'Fort', preco: 19.9, dado: 'atualizado' }, { produto: 'Café moído 250g', loja: 'Fort', preco: 11.9, dado: 'atualizado' }];
  const google = { configurado: () => true, emails: async () => [{ id: 'e1', de: 'Nubank <x@nubank.com.br>', assunto: 'Fatura fechou', enviado: false }] };
  registrarVerificadores({ proatividade: prog, estado, google: () => google, precosEstoque: () => ({ painel: () => precos.map((p) => ({ ...p })) }), extras: () => ({ listaEstoque: () => estoque }), contas: () => null, compras: () => null });
  const registra = (nome, valor) => async (o = {}) => { chamadas.push({ nome, periodo: o.periodo ? o.periodo.rotulo : null, atualizar: !!o.atualizar, filtros: o.filtros || {} }); return typeof valor === 'function' ? valor(o) : valor; };
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  const { criarMemoriaPreferencias } = require('./memoria-preferencias');
  const agente = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    memoriaPreferencias: criarMemoriaPreferencias({ estado, salvarEstado() {}, base: pasta }),
    proatividade: () => prog, listaEstoque: () => estoque,
    fontes: () => ({
      financas: registra('financas', { saldoLivre: 1200, metricas: {} }),
      gastos: registra('gastos', { total: 350.4, itens: [{ descricao: 'Mercado', valor: 350.4 }] }),
      pendencias: registra('pendencias', [{ faixa: 'emergencia', itens: [{ titulo: 'Fatura Nubank vence amanhã', porque: 'juros' }] }, { faixa: 'semana', itens: [{ titulo: 'Conta de luz', porque: 'vence dia 20' }] }]),
      agenda: registra('agenda', []),
      contas: registra('contas', { itens: [] }),
      cesta: registra('cesta', { etapas: [], itens: [], chegando: [] }),
      estoque: registra('estoque', estoque),
      precos: registra('precos', { itens: precos }),
      cruzamentos: registra('cruzamentos', []),
    }),
  });
  return { agente, estado, chamadas, prog };
}

// IA falsa: responde com Markdown "de modelo" (tabela, ** e #) para conferir a formatação final.
function iaFalsa({ entrada }) {
  const e = String(entrada);
  if (/PERGUNTA ATUAL DO DONO/.test(e)) return 'Porque a *Fatura Nubank* vence amanhã e atrasar gera juros.';
  if (/FONTE /.test(e)) return '## Resumo\n| Item | Valor |\n| Mercado | R$ 350,40 |\n\n**Conclusão:** tudo certo ✅';
  if (/Pedido do dono:/.test(e)) return JSON.stringify([{ acao: 'responder', texto: 'Certo.' }]);
  return 'sem plano';
}

test('R36: mensagens do roteiro, em sequência, na mesma conversa', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r36-'));
  const { definirRemoto } = require('./rascunho');
  definirRemoto(async (x) => iaFalsa(x));
  const t = montar(pasta);
  const respostas = [];
  const pedir = async (texto) => {
    const antes = t.chamadas.length, enviadas = [];
    await t.agente.pedidoLivre(texto, async (x) => { enviadas.push(String(x)); return true; }, 'avisos:dono');
    respostas.push(...enviadas);
    assert.ok(enviadas.length >= 1, 'respondeu: ' + texto);
    assert.ok(enviadas.filter((x) => x.startsWith('⏳')).length <= 1, 'no máximo um aviso de espera: ' + texto);
    for (const x of enviadas) { assert.doesNotMatch(x, /^\s*\|.*\|\s*$/m, 'sem tabela: ' + texto); assert.doesNotMatch(x, /\*\*|^#/m, 'sem marcação crua: ' + texto); }
    return { lidas: t.chamadas.slice(antes), ultima: enviadas.at(-1) };
  };
  const fontesDe = (r) => [...new Set(r.lidas.map((c) => c.nome))].sort();
  try {
    let r = await pedir('Analisa minha situação financeira atual.');
    assert.ok(fontesDe(r).includes('financas'), JSON.stringify(r.lidas));
    r = await pedir('E quanto gastei na semana passada?');
    assert.deepEqual(r.lidas.map((c) => [c.nome, c.periodo]), [['gastos', 'semana passada']]);
    r = await pedir('E em março?');
    assert.deepEqual(r.lidas.map((c) => [c.nome, c.periodo]), [['gastos', 'março de ' + (new Date().getMonth() >= 2 ? new Date().getFullYear() : new Date().getFullYear() - 1)]]);
    r = await pedir('Qual dessas pendências é mais urgente?');
    assert.ok(fontesDe(r).includes('pendencias'));
    r = await pedir('Por quê?');
    assert.equal(r.lidas.length, 0, '"por quê?" explica o que foi dito, sem reler');
    assert.match(r.ultima, /Fatura Nubank/);
    r = await pedir('Acompanha os e-mails do Nubank e me avisa quando houver novidades.');
    assert.match(r.ultima, /acompanhar os e-mails do Nubank/i);
    r = await pedir('Acompanha o preço do café do meu estoque.');
    assert.equal(t.prog.listar().length, 2, JSON.stringify(t.prog.listar().map((x) => x.assunto)));
    r = await pedir('Para de acompanhar ele.');
    assert.match(r.ultima, /Parei de acompanhar .*caf/i);
    assert.equal(t.prog.listar().length, 1);
    r = await pedir('Monta a lista de compras e compara os mercados.');
    assert.ok(fontesDe(r).includes('cesta'), JSON.stringify(fontesDe(r)));
    r = await pedir('O que tenho para resolver amanhã?');
    assert.deepEqual(fontesDe(r), ['agenda', 'contas', 'pendencias']);
    assert.ok(r.lidas.every((c) => c.periodo === 'amanhã'));
    r = await pedir('Atualiza meus saldos e os preços.');
    assert.deepEqual(fontesDe(r), ['financas', 'precos']);
    assert.ok(r.lidas.every((c) => c.atualizar), 'releu as origens');
    r = await pedir('Lembra que prefiro café de 500g.');
    assert.match(r.ultima, /Anotado: você prefere café de 500g/);
    assert.equal(r.lidas.length, 0);
    r = await pedir('Qual opção vale mais?');
    assert.deepEqual(r.lidas.map((c) => [c.nome, c.filtros.produto]), [['precos', 'café 500g']]);
    // central: as consultas ficaram registradas com metadados (sem texto do dono)
    assert.ok(t.estado.assistenteConsultas.length >= 8);
    assert.doesNotMatch(JSON.stringify(t.estado.assistenteConsultas), /Analisa minha|prefiro/);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});
