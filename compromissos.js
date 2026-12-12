'use strict';
/**
 * Compromissos do dono (parte 2): lembretes avulsos, mensagens agendadas, aniversários,
 * prazos fixos (DAS, IPVA, IPTU, licenciamento, CNH), manutenção da casa, "não perturbe"
 * e resumo diário. Tudo em estado.compromissos; comandos pelo grupo "Meu".
 *
 * Comandos (texto do grupo; o 1º argumento já vem sem acento/minúsculo, o 2º é o original):
 *   lembra <quando> <texto>            ex.: "lembra amanhã 9h ligar pro contador"
 *   agenda | compromissos              lista o que está marcado
 *   apaga <nº>                         remove um item da lista
 *   agendar <apelido> <quando> <texto> mensagem agendada para um contato (vai na hora marcada)
 *   aniversario <Nome> <dd/mm>         avisa no dia, com sugestão de mensagem (só envia com o seu ok)
 *   prazo <nome> <dd/mm[/aaaa]> [anual|mensal]   avisa 7, 3 e 1 dia antes e no dia
 *   prazos padrao                      cria o DAS do MEI (todo dia 20) e pede as datas dos outros
 *   manutencao <o que> a cada <N> meses [ultima dd/mm/aaaa]
 *   nao perturbe <HH-HH> | nao perturbe off
 *   resumo                             resumo do dia agora
 * Nada é enviado a terceiros sem o dono mandar: "agendar" é pedido dele, e fica na lista.
 */
const { dia } = require('./saude');

const pad = (n) => String(n).padStart(2, '0');
const br = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}${d.getFullYear() !== new Date().getFullYear() ? '/' + d.getFullYear() : ''}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Lê "quando" no começo do texto. Devolve { data, temHora, resto } ou null. */
function lerQuando(t, agora = new Date()) {
  let s = t.trim(), data = new Date(agora), achou = false, temHora = false;
  let m;
  if ((m = s.match(/^(hoje|amanha|depois de amanha)\b\s*/))) {
    if (m[1] === 'amanha') data.setDate(data.getDate() + 1);
    else if (m[1] !== 'hoje') data.setDate(data.getDate() + 2);
    s = s.slice(m[0].length); achou = true;
  } else if ((m = s.match(/^(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*/))) {
    const ano = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : agora.getFullYear();
    data = new Date(ano, Number(m[2]) - 1, Number(m[1]));
    if (!m[3] && data < new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())) data.setFullYear(ano + 1);
    s = s.slice(m[0].length); achou = true;
  } else if ((m = s.match(/^em\s+(\d+)\s*(min|minutos|h|horas|dias?)\b\s*/))) {
    const n = Number(m[1]);
    if (m[2].startsWith('min')) data = new Date(agora.getTime() + n * 60000);
    else if (m[2].startsWith('h')) data = new Date(agora.getTime() + n * 3600000);
    else data.setDate(data.getDate() + n);
    temHora = !m[2].startsWith('dia');
    s = s.slice(m[0].length); achou = true;
  }
  if (!temHora && (m = s.match(/^(?:as\s+|às\s+)?(\d{1,2})(?::|h)(\d{2})?\s*(?:h\b|horas?\b)?\s*/))) {
    data.setHours(Number(m[1]), Number(m[2] || 0), 0, 0); temHora = true; s = s.slice(m[0].length); achou = true;
  }
  if (!achou) return null;
  if (!temHora) data.setHours(9, 0, 0, 0);
  return { data, temHora, resto: s.trim() };
}

