// Foto de produto no mercado: identifica o produto e o preço que você viu, procura na internet (inclusive
// compra em quantidade: kits, atacado, fardos) e passa a vigiar. Avisa quando achar mais barato por unidade/kg/L.
// A ponte NUNCA compra: só compara e manda o link.
//
// Comandos no grupo "Meu":
//   foto do produto com legenda "mercado" (ou "produto", "mais barato", "vigia")  →  identifica e pesquisa
//   produto N <nome>  informa o nome quando a foto não mostrava
//   preço 12,90        informa o preço quando a foto não mostrava
//   produtos           lista o que está sendo vigiado;  busca produto N  pesquisa de novo agora
//   produto <nome> <qtd><kg|g|l|ml|un> <preço>   sem foto: ex. produto racao special cat 15kg 189,90
//   tira produto N     para de vigiar
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash } = require('node:crypto');
// A mesma página que o vigia de links usa: serve para confirmar se a oferta anunciada ainda existe.
const { buscarPagina, extrairPreco } = require('./extras');

const SIS_FOTO = `Você identifica produtos de supermercado em fotos (embalagem, prateleira, etiqueta de preço). Responda SÓ com JSON:
{"produto":"nome genérico + tipo, ex.: Ração para gatos castrados","marca":"...","quantidade":15,"unidade":"kg|g|L|ml|un","preco":null,"observacao":""}
"quantidade" e "unidade" são do conteúdo da embalagem (ex.: 15 kg; 12 un; 500 ml). "preco" é o preço em reais que aparece na etiqueta/foto (número, ou null se não aparecer). Frases promocionais como "Leve 100, pague 90" não são nome nem preço em reais. Se não der para identificar o nome, use "produto":null e preencha os demais campos legíveis. Se a foto claramente não mostrar um produto, responda {"ehProduto":false}. Não invente: use null no que não estiver legível.`;

const SIS_BUSCA = `Você pesquisa preços na internet no Brasil para uma pessoa em Rio do Sul, SC. Use WebSearch e WebFetch. Prefira o MESMO produto (mesma marca e tipo), mas pode trazer produto SIMILAR quando o preço por unidade for menor: mesma categoria (ex.: ração para gatos castrados), outra marca ou embalagem de tamanho próximo — entre metade e o dobro do tamanho de referência (ex.: referência 15 kg aceita 10 kg ou 12 kg). NÃO traga coisa muito diferente (outro tipo de produto, outro animal, tamanho fora dessa faixa).
Responda SÓ com JSON: {"ofertas":[{"loja":"...","titulo":"...","preco_total":0,"quantidade_total":0,"unidade":"kg|L|un","preco_unit":0,"link":"https://...","similar":false,"obs":"ex.: kit 2 pacotes; frete grátis acima de R$ X"}]}
Regras: no máximo 5 ofertas, só com link real que você abriu ou viu nos resultados e preço que apareceu de fato (nunca invente preço nem link); converta tudo para preço por kg, por L ou por unidade ("preco_unit" = preco_total / quantidade_total, na unidade indicada); "similar":true somente quando NÃO for o mesmo produto/marca ou o tamanho for diferente do de referência; ordene da mais barata por unidade para a mais cara; não inclua o frete se não souber. Se não achar nada confiável, {"ofertas":[]}.`;

const SIS_NOTA = `Você lê notas fiscais e cupons de compras (supermercado, pet shop, farmácia, material de construção, posto) em foto ou PDF. Responda SÓ com JSON:
{"loja":"nome","data":"dd/mm/aaaa ou null","total":0,"itens":[{"nome":"nome legível do produto","qtd":1,"un":"un|kg|g|L|ml","preco_total":0,"categoria":"mercado|gatos|carro|construção|saúde|combustível|casa e contas|outros","pacote_qtd":0,"pacote_un":"kg|g|L|ml|un"}]}
"preco_total" é o valor pago pelo item (quantidade x preço). "categoria": mercado = alimentos, bebidas, limpeza e higiene; gatos = ração, areia e produtos de pet; carro = peças, óleo, pneus; construção = material de obra. "pacote_qtd"/"pacote_un" = o tamanho da embalagem se estiver no nome (ex.: ÓLEO SOYA 900ML → 900 e ml); senão 0. Não invente itens nem valores: o que não for legível, omita. "total" é o valor total da nota.`;

