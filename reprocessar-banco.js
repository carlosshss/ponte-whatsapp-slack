#!/usr/bin/env node
'use strict';
// f06 (etapa 5): aplica ao que já está GRAVADO no estado.json as correções do Banco/Gastos que só valiam daí em diante.
//
// O que a f06 mexe e o que fica gravado (evidência no código):
//  - Zeros de meses sem histórico: NÃO são gravados. fluxo.js saldosPorMes() recalcula cada mês a cada leitura a partir das
//    transações e de estado.banco.saldos (só o saldo de hoje é gravado); mês sem dado sai null ali. Aqui só se conta
//    quantas contas gravadas em banco.saldos.contas estão sem valor numérico (saem como "parcial", nunca como zero).
//  - estado.banco.leituras.extrato: NÃO é gravado por aqui. contas.js (leituraBanco/leiturasDoBanco) e painel.js (leituraExtrato)
//    já usam estado.banco.ultimo como validaEm quando leituras.extrato não existe, e banco.js (anotarLeitura, após cada leitura
//    do extrato) grava o campo sozinho. Aqui só se conta quando ele falta.
//  - Gastos duplicados com o mesmo pluggyId: SÃO gravados (estado.extras.gastos). Antes da FIN07 o comando "explico" lançava
//    um segundo gasto para uma transação que já era gasto (banco.js, comando explico). Aqui os duplicados viram um só.
//    Fica o gasto que o dono decidiu (vinculo manual / manual) ou, na falta, o confirmado, ou o primeiro; os campos que só os
//    outros tinham (documento, nota...) passam para ele; as ligações de B.vinculos apontam para ele. Cada junção fica em
//    estado.banco.juntados (com o gasto removido inteiro). Se os duplicados diferem em valor, ou se dois já decididos têm
//    categorias diferentes, NÃO se junta nada: o grupo é só listado.
// Nunca toca: contas, config, cofre, outros campos de extras (estabCats, gastoSeq...) nem a categoria/confirmação do dono.
// Idempotente. Uso: node reprocessar-banco.js [arquivo-de-estado] [--simular]
//   sem argumento usa BASE (variável de ambiente) ou a pasta do programa (estado.json).
//   --simular mostra antes/depois sem gravar; sem a flag copia o arquivo para backup com data antes de gravar.
const fs = require('fs');
const path = require('path');

const caminhoPadrao = (env = process.env) => path.join(env.BASE || __dirname, 'estado.json');
const centavos = (v) => Math.round(Number(v) * 100);
const doDono = (g) => !!(g && ((g.vinculo && g.vinculo.tipo === 'manual') || g.manual === true));
const decidido = (g) => doDono(g) || g.confirmado === true;
const CAMPOS_HERDADOS = ['documento', 'nota', 'empresa', 'ramo', 'cartao', 'estab', 'detalhe'];

/** Aplica ao estado em memória. Devolve { gastos, grupos, juntados, conflitos, contasSemSaldo, extratoAusente, amostra }. */
function reprocessar(estado, { agora = Date.now(), amostra = 5 } = {}) {
  const protegido = JSON.stringify([estado && estado.contas, estado && estado.config]);
  const X = estado && estado.extras, B = estado && estado.banco;
  const gastos = X && Array.isArray(X.gastos) ? X.gastos : [];
  const contasSemSaldo = ((B && B.saldos && B.saldos.contas) || []).filter((c) => !(c && c.valor !== null && c.valor !== undefined && Number.isFinite(Number(c.valor)))).length;
  const extratoAusente = !!(B && B.ultimo && !(B.leituras && B.leituras.extrato && B.leituras.extrato.validaEm));

  const porId = new Map();
  for (const g of gastos) if (g && g.pluggyId) { const k = String(g.pluggyId); (porId.get(k) || porId.set(k, []).get(k)).push(g); }
  const grupos = [...porId.entries()].filter(([, l]) => l.length > 1);
  const juntados = [], conflitos = [], remover = new Set(), troca = new Map();
  for (const [pluggyId, lista] of grupos) {
    const mesmoValor = lista.every((g) => centavos(g.valor) === centavos(lista[0].valor));
    const dec = lista.filter(decidido);
    const catsDiferentes = new Set(dec.map((g) => g.cat)).size > 1;
    if (!mesmoValor || catsDiferentes) { conflitos.push({ pluggyId, motivo: !mesmoValor ? 'valores diferentes' : 'dono decidiu categorias diferentes', ids: lista.map((g) => g.id) }); continue; }
    const fica = lista.find(doDono) || lista.find(decidido) || lista[0];
    const saem = lista.filter((g) => g !== fica);
    for (const o of saem) {
      for (const c of CAMPOS_HERDADOS) if ((fica[c] === undefined || fica[c] === null || fica[c] === '') && o[c] !== undefined && o[c] !== null && o[c] !== '') fica[c] = o[c];
      remover.add(o); troca.set(String(o.id), fica.id);
    }
    juntados.push({ pluggyId, ficou: fica.id, cat: fica.cat, removidos: saem.map((o) => JSON.parse(JSON.stringify(o))) });
  }
  if (juntados.length) {
    X.gastos = gastos.filter((g) => !remover.has(g));
    for (const v of (B && Array.isArray(B.vinculos) ? B.vinculos : [])) {
      if (!Array.isArray(v.gastos)) continue;
      const vistos = new Set(); const novos = [];
      for (const r of v.gastos) { const id = r && troca.has(String(r.id)) ? troca.get(String(r.id)) : r && r.id; if (vistos.has(String(id))) continue; vistos.add(String(id)); novos.push(r && troca.has(String(r.id)) ? { ...r, id } : r); }
      v.gastos = novos;
    }
    B.juntados = [...(B.juntados || []), ...juntados.map((j) => ({ ...j, em: agora }))].slice(-200);
  }
  if (JSON.stringify([estado && estado.contas, estado && estado.config]) !== protegido) throw new Error('reprocessar-banco: campo protegido mudou; abortado');
  return { gastos: gastos.length, grupos: grupos.length, juntados: juntados.length, conflitos, contasSemSaldo, extratoAusente, amostra: juntados.slice(0, amostra) };
}

function executar(arquivo, { simular = false, agora = Date.now(), log = console.log } = {}) {
  const estado = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const antesTxt = JSON.stringify(estado);
  const r = reprocessar(estado, { agora });
  log(`Arquivo: ${arquivo}${simular ? ' (simulação: nada será gravado)' : ''}`);
  log(`Gastos gravados: ${r.gastos}. Pares com o mesmo pluggyId: ${r.grupos}. Juntados: ${r.juntados}.`);
  for (const x of r.amostra) log(`  ${x.pluggyId}: gasto ${x.ficou} (${x.cat}) ficou; saiu ${x.removidos.map((o) => o.id).join(', ')}`);
  for (const c of r.conflitos) log(`  NÃO juntado ${c.pluggyId} (${c.motivo}): gastos ${c.ids.join(', ')}`);
  log(`Zeros de meses sem histórico: não são gravados (recalculados a cada leitura). Contas sem saldo numérico gravado: ${r.contasSemSaldo}.`);
  log(`Hora da leitura do extrato: ${r.extratoAusente ? 'não gravada, mas lida de banco.ultimo e gravada na próxima leitura do banco' : 'já gravada'}. Nada a reprocessar.`);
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
module.exports = { reprocessar, executar, caminhoPadrao };
