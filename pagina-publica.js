'use strict';

const dns = require('node:dns').promises;
const https = require('node:https');
const { isIP } = require('node:net');

function enderecoPublico(ip) {
  if (isIP(ip) === 4) {
    const [a, b, c] = ip.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  if (isIP(ip) !== 6) return false;
  const [a, b] = ip.split(':').map((p) => parseInt(p || '0', 16));
  return (a & 0xe000) === 0x2000 && a !== 0x2002 && a !== 0x3fff &&
    !(a === 0x2001 && (b <= 0x1ff || b === 0xdb8));
}

async function buscarPagina(url, redirecionamentos = 3, timeoutMs = 20000) {
  const sinal = AbortSignal.timeout(timeoutMs);
  async function buscar(alvo, faltam) {
    const u = new URL(alvo);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) throw new Error('URL de oferta inválida');
    const nome = u.hostname.replace(/^\[|\]$/g, '');
    const ips = isIP(nome) ? [{ address: nome, family: isIP(nome) }] : await dns.lookup(nome, { all: true });
    if (!ips.length || ips.some(({ address }) => !enderecoPublico(address))) throw new Error('destino fora da internet pública');
    sinal.throwIfAborted();
    const lookup = (_host, op, cb) => {
      if (op.all) return cb(null, ips);
      cb(null, ips[0].address, ips[0].family);
    };
    return new Promise((ok, falha) => {
      const req = https.get(u, { lookup, agent: false, signal: sinal, headers: { 'user-agent': 'Ponte/1.0', 'accept-language': 'pt-BR' } }, (res) => {
        res.on('error', falha);
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && faltam > 0) {
          res.destroy();
          return Promise.resolve().then(() => buscar(new URL(res.headers.location, u).href, faltam - 1)).then(ok, falha);
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.destroy();
          return falha(new Error('anúncio respondeu HTTP ' + res.statusCode));
        }
        const blocos = [];
        let bytes = 0;
        res.on('data', (bloco) => {
          const restante = 2e6 - bytes;
          blocos.push(bloco.subarray(0, restante));
          bytes += bloco.length;
          if (bytes >= 2e6) {
            ok(Buffer.concat(blocos).toString('utf8'));
            res.destroy();
          }
        });
        res.on('end', () => ok(Buffer.concat(blocos).toString('utf8')));
      });
      req.on('error', falha);
    });
  }
  // A resolução do sistema não aceita AbortSignal. O mesmo relógio limita DNS e requisições.
  return new Promise((ok, falha) => {
    const cancelar = () => falha(sinal.reason);
    sinal.addEventListener('abort', cancelar, { once: true });
    buscar(url, redirecionamentos).then(ok, falha).finally(() => sinal.removeEventListener('abort', cancelar));
  });
}

module.exports = { buscarPagina };
