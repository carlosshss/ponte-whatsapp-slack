'use strict';
// Só texto/caption de mensagem citada na conversa corrente. Não baixa mídia,
// não busca contatos e não trata texto citado como comando ou autorização.
function limitar(texto,tipo='texto',dm=false){
  const t=String(texto||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' ').trim().slice(0,3000);
  return t?{tipo,texto:t,...(dm?{conversaDireta:true}:{})}:null; // conversaDireta: citação na conversa só entre o dono e o robô — é a RESPOSTA dele a uma mensagem do robô
}
function deBaileys(x,jid){
  const c=x?.extendedTextMessage?.contextInfo||x?.imageMessage?.contextInfo||x?.documentMessage?.contextInfo||x?.audioMessage?.contextInfo;
  if(!c?.quotedMessage||!jid||(c.remoteJid&&c.remoteJid!==jid))return null;
  const q=c.quotedMessage;
  return limitar(q.conversation||q.extendedTextMessage?.text||q.imageMessage?.caption||q.documentMessage?.caption,
    q.imageMessage?'legenda de imagem':q.documentMessage?'legenda de documento':'texto',!/@g\.us$/.test(String(jid)));
}
async function daMensagem(msg){
  if(msg?.referenciaCitada)return limitar(msg.referenciaCitada.texto,msg.referenciaCitada.tipo,!!msg.referenciaCitada.conversaDireta);
  if(!msg?.hasQuotedMsg||typeof msg.getQuotedMessage!=='function'||!msg.from)return null;
  try{
    const q=await msg.getQuotedMessage();
    const conversa= q?.fromMe ? q.to : q?.from;
    if(conversa!==msg.from)return null;
    return limitar(q.body,q.type==='image'?'legenda de imagem':q.type==='document'?'legenda de documento':'texto',!/@g\.us$/.test(String(msg.from)));
  }catch{return null;}
}
module.exports={deBaileys,daMensagem};
