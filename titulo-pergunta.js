'use strict';
/**
 * Texto da enquete de decisão ("Sim / Não / Dizer outra coisa…"). O texto longo da pergunta era cortado no meio e a
 * pergunta de verdade (que vem no fim) sumia. Aqui: o começo curto + a frase com "?"; se o texto não pergunta nada,
 * acrescenta "O que você quer que eu faça?" para a enquete nunca ficar sem pergunta.
 */
const FRASE_PADRAO = 'O que você quer que eu faça?';

function limparPergunta(texto) {
  return String(texto || '').replace(/[*_]/g, '').replace(/\s*\((?:responda|veja|mande|diga|toque)[^)]*\)\s*$/i, '').replace(/\s+/g, ' ').trim();
}

/** Corpo da pergunta com no máximo `max` caracteres, sempre terminando com uma pergunta. */
function corpoDaPergunta(texto, max = 190) {
  const t = limparPergunta(texto);
  const temPergunta = t.includes('?');
  if (t.length <= max && temPergunta) return t;
  if (t.length + 1 + FRASE_PADRAO.length <= max && !temPergunta) return `${t} ${FRASE_PADRAO}`;
  const frases = t.split(/(?<=[.!?])\s+/);
  let ask = '';
  for (let i = frases.length - 1; i >= 0; i--) if (frases[i].includes('?')) { ask = frases[i]; break; }
  if (!ask) ask = FRASE_PADRAO;
  if (ask.length > Math.floor(max * 0.6)) ask = '…' + ask.slice(ask.length - Math.floor(max * 0.6)).trimStart();
  const termina = t.endsWith(ask);
  const resto = termina ? t.slice(0, t.length - ask.length).trimEnd() : t;
  const sobra = max - ask.length - 1;
  const inicio = resto.length > sobra ? resto.slice(0, Math.max(20, sobra - 1)).trimEnd() + "…" : resto;
  return `${inicio} ${ask}`.trim();
}

module.exports = { corpoDaPergunta, limparPergunta, FRASE_PADRAO };
