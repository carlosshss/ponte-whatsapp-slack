'use strict';
// R27 (T-0235): referências da conversa da Casa — "esse café", "a mais barata", "aquele pedido",
// "o que falta", "o primeiro item", "e o segundo?". O contexto é por dono e guarda o ÚLTIMO
// resultado (tipo + itens completos); o que vier depois resolve contra ele sem repetir a frase
// recebida como nome nem truncar nomes no meio. Referência não resolvida pede esclarecimento
// (caminho incompleto visível), nunca adivinha.

const { chaveProduto } = require('./util');
const ORDINAIS = { primeiro: 1, '1o': 1, '1º': 1, segunda: 2, segundo: 2, '2o': 2, '2º': 2, terceiro: 3, terceira: 3, '3o': 3, '3º': 3, quarto: 4, quarta: 4, quinto: 5, quinta: 5 };
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function criarConversaCasa({ estado = {}, agora = Date.now } = {}) {
  const C = (estado.casaConversa = estado.casaConversa && typeof estado.casaConversa === 'object' ? estado.casaConversa : {});
  C.contextos = C.contextos && typeof C.contextos === 'object' ? C.contextos : {};

  /** Guarda o último resultado do dono: tipo (lista|precos|entregas|pedido...), título e itens. */
  function lembrar(dono, { tipo = 'lista', titulo = '', itens = [] } = {}) {
    const chave = String(dono || 'dono');
    C.contextos[chave] = {
      tipo: String(tipo).slice(0, 30), titulo: String(titulo || '').slice(0, 120), em: agora(),
      itens: (Array.isArray(itens) ? itens : []).slice(0, 60).map((i, n) => ({
        ...i, posicao: n + 1, nome: String(i && i.nome ? i.nome : '').slice(0, 120),
        chave: chaveProduto(i && i.nome ? i.nome : ''),
      })),
    };
    return { ...C.contextos[chave] };
  }

  const contexto = (dono) => C.contextos[String(dono || 'dono')] || null;

  function limpar(dono) {
    const chave = String(dono || 'dono');
    const existia = !!C.contextos[chave];
    delete C.contextos[chave];
    return existia;
  }

  /** "e o segundo?" / "e essa?" / "e a mais barata?" — o "e" continua a conversa anterior. */
  function semContinuacao(texto) {
    const s = norm(texto);
    return s.replace(/^e\s+(?=(?:o |a |os |as |esse|essa|este|esta|aquele|aquela|primeir|segund|terceir|quart|quint|\d))/, '');
  }

  /**
   * Resolve a referência contra o contexto do dono. Devolve
   * { achado, tipo, indice, item, itens, motivo } — motivo preenchido quando não resolve.
   */
  function resolver(dono, texto) {
    const ctx = contexto(dono);
    const bruto = norm(texto);
    const s = semContinuacao(bruto);
    if (!s) return { achado: false, motivo: 'texto_vazio' };
    if (!ctx || !ctx.itens.length) return { achado: false, motivo: 'sem_contexto', tipo: ctx ? ctx.tipo : null };
    // Posição: "o primeiro", "o 2", "item 3", "segunda opção"
    const pos = s.match(/^(?:o |a |os |as )?(?:item |opcao |opcoes )?(\d{1,2})(?:o|a|º)?$/) || s.match(/^(?:o |a )?(primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|1o|2o|3o|1º|2º|3º)(?: (?:item|opcao|da lista|do resultado))?$/);
    if (pos) {
      const n = /^\d{1,2}$/.test(pos[1]) ? Number(pos[1]) : ORDINAIS[norm(pos[1])];
      const item = ctx.itens[n - 1];
      if (item) return { achado: true, tipo: ctx.tipo, indice: n, item, itens: ctx.itens, motivo: null };
      return { achado: false, motivo: 'posicao_fora_da_lista', total: ctx.itens.length, tipo: ctx.tipo };
    }
    // "a mais barata" / "o mais barato" / "o de menor preço"
    if (/^(?:a |o )?mais (?:barat|economi|em conta|barato)|^(?:a |o )?de menor preco/.test(s)) {
      const comPreco = ctx.itens.filter((i) => Number.isFinite(i.preco ?? i.precoUnitario ?? i.valor));
      const chave = s.includes('unit') || s.includes('kg') || s.includes('litro') ? 'precoUnitario' : null;
      const campo = (i) => (chave && Number.isFinite(i[chave]) ? i[chave] : (i.preco ?? i.precoUnitario ?? i.valor));
      const melhor = [...comPreco].sort((a, b) => campo(a) - campo(b))[0];
      if (melhor) return { achado: true, tipo: ctx.tipo, indice: melhor.posicao, item: melhor, itens: ctx.itens, motivo: null };
      return { achado: false, motivo: 'sem_preco_nos_itens', tipo: ctx.tipo };
    }
    // "o que falta" / "e o que falta" — só a frase cheia; "o que preciso comprar na semana" é intent próprio.
    if (/^(?:o )?que (?:ainda )?falta$|^o que (?:ainda )?(?:esta|ta) faltando$/.test(s)) {
      const faltando = ctx.itens.filter((i) => ['acabou', 'acabando', 'em falta', 'faltando'].includes(String(i.estado || i.motivo || '')) || i.falta);
      if (faltando.length) return { achado: true, tipo: ctx.tipo, itens: faltando, lista: faltando, motivo: null };
      return { achado: false, motivo: 'nada_em_falta_no_contexto', tipo: ctx.tipo };
    }
    // "esse café" / "aquele pedido" / "a geladeira": nome (ou parte) dentro dos itens do contexto
    const descrito = s.replace(/^(?:esse|essa|este|esta|aquele|aquela|do|da|de|o|a|os|as)\s+/, '').replace(/\s+(?:do|da|de|dos|das)\s+(?:meu|minha|nosso|nossa)?\s*(?:estoque|casa|lista|pedido|compra|cozinha)?$/, '').trim();
    if (descrito.length >= 2) {
      const chave = chaveProduto(descrito);
      const porNome = ctx.itens.find((i) => i.chave && chave && (i.chave === chave || i.chave.includes(chave) || chave.includes(i.chave)));
      if (porNome) return { achado: true, tipo: ctx.tipo, indice: porNome.posicao, item: porNome, itens: ctx.itens, motivo: null };
    }
    return { achado: false, motivo: 'referencia_nao_resolvida', tipo: ctx.tipo, itens: ctx.itens };
  }

  /** Texto curto para pedir esclarecimento quando o caminho fica incompleto. */
  function pedirEsclarecimento(r) {
    if (r.motivo === 'sem_contexto') return 'Ainda não temos uma lista anterior para eu entender a referência. Pode dizer o nome do produto?';
    if (r.motivo === 'posicao_fora_da_lista') return 'A última resposta tem ' + r.total + ' item(ns); diga uma posição dentro dela.';
    if (r.motivo === 'sem_preco_nos_itens') return 'Na última resposta ainda não há preço para comparar. Quer que eu busque os preços agora?';
    return 'Não consegui saber a qual item você se refere. Diga o nome dele (ex.: café) que eu continuo daí.';
  }

  return { lembrar, contexto, resolver, limpar, pedirEsclarecimento };
}

module.exports = { criarConversaCasa };
