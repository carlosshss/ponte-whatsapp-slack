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
const horaSp = require('./hora-sp');
const { chaveProduto, tokensProduto } = require('./util');
const C = require('./compatibilidade');
const EMB = require('./embalagem-item');
const R = require('./ranking');
const { palavrasProduto, dadosDoItem, marcaConfere, capacidadeDe, produtoCombina, casaProduto, porEmbalagem, medidaDoItemCadastro, tamanhoServe, motivoEstruturado, motivoIncompativel } = C;
const M = require('./medida-preco');
const L = require('./marketplaces/apps-leitores');
const { MERCADOS, LOJAS } = require('./marketplaces/apps-celular');
const { criarFotosEncarte } = require('./marketplaces/fotos-encarte');

const LA = require('./leitura-apps');
const { criarCicloLojas } = require('./ciclo-lojas');

const DIA = 86400000, HORA = 3600000;
const PADRAO = { mercados: ['07:00', '12:00', '18:00'], lojas: ['09:00', '14:00', '20:00'] };
const ROTULO_GRUPO = { mercados: 'Ofertas dos mercados', lojas: 'Preços das lojas' };
const emApp = (loja) => ({ fort: 'no Fort (app)', catarinao: 'no Catarinão (app)', brasilAtacadista: 'no Brasil Atacadista (app)', amazon: 'na Amazon (app)', mercadoLivre: 'no Mercado Livre (app)', shopee: 'na Shopee (app)' })[loja] || 'no app';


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



/**
 * O melhor preço para um termo entre os produtos lidos. Com medida, vence o menor preço por kg,
 * litro ou unidade; sem medida em nenhum anúncio, o menor preço cheio (e sem dizer que é mais barato).
 */
