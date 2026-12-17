'use strict';
const { chaveProduto } = require('./util');
// A8: corretor de nome de produto, sem IA. Dicionário curto de mercado (comida, limpeza, higiene,
// pet e marcas) com a grafia certa; erros comuns de digitação vão em ERROS. Palavra fora do
// dicionário: não sugere nada. Medidas ("500g", "4un", "1") passam como estão.
const GRAFIA = [
  // comida
  'arroz', 'feijão', 'café', 'açúcar', 'sal', 'óleo', 'azeite', 'vinagre', 'macarrão', 'massa', 'farinha', 'trigo', 'milho',
  'fubá', 'aveia', 'granola', 'tapioca', 'leite', 'pó', 'condensado', 'creme', 'manteiga', 'margarina', 'queijo', 'presunto',
  'iogurte', 'ovos', 'pão', 'biscoito', 'bolacha', 'chá', 'achocolatado', 'suco', 'refrigerante', 'água', 'mineral',
  'tempero', 'alho', 'cebola', 'salsa', 'cebolinha', 'orégano', 'pimenta', 'colorau', 'maionese', 'ketchup', 'mostarda',
  'molho', 'tomate', 'extrato', 'frango', 'carne', 'moída', 'peito', 'filé', 'linguiça', 'salsicha', 'batata', 'cenoura',
  'banana', 'limão', 'laranja', 'fermento', 'gelatina', 'chocolate', 'mel', 'integral', 'branco', 'preto', 'carioca',
  'refinado', 'cristal', 'tradicional', 'extraforte', 'desnatado', 'light', 'zero', 'salsinha',
  // limpeza
  'detergente', 'sabão', 'líquido', 'amaciante', 'desinfetante', 'sanitária', 'álcool', 'esponja', 'lã', 'aço',
  'limpador', 'multiuso', 'saco', 'lixo', 'papel', 'toalha', 'guardanapo', 'alumínio', 'filme', 'vassoura', 'pano', 'neutro',
  'lava', 'louças', 'roupas',
  // higiene
  'higiênico', 'folha', 'simples', 'dupla', 'rolos', 'lenço', 'lenços', 'umedecido', 'umedecidos', 'fralda', 'fraldas',
  'shampoo', 'condicionador', 'sabonete', 'dental', 'escova', 'dentes', 'fio', 'desodorante', 'absorvente', 'cotonete',
  'algodão', 'barbear',
  // pet
  'ração', 'gato', 'gatos', 'cachorro', 'cães', 'areia', 'petisco', 'sachê', 'filhote', 'adulto',
  // ligações
  'e', 'de', 'do', 'da', 'com', 'para', 'sem', 'em',
];
const MARCAS = ['Heinz', 'Omo', 'Ypê', 'Nestlé', 'Bombril', 'Assolan', 'Colgate', 'Dove', 'Nescau', 'Pilão', 'Melitta', 'Sadia', 'Seara',
  'Qualy', 'Pampers', 'Huggies', 'Neve', 'Veja', 'Camil', 'Hellmann’s', 'Elefante',
  'Whiskas', 'Pedigree', 'Friskies', 'Kitekat', 'Scott', 'Johnson’s', 'Protex', 'Rexona', 'Oral-B', 'Kisabor'];
const ERROS = { cebole: 'cebola', salca: 'salsa', oregono: 'orégano', detergene: 'detergente', amaciamte: 'amaciante',
  higienco: 'higiênico', umidecido: 'umedecido', umidecidos: 'umedecidos', shampo: 'shampoo', xampu: 'shampoo', sabonte: 'sabonete',
  feijao: 'feijão', macarao: 'macarrão', acucar: 'açúcar' };
const PALAVRAS = new Map([...GRAFIA.map((p) => [chaveProduto(p), { grafia: p }]), ...MARCAS.map((m) => [chaveProduto(m).replace(/\s+/g, ''), { grafia: m, marca: true }]),
  ...Object.entries(ERROS).map(([k, v]) => [k, { grafia: v }])]);
