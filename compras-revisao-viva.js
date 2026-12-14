'use strict';
// P2 C09–C11: conferência de anúncios antes de liberar links para checkout assistido.
// O subtotal conferido NÃO é o total final da loja. Não altera carrinho externo nem paga.
const { createHash }=require('node:crypto');
const T=require('./compras-transacao');
const { idExterno }=require('./compras-normalizacao');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const donoDe=origem=>createHash('sha256').update(origem).digest('hex');
const validade=120000;
const escopo=p=>hash([p.id,p.revisao,p.itens,p.condicoes]);
const pendente=(p,origem,agora)=>!!p&&typeof origem==='string'&&p.dono===donoDe(origem)&&p.situacao==='aguardando_autorizacao'&&p.expira>agora;
async function conferir(p,origem,nav,agora=Date.now){
  if(!pendente(p,origem,agora()))return {ok:false,texto:'Revisão indisponível nesta sessão.'};
  if(!nav||p.itens.length>8)return {ok:false,texto:'Conferência ao vivo indisponível para este conjunto. Divida o carrinho.'};
  const resultados=[], itens=[];
  const controle=new AbortController(), timer=setTimeout(()=>controle.abort(),validade);
  try{
    for(const i of p.itens){
      const o=i.oferta;
      if(controle.signal.aborted){resultados.push({id:i.id,situacao:'prazo_excedido'});continue;}
      try{
        const r=await nav.lerAnuncio(o.loja,o.url,{sinal:controle.signal});
        const a=r?.anuncio, externo=idExterno(o.url);
        const confere=externo&&a?.idExterno?.id===externo.id&&a.loja===o.loja&&a.preco===o.preco&&a.disponivel===true&&typeof o.vendedor==='string'&&!!o.vendedor&&a.vendedor===o.vendedor&&(!o.variante||a.variante===o.variante);
        resultados.push({id:i.id,situacao:confere?'conferido':r?.bloqueio?'bloqueio':'mudou_ou_desconhecido',preco:a?.preco??null,disponivel:a?.disponivel??null,em:agora()});
        if(confere)itens.push({id:String(i.id),loja:o.loja,qtd:i.qtd,preco:o.preco,vendedor:o.vendedor,url:o.url,variante:o.variante??null});
      }catch{resultados.push({id:i.id,situacao:'indisponivel'});}
    }
  }finally{clearTimeout(timer);}
  if(controle.signal.aborted||itens.length!==p.itens.length||!pendente(p,origem,agora()))return {ok:false,texto:'Preço, vendedor, estoque ou prazo não foram confirmados. Revise os anúncios na loja.',resultados};
  const expira=Math.min(p.expira,Math.min(...resultados.map(r=>r.em))+validade);
  if(expira<=agora())return {ok:false,texto:'A conferência venceu; consulte novamente.',resultados};
  const subtotal=itens.reduce((s,i)=>s+i.preco*i.qtd,0);
  const transacao=T.pedirAutorizacao(T.criar({itens,total:subtotal},agora()),{origem:donoDe(origem),agora:agora()});
  return {ok:true,texto:'Anúncios conferidos. Frete, quantidade disponível, endereço e valor final devem ser confirmados no site.',resultados,
    prova:{escopo:escopo(p),em:agora(),expira,transacao}};
}
function autorizar(p,origem,agora){
  const prova=p.conferenciaViva;
  if(!pendente(p,origem,agora)||!prova||prova.expira<=agora||prova.escopo!==escopo(p))return null;
  try{
    const t=prova.transacao;
    const autorizado=T.autorizar(t,{codigo:t.autorizacao.codigo,origem:donoDe(origem),agora});
    return {...prova,transacao:autorizado};
  }catch{return null;}
}
function resumo(prova){return prova?{em:prova.em,expira:prova.expira,estado:prova.transacao?.estado,escopo:'conferência de anúncios; sem execução de compra'}:null;}
module.exports={conferir,autorizar,resumo,pendente,escopo};
