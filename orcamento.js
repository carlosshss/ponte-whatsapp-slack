'use strict';
// R21 (T-0235): orçamento doméstico e planejamento mensal. Previsto/comprometido/realizado/
// restante por mês e categoria com a MESMA regra de cálculo; despesa que aparece em duas
// fontes conta uma vez (divergência fica visível); plano do mês ordena por urgência e marca
// valor pendente quando não há preço. Nada aqui substitui dinheiro real em conta.

const moeda = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const CATEGORIAS = ['alimentacao', 'higiene', 'limpeza', 'pet', 'manutencao', 'utilidades', 'outros'];
const CAT_MAPA = {
  alimentacao: 'alimentacao', alimentação: 'alimentacao', mercado: 'alimentacao', supermercado: 'alimentacao',
  feira: 'alimentacao', padaria: 'alimentacao', acougue: 'alimentacao', hortifruti: 'alimentacao',
  higiene: 'higiene',
  // Saúde não prova despesa doméstica nem higiene; sem vínculo explícito fica a classificar.
  limpeza: 'limpeza', pet: 'pet', gatos: 'pet', racao: 'pet', ração: 'pet', petshop: 'pet',
  manutencao: 'manutencao', manutenção: 'manutencao', construcao: 'manutencao', construção: 'manutencao',
  material: 'manutencao', reforma: 'manutencao', ferragem: 'manutencao',
  utilidades: 'utilidades', 'casa e contas': 'utilidades', casa: 'utilidades', contas: 'utilidades',
  luz: 'utilidades', agua: 'utilidades', energia: 'utilidades', internet: 'utilidades', telefone: 'utilidades',
};
const CAT_FORA = new Set([
  'combustivel', 'combustível', 'carro', 'comida fora', 'restaurante', 'lanche', 'bar', 'ifood', 'delivery',
  'lazer', 'cinema', 'show', 'festa', 'viagem', 'viagens', 'entretenimento', 'estudo e trabalho', 'estudo',
  'trabalho', 'software', 'digital', 'assinatura', 'roupas', 'roupa', 'beleza', 'salao', 'salão', 'posto',
  'presente', 'presentes', 'eletronicos', 'eletrônicos', 'pessoal',
]);
const normCat = (x) => String(x || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const mesValido = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
const dataValida = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return false;
  const dt = new Date(d + 'T00:00:00Z');
  return Number.isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === d;
};
/** Aceita número ou valor BRL simples ("1.234,56", "12,90", "12.90"); lixo vira NaN. */
function valorBrl(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : NaN;
  const s = String(valor ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!s) return NaN;
  if (!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$|^-?\d+(?:\.\d{1,2})?$/.test(s)) return NaN;
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  return Number(s);
}
function categoriaDeOrcamento(cat) {
  const n = normCat(cat);
  if (n === 'outros' || n === '') return { fora: false, cat: null };
  if (CAT_FORA.has(n)) return { fora: true, cat: null };
  if (CAT_MAPA[n]) return { fora: false, cat: CAT_MAPA[n] };
  if (CATEGORIAS.includes(n)) return { fora: false, cat: n };
  return { fora: false, cat: null };
}
/** Chave do estabelecimento/descrição para a regra do dono: sem acento nem caixa, sem parcela (02/03), sem código nem número. */
function chaveEstab(texto) {
  return String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, ' ').replace(/\bparc(?:ela)?\b/g, ' ')
    .split(/[^a-z0-9]+/).filter((p) => p && !/\d/.test(p)).join(' ').slice(0, 80);
}
const chaveDoGasto = (g) => chaveEstab(g?.estab || g?.desc);
/** O dono já decidiu este gasto à mão ("categoria N x", "explico N x", categoria no painel): a regra por estabelecimento nunca o alcança.
 *  Mesma marca de reprocessar-banco.js (`decidido`): confirmado, manual ou vínculo manual. */
const decididoPeloDono = (g) => !!(g && (g.confirmado === true || g.manual === true || (g.vinculo && g.vinculo.tipo === 'manual')));
/** Política explícita de escopo doméstico: área casa, NF vencida com vínculo ou categoria doméstica aprovada.
 *  Só o que ficaria sem escopo consulta `regras` (resposta do dono por estabelecimento); o resto nunca é sobrescrito. */
