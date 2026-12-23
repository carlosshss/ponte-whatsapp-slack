'use strict';
/**
 * Integrações com chave: Pluggy (Nubank), Tuya (medidor de energia) e Google Maps (hora de sair).
 * Tudo lê de segredos.json e só funciona depois que você preencher; sem isso devolve
 * "não configurado" e nada quebra. A ponte NUNCA movimenta dinheiro: só lê saldo e extrato.
 *
 * segredos.json:
 *  "pluggy": { "clientId": "...", "clientSecret": "...", "itemIds": ["id da conexão do Nubank"] }
 *  "tuya":   { "clientId": "...", "clientSecret": "...", "deviceId": "...", "regiao": "us|eu|cn|in", "escalaKwh": 1000 }
 *  "mapas":  { "chave": "...", "casa": "endereço de saída padrão" }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { lerSegredos } = require('./cripto');
const { dia } = require('./saude');
const fluxo = require('./fluxo');

const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const real = (n) => 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Nome do banco ou cartão do jeito que se fala: "Nu Pagamentos S.A. - Instituição de Pagamento" → "Nubank". */
function nomeCurto(nome) {
  let s = String(nome || '').trim();
  if (/^nu pagamentos/i.test(s)) return 'Nubank';
  s = s.replace(/\s*-?\s*institui[cç][aã]o de pagamento/i, '').replace(/\bs\/a\b/gi, '').replace(/\bs\.a\.?(?=\s|$)/gi, '')
    .replace(/\b(internet|ltda|credit|cr[eé]dito)\b/gi, '').replace(/\s+-\s*$/, '').replace(/\s+/g, ' ').trim();
  if (s && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return s || String(nome || '');
}

/** "• Nubank: R$ 12,30" por conta; as zeradas viram uma linha só ("• 2 sem saldo"). */
function linhasDeContas(lista) {
  const semValor = lista.filter((c) => c.aConferir), vivas = lista.filter((c) => !c.aConferir && Math.abs(Number(c.balance) || 0) >= 0.005);
  const zeradas = lista.length - vivas.length - semValor.length;
  return [...semValor.map((c) => `• ${nomeCurto(c.name)}: a conferir`), ...vivas.map((c) => `• ${nomeCurto(c.name)}: ${real(c.balance)}`), ...(zeradas ? [`• ${zeradas} sem saldo`] : [])];
}
/** Descrição de transação do banco sem o lixo: "Pagamento efetuado|UNIFIQUE   TELECOM" → "UNIFIQUE TELECOM". */
function limparDescricao(d) {
  return String(d || '').replace(/^\s*(pagamento efetuado|compra no d[eé]bito|transfer[eê]ncia enviada)\s*\|\s*/i, '').replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** Monta o balanço com o que já existe; cada parte que faltar é simplesmente omitida (nunca inventa número). */
function textoBalanco({ dados = null, gastos = '', mes = '', pagar = '', hoje = new Date() } = {}) {
  const dd = String(hoje.getDate()).padStart(2, '0') + '/' + String(hoje.getMonth() + 1).padStart(2, '0');
  const linhas = (t) => String(t || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const L = [`💰 *Balanço de ${dd}*`];
  if (dados) {
    const mostrar = linhasDeContas;
    L.push('', `🏦 *Em conta*: ${real(dados.totalBanco)}`, ...mostrar(dados.banco));
    if ((dados.cartao || []).length) L.push('', `💳 *Cartões* (${dados.proxima ? 'próxima fatura' : 'o que o banco mostra'}): ${real(dados.totalCartao)}${dados.cartao.some((c) => c.aConferir) ? ' (incompleto: há fatura a conferir)' : ''}`, ...mostrar(dados.cartao), '', `➖ *Se pagar os cartões, sobra*: ${real(dados.totalBanco - dados.totalCartao)}`);
  } else L.push('', '🏦 Não consegui ler o saldo do banco agora (Pluggy). O resto do balanço vem abaixo.');
  const g = linhas(gastos);
  if (g.length) L.push('', ...g.slice(0, 4));
  const m = linhas(mes).filter((l) => /^(⚠️|Entradas:|Despesas:|Saldo previsto)/.test(l));
  if (m.length) L.push('', '📒 *Contas lançadas neste mês*', ...m);
  const p = linhas(pagar);
  if (p.length) L.push('', '⏰ *A pagar*', ...p.slice(0, 8));
  return L.join('\n');
}

function criarFinancas({ base, estado, salvarEstado, claude, log = () => {}, meus = [] }) {
  let avisoCofre = false;
  const seg = () => {
    try { const dados = lerSegredos(base); avisoCofre = false; return dados; }
    catch {
      if (!avisoCofre) log('! finanças: credenciais locais indisponíveis');
      avisoCofre = true;
      return {};
    }
  };
  const F = (estado.financas = estado.financas || {});
  F.energia = F.energia || {};
  F.nossos = F.nossos || []; F.outros = F.outros || []; // pessoas que o dono disse que são (ou não são) dinheiro da casa
  const nomes = () => ({ meus, nossos: F.nossos, outros: F.outros });
  /** Resposta à pergunta "o dinheiro de Fulano é da casa?". */
  function contaNossa(nome, sim) {
    const k = norm(nome).replace(/\s+/g, ' ').trim(); if (k.length < 5) return '';
    F.nossos = F.nossos.filter((x) => x !== k).concat(sim ? [k] : []); F.outros = F.outros.filter((x) => x !== k).concat(sim ? [] : [k]); salvarEstado();
    return sim ? `Certo: dinheiro com ${nome} é da casa: conto só a diferença entre o que veio e o que foi.` : `Certo: dinheiro com ${nome} conta como entrada e saída.`;
  }

  // ============ Pluggy ============
  let chavePluggy = null, chaveExpira = 0;
  const pluggyOk = () => { const p = seg().pluggy || {}; return !!(p.clientId && p.clientSecret && (p.itemIds || []).length); };
  /** A Pluggy tem UMA url só: o sandbox são conectores de teste (`GET /connectors?sandbox=true`), não um host separado. */
  const pluggyBase = () => 'https://api.pluggy.ai';
  async function pluggy(caminho, sinal) {
    sinal?.throwIfAborted();
    const noPrazo = (ms) => sinal ? AbortSignal.any([sinal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
    const p = seg().pluggy || {};
    if (!pluggyOk()) throw new Error('Pluggy não configurado');
    if (!chavePluggy || Date.now() > chaveExpira) {
      const r = await fetch(pluggyBase() + '/auth', { signal: noPrazo(25000), method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: p.clientId, clientSecret: p.clientSecret }) });
      const j = await r.json(); if (!r.ok || !j.apiKey) throw new Error(`Pluggy recusou a chave (${r.status})`);
      chavePluggy = j.apiKey; chaveExpira = Date.now() + 100 * 60000;
    }
    const r = await fetch(pluggyBase() + caminho, { signal: noPrazo(30000), headers: { 'X-API-KEY': chavePluggy } });
    const j = await r.json(); if (!r.ok) throw new Error(`Pluggy ${r.status}: ${j.message || ''}`);
    return j;
  }
  async function contas(sinal) {
    const out = [];
    for (const item of (seg().pluggy || {}).itemIds || []) out.push(...((await pluggy(`/accounts?itemId=${item}`, sinal)).results || []));
    return out;
  }
  async function transacoes(dias = 35, sinal) {
    const de = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10), ate = dia();
    const out = [];
    for (const c of await contas(sinal)) out.push(...await transacoesDe(c, de, ate, sinal));
    const ditas = (estado.banco || {}).recarga || {}; // o que o dono respondeu em "é o VR ou saque do cartão?"
    for (const t of out) { const r = (ditas[String(t.id || '').slice(0, 40)] || {}).e; if (r) t.recargaDono = r; }
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  async function transacoesDe(c, de, ate, sinal) {
    const out = [];
    // API v2, paginação por cursor: a /transactions antiga foi desligada pela Pluggy (410).
    let caminho = `/v2/transactions?accountId=${c.id}&dateFrom=${de}&dateTo=${ate}`;
    for (let pagina = 0; pagina < 20; pagina += 1) {
      const j = await pluggy(caminho, sinal);
      out.push(...(j.results || []).map((t) => ({ ...t, conta: c.name, contaTipo: c.type })));
      if (!j.next) break;
      const prox = String(j.next);
      caminho = '/v2/transactions' + (prox.startsWith('?') ? prox : '?' + prox);
    }
    return out;
  }
  /** Financiamentos (ex.: casa) das conexões Pluggy: parcelas, saldo devedor e pagamentos feitos. Nada de número de contrato. */
  async function financiamentos() {
    const out = [];
    for (const item of (seg().pluggy || {}).itemIds || []) {
      const lista = ((await pluggy(`/loans?itemId=${item}`)).results || []).filter((l) => l.kind === 'FINANCING');
      for (const l of lista) {
        const x = await pluggy(`/loans/${l.id}`);
        const ins = x.installments || {}, pg = x.payments || {};
        const pagos = (pg.releases || []).map((r) => ({ data: String(r.paidDate || '').slice(0, 10), valor: Number(r.paidAmount) || 0, extra: !!r.isOverParcelPayment })).filter((r) => r.data && r.valor).sort((a, b) => b.data.localeCompare(a.data));
        out.push({ id: x.id, nome: x.productName || 'Financiamento', valorContrato: x.contractAmount || 0, contratoEm: String(x.contractDate || '').slice(0, 10), fimEm: String(x.dueDate || '').slice(0, 10), total: ins.totalNumberOfInstallments || 0, pagas: ins.paidInstallments || 0, aVencer: ins.dueInstallments || 0, atrasadas: ins.pastDueInstallments || 0, saldoDevedor: pg.contractOutstandingBalance == null ? null : Number(pg.contractOutstandingBalance), pagamentos: pagos.slice(0, 12) });
      }
    }
    return out;
  }
  /** Cada cartão com a próxima fatura e as compras parceladas (ver cartoes.js). Só leitura. */
  async function cartoes() {
    const { montarCartao, pagamentosDeFaturaNoExtrato } = require('./cartoes');
    const out = [], hoje = dia(), de = new Date(Date.now() - 130 * 86400000).toISOString().slice(0, 10), ate = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10);
    for (const item of (seg().pluggy || {}).itemIds || []) {
      const cs = (await pluggy(`/accounts?itemId=${item}`)).results || [], banco = cs.find((c) => c.type === 'BANK');
      const cartoesDoItem = cs.filter((x) => x.type === 'CREDIT');
      let pagamentos = [];
      if (banco && cartoesDoItem.length === 1) {
        try { pagamentos = pagamentosDeFaturaNoExtrato(await transacoesDe(banco, de, ate)); }
        catch (e) { log(`! cartões: extrato do banco ${nomeCurto(banco.name)}: ${e.message}`); }
      }
      for (const c of cartoesDoItem) {
        const faturas = (await pluggy(`/bills?accountId=${c.id}`)).results || [];
        const trs = await transacoesDe(c, de, ate);
        let nome = nomeCurto(c.name); // "Visa Gold" sozinho não diz de que banco é
        if (banco && /^(visa|master|elo|gold|platinum|black|cart[aã]o)/i.test(nome)) nome = nomeCurto(banco.name) + ' ' + nome;
        out.push(montarCartao({ nome, conta: c, faturas, trs, hoje, pagamentos: cartoesDoItem.length === 1 ? pagamentos : [] }));
      }
    }
    return out;
  }
  /** Contas do banco separadas dos cartões, com os totais (só leitura). */
  async function balanco(sinal) {
    const cs = await contas(sinal);
    const cartao = cs.filter((c) => c.type === 'CREDIT' || c.subtype === 'CREDIT_CARD');
    const banco = cs.filter((c) => !cartao.includes(c));
    const soma = (l) => l.reduce((a, c) => a + (Number(c.balance) || 0), 0);
    return { banco, cartao, totalBanco: soma(banco), totalCartao: soma(cartao) };
  }
  async function saldo(sinal) {
    const d = await balanco(sinal);
    return ['🏦 *Saldo*', `Em conta: ${real(d.totalBanco)}`, ...linhasDeContas(d.banco),
      ...(d.cartao.length ? ['', `💳 Cartões (o que o banco mostra): ${real(d.totalCartao)}`, ...linhasDeContas(d.cartao)] : [])].join('\n');
  }
  /** Assinaturas no cartão ou no débito (ver fluxo.js). trs opcional: aproveita um extrato já lido. */
  const assinaturas = async (trs = null, sinal) => fluxo.assinaturas(trs || await transacoes(100, sinal));
  /** Quanto tem em cada conta e quanto está guardado (só o que o banco informa; o rendimento da InfinitePay não aparece). */
  async function saldos() {
    const cs = (await contas()).filter((c) => c.type === 'BANK'), guardado = [];
    for (const item of (seg().pluggy || {}).itemIds || []) {
      const inv = await pluggy(`/investments?itemId=${item}`).catch(() => ({ results: [] })), b = cs.find((c) => c.itemId === item);
      const v = (inv.results || []).filter((x) => x.status !== 'TOTAL_WITHDRAWAL').reduce((s, x) => s + (Number(x.balance) || 0), 0);
      if (v > 0.005) guardado.push({ id: b && b.id, nome: b ? nomeCurto(b.name) : 'Investimentos', valor: Math.round(v * 100) / 100 });
    }
    const soma = (l, k) => Math.round(l.reduce((s, x) => s + (Number(x[k]) || 0), 0) * 100) / 100;
    const lista = cs.map((c) => ({ id: c.id, nome: nomeCurto(c.name), valor: Number(c.balance) || 0 }));
    return { em: Date.now(), contas: lista, total: soma(lista, 'valor'), guardado, totalGuardado: soma(guardado, 'valor') };
  }
  /** Dias desde o dia 1 de n-1 meses atrás, para não cortar o primeiro mês no meio. */
  const diasDeMeses = (n, h = new Date()) => Math.ceil((h - new Date(h.getFullYear(), h.getMonth() - n + 1, 1)) / 86400000) + 1;
  async function textoMeses(sinal) {
    const h = new Date(), ms = [1, 0].map((i) => { const d = new Date(h.getFullYear(), h.getMonth() - i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
    return '📊 Entrou e saiu de verdade (sem Pix entre as suas contas, aplicação nem compra no cartão contada duas vezes)\n' + fluxo.porMes(await transacoes(diasDeMeses(2), sinal), ms, nomes()).map((m) =>
      `\n*${m.mes.slice(5)}/${m.mes.slice(0, 4)}*\nEntrou: ${real(m.entradas)}\nSaiu: ${real(m.saidas)}\n${m.guardou < 0 ? 'Tirou do que estava guardado' : 'Guardou'}: ${real(Math.abs(m.guardou))}\n` + m.paraOnde.slice(0, 6).map((g) => `• ${g.nome}: ${real(g.valor)}`).join('\n')).join('\n');
  }
  const { lerJsonSeguro, gravarJsonSeguro } = require('./armazem-json');
  const arquivoComprovantes = path.join(base, 'comprovantes.json');
  const listaValida = (x) => Array.isArray(x);
  // M05: arquivo ilegível não vira lista vazia (a próxima gravação apagaria o histórico): usa a cópia válida
  function comprovantes() { return lerJsonSeguro(arquivoComprovantes, [], { validar: listaValida }).dados; }
  /** Pix: liga o comprovante recebido à transação do Nubank (mesmo valor, até 2 dias de diferença). */
  function vincular(trans) {
    const comp = comprovantes();
    return trans.map((t) => {
      const v = Math.abs(t.amount);
      const c = comp.find((x) => Math.abs(x.valor - v) < 0.005 && Math.abs((new Date(x.data) - new Date(t.date)) / 86400000) <= 2);
      return { ...t, comprovante: c ? c.arquivo : null };
    });
  }
  async function extrato(n = 10, sinal) {
    const l = vincular((await transacoes(30, sinal)).filter((t) => t.type === 'DEBIT' || t.amount < 0)).slice(0, n);
    return '🧾 Últimas saídas\n' + l.map((t) => `• ${String(t.date).slice(5, 10).split('-').reverse().join('/')} ${brl(Math.abs(t.amount))} ${limparDescricao(t.description)}${t.comprovante ? ' 📎' : ''}`).join('\n');
  }
  /** Lê um comprovante salvo (valor/data) e guarda em comprovantes.json para a vinculação. */
  async function registrarComprovante(arquivo) {
    const r = await claude('haiku', `Leia o arquivo ${arquivo} com a ferramenta Read. Responda só um JSON {"valor": número, "data": "AAAA-MM-DD", "para": "nome"}.`, 'Você extrai dados de comprovantes de pagamento. Responda apenas o JSON.', { ferramentas: 'Read', pasta: path.dirname(arquivo) });
    const j = JSON.parse((r.match(/\{[\s\S]*\}/) || ['{}'])[0]);
    if (!j.valor || !j.data) throw new Error('não achei valor e data no comprovante');
    const l = comprovantes(); l.push({ arquivo: path.basename(arquivo), valor: Number(j.valor), data: j.data, para: j.para || '' });
    gravarJsonSeguro(arquivoComprovantes, l.slice(-500), { validar: listaValida });
    return j;
  }

  // ============ Tuya (energia) ============
  const REGIOES = { us: 'https://openapi.tuyaus.com', eu: 'https://openapi.tuyaeu.com', cn: 'https://openapi.tuyacn.com', in: 'https://openapi.tuyain.com' };
  let tokenTuya = null, tokenExpira = 0;
  const tuyaOk = () => { const t = seg().tuya || {}; return !!(t.clientId && t.clientSecret && t.deviceId); };
  async function tuya(caminho) {
    const t = seg().tuya || {}; if (!tuyaOk()) throw new Error('Tuya não configurado');
    const assinar = (comToken) => {
      const agora = String(Date.now()), vazio = crypto.createHash('sha256').update('').digest('hex');
      const str = ['GET', vazio, '', caminho].join('\n');
      const sign = crypto.createHmac('sha256', t.clientSecret).update(t.clientId + (comToken ? tokenTuya : '') + agora + str).digest('hex').toUpperCase();
      return { client_id: t.clientId, sign, t: agora, sign_method: 'HMAC-SHA256', ...(comToken ? { access_token: tokenTuya } : {}) };
    };
    const host = REGIOES[t.regiao || 'us'];
    if (!tokenTuya || Date.now() > tokenExpira) {
      const caminhoToken = '/v1.0/token?grant_type=1'; const saved = caminho; caminho = caminhoToken;
      const r = await (await fetch(host + caminhoToken, { headers: assinar(false) })).json();
      if (!r.success) throw new Error(`Tuya recusou: ${r.msg || r.code}`);
      tokenTuya = r.result.access_token; tokenExpira = Date.now() + (r.result.expire_time - 60) * 1000; caminho = saved;
    }
    const r = await (await fetch(host + caminho, { headers: assinar(true) })).json();
    if (!r.success) throw new Error(`Tuya: ${r.msg || r.code}`);
    return r.result;
  }
  async function energia() {
    const t = seg().tuya || {};
    const status = await tuya(`/v1.0/devices/${t.deviceId}/status`);
    const g = (c) => (status.find((x) => x.code === c) || {}).value;
    const esc = t.escalaKwh || 1000;
    const total = g('add_ele') != null ? g('add_ele') / esc : null; // kWh acumulado
    const potencia = g('cur_power') != null ? g('cur_power') / 10 : null; // W
    if (total != null) { const d = (F.energia[dia()] = F.energia[dia()] || { inicio: total }); d.fim = total; salvarEstado(); }
    return { total, potencia, tensao: g('cur_voltage') != null ? g('cur_voltage') / 10 : null };
  }
  async function textoEnergia() {
    const e = await energia(); const hoje = F.energia[dia()];
    const tarifa = Number((seg().tuya || {}).tarifaKwh || 0);
    const kwh = hoje && hoje.fim != null ? hoje.fim - hoje.inicio : null;
    return `⚡ Energia agora: ${e.potencia != null ? e.potencia.toFixed(0) + ' W' : '?'}${e.tensao ? ` (${e.tensao.toFixed(0)} V)` : ''}\nHoje: ${kwh != null ? kwh.toFixed(2) + ' kWh' : '?'}${kwh != null && tarifa ? ` ≈ ${brl(kwh * tarifa)}` : ''}${e.total != null ? `\nMedidor: ${e.total.toFixed(1)} kWh` : ''}`;
  }

  // ============ Mapas (hora de sair) ============
  const mapasOk = () => true; // funciona com ou sem chave: sem chave usa OpenStreetMap
  /** Segundos de viagem de carro agora, com trânsito. */
  /** Tempo e distância até o destino: carro (com trânsito) e moto (Routes API; sem moto, ~85% do carro). Uber é estimativa. */
  async function rotasGoogle(m, origem, destino) {
    const um = async (modo) => {
      const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': m.chave, 'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters' },
        body: JSON.stringify({ origin: { address: origem || m.casa || '' }, destination: { address: destino }, travelMode: modo, ...(modo === 'DRIVE' ? { routingPreference: 'TRAFFIC_AWARE' } : {}), languageCode: 'pt-BR' }) });
      const j = await r.json(); const rt = j.routes && j.routes[0];
      if (!r.ok || !rt) throw new Error(`Rotas ${modo}: ${(j.error && j.error.message) || r.status}`);
      return { s: parseInt(rt.duration, 10), km: (rt.distanceMeters || 0) / 1000 };
    };
    const carro = await um('DRIVE');
    let moto; try { moto = await um('TWO_WHEELER'); moto.estimado = false; } catch { moto = { s: Math.round(carro.s * 0.85), km: carro.km, estimado: true }; }
    const u = m.uber || {}; const uber = { s: carro.s + 4 * 60, preco: Math.max(u.minimo || 8, (u.base || 4) + carro.km * (u.km || 1.9) + carro.s / 60 * (u.min || 0.4)) };
    return { carro, moto, uber };
  }

  // ---------- rotas sem chave (OpenStreetMap): gratuito, sem cadastro ----------
  const UA = 'ponte-whatsapp-slack/1.0 (uso pessoal no PC do dono)';
  const cacheGeo = new Map(), cacheRota = new Map();
  async function buscarJson(url, timeoutMs = 15000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': UA, accept: 'application/json' } });
      if (!r.ok) throw new Error('respondeu ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  async function geocodificar(endereco) {
    const k = String(endereco || '').trim().toLowerCase();
    if (!k) throw new Error('faltou o endereço');
    const guardado = cacheGeo.get(k);
    if (guardado && Date.now() - guardado.em < 7 * 86400000) return guardado.valor;
    const j = await buscarJson('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q: endereco, format: 'json', limit: '1', countrycodes: 'br' }));
    const p = Array.isArray(j) && j[0];
    if (!p) throw new Error('endereço não encontrado: ' + endereco);
    const valor = { lat: Number(p.lat), lon: Number(p.lon) };
    cacheGeo.set(k, { em: Date.now(), valor });
    return valor;
  }
  async function rotaOSM(origem, destino) {
    const k = origem + '→' + destino;
    const guardado = cacheRota.get(k);
    if (guardado && Date.now() - guardado.em < 30 * 60000) return guardado.valor;
    const [a, b] = await Promise.all([geocodificar(origem), geocodificar(destino)]);
    const j = await buscarJson('https://router.project-osrm.org/route/v1/driving/' + a.lon + ',' + a.lat + ';' + b.lon + ',' + b.lat + '?overview=false');
    const rt = j.routes && j.routes[0];
    if (!rt) throw new Error('rota não encontrada');
    const valor = { s: Math.round(rt.duration), km: rt.distance / 1000 };
    cacheRota.set(k, { em: Date.now(), valor });
    return valor;
  }

  /** Tempo e distância: carro, moto (~85% do carro) e Uber (estimativa). Usa Google se houver chave; senão, OpenStreetMap. */
  async function rotas(origem, destino) {
    const m = seg().mapas || {};
    const o = origem || m.casa || '';
    let carro, moto;
    if (m.chave) {
      const g = await rotasGoogle(m, o, destino);
      carro = g.carro; moto = g.moto;
    } else {
      carro = await rotaOSM(o, destino);
      carro.semTransito = true; // OSM não tem trânsito em tempo real
      moto = { s: Math.round(carro.s * 0.85), km: carro.km, estimado: true };
    }
    const u = m.uber || {};
    const uber = { s: carro.s + 4 * 60, preco: Math.max(u.minimo || 8, (u.base || 4) + carro.km * (u.km || 1.9) + carro.s / 60 * (u.min || 0.4)) };
    return { carro, moto, uber };
  }

  async function duracaoComTransito(origem, destino) {
    const m = seg().mapas || {};
    if (!m.chave) { const r = await rotaOSM(origem || m.casa || '', destino); return r.s; }
    const u = 'https://maps.googleapis.com/maps/api/distancematrix/json?' + new URLSearchParams({ origins: origem || m.casa || '', destinations: destino, departure_time: 'now', mode: 'driving', language: 'pt-BR', key: m.chave });
    const j = await (await fetch(u)).json();
    const el = j.rows && j.rows[0] && j.rows[0].elements[0];
    if (!el || el.status !== 'OK') throw new Error(`Mapas: ${(el && el.status) || j.status}${j.error_message ? ' ' + j.error_message : ''}`);
    return (el.duration_in_traffic || el.duration).value;
  }

  async function lerBanco(tipo, sinal) {
    if (!pluggyOk()) return null;
    if (tipo === 'saldo') return saldo(sinal);
    if (tipo === 'extrato') return extrato(10, sinal);
    if (tipo === 'fluxo') return textoMeses(sinal);
    if (tipo === 'assinaturas') return (await assinaturas(null, sinal))
      .map((a) => `• ${limparDescricao(a.nome)}: ${brl(a.valor)}/mês`).join('\n') || '🔁 Não achei assinaturas nos últimos 3 meses.';
    return null;
  }

  async function comando(t) {
    try {
      if (/^saldo$/.test(t)) return pluggyOk() ? await saldo() : '🏦 O Pluggy ainda não está ligado (veja o LEIAME, seção 5p).';
      if (/^extrato$/.test(t)) return pluggyOk() ? await extrato() : '🏦 O Pluggy ainda não está ligado (veja o LEIAME, seção 5p).';
      if (/^(mes a mes|entrou e saiu|entradas e saidas|quanto (entrou|saiu|gastei no banco).{0,20})$/.test(t)) return pluggyOk() ? await textoMeses() : '🏦 O banco ainda não está ligado.';
      if (/^assinaturas$/.test(t)) return pluggyOk() ? ((await assinaturas()).map((a) => `• ${limparDescricao(a.nome)}: ${brl(a.valor)}/mês`).join('\n') || '🔁 Não achei assinaturas nos últimos 3 meses.') : '🏦 O Pluggy ainda não está ligado (veja o LEIAME, seção 5p).';
      if (/^(energia|luz|consumo de energia)$/.test(t)) return tuyaOk() ? await textoEnergia() : '⚡ O medidor Tuya ainda não está ligado (veja o LEIAME, seção 5p).';
    } catch (e) { return `⚠️ ${e.message}`; }
    return null;
  }

  return { comando, lerBanco, saldo, balanco, cartoes, saldos, nomes, contaNossa, diasDeMeses, textoMeses, financiamentos, extrato, assinaturas, transacoes, vincular, registrarComprovante, energia, textoEnergia, duracaoComTransito, rotas, pluggyOk, tuyaOk, mapasOk };
}
module.exports = { criarFinancas, textoBalanco, nomeCurto, linhasDeContas, limparDescricao };
