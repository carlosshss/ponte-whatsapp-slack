'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('Casan: espera o identificador quando o aceite chega primeiro e lê texto em data', async () => {
  const eventos = [], logs = [];
  const ws = {
    close() {},
    send(raw) {
      const m = JSON.parse(raw); eventos.push(m);
      const receber = (e) => ws.onmessage({ data: JSON.stringify(e) });
      if (m.event === 'start_conversation') {
        receber({ event: 'start_conversation', status: true });
        setTimeout(() => {
          assert.ok(!eventos.some((x) => x.event === 'new_message'));
          receber({ event: 'new_identifier', identifier: 'teste-sessao' });
        }, 8);
      }
      if (m.event === 'new_message' && /início/.test(m.value)) receber({ event: 'new_message', data: 'Informe seu e-mail:', message_id: 1 });
      if (m.value === 'exemplo@invalid.test') receber({ event: 'new_message', data: { text: 'Vencimento: 07/01/2027 Valor: R$ 88,12' }, message_id: 2 });
    },
  };
  queueMicrotask(() => ws.onopen()); // antes de qualquer timer: o require síncrono do pedirFatura pode passar dos 10 ms de esperaMs
  const r = await require('./casan-chat').pedirFatura({ dados: { email: 'exemplo@invalid.test' }, abrir: () => ws, log: (x) => logs.push(x), calma: 2, esperaMs: 120, prazoMs: 300 });
  assert.match(r.texto, /88,12/);
  assert.ok(eventos.filter((m) => m.event === 'new_message').every((m) => m.identifier === 'teste-sessao'));
  assert.doesNotMatch(logs.join(' '), /exemplo@invalid/);
});

test('Casan: silêncio na abertura tem motivo e rotina não repete o mesmo aviso diariamente', async () => {
  const ws = { close() {}, send() {} };
  queueMicrotask(() => ws.onopen()); // antes de qualquer timer: o require síncrono do pedirFatura pode passar dos 10 ms de esperaMs
  assert.deepEqual(await require('./casan-chat').pedirFatura({ abrir: () => ws, esperaMs: 10, prazoMs: 100 }), { motivo: 'sem_sessao', etapa: 'abertura_da_sessao' });
  const estado = { contas: { rotinaFaturas: true, busca: { energia: { proxima: '2030-01-01' }, internet: { proxima: '2030-01-01' } } } };
  let n = 0; const avisos = [];
  const b = require('./contas-busca').criarBusca({ estado, salvarEstado() {}, pedirNoChat: async () => { n++; return { motivo: 'sem_saudacao' }; }, enviar: async (t) => avisos.push(t) });
  await b.rotina(new Date(2026, 11, 13, 10));
  await b.rotina(new Date(2026, 11, 14, 10));
  assert.equal(n, 4, 'uma repetição por tentativa diária quando a saudação não chegou');
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /primeira mensagem/);
  assert.doesNotMatch(avisos[0], /última mensagem/);
});

test('melhoria: copia o módulo da publicação para a suíte e valida a versão atual antes de editar', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-copia-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  fs.mkdirSync(path.join(base, 's20'));
  fs.writeFileSync(path.join(base, 's20', 'aplicar.js'), 'module.exports = true;\n');
  fs.writeFileSync(path.join(base, 'teste.js'), "require('node:test')('copia inclui aplicador', () => require('node:assert/strict').equal(require('./s20/aplicar'), true));\n");
  fs.writeFileSync(path.join(base, 'a.js'), '1;\n');
  fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ melhoriasPasta: path.join(base, 'w'), melhoriasBackupPasta: path.join(base, 'b') }));
  const estado = { melhorias: { seq: 2, itens: [{ id: 1, estado: 'falhou', texto: 'Ajustar aviso para a suíte' }, { id: 2, estado: 'falhou', texto: 'Simular falha na versão original' }] } };
  let chamadas = 0;
  const logs = [];
  const m = require('./melhorias').criarMelhorias({ base, estado, salvarEstado() {}, avisarGrupo: async () => {}, log: (x) => logs.push(x),
    claude: async (_m, _e, _s, op) => { if (/revisor independente/.test(_s)) return "OK"; chamadas++; fs.writeFileSync(path.join(op.pasta, 'a.js'), '2;\n'); return 'Ajustado.'; },
  });
  const esperar = async () => { for (let i = 0; i < 2000 && m.ocupado(); i++) await new Promise((ok) => setTimeout(ok, 15)); assert.equal(m.ocupado(), false); };
  m.comando('fazer 1');
  await esperar();
  assert.equal(estado.melhorias.itens[0].estado, 'pronta', JSON.stringify({ estado: estado.melhorias.itens[0], logs, chamadas }));
  assert.equal(chamadas, 1);
  fs.writeFileSync(path.join(base, 'teste.js'), 'process.exit(1);\n');
  m.comando('fazer 2');
  await esperar();
  assert.equal(estado.melhorias.itens[1].checks, 'cópia base com testes falhando');
  assert.equal(chamadas, 1, 'não chamou a IA quando o erro já estava na cópia original');
});

