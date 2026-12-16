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

/** Gastos lançados num período, por categoria, comparados com o período anterior de mesmo tamanho. */
function gastosDoPeriodo(gastos, periodo, agora = Date.now()) {
  const p = periodo || { de: H.mes(agora) + '-01', ate: H.dia(agora), rotulo: 'este mês' };
  const dias = H.diasEntre(p.de, p.ate) + 1;
  const ant = { de: H.somarDias(p.de, -dias), ate: H.somarDias(p.de, -1) };
  const no = (g, q) => g && typeof g.dia === 'string' && g.dia >= q.de && g.dia <= q.ate;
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

function criarFontes({ estado, contas = () => null, extras = () => null, compras = () => null, email = () => null, google = () => null, proatividade = () => null, precosEstoque = () => null, lerBanco = null, log = () => {}, agora = Date.now } = {}) {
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
    financas: async ({ periodo = null, atualizar = false } = {}) => {
      let releitura = null;
      if (atualizar && typeof lerBanco === 'function') {
        const antes = estado.banco && estado.banco.saldos && estado.banco.saldos.em;
        try { await comPrazo(lerBanco(), 45000, 'o banco não respondeu em 45 s'); releitura = estado.banco && estado.banco.saldos && estado.banco.saldos.em !== antes ? 'saldo relido agora' : 'releitura pedida; o banco não trouxe saldo novo (leitor do banco desligado, fora da janela das 8h às 22h ou sem mudança)'; }
        catch (e) { releitura = 'não consegui reler o banco agora: ' + e.message; log('! balcão: releitura do banco: ' + e.message); }
      }
      const s = situacao();
      return { ...s, ...(releitura ? { releitura } : {}), ...(periodoFuturo(periodo) ? { foco: `o dono perguntou sobre ${periodo.rotulo}: use previsoes.proximoMes (projeção), não o saldo de hoje` } : {}) };
    },
    gastos: async ({ periodo = null } = {}) => {
      const g = (estado.extras && estado.extras.gastos) || null;
      return g ? gastosDoPeriodo(g, periodo, agora()) : null;
    },
    contas: async ({ periodo = null } = {}) => {
      const c = contas();
      if (!c || !c.doPainel) return null;
      const doMes = (d) => c.doPainel(new Date(H.inicioDoDia(d) + 12 * 3600000));
      const p = periodo ? doMes(periodo.de) : c.doPainel(new Date(agora()));
      if (!p || !periodo || periodo.tipo === 'mes') return p;
      // período que atravessa a virada do mês ("próximos 15 dias" no dia 20) lê os meses seguintes
      // também: antes os vencimentos do mês seguinte sumiam sem aviso
      let aPagar = [...(p.aPagar || [])], aReceber = [...(p.aReceber || [])];
      const meses = [];
      for (let m = H.somarMeses(periodo.de.slice(0, 7), 1); m <= periodo.ate.slice(0, 7) && meses.length < 3; m = H.somarMeses(m, 1)) meses.push(m);
      for (const m of meses) {
        try { const q = doMes(`${m}-01`); if (q) { aPagar = aPagar.concat(q.aPagar || []); aReceber = aReceber.concat(q.aReceber || []); } }
        catch (e) { log('! balcão: contas de ' + m + ': ' + e.message); }
      }
      const dentro = (x) => x && typeof x.data === 'string' && x.data >= periodo.de && x.data <= periodo.ate;
      return { ...p, aPagar: aPagar.filter(dentro), aReceber: aReceber.filter(dentro), filtro: `vencimentos de ${periodo.rotulo} (${periodo.de} a ${periodo.ate})${meses.length ? '; inclui ' + meses.join(', ') : ''}` };
    },
    agenda: async ({ periodo = null } = {}) => {
      const itens = estado.compromissos && estado.compromissos.itens;
      if (!Array.isArray(itens)) return null;
      const hoje = H.dia(agora());
      const janela = periodo || { de: hoje, ate: H.somarDias(hoje, 30) };
      return itens.filter((i) => i && (i.quando || i.data || i.em) && H.noPeriodo(i.quando || i.data || i.em, janela))
        .map((i) => ({ ...i, diaSP: H.dia(i.quando || i.data || i.em), horaSP: H.legivel(i.quando || i.data || i.em) }))
        .sort((a, b) => (a.diaSP < b.diaSP ? -1 : 1));
    },
    estoque: async () => require('./sintese-avisos').resumoEstoque(estoqueAtual()),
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
    precos: async () => {
      const pe = precosEstoque();
      const lista = pe ? pe.painel().map((i) => ({ nome: i.nome, preco: i.preco, situacao: i.situacao, lidoEm: i.quando ? H.legivel(i.quando) : null })) : [];
      let ofertasLocais = [];
      try { ofertasLocais = require('./ofertas').ofertasParaCasa(estado, estoqueAtual(), agora()).ofertas.map((o) => ({ loja: o.loja, produto: o.produto, preco: o.preco, unitario: o.unitario, un: o.un, validade: o.validade || null, paraEstoque: o.itens })); }
      catch (e) { log('! balcão: ofertas locais: ' + e.message); }
      if (!pe && !ofertasLocais.length) return null;
      return { lista, ofertasLocais };
    },
    // Gmail direto, só leitura, recebidos E enviados ("já foi o e-mail da Unifamma?"). Antes chamava
    // email.comando('emails'), que o módulo de escrever e-mail não responde: a fonte vinha sempre vazia.
    emails: async ({ periodo = null } = {}) => {
      const g = google();
      if (!g || typeof g.configurado !== 'function' || !g.configurado()) throw new Error('o Google não está ligado (sem acesso ao Gmail)');
      const q = periodo ? `after:${periodo.de.replace(/-/g, '/')} before:${H.somarDias(periodo.ate, 1).replace(/-/g, '/')}` : 'newer_than:14d';
      const lista = await g.emails(q + ' -in:spam -in:trash', 10);
      return (lista || []).map((m) => ({ id: m.id, enviado: !!m.enviado, de: m.de, para: m.para, assunto: m.assunto, data: m.data,
        trecho: String(m.texto || '').replace(/\s+/g, ' ').trim().slice(0, 700), anexos: (m.pdfs || []).map((x) => x.nome) }));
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

module.exports = { criarFontes, gastosDoPeriodo };
