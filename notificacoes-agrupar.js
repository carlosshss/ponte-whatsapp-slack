'use strict';
// Agrupa eventos repetidos da central de notificações (P1/M15) sem criar uma segunda estrutura:
// lê o histórico que a caixa (caixa-avisos.js) já entrega e devolve grupos; ler, adiar, resolver e arquivar
// continuam sendo feitos pelos ids originais na mesma caixa.
// Regra: mesmo conjunto de categorias, mesmo canal (privado ou comum), mesma situação de entrega e mesma situação
// na caixa, com cada evento a até `janelaMs` do mais antigo já no grupo. Um grupo só diz "entrega confirmada"
// para os eventos que têm confirmação (`entregueEm`): falha ou resultado desconhecido nunca vira entrega.
// Sem rede e sem estado: testado em teste-p1.js.

const JANELA_PADRAO_MS = 6 * 3600000;

function agruparEventos(historico, { janelaMs = JANELA_PADRAO_MS } = {}) {
  const lista = (Array.isArray(historico) ? historico : []).filter((i) => i && typeof i === 'object');
  const abertos = new Map(), grupos = [];
  for (const i of lista) { // do mais recente para o mais antigo, como a caixa entrega
    const chave = JSON.stringify([[...(i.tipos || [])].sort(), !!i.privado, i.situacao || '', i.caixa || 'nova']);
    let g = abertos.get(chave);
    const em = Number(i.em) || null;
    if (!g || em == null || g.primeiraEm == null || g.primeiraEm - em > janelaMs) {
      g = { id: i.id, ids: [], chave, tipos: i.tipos || [], privado: !!i.privado, situacao: i.situacao, caixa: i.caixa || 'nova',
        repeticoes: 0, ultimaEm: em, primeiraEm: em, quantidade: 0, confirmadas: 0, adiadoAte: null, textos: [] };
      abertos.set(chave, g); grupos.push(g);
    }
    g.ids.push(i.id); g.repeticoes += 1; g.primeiraEm = em ?? g.primeiraEm;
    g.quantidade += Number(i.quantidade) || 1;
    if (i.texto && g.textos.length < 5 && !g.textos.includes(i.texto)) g.textos.push(i.texto);
    if (i.entregueEm) g.confirmadas += 1;
    if (i.adiadoAte && (!g.adiadoAte || i.adiadoAte > g.adiadoAte)) g.adiadoAte = i.adiadoAte;
  }
  return grupos.map((g) => ({ ...g, naoConfirmadas: g.repeticoes - g.confirmadas }));
}

// Envios de teste ("Teste 3/7 (Claude): ...", "Teste de aviso da ponte...") não são avisos reais: o painel mostra à parte.
const TESTE = /^\s*teste\b[^\n]{0,30}\((?:claude|codex|deepseek|chatgpt|gpt)\)|^\s*teste de aviso da ponte\b/i;
function ehAvisoDeTeste(i) { return !!i && typeof i === 'object' && (i.teste === true || TESTE.test(String(i.texto || ''))); }

module.exports = { agruparEventos, ehAvisoDeTeste, JANELA_PADRAO_MS };
