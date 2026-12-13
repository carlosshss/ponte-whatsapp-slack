// Ofertas de mercado monitoradas pelos grupos do WhatsApp.
// O grupos.js já grava todas as mensagens de grupo em grupos/AAAA-MM-DD.jsonl; aqui a gente
// relê o que veio dos grupos de mercado (Fort, Brasil Atacadista, Catarinão...), extrai
// produto + preço, guarda o histórico e avisa quando algo que está acabando aparece em oferta.
//
// Config (config.json, opcional):
//   "mercados": [{"loja":"Fort Atacadista","nomes":["fort atacadista","fort"]}, ...]
// Sem config, usa os três mercados padrão.
const fs = require('fs');
const path = require('path');
const { dia } = require('./saude');
const { spawn, execFile } = require('child_process');

/** Prepara a imagem para o OCR: cinza, 2× e binarização. Folheto colorido confunde o Tesseract. */
function prepararParaOcr(caminho, timeoutMs = 120000) {
  const saida = String(caminho).replace(/\.(png|jpe?g|webp)$/i, '') + '.ocr.png';
  return new Promise((ok) => {
    if (!/\.(png|jpe?g|webp)$/i.test(String(caminho))) return ok(caminho);
    execFile('proot-distro', ['login', 'ubuntu', '--', 'magick', caminho, '-colorspace', 'Gray', '-resize', '200%', '-sharpen', '0x1', '-threshold', '65%', saida], { timeout: timeoutMs, windowsHide: true }, (e) => {
      ok(!e && fs.existsSync(saida) ? saida : caminho);
    });
  });
}

/** OCR local (Tesseract no Ubuntu do proot): lê a imagem e devolve o texto. Sem IA, sem custo. */
function lerOcr(caminho, timeoutMs = 120000, psm = null) {
  return new Promise((ok, falha) => {
    const args = ['login', 'ubuntu', '--', 'tesseract', caminho, 'stdout', '-l', 'por'];
    if (psm) args.push('--psm', String(psm));
    const p = spawn('proot-distro', args, { windowsHide: true });
    let out = '', err = '', fim = false;
    const t = setTimeout(() => { if (!fim) { fim = true; try { p.kill(); } catch { /* já foi */ } falha(new Error('OCR demorou demais')); } }, timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { if (!fim) { fim = true; clearTimeout(t); falha(e); } });
    p.on('close', (c) => {
      if (fim) return; fim = true; clearTimeout(t);
      // Tesseract sai 0 mesmo sem texto; erro de verdade vem no stderr.
      if (c !== 0 && !out.trim()) return falha(new Error((err || 'OCR falhou').trim().slice(0, 160)));
      ok(out.trim());
    });
  });
}

const MERCADOS_PADRAO = [
  { loja: 'Fort Atacadista', nomes: ['fort atacadista', 'fort'] },
  { loja: 'Brasil Atacadista', nomes: ['brasil atacadista', 'brasil'] },
  { loja: 'Catarinão', nomes: ['catarinão', 'catarinao'] },
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokens = (s) => norm(s).split(/[^a-z0-9]+/).filter((p) => p.length > 2 && !/^\d/.test(p)).map((p) => p.replace(/s$/, ''));

/** Linhas com preço viram ofertas: "Leite 1L R$ 4,99", "DE R$ 8,99 POR R$ 5,49", "Arroz 5kg 24,90". */
function extrairOfertas(texto) {
  const out = [];
  for (const linha of String(texto || '').split(/\n|;|\|/).map((t) => t.trim()).filter(Boolean)) {
    const precos = [...linha.matchAll(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})/gi)];
    if (!precos.length) continue;
    const ultimo = precos[precos.length - 1];
    const preco = Number(ultimo[1].replace(/\./g, '').replace(',', '.'));
    if (!(preco > 0 && preco < 10000)) continue;
    let produto = linha.slice(0, precos[0].index).replace(/r\$\s*$/i, '').replace(/[•*\-–—:]+$/g, '').trim();
    produto = produto.replace(/^(de|por|oferta|promo[çc][ãa]o|imperd[íi]vel)\s+/i, '').trim();
    if (produto.length < 3) continue;
    out.push({ produto: produto.slice(0, 70), preco });
  }
  return out;
}