test('melhoria 28: agrega dificuldade por hora e espera o dono antes de preparar a proposta', async () => {
  const estado = {}, perguntas = [], pedidos = [];
  let agora = 100000000;
  const a = require('./acompanhamento').criarAcompanhamento({ estado, salvarEstado() {}, agora: () => agora,
    perguntar: async (t, o) => { perguntas.push([t, o]); return true; }, avisar: async () => {}, melhorar: async (s) => { pedidos.push(s); return 'Proposta em preparação'; } });

  const menu = require('./menu').criarMenu({ estado, salvarEstado() {}, perguntar: async () => 'menu',
    aoNaoEntender: () => a.registrar('Não entendi.'), cmd: async () => '' });
  await menu.naoEntendi('pedido com esta frase particular');
  assert.doesNotMatch(JSON.stringify(estado.acompanhamento), /frase particular/);
  await a.tique();
  assert.equal(perguntas.length, 1);
  assert.equal(pedidos.length, 0);
  assert.match(await a.comando('Sugestão sim 1'), /preparação/);
  assert.match(await a.comando('Sugestão sim 1'), /respondida/);
  assert.equal(pedidos.length, 1);
  a.registrar('Esse pedido já terminou.');
  await a.tique();
  assert.equal(perguntas.length, 1);
  agora += 3600000;
  await a.tique();
  assert.equal(perguntas.length, 2);
});

test('Casa: edição mantém o acompanhamento e ignora resposta da busca anterior', async () => {
  const estado = {}, buscados = [];
  let soltar;
  const antigo = new Promise((ok) => { soltar = ok; });
  const m = require('./mercado').criarMercado({ estado, salvarEstado() {}, consultarPagina: async () => '',
    claude: async (_m, texto) => { buscados.push(texto); if (buscados.length === 1) await antigo;
      return '{"ofertas":[]}'; } });
  const i = m.acompanhar('Produto incorreto', { alvo: '25,00' });
  await new Promise((ok) => setImmediate(ok));
  assert.equal(m.editarProduto(i.id, { nome: '', qtd: 1, un: 'un' }), false);
  assert.equal(m.editarProduto(i.id, { nome: 'Ketchup corrigido', marca: 'Marca B', qtd: '400', un: 'g' }), true);
  assert.deepEqual(m.listaPainel().map((p) => [p.id, p.nome, p.alvo, p.qtd, p.un]), [[i.id, 'Ketchup corrigido', 25, 400, 'g']]);
  soltar();
  for (let n = 0; n < 50 && buscados.length < 2; n++) await new Promise((ok) => setTimeout(ok, 4));
  assert.match(buscados[1], /Ketchup corrigido Marca B 400 g/);
  assert.equal(m.listaPainel()[0].resultado, null);
});


