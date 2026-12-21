#!/usr/bin/env node
'use strict';
// Reprocessa o que o FINANCEIRO deixou gravado e é DERIVADO: as faturas lidas do banco em estado.banco.cartoes.lista.
// Antes da FIN01, uma fatura podia ser gravada com valor negativo ("crédito") que era só a subtração das parcelas.
// Aqui, esse valor sem prova vira "a conferir" (aVista/ajuste nulos, leitura parcial), como o código atual faz na leitura.
//
// O que NÃO é gravado, então não há o que corrigir: receitas/despesas do Extrato e do Banco (calculadas a cada leitura
// pelo financeiro-consolidado.js e fluxo.js, que já separam transferência própria) e o saldo livre (contas.livre()).
// Nunca toca: contas.lanc (o que o dono lançou ou classificou), extras, config, cofre, nem o total devido já gravado.
// Crédito comprovado (saldo negativo do próprio provedor, igual ao valor da fatura) é mantido. Cartão sem a conferência
// gravada (estado muito antigo) não tem como ser julgado: fica como está e é listado.
// Idempotente. Uso: node reprocessar-financeiro.js [arquivo-de-estado] [--simular]
//   sem argumento usa BASE (variável de ambiente) ou a pasta do programa (estado.json).
//   --simular mostra antes/depois sem gravar; sem a flag copia o arquivo para backup com data antes de gravar.
const fs = require('fs');
const path = require('path');

const MOTIVO = 'valor derivado negativo descartado (reprocessado)';
const caminhoPadrao = (env = process.env) => path.join(env.BASE || __dirname, 'estado.json');

/** Crédito inventado: fatura negativa que o saldo do próprio provedor não comprova. */
function creditoSemProva(c) {
  if (!c || typeof c.aVista !== 'number' || c.aVista >= 0) return false;
  const saldo = c.conferencia ? c.conferencia.saldoProvedor : undefined;
  if (saldo === undefined) return null; // sem conferência gravada: não dá para julgar
  return !(typeof saldo === 'number' && saldo < 0 && Math.abs(saldo - c.aVista) < 0.005);
}

function corrigir(c) {
  c.aVista = null; c.ajuste = null; c.parcial = true; c.motivoParcial = MOTIVO; c.creditoComprovado = 0;
  if (c.valores) {
    c.valores.faturaAberta = { ...(c.valores.faturaAberta || {}), valor: null, centavos: null, origem: 'desconhecido', parcial: true, motivo: MOTIVO };
    c.valores.creditoComprovado = { ...(c.valores.creditoComprovado || {}), valor: 0, abateDoDevido: false };
    c.valores.diferencaNaoConciliada = { valor: 0, sinal: 'nenhuma', explicada: false };
  }
  if (c.conferencia) Object.assign(c.conferencia, { faturaAberta: null, diferenca: null, bate: false, origem: 'desconhecido', parcial: true, motivo: MOTIVO, creditoComprovado: 0, diferencaNaoConciliada: 0, comprasNaoDetalhadas: null });
}

/** Aplica ao estado em memória. Devolve { mudados, semConferencia, total, amostra }. */
function reprocessar(estado, { amostra = 5 } = {}) {
  const lista = estado && estado.banco && estado.banco.cartoes && Array.isArray(estado.banco.cartoes.lista) ? estado.banco.cartoes.lista : [];
  const protegido = JSON.stringify([estado && estado.contas, estado && estado.extras]);
  const mudados = [], semConferencia = [];
  for (const c of lista) {
    const r = creditoSemProva(c);
    if (r === null) { semConferencia.push(c.nome); continue; }
    if (!r) continue;
    const antes = c.aVista;
    corrigir(c);
    mudados.push({ cartao: c.nome, antes, depois: null });
  }
  if (JSON.stringify([estado && estado.contas, estado && estado.extras]) !== protegido) throw new Error('reprocessar-financeiro: campo protegido mudou; abortado');
  return { total: lista.length, mudados: mudados.length, semConferencia, amostra: mudados.slice(0, amostra) };
}

function executar(arquivo, { simular = false, agora = Date.now(), log = console.log } = {}) {
  const estado = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const antesTxt = JSON.stringify(estado);
  const r = reprocessar(estado);
  log(`Arquivo: ${arquivo}${simular ? ' (simulação: nada será gravado)' : ''}`);
  log(`Faturas lidas no estado: ${r.total}. Com crédito sem prova: ${r.mudados}.`);
  for (const x of r.amostra) log(`  ${x.cartao}: ${x.antes} -> a conferir`);
  if (r.semConferencia.length) log('Sem conferência gravada (não julgadas): ' + r.semConferencia.join(', '));
  log('Receitas, despesas e saldo livre não são gravados: são recalculados a cada leitura. Nada a reprocessar neles.');
  let backup = null;
  if (!simular && JSON.stringify(estado) !== antesTxt) {
    const d = new Date(agora), p2 = (n) => String(n).padStart(2, '0');
    backup = arquivo + '.bak-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
    fs.copyFileSync(arquivo, backup, fs.constants.COPYFILE_EXCL);
    const tmp = arquivo + '.tmp-reprocessar';
    fs.writeFileSync(tmp, JSON.stringify(estado)); fs.renameSync(tmp, arquivo);
    log('Backup: ' + backup + '. Gravado.');
  } else if (!simular) log('Nada a alterar: nada foi gravado e nenhum backup foi criado.');
  return { ...r, backup, gravou: !!backup };
}

if (require.main === module) {
  const args = process.argv.slice(2), simular = args.includes('--simular');
  const arq = args.find((a) => !a.startsWith('--')) || caminhoPadrao();
  if (!fs.existsSync(arq)) { console.error('Arquivo não encontrado: ' + arq); process.exit(1); }
  executar(arq, { simular });
}
module.exports = { reprocessar, executar, caminhoPadrao, creditoSemProva };