function escopoDoGasto(g, regras = null) {
  const area = normCat(g?.area);
  if (area && area !== 'casa') return { elegivel: false, motivo: 'outra_area' };
  const c = categoriaDeOrcamento(g?.cat);
  if (c.fora) return { elegivel: false, motivo: 'fora_escopo' };
  const nota = g?.nota === true || !!g?.documento || !!g?.vinculo;
  const prova = area === 'casa' || (nota && (!!g?.documento || !!g?.vinculo || g?.origem === 'nota' || !!g?.loja)) || g?.domestica === true;
  if (c.cat) return { elegivel: true, cat: c.cat, escopo: prova ? 'domestico_comprovado' : 'categoria_domestica' };
  if (prova) return { elegivel: true, cat: 'outros', escopo: 'domestico_comprovado' };
  const chave = regras && !decididoPeloDono(g) ? chaveDoGasto(g) : '';
  const regra = chave && Object.prototype.hasOwnProperty.call(regras, chave) ? regras[chave] : null;
  if (regra && regra.casa === true) return { elegivel: true, cat: 'outros', escopo: 'regra_dono', regra: 'dono' };
  if (regra && regra.casa === false) return { elegivel: false, motivo: 'fora_escopo', regra: 'dono' };
  return { elegivel: false, motivo: 'sem_escopo_domestico' };
}

/** Grava (casa true/false) ou remove (casa null) a regra do dono para um estabelecimento. */
function classificarEstab(X, chave, casa, agora = Date.now()) {
  const k = chaveEstab(chave);
  if (!k || !(casa === true || casa === false || casa === null)) return { ok: false };
  X.escopoCasa = X.escopoCasa || {};
  if (casa === null) { if (!X.escopoCasa[k]) return { ok: false }; delete X.escopoCasa[k]; return { ok: true, chave: k, casa: null }; }
  if (!X.escopoCasa[k] && Object.keys(X.escopoCasa).length >= 1000) return { ok: false };
  X.escopoCasa[k] = { casa, em: agora, origem: 'dono' };
  if (X.escopoPerguntas) delete X.escopoPerguntas[k];
  return { ok: true, chave: k, casa };
}

/** Regras do dono, para conferência e "Desfazer": por chave, os nomes originais distintos que ela junta (em todos os meses). */
function regrasDoDono(X) {
  const regras = X.escopoCasa || {}, nomes = new Map();
  for (const g of X.gastos || []) {
    if (!g || typeof g !== 'object' || escopoDoGasto(g, regras).regra !== 'dono') continue;
    const k = chaveDoGasto(g), n = String(g.estab || g.desc || '').trim().slice(0, 60);
    if (!nomes.has(k)) nomes.set(k, new Set());
    if (n) nomes.get(k).add(n);
  }
  return Object.entries(regras).filter(([, r]) => r && (r.casa === true || r.casa === false))
    .map(([chave, r]) => ({ chave, casa: r.casa, em: r.em || null, nomes: [...(nomes.get(chave) || [])].sort((a, b) => a.localeCompare(b, 'pt-BR')).slice(0, 20) }))
    .sort((a, b) => a.chave.localeCompare(b.chave));
}

