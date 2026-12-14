'use strict';
const normalizar = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const curto = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const moeda = (v) => typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '';
const { ROTULO_TIPO } = require('./pedidos-diretos');
const ativo = (s) => ['fila', 'rodando', 'andamento', 'pausada', 'fazendo', 'debate', 'pronta'].includes(s);
function tarefasDoEstado(estado, melhorias = []) {
  const tarefas = [];
  for (const i of estado.pedidosDiretos?.itens || []) tarefas.push({ id: String(i.id), origem: 'WhatsApp', titulo: (ROTULO_TIPO[i.tipo] || 'Pedido') + ' ' + i.id,
    situacao: i.situacao, em: i.em, ativo: ativo(i.situacao), proximo: i.situacao === 'fila' ? 'Cancelar pelo WhatsApp: cancelar pedido ' + i.id : 'Consultar no WhatsApp: pedido ' + i.id });
  for (const i of Object.values(estado.pesquisas?.itens || {})) tarefas.push({ id: 'P' + i.n, origem: i.origem && i.origem !== 'grupo' ? 'Pesquisa privada' : 'Pesquisa',
    titulo: i.origem && i.origem !== 'grupo' ? 'Pesquisa ' + i.n : curto(i.tema), situacao: i.situacao, em: i.pronta || i.em || null,
    ativo: ativo(i.situacao) && i.situacao !== 'pronta', proximo: 'No canal de origem: pesquisa ' + i.n + (i.situacao === 'pronta' ? ' reenviar' : '') });
  for (const i of melhorias || []) tarefas.push({ id: 'M' + i.id, origem: 'Melhoria', titulo: curto(i.titulo || i.texto), situacao: i.estado,
    em: i.em || null, ativo: !['aplicada','descartada'].includes(i.estado), destino: 'melhorias/' + (['aplicada','descartada'].includes(i.estado) ? 'historico/' + i.id : 'em-andamento/' + i.id) });
  return tarefas.sort((a,b) => Number(b.ativo) - Number(a.ativo) || (new Date(b.em || 0).getTime() || 0) - (new Date(a.em || 0).getTime() || 0)).slice(0,100);
}
const DOMINIOS = [
  ['dinheiro', 'Dinheiro'], ['casa', 'Casa e compras'], ['agenda', 'Agenda'],
  ['tarefas', 'Tarefas e melhorias'], ['documentos', 'Documentos'], ['avisos', 'Notificações'],
];

