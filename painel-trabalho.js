'use strict';
const normalizar = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const curto = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const moeda = (v) => typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '';
const { ROTULO_TIPO, ETAPAS, situacaoPedido } = require('./pedidos-diretos');
const ativo = (s) => ['fila', 'rodando', 'andamento', 'pausada', 'fazendo', 'debate', 'pronta', 'publicando', 'retomavel'].includes(s);
function tarefasDoEstado(estado, melhorias = [], { dia, conversas = [], encomendas = [], agora = Date.now() } = {}) {
  const tarefas = [];
  const autorizacoes = new Map();
  for (const a of estado.historicoAutorizacoes || []) {
    if (a.situacao !== 'pendente' || !Number.isFinite(a.ate) || a.ate <= agora || !/^W[1-9]\d*$/.test(a.pedido || '')) continue;
    const grupo = autorizacoes.get(a.pedido) || [];
    grupo.push(a.ate); autorizacoes.set(a.pedido, grupo);
  }
  for (const i of estado.pedidosDiretos?.itens || []) {
    const eventos = (i.eventos || []).filter((e) => ETAPAS.has(e.etapa) && Number.isFinite(e.em)).map((e) => ({
      etapa: e.etapa, em: e.em, modelo: curto(e.modelo, 48), acao: curto(e.acao, 40),
    }));
    if (!eventos.length) {
      if (i.criadoEm) eventos.push({ etapa: 'fila', em: i.criadoEm });
      if (i.iniciouEm) eventos.push({ etapa: 'rodando', em: i.iniciouEm });
      if (i.terminouEm) eventos.push({ etapa: i.situacao, em: i.terminouEm });
    }
    const pendentes = autorizacoes.get(i.id) || [];
    const situacao = situacaoPedido(i, agora);
    tarefas.push({ id: String(i.id), origem: 'WhatsApp', canal: i.canal, titulo: (ROTULO_TIPO[i.tipo] || 'Pedido') + ' ' + i.id,
      situacao, em: i.em, ativo: ativo(situacao) || pendentes.length > 0, eventos, destino: 'hoje/tarefas/' + i.id,
      recuperavelAte: situacao === 'retomavel' && Number.isFinite(i.arquivoAte) ? i.arquivoAte : null,
      autorizacoesPendentes: pendentes.length, prazoAutorizacao: pendentes.length ? Math.min(...pendentes) : null,
      primeiraRespostaEm: i.primeiraRespostaEm,
      cancelamentoPendente: i.situacao === 'rodando' && !!i.cancelamentoPendente,
      cancelavel: !i.cancelamentoPendente && (situacao === 'fila' || situacao === 'retomavel' || (situacao === 'rodando' && !!i.cancelavel)),
      proximo: i.cancelamentoPendente ? 'Aguardando interrupção; não repita o pedido.' :
        pendentes.length ? 'No WhatsApp de origem: autorizações pendentes.' :
        situacao === 'expirado' ? 'Envie novamente o pedido original no WhatsApp de origem.' :
        situacao === 'retomavel' ? 'No WhatsApp de origem: retomar pedido ' + i.id :
        'Consultar no WhatsApp: pedido ' + i.id });
  }
  for (const i of Object.values(estado.pesquisas?.itens || {})) tarefas.push({ id: 'P' + i.n, origem: i.origem && i.origem !== 'grupo' ? 'Pesquisa privada' : 'Pesquisa',
    titulo: i.origem && i.origem !== 'grupo' ? 'Pesquisa ' + i.n : curto(i.tema), situacao: i.situacao, em: i.pronta || i.em || null,
    ativo: ativo(i.situacao) && i.situacao !== 'pronta', destino: 'hoje/tarefas/P' + i.n, proximo: 'No canal de origem: pesquisa ' + i.n + (i.situacao === 'pronta' ? ' reenviar' : '') });
  for (const i of melhorias || []) tarefas.push({ id: 'M' + i.id, origem: 'Melhoria', titulo: curto(i.titulo || i.texto), situacao: i.estado,
    em: i.em || null, ativo: !['aplicada','descartada'].includes(i.estado), destino: 'melhorias/' + (['aplicada','descartada'].includes(i.estado) ? 'historico/' + i.id : 'em-andamento/' + i.id) });
  const hoje = new Date(agora).toLocaleDateString('sv-SE');
  for (const i of estado.compromissos?.itens || []) if (i.tipo === 'lembrete' || i.envioIndeterminado) {
    tarefas.push({ id: 'A' + i.id, origem: 'Agenda', titulo: curto(i.texto), situacao: i.envioIndeterminado ? 'debate' : 'agendado',
      em: i.quando, semHora: i.temHora === false, ativo: true, destino: 'hoje/agenda/' + i.id });
  }
  for (const i of dia?.contas?.aPagar || []) if (i.data <= hoje) {
    tarefas.push({ id: 'C' + i.n, origem: 'Contas', titulo: curto(i.nome), situacao: 'pendente', em: i.data,
      ativo: true, destino: 'dinheiro/contas/' + i.n });
  }
  for (const i of conversas) if (i.situacao === 'decisao') {
    tarefas.push({ id: 'AT' + i.id, origem: 'Atendimento', titulo: curto(i.apelido), situacao: 'debate', em: i.ate,
      ativo: true, destino: 'hoje/conversas/' + i.id });
  }
  for (const i of encomendas) {
    tarefas.push({ id: 'E' + i.id, origem: 'Encomendas', titulo: curto(i.nome || i.cod), situacao: 'andamento', em: i.desde,
      ativo: true, destino: 'casa/encomendas/' + i.id });
  }
  for (const p of estado.compras?.pedidos || []) {
    if (p.situacao === 'aguardando_autorizacao' && p.expira > agora) {
      tarefas.push({ id: p.id, origem: 'Compras', titulo: 'Revisar compra ' + p.id, situacao: 'debate',
        em: p.preparadoEm, ativo: true, destino: 'casa/carrinho/' + p.id });
    }
    for (const r of p.registros || []) if (['anotado', 'devolucao_pendente'].includes(r.situacao)) {
      tarefas.push({ id: r.id, origem: 'Compras', titulo: 'Pedido ' + r.numero, situacao: r.situacao === 'anotado' && r.entregaPrevista && r.entregaPrevista < hoje ? 'atrasado' : 'andamento',
        em: r.entregaPrevista || r.em, ativo: true, destino: 'casa/carrinho/' + p.id });
    }
  }
  const prioridade = t => t.autorizacoesPendentes ? 3 : t.situacao === 'atrasado' ? 2 : t.ativo ? 1 : 0;
  return tarefas.sort((a,b) => prioridade(b) - prioridade(a) ||
    (a.autorizacoesPendentes && b.autorizacoesPendentes ? a.prazoAutorizacao - b.prazoAutorizacao : 0) ||
    (new Date(b.em || 0).getTime() || 0) - (new Date(a.em || 0).getTime() || 0)).slice(0,100);
}
const DOMINIOS = [
  ['dinheiro', 'Dinheiro'], ['casa', 'Casa e compras'], ['agenda', 'Agenda'],
  ['conversas', 'Atendimentos'], ['tarefas', 'Tarefas e melhorias'], ['documentos', 'Documentos'], ['avisos', 'Notificações'],
];