// WhatsApp: uma pergunta com botões por vez (e uma por estabelecimento a cada 24 h), como a embalagem do item.
const ROT_SIM = 'É da casa', ROT_NAO = 'Não é';
const textoEscopo = (estab, rotulo) => `${String(estab).slice(0, 40)}: ${rotulo}`;
function aClassificarRecentes(estado, agora) {
  const hoje = require('./hora-sp'), dia = hoje.dia(agora), mes = dia.slice(0, 7);
  const ant = hoje.somarMeses(mes, -1);
  const vistos = new Map();
  for (const m of [mes, ant]) for (const i of doPainelMes(estado, m, agora).aClassificar.itens) if (i.chave && !i.marcadoPorVoce && !vistos.has(i.chave)) vistos.set(i.chave, i);
  return [...vistos.values()];
}
/** Pergunta (com botões) sobre um estabelecimento ainda sem regra. Devolve a chave perguntada ou null. */
async function perguntarClassificar({ estado, perguntar, salvarEstado = () => {}, agora = Date.now }) {
  const X = estado.extras = estado.extras || {}, t = agora();
  const P = X.escopoPerguntas = X.escopoPerguntas || {};
  if (Object.values(P).some((p) => t - p.em < 24 * 3600000)) return null; // espera a resposta anterior
  for (const i of aClassificarRecentes(estado, t)) {
    if (X.escopoCasa && X.escopoCasa[i.chave]) continue;
    const antes = P[i.chave];
    if (antes && t - antes.em < 24 * 3600000) continue;
    const opcoes = [textoEscopo(i.estab, ROT_SIM), textoEscopo(i.estab, ROT_NAO)];
    P[i.chave] = { estab: i.estab, opcoes, em: t };
    const enviou = await perguntar(`"${String(i.estab).slice(0, 60)}" (${String(i.valor.toFixed(2)).replace('.', ',')} reais) é gasto da casa?`, opcoes);
    if (enviou === false) { if (antes) P[i.chave] = antes; else delete P[i.chave]; return null; } // não saiu: tenta no próximo ciclo
    salvarEstado();
    return i.chave;
  }
  return null;
}
/** Toque num botão da pergunta. Devolve o texto de resposta ou null se não for desta pergunta. */
function tocarClassificar(estado, opcao, agora = Date.now()) {
  const X = estado.extras, P = X && X.escopoPerguntas, texto = String(opcao || '').trim();
  if (!P) return null;
  for (const [k, p] of Object.entries(P)) {
    const casa = texto === p.opcoes[0] ? true : texto === p.opcoes[1] ? false : undefined;
    if (casa !== undefined && classificarEstab(X, k, casa, agora).ok) {
      return casa ? `Anotei: ${p.estab} é da casa. Os próximos lançamentos iguais entram no orçamento.` : `Anotei: ${p.estab} não é da casa. Os próximos lançamentos iguais ficam fora do orçamento.`;
    }
  }
  return null;
}

// Identificadores comprovados: pluggyId é global; id simples só vale dentro da própria fonte sem vínculo.
const chaveLanc = (l, fonte) => l.pluggyId ? 'p:' + String(l.pluggyId)
  : l.vinculoId ? 'v:' + String(l.vinculoId)
  : l.id != null ? 'id:' + fonte + ':' + String(l.id) : null;
const assinaturaLanc = (l) => String(l.dia || '') + '|' + String(Number(l.valor)) + '|' + String(l.estab || '').toLowerCase().trim();

/** Orçamento por mês (AAAA-MM) e categoria, em reais, com duas casas decimais. */
function definir(X, mes, categoria, valor) {
  if (!mesValido(mes)) return { ok: false, motivo: 'mes_invalido' };
  const mapeada = categoriaDeOrcamento(categoria);
  const cat = mapeada.fora ? 'outros' : (mapeada.cat || 'outros');
  const v = valorBrl(valor);
  if (!Number.isFinite(v) || v < 0) return { ok: false, motivo: 'valor_invalido' };
  X.orcamentos = X.orcamentos || {};
  X.orcamentos[mes] = X.orcamentos[mes] || {};
  X.orcamentos[mes][cat] = moeda(v);
  return { ok: true, mes, categoria: cat, previsto: moeda(v) };
}

