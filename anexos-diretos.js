'use strict';
function interpretarLegenda(texto) {
  const bruto=String(texto||'').trim();
  const m=bruto.match(/^(ler|leia|resumir|resuma|investigar|investigue|guardar|guarde|salvar|salve)(?:\s*[:\-]\s*|\s+|$)([\s\S]*)$/i);
  if(!m) return null;
  const v=m[1].toLowerCase();
  const tipo=/^(investigar|investigue)$/.test(v)?'investigar':/^(guardar|guarde|salvar|salve)$/.test(v)?'guardar':'ler';
  return {tipo,texto:m[2].trim().slice(0,1000)};
}
module.exports={interpretarLegenda};
