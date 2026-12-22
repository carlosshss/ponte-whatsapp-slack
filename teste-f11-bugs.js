'use strict';
// f11-bugs: correções da homologação do celular (360 a 414 px) e textos "null" nas telas novas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { carregarApp, texto, doTipo, comClasse } = require('./painel-dom-fixture');

const css = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');
const secaoBugs = css.slice(css.indexOf('/* f11-bugs: celular'));
const NB = '\u00a0';

test('f11-bugs a) barra de baixo: rótulos numa linha só, 5 colunas iguais e safe-area embaixo', () => {
  assert.ok(secaoBugs.length > 100, 'seção f11-bugs existe no fim do app.css');
  assert.match(secaoBugs, /\.nav-principal a > span:not\(\.simbolo\)\s*\{[^}]*white-space: nowrap/);
  assert.match(secaoBugs, /\.nav-principal \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
  assert.match(secaoBugs, /\.lateral \{[^}]*calc\(4px \+ env\(safe-area-inset-bottom\)\)/);
});

test('f11-bugs b) o fim da página não fica sob a barra de baixo e o topo respeita a barra de status', () => {
  assert.match(secaoBugs, /\.pagina \{ padding-bottom: calc\(104px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(secaoBugs, /body::before \{[^}]*height: env\(safe-area-inset-top/);
  assert.match(fs.readFileSync(path.join(__dirname, 'painel-web', 'index.html'), 'utf8'), /viewport-fit=cover/);
});

test('f11-bugs c) os números dos cartões encolhem no celular em vez de sair do cartão', () => {
  assert.match(secaoBugs, /\.hoje-f11 \.cartoes-resumo \.cartao-resumo-valor \{ font-size: clamp\(/);
  assert.match(secaoBugs, /\.din-esb-valor \{[^}]*white-space: nowrap/);
});

test('f11-bugs d) "há 2 h 09 min" usa espaço que não quebra', () => {
  const app = carregarApp('#hoje');
  const f = (min) => app.ctx.idadeDeMs(min * 60000);
  assert.equal(f(129), 'há' + NB + '2' + NB + 'h' + NB + '09' + NB + 'min');
  assert.equal(f(780), 'há' + NB + '13' + NB + 'h');
  assert.equal(f(5), 'há' + NB + '5' + NB + 'min');
  assert.equal(f(60 * 24 * 3), 'há' + NB + '3' + NB + 'dias');
  for (const m of [5, 129, 780, 4320]) assert.doesNotMatch(f(m), / /, 'nenhum espaço comum');
});

test('f11-bugs e) o plano do aspirador e o rodapé da Atividade não escrevem "null" na tela', () => {
  const app = carregarApp('#aspirador');
  app.definir('aspiradorPainel = { dados: null, erro: false, lendoEstado: false, acao: "", lidoEm: 0 }');
  app.ctx.__x = { configurado: true, estado: { ok: true, bateria: 100, estado: 'docked', estadoTexto: 'Na base', falha: 0, lidoEm: '2026-12-21T18:05:00', ajustes: {} }, plano: null,
    comodos: [{ nome: 'Quarto', passadas: 2, incluido: true }], mapa: null, padroes: {} };
  app.definir('prepararFormAspirador(__x.comodos, __x.padroes); aspiradorPainel = { ...aspiradorPainel, dados: __x }');
  const montar = app.ctx.cartaoMontarAspirador(app.ctx.__x);
  assert.doesNotMatch(texto(montar), /null|undefined/);
  const rob = carregarApp('#robo/atividade');
  rob.ctx.dadosTeste = { tarefas: [], acompanhamento: { itens: [{ id: 'a', titulo: 'Ajuste', situacao: 'aguardando', em: Date.now() }] }, entregaAvisos: { historico: [] } };
  rob.definir('D = dadosTeste');
  const tela = rob.ctx.desenharRoboAtividade(rob.ctx.dadosTeste);
  assert.doesNotMatch(texto(tela), /null|undefined/);
});

test('f11-bugs f) Casa › Lista: avisos numa linha só e "Sem oferta local" recolhido com uma linha por item', () => {
  const app = carregarApp('#casa/falta');
  const aviso = app.ctx.avisosDeCasa({ avisos: [{ chave: 'mercado', ligado: true }] });
  assert.equal(comClasse(aviso, 'item-linha').length, 1);
  assert.match(texto(aviso), /Avisos de mercado[\s\S]*Ligados[\s\S]*Ajustar avisos/);
  assert.doesNotMatch(texto(aviso), /Avisos de mercado ligados/);
  const por = [{ nome: 'sal', estado: 'acabou', semOferta: true }, { nome: 'açúcar', estado: 'acabou', semOferta: true }];
  const bloco = app.ctx.secaoPorItem(por, [], () => null);
  const sem = comClasse(bloco, 'casa-sem-oferta')[0];
  assert.equal(sem.tagName, 'DETAILS');
  assert.match(texto(sem), /Sem oferta local \(2\)/);
  assert.equal(comClasse(sem, 'item-linha').length, 2);
});
