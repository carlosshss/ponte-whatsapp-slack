'use strict';
/**
 * Reconhece um trecho do Jornal do Brasil Atacadista já fotografado, mesmo que a rolagem tenha parado em outra altura.
 * A foto vira faixas de 8 linhas por 45 colunas de brilho médio. Duas fotos do mesmo trecho têm sequências de faixas iguais,
 * só que deslocadas. O app desenha o Jornal em posição fracionada, e a mesma linha sai um pouco diferente: a faixa guardada é
 * comparada com o intervalo entre as três alturas vizinhas da foto nova, com folga de 10. Medido nas fotos de 22/12/2026: as 17
 * sobreposições reais são reconhecidas inteiras e, em simulação, trocar um algarismo grande do preço aparece sempre; trocar um só
 * algarismo dos centavos, em 93 de 100 casos.
 * Na dúvida, o trecho é novo. Só funções puras: quem guarda o que já foi lido é fotos-encarte.js.
 */
const zlib = require('node:zlib');

const FAIXA = 8, COLUNAS = 45, DIFERENCA = 10;
/** Parte da tela (1080 x 2400) em que o Jornal aparece inteiro: sem o título, o menu flutuante e as bordas. */
const AREA = { topo: 246 / 2400, base: 1984 / 2400, esquerda: 90 / 1080, direita: 990 / 1080 };
/** Uma sequência só vale com 160 linhas e desenho que muda de cima para baixo: fundo liso é igual em qualquer lugar. */
const MIN_FAIXAS = 20, MIN_MUDANCAS = 8, PASSO_ANCORA = 5;
/** Altura que uma oferta pode ter: ela só conta como lida se coube inteira numa foto que já foi lida. */
const OFERTA = 400;
/** Falha de até duas faixas na página antiga é erro de borda, não conteúdo que saiu do Jornal. */
const FOLGA = 2 * FAIXA;
const SOBRA = 3 * FAIXA;

