'use strict';
// Um anúncio só vale para o item da lista se for o MESMO tipo de produto. Acessório, utensílio, item
// de pet, suplemento, sabão de máquina no lugar do de pia ou tamanho muito diferente do pedido viram
// "não achei" em vez de um produto errado. A palavra que o próprio pedido usa nunca é excluída
// ("ração", "suporte", "pet" pedidos de propósito continuam valendo).
const sem = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const GRUPOS = [
  // Alimento mencionado como ingrediente de cosmético não é o alimento procurado.
  ['cosmetico', /\b(?:creme de tratamento|creme de pentear|mascara capilar|capilar|shampoo|xampu|condicionador|hidratante|tratamento para cabelos|cabelos?|cosmeticos?)\b/],
  // Brinquedo/decoração/chocolate/plástico de enfeite não é alimento (Ovo de plástico, ovo de Páscoa).
  ['brinquedo', /\b(?:brinquedos?|decorativ\w*|enfeites?|pascoa|ovinhos?|chocolates?|ovos? de (?:plastico|pascoa|chocolate)|de plastico|ovos? (?:de |em )?(?:plastic\w*|borracha|madeira|silicone|isopor|feltro|pelucia)|ovos? kinder)\b/],
  // Derivado industrializado que só cita o alimento no sabor ("Salgadinho sabor feijão", "Bolacha de arroz").
  ['derivado', /\b(?:salgadinhos?|snacks?|biscoitos?|bolachas?|bombons?|trufas?|sorvetes?|picoles?|pirulitos?|chicletes?|wafers?)\b/],
  ['acessorio', /\b(?:suporte\w*|porta[- ]\w+|organizador\w*|forma\w* (?:de|para)|pote\w* (?:de|para)|recipiente\w*|bandeja\w* (?:de|para)|cesto\w*|prateleira\w*|dispens[ae]r\w*|cuscuzeira|chaleira|panela\w*|triturador\w*|amassador\w*|espremedor\w*|descascador\w*|processador\w*|moedor\w*|ralador\w*|cortador\w*|prensa\w*|saleiro\w*|abridor\w*|escorredor\w*|fatiador\w*|batedor\w*|capa\w* (?:de|para)|cozedor\w*|aquecedor\w*|fritadeira\w*|air[- ]?fryer|cafeteira\w*|filtros?|coador\w*|caneca\w*|xicara\w*|liquidificador\w*|batedeira\w*|micro[- ]ondas|forno\w*|churrasqueira\w*|geladeira\w*|freezer\w*)\b/],
  ['pet', /\b(?:petisco\w*|pets?|cachorr\w*|caes|cao|canin\w*|gat[oa]s?|felin\w*|racao|ra[cç][aã]o|filhote\w*)\b/],
  ['suplemento', /\b(?:detox|suplemento\w*|whey|colageno|termogenic\w*|emagrec\w*|capsulas?|polivitaminic\w*|creatina|suco verde|doses?)\b/],
  ['processado', /\b(?:cozid[oa]s?|desfiad[oa]s?|assad[oa]s?|frit[oa]s?|defumad[oa]s?|refogad[oa]s?|em conserva)\b/],
];
const MAQUINA = /\b(?:para maquina|de maquina|maquina de lavar loucas|em po para maquina|pastilha\w*|tablete\w*)\b/;

