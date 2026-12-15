'use strict';
const fs=require('node:fs'),path=require('node:path');
const semNumeros=(v)=>v.replace(/\d(?:[ .\/-]?\d){10,}/g,'•••');
const curto=(v,n=140)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const { createHash } = require('node:crypto');
const chaveNotaPainel = (chave) => createHash('sha256').update('nota:' + chave).digest('hex').slice(0, 24);
const MAX=25*1024*1024;
/** Categoria pelo nome e formato do arquivo (P1/M24). Só olha metadados: o conteúdo do documento nunca passa por aqui. */
const CATEGORIAS_DOC=[['boleto',/\bboleto/i],['fatura',/\bfatura|\binvoice/i],['comprovante',/comprovante|\brecibo|\bpix\b|transfer[eê]ncia/i],
  ['nota-fiscal',/nota fiscal|\bnf-?e\b|danfe|cupom fiscal|\bnfc-?e\b/i],['contrato',/contrato|\btermo\b/i],['relatorio',/relat[oó]rio/i],
  ['projeto',/briefing|especifica[cç][aã]o|viabilidade/i],['atendimento',/\bsac\b|protocolo|atendimento/i],
  ['pagamento',/pagamento|cobran[cç]a|d[eé]bito|vencimento/i],['saude',/exame|receita m[eé]dica|consulta|laudo|atestado/i],['pessoal',/\bcpf\b|\brg\b|\bcnh\b|certid[aã]o|identidade/i],
  ['casa',/energia|[aá]gua|internet|im[oó]vel|matr[ií]cula|\bobra\b|financiamento|closet|arm[aá]rio|m[oó]veis|reforma/i],['orcamento',/or[cç]amento|proposta|cota[cç][aã]o/i],['conversa',/conversa|mensagem|print|captura de tela/i]];
