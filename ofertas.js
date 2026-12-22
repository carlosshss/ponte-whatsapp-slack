// Ofertas de mercado monitoradas pelos grupos do WhatsApp.
// O grupos.js já grava todas as mensagens de grupo em grupos/AAAA-MM-DD.jsonl; aqui a gente
// relê o que veio dos grupos de mercado (Fort, Brasil Atacadista, Catarinão...), extrai
// produto + preço, guarda o histórico e avisa quando algo que está acabando aparece em oferta.
//
// Config (config.json, opcional):
//   "mercados": [{"loja":"Fort Atacadista","nomes":["fort atacadista","fort"]}, ...]
// Sem config, usa os três mercados padrão.
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');
const { dia } = require('./saude');
const { spawn, execFile } = require('child_process');

/** Prepara a imagem para o OCR: cinza, 2× e binarização. Folheto colorido confunde o Tesseract. */
function prepararParaOcr(caminho, timeoutMs = 120000) {
  const saida = String(caminho).replace(/\.(png|jpe?g|webp)$/i, '') + '.ocr.png';
  return new Promise((ok) => {
    if (!/\.(png|jpe?g|webp)$/i.test(String(caminho))) return ok(caminho);
    execFile('proot-distro', ['login', 'ubuntu', '--', 'magick', caminho, '-colorspace', 'Gray', '-resize', '200%', '-sharpen', '0x1', '-threshold', '65%', saida], { timeout: timeoutMs, windowsHide: true }, (e) => {
      ok(!e && fs.existsSync(saida) ? saida : caminho);
    });
  });
}

/** OCR local (Tesseract no Ubuntu do proot): lê a imagem e devolve o texto. Sem IA, sem custo. */
function lerOcr(caminho, timeoutMs = 120000, psm = null) {
  return new Promise((ok, falha) => {
    const args = ['login', 'ubuntu', '--', 'tesseract', caminho, 'stdout', '-l', 'por'];
    if (psm) args.push('--psm', String(psm));
    const p = spawn('proot-distro', args, { windowsHide: true });
    let out = '', err = '', fim = false;
    const t = setTimeout(() => { if (!fim) { fim = true; try { p.kill(); } catch { /* já foi */ } falha(new Error('OCR demorou demais')); } }, timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { if (!fim) { fim = true; clearTimeout(t); falha(e); } });
    p.on('close', (c) => {
      if (fim) return; fim = true; clearTimeout(t);
      // Tesseract sai 0 mesmo sem texto; erro de verdade vem no stderr.
      if (c !== 0 && !out.trim()) return falha(new Error((err || 'OCR falhou').trim().slice(0, 160)));
      ok(out.trim());
    });
  });
}

const MERCADOS_PADRAO = [
  { loja: 'Fort Atacadista', nomes: ['fort atacadista', 'fort'] },
  // contato salvo como "Brasil" no número de avisos (número do dono, 15/12: +55 48 99131-6757):
  // telefone com e sem o nono dígito e o lid do WhatsApp
  { loja: 'Brasil Atacadista', nomes: ['brasil atacadista', 'brasil'], contatos: ['5548991316757', '554891316757', '272086312456269'] },
  { loja: 'Catarinão', nomes: ['catarinão', 'catarinao'] },
];

const { chaveProduto, tokensProduto } = require('./util');
// Medida fora das palavras: "arroz 5 kg" e "arroz" são o mesmo produto para equivalência.
const semMedida = (s) => String(s || '').replace(/\b\d+(?:[.,]\d+)?\s*(?:ml|kg|g|l|litros?|unidades?|un)\b/g, ' ');
/** Preço por unidade de medida (R$/kg, R$/L): é o que torna "arroz 5 kg" comparável com "arroz 1 kg". */
const precoUnitario = (nome, preco) => {
  if (!(preco > 0)) return {};
  const med = require('./medida-preco').lerMedida(nome);
  const u = require('./medida-preco').precoPorMedida(preco, med);
  if (!u) return {};
  const un = u.base === 'g' ? 'kg' : u.base === 'ml' ? 'L' : 'un';
  return { qtd: med.qtd ?? med.pacote ?? undefined, un, unitario: Math.round(u.valor * 100) / 100 };
};
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokens = (s) => norm(s).replace(/\b\d+(?:[.,]\d+)?\s*(?:ml|kg|g|l|un(?:idades?)?|litros?)\b/g, ' ').split(/[^a-z0-9]+/)
  .filter((p) => p.length > 2 && !/^\d/.test(p) && !['dos', 'das', 'com', 'para'].includes(p)).map((p) => p.replace(/s$/, ''));
