'use strict';
/**
 * Adaptador: transforma o JSON da estação WhatsApp no objeto que os tratadores da ponte
 * já conhecem (o contrato do whatsapp-web.js). É a peça que permite extrair o WhatsApp
 * sem reescrever os tratadores.
 *
 * Contrato levantado na auditoria: id._serialized / id.id / id.remote, fromMe, type, body,
 * timestamp, from, to, hasMedia, hasQuotedMsg, _data, author, vCards, isForwarded e os
 * métodos downloadMedia(), getQuotedMessage(), getChat(), getContact().
 */

/** p: payload da estação. zap: cliente com baixarMidia/citada/getChatById/getContactById. */
function adaptarMensagem(p, zap) {
  if (!p) return null;
  const idCurto = p.idCurto || String(p.id || '').split('_')[0];
  return {
    id: { _serialized: p.id || '', id: idCurto, remote: p.chat || '' },
    from: p.deMim ? undefined : (p.chat || undefined),
    to: p.deMim ? (p.chat || undefined) : undefined,
    fromMe: !!p.deMim,
    type: p.tipo || '',
    body: p.texto || '',
    timestamp: p.ts || 0,
    hasMedia: !!p.temMidia,
    hasQuotedMsg: !!p.citada,
    isForwarded: !!p.encaminhada,
    _data: p.dados || {},
    author: p.autor || '',
    vCards: p.vcards || [],
    downloadMedia: () => zap.baixarMidia(p.id),
    getQuotedMessage: async () => {
      const r = await zap.citada(p.id);
      return r ? adaptarMensagem(r, zap) : null;
    },
    getChat: async () => adaptarChat(await zap.getChatById(p.chat), zap),
    getContact: () => zap.getContactById(p.chat),
  };
}

function adaptarChat(c, zap) {
  if (!c) return null;
  return {
    id: { _serialized: c.id, user: String(c.id || '').split('@')[0] },
    name: c.nome || '',
    isGroup: !!c.grupo,
    timestamp: c.timestamp,
    fetchMessages: ({ limit } = {}) => zap.getMensagens(c.id, limit || 10).then((ms) => ms.map((x) => adaptarMensagem(x, zap))),
  };
}

module.exports = { adaptarMensagem, adaptarChat };