/** Deduplica lançamentos comprovadamente iguais; divergências e possíveis repetições sem id ficam à vista. */
function conciliarLancamentos(listas = {}) {
  const vistos = new Map(), duplicados = [], divergencias = [], ambiguos = [];
  let semValor = 0;
  const semIdPorAssinatura = new Map();
  for (const [grupo, itens] of Object.entries(listas || {})) {
    for (const l of itens || []) {
      const valorOk = l && l.valor !== null && l.valor !== undefined && l.valor !== '' && Number.isFinite(Number(l.valor));
      if (!valorOk) { semValor++; continue; }
      const fonte = l.fonte || grupo;
      const k = chaveLanc(l, fonte);
      if (k) {
        if (vistos.has(k)) {
          const origem = vistos.get(k);
          if (Number(origem.valor) !== Number(l.valor)) divergencias.push({ chave: k, fontes: [origem.fonte, fonte], valores: [origem.valor, l.valor] });
          else duplicados.push({ chave: k, fonte });
          continue;
        }
        vistos.set(k, { ...l, fonte });
        continue;
      }
      const sig = assinaturaLanc(l);
      const anterior = semIdPorAssinatura.get(sig);
      if (anterior && anterior.fonte !== fonte) {
        ambiguos.push({ chave: sig, fontes: [anterior.fonte, fonte], valores: [anterior.valor, l.valor] });
        continue;
      }
      if (!anterior) semIdPorAssinatura.set(sig, { fonte, valor: l.valor });
      vistos.set('sem-id:' + fonte + ':' + sig + ':' + (vistos.size + 1), { ...l, fonte });
    }
  }
  return { unicos: [...vistos.values()], duplicados, divergencias, ambiguos, semValor };
}

/** Resumo do mês: previsto, comprometido (compra comprovada ainda não quitada), realizado e restante. */
function resumo(X, mes, { gastos = [], comprometidos = [], conciliado = null } = {}) {
  const previstos = (X.orcamentos && X.orcamentos[mes]) || {};
  const doMes = (l) => String(l.dia || '').slice(0, 7) === mes;
  let conc;
  if (conciliado) conc = conciliado;
  else {
    const gs = (gastos || []).filter(doMes).map((l) => ({ ...l, fonte: l.fonte || 'banco', tipo: l.tipo || 'realizado' }));
    const cs = (comprometidos || []).filter(doMes).map((l) => ({ ...l, fonte: l.fonte || 'pedido', tipo: l.tipo || 'comprometido' }));
    conc = conciliarLancamentos({ lancamentos: [...gs, ...cs] });
  }
  const porCat = new Map();
  for (const l of conc.unicos) {
    const cat = CATEGORIAS.includes(l.cat) ? l.cat : (categoriaDeOrcamento(l.cat).cat || 'outros');
    const linha = porCat.get(cat) || { categoria: cat, definido: false, previsto: 0, comprometido: 0, realizado: 0 };
    const eCompromisso = l.tipo === 'comprometido' || (!l.tipo && l.fonte === 'pedido');
    if (eCompromisso) linha.comprometido += Number(l.valor);
    else linha.realizado += Number(l.valor);
    porCat.set(cat, linha);
  }
  const linhas = [...new Set([...Object.keys(previstos), ...porCat.keys()])].map((cat) => {
    const linha = porCat.get(cat) || { categoria: cat, comprometido: 0, realizado: 0 };
    const pago = moeda(linha.realizado), comprometido = moeda(linha.comprometido);
    const definido = Object.prototype.hasOwnProperty.call(previstos, cat);
    const previsto = definido ? moeda(Number(previstos[cat]) || 0) : 0;
    return { ...linha, definido, previsto, comprometido, realizado: pago,
      pago, conhecido: moeda(pago + comprometido),
      restante: definido ? moeda(previsto - linha.comprometido - linha.realizado) : 0 };
  }).sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR'));
  const previsto = moeda(linhas.reduce((s, l) => s + l.previsto, 0)), comprometido = moeda(linhas.reduce((s, l) => s + l.comprometido, 0));
  const pago = moeda(linhas.reduce((s, l) => s + l.realizado, 0));
  return { mes, linhas, total: {
    previsto, comprometido, realizado: pago, pago, conhecido: moeda(pago + comprometido),
    restante: moeda(linhas.reduce((s, l) => s + l.restante, 0)) },
    lancamentos: conc.unicos, duplicadosIgnorados: conc.duplicados.length, divergencias: conc.divergencias, ambiguos: conc.ambiguos, semValor: conc.semValor || 0 };
}

/** Plano do mês: urgência x prazo x consequência x custo. Item essencial sem preço entra com
 *  valor pendente (nunca some por falta de dado). Cenários: essencial, economico, completo. */
