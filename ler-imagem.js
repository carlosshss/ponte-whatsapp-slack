'use strict';
/**
 * Leitura de imagem de encarte: IA primeiro (estação de IA, 127.0.0.1:3993), OCR do próprio celular como reserva.
 * Não conhece o estado da Ponte: serve a ela (ofertas.js, fort.js) e ao leitor separado (leitor.js).
 */
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { lerMedida, precoPorMedida } = require('./medida-preco');

const diaMs = 86400000;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Preço por unidade de medida (R$/kg, R$/L): é o que torna "arroz 5 kg" comparável com "arroz 1 kg". */
const precoUnitario = (nome, preco) => {
  if (!(preco > 0)) return {};
  const med = lerMedida(nome);
  const u = precoPorMedida(preco, med);
  if (!u) return {};
  const un = u.base === 'g' ? 'kg' : u.base === 'ml' ? 'L' : 'un';
  return { qtd: med.qtd ?? med.pacote ?? undefined, un, unitario: Math.round(u.valor * 100) / 100 };
};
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

function dataDeOferta(diaDoMes, mes, ano, referencia) {
  const atual = new Date(referencia), a = ano ? (Number(ano) < 100 ? 2000 + Number(ano) : Number(ano)) : atual.getFullYear();
  const m = Number(mes), d = Number(diaDoMes);
  const quando = new Date(Date.UTC(a, m - 1, d));
  if (quando.getUTCMonth() !== m - 1 || quando.getUTCDate() !== d) return '';
  if (!ano && Math.abs(quando - atual) > 180 * diaMs) quando.setUTCFullYear(a + (quando < atual ? 1 : -1));
  return quando.toISOString().slice(0, 10);
}

/** Procura datas junto de uma indicação explícita de validade, nunca a data de impressão solta. */
function periodoOfertas(texto, referencia = Date.now()) {
  const t = norm(texto).replace(/\s+/g, ' ');
  const m = t.match(/\b(?:valid[ao]s?|validade|vigencia)\b\s*(?:somente\s*)?(?:[:–-]\s*)?(.{1,75})/);
  if (!m) return {};
  const faixa = m[1].match(/(?:de\s*)?(\d{1,2})(?:\/(\d{1,2})(?:\/(\d{2,4}))?)?\s*(?:a|ate|\u2013|-)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (faixa) {
    const validade = dataDeOferta(faixa[4], faixa[5], faixa[6], referencia);
    if (!validade) return {};
    const mesIni = Number(faixa[2] || faixa[5]);
    const anoIni = faixa[3] || Number(validade.slice(0, 4)) - Number(mesIni > Number(faixa[5]));
    const inicio = dataDeOferta(faixa[1], mesIni, anoIni, referencia);
    return inicio && inicio <= validade ? { inicio, validade } : {};
  }
  const datas = [...m[1].matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)];
  const data = datas[0];
  const validade = data && dataDeOferta(data[1], data[2], data[3], referencia);
  return validade ? { validade } : {};
}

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
    out.push({ produto: produto.slice(0, 70), preco, ...precoUnitario(produto, preco) });
  }
  return out;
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
    out.push({ produto: produto.slice(0, 70), preco, ...precoUnitario(produto, preco) });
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
  if (!r.ok) throw Object.assign(new Error(j.erro || 'a IA respondeu ' + r.status), { limiteUso: !!j.limiteUso || r.status === 429, voltaEm: Number(j.voltaEm) || null });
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
 * `lida` diz se a leitura valeu: true quando o Claude respondeu sem erro (mesmo com 0 itens) ou o OCR
 * achou itens; false quando o Claude deu erro e o OCR não achou nada (a imagem deve ser lida de novo).
 * `soIa`: com a IA fora, não cai no OCR; quem chamou guarda a foto e tenta depois. `erroIa` traz o erro dela.
 */
async function lerOfertasDaImagem(base, caminhoAbsoluto, { log = () => {}, modelo = 'sonnet', timeoutMs = 180000, lerValidade = false, periodo = {}, soIa = false } = {}) {
  const rel = path.relative(base, caminhoAbsoluto);
  let claudeRespondeu = false, erroIa = null;
  try {
    const itens = itensDaResposta(await lerImagemComClaude(base, rel, { modelo, timeoutMs }));
    claudeRespondeu = true;
    if (itens.length) {
      const vigencia = lerValidade && !periodo.validade ? periodoOfertas(await lerOcr(caminhoAbsoluto, 35000, 11).catch(() => '')) : periodo;
      return { itens, fonte: 'claude', periodo: vigencia, lida: true };
    }
    log('ofertas: o Claude não achou item na imagem; tentando OCR');
  } catch (e) {
    erroIa = e;
    log(`ofertas: o Claude não leu a imagem (${e.message})${soIa ? '' : '; tentando OCR'}`);
    if (soIa) return { itens: [], fonte: 'claude', periodo, lida: false, erroIa };
  }
  const limpa = await prepararParaOcr(caminhoAbsoluto).catch(() => caminhoAbsoluto);
  const tsv = await lerOcrTsv(limpa).catch(() => '');
  let itens = tsv ? extrairOfertasTsv(tsv) : [];
  if (!itens.length || (lerValidade && !periodo.validade)) {
    const txt = await lerOcr(limpa).catch(() => '');
    if (lerValidade && !periodo.validade) periodo = periodoOfertas(txt);
    if (!itens.length) itens = extrairOfertasDeEncarte(txt);
    if (!itens.length) itens = extrairOfertas(txt);
  }
  if (limpa !== caminhoAbsoluto) fs.rmSync(limpa, { force: true });
  return { itens, fonte: 'ocr', periodo, lida: claudeRespondeu || itens.length > 0, ...(erroIa ? { erroIa } : {}) };
}

/**
 * Leitor de imagens dos apps: devolve os itens ([] = a IA leu e não há oferta) e lança 'imagem não lida' quando a leitura
 * não valeu, com codigo 'iaLimite' (e voltaEm, se a IA disser) ou 'iaFora'.
 */
async function lerImagemParaApps(base, caminhoAbsoluto, opcoes = {}) {
  const leitura = await lerOfertasDaImagem(base, caminhoAbsoluto, opcoes);
  if (leitura.lida === false) {
    const e = leitura.erroIa, limite = !!e && (e.limiteUso || /\blimit\b|limite|cota|quota/i.test(e.message || ''));
    throw Object.assign(new Error('imagem não lida'), { codigo: limite ? 'iaLimite' : 'iaFora', voltaEm: (e && e.voltaEm) || null });
  }
  const { inicio, validade } = leitura.periodo || {};
  return (leitura.itens || []).map((i) => (validade ? { ...i, ...(inicio ? { inicio } : {}), validade } : i));
}

module.exports = { norm, precoUnitario, prepararParaOcr, lerOcr, lerOcrTsv, periodoOfertas, extrairOfertas, extrairOfertasDeEncarte, extrairOfertasTsv, lerImagemComClaude, itensDaResposta, lerOfertasDaImagem, lerImagemParaApps };
