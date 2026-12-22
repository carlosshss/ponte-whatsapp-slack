'use strict';
// f11-4 — Hoje, Agenda e Documentos pelo protótipo: Precisa de você (até 5), 3 números de dados.totais, agenda curta, água;
// Agenda com "Feito" na linha e "Cancelar" no ⋯; Documentos só com busca; janelas de detalhe da casca; sem jargão.
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');

const AGORA = Date.parse('2026-12-21T12:00:00-03:00');
const relogio = (t) => { try { t.mock.timers.enable({ apis: ['Date'], now: AGORA }); } catch { /* já ligado neste teste */ } };
const aviso = (n, acoes = [{ rotulo: 'Ver', aba: 'casa' }]) => ({ icone: '•', titulo: 'Aviso ' + n, texto: 'Detalhe ' + n, grupo: 'Casa', acoes });
const totais = { faltaPagar: { total: 2822.34, quantidade: 8, ate: '2027-01-20', rotulo: 'até 20/01', contas: [] }, podeGastar: { valor: 12083.62, saldo: 14905.96 },
  mes: { rotulo: 'dezembro de 2026', entrou: 16000, saiu: 8579.46, sobra: 7420.54 } };
const base = (extra = {}) => ({ hoje: [aviso(1)], dia: {}, compromissos: [], totais, ...extra });
const hoje = (t, d, hash = '#hoje', parte = '', id = '') => {
  relogio(t);
  const app = carregarApp(hash);
  return { app, tela: app.ctx.abaHoje(d, parte, id) };
};
const janelasAbertas = (app) => comClasse(app.ctx.document.body, 'janela-detalhe');

test('f11-4 a) Hoje tem os blocos do protótipo: Precisa de você, 3 números, agenda curta e água', (t) => {
  const { tela } = hoje(t, base({ compromissos: [{ id: 'a1', texto: 'Corte', quando: '2026-12-23T10:00:00-03:00' }] }));
  const txt = texto(tela);
  assert.match(txt, /Precisa de você/);
  assert.match(txt, /Pode gastar agora/); assert.match(txt, /Falta pagar · até 20\/01/); assert.match(txt, /Saiu em dezembro/);
  assert.match(txt, /Agenda · próximos 7 dias/); assert.match(txt, /Água e refeições/);
  assert.equal(comClasse(tela, 'cartao-resumo').length, 3, 'exatamente 3 números');
  assert.ok(comClasse(tela, 'item-linha').length >= 3, 'linhas pela peça linhaItem da casca');
  assert.doesNotMatch(txt, /Acesso rápido|Lista de reposição|Para resolver|Voltar para Hoje|Possui evento|ver agenda ↓/i);
});

test('f11-4 b) os 3 números vêm de dados.totais, sem recalcular; ausência não é zero', (t) => {
  const { app } = hoje(t, base());
  const contrario = { dia: { livre: { conta: 1 }, contas: { aPagar: [{}], totais: { contasProximos30: { valor: 999 } } } }, resumo: { totalMes: 5 } };
  const txt = texto(app.ctx.indicadoresHoje({ ...base(), ...contrario }));
  assert.match(txt, /12\.083,62/); assert.match(txt, /2\.822,34/); assert.match(txt, /8\.579,46/); assert.match(txt, /8 contas/);
  assert.doesNotMatch(txt, /999|5,00/);
  const sem = texto(app.ctx.indicadoresHoje(contrario));
  assert.equal((sem.match(/Não disponível/g) || []).length, 3, 'sem totais nada é recalculado nem vira zero');
});

test('Hoje mostra o Saldo atual ao lado de Pode gastar agora, vindo de totais.podeGastar.saldo; sem saldo não inventa', (t) => {
  const { app } = hoje(t, base());
  const cartoes = (totais) => app.ctx.indicadoresHoje({ ...base(), totais });
  const com = cartoes({ podeGastar: { valor: 100.5, saldo: 350.75 } });
  assert.equal(comClasse(com, 'cartao-resumo').length, 3, 'continua com 3 cartões');
  assert.deepEqual(comClasse(com, 'cartao-resumo-parte').map(texto).map((x) => /Pode gastar agora.*100,50/.test(x) ? 'pode' : /Saldo atual.*350,75/.test(x) ? 'saldo' : x), ['pode', 'saldo']);
  assert.match(texto(cartoes({ podeGastar: { valor: null, saldo: 350.75 } })), /Não disponível.*Saldo atual.*350,75/s, 'saldo aparece mesmo sem as contas');
  assert.match(texto(cartoes({ podeGastar: { valor: -80, saldo: 0 } })), /Saldo atual.*0,00/s, 'zero lido é zero');
  assert.doesNotMatch(texto(cartoes({ podeGastar: { valor: null, saldo: null } })), /Saldo atual/);
});

