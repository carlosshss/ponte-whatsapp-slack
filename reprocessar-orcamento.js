#!/usr/bin/env node
'use strict';
// Reprocessa o que o ORÇAMENTO DA CASA deixou gravado, para a classificação por estabelecimento (orcamento.js).
// A classificação nova é aplicada NA LEITURA (escopoDoGasto + extras.escopoCasa): identificado, a classificar e fora por
// regra são recalculados a cada leitura por doPainel (doPainelMes) e não são gravados. O que sobra para gravar é só a higiene das
// regras e das perguntas do dono, em extras.escopoCasa e extras.escopoPerguntas:
//   (a) chaves de escopoCasa regravadas com chaveEstab (a leitura só acha a regra pela chave normalizada); chaves que
//       colidem são juntadas e vale a resposta mais recente (campo em);
//   (b) regra inválida (não é objeto ou casa diferente de true/false) removida: a leitura já a ignora;
//   (c) escopoPerguntas: sai a pergunta já respondida, malformada ou com mais de 30 dias.
// NUNCA toca extras.gastos nem nenhum campo que o dono classificou à mão (cat, area, domestica, confirmado, explicado):
// se qualquer outro campo do estado mudar, o script aborta sem gravar. Idempotente: a segunda rodada não muda nada.
// Uso: node reprocessar-orcamento.js [--estado <arquivo>] [--simular]   (também aceita o arquivo como 1º argumento)
//   sem arquivo usa BASE (variável de ambiente) ou a pasta do programa (estado.json), como os outros reprocessar-*.
//   --simular mostra os números por mês e as mudanças sem gravar; sem a flag copia o arquivo para backup com data antes.
// Trava: este script NÃO usa trava (os outros reprocessar-* também não). Quem roda deve parar a Ponte e criar a trava
// do estado antes de gravar, e liberar depois. A simulação não grava e pode rodar com a Ponte ligada.
const fs = require('fs');
const path = require('path');
const O = require('./orcamento');

const DIA_MS = 86400000, VALIDADE_PERGUNTA = 30 * DIA_MS;
const caminhoPadrao = (env = process.env) => path.join(env.BASE || __dirname, 'estado.json');
const ehObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const em = (r) => (Number.isFinite(Number(r && r.em)) ? Number(r.em) : 0);

/** Aplica a higiene ao estado em memória. Devolve as mudanças (listas legíveis). */
function higiene(estado, agora) {
  const X = estado.extras;
  const mud = { normalizadas: [], juntadas: [], invalidas: [], perguntasRemovidas: [] };
  if (!ehObj(X)) return mud;
  if (ehObj(X.escopoCasa)) {
    const novo = {}, origem = {};
    for (const [k, r] of Object.entries(X.escopoCasa)) {
      if (!ehObj(r) || !(r.casa === true || r.casa === false)) { mud.invalidas.push(k); continue; }
      const nk = O.chaveEstab(k);
      if (!nk) { mud.invalidas.push(k); continue; }
      const velho = novo[nk];
      // vale a mais recente; empate: a que já estava na chave normalizada, senão a primeira gravada
      if (velho && (em(r) < em(velho) || (em(r) === em(velho) && origem[nk] === nk))) { mud.juntadas.push({ chave: nk, descartada: k, mantida: origem[nk] }); continue; }
      if (velho) mud.juntadas.push({ chave: nk, descartada: origem[nk], mantida: k });
      novo[nk] = r; origem[nk] = k;
    }
    for (const [nk, k] of Object.entries(origem)) if (nk !== k) mud.normalizadas.push({ de: k, para: nk });
    // ordem estável (alfabética): a regravação não depende da ordem de entrada e a 2ª rodada não muda nada
    const ordenado = {};
    for (const nk of Object.keys(novo).sort()) ordenado[nk] = novo[nk];
    if (JSON.stringify(ordenado) !== JSON.stringify(X.escopoCasa)) X.escopoCasa = ordenado;
  }
  if (ehObj(X.escopoPerguntas)) {
    const respondidas = ehObj(X.escopoCasa) ? X.escopoCasa : {};
    for (const [k, p] of Object.entries(X.escopoPerguntas)) {
      const motivo = !ehObj(p) || !Number.isFinite(Number(p.em)) ? 'malformada' : respondidas[k] || respondidas[O.chaveEstab(k)] ? 'respondida' : agora - Number(p.em) > VALIDADE_PERGUNTA ? 'antiga' : null;
      if (motivo) { mud.perguntasRemovidas.push({ chave: k, motivo }); delete X.escopoPerguntas[k]; }
    }
  }
  return mud;
}

