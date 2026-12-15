'use strict';
// P2: protocolo conservador de sincronização. Apenas adiciona itens faltantes,
// nunca remove itens existentes, nunca inicia checkout ou pagamento.
const {createHash}=require('node:crypto');
const {idExterno}=require('./compras-normalizacao');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const lojas=['amazon','mercadoLivre','shopee'];
const erro=texto=>({ok:false,texto});
const chave=i=>JSON.stringify([i.id,i.vendedor,i.variante]);
const textoValido=v=>typeof v==='string'&&v.length<=160&&v.trim()===v&&v.length>0;
const idValido=(loja,id)=>textoValido(id)&&({amazon:/^[A-Z0-9]{10}$/,mercadoLivre:/^MLB\d{6,}$/,shopee:/^\d+\.\d+$/}[loja]?.test(id)===true);
function validarLinhas(loja,linhas){
  if(!Array.isArray(linhas)||linhas.length>50)return null;
  const mapa=new Map();
  for(const i of linhas){
    if(!i||!idValido(loja,i.id)||!textoValido(i.vendedor)||
       !textoValido(i.variante)||!Number.isSafeInteger(i.qtd)||i.qtd<1||i.qtd>99||
       !Number.isSafeInteger(i.preco)||i.preco<1)return null;
    const k=chave(i);
    if(mapa.has(k))return null;
    mapa.set(k,{id:i.id,vendedor:i.vendedor,variante:i.variante,qtd:i.qtd,preco:i.preco});
  }
  return mapa;
}
function planejar(p,loja,leitura){
  if(!lojas.includes(loja)||!p||!Array.isArray(p.itens))return erro('Revisão inválida.');
  if(leitura?.loja!==loja||leitura.homologado!==true||leitura.inventarioConfirmado!==true||leitura.bloqueio)return erro('Inventário externo ainda não homologado.');
  const antes=validarLinhas(loja,leitura.linhas);
  if(!antes)return erro('Inventário externo incompleto.');
  const desejados=p.itens.filter(i=>i.oferta?.loja===loja).map(i=>{
    const o=i.oferta, id=idExterno(o.url);return {id:id?.loja===loja?id.id:null,vendedor:o.vendedor,variante:o.variante,qtd:i.qtd,preco:o.preco,url:o.url};
  });
  if(!desejados.length)return erro('Nenhum item desta loja na revisão.');
  const alvo=validarLinhas(loja,desejados);
  if(!alvo)return erro('Identidade, variante, quantidade ou vendedor da revisão não confirmados.');
  const faltantes=[];
  for(const [k,i] of antes){
    const d=alvo.get(k);
    if(!d||i.qtd>d.qtd||i.preco!==d.preco)return erro('O carrinho externo tem produtos, quantidades ou valores diferentes. Confira na loja.');
  }
  for(const i of desejados){
    const qtd=i.qtd-(antes.get(chave(i))?.qtd||0);
    if(qtd>0)faltantes.push({...i,qtd});
  }
  const ordenar=m=>[...m.entries()].sort(([a],[b])=>a.localeCompare(b));
  return {ok:true,faltantes,antes:ordenar(antes),alvo:ordenar(alvo),
    escopo:hash([p.id,p.revisao,loja,ordenar(antes),ordenar(alvo),faltantes])};
}
function corresponde(loja,leitura,esperado){
  if(leitura?.loja!==loja||leitura.homologado!==true||leitura.inventarioConfirmado!==true||leitura.bloqueio)return false;
  const m=validarLinhas(loja,leitura.linhas);
  return !!m&&JSON.stringify([...m.entries()].sort(([a],[b])=>a.localeCompare(b)))===JSON.stringify(esperado);
}
/** preparar e persistir são fornecidos pelo orquestrador. A barreira é obrigatória
 * mesmo se o processo cair entre o clique e a leitura posterior. */
