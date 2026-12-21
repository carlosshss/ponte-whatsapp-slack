'use strict';
// Preços dos itens da lista da Casa: procura cada item na Amazon (só leitura, um por vez), guarda o histórico e diz se vale
// comprar agora. Também monta as respostas de "lista de compras" e "lista de compras local" (cruzando as ofertas dos mercados).
// Pedido do dono, 15/12/2026. A ponte NUNCA compra, e bloqueio ou CAPTCHA da loja pausa a busca: nada é contornado.
const { dia } = require('./saude');
const { ofertasParaCasa } = require('./ofertas');

const HORA = 3600000, DIA = 24 * HORA;
// A chave canônica de produto mora em util.chaveProduto — o mesmo "cafe torrado 500 g" em estoque, preços e painel.
const { chaveProduto: norm } = require('./util');
const { motivoIncompativel } = require('./apps-casa');
const CT = require('./compatibilidade');
const EM = require('./embalagem-item');
const VERSAO_VALIDACAO = 'ux17';
const { brl } = require('./formato-moeda');
const maiuscula = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
const dm = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const repor = require('./contagem-casa').emFalta;
const JANELA_ATUAL_MS = 24 * HORA;
const lojasDaLeitura = new Set(['amazon', 'mercadolivre', 'shopee']);
function lojaDaLeitura(loja) {
  const l = String(loja || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]+/g, '');
  return lojasDaLeitura.has(l) ? (l === 'mercadolivre' ? 'mercadoLivre' : l) : null;
}
function tokensAnuncio(texto) {
  return String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\btorrado\s+e\s+moido\b/g, 'torrado')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litros?|un|unidades?|rolos?|pacotes?|pct|kit|doses?)\b/g, ' ')
    .replace(/\b(?:de|da|do|das|dos|com|sem|para|e|ou|tipo|sabor|pacote|unidade|clube)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).sort().join(' ');
}
/** Mesmo anúncio para estatística: mesma identidade/marca e mesma embalagem/conteúdo. */
function mesmoAnuncio(a, b) {
  const ta = tokensAnuncio(a), tb = tokensAnuncio(b);
  if (!ta || ta !== tb) return false;
  const M = require('./medida-preco');
  const ma = M.lerMedida(a || ''), mb = M.lerMedida(b || '');
  if (ma.base || mb.base) {
    if (ma.base !== mb.base) return false;
    const qa = ma.kit && ma.pacote > 1 ? ma.qtd / ma.pacote : ma.qtd;
    const qb = mb.kit && mb.pacote > 1 ? mb.qtd / mb.pacote : mb.qtd;
    if (qa && qb && Math.abs(qa - qb) > Math.max(qa, qb) * 0.02) return false;
    if (!!ma.kit !== !!mb.kit) return false;
  }
  if ((ma.pacote || mb.pacote) && Number(ma.pacote) !== Number(mb.pacote)) return false;
  return true;
}
const tempoDe = (agora) => {
  if (typeof agora === 'function') return agora();
  if (agora && typeof agora === 'object') return Number(agora.agora ?? agora.now ?? Date.now());
  const n = Number(agora);
  return Number.isFinite(n) && n > 0 ? n : Date.now();
};
/** Falha repetida da mesma fonte vira aviso único, preservando o texto. */
function resumirErro(e) {
  const partes = String(e || '').split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
  const vistos = new Set(), saida = [];
  for (const p of partes) {
    const chave = p.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (vistos.has(chave)) continue;
    vistos.add(chave); saida.push(p);
  }
  return saida.join(' ');
}
const quandoCurto = (ms) => ms ? new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : 'horário não informado';

function avaliar(r, item = null, embalagem = null) {
  if (!r || !r.atual) return null;
  const M = require('./medida-preco');
  let h = (r.hist || []).filter((x) => x && x.compativel !== false && Number.isFinite(x.preco) && x.preco > 0);
  if (item) {
    const baseAtual = M.lerMedida(r.atual.titulo || '').base;
    h = h.filter((x) => (!x.titulo || !motivoIncompativel(item, x.titulo, { embalagem }))
      && (!baseAtual || !x.titulo || M.lerMedida(x.titulo).base === baseAtual)
      && (!x.titulo || !r.atual?.titulo || mesmoAnuncio(r.atual.titulo, x.titulo)));
  }
  const hoje = dia(new Date(r.atual.em)), antes = h.filter((x) => x.dia !== hoje);
  if (antes.length < 3) return { tom: 'juntando', texto: `🆕 juntando histórico (${h.length} ${h.length === 1 ? 'dia' : 'dias'})` };
  const precos = antes.map((x) => x.preco).sort((a, b) => a - b), min = precos[0], meio = precos[Math.floor(precos.length / 2)], p = r.atual.preco;
  if (p <= min * 1.03) return { tom: 'bom', texto: `✅ vale comprar (o menor que eu tinha visto era ${brl(min)})` };
  if (p > meio * 1.1) return { tom: 'caro', texto: `🔴 espere, está caro (costuma ${brl(meio)}, já vi por ${brl(min)})` };
  return { tom: 'normal', texto: `🟡 preço normal (costuma ${brl(meio)}, já vi por ${brl(min)})` };
}

