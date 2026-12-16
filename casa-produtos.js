'use strict';
const { chaveProduto } = require('./util');
const PALAVRAS = new Map(Object.entries({
  tempero: 'Tempero', alho: 'alho', cebole: 'cebola', cebola: 'cebola', salca: 'salsa', salsa: 'salsa',
  lenco: 'Lenço', lencos: 'Lenços', umedecido: 'umedecido', umedecidos: 'umedecidos',
  heinz: 'Heinz', e: 'e', com: 'com', de: 'de', para: 'para', sem: 'sem',
}));
function sugerirNome(nome) {
  const original = String(nome || '').trim();
  const palavras = original.split(/\s*,\s*|\s+/).filter(Boolean);
  const chaves = palavras.map(chaveProduto);
  if (!chaves.length || chaves.some((p) => !PALAVRAS.has(p))) return null;
  let novo = palavras.map((p, i) => {
    const correto = PALAVRAS.get(chaves[i]);
    return i === 0 || chaves[i] === 'heinz' ? correto : correto.toLowerCase();
  }).join(' ');
  novo = novo.replace(/^Tempero alho cebola e salsa$/, 'Tempero alho, cebola e salsa')
    .replace(/^Lenço umedecidos$/, 'Lenços umedecidos');
  return novo !== original ? novo : null;
}
const LOJA_PADRAO = 'luciane jumes coelho cia ltda';
function chaveLoja(nome) {
  return chaveProduto(nome).replace(/\be\b/g, '').replace(/\s+/g, ' ').trim();
}
function apelidoLoja(estado, nome) {
  const k = chaveLoja(nome);
  return estado.apelidosLojas?.[k] || (k === LOJA_PADRAO ? 'Mercado perto de casa' : String(nome || ''));
}
/** Troca a razão social pelo apelido dentro de um texto já pronto ("nota Luciane ..." vira "nota Mercado perto de casa"). */
function comApelido(estado, texto, loja) {
  const t = String(texto || ''), l = String(loja || '').trim();
  if (!l) return t;
  const apelido = apelidoLoja(estado, l);
  return apelido && apelido !== l ? t.split(l).join(apelido) : t;
}
function definirApelido(estado, nome, apelido) {
  const k = chaveLoja(nome), valor = String(apelido || '').replace(/[\u0000-\u001f*]/g, ' ').trim().slice(0, 60);
  if (!k || !valor || ['__proto__', 'constructor', 'prototype'].includes(k)) return false;
  estado.apelidosLojas = { ...estado.apelidosLojas, [k]: valor };
  return true;
}
function pareceMesmo(a, b) {
  const simplificar = (s) => chaveProduto(s).replace(/^massa tapioca\b/, 'tapioca')
    .replace(/\bfolha simples\b/g, '').replace(/\b60 metros\b/g, '')
    .replace(/\b4un\b/g, '4 rolos').replace(/\s+/g, ' ').trim();
  return chaveProduto(a) !== chaveProduto(b) && simplificar(a) === simplificar(b);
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
  const pedido = String(texto || '').match(/^(acabou|usei|comprar|adicionar)\s+(.+)$/i);
  if (!pedido || recusados.includes(pedido[2])) return null;
  const sugestao = sugerirNome(pedido[2]);
  if (!sugestao) return null;
  estado.correcaoNomesPendentes = pendencias;
  pendencias[chave] = { nome: pedido[2], original: texto, corrigido: pedido[1] + ' ' + sugestao, em: agora };
  return { pergunta: 'Você quis dizer “' + sugestao + '”? Responda sim ou não.' };
}
module.exports = { confirmarNome, pareceMesmo, sugerirNome, apelidoLoja, comApelido, definirApelido };