function planoDoMes({ faltantes = [], recorrentes = [], previsao = [], contas = [], precos = new Map() } = {}) {
  const itens = [];
  const ver = (nome) => precos.get(String(nome || '').toLowerCase()) ?? null;
  for (const i of faltantes) itens.push({ nome: i.nome, motivo: 'em falta', qtd: i.sugerido || 1, essencial: !!i.essencial, urgencia: 3 });
  for (const p of previsao) {
    if (p.estimativaDisponivel === false) {
      if (['acabou', 'acabando'].includes(p.estado) || p.essencial) itens.push({ nome: p.nome, motivo: 'sem estimativa (' + (p.motivo || 'sem dado') + ')', qtd: p.sugerido || 1, essencial: !!p.essencial, urgencia: p.essencial ? 3 : 2, valorPendente: ver(p.nome) === null });
    } else if (p.duracaoDias <= 15) itens.push({ nome: p.nome, motivo: 'reposição prevista', qtd: p.sugerido || 1, essencial: !!p.essencial, urgencia: p.essencial ? 3 : Math.max(1, 3 - Math.round(p.duracaoDias / 7)), valorPendente: ver(p.nome) === null });
  }
  for (const r of recorrentes) if (!itens.some((i) => i.nome === r.nome)) itens.push({ nome: r.nome, motivo: 'recorrente', qtd: r.qtd || 1, essencial: !!r.essencial, urgencia: 2, valorPendente: ver(r.nome) === null });
  for (const c of contas) itens.push({ nome: c.nome, motivo: 'conta da casa', qtd: 1, essencial: true, urgencia: 3, preco: c.valor, conta: true });
  for (const i of itens) if (i.preco === undefined) i.preco = ver(i.nome);
  itens.sort((a, b) => b.urgencia - a.urgencia || (a.preco === null) - (b.preco === null) || (a.preco || 0) - (b.preco || 0));
  const total = (sel) => moeda(sel.reduce((s, i) => s + (i.preco || 0) * (i.qtd || 1), 0));
  const essenciais = itens.filter((i) => i.essencial);
  return { itens, cenarios: {
    essencial: { itens: essenciais, total: total(essenciais), semPreco: essenciais.filter((i) => i.preco === null).length },
    economico: { itens, total: total(itens), semPreco: itens.filter((i) => i.preco === null).length },
    completo: { itens, total: total(itens), semPreco: itens.filter((i) => i.preco === null).length },
  } };
}

