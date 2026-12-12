'use strict';
/**
 * Roteador dos canais da ponte.
 *
 * A regra do dono: o grupo "Meu" é o PAINEL (administração + conversa livre com a IA);
 * o número de avisos é o BALCÃO (operações: agenda, empresas, pesquisas, finanças).
 * Enquanto `meuConsole` estiver desligado no config.json, nada muda: tudo passa pela
 * cadeia de comandos como sempre.
 *
 * Aqui é decisão pura (sem WhatsApp, sem IA), testada em teste.js.
 */

const { normalizarOpcao } = require('./util');

// Comandos que continuam sendo código determinístico no painel.
// O resto, no modo console, vai para a IA — sem resposta enlatada de robô.
const ADMIN = [
  /^(status|situacao|pendencias?)$/,                                  // status da ponte
  /^(ajuda|help|\?)(\s|$)/,                                           // ajuda / ajuda <tema>
  /^(melhorias?|aplicar|descartar|fazer|pensar|mudar)(\s|$)/,         // fila de melhorias
  /^rascunhos?(\s|$)/,                                               // rascunho automático
  /^opcoes?(\s|$)/,                                                   // liga/desliga funções
  /^(pausa|pausar|retoma|retomar|pausada|retomada)(\s|$)/,            // pausar contato
  /^(reinicia|reiniciar|reinicie|pode reiniciar|reiniciar a ponte)(\s|$)/, // reinício seguro
  /^(lista|listar)(\s|$)/,                                            // números autorizados
  /^(modo|ia assumir|ia voltar)(\s|$)/,                               // qual IA responde
  /^(desliga|desligar|parar?)(\s|$)/,                                 // desligar
];

/** O texto é um comando de administração (do painel)? */
function ehComandoAdmin(texto) {
  const t = normalizarOpcao(texto).trim();
  if (!t) return false;
  return ADMIN.some((r) => r.test(t));
}

/**
 * O que fazer com uma mensagem do grupo "Meu".
 * Devolve 'cadeia' (comportamento antigo), 'admin' ou 'ia'.
 */
function decidirMeu({ texto, modoConsole = false } = {}) {
  if (!modoConsole) return 'cadeia';
  return ehComandoAdmin(texto) ? 'admin' : 'ia';
}

module.exports = { ehComandoAdmin, decidirMeu };
