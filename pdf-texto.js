'use strict';
/**
 * Texto de um PDF simples (fatura), sem programa instalado e sem IA: abre os blocos comprimidos e junta o que é escrito,
 * linha por linha (mesma altura na página). Cada fonte tem a sua tabela "código → letra". PDF escaneado devolve ''.
 */
const zlib = require('zlib');
const ESC = { n: '\n', r: '\r', t: '\t', b: '', f: '' };
const u16 = (h) => (h.match(/.{4}/g) || []).map((x) => String.fromCharCode(parseInt(x, 16))).join('');

/** Alguns geradores declaram a janela errada ou cortam o fim: tenta normal e depois sem o cabeçalho. */
function abrir(d) {
  try { return zlib.inflateSync(d, { maxOutputLength: 20e6 }); } catch { /* tenta de outro jeito */ }
  try { return zlib.inflateRawSync(d.subarray(2), { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: 20e6 }); } catch { return Buffer.alloc(0); }
}

/** numero do objeto → { cab, dados } */
function objetos(buf) {
  const s = buf.toString('latin1'), o = new Map(), re = /(\d+)\s+\d+\s+obj\b/g;
  for (let m; (m = re.exec(s));) {
    const ini = re.lastIndex, st = s.indexOf('stream', ini), fimObj = s.indexOf('endobj', ini);
    if (fimObj < 0) break;
    if (st < 0 || st > fimObj) { o.set(m[1], { cab: s.slice(ini, fimObj), dados: '' }); re.lastIndex = fimObj; continue; }
    const cab = s.slice(ini, st); let a = st + 6; if (s[a] === '\r') a++; if (s[a] === '\n') a++;
    const tam = cab.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/); let f = tam ? a + Number(tam[1]) : s.indexOf('endstream', a);
    if (!/^\s*endstream/.test(s.slice(f, f + 14))) f = s.indexOf('endstream', a);
    if (f < 0) break;
    let d = buf.subarray(a, f);
    if (/FlateDecode/.test(cab)) d = abrir(d);
    o.set(m[1], { cab, dados: /\/Subtype\s*\/Image/.test(cab) ? '' : d.toString('latin1') }); re.lastIndex = f;
  }
  // PDF novo guarda objetos dentro de blocos (ObjStm)
  for (const { cab, dados } of [...o.values()].filter((x) => /\/ObjStm/.test(x.cab))) {
    const n = Number((cab.match(/\/N\s+(\d+)/) || [])[1]), p = Number((cab.match(/\/First\s+(\d+)/) || [])[1]); if (!n || !p) continue;
    const ns = dados.slice(0, p).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) { const k = String(ns[2 * i]); if (!o.has(k)) o.set(k, { cab: dados.slice(p + ns[2 * i + 1], i + 1 < n ? p + ns[2 * i + 3] : undefined), dados: '' }); }
  }
  return o;
}
function tabela(b) {
  const m = new Map(); let larg = 2;
  const cs = b.match(/begincodespacerange\s*<([0-9a-f]+)>/i); if (cs) larg = cs[1].length;
  for (const [, c] of b.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const [, k, v] of c.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) m.set(k.toLowerCase(), u16(v));
  for (const [, c] of b.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, a, z, v, l] of c.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]{4})>|\[([^\]]*)\])/gi)) {
      const ls = l ? [...l.matchAll(/<([0-9a-f]+)>/gi)].map((x) => u16(x[1])) : null;
      for (let i = parseInt(a, 16), n = 0; i <= parseInt(z, 16) && n < 2000; i++, n++) m.set(i.toString(16).padStart(a.length, '0'), ls ? ls[n] || '' : String.fromCharCode(parseInt(v, 16) + n));
    }
  }
  return { m, larg };
}
function textoPdf(buf) {
  if (!Buffer.isBuffer(buf) || !buf.subarray(0, 1024).includes('%PDF') || buf.length > 15e6) return '';
  const obs = objetos(buf), geral = new Map(), lidas = new Map();
  const juntar = (cab, em) => {
    for (const [, nome, n] of cab.matchAll(/\/([A-Za-z0-9+_.-]+)\s+(\d+)\s+\d+\s+R/g)) {
      const f = obs.get(n); if (em.has(nome) || !f || !/\/Type\s*\/Font\b/.test(f.cab)) continue;
      if (!lidas.has(n)) { const t = f.cab.match(/\/ToUnicode\s+(\d+)/), c = t && obs.get(t[1]); lidas.set(n, c ? tabela(c.dados) : null); }
      em.set(nome, lidas.get(n));
    }
    return em;
  };
  for (const { cab } of obs.values()) juntar(cab, geral);
  // o mesmo nome de fonte pode valer letras diferentes em cada página: vale a tabela da página (ou do próprio bloco)
  const daqui = (cab) => { const m = new Map(), ref = (nome, c) => { const r = c.match(new RegExp(`/${nome}\\s+(\\d+)\\s+\\d+\\s+R`)); return r && obs.get(r[1]) ? obs.get(r[1]).cab : ''; }; const rec = ref('Resources', cab); for (const c of [cab, rec, ref('Font', rec), ref('Font', cab)]) juntar(c, m); return m; };
  const porBloco = new Map();
  for (const { cab } of obs.values()) if (/\/Type\s*\/Page\b/.test(cab)) { const c = cab.match(/\/Contents\s*(?:\[([^\]]*)\]|(\d+)\s+\d+\s+R)/); if (c) for (const [, n] of (c[2] ? c[2] + ' 0 R' : c[1]).matchAll(/(\d+)\s+\d+\s+R/g)) porBloco.set(n, daqui(cab)); }
  const lit = (s) => s.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (_, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : /\n$/.test(c) ? '' : ESC[c] ?? c));
  const letras = (bytes, f) => { if (!f || !f.m.size) return bytes; const h = Buffer.from(bytes, 'latin1').toString('hex'); return (h.match(new RegExp(`.{${f.larg}}`, 'g')) || []).map((x) => f.m.get(x) ?? (f.larg === 2 ? String.fromCharCode(parseInt(x, 16)) : '')).join(''); };
  const o = [];
  for (const [num, { cab, dados: b }] of obs) {
    if (!/\bBT\b/.test(b) || !/T[jJ]/.test(b)) continue;
    const propria = porBloco.get(num) || daqui(cab), fontes = { get: (n) => (propria.has(n) ? propria.get(n) : geral.get(n)) };
    let fonte = null, pilha = [], ctm = [1, 0, 0, 1, 0, 0], x = 0, y = 0; const itens = [];
    const N = '(-?[\\d.]+)\\s+';
    const re = new RegExp(`\\/([A-Za-z0-9+_.-]+)\\s+-?[\\d.]+\\s+Tf|${N}${N}${N}${N}${N}${N}(cm|Tm)\\b|${N}${N}(T[dD])\\b|(\\bq\\b|\\bQ\\b|\\bBT\\b|T\\*)|\\[((?:\\((?:\\\\[\\s\\S]|[^\\\\)])*\\)|<[0-9a-fA-F\\s]*>|[^\\]()<>])*)\\]\\s*TJ|(\\((?:\\\\[\\s\\S]|[^\\\\)])*\\)|<[0-9a-fA-F\\s]*>)\\s*(?:Tj|'|")`, 'g');
    for (const m of b.matchAll(re)) {
      if (m[1]) fonte = fontes.get(m[1]) || null;
      else if (m[8] === 'Tm') { x = +m[6]; y = +m[7]; } else if (m[8] === 'cm') { const c = ctm, v = m.slice(2, 8).map(Number); ctm = [v[0] * c[0] + v[1] * c[2], v[0] * c[1] + v[1] * c[3], v[2] * c[0] + v[3] * c[2], v[2] * c[1] + v[3] * c[3], v[4] * c[0] + v[5] * c[2] + c[4], v[4] * c[1] + v[5] * c[3] + c[5]]; }
      else if (m[11]) { x += +m[9]; y += +m[10]; } else if (m[12] === 'q') pilha.push([ctm, fonte]); else if (m[12] === 'Q') { const p = pilha.pop(); if (p) [ctm, fonte] = p; } else if (m[12] === 'BT') { x = 0; y = 0; } else if (m[12]) y -= 10;
      else {
        const bruto = m[13] !== undefined ? m[13] : m[14];
        const t = [...bruto.matchAll(/\(((?:\\[\s\S]|[^\\)])*)\)|<([0-9a-fA-F\s]*)>/g)].map((k) => letras(k[1] !== undefined ? lit(k[1]) : Buffer.from(k[2].replace(/\s/g, ''), 'hex').toString('latin1'), fonte)).join('').replace(/\u0000/g, '');
        if (t) itens.push({ t, x: x * ctm[0] + y * ctm[2] + ctm[4], y: x * ctm[1] + y * ctm[3] + ctm[5], n: itens.length });
      }
    }
    const linhas = [];
    for (const i of itens) { const l = linhas.find((k) => Math.abs(k.y - i.y) < 2.5); if (l) l.i.push(i); else linhas.push({ y: i.y, i: [i] }); }
    for (const l of linhas.sort((a, z) => z.y - a.y)) { const t = l.i.sort((a, z) => a.x - z.x || a.n - z.n).reduce((s, i, k, v) => s + (k && (i.x - v[k - 1].x > 14 || v[k - 1].t.length > 2) ? '  ' : '') + i.t, '').trim(); if (t) o.push(t); }
  }
  return o.join('\n');
}
module.exports = { textoPdf };
