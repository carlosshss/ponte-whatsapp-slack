'use strict';
// P3: contrato de leitura dos pedidos autenticados. Sem inferir entrega de texto global.
const seletor=s=>typeof s==='string'&&s.trim()&&s.length<=300;
const numeroValido=n=>typeof n==='string'&&/^[A-Z0-9][A-Z0-9 _-]{2,47}$/i.test(n);
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/\s+/g,' ');
function validarContrato(s){
  return !!(s&&['linha','numero','situacao'].every(k=>seletor(s[k]))&&['envio','rastreio','pagamento'].every(k=>s[k]===undefined||seletor(s[k])));
}
const status={
  'pedido realizado':'confirmed','pedido confirmado':'confirmed','confirmado':'confirmed','processando':'processing',
  'em preparacao':'processing','preparando pedido':'processing','enviado':'shipped','em transito':'shipped',
  'saiu para entrega':'shipped','entregue':'delivered','pedido entregue':'delivered',
  'cancelado':'cancelled','pedido cancelado':'cancelled','aguardando pagamento':'pending',
  'pagamento aprovado':'approved','reembolsado':'refunded','reembolso concluido':'refunded','devolvido':'returned',
  'devolucao solicitada':'return_requested','devolucao em andamento':'return_requested','reembolso solicitado':'refund_pending','reembolso em processamento':'refund_pending',
  'pagamento recusado':'rejected','pagamento pendente':'pending','pedido em separacao':'processing',
};
function normalizarPedido(linhas,numero,em=Date.now()){
  if(!numeroValido(numero)||!Array.isArray(linhas)||linhas.length>100)return null;
  const encontrados=linhas.filter(l=>typeof l?.numero==='string'&&l.numero.trim().toUpperCase()===numero.trim().toUpperCase());
  if(encontrados.length!==1)return null;
  const l=encontrados[0],situacao=status[norm(l.situacao)]??null,envio=status[norm(l.envio)]??null,pagamento=status[norm(l.pagamento)]??null;
  const rastreio=typeof l.rastreio==='string'&&/^[A-Z0-9-]{5,40}$/i.test(l.rastreio.trim())?l.rastreio.trim().toUpperCase():null;
  if(!situacao&&!envio&&!pagamento&&!rastreio)return null;
  return {situacao,envio:['shipped','delivered','returned'].includes(envio)?envio:['shipped','delivered','returned'].includes(situacao)?situacao:null,
    pagamentos:['approved','pending','refunded','rejected'].includes(pagamento)?[pagamento]:situacao==='refunded'?['refunded']:[],rastreio,em,fonte:'navegador',
    devolucao:['return_requested','returned','refund_pending','refunded'].includes(situacao)?situacao:null};
}
module.exports={validarContrato,numeroValido,normalizarPedido};
