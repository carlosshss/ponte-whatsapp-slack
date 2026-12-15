'use strict';
// P3: contrato de inventário comum às três lojas. Candidatos não são homologação.
const {idExterno}=require('../compras-normalizacao');
const campos=['link','vendedor','variante','quantidade','preco'];
const seletor=v=>typeof v==='string'&&v.trim().length>0&&v.length<=300;
const atributo=v=>typeof v==='string'&&/^(?:href|value|content|data-[a-z0-9_-]{1,64}|aria-label)$/i.test(v);
const regra=v=>seletor(v)||!!(v&&seletor(v.seletor)&&atributo(v.atributo));
function validarContrato(s){
  return !!(s&&seletor(s.linha)&&seletor(s.vazio)&&campos.every(k=>regra(s[k]))&&[undefined,'brl','decimal','centavos'].includes(s.precoFormato));
}
function precoCentavos(v,formato='brl'){
  if(typeof v!=='string')return null;
  const t=v.trim();let n;
  if(formato==='centavos'){if(!/^\d{1,12}$/.test(t))return null;n=Number(t);}
  else if(formato==='decimal'){if(!/^\d{1,10}\.\d{2}$/.test(t))return null;n=Math.round(Number(t)*100);}
  else if(formato==='brl'){if(!/^R\$\s*(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}$/.test(t))return null;n=Math.round(Number(t.replace(/[^\d,]/g,'').replace(',','.'))*100);}
  else return null;
  return Number.isSafeInteger(n)&&n>0?n:null;
}
const identidade=v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=160;
function assinaturaLinhas(linhas){
  if(!Array.isArray(linhas)||linhas.length>50)return null;
  const chaves=new Set(),dados=[];
  for(const l of linhas){
    if(!l||!identidade(l.id)||!identidade(l.vendedor)||!identidade(l.variante)||!Number.isInteger(l.qtd)||l.qtd<1||l.qtd>99||!Number.isSafeInteger(l.preco)||l.preco<=0)return null;
    const k=JSON.stringify([l.id,l.vendedor,l.variante]);if(chaves.has(k))return null;chaves.add(k);
    dados.push(JSON.stringify([l.id,l.vendedor,l.variante,l.qtd,l.preco]));
  }
  return JSON.stringify(dados.sort());
}
function normalizarLinhas(loja,bruto,{base,precoFormato='brl'}={}){
  if(!Array.isArray(bruto)||bruto.length>50)return null;
  const linhas=[];
  for(const l of bruto){
    if(!l||typeof l.link!=='string'||!l.link.trim())return null;
    let id;try{id=idExterno(new URL(l.link,base).href);}catch{return null;}
    if(id?.loja!==loja||!identidade(l.vendedor)||!identidade(l.variante)||typeof l.quantidade!=='string'||!/^\d{1,2}$/.test(l.quantidade.trim()))return null;
    const preco=precoCentavos(l.preco,precoFormato),qtd=Number(l.quantidade);
    if(preco===null||qtd<1||qtd>99)return null;
    linhas.push({id:id.id,vendedor:l.vendedor.trim(),variante:l.variante.trim(),qtd,preco});
  }
  return assinaturaLinhas(linhas)===null?null:linhas;
}
// Identidade do anúncio atual: campos explícitos, nunca texto global da página.
function validarContratoAnuncio(s){
  return !!(s&&['vendedor','variante','preco','disponibilidade'].every(k=>regra(s[k]))&&
    [undefined,'brl','decimal','centavos'].includes(s.precoFormato)&&
    Array.isArray(s.disponiveis)&&s.disponiveis.length>0&&s.disponiveis.length<=10&&s.disponiveis.every(v=>identidade(v)));
}
function normalizarAnuncio(loja,link,bruto,spec){
  const id=idExterno(link);
  if(id?.loja!==loja||!validarContratoAnuncio(spec)||!identidade(bruto?.vendedor)||!identidade(bruto.variante))return null;
  const preco=precoCentavos(bruto.preco,spec.precoFormato);
  if(preco===null||typeof bruto.disponibilidade!=='string'||!spec.disponiveis.includes(bruto.disponibilidade.trim()))return null;
  return {id:id.id,vendedor:bruto.vendedor.trim(),variante:bruto.variante.trim(),preco,disponivel:true};
}
module.exports={validarContrato,precoCentavos,normalizarLinhas,assinaturaLinhas,validarContratoAnuncio,normalizarAnuncio};