const medida = (s) => {
  const m = norm(s).match(/\b(\d+(?:[.,]\d+)?)\s*(ml|kg|g|l|un(?:idades?)?|litros?)\b/);
  if (!m) return '';
  const qtd = Number(m[1].replace(',', '.')), un = m[2];
  if (un === 'kg' || un === 'g') return Math.round(un === 'kg' ? qtd * 1000 : qtd) + 'g';
  if (un === 'ml' || un.startsWith('l')) return Math.round(un === 'ml' ? qtd : qtd * 1000) + 'ml';
  return qtd + 'un';
};
const encaixaOferta = (produto, item, opcoes = {}) => {
  if (item && typeof item === 'object') {
    // Consulta textual histórica mantém busca ampla; item cadastrado exige o mesmo veredito da lista.
    return classificarOferta(produto, item, opcoes).grau === 'mesma_embalagem';
  }
  // Consulta em texto: a identidade é a do contrato (compatibilidade.js: mesmas palavras, posição, ingrediente,
  // variante, tipo) e o tamanho escrito na consulta precisa ser o do anúncio.
  const C = require('./compatibilidade');
  const nomeItem = String(item || '');
  if (!C.produtoCombina(nomeItem, produto, '', { ignorarTamanho: true })) return false;
  const tamanho = medida(nomeItem);
  if (tamanho && tamanho !== medida(produto)) return false;
  const i = norm(nomeItem), o = norm(produto);
  // "em pó" é tipo de produto: um lado em pó e o outro não nunca é o mesmo item
  return /\bem po\b/.test(i) === /\bem po\b/.test(o);
};
/** Distingue o que a oferta local é em relação ao item: mesma embalagem, mesma base, alternativa ou incompatível.
 *  Tudo vem do contrato único (compatibilidade.js); aqui só o vocabulário da oferta (grau). */
function classificarOferta(produto, item, { embalagem = null } = {}) {
  const C = require('./compatibilidade');
  const obj = item && typeof item === 'object';
  const c = C.compatibilidade(obj ? item : { nome: String(item || '') }, produto, { embalagem });
  const saida = { grau: C.grauDeOferta(c), estado: c.estado };
  if (c.motivo) saida.motivo = c.motivo;
  if (c.tipo) saida.tipo = c.tipo;
  if (c.base) saida.base = c.base;
  if (c.estado === 'mesma_base') saida.unidade = c.unidade;
  return saida;
}

/** Mesma oferta escrita de dois jeitos ("Ovos vermelhos bdj 20 un (clube)" × "Ovos Vermelhos bandeja c/ 20 un."),
 *  "Temperada" × "Temperado", maiúsculas diferentes ("Clube Mais" × "Clube MAIS"). */
const RUIDO_OFERTA = new Set(['tradicional', 'clube', 'bdj', 'bandeja', 'c', 'com', 'un', 'und', 'unid', 'g', 'kg', 'ml', 'l', 'de', 'do', 'da', 'pct', 'pacote']);
const palavraDaChave = (w) => w.length >= 5 ? w.replace(/([a-z]{4,})[ao]$/, '$1') : w;
const chaveParecida = (o) => [norm(o.loja), o.preco, o.validade || '', norm(o.produto).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !RUIDO_OFERTA.has(w)).map(palavraDaChave).sort().join(' ')].join('|');
const diaMs = 86400000;
/** Sem data publicada, a oferta fica 48 h (a validade informada sempre manda). */
const JANELA_SEM_DATA_MS = 2 * diaMs;
const estoqueBaixo = (itens) => itens.filter(require('./contagem-casa').emFalta);
const chaveOferta = (o) => [norm(o.loja), norm(o.produto), o.preco, o.validade ? (o.inicio || '') + '–' + o.validade : dia(new Date(o.quando))].join('|');
// Datas em AAAA-MM-DD: a oferta vale o último dia inteiro (inclusive as 23:59) e sai no dia seguinte.
const dentroDaValidade = (o, hoje) => (!o.inicio || o.inicio <= hoje) && o.validade >= hoje;

function dataDeOferta(diaDoMes, mes, ano, referencia) {
  const atual = new Date(referencia), a = ano ? (Number(ano) < 100 ? 2000 + Number(ano) : Number(ano)) : atual.getFullYear();
  const m = Number(mes), d = Number(diaDoMes);
  const quando = new Date(Date.UTC(a, m - 1, d));
  if (quando.getUTCMonth() !== m - 1 || quando.getUTCDate() !== d) return '';
  if (!ano && Math.abs(quando - atual) > 180 * diaMs) quando.setUTCFullYear(a + (quando < atual ? 1 : -1));
  return quando.toISOString().slice(0, 10);
}

/** Procura datas junto de uma indicação explícita de validade, nunca a data de impressão solta. */
function periodoOfertas(texto, referencia = Date.now()) {
  const t = norm(texto).replace(/\s+/g, ' ');
  const m = t.match(/\b(?:valid[ao]s?|validade|vigencia)\b\s*(?:somente\s*)?(?:[:–-]\s*)?(.{1,75})/);
  if (!m) return {};
  const faixa = m[1].match(/(?:de\s*)?(\d{1,2})(?:\/(\d{1,2})(?:\/(\d{2,4}))?)?\s*(?:a|ate|\u2013|-)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (faixa) {
    const validade = dataDeOferta(faixa[4], faixa[5], faixa[6], referencia);
    if (!validade) return {};
    const mesIni = Number(faixa[2] || faixa[5]);
    const anoIni = faixa[3] || Number(validade.slice(0, 4)) - Number(mesIni > Number(faixa[5]));
    const inicio = dataDeOferta(faixa[1], mesIni, anoIni, referencia);
    return inicio && inicio <= validade ? { inicio, validade } : {};
  }
  const datas = [...m[1].matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)];
  const data = datas[0];
  const validade = data && dataDeOferta(data[1], data[2], data[3], referencia);
  return validade ? { validade } : {};
}

