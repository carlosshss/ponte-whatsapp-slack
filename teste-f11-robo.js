'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');
const now = Date.parse('2026-12-21T18:08:00-03:00');
function robo(t, parte) {
  t.mock.timers.enable({ apis: ['Date'], now });
  return carregarApp('#robo/' + parte);
}
test('Estado limita os alertas, separa reinícios e mostra a hora da última bateria', t => {
  const app = robo(t, 'conexao');
  app.ctx.document.createElementNS = (_,tag) => app.ctx.document.createElement(tag);
  app.definir('aparelho.serie = [{bat:45, em:Date.now()}]');
  const tela = app.ctx.desenharRoboEstado({ servidor: { estacao: { pronto:true, ok:true } },
    agentes: [{ nome:'teste', descricao:'Serviço', vivo:true, reiniciavel:true }],
    rotinas: Array.from({length:7}, (_,i) => ({nome:'Rotina '+i, situacao:'falhou'})) });
  assert.equal(comClasse(comClasse(tela,'block')[0],'row').length,5);
  assert.match(texto(comClasse(tela,'tiles')), /Conectado.*45%.*18:08/);
  assert.match(texto(comClasse(tela,'actbox')), /Reiniciar o robô.*Serviço/);
  assert.doesNotMatch(texto(comClasse(tela,'processo-registro')), /Reiniciar/);
});
test('Atividade reúne tarefas, publicações e avisos sem confundir envio com entrega', t => {
  const app = robo(t, 'historico');
  const d = { tarefas:[{id:'E42', titulo:'Pedido 261208CWX4MM2W', origem:'Encomendas', em:now, ativo:true}],
    acompanhamento:{itens:[{id:'a',titulo:'f07: separar anexos', situacao:'aguardando',em:now-1}]},
    entregaAvisos:{historico:[{id:'b',texto:'*Resumo da casa*\nDetalhe',caixa:'nova',em:now-2,situacao:'grupo'}]} };
  app.ctx.dadosTeste = d;
  app.definir('D = dadosTeste');
  const tela = app.ctx.desenharRoboAtividade(d);
  assert.match(texto(tela), /Esperando seu ok.*Ver e confirmar/);
  const linhas = comClasse(comClasse(tela,'robo-linha-tempo'),'row');
  assert.match(texto(linhas), /Pedido.*Separar anexos.*Resumo da casa.*Enviado/s);
  assert.doesNotMatch(texto(linhas), /261208CWX4MM2W|f07|\*|Detalhe|Entregue/);
  clicar(doTipo(tela,'button').find(b=>b.dataset.filtro==='avisos'));
  assert.deepEqual(linhas.map(l=>l.hidden),[true,true,false]);
  clicar(doTipo(linhas[2],'button')[0]);
  assert.match(texto(app.definir('janelaRobo.no')), /Detalhe.*Lida.*Adiar 1 hora.*Arquivar/);
});
test('Ajustes mostra os valores escolhidos e deixa senha e avisos na janela', t => {
  const app = robo(t, 'configuracoes');
  const tela = app.ctx.desenharRoboAjustes({dia:{assistente:{config:{modeloEconomico:'sonnet',maxProativosDia:10}}},
    avisos:Array.from({length:8},(_,i)=>({nome:'Aviso '+i,chave:String(i)}))});
  assert.equal(doTipo(tela,'select').find(s=>s.dataset.foco==='ajuste-modelo').value,'sonnet');
  assert.equal(doTipo(tela,'select').find(s=>s.dataset.foco==='ajuste-alertas-dia').value,'10');
  assert.match(texto(tela),/O que ele lembra.*O que ele acompanha.*Escolher avisos.*Trocar senha/);
  assert.equal(doTipo(tela,'input').filter(i=>i.attrs.type==='password').length,0);
  clicar(doTipo(tela,'button').find(b=>b.dataset.foco==='ajuste-senha'));
  assert.equal(doTipo(app.definir('janelaRobo.no'),'input').filter(i=>i.attrs.type==='password').length,3);
});
test('Atividade usa a leitura mais recente da fila de publicações', async t => {
  const app = robo(t, 'historico');
  app.definir("csrf = 'teste'; document.visibilityState = 'visible'; api = async rota => ({ itens: [{ id: rota }] })");
  await app.ctx.lerPublicacoes();
  assert.equal(app.definir('publicacoesAtuais({ acompanhamento: { itens: [] } })[0]?.id'), '/api/publicacoes');
});
