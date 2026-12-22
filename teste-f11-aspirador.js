'use strict';
// f11-6: Aspirador, resultados da Busca, estados comuns e tela de Entrar conforme o protótipo (P10, P14, P16, P17).
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');

const COMODOS = [{ nome: 'Quarto', passadas: 2, incluido: true }, { nome: 'Sala', passadas: 3, incluido: true }, { nome: 'Banheiro', passadas: 1, incluido: false }];
const rotulos = (x) => doTipo(x, 'button').map((b) => b.textContent);
function montar(estado, plano = null, extra = {}) {
  const app = carregarApp('#aspirador');
  app.definir('aspiradorPainel = { dados: null, erro: false, lendoEstado: false, acao: "", lidoEm: 0 }');
  app.ctx.__x = { configurado: true, estado, plano, comodos: COMODOS, mapa: null, padroes: {}, ...extra };
  app.definir('prepararFormAspirador(__x.comodos, __x.padroes); aspiradorPainel = { ...aspiradorPainel, dados: __x, ocupado: !!__x.ocupado }');
  return app;
}
const ok = (estadoTexto, estado, extra = {}) => ({ ok: true, bateria: 100, estado, estadoTexto, modo: null, falha: 0, falhaTexto: '', area: 32, minutos: 41, lidoEm: '2026-12-21T18:05:00', ajustes: { succao: 'normal', agua: 'alta', volume: 40, naoPerturbe: false, retomar: true, panoY: true }, ...extra });

