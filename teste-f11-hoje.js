'use strict';
// f11-4 — Hoje, Agenda e Documentos pelo protótipo: Precisa de você (até 4 linhas), 3 números de dados.totais, agenda curta, água;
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

test('f11-4 c) Precisa de você mostra no máximo 4 linhas e o resto em "Ver todas"; só a 1ª ação fica visível, as outras na janela da linha', (t) => {
  const avisos = Array.from({ length: 7 }, (_, i) => aviso(i + 1, i === 0 ? [{ rotulo: 'Ver lista', aba: 'casa' }, { rotulo: 'Outra', aba: 'dinheiro' }] : [{ rotulo: 'Ver', aba: 'casa' }]));
  const { app, tela } = hoje(t, base({ hoje: avisos }));
  const bloco = comClasse(tela, 'block').find((b) => b.attrs.id === 'pendencias');
  const diretas = bloco.children.filter((c) => c.classList.contains('item-linha'));
  assert.equal(diretas.length, 4);
  assert.match(texto(bloco), /Ver todas \(7\)/);
  assert.equal(comClasse(bloco, 'item-linha').length, 7, 'nenhum aviso some');
  assert.doesNotMatch(texto(bloco), /Outra/, 'a 2ª ação não disputa a linha');
  assert.equal(comClasse(bloco, 'item-linha-abrir').filter((x) => x.tagName === 'BUTTON').length, 1, 'só abre janela onde há mais de uma ação');
  clicar(comClasse(bloco, 'item-linha-abrir').find((x) => x.tagName === 'BUTTON'));
  assert.match(texto(comClasse(janelasAbertas(app)[0], 'janela-acoes')), /Ver lista.*Outra/s);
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

test('f11-4 h) Agenda: "Feito" na linha, "Cancelar" só na janela, em vermelho, sem busca com poucos itens', (t) => {
  const itens = [lembrete(1), lembrete(2, { google: true, repete: 'semanal' })], { tela } = agenda(t, itens);
  const txt = texto(tela);
  assert.match(txt, /2 compromissos/);
  assert.match(txt, /Novo lembrete/);
  assert.doesNotMatch(txt, /Voltar para Hoje|Possui evento|Todos os tipos|Marcar como feito|Editar lembrete/);
  const linhas = comClasse(tela, 'item-linha');
  assert.equal(linhas.length, 2);
  for (const l of linhas) {
    assert.equal(doTipo(l, 'button').filter((b) => b.textContent === 'Feito').length, 1);
    assert.doesNotMatch(texto(l), /Cancelar lembrete/);
  }
  for (const n of ['1', '2']) {
    const [j] = janelasAbertas(agenda(t, itens, '#hoje/agenda/' + n, n).app);
    assert.deepEqual(comClasse(j, 'hj-perigo').map((b) => b.textContent), ['Cancelar lembrete']);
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
test('f11-4 l) Documentos: só a busca (filtros só com mais de 30), o aviso técnico só na janela, linha toda clicável', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/documentos');
  const d = { documentos: { itens: Array.from({ length: 12 }, (_, i) => doc(i + 1)) } };
  const tela = app.ctx.abaDocumentos(d, '');
  const txt = texto(tela);
  assert.doesNotMatch(txt, /Lido antes de guardar o arquivo/);
  app.ctx.abaDocumentos(d, 'd3');
  assert.equal((texto(janelasAbertas(app)[0]).match(/Lido antes de guardar o arquivo/g) || []).length, 1);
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

test('f11-4 n) Tarefas: só o aberto, uma linha com a situação em texto, sem códigos nem botão "Abrir registro" por linha', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/tarefas');
  const tela = app.ctx.abaTarefas({ tarefas: [{ id: 't1', titulo: 'Pedido da Shopee', ativo: true, situacao: 'aguardando', canal: 'Compras', cancelavel: true },
    { id: 't2', titulo: 'Antigo', ativo: false, situacao: 'concluida' }] }, '');
  const linhas = comClasse(tela, 'item-linha').filter((l) => /Pedido da Shopee/.test(texto(l)));
  assert.equal(linhas.length, 1);
  assert.equal(comClasse(linhas[0], 'hj-lado').length, 1);
  assert.equal(comClasse(tela, 'selo').length, 0, 'cor só para o que venceu ou espera o seu ok');
  assert.doesNotMatch(texto(tela), /Antigo|Voltar para Hoje/);
  assert.doesNotMatch(texto(tela), /Cancelar pedido/);
  clicar(comClasse(linhas[0], 'item-linha-abrir')[0]);
  assert.match(texto(janelasAbertas(app)[0]), /Cancelar pedido/);
});

// ---- "layout da tela hoje pode ser melhor; agenda, documentos e tarefas" (22/12/2026) ----
const leitura = (nome, texto = 'A tela do celular estava bloqueada') => ({ icone: '🟠', titulo: 'Leitura do app ' + nome, texto, acoes: [{ rotulo: 'Ver apps', aba: 'casa', destino: 'casa/ofertas' }] });
const blocoPrecisa = (tela) => comClasse(tela, 'block').find((b) => b.attrs.id === 'pendencias');

test('hoje: avisos iguais viram uma linha só, sem mudar a contagem nem o destino', (t) => {
  const d = base({ hoje: [leitura('Fort'), leitura('Catarinão'), leitura('Brasil Atacadista')] });
  const bloco = blocoPrecisa(hoje(t, d).tela), linhas = comClasse(bloco, 'item-linha');
  assert.equal(linhas.length, 1);
  assert.match(texto(linhas), /3 mercados não foram lidos.*Fort, Catarinão e Brasil Atacadista\. A tela do celular estava bloqueada/s);
  assert.equal(texto(comClasse(bloco, 'count')), String(d.hoje.length), 'o quadro conta aviso por aviso, como o menu');
  assert.deepEqual(doTipo(linhas, 'a').map((a) => a.attrs.href), ['#casa/ofertas']);
  assert.match(texto(blocoPrecisa(hoje(t, base({ hoje: [leitura('Fort')] })).tela)), /Leitura do app Fort/, 'sozinho, o aviso fica como veio');
  assert.match(texto(blocoPrecisa(hoje(t, base({ hoje: [leitura('Fort'), leitura('Shopee')] })).tela)), /2 apps não foram lidos/);
});

test('hoje: motivos ou ações diferentes no mesmo grupo aparecem um a um na janela', (t) => {
  const r = hoje(t, base({ hoje: [leitura('Fort'), leitura('Catarinão', 'O app não abriu')] }));
  assert.doesNotMatch(texto(blocoPrecisa(r.tela)), /não abriu/);
  clicar(comClasse(blocoPrecisa(r.tela), 'item-linha-abrir')[0]);
  assert.match(texto(janelasAbertas(r.app)[0]), /Fort.*bloqueada.*Catarinão.*não abriu.*Ver apps/s);
  const entrega = (n) => ({ icone: '📦', titulo: 'Entrega atrasada · Loja ' + n, texto: 'Era para 20/12.', acoes: [{ rotulo: 'Já recebi', corpo: { acao: 'recebi', id: n } }] });
  const e = hoje(t, base({ hoje: [entrega(1), entrega(2)] }));
  assert.match(texto(blocoPrecisa(e.tela)), /2 entregas atrasadas/);
  clicar(comClasse(blocoPrecisa(e.tela), 'item-linha-abrir')[0]);
  assert.equal(doTipo(janelasAbertas(e.app)[0], 'button').filter((b) => b.textContent === 'Já recebi').length, 2, 'uma ação por entrega');
});

test('hoje: o dinheiro vem antes; Documentos, Tarefas e Agenda são três acessos com o que há dentro; ausência não é zero', (t) => {
  const tarefas = [{ id: 'a', ativo: true, responsavel: 'dono' }, { id: 'b', ativo: true, responsavel: 'robo' }, { id: 'c', ativo: false }];
  const { tela } = hoje(t, base({ tarefas, documentos: { itens: [{ id: 'x', data: '2026-12-11T10:00:00Z' }, { id: 'y', data: '2026-12-10' }] } }));
  assert.ok(texto(tela).indexOf('Pode gastar agora') < texto(tela).indexOf('Precisa de você'));
  const acessos = comClasse(tela, 'hj-acesso');
  assert.deepEqual(acessos.map((a) => a.attrs.href), ['#hoje/agenda', '#hoje/tarefas', '#hoje/documentos']);
  assert.match(texto(acessos[1]), /2 em aberto · 1 esperando você/);
  assert.match(texto(acessos[2]), /2 na lista · último em 11\/12/);
  assert.equal((texto(comClasse(hoje(t, base()).tela, 'hj-acesso')).match(/Não disponível/g) || []).length, 2);
});

test('agenda: hoje e amanhã por extenso, o próximo em destaque e o calendário marca também as repetições', (t) => {
  const { app, tela } = agenda(t, [lembrete(1, { dia: '2026-12-21', hora: '08:00' }), lembrete(2, { dia: '2026-12-22', repete: 'semanal' }), lembrete(3, { dia: '2026-12-26' })]);
  assert.match(texto(comClasse(tela, 'hj-proximo')), /Pagar luz 2.*Amanhã às 09:00/s, 'o das 08:00 de hoje já passou');
  assert.deepEqual(comClasse(tela, 'hj-grupo-nome').map(texto), ['Hoje, 21 de dezembro', 'Sábado, 26 de dezembro']);
  assert.deepEqual(comClasse(tela, 'hj-casa-cheia').map(texto), ['21', '22', '26', '29']);
  app.definir('desenhar = () => {}');
  clicar(comClasse(tela, 'hj-casa-cheia')[3]);
  assert.equal(app.definir('calendarioAgenda.modo'), 'semana');
  const semana = app.ctx.abaAgenda('');
  assert.match(texto(comClasse(semana, 'hj-periodo')), /28 de dezembro a 3 de janeiro/);
  assert.equal(comClasse(semana, 'item-linha').length, 1);
  assert.equal(doTipo(comClasse(semana, 'item-linha'), 'button').length, 0, 'repetição futura não tem Feito');
});

test('agenda: vazia convida a criar; com um só não mostra lista vazia', (t) => {
  assert.match(texto(agenda(t, []).tela), /Nenhum compromisso marcado\./);
  assert.match(texto(agenda(t, [lembrete(1)]).tela), /Próximo compromisso.*Nada mais marcado\./s);
});

test('documentos: nome limpo, ícone e filtro por tipo que só esconde linhas; sem o arquivo, a janela explica', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/documentos'), nome = app.ctx.tituloDocumento;
  assert.equal(nome('Foto: embalagem de papel higiênico da marca Star, 11/12'), 'Papel higiênico da marca Star');
  assert.equal(nome('Foto: embalagem de toalhinhas umedecidas da…'), 'Toalhinhas umedecidas');
  assert.equal(nome('Briefing_pagamentos.pdf'), 'Briefing pagamentos');
  const d = { documentos: { itens: [doc(1, { categoria: 'fatura' }), doc(2, { formato: 'image/jpeg', categoria: 'casa' }), doc(3, { formato: 'image/jpeg', categoria: 'nota-fiscal' })] } };
  const tela = app.ctx.abaDocumentos(d, '');
  assert.deepEqual(comClasse(tela, 'hj-chip').map((c) => c.textContent), ['Todos 3', 'Contas e comprovantes 1', 'Notas fiscais 1', 'Fotos 1']);
  clicar(comClasse(tela, 'hj-chip')[3]);
  assert.deepEqual(comClasse(tela, 'item-linha').filter((l) => !l.hidden).map((l) => l.attrs['data-documento']), ['d2']);
  app.ctx.abaDocumentos({ documentos: { itens: [doc(4, { nota: 'Lido antes de a ponte passar a guardar o arquivo; só há o que ela leu.' })] } }, 'd4');
  assert.match(texto(janelasAbertas(app)[0]), /O arquivo não foi guardado\. Abaixo, o que a ponte leu\./);
  assert.match(texto(app.ctx.abaDocumentos({}, '')), /Nenhum documento ainda/);
});

test('tarefas: nome de gente, separadas por quem age, lembretes numa linha só; nada é inventado', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/tarefas');
  const compra = (id, titulo, extra) => ({ id, origem: 'Compras', titulo, ativo: true, situacao: 'andamento', responsavel: 'robo', destino: 'casa/carrinho/aaaaaaaaaa', ...extra });
  const lem = (n) => ({ id: 'A' + n, origem: 'Agenda', titulo: 'Corte ' + n, ativo: true, situacao: 'agendado', responsavel: 'robo', prazo: Date.parse('2026-12-2' + n + 'T10:00:00-03:00'), destino: 'hoje/agenda/' + n });
  const d = { tarefas: [compra('r1', 'Pedido 261208CWX4MM2W'), compra('r2', 'Pedido 701', { situacao: 'atrasado', responsavel: 'dono' }), compra('r3', 'Pedido 999X1234'), lem(3), lem(6)],
    dia: { entregas: { lista: [{ id: 'r1', loja: 'shopee', lojaNome: 'Shopee', nome: '', numero: '261208CWX4MM2W', pedidoEm: Date.parse('2026-12-08T12:00:00-03:00') }, { id: 'r2', loja: 'amazon', lojaNome: 'Amazon', nome: 'filtro de água', prazo: '2026-12-20' }] } } };
  const tela = app.ctx.abaTarefas(d, ''), [voce, , ponte] = comClasse(tela, 'block').map(texto);
  assert.match(texto(tela), /5 em aberto · 1 esperando você/);
  assert.match(voce, /Esperando você.*Filtro de água.*Amazon · era para 20\/12.*Atrasado/s);
  assert.match(ponte, /A ponte está cuidando\s*4.*Compra na Shopee.*pedido em 08\/12 · final MM2W.*Compra em uma loja.*final 1234.*2 lembretes na Agenda.*próximo: Corte 3/s);
  assert.doesNotMatch(texto(tela), /261208CWX4MM2W|Em andamento/);
  clicar(doTipo(tela, 'button').find((b) => b.attrs['data-foco'] === 'tarefa-r1'));
  assert.match(texto(janelasAbertas(app)[0]), /Em andamento.*A ponte.*261208CWX4MM2W.*Abrir o pedido/s, 'situação, quem cuida e número inteiro ficam na janela');
});

test('tarefas: o endereço de um pedido abre a janela com andamento e autorizações; pedido que saiu da lista avisa', (t) => {
  relogio(t);
  const app = carregarApp('#hoje/tarefas/W12');
  const d = { tarefas: [{ id: 'W12', origem: 'WhatsApp', titulo: 'Pedido W12', canal: 'Grupo Meu', ativo: true, situacao: 'rodando', responsavel: 'dono', autorizacoesPendentes: 1, prazoAutorizacao: AGORA + 3600000, prazo: AGORA + 3600000, cancelavel: true, proximo: 'Consultar no WhatsApp: pedido W12', eventos: [{ etapa: 'fila', em: AGORA }] }],
    autorizacoes: [{ pedido: 'W12', situacao: 'pendente', tipo: 'enviar_mensagem', atualizada: AGORA }] };
  assert.match(texto(app.ctx.abaTarefas(d, 'W12')), /Pedido pelo WhatsApp.*Espera seu ok/s);
  assert.match(texto(janelasAbertas(app)[0]), /Processando.*W12.*1 pendente.*Consultar no WhatsApp.*Andamento.*Autorizações vinculadas.*Enviar mensagem.*Cancelar pedido/s);
  const outro = carregarApp('#hoje/tarefas/W99');
  outro.ctx.abaTarefas(d, 'W99');
  assert.match(texto(janelasAbertas(outro)[0]), /O pedido saiu da lista de tarefas recentes/);
});
