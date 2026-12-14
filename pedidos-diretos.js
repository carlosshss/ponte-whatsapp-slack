'use strict';
const { createHash } = require('node:crypto');
const ROTULO = { fila: 'na fila', rodando: 'processando', encerrado: 'processamento encerrado; confira a resposta', falhou: 'erro; confira antes de repetir', cancelado: 'cancelado antes de executar', interrompido: 'interrompido; confira antes de repetir', parcial: 'parcial; confira o resultado de cada etapa', nao_executado: 'nenhuma ação executada', aguardando_autorizacao: 'aguarda autorização; consulte autorizações pendentes' };
function criarPedidosDiretos({ estado, salvarEstado = () => {}, log = () => {}, agora = Date.now, esperaAviso = 3000, limiteFila = 12 } = {}) {
  const E = estado.pedidosDiretos ||= { seq: 0, itens: [] };
  E.itens ||= [];
  const fila = [];
  let rodando = false;
  const chave = (canal) => createHash('sha256').update(String(canal || '')).digest('hex');
  const salvar = () => { try { salvarEstado(); } catch { log('! pedidos diretos: não gravei os metadados'); } };
  function marcar(i, situacao) { i.situacao = situacao; i.em = agora(); if(situacao==='rodando')i.iniciouEm=i.em; else if(!['fila','rodando'].includes(situacao))i.terminouEm=i.em; salvar(); }
  // Nunca repete operações potencialmente já executadas antes de uma queda.
  for (const i of E.itens) if (i.situacao === 'fila' || i.situacao === 'rodando') marcar(i, 'interrompido');
  async function bombear() {
    if (rodando) return;
    rodando = true;
    try {
      while (fila.length) {
        const j = fila.shift();
        if (j.item.situacao !== 'fila') { clearTimeout(j.timer); j.ok(null); continue; }
        marcar(j.item, 'rodando');
        try { const r = await j.executar(j.responder); marcar(j.item, ['interrompido','parcial','falhou','nao_executado','aguardando_autorizacao'].includes(r?.situacao) ? r.situacao : 'encerrado'); j.ok(r); }
        catch (e) { marcar(j.item, 'falhou'); j.falha(e); }
        finally { clearTimeout(j.timer); }
      }
    } finally { rodando = false; }
  }
  function adicionar(canal, executar, responder) {
    if (fila.length >= limiteFila) return Promise.resolve(responder('A fila de pedidos está cheia. Consulte *pedidos whatsapp* e cancele um pedido em espera ou tente mais tarde. Não executei este pedido.'));
    const item = { id: 'W' + (++E.seq), dono: chave(canal), situacao: 'fila', criadoEm: agora(), em: agora() };
    E.itens.push(item);
    while (E.itens.length > 40) { const pos = E.itens.findIndex((i) => !['fila', 'rodando'].includes(i.situacao)); if (pos < 0) break; E.itens.splice(pos, 1); }
    salvar();
    return new Promise((ok, falha) => {
      const responderMedido=async texto=>{const r=await responder(texto);if(item.primeiraRespostaEm==null&&r!==false&&r!=='mudo'&&r!=='em espera'&&r?.entregue!==false){item.primeiraRespostaEm=agora();salvar();}return r;};
      const j = { item, executar, ok, falha, responder: responderMedido };
      j.timer = setTimeout(() => {
        if (['fila', 'rodando'].includes(item.situacao)) Promise.resolve().then(() => responderMedido('⏳ Pedido *' + item.id + '* ' + ROTULO[item.situacao] + '. Consulte *pedidos whatsapp*.')).catch(() => {});
      }, esperaAviso);
      j.timer.unref?.();
      fila.push(j);
      void bombear();
    });
  }
  function comando(texto, canal) {
    const t = String(texto || '').trim().toLowerCase().replace(/[?!.]+$/, '');
    if (/^(ajuda whatsapp|como usar whatsapp)$/.test(t)) return '*O que posso fazer pelo WhatsApp*\n\n*Consultas*\n• quanto gastei hoje?\n• o que vence esta semana?\n• agenda de amanhã (ou agenda amanhã)\n\n*Tarefas*\n• pedidos whatsapp — acompanhar\n• pedido Wn — consultar\n• cancelar pedido Wn — cancelar antes de iniciar\n• pesquisas — relatórios em andamento\n\n*Documentos e conversa*\n• envie arquivo com legenda ler, resumir, investigar ou guardar\n• nova conversa — limpar contexto recente\n• autorizações pendentes — conferir exclusões\n\n*Menus*\n• menu dinheiro, menu compras, menu agenda\n• opções — alternativa por texto\n\nVocê também pode escrever naturalmente. Algumas operações exigem autorização explícita.';
    const meus = E.itens.filter((i) => i.dono === chave(canal));
    const linha = (i) => '• *' + i.id + '* — ' + (ROTULO[i.situacao] || 'desconhecido');
    if (t === 'pedidos whatsapp') return meus.length ? '*Pedidos recentes do WhatsApp*\n' + meus.slice(-8).reverse().map(linha).join('\n') + '\nPara cancelar um pedido na fila: *cancelar pedido Wn*.' : 'Nenhum pedido direto recente.';
    const m = t.match(/^(cancelar pedido|pedido)\s+(w\d+)$/);
    if (!m) return null;
    const item = meus.find((i) => i.id.toLowerCase() === m[2]);
    if (!item) return 'Não encontrei esse pedido nesta conversa.';
    if (m[1] === 'pedido') return linha(item);
    if (item.situacao !== 'fila') return linha(item) + '\nSó é possível cancelar antes de iniciar. Confira o resultado antes de repetir.';
    const pos = fila.findIndex((j) => j.item === item);
    if (pos < 0) return 'Não foi possível confirmar o cancelamento.';
    const [j] = fila.splice(pos, 1);
    clearTimeout(j.timer); marcar(item, 'cancelado'); j.ok(null);
    return '✅ Pedido *' + item.id + '* cancelado antes de executar.';
  }
  return { adicionar, comando };
}
module.exports = { criarPedidosDiretos };
