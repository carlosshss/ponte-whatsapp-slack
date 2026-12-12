// Formatos de mensagem do WhatsApp que a ponte sabe ler.
// Fontes (documentação oficial, não varredura de conversas):
//  - whatsapp-web.js MessageTypes (node_modules/whatsapp-web.js/src/util/Constants.js)
//  - Meta WhatsApp Cloud API: interactive.type = button | list | product | product_list |
//    catalog_message | flow | cta_url | location_request_message | address_message |
//    call_permission_request; templates (hsm) com botões QUICK_REPLY, URL, PHONE_NUMBER,
//    COPY_CODE, VOICE_CALL, FLOW, OTP.
// Cada tipo diz: o que mostrar como texto e se dá para responder pelo WhatsApp Web.

'use strict';

/** Tipos conhecidos do whatsapp-web.js e como tratar cada um. */
const TIPOS = {
  chat: 'texto',
  audio: 'midia', ptt: 'midia', image: 'midia', video: 'midia', document: 'midia', sticker: 'midia', album: 'midia',
  location: 'localizacao',
  vcard: 'contato', multi_vcard: 'contato',
  list: 'menu', buttons: 'menu', interactive: 'menu', native_flow: 'menu', hsm: 'menu', template: 'menu',
  list_response: 'resposta', buttons_response: 'resposta', template_button_reply: 'resposta', interactive_response: 'resposta',
  poll_creation: 'enquete',
  order: 'comercio', product: 'comercio', payment: 'comercio',
  groups_v4_invite: 'convite',
  scheduled_event_creation: 'evento',
  // sem conteúdo para o agente
  revoked: 'sistema', reaction: 'sistema', e2e_notification: 'sistema', notification: 'sistema',
  notification_template: 'sistema', gp2: 'sistema', group_notification: 'sistema', call_log: 'sistema',
  protocol: 'sistema', broadcast_notification: 'sistema', debug: 'sistema', ciphertext: 'sistema',
  pin_message: 'sistema', oversized: 'sistema', unknown: 'desconhecido',
};

const lerJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

/**
 * Varre os dados crus (_data) atrás de textos e opções. Entende:
 *  - buttonParamsJson (native flow): quick_reply, single_select (sections/rows), cta_url,
 *    cta_call, cta_copy, send_location, address_message, galaxy_message (formulário/Flow)
 *  - hydratedButtons / templateButtons (templates hsm): quickReplyButton, urlButton, callButton
 *  - interactivePayload (JSON cru do Cloud API): body/header/footer + action
 */
function extrair(dados) {
  const textos = [];
  const opcoes = []; // { tipo: 'botao'|'lista', rotulo, descricao }
  const links = [];
  let formulario = null;
  let pedeLocalizacao = false;
  const visto = new Set();
  const addTexto = (t) => { t = String(t || '').trim(); if (t && t.length > 1 && !visto.has(t) && !/^[A-Za-z0-9+/=]{60,}$/.test(t)) { visto.add(t); textos.push(t); } };
  const addOpcao = (tipo, rotulo, descricao = '') => {
    rotulo = String(rotulo || '').trim();
    if (rotulo && !opcoes.some((o) => o.rotulo === rotulo)) opcoes.push({ tipo, rotulo, descricao: String(descricao || '') });
  };
  const params = (nome, j) => {
    if (!j) return;
    if (j.flow_id || j.flow_token || j.flow_message_version || j.flow_cta || nome === 'galaxy_message') {
      formulario = j.flow_cta || j.display_text || 'abrir';
    } else if (Array.isArray(j.sections)) {
      for (const sec of j.sections) for (const r of sec.rows || []) if (r.title) addOpcao('lista', r.title, r.description);
    } else if (nome === 'cta_url' || j.url) {
      links.push(`${j.display_text || 'link'}: ${j.url || ''}`.trim());
    } else if (nome === 'cta_call' || j.phone_number) {
      links.push(`${j.display_text || 'ligar'}: ${j.phone_number || ''}`);
    } else if (nome === 'cta_copy' || j.copy_code) {
      links.push(`código para copiar: ${j.copy_code || ''}`);
    } else if (nome === 'send_location' || nome === 'location_request_message') {
      pedeLocalizacao = true;
    } else if (j.display_text || j.title) {
      addOpcao('botao', j.display_text || j.title);
    }
  };
  const CAMPO_TEXTO = /^(text|body|title|header|footer|caption|description|contentText|footerText|hydratedContentText|hydratedFooterText|hydratedTitleText|pollName)$/i;
  const varrer = (o, prof, chave) => {
    if (o == null || prof > 9) return;
    if (typeof o === 'string') {
      if (/^buttonParamsJson$/i.test(chave)) params('', lerJson(o));
      else if (/^interactivePayload$/i.test(chave)) varrer(lerJson(o), prof + 1, '');
      else if (CAMPO_TEXTO.test(chave)) addTexto(o);
      return;
    }
    if (Array.isArray(o)) { for (const x of o) varrer(x, prof + 1, chave); return; }
    if (typeof o !== 'object') return;
    // botão de native flow com nome conhecido
    if (typeof o.name === 'string' && typeof o.buttonParamsJson === 'string') params(o.name, lerJson(o.buttonParamsJson));
    // templates (hsm)
    if (o.quickReplyButton) addOpcao('botao', o.quickReplyButton.displayText);
    if (o.urlButton) links.push(`${o.urlButton.displayText || 'link'}: ${o.urlButton.url || ''}`);
    if (o.callButton) links.push(`${o.callButton.displayText || 'ligar'}: ${o.callButton.phoneNumber || ''}`);
    // Cloud API cru: action.buttons[].reply.title
    if (o.reply && o.reply.title) addOpcao('botao', o.reply.title);
    for (const [k, v] of Object.entries(o)) {
      if (/^(id|from|to|author|jpegThumbnail|thumbnail|mediaKey|directPath|deprecatedMms3Url|buttonParamsJson|quickReplyButton|urlButton|callButton|reply)$/i.test(k)) continue;
      if (/^(id|from|to)$/i.test(k)) continue;
      varrer(v, prof + 1, k);
    }
  };
  varrer(dados, 0, '');
  return { textos, opcoes, links, formulario, pedeLocalizacao };
}