test('f11-4 c) Precisa de você mostra no máximo 5 linhas e o resto em "Ver todas"; só a 1ª ação fica visível, as outras no ⋯', (t) => {
  const avisos = Array.from({ length: 7 }, (_, i) => aviso(i + 1, i === 0 ? [{ rotulo: 'Ver lista', aba: 'casa' }, { rotulo: 'Outra', aba: 'dinheiro' }] : [{ rotulo: 'Ver', aba: 'casa' }]));
  const { tela } = hoje(t, base({ hoje: avisos }));
  const bloco = comClasse(tela, 'block').find((b) => b.attrs.id === 'pendencias');
  const diretas = bloco.children.filter((c) => c.classList.contains('item-linha'));
  assert.equal(diretas.length, 5);
  assert.match(texto(bloco), /Ver todas \(7\)/);
  assert.equal(comClasse(bloco, 'item-linha').length, 7, 'nenhum aviso some');
  assert.equal(comClasse(bloco, 'mais').length, 1, '⋯ só onde há mais de uma ação');
  assert.match(texto(comClasse(bloco, 'mais')[0]), /Outra/);
});

test('f11-4 d) agenda curta: só os próximos 7 dias, no máximo 3, linha leva ao compromisso', (t) => {
  const c = (id, dia) => ({ id, texto: 'Item ' + id, quando: dia + 'T10:00:00-03:00' });
  const { tela } = hoje(t, base({ compromissos: [c('a', '2026-12-22'), c('b', '2026-12-23'), c('c', '2026-12-24'), c('d', '2026-12-25'), c('longe', '2027-01-30')] }));
  const agenda = comClasse(tela, 'block').find((b) => b.attrs.id === 'agenda');
  assert.equal(comClasse(agenda, 'item-linha').length, 3);
  assert.doesNotMatch(texto(agenda), /Item longe/);
  assert.ok(doTipo(agenda, 'a').some((a) => a.attrs.href === '#hoje/agenda/a'));
});

test('f11-4 e) água e refeições: duas linhas; tocar abre a janela de detalhe da casca; o endereço antigo também abre', (t) => {
  const { app, tela } = hoje(t, base({ bemEstar: { aguaMl: 600, metaAguaMl: 2000, refeicoes: 1, kcal: 500 } }));
  assert.match(texto(tela), /Água.*600 de 2\.000 ml/s);
  clicar(doTipo(tela, 'button').find((b) => b.attrs['data-foco'] === 'hoje-agua'));
  assert.equal(janelasAbertas(app).length, 1);
  assert.match(texto(janelasAbertas(app)[0]), /Água e refeições.*Água hoje.*Refeições hoje/s);
  assert.match(texto(janelasAbertas(app)[0]), /← Voltar/);
  const r = hoje(t, base({ bemEstar: { aguaMl: 0, metaAguaMl: 2000 } }), '#hoje/bem-estar', 'bem-estar');
  assert.equal(janelasAbertas(r.app).length, 1);
  r.app.ctx.abaHoje(base(), 'bem-estar', ''); // redesenhar não abre outra
  assert.equal(janelasAbertas(r.app).length, 1);
});

test('f11-4 f) o menu ⋯ da barra de cima continua sendo o da casca (sem colisão de nome)', (t) => {
  const { app } = hoje(t, base());
  assert.equal(app.definir('menuMais.length'), 0);
  assert.equal(app.definir('typeof menuMaisLinha'), 'function');
  assert.equal(app.definir('typeof janelaHoje'), 'undefined');
  for (const f of ['desenharHoje', 'desenharAgenda', 'desenharDocumentos', 'desenharTarefas']) assert.equal(app.definir('typeof ' + f), 'function', f);
});

test('f11-4 g) selo curto de leitura atrasada ao lado do título, sem jargão "fonte"', (t) => {
  const { tela } = hoje(t, base({ vigiaFontes: [{ estado: 'atrasada' }, { estado: 'atualizada' }] }));
  assert.match(texto(tela), /1 dado desatualizado/);
  assert.doesNotMatch(texto(tela), /fonte|checagem|divergência/i);
});

const lembrete = (id, extra = {}) => ({ id, tipo: 'lembrete', texto: 'Pagar luz ' + id, dia: '2026-12-23', hora: '09:00', revisao: 1, ...extra });
const agenda = (t, itens, hash = '#hoje/agenda', id = '') => {
  relogio(t);
  const app = carregarApp(hash);
  app.definir('agendaPainel = ' + JSON.stringify({ itens, erro: false, silencio: null }));
  return { app, tela: app.ctx.abaAgenda(id) };
};

