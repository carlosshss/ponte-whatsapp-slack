'use strict';
// Cupons oferecidos na página: não se presume elegibilidade nem aplicação.
const sel=v=>typeof v==='string'&&v.trim()&&v.length<=300;
function validarContrato(s){
  return !!(s&&['linha','codigo','descricao'].every(k=>sel(s[k]))&&['validade','condicoes'].every(k=>s[k]===undefined||sel(s[k])));
}
const texto=(v,max)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):null;
function normalizarCupons(linhas){
  if(!Array.isArray(linhas)||linhas.length>50)return null;
  const porCodigo=new Map(),conflitos=new Set();
  for(const l of linhas){
    const codigo=texto(l?.codigo,40),descricao=texto(l?.descricao,200);
    if(!codigo||!/^[A-Z0-9_-]{2,40}$/i.test(codigo)||!descricao)continue;
    const c={codigo,descricao,validade:texto(l.validade,80),condicoes:texto(l.condicoes,240),elegivel:null,aplicado:false};
    const k=codigo.toUpperCase(),ant=porCodigo.get(k);
    if(ant&&JSON.stringify(ant)!==JSON.stringify(c)){conflitos.add(k);continue;}
    porCodigo.set(k,c);
  }
  return [...porCodigo.entries()].filter(([k])=>!conflitos.has(k)).map(([,v])=>v);
}
const codigoValido=v=>typeof v==='string'&&/^[A-Z0-9_-]{2,40}$/i.test(v);
function validarAplicacao(s){
  return !!(s&&['formulario','campo','botao'].every(k=>sel(s[k]))&&['Aplicar cupom','Aplicar código','Aplicar código promocional'].includes(s.rotulo));
}
function conferirAplicacao(codigo,antes,depois){
  if(!codigoValido(codigo)||!antes?.conciliado||!depois?.conciliado||depois.cupom?.toUpperCase()!==codigo.toUpperCase()||
    antes.subtotal!==depois.subtotal||antes.frete!==depois.frete||antes.taxas!==depois.taxas)return null;
  const economia=antes.total-depois.total;
  if(!Number.isSafeInteger(economia)||economia<0)return null;
  return {codigo:depois.cupom,total:depois.total,economia,desconto:depois.desconto};
}
function compararCupons(resultados,{escopo,agora=Date.now()}={}){
  const alternativas=(Array.isArray(resultados)?resultados:[]).filter(r=>r?.escopo===escopo&&r.confirmado===true&&codigoValido(r.codigo)&&
    Number.isSafeInteger(r.total)&&r.total>=0&&Number.isFinite(r.em)&&r.em<=agora&&agora-r.em<=15*60000).sort((a,b)=>a.total-b.total);
  return {alternativas,melhor:alternativas[0]?.codigo??null,nota:'Somente resultados efetivamente conferidos; não testa nem consome outros cupons automaticamente.'};
}
module.exports={validarContrato,normalizarCupons,codigoValido,validarAplicacao,conferirAplicacao,compararCupons};
