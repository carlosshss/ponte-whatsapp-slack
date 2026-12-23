'use strict';
/**
 * O lado da Ponte, para os testes do leitor separado: apps-casa.js e ofertas.js de verdade, com o estado em <pasta>/estado.json.
 * Uso: LEITOR_URL=... node apoio-ponte-falsa.js <pasta>. O arquivo `pedir` (um alvo) faz o pedido ao ligar; `morre-ponte-<n>`
 * derruba o processo na hora de gravar o resultado n; `mudo` é o WhatsApp ainda desligado. Cada mensagem vai para mensagens.log.
 */
const fs = require('node:fs');
const path = require('node:path');
const { criarAppsCasa } = require('./apps-casa');
const { criarLeitorCliente } = require('./leitor-cliente');
const { criarOfertas } = require('./ofertas');
const { gravarAtomico } = require('./gravacao-atomica');

const base = process.argv[2], em = (f) => path.join(base, f);
const estado = (() => { try { return JSON.parse(fs.readFileSync(em('estado.json'), 'utf8')); } catch { return {}; } })();
const log = (t) => fs.appendFileSync(em('ponte.log'), t + '\n');
function salvarEstado() {
  const n = estado.appsLojas?.leitor?.n;
  if (n && fs.existsSync(em('morre-ponte-' + n))) { fs.rmSync(em('morre-ponte-' + n)); process.kill(process.pid, 'SIGKILL'); }
  gravarAtomico(em('estado.json'), JSON.stringify(estado));
}
const cliente = criarLeitorCliente({ base, log, podeAvisar: () => !fs.existsSync(em('mudo')), limites: { tentar: 50, fora: 100, espera: 500 } });
const casa = criarAppsCasa({ estado, salvarEstado, log, motorDe: cliente.motorDe, ofertas: criarOfertas({ base, estado, salvarEstado }),
  apps: new Proxy({}, { get: (_o, k) => { throw new Error('a Ponte tentou usar o celular: ' + String(k)); } }),
  ...(fs.existsSync(em('com-folhas')) ? { folhas: { folha: require('./folha'), base, podeAvisar: () => !fs.existsSync(em('mudo')), avisar: async (t) => { fs.appendFileSync(em('mensagens.log'), t + '\n'); return true; } } } : {}),
  listar: () => [{ nome: 'Leite', estado: 'tem' }, { nome: 'Sabonete', estado: 'tem' }], compras: () => [{ nome: 'Leite 1L', qtd: 1, un: 'l', total: 9 }],
  precos: () => ({ registrar: (item, r) => { (estado.registrados = estado.registrados || []).push([item.nome, r.melhor?.preco ?? null]); } }),
  avisar: async (t) => { if (fs.existsSync(em('mudo'))) return false; fs.appendFileSync(em('mensagens.log'), t.replace(/\n/g, ' / ') + '\n'); return true; } });
cliente.iniciar();
setInterval(() => casa.tique(), 100);
if (fs.existsSync(em('pedir'))) { const alvo = fs.readFileSync(em('pedir'), 'utf8').trim(); fs.rmSync(em('pedir')); casa.atualizar(alvo).fim.then((t) => log('fim: ' + t)); }
console.log('ligada');