async function executar({pedido,loja,escopo,nav,persistir,autorizado=()=>false}){
  if(!autorizado())return erro('Autorização indisponível.');
  if(typeof persistir!=='function'||typeof nav?.lerCarrinho!=='function'||typeof nav?.adicionarVerificado!=='function')return erro('Conector de sincronização ainda não homologado.');
  let plano;
  try{plano=planejar(pedido,loja,await nav.lerCarrinho(loja));}
  catch{return erro('Não consegui conferir o carrinho externo.');}
  if(!plano.ok||plano.escopo!==escopo||!autorizado())return erro('O carrinho, a revisão ou a autorização mudou. Refaça a conferência.');
  if(!plano.faltantes.length)return {ok:true,situacao:'ja_corresponde',texto:'O carrinho já corresponde à revisão. Nenhum clique executado.'};
  // Só depois de gravar a barreira se permite qualquer ação de escrita externa.
  await persistir({situacao:'executando',escopo,loja,operacao:'adicao',antes:plano.antes,alvo:plano.alvo});
  const esperado=new Map(plano.antes);
  try{
    for(const i of plano.faltantes){
      if(!autorizado()||!corresponde(loja,await nav.lerCarrinho(loja),[...esperado.entries()].sort(([a],[b])=>a.localeCompare(b))))throw Error('mudou');
      if(!autorizado())throw Error('autorização expirada');
      const resposta=await nav.adicionarVerificado(loja,i,{autorizado});
      if(resposta?.ok!==true)throw Error('resultado desconhecido');
      const k=chave(i),ant=esperado.get(k);
      esperado.set(k,{id:i.id,vendedor:i.vendedor,variante:i.variante,qtd:(ant?.qtd||0)+i.qtd,preco:i.preco});
      if(!corresponde(loja,await nav.lerCarrinho(loja),[...esperado.entries()].sort(([a],[b])=>a.localeCompare(b))))throw Error('resultado desconhecido');
    }
    await persistir({situacao:'conferido',escopo,loja,operacao:'adicao',antes:plano.antes,alvo:plano.alvo});
    return {ok:true,situacao:'conferido',texto:'Itens conferidos no carrinho externo. Confira o total e conclua manualmente na loja.'};
  }catch{
    try{await persistir({situacao:'indeterminado',escopo,loja,operacao:'adicao',antes:plano.antes,alvo:plano.alvo});}catch{/* barreira anterior continua gravada */}
    return {ok:false,situacao:'indeterminado',texto:'Resultado externo desconhecido. Não repita; confira diretamente na loja.'};
  }
}
// Edição explícita: separada da sincronização aditiva. O plano vincula toda
// a fotografia do carrinho, inclusive os itens não editados.
function planejarEdicao(loja,leitura,alvo,qtd){
  if(!lojas.includes(loja)||!Number.isInteger(qtd)||qtd<0||qtd>99||!alvo)return erro('Edição inválida.');
  if(leitura?.loja!==loja||leitura.homologado!==true||leitura.inventarioConfirmado!==true||leitura.bloqueio)return erro('Inventário externo não confirmado.');
  const antes=validarLinhas(loja,leitura.linhas);
  if(!antes)return erro('Inventário externo incompleto.');
  const k=chave(alvo),linha=antes.get(k);
  if(!linha||linha.preco!==alvo.preco||linha.qtd!==alvo.qtd)return erro('O produto ou o preço mudou. Consulte novamente.');
  const depois=new Map(antes);
  if(qtd===0)depois.delete(k);else depois.set(k,{...linha,qtd});
  const ordenar=m=>[...m.entries()].sort(([a],[b])=>a.localeCompare(b));
  const inicial=ordenar(antes),final=ordenar(depois);
  return {ok:true,antes:inicial,alvo:final,linha,qtd,escopo:hash(['edicao',loja,inicial,final,k,qtd])};
}
async function executarEdicao({loja,plano,nav,persistir,autorizado=()=>false}){
  if(!plano?.ok||!autorizado()||typeof persistir!=='function'||typeof nav?.editarCarrinhoVerificado!=='function')return erro('Edição indisponível.');
  let atual;
  try{atual=planejarEdicao(loja,await nav.lerCarrinho(loja),plano.linha,plano.qtd);}catch{return erro('Não consegui conferir o carrinho.');}
  if(!atual.ok||atual.escopo!==plano.escopo||!autorizado())return erro('O carrinho mudou. Refaça o plano.');
  if(atual.linha.qtd===atual.qtd)return {ok:true,situacao:'ja_corresponde',texto:'Nenhuma alteração necessária.'};
  const estado={loja,escopo:atual.escopo,antes:atual.antes,alvo:atual.alvo,operacao:'edicao'};
  await persistir({...estado,situacao:'executando'});
  try{
    if(!autorizado())throw Error('autorizacao');
    const r=await nav.editarCarrinhoVerificado(loja,{antes:atual.antes.map(([,i])=>i),alvo:atual.linha,qtd:atual.qtd,autorizado});
    if(r?.ok!==true||!corresponde(loja,await nav.lerCarrinho(loja),atual.alvo))throw Error('resultado');
    await persistir({...estado,situacao:'conferido'});
    return {ok:true,situacao:'conferido',texto:'Alteração conferida no carrinho da loja.'};
  }catch{
    try{await persistir({...estado,situacao:'indeterminado'});}catch{}
    return {ok:false,situacao:'indeterminado',texto:'Resultado não confirmado. Confira diretamente na loja antes de repetir.'};
  }
}
function classificarRecuperacao(loja,leitura,pendente){
  if(!pendente||!['executando','indeterminado'].includes(pendente.situacao))return 'nao_pendente';
  if(Array.isArray(pendente.alvo)&&corresponde(loja,leitura,pendente.alvo))return 'conferido';
  if(Array.isArray(pendente.antes)&&corresponde(loja,leitura,pendente.antes))return 'sem_alteracao';
  // Recuperação de adições interrompidas: o inventário atual pode ser um
  // subconjunto do alvo, mas jamais conter itens extras, preços alterados,
  // quantidades removidas ou uma edição/cupom parcialmente executado.
  if((!pendente.operacao||pendente.operacao==='adicao')&&leitura?.loja===loja&&leitura.homologado===true&&leitura.inventarioConfirmado===true&&!leitura.bloqueio&&Array.isArray(pendente.antes)&&Array.isArray(pendente.alvo)){
    const mapear=pares=>validarLinhas(loja,pares.map(p=>Array.isArray(p)?p[1]:null));
    const antes=mapear(pendente.antes),alvo=mapear(pendente.alvo),atual=validarLinhas(loja,leitura.linhas);
    if(antes&&alvo&&atual&&[...antes].every(([k,i])=>alvo.has(k)&&alvo.get(k).preco===i.preco&&alvo.get(k).qtd>=i.qtd&&atual.has(k)&&atual.get(k).qtd>=i.qtd)&&
      [...atual].every(([k,i])=>alvo.has(k)&&i.preco===alvo.get(k).preco&&i.qtd<=alvo.get(k).qtd))
      return 'parcial_conferido';
  }
  return 'divergente';
}
module.exports={planejar,executar,corresponde,planejarEdicao,executarEdicao,classificarRecuperacao};
