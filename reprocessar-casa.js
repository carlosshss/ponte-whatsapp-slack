#!/usr/bin/env node
'use strict';
// Reprocessa os dados da Casa já gravados com as regras atuais (identidade, embalagem, contrato de compatibilidade).
// Idempotente. Só mexe nos campos DERIVADOS das cotações em estado.precosEstoque (compativel, kit, motivoIncompativel,
// revalidacaoPendente e o estado das alternativas). Nunca escreve o que o dono informou ou classificou:
// embalagensItens.respostas, extras (cadastro/estoque), pedidos, linksCompra, ofertasMercado, notas. Nada é apagado.
// Uso: node reprocessar-casa.js [arquivo-de-estado] [--simular]
//   sem argumento usa BASE (variável de ambiente) ou a pasta do programa, como a Ponte (estado.json).
//   --simular mostra antes/depois sem gravar; sem a flag copia o arquivo para backup com data antes de gravar.
const fs = require('fs');
const path = require('path');

const PROTEGIDOS = ['embalagensItens', 'extras', 'pedidos', 'linksCompra', 'ofertasMercado', 'notas'];
const CHAVES_ALT = ['estadoAlternativa', 'motivo'];

function caminhoPadrao(env = process.env) { return path.join(env.BASE || __dirname, 'estado.json'); }

function contagens(estado, listar, agora) {
  const { classificarCotacao } = require('./precos-estoque');
  const EM = require('./embalagem-item');
  const total = {};
  for (const r of Object.values((estado.precosEstoque || {}).itens || {})) {
    if (!r || !r.nome) continue;
    const item = listar().find((i) => String(i.nome).toLowerCase() === String(r.nome).toLowerCase()) || { nome: r.nome };
    const s = classificarCotacao(item, r, agora, { embalagem: EM.embalagemParaItem(item, estado) }).estado;
    total[s] = (total[s] || 0) + 1;
  }
  return total;
}

/** Aplica as regras atuais ao estado (em memória). Devolve { mudou, antes, depois, amostra }. */
function reprocessar(estado, { agora = Date.now(), amostra = 5 } = {}) {
  const { criarExtras } = require('./extras');
  const { revalidarPrecos } = require('./precos-estoque');
  const A = require('./apps-casa');
  const EM = require('./embalagem-item');
  const P = estado.precosEstoque;
  if (!P || !P.itens) return { mudou: false, antes: {}, depois: {}, amostra: [], itensMudados: 0 };
  // a lista de itens é montada numa cópia: ler o cadastro não pode alterar o estado a gravar
  const copia = structuredClone(estado);
  const listar = () => criarExtras({ base: require('os').tmpdir(), cfg: {}, estado: copia, salvarEstado() {} }).listaEstoque();
  const lista = listar();
  const itemDe = (r) => lista.find((i) => String(i.nome).toLowerCase() === String(r.nome).toLowerCase()) || { nome: r.nome };
  const gravadas = () => { const c = { compativel: 0, incompativel: 0 }; for (const r of Object.values(P.itens)) if (r && r.atual) c[r.atual.compativel === false ? 'incompativel' : 'compativel']++; return c; };
  const flagsAntes = gravadas();
  const antes = contagens(estado, () => lista, agora);
  const fotos = new Map(Object.entries(P.itens).map(([k, r]) => [k, JSON.stringify(r)]));
  const protegidos = JSON.stringify(PROTEGIDOS.map((k) => estado[k]));
  revalidarPrecos(P, () => lista, () => {}, estado);
  for (const r of Object.values(P.itens)) {
    if (!r || !r.nome || !r.atual || !Array.isArray(r.atual.alternativas)) continue;
    const item = itemDe(r), embalagem = EM.embalagemParaItem(item, estado);
    for (const a of r.atual.alternativas) {
      if (!a || !a.produto) continue;
      const est = A.motivoEstruturado(item, a.produto, { embalagem });
      const novo = est && ['medida_diferente', 'medida_base_diferente', 'kit_diferente', 'medida_cadastro_indefinida', 'medida_anuncio_ausente'].includes(est.tipo) ? est : null;
      a.estadoAlternativa = novo ? 'conferir_tamanho' : (est ? a.estadoAlternativa : 'ok');
      if (novo) a.motivo = novo.texto; else if (!est) delete a.motivo;
    }
  }
  if (JSON.stringify(PROTEGIDOS.map((k) => estado[k])) !== protegidos) throw new Error('reprocessar-casa: campo protegido mudou; abortado');
  const mudados = Object.entries(P.itens).filter(([k, r]) => JSON.stringify(r) !== fotos.get(k));
  const depois = contagens(estado, () => lista, agora);
  const flagsDepois = gravadas();
  const revalMudou = JSON.stringify(P.revalidacao || null);
  return { mudou: mudados.length > 0 || false, flagsAntes, flagsDepois, antes, depois, itensMudados: mudados.length,
    amostra: mudados.slice(0, amostra).map(([k, r]) => ({ item: r.nome || k, antes: resumo(JSON.parse(fotos.get(k))), depois: resumo(r) })), revalidacao: revalMudou };
}
function resumo(r) {
  const a = r.atual || {};
  return { compativel: a.compativel, kit: a.kit, motivoIncompativel: a.motivoIncompativel || null, revalidacaoPendente: !!r.revalidacaoPendente, historico: (r.hist || []).length };
}

function executar(arquivo, { simular = false, agora = Date.now(), log = console.log } = {}) {
  const estado = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const antesTxt = JSON.stringify(estado);
  const r = reprocessar(estado, { agora });
  log(`Arquivo: ${arquivo}${simular ? ' (simulação: nada será gravado)' : ''}`);
  log('Marcas gravadas nas cotações, antes: ' + JSON.stringify(r.flagsAntes) + ' | depois: ' + JSON.stringify(r.flagsDepois));
  log('Cotações por estado (regras atuais), antes: ' + JSON.stringify(r.antes));
  log('Cotações por estado (regras atuais), depois: ' + JSON.stringify(r.depois));
  log(`Registros alterados: ${r.itensMudados}`);
  for (const x of r.amostra) log('  ' + x.item + ': ' + JSON.stringify(x.antes) + ' -> ' + JSON.stringify(x.depois));
  let backup = null;
  const alterouEstado = JSON.stringify(estado) !== antesTxt;
  if (!simular && alterouEstado) {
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