test('Aspirador na base: só "Limpar a casa toda" e "Localizar", sem "Erro: Nenhum"', () => {
  const app = montar(ok('Carregando na base', 'charging'));
  const c = app.ctx.cartaoControleAspirador(app.ctx.__x);
  const t = texto(c);
  assert.deepEqual(rotulos(c).filter((r) => r !== 'Ler estado agora'), ['Limpar a casa toda', 'Localizar']);
  for (const fora of ['Pausar', 'Retomar', 'Parar', 'Voltar à base']) assert.ok(!rotulos(c).includes(fora), fora);
  assert.doesNotMatch(t, /Erro|Nenhum|sem leitura/);
  assert.match(t, /Carregando na base/); assert.match(t, /100%/); assert.match(t, /lido às \d{2}:\d{2}/); assert.match(t, /Última limpeza/); assert.match(t, /32 m² em 41 min/);
  assert.doesNotMatch(t, /uma conexão por vez/);
});
test('Aspirador limpando: "Pausar" e "Voltar à base"; pausado: "Retomar" e "Parar"', () => {
  for (const [estado, esperado] of [[ok('Limpando', 'smart_clean'), ['Pausar', 'Voltar à base']], [ok('Pausado', 'paused'), ['Retomar', 'Parar']]]) {
    const app = montar(estado);
    assert.deepEqual(rotulos(app.ctx.cartaoControleAspirador(app.ctx.__x)).filter((r) => r !== 'Ler estado agora'), esperado);
  }
});
test('Aspirador: dica "uma conexão por vez" só quando o robô respondeu "ocupado"', () => {
  const app = montar({ ok: false, motivo: 'ocupado', texto: 'x', lidoEm: '2026-12-21T18:05:00' });
  assert.match(texto(app.ctx.cartaoControleAspirador(app.ctx.__x)), /uma conexão por vez/);
  const livre = montar(ok('Na base', 'docked'), null, { ocupado: true });
  assert.match(texto(livre.ctx.cartaoControleAspirador(livre.ctx.__x)), /uma conexão por vez/);
});
test('Plano interrompido: "Retomar de onde parou" confirma na tela, diz o que falta e pede para resolver a falha', () => {
  const plano = { situacao: 'interrompido', atual: null, inicio: '2026-12-22T13:09:16Z', fim: '2026-12-22T13:25:58Z', opcoes: { panoACada: 0, terminarNaBase: true }, mensagens: [],
    itens: [{ comodo: 'Quarto', passadas: 2, feitas: 1, situacao: 'interrompido' }, { comodo: 'Sala', passadas: 3, feitas: 0, situacao: 'aguardando' }], faltam: [{ comodo: 'Quarto', passadas: 1 }, { comodo: 'Sala', passadas: 3 }] };
  const app = montar(ok('Falha no robô', 'fault', { falha: 1, falhaTexto: 'roda esquerda suspensa' }), plano);
  let c = app.ctx.cartaoPlanoAspirador(plano);
  assert.match(texto(c), /Resolva a falha, coloque o robô no chão/); assert.match(texto(c), /Faltou/); assert.doesNotMatch(texto(c), /Na fila/);
  app.definir('globalThis.envios = []; enviarAspirador = c => envios.push(c)');
  clicar(doTipo(c, 'button').find((b) => b.textContent === 'Retomar de onde parou'));
  assert.equal(app.ctx.envios.length, 0, 'primeiro confirma');
  c = app.ctx.cartaoPlanoAspirador(plano);
  assert.match(texto(c), /Faltam: Quarto 1× → Sala 3× · volta à base no fim/);
  clicar(doTipo(c, 'button').find((b) => b.attrs['data-foco'] === 'asp-confirmar'));
  assert.equal(JSON.stringify(app.ctx.envios), '[{"acao":"retomarPlano","confirmado":true}]');
  assert.ok(!rotulos(app.ctx.cartaoPlanoAspirador({ ...plano, faltam: [] })).includes('Retomar de onde parou'));
});
test('Plano: "Já está pronto" em cada cômodo que falta, com a confirmação na própria linha', () => {
  const plano = { situacao: 'rodando', atual: 1, inicio: '2026-12-22T13:09:16Z', fim: null, opcoes: { panoACada: 0, terminarNaBase: true }, mensagens: [], faltam: [],
    itens: [{ comodo: 'Quarto', passadas: 2, feitas: 2, situacao: 'concluido' }, { comodo: 'Corredor', passadas: 3, feitas: 0, situacao: 'limpando' }, { comodo: 'Sala', passadas: 3, feitas: 0, situacao: 'aguardando' }] };
  const app = montar(ok('Limpando cômodos', 'selectroom'), plano);
  app.definir('globalThis.envios = []; enviarAspirador = c => envios.push(c)');
  const botoes = () => doTipo(app.ctx.cartaoPlanoAspirador(plano), 'button').filter((b) => b.textContent === 'Já está pronto' && b.attrs['data-foco'] !== 'asp-confirmar');
  assert.equal(botoes().length, 2, 'o concluído não tem botão');
  clicar(botoes()[0]);
  const c = app.ctx.cartaoPlanoAspirador(plano);
  assert.match(texto(c), /Parar em Corredor e seguir para o próximo cômodo\?/);
  clicar(doTipo(c, 'button').find((b) => b.attrs['data-foco'] === 'asp-confirmar'));
  assert.equal(JSON.stringify(app.ctx.envios), '[{"acao":"comodoPronto","indice":1,"comodo":"Corredor","confirmado":true}]');
});
test('Limpar cômodos: um cômodo por linha com caixa, nome, passadas e alça; sucção e água só em "Mudar para esta limpeza"', () => {
  const app = montar(ok('Na base', 'docked'));
  const c = app.ctx.cartaoMontarAspirador(app.ctx.__x);
  const linhas = comClasse(c, 'asp-comodo-linha');
  assert.equal(linhas.length, 3);
  for (const l of linhas) { assert.equal(doTipo(l, 'input').length, 1); assert.equal(doTipo(l, 'select').length, 0); assert.match(texto(l), /\d×/); assert.equal(comClasse(l, 'asp-alca').length, 1); }
  assert.match(texto(linhas[0]), /Quarto.*2×/s);
  assert.match(texto(c), /2 marcados/); assert.ok(rotulos(c).includes('Limpar 2 cômodos'));
  assert.match(texto(c), /Usa os ajustes do robô · volta à base no fim/);
  assert.match(texto(c), /Usar o padrão do robô/);
  clicar(doTipo(linhas[0], 'button').find((b) => /^2×$/.test(b.textContent)));
  assert.equal(app.ctx.corpoPlanoAspirador().itens[0].passadas, 3);
  comClasse(linhas[0], 'asp-alca')[0].listeners.keydown[0]({ key: 'ArrowDown', preventDefault() {} });
  assert.equal(app.ctx.corpoPlanoAspirador().itens[0].comodo, 'Sala');
});
test('Ajustes do robô: sem "Agora:", volume salva ao soltar, interruptor na mesma linha do nome', () => {
  const app = montar(ok('Na base', 'docked'));
  const c = app.ctx.cartaoAjustesAspirador(app.ctx.__x);
  const t = texto(c);
  assert.doesNotMatch(t, /Agora:/); assert.ok(!rotulos(c).includes('Salvar'));
  const volume = doTipo(c, 'input').find((i) => i.attrs.type === 'range');
  assert.ok(volume && volume.listeners.change, 'volume grava no change (ao soltar)');
  app.definir('globalThis.envios = []; enviarAspirador = c => envios.push(c)');
  volume.listeners.change[0]({ currentTarget: { value: '0' } });
  assert.equal(app.ctx.envios[0].volume, 0);
  const chaves = comClasse(c, 'asp-chave');
  assert.equal(chaves.length, 3);
  for (const ch of chaves) assert.equal(ch.parentNode.className.includes('asp-ajuste'), true);
  assert.match(t, /Sucção normal · água alta · pano em Y/);
  assert.match(t, /Água do pano/);
});
test('Aspirador: carregando usa o componente comum e a tela não repete o aviso largo', () => {
  const app = carregarApp('#aspirador');
  app.definir('aspiradorPainel = { dados: null, erro: false, lendoEstado: false, acao: "", lidoEm: 0 }');
  const t = app.ctx.abaAspirador();
  assert.equal(comClasse(t, 'estado-carregando').length, 1);
  assert.match(texto(t), /Aspirador.*mesmo do comando "aspirador" no WhatsApp/s);
});