/** Variante explícita do mesmo produto (café solúvel x torrado/moído/grão/cápsula; arroz integral x branco x parboilizado). */
const FAMILIAS = [
  // intrusos: formato de doce/confeito que só carrega a palavra café (tablete, barra, bombom); marca não conta.
  { nome: 'cafe', base: /\b(?:cafe|nescafe|dolca)\b/, intrusos: /\b(?:tablete\w*|barras? de|bombo(?:m|ns)|trufas?|balas?|drops|pastilhas?)\b/, variantes: [
    ['solúvel', /\b(?:soluvel|instantaneo|n escafe|nescafe|dolca|tradicional? ?soluvel)\b/],
    ['torrado', /\btorrad[oa]s?\b/], ['moído', /\bmo[ií]d[oa]s?\b/],
    ['grão', /\b(?:graos?|em graos?)\b/], ['cápsula', /\b(?:capsulas?|em capsulas?)\b/],
    ['refil', /\brefil\b/], ['descafeinado', /\bdescafeinad[oa]\b/],
    ['mistura', /\b(?:cappuccino|capuccino|mocaccino|latte|3 em 1|com leite)\b/],
  ] },
  { nome: 'arroz', base: /\barroz\b/, variantes: [
    ['integral', /\bintegral\b/], ['parboilizado', /\bparboilizad[oa]\b/], ['branco', /\bbranco\b/],
    ['arbóreo', /\barboreo\b/], ['japonês', /\b(?:japones|sushi)\b/], ['carnaroli', /\bcarnaroli\b/],
    ['agulhinha', /\bagulhinha\b/], ['basmati', /\bbasmati\b/], ['jasmim', /\bjasmim\b/], ['vermelho', /\bvermelho\b/],
    ['preto', /\bpreto\b/], ['selvagem', /\bselvagem\b/], ['cateto', /\bcateto\b/],
  ] },
  { nome: 'papel higienico', base: /\bpapel higienico\b/, variantes: [
    ['folha simples', /\bfolha (?:simples|unica)\b/], ['folha dupla', /\bfolha dupla\b/],
  ] },
  { nome: 'sabao', base: /\bsabao\b/, variantes: [
    ['para máquina', /\b(?:maquina|lava[- ]?loucas em po|pastilha|tablete)\b/],
    ['para pia', /\b(?:pia|manual|lava[- ]?loucas liquido)\b/],
    ['em pó', /\bem po\b/], ['líquido', /\bliquid[oa]\b/], ['pastilha', /\b(?:pastilha|tablete)\b/],
  ] },
];
function variantesDe(texto) {
  const t = sem(texto), out = [];
  for (const fam of FAMILIAS) {
    if (!fam.base.test(t)) continue;
    const tags = fam.variantes.filter(([, re]) => re.test(t)).map(([nome]) => nome);
    out.push({ familia: fam.nome, tags });
  }
  return out;
}

