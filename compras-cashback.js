'use strict';
// Cashback é benefício posterior, não desconto no pagamento e não lançamento bancário.
const dinheiro=v=>{const s=String(v??'').trim().replace(',','.');return /^\d{1,7}(?:\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null;};
function diaValido(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;const t=new Date(v+'T12:00:00Z');return Number.isFinite(+t)&&t.toISOString().slice(0,10)===v?v:null;}
function atualizar(r,c,agora=Date.now()){
  const anterior=r.cashbackP3;
  if(c.etapa==='previsto'){
    const valor=dinheiro(c.valor),validade=c.validade?diaValido(c.validade):null;
    if(!valor||valor<1||(c.validade&&!validade)||anterior?.situacao==='creditado')return null;
    if(r.comprovantes?.compra?.centavos&&valor>r.comprovantes.compra.centavos)return null;
    return {...r,cashbackP3:{situacao:'previsto',valor,validade,condicoes:String(c.condicoes||'').trim().slice(0,240),em:agora,fonte:'informado_pelo_usuario'}};
  }
  if(!anterior||anterior.situacao!=='previsto')return null;
  if(c.etapa==='creditado'){
    const valor=dinheiro(c.valor),dia=diaValido(c.dia);
    if(!valor||valor>anterior.valor||!dia||dia>new Date(agora).toISOString().slice(0,10))return null;
    return {...r,cashbackP3:{...anterior,situacao:'creditado',creditado:valor,dia,confirmadoEm:agora}};
  }
  if(c.etapa==='nao_creditado')return {...r,cashbackP3:{...anterior,situacao:'nao_creditado',confirmadoEm:agora}};
  return null;
}
function resumo(pedidos,agora=Date.now()){
  const hoje=new Date(agora).toISOString().slice(0,10);
  return (pedidos||[]).flatMap(p=>(p.registros||[]).flatMap(r=>{
    const c=r.cashbackP3;if(!c)return [];
    return [{pedido:p.id,registro:r.id,loja:r.loja,...c,vencido:c.situacao==='previsto'&&!!c.validade&&c.validade<hoje}];
  })).slice(-100);
}
module.exports={atualizar,resumo};
