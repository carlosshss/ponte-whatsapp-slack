// Leitor do encarte do Fort pelo link — sem IA, sem Codex.
//
// O site (osuper) embute na página da loja os ids dos encartes (`StorefrontFlyer:5034`) e, na
// página de cada encarte, a URL assinada do PDF. Então:
//   1. pega os ids na página da loja;
//   2. baixa o PDF do encarte (curl);
//   3. converte as páginas em PNG (pdftoppm do proot);
//   4. passa cada página no Tesseract e extrai produto+preço.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { lerOcr, lerOcrTsv, extrairOfertas, extrairOfertasDeEncarte, extrairOfertasTsv } = require('./ofertas');

const URL_LOJA = 'https://www.fortatacadista.com.br/encartes/sc/rio-do-sul/rio-do-sul-255';
const MAX_PAGINAS = 8;

const rodar = (cmd, args, timeout = 120000) => new Promise((ok, falha) => {
  execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => {
    if (e) falha(new Error((err || e.message || '').trim().slice(0, 200)));
    else ok(String(out || ''));
  });
});

async function getHtml(url) {
  const { buscarPagina } = require('./extras');
  return buscarPagina(url, 2, 25000);
}

/** Ids dos encartes na página da loja, do mais novo para o mais antigo. */
function idsDosEncartes(html) {
  const ids = [...new Set([...String(html).matchAll(/StorefrontFlyer:(\d{2,6})/g)].map((m) => m[1]))];
  return ids.map(Number);
}

/** URL assinada do PDF dentro da página do encarte (expira em ~1 h, por isso baixa na hora). */
function pdfDoEncarte(html) {
  const m = String(html).match(/https:(?:\\u002F|\/)[^"'\s]+?\.pdf\?X-Amz[^"'\s]+/);
  return m ? m[0].replace(/\\u002F/g, '/') : null;
}

async function baixarPdf(url, destino) {
  await rodar('curl', ['-sL', '--max-time', '120', url, '-o', destino]);
  const st = fs.existsSync(destino) ? fs.statSync(destino) : null;
  if (!st || st.size < 10000) throw new Error('o PDF do encarte veio vazio');
  return st.size;
}

/** Converte o PDF em PNGs (150 dpi) e devolve os caminhos, em ordem. */
async function paginasDoPdf(pdf, dir, max = MAX_PAGINAS) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const prefixo = path.join(dir, 'pagina');
  await rodar('proot-distro', ['login', 'ubuntu', '--', 'pdftoppm', '-r', '150', '-png', '-f', '1', '-l', String(max), pdf, prefixo], 180000);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort().map((f) => path.join(dir, f));
}

/**
 * Lê os encartes da loja. `limite` = quantos encartes (os mais novos) por rodada.
 * Devolve { ofertas, encartes: [{id, paginas, ofertas}], texto }.
 */
async function lerEncarte({ base = __dirname, url = URL_LOJA, log = () => {}, limite = 2, maxPaginas = MAX_PAGINAS } = {}) {
  const pasta = path.join(base, 'encartes');
  fs.mkdirSync(pasta, { recursive: true });
  const htmlLoja = await getHtml(url);
  const ids = idsDosEncartes(htmlLoja).slice(0, Math.max(1, limite));
  if (!ids.length) throw new Error('não achei encarte na página da loja');
  const ofertas = [];
  const encartes = [];
  const textos = [];
  for (const id of ids) {
    try {
      const html = await getHtml(`https://www.fortatacadista.com.br/encartes/${id}`);
      const pdfUrl = pdfDoEncarte(html);
      if (!pdfUrl) { log(`fort: encarte ${id} sem PDF (pode ser só imagem)`); continue; }
      const pdf = path.join(pasta, `fort-${id}.pdf`);
      const tam = await baixarPdf(pdfUrl, pdf);
      const paginas = await paginasDoPdf(pdf, path.join(pasta, `fort-${id}`), maxPaginas);
      const doEncarte = [];
      for (const pg of paginas) {
        // TSV primeiro: casa o preço com o nome que está logo acima. Sem ele, cai no texto cru.
        const tsv = await lerOcrTsv(pg).catch(() => '');
        let lidas = tsv ? extrairOfertasTsv(tsv) : [];
        if (!lidas.length) {
          const texto = await lerOcr(pg).catch(() => '');
          if (!texto) continue;
          textos.push(texto);
          lidas = extrairOfertasDeEncarte(texto);
        }
        for (const o of lidas) { ofertas.push(o); doEncarte.push(o); }
      }
      log(`fort: encarte ${id} (${Math.round(tam / 1024)} KB, ${paginas.length} página(s), ${doEncarte.length} oferta(s))`);
      encartes.push({ id, paginas: paginas.length, ofertas: doEncarte.length });
      fs.rmSync(path.join(pasta, `fort-${id}`), { recursive: true, force: true });
      fs.rmSync(pdf, { force: true });
    } catch (e) { log(`! fort: encarte ${id}: ${e.message}`); }
  }
  return { ofertas, encartes, texto: textos.join('\n'), ids };
}

module.exports = { lerEncarte, idsDosEncartes, pdfDoEncarte, URL_LOJA };
