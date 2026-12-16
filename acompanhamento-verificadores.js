'use strict';
// R20 — Verificadores REAIS dos acompanhamentos, por tipo de entidade (ver acompanhamento-pedido.js).
// Identificadores estáveis: id do e-mail no Gmail, código da encomenda, cartão+vencimento da fatura,
// nome do item do estoque. Fonte fora → {disponivel:false, motivo}: o motor (proatividade.js) faz
// backoff, mostra o estado real e retoma sozinho. Usado pelo ponte.js e pelos testes (mesmo código).
const AP = require('./acompanhamento-pedido');
const curto2 = (t, n) => { const s = String(t || ''); return s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n) > n * 0.6 ? s.lastIndexOf(' ', n) : n) + '…'; };

const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
const CHAVE_LOJA = { 'mercado livre': 'mercadoLivre', shopee: 'shopee', amazon: 'amazon' };
const NOME_LOJA = { mercadoLivre: 'Mercado Livre', shopee: 'Shopee', amazon: 'Amazon' };
const SITUACAO_ENVIO = { delivered: 'entregue', shipped: 'a caminho', ready_to_ship: 'pronto para envio', pending: 'aguardando envio', cancelled: 'cancelado', not_delivered: 'não entregue' };

/**
 * R25: preço de um produto em TODAS as fontes que a Casa já lê — a lista de preços (Amazon) e as
 * ofertas vigentes dos mercados locais (WhatsApp, encarte e apps: Brasil Atacadista, Fort,
 * Catarinão). Devolve o menor, com a loja. Antes só a lista da Amazon contava: café que só aparece
 * no encarte do Fort não podia ser acompanhado.
 */
function precoNaCasa(ref, { precosEstoque = null, ofertasCasa = null } = {}) {
  const achados = [];
  const alvo = AP.norm(ref);
  if (precosEstoque) {
    const itens = precosEstoque.painel();
    const i = itens.find((x) => AP.norm(x.nome) === alvo) || AP.itemDoEstoque(alvo, itens);
    if (i && Number.isFinite(Number(i.preco)) && i.preco != null) achados.push({ preco: Number(i.preco), loja: 'Amazon (lista de preços)', produto: i.titulo || i.nome });
  }
  const of = ofertasCasa && ofertasCasa();
  for (const o of (of && of.ofertas) || []) {
    if (!Number.isFinite(Number(o.preco)) || !AP.itemDoEstoque(alvo, [{ nome: o.produto }])) continue;
    // todas as palavras do alvo precisam aparecer na oferta (café ≠ café com leite em pó? aceita; "arroz" não casa com "farinha")
    const pa = AP.norm(o.produto);
    // palavra por palavra, com folga só de flexão: "cafe" casa "café"/"cafés", não "cafeteira"
    const pw = pa.split(' ');
    if (!alvo.split(' ').filter((w) => w.length > 2).every((w) => pw.some((x) => x.startsWith(w.slice(0, Math.max(3, w.length - 1))) && x.length - w.length <= 2))) continue;
    achados.push({ preco: Number(o.preco), loja: o.loja, produto: o.produto, validade: o.validade || null, unitario: o.unitario || null, un: o.un || null });
  }
  achados.sort((a, b) => a.preco - b.preco);
  return achados;
}

