'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Ordem explícita para os testes que inspecionam prompts e contratos do agente.
function arquivosAgente() {
  return ['agente.js', 'agente-comum.js', 'agente-balcao.js', 'agente-anexos.js', 'agente-pedidos.js', 'agente-decisoes.js', 'agente-conversa.js', 'agente-menu.js', 'agente-status.js'];
}

function lerAgenteFonte() {
  return arquivosAgente().map(nome => fs.readFileSync(path.join(__dirname, nome), 'utf8')).join('\n');
}

module.exports = { arquivosAgente, lerAgenteFonte };
