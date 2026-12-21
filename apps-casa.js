'use strict';
/**
 * Ofertas e preços da Casa pelos apps do celular (pedido do dono, 16/12/2026).
 *
 * - Uma fila só para o celular: um app por vez. O que o dono pede passa na frente do automático,
 *   e o mesmo pedido não entra duas vezes.
 * - Mercados: lê as ofertas dos apps do Fort, do Catarinão e do Brasil Atacadista.
 * - Lojas: procura os itens da Casa nos apps da Amazon, do Mercado Livre e da Shopee e cruza as
 *   páginas de promoção com esses itens.
 * - Preço bom (menor dos últimos 90 dias ou 15% abaixo do que o dono costuma pagar) vira aviso.
 * Só leitura: nada de carrinho, pedido ou pagamento.
 */
const fs = require('node:fs');
const horaSp = require('./hora-sp');
const { chaveProduto, tokensProduto } = require('./util');
const { outroTipo, ingredienteNoTitulo } = require('./tipo-produto');
const M = require('./medida-preco');
const L = require('./marketplaces/apps-leitores');
const { MERCADOS, LOJAS } = require('./marketplaces/apps-celular');

const DIA = 86400000, HORA = 3600000;
const PADRAO = { mercados: ['07:00', '12:00', '18:00'], lojas: ['09:00', '14:00', '20:00'] };
const ROTULO_GRUPO = { mercados: 'Ofertas dos mercados', lojas: 'Preços das lojas' };
const emApp = (loja) => ({ fort: 'no Fort (app)', catarinao: 'no Catarinão (app)', brasilAtacadista: 'no Brasil Atacadista (app)', amazon: 'na Amazon (app)', mercadoLivre: 'no Mercado Livre (app)', shopee: 'na Shopee (app)' })[loja] || 'no app';

