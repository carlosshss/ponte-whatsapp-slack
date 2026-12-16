'use strict';
// R24 (T-0235): mercados locais (Brasil Atacadista, Fort/Clube Mais, Catarinão). Promoção de
// múltiplas unidades (3 por R$ X) nunca vira preço unitário em silêncio; preço de clube é
// separado do preço comum; ofertas de filiais diferentes não se confundem; validade passada
// é identificada; fonte indisponível fica visível e a comparação prossegue com o resto.

const REDES = {
  brasilAtacadista: { nome: 'Brasil Atacadista', filialPadrao: 'Rio do Sul' },
  fort: { nome: 'Fort (Clube Mais)', filialPadrao: 'Rio do Sul' },
  catarinao: { nome: 'Catarinão', filialPadrao: 'Rio do Sul' },
};
const DIA = 86400000;
const centavos = (texto) => {
  const m = String(texto || '').match(/(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})/);
  return m ? Math.round(Number(m[1].replace(/\./g, '')) * 100 + Number(m[2])) : null;
};

/**
 * Normaliza uma oferta lida (encarte, app ou tela). '3 un por R$ 10,00' vira
 * { preco: 1000, qtdMinima: 3, precoUnitario: 333 }; 'R$ 3,33 a unidade' vira preço comum.
 */
function normalizarOferta(linha, { filial = null, quando = Date.now(), clube = false } = {}) {
  const texto = String(linha || '').trim();
  if (!texto) return null;
  const multi = texto.match(/(\d{1,3})\s*(?:un\.?|unidades?|x)\s*(?:por|R\$)\s*R?[$]?\s*(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})/i);
  const precoDireto = centavos(texto);
  const nome = texto.split(/(?:\d+\s*(?:un\.?|unidades?|x)\s*(?:por)?|R\$|\d+,\d{2})/i)[0].replace(/[,;:]+$/, '').trim();
  if (!nome || !(precoDireto > 0)) return null;
  if (multi) {
    const qtdMinima = Number(multi[1]);
    const precoTotal = Math.round(Number(multi[2].replace(/\./g, '')) * 100 + Number(multi[3]));
    if (!(qtdMinima >= 2) || !(precoTotal > 0)) return null;
    return { produto: nome.slice(0, 80), preco: precoTotal, qtdMinima, precoUnitario: Math.round(precoTotal / qtdMinima),
      promocao: true, clube: !!clube, filial, quando, validade: null };
  }
  const unitario = texto.match(/(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})\s*(?:a un\.?|por un\.?|\/un|cada)/i);
  return { produto: nome.slice(0, 80), preco: precoDireto, qtdMinima: 1, precoUnitario: precoDireto,
    promocao: false, clube: !!clube, filial, quando, validade: null };
}

/** Oferta vencida é identificada e não entra na comparação de agora. */
function ofertaVencida(oferta, agora = Date.now()) {
  return !!(oferta && oferta.validade && /^\d{4}-\d{2}-\d{2}$/.test(oferta.validade) && oferta.validade < new Date(agora - 3 * 3600000).toISOString().slice(0, 10));
}

/** Histórico de preços por filial e produto; filiais nunca se misturam. */
function registrarHistorico(historico = [], oferta) {
  const lista = Array.isArray(historico) ? historico : [];
  if (!oferta || ofertaVencida(oferta)) return lista;
  const chave = String(oferta.filial || '?') + '|' + String(oferta.produto || '').toLowerCase();
  const entrada = { chave, filial: oferta.filial || null, produto: oferta.produto, preco: oferta.preco, precoUnitario: oferta.precoUnitario, clube: !!oferta.clube, quando: oferta.quando || Date.now() };
  return [...lista, entrada].slice(-1000);
}

/**
 * Status das fontes por rede: indisponível fica visível e a comparação usa o que sobrou.
 * leituras = { rede: { ok, erro, filial, quando } }.
 */
function statusFontes(leituras = {}) {
  const saida = [];
  for (const [rede, cfg] of Object.entries(REDES)) {
    const l = leituras[rede] || null;
    saida.push({ rede, nome: cfg.nome, filial: l && l.filial ? l.filial : cfg.filialPadrao,
      disponivel: !!(l && l.ok), ultimaLeitura: (l && l.quando) || null,
      erro: l && !l.ok ? String(l.erro || 'fonte_indisponivel').slice(0, 120) : null,
      comparaSemEsta: !!(l && !l.ok) });
  }
  return saida;
}

/** Comparação prossegue com as fontes disponíveis: menor preço unitário entre ofertas vivas. */
function compararEntreRedes(ofertas = [], agora = Date.now()) {
  const vivas = ofertas.filter((o) => o && !ofertaVencida(o, agora) && Number.isFinite(o.precoUnitario) && o.precoUnitario > 0);
  const vencidas = ofertas.filter((o) => ofertaVencida(o, agora)).map((o) => o.produto);
  if (!vivas.length) return { melhor: null, vencidas, motivos: ['nenhuma oferta viva'] };
  const melhor = [...vivas].sort((a, b) => (a.precoUnitario - b.precoUnitario) || (a.clube === b.clube ? 0 : a.clube ? 1 : -1) || String(a.filial).localeCompare(String(b.filial)))[0];
  return { melhor, vencidas, alternativas: vivas.filter((o) => o !== melhor).slice(0, 4) };
}

module.exports = { REDES, normalizarOferta, ofertaVencida, registrarHistorico, statusFontes, compararEntreRedes };