/** Pixels da foto, ou null se não for um PNG de 8 bits em cores sem entrelaçamento. */
function abrirPng(buf) {
  if (!buf || buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  const largura = buf.readUInt32BE(16), altura = buf.readUInt32BE(20), canais = { 2: 3, 6: 4 }[buf[25]];
  if (buf[24] !== 8 || !canais || buf[28] || altura < 1000 || largura < 200) return null;
  const partes = [];
  for (let o = 8; o + 8 <= buf.length;) {
    const n = buf.readUInt32BE(o), nome = buf.toString('latin1', o + 4, o + 8);
    if (nome === 'IDAT') partes.push(buf.subarray(o + 8, o + 8 + n));
    if (nome === 'IEND') break;
    o += 12 + n;
  }
  const passo = largura * canais, linha = passo + 1;
  const px = zlib.inflateSync(Buffer.concat(partes), { maxOutputLength: linha * altura });
  if (px.length < linha * altura) return null;
  // tira o filtro no próprio buffer: cada linha usa a de cima, que já está pronta
  for (let y = 0; y < altura; y++) {
    const i = y * linha + 1, filtro = px[i - 1], acima = i - linha;
    if (filtro > 4) return null;
    for (let x = 0; filtro && x < passo; x++) {
      const a = x >= canais ? px[i + x - canais] : 0, b = y ? px[acima + x] : 0;
      let p;
      if (filtro === 1) p = a;
      else if (filtro === 2) p = b;
      else if (filtro === 3) p = (a + b) >> 1;
      else {
        const c = x >= canais && y ? px[acima + x - canais] : 0, pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[i + x] += p;
    }
    px[i - 1] = 0;
  }
  return { largura, altura, canais, px, linha, topo: Math.round(altura * AREA.topo), base: Math.round(altura * AREA.base) };
}

/** Brilho médio das 8 linhas a partir de cada altura do Jornal na foto: `linhas` alturas x 45 colunas. */
function medir(img) {
  const { largura, canais, px, linha, topo, base } = img, alt = base - topo, x0 = Math.round(largura * AREA.esquerda), x1 = Math.round(largura * AREA.direita);
  const porLinha = new Uint16Array(alt * COLUNAS), brilho = new Uint8Array((alt - FAIXA + 1) * COLUNAS);
  const bordas = Array.from({ length: COLUNAS + 1 }, (_, k) => x0 + Math.floor((x1 - x0) * k / COLUNAS));
  for (let y = 0; y < alt; y++) {
    const i = (topo + y) * linha + 1;
    for (let k = 0; k < COLUNAS; k++) {
      let s = 0;
      for (let x = i + bordas[k] * canais, fim = i + bordas[k + 1] * canais; x < fim; x += canais) s += px[x] * 2 + px[x + 1] * 5 + px[x + 2];
      porLinha[y * COLUNAS + k] = 4 * s / (bordas[k + 1] - bordas[k]);
    }
  }
  for (let k = 0; k < COLUNAS; k++) {
    let s = 0;
    for (let y = 0; y < alt; y++) {
      s += porLinha[y * COLUNAS + k];
      if (y >= FAIXA) s -= porLinha[(y - FAIXA) * COLUNAS + k];
      if (y >= FAIXA - 1) brilho[(y - FAIXA + 1) * COLUNAS + k] = s / (32 * FAIXA);
    }
  }
  return { alt, brilho };
}

/** O que se guarda de um trecho da foto (de `de` até `ate`): uma faixa a cada 8 linhas. Uns 6 KB por foto. */
function assinar({ brilho }, de, ate) {
  const n = Math.floor((ate - de) / FAIXA), faixas = Buffer.alloc(n * COLUNAS);
  for (let j = 0; j < n; j++) faixas.set(brilho.subarray((de + j * FAIXA) * COLUNAS, (de + j * FAIXA + 1) * COLUNAS), j * COLUNAS);
  return zlib.deflateSync(faixas).toString('base64');
}
/** Volta o que foi guardado para a memória, já com as faixas em que o desenho muda. Ilegível: null. */
function abrirAssinatura(texto) {
  let faixas;
  try { faixas = zlib.inflateSync(Buffer.from(String(texto), 'base64')); } catch { return null; }
  const n = Math.floor(faixas.length / COLUNAS), muda = new Uint8Array(n);
  for (let j = 1; j < n; j++) for (let k = 0; k < COLUNAS && !muda[j]; k++) if (Math.abs(faixas[j * COLUNAS + k] - faixas[(j - 1) * COLUNAS + k]) > 2 * DIFERENCA) muda[j] = 1;
  return { n, faixas, muda };
}

/** Prepara a foto nova para as comparações: o menor e o maior brilho entre as três alturas vizinhas. */
function prepararBusca({ alt, brilho }) {
  const total = brilho.length / COLUNAS, menor = new Uint8Array(brilho.length), maior = new Uint8Array(brilho.length);
  for (let y = 0; y < total; y++) for (let k = 0; k < COLUNAS; k++) {
    const i = y * COLUNAS + k, a = brilho[y ? i - COLUNAS : i], b = brilho[i], c = brilho[y + 1 < total ? i + COLUNAS : i];
    menor[i] = Math.max(0, Math.min(a, b, c) - DIFERENCA);
    maior[i] = Math.min(255, Math.max(a, b, c) + DIFERENCA);
  }
  return { alt, total, menor, maior };
}
// colunas salteadas: as da margem são iguais em todo o Jornal e só atrasariam a resposta
const ORDEM = Array.from({ length: COLUNAS }, (_, k) => (k * 19 + 22) % COLUNAS);
/**
 * Trechos da foto que são iguais a um trecho guardado: [{ de, ate, deLa, ateLa }], em linhas da foto e da página guardada.
 */
function trechosIguais(busca, guardado) {
  const { total, menor, maior } = busca, { n, faixas, muda } = guardado, achados = [];
  const igual = (j, y) => {
    const a = j * COLUNAS, b = y * COLUNAS;
    for (let i = 0; i < COLUNAS; i++) { const k = ORDEM[i], v = faixas[a + k]; if (v < menor[b + k] || v > maior[b + k]) return false; }
    return true;
  };
  const min = MIN_FAIXAS * FAIXA;
  for (let desvio = min - n * FAIXA; desvio <= total - min; desvio++) { // altura na foto = altura na página guardada + desvio
    const primeira = Math.max(0, Math.ceil(-desvio / FAIXA)), ultima = Math.min(n - 1, Math.floor((total - 1 - desvio) / FAIXA));
    for (let ancora = primeira; ancora <= ultima; ancora += PASSO_ANCORA) {
      if (!igual(ancora, ancora * FAIXA + desvio)) continue;
      let a = ancora, b = ancora, mudancas = 0;
      while (a > primeira && igual(a - 1, (a - 1) * FAIXA + desvio)) a--;
      while (b < ultima && igual(b + 1, (b + 1) * FAIXA + desvio)) b++;
      for (let j = a; j <= b; j++) mudancas += muda[j];
      if (b - a + 1 >= MIN_FAIXAS && mudancas >= MIN_MUDANCAS) achados.push({ de: a * FAIXA + desvio, ate: (b + 1) * FAIXA + desvio, deLa: a * FAIXA, ateLa: (b + 1) * FAIXA });
      ancora = Math.max(ancora, b);
    }
  }
  return achados;
}
/**
 * A parte da foto que ainda não foi lida: [de, ate) em linhas, ou null se tudo já foi. Uma janela da altura de uma oferta só
 * está lida se coube inteira num trecho só: oferta cortada no fim de uma foto e no começo da outra continua nova.
 */
function parteNova(alt, trechos) {
  const janela = Math.min(OFERTA, alt), borda = FAIXA; // a grade de 8 linhas come até uma faixa em cada ponta
  let de = null, ate = null;
  for (let y = 0; y <= alt - janela; y++) {
    if (trechos.some((t) => t.de - (t.de < borda ? borda : 0) <= y && t.ate + (t.ate > alt - borda ? borda : 0) >= y + janela)) continue;
    if (de === null) de = y;
    ate = y + janela;
  }
  // um pouco mais dos dois lados: na próxima leitura a grade de 8 linhas come as pontas do recorte
  return de === null ? null : { de: Math.max(0, de - SOBRA), ate: Math.min(alt, ate + SOBRA) };
}
/** Todas as linhas da página guardada apareceram? `vistos`: [[de, ate]]. */
function vistaInteira(guardado, vistos) {
  let ate = 0;
  for (const [a, b] of [...vistos].sort((x, y) => x[0] - y[0])) { if (a - ate > FOLGA) return false; ate = Math.max(ate, b); }
  return guardado.n * FAIXA - ate <= FOLGA;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function pedaco(nome, dados) {
  const p = Buffer.alloc(dados.length + 12);
  p.writeUInt32BE(dados.length, 0); p.write(nome, 4, 'latin1'); dados.copy(p, 8);
  let c = 0xffffffff;
  for (let i = 4; i < p.length - 4; i++) c = CRC[(c ^ p[i]) & 255] ^ (c >>> 8);
  p.writeUInt32BE((c ^ 0xffffffff) >>> 0, p.length - 4);
  return p;
}
/** PNG só com as linhas [de, ate) do Jornal, na largura toda e sem perder qualidade. */
function recortar(img, de, ate) {
  const { largura, canais, px, linha, topo } = img, alto = ate - de, cru = Buffer.alloc(linha * alto);
  for (let y = 0; y < alto; y++) {
    const o = (topo + de + y) * linha, d = y * linha;
    cru[d] = y ? 2 : 0; // cada linha pela diferença da de cima: comprime bem
    for (let x = 1; x < linha; x++) cru[d + x] = y ? px[o + x] - px[o - linha + x] : px[o + x];
  }
  const cab = Buffer.alloc(13);
  cab.writeUInt32BE(largura, 0); cab.writeUInt32BE(alto, 4); cab[8] = 8; cab[9] = canais === 4 ? 6 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pedaco('IHDR', cab), pedaco('IDAT', zlib.deflateSync(cru, { level: 4 })), pedaco('IEND', Buffer.alloc(0))]);
}

module.exports = { abrirPng, medir, assinar, abrirAssinatura, prepararBusca, trechosIguais, parteNova, vistaInteira, recortar, OFERTA, FAIXA };
