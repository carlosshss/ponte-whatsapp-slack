'use strict';
// R27 (T-0235): ferramentas ESTRUTURADAS da Casa para o planejador do balcão (Opus). Cada
// ferramenta devolve o mesmo envelope — { status, dados, fonte, horario, erros, paginacao } —
// para o assistente saber o que é dado, de onde veio, quando foi lido, o que falhou e quanto
// ainda tem na lista. Nunca compra, nunca paga e nunca envia mensagem: é consulta e registro
// reversível. Dado ausente é 'vazio' ou 'parcial', nunca zero inventado.

const ENVELOPE = ['status', 'dados', 'fonte', 'horario', 'erros', 'paginacao'];
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Contrato de integração: qualquer retorno que não passe aqui não é ferramenta da Casa. */
function validarEnvelope(env) {
  if (!env || typeof env !== 'object') return { ok: false, motivo: 'nao_e_objeto' };
  const faltando = ENVELOPE.filter((k) => !(k in env));
  if (faltando.length) return { ok: false, motivo: 'campos_faltando', campos: faltando };
  if (!['ok', 'vazio', 'parcial', 'erro'].includes(env.status)) return { ok: false, motivo: 'status_invalido' };
  if (!Array.isArray(env.erros)) return { ok: false, motivo: 'erros_nao_e_lista' };
  if (!env.paginacao || typeof env.paginacao !== 'object') return { ok: false, motivo: 'sem_paginacao' };
  return { ok: true };
}

function paginar(itens = [], { pagina = 1, porPagina = 20 } = {}) {
  const total = itens.length;
  const p = Math.max(1, Math.trunc(Number(pagina) || 1));
  const n = Math.min(100, Math.max(1, Math.trunc(Number(porPagina) || 20)));
  const paginas = Math.max(1, Math.ceil(total / n));
  return {
    fatia: itens.slice((p - 1) * n, p * n),
    paginacao: { pagina: p, porPagina: n, total, paginas, temProxima: p < paginas },
  };
}

