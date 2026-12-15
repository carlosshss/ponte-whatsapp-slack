'use strict';
// Cada perfil contém apenas seletores já registrados no conector. Campos ainda
// não observados ficam ausentes; nenhum candidato concede autorização de escrita.
const CANDIDATOS=Object.freeze({
  amazon:Object.freeze({linha:'.sc-list-item, [data-name="Active Items"] .sc-list-item',quantidadeAnuncio:'#quantity',adicionar:['#add-to-cart-button','input#add-to-cart-button']}),
  mercadoLivre:Object.freeze({linha:'.cl-item-card',quantidadeAnuncio:'select[name="quantity"], input[name="quantity"]',adicionar:['button[data-testid="add-to-cart"]','button.andes-button--loud:has(span)']}),
  shopee:Object.freeze({linha:'[role="listitem"]:has(input[role="spinbutton"])',quantidadeAnuncio:'input[role="spinbutton"]',adicionar:['button:has(img[alt="icon-add-to-cart"])']})
});
function candidatos(loja){
  if(!Object.hasOwn(CANDIDATOS,loja))return null;
  const p=CANDIDATOS[loja];
  return {linha:p.linha,quantidadeAnuncio:p.quantidadeAnuncio,adicionar:[...p.adicionar]};
}
// Remover placeholders de um modelo de perfil, preservando campos obrigatórios
// ausentes para que a validação estrutural continue falhando.
function limparPerfil(v){
  if(Array.isArray(v))return v.map(limparPerfil);
  if(!v||typeof v!=='object')return v;
  return Object.fromEntries(Object.entries(v).filter(([k,x])=>!['__proto__','constructor','prototype'].includes(k)&&x!==null&&x!==undefined).map(([k,x])=>[k,limparPerfil(x)]));
}
module.exports={candidatos,limparPerfil};
