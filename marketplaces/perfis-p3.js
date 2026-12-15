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
// A configuração revisada é versionada no repositório, separada dos modelos
// de diagnóstico. Habilitações exigem contrato válido e referência de evidência.
function configurarRevisado(loja,cfg,registro){
  if(!candidatos(loja)||!registro)return cfg;
  const I=require('./inventario'),C=require('./condicoes'),U=require('./cupons'),P=require('./pedidos');
  const perfil=limparPerfil(registro.perfil||{}),h=registro.habilitar||{},ev=registro.evidencias||{};
  const sel=v=>typeof v==='string'&&v.trim().length>0&&v.length<=300;
  const evidencia=k=>typeof ev[k]==='string'&&ev[k].trim().length>=8&&ev[k].length<=300;
  const flags=['inventario','anuncio','adicao','edicao','frete','condicoes','cupons','aplicarCupom','pedidos'];
  if(Object.keys(h).some(k=>!flags.includes(k)||typeof h[k]!=='boolean'))throw Error('Habilitação desconhecida em '+loja);
  const inventario=I.validarContrato(perfil.inventario);
  const anuncio=I.validarContratoAnuncio(perfil.anuncioExato);
  const adicao=h.inventario===true&&h.anuncio===true&&inventario&&anuncio&&sel(perfil.quantidadeAnuncio)&&sel(perfil.adicionarExato?.seletor)&&['Adicionar ao carrinho','Adicionar ao Carrinho','Add to Cart'].includes(perfil.adicionarExato?.rotulo);
  const edicao=h.inventario===true&&inventario&&sel(perfil.edicaoCarrinho?.quantidade?.seletor)&&sel(perfil.edicaoCarrinho?.remover?.seletor)&&/^(Excluir|Remover|Apagar|Delete|Remove)(?: item| produto)?$/i.test(perfil.edicaoCarrinho?.remover?.rotulo||'');
  const validos={inventario,anuncio,adicao,edicao,frete:C.validarContratoFrete(perfil.freteAnuncio),condicoes:h.inventario===true&&inventario&&C.validarContratoResumo(perfil.condicoesCarrinho),
    cupons:U.validarContrato(perfil.cuponsCarrinho),aplicarCupom:h.condicoes===true&&h.cupons===true&&U.validarAplicacao(perfil.aplicarCupom),pedidos:P.validarContrato(perfil.contratoPedidos)};
  for(const k of flags)if(h[k]===true&&(!validos[k]||!evidencia(k)))throw Error('Perfil revisado incompleto: '+loja+'/'+k);
  const campos=['inventario','anuncioExato','quantidadeAnuncio','adicionarExato','edicaoCarrinho','condicoesCarrinho','freteAnuncio','cuponsCarrinho','aplicarCupom','contratoPedidos'];
  const dados=Object.fromEntries(campos.filter(k=>Object.hasOwn(perfil,k)).map(k=>[k,perfil[k]]));
  return {...cfg,...dados,homologado:h.inventario===true,anuncioHomologado:h.anuncio===true,adicaoHomologada:h.adicao===true,edicaoHomologada:h.edicao===true,freteHomologado:h.frete===true,condicoesHomologadas:h.condicoes===true,cuponsHomologados:h.cupons===true,aplicarCupomHomologado:h.aplicarCupom===true,pedidosHomologados:h.pedidos===true};
}
module.exports={candidatos,limparPerfil,configurarRevisado};