function criarCasaFerramentas({ estado = {}, agora = Date.now, casa = null, extras = null, compras = null,
  precosEstoque = null, mercado = null, contas = null, equipamentos = null, monitoramento = null, conversa = null, log = () => {} } = {}) {

  const X = () => (estado && estado.extras ? estado.extras : estado || {});
  const estoqueAtual = () => (extras && extras.listaEstoque ? extras.listaEstoque() : []);
  /** Chave real do item no estado do estoque (o nome pode ter sido normalizado). */
  const chaveDoItem = (nome) => {
    const { chaveProduto } = require('./util');
    const alvo = chaveProduto(nome);
    return Object.keys((X() && X().estoque) || {}).find((k) => chaveProduto(k) === alvo) || null;
  };

  function envelope(nome, { dados, fonte = [], erros = [], status = null, paginacao = null }) {
    const validos = Array.isArray(fonte) ? fonte : [fonte];
    const errs = erros.map((e) => (typeof e === 'string' ? { fonte: nome, mensagem: e } : e));
    const s = status || (errs.length ? (dados == null ? 'erro' : 'parcial') : Array.isArray(dados) && !dados.length ? 'vazio' : 'ok');
    return { ferramenta: nome, status: s, dados, fonte: validos.filter(Boolean), horario: agora(), erros: errs,
      paginacao: paginacao || { pagina: 1, porPagina: Array.isArray(dados) ? dados.length : 1, total: Array.isArray(dados) ? dados.length : 1, paginas: 1, temProxima: false } };
  }

  /** Executa com o envelope protegido: erro vira status 'erro' com a causa, nunca exceção solta. */
  async function executar(nome, params = {}) {
    const fn = ferramentas[norm(nome)];
    if (!fn) return envelope(String(nome || '?'), { dados: null, status: 'erro', erros: [{ fonte: 'catalogo', mensagem: 'ferramenta desconhecida: ' + nome }] });
    try {
      const env = await fn(params);
      const v = validarEnvelope(env);
      if (!v.ok) { log('! ferramenta ' + nome + ' fora do contrato: ' + v.motivo); return envelope(nome, { dados: env, status: 'parcial', erros: [{ fonte: 'contrato', mensagem: 'fora do contrato: ' + v.motivo }] }); }
      return env;
    } catch (e) {
      return envelope(nome, { dados: null, status: 'erro', erros: [{ fonte: nome, mensagem: String(e && e.message ? e.message : e).slice(0, 120) }] });
    }
  }

  // ---------- ferramentas ----------

  const estoque = async ({ pagina = 1, porPagina = 20, busca = null } = {}) => {
    const L = require('./lotes');
    let itens = estoqueAtual().map((i) => {
      let saldosLote = null;
      const chave = chaveDoItem(i.nome);
      if (chave) { try { saldosLote = L.saldos(X(), chave); } catch { /* sem módulo de lotes */ } }
      return { nome: i.nome, chave, estado: i.estado ?? null, qtd: i.qtd ?? null, minimo: i.minimo ?? null,
        validade: i.validade ?? null, essencial: !!i.essencial, recorrente: !!i.recorrente,
        lotes: saldosLote };
    });
    if (busca) { const b = norm(busca); itens = itens.filter((i) => norm(i.nome).includes(b)); }
    const { fatia, paginacao } = paginar(itens, { pagina, porPagina });
    return envelope('estoque', { dados: fatia, fonte: ['extras.listaEstoque', 'lotes'], paginacao });
  };

  const precos = async ({ pagina = 1, porPagina = 20, busca = null } = {}) => {
    const erros = [];
    let lista = [];
    try { lista = precosEstoque && precosEstoque.painel ? precosEstoque.painel() : []; }
    catch (e) { erros.push({ fonte: 'precos-estoque', mensagem: String(e.message).slice(0, 120) }); }
    let vigias = [];
    try { vigias = mercado && mercado.listaPainel ? mercado.listaPainel() : []; }
    catch (e) { erros.push({ fonte: 'mercado', mensagem: String(e.message).slice(0, 120) }); }
    const monitorados = monitoramento ? monitoramento.listar({}) : [];
    let itens = [
      ...lista.map((p) => ({ nome: p.nome, preco: p.preco ?? null, loja: p.loja ?? null, atualizadoEm: p.quando ?? p.atualizadoEm ?? null, origem: 'lista' })),
      ...vigias.map((v) => ({ nome: v.nome, preco: v.resultado && Number.isFinite(v.resultado.valor) ? v.resultado.valor / 100 : null, loja: v.resultado ? v.resultado.loja : null, atualizadoEm: v.ultimoCheck ?? null, origem: 'vigia', pausado: !!v.pausado })),
    ];
    if (busca) { const b = norm(busca); itens = itens.filter((i) => norm(i.nome).includes(b)); }
    const { fatia, paginacao } = paginar(itens, { pagina, porPagina });
    return envelope('precos', {
      dados: fatia, fonte: ['precos-estoque', 'mercado', 'casa-monitoramento'], erros, paginacao,
      status: erros.length && !itens.length ? 'erro' : undefined, monitoramento: monitorados,
    });
  };

  const comparacao = async ({ termo = null, pagina = 1, porPagina = 20 } = {}) => {
    const erros = [];
    let ofertas = [];
    try {
      const { ofertasParaCasa } = require('./ofertas');
      ofertas = ofertasParaCasa(estado || {}, estoqueAtual(), agora()).ofertas;
    } catch (e) { erros.push({ fonte: 'ofertas', mensagem: String(e.message).slice(0, 120) }); }
    if (termo) { const b = norm(termo); ofertas = ofertas.filter((o) => norm(o.produto).includes(b) || (o.itens || []).some((x) => norm(x).includes(b))); }
    const comPreco = ofertas.filter((o) => Number.isFinite(o.preco));
    const melhor = comPreco.length ? comPreco.slice().sort((a, b) => a.preco - b.preco)[0] : null;
    const { fatia, paginacao } = paginar(ofertas, { pagina, porPagina });
    return envelope('comparacao', {
      dados: fatia, fonte: ['ofertas', 'mercados-locais'], erros, paginacao,
      ...(erros.length && !ofertas.length ? { status: 'erro' } : {}),
      selecao: melhor ? { produto: melhor.produto, loja: melhor.loja, preco: melhor.preco, motivo: 'menor preço entre as ofertas lidas' } : null,
    });
  };

  const planejamento = async () => {
    const erros = [];
    let itens = [], custo = null, plano = null;
    try { itens = casa && casa.semana ? casa.semana() : []; } catch (e) { erros.push({ fonte: 'semana', mensagem: String(e.message).slice(0, 120) }); }
    try { custo = casa && casa.custoReposicao ? casa.custoReposicao() : null; } catch (e) { erros.push({ fonte: 'custo', mensagem: String(e.message).slice(0, 120) }); }
    try { plano = casa && casa.planoMensal ? casa.planoMensal() : null; } catch (e) { erros.push({ fonte: 'plano', mensagem: String(e.message).slice(0, 120) }); }
    return envelope('planejamento', { dados: { semana: itens, custoReposicao: custo, planoDoMes: plano }, fonte: ['consumo-previsao', 'precos-estoque', 'estoque'], erros, status: erros.length && !itens.length ? 'erro' : undefined });
  };

  const orcamento = async ({ mes = null } = {}) => {
    const O = require('./orcamento');
    const alvo = mes || new Date(agora() - 3 * 3600000).toISOString().slice(0, 7);
    // Só o mês pedido (sem porMes com outros meses). Mês sem dados diz "período sem dados" e nunca devolve outro mês.
    const resumo = O.doPainel(estado, alvo, agora(), { comPorMes: false });
    if (resumo.semDados === true) resumo.mensagem = 'Período sem dados: nenhum gasto, pedido ou orçamento registrado em ' + alvo + '.';
    return envelope('orcamento', { dados: resumo, status: resumo.semDados === true ? 'vazio' : resumo.parcial ? 'parcial' : null, fonte: ['orcamento.js', 'extras.gastos', 'compras'], erros: resumo.divergencias && resumo.divergencias.length ? [{ fonte: 'conciliacao', mensagem: resumo.divergencias.length + ' divergência(s) entre fontes' }] : [] });
  };

  const entregas = async ({ pagina = 1, porPagina = 20 } = {}) => {
    if (!compras || !compras.resumoPosCompra) return envelope('entregas', { dados: null, status: 'vazio', erros: [{ fonte: 'compras', mensagem: 'sem módulo de compras carregado' }] });
    const r = compras.resumoPosCompra();
    const itens = [...(r.entregas || []), ...(r.correios || [])];
    const { fatia, paginacao } = paginar(itens, { pagina, porPagina });
    return envelope('entregas', { dados: fatia, fonte: ['compras-entregas', 'correios', 'apps'], paginacao, resumo: { atrasados: (r.atrasados || []).length, esperando: (r.esperandoConfirmacao || []).length } });
  };

  const equipamentosFerr = async ({ pagina = 1, porPagina = 20 } = {}) => {
    if (!equipamentos) return envelope('equipamentos', { dados: null, status: 'vazio', erros: [{ fonte: 'equipamentos', mensagem: 'módulo não carregado' }] });
    const itens = equipamentos.listar();
    const v = equipamentos.vencimentos();
    const { fatia, paginacao } = paginar(itens, { pagina, porPagina });
    return envelope('equipamentos', { dados: fatia, fonte: ['equipamentos.js'], paginacao, vencimentos: v });
  };

  const recorrencia = async () => {
    const R = require('./recorrencias');
    const Xe = X();
    const configuradas = Object.entries(Xe.estoque || {}).filter(([, e]) => e && e.recorrencia).map(([item, e]) => ({ item, ...e.recorrencia }));
    const sugestoes = R.sugestoes(Xe, agora());
    const tarefas = estado && estado.tarefasCasa ? (estado.tarefasCasa.itens || []).map((t) => ({ titulo: t.titulo, vencimento: t.vencimento, ativo: !t.pausada })) : [];
    return envelope('recorrencia', { dados: { configuradas, sugestoes, tarefas }, fonte: ['recorrencias.js', 'tarefas-casa'], erros: [] });
  };

  const validade = async ({ dias = 30, pagina = 1, porPagina = 20 } = {}) => {
    const L = require('./lotes');
    const itens = [];
    for (const i of estoqueAtual()) {
      if (i.validade) itens.push({ nome: i.nome, validade: i.validade, fonte: 'estoque' });
      const chave = chaveDoItem(i.nome);
      if (!chave) continue;
      try {
        const s = L.saldos(X(), chave);
        for (const l of (s && s.lotes) || []) if (l.validade) itens.push({ nome: i.nome, validade: l.validade, qtd: l.qtd, loteId: l.id ?? null, estado: l.estado ?? null, fonte: 'lote' });
      } catch { /* sem lotes para o item */ }
    }
    const limite = Date.now() + Number(dias || 30) * 86400000;
    const vencendo = itens.filter((i) => i.validade && Date.parse(i.validade + 'T23:59:59') <= limite).sort((a, b) => String(a.validade).localeCompare(String(b.validade)));
    const { fatia, paginacao } = paginar(vencendo, { pagina, porPagina });
    return envelope('validade', { dados: fatia, fonte: ['estoque', 'lotes'], paginacao });
  };

  const utilidadesFerr = async () => {
    try {
      const U = require('./utilidades');
      return envelope('utilidades', { dados: U.painel(estado ? estado.utilidades : null, { agora: agora() }), fonte: ['utilidades.js', 'contas.js'] });
    } catch (e) {
      return envelope('utilidades', { dados: null, status: 'erro', erros: [{ fonte: 'utilidades', mensagem: String(e.message).slice(0, 120) }] });
    }
  };

  const monitoramentoFerr = async () => {
    const lista = monitoramento ? monitoramento.listar({}) : [];
    return envelope('monitoramento', { dados: lista, fonte: ['casa-monitoramento', 'mercado'], status: monitoramento ? undefined : 'vazio' });
  };

  const ferramentaAjuda = async () => envelope('ajuda', { dados: catalogo(), fonte: ['casa-ferramentas'] });

  const ferramentas = {
    estoque, precos, comparacao, planejamento, orcamento, entregas,
    equipamentos: equipamentosFerr, recorrencia, validade,
    utilidades: utilidadesFerr, monitoramento: monitoramentoFerr, ajuda: ferramentaAjuda,
  };

  function catalogo() {
    return [
      { nome: 'estoque', descricao: 'saldo físico, mínimo, validade e lotes', aceita: ['busca', 'pagina', 'porPagina'] },
      { nome: 'precos', descricao: 'preços da lista, vigias e monitoramentos', aceita: ['busca', 'pagina', 'porPagina'] },
      { nome: 'comparacao', descricao: 'ofertas por produto com a melhor selecionada', aceita: ['termo', 'pagina', 'porPagina'] },
      { nome: 'planejamento', descricao: 'semana, custo de reposição e plano do mês', aceita: [] },
      { nome: 'orcamento', descricao: 'previsto/comprometido/realizado/restante do mês', aceita: ['mes'] },
      { nome: 'entregas', descricao: 'pedidos, pacotes e atrasos', aceita: ['pagina', 'porPagina'] },
      { nome: 'equipamentos', descricao: 'patrimônio, garantias e manutenções', aceita: ['pagina', 'porPagina'] },
      { nome: 'recorrencia', descricao: 'compras recorrentes, sugestões e tarefas', aceita: [] },
      { nome: 'validade', descricao: 'vencimentos por lote e por item', aceita: ['dias', 'pagina', 'porPagina'] },
      { nome: 'utilidades', descricao: 'energia e água: consumo, tarifa e tendências', aceita: [] },
      { nome: 'monitoramento', descricao: 'acompanhamento único de preços', aceita: [] },
      { nome: 'ajuda', descricao: 'este catálogo', aceita: [] },
    ];
  }

  return { executar, catalogo, ...ferramentas };
}

module.exports = { criarCasaFerramentas, validarEnvelope, paginar };