/** Registro persistido do item, aceitando tanto a chave canônica quanto um estado antigo com outra chave. */
function registroDe(P, nome) {
  const k = norm(nome);
  if (P.itens && P.itens[k]) return P.itens[k];
  return Object.values(P.itens || {}).find((r) => r && norm(r.nome) === k) || null;
}
/** Cadastro vigente do item (nome, marca, medida) para validar qualquer cotação, nova ou antiga. */
function cadastroDe(r, listar) {
  const item = (listar ? listar() : []).find((i) => norm(i.nome) === norm(r && r.nome));
  return item || { nome: (r && r.nome) || '' };
}
/** Estado da cotação separado da antiguidade: identidade compatível, fonte reconhecida, preço/data válidos e kit exclusivo. */
function classificarCotacao(item, r, agora = Date.now(), { embalagem = null } = {}) {
  const t = tempoDe(agora);
  const atual = r && r.atual;
  if (!atual) {
    if (r && r.semOferta) return { estado: r.motivoSemOferta === 'sem_resultado_adequado' ? 'sem_resultado' : 'sem_oferta', compativel: false, precoUsavel: false, anterior: false, ...(r.motivoSemResultado ? { motivo: r.motivoSemResultado } : {}) };
    if (r && r.erro) return { estado: 'falha', compativel: false, precoUsavel: false, anterior: false, motivo: resumirErro(r.erro) };
    return { estado: r && r.proxima && r.proxima > 0 ? 'na_fila' : 'nao_pesquisado', compativel: false, precoUsavel: false, anterior: false };
  }
  const contrato = CT.compatibilidade(item, atual.titulo, { embalagem });
  const motivo = contrato.reprovado ? contrato.motivo : null;
  if (motivo) return { estado: 'incompativel', compativel: false, precoUsavel: false, anterior: false, motivo, contrato: contrato.estado };
  // Sem loja e com URL antiga é histórico externo: não é preço atual dos apps nem cobertura da lista.
  if (atual.url && !atual.loja && !atual.tipoLink) return { estado: 'legado', compativel: false, precoUsavel: false, anterior: true, contrato: contrato.estado, motivo: 'leitura antiga de site, fora dos apps' };
  const loja = lojaDaLeitura(atual.loja) || (atual.lojaApp ? lojaDaLeitura(atual.lojaApp) : null);
  if (!loja) {
    return { estado: 'legado', compativel: false, precoUsavel: false, anterior: true, contrato: contrato.estado,
      motivo: atual.loja ? 'fonte de leitura não reconhecida (histórico externo)' : 'leitura antiga de site, fora dos apps' };
  }
  const preco = Number(atual.preco);
  if (!Number.isFinite(preco) || preco <= 0) return { estado: 'invalida', compativel: false, precoUsavel: false, anterior: false, motivo: 'preço inválido' };
  const em = Number(atual.em);
  if (!Number.isFinite(em) || em <= 0) return { estado: 'invalida', compativel: false, precoUsavel: false, anterior: false, motivo: 'leitura sem data e hora' };
  if (em > t + 5 * 60000) return { estado: 'invalida', compativel: false, precoUsavel: false, anterior: false, motivo: 'data da leitura no futuro' };
  const M = require('./medida-preco');
  const kit = atual.kit === true || M.lerMedida(atual.titulo || '').kit === true;
  if (kit) return { estado: 'kit', compativel: true, precoUsavel: false, anterior: false, kit: true, contrato: contrato.estado, motivo: 'kit a conferir (não é o pacote escolhido)' };
  // Decisão do dono (21/12/2026, "Perguntar antes"): item sem tamanho × anúncio em peso/volume espera a confirmação do pacote.
  if (embalagem && embalagem.estado === 'a_confirmar' && contrato.estado === 'confirmar_medida' && contrato.tipo === 'medida_cadastro_indefinida' && !contrato.reprovado) {
    return { estado: 'a_confirmar', compativel: false, precoUsavel: false, anterior: false, contrato: contrato.estado, motivo: 'Tamanho do pacote a confirmar' };
  }
  if (r.erro) return { estado: 'anterior', compativel: true, precoUsavel: true, anterior: true, contrato: contrato.estado, motivo: resumirErro(r.erro) };
  if (t - em > JANELA_ATUAL_MS) return { estado: 'anterior', compativel: true, precoUsavel: true, anterior: true, contrato: contrato.estado, motivo: 'leitura antiga (fora da janela de atualização)' };
  return { estado: 'compativel', compativel: true, precoUsavel: true, anterior: false, origemLeitura: 'app', loja, contrato: contrato.estado };
}
/** Reclassifica registros persistidos contra o cadastro atual; idempotente e versionada, preserva histórico. */
function revalidarPrecos(P, listar, log = () => {}, fontes = null) {
  const emb = (item) => (fontes ? EM.embalagemParaItem(item, fontes) : null);
  let mudou = 0;
  for (const r of Object.values(P.itens || {})) {
    if (!r || !r.nome) continue;
    const item = cadastroDe(r, listar);
    if (r.atual) {
      const motivo = motivoIncompativel(item, r.atual.titulo, { embalagem: emb(item) });
      const antes = r.atual.compativel, motivoAntes = r.atual.motivoIncompativel || null;
      r.atual.compativel = !motivo;
      r.atual.validacaoVersao = VERSAO_VALIDACAO;
      const medidaTitulo = require('./medida-preco').lerMedida(r.atual.titulo);
      if (typeof medidaTitulo.kit === 'boolean') r.atual.kit = medidaTitulo.kit;
      if (motivo) r.atual.motivoIncompativel = motivo; else delete r.atual.motivoIncompativel;
      if (motivo && !r.revalidacaoPendente) { r.revalidacaoPendente = true; r.proxima = 0; }
      if (!motivo && r.revalidacaoPendente && !r.erro) delete r.revalidacaoPendente;
      if (antes !== !motivo && antes !== undefined) mudou++;
      else if (motivoAntes !== (motivo || null)) mudou++;
    }
    for (const h of r.hist || []) {
      if (!h || !h.titulo) continue;
      const motivo = motivoIncompativel(item, h.titulo, { embalagem: emb(item) });
      const antes = h.compativel;
      h.compativel = !motivo;
      if (motivo) h.motivoIncompativel = motivo; else delete h.motivoIncompativel;
      if (antes !== undefined && antes !== !motivo) mudou++;
    }
  }
  const antesVersao = P.revalidacao && P.revalidacao.versao;
  if (antesVersao !== VERSAO_VALIDACAO) { P.revalidacao = { versao: VERSAO_VALIDACAO, em: Date.now() }; mudou++; }
  if (mudou) log(`preços do estoque: ${mudou} registro(s) reclassificado(s) pela validação ${VERSAO_VALIDACAO}`);
  return mudou > 0;
}

/**
 * Migração única: a versão de 15/12 19:44 (4b3b6e6) gravou o preço da Amazon em centavos como se
 * fosse real (café R$ 2.257,00 em vez de R$ 22,57) até a correção de 21:15 (600b284). Só o que foi
 * gravado nessa janela é dividido por 100; o resto não muda. Devolve true se mexeu.
 */
