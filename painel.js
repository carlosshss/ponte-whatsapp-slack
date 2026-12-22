// Painel web (só você): gráficos de gastos, controle de avisos e das respostas no chat.
// Segurança: senha única com hash scrypt (painel-senha.json), limite de tentativas, sessão que expira,
// cookie HttpOnly + SameSite=Strict (+ Secure em HTTPS), token CSRF nas ações, cabeçalhos CSP, só 127.0.0.1 por padrão.
// NÃO mostra nada do cofre (senhas, CPF, documentos) nem o conteúdo das conversas do WhatsApp.
// Aba Chat: conversa com Claude/ChatGPT/DeepSeek; o histórico fica em chats/<ia>.jsonl e o provedor
// (chave incluída) vem de `perguntarIA`, montado por ponte.js. O navegador recebe só o texto.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

// 7 dias a pedido do dono (15/12/2026), enquanto o painel está em desenvolvimento; ele pretende diminuir depois.
const SESSAO_MAX_MS = 7 * 86400000, SESSAO_OCIOSA_MS = SESSAO_MAX_MS;
const { criarLogin } = require('./painel-login');
const { sensivel, criarReautenticacao } = require('./painel-reautenticacao');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png' };

function hashSenha(senha, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(senha), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex') };
}
function conferirSenha(senha, reg) {
  try {
    const a = Buffer.from(hashSenha(senha, reg.salt).hash, 'hex'), b = Buffer.from(reg.hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}

const fluxo = require('./fluxo');
function criarPainel({ testarIntegracao = null, base, estado, salvarEstado, log, opcoes, extras, mercado, financas, melhoriasLista = () => [], aoMelhoria = null, aoReiniciar = null, casa = null, compras = null, agenda = null, tiposAvisos, iaStatus = null, aoMudarIA = null, perguntarIA = null, edicoesChat = null, publicacoesChat = null, agentes = null, entregaAvisos = () => null, moverNotificacao = null, conversas = null, rotinas = () => [], vigiaFontes = () => [], diagnostico = () => null, aparelho = null, filaPublicacao = null, integracoes = () => [], statusEstado = () => ({ gravavel: true }), memoria = null, cancelarTarefa = null, aspirador = null, host = '127.0.0.1', porta = 3998, https = false, hostsPermitidos = [], remoto = null, totp = process.env.PONTE_PAINEL_TOTP, intervaloBanco = 10 * 60000 }) {
  if (remoto && (host !== '127.0.0.1' || [8022,3999].includes(Number(porta)))) throw Error('Painel remoto exige origem 127.0.0.1.');
  const acessoRemoto = remoto ? require('./painel-acesso-remoto').criarAcessoRemoto({config:remoto}) : null;
  const chaveRemota = acessoRemoto ? require('./painel-acesso-remoto').criarChaveRemota(base) : null;
  if (acessoRemoto) https = true; // HTTPS termina no Cloudflare; nunca inferir de headers externos.
  const ARQ_SENHA = path.join(base, 'painel-senha.json');
  const { criarCatalogo, chaveNotaPainel } = require('./painel-documentos');
  const catalogoDocumentos = criarCatalogo({ base, estado });
  const PASTA = path.join(base, 'painel-web');
  const chats = require('./chats').criarChats({ base, perguntar: perguntarIA, editar: edicoesChat?.editar, log });
  const redeLocal = host !== '127.0.0.1' && host !== 'localhost' && host !== '::1';
  let reautenticacao = criarReautenticacao();
  const sessoes = require('./painel-sessoes').criarSessoes({ base, log, maxMs: SESSAO_MAX_MS, ociosaMs: SESSAO_OCIOSA_MS });
  const login = criarLogin({ log, totp, base });
  if (acessoRemoto && !login.segundoFatorValido && process.env.PONTE_PAINEL_REMOTO_SEM_TOTP !== '1') throw Error('Painel remoto exige autenticador TOTP válido. Acesso não iniciado.');
  const auditoria = require('./auditoria-painel').criarAuditoria({ estado, salvarEstado, log });
  let servidor = null;
  const lerSenha = () => { try { return JSON.parse(fs.readFileSync(ARQ_SENHA, 'utf8')); } catch { return null; } };
  const mesDe = (d) => String(d).slice(0, 7);
  const brl = (n) => Math.round(n * 100) / 100;

  // ---------- dados ----------
  function mesesAtras(n) { const o = []; const d = new Date(); d.setDate(1); for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); o.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`); } return o; }
  let cacheBanco = { em: 0, dados: null, tentativaEm: 0, motivo: null }, lendoBanco = null;
  /** Resumo de uma falha de leitura do banco: uma linha curta, sem detalhe comprido. */
  const resumoBanco = (e) => String((e && e.message) || e || 'falha na leitura').replace(/\s+/g, ' ').trim().slice(0, 120);
  /** As leituras do banco vêm do estado (estado.banco.leituras.*), que sobrevive ao reinício; o estado de cada uma segue a regra única de procedencia.leituraDeFonte. */
  const { leituraDeFonte } = require('./procedencia');
  const leiturasGravadas = () => (estado.banco && estado.banco.leituras) || {};
  function leituraFaturas() {
    const x = leiturasGravadas().faturas || {};
    return leituraDeFonte({ validaEm: Number(x.validaEm) || Number(estado.banco && estado.banco.cartoes && estado.banco.cartoes.em) || null, tentativaEm: x.tentativaEm, motivo: x.motivo });
  }
  /** Grava no estado a tentativa (e a falha) da leitura do extrato; o último sucesso (validaEm) não rejuvenesce numa falha. */
  function gravarLeituraExtrato(r) {
    const B = (estado.banco = estado.banco || {}), L = (B.leituras = B.leituras || {}), x = (L.extrato = L.extrato || {});
    x.tentativaEm = r.tentativaEm;
    if (r.ok) { x.motivo = null; x.validaEm = Math.max(Number(x.validaEm) || 0, Date.now()); } else x.motivo = r.motivo;
    try { salvarEstado(); } catch (e) { log(`! leitura do extrato não gravada: ${e.message}`); }
  }
  function leituraExtrato() {
    const x = leiturasGravadas().extrato || {};
    return leituraDeFonte({ validaEm: Math.max(Number(x.validaEm) || 0, Number(estado.banco && estado.banco.ultimo) || 0) || null, tentativaEm: x.tentativaEm, motivo: x.motivo });
  }
  /** O que a tela pode dizer: última leitura válida, última tentativa e o motivo, sem esconder dado velho. */
  function leituraBanco() {
    const extrato = leituraExtrato(), s = cacheBanco.dados && cacheBanco.dados.saldos;
    return {
      em: extrato.validaEm, tentativaEm: extrato.tentativaEm, motivo: extrato.motivo, idadeMs: extrato.idadeMs, estado: extrato.estado,
      leituras: {
        extrato,
        saldo: cacheBanco.dados && (s || cacheBanco.dados.motivoSaldo)
          ? leituraDeFonte({ validaEm: (s && s.em) || null, tentativaEm: cacheBanco.dados.tentativaEm || extrato.tentativaEm, motivo: cacheBanco.dados.motivoSaldo || null })
          : null,
        faturas: leituraFaturas(),
      },
    };
  }
  /** O banco demora: devolve o que já tem e atualiza por trás, para a tela abrir na hora. */
  function banco() {
    if (!financas || !financas.pluggyOk()) return { conectado: false };
    const ultima = Math.max(cacheBanco.em || 0, cacheBanco.tentativaEm || 0);
    if (Date.now() - ultima >= intervaloBanco && !lendoBanco) {
      lendoBanco = lerBanco().then((r) => {
        // falhou: mantém o lote anterior e a idade dele; só a tentativa e o motivo andam
        cacheBanco = r.ok
          ? { em: Date.now(), dados: r.dados, tentativaEm: r.tentativaEm, motivo: null }
          : { ...cacheBanco, tentativaEm: r.tentativaEm, motivo: r.motivo };
        gravarLeituraExtrato(r);
      }).finally(() => { lendoBanco = null; });
    }
    const c = cacheBanco.dados, leitura = leituraBanco();
    if (!c) return { conectado: true, carregando: !cacheBanco.motivo, ...(cacheBanco.motivo ? { erro: cacheBanco.motivo } : {}), ...leitura };
    // as contas são refeitas a cada pedido: responder "é da casa?" muda os números na hora, sem reler o banco
    const nomes = financas.nomes ? financas.nomes() : {};
    const ms = mesesAtras(4), fim = fluxo.saldosPorMes(c.trs, ms, c.saldos, nomes);
    const primeiro = new Map();
    for (const x of (c.trs || [])) { const b = String(x.conta || x.accountName || '').trim(); if (!b) continue; const m = fluxo.mesLocal(x.date); if (!primeiro.has(b) || m < primeiro.get(b)) primeiro.set(b, m); }
    const parcial = [...primeiro].filter(([, dia]) => dia > ms[0] + '-07').map(([banco, desde]) => ({ banco, desde }));
    const cobertura = fim && fim.length ? [...new Set(fim.flatMap((m) => m.bancos.map((b) => b.nome)))].map((nome) => {
      const bs = fim.map((m) => m.bancos.find((b) => b.nome === nome)).filter(Boolean);
      return { banco: nome, desde: primeiro.get(nome) || null, estados: [...new Set(bs.map((b) => b.estado))], semDadoAte: bs.some((b) => b.estado === 'sem_dado') ? ms.find((_, i) => bs[i] && bs[i].estado !== 'sem_dado') || null : null };
    }) : [];
    return { conectado: true, parcial, cobertura, ...leitura, meses: fluxo.porMes(c.trs, ms, nomes).map((m, i) => ({ ...m, saldo: fim ? fim[i] : null, ponte: fim && fim[i] ? fim[i].ponte : null })), assinaturas: fluxo.assinaturas(c.trs).slice(0, 12) };
  }
  async function lerBanco() {
    const tentativaEm = Date.now();
    try {
      const trs = await financas.transacoes(financas.diasDeMeses ? financas.diasDeMeses(4) : 125);
      let saldos = null, motivoSaldo = null;
      if (financas.saldos) {
        try { saldos = await financas.saldos(); }
        catch (e) { motivoSaldo = resumoBanco(e); saldos = (cacheBanco.dados && cacheBanco.dados.saldos) || null; } // saldo velho, mas com a idade dele
      }
      return { ok: true, tentativaEm, dados: { trs, saldos, motivoSaldo, tentativaEm } };
    } catch (e) { return { ok: false, tentativaEm, motivo: resumoBanco(e) }; }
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

  // ---------- aba Gastos: lista completa/paginação, filtros e as MESMAS pendências que o WhatsApp mostra ----------
  const GASTOS_POR_PAGINA = 50, GASTOS_MAX = 3000;
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const real = (n) => 'R$ ' + Number(n || 0).toFixed(2).replace('.', ',');
  const TIPOS_GASTO = [
    { chave: 'banco', nome: 'Do banco' }, { chave: 'nota', nome: 'De nota' }, { chave: 'manual', nome: 'Anotado à mão' },
    { chave: 'vinculado', nome: 'Já conferido com banco ou nota' }, { chave: 'sem-vinculo', nome: 'Ainda sem conferir' }, { chave: 'sem-categoria', nome: 'Sem categoria' },
  ];
  const { valorGasto } = require('./totais-painel');
  // o banco corta o nome da loja; quando há nota da mesma loja, o nome completo dela aparece no lugar
  const duasPalavras = (t) => String(t || '').replace(/^nota /i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 2).join(' ');
  const nomeCompleto = (g) => {
    const cortado = String(g.estab || g.desc || '');
    if (!g.banco || cortado.length < 18) return null;
    const nota = (estado.extras?.gastos || []).find((x) => x.nota && duasPalavras(x.desc) === duasPalavras(cortado));
    return nota ? String(nota.desc).replace(/^nota /i, '') : null;
  };
  // A9: só na tela; o gasto salvo continua com o nome da nota
  const apelidado = (g, texto) => require('./casa-produtos').comApelido(estado, texto, g.loja);
  const exposicaoGasto = (g, completo = nomeCompleto(g)) => ({
      notaId: g.nota && typeof g.documento === 'string' && g.documento ? chaveNotaPainel(g.documento) : null,
      id: g.id, dia: g.dia, valor: valorGasto(g.valor), cat: g.cat, desc: apelidado(g, String(completo || g.desc || '')).slice(0, 80),
      estab: apelidado(g, String(completo ? '' : g.estab || g.loja || '')).slice(0, 80), cartao: String(g.cartao || '').slice(0, 30), empresa: String(g.empresa || '').slice(0, 60), ramo: String(g.ramo || '').slice(0, 60), detalhe: String(g.detalhe || '').slice(0, 160),
      banco: !!g.banco, nota: !!g.nota, manual: !g.banco && !g.nota, confirmado: !!g.confirmado,
      pluggyId: g.pluggyId || null, documento: g.documento || null, vinculo: g.vinculo || null,
  });
  // ---------- extrato consolidado (P1/M03): banco + cartão + gastos anotados, em centavos, sem contar duas vezes ----------
  const livro = require('./financeiro-consolidado'), procedencia = require('./procedencia');
  const IDADE_MAX_EXTRATO_MS = 6 * 3600000;
  function financeiroDoPainel(p = {}) {
    if (financas && financas.pluggyOk && financas.pluggyOk()) banco(); // só garante que a leitura em segundo plano esteja andando
    const lei = leituraBanco(), c = cacheBanco.dados;
    let nomes = {};
    try { nomes = (financas && financas.nomes && financas.nomes()) || {}; } catch { /* sem nomes: o par entre contas usa só valor e prazo */ }
    const { lancamentos, avisos } = livro.consolidar({ trs: c && Array.isArray(c.trs) ? c.trs : [], gastos: (estado.extras && estado.extras.gastos) || [], meus: nomes.meus || [], nossos: nomes.nossos || [] });
    const doPeriodo = livro.filtrar(lancamentos, { ids: p.id ? new Set([String(p.id).slice(0, 120)]) : undefined, de: p.de, ate: p.ate, q: p.q, conta: p.conta, cartao: p.cartao, estab: p.estab, categoria: p.categoria, fonte: p.fonte, classe: p.classe });
    const resumo = livro.resumir(doPeriodo);
    const so = livro.idsDoIndicador(resumo, p.indicador);
    const filtrados = so ? doPeriodo.filter((x) => so.has(x.id)) : doPeriodo.filter((x) => x.fora !== 'duplicada');
    const lista = livro.paginar(filtrados, { ordem: p.ordem, pagina: p.pagina, por: p.por });
    const limite = (t) => ({ centavos: t.centavos, quantidade: t.ids.length });
    const extrato = procedencia.estadoDaFonte({ em: lei.leituras.extrato.validaEm, tentativaEm: lei.leituras.extrato.tentativaEm, motivo: lei.leituras.extrato.motivo, maxIdadeMs: IDADE_MAX_EXTRATO_MS });
    const gastosAnotados = ((estado.extras && estado.extras.gastos) || []).length;
    const compromissos = livro.conciliarContas((estado.contas && estado.contas.lanc) || [], lancamentos);
    const porSituacao = {};
    for (const x of compromissos) porSituacao[x.situacao] = (porSituacao[x.situacao] || 0) + 1;
    const hoje = new Date().toISOString().slice(0, 10);
    const futurasTodas = livro.parcelasFuturas(lancamentos, { hoje });
    const futuras = futurasTodas.slice(0, 60);
    if (futurasTodas.length > Math.min(20, futuras.length)) avisos.push({ tipo: 'parcelas-futuras-truncadas', total: futurasTodas.length, exibidas: Math.min(20, futuras.length), centavos: futurasTodas.reduce((a, x) => a + x.centavos, 0), nota: 'há mais parcelas futuras do que as exibidas; o total continua somando todas' });
    return {
      geradoEm: Date.now(), moeda: 'BRL', unidade: 'centavos',
      carregando: !!(financas && financas.pluggyOk && financas.pluggyOk()) && !c && !cacheBanco.motivo,
      fontes: { extrato: { ...extrato, conectado: !!(financas && financas.pluggyOk && financas.pluggyOk()), lancamentos: lancamentos.filter((x) => x.fonte === 'banco' || x.fonte === 'cartao').length },
        gastos: { estado: gastosAnotados ? 'real' : 'desconhecido', lancamentos: gastosAnotados } },
      resumo: {
        receitas: limite(resumo.receitas), despesas: limite(resumo.despesas), estornos: limite(resumo.estornos), saldo: { centavos: resumo.saldo.centavos },
        emprestimos: resumo.emprestimos ? limite(resumo.emprestimos) : { centavos: 0, quantidade: 0 },
        caixa: resumo.caixa ? { entradas: limite(resumo.caixa.entradas), saidas: limite(resumo.caixa.saidas), saldo: { centavos: resumo.caixa.saldo.centavos } } : null,
        ponte: resumo.ponte || null,
        fora: Object.fromEntries(Object.entries(resumo.fora).map(([k, v]) => [k, limite(v)])),
        parcial: resumo.parcial, semValor: resumo.semValor.length, procedencia: resumo.procedencia,
      },
      avisos: avisos.slice(0, 20), conciliacao: porSituacao,
      parcelasFuturas: {
        procedencia: 'estimado', total: futurasTodas.length, exibidas: futuras.length,
        truncado: futurasTodas.length > futuras.length, itensTotal: futuras.length, itensExibidos: Math.min(20, futuras.length),
        centavos: futurasTodas.reduce((a, x) => a + x.centavos, 0), itens: futuras.slice(0, 20),
      },
      filtros: { indicador: so ? String(p.indicador) : '' },
      ...lista,
    };
  }
  // uma só regra de categoria e de valor de gasto, a mesma dos totais únicos (totais-painel.js)
  const { categoriaNormalizada } = require('./totais-painel');
  /** Lista da aba Gastos. Os filtros vêm da URL (/api/dados?gastosMes=...&gastosCat=...). */
  function gastosDoPainel(p = {}) {
    const todos = ((estado.extras && estado.extras.gastos) || []).filter((g) => g && typeof g === 'object');
    const dataOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
    const de = dataOk(p.gastosDe) ? String(p.gastosDe) : '';
    const ate = dataOk(p.gastosAte) ? String(p.gastosAte) : '';
    const mes = /^\d{4}-\d{2}$/.test(String(p.gastosMes || '')) ? String(p.gastosMes) : '';
    const cat = categoriaNormalizada(p.gastosCat || '');
    const cartao = semAcento(String(p.gastosCartao || '')).trim().slice(0, 80);
    const tipo = TIPOS_GASTO.some((x) => x.chave === p.gastosTipo) ? String(p.gastosTipo) : '';
    const texto = semAcento(p.gastosTexto).trim().slice(0, 60);
    const temVinculo = (g) => !!(g.pluggyId || g.documento || g.vinculo);
    const filtrados = todos.filter((g) => {
      const dia = String(g.dia || '');
      if (de && dia < de) return false;
      if (ate && dia > ate) return false;
      if (mes && !dia.startsWith(mes)) return false;
      if (cat && categoriaNormalizada(g.cat) !== cat) return false;
      if (cartao && semAcento(String(g.cartao || '')).trim().toLowerCase() !== cartao.toLowerCase()) return false;
      if (tipo === 'banco' && !g.banco) return false;
      if (tipo === 'nota' && !g.nota) return false;
      if (tipo === 'manual' && (g.banco || g.nota)) return false;
      if (tipo === 'vinculado' && !temVinculo(g)) return false;
      if (tipo === 'sem-vinculo' && temVinculo(g)) return false;
      if (tipo === 'sem-categoria' && !(categoriaNormalizada(g.cat) === 'outros' && !g.confirmado)) return false;
      if (texto) return semAcento([g.desc, g.estab, g.loja, g.empresa, g.ramo, g.cat, g.detalhe].filter(Boolean).join(' ')).includes(texto);
      return true;
    }).sort((a, b) => String(b.dia || '').localeCompare(String(a.dia || '')) || (Number(b.id) || 0) - (Number(a.id) || 0));
    const porCat = new Map();
    for (const g of filtrados) {
      const chave = categoriaNormalizada(g.cat) || 'sem categoria';
      const c = porCat.get(chave) || { cat: chave, valor: 0, itens: 0, semValor: 0, bruto: 0, estorno: 0 };
      const v = valorGasto(g.valor);
      if (v === null) c.semValor++;
      else { c.valor = brl(c.valor + v); if (v < 0) c.estorno = brl(c.estorno + v); else c.bruto = brl(c.bruto + v); }
      c.itens++; porCat.set(chave, c);
    }
    const filtroAtivo = !!(de || ate || mes || cat || cartao || tipo || texto), idsFiltrados = new Set(filtrados.map((g) => g.id));
    const semValor = filtrados.filter(g=>valorGasto(g.valor)===null).length;
    const porPagina = Math.min(200, Math.max(1, Math.trunc(Number(p.gastosPorPagina)) || GASTOS_POR_PAGINA));
    const paginas = Math.max(1, Math.ceil(filtrados.length / porPagina));
    const pagina = Math.min(paginas, Math.max(1, Math.trunc(Number(p.gastosPagina)) || 1));
    const todosItens = p.gastosTodos === '1' || p.gastosTodos === 'true' || p.gastosTodos === true;
    const fatia = todosItens ? filtrados.slice(0, GASTOS_MAX) : filtrados.slice((pagina - 1) * porPagina, pagina * porPagina);
    // mesma fonte e mesma ordem do WhatsApp ("explico N"): estado.banco.pend
    const pend = ((estado.banco && estado.banco.pend) || []).map((x) => ({
      n: x.n, id: x.id || null, valor: brl(x.valor), desc: String(x.desc || '').slice(0, 60), dia: x.data,
      empresa: String(x.empresa || '').slice(0, 60), ramo: String(x.ramo || '').slice(0, 60), detalhe: String(x.detalhe || '').slice(0, 160),
      texto: `${x.n}. ${real(x.valor)} — ${String(x.desc || '').slice(0, 60)} (${x.data})`,
    }));
    const brutos = filtrados.reduce((s, g) => { const v = valorGasto(g.valor); return s + (v !== null && v > 0 ? v : 0); }, 0);
    const estornos = filtrados.reduce((s, g) => { const v = valorGasto(g.valor); return s + (v !== null && v < 0 ? v : 0); }, 0);
    return {
      itens: fatia.map((g) => ({ ...exposicaoGasto(g), categoria: categoriaNormalizada(g.cat) || g.cat || null, categoriaOriginal: g.cat || null })),
      total: filtrados.length, semValor,
      totalValor: semValor && semValor === filtrados.length ? null : brl(filtrados.reduce((s, g) => s + (valorGasto(g.valor) ?? 0), 0)),
      totalBruto: semValor && semValor === filtrados.length ? null : brl(brutos),
      totalEstornos: semValor && semValor === filtrados.length ? null : brl(estornos),
      totalLiquido: semValor && semValor === filtrados.length ? null : brl(brutos + estornos),
      escopo: 'registros de gastos (não é o extrato bancário completo)',
      pagina, porPagina, paginas, todos: todosItens,
      filtros: { de, ate, mes, cat, tipo, texto, cartao },
      filtrosDisponiveis: {
        categorias: [...new Set(todos.map((g) => categoriaNormalizada(g.cat)).filter(Boolean))].sort(),
        meses: [...new Set(todos.map((g) => String(g.dia || '').slice(0, 7)).filter(Boolean))].sort().reverse(),
        tipos: TIPOS_GASTO,
        cartoes: [...new Set(todos.map(g=>String(g.cartao || '')).filter(Boolean))].sort(),
      },
      categorias: [...porCat.values()].sort((a, b) => b.valor - a.valor),
      pendencias: pend, pendenciasTotal: pend.length,
      vinculos: ((estado.banco && estado.banco.vinculos) || []).filter((v) => v && v.manual).filter((v) => !filtroAtivo || (v.gastos || []).some((g) => idsFiltrados.has(g.id))).map((v) => ({ id: v.id, tipo: v.tipo, n: v.n || null, pluggyId: v.pluggyId || null, gastos: (v.gastos || []).map((g) => g.id), em: v.em })),
    };
  }

  const conversasPainel = () => (conversas?.listar() || []).map((c) => ({
    ...c, id: crypto.createHash('sha256').update(c.apelido).digest('hex').slice(0, 16),
  }));
  const encomendasPainel = () => (estado.extras?.encomendas || []).filter((e) => /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(e.cod));

  function autorizacoesPainel() {
    const agora = Date.now();
    const whatsapp = (estado.historicoAutorizacoes || []).slice().reverse().map((i) => ({
      ...i, situacao: i.situacao === 'pendente' && i.ate <= agora ? 'expirada' : i.situacao,
    }));
    const revisoes = (estado.compras?.pedidos || []).filter((p) => p.situacao === 'aguardando_autorizacao' && p.expira > agora)
      .map((p) => ({ id: p.id, tipo: 'compra', canal: 'Compras', situacao: 'pendente', em: p.preparadoEm,
        ate: p.expira, destino: 'casa/carrinho/' + p.id }));
    return [...revisoes, ...whatsapp].slice(0, 120);
  }

  /** Entrega de avisos com os eventos repetidos agrupados (P1/M15). A caixa original não muda. */
  function entregaComGrupos() {
    const e = entregaAvisos();
    if (!e) return e;
    // mensagens de teste (rajada do Claude, "Teste de aviso da ponte") ficam guardadas, mas não contam como avisos reais
    const { agruparEventos, ehAvisoDeTeste } = require('./notificacoes-agrupar'), todos = Array.isArray(e.historico) ? e.historico : [];
    const validos = todos.filter((i) => !ehAvisoDeTeste(i));
    return { ...e, historico: validos, testes: todos.filter(ehAvisoDeTeste).map((i) => ({ id: i.id, em: i.em, texto: String(i.texto || '').slice(0, 300) })), grupos: agruparEventos(validos) };
  }
  function tarefasPainel(dia = casa?.dados()) {
    return require('./tarefas-central').enriquecer(require('./painel-trabalho').tarefasDoEstado(estado, melhoriasLista(), { dia, conversas: conversasPainel(), encomendas: encomendasPainel() }));
  }
  /** Lançamentos do banco e do cartão que já estão em memória (nunca dispara leitura nova só por causa da busca). */
  /** Extrato já em memória, para a tela Contas ligar conta antiga paga ao pagamento visto no banco (só mostra). */
  const trsDoBanco = () => (cacheBanco.dados && Array.isArray(cacheBanco.dados.trs) ? cacheBanco.dados.trs : null);
  function transacoesParaBusca() {
    const c = cacheBanco.dados;
    if (!c || !Array.isArray(c.trs)) return [];
    return require('./financeiro-consolidado').doBanco(c.trs).slice(0, 2000);
  }
  function buscarPainel(p) {
    const q = String(p.q || '').trim().slice(0, 80);
    if (q.length < 2) return { resultados: [], total: 0 };
    const avisos = (entregaAvisos()?.historico || []).filter((i) => !require('./notificacoes-agrupar').ehAvisoDeTeste(i)).map((i) => ({
      ...i, tipos: (i.tipos || []).map((chave) => tiposAvisos[chave] || chave),
    }));
    const dia = casa?.dados({ trs: trsDoBanco() });
    if (financas && financas.pluggyOk && financas.pluggyOk()) banco(); // o extrato entra assim que a leitura chegar
    return require('./painel-trabalho').buscar({
      q, dominio: p.dominio, pagina: p.pagina, ordem: p.ordem, dia,
      contasTodas: (estado.contas?.lanc || []).filter((l) => l && l.nome && l.data),
      gastos: { itens: (estado.extras?.gastos || []).filter((g) => g && typeof g === 'object').map((g) => exposicaoGasto(g)) },
      transacoes: transacoesParaBusca(),
      melhorias: melhoriasLista(), compromissos: estado.compromissos?.itens || [], tarefas: tarefasPainel(dia),
      conversas: conversasPainel(), pedidos: estado.compras?.pedidos || [], encomendas: encomendasPainel(),
      documentos: catalogoDocumentos.listar().itens, avisos,
    });
  }

  async function dadosDaArea(area, p) {
    switch (area) {
      case 'documentos': return { documentos: catalogoDocumentos.listar(String(p.id || '')) };
      case 'autorizacoes': return { autorizacoes: autorizacoesPainel() };
      case 'tarefas': return { tarefas: tarefasPainel(), autorizacoes: autorizacoesPainel() };
      case 'conversas': return { conversas: conversasPainel() };
      case 'melhorias': return { melhorias: melhoriasLista() };
      case 'notificacoes': return { entregaAvisos: entregaComGrupos() };
      case 'integracoes': return { integracoes: integracoes() };
      case 'auditoria': return { auditoria: auditoria.listar() };
      case 'gastos': return { gastos: gastosDoPainel(p) };
      default: return null;
    }
  }

  function totaisDoPainel(dia) {
    try { return require('./totais-painel').calcularTotais(estado, new Date(), dia && dia.contas ? { contasPainel: dia.contas, livre: dia.livre || null } : {}); }
    catch (e) { log('! painel: totais únicos: ' + e.message); return null; }
  }

  async function dados(p = {}) {
    const ms = mesesAtras(6);
    const registrosGastos = ((estado.extras && estado.extras.gastos) || []).filter(g=>g && typeof g === 'object');
    const gastos = registrosGastos.filter(g=>valorGasto(g.valor)!==null).map(g=>({...g,valor:valorGasto(g.valor)}));
    const cats = {};
    for (const g of gastos) { const m = mesDe(g.dia); if (!ms.includes(m)) continue; const c = (cats[g.cat] = cats[g.cat] || {}); c[m] = (c[m] || 0) + g.valor; }
    const porCategoria = Object.entries(cats).map(([cat, v]) => ({ cat, valores: ms.map((m) => brl(v[m] || 0)) })).sort((a, b) => b.valores.reduce((x, y) => x + y, 0) - a.valores.reduce((x, y) => x + y, 0));
    const comb = ms.map((m) => { const gs = gastos.filter((g) => g.cat === 'combustível' && mesDe(g.dia) === m); const bruto = gs.filter((g) => g.valor > 0).reduce((a, g) => a + g.valor, 0); const dev = -gs.filter((g) => g.valor < 0).reduce((a, g) => a + g.valor, 0); return { mes: m, bruto: brl(bruto), devolvido: brl(dev), liquido: brl(bruto - dev) }; });
    const hoje = new Date(), mAtual = ms[ms.length - 1];
    const semValorMes = registrosGastos.filter(g=>mesDe(g.dia)===mAtual && valorGasto(g.valor)===null).length;
    const gastosMes = gastos.filter(g=>mesDe(g.dia)===mAtual);
    const totalMes = semValorMes && !gastosMes.length ? null : brl(gastosMes.reduce((a,g)=>a+g.valor,0));
    const dm = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
    const diaLocal = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    const diaHoje = diaLocal(hoje);
    const inicio = new Date(hoje); inicio.setDate(inicio.getDate() - 89);
    const corte = diaLocal(inicio);
    const porItem = new Map();
    for (const c of estado.mercadoProd?.compras || []) {
      const nome = String(c?.nome || '').trim(), total = Number(c?.total);
      if (!nome || !Number.isFinite(total) || total <= 0 || !(c.dia >= corte && c.dia <= diaHoje)) continue;
      const k = nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');
      const e = porItem.get(k) || { nome, vezes: 0, total: 0, ultima: '', loja: '', lojas: [], origem: 'nota', pacote: null };
      e.vezes++;
      e.total += total;
      const nomeLoja = require('./casa-produtos').apelidoLoja(estado, c.loja || '');
      if (nomeLoja && !e.lojas.includes(nomeLoja)) e.lojas.push(nomeLoja);
      if (c.dia >= e.ultima) {
        e.ultima = c.dia; e.loja = nomeLoja; e.lojaOriginal = c.loja || '';
        const medida = c.pacote_qtd > 0 ? require('./medida-preco').lerMedida(`${c.pacote_qtd} ${c.pacote_un}`) : require('./medida-preco').lerMedida(`${c.qtd || 1} ${c.un || 'un'}`);
        const unit = require('./medida-preco').precoPorMedida(total, medida);
        e.pacote = { qtd: c.pacote_qtd > 0 ? c.pacote_qtd : (c.qtd || null), un: c.pacote_qtd > 0 ? c.pacote_un : (c.un || null),
          precoMedida: unit ? require('./medida-preco').reais(unit.valor) + '/' + unit.rotulo : null, nota: c.nota || null, dia: c.dia };
      }
      porItem.set(k, e);
    }
    const maisCompra = [...porItem.values()].sort((a, b) => b.total - a.total).map((e) => ({ ...e, total: brl(e.total) }));
    const A = estado.avisos || {};
    // Água, refeições de hoje, últimos 14 dias e a meta de calorias (bemestar-meta.js).
    const bemEstar = require('./bemestar-meta').resumoPainel(estado.bemestar, hoje);
    const medicao = diagnostico();
    const servidor = await dadosServidor(), melhorias = melhoriasLista(), dia = casa ? casa.dados({ trs: trsDoBanco() }) : null, doBanco = banco();
    const bateria = aparelho ? await Promise.resolve().then(() => aparelho()).then((x) => x?.bateria || null).catch(() => null) : null;
    return {
      estadoDisco: statusEstado(), rotinas: rotinas(), vigiaFontes: vigiaFontes(), coerencia: estado.coerencia || null, integracoes: integracoes(), auditoria: auditoria.listar(),
      diagnostico: medicao ? { ...medicao, processos: undefined } : null,
      dia, hoje: casa ? casa.hoje({ ...dia, melhorias, conversas: conversasPainel(), bateria, /* sem pergunta sobre quem manda dinheiro: entrada não se explica, conta só o saldo */ estacao: servidor.estacao }) : [],
      // totais únicos (f11-0): o front usa estes e não recalcula; as contas e o saldo vêm do mesmo cálculo de `dia`
      totais: totaisDoPainel(dia),
      resumo: { totalMes, semValorMes, projecaoMes: totalMes===null || semValorMes ? null : brl(totalMes / Math.max(1, hoje.getDate()) * dm), mes: mAtual },
      meses: ms, porCategoria, combustivel: comb, maisCompra, bemEstar, gastos: gastosDoPainel(p),
      avisos: Object.entries(tiposAvisos).map(([k, nome]) => ({ chave: k, nome, ligado: !(A.tipos && A.tipos[k] === false) })),
      numeroAvisos: !!A.ativo,
      opcoes: opcoes ? opcoes.catalogo() : [],
      banco: doBanco,
      compromissos: ((estado.compromissos && estado.compromissos.itens) || []).map((it) => (it.tipo === 'lembrete' && it.temHora === false && new Date(it.quando) < new Date() ? { ...it, quando: new Date().toISOString() } : it)) // sem horário e sem resposta: é de hoje
        .filter((it) => new Date(it.quando) >= new Date(Date.now() - 3600000) && new Date(it.quando) < new Date(Date.now() + 8 * 86400000)).sort((a, b) => new Date(a.quando) - new Date(b.quando)).slice(0, 15).map((it) => ({ id: it.id, temHora: it.temHora, quando: it.quando, texto: String(it.texto).slice(0, 80), local: String(it.local || '').slice(0, 80), tipo: it.tipo })),
      melhorias, servidor, acompanhamento: acompanhamento(), autorizacoes: autorizacoesPainel(), tarefas: tarefasPainel(dia), documentos: catalogoDocumentos.listar(String(p.documento || '')), metricasWhatsApp: require('./painel-trabalho').metricasWhatsApp(estado), entregaAvisos: entregaComGrupos(),
      ias: iaStatus ? await Promise.resolve().then(iaStatus).catch(() => null) : null,
      conversas: conversasPainel(),
      encomendas: encomendasPainel(),
      agentes: medicao?.processos || (agentes ? agentes.listar() : []),
    };
  }

  /** Tudo o que está para publicar ou já foi: a fila única e as edições do Chat, na mesma forma. */
  function acompanhamento() {
    try {
      const { etapas } = require('./fila-publicacao');
      const a = filaPublicacao ? filaPublicacao.acompanhar() : { itens: [], lote: null };
      const doChat = (publicacoesChat?.listar?.() || []).map((p) => ({ id: p.id, quem: p.ia, titulo: p.titulo, commit: String(p.versao || '').slice(0, 10), situacao: p.situacao, texto: p.texto || '', ramo: null, em: p.em, chat: true, versao: p.situacao === 'publicada' && p.versao ? String(p.versao).slice(0, 10) : null, ...etapas(p) }));
      const ordem = (p) => (p.situacao === 'publicada' ? 2 : ['falhou', 'conflito', 'rejeitada'].includes(p.situacao) ? 1 : 0);
      const pulso = publicacoesChat?.publicadorAtivo?.() ?? null;
      let noAr = null; try { const v = JSON.parse(fs.readFileSync(path.join(base, 'VERSAO.json'), 'utf8')); noAr = { commit: String(v.commit || '').slice(0, 10), em: v.em || null }; } catch { /* fora do S20 */ }
      return { itens: [...a.itens, ...doChat].sort((x, y) => ordem(x) - ordem(y) || y.em - x.em), lote: a.lote, noAr, publicador: filaPublicacao?.trabalhando() ? true : pulso };
    } catch (e) { log('! painel: não li a fila de publicação: ' + e.message); return { itens: [], lote: null, noAr: null, publicador: null, erro: true }; }
  }

  // ---------- aba Aspirador: o MESMO robô dos comandos "aspirador ..." do WhatsApp (robo-aspirador.js) ----------
  // Só usa as funções do módulo. Nada de chave, IP ou id do robô sai daqui. Uma ação de cada vez, sem repetir sozinho.
  const ASP_ACOES = new Set(['iniciar', 'plano', 'pausar', 'retomar', 'parar', 'base', 'localizar', 'continuar', 'cancelar', 'ajustar', 'retomarPlano', 'limparFalha', 'comodoPronto', 'barreirasLer', 'barreirasEnviar']);
  const ASP_MEXE = new Set(['iniciar', 'plano', 'retomar', 'retomarPlano', 'base', 'localizar', 'comodoPronto']); // mexem o robô: só com a confirmação da tela
  const ASP_SUCCAO = ['baixa', 'normal', 'alta'], ASP_AGUA = ['desligada', 'baixa', 'media', 'alta'];
  const ASP_PASSADAS = 5, ASP_PANO = 20, ASP_COMODOS = 20; // os mesmos limites de robo-aspirador.js (plano)
  const semMarcas = (t) => String(t ?? '').replace(/\*/g, '').slice(0, 600);
  let aspEstado = null, aspLendo = null, aspOcupado = false;
  function aspComodos() {
    try { return aspirador.comodos().map((c) => ({ nome: String(c.nome).slice(0, 60), passadas: Math.min(ASP_PASSADAS, Math.max(1, Number(c.passadas) || 1)), incluido: c.incluido !== false })); } catch { return []; }
  }
  function aspPlano() {
    const parado = aspirador.planoParado ? aspirador.planoParado() : null, p = aspirador.planoAtual() || parado;
    if (!p) return null;
    const o = p.opcoes || {};
    return { situacao: p.situacao, atual: p.atual ?? null, inicio: p.inicio, fim: p.fim || null,
      faltam: parado ? aspirador.restantes(parado).map((i) => ({ comodo: String(i.comodo), passadas: i.passadas })) : [],
      opcoes: { panoACada: o.panoACada || 0, terminarNaBase: o.terminarNaBase !== false, succao: o.succao || null, agua: o.agua || null },
      itens: p.itens.map((i) => ({ comodo: String(i.comodo), passadas: i.passadas, feitas: i.feitas, situacao: i.situacao, minutos: i.minutos ?? null })),
      mensagens: (p.mensagens || []).slice(-15).map((m) => ({ em: m.em, texto: semMarcas(m.texto) })) };
  }
  /** Estado para a tela: só o que o robô relata (sem IP, id ou chave). */
  function aspPublico(e) {
    if (!e) return null;
    if (!e.ok) return { ok: false, motivo: e.motivo || 'erro', texto: semMarcas(e.texto), lidoEm: e.lidoEm };
    const a = e.ajustes || {};
    return { ok: true, bateria: e.bateria ?? null, estado: e.estado ?? null, estadoTexto: String(e.estadoTexto || 'desconhecido'), modo: e.modo ?? null, falha: e.falha || 0, falhaTexto: e.falhaTexto || '',
      area: e.area ?? null, minutos: e.minutos ?? null, lidoEm: e.lidoEm,
      ajustes: { succao: a.succao ?? null, agua: a.agua ?? null, volume: a.volume ?? null, naoPerturbe: a.naoPerturbe ?? null, retomar: a.retomar ?? null, panoY: a.panoY ?? null } };
  }
  /** Planta salva pelo programa do notebook: a imagem PNG e o retângulo de cada cômodo (frações da imagem). Sem imagem, sem planta. */
  function aspMapa() {
    let m; try { m = aspirador.mapa(); } catch { m = null; }
    const png = m && typeof m.imagemPng === 'string' && m.imagemPng.length <= 400000 && /^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(m.imagemPng) ? m.imagemPng : null;
    if (!png) return null;
    const comodos = (m.comodos || []).map((c) => {
      let l = c && c.limites;
      if (typeof l === 'string') { try { l = JSON.parse(l); } catch { l = null; } }
      const ok = Array.isArray(l) && l.length === 4 && l.every((n) => typeof n === 'number' && n >= 0 && n <= 1) && l[2] > l[0] && l[3] > l[1];
      return { nome: String((c && c.nome) || '').slice(0, 60), limites: ok ? l.map((n) => Math.round(n * 10000) / 10000) : null };
    }).filter((c) => c.nome);
    return { imagem: 'data:image/png;base64,' + png, comodos };
  }
  /** Paredes virtuais e zonas proibidas em frações da planta (sem IP, id ou chave), ou null se este robô não tem o recurso. */
  function aspBarreiras() {
    try { return aspirador.barreiras ? aspirador.barreiras().situacao() : null; } catch { return null; }
  }
  function aspPadroes() {
    let m; try { m = aspirador.mapa(); } catch { m = null; }
    const p = (m && m.padroes) || {};
    return { panoACada: Number.isInteger(p.panoACada) && p.panoACada >= 0 && p.panoACada <= ASP_PANO ? p.panoACada : 0, terminarNaBase: p.terminarNaBase !== false };
  }
  /** Lê o robô (uma conexão curta). Dois pedidos juntos dividem a mesma leitura; a leitura de menos de 5 s é reaproveitada. */
  function aspLerEstado() {
    if (aspLendo) return aspLendo;
    if (aspEstado && Date.now() - Date.parse(aspEstado.lidoEm) < 5000) return Promise.resolve();
    aspLendo = Promise.resolve().then(() => aspirador.estado())
      .then((e) => { aspEstado = { ...e, lidoEm: new Date().toISOString() }; })
      .catch(() => { aspEstado = { ok: false, motivo: 'erro', texto: 'Não consegui falar com o robô aspirador agora.', lidoEm: new Date().toISOString() }; })
      .finally(() => { aspLendo = null; });
    return aspLendo;
  }
  /** Pedido da tela → pedido ao módulo, ou {erro}. Só ações, cômodos e valores da lista; nada a mais no corpo. */
  function aspValidar(c) {
    if (!c || typeof c !== 'object' || Array.isArray(c) || typeof c.acao !== 'string' || !ASP_ACOES.has(c.acao)) return { erro: 'Ação do aspirador desconhecida.' };
    const aceitos = ['acao', 'confirmado', ...({ plano: ['itens', 'panoACada', 'terminarNaBase', 'succao', 'agua'], ajustar: ['succao', 'agua', 'volume', 'naoPerturbe', 'retomar', 'panoY'], comodoPronto: ['indice', 'comodo'], barreirasEnviar: ['paredes', 'zonas', 'versao', 'substituir'] }[c.acao] || [])];
    const sobra = Object.keys(c).find((k) => !aceitos.includes(k));
    if (sobra) return { erro: 'Campo não aceito nesta ação: ' + sobra.slice(0, 30) + '.' };
    if (c.confirmado !== undefined && typeof c.confirmado !== 'boolean') return { erro: 'Confirmação inválida.' };
    if (c.acao === 'comodoPronto' && !(Number.isInteger(c.indice) && c.indice >= 0 && c.indice < ASP_COMODOS && typeof c.comodo === 'string' && c.comodo)) return { erro: 'Escolha um cômodo do plano.' };
    if (c.acao === 'barreirasEnviar') return require('./robo-barreiras').validarPedido(c);
    if (c.acao === 'plano') {
      const nomes = aspComodos().map((x) => x.nome);
      if (!nomes.length) return { erro: 'O mapa do aspirador ainda não foi copiado para cá.' };
      if (!Array.isArray(c.itens) || !c.itens.length) return { erro: 'Escolha pelo menos um cômodo.' };
      if (c.itens.length > Math.min(ASP_COMODOS, nomes.length)) return { erro: 'Cômodos demais no plano.' };
      const itens = [], vistos = new Set();
      for (const it of c.itens) {
        if (!it || typeof it !== 'object' || Array.isArray(it) || Object.keys(it).some((k) => k !== 'comodo' && k !== 'passadas')) return { erro: 'Cômodo inválido no plano.' };
        if (typeof it.comodo !== 'string' || !nomes.includes(it.comodo)) return { erro: 'Cômodo fora do mapa: ' + String(it.comodo).slice(0, 40) + '.' };
        if (vistos.has(it.comodo)) return { erro: it.comodo + ' aparece duas vezes no plano.' };
        if (!Number.isInteger(it.passadas) || it.passadas < 1 || it.passadas > ASP_PASSADAS) return { erro: `Passadas em ${it.comodo}: de 1 a ${ASP_PASSADAS}.` };
        vistos.add(it.comodo); itens.push({ comodo: it.comodo, passadas: it.passadas });
      }
      const pano = c.panoACada ?? 0;
      if (!Number.isInteger(pano) || pano < 0 || pano > ASP_PANO) return { erro: `Troca de pano: a cada 1 a ${ASP_PANO} cômodos (0 = sem troca).` };
      if (c.terminarNaBase !== undefined && typeof c.terminarNaBase !== 'boolean') return { erro: 'Volta à base inválida.' };
      if (c.succao != null && !ASP_SUCCAO.includes(c.succao)) return { erro: 'Sucção: baixa, normal ou alta.' };
      if (c.agua != null && !ASP_AGUA.includes(c.agua)) return { erro: 'Água: desligada, baixa, média ou alta.' };
      return { acao: 'plano', itens, opcoes: { panoACada: pano, terminarNaBase: c.terminarNaBase !== false, ...(c.succao ? { succao: c.succao } : {}), ...(c.agua ? { agua: c.agua } : {}) } };
    }
    if (c.acao === 'ajustar') {
      const args = {};
      if (c.succao !== undefined) { if (!ASP_SUCCAO.includes(c.succao)) return { erro: 'Sucção: baixa, normal ou alta.' }; args.succao = c.succao; }
      if (c.agua !== undefined) { if (!ASP_AGUA.includes(c.agua)) return { erro: 'Água: desligada, baixa, média ou alta.' }; args.agua = c.agua; }
      if (c.volume !== undefined) { if (!Number.isInteger(c.volume) || c.volume < 0 || c.volume > 100) return { erro: 'Volume: de 0 a 100.' }; args.volume = c.volume; }
      for (const k of ['naoPerturbe', 'retomar', 'panoY']) if (c[k] !== undefined) { if (typeof c[k] !== 'boolean') return { erro: 'Ajuste inválido.' }; args[k] = c[k]; }
      if (!Object.keys(args).length) return { erro: 'Nenhum ajuste pedido.' };
      return { acao: 'ajustar', args };
    }
    return { acao: c.acao };
  }

  // ---------- http ----------
  const cookieDe = (req) => { const m = String(req.headers.cookie || '').match(/(?:^|;\s*)painel=([a-f0-9]{64})/); return m ? m[1] : null; };
  const versaoSenha = (reg) => reg ? crypto.createHash('sha256').update(JSON.stringify([reg.salt, reg.hash, totp || '', ...(acessoRemoto ? ['remoto',remoto.host,remoto.email,chaveRemota.ler()] : [])])).digest('hex') : null;
  function sessaoDe(req, reg) {
    if (acessoRemoto && !chaveRemota.ler()) return null;
    const id = cookieDe(req);
    const s = id && sessoes.validar(id, versaoSenha(reg));
    return s ? { id, ...s } : null;
  }
  const estaticos = new Map(); // nome -> { mtimeMs, etag, cru, gz }
  function cabecalhos(extra = {}) {
    return { 'Cache-Control': 'no-store', ...(acessoRemoto ? {'Cloudflare-CDN-Cache-Control':'no-store','CDN-Cache-Control':'no-store'} : {}), 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...(https ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}), ...extra };
  }
  const json = (res, st, o, extra) => { res.writeHead(st, cabecalhos({ 'Content-Type': 'application/json; charset=utf-8', ...extra })); res.end(JSON.stringify(o)); };
  function lerCorpo(req, max = 4096) {
    return new Promise((ok, erro) => {
      let n = 0; const b = [];
      req.on('data', (c) => { n += c.length; if (n > max) { erro(new Error('grande')); req.destroy(); } else b.push(c); });
      req.on('end', () => { try { const c = JSON.parse(Buffer.concat(b).toString('utf8') || '{}'); auditoria.anotar(req, c); ok(c); } catch { erro(new Error('json')); } });
      req.on('error', erro);
    });
  }
  // Rede local: aceita o Host se for IP privado (192.168.x, 10.x, 172.16-31.x) ou o nome do PC; recusa origens fora da rede local.
  // Tailscale usa a faixa CGNAT 100.64.0.0/10 (e nomes *.ts.net no MagicDNS): vale como rede privada.
  const cgnat = (ip) => { const m = String(ip).match(/^100\.(\d+)\./); return !!m && Number(m[1]) >= 64 && Number(m[1]) <= 127; };
  const ipPrivado = (ip) => ip === '::1' || (require('node:net').isIPv4(ip) && (cgnat(ip) || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip)));
  const limpaIp = (ip) => String(ip || '').replace(/^::ffff:/, '');
  const hostOk = (req) => {
    const h = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    if (remoto) return h === remoto.host;
    if (['127.0.0.1', 'localhost', '[::1]'].includes(h) || hostsPermitidos.includes(h)) return true;
    return redeLocal && (ipPrivado(h) || /\.ts\.net$/i.test(h) || h === require('os').hostname().toLowerCase());
  };

  async function tratar(req, res) {
    let ativacao = null;
    if (!acessoRemoto && (req.headers['cf-access-jwt-assertion'] || req.headers['cf-connecting-ip'])) return json(res,403,{erro:'Acesso externo desligado.',codigo:'acesso_remoto'});
    if (acessoRemoto) {
      ativacao = chaveRemota.ler();
      if (!ativacao) return json(res,403,{erro:'Acesso externo desligado.',codigo:'acesso_remoto'});
      const acesso = await acessoRemoto.autorizar(req);
      if (!acesso.ok || chaveRemota.ler()!==ativacao) return json(res, acesso.status || 403, {erro:'Acesso remoto não autorizado. Abra o endereço HTTPS e autentique-se no Cloudflare Access.', codigo:'acesso_remoto'});
    }
    if (redeLocal && !ipPrivado(limpaIp(req.socket.remoteAddress))) { res.writeHead(403, cabecalhos()); return res.end('só rede local'); }
    if (!hostOk(req)) { res.writeHead(421, cabecalhos()); return res.end('host não permitido'); }
    const url = new URL(req.url, 'http://x');
    auditoria.observar(req, res);
    const ip = acessoRemoto ? 'remoto:' + String(req.headers['cf-connecting-ip'] || '').slice(0, 45) : limpaIp(req.socket.remoteAddress) || '?';
    const reg = lerSenha();
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const nome = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
      if (!/^(index\.html|app\.js|app-(?:nucleo|bemestar|dinheiro|dinheiro-telas|casa|casa-telas|ofertas|compras|arvore|robo|aspirador|aspirador-planta|extrato|hoje|casca)\.js|app\.css|tema\.js|manifest\.webmanifest|icone-(?:180|192|512)\.png)$/.test(nome)) { res.writeHead(404, cabecalhos()); return res.end('não encontrado'); }
      let e;
      try {
        const arq = path.join(PASTA, nome), mtimeMs = fs.statSync(arq).mtimeMs;
        e = estaticos.get(nome);
        if (!e || e.mtimeMs !== mtimeMs) {
          const cru = fs.readFileSync(arq), comprime = !nome.endsWith('.png');
          e = { mtimeMs, cru, gz: comprime ? zlib.gzipSync(cru) : null, etag: /\.(js|css)$/.test(nome) ? '"' + crypto.createHash('sha1').update(cru).digest('base64url') + '"' : null };
          estaticos.set(nome, e);
        }
      } catch { res.writeHead(404, cabecalhos()); return res.end('não encontrado'); }
      if (e.etag && String(req.headers['if-none-match'] || '').split(',').some((v) => v.trim() === e.etag)) { res.writeHead(304, cabecalhos({ 'Cache-Control': 'no-cache', ETag: e.etag, Vary: 'Accept-Encoding' })); return res.end(); }
      const gzip = e.gz && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
      const corpo = gzip ? e.gz : e.cru;
      res.writeHead(200, cabecalhos({ 'Content-Type': MIME[path.extname(nome)], 'Content-Length': corpo.length, ...(e.gz ? { Vary: 'Accept-Encoding' } : {}), ...(gzip ? { 'Content-Encoding': 'gzip' } : {}), ...(e.etag ? { 'Cache-Control': 'no-cache', ETag: e.etag } : {}) }));
      return res.end(corpo);
    }
    if (url.pathname === '/api/login' && req.method === 'POST') {
      if (!reg) return json(res, 503, { erro: 'Defina a senha primeiro: node senha-painel.js' });
      const vaga = login.iniciar(ip);
      if (vaga.espera) return json(res, 429, { erro: `Aguarde ${vaga.espera} s antes de tentar novamente.` }, { 'Retry-After': String(vaga.espera) });
      const prazoPedido = setTimeout(() => req.destroy(), 8000);
      prazoPedido.unref();
      try {
        let corpo;
        try { corpo = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
        const usuario = String(process.env.PONTE_PAINEL_USUARIO || '').trim().toLowerCase();
        const quem = !usuario || String(corpo?.usuario || '').trim().toLowerCase() === usuario;
        // usuário errado conta como tentativa errada (mesmo bloqueio da senha)
        if (!await login.validar(ip, quem ? corpo?.senha : null, reg, corpo?.codigo)) return json(res, 401, { erro: usuario && !login.segundoFator ? 'Usuário ou senha incorretos.' : login.segundoFator ? 'Senha ou código incorreto. Use um código atual do autenticador.' : 'Senha incorreta.' });
        if (acessoRemoto && chaveRemota.ler()!==ativacao) return json(res,403,{erro:'Acesso externo desligado ou alterado.',codigo:'acesso_remoto'});
        const anterior = cookieDe(req);
        const id = crypto.randomBytes(32).toString('hex'), csrf = crypto.randomBytes(24).toString('hex');
        if (!sessoes.criar(id, csrf, versaoSenha(reg), anterior)) return json(res, 503, { erro: 'Não consegui guardar a sessão. Tente novamente.' });
        if (anterior) reautenticacao.remover(anterior);
        return json(res, 200, { ok: true }, { 'Set-Cookie': `painel=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSAO_MAX_MS / 1000}${https ? '; Secure' : ''}` });
      } finally {
        clearTimeout(prazoPedido);
        vaga.terminar();
      }
    }
    const s = sessaoDe(req, reg);
    if (url.pathname === '/api/sessao') return json(res, 200, { logado: !!s, csrf: s ? s.csrf : null, semSenha: !reg, segundoFator: login.segundoFator, acessoRemoto: !!acessoRemoto, pedeUsuario: !!String(process.env.PONTE_PAINEL_USUARIO || '').trim() });
    if (!s) return json(res, 401, { erro: 'entre com a senha' });
    if (url.pathname === '/api/acesso-remoto/desligar' && req.method === 'POST') {
      if (!acessoRemoto) return json(res,404,{erro:'Acesso externo já desligado.'});
      if (req.headers['x-csrf'] !== s.csrf) return json(res,403,{erro:'token inválido'});
      if (!chaveRemota.desligar()) return json(res,503,{erro:'Não consegui confirmar o desligamento. Pare o túnel no S20.'});
      sessoes.revogar(s.id); reautenticacao.remover(s.id);
      log('painel: acesso externo desligado pelo proprietário');
      return json(res,200,{ok:true}, {'Set-Cookie':'painel=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Secure'});
    }
    if (req.method === 'POST' && url.pathname !== '/api/sair' && !statusEstado().gravavel) {
      return json(res, 503, { erro: 'A gravação de dados está indisponível. Confira Robô › Diagnóstico.' });
    }
    const confirmado = (c) => {
      if (!sensivel(url.pathname, c)) return true;
      if (reautenticacao.consumir(s.id, req.headers['x-ponte-reautenticacao'], url.pathname, c)) return true;
      json(res, 428, { codigo: 'reautenticar', erro: 'Confirme suas credenciais para esta operação.' });
      return false;
    };
    if (url.pathname === '/api/reautenticar' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      const vaga = login.iniciar(ip);
      if (vaga.espera) return json(res, 429, { erro: `Aguarde ${vaga.espera} s antes de tentar novamente.` });
      const prazo = setTimeout(() => req.destroy(), 8000);
      prazo.unref();
      try {
        let c;
        try { c = await lerCorpo(req, 20000); } catch { return json(res, 400, { erro: 'Pedido inválido.' }); }
        if (!sensivel(c?.rota, c?.corpo) || !c.corpo || Array.isArray(c.corpo) || typeof c.corpo !== 'object') {
          return json(res, 400, { erro: 'Operação indisponível.' });
        }
        if (!await login.validar(ip, c.senha, reg, c.codigo)) {
          return json(res, 403, { erro: login.segundoFator ? 'Senha ou código incorreto. Use um código atual do autenticador.' : 'Senha incorreta.' });
        }
        if (!sessaoDe(req, lerSenha())) return json(res, 401, { erro: 'Sua sessão expirou.' });
        return json(res, 200, { token: reautenticacao.conceder(s.id, c.rota, c.corpo) });
      } finally {
        clearTimeout(prazo);
        vaga.terminar();
      }
    }
    if (url.pathname === '/api/sair' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (!sessoes.revogar(s.id)) return json(res, 503, { erro: 'Não consegui encerrar a sessão. Tente novamente.' });
      reautenticacao.remover(s.id);
      return json(res, 200, { ok: true }, { 'Set-Cookie': 'painel=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' + (https ? '; Secure' : '') });
    }
    // troca da senha do painel: pede a senha atual (e o código, se houver segundo fator), com o mesmo limite de tentativas do login
    if (url.pathname === '/api/senha' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      const vaga = login.iniciar(ip);
      if (vaga.espera) return json(res, 429, { erro: `Aguarde ${vaga.espera} s antes de tentar novamente.` });
      const prazo = setTimeout(() => req.destroy(), 8000);
      prazo.unref();
      try {
        let c;
        try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
        const nova = c?.nova;
        if (typeof nova !== 'string' || nova.length < 10 || nova.length > 200) return json(res, 400, { erro: 'A nova senha precisa ter de 10 a 200 caracteres.' });
        if (!await login.validar(ip, c.atual, reg, c.codigo)) {
          return json(res, 403, { erro: login.segundoFator ? 'Senha atual ou código incorreto.' : 'Senha atual incorreta.' });
        }
        if (!sessaoDe(req, lerSenha())) return json(res, 401, { erro: 'Sua sessão expirou.' });
        const novo = hashSenha(nova);
        try {
          fs.writeFileSync(ARQ_SENHA + '.novo', JSON.stringify(novo), { mode: 0o600 });
          fs.renameSync(ARQ_SENHA + '.novo', ARQ_SENHA);
        } catch (e) { log(`! painel: gravar senha: ${e.code || 'falhou'}`); return json(res, 500, { erro: 'Não consegui salvar a nova senha. A anterior continua valendo.' }); }
        // as outras sessões caem; esta continua, já na senha nova
        reautenticacao = criarReautenticacao();
        if (!sessoes.trocarVersao(s.id, versaoSenha(novo))) {
          return json(res, 200, { ok: true, texto: 'Senha alterada. Entre novamente para continuar.' });
        }
        log('painel: senha do painel trocada');
        return json(res, 200, { ok: true, texto: 'Senha alterada.' });
      } finally {
        clearTimeout(prazo);
        vaga.terminar();
      }
    }
    if (url.pathname === '/api/documentos/relatorio' && req.method === 'GET') {
      const arquivo=catalogoDocumentos.abrirRelatorio(url.searchParams.get('n'),url.searchParams.get('formato'));
      if(!arquivo)return json(res,404,{erro:'Relatório indisponível neste canal.'});
      const stream=fs.createReadStream(arquivo.caminho);
      stream.once('open',()=>{res.writeHead(200,cabecalhos({'Content-Type':arquivo.mime,'Content-Length':arquivo.tamanho,'Content-Disposition':'attachment; filename="'+arquivo.nome+'"'}));stream.pipe(res);});
      stream.on('error',()=>{if(!res.headersSent)json(res,404,{erro:'Relatório indisponível.'});else res.destroy();});
      res.on('close',()=>stream.destroy());return;
    }
    if (url.pathname === '/api/documentos/original' && req.method === 'GET') {
      const arquivo=catalogoDocumentos.abrirOriginal(url.searchParams.get('id'));
      if(!arquivo)return json(res,404,{erro:'Arquivo não guardado.'});
      const stream=fs.createReadStream(arquivo.caminho);
      stream.once('open',()=>{res.writeHead(200,cabecalhos({'Content-Type':arquivo.mime,'Content-Length':arquivo.tamanho,'Content-Disposition':'attachment; filename="'+arquivo.nome+'"'}));stream.pipe(res);});
      stream.on('error',()=>{if(!res.headersSent)json(res,404,{erro:'Arquivo indisponível.'});else res.destroy();});
      res.on('close',()=>stream.destroy());return;
    }
    if (url.pathname === '/api/financeiro' && req.method === 'GET') return json(res, 200, financeiroDoPainel(Object.fromEntries(url.searchParams)));
    if (url.pathname === '/api/busca' && req.method === 'GET') return json(res, 200, buscarPainel(Object.fromEntries(url.searchParams)));
    const gastoId = url.pathname.match(/^\/api\/gastos\/([1-9]\d*)$/)?.[1];
    if (gastoId && req.method === 'GET') {
      const g = (estado.extras?.gastos || []).find((i) => i && String(i.id) === gastoId);
      return g ? json(res, 200, { gasto: exposicaoGasto(g) }) : json(res, 404, { erro: 'Gasto indisponível.' });
    }
    if (url.pathname === '/api/tarefas/cancelar' && req.method === 'POST') {
      if (!cancelarTarefa) return json(res, 503, { erro: 'Fila do WhatsApp indisponível.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!c || !cancelarTarefa(c.id)) return json(res, 409, { erro: 'O pedido mudou ou esta etapa já não aceita cancelamento.' });
      auditoria.correlacionar(req, c.id);
      return json(res, 200, { ok: true, texto: 'Cancelamento solicitado. Confira a situação do pedido.' });
    }
    if (url.pathname === '/api/memoria') {
      if (!memoria) return json(res, 503, { erro: 'Memória indisponível.' });
      if (req.method === 'GET') return json(res, 200, memoria.listar());
      if (req.method !== 'POST') return json(res, 405, { erro: 'Método indisponível.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const r = c && typeof c.acao === 'string' ? memoria.atualizar(c) : { ok: false, texto: 'Ação de memória inválida.' };
      return json(res, r.ok ? 200 : 400, r.ok ? r : { erro: r.texto });
    }
    if (url.pathname === '/api/compras/conexao') {
      const conexao = compras?.mercadoLivre;
      if (!conexao) return json(res, 503, { erro: 'Integração com o Mercado Livre indisponível.' });
      const transportePrivado = !!https || (['127.0.0.1', '::1'].includes(ip) && /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(String(req.headers.host || '')));
      if (req.method === 'GET') {
        const dados = conexao.estado();
        return json(res, 200, { ...dados, podeEditar: !!dados.podeEditar && transportePrivado, transportePrivado });
      }
      if (req.method !== 'POST') return json(res, 405, { erro: 'Método indisponível.' });
      if (!transportePrivado) return json(res, 403, { erro: 'Abra o painel por HTTPS ou no endereço local do servidor.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req, 10000); } catch { return json(res, 400, { erro: 'Configuração inválida.' }); }
      if (!c || !['salvar', 'pausar', 'reativar', 'testar', 'desconectar'].includes(c.acao)) return json(res, 400, { erro: 'Configuração inválida.' });
      if (!confirmado(c)) return;
      if (c.acao === 'testar') {
        if (c.revisao !== conexao.estado().revisao) return json(res, 409, { erro: 'A conexão mudou. Atualize a página.' });
        try { return json(res, 200, await conexao.testar()); }
        catch { return json(res, 503, { erro: 'O Mercado Livre não confirmou a credencial. Confira a autorização na conta da loja.' }); }
      }
      const r = conexao.atualizar(c);
      return json(res, r.ok ? 200 : r.status, r.ok ? r : { erro: r.texto });
    }
    // Pedido do dono (17/12/2026): sem o site das lojas, carrinho externo, checkout, cupom, frete e sessão
    // não abrem nada; respondem com uma frase simples e o painel esconde os botões.
    if (req.method === 'POST' && compras && !compras.siteDasLojas?.() && ['/api/compras/oferta-viva', '/api/compras/frete', '/api/compras/pedido-loja', '/api/compras/sincronizar',
      '/api/compras/cupom-externo', '/api/compras/comparar-cesta', '/api/compras/editar-externo', '/api/compras/condicoes-externas', '/api/compras/cupons-externos',
      '/api/compras/checkout-assistido', '/api/compras/carrinho-externo', '/api/compras/conferir-revisao', '/api/compras/sessao'].includes(url.pathname)) {
      return json(res, 409, { erro: compras.FRASE_SEM_SITE || 'Por enquanto a Ponte não mexe no carrinho das lojas. Use o link salvo.' });
    }
    if(url.pathname==='/api/compras/oferta-viva'&&req.method==='POST'){
      if(!compras?.conferirOfertaAoVivo)return json(res,503,{erro:'Compras indisponíveis.'});
      if(req.headers['x-csrf']!==s.csrf)return json(res,403,{erro:'token inválido'});
      let c;try{c=await lerCorpo(req,1024);}catch{return json(res,400,{erro:'Consulta inválida.'});}
      if(!/^[a-f0-9]{24}$/.test(c?.id||''))return json(res,400,{erro:'Oferta inválida.'});
      try{
        const r=await compras.conferirOfertaAoVivo(c.id,'painel:'+s.id);
        if(sessaoDe(req,lerSenha())?.id!==s.id)return json(res,401,{erro:'Sua sessão expirou.'});
        return json(res,r.ok?200:409,r.ok?r:{erro:r.texto});
      }catch{return json(res,503,{erro:'Não consegui conferir a oferta.'});}
    }
    if (url.pathname === '/api/compras/oferta' && req.method === 'GET') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      const id = url.searchParams.get('id');
      if (!/^[a-f0-9]{16}$/.test(id || '')) return json(res, 400, { erro: 'Anúncio inválido.' });
      try { return json(res, 200, await compras.conferirOferta(id)); }
      catch { return json(res, 503, { erro: 'A API da loja não confirmou este anúncio. Confira na página oficial.' }); }
    }
    if (url.pathname === '/api/compras/frete' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req, 1024); } catch { return json(res, 400, { erro: 'Consulta inválida.' }); }
      if (typeof c?.id !== 'string' || !/^(?:[a-f0-9]{16}|[a-f0-9]{24})$/.test(c.id) || typeof c.cep !== 'string' || !/^\d{5}-?\d{3}$/.test(c.cep.trim())) {
        return json(res, 400, { erro: 'Informe um CEP brasileiro de oito dígitos.' });
      }
      try { const r=await compras.cotarFrete(c.id,c.cep,'painel:'+s.id);if(sessaoDe(req,lerSenha())?.id!==s.id)return json(res,401,{erro:'Sua sessão expirou.'});return json(res,200,r); }
      catch { return json(res, 503, { erro: 'A API da loja não confirmou opções de frete. Confira no anúncio.' }); }
    }
    if (url.pathname === '/api/compras/pedido-loja' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req, 1024); } catch { return json(res, 400, { erro: 'Consulta inválida.' }); }
      if (typeof c?.pedido !== 'string' || typeof c.registro !== 'string' ||
          ![c.pedido, c.registro].every((id) => /^[a-f0-9]{10}$/.test(id))) {
        return json(res, 400, { erro: 'Pedido inválido.' });
      }
      try {
        const leitura = await compras.consultarPedidoNaLoja(c.pedido, c.registro);
        return json(res, 200, { ok: true, texto: 'Situação informada pela loja atualizada.', leitura });
      } catch (e) {
        const mensagens = {
          sem_acesso: 'A consulta exige uma credencial da conta compradora com acesso ao pedido.',
          ausente: 'O Mercado Livre não confirmou esse número de pedido. Confira na loja.',
          reautorizar: 'A autorização do Mercado Livre precisa ser renovada na configuração da Ponte.',
          limite: 'A loja limitou temporariamente as consultas. Tente novamente mais tarde.',
        };
        return json(res, e?.codigo === 'limite' ? 429 : 503, { erro: mensagens[e?.codigo] || 'Não consegui consultar a loja agora.' });
      }
    }
    if (url.pathname === '/api/compras/gmail' && req.method === 'GET') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      try { return json(res, 200, { sugestoes: await compras.sugerirPedidos(), estado: compras.estadoSugestoes?.() || null }); }
      catch { return json(res, 503, { erro: 'Não consegui consultar o Gmail autorizado. Confira a integração e tente novamente.' }); }
    }
    // P2: pesquisa externa explícita, isolada da leitura síncrona do carrinho e das telas P1.
    if (url.pathname === '/api/compras/sincronizar' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!['planejar','executar','reconciliar'].includes(c?.acao) || !['amazon','mercadoLivre','shopee'].includes(c.loja) || (c.acao!=='reconciliar' && !/^[a-f0-9]{10}$/.test(c.pedido || '')) ||
          (c.acao==='executar' && !/^[a-f0-9]{64}$/.test(c.escopo||''))) return json(res, 400, { erro: 'Plano inválido.' });
      if (!confirmado(c)) return;
      const origem='painel:'+s.id;
      const origemValida=()=>sessaoDe(req,lerSenha())?.id===s.id && statusEstado().gravavel;
      try {
        const r = c.acao==='planejar' ? await compras.planejarSincronizacao(c.pedido,c.loja,origem) :
          c.acao==='reconciliar' ? await compras.reconciliarCarrinhoExterno(c.loja,origem,origemValida) : await compras.sincronizarCarrinho(c.pedido,c.loja,origem,c.escopo,origemValida);
        if (!origemValida()) return json(res,401,{erro:'Sessão ou gravação indisponível. Confira diretamente na loja.'});
        return json(res,r.ok?200:409,r.ok?r:{erro:r.texto,situacao:r.situacao||null});
      } catch { return json(res,503,{erro:'Operação indisponível. Confira o carrinho na loja antes de repetir.'}); }
    }
    if(url.pathname==='/api/compras/cupom-externo'&&req.method==='POST'){
      if(!compras?.planejarCupom||!compras?.executarCupom)return json(res,503,{erro:'Compras indisponíveis.'});
      if(req.headers['x-csrf']!==s.csrf)return json(res,403,{erro:'token inválido'});
      let c;try{c=await lerCorpo(req,1024);}catch{return json(res,400,{erro:'Plano inválido.'});}
      if(!['planejar','executar'].includes(c?.acao)||!['amazon','mercadoLivre','shopee'].includes(c.loja)||
         (c.acao==='planejar'&&!require('./marketplaces/cupons').codigoValido(c.codigo))||
         (c.acao==='executar'&&!/^[a-f0-9]{64}$/.test(c.escopo||'')))return json(res,400,{erro:'Plano inválido.'});
      if(!confirmado(c))return;
      const origem='painel:'+s.id,valida=()=>sessaoDe(req,lerSenha())?.id===s.id&&statusEstado().gravavel;
      try{
        const r=c.acao==='planejar'?await compras.planejarCupom(c.loja,origem,c.codigo):await compras.executarCupom(c.loja,origem,c.escopo,valida);
        if(!valida())return json(res,401,{erro:'Sessão indisponível. Confira o cupom na loja.'});
        return json(res,r.ok?200:409,r.ok?r:{erro:r.texto});
      }catch{return json(res,503,{erro:'Operação indisponível. Confira a loja antes de repetir.'});}
    }
    if(url.pathname==='/api/compras/comparar-cesta'&&req.method==='POST'){
      if(!compras?.compararCestaExterna)return json(res,503,{erro:'Compras indisponíveis.'});
      if(req.headers['x-csrf']!==s.csrf)return json(res,403,{erro:'token inválido'});
      let c;try{c=await lerCorpo(req,1024);}catch{return json(res,400,{erro:'Consulta inválida.'});}
      if(!['amazon','mercadoLivre','shopee'].includes(c?.loja)||typeof c.cep!=='string'||!/^\d{5}-?\d{3}$/.test(c.cep.trim()))return json(res,400,{erro:'Loja ou CEP inválido.'});
      try{
        const r=await compras.compararCestaExterna(c.loja,'painel:'+s.id,c.cep);
        if(sessaoDe(req,lerSenha())?.id!==s.id)return json(res,401,{erro:'Sua sessão expirou.'});
        return json(res,r.ok?200:409,r.ok?r:{erro:r.texto});
      }catch{return json(res,503,{erro:'Comparação indisponível.'});}
    }
    if(url.pathname==='/api/compras/editar-externo'&&req.method==='POST'){
      if(!compras)return json(res,503,{erro:'Compras indisponíveis.'});
      if(req.headers['x-csrf']!==s.csrf)return json(res,403,{erro:'token inválido'});
      let c;try{c=await lerCorpo(req,2048);}catch{return json(res,400,{erro:'Plano inválido.'});}
      if(!['planejar','executar'].includes(c?.acao)||!['amazon','mercadoLivre','shopee'].includes(c.loja))return json(res,400,{erro:'Plano inválido.'});
      if(c.acao==='planejar'&&(!Number.isInteger(c.qtd)||c.qtd<0||c.qtd>99||!c.alvo||!['id','vendedor','variante'].every(k=>typeof c.alvo[k]==='string'&&c.alvo[k].length<=160)||!Number.isInteger(c.alvo.qtd)||!Number.isSafeInteger(c.alvo.preco)))return json(res,400,{erro:'Item inválido.'});
      if(c.acao==='executar'&&!/^[a-f0-9]{64}$/.test(c.escopo||''))return json(res,400,{erro:'Escopo inválido.'});
      if(!confirmado(c))return;
      const origem='painel:'+s.id,valida=()=>sessaoDe(req,lerSenha())?.id===s.id&&statusEstado().gravavel;
      try{
        const r=c.acao==='planejar'?await compras.planejarEdicaoExterna(c.loja,origem,c.alvo,c.qtd):await compras.executarEdicaoExterna(c.loja,origem,c.escopo,valida);
        if(!valida())return json(res,401,{erro:'Sessão indisponível. Confira diretamente na loja.'});
        return json(res,r.ok?200:409,r.ok?r:{erro:r.texto,situacao:r.situacao||null});
      }catch{return json(res,503,{erro:'Edição indisponível. Confira a loja antes de repetir.'});}
    }
    if(url.pathname==='/api/compras/pos-compra'&&req.method==='GET'){
      if(!compras?.resumoPosCompra)return json(res,503,{erro:'Compras indisponíveis.'});
      return json(res,200,compras.resumoPosCompra());
    }
    if(['/api/compras/condicoes-externas','/api/compras/cupons-externos','/api/compras/checkout-assistido'].includes(url.pathname)&&req.method==='POST'){
      if(!compras)return json(res,503,{erro:'Compras indisponíveis.'});
      if(req.headers['x-csrf']!==s.csrf)return json(res,403,{erro:'token inválido'});
      let c;try{c=await lerCorpo(req,1024);}catch{return json(res,400,{erro:'Consulta inválida.'});}
      if(!['amazon','mercadoLivre','shopee'].includes(c?.loja))return json(res,400,{erro:'Loja inválida.'});
      const checkout=url.pathname.endsWith('/checkout-assistido'),origem='painel:'+s.id;
      if(checkout&&(!/^[a-f0-9]{10}$/.test(c.pedido||'')||(c.cep!=null&&(typeof c.cep!=='string'||!/^\d{5}-?\d{3}$/.test(c.cep.trim())))))return json(res,400,{erro:'Revisão ou CEP inválido.'});
      const valida=()=>sessaoDe(req,lerSenha())?.id===s.id&&statusEstado().gravavel;
      try{
        const r=checkout?await compras.prepararCheckoutConferido(c.pedido,c.loja,origem,valida,c.cep??null):url.pathname.endsWith('/cupons-externos')?await compras.consultarCuponsExternos(c.loja,origem):await compras.consultarCondicoesExternas(c.loja,origem);
        if(!valida())return json(res,401,{erro:'Sessão indisponível.'});
        return json(res,r.ok?200:409,r.ok?r:{erro:r.texto});
      }catch{return json(res,503,{erro:'Consulta indisponível.'});}
    }
    if (url.pathname === '/api/compras/carrinho-externo' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!['mercadoLivre','amazon','shopee'].includes(c?.loja)) return json(res, 400, { erro: 'Loja inválida.' });
      try {
        const r = await compras.inspecionarCarrinho(c.loja, 'painel:' + s.id);
        if (sessaoDe(req, lerSenha())?.id !== s.id) return json(res, 401, { erro: 'Sua sessão expirou.' });
        return json(res, r.ok ? 200 : 503, r.ok ? r : { erro:r.texto });
      } catch { return json(res, 503, { erro: 'Consulta indisponível.' }); }
    }
    if (url.pathname === '/api/compras/conferir-revisao' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!/^[a-f0-9]{10}$/.test(c?.pedido || '')) return json(res, 400, { erro: 'Revisão inválida.' });
      try {
        const r = await compras.verificarRevisao(c.pedido, 'painel:' + s.id);
        if (!sessaoDe(req, lerSenha())) return json(res, 401, { erro: 'Sua sessão expirou.' });
        return json(res, r.ok ? 200 : 409, r);
      } catch { return json(res, 503, { erro: 'Conferência indisponível. Nenhuma compra foi realizada.' }); }
    }
    if (url.pathname === '/api/compras/sessao' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c; try { c = await lerCorpo(req, 1024); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!['mercadoLivre', 'amazon', 'shopee'].includes(c?.loja)) return json(res, 400, { erro: 'Loja inválida.' });
      try { return json(res, 200, await compras.verificarSessao(c.loja)); }
      catch { return json(res, 503, { erro: 'Verificação de sessão indisponível.' }); }
    }
    if (url.pathname === '/api/compras/pesquisa' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (typeof c?.termo !== 'string' || c.termo.trim().length < 2 || c.termo.length > 120) return json(res, 400, { erro: 'Informe o produto a procurar.' });
      try {
        const r = await compras.buscarAoVivo(c.termo, 'painel:' + s.id);
        if (!sessaoDe(req, lerSenha())) return json(res, 401, { erro: 'Sua sessão expirou.' });
        return r ? json(res, 200, r) : json(res, 400, { erro: 'Consulta inválida.' });
      } catch { return json(res, 503, { erro: 'Pesquisa nas lojas indisponível. Utilize as ofertas monitoradas ou os links oficiais.' }); }
    }
    if (url.pathname === '/api/compras' && req.method === 'GET') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      const termo = url.searchParams.get('q');
      if (termo === null) return json(res, 200, compras.carrinho('painel:' + s.id, url.searchParams.get('pedido')));
      const r = compras.buscar(termo) || { ofertas: [], links: [] };
      // Sem site, não devolve links de site/Google: o preço é pelos apps.
      return json(res, 200, compras.siteDasLojas() ? r : { ...r, links: [] });
    }
    if (url.pathname === '/api/compras' && req.method === 'POST') {
      if (!compras) return json(res, 503, { erro: 'Compras indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!confirmado(c)) return;
      const r = compras.acao(c, 'painel:' + s.id);
      return json(res, r.ok ? 200 : 400, r.ok ? r : { erro: r.texto });
    }
    if (url.pathname === '/api/conversas' && req.method === 'POST') {
      if (!conversas) return json(res, 503, { erro: 'Atendimentos indisponíveis.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!c || typeof c.apelido !== 'string') return json(res, 400, { erro: 'Atendimento inválido.' });
      if (!confirmado(c)) return;
      const r = await conversas.acao(c);
      return json(res, r?.ok ? 200 : 400, r?.ok ? r : { erro: r?.texto || 'Ação indisponível.' });
    }
    if (url.pathname === '/api/notificacoes' && req.method === 'POST') {
      if (!moverNotificacao) return json(res, 503, { erro: 'Central de notificações indisponível.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      // um grupo de eventos repetidos manda os ids de todos; cada um é movido na mesma caixa de sempre
      const ids = Array.isArray(c?.ids) ? c.ids : null;
      if (ids) {
        if (!ids.length || ids.length > 100 || !ids.every((x) => typeof x === 'string' && x.length <= 80)) return json(res, 400, { erro: 'Notificação ou ação indisponível.' });
        let aplicadas = 0;
        for (const id of ids) { if (!moverNotificacao(id, c.acao)) break; aplicadas++; }
        return aplicadas === ids.length ? json(res, 200, { ok: true, texto: aplicadas + ' notificações atualizadas.', aplicadas })
          : json(res, 400, { erro: 'Só ' + aplicadas + ' de ' + ids.length + ' notificações foram atualizadas.', aplicadas });
      }
      if (!c || !moverNotificacao(c.id, c.acao)) return json(res, 400, { erro: 'Notificação ou ação indisponível.' });
      return json(res, 200, { ok: true, texto: 'Notificação atualizada.' });
    }
    if (url.pathname === '/api/agenda' && req.method === 'GET') {
      if (!agenda) return json(res, 503, { erro: 'Agenda indisponível.' });
      return json(res, 200, { itens: agenda.listar(), silencio: agenda.silencio?.() || null });
    }
    if (url.pathname === '/api/agenda' && req.method === 'POST') {
      if (!agenda) return json(res, 503, { erro: 'Agenda indisponível.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c;
      try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!c || typeof c.acao !== 'string') return json(res, 400, { erro: 'Ação de agenda inválida.' });
      const r = await agenda.acao(c);
      return json(res, r?.ok ? 200 : 400, r?.ok ? r : { erro: r?.texto || 'Agenda indisponível.' });
    }
    if (url.pathname === '/api/bemestar' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const meta = require('./bemestar-meta');
      const r = meta.acaoPainel((estado.bemestar = estado.bemestar || {}), c);
      if (!r.ok) return json(res, 400, { erro: r.texto });
      if (r.gravar) { salvarEstado(); log('painel: meta de calorias atualizada'); } // peso, altura e idade nunca vão para o log
      return json(res, 200, { ok: true, texto: r.texto, conta: r.conta ? { ok: r.conta.ok, texto: meta.textoDaConta(r.conta) } : null, bemEstar: r.gravar ? meta.resumoPainel(estado.bemestar) : null });
    }
    if (url.pathname === '/api/aspirador' || url.pathname === '/api/aspirador/estado') {
      if (!aspirador) return json(res, 503, { erro: 'Robô aspirador indisponível neste painel.' });
      const configurado = !!aspirador.configurado();
      if (req.method === 'GET' && url.pathname === '/api/aspirador') {
        const r = { configurado, comodos: aspComodos(), padroes: aspPadroes(), plano: aspPlano(), estado: aspPublico(aspEstado), ocupado: aspOcupado, barreiras: aspBarreiras(),
          limites: { passadas: ASP_PASSADAS, panoACada: ASP_PANO, comodos: ASP_COMODOS } };
        if (url.searchParams.get('mapa') === '1') r.mapa = aspMapa();
        return json(res, 200, r);
      }
      if (req.method === 'GET') {
        if (!configurado) return json(res, 200, { estado: { ok: false, motivo: 'sem-config', texto: 'O robô aspirador ainda não foi configurado neste aparelho.', lidoEm: new Date().toISOString() }, plano: aspPlano() });
        await aspLerEstado();
        return json(res, 200, { estado: aspPublico(aspEstado), plano: aspPlano() });
      }
      if (req.method !== 'POST' || url.pathname !== '/api/aspirador') return json(res, 405, { erro: 'Método indisponível.' });
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c; try { c = await lerCorpo(req, 8192); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const v = aspValidar(c);
      if (v.erro) return json(res, 400, { erro: v.erro });
      if (ASP_MEXE.has(v.acao) && c.confirmado !== true) return json(res, 400, { erro: 'Vai mover o robô: confirme na tela antes.', codigo: 'confirmar' });
      if (v.acao === 'barreirasEnviar' && c.confirmado !== true) return json(res, 400, { erro: 'Vai substituir as barreiras do robô: confirme na tela antes.', codigo: 'confirmar' });
      if (!configurado) return json(res, 409, { erro: 'O robô aspirador ainda não foi configurado neste aparelho.', motivo: 'sem-config' });
      // continuar e cancelar só mexem no plano (o cancelar para o robô): passam mesmo com outra ação em andamento
      const leve = v.acao === 'comodoPronto' || v.acao === 'continuar' || v.acao === 'cancelar';
      if (!leve && aspOcupado) return json(res, 409, { erro: 'Ainda estou esperando a resposta da ação anterior do aspirador. Aguarde e confira o estado.', motivo: 'painel' });
      // barreiras: começa e volta na hora (leva minutos); o andamento sai no GET, e "parar" continua sendo atendido
      if (v.acao === 'barreirasLer' || v.acao === 'barreirasEnviar') {
        if (!aspirador.barreiras) return json(res, 503, { erro: 'Barreiras indisponíveis neste painel.' });
        try {
          const r = v.acao === 'barreirasLer' ? aspirador.barreiras().ler() : aspirador.barreiras().enviar(v.pedido);
          log(`painel: aspirador ${v.acao} → ${r.ok ? 'começou' : 'não ' + (r.motivo || '')}`);
          return json(res, r.ok ? 202 : 409, { ok: r.ok, texto: r.texto, motivo: r.motivo || null, ...(r.ok ? {} : { erro: r.texto }), barreiras: aspBarreiras(), plano: aspPlano() });
        } catch (e) {
          log('! painel: aspirador ' + v.acao + ': ' + (e && e.message));
          return json(res, 503, { erro: 'Não consegui preparar as barreiras. Nada foi enviado ao robô.' });
        }
      }
      if (!leve) aspOcupado = true;
      try {
        const r = v.acao === 'plano' ? await aspirador.plano(v.itens, v.opcoes) : v.acao === 'retomarPlano' ? await aspirador.retomarPlano() : v.acao === 'comodoPronto' ? aspirador.comodoPronto(c.indice, c.comodo) : v.acao === 'continuar' ? aspirador.continuar()
          : v.acao === 'cancelar' ? await aspirador.cancelar() : await aspirador.acao(v.acao, v.args);
        if (r && r.estado) aspEstado = { ok: true, ...r.estado, lidoEm: new Date().toISOString() };
        else if (r && !r.ok && ['ocupado', 'offline', 'chave', 'sem-config'].includes(r.motivo)) aspEstado = { ok: false, motivo: r.motivo, texto: r.texto, lidoEm: new Date().toISOString() };
        log(`painel: aspirador ${v.acao} → ${r && r.ok ? 'ok' : 'não ' + ((r && r.motivo) || '')}`.trim());
        if (sessaoDe(req, lerSenha())?.id !== s.id) return json(res, 401, { erro: 'Sua sessão expirou. Confira o robô antes de repetir.' });
        const corpo = { ok: !!(r && r.ok), texto: semMarcas((r && r.texto) || ''), motivo: (r && r.motivo) || null, estado: aspPublico(aspEstado), plano: aspPlano() };
        return json(res, corpo.ok ? 200 : 409, corpo.ok ? corpo : { ...corpo, erro: corpo.texto || 'O robô não confirmou.' });
      } catch (e) {
        log('! painel: aspirador ' + v.acao + ': ' + (e && e.message));
        return json(res, 503, { erro: 'Não consegui falar com o robô aspirador agora. Confira o estado antes de repetir.' });
      } finally { if (!leve) aspOcupado = false; }
    }
    if (url.pathname === '/api/dados' && req.method === 'GET') {
      const p = Object.fromEntries(url.searchParams);
      const area = p.area && await dadosDaArea(p.area, p);
      return json(res, 200, area || await dados(p));
    }
    if (url.pathname === '/api/publicacoes' && req.method === 'GET') return json(res, 200, acompanhamento());
    if (url.pathname === '/api/publicacoes/acao' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (!filaPublicacao) return json(res, 503, { erro: 'Fila de publicação indisponível.' });
      let c; try { c = await lerCorpo(req, 4096); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!confirmado(c)) return;
      try {
        const r = filaPublicacao.controlar(String(c?.id || ''), String(c?.acao || ''));
        log(`painel: fila ${String(c?.acao || '').slice(0, 24)} ${String(c?.id || '').slice(0, 40)}`);
        return json(res, 200, { ok: true, texto: r?.texto || 'Feito.' });
      } catch (e) { return json(res, 409, { erro: e.message }); }
    }
    if (url.pathname === '/api/aparelho' && req.method === 'GET') {
      if (!aparelho) return json(res, 404, { erro: 'Medidas do aparelho indisponíveis.' });
      return json(res, 200, await aparelho({ serie: url.searchParams.get('serie') === '1' }));
    }
    if (url.pathname === '/api/agentes/log' && req.method === 'GET') {
      if (!agentes) return json(res, 503, { erro: 'agentes indisponíveis' });
      try { return json(res, 200, { texto: agentes.logDe(String(url.searchParams.get('nome') || ''), Number(url.searchParams.get('linhas') || 120)) }); }
      catch (e) { return json(res, 400, { erro: e.message }); }
    }
    if (url.pathname === '/api/agentes/reiniciar' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (!agentes) return json(res, 503, { erro: 'agentes indisponíveis' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!confirmado(c)) return;
      try { const pid = agentes.reiniciar(String(c.nome || '')); return json(res, 200, { ok: true, pid }); }
      catch (e) { return json(res, 400, { erro: e.message }); }
    }
    if (req.method === 'POST' && (url.pathname === '/api/melhorias' || url.pathname === '/api/reiniciar')) {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (url.pathname === '/api/reiniciar') {
        let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
        if (!confirmado(c)) return;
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
    if (url.pathname === '/api/integracoes/testar' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (!testarIntegracao) return json(res, 503, { erro: 'indisponível' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const r = await testarIntegracao(String(c?.nome || '').slice(0, 60));
      if (!r) return json(res, 400, { erro: 'essa integração não tem teste' });
      return json(res, 200, { ok: true, texto: r.ok ? 'Teste deu certo.' : 'Não funcionou: ' + r.erro });
    }
    if (url.pathname === '/api/acao' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      if (!casa) return json(res, 503, { erro: 'indisponível' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const r = await casa.acao(c && typeof c === 'object' ? c : {});
      if (!r.ok) return json(res, 400, { erro: r.texto });
      log(`painel: ${String(c.acao).slice(0, 20)}`);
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
    // Chat: o histórico é por IA; a pergunta só sai daqui pelo `perguntarIA` da ponte.
    if (url.pathname === '/api/chat' && req.method === 'GET') {
      const ia = String(url.searchParams.get('ia') || '');
      try { return json(res, 200, { ia, mensagens: chats.listar(ia) }); }
      catch (e) { return json(res, e.status || 400, { erro: e.message }); }
    }
    if (url.pathname === '/api/chat/edicao.patch' && req.method === 'GET') {
      if (!edicoesChat) return json(res, 503, { erro: 'Edições indisponíveis.' });
      const id = String(url.searchParams.get('id') || '');
      try {
        const patch = edicoesChat.patch(id);
        res.writeHead(200, cabecalhos({
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': (url.searchParams.get('ver') === '1' ? 'inline' : 'attachment') + '; filename="ponte-' + id + '.patch"',
        }));
        return res.end(patch);
      } catch (e) { return json(res, e.status || 500, { erro: e.status ? e.message : 'Não consegui ler o patch.' }); }
    }
    if (url.pathname === '/api/chat/publicacoes') {
      if (!publicacoesChat) return json(res, 503, { erro: 'Publicação pelo chat indisponível.' });
      try {
        if (req.method === 'GET') {
          const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 50);
          return json(res, 200, { publicacoes: ids.map((id) => publicacoesChat.estado(id)).filter(Boolean), publicadorAtivo: publicacoesChat.publicadorAtivo(), log: publicacoesChat.logDoPublicador() });
        }
        if (req.method === 'POST') {
          if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
          const c = await lerCorpo(req, 4096);
          if (!confirmado(c)) return;
          const id = String(c?.id || '');
          const p = c?.decisao ? publicacoesChat.decidir(id, c.decisao) : publicacoesChat.solicitar(id, c?.autoriza === true);
          return json(res, 200, { publicacao: p });
        }
      } catch (e) { return json(res, e.status || 400, { erro: e.status ? e.message : 'Não consegui atualizar a publicação.' }); }
    }
    if (url.pathname === '/api/chat' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c; try { c = await lerCorpo(req, 16384); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      if (!confirmado(c)) return;
      try {
        if (c?.publicar === true && (!publicacoesChat || c.modo !== 'edicao' || c.autoriza !== true)) {
          return json(res, 400, { erro: 'Autorize a publicação e o reinício dos serviços afetados.' });
        }
        const r = await chats.enviar(String(c?.ia || ''), c?.texto, String(c?.contextoDe || ''), {
          modo: c?.modo, edicaoAnterior: String(c?.edicaoAnterior || ''),
        });
        const edicao = r.mensagens.at(-1)?.edicao;
        if (c?.publicar === true && edicao && !edicao.incompleta) r.publicacao = publicacoesChat.solicitar(edicao.id, true);
        return json(res, 200, r);
      }
      catch (e) { return json(res, e.status || 500, { erro: e.message }); }
    }
    if (url.pathname === '/api/chat/limpar' && req.method === 'POST') {
      if (req.headers['x-csrf'] !== s.csrf) return json(res, 403, { erro: 'token inválido' });
      let c; try { c = await lerCorpo(req); } catch { return json(res, 400, { erro: 'pedido inválido' }); }
      const ia = String((c && c.ia) || '');
      try { await chats.limpar(ia); }
      catch (e) { return json(res, e.status || 400, { erro: e.message }); }
      log(`painel: histórico do chat com ${ia} apagado`);
      return json(res, 200, { ok: true });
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

  /** Sobe o servidor. Devolve o http.Server (ou null sem senha) para quem quiser a porta escolhida. */
  function iniciar() {
    if (servidor) return servidor;
    if (!lerSenha()) { log('painel: sem senha definida (rode: node senha-painel.js). Painel desligado.'); return null; }
    servidor = http.createServer((req, res) => { tratar(req, res).catch((e) => { log(`! painel: ${e.message}`); try { json(res, 500, { erro: 'erro interno' }); } catch { /* ignora */ } }); });
    servidor.on('error', (e) => log(`! painel: ${e.message}`));
    servidor.listen(porta, host, () => log(`painel: http://${host}:${porta}/ (senha em painel-senha.json)`));
    const limpeza = setInterval(() => { sessoes.limpar(); login.limpar(); }, 60000); limpeza.unref();
    servidor.once('close', () => clearInterval(limpeza));
    return servidor;
  }
  return { iniciar, dados };
}
module.exports = { criarPainel, hashSenha, conferirSenha };