function categorizarDocumento(titulo,formato,tipo,resumo=''){
  const texto=String(titulo||'')+' '+String(formato||'');
  // foto de mercadoria não é documento de casa nem contrato, mesmo que a descrição tenha essas palavras
  if(/^\s*((é|e)\s+)?((uma|a)\s+)?foto\b[^.]{0,80}\b(embalagem|pacote|frasco|produto|r[oó]tulo)/i.test(resumo))return 'produto';
  for(const [c,re] of CATEGORIAS_DOC)if(re.test(texto))return c;
  if(resumo)for(const [c,re] of CATEGORIAS_DOC)if(re.test(resumo))return c;
  return tipo==='nota'?'nota-fiscal':tipo==='relatorio'?'relatorio':'outros';
}
/** Documento que chegou sem nome: o começo do que a ponte leu (sem números longos) e o dia. */
function nomeDoLido(resumo,formato,quando){
  const dia=Number.isFinite(quando)?', '+new Date(quando).toLocaleDateString('pt-BR').slice(0,5):'';
  let t=semNumeros(curto(resumo,300)).replace(/^(este |esse |trata-se de |é |e )?(um |uma |o |a )?/i,'').split(/(?<=[.;])\s|:\s/)[0].replace(/[.;,]+$/,'');
  t=t.replace(/^foto (mostra |de )?(um |uma |o |a )?/i,'Foto: ').replace(/^print de /i,'Print de ').replace(/\s*\([^)]*\)/g,'');
  const corte=/,| com | em nome | no valor | datad| sobre | que | de compra em | para /.exec(t.slice(16));
  if(corte)t=t.slice(0,16+corte.index);
  if(t.length>48)t=t.slice(0,48).replace(/\s+\S*$/,'')+'…';
  if(!t)return (String(formato).startsWith('image/')?'Imagem':'Documento')+' sem nome'+dia;
  return t.charAt(0).toUpperCase()+t.slice(1)+dia;
}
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
      const vistos=new Map(),itens=[],originais=new Map();
      for(const i of Object.values(dados).sort((a,b)=>String(b?.lidoEm||'').localeCompare(String(a?.lidoEm||'')))){
        if(!i||typeof i!=='object')continue;
        const data=curto(i.lidoEm,40),formato=curto(i.tipo,60),quando=Date.parse(data),generico=/^(fatura|boleto|documento|document|arquivo|image|img|foto|scan)[-_ ()\d]*\.\w{2,4}$/i.test(curto(i.arquivo)),nome=(generico&&i.resumo?'':curto(i.arquivo))||nomeDoLido(i.resumo,formato,quando);
        const porHash=/^[a-f0-9]{64}$/.test(i.hash);
        // o mesmo nome de arquivo (fora os genéricos) conta como o mesmo documento, mesmo regravado
        const nomeProprio=curto(i.arquivo),repetePeloNome=nomeProprio.length>=12&&!/^(documento|document|image|img|foto|scan|arquivo|file|whatsapp)[-_ .\d(]/i.test(nomeProprio);
        const k=porHash ? i.hash : JSON.stringify([nome,data,formato]);
        const chaves=[k,...(repetePeloNome?['nome:'+nomeProprio.toLowerCase()]:[])],achada=chaves.find((c)=>vistos.has(c));
        // repetido: o registro mais recente continua sendo o único da lista e passa a dizer quantas cópias já chegaram
        if(achada){const antes=vistos.get(achada);for(const c of chaves)vistos.set(c,antes);antes.copias+=1;if(data&&!antes.copiasEm.includes(data)&&antes.copiasEm.length<5)antes.copiasEm.push(data);continue;}
        const id = createHash('sha256').update('leitura:' + k).digest('hex').slice(0, 24);
        const item={id,tipo:'leitura',origem:'leitura-whatsapp',categoria:categorizarDocumento(nome,formato,'leitura',curto(i.resumo,600)),titulo:nome,data,formato,situacao:'lido',
          identificador:porHash?i.hash.slice(0,12):null,copias:1,copiasEm:[],resumo:semNumeros(curto(i.resumo,600))||null,nota:'Lido antes de a ponte passar a guardar o arquivo; só há o que ela leu.'};
        if(typeof i.original==='string'){originais.set(id,i.original);item.original=true;item.nota=null;}
        for(const c of chaves)vistos.set(c,item);itens.push(item);
      }
      cache={originais,chave,itens:itens.sort((a,b)=>String(b.data).localeCompare(String(a.data))).slice(0,150),situacao:'ok'};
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
  function notas() {
    const grupos = new Map();
    for (const g of estado.extras?.gastos || []) {
      if (!g.nota || typeof g.documento !== 'string' || !g.documento) continue;
      const id = chaveNotaPainel(g.documento);
      if (!grupos.has(id)) grupos.set(id, {
        id, tipo: 'nota', origem: 'gastos', categoria: 'nota-fiscal', titulo: 'Nota de ' + (curto(g.loja || g.estab) || 'compra'), data: g.dia,
        total: Number.isFinite(g.documentoTotal) ? g.documentoTotal : null, situacao: 'registrada', gastos: [],
      });
      const nota = grupos.get(id);
      if (Number.isSafeInteger(g.id) && g.id > 0) nota.gastos.push({ id: g.id, categoria: curto(g.cat), valor: g.valor });
      if (g.banco) nota.situacao = 'conciliada com o banco';
    }
    for (const pedido of estado.compras?.pedidos || []) {
      for (const registro of pedido.registros || []) {
        const nota = grupos.get(registro.vinculos?.nota?.id);
        if (nota) nota.pedido = { id: pedido.id, numero: registro.numero };
      }
    }
    return [...grupos.values()];
  }
  function listar(id = ''){

    const c=lerCache(),itens=[...c.itens, ...notas()];
    for(const i of Object.values(estado.pesquisas?.itens||{})){
      if(!i||!Number.isInteger(Number(i.n)))continue;
      const privado=i.origem&&i.origem!=='grupo';
      const arquivos=privado?[]:['pdf','txt'].filter(f=>abrirRelatorio(i.n,f));
      itens.push({id:'p'+i.n,tipo:'relatorio',origem:'pesquisa',categoria:'relatorio',n:i.n,titulo:privado?'Pesquisa privada '+i.n:curto(i.titulo||i.tema)||'Pesquisa '+i.n,
        data:i.pronta||i.atualizado||i.criado||null,situacao:i.situacao,arquivos,nota:privado?'Disponível apenas no canal de origem.':arquivos.length?'Relatório gerado; download autenticado.':'Arquivo ainda não disponível.'});
    }
    return {itens:id ? itens.filter((item) => item.id === id) : itens.sort((a,b)=>String(b.data||'').localeCompare(String(a.data||''))).slice(0,180),cache:c.situacao};
  }
  /** O arquivo original de um documento lido, quando foi guardado. */
  function abrirOriginal(id){
    const nome=lerCache().originais?.get(String(id));
    if(!/^[a-f0-9]{64}\.(pdf|jpg|png|webp|gif|txt|csv)$/.test(String(nome||'')))return null;
    try{
      const arq=path.join(fs.realpathSync(path.join(base,'documentos-arquivos')),nome),st=fs.lstatSync(arq);
      if(!st.isFile()||!st.size)return null;
      const ext=nome.split('.')[1];
      const mime={pdf:'application/pdf',jpg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',txt:'text/plain; charset=utf-8',csv:'text/csv; charset=utf-8'}[ext];
      return {caminho:arq,tamanho:st.size,mime,nome:'documento-'+nome.slice(0,8)+'.'+ext};
    }catch{return null;}
  }
  return {listar,abrirRelatorio,abrirOriginal};
}
module.exports={criarCatalogo,chaveNotaPainel,categorizarDocumento};
