'use strict';
/**
 * O leitor de verdade com celular, lojas e IA de mentira, para os testes rodarem como processo separado.
 * Uso: node apoio-leitor-falso.js <pasta>. Tudo o que "acontece" no celular vira uma linha em <pasta>/celular.log.
 * Arquivos na pasta mandam no teste: ia-fora (a IA não responde), segura-<passo> (para ali até o arquivo sumir),
 * morre-<passo> (o processo morre ali, uma vez), opcoes.json (limites). Passos: folhas, folha-<mês>, promocoes, clube, pagina-<encarte>-<página>, <loja>-<item>.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { criarLeitor } = require('./leitor');
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');
const { marcaDe } = require('./marketplaces/app-wiipo');

const base = process.argv[2], em = (f) => path.join(base, f), PAGINAS = [4, 3, 2];
const anotar = (t) => fs.appendFileSync(em('celular.log'), process.pid + ' ' + t + '\n');
async function passo(nome) {
  if (fs.existsSync(em('morre-' + nome))) { fs.rmSync(em('morre-' + nome)); anotar('morreu ' + nome); process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}); }
  if (fs.existsSync(em('segura-' + nome))) { anotar('parado ' + nome); while (fs.existsSync(em('segura-' + nome))) await new Promise((r) => setTimeout(r, 10)); }
}
function png(corpo) {
  const w = 8, h = 700, bloco = (nome, dados) => { const b = Buffer.alloc(12 + dados.length); b.writeUInt32BE(dados.length, 0); b.write(nome, 4, 'latin1'); dados.copy(b, 8); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8;
  const cru = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cru[y * (w + 1) + 1 + x] = y > 300 ? corpo + (x % 3) : 9;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(cru)), bloco('IEND', Buffer.alloc(0))]);
}
/** O app do Fort com as telas reais dos Folhetos: promoções, Clube e 3 encartes de 4, 3 e 2 páginas. */
function fort() {
  const tela = (nome) => fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', nome + '.xml'), 'utf8');
  const TOPO = tela('fort-folhetos'), ROLADA = tela('fort-folhetos-2'), PAGINA = tela('fort-folheto-pagina');
  const no = (desc, b, clicavel = true) => `<node text="" content-desc="${desc}" package="${LOJAS_APP.fort.pacote}" clickable="${clicavel}" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
  const oferta = (nome, de, por, y) => no(`Clube +&#10;R$ ${de}&#10;R$ ${por}&#10;${nome}`, [56, y, 523, y + 500]);
  const rodape = no('+99&#10;Promoções', [259, 2054, 481, 2214]) + no('Clube', [504, 2054, 641, 2214]);
  let onde = 'inicio', rolada = false, enc = 0, pag = 0;
  const ajustes = () => { try { return JSON.parse(fs.readFileSync(em('ajustes.json'), 'utf8')); } catch { return { screen_off_timeout: '30000', screen_brightness: '77', screen_brightness_mode: '1' }; } };
  const telas = {
    inicio: () => `<hierarchy>${rodape}</hierarchy>`,
    promo: () => `<hierarchy>${no('Promoções', [248, 124, 872, 189], false)}${oferta('Maçã Pink Lady', '9,98', '8,98', 590)}${oferta('Banana Prata Kg', '6,98', '4,98', 1100)}${rodape}</hierarchy>`,
    clube: () => `<hierarchy>${no('Clube Mais', [248, 124, 1024, 189], false)}${oferta('Café do Clube 500g', '19,98', '15,98', 1300)}${no('Folhetos&#10;Confira as nossas ofertas', [56, 924, 595, 1262])}</hierarchy>`,
    folhetos: () => (rolada ? ROLADA : TOPO),
    pagina: () => PAGINA.replace('1/4', `${pag + 1}/${PAGINAS[enc]}`),
  };
  const rodar = async (args) => {
    const c = args.join(' ');
    const pede = /settings get system (\w+)/.exec(c), poe = [...c.matchAll(/settings put system (\w+) (\d+)/g)];
    if (pede) return ajustes()[pede[1]] + '\n';
    if (poe.length) fs.writeFileSync(em('ajustes.json'), JSON.stringify({ ...ajustes(), ...Object.fromEntries(poe.map((m) => [m[1], m[2]])) }));
    if (/monkey/.test(c)) { anotar('abriu ' + (c.includes(LOJAS_APP.fort.pacote) ? 'fort' : 'outro')); if (!c.includes(LOJAS_APP.fort.pacote)) onde = 'outro'; else { onde = 'inicio'; rolada = false; } }
    if (/uiautomator dump/.test(c)) {
      if (onde === 'outro') return '<hierarchy><node text="" content-desc="" package="com.sec.android.app.launcher" bounds="[0,0][1080,2400]" /></hierarchy>';
      if (onde === 'promo') { anotar('tela promocoes'); await passo('promocoes'); }
      if (onde === 'clube') await passo('clube');
      return telas[onde]();
    }
    const sw = /input swipe 540 (\d+) 540 (\d+)/.exec(c), tap = /input tap (\d+) (\d+)/.exec(c);
    if (sw && onde === 'folhetos') rolada = +sw[2] < +sw[1];
    if (sw && onde === 'pagina') pag = Math.min(pag + 1, PAGINAS[enc] - 1);
    if (/keyevent BACK/.test(c) && onde === 'pagina') onde = 'folhetos';
    if (/keyevent SLEEP/.test(c)) anotar('apagou');
    if (tap) {
      const x = +tap[1], y = +tap[2];
      if (onde === 'inicio') onde = 'promo'; else if (onde === 'promo' && x > 500 && y > 2000) onde = 'clube'; else if (onde === 'clube') onde = 'folhetos';
      else if (onde === 'folhetos') { enc = y > (rolada ? 1500 : 1880) ? 2 : x < 540 ? 0 : 1; pag = 0; onde = 'pagina'; anotar('encarte ' + enc); }
    }
    return '';
  };
  // a foto de cada página traz o encarte e a página na cor: a IA de mentira diz qual foi
  return { rodar, capturarPng: async () => { await passo(`pagina-${enc}-${pag}`); return png(20 + enc * 40 + pag * 5); } };
}
const l = (() => { try { return JSON.parse(fs.readFileSync(em('opcoes.json'), 'utf8')); } catch { return {}; } })();
const leitor = criarLeitor({ base, porta: Number(process.env.PORTA || 0), limites: { tique: 100, ...l }, log: (t) => fs.appendFileSync(em('leitor.log'), t + '\n'),
  criarApps: (o) => {
    const c = fort();
    const apps = criarAppsCelular({ ...o, rodar: c.rodar, capturarPng: async () => { const p = await c.capturarPng(); return p; }, esperar: () => new Promise((r) => setImmediate(r)) });
    const loja = async (id, passoDe, produtos) => { o.aoUsar(); await passo(`${id}-${passoDe}`); if (o.parar()) return { loja: id, produtos: [], codigo: o.parar(), motivo: null }; anotar(`procurou ${id} ${passoDe}`); return { loja: id, produtos, codigo: null, motivo: null }; };
    // três folhas fictícias; a prova do caminho dentro do app é do teste-wiipo.js
    const lerFolhas = async ({ conhecidas, aoLer, parar }) => {
      const r = { codigo: null, motivo: null, leuLista: true, naLista: 3, lidas: 0, faltam: 0, falhas: [], dobradas: [] };
      anotar('lista das folhas'); o.aoUsar(); await passo('folhas');
      const faltam = ['12', '11', '10'].filter((m) => !conhecidas['mensal 2026-' + m]);
      for (const [i, m] of faltam.entries()) {
        await passo('folha-' + m);
        anotar('folha ' + m);
        const chave = 'mensal 2026-' + m, pagoEm = m === '12' ? '2027-01-07' : `2026-${Number(m) + 1}-05`;
        await aoLer({ chave, titulo: 'x', mudou: false, marca: marcaDe({ chave, liquidoCent: 90000, pagoEm }), folha: { tipo: 'mensal', competencia: '2026-' + m, pagoEm, liquido: 900, proventos: { 'HORAS NORMAIS': 1000 }, descontos: { 'I.N.S.S.': 100 } } });
        r.lidas++;
        if (i < faltam.length - 1 && (r.codigo = parar())) { r.faltam = faltam.length - 1 - i; break; }
      }
      return r;
    };
    return { ...apps, comTela: (fn) => fn(), lerFolhas,
      buscarNaLoja: (id, termo) => loja(id, termo, [{ loja: id, produto: termo + ' 1L Integral', preco: { amazon: 5, mercadoLivre: 6, shopee: 7 }[id], frete: 0 }]),
      pesquisar: async (id, termo) => { anotar(`pesquisou ${id} ${termo}`); return { loja: id, produtos: [{ nome: termo, preco: 990 }], motivo: null }; },
      pedidos: async (id) => { anotar(`pedidos ${id}`); return { loja: id, itens: [{ nome: 'Fralda', situacao: 'a caminho' }], motivo: null }; } };
  },
  lerImagem: async (arq) => {
    if (fs.existsSync(em('ia-fora'))) throw Object.assign(new Error('imagem não lida'), { codigo: 'iaLimite', voltaEm: 1 });
    const { digestDaPagina } = require('./marketplaces/apps-celular');
    const d = digestDaPagina(fs.readFileSync(arq), 300);
    const qual = [0, 1, 2].flatMap((e) => Array.from({ length: PAGINAS[e] }, (_, p) => [e, p])).find(([e, p]) => digestDaPagina(png(20 + e * 40 + p * 5), 300) === d);
    anotar('ia ' + qual.join('-'));
    return [{ produto: `Sabonete E${qual[0]}P${qual[1]} 80g`, preco: 3 + qual[0] + qual[1] / 10 }];
  } });
leitor.iniciar().then(({ porta }) => { console.log(porta); }).catch((e) => { console.error(e.code || e.message); process.exit(2); });
process.on('SIGTERM', () => leitor.sair(0));
