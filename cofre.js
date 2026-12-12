// Cofre local: o que você pede no grupo para salvar (senha, número, documento,
// ingresso...) fica só neste PC, na pasta "cofre".
// - Textos (senhas, números, anotações) ficam em cofre\itens.enc, criptografados
//   (AES-256-GCM) com uma chave protegida pelo Windows (DPAPI): só a sua conta
//   de usuário neste PC consegue abrir.
// - No celular não existe DPAPI: a chave fica FORA da pasta do projeto
//   (~/.ponte-chave/cofre.key, só o dono lê). Assim, copiar ou fazer backup da
//   pasta da ponte não leva a chave junto. Quem entrar no Termux ainda consegue abrir.
// - Arquivos (PDF, imagem, ingresso) ficam em cofre\arquivos, para abrir no PC.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

function dpapi(acao, base64) {
  // No Windows a chave é protegida pelo DPAPI (só a conta do usuário abre).
  // No S20/Linux não existe DPAPI: a proteção é a permissão 0600, na área privada do
  // Termux, longe dos dados. O conteúdo continua cifrado em AES-GCM.
  if (process.platform !== 'win32') return base64;
  // acao: 'Protect' ou 'Unprotect' (conta do usuário atual)
  const script = 'Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); ' +
    `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${acao}($b,$null,'CurrentUser'))`;
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script],
    { input: base64, encoding: 'utf8', windowsHide: true }).trim();
}

function nomeSeguro(nome) {
  return String(nome || 'arquivo').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 100) || 'arquivo';
}

function criarCofre({ pasta, log, arquivoChave = null }) {
  const CHAVE_ANTIGA = path.join(pasta, 'chave.dpapi');
  const ARQ_CHAVE = arquivoChave || (process.platform === 'win32' ? CHAVE_ANTIGA : path.join(os.homedir(), '.ponte-chave', 'cofre.key'));
  const ARQ_ITENS = path.join(pasta, 'itens.enc');
  const PASTA_ARQ = path.join(pasta, 'arquivos');
  let chave = null;
  let itens = null;

  function decifrar(k) {
    const b = fs.readFileSync(ARQ_ITENS);
    const dec = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(0, 12));
    dec.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([dec.update(b.subarray(28)), dec.final()]).toString('utf8'));
  }

  /** Tira a chave de dentro da pasta do cofre. Só apaga a antiga depois de provar que a nova abre os itens. */
  function mudarChaveDeLugar() {
    if (ARQ_CHAVE === CHAVE_ANTIGA || fs.existsSync(ARQ_CHAVE) || !fs.existsSync(CHAVE_ANTIGA)) return;
    fs.mkdirSync(path.dirname(ARQ_CHAVE), { recursive: true, mode: 0o700 });
    const tmp = ARQ_CHAVE + '.tmp';
    fs.writeFileSync(tmp, fs.readFileSync(CHAVE_ANTIGA), { mode: 0o600 });
    if (fs.existsSync(ARQ_ITENS)) decifrar(Buffer.from(dpapi('Unprotect', fs.readFileSync(tmp, 'utf8')), 'base64')); // lança erro se não abrir
    fs.renameSync(tmp, ARQ_CHAVE);
    fs.rmSync(CHAVE_ANTIGA);
    log('cofre: a chave saiu da pasta do cofre (' + ARQ_CHAVE + ')');
  }

  function abrirChave() {
    if (chave) return chave;
    fs.mkdirSync(PASTA_ARQ, { recursive: true });
    mudarChaveDeLugar();
    if (!fs.existsSync(ARQ_CHAVE) && fs.existsSync(ARQ_ITENS)) throw new Error('a chave do cofre não está neste aparelho; não criei outra para não perder os itens');
    fs.mkdirSync(path.dirname(ARQ_CHAVE), { recursive: true, mode: 0o700 });
    if (fs.existsSync(ARQ_CHAVE)) {
      chave = Buffer.from(dpapi('Unprotect', fs.readFileSync(ARQ_CHAVE, 'utf8')), 'base64');
    } else {
      chave = crypto.randomBytes(32);
      fs.writeFileSync(ARQ_CHAVE, dpapi('Protect', chave.toString('base64')), { mode: 0o600 });
      log('cofre: criado em ' + pasta);
    }
    return chave;
  }

  function carregar() {
    if (itens) return itens;
    abrirChave();
    if (!fs.existsSync(ARQ_ITENS)) return (itens = []);
    return (itens = decifrar(chave));
  }

  function gravar() {
    const iv = crypto.randomBytes(12);
    const enc = crypto.createCipheriv('aes-256-gcm', abrirChave(), iv);
    const dados = Buffer.concat([enc.update(JSON.stringify(itens), 'utf8'), enc.final()]);
    const tmp = ARQ_ITENS + '.tmp';
    fs.writeFileSync(tmp, Buffer.concat([iv, enc.getAuthTag(), dados]));
    fs.renameSync(tmp, ARQ_ITENS);
  }

  function novoId() {
    const usados = new Set(carregar().map((i) => i.id));
    let n = carregar().length + 1;
    while (usados.has(String(n))) n++;
    return String(n);
  }

  return {
    pasta,

    /** Lista para o Sonnet escolher: só id, tipo, título e se tem arquivo (nunca o conteúdo). */
    resumo() {
      return carregar().map((i) => ({ id: i.id, tipo: i.tipo, titulo: i.titulo, arquivos: i.arquivos.length, criado: i.criado }));
    },

    /** arquivos: [{ nome, mimetype, buffer }] */
    salvar({ tipo, titulo, conteudo }, arquivos = []) {
      const lista = carregar();
      const id = novoId();
      const salvos = [];
      for (const a of arquivos) {
        const nome = `${id}-${nomeSeguro(a.nome)}`;
        fs.writeFileSync(path.join(PASTA_ARQ, nome), a.buffer);
        salvos.push({ nome: nomeSeguro(a.nome), arquivo: nome, mimetype: a.mimetype || 'application/octet-stream' });
      }
      const item = { id, tipo, titulo, conteudo: conteudo || '', arquivos: salvos, criado: new Date().toISOString() };
      lista.push(item);
      gravar();
      log(`cofre: salvo #${id} (${tipo}${salvos.length ? `, ${salvos.length} arquivo(s)` : ''})`);
      return item;
    },

    /** Item completo, com o caminho de cada arquivo. */
    pegar(id) {
      const i = carregar().find((x) => x.id === String(id));
      if (!i) return null;
      return { ...i, arquivos: i.arquivos.map((a) => ({ ...a, caminho: path.join(PASTA_ARQ, a.arquivo) })) };
    },

    apagar(id) {
      const lista = carregar();
      const k = lista.findIndex((x) => x.id === String(id));
      if (k < 0) return null;
      const [i] = lista.splice(k, 1);
      for (const a of i.arquivos) fs.rm(path.join(PASTA_ARQ, a.arquivo), { force: true }, () => {});
      gravar();
      log(`cofre: apagado #${i.id}`);
      return i;
    },
  };
}

module.exports = { criarCofre };
