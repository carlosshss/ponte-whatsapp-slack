'use strict';
const {randomBytes}=require('node:crypto');
const {normalizarOpcao}=require('./util');
function criarAutorizacoesDiretas({agora=Date.now,ttl=5*60000,limite=20}={}){
  const fila=new Map();
  const limpar=()=>{for(const [k,p] of fila)if(p.ate<=agora())fila.delete(k);};
  function solicitar(origem,acao,{descricao,revisao}){
    limpar();while(fila.size>=limite)fila.delete(fila.keys().next().value);
    let codigo;do{codigo=randomBytes(4).toString('hex');}while(fila.has(codigo));
    const p={codigo,origem,acao:JSON.parse(JSON.stringify(acao)),descricao:String(descricao).slice(0,1000),revisao,ate:agora()+ttl};
    fila.set(codigo,p);return {codigo,ate:p.ate};
  }
  function consumir(origem,codigo){
    limpar();const p=fila.get(codigo);
    if(!p||p.origem!==origem)return null;
    fila.delete(codigo);return p;
  }
  function cancelar(origem,codigo){return !!consumir(origem,codigo);}
  function lista(origem){
    limpar();const l=[...fila.values()].filter(p=>p.origem===origem);
    return l.length?'*Autorizações pendentes*\n'+l.map(p=>'• '+p.descricao+' — confirmar operação '+p.codigo).join('\n'):'Nenhuma autorização de exclusão pendente nesta conversa.';
  }
  function interpretar(texto){
    const t=normalizarOpcao(texto).replace(/[?!.]+$/,'');
    if(/^(autorizacoes|autorizacoes pendentes|confirmacoes pendentes)$/.test(t))return {tipo:'listar'};
    const m=t.match(/^(confirmar|cancelar) operacao ([a-f0-9]{8})$/);
    return m?{tipo:m[1]==='confirmar'?'confirmar':'cancelar',codigo:m[2]}:null;
  }
  return {solicitar,consumir,cancelar,lista,interpretar};
}
module.exports={criarAutorizacoesDiretas};
