'use strict';

const { createHash } = require('node:crypto');
const { chaveNotaPainel } = require('./painel-documentos');
const REFERENCIAS = Symbol('referências do registro de origem');

const normalizar = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const lojas = {
  mercadoLivre: /mercado\s*livre|meli\b|mercado\s*pago/,
  amazon: /\bamazon\b|\bamzn\b/,
  shopee: /\bshopee\b|\bshpp\b/,
};
const centavos = (v) => Number.isFinite(v) ? Math.round(v * 100) : 0;
const idDe = (tipo, k) => createHash('sha256').update(JSON.stringify([tipo, k])).digest('hex').slice(0, 24);
const data = (valor) => {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const d = new Date(valor + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === valor ? valor : null;
};
const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

function atualizarComprovante(r, corpo) {
  const valor = String(corpo.valor || '').trim().replace(',', '.');
  const dia = data(corpo.dia);
  if (!dia || !/^\d{1,7}(?:\.\d{1,2})?$/.test(valor) || Number(valor) <= 0) return null;
  const tipo = corpo.tipo === 'reembolso' ? 'reembolso' : 'compra';
  if (tipo === 'reembolso' && !['devolucao_pendente', 'reembolso_anotado'].includes(r.situacao)) return null;
  const novo = { dia, centavos: centavos(Number(valor)) };
  const anterior = r.comprovantes?.[tipo];
  if (anterior?.dia === novo.dia && anterior.centavos === novo.centavos) return r;
  const vinculos = { ...r.vinculos };
  delete vinculos[tipo];
  if (tipo === 'compra') delete vinculos.nota;
  return { ...r, comprovantes: { ...r.comprovantes, [tipo]: novo }, vinculos };
}

function fontesFinanceiras(estado) {
  const notas = new Map();
  const saidas = new Map();
  const acrescentar = (mapa, chave, inicial, gasto) => {
    if (!mapa.has(chave)) mapa.set(chave, inicial);
    const item = mapa.get(chave);
    item.centavos += centavos(gasto.valor);
    item.rotulo ||= String(gasto.estab || gasto.loja || gasto.desc || '').slice(0, 90);
    const referencias = [gasto.desc, gasto.estab, gasto.empresa, gasto.detalhe, gasto.numeroPedido]
      .filter((v) => typeof v === 'string' && v).map((v) => v.slice(0, 300));
    item[REFERENCIAS] = [...new Set([...(item[REFERENCIAS] || []), ...referencias])].slice(0, 20);
  };
  for (const g of estado.extras?.gastos || []) {
    if (!g || !Number.isSafeInteger(g.id) || g.id < 1 || !data(g.dia) || !Number.isFinite(g.valor)) continue;
    const base = { dia: g.dia, centavos: 0, gasto: g.id, rotulo: '' };
    if (g.nota && typeof g.documento === 'string' && g.documento) {
      const chave = chaveNotaPainel(g.documento);
      acrescentar(notas, chave, { ...base, id: chave, tipo: 'nota', nota: chave, total: g.documentoTotal }, g);
    }
    if (g.banco && g.valor > 0) {
      const chave = idDe('compra', g.pluggyId || g.id);
      acrescentar(saidas, chave, { ...base, id: chave, tipo: 'compra' }, g);
    }
  }
  const estornos = (estado.banco?.canceladas || []).flatMap((g) => {
    const dia = data(g.diaEstorno);
    const valor = centavos(g.valor);
    if (!g.idEstorno || !dia || valor <= 0) return [];
    return [{ id: idDe('reembolso', g.idEstorno), tipo: 'reembolso', dia, centavos: valor, rotulo: String(g.loja || '').slice(0, 90), [REFERENCIAS]: [g.descricaoEstorno] }];
  });
  return [...saidas.values(), ...[...notas.values()].map((i) => ({
    ...i, centavos: centavos(i.total) || i.centavos,
  })), ...new Map(estornos.map((e) => [e.id, e])).values()];
}

function conciliacao(r, fontes, pedidos, limite = 15) {
  const usados = new Set(pedidos.flatMap((p) => p.registros).filter((i) => i.id !== r.id)
    .flatMap((i) => Object.values(i.vinculos || {}).map((v) => v.id)));
  const ligados = Object.fromEntries(Object.entries(r.vinculos || {}).map(([tipo, v]) => {
    const atual = fontes.find((f) => f.id === v.id && f.tipo === tipo);
    return [tipo, atual ? { ...atual, automatico: !!v.automatico } : { ...v, indisponivel: true, gasto: null, nota: null }];
  }));
  const candidatos = fontes.filter((f) => {
    const informado = r.comprovantes?.[f.tipo === 'nota' ? 'compra' : f.tipo];
    return informado && !ligados[f.tipo] && !usados.has(f.id) && lojas[r.loja]?.test(normalizar(f.rotulo)) &&
      informado.centavos === f.centavos && dias(informado.dia, f.dia) <= 2;
  }).sort((a, b) => a.dia.localeCompare(b.dia)).slice(0, limite);
  return { candidatos, ligados };
}

function mesmaReferencia(r, f) {
  const numero = String(r.numero || '').toLowerCase().replace(/\s+/g, ' ');
  if (!/^[a-z0-9][a-z0-9 _-]{7,47}$/.test(numero) || !/\d/.test(numero) || numero.replace(/[ _-]/g, '').length < 8) return false;
  const inteiro = new RegExp('(?:^|[^a-z0-9_-])' + numero + '(?:$|[^a-z0-9_-])');
  return (f[REFERENCIAS] || []).some((v) => inteiro.test(normalizar(v).replace(/\s+/g, ' ')));
}

function reconciliarPorReferencia(pedidos, fontes) {
  const registros = pedidos.flatMap((p) => p.registros);
  const usadas = new Set(registros.flatMap((r) => Object.values(r.vinculos || {}).map((v) => v.id)));
  const ligacoes = new Map();
  for (const r of registros) {
    const exatos = conciliacao(r, fontes, pedidos, Infinity).candidatos.filter((f) =>
      !usadas.has(f.id) && !r.bloqueiosAutomaticos?.[f.tipo] && mesmaReferencia(r, f) &&
      registros.every((outro) => outro === r || !lojas[outro.loja]?.test(normalizar(f.rotulo)) || !mesmaReferencia(outro, f)));
    for (const f of exatos) {
      if (exatos.some((i) => i !== f && i.tipo === f.tipo)) continue;
      const { [REFERENCIAS]: referencias, ...dados } = f;
      ligacoes.set(r, { ...ligacoes.get(r), [f.tipo]: { ...dados, automatico: true } });
      usadas.add(f.id);
    }
  }
  if (!ligacoes.size) return null;
  return pedidos.map((p) => ({
    ...p, registros: p.registros.map((r) => ligacoes.has(r) ? { ...r, vinculos: { ...r.vinculos, ...ligacoes.get(r) } } : r),
  }));
}

module.exports = { atualizarComprovante, fontesFinanceiras, conciliacao, reconciliarPorReferencia };
