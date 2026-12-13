// Saídas da conta/cartão (Pluggy) sem nota, foto ou explicação viram UM pedido de explicação; entradas só avisam.
// Nunca move dinheiro. Só lê. Enquanto a Pluggy não estiver ligada, não faz nada.
const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const dia = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const { identificada, classificar } = require('./fluxo');

function criarBanco({ estado, salvarEstado, financas, extras, contas = null, nomesProprios = [], identifica = null, enviar, perguntar = async () => false, log = () => {} }) {
  const B = (estado.banco = estado.banco || {});
  B.vistos = B.vistos || {}; B.pend = B.pend || []; B.seq = B.seq || 0; B.entradas = B.entradas || []; B.estornos = B.estornos || [];
  const dias = (a, b) => Math.abs((new Date(a) - new Date(b)) / 86400000);

  /** Já existe gasto registrado ou nota com esse valor perto dessa data? */
  function explicada(valor, data) {
    const gs = (estado.extras && estado.extras.gastos) || [];
    if (gs.some((g) => g.valor > 0 && Math.abs(g.valor - valor) < 0.015 && dias(g.dia, data) <= 2)) return true;
    const notas = (estado.mercadoProd && estado.mercadoProd.notas) || [];
    if (notas.some((k) => { const [, d, t] = String(k).split('|'); return Math.abs(Number(t) - valor) < 0.015 && dias(d, data) <= 2; })) return true;
    const comp = (() => { try { return financas.comprovantes(); } catch { return []; } })();
    return comp.some((c) => c && Math.abs(Number(c.valor) - valor) < 0.015 && dias(c.data || c.dia || data, data) <= 2);
  }

  /** Recebe transações da Pluggy: [{id, amount, type, date, description}]. Devolve texto a enviar (ou ''). */
  /** Nome do comerciante sem o ruído do banco ("Compra no débito|POSTO X", "LOJA   CIDADE  BR - A vista - Visa"). */
  const limpar = (d) => String(d || '').split('|').pop().split(/\s{2,}/)[0].replace(/\s+-\s+(compra|a vista|parcelado).*$/i, '').trim().slice(0, 50);
  const semAcento = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  /** Pagar a fatura do cartão não é gasto novo: as compras já entraram uma a uma. */
  const ehPagamentoFatura = (t) => /(pagamento|pgto\.?|pagto\.?) (de |da )?fatura|fatura de cartao.*pagamento|pagamento.*fatura de cartao|total da fatura anterior/.test(semAcento(t.description));
  const ehMeu = (t) => nomesProprios.some((n) => semAcento(t.description).includes(semAcento(n))); // Pix entre as minhas contas
  const ehCompra = (t) => t.contaTipo === 'CREDIT' || /compra/i.test(String(t.description || ''));

  /** Crédito no cartão nunca é dinheiro que entrou: é compra cancelada/devolvida ou o pagamento da fatura. Na conta, só se o banco disser que é estorno. */
  const ehEstorno = (t) => t.contaTipo === 'CREDIT' || /estorn|cancelad|cancelament|devoluc|chargeback|refund/.test(semAcento(t.description));
  const mesmaLoja = (a, b) => { const x = semAcento(a).replace(/[^a-z0-9]/g, ''), y = semAcento(b).replace(/[^a-z0-9]/g, ''); return x.length >= 3 && y.length >= 3 && (x.startsWith(y) || y.startsWith(x)); };
  /** Tira dos gastos a compra que foi cancelada. Devolve o gasto tirado ou null. */
  function tirarCancelada({ valor, loja, data }) {
    const gs = (estado.extras && estado.extras.gastos) || [];
    for (let i = gs.length - 1; i >= 0; i--) {
      const g = gs[i];
      if (g.banco && Math.abs(g.valor - valor) < 0.015 && mesmaLoja(g.estab || g.desc, loja) && dias(g.dia, data) <= 60) return gs.splice(i, 1)[0];
    }
    return null;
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
      const i = gs.findIndex((g) => g.pluggyId === String(c.id).slice(0, 40)); if (i < 0) continue;
      B.estornados = [...(B.estornados || []), gs.splice(i, 1)[0]].slice(-50); mudou = true; // fica guardada, caso precise voltar
      log(`banco: compra estornada saiu dos gastos (${limpar(c.description)})`);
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
    for (const t of trs) {
      if (!t.id || B.vistos[t.id]) continue;
      B.vistos[t.id] = Date.now();
      const v = Math.abs(Number(t.amount) || 0); if (!v) continue;
      if (['entre', 'aplicacao', 'minha', 'fatura'].includes(classe.get(t.id))) continue; // só mudou de lugar: não é gasto nem ganho
      if (contas && contas.jaConciliada && contas.jaConciliada(t.id)) continue;
      const saida = t.type === 'DEBIT' || (t.type !== 'CREDIT' && Number(t.amount) < 0);
      const data = diaDe(t) || dia();
      if (!saida && ehEstorno(t)) { // não avisa: só tira a compra dos gastos, ou guarda para quando ela aparecer
        if (ehPagamentoFatura(t) || /^(pagamento|pgto|pagto)/.test(semAcento(t.description))) continue;
        const e = { valor: v, loja: limpar(t.description), data };
        const k = compras.findIndex((c) => Math.abs(c.gasto.valor - v) < 0.015 && mesmaLoja(c.gasto.estab || c.gasto.desc, e.loja));
        if (tirarCancelada(e)) { if (k >= 0) compras.splice(k, 1); } else B.estornos = [...B.estornos, e].slice(-50);
        continue;
      }
      if (!saida) { if (!primeira && v >= 1 && !ehMeu(t)) entradas.push({ valor: v, desc: String(t.description || '').slice(0, 40), data }); continue; }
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
        if (j >= 0) { B.estornos.splice(j, 1); continue; } // já veio cancelada
        if (explicada(v, data)) continue;
        compras.push(extras.lancarCompraBanco({ valor: v, estabelecimento: limpar(t.description), dia: data, id: t.id, cartao: t.conta, info }));
        continue;
      }
      if (primeira) continue; // saídas que não são compra: na 1ª vez só marca como vistas, sem avisar
      if (explicada(v, data) || identificada(t)) continue; // ele só explica saída que não dá para reconhecer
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

  /** Cartões e parceladas para o painel e as contas. Se o banco falhar, fica o que já tinha, com a hora da última leitura. */
  async function lerCartoes() {
    if (!financas.cartoes) return;
    try { const lista = await financas.cartoes(); if (lista.length || !B.cartoes) B.cartoes = { em: Date.now(), lista }; salvarEstado(); } catch (e) { log(`! cartões: ${e.message}`); }
    try { if (financas.saldos) { B.saldos = await financas.saldos(); salvarEstado(); } } catch (e) { log(`! saldos: ${e.message}`); }
  }

  async function tique() {
    if (!financas || !financas.pluggyOk()) return;
    const hora = new Date().getHours(); if (hora < 8 || hora >= 22) return;
    // janela cobre o tempo em que a ponte esteve fora (mínimo 3 dias, máximo 35)
    const dias = Math.min(35, Math.max(3, Math.ceil((Date.now() - (B.ultimo || 0)) / 86400000) + 1));
    const primeira = !B.ultimo;
    corrigirAntigas();
    await lerCartoes();
    const todos = await financas.transacoes(Math.max(dias, new Date().getDate() + 2)), desde = Date.now() - dias * 86400000; // o mês inteiro, para a renda
    const trs = todos.filter((t) => new Date(t.date).getTime() >= desde);
    // 4 vezes por dia olha o mês inteiro: conta marcada à mão com valor previsto passa a ter o valor que saiu do banco
    if (contas && contas.conciliar && Date.now() - (B.conciliadoEm || 0) > 6 * 3600000) { try { const p = contas.conciliar(todos); B.conciliadoEm = Date.now(); if (p.length) await enviar('✅ Vi no banco e marquei como paga: ' + p.map((c) => `${c.nome} (${brl(c.valor)})`).join('; ') + '.'); } catch (e) { log(`! conciliar: ${e.message}`); } }
    if (contas && contas.atualizarRenda) { try { const n = financas.nomes ? financas.nomes() : {}; contas.atualizarRenda(todos, { meus: nomesProprios, nossos: n.nossos || [] }); } catch (e) { log(`! renda: ${e.message}`); } }
    B.ultimo = Date.now();
    const seqAntes = B.seq; semCategoriaUltimas = [];
    if (identifica) { try { const novas = trs.filter((t) => !B.vistos[t.id]), outros = new Set(((estado.extras || {}).gastos || []).filter((g) => g.cat === 'outros' && !g.confirmado).map((g) => g.pluggyId)); await identifica.preparar([...novas, ...todos.filter((t) => outros.has(String(t.id).slice(0, 40)) || t.contaTipo === 'CREDIT')]); identifica.revisar(todos, extras); } catch (e) { log(`! identificar gastos: ${e.message}`); } }
    const txt = processar(trs, { primeira });
    try { acertar(todos); } catch (e) { log(`! acertar gastos: ${e.message}`); }
    if (txt) await enviar(txt);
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

  function comando(t) {
    let m;
    if ((m = t.match(/^explico\s+(\d+)\s+(\S+)(?:\s+(.*))?$/))) {
      const p = B.pend.find((x) => x.n === Number(m[1]));
      if (!p) return null;
      B.pend = B.pend.filter((x) => x !== p);
      if (m[2] === 'ignorar' || m[2] === 'ignora') { salvarEstado(); return `✅ Ignorei a saída nº ${p.n}.`; }
      const g = extras.adicionarGasto(p.valor, m[2], m[3] || p.desc, { dia: p.data, banco: true });
      return `✅ Saída nº ${p.n} (${brl(p.valor)}) lançada em *${g.cat}*.`;
    }
    if (/^(sem explicacao|saidas sem explicacao|explicacoes)$/.test(t)) return B.pend.length ? '💬 Saídas sem explicação:\n' + B.pend.map((s) => `${s.n}. ${brl(s.valor)} — ${s.desc} (${s.data})`).join('\n') : '💬 Nenhuma saída sem explicação.';
    return null;
  }
  return { processar, reclassificar, tique, lerCartoes, comando, pendentes: () => B.pend, entradas: () => B.entradas };
}
module.exports = { criarBanco };