test('promoções: encarte antigo continua até a data publicada e sai no dia seguinte', () => {
  const { periodoOfertas, ofertasParaCasa } = require('./ofertas');
  const { catalogoDosEncartes } = require('./fort');
  const agora = new Date(2026, 11, 13, 12).getTime();
  assert.deepEqual(periodoOfertas('Ofertas válidas de 10/12 até 15/12/2026', agora), { inicio: '2026-12-10', validade: '2026-12-15' });
  const html = '{"StorefrontFlyer:4996":{"id":"4996","title":"SC_Fort_General Mills_11 a 13_DEZ_26"},"StorefrontFlyer:4995":{"id":"4995","title":"SC_Fort_BRF_11 a 20_DEZ_26_Regional"},"StorefrontFlyer:4693":{"id":"4693","title":"SC_Fort_Seara_30 a 15_NOV_DEZ_26"}}';
  assert.deepEqual(catalogoDosEncartes(html), [
    { id: 4996, inicio: '2026-12-11', validade: '2026-12-13' },
    { id: 4995, inicio: '2026-12-11', validade: '2026-12-20' },
    { id: 4693, inicio: '2026-11-30', validade: '2026-12-15' },
  ]);
  const antigo = agora - 4 * 86400000;
  const estado = { ofertasMercado: { hist: [
    { loja: 'Catarinão', produto: 'Arroz', preco: 20, quando: antigo, validade: '2026-12-13' },
    { loja: 'Brasil Atacadista', produto: 'Feijão', preco: 8, quando: agora, validade: '2026-12-12' },
    { loja: 'Fort Atacadista', produto: 'Leite', preco: 4, quando: antigo },
  ] } };
  assert.deepEqual(ofertasParaCasa(estado, [], agora).ofertas.map((o) => o.loja), ['Catarinão']);
  assert.equal(ofertasParaCasa(estado, [], agora + 86400000).ofertas.length, 0);
});

test('promoções: identifica o grupo de avisos pelo nome da comunidade', async () => {
  const { fonteDoGrupo } = require('./avisos-baileys');
  const chamada = [];
  const r = await fonteDoGrupo({ subject: 'Avisos', linkedParent: 'grupo-pai-ficticio@g.us' }, async (id) => {
    chamada.push(id); return { subject: 'Catarinão' };
  });
  assert.deepEqual(r, { nome: 'Avisos', comunidade: 'Catarinão' });
  assert.equal(chamada.length, 1);
});

test('melhoria: teste quebrado volta para a IA consertar com a saída do erro; desiste depois de duas tentativas', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-conserto-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  fs.writeFileSync(path.join(base, 'a.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(base, 'teste.js'), "require('node:test')('a vale mais que zero', () => require('node:assert/strict').ok(require('./a') > 0, 'a precisa ser positivo'));\n");
  fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ melhoriasPasta: path.join(base, 'w'), melhoriasBackupPasta: path.join(base, 'b') }));
  const estado = { melhorias: { seq: 2, itens: [{ id: 1, estado: 'falhou', texto: 'Mudar o a' }, { id: 2, estado: 'falhou', texto: 'Mudar o a de novo' }] } };
  const pedidos = [], grupo = []; let respostas = ['module.exports = -1;\n', 'module.exports = 2;\n'];
  const m = require('./melhorias').criarMelhorias({ base, estado, salvarEstado() {}, avisarGrupo: async (x) => { grupo.push(x); }, log() {},
    claude: async (_m, e, _s, op) => { if (/revisor independente/.test(_s)) return "OK"; pedidos.push(e); fs.writeFileSync(path.join(op.pasta, 'a.js'), respostas.shift()); return 'Mudei.\nREINICIO: nao'; } });
  const esperar = async () => { for (let i = 0; i < 2000 && m.ocupado(); i++) await new Promise((ok) => setTimeout(ok, 15)); assert.equal(m.ocupado(), false); };
  m.comando('fazer 1'); await esperar();
  assert.equal(estado.melhorias.itens[0].estado, 'pronta', JSON.stringify(estado.melhorias.itens[0]));
  assert.equal(pedidos.length, 2); assert.match(pedidos[1], /Mudar o a[\s\S]*a vale mais que zero[\s\S]*a precisa ser positivo/);
  assert.equal(estado.melhorias.itens[0].resumo, 'Mudei.'); assert.equal(fs.readFileSync(path.join(base, 'a.js'), 'utf8'), 'module.exports = 1;\n', 'o original não muda sem o ok do dono');
  respostas = ['module.exports = -1;\n', 'module.exports = -2;\n', 'module.exports = -3;\n', 'nunca chega aqui'];
  m.comando('fazer 2'); await esperar();
  assert.equal(estado.melhorias.itens[1].estado, 'falhou'); assert.equal(pedidos.length, 5, 'uma vez fazendo e duas consertando');
});

