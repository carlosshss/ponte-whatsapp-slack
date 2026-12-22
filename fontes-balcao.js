'use strict';
// R25 — Fontes REAIS do balcão (antes um bloco dentro do ponte.js, sem teste).
//
// Cada fonte recebe o plano do planejador-consultas.js — { periodo: {de, ate, rotulo}, atualizar } —
// e devolve o formato de contratos-fontes.js. null = indisponível (nunca vazio nem zero).
// - período: agenda, contas, gastos e e-mails filtram pela janela pedida ("e amanhã?",
//   "mês passado", "semana que vem"); finanças traz a projeção quando o período é futuro;
// - atualizar: relê a origem quando dá (banco pela leitura única do ponte.js, entregas pelos apps
//   da Casa) e diz no próprio dado quando foi lido;
// - Casa: encomendas juntam Correios + pedidos registrados nas lojas + apps; preços juntam a lista de
//   preços (Amazon) + ofertas vigentes dos mercados locais.

const H = require('./hora-sp');
const F = require('./financeiro-assistente');

const comPrazo = (p, ms, motivo) => Promise.race([p, new Promise((_, falha) => { const t = setTimeout(() => falha(new Error(motivo)), ms); t.unref && t.unref(); })]);
const cent = (v) => Math.round((Number(v) || 0) * 100);
function corresponde(item, termo) {
  if (!termo) return true;
  const normal = (v) => String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return ['nome', 'banco', 'conta', 'cartao', 'descricao', 'cat', 'origem', 'loja'].some((k) => normal(item[k]).includes(normal(termo)));
}
const MAX_MESES_CONTAS = 24;
/** Totais em centavos inteiros do que está NA lista (já filtrada pela janela). */
function totaisContas(aPagar = [], aReceber = []) {
  const s = (l, f = () => true) => (l || []).filter(f).reduce((a, x) => a + cent(x.valor), 0) / 100;
  return { aPagar: s(aPagar), pagas: s(aPagar, (x) => x.pago), emAberto: s(aPagar, (x) => !x.pago), aReceber: s(aReceber), contasAPagar: (aPagar || []).length, contasAReceber: (aReceber || []).length };
}

/** Gastos lançados num período, por categoria, comparados com o período anterior de mesmo tamanho. */
function gastosDoPeriodo(gastos, periodo, agora = Date.now()) {
  const p = periodo || { de: H.mes(agora) + '-01', ate: H.dia(agora), rotulo: 'este mês' };
  const dias = H.diasEntre(p.de, p.ate) + 1;
  const ant = { de: H.somarDias(p.de, -dias), ate: H.somarDias(p.de, -1) };
  const no = (g, q) => g && typeof g.dia === 'string' && g.dia >= q.de && g.dia <= q.ate;
  // R29: lançamento importado duas vezes (mesmo pluggyId, ou mesmo id) conta uma vez
  const unicos = (l) => { const vistos = new Set(); return (l || []).filter((g) => { const k = g && (g.pluggyId ? 'p' + g.pluggyId : g.id != null ? 'i' + g.id : null); if (!k) return true; if (vistos.has(k)) return false; vistos.add(k); return true; }); };
  gastos = unicos(gastos);
  const itens = (gastos || []).filter((g) => no(g, p));
  const porCategoria = {}, antes = {};
  for (const g of itens) porCategoria[g.cat || 'outros'] = (porCategoria[g.cat || 'outros'] || 0) + cent(g.valor);
  for (const g of (gastos || []).filter((x) => no(x, ant))) antes[g.cat || 'outros'] = (antes[g.cat || 'outros'] || 0) + cent(g.valor);
  const reais = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v / 100]));
  const total = Object.values(porCategoria).reduce((a, b) => a + b, 0), totalAntes = Object.values(antes).reduce((a, b) => a + b, 0);
  return {
    periodo: { de: p.de, ate: p.ate, rotulo: p.rotulo || `${H.diaBR(p.de)} a ${H.diaBR(p.ate)}` },
    total: total / 100, porCategoria: reais(porCategoria), lancamentos: itens.length,
    // todos os lançamentos do período (o compactar da síntese corta itens inteiros com aviso, se precisar)
    itens: itens.slice().sort((a, b) => (a.dia < b.dia ? 1 : -1)).map((g) => ({ dia: g.dia, valor: g.valor, cat: g.cat || 'outros', desc: g.desc || '' })),
    comparacao: { periodo: `${H.diaBR(ant.de)} a ${H.diaBR(ant.ate)}`, total: totalAntes / 100, porCategoria: reais(antes), nota: 'mesmo número de dias, logo antes' },
    nota: 'gastos LANÇADOS no controle (nota fiscal, banco classificado, digitados); não é o extrato bancário',
  };
}