const MEDIDA = /^(?:g|kg|mg|ml|l|lt|un|und|unid|unidades?|m|metros?|cm|rolos?|pct|pacotes?|caixas?|x)$/i;
const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '');

/**
 * Nome corrigido ou null. Corrige acento, erro conhecido, plural de "lenço umedecidos", maiúscula da
 * marca e espaço depois da vírgula. soErros: ignora diferença só de acento ou de maiúscula (usado na
 * conversa, para não perguntar toda vez que alguém digita sem acento).
 */
function sugerirNome(nome, { soErros = false } = {}) {
  const original = String(nome || '').trim();
  const partes = original.split(/(\s*,\s*|\s+)/).filter((p) => p !== '');
  const saida = [];
  let palavras = 0;
  for (const p of partes) {
    if (/^\s*,\s*$/.test(p)) { saida.push(', '); continue; }
    if (/^\s+$/.test(p)) { saida.push(' '); continue; }
    if (/^\d/.test(p) || MEDIDA.test(p)) { saida.push(p); palavras++; continue; }
    const k = chaveProduto(p).replace(/\s+/g, '');
    const certo = PALAVRAS.get(k);
    if (!certo) return null;
    const primeira = palavras === 0;
    saida.push(certo.marca ? certo.grafia : primeira ? certo.grafia[0].toUpperCase() + certo.grafia.slice(1) : certo.grafia);
    palavras++;
  }
  if (!palavras) return null;
  let novo = saida.join('').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim();
  // concordância: "Lenço umedecidos" → "Lenços umedecidos"
  novo = novo.replace(/^Lenço (umedecidos)\b/, 'Lenços $1');
  // a primeira letra do nome como o dono escreveu não é erro, salvo marca
  const mesmaSemPrimeira = (a, b) => a.slice(1) === b.slice(1) && a[0].toLowerCase() === b[0].toLowerCase();
  if (novo === original) return null;
  const primeiraEhMarca = PALAVRAS.get(chaveProduto(partes[0]).replace(/\s+/g, ''))?.marca;
  if (mesmaSemPrimeira(novo, original) && !primeiraEhMarca) return null;
  if (soErros && semAcento(novo).toLowerCase() === semAcento(original).toLowerCase()) return null;
  return novo;
}
/**
 * Texto para comparar sem maiúscula nem acento, com UMA unidade por letra do original ([...texto]):
 * plano[i] corresponde a letras[i], inclusive com emoji (que vira '#', separador). Assim um índice
 * achado em plano corta letras no mesmo lugar.
 */
function letrasComparaveis(texto) {
  const letras = [...String(texto || '')];
  const plano = letras.map((c) => { const n = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return n.length === 1 ? n : '#'; }).join('');
  return { letras, plano };
}
const LOJA_PADRAO = 'luciane jumes coelho cia ltda';
function chaveLoja(nome) {
  return chaveProduto(nome).replace(/\be\b/g, '').replace(/\s+/g, ' ').trim();
}
function apelidoLoja(estado, nome) {
  const k = chaveLoja(nome);
  return estado.apelidosLojas?.[k] || (k === LOJA_PADRAO ? 'Mercado perto de casa' : String(nome || ''));
}
/**
 * Troca a razão social pelo apelido dentro de um texto já pronto ("nota LUCIANE JUMES COELHO CIA.
 * LTDA" vira "nota Mercado perto de casa"). Compara como chaveLoja: sem maiúscula, acento,
 * pontuação nem o "e"/"&" entre palavras; só troca o nome inteiro, nunca pedaço de palavra.
 */