test('f11-4 h) Agenda: "Feito" pequeno na linha, "Cancelar" só dentro do ⋯ em vermelho, sem busca com poucos itens', (t) => {
  const { tela } = agenda(t, [lembrete(1), lembrete(2, { google: true, repete: 'semanal' })]);
  const txt = texto(tela);
  assert.match(txt, /2 compromissos/);
  assert.match(txt, /Novo lembrete/);
  assert.doesNotMatch(txt, /Voltar para Hoje|Possui evento|Todos os tipos|Marcar como feito|Editar lembrete/);
  const linhas = comClasse(tela, 'item-linha');
  assert.equal(linhas.length, 2);
  for (const l of linhas) {
    assert.equal(doTipo(l, 'button').filter((b) => b.textContent === 'Feito').length, 1);
    const mais = comClasse(l, 'mais')[0];
    assert.match(texto(mais), /Cancelar lembrete/);
    assert.ok(comClasse(mais, 'red').length === 1);
    assert.equal(doTipo(l, 'button').filter((b) => b.textContent === 'Cancelar lembrete').every((b) => mais.todos((x) => x === b).length === 1), true);
  }
  assert.equal(comClasse(tela, 'g').length, 1, 'ícone do Google só onde há evento');
  assert.match(texto(comClasse(tela, 'seg')), /ListaSemanaMês/);
  assert.equal(comClasse(comClasse(tela, 'seg')[0], 'on').length, 1);
});

test('f11-4 i) Agenda: a edição abre em janela pelo endereço e "Novo lembrete" abre janela ao tocar', (t) => {
  const { app, tela } = agenda(t, [lembrete(7)], '#hoje/agenda/7', '7');
  assert.equal(janelasAbertas(app).length, 1);
  const j = texto(janelasAbertas(app)[0]);
  assert.match(j, /Pagar luz 7/); assert.match(j, /Salvar/); assert.match(j, /Feito/); assert.match(j, /Cancelar lembrete/);
  assert.equal(comClasse(tela, 'item-linha').length, 1);
  const r = agenda(t, [lembrete(8)]);
  clicar(doTipo(r.tela, 'button').find((b) => b.attrs['data-foco'] === 'agenda-novo-abrir'));
  assert.match(texto(janelasAbertas(r.app)[0]), /Novo lembrete.*Criar lembrete/s);
});

test('f11-4 j) Agenda: busca e filtro só voltam com mais de 10 compromissos', (t) => {
  const muitos = Array.from({ length: 11 }, (_, i) => lembrete(i + 1));
  assert.match(texto(agenda(t, muitos).tela), /Todos os tipos/);
});

test('f11-4 k) Agenda: o horário de silêncio mora só no Robô › Ajustes, sem cópia na Agenda', (t) => {
  const { app } = agenda(t, [lembrete(1)]);
  app.definir('agendaPainel.silencio = { ligado: false, revisao: 1 }');
  assert.doesNotMatch(texto(app.ctx.abaAgenda('')), /Horário de silêncio/);
});

const doc = (i, extra = {}) => ({ id: 'd' + i, n: i, titulo: 'Nota_' + i + '.pdf', tipo: 'leitura', origem: 'leitura-whatsapp', formato: 'application/pdf', data: '2026-12-11T12:00:00Z', nota: 'Lido antes de guardar o arquivo.', resumo: 'Resumo ' + i, ...extra });
test('f11-4 l) Documentos: só a busca (filtros só com mais de 30), a nota repetida uma vez, linha toda clicável', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/documentos');
  const d = { documentos: { itens: Array.from({ length: 12 }, (_, i) => doc(i + 1)) } };
  const tela = app.ctx.abaDocumentos(d, '');
  const txt = texto(tela);
  assert.equal((txt.match(/Lido antes de guardar o arquivo/g) || []).length, 1);
  assert.doesNotMatch(txt, /Todas as categorias|Todas as origens|Atualização desta seção|Ver o que foi lido/);
  assert.equal(doTipo(tela, 'select').length, 0);
  assert.equal(comClasse(tela, 'item-linha').length, 12);
  assert.ok(doTipo(tela, 'a').some((a) => a.attrs.href === '#hoje/documentos/d1'));
  const muitos = app.ctx.abaDocumentos({ documentos: { itens: Array.from({ length: 31 }, (_, i) => doc(i + 1)) } }, '');
  assert.ok(doTipo(muitos, 'select').length >= 3);
});

test('f11-4 m) Documentos: o documento abre em janela pelo endereço, com o que a ponte leu', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/documentos/d2');
  app.ctx.abaDocumentos({ documentos: { itens: [doc(1), doc(2, { resumo: 'Total de R$ 10,00' })] } }, 'd2');
  assert.equal(janelasAbertas(app).length, 1);
  assert.match(texto(janelasAbertas(app)[0]), /Nota 2.*O que a ponte leu.*Total de R\$ 10,00/s);
});

test('f11-4 n) Tarefas: só o aberto, uma linha com selo, sem códigos nem botão "Abrir registro" por linha', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/tarefas');
  const tela = app.ctx.abaTarefas({ tarefas: [{ id: 't1', titulo: 'Pedido da Shopee', ativo: true, situacao: 'aguardando', canal: 'Compras', cancelavel: true },
    { id: 't2', titulo: 'Antigo', ativo: false, situacao: 'concluida' }] }, '');
  assert.equal(comClasse(tela, 'item-linha').length, 1);
  assert.equal(comClasse(tela, 'selo').length, 1);
  assert.doesNotMatch(texto(tela), /Antigo|Voltar para Hoje/);
  assert.match(texto(comClasse(tela, 'mais')[0]), /Cancelar pedido/);
});