const semMedida = (s) => String(s || '').replace(/\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litros?|un|unidades?|rolos?|metros?|m)\b/gi, ' ');
const CONECTORES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'ou', 'com', 'sem', 'para', 'por', 'em', 'no', 'na', 'nos', 'nas', 'um', 'uma', 'uns', 'umas', 'ao', 'aos', 'a', 'o', 'os', 'as', 'tipo', 'marca', 'sabor']);
// Palavras de propósito geral que podem faltar no título do anúncio sem trocar o produto
// (ex.: "sabão roupas líquido refil" x "Brilhante Sabão Líquido Limpeza Total Refil 900ml").
const OPCIONAIS = new Set(['roupa', 'liquido', 'refil', 'integral', 'tradicional', 'extra', 'forte', 'suave', 'pacote', 'unidade', 'limpeza', 'total', 'brilhante']);
function palavrasProduto(s) {
  const t = semMedida(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\bnescafe\b/g, 'cafe').replace(/[^a-z0-9]+/g, ' ').trim();
  return t.split(/\s+/).filter((w) => w && !/^\d+(?:[.,]\d+)?$/.test(w) && !CONECTORES.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}
const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const normalizarMarca = (s) => semAcento(s).replace(/\s+/g, ' ').trim();
const normalizarUnidade = (s) => String(s || '').toLowerCase().trim();

/** Ficha canônica única: o dado explicitamente cadastrado no estoque vence; a vigia só completa campo vazio.
 *  Se estoque e vigia discordam, a ficha devolve o conflito e nada é recomendado até o dono corrigir. */
function fichaCanonica(estoque = {}, vigia = null) {
  const e = estoque && typeof estoque === 'object' ? estoque : {};
  const v = vigia && typeof vigia === 'object' ? vigia : null;
  const nome = String(e.nome || v?.nome || '').trim();
  const marcaEstoque = String(e.marca || '').trim();
  const marcaVigia = String(v?.marca || '').trim();
  const conflitos = [...(Array.isArray(e.conflitos) ? e.conflitos : [])];
  if (marcaEstoque && marcaVigia && normalizarMarca(marcaEstoque) !== normalizarMarca(marcaVigia)) {
    conflitos.push({ campo: 'marca', estoque: marcaEstoque, vigia: marcaVigia });
  }
  const qtdEstoque = e.qtdPacote != null && Number(e.qtdPacote) > 0 ? Number(e.qtdPacote) : null;
  const unEstoque = qtdEstoque != null ? normalizarUnidade(e.unPacote) : '';
  const qtdVigia = v && v.qtd != null && Number(v.qtd) > 0 ? Number(v.qtd) : null;
  const unVigia = qtdVigia != null ? normalizarUnidade(v.un) : '';
  if (qtdEstoque != null && qtdVigia != null && (Math.abs(qtdEstoque - qtdVigia) > 0.0001 || unEstoque !== unVigia)) {
    conflitos.push({ campo: 'pacote', estoque: { qtd: qtdEstoque, un: unEstoque }, vigia: { qtd: qtdVigia, un: unVigia } });
  }
  const qtdPacote = qtdEstoque ?? qtdVigia;
  const unPacote = qtdEstoque != null ? unEstoque : (qtdVigia != null ? unVigia : '');
  return { nome, marca: marcaEstoque || marcaVigia, qtdPacote, unPacote, conflitos,
    fonte: { marca: marcaEstoque ? 'estoque' : marcaVigia ? 'vigia' : null, pacote: qtdEstoque != null ? 'estoque' : qtdVigia != null ? 'vigia' : null } };
}

/** Cadastro real do produto (nome, marca e tamanho do pacote) em todos os caminhos.
 *  Em item de estoque, qtd é quantidade disponível e nunca vira tamanho do pacote. */
function dadosDoItem(item) {
  if (item && typeof item === 'object') {
    const doEstoque = Object.prototype.hasOwnProperty.call(item, 'minimo') || Object.prototype.hasOwnProperty.call(item, 'estado')
      || Object.prototype.hasOwnProperty.call(item, 'qtdPacote') || Object.prototype.hasOwnProperty.call(item, 'unPacote');
    return {
      nome: String(item.nome || ''), marca: String(item.marca || ''),
      qtd: doEstoque ? (item.qtdPacote ?? null) : (item.qtdPacote ?? item.qtd ?? null),
      un: doEstoque ? (item.unPacote ?? '') : (item.unPacote ?? item.un ?? ''),
    };
  }
  return { nome: String(item || ''), marca: '', qtd: null, un: '' };
}
/** A marca cadastrada é exigência: anúncio de Arrifana não vale para ketchup cadastrado como Heinz. */
function marcaConfere(marca, titulo) {
  const m = semAcento(marca);
  if (!m) return true;
  const palavras = m.split(/\s+/).filter(Boolean);
  const tituloTokens = semAcento(titulo).split(/\s+/).filter(Boolean);
  const iguais = (a, b) => a === b || (a.length >= 4 && /s$/.test(a) && a.slice(0, -1) === b) || (b.length >= 4 && /s$/.test(b) && b.slice(0, -1) === a);
  return palavras.every((word) => tituloTokens.some((t) => iguais(t, word)));
}
/** Capacidade do recipiente (saco de lixo 100 L) é conferida à parte: não vira preço por litro. */
function capacidadeDe(texto) {
  const t = semAcento(texto);
  if (!/\b(?:sacos?|capacidade|lixeira|tambor|caixa d agua|marmita|vasilha|pote|garrafa termica)\b/.test(t)) return null;
  const m = t.match(/\b(\d+(?:[.,]\d+)?)\s*(l|litros?|ml)\b/);
  if (!m) return null;
  return Number(m[1].replace(',', '.')) * (m[2] === 'ml' ? 1 : 1000);
}
/** O produto anunciado é o item procurado? As palavras do item no anúncio (aceitando alternativas "X ou Y"), e o mesmo tipo de produto. */
function produtoCombina(item, titulo, marca = '', { ignorarTamanho = false } = {}) {
  const d = dadosDoItem(item);
  const p = palavrasProduto(titulo);
  if (!p.length) return false;
  if (!marcaConfere(marca || d.marca, titulo)) return false;
  const nome = d.nome;
  // Um título que só repete o pedido com "ou" não é anúncio real lido da loja (C07).
  if (/\bou\b/i.test(nome) && semAcento(titulo) === semAcento(nome)) return false;
  for (const alt of nome.split(/\s+ou\s+/i)) {
    const alvo = palavrasProduto(alt);
    if (!alvo.length) continue;
    const fortes = alvo.filter((t) => !OPCIONAIS.has(t));
    const exigir = fortes.length ? fortes : alvo;
    if (!exigir.every((t) => p.includes(t))) continue;
    // o item é o produto, não um ingrediente ou acessório dele: "Macarrão com ovos" não é "Ovo"
    if (!p.slice(0, 4).includes(exigir[0])) continue;
    // identidade: ingrediente/sabor no anúncio é decidido em tipo-produto (mesma regra de todos os consumidores)
    if (ingredienteNoTitulo(exigir[0], titulo, alt)) continue;
    const tipo = outroTipo(alt, titulo);
    if (!tipo || (ignorarTamanho && tipo === 'tamanho muito diferente')) return true;
  }
  return false;
}
function casaProduto(item, titulo, marca = '') { return produtoCombina(item, titulo, marca); }
/** Tamanho da embalagem de uma unidade (kit de 3 pacotes de 500 g → 500 g). */
const porEmbalagem = (m) => (m.kit && m.pacote > 1 && m.qtd ? m.qtd / m.pacote : m.qtd);
function medidaDoItemCadastro(item) {
  const d = dadosDoItem(item);
  if (d.qtd != null && Number(d.qtd) > 0 && d.un) {
    const m = M.medidaDoItem(d.nome, d.qtd, d.un);
    // Embalagem em unidades ("80 un") vale como pacote com essa contagem quando o nome não diz outra coisa.
    if (!m.base && !(m.pacote > 1) && /^un(?:idades?)?$/i.test(String(d.un)) && Number(d.qtd) > 1) return { ...m, qtd: Number(d.qtd), pacote: Number(d.qtd) };
    return m;
  }
  return M.lerMedida(d.nome);
}
function tamanhoServe(item, titulo) {
  const d = dadosDoItem(item);
  const a = medidaDoItemCadastro(item);
  if (a.base) {
    const b = M.lerMedida(titulo);
    // Título que só diz "kit N" sem medida: fica como kit a conferir (aviso explícito), nunca como medida exata.
    if (!b.base && b.kit) return true;
    if (b.base !== a.base) return false;
    const q = porEmbalagem(b), r = porEmbalagem(a);
    if (!(q >= r * 0.85 && q <= r * 1.15)) return false;
    // Kit maior que o pedido não vira correspondência exata só porque o unitário é baixo.
    if (b.kit && b.pacote > 1 && !(a.kit && Number(a.pacote) === Number(b.pacote))) {
      const totalB = Number(b.qtd) || 0, totalA = Number(a.qtd) || 0;
      if (totalA > 0 && totalB > totalA * 1.15) return false;
    }
    return true;
  }
  const capA = capacidadeDe(d.nome);
  if (capA != null) {
    const capB = capacidadeDe(titulo);
    return capB != null && Math.abs(capA - capB) < 0.5;
  }
  // Pacote/rolos/kit sem peso: 96 rolos não equivale ao pacote de 4 rolos pedido.
  if (a.pacote > 1) {
    const b = M.lerMedida(titulo);
    return !b.base && Number(b.pacote) === Number(a.pacote);
  }
  // Título sem a medida exigida pelo cadastro não é confirmado pelo pedido.
  if (d.qtd != null && d.un && !/^un$/i.test(String(d.un))) {
    const b = M.lerMedida(titulo);
    return !!b.base;
  }
  return true;
}
/** Motivo estruturado: separa conflito de cadastro, marca, identidade, variante e medida. */
function motivoEstruturado(item, titulo) {
  if (Array.isArray(item?.conflitos) && item.conflitos.length) {
    const c = item.conflitos[0];
    const texto = c.campo === 'marca'
      ? 'conflito de cadastro: marca no estoque (' + c.estoque + ') difere da vigia (' + c.vigia + ')'
      : c.campo === 'pacote'
        ? 'conflito de cadastro: tamanho do pacote difere entre estoque e vigia'
        : 'conflito de cadastro: mais de um acompanhamento com o mesmo nome';
    return { tipo: 'conflito_cadastro', texto };
  }
  // Sem título não há evidência de leitura: não inventa compatibilidade nem selo de preço atual.
  if (!String(titulo || '').trim()) return { tipo: 'titulo_ausente', texto: 'título ausente ou insuficiente' };
  const d = dadosDoItem(item);
  if (d.marca && !marcaConfere(d.marca, titulo)) return { tipo: 'marca_diferente', texto: 'marca diferente' };
  // Título que só repete a consulta genérica com "ou" não é anúncio real verificado.
  if (/\bou\b/i.test(d.nome) && semAcento(titulo) === semAcento(d.nome)) return { tipo: 'produto_diferente', texto: 'produto diferente' };
  let primeiraFalha = null;
  for (const alt of d.nome.split(/\s+ou\s+/i)) {
    const dAlt = { ...d, nome: alt };
    const semAlt = semAcento(alt), semTitulo = semAcento(titulo);
    let tipoId = outroTipo(alt, titulo);
    if (tipoId === 'tamanho muito diferente') tipoId = null; // tamanho é decidido depois da identidade
    if (tipoId === 'ingrediente') tipoId = null; // produtoCombina aplica a mesma regra e mantém o texto "produto diferente"
    if (tipoId) {
      const falha = /^variante indefinida/.test(tipoId) ? { tipo: 'variante_indefinida', texto: 'variante indefinida no cadastro' }
        : /^variante diferente/.test(tipoId) ? { tipo: 'variante_diferente', texto: 'variante diferente' }
        : { tipo: 'produto_diferente', texto: 'produto diferente (' + tipoId + ')' };
      if (!primeiraFalha) primeiraFalha = falha;
      continue;
    }
    if (!produtoCombina(dAlt, titulo, d.marca, { ignorarTamanho: true })) {
      if (!primeiraFalha) primeiraFalha = { tipo: 'produto_diferente', texto: 'produto diferente' };
      continue;
    }
    // Leite em pó só entra na consulta de leite líquido com rendimento escrito com valor e unidade.
    if (/\bleite em po\b/i.test(semAlt) && /\bleite liquid/i.test(semAcento(d.nome))
      && !/\b(?:rende|rendimento|equivale|equivalen\w*)\b[^.;]{0,24}\d+(?:[.,]\d+)?\s*(?:l|litros?|ml)\b/i.test(semTitulo)) {
      if (!primeiraFalha) primeiraFalha = { tipo: 'rendimento', texto: 'leite em pó sem equivalência de rendimento' };
      continue;
    }
    // Embalagem do item ainda "a confirmar" (sem cadastro, nota nem compra): título com pacote por contagem não é confirmado.
    if (item && item.embalagemAConfirmar === true && capacidadeDe(dAlt.nome) == null) {
      const bt = M.lerMedida(titulo);
      // só pacote por contagem (kit já é "a conferir" por outra regra): sem saber quantas unidades o item pede, o preço do pacote não é comparável (peso e volume seguem a regra de sempre)
      if (!bt.base && bt.pacote > 1 && !bt.kit) { if (!primeiraFalha) primeiraFalha = { tipo: 'medida_cadastro_indefinida', texto: 'Tamanho desejado não definido no cadastro' }; continue; }
    }
    if (!tamanhoServe(dAlt, titulo)) {
      const a = medidaDoItemCadastro(dAlt), b = M.lerMedida(titulo);
      const temCapacidade = capacidadeDe(dAlt.nome) != null;
      const falha = (!a.base && !(a.pacote > 1) && !a.kit && !temCapacidade && b.base)
        ? { tipo: 'medida_cadastro_indefinida', texto: 'Tamanho desejado não definido no cadastro' }
        : (a.base && !b.base && !(b.pacote > 1)) ? { tipo: 'medida_anuncio_ausente', texto: 'Medida do anúncio não informada' }
        : (b.kit && b.pacote > 1 && !(a.kit && Number(a.pacote) === Number(b.pacote))) ? { tipo: 'kit_diferente', texto: 'medida ou kit diferente (anúncio é kit)' }
        : (a.base && b.base && a.base !== b.base) ? { tipo: 'medida_base_diferente', texto: 'medida ou kit diferente (base de medida diferente)' }
        : { tipo: 'medida_diferente', texto: 'medida ou kit diferente' };
      if (!primeiraFalha) primeiraFalha = falha;
      continue;
    }
    return null;
  }
  return primeiraFalha || { tipo: 'produto_diferente', texto: 'produto diferente' };
}
/** Validação determinística de uma cotação contra o cadastro vigente (texto, compatível com consumidores antigos). */
function motivoIncompativel(item, titulo) {
  return motivoEstruturado(item, titulo)?.texto || null;
}

/**
 * O melhor preço para um termo entre os produtos lidos. Com medida, vence o menor preço por kg,
 * litro ou unidade; sem medida em nenhum anúncio, o menor preço cheio (e sem dizer que é mais barato).
 */
function melhorPara(termo, produtos, { marca = '', item = null } = {}) {
  const cadastro = item && typeof item === 'object' ? { ...item, marca: marca || item.marca || '' } : { nome: termo, marca };
  const serve = produtos.filter((p) => casaProduto(cadastro, p.produto, cadastro.marca) && tamanhoServe(cadastro, p.produto) && !motivoIncompativel(cadastro, p.produto));
  const medidos = serve.map((p) => ({ p, u: M.precoPorMedida(p.preco, p.produto) })).filter((x) => x.u);
  if (medidos.length) {
    const vezes = {};
    for (const x of medidos) vezes[x.u.base] = (vezes[x.u.base] || 0) + 1;
    const base = medidaDoItemCadastro(cadastro).base || Object.keys(vezes).sort((a, b) => vezes[b] - vezes[a])[0];
    const mesma = medidos.filter((x) => x.u.base === base).sort((a, b) => Number(!!a.p.kit) - Number(!!b.p.kit) || a.u.valor - b.u.valor);
    if (mesma.length) return mesma[0].p;
  }
  return serve.sort((a, b) => Number(!!a.kit) - Number(!!b.kit) || a.preco - b.preco)[0] || null;
}

function freteEmTexto(p) {
  if (p.frete === 0) return p.condicao && /primeiro pedido/.test(p.condicao) ? 'frete grátis no primeiro pedido' : 'frete grátis';
  if (p.frete > 0) return `mais ${M.reais(p.frete)} de frete`;
  return 'frete não informado';
}
function linhaDoMelhor(termo, p) {
  const partes = [`${termo}: ${M.precoComMedida(p.preco, p.produto)} ${emApp(p.loja)}`, p.produto, freteEmTexto(p), p.kit ? 'é kit' : 'não é kit'];
  if (p.condicao && !/primeiro pedido/.test(p.condicao)) partes.push('preço ' + p.condicao);
  return partes.join('. ') + '.';
}

/** "7, 12, 18" ou "07:00 12:30" → ['07:00', '12:30']. null se não der para entender. */
function lerHorarios(texto) {
  const partes = String(texto ?? '').toLowerCase().replace(/\be\b/g, ' ').split(/[\s,;]+/).filter(Boolean);
  if (!partes.length || partes.length > 8) return null;
  const saida = [];
  for (const p of partes) {
    const m = p.match(/^(\d{1,2})(?:(?::|h)(\d{2})?)?$/);
    if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) return null;
    saida.push(m[1].padStart(2, '0') + ':' + (m[2] || '00'));
  }
  return [...new Set(saida)].sort();
}

