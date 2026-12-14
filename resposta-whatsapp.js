'use strict';
// Ajustes apenas de apresentação de texto produzido pelo modelo. Preserva blocos
// de código e não resume, completa ou altera os dados da resposta.
function formatar(texto) {
  const partes=String(texto??'').split(/(```[\s\S]*?(?:```|$))/g);
  return partes.map((s,i)=>i%2?s:s
    .replace(/^#{1,6}[ \t]+(.+)$/gm,'*$1*')
    .replace(/\*\*([^*\n]+)\*\*/g,'*$1*')
    .replace(/^[ \t]*[-+][ \t]+/gm,'• ')
    .replace(/\n{3,}/g,'\n\n')).join('').trim();
}
module.exports={formatar};