function registrarVerificadores({ proatividade, estado, google = () => null, precosEstoque = () => null, extras = () => null, contas = () => null, ofertasCasa = () => null, compras = () => null, dia = () => require('./hora-sp').dia() }) {
  // R20: verificadores por TIPO de entidade (acompanhamento-pedido.js), com identificadores estáveis
  // (id do e-mail no Gmail, código da encomenda, cartão+vencimento, nome do item do estoque) e
  // {disponivel:false, motivo} quando a fonte não responde — o motor faz backoff e retoma sozinho.
  const semFonte = (motivo) => ({ disponivel: false, motivo });
  const gmailOk = () => { const g = google(); return !!(g && g.configurado && g.configurado()); };
  const DOMINIOS = { amazon: 'amazon.com.br', 'mercado livre': 'mercadolivre.com', shopee: 'shopee.com.br', nubank: 'nubank.com.br', 'banco do brasil': 'bb.com.br', caixa: 'caixa.gov.br', itau: 'itau.com.br', bradesco: 'bradesco.com.br', santander: 'santander.com.br', inter: 'bancointer.com.br', infinitepay: 'infinitepay.io', c6: 'c6bank.com.br' };
  /** Mensagens novas (por id real do Gmail) desde a primeira verificação; a 1ª leitura só marca a base. */
  async function novasMensagens(a, consulta, filtro = () => true) {
    if (!gmailOk()) return semFonte('Gmail não conectado');
    let lista;
    try { lista = await google().emails(consulta, 10); } catch (e) { return semFonte('Gmail não respondeu: ' + String(e.message || e).slice(0, 60)); }
    const ms = (lista || []).filter((m) => m && m.id && !m.enviado && filtro(m));
    const base = a.dados && Array.isArray(a.dados.ids);
    const vistos = new Set((a.dados && a.dados.ids) || []);
    const novas = base ? ms.filter((m) => !vistos.has(m.id)) : [];
    a.dados = { ...(a.dados || {}), ids: [...new Set([...(a.dados && a.dados.ids) || [], ...ms.map((m) => m.id)])].slice(-200) };
    if (!novas.length) return { mudou: false, resumo: base ? 'sem mensagens novas' : `base marcada (${ms.length} mensagem(ns) já existentes)` };
    const m = novas[0];
    return { mudou: true, relevante: true, chaveNovidade: 'm' + m.id, resumo: `${novas.length > 1 ? novas.length + ' mensagens novas; a mais recente' : 'mensagem nova'}: "${curto2(m.assunto || '(sem assunto)', 70)}"` };
  }
  /** Entregas que a Casa já registrou (compras.resumoPosCompra): pedido, loja, situação do envio. */
  function entregasDaCasa(chave = null) {
    const c = compras();
    if (!c || typeof c.resumoPosCompra !== 'function') return [];
    let r; try { r = c.resumoPosCompra(); } catch { return []; }
    return ((r && r.entregas) || []).filter((e) => !chave || e.loja === chave);
  }
  /** Mudou a situação de algum pedido das lojas desde a última verificação? (a 1ª só marca a base) */
  function mudancaNasLojas(a, chave) {
    const es = entregasDaCasa(chave);
    if (!es.length) return null;
    const base = a.dados && a.dados.lojas;
    // leitura vencida (mais de um dia) não traz envio: mantém o último valor conhecido em vez de
    // "mudar" para 'anotado' — senão cada leitura velha virava um aviso falso
    const agora = Object.fromEntries(es.map((e) => { const k = e.pedido + '|' + e.registro; return [k, e.envio || e.situacaoLoja || (e.situacao !== 'anotado' ? e.situacao : null) || (base && base[k]) || '?']; }));
    a.dados = { ...(a.dados || {}), lojas: agora };
    if (!base) return null;
    // pedido que ainda não estava na base, ou sem situação conhecida ('?'), só entra na base: não é mudança
    const mud = Object.entries(agora).filter(([k, v]) => k in base && v !== '?' && base[k] !== v);
    if (!mud.length) return null;
    const [k, v] = mud[0], e = es.find((x) => x.pedido + '|' + x.registro === k);
    return { mudou: true, relevante: true, chaveNovidade: 'l' + k + v, resumo: `pedido ${e.pedido} da ${NOME_LOJA[e.loja] || e.loja}: ${SITUACAO_ENVIO[v] || v}${e.prazo ? ` (previsão ${String(e.prazo).slice(8, 10)}/${String(e.prazo).slice(5, 7)})` : ''}${mud.length > 1 ? `; mais ${mud.length - 1} pedido(s) mudaram` : ''}` };
  }
  proatividade.registrarVerificador({ nome: 'precos', tipo: 'preco', intervaloMin: 180, palavras: ['preco', 'produto', 'amazon', 'barateou', 'caiu', 'oferta'],
    verificar: async (a) => {
      if (!a.entidade) { // legado: comportamento da R17 (só a lista de preços)
        if (!precosEstoque()) return semFonte('vigia de preços desligado');
        const itens = precosEstoque().painel();
        const ref = AP.norm(a.assunto);
        const alvo = itens.find((i) => AP.norm(i.nome) === ref) || AP.itemDoEstoque(ref, itens);
        if (!alvo) return semFonte('o produto não está na lista de preços do estoque');
        const atual = Number(alvo.preco);
        if (!Number.isFinite(atual) || alvo.preco == null) return semFonte(alvo.situacao || 'preço ainda não coletado');
        const antes = a.dados && Number(a.dados.preco); a.dados = { preco: atual };
        if (!Number.isFinite(antes)) return { mudou: true, resumo: `primeiro preço: ${atual}` };
        return atual < antes ? { mudou: true, resumo: `caiu para ${atual} (era ${antes})` } : { mudou: false, resumo: `segue em ${atual}` };
      }
      if (!precosEstoque() && !ofertasCasa()) return semFonte('nem a lista de preços nem as ofertas dos mercados estão ligadas');
      const ref = (a.entidade.estoque || a.entidade.ref);
      const achados = precoNaCasa(ref, { precosEstoque: precosEstoque(), ofertasCasa });
      if (!achados.length) {
        // já houve preço antes: oferta que venceu não é "fonte fora", é só "sem oferta agora"
        if (a.dados && a.dados.viu) return { mudou: false, resumo: 'nenhuma oferta vigente agora' };
        return semFonte('o produto não aparece na lista de preços nem nas ofertas vigentes dos mercados');
      }
      // mesma embalagem sempre: a referência é o primeiro produto visto; outro produto só entra se
      // tiver preço por unidade na mesma unidade (convertido para a embalagem de referência). Oferta
      // de 250 g não é "queda de preço" do pacote de 1 kg.
      const chaveP = (x) => AP.norm(x.produto || '');
      const ref0 = a.dados && a.dados.produtoRef;
      let m = achados[0], valor = m.preco;
      if (ref0) {
        const comp = achados.map((x) => {
          if (chaveP(x) === ref0.produto) return { x, v: x.preco };
          if (ref0.unitario && ref0.un && x.unitario && x.un === ref0.un) return { x, v: Math.round(x.unitario * (ref0.preco / ref0.unitario) * 100) / 100 };
          return null;
        }).filter(Boolean).sort((p, q) => p.v - q.v);
        if (!comp.length) return { mudou: false, resumo: `só há outras embalagens agora (${m.produto} a ${brl(m.preco)} em ${m.loja})` };
        m = comp[0].x; valor = comp[0].v;
      } else {
        a.dados = { ...(a.dados || {}), produtoRef: { produto: chaveP(m), preco: m.preco, unitario: m.unitario || null, un: m.un || null } };
      }
      a.dados = { ...(a.dados || {}), viu: true, loja: m.loja };
      return { valor, mudou: false, loja: m.loja === 'Amazon (lista de preços)' && achados.length === 1 ? null : m.loja + (m.validade ? ` (oferta até ${String(m.validade).slice(8, 10)}/${String(m.validade).slice(5, 7)})` : '') };
    } });
  proatividade.registrarVerificador({ nome: 'encomendas', tipo: 'encomenda', intervaloMin: 120, palavras: ['encomenda', 'entrega', 'correio', 'rastreio', 'chegar'],
    verificar: async (a) => {
      const loja = a.entidade ? a.entidade.ref : 'todas';
      if (loja !== 'todas' && loja !== 'correios') {
        // R25: primeiro o que a Casa já lê da loja (pedido registrado, leitura do app/site); o e-mail
        // da loja fica como reserva para quando não há pedido registrado.
        const chave = CHAVE_LOJA[loja];
        if (chave && entregasDaCasa(chave).length) return mudancaNasLojas(a, chave) || { mudou: false, resumo: 'sem mudança nas entregas registradas' };
        const dom = DOMINIOS[loja];
        return novasMensagens(a, `from:${dom} newer_than:30d`, (m) => /envi|entreg|cheg|saiu|rastre|atras|pedido|cancel/i.test(m.assunto || ''));
      }
      const lista = (estado.extras && estado.extras.encomendas) || [];
      const antes = new Set((a.dados && a.dados.cods) || []), base = !!(a.dados && a.dados.cods);
      a.dados = { ...(a.dados || {}), cods: lista.map((e) => e.cod) };
      const daLoja = mudancaNasLojas(a, null);
      if (daLoja) return daLoja;
      const novas = base ? lista.filter((e) => !antes.has(e.cod)) : [];
      const saiu = base ? [...antes].filter((c) => !lista.some((e) => e.cod === c)) : [];
      if (novas.length) return { mudou: true, relevante: true, chaveNovidade: 'n' + novas[0].cod, resumo: `encomenda nova na lista: ${novas[0].nome || novas[0].cod}` };
      if (saiu.length) return { mudou: true, relevante: true, chaveNovidade: 'e' + saiu[0], resumo: `encomenda ${saiu[0]} marcada como entregue` };
      return { mudou: false };
    } });
  proatividade.registrarVerificador({ nome: 'emails', tipo: 'emails', intervaloMin: 30, palavras: ['email', 'e-mail', 'caixa', 'remetente', 'nubank', 'banco'],
    verificar: async (a) => {
      const ref = a.entidade ? a.entidade.ref : AP.norm(a.assunto).replace(/e-?mails?\s+d[oa]s?\s+/, '');
      const dom = DOMINIOS[ref];
      const consulta = ref === 'importantes' ? 'is:important newer_than:7d' : dom ? `from:${dom} newer_than:14d` : `"${ref}" newer_than:14d`;
      const soResposta = a.condicao && a.condicao.tipo === 'resposta';
      return novasMensagens(a, consulta, (m) => !soResposta || /^(re|res|resp)\s*:/i.test(m.assunto || '') || !!m.thread);
    } });
  proatividade.registrarVerificador({ nome: 'protocolo', tipo: 'protocolo', intervaloMin: 60, palavras: ['portabilidade', 'protocolo', 'solicitacao'],
    verificar: async (a) => novasMensagens(a, `"${(a.entidade && a.entidade.ref) || 'protocolo'}" newer_than:30d`) });
  proatividade.registrarVerificador({ nome: 'faturas', tipo: 'fatura', intervaloMin: 180, palavras: ['fatura'],
    verificar: async (a) => {
      const sF = require('./financeiro-assistente').situacaoFinanceira({ contas: contas() });
      if (!sF || sF.status === 'indisponivel' || !(sF.atualizacao && sF.atualizacao.faturas && sF.atualizacao.faturas.lidoEm)) return semFonte('faturas ainda não lidas do banco' + (sF && sF.atualizacao && sF.atualizacao.falhas.length ? ': ' + sF.atualizacao.falhas.join('; ') : ''));
      const ref = a.entidade ? a.entidade.ref : 'todas';
      const doCartao = (f) => ref === 'todas' || AP.norm(f.cartao).includes(ref);
      const fechadas = sF.faturas.filter((f) => doCartao(f) && (f.estado === 'fechada' || f.estado === 'vencida'));
      const base = !!(a.dados && a.dados.fechadas);
      const antes = new Set((a.dados && a.dados.fechadas) || []);
      const ids = fechadas.map((f) => f.cartao + '|' + f.vence);
      a.dados = { fechadas: ids };
      const nova = base ? fechadas.find((f, i) => !antes.has(ids[i])) : null;
      if (nova) return { mudou: true, relevante: true, chaveNovidade: 'f' + nova.cartao + nova.vence, resumo: `a fatura ${nova.cartao} fechou em R$ ${Number(nova.total || nova.valor).toFixed(2).replace('.', ',')}, vence ${String(nova.vence).slice(8, 10)}/${String(nova.vence).slice(5, 7)}` };
      return { mudou: false };
    } });
  proatividade.registrarVerificador({ nome: 'compromissos', palavras: ['compromisso', 'agenda', 'reuniao', 'consulta', 'prazo', 'aniversario'],
    verificar: async (a) => {
      const itens = (estado.compromissos && estado.compromissos.itens) || [];
      const alvo = String(a.assunto || '').toLowerCase();
      const rel = itens.filter((i) => alvo.split(' ').some((p) => p.length > 3 && String(i.texto || '').toLowerCase().includes(p)));
      const h = rel.map((i) => [i.quando, i.texto].join('~')).join('|');
      const antes = a.dados && a.dados.h;
      a.dados = { h };
      const proximo = rel.find((i) => i.quando && new Date(i.quando).getTime() - Date.now() < 24 * 3600000);
      if (proximo) return { atingido: true, resumo: `chegou a hora: ${String(proximo.texto).slice(0, 60)}` };
      if (antes == null) return { mudou: false };
      return h !== antes ? { mudou: true, resumo: 'os compromissos desse assunto mudaram' } : { mudou: false };
    } });
  proatividade.registrarVerificador({ nome: 'estoque', tipo: 'estoque', intervaloMin: 60, palavras: ['estoque', 'falta de', 'acabar', 'produto do estoque'],
    verificar: async (a) => {
      if (!extras() || !extras().listaEstoque) return semFonte('estoque indisponível');
      const itens = extras().listaEstoque();
      const ref = a.entidade ? a.entidade.ref : AP.norm(a.assunto);
      const alvo = ref === 'todos' ? itens : itens.filter((x) => AP.norm(x.nome) === ref || AP.itemDoEstoque(ref, [x]));
      const baixos = alvo.filter((x) => ['acabou', 'acabando', 'pouco'].includes(x.estado)).map((x) => x.nome + '|' + x.estado);
      const base = !!(a.dados && a.dados.baixos);
      const antes = new Set((a.dados && a.dados.baixos) || []);
      a.dados = { baixos };
      const novos = base ? baixos.filter((b) => !antes.has(b)) : [];
      if (!novos.length) return { mudou: false };
      const [nome, est] = novos[0].split('|');
      return { mudou: true, relevante: true, chaveNovidade: 'x' + novos[0] + '|' + dia(), resumo: novos.length > 1 ? `${novos.length} itens mudaram: ${novos.map((n) => n.replace('|', ' ')).join(', ')}` : `${nome} ${est === 'acabou' ? 'acabou' : 'está acabando'}` };
    } });
}

module.exports = { registrarVerificadores, precoNaCasa };