function melhorPara(termo, produtos, { marca = '', item = null, embalagem = null, necessidade = null } = {}) {
  const cadastro = item && typeof item === 'object' ? { ...item, marca: marca || item.marca || '' } : { nome: termo, marca };
  // o contrato único decide (identidade, marca, variante, medida e a embalagem passada explicitamente)
  const serve = produtos.filter((p) => !motivoIncompativel(cadastro, p.produto, { embalagem }));
  // ranking e cálculo: uma função só (ranking.js); mesma base do cadastro, kit/condição/frete desconhecido depois, centavos e desempate fixos
  return R.escolher(serve, { necessidade, base: medidaDoItemCadastro(cadastro).base || null });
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

function criarAppsCasa({ estado, salvarEstado = () => {}, apps, ofertas, precos = () => null, listar = () => [], interesses = () => [], compras = () => [], avisar = async () => false, tetoDoDia = () => 3, aoLerItem = () => {}, links = null, log = () => {}, agora = Date.now, lerImagem = null, fotos = null }) {
  const embalagemDe = (item) => EMB.embalagemParaItem(item, estado);
  const incompativelCom = (item, titulo) => motivoIncompativel(item, titulo, { embalagem: embalagemDe(item) });
  const A = (estado.appsLojas = estado.appsLojas || {});
  for (const k of ['apps', 'horarios', 'feitos', 'historico', 'avisados', 'promocoes']) A[k] = A[k] || {};
  const diario = LA.criarDiarioDeLeituras({ dados: (A.leituras = A.leituras || {}), agora });
  const fotosEncarte = fotos || criarFotosEncarte({ lerImagem, agora, log }); // sem fila injetada, vale só enquanto o processo vive
  const ciclos = criarCicloLojas({ dados: (A.cicloLojas = A.cicloLojas || {}), parciais: (A.itensParciais = A.itensParciais || {}), agora });
  // leitura aberta no disco = cortada pelo reinício: diz isso no painel em vez de deixar o "Atualizado" antigo
  for (const loja of diario.fecharCortadas()) {
    const u = diario.de(loja).ultima;
    A.apps[loja] = { ...A.apps[loja], motivo: LA.frasePorque(u), parcial: u.situacao === 'parcial' };
    if (u.pedido === 'dono' && MERCADOS.includes(loja)) diario.marcarRepeticao(loja, agora()); // o horário tem a retomada dele
  }
  // volta das lojas que o reinício cortou: continua do item seguinte em vez de recomeçar a lista
  for (const loja of LOJAS) {
    const c = ciclos.aberto(loja);
    if (!c) continue;
    if (!ciclos.recente(loja)) { ciclos.fechar(loja); continue; }
    const comecou = (diario.de(loja).ultima?.inicio || 0) >= c.inicio;
    diario.marcarRepeticao(loja, agora(), ...(comecou ? [] : [1]));
  }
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
    const cobre = (j, k) => j.chave === k.chave || (!!j.lojas && !!k.volta && j.termo === k.termo && k.lojas.every((l) => j.lojas.includes(l)));
    const igual = (atual && cobre(atual, job)) ? atual : fila.find((j) => cobre(j, job));
    if (igual) {
      if (job.dono) priorizar(igual);
      return igual;
    }
    let pronto;
    const novo = { ...job, promessa: new Promise((ok) => { pronto = ok; }) };
    novo.pronto = pronto;
    // a volta por mais lojas engole a busca menor do mesmo item que ainda espera na fila
    if (novo.volta) for (const menor of fila.filter((j) => j.volta && cobre(novo, j))) {
      fila.splice(fila.indexOf(menor), 1);
      novo.dono = novo.dono || menor.dono;
      novo.promessa.then(menor.pronto);
    }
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
        try { r = await atual.rodar(atual); }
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
      if (produtos.some((p) => p && p.produto && !incompativelCom(item, p.produto))) vistos.add(chaveProduto(item.nome));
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
  /**
   * Guarda o resultado de uma leitura no cartão do app. `situacao`: 'completa' é a única que vira "Atualizado";
   * 'parcial' guarda o que leu sem contar como sucesso; 'lendo' é um item no meio da volta das lojas (só soma).
   */
  function anotarApp(loja, r, somar, tipoCiclo = 'mercado', medida = null) {
    anotarCiclo(loja, r, somar, tipoCiclo, medida);
    if (tipoCiclo === 'mercado' && (r.encartes || !r.codigo)) A.apps[loja] = { ...A.apps[loja], encartes: textoDosEncartes(r.encartes) };
  }
  function anotarCiclo(loja, r, somar, tipoCiclo, medida) {
    const antes = A.apps[loja] || {};
    const t = agora();
    // uma busca avulsa não conserta uma volta que ficou pela metade: o cartão continua "em parte"
    const situacao = medida?.situacao || (antes.parcial && tipoCiclo !== 'mercado' ? 'lendo' : null) || (r.codigo && r.produtos?.length ? 'parcial' : 'completa');
    const produtos = Array.isArray(r.produtos) ? r.produtos.length : 0;
    const compat = itensCompativeisDe(r.produtos || []);
    if (produtos) {
      const mesmoLote = !!(somar && antes.lote === somar);
      const motivo = situacao === 'parcial' ? LA.frasePorque(medida || r) : null;
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t,
        ...(situacao === 'completa' ? { em: t, ultimoSucesso: t, motivo: null, parcial: false } : {}),
        ...(situacao === 'parcial' ? { motivo, parcial: true } : {}),
        n: (mesmoLote ? (antes.n || 0) : 0) + produtos,
        compat: mesmoLote && typeof antes.compat === 'number' ? antes.compat + compat : compat,
        lote: somar || null,
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: produtos, anuncios: produtos, ofertas: produtos, itensCompativeis: compat, status: situacao === 'parcial' ? 'parcial' : 'ok', ...(motivo ? { motivo } : {}) } };
    } else if (r.codigo === 'semProduto' && somar && antes.lote === somar && antes.n) {
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t,
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: 0, anuncios: 0, ofertas: 0, itensCompativeis: 0, status: 'ok' } };
    } else {
      const motivo = r.motivo || L.fraseDoMotivo(loja, 'semProduto');
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t, ultimoSucesso: antes.ultimoSucesso || antes.em || 0,
        ...(situacao === 'lendo' ? {} : { motivo, parcial: situacao === 'parcial' }),
        ...(somar && antes.lote !== somar && situacao === 'lendo' ? { n: 0, compat: null, lote: somar } : {}),
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: 0, anuncios: 0, ofertas: 0, itensCompativeis: 0, status: 'falhou', motivo } };
    }
  }

  // ---------- a volta das lojas pela lista ----------
  /** Atualiza a medição da volta depois de cada item, para o reinício no meio não apagar o que já foi contado. */
  function medirLoja(loja) {
    if (!ciclos.aberto(loja)) return;
    const d = diario.de(loja);
    if (d.ultima?.situacao !== 'lendo') return;
    const { itens: itensDaLista, promocoes } = ciclos.medir(loja);
    Object.assign(d.ultima, { itens: itensDaLista, promocoes });
  }
  function comecarLojas(lojas, job) {
    for (const loja of lojas) {
      if (!ciclos.aberto(loja) || diario.de(loja).ultima?.situacao === 'lendo') continue;
      diario.comecar(loja, { tipo: 'lojas', pedido: job.dono ? 'dono' : 'horario', horario: job.dono ? null : A.feitos.lojas || null });
      medirLoja(loja);
    }
  }
  /** Fim da volta de uma loja: só é "Atualizado" quando a lista terminou. */
  function fecharLoja(loja) {
    const medida = ciclos.medir(loja, { acabou: true });
    if (!medida || !ciclos.aberto(loja)) return;
    const reg = diario.terminar(loja, { ...medida, motivo: medida.codigo && medida.codigo !== 'reinicio' ? L.fraseDoMotivo(loja, medida.codigo) : null });
    ciclos.fechar(loja);
    const a = A.apps[loja] || {}, t = agora();
    if (reg.situacao === 'completa' && a.n > 0) A.apps[loja] = { ...a, em: t, ultimoSucesso: t, motivo: null, parcial: false };
    else if (reg.situacao === 'completa') A.apps[loja] = { ...a, tentou: t, ultimaTentativa: t, motivo: null, parcial: false };
    else A.apps[loja] = { ...a, tentou: t, ultimaTentativa: t, parcial: reg.situacao === 'parcial',
      motivo: reg.situacao === 'parcial' && reg.itens ? `Procurei ${reg.itens.procurados} de ${reg.itens.total} itens da lista. ${LA.frasePorque(reg)}` : LA.frasePorque(reg) };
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
        if (incompativelCom(item, p.produto)) continue;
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
    return b.base === a.base && C.tamanhoDentro(q, r); // critério único de tamanho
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
  /** Jornal/encarte lidos por imagem viram ofertas no mesmo histórico do app; só a página lida deixa de ser relida. */
  function ofertasDasFotos(loja, lidas) {
    const digests = lidas.map((f) => f.digest).filter(Boolean);
    if (digests.length && typeof apps.marcarLidas === 'function') apps.marcarLidas(loja, digests);
    return ofertasDosItens(loja, lidas.flatMap((f) => f.itens));
  }
  function ofertasDosItens(loja, itensLidos) {
    const ofertasLidas = [];
    for (const it of itensLidos) {
      const nome = String(it.produto || it.nome || '').trim().slice(0, 160), preco = Number(it.preco);
      if (nome.length < 3 || !(preco > 0)) continue;
      ofertasLidas.push({ loja, produto: nome, preco, de: null, quantidade: null, medida: null, pacote: null, kit: false, exclusiva: false, validade: it.validade || null, ...(it.validade && it.inicio ? { inicio: it.inicio } : {}), frete: null, condicao: null });
    }
    return ofertasLidas;
  }
  /** Fotos que esperavam a IA: lê as que já podem ser tentadas, sem abrir app nenhum. Uma rodada por vez. */
  let lendoFotos = null;
  function lerFotosPendentes() {
    if (lendoFotos) return lendoFotos;
    const lojas = fotosEncarte.lojasParaLer().filter((loja) => atual?.chave !== 'mercado:' + loja); // a leitura em curso já cuida das dela
    if (!lojas.length) return Promise.resolve(0);
    lendoFotos = (async () => {
      let total = 0;
      for (const loja of lojas) {
        const lidas = await fotosEncarte.ler(loja);
        if (!lidas.length) continue;
        const produtos = ofertasDasFotos(loja, lidas);
        total += lidas.length;
        log(`apps: ${loja}: a IA voltou e leu ${lidas.length} páginas guardadas (${produtos.length} ofertas); faltam ${fotosEncarte.pendentes(loja)}`);
        if (produtos.length) ofertas.registrarDoApp(loja, produtos);
        corrigirEspera(loja, produtos.length);
        const achados = avaliar(produtos);
        salvarEstado();
        fotosEncarte.confirmar(lidas);
        await avisarAchados(achados);
      }
      return total;
    })().catch((e) => { log('! apps: fotos guardadas: ' + e.message); return 0; }).finally(() => { lendoFotos = null; });
    return lendoFotos;
  }
  /** A leitura que só esperava a IA vira completa quando a última foto dela é lida. */
  function corrigirEspera(loja, novas) {
    const reg = diario.corrigir(loja, (u) => {
      if (!u.encartes?.paginas.esperandoIa) return;
      const p = u.encartes.paginas;
      p.esperandoIa = Math.min(p.esperandoIa, fotosEncarte.pendentes(loja));
      p.lidas = p.vistas - p.esperandoIa;
      if (!p.esperandoIa && u.parou === 'iaLimite') u.parou = 'terminou';
    });
    if (!reg) return;
    const a = A.apps[loja] || {};
    A.apps[loja] = { ...a, n: (a.n || 0) + novas, ...(a.parcial && reg.situacao === 'completa' ? { em: reg.fim, ultimoSucesso: reg.fim, motivo: null, parcial: false } : {}) };
  }

  function jobMercado(loja, dono) {
    return pedir({ chave: 'mercado:' + loja, dono, rotulo: `Lendo app ${L.NOMES[loja].de}…`, rodar: async () => {
      diario.comecar(loja, { pedido: dono ? 'dono' : 'horario', horario: dono ? null : A.feitos.mercados || null });
      salvarEstado();
      let r;
      try { r = await apps.lerMercado(loja); }
      catch (e) { diario.terminar(loja, { parou: 'erro', codigo: 'erro', motivo: null }); throw e; }
      const produtos = [...(r.produtos || [])];
      for (const arq of r.capturas || []) fotosEncarte.guardar({ loja, arq, digest: r.digests?.[arq] || null });
      const lidas = await fotosEncarte.ler(loja);
      produtos.push(...ofertasDasFotos(loja, lidas));
      // página já lida que continua no app: as ofertas dela seguem valendo hoje, sem gastar a IA
      const jaTem = new Set(produtos.map((p) => p.produto + '|' + p.preco));
      produtos.push(...ofertasDosItens(loja, (r.jaLidas || []).flatMap((d) => fotosEncarte.ofertasDaPagina?.(loja, d) || [])).filter((p) => !jaTem.has(p.produto + '|' + p.preco)));
      const visto = r.encartes || {};
      const naoLidas = Math.min(fotosEncarte.pendentes(loja), (r.capturas || []).length + (visto.esperando || 0));
      const r2 = { ...r, produtos };
      const medida = diario.terminar(loja, LA.medirMercado(r, { esperandoIa: naoLidas }));
      anotarApp(loja, r2, null, 'mercado', medida);
      if (produtos.length) ofertas.registrarDoApp(loja, produtos);
      const achados = avaliar(produtos);
      salvarEstado();
      fotosEncarte.confirmar(lidas);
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
    return pedir({ chave: `item:${chaveProduto(termo)}:${lojas.join('+')}`, termo: chaveProduto(termo), lojas, volta: !!lote.ciclo, dono, rotulo: `Procurando ${item.nome} nos apps…`, rodar: async (job) => {
      if (lote.ciclo) { comecarLojas(lojas, job); salvarEstado(); }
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
        anotarApp(r.loja, r, (lote.ciclo && ciclos.id(r.loja)) || lote.id, lote.tipo || 'consulta_item', lote.ciclo ? { situacao: 'lendo' } : null);
      }
      const chaveItem = chaveProduto(item.nome);
      ciclos.marcarItem(chaveItem, respostas).forEach(medirLoja);
      const novos = respostas.flatMap((r) => r.produtos);
      // item que só esperava uma loja: o preço é decidido com o que as outras já tinham respondido
      if (lote.ciclo) respostas.push(...ciclos.juntar(chaveItem, respostas));
      lojas = LOJAS.filter((l) => respostas.some((r) => r.loja === l));
      const produtos = respostas.flatMap((r) => r.produtos);
      const opcoesMelhor = { marca: item.marca || '', item, embalagem: embalagemDe(item) };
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
      // títulos de mesmo produto lidos (qualquer tamanho): de onde saem as opções da pergunta de tamanho do pacote
      const titulos = [...new Set(produtos.map((p) => p.produto).filter((t) => produtoCombina(item, t, item.marca || '', { ignorarTamanho: true })))].slice(0, 20);
      const resultado = { termo: item.nome, melhor, titulos, porLoja, lojasResultado, falharam, responderam: respostas.filter((r) => !r.codigo || r.codigo === 'semProduto').length, ...(semOfertaAdequada ? { semOfertaAdequada: true } : {}) };
      if (melhor) ciclos.marcarPreco(lojas, chaveItem);
      resultado.achados = avaliar(novos);
      if (registrar && lojas.length === LOJAS.length) {
        precos()?.registrar?.(item, resultado);
        try { aoLerItem(item, resultado); } catch (e) { log('! apps: ' + e.message); }
      }
      salvarEstado();
      return resultado;
    } });
  }
  function jobPromocoes(loja, dono, lote) {
    return pedir({ chave: 'promocoes:' + loja, dono, rotulo: `Lendo as promoções do app ${L.NOMES[loja].de}…`, rodar: async (job) => {
      comecarLojas([loja], job);
      const r = await apps.promocoesDaLoja(loja);
      if (r.produtos.length || (r.codigo && r.codigo !== 'semProduto')) anotarApp(loja, r, ciclos.id(loja) || lote.id, 'promocoes', { situacao: 'lendo' });
      if (ciclos.marcarPromocoes(loja, r)) medirLoja(loja);
      const lista = itens();
      const daCasa = r.produtos.filter((p) => lista.some((i) => !incompativelCom(i, p.produto)));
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
      lote.ciclo = true; lote.lojas = quais.lojas;
      const chaves = itens().map((i) => chaveProduto(i.nome));
      for (const loja of quais.lojas) if (!lotes.some((l) => l.lojas?.includes(loja))) ciclos.abrir(loja, chaves, lote.id);
      for (const item of itens()) pedirDaVolta(item, quais.lojas, dono, lote);
      for (const loja of quais.lojas) lote.jobs.push(jobPromocoes(loja, dono, lote));
    }
    rodarLote(lote, quais);
    return { ok: true, mensagem: ocupado ? 'Na fila. Começo assim que terminar a leitura de agora.' : 'Começando a leitura dos apps.', fim: lote.fim };
  }
  /** Um item da volta. Se outra busca igual já estava na fila, a resposta dela vale para esta volta. */
  function pedirDaVolta(item, lojas, dono, lote) {
    const job = jobItem(item, lojas, dono, lote), chave = chaveProduto(item.nome);
    lote.jobs.push(job);
    job.promessa.then((r) => {
      if (!r?.lojasResultado) return;
      ciclos.marcarItem(chave, r.lojasResultado.map((x) => ({ loja: x.loja, codigo: x.estado === 'falha' ? 'erro' : null, produtos: { length: x.quantidade } })), { soPendente: true }).forEach(medirLoja);
      if (r.melhor) ciclos.marcarPreco(lojas, chave);
    });
  }
  /** Continua a volta das lojas de onde parou: só os itens (e promoções) que faltam em cada uma. */
  function continuarLojas(quais) {
    const lista = itens(), chaves = lista.map((i) => chaveProduto(i.nome));
    const lojas = quais.filter((loja) => ciclos.reabrir(loja, chaves));
    for (const loja of quais) if (!lojas.includes(loja)) diario.de(loja).repetir = null; // passou da validade: o próximo horário lê
    if (!lojas.length) return [];
    const lote = { id: `continua:${agora()}:${lotes.length}`, alvo: 'continua', jobs: [], inicio: agora(), tipo: 'refresh_lote', ciclo: true, lojas };
    for (const item of lista) {
      const faltam = lojas.filter((loja) => ciclos.pendente(loja, chaveProduto(item.nome)));
      if (faltam.length) pedirDaVolta(item, faltam, false, lote);
    }
    for (const loja of lojas) if (ciclos.promocoesPendentes(loja)) lote.jobs.push(jobPromocoes(loja, false, lote));
    log(`apps: ${lojas.join(', ')}: continuando a lista de onde parou (${lote.jobs.length} buscas)`);
    rodarLote(lote, { mercados: [], lojas });
    return lojas;
  }
  function rodarLote(lote, quais) {
    lotes.push(lote);
    lote.fim = Promise.all(lote.jobs.map((j) => j.promessa)).then(async (rs) => {
      lotes.splice(lotes.indexOf(lote), 1);
      for (const loja of lote.lojas || []) if (!lotes.some((l) => l.lojas?.includes(loja))) fecharLoja(loja);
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
      if (lote.alvo === 'continua') ({ procurados, comPreco: precosAchados } = ciclos.contagem(LOJAS)); // a volta inteira, não só o que faltava
      let texto = `Ciclo concluído às ${horaSp.legivel(agora()).slice(-5)}: ${partes.join(' e ') || 'nada para procurar'}.`;
      if (falhas.size) texto += ' ' + [...falhas].join('. ') + '.';
      // procurados/comPreco: a contagem estruturada do ciclo (contagem-casa.js); `texto` continua igual para o WhatsApp e os avisos.
      A.ultima = { em: agora(), alvo: lote.alvo === 'continua' ? 'lojas' : lote.alvo, tipo: lote.tipo, texto, procurados: quais.lojas.length ? procurados : null, comPreco: quais.lojas.length ? precosAchados : null };
      salvarEstado();
      await avisarAchados(rs.flatMap((r) => r?.achados || []));
      return texto;
    });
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
        // Decisão do dono (21/12/2026, "Mesma regra"): a ordem dos links é a do ranking (frete conhecido primeiro, depois unitário)
    const ordemLinks = R.ordenar(r.porLoja.map((x) => ({ ...x.melhor, loja: x.loja }))).map((x) => r.porLoja.find((y) => y.loja === x.oferta.loja));
    for (const { loja, melhor: p } of ordemLinks) {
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
  /**
   * O horário é marcado como feito ANTES da leitura rodar e a fila só existe em memória. Se a Ponte
   * reinicia no meio, o app que não chegou a tentar ficaria sem leitura até o próximo horário.
   * Para o último horário já marcado (até 3 horas atrás), recoloca na fila o app cuja última tentativa
   * é anterior ao início do horário. Uma vez por app e horário por execução; a fila já evita repetir o que está nela.
   */
  const retomados = new Set();
  function retomarInterrompidas(grupos = ['mercados', 'lojas']) {
    const refeitos = [];
    for (const grupo of grupos) {
      const id = A.feitos[grupo], m = String(id || '').match(/^(\d{4}-\d{2}-\d{2}) (\d{1,2}):(\d{2})$/);
      if (!m) continue;
      const inicio = horaSp.inicioDoDia(m[1]) + (Number(m[2]) * 60 + Number(m[3])) * 60000;
      if (!(inicio <= agora()) || agora() - inicio > 3 * HORA) continue;
      const perdidas = [];
      for (const loja of grupo === 'mercados' ? MERCADOS : LOJAS) {
        const chave = id + '|' + loja;
        if (retomados.has(chave)) continue;
        const a = A.apps[loja] || {};
        if (Math.max(a.tentou || 0, a.ultimaTentativa || 0, a.em || 0) >= inicio) continue;
        retomados.add(chave);
        if (naFilaOuLendo(loja)) { refeitos.push(loja); continue; } // só está esperando a vez: não é leitura perdida
        if (diario.de(loja).repetir) { refeitos.push(loja); continue; } // já tem nova tentativa marcada, de onde parou
        log(`apps: ${loja}: leitura das ${m[2].padStart(2, '0')}:${m[3]} não chegou a rodar; recolocada na fila`);
        perdidas.push(loja);
        refeitos.push(loja);
      }
      // as três lojas juntas são uma volta só; pedir uma por uma faria três buscas por item
      if (grupo === 'lojas' && perdidas.length === LOJAS.length) atualizar('lojas', { dono: false });
      else for (const loja of perdidas) atualizar(loja, { dono: false });
    }
    return refeitos;
  }
  /** Falha que passa sozinha (tela apagada, app que não abriu): nova tentativa 10 minutos depois, até 3 por horário. */
  function repetirFalhas() {
    const quais = diario.paraRepetir().filter((loja) => !naFilaOuLendo(loja));
    const lojas = LOJAS.filter((l) => quais.includes(l));
    if (lojas.length) continuarLojas(lojas);
    for (const loja of quais.filter((l) => MERCADOS.includes(l))) {
      log(`apps: ${loja}: nova tentativa (${diario.de(loja).repetir.tentativa - 1} de ${LA.REPETIR.vezes})`);
      atualizar(loja, { dono: false });
    }
    return quais;
  }
  /** Chamado de minuto em minuto: dispara a leitura do horário que chegou (uma vez, até 3 horas depois). */
  function tique() {
    const disparados = [];
    const novos = new Set();
    for (const grupo of ['mercados', 'lojas']) {
      const slot = slotDe(horarios()[grupo]);
      if (slot && A.feitos[grupo] !== slot.id && slot.atraso * 60000 <= 3 * HORA) novos.add(grupo);
    }
    retomarInterrompidas(['mercados', 'lojas'].filter((g) => !novos.has(g)));
    for (const grupo of ['mercados', 'lojas']) {
      const slot = slotDe(horarios()[grupo]);
      if (!slot || A.feitos[grupo] === slot.id || slot.atraso * 60000 > 3 * HORA) continue;
      A.feitos[grupo] = slot.id;
      salvarEstado();
      atualizar(grupo, { dono: false });
      disparados.push(grupo);
    }
    repetirFalhas();
    lerFotosPendentes();
    return disparados;
  }

  const jobDoApp = (job, id) => job.chave === 'mercado:' + id || job.chave === 'promocoes:' + id || (job.chave.startsWith('item:') && !!job.chave.split(':')[2]?.split('+').includes(id));
  const naFilaOuLendo = (id) => (!!atual && jobDoApp(atual, id)) || fila.some((j) => jobDoApp(j, id));

  function painel() {
    const emFila = (loja) => fila.some((j) => jobDoApp(j, loja));
    let progresso = null;
    if (atual) {
      const lote = lotes.find((l) => l.jobs.includes(atual));
      progresso = atual.rotulo + (lote && lote.jobs.length > 1 ? ` ${lote.jobs.indexOf(atual) + 1} de ${lote.jobs.length}` : '');
    }
    const hs = horarios();
    const naFilaDe = (id) => fila.filter((j) => jobDoApp(j, id));
    const apps = [...MERCADOS, ...LOJAS].map((id) => {
      const a = A.apps[id] || {}, mercado = !!L.NOMES[id].mercado, grupo = mercado ? 'mercados' : 'lojas';
      const naFila = emFila(id);
      const lendo = !!atual && jobDoApp(atual, id);
      const motivo = a.motivo || null;
      const status = lendo ? 'lendo' : naFila ? 'na_fila' : motivo && a.parcial ? 'parcial' : motivo ? (/bloquead|tela bloqueada|desbloqueie|celular.*bloqueado/i.test(motivo) ? 'bloqueado' : 'falhou')
        : a.em ? 'atualizado' : a.tentou ? 'tentou' : 'nunca_lido';
      const ciclo = a.ultimoCiclo || null;
      const compat = typeof a.compat === 'number' ? a.compat : (typeof ciclo?.itensCompativeis === 'number' ? ciclo.itensCompativeis : null);
      const filaFonte = naFilaDe(id);
      const proximoJob = filaFonte[0] || null;
      return { id, nome: L.NOMES[id].nome, origem: 'app ' + L.NOMES[id].de, mercado, grupo,
        ultima: a.em || 0, ultimoSucesso: a.ultimoSucesso || a.em || 0, ultimaTentativa: a.tentou || a.em || 0,
        produtos: a.n || 0, unidade: mercado ? 'ofertas lidas' : 'anuncios lidos', unidadeSingular: mercado ? 'oferta lida' : 'anuncio lido',
        status, motivo, naFila, lendo, encartes: a.encartes || null,
        leitura: diario.resumo(id, { sucessoAntigo: a.ultimoSucesso || a.em || 0 }), medicao: A.leituras[id]?.ultima || null,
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
    return Object.entries(A.apps).flatMap(([id, a]) => a.motivo && !a.parcial && L.NOMES[id] ? [{ app: L.NOMES[id].nome, motivo: a.motivo }] : []);
  }

  /** Uma linha por app na lista de conexões do painel (saúde): última leitura e o motivo quando falhou. */
  function conexoes() {
    return [...MERCADOS, ...LOJAS].map((id) => {
      const a = A.apps[id] || {}, n = L.NOMES[id];
      return { nome: 'App ' + n.de, capacidade: n.mercado ? 'Ofertas do mercado, só leitura' : 'Busca e preço, só leitura',
        estado: a.parcial ? 'Lido em parte' : a.motivo ? a.motivo : a.em ? 'Leitura feita' : 'Ainda não lido', em: a.em || null, falhou: !!a.motivo && !a.parcial,
        leitura: diario.resumo(id, { sucessoAntigo: a.ultimoSucesso || a.em || 0 })?.frase || null };
    });
  }

  return { atualizar, lerFotosPendentes, procurar, buscarItem, comando, tique, retomarInterrompidas, painel, problemas, conexoes, configurar, horarios, itens, avaliar, avisarAchados, ocioso: () => !atual && !fila.length };
}

module.exports = { criarAppsCasa, pedidoDePreco, pesquisaDeProduto, pareceProduto, casaProduto, melhorPara, lerHorarios, linhaDoMelhor, PADRAO, marcaConfere, tamanhoServe, capacidadeDe, dadosDoItem, medidaDoItemCadastro, motivoIncompativel, motivoEstruturado, fichaCanonica };