function ofertasParaCasa(estado, estoque = [], agora = Date.now()) {
  const O = estado.ofertasMercado || {};
  const baixos = estoqueBaixo(estoque);
  const hoje = dia(new Date(agora));
  const recentes = (O.hist || []).filter((o) => o && (!O.somenteApps || o.origem === 'app') && Number.isFinite(o.preco) && o.preco > 0 && o.quando <= agora
    && (o.validade ? dentroDaValidade(o, hoje) : o.quando >= agora - JANELA_SEM_DATA_MS))
    .sort((a, b) => Number(!!b.validade) - Number(!!a.validade) || b.quando - a.quando);
  // Preço usual de cada produto (mediana do histórico do mercado): oferta bem abaixo vira promoção.
  const precosUsuais = new Map();
  for (const h of (O.hist || [])) {
    if (!h || !Number.isFinite(h.preco) || !(h.preco > 0) || !h.produto) continue;
    const k = chaveProduto(h.produto);
    if (!precosUsuais.has(k)) precosUsuais.set(k, []);
    precosUsuais.get(k).push(h.preco);
  }
  const medianaDe = (produto) => {
    const ps = precosUsuais.get(chaveProduto(produto)) || [];
    if (ps.length < 3) return null;
    const ord = [...ps].sort((a, b) => a - b), meio = Math.floor(ord.length / 2);
    return ord.length % 2 ? ord[meio] : (ord[meio - 1] + ord[meio]) / 2;
  };
  const vistas = new Set(), ofertas = [];
  for (const o of recentes) {
    const chave = chaveOferta(o), parecida = chaveParecida(o);
    if (vistas.has(chave) || vistas.has(parecida)) continue;
    vistas.add(chave); vistas.add(parecida);
    // Oferta antiga (sem medida guardada) ganha o preço por unidade aqui: o tamanho está no nome do produto.
    const med = precoUnitario(o.produto, o.preco);
    const medInfo = require('./medida-preco').lerMedida(o.produto);
    const usual = medianaDe(o.produto);
    const detalhes = baixos.map((e) => ({ nome: e.nome, ...classificarOferta(o.produto, e, { embalagem: require('./embalagem-item').embalagemParaItem(e, estado) }) })).filter((x) => x.grau !== 'incompativel');
    const exatos = detalhes.filter((x) => x.grau === 'mesma_embalagem');
    const ref = require('./medida-preco').textoDaMedida(o.preco, medInfo);
    // Produto vendido por peso/volume de 1 kg/L: não repetir o mesmo R$ duas vezes no cartão.
    const refFinal = medInfo.base && medInfo.qtd === 1000 && !medInfo.kit && !(medInfo.pacote > 1) ? '' : ref;
    const calculo = require('./ranking').avaliarOferta({ preco: o.preco, produto: o.produto, frete: o.frete, condicao: o.condicao, loja: o.loja });
    ofertas.push({ calculo, calculoTexto: require('./ranking').textoCalculo(calculo), precoTexto: require('./medida-preco').precoComMedida(o.preco, o.produto), precoReferencia: refFinal, loja: o.loja, frete: o.frete ?? null, produto: o.produto, preco: o.preco, qtd: o.qtd ?? med.qtd, un: o.un ?? med.un, unitario: o.unitario ?? med.unitario, medida: medInfo, quando: o.quando, inicio: o.inicio, validade: o.validade, semValidade: !o.validade, origem: o.origem === 'app' ? 'app do ' + o.loja.replace(' Atacadista', o.loja === 'Fort Atacadista' ? '' : ' Atacadista') : o.origem === 'encarte' || o.grupo === 'link' ? 'Encarte' : 'WhatsApp', promocao: usual !== null && o.preco <= usual * 0.85, usual,
      itens: exatos.map((x) => x.nome), itensDetalhe: detalhes,
      alternativasConferir: detalhes.filter((x) => x.grau === 'conferir' || x.grau === 'mesma_base') });
  }
  ofertas.sort((a, b) => Number(!!b.itens.length) - Number(!!a.itens.length) || b.quando - a.quando);
  const fontes = new Map();
  for (const g of Object.values(O.somenteApps ? {} : O.grupos || {})) if (g?.loja) fontes.set(g.loja, Math.max(fontes.get(g.loja) || 0, Number(g.ultimo) || 0));
  for (const o of ofertas) fontes.set(o.loja, Math.max(fontes.get(o.loja) || 0, o.quando));
  return { ofertas, porItem: ofertasPorItem(baixos, ofertas), fontes: [...fontes].map(([loja, ultima]) => ({ loja, ultima })), ultimaLeitura: O.ultimaLeitura || 0 };
}

/**
 * f04/UX57 (porItem guarda ÍNDICES da lista `ofertas` do mesmo retorno, não cópias; no máximo 6 alternativas por item, `totalAlternativas` leva o total).
 * Visão orientada à compra. Um grupo por item em falta (mesmo predicado de contagem-casa.js): `melhor` é a oferta
 * confirmada (grau mesma_embalagem) de melhor ranking (ranking.js, sem critério novo); `alternativas` são as ofertas a conferir
 * (conferir/mesma_base) na mesma ordem do ranking; sem nenhuma das duas, `semOferta`. Ordem: acabou, acabando, pouco; empate pelo nome.
 */
