'use strict';
// Compara apenas cestas equivalentes: mesmo GTIN e quantidade, ou identidade
// exata do anúncio original. Não pressupõe equivalência por título.
const {idExterno,gtinValido}=require('./compras-normalizacao');
const {assinaturaLinhas}=require('./marketplaces/inventario');
const {createHash}=require('node:crypto');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const idOferta=o=>idExterno(o?.url||o?.link);
function escopoCesta(itens,cep){
  if(!Array.isArray(itens)||!itens.length||itens.length>50||!/^\d{8}$/.test(cep))return null;
  const refs=[];
  for(const i of itens){
    const o=i.oferta,id=idOferta(o);
    if(!id||!Number.isInteger(i.qtd)||i.qtd<1||i.qtd>99)return null;
    refs.push([i.id,i.qtd,id.loja,id.id,o.vendedor??null,o.variante??null,gtinValido(o.gtin)?o.gtin:null]);
  }
  return hash([cep,refs]);
}
function equivale(itens,linhas,loja,ofertas){
  if(!assinaturaLinhas(linhas)||!linhas.length||!Array.isArray(itens)||!itens.length)return false;
  const rest=linhas.map(l=>({...l}));
  for(const i of itens){
    const ref=i.oferta,id=idOferta(ref);
    if(!id||!Number.isInteger(i.qtd)||i.qtd<1)return false;
    const candidatos=rest.filter(l=>{
      if(l.qtd<i.qtd)return false;
      if(id.loja===loja&&id.id===l.id&&ref.vendedor===l.vendedor&&ref.variante===l.variante)return true;
      if(!gtinValido(ref.gtin))return false;
      return (ofertas||[]).some(o=>{
        const ext=idOferta(o);
        return ext?.loja===loja&&ext.id===l.id&&o.vendedor===l.vendedor&&o.variante===l.variante&&o.gtin===ref.gtin;
      });
    });
    if(candidatos.length!==1)return false;
    candidatos[0].qtd-=i.qtd;
  }
  return rest.every(l=>l.qtd===0);
}
module.exports={escopoCesta,equivale};
