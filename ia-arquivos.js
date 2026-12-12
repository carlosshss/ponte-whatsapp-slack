'use strict';
/**
 * "DeepSeek assume" (ou o Claude no limite): ler PDF, ler foto e pesquisar na internet sem o Claude.
 *
 *  - PDF com texto: o texto sai do arquivo aqui mesmo (pdftotext) e segue como pergunta comum para a cadeia de reserva
 *    (o DeepSeek, quando ele assumiu). O arquivo não sai do computador: só o texto.
 *  - Foto, print, nota: o DeepSeek não recebe imagem; vai o ChatGPT (Codex) com a imagem anexada.
 *  - Pesquisa na internet: o DeepSeek não navega. O ChatGPT (Codex) navega, mas só com o "modo código" ligado, e aí ele também
 *    consegue rodar comandos e ler arquivos do computador (testado), então fica DESLIGADO por padrão (a pesquisa continua com o
 *    Claude). Para ligar mesmo assim: "reservaComInternet": true no config.json. Foto e texto usam o Codex com tudo isso travado.
 *  - O que só o Claude faz (editar código das melhorias, PDF escaneado, formato estranho): continua com o Claude.
 *    Se ele estiver no limite, o pedido espera, como sempre esperou.
 *
 * Fica entre a ponte e a estação de IA: `perguntar(o, viaEstacao)` recebe o mesmo pedido que iria para a estação.
 * Com o Claude disponível e ninguém no comando, nada muda (o pedido segue direto, com as ferramentas do Claude).
 * Desligar tudo isto: "reservaComArquivos": false no config.json.
 */
const fs = require('fs');
const path = require('path');
const { execFile, spawnSync } = require('child_process');

const EXT_IMAGEM = /\.(jpe?g|png|webp|gif)$/i;
const MAX_TEXTO = 60000;   // caracteres de cada arquivo que seguem para a IA
const MAX_ARQUIVOS = 4;

/** Só duas famílias de ferramentas têm substituto: ler arquivo ('ler') e pesquisar na internet ('web'). */
function classificar(ferramentas) {
  const t = String(ferramentas || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!t.length) return null;
  if (t.every((x) => x === 'Read')) return 'ler';
  if (t.every((x) => x === 'WebSearch' || x === 'WebFetch')) return 'web';
  return null; // Edit, Write, Glob, Grep...: só o Claude
}

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Arquivos da pasta que o pedido cita pelo nome (a pasta pode ter outros arquivos que não são deste pedido). */
function arquivosCitados(pasta, entrada) {
  if (!pasta) return [];
  let nomes = [];
  try { nomes = fs.readdirSync(pasta); } catch { return []; }
  const e = String(entrada || '');
  // o nome tem que aparecer inteiro: "a.pdf" não vale dentro de "data.pdf" nem de "a.pdf2"
  const cita = (n) => new RegExp(`(?<![\\p{L}\\p{N}_.\\-])${escRe(n)}(?![\\p{L}\\p{N}_\\-])`, 'iu').test(e);
  return nomes.filter(cita)
    .map((n) => path.join(pasta, n))
    .filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } })
    .slice(0, MAX_ARQUIVOS);
}

let pdftotextExe;
function acharPdftotext(cfg = {}) {
  if (pdftotextExe !== undefined) return pdftotextExe;
  const candidatos = [cfg.pdftotext, 'C:\\Program Files\\Git\\mingw64\\bin\\pdftotext.exe', 'C:\\Program Files (x86)\\Git\\mingw64\\bin\\pdftotext.exe', 'C:\\msys64\\mingw64\\bin\\pdftotext.exe'].filter(Boolean);
  pdftotextExe = candidatos.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
  if (!pdftotextExe) {
    try {
      const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['pdftotext'], { encoding: 'utf8', windowsHide: true });
      if (r.status === 0) pdftotextExe = String(r.stdout).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || null;
    } catch { /* sem pdftotext */ }
  }
  return pdftotextExe || null;
}

/** Texto de um PDF, lido no próprio computador (pdftotext). PDF escaneado volta vazio. */
function extrairPdfPadrao(arquivo, cfg) {
  const exe = acharPdftotext(cfg);
  if (!exe) return Promise.reject(new Error('pdftotext não encontrado'));
  return new Promise((ok, erro) => {
    execFile(exe, ['-layout', '-enc', 'UTF-8', '-nopgbrk', arquivo, '-'], { windowsHide: true, maxBuffer: 30 * 1024 * 1024, timeout: 60000, encoding: 'utf8' },
      (e, saida) => (e ? erro(e) : ok(String(saida || ''))));
  });
}