const MAX_ALTERNATIVAS_POR_ITEM = 6;
function ofertasPorItem(baixos, ofertas) {
  const R = require('./ranking');
  const ordem = ['acabou', 'acabando', 'pouco'];
  const ranquear = (lista) => R.ordenar(lista).map((x) => ofertas.indexOf(x.oferta));
  return baixos.map((e) => {
    const confirmadas = ofertas.filter((o) => (o.itens || []).includes(e.nome));
    const candidatas = ofertas.filter((o) => !(o.itens || []).includes(e.nome) && (o.alternativasConferir || []).some((x) => x.nome === e.nome));
    const melhor = ranquear(confirmadas)[0];
    const todas = ranquear(candidatas);
    return { nome: e.nome, estado: e.estado, melhor: melhor === undefined ? null : melhor, alternativas: todas.slice(0, MAX_ALTERNATIVAS_POR_ITEM), totalAlternativas: todas.length, semOferta: melhor === undefined && !todas.length };
  }).sort((a, b) => ordem.indexOf(a.estado) - ordem.indexOf(b.estado) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
}

/** Linhas com preço viram ofertas: "Leite 1L R$ 4,99", "DE R$ 8,99 POR R$ 5,49", "Arroz 5kg 24,90". */
function extrairOfertas(texto) {
  const out = [];
  for (const linha of String(texto || '').split(/\n|;|\|/).map((t) => t.trim()).filter(Boolean)) {
    const precos = [...linha.matchAll(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})/gi)];
    if (!precos.length) continue;
    const ultimo = precos[precos.length - 1];
    const preco = Number(ultimo[1].replace(/\./g, '').replace(',', '.'));
    if (!(preco > 0 && preco < 10000)) continue;
    let produto = linha.slice(0, precos[0].index).replace(/r\$\s*$/i, '').replace(/[•*\-–—:]+$/g, '').trim();
    produto = produto.replace(/^(de|por|oferta|promo[çc][ãa]o|imperd[íi]vel)\s+/i, '').trim();
    if (produto.length < 3) continue;
    out.push({ produto: produto.slice(0, 70), preco, ...precoUnitario(produto, preco) });
  }
  return out;
}

