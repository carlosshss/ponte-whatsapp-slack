'use strict';
/**
 * Extras da parte 2: histórico e busca, gastos com limite por categoria, estoque da casa,
 * vigia de preços (só avisa; NUNCA compra), rastreio de encomendas, situação geral,
 * tradução, rascunhos (reclamação, comparação de planos), relatório semanal e uso de tokens.
 * Tudo local. Nada é enviado a terceiros; compras só você faz.
 */
const fs = require('fs');
const path = require('path');
const { buscarPagina } = require('./pagina-publica');
const { dia } = require('./saude');
const { chaveProduto, tokensProduto } = require('./util');
const { pistaDoNome } = require('./identifica');
const { brl } = require('./formato-moeda');

/**
 * Número do jeito brasileiro: "1.234,56" = 1234,56; "12,90" = 12,90; "12.90" = 12,90 (ponto decimal);
 * "1.299" = 1299 (ponto de milhar). Antes todo ponto era milhar, então "45.90" virava 4590.
 */
const num = (s) => {
  const t = String(s == null ? '' : s).replace(/[^\d.,-]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) return Number(t.replace(/\./g, '').replace(',', '.'));
  const p = t.split('.');
  const milhar = p.length > 2 || (p.length === 2 && p[1].length === 3);
  return Number(milhar ? t.replace(/\./g, '') : t);
};
const ESTOQUE_PADRAO = [['tapioca', 1], ['ketchup', 1], ['cafe', 1], ['sacos de lixo', 1], ['racao special cat castrados 15kg', 1]];