// "procura o e-mail do banco", "pesquisa 3", "quanto está o dólar", "procura contato do João",
// "pesquisa café nas 3 lojas": nada disso é pedido de preço pelos apps; fica com os outros comandos.
const NAO_PRODUTO = new RegExp([
  '^\\d+\\b', '^(?:o que|que|como|quem|onde|quando|por ?que|qual|se|sobre)\\b',
  '\\b(?:e-?mails?|contatos?|mensage(?:m|ns)|arquivos?|conversas?|fotos?|videos?|noticias?|telefones?|enderecos?|horarios?|agendas?|lembretes?|pesquisas?)\\b',
  '\\b(?:dolar|euro|bitcoin|cotacao|tempo|clima|previsao|temperatura|chuva|transito|placar|jogo d[oa]s?|horas?)\\b',
  // dinheiro e contas da casa ("quanto tá a fatura", "quanto custa a conta de luz") e combustível ficam com os comandos deles
  '\\b(?:saldo|fatura|faturas|conta de|contas|cartao|boleto|pix|salario|gastos?|gastei|divida|parcelas?|aluguel|imposto|ipva|gasolina|etanol|diesel|combustivel)\\b',
  // horário marcado: "busca a Maria às 18h" é buscar alguém, não preço
  '\\b(?:as \\d|\\d{1,2} ?h\\b|\\d{1,2}:\\d{2}|amanha|hoje|depois|ontem)',
  '\\b(?:google|internet|web|site|youtube)\\b',
  '\\b(?:amazon|mercado livre|shopee|lojas?|ao vivo|mais barat[oa]s?|mais em conta|menor preco)\\b',
  // pessoas: "busca minha mãe", "busca as crianças na escola"
  '\\b(?:minhas? (?:mae|filhas?|esposa|mulher|namorada|avo|irmas?|tias?|amigas?)|meus? (?:pai|filhos?|marido|namorado|avo|irmaos?|tios?|amigos?)|(?:as|os) (?:criancas|meninos|meninas|guris|gurias))\\b',
  '^(?:criancas|filhos?|filhas?|mae|pai|vo|vovo)\\b',
  // coisas dele e lugares: "acha meu celular", "busca o Pedro no aeroporto"
  '\\b(?:meus? (?:celular|carro|oculos|documentos?|cartoes?)|minhas? (?:chaves?|carteira|bolsa|mochila))\\b',
  '\\b(?:na|no) (?:escola|aeroporto|oficina|trabalho|rodoviaria|faculdade|creche|medico|hospital|academia|igreja|clinica)\\b',
].join('|'));
/**
 * Documentos e serviços só barram quando vêm primeiro: "acha a nota do mercado", "o conserto da
 * geladeira", "a passagem pra SP" não são produto; "bloco de notas", "tênis de corrida", "escova de
 * dente de viagem" e "livro de receitas" são, porque há uma palavra de produto antes.
 */
const SO_NO_COMECO = new RegExp([
  // documentos, pedidos e entregas: "acha a nota do mercado", "procura o comprovante", "procura o rastreio"
  '\\b(?:notas?(?: fiscal| fiscais)?|cupom fiscal|comprovantes?|recibos?|documentos?|rastreios?|encomendas?|pedidos?|entregas?|receitas?)\\b',
  // serviços não são produto de loja: "quanto custa o conserto", "quanto sai a passagem", "quanto custa o frete"
  '\\b(?:conserto|consertar|frete|fretes|passage(?:m|ns)|consultas?|corridas?|servicos?|mao de obra|instalacao|reforma|viage(?:m|ns)|uber|taxi|hotel|pousada|mensalidade|matricula)\\b',
].join('|'), 'g');
/** Artigos, ligações e possessivos: não contam como palavra de produto antes do serviço. */
const LIGACAO = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da', 'dos', 'das', 'pra', 'pro', 'para', 'por', 'pelo', 'pela', 'com', 'e', 'em', 'no', 'na',
  'meu', 'minha', 'meus', 'minhas', 'seu', 'sua', 'esse', 'essa', 'este', 'esta', 'aquele', 'aquela', 'ultimo', 'ultima', 'proximo', 'proxima', 'segunda', 'via']);
function servicoNoComeco(t) {
  for (const m of t.matchAll(SO_NO_COMECO)) {
    const antes = t.slice(0, m.index).split(/[^a-z0-9]+/).filter((w) => w && !LIGACAO.has(w));
    if (!antes.length) return true;
  }
  return false;
}
// ---------- pedido de preço em frase natural ----------
// Compara sem maiúscula nem acento, mas devolve o termo com a grafia do dono. Os dois textos andam
// por letra ([...texto], casa-produtos.letrasComparaveis): com emoji as posições continuam batendo.
const { letrasComparaveis, GRAFIA, MARCAS, ERROS } = require('./casa-produtos');
const semMarcas = (s) => letrasComparaveis(s).plano;
function cortar(texto, re) {
  // remove do texto do dono os trechos que re acha na versão comparável
  let { letras, plano } = letrasComparaveis(texto);
  for (;;) {
    const m = re.exec(plano);
    if (!m || !m[0]) break;
    const fim = m.index + m[0].length;
    letras = [...letras.slice(0, m.index), ' ', ...letras.slice(fim)];
    plano = plano.slice(0, m.index) + ' ' + plano.slice(fim);
    if (!re.global) break;
    re.lastIndex = 0;
  }
  return letras.join('').replace(/\s+/g, ' ').trim();
}
const depoisDe = (texto, n) => [...texto].slice(n).join('');
// Palavras que dizem "produto de mercado ou loja" (dicionário do corretor de nomes, sem as ligações
// e os adjetivos, que não bastam sozinhos)
const NAO_BASTAM = new Set(['e', 'de', 'do', 'da', 'com', 'para', 'sem', 'em', 'branco', 'preto', 'simples', 'dupla', 'integral', 'light',
  'zero', 'adulto', 'filhote', 'neutro', 'tradicional', 'refinado', 'cristal', 'mineral', 'liquido', 'folha', 'filme', 'pano', 'lava', 'peito']);
const DICIONARIO = new Set([...GRAFIA, ...MARCAS, ...Object.keys(ERROS)].map((p) => chaveProduto(p).replace(/\s+/g, '')).filter((p) => p && !NAO_BASTAM.has(p)));
const TEM_MEDIDA = /\b\d+(?:[.,]\d+)?\s*(?:mg|g|kg|ml|l|lt|litros?|quilos?|kilos?|gramas?|un|unid|unidades?|m|metros?|rolos?|folhas?|caps|comprimidos?|capsulas?|pacotes?|caixas?|latas?|fardos?)\b|\b(?:kits?|pacotes?|fardos?|caixas?|latas?|garrafas?|refil|duzias?)\b/;
const PEDE_PRECO = /\b(?:preco|precos|promocao|promocoes|mais barat[oa]s?|mais em conta|menor preco)\b|^quanto\s+(?:esta|ta|custa|custam|sai|saem|anda)\b/;
// O verbo fraco ("procura", "busca", "acha", "pesquisa") também quer dizer buscar alguém, achar um
// documento ou pesquisar na internet: só vale com sinal de produto (veja pedidoDePreco).
const FRACO = /^(?:me\s+)?(?:procura|procure|procurar|pesquisa|pesquise|pesquisar|busca|busque|buscar|acha|ache|achar)\b(?:\s+(?:pra|para)\s+mim)?(?:\s+ai)?\s+/;
const PEDIDOS = [
  /^(?:(?:me\s+)?acha|tem|ha)\s+promocao\s+(?:d[eoa]s?)\s+/,
  FRACO,
  // "quanto está", "quanto tá", "quanto custa", "quanto sai", "quanto tá custando"
  /^quanto\s+(?:(?:esta|ta)(?:\s+custando)?|custa|custam|sai|saem|anda)\s+/,
  /^qual\s+(?:e\s+)?(?:o\s+)?preco\s+(?:d[eoa]s?)\s+/,
  // "preço da escova de dente", "o preço do arroz"
  /^(?:o\s+)?preco\s+(?:d[eoa]s?)\s+/,
  /^(?:ve|veja|ver|olha|olhe)(?:\s+(?:pra|para)\s+mim)?\s+(?:o\s+|qual\s+(?:e\s+)?o\s+)?preco\s+(?:d[eoa]s?)\s+/,
  /^onde\s+(?:esta|ta|tem)\s+(?:mais\s+barat[oa]s?|mais\s+em\s+conta)\s+/,
];
const CORTESIA = /\b(?:por favor|pfv|pf|por gentileza|pra mim|para mim|rapidinho|de novo|novamente|ai)\b/g;
const ENCHIMENTO_INICIO = /^(?:(?:oi|ola|ei|e ai)[, ]+)?(?:por favor|pfv|por gentileza)?[, ]*/;
const MAIS_BARATO = /\b(?:mais barat[oa]s?|mais em conta|(?:de |pelo )?menor preco|em promocao|na promocao)\b/g;
const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, dez: 10, doze: 12, meio: 0.5, meia: 0.5 };
const MEDIDAS = { l: 'L', litro: 'L', litros: 'L', lt: 'L', ml: 'ml', kg: 'kg', quilo: 'kg', quilos: 'kg', kilo: 'kg', kilos: 'kg', g: 'g', grama: 'g', gramas: 'g' };
const EMBALAGENS = 'pacotes?|pct|caixas?|latas?|garrafas?|fardos?|unidades?|un|sacos?|potes?|vidros?|rolos?|duzias?';
/**
 * Frase do dono → termo da busca pelos apps, ou null quando não é pedido de preço.
 * "procura 2 litros de leite pra mim por favor" → "leite 2 L"; "quanto custa o café?" → "café";
 * "pesquisa fralda mais barata" → "fralda"; "pesquisa 3", "quanto está o dólar" → null.
 */
