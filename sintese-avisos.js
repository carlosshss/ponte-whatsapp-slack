'use strict';
// T-0249/R18 — Orquestração de consultas e síntese de respostas.
// Um pedido analítico consulta TODAS as fontes reais (em paralelo), consolida num contexto
// estruturado (com as fontes ausentes ditas como ausentes, nunca como zero) e entrega UMA
// resposta — a interpretação é da IA, os dados são sempre dos módulos.
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const CATEGORIAS_ESTOQUE = [
  ['animais', /racao|areia|pet|gato|cachorro/],
  ['limpeza', /sabao|detergente|desinfetante|amaciante|agua sanitaria|esponja|luva|saco de lixo|lustra/],
  ['higiene', /papel higienico|lenco|shampoo|condicionador|sabonete|pasta de dente|creme de barbear|higiene|desodorante|absorvente/],
  ['bebidas', /suco|cafe|cha|refri|cerveja|agua mineral|leite/],
  ['alimentos', /arroz|feijao|macarrao|farinha|acucar|sal|oleo|azeite|molho|extrato|tomate|ovo|pao|queijo|presunto|manteiga|creme de leite|tapioca|alho|tempero|caldo/],
  ['casa', /pilha|lampada|bateria|filtro|saco|plastico|papel toalha|guardanapo/],
];

/** Consulta as fontes em paralelo; fonte null/erro entra como INDISPONÍVEL (nunca como vazio). */
async function consultarFontes(fontes) {
  const nomes = Object.keys(fontes || {});
  const resultados = await Promise.allSettled(nomes.map((n) => Promise.resolve().then(() => fontes[n]())));
  const dados = {}, indisponiveis = [];
  nomes.forEach((n, i) => {
    const r = resultados[i];
    if (r.status === 'fulfilled' && r.value != null) dados[n] = r.value;
    else indisponiveis.push(n);
  });
  return { dados, indisponiveis };
}

/** Resumo financeiro determinístico: cada verba é uma; falta de dado ≠ zero. */
function resumoFinanceiro(dados) {
  const g = (dados && dados.gastos) || [];
  const mes = new Date().toISOString().slice(0, 7);
  const doMes = g.filter((x) => String(x.dia || '').startsWith(mes));
  const porCategoria = {};
  for (const x of doMes) porCategoria[x.cat || 'outros'] = (porCategoria[x.cat || 'outros'] || 0) + Math.abs(Number(x.valor) || 0);
  const contas = (dados && dados.contas) || {};
  const v = (x) => (x == null ? 'não informado' : x);
  return {
    'saldo corrente': v(dados && dados.saldoCorrente),
    'reservas': v(dados && dados.reservas),
    'comprometido (contas em aberto)': v(contas.emAberto),
    'faturas atuais': v(dados && dados.faturasAtuais),
    'gasto do mês': doMes.length ? Math.round(doMes.reduce((s, x) => s + Math.abs(Number(x.valor) || 0), 0) * 100) / 100 : 'sem lançamentos no mês',
    'por categoria': Object.keys(porCategoria).length ? porCategoria : 'sem dados',
    'última sincronização': v(dados && dados.sincronizadoEm),
  };
}

/** Estoque agrupado por categoria; falta × acabando separados; sem repetir "acabou" por item. */
function resumoEstoque(itens) {
  const grupos = {};
  for (const i of itens || []) {
    const nome = String(i.nome || '');
    const cat = (CATEGORIAS_ESTOQUE.find(([, rx]) => rx.test(norm(nome))) || ['outros'])[0];
    (grupos[cat] = grupos[cat] || []).push(i);
  }
  const saida = [];
  for (const [cat, lista] of Object.entries(grupos)) {
    const emFalta = lista.filter((i) => i.estado === 'acabou').map((i) => i.nome);
    const acabando = lista.filter((i) => i.estado === 'acabando' || i.estado === 'pouco').map((i) => i.nome);
    const linhas = [];
    if (emFalta.length) linhas.push('em falta: ' + emFalta.join(', '));
    if (acabando.length) linhas.push('acabando: ' + acabando.join(', '));
    const outros = lista.filter((i) => !i.estado || !['acabou', 'acabando', 'pouco'].includes(i.estado));
    if (outros.length) linhas.push('ok: ' + outros.map((i) => i.nome).join(', '));
    saida.push({ categoria: cat, linhas });
  }
  return saida;
}

/** Contexto estruturado para a IA analisar: dados reais + o que faltou. */
function consolidar(pedido, { dados, indisponiveis }, extras = {}) {
  const partes = [`PEDIDO DO DONO: ${pedido}`];
  if (extras.anterior) partes.push(`ANÁLISE ANTERIOR DO MESMO ASSUNTO (contexto): ${extras.anterior}`);
  if (extras.periodo) partes.push(`PERÍODO DE REFERÊNCIA: ${extras.periodo}`);
  for (const [nome, valor] of Object.entries(dados)) {
    partes.push(`FONTE ${nome.toUpperCase()}:\n${typeof valor === 'string' ? valor : JSON.stringify(valor).slice(0, 3000)}`);
  }
  if (indisponiveis.length) partes.push(`FONTES INDISPONÍVEIS (diga isso na resposta; NÃO trate como zero nem como vazio): ${indisponiveis.join(', ')}`);
  return partes.join('\n\n');
}

/** Garante que a resposta final não trunque palavra no meio nem ecos do pedido inteiro. */
function cortesia(texto, pedido = '') {
  let t = String(texto || '').trim();
  if (t.length > 4000) { t = t.slice(0, 4000); const esp = t.lastIndexOf(' '); if (esp > 3000) t = t.slice(0, esp) + '…'; }
  const eco = String(pedido || '').trim();
  if (eco.length > 40 && t.includes(eco)) t = t.replace(eco, 'isso');
  return t;
}

module.exports = { consultarFontes, consolidar, resumoFinanceiro, resumoEstoque, cortesia, CATEGORIAS_ESTOQUE };