/** Enquete (poll_creation): pergunta e opções. */
function descreverEnquete(dados) {
  const ops = (dados.pollOptions || []).map((o, i) => `${i + 1}. ${o.name || o.optionName || ''}`);
  return `[enquete: ${dados.pollName || ''}]${ops.length ? '\n' + ops.join('\n') : ''}\n(enquete: votar só pelo celular)`;
}

/**
 * Texto de uma mensagem que não é texto/mídia comum.
 * Devolve { texto, opcoes, formulario, conhecido }.
 *  - conhecido=false: tipo novo ou formato que não deu para ler → vira caso de autocorreção
 */
function descreverEspecial(dados) {
  if (!dados) return { texto: '', opcoes: [], formulario: null, conhecido: true };
  const tipo = String(dados.type || '');
  const classe = TIPOS[tipo];
  if (classe === 'enquete') return { texto: descreverEnquete(dados), opcoes: [], formulario: null, conhecido: true };
  if (classe === 'convite') return { texto: `[convite para o grupo "${dados.inviteGrupName || dados.inviteGroupName || ''}"]`, opcoes: [], formulario: null, conhecido: true };
  if (classe === 'evento') return { texto: `[evento: ${dados.name || dados.eventName || ''}${dados.description ? ' — ' + dados.description : ''}]`, opcoes: [], formulario: null, conhecido: true };
  if (classe === 'comercio') {
    const x = extrair(dados);
    return { texto: `[${{ order: 'pedido', product: 'produto', payment: 'pagamento' }[tipo]}${x.textos.length ? ': ' + x.textos.join(' — ') : ''}]`, opcoes: [], formulario: null, conhecido: true };
  }
  if (classe !== 'menu') return { texto: '', opcoes: [], formulario: null, conhecido: classe !== undefined && classe !== 'desconhecido' };

  const x = extrair(dados);
  const partes = [...x.textos];
  if (x.opcoes.length) {
    const lista = x.opcoes.some((o) => o.tipo === 'lista');
    x.opcoes.forEach((o, i) => partes.push(lista ? `${i + 1}. ${o.rotulo}${o.descricao ? ` — ${o.descricao}` : ''}` : ''));
    if (lista) partes.push('(menu: responda com o texto da opção)');
    else partes.push(`Botões: ${x.opcoes.map((o) => `[${o.rotulo}]`).join(' ')}`);
  }
  for (const l of x.links) partes.push(`[${l}]`);
  if (x.pedeLocalizacao) partes.push('[pede a LOCALIZAÇÃO: só dá para mandar pelo celular. Avise o dono com PERGUNTA.]');
  if (x.formulario) partes.push(`[FORMULÁRIO do WhatsApp ("${x.formulario}"): só abre no celular, a ponte não consegue preencher. Avise o dono com PERGUNTA para ele preencher no celular; não chute opções.]`);
  const texto = partes.filter(Boolean).join('\n');
  const conhecido = !!(x.opcoes.length || x.formulario || x.links.length || x.pedeLocalizacao || x.textos.length);
  return { texto, opcoes: x.opcoes.map(({ tipo: t, rotulo }) => ({ tipo: t, rotulo })), formulario: x.formulario, conhecido };
}

/** A mensagem é de um formato que a ponte ainda não sabe ler? */
function formatoDesconhecido(tipo, dados, corpo) {
  if (!TIPOS[tipo] || TIPOS[tipo] === 'desconhecido') return true;
  if (TIPOS[tipo] !== 'menu') return false;
  const r = descreverEspecial(dados);
  return !r.conhecido && !String(corpo || '').trim();
}

module.exports = { TIPOS, extrair, descreverEspecial, formatoDesconhecido };
