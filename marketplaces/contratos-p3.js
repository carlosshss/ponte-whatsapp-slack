'use strict';
// Perfil explícito de seletores. Só o código versionado pode habilitar gates;
// o arquivo de candidato local é exclusivamente de diagnóstico.
const I=require('./inventario'),C=require('./condicoes'),P=require('./pedidos'),U=require('./cupons');
const {LOJAS}=require('./lojas');
const sel=v=>typeof v==='string'&&v.trim()&&v.length<=300;
function auditar(loja,perfil={}){
  if(!Object.hasOwn(LOJAS,loja))return null;
  const cfg=LOJAS[loja];
  const valido={
    inventario:I.validarContrato(perfil.inventario),
    anuncio:I.validarContratoAnuncio(perfil.anuncioExato),
    adicao:(I.validarContratoAnuncio(perfil.anuncioExato)||sel(perfil.varianteAnuncio))&&sel(perfil.adicionarExato?.seletor)&&['Adicionar ao carrinho','Adicionar ao Carrinho','Add to Cart'].includes(perfil.adicionarExato?.rotulo),
    edicao:sel(perfil.edicaoCarrinho?.quantidade?.seletor)&&sel(perfil.edicaoCarrinho?.remover?.seletor)&&/^(Excluir|Remover|Apagar|Delete|Remove)(?: item| produto)?$/i.test(perfil.edicaoCarrinho?.remover?.rotulo||''),
    condicoes:C.validarContratoResumo(perfil.condicoesCarrinho),
    destino:sel(perfil.condicoesCarrinho?.cepDestino),
    frete:C.validarContratoFrete(perfil.freteAnuncio),
    cupons:U.validarContrato(perfil.cuponsCarrinho),
    aplicarCupom:U.validarAplicacao(perfil.aplicarCupom),
    pedidos:P.validarContrato(perfil.contratoPedidos)
  };
  return {loja,seletorConhecido:cfg.passos.itensCarrinho,contratos:Object.fromEntries(Object.entries(valido).map(([k,v])=>[k,!!v])),
    faltam:Object.keys(valido).filter(k=>!valido[k]),homologado:false,nota:'Validação estrutural, não prova de correspondência com o DOM real.'};
}
module.exports={auditar};
