'use strict';
// O leitor separado: API, fila, retomada depois de queda, fotos com a IA fora e saída num ponto seguro.
// Roda como processo de verdade (apoio-leitor-falso.js), com porta livre, pasta temporária e celular de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { comLeitor, dormir, ate } = require('./apoio-leitor');

const CASA = ['Leite', 'Arroz'].map((nome) => ({ chave: nome.toLowerCase(), nome, termo: nome, termoChave: nome.toLowerCase(), item: { nome } }));
const tipos = (rs, tipo) => rs.filter((r) => r.tipo === tipo);
const semRepetir = (linhas) => assert.deepEqual(linhas.filter((x, i) => linhas.indexOf(x) !== i), [], 'nada foi feito duas vezes');

test('leitor: API só com o token certo; token em arquivo 600; evidência não sai da pasta dela', () => comLeitor(async (x) => {
  const p = await x.ligar();
  assert.equal(fs.statSync(x.em('leitor/token.txt')).mode & 0o777, 0o600);
  for (const cab of [{}, { 'x-token': '' }, { 'x-token': 'x'.repeat(48) }]) {
    for (const rota of ['/saude', '/estado', '/resultados?desde=0']) assert.equal((await fetch(p.url + rota, { headers: cab })).status, 401, rota);
    assert.equal((await fetch(p.url + '/ler', { method: 'POST', headers: cab, body: '{"id":"abcd","alvo":"fort"}' })).status, 401);
  }
  assert.equal((await p.pedir('/saude')).ok, true);
  assert.equal((await p.pedir('/saude')).pid, p.pid);
  fs.mkdirSync(x.em('leitor/falhas-apps'));
  fs.writeFileSync(x.em('leitor/falhas-apps/1766400000000-fort-semCaminho.xml'), '<x/>');
  assert.equal(await (await p.cru('/evidencia?tipo=xml&id=1766400000000-fort-semCaminho')).text(), '<x/>');
  assert.equal((await p.cru('/evidencia?id=1766400000000-fort-semCaminho')).status, 404, 'sem foto guardada');
  for (const id of ['../token.txt', '..%2F..%2Fconfig', '1766400000000-fort-semCaminho%2F..%2F..%2Ftoken', '%2Fetc%2Fpasswd', '']) assert.equal((await p.cru('/evidencia?id=' + id)).status, 400, id);
  assert.equal((await p.cru('/ler', { method: 'POST', body: '{quebrado' })).status, 400);
  assert.equal((await p.cru('/ler', { method: 'POST', body: '{"id":"abcd","alvo":"padaria"}' })).status, 400);
  assert.equal((await p.cru('/naoexiste')).status, 404);
}));

test('leitor: o mesmo pedido duas vezes, e dois pedidos do mesmo app, dão uma leitura só', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('segura-pagina-0-1'), '');
  const p = await x.ligar();
  assert.equal((await p.pedir('/ler', { id: 'pedido-1', alvo: 'fort' })).situacao, 'aberto');
  assert.equal((await p.pedir('/ler', { id: 'pedido-1', alvo: 'fort' })).repetido, true);
  await p.pedir('/ler', { id: 'pedido-2', alvo: 'fort' });
  assert.deepEqual((await p.pedir('/fila')).pedidos.map((q) => q.id), ['pedido-1', 'pedido-2']);
  await x.viu('parado pagina-0-1');
  fs.rmSync(x.em('segura-pagina-0-1'));
  const rs = await p.resultados((r) => tipos(r, 'lote').length);
  assert.equal(tipos(rs, 'mercado').length, 1);
  assert.deepEqual(tipos(rs, 'lote')[0].pedidos, ['pedido-1', 'pedido-2']);
  assert.equal((await p.pedir('/ler', { id: 'pedido-1', alvo: 'fort' })).situacao, 'feito');
  await dormir(150);
  assert.equal(x.celular().filter((l) => l === 'abriu fort').length, 1);
  const m = tipos(rs, 'mercado')[0];
  assert.equal(m.r.produtos.length, 3 + 9);
  assert.deepEqual([m.medida.situacao, m.medida.encartes.lidos, m.medida.encartes.paginas.lidas], ['completa', 3, 9]);
  assert.deepEqual((await p.pedir('/fila')).pedidos, []);
}));

