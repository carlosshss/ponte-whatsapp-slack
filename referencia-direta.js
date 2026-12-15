'use strict';
// Texto/caption da mensagem citada na conversa corrente e, se ela tinha arquivo, a descrição
// desse arquivo (tipo, id, nome, mimetype). Não baixa nada aqui e não trata o texto citado como
// comando ou autorização. Quem baixa o arquivo citado é a ponte (msg.baixarCitada ou cópia guardada).
function limitar(texto,tipo='texto',dm=false){
  const t=String(texto||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' ').trim().slice(0,3000);
  return t?{tipo,texto:t,...(dm?{conversaDireta:true}:{})}:null; // conversaDireta: citação na conversa só entre o dono e o robô — é a RESPOSTA dele a uma mensagem do robô
}
const MIDIAS=[['documentMessage','document'],['imageMessage','image'],['videoMessage','video'],['ptvMessage','video'],['audioMessage','audio'],['stickerMessage','sticker']];
const ROTULO={document:'legenda de documento',image:'legenda de imagem',video:'legenda de vídeo',audio:'áudio',ptt:'áudio',sticker:'figurinha'};
/** Arquivo da mensagem citada (Baileys): só a descrição, sem chaves de mídia. */
function midiaDoCitado(q,id){
  if(!q||!id)return null;
  const x=q.documentWithCaptionMessage?.message||q.viewOnceMessage?.message||q.viewOnceMessageV2?.message||q;
  for(const [k,tipo] of MIDIAS){
    const m=x[k];
    if(m)return {tipo:k==='audioMessage'&&m.ptt?'ptt':tipo,id:String(id).slice(0,200),nome:String(m.fileName||'').slice(0,120),mimetype:String(m.mimetype||'').slice(0,100)};
  }
  return null;
}
function comMidia(ref,midia,dm){
  if(!midia)return ref;
  const r=ref||{tipo:ROTULO[midia.tipo]||midia.tipo,texto:'',...(dm?{conversaDireta:true}:{})};
  return {...r,tipo:ROTULO[midia.tipo]||r.tipo,midia};
}
function deBaileys(x,jid){
  const c=x?.extendedTextMessage?.contextInfo||x?.imageMessage?.contextInfo||x?.documentMessage?.contextInfo||x?.audioMessage?.contextInfo||x?.videoMessage?.contextInfo||x?.stickerMessage?.contextInfo;
  if(!c?.quotedMessage||!jid||(c.remoteJid&&c.remoteJid!==jid))return null;
  const q=c.quotedMessage, qi=q.documentWithCaptionMessage?.message||q;
  const dm=!/@g\.us$/.test(String(jid));
  const midia=midiaDoCitado(q,c.stanzaId);
  const cartao=q.contactMessage?[q.contactMessage]:(q.contactsArrayMessage?.contacts||[]); // cartão de contato citado (ex.: "põe na lista de lojas" citando o cartão): nome e telefone como texto, só contexto
  const ref=limitar(q.conversation||q.extendedTextMessage?.text||qi.imageMessage?.caption||qi.documentMessage?.caption||qi.videoMessage?.caption||(cartao.length?cartao.slice(0,3).map(c=>'Cartão de contato: '+String(c.displayName||'')+'\n'+String(c.vcard||'')).join('\n'):''),
    qi.imageMessage?'legenda de imagem':qi.documentMessage?'legenda de documento':cartao.length?'cartão de contato':'texto',dm);
  return comMidia(ref,midia,dm);
}
async function daMensagem(msg){
  if(msg?.referenciaCitada){
    const r=msg.referenciaCitada, dm=!!r.conversaDireta;
    return comMidia(limitar(r.texto,r.tipo,dm),r.midia||null,dm);
  }
  if(!msg?.hasQuotedMsg||typeof msg.getQuotedMessage!=='function'||!msg.from)return null;
  try{
    const q=await msg.getQuotedMessage();
    const conversa= q?.fromMe ? q.to : q?.from;
    if(conversa!==msg.from)return null;
    const dm=!/@g\.us$/.test(String(msg.from));
    const tipos={document:'document',image:'image',video:'video',audio:'audio',ptt:'ptt',sticker:'sticker'};
    const midia=q.hasMedia&&tipos[q.type]&&q.id?._serialized?{tipo:tipos[q.type],id:String(q.id._serialized).slice(0,200),nome:String(q._data?.filename||'').slice(0,120),mimetype:String(q._data?.mimetype||'').slice(0,100)}:null;
    if(midia&&typeof q.downloadMedia==='function'&&typeof msg.baixarCitada!=='function')msg.baixarCitada=()=>q.downloadMedia();
    return comMidia(limitar(q.body,q.type==='image'?'legenda de imagem':q.type==='document'?'legenda de documento':'texto',dm),midia,dm);
  }catch{return null;}
}
module.exports={deBaileys,daMensagem,midiaDoCitado};
