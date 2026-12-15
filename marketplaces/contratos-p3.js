'use strict';
// Perfil explícito de seletores. Só o código versionado pode habilitar gates;
// o arquivo de candidato local é exclusivamente de diagnóstico.
const I=require('./inventario'),C=require('./condicoes'),P=require('./pedidos'),U=require('./cupons');
const {LOJAS}=require('./lojas');
const {candidatos,limparPerfil}=require('./perfis-p3');
const sel=v=>typeof v==='string'&&v.trim()&&v.length<=300;
function auditar(loja,perfil={}){
  if(!Object.hasOwn(LOJAS,loja))return null;
  perfil=limparPerfil(perfil||{});
  const cfg=LOJAS[loja];
  const valido={
    inventario:I.validarContrato(perfil.inventario),
    anuncio:I.validarContratoAnuncio(perfil.anuncioExato),
    adicao:sel(perfil.quantidadeAnuncio)&&(I.validarContratoAnuncio(perfil.anuncioExato)||sel(perfil.varianteAnuncio))&&sel(perfil.adicionarExato?.seletor)&&['Adicionar ao carrinho','Adicionar ao Carrinho','Add to Cart'].includes(perfil.adicionarExato?.rotulo),
    edicao:sel(perfil.edicaoCarrinho?.quantidade?.seletor)&&sel(perfil.edicaoCarrinho?.remover?.seletor)&&/^(Excluir|Remover|Apagar|Delete|Remove)(?: item| produto)?$/i.test(perfil.edicaoCarrinho?.remover?.rotulo||''),
    condicoes:C.validarContratoResumo(perfil.condicoesCarrinho),
    destino:sel(perfil.condicoesCarrinho?.cepDestino),
    frete:C.validarContratoFrete(perfil.freteAnuncio),
    cupons:U.validarContrato(perfil.cuponsCarrinho),
    aplicarCupom:U.validarAplicacao(perfil.aplicarCupom),
    pedidos:P.validarContrato(perfil.contratoPedidos)
  };
  return {loja,seletorConhecido:cfg.passos.itensCarrinho,contratos:Object.fromEntries(Object.entries(valido).map(([k,v])=>[k,!!v])),
    faltam:Object.keys(valido).filter(k=>!valido[k]),candidatos:candidatos(loja),homologado:false,nota:'Validação estrutural, não prova de correspondência com o DOM real.'};
}
function modelo(loja){
  if(!Object.hasOwn(LOJAS,loja))throw Error('Loja inválida');
  // Campos nulos são deliberados: não inventar seletores nem ativar gates.
  const campos=(...nomes)=>Object.fromEntries(nomes.map(n=>[n,null]));
  return {
    inventario:{linha:candidatos(loja).linha,...campos('vazio','link','vendedor','variante','quantidade','preco'),precoFormato:'brl'},
    anuncioExato:{...campos('vendedor','variante','preco','disponibilidade'),precoFormato:'brl',disponiveis:[]},
    adicionarExato:{seletor:null,rotulo:null},
    quantidadeAnuncio:candidatos(loja).quantidadeAnuncio,
    edicaoCarrinho:{quantidade:{seletor:null},remover:{seletor:null,rotulo:null}},
    condicoesCarrinho:campos('subtotal','frete','taxas','desconto','cashback','total','cupom','cepDestino','pixTotal','cartaoTotal','parceladoTotal','parcelas'),
    freteAnuncio:campos('formulario','cep','botao','rotulo','destino','resultado','valor','prazo'),
    cuponsCarrinho:campos('linha','codigo','descricao','validade','condicoes'),
    aplicarCupom:campos('formulario','campo','botao','rotulo'),
    contratoPedidos:campos('linha','numero','situacao','envio','rastreio','pagamento')
  };
}
if(require.main===module){
  const loja=process.argv[2];
  if(!Object.hasOwn(LOJAS,loja)){console.error('Uso: node marketplaces/contratos-p3.js amazon|mercadoLivre|shopee');process.exitCode=1;}
  else console.log(JSON.stringify(modelo(loja),null,2));
}
module.exports={auditar,modelo};
