'use strict';
// Contrato único de compatibilidade (f01 etapa 4 / UX53): um anúncio serve ao item, serve só em parte ou não serve?
// Identidade (tipo-produto), marca, variante, medida e embalagem são decididas AQUI e só aqui; apps-casa, ofertas,
// precos-estoque, compras e o painel usam esta função. Ranking, frete e preço ficam fora (etapa 5).
const { outroTipo, ingredienteNoTitulo } = require('./tipo-produto');
const M = require('./medida-preco');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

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
    if (outroTipo(alt, titulo)) continue;
    // tamanho: o critério único (tamanhoServe) decide depois da identidade
    if (ignorarTamanho || tamanhoServe({ ...d, nome: alt }, titulo)) return true;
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
/** Critério ÚNICO de tamanho. "Serve" (compatível para preço e lista): dentro de 15% na mesma base. "Exato" (mesma embalagem, pode
 *  comparar preço do pacote): a mesma medida (arredondamento) — 1,033 kg serve para 1 kg, mas é mesma_base, não exato. */
const TOLERANCIA = 0.15;
const tamanhoDentro = (q, r) => Number(q) >= Number(r) * (1 - TOLERANCIA) && Number(q) <= Number(r) * (1 + TOLERANCIA);
function tamanhoServe(item, titulo) {
  const d = dadosDoItem(item);
  const a = medidaDoItemCadastro(item);
  if (a.base) {
    const b = M.lerMedida(titulo);
    // Título que só diz "kit N" sem medida: fica como kit a conferir (aviso explícito), nunca como medida exata.
    if (!b.base && b.kit) return true;
    if (b.base !== a.base) return false;
    const q = porEmbalagem(b), r = porEmbalagem(a);
    if (!tamanhoDentro(q, r)) return false;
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
/** Embalagem preenchida (embalagem-item.js) entra no item como pacote do cadastro; "a confirmar" não inventa nada. */
function comEmbalagem(item, embalagem) {
  if (!embalagem || embalagem.estado !== 'preenchida' || !item || typeof item !== 'object') return item;
  if (Number(item.qtdPacote) > 0 && item.unPacote) return item;
  if (embalagem.fonte === 'cadastro' || embalagem.fonte === 'nome') return item;
  return { ...item, qtdPacote: embalagem.qtd, unPacote: embalagem.un };
}
/** Motivo estruturado: separa conflito de cadastro, marca, identidade, variante e medida. */
function motivoEstruturado(item, titulo, { embalagem = null } = {}) {
  item = comEmbalagem(item, embalagem);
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
    if (embalagem && embalagem.estado === 'a_confirmar' && capacidadeDe(dAlt.nome) == null) {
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
function motivoIncompativel(item, titulo, opcoes) {
  return motivoEstruturado(item, titulo, opcoes)?.texto || null;
}

const ESTADOS = ['exato', 'mesma_base', 'confirmar_medida', 'kit', 'incompativel'];
const CONFIRMAR = ['variante_indefinida', 'medida_cadastro_indefinida', 'medida_anuncio_ausente', 'medida_base_diferente'];
/**
 * O contrato único. Devolve { estado, tipo, motivo, base?, unidade? }:
 *  exato            mesmo produto e mesma embalagem (dentro de 15%, mesma base, mesmo kit);
 *  mesma_base       mesmo produto, mesma base de medida (g, ml), embalagem distinta: compara por kg/litro, nunca é exata;
 *  confirmar_medida identidade ok, mas falta medida/embalagem (item, anúncio) ou a variante está indefinida;
 *  kit              o anúncio é kit/pacote múltiplo que o item não pediu: a conferir;
 *  incompativel     outro produto, marca, variante, conflito de cadastro, ou medida que não serve.
 * reprovado: o item NÃO serve pelo critério estrito (motivoEstruturado); false com confirmar_medida = serve sem medida a comparar.
 * Os estados de leitura (anterior, legado, sem resultado, falha) são aplicados por classificarCotacao em cima deste.
 * embalagem: resultado de embalagemDoItem, passado explicitamente (nunca guardado no item).
 */
function calcularCompatibilidade(item, titulo, { embalagem = null } = {}) {
  const e = motivoEstruturado(item, titulo, { embalagem });
  const alvo = comEmbalagem(item, embalagem), reprovado = !!e;
  const a = medidaDoItemCadastro(typeof alvo === 'object' && alvo ? alvo : { nome: String(alvo || '') }), b = M.lerMedida(titulo);
  // Decisão do dono (21/12/2026, "Perguntar antes"): item sem tamanho × anúncio em peso/volume não é confirmado: a confirmar.
  if (!e && embalagem && embalagem.estado === 'a_confirmar' && !(b.kit) && (b.base) && capacidadeDe(dadosDoItem(item).nome) == null && !a.base) {
    return { estado: 'confirmar_medida', tipo: 'medida_cadastro_indefinida', motivo: 'Tamanho desejado não definido no cadastro', reprovado: false };
  }
  if (e) {
    const t = e.tipo, motivo = e.texto;
    if (CONFIRMAR.includes(t)) return { estado: 'confirmar_medida', tipo: t, motivo, reprovado };
    if (t === 'kit_diferente') return { estado: 'kit', tipo: t, motivo, reprovado };
    if (['medida_diferente', 'medida_ou_kit'].includes(t) && a.base && b.base && a.base === b.base) {
      return { estado: 'mesma_base', tipo: t, motivo, reprovado, base: a.base, unidade: M.precoPorMedida(1, b)?.rotulo || a.base };
    }
    return { estado: 'incompativel', tipo: t, motivo, reprovado };
  }
  if (a.base && b.base) {
    if (a.base !== b.base) return { estado: 'confirmar_medida', tipo: 'medida_base_diferente', motivo: 'bases de medida diferentes' };
    const qa = porEmbalagem(a), qb = porEmbalagem(b);
    const igual = Math.abs(qa - qb) < 0.001 && (Number(a.pacote) || 1) === (Number(b.pacote) || 1) && !!a.kit === !!b.kit;
    return igual ? { estado: 'exato', base: a.base } : { estado: 'mesma_base', base: a.base, unidade: a.base === 'g' ? 'kg' : 'litro' };
  }
  if ((a.base && !b.base) || (!a.base && b.base)) {
    return { estado: 'confirmar_medida', tipo: !a.base ? 'medida_cadastro_indefinida' : 'medida_anuncio_ausente', motivo: !a.base && b.base ? 'Tamanho desejado não definido no cadastro' : 'Medida do anúncio não informada' };
  }
  if ((a.pacote > 1 || b.pacote > 1) && Number(a.pacote) !== Number(b.pacote)) {
    return { estado: 'confirmar_medida', tipo: 'pacote_diferente', motivo: !(a.pacote > 1) && b.pacote > 1 ? 'Tamanho desejado não definido no cadastro' : (a.pacote > 1 && !(b.pacote > 1) ? 'Medida do anúncio não informada' : 'quantidade de embalagens diferente') };
  }
  if (a.pacote > 1 && a.pacote === b.pacote && !!a.kit === !!b.kit) return { estado: 'exato', base: 'un' };
  return { estado: 'confirmar_medida', tipo: 'medida_nao_informada', motivo: 'medida não informada nos dois lados' };
}
/**
 * Função pura de (item, título, embalagem): o painel e o WhatsApp a chamam item × oferta (1162 ofertas) a cada
 * atualização, e cada chamada relê medidas e tipos por regex (~2 s de laço de eventos parado por montagem).
 * Resultado guardado por entrada idêntica; devolve cópia para ninguém alterar o que ficou guardado.
 */
const CACHE_COMPAT = new Map();
const CACHE_COMPAT_MAX = 30000;
function compatibilidade(item, titulo, opcoes = {}) {
  let chave;
  try { chave = JSON.stringify([item, titulo, opcoes.embalagem ?? null]); } catch { return calcularCompatibilidade(item, titulo, opcoes); }
  let r = CACHE_COMPAT.get(chave);
  if (!r) {
    r = calcularCompatibilidade(item, titulo, opcoes);
    if (CACHE_COMPAT.size >= CACHE_COMPAT_MAX) CACHE_COMPAT.delete(CACHE_COMPAT.keys().next().value);
    CACHE_COMPAT.set(chave, r);
  }
  return { ...r };
}
/** Vocabulário da oferta local para o estado do contrato. */
const grauDeOferta = (c) => ({ exato: 'mesma_embalagem', mesma_base: 'mesma_base', confirmar_medida: 'conferir', kit: 'conferir', incompativel: 'incompativel' })[c.estado];

module.exports = { compatibilidade, calcularCompatibilidade, grauDeOferta, ESTADOS, comEmbalagem, tamanhoDentro, TOLERANCIA, semMedida, palavrasProduto, semAcento, dadosDoItem, marcaConfere, capacidadeDe, produtoCombina, casaProduto, porEmbalagem, medidaDoItemCadastro, tamanhoServe, motivoEstruturado, motivoIncompativel };
