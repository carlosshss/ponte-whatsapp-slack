'use strict';
/**
 * Compromissos do dono (parte 2): lembretes avulsos, mensagens agendadas, aniversários,
 * prazos fixos (DAS, IPVA, IPTU, licenciamento, CNH), manutenção da casa, "não perturbe"
 * e resumo diário. Tudo em estado.compromissos; comandos pelo grupo "Meu".
 *
 * Comandos (texto do grupo; o 1º argumento já vem sem acento/minúsculo, o 2º é o original):
 *   lembra <quando> <texto>            ex.: "lembra amanhã ligar pro contador" (só o dia: aviso de hora em hora
 *                                      até ele tocar em Já fiz, Mudar o dia ou Cancelar) ou "lembra amanhã 15h ..."
 *                                      (com horário: de hora em hora só até aquele horário)
 *   feito lembrete <nº> | muda lembrete <nº> <quando>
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
const { createHash } = require('node:crypto');

// Lembretes: de hora em hora, a partir das 9h (21h é o último aviso do dia quando não há horário).
const HORA = 3600000, PRIMEIRA_HORA = 9, ULTIMA_HORA = 21;
const FEITO = '✅ Já fiz', MUDAR = '📅 Mudar o dia', CANCELAR = '✖️ Cancelar lembrete';

const pad = (n) => String(n).padStart(2, '0');
const br = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}${d.getFullYear() !== new Date().getFullYear() ? '/' + d.getFullYear() : ''}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Lê "quando" no começo do texto. Devolve { data, temHora, resto } ou null. */
function lerQuando(t, agora = new Date()) {
  let s = t.trim(), data = new Date(agora), achou = false, temHora = false, relativo = false;
  let m;
  if ((m = s.match(/^(hoje|amanha|depois de amanha)\b\s*/))) {
    if (m[1] === 'amanha') data.setDate(data.getDate() + 1);
    else if (m[1] !== 'hoje') data.setDate(data.getDate() + 2);
    s = s.slice(m[0].length); achou = true;
  } else if ((m = s.match(/^(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*/))) {
    const ano = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : agora.getFullYear();
    data = new Date(ano, Number(m[2]) - 1, Number(m[1]));
    if (data.getMonth() !== Number(m[2]) - 1 || data.getDate() !== Number(m[1])) return null;
    if (!m[3] && data < new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())) data.setFullYear(ano + 1);
    s = s.slice(m[0].length); achou = true;
  } else if ((m = s.match(/^(?:na |no )?(?:(proxim[oa]) )?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?\b\s*/))) {
    const alvo = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'].indexOf(m[2]);
    const diferenca = (alvo - data.getDay() + 7) % 7;
    data.setDate(data.getDate() + (m[1] && diferenca === 0 ? 7 : diferenca));
    s = s.slice(m[0].length); achou = true;
  } else if ((m = s.match(/^(?:em|daqui\s+(?:a|ha)|dentro\s+de)\s+(?:(meia)\s+hora|(\d+|uma?|duas?|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta)\s*(min|minutos?|h|horas?|dias?))\b\s*/))) {
    const NUM = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30 };
    const n = m[1] ? 30 : (Number(m[2]) || NUM[m[2]]); if (m[1]) m[3] = 'min';
    if (m[3].startsWith('min')) data = new Date(agora.getTime() + n * 60000);
    else if (m[3].startsWith('h')) data = new Date(agora.getTime() + n * 3600000);
    else data.setDate(data.getDate() + n);
    temHora = relativo = !m[3].startsWith('dia');
    s = s.slice(m[0].length); achou = true;
  }
  // horário: no começo ("9h", "9:30", "às 9 horas", "9 e meia", "a 7h15") ou no fim do texto depois de "às" ("ligar pro dentista às 8 e meia da manhã"); "da tarde/noite" soma 12h
  const HORA_RE = '(\\d{1,2})(?:(?::|h)(\\d{2})?\\s*(?:h\\b|horas?\\b)?|\\s+horas?\\b|\\s+e\\s+(meia|quinze|trinta|quarenta e cinco|\\d{2})\\b|(?=\\s+da\\s+(?:manha|tarde|noite)\\b))(?:\\s+da\\s+(manha|tarde|noite))?';
  const pegarHora = (g) => {
    let h = Number(g[1]); const min = g[3] ? ({ meia: 30, quinze: 15, trinta: 30, 'quarenta e cinco': 45 }[g[3]] ?? Number(g[3])) : Number(g[2] || 0);
    if (g[4] && /^(tarde|noite)$/.test(g[4]) && h < 12) h += 12;
    if (h > 23 || min > 59) return false;
    data.setHours(h, min, 0, 0); temHora = true; return true;
  };
  let periodo = null, cortaFim = 0;
  if (achou && (m = s.match(/^de\s+(manha|tarde|noite)\b\s*/))) { periodo = m[1]; s = s.slice(m[0].length); } // "amanhã de manhã/de tarde ..."
  if (!temHora && (m = s.match(new RegExp('^(?:(?:as|às|a)\\s+)?' + HORA_RE + '\\s*')) || s.match(/^(?:as|às)\s+(\d{1,2})(?=\s+[a-zà-ú])()()()\s*/))) {
    if (!pegarHora(m)) return null;
    s = s.slice(m[0].length); achou = true;
  }
  if (!temHora && achou && (m = s.match(new RegExp('\\s(?:as|às)\\s+' + HORA_RE + '\\s*$')) || s.match(/\s(?:as|às)\s+(\d{1,2})()()()\s*$/))) {
    if (pegarHora(m)) { cortaFim = s.length - m.index; s = s.slice(0, m.index); }
  }
  if (!temHora && (periodo === 'tarde' || periodo === 'noite')) { data.setHours(periodo === 'tarde' ? 15 : 20, 0, 0, 0); temHora = true; }
  if (!achou || !Number.isFinite(data.getTime())) return null;
  if (!temHora) data.setHours(9, 0, 0, 0);
  return { data, temHora, relativo, resto: s.trim(), cortaFim };
}

