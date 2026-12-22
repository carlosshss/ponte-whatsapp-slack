'use strict';
// A passagem do que era da Ponte para o leitor separado: cópia única, sem apagar o original.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { comLeitor, dormir, longe } = require('./apoio-leitor');
const { criarAppsCasa } = require('./apps-casa');

const H = 3600000;
function daPonte(x) {
  const t = Date.now(), horarios = { mercados: longe(), lojas: longe() };
  const leitura = { app: 'fort', tipo: 'mercado', pedido: 'horario', tentativa: 1, inicio: t - 5 * H, fim: t - 5 * H + 60000, situacao: 'completa', parou: 'terminou' };
  const estado = { segredo: 'nada disto vai', appsLojas: { horarios, feitos: { mercados: '2026-12-21 18:00', lojas: '2026-12-21 20:00' }, apps: { fort: { em: t - 5 * H, ultimoSucesso: t - 5 * H, n: 502 } },
    leituras: { fort: { ultima: leitura, ultimaBoa: leitura, historico: [leitura], repetir: null } }, cicloLojas: { amazon: { id: 'c1', inicio: t - 9 * H, fim: t - 8 * H, itens: { leite: 'ok' }, promocoes: 'ok' } },
    itensParciais: {}, paginasLidas: { fort: { abc: t - H } }, historico: { 'leite|ml': [] }, avisados: { x: 1 } } };
  fs.writeFileSync(x.em('estado.json'), JSON.stringify(estado));
  fs.mkdirSync(x.em('encartes'));
  const foto = (n) => { const arq = x.em(`encartes/app-fort-${n}.png`); fs.writeFileSync(arq, 'foto ' + n); return { arq, loja: 'fort', digest: 'd' + n, em: t - H, bytes: 6, capa: 'c', pagina: n, tentativas: 0, proxima: 0, motivo: null }; };
  fs.writeFileSync(x.em('encartes/fila-fotos.json'), JSON.stringify({ fotos: [foto(1), foto(2), { ...foto(3), arq: x.em('encartes/sumiu.png') }], esperaIa: t + H, paginas: { fort: { d9: { em: t - H, capa: 'c', itens: [{ produto: 'Sabão 1kg', preco: 9 }] } } }, capas: {} }));
  return estado;
}
const original = (x) => ['estado.json', 'encartes/fila-fotos.json', 'encartes/app-fort-1.png', 'encartes/app-fort-2.png'].map((f) => fs.readFileSync(x.em(f), 'utf8'));

test('migração: horários, leituras, ciclos, páginas e fotos passam uma vez; rodar de novo não duplica nem apaga o original', () => comLeitor(async (x) => {
  const estado = daPonte(x), antes = original(x);
  const a = await x.ligar();
  const conferir = async (p) => {
    const e = await p.pedir('/estado'), disco = JSON.parse(fs.readFileSync(x.em('leitor/estado.json'), 'utf8')), fila = JSON.parse(fs.readFileSync(x.em('leitor/fila-fotos.json'), 'utf8'));
    assert.deepEqual([e.horarios, e.feitos, e.apps.fort.n, e.leituras.fort.ultima.situacao], [estado.appsLojas.horarios, estado.appsLojas.feitos, 502, 'completa']);
    assert.equal(disco.cicloLojas.amazon.id, 'c1');
    assert.equal(Object.keys(disco.paginasLidas.fort).join(), 'abc');
    assert.deepEqual(fila.fotos.map((f) => path.relative(x.base, f.arq)), ['leitor/fotos/app-fort-1.png', 'leitor/fotos/app-fort-2.png']);
    assert.equal(fs.readFileSync(fila.fotos[0].arq, 'utf8'), 'foto 1');
    assert.equal(fila.paginas.fort.d9.itens.length, 1);
    assert.equal(JSON.stringify(disco).includes('nada disto vai'), false);
    assert.equal('avisados' in disco || 'historico' in disco, false, 'decisão fica na Ponte');
  };
  await conferir(a);
  assert.deepEqual(original(x), antes);
  await a.matar();
  const marca = JSON.parse(fs.readFileSync(x.em('leitor/estado.json'), 'utf8')).migrado;
  const b = await x.ligar();
  await conferir(b);
  assert.equal(JSON.parse(fs.readFileSync(x.em('leitor/estado.json'), 'utf8')).migrado, marca, 'a segunda vez não copia');
  // caiu no meio da cópia: a marca não foi gravada e ela recomeça do início sem duplicar
  await b.matar();
  const { migrado, ...meio } = JSON.parse(fs.readFileSync(x.em('leitor/estado.json'), 'utf8'));
  fs.writeFileSync(x.em('leitor/estado.json'), JSON.stringify(meio));
  await conferir(await x.ligar());
  assert.deepEqual(original(x), antes);
  assert.equal(x.celular().filter((l) => l.startsWith('abriu')).length, 0, 'migrar não dispara leitura');
}));

test('migração: estado da Ponte ilegível impede o leitor de ligar do zero', () => comLeitor(async (x) => {
  fs.writeFileSync(x.em('estado.json'), '{"appsLojas":{"hor');
  await assert.rejects(x.ligar(), /JSON/);
  assert.equal(fs.readFileSync(x.em('estado.json'), 'utf8'), '{"appsLojas":{"hor');
}));

test('chave desligada por um tempo: ao religar, o leitor pega de novo o que a Ponte leu e não refaz o horário', () => comLeitor(async (x) => {
  const estado = daPonte(x);
  await (await x.ligar()).matar();
  await dormir(20);
  // a Ponte volta a ler sozinha: marca que esteve no comando, muda o horário e lê o Fort
  estado.appsLojas.leitor = { serie: 's', n: 7 };
  const casa = criarAppsCasa({ estado, apps: { lerMercado: async (loja) => ({ loja, produtos: [{ loja, produto: 'Café 500g', preco: 9 }], codigo: null, motivo: null }) }, ofertas: { registrarDoApp() {} } });
  casa.tique();
  await casa.atualizar('fort').fim;
  assert.ok(estado.appsLojas.leitor.desligadoEm > 0);
  assert.equal(estado.appsLojas.leitor.n, 7, 'o número do último aplicado não se perde');
  estado.appsLojas.feitos.mercados = '2026-12-22 07:00';
  fs.writeFileSync(x.em('estado.json'), JSON.stringify(estado));
  const e = await (await x.ligar()).pedir('/estado');
  assert.deepEqual([e.apps.fort.n, e.feitos.mercados], [1, '2026-12-22 07:00']);
}));
test('sem leitor separado na história, a Ponte não grava nada sobre ele', () => {
  const estado = {};
  criarAppsCasa({ estado, apps: {}, ofertas: { registrarDoApp() {} }, agora: () => Date.UTC(2026, 11, 22, 5) }).tique();
  assert.equal('leitor' in estado.appsLojas, false);
});
