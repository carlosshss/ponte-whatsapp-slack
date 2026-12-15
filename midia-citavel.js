'use strict';
// Cópia curta (7 dias) dos arquivos que o dono manda no número de avisos, pelo id da mensagem.
// Serve para quando ele responde CITANDO um arquivo antigo e o WhatsApp não entrega a mídia de novo.
// Arquivos só do dono, com permissão 0600; nada sai do aparelho.
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');

const PRAZO = 7 * 24 * 3600000;
const LIMITE = 20 * 1024 * 1024;
const MAX_ARQUIVOS = 300;

function criarMidiaCitavel(pasta, { agora = () => Date.now() } = {}) {
  const nomeDe = (id) => createHash('sha256').update(String(id)).digest('hex').slice(0, 40);
  function limpar() {
    let itens;
    try { itens = fs.readdirSync(pasta).filter((f) => f.endsWith('.json')); } catch { return; }
    const lidos = itens.map((f) => { try { return { f, em: JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8')).em || 0 }; } catch { return { f, em: 0 }; } })
      .sort((a, b) => b.em - a.em);
    lidos.forEach((x, i) => {
      if (i >= MAX_ARQUIVOS || agora() - x.em > PRAZO) {
        for (const ext of ['.json', '.bin']) fs.rmSync(path.join(pasta, x.f.replace(/\.json$/, ext)), { force: true });
      }
    });
  }
  function guardar(id, media) {
    try {
      if (!id || !media?.data) return false;
      const buf = Buffer.from(media.data, 'base64');
      if (!buf.length || buf.length > LIMITE) return false;
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      const n = nomeDe(id);
      fs.writeFileSync(path.join(pasta, n + '.bin'), buf, { mode: 0o600 });
      fs.writeFileSync(path.join(pasta, n + '.json'), JSON.stringify({ em: agora(), mimetype: String(media.mimetype || ''), filename: media.filename || null }), { mode: 0o600 });
      limpar();
      return true;
    } catch { return false; }
  }
  function ler(id) {
    try {
      const n = nomeDe(id);
      const info = JSON.parse(fs.readFileSync(path.join(pasta, n + '.json'), 'utf8'));
      if (agora() - (info.em || 0) > PRAZO) return null;
      return { mimetype: info.mimetype, filename: info.filename, data: fs.readFileSync(path.join(pasta, n + '.bin')).toString('base64') };
    } catch { return null; }
  }
  return { guardar, ler };
}

/** Procura no catálogo de documentos já lidos (documentos.json + documentos-arquivos/) pelo id da mensagem. */
function doCatalogo(arquivoCatalogo, id) {
  try {
    if (!arquivoCatalogo || !id || String(id).length < 8) return null;
    const cat = JSON.parse(fs.readFileSync(arquivoCatalogo, 'utf8'));
    const alvo = String(id);
    const chave = Object.keys(cat).find((k) => (k === alvo || k.split('_').includes(alvo)) && cat[k]?.original);
    if (!chave) return null;
    const it = cat[chave];
    const original = path.basename(String(it.original));
    const buf = fs.readFileSync(path.join(path.dirname(arquivoCatalogo), 'documentos-arquivos', original));
    return { mimetype: it.tipo || '', filename: it.arquivo || original, data: buf.toString('base64') };
  } catch { return null; }
}

module.exports = { criarMidiaCitavel, doCatalogo };