function linkAgenda(titulo, data) {
  const f = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const fim = new Date(data.getTime() + 3600000);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(titulo)}&dates=${f(data)}/${f(fim)}`;
}

function criarCompromissos({ cfg, estado, salvarEstado, enviar, enviarContato, statusRemedio, gastosMes = null, criarEvento = null, sugerirParabens = null, duracao = null, rotas = null, previsao = null, log = () => {}, perguntar = null, moverEvento = null, apagarEvento = null, resolverAgendamento = null, agora: relogio = () => Date.now() }) {
  const C = (estado.compromissos = estado.compromissos || { itens: [], seq: 0 });
  C.itens = C.itens || [];

  const agendamentosEmEnvio = new Set();

  function retirarAgendamento(it) {
    if (agendamentosEmEnvio.has(it)) return { ok: false, texto: 'O envio está em andamento. Atualize a agenda para ver o resultado.' };
    const anterior = C.itens;
    C.itens = anterior.filter((i) => i !== it);
    try { salvarEstado(true); }
    catch {
      C.itens = anterior;
      return { ok: false, texto: 'Não consegui atualizar a agenda. Tente novamente.' };
    }
    return { ok: true, texto: it.envioIndeterminado ? 'Acompanhamento encerrado. Confira a conversa para saber se a mensagem saiu.' : 'Agendamento cancelado.' };
  }

  const agendaAutorizada = resolverAgendamento ? require('./autorizacoes-diretas').criarAutorizacoesDiretas({
    estado, salvarEstado, campo: 'autorizacoesAgendaCifradas', agora: relogio,
  }) : null;

  const OPCAO_CONFIRMA_AGENDA = '✅ Confirmar';
  const OPCAO_CANCELA_AGENDA = '❌ Cancelar';
  const acaoDoVotoAgenda = (opcao) => {
    const t = require('./util').normalizarOpcao(String(opcao || ''));
    return t === 'confirmar' ? 'confirmar' : t === 'cancelar' ? 'cancelar' : null;
  };

  function executarAgendamento(origem, codigo, acao) {
    if (!origem) return 'Confirme o agendamento no mesmo WhatsApp em que ele foi preparado.';
    if (acao === 'cancelar') return agendaAutorizada.cancelar(origem, codigo) ? 'Revisão cancelada.' : 'Revisão indisponível.';
    const p = agendaAutorizada.consumir(origem, codigo);
    if (!p || resolverAgendamento(p.acao.para) !== p.revisao || Date.parse(p.acao.quando) <= relogio()) {
      if (p) agendaAutorizada.concluir(p, 'recusada');
      return 'Revisão vencida, utilizada ou com destinatário alterado. Prepare outro agendamento.';
    }
    const it = novo({ ...p.acao, destinatario: p.revisao }, true);
    agendaAutorizada.concluir(p, 'atendida');
    return '📤 Mensagem agendada para ' + it.para + ' em ' + br(new Date(it.quando)) + ' às ' + hm(new Date(it.quando)) + '. Nº ' + it.id + '.';
  }

  function votarConfirmacaoAgendamento(opcao, idEnquete, origem) {
    if (!agendaAutorizada || !idEnquete || !origem) return undefined;
    let achado;
    try { achado = agendaAutorizada.porEnquete(origem, idEnquete); } catch { return 'Registro de agendamentos indisponível. Nada foi alterado.'; }
    if (!achado) return undefined;
    const acao = acaoDoVotoAgenda(opcao);
    if (achado.estado === 'indisponivel') return 'Registro de agendamentos indisponível. Nada foi alterado.';
    if (achado.estado === 'encerrada') return acao === 'cancelar' ? 'Revisão indisponível.' : 'Revisão vencida, utilizada ou com destinatário alterado. Prepare outro agendamento.';
    if (!acao) return true;
    try { return executarAgendamento(origem, achado.p.codigo, acao); } catch { return 'Registro de agendamentos indisponível. Nada foi alterado.'; }
  }

  function agendamento(texto, origem, responder = null) {
    if (!agendaAutorizada) return null;
    const bruto = String(texto || '').normalize('NFC').trim();
    const confirmar = /^(confirmar|cancelar) agendamento ([a-f0-9]{8})[.!?]?$/i.exec(bruto);
    if (confirmar) {
      return executarAgendamento(origem, confirmar[2].toLowerCase(), confirmar[1].toLowerCase());
    }
    const m = /^agendar\s+(?:para\s+)?(\S+)\s+(.+)$/i.exec(bruto);
    if (!m) return null;
    if (!origem) return 'Prepare o agendamento diretamente no grupo Meu ou no número de avisos.';
    const para = m[1].toLowerCase(), revisao = resolverAgendamento(para);
    if (!revisao) return 'Escolha um contato com permissão de resposta.';
    const quando = lerQuando(m[2].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), new Date(relogio()));
    if (!quando?.temHora || !quando.resto || quando.data.getTime() <= relogio() || quando.resto.length > 1500) {
      return 'Informe data, horário futuro e texto. Exemplo: *agendar loja amanhã 15:00 Olá!*';
    }
    const mensagem = bruto.slice(bruto.length - quando.resto.length - (quando.cortaFim || 0), bruto.length - (quando.cortaFim || 0));
    const acao = { tipo: 'agendada', quando: quando.data.toISOString(), temHora: true, para, texto: mensagem };
    const p = agendaAutorizada.solicitar(origem, acao, { descricao: 'Agendar mensagem para ' + para, revisao });
    const textoConfirmacao = 'Agendamento para *' + para + '* em ' + br(quando.data) + ' às ' + hm(quando.data) + '.\n' + mensagem +
      '\nConfirme com *confirmar agendamento ' + p.codigo + '* em até 5 minutos.';
    if (!responder || typeof responder.enquete !== 'function') return textoConfirmacao;
    return (async () => {
      try {
        const titulo = ('📤 Agendar para ' + para + ' em ' + br(quando.data) + ' às ' + hm(quando.data) + ': ' + mensagem).slice(0, 250);
        const id = await responder.enquete(titulo, [OPCAO_CONFIRMA_AGENDA, OPCAO_CANCELA_AGENDA]);
        if (id && agendaAutorizada.vincularEnquete(origem, p.codigo, id)) return true;
      } catch (e) { log(`! compromissos: enquete de agendamento: ${e.message}`); }
      return textoConfirmacao;
    })();
  }

  function minutosDoHorario(v) {
    if (Number.isInteger(v) && v >= 0 && v < 24) return v * 60;
    const m = /^(\d{1,2})(?:(?::|h)(\d{2}))?h?$/i.exec(String(v ?? ''));
    if (!m || Number(m[1]) >= 24 || Number(m[2] || 0) >= 60) return null;
    return Number(m[1]) * 60 + Number(m[2] || 0);
  }

  function lerSilencio() {
    const de = minutosDoHorario(C.silencio?.de), ate = minutosDoHorario(C.silencio?.ate);
    return de === null || ate === null || de === ate ? null : { de, ate };
  }

  function naoPerturbe() {
    const q = lerSilencio();
    if (!q) return false;
    const agora = new Date(relogio());
    const h = agora.getHours() * 60 + agora.getMinutes();
    return q.de > q.ate ? h >= q.de || h < q.ate : h >= q.de && h < q.ate;
  }

  const horarioDoDia = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);

  function silencioPainel() {
    const q = lerSilencio();
    return {
      ligado: !!q, ativo: naoPerturbe(), de: q ? horarioDoDia(q.de) : '', ate: q ? horarioDoDia(q.ate) : '',
      revisao: q ? q.de + ':' + q.ate : 'desligado',
    };
  }

  function mudarSilencio(ligado, inicio, fim) {
    const anterior = C.silencio;
    if (ligado) {
      const de = minutosDoHorario(inicio), ate = minutosDoHorario(fim);
      if (de === null || ate === null || de === ate) {
        return { ok: false, texto: 'Informe dois horários diferentes entre 00:00 e 23:59.' };
      }
      C.silencio = { de: horarioDoDia(de), ate: horarioDoDia(ate) };
    } else delete C.silencio;
    try { salvarEstado(true); }
    catch {
      if (anterior === undefined) delete C.silencio; else C.silencio = anterior;
      return { ok: false, texto: 'Não consegui gravar o horário de silêncio. Tente novamente.' };
    }
    const leitura = silencioPainel();
    return { ok: true, texto: leitura.ligado ? `🔕 Não perturbe das ${leitura.de} às ${leitura.ate}.` : '🔔 Não perturbe desligado.' };
  }

  function novo(item, imediato = false) {
    C.seq = (C.seq || 0) + 1;
    const it = { id: C.seq, criado: relogio(), avisados: [], ...item };
    C.itens.push(it);
    try { salvarEstado(imediato); } catch (e) { C.itens.pop(); C.seq--; throw e; }
    return it;
  }
  const descricao = (it) => {
    const d = new Date(it.quando);
    const q = it.temHora !== false && it.tipo !== 'prazo' && it.tipo !== 'aniversario' && it.tipo !== 'manutencao' ? ` ${hm(d)}` : '';
    const ic = { lembrete: '⏰', agendada: '📤', aniversario: '🎂', prazo: '📌', manutencao: '🛠️' }[it.tipo] || '•';
    return `${ic} ${br(d)}${q} — ${it.texto}${it.repete ? ` (repete ${it.repete})` : ''}`;
  };
  /** Lembrete só com o dia, que já começou e ainda espera a resposta dele. */
  const aberto = (it, agora = new Date(relogio())) => it.tipo === 'lembrete' && it.temHora === false && new Date(it.quando) <= agora;

  // ------------------------------------------------ lembretes: de hora em hora, com botões
  /** Está na hora de avisar? 'ultimo' = chegou o horário marcado; 'hora' = aviso de hora em hora; null = ainda não. */
  function vezDoLembrete(it, agora) {
    const d = new Date(it.quando), comHora = it.temHora !== false;
    if (comHora && d <= agora) return 'ultimo';
    if (it.soNaHora || it.repete) return !comHora && d <= agora ? 'ultimo' : null; // "em 30 min" e os que repetem: um aviso só
    if (diasAte(d, agora) > 0) return null;
    const h = agora.getHours();
    if (h < PRIMEIRA_HORA || (!comHora && h > ULTIMA_HORA)) return null;
    if (comHora && d - agora < 20 * 60000) return null; // o aviso do horário já está chegando
    // 30 s de folga: o relógio da ponte passa a cada minuto, sem cair sempre no segundo exato
    return agora.getTime() - (it.ultimoAviso || 0) >= HORA - 30000 ? 'hora' : null;
  }
  async function avisarLembrete(it, vez) {
    const d = new Date(it.quando), titulo = `⏰ ${it.texto.length > 170 ? it.texto.slice(0, 169) + '…' : it.texto}`;
    const nota = it.temHora === false || it.repete || it.soNaHora ? '' : vez === 'ultimo' ? `\nÉ agora, ${hm(d)}. Este é o último aviso.` : `\nMarcado para ${hm(d)}. Aviso de hora em hora até lá.`;
    if (perguntar) {
      let id = null;
      try { id = await perguntar(titulo + nota, [FEITO, MUDAR, CANCELAR]); } catch (e) { log(`! lembrete: ${e.message}`); }
      if (id) {
        C.toques = C.toques || {}; C.toques[id] = { id: it.id, quando: it.quando, em: relogio() };
        const ids = Object.keys(C.toques); for (const velho of ids.slice(0, Math.max(0, ids.length - 300))) delete C.toques[velho];
        return true;
      }
    }
    return dizer(`⏰ Lembrete: ${it.texto}${nota}${vez === 'ultimo' ? '' : `\nJá fez? Escreva *feito lembrete ${it.id}*`}`);
  }
  /** Sai da lista, mas fica guardado um tempo: ele ainda pode tocar em "Mudar o dia" num aviso antigo. */
  function encerrar(it) {
    C.itens = C.itens.filter((x) => x !== it);
    C.encerrados = [...(C.encerrados || []).filter((x) => x.id !== it.id), it].slice(-30);
    salvarEstado();
  }
  const lembretePorId = (id) => C.itens.find((x) => x.id === Number(id) && x.tipo === 'lembrete') || null;
  const encerradoPorId = (id) => (C.encerrados || []).find((x) => x.id === Number(id)) || null;

  function feito(id) {
    const it = lembretePorId(id);
    if (!it) return '👍 Esse lembrete já estava encerrado.';
    const p = proxima(it);
    if (p) { it.quando = p.toISOString(); delete it.ultimoAviso; salvarEstado(); } else encerrar(it);
    return `✅ Feito: ${it.texto}. Não aviso mais${p ? ` até ${br(p)}` : ''}.`;
  }
  function cancelarLembrete(id) {
    const it = lembretePorId(id);
    if (!it) return '👍 Esse lembrete já estava encerrado.';
    encerrar(it);
    return `✖️ Cancelei o lembrete: ${it.texto}.${it.eventoId ? ' Ele continua na sua agenda do Google.' : ''}`;
  }
  /** Novo dia (e novo horário, se vier um). Sem horário novo, fica como estava. */
  async function mudarLembrete(id, texto, { semHora = false, repete } = {}) {
    const it = lembretePorId(id) || encerradoPorId(id);
    if (!it) return '🤔 Não achei mais esse lembrete. Crie um novo.';
    const agora = new Date(relogio()), q = lerQuando(String(texto), agora);
    if (!q || q.resto) return '🤔 Não entendi o dia novo.';
    const antigo = new Date(it.quando), d = q.data;
    const comHora = !semHora && (q.temHora || it.temHora !== false);
    if (!q.temHora && comHora) d.setHours(antigo.getHours(), antigo.getMinutes(), 0, 0);
    if (comHora && d <= agora) return `🤔 ${br(d)} às ${hm(d)} já passou. Escolha outro dia.`;
    if (!comHora && diasAte(d, agora) < 0) return '🤔 Esse dia já passou. Escolha outro.';
    it.quando = d.toISOString(); it.temHora = comHora; it.soNaHora = q.relativo;
    if (repete !== undefined) it.repete = repete || null;
    if (it.repete) it.diaRecorrente = d.getDate();
    it.ultimoAviso = agora.getTime(); it.sairAvisado = false; it.avisados = [];
    C.encerrados = (C.encerrados || []).filter((x) => x !== it);
    if (!C.itens.includes(it)) C.itens.push(it);
    salvarEstado();
    let ag = '';
    if (it.eventoId && semHora) ag = ' O evento do Google Agenda mantém seu horário.';
    else if (it.eventoId && moverEvento) { try { await moverEvento(it.eventoId, d); ag = ' Mudei também no Google Agenda.'; } catch (e) { log(`! mover evento: ${e.message}`); ag = ' No Google Agenda não consegui mudar: ajuste por lá.'; } }
    return `📅 Mudado: ${it.texto}, ${br(d)}${comHora ? ` às ${hm(d)}` : ''}. ${comoAvisa(it)}${ag}`;
  }
  const tempoAntes = (min) => (min % 1440 === 0 ? `${min / 1440} dia(s)` : min % 60 === 0 ? `${min / 60} h` : `${min} min`);
  const comoAvisa = (it) => (it.repete ? 'Aviso uma vez por ocorrência.' : it.soNaHora ? 'Aviso na hora.' : it.temHora === false
    ? 'Aviso de hora em hora nesse dia, a partir das 9h, até você dizer que fez, mudar o dia ou cancelar.'
    : 'Aviso de hora em hora nesse dia, só até esse horário.');
  /** Toque num aviso de lembrete. null = a enquete não é daqui. { mudar } = quem chamou pergunta o dia novo. */
  function tocar(opcao, idEnquete) {
    const voto = idEnquete && C.toques && C.toques[idEnquete];
    if (!voto || ![FEITO, CANCELAR, MUDAR].includes(opcao)) return null;
    const it = lembretePorId(voto.id || voto);
    if (!it || (voto.quando && (voto.quando !== it.quando || relogio() - voto.em > 86400000)) || (!voto.quando && it.repete)) {
      return 'Esse aviso ficou antigo. Consulte *agenda* para ver os lembretes atuais.';
    }
    delete C.toques[idEnquete];
    salvarEstado();
    if (opcao === FEITO) return feito(it.id);
    if (opcao === CANCELAR) return cancelarLembrete(it.id);
    return { mudar: { id: it.id, texto: it.texto, revisao: revisao(it) } };
  }

  function revisao(it) {
    const dados = [it.id, it.quando, it.texto, it.temHora, it.repete, it.local];
    if (it.tipo === 'agendada') dados.push(it.para, it.destinatario, it.envioIndeterminado);
    return createHash('sha256').update(JSON.stringify(dados)).digest('hex');
  }

  function proxima(it) {
    const d = new Date(it.quando);
    if (it.repete === 'diario' || it.repete === 'semanal') {
      d.setDate(d.getDate() + (it.repete === 'diario' ? 1 : 7));
      if (d.getTime() <= relogio()) {
        const hoje = new Date(relogio());
        const passo = it.repete === 'diario' ? 1 : 7;
        d.setDate(d.getDate() + Math.floor(diasAte(hoje, d) / passo) * passo);
        if (d <= hoje) d.setDate(d.getDate() + passo);
      }
      return d;
    }
    const intervalo = /^meses:(\d+)$/.exec(it.repete || '');
    const meses = it.repete === 'anual' ? 12 : it.repete === 'mensal' ? 1 : Number(intervalo?.[1]);
    if (!Number.isSafeInteger(meses) || meses < 1 || meses > 1200) return null;
    const diaBase = it.diaRecorrente || d.getDate();
    it.diaRecorrente = diaBase;
    do {
      d.setDate(1);
      d.setMonth(d.getMonth() + meses);
      d.setDate(Math.min(diaBase, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    } while (d.getTime() <= relogio());
    return d;
  }

  const diasAte = (d, agora) => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())) / 86400000);

  async function dizer(texto, tipo) { try { return (await enviar(texto, tipo)) !== false; } catch (e) { log(`! compromissos: ${e.message}`); return false; } }

  let emTique = false; // um envio lento não pode deixar o minuto seguinte mandar o mesmo aviso de novo
  async function tique() {
    if (emTique) return;
    emTique = true;
    try { await passar(); } finally { emTique = false; }
  }
  async function passar() {
    const agora = new Date(relogio());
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
      if (it.tipo === 'lembrete' && it.antes && it.temHora !== false && it.antesDe !== it.quando && agora < d && d - agora <= it.antes * 60000) {
        if (await dizer(`⏰ Daqui a ${tempoAntes(Math.max(1, Math.round((d - agora) / 60000)))}: ${it.texto}, às ${hm(d)}.`)) { it.antesDe = it.quando; salvarEstado(); }
      }
      if (it.tipo === 'lembrete') {
        const vez = C.itens.includes(it) && vezDoLembrete(it, agora); // pode ter sido encerrado enquanto outro saía
        if (!vez || !(await avisarLembrete(it, vez))) continue;
        it.ultimoAviso = agora.getTime();
        if (vez === 'ultimo' && C.itens.includes(it) && it.quando === d.toISOString()) {
          const p = proxima(it);
          if (p) { it.quando = p.toISOString(); it.avisados = []; } else encerrar(it);
        }
        salvarEstado();
        continue;
      }
      if (it.tipo === 'agendada') {
        if (d > agora || it.envioIndeterminado || !C.itens.includes(it)) continue;
        if (resolverAgendamento && (!it.destinatario || resolverAgendamento(it.para) !== it.destinatario)) {
          it.envioIndeterminado = it.destinatario ? 'destinatário alterado' : 'destinatário não confirmado';
          try { salvarEstado(true); }
          catch { delete it.envioIndeterminado; continue; }
          await dizer('⚠️ O destinatário de uma mensagem agendada precisa de nova confirmação. Revise a agenda.');
          continue;
        }
        it.envioIndeterminado = 'envio iniciado';
        try { salvarEstado(true); }
        catch {
          delete it.envioIndeterminado;
          log('! mensagem agendada: não consegui gravar o início do envio');
          continue;
        }
        agendamentosEmEnvio.add(it);
        try {
          const aceito = await enviarContato(it.para, it.texto, it.destinatario);
          if (aceito === false) throw new Error('transporte indisponível');
          const anterior = C.itens;
          const estadoAnterior = { ...it };
          const p = proxima(it);
          if (p) { it.quando = p.toISOString(); it.avisados = []; delete it.envioIndeterminado; }
          else C.itens = C.itens.filter((x) => x !== it);
          try { salvarEstado(true); }
          catch (e) { C.itens = anterior; Object.assign(it, estadoAnterior); throw e; }
          await dizer('📤 Mensagem agendada aceita pelo WhatsApp para ' + it.para + '.');
        } catch (e) {
          log('! mensagem agendada: envio sem confirmação');
          await dizer('⚠️ Resultado da mensagem agendada para ' + it.para + ' desconhecido. Confira a conversa antes de tentar de novo.');
        } finally { agendamentosEmEnvio.delete(it); }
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
    if (!itens.length) return '📅 Nada marcado. Use: *lembra amanhã ligar pro contador*';
    const agora = new Date(relogio());
    return '📅 Marcado:\n' + itens.map((it) => `${it.id}. ${descricao(it)}${aberto(it, agora) ? ' 🔁 esperando você' : diasAte(new Date(it.quando), agora) < 0 ? ' ⚠️ já passou' : ''}`).join('\n') + '\n\nPara tirar: *apaga <nº>*';
  }

  function resumo() {
    const agora = new Date(relogio());
    const itens = C.itens.map((it) => ({ it, n: aberto(it, agora) ? 0 : diasAte(new Date(it.quando), agora) })).filter((x) => x.n >= 0 && x.n <= 7).sort((a, b) => a.n - b.n);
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

  async function criarLembrete(texto, q) {
    const it = novo({ tipo: 'lembrete', quando: q.data.toISOString(), temHora: q.temHora, soNaHora: q.relativo, ultimoAviso: relogio(), texto, repete: q.repete || null, diaRecorrente: q.repete ? q.data.getDate() : null });
    // com aviso antecipado pedido: avisa antes e na hora, sem a cobrança de hora em hora
    let antecipado = '';
    if (q.antes > 0 && q.temHora && !q.repete) {
      const em = new Date(q.data.getTime() - q.antes * 60000);
      it.soNaHora = true;
      if (em.getTime() > relogio()) { it.antes = q.antes; antecipado = `\n🔔 Aviso antes: ${tempoAntes(q.antes)} antes, ${br(em)} às ${hm(em)}.`; }
      else antecipado = '\n⚠️ O horário do aviso antecipado já passou; aviso só na hora.';
      salvarEstado();
    }
    if (!q.temHora || q.repete) return `✅ Combinado (nº ${it.id}): ${descricao(it)}\n${comoAvisa(it)}${antecipado}`;
    let ag = `Para pôr no Google Agenda: ${linkAgenda(texto, q.data)}`;
    if (criarEvento && q.temHora) {
      try { const ev = await criarEvento({ titulo: texto, inicio: q.data }); it.eventoId = ev.id; salvarEstado(); ag = `📆 Já está no seu Google Agenda: ${ev.link}`; }
      catch (e) { if (!/não configurado/.test(e.message)) ag = `(Google Agenda falhou: ${e.message}) ${ag}`; }
    }
    return `✅ Combinado (nº ${it.id}): ${descricao(it)}\n${comoAvisa(it)}${antecipado}\n${ag}`;
  }
  /** Pedido entendido pela IA do grupo Meu: { tipo, id, texto, data 'AAAA-MM-DD', hora 'HH:MM', umaVez }. Sempre devolve a resposta. */
  async function pedido(a) {
    if (a.tipo === 'listar') return lista();
    if (a.tipo !== 'criar' && !a.id) return `🤔 Não sei qual lembrete. ${lista()}`;
    if (a.tipo === 'feito') return feito(a.id);
    if (a.tipo === 'cancelar') return cancelarLembrete(a.id);
    const agora = new Date(relogio()), [y, m, d] = a.data ? a.data.split('-').map(Number) : [agora.getFullYear(), agora.getMonth() + 1, agora.getDate()];
    const data = new Date(y, m - 1, d, ...(a.hora ? a.hora.split(':').map(Number) : [9, 0]));
    if (data.getMonth() !== m - 1 || data.getDate() !== d) return '🤔 Essa data não existe. Me diga o dia de novo.';
    if (a.tipo === 'mudar') return a.data || a.hora ? mudarLembrete(a.id, `${a.data ? `${pad(d)}/${pad(m)}/${y}` : 'hoje'}${a.hora ? ' ' + a.hora : ''}`) : '🤔 Para que dia?';
    if (a.hora ? data <= agora : diasAte(data, agora) < 0) return `🤔 ${br(data)}${a.hora ? ` às ${a.hora}` : ''} já passou. Para quando é?`;
    if (a.antes > 0 && !a.hora) return '🤔 Para avisar antes eu preciso do horário. Que horas é?';
    return criarLembrete(a.texto, { data, temHora: !!a.hora, relativo: !!a.umaVez, antes: a.antes });
  }
  function lembreteNatural(texto) {
    const original = String(texto || '').normalize('NFC').trim().replace(/[?!.,;]+$/, '');
    const limpo = original.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const inicio = limpo.match(/^(?:(?:por favor,? )?(?:me lembra|me lembre|lembra|lembre)|(?:me avisa|me avise))\s+(?:de\s+)?/);
    if (!inicio || original.length > 360) return null;
    if (/\b(\d+|um|uma|duas|meia)\s*(h|hrs?|horas?|min|minutos?|dias?)\b.{0,12}\bantes\b/.test(limpo)) return null; // antecedência: a IA entende

    const HORAS = { uma: '1', duas: '2', dois: '2', tres: '3', quatro: '4', cinco: '5', seis: '6', sete: '7', oito: '8', nove: '9', dez: '10', onze: '11', doze: '12' };
    const numeraisDaHora = (x) => x.replace(/\b(as|às)\s+(uma|duas|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b(?=\s+(?:e\s+(?:meia|quinze|trinta)|da\s+(?:manha|manhã|tarde|noite)|horas?)|\s*$)/gi, (_t, a, n) => a + ' ' + (HORAS[n.toLowerCase().replace('ê', 'e')] || n).padEnd(n.length, ' '));
    const corpo = numeraisDaHora(limpo.slice(inicio[0].length));
    const intacto = numeraisDaHora(original.slice(inicio[0].length));
    const hoje = new Date(relogio());
    let q = lerQuando(corpo, hoje);
    let assunto = q?.resto ? intacto.slice(intacto.length - q.resto.length - (q.cortaFim || 0), intacto.length - (q.cortaFim || 0)).replace(/^de\s+/i, '') : '';
    if (!q) {
      const sufixo = /\s+(hoje|amanha|depois de amanha|(?:na |no )?(?:proxim[oa] )?(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:-feira)?|dia \d{1,2}\/\d{1,2}(?:\/\d{4})?|(?:em|daqui a|dentro de) (?:\d+|uma?|duas?|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta)\s*(?:min|minutos?|h|horas?|dias?)|(?:em|daqui a|dentro de) meia hora)(?:\s+(?:as\s+)?\d{1,2}(?::\d{2}|h\d{0,2}))?$/.exec(corpo);
      if (!sufixo) return null;
      q = lerQuando(sufixo[0], hoje);
      assunto = intacto.slice(0, sufixo.index).trim();
    }
    if (!q || !assunto) return null;
    if (q.temHora && q.data <= hoje) return 'Esse horário já passou. Informe outro dia ou horário.';
    if (!q.temHora && diasAte(q.data, hoje) < 0) return 'Esse dia já passou. Informe outra data.';
    return criarLembrete(assunto, q);
  }

  /** Compromisso que nasce fora (ex.: corte marcado no Black Barber): entra na agenda do painel e no Google Agenda, com aviso antes. Idempotente pela chave. */
  async function agendarExterno({ chave, texto, inicio, antes = 120 }) {
    const ja = C.itens.find((it) => it.chaveExterna === chave);
    if (ja) return { id: ja.id, novo: false };
    const d = new Date(inicio);
    if (!chave || !texto || !Number.isFinite(d.getTime()) || d.getTime() <= relogio()) return null;
    const antes0 = new Set(C.itens.map((it) => it.id));
    const msg = await criarLembrete(String(texto).slice(0, 120), { data: d, temHora: true, relativo: false, antes });
    const it = C.itens.find((x) => !antes0.has(x.id));
    if (!it) return null;
    it.chaveExterna = chave; salvarEstado();
    return { id: it.id, novo: true, msg };
  }
  /** Cancelou lá fora: tira da agenda do painel e do Google. */
  async function removerExterno(chave) {
    const it = C.itens.find((x) => x.chaveExterna === chave);
    return it ? comando('apaga ' + it.id) : null;
  }

  function agendaPainel() {
    return C.itens.filter((it) => Number.isFinite(new Date(it.quando).getTime()))
      .map((it) => {
        const q = new Date(it.quando);
        return {
          id: it.id, tipo: it.tipo, quando: it.quando, dia: dia(q), hora: it.temHora === false ? '' : hm(q),
          texto: it.texto, situacao: agendamentosEmEnvio.has(it) ? 'enviando' : it.envioIndeterminado || null, local: it.local || '', repete: it.repete || '', diaRecorrente: it.diaRecorrente || q.getDate(),
          temHora: it.temHora !== false, google: !!it.eventoId, revisao: revisao(it),
        };
      }).sort((a, b) => a.quando.localeCompare(b.quando));
  }

  async function acaoPainel(c) {
    const erro = (texto) => ({ ok: false, texto });
    const ok = (texto) => ({ ok: true, texto });
    if (c.acao === 'agendaSilencio') {
      if (c.revisao !== silencioPainel().revisao) return erro('O horário mudou. Atualize a agenda e confira novamente.');
      if (typeof c.ligado !== 'boolean') return erro('Escolha se o horário ficará ativo.');
      return mudarSilencio(c.ligado, c.de, c.ate);
    }
    if (c.acao === 'agendaRetirarEnvio') {
      const it = C.itens.find((i) => i.tipo === 'agendada' && i.id === Number(c.id));
      if (!it || revisao(it) !== c.revisao) return erro('O agendamento mudou. Atualize a agenda e confira novamente.');
      return retirarAgendamento(it);
    }
    const repete = c.repete === undefined ? undefined : String(c.repete);
    if (repete !== undefined && !['', 'diario', 'semanal', 'mensal', 'anual'].includes(repete)) return erro('Escolha uma frequência válida.');
    if (c.acao === 'agendaFeito' || c.acao === 'agendaCancelar' || c.acao === 'agendaMudar') {
      const it = lembretePorId(c.id);
      if (!it || revisao(it) !== c.revisao) return erro('O lembrete mudou. Atualize a agenda e revise o pedido.');
      if (c.acao === 'agendaFeito') return ok(feito(it.id));
      if (c.acao === 'agendaCancelar') return ok(cancelarLembrete(it.id));

      const q = lerDataPainel(c);
      if (!q) return erro('Informe um dia e, se quiser, um horário válidos.');
      const data = q.data;
      const destino = `${pad(data.getDate())}/${pad(data.getMonth() + 1)}/${data.getFullYear()}${q.temHora ? ' ' + hm(data) : ''}`;
      const resposta = await mudarLembrete(it.id, destino, { semHora: !q.temHora, repete });
      return resposta.startsWith('📅') ? ok(resposta) : erro(resposta);
    }
    if (c.acao !== 'agendaCriar') return erro('Ação de agenda indisponível.');
    const texto = String(c.texto || '').replace(/[\u0000-\u001f]/g, ' ').trim();
    if (!texto || texto.length > 180) return erro('Informe um lembrete de até 180 caracteres.');
    const q = lerDataPainel(c);
    if (!q) return erro('Informe um dia e, se quiser, um horário válidos.');
    const hoje = new Date(relogio());
    if (q.temHora ? q.data <= hoje : diasAte(q.data, hoje) < 0) return erro('Essa data ou horário já passou.');
    return ok(await criarLembrete(texto, { ...q, repete }));
  }

  function lerDataPainel(c) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(c.dia || ''));
    const hora = String(c.hora || '');
    if (!m || Number(m[1]) < 2000 || Number(m[1]) > 2100 || (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora))) return null;
    return lerQuando(`${m[3]}/${m[2]}/${m[1]}${hora ? ' ' + hora : ''}`, new Date(relogio()));
  }

  const marcados = () => C.itens.filter((i) => i.tipo === 'lembrete').map((i) => `${i.id} — ${br(new Date(i.quando))}${i.temHora !== false ? ' ' + hm(new Date(i.quando)) : ''} — ${i.texto}`).join('\n');

  /** Devolve a resposta (texto) ou null se não for comando de compromissos. */
  async function comando(t, bruto = t) {
    let m;
    const original = String(bruto || t).trim();
    const novoAgendamento = agendamento(original, null);
    if (novoAgendamento) return novoAgendamento;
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
      if (it.tipo === 'agendada') return retirarAgendamento(it).texto;
      if (it.tipo === 'lembrete') encerrar(it); else { C.itens = C.itens.filter((x) => x !== it); salvarEstado(); }
      // o evento que a própria ponte pôs no Google Agenda sai junto; se não der, avisa em vez de deixar escondido
      let ag = '';
      if (it.eventoId) {
        if (apagarEvento) { try { await apagarEvento(it.eventoId); ag = ' Tirei também do Google Agenda.'; } catch (e) { log(`! apagar evento: ${e.message}`); ag = ' Não consegui tirar do Google Agenda; ele continua lá.'; } }
        else ag = ' Ele continua na sua agenda do Google.';
      }
      return `🗑️ Removido: ${descricao(it)}${ag}`;
    }
    if ((m = t.match(/^nao perturbe\s+(?:das\s+)?(\d{1,2}(?:(?::|h)\d{2}|h)?)\s*(?:-|as|ate as|a)\s*(\d{1,2}(?:(?::|h)\d{2}|h)?)$/))) {
      return mudarSilencio(true, m[1], m[2]).texto;
    }
    if (/^nao perturbe\s*(off|desligar|desliga|nao)$/.test(t)) return mudarSilencio(false).texto;
    if (/^nao perturbe$/.test(t)) {
      const h = silencioPainel();
      return h.ligado ? `🔕 Programado das ${h.de} às ${h.ate}.${h.ativo ? ' O silêncio está ativo agora.' : ''}` :
        '🔔 Desligado. Para ligar, escreva *nao perturbe 22:30-07:00*.';
    }

    if ((m = t.match(/^(?:feito|feita|ja fiz)\s+(?:o\s+)?lembrete\s+(\d+)$/))) return feito(m[1]);
    if ((m = t.match(/^(?:muda|mudar|adia|adiar)\s+(?:o\s+)?lembrete\s+(\d+)\s+(?:para\s+|pra\s+|pro\s+)?(.+)$/))) return mudarLembrete(m[1], m[2]);
    if (!/\b(\d+|um|uma|duas|meia)\s*(h|hrs?|horas?|min|minutos?|dias?)\b.{0,12}\bantes\b/.test(t) && (m = t.match(/^(?:lembra|lembrar|me lembra|lembrete)\s+(?:de\s+)?(.+)$/))) {
      const q = lerQuando(m[1], new Date(relogio()));
      if (!q || !q.resto) return null;
      return criarLembrete(original.slice(t.length - q.resto.length - (q.cortaFim || 0), t.length - (q.cortaFim || 0)).replace(/^de\s+/i, ''), q);
    }
    if ((m = t.match(/^agendar\s+(?:para\s+)?(\S+)\s+(.+)$/))) {
      const q = lerQuando(m[2]);
      if (!q || !q.resto) return null;
      const resto = original.slice(t.length - q.resto.length - (q.cortaFim || 0), t.length - (q.cortaFim || 0));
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
  return { agendarExterno, removerExterno, tique, tiqueResumo, comando, resumo, naoPerturbe, adicionarPrazo, tocar, aberto, pedido, marcados, lembreteNatural, agendaPainel, silencioPainel, acaoPainel, agendamento, votarConfirmacaoAgendamento,
    vigente: (id, versao) => { const it = lembretePorId(id); return !!it && revisao(it) === versao; } };
}

module.exports = { criarCompromissos, lerQuando, linkAgenda };
