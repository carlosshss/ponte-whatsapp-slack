'use strict';

const { randomUUID } = require('node:crypto');

function criarCaixaAvisos(estadoAvisos, salvarEstado, agora = Date.now) {
  const conhecidos = new WeakMap();
  function idDe(item) {
    if (!item.id && !conhecidos.has(item)) conhecidos.set(item, randomUUID());
    return item.id || conhecidos.get(item);
  }
  function listar() {
    const itens = Array.isArray(estadoAvisos.historicoEntrega) ? estadoAvisos.historicoEntrega : [];
    return itens.slice(-120).reverse().map((i) => {
      const adiadoAte = Number(i.adiadoAte) || null;
      let caixa = i.caixa || 'nova';
      if (caixa === 'adiada' && adiadoAte <= agora()) caixa = 'nova';
      return {
        id: idDe(i), em: i.em, situacao: i.situacao,
        tipos: Array.isArray(i.tipos) ? i.tipos : [], privado: !!i.privado, quantidade: i.quantidade,
        texto: typeof i.texto === 'string' ? i.texto : null,
        caixa, entregueEm: Number(i.entregueEm) || null, adiadoAte: caixa === 'adiada' ? adiadoAte : null,
      };
    });
  }
  function mover(id, acao) {
    const itens = Array.isArray(estadoAvisos.historicoEntrega) ? estadoAvisos.historicoEntrega : [];
    const item = itens.find((i) => idDe(i) === id);
    if (!item || !['lida', 'arquivada', 'adiada', 'resolvida', 'nova'].includes(acao)) return false;
    // Fixa o ID do registro alterado sem modificar o recibo de transporte.
    const campos = ['id','caixa','adiadoAte'];
    const anterior = campos.map(k=>[k,Object.hasOwn(item,k),item[k]]);
    item.id = idDe(item);
    item.caixa = acao;
    item.adiadoAte = acao === 'adiada' ? agora() + 3600000 : null;
    try { if (salvarEstado(true) === false) throw new Error('Armazenamento indisponível.'); }
    catch (e) {
      for (const [k,existia,v] of anterior) { if(existia) item[k]=v; else delete item[k]; }
      throw e;
    }
    return true;
  }
  return { listar, mover };
}

module.exports = { criarCaixaAvisos };
