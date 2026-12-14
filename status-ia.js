'use strict';
/**
 * Status dos agentes de IA e a "tomada de controle" pelo DeepSeek.
 *
 * Responde no grupo coisas como "ia status", "status dos agentes", "o que está rodando".
 * Mostra: quem está respondendo agora, o que o Claude/ChatGPT/DeepSeek estão fazendo,
 * melhorias em andamento, conversas ativas e o uso do dia.
 *
 * Comandos de controle:
 *   "ia assumir"  → o DeepSeek passa a responder TUDO (texto), mesmo com Claude normal
 *   "ia voltar"   → volta ao normal (Claude primeiro, reserva se falhar)
 * Também entende do jeito que o dono escreve/dita: "Deepseak assume", "deep seek assume", "claude volta",
 * "qual IA tá no comando?" (veja interpretarFrase).
 */
const fs = require('fs');
const path = require('path');

const HHMM = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// Ao digitar e ao ditar o nome escapa ("deepseak", "deep seek", "dipsik"): compara palavra a palavra com folga de até 2 letras.
function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
const ehDeepseek = (p) => /^(dipsik|dipseek|dipsique|dipsic)$/.test(p) || (p.length >= 6 && distancia(p, 'deepseek') <= 2);
const temDeepseek = (p) => p.some(ehDeepseek) || p.some((x, i) => p[i + 1] && ehDeepseek(x + p[i + 1]));

/**
 * O que o dono quis dizer sobre quem responde: 'assumir' (DeepSeek), 'voltar' (Claude primeiro), 'status' ou null.
 * t já vem normalizado (sem acento nem pontuação). Só frases curtas contam: conversa comprida nunca vira comando.
 */
function interpretarFrase(t) {
  const p = String(t || '').split(/\s+/).filter(Boolean);
  if (!p.length || p.length > 8) return null;
  const frase = p.join(' ');
  if (/^(ia status|status ia|status das ias|status dos agentes|status dos ia|o que esta rodando|o que as ias estao fazendo|status melhoria|status das melhorias|agentes)$/.test(frase)) return 'status';
  if (/^(ia assumir|ia assume|assumir deepseek)$/.test(frase)) return 'assumir';
  if (/^(ia voltar|ia auto|ia normal|voltar ao normal|desligar deepseek)$/.test(frase)) return 'voltar';
  const deep = temDeepseek(p), claude = p.some((x) => /^claude/.test(x));
  if (deep && !claude && p.length <= 6) {
    if (p.some((x) => /^(assum|tom(a|e|ar)$|comand|entr(a|e|ar)$|ativ|lig(a|ue|ar)$|troc|mud|pass(a|e|ar)$|respond|segur)/.test(x))) return 'assumir';
    if (p.some((x) => /^(desativ|deslig|tir(a|e|ar)$|sai$|sair$|para$|parar$|chega$)/.test(x))) return 'voltar';
  }
  if (claude && !deep && p.length <= 6 && p.some((x) => /^(volt|retom|assum|entr(a|e|ar)$|tom(a|e|ar)$)/.test(x))) return 'voltar';
  // "qual IA tá no comando?", "qual modelo está respondendo?", "quem está respondendo agora?"
  if (/^(qual|quem|que)\b/.test(frase) && p.some((x) => /^(ia|ias|modelo|modelos|inteligencia|robo|bot)$/.test(x)) && p.some((x) => /^(comando|comandando|respondendo|responde|respondeu|usando|usa|assumiu|assume|operando)$/.test(x))) return 'status';
  if (/^quem (esta |ta )?respondendo( agora)?$/.test(frase)) return 'status';
  return null;
}

