'use strict';
const { createHash } = require('node:crypto');
const ROTULO_TIPO = Object.freeze({ pedido: 'Pedido', audio: 'Áudio', nota: 'Nota fiscal', produto: 'Foto de produto', refeicao: 'Foto de refeição', documento: 'Documento' });
const ROTULO = { fila: 'na fila', rodando: 'processando', encerrado: 'processamento encerrado; confira a resposta', falhou: 'erro; confira antes de repetir', cancelado: 'cancelado antes de executar', interrompido: 'interrompido; confira antes de repetir', parcial: 'parcial; confira o resultado de cada etapa', nao_executado: 'nenhuma ação executada', aguardando_autorizacao: 'aguarda autorização; consulte autorizações pendentes' };
function criarPedidosDiretos({ estado, salvarEstado = () => {}, log = () => {}, agora = Date.now, esperaAviso = 3000, limiteFila = 12 } = {}) {
  const E = estado.pedidosDiretos ||= { seq: 0, itens: [] };
  E.itens ||= [];
  const fila = [];
  let rodando = false;
  const chave = (canal) => createHash('sha256').update(String(canal || '')).digest('hex');
  const salvar = (imediato = false) => {
    try { salvarEstado(imediato); return true; }
    catch { log('! pedidos diretos: não gravei os metadados'); return false; }
  };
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
        try {
          // O identificador chega ao disco antes de a rotina produzir efeitos.
          if (j.item.mensagem && !salvar(true)) {
            marcar(j.item, 'nao_executado');
            await j.responder('Não consegui registrar o pedido. A operação ficou sem execução.');
            j.ok(null);
            continue;
          }
          const r = await j.executar(j.responder);
          const situacao = ['interrompido', 'parcial', 'falhou', 'nao_executado', 'aguardando_autorizacao'].includes(r?.situacao) ? r.situacao : 'encerrado';
          marcar(j.item, situacao);
          j.ok(r);
        }
        catch (e) { marcar(j.item, 'falhou'); j.falha(e); }
        finally { clearTimeout(j.timer); }
      }
    } finally { rodando = false; }
  }
  function adicionar(canal, executar, responder, { tipo = 'pedido', mensagemId = null } = {}) {
    if (!Object.hasOwn(ROTULO_TIPO, tipo)) tipo = 'pedido';
    const dono = chave(canal);
    const mensagem = mensagemId ? chave(JSON.stringify([dono, tipo, mensagemId])) : null;
    if (mensagem && E.itens.some((i) => i.mensagem === mensagem)) return Promise.resolve(null);
    if (fila.length >= limiteFila) return Promise.resolve(responder('A fila de pedidos está cheia. Consulte *pedidos whatsapp* e cancele um pedido em espera ou tente mais tarde. Não executei este pedido.'));
    const item = { id: 'W' + (++E.seq), dono, tipo, ...(mensagem ? { mensagem } : {}), situacao: 'fila', criadoEm: agora(), em: agora() };
    E.itens.push(item);
    while (E.itens.length > 40) { const pos = E.itens.findIndex((i) => !['fila', 'rodando'].includes(i.situacao)); if (pos < 0) break; E.itens.splice(pos, 1); }
    salvar();
    return new Promise((ok, falha) => {
      const responderMedido=async texto=>{const r=await responder(texto);if(item.primeiraRespostaEm==null&&r!==false&&r!=='mudo'&&r!=='em espera'&&r?.entregue!==false){item.primeiraRespostaEm=agora();salvar();}return r;};
      const j = { item, executar, ok, falha, responder: responderMedido };
      j.timer = setTimeout(() => {
        if (['fila', 'rodando'].includes(item.situacao)) Promise.resolve().then(() => responderMedido(
          '⏳ ' + ROTULO_TIPO[tipo] + ' *' + item.id + '* ' + ROTULO[item.situacao] + '. Consulte *pedido ' + item.id + '*.',
        )).catch(() => {});
      }, esperaAviso);
      j.timer.unref?.();
      fila.push(j);
      void bombear();
    });
  }
  function cancelarItem(item) {
    if (!item || item.situacao !== 'fila') return false;
    const pos = fila.findIndex((j) => j.item === item);
    if (pos < 0) return false;
    const [j] = fila.splice(pos, 1);
    clearTimeout(j.timer);
    marcar(item, 'cancelado');
    j.ok(null);
    return true;
  }

  function comando(texto, canal) {
    const t = String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/[?!.]+$/, '');
    if (/^(ajuda whatsapp|como usar whatsapp)$/.test(t)) return '*O que posso fazer pelo WhatsApp*\n\n*Consultas*\n• quanto gastei hoje?\n• o que vence esta semana?\n• agenda de amanhã (ou agenda amanhã)\n\n*Tarefas*\n• pedidos whatsapp — acompanhar\n• pedido Wn — consultar\n• cancelar pedido Wn — cancelar antes de iniciar\n• pesquisas — relatórios em andamento\n\n*Documentos e conversa*\n• envie arquivo com legenda ler, resumir, investigar ou guardar\n• nova conversa — limpar contexto recente\n• autorizações pendentes — conferir exclusões\n\n*Menus*\n• menu dinheiro, menu compras, menu agenda\n• opções — alternativa por texto\n\nVocê também pode escrever naturalmente. Algumas operações exigem autorização explícita.';
    const meus = E.itens.filter((i) => i.dono === chave(canal));
    const linha = (i) => '• *' + i.id + '* · ' + (ROTULO_TIPO[i.tipo] || 'Pedido') + ' · ' + (ROTULO[i.situacao] || 'desconhecido');
    if (/^(?:pedidos (?:do )?whatsapp|meus pedidos whatsapp|acompanhar pedidos)$/.test(t)) return meus.length ? '*Pedidos recentes do WhatsApp*\n' + meus.slice(-8).reverse().map(linha).join('\n') + '\nPara cancelar um pedido na fila: *cancelar pedido Wn*.' : 'Nenhum pedido direto recente.';
    const m = t.match(/^(cancelar pedido|cancela pedido|pedido|status (?:do )?pedido)\s+(w\d+)$/);
    if (!m) return null;
    const item = meus.find((i) => i.id.toLowerCase() === m[2]);
    if (!item) return 'Não encontrei esse pedido nesta conversa.';
    if (m[1] === 'pedido' || m[1].startsWith('status')) return linha(item);
    if (item.situacao !== 'fila') return linha(item) + '\nSó é possível cancelar antes de iniciar. Confira o resultado antes de repetir.';
    if (!cancelarItem(item)) return 'Não foi possível confirmar o cancelamento.';
    return '✅ Pedido *' + item.id + '* cancelado antes de executar.';
  }
  return { adicionar, comando, cancelarPeloPainel: (id) => cancelarItem(E.itens.find((i) => i.id === id)) };
}
module.exports = { criarPedidosDiretos, ROTULO_TIPO };