const palavrasProduto = (s) => require('./util').chaveProduto(String(s || '')).replace(/(\d)([a-z])/g, '$1 $2').split(' ').filter((w) => w && !/^(?:de|da|do|com|e)$/.test(w));
const termoGmail = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w@.-]+/g, ' ').trim().slice(0, 60);
/** A busca do Gmail para o pedido: período, remetente, destinatário, assunto e tipo. */
function consultaGmail({ periodo = null, filtros = {} } = {}) {
  const q = [periodo ? `after:${periodo.de.replace(/-/g, '/')} before:${H.somarDias(periodo.ate, 1).replace(/-/g, '/')}` : 'newer_than:14d'];
  if (filtros.remetente) q.push(`from:${termoGmail(filtros.remetente).replace(/ /g, '')}`);
  if (filtros.destinatario) q.push(`to:${termoGmail(filtros.destinatario).replace(/ /g, '')}`);
  if (filtros.assunto) q.push(`subject:(${termoGmail(filtros.assunto)})`);
  if (filtros.tipo === 'enviados') q.push('in:sent'); else if (filtros.tipo === 'recebidos') q.push('-in:sent');
  q.push('-in:spam -in:trash');
  return q.join(' ');
}

function criarFontes({ estado, ferramentasCasa = null, contas = () => null, extras = () => null, compras = () => null, email = () => null, google = () => null, proatividade = () => null, precosEstoque = () => null, lerBanco = null, log = () => {}, agora = Date.now } = {}) {
  const estoqueAtual = () => { const x = extras(); return x && x.listaEstoque ? x.listaEstoque() : []; };
  const situacao = () => F.situacaoFinanceira({ contas: contas(), agora: agora() });
  const periodoFuturo = (p) => p && p.de > H.ultimoDiaDoMes(H.mes(agora()));

  /** R25c: o que só aparece cruzando finanças, estoque, preços, ofertas e gastos (cruzamentos.js). */
  function cruzamentosAgora(fin = situacao()) {
    const pe = precosEstoque();
    let ofertas = [];
    try { ofertas = require('./ofertas').ofertasParaCasa(estado, estoqueAtual(), agora()).ofertas; } catch { /* sem ofertas */ }
    const g = estado.extras && estado.extras.gastos;
    return require('./cruzamentos').cruzar({ financas: fin, estoque: estoqueAtual(), precos: pe ? pe.painel() : [], ofertas, gastos: g ? gastosDoPeriodo(g, null, agora()) : null }, agora());
  }

  return {
    cruzamentos: async () => cruzamentosAgora(),
    // a MESMA conta do painel (contas.livre/projecao); saldo lido do banco em estado.banco.saldos
    financas: async ({ periodo = null, filtros = {}, atualizar = false } = {}) => {
      let releitura = null;
      if (atualizar && typeof lerBanco === 'function') {
        const antes = estado.banco && estado.banco.saldos && estado.banco.saldos.em;
        try { await comPrazo(lerBanco(), 45000, 'o banco não respondeu em 45 s'); releitura = estado.banco && estado.banco.saldos && estado.banco.saldos.em !== antes ? 'saldo relido agora' : 'releitura pedida; o banco não trouxe saldo novo (leitor do banco desligado, fora da janela das 8h às 22h ou sem mudança)'; }
        catch (e) { releitura = 'não consegui reler o banco agora: ' + e.message; log('! balcão: releitura do banco: ' + e.message); }
      }
      const s = situacao();
      if (filtros.termo) {
        const porConta = (s.disponivel?.porConta || []).filter((x) => corresponde(x, filtros.termo));
        const faturas = (s.faturas || []).filter((x) => corresponde(x, filtros.termo));
        const fora = { status: 'indisponivel', valor: null, motivo: 'sem composição individual para esse filtro' };
        const saldo = porConta.length ? { status: 'ok', valor: porConta.reduce((n, x) => n + cent(x.valor), 0) / 100, fonte: 'saldo atual por conta' } : fora;
        return { status: 'parcial', filtro: filtros.termo, foco: 'Apenas posição atual das contas e cartões correspondentes. Sem projeção individual.',
          disponivel: { ...saldo, emConta: saldo.valor, porConta }, livre: fora, compromissos: fora, faturas,
          metricas: { saldo_conta_corrente: saldo, saldo_livre: fora } };
      }
      // R27: período futuro → projeção DO PERÍODO PEDIDO ("e em março?"), não sempre do próximo mês
      const pedida = periodoFuturo(periodo) ? F.projecaoDoPeriodo({ contas: contas(), periodo, agora: agora() }) : null;
      const passado = periodo && periodo.ate < H.dia(agora());
      return { ...s, ...(releitura ? { releitura } : {}),
        ...(pedida ? { projecaoPedida: pedida, foco: `o dono perguntou sobre ${periodo.rotulo}: responda com projecaoPedida (mês a mês, com hipóteses e meses sem dados em naoCobertos); previsoes.proximoMes é só ${s.previsoes && s.previsoes.proximoMes && s.previsoes.proximoMes.mes || 'o mês que vem'}` } : {}),
        ...(passado ? { foco: `o dono perguntou sobre ${periodo.rotulo} (passado): o saldo daqui é o de HOJE; o que aconteceu no período está em gastos/contas` } : {}) };
    },
    gastos: async ({ filtros = {}, periodo = null } = {}) => {
      const g = (estado.extras && estado.extras.gastos) || null;
      return g ? gastosDoPeriodo(g.filter((x) => x && corresponde(x, filtros.termo)), periodo, agora()) : null;
    },
    contas: async ({ periodo = null, filtros = {} } = {}) => {
      const c = contas();
      if (!c || !c.doPainel) return null;
      const vencido = filtros.situacao === 'vencido', hoje = H.dia(agora());
      const aceita = (x) => x && corresponde(x, filtros.termo) && (!vencido || (!x.pago && x.data < hoje));
      const chave = (x) => [x.n != null ? 'n' + x.n : '', x.nome, x.data, x.valor].join('|');
      const doMes = (d) => c.doPainel(new Date(H.inicioDoDia(d) + 12 * 3600000));
      if (!periodo) {
        const p = c.doPainel(new Date(agora()));
        if (!p) return null;
        if (!vencido && !filtros.termo) {
          // Decisão-do-dono (21/12/2026, "Próximos 30 dias"): sem período, "o que falta pagar" é o Falta pagar do painel
          // (totais-painel.faltaPagar: TODAS as contas dos próximos 30 dias, total, quantidade e "até DD/MM"). O painel inteiro
          // (calendário, cartões, etc.) estourava o orçamento da IA e só 3 contas chegavam.
          const fp = require('./totais-painel').calcularTotais({}, new Date(agora()), { contasPainel: p, livre: null }).faltaPagar;
          return { mes: p.mes, faltaPagar: fp, aPagar: p.aPagar || [], aReceber: p.aReceber || [], atrasadasDeMesesAnteriores: (p.atrasadas || []).length,
            // o que fica FORA do Falta pagar, cada coisa com o seu valor (mesmos números do painel; nada recalculado aqui)
            casaForaDaLista: p.totais && p.totais.contasProximos30 && p.totais.contasProximos30.casaForaDaLista != null
              ? { valor: p.totais.contasProximos30.casaForaDaLista, descricao: 'prestação do financiamento da casa (o painel a mostra junto das parceladas, não nas contas)' } : null,
            faturasCartao: p.cartoes && Number.isFinite(Number(p.cartoes.totalDevido))
              ? { total: p.cartoes.totalDevido, quantidade: (p.cartoes.lista || []).length, descricao: 'faturas de cartão (total devido do painel, parcelas incluídas)' } : null,
            totais: totaisContas(p.aPagar, p.aReceber),
            foco: `"Falta pagar" = faltaPagar (${fp.quantidade} conta(s), ${fp.total === null ? 'total indisponível' : 'total ' + fp.total}, ${fp.rotulo}): use esse total e liste TODAS as contas de faltaPagar.contas; a prestação da casa (casaForaDaLista) e as faturas de cartão (faturasCartao) ficam fora desse total, cada uma com o seu valor; nunca some os dois numa frase só.` };
        }
        const lista = [...(p.aPagar || []), ...(vencido ? p.atrasadas || [] : [])].filter(aceita);
        const aPagar = [...new Map(lista.map((x) => [chave(x), x])).values()];
        const aReceber = vencido ? [] : (p.aReceber || []).filter(aceita);
        return { mes: p.mes, aPagar, aReceber, totais: totaisContas(aPagar, aReceber), filtros };
      }
      // R27: lê TODOS os meses da janela (antes: no máximo três a mais, sem aviso) e filtra pela janela
      // também quando o período é um mês inteiro (antes vinha o painel inteiro, com atrasadas de outros meses)
      const meses = [];
      let m = periodo.de.slice(0, 7);
      for (; m <= periodo.ate.slice(0, 7) && meses.length < MAX_MESES_CONTAS; m = H.somarMeses(m, 1)) meses.push(m);
      const naoLidos = m <= periodo.ate.slice(0, 7) ? `${m} a ${periodo.ate.slice(0, 7)} (limite de ${MAX_MESES_CONTAS} meses por pergunta)` : null;
      let base = null; const vistos = new Set(), aPagar = [], aReceber = [], mesesSemDados = [], falhas = [];
      const dentro = (x) => aceita(x) && typeof x.data === 'string' && x.data >= periodo.de && x.data <= periodo.ate;
      for (const mm of meses) {
        let q = null;
        try { q = doMes(mm === periodo.de.slice(0, 7) ? periodo.de : `${mm}-01`); } catch (e) { falhas.push(`${mm}: ${e.message}`); log('! balcão: contas de ' + mm + ': ' + e.message); continue; }
        if (!q) { mesesSemDados.push(mm); continue; }
        base = base || q;
        let achou = 0;
        for (const [orig, dest] of [[q.aPagar, aPagar], [vencido ? q.atrasadas : [], aPagar], [vencido ? [] : q.aReceber, aReceber]]) for (const x of orig || []) {
          if (!dentro(x)) continue;
          const k = (dest === aPagar ? "p" : "r") + chave(x); if (vistos.has(k)) continue; // a mesma conta lida por dois meses conta uma vez
          vistos.add(k); dest.push(x); achou++;
        }
        if (!achou) mesesSemDados.push(mm);
      }
      if (!base) return falhas.length ? Promise.reject(new Error('contas: ' + falhas.join('; '))) : null;
      const ord = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
      return { mes: base.mes, filtros, aPagar: aPagar.sort(ord), aReceber: aReceber.sort(ord), totais: totaisContas(aPagar, aReceber), meses, mesesSemDados,
        ...(naoLidos ? { naoLidos } : {}), ...(falhas.length ? { falhas } : {}),
        filtro: `vencimentos de ${periodo.rotulo} (${periodo.de} a ${periodo.ate}); totais só do que cai na janela${mesesSemDados.length ? '; sem lançamentos em ' + mesesSemDados.join(', ') : ''}` };
    },
    agenda: async ({ periodo = null } = {}) => {
      const itens = estado.compromissos && estado.compromissos.itens;
      if (!Array.isArray(itens)) return null;
      const hoje = H.dia(agora());
      // "o que tenho essa semana?" olha de hoje em diante (a semana começa na segunda, mas o que já passou não é compromisso)
      const janela = !periodo ? { de: hoje, ate: H.somarDias(hoje, 30) } : periodo.de < hoje && periodo.ate >= hoje ? { ...periodo, de: hoje } : periodo;
      return itens.filter((i) => i && (i.quando || i.data || i.em) && H.noPeriodo(i.quando || i.data || i.em, janela))
        .map((i) => ({ ...i, diaSP: H.dia(i.quando || i.data || i.em), horaSP: H.legivel(i.quando || i.data || i.em) }))
        .sort((a, b) => (a.diaSP < b.diaSP ? -1 : 1));
    },
    estoque: async ({ sinal } = {}) => {
      const resumir = require('./sintese-avisos').resumoEstoque;
      const api = ferramentasCasa?.();
      if (!api) return resumir(estoqueAtual());
      const itens = [];
      for (let pagina = 1; ; pagina++) {
        sinal?.throwIfAborted();
        const env = await api.executar('estoque', { pagina, porPagina: 100 });
        if (!require('./casa-ferramentas').validarEnvelope(env).ok || !['ok','vazio'].includes(env.status) ||
            !Array.isArray(env.dados) || env.paginacao.pagina !== pagina) {
          log('! estoque da Casa sem resposta completa, usando leitura direta');
          return resumir(estoqueAtual());
        }
        itens.push(...env.dados);
        if (!env.paginacao.temProxima) return resumir(itens);
        if (!env.dados.length || pagina >= env.paginacao.paginas) return resumir(estoqueAtual());
      }
    },
    encomendas: async ({ atualizar = false } = {}) => {
      const correios = ((estado.extras && estado.extras.encomendas) || []).map((e) => ({ codigo: e.cod, nome: e.nome || '', desde: e.desde || null }));
      let lojas = [], apps = null, motivoApps = null;
      const c = compras();
      if (c && typeof c.resumoPosCompra === 'function') {
        try { lojas = (c.resumoPosCompra().entregas || []).map((e) => ({ loja: e.loja, pedido: e.pedido, situacao: e.envio || e.situacaoLoja || e.situacao, previsao: e.prazo || null, rastreio: e.rastreio || null, lidoEm: e.leitura ? H.legivel(e.leitura) : null })); }
        catch (e) { log('! balcão: entregas das lojas: ' + e.message); }
      }
      if (atualizar && c && typeof c.entregasNosApps === 'function') {
        try { apps = await comPrazo(c.entregasNosApps(), 60000, 'os apps não responderam em 60 s'); }
        catch (e) { motivoApps = e.message; }
      }
      return { correios, lojas, apps, ...(motivoApps ? { motivoApps } : {}), nota: 'situação informada pela loja não é confirmação de recebimento' };
    },
    // R27: respeita "atualiza" (relê nos apps das lojas pelo precos-estoque) e o produto/variante pedido; cada item
    // diz se o dado é atualizado, antigo, inexistente (não achado) ou indisponível (busca falhou)
    precos: async ({ atualizar = false, filtros = {}, ordenacao = null, sinal } = {}) => {
      const pe = precosEstoque();
      let releitura = null;
      if (atualizar) {
        if (pe && typeof pe.atualizarAgora === 'function') {
          try { releitura = await comPrazo(pe.atualizarAgora({ produto: filtros.produto || null, max: 3, sinal: sinal ? AbortSignal.any([sinal, AbortSignal.timeout(480000)]) : AbortSignal.timeout(480000) }), 480000, 'a busca de preços não terminou em 8 min'); }
          catch (e) { releitura = { relidos: [], motivo: e.message }; log('! balcão: releitura de preços: ' + e.message); }
        } else releitura = { relidos: [], motivo: 'a busca de preços da Casa não está ligada' };
      }
      const alvo = filtros.produto ? palavrasProduto(filtros.produto) : null;
      const casa = (nome) => !alvo || alvo.every((w) => palavrasProduto(nome).some((x) => x === w || (w.length >= 4 && x.startsWith(w) && x.length - w.length <= 2)));
      const t = agora();
      const lista = pe ? pe.painel().filter((i) => casa(i.nome)).map((i) => ({ nome: i.nome, preco: i.preco, situacao: i.situacao, lidoEm: i.quando ? H.legivel(i.quando) : null,
        dado: i.preco == null ? (i.dado || (/n[aã]o achei/i.test(i.situacao) ? 'inexistente' : /falhou/i.test(i.situacao) ? 'indisponivel' : 'nao_pesquisado')) : (t - (i.quando || 0) > 3 * 86400000 ? 'antigo' : 'atualizado') })) : [];
      let ofertasLocais = [];
      try { ofertasLocais = require('./ofertas').ofertasParaCasa(estado, estoqueAtual(), agora()).ofertas.filter((o) => casa(o.produto || '')).map((o) => ({ loja: o.loja, produto: o.produto, preco: o.preco, unitario: o.unitario, un: o.un, validade: o.validade || null, paraEstoque: o.itens })); }
      catch (e) { log('! balcão: ofertas locais: ' + e.message); }
      // R30: "mais barata por quilo/litro" ordena pelo preço por unidade (só compara a mesma unidade)
      if (ordenacao === 'unitario') ofertasLocais.sort((a, b) => (a.unitario == null) - (b.unitario == null) || String(a.un).localeCompare(String(b.un)) || (a.unitario || 0) - (b.unitario || 0));
      else if (ordenacao === 'preco') ofertasLocais.sort((a, b) => a.preco - b.preco);
      if (!pe && !ofertasLocais.length) return null;
      return { lista, ofertasLocais, ...(filtros.produto ? { produto: filtros.produto, achado: lista.length > 0 || ofertasLocais.length > 0 } : {}), ...(releitura ? { releitura } : {}),
        escopoReleitura: atualizar ? 'apps da Amazon, do Mercado Livre e da Shopee, até três produtos. As ofertas dos mercados são as da última leitura dos apps deles, sem ler de novo agora' : null,
        nota: 'lista = preços dos itens da Casa; ofertasLocais = ofertas lidas nos apps dos mercados. "antigo" = lido há mais de 3 dias' };
    },
    // Gmail direto, só leitura, recebidos E enviados ("já foi o e-mail da Unifamma?"). Antes chamava
    // email.comando('emails'), que o módulo de escrever e-mail não responde: a fonte vinha sempre vazia.
    // R27: período, remetente, destinatário, assunto e tipo viram a busca do Gmail; o retorno é paginável
    // e, sem conector, a falha diz o motivo e quando foi a última consulta que funcionou.
    emails: async ({ periodo = null, filtros = {}, pagina = null, sinal } = {}) => {
      const reg = (estado.balcaoEmails = estado.balcaoEmails || {});
      const ultima = () => (reg.ultimaConsulta ? `; última consulta que funcionou: ${H.legivel(reg.ultimaConsulta)}` : '; nenhuma consulta funcionou ainda');
      const g = google();
      if (!g || typeof g.configurado !== 'function' || !g.configurado()) { const e = new Error('o Google não está ligado (sem acesso ao Gmail)' + ultima()); e.naoConfigurada = true; throw e; }
      const consulta = consultaGmail({ periodo, filtros });
      let lista;
      try { lista = await g.emails(consulta, 10, { ...(pagina ? { pagina } : {}), ...(sinal ? { sinal } : {}) }); }
      catch (e) { sinal?.throwIfAborted(); reg.ultimoErro = { em: agora(), motivo: String(e.message || e).slice(0, 160) }; throw new Error('o Gmail não respondeu: ' + reg.ultimoErro.motivo + ultima()); }
      sinal?.throwIfAborted();
      reg.ultimaConsulta = agora(); delete reg.ultimoErro;
      const itens = (lista || []).map((m) => ({ id: m.id, enviado: !!m.enviado, de: m.de, para: m.para, assunto: m.assunto, data: m.data,
        trecho: String(m.texto || '').replace(/\s+/g, ' ').trim().slice(0, 700), anexos: (m.pdfs || []).map((x) => x.nome) }));
      return { consulta, filtros, periodo: periodo ? periodo.rotulo : 'últimos 14 dias', itens, quantidade: itens.length,
        maisPaginas: !!(lista && lista.proximaPagina), ...(lista && lista.proximaPagina ? { proximaPagina: lista.proximaPagina } : {}), lidoEm: H.legivel(agora()) };
    },
    // R30: pedido encadeado "veja o que falta, quanto custaria e qual mercado compensa" — etapas
    // dependentes, cada uma com o próprio estado: 1) o que falta (estoque), 2) quanto custa (Amazon +
    // folhetos), 3) cesta por mercado (cobertura e total), 4) comparação com o que sobra no mês.
    // Etapa sem dado diz o motivo e as seguintes seguem com o que houver. Nada é comprado.
    cesta: async () => {
      const etapas = [];
      const est = estoqueAtual();
      const U = require('./util');
      // R32: o MESMO "a caminho" e a MESMA previsão de consumo que a aba Casa usa (nada duplicado aqui)
      let aCaminho = [];
      try { const c = compras(); aCaminho = c && typeof c.itensACaminho === 'function' ? c.itensACaminho() : []; } catch (e) { log('! balcão: cesta/a caminho: ' + e.message); }
      const caminho = new Map(aCaminho.map((i) => [U.chaveProduto(i.nome), i]));
      let previsao = [];
      try { previsao = require('./consumo-previsao').prever(est, { agora: agora(), aCaminhoPorNome: caminho }); }
      catch (e) { log('! balcão: previsão da cesta: ' + e.message); }
      const prev = new Map(previsao.map((x) => [U.chaveProduto(x.nome), x]));
      const PESO = { acabou: 0, acabando: 1, pouco: 2 };
      const baixos = (est || []).filter((i) => i.estado in PESO);
      const chegando = [], faltando = [];
      for (const i of baixos) {
        const k = U.chaveProduto(i.nome), px = prev.get(k), c = caminho.get(k);
        const emTransito = px?.cobertura || 0;
        const qtd = px?.comprar ?? Math.max(1, (i.minimo || 1) - (i.qtd || 0));
        if (c) chegando.push({ nome: i.nome, estado: i.estado, qtd: c.qtd, cobertura: emTransito, prazoIncerto: !!px?.prazoIncerto, de: c.de, suficiente: qtd === 0 });
        if (qtd > 0 || !c) faltando.push({ ...i, comprar: Math.max(1, qtd) });
      }
      const cobertos = chegando.filter((i) => i.suficiente);
      faltando
        .sort((a, b) => Number(!!b.essencial) - Number(!!a.essencial) || PESO[a.estado] - PESO[b.estado] || String((prev.get(U.chaveProduto(a.nome)) || {}).reposicaoEm || '9').localeCompare(String((prev.get(U.chaveProduto(b.nome)) || {}).reposicaoEm || '9')));
      const resumo = faltando.length ? faltando.length + ' item(ns), do mais urgente: ' + faltando.map((i) => i.nome).join(', ') : est.length ? 'nada para comprar' : 'estoque vazio ou não lido';
      etapas.push({ etapa: 'o que falta', status: est.length ? 'ok' : 'sem_dados', resultado: resumo + (cobertos.length ? '; a caminho (não comprar de novo): ' + cobertos.map((i) => i.nome).join(', ') : '') });
      if (!faltando.length) return { etapas, itens: [], chegando, mercados: [], nota: 'sem itens para comprar agora' };
      const pe = precosEstoque();
      const amazon = new Map((pe ? pe.painel() : []).map((i) => [require('./util').chaveProduto(i.nome), i]));
      let ofertas = [];
      try { ofertas = require('./ofertas').ofertasParaCasa(estado, est, agora()).ofertas.filter((o) => o.itens && o.itens.length); }
      catch (e) { log('! balcão: cesta/ofertas: ' + e.message); }
      // variante exclusiva (solúvel, cápsula, grãos…) na oferta e não no item: produto diferente, não entra
      const VARIANTE = /\b(?:soluvel|capsulas?|graos?|descafeinado|instantaneo|refil|diet|zero|light|integral|desnatado)\b/g;
      const variantes = (n) => new Set((U.chaveProduto(n).match(VARIANTE) || []));
      const mesmaVariante = (oferta, item) => { const vo = variantes(oferta), vi = variantes(item); return [...vo].every((v) => vi.has(v)) && [...vi].every((v) => vo.has(v)); };
      const itens = faltando.map((i, ordem) => {
        const k = U.chaveProduto(i.nome), a = amazon.get(k), px = prev.get(k);
        const medida = (nome) => {
          const m = String(nome).match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i);
          return m && require('./unidades').paraCanonico(Number(m[1].replace(',', '.')), m[2]);
        };
        const alvo = medida(i.nome);
        const cotar = (o) => {
          if (!Number.isFinite(o.preco) || o.preco <= 0) return null;
          const pacote = medida(o.produto);
          if (alvo && pacote && (alvo.un !== pacote.un || !pacote.qtd)) return null;
          const qtd = alvo && pacote ? Math.ceil(i.comprar * alvo.qtd / pacote.qtd) : i.comprar;
          return { ...o, qtd, subtotal: (cent(o.preco) * qtd + cent(o.frete)) / 100 };
        };
        const locais = ofertas.filter((o) => o.itens.includes(i.nome) && mesmaVariante(o.produto, i.nome))
          .map((o) => cotar({ loja: o.loja, produto: o.produto, preco: o.preco, frete: 0, unitario: o.unitario, un: o.un, validade: o.validade }))
          .filter(Boolean).sort((x, y) => x.subtotal - y.subtotal);
        const online = a && !a.kit && (!a.titulo || mesmaVariante(a.titulo, i.nome)) ? cotar({ loja: 'Amazon', produto: a.titulo || i.nome, preco: a.preco, frete: a.frete ?? null, lidoEm: a.quando ? H.legivel(a.quando) : null }) : null;
        const melhor = [locais[0], online].filter(Boolean).sort((x, y) => x.subtotal - y.subtotal)[0] || null;
        return { nome: i.nome, estado: i.estado, quantidade: i.comprar, prioridade: ordem + 1, essencial: !!i.essencial, reposicaoEm: px?.reposicaoEm, amazon: online, ofertasLocais: locais, melhor };
      });
      const comPreco = itens.filter((i) => i.melhor);
      const grupos = comPreco.map((i) => ({ candidatas: [...i.ofertasLocais, i.amazon].filter(Boolean)
        .map((o) => ({ oferta: o, custo: cent(o.preco) * o.qtd, frete: o.frete == null ? null : cent(o.frete) })) }));
      const { estados, limitado } = require('./cesta-comparador').combinar(grupos);
      const plano = estados[0];
      plano.escolhas.forEach((c, i) => { comPreco[i].melhor = c.oferta; });
      etapas.push({ etapa: 'quanto custa', status: comPreco.length ? (comPreco.length === itens.length ? 'ok' : 'parcial') : 'sem_dados', resultado: `${comPreco.length} de ${itens.length} com preço${comPreco.length < itens.length ? '; sem preço: ' + itens.filter((i) => !i.melhor).map((i) => i.nome).join(', ') : ''}` });
      const porLoja = new Map();
      for (const i of itens) for (const o of i.ofertasLocais) { const l = porLoja.get(o.loja) || { loja: o.loja, itens: [], total: 0 }; if (!l.itens.some((x) => x.nome === i.nome)) { l.itens.push({ nome: i.nome, preco: o.preco, qtd: o.qtd, subtotal: o.subtotal }); l.total = Math.round((l.total + o.subtotal) * 100) / 100; } porLoja.set(o.loja, l); }
      const mercados = [...porLoja.values()].map((l) => ({ ...l, cobre: `${l.itens.length} de ${itens.length}`, faltam: itens.filter((i) => !l.itens.some((x) => x.nome === i.nome)).map((i) => i.nome) }))
        .sort((a, b) => b.itens.length - a.itens.length || a.total - b.total);
      const melhorTotal = comPreco.length ? plano.total / 100 : null;
      const parcial = comPreco.length < itens.length || comPreco.some((i) => i.melhor.frete == null);
      const custo = melhorTotal == null ? 'sem cotação' : (parcial ? 'subtotal parcial (faltam preços ou frete)' : 'total estimado') + ' R$ ' + melhorTotal.toFixed(2);
      etapas.push({ etapa: 'qual mercado compensa', status: !comPreco.length ? 'sem_dados' : parcial ? 'parcial' : 'ok', resultado: (mercados.length ? mercados[0].loja + ' cobre ' + mercados[0].cobre + '; ' : '') + custo });
      const fin = situacao();
      const livreM = fin.metricas && fin.metricas.saldo_livre;
      const temSaldo = livreM?.status === 'ok';
      etapas.push({ etapa: 'cabe no mês', status: !temSaldo || melhorTotal == null ? 'sem_dados' : parcial ? 'parcial' : 'ok',
        resultado: temSaldo ? 'saldo livre R$ ' + livreM.valor.toFixed(2) + '; ' + custo + (parcial ? ', sem confirmar se cabe' : melhorTotal <= livreM.valor ? ', cabe' : ', excede o saldo') : 'saldo livre indisponível: ' + (livreM?.motivo || 'sem dados') });
      return { etapas, itens, chegando, mercados, parcial, limitado, fretePorLoja: Object.fromEntries([...plano.lojas].map(([l,f]) => [l, plano.escolhas.some((c) => c.oferta.loja === l && c.frete == null) ? null : f / 100])), totalMaisBarato: melhorTotal, nota: 'preço de folheto vale na validade dele; Amazon é preço lido, sem frete garantido. Nada foi comprado.' };
    },
    /** R30: "até o próximo pagamento" → até a véspera da próxima entrada de salário/pagamento prevista. */
    resolverPeriodo: (periodo) => {
      if (!periodo || periodo.ateEvento !== 'pagamento') return periodo;
      const c = contas(), hoje = H.dia(agora());
      let data = null;
      try {
        for (let m = H.mes(agora()), i = 0; i < 3 && !data; i += 1, m = H.somarMeses(m, 1)) {
          const p = c && c.doPainel ? c.doPainel(new Date(H.inicioDoDia(`${m}-15`))) : null;
          const x = ((p && p.aReceber) || []).filter((r) => r.data > hoje && /sal[aá]rio|pagamento|pro.?labore|holerite/i.test(r.nome || '')).sort((a, b) => (a.data < b.data ? -1 : 1))[0];
          if (x) data = x.data;
        }
      } catch { data = null; }
      return data ? { ...periodo, ate: H.somarDias(data, -1), rotulo: `até o próximo pagamento (${H.diaBR(data)})` }
        : { ...periodo, ate: H.somarDias(hoje, 30), rotulo: 'próximos 30 dias (não achei o próximo pagamento previsto)' };
    },
    acompanhamentos: async () => { const p = proatividade(); return p ? p.listar() : null; },
    // pendências de todos os módulos numa lista única, já priorizada por consequência
    pendencias: async ({ periodo = null } = {}) => {
      const P = require('./prioridades');
      const c = compras();
      let lojas = [];
      try { lojas = c && c.resumoPosCompra ? (c.resumoPosCompra().entregas || []).map((e) => ({ nome: `pedido ${e.pedido} (${e.loja})`, previsao: e.prazo, entregue: e.envio === 'delivered' })) : []; } catch { /* sem lojas */ }
      const p = proatividade();
      const fin = situacao();
      const itens = P.coletar({
        financas: fin,
        cruzamentos: cruzamentosAgora(fin),
        agenda: (estado.compromissos && estado.compromissos.itens) || [],
        estoque: estoqueAtual(),
        encomendas: [...((estado.extras && estado.extras.encomendas) || []), ...lojas],
        acompanhamentos: p && p.listar ? p.listar() : [],
      }, agora());
      const grupos = P.agrupar(P.classificar(itens, agora()));
      if (!periodo) return grupos;
      // período pedido ("o que tenho para resolver amanhã?"): itens com prazo fora da janela saem; sem prazo ficam
      return grupos.map((g) => ({ ...g, itens: g.itens.filter((i) => !i.prazo || (i.prazo >= periodo.de && i.prazo <= periodo.ate) || g.faixa === 'emergencia') })).filter((g) => g.itens.length);
    },
  };
}

module.exports = { criarFontes, gastosDoPeriodo, consultaGmail, totaisContas };
