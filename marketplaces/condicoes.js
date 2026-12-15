'use strict';
// P3: condições de entrega declaradas no anúncio. Não presume frete grátis,
// cobertura nacional, prazo ou aplicabilidade de região com CEP ausente.
const {idExterno}=require('../compras-normalizacao');
const cepValido=v=>typeof v==='string'&&/^\d{5}-?\d{3}$/.test(v.trim())?v.trim().replace('-',''):null;
const lista=v=>Array.isArray(v)?v:v==null?[]:[v];
const numero=v=>typeof v==='number'?v:typeof v==='string'&&/^\d+(?:\.\d{1,2})?$/.test(v)?Number(v):NaN;
const dias=v=>{const n=numero(v);return Number.isInteger(n)&&n>=0&&n<=365?n:null;};
function blocos(html){
  const out=[];
  for(const m of String(html||'').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{const j=JSON.parse(m[1]);const visitar=(n,d=0)=>{if(d>12||out.length>=100||!n||typeof n!=='object')return;if(Array.isArray(n)){n.forEach(x=>visitar(x,d+1));return;}if(lista(n['@type']).includes('Product'))out.push(n);if(n['@graph'])visitar(n['@graph'],d+1);};visitar(j);}catch{}
  }
  return out;
}
function prazo(t){
  if(!t||!t.transitTime)return null;
  const interval=v=>{if(!v||!['DAY','d','day','days'].includes(v.unitCode??v.unitText))return null;const a=dias(v.minValue??v.value),b=dias(v.maxValue??v.value);return a!==null&&b!==null&&b>=a?[a,b]:null;};
  const transito=interval(t.transitTime),manuseio=interval(t.handlingTime);
  return transito&&manuseio&&transito[1]+manuseio[1]<=365?{min:transito[0]+manuseio[0],max:transito[1]+manuseio[1]}:null;
}
function extrairFrete(html,{loja,link,cep,quantidade=1}={}){
  const postal=cepValido(cep),id=idExterno(link);
  const vazio={frete:null,prazo:null,fonte:'json_ld',situacao:'nao_confirmado',quantidade};
  if(!postal||id?.loja!==loja||quantidade!==1)return vazio;
  const encontrados=[];
  for(const p of blocos(html)){
    for(const o of lista(p.offers)){
      if(!o||!lista(o['@type']).includes('Offer'))continue;
      let atual;try{atual=idExterno(new URL(o.url||p.url||'',link).href);}catch{continue;}
      if(atual?.loja!==loja||atual.id!==id.id||!(o.url||p.url))continue;
      for(const f of lista(o.shippingDetails)){
        if(!f||f.doesNotShip===true)continue;
        const destino=lista(f.shippingDestination);
        if(!destino.some(d=>d&&['BR','BRA'].includes(String(d.addressCountry?.name??d.addressCountry??'').toUpperCase())&&lista(d.postalCode).some(v=>cepValido(v)===postal)))continue;
        const v=f.shippingRate;
        if(!v||v.currency!=='BRL')continue;
        const n=numero(v.value),frete=Math.round(n*100);
        if(!Number.isFinite(n)||!Number.isSafeInteger(frete)||frete<0)continue;
        encontrados.push({frete,prazo:prazo(f.deliveryTime)});
      }
    }
  }
  if(encontrados.length!==1)return vazio;
  return {...vazio,...encontrados[0],situacao:'declarado_no_anuncio',aviso:'Condição declarada para uma unidade e CEP exato; confirme no checkout.'};
}
module.exports={cepValido,extrairFrete};