for (const [onde, passo, reabertos] of [['na página', 'pagina-1-1', ['0', '1', '1', '2']], ['entre encartes', 'pagina-2-0', ['0', '1', '2', '2']], ['na lista', 'clube', ['0', '1', '2']]]) {
  test(`leitor: cai ${onde} e continua dali, sem repetir lista, encarte nem página`, () => comLeitor(async (x) => {
    fs.writeFileSync(x.em('morre-' + passo), '');
    const a = await x.ligar();
    await a.pedir('/ler', { id: 'pedido-1', alvo: 'fort' });
    await a.morreu();
    const ajustes = JSON.parse(fs.readFileSync(x.em('ajustes.json'), 'utf8'));
    assert.equal(ajustes.screen_brightness, '1', 'a queda deixou a tela escura');
    const antes = x.celular().filter((l) => l === 'tela promocoes').length;
    const b = await x.ligar();
    const rs = await b.resultados((r) => tipos(r, 'lote').length);
    assert.equal(tipos(rs, 'mercado').length, 1);
    assert.deepEqual(tipos(rs, 'lote').map((l) => l.pedidos), [['pedido-1']]);
    const m = tipos(rs, 'mercado')[0];
    assert.deepEqual([m.medida.situacao, m.medida.promocoes.lidas, m.medida.encartes.vistos, m.medida.encartes.paginas.lidas, m.medida.tentativa], ['completa', 3, 3, 9, 1]);
    assert.equal(new Set(m.r.produtos.map((q) => q.produto)).size, 12);
    const log = x.celular();
    semRepetir(log.filter((l) => l.startsWith('ia ')));
    assert.equal(log.filter((l) => l.startsWith('ia ')).length, 9);
    assert.deepEqual(log.filter((l) => l.startsWith('encarte ')).map((l) => l.slice(8)), reabertos);
    // depois da volta, a lista de promoções só é vista de passagem (para achar o Clube), não rolada de novo
    assert.ok(log.filter((l) => l === 'tela promocoes').length - antes <= 3, 'não releu a lista');
    assert.deepEqual(JSON.parse(fs.readFileSync(x.em('ajustes.json'), 'utf8')), { screen_off_timeout: '30000', screen_brightness: '77', screen_brightness_mode: '1' });
    assert.equal(fs.existsSync(x.em('leitor/tela.trava')), false);
    assert.equal(fs.existsSync(x.em('leitor/ponto-fort.json')), false);
  }));
}

test('leitor: cai num item da lista e continua nele, sem procurar de novo os anteriores', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('morre-mercadoLivre-Arroz'), '');
  const a = await x.ligar();
  await a.pedir('/lista', { hash: 'h1', itens: CASA });
  await a.pedir('/ler', { id: 'pedido-1', alvo: 'lojas' });
  await a.morreu();
  const b = await x.ligar();
  const rs = await b.resultados((r) => tipos(r, 'lote').length);
  await dormir(250);
  const procurados = x.celular().filter((l) => l.startsWith('procurou '));
  assert.equal(procurados.filter((l) => /Leite/.test(l)).length, 3);
  assert.equal(procurados.filter((l) => l === 'procurou amazon Arroz').length, 2, 'só o item em curso é refeito');
  semRepetir(procurados.filter((l) => !/Arroz/.test(l)));
  assert.deepEqual(tipos(rs, 'item').map((i) => i.itemChave), ['leite', 'arroz']);
  assert.equal(tipos(rs, 'promocoes').length, 0, 'as lojas não leem página de promoção');
  const lote = tipos(rs, 'lote')[0];
  assert.deepEqual([lote.pedidos, lote.volta.procurados, lote.rs.length], [['pedido-1'], 2, 2]);
  const e = await b.pedir('/estado');
  for (const loja of ['amazon', 'mercadoLivre', 'shopee']) assert.deepEqual([e.leituras[loja].ultima.situacao, e.leituras[loja].ultima.itens.procurados, e.leituras[loja].repetir], ['completa', 2, null], loja);
  assert.equal(tipos(await b.resultados(() => true), 'lote').length, 1);
}));

