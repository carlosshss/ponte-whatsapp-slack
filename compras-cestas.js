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
// Identifica subconjunto de itens inteiros de uma cesta já cotada. Se houver
// ambiguidade, não tenta adivinhar qual item pertence àquela linha.
function subconjunto(itens,linhas,loja,ofertas){
  if(!assinaturaLinhas(linhas)||!linhas.length||!Array.isArray(itens)||itens.length>50)return null;
  const escolhidos=[];
  for(const l of linhas){
    const candidatos=itens.filter(i=>equivale([i],[l],loja,ofertas));
    if(candidatos.length!==1||escolhidos.includes(candidatos[0].id))return null;
    escolhidos.push(candidatos[0].id);
  }
  return escolhidos.sort((a,b)=>String(a).localeCompare(String(b)));
}
function otimizarCestas(itens,cotacoes,{escopo,agora=Date.now()}={}){
  if(!Array.isArray(itens)||!itens.length||itens.length>50||!Array.isArray(cotacoes))return {melhor:null,alternativas:[]};
  const ids=new Set(itens.map(i=>i.id));if(ids.size!==itens.length)return {melhor:null,alternativas:[]};
  const validas=cotacoes.filter(c=>c.escopo===escopo&&c.homologado===true&&Array.isArray(c.itens)&&c.itens.length&&new Set(c.itens).size===c.itens.length&&c.itens.every(i=>ids.has(i))&&Number.isFinite(c.em)&&c.em<=agora&&agora-c.em<=900000&&c.resumo?.conciliado===true&&Number.isSafeInteger(c.resumo.total)&&c.resumo.total>=0).slice(-30);
  const alternativas=[];
  function visitar(pos,usados,lojas,partes,total){
    if(usados.size===ids.size){alternativas.push({total,partes});return;}
    if(partes.length>=3)return;
    for(let j=pos;j<validas.length;j++){
      const c=validas[j];if(lojas.has(c.loja)||c.itens.some(i=>usados.has(i)))continue;
      const soma=total+c.resumo.total;if(!Number.isSafeInteger(soma))continue;
      visitar(j+1,new Set([...usados,...c.itens]),new Set([...lojas,c.loja]),[...partes,{loja:c.loja,itens:c.itens,total:c.resumo.total}],soma);
    }
  }
  visitar(0,new Set(),new Set(),[],0);
  alternativas.sort((a,b)=>a.total-b.total||a.partes.length-b.partes.length);
  return {melhor:alternativas[0]||null,alternativas:alternativas.slice(0,10),nota:'Combina apenas cestas cotadas integralmente, com frete e desconto de cada loja. Não divide quantidades nem prevê frete de carrinhos não cotados.'};
}
module.exports={escopoCesta,equivale,subconjunto,otimizarCestas};
