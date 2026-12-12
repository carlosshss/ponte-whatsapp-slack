// Painel web (só você): gráficos de gastos, controle de avisos e das respostas no chat.
// Segurança: senha única com hash scrypt (painel-senha.json), limite de tentativas, sessão que expira,
// cookie HttpOnly + SameSite=Strict (+ Secure em HTTPS), token CSRF nas ações, cabeçalhos CSP, só 127.0.0.1 por padrão.
// NÃO mostra nada do cofre (senhas, CPF, documentos) nem conteúdo de conversas.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SESSAO_MAX_MS = 2 * 3600000, SESSAO_OCIOSA_MS = 30 * 60000;
const MAX_FALHAS = 5; // só para o log: a partir daqui avisa de senhas erradas (não bloqueia)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function hashSenha(senha, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(senha), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex') };
}
function conferirSenha(senha, reg) {
  try {
    const a = Buffer.from(hashSenha(senha, reg.salt).hash, 'hex'), b = Buffer.from(reg.hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}

function criarPainel({ base, estado, salvarEstado, log, opcoes, extras, mercado, financas, bancoPend = () => [], melhoriasLista = () => [], aoMelhoria = null, aoReiniciar = null, tiposAvisos, iaStatus = null, aoMudarIA = null, agentes = null, host = '127.0.0.1', porta = 3998, https = false, hostsPermitidos = [] }) {
  const ARQ_SENHA = path.join(base, 'painel-senha.json');
  const PASTA = path.join(base, 'painel-web');
  const redeLocal = host !== '127.0.0.1' && host !== 'localhost' && host !== '::1';
  const sessoes = new Map(); // id -> { csrf, criada, ultima }
  const falhas = new Map();  // ip -> { n, ate }
  let servidor = null;
  const lerSenha = () => { try { return JSON.parse(fs.readFileSync(ARQ_SENHA, 'utf8')); } catch { return null; } };
  const mesDe = (d) => String(d).slice(0, 7);
  const brl = (n) => Math.round(n * 100) / 100;

  // ---------- dados ----------
  function mesesAtras(n) { const o = []; const d = new Date(); d.setDate(1); for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); o.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`); } return o; }
  let cacheBanco = { em: 0, dados: null };
  async function banco() {
    if (!financas || !financas.pluggyOk()) return { conectado: false };
    if (Date.now() - cacheBanco.em < 10 * 60000 && cacheBanco.dados) return cacheBanco.dados;
    try {
      const trs = await financas.transacoes(95);
      const por = {};
      for (const t of trs) {
        const m = mesDe(t.date); const e = (por[m] = por[m] || { entradas: 0, saidas: 0 });
        const v = Number(t.amount) || 0;
        const credito = t.type === 'CREDIT' || (v > 0 && t.type !== 'DEBIT');
        if (credito && t.contaTipo === 'CREDIT') continue; // no cartão, crédito é compra cancelada ou pagamento da fatura: não é entrada
        if (credito) e.entradas += Math.abs(v); else e.saidas += Math.abs(v);
      }
      const meses = mesesAtras(4).map((m) => ({ mes: m, entradas: brl((por[m] || {}).entradas || 0), saidas: brl((por[m] || {}).saidas || 0) }));
      const hoje = new Date(), dm = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate(), passado = Math.max(1, hoje.getDate());
      const atual = meses[meses.length - 1];
      const projecao = { saidas: brl(atual.saidas / passado * dm), entradas: atual.entradas };
      const assin = await financas.assinaturas().catch(() => []);
      cacheBanco = { em: Date.now(), dados: { conectado: true, meses, projecao, assinaturas: assin.slice(0, 10) } };
      return cacheBanco.dados;
    } catch (e) { return { conectado: true, erro: String(e.message).slice(0, 120) }; }
  }
  // ---------- servidor (máquina onde a ponte roda: hoje o PC, depois o S20) ----------
  async function dadosServidor() {
    const os = require('os');
    const s = {
      nome: os.hostname(),
      plataforma: `${os.platform()} ${os.release()} (${os.arch()})`,
      node: process.version,
      noAr: Math.round(os.uptime()),
      nucleos: os.cpus().length,
      modelo: String((os.cpus()[0] || {}).model || '').replace(/\s+/g, ' ').trim(),
      carga: os.loadavg().map((x) => Math.round(x * 100) / 100),
      memoria: { total: os.totalmem(), livre: os.freemem() },
      processoMb: Math.round(process.memoryUsage().rss / 1048576),
    };
    try {
      const st = fs.statfsSync(base);
      s.disco = { total: st.blocks * st.bsize, livre: st.bavail * st.bsize };
    } catch { /* sem statfs: mostra só memória */ }
    // Bateria do celular (Android/Termux): os arquivos do kernel, quando legíveis.
    for (const p of ['/sys/class/power_supply/battery/capacity', '/sys/class/power_supply/BAT0/capacity']) {
      try { const v = Number(String(fs.readFileSync(p, 'utf8')).trim()); if (Number.isFinite(v)) { s.bateria = v; break; } } catch { /* sem bateria */ }
    }
    try { s.bateriaEstado = String(fs.readFileSync('/sys/class/power_supply/battery/status', 'utf8')).trim(); } catch { /* opcional */ }
    // Estação do WhatsApp (pode estar nesta máquina ou em outra, via ZAP_URL).
    const zapUrl = String(process.env.ZAP_URL || 'http://127.0.0.1:3994').replace(/\/$/, '');
    let token = String(process.env.ZAP_TOKEN || '');
    if (!token) { try { token = String(fs.readFileSync(path.join(base, 'zap', 'token.txt'), 'utf8')).trim(); } catch { /* sem token */ } }
    s.estacao = { url: zapUrl, ok: false };
    if (token) {
      try {
        const r = await fetch(`${zapUrl}/status?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(2500) });
        const j = await r.json();
        s.estacao = { url: zapUrl, ok: true, pronto: !!j.pronto, numero: j.numero || '' };
      } catch (e) { s.estacao.motivo = String(e.message).slice(0, 80); }
    } else s.estacao.motivo = 'sem token da estação';
    return s;
  }

  async function dados() {
    const ms = mesesAtras(6);
    const gastos = (estado.extras && estado.extras.gastos) || [];
    const cats = {};
    for (const g of gastos) { const m = mesDe(g.dia); if (!ms.includes(m)) continue; const c = (cats[g.cat] = cats[g.cat] || {}); c[m] = (c[m] || 0) + g.valor; }
    const porCategoria = Object.entries(cats).map(([cat, v]) => ({ cat, valores: ms.map((m) => brl(v[m] || 0)) })).sort((a, b) => b.valores.reduce((x, y) => x + y, 0) - a.valores.reduce((x, y) => x + y, 0));
    const comb = ms.map((m) => { const gs = gastos.filter((g) => g.cat === 'combustível' && mesDe(g.dia) === m); const bruto = gs.filter((g) => g.valor > 0).reduce((a, g) => a + g.valor, 0); const dev = -gs.filter((g) => g.valor < 0).reduce((a, g) => a + g.valor, 0); return { mes: m, bruto: brl(bruto), devolvido: brl(dev), liquido: brl(bruto - dev) }; });
    const hoje = new Date(), mAtual = ms[ms.length - 1];
    const totalMes = brl(gastos.filter((g) => mesDe(g.dia) === mAtual).reduce((a, g) => a + g.valor, 0));
    const dm = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
    const mp = estado.mercadoProd || {};
    const compras = (mp.compras || []);
    const porItem = {};
    const corte = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    for (const c of compras.filter((x) => x.dia >= corte)) { const k = c.nome.toLowerCase(); const e = (porItem[k] = porItem[k] || { nome: c.nome, vezes: 0, total: 0 }); e.vezes++; e.total += c.total; }
    const maisCompra = Object.values(porItem).sort((a, b) => b.total - a.total).slice(0, 8).map((e) => ({ ...e, total: brl(e.total) }));
    const sugestoes = (mp.itens || []).map((i) => {
      const o = (i.ofertas || [])[0];
      let veredito = 'sem oferta', economia = null;
      if (o && i.pagoUnit > 0) { economia = Math.round((i.pagoUnit - o.preco_unit) / i.pagoUnit * 1000) / 10; veredito = economia >= 5 ? 'vale a pena' : 'não vale'; }
      return { id: i.id, nome: i.nome, pago: brl(i.pago), pagoUnit: brl(i.pagoUnit), base: i.base, melhor: o ? { preco_unit: brl(o.preco_unit), loja: String(o.loja || '').slice(0, 40), link: /^https:\/\//.test(o.link || '') ? o.link : '' } : null, economia, veredito };
    });
    const A = estado.avisos || {};
    // Vigias de preço ativos (mercadoProd.itens) — só o essencial, sem links nem conversas.
    const vigias = (mp.itens || []).slice(-10).map((i) => {
      const o = (i.ofertas || [])[0];
      return { id: i.id, nome: String(i.nome).slice(0, 60), pagoUnit: brl(i.pagoUnit), base: i.base, melhor: o ? brl(o.preco_unit) : null, loja: o ? String(o.loja || '').slice(0, 40) : '' };
    });
    // Água e calorias de hoje (bemestar) — só números do dia, nada de refeições detalhadas.
    const B = estado.bemestar || {};
    const diaHoje = (() => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; })();
    const refHoje = (B.refeicoes || []).filter((r) => r.dia === diaHoje);
    const aguaHoje = ((B.agua && B.agua.copos) || []).filter((c) => c.dia === diaHoje).reduce((s, c) => s + (Number(c.ml) || 0), 0);
    const bemEstar = {
      kcal: refHoje.reduce((s, r) => s + (Number(r.kcal) || 0), 0),
      refeicoes: refHoje.length,
      metaKcal: Number(B.metaKcal) || 0,
      aguaMl: aguaHoje,
      metaAguaMl: Number((B.agua && B.agua.metaMl) || 0),
    };
    return {
      resumo: { totalMes, projecaoMes: brl(totalMes / Math.max(1, hoje.getDate()) * dm), mes: mAtual },
      meses: ms, porCategoria, combustivel: comb, maisCompra, sugestoes,
      vigias, bemEstar,
      avisos: Object.entries(tiposAvisos).map(([k, nome]) => ({ chave: k, nome, ligado: !(A.tipos && A.tipos[k] === false) })),
      numeroAvisos: !!A.ativo,
      opcoes: opcoes ? opcoes.catalogo() : [],
      banco: await banco(),
      compromissos: ((estado.compromissos && estado.compromissos.itens) || []).filter((it) => new Date(it.quando) >= new Date(Date.now() - 3600000) && new Date(it.quando) < new Date(Date.now() + 8 * 86400000)).sort((a, b) => new Date(a.quando) - new Date(b.quando)).slice(0, 15).map((it) => ({ quando: it.quando, texto: String(it.texto).slice(0, 80), local: String(it.local || '').slice(0, 80), tipo: it.tipo })),
      melhorias: melhoriasLista(),
      servidor: await dadosServidor(),
      ias: iaStatus ? await iaStatus() : null,
      agentes: agentes ? agentes.listar() : [],
      estoque: Object.entries((estado.extras && estado.extras.estoque) || {})
        .map(([nome, e]) => ({ nome, qtd: e.qtd == null ? null : Number(e.qtd), min: e.min == null ? null : Number(e.min) }))
        .sort((a, b) => (a.qtd == null ? 1 : 0) - (b.qtd == null ? 1 : 0) || String(a.nome).localeCompare(String(b.nome))),
      contas: ((estado.compromissos && estado.compromissos.itens) || [])
        .filter((it) => it.tipo === 'prazo' && new Date(it.quando) >= new Date(Date.now() - 86400000))
        .sort((a, b) => String(a.quando).localeCompare(String(b.quando)))
        .slice(0, 10)
        .map((it) => ({ texto: String(it.texto || '').slice(0, 90), quando: it.quando })),
      semExplicacao: bancoPend().slice(-20).map((x) => ({ n: x.n, valor: brl(x.valor), desc: String(x.desc).slice(0, 40), data: x.data })),
    };
  }

  // ---------- http ----------
  const cookieDe = (req) => { const m = String(req.headers.cookie || '').match(/(?:^|;\s*)painel=([a-f0-9]{64})/); return m ? m[1] : null; };
  function sessaoDe(req) {
    const id = cookieDe(req); const s = id && sessoes.get(id); const agora = Date.now();
    if (!s) return null;
    if (agora - s.criada > SESSAO_MAX_MS || agora - s.ultima > SESSAO_OCIOSA_MS) { sessoes.delete(id); return null; }
    s.ultima = agora; return { id, ...s };
  }
  function cabecalhos(extra = {}) {
    return { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...(https ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}), ...extra };
  }
  const json = (res, st, o, extra) => { res.writeHead(st, cabecalhos({ 'Content-Type': 'application/json; charset=utf-8', ...extra })); res.end(JSON.stringify(o)); };
  function lerCorpo(req, max = 4096) {
    return new Promise((ok, erro) => {
      let n = 0; const b = [];
      req.on('data', (c) => { n += c.length; if (n > max) { erro(new Error('grande')); req.destroy(); } else b.push(c); });
      req.on('end', () => { try { ok(JSON.parse(Buffer.concat(b).toString('utf8') || '{}')); } catch { erro(new Error('json')); } });
      req.on('error', erro);
    });
  }
  // Rede local: aceita o Host se for IP privado (192.168.x, 10.x, 172.16-31.x) ou o nome do PC; recusa origens fora da rede local.
  // Tailscale usa a faixa CGNAT 100.64.0.0/10 (e nomes *.ts.net no MagicDNS): vale como rede privada.
  const cgnat = (ip) => { const m = String(ip).match(/^100\.(\d+)\./); return !!m && Number(m[1]) >= 64 && Number(m[1]) <= 127; };
  const ipPrivado = (ip) => cgnat(ip) || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip) || ip === '::1';
  const limpaIp = (ip) => String(ip || '').replace(/^::ffff:/, '');
  const hostOk = (req) => {
    const h = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    if (['127.0.0.1', 'localhost', '[::1]'].includes(h) || hostsPermitidos.includes(h)) return true;
    return redeLocal && (ipPrivado(h) || /\.ts\.net$/i.test(h) || h === require('os').hostname().toLowerCase());
  };

  async function tratar(req, res) {
    if (redeLocal && !ipPrivado(limpaIp(req.socket.remoteAddress)) && !https) { res.writeHead(403, cabecalhos()); return res.end('só rede local'); }
    if (!hostOk(req)) { res.writeHead(421, cabecalhos()); return res.end('host não permitido'); }
    const url = new URL(req.url, 'http://x');
    const ip = limpaIp(req.socket.remoteAddress) || '?';
    const reg = lerSenha();
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const nome = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
      if (!/^(index\.html|app\.js|app\.css)$/.test(nome)) { res.writeHead(404, cabecalhos()); return res.end('não encontrado'); }
      res.writeHead(200, cabecalhos({ 'Content-Type': MIME[path.extname(nome)] }));
      return res.end(fs.readFileSync(path.join(PASTA, nome)));
    }
    if (url.pathname === '/api/login' && req.method === 'POST') {
      if (!reg) return json(res, 503, { erro: 'Defina a senha primeiro: node senha-painel.js' });
      const f = falhas.get(ip) || { n: 0, ate: 0 };
      let corpo; try { corpo = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (typeof corpo.senha !== 'string' || corpo.senha.length > 200 || !conferirSenha(corpo.senha, reg)) {
        f.n++; if (f.n === MAX_FALHAS) log(`painel: ${MAX_FALHAS} senhas erradas seguidas de ${ip}`);
        falhas.set(ip, f);
        await new Promise((r) => setTimeout(r, 800));
        return json(res, 401, { erro: 'Senha incorreta.' });
      }
      falhas.delete(ip);
      const id = crypto.randomBytes(32).toString('hex'), csrf = crypto.randomBytes(24).toString('hex');
      sessoes.set(id, { csrf, criada: Date.now(), ultima: Date.now() });
      return json(res, 200, { ok: true }, { 'Set-Cookie': `painel=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSAO_MAX_MS / 1000}${https ? '; Secure' : ''}` });
    }
    const s = sessaoDe(req);
    if (url.pathname === '/api/sessao') return json(res, 200, { logado: !!s, csrf: s ? s.csrf : null, semSenha: !reg });
    if (!s) return json(res, 401, { erro: 'entre com a senha' });
    if (url.pathname === '/api/sair' && req.method === 'POST') { sessoes.delete(s.id); return json(res, 200, { ok: true }, { 'Set-Cookie': 'painel=; HttpOnly; Path=/; Max-Age=0' }); }
    if (url.pathname === '/api/dados' && req.method === 'GET') return json(res, 200, await dados());
    if (url.pathname === '/api/agentes/log' && req.method === 'GET') {
      if (!agentes) return json(res, 503, { erro: 'agentes indisponíveis' });
      try { return json(res, 200, { texto: agentes.logDe(String(url.searchParams.get('nome') || ''), Number(url.searchParams.get('linhas') || 120)) }); }
      catch (e) { return json(res, 400, { erro: e.message }); }
    }
    if (url.pathname === '/api/agentes/reiniciar' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (!agentes) return json(res, 503, { erro: 'agentes indisponíveis' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      try { const pid = agentes.reiniciar(String(c.nome || '')); return json(res, 200, { ok: true, pid }); }
      catch (e) { return json(res, 400, { erro: e.message }); }
    }
    if (req.method === 'POST' && (url.pathname === '/api/melhorias' || url.pathname === '/api/reiniciar')) {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (url.pathname === '/api/reiniciar') {
        if (!aoReiniciar) return json(res, 503, { erro: 'reinício indisponível' });
        json(res, 200, { ok: true });
        setTimeout(() => Promise.resolve(aoReiniciar()).catch((e) => log(`! painel: reinício: ${e.message}`)), 300); // responde antes: os testes travam a ponte uns segundos
        return undefined;
      }
      if (!aoMelhoria) return json(res, 503, { erro: 'melhorias indisponíveis' });
      let c; try { c = await lerCorpo(req, 20000); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const r = aoMelhoria(String(c.acao || ''), c.id, c.texto);
      if (!r || !r.ok) return json(res, 400, { erro: (r && r.texto) || 'pedido inválido' });
      log(`painel: melhoria ${String(c.acao)} ${Number(c.id) || ''}`);
      return json(res, 200, r);
    }
    if (url.pathname === '/api/ia' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (!aoMudarIA) return json(res, 503, { erro: 'controle de IA indisponível' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!['auto', 'deepseek'].includes(c.modo)) return json(res, 400, { erro: 'modo desconhecido' });
      return Promise.resolve(aoMudarIA(c.modo))
        .then(async () => json(res, 200, { ok: true, ia: iaStatus ? await iaStatus() : null }))
        .catch((e) => json(res, 500, { erro: e.message }));
    }
    if (req.method === 'POST' && (url.pathname === '/api/avisos' || url.pathname === '/api/opcoes')) {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const lig = c.ligado === true;
      if (url.pathname === '/api/avisos') {
        const A = (estado.avisos = estado.avisos || { ativo: false }); A.tipos = A.tipos || {};
        const todos = c.chave === 'todos';
        if (!todos && !(c.chave in tiposAvisos)) return json(res, 400, { erro: 'tipo desconhecido' });
        for (const k of todos ? Object.keys(tiposAvisos) : [c.chave]) { if (lig) delete A.tipos[k]; else A.tipos[k] = false; }
        salvarEstado();
      } else if (!opcoes || !opcoes.definir(String(c.chave), lig)) return json(res, 400, { erro: 'opção desconhecida' });
      log(`painel: ${url.pathname.slice(5)} ${c.chave} → ${lig ? 'ligado' : 'desligado'}`);
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { erro: 'não encontrado' });
  }

  function iniciar() {
    if (servidor) return;
    if (!lerSenha()) { log('painel: sem senha definida (rode: node senha-painel.js). Painel desligado.'); return; }
    servidor = http.createServer((req, res) => { tratar(req, res).catch((e) => { log(`! painel: ${e.message}`); try { json(res, 500, { erro: 'erro interno' }); } catch { /* ignora */ } }); });
    servidor.on('error', (e) => log(`! painel: ${e.message}`));
    servidor.listen(porta, host, () => log(`painel: http://${host}:${porta}/ (senha em painel-senha.json)`));
    setInterval(() => { const a = Date.now(); for (const [k, v] of sessoes) if (a - v.criada > SESSAO_MAX_MS || a - v.ultima > SESSAO_OCIOSA_MS) sessoes.delete(k); for (const [k, v] of falhas) if (v.ate && v.ate < a) falhas.delete(k); }, 60000).unref();
  }
  return { iniciar, dados };
}
module.exports = { criarPainel, hashSenha, conferirSenha };