function doPainel(estado, mes, agora = Date.now(), { comPorMes = true } = {}) {
  if (!mesValido(mes)) return { mes: String(mes || ''), mesInvalido: true, linhas: [], total: { previsto: 0, comprometido: 0, realizado: 0, pago: 0, conhecido: 0, restante: 0 },
    duplicadosIgnorados: 0, divergencias: [], ambiguos: [], semValor: 0, semData: 0, excluidosPorMotivo: {}, excluidosSemDataOuValor: 0,
    detalheOutros: [], porFonte: {}, aClassificar: { quantidade: 0, total: 0, itens: [] }, pedidosSemEtapa: [], parcial: false };
  const r = doPainelMes(estado, mes, agora);
  if (!comPorMes) return r;
  const meses = new Set([mes]);
  for (const m of Object.keys(estado.extras?.orcamentos || {})) if (mesValido(m)) meses.add(m);
  for (const g of estado.extras?.gastos || []) if (dataValida(g && g.dia)) meses.add(String(g.dia).slice(0, 7));
  const porMes = {};
  // O mês base também entra em porMes: o painel lê qualquer mês consultado do mesmo lugar.
  for (const m of [...meses].sort().slice(-12)) porMes[m] = m === mes ? r : doPainelMes(estado, m, agora);
  return { ...r, porMes };
}
function doPainelMes(estado, mes, agora = Date.now()) {
  const X = estado.extras || {}, comprometidos = [], pagosDoPedido = [], pedidosSemEtapa = [], pendentes = [], gastos = [];
  const fontes = new Map(require('./compras-financeiro').fontesFinanceiras(estado).map((f) => [f.id, f]));
  let semValor = 0, semData = 0, aConferir = 0;
  const foraPorRegra = { quantidade: 0, total: 0 }, classificadosPorRegra = [];
  const excluidosPorMotivo = {};
  const addMotivo = (m) => { excluidosPorMotivo[m] = (excluidosPorMotivo[m] || 0) + 1; };
  for (const g of X.gastos || []) {
    if (!g || typeof g !== 'object') { semData++; addMotivo('sem_data'); continue; }
    const dia = String(g.dia || '');
    if (dataValida(dia) && !dia.startsWith(mes + '-')) continue;
    if (!dataValida(dia)) { semData++; addMotivo('sem_data'); continue; }
    const valorOk = g.valor !== null && g.valor !== undefined && g.valor !== '' && Number.isFinite(Number(g.valor));
    if (!valorOk) { semValor++; addMotivo('sem_valor'); continue; }
    const valor = Number(g.valor);
    const esc = escopoDoGasto(g, X.escopoCasa);
    if (esc.regra === 'dono') classificadosPorRegra.push({ id: g.id ?? null, dia, valor: moeda(valor), estab: g.estab || g.desc || '', chave: chaveDoGasto(g), casa: esc.elegivel });
    if (!esc.elegivel) {
      addMotivo(esc.motivo);
      if (esc.regra === 'dono') { foraPorRegra.quantidade++; foraPorRegra.total = moeda(foraPorRegra.total + valor); }
      if (esc.motivo === 'sem_escopo_domestico') {
        pendentes.push({ id: g.id ?? null, dia, valor: moeda(valor), cat: g.cat || 'outros', estab: g.estab || g.desc || '', chave: chaveDoGasto(g),
          fonte: g.nota ? 'nota' : g.banco ? 'banco' : 'manual', escopo: 'a_classificar', motivo: esc.motivo, marcadoPorVoce: decididoPeloDono(g) });
      } else if (esc.motivo !== 'outra_area') {
        // fora do escopo: fica contabilizado como exclusão, nunca no total Casa
      }
      continue;
    }
    const fonte = g.nota ? 'nota' : g.banco ? 'banco' : 'manual';
    gastos.push({ ...g, dia, valor, cat: esc.cat, catOriginal: g.cat || 'outros', fonte, tipo: 'realizado', escopo: esc.escopo, estadoPagamento: 'pago', id: g.id ?? null });
  }
  const etapas = require('./compras-entregas');
  const vistos = new Set();
  for (const pedido of estado.compras?.pedidos || []) for (const r of pedido.registros || []) {
    if (r.situacao !== 'anotado') continue;
    const etapaInfo = etapas.etapaDe(r, agora);
    const etapa = etapaInfo.etapa;
    const chave = JSON.stringify([r.loja, r.numero || r.id || pedido.id]);
    if (vistos.has(chave)) continue;
    const c = r.comprovantes?.compra;
    const dia = c?.dia || (Number.isFinite(r.em) ? require('./hora-sp').dia(r.em) : null);
    if (dataValida(dia) && !dia.startsWith(mes + '-')) continue;
    const vinculo = fontes.get(r.vinculos?.compra?.id) || fontes.get(r.vinculos?.nota?.id);
    if (vinculo) { vistos.add(chave); if (c && vinculo.centavos !== c.centavos) aConferir++; continue; }
    const valorOk = Number.isFinite(c?.centavos) && c.centavos > 0;
    if (!dataValida(dia) || !valorOk) {
      vistos.add(chave);
      if (!dataValida(dia)) { semData++; addMotivo('pedido_sem_data_ou_valor'); } else { semValor++; addMotivo('pedido_sem_data_ou_valor'); }
      continue;
    }
    if (!['pago', 'separando', 'enviado', 'desconhecida'].includes(etapa)) continue;
    const esc = escopoDoGasto({ cat: r.cat || 'outros', area: r.area, nota: false });
    if (!esc.elegivel && esc.motivo !== 'sem_escopo_domestico') { addMotivo(esc.motivo); continue; }
    const cat = esc.cat || 'outros';
    if (gastos.some((g) => g.dia === dia && g.valor === c.centavos / 100)) aConferir++;
    vistos.add(chave);
    const base = { id: 'pedido:' + chave, numero: r.numero || null, dia, valor: c.centavos / 100, cat, catOriginal: r.cat || 'outros',
      estab: r.loja || '', fonte: 'pedido', escopo: esc.escopo || 'domestico_loja', comprovanteRegistrado: true };
    if (etapa === 'pago') pagosDoPedido.push({ ...base, tipo: 'realizado', estadoPagamento: 'pago' });
    else if (etapa === 'separando' || etapa === 'enviado') comprometidos.push({ ...base, tipo: 'comprometido', estadoPagamento: 'comprometido' });
    else pedidosSemEtapa.push({ ...base, tipo: 'indefinido', estadoPagamento: 'indefinido' });
  }
  const todos = [...gastos, ...pagosDoPedido, ...comprometidos];
  const conc = conciliarLancamentos({ lancamentos: todos });
  const resumoMes = resumo(X, mes, { conciliado: conc });
  const ambiguos = (resumoMes.ambiguos || []).length;
  const doMes = (x) => String(x.dia || '').startsWith(mes + '-');
  // Tudo abaixo usa o MESMO conjunto deduplicado (resumoMes.lancamentos), sem re-somar antes da deduplicação.
  const detalheOutros = resumoMes.lancamentos.filter((g) => doMes(g) && g.cat === 'outros').map((g) => ({
    origem: g.fonte === 'nota' ? 'nota' : g.fonte === 'banco' ? 'banco' : g.fonte === 'pedido' ? 'pedido' : 'manual',
    fonte: g.fonte === 'nota' ? 'nota fiscal' : g.fonte === 'banco' ? 'banco' : g.fonte === 'pedido' ? 'pedido' : 'anotado à mão',
    dia: g.dia, valor: moeda(Number(g.valor)), estab: g.estab || g.desc || '', id: g.id ?? null,
    cat: g.cat, categoriaBancaria: g.catOriginal || g.cat, categoriaDomestica: g.cat, escopo: g.escopo || null, estadoPagamento: g.estadoPagamento || null,
  })).sort((a, b) => a.dia.localeCompare(b.dia));
  const porFonte = {};
  const addFonte = (fonte, valor) => { const f = porFonte[fonte] = porFonte[fonte] || { n: 0, total: 0 }; f.n++; f.total = moeda(f.total + Number(valor)); };
  for (const g of resumoMes.lancamentos) addFonte(g.fonte || 'manual', g.valor);
  const totalPendente = moeda(pendentes.reduce((s, p) => s + Number(p.valor || 0), 0));
  const quantidadePendente = pendentes.length;
  // semDados: nenhum gasto, pedido nem orçamento previsto neste mês (sem_data vale para todos os meses e não conta).
  const motivosDoMes = Object.entries(excluidosPorMotivo).some(([k, n]) => n && k !== 'sem_data' && k !== 'pedido_sem_data_ou_valor');
  const semDados = !resumoMes.linhas.length && !resumoMes.lancamentos.length && !quantidadePendente && !semValor && !pedidosSemEtapa.length && !motivosDoMes;
  return { ...resumoMes, semDados, semValor, semData, aConferir: aConferir + ambiguos, ambiguos: resumoMes.ambiguos || [],
    excluidosSemDataOuValor: semValor + semData, excluidosPorMotivo, detalheOutros, porFonte,
    foraPorRegra, classificadosPorRegra: classificadosPorRegra.sort((a, b) => a.dia.localeCompare(b.dia)), regrasDoDono: regrasDoDono(X),
    aClassificar: { quantidade: quantidadePendente, total: totalPendente, itens: pendentes.sort((a, b) => a.dia.localeCompare(b.dia)) },
    pedidosSemEtapa, parcial: !!(semValor || semData || aConferir || ambiguos || resumoMes.divergencias.length || quantidadePendente) };
}

module.exports = { doPainel, CATEGORIAS, definir, conciliarLancamentos, resumo, planoDoMes, escopoDoGasto, categoriaDeOrcamento, chaveEstab, classificarEstab, perguntarClassificar, tocarClassificar };