const JANELA_CENTAVOS = [Date.parse('2026-12-15T22:40:00Z'), Date.parse('2026-12-16T00:20:00Z')];
function migrarCentavos1512(P, log = () => {}) {
  if (P.migracaoCentavos1512) return false;
  const naJanela = (x) => x && Number.isFinite(x.em) && x.em >= JANELA_CENTAVOS[0] && x.em < JANELA_CENTAVOS[1];
  const corrigir = (x) => { if (Number.isFinite(x.preco)) x.preco = Math.round(x.preco) / 100; if (Number.isFinite(x.frete)) x.frete = Math.round(x.frete) / 100; };
  let n = 0;
  for (const r of Object.values(P.itens || {})) {
    for (const h of r.hist || []) if (naJanela(h)) { corrigir(h); n++; }
    if (naJanela(r.atual)) corrigir(r.atual);
  }
  // o que a busca antiga guardou e não é o mesmo tipo de produto sai (volta a ser pesquisado)
  const { outroTipo } = require('./tipo-produto');
  for (const r of Object.values(P.itens || {})) {
    if (!r.nome) continue;
    const antes = (r.hist || []).length;
    r.hist = (r.hist || []).filter((h) => !outroTipo(r.nome, h.titulo));
    if (r.atual && outroTipo(r.nome, r.atual.titulo)) { delete r.atual; r.proxima = 0; n++; }
    n += antes - r.hist.length;
  }
  P.migracaoCentavos1512 = true;
  if (n) log(`preços do estoque: ${n} preço(s) da Amazon corrigido(s) (centavos de 15/12 e produtos de outro tipo)`);
  return true;
}