const BUSCA = { q: 'café', dominio: '', ordem: '', situacao: 'pronta', total: 6, pagina: 1, paginas: 1,
  grupos: [{ chave: 'dinheiro', nome: 'Dinheiro', total: 1 }, { chave: 'casa', nome: 'Casa', total: 1 }, { chave: 'agenda', nome: 'Agenda', total: 0 }, { chave: 'avisos', nome: 'Avisos', total: 3 }],
  resultados: [
    { grupo: 'avisos', tipo: 'Notificação', titulo: 'Mercado (estoque, preços)', detalhe: '📋 *Resumo da casa* (3 aviso(s)) • _café_ acabou', destino: 'robo/notificacoes', filtro: 'x', em: '2026-12-21T10:00:00' },
    { grupo: 'avisos', tipo: 'Notificação', titulo: 'Mercado (estoque, preços)', detalhe: '*Mercado* café', destino: 'robo/notificacoes', filtro: 'x', em: '2026-12-20T10:00:00' },
    { grupo: 'avisos', tipo: 'Notificação', titulo: 'Mercado (estoque, preços)', detalhe: 'café de novo', destino: 'robo/notificacoes', filtro: 'x', em: '2026-12-19T10:00:00' },
    { grupo: 'dinheiro', tipo: 'Gasto', titulo: 'Senem Pães e Café', detalhe: 'hoje · débito', destino: 'dinheiro/gastos/9', filtro: '', em: '2026-12-21' },
    { grupo: 'casa', tipo: 'Produto', titulo: 'Café 500 g', detalhe: 'acabou', destino: 'casa/estoque', filtro: 'Café 500 g' }] };
test('Busca: só áreas com resultado, avisos por último e juntos, sem asteriscos, linha inteira abre', (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 21, 12).getTime() });
  const app = carregarApp('#busca');
  const nos = app.ctx.resultadosBusca(BUSCA);
  const t = texto(nos);
  const ordem = ['Dinheiro · 1', 'Casa · 1', 'Avisos · 3'].map((x) => t.indexOf(x));
  assert.ok(ordem.every((i) => i >= 0), t);
  assert.ok(ordem[2] > ordem[0] && ordem[2] > ordem[1], 'notificações por último');
  assert.doesNotMatch(t, /Agenda/); assert.doesNotMatch(t, /\*|_café_/);
  assert.ok(doTipo(nos, 'mark').length >= 3);
  assert.match(t, /3 avisos do Mercado falam de café/);
  assert.equal(comClasse(nos, 'busca-res').filter((a) => /avisos do Mercado/.test(a.textContent)).length, 1);
  assert.ok(!rotulos(nos).includes('Abrir'));
  const linhas = comClasse(nos, 'busca-res');
  assert.equal(linhas.length, 3); assert.ok(linhas.every((a) => a.tagName === 'A' && a.attrs.href.startsWith('#')));
});
test('Busca: estados vazio, carregando e erro vêm dos componentes comuns', () => {
  const app = carregarApp('#busca');
  assert.equal(comClasse(app.ctx.resultadosBusca({ ...BUSCA, situacao: 'carregando', resultados: [] }), 'estado-carregando').length, 1);
  assert.match(texto(app.ctx.resultadosBusca({ ...BUSCA, resultados: [], total: 0 })), /Nada encontrado para "café"/);
  assert.doesNotMatch(texto(app.ctx.resultadosBusca({ ...BUSCA, situacao: 'carregando', resultados: [] })), /Consultando registros/);
});
test('Busca: busca enquanto digita, com 300 ms de espera, sem botão "Buscar"', () => {
  const app = carregarApp('#busca');

  app.definir('globalThis.setTimeout = (f, ms) => { globalThis.__timers.push([f, ms]); return globalThis.__timers.length; }; globalThis.__timers = [];');
  app.ctx.buscarEnquantoDigita('caf');
  app.ctx.buscarEnquantoDigita('café');
  assert.equal(app.ctx.__timers.length, 2); assert.equal(app.ctx.__timers[1][1], 300);
  const tela = app.ctx.abaBusca();
  assert.ok(!rotulos(tela).includes('Buscar'));
  assert.ok(doTipo(tela, 'input')[0].listeners.input, 'o campo escuta cada tecla');
});

