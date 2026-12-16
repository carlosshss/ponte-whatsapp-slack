'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {cifrar,decifrar}=require('./cripto');
// Fora do Git e dos arquivos de configuração sincronizados. Nunca grava texto puro.
// Sem PONTE_SENHA, continua em RAM; não cria segredo nem reduz a proteção existente.
// `nome` troca o arquivo (padrão consultas.enc; conversa.enc é a memória da conversa do balcão, T-0232/R3).
// R20: sem PONTE_SENHA (caso do S20), usa uma chave local própria em <pasta>/.chave (0600), criada só
// enquanto o arquivo cifrado ainda não existe — nunca troca a chave de dados já gravados. Antes, sem
// a variável, a memória da conversa ficava só na RAM e sumia a cada publicação/reinício.
function chaveLocal(pasta,arquivo){
  const k=path.join(pasta,'.chave');
  try{
    if(!fs.existsSync(arquivo)){fs.mkdirSync(pasta,{recursive:true,mode:0o700});try{fs.writeFileSync(k,crypto.randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}}
    return fs.readFileSync(k,'utf8').trim()||null;
  }catch{return null;}
}
function criarArmazenamento({pasta=path.join(os.homedir(),'.ponte-contexto'),senha=process.env.PONTE_SENHA,nome='consultas.enc',chaveLocalSemSenha=true}={}){
  if(!senha&&chaveLocalSemSenha)senha=chaveLocal(pasta,path.join(pasta,nome));
  if(!senha)return null;
  const arquivo=path.join(pasta,nome);
  return {
    ler(){
      try {const s=fs.statSync(arquivo);if(!s.isFile()||s.size>100000)return null;
        return JSON.parse(decifrar(fs.readFileSync(arquivo),senha).toString('utf8'));
      }catch{return null;}
    },
    gravar(dados){
      fs.mkdirSync(pasta,{recursive:true,mode:0o700});
      const tmp=arquivo+'.'+crypto.randomUUID()+'.tmp';
      try{fs.writeFileSync(tmp,cifrar(Buffer.from(JSON.stringify(dados)),senha),{mode:0o600,flag:'wx'});fs.renameSync(tmp,arquivo);}
      finally{fs.rmSync(tmp,{force:true});}
    },
    limpar(){fs.rmSync(arquivo,{force:true});}
  };
}
module.exports={criarArmazenamento};