test('leitor: caiu depois de entregar e antes de gravar o estado: não lê nem entrega de novo', () => comLeitor(async (x) => {
  const a = await x.ligar();
  await a.pedir('/lista', { hash: 'h1', itens: CASA.slice(0, 1) });
  const vazio = fs.readFileSync(x.em('leitor/estado.json'));
  await a.pedir('/ler', { id: 'pedido-1', item: CASA[0] });
  await a.pedir('/ler', { id: 'pedido-2', alvo: 'fort' });
  await a.resultados((r) => tipos(r, 'lote').length);
  await a.matar();
  // o disco como estaria se a queda viesse logo depois da entrega: estado antigo, com a leitura ainda aberta
  const velho = JSON.parse(vazio);
  velho.leituras.fort = { ultima: { app: 'fort', tipo: 'mercado', pedido: 'dono', tentativa: 1, inicio: Date.now(), fim: null, situacao: 'lendo' }, ultimaBoa: null, historico: [], repetir: null };
  fs.writeFileSync(x.em('leitor/estado.json'), JSON.stringify(velho));
  fs.writeFileSync(x.em('leitor/fila.json'), JSON.stringify({ abertos: [{ id: 'pedido-2', em: Date.now() - 60000, dono: true, alvo: 'fort' }], feitos: [] }));
  // e uma linha cortada no fim do registro
  const reg = fs.readdirSync(x.em('leitor/resultados')).find((f) => f.endsWith('.jsonl'));
  fs.appendFileSync(x.em('leitor/resultados/' + reg), '{"n":99,"em":17');
  const b = await x.ligar();
  await dormir(300);
  const rs = await b.resultados(() => true);
  assert.deepEqual(rs.map((r) => [r.n, r.tipo]), [[1, 'item'], [2, 'mercado'], [3, 'lote']]);
  assert.equal(x.celular().filter((l) => l === 'abriu fort').length, 1);
  const e = await b.pedir('/estado');
  assert.equal(e.leituras.fort.ultima.situacao, 'completa');
  assert.equal(e.apps.fort.n, 12);
  assert.deepEqual((await b.pedir('/fila')).pedidos, []);
}));

test('leitor: com a IA fora a leitura termina, as fotos ficam e as ofertas saem uma vez quando ela volta', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('ia-fora'), '');
  const a = await x.ligar();
  await a.pedir('/ler', { id: 'pedido-1', alvo: 'fort' });
  let rs = await a.resultados((r) => tipos(r, 'lote').length);
  assert.deepEqual([tipos(rs, 'mercado')[0].r.produtos.length, tipos(rs, 'mercado')[0].medida.parou], [3, 'iaLimite']);
  let e = await a.pedir('/estado');
  assert.equal(e.fotos.fotos, 9);
  assert.equal(e.apps.fort.motivo.length > 0, true);
  await a.matar(); // nem a queda perde as fotos
  fs.rmSync(x.em('ia-fora'));
  const fila = x.em('leitor/fila-fotos.json'), f = JSON.parse(fs.readFileSync(fila, 'utf8'));
  fs.writeFileSync(fila, JSON.stringify({ ...f, esperaIa: 0 })); // passou a espera do limite
  const b = await x.ligar();
  rs = await b.resultados((r) => tipos(r, 'fotos').length);
  await dormir(250);
  rs = await b.resultados(() => true);
  assert.deepEqual(rs.map((r) => r.tipo), ['mercado', 'lote', 'fotos']);
  assert.equal(rs[2].produtos.length, 9);
  assert.equal(x.celular().filter((l) => l === 'abriu fort').length, 1, 'sem abrir o app de novo');
  e = await b.pedir('/estado');
  assert.deepEqual([e.fotos.fotos, e.leituras.fort.ultima.situacao], [0, 'completa']);
}));