test('Estados comuns: componentes reutilizáveis', (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 21, 12).getTime() });
  const app = carregarApp('#aspirador');
  const c = app.ctx;
  assert.equal(comClasse(c.estadoCarregando({ titulo: 'Falta pagar', linhas: 3 }), 'esq-linha').length, 3);
  assert.match(texto(c.estadoVazio('Nenhuma conta até 20/01.', { ok: true })), /✓.*Nenhuma conta até 20\/01\./s);
  const selo = c.seloNaoAtualizou({ em: new Date(2026, 11, 21, 18, 10).getTime(), aoTentar: () => {} });
  assert.match(texto(selo), /não atualizou às 18:10.*Tentar de novo/s);
  assert.match(texto(c.faixaSemConexao({ desde: new Date(2026, 11, 21, 18, 10).getTime(), dadosDe: new Date(2026, 11, 21, 18, 8).getTime(), aoTentar: () => {} })), /Sem conexão desde 18:10 — mostrando os dados das 18:08.*Tentar agora/s);
  const conf = c.confirmacaoAcao({ titulo: 'Apagar a conta "Academia"?', texto: 'Não dá para desfazer.', rotulo: 'Apagar', perigo: true, aoConfirmar() {}, aoCancelar() {} });
  assert.deepEqual(doTipo(conf, 'button').map((b) => b.textContent), ['Cancelar', 'Apagar']);
  assert.match(texto(c.avisoFonteComProblema({ texto: 'O Nubank não foi lido às 18:00.' })), /O Nubank não foi lido às 18:00\..*Ver no Robô ›/s);
  c.avisarFeito('Água marcada como paga', () => {});
  assert.match(app.definir("recado.textContent"), /Água marcada como paga.*Desfazer/s);
  assert.equal(c.diaCurto(Date.now()), 'hoje'); assert.equal(c.diaCurto(Date.now() - 86400000), 'ontem');
});
test('Entrar: título "Entrar", senha com "mostrar" e dica de onde trocar a senha', () => {
  const app = carregarApp('#hoje');
  app.ctx.telaLogin(false, '');
  const t = app.definir("raiz.textContent");
  assert.match(t, /Entrar/); assert.match(t, /Senha/); assert.match(t, /mostrar/);
  assert.match(t, /Para trocar a senha, entre e vá em Robô › Ajustes › Trocar senha\./);
  assert.doesNotMatch(t, /Entrar no painel|Senha do painel/);
});
test('Parar pede confirmação antes de enviar e cancelar preserva o plano', () => {
  const app = montar(ok('Pausado', 'paused'), { situacao: 'rodando' });
  app.definir('globalThis.envios = []; enviarAspirador = c => envios.push(c)');
  const parar = doTipo(app.ctx.cartaoControleAspirador(app.ctx.__x), 'button').find(b => b.textContent.startsWith('Parar'));
  clicar(parar);
  assert.equal(app.ctx.envios.length, 0);
  clicar(doTipo(app.ctx.confirmacaoAspirador('controles'), 'button')[0]);
  assert.equal(app.ctx.envios.length, 0);
  clicar(parar);
  clicar(doTipo(app.ctx.confirmacaoAspirador('controles'), 'button')[1]);
  assert.equal(app.ctx.envios.length, 1);
  assert.equal(app.ctx.envios[0].acao, 'parar');
});
test('Busca abre sobre a tela atual e Enter abre o primeiro resultado', () => {
  const app = carregarApp('#aspirador');
  app.ctx.__b = BUSCA;
  app.definir('buscaPainel = __b');
  const painel = app.ctx.painelBusca();
  const primeiro = comClasse(painel, 'busca-res')[0];
  let abriu = false;
  painel.querySelector = () => primeiro;
  primeiro.click = () => { abriu = true; };
  doTipo(painel, 'form')[0].listeners.submit[0]({ preventDefault() {} });
  assert.equal(abriu, true);
  assert.equal(app.ctx.location.hash, '#aspirador');
});