function linkAgenda(titulo, data) {
  const f = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const fim = new Date(data.getTime() + 3600000);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(titulo)}&dates=${f(data)}/${f(fim)}`;
}

function criarCompromissos({ cfg, estado, salvarEstado, enviar, enviarContato, statusRemedio, gastosMes = null, criarEvento = null, sugerirParabens = null, duracao = null, rotas = null, previsao = null, log = () => {} }) {
  const C = (estado.compromissos = estado.compromissos || { itens: [], seq: 0 });
  C.itens = C.itens || [];

  const naoPerturbe = () => {
    const q = C.silencio; // "22-7"
    if (!q) return false;
    const h = new Date().getHours();
    return q.de > q.ate ? (h >= q.de || h < q.ate) : (h >= q.de && h < q.ate);
  };

  function novo(item) {
    C.seq = (C.seq || 0) + 1;
    const it = { id: C.seq, criado: Date.now(), avisados: [], ...item };
    C.itens.push(it); salvarEstado();
    return it;
  }
  const descricao = (it) => {
    const d = new Date(it.quando);
    const q = it.temHora !== false && it.tipo !== 'prazo' && it.tipo !== 'aniversario' && it.tipo !== 'manutencao' ? ` ${hm(d)}` : '';
    const ic = { lembrete: '⏰', agendada: '📤', aniversario: '🎂', prazo: '📌', manutencao: '🛠️' }[it.tipo] || '•';
    return `${ic} ${br(d)}${q} — ${it.texto}${it.repete ? ` (repete ${it.repete})` : ''}`;
  };

  function proxima(it) {
    const d = new Date(it.quando);
    if (it.repete === 'anual') d.setFullYear(d.getFullYear() + 1);
    else if (it.repete === 'mensal') d.setMonth(d.getMonth() + 1);
    else if (/^meses:(\d+)$/.test(it.repete || '')) d.setMonth(d.getMonth() + Number(RegExp.$1));
    else return null;
    return d;
  }

  const diasAte = (d, agora) => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())) / 86400000);

  async function dizer(texto, tipo) { try { await enviar(texto, tipo); } catch (e) { log(`! compromissos: ${e.message}`); return false; } return true; }

  async function tique() {
    const agora = new Date();
    if (naoPerturbe()) return;
    for (const it of [...C.itens]) {
      const d = new Date(it.quando);
      if (it.tipo === 'lembrete' && it.local && duracao && !it.sairAvisado && d > agora && d - agora < 3 * 3600000 && Date.now() - (it.sairChecado || 0) > 10 * 60000) {
        it.sairChecado = Date.now();
        try {
          const seg = await duracao(null, it.local);
          const sair = new Date(d.getTime() - seg * 1000 - 10 * 60000);
          if (agora >= new Date(sair.getTime() - 5 * 60000)) {
            it.sairAvisado = true; salvarEstado();
            await dizer(`🚗 Hora de sair: ${it.texto} às ${hm(d)}. Trânsito agora: ${Math.round(seg / 60)} min. Saia até as ${hm(sair)} para chegar com 10 min de folga.`);
          }
        } catch (e) { log(`! hora de sair: ${e.message}`); }
      }
      if (it.tipo === 'lembrete' || it.tipo === 'agendada') {
        if (d > agora) continue;
        let ok;
        if (it.tipo === 'lembrete') ok = await dizer(`⏰ Lembrete: ${it.texto}`);
        else {
          try { await enviarContato(it.para, it.texto); ok = true; await dizer(`📤 Mensagem agendada enviada para ${it.para}.`); }
          catch (e) { log(`! agendada: ${e.message}`); ok = false; await dizer(`⚠️ Não consegui enviar a mensagem agendada para ${it.para}: ${e.message}`); ok = true; }
        }
        if (ok) { const p = proxima(it); if (p) { it.quando = p.toISOString(); it.avisados = []; } else C.itens = C.itens.filter((x) => x !== it); salvarEstado(); }
        continue;
      }
      // avisos por dia (prazo/manutenção/aniversário), a partir das 09:00
      if (agora.getHours() < 9) continue;
      const n = diasAte(d, agora);
      const marcos = it.tipo === 'aniversario' ? [0] : [7, 3, 1, 0];
      if (n < 0) { // passou: renova ou remove
        const p = proxima(it);
        if (p) { it.quando = p.toISOString(); it.avisados = []; } else C.itens = C.itens.filter((x) => x !== it);
        salvarEstado(); continue;
      }
      if (!marcos.includes(n) || it.avisados.includes(n)) continue;
      let texto;
      if (it.tipo === 'aniversario') {
        let sug = `Parabéns, ${it.texto.split(' ')[0]}! Muita saúde, paz e alegria. Um abraço!`;
        if (sugerirParabens) { try { sug = (await sugerirParabens(it.texto)) || sug; } catch (e) { log(`! sugestão de parabéns: ${e.message}`); } }
        texto = `🎂 Hoje é aniversário de *${it.texto}*. Sugestão: "${sug}" — diga`;
      }
      if (it.tipo === 'aniversario') texto += ` *manda pro <apelido> parabéns* (ou o texto que quiser) e eu envio; sem seu ok, não envio nada.`;
      else texto = `${it.tipo === 'manutencao' ? '🛠️' : '📌'} ${it.texto}: ${n === 0 ? '*é hoje*' : n === 1 ? '*amanhã*' : `em ${n} dias`} (${br(d)}).`;
      if (await dizer(texto, 'prazos')) { it.avisados.push(n); salvarEstado(); }
    }
  }

  function lista() {
    const itens = [...C.itens].sort((a, b) => new Date(a.quando) - new Date(b.quando));
    if (!itens.length) return '📅 Nada marcado. Use: *lembra amanhã 9h ligar pro contador*';
    const agora = new Date();
    return '📅 Marcado:\n' + itens.map((it) => `${it.id}. ${descricao(it)}${diasAte(new Date(it.quando), agora) < 0 ? ' ⚠️ já passou' : ''}`).join('\n') + '\n\nPara tirar: *apaga <nº>*';
  }

  function resumo() {
    const agora = new Date();
    const itens = C.itens.map((it) => ({ it, n: diasAte(new Date(it.quando), agora) })).filter((x) => x.n >= 0 && x.n <= 7).sort((a, b) => a.n - b.n);
    const linhas = [];
    const hojeL = itens.filter((x) => x.n === 0), prox = itens.filter((x) => x.n > 0);
    if (hojeL.length) linhas.push('*Hoje*', ...hojeL.map((x) => descricao(x.it)));
    if (prox.length) linhas.push('*Próximos 7 dias*', ...prox.map((x) => descricao(x.it)));
    if (!linhas.length) linhas.push('Nada marcado para hoje nem para os próximos 7 dias.');
    let rem = ''; try { rem = statusRemedio ? statusRemedio() : ''; } catch { /* ignora */ }
    let gastos = ''; try { gastos = gastosMes ? gastosMes() : ''; } catch { /* ignora */ }
    return `☀️ Resumo do dia (${br(agora)})\n` + linhas.join('\n') + (rem ? `\n💊 ${rem}` : '') + (gastos ? `\n\n${gastos}` : '');
  }

  /** Resumo da manhã: compromissos de hoje com endereço ganham tempo de carro, moto e Uber, hora de sair e o último horário. */
  async function resumoDia() {
    let txt = resumo();
    if (previsao) { try { const p = await previsao(); if (p) txt += `\n\n${p}`; } catch (e) { log(`! previsão: ${e.message}`); } }
    if (!rotas) return txt;
    const agora = new Date();
    const hoje = C.itens.filter((it) => it.local && it.temHora !== false && diasAte(new Date(it.quando), agora) === 0 && new Date(it.quando) > agora).sort((a, b) => new Date(a.quando) - new Date(b.quando));
    const linhas = [];
    for (const it of hoje.slice(0, 4)) {
      const q = new Date(it.quando);
      try {
        const r = await rotas(null, it.local);
        const min = (x) => Math.round(x / 60);
        const sair = new Date(q.getTime() - r.carro.s * 1000 - 10 * 60000), ultimo = new Date(q.getTime() - r.carro.s * 1000);
        linhas.push(`🚗 ${it.texto} ${hm(q)}: carro ${min(r.carro.s)} min · moto ${min(r.moto.s)} min${r.moto.estimado ? ' (est.)' : ''} · Uber ~${min(r.uber.s)} min, ~R$ ${r.uber.preco.toFixed(0)} (est.)\n   Saia às *${hm(sair)}* (último horário sem atraso: ${hm(ultimo)}). Trânsito de agora, confirmo mais perto.`);
      } catch (e) { log(`! rotas: ${e.message}`); }
    }
    return txt + (linhas.length ? '\n\n' + linhas.join('\n') : '');
  }

  async function tiqueResumo() {
    if (cfg.resumoDiarioAtivo === false) return;
    const agora = new Date();
    const [h, m] = String(cfg.resumoDiarioHora || '08:30').split(':').map(Number);
    if (C.resumoDia === dia(agora) || agora.getHours() * 60 + agora.getMinutes() < h * 60 + (m || 0) || naoPerturbe()) return;
    C.resumoDia = dia(agora); salvarEstado();
    await dizer(await resumoDia(), 'resumos');
  }

  /** Devolve a resposta (texto) ou null se não for comando de compromissos. */
  async function comando(t, bruto = t) {
    let m;
    const original = String(bruto || t).trim();
    if (/^(agenda|compromissos|meus compromissos|o que tenho marcado)$/.test(t)) return lista();
    if (/^(resumo|resumo do dia|bom dia ponte)$/.test(t)) return resumoDia();
    if ((m = t.match(/^local\s+(\d+)\s+(.{5,})$/))) {
      const it = C.itens.find((x) => x.id === Number(m[1]) && x.tipo === 'lembrete');
      if (!it) return null;
      it.local = original.slice(t.length - m[2].length); it.sairAvisado = false; salvarEstado();
      return `📍 Nº ${it.id} em "${it.local}". ${duracao ? 'Aviso a hora de sair, com o trânsito do momento.' : 'Quando a chave de mapas estiver ligada, aviso a hora de sair.'}`;
    }
    if ((m = t.match(/^(?:apaga|apagar|remove|cancela)\s+(?:compromisso\s+)?(\d+)$/))) {
      const it = C.itens.find((x) => x.id === Number(m[1]));
      if (!it) return null;
      C.itens = C.itens.filter((x) => x !== it); salvarEstado();
      return `🗑️ Removido: ${descricao(it)}`;
    }
    if ((m = t.match(/^nao perturbe\s+(?:das\s+)?(\d{1,2})(?:h|:00)?\s*(?:-|as|ate as|a)\s*(\d{1,2})(?:h|:00)?$/))) {
      C.silencio = { de: Number(m[1]), ate: Number(m[2]) }; salvarEstado();
      return `🔕 Não perturbe das ${m[1]}h às ${m[2]}h. Só o remédio e o que for urgente passam; o resto espera.`;
    }
    if (/^nao perturbe\s*(off|desligar|desliga|nao)$/.test(t)) { delete C.silencio; salvarEstado(); return '🔔 Não perturbe desligado.'; }
    if (/^nao perturbe$/.test(t)) return C.silencio ? `🔕 Ativo das ${C.silencio.de}h às ${C.silencio.ate}h.` : '🔔 Desligado. Para ligar: *nao perturbe 22-7*';

    if ((m = t.match(/^(?:lembra|lembrar|me lembra|lembrete)\s+(?:de\s+)?(.+)$/))) {
      const q = lerQuando(m[1]);
      if (!q || !q.resto) return null;
      const texto = original.slice(t.length - q.resto.length);
      const it = novo({ tipo: 'lembrete', quando: q.data.toISOString(), temHora: q.temHora, texto });
      let ag = `Para pôr no Google Agenda: ${linkAgenda(texto, q.data)}`;
      if (criarEvento && q.temHora) {
        try { const ev = await criarEvento({ titulo: texto, inicio: q.data }); it.eventoId = ev.id; salvarEstado(); ag = `📆 Já está no seu Google Agenda: ${ev.link}`; }
        catch (e) { if (!/não configurado/.test(e.message)) ag = `(Google Agenda falhou: ${e.message}) ${ag}`; }
      }
      return `✅ Combinado (nº ${it.id}): ${descricao(it)}\n${ag}`;
    }
    if ((m = t.match(/^agendar\s+(?:para\s+)?(\S+)\s+(.+)$/))) {
      const q = lerQuando(m[2]);
      if (!q || !q.resto) return null;
      const resto = original.slice(t.length - q.resto.length);
      const it = novo({ tipo: 'agendada', quando: q.data.toISOString(), temHora: true, para: m[1], texto: resto });
      return `📤 Agendado (nº ${it.id}) para ${m[1]} em ${br(q.data)} ${hm(q.data)}: "${resto}". Sai na hora marcada.`;
    }
    if ((m = t.match(/^(?:aniversario|niver)\s+(?:de\s+)?(.+?)\s+(\d{1,2})\/(\d{1,2})$/))) {
      const nome = original.replace(/^\S+\s+(?:de\s+)?/i, '').replace(/\s+\d{1,2}\/\d{1,2}$/, '');
      const q = lerQuando(`${m[2]}/${m[3]}`);
      const it = novo({ tipo: 'aniversario', quando: q.data.toISOString(), texto: nome, repete: 'anual' });
      return `🎂 Anotado (nº ${it.id}): aniversário de ${nome} em ${m[2]}/${m[3]}, todo ano. Aviso de manhã, com sugestão de mensagem.`;
    }
    if ((m = t.match(/^reclamacao\s+(.+?)\s+(?:em\s+)?(\d{1,2})\s*dias?$/))) {
      const empresa = original.replace(/^\S+\s+/, '').replace(/\s+(?:em\s+)?\d{1,2}\s*dias?$/i, '');
      const d = new Date(); d.setDate(d.getDate() + Number(m[2])); d.setHours(9, 0, 0, 0);
      const it = novo({ tipo: 'prazo', quando: d.toISOString(), texto: `Reclamação ${empresa}: conferir se responderam (e escalar no Reclame Aqui/Procon se não)` });
      return `📌 Acompanhando a reclamação com ${empresa} (nº ${it.id}). Aviso 7, 3 e 1 dia antes e no dia ${br(d)}. Se já tiver protocolo, diga *protocolos ${empresa.split(' ')[0].toLowerCase()}*.`;
    }
    if (/^prazos? padrao$/.test(t)) {
      const agora = new Date();
      const d = new Date(agora.getFullYear(), agora.getMonth(), 20, 9);
      if (d < agora) d.setMonth(d.getMonth() + 1);
      if (!C.itens.some((x) => x.texto === 'DAS do MEI')) novo({ tipo: 'prazo', quando: d.toISOString(), texto: 'DAS do MEI', repete: 'mensal' });
      return '📌 Criei o *DAS do MEI* (todo dia 20). Me passe as datas dos outros:\n*prazo IPVA 15/03 anual*\n*prazo IPTU 10/02 anual*\n*prazo licenciamento 30/10 anual*\n*prazo CNH 20/08/2030* (vencimento da habilitação)';
    }
    if ((m = t.match(/^prazo\s+(.+?)\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(anual|mensal))?$/))) {
      const q = lerQuando(m[2]);
      const nome = original.replace(/^\S+\s+/, '').replace(/\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:\s+\S+)?$/, '');
      const it = novo({ tipo: 'prazo', quando: q.data.toISOString(), texto: nome, repete: m[3] || null });
      return `📌 Anotado (nº ${it.id}): ${nome} em ${br(q.data)}. Aviso 7, 3 e 1 dia antes e no dia.`;
    }
    if ((m = t.match(/^manutencao\s+(.+?)\s+a cada\s+(\d+)\s+(?:mes|meses)(?:\s+ultima\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))?$/))) {
      const meses = Number(m[2]);
      const base = m[3] ? lerQuando(m[3]).data : new Date();
      const prox = new Date(base); prox.setMonth(prox.getMonth() + meses);
      for (let i = 0; i < 120 && prox < new Date(); i++) prox.setMonth(prox.getMonth() + meses);
      const nome = original.replace(/^\S+\s+/, '').replace(/\s+a cada.*$/i, '');
      const it = novo({ tipo: 'manutencao', quando: prox.toISOString(), texto: nome, repete: `meses:${meses}` });
      return `🛠️ Anotado (nº ${it.id}): ${nome}, a cada ${meses} meses. Próximo: ${br(prox)}.`;
    }
    return null;
  }

  /** Conta/boleto achado no e-mail vira prazo (sem duplicar). */
  function adicionarPrazo(nome, quandoISO, chave) {
    if (C.itens.some((x) => x.chave === chave)) return null;
    return novo({ tipo: 'prazo', quando: quandoISO, texto: nome, chave });
  }
  return { tique, tiqueResumo, comando, resumo, naoPerturbe, adicionarPrazo };
}

module.exports = { criarCompromissos, lerQuando, linkAgenda };