function criarPrecosEstoque({ estado, salvarEstado = () => {}, perguntar = null, listar, buscar, buscarNosApps = null, aCaminho = () => [], log = () => {}, agora = Date.now }) {
  const P = (estado.precosEstoque = estado.precosEstoque || {});
  P.itens = P.itens || {};
  migrarCentavos1512(P, log) && salvarEstado();
  revalidarPrecos(P, listar, log, estado) && salvarEstado();
  let rodando = false;
  const embalagemDe = (i) => EM.embalagemParaItem(i, estado);
  const classificar = (i, r, t) => classificarCotacao(i, r, t, { embalagem: embalagemDe(i) });
  const RK = require('./ranking');
  /** Cálculo de uma cotação usável para a necessidade (pacotes sugeridos); sem quantidade informada, 1 pacote. */
  const calculoDe = (r, pacotes) => (r && r.atual && Number(r.atual.preco) > 0
    ? RK.avaliarOferta({ preco: r.atual.preco, produto: r.atual.titulo, frete: r.atual.frete, kit: r.atual.kit, condicao: r.atual.condicao, loja: r.atual.loja }, { pacotes }) : null);
  const incompativelCom = (i, titulo) => motivoIncompativel(i, titulo, { embalagem: embalagemDe(i) });

  /** Procura UM item: o que está há mais tempo sem busca. Cada item volta à fila uma vez por dia. */
  async function tique() {
    if (revalidarPrecos(P, listar, log, estado)) salvarEstado();
    const t = agora(), h = new Date(t).getHours();
    if (rodando || h < 8 || h >= 22 || t < (P.pausaAte || 0)) return null;
    // item sem tamanho de pacote conhecido: uma pergunta com botões por vez (nunca palpite)
    const perguntou = perguntar ? await require('./embalagem-item').perguntarPendentes({ estado, lista: listar(), perguntar, salvarEstado, agora }).catch((e) => log('! embalagem: ' + e.message)) : null;
    // lançamento sem escopo da casa: uma pergunta "É da casa / Não é" por vez, só se a da embalagem não saiu agora
    if (perguntar && !perguntou) await require('./orcamento').perguntarClassificar({ estado, perguntar, salvarEstado, agora }).catch((e) => log('! classificar: ' + e.message));
    const fila = listar().filter((i) => norm(i.nome) && t >= (registroDe(P, i.nome)?.proxima || 0))
      .sort((a, b) => Number(repor(b)) - Number(repor(a)) || (registroDe(P, a.nome)?.tentou || 0) - (registroDe(P, b.nome)?.tentou || 0));
    const alvo = fila[0];
    if (!alvo) return null;
    return buscarItem(alvo, t);
  }

  /** Busca UM item agora e atualiza o histórico (usado pela rotina e pelo "atualiza os preços"). */
  async function buscarItem(alvo, t = agora(), sinal) {
    sinal?.throwIfAborted();
    const k = norm(alvo.nome), r = (P.itens[k] = P.itens[k] || { hist: [] });
    r.nome = alvo.nome; r.tentou = t; rodando = true;
    try {
      if (buscarNosApps) {
        const resultado = await buscarNosApps(alvo);
        sinal?.throwIfAborted();
        return registrar(alvo, resultado, t);
      }
      const a = await buscar([alvo.nome, alvo.marca].filter(Boolean).join(' '));
      sinal?.throwIfAborted();
      if (a && a.motivo) {
        r.erro = String(a.motivo).slice(0, 100); r.proxima = t + 6 * HORA;
        if (/captcha|bloque|verifica|desafio|login|robo/i.test(r.erro)) { P.pausaAte = t + 12 * HORA; log('preços do estoque: a Amazon não deixou pesquisar (' + r.erro + '); paro por 12 h'); }
        return r;
      }
      delete r.erro; r.proxima = t + 22 * HORA;
      const o = a && a.ofertas && a.ofertas[0];
      if (!o || !(o.preco > 0)) { r.semOferta = true; delete r.atual; return r; }
      delete r.semOferta;
      // o fluxo de compras devolve preços em centavos (compras.js: dinheiro = c/100); aqui vira reais de vez
      const preco = o.preco / 100;
      const frete = Number.isFinite(o.frete) ? o.frete / 100 : null;
      const tituloNovo = String(o.nome || '').slice(0, 140);
      const cad = { ...cadastroDe(Object.assign({}, r, { nome: alvo.nome }), listar), ...alvo, nome: alvo.nome };
      // Kit sinalizado pelo app fica como aviso de kit (fora do histórico e da conta); identidade/marca/tipo continuam exigidos.
      const motivo = incompativelCom(cad, tituloNovo);
      if (motivo) { r.erro = 'sem anúncio compatível (' + motivo + ')'; r.semOferta = false; r.proxima = t + 22 * HORA; delete r.atual; return r; }
      delete r.revalidacaoPendente;
      r.atual = { titulo: tituloNovo, preco, frete, url: String(o.url || ''), loja: 'amazon', em: t, kit: !!a.somenteKit, compativel: true, validacaoVersao: VERSAO_VALIDACAO };
      if (!a.somenteKit) { // kit com várias unidades não entra na conta do preço de uma
        const d = dia(new Date(t));
        r.hist = (r.hist || []).filter((x) => x.dia !== d && t - x.em < 365 * DIA);
        r.hist.push({ dia: d, em: t, preco, frete, titulo: r.atual.titulo, loja: r.atual.loja || null, compativel: true });
        r.hist = r.hist.slice(-400);
      }
      return r;
    } catch (e) {
      sinal?.throwIfAborted();
      r.erro = String((e && e.message) || e).slice(0, 100); r.proxima = t + 6 * HORA;
      log('! preços do estoque: ' + r.erro);
      return r;
    } finally { rodando = false; salvarEstado(); }
  }

  function registrar(item, resultado, t = agora()) {
    const k = norm(item.nome), r = (P.itens[k] = P.itens[k] || { hist: [] });
    r.nome = item.nome; r.tentou = t;
    if (Array.isArray(resultado && resultado.titulos)) r.titulosLidos = resultado.titulos.map((x) => String(x).slice(0, 140)).slice(0, 20);
    const base = cadastroDe({ nome: item.nome }, listar) || {};
    const conflitos = [...(Array.isArray(base.conflitos) ? base.conflitos : []), ...(Array.isArray(item.conflitos) ? item.conflitos : [])];
    const normM = (x) => String(x || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const marcaBase = String(base.marca || '').trim(), marcaItem = String(item.marca || '').trim();
    if (marcaBase && marcaItem && normM(marcaBase) !== normM(marcaItem) && !conflitos.some((c) => c.campo === 'marca')) {
      conflitos.push({ campo: 'marca', estoque: marcaBase, vigia: marcaItem });
    }
    const cad = { ...base, ...item, nome: item.nome, marca: marcaItem || marcaBase,
      qtdPacote: item.qtdPacote ?? base.qtdPacote ?? null, unPacote: item.unPacote || base.unPacote || '',
      ...(conflitos.length ? { conflitos } : {}) };
    let p = resultado?.melhor;
    let resultadoUsado = resultado;
    let motivoRecusado = null;
    if (p) {
      const motivo = incompativelCom(cad, p.produto);
      if (motivo) {
        motivoRecusado = motivo;
        p = null;
        resultadoUsado = { ...resultado, melhor: null, semOfertaAdequada: true };
      }
    }
    resultado = resultadoUsado;
    if (!p && !resultado?.responderam) {
      r.erro = [...new Set((resultado?.falharam || []).filter(Boolean))].join('. ') || 'Os apps das lojas não responderam';
      r.proxima = t + 6 * HORA;
      salvarEstado();
      return r;
    }
    delete r.erro;
    r.proxima = t + 22 * HORA;
    if (!p) {
      r.semOferta = true;
      delete r.atual;
      if (resultado?.semOfertaAdequada) r.motivoSemOferta = 'sem_resultado_adequado'; else delete r.motivoSemOferta;
      if (motivoRecusado) r.motivoSemResultado = motivoRecusado; else delete r.motivoSemResultado;
    } else {
      delete r.semOferta; delete r.motivoSemOferta;
      const LC = require('./links-compra');
      const l = LC.linkDoProduto(p.loja, p);
      const A = require('./apps-casa');
      const alternativas = (resultado.porLoja || []).map(({ loja, melhor: q }) => {
        if (!q) return null;
        const est = A.motivoEstruturado(cad, q.produto, { embalagem: embalagemDe(cad) });
        if (est && !['medida_diferente', 'medida_base_diferente', 'kit_diferente', 'medida_cadastro_indefinida', 'medida_anuncio_ausente'].includes(est.tipo)) return null;
        const lq = LC.linkDoProduto(loja, q), u = require('./medida-preco').precoPorMedida(q.preco, q.produto);
        return { loja, lojaNome: LC.nomeDaLoja(loja), produto: q.produto, preco: q.preco, frete: q.frete ?? null, kit: !!q.kit,
          link: lq?.link || null, tipoLink: lq?.tipo || null,
          unitario: u ? { valor: Math.round(u.valor * 100) / 100, rotulo: u.rotulo } : null, em: t,
          estadoAlternativa: est ? 'conferir_tamanho' : 'ok', ...(est ? { motivo: est.texto } : {}) };
      }).filter(Boolean).slice(0, 8);
      delete r.revalidacaoPendente;
      r.atual = { titulo: p.produto, preco: p.preco, frete: p.frete ?? null, loja: p.loja, em: t, origemLeitura: 'app', kit: !!p.kit || !!require('./medida-preco').lerMedida(p.produto).kit,
        link: l?.link || null, tipoLink: l?.tipo || null, alternativas, compativel: true, validacaoVersao: VERSAO_VALIDACAO };
      if (!p.kit) {
        const d = dia(new Date(t));
        r.hist = (r.hist || []).filter((x) => x.dia !== d && t - x.em < 365 * DIA);
        r.hist.push({ dia: d, em: t, preco: p.preco, frete: p.frete ?? null, titulo: p.produto, loja: p.loja || null, link: l?.link || null, tipoLink: l?.tipo || null, compativel: true });
        r.hist = r.hist.slice(-400);
      }
    }
    salvarEstado();
    return r;
  }

  /**
   * R27: "atualiza os preços" (balcão) relê AGORA até `max` itens — o pedido, ou os que estão para
   * repor e há mais tempo sem leitura. Respeita a pausa por bloqueio da loja (nada é contornado) e
   * não roda junto com a rotina. Devolve o que foi relido e o motivo do que não foi.
   */
  async function atualizarAgora({ produto = null, max = 3, sinal } = {}) {
    const t = agora();
    if (rodando) return { relidos: [], motivo: 'já há uma busca de preço em andamento; tente em um minuto' };
    if (t < (P.pausaAte || 0)) return { relidos: [], motivo: `a Amazon bloqueou a busca; volto a tentar depois de ${require('./hora-sp').legivel(P.pausaAte)}` };
    const quer = produto ? norm(produto).replace(/(\d)([a-z])/g, '$1 $2').split(' ').filter((w) => w && !/^(?:de|da|do|com)$/.test(w)) : null;
    const palavras = (n) => norm(n).replace(/(\d)([a-z])/g, '$1 $2').split(' ');
    const casa = (n) => !quer || quer.every((w) => palavras(n).some((x) => x === w || (w.length >= 4 && x.startsWith(w) && x.length - w.length <= 2)));
    const alvos = listar().filter((i) => norm(i.nome) && casa(i.nome))
      .sort((a, b) => Number(repor(b)) - Number(repor(a)) || (registroDe(P, a.nome)?.atual?.em || 0) - (registroDe(P, b.nome)?.atual?.em || 0)).slice(0, max);
    if (!alvos.length) return { relidos: [], motivo: produto ? `"${produto}" não está na lista da Casa` : 'a lista da Casa está vazia' };
    const relidos = [];
    for (const a of alvos) {
      if (rodando) break;
      const r = await buscarItem(a, agora(), sinal);
      const st = classificar(a, r, agora());
      relidos.push({ nome: a.nome, ok: !r.erro && st.precoUsavel, preco: st.precoUsavel && !st.anterior ? r.atual.preco : null, ...(r.erro ? { erro: r.erro } : {}), ...(r.semOferta ? { semOferta: true } : {}), estado: st.estado, ...(st.motivo ? { motivo: st.motivo } : {}) });
      if (t < (P.pausaAte || 0) || agora() < (P.pausaAte || 0)) break; // bloqueio no meio: para aqui
    }
    const faltaram = alvos.length - relidos.length;
    return { relidos, em: agora(), ...(faltaram ? { motivo: `${faltaram} item(ns) não foram relidos (busca interrompida)` } : {}), ...(listar().length > max && !produto ? { nota: `reli os ${max} mais urgentes; a rotina segue com os outros` } : {}) };
  }

  const freteTexto = (a) => (a.frete === 0 ? ', frete grátis' : Number.isFinite(a.frete) ? ` + ${brl(a.frete)} de frete` : '');
  function linhaAmazon(i, pacotes = false) {
    const r = registroDe(P, i.nome);
    const st = classificar(i, r, agora());
    if (!r || (!r.atual && !r.semOferta && !r.erro)) return `• *${maiuscula(i.nome)}*: ainda não pesquisei`;
    if (st.estado === 'incompativel') return `• *${maiuscula(i.nome)}*: o preço guardado é de produto incompatível (${st.motivo}); vou buscar de novo`;
    if (st.estado === 'a_confirmar') return `• *${maiuscula(i.nome)}*: tamanho do pacote a confirmar (o anúncio lido não é comparado até você escolher o tamanho)`;
    if (st.estado === 'kit') return `• *${maiuscula(i.nome)}*: ${brl(r.atual.preco)}${freteTexto(r.atual)} 📦 só achei kit, confira a quantidade`;
    if (st.estado === 'legado') return `• *${maiuscula(i.nome)}*: histórico externo de site antigo (${st.motivo}); não é preço atual dos apps`;
    if (st.estado === 'invalida') return `• *${maiuscula(i.nome)}*: a cotação guardada é inválida (${st.motivo}); vou buscar de novo`;
    if (st.precoUsavel) {
      const v = r.atual.kit ? { texto: '📦 só achei kit, confira a quantidade' } : avaliar(r, i, embalagemDe(i));
      const aviso = st.anterior ? ' (preço anterior; ' + (r.erro ? 'a atualização falhou' : 'fora da janela de atualização') + ')' : '';
      const calc = pacotes === false ? '' : RK.textoCalculo(calculoDe(r, pacotes));
      return `• *${maiuscula(i.nome)}*: ${brl(r.atual.preco)}${freteTexto(r.atual)}${aviso} ${v ? v.texto : ''}${calc ? ' — ' + calc : ''}`.trim();
    }
    if (r.semOferta) return `• *${maiuscula(i.nome)}*: não achei ${buscarNosApps ? 'nos apps das lojas' : 'na Amazon'}`;
    return `• *${maiuscula(i.nome)}*: a busca falhou, tento de novo`;
  }

  function textoLista() {
    const itens = listar(), comprar = itens.filter(repor), tem = itens.filter((i) => !repor(i));
    if (!itens.length) return '🛒 A lista da Casa está vazia.';
    const caminho = new Map(aCaminho().map((i) => [norm(i.nome), i]));
    const prev = new Map(previsao().map((p) => [norm(p.nome), p]));
    // f04/UX55: sem contagem a quantidade a comprar é desconhecida: nunca vira 1, não entra na soma e fica listada como "a confirmar".
    const semQtd = (i) => prev.get(norm(i.nome))?.quantidadeAConfirmar === true;
    const qtd = (i) => (semQtd(i) ? null : prev.get(norm(i.nome))?.comprar ?? 1);
    const sugestao = (i) => semQtd(i) ? ' — quantidade a confirmar' : qtd(i) > 1 ? ' — sugerido ' + qtd(i) : '';
    const precoDe = (i) => { const r = registroDe(P, i.nome), st = classificar(i, r, agora()); return st.precoUsavel ? r.atual.preco : null; };
    const cotados = comprar.filter((i) => qtd(i) > 0 && Number.isFinite(precoDe(i)));
    const foraDaConta = comprar.filter((i) => semQtd(i) && Number.isFinite(precoDe(i))).length;
    const estimado = cotados.reduce((s, i) => s + RK.centavos(precoDe(i)) * qtd(i), 0) / 100; // centavos inteiros
    const comPreco = cotados.length;
    const l = [];
    if (comprar.length) {
      l.push(`🛒 *Lista de compras* (${comprar.length} ${comprar.length === 1 ? 'item' : 'itens'}, preços ${buscarNosApps ? 'dos apps das lojas' : 'da Amazon'})`);
      for (const i of comprar) l.push(linhaAmazon(i, prev.get(norm(i.nome))?.comprar > 0 ? prev.get(norm(i.nome)).comprar : null) + sugestao(i) + (caminho.has(norm(i.nome)) ? (qtd(i) || semQtd(i) ? ' — a caminho, conferir quantidade e prazo' : ' — já comprado, a caminho') : '') + (prev.get(norm(i.nome)) && prev.get(norm(i.nome)).estimativaDisponivel ? ' — deve durar ~' + prev.get(norm(i.nome)).duracaoDias + ' dias' : ''));
      if (comPreco) l.push('', `Estimativa do que já tem preço (${comPreco} de ${comprar.length}): *${brl(estimado)}*. Sem frete.`);
      const semContar = comprar.filter(semQtd).length;
      if (semContar) l.push(`${semContar} ${semContar === 1 ? 'item sem quantidade ficou fora' : 'itens sem quantidade ficaram fora'} da estimativa${foraDaConta ? ' (têm preço, mas a quantidade a comprar é desconhecida)' : ''}.`);
    } else l.push('🛒 Nada faltando na lista agora.');
    if (tem.length) l.push('', '*Em casa por enquanto:*', ...tem.map((i) => linhaAmazon(i)));
    l.push('', 'O produto e o link de cada um estão no painel, em Casa → Ofertas → Preços online.', 'Para saber em qual mercado comprar: *lista de compras local*');
    return l.join('\n');
  }

  function textoLocal() {
    const itens = listar().filter(repor);
    if (!itens.length) return '🛒 Nada faltando na lista agora.';
    const ofertas = ofertasParaCasa(estado, itens, agora()).ofertas.filter((o) => o.itens.length);
    const porItem = new Map(); // item -> loja -> oferta mais barata
    // Quem tem medida é comparado por unidade (R$/kg, R$/L): pacote maior não parece mais barato só por ser maior.
    const R = require('./ranking');
    // ranking único (ranking.js): mesma base, frete desconhecido e kit depois, centavos e desempate fixos; 5 g não é comparado com 1 kg pelo preço bruto
    const maisBarata = (a, b) => (R.ordenar([a, b])[0].oferta === a ? -1 : 1);
    for (const o of ofertas) for (const nome of o.itens) {
      const m = porItem.get(nome) || porItem.set(nome, new Map()).get(nome);
      if (!m.has(o.loja) || maisBarata(o, m.get(o.loja)) < 0) m.set(o.loja, o);
    }
    const semOferta = itens.filter((i) => !porItem.has(i.nome)).map((i) => i.nome);
    const rodape = semOferta.length ? ['', `*Sem oferta nos mercados agora (${semOferta.length}):* ${semOferta.join(', ')}`] : [];
    if (!porItem.size) return ['🛒 Nenhum item da sua lista está nas ofertas dos mercados agora.', ...rodape].join('\n');

    const plano = new Map(), lojas = new Map(); // loja -> [{nome, o}]
    let totalDividido = 0;
    for (const [nome, m] of porItem) {
      const melhor = R.escolher([...m.values()]);
      (plano.get(melhor.loja) || plano.set(melhor.loja, []).get(melhor.loja)).push({ nome, o: melhor });
      totalDividido += melhor.preco;
      for (const [loja, o] of m) (lojas.get(loja) || lojas.set(loja, []).get(loja)).push({ nome, o });
    }
    const soma = (l) => R.reaisDe(l.reduce((s, x) => s + R.centavos(x.o.preco), 0));
    const linhas = ['🛒 *Onde comprar cada coisa*'];
    for (const [loja, l] of [...plano].sort((a, b) => b[1].length - a[1].length)) {
      linhas.push('', `*${loja}* (${l.length} ${l.length === 1 ? 'item' : 'itens'}, ${brl(soma(l))})`);
      for (const { nome, o } of l) linhas.push(`• ${maiuscula(nome)}: ${brl(o.preco)}${o.unitario ? ` (${brl(o.unitario)}/${o.un})` : ''} (${o.produto}${o.validade ? ', até ' + dm(o.validade) : ''})`);
    }
    const n = porItem.size;
    if (lojas.size === 1) linhas.push('', `👉 Tudo o que tem oferta está no *${[...lojas.keys()][0]}*. Vá só lá.`);
    else {
      const ranking = [...lojas].map(([loja, l]) => ({ loja, l, total: soma(l) })).sort((a, b) => b.l.length - a.l.length || a.total - b.total);
      linhas.push('', '*E se for em um mercado só?*');
      for (const r of ranking) linhas.push(`• Só no ${r.loja}: ${r.l.length} de ${n} ${n === 1 ? 'item' : 'itens'} em oferta, ${brl(r.total)}`);
      const s = ranking[0];
      const melhorDosMesmos = s.l.reduce((acc, x) => acc + Math.min(...[...porItem.get(x.nome).values()].map((o) => o.preco)), 0);
      const economia = s.total - melhorDosMesmos, faltam = [...porItem.keys()].filter((nome) => !porItem.get(nome).has(s.loja));
      if (economia < 10 && !faltam.length) linhas.push(`👉 Vale ir só no *${s.loja}*${economia > 0.009 ? `: dividir economizaria só ${brl(economia)}` : ''}.`);
      else if (economia < 10) linhas.push(`👉 Se quer uma viagem só, vá no *${s.loja}*. Lá não tem oferta de: ${faltam.join(', ')}.`);
      else linhas.push(`👉 Vale dividir: indo só no ${s.loja} você paga ${brl(economia)} a mais nos mesmos itens.`);
    }
    linhas.push(...rodape, '', 'Quando a oferta traz o tamanho, comparo por unidade (R$/kg, R$/L). Confira marca e embalagem.');
    return linhas.join('\n');
  }

  /** Previsão de consumo e reposição dos itens da lista, já contando o que está a caminho. */
  function previsao() {
    const { prever } = require('./consumo-previsao');
    const emTransito = aCaminho();
    return prever(listar(), { agora: agora(),
      aCaminhoPorNome: new Map(emTransito.map((i) => [require('./util').chaveProduto(i.nome), i])) });
  }

  /** Plano de compras do mês: o que vai precisar de reposição em dias dias, com estimativa de custo. */
  function planoMensal({ dias = 30 } = {}) {
    const prev = previsao();
    const limite = new Date(agora() + dias * 86400000).toISOString().slice(0, 10);
    const itens = [];
    for (const i of listar()) {
      const p = prev.find((x) => norm(x.nome) === norm(i.nome)) || null;
      const entra = !!i.recorrente || !!(p && p.estimativaDisponivel && p.reposicaoEm <= limite) || !!(p && !p.estimativaDisponivel && repor(i));
      if (!entra || (p?.cobertura && !p.comprar)) continue;
      // f04/UX55: sem contagem a quantidade é desconhecida; o item entra no plano como "quantidade a confirmar" e fica fora do total.
      const quantidadeAConfirmar = p?.quantidadeAConfirmar === true;
      const sugerido = quantidadeAConfirmar ? null : p?.comprar || 1;
      const r = registroDe(P, i.nome), st = classificar(i, r, agora());
      const preco = st.precoUsavel && !r.atual.kit ? r.atual.preco : null;
      const frete = st.precoUsavel && Number.isFinite(r.atual.frete) ? r.atual.frete : null;
      itens.push({ nome: i.nome, motivo: i.recorrente ? 'recorrente' : 'reposição prevista', sugerido, preco, frete, ...(quantidadeAConfirmar ? { quantidadeAConfirmar: true } : {}),
        custo: preco !== null && !quantidadeAConfirmar ? RK.reaisDe(RK.centavos(preco) * sugerido) : null,
        calculo: preco !== null && !quantidadeAConfirmar ? RK.textoCalculo(calculoDe(r, p?.comprar > 0 ? sugerido : null)) : null });
    }
    return { itens, comPreco: itens.filter((i) => i.custo !== null).length, foraDoTotal: itens.filter((i) => i.quantidadeAConfirmar).length,
      total: itens.some((i) => i.custo !== null) ? RK.reaisDe(itens.reduce((s, i) => s + RK.centavos(i.custo || 0), 0)) : null };
  }

  function textoPlanoMensal() {
    const plano = planoMensal();
    if (!plano.itens.length) return '🛒 Nada previsto para comprar no próximo mês.';
    const linhas = plano.itens.slice(0, 12).map((i) => '• ' + i.nome + ' · ' + i.motivo + (i.quantidadeAConfirmar ? ' · quantidade a confirmar' : ' · sugerido ' + i.sugerido + (i.preco !== null ? ' · ' + brl(i.preco * i.sugerido) : '')));
    return ['🛒 *Plano de compras do mês*', ...linhas,
      plano.total !== null ? 'Estimativa do que já tem preço (' + plano.comPreco + ' de ' + plano.itens.length + '): *' + brl(plano.total) + '*.' : 'Ainda sem preço para estimar o total.',
      ...(plano.foraDoTotal ? [plano.foraDoTotal + (plano.foraDoTotal === 1 ? ' item fora' : ' itens fora') + ' do total: quantidade a confirmar.'] : [])].join('\n');
  }

  const painel = () => { const prevPainel = new Map(previsao().map((p) => [norm(p.nome), p])); return listar().map((i) => {
    const r = registroDe(P, i.nome) || {}, st = classificar(i, r, agora());
    const valido = st.precoUsavel && r.atual;
    const v = valido && !r.atual.kit ? avaliar(r, i) : null;
    const M = require('./medida-preco'), LC = require('./links-compra');
    let link = '', tipoLink = null;
    const linkPermitido = ['compativel', 'anterior', 'legado', 'kit'].includes(st.estado);
    const u = linkPermitido && r.atual && r.atual.link ? LC.urlDaLoja(r.atual.link, r.atual.loja || undefined) : (linkPermitido && r.atual && r.atual.url ? LC.urlDaLoja(r.atual.url, r.atual.loja || undefined) : null);
    if (u) { link = u.url; tipoLink = r.atual.tipoLink || (LC.ehBusca(u.url) ? 'busca' : 'produto'); }
    const A = require('./apps-casa');
    const alternativas = valido && Array.isArray(r.atual.alternativas) ? r.atual.alternativas.map((a) => {
      const est = A.motivoEstruturado(i, a.produto, { embalagem: embalagemDe(i) });
      if (est && !['medida_diferente', 'medida_base_diferente', 'kit_diferente', 'medida_cadastro_indefinida', 'medida_anuncio_ausente'].includes(est.tipo)) return null;
      const dataOk = Number.isFinite(a.em) && a.em > 0 && a.em <= agora() + 5 * 60000 && agora() - a.em <= JANELA_ATUAL_MS;
      const estadoAlternativa = est ? 'conferir_tamanho' : a.kit || require('./medida-preco').lerMedida(a.produto).kit ? 'conferir_kit'
        : !dataOk ? 'leitura_nao_confirmada' : 'ok';
      return { ...a, estadoAlternativa, contrato: CT.compatibilidade(i, a.produto, { embalagem: embalagemDe(i) }).estado, ...(est ? { motivo: est.texto } : !dataOk ? { motivo: 'Leitura sem data válida ou anterior' } : {}) };
    }).filter(Boolean) : [];
    const semRes = r.motivoSemOferta === 'sem_resultado_adequado';
    const situacao = st.estado === 'incompativel' ? `Produto incompatível: ${st.motivo}.`
      : st.estado === 'legado' ? 'Preço de leitura antiga (histórico externo): não é preço atual dos apps.'
      : st.estado === 'invalida' ? 'Cotação inválida: ' + st.motivo + '.'
      : st.estado === 'a_confirmar' ? 'Tamanho do pacote a confirmar: escolha o tamanho para eu comparar com o anúncio' + (r.atual?.titulo ? ' (' + r.atual.titulo + ')' : '') + '.'
      : st.estado === 'kit' ? 'Só achei kit, confira a quantidade' + (r.atual?.titulo ? ' (' + r.atual.titulo + ')' : '') + '.'
      : st.estado === 'anterior' ? (r.atual.kit ? 'Preço anterior de kit, confira a quantidade.' : 'Preço anterior — de ' + quandoCurto(r.atual.em) + '; ' + (r.erro ? 'a última atualização falhou' : 'fora da janela de atualização'))
      : valido ? (v ? v.texto : 'Preço encontrado') + ' · lido em ' + quandoCurto(r.atual.em) + (r.atual.kit ? ' (kit, confira a quantidade)' : '')
      : st.estado === 'sem_resultado' || semRes ? 'Sem resultado adequado: nenhum anúncio compatível com marca, tipo e medida.'
      : st.estado === 'sem_oferta' ? (buscarNosApps ? 'Não achei nos apps das lojas.' : 'Não achei na Amazon.')
      : st.estado === 'falha' ? 'A busca falhou. Tento de novo mais tarde.'
      : st.estado === 'na_fila' ? 'Na fila para busca de preço.'
      : 'Ainda não pesquisei.';
    const dado = st.estado === 'compativel' ? 'lido' : st.estado === 'anterior' ? 'anterior' : st.estado === 'incompativel' ? 'incompativel'
      : st.estado === 'kit' || st.estado === 'a_confirmar' ? 'conferir' : st.estado === 'falha' || st.estado === 'invalida' ? 'indisponivel' : ['sem_oferta', 'sem_resultado'].includes(st.estado) ? 'inexistente' : 'nao_pesquisado';
    const mostrarPreco = valido || st.estado === 'kit';
    const medida = mostrarPreco ? M.lerMedida(r.atual.titulo) : null;
    const unitario = mostrarPreco ? M.precoPorMedida(r.atual.preco, r.atual.titulo) : null;
    // preço do pacote, unitário e custo para a necessidade (pacotes sugeridos; sem quantidade informada, 1 pacote e o texto diz isso)
    const pacotesNec = prevPainel.get(norm(i.nome))?.comprar > 0 ? prevPainel.get(norm(i.nome)).comprar : null;
    const calculo = st.precoUsavel && !r.atual.kit ? calculoDe(r, pacotesNec) : null;
    return { calculo, calculoTexto: calculo ? RK.textoCalculo(calculo) : '', precoTexto: mostrarPreco ? M.precoComMedida(r.atual.preco, r.atual.titulo) : '', precoReferencia: mostrarPreco ? M.textoDaMedida(r.atual.preco, r.atual.titulo) : '',
      nome: i.nome, marca: i.marca || '', qtdPacote: i.qtdPacote ?? null, unPacote: i.unPacote || '', embalagemFonte: i.embalagemFonte || null,
      embalagemAConfirmar: EM.aConfirmar(i, estado), embalagemOpcoes: EM.aConfirmar(i, estado) ? require('./embalagem-item').opcoesDeEmbalagem(i.nome, estado).map((m) => ({ qtd: m.qtd, un: m.un, rotulo: require('./embalagem-item').rotuloMedida(m) })) : [], conflitos: i.conflitos || [], identidadeConfirmada: !!(st.compativel && !(Array.isArray(i.conflitos) && i.conflitos.length)), produto: r.atual?.titulo || '', estado: i.estado || '', preco: mostrarPreco ? r.atual.preco : null, precoAnterior: r.atual ? r.atual.preco : null, frete: mostrarPreco ? (r.atual.frete ?? null) : null,
      titulo: r.atual?.titulo || '', loja: r.atual?.loja || null, lojaNome: r.atual?.loja ? LC.nomeDaLoja(r.atual.loja) : null, link, linkTipo: tipoLink, linkRotulo: tipoLink ? LC.ROTULO_TIPO[tipoLink] : null,
      legado: st.estado === 'legado', alternativas, motivoSemOferta: r.motivoSemOferta || null,
      quando: r.atual?.em || r.tentou || 0, tentou: r.tentou || 0, kit: !!(st.estado === 'kit' || (valido && r.atual?.kit)),
      estadoCotacao: st.estado, contrato: st.contrato || null, compativel: !!st.compativel, precoUsavel: !!st.precoUsavel, anterior: !!st.anterior, motivo: st.motivo || null,
      medida, unitario: unitario ? { valor: Math.round(unitario.valor * 100) / 100, rotulo: unitario.rotulo, base: unitario.base } : null,
      situacao, dado, erro: r.erro ? resumirErro(r.erro) : null,
      tom: v?.tom || '', quandoTexto: r.atual?.em ? quandoCurto(r.atual.em) : '',
      historico: (r.hist || []).slice(-15).reverse().map((x) => {
        const hm = x.titulo ? M.lerMedida(x.titulo) : null;
        const lojaNome = x.loja ? LC.nomeDaLoja(x.loja) : null;
        return { dia: x.dia, em: Number.isFinite(x.em) ? x.em : null, preco: x.preco, titulo: x.titulo, loja: x.loja || null,
          lojaNome, origem: lojaNome || 'origem não informada', horarioConhecido: Number.isFinite(x.em) && x.em > 0,
          medida: hm ? { qtd: hm.qtd, base: hm.base, pacote: hm.pacote, kit: hm.kit } : null,
          texto: x.titulo ? M.precoComMedida(x.preco, x.titulo) : brl(x.preco),
          compativel: x.compativel !== false && (!x.titulo || !r.atual?.titulo || mesmoAnuncio(r.atual.titulo, x.titulo)) };
      }) };
  }); };

  return { tique, registrar, atualizarAgora, textoLista, textoLocal, previsao, planoMensal, textoPlanoMensal, painel, texto: (local) => (local ? textoLocal() : textoLista()) };
}

module.exports = { migrarCentavos1512, criarPrecosEstoque, avaliar, revalidarPrecos, classificarCotacao, resumirErro, mesmoAnuncio, VERSAO_VALIDACAO };