test('casan: pergunta pela unidade consumidora é respondida com a matrícula; passo sem resposta é registrado mascarado', () => {
  const { decidir } = require('./casan-chat');
  const msg = (t) => [{ message_text: t }];
  const d = { matricula: '2161417-2', cpf: '111.222.333-44', email: 'a@b.c' };
  for (const p of ['Informe o número da unidade consumidora:', 'Qual a unidade consumidora?', 'Digite a inscrição do imóvel:']) {
    const r = decidir(msg(p), d);
    assert.equal(r.valor, '21614172', p); assert.equal(r.campo, 'unidade');
  }
  assert.deepEqual(decidir(msg('Qual a unidade consumidora?'), { cpf: '1' }), { falta: 'a matrícula' });
  assert.equal(decidir(msg('Informe seu CPF:'), d).campo, 'cpf');
  // a matrícula já foi dada antes: a pergunta pela unidade consumidora ainda tem resposta; a mesma pergunta de novo, não
  const usadas = new Set();
  assert.equal(decidir(msg('Informe a matrícula:'), d, usadas).valor, '2161417-2');
  assert.equal(decidir(msg('Informe a unidade consumidora:'), d, usadas).valor, '21614172');
  assert.deepEqual(decidir(msg('Informe a unidade consumidora:'), d, usadas), { parar: true });
});

test('casan: "Não encontrei nenhuma fatura pendente" é sem conta em aberto, não um passo que precisa de ação', () => {
  const { semContaEmAberto } = require('./casan-chat');
  for (const f of ['Não encontrei nenhuma fatura pendente no nosso sistema. A CASAN agradece o seu contato. Como deseja prosseguir?', 'Nenhuma fatura pendente para esta matrícula.', 'Não localizei nenhum débito em aberto.']) assert.equal(semContaEmAberto(f), true, f);
  for (const f of ['Encontrei uma fatura pendente de R$ 90,00. Como deseja prosseguir?', 'Informe o CPF do titular:']) assert.equal(semContaEmAberto(f), false, f);
});

test('água por e-mail: só entra a fatura com a matrícula dele; a de outra casa (mesmo remetente) é ignorada', async () => {
  const { criarBusca } = require('./contas-busca');
  const h = new Date(), mes = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0'), dia = String(h.getDate()).padStart(2, '0');
  const venc = `${dia}/${mes.slice(5)}/${mes.slice(0, 4)}`;
  const estado = { contas: { lanc: [{ id: 'b1', n: 1, tipo: 'despesa', nome: 'Agua', valor: 92, data: `${mes}-${dia}`, pago: false }], dadosCasa: { agua: { matricula: '2161417-2' } } } };
  const consultas = [], avisos = [];
  const emails = async (q) => { consultas.push(q); return /casandigital/.test(q) ? [
    { id: 'outra', texto: `ELIZA, sua fatura da CASAN chegou! Vencimento: ${venc} Valor: R$ 80,00` },
    { id: 'outra2', texto: `Matrícula 9999999-9 Vencimento: ${venc} Valor: R$ 70,00` },
    { id: 'dele', texto: `Matrícula 2161417-2 Vencimento: ${venc} Valor: R$ 91,50` }] : []; };
  const b = criarBusca({ estado, salvarEstado() {}, contas: null, emails, enviar: async (x) => avisos.push(x) });
  await b.lerEmails();
  assert.ok(consultas.some((q) => /suafatura@casandigital\.com\.br/.test(q)));
  assert.equal(estado.contas.lanc[0].valor, 91.5, 'só a fatura com a matrícula dele entrou');
  assert.equal(avisos.length, 1);
});
