'use strict';
/**
 * Ofertas e preços da Casa pelos apps do celular (pedido do dono, 16/12/2026).
 *
 * - Aqui fica a decisão: comparação, ranking, preço bom, avisos, histórico e links. A leitura em si (fila do celular,
 *   horários, retomada, fotos) é do motor (leitor-motor.js), que roda dentro da Ponte ou no processo separado (leitor.js).
 * - Mercados: lê as ofertas dos apps do Fort, do Catarinão e do Brasil Atacadista.
 * - Lojas: procura os itens da Casa nos apps da Amazon, do Mercado Livre e da Shopee. Só a lista: não há leitura de páginas
 *   de promoção (decisão do dono, 23/12/2026); as ofertas dessas lojas são os anúncios de cada item com preço anterior maior.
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
const { criarMotor, esquecerPromocoes, lerHorarios, PADRAO, MERCADOS, LOJAS } = require('./leitor-motor');
const { criarFotosEncarte } = require('./marketplaces/fotos-encarte');

const DIA = 86400000;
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

/** Quanto tempo a oferta de uma loja que não respondeu desta vez continua valendo no painel. */
const VALE_OFERTA = 36 * 3600000;

function criarAppsCasa({ estado, salvarEstado = () => {}, apps, ofertas, precos = () => null, listar = () => [], interesses = () => [], compras = () => [], avisar = async () => false, tetoDoDia = () => 3, aoLerItem = () => {}, links = null, log = () => {}, agora = Date.now, lerImagem = null, fotos = null, folhas: opcoesDasFolhas = null, motorDe = criarMotor }) {
  const embalagemDe = (item) => EMB.embalagemParaItem(item, estado);
  const incompativelCom = (item, titulo) => motivoIncompativel(item, titulo, { embalagem: embalagemDe(item) });
  const A = (estado.appsLojas = estado.appsLojas || {});
  for (const k of ['apps', 'horarios', 'feitos', 'historico', 'avisados', 'promocoes', 'leituras', 'cicloLojas', 'itensParciais']) A[k] = A[k] || {};
  // o que ficou das páginas de promoção (até 23/12/2026) não vale mais: sobram só as ofertas de item com data de busca
  esquecerPromocoes(A);
  for (const x of Object.values(A.promocoes)) {
    if (!x || typeof x !== 'object') continue;
    if ('outras' in x || 'vistas' in x || 'paginas' in x) { x.em = 0; x.tentou = 0; } // a hora era da leitura da página
    delete x.outras; delete x.vistas; delete x.paginas;
    x.itens = (Array.isArray(x.itens) ? x.itens : []).filter((o) => o && typeof o.em === 'number' && !o.pagina);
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

  // folhas de pagamento lidas no Wiipo (folha-leitura.js); sem a opção, nada delas é lido
  const folhas = opcoesDasFolhas ? require('./folha-leitura').criarFolhaLeitura({ dados: (A.folhas = A.folhas || {}), salvar: salvarEstado, log, agora, ...opcoesDasFolhas }) : null;
  // o motor lê e entrega cada resultado a `aplicar`; `motorDe` troca o motor daqui pelo cliente do leitor separado
  const motor = motorDe({ dados: A, salvar: salvarEstado, apps, log, agora, contarCompativeis: (produtos) => itensCompativeisDe(produtos),
    fotos: fotos || criarFotosEncarte({ lerImagem, agora, log }), // sem fila injetada, vale só enquanto o processo vive
    lista: () => itens().map(prontoParaProcurar), folhas: () => (folhas ? folhas.temos() : null), entregar: aplicar, depoisDasFotos: (r) => avisarAchados(r.achados) });

  function itensCompativeisDe(produtos = []) {
    if (!produtos.length) return 0;
    const vistos = new Set();
    for (const item of itens()) {
      if (produtos.some((p) => p && p.produto && !incompativelCom(item, p.produto))) vistos.add(chaveProduto(item.nome));
    }
    return vistos.size;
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

  // ---------- o que a leitura trouxe ----------
  /** Do leitor separado o evento traz a hora da leitura (`em`), que pode ser bem antes de agora. */
  const quandoLido = (ev) => (ev.em ? [{ quando: ev.em }] : []);
  /** Recebe um evento do motor (o formato está em leitor-motor.js) e devolve o que foi decidido. Não espera nada de fora. */
  function aplicar(ev) {
    if (ev.tipo === 'mercado') {
      if (ev.r.produtos.length) ofertas.registrarDoApp(ev.loja, ev.r.produtos, ...quandoLido(ev));
      return { ...ev.r, achados: avaliar(ev.r.produtos) };
    }
    if (ev.tipo === 'fotos') {
      if (ev.produtos.length) ofertas.registrarDoApp(ev.loja, ev.produtos, ...quandoLido(ev));
      return { achados: avaliar(ev.produtos) };
    }
    if (ev.tipo === 'item') return decidirItem(ev);
    if (ev.tipo === 'lote') return fecharLote(ev);
    if (ev.tipo === 'folha' || ev.tipo === 'folhaFim') return folhas ? folhas.receber(ev) : null;
    return null;
  }
  /** O item como o motor precisa: o termo da busca e, junto, a ficha completa para decidir quando a resposta chegar. */
  function prontoParaProcurar(item) {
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
    return { chave: chaveProduto(item.nome), nome: item.nome, termo, termoChave: chaveProduto(termo), item };
  }
  function decidirItem({ item, itemChave, respostas, novas, registrar, em }) {
    const lojas = LOJAS.filter((l) => respostas.some((r) => r.loja === l));
    const novos = respostas.slice(0, novas).flatMap((r) => r.produtos);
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
    resultado.achados = avaliar(novos);
    guardarOfertasDoItem({ item, itemChave, respostas, novas, em }, opcoesMelhor);
    if (registrar && lojas.length === LOJAS.length) {
      precos()?.registrar?.(item, resultado, ...(em ? [em] : []));
      try { aoLerItem(item, resultado); } catch (e) { log('! apps: ' + e.message); }
    }
    return resultado;
  }
  /**
   * As ofertas da lista nas lojas online saem da busca de cada item: em cada loja que respondeu, o melhor anúncio compatível com
   * o item (a mesma regra da escolha do preço) que tem desconto de verdade (`de` maior que `preco`). Loja que respondeu sem
   * oferta do item tira a antiga; loja que falhou deixa a anterior valer por até 36 horas. Só entra item que está na lista.
   * A.promocoes[loja] = { em (última resposta), tentou, itens: [{ item, produto, preco, de, frete, condicao, em }] }.
   * Não mexe em aviso, histórico nem preço bom: isso continua sendo decidido pelo anúncio, como sempre.
   */
  function guardarOfertasDoItem({ item, itemChave, respostas, novas, em }, opcoesMelhor) {
    const t = em || agora(), chave = itemChave || chaveProduto(item.nome);
    const naLista = new Set(itens().map((i) => chaveProduto(i.nome)));
    if (!naLista.has(chave)) return;
    for (const r of respostas.slice(0, novas)) {
      const x = (A.promocoes[r.loja] = A.promocoes[r.loja] || { em: 0, tentou: 0, itens: [] });
      const respondeu = !r.codigo || r.codigo === 'semProduto';
      x.tentou = t;
      x.itens = (x.itens || []).filter((o) => t - o.em < VALE_OFERTA && naLista.has(chaveProduto(o.item)) && !(respondeu && chaveProduto(o.item) === chave));
      if (!respondeu) continue;
      x.em = t;
      const comDesconto = r.produtos.filter((p) => Number.isFinite(p.de) && p.de > p.preco).map((p) => ({ loja: r.loja, ...p }));
      const p = comDesconto.length ? melhorPara(item, comDesconto, opcoesMelhor) : null;
      if (p) x.itens.push({ item: item.nome, produto: p.produto, preco: p.preco, de: p.de, frete: p.frete ?? null, condicao: p.condicao || null, em: t });
    }
  }
  /** Fim de um pedido de leitura: o texto do ciclo e um aviso só com os preços bons. Devolve a promessa do texto. */
  function fecharLote({ alvo, tipoLote, mercados, lojas, promocoes, volta, rs, em = agora() }) {
    if (promocoes && !mercados && !lojas) return Promise.resolve(null); // fim de uma leitura de página de promoção que ainda estava registrada: não existe mais
    let produtos = 0, precosAchados = 0, procurados = 0;
    const falhas = new Set();
    for (const r of rs) {
      if (!r) continue;
      if (r.produtos) { produtos += r.produtos.length; if (r.motivo && r.codigo !== 'semProduto') falhas.add(r.motivo); }
      if ('melhor' in r) { procurados++; if (r.melhor) precosAchados++; for (const f of r.falharam) falhas.add(f); }
    }
    const partes = [];
    if (mercados) partes.push(`${produtos} ${produtos === 1 ? 'oferta lida' : 'ofertas lidas'}`);
    if (lojas && procurados) partes.push(`${precosAchados} de ${procurados} ${procurados === 1 ? 'produto com preço' : 'produtos com preço'}`);
    if (volta) ({ procurados, comPreco: precosAchados } = volta); // a volta inteira, não só o que faltava
    let texto = `Ciclo concluído às ${horaSp.legivel(em).slice(-5)}: ${partes.join(' e ') || 'nada para procurar'}.`;
    if (falhas.size) texto += ' ' + [...falhas].join('. ') + '.';
    // procurados/comPreco: a contagem estruturada do ciclo (contagem-casa.js); `texto` continua igual para o WhatsApp e os avisos.
    A.ultima = { em, alvo: alvo === 'continua' ? 'lojas' : alvo, tipo: tipoLote, texto, procurados: lojas ? procurados : null, comPreco: lojas ? precosAchados : null };
    salvarEstado();
    return avisarAchados(rs.flatMap((r) => r?.achados || [])).then(() => texto);
  }

  /** registrar: false quando quem pediu (preços do estoque) já guarda o resultado; assim ele não entra duas vezes. */
  function buscarItem(item, { dono = true, registrar = true } = {}) {
    return motor.pedirItem(prontoParaProcurar(item), { dono, registrar }).promessa;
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
    const jobs = termos.map((t) => motor.pedirItem(prontoParaProcurar({ nome: String(t).trim() }), { lojas: quais.length ? quais : LOJAS, lote }));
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
    if (atualiza) return motor.atualizar(atualiza[1] === 'precos' ? 'tudo' : atualiza[1]).mensagem;
    if (/^pesquis[ae] a lista (?:do mercado|de compras)$/.test(normal)) {
      const nomes = listar().filter((i) => ['acabou', 'acabando', 'pouco'].includes(i.estado)).map((i) => i.nome);
      return nomes.length ? procurar(nomes) : 'Não há itens para repor na lista.';
    }
    const termo = pedidoDePreco(original, { conhecidos: itens().map((i) => i.nome) });
    return termo ? procurar([termo]) : null;
  }

  // já houve leitor separado e agora é a Ponte que lê: ao religar a chave, ele copia de novo o que ela leu nesse tempo
  if (motorDe === criarMotor) motor.tique = ((tique) => () => { if (A.leitor) A.leitor.desligadoEm = agora(); return tique(); })(motor.tique);
  const { atualizar, lerFotosPendentes, retomarInterrompidas, problemas, conexoes, configurar, horarios, ocioso } = motor;
  const tique = () => { folhas?.tique(); return motor.tique(); };
  /**
   * O painel do motor mais as ofertas da lista nas lojas online: { em (última busca que uma loja respondeu), lojas: { [loja]: em },
   * itens: as ofertas ainda válidas de itens que continuam na lista, da maior para a menor queda de preço }.
   */
  function painel() {
    const p = motor.painel(), t = agora(), naLista = new Set(itens().map((i) => chaveProduto(i.nome)));
    const queda = (o) => 1 - o.preco / o.de;
    const lojas = {}, ofertas = [];
    for (const loja of LOJAS) {
      const x = A.promocoes[loja] || {};
      lojas[loja] = x.em || 0;
      for (const o of x.itens || []) if (t - o.em < VALE_OFERTA && naLista.has(chaveProduto(o.item))) ofertas.push({ ...o, loja });
    }
    ofertas.sort((a, b) => queda(b) - queda(a) || (a.preco - b.preco));
    if (p) p.folha = folhas ? folhas.painel(p.folha) : null;
    if (p) p.ofertasLojas = { em: Math.max(0, ...Object.values(lojas)), lojas, itens: ofertas };
    return p;
  }
  return { atualizar, lerFotosPendentes, procurar, buscarItem, comando, tique, retomarInterrompidas, painel, problemas, conexoes, configurar, horarios, itens, avaliar, avisarAchados, ocioso };
}

module.exports = { criarAppsCasa, pedidoDePreco, pesquisaDeProduto, pareceProduto, casaProduto, melhorPara, lerHorarios, linhaDoMelhor, PADRAO, marcaConfere, tamanhoServe, capacidadeDe, dadosDoItem, medidaDoItemCadastro, motivoIncompativel, motivoEstruturado, fichaCanonica };