function criarOfertas({ base = __dirname, cfg = {}, estado, salvarEstado = () => {}, extras = null, avisar = async () => {}, log = () => {}, gruposAvisos = null }) {
  const O = (estado.ofertasMercado = estado.ofertasMercado || {});
  O.hist = O.hist || []; O.visto = O.visto || []; O.grupos = O.grupos || {};
  O.avisado = O.avisado || {};
  const mercados = Array.isArray(cfg.mercados) && cfg.mercados.length ? cfg.mercados : MERCADOS_PADRAO;
  const vistos = new Set(O.visto.slice(-3000));
  const pasta = path.join(base, 'grupos');

  const lojaDoGrupo = (nome) => {
    const n = norm(nome);
    const m = mercados.find((x) => (x.nomes || [x.loja]).some((k) => n.includes(norm(k))));
    return m ? m.loja : null;
  };
  const casa = (produto, item) => {
    const alvo = tokens(item);
    if (!alvo.length) return false;
    const p = tokens(produto);
    return alvo.every((t) => p.includes(t));
  };
  const baixos = () => {
    if (!extras) return [];
    try {
      return extras.listaEstoque().filter((e) => e.estado === 'acabou' || e.estado === 'pouco').map((e) => e.nome);
    } catch { return []; }
  };

  /** Lê os arquivos de grupo de hoje/ontem e processa o que ainda não foi visto. */
  async function tique() {
    const dias = [dia(new Date()), dia(new Date(Date.now() - 86400000))];
    const novos = [];
    for (const d of dias) {
      let linhas = [];
      try { linhas = fs.readFileSync(path.join(pasta, d + '.jsonl'), 'utf8').split('\n').filter(Boolean); } catch { continue; }
      for (const l of linhas) {
        let j; try { j = JSON.parse(l); } catch { continue; }
        const loja = lojaDoGrupo(j.n);
        if (!loja) continue;
        const chave = `${loja}|${j.t}|${String(j.x).slice(0, 60)}`;
        if (vistos.has(chave)) continue;
        if (!O.grupos[j.n]) O.grupos[j.n] = { loja, n: 0, ultimo: 0 };
        O.grupos[j.n].n += 1; O.grupos[j.n].ultimo = j.t;
        for (const o of extrairOfertas(j.x)) {
          O.hist.push({ loja, produto: o.produto, preco: o.preco, grupo: j.n, quando: j.t, de: j.de || '' });
          novos.push({ loja, ...o, quando: j.t });
        }
        vistos.add(chave);
      }
    }
    if (!novos.length) { if (O.hist.length > 4000) O.hist = O.hist.slice(-4000); return { novos: 0 }; }
    if (O.hist.length > 4000) O.hist = O.hist.slice(-4000);
    O.visto = [...vistos].slice(-3000);
    const alertas = [];
    for (const o of novos) {
      for (const item of baixos()) {
        if (!casa(o.produto, item)) continue;
        const chave = `${item}|${o.loja}`;
        if (O.avisado[chave] && Date.now() - O.avisado[chave] < 86400000) continue;
        O.avisado[chave] = Date.now();
        alertas.push(`🛒 *${item}* está acabando e o *${o.loja}* está com *${o.produto}* por R$ ${o.preco.toFixed(2).replace('.', ',')} (${dia(new Date(o.quando))}).`);
      }
    }
    salvarEstado();
    if (alertas.length) {
      log(`ofertas: ${novos.length} oferta(s), ${alertas.length} alerta(s)`);
      await avisar('🛒 Ofertas de mercado\n' + alertas.slice(0, 6).join('\n')).catch(() => {});
    }
    return { novos: novos.length, alertas: alertas.length };
  }

  /** Histórico de um produto: mínimo, média e última por loja (para ver se vale a pena). */
  function historico(termo) {
    const t = String(termo || '').trim();
    if (!t) return '';
    const itens = O.hist.filter((h) => casa(h.produto, t));
    if (!itens.length) return `Ainda não tenho oferta de *${t}* nos grupos de mercado.`;
    const por = {};
    for (const h of itens) {
      const p = (por[h.loja] = por[h.loja] || { min: Infinity, soma: 0, n: 0, ultimo: 0 });
      p.min = Math.min(p.min, h.preco); p.soma += h.preco; p.n += 1;
      if (h.quando >= p.ultimo) { p.ultimo = h.quando; p.ultimoPreco = h.preco; }
    }
    const linhas = Object.entries(por).map(([loja, p]) => `• ${loja}: mín R$ ${p.min.toFixed(2).replace('.', ',')}, média R$ ${(p.soma / p.n).toFixed(2).replace('.', ',')}, última R$ ${p.ultimoPreco.toFixed(2).replace('.', ',')} (${p.n} oferta(s))`);
    return `📈 *${t}* — histórico:\n${linhas.join('\n')}`;
  }

  function lista() {
    const recentes = O.hist.slice(-80).reverse();
    const matches = [];
    for (const h of recentes) if (baixos().some((i) => casa(h.produto, i))) matches.push(h);
    const linhas = (matches.length ? matches : recentes).slice(0, 8).map((h) => `• ${h.loja}: ${h.produto} — R$ ${h.preco.toFixed(2).replace('.', ',')}`);
    const grupos = Object.entries(O.grupos).map(([n, g]) => `${n} (${g.loja})`).join(', ');
    // Grupos em que o número de avisos está (é ele que monitora) — mostra inclusive os que ainda
    // não mandaram mensagem, para o dono conferir se entrou no grupo certo.
    let doAvisos = [];
    try { doAvisos = gruposAvisos ? gruposAvisos() : []; } catch { doAvisos = []; }
    const deMercado = doAvisos.filter((n) => lojaDoGrupo(n));
    const avisosTxt = doAvisos.length
      ? `\nNúmero de avisos: ${doAvisos.length} grupo(s)${deMercado.length ? `; de mercado: ${deMercado.join(', ')}` : '; nenhum com nome de mercado ainda'}`
      : '\nNúmero de avisos: ainda não listou os grupos (reconectando?)';
    return `🛒 *Ofertas de mercado*${grupos ? `\nCom ofertas: ${grupos}` : ''}${avisosTxt}\n${linhas.length ? linhas.join('\n') : 'Ainda não vi ofertas. Os grupos monitorados são: ' + mercados.map((m) => m.loja).join(', ') + '.'}`;
  }

  async function comando(t) {
    const s = String(t || '').trim();
    if (!/^(ofertas?|mercados?|hist[óo]rico)(\s|$)/i.test(s)) return null;
    if (/^mercados?$/i.test(s)) return lista();
    const m = s.match(/^hist[óo]rico\s+(.{2,})$/i);
    if (m) return historico(m[1]);
    const m2 = s.match(/^ofertas?\s+(.{2,})$/i);
    if (m2) return historico(m2[1]);
    return lista();
  }

  /** Ofertas lidas de um link/encarte (ex.: Fort): entram no mesmo histórico e geram alerta. */
  function registrarLote(loja, lista, origem = 'link') {
    const novos = (lista || []).filter((o) => o && o.produto && o.preco > 0)
      .map((o) => ({ loja, produto: String(o.produto).slice(0, 70), preco: Number(o.preco), grupo: origem, quando: Date.now(), de: origem }));
    if (!novos.length) return 0;
    O.hist.push(...novos);
    if (O.hist.length > 4000) O.hist = O.hist.slice(-4000);
    salvarEstado();
    return novos.length;
  }

  return { tique, comando, historico, lista, extrairOfertas, ehMercado: (nome) => !!lojaDoGrupo(nome), lerOcr, registrarLote };
}