function pedidoDePreco(frase, { conhecidos = [] } = {}) {
  let texto = String(frase || '').trim().replace(/[?!.…]+$/, '').replace(/\s+/g, ' ');
  texto = cortar(texto, new RegExp(ENCHIMENTO_INICIO.source));
  const norm = semMarcas(texto);
  const qual = PEDIDOS.findIndex((re) => re.test(norm));
  if (qual < 0) return null;
  const verbo = PEDIDOS[qual].exec(norm);
  const fraco = PEDIDOS[qual] === FRACO;
  let termo = depoisDe(texto, verbo[0].length);
  // loja, modo ou "nas 3 lojas" citados: é dos comandos de compras (navegador, comparação nas lojas)
  if (/\b(?:amazon|mercado livre|shopee|lojas?|ao vivo|google)\b/.test(semMarcas(termo))) return null;
  // "X mais barato de 1kg, 2kg e 5kg" (vários tamanhos) também é dos comandos de compras
  if (/mais\s+barat[oa]s?\s+(?:de|em|nos\s+tamanhos\s+de|nas\s+medidas\s+de)\s+\d/.test(semMarcas(termo))) return null;
  termo = cortar(termo, new RegExp(CORTESIA.source, 'g'));
  termo = cortar(termo, new RegExp(MAIS_BARATO.source, 'g'));
  termo = cortar(termo, /^(?:me\s+)?(?:o\s+)?preco\s+(?:d[eoa]s?)\s+/);
  termo = cortar(termo, /^(?:o|a|os|as)\s+/);
  // quantidade no começo: "2 litros de leite", "5kg arroz", "meio quilo de carne", "duas caixas de leite"
  const semArtigo = semMarcas(termo).replace(/[^a-z0-9\s]+/g, ' ').trim().replace(/^(?:um|uma)\s+/, '');
  const n = semMarcas(termo);
  // sinal de produto para o verbo fraco: medida ou embalagem, pedido de preço na frase, palavra
  // de produto no começo (dicionário do corretor) ou algo que ele já tem no estoque ou acompanha
  const primeira = chaveProduto(semArtigo.split(/\s+/)[0] || '').replace(/\s+/g, '');
  const sinal = TEM_MEDIDA.test(n) || PEDE_PRECO.test(norm) || DICIONARIO.has(primeira)
    || (primeira.length >= 3 && conhecidos.some((c) => chaveProduto(c).split(' ')[0] === primeira));
  const qtd = new RegExp('^(\\d+(?:[.,]\\d+)?|' + Object.keys(NUMEROS).join('|') + ')\\s*(?:(' + Object.keys(MEDIDAS).join('|') + ')|(' + EMBALAGENS + '))\\b\\s*(?:de\\s+)?').exec(n);
  if (fraco && !sinal && !qtd) return null;
  if (qtd) {
    let valor = NUMEROS[qtd[1]] ?? Number(qtd[1].replace(',', '.'));
    let resto = depoisDe(termo, qtd[0].length).trim();
    if (qtd[2]) {
      let un = MEDIDAS[qtd[2]];
      if (valor < 1 && (un === 'kg' || un === 'L')) { valor *= 1000; un = un === 'kg' ? 'g' : 'ml'; }
      resto = resto && resto + ' ' + String(valor).replace('.', ',') + ' ' + un;
    }
    termo = resto; // embalagem ("2 caixas de") fica fora da busca: o app procura o produto
  }
  // emoji não ajuda a busca no app
  termo = termo.replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, ' ').replace(/\s+/g, ' ').replace(/^[,;\s]+|[,;\s]+$/g, '');
  return pareceProduto(termo) ? termo : null;
}

function pareceProduto(termo) {
  const t = String(termo || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^(?:o|a|os|as|um|uma|pelo|pela|por)\s+/, '').trim();
  return t.length >= 2 && t.split(/\s+/).length <= 8 && !NAO_PRODUTO.test(t) && !servicoNoComeco(t);
}

/** Assunto que é da internet e não de loja: pergunta aberta, notícia, receita, saúde, serviço, "na internet". */
const DA_INTERNET = /^(?:o que|que|como|quem|onde|quando|por ?que|porque|qual|quais|quantos?|quantas?|existe|vale a pena|sobre|dicas?|ideias?|melhores? (?:forma|jeito|maneira)|historia|significado|noticias?)\b|\b(?:na internet|no google|na web|no site|sites?|receitas?|noticias?|remedios?|medicamentos?|sintomas?|doencas?|tratamentos?|tutorial|como fazer|passo a passo|letra da musica|horario|endereco|telefone|resultado)\b/;
/**
 * A ação "pesquisar" do agente recebeu um produto para comprar? (complemento ao pedido "só apps", 17/12/2026)
 * - 'produto': sinal claro (medida, preço na frase, loja citada, palavra do dicionário ou item que ele já tem): vai para os apps;
 * - 'talvez': parece um produto, mas sem sinal ("cerveja", "air fryer"): pergunta antes;
 * - 'internet': pergunta aberta, receita, notícia, saúde, serviço, pessoa, lugar ou "na internet".
 * Preço de produto nunca vai para site de loja: com loja citada, a busca é no app dela.
 */
function pesquisaDeProduto(consulta, { conhecidos = [] } = {}) {
  const original = String(consulta || '').trim().replace(/\s+/g, ' ');
  const n = semMarcas(original).replace(/[?!.…]+$/, '');
  if (!n) return { tipo: 'internet' };
  // Preço de produto nunca vai para a internet, nem quando a frase termina em "?" (17/12/2026).
  const pedePreco = PEDE_PRECO.test(n) || /^\s*(?:pesquis[ae]r?|procur[ae]r?|busc[ae]r?|ach[ae]r?)\s/.test(n);
  if (DA_INTERNET.test(n) && !(pedePreco && !/\b(?:na internet|no google|na web|no site|sites?)\b/.test(n))) return { tipo: 'internet' };
  const lojas = [['amazon', /\bamazon\b/], ['mercadoLivre', /\bmercado ?livre\b|\bml\b/], ['shopee', /\bshopee\b/]].filter(([, re]) => re.test(n)).map(([l]) => l);
  // tira o pedido de preço e as lojas, para sobrar o produto
  let termo = original;
  for (const re of [/^(?:(?:quero|queria|gostaria de|pode|posso|preciso)\s+)?(?:pesquis[ae]r?|procur[ae]r?|busc[ae]r?|ach[ae]r?)\s+/, /^(?:o\s+)?(?:menor\s+)?prec(?:o|os)\s+(?:d[eoa]s?\s+)?/, /^quanto\s+(?:custa|custam|esta|ta|sai)\s+/, /^(?:o|a|os|as|um|uma)\s+/])
    termo = cortar(termo, re);
  termo = cortar(termo, /\s+(?:n[ao]s?|d[ao]s?|em)\s+(?:amazon|mercado ?livre|shopee|lojas?|tres lojas|3 lojas|apps?)(?:\s+(?:e|,)\s+(?:n[ao]s?\s+)?(?:amazon|mercado ?livre|shopee))*\b/g);
  termo = cortar(termo, new RegExp(MAIS_BARATO.source, 'g'));
  termo = cortar(termo, /\s+(?:pra|para)\s+comprar\b/g).replace(/[?!.…]+$/g, '').replace(/^[,;\s]+|[,;\s]+$/g, '');
  if (!pareceProduto(termo) && !(lojas.length && termo.length >= 2)) return { tipo: 'internet' };
  const t = semMarcas(termo).replace(/[^a-z0-9\s]+/g, ' ').trim();
  const primeira = chaveProduto(t.split(/\s+/)[0] || '').replace(/\s+/g, '');
  const forte = lojas.length > 0 || PEDE_PRECO.test(n) || /\b(?:comprar|compra)\b/.test(n) || TEM_MEDIDA.test(t) || DICIONARIO.has(primeira)
    || (primeira.length >= 3 && conhecidos.some((c) => chaveProduto(c).split(' ')[0] === primeira));
  if (forte) return { tipo: 'produto', termo, lojas: lojas.length ? lojas : null };
  // sem sinal: nome curto, sem verbo de ação, ainda pode ser produto; pergunta antes
  return t.split(/\s+/).length <= 4 ? { tipo: 'talvez', termo } : { tipo: 'internet' };
}