const limpar = (t) => String(t || '').replace(/\u0000/g, '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();

/**
 * estado: { iaModo, limiteUso }  externa: () => ia-externa (temCodex, reserva, codexArquivos)  extrairPdf: troca o leitor (testes)
 */
function criarIAArquivos({ estado, cfg = {}, log = () => {}, externa = () => null, extrairPdf = null }) {
  const lerPdf = extrairPdf || ((f) => extrairPdfPadrao(f, cfg));
  const ligado = () => cfg.reservaComArquivos !== false;
  /** O DeepSeek assumiu, ou o Claude está no limite: não vale gastar (nem esperar) o Claude à toa. */
  const reservaPrimeiro = () => estado.iaModo === 'deepseek' || !!estado.limiteUso;

  async function lerArquivos(o) {
    const alvo = arquivosCitados(o.pasta, o.entrada);
    if (!alvo.length) throw new Error('não achei no pedido o arquivo a ler');
    const textos = [], imagens = [];
    for (const f of alvo) {
      const nome = path.basename(f);
      if (EXT_IMAGEM.test(f)) { imagens.push(f); continue; }
      let t;
      if (/\.pdf$/i.test(f)) {
        t = limpar(await lerPdf(f));
        if (t.replace(/\s+/g, '').length < 30) throw new Error(`o PDF ${nome} não tem texto (é imagem escaneada): só o Claude lê`);
      } else if (/\.(txt|csv)$/i.test(f)) t = limpar(fs.readFileSync(f, 'utf8'));
      else throw new Error(`formato de ${nome} que só o Claude lê`);
      textos.push({ nome, completo: t, texto: t.length > MAX_TEXTO ? t.slice(0, MAX_TEXTO) + '\n[... texto cortado ...]' : t });
    }
    return { textos, imagens };
  }

  function montar(entrada, textos, comImagem) {
    const aviso = comImagem
      ? 'AVISO: a(s) imagem(ns) já está(ão) anexada(s) a esta mensagem; não tente abrir arquivos nem executar comandos.'
      : 'AVISO: você não tem ferramentas; o conteúdo do(s) arquivo(s) já foi lido e está no fim desta mensagem. Não tente abrir arquivos.';
    const corpo = textos.map((t) => `\n\n=== Conteúdo de ${t.nome} (texto extraído do arquivo) ===\n${t.texto}\n=== fim de ${t.nome} ===`).join('');
    return `${aviso}\n\n${entrada}${corpo}`;
  }

  async function viaReserva(o, tipo) {
    const ex = externa();
    if (!ex) throw new Error('a IA de reserva ainda não está pronta');
    if (tipo === 'web') {
      // desligado por padrão: ver o cabeçalho do arquivo (a busca do ChatGPT não dá para travar contra comandos no computador)
      if (cfg.reservaComInternet !== true) throw new Error('pesquisa na internet pelo ChatGPT está desligada (fica com o Claude)');
      if (!ex.temCodex()) throw new Error('sem o ChatGPT (Codex) para pesquisar na internet');
      log('arquivos: pesquisa na internet pelo ChatGPT (o DeepSeek não navega)');
      return ex.codexArquivos(o.entrada, o.sistema, { busca: true, timeoutMs: o.timeoutMs, sinal: o.sinal });
    }
    const { textos, imagens } = await lerArquivos(o);
    // "Transcreva por inteiro o arquivo X": o texto já foi extraído, é só devolvê-lo (mais rápido, exato e de graça)
    if (!imagens.length && textos.length === 1 && /^\s*transcreva por inteiro\b/i.test(o.entrada)) return textos[0].completo;
    if (imagens.length) {
      if (!ex.temCodex()) throw new Error('sem o ChatGPT (Codex) para ver a imagem');
      log(`arquivos: ${imagens.length} imagem(ns) pelo ChatGPT (o DeepSeek não vê imagem)${textos.length ? ' + texto de PDF' : ''}`);
      return ex.codexArquivos(montar(o.entrada, textos, true), o.sistema, { imagens, timeoutMs: o.timeoutMs, sinal: o.sinal });
    }
    log(`arquivos: texto lido aqui (${textos.reduce((a, t) => a + t.texto.length, 0)} caracteres) e enviado só como texto`);
    return ex.reserva(montar(o.entrada, textos, false), o.sistema, null, { maxTokens: 8000 });
  }

  async function perguntar(o, viaEstacao) {
    const tipo = o && o.ferramentas ? classificar(o.ferramentas) : null;
    if (!tipo || !ligado()) return viaEstacao(o);
    if (!reservaPrimeiro()) {
      try { return await viaEstacao(o); }
      catch (e) { if (!e.limiteUso) throw e; log('arquivos: o Claude acabou de bater o limite; tentando sem ele'); }
    }
    try { return await viaReserva(o, tipo); }
    catch (e) {
      if (e.cancelado) throw e;
      log(`arquivos: sem o Claude não deu (${e.message}); voltando para o Claude`);
      return viaEstacao(o); // se ele estiver no limite, o erro de limite sobe e o pedido espera, como antes
    }
  }

  return { perguntar, classificar, arquivosCitados };
}

module.exports = { criarIAArquivos, classificar, arquivosCitados, extrairPdfPadrao, acharPdftotext };
