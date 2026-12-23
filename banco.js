// Saídas da conta/cartão (Pluggy) sem nota, foto ou explicação viram UM pedido de explicação; entradas só avisam.
// Nunca move dinheiro. Só lê. Enquanto a Pluggy não estiver ligada, não faz nada.
const { brl } = require('./formato-moeda');
const dia = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const { identificada, classificar, saquesDoCartao, saqueRecarga, recargaEmDuvida } = require('./fluxo');

const janelaDeLeitura = (d = new Date()) => d.getHours() >= 8 && d.getHours() < 22;

function criarBanco({ estado, salvarEstado, financas, extras, contas = null, nomesProprios = [], identifica = null, enviar, perguntar = async () => false, log = () => {} }) {
  const B = (estado.banco = estado.banco || {});
  B.vistos = B.vistos || {}; B.pend = B.pend || []; B.seq = B.seq || 0; B.entradas = B.entradas || []; B.estornos = B.estornos || [];
  B.vinculos = B.vinculos || []; B.vseq = B.vseq || 0; B.canceladas = B.canceladas || [];
  const dias = (a, b) => Math.abs((new Date(a) - new Date(b)) / 86400000);
  const gastos = () => (estado.extras && estado.extras.gastos) || [];
  const idDe = (t) => String((t && t.id) || '').slice(0, 40);
  const semAcento = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const chaveLoja = (x) => semAcento(x).replace(/[^a-z0-9]/g, '');
  const mesmaLoja = (a, b) => { const x = chaveLoja(a), y = chaveLoja(b); return x.length >= 3 && y.length >= 3 && (x.startsWith(y) || y.startsWith(x)); };
  /** Nome do comerciante sem o ruído do banco ("Compra no débito|POSTO X", "LOJA   CIDADE  BR - A vista - Visa"). */
  const limpar = (d) => String(d || '').split('|').pop().split(/\s{2,}/)[0].replace(/\s+-\s+(compra|a vista|parcelado).*$/i, '').trim().slice(0, 50);

  /**
   * Junta os gastos que representam UMA compra: pela nota (documento) ou pela transação do banco.
   * É o que permite ligar as duas pontas sem depender só de valor e data.
   */
  function grupos({ notas = false } = {}) {
    const m = new Map();
    for (const g of gastos()) {
      const loja = String(g.loja || g.estab || (g.nota ? String(g.desc || '').replace(/^nota\s+/i, '') : g.desc || '')).trim();
      const doc = g.documento ? 'doc:' + g.documento : g.nota ? 'nota:' + chaveLoja(loja) + '|' + (g.dia || '') : null;
      if (notas && !doc) continue;
      const k = doc || (g.pluggyId ? 'tr:' + g.pluggyId : g.banco ? 'g:' + g.id : null);
      if (!k) continue;
      const x = m.get(k) || { chave: doc, loja, dia: String(g.dia || ''), total: 0, gastos: [], ligado: false };
      x.total = Math.round((x.total + (Number(g.valor) || 0)) * 100) / 100;
      x.gastos.push(g); if (g.pluggyId) x.ligado = true;
      if (!x.loja) x.loja = loja;
      m.set(k, x);
    }
    return [...m.values()];
  }

  /** Nota já lançada que ainda não tem transação do banco: loja parecida, dia próximo e total igual. */
  function documentoDaTransacao(t, valor, data) {
    const loja = limpar(t.description); if (chaveLoja(loja).length < 3) return null;
    const candidatos = grupos({ notas: true })
      .filter((d) => !d.ligado && Math.abs(d.total - valor) < 0.015 && dias(d.dia, data) <= 1 && mesmaLoja(d.loja, loja));
    return candidatos.length === 1 ? candidatos[0] : null;
  }

  /** Liga a transação à nota: os gastos da nota passam a ter a identidade do banco (e somem juntos num estorno). */
  function vincularDocumento(d, t) {
    const id = idDe(t);
    for (const g of d.gastos) { g.pluggyId = id; g.banco = true; g.confirmado = true; if (!g.documento && d.chave) g.documento = d.chave; }
    d.ligado = true;
    salvarEstado();
    log(`banco: nota ${d.chave || d.loja} ligada à transação ${id}`);
  }

  /** Comprovante só explica quando o destinatário aparece na transação: valor e data sozinhos não bastam. */
  function comprovanteCoerente(c, t) {
    const para = chaveLoja(c && c.para); if (para.length < 3) return false;
    const pd = t.paymentData || {};
    const quem = chaveLoja([t.description, (pd.receiver || {}).name, (pd.payer || {}).name].join(' '));
    return quem.includes(para) || para.includes(quem);
  }

  /** Já existe este lançamento (mesma transação), uma nota desta compra ou um comprovante do mesmo destinatário? */
  function explicada(t, valor, data) {
    if (gastos().some((g) => g.pluggyId && g.pluggyId === idDe(t))) return true; // esta transação já virou gasto
    const d = documentoDaTransacao(t, valor, data);
    if (d) { vincularDocumento(d, t); return true; }
    const comp = (() => { try { return financas.comprovantes(); } catch { return []; } })();
    return comp.some((c) => c && Math.abs(Number(c.valor) - valor) < 0.015 && dias(c.data || c.dia || data, data) <= 2 && comprovanteCoerente(c, t));
  }

  /** Recebe transações da Pluggy: [{id, amount, type, date, description}]. Devolve texto a enviar (ou ''). */
  /** Pagar a fatura do cartão não é gasto novo: as compras já entraram uma a uma. */
  const ehPagamentoFatura = (t) => /(pagamento|pgto\.?|pagto\.?) (de |da )?fatura|fatura de cartao.*pagamento|pagamento.*fatura de cartao|total da fatura anterior/.test(semAcento(t.description));
  const ehMeu = (t) => nomesProprios.some((n) => semAcento(t.description).includes(semAcento(n))); // Pix entre as minhas contas
  const ehCompra = (t) => t.contaTipo === 'CREDIT' || /compra/i.test(String(t.description || ''));

  /** Crédito no cartão nunca é dinheiro que entrou: é compra cancelada/devolvida ou o pagamento da fatura. Na conta, só se o banco disser que é estorno. */
  const ehEstorno = (t) => t.contaTipo === 'CREDIT' || /estorn|cancelad|cancelament|devoluc|chargeback|refund/.test(semAcento(t.description));
  /** Tira dos gastos tudo o que forma essa compra (as categorias da nota também) e guarda o que saiu. */
  function removerGrupo(x, estorno = {}) {
    const gs = gastos();
    for (const g of x.gastos) { const i = gs.indexOf(g); if (i >= 0) gs.splice(i, 1); }
    if (!x.gastos.length) return null;
    B.estornados = [...(B.estornados || []), ...x.gastos].slice(-50);
    B.canceladas = [...(B.canceladas || []), { valor: x.total, loja: x.loja, dia: x.dia, em: Date.now(), idEstorno: estorno.id, diaEstorno: estorno.data, descricaoEstorno: estorno.descricao }].slice(-100);
    salvarEstado();
    return x.gastos;
  }
  /** Tira dos gastos a compra que o banco mostra cancelada (mesma loja, valor e perto da data). Devolve o que saiu ou null. */
  function tirarCancelada(estorno) {
    const { valor, loja, data } = estorno;
    const candidatos = grupos().filter((d) => Math.abs(d.total - valor) < 0.015 && mesmaLoja(d.loja, loja) && dias(d.dia, data) <= 60);
    return candidatos.length === 1 ? removerGrupo(candidatos[0], estorno) : null;
  }
  /** Cancelamentos anunciados como "Entrou" antes desta correção: só os que batem com uma compra lançada (mesma loja e valor). */
  function corrigirAntigas() {
    const certas = B.entradas.filter((e) => !tirarCancelada({ valor: e.valor, loja: limpar(e.desc), data: e.data }));
    const pend = B.pend.filter((p) => !ehPagamentoFatura({ description: p.desc })); if (pend.length !== B.pend.length) { B.pend = pend; salvarEstado(); }
    if (certas.length !== B.entradas.length) { log(`banco: ${B.entradas.length - certas.length} compra(s) cancelada(s) tirada(s) dos gastos`); B.entradas = certas; salvarEstado(); }
  }

  // ---- o que o banco conta sobre uma compra: quando, onde, como foi paga e o que veio logo antes ou depois
  const p2 = (n) => String(n).padStart(2, '0');
  /** Hora certa da compra, ou null. Na conta vem em UTC. No cartão só a pendente presta, e já vem na hora daqui; depois de lançada, a hora é inventada. */
  function quandoFoi(t) {
    const s = String(t.date || ''); if (!/T\d\d:\d\d/.test(s) || /T0[03]:00:00/.test(s)) return null;
    if (t.contaTipo !== 'CREDIT') return new Date(s);
    return t.status === 'PENDING' ? new Date(s.slice(0, 19)) : null;
  }
  /** Dia daqui: 21h30 de sábado na conta chega como domingo 00h30. */
  const diaDe = (t) => { const q = t.contaTipo === 'CREDIT' ? null : quandoFoi(t); return q ? `${q.getFullYear()}-${p2(q.getMonth() + 1)}-${p2(q.getDate())}` : String(t.date || '').slice(0, 10); };
  const RAMO_VAGO = { 5499: 'comida ou conveniência', 5999: 'loja', 7299: 'serviços', 6051: 'carteira digital', 8999: 'serviços profissionais', 7399: 'serviços' };
  function detalhe(t, todos) {
    const q = quandoFoi(t), d = diaDe(t), semana = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][new Date(d + 'T12:00:00').getDay()];
    const partes = [`${semana} ${d.slice(8, 10)}/${d.slice(5, 7)}${q ? ` às ${p2(q.getHours())}:${p2(q.getMinutes())}` : ''}`];
    const cidade = t.contaTipo === 'CREDIT' ? (String(t.description || '').match(/\s{2,}([A-Za-zÀ-ú .'-]{4,}?)\s+BR\b/) || [])[1] : '';
    if (cidade) partes.push('em ' + cidade.trim().toLowerCase().replace(/(^|\s)\p{L}/gu, (x) => x.toUpperCase()).replace(/ (D[aeo]s?) /g, (x) => x.toLowerCase()));
    partes.push(t.contaTipo === 'CREDIT' ? 'cartão de crédito' : /nu pag|nubank/i.test(t.conta || '') ? 'débito Nubank' : /compra/i.test(t.description || '') ? 'débito' : 'saiu da conta');
    const ramo = RAMO_VAGO[(t.creditCardMetadata || {}).payeeMCC]; if (ramo) partes.push('a maquininha diz: ' + ramo);
    if (q) { // a compra vizinha costuma lembrar onde você estava
      const perto = todos.filter((y) => y !== t && y.id !== t.id && ehCompra(y) && !ehEstorno({ ...y, contaTipo: '' }) && (y.type === 'DEBIT' || Number(y.amount) < 0)).map((y) => ({ y, dif: quandoFoi(y) ? (quandoFoi(y) - q) / 60000 : Infinity })).filter((v) => Math.abs(v.dif) <= 180).sort((a, b) => Math.abs(a.dif) - Math.abs(b.dif)).slice(0, 2);
      const tempo = (m) => (m < 60 ? Math.max(1, Math.round(m)) + ' min' : `${Math.floor(m / 60)}h${p2(Math.round(m % 60) % 60)}`);
      for (const v of perto) partes.push(`${tempo(Math.abs(v.dif))} ${v.dif < 0 ? 'depois' : 'antes'} de ${limpar(v.y.description).slice(0, 24)}`);
    }
    return partes.join(', ');
  }
  /** Acerta o que já foi lançado: dia errado pelo fuso, compra estornada que ainda contava e os detalhes do que está sem tipo. */
  function acertar(todos) {
    const gs = (estado.extras && estado.extras.gastos) || [], porId = new Map(todos.map((t) => [String(t.id).slice(0, 40), t])); let mudou = false;
    for (const g of gs) {
      const t = g.banco && g.pluggyId && porId.get(g.pluggyId); if (!t) continue;
      const d = diaDe(t); if (d !== g.dia && g.dia === String(t.date).slice(0, 10)) { g.dia = d; mudou = true; }
      if (g.cat === 'outros') { const x = detalhe(t, todos); if (x !== g.detalhe) { g.detalhe = x; mudou = true; } }
    }
    for (const p of B.pend) { const t = todos.find((y) => y.id === p.id), x = t && detalhe(t, todos); if (x && x !== p.detalhe) { p.detalhe = x; mudou = true; } }
    // "Estorno - Compra no débito" vem sem o nome da loja: vale a compra de mesmo valor logo antes dele
    const usadas = new Set();
    for (const e of todos.filter((t) => t.contaTipo !== 'CREDIT' && t.type === 'CREDIT' && ehEstorno(t) && /compra/i.test(t.description || ''))) {
      const c = todos.filter((t) => t.type === 'DEBIT' && t.contaTipo !== 'CREDIT' && /compra/i.test(t.description || '') && !usadas.has(t.id) && Math.abs(Math.abs(t.amount) - Math.abs(e.amount)) < 0.015 && new Date(t.date) <= new Date(e.date) && dias(t.date, e.date) <= 15).sort((a, b) => new Date(b.date) - new Date(a.date))[0];
      if (!c) continue;
      usadas.add(c.id);
      const id = String(c.id).slice(0, 40), removidos = gs.filter((g) => g.pluggyId === id);
      if (!removidos.length) continue;
      removerGrupo({
        total: Math.round(removidos.reduce((s, g) => s + (Number(g.valor) || 0), 0) * 100) / 100,
        loja: removidos.map((g) => g.estab || g.desc).find(Boolean) || '',
        dia: removidos.map((g) => g.dia).sort()[0] || '',
        gastos: removidos,
      }, { id: idDe(e), data: diaDe(e), descricao: String(e.description || '').slice(0, 120) });
      mudou = true;
      log(`banco: compra estornada saiu dos gastos (${limpar(c.description)}${removidos.length > 1 ? `, ${removidos.length} lançamentos` : ''})`);
    }
    if (mudou) salvarEstado();
  }

  let semCategoriaUltimas = [];
  const CATS_TOQUE = ['Mercado', 'Combustível', 'Comida fora', 'Lazer', 'Estudo/Trabalho', 'Saúde', 'Casa', 'Carro', 'Gatos', 'Construção', 'Roupas', 'Lojas']; // 12 é o máximo da enquete; "Outros" é não responder
  const quemFoi = (x) => [x.empresa && semAcento(x.empresa) !== semAcento(x.estab || x.desc) ? x.empresa : '', x.ramo].filter(Boolean).join(', ').slice(0, 110) + (x.detalhe ? `. ${x.detalhe.charAt(0).toUpperCase() + x.detalhe.slice(1)}` : '');
  function processar(trs, { primeira = false } = {}) {
    const novasSaidas = [], entradas = [], compras = [], pagas = contas && contas.conciliar && !primeira ? contas.conciliar(trs) : [];
    const nomes = financas && financas.nomes ? financas.nomes() : {};
    const classe = new Map(classificar(trs, { meus: nomesProprios, nossos: nomes.nossos || [] }).map((x) => [x.t.id, x.classe]));
    const saques = saquesDoCartao(trs);
    for (const t of trs) {
      if (!t.id || B.vistos[t.id]) continue;
      B.vistos[t.id] = Date.now();
      const v = Math.abs(Number(t.amount) || 0); if (!v) continue;
      if (saqueRecarga({ t, v, em: new Date(t.date).getTime() }, saques)) continue; // saque do próprio cartão: não é ganho
      if (['entre', 'aplicacao', 'minha', 'fatura'].includes(classe.get(t.id))) continue; // só mudou de lugar: não é gasto nem ganho
      if (contas && contas.jaConciliada && contas.jaConciliada(t.id)) continue;
      const saida = t.type === 'DEBIT' || (t.type !== 'CREDIT' && Number(t.amount) < 0);
      const data = diaDe(t) || dia();
      if (!saida && ehEstorno(t)) { // não avisa: só tira a compra dos gastos, ou guarda para quando ela aparecer
        if (ehPagamentoFatura(t) || /^(pagamento|pgto|pagto)/.test(semAcento(t.description))) continue;
        const e = { id: idDe(t), valor: v, loja: limpar(t.description), data, descricao: String(t.description || '').slice(0, 120) };
        const k = compras.findIndex((c) => Math.abs(c.gasto.valor - v) < 0.015 && mesmaLoja(c.gasto.estab || c.gasto.desc, e.loja));
        if (tirarCancelada(e)) { if (k >= 0) compras.splice(k, 1); } else B.estornos = [...B.estornos, e].slice(-50);
        continue;
      }
      if (!saida) { if (!primeira && v >= 1 && !ehMeu(t)) entradas.push({ valor: v, desc: require('./folha').nomeDoDeposito(require('./folha').atual(), { valor: v, data }) || String(t.description || '').slice(0, 40), data }); continue; }
      if (ehPagamentoFatura(t) || ehMeu(t)) continue; // pagamento de fatura e Pix entre contas minhas: nada a explicar
      { // saída reconhecida de uma conta de casa em aberto (destinatário ou referência): marca como paga
        const c = contas && (!primeira || data.startsWith(dia().slice(0, 7))) ? contas.casar(v, data, t) : null;
        if (c) { pagas.push(c); continue; }
      }
      const info = identifica ? identifica.deTransacao(t) : null;
      // Pix ou boleto para empresa de ramo conhecido (CNPJ) entra como compra; conta de casa e pessoa seguem o caminho normal
      if ((ehCompra(t) || /^(Combustível|Mercado|Saúde)$/.test(identificada(t)) || (!identificada(t) && info && info.empresa && info.cat && info.cat !== 'casa e contas')) && extras && extras.lancarCompraBanco) {
        if (primeira && !data.startsWith(dia().slice(0, 7))) continue; // na 1ª vez só lança o mês corrente
        const j = B.estornos.findIndex((e) => Math.abs(e.valor - v) < 0.015 && mesmaLoja(e.loja, limpar(t.description)) && dias(e.data, data) <= 60);
        if (j >= 0) { // já veio cancelada: a compra que a nota lançou também sai
          const [estorno] = B.estornos.splice(j, 1);
          if (!tirarCancelada(estorno) && estorno.id) {
            B.canceladas = [...B.canceladas, {
              valor: v, loja: limpar(t.description), dia: data, em: Date.now(), idEstorno: estorno.id, diaEstorno: estorno.data, descricaoEstorno: estorno.descricao,
            }].slice(-100);
          }
          continue;
        }
        if (explicada(t, v, data)) continue;
        compras.push(extras.lancarCompraBanco({ valor: v, estabelecimento: limpar(t.description), dia: data, id: t.id, cartao: t.conta, info }));
        continue;
      }
      if (primeira) continue; // saídas que não são compra: na 1ª vez só marca como vistas, sem avisar
      if (explicada(t, v, data) || identificada(t)) continue; // ele só explica saída que não dá para reconhecer
      novasSaidas.push({ n: ++B.seq, id: t.id, valor: v, desc: String(t.description || '').slice(0, 40), data, ...(info && info.razao ? { empresa: info.razao } : {}), ...(info && info.ramo ? { ramo: info.ramo } : {}) });
    }
    const ids = Object.keys(B.vistos); if (ids.length > 3000) for (const k of ids.slice(0, ids.length - 3000)) delete B.vistos[k];
    B.pend.push(...novasSaidas); B.pend = B.pend.slice(-60);
    B.entradas.push(...entradas.map((e) => ({ ...e }))); B.entradas = B.entradas.slice(-100);
    salvarEstado();
    const partes = [];
    if (pagas.length) partes.push('✅ Marquei como paga' + (pagas.length > 1 ? 's' : '') + ': ' + pagas.slice(0, 4).map((c) => `${c.nome} (${brl(c.valor)})`).join('; ') + (pagas.length > 4 ? ` e mais ${pagas.length - 4}` : '') + '.');
    if (compras.length) {
      const sem = compras.filter((c) => c.semCategoria); semCategoriaUltimas = sem;
      partes.push((primeira ? '🏦 Banco ligado: ' : '💳 ') + `lancei ${compras.length} compra${compras.length === 1 ? '' : 's'} ${primeira ? 'do mês ' : ''}nos gastos.` + (sem.length ? `\nSem categoria (${sem.length}); para ensinar, responda *categoria N mercado*:\n` + sem.slice(0, 3).map((c) => `• ${c.gasto.id}. ${brl(c.gasto.valor)} — ${c.gasto.desc}`).join('\n') + (sem.length > 3 ? `\n…e mais ${sem.length - 3} (mande *gastos*).` : '') : ''));
    }
    if (novasSaidas.length) partes.push(`💬 ${novasSaidas.length === 1 ? 'Saída sem explicação' : `${novasSaidas.length} saídas sem explicação`}:\n` + novasSaidas.slice(0, 5).map((s) => `${s.n}. ${brl(s.valor)} — ${s.desc} (${s.data.split('-').reverse().slice(0, 2).join('/')})`).join('\n') + '\nResponda *explico N mercado* (ou carro, gatos, construção...), ou *explico N ignorar*.');
    if (entradas.length) partes.push(`💰 Entrou: ${entradas.slice(0, 3).map((e) => `${brl(e.valor)} (${e.desc})`).join('; ')}${entradas.length > 3 ? ` e mais ${entradas.length - 3}` : ''}.`);
    return partes.join('\n\n');
  }

  /** Resumo de uma falha de leitura: uma linha curta, sem detalhe técnico comprido. */
  const resumoErro = (e) => String((e && e.message) || e || 'falha na leitura').replace(/\s+/g, ' ').trim().slice(0, 120);
  /**
   * Anota a tentativa de leitura de uma fonte do banco. Se falhou, guarda o motivo; o dado anterior
   * continua com a hora da última leitura válida (não rejuvenesce).
   */
  function anotarLeitura(qual, erro, validaEm) {
    const L = (B.leituras = B.leituras || {}), x = (L[qual] = L[qual] || {});
    x.tentativaEm = Date.now();
    if (erro) x.motivo = resumoErro(erro);
    else { x.motivo = null; if (validaEm) x.validaEm = validaEm; }
  }
  /** Cartões e parceladas para o painel e as contas. Se o banco falhar, fica o que já tinha, com a hora da última leitura. */
  async function lerCartoes() {
    if (financas.cartoes) {
      try {
        const lista = await financas.cartoes();
        if (lista.length || !B.cartoes) B.cartoes = { em: Date.now(), lista };
        anotarLeitura('faturas', null, B.cartoes && B.cartoes.em);
      } catch (e) { log(`! cartões: ${e.message}`); anotarLeitura('faturas', e); }
      salvarEstado();
    }
    if (financas.saldos) {
      try { B.saldos = await financas.saldos(); anotarLeitura('saldo', null, B.saldos && B.saldos.em); }
      catch (e) { log(`! saldos: ${e.message}`); anotarLeitura('saldo', e); }
      salvarEstado();
    }
  }

  /** "Tap to Pay" no dia do VR sem a compra no cartão: pode ser o VR ou um saque. Pergunta uma vez, no número de avisos. */
  async function perguntarRecarga(todos) {
    const R = (B.recarga = B.recarga || {});
    for (const t of recargaEmDuvida(todos).filter((x) => Date.now() - new Date(x.date).getTime() < 7 * 86400000).slice(0, 4)) {
      const id = idDe(t); if (!id || R[id]) continue;
      const n = Math.max(0, ...Object.values(R).map((x) => x.n || 0)) + 1, valor = Math.abs(Number(t.amount) || 0), dia = diaDe(t);
      if (!(await perguntar(`Caíram ${brl(valor)} no RecargaPay em ${dia.split('-').reverse().slice(0, 2).join('/')}. É o VR ou um saque do cartão? Até você responder, conto como VR.`, [`Recarga ${n} é o VR`, `Recarga ${n} é saque`]))) return; // não saiu: tenta na próxima leitura
      R[id] = { n, valor, dia, em: Date.now() }; salvarEstado();
    }
  }
  /** Resposta do dono: guarda e refaz a renda do mês com o extrato. */
  async function responderRecarga(n, e) {
    const item = Object.values(B.recarga || {}).find((x) => x.n === n); if (!item) return null;
    item.e = e; salvarEstado();
    const feito = e === 'vr' ? `✅ Anotado: ${brl(item.valor)} é o VR.` : `✅ Anotado: ${brl(item.valor)} é saque do cartão. Não conta como renda.`;
    if (contas && contas.atualizarRenda && financas) {
      try { const nomes = financas.nomes ? financas.nomes() : {}; contas.atualizarRenda(await financas.transacoes(new Date().getDate() + 5), { meus: nomesProprios, nossos: nomes.nossos || [] }); }
      catch (err) { log(`! renda depois da resposta: ${err.message}`); return feito + ' O total do mês muda na próxima leitura do banco.'; }
    }
    return feito;
  }

  async function tique() {
    if (!financas || !financas.pluggyOk()) return;
    if (!janelaDeLeitura()) return;
    // janela cobre o tempo em que a ponte esteve fora (mínimo 3 dias, máximo 35)
    const dias = Math.min(35, Math.max(3, Math.ceil((Date.now() - (B.ultimo || 0)) / 86400000) + 1));
    const primeira = !B.ultimo;
    corrigirAntigas();
    await lerCartoes();
    let todos;
    try { todos = await financas.transacoes(Math.max(dias, new Date().getDate() + 5)); } catch (e) { anotarLeitura('extrato', e); salvarEstado(); throw e; } // a falha fica gravada; o último sucesso (validaEm) não rejuvenesce
    const desde = Date.now() - dias * 86400000; // o mês inteiro, para a renda
    const trs = todos.filter((t) => new Date(t.date).getTime() >= desde);
    // 4 vezes por dia olha o mês inteiro: conta marcada à mão com valor previsto passa a ter o valor que saiu do banco
    if (contas && contas.conciliar && Date.now() - (B.conciliadoEm || 0) > 6 * 3600000) { try { const p = contas.conciliar(todos); B.conciliadoEm = Date.now(); if (p.length) await enviar('✅ Vi no banco e marquei como paga: ' + p.map((c) => `${c.nome} (${brl(c.valor)})`).join('; ') + '.'); } catch (e) { log(`! conciliar: ${e.message}`); } }
    if (contas && contas.atualizarRenda) { try { const n = financas.nomes ? financas.nomes() : {}; contas.atualizarRenda(todos, { meus: nomesProprios, nossos: n.nossos || [] }); } catch (e) { log(`! renda: ${e.message}`); } }
    B.ultimo = Date.now();
    anotarLeitura('extrato', null, B.ultimo);
    const seqAntes = B.seq; semCategoriaUltimas = [];
    if (identifica) { try { const novas = trs.filter((t) => !B.vistos[t.id]), outros = new Set(((estado.extras || {}).gastos || []).filter((g) => g.cat === 'outros' && !g.confirmado).map((g) => g.pluggyId)); await identifica.preparar([...novas, ...todos.filter((t) => outros.has(String(t.id).slice(0, 40)) || t.contaTipo === 'CREDIT')]); identifica.revisar(todos, extras); } catch (e) { log(`! identificar gastos: ${e.message}`); } }
    const txt = processar(trs, { primeira });
    try { acertar(todos); } catch (e) { log(`! acertar gastos: ${e.message}`); }
    if (txt) await enviar(txt);
    try { await perguntarRecarga(todos); } catch (e) { log(`! pergunta do RecargaPay: ${e.message}`); }
    if (!primeira) {
      for (const p of B.pend.filter((x) => x.n > seqAntes).slice(0, 3)) await perguntar(`Saída de ${brl(p.valor)} (${p.desc}${quemFoi(p) ? '; ' + quemFoi(p) : ''}): o que foi?`.slice(0, 240), [...CATS_TOQUE.filter((c) => c !== 'Lojas').map((c) => `Saída ${p.n}: ${c}`), `Saída ${p.n}: Ignorar`]).catch(() => false);
      for (const c of semCategoriaUltimas.slice(0, 3)) await perguntar(`${brl(c.gasto.valor)} em ${c.gasto.estab || c.gasto.desc}${quemFoi(c.gasto) ? ` (${quemFoi(c.gasto)})` : ''}: que categoria?`.slice(0, 240), CATS_TOQUE.map((k) => `Gasto ${c.gasto.id}: ${k}`)).catch(() => false);
    }
  }

  /** Pedido do dono: tenta de novo, agora, os gastos do banco que ficaram em "outros". O que ele mesmo escolheu não muda. */
  let reclassificando = false;
  async function reclassificar() {
    if (!identifica || !financas || !financas.pluggyOk()) return '⚠️ O banco não está ligado agora.';
    if (reclassificando) return '⏳ Já estou fazendo isso. O resultado sai em um minuto.';
    reclassificando = true;
    try {
      const abertos = () => ((estado.extras || {}).gastos || []).filter((g) => g.banco && g.cat === 'outros' && !g.confirmado && !g.manual && g.pluggyId);
      const antes = abertos(); if (!antes.length) return '✅ Nenhum gasto do banco está sem tipo.';
      const velho = Math.min(...antes.map((g) => new Date(g.dia + 'T12:00:00').getTime()));
      const todos = await financas.transacoes(Math.min(90, Math.ceil((Date.now() - velho) / 86400000) + 3)), ids = new Set(antes.map((g) => g.pluggyId));
      acertar(todos);
      const alvo = todos.filter((t) => ids.has(String(t.id).slice(0, 40)) || t.contaTipo === 'CREDIT');
      identifica.esquecerDuvidas();
      for (let i = 0; i < 3; i++) await identifica.preparar(alvo); // cada volta consulta até 12 empresas
      const feitos = identifica.revisar(todos, extras), ficam = abertos().length; acertar(todos);
      return (feitos.length ? `✅ Descobri ${feitos.length} de ${antes.length}:\n` + feitos.slice(0, 25).map((g) => `• ${String(g.estab || g.desc).slice(0, 35)}, ${brl(g.valor)}: ${g.cat}`).join('\n') : `🤔 Não descobri nada novo nos ${antes.length} gastos.`) + (ficam ? `\n\nFaltam ${ficam}. Veja em "Gastos sem tipo".` : '\n\nNão falta nenhum.');
    } finally { reclassificando = false; }
  }

  /** Guarda um vínculo manual com o que havia antes, para poder desfazer. */
  function guardarVinculo(v) {
    const item = { id: ++B.vseq, em: Date.now(), manual: true, ...v };
    B.vinculos = [...B.vinculos, item].slice(-200);
    return item;
  }
  function voltarCampos(g, antes) {
    for (const [k, val] of Object.entries(antes || {})) { if (val === undefined) delete g[k]; else g[k] = val; }
    if (!antes || !('vinculo' in antes)) delete g.vinculo;
  }

  function comando(t) {
    let m;
    if ((m = t.match(/^recarga (\d+) (?:e )?(?:o )?(vr|saque)$/))) return (B.recarga && Object.values(B.recarga).some((x) => x.n === Number(m[1]))) ? responderRecarga(Number(m[1]), m[2]) : null;
    if ((m = t.match(/^explico\s+(\d+)\s+(\S+)(?:\s+(.*))?$/))) {
      const p = B.pend.find((x) => x.n === Number(m[1]));
      if (!p) return null;
      B.pend = B.pend.filter((x) => x !== p);
      if (m[2] === 'ignorar' || m[2] === 'ignora') { salvarEstado(); return `✅ Ignorei a saída nº ${p.n}.`; }
      const id = p.id ? idDe({ id: p.id }) : '';
      // a transação já virou gasto (leitura do banco): reaproveita esse gasto em vez de lançar o mesmo valor duas vezes
      const ja = id ? gastos().find((x) => x.pluggyId === id) : null;
      let g, v;
      if (ja) {
        const antes = { cat: ja.cat, confirmado: ja.confirmado, vinculo: ja.vinculo, como: ja.como };
        Object.assign(ja, { cat: extras.categoriaDe(m[2]), confirmado: true, vinculo: { tipo: 'manual', em: Date.now() } }); delete ja.como;
        g = ja; v = guardarVinculo({ tipo: 'explicacao', n: p.n, pluggyId: id, gastos: [{ id: ja.id, antes }], pendencia: { ...p } });
      } else {
        g = extras.adicionarGasto(p.valor, m[2], m[3] || p.desc, { dia: p.data, banco: true, ...(id ? { pluggyId: id } : {}), vinculo: { tipo: 'manual', em: Date.now() } });
        v = guardarVinculo({ tipo: 'explicacao', n: p.n, pluggyId: id || null, gastos: g && g.id ? [{ id: g.id, antes: null }] : [], pendencia: { ...p } });
      }
      salvarEstado();
      return `✅ Saída nº ${p.n} (${brl(p.valor)}) lançada em *${g.cat}*. Para desfazer: *desfaz vinculo ${v.id}*`;
    }
    if ((m = t.match(/^vinculo\s+(\d+)\s+(\d+)$/))) {
      const p = B.pend.find((x) => x.n === Number(m[1]));
      if (!p) return `Não achei a saída sem explicação nº ${m[1]}.`;
      const g = gastos().find((x) => x.id === Number(m[2]));
      if (!g) return `Não achei o gasto nº ${m[2]}.`;
      const id = p.id ? idDe({ id: p.id }) : '';
      if (g.pluggyId && g.pluggyId !== id) return `O gasto ${g.id} já está ligado a outra transação.`;
      const antes = { pluggyId: g.pluggyId, banco: g.banco, documento: g.documento, nota: g.nota, confirmado: g.confirmado, vinculo: g.vinculo };
      Object.assign(g, { banco: true, confirmado: true, ...(id ? { pluggyId: id } : {}), vinculo: { tipo: 'manual', n: p.n, em: Date.now() } });
      B.pend = B.pend.filter((x) => x !== p);
      const v = guardarVinculo({ tipo: 'manual', n: p.n, pluggyId: id || null, gastos: [{ id: g.id, antes }], pendencia: { ...p } });
      salvarEstado();
      return `🔗 Saída nº ${p.n} ligada ao gasto nº ${g.id}. Para desfazer: *desfaz vinculo ${v.id}*`;
    }
    if ((m = t.match(/^desfaz(?:er)?\s+vinculo\s+(\d+)$/))) {
      const v = B.vinculos.find((x) => x.id === Number(m[1]));
      if (!v) return `Não achei o vínculo ${m[1]}.`;
      if (!v.manual) return `O vínculo ${v.id} foi feito pelo banco e pela nota; só os vínculos manuais podem ser desfeitos.`;
      const gs = gastos();
      for (const s of v.gastos || []) {
        const g = gs.find((x) => x.id === s.id); if (!g) continue;
        if (s.antes) voltarCampos(g, s.antes);
        else { const i = gs.indexOf(g); if (i >= 0) gs.splice(i, 1); }
      }
      if (v.pendencia && !B.pend.some((x) => x.n === v.pendencia.n)) B.pend = [...B.pend, v.pendencia].sort((a, b) => a.n - b.n);
      B.vinculos = B.vinculos.filter((x) => x !== v);
      salvarEstado();
      return `↩️ Desfiz o vínculo ${v.id}${v.pendencia ? `; a saída nº ${v.pendencia.n} voltou para a lista` : ''}.`;
    }
    if (/^(vinculos|meus vinculos)$/.test(t)) {
      const manuais = B.vinculos.filter((v) => v.manual);
      return manuais.length ? '🔗 Vínculos manuais:\n' + manuais.slice(-10).map((v) => `${v.id}. ${v.tipo}${v.n ? ` (saída ${v.n})` : ''} — gasto ${(v.gastos || []).map((g) => g.id).join(', ') || 'removido'}`).join('\n') + '\nPara desfazer: *desfaz vinculo N*' : '🔗 Nenhum vínculo manual.';
    }
    if (/^(sem explicacao|saidas sem explicacao|explicacoes)$/.test(t)) return B.pend.length ? '💬 Saídas sem explicação:\n' + B.pend.map((s) => `${s.n}. ${brl(s.valor)} — ${s.desc} (${s.data})`).join('\n') : '💬 Nenhuma saída sem explicação.';
    return null;
  }
  return { processar, reclassificar, tique, lerCartoes, comando, pendentes: () => B.pend, entradas: () => B.entradas, vinculos: () => B.vinculos, canceladas: () => B.canceladas };
}
module.exports = { criarBanco, janelaDeLeitura };
