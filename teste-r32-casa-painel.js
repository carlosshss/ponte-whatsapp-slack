'use strict';
// R32 — balcão × Casa × painel: a cesta lê a Casa ao vivo (sem cópia), usa o mesmo "a caminho" e a
// mesma previsão de consumo, não mistura variantes, e a central do painel mostra os mesmos
// acompanhamentos do balcão e as consultas/saúde das fontes da mesma persistência.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const P = require('./planejador-consultas');
const H = require('./hora-sp');
const F = require('./fontes-balcao');

test('R32: "O que preciso comprar primeiro?" combina estoque, urgência, entregas e preços', async () => {
  const p = P.planejarPorRegras('O que preciso comprar primeiro?');
  for (const f of ['cesta', 'encomendas']) assert.ok(p.fontes.includes(f), f);
  const agora = Date.now(), hoje = H.dia(agora);
  const estoque = [{ nome: 'Café moído 500g', estado: 'acabando' }, { nome: 'Ração gatos', estado: 'acabou', essencial: true }, { nome: 'Arroz 5kg', estado: 'acabou' }, { nome: 'Detergente', estado: 'acabou' }];
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort', produto: 'Café solúvel 500g', preco: 9.9, quando: agora - 1000, validade: H.somarDias(hoje, 2) },
    { loja: 'Fort', produto: 'Café moído Pilão 500g', preco: 19.9, quando: agora - 1000, validade: H.somarDias(hoje, 2) },
  ] } };
  const compras = { itensACaminho: () => [{ nome: 'Detergente', qtd: 2, de: [{ loja: 'amazon', etapa: 'enviado', prazo: H.somarDias(hoje, 1) }] }] };
  const fontes = F.criarFontes({ estado, extras: () => ({ listaEstoque: () => estoque }), compras: () => compras, agora: () => agora });
  const c = await fontes.cesta();
  assert.deepEqual(c.itens.map((i) => i.nome), ['Ração gatos', 'Arroz 5kg', 'Café moído 500g'], 'essencial primeiro, depois acabou, depois acabando');
  assert.deepEqual(c.chegando.map((i) => i.nome), ['Detergente'], 'a caminho não é comprado de novo nem é "disponível"');
  assert.match(c.etapas[0].resultado, /a caminho \(não comprar de novo\): Detergente/);
  const cafe = c.itens.find((i) => /Café/.test(i.nome));
  assert.deepEqual(cafe.ofertasLocais.map((o) => o.produto), ['Café moído Pilão 500g'], 'solúvel não entra no lugar do moído');
});

test('R32: mudar a Casa reflete na consulta seguinte (sem estado duplicado no balcão)', async () => {
  const estoque = [{ nome: 'Leite', estado: 'acabou' }];
  const estado = {};
  const fontes = F.criarFontes({ estado, extras: () => ({ listaEstoque: () => estoque }), agora: () => Date.now() });
  assert.equal((await fontes.cesta()).itens.length, 1);
  estoque[0].estado = 'tem'; // a Casa marcou que comprou
  const c2 = await fontes.cesta();
  assert.equal(c2.itens.length, 0);
  assert.deepEqual(Object.keys(estado), [], 'o balcão não guardou cópia da Casa');
  const e2 = await fontes.estoque();
  assert.ok(e2.every((g) => !g.linhas.some((l) => /em falta: Leite/.test(l))));
});

test('R32: a central do painel mostra os acompanhamentos do balcão e as consultas/saúde das fontes', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r32-'));
  const { definirRemoto } = require('./rascunho');
  definirRemoto(async () => 'Resposta.');
  try {
    const estado = { extras: { estoque: {} } };
    const { criarProatividade } = require('./proatividade');
    const prog = criarProatividade({ estado, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async () => 'avisos', perguntar: async () => true });
    prog.assunto({ id: 'ac1', assunto: 'os e-mails do Nubank', entidade: { tipo: 'emails', ref: 'nubank', nome: 'os e-mails do Nubank' }, condicao: { tipo: 'novidade' }, chave: 'emails:nubank:novidade' });
    const { criarAgente } = require('./agente');
    const { criarArmazenamento } = require('./contexto-direto-disco');
    const agente = criarAgente({
      cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
      canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
      contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true, proatividade: () => prog,
      armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
      fontes: () => ({ agenda: async () => [], emails: async () => { throw Object.assign(new Error('o Google não está ligado'), { naoConfigurada: true }); } }),
    });
    await agente.pedidoLivre('tenho compromisso amanhã? e chegou email do banco?', async () => true);
    const extras = require('./extras').criarExtras({ base: pasta, estado, salvarEstado() {}, log() {} });
    const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, assistenteDoBalc: () => ({ proatividade: prog }) });
    const a = casa.dados().assistente;
    assert.deepEqual(a.acompanhamentos.map((x) => x.id), prog.listar().map((x) => x.id), 'a mesma lista do balcão');
    assert.equal(a.consultas.length, 1);
    assert.ok(a.consultas[0].fontes.includes('agenda'));
    assert.equal(a.consultas[0].estados.emails, 'nao_configurada');
    assert.equal(a.consultas[0].contratos, require('./contratos-fontes').VERSAO);
    assert.equal(a.saudeFontes.agenda.estado, 'vazio');
    assert.equal(a.saudeFontes.emails.estado, 'nao_configurada');
    assert.doesNotMatch(JSON.stringify(a.consultas), /compromisso amanhã/, 'só metadados, nunca o texto do pedido');
    // ação do painel = mesmo efeito no balcão
    await casa.acao({ acao: 'acompanhamentoPausar', id: 'ac1' });
    assert.equal(prog.listar()[0].estado, 'pausado');
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R32: cobertura parcial, prazo ausente, quantidade e frete por oferta', async () => {
  const agora = Date.now(), nome = 'Arroz 1kg';
  const item = { nome, minimo: 3, qtd: 0, estado: 'acabou' };
  const entrega = { nome, qtd: 1, de: [{ prazo: H.somarDias(H.dia(agora), 1) }] };
  const a = { nome, preco: 5, frete: 2, quando: agora };
  const f = F.criarFontes({ estado: {}, agora: () => agora, extras: () => ({ listaEstoque: () => [item] }),
    compras: () => ({ itensACaminho: () => [entrega] }), precosEstoque: () => ({ painel: () => [a] }) });
  const c = await f.cesta();
  assert.equal(c.itens[0].quantidade, 2);
  assert.equal(c.totalMaisBarato, 12);
  entrega.de[0].prazo = null;
  assert.equal((await f.cesta()).totalMaisBarato, 17);
  a.preco = null;
  assert.equal((await f.cesta()).totalMaisBarato, null);
});