function criarOfertas({ base = __dirname, cfg = {}, estado, salvarEstado = () => {}, extras = null, avisar = async () => {}, log = () => {}, gruposAvisos = null }) {
  const O = (estado.ofertasMercado = estado.ofertasMercado || {});
  O.hist = O.hist || []; O.visto = O.visto || []; O.grupos = O.grupos || {};
  O.avisado = O.avisado || {};
  const mercados = Array.isArray(cfg.mercados) && cfg.mercados.length ? cfg.mercados : MERCADOS_PADRAO;
  const vistos = new Set(O.visto.slice(-3000));
  const pasta = path.join(base, 'grupos');

  const lojaDoGrupo = (nome) => {
    const n = norm(nome).replace(/[^a-z0-9]+/g, ' ').trim();
    const m = mercados.find((x) => (x.nomes || [x.loja]).some((k) => {
      const alias = norm(k).trim();
      const emQualquerPosicao = alias.includes(' ') || alias === 'catarinao';
      return alias && (n === alias || n.startsWith(alias + ' ') || (emQualquerPosicao && (' ' + n + ' ').includes(' ' + alias + ' ')));
    }));
    return m ? m.loja : null;
  };
  /** Mercado dono do número que mandou a mensagem direta (o nome salvo no celular não chega na mensagem). */
  const lojaDoContato = (m) => {
    const k = (m && m.key) || {};
    const ids = [k.remoteJid, k.remoteJidAlt, k.senderPn, k.senderLid].filter(Boolean).map((j) => String(j).split('@')[0].split(':')[0]);
    const achado = mercados.find((x) => (x.contatos || []).some((c) => ids.includes(String(c))));
    return achado ? achado.loja : null;
  };
  /** Aprende o número/LID de um contato de mercado quando ele manda mensagem: se o número mudar,
   *  a lista se atualiza sozinha e a leitura do histórico continua funcionando. */
  const aprenderContato = (loja, id) => {
    const alvo = String(id || '').split('@')[0].split(':')[0];
    if (!loja || !/^\d{6,20}$/.test(alvo)) return false;
    O.contatos = O.contatos || {};
    const lista = (O.contatos[loja] = O.contatos[loja] || []);
    const m = mercados.find((x) => x.loja === loja);
    if (m) m.contatos = [...new Set([...(m.contatos || []), alvo])];
    if (lista.includes(alvo)) return false;
    lista.push(alvo);
    try { salvarEstado(); } catch { /* o aprendizado vale mesmo sem conseguir gravar */ }
    return true;
  };
  const contatosDeMercado = () => mercados.flatMap((x) => [...new Set([...(x.contatos || []), ...((O.contatos || {})[x.loja] || [])])].map((id) => ({ loja: x.loja, id: String(id) })));
  const listaEstoque = () => extras ? extras.listaEstoque() : [];
  let lendo = false;

  /** Lê hoje e ontem. Entregas tentadas de novo usam apenas ofertas ainda recentes no histórico. */
  async function tique() {
    if (lendo) return { novos: 0, alertas: 0 };
    lendo = true;
    try {
      const agora = Date.now(), dias = [dia(new Date(agora - diaMs)), dia(new Date(agora))];
      const conhecidos = new Set(O.hist.filter(Boolean).map(chaveOferta));
      let novos = 0;
      for (const d of dias) {
        let linhas = [];
        try { linhas = fs.readFileSync(path.join(pasta, d + '.jsonl'), 'utf8').split('\n').filter(Boolean); } catch { continue; }
        for (const l of linhas) {
          let j; try { j = JSON.parse(l); } catch { continue; }
          const loja = lojaDoGrupo(j.n);
          if (!loja || !Number.isFinite(j.t) || j.t <= 0 || j.t > agora) continue;
          const chave = createHash('sha256').update(JSON.stringify([loja, j.t, String(j.x)])).digest('base64url');
          if (vistos.has(chave) || vistos.has([loja, j.t, String(j.x).slice(0, 60)].join('|'))) continue;
          const g = (O.grupos[j.n] = O.grupos[j.n] || { loja, n: 0, ultimo: 0 });
          g.n++; g.ultimo = Math.max(g.ultimo, j.t);
          for (const o of extrairOfertas(j.x)) {
            const periodo = j.periodo?.validade ? j.periodo : periodoOfertas(j.x, j.t);
            const oferta = { loja, ...o, ...periodo, grupo: j.n, quando: j.t };
            const id = chaveOferta(oferta);
            if (conhecidos.has(id)) continue;
            O.hist.push(oferta);
            conhecidos.add(id);
            novos++;
          }
          vistos.add(chave);
        }
      }
      O.hist = O.hist.slice(-4000);
      O.visto = [...vistos].slice(-3000);
      O.ultimaLeitura = agora;
      salvarEstado();
      const candidatos = new Map();
      for (const o of ofertasParaCasa(estado, listaEstoque(), agora).ofertas) {
        if (!o.validade && agora - o.quando >= diaMs) continue;
        for (const item of o.itens) {
          const chave = [item, o.loja].join('|');
          const anterior = O.avisado[chave];
          if (anterior && (agora - (anterior.em || anterior) < diaMs || o.quando <= anterior.oferta)) continue;
          const melhor = candidatos.get(chave);
          if (!melhor || melhor.o.preco > o.preco) candidatos.set(chave, { chave, item, o });
        }
      }
      const alertas = [...candidatos.values()].slice(0, 5);
      if (!alertas.length) return { novos, alertas: 0 };
      const linhas = alertas.map(({ item, o }) => '• *' + item + '* — ' + o.loja + ': ' + o.produto + ' por R$ ' + o.preco.toFixed(2).replace('.', ',') + (o.validade ? ' (até ' + o.validade.slice(8) + '/' + o.validade.slice(5, 7) + ')' : ''));
      try {
        const entrega = await avisar('🛒 *Ofertas para sua lista de compras*\n' + linhas.join('\n') + '\nVeja quando as ofertas foram recebidas em Casa → Ofertas locais.');
        if (entrega === false || entrega === 'mudo') return { novos, alertas: 0 };
        for (const { chave, o } of alertas) O.avisado[chave] = { em: agora, oferta: o.quando };
        for (const [chave, anterior] of Object.entries(O.avisado)) if (agora - (anterior.em || anterior) > 7 * diaMs) delete O.avisado[chave];
        salvarEstado();
      } catch (e) { log('! ofertas: aviso não entregue: ' + e.message); return { novos, alertas: 0 }; }
      return { novos, alertas: alertas.length };
    } finally { lendo = false; }
  }

  /** Histórico de um produto: mínimo, média e última por loja (para ver se vale a pena). */
  function historico(termo) {
    const t = String(termo || '').trim();
    if (!t) return '';
    const itens = O.hist.filter((h) => encaixaOferta(h.produto, t));
    if (!itens.length) return `Ainda não tenho oferta de *${t}* nos grupos de mercado.`;
    const por = {};
    for (const h of itens) {
      const p = (por[h.loja] = por[h.loja] || { min: Infinity, soma: 0, n: 0, ultimo: 0 });
      p.min = Math.min(p.min, h.preco); p.soma += h.preco; p.n += 1;
      if (h.quando >= p.ultimo) { p.ultimo = h.quando; p.ultimoPreco = h.preco; }
    }
    const linhas = Object.entries(por).map(([loja, p]) => `• ${loja}: mín R$ ${p.min.toFixed(2).replace('.', ',')}, média R$ ${(p.soma / p.n).toFixed(2).replace('.', ',')}, última R$ ${p.ultimoPreco.toFixed(2).replace('.', ',')} (${p.n} oferta(s))`);
    return `📈 *${t}* — histórico:\n${linhas.join('\n')}`;
  }

  function lista() {
    const recentes = ofertasParaCasa(estado, listaEstoque()).ofertas;
    const linhas = recentes.slice(0, 8).map((h) => '• ' + h.loja + ': ' + h.produto + ' — R$ ' + h.preco.toFixed(2).replace('.', ','));
    const grupos = Object.entries(O.grupos).map(([n, g]) => `${n} (${g.loja})`).join(', ');
    // Grupos em que o número de avisos está (é ele que monitora) — mostra inclusive os que ainda
    // não mandaram mensagem, para o dono conferir se entrou no grupo certo.
    let doAvisos = [];
    try { doAvisos = gruposAvisos ? gruposAvisos() : []; } catch { doAvisos = []; }
    const deMercado = doAvisos.filter((n) => lojaDoGrupo(n));
    const avisosTxt = doAvisos.length
      ? `\nNúmero de avisos: ${doAvisos.length} grupo(s)${deMercado.length ? `; de mercado: ${deMercado.join(', ')}` : '; nenhum com nome de mercado ainda'}`
      : '\nNúmero de avisos: ainda não listou os grupos (reconectando?)';
    return `🛒 *Ofertas de mercado*${grupos ? `\nCom ofertas: ${grupos}` : ''}${avisosTxt}\n${linhas.length ? linhas.join('\n') : 'Ainda não vi ofertas. Os grupos monitorados são: ' + mercados.map((m) => m.loja).join(', ') + '.'}`;
  }

  async function comando(t) {
    const s = String(t || '').trim();
    if (!/^(ofertas?|mercados?|hist[óo]rico)(\s|$)/i.test(s)) return null;
    if (/^mercados?$/i.test(s)) return lista();
    const m = s.match(/^hist[óo]rico\s+(.{2,})$/i);
    if (m) return historico(m[1]);
    const m2 = s.match(/^ofertas?\s+(.{2,})$/i);
    if (m2) return historico(m2[1]);
    return lista();
  }

  /** Ofertas lidas de um link/encarte (ex.: Fort): entram no mesmo histórico e geram alerta. */
  function registrarLote(loja, lista, origem = 'link', { app = false } = {}) {
    const quando = Date.now();
    const tipo = app ? 'app' : 'encarte';
    const conhecidos = new Set(O.hist.slice(-4000).filter((o) => o && (o.origem === 'app') === app).map(chaveOferta));
    const novos = [];
    for (const o of lista || []) {
      const preco = Number(o?.preco), produto = String(o?.produto || '').trim();
      if (!produto || !Number.isFinite(preco) || preco <= 0) continue;
      const oferta = { loja, produto: produto.slice(0, 70), preco, grupo: origem, quando, origem: tipo, ...(app && o.exclusiva ? { exclusiva: true } : {}), ...(o.validade ? { inicio: o.inicio, validade: o.validade } : {}), ...(o.encarteId ? { encarteId: o.encarteId } : {}) };
      const chave = chaveOferta(oferta);
      if (conhecidos.has(chave)) continue;
      conhecidos.add(chave);
      novos.push(oferta);
    }
    if (!novos.length) return 0;
    O.hist = [...O.hist, ...novos].slice(-4000);
    salvarEstado();
    return novos.length;
  }

  function registrarDoApp(id, itens) {
    const fonte = require('./marketplaces/apps-leitores').NOMES[id];
    return fonte?.mercado ? registrarLote(fonte.loja, itens, id, { app: true }) : 0;
  }

  /** Grupo de mercado pelo nome do grupo ou pelo nome da comunidade a que ele pertence. */
  const ehMercado = (nome, comunidade = '') => !!lojaDoGrupo(nome) || (!!comunidade && !!lojaDoGrupo(comunidade));

  /** Lê ofertas nos APPS dos mercados (encarte/jornal + exclusivas) e joga no mesmo histórico. */
  async function lerDosApps(apps) {
    if (!apps) return { novos: 0, lojas: [] };
    const nomes = { brasilAtacadista: 'Brasil Atacadista', fort: 'Fort Atacadista', catarinao: 'Catarinão' };
    let novos = 0; const lojas = [];
    for (const [chave, nome] of Object.entries(nomes)) {
      try {
        const r = await apps.ofertasDoApp(chave);
        const itens = (r.ofertas || []).map((o) => ({ produto: o.produto, preco: o.preco, exclusiva: !!o.exclusiva }));
        if (itens.length) novos += registrarLote(nome, itens) || 0;
        lojas.push({ loja: nome, itens: itens.length });
      } catch (e) { log('! ofertas app: ' + nome + ': ' + e.message); lojas.push({ loja: nome, itens: 0, motivo: e.message }); }
    }
    return { novos, lojas };
  }
  return { tique, comando, historico, lista, extrairOfertas, ehMercado, lojaDoContato, contatosDeMercado, aprenderContato, lerDosApps, lerOcr, registrarLote, registrarDoApp };
}

