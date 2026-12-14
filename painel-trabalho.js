'use strict';
const normalizar = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const curto = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const moeda = (v) => typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '';
const ativo = (s) => ['fila', 'rodando', 'andamento', 'pausada', 'fazendo', 'debate', 'pronta'].includes(s);
function tarefasDoEstado(estado, melhorias = []) {
  const tarefas = [];
  for (const i of estado.pedidosDiretos?.itens || []) tarefas.push({ id: String(i.id), origem: 'WhatsApp', titulo: 'Pedido ' + i.id,
    situacao: i.situacao, em: i.em, ativo: ativo(i.situacao), proximo: i.situacao === 'fila' ? 'Cancelar pelo WhatsApp: cancelar pedido ' + i.id : 'Consultar no WhatsApp: pedido ' + i.id });
  for (const i of Object.values(estado.pesquisas?.itens || {})) tarefas.push({ id: 'P' + i.n, origem: i.origem && i.origem !== 'grupo' ? 'Pesquisa privada' : 'Pesquisa',
    titulo: i.origem && i.origem !== 'grupo' ? 'Pesquisa ' + i.n : curto(i.tema), situacao: i.situacao, em: i.pronta || i.em || null,
    ativo: ativo(i.situacao) && i.situacao !== 'pronta', proximo: 'No canal de origem: pesquisa ' + i.n + (i.situacao === 'pronta' ? ' reenviar' : '') });
  for (const i of melhorias || []) tarefas.push({ id: 'M' + i.id, origem: 'Melhoria', titulo: curto(i.titulo || i.texto), situacao: i.estado,
    em: i.em || null, ativo: !['aplicada','descartada'].includes(i.estado), destino: 'melhorias/' + (['aplicada','descartada'].includes(i.estado) ? 'historico/' + i.id : 'em-andamento/' + i.id) });
  return tarefas.sort((a,b) => Number(b.ativo) - Number(a.ativo) || (new Date(b.em || 0).getTime() || 0) - (new Date(a.em || 0).getTime() || 0)).slice(0,100);
}
function buscar({q, dia, gastos, melhorias = [], compromissos = [], tarefas = [], documentos = []}) {
  const termos = normalizar(q).split(/\s+/).filter(Boolean);
  if (normalizar(q).length < 2 || !termos.length) return { resultados: [], total: 0 };
  const resultados = [];
  const incluir = (tipo, titulo, detalhe, destino, filtro = '', pronto = false) => {
    titulo = curto(titulo); detalhe = curto(detalhe, 180);
    if (titulo && (pronto || termos.every(t => normalizar(titulo + ' ' + detalhe).includes(t)))) resultados.push({tipo, titulo, detalhe, destino, filtro: curto(filtro,60)});
  };
  for (const g of gastos?.itens || []) incluir('Gasto', g.desc || g.estab || 'Gasto', [g.dia, g.cat, moeda(g.valor), g.estab].filter(Boolean).join(' · '), 'dinheiro/gastos', q, true);
  for (const [lista, tipo] of [[dia?.contas?.aPagar,'Conta a pagar'],[dia?.contas?.aReceber,'Entrada prevista'],[dia?.contas?.feitas,'Conta registrada']])
    for (const i of lista || []) incluir(tipo, i.nome, [i.data, moeda(i.valor)].filter(Boolean).join(' · '), 'dinheiro/contas');
  for (const i of dia?.estoque || []) incluir('Produto', i.nome, [i.marca,i.estado].filter(Boolean).join(' · '), 'casa/estoque', i.nome);
  for (const i of dia?.precos || []) incluir('Preço monitorado', i.nome, i.texto || i.tipo, 'casa/precos');
  for (const i of melhorias) incluir('Melhoria', i.titulo || i.texto, '#' + i.id + ' · ' + i.estado, 'melhorias/' + (['aplicada','descartada'].includes(i.estado) ? 'historico/' + i.id : 'em-andamento/' + i.id));
  const agora = Date.now();
  for (const i of compromissos) if (new Date(i.quando).getTime() >= agora-3600000 && new Date(i.quando).getTime() < agora+8*86400000) incluir('Agenda', i.texto, i.quando, 'hoje/agenda');
  for (const i of tarefas) if (i.origem !== 'Melhoria') incluir(i.origem, i.titulo, i.id + ' · ' + i.situacao, 'hoje/tarefas');
  for(const i of documentos)incluir(i.tipo==='relatorio'?'Relatório':'Documento',i.titulo,[i.data,i.situacao,i.formato].filter(Boolean).join(' · '),'hoje/documentos',i.titulo);
  return { resultados: resultados.slice(0,60), total: resultados.length + Math.max(0, (gastos?.total || 0) - (gastos?.itens || []).length) };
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
