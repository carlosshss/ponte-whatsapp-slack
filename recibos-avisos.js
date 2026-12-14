'use strict';

const { createHash } = require('node:crypto');

function criarRecibosAvisos(A, salvarEstado) {
  const recentes = new Map();
  const chave = (id, destino) => createHash('sha256').update(JSON.stringify([id, destino])).digest('hex');
  function aplicar(item, em) {
    if (!item.entregueEm) { item.entregueEm = em; salvarEstado(); }
  }
  function vincular(item, id, destino) {
    if (!id || !destino) return;
    const h = item.transporte = chave(id, destino);
    if (recentes.has(h)) { aplicar(item, recentes.get(h)); recentes.delete(h); }
    else salvarEstado();
  }
  function receber(id, destino) {
    if (!id || !destino) return;
    const h = chave(id, destino), em = Date.now();
    const item = A.historicoEntrega?.find((r) => r.transporte === h);
    if (item) aplicar(item, em);
    else {
      recentes.set(h, em);
      if (recentes.size > 120) recentes.delete(recentes.keys().next().value);
    }
  }
  return { vincular, receber };
}
module.exports = { criarRecibosAvisos };