/**
 * Encarte de mercado tem preço "grande" com centavo sobrescrito: o OCR lê "2190" (21,90),
 * "298" (2,98), "19.98" ou "1490". Aqui o número vira reais: 3–4 dígitos sem separador são
 * reais+centavos; com separador, respeita. O produto é o texto antes do preço ou a linha anterior.
 */
function extrairOfertasDeEncarte(texto) {
  const out = [];
  let pendente = '';
  for (const linha of String(texto || '').split('\n').map((t) => t.trim()).filter(Boolean)) {
    const m = linha.match(/(?:R\$\s*)?["“”']?\s*(\d{1,4})(?:[.,](\d{2}))?(?!\d)/);
    const temLetra = /[A-Za-zÀ-ÿ]{3}/.test(linha);
    if (!m) { if (temLetra && linha.length < 90) pendente = linha.replace(/["“”']/g, '').trim(); continue; }
    let preco;
    if (m[2] != null) preco = Number(m[1] + '.' + m[2]);
    else {
      const s = m[1];
      preco = s.length >= 3 ? Number(s.slice(0, -2) + '.' + s.slice(-2)) : null;
    }
    if (!(preco > 0.5 && preco < 3000)) continue;
    let produto = linha.slice(0, m.index).replace(/R\$\s*$/i, '').replace(/["“”'*•\-–—]+/g, ' ').trim();
    if (produto.length < 3) produto = pendente;
    if (produto.length < 3) continue;
    out.push({ produto: produto.slice(0, 70), preco, ...precoUnitario(produto, preco) });
    pendente = '';
  }
  return out;
}

/** OCR devolvendo as palavras com posição (TSV): permite casar preço com o nome acima dele. */
function lerOcrTsv(caminho, timeoutMs = 180000, psm = null) {
  return new Promise((ok, falha) => {
    const args = ['login', 'ubuntu', '--', 'tesseract', caminho, 'stdout', '-l', 'por', 'tsv'];
    if (psm) args.push('--psm', String(psm));
    const p = spawn('proot-distro', args, { windowsHide: true });
    let out = '', err = '', fim = false;
    const t = setTimeout(() => { if (!fim) { fim = true; try { p.kill(); } catch { /* já foi */ } falha(new Error('OCR (TSV) demorou demais')); } }, timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { if (!fim) { fim = true; clearTimeout(t); falha(e); } });
    p.on('close', (c) => {
      if (fim) return; fim = true; clearTimeout(t);
      if (c !== 0 && !out.trim()) return falha(new Error((err || 'OCR falhou').trim().slice(0, 160)));
      ok(out);
    });
  });
}

/**
 * Lê o TSV do Tesseract e casa cada preço com o nome do produto logo acima (ou à esquerda),
 * que é como os encartes são diagramados. É o que conserta o "nome colado no preço" do OCR cru.
 */
function extrairOfertasTsv(tsv) {
  const palavras = [];
  for (const linha of String(tsv || '').split('\n')) {
    const c = linha.split('\t');
    if (c.length < 12 || Number(c[0]) !== 5) continue;
    const conf = Number(c[10]);
    const txt = String(c[11] || '').trim();
    if (!txt || !(conf >= 40)) continue;
    palavras.push({ k: c[2] + '-' + c[3] + '-' + c[4], topo: Number(c[7]), esq: Number(c[6]), txt });
  }
  const porLinha = new Map();
  for (const p of palavras) {
    if (!porLinha.has(p.k)) porLinha.set(p.k, { topo: p.topo, itens: [] });
    porLinha.get(p.k).itens.push(p);
  }
  const linhas = [...porLinha.values()].map((g) => {
    g.itens.sort((a, b) => a.esq - b.esq);
    return { topo: g.topo, texto: g.itens.map((x) => x.txt).join(' ') };
  }).sort((a, b) => a.topo - b.topo);

  const precoRe = /^["“”']?(?:r\$)?(\d{1,4})(?:[.,](\d{2}))?["“”']?$/i;
  const out = [];
  const vistos = new Set();
  for (let i = 0; i < linhas.length; i++) {
    const t = linhas[i].texto;
    const toks = t.split(/\s+/);
    const pos = toks.findIndex((x) => precoRe.test(x));
    if (pos < 0) continue;
    const m = toks[pos].match(precoRe);
    const preco = m[2] != null ? Number(m[1] + '.' + m[2]) : (m[1].length >= 3 ? Number(m[1].slice(0, -2) + '.' + m[1].slice(-2)) : null);
    if (!(preco > 0.5 && preco < 3000)) continue;
    let produto = toks.slice(0, pos).join(' ').replace(/["“”'*•\-–—]+/g, ' ').replace(/\s+/g, ' ').trim();
    // nome costuma estar na linha de cima (produto em cima, preço embaixo)
    if (!/[A-Za-zÀ-ÿ]{3}/.test(produto)) {
      for (let k = i - 1; k >= 0 && i - k <= 2; k--) {
        const acima = linhas[k].texto;
        if (/[A-Za-zÀ-ÿ]{3}/.test(acima) && !precoRe.test(acima)) { produto = acima.replace(/["“”'*•\-–—]+/g, ' ').trim(); break; }
      }
    }
    if (!/[A-Za-zÀ-ÿ]{3}/.test(produto) || produto.length < 4) continue;
    if (produto.length > 70) produto = produto.slice(0, 70);
    const chave = produto.toLowerCase() + '|' + preco;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    out.push({ produto, preco });
  }
  return out;
}

/** Chama o Claude (pela estação de IA) para ler uma imagem quando o OCR não achou preço. */
async function lerImagemComClaude(base, imagemRelativa, { timeoutMs = 180000, modelo = null } = {}) {
  const token = fs.readFileSync(path.join(base, 'ia', 'token.txt'), 'utf8').trim();
  const corpo = { imagem: imagemRelativa, pasta: base, timeoutMs };
  if (modelo) corpo.modelo = modelo; // sem modelo, a estação usa o mais barato (haiku) e escala se precisar
  const r = await fetch('http://127.0.0.1:3993/ler-imagem?token=' + encodeURIComponent(token), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const txt = await r.text();
  let j = {};
  try { j = JSON.parse(txt); } catch { /* veio texto cru */ }
  if (!r.ok) throw Object.assign(new Error(j.erro || 'a IA respondeu ' + r.status), { limiteUso: !!j.limiteUso || r.status === 429, voltaEm: Number(j.voltaEm) || null });
  return String(j.texto || txt);
}

/** Extrai {produto, preco} da resposta do Claude (JSON) ou de linhas "produto R$ 12,90". */
function itensDaResposta(texto) {
  const t = String(texto || '');
  const m = t.match(/\{[\s\S]*"itens"[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      return (j.itens || []).map((i) => ({ produto: String(i.produto || '').slice(0, 70), preco: Number(i.preco) })).filter((i) => i.produto && i.preco > 0);
    } catch { /* cai no texto */ }
  }
  return extrairOfertas(t);
}

/**
 * Lê uma imagem de encarte/promoção: **Claude primeiro** (visão, que entende layout) e, se ele
 * falhar ou não achar item, cai no OCR local (Tesseract com pré-processamento).
 * `lida` diz se a leitura valeu: true quando o Claude respondeu sem erro (mesmo com 0 itens) ou o OCR
 * achou itens; false quando o Claude deu erro e o OCR não achou nada (a imagem deve ser lida de novo).
 * `soIa`: com a IA fora, não cai no OCR; quem chamou guarda a foto e tenta depois. `erroIa` traz o erro dela.
 */
async function lerOfertasDaImagem(base, caminhoAbsoluto, { log = () => {}, modelo = 'sonnet', timeoutMs = 180000, lerValidade = false, periodo = {}, soIa = false } = {}) {
  const rel = path.relative(base, caminhoAbsoluto);
  let claudeRespondeu = false, erroIa = null;
  try {
    const itens = itensDaResposta(await lerImagemComClaude(base, rel, { modelo, timeoutMs }));
    claudeRespondeu = true;
    if (itens.length) {
      const vigencia = lerValidade && !periodo.validade ? periodoOfertas(await lerOcr(caminhoAbsoluto, 35000, 11).catch(() => '')) : periodo;
      return { itens, fonte: 'claude', periodo: vigencia, lida: true };
    }
    log('ofertas: o Claude não achou item na imagem; tentando OCR');
  } catch (e) {
    erroIa = e;
    log(`ofertas: o Claude não leu a imagem (${e.message})${soIa ? '' : '; tentando OCR'}`);
    if (soIa) return { itens: [], fonte: 'claude', periodo, lida: false, erroIa };
  }
  const limpa = await prepararParaOcr(caminhoAbsoluto).catch(() => caminhoAbsoluto);
  const tsv = await lerOcrTsv(limpa).catch(() => '');
  let itens = tsv ? extrairOfertasTsv(tsv) : [];
  if (!itens.length || (lerValidade && !periodo.validade)) {
    const txt = await lerOcr(limpa).catch(() => '');
    if (lerValidade && !periodo.validade) periodo = periodoOfertas(txt);
    if (!itens.length) itens = extrairOfertasDeEncarte(txt);
    if (!itens.length) itens = extrairOfertas(txt);
  }
  if (limpa !== caminhoAbsoluto) fs.rmSync(limpa, { force: true });
  return { itens, fonte: 'ocr', periodo, lida: claudeRespondeu || itens.length > 0, ...(erroIa ? { erroIa } : {}) };
}

/**
 * Leitor de imagens dos apps: devolve os itens ([] = a IA leu e não há oferta) e lança 'imagem não lida' quando a leitura
 * não valeu, com codigo 'iaLimite' (e voltaEm, se a IA disser) ou 'iaFora'.
 */
async function lerImagemParaApps(base, caminhoAbsoluto, opcoes = {}) {
  const leitura = await lerOfertasDaImagem(base, caminhoAbsoluto, opcoes);
  if (leitura.lida === false) {
    const e = leitura.erroIa, limite = !!e && (e.limiteUso || /\blimit\b|limite|cota|quota/i.test(e.message || ''));
    throw Object.assign(new Error('imagem não lida'), { codigo: limite ? 'iaLimite' : 'iaFora', voltaEm: (e && e.voltaEm) || null });
  }
  const { inicio, validade } = leitura.periodo || {};
  return (leitura.itens || []).map((i) => (validade ? { ...i, ...(inicio ? { inicio } : {}), validade } : i));
}

module.exports = { lerImagemParaApps, criarOfertas, ofertasParaCasa, periodoOfertas, extrairOfertas, extrairOfertasDeEncarte, extrairOfertasTsv, lerOcr, lerOcrTsv, prepararParaOcr, lerImagemComClaude, itensDaResposta, lerOfertasDaImagem, MERCADOS_PADRAO, encaixaOferta, classificarOferta, chaveParecida };
