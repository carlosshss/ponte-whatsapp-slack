'use strict';
// Diagnóstico local, exclusivamente leitura. Nunca salva cookies, altera carrinho ou ativa homologado.
// node --env-file-if-exists=.env marketplaces/homologar-inventario.js BASE LOJA [contrato.json] [--detalhes]
const fs=require('node:fs');
const path=require('node:path');
const {LOJAS}=require('./lojas');
const {criarNavegador,lancarPuppeteer}=require('./navegador');
async function main(args=process.argv.slice(2)){
  const [base,loja,...opcoes]=args;
  const arquivos=opcoes.filter(a=>a!=='--detalhes');
  if(!base||!Object.hasOwn(LOJAS,loja)||arquivos.length>1)throw Error('Uso: BASE amazon|mercadoLivre|shopee [contrato.json] [--detalhes]');
  const spec=arquivos.length?JSON.parse(fs.readFileSync(arquivos[0],'utf8')):null;
  const nav=criarNavegador({base:path.resolve(base),lancar:lancarPuppeteer()});
  const sessao=await nav.verificarSessao(loja);
  if(sessao.estado!=='autenticado_verificado'){
    console.log(JSON.stringify({loja,situacao:sessao.estado,homologado:false},null,2));
    return 2;
  }
  const r=await nav.diagnosticarInventario(loja,{spec});
  const {linhasCandidatas,...relatorio}=r;
  console.log(JSON.stringify({...relatorio,linhasCandidatas:Array.isArray(linhasCandidatas)?(opcoes.includes('--detalhes')?linhasCandidatas:linhasCandidatas.length):null},null,2));
  if(r.bloqueio)return 2;
  if(spec&&r.situacao!=='candidato_estavel')return 3;
  return 0;
}
if(require.main===module)main().then(c=>{process.exitCode=c;}).catch(e=>{
  // Não imprimir stack, URLs, caminhos, conteúdo de sessão ou mensagens do driver.
  console.error('Diagnóstico não concluído. Confira os parâmetros e o navegador local.');
  process.exitCode=1;
});
module.exports={main};