const ESTADOS_LEGIVEIS = { debate: 'aguardando decisão', decisao: 'aguardando decisão', pronta: 'pronta para aplicar', fazendo: 'em execução', publicando: 'entrando no ar', falhou: 'precisa de nova tentativa', ativa: 'em andamento', agendado: 'agendado', atrasado: 'prazo vencido' };
const estadoLegivel = (s) => ESTADOS_LEGIVEIS[s] || s;
// quem procura "energia" também quer a Celesc, e assim por diante
const SINONIMOS = [['energia', 'luz', 'celesc'], ['agua', 'casan'], ['internet', 'unifique', 'net'], ['gasolina', 'combustivel', 'posto'], ['mercado', 'atacad', 'supermercad']];
const parecidos = (t) => SINONIMOS.find((g) => g.includes(t)) || [t];
// sinônimo só vale como palavra inteira: "luz" acha a conta de luz, não o Pix para alguém com "luz" no nome
const RADICAIS = new Set(['atacad', 'supermercad']);
const palavraInteira = (p, texto) => new RegExp('\\b' + p + (RADICAIS.has(p) ? '' : '\\b')).test(texto);
const dataCurtaNoTexto = (s) => String(s || '').replace(/\b(\d{4})-(\d{2})-(\d{2})(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?/g, (x, a, m, d) => d + '/' + m + (Number(a) === new Date().getFullYear() ? '' : '/' + a));

function buscar({ contasTodas = [], q, dia, gastos, transacoes = [], melhorias = [], compromissos = [], tarefas = [], documentos = [], avisos = [], conversas = [], encomendas = [], pedidos = [], dominio, pagina = 1, ordem }) {
  const termos = normalizar(q).split(/\s+/).filter(Boolean);
  if (normalizar(q).length < 2 || !termos.length) return { resultados: [], total: 0 };
  const resultados = [];
  const refValida = v => /^(?:[a-z]{0,2})[1-9]\d{0,14}$/i.test(String(v ?? '')) ? String(v).toUpperCase() : '';
  const dataBusca = em => {
    if (typeof em === 'string' && /^\d{4}-\d{2}-\d{2}/.test(em)) return em.slice(8,10)+'/'+em.slice(5,7)+'/'+em.slice(0,4);
    const d = new Date(em);
    return em && Number.isFinite(d.getTime()) ? d.toLocaleDateString('pt-BR') : '';
  };
  // descrição do banco legível: sem barras, sem tudo em maiúsculas
  const limparBanco = (t) => String(t || '').split('|').map((x) => {
    const s = x.replace(/\s+/g, ' ').trim();
    return s && s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(-])(\S)/g, (y, a, b) => a + b.toUpperCase()).replace(/ (De|Da|Do|Das|Dos|E) /g, (y) => y.toLowerCase()) : s;
  }).filter(Boolean).join(' · ');
  const contaCurta = (t) => /nu pagamentos|nubank/i.test(t || '') ? 'Nubank' : /pagseguro/i.test(t || '') && !/visa|gold/i.test(t) ? 'PagSeguro' : String(t || '').replace(/\s+(s\.?a\.?|ltda)\b.*$/i, '');
  const inicial = (t) => String(t || '').charAt(0).toUpperCase() + String(t || '').slice(1);
  const incluir = (grupo, tipo, titulo, detalhe, destino, filtro = '', em = null, id = '', extra = null) => {
    titulo = curto(titulo);
    detalhe = curto(dataCurtaNoTexto(detalhe), 180);
    const referencia = refValida(id), ref = normalizar(referencia);
    const texto = normalizar([titulo, detalhe, tipo, referencia, dataBusca(em)].join(' '));
    const corresponde = termos.every(t => {
      if (t.startsWith('#')) return !!ref && t.slice(1) === ref;
      if (termos.length === 1 && /^[wpm][1-9]\d*$/.test(t)) return t === ref;
      return parecidos(t).some((p) => (p === t && p !== 'net' ? texto.includes(p) : palavraInteira(p, texto)));
    });
    if (titulo && corresponde) {
      resultados.push({ grupo, tipo, titulo, detalhe, destino, filtro: curto(filtro, 80), em, ...(referencia ? {referencia} : {}), ...(extra || {}) });
    }
  };
  for (const g of gastos?.itens || []) {
    const titulo = g.desc || g.estab || 'Gasto';
    const id = /^[1-9]\d*$/.test(String(g.id)) ? g.id : '';
    incluir('dinheiro', 'Gasto', limparBanco(titulo), [g.dia, inicial(g.cat), g.valor == null ? 'Valor indisponível' : moeda(g.valor), g.estab && g.estab !== titulo ? limparBanco(g.estab) : '', contaCurta(g.cartao), g.empresa].filter(Boolean).join(' · '),
      'dinheiro/gastos' + (id ? '/' + id : ''), id ? '' : titulo, g.dia, id);
  }
  // extrato do banco e do cartão (P1/M17): só o que o livro consolidado já expõe; gastos anotados entram acima
  for (const x of transacoes) incluir('dinheiro', x.fonte === 'cartao' ? 'Compra no cartão' : 'Lançamento do banco', limparBanco(x.descricao),
    [x.data, x.centavos == null ? 'Valor indisponível' : moeda(x.centavos / 100), contaCurta(x.conta)].filter(Boolean).join(' · '), /^[bg]:[A-Za-z0-9_-]{1,100}$/.test(String(x.id || '')) ? 'dinheiro/extrato/' + x.id : 'dinheiro/extrato', x.descricao, x.data, '', x.id ? { lancamento: String(x.id).slice(0, 120) } : null);
  // conta já paga aparece como paga, com o dia do pagamento (e "conforme o banco" quando veio do extrato)
  const pagamento = (i) => { const em = i.pagaEm || i.pagoEm; return em ? (i.tipo === 'entrada' ? 'recebida em ' : 'paga em ') + em + (i.doBanco || i.conciliado ? ', conforme o banco' : '') : ''; };
  for (const [lista, tipo] of [[dia?.contas?.aPagar, 'Conta a pagar'], [dia?.contas?.aReceber, 'Entrada prevista'], [dia?.contas?.feitas, '']]) {
    for (const i of lista || []) incluir('dinheiro', tipo || (i.tipo === 'entrada' ? 'Entrada recebida' : 'Conta paga'), i.nome, [i.data, moeda(i.valor), pagamento(i)].filter(Boolean).join(' · '),
      'dinheiro/contas' + (i.n ? '/' + i.n : ''), '', i.data, i.n);
  }
  // as contas dos outros meses também (as do mês já entraram acima)
  const jaEntrou = new Set([dia?.contas?.aPagar, dia?.contas?.aReceber, dia?.contas?.feitas].flatMap((l) => (l || []).map((i) => i.n)));
  // a mesma data e o mesmo pagamento que a tela Contas mostra (dia usual da conta antiga, pagamento visto no banco)
  const comoNoPainel = new Map((dia?.contas?.anteriores || []).flatMap((a) => a.itens || []).filter((x) => x && x.n != null).map((x) => [x.n, x]));
  for (const c of contasTodas) {
    const i = c && comoNoPainel.has(c.n) ? { ...c, ...comoNoPainel.get(c.n) } : c;
    if (!i || jaEntrou.has(i.n)) continue;
    incluir('dinheiro', i.tipo === 'entrada' ? 'Entrada' : i.pago ? 'Conta paga' : 'Conta', i.nome,
      [i.vencUsual || i.data, moeda(i.valorBanco ?? i.valor), i.pago ? pagamento(i) : ''].filter(Boolean).join(' · '), 'dinheiro/contas/' + i.n, '', i.vencUsual || i.data, i.n);
  }
  for (const i of dia?.estoque || []) incluir('casa', 'Produto', i.nome, [i.marca, i.estado].filter(Boolean).join(' · '), 'casa/estoque', i.nome);
  for (const i of dia?.precos || []) incluir('casa', 'Preço monitorado', i.nome, i.texto || i.tipo, 'casa/precos', i.nome, i.ultimaBusca || null);
  for (const i of conversas) incluir('conversas', 'Atendimento', i.apelido, [i.origem, estadoLegivel(i.situacao)].filter(Boolean).join(' · '),
    'hoje/conversas/' + i.id, '', i.ate);
  for (const i of encomendas) incluir('casa', 'Encomenda', i.nome || i.cod, i.cod, 'casa/encomendas/' + i.id, '', i.desde);
  for (const p of pedidos) for (const r of p.registros || []) {
    incluir('casa', 'Pedido', r.numero, [r.loja, r.rastreio, r.situacao].filter(Boolean).join(' · '),
      'casa/carrinho/' + p.id, '', r.em);
  }
  for (const i of melhorias) incluir('tarefas', 'Melhoria', i.titulo || i.texto, '#' + i.id + ' · ' + estadoLegivel(i.estado),
    'melhorias/' + (['aplicada', 'descartada'].includes(i.estado) ? 'historico/' : 'em-andamento/') + i.id, '', i.em, 'M' + i.id);
  for (const i of compromissos) {
    if (Number.isFinite(new Date(i.quando).getTime())) incluir('agenda', 'Agenda', i.texto,
      [new Date(i.quando).toLocaleDateString('pt-BR'), i.local, i.tipo].filter(Boolean).join(' · '),
      'hoje/agenda' + (i.id ? '/' + i.id : ''), '', i.quando, i.id);
  }
  for (const i of tarefas) {
    if (i.origem !== 'Melhoria' && i.origem !== 'Agenda') incluir('tarefas', i.origem, i.titulo, [i.id, i.canal, estadoLegivel(i.situacao)].filter(Boolean).join(' · '), i.destino || 'hoje/tarefas', i.destino ? '' : i.id, i.em, i.id);
  }
  for (const i of documentos) incluir('documentos', i.tipo === 'relatorio' ? 'Relatório' : i.tipo === 'nota' ? 'Nota fiscal' : 'Documento', i.titulo,
    [i.data, i.situacao, i.formato].filter(Boolean).join(' · '), 'hoje/documentos' + (i.id ? '/' + i.id : ''), i.id ? '' : i.titulo, i.data, i.id);
  for (const i of avisos) incluir('avisos', 'Notificação', (i.tipos || []).join(' · '), i.texto || '',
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
  const resumir = (registros) => {
    const med=(a,b)=>registros.filter(i=>Number.isFinite(i[a])&&Number.isFinite(i[b])&&i[b]>=i[a]).map(i=>i[b]-i[a]).sort((x,y)=>x-y);
    const p95=a=>({amostra:a.length,ms:a.length?a[Math.ceil(a.length*.95)-1]:null});
    const situacoes = ['fila','rodando','encerrado','cancelado','interrompido','falhou','parcial','nao_executado','aguardando_autorizacao','retomavel','expirado'];
    const contagem=Object.fromEntries(situacoes.map(s=>[s,registros.filter(i=>situacaoPedido(i)===s).length]));
    const respostas=med('criadoEm','primeiraRespostaEm');
    const datas=registros.flatMap(i=>Number.isFinite(i.criadoEm)?[i.criadoEm]:[]);
    return {total:registros.length,fila:contagem.fila,rodando:contagem.rodando,
      interrompidos:contagem.interrompido,falhas:contagem.falhou,contagem,
      primeiraResposta:p95(respostas),espera:p95(med('criadoEm','iniciouEm')),duracao:p95(med('iniciouEm','terminouEm')),
      semPrimeiraResposta:registros.length-respostas.length,
      ate3s:{amostra:respostas.length,quantidade:respostas.filter(ms=>ms<=3000).length},
      desde:datas.length?Math.min(...datas):null,ate:datas.length?Math.max(...datas):null};
  };
  return {...resumir(itens), canais:['Meu','Avisos'].map(canal=>({canal,...resumir(itens.filter(i=>i.canal===canal))}))};
}
module.exports = { tarefasDoEstado, buscar, metricasWhatsApp };