test('leitor: cancelar para a leitura na tela seguinte, conta como cancelada e não tenta de novo', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('segura-pagina-1-0'), '');
  const p = await x.ligar();
  await p.pedir('/lista', { hash: 'h1', itens: CASA });
  await p.pedir('/ler', { id: 'pedido-1', alvo: 'fort' });
  await x.viu('parado pagina-1-0');
  await p.pedir('/ler', { id: 'pedido-2', item: CASA[0] });
  assert.deepEqual(await p.pedir('/cancelar', { id: 'pedido-2' }), { ok: true, parados: 1 });
  assert.deepEqual(await p.pedir('/cancelar', { alvo: 'fort' }), { ok: true, parados: 1 });
  assert.equal((await p.pedir('/cancelar', { id: 'nao-existe' })).ok, false);
  fs.rmSync(x.em('segura-pagina-1-0'));
  const rs = await p.resultados((r) => tipos(r, 'lote').length);
  assert.deepEqual(tipos(rs, 'pedido').map((q) => [q.pedidos, q.ok]), [[['pedido-2'], false]]);
  const m = tipos(rs, 'mercado')[0];
  assert.deepEqual([m.medida.parou, m.medida.situacao, m.r.produtos.length >= 3], ['cancelado', 'parcial', true]);
  await dormir(250);
  const e = await p.pedir('/estado');
  assert.equal(e.leituras.fort.repetir, null);
  assert.equal(x.celular().filter((l) => l.startsWith('procurou')).length, 0);
}));

test('leitor: "reiniciar quando puder" espera a página, devolve a tela e o processo novo continua dali', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('segura-pagina-1-1'), '');
  const a = await x.ligar();
  await a.pedir('/ler', { id: 'pedido-1', alvo: 'fort' });
  await x.viu('parado pagina-1-1');
  const r = await a.pedir('/reiniciar-quando-puder', { motivo: 'versão nova' });
  assert.equal(r.agora, false);
  assert.match(r.lendo, /Fort/);
  assert.equal((await a.pedir('/saude')).saindo.motivo, 'versão nova');
  await a.pedir('/ler', { id: 'pedido-2', item: CASA[0] }); // pedido que chega na saída fica para o processo novo
  await dormir(100);
  assert.equal(a.vivo(), true, 'não sai no meio da página');
  fs.rmSync(x.em('segura-pagina-1-1'));
  assert.equal(await a.morreu(), 0);
  assert.equal(fs.existsSync(x.em('leitor/tela.trava')), false);
  assert.equal(JSON.parse(fs.readFileSync(x.em('ajustes.json'), 'utf8')).screen_brightness, '77');
  assert.equal(x.celular().at(-1), 'apagou');
  const b = await x.ligar();
  const rs = await b.resultados((q) => tipos(q, 'lote').length && tipos(q, 'item').length);
  assert.deepEqual([tipos(rs, 'mercado').length, tipos(rs, 'item').length, tipos(rs, 'mercado')[0].medida.situacao], [1, 1, 'completa']);
  semRepetir(x.celular().filter((l) => l.startsWith('ia ')));
  // parado, sai na hora
  assert.equal((await b.pedir('/reiniciar-quando-puder', {})).agora, true);
  assert.equal(await b.morreu(), 0);
}));

test('leitor: SIGTERM no meio devolve brilho e tempo de tela e solta a trava, sem marcar a leitura como feita', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('segura-pagina-0-2'), '');
  const a = await x.ligar();
  await a.pedir('/ler', { id: 'pedido-1', alvo: 'fort' });
  await x.viu('parado pagina-0-2');
  a.sinal('SIGTERM');
  assert.equal(await a.morreu(), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(x.em('ajustes.json'), 'utf8')), { screen_off_timeout: '30000', screen_brightness: '77', screen_brightness_mode: '1' });
  assert.equal(fs.existsSync(x.em('leitor/tela.trava')), false);
  assert.equal(fs.readdirSync(x.em('leitor/resultados')).some((f) => f.endsWith('.jsonl')), false);
  fs.rmSync(x.em('segura-pagina-0-2'));
  const rs = await (await x.ligar()).resultados((q) => tipos(q, 'lote').length);
  assert.equal(tipos(rs, 'mercado')[0].medida.encartes.paginas.lidas, 9);
  semRepetir(x.celular().filter((l) => l.startsWith('ia ')));
}));

