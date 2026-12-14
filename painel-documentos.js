'use strict';
const fs=require('node:fs'),path=require('node:path');
const curto=(v,n=140)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const MAX=25*1024*1024;
function criarCatalogo({base,estado}){
  let cache={chave:null,itens:[],situacao:'ausente'};
  function lerCache(){
    try{
      const arquivo=path.join(base,'documentos.json'),s=fs.statSync(arquivo);
      if(!s.isFile()||s.size>12*1024*1024)throw new Error('cache inválido');
      const chave=s.mtimeMs+':'+s.size;
      if(chave===cache.chave)return cache;
      const dados=JSON.parse(fs.readFileSync(arquivo,'utf8'));
      if(!dados||typeof dados!=='object'||Array.isArray(dados))throw new Error('cache inválido');
      const vistos=new Set(),itens=[];
      for(const i of Object.values(dados).sort((a,b)=>String(b?.lidoEm||'').localeCompare(String(a?.lidoEm||'')))){
        if(!i||typeof i!=='object')continue;
        const nome=curto(i.arquivo)||'Documento sem nome',data=curto(i.lidoEm,40),formato=curto(i.tipo,60);
        const k=/^[a-f0-9]{64}$/.test(i.hash) ? i.hash : JSON.stringify([nome,data,formato]);if(vistos.has(k))continue;vistos.add(k);
        itens.push({tipo:'leitura',titulo:nome,data,formato,situacao:'lido',nota:'Metadados de documento lido; arquivo original não disponível no painel.'});
      }
      cache={chave,itens:itens.sort((a,b)=>String(b.data).localeCompare(String(a.data))).slice(0,150),situacao:'ok'};
    }catch(e){cache={chave:null,itens:[],situacao:e.code==='ENOENT'?'ausente':'indisponivel'};}
    return cache;
  }
  function abrirRelatorio(n,formato){
    if(!/^[1-9]\d{0,9}$/.test(String(n))||!['pdf','txt'].includes(formato))return null;
    const i=estado.pesquisas?.itens?.[String(n)];
    if(!i||Number(i.n)!==Number(n)||i.situacao!=='pronta'||(i.origem&&i.origem!=='grupo'))return null;
    if(!/^pesquisa-\d+-[a-z0-9_-]+$/i.test(String(i.id||'')))return null;
    try{
      const raiz=fs.realpathSync(path.join(base,'relatorios'));
      const nomes=formato==='pdf'?['relatorio.pdf']:['relatorio.txt','relatorio.md'];
      for(const nome of nomes){
        try{
          const arq=path.join(raiz,i.id,nome);
          const real=fs.realpathSync(arq),rel=path.relative(raiz,real);
          if(!rel||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)||rel==='..')continue;
          if(real!==arq)continue;
          const st=fs.statSync(real);
          if(!st.isFile()||!st.size||st.size>MAX)continue;
          return {caminho:real,tamanho:st.size,mime:formato==='pdf'?'application/pdf':'text/plain; charset=utf-8',nome:'pesquisa-'+n+'.'+formato};
        }catch{/* formato não disponível */}
      }
    }catch{/* pasta indisponível */}
    return null;
  }
  function listar(){
    const c=lerCache(),itens=[...c.itens];
    for(const i of Object.values(estado.pesquisas?.itens||{})){
      if(!i||!Number.isInteger(Number(i.n)))continue;
      const privado=i.origem&&i.origem!=='grupo';
      const arquivos=privado?[]:['pdf','txt'].filter(f=>abrirRelatorio(i.n,f));
      itens.push({tipo:'relatorio',n:i.n,titulo:privado?'Pesquisa privada '+i.n:curto(i.titulo||i.tema)||'Pesquisa '+i.n,
        data:i.pronta||i.atualizado||i.criado||null,situacao:i.situacao,arquivos,nota:privado?'Disponível apenas no canal de origem.':arquivos.length?'Relatório gerado; download autenticado.':'Arquivo ainda não disponível.'});
    }
    return {itens:itens.sort((a,b)=>String(b.data||'').localeCompare(String(a.data||''))).slice(0,180),cache:c.situacao};
  }
  return {listar,abrirRelatorio};
}
module.exports={criarCatalogo};