function criarAppsCasa({ estado, salvarEstado = () => {}, apps, ofertas, precos = () => null, listar = () => [], interesses = () => [], compras = () => [], avisar = async () => false, tetoDoDia = () => 3, aoLerItem = () => {}, links = null, log = () => {}, agora = Date.now, lerImagem = null }) {
  const A = (estado.appsLojas = estado.appsLojas || {});
  for (const k of ['apps', 'horarios', 'feitos', 'historico', 'avisados', 'promocoes']) A[k] = A[k] || {};
  if (estado.ofertasMercado) estado.ofertasMercado.somenteApps = true;
  else estado.ofertasMercado = { somenteApps: true };

  /** O que o dono acompanha: estoque e lista da Casa mais os produtos de interesse, sem repetir. */
  function itens() {
    const vistos = new Map();
    for (const i of [...listar(), ...interesses()]) {
      const nome = String(i?.nome || '').trim(), k = chaveProduto(nome);
      if (!k || vistos.has(k)) continue;
      const doEstoque = i && typeof i === 'object' && (Object.prototype.hasOwnProperty.call(i, 'minimo') || Object.prototype.hasOwnProperty.call(i, 'estado') || Object.prototype.hasOwnProperty.call(i, 'qtdPacote'));
      const qtd = doEstoque ? (i.qtdPacote ?? null) : (i.qtdPacote ?? i.qtd ?? null);
      const un = doEstoque ? (i.unPacote ?? '') : (i.unPacote ?? i.un ?? '');
      vistos.set(k, { nome, marca: i.marca || '', qtd, un, ...(Array.isArray(i.conflitos) && i.conflitos.length ? { conflitos: i.conflitos } : {}) });
    }
    return [...vistos.values()];
  }

  // ---------- a fila do celular ----------
  const fila = [];
  let atual = null, rodando = false;
  const lotes = [];

  function priorizar(job) {
    const i = fila.indexOf(job);
    if (i < 0 || job.dono) return;
    fila.splice(i, 1);
    job.dono = true;
    inserir(job);
  }

  function pedir(job) {
    const igual = (atual && atual.chave === job.chave) ? atual : fila.find((j) => j.chave === job.chave);
    if (igual) {
      if (job.dono) priorizar(igual);
      return igual;
    }
    let pronto;
    const novo = { ...job, promessa: new Promise((ok) => { pronto = ok; }) };
    novo.pronto = pronto;
    inserir(novo);
    setImmediate(trabalhar);
    return novo;
  }
  function inserir(job) {
    if (!job.dono) { fila.push(job); return; }
    const i = fila.findIndex((j) => !j.dono);
    if (i < 0) fila.push(job); else fila.splice(i, 0, job);
  }
  async function trabalhar() {
    if (rodando) return;
    rodando = true;
    try {
      while (fila.length) {
        atual = fila.shift();
        let r = null;
        try { r = await atual.rodar(); }
        catch (e) { log(`! apps: ${atual.chave}: ${e.message}`); }
        const feito = atual;
        atual = null;
        feito.pronto(r);
      }
    } finally { rodando = false; }
  }

  const itensCompativeisDe = (produtos = []) => {
    if (!produtos.length) return 0;
    const vistos = new Set();
    for (const item of itens()) {
      if (produtos.some((p) => p && p.produto && !motivoIncompativel(item, p.produto))) vistos.add(chaveProduto(item.nome));
    }
    return vistos.size;
  };
  /** "Encartes: 4 lidos, 10 páginas, parou por fim do encarte, 3 já vistas" a partir do resumo do leitor de encartes. */
  function textoDosEncartes(e) {
    if (!e || typeof e !== 'object') return null;
    const n = (v, um, varios) => `${v} ${v === 1 ? um : varios}`;
    const porque = { fim: 'fim do encarte', repetiu: 'página repetida', teto: 'limite de páginas', erro: 'erro' }[e.parou];
    if (!e.parou) return 'Encartes: nenhum encontrado';
    return `Encartes: ${n(e.encartes || 0, 'lido', 'lidos')}, ${n(e.paginas || 0, 'página', 'páginas')}, parou por ${porque || e.parou}`
      + (e.puladas > 0 ? `, ${n(e.puladas, 'já vista', 'já vistas')}` : '');
  }
  function anotarApp(loja, r, somar, tipoCiclo = 'mercado') {
    anotarCiclo(loja, r, somar, tipoCiclo);
    if (tipoCiclo === 'mercado' && (r.encartes || !r.codigo)) A.apps[loja] = { ...A.apps[loja], encartes: textoDosEncartes(r.encartes) };
  }
  function anotarCiclo(loja, r, somar, tipoCiclo) {
    const antes = A.apps[loja] || {};
    const t = agora();
    const produtos = Array.isArray(r.produtos) ? r.produtos.length : 0;
    const compat = itensCompativeisDe(r.produtos || []);
    if (produtos) {
      const mesmoLote = !!(somar && antes.lote === somar);
      A.apps[loja] = { ...antes, em: t, tentou: t, ultimaTentativa: t, ultimoSucesso: t,
        n: (mesmoLote ? (antes.n || 0) : 0) + produtos,
        compat: mesmoLote && typeof antes.compat === 'number' ? antes.compat + compat : compat,
        motivo: null, lote: somar || null,
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: produtos, anuncios: produtos, ofertas: produtos, itensCompativeis: compat, status: 'ok' } };
    } else if (r.codigo === 'semProduto' && somar && antes.lote === somar && antes.n) {
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t,
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: 0, anuncios: 0, ofertas: 0, itensCompativeis: 0, status: 'ok' } };
    } else {
      const motivo = r.motivo || L.fraseDoMotivo(loja, 'semProduto');
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t, ultimoSucesso: antes.ultimoSucesso || antes.em || 0,
        motivo, ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: 0, anuncios: 0, ofertas: 0, itensCompativeis: 0, status: 'falhou', motivo } };
    }
  }

  // ---------- preço bom ----------
  function usualDoDono(item, base) {
    const valores = [];
    for (const c of compras()) {
      if (!c || !(c.total > 0) || !casaProduto(item, c.nome || '')) continue;
      const n = Number(c.qtd) > 0 ? Number(c.qtd) : 1;
      let m = M.medidaDoItem('', c.pacote_qtd, c.pacote_un);
      if (m.base) m = { ...m, qtd: m.qtd * n };
      else {
        m = M.medidaDoItem('', c.qtd, c.un);
        if (!m.base) { const doNome = M.lerMedida(c.nome); if (doNome.base) m = { ...doNome, qtd: doNome.qtd * n }; else if (doNome.pacote) m = { ...doNome, pacote: doNome.pacote * n }; }
      }
      const u = M.precoPorMedida(c.total, m);
      if (u && u.base === base) valores.push(u.valor);
    }
    if (!valores.length) return null;
    valores.sort((a, b) => a - b);
    const meio = Math.floor(valores.length / 2);
    return valores.length % 2 ? valores[meio] : (valores[meio - 1] + valores[meio]) / 2;
  }

  /** Procura preços bons entre os produtos lidos e guarda o menor de cada dia. Devolve os achados. */
  function avaliar(produtos) {
    const hoje = horaSp.dia(agora()), corte = horaSp.somarDias(hoje, -90);
    const achados = [], menoresDeHoje = new Map();
    for (const item of itens()) {
      for (const p of produtos) {
        if (motivoIncompativel(item, p.produto)) continue;
        const u = M.precoPorMedida(p.preco, p.produto);
        if (!u || (u.base !== 'un' && !tamanhoComparavel(item.nome, p.produto))) continue;
        const k = chaveProduto(item.nome) + '|' + u.base;
        const antes = (A.historico[k] || []).filter((x) => x.dia >= corte && x.dia < hoje);
        const menor = antes.length ? Math.min(...antes.map((x) => x.valor)) : null;
        const usual = usualDoDono(item, u.base);
        const valor = Math.round(u.valor * 100) / 100;
        const absurdo = usual && valor < usual * 0.3; // queda assim é quase sempre produto ou medida errada
        if (!absurdo) {
          if (!menoresDeHoje.has(k) || menoresDeHoje.get(k) > valor) menoresDeHoje.set(k, valor);
          let porque = null;
          if (usual && valor <= usual * 0.85) porque = `${Math.round((1 - valor / usual) * 100)}% abaixo do que você costuma pagar`;
          else if (menor && valor < menor - 0.005) porque = 'o menor preço dos últimos 90 dias';
          if (porque) achados.push({ item: item.nome, p, porque });
        }
      }
    }
    for (const [k, valor] of menoresDeHoje) {
      const lista = (A.historico[k] || []).filter((x) => x.dia >= corte);
      const deHoje = lista.find((x) => x.dia === hoje);
      if (deHoje) deHoje.valor = Math.min(deHoje.valor, valor); else lista.push({ dia: hoje, valor });
      A.historico[k] = lista;
    }
    return achados;
  }
  function tamanhoComparavel(item, titulo) {
    const a = M.lerMedida(item);
    if (!a.base) return true;
    const b = M.lerMedida(titulo), q = porEmbalagem(b), r = porEmbalagem(a);
    return b.base === a.base && q >= r / 3 && q <= r * 3;
  }

  function linhaDoAviso({ p, porque }) {
    let t = `${p.produto} por ${M.precoComMedida(p.preco, p.produto)} ${emApp(p.loja)}, ${porque}.`;
    if (p.validade) t += ` Válido até ${p.validade.slice(8, 10)}/${p.validade.slice(5, 7)}.`;
    if (!L.NOMES[p.loja]?.mercado) t += ` ${freteEmTexto(p).replace(/^./, (c) => c.toUpperCase())}.`;
    return t.replace(/\*/g, '');
  }
  const chaveDoAviso = (x) => [chaveProduto(x.item), x.p.preco].join('|');
  let avisando = Promise.resolve();
  /** Manda os achados numa mensagem só, a qualquer hora, dentro do limite de avisos do dia. */
  function avisarAchados(achados) {
    avisando = avisando.then(async () => {
      const t = agora(), hoje = horaSp.dia(t);
      for (const [k, em] of Object.entries(A.avisados)) if (t - em > 90 * DIA) delete A.avisados[k];
      const novos = new Map();
      for (const x of achados) { const k = chaveDoAviso(x); if (!A.avisados[k] && !novos.has(k)) novos.set(k, x); }
      if (!novos.size) return 0;
      if (!A.avisosDia || A.avisosDia.dia !== hoje) A.avisosDia = { dia: hoje, n: 0 };
      if (A.avisosDia.n >= tetoDoDia()) return 0;
      const lista = [...novos.entries()].slice(0, 8);
      let entrega = false;
      try { entrega = await avisar(lista.map(([, x]) => linhaDoAviso(x)).join('\n')); }
      catch (e) { log('! apps: aviso de preço não saiu: ' + e.message); }
      if (entrega === false || entrega === null || entrega === 'mudo') return 0;
      for (const [k] of lista) A.avisados[k] = t;
      A.avisosDia.n++;
      salvarEstado();
      return lista.length;
    }).catch((e) => { log('! apps: aviso de preço: ' + e.message); return 0; });
    return avisando;
  }

  // ---------- trabalhos ----------
  function jobMercado(loja, dono) {
    return pedir({ chave: 'mercado:' + loja, dono, rotulo: `Lendo app ${L.NOMES[loja].de}…`, rodar: async () => {
      const r = await apps.lerMercado(loja);
      const produtos = [...(r.produtos || [])];
      // Jornal/encarte lidos por imagem (print da tela): viram ofertas no mesmo histórico do app.
      const lidas = []; // digests das páginas cuja leitura deu certo: só essas deixam de ser relidas
      for (const arq of r.capturas || []) {
        if (typeof lerImagem !== 'function') break;
        try {
          const itens = await lerImagem(arq, loja);
          if (r.digests?.[arq]) lidas.push(r.digests[arq]);
          for (const it of itens || []) {
            const nome = String(it.produto || it.nome || '').trim().slice(0, 160), preco = Number(it.preco);
            if (nome.length < 3 || !(preco > 0)) continue;
            produtos.push({ loja, produto: nome, preco, de: null, quantidade: null, medida: null, pacote: null, kit: false, exclusiva: false, validade: it.validade || null, frete: null, condicao: null });
          }
        } catch (e) { log(`! apps: jornal ${loja}: ${e.message}`); }
        finally { try { fs.unlinkSync(arq); } catch { /* sem print para limpar */ } }
      }
      if (lidas.length && typeof apps.marcarLidas === 'function') apps.marcarLidas(loja, lidas);
      const r2 = { ...r, produtos };
      anotarApp(loja, r2, null, 'mercado');
      if (produtos.length) ofertas.registrarDoApp(loja, produtos);
      const achados = avaliar(produtos);
      salvarEstado();
      return { ...r2, achados };
    } });
  }
  function jobItem(item, lojas, dono, lote, { registrar = true } = {}) {
    const original = listar().find((i) => chaveProduto(i.nome) === chaveProduto(item.nome));
    const base = original || item;
    const doEstoque = original && (Object.prototype.hasOwnProperty.call(original, 'minimo') || Object.prototype.hasOwnProperty.call(original, 'estado') || Object.prototype.hasOwnProperty.call(original, 'qtdPacote'));
    const itemQtd = item.qtdPacote ?? (doEstoque ? null : item.qtd);
    const baseQtd = doEstoque ? (base.qtdPacote ?? null) : (base.qtdPacote ?? base.qtd ?? null);
    const un = String(item.unPacote || item.un || base.unPacote || base.un || '').toLowerCase();
    const qtd = itemQtd ?? baseQtd ?? null;
    const conflitos = [...(Array.isArray(item.conflitos) ? item.conflitos : []), ...(Array.isArray(base.conflitos) ? base.conflitos : [])]
      .filter((c, i, a) => a.findIndex((x) => JSON.stringify(x) === JSON.stringify(c)) === i);
    const cadastro = { ...base, ...item, nome: item.nome || base.nome,
      marca: String(item.marca || '').trim() || String(base.marca || '').trim(),
      qtdPacote: qtd, unPacote: qtd != null ? un : '', qtd, un, ...(conflitos.length ? { conflitos } : {}) };
    item = cadastro;
    const nomeComMedida = item.qtd && item.un && !M.lerMedida(item.nome).base && !/^un$/i.test(item.un) ? item.nome + ' ' + item.qtd + ' ' + item.un : item.nome;
    const termo = [nomeComMedida, item.marca && !chaveProduto(item.nome).includes(chaveProduto(item.marca)) ? item.marca : ''].filter(Boolean).join(' ');
    return pedir({ chave: `item:${chaveProduto(termo)}:${lojas.join('+')}`, dono, rotulo: `Procurando ${item.nome} nos apps…`, rodar: async () => {
      const respostas = [];
      const todas = async () => {
        for (const loja of lojas) {
          try { respostas.push(await apps.buscarNaLoja(loja, termo)); }
          catch (e) { log('! apps: ' + e.message); }
        }
      };
      if (apps.comTela) await apps.comTela(todas).catch((e) => log('! apps: ' + e.message)); else await todas();
      for (const loja of lojas) if (!respostas.some((r) => r.loja === loja)) respostas.push({ loja, produtos: [], codigo: 'celular', motivo: L.fraseDoMotivo(loja, 'celular') });
      // Um anúncio só entra na comparação com título real, preço positivo finito e frete válido ou desconhecido.
      const valido = (p) => p && typeof p.produto === 'string' && p.produto.trim().length >= 3 && Number.isFinite(p.preco) && p.preco > 0
        && (p.frete == null || (Number.isFinite(p.frete) && p.frete >= 0));
      for (const r of respostas) {
        r.produtos = (r.produtos || []).filter(valido);
        anotarApp(r.loja, r, lote.id, lote.tipo || 'consulta_item');
      }
      const produtos = respostas.flatMap((r) => r.produtos);
      const opcoesMelhor = { marca: item.marca || '', item };
      const melhor = melhorPara(item, produtos, opcoesMelhor);
      const semOfertaAdequada = !!produtos.length && !melhor;
      const falharam = respostas.filter((r) => r.codigo && r.codigo !== 'semProduto').map((r) => r.codigo === 'celular' ? L.NOMES[r.loja].nome + ': ' + L.fraseDoMotivo(r.loja, 'celular') : (r.motivo || L.fraseDoMotivo(r.loja, r.codigo)));
      // o melhor de cada loja, para mandar um link por loja (pedido do dono, 17/12)
      const porLoja = respostas.filter((r) => lojas.includes(r.loja) && r.produtos.length)
        .map((r) => ({ loja: r.loja, melhor: melhorPara(item, r.produtos.map((p) => ({ loja: r.loja, ...p })), opcoesMelhor) })).filter((x) => x.melhor);
      const lojasResultado = lojas.map((loja) => {
        const r = respostas.find((x) => x.loja === loja);
        const qtd = r ? r.produtos.length : 0;
        const escolhido = porLoja.find((x) => x.loja === loja) || null;
        if (!r) return { loja, estado: 'falha', motivo: 'sem resposta', quantidade: 0 };
        if (r.codigo && r.codigo !== 'semProduto') return { loja, estado: 'falha', motivo: r.codigo === 'celular' ? L.fraseDoMotivo(loja, 'celular') : (r.motivo || L.fraseDoMotivo(loja, r.codigo)), quantidade: qtd };
        if (!escolhido) return { loja, estado: 'sem_resultado', motivo: qtd ? 'sem anúncio compatível' : 'sem resultado', quantidade: qtd };
        return { loja, estado: 'ok', quantidade: qtd, melhor: escolhido.melhor };
      });
      const resultado = { termo: item.nome, melhor, porLoja, lojasResultado, falharam, responderam: respostas.filter((r) => !r.codigo || r.codigo === 'semProduto').length, ...(semOfertaAdequada ? { semOfertaAdequada: true } : {}) };
      resultado.achados = avaliar(produtos);
      if (registrar && lojas.length === LOJAS.length) {
        precos()?.registrar?.(item, resultado);
        try { aoLerItem(item, resultado); } catch (e) { log('! apps: ' + e.message); }
      }
      salvarEstado();
      return resultado;
    } });
  }
  function jobPromocoes(loja, dono, lote) {
    return pedir({ chave: 'promocoes:' + loja, dono, rotulo: `Lendo as promoções do app ${L.NOMES[loja].de}…`, rodar: async () => {
      const r = await apps.promocoesDaLoja(loja);
      if (r.produtos.length) anotarApp(loja, r, lote.id, 'promocoes');
      else if (r.codigo && r.codigo !== 'semProduto') anotarApp(loja, r, lote.id, 'promocoes');
      const lista = itens();
      const daCasa = r.produtos.filter((p) => lista.some((i) => !motivoIncompativel(i, p.produto)));
      if (!r.codigo) A.promocoes[loja] = { em: agora(), itens: daCasa.slice(0, 40) };
      const achados = avaliar(daCasa);
      salvarEstado();
      return { ...r, achados };
    } });
  }

  function alvosDe(alvo) {
    if (alvo === 'mercados') return { mercados: MERCADOS, lojas: [] };
    if (alvo === 'lojas') return { mercados: [], lojas: LOJAS };
    if (alvo === 'tudo') return { mercados: MERCADOS, lojas: LOJAS };
    if (MERCADOS.includes(alvo)) return { mercados: [alvo], lojas: [] };
    if (LOJAS.includes(alvo)) return { mercados: [], lojas: [alvo] };
    return null;
  }

  /**
   * Põe na fila a leitura de um alvo: 'mercados', 'lojas', 'tudo' ou um app. Devolve na hora
   * { ok, mensagem, fim }, onde fim é a promessa do resumo da leitura.
   */
  function atualizar(alvo, { dono = true } = {}) {
    const quais = alvosDe(alvo);
    if (!quais) return { ok: false, mensagem: 'Não conheço esse app.', fim: Promise.resolve(null) };
    const aberto = lotes.find((l) => l.alvo === alvo);
    if (aberto) {
      if (dono) for (const j of aberto.jobs) priorizar(j);
      return { ok: true, repetido: true, mensagem: 'Na fila. Essa leitura já foi pedida.', fim: aberto.fim };
    }
    const lote = { id: `${alvo}:${agora()}:${lotes.length}`, alvo, jobs: [], inicio: agora(),
      tipo: quais.lojas.length ? (dono ? 'consulta_item' : 'refresh_lote') : 'mercado' };
    const ocupado = !!atual || fila.length > 0;
    for (const loja of quais.mercados) lote.jobs.push(jobMercado(loja, dono));
    if (quais.lojas.length) {
      for (const item of itens()) lote.jobs.push(jobItem(item, quais.lojas, dono, lote));
      for (const loja of quais.lojas) lote.jobs.push(jobPromocoes(loja, dono, lote));
    }
    lotes.push(lote);
    lote.fim = Promise.all(lote.jobs.map((j) => j.promessa)).then(async (rs) => {
      lotes.splice(lotes.indexOf(lote), 1);
      let produtos = 0, precosAchados = 0, procurados = 0;
      const falhas = new Set();
      for (const r of rs) {
        if (!r) continue;
        if (r.produtos) { produtos += r.produtos.length; if (r.motivo && r.codigo !== 'semProduto') falhas.add(r.motivo); }
        if ('melhor' in r) { procurados++; if (r.melhor) precosAchados++; for (const f of r.falharam) falhas.add(f); }
      }
      const partes = [];
      if (quais.mercados.length) partes.push(`${produtos} ${produtos === 1 ? 'oferta lida' : 'ofertas lidas'}`);
      if (quais.lojas.length && procurados) partes.push(`${precosAchados} de ${procurados} ${procurados === 1 ? 'produto com preço' : 'produtos com preço'}`);
      let texto = `Ciclo concluído às ${horaSp.legivel(agora()).slice(-5)}: ${partes.join(' e ') || 'nada para procurar'}.`;
      if (falhas.size) texto += ' ' + [...falhas].join('. ') + '.';
      A.ultima = { em: agora(), alvo, tipo: lote.tipo, texto };
      salvarEstado();
      await avisarAchados(rs.flatMap((r) => r?.achados || []));
      return texto;
    });
    return { ok: true, mensagem: ocupado ? 'Na fila. Começo assim que terminar a leitura de agora.' : 'Começando a leitura dos apps.', fim: lote.fim };
  }

  /** registrar: false quando quem pediu (preços do estoque) já guarda o resultado; assim ele não entra duas vezes. */
  function buscarItem(item, { dono = true, registrar = true } = {}) {
    return jobItem(item, LOJAS, dono, { id: 'item:' + agora(), tipo: 'consulta_item' }, { registrar }).promessa;
  }

  /**
   * Guarda no painel o link do melhor de cada loja (Casa › Links para comprar) e devolve as linhas
   * da resposta. Sem `links` (testes antigos), nada é guardado.
   */
  function guardarLinks(r, { pedido, origem }) {
    if (!links || !r?.porLoja?.length) return [];
    const LC = require('./links-compra');
    const salvos = [];
    for (const { loja, melhor: p } of r.porLoja.slice().sort((a, b) => a.melhor.preco - b.melhor.preco)) {
      const l = LC.linkDoProduto(loja, p);
      if (!l) continue;
      const u = M.precoPorMedida(p.preco, p.produto);
      const e = links.salvar({ pedido: pedido || r.termo, titulo: p.produto, loja, preco: p.preco, unitario: u ? { valor: u.valor, rotulo: u.rotulo } : null,
        frete: Number.isFinite(p.frete) ? p.frete : null, tipo: l.tipo, link: l.link, origem });
      if (e) salvos.push(e);
    }
    return salvos;
  }
  /** "Amazon: R$ 5,49 (R$ 5,49/litro), frete grátis. Leite Integral 1L\n   link da busca na loja: https://…" */
  const linhaDoSalvo = (e) => require('./links-compra').linhaDoLink(e, { reais: M.reais });

  /**
   * Procura termos nos apps de loja e devolve o texto da resposta. Sempre na frente do automático.
   * Com `links`, responde com o melhor de cada loja e o link, que fica salvo no painel.
   * carrinho: o dono pediu para pôr no carrinho; a Ponte não põe (pedido dele, 17/12) e avisa uma vez.
   */
  async function procurar(termos, { origem = 'whatsapp', carrinho = false, lojas = LOJAS, estruturado = false } = {}) {
    const lote = { id: 'procura:' + agora(), tipo: 'consulta_item' };
    const quais = LOJAS.filter((l) => lojas.includes(l));
    const jobs = termos.map((t) => jobItem({ nome: String(t).trim() }, quais.length ? quais : LOJAS, true, lote));
    const rs = await Promise.all(jobs.map((j) => j.promessa));
    await avisarAchados(rs.flatMap((r) => r?.achados || []));
    const linhas = [], falhas = new Set(), itens = [];
    let salvos = 0;
    rs.forEach((r, i) => {
      if (!r) {
        linhas.push(`${termos[i]}: não consegui procurar agora.`);
        itens.push({ termo: String(termos[i] || ''), melhor: null, porLoja: [], falharam: [], responderam: 0, links: [], texto: 'Não consegui procurar agora.' });
        return;
      }
      for (const f of r.falharam) falhas.add(f);
      const guardados = guardarLinks(r, { pedido: termos[i], origem });
      const LC = require('./links-compra');
      const porLoja = (r.porLoja || []).map(({ loja, melhor }) => {
        const l = LC.linkDoProduto(loja, melhor), u = M.precoPorMedida(melhor.preco, melhor.produto);
        return { ...melhor, loja, unitario: u ? { valor: Math.round(u.valor * 100) / 100, rotulo: u.rotulo } : null,
          link: l?.link || null, linkTipo: l?.tipo || null, linkRotulo: l ? LC.ROTULO_TIPO[l.tipo] : null };
      });
      if (guardados.length) {
        salvos += guardados.length;
        linhas.push(`${r.termo}, o melhor de cada loja:`);
        for (const e of guardados) linhas.push('• ' + linhaDoSalvo(e));
      } else if (r.melhor) linhas.push(linhaDoMelhor(r.termo, r.melhor));
      else linhas.push(r.responderam ? `${r.termo}: não achei nos apps.` : `${r.termo}: nenhum app respondeu.`);
      itens.push({ termo: r.termo, melhor: r.melhor || null, porLoja, lojasResultado: r.lojasResultado || [], falharam: r.falharam || [], responderam: r.responderam || 0,
        links: guardados.map((e) => ({ id: e.id, loja: e.loja, lojaNome: e.lojaNome || e.loja, titulo: e.titulo, preco: e.preco, frete: e.frete, link: e.link, tipo: e.tipo, tipoRotulo: e.tipoRotulo })),
        semOfertaAdequada: !!r.semOfertaAdequada,
        texto: guardados.length ? 'Melhor de cada loja com link salvo.' : r.melhor ? linhaDoMelhor(r.termo, r.melhor) : r.responderam ? 'Não achei nos apps.' : 'Nenhum app respondeu.' });
    });
    if (falhas.size) linhas.push('Não responderam: ' + [...falhas].join('. ') + '.');
    const { FRASE_CARRINHO, FRASE_PAINEL } = require('./links-compra');
    if (carrinho) linhas.push(salvos ? FRASE_CARRINHO + ' Fica em Casa › Links para comprar.' : 'Não ponho no carrinho por enquanto.');
    else if (salvos) linhas.push(FRASE_PAINEL);
    const texto = linhas.join('\n');
    return estruturado ? { texto, itens, salvos } : texto;
  }

  function comando(texto) {
    const original = String(texto || '').trim().replace(/[?.!]+$/, '');
    const normal = original.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const atualiza = normal.match(/^atualiz[ae] (?:os |as )?(precos|mercados|lojas)$/);
    if (atualiza) return atualizar(atualiza[1] === 'precos' ? 'tudo' : atualiza[1]).mensagem;
    if (/^pesquis[ae] a lista (?:do mercado|de compras)$/.test(normal)) {
      const nomes = listar().filter((i) => ['acabou', 'acabando', 'pouco'].includes(i.estado)).map((i) => i.nome);
      return nomes.length ? procurar(nomes) : 'Não há itens para repor na lista.';
    }
    const termo = pedidoDePreco(original, { conhecidos: itens().map((i) => i.nome) });
    return termo ? procurar([termo]) : null;
  }

  function horarios() {
    return { mercados: A.horarios.mercados || PADRAO.mercados, lojas: A.horarios.lojas || PADRAO.lojas };
  }
  function configurar(grupo, texto) {
    if (!PADRAO[grupo]) return { ok: false, mensagem: 'Não conheço esse horário.' };
    const lidos = lerHorarios(texto);
    if (!lidos) return { ok: false, mensagem: 'Não entendi os horários. Escreva assim: 7, 12, 18.' };
    A.horarios[grupo] = lidos;
    // horário novo que já passou hoje não dispara leitura na hora em que foi salvo
    const slot = slotDe(lidos);
    if (slot) A.feitos[grupo] = slot.id;
    salvarEstado();
    return { ok: true, mensagem: `${ROTULO_GRUPO[grupo]}: ${lidos.join(', ')}.` };
  }
  /** Próximo horário real (America/Sao_Paulo) de uma lista ['07:00', '12:00']. */
  function proximoHorario(lista, em = agora()) {
    const p = horaSp.partes(em);
    if (!p || !Array.isArray(lista) || !lista.length) return null;
    const minutos = lista.map((h) => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; })
      .filter((m) => m != null).sort((a, b) => a - b);
    if (!minutos.length) return null;
    const atual = p.hora * 60 + p.minuto;
    const hoje = minutos.find((m) => m > atual);
    const alvo = hoje ?? minutos[0];
    const dia = horaSp.dia(em);
    const base = horaSp.inicioDoDia(hoje !== undefined || alvo > atual ? dia : horaSp.somarDias(dia, 1));
    return base + alvo * 60000;
  }
  function slotDe(lista) {
    const t = agora(), min = horaSp.minutoDoDia(t), dia = horaSp.dia(t);
    let achou = null;
    for (const h of lista) { const [a, b] = h.split(':').map(Number); if (a * 60 + b <= min && (!achou || a * 60 + b > achou.min)) achou = { min: a * 60 + b, id: dia + ' ' + h }; }
    return achou ? { id: achou.id, atraso: min - achou.min } : null;
  }
  /** Chamado de minuto em minuto: dispara a leitura do horário que chegou (uma vez, até 3 horas depois). */
  function tique() {
    const disparados = [];
    for (const grupo of ['mercados', 'lojas']) {
      const slot = slotDe(horarios()[grupo]);
      if (!slot || A.feitos[grupo] === slot.id || slot.atraso * 60000 > 3 * HORA) continue;
      A.feitos[grupo] = slot.id;
      salvarEstado();
      atualizar(grupo, { dono: false });
      disparados.push(grupo);
    }
    return disparados;
  }

  function painel() {
    const emFila = (loja) => fila.some((j) => j.chave === 'mercado:' + loja || j.chave === 'promocoes:' + loja || (j.chave.startsWith('item:') && j.chave.split(':')[2].split('+').includes(loja)));
    let progresso = null;
    if (atual) {
      const lote = lotes.find((l) => l.jobs.includes(atual));
      progresso = atual.rotulo + (lote && lote.jobs.length > 1 ? ` ${lote.jobs.indexOf(atual) + 1} de ${lote.jobs.length}` : '');
    }
    const hs = horarios();
    const daLoja = (job, id) => job.chave === 'mercado:' + id || job.chave === 'promocoes:' + id || (job.chave.startsWith('item:') && job.chave.split(':')[2]?.split('+').includes(id));
    const naFilaDe = (id) => fila.filter((j) => daLoja(j, id));
    const apps = [...MERCADOS, ...LOJAS].map((id) => {
      const a = A.apps[id] || {}, mercado = !!L.NOMES[id].mercado, grupo = mercado ? 'mercados' : 'lojas';
      const naFila = emFila(id);
      const lendo = !!atual && daLoja(atual, id);
      const motivo = a.motivo || null;
      const status = lendo ? 'lendo' : naFila ? 'na_fila' : motivo ? (/bloquead|tela bloqueada|desbloqueie|celular.*bloqueado/i.test(motivo) ? 'bloqueado' : 'falhou')
        : a.em ? 'atualizado' : a.tentou ? 'tentou' : 'nunca_lido';
      const ciclo = a.ultimoCiclo || null;
      const compat = typeof a.compat === 'number' ? a.compat : (typeof ciclo?.itensCompativeis === 'number' ? ciclo.itensCompativeis : null);
      const filaFonte = naFilaDe(id);
      const proximoJob = filaFonte[0] || null;
      return { id, nome: L.NOMES[id].nome, origem: 'app ' + L.NOMES[id].de, mercado, grupo,
        ultima: a.em || 0, ultimoSucesso: a.ultimoSucesso || a.em || 0, ultimaTentativa: a.tentou || a.em || 0,
        produtos: a.n || 0, unidade: mercado ? 'ofertas lidas' : 'anuncios lidos', unidadeSingular: mercado ? 'oferta lida' : 'anuncio lido',
        status, motivo, naFila, lendo, encartes: a.encartes || null,
        naFilaQuantidade: filaFonte.length + (lendo ? 1 : 0),
        itemCorrente: lendo ? (atual.rotulo || null) : (proximoJob ? (proximoJob.rotulo || null) : null),
        tipoCiclo: ciclo?.tipo || null, cicloTipo: ciclo?.tipo || null,
        resultadosCiclo: typeof ciclo?.resultados === 'number' ? ciclo.resultados : null,
        anunciosTotais: typeof ciclo?.anuncios === 'number' ? ciclo.anuncios : null,
        ofertasTotais: typeof ciclo?.ofertas === 'number' ? ciclo.ofertas : null,
        itensCompativeis: compat, compat,
        ultimoCiclo: ciclo,
        proximoEm: proximoHorario(hs[grupo], agora()), horarios: hs[grupo] };
    });
    const filaInfo = { total: fila.length + (atual ? 1 : 0), aguardando: fila.length, lendo: atual ? { chave: atual.chave, rotulo: atual.rotulo } : null };
    return {
      progresso, naFila: fila.length, totalNaFila: filaInfo.total, fila: filaInfo, atual: atual ? { chave: atual.chave, rotulo: atual.rotulo } : null,
      lendo: !!atual, ultima: A.ultima || null, ultimoCicloConcluido: A.ultima || null, horarios: hs,
      grupos: { mercados: { ultimoSucesso: Math.max(0, ...apps.filter((x) => x.grupo === 'mercados').map((x) => x.ultimoSucesso)), proximoEm: proximoHorario(hs.mercados, agora()),
        naFila: apps.filter((x) => x.grupo === 'mercados').reduce((s, x) => s + x.naFilaQuantidade, 0), lendo: apps.some((x) => x.grupo === 'mercados' && x.lendo) },
        lojas: { ultimoSucesso: Math.max(0, ...apps.filter((x) => x.grupo === 'lojas').map((x) => x.ultimoSucesso)), proximoEm: proximoHorario(hs.lojas, agora()),
        naFila: apps.filter((x) => x.grupo === 'lojas').reduce((s, x) => s + x.naFilaQuantidade, 0), lendo: apps.some((x) => x.grupo === 'lojas' && x.lendo) } },
      apps,
    };
  }
  /** Apps que pediram algo que só o dono resolve, para o aviso de saúde. */
  function problemas() {
    return Object.entries(A.apps).flatMap(([id, a]) => a.motivo && L.NOMES[id] ? [{ app: L.NOMES[id].nome, motivo: a.motivo }] : []);
  }

  /** Uma linha por app na lista de conexões do painel (saúde): última leitura e o motivo quando falhou. */
  function conexoes() {
    return [...MERCADOS, ...LOJAS].map((id) => {
      const a = A.apps[id] || {}, n = L.NOMES[id];
      return { nome: 'App ' + n.de, capacidade: n.mercado ? 'Ofertas do mercado, só leitura' : 'Busca e preço, só leitura',
        estado: a.motivo ? a.motivo : a.em ? 'Leitura feita' : 'Ainda não lido', em: a.em || null, falhou: !!a.motivo };
    });
  }

  return { atualizar, procurar, buscarItem, comando, tique, painel, problemas, conexoes, configurar, horarios, itens, avaliar, avisarAchados, ocioso: () => !atual && !fila.length };
}

module.exports = { criarAppsCasa, pedidoDePreco, pesquisaDeProduto, pareceProduto, casaProduto, melhorPara, lerHorarios, linhaDoMelhor, PADRAO, marcaConfere, tamanhoServe, capacidadeDe, dadosDoItem, medidaDoItemCadastro, motivoIncompativel, motivoEstruturado, fichaCanonica };
