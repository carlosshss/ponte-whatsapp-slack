// Transforma um relatório em Markdown num PDF, usando o Edge ou o Chrome que já estão no PC
// (nada para instalar). Serve para os relatórios de pesquisa que o robô entrega no grupo.
// Aceita: títulos (#), parágrafos, listas, tabelas com |, citação (>), código (```), linha (---),
// **negrito**, *itálico*, `código`, links e blocos HTML soltos (por exemplo <svg> de diagramas).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

function esc(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inline(texto) {
  const guardados = [];
  let s = String(texto).replace(/`([^`]+)`/g, (_, c) => { guardados.push(`<code>${esc(c)}</code>`); return `\u0000${guardados.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, h) => `<a href="${h}">${t}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;])/g, '$1<a href="$2">$2</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => guardados[Number(i)]);
}

const ehTabela = (l) => /^\s*\|.*\|\s*$/.test(l || '');
const ehSeparador = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l || '') && /-/.test(l || '');
const celulas = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

function lista(linhas) {
  // linhas: [{ n: nível, ord: bool, txt }]; devolve HTML aninhado
  let html = '';
  const pilha = [];
  const abrir = (ord) => { pilha.push(ord ? 'ol' : 'ul'); html += `<${ord ? 'ol' : 'ul'}>`; };
  const fechar = () => { html += `</li></${pilha.pop()}>`; };
  for (const [i, it] of linhas.entries()) {
    if (!pilha.length) { abrir(it.ord); html += `<li>${inline(it.txt)}`; continue; }
    if (it.n > pilha.length - 1) { abrir(it.ord); html += `<li>${inline(it.txt)}`; continue; }
    while (it.n < pilha.length - 1) fechar();
    html += `</li><li>${inline(it.txt)}`;
    void i;
  }
  while (pilha.length) fechar();
  return html;
}

function corpoHtml(md) {
  const linhas = String(md).replace(/\r\n?/g, '\n').split('\n');
  const saida = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i++; continue; }
    if (/^\s*```/.test(l)) {
      const cod = [];
      i++;
      while (i < linhas.length && !/^\s*```/.test(linhas[i])) cod.push(linhas[i++]);
      i++;
      saida.push(`<pre><code>${esc(cod.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*<!--\s*quebra\s*-->/i.test(l)) { saida.push('<div class="quebra"></div>'); i++; continue; }
    if (/^\s*<!--\s*paisagem\s*-->/i.test(l)) { saida.push('<div class="paisagem">'); i++; continue; }
    if (/^\s*<!--\s*retrato\s*-->/i.test(l)) { saida.push('</div>'); i++; continue; }
    if (/^\s*<(svg|div|figure|table|pre|hr|img|section|p)\b/i.test(l)) {
      const bloco = [];
      while (i < linhas.length && linhas[i].trim()) bloco.push(linhas[i++]);
      saida.push(bloco.join('\n'));
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { saida.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { saida.push('<hr>'); i++; continue; }
    if (ehTabela(l) && ehSeparador(linhas[i + 1])) {
      const cab = celulas(l);
      i += 2;
      const corpo = [];
      while (i < linhas.length && ehTabela(linhas[i])) corpo.push(celulas(linhas[i++]));
      saida.push(`<table><thead><tr>${cab.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${corpo.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (/^\s*>/.test(l)) {
      const cit = [];
      while (i < linhas.length && /^\s*>/.test(linhas[i])) cit.push(linhas[i++].replace(/^\s*>\s?/, ''));
      saida.push(`<blockquote>${cit.map(inline).join('<br>')}</blockquote>`);
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const itens = [];
      while (i < linhas.length && /^\s*([-*•]|\d+[.)])\s+/.test(linhas[i])) {
        const m = linhas[i].match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/);
        itens.push({ n: Math.floor(m[1].replace(/\t/g, '  ').length / 2), ord: /\d/.test(m[2]), txt: m[3] });
        i++;
      }
      saida.push(lista(itens));
      continue;
    }
    const par = [];
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,4}\s|\s*```|\s*>|\s*([-*•]|\d+[.)])\s+)/.test(linhas[i]) && !(ehTabela(linhas[i]) && ehSeparador(linhas[i + 1])) && !/^\s*<(svg|div|figure|table|pre|hr|img|section|p)\b/i.test(linhas[i])) par.push(linhas[i++]);
    if (!par.length) { par.push(linhas[i++]); }
    saida.push(`<p>${inline(par.join(' '))}</p>`);
  }
  return saida.join('\n');
}

const CSS = `
@page { size: A4; margin: 14mm 13mm 16mm 13mm; }
@page larga { size: A4 landscape; margin: 11mm 11mm 12mm 11mm; }
.paisagem { page: larga; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10pt; line-height: 1.42; color: #1b1f23; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 4px; line-height: 1.2; }
h2 { font-size: 13.5pt; margin: 18px 0 6px; padding-bottom: 3px; border-bottom: 2px solid #d0d7de; page-break-after: avoid; }
h3 { font-size: 11.5pt; margin: 14px 0 4px; page-break-after: avoid; }
h4 { font-size: 10.5pt; margin: 10px 0 3px; page-break-after: avoid; }
p { margin: 5px 0; }
ul, ol { margin: 4px 0 6px; padding-left: 20px; }
li { margin: 2px 0; }
a { color: #0b57d0; text-decoration: none; overflow-wrap: anywhere; }
code { font-family: Consolas, "Courier New", monospace; font-size: 8.8pt; background: #f1f3f5; padding: 0 3px; border-radius: 3px; }
pre { background: #f6f8fa; border: 1px solid #d8dee4; border-radius: 6px; padding: 8px 10px; overflow: hidden; page-break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 8.4pt; white-space: pre-wrap; }
blockquote { margin: 8px 0; padding: 6px 12px; border-left: 4px solid #8bb4f2; background: #f0f5ff; page-break-inside: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 8.2pt; line-height: 1.3; }
th, td { border: 1px solid #c9d1d9; padding: 3px 5px; vertical-align: top; overflow-wrap: break-word; word-break: normal; }
th { background: #eaf0f6; text-align: left; }
tr { page-break-inside: avoid; }
hr { border: 0; border-top: 1px solid #d0d7de; margin: 12px 0; }
svg { max-width: 100%; height: auto; display: block; margin: 8px auto; page-break-inside: avoid; }
.quebra { page-break-after: always; }
.sub { color: #57606a; font-size: 9pt; margin-bottom: 8px; }
`;

function mdParaHtml(md, { titulo = 'Relatório' } = {}) {
  return `<!DOCTYPE html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>${CSS}</style></head><body>\n${corpoHtml(md)}\n</body></html>\n`;
}

function acharNavegador() {
  const candidatos = [
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].filter(Boolean);
  return candidatos.find((c) => fs.existsSync(c)) || null;
}

/** Imprime o HTML em PDF com o navegador do PC (perfil temporário, não mexe no do WhatsApp). */
function htmlParaPdf(htmlArquivo, pdfArquivo, { navegador = acharNavegador(), timeoutMs = 120000 } = {}) {
  return new Promise((ok, falha) => {
    if (!navegador) return falha(new Error('não achei o Edge nem o Chrome para gerar o PDF'));
    const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-pdf-'));
    try { fs.rmSync(pdfArquivo, { force: true }); } catch { /* sem arquivo antigo */ }
    const url = 'file:///' + path.resolve(htmlArquivo).replace(/\\/g, '/').replace(/ /g, '%20');
    const p = spawn(navegador, ['--headless=new', '--disable-gpu', `--user-data-dir=${perfil}`, '--no-first-run', '--no-pdf-header-footer', `--print-to-pdf=${path.resolve(pdfArquivo)}`, url], { windowsHide: true });
    let fim = false;
    const terminar = (erro) => {
      if (fim) return;
      fim = true;
      clearTimeout(timer);
      try { p.kill(); } catch { /* já terminou */ }
      setTimeout(() => { try { fs.rmSync(perfil, { recursive: true, force: true }); } catch { /* o navegador ainda solta o perfil */ } }, 3000).unref();
      if (erro) return falha(erro);
      return fs.existsSync(pdfArquivo) && fs.statSync(pdfArquivo).size > 500 ? ok(pdfArquivo) : falha(new Error('o navegador não gerou o PDF'));
    };
    const timer = setTimeout(() => terminar(fs.existsSync(pdfArquivo) && fs.statSync(pdfArquivo).size > 500 ? null : new Error('gerar o PDF demorou demais')), timeoutMs);
    p.on('error', (e) => terminar(e));
    p.on('close', () => terminar(null));
  });
}

/** Markdown → arquivos .html e .pdf ao lado do .md. Devolve { html, pdf }. */
async function mdParaPdf(mdArquivo, { titulo } = {}) {
  const md = fs.readFileSync(mdArquivo, 'utf8');
  const base = mdArquivo.replace(/\.md$/i, '');
  fs.writeFileSync(`${base}.html`, mdParaHtml(md, { titulo: titulo || path.basename(base) }));
  await htmlParaPdf(`${base}.html`, `${base}.pdf`);
  return { html: `${base}.html`, pdf: `${base}.pdf` };
}

module.exports = { mdParaHtml, corpoHtml, htmlParaPdf, mdParaPdf, acharNavegador, inline };