function buscar({ q, dia, gastos, melhorias = [], compromissos = [], tarefas = [], documentos = [], avisos = [], dominio, pagina = 1, ordem }) {
  const termos = normalizar(q).split(/\s+/).filter(Boolean);
  if (normalizar(q).length < 2 || !termos.length) return { resultados: [], total: 0 };
  const resultados = [];
  const incluir = (grupo, tipo, titulo, detalhe, destino, filtro = '', em = null) => {
    titulo = curto(titulo);
    detalhe = curto(detalhe, 180);
    if (titulo && termos.every((t) => normalizar([titulo, detalhe, tipo].join(' ')).includes(t))) {
      resultados.push({ grupo, tipo, titulo, detalhe, destino, filtro: curto(filtro, 80), em });
    }
  };
  for (const g of gastos?.itens || []) {
    const titulo = g.desc || g.estab || 'Gasto';
    const id = /^[1-9]\d*$/.test(String(g.id)) ? g.id : '';
    incluir('dinheiro', 'Gasto', titulo, [g.dia, g.cat, moeda(g.valor), g.estab, g.cartao, g.empresa].filter(Boolean).join(' · '),
      'dinheiro/gastos' + (id ? '/' + id : ''), id ? '' : titulo, g.dia);
  }
  for (const [lista, tipo] of [[dia?.contas?.aPagar, 'Conta a pagar'], [dia?.contas?.aReceber, 'Entrada prevista'], [dia?.contas?.feitas, 'Conta registrada']]) {
    for (const i of lista || []) incluir('dinheiro', tipo, i.nome, [i.data, moeda(i.valor)].filter(Boolean).join(' · '),
      'dinheiro/contas' + (i.n ? '/' + i.n : ''), '', i.data);
  }
  for (const i of dia?.estoque || []) incluir('casa', 'Produto', i.nome, [i.marca, i.estado].filter(Boolean).join(' · '), 'casa/estoque', i.nome);
  for (const i of dia?.precos || []) incluir('casa', 'Preço monitorado', i.nome, i.texto || i.tipo, 'casa/precos', i.nome, i.ultimaBusca || null);
  for (const i of melhorias) incluir('tarefas', 'Melhoria', i.titulo || i.texto, '#' + i.id + ' · ' + i.estado,
    'melhorias/' + (['aplicada', 'descartada'].includes(i.estado) ? 'historico/' : 'em-andamento/') + i.id, '', i.em);
  for (const i of compromissos) {
    if (Number.isFinite(new Date(i.quando).getTime())) incluir('agenda', 'Agenda', i.texto,
      [new Date(i.quando).toLocaleDateString('pt-BR'), i.local, i.tipo].filter(Boolean).join(' · '),
      'hoje/agenda' + (i.id ? '/' + i.id : ''), '', i.quando);
  }
  for (const i of tarefas) {
    if (i.origem !== 'Melhoria') incluir('tarefas', i.origem, i.titulo, i.id + ' · ' + i.situacao, 'hoje/tarefas', i.id, i.em);
  }
  for (const i of documentos) incluir('documentos', i.tipo === 'relatorio' ? 'Relatório' : 'Documento', i.titulo,
    [i.data, i.situacao, i.formato].filter(Boolean).join(' · '), 'hoje/documentos', i.titulo, i.data);
  for (const i of avisos) incluir('avisos', 'Notificação', (i.tipos || []).join(' · '), i.situacao,
    'robo/notificacoes', (i.tipos || []).join(' '), i.em);

  const grupos = DOMINIOS.map(([chave, nome]) => ({ chave, nome, total: resultados.filter((r) => r.grupo === chave).length }));
  const recorte = grupos.some((g) => g.chave === dominio) ? resultados.filter((r) => r.grupo === dominio) : resultados;
  const trecho = normalizar(q);
  const prioridade = (r) => normalizar(r.titulo) === trecho ? 0 : normalizar(r.titulo).includes(trecho) ? 1 : 2;
  const data = (r) => (r.em && new Date(r.em).getTime()) || 0;
  const porNome = (a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR');
  const porData = (a, b) => data(b) - data(a);
  const porRelevancia = (a, b) => prioridade(a) - prioridade(b) || porData(a, b);
  recorte.sort((a, b) => (ordem === 'titulo' ? porNome(a, b) : ordem === 'recentes' ? porData(a, b) : porRelevancia(a, b)) || porNome(a, b) || a.destino.localeCompare(b.destino));
  const porPagina = 20, paginas = Math.max(1, Math.ceil(recorte.length / porPagina));
  pagina = Math.max(1, Math.min(paginas, Math.trunc(Number(pagina)) || 1));
  return { resultados: recorte.slice((pagina - 1) * porPagina, pagina * porPagina), total: recorte.length, grupos, pagina, paginas };
}
function metricasWhatsApp(estado) {
  const itens=estado.pedidosDiretos?.itens||[];
  const med=(a,b)=>itens.filter(i=>Number.isFinite(i[a])&&Number.isFinite(i[b])&&i[b]>=i[a]).map(i=>i[b]-i[a]).sort((x,y)=>x-y);
  const p95=a=>({amostra:a.length,ms:a.length?a[Math.ceil(a.length*.95)-1]:null});
  return {total:itens.length,fila:itens.filter(i=>i.situacao==='fila').length,rodando:itens.filter(i=>i.situacao==='rodando').length,
    interrompidos:itens.filter(i=>i.situacao==='interrompido').length,falhas:itens.filter(i=>i.situacao==='falhou').length,
    primeiraResposta:p95(med('criadoEm','primeiraRespostaEm')),espera:p95(med('criadoEm','iniciouEm')),duracao:p95(med('iniciouEm','terminouEm'))};
}
module.exports = { tarefasDoEstado, buscar, metricasWhatsApp };