function criarMercado({ estado, salvarEstado, claude, enviar, perguntar = async () => false, adicionarGasto = () => {}, aoComprar = () => {}, log = () => {}, opcaoChat = () => false, consultarPagina = buscarPagina, buscarNosApps = null, links = null }) {
  const M = (estado.mercadoProd = estado.mercadoProd || {});
  M.itens = M.itens || []; M.seq = M.seq || 0; M.compras = M.compras || []; M.notas = M.notas || [];
  M.fotosPend = M.fotosPend || []; M.fotoSeq = M.fotoSeq || 0; M.fotosRespondidas = M.fotosRespondidas || [];
  const brl = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
  /**
   * Número do jeito brasileiro: "1.234,56" = 1234,56; "12,90" = 12,90; "12.90" = 12,90 (ponto decimal,
   * comum no teclado numérico e nas legendas); "1.299" = 1299 (ponto de milhar). Antes todo ponto sumia,
   * então "12.90" virava 1290 (100 vezes) e "1.299" ficava 1299 só por sorte.
   */
  const num = (s) => {
    const t = String(s == null ? '' : s).replace(/[^\d.,-]/g, '');
    if (!t) return NaN;
    if (t.includes(',')) return Number(t.replace(/\./g, '').replace(',', '.'));
    const p = t.split('.');
    const milhar = p.length > 2 || (p.length === 2 && p[1].length === 3);
    return Number(milhar ? t.replace(/\./g, '') : t);
  };
  const textoCurto = (linhas) => [...linhas.map((linha) => linha.replace(/\s*[\r\n]+\s*/g, ' ').trim()), 'Detalhes completos no painel.'].join('\n');
  const ofertaCurta = (o) => o.lojaApp && !o.link ? `${o.loja}${o.similar ? ' (similar)' : ''}: ${brl(o.preco_unit)}/${o.unidade}, no app (${String(o.titulo || '').slice(0, 60)})`
    : o.lojaApp ? `${o.loja}${o.similar ? ' (similar)' : ''}: *${brl(o.preco_unit)}/${o.unidade}* (${String(o.titulo || '').slice(0, 60)})\n${require('./links-compra').ROTULO_TIPO[o.tipoLink] || 'link da busca na loja'}: ${o.link}`
    : `${o.loja}${o.similar ? ' (similar)' : ''}: *${brl(o.preco_unit)}/${o.unidade}* — ${o.link}`;

  const paraBase = (qtd, un) => {
    const u = String(un || '').toLowerCase();
    if (u === 'g') return { q: qtd / 1000, un: 'kg' };
    if (u === 'ml') return { q: qtd / 1000, un: 'L' };
    if (u === 'kg' || u === 'l') return { q: qtd, un: u === 'l' ? 'L' : 'kg' };
    return { q: qtd, un: 'un' };
  };
  function lerJson(txt) {
    const i = txt.indexOf('{'), f = txt.lastIndexOf('}');
    if (i < 0 || f < i) throw new Error('resposta sem JSON');
    return JSON.parse(txt.slice(i, f + 1));
  }

  async function lerFoto(m, legenda) {
    const media = await m.downloadMedia();
    if (!media || !media.data) throw new Error('não consegui baixar a foto');
    const ext = (String(media.mimetype || '').split('/')[1] || 'jpg').split(';')[0].replace('jpeg', 'jpg');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-prod-'));
    const arq = path.join(pasta, `produto.${ext}`);
    try {
      fs.writeFileSync(arq, Buffer.from(media.data, 'base64'));
      return lerJson(await claude('fundo', `Leia a foto ${arq} com a ferramenta Read.${legenda ? ` Legenda do dono: ${legenda}` : ''}`, SIS_FOTO, { ferramentas: 'Read', pasta }));
    } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
  }

  /** Melhor preço lido nos apps das lojas vira a oferta do item (lida agora, então já conferida). */
  function guardarDoApp(item, resultado) {
    const p = resultado?.melhor;
    const ref = paraBase(item.qtd, item.un);
    const m = p && require('./medida-preco').lerMedida(p.produto);
    const q = m?.base === 'g' && ref.un === 'kg' || m?.base === 'ml' && ref.un === 'L' ? m.qtd / 1000
      : ref.un === 'un' ? (m?.pacote || 1) : 0;
    item.ultimoCheck = Date.now();
    // o app não mostra a URL: o link é o do produto, se o app deu um, senão a busca da loja com o título exato
    const l = p ? require('./links-compra').linkDoProduto(p.loja, p) : null;
    item.ofertas = p && q > 0 ? [{
      loja: require('./marketplaces/apps-leitores').NOMES[p.loja]?.nome || p.loja,
      titulo: p.produto, preco_total: p.preco, preco_unit: p.preco / q, quantidade_total: q, unidade: ref.un,
      similar: Math.abs(q - ref.q) > 0.001, lojaApp: p.loja, obs: 'Preço lido no app', link: l?.link || '', tipoLink: l?.tipo || null, conferido: Date.now(),
    }] : [];
    return item.ofertas;
  }
  /**
   * A leitura automática das lojas (apps-casa) já procurou este produto: guarda o preço no item
   * acompanhado e confere o preço-alvo, sem abrir os apps de novo. Antes isso vinha da rotina de 30 min.
   */
  function receberDosApps(nome, resultado) {
    const k = norm(nome);
    const alvos = M.itens.filter((i) => !i.pausado && norm(i.nome) === k && !buscas.has(i));
    if (!alvos.length || (!resultado?.responderam && !resultado?.melhor)) return 0;
    for (const i of alvos) {
      guardarDoApp(i, resultado);
      i.busca = { ...(i.busca || {}), sucesso: Date.now(), erro: '', proxima: Date.now() + diaMs };
      if (i.alvo > 0) avisarPreco(i).catch((e) => log(`! aviso mercado ${i.id}: ${e.message}`));
    }
    salvarEstado();
    return alvos.length;
  }

  async function buscar(item) {
    if (buscarNosApps) {
      const resultado = await buscarNosApps(item);
      if (!resultado?.responderam && !resultado?.melhor) throw new Error('Os apps das lojas não responderam');
      return guardarDoApp(item, resultado);
    }
    const alvo = `${item.nome}${item.marca ? ` ${item.marca}` : ''} ${item.qtd} ${item.un}`;
    const r = lerJson(await claude('fundo', `Produto: ${alvo}. ${item.pago > 0 ? `Preço visto no mercado: ${brl(item.pago)} (${brl(item.pagoUnit)} por ${item.base}).` : 'Ele ainda não disse quanto paga.'} Ache ofertas online, inclusive em quantidade. Informe "preco_unit" SEMPRE em R$ por ${item.base} e "unidade":"${item.base}" (converta embalagens: ex. 900 ml = 0,9 L). O "link" deve ser a página do ANÚNCIO/produto, nunca página de busca ou lista.`, SIS_BUSCA, { ferramentas: 'WebSearch,WebFetch', timeoutMs: 6 * 60000 }));
    const vieram = (Array.isArray(r.ofertas) ? r.ofertas : []).filter(Boolean);
    // Referência de tamanho (base): produto de 15 kg aceita similar de 10 a 12 kg, mas não de 1 kg nem 40 kg.
    const ref = paraBase(Number(item.qtd) || 1, item.un);
    const base = ref.un;
    const of = [];
    for (const o of vieram) {
      const link = String(o.link || '');
      if (!/^https:\/\//i.test(link) || /\/(busca|search|s\?|lista)|lista\.mercadolivre|[?&](q|k|keyword)=/i.test(link)) continue;
      const un = String(o.unidade || '').toLowerCase();
      if (!['kg', 'g', 'l', 'ml', 'un'].includes(un)) continue;
      const total = Number(o.preco_total), unitario = Number(o.preco_unit);
      const quantidade = Number(o.quantidade_total) || total / unitario;
      const medida = paraBase(quantidade, un);
      if (medida.un !== base || !Number.isFinite(medida.q) || medida.q <= 0 || !Number.isFinite(total) || total <= 0) continue;
      const unit = total / medida.q;
      const temMedida = base !== 'un' || item.qtd > 1;
      if (temMedida && (medida.q < ref.q * 0.5 || medida.q > ref.q * 2)) continue;
      const similar = !!o.similar || (temMedida && Math.abs(medida.q - ref.q) > 0.001);
      if (similar && item.pagoUnit > 0 && unit >= item.pagoUnit) continue;
      of.push({
        loja: String(o.loja || 'Loja informada no anúncio').slice(0, 60), titulo: String(o.titulo || item.nome).slice(0, 110),
        preco_total: total, preco_unit: unit, quantidade_total: medida.q, unidade: base, link, similar, obs: String(o.obs || '').slice(0, 140),
      });
    }
    of.sort((a, b) => a.preco_unit - b.preco_unit);
    const distintas = of.filter((o, i) => of.findIndex((x) => x.loja === o.loja && Math.abs(x.preco_unit - o.preco_unit) < 0.005 && x.similar === o.similar) === i).slice(0, 5);
    item.ultimoCheck = Date.now(); item.ofertas = distintas;
    // quantas vieram e por que saíram: sem isso não dá para saber se o filtro está rigoroso demais
    item.filtro = { vieram: vieram.length, outraUnidade: vieram.filter((o) => paraBase(1, o.unidade).un !== base).length, ficaram: distintas.length };
    log(`mercado ${item.id}: vieram ${vieram.length}, ficaram ${distintas.length}, outra unidade ${item.filtro.outraUnidade}`);
    return distintas;
  }

  const diaMs = 24 * 3600000;
  const ENCERRADA = /schema\.org\/(?:OutOfStock|SoldOut|Discontinued)|(?:produto|item|anúncio)\s+(?:esgotado|indisponível)|(?:oferta|promoção)\s+(?:expirada|encerrada)|currently unavailable|out of stock|no longer available|página não encontrada/i;
  const buscas = new Map(), buscando = new Set(), verificacoes = new Map(), avisando = new Set();
  const alvoUnitario = (i) => i.alvo > 0 ? i.alvo / paraBase(i.qtd, i.un).q : 0;
  const limiteDeAviso = (i) => alvoUnitario(i) || (i.pagoUnit > 0 ? i.pagoUnit * 0.95 : 0);
  const noAlvo = (i, o) => i.alvo > 0 && o.preco_total <= i.alvo && o.preco_unit <= alvoUnitario(i);
  const recente = (o) => o.conferido > 0 && Date.now() - o.conferido < diaMs;
  // kit de várias embalagens (ex.: "kit 24 pacotes") contra um pacote só não é "X% mais barato": vai para conferir
  const KIT = /\bkit\b|\bc\/\s*\d+|\b\d+\s*(?:pacotes?|pcts?|fardos?|caixas?)\b|\bcom \d+ (?:pacotes?|unidades|embalagens)\b/i;
  const ehKit = (i, o) => KIT.test(String(o.titulo || '')) && !KIT.test(String(i.nome || ''));
  const estranha = (i, o) => (i.pagoUnit > 0 && o.preco_unit < i.pagoUnit * 0.4) || ehKit(i, o);
  const valida = (i, o) => Number.isFinite(o.preco_unit) && o.preco_unit > 0 && !o.expirada && !o.divergiu && !estranha(i, o);
  const mesmaEmbalagem = (i, o) => { const ref = paraBase(Number(i.qtd) || 1, i.un); if (ref.un === 'un' && !(Number(i.qtd) > 1)) return true; return Number(o.quantidade_total) > 0 && Math.abs(Number(o.quantidade_total) - ref.q) <= ref.q * 0.02; }; /* embalagem de outro tamanho fica à parte, fora da comparação */ const publicadas = (i) => (i.ofertas || []).filter((o) => !o.expirada && mesmaEmbalagem(i, o)).sort((a, b) => a.preco_unit - b.preco_unit); const outrasEmbalagens = (i) => (i.ofertas || []).filter((o) => !o.expirada && !mesmaEmbalagem(i, o)).sort((a, b) => a.preco_unit - b.preco_unit);
  const preferida = (i) => {
    const of = publicadas(i), validas = of.filter((o) => valida(i, o));
    return validas.find((o) => recente(o) && noAlvo(i, o)) || validas[0] || of[0];
  };
  const motivo = (e) => { const t = String((e && e.message) || e); if (buscarNosApps) return 'os apps das lojas não responderam'; return (e && e.limiteUso) || /limit/i.test(t) ? 'o Claude chegou no limite de uso' : /authenticat|oauth|login/i.test(t) ? 'o Claude precisa de novo login' : /tempo|timeout|demor/i.test(t) ? 'a pesquisa demorou demais' : /JSON/i.test(t) ? 'a resposta veio incompleta' : 'deu um erro na pesquisa'; };

  function registrarPrecos(item, ofertas) {
    const corte = Date.now() - 90 * diaMs;
    const historico = (item.historicoPrecos || []).filter((o) => o.em >= corte);
    const salvos = new Map(historico.map((o) => [o.id + ':' + o.dia, o]));
    for (const o of ofertas) {
      if (!valida(item, o) || !recente(o)) continue;
      const id = createHash('sha256').update(JSON.stringify([o.link, o.quantidade_total, o.unidade, o.similar])).digest('hex').slice(0, 20);
      const dia = require('./saude').dia(o.conferido);
      salvos.set(id + ':' + dia, {
        id, dia, em: o.conferido, loja: o.loja, titulo: o.titulo, unidade: o.unidade,
        centavos: Math.round(o.preco_total * 100), unitario: o.preco_unit, similar: o.similar,
      });
    }
    item.historicoPrecos = [...salvos.values()].sort((a, b) => a.em - b.em).slice(-120);
  }

  function conferirLinks(item) {
    const of = item.ofertas;
    const conferir = [...of].sort((a, b) => Number(valida(item, b)) - Number(valida(item, a))).slice(0, 3);
    if (!conferir.length) return Promise.resolve();
    const trabalho = Promise.all(conferir.map(async (o) => {
      try {
        const html = String(await consultarPagina(o.link, 1, 4500) || '');
        if (ENCERRADA.test(html.slice(0, 400000))) return { ...o, expirada: true };
        const preco = extrairPreco(html);
        if (!(preco > 0) || !(o.quantidade_total > 0)) return o;
        if (Math.abs(preco / o.preco_total - 1) > 0.2) return { ...o, divergiu: true, conferido: 0 };
        return { ...o, preco_total: preco, preco_unit: preco / o.quantidade_total, conferido: Date.now(), divergiu: false };
      } catch { return o; }
    })).then((resultados) => {
      if (!M.itens.includes(item) || item.ofertas !== of) return;
      item.ofertas = of.map((o) => resultados[conferir.indexOf(o)] || o).filter((o) => !o.expirada);
      registrarPrecos(item, resultados);
      salvarEstado();
    }).finally(() => { if (verificacoes.get(item) === trabalho) verificacoes.delete(item); });
    verificacoes.set(item, trabalho);
    return trabalho;
  }

  let fila = Promise.resolve();
  /** Agenda uma busca por produto. Botão, comando e tarefa automática compartilham a mesma fila. */
  function procurar(item) {
    if (buscas.has(item)) return buscas.get(item);
    const trabalho = fila.then(async () => {
      if (!M.itens.includes(item)) return [];
      const b = (item.busca = item.busca || {});
      buscando.add(item);
      b.tentativa = Date.now();
      try {
        const of = await buscar(item);
        if (!M.itens.includes(item)) return [];
        b.sucesso = Date.now(); b.erro = ''; b.proxima = Date.now() + diaMs;
        if (!buscarNosApps) conferirLinks(item).catch((e) => log(`! conferir mercado ${item.id}: ${e.message}`));
        return of.sort((a, b) => Number(valida(item, b)) - Number(valida(item, a)) || a.preco_unit - b.preco_unit);
      } catch (e) {
        b.erro = motivo(e);
        b.proxima = e && e.limiteUso && Number(e.voltaEm) > Date.now() ? Number(e.voltaEm) : Date.now() + 4 * 3600000;
        if (!buscarNosApps && e?.limiteUso && item.ofertas?.length) conferirLinks(item).catch(() => {});
        throw e;
      } finally {
        buscando.delete(item);
        salvarEstado();
      }
    }).finally(() => buscas.delete(item));
    buscas.set(item, trabalho);
    fila = trabalho.catch(() => {});
    return trabalho;
  }

  async function avisarPreco(i) {
    if (!enviar || !limiteDeAviso(i) || i.busca?.erro || avisando.has(i)) return;
    avisando.add(i);
    try {
      await verificacoes.get(i);
      if (!M.itens.includes(i)) return;
      const o = publicadas(i).find((x) => valida(i, x) && recente(x) && (i.alvo > 0 ? noAlvo(i, x) : x.preco_unit <= limiteDeAviso(i)));
      if (!o) return;
      const chave = o.link + '|' + Math.round(o.preco_unit * 100);
      if (i.avisado === chave || i.avisado === o.link + o.preco_unit) return;
      const cab = i.alvo > 0 ? 'Atingiu o preço-alvo' : 'Achei mais barato';
      // o link vai salvo no painel (Casa › Links para comprar); a compra é do dono, no app da loja
      const salvo = links && o.lojaApp && o.link ? links.salvar({ pedido: i.nome, titulo: o.titulo, loja: o.lojaApp, preco: o.preco_total,
        unitario: { valor: o.preco_unit, rotulo: o.unidade }, tipo: o.tipoLink, link: o.link, origem: 'leitura automática' }) : null;
      const entrega = await enviar(`🛒 *${cab}* — ${i.nome}
• ${ofertaCurta(o)}
Confira o frete no anúncio.${salvo ? '\n' + require('./links-compra').FRASE_PAINEL : ''}`);
      if (entrega !== false && entrega !== 'mudo') { i.avisado = chave; salvarEstado(); }
    } finally { avisando.delete(i); }
  }
  const proximaDe = (i) => i.busca?.proxima || (i.ultimoCheck ? i.ultimoCheck + diaMs : 0);
  const quando = (ms) => { const d = new Date(ms), h = new Date(), dif = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(h).setHours(0, 0, 0, 0)) / 86400000); const hora = `${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`; return `${dif === 0 ? 'hoje' : dif === -1 ? 'ontem' : dif === 1 ? 'amanhã' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora}`; };
  function situacao(i) {
    const b = i.busca || {}, o = preferida(i);
    const certo = b.sucesso || (!i.busca && o ? i.ultimoCheck : 0); // itens de antes deste registro
    if (buscando.has(i) || buscas.keys().next().value === i) return { tipo: 'buscando', texto: 'Procurando agora…' };
    if (buscas.has(i)) return { tipo: 'fila', texto: 'Na fila de busca.' };
    const ultima = certo ? `Procurei ${quando(certo)}` : '';
    if (b.erro) return { tipo: 'falhou', texto: `Não consegui procurar: ${b.erro}. Retomando automaticamente ${quando(b.proxima)}.${ultima ? ` Última que deu certo: ${quando(certo)}.` : ''}` };
    if (!certo) return { tipo: 'nunca', texto: 'Ainda não procurei.' };
    if (!o && outrasEmbalagens(i).length) return { tipo: 'nada', texto: `${ultima}. Não achei a embalagem de ${String(i.qtd).replace('.', ',')} ${i.un}; ${outrasEmbalagens(i).length === 1 ? 'a oferta de outro tamanho fica' : 'as ofertas de outro tamanho ficam'} à parte, sem comparar.` }; if (!o || !(o.preco_unit > 0)) return { tipo: 'nada', texto: `${ultima} e não achei oferta confiável.` };

    const comparacao = require('./medida-preco').comparar(o.preco_total, o.titulo, i.pago, require('./medida-preco').medidaDoItem(i.nome, i.qtd, i.un));
    const achei = `${brl(o.preco_unit)} por ${o.unidade} em ${o.loja}`;
    if (ehKit(i, o)) return { tipo: 'conferir', texto: `${ultima}. Achei ${achei}, mas o anúncio é um kit com várias embalagens (${String(o.titulo || '').slice(0, 60)}): não dá para comparar com o pacote que você comprou.` };
    if (o.divergiu || estranha(i, o)) return { tipo: 'conferir', texto: `${ultima}. Achei ${achei}. Confira o preço e a embalagem no anúncio.` };
    if (noAlvo(i, o)) return { tipo: 'alvo', texto: `${ultima}. ${achei}. Atingiu o preço-alvo por ${i.base}.` };
    if (i.alvo > 0) return { tipo: 'acima', texto: `${ultima}. Achei ${achei}. O total do anúncio está acima do seu alvo ou equivale a uma embalagem mais cara.` };
    if (!(i.pagoUnit > 0) || !comparacao) return { tipo: 'achou', texto: `${ultima}. Melhor preço: ${achei}.` };
    const eco = comparacao.pct;
    return eco >= 5 ? { tipo: 'barato', texto: `${achei}, ${eco}% mais barato do que você pagou. ${ultima}.` } : { tipo: 'nada', texto: `${ultima}. Nada melhor do que você pagou (o mais perto foi ${achei}).` };
  }
  const listaPainel = () => M.itens.map((i) => {
    const o = preferida(i), estadoBusca = situacao(i);
    const resumir = (p) => ({ titulo: p.titulo, valor: p.preco_unit, unidade: p.unidade, loja: p.loja, total: p.preco_total, similar: p.similar, conferido: recente(p) ? p.conferido : 0,
      lojaApp: p.lojaApp || null, origemLeitura: p.lojaApp ? 'app' : 'historico_externo', legado: !p.lojaApp,
      lidoEm: Number.isFinite(p.conferido) ? p.conferido : 0,
      link: typeof p.link === 'string' && /^https:\/\//i.test(p.link) ? p.link : '' });
    const resultado = o ? resumir(o) : null;
    return { origem: 'produto', id: i.id, nome: i.nome, marca: i.marca, qtd: i.qtd, un: i.un, alvo: i.alvo || null, pausado: !!i.pausado,
      origemLeitura: o?.lojaApp ? 'app' : 'historico_externo', legado: !!o && !o.lojaApp,
      pago: i.pago > 0 ? `Você pagou ${brl(i.pago)}${i.base !== 'un' || i.qtd > 1 ? ` (${brl(i.pagoUnit)} por ${i.base})` : ''}` : '',
      link: resultado?.link || '', resultado,
      alternativas: publicadas(i).filter((p) => p !== o && valida(i, p)).slice(0, 3).map(resumir), outrasEmbalagens: outrasEmbalagens(i).slice(0, 3).map((p) => ({ ...resumir(p), quantidade: p.quantidade_total })),
      historicoPrecos: (i.historicoPrecos || []).slice(-15).reverse(),
      verificando: verificacoes.has(i), ultimaBusca: i.busca?.sucesso || i.ultimoCheck || 0, proximaBusca: i.busca?.proxima || 0, ...estadoBusca };
  });
  /** Agenda agora, sem mensagem no chat salvo quando foi definido um preço-alvo. */
  function procurarAgora(ids = null) {
    const l = M.itens.filter((i) => (!ids || ids.includes(i.id)) && !buscas.has(i));
    for (const i of l) procurar(i).then(() => i.alvo > 0 && avisarPreco(i)).catch((e) => log(`! mercado ${i.id}: ${e.message}`));
    return l.length;
  }
  function lerAlvo(valor) {
    const t = String(valor ?? '').trim();
    if (!t) return null;
    if (!/^\d+(?:[.,]\d{1,2})?$|^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(t)) return NaN;
    return num(t);
  }
  function definirAlvo(id, valor) {
    const item = M.itens.find((i) => i.id === Number(id));
    const alvo = lerAlvo(valor);
    if (!item || (alvo !== null && (!Number.isFinite(alvo) || alvo <= 0 || alvo > 100000))) return false;
    if (item.alvo !== alvo) { item.alvo = alvo; salvarEstado(); }
    if (alvo != null) avisarPreco(item).catch((e) => log(`! aviso mercado ${item.id}: ${e.message}`));
    return true;
  }
  /** Passa a acompanhar pelo nome, aproveitando a medida (incluindo unidades) quando ela foi escrita. */
  function acompanhar(nome, { alvo, marca = '', qtd = null, un = null } = {}) {
    const n = norm(nome);
    if (!n) return null;
    // Sem teto de produtos acompanhados (pedido do dono, 16/12): o que controla o ritmo é a fila de busca.
    let item = M.itens.find((i) => norm(i.nome) === n);
    const limite = lerAlvo(alvo);
    if (limite !== null && !(limite > 0 && limite <= 100000)) return null;
    const t = String(nome).match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|un(?:idades?)?)\b/i);
    const unidades = ['kg', 'g', 'l', 'ml', 'un'];
    const unidade = unidades.includes(String(un || '').toLowerCase()) ? String(un).toLowerCase() : t ? t[2].replace(/^un.*/i, 'un').toLowerCase() : 'un';
    const quantidade = Number(qtd) > 0 ? Number(qtd) : t ? Number(t[1].replace(',', '.')) : 1;
    item = item || criar({ produto: nome, quantidade, unidade, marca }, 0);
    if (alvo != null && alvo !== '') definirAlvo(item.id, alvo);
    procurarAgora([item.id]);
    return item;
  }
  /** Pausar/retomar a busca de preço de um produto acompanhado (o produto continua na lista). */
  function pausarProduto(id) {
    const i = M.itens.find((x) => x.id === Number(id));
    if (!i) return false;
    i.pausado = true; salvarEstado(); return true;
  }
  function retomarProduto(id) {
    const i = M.itens.find((x) => x.id === Number(id));
    if (!i) return false;
    delete i.pausado; i.proxima = 0; salvarEstado(); return true;
  }
  function editarProduto(id, entrada) {
    const i = M.itens.findIndex((x) => x.id === Number(id)), atual = M.itens[i];
    const campo = (x, max) => String(x ?? '').replace(/[\u0000-\u001f*_~\x60]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
    const nome = campo(entrada.nome, 80), marca = campo(entrada.marca, 40);
    const numero = String(entrada.qtd ?? '').trim();
    const qtd = /^\d+(?:[.,]\d{1,3})?$/.test(numero) ? Number(numero.replace(',', '.')) : NaN;
    const un = String(entrada.un || '').toLowerCase();
    if (!atual || !norm(nome) || !(qtd > 0 && qtd <= 100000) || !['kg', 'g', 'l', 'ml', 'un'].includes(un) || un === 'un' && !Number.isInteger(qtd)) return false;
    if (atual.nome === nome && (atual.marca || '') === marca && atual.qtd === qtd && String(atual.un).toLowerCase() === un) return true;
    // Renomear é no mesmo item (mesmo id), nunca cria outro; nome repetido confundiria a lista da Casa.
    if (M.itens.some((x) => x !== atual && norm(x.nome) === norm(nome))) return false;
    const medida = paraBase(qtd, un);
    // O objeto é trocado de propósito: qualquer busca em andamento terminou no item antigo e não
    // pode ressuscitar ofertas antigas na vigia renomeada. A busca nova começa do zero.
    const novo = { ...atual, nome, marca, qtd, un, base: medida.un, pagoUnit: (atual.pago || 0) / medida.q, ultimoCheck: 0, ofertas: [] };
    if (qtd === atual.qtd && un === atual.un && marca === (atual.marca || '')) novo.ofertas = atual.ofertas || [];
    delete novo.busca; delete novo.avisado; delete novo.filtro;
    M.itens[i] = novo;
    salvarEstado();
    procurarAgora([novo.id]);
    return true;
  }
  function parar(id) { const i = M.itens.find((x) => x.id === Number(id)); if (!i) return false; M.itens = M.itens.filter((x) => x !== i); salvarEstado(); return true; }
  /** A lista da Casa é uma só: quando o produto sai do estoque, a vigia de preço do mesmo nome sai junto. */
  function pararPorNome(nome) {
    const alvo = norm(nome);
    if (!alvo) return 0;
    const antes = M.itens.length;
    M.itens = M.itens.filter((i) => norm(i.nome) !== alvo);
    const n = antes - M.itens.length;
    if (n) salvarEstado();
    return n;
  }
  function textoOfertas(item, of, cab = '') {
    const validas = of.filter((o) => valida(item, o));
    const semOferta = validas.length === of.length
      ? `🔎 Não achei oferta confiável na internet para *${item.nome}* agora. Vou continuar vigiando.`
      : `🔎 Encontrei anúncios para *${item.nome}* que precisam de conferência no painel.`;
    of = validas;
    const resumo = `🔎 *${item.nome}*${item.pago > 0 ? ` — você viu ${brl(item.pago)} (${brl(item.pagoUnit)}/${item.base})` : ''}. Online:`;
    if (!opcaoChat('detalhes')) {
      const linhas = cab ? [cab] : [];
      if (!of.length) return textoCurto([...linhas, semOferta]);
      return textoCurto([...linhas, resumo, ...of.slice(0, cab ? 2 : 3).map((o) => `• ${ofertaCurta(o)}`)]);
    }
    if (!of.length) return cab + semOferta;
    const linhas = of.map((o) => {
      const dif = item.pagoUnit > 0 ? Math.round((1 - o.preco_unit / item.pagoUnit) * 100) : 0;
      return `• ${o.loja}${o.similar ? ' (similar)' : ''}: *${brl(o.preco_unit)}/${o.unidade}* (${dif > 0 ? `${dif}% mais barato` : dif < 0 ? `${-dif}% mais caro` : 'igual'}) — ${o.titulo}${o.obs ? ` _(${o.obs})_` : ''}\n  ${o.link}`;
    });
    return `${cab}${resumo}\n${linhas.join('\n')}\n_Preços de páginas da internet, confira o frete e o prazo antes de decidir. Eu não compro nada._`;
  }
  function criar(info, preco) {
    const b = paraBase(Number(info.quantidade) || 1, info.unidade);
    const item = { id: ++M.seq, nome: String(info.produto).slice(0, 80), marca: String(info.marca || '').slice(0, 40), qtd: Number(info.quantidade) || 1, un: info.unidade || 'un', base: b.un, pago: preco, pagoUnit: preco / (b.q || 1), criado: Date.now(), ultimoCheck: 0, ofertas: [] };
    M.itens.push(item); salvarEstado(); // nada é descartado para caber (pedido do dono, 16/12)
    return item;
  }

  /** Foto de produto: pede os dados que faltam ou salva e pesquisa. */
  async function registrarFoto(m, legenda = '', autorizado = () => true) {
    const msgId = m.id && m.id._serialized;
    const jaPerguntei = () => msgId && (M.fotosRespondidas.includes(msgId) || M.fotosPend.some((p) => p.msgId === msgId));
    if (!autorizado() || jaPerguntei()) return null;
    const info = await lerFoto(m, legenda);
    if (!autorizado() || jaPerguntei()) return null;
    if (!info || info.ehProduto === false) return '🛒 Não reconheci um produto nessa foto. Tente de perto, mostrando a embalagem e a etiqueta de preço.';
    // "R$ 12,90", "R$ 12.90" e "R$ 1.234,56": o milhar não pode ser cortado ("1.23" virava 1,23).
    const doTexto = (String(legenda).match(/(\d{1,3}(?:\.\d{3})+(?:,\d{2})|\d{1,4}(?:[.,]\d{2}))/) || [])[1];
    const preco = doTexto ? num(doTexto) : Number(info.preco);
    if (!String(info.produto || '').trim()) {
      const id = ++M.fotoSeq;
      M.fotosPend.push({ id, msgId, info, preco }); salvarEstado();
      return `Qual é o produto da foto ${id}? Responda *produto ${id} <nome>*`;
    }
    return registrarProduto(info, preco);
  }
  function registrarProduto(info, preco) {
    if (!(preco > 0)) {
      M.pendente = { info, em: Date.now() }; salvarEstado();
      return `🛒 Vi: *${info.produto}*${info.marca ? ` (${info.marca})` : ''}, ${info.quantidade || '?'} ${info.unidade || ''}. Não achei o preço na foto. Quanto custou? Responda *preço 12,90*.`;
    }
    return seguir(criar(info, preco));
  }
  async function seguir(item, emLote = false) {
    const salvo = `🛒 Salvei: *${item.nome}*${item.marca ? ` (${item.marca})` : ''}, ${item.qtd} ${item.un} por ${brl(item.pago)} (${brl(item.pagoUnit)}/${item.base}).`;
    const cab = opcaoChat('detalhes') ? `${salvo} Pesquisando na internet...\n` : `${salvo}\n`;
    try {
      const of = await procurar(item);
      if (emLote) { const melhor = of.find((o) => valida(item, o)); return `${salvo} ${melhor ? ofertaCurta(melhor) : 'Sem oferta confiável.'}`; }
      return textoOfertas(item, of, cab);
    } catch (e) {
      const erro = `⚠️ A pesquisa falhou (${e.message}); tento de novo depois.`;
      return emLote ? `${salvo} ${erro}` : cab + erro;
    }
  }

  async function tique() {
    const h = new Date().getHours();
    if (h < 9 || h >= 21) return;

    // Até 3 produtos por rodada: o S20 não pode ficar com o navegador ocupado o tempo todo.
    const fila = M.itens.filter((i) => !i.pausado && Date.now() >= proximaDe(i) && !buscas.has(i)).slice(0, 3);
    for (const item of fila) {
      try { await procurar(item); await avisarPreco(item); }
      catch (e) { log(`! mercado ${item.id}: ${e.message}`); }
    }
    // Uma entrega que falhou pode ser repetida enquanto a conferência do anúncio estiver recente.
    for (const i of M.itens) {
      if (i.pausado || fila.includes(i) || buscas.has(i)) continue;
      try { await avisarPreco(i); } catch (e) { log(`! aviso mercado ${i.id}: ${e.message}`); }
    }
  }

  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const parseData = (d) => { const m = String(d || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (!m) return null; const a = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return `${a}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`; };
  const chaveLoja = (x) => norm(x).replace(/[^a-z0-9]/g, '');
  const mesmaLoja = (a, b) => { const x = chaveLoja(a), y = chaveLoja(b); return x.length >= 3 && y.length >= 3 && (x.startsWith(y) || y.startsWith(x)); };
  const gastos = () => (estado.extras && estado.extras.gastos) || [];
  /** Compra do banco que já é esta nota: mesmo total, loja parecida e data perto (a nota pode ser do dia anterior). */
  function compraDoBanco(loja, dia, total) {
    return gastos().filter((g) => g && g.banco && g.pluggyId && !g.documento && !g.nota
      && Math.abs((Number(g.valor) || 0) - total) < 0.015 && Math.abs((new Date(g.dia) - new Date(dia)) / 86400000) <= 1 && mesmaLoja(g.estab || g.desc, loja))
      .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0))[0] || null;
  }
  /** O banco já mostrou essa compra estornada: a nota não volta a somar. */
  function compraCancelada(loja, dia, total) {
    const B = estado.banco || {};
    return [...(B.canceladas || []), ...(B.estornos || [])].some((c) => c && Math.abs(Number(c.valor) - total) < 0.015 && Math.abs((new Date(c.dia || c.data) - new Date(dia)) / 86400000) <= 60 && mesmaLoja(c.loja, loja));
  }
  /** A nota é o documento da compra que o banco já lançou: liga as duas pontas e divide o gasto pelas categorias da nota. */
  function vincularNotaACompra(g, porCat, chave, loja, total) {
    const vinculo = { tipo: 'nota', chave, auto: true, em: Date.now() };
    g.nota = true; g.documento = chave; g.documentoTotal = Math.round(total * 100) / 100; g.loja = String(loja || '').slice(0, 60); g.vinculo = vinculo;
    if (g.confirmado) return; // categoria escolhida à mão continua valendo
    const cats = Object.entries(porCat).filter(([, v]) => v > 0);
    if (!cats.length) return;
    const [primeira, ...resto] = cats;
    g.valor = Math.round(primeira[1] * 100) / 100; g.cat = primeira[0]; g.estab = g.estab || g.loja; g.desc = g.desc || g.estab; g.confirmado = true;
    for (const [cat, valor] of resto) {
      adicionarGasto(Math.round(valor * 100) / 100, cat, `nota ${g.loja}`.trim(), {
        dia: g.dia, nota: true, documento: chave, documentoTotal: g.documentoTotal, loja: g.loja,
        banco: true, pluggyId: g.pluggyId, confirmado: true, vinculo: { ...vinculo },
      });
    }
  }

  /** Foto (ou PDF) de nota fiscal/cupom: lança os gastos por categoria, guarda os itens e oferece vigiar preços. */
  async function registrarNota(m, legenda = '', autorizado = () => true) {
    const media = await m.downloadMedia();
    if (!media || !media.data) throw new Error('não consegui baixar a nota');
    const ext = (String(media.mimetype || '').split('/')[1] || 'jpg').split(';')[0].replace('jpeg', 'jpg');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-nota-'));
    const arq = path.join(pasta, `nota.${ext}`);
    let j;
    try {
      fs.writeFileSync(arq, Buffer.from(media.data, 'base64'));
      j = lerJson(await claude('sonnet', `Leia a nota ${arq} com a ferramenta Read.${legenda ? ` Legenda do dono: ${legenda}` : ''}`, SIS_NOTA, { ferramentas: 'Read', pasta, timeoutMs: 5 * 60000 }));
    } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
    if (!autorizado()) return null;
    const itens = (Array.isArray(j.itens) ? j.itens : []).filter((x) => x && x.nome && Number(x.preco_total) > 0);
    if (!itens.length) return '🧾 Não consegui ler itens nessa nota. Tente uma foto mais de perto e reta, com a nota toda no quadro.';
    const dia = parseData(j.data) || new Date().toISOString().slice(0, 10);
    const total = Number(j.total) || itens.reduce((a, x) => a + Number(x.preco_total), 0);
    // f04/UX55: com número ou chave de acesso lido na nota, a identidade da nota é ela (duas notas da mesma loja, dia e total não se confundem).
    // Sem número a chave antiga (loja|dia|total) continua valendo e a nota fica registrada como pendente de identificação.
    const idNota = String(j.chave_acesso || j.chaveAcesso || j.numero || '').replace(/[\s.\-/]/g, '');
    const chaveAntiga = `${norm(j.loja)}|${dia}|${total.toFixed(2)}`;
    const chave = idNota.length >= 4 ? `${chaveAntiga}|nf:${idNota}` : chaveAntiga; // 4º trecho: quem lê loja|dia|total por posição continua lendo
    if (chave === chaveAntiga && !(M.notasSemNumero || []).includes(chave)) M.notasSemNumero = [...(M.notasSemNumero || []), chave].slice(-100);
    const nomeLoja = j.loja ? require('./casa-produtos').apelidoLoja(estado, j.loja) : ''; // A9: só na mensagem; a nota guarda o nome lido
    // nota já gravada pelo código antigo (só loja|dia|total, sem o número) também conta como lançada
    if (M.notas.includes(chave) || (chave !== chaveAntiga && M.notas.includes(chaveAntiga))) return `🧾 Essa nota (${nomeLoja || 'sem nome'}, ${brl(total)}) já foi lançada antes. Não somei de novo.`;
    // A compra pode já ter chegado pelo banco: a nota é o documento dela, não um gasto novo.
    const compra = compraDoBanco(j.loja, dia, total);
    if (!compra && compraCancelada(j.loja, dia, total)) {
      M.notas.push(chave); M.notas = M.notas.slice(-300); salvarEstado();
      return `🧾 *${nomeLoja || 'Nota'}* (${dia.split('-').reverse().join('/')}): ${brl(total)}. O banco já mostrou essa compra estornada; não somei de novo.`;
    }
    M.notas.push(chave); M.notas = M.notas.slice(-300);
    const porCat = {};
    for (const x of itens) { const c = String(x.categoria || 'mercado').trim().toLowerCase(); porCat[c] = (porCat[c] || 0) + Number(x.preco_total); }
    if (compra) vincularNotaACompra(compra, porCat, chave, j.loja, total);
    const amarrada = !!compra;
    if (!compra) for (const [c, v] of Object.entries(porCat)) adicionarGasto(Math.round(v * 100) / 100, c, `nota ${j.loja || ''}`.trim(), { dia, nota: true, documento: chave, documentoTotal: Math.round(total * 100) / 100, loja: String(j.loja || '').slice(0, 60) });
    for (const x of itens) M.compras.push({ dia, loja: j.loja || '', nota: chave, nome: String(x.nome).slice(0, 80), qtd: Number(x.qtd) || 1, un: x.un || 'un', total: Number(x.preco_total), cat: x.categoria || 'mercado', pacote_qtd: Number(x.pacote_qtd) || 0, pacote_un: x.pacote_un || '' });
    M.compras = M.compras.slice(-2500);
    M.notaPend = itens.slice().sort((a, b) => b.preco_total - a.preco_total).slice(0, 12);
    aoComprar(itens.map((x) => String(x.nome)));
    salvarEstado();
    const resumo = `🧾 *${nomeLoja || 'Nota'}* (${dia.split('-').reverse().join('/')}): ${brl(total)}, ${itens.length} itens.`;
    const feito = amarrada ? 'Essa compra já estava lançada pelo banco; liguei a nota a ela e não somei de novo.' : 'Lancei nos gastos do mês.';
    const lista = M.notaPend.map((x, i) => `${i + 1}. ${x.nome} — ${brl(x.preco_total)}`);
    if (M.notaPend.length) perguntar(`Vigiar preço na internet? ${M.notaPend.slice(0, 3).map((x, i) => `${i + 1} ${String(x.nome).slice(0, 25)}`).join(', ')}`, [...M.notaPend.slice(0, 3).map((_, i) => `Vigiar item ${i + 1}`), 'Não vigiar']).catch(() => false);
    if (!opcaoChat('detalhes')) return textoCurto([`${resumo} ${feito}`, ...lista.slice(0, 2), 'Para vigiar o preço, responda *vigiar 1*.']);
    return `${resumo}\n${Object.entries(porCat).map(([c, v]) => `• ${c}: ${brl(v)}`).join('\n')}\n${feito}\n\nMaiores itens (para vigiar preço na internet, responda *vigiar 1 3*):\n${lista.join('\n')}`;
  }
  async function vigiarDaNota(nums) {
    const detalhes = opcaoChat('detalhes');
    const out = [];
    for (const n of nums.slice(0, 3)) {
      const x = (M.notaPend || [])[n - 1];
      if (!x) { out.push(`Não achei o item ${n}.`); continue; }
      const comprado = Number(x.qtd) || 1;
      // A nota traz duas quantidades diferentes: "qtd" = quanto comprou e "pacote_qtd" = tamanho da embalagem.
      // Sem embalagem, "qtd" é o quanto comprou: o preço pago é o total do item (dividir de novo aqui fazia o
      // preço por unidade sair pela metade: 2 kg por 10,00 aparecia como 2,50/kg em vez de 5,00/kg).
      const temPacote = Number(x.pacote_qtd) > 0;
      const pq = temPacote ? { q: Number(x.pacote_qtd), un: x.pacote_un } : { q: comprado, un: x.un || 'un' };
      const pago = temPacote ? Number(x.preco_total) / comprado : Number(x.preco_total);
      const item = criar({ produto: x.nome, quantidade: pq.q, unidade: pq.un }, pago);
      out.push(await seguir(item, !detalhes));
    }
    return detalhes ? out.join('\n\n') : textoCurto(out);
  }
  /** O que mais compra: 90 dias por gasto e 30 dias por frequência. */
  function relatorioMercado() {
    const corte = new Date(); const hoje = corte.toISOString().slice(0, 10);
    corte.setUTCDate(corte.getUTCDate() - 30); const c30 = corte.toISOString().slice(0, 10);
    corte.setUTCDate(corte.getUTCDate() - 60); const c90 = corte.toISOString().slice(0, 10);
    const por = new Map();
    for (const c of M.compras) {
      if (!c || !(c.dia >= c90)) continue;
      const k = norm(c.nome); if (!k) continue;
      const e = por.get(k) || { nome: c.nome, n: 0, total: 0, n30: 0 };
      e.n++; e.total += c.total;
      if (c.dia >= c30 && c.dia <= hoje) e.n30++;
      por.set(k, e);
    }
    const itens = [...por.values()];
    const top = itens.slice().sort((a, b) => b.total - a.total).slice(0, 5);
    const frequentes = itens.filter((e) => e.n30).sort((a, b) => b.n30 - a.n30).slice(0, 3);
    const linhas = [];
    if (top.length) linhas.push(`🛒 O que mais compra (90 dias, das notas): ${top.map((e) => `${e.nome} (${e.n}x, ${brl(e.total)})`).join('; ')}`);
    if (frequentes.length) linhas.push(`🛒 Mais comprados (30 dias): ${frequentes.map((e) => `${e.nome} (${e.n30}x)`).join('; ')}`);
    return linhas.join('\n');
  }

  async function comando(t, bruto = t) {
    let m;
    if ((m = t.match(/^vigiar\s+((?:\d+\s*)+)$/)) && M.notaPend) return vigiarDaNota(m[1].trim().split(/\s+/).map(Number));
    // sem foto: "produto ração special cat 15kg 189,90"
    if ((m = t.match(/^produto\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml|un)\s+(?:r\$\s*)?(\d{1,5}[.,]\d{2})$/))) {
      return seguir(criar({ produto: m[1], quantidade: num(m[2]), unidade: m[3] }, num(m[4])));
    }
    if ((m = t.match(/^produto\s+(\d+)\s+(.+)$/))) {
      const p = M.fotosPend.find((x) => x.id === Number(m[1]));
      if (!p) return `Não achei a foto ${m[1]} pendente.`;
      const original = String(bruto).trim().match(/^produto\s+\d+\s+(.+)$/i);
      M.fotosPend = M.fotosPend.filter((x) => x !== p);
      if (p.msgId) M.fotosRespondidas = [...M.fotosRespondidas, p.msgId].slice(-100);
      return registrarProduto({ ...p.info, produto: original ? original[1] : m[2] }, p.preco);
    }
    if ((m = t.match(/^preco\s+(?:r\$?\s*)?(\d{1,5}(?:[.,]\d{1,2})?)$/)) && M.pendente && Date.now() - M.pendente.em < 6 * 3600000) {
      const { info } = M.pendente; delete M.pendente;
      return seguir(criar(info, num(m[1])));
    }
    if (/^(produtos|meus produtos|mercado)$/.test(t)) {
      if (!M.itens.length) return '🛒 Nenhum produto vigiado. Tire uma foto do produto no mercado e mande com a legenda "mercado".';
      return `🛒 Produtos vigiados (pesquiso 1x por dia):\n${M.itens.map((i) => `${i.pausado ? '⏸ ' : ''}${i.id}. ${i.nome} ${i.pago > 0 ? `— viu ${brl(i.pago)} (${brl(i.pagoUnit)}/${i.base})` : ''}${i.ofertas && i.ofertas[0] ? `; melhor achado ${brl(i.ofertas[0].preco_unit)}/${i.ofertas[0].unidade} em ${i.ofertas[0].loja}` : ''}${i.pausado ? ' (busca pausada)' : ''}`).join('\n')}\nPausar: *pausar produto N* · Retomar: *retomar produto N* · Parar: *tira produto N*`;
    }
    if ((m = t.match(/^pausar\s+(?:a\s+busca\s+(?:de|do)\s+)?produto\s+(\d+)$/))) {
      return pausarProduto(m[1]) ? `⏸️ Pausou a busca do produto ${m[1]}. Ele continua na lista.` : null;
    }
    if ((m = t.match(/^retomar\s+(?:a\s+busca\s+(?:de|do)\s+)?produto\s+(\d+)$/))) {
      return retomarProduto(m[1]) ? `▶️ Retomou a busca do produto ${m[1]}.` : null;
    }
    if ((m = t.match(/^(?:tira|remove|apaga)\s+produto\s+(\d+)$/))) {
      const i = M.itens.find((x) => x.id === Number(m[1]));
      if (!i) return null;
      M.itens = M.itens.filter((x) => x !== i); salvarEstado(); return `🗑️ Parei de vigiar *${i.nome}*.`;
    }
    if ((m = t.match(/^(?:busca|pesquisa)\s+produto\s+(\d+)$/))) {
      const i = M.itens.find((x) => x.id === Number(m[1]));
      if (!i) return null;
      return textoOfertas(i, await procurar(i));
    }
    return null;
  }
  return { comando, lerFoto, registrarFoto, registrarNota, relatorioMercado, tique, receberDosApps, listaPainel, procurarAgora, acompanhar, definirAlvo, editarProduto, parar, pararPorNome, pausarProduto, retomarProduto };
}
module.exports = { criarMercado };