function extrairPreco(html) {
  // Pega o número inteiro (com milhar e/ou decimal), não só os dois primeiros dígitos: "R$ 1.299,00"
  // virava 1,23 e o vigia anunciava "boa oferta" de R$ 1,29 num produto de R$ 1.299.
  const m = html.match(/"price"\s*:\s*"?(\d+(?:[.,]\d+)*)"?/) || html.match(/product:price:amount"\s+content="(\d+(?:[.,]\d+)*)"/) || html.match(/itemprop="price"[^>]*content="(\d+(?:[.,]\d+)*)"/);
  if (!m) return null;
  const v = num(m[1]);
  return isFinite(v) && v > 0 ? v : null;
}

const ALIAS_CAT = [
  [/^(mercado|supermercado|compras|feira|padaria|acougue)$/, 'mercado'],
  [/^(combustivel|gasolina|etanol|diesel|abastecimento|posto)$/, 'combustível'],
  [/^(carro|oficina|pneu|pneus|seguro|ipva|lavagem|mecanico|revisao|oleo|pecas)$/, 'carro'],
  [/^(gato|gatos|racao|pet|petshop|veterinario|vet|areia)$/, 'gatos'],
  [/^(construcao|material|obra|cimento|tijolo|ferragem|reforma|tinta)$/, 'construção'],
  [/^(farmacia|remedio|remedios|saude)$/, 'saúde'],
  [/^(casa|luz|agua|internet|aluguel|conta|contas)$/, 'casa e contas'],
  [/^(comida|comida fora|restaurante|lanche|lanches|pizza|ifood|bar|churrasco)$/, 'comida fora'],
  [/^(lazer|cinema|show|festa|passeio|viagem|viagens|evento|jogo|jogos)$/, 'lazer'],
  [/^(estudos?|trabalho|escritorio|cursos?|faculdade|escola|livros?|papelaria|estudo( e |\/| )trabalho)$/, 'estudo e trabalho'],
];
const norm1 = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
function categoriaDe(x) { const n = norm1(x); const a = ALIAS_CAT.find(([rx]) => rx.test(n)); return a ? a[1] : (n || 'outros'); }

function criarExtras({ base, cfg, estado, salvarEstado, enviar, perguntar = async () => false, claude, resumoCompromissos = () => '', relatorioMercado = () => '', log = () => {}, consultarPagina = buscarPagina }) {
  const X = (estado.extras = estado.extras || {});
  X.gastos = X.gastos || []; X.limites = X.limites || {}; X.estoque = X.estoque || {}; X.vigias = X.vigias || [];
  X.encomendas = X.encomendas || []; X.seq = X.seq || 0; X.gastoSeq = X.gastoSeq || 0;
  // lazer e comida fora eram uma categoria só; o que havia nela era restaurante
  for (const g of X.gastos) if (g.cat === 'lazer e comida fora') g.cat = 'comida fora';
  for (const k of Object.keys(X.estabCats || {})) if (X.estabCats[k] === 'lazer e comida fora') X.estabCats[k] = 'comida fora';
  const pastaHist = path.join(base, 'historico');

  // ---------- histórico ----------
  function registrarMensagem(apelido, deQuem, texto) {
    if (!texto || !String(texto).trim()) return;
    try {
      fs.mkdirSync(pastaHist, { recursive: true });
      fs.appendFileSync(path.join(pastaHist, new Date().toISOString().slice(0, 7) + '.jsonl'), JSON.stringify({ t: Date.now(), c: apelido, de: deQuem, x: String(texto).slice(0, 2000) }) + '\n');
    } catch (e) { log(`! histórico: ${e.message}`); }
  }
  function buscar(termo) {
    const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const alvo = norm(termo); const achados = [];
    let arqs = []; try { arqs = fs.readdirSync(pastaHist).filter((f) => f.endsWith('.jsonl')).sort().reverse().slice(0, 6); } catch { /* sem histórico */ }
    for (const a of arqs) {
      const linhas = fs.readFileSync(path.join(pastaHist, a), 'utf8').split('\n').filter(Boolean).reverse();
      for (const l of linhas) { try { const j = JSON.parse(l); if (norm(j.x).includes(alvo)) achados.push(j); } catch { /* linha ruim */ } if (achados.length >= 8) break; }
      if (achados.length >= 8) break;
    }
    if (!achados.length) return `🔎 Nada encontrado para "${termo}" (o histórico começa hoje).`;
    return `🔎 "${termo}":\n` + achados.map((j) => `• ${new Date(j.t).toLocaleDateString('pt-BR')} ${j.c} (${j.de}): ${j.x.slice(0, 140).replace(/\n/g, ' ')}`).join('\n');
  }

  // ---------- gastos ----------
  const mesAtual = () => dia().slice(0, 7);
  function totaisDoMes() {
    const t = {}; for (const g of X.gastos) if (g.dia.startsWith(mesAtual())) t[g.cat] = (t[g.cat] || 0) + g.valor; return t;
  }
  /** Registra um gasto (valor negativo = dinheiro devolvido). Devolve o gasto. */
  function adicionarGasto(valor, cat, desc = '', extra = {}) {
    const g = { id: ++X.gastoSeq, dia: extra.dia || dia(), valor, cat: categoriaDe(cat), desc, ...extra };
    X.gastos.push(g); X.gastos = X.gastos.slice(-3000); salvarEstado();
    return g;
  }
  /** Compra vinda do banco (Pluggy): lança o gasto com categoria aprendida/por apelido, ou 'outros'. Não pergunta nada. */
  function lancarCompraBanco({ valor, estabelecimento, dia: d, id = '', cartao = '', info = null }) {
    X.estabCats = X.estabCats || {};
    const estab = String(estabelecimento || '').replace(/[\u0000-\u001f*_~`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const k = norm1(estab);
    const aprendida = X.estabCats[k], conhecida = aprendida || (info && info.como === 'cnpj' && info.cat) || (ALIAS_CAT.find(([rx]) => k.split(/[^a-z0-9]+/).some((p) => rx.test(p))) || [])[1] || pistaDoNome(k) || (info && info.cat) || null;
    const g = adicionarGasto(valor, conhecida || 'outros', estab, { dia: d, banco: true, estab, ...(id ? { pluggyId: String(id).slice(0, 40) } : {}), ...(cartao ? { cartao: String(cartao).slice(0, 30) } : {}), ...(info && info.razao ? { empresa: info.razao } : {}), ...(info && info.ramo ? { ramo: info.ramo } : {}), ...(conhecida && !aprendida && info && info.cat === conhecida ? { como: info.como } : {}) });
    return { gasto: g, semCategoria: !conhecida };
  }
  const rotulo = { 'combustível': '⛽ combustível', mercado: '🛒 mercado', carro: '🚗 carro', gatos: '🐈 gatos/ração', 'construção': '🧱 construção' };
  function combustivelDoMes() {
    const gs = X.gastos.filter((g) => g.cat === 'combustível' && g.dia.startsWith(mesAtual()));
    const bruto = gs.filter((g) => g.valor > 0).reduce((a, g) => a + g.valor, 0);
    const devolvido = -gs.filter((g) => g.valor < 0).reduce((a, g) => a + g.valor, 0);
    const litros = gs.reduce((a, g) => a + (g.litros || 0), 0);
    const comLitros = gs.filter((g) => g.litros && g.valor > 0).reduce((a, g) => a + g.valor, 0);
    return { n: gs.filter((g) => g.valor > 0).length, bruto, devolvido, liquido: bruto - devolvido, litros, rl: litros && comLitros ? comLitros / litros : 0 };
  }
  function textoCombustivel() {
    const c = combustivelDoMes();
    if (!c.n && !c.devolvido) return '⛽ Nenhum abastecimento neste mês. Use: *abasteci 63* ou *abasteci 63 40 l*; quando te devolverem: *me pagaram 20 do combustível*.';
    return `⛽ Combustível no mês: ${c.n} abastecimento(s)
• Bruto: ${brl(c.bruto)}
• Devolvido: ${brl(c.devolvido)}
• *Líquido (o que saiu do seu bolso): ${brl(c.liquido)}*${c.litros ? `
• ${c.litros.toFixed(1).replace('.', ',')} L${c.rl ? ` (média ${brl(c.rl)}/L)` : ''}` : ''}`;
  }
  /** Gastos do mês por categoria, do maior para o menor (para os relatórios diário e semanal). */
  function resumoGastosMes() {
    const t = totaisDoMes(); const cats = Object.entries(t).filter(([, v]) => Math.abs(v) >= 0.01).sort((a, b) => b[1] - a[1]);
    if (!cats.length) return '💸 Gastos do mês: nada registrado ainda (use *gastei 45 mercado*, *abasteci 63* ou mande a nota fiscal).';
    const total = cats.reduce((a, [, v]) => a + v, 0);
    const linhas = cats.map(([c, v]) => `• ${rotulo[c] || c}: ${brl(v)} (${total > 0 ? Math.round(v / total * 100) : 0}%)`);
    const comb = combustivelDoMes();
    const extra = comb.devolvido ? `
  (combustível: bruto ${brl(comb.bruto)}, devolvido ${brl(comb.devolvido)})` : '';
    return `💸 Gastos do mês até agora: *${brl(total)}*\n${linhas.join('\n')}${extra}\nMaior peso: ${rotulo[cats[0][0]] || cats[0][0]}.`.replace(/\\n/g, '\n');
  }
  function textoGastos() {
    const t = totaisDoMes(); const cats = [...new Set([...Object.keys(t), ...Object.keys(X.limites)])];
    if (!cats.length) return '💸 Nenhum gasto anotado este mês. Use: *gastei 45,90 mercado*';
    return '💸 Gastos do mês:\n' + cats.map((c) => { const v = t[c] || 0, l = X.limites[c]; return `• ${c}: ${brl(v)}${l ? ` de ${brl(l)} (${Math.round(v / l * 100)}%)` : ''}`; }).join('\n') + `\nTotal: ${brl(Object.values(t).reduce((a, b) => a + b, 0))}`;
  }

  // ---------- estoque ----------
  let listaDeCompras = null; // ligado pela ponte: lista com os preços da Amazon e o cruzamento dos mercados (precos-estoque.js)
  function textoEstoque() {
    const it = Object.entries(X.estoque); if (!it.length) return '🧺 Estoque vazio. Use *estoque iniciar* para criar a lista básica.';
    // f04/UX55: "0 (contado)" e "sem contagem (marcado em falta)" são coisas diferentes; quantidade desconhecida nunca aparece como 0.
    const valor = (e) => (e.qtd != null ? (e.qtd === 0 ? '0 (contado)' : e.qtd) : emFaltaDe({ estado: estadoDe(e) }) ? 'sem contagem (marcado em falta)' : estadoDe(e) || 'não marcado');
    return '🧺 Estoque:\n' + it.map(([n, e]) => `• ${n}: ${valor(e)}${['acabou', 'acabando'].includes(estadoDe(e)) ? ' ⚠️' : ''}`).join('\n');
  }
  /** Três estados marcados com um toque. Quem ainda usa quantidade continua valendo. */
  const estadoDe = (e) => e.estado || (e.qtd == null ? null : e.qtd <= 0 ? 'acabou' : e.qtd <= e.min ? 'acabando' : 'tem');
  const emFaltaDe = require('./contagem-casa').emFalta;
  const faltando = () => Object.entries(X.estoque).filter(([, e]) => emFaltaDe({ estado: estadoDe(e) }));
  /** A lista da Casa é esta: situação, quantidade e a ficha canônica (estoque explícito; vigia só completa vazio). */
  const listaEstoque = () => require('./embalagem-item').completarLista(Object.entries(X.estoque).map(([nome, e]) => {
    const item = { nome, estado: estadoDe(e), qtd: e.qtd ?? null, minimo: e.min ?? 1 };
    // f04/UX55: só `qtd` numérica é contagem. Marcado em falta sem número é "sem_contagem", nunca zero.
    if (e.marca) item.marca = e.marca;
    if (e.qtdPacote != null) { item.qtdPacote = e.qtdPacote; item.unPacote = e.unPacote || 'un'; }
    // A vigia do mesmo produto completa campo vazio (marca/pacote); se houver conflito real, a ficha avisa.
    const A = require('./apps-casa');
    const doVigia = (estado.mercadoProd?.itens || []).filter((v) => v && chaveProduto(v.nome) === chaveProduto(nome));
    const vigia = doVigia.length === 1 ? doVigia[0] : null;
    const ficha = A.fichaCanonica({ nome, marca: e.marca || '', qtdPacote: e.qtdPacote ?? null, unPacote: e.unPacote || '' }, vigia);
    if (doVigia.length > 1) ficha.conflitos.push({ campo: 'vinculo', estoque: nome, vigia: doVigia.map((v) => v.id ?? v.nome) });
    if (ficha.marca) item.marca = ficha.marca;
    if (ficha.qtdPacote != null) { item.qtdPacote = ficha.qtdPacote; item.unPacote = ficha.unPacote || 'un'; }
    if (ficha.fonte.marca === 'vigia' || ficha.fonte.pacote === 'vigia') item.fichaFonte = ficha.fonte;
    if (ficha.conflitos.length) item.conflitos = ficha.conflitos;
    // Histórico de consumo do item: quando nasceu, quando foi usado pela última vez e quando entrou por compra.
    if (e.criado) item.criado = e.criado;
    if (e.ultimoUso) item.ultimoUso = e.ultimoUso;
    if (e.ultimoComprado) item.ultimoComprado = e.ultimoComprado;
    if (e.compras) item.compras = e.compras;
    if (e.usos) item.usos = e.usos;
    if (e.histCompras) item.histCompras = e.histCompras;
    if (e.essencial) item.essencial = true;
    if (e.recorrente) item.recorrente = true;
    if (e.validade) item.validade = e.validade;
    return item;
  }), estado).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  /** f04/UX55: o que o painel e os avisos precisam saber de cada item, à parte da lista única (que continua igual em todas as telas).
   *  contagem: só qtd numérica é contagem ("sem_contagem" nunca vira zero); emFalta: o predicado único (contagem-casa.js);
   *  definirPacoteQtd: fonte única da ação "Definir pacote e quantidade"; embalagemOpcoes: tamanhos já vistos, para essa mesma ação. */
  const infoEstoque = (lista = listaEstoque()) => {
    const EM = require('./embalagem-item'), info = {};
    for (const item of lista) {
      const contagem = Number.isFinite(item.qtd) ? 'contada' : 'sem_contagem';
      const falta = emFaltaDe(item);
      const pacoteAConfirmar = falta && EM.aConfirmar(item, estado);
      const i = { contagem, emFalta: falta, definirPacoteQtd: falta && (contagem === 'sem_contagem' || !!pacoteAConfirmar) };
      if (pacoteAConfirmar) i.embalagemOpcoes = EM.opcoesDeEmbalagem(item.nome, estado).map((m) => ({ qtd: m.qtd, un: m.un, rotulo: EM.rotuloMedida(m) }));
      info[item.nome] = i;
    }
    return info;
  };
  function marcarEstoque(nome, est, { criar = false } = {}) {
    if (!['tem', 'acabando', 'acabou'].includes(est)) return false;
    let k = Object.keys(X.estoque).find((x) => chaveProduto(x) === chaveProduto(nome));
    if (!k) {
      k = String(nome).trim().toLowerCase();
      if (!criar || !k || ['__proto__', 'constructor', 'prototype'].includes(k) || Object.keys(X.estoque).length >= 80) return false;
      X.estoque[k] = { qtd: null, min: 1, criado: Date.now() };
    }
    X.estoque[k].estado = est; X.estoque[k].qtd = null; salvarEstado(); return true;
  }
  function marcarEssencial(nome, sim) {
    const k = Object.keys(X.estoque).find((x) => chaveProduto(x) === chaveProduto(nome));
    if (!k) return false;
    if (sim) X.estoque[k].essencial = true; else delete X.estoque[k].essencial;
    salvarEstado(); return true;
  }
  function marcarRecorrente(nome, sim) {
    const k = Object.keys(X.estoque).find((x) => chaveProduto(x) === chaveProduto(nome));
    if (!k) return false;
    if (sim) X.estoque[k].recorrente = true; else delete X.estoque[k].recorrente;
    salvarEstado(); return true;
  }
  function definirValidade(nome, data) {
    const k = Object.keys(X.estoque).find((x) => chaveProduto(x) === chaveProduto(nome));
    if (!k) return false;
    if (data && !/^\d{4}-\d{2}-\d{2}$/.test(String(data))) return false;
    if (data) X.estoque[k].validade = String(data); else delete X.estoque[k].validade;
    salvarEstado(); return true;
  }
  function quantidadeEstoque(nome, quantidade) {
    const k = Object.keys(X.estoque).find((x) => chaveProduto(x) === chaveProduto(nome));
    const qtd = String(quantidade ?? '').trim();
    if (!k || !/^\d{1,3}$/.test(qtd)) return false;
    X.estoque[k].qtd = Number(qtd);
    delete X.estoque[k].estado;
    salvarEstado();
    return true;
  }
  function tirarEstoque(nome) {
    const alvo = chaveProduto(nome);
    const k = Object.keys(X.estoque).find((x) => chaveProduto(x) === alvo)
      || (Object.prototype.hasOwnProperty.call(X.estoque, nome) ? nome : null);
    if (!k || ['__proto__', 'constructor', 'prototype'].includes(k)) return false;
    delete X.estoque[k]; salvarEstado(); return true;
  }
  /**
   * Corrige nome, marca e tamanho de um produto já cadastrado — a lista única da Casa.
   * Renomear move a chave preservando situação, quantidade e mínimo; a vigia de preço do
   * mesmo nome é renomeada junto pelo painel (mercado.js), nunca duplicada.
   */
  /** Quantidade disponível (vazio = desconhecida, diferente de 0) e mínimo; valida antes de gravar. */
  function opcoesEstoque(nome, { disponivel, minimo } = {}) {
    const k = Object.keys(X.estoque).find((x) => chaveProduto(x) === chaveProduto(nome));
    if (!k) return false;
    const disp = disponivel === undefined ? undefined : String(disponivel ?? '').trim();
    const min = minimo === undefined ? undefined : String(minimo ?? '').trim();
    if (disp !== undefined && disp !== '' && !/^\d{1,3}$/.test(disp)) return false;
    if (min !== undefined && min !== '' && !/^\d{1,3}$/.test(min)) return false;
    const e = X.estoque[k];
    if (disp !== undefined) {
      if (disp === '') { e.qtd = null; }
      else { e.qtd = Number(disp); delete e.estado; }
    }
    if (min !== undefined) e.min = min === '' ? 1 : Number(min);
    salvarEstado();
    return true;
  }
  function editarEstoque(nomeAtual, { nome, marca = '', qtdPacote = null, unPacote = '', disponivel, minimo } = {}) {
    const k = Object.keys(X.estoque).find((x) => chaveProduto(x) === chaveProduto(nomeAtual));
    if (!k) return false;
    const limpar = (x, max) => String(x ?? '').replace(/[\u0000-\u001f*_~\x60]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
    const novo = limpar(nome, 60), novaMarca = limpar(marca, 40);
    const numero = String(qtdPacote ?? '').trim();
    const semTamanho = !numero;
    const qtd = semTamanho ? null : Number(numero.replace(',', '.'));
    const un = String(unPacote || '').toLowerCase();
    if (!norm1(novo) || ['__proto__', 'constructor', 'prototype'].includes(novo.toLowerCase())) return false;
    if (!semTamanho && !(/^\d+(?:[.,]\d{1,3})?$/.test(numero) && qtd > 0 && qtd <= 100000 && ['kg', 'g', 'l', 'ml', 'un'].includes(un) && !(un === 'un' && !Number.isInteger(qtd)))) return false;
    if (Object.keys(X.estoque).some((x) => x !== k && norm1(x) === norm1(novo))) return false;
    const disp = disponivel === undefined ? undefined : String(disponivel ?? '').trim();
    const min = minimo === undefined ? undefined : String(minimo ?? '').trim();
    if (disp !== undefined && disp !== '' && !/^\d{1,3}$/.test(disp)) return false;
    if (min !== undefined && min !== '' && !/^\d{1,3}$/.test(min)) return false;
    const e = X.estoque[k];
    if (novo !== k) { delete X.estoque[k]; X.estoque[novo] = e; }
    if (novaMarca) e.marca = novaMarca; else delete e.marca;
    if (semTamanho) { delete e.qtdPacote; delete e.unPacote; } else { e.qtdPacote = qtd; e.unPacote = un; }
    if (disp !== undefined) { if (disp === '') e.qtd = null; else { e.qtd = Number(disp); delete e.estado; } }
    if (min !== undefined) e.min = min === '' ? 1 : Number(min);
    salvarEstado();
    return { antes: k, nome: novo, marca: novaMarca, qtdPacote: qtd, unPacote: semTamanho ? '' : un };
  }
  /** Nota fiscal lida: o que foi comprado volta a "tem" e anota a compra. Só casa quando todas as palavras
   *  do item (sem a medida) estão no nome da nota, e o item mais específico ganha: "leite condensado" na nota
   *  marca o item "leite condensado", nunca o "leite" genérico. A quantidade já contada não é apagada. */
  function comprou(nomes) {
    const notas = (Array.isArray(nomes) ? nomes : [nomes]).map((n) => tokensProduto(n)).filter((t) => t.length);
    if (!notas.length) return;
    for (const q of notas) {
      const candidatos = Object.entries(X.estoque)
        .map(([nome, e]) => ({ e, p: tokensProduto([nome, e.marca].filter(Boolean).join(' ')) }))
        .filter((c) => c.p.length && c.p.every((x) => q.includes(x)));
      if (!candidatos.length) continue;
      const maior = Math.max(...candidatos.map((c) => c.p.length));
      for (const c of candidatos.filter((c) => c.p.length === maior)) {
        c.e.estado = 'tem';
        c.e.ultimoComprado = Date.now();
        c.e.compras = (c.e.compras || 0) + 1;
        c.e.histCompras = [...(c.e.histCompras || []), c.e.ultimoComprado].slice(-24);
      }
    }
    salvarEstado();
  }
  function aprenderLoja(estab, cat) { X.estabCats = X.estabCats || {}; X.estabCats[norm1(estab)] = cat; }
  const duas = (t) => norm1(String(t || '').replace(/^nota /i, '')).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 2).join(' ');
  function revisarPelasNotas() {
    const notas = (X.gastos || []).filter((g) => g.nota && g.cat && g.cat !== 'outros' && g.cat !== 'combustível');
    let mudou = 0;
    for (const g of X.gastos || []) {
      if (!g.banco || g.cat !== 'combustível') continue;
      const nome = g.estab || g.desc;
      if (pistaDoNome(nome) === 'combustível' || duas(nome).split(' ').length < 2) continue;
      const nota = notas.find((n) => duas(n.desc) === duas(nome));
      if (!nota) continue;
      g.cat = nota.cat; g.como = 'pela nota da loja'; aprenderLoja(nome, nota.cat); mudou++;
    }
    if (mudou) salvarEstado();
    return mudou;
  }
  revisarPelasNotas();
  const conferindoVigias = new Set();
  const vigiasPainel = () => X.vigias.map((v) => {
    let site = 'loja'; try { site = new URL(v.url).hostname.replace(/^www\./, ''); } catch { /* link ruim */ }
    const barato = v.ultimo && v.ultimo <= v.alvo;
    const tipo = conferindoVigias.has(v.id) ? 'buscando' : v.falhas ? 'falhou' : barato ? 'barato' : v.ultimo ? 'nada' : 'nunca';
    return { origem: 'link', id: v.id, nome: `Anúncio em ${site}`, pago: `Avisar em ${brl(v.alvo)} ou menos`, link: /^https:\/\//.test(v.url) ? v.url : '', tipo,
      resultado: v.ultimo ? { valor: v.ultimo, loja: site, conferido: v.sucesso || 0 } : null,
      texto: tipo === 'buscando' ? 'Conferindo o anúncio…' : v.falhas ? 'Não consegui ler o preço. Confira o anúncio diretamente.' : v.ultimo ? `Último preço: ${brl(v.ultimo)}.` : 'Ainda não conferi.' };
  });
  function tirarVigia(id) { const n = X.vigias.length; X.vigias = X.vigias.filter((v) => v.id !== Number(id)); if (n === X.vigias.length) return false; salvarEstado(); return true; }
  // Acha pelo nome falado SEM acertar o item errado: igualdade canônica → mesmas palavras → o mais específico.
  // A marca conta como palavra do item ("cafe melitta" acha o item "café" de marca Melitta) e a medida não
  // ("arroz 5kg" e "arroz 1kg" são o mesmo item). Só cai no que contém quando não há melhor.
  const achaItem = (nome) => {
    const chaves = Object.keys(X.estoque);
    const alvo = chaveProduto(nome), alvoT = tokensProduto(nome);
    const igual = chaves.find((k) => chaveProduto(k) === alvo);
    if (igual) return igual;
    const com = chaves.map((k) => ({ k, p: tokensProduto([k, X.estoque[k] && X.estoque[k].marca].filter(Boolean).join(' ')) }));
    const mesmo = com.find((c) => c.p.length && c.p.length === alvoT.length && c.p.every((x) => alvoT.includes(x)));
    if (mesmo) return mesmo.k;
    // falou mais do que o item ("arroz integral" → item "arroz integral")
    const falouMais = com.filter((c) => c.p.length && c.p.every((x) => alvoT.includes(x))).sort((a, b) => b.p.length - a.p.length);
    if (falouMais.length) return falouMais[0].k;
    // falou menos ("cafe" com itens "cafe torrado" e "cafe descafeinado"): o mais genérico e, em empate, o primeiro
    const falouMenos = com.filter((c) => c.p.length && alvoT.every((x) => c.p.includes(x))).sort((a, b) => a.p.length - b.p.length);
    return falouMenos.length ? falouMenos[0].k : null;
  };

  async function lerVigia(v) {
    // Pedido do dono (17/12/2026): o site das lojas não é mais lido; o link fica salvo no painel.
    if (require('./links-compra').urlDaLoja(v.url)) return;
    if (conferindoVigias.has(v.id)) return;
    conferindoVigias.add(v.id);
    v.checado = Date.now();
    try {
      const p = extrairPreco(await consultarPagina(v.url, 1, 6000));
      if (!X.vigias.includes(v)) return;
      if (p == null) { v.falhas = (v.falhas || 0) + 1; return; }
      v.falhas = 0;
      v.ultimo = p;
      v.sucesso = Date.now();
      if (p > v.alvo) { delete v.avisado; return; }
      if (v.avisado === p) return;
      const entrega = await enviar('🏷️ *Preço-alvo atingido* — ' + brl(p) + ' (alvo ' + brl(v.alvo) + ').\n' + v.url);
      if (entrega !== false && entrega !== 'mudo') v.avisado = p;
    } catch (e) { if (v.sucesso < v.checado || !v.sucesso) v.falhas = (v.falhas || 0) + 1; log('! vigia ' + v.id + ': ' + e.message); }
    finally { conferindoVigias.delete(v.id); salvarEstado(); }
  }
  function conferirVigia(id) {
    const v = X.vigias.find((x) => x.id === Number(id));
    if (!v) return false;
    lerVigia(v).catch((e) => log('! vigia ' + v.id + ': ' + e.message));
    return true;
  }

  let avisandoEstoque = false;
  async function avisarEstoque(agora) {
    if (avisandoEstoque || agora.getHours() < 9 || agora.getHours() >= 21) return;
    const baixos = faltando().map(([nome]) => nome).sort();
    const avisados = X.estoqueAlertados || String(X.estoqueAvisado || '').split('|').filter(Boolean);
    const novos = baixos.filter((nome) => !avisados.includes(nome));
    avisandoEstoque = true;
    try {
      if (novos.length) {
        const texto = '🧺 Para comprar: ' + novos.slice(0, 8).join(', ') + (novos.length > 8 ? ' e mais ' + (novos.length - 8) : '') + '.\nVeja a lista completa em Casa → Lista de compras.';
        const entrega = await enviar(texto);
        if (entrega === false || entrega === 'mudo') return;
      }
      if (novos.length || baixos.length !== avisados.length) {
        X.estoqueAlertados = baixos;
        salvarEstado();
      }
    } catch (e) { log('! estoque: aviso não entregue: ' + e.message); }
    finally { avisandoEstoque = false; }
  }

  // ---------- tique (a cada 5 min) ----------
  async function tique() {
    const agora = new Date(); const h = agora.getHours();
    await avisarEstoque(agora);
    for (const v of X.vigias) if (Date.now() - (v.checado || 0) >= 6 * 3600000) await lerVigia(v);
    // relatório semanal: segunda 09:00
    if (agora.getDay() === 1 && h >= 9 && X.relatorioSemana !== dia(agora)) { X.relatorioSemana = dia(agora); salvarEstado(); await enviar(relatorio()); }
  }

  // ---------- relatórios ----------
  function usoTokens(dias = 7) {
    const arq = path.join(base, 'registros', 'uso.jsonl'); const por = {}; let n = 0;
    try { for (const l of fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean)) { const j = JSON.parse(l); if (Date.now() - j.t > dias * 86400000) continue; const m = (por[j.m] = por[j.m] || { n: 0, e: 0, s: 0, usd: 0 }); m.n++; m.e += j.e; m.s += j.s; m.usd += j.usd || 0; n++; } } catch { /* sem dados */ }
    if (!n) return '🪙 Sem registro de uso ainda (começa a contar a partir de agora).';
    return `🪙 Uso do Claude nos últimos ${dias} dias:\n` + Object.entries(por).map(([m, v]) => `• ${m}: ${v.n} chamadas, ${v.e + v.s} tokens${v.usd ? `, ~US$ ${v.usd.toFixed(2)}` : ''}`).join('\n');
  }
  function relatorio() {
    let rec = 0, env = 0, err = 0;
    for (let i = 0; i < 7; i++) { const d = new Date(); d.setDate(d.getDate() - i); try { const j = JSON.parse(fs.readFileSync(path.join(base, 'registros', dia(d) + '.json'), 'utf8')); rec += (j.recebidas || {}).total || 0; env += (j.enviadas || {}).total || 0; err += (j.erros || {}).total || 0; } catch { /* sem arquivo */ } }
    return `📊 Semana\nMensagens: ${rec} recebidas, ${env} enviadas, ${err} erros.\n${relatorioMercado()}\n${resumoCompromissos()}\n${usoTokens(7)}`;
  }

  // ---------- estilo, rastreio automático, compras ----------
  /** Últimas mensagens suas (para escrever no seu tom). */
  function estilo(n = 15) {
    const out = [];
    try {
      const arqs = fs.readdirSync(pastaHist).filter((f) => f.endsWith('.jsonl')).sort().reverse().slice(0, 2);
      for (const a of arqs) for (const l of fs.readFileSync(path.join(pastaHist, a), 'utf8').split('\n').reverse()) {
        try { const j = JSON.parse(l); if (j.de === 'você' && j.x.length > 8 && j.x.length < 300 && !/^\[/.test(j.x)) out.push(j.x); } catch { /* linha ruim */ }
        if (out.length >= n) return out;
      }
    } catch { /* sem histórico */ }
    return out;
  }
  async function sugerirParabens(nome) {
    const amostras = estilo(15);
    return (await claude('haiku', `Aniversariante: ${nome}`, `Escreva UMA mensagem curta de parabéns em português do Brasil para o aniversariante, no estilo das mensagens de Carlos abaixo (mesmo jeito de falar, gírias, emojis, tamanho).${amostras.length ? '\nMensagens de Carlos:\n- ' + amostras.join('\n- ') : ''}\nResponda só com a mensagem, sem aspas.`)).trim().replace(/^"|"$/g, '');
  }
  const RX_RASTREIO = /\b([A-Z]{2}\d{9}[A-Z]{2})\b/g;
  function adicionarEncomenda(cod, nome = '') {
    cod = cod.toUpperCase();
    if (X.encomendas.some((e) => e.cod === cod)) return false;
    X.encomendas.push({ id: ++X.seq, cod, nome, desde: dia() }); salvarEstado(); return true;
  }
  /** Código dos Correios dito em qualquer conversa entra na lista de encomendas sozinho. */
  async function detectarRastreio(contato, texto) {
    for (const [, cod] of String(texto || '').toUpperCase().matchAll(RX_RASTREIO)) if (adicionarEncomenda(cod, contato)) await enviar(`📦 Achei um código de rastreio em ${contato}: ${cod}. Guardei. https://rastreamento.correios.com.br/app/index.php?objetos=${cod}`);
  }
  const buscaLoja = (q) => [`Mercado Livre: https://lista.mercadolivre.com.br/${encodeURIComponent(q.replace(/\s+/g, '-'))}`, `Shopee: https://shopee.com.br/search?keyword=${encodeURIComponent(q)}`, `Petlove: https://www.petlove.com.br/busca?q=${encodeURIComponent(q)}`, `Amazon: https://www.amazon.com.br/s?k=${encodeURIComponent(q)}`];
  function comparar(q) {
    const alvo = norm0(q);
    const vig = X.vigias.filter((v) => v.ultimo && norm0(v.url).includes(alvo.split(' ')[0]));
    return `🛒 ${q}\n` + (vig.length ? 'Preços que já acompanho:\n' + vig.sort((a, b) => a.ultimo - b.ultimo).map((v) => `• ${brl(v.ultimo)} — ${v.url}`).join('\n') + '\n' : '') + 'Procurar em:\n' + buscaLoja(q).map((l) => '• ' + l).join('\n') + '\nPara eu vigiar: *vigia <link do anúncio> <preço alvo>*. Comprar é sempre com você.';
  }
  const norm0 = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function carrinho() {
    const baixos = faltando().map(([n]) => n);
    if (!baixos.length) return '🛒 Nada no mínimo agora. Seu estoque está ok.';
    return '🛒 Carrinho sugerido (nada foi comprado):\n' + baixos.map((n) => `• ${n}\n   ${buscaLoja(n).slice(0, 2).join('\n   ')}`).join('\n');
  }

  // ---------- comandos ----------
  async function comando(t, bruto = t) {
    let m; const orig = String(bruto).trim();
    if ((m = t.match(/^(?:historico|busca no historico|buscar no historico|procura no historico)\s+(.{2,})$/))) return buscar(m[1]);
    if ((m = t.match(/^limite\s+(\S+)\s+([\d.,]+)$/))) { const c = categoriaDe(m[1]); if (c !== m[1]) delete X.limites[m[1]]; X.limites[c] = num(m[2]); salvarEstado(); return `✅ Limite de ${c}: ${brl(X.limites[c])} por mês.`; }
    if ((m = t.match(/^abasteci\s+(?:r\$\s*)?(\d{1,5}(?:[.,]\d{1,2})?)(?:\s+(?:com\s+)?(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:l|lt|litros?))?(?:\s+.*)?$/))) {
      const litros = m[2] ? Number(m[2].replace(',', '.')) : 0;
      const g = adicionarGasto(Number(m[1].replace(',', '.')), 'combustível', 'abastecimento', litros ? { litros } : {});
      return `⛽ Anotado: ${brl(g.valor)}${litros ? ` (${litros.toFixed(1).replace('.', ',')} L, ${brl(g.valor / litros)}/L)` : ''}.\n${textoCombustivel()}`;
    }
    if ((m = t.match(/^(?:me\s+)?(?:pagaram|devolveram|reembolsaram|ressarciram)\s+(?:r\$\s*)?(\d{1,5}(?:[.,]\d{1,2})?)(?:\s+(?:do|de|da|no)\s+(combustivel|gasolina|abastecimento|posto))?(?:\s+.*)?$/)) && (m[2] || /combustivel|gasolina|abastec/.test(t))) {
      const g = adicionarGasto(-Number(m[1].replace(',', '.')), 'combustível', 'devolvido pelos amigos');
      return `⛽ Anotado: devolveram ${brl(-g.valor)}.\n${textoCombustivel()}`;
    }
    if (/^(combustivel|gasto (?:de |com )?combustivel|gasolina|abastecimentos)$/.test(t)) return textoCombustivel();
    if ((m = t.match(/^(?:apaga|apagar|remove|desfaz)\s+gasto\s+(\d+)$/))) {
      const g = X.gastos.find((x) => x.id === Number(m[1]));
      if (!g) return null;
      X.gastos = X.gastos.filter((x) => x !== g); salvarEstado(); return `🗑️ Removi o gasto nº ${g.id} (${brl(g.valor)} em ${g.cat}).`;
    }
    if ((m = t.match(/^categoria\s+(\d+)\s+(.+)$/))) {
      const g = X.gastos.find((x) => x.id === Number(m[1]));
      if (!g) return null;
      g.cat = categoriaDe(m[2]); g.confirmado = true; delete g.como;
      let mais = 0;
      if (g.estab) {
        aprenderLoja(g.estab, g.cat);
        for (const y of X.gastos) if (y !== g && y.banco && y.cat === 'outros' && !y.confirmado && norm1(y.estab) === norm1(g.estab)) { y.cat = g.cat; mais++; } // as outras compras da mesma loja
      }
      salvarEstado(); return `🏷️ Gasto nº ${g.id} (${brl(g.valor)}) agora é de *${g.cat}*.${mais ? ` Mudei também ${mais === 1 ? 'outra compra' : `outras ${mais} compras`} nessa loja.` : ''}`;
    }
    // áudio: "gastei 23 e 50 na farmácia" = 23,50; "gastei 20 e 13,50 ..." é ambíguo → pergunta em vez de anotar 20 em "e"
    if (/^gastei\s/.test(t)) t = t.replace(/^(gastei\s+(?:r\$\s*)?\d{1,5}) e (\d{2})(?![\d,.])/, '$1,$2');
    if (/^gastei\s+(?:r\$\s*)?\d[\d.,]*\s+e\s+\d/.test(t)) return '🤔 Não entendi o valor. Diga de novo, por exemplo: *gastei 23,50 farmácia*.';
    if ((m = t.match(/^gastei\s+(?:r\$\s*)?(\d[\d.,]*)(?:\s+(?:reais|real|conto|contos))?$/))) {
      const g = adicionarGasto(num(m[1]), 'outros', '');
      perguntar(`${brl(g.valor)}: em que foi?`, ['Mercado', 'Combustível', 'Carro', 'Saúde', 'Gatos', 'Construção', 'Outros'].map((k) => `Gasto ${g.id}: ${k}`)).catch(() => false);
      return `💸 Anotei ${brl(g.valor)}. Toque na enquete para dizer em que foi (ou responda *categoria ${g.id} mercado*).`;
    }
    if ((m = t.match(/^gastei\s+(?:r\$\s*)?(\d[\d.,]*)\s+(?:(?:reais|real|conto|contos)\s+)?(?:em\s+|no\s+|na\s+|de\s+|com\s+)?(\S+)(?:\s+(.*))?$/))) { // "gastei 20 reais no mercado" (áudio): "reais" não é a categoria
      const v = num(m[1]); const g = adicionarGasto(v, m[2], m[3] || '');
      const tot = totaisDoMes()[g.cat], lim = X.limites[g.cat] || X.limites[m[2]];
      return `💸 Anotado: ${brl(v)} em ${g.cat}. Mês: ${brl(tot)}${lim ? ` de ${brl(lim)} (${Math.round(tot / lim * 100)}%)${tot >= lim ? ' 🚨 limite estourado' : tot >= lim * 0.8 ? ' ⚠️ passou de 80%' : ''}` : ''}.`;
    }
    if (/^(gastos|gastos do mes)$/.test(t)) return resumoGastosMes() + '\n' + textoGastos().split('\n').filter((l) => /de R\$/.test(l)).join('\n');
    if (t === 'estoque iniciar') { for (const [n, mn] of ESTOQUE_PADRAO) X.estoque[n] = X.estoque[n] || { qtd: null, min: mn }; salvarEstado(); return '🧺 Criei a lista básica. Diga as quantidades: *estoque tapioca 2*, *estoque cafe 1*...\n' + textoEstoque(); }
    { // "põe arroz, feijão e ketchup na lista de compras" / "lista add arroz; feijão" → entram na lista da Casa (estoque marcado como acabou)
      const ml = /^\s*lista(?: de compras)?\s*(?:add|adiciona|adicionar|\+|:)\s*([\s\S]+)$/i.exec(bruto) || /^\s*(?:p[oõ]e[nm]?|coloca[mn]?|bota[mn]?|adiciona[mn]?|anota[mn]?|inclu[ií][mn]?)\s+([\s\S]+?)\s+na\s+lista(?:\s+de\s+compras)?\b/i.exec(bruto);
      if (ml) {
        const itens = ml[1].split(/\s*(?:;|,|\n|\s+e\s+)\s*/).map((x) => x.replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim()).filter((x) => x.length >= 2 && x.length <= 60).slice(0, 40);
        if (itens.length) {
          const entrou = [], jaTinha = [], semLugar = [];
          for (const it of itens) {
            const ja = Object.keys(X.estoque).find((k) => norm1(k) === norm1(it));
            if (ja && estadoDe(X.estoque[ja]) === 'acabou') { jaTinha.push(it); continue; }
            if (marcarEstoque(it, 'acabou', { criar: true })) entrou.push(it); else semLugar.push(it);
          }
          return '🧺 ' + (entrou.length ? 'Coloquei ' + entrou.length + ' item(ns) na lista de compras: ' + entrou.join(', ') + '.' : 'Nada novo entrou na lista de compras.')
            + (jaTinha.length ? '\nJá estavam na lista: ' + jaTinha.join(', ') + '.' : '') + (semLugar.length ? '\n⚠️ Sem espaço (limite de 80 itens da casa): ' + semLugar.join(', ') + '.' : '')
            + '\nVocê vê tudo no painel, em Casa. Para o mais barato: *mais barato amazon ' + itens.slice(0, 3).join('; ') + '...*' + (/amazon/i.test(bruto) ? '\n(Não pesquisei na Amazon neste comando; peça "mais barato amazon ..." com os itens.)' : '');
        }
      }
    }
    if (listaDeCompras && /^(lista de compras( local)?|lista local)$/.test(t)) return listaDeCompras(/local/.test(t));
    if (/^(estoque|lista de compras)$/.test(t)) return textoEstoque();
    if ((m = t.match(/^estoque\s+(.+?)\s+(\d+)$/))) { const k = achaItem(m[1]) || m[1]; X.estoque[k] = X.estoque[k] || { qtd: null, min: 1 }; X.estoque[k].qtd = Number(m[2]); delete X.estoque[k].estado; salvarEstado(); return `🧺 ${k}: ${m[2]}.` + (X.estoque[k].qtd <= X.estoque[k].min ? ' ⚠️ no mínimo, vou lembrar de repor.' : ''); }
    if ((m = t.match(/^(?:usei|acabou)\s+(.+?)(?:\s+(\d+))?$/))) { const k = achaItem(m[1]); if (!k) return null; const e = X.estoque[k]; if (e.qtd == null && t.startsWith('usei')) { // f04/UX55: sem contagem não há saldo para baixar; só o que foi dito com número vira consumo
      e.ultimoUso = Date.now();
      if (m[2]) { e.usos = [...(e.usos || []), { em: Date.now(), qtd: Number(m[2]) }].slice(-40); try { require('./estoque-ledger').registrarEvento(X, { tipo: 'consumo', item: k, qtd: -Number(m[2]), em: Date.now(), origem: 'comando' }); } catch { /* o anel de usos continua valendo */ } }
      salvarEstado(); return `🧺 ${k}: anotei o uso, mas o item está sem contagem (não tirei nada do estoque). Informe a quantidade para eu acompanhar e avisar quando repor.`; }
    const usada = m[2] ? Number(m[2]) : (t.startsWith('acabou') ? (e.qtd || 1) : 1); e.ultimoUso = Date.now(); e.qtd = Math.max(0, (e.qtd == null ? 1 : e.qtd) - usada); e.usos = [...(e.usos || []), { em: Date.now(), qtd: usada }].slice(-40); try { require('./estoque-ledger').registrarEvento(X, { tipo: 'consumo', item: k, qtd: -usada, em: Date.now(), origem: 'comando' }); } catch { /* o anel de usos continua valendo */ } delete e.estado; salvarEstado(); return `🧺 ${k}: ${e.qtd}.` + (e.qtd <= e.min ? ' ⚠️ hora de repor.' : ''); }
    if ((m = t.match(/^minimo\s+(.+?)\s+(\d+)$/))) { const k = achaItem(m[1]); if (!k) return null; X.estoque[k].min = Number(m[2]); salvarEstado(); return `🧺 Aviso de ${k} com ${m[2]} ou menos.`; }
    if ((m = t.match(/^vigia\s+(https:\/\/\S+)\s+([\d.,]+)$/)) && require('./links-compra').urlDaLoja(orig)) {
      const r = require('./links-compra').criarLinksCompra({ estado, salvarEstado }).colar(orig.match(/https:\/\/\S+/)[0]);
      return 'Por enquanto não leio o site das lojas.' + (r.ok ? ' Salvei o link no painel, em Casa › Links para comprar.' : '') + ' Para acompanhar o preço pelos apps, peça: quanto custa o produto.';
    }
    if ((m = t.match(/^vigia\s+(https:\/\/\S+)\s+([\d.,]+)$/))) { const v = { id: ++X.seq, url: orig.match(/https:\/\/\S+/)[0], alvo: num(m[2]) }; X.vigias.push(v); salvarEstado(); return `🏷️ Vigiando (nº ${v.id}) até ficar em ${brl(v.alvo)} ou menos. Confiro a cada 6 h e só aviso; compra é sua.`; }
    if (/^vigias$/.test(t)) return X.vigias.length ? '🏷️ Vigias:\n' + X.vigias.map((v) => `${v.id}. alvo ${brl(v.alvo)}${v.ultimo ? `, último ${brl(v.ultimo)}` : ''} — ${v.url}`).join('\n') : '🏷️ Nenhum vigia. Use: *vigia https://... 89,90*';
    if ((m = t.match(/^tira vigia\s+(\d+)$/))) { X.vigias = X.vigias.filter((v) => v.id !== Number(m[1])); salvarEstado(); return '🗑️ Vigia removido.'; }
    if ((m = t.match(/^rastrei[ao]\s+([a-z]{2}\d{9}[a-z]{2})(?:\s+(.*))?$/))) { const cod = m[1].toUpperCase(); const ja = X.encomendas.find((e) => e.cod === cod); if (ja) { if (!ja.nome && m[2]) { ja.nome = m[2]; salvarEstado(); } return `📦 ${cod} já está na lista${ja.nome ? ` (${ja.nome})` : ''}. Acompanhe: https://rastreamento.correios.com.br/app/index.php?objetos=${cod}`; } X.encomendas.push({ id: ++X.seq, cod, nome: m[2] || '', desde: dia() }); salvarEstado(); return `📦 Guardei ${cod}. Acompanhe: https://rastreamento.correios.com.br/app/index.php?objetos=${cod}`; }
    if (/^encomendas$/.test(t)) return X.encomendas.length ? '📦 Encomendas:\n' + X.encomendas.map((e) => `${e.id}. ${e.cod} ${e.nome} — https://rastreamento.correios.com.br/app/index.php?objetos=${e.cod}`).join('\n') + '\nQuando chegar: *entregue <nº>*' : '📦 Nenhuma encomenda. Use: *rastreia AA123456789BR fone*';
    if ((m = t.match(/^entregue\s+(\d+)$/))) { X.encomendas = X.encomendas.filter((e) => e.id !== Number(m[1])); salvarEstado(); return '📦 Ok, tirei da lista.'; }
    if (/^(minha situacao|contas)$/.test(t)) return `📋 Situação\nSaldo: ainda não conectado ao banco (depende do Pluggy).\n${resumoCompromissos()}\n${textoGastos()}\n${X.encomendas.length ? '📦 ' + X.encomendas.length + ' encomenda(s) a caminho.' : ''}\n${textoEstoque()}`;
    if ((m = t.match(/^compara(?:r)?\s+(.{3,})$/))) return comparar(orig.slice(t.length - m[1].length));
    if (/^carrinho(?: sugerido)?$/.test(t)) return carrinho();
    if (/^(relatorio|relatorio semanal)$/.test(t)) return relatorio();
    if (/^(uso|gasto de tokens|tokens)$/.test(t)) return usoTokens(7);
    if ((m = t.match(/^traduz(?:ir)?\s+(?:para\s+(?:o\s+)?)?(ingles|espanhol|frances|italiano|alemao|portugues)\s*[:\-]?\s*(.+)$/s))) {
      const texto = orig.slice(t.length - m[2].length);
      return '🌐 ' + (await claude('haiku', texto, `Traduza o texto do usuário para ${m[1]}. Responda só com a tradução.`)).trim();
    }
    if ((m = t.match(/^redige\s+(.{8,})$/s))) {
      const pedido = orig.slice(t.length - m[1].length);
      const r = await claude('sonnet', pedido, 'Você redige mensagens em português do Brasil para Carlos, em tom direto e educado, sem inventar fatos nem dados pessoais (use [CPF], [protocolo] como marcadores). Para reclamações (Reclame Aqui, Procon): fatos, o que ele quer, prazo. Para comparar planos: liste critérios e uma proposta de contraproposta. Devolva só o rascunho.');
      return `✍️ Rascunho (nada foi enviado):\n\n${r.trim()}`;
    }
    return null;
  }

  const lojaConhecida = (estab) => (X.estabCats || {})[norm1(estab)] || null;
  return { definirListaDeCompras: (f) => { listaDeCompras = f; }, lojaConhecida, listaEstoque, infoEstoque, marcarEstoque, marcarEssencial, marcarRecorrente, definirValidade, quantidadeEstoque, opcoesEstoque, tirarEstoque, editarEstoque, comprou, vigiasPainel, conferirVigia, tirarVigia, aprenderLoja, categoriaDe, comando, tique, registrarMensagem, buscar, relatorio, usoTokens, sugerirParabens, detectarRastreio, adicionarEncomenda, estilo, carrinho, adicionarGasto, lancarCompraBanco, resumoGastosMes, textoCombustivel };
}
module.exports = { criarExtras, extrairPreco, buscarPagina };
