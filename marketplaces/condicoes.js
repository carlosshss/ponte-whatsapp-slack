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
// O desconto informado aqui é o já aplicado pela loja; cashback é posterior,
// nunca reduz o valor a pagar no checkout. Ausência de campo não equivale a zero.
const CAMPOS_RESUMO=['subtotal','frete','taxas','desconto','cashback','total'];
function moedaBrl(v){
  if(typeof v!=='string')return null;
  const m=v.trim().match(/^R\$\s*(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})$/);
  if(!m)return null;
  const n=Number(m[1].replace(/\./g,''))*100+Number(m[2]);
  return Number.isSafeInteger(n)&&n>=0?n:null;
}
function validarContratoResumo(spec){
  return !!spec&&CAMPOS_RESUMO.every(k=>spec[k]===undefined||(typeof spec[k]==='string'&&spec[k].trim()&&spec[k].length<=300))&&
    typeof spec.subtotal==='string'&&!!spec.subtotal.trim()&&typeof spec.total==='string'&&!!spec.total.trim()&&
    ['cupom','cepDestino','pixTotal','cartaoTotal','parceladoTotal','parcelas'].every(k=>spec[k]===undefined||(typeof spec[k]==='string'&&spec[k].trim()&&spec[k].length<=300));
}
function normalizarResumo(bruto,linhas=null){
  const r=Object.fromEntries(CAMPOS_RESUMO.map(k=>[k,moedaBrl(bruto?.[k])]));
  const cupom=typeof bruto?.cupom==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(bruto.cupom.trim())?bruto.cupom.trim():null;
  const soma=Array.isArray(linhas)?linhas.reduce((n,l)=>n+l.preco*l.qtd,0):null;
  const inventarioConfere=Number.isSafeInteger(soma)&&soma===r.subtotal;
  const completo=['subtotal','frete','taxas','desconto','total'].every(k=>r[k]!==null);
  const calculado=completo?r.subtotal+r.frete+r.taxas-r.desconto:null;
  const conciliado=inventarioConfere&&completo&&Number.isSafeInteger(calculado)&&calculado>=0&&calculado===r.total;
  return {...r,cupom,inventarioConfere,conciliado,valorAPagar:conciliado?r.total:null,
    custoAposCashback:conciliado&&r.cashback!==null&&r.cashback<=r.total?r.total-r.cashback:null,
    desconhecidos:CAMPOS_RESUMO.filter(k=>r[k]===null),
    aviso:'Cashback é um benefício posterior e não garante crédito ou redução do pagamento.'};
}
// Cotação dinâmica: apenas formulário local ao anúncio, nunca alteração
// de endereço cadastrado ou seleção de pagamento.
function validarContratoFrete(s){
  const campo=k=>typeof s?.[k]==='string'&&s[k].trim()&&s[k].length<=300;
  return !!(s&&['formulario','cep','botao','destino','resultado','valor'].every(campo)&&
    (s.prazo===undefined||campo('prazo'))&&['Calcular frete','Consultar frete','Calcular entrega','Consultar entrega'].includes(s.rotulo));
}
function normalizarFreteDinamico(r,cep){
  if(!r||!cepValido(cep)||cepValido(r.destino)!==cepValido(cep))return null;
  const frete=moedaBrl(r.valor);
  if(frete===null)return null;
  const p=typeof r.prazo==='string'?r.prazo.trim().match(/^(\d{1,3})(?:\s*(?:a|–|-)\s*(\d{1,3}))?\s+dias?(?: úteis)?$/i):null;
  const min=p?Number(p[1]):null,max=p?Number(p[2]||p[1]):null;
  return {frete,prazo:min!==null&&max>=min&&max<=365?{min,max,uteis:/úteis/i.test(r.prazo)}:null,
    fonte:'formulario_anuncio',situacao:'cotado_no_anuncio',quantidade:1, aviso:'Frete de uma unidade; confira as condições no checkout.'};
}
// Valores de pagamento só se tornam cenários quando a loja exibe o total.
// Não calcula parcelamento multiplicando parcelas arredondadas.
function normalizarPagamento(r){
  const pix=moedaBrl(r?.pixTotal),aVista=moedaBrl(r?.cartaoTotal),parcelado=moedaBrl(r?.parceladoTotal);
  const p=typeof r?.parcelas==='string'&&/^\d{1,2}$/.test(r.parcelas.trim())?Number(r.parcelas):null;
  return {pix,aVista,parcelado:p>=2&&p<=24&&parcelado!==null&&parcelado>=p?parcelado:null,parcelas:p>=2&&p<=24&&parcelado!==null&&parcelado>=p?p:null};
}
module.exports={cepValido,extrairFrete,validarContratoResumo,normalizarResumo,moedaBrl,validarContratoFrete,normalizarFreteDinamico,normalizarPagamento};