/**
 * Encarte de mercado tem preço "grande" com centavo sobrescrito: o OCR lê "2190" (21,90),
 * "298" (2,98), "19.98" ou "1490". Aqui o número vira reais: 3–4 dígitos sem separador são
 * reais+centavos; com separador, respeita. O produto é o texto antes do preço ou a linha anterior.
 */
function extrairOfertasDeEncarte(texto) {
  const out = [];
  let pendente = '';
  for (const linha of String(texto || '').split('\n').map((t) => t.trim()).filter(Boolean)) {
    const m = linha.match(/(?:R\$\s*)?["“”']?\s*(\d{1,4})(?:[.,](\d{2}))?(?!\d)/);
    const temLetra = /[A-Za-zÀ-ÿ]{3}/.test(linha);
    if (!m) { if (temLetra && linha.length < 90) pendente = linha.replace(/["“”']/g, '').trim(); continue; }
    let preco;
    if (m[2] != null) preco = Number(m[1] + '.' + m[2]);
    else {
      const s = m[1];
      preco = s.length >= 3 ? Number(s.slice(0, -2) + '.' + s.slice(-2)) : null;
    }
    if (!(preco > 0.5 && preco < 3000)) continue;
    let produto = linha.slice(0, m.index).replace(/R\$\s*$/i, '').replace(/["“”'*•\-–—]+/g, ' ').trim();
    if (produto.length < 3) produto = pendente;
    if (produto.length < 3) continue;
    out.push({ produto: produto.slice(0, 70), preco });
    pendente = '';
  }
  return out;
}

/** OCR devolvendo as palavras com posição (TSV): permite casar preço com o nome acima dele. */
function lerOcrTsv(caminho, timeoutMs = 180000, psm = null) {
  return new Promise((ok, falha) => {
    const args = ['login', 'ubuntu', '--', 'tesseract', caminho, 'stdout', '-l', 'por', 'tsv'];
    if (psm) args.push('--psm', String(psm));
    const p = spawn('proot-distro', args, { windowsHide: true });
    let out = '', err = '', fim = false;
    const t = setTimeout(() => { if (!fim) { fim = true; try { p.kill(); } catch { /* já foi */ } falha(new Error('OCR (TSV) demorou demais')); } }, timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { if (!fim) { fim = true; clearTimeout(t); falha(e); } });
    p.on('close', (c) => {
      if (fim) return; fim = true; clearTimeout(t);
      if (c !== 0 && !out.trim()) return falha(new Error((err || 'OCR falhou').trim().slice(0, 160)));
      ok(out);
    });
  });
}

/**
 * Lê o TSV do Tesseract e casa cada preço com o nome do produto logo acima (ou à esquerda),
 * que é como os encartes são diagramados. É o que conserta o "nome colado no preço" do OCR cru.
 */
function extrairOfertasTsv(tsv) {
  const palavras = [];
  for (const linha of String(tsv || '').split('\n')) {
    const c = linha.split('\t');
    if (c.length < 12 || Number(c[0]) !== 5) continue;
    const conf = Number(c[10]);
    const txt = String(c[11] || '').trim();
    if (!txt || !(conf >= 40)) continue;
    palavras.push({ k: c[2] + '-' + c[3] + '-' + c[4], topo: Number(c[7]), esq: Number(c[6]), txt });
  }
  const porLinha = new Map();
  for (const p of palavras) {
    if (!porLinha.has(p.k)) porLinha.set(p.k, { topo: p.topo, itens: [] });
    porLinha.get(p.k).itens.push(p);
  }
  const linhas = [...porLinha.values()].map((g) => {
    g.itens.sort((a, b) => a.esq - b.esq);
    return { topo: g.topo, texto: g.itens.map((x) => x.txt).join(' ') };
  }).sort((a, b) => a.topo - b.topo);

  const precoRe = /^["“”']?(?:r\$)?(\d{1,4})(?:[.,](\d{2}))?["“”']?$/i;
  const out = [];
  const vistos = new Set();
  for (let i = 0; i < linhas.length; i++) {
    const t = linhas[i].texto;
    const toks = t.split(/\s+/);
    const pos = toks.findIndex((x) => precoRe.test(x));
    if (pos < 0) continue;
    const m = toks[pos].match(precoRe);
    const preco = m[2] != null ? Number(m[1] + '.' + m[2]) : (m[1].length >= 3 ? Number(m[1].slice(0, -2) + '.' + m[1].slice(-2)) : null);
    if (!(preco > 0.5 && preco < 3000)) continue;
    let produto = toks.slice(0, pos).join(' ').replace(/["“”'*•\-–—]+/g, ' ').replace(/\s+/g, ' ').trim();
    // nome costuma estar na linha de cima (produto em cima, preço embaixo)
    if (!/[A-Za-zÀ-ÿ]{3}/.test(produto)) {
      for (let k = i - 1; k >= 0 && i - k <= 2; k--) {
        const acima = linhas[k].texto;
        if (/[A-Za-zÀ-ÿ]{3}/.test(acima) && !precoRe.test(acima)) { produto = acima.replace(/["“”'*•\-–—]+/g, ' ').trim(); break; }
      }
    }
    if (!/[A-Za-zÀ-ÿ]{3}/.test(produto) || produto.length < 4) continue;
    if (produto.length > 70) produto = produto.slice(0, 70);
    const chave = produto.toLowerCase() + '|' + preco;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    out.push({ produto, preco });
  }
  return out;
}

/** Chama o Claude (pela estação de IA) para ler uma imagem quando o OCR não achou preço. */
async function lerImagemComClaude(base, imagemRelativa, { timeoutMs = 180000, modelo = null } = {}) {
  const token = fs.readFileSync(path.join(base, 'ia', 'token.txt'), 'utf8').trim();
  const corpo = { imagem: imagemRelativa, pasta: base, timeoutMs };
  if (modelo) corpo.modelo = modelo; // sem modelo, a estação usa o mais barato (haiku) e escala se precisar
  const r = await fetch('http://127.0.0.1:3993/ler-imagem?token=' + encodeURIComponent(token), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const txt = await r.text();
  let j = {};
  try { j = JSON.parse(txt); } catch { /* veio texto cru */ }
  if (!r.ok) throw new Error(j.erro || 'a IA respondeu ' + r.status);
  return String(j.texto || txt);
}

/** Extrai {produto, preco} da resposta do Claude (JSON) ou de linhas "produto R$ 12,90". */
function itensDaResposta(texto) {
  const t = String(texto || '');
  const m = t.match(/\{[\s\S]*"itens"[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      return (j.itens || []).map((i) => ({ produto: String(i.produto || '').slice(0, 70), preco: Number(i.preco) })).filter((i) => i.produto && i.preco > 0);
    } catch { /* cai no texto */ }
  }
  return extrairOfertas(t);
}

/**
 * Lê uma imagem de encarte/promoção: **Claude primeiro** (visão, que entende layout) e, se ele
 * falhar ou não achar item, cai no OCR local (Tesseract com pré-processamento).
 */
async function lerOfertasDaImagem(base, caminhoAbsoluto, { log = () => {}, modelo = 'sonnet', timeoutMs = 180000 } = {}) {
  const rel = path.relative(base, caminhoAbsoluto);
  try {
    const itens = itensDaResposta(await lerImagemComClaude(base, rel, { modelo, timeoutMs }));
    if (itens.length) return { itens, fonte: 'claude' };
    log('ofertas: o Claude não achou item na imagem; tentando OCR');
  } catch (e) {
    log(`ofertas: o Claude não leu a imagem (${e.message}); tentando OCR`);
  }
  const limpa = await prepararParaOcr(caminhoAbsoluto).catch(() => caminhoAbsoluto);
  const tsv = await lerOcrTsv(limpa).catch(() => '');
  let itens = tsv ? extrairOfertasTsv(tsv) : [];
  if (!itens.length) {
    const txt = await lerOcr(limpa).catch(() => '');
    itens = extrairOfertasDeEncarte(txt);
    if (!itens.length) itens = extrairOfertas(txt);
  }
  if (limpa !== caminhoAbsoluto) fs.rmSync(limpa, { force: true });
  return { itens, fonte: 'ocr' };
}

module.exports = { criarOfertas, extrairOfertas, extrairOfertasDeEncarte, extrairOfertasTsv, lerOcr, lerOcrTsv, prepararParaOcr, lerImagemComClaude, itensDaResposta, lerOfertasDaImagem, MERCADOS_PADRAO };
