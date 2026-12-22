'use strict';
// Foto de encarte que a IA não conseguiu ler não se perde: espera na fila, sobrevive a reinício e é lida sem abrir o app.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarFotosEncarte } = require('./marketplaces/fotos-encarte');
const { criarAppsCasa } = require('./apps-casa');
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');
const { lerImagemParaApps } = require('./ofertas');

const MIN = 60000, HORA = 60 * MIN, DIA = 24 * HORA, T0 = Date.UTC(2026, 11, 22, 15);
const limite = (voltaEm) => Object.assign(new Error('imagem não lida'), { codigo: 'iaLimite', voltaEm });
const comTmp = (fn) => async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-fotos-'));
  try { await fn(tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};
function montar(tmp, extra = {}) {
  const c = { t: T0, lidas: [], ia: async () => [{ produto: 'Café 500g', preco: 10 }], logs: [] };
  c.nova = () => criarFotosEncarte({ arquivo: path.join(tmp, 'fila.json'), agora: () => c.t, log: (m) => c.logs.push(m), lerImagem: async (arq, loja, o) => { c.lidas.push(path.basename(arq)); return c.ia(arq, loja, o); }, ...extra });
  c.foto = (fila, nome, loja = 'fort', bytes = 10) => { const arq = path.join(tmp, nome + '.png'); fs.writeFileSync(arq, Buffer.alloc(bytes, 1)); return fila.guardar({ loja, arq, digest: 'd-' + nome }); };
  c.tem = (nome) => fs.existsSync(path.join(tmp, nome + '.png'));
  return c;
}

test('IA no limite: para na primeira, guarda todas e só volta depois da hora que a IA disse', comTmp(async (tmp) => {
  const c = montar(tmp), fila = c.nova();
  for (const n of ['a', 'b', 'c']) c.foto(fila, n);
  c.ia = async () => { throw limite(c.t + 2 * HORA); };
  assert.deepEqual(await fila.ler('fort'), []);
  assert.deepEqual(c.lidas, ['a.png'], 'não bate na IA uma vez por foto');
  assert.equal(fila.pendentes('fort'), 3);
  assert.ok(['a', 'b', 'c'].every(c.tem));
  c.t += HORA;
  assert.deepEqual(fila.lojasParaLer(), []);
  await fila.ler('fort');
  assert.equal(c.lidas.length, 1, 'antes da hora nem tenta');
  c.t += HORA + 1;
  // reinício: a fila vem do disco
  const outra = c.nova();
  assert.deepEqual(outra.lojasParaLer(), ['fort']);
  c.ia = async () => [];
  const lidas = await outra.ler('fort');
  assert.deepEqual(lidas.map((f) => [f.digest, f.itens]), [['d-a', []], ['d-b', []], ['d-c', []]], '0 itens é leitura que valeu');
  assert.ok(!['a', 'b', 'c'].some(c.tem), 'lida, a foto sai do disco');
  outra.confirmar(lidas);
  assert.equal(c.nova().resumo().fotos, 0);
}));
test('cair entre a leitura e o registro das ofertas não gasta a IA de novo', comTmp(async (tmp) => {
  const c = montar(tmp), fila = c.nova();
  c.foto(fila, 'a');
  await fila.ler('fort');
  const outra = c.nova();
  assert.equal(outra.pendente('fort', 'd-a'), true, 'não será fotografada de novo');
  assert.deepEqual((await outra.ler('fort'))[0].itens, [{ produto: 'Café 500g', preco: 10 }]);
  assert.equal(c.lidas.length, 1);
}));
test('uma foto que falha não trava as outras e volta depois; IA fora três vezes seguidas dá uma pausa', comTmp(async (tmp) => {
  const c = montar(tmp), fila = c.nova();
  for (const n of ['a', 'b', 'c', 'd', 'e']) c.foto(fila, n);
  c.ia = async (arq) => { if (/a\.png/.test(arq)) throw new Error('x'); return []; };
  assert.equal((await fila.ler('fort')).length, 4);
  c.t += 31 * MIN;
  assert.deepEqual(fila.lojasParaLer(), ['fort']);
  const g = montar(fs.mkdtempSync(path.join(tmp, 'g-'))), f2 = g.nova();
  for (const n of ['a', 'b', 'c', 'd', 'e']) g.foto(f2, n);
  g.ia = async () => { throw new Error('fora'); };
  await f2.ler('fort');
  assert.equal(g.lidas.length, 3);
  assert.equal(f2.pendentes('fort'), 5);
}));
test('nas últimas chances vale o OCR do celular, e depois de 8 tentativas a foto só espera vencer', comTmp(async (tmp) => {
  const c = montar(tmp), fila = c.nova(), modos = [];
  c.foto(fila, 'a');
  c.ia = async (a, l, o) => { modos.push(o.soIa); throw new Error('fora'); };
  for (let i = 0; i < 20; i++) { await fila.ler('fort'); c.t += 7 * HORA; }
  assert.equal(modos.length, 8);
  assert.deepEqual(modos.slice(4, 6), [true, false]);
}));
test('foto vencida e teto de espaço: apaga e avisa no log', comTmp(async (tmp) => {
  const c = montar(tmp, { limites: { maxFotos: 3, maxBytes: 100 } }), fila = c.nova();
  for (const n of ['a', 'b', 'c', 'd']) c.foto(fila, n);
  assert.deepEqual([c.tem('a'), fila.pendentes()], [false, 3]);
  c.foto(fila, 'e', 'fort', 90);
  assert.deepEqual([fila.pendentes(), c.tem('d'), c.tem('e')], [2, true, true], '10 + 90 bytes cabem');
  assert.ok(c.logs.some((m) => /espaço cheio, 1 das mais antigas/.test(m)));
  c.t += 7 * DIA;
  fila.limpar();
  assert.deepEqual([fila.pendentes(), c.tem('e')], [0, false]);
  assert.ok(c.logs.some((m) => /2 venceram/.test(m)));
}));

test('"IA no limite" e "IA fora" são coisas diferentes, e com soIa o OCR não entra no lugar', comTmp(async (tmp) => {
  fs.mkdirSync(path.join(tmp, 'ia')); fs.writeFileSync(path.join(tmp, 'ia', 'token.txt'), 'tk');
  const antes = global.fetch, codigo = async (status, corpo) => {
    global.fetch = async () => ({ ok: false, status, text: async () => JSON.stringify(corpo) });
    return lerImagemParaApps(tmp, path.join(tmp, 'p.png'), { soIa: true }).then(() => assert.fail(), (e) => [e.codigo, e.voltaEm]);
  };
  try {
    assert.deepEqual(await codigo(429, { erro: 'x', limiteUso: true, voltaEm: 123 }), ['iaLimite', 123]);
    assert.deepEqual(await codigo(500, { erro: "You've hit your 5-hour limit" }), ['iaLimite', null]);
    assert.deepEqual(await codigo(503, { erro: 'Claude não instalado' }), ['iaFora', null]);
  } finally { global.fetch = antes; }
}));

/** Brasil com Jornal de `paginas` fotos (rolagem vertical), sem indicador. */
function brasil(paginas) {
  const pkg = LOJAS_APP.brasilAtacadista.pacote;
  let jornal = false, pagina = 0;
  const no = (desc, b, clicavel = false) => `<node text="" content-desc="${desc}" package="${pkg}" clickable="${clicavel}" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
  const rodar = async (args) => {
    const c = args.join(' ');
    if (/monkey/.test(c)) { jornal = false; pagina = 0; }
    if (/get system screen_brightness_mode/.test(c)) return '1\n';
    if (/input tap/.test(c) && /input tap 5\d\d/.test(c)) jornal = true;
    if (/input swipe/.test(c) && jornal) pagina = Math.min(pagina + 1, paginas - 1);
    if (/uiautomator dump/.test(c)) return `<hierarchy>${jornal ? no('Jornal de ofertas', [45, 113, 578, 206]) : no('Guia 1 de 1', [0, 100, 300, 200], true) + no('Arroz 1kg&#10;R$ 9,99&#10;R$ 7,99', [0, 600, 500, 900])}${no('Jornal', [526, 1998, 618, 2167], true)}</hierarchy>`;
    return '';
  };
  return { rodar, capturarPng: async () => Buffer.from('jornal-' + pagina) };
}
test('de ponta a ponta: IA no limite deixa o app "em parte"; quando ela volta, as páginas são lidas sem abrir o app', comTmp(async (tmp) => {
  const c = montar(tmp), estado = {}, registradas = [];
  let comandos = 0;
  const ligar = () => {
    const fotos = c.nova(), b = brasil(4);
    const apps = criarAppsCelular({ rodar: async (a) => { comandos++; return b.rodar(a); }, capturarPng: b.capturarPng, esperar: async () => {}, agora: () => c.t, pastaCapturas: tmp, fotos,
      paginasLidas: ((estado.appsLojas = estado.appsLojas || {}).paginasLidas = estado.appsLojas.paginasLidas || {}) });
    return criarAppsCasa({ estado, apps, fotos, agora: () => c.t, ofertas: { registrarDoApp: (l, p) => registradas.push(...p.map((x) => x.produto)) } });
  };
  c.ia = async () => { throw limite(null); };
  let casa = ligar();
  await casa.atualizar('brasilAtacadista').fim;
  const app = () => casa.painel().apps.find((a) => a.id === 'brasilAtacadista');
  assert.equal(app().status, 'parcial');
  assert.deepEqual(app().medicao.encartes.paginas, { vistas: 4, lidas: 0, total: null, novas: 4, esperandoIa: 4 });
  assert.match(app().leitura.frase, /as fotos dos encartes esperam a IA voltar/);
  assert.equal(c.lidas.length, 1);
  // nova leitura com a IA ainda fora: as mesmas páginas não viram outras fotos
  c.t += 5 * MIN;
  await casa.atualizar('brasilAtacadista').fim;
  assert.equal(fs.readdirSync(tmp).filter((f) => /\.png$/.test(f)).length, 4);
  assert.deepEqual([app().medicao.encartes.paginas.novas, app().medicao.encartes.paginas.esperandoIa], [0, 4]);
  // reinício e IA de volta
  c.t += 40 * MIN;
  c.ia = async (arq) => [{ produto: 'Oferta da página ' + path.basename(arq).split('-').pop(), preco: 5 }];
  casa = ligar();
  comandos = 0; registradas.length = 0;
  assert.equal(await casa.lerFotosPendentes(), 4);
  assert.equal(comandos, 0, 'não encostou no celular');
  assert.equal(registradas.length, 4);
  assert.equal(app().status, 'atualizado');
  assert.deepEqual([app().medicao.encartes.paginas.lidas, app().medicao.parou], [4, 'terminou']);
  assert.equal(Object.keys(estado.appsLojas.paginasLidas.brasilAtacadista).length, 4);
  assert.equal(await casa.lerFotosPendentes(), 0);
  assert.equal(c.lidas.length, 5, 'nenhuma foto lida duas vezes');
}));