function mesesDoEstado(estado) {
  const s = new Set();
  for (const g of (estado.extras && estado.extras.gastos) || []) if (g && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(String(g.dia || ''))) s.add(String(g.dia).slice(0, 7));
  return [...s].sort();
}
function numeros(estado, mes, agora) {
  const r = O.doPainel(estado, mes, agora, { comPorMes: false });
  return { identificado: r.total.conhecido, aClassificar: r.aClassificar.total, qtdAClassificar: r.aClassificar.quantidade,
    foraPorRegra: r.foraPorRegra.total, qtdForaPorRegra: r.foraPorRegra.quantidade };
}

/** Calcula os números por mês (sem regra, antes e depois) e aplica a higiene ao estado. */
function reprocessar(estado, { agora = Date.now() } = {}) {
  const meses = mesesDoEstado(estado);
  const semRegra = structuredClone(estado);
  if (semRegra.extras) delete semRegra.extras.escopoCasa;
  const antes = Object.fromEntries(meses.map((m) => [m, numeros(estado, m, agora)]));
  const semR = Object.fromEntries(meses.map((m) => [m, numeros(semRegra, m, agora)]));
  const resto = () => JSON.stringify({ ...estado, extras: { ...(estado.extras || {}), escopoCasa: 0, escopoPerguntas: 0 } });
  const protegido = resto();
  const gastos = JSON.stringify((estado.extras && estado.extras.gastos) || null);
  const mudancas = higiene(estado, agora);
  if (resto() !== protegido || JSON.stringify((estado.extras && estado.extras.gastos) || null) !== gastos) throw new Error('reprocessar-orcamento: campo protegido mudou; abortado');
  const depois = Object.fromEntries(meses.map((m) => [m, numeros(estado, m, agora)]));
  const total = mudancas.normalizadas.length + mudancas.juntadas.length + mudancas.invalidas.length + mudancas.perguntasRemovidas.length;
  return { meses, semRegra: semR, antes, depois, mudancas, mudou: total > 0 };
}

const brl = (n) => n.toFixed(2).replace('.', ',');
function executar(arquivo, { simular = false, agora = Date.now(), log = console.log } = {}) {
  const estado = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const antesTxt = JSON.stringify(estado);
  const r = reprocessar(estado, { agora });
  log(`Arquivo: ${arquivo}${simular ? ' (simulação: nada será gravado)' : ''}`);
  log('Classificação por estabelecimento é aplicada na leitura; só se grava a higiene de extras.escopoCasa e extras.escopoPerguntas.');
  for (const m of r.meses) {
    const s = r.semRegra[m], a = r.antes[m], d = r.depois[m];
    log(`${m}: sem regra: identificado ${brl(s.identificado)}, a classificar ${brl(s.aClassificar)}`);
    log(`  antes:  identificado ${brl(a.identificado)}, a classificar ${brl(a.aClassificar)} (${a.qtdAClassificar}), fora por regra ${brl(a.foraPorRegra)} (${a.qtdForaPorRegra})`);
    log(`  depois: identificado ${brl(d.identificado)}, a classificar ${brl(d.aClassificar)} (${d.qtdAClassificar}), fora por regra ${brl(d.foraPorRegra)} (${d.qtdForaPorRegra})`);
  }
  if (!r.meses.length) log('Nenhum mês com gastos.');
  const c = r.mudancas;
  log(`A gravar: ${c.normalizadas.length} chave(s) normalizada(s), ${c.juntadas.length} duplicada(s) juntada(s), ${c.invalidas.length} regra(s) inválida(s) removida(s), ${c.perguntasRemovidas.length} pergunta(s) removida(s).`);
  for (const x of c.normalizadas) log(`  chave: "${x.de}" -> "${x.para}"`);
  for (const x of c.juntadas) log(`  junta "${x.chave}": fica "${x.mantida}", sai "${x.descartada}"`);
  for (const k of c.invalidas) log(`  regra inválida removida: "${k}"`);
  for (const x of c.perguntasRemovidas) log(`  pergunta removida (${x.motivo}): "${x.chave}"`);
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
  const i = args.indexOf('--estado');
  const arq = i >= 0 ? args[i + 1] : args.find((a) => !a.startsWith('--')) || caminhoPadrao();
  if (!arq || !fs.existsSync(arq)) { console.error('Arquivo não encontrado: ' + arq); process.exit(1); }
  try { executar(arq, { simular }); } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = { reprocessar, executar, caminhoPadrao, higiene };
