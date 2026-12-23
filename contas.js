'use strict';
/**
 * Contas de casa (incorporado do app contas-de-casa.html): entradas e despesas do mês, contas fixas que se repetem
 * todo mês, marcação de pago e vencimentos. Estado em estado.contas; nada sai do PC.
 *
 * Comandos (só o dono, no grupo "Meu"): contas | a pagar | paguei N | recebi N | nova conta <nome> <valor> dia N |
 * nova entrada <nome> <valor> dia N | apagar conta N | contas importar (lê o backup mais novo de Downloads).
 * O vigia do banco chama casar(valor, data, transação): a saída só baixa a conta quando o destinatário
 * ou a referência da cobrança sustenta o vínculo — valor e data iguais, sozinhos, não bastam.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const p2 = (n) => String(n).padStart(2, '0');
const diaISO = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
/** Idade de uma leitura do banco em palavras curtas: "agora", "há 5 min", "há 2 h 10", "há 3 dias". */
function idadeDe(em, agora = Date.now()) {
  const ms = Number(em); if (!Number.isFinite(ms) || ms <= 0) return 'sem leitura';
  const min = Math.floor(Math.max(0, agora - ms) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60), resto = min % 60;
  if (h < 24) return `há ${h} h${resto ? ' ' + p2(resto) : ''}`;
  const d = Math.floor(h / 24);
  return `há ${d} dia${d === 1 ? '' : 's'}`;
}
/** Quando a leitura foi feita, no fuso de quem lê: "13/12 07:10". */
const quandoDe = (em) => { const d = new Date(Number(em)); return Number.isFinite(d.getTime()) ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}` : '?'; };
const norm = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const dias = (a, b) => Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000);
const num = (s) => { const t = String(s); const v = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d+\.\d{1,2}$/.test(t) ? t : t.replace(/\./g, '')); return isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null; };

function dataNoMes(ano, mes0, dia) {
  const ultimo = new Date(ano, mes0 + 1, 0).getDate();
  return `${new Date(ano, mes0, 1).getFullYear()}-${p2(new Date(ano, mes0, 1).getMonth() + 1)}-${p2(Math.min(dia, ultimo))}`;
}

/** Lê o e-mail da fatura de energia da Celesc (texto já sem HTML). Devolve null se não achar unidade, vencimento e valor. */
function lerFaturaCelesc(texto) {
  const t = String(texto || '').replace(/\*/g, ' ').replace(/\s+/g, ' ');
  const un = t.match(/Unidade Consumidora:?\s*([\d.\-]{8,20})/i), ve = t.match(/Data de vencimento:?\s*(\d{2})\/(\d{2})\/(\d{4})/i), va = t.match(/Valor da fatura:?\s*R\$\s*([\d.]+,\d{2})/i);
  if (!un || !ve || !va) return null;
  const end = (t.match(/Endere[cç]o:?\s*(.+?)\s*(?:Confira|Resumo da sua conta)/i) || [])[1] || '';
  const ref = (t.match(/M[eê]s de refer[eê]ncia:?\s*(\d{2}\/\d{4})/i) || [])[1] || '';
  const kwh = (t.match(/[Cc]onsumo[^0-9]{0,80}(\d{1,6})/) || [])[1] || (t.match(/(\d{1,6})\s*kWh/i) || [])[1] || null;
  return { unidade: un[1].replace(/[.\-]+$/, ''), endereco: end.trim(), ref, venc: `${ve[3]}-${ve[2]}-${ve[1]}`, valor: Number(va[1].replace(/\./g, '').replace(',', '.')), consumo: kwh ? Number(kwh) : null };
}

function criarContas({ estado, salvarEstado, log = () => {}, financiamentos = null, emails = null, enviar = async () => {}, pastaBackups = path.join(os.homedir(), 'Downloads'), folha = () => require('./folha').atual() }) {
  const C = (estado.contas = estado.contas || {});
  C.lanc = Array.isArray(C.lanc) ? C.lanc : []; C.seq = C.seq || C.lanc.reduce((m, l) => Math.max(m, l.n || 0), 0);

  /** Aceita só campos conhecidos e valores sãos (o JSON vem de um arquivo, não é confiável por definição). */
  function limpar(x) {
    if (!x || typeof x !== 'object') return null;
    const tipo = x.tipo === 'entrada' ? 'entrada' : x.tipo === 'despesa' ? 'despesa' : null;
    const valor = Number(x.valor), data = String(x.data || '');
    if (!tipo || !isFinite(valor) || valor <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return null;
    const cat = typeof x.categoria === 'string' ? x.categoria.slice(0, 30) : '';
    const dFixo = Number(x.diaFixo);
    return {
      id: String(x.id || '').slice(0, 40) || null, tipo, nome: String(x.nome || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) || '(sem nome)',
      valor: Math.round(valor * 100) / 100, data, categoria: cat, pago: !!x.pago,
      serieId: x.serieId ? String(x.serieId).slice(0, 40) : null, diaFixo: dFixo >= 1 && dFixo <= 31 ? dFixo : null, fixo: !!x.fixo,
    };
  }

  function importar(lista) {
    if (!Array.isArray(lista)) throw new Error('o arquivo não é uma lista de lançamentos');
    let novos = 0, ignorados = 0;
    const ids = new Set(C.lanc.map((l) => l.id).filter(Boolean));
    for (const x of lista) {
      const l = limpar(x);
      if (!l) { ignorados += 1; continue; }
      if (l.id && ids.has(l.id)) continue;
      if (l.id) ids.add(l.id);
      C.lanc.push({ ...l, id: l.id || 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq }); novos += 1;
    }
    C.lanc = C.lanc.slice(-4000); C.importadoEm = Date.now();
    gerarFixos(); salvarEstado();
    return { novos, ignorados };
  }

  function importarMaisNovo() {
    const arqs = fs.readdirSync(pastaBackups).filter((f) => /^contas-de-casa-backup-.*\.json$/i.test(f))
      .map((f) => ({ f, t: fs.statSync(path.join(pastaBackups, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    if (!arqs.length) throw new Error('não achei contas-de-casa-backup-*.json em ' + pastaBackups);
    const r = importar(JSON.parse(fs.readFileSync(path.join(pastaBackups, arqs[0].f), 'utf8')));
    return { arquivo: arqs[0].f, ...r };
  }

  // Origem da obrigação não é a mesma coisa que conciliação de pagamento.
  const chaveRec = l => l.tipo + '|' + norm(l.nome);
  function integracaoDe(l) {
    if (l.tipo !== 'despesa') return null;
    const n = norm(l.nome);
    if (l.integracao) return l.integracao;
    if ((n === 'casa' || /(prestacao|financiamento) (da )?casa|imovel|habitacional/.test(n)) && (Object.keys(C.fin || {}).length || financiamentos)) return 'financiamento_bancario';
    const e = Object.entries(require('./contas-busca').EMPRESAS).find(([,v]) => v.nome.test(n));
    return e ? e[0] : l.daFatura ? 'fatura_integrada' : null;
  }
  function regraDe(l) {
    const integracao = integracaoDe(l), regra = (C.regrasRecorrencia || {})[chaveRec(l)];
    const modo = integracao ? 'integrada' : l.parcelaTotal ? 'parcelada' : l.serieId && l.fixo ? 'mensal' : regra === 'encerrada' ? 'encerrada' : regra === 'avulsa' ? 'avulsa' : (l.repeticaoInferida || (!l.serieId && l.estimado && l.tipo === 'despesa')) ? 'inferida' : 'avulsa';
    return { integracao, modo, protegida: !!integracao, parcelaNumero: l.parcelaNumero || null, parcelaTotal: l.parcelaTotal || null };
  }
  const nova_ = { pago: false, conciliado: undefined, pagoEm: undefined, previsto: undefined, daFatura: undefined, original: undefined, valorDoDono: undefined, dataDoDono: undefined };
  /** Energia, água, internet e lixo mudam de valor: até a conta nova chegar, vale o valor do mês anterior (estimado). */
  const VARIA = /^(energia|luz|celesc|agua|casan|net|internet|unifique|lixo)\b/;
  /**
   * Conta de casa que veio em dois meses seguidos (ou é de consumo) entra sozinha no mês seguinte com o último valor. Cada nome só
   * uma vez por mês: se ele apagar, não volta. Enquanto é estimada e está em aberto, acompanha o valor do mês anterior.
   */
  function repetirContas(hoje) {
    C.repetidas = C.repetidas || {}; let mudou = false;
    for (const i of [0, 1]) {
      const [mes, ant, antes] = [i, i - 1, i - 2].map((k) => dataNoMes(hoje.getFullYear(), hoje.getMonth() + k, 1).slice(0, 7));
      const desp = (m) => C.lanc.filter((l) => l.tipo === 'despesa' && l.data.slice(0, 7) === m), ja = (C.repetidas[mes] = C.repetidas[mes] || []);
      for (const l of desp(ant)) {
        const k = norm(l.nome), regra = (C.regrasRecorrencia || {})[chaveRec(l)];
        if (!integracaoDe(l) && (regra === 'encerrada' || regra === 'avulsa' || l.parcelaTotal)) continue;
        const x = desp(mes).find((y) => norm(y.nome) === k);
        if (x) { if (x.estimado && !x.pago && !x.daFatura && Math.abs(x.valor - l.valor) >= 0.005) { x.valor = l.valor; mudou = true; } if (!ja.includes(k)) { ja.push(k); mudou = true; } continue; }
        if (l.serieId || ja.includes(k) || (C.noCartao || []).includes(k) || !(VARIA.test(k) || desp(antes).some((y) => norm(y.nome) === k))) continue;
        const [a, m] = mes.split('-').map(Number);
        C.lanc.push({ ...l, ...nova_, id: 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq, data: dataNoMes(a, m - 1, l.diaConta || Number(l.data.slice(8))), diaConta: l.diaConta || Number(l.data.slice(8)), estimado: true, repeticaoInferida: !integracaoDe(l) });
        ja.push(k); mudou = true;
      }
    }
    for (const k of Object.keys(C.repetidas).sort().slice(0, -4)) delete C.repetidas[k];
    if (mudou) salvarEstado();
    return mudou;
  }

  /** Repete as contas fixas (mesma série) até o mês que vem, como o app fazia. */
  const DIA_PADRAO = 10;
  /** Dia de vencimento que as faturas desta conta mostram: a da mesma competência ou a mais recente. */
  function diaDaFatura(nome, mes) {
    const { EMPRESAS } = require('./contas-busca'), k = norm(nome);
    const chave = Object.keys(EMPRESAS).find((c) => EMPRESAS[c].nome.test(k)), b = chave ? (C.busca || {})[chave] : null;
    const venc = b?.chegadas?.[mes]?.venc || b?.chegou?.venc
      || C.lanc.filter((x) => x.tipo === 'despesa' && x.daFatura && norm(x.nome) === k).map((x) => x.data).sort().pop();
    return venc ? Number(venc.slice(8, 10)) : null;
  }
  /** Do mês atual em diante: vale o dia da fatura; conta sem vencimento e sem fatura vence no dia 10. O que ele informou não muda. */
  function padronizarVencimentos(hoje) {
    const mes = diaISO(hoje).slice(0, 7); let mudou = false;
    for (const x of C.lanc) {
      if (x.tipo !== 'despesa' || x.pago || x.daFatura || x.vencInformado || x.data.slice(0, 7) < mes) continue;
      const sem = x.vencPadrao || semVencimento(x);
      if (!sem && !x.estimado) continue;
      const doc = diaDaFatura(x.nome, x.data.slice(0, 7));
      if (!doc && !sem) continue;
      const [a, m] = x.data.split('-').map(Number), data = dataNoMes(a, m - 1, doc || DIA_PADRAO), dia = doc || DIA_PADRAO;
      if (x.data === data && x.vencPadrao && !!x.vencDaFatura === !!doc) continue;
      x.data = data; x.diaConta = dia; if (x.diaFixo) x.diaFixo = dia;
      x.vencPadrao = true; x.vencDaFatura = !!doc; mudou = true;
    }
    if (mudou) salvarEstado();
    return mudou;
  }

  function gerarFixos(hoje = new Date()) {
    const alvo = dataNoMes(hoje.getFullYear(), hoje.getMonth() + 1, 1).slice(0, 7);
    const ultimo = {};
    for (const l of C.lanc) if (l.serieId && (!ultimo[l.serieId] || l.data > ultimo[l.serieId].data)) ultimo[l.serieId] = l;
    let gerou = false;
    for (let u of Object.values(ultimo)) {
      for (let guarda = 0; u.fixo && (!u.parcelaTotal || u.parcelaNumero < u.parcelaTotal) && (integracaoDe(u) || !['encerrada','avulsa'].includes((C.regrasRecorrencia || {})[chaveRec(u)])) && u.data.slice(0, 7) < alvo && guarda < 36; guarda += 1) {
        const [a, m] = u.data.split('-').map(Number); const ancora = u.diaFixo || Number(u.data.slice(8));
        const nova = dataNoMes(a, m, ancora); // m já é o mês seguinte em base 0
        const ja = C.lanc.find((l) => l.serieId === u.serieId && l.data.slice(0, 7) === nova.slice(0, 7));
        if (ja) { u = ja; continue; }
        const n = { ...u, id: 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq, data: nova, valor: u.tipo === 'entrada' ? u.previsto || u.valor : u.valor, diaFixo: ancora, ...nova_, estimado: u.tipo === 'despesa', ...(u.parcelaTotal ? { parcelaNumero: u.parcelaNumero + 1 } : {}) };
        C.lanc.push(n); gerou = true; u = n;
      }
    }
    const repetiu = repetirContas(hoje); if (gerou && !repetiu) salvarEstado();
    const acertou = padronizarVencimentos(hoje);
    return repetiu || gerou || acertou;
  }

  // ---------- cartões (lidos do banco, em estado.banco.cartoes) ----------
  /** Contas anotadas à mão que na verdade caem no cartão: com os cartões lidos do banco, contariam duas vezes. */
  C.noCartao = C.noCartao || ['academia', 'cabelo', 'loovi', 'parcelas cartao', 'cartao mensal', 'cartao caixa parcelados'];
  const lidos = () => (estado.banco && estado.banco.cartoes && estado.banco.cartoes.lista.length ? estado.banco.cartoes : null);
  // C.voltaEm: { nome: 'AAAA-MM' } = a partir desse mês a conta volta a valer sozinha (cai num cartão que o banco não mostra)
  // C.coberturaCartao: vínculo por mês/cartão/ciclo; cobertura de dezembro não esconde janeiro sem prova.
  const noCartao = (l) => {
    if (l.tipo !== 'despesa' || !lidos()) return false;
    const k = norm(l.nome), mes = String(l.data || '').slice(0, 7);
    if (!C.noCartao.includes(k)) return false;
    if ((C.voltaEm || {})[k] <= mes) return false;
    const cob = (C.coberturaCartao || {})[k];
    if (cob) {
      if (cob.mes && cob.mes !== mes) return false;
      if (cob.voltaEm && cob.voltaEm <= mes) return false;
      return true;
    }
    // Compatibilidade com estados antigos sem registro de cobertura: só a primeira competência da conta
    // (a que foi marcada como cartão) fica coberta; meses seguintes voltam a aparecer sem prova.
    const meses = [...new Set(C.lanc.filter((x) => x.tipo === 'despesa' && norm(x.nome) === k).map((x) => String(x.data || '').slice(0, 7)))].sort();
    return meses.length > 0 && meses[0] === mes;
  };
  const cent = (n) => Math.round(n * 100) / 100;
  function cartoes() {
    const k = lidos(); if (!k) return null;
    const parcelas = k.lista.flatMap((c) => c.parcelas).sort((a, b) => b.valor - a.valor);
    const tipo = new Map(((estado.extras && estado.extras.gastos) || []).filter((g) => g.pluggyId && g.cat !== 'outros').map((g) => [g.pluggyId, g.cat])); // o tipo que ele já deu à compra
    const somaParcelasDo = (c) => cent((c.parcelas || []).reduce((s, p) => s + (Number(p.valor) || 0), 0));
    const valorPagarDe = (c) => {
      if (Number.isFinite(Number(c.valorPagar)) && c.valorPagar !== null && c.valorPagar !== undefined) return cent(Number(c.valorPagar));
      if (c.valores && c.valores.valorPagar && c.valores.valorPagar.valor != null) return cent(Number(c.valores.valorPagar.valor));
      const aberto = Math.max(0, Number(c.aVista) || 0) + somaParcelasDo(c);
      return cent(aberto + (c.fechada ? Number(c.fechada.falta) || 0 : 0));
    };
    // Decisão-do-dono (23/12/2026): "a fatura" é o que se paga no ciclo (compras + parcelas + fatura fechada em aberto). Sem prova do valor: null ("a conferir"), nunca zero.
    const semProva = (c) => !!c.parcial || c.aVista === null || c.aVista === undefined;
    const contaDaFatura = (c) => {
      if (semProva(c)) return { aConferir: true, valorFatura: null, contaFatura: null };
      const parcelasDele = somaParcelasDo(c), fechada = c.fechada ? cent(Number(c.fechada.falta) || 0) : 0, pagar = valorPagarDe(c), aVista = cent(Number(c.aVista) || 0);
      const total = pagar === 0 && aVista < 0 ? Math.min(0, cent(aVista + parcelasDele + fechada)) : pagar;
      // total que o banco já manda com as parcelas dentro: as compras são o resto. Se nem cabe, não separa (null) em vez de inventar.
      const resto = cent(total - parcelasDele - fechada), compras = cent(aVista + parcelasDele + fechada) === total ? aVista : resto >= 0 ? resto : null;
      return { aConferir: false, valorFatura: total, contaFatura: { compras, parcelas: parcelasDele, fechada, total } };
    };
    const lista = k.lista.map((c) => ({
      id: c.id || null, accountId: c.accountId || null, contaId: c.contaId || null, cartaoId: c.cartaoId || null,
      nome: c.nome, aVista: c.aVista, vence: c.vence, fecha: c.fecha || null, fechada: c.fechada,
      compras: c.compras ? c.compras.map(({ id, ...x }) => ({ ...x, cat: tipo.get(String(id).slice(0, 40)) || '' })) : null,
      ajuste: c.ajuste || 0, conferencia: c.conferencia || null, ciclos: c.ciclos || null,
      valores: c.valores || null, parcial: !!c.parcial, motivoParcial: c.motivoParcial || null,
      creditoComprovado: Number(c.creditoComprovado) || 0,
      valorPagar: valorPagarDe(c), ...contaDaFatura(c),
    }));
    return {
      em: k.em, lista, parcelas,
      totalAVista: cent(lista.reduce((s, c) => s + Math.max(0, Number(c.aVista) || 0), 0)), totalParcelas: cent(parcelas.reduce((s, p) => s + p.valor, 0)), totalFechadas: cent(lista.reduce((s, c) => s + (c.fechada ? c.fechada.falta : 0), 0)),
      totalDevido: cent(lista.reduce((s, c) => s + valorPagarDe(c), 0)),
      totalCreditos: cent(lista.reduce((s, c) => s + (Number(c.creditoComprovado) || (Number(c.aVista) < 0 ? -Number(c.aVista) : 0)), 0)),
      leituras: leiturasDoBanco(),
    };
  }
  function textoCartoes() {
    const k = cartoes(); if (!k) return '';
    const dmy = (iso) => iso.slice(8) + '/' + iso.slice(5, 7);
    const lf = k.leituras && k.leituras.faturas, em = (lf && lf.validaEm) || k.em;
    const quando = em ? `faturas lidas em ${quandoDe(em)}, ${idadeDe(em)}` : 'sem leitura das faturas';
    const falhou = lf && lf.motivo ? `\n⚠️ Última leitura das faturas falhou${lf.tentativaEm ? ` em ${quandoDe(lf.tentativaEm)}` : ''}: ${lf.motivo}.` : '';
    const linha = (c) => {
      const credito = (v) => (v < 0 ? `crédito de ${brl(-v)}` : brl(v)), q = c.contaFatura;
      const valor = c.aConferir ? 'a conferir (valor da fatura não comprovado)' : credito(c.valorFatura);
      const partes = q && q.compras !== null && (q.parcelas || q.fechada) ? `\n   compras ${credito(q.compras)}${q.parcelas ? ` + parcelas ${brl(q.parcelas)}` : ''}${q.fechada ? ` + fatura fechada ${brl(q.fechada)}` : ''}` : '';
      const datas = [c.fecha ? `fecha ${dmy(c.fecha)}` : '', c.vence ? `vence ${dmy(c.vence)}` : ''].filter(Boolean).join(', ');
      const cf = c.conferencia || {}, faltam = cf.pagamentoAntecipado > 0 ? cf.comprasNaoDetalhadas : null;
      const dif = cf.bate === false && faltam != null && faltam > -1
        ? `\n   ${faltam < 1 ? '✅' : '⚠️'} compras listadas ${brl(cf.somaCompras)}${faltam < 1 ? '' : ` + ${brl(faltam)} que o banco não enviou`} − ${brl(cf.pagamentoAntecipado)} já pagos`
        : c.conferencia && c.conferencia.bate === false && c.conferencia.diferenca != null
        ? `\n   ⚠️ diferença de ${brl(Math.abs(c.conferencia.diferenca))}: o banco mostra ${brl(c.conferencia.faturaAberta)} e as compras listadas somam ${brl(c.conferencia.somaCompras)}`
        : '';
      const fech = c.fechada && c.fechada.falta
        ? `\n   ⚠️ fatura fechada: ${brl(c.fechada.falta)}${c.fechada.total && Math.abs(c.fechada.total - c.fechada.falta) >= 0.005 ? ` de ${brl(c.fechada.total)}` : ''}${c.fechada.pago ? `, pago ${brl(c.fechada.pago)}` : ''}${c.fechada.fecha ? `, fechou ${dmy(c.fechada.fecha)}` : ''}${c.fechada.vence ? `, vence ${dmy(c.fechada.vence)}` : ''}`
        : '';
      return `• ${c.nome}: ${valor}${datas ? ` (${datas})` : ''}${partes}${dif}${fech}`;
    };
    const falta = k.lista.filter((c) => c.aConferir).map((c) => c.nome), certos = k.lista.length - falta.length;
    const total = !k.lista.length ? '' : falta.length ? `: ${certos ? brl(k.totalDevido) + ' ' : ''}incompleto, falta conferir ${falta.join(', ')}` : `: ${brl(k.totalDevido)}`;
    return `\n\n💳 Faturas dos cartões${total} (parcelas incluídas; ${quando})${falhou}\n` + k.lista.map(linha).join('\n')
      + (k.parcelas.length ? `\n\n🧾 Compras parceladas, já dentro das faturas: ${brl(k.totalParcelas)} por mês\n` + k.parcelas.map((p) => `• ${p.nome}: ${brl(p.valor)} (${p.numero} de ${p.total})`).join('\n') : '');
  }

  const semVencimento = (x) => {
    if (x.tipo !== 'despesa' || x.vencInformado || x.daFatura || !C.importadoEm) return false;
    const imp = Number(diaISO(new Date(C.importadoEm)).slice(8)); // o app antigo gravava o dia da importação quando não havia vencimento
    return Number(x.data.slice(8)) === imp && (x.diaConta || x.diaFixo || imp) === imp;
  };
  const doMes = (mes) => C.lanc.filter((l) => l.data.slice(0, 7) === mes && !noCartao(l));
  const linha = (l) => `${l.n}. ${l.nome} — ${brl(l.valor)} (dia ${l.data.slice(8)})${l.pago ? ' ✅' : ''}`;

  function resumo(hoje = new Date()) {
    gerarFixos(hoje);
    const mes = diaISO(hoje).slice(0, 7), l = doMes(mes).map(visto);
    if (!C.lanc.length) return '📒 Ainda não tenho contas. Mande *contas importar* (lê o backup mais novo do contas-de-casa em Downloads) ou *nova conta luz 150 dia 10*.';
    const soma = (t, f = () => true) => l.filter((x) => x.tipo === t && f(x)).reduce((s, x) => s + x.valor, 0);
    const renda = rendaDoMes(hoje), ent = renda.total, des = soma('despesa'), aPagar = soma('despesa', (x) => !x.pago), aReceber = soma('entrada', (x) => !x.pago);
    const vazio = l.filter((x) => x.tipo === 'despesa').length === 0 ? `\n⚠️ Este mês ainda não tem despesas. Mande *contas copiar mes* para repetir as do mês passado.` : '';
    const kc = cartoes(), noK = kc ? kc.totalDevido : 0, conferir = kc ? kc.lista.filter((c) => c.aConferir).map((c) => c.nome) : [];
    return `📒 Contas de ${p2(hoje.getMonth() + 1)}/${hoje.getFullYear()}${vazio}\nEntradas: ${brl(ent)}${aReceber ? ` (a receber ${brl(aReceber)})` : ''}${textoDeOndeVeio(renda.partes)}\nDespesas: ${brl(des)} (a pagar ${brl(aPagar)})\n${kc ? `Faturas dos cartões, com as parcelas: ${brl(noK)}${conferir.length ? ` (incompleto, falta conferir ${conferir.join(', ')})` : ''}\n` : ''}Saldo previsto do mês: ${brl(ent - des - noK)}\nVeja *a pagar* para os vencimentos.`;
  }

  /**
   * A janela dos próximos 30 dias, em um lugar só (Hoje, Dinheiro e WhatsApp leem esta lista): despesas em aberto,
   * fora do cartão, do mês de hoje (vencidas incluídas) até hoje + 30 dias, pelo dia de São Paulo. Meses anteriores
   * não entram aqui (ficam em "antigas"/atrasadas). A prestação da casa é uma conta como as outras; paga (à mão ou pelo
   * contrato do banco), sai da lista.
   */
  const JANELA_DIAS = 30;
  function contasDaJanela(hoje = new Date(), dias = JANELA_DIAS) {
    const HSP = require('./hora-sp'), h = HSP.dia(hoje), mes = h.slice(0, 7), limite = HSP.somarDias(h, dias);
    return C.lanc.filter((x) => x.tipo === 'despesa' && !x.pago && !noCartao(x) && !casaPagaNoBanco(x) && x.data.slice(0, 7) >= mes && x.data <= limite).sort((a, b) => a.data.localeCompare(b.data));
  }

  function aPagar(hoje = new Date()) {
    gerarFixos(hoje);
    const h = require('./hora-sp').dia(hoje);
    const mes = h.slice(0, 7), antigas = C.lanc.filter((x) => x.tipo === 'despesa' && !x.pago && !noCartao(x) && x.data.slice(0, 7) < mes).length;
    // Decisão-do-dono (21/12/2026, "Próximos 30 dias"): "Falta pagar" é o MESMO número em todo lugar. A lista e o total vêm de
    // totais-painel.calcularTotais (faltaPagar), a fonte do painel; aqui só se monta o texto. Contas de meses anteriores sem marcação
    // ficam como aviso à parte, fora da soma.
    const T = require('./totais-painel').calcularTotais(estado, hoje, { contasPainel: doPainel(hoje), livre: null }), fp = T.faltaPagar, tp = T.totalAPagar;
    const nota = antigas ? `\n(${antigas} de meses anteriores ficaram sem marcar como pagas; não entram na conta.)` : '';
    const somaFinal = !T.cartoes.lidos || tp.total === null ? '' : `\n\n🧮 Contas + cartões ${tp.rotulo}: ${brl(tp.total)}${tp.incompleto ? ` (incompleto: ${tp.motivos.join('; ')})` : ''}`
      + T.cartoes.foraDaJanela.map((x) => `\nFora desta soma: ${x.nome}, ${brl(x.valor)}, vence ${x.vence.slice(8)}/${x.vence.slice(5, 7)}.`).join('');
    if (!fp.contas.length) return `✅ Nenhuma conta em aberto nos próximos ${JANELA_DIAS} dias.` + nota + textoCartoes() + somaFinal;
    const atrasadas = fp.contas.filter((x) => x.vence < h);
    const total = fp.total === null ? 'não consigo somar (há conta sem valor)' : brl(fp.total);
    return `💸 Falta pagar (próximos ${JANELA_DIAS} dias, ${fp.rotulo})\n` + fp.contas.slice(0, 15).map((x) => `${x.n}. ${x.nome} — ${brl(x.valor)} (${x.vence.slice(8)}/${x.vence.slice(5, 7)})${x.vence < h ? ' ⚠️ atrasada' : x.vence === h ? ' ← hoje' : ''}`).join('\n')
      + `\nTotal: ${total}${atrasadas.length ? ` (${atrasadas.length} atrasada${atrasadas.length > 1 ? 's' : ''})` : ''}\nQuando pagar: *paguei N*.${nota}` + textoCartoes() + somaFinal;
  }

  /** Linha para o resumo da manhã: contas que vencem hoje/amanhã e as atrasadas. Vazio se não há nada. */
  function vencimentos(hoje = new Date()) {
    const h = diaISO(hoje), am = diaISO(new Date(hoje.getTime() + 86400000));
    const l = C.lanc.filter((x) => x.tipo === 'despesa' && !x.pago && !noCartao(x) && !casaPagaNoBanco(x) && x.data.slice(0, 7) >= h.slice(0, 7) && x.data <= am)
      .concat((lidos() ? lidos().lista : []).filter((c) => c.fechada && c.fechada.falta && c.fechada.vence <= am).map((c) => ({ nome: 'Fatura ' + c.nome, valor: c.fechada.falta, data: c.fechada.vence })))
      .sort((a, b) => a.data.localeCompare(b.data));
    if (!l.length) return '';
    return '💸 Contas: ' + l.slice(0, 6).map((x) => `${x.nome} ${brl(x.valor)} (${x.data < h ? 'atrasada' : x.data === h ? 'hoje' : 'amanhã'})`).join('; ') + (l.length > 6 ? ` e mais ${l.length - 6}` : '');
  }

  // ---------- baixa automática ----------
  const { mesLocal } = require('./fluxo');
  /** Conta de casa ↔ quem recebe no banco. O que não está aqui é aprendido quando a descrição traz a referência da conta junto (C.quemRecebe). */
  const RECEBE = [[/^(energia|luz|celesc)/, /celesc/], [/^agua/, /casan|catarinense de aguas/], [/^(net|internet|unifique)/, /unifique/], [/^financiamento$/, /cooperativa de credito|sicoob/, 0.05], [/^casa$/, /gci caixa|habitacao/]];
  /** Palavras que aparecem em qualquer conta e por isso não identificam nenhuma. */
  const GENERICAS = new Set(['conta', 'contas', 'casa', 'mes', 'mensal', 'cartao', 'cartoes', 'fatura', 'pagamento', 'pagamentos', 'parcela', 'parcelas', 'banco', 'boleto', 'pix', 'ted', 'doc', 'transf']);
  /** O que identifica a conta no extrato: a regra de quem recebe (Celesc, Casan...) ou as palavras da própria conta ("aluguel", "claudio"). */
  function identidade(l) {
    const k = norm(l.nome), r = RECEBE.find(([n]) => n.test(k));
    const palavras = r ? [] : k.split(/\s+/).filter((w) => /^[a-z]{4,}$/.test(w) && !GENERICAS.has(w));
    return { k, r, refs: palavras.map((w) => new RegExp('\\b' + w + '\\b')) };
  }
  /** O destinatário ou a referência sustenta o vínculo? C.quemRecebe só vale depois de aprendido com uma referência junto. */
  const sustenta = (id, s) => !!((id.r && id.r[1].test(s.d)) || (C.quemRecebe[id.k] && s.quem === C.quemRecebe[id.k]) || id.refs.some((re) => re.test(s.d)));
  const dm = (iso) => String(iso).slice(8, 10) + '/' + String(iso).slice(5, 7);
  /** Saída do banco pronta para comparar: valor, data, texto do vínculo e quem recebeu. */
  const saidaDe = (t) => ({ id: t.id, v: cent(Math.abs(Number(t.amount))), data: String(t.date).slice(0, 10), d: norm(t.description + ' ' + (((t.paymentData || {}).receiver || {}).name || '')), quem: norm(String(t.description || '').split('|').pop()), desc: String(t.description || '').slice(0, 40) });
  /** Aprende quem recebe a conta quando a descrição da saída traz a referência dela ("aluguel sirleia"). */
  function aprender(id, s) {
    if (id.r || !id.refs.length) return;
    const refs = new Set(id.k.split(/\s+/).filter((w) => /^[a-z]{4,}$/.test(w)));
    const nome = s.quem.split(/\s+/).filter((w) => w.length >= 3 && !refs.has(w) && !GENERICAS.has(w)).join(' ');
    if (nome.length >= 5 && nome !== C.quemRecebe[id.k]) C.quemRecebe[id.k] = nome;
  }
  /** Avisa o dono uma vez por combinação; se só sumiu candidato da lista, não repete a pergunta. */
  function avisarUmaVez(chave, tipo, ids, texto) {
    const d = (C.conciliacao = C.conciliacao || {}), antes = d[chave], ord = [...new Set(ids.map(String))].sort();
    if (antes && antes.t === tipo && ord.every((id) => (antes.ids || []).includes(id))) return false;
    d[chave] = { t: tipo, ids: ord, em: Date.now() };
    for (const k of Object.keys(d)) if (!(d[k] && d[k].em > Date.now() - 7 * 86400000)) delete d[k];
    salvarEstado();
    const esquece = () => { if (d[chave] && d[chave].ids === ord) { delete d[chave]; salvarEstado(); } };
    try {
      const p = enviar(texto);
      if (p && typeof p.catch === 'function') p.catch(esquece); // não foi entregue: tenta de novo na próxima leitura
    } catch { esquece(); return false; }
    return true;
  }
  /** Texto da dúvida: a conta fica em aberto e o dono decide com "paguei N". */
  function duvida(l, ss, tipo = 'valor') {
    const ops = ss.slice(0, 3).map((s) => `${dm(s.data)} ${brl(s.v)}${s.desc ? ` (${s.desc})` : ''}`).join('; ') + (ss.length > 3 ? ` e mais ${ss.length - 3}` : ''), fim = `. Se for ela, responda *paguei ${l.n}*.`;
    if (tipo === 'varias') return `⚠️ Não dei baixa em *${l.nome}* (${brl(l.valor)}): ${ss.length} saídas do banco podem ser ela — ${ops}${fim}`;
    if (tipo === 'compartilhada') return `⚠️ Não dei baixa em *${l.nome}* (${brl(l.valor)}): o pagamento de ${ops} também pode ser de outra conta${fim}`;
    return `⚠️ Não dei baixa em *${l.nome}* (${brl(l.valor)}): a saída de ${ops} tem o mesmo valor e data, mas não confirma que é esta conta${fim}`;
  }
  /**
   * Liga as contas do mês às saídas do banco. Só dá baixa quando o destinatário ou a referência da
   * conta sustenta o vínculo; valor e data iguais, sozinhos, não bastam. Com mais de uma saída
   * possível (ou mais de uma conta para a mesma saída), fica em aberto e avisa o dono.
   * Devolve só as que estavam em aberto.
   */
  function conciliar(trs, hoje = new Date()) {
    C.quemRecebe = C.quemRecebe || {};
    const mes = diaISO(hoje).slice(0, 7), usadas = new Set(C.lanc.map((l) => l.conciliado).filter(Boolean)), feitas = []; let mudou = false;
    const saidas = trs.filter((t) => t.id && t.contaTipo !== 'CREDIT' && (t.type === 'DEBIT' || (t.type !== 'CREDIT' && Number(t.amount) < 0)) && mesLocal(t.date) === mes && !usadas.has(t.id)).map(saidaDe);
    const abertas = doMes(mes).filter((x) => x.tipo === 'despesa' && !x.conciliado);
    const idents = new Map(abertas.map((l) => [l, identidade(l)])), candidatos = new Map(abertas.map((l) => [l, []])), porSaida = new Map();
    for (const l of abertas) {
      const id = idents.get(l), tol = (id.r && id.r[2]) || 0.6;
      for (const s of saidas) {
        if (usadas.has(s.id) || Math.abs(dias(l.data, s.data)) > 7 || Math.abs(s.v - l.valor) > l.valor * tol || !sustenta(id, s)) continue;
        candidatos.get(l).push(s); porSaida.set(s.id, (porSaida.get(s.id) || 0) + 1);
      }
    }
    for (const l of abertas) {
      const c = candidatos.get(l), chave = 'c' + (l.id || l.n);
      if (!c.length) { // valor e data iguais, mas nada confirma o vínculo: fica em aberto e pergunta uma vez
        const parecidas = saidas.filter((s) => !usadas.has(s.id) && Math.abs(dias(l.data, s.data)) <= 7 && Math.abs(s.v - l.valor) < 0.015);
        if (parecidas.length && !l.pago && avisarUmaVez(chave, 'v', parecidas.map((s) => s.id), duvida(l, parecidas, parecidas.length > 1 ? 'varias' : 'valor'))) mudou = true;
        continue;
      }
      if (c.length > 1 || c.some((s) => porSaida.get(s.id) > 1)) { // dois candidatos: não baixa sozinho
        for (const s of c) usadas.add(s.id);
        const tipo = c.length > 1 ? 'varias' : 'compartilhada';
        if (!l.pago && avisarUmaVez(chave, tipo === 'varias' ? 'a' : 'd', c.map((s) => s.id), duvida(l, c, tipo))) mudou = true;
        continue;
      }
      const s = c[0];
      usadas.add(s.id); mudou = true;
      if (Math.abs(s.v - l.valor) >= 0.005) { l.previsto = l.valor; l.valor = s.v; }
      l.conciliado = s.id; l.pagoEm = s.data; l.valorBanco = s.v; l.origem = 'banco';
      l.evidenciaBanco = { id: s.id, valor: s.v, data: s.data, desc: s.desc || null, em: Date.now() };
      if (!l.pago) { l.pago = true; feitas.push(l); }
      delete (C.conciliacao || {})[chave];
      aprender(idents.get(l), s);
    }
    if (mudou) salvarEstado();
    return feitas;
  }
  const jaConciliada = (id) => C.lanc.some((l) => l.conciliado === id);

  /** Última leitura válida, última tentativa e motivo de uma fonte do banco — saldo e faturas envelhecem separados. */
  function leituraBanco(qual, em) {
    const L = (estado.banco && estado.banco.leituras) || {}, x = L[qual] || {};
    return require('./procedencia').leituraDeFonte({ validaEm: Number(em) || Number(x.validaEm) || null, tentativaEm: x.tentativaEm, motivo: x.motivo });
  }
  const leiturasDoBanco = () => ({
    saldo: leituraBanco('saldo', estado.banco && estado.banco.saldos && estado.banco.saldos.em),
    faturas: leituraBanco('faturas', estado.banco && estado.banco.cartoes && estado.banco.cartoes.em),
    extrato: leituraBanco('extrato', Math.max(Number(estado.banco?.leituras?.extrato?.validaEm) || 0, Number(estado.banco?.ultimo) || 0) || null),
  });
  /** Contas de meses anteriores que ficaram em aberto: fora do disponível (mesma regra do "a pagar"), mas consultáveis. */
  function antigasEmAberto(mes = diaISO().slice(0, 7)) {
    const l = C.lanc.filter((x) => x.tipo === 'despesa' && !x.pago && !noCartao(x) && !ehPrestacaoCasa(x) && x.data.slice(0, 7) < mes);
    return { qtd: l.length, total: cent(l.reduce((a, x) => a + x.valor, 0)), entramNoDisponivel: false };
  }

  /**
   * Snapshot único do dinheiro de hoje. Distingue:
   * (A) disponível agora = saldo em conta corrente, sem reservas/limite/cartão;
   * (B) reservas (livres, vinculadas por ID, bloqueadas/ignoradas);
   * (D) compromissos brutos (contas do mês + casa + cartões pelo valor devido normalizado);
   * (E) margem após compromissos sem tocar nas reservas (pode ser negativa).
   * Garantia só é relacionada por ID de conta/cartão; nome parecido não prova vínculo.
   */
  function livre(p = doPainel()) {
    const s = estado.banco && estado.banco.saldos; if (!s) return null;
    const k = p.cartoes;
    const contasConsideradas = (p.aPagar || []).filter((x) => String(x.data || '').slice(0, 7) === p.mes);
    const abertas = cent(contasConsideradas.reduce((a, x) => a + (Number(x.valor) || 0), 0));
    // A prestação da casa já vem na lista de contas; só entra por fora quando o contrato a mostra e não há lançamento dela na lista.
    const casaNaLista = !!(k && k.casa) && k.casa.n != null && contasConsideradas.some((x) => x.n === k.casa.n);
    const casaPorFora = !!(k && k.casa && !k.casa.paga) && !casaNaLista, casa = casaPorFora ? cent(Number(k.casa.valor) || 0) : 0;
    const cartoesLista = (k && Array.isArray(k.lista)) ? k.lista : [];
    const parcelasDo = (c) => Array.isArray(c.parcelas) && c.parcelas.length ? c.parcelas : ((k && Array.isArray(k.parcelas)) ? k.parcelas.filter((x) => x && x.cartao === c.nome) : []);
    const dueCard = (c) => {
      if (Number.isFinite(Number(c.valorPagar)) && c.valorPagar !== null && c.valorPagar !== undefined) return cent(Number(c.valorPagar));
      if (Number.isFinite(Number(c.totalDevido)) && c.totalDevido !== null && c.totalDevido !== undefined) return cent(Number(c.totalDevido));
      return cent(Math.max(0, Number(c.aVista) || 0) + parcelasDo(c).reduce((a, x) => a + (Number(x.valor) || 0), 0) + (c.fechada ? Number(c.fechada.falta) || 0 : 0));
    };
    const temTotalDevido = k && k.totalDevido !== null && k.totalDevido !== undefined && Number.isFinite(Number(k.totalDevido));
    const cartoesDue = !k ? 0 : temTotalDevido ? cent(Number(k.totalDevido))
      : (k.total !== null && k.total !== undefined) || (k.totalParcelas !== null && k.totalParcelas !== undefined)
        ? cent((Number(k.total) || 0) + (Number(k.totalParcelas) || 0))
        : cent(cartoesLista.reduce((a, c) => a + dueCard(c), 0));
    const brutos = cent(abertas + casa + cartoesDue);
    const contasLista = (Array.isArray(s.contas) ? s.contas : []).map((c) => ({ id: c.id || null, nome: String(c.nome || c.name || 'Conta'), valor: c && c.valor !== null && c.valor !== undefined && c.valor !== '' && Number.isFinite(Number(c.valor)) ? cent(Number(c.valor)) : null }));
    const reservasLista = (Array.isArray(s.guardado) ? s.guardado : []).map((g) => ({ id: g.id == null ? null : String(g.id), nome: String(g.nome || 'Reserva'), valor: cent(Number(g.valor) || 0), bloqueado: !!(g.bloqueado || g.indisponivel || g.disponivel === false || /bloque|indispon/i.test(String(g.estado || g.status || ''))), ignorado: !!(g.ignorado || g.ignorar || /ignor/i.test(String(g.estado || g.status || ''))), cartaoId: g.cartaoId == null ? null : String(g.cartaoId) }));
    // Vínculo de garantia só por identificador estável, nunca por prefixo de nome.
    const cartaoIdsDoVinculo = (c) => [c.id, c.accountId, c.contaId, c.cartaoId].filter((x) => x != null).map(String);
    const garantidos = reservasLista.map((g) => {
      const meus = cartoesLista.filter((c) => {
        const ids = cartaoIdsDoVinculo(c);
        return g.id !== null && ids.includes(g.id) || g.cartaoId !== null && (ids.includes(g.cartaoId) || String(c.id || '') === g.cartaoId);
      });
      const fatura = cent(meus.reduce((a, c) => a + dueCard(c), 0));
      const vinculoConfirmado = meus.length > 0 && !g.ignorado;
      const cobertura = vinculoConfirmado && !g.bloqueado ? cent(Math.min(g.valor, fatura)) : vinculoConfirmado ? cent(Math.min(g.valor, fatura)) : 0;
      return {
        ...g, fatura, vinculoConfirmado, cobertura,
        estadoReserva: g.ignorado ? 'ignorada' : g.bloqueado ? 'indisponivel' : fatura > 0 ? 'vinculada' : 'livre',
        livre: g.bloqueado || g.ignorado ? 0 : cent(Math.max(0, g.valor - fatura)),
        // campo legado informativo: quanto falta da fatura além da reserva
        restanteFatura: cent(Math.max(0, fatura - g.valor)),
      };
    });
    // A definição de saldo livre, reservas, patrimônio e margem vive só em saldo-livre.js (centavos inteiros).
    const S = require('./saldo-livre').calcularSaldo({ contas: contasLista, totalInformado: s.total == null ? null : Number(s.total), reservas: garantidos, totalGuardadoInformado: s.totalGuardado == null ? null : Number(s.totalGuardado), compromissosBrutos: brutos });
    const R = S.reais, conta = R.conta, saldoParcial = S.parcial;
    const guardado = R.reservas, guardadoLivre = R.reservasLivres, reservasBloqueadas = R.reservasIndisponiveis, reservasIgnoradas = R.reservasIgnoradas;
    const cobertas = R.cobertos, disponivel = R.patrimonio, margem = R.margem, margemComGarantia = R.margemComGarantia, compromissoLiquidoEmConta = R.compromissoLiquido;
    const aReceber = cent((p.aReceber || []).reduce((a, x) => a + (Number(x.valor) || 0), 0));
    const antigas = antigasEmAberto(p.mes);
    const vencidasMes = contasConsideradas.filter((x) => String(x.data || '') < diaISO(new Date()));
    return {
      em: s.em, status: saldoParcial ? 'parcial' : 'ok', conta, contas: contasLista.filter((c) => c.valor === null || Math.abs(c.valor) >= 0.005),
      reservas: reservasLista, guardado, guardados: garantidos, reservasLivres: guardadoLivre,
      reservasBloqueadas, reservasIgnoradas, reservasVinculadas: R.reservasVinculadas, reservasIndisponiveis: R.reservasIndisponiveis, patrimonio: disponivel, centavos: S.centavos,
      abertas: cent(abertas + casa), cartoes: cartoesDue, compromissosBrutos: brutos,
      cobertosPorGarantia: cobertas, compromissoLiquidoEmConta,
      livre: margem, margemAposCompromissos: margem, margemComGarantia, disponivelAgora: conta,
      principal: { rotulo: 'Disponível agora', valor: conta, definicao: 'saldo em conta corrente, sem reservas, limite ou cartão', status: conta === null ? 'indisponivel' : saldoParcial ? 'parcial' : 'ok' },
      metricas: {
        saldo_conta_corrente: { valor: conta, status: conta === null ? 'indisponivel' : saldoParcial ? 'parcial' : 'ok' },
        reservas: { valor: guardado, status: 'ok' },
        reservas_livres: { valor: guardadoLivre, status: 'ok' },
        reservas_vinculadas: { valor: R.reservasVinculadas, status: 'ok' },
        reservas_indisponiveis: { valor: R.reservasIndisponiveis, status: 'ok' },
        patrimonio_caixa_reservas: { valor: disponivel, status: disponivel === null ? 'indisponivel' : saldoParcial ? 'parcial' : 'ok' },
        compromissos_brutos: { valor: brutos, status: 'ok' },
        cobertos_por_garantia: { valor: cobertas, status: 'ok' },
        margem_apos_compromissos: { valor: margem, status: margem === null ? 'indisponivel' : saldoParcial ? 'parcial' : 'ok' },
        margem_com_garantia: { valor: margemComGarantia, status: margemComGarantia === null ? 'indisponivel' : saldoParcial ? 'parcial' : 'ok' },
      },
      snapshot: { id: [s.em || 'sem-saldo', conta, guardado, k ? k.em || 'sem-faturas' : 'sem-cartoes'].join('|'), asOf: { saldo: s.em || null, faturas: k ? k.em || null : null }, estado: { saldo: leiturasDoBanco().saldo.estado, faturas: leiturasDoBanco().faturas.estado }, versao: 1 },
      // A lista nasce dos mesmos registros usados nesta execução do cálculo.
      detalheCompromissos: (() => {
        const itens = contasConsideradas.map((x) => ({ tipo: 'conta', nome: x.nome, valor: x.valor, vence: x.data, origem: x.origem, n: x.n }));
        if (casaPorFora) itens.push({ tipo: 'casa', nome: 'Prestação do financiamento da casa', valor: casa, vence: null, n: k.casa.n });
        const parcelasItens = [];
        for (const c of cartoesLista) {
          const devido = dueCard(c);
          if (devido > 0 || c.aVista < 0) {
            if (c.aVista != null && Number(c.aVista) !== 0) itens.push({ tipo: 'fatura_aberta', nome: c.nome, valor: Math.max(0, Number(c.aVista) || 0), vence: c.vence || null });
            if (c.fechada && c.fechada.falta) itens.push({ tipo: 'fatura_fechada', nome: c.nome, valor: c.fechada.falta, vence: c.fechada.vence || null });
            const propria = Array.isArray(c.parcelas) && c.parcelas.length > 0;
            const parc = propria ? parcelasDo(c).reduce((a, x) => a + (Number(x.valor) || 0), 0) : 0;
            if (parc) parcelasItens.push({ tipo: 'parcela', nome: 'Parcelas do ciclo ' + c.nome, cartao: c.nome, valor: parc, vence: c.vence || null });
          }
        }
        // Parcelas globais sem cartão correspondente na lista continuam no detalhamento.
        if (k) for (const x of k.parcelas || []) {
          if (cartoesLista.some((c) => c.nome === x.cartao && Array.isArray(c.parcelas) && c.parcelas.length)) continue;
          parcelasItens.push({ tipo: 'parcela', nome: x.nome, cartao: x.cartao || null, valor: x.valor, numero: x.numero, parcelas: x.total, vence: (k.lista || []).find((c) => c.nome === x.cartao)?.vence || null });
        }
        itens.push(...parcelasItens);
        const total = brutos;
        const somaItens = cent(itens.reduce((s, x) => s + (Number(x.valor) || 0), 0));
        const diferenca = cent(total - somaItens);
        // Total pronto de "Faturas e parcelas a pagar" (o painel só mostra). Sem leitura dos cartões ou com item sem valor: null, nunca zero.
        const doCartaoItens = itens.filter((x) => ['fatura_aberta', 'fatura_fechada', 'parcela'].includes(x.tipo));
        const totalFaturasParcelas = k && doCartaoItens.every((x) => x.valor !== null && x.valor !== undefined && x.valor !== '' && Number.isFinite(Number(x.valor)))
          ? cent(doCartaoItens.reduce((s, x) => s + Number(x.valor), 0)) : null;
        return { mes: p.mes, itens, total, somaItens, diferenca, confere: diferenca === 0, cartoesLidos: !!k, totalFaturasParcelas, recorteFaturasParcelas: 'faturas abertas, fechadas e parcelas do ciclo' };
      })(),
      composicao: {
        saldo: { emConta: conta, guardado, guardadoLivre, total: disponivel, disponivelAgora: conta },
        compromisso: { contasEmAberto: cent(abertas + casa), faturas: cartoesDue, cobertosPorGarantia: cobertas, liquidoEmConta: compromissoLiquidoEmConta, total: brutos },
        previsao: { aReceber, entraNoDisponivel: false },
      },
      antigas, leituras: leiturasDoBanco(),
      vencidas: vencidasMes.map((x) => ({ nome: x.nome, valor: x.valor, vence: x.data })),
    };
  }
  /**
   * O mês que vem: parte do que ele tem hoje, tira o que falta pagar neste mês, soma o que deve entrar e tira as contas e as faturas.
   * As faturas são as abertas agora, então mudam a cada leitura do banco. noRitmo = se ele seguir gastando no cartão como neste ciclo.
   */
  function projecao(hoje = new Date()) {
    const HSP = require('./hora-sp'), h = HSP.dia(hoje), p = doPainel(hoje), v = livre(p), k = p.cartoes, mes = p.mes, pm = p.proximo.mes; if (!v || v.conta === null) return null;
    const { somaMeses } = require('./cartoes'), soma = (l) => cent(l.reduce((s, x) => s + (Number(x.valor) || 0), 0)), curto = (x) => ({ n: x.n, nome: x.nome, valor: x.valor, data: x.data, origem: origemDe(x), recorrencia: regraDe(x), ...(x.folha ? { folha: x.folha } : {}) }), ord = (a, b) => String(a.data).localeCompare(String(b.data));
    const doProx = doMes(pm).map(visto).filter((x) => !x.pago).sort(ord), proventos = (p.proventos ? p.proventos.itens : []).filter((x) => x.tipo !== 'salario').map((x) => ({ nome: x.nome, valor: x.valor, data: x.data, origem: 'previsto', situacao: x.situacao || 'previsão' })),
      entra = [...doProx.filter((x) => x.tipo === 'entrada').map(curto), ...proventos.filter((x) => x.data.slice(0, 7) === pm)].sort(ord), contas = doProx.filter((x) => x.tipo === 'despesa').map(curto);
    const faltaMes = (p.aPagar || []).filter((x) => String(x.data).slice(0, 7) === mes).map((x) => ({ n: x.n, nome: x.nome, valor: x.valor, data: x.data, vence: x.data, origem: 'compromisso' }));
    if (k && k.casa && !k.casa.paga && !(k.casa.n != null && faltaMes.some((x) => x.n === k.casa.n))) faltaMes.push({ nome: 'Casa', valor: k.casa.valor, data: null, vence: null, origem: 'compromisso' });
    const faturas = [], vencidasFaturas = []; let aMais = 0;
    const parcelasDe = (c) => Array.isArray(c.parcelas) && c.parcelas.length ? c.parcelas : ((k && k.parcelas) || []).filter((x) => x && x.cartao === c.nome);
    const explicitCard = (c) => !!(c.valores && c.valores.faturaAberta && c.valores.faturaAberta.origem === 'explicito' || c.conferencia && c.conferencia.origem === 'explicito');
    const cicloAtual = (c) => cent(Math.max(0, c.aVista == null ? 0 : Number(c.aVista) || 0) + soma(parcelasDe(c)));
    const jaFatura = new Set();
    for (const c of k ? k.lista || [] : []) {
      const parc = parcelasDe(c), daqui = c.vence && String(c.vence).slice(0, 7) === mes;
      if (c.fechada && Number(c.fechada.falta) > 0) {
        const venc = c.fechada.vence || null, alvo = venc && String(venc).slice(0, 7) <= mes ? faltaMes : faturas;
        alvo.push({ nome: 'Fatura ' + c.nome, valor: cent(Number(c.fechada.falta) || 0), vence: venc, data: venc, origem: 'compromisso', tipo: 'fechada', estimada: false, explicita: true });
        if (venc && String(venc).slice(0, 7) < mes) vencidasFaturas.push({ nome: c.nome, valor: cent(Number(c.fechada.falta) || 0), vence: venc });
        jaFatura.add((c.nome || '') + '|fechada|' + (venc || ''));
      }
      const atual = cicloAtual(c);
      if (daqui) {
        if (atual) faltaMes.push({ nome: 'Fatura ' + c.nome, valor: atual, vence: c.vence, data: c.vence, origem: 'compromisso', tipo: 'aberta', estimada: !explicitCard(c) });
        const seguem = soma(parc.filter((x) => (Number(x.faltam) || 1) > 1));
        const vencProx = somaMeses(c.vence, 1), chave = (c.nome || '') + '|seguem|' + vencProx;
        if (!jaFatura.has(chave) && (seguem > 0 || explicitCard(c))) { faturas.push({ nome: c.nome, valor: seguem, compras: 0, parcelas: seguem, vence: vencProx, data: vencProx, origem: 'compromisso', tipo: 'estimada', estimada: true }); jaFatura.add(chave); }
      } else if (c.vence && String(c.vence).slice(0, 7) > mes) {
        const chave = (c.nome || '') + '|aberta|' + c.vence;
        if (!jaFatura.has(chave)) { faturas.push({ nome: c.nome, valor: atual, compras: c.aVista, parcelas: soma(parc), vence: c.vence, data: c.vence, fecha: c.fecha || null, origem: 'compromisso', tipo: explicitCard(c) ? 'explicita' : 'estimada', estimada: !explicitCard(c), explicita: explicitCard(c) }); jaFatura.add(chave); }
      } else if (c.vence && String(c.vence).slice(0, 7) < mes && atual) {
        vencidasFaturas.push({ nome: c.nome, valor: atual, vence: c.vence });
      } else if (!c.vence) {
        const chave = (c.nome || '') + '|semvenc|' + mes;
        if (!jaFatura.has(chave)) faturas.push({ nome: c.nome, valor: atual, compras: c.aVista, parcelas: soma(parc), vence: null, data: null, fecha: c.fecha || null, origem: 'compromisso', tipo: 'estimada', estimada: true, explicita: false });
      }
      const fecha = c.fecha; if (fecha && fecha > h && Number(c.aVista) > 0) aMais += Number(c.aVista) / Math.max(5, dias(h, somaMeses(fecha, -1))) * dias(fecha, h);
    }
    // Faturas vencidas de cartão não somem na virada: aparecem no grupo próprio e ficam no saldo conservador.
    const entraMes = [...(p.aReceber || []), ...proventos.filter((x) => x.data.slice(0, 7) === mes)].map((x) => ({ nome: x.nome, valor: x.valor, data: x.data, origem: 'previsao' }));
    const disponivel = v.conta, reservas = v.guardado || 0;
    const vencidas = [
      ...(p.atrasadas || []).map((x) => ({ tipo: 'conta', nome: x.nome, valor: x.valor, vence: x.data })),
      ...vencidasFaturas.map((x) => ({ tipo: 'fatura', nome: x.nome, valor: x.valor, vence: x.vence })),
    ];
    const t = { entra: soma(entra), contas: soma(contas), cartoes: soma(faturas), faltaMes: soma(faltaMes), entraMes: soma(entraMes), vencidas: soma(vencidas) };
    const doMesSo = cent(t.entra - t.contas - t.cartoes), saldo = cent(disponivel + t.entraMes - t.faltaMes + doMesSo);
    const saldoConservador = cent(saldo - t.vencidas);
    aMais = Math.round(aMais);
    // Agenda em grupos que não somam o mesmo item duas vezes: cada compromisso cai no primeiro grupo do seu vencimento.
    const fimMes = HSP.ultimoDiaDoMes(mes), limite30 = HSP.somarDias(h, 30), itensAgenda = [];
    for (const x of vencidas) itensAgenda.push({ ...x, grupo: 'vencidas' });
    for (const x of p.aPagar || []) {
      const d = String(x.data || '');
      if (d.slice(0, 7) === mes && d >= h) itensAgenda.push({ tipo: 'conta', nome: x.nome, valor: x.valor, vence: d, grupo: d <= fimMes ? 'ateFimMes' : d <= limite30 ? 'proximos30' : 'depois30' });
    }
    for (const x of faltaMes) if (x.vence && String(x.vence).slice(0, 7) === mes && x.vence >= h) itensAgenda.push({ tipo: 'fatura', nome: x.nome, valor: x.valor, vence: x.vence, grupo: 'ateFimMes' });
    for (const x of faturas) if (x.vence && x.vence.slice(0, 7) > mes) itensAgenda.push({ tipo: 'fatura', nome: x.nome, valor: x.valor, vence: x.vence, grupo: x.vence.slice(0, 7) === pm ? 'proximoMes' : x.vence <= limite30 ? 'proximos30' : 'depois30' });
    for (const x of contas) if (x.data) itensAgenda.push({ tipo: 'conta', nome: x.nome, valor: x.valor, vence: x.data, grupo: x.data.slice(0, 7) === pm ? 'proximoMes' : x.data <= limite30 ? 'proximos30' : 'depois30' });
    const agenda = {
      timezone: 'America/Sao_Paulo', hoje: h, competencia: 'data da compra/obrigação', vencimento: 'data de pagamento', caixa: 'data de liquidação',
      asOf: { saldo: v.em || null, faturas: k ? k.em || null : null, fontes: v.leituras || null },
      hojeEfetivo: { valor: disponivel, definicao: 'saldo em conta corrente agora' },
      vencidas: { itens: itensAgenda.filter((x) => x.grupo === 'vencidas'), total: cent(itensAgenda.filter((x) => x.grupo === 'vencidas').reduce((s, x) => s + x.valor, 0)) },
      ateFimMes: { itens: itensAgenda.filter((x) => x.grupo === 'ateFimMes'), total: cent(itensAgenda.filter((x) => x.grupo === 'ateFimMes').reduce((s, x) => s + x.valor, 0)) },
      proximos30: { itens: itensAgenda.filter((x) => x.grupo === 'proximos30'), total: cent(itensAgenda.filter((x) => x.grupo === 'proximos30').reduce((s, x) => s + x.valor, 0)) },
      proximoMes: { mes: pm, itens: itensAgenda.filter((x) => x.grupo === 'proximoMes'), total: cent(itensAgenda.filter((x) => x.grupo === 'proximoMes').reduce((s, x) => s + (Number(x.valor) || 0), 0)) },
    };
    return {
      mes: pm, mesAtual: mes, hoje: h, em: v.em, cartoesEm: k ? k.em : null,
      disponivel, reservas, faltaMes, entraMes, entra, contas, faturas, vencidas, vencidasFaturas, totais: t, doMes: doMesSo, saldo,
      saldoConservador, agenda, calendario: { competencia: 'data da compra/obrigação', vencimento: 'data de pagamento', caixa: 'data de liquidação', asOf: agenda.asOf, timezone: 'America/Sao_Paulo' },
      // a mesma separação do "livre": saldo em conta, reservas separadas, compromisso já conhecido e previsão
      composicao: {
        saldo: { disponivel, total: disponivel, emConta: v.conta, guardado: reservas, guardadoLivre: v.reservasLivres || 0, patrimonio: v.patrimonio },
        compromisso: { faltaMes: t.faltaMes, faturas: t.cartoes, vencidas: t.vencidas, total: cent(t.faltaMes + t.cartoes) },
        previsao: { entraMes: t.entraMes, entra: t.entra, contas: t.contas, doMes: doMesSo, saldo },
      },
      antigas: v.antigas, semDados: doProx.length === 0, leituras: v.leituras,
      noRitmo: aMais >= 1 ? { aMais, cartoes: cent(t.cartoes + aMais), saldo: cent(saldo - aMais) } : null,
    };
  }
  /** Sem saldo lido: se houve tentativa e ela falhou, diz quando e por quê. */
  function avisoSemSaldo() {
    const x = leiturasDoBanco().saldo;
    return x.motivo ? `\n⚠️ Última leitura do saldo falhou${x.tentativaEm ? ` em ${quandoDe(x.tentativaEm)}` : ''}: ${x.motivo}.` : '';
  }
  const lidoEm = (x, plural = false) => (x.validaEm ? `${plural ? 'lidas' : 'lido'} em ${quandoDe(x.validaEm)}, ${idadeDe(x.validaEm)}` : 'sem leitura registrada');
  const leituraFalhou = (rotulo, x) => (x.motivo ? `\n⚠️ Última leitura ${rotulo} falhou${x.tentativaEm ? ` em ${quandoDe(x.tentativaEm)}` : ''}: ${x.motivo}.` : '');
  /** A aba "Próximo mês" do painel em poucas linhas (menu do número de avisos). */
  function textoProjecao(hoje = new Date()) {
    const p = projecao(hoje); if (!p) return '🏦 Ainda não li o saldo do banco. Tente em alguns minutos.' + avisoSemSaldo();
    const t = p.totais, sinal = (x) => (x < 0 ? '🔴 -' : '🟢 +') + brl(Math.abs(x)), nomes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    const nome = nomes[Number(p.mes.slice(5)) - 1];
    return `🔮 *${nome[0].toUpperCase() + nome.slice(1)}*${p.semDados ? `\nNenhuma conta ou entrada lançada para ${nome}.` : ''}\nEntra (previsão): 🟢 +${brl(t.entra)}${p.entra.some((x) => x.folha || x.situacao) ? ` (${p.entra.map((x) => `${x.nome} ${brl(x.valor)}`).join(', ')})` : ''}\nContas (previsão): 🔴 -${brl(t.contas)}\nCartões até agora (compromisso, faturas ${lidoEm(p.leituras.faturas, true)}): 🔴 -${brl(t.cartoes)}\nSó o mês (previsão): ${sinal(p.doMes)}\n\nDisponível hoje (saldo ${lidoEm(p.leituras.saldo)}): ${sinal(p.disponivel)}${t.faltaMes ? `\nAinda falta pagar este mês (compromisso): 🔴 -${brl(t.faltaMes)}` : ''}${t.entraMes ? `\nAinda entra este mês (previsão): 🟢 +${brl(t.entraMes)}` : ''}\n*Saldo no fim do mês que vem (previsão): ${sinal(p.saldo)}*${p.noRitmo ? `\nSe os cartões seguirem neste ritmo (previsão): ${sinal(p.noRitmo.saldo)}` : ''}${p.antigas.qtd ? `\nContas de meses anteriores em aberto: ${brl(p.antigas.total)} (${p.antigas.qtd}) — não entram no disponível.` : ''}${leituraFalhou('do saldo', p.leituras.saldo)}${leituraFalhou('das faturas', p.leituras.faturas)}`;
  }
  function textoLivre() {
    const p = doPainel(), v = livre(p); if (!v) return '🏦 Ainda não li o saldo do banco. Tente em alguns minutos.' + avisoSemSaldo();
    const TP = require('./totais-painel'), pode = TP.frasePodeGastar(TP.calcularTotais(estado, new Date(), { contasPainel: p, livre: v })); // a mesma conta do painel
    const l = v.leituras, din = (n) => n === null || n === undefined ? 'não disponível (leitura parcial)' : brl(n);
    const reservas = v.guardados.map((g) => `\nReserva ${g.nome}${g.estadoReserva !== 'livre' ? ` (${g.estadoReserva})` : ''}${g.fatura ? `, fatura vinculada ${brl(g.fatura)}` : ''}: ${brl(g.valor)}`).join('');
    const garantia = v.cobertosPorGarantia ? `\nGarantia vinculada por ID cobre ${brl(v.cobertosPorGarantia)}: margem alternativa ${din(v.margemComGarantia)} (explicativa, sem assumir resgate).` : '';
    return `💵 *Disponível agora: ${din(v.disponivelAgora)}*\nEm conta corrente (saldo ${lidoEm(l.saldo)}): ${din(v.conta)}\nCompromissos deste mês: -${brl(v.compromissosBrutos)} (contas ${brl(v.abertas)}, cartões ${brl(v.cartoes)}; faturas ${lidoEm(l.faturas, true)})\nMargem após compromissos, sem tocar nas reservas: ${din(v.margemAposCompromissos)}${v.status === 'parcial' ? '\n⚠️ Leitura parcial: há saldo de conta não informado.' : ''}${v.guardado ? `\nReservas (separadas, não são saldo livre): ${brl(v.guardado)}${reservas}` : ''}${garantia}${v.composicao.previsao.aReceber ? `\nA receber (previsão, não entra no disponível): ${brl(v.composicao.previsao.aReceber)}` : ''}${v.antigas.qtd ? `\nContas de meses anteriores em aberto: ${brl(v.antigas.total)} (${v.antigas.qtd}) — não entram no disponível.` : ''}${leituraFalhou('do saldo', l.saldo)}${leituraFalhou('das faturas', l.faturas)}${pode ? '\n\n' + pode : ''}`;
  }

  /**
   * O vigia do banco achou uma saída: só marca a conta como paga quando o destinatário ou a
   * referência sustenta o vínculo. Saída do cartão nunca dá baixa; com mais de uma conta
   * possível, nenhuma é baixada (a conciliação do mês avisa o dono).
   * t = transação do banco ({ description, contaTipo, paymentData }); também aceita só a descrição.
   */
  function casar(valor, data, t = {}) {
    C.quemRecebe = C.quemRecebe || {};
    const info = typeof t === 'string' ? { description: t } : (t || {});
    if (info.contaTipo === 'CREDIT') return null; // compra ou pagamento no cartão não pagou a conta
    const s = { v: cent(Math.abs(Number(valor))), data: String(data).slice(0, 10), d: norm(info.description + ' ' + (((info.paymentData || {}).receiver || {}).name || '')), quem: norm(String(info.description || '').split('|').pop()) };
    const cands = C.lanc.filter((l) => l.tipo === 'despesa' && !l.pago && Math.abs(l.valor - valor) < 0.015 && Math.abs(dias(l.data, data)) <= 7 && !noCartao(l) && sustenta(identidade(l), s));
    if (cands.length !== 1) return null;
    const c = cands[0];
    c.pago = true; salvarEstado();
    return c;
  }

  /** Repete no mês atual os lançamentos do mês passado que ainda não existem (como o botão do app). */
  function copiarMes(hoje = new Date()) {
    const atual = diaISO(hoje).slice(0, 7), ant = dataNoMes(hoje.getFullYear(), hoje.getMonth() - 1, 1).slice(0, 7);
    const nomes = new Set(doMes(atual).map((l) => l.tipo + '|' + norm(l.nome)));
    let k = 0;
    for (const l of doMes(ant)) {
      if (nomes.has(l.tipo + '|' + norm(l.nome)) || l.parcelaTotal || (!integracaoDe(l) && ['encerrada','avulsa'].includes((C.regrasRecorrencia || {})[chaveRec(l)]))) continue;
      C.lanc.push({ ...l, id: 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq, data: dataNoMes(hoje.getFullYear(), hoje.getMonth(), Number(l.data.slice(8))), ...nova_, estimado: l.tipo === 'despesa' });
      k += 1;
    }
    if (k) salvarEstado();
    return k;
  }

  // ---------- financiamento da casa (lido do banco pela Pluggy) ----------
  const ehPrestacaoCasa = (l) => l.tipo === 'despesa' && (norm(l.nome) === 'casa' || /(prestacao|financiamento) (da )?casa|imovel|habitacional/.test(norm(l.nome)));
  /** O contrato da casa entre os lidos do banco: pelo nome, ou o único que existe. */
  const contratoDaCasa = () => { const fins = Object.values(C.fin || {}); return fins.find((f) => /casa|imovel|habitacional/.test(norm(f.nome || ''))) || (fins.length === 1 ? fins[0] : null); };
  /** O contrato mostra a prestação deste mês paga, mesmo que o lançamento ainda não tenha sido marcado: não falta pagar. */
  function casaPagaNoBanco(l) {
    const f = ehPrestacaoCasa(l) ? contratoDaCasa() : null;
    return !!f && (f.pagamentos || []).some((p) => p && !p.extra && String(p.data).slice(0, 7) === l.data.slice(0, 7));
  }

  /** Lê TODOS os contratos; cada um preserva sua leitura. Só o contrato da casa acerta a conta "Casa" do mês. */
  async function atualizarFin() {
    if (!financiamentos) return null;
    const lista = await financiamentos();
    if (!lista.length) return null;
    C.fin = C.fin || {};
    const agora = Date.now(), resultados = [], usados = new Set();
    for (const f of lista) {
      const ant = C.fin[f.id];
      C.fin[f.id] = { ...f, atualizadoEm: agora, ultimaLeituraEm: agora };
      const ult = (f.pagamentos || []).find((p) => !p.extra) || (f.pagamentos || [])[0];
      let acertou = '';
      const contratoCasa = /casa|imovel|habitacional|financiamento/i.test(norm(f.nome || '')) || lista.length === 1;
      if (ult && contratoCasa) {
        const mes = ult.data.slice(0, 7);
        const doMesCasa = C.lanc.find((l) => ehPrestacaoCasa(l) && l.data.slice(0, 7) === mes && !usados.has(l.n));
        if (doMesCasa) {
          usados.add(doMesCasa.n);
          if (doMesCasa.pago) doMesCasa.valor = ult.valor; // marcada à mão com o valor antigo
          else { doMesCasa.pago = true; doMesCasa.valor = ult.valor; acertou = ` A conta "${doMesCasa.nome}" de ${mes.slice(5)}/${mes.slice(0, 4)} ficou como paga.`; }
        }
        for (const l of C.lanc) if (ehPrestacaoCasa(l) && !l.pago && l.data.slice(0, 7) > mes) l.valor = ult.valor; // estimativa
      }
      resultados.push({ f: C.fin[f.id], ant, ult, acertou, mudou: !!ant && (ant.pagas !== f.pagas || ant.saldoDevedor !== f.saldoDevedor) });
    }
    salvarEstado();
    const r = resultados[0] || null;
    if (!r) return null;
    return { ...r, contratos: C.fin, novo: !r.ant, totalContratos: resultados.length, atualizados: resultados };
  }

  function textoFin() {
    const lista = Object.values(C.fin || {});
    if (!lista.length) return '';
    return lista.map((f) => {
      const ult = f.pagamentos && (f.pagamentos.find((p) => !p.extra) || f.pagamentos[0]);
      const contrato = f.contratoEm ? ` em ${f.contratoEm.split('-').reverse().join('/')}` : '';
      const leitura = f.ultimaLeituraEm || f.atualizadoEm;
      return `🏠 ${f.nome}\nSaldo devedor: ${f.saldoDevedor == null ? 'não informado' : brl(f.saldoDevedor)}\nParcelas: ${f.pagas} pagas de ${f.total}; faltam ${f.aVencer}${f.atrasadas ? ` (⚠️ ${f.atrasadas} em atraso)` : ''}\n${ult ? `Última parcela: ${brl(ult.valor)} em ${dm(ult.data)}\n` : ''}Contrato de ${f.valorContrato == null ? 'valor não informado' : brl(f.valorContrato)}${contrato}, termina em ${f.fimEm ? f.fimEm.slice(5, 7) + '/' + f.fimEm.slice(0, 4) : 'data não informada'}.\n(Leitura do contrato ${leitura ? new Date(leitura).toLocaleDateString('pt-BR') : 'sem data'}; a ponte relê sozinha, no máximo uma vez por dia.)`;
    }).join('\n\n');
  }

  /** Relê no máximo a cada 20 h, de dia. Só avisa quando algo mudou (uma parcela nova paga). */
  /** Faturas de energia (Celesc) que chegam por e-mail: só a unidade 4.227.202.011-77 (Bela Aliança); as demais não são suas. Lança o valor real na conta do mês. */
  function lancarFatura(f) {
    C.faturasNomes = C.faturasNomes || {};
    if (!C.faturasNomes[f.unidade]) {
      const rua = (f.endereco.match(/^[^-]*/) || [''])[0].replace(/\d+.*$/, '').trim().split(/\s+/).slice(0, 2).join(' ');
      C.faturasNomes[f.unidade] = Object.keys(C.faturasNomes).length ? `Energia (${rua || f.unidade})` : 'Energia';
    }
    const nome = C.faturasNomes[f.unidade], ym = f.venc.slice(0, 7);
    const alvo = C.lanc.find((l) => l.tipo === 'despesa' && !l.pago && l.data.slice(0, 7) === ym && (l.nome === nome || (nome === 'Energia' && /^(energia|luz|celesc)/i.test(l.nome))));
    if (alvo) { const antes = alvo.valor; if (Math.abs(antes - f.valor) >= 0.005) alvo.previsto = antes; alvo.valor = f.valor; alvo.data = f.venc; alvo.daFatura = true; salvarEstado(); return { nome: alvo.nome, atualizou: true, antes }; }
    const l = { id: 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq, tipo: 'despesa', nome, valor: f.valor, data: f.venc, categoria: 'Contas fixas', pago: false, daFatura: true, serieId: null, diaFixo: null, fixo: false };
    C.lanc.push(l); salvarEstado(); return { nome, atualizou: false, n: l.n };
  }
  /** Consumo de energia por fatura: histórico curto para ver a tendência; fatura sem kWh entra só com o valor. */
  function registrarEnergia(f) {
    const ref = f.ref || f.venc.slice(0, 7);
    const lista = (Array.isArray(C.energia) ? C.energia : []).filter((x) => x && x.ref !== ref);
    lista.push({ ref, venc: f.venc, valor: f.valor, kwh: Number.isFinite(f.consumo) ? f.consumo : null });
    C.energia = lista.sort((a, b) => String(a.ref).localeCompare(String(b.ref))).slice(-24);
  }
  function historicoEnergia() {
    return (Array.isArray(C.energia) ? C.energia : []).map((x) => ({ ...x }));
  }
  async function lerFaturas() {
    if (!emails) return [];
    C.faturasVistas = C.faturasVistas || [];
    const lista = await emails('from:celesc-fatura@celesc.com.br newer_than:45d', 10);
    const feitas = [];
    for (const e of lista) {
      if (C.faturasVistas.includes(e.id)) continue;
      C.faturasVistas.push(e.id);
      const f = lerFaturaCelesc(e.texto);
      if (!f || !(C.faturasUnidades || ['4.227.202.011-77']).includes(f.unidade)) continue; // só a sua unidade (Bela Aliança); as outras ficam de fora
      if (f.venc < new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10)) continue; // vencida há muito tempo
      registrarEnergia(f);
      feitas.push({ f, r: lancarFatura(f) });
    }
    C.faturasVistas = C.faturasVistas.slice(-100); salvarEstado();
    return feitas;
  }
  async function tiqueFaturas(forcar = false) {
    if (!emails) return;
    const h = new Date().getHours();
    if (!forcar && (h < 7 || h >= 22 || Date.now() - (C.faturasEm || 0) < 3 * 3600000)) return;
    C.faturasEm = Date.now(); salvarEstado();
    const k = await lerFaturas();
    if (k.length && !C.rotinaFaturas) await enviar(k.map(({ f, r }) => `📬 Chegou a fatura de energia${f.endereco ? ' (' + f.endereco.split(/\s+-\s+/)[0].toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()) + ')' : ''}: ${brl(f.valor)}, vence ${dm(f.venc)}. ${r.atualizou ? 'Atualizei a conta "' + r.nome + '"' + (r.antes && r.antes !== f.valor ? ' (era ' + brl(r.antes) + ')' : '') + '.' : 'Lancei em *contas*.'}`).join('\n'));
  }
  async function tique(forcar = false) {
    { const antes = C.lanc.length; gerarFixos(); if (C.lanc.length !== antes) salvarEstado(); } // as contas do mês que vem entram sozinhas, sem abrir o painel
    await tiqueFaturas(forcar).catch((e) => log(`! faturas por e-mail: ${e.message}`));
    if (!financiamentos) return;
    const h = new Date().getHours();
    if (!forcar && (h < 8 || h >= 22 || Date.now() - (C.finEm || 0) < 20 * 3600000)) return;
    C.finEm = Date.now();
    const r = await atualizarFin();
    if (r && r.mudou) await enviar(`🏠 Financiamento atualizado: parcela de ${r.ult ? brl(r.ult.valor) + ' em ' + dm(r.ult.data) : 'nova'} paga. Saldo devedor ${r.f.saldoDevedor == null ? '?' : brl(r.f.saldoDevedor)}; faltam ${r.f.aVencer} de ${r.f.total}.${r.acertou}`);
  }

  function contasEmAberto() {
    gerarFixos();
    return C.lanc.filter((l) => l.tipo === 'despesa' && !l.pago && !noCartao(l) && !casaPagaNoBanco(l))
      .map((l) => ({ n: l.n, nome: l.nome, valor: l.valor, data: l.data, origem: origemDe(l) }));
  }

  const achar = (n) => C.lanc.find((l) => l.n === Number(n));

  // ---------- renda do mês (regra do dono: só salário/bonificação da Viacredi e o VR do RecargaPay) ----------
  const ehSalario = (l) => l.tipo === 'entrada' && /^salario/.test(norm(l.nome)), ehVR = (l) => l.tipo === 'entrada' && /^(vr|vale)\b/.test(norm(l.nome));
  // ---------- previsão pela folha de pagamento (folha.js): calculada na leitura, o lançamento do dono não é regravado ----------
  /** O dono escreveu o valor deste mês? O valor corrigido vale só para o mês dele; a repetição criada a partir dele não herda. */
  function valorDoDono(l) {
    if (l.valorDoDono) return true;
    const o = l.original; if (!o || o.valor === (l.previsto || l.valor)) return false;
    return !C.lanc.some((x) => x !== l && x.serieId && x.serieId === l.serieId && x.data < l.data && x.original && x.original.em === o.em); // cópia antiga da edição de outro mês
  }
  const dadosDaFolha = () => { try { return folha() || null; } catch { return null; } };
  const previsaoDoMes = (mes) => { const d = dadosDaFolha(); return d ? require('./folha').previsaoDoPagamento(d, mes) : null; };
  /** O lançamento como deve ser lido: salário ainda não recebido ganha o valor e a data da folha. Os outros passam iguais. */
  function visto(l) {
    if (!ehSalario(l) || l.pago || l.conciliado) return l;
    const mes = l.data.slice(0, 7), p = previsaoDoMes(mes);
    if (!p || !p.ok || C.lanc.some((x) => x !== l && ehSalario(x) && x.data.slice(0, 7) === mes)) return l;
    const doDono = valorDoDono(l), { ok, valor, data, ...conta } = p;
    return { ...l, valor: doDono ? l.valor : valor, data: l.dataDoDono ? l.data : data, ...(doDono ? {} : { folha: conta }) };
  }
  /** O salário esperado do mês, para separar salário de bonificação: o do dono, o da folha ou o anotado. */
  function salarioEsperado(l) {
    const p = valorDoDono(l) ? null : previsaoDoMes(l.data.slice(0, 7));
    return p && p.ok ? p.valor : l.previsto || l.valor;
  }
  /** "Férias", "13º salário"... quando o depósito casa com uma folha; senão ''. */
  const nomePelaFolha = (x) => require('./folha').nomeDoDeposito(dadosDaFolha(), x);
  /** Salário cheio: o que a folha chama de salário ou, sem folha dele, a partir de 80% do esperado. Férias e 13º nunca contam. */
  const ehSalarioCheio = (x, esperado) => { const n = nomePelaFolha(x); return n ? n === 'Salário' : x.valor >= esperado * 0.8; };
  /**
   * Tudo o que a empresa deve pagar, mês a mês: salário (o valor do dono vence, o recebido sai), 13º e férias marcadas.
   * null sem folha. Só o próximo salário entra no "Pode gastar agora"; 13º e férias ficam em Próximo mês e Longo prazo.
   */
  function proventosPrevistos(hoje = new Date(), meses = 12) {
    const d = dadosDaFolha(); if (!d) return null;
    const F = require('./folha'), h = require('./hora-sp').dia(hoje), caidos = C.renda ? C.renda.salario || [] : [];
    const r = F.projetar(d, { hoje: h, meses, caiu: (f) => caidos.some((x) => F.casa(f, x)) }), itens = [];
    for (const x of r.itens) {
      if (x.tipo !== 'salario') { itens.push(x); continue; }
      const l = C.lanc.find((y) => ehSalario(y) && y.data.slice(0, 7) === x.mes);
      if (!l) { if (x.mes > h.slice(0, 7)) itens.push(x); continue; }
      if (l.pago || l.conciliado) continue;
      const v = visto(l); itens.push(v.folha ? x : { tipo: x.tipo, nome: x.nome, mes: x.mes, data: v.data, valor: v.valor, situacao: 'valor anotado por você' });
    }
    return { itens: itens.sort((a, b) => a.data.localeCompare(b.data)), motivo: r.motivo, diasRestantes: r.diasRestantes, historico: previstoReal() };
  }
  /** Previsto x real: guarda a última previsão antes de a folha sair e, depois, o que caiu. O reembolso não conta como erro. */
  function guardarPrevistos(hoje, doMesRecebido, adiantado) {
    const d = dadosDaFolha(); if (!d) return;
    const F = require('./folha'), P = (C.folhaPrevistos = C.folhaPrevistos || {}), h = require('./hora-sp').dia(hoje), mes = h.slice(0, 7);
    for (const x of F.projetar(d, { hoje: h, meses: 3 }).itens) if (!x.situacao) { const k = x.tipo + '|' + x.mes, a = P[k] || {}; if (a.real === undefined && a.previsto !== x.valor) P[k] = { ...a, nome: x.nome, previsto: x.valor, em: h }; }
    const caiu = (k, x) => { const p = P[k]; if (!p || p.real !== undefined) return; const re = (F.partesDoDeposito(d, x) || []).find((y) => y.nome === 'Reembolso'); Object.assign(p, { real: x.valor, realEm: x.data, ...(re ? { reembolso: re.valor } : {}) }); };
    if (doMesRecebido) caiu('salario|' + mes, doMesRecebido);
    if (adiantado) caiu('salario|' + require('./hora-sp').somarMeses(mes, 1), adiantado);
    const TIPO = { 'Adiantamento do 13º': '13a', '13º salário': '13b', 'Férias': 'ferias' };
    for (const x of C.renda.salario) { const t = TIPO[nomePelaFolha(x)]; if (t) caiu(t + '|' + mes, x); }
    for (const k of Object.keys(P).sort((a, b) => a.split('|')[1].localeCompare(b.split('|')[1])).slice(0, -36)) delete P[k];
  }
  const previstoReal = () => Object.entries(C.folhaPrevistos || {}).filter(([, p]) => p.real !== undefined)
    .map(([k, p]) => ({ mes: k.split('|')[1], nome: p.nome, previsto: p.previsto, real: p.real, reembolso: p.reembolso || 0, diferenca: cent(p.real - (p.reembolso || 0) - p.previsto) }))
    .sort((a, b) => b.mes.localeCompare(a.mes)).slice(0, 12);
  /** De onde veio, em uma linha, só quando há mais de um depósito com nome da folha (WhatsApp). */
  function textoDeOndeVeio(partes) {
    if (!(partes || []).some((x) => x.mov && nomePelaFolha(x.mov))) return '';
    return '\n' + partes.map((x) => `  • ${x.nome}: ${brl(x.valor)} (${x.nota})`).join('\n');
  }
  /** Lê o extrato do mês inteiro e guarda a renda; o salário e o VR anotados passam a ter o valor que caiu. */
  function atualizarRenda(trs, nomes = {}, hoje = new Date()) {
    const mes = diaISO(hoje).slice(0, 7);
    const r = require('./fluxo').renda(trs, mes, nomes);
    C.renda = { ...r, em: Date.now() };
    for (const [l, itens] of [[doMes(mes).find(ehSalario), r.salario], [doMes(mes).find(ehVR), r.vr]]) {
      if (!l || !itens.length) continue;
      const total = cent(itens.reduce((s, x) => s + x.valor, 0));
      if (ehSalario(l) && !itens.some((x) => ehSalarioCheio(x, salarioEsperado(l)))) continue; // por enquanto só veio bonificação, férias ou 13º
      if (Math.abs(total - l.valor) >= 0.01 && !l.previsto) l.previsto = l.valor;
      l.valor = total; l.pago = true; l.pagoEm = itens[0].data; l.conciliado = itens[0].id;
    }
    // Salário do mês que vem que caiu adiantado, ainda neste mês (dia previsto em fim de semana ou feriado): já está no saldo, então deixa
    // de ser previsão. O primeiro do mês é o deste mês; bonificação (menos de 80% do previsto), férias e 13º não contam.
    const HSP = require('./hora-sp'); let adiantado = null; const prox = doMes(HSP.somarMeses(mes, 1)).filter(ehSalario).sort((a, b) => a.data.localeCompare(b.data))[0];
    if (prox && !prox.pago && !prox.recebidoAntes) {
      const previsto = visto(prox), cheios = r.salario.filter((x) => ehSalarioCheio(x, previsto.valor)).sort((a, b) => a.data.localeCompare(b.data));
      const caiu = cheios.slice(1).find((x) => x.data >= HSP.somarDias(previsto.data, -10));
      if (caiu) { adiantado = caiu; prox.pago = true; prox.pagoEm = caiu.data; prox.recebidoAntes = { id: caiu.id, data: caiu.data, valor: caiu.valor }; }
    }
    const l = doMes(mes).find(ehSalario);
    guardarPrevistos(hoje, l && !l.recebidoAntes ? r.salario.filter((x) => x !== adiantado && ehSalarioCheio(x, salarioEsperado(l))).sort((a, b) => a.data.localeCompare(b.data))[0] : null, adiantado);
    salvarEstado(); return C.renda;
  }
  /** O próximo salário previsto: o primeiro lançamento de salário ainda não recebido, de hoje até o fim da janela. Um só; VR e bonificação não contam. */
  function proximoSalario(hoje = new Date()) {
    const HSP = require('./hora-sp'), h = HSP.dia(hoje), limite = HSP.somarDias(h, JANELA_DIAS);
    const l = C.lanc.filter((x) => ehSalario(x) && !x.pago && !x.conciliado).map(visto).filter((x) => x.data >= h && x.data <= limite && Number(x.valor) > 0).sort((a, b) => a.data.localeCompare(b.data))[0];
    if (!l) return null;
    const p = l.folha ? null : previsaoDoMes(l.data.slice(0, 7)); // a folha existe mas não serviu: diz por quê
    return { n: l.n, nome: l.nome, valor: cent(Number(l.valor)), data: l.data, ...(l.folha ? { folha: l.folha } : {}), ...(p && !p.ok ? { semFolha: p.motivo } : {}) };
  }
  /** O que entra no mês. Enquanto não cai, vale o previsto; VR que não caiu até o dia 5 não conta. Sem leitura do banco, vale o que foi anotado. */
  function rendaDoMes(hoje = new Date()) {
    const mes = diaISO(hoje).slice(0, 7), l = doMes(mes).map(visto), r = C.renda && C.renda.mes === mes ? C.renda : null, soma = (a) => cent(a.reduce((s, x) => s + x.valor, 0));
    if (!r && !C.renda) return { total: soma(l.filter((x) => x.tipo === 'entrada')), partes: null };
    const s = l.find(ehSalario), v = l.find(ehVR), partes = [], dia = (x) => x.data.slice(8) + '/' + x.data.slice(5, 7);
    const mov = (x) => ({ data: x.data, valor: x.valor, conta: x.conta || '', descricao: x.descricao || '' }); // a movimentação do banco, para o painel detalhar
    for (const x of r ? r.salario : []) {
      const pelaFolha = require('./folha').partesDoDeposito(dadosDaFolha(), x); // o reembolso que veio no mesmo depósito aparece separado; a soma é a mesma
      if (pelaFolha) partes.push(...pelaFolha.map((y) => ({ ...y, nota: 'caiu ' + dia(x) + (y.nome === 'Reembolso' ? ', no mesmo depósito' : ''), mov: mov(x) })));
      else partes.push({ nome: s && !ehSalarioCheio(x, salarioEsperado(s)) ? 'Bonificação' : 'Salário', valor: x.valor, nota: 'caiu ' + dia(x), mov: mov(x) });
    }
    if (s && !(s.recebidoAntes && s.pago) && !partes.some((x) => x.nome === 'Salário')) partes.push({ nome: 'Salário', valor: s.valor, nota: 'previsto' });
    for (const x of r ? r.vr : []) partes.push({ nome: 'VR', valor: x.valor, nota: 'caiu ' + dia(x), mov: mov(x) });
    if (v && !(r && r.vr.length) && hoje.getDate() <= 5) partes.push({ nome: 'VR', valor: v.valor, nota: 'previsto' });
    return { total: soma(partes), partes };
  }

  // ---------- painel ----------
  /** De onde veio o valor da conta, para o painel. */
  function origemDe(x) {
    if (x.tipo !== 'despesa') return x.conciliado ? 'banco' : x.pago ? 'recebida' : 'previsto';
    if (x.conciliado) return 'banco'; if (x.daFatura) return 'chegou';
    if (x.pago) return 'semBanco'; // marcada à mão, e o pagamento não apareceu no extrato
    return x.estimado ? (VARIA.test(norm(x.nome)) ? 'anterior' : 'fixa') : 'anotada';
  }
  /** Conta antiga sem dia próprio (importada toda num dia só): o painel mostra o dia usual da mesma conta. O dado não muda. */
  function vencUsual(x) {
    if (x.tipo !== 'despesa' || x.diaConta || x.daFatura || x.vencInformado || x.vencDaFatura || x.pagoEm) return {};
    const k = norm(x.nome), dia = (C.lanc.find((y) => y !== x && y.diaConta && norm(y.nome) === k) || {}).diaConta;
    if (!dia || Number(x.data.slice(8, 10)) === Number(dia)) return {};
    const [a, m] = x.data.split('-').map(Number);
    return { vencUsual: dataNoMes(a, m - 1, Number(dia)) };
  }
  /** O mês em números e as listas. Contas em aberto de meses anteriores não entram (mesma regra do "a pagar"). */
  /**
   * Conta paga de mês anterior sem o dia do pagamento: procura a saída do banco que a sustenta, pela mesma regra da baixa
   * automática (quem recebe ou a referência da conta, valor dentro da tolerância), no mês da conta. Só mostra: o registro
   * não muda. Com mais de uma saída possível, ou a mesma saída servindo a duas contas, não liga nada.
   */
  function pagamentosVistos(trs, mes) {
    const r = new Map(); if (!Array.isArray(trs) || !trs.length) return r;
    const qr = C.quemRecebe || {}, sust = (id, s) => !!((id.r && id.r[1].test(s.d)) || (qr[id.k] && s.quem === qr[id.k]) || id.refs.some((re) => re.test(s.d)));
    const usadas = new Set(C.lanc.map((l) => l.conciliado).filter(Boolean));
    const saidas = trs.filter((t) => t && t.id && t.contaTipo !== 'CREDIT' && (t.type === 'DEBIT' || (t.type !== 'CREDIT' && Number(t.amount) < 0)) && !usadas.has(t.id) && mesLocal(t.date) < mes).map((t) => ({ ...saidaDe(t), mes: mesLocal(t.date) }));
    const cands = new Map(), porSaida = new Map();
    for (const l of C.lanc.filter((x) => x.tipo === 'despesa' && x.pago && !x.conciliado && !x.pagoEm && x.data.slice(0, 7) < mes && !noCartao(x) && !ehPrestacaoCasa(x))) {
      const id = identidade(l), tol = (id.r && id.r[2]) || 0.6;
      const c = saidas.filter((s) => s.mes === l.data.slice(0, 7) && Math.abs(s.v - l.valor) <= l.valor * tol && sust(id, s));
      cands.set(l, c); for (const s of c) porSaida.set(s.id, (porSaida.get(s.id) || 0) + 1);
    }
    for (const [l, c] of cands) {
      if (c.length !== 1 || porSaida.get(c[0].id) > 1) continue;
      const s = c[0];
      r.set(l, { pagaEm: s.data, doBanco: true, origem: 'banco', extratoId: 'b:' + s.id, valorBanco: s.v, ...(Math.abs(s.v - l.valor) >= 0.005 ? { previsto: l.valor } : {}) });
    }
    return r;
  }
  function doPainel(hoje = new Date(), { trs = null } = {}) {
    gerarFixos(hoje);
    const HSP = require('./hora-sp'), hj = HSP.partes(hoje) || { ano: hoje.getFullYear(), mes: hoje.getMonth() + 1, dia: hoje.getDate() };
    const h = `${hj.ano}-${p2(hj.mes)}-${p2(hj.dia)}`, mes = h.slice(0, 7), ant = HSP.somarMeses(mes, -1), l = doMes(mes).map(visto);
    const curto = (x) => ({ ...(x.vencPadrao && !x.vencDaFatura && !x.daFatura && !x.vencInformado ? { vencPadrao: true } : {}), ...(x.pago && x.pagoEm ? { pagaEm: x.pagoEm } : {}), n: x.n, nome: x.nome, valor: x.valor, data: x.data, fixo: !!x.fixo, doBanco: !!x.conciliado, previsto: x.previsto || null, origem: origemDe(x), recorrencia: regraDe(x), pago: !!x.pago, ...(x.folha ? { folha: x.folha } : {}), ...(x.valorBanco != null ? { valorBanco: x.valorBanco } : {}) }), ord = (a, b) => a.data.localeCompare(b.data);
    const soma = (t) => Math.round(l.filter((x) => x.tipo === t).reduce((s, x) => s + x.valor, 0) * 100) / 100;
    const fins = Object.values(C.fin || {}), f = contratoDaCasa() || fins[0], k = cartoes();
    // o contrato lido do banco diz se a prestação do mês foi paga; em aberto, ela está na lista de contas como as outras
    const lancCasa = k && f ? l.find(ehPrestacaoCasa) : null, ultF = f && f.pagamentos && (f.pagamentos.find((p) => !p.extra) || f.pagamentos[0]);
    const pagaNoMes = ultF && ultF.data.slice(0, 7) === mes;
    const casaMes = k && ultF ? { id: f.id, nome: f.nome, contratoEm: f.contratoEm || null, atualizadoEm: f.atualizadoEm || f.ultimaLeituraEm || null, ultimaLeituraEm: f.ultimaLeituraEm || f.atualizadoEm || null, n: lancCasa && !lancCasa.pago && !pagaNoMes ? lancCasa.n : null, valor: pagaNoMes ? ultF.valor : lancCasa ? lancCasa.valor : ultF.valor, pagaEm: pagaNoMes ? ultF.data : null, paga: !!(pagaNoMes || (lancCasa && lancCasa.pago)), pagas: f.pagas, total: f.total, aVencer: f.aVencer, atrasadas: f.atrasadas, saldoDevedor: f.saldoDevedor } : null;
    const ehCasa = (x) => !!casaMes && ehPrestacaoCasa(x), despesas = cent(l.filter((x) => x.tipo === 'despesa' && !ehCasa(x)).reduce((s, x) => s + x.valor, 0));
    const doCartao = k ? cent((Number(k.totalAVista) || 0) + (Number(k.totalFechadas) || 0)) : 0, parceladas = cent((k ? Number(k.totalParcelas) || 0 : 0) + (casaMes ? casaMes.valor : 0));
    const totalDevidoCartoes = k ? (Number.isFinite(Number(k.totalDevido)) ? cent(Number(k.totalDevido)) : cent(doCartao + (Number(k.totalParcelas) || 0))) : 0;
    // "Como o mês fecha": as contas já com a casa e as faturas já com as parcelas. `despesas` (sem a casa) e `parceladas` (parcelas + casa) são as partes de antes.
    const fechamento = { contas: cent(despesas + (casaMes ? casaMes.valor : 0)), faturas: totalDevidoCartoes, faturasIncompletas: !!k && k.lista.some((c) => c.aConferir) };
    const renda = rendaDoMes(hoje), proventos = proventosPrevistos(hoje);
    const noBanco = pagamentosVistos(trs, mes);
    // a conta que saiu da lista continua no painel com valor, data e de onde veio o valor
    const foraDoCartao = C.lanc.filter((x) => noCartao(x) && x.data.slice(0, 7) >= ant).sort((a, b) => b.data.localeCompare(a.data));
    const entradasLancadas = cent(l.filter((x) => x.tipo === 'entrada').reduce((s, x) => s + x.valor, 0));
    const entradasRecebidas = cent(l.filter((x) => x.tipo === 'entrada' && x.pago).reduce((s, x) => s + x.valor, 0));
    // Faturas de cartão pagas vêm da API do banco (transações de pagamento de fatura), por mês de pagamento.
    const fluxoContas = require('./fluxo');
    const faturasPagasApi = new Map();
    for (const t of Array.isArray(trs) ? trs : []) {
      if (!t || t.contaTipo === 'CREDIT') continue;
      const amount = Number(t.amount), saida = t.type === 'DEBIT' || (t.type !== 'CREDIT' && amount < 0);
      if (!saida || !Number.isFinite(amount) || Math.abs(amount) <= 0) continue;
      const desc = String(t.description || '');
      const pareceFatura = fluxoContas.tipoPorTexto(t) === 'fatura' || /(pagamento|pgto\.?|pagto\.?)\s+(de\s+|da\s+)?fatura|fatura de cartao.*pagamento|total da fatura anterior/.test(norm(desc));
      if (!pareceFatura) continue;
      const dia = HSP.dia(t.date); if (!dia) continue;
      const m = dia.slice(0, 7), valor = cent(Math.abs(amount));
      const e = faturasPagasApi.get(m) || { total: 0, quantidade: 0, itens: [] };
      e.total = cent(e.total + valor); e.quantidade += 1;
      e.itens.push({ id: t.id || null, data: dia, valor, descricao: desc.slice(0, 120), conta: String(t.conta || t.accountName || '').slice(0, 60) });
      faturasPagasApi.set(m, e);
    }
    const semFaturas = () => ({ total: 0, quantidade: 0, itens: [] });
    const totalDoGrupo = (itens, tipo, faturas = semFaturas()) => {
      const grupo = (itens || []).filter((x) => x.tipo === tipo);
      const pagos = grupo.filter((x) => x.pago);
      const validos = pagos.filter((x) => x.valor !== null && x.valor !== undefined && x.valor !== '' && Number.isFinite(Number(x.valor)));
      const contasTotal = cent(validos.reduce((s, x) => s + Number(x.valorBanco ?? x.valor), 0));
      const faturasUsar = tipo === 'despesa' ? (faturas || semFaturas()) : semFaturas();
      const emAberto = grupo.filter((x) => !x.pago);
      const abertosValidos = emAberto.filter((x) => x.valor !== null && x.valor !== undefined && x.valor !== '' && Number.isFinite(Number(x.valor)));
      return {
        quantidade: pagos.length, total: cent(contasTotal + (Number(faturasUsar.total) || 0)),
        conhecido: validos.length, semValor: pagos.length - validos.length,
        parcial: validos.length !== pagos.length,
        contas: { quantidade: pagos.length, total: contasTotal, conhecido: validos.length, semValor: pagos.length - validos.length, parcial: validos.length !== pagos.length },
        faturasPagas: { quantidade: Number(faturasUsar.quantidade) || 0, total: cent(Number(faturasUsar.total) || 0), itens: faturasUsar.itens || [] },
        emAberto: { quantidade: emAberto.length, total: cent(abertosValidos.reduce((s, x) => s + Number(x.valor), 0)), parcial: abertosValidos.length !== emAberto.length },
      };
    };
    const feitas = l.filter((x) => x.pago).sort(ord).map((x) => ({ ...curto(x), tipo: x.tipo }));
    const totaisFeitas = { pagas: totalDoGrupo(feitas, 'despesa', faturasPagasApi.get(mes)), recebidas: totalDoGrupo(feitas, 'entrada') };
    totaisFeitas.saldo = !totaisFeitas.pagas.parcial && !totaisFeitas.recebidas.parcial ? cent(totaisFeitas.recebidas.total - totaisFeitas.pagas.total) : null;
    const aPagar = contasDaJanela(hoje).sort(ord).map(curto); // a mesma janela do WhatsApp, com a prestação da casa
    // Totais prontos, cada um com o nome do recorte. A janela de 30 dias é a única (contasDaJanela): nada de outra janela aqui.
    const totalLista = (lista) => lista.every((x) => x.valor !== null && x.valor !== undefined && x.valor !== '' && Number.isFinite(Number(x.valor))) ? cent(lista.reduce((s, x) => s + Number(x.valor), 0)) : null;
    const totais = {
      contasMes: { valor: totalLista(aPagar.filter((x) => x.data.slice(0, 7) === mes)), quantidade: aPagar.filter((x) => x.data.slice(0, 7) === mes).length, recorte: 'mes', rotulo: 'deste mês', mes },
      contasProximos30: { valor: totalLista(aPagar), quantidade: aPagar.length, recorte: 'proximos_30_dias', rotulo: 'próximos 30 dias', janelaDias: JANELA_DIAS, de: h, ate: HSP.somarDias(h, JANELA_DIAS) },
    };
    const atrasadas = C.lanc.filter((x) => x.tipo === 'despesa' && !x.pago && !noCartao(x) && !ehPrestacaoCasa(x) && x.data.slice(0, 7) < mes).sort(ord).map(curto);
    const pm = HSP.somarMeses(mes, 1), aProx = doMes(pm).filter((x) => x.tipo === 'despesa').sort(ord).map(curto);
    const entradasProx = doMes(pm).map(visto).filter((x) => x.tipo === 'entrada').sort(ord).map(curto);
    return {
      mes, hoje: h, faturasPagasApi: Object.fromEntries([...faturasPagasApi.entries()].map(([m, v]) => [m, { ...v, itens: v.itens.slice(0, 20) }])), entradas: renda.total, renda: renda.partes, entradasLancadas, entradasRecebidas, entradasPrevistas: cent(entradasLancadas - entradasRecebidas), despesas, saldo: cent(renda.total - fechamento.contas - fechamento.faturas), fechamento, proximoSalario: proximoSalario(hoje), ...(proventos ? { proventos } : {}),
      cartoes: k ? {
        ...k, total: cent(doCartao), totalDevido: totalDevidoCartoes, parceladas, casa: casaMes,
        // os mesmos totais separados por ciclo, para a Visão geral não misturar fatura aberta e fechada
        ciclos: { aberta: { valor: k.totalAVista }, fechada: { valor: k.totalFechadas }, parcelas: { valor: k.totalParcelas } },
        foraDaLista: [...new Set(foraDoCartao.map((x) => x.nome))],
        foraDaListaDetalhe: foraDoCartao.filter((x) => x.data.slice(0, 7) === mes).map((x) => ({ n: x.n, nome: x.nome, valor: x.valor, data: x.data, origem: origemDe(x) })),
      } : null,
      aPagar,
      totais,
      atrasadas,
      anteriores: [...new Set([...C.lanc.map((x) => x.data.slice(0, 7)), ...faturasPagasApi.keys()])].filter((m) => m < mes).sort().reverse().slice(0, 12).map((m) => {
        const itens = C.lanc.filter((x) => x.data.slice(0, 7) === m && !noCartao(x) && !ehPrestacaoCasa(x)).sort(ord).map((x) => ({ ...curto(x), tipo: x.tipo, ...vencUsual(x), ...noBanco.get(x) }));
        return { mes: m, itens, totais: { pagas: totalDoGrupo(itens, 'despesa', faturasPagasApi.get(m)), recebidas: totalDoGrupo(itens, 'entrada') } };
      }).filter((a) => a.itens.length || faturasPagasApi.has(a.mes)),
      aReceber: l.filter((x) => x.tipo === 'entrada' && !x.pago).sort(ord).map(curto),
      feitas,
      totaisFeitas,
      podeCopiar: l.some((x) => x.tipo === 'despesa') ? 0 : doMes(ant).filter((x) => x.tipo === 'despesa').length,
      proximo: { mes: pm, contas: aProx, entradas: entradasProx, total: cent(aProx.reduce((s, x) => s + (Number(x.valor) || 0), 0)),
        totais: { contas: { quantidade: aProx.length, total: cent(aProx.reduce((s, x) => s + (Number(x.valor) || 0), 0)) }, recebidas: { quantidade: entradasProx.length, total: cent(entradasProx.reduce((s, x) => s + (Number(x.valor) || 0), 0)) }, faturasPagas: faturasPagasApi.get(pm) || semFaturas() } },
      casa: f ? { id: f.id, nome: f.nome, contratoEm: f.contratoEm || null, atualizadoEm: f.atualizadoEm || f.ultimaLeituraEm || null, ultimaLeituraEm: f.ultimaLeituraEm || f.atualizadoEm || null, valorContrato: f.valorContrato == null ? null : f.valorContrato, fimEm: f.fimEm || null, saldoDevedor: f.saldoDevedor, pagas: f.pagas, total: f.total, aVencer: f.aVencer, atrasadas: f.atrasadas, valor: ultF ? ultF.valor : (casaMes ? casaMes.valor : null), paga: casaMes ? casaMes.paga : null, n: lancCasa ? lancCasa.n : null } : null,
      financiamentos: fins.map((x) => {
        const ult = (x.pagamentos || []).find((p) => !p.extra) || (x.pagamentos || [])[0];
        const vinc = l.find((y) => ehPrestacaoCasa(y) && y.data.slice(0, 7) === mes) || null;
        const paga = ult && ult.data.slice(0, 7) === mes ? true : (vinc ? !!vinc.pago : null);
        return {
          id: x.id, nome: x.nome, valorContrato: x.valorContrato == null ? null : x.valorContrato, contratoEm: x.contratoEm || null, fimEm: x.fimEm || null,
          total: x.total, pagas: x.pagas, aVencer: x.aVencer, atrasadas: x.atrasadas, saldoDevedor: x.saldoDevedor == null ? null : x.saldoDevedor,
          atualizadoEm: x.atualizadoEm || null, ultimaLeituraEm: x.ultimaLeituraEm || x.atualizadoEm || null,
          leituraDoContrato: x.contratoEm ? 'contrato' : 'contrato_sem_data', valor: ult ? ult.valor : (vinc ? vinc.valor : null),
          ultimaParcela: ult ? { data: ult.data, valor: ult.valor } : null, paga, estadoPagamento: paga === true ? 'pago' : paga === false ? 'aberto' : 'desconhecido',
          contaN: vinc ? vinc.n : null, origemConta: vinc ? origemDe(vinc) : null,
        };
      }),
      calendario: { competencia: mes, vencimento: 'data', caixa: 'data', asOf: (estado.banco && estado.banco.saldos && estado.banco.saldos.em) || null, timezone: 'America/Sao_Paulo' },
    };
  }
  /** Conta que cai no cartão sai da lista (o valor já vem na fatura); com vai=false ela volta. */
  function irNoCartao(nome, vai, ainda = new Date()) {
    const k = norm(nome); if (!k || !C.lanc.some((l) => l.tipo === 'despesa' && norm(l.nome) === k)) return '';
    C.noCartao = C.noCartao.filter((x) => x !== k).concat(vai ? [k] : []); if (C.voltaEm) delete C.voltaEm[k];
    C.coberturaCartao = C.coberturaCartao || {};
    if (vai) {
      const mes = diaISO(ainda).slice(0, 7);
      C.coberturaCartao[k] = { nome, mes, origem: 'anotada', em: Date.now() };
    } else delete C.coberturaCartao[k];
    salvarEstado();
    return vai ? `${nome} saiu das contas: já vem na fatura do cartão (${C.coberturaCartao[k]?.mes || 'mês atual'}).` : `${nome} voltou para as contas.`;
  }
  function configurarRecorrencia(n, modo, numero, total, hoje = new Date()) {
    const l = achar(n), falha = texto => ({ok:false,texto});
    if (!l || l.tipo !== 'despesa') return falha('Conta não encontrada.');
    if (integracaoDe(l)) return falha('Conta integrada: a recorrência é automática e protegida.');
    if (!['mensal','avulsa','encerrada','parcelada'].includes(modo)) return falha('Tipo de recorrência inválido.');
    const pn = Number(numero), pt = Number(total);
    if (modo === 'parcelada' && (!Number.isInteger(pn) || !Number.isInteger(pt) || pn < 1 || pt < pn || pt > 600)) return falha('Informe a parcela atual e o total (até 600).');
    const chave = chaveRec(l), mes = l.data.slice(0,7);
    const mesmo = C.lanc.filter(x=>chaveRec(x)===chave && x.data.slice(0,7)>=mes);
    // Contas homônimas podem ser obrigações distintas. Não juntar séries sem certeza.
    if (mesmo.some(x=>x!==l && x.serieId && x.serieId!==l.serieId) || new Set(mesmo.map(x=>x.data.slice(0,7))).size!==mesmo.length) return falha('Há contas com o mesmo nome ou séries distintas. Não alterei nenhuma para evitar juntar obrigações.');
    if (mesmo.some(x=>integracaoDe(x))) return falha('Há lançamento integrado com esse nome. Não alterei nenhum.');
    C.regrasRecorrencia = C.regrasRecorrencia || {};
    C.regrasRecorrencia[chave] = modo;
    const serie = l.serieId || 's' + Date.now().toString(36) + '-' + l.n;
    const ativo = modo==='mensal' || modo==='parcelada';
    const meses = (data) => { const [a,m]=data.slice(0,7).split('-').map(Number), [aa,mm]=mes.split('-').map(Number);return (a-aa)*12+m-mm; };
    const retirar = new Set();
    for (const x of mesmo) {
      const idx = pn + meses(x.data);
      const fora = !ativo || (modo==='parcelada' && idx>pt);
      // Só retirar previsões não pagas, nunca um pagamento ou uma fatura recebida.
      if (fora && x!==l && x.estimado && !x.pago && !x.conciliado && !x.daFatura) { retirar.add(x); continue; }
      x.fixo = ativo && !fora;
      x.serieId = serie; x.diaFixo = l.diaFixo || l.diaConta || Number(l.data.slice(8));
      x.repeticaoInferida = false;
      if (modo==='parcelada' && !fora) { x.parcelaNumero=idx; x.parcelaTotal=pt; }
      else { delete x.parcelaNumero; delete x.parcelaTotal; }
    }
    if (!ativo) {
      // Desativar também o gerador que poderia recriar uma série a partir de mês anterior.
      for (const x of C.lanc) if (chaveRec(x)===chave && x.serieId===serie) x.fixo=false;
    }
    if (retirar.size) C.lanc=C.lanc.filter(x=>!retirar.has(x));
    gerarFixos(hoje); salvarEstado();
    return {ok:true,texto:ativo ? (modo==='parcelada' ? 'Parcelamento configurado.' : 'Conta repetirá todo mês até você encerrar.') : 'Recorrência encerrada. Histórico e a conta selecionada preservados; previsões futuras retiradas.'};
  }
  /** Corrige valor e vencimento de um lançamento manual pelo painel (inclusive de mês que já passou). */
  function editar(n, { valor, data } = {}) {
    const l = achar(n); if (!l) return { ok: false, texto: 'Conta não encontrada.' };
    if (l.integracao || l.daFatura || (integracaoDe(l) && l.data.slice(0, 7) >= diaISO(new Date()).slice(0, 7))) return { ok: false, texto: 'Conta integrada: o valor e a data vêm da fatura, inclusive no histórico.' };
    if (l.conciliado) return { ok: false, texto: 'Pagamento conciliado no banco: preserve a evidência; corrija só um lançamento sem baixa bancária.' };
    const v = Number(String(valor ?? '').replace(',', '.'));
    if (!(v > 0 && v < 1e7)) return { ok: false, texto: 'Informe um valor maior que zero.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data)) || !Number.isFinite(Date.parse(data))) return { ok: false, texto: 'Data inválida.' };
    // o campo abre com o que a folha prevê: só o que ele mudou passa a ser dele; o resto continua acompanhando a folha
    const tela = visto(l), pelaFolha = tela !== l;
    if (!l.original) l.original = { valor: l.valor, data: l.data, em: Date.now() };
    if (!pelaFolha) l.valor = Math.round(v * 100) / 100;
    else {
      if (Math.abs(v - tela.valor) >= 0.005) { l.valor = Math.round(v * 100) / 100; l.valorDoDono = true; }
      if (data === tela.data) data = l.data; else l.dataDoDono = true;
    }
    const dia = Number(data.slice(8));
    // o dia que o dono confirmar vale também para os próximos meses da mesma conta que ainda não tinham vencimento
    // salvar só o valor de uma conta no dia padrão não conta como confirmar o vencimento
    const confirmou = !((l.vencPadrao || pelaFolha) && data === l.data);
    if (confirmou) {
      for (const o of C.lanc) {
        if (o === l || o.tipo !== l.tipo || o.nome !== l.nome || o.pago || o.data.slice(0, 7) <= data.slice(0, 7) || !(o.vencPadrao || semVencimento(o))) continue;
        const [a, m] = o.data.split('-').map(Number);
        o.data = dataNoMes(a, m - 1, dia); o.diaConta = dia; o.vencInformado = true; o.vencPadrao = undefined; if (o.diaFixo) o.diaFixo = dia;
      }
      l.data = data; l.vencInformado = true; l.vencPadrao = undefined; if (l.diaConta) l.diaConta = dia; if (l.diaFixo) l.diaFixo = dia;
    }
    salvarEstado();
    return { ok: true, texto: l.nome + ' atualizada.' };
  }
  function apagarLancamento(n) {
    const l=achar(n); if (!l) return {ok:false,texto:'Conta não encontrada.'};
    if (integracaoDe(l)) return {ok:false,texto:'Conta integrada: não pode ser apagada nem desativada manualmente (nem no histórico).'};
    if (l.pago || l.conciliado) return {ok:false,texto:'Lançamento pago ou conciliado: preserve o histórico e a evidência.'};
    C.lanc=C.lanc.filter(x=>x!==l); salvarEstado();
    return {ok:true,texto:'Apaguei somente esta ocorrência de '+l.nome+'. Para parar os próximos meses, encerre a recorrência.'};
  }
  function registrarIntegrada(chave, nome, valor, venc) {
    const empresa=require('./contas-busca').EMPRESAS[chave];
    if(!empresa || !Number.isFinite(valor) || valor<=0 || !/^\d{4}-\d{2}-\d{2}$/.test(venc)) return null;
    let l=C.lanc.find(x=>x.tipo==='despesa' && x.data.slice(0,7)===venc.slice(0,7) && empresa.nome.test(norm(x.nome)));
    if(!l) {
      l={id:'c'+Date.now().toString(36)+(C.seq+1),n:++C.seq,tipo:'despesa',nome,valor,data:venc,pago:false,daFatura:true,integracao:chave,serieId:null,fixo:false};
      C.lanc.push(l); salvarEstado();
    }
    return l;
  }
  /** Dá como pagas as contas em aberto de um mês que já passou (conferência no painel). */
  function quitarMes(m, hoje = new Date()) {
    if (!/^\d{4}-\d{2}$/.test(String(m)) || m >= diaISO(hoje).slice(0, 7)) return 0;
    const l = C.lanc.filter((x) => x.tipo === 'despesa' && !x.pago && !noCartao(x) && !ehPrestacaoCasa(x) && x.data.slice(0, 7) === m);
    for (const x of l) x.pago = true;
    if (l.length) salvarEstado();
    return l.length;
  }
  function marcar(n, pago) {
    const l = achar(n); if (!l) return '';
    if (!pago && l.conciliado) return `${l.nome}: pagamento conciliado no banco (${l.conciliado}); não desfiz a baixa nem apaguei a evidência original.`;
    if (pago && l.pago) return `${l.nome}: já estava ${l.tipo === 'despesa' ? 'paga' : 'recebida'}.`;
    l.pago = !!pago;
    if (pago) { l.pagoEm = l.pagoEm || diaISO(new Date()); l.origemMarcacao = 'manual'; }
    else { delete l.pagoEm; }
    salvarEstado();
    return `${l.nome}: ${pago ? (l.tipo === 'despesa' ? 'paga' : 'recebida') + ' manualmente' : 'voltou para em aberto'}.`;
  }
  function nova({ tipo, nome, valor, dia, repete }, hoje = new Date()) {
    const v = num(String(valor || '').replace(/[^\d.,]/g, '')), d = Number(dia);
    if (!nome || !v || !Number.isInteger(d) || d < 1 || d > 31) return { ok: false, texto: 'Preencha o nome, o valor e o dia (1 a 31).' };
    const l = { id: 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq, tipo: tipo === 'entrada' ? 'entrada' : 'despesa', nome: String(nome).slice(0, 60), valor: v, data: dataNoMes(hoje.getFullYear(), hoje.getMonth(), d), categoria: '', pago: false, vencInformado: true, serieId: repete ? 's' + Date.now().toString(36) + C.seq : null, diaFixo: repete ? d : null, fixo: !!repete };
    C.lanc.push(l); if (repete) gerarFixos(hoje); salvarEstado();
    return { ok: true, texto: `${l.nome}: ${brl(v)}, dia ${d}${repete ? ', todo mês' : ''}.` };
  }

  function comando(t) {
    let m;
    if (/^(livre|quanto (eu )?(posso|da pra|da para) gastar.{0,15}|quanto (eu )?tenho (livre|sobrando|disponivel)|quanto sobra)$/.test(t)) return textoLivre();
    if (/^contas?( do mes)?$/.test(t)) return resumo();
    if (/^(a pagar|contas a pagar|contas pendentes|vencimentos)$/.test(t)) return aPagar();
    if (/^contas copiar (o )?mes( passado)?$/.test(t)) { const k = copiarMes(); return k ? `📒 Copiei ${k} lançamento(s) do mês passado para este mês, todos em aberto.\n${resumo()}` : '📒 Nada para copiar: este mês já tem tudo do mês passado.'; }
    if (/^(financiamento|financiamento da casa|contrato da casa|casa financiamento)$/.test(t)) {
      const x = textoFin();
      if (x) return x;
      if (!financiamentos) return '🏠 A Pluggy não está ligada; não consigo ler o contrato.';
      tique(true).then(() => { const y = textoFin(); return enviar(y || '🏠 Não achei financiamento nas conexões do banco.'); }).catch((e) => log(`! financiamento: ${e.message}`));
      return '🏠 Lendo o contrato no banco... mando o resumo em instantes.';
    }
    if (/^contas importar$/.test(t)) {
      try { const r = importarMaisNovo(); return `📒 Importei ${r.novos} lançamento(s) de ${r.arquivo}${r.ignorados ? ` (${r.ignorados} ignorado(s) por estarem incompletos)` : ''}.\n${resumo()}`; }
      catch (e) { return `📒 Não consegui importar: ${e.message}`; }
    }
    if ((m = t.match(/^(paguei|recebi) (\d+)$/))) {
      const l = achar(m[2]); if (!l) return null;
      if (l.tipo !== (m[1] === 'paguei' ? 'despesa' : 'entrada')) return `Essa é uma ${l.tipo}. Use *${l.tipo === 'despesa' ? 'paguei' : 'recebi'} ${l.n}*.`;
      l.pago = true; salvarEstado();
      return `✅ ${l.nome} (${brl(l.valor)}) marcada como ${m[1] === 'paguei' ? 'paga' : 'recebida'}.`;
    }
    if ((m = t.match(/^(paguei|recebi) (.{3,})$/))) { // por nome: só se houver UMA conta em aberto que combine
      const alvo = norm(m[2]);
      let ach = C.lanc.filter((l) => l.tipo === (m[1] === 'paguei' ? 'despesa' : 'entrada') && !l.pago && norm(l.nome).includes(alvo));
      const deste = ach.filter((l) => l.data.slice(0, 7) === diaISO().slice(0, 7)); if (ach.length > 1 && deste.length === 1) ach = deste; // a do mês que vem já está lançada: vale a deste mês
      if (ach.length !== 1) return ach.length > 1 ? `Achei ${ach.length} em aberto:\n${ach.slice(0, 6).map(linha).join('\n')}\nDiga o número: *${m[1]} N*.` : null;
      ach[0].pago = true; salvarEstado();
      return `✅ ${ach[0].nome} (${brl(ach[0].valor)}) marcada como ${m[1] === 'paguei' ? 'paga' : 'recebida'}.`;
    }
    if ((m = t.match(/^nova (conta|entrada) (.+?) ([\d.,]+) dia (\d{1,2})$/))) {
      const valor = num(m[3]), d = Number(m[4]);
      if (!valor || d < 1 || d > 31) return 'Formato: *nova conta luz 150 dia 10* (vale todo mês).';
      const hoje = new Date(), data = dataNoMes(hoje.getFullYear(), hoje.getMonth(), d);
      const l = { id: 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq, tipo: m[1] === 'conta' ? 'despesa' : 'entrada', nome: m[2].slice(0, 60), valor, data, categoria: '', pago: false, serieId: 's' + Date.now().toString(36) + C.seq, diaFixo: d, fixo: true, vencInformado: true };
      C.lanc.push(l); gerarFixos(); salvarEstado();
      return `✅ ${l.tipo === 'despesa' ? 'Conta' : 'Entrada'} nº ${l.n}: ${l.nome}, ${brl(valor)}, todo dia ${d}. Para desfazer: *apagar conta ${l.n}*.`;
    }
    if ((m = t.match(/^(?:uma|conta unica) (conta|entrada) (.+?) ([\d.,]+) em (\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/))) { // vale uma vez só (não repete todo mês)
      const valor = num(m[3]), d = Number(m[4]), mes = Number(m[5]);
      if (!valor || d < 1 || d > 31 || mes < 1 || mes > 12) return 'Formato: *uma conta cartão caixa 456,52 em 10/01* (vale só uma vez).';
      const hoje = new Date(); let ano = Number(m[6]) || hoje.getFullYear();
      if (!m[6] && dataNoMes(ano, mes - 1, d) < diaISO(hoje)) ano += 1; // sem ano e a data já passou: é do ano que vem
      const l = { id: 'c' + Date.now().toString(36) + (C.seq + 1), n: ++C.seq, tipo: m[1] === 'conta' ? 'despesa' : 'entrada', nome: m[2].slice(0, 60), valor, data: dataNoMes(ano, mes - 1, d), categoria: '', pago: false, serieId: null, diaFixo: null, fixo: false };
      C.lanc.push(l); salvarEstado();
      return `✅ ${l.tipo === 'despesa' ? 'Conta' : 'Entrada'} nº ${l.n} (só desta vez): ${l.nome}, ${brl(valor)}, em ${l.data.slice(8)}/${l.data.slice(5, 7)}/${l.data.slice(0, 4)}. Para desfazer: *apagar conta ${l.n}*.`;
    }
    if ((m = t.match(/^apagar conta (\d+)$/))) {
      const l = achar(m[1]); if (!l) return null;
      return apagarLancamento(l.n).texto;
    }
    return null;
  }

  return { editar, quitarMes, configurarRecorrencia, apagarLancamento, registrarIntegrada, contasDaJanela, doPainel, contasEmAberto, projecao, proventosPrevistos, textoProjecao, atualizarRenda, rendaDoMes, conciliar, jaConciliada, livre, textoLivre, irNoCartao, textoCartoes, marcar, nova, copiarMes, lerFaturas, historicoEnergia, comando, resumo, aPagar, vencimentos, casar, importar, importarMaisNovo, gerarFixos, atualizarFin, textoFin, tique };
}

module.exports = { criarContas, lerFaturaCelesc };
