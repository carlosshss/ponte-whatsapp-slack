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
module.exports={validarContrato,normalizarCupons};