/** Medida do texto em unidade base (g ou ml): "4l" → 4000 ml, "1kg" → 1000 g, "400g" → 400 g. */
function medida(t) {
  const m = sem(t).match(/(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gramas?|l|lt|litros?|ml)\b/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.')), u = m[2];
  if (!(n > 0)) return null;
  if (/^kg$/.test(u)) return { tipo: 'massa', v: n * 1000 };
  if (/^(?:g|gr|gramas?)$/.test(u)) return { tipo: 'massa', v: n };
  if (/^(?:l|lt|litros?)$/.test(u)) return { tipo: 'volume', v: n * 1000 };
  return { tipo: 'volume', v: n };
}

/** Quantidade de embalagens/rolos/unidades escrita no título: "papel 4 rolos", "kit 24", "pacote 8". */
function contagem(t) {
  const m = String(t || '').match(/\b(?:(\d{1,4})\s*(?:rolos?|unidades?|un|pct|pacotes?|sach[eê]s?|fitas?|fraldas?)|pacotes?\s+(\d{1,4})|kit\s+(\d{1,4}))\b/i);
  return m ? Number(m[1] || m[2] || m[3]) : null;
}

const CONECTORES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'ou', 'com', 'sem', 'para', 'por', 'em', 'no', 'na', 'nos', 'nas', 'um', 'uma', 'uns', 'umas', 'ao', 'aos', 'a', 'o', 'os', 'as', 'tipo', 'marca', 'sabor']);
const MEDIDA_TXT = /\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litros?|un|unidades?|rolos?|metros?|m)\b/gi;
const plano = (s) => sem(String(s || '').replace(MEDIDA_TXT, ' ')).replace(/[^a-z0-9/]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Primeira palavra que diz o que o item é ("Ovos 12 un" → "ovo"), sem medida nem conectores. */
function nucleoDoItem(item) {
  const w = plano(item).split(' ').find((x) => x && !/^\d/.test(x) && !CONECTORES.has(x));
  return w ? (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w) : null;
}
/** O alimento do item aparece só como ingrediente/sabor/acessório no anúncio ("Macarrão com ovos" não é "Ovo";
 *  "Salgadinho sabor feijão" não é "Feijão")? Título que COMEÇA pela palavra é o próprio produto. */
function ingredienteNoTitulo(palavra, titulo) {
  const esc = String(palavra).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const t = plano(titulo);
  return new RegExp('(?:^|\\s)(?:com|de|da|do|das|dos|sabor|tipo|para|em|c/)\\s+' + esc + 's?\\b').test(t) && !new RegExp('^' + esc + 's?\\b').test(t);
}

/** Motivo para descartar o anúncio para este item, ou null se ele serve. */
function outroTipo(item, titulo) {
  const a = sem(item), b = sem(titulo);
  if (!b) return null;
  for (const [nome, re] of GRUPOS) if (re.test(b) && !re.test(a)) return nome;
  if (/\bliquid/.test(a) && !/\bem po\b/.test(a) && /\bem po\b/.test(b)) return 'pó no lugar de líquido';
  if (/\blava[- ]?loucas?\b/.test(a) && !MAQUINA.test(a) && MAQUINA.test(b)) return 'lava-louças de máquina';
  const ma = medida(a), mb = medida(b);
  if (ma && mb && ma.tipo !== mb.tipo && /\bliquid|\bem po\b/.test(a)) return 'tamanho muito diferente';
  if (ma && mb && ma.tipo === mb.tipo && (mb.v > ma.v * 3 || mb.v * 3 < ma.v)) return 'tamanho muito diferente';
  // Pacote, kit ou rolos: 96 rolos não vale como o pacote de 4 rolos pedido.
  const ca = contagem(a), cb = contagem(b);
  if (ca && cb && (cb > ca * 3 || cb * 3 < ca)) return 'tamanho muito diferente';
  if (/\bcozid/.test(a) && !/\bcozid/.test(b) && /\bcru/.test(b)) return 'processado';
  // Item já processado (desfiado, assado...) não é o produto cru/fresco.
  if (GRUPOS.find(([n]) => n === 'processado')[1].test(a) && /\b(?:cru|crua|in natura|fresc[oa])\b/.test(b)) return 'processado';
  // Ingrediente ou sabor no anúncio ("sabor feijão", "de arroz") não é o produto procurado.
  const nucleo = nucleoDoItem(a);
  if (nucleo && ingredienteNoTitulo(nucleo, b)) return 'ingrediente';
  // Café: solúvel/instantâneo não é torrado/moído/grão/cápsula; cadastro genérico não autoriza equivalência.
  const va = variantesDe(item), vb = variantesDe(titulo);
  for (const fa of va) {
    const fb = vb.find((x) => x.familia === fa.familia);
    if (!fb) continue;
    const def = FAMILIAS.find((f) => f.nome === fa.familia);
    if (def.intrusos && def.intrusos.test(b) && !def.intrusos.test(a)) return 'doce ou formato diferente';
    // No café genérico, torrado/moído é o padrão aceito; solúvel/cápsula/refil/descafeinado é outra variante.
    if (!fa.tags.length && fb.tags.length) {
      const estrito = fa.familia === 'cafe' ? ['solúvel', 'cápsula', 'refil', 'descafeinado', 'mistura'] : fb.tags;
      if (fb.tags.some((t) => estrito.includes(t))) return 'variante indefinida';
    }
    if (fa.tags.length && fb.tags.length && !fb.tags.some((t) => fa.tags.includes(t))) return 'variante diferente';
    // Refil não é lata/pote. Ausência do termo no título não prova outra embalagem (e não pode apagar histórico na migração).
    if (fa.familia === 'cafe' && fa.tags.includes('refil') && !fb.tags.includes('refil') && /\b(?:latas?|potes?|vidros?)\b/.test(b)) return 'variante diferente';
  }
  // Sabão: uso (pia x máquina) e forma (líquido x pó x pastilha) precisam bater quando o cadastro pede.
  if (/\bsabao\b/.test(a) && /\blava[- ]?loucas?\b/.test(a)) {
    if (/\bem po\b/.test(a) && /\bliquid/.test(b)) return 'líquido no lugar de pó';
    if (/\bliquid/.test(a) && /\bem po\b/.test(b)) return 'pó no lugar de líquido';
  }
  return null;
}

module.exports = { outroTipo, medida, contagem, variantesDe, nucleoDoItem, ingredienteNoTitulo };