function comApelido(estado, texto, loja) {
  const t = String(texto || ''), l = String(loja || '').trim();
  if (!l) return t;
  const apelido = apelidoLoja(estado, l);
  const palavras = chaveLoja(l).split(' ').filter(Boolean);
  if (!apelido || apelido === l || !palavras.length) return t;
  const escapar = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const entre = '(?:[^a-z0-9]+|e(?=[^a-z0-9]))+';
  // o ponto de abreviação ("Ltda.", "Cia.") faz parte do nome; o ponto final da frase, não
  const ponto = /^(?:ltda|cia|me|sa|eireli|epp)$/.test(palavras.at(-1)) ? '\\.?' : '';
  const re = new RegExp('(?<![a-z0-9])' + palavras.map(escapar).join(entre) + '(?![a-z0-9])' + ponto, 'g');
  // uma letra do texto vira uma letra comparada: as posições valem no texto original
  const { letras, plano } = letrasComparaveis(t);
  let saida = '', ultimo = 0;
  for (const m of plano.matchAll(re)) {
    saida += letras.slice(ultimo, m.index).join('') + apelido;
    ultimo = m.index + m[0].length;
  }
  return ultimo ? saida + letras.slice(ultimo).join('') : t;
}
function definirApelido(estado, nome, apelido) {
  const k = chaveLoja(nome), valor = String(apelido || '').replace(/[\u0000-\u001f*]/g, ' ').trim().slice(0, 60);
  if (!k || !valor || ['__proto__', 'constructor', 'prototype'].includes(k)) return false;
  estado.apelidosLojas = { ...estado.apelidosLojas, [k]: valor };
  return true;
}
function pareceMesmo(a, b) {
  if (chaveProduto(a) === chaveProduto(b)) return false;
  const simplificar = (s) => chaveProduto(s).replace(/^massa tapioca\b/, 'tapioca')
    .replace(/\bfolha simples\b/g, '').replace(/\b60 metros\b/g, '')
    .replace(/\b4un\b/g, '4 rolos').replace(/\s+/g, ' ').trim();
  const s = simplificar(a), t = simplificar(b);
  if (s === t) return true;
  // Só a medida muda: iguais valem; um lado sem medida também vale (a medida do outro só
  // acrescenta informação). Medidas diferentes ("café 500g" × "café 1kg") continuam diferentes.
  const RE_MEDIDA = /\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|un(?:idades?)?)\b/;
  const ms = s.match(RE_MEDIDA), mt = t.match(RE_MEDIDA);
  const sem = (x) => x.replace(RE_MEDIDA, ' ').replace(/\s+/g, ' ').trim();
  const sa = sem(s), sb = sem(t);
  if (sa && sa === sb && (!ms || !mt || ms[0] === mt[0])) return true;
  // As mesmas palavras em outra ordem/ligação: "sabão de lava-louça" × "sabão lava louças"
  // (plural e "de" não separam). A medida continua respeitada como acima.
  const tokens = (x) => require('./util').tokensProduto(x).sort().join(' ');
  const ta = tokens(a), tb = tokens(b);
  return !!ta && ta === tb && (!ms || !mt || ms[0] === mt[0]);
}
function confirmarNome(estado, texto, canal, agora = Date.now()) {
  const recusados = estado.nomesRecusados || [];
  const chave = String(canal || 'dono');
  const pendencias = estado.correcaoNomesPendentes || {};
  const anterior = pendencias[chave];
  const normal = chaveProduto(texto);
  if (anterior && agora - anterior.em < 15 * 60000 && ['sim', 'nao'].includes(normal)) {
    delete pendencias[chave];
    if (normal === 'sim') return { comando: anterior.corrigido };
    estado.nomesRecusados = [...new Set([...recusados, anterior.nome])];
    return { comando: anterior.original };
  }
  const pedido = String(texto || '').match(/^(acabou|usei|comprar|adicionar)\s+(?:(o|a|os|as)\s+)?(.+)$/i);
  if (!pedido) return null;
  pedido.splice(2, 1);
  if (recusados.includes(pedido[2])) return null;
  const sugestao = sugerirNome(pedido[2], { soErros: true });
  if (!sugestao) return null;
  estado.correcaoNomesPendentes = pendencias;
  pendencias[chave] = { nome: pedido[2], original: texto, corrigido: pedido[1] + ' ' + sugestao, em: agora };
  return { pergunta: 'Você quis dizer “' + sugestao + '”? Responda sim ou não.' };
}
module.exports = { GRAFIA, MARCAS, ERROS, letrasComparaveis, confirmarNome, pareceMesmo, sugerirNome, apelidoLoja, comApelido, definirApelido };
