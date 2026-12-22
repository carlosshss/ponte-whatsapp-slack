'use strict';
// A estação anuncia "pronto" pela partida (status), pelo evento 'conectado' e pela conferência de 30 s:
// a ponte só pode receber UM 'ready' por conexão (o handler dela refaz contatos, leituras e o agente).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { conectarEstacao } = require('./whatsapp-estacao');

test('ready não é emitido duas vezes para a mesma conexão e volta depois de uma queda', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'estacao-'));
  fs.mkdirSync(path.join(base, 'zap'));
  fs.writeFileSync(path.join(base, 'zap', 'token.txt'), 'x');
  let seq = 0; const eventos = [];
  const emitir = (tipo, dados = {}) => eventos.push({ seq: ++seq, tipo, dados });
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    if (u.pathname === '/status') return res.end(JSON.stringify({ pronto: true, numero: '5511999990000', eventos: seq }));
    if (u.pathname === '/eventos') {
      const desde = Number(u.searchParams.get('desde'));
      const novos = eventos.filter((e) => e.seq > desde);
      if (novos.length) return res.end(JSON.stringify({ seq, eventos: novos }));
      return setTimeout(() => res.end(JSON.stringify({ seq, eventos: [] })), 50);
    }
    res.end('{}');
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.ZAP_URL = 'http://127.0.0.1:' + srv.address().port;
  t.after(() => { srv.close(); delete process.env.ZAP_URL; fs.rmSync(base, { recursive: true, force: true }); });
  const wa = await conectarEstacao({ base });
  let readys = 0;
  wa.on('ready', () => { readys++; });
  await wa.initialize(); // status.pronto -> 1
  emitir('conectado', { numero: '5511999990000' }); // anúncio repetido do mesmo fato
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(readys, 1);
  emitir('desconectado', { motivo: 'x' });
  emitir('conectado', { numero: '5511999990000' });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(readys, 2);
  await wa.destroy();
});
