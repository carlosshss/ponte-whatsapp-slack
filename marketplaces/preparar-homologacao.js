'use strict';
// Preparação da homologação: nenhuma escrita externa, nenhum cookie ou HTML no relatório.
const fs=require('node:fs'),path=require('node:path');
const {LOJAS}=require('./lojas');
const {auditar}=require('./contratos-p3');
const {limparPerfil}=require('./perfis-p3');
const {criarNavegador,lancarPuppeteer}=require('./navegador');
const {numeroValido}=require('./pedidos');
const {idExterno}=require('../compras-normalizacao');
const {cepValido}=require('./condicoes');
async function diagnosticar(nav,loja,perfil,{numero=null,cep=null,link=null,estrutura=false}={}){
  perfil=limparPerfil(perfil);
  const auditoria=auditar(loja,perfil),etapas={};
  if(!auditoria)throw Error('Loja inválida');
  const sessao=await nav.verificarSessao(loja);
  if(sessao.estado!=='autenticado_verificado')return {loja,homologado:false,auditoria,sessao:sessao.estado,etapas};
  const consultar=async(nome,fn,resumir)=>{
    try{const r=await fn();etapas[nome]=r?.bloqueio?{situacao:'bloqueio',tipo:r.bloqueio.tipo}:resumir(r);return !r?.bloqueio;}
    catch{etapas[nome]={situacao:'indisponivel'};return false;}
  };
  const a=auditoria.contratos;
  if(estrutura&&nav.diagnosticarEstrutura){
    for(const tipo of ['carrinho','anuncio','pedidos']){
      if(tipo==='anuncio'&&idExterno(link)?.loja!==loja)continue;
      if(!await consultar('estrutura_'+tipo,()=>nav.diagnosticarEstrutura(loja,tipo,{link}),r=>({situacao:r.situacao||'candidato',mapa:r.mapa||null})))return {loja,homologado:false,auditoria,etapas};
    }
  }
  if(!await consultar('inventario',()=>nav.diagnosticarInventario(loja,{spec:a.inventario?perfil.inventario:null}),r=>({situacao:r.situacao,contagem:r.contagem,mapa:r.mapa,estavel:r.situacao==='candidato_estavel'})))return {loja,homologado:false,auditoria,etapas};
  if(a.anuncio&&idExterno(link)?.loja===loja&&!await consultar('anuncio',()=>nav.diagnosticarAnuncio(loja,link,perfil.anuncioExato),r=>({situacao:r.situacao,estavel:r.situacao==='candidato_estavel'})))return {loja,homologado:false,auditoria,etapas};
  if(!etapas.anuncio)etapas.anuncio={situacao:'contrato_ou_link_pendente'};
  const controlesAnuncio=[],controlesCarrinho=[];
  if(a.adicao)controlesAnuncio.push({nome:'adicionar',seletor:perfil.adicionarExato.seletor,rotulo:perfil.adicionarExato.rotulo},{nome:'quantidade',seletor:perfil.quantidadeAnuncio});
  if(a.frete)controlesAnuncio.push({nome:'formulario_frete',seletor:perfil.freteAnuncio.formulario},{nome:'cep',seletor:perfil.freteAnuncio.formulario+' '+perfil.freteAnuncio.cep},{nome:'consultar_frete',seletor:perfil.freteAnuncio.formulario+' '+perfil.freteAnuncio.botao,rotulo:perfil.freteAnuncio.rotulo});
  if(a.aplicarCupom)controlesCarrinho.push({nome:'formulario_cupom',seletor:perfil.aplicarCupom.formulario},{nome:'campo_cupom',seletor:perfil.aplicarCupom.formulario+' '+perfil.aplicarCupom.campo},{nome:'aplicar_cupom',seletor:perfil.aplicarCupom.formulario+' '+perfil.aplicarCupom.botao,rotulo:perfil.aplicarCupom.rotulo});
  const resumoControles=r=>({situacao:'candidato',resultados:r.resultados||[]});
  if(controlesAnuncio.length&&idExterno(link)?.loja===loja&&!await consultar('controlesAnuncio',()=>nav.diagnosticarControles(loja,link,controlesAnuncio),resumoControles))return {loja,homologado:false,auditoria,etapas};
  if(controlesCarrinho.length&&!await consultar('controlesCarrinho',()=>nav.diagnosticarControles(loja,LOJAS[loja].carrinho,controlesCarrinho),resumoControles))return {loja,homologado:false,auditoria,etapas};

  if(a.condicoes&&!await consultar('condicoes',()=>nav.lerCondicoesCarrinho(loja,{spec:perfil.condicoesCarrinho,inventarioCandidato:a.inventario?perfil.inventario:null,cep}),r=>({situacao:r.situacao,conciliado:r.resumo?.conciliado===true,desconhecidos:r.resumo?.desconhecidos??null})))return {loja,homologado:false,auditoria,etapas};
  if(a.cupons&&!await consultar('cupons',()=>nav.consultarCupons(loja,{spec:perfil.cuponsCarrinho}),r=>({situacao:r.situacao,quantidade:Array.isArray(r.cupons)?r.cupons.length:null})))return {loja,homologado:false,auditoria,etapas};
  if(a.pedidos&&numeroValido(numero))await consultar('pedidos',()=>nav.consultarPedido(loja,numero,{spec:perfil.contratoPedidos}),r=>({situacao:r.situacao,encontrado:!!r.pedido}));
  else etapas.pedidos={situacao:'contrato_ou_numero_pendente'};
  return {loja,homologado:false,auditoria,etapas,escritas:'nao_executadas'};
}
async function main(args=process.argv.slice(2)){
  const [base,loja,arquivo]=args;
  if(!base||!Object.hasOwn(LOJAS,loja)||!arquivo)throw Error('Uso: BASE LOJA PERFIL.json');
  const perfil=JSON.parse(fs.readFileSync(arquivo,'utf8'));
  if(!perfil||typeof perfil!=='object'||Array.isArray(perfil))throw Error('Perfil inválido');
  // Entradas opcionais locais; não são reproduzidas no relatório.
  const numero=process.env.P3_PEDIDO_DIAGNOSTICO||null,cep=cepValido(process.env.P3_CEP_DIAGNOSTICO);
  const nav=criarNavegador({base:path.resolve(base),lancar:lancarPuppeteer()});
  const link=process.env.P3_ANUNCIO_DIAGNOSTICO||null;
  const r=await diagnosticar(nav,loja,perfil,{numero,cep,link,estrutura:args.includes('--estrutura')});
  console.log(JSON.stringify(r,null,2));
  return r.sessao||r.auditoria.faltam.length||r.etapas.inventario?.estavel!==true||r.etapas.anuncio?.estavel!==true||r.etapas.condicoes?.conciliado!==true||r.etapas.cupons?.situacao!=='consultado'||r.etapas.pedidos?.encontrado!==true?2:0;
}
if(require.main===module)main().then(c=>{process.exitCode=c}).catch(()=>{console.error('Diagnóstico indisponível; confira parâmetros e sessão local.');process.exitCode=1;});
module.exports={diagnosticar,main};