/** A estação conta o que ela respondeu; a ponte conta o que respondeu sozinha (PDF lido no PC, foto pelo ChatGPT): o status mostra a soma. */
function somarMotores(est, loc) {
  const junta = (a = {}, b = {}) => ({ ...a, disponivel: !!(a.disponivel || b.disponivel), ok: (a.ok || 0) + (b.ok || 0), falhas: (a.falhas || 0) + (b.falhas || 0),
    tokensEntrada: (a.tokensEntrada || 0) + (b.tokensEntrada || 0), tokensSaida: (a.tokensSaida || 0) + (b.tokensSaida || 0),
    latenciaMs: (a.ultimoOk || 0) >= (b.ultimoOk || 0) ? a.latenciaMs : b.latenciaMs,
    modelo: (a.ultimoOk || 0) >= (b.ultimoOk || 0) ? a.modelo : b.modelo,
    pausaAte: Math.max(a.pausaAte || 0, b.pausaAte || 0),
    ultimoOk: Math.max(a.ultimoOk || 0, b.ultimoOk || 0), ultimoErro: a.ultimoErro || b.ultimoErro || '' });
  return { ...est, codex: junta(est.codex, loc.codex), deepseek: junta(est.deepseek, loc.deepseek) };
}

function criarStatusIA({ base = __dirname, estado, salvarEstado, ia, melhorias = null, agente = null, remota = null, aoMudarModo = null, log = () => {} }) {
  // ---------- uso do dia (registros/uso.jsonl) ----------
  function usoDoDia() {
    try {
      const arq = path.join(base, 'registros', 'uso.jsonl');
      const diaLocal = (t) => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
      const hoje = diaLocal(Date.now());
      const linhas = fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean);
      const por = {};
      let chamadas = 0, usd = 0;
      for (let i = linhas.length - 1; i >= 0 && i > linhas.length - 800; i -= 1) {
        let x; try { x = JSON.parse(linhas[i]); } catch { continue; }
        if (diaLocal(x.t) !== hoje) continue;
        chamadas += 1; usd += x.usd || 0;
        por[x.m] = (por[x.m] || 0) + 1;
      }
      return { chamadas, por, usd: Math.round(usd * 100) / 100 };
    } catch { return { chamadas: 0, por: {}, usd: 0 }; }
  }

  function conversas() {
    try {
      const a = typeof agente === 'function' ? agente() : agente;
      return (a && a.status ? a.status() : []).slice(0, 6);
    } catch { return []; }
  }

  function melhoriasAbertas() {
    if (!melhorias || !melhorias.lista) return [];
    return melhorias.lista().filter((i) => ['debate', 'pronta', 'fazendo', 'falhou'].includes(i.estado));
  }

  async function dados() {
    // Se a IA roda em processo próprio, é ele quem sabe do modo, do limite e do uso.
    let remoto = null;
    if (remota) { try { remoto = await remota(); } catch { remoto = null; } }
    const local = ia && ia.diagnostico ? ia.diagnostico() : null;
    const d = remoto && remoto.motores ? (local ? somarMotores(remoto.motores, local) : remoto.motores) : (local || { modo: 'auto', codex: {}, deepseek: {} });
    if (remoto && remoto.modo) d.modo = remoto.modo;
    const lim = remoto ? remoto.limite : estado.limiteUso;
    const uso = usoDoDia();
    return {
      modo: d.modo,
      claude: lim
        ? { estado: 'pausado', motivo: 'limite de uso', voltaEm: lim.voltaEm, voltaAs: HHMM(lim.voltaEm) }
        : { estado: 'disponivel' },
      codex: d.codex,
      deepseek: d.deepseek,
      ordemReservaLocal: local?.ordemReserva || [],
      limiteDiarioLocal: local?.limiteDiario || null,
      ocupado: !!(melhorias && melhorias.ocupado && melhorias.ocupado()),
      melhorias: melhoriasAbertas().map((i) => ({ id: i.id, estado: i.estado, texto: String(i.texto || '').slice(0, 90) })),
      conversas: conversas().map((c) => ({ apelido: c.apelido, pausada: !!c.pausada, esperando: c.esperandoVoce ? true : false })),
      uso: remoto && remoto.uso ? { ...uso, estacao: remoto.uso.chamadas || 0 } : uso,
    };
  }

  function linhaMotor(nome, info) {
    if (!info || !info.disponivel) return '• ' + nome + ': não configurado';
    const partes = [];
    if (info.ok) partes.push('respondeu ' + info.ok + 'x');
    if (info.falhas) partes.push('falhou ' + info.falhas + 'x');
    if (!partes.length) partes.push('pronto, ainda não usado');
    const ult = info.ultimoErro && info.falhas ? ' — último erro: ' + String(info.ultimoErro).slice(0, 60) : '';
    return '• ' + nome + ': ' + partes.join(', ') + ult;
  }

  async function texto() {
    const d = await dados();
    const linhas = [];
    linhas.push('🤖 *IAs da ponte*');
    linhas.push('Quem responde agora: ' + (d.modo === 'deepseek' ? 'DeepSeek (assumiu tudo)' : 'Claude, com reserva automática'));
    linhas.push(d.claude.estado === 'pausado'
      ? '• Claude: pausado por limite de uso, volta às ' + d.claude.voltaAs
      : '• Claude: disponível');
    linhas.push(linhaMotor('ChatGPT (Codex)', d.codex));
    linhas.push(linhaMotor('DeepSeek', d.deepseek));
    if (d.modo === 'deepseek') linhas.push(d.codex && d.codex.disponivel
      ? '_PDF com texto: DeepSeek. Foto: ChatGPT (o DeepSeek não vê imagem). Pesquisa na internet continua no Claude._'
      : '_Fotos, PDFs e pesquisa na web continuam no Claude._');

    const rodando = [];
    if (d.ocupado) rodando.push('uma melhoria está sendo implementada agora');
    const ROTULO = { debate: 'conversando', pronta: 'pronta, falta você aplicar', fazendo: 'sendo feita', falhou: 'não deu certo' };
    for (const m of d.melhorias) rodando.push('melhoria ' + m.id + ' (' + (ROTULO[m.estado] || m.estado) + '): ' + m.texto);
    linhas.push('');
    linhas.push('⚙️ ' + (rodando.length ? rodando.join('\n⚙️ ') : 'Nada rodando de melhoria.'));

    if (d.conversas.length) {
      linhas.push('📬 Conversas com o agente: ' + d.conversas.map((c) => c.apelido + (c.esperando ? ' (esperando você)' : c.pausada ? ' (pausada)' : '')).join(', '));
    } else {
      linhas.push('📬 Nenhuma conversa ativa.');
    }

    const por = Object.entries(d.uso.por).map(([m, n]) => m + ' ' + n).join(', ');
    linhas.push('📊 Hoje: ' + d.uso.chamadas + ' chamada(s)' + (por ? ' — ' + por : '') + (d.uso.usd ? ' — US$ ' + d.uso.usd.toFixed(2).replace('.', ',') : '') + (d.uso.estacao ? ' (estação de IA: ' + d.uso.estacao + ')' : ''));
    return linhas.join('\n');
  }

  async function mudar(modo) {
    if (aoMudarModo) { try { await aoMudarModo(modo === 'deepseek' ? 'deepseek' : 'auto'); } catch (e) { log('! modo da IA: ' + e.message); } }
    if (modo === 'deepseek') {
      estado.iaModo = 'deepseek';
      salvarEstado();
      log('ia: DeepSeek assumiu a operação');
      let chatgpt = false;
      try { const x = ia && ia.diagnostico ? ia.diagnostico() : null; chatgpt = !!(x && x.codex && x.codex.disponivel); } catch { /* sem diagnóstico */ }
      return '🤖 O DeepSeek assumiu. Texto, comandos e melhorias passam a ir por ele.' + (chatgpt
        ? ' PDF com texto também; foto vai pelo ChatGPT, porque o DeepSeek não vê imagem. Pesquisa na internet continua no Claude.'
        : ' Fotos, PDFs e pesquisa na web continuam no Claude.') + ' Para voltar: "ia voltar".';
    }
    delete estado.iaModo;
    salvarEstado();
    log('ia: voltou ao normal (Claude primeiro)');
    return '🤖 Voltou ao normal: o Claude responde primeiro e a reserva entra só se ele falhar.';
  }

  /** Comandos de chat. Devolve texto ou null (não era comando). */
  async function comando(t) {
    const k = interpretarFrase(t);
    if (k === 'status') return texto();
    if (k === 'assumir') return mudar('deepseek');
    if (k === 'voltar') return mudar('auto');
    return null;
  }

  return { comando, texto, dados, mudar };
}

module.exports = { criarStatusIA, interpretarFrase };