test('leitor: sem progresso com leitura aberta, o processo encerra sozinho e o seguinte termina', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('opcoes.json'), '{"semProgresso":400,"vigia":50}');
  fs.writeFileSync(x.em('segura-pagina-1-2'), '');
  const a = await x.ligar();
  await dormir(600);
  assert.equal(a.vivo(), true, 'parado sem leitura não é travamento');
  await a.pedir('/ler', { id: 'pedido-1', alvo: 'fort' });
  assert.equal(await a.morreu(), 1);
  assert.match(fs.readFileSync(x.em('leitor.log'), 'utf8'), /sem progresso em mercado:fort/);
  fs.rmSync(x.em('segura-pagina-1-2'));
  const rs = await (await x.ligar()).resultados((q) => tipos(q, 'lote').length);
  assert.deepEqual(tipos(rs, 'mercado').map((m) => m.medida.situacao), ['completa']);
  semRepetir(x.celular().filter((l) => l.startsWith('ia ')));
}));

test('leitor: só um por porta; o segundo sai sem mexer em nada. Espera longa acorda com o resultado', () => comLeitor(async (x) => {
  const a = await x.ligar();
  const estado = fs.readFileSync(x.em('leitor/estado.json'), 'utf8');
  await assert.rejects(x.ligar({ porta: a.porta }), /EADDRINUSE/);
  assert.equal(fs.readFileSync(x.em('leitor/estado.json'), 'utf8'), estado);
  const t = Date.now(), espera = a.pedir('/resultados?desde=0&espera=20000');
  await a.pedir('/ler', { id: 'pedido-1', avulso: { acao: 'pedidos', loja: 'shopee' } });
  const r = await espera;
  assert.ok(Date.now() - t < 5000);
  assert.deepEqual(r.resultados.map((e) => [e.tipo, e.pedidos, e.resultado.itens[0].situacao]), [['avulso', ['pedido-1'], 'a caminho']]);
  const v = await a.pedir('/resultados?desde=1&versao=0');
  assert.equal(v.estado.n, 1);
  assert.equal((await a.pedir('/resultados?desde=1&versao=' + v.versao)).estado, undefined, 'estado só quando muda');
  assert.equal((await a.pedir('/horarios', { grupo: 'mercados', texto: '6, 13' })).ok, true);
  assert.deepEqual((await a.pedir('/horarios')).mercados, ['06:00', '13:00']);
}));

test('leitor: a árvore de arquivos é pequena e é toda carregada ao ligar', () => {
  const vistos = new Set();
  const andar = (arq) => {
    if (vistos.has(arq)) return;
    vistos.add(arq);
    for (const m of fs.readFileSync(arq, 'utf8').matchAll(/require\('(\.[^']+)'\)/g)) andar(require.resolve(path.resolve(path.dirname(arq), m[1])));
  };
  andar(path.join(__dirname, 'leitor.js'));
  assert.deepEqual([...vistos].map((f) => path.relative(__dirname, f)).sort(), ['ciclo-lojas.js', 'gravacao-atomica.js', 'hora-sp.js', 'leitor-motor.js', 'leitor-resultados.js', 'leitor.js', 'leitura-apps.js', 'ler-imagem.js',
    'marketplaces/app-wiipo.js', 'marketplaces/apps-celular.js', 'marketplaces/apps-leitores.js', 'marketplaces/falhas-apps.js', 'marketplaces/fotos-encarte.js', 'marketplaces/mesma-oferta.js', 'marketplaces/trecho-jornal.js', 'medida-preco.js', 'tela-trava.js']);
  for (const f of vistos) for (const linha of fs.readFileSync(f, 'utf8').split('\n')) if (/require\('\./.test(linha)) assert.match(linha, /^(const|let) /, path.basename(f) + ': carregado só depois de ligado: ' + linha.trim());
});
