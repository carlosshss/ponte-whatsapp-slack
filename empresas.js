'use strict';
/**
 * Empresas e segurança (parte 2): protocolos, cobrança de resposta, aviso de encerramento
 * por falta de resposta e alerta de golpe. Nunca envia nada a terceiros: só avisa o dono.
 * Estado em estado.empresas = { protocolos: {apelido:[{numero,data,trecho}]}, espera: {apelido:{desde,avisos}} }
 */
const RX_PROTOCOLO = /protocolo\s*(?:de atendimento|n[ºo°.]*|numero|número)?\s*(?:é|e|:|-|#)?\s*([0-9][0-9.\-/]{5,24})/i;
const RX_ENCERRA = /(atendimento|conversa|chamado)[^.\n]{0,40}(encerrad|finalizad|fechad)[^.\n]{0,60}(falta de (resposta|intera)|inatividade|sem resposta)|(encerr|finaliz)amos[^.\n]{0,60}(falta de (resposta|intera)|inatividade)/i;
const SINAIS_GOLPE = [
  [/(bit\.ly|tinyurl|cutt\.ly|is\.gd|t\.co|rb\.gy)\//i, 'link encurtado'],
  [/(c[oó]digo|token|senha)[^.\n]{0,30}(me (passa|envia|manda)|envie|informe|passe)/i, 'pede código ou senha'],
  [/(fa[cç]a|fazer|envie|mande)\s+(um\s+)?(pix|transfer[eê]ncia|dep[oó]sito)[^.\n]{0,40}(liberar|desbloquear|taxa|garantir)/i, 'pede Pix para liberar algo'],
  [/(conta|cart[aã]o|cpf)[^.\n]{0,30}(bloquead|suspens|cancelad)[^.\n]{0,60}(clique|acesse|link)/i, 'ameaça de bloqueio com link'],
  [/(parab[eé]ns|voc[eê] (ganhou|foi sorteado|foi selecionado))[^.\n]{0,60}(pr[eê]mio|brinde|sorteio)/i, 'prêmio/sorteio'],
  [/(oi|ol[aá]),?\s*(pai|m[aã]e|filho)[^.\n]{0,40}(novo n[uú]mero|mudei de n[uú]mero|perdi o celular)/i, 'golpe do "novo número"'],
];

// Encaminhamento: o atendente manda o dono para outro número ou para um chat de site.
const RX_WA = /(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=)\+?(\d{10,15})/i;
const RX_FONE = /\b(?:chame|chamar|fale|falar|contato|contate|ligue para o whats ?app|whats ?app|atendimento)\b[^\n]{0,80}?(?<![\d.\/-])((?:\+?55[\s.-]?)?\(?[1-9]\d\)?[\s.-]?9?\d{4}[\s.-]?\d{4})(?![\d.\/-])/i;
const RX_RECUSA = /n[aã]o (?:atendemos|realizamos|fazemos|conseguimos|é poss[ií]vel)|(?:somente|apenas|exclusivamente|s[oó]) (?:pelo|no|atrav[eé]s)|(?:atendimento|solicita[cç][aã]o)[^.\n]{0,40}(?:pelo|no) (?:nosso )?(?:chat|site|portal)/i;

/** { numero } ou { link } quando a mensagem manda o dono para outro canal; null caso contrário. */
function encaminhamento(texto, atual = '') {
  const t = String(texto || '');
  const w = t.match(RX_WA), f = w ? null : t.match(RX_FONE);
  if (w || f) {
    let n = String((w || f)[1]).replace(/\D/g, '');
    if (n.length === 10 || n.length === 11) n = '55' + n;
    const fim = (x) => String(x || '').replace(/\D/g, '').slice(-8);
    if (n.length >= 12 && fim(n) !== fim(atual)) return { numero: n };
  }
  const link = (t.match(/https?:\/\/[^\s<>]+/i) || [])[0];
  return link && RX_RECUSA.test(t) ? { link: link.replace(/[).,;]+$/, '') } : null;
}

function criarEmpresas({ estado, salvarEstado, avisar, perguntar = null, horasCobranca = 24, log = () => {}, conversa = () => null, continuarEm = null }) {
  const E = (estado.empresas = estado.empresas || { protocolos: {}, espera: {} });
  E.protocolos = E.protocolos || {}; E.espera = E.espera || {}; E.outro = E.outro || {};

  /** Pergunta pelo toque (enquete). Se a enquete não sair, manda o texto pedindo o comando (vale no grupo e no número de avisos). */
  async function perguntarOuAvisar(pergunta, opcoes, comando) {
    try { if (perguntar && await perguntar(pergunta, opcoes)) return; } catch (e) { log(`! empresas: enquete: ${e.message}`); }
    await avisar(`${pergunta} (diga: *${comando}*)`);
  }

  /** Mensagem recebida de um contato. */
  async function recebida(c, texto) {
    delete E.espera[c.apelido];
    const t = String(texto || '');
    const p = t.match(RX_PROTOCOLO);
    if (p) {
      const lista = (E.protocolos[c.apelido] = E.protocolos[c.apelido] || []);
      const numero = p[1].replace(/[.\-/]+$/, '');
      if (!lista.some((x) => x.numero === numero)) {
        lista.push({ numero, data: new Date().toISOString(), trecho: t.slice(0, 120) });
        log(`protocolo ${numero} guardado (${c.apelido})`);
      }
    }
    salvarEstado();
    if (RX_ENCERRA.test(t)) await perguntarOuAvisar(`⚠️ ${c.apelido}: o atendimento foi encerrado por falta de resposta. Quer que eu reabra a conversa?`, [`Reabrir ${c.apelido}`, 'Deixar assim'], `reabre ${c.apelido}`);
    const sinais = SINAIS_GOLPE.filter(([rx]) => rx.test(t)).map(([, n]) => n);
    const para = !sinais.length && conversa(c.apelido) ? encaminhamento(t, c.numero) : null;
    const chave = para && (para.numero || para.link);
    if (chave && E.outro[c.apelido]?.chave !== chave) {
      E.outro[c.apelido] = { chave, numero: para.numero || '', quando: Date.now() }; salvarEstado();
      if (para.numero) await perguntarOuAvisar(`↪️ ${c.apelido} passou outro número para o atendimento: +${para.numero}. Continuo por lá?`, [`Continuar no ${para.numero}`, 'Deixar assim'], `continua no ${para.numero}`);
      else await avisar(`↪️ ${c.apelido} não atende por aqui e mandou este link: ${para.link}\nAinda não converso em chat de site: abra você. Para eu parar de insistir: *pausar ${c.apelido}*.`);
    }
    if (sinais.length) await avisar(`🚨 Possível golpe em ${c.apelido}: ${sinais.join(', ')}. Não clique, não passe códigos nem faça Pix. Nada foi respondido.`);
  }

  /** Mensagem enviada ao contato (pelo agente ou por você): passa a esperar resposta. */
  function enviada(c) { E.espera[c.apelido] = { desde: Date.now(), avisos: 0 }; salvarEstado(); }

  async function tique() {
    const h = new Date().getHours();
    if (h < 8 || h >= 21) return;
    for (const [ap, w] of Object.entries(E.espera)) {
      if (w.avisos >= 2 || Date.now() - w.desde < horasCobranca * 3600000 * (w.avisos + 1)) continue;
      w.avisos++; salvarEstado();
      await perguntarOuAvisar(`⏳ ${ap} não respondeu há ${Math.round((Date.now() - w.desde) / 3600000)} h. Quer que eu cobre uma resposta?`, [`Cobrar ${ap}`, 'Deixar assim'], `cobra ${ap}`);
    }
  }

  function comando(t) {
    let m;
    if ((m = t.match(/^continua(?:r)? no (\d{12,15})$/))) {
      const achado = Object.entries(E.outro).find(([, v]) => v.numero === m[1] && Date.now() - v.quando < 3 * 86400000);
      if (!achado || !continuarEm) return '⌛ Esse encaminhamento não está mais aberto.';
      const [apelido] = achado;
      achado[1].numero = ''; salvarEstado(); // um toque vale uma vez
      return continuarEm(apelido, m[1]);
    }
    if ((m = t.match(/^protocolos?(?:\s+(?:da|do|de)?\s*(\S+))?$/))) {
      const alvo = m[1];
      const nomes = alvo ? [alvo] : Object.keys(E.protocolos);
      const linhas = nomes.flatMap((n) => (E.protocolos[n] || []).slice(-5).map((p) => `• ${n}: ${p.numero} (${new Date(p.data).toLocaleDateString('pt-BR')})`));
      return linhas.length ? '🧾 Protocolos guardados:\n' + linhas.join('\n') : '🧾 Nenhum protocolo guardado' + (alvo ? ` para ${alvo}.` : ' ainda.');
    }
    return null;
  }
  return { recebida, enviada, tique, comando };
}
/** Toque na enquete das empresas ("Cobrar closet", "Reabrir closet", "Deixar assim") → o comando digitado equivalente (ou "deixar assim"). */
function comandoDoToque(opcao) {
  const op = String(opcao || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  const m = op.match(/^(cobrar|reabrir) (.+)$/);
  if (m) return `${m[1] === 'cobrar' ? 'cobra' : 'reabre'} ${m[2]}`;
  const n = op.match(/^continuar no (\d{12,15})$/);
  if (n) return `continua no ${n[1]}`;
  return op === 'deixar assim' ? 'deixar assim' : null;
}
module.exports = { criarEmpresas, comandoDoToque, encaminhamento, RX_PROTOCOLO, RX_ENCERRA, SINAIS_GOLPE };
