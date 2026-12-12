'use strict';
/**
 * Black Barber: entrar, ver horários, marcar e cancelar — pelo WhatsApp e pela rotina.
 *
 * Login sem senha: pede o código na API do site e LÊ o código na conversa "Black Barber"
 * do próprio WhatsApp do dono (a estação zap.js entrega as mensagens).
 *
 * IMPORTANTE: o site cobra o pagamento depois de criar o agendamento (pagarAntes: true).
 * Então marcar devolve SEMPRE o link de pagamento — o dono precisa pagar para valer.
 */
const fs = require('fs');
const path = require('path');

const BASE = 'https://appblackbarber.com';
const CHAT_BLACK = '263380900274311@lid';

// ---------------------------------------------------------------- pedido em linguagem natural
const DIAS_SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const somaDias = (d, k) => { const r = new Date(d); r.setDate(r.getDate() + k); return r; };

/**
 * Lê um pedido solto sobre o corte. Devolve null quando não parece pedido de corte (conversa com contato,
 * compra de produto, frase comprida) ou { acao: 'marcar' | 'horarios' | 'cancelar', data: Date | null, hora: 'HH:MM' | null }.
 */
function lerPedidoNatural(texto, agora = new Date()) {
  const n = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[?!,;]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || n.split(' ').length > 14) return null;
  if (!/\b(corte|cortar|cabelo|barba|barbeiro|barbearia|black ?barber)\b/.test(n)) return null;
  // falar COM alguém ou comprar produto não é marcar corte
  if (/\b(mensagem|manda|mande|envia|envie|fala com|fale com|pergunta|pergunte|avisa|avise|diz|diga|escreve|escreva|whatsapp|zap|comprar|comprei|shampoo|pomada|gel|tesoura|maquina|produto)\b/.test(n)) return null;
  let acao = null;
  if (/\b(cancel\w*|desmarc\w*)\b/.test(n)) acao = 'cancelar';
  else if (/\b(marc\w*|agend\w*|reserv\w*)\b/.test(n) || /\b(quero|queria|preciso|precisava|vou|bora)\b.*\b(cortar|corte)\b/.test(n)) acao = 'marcar';
  else if (/\b(horario\w*|vaga\w*|disponivel|disponibilidade|livre\w*)\b/.test(n)) acao = 'horarios';
  if (!acao) return null;

  const dia0 = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  let data = null, m;
  if (/\bdepois de amanha\b/.test(n)) data = somaDias(dia0, 2);
  else if (/\bamanha\b/.test(n)) data = somaDias(dia0, 1);
  else if (/\bhoje\b/.test(n)) data = dia0;
  else if ((m = n.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    const ano = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : agora.getFullYear();
    const d = new Date(ano, Number(m[2]) - 1, Number(m[1]));
    if (d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[1])) { data = d; if (!m[3] && data < dia0) data = new Date(ano + 1, d.getMonth(), d.getDate()); }
  } else if ((m = n.match(/\b(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:\s*-?\s*feira)?\b/))) {
    const falta = (DIAS_SEMANA.indexOf(m[1]) - dia0.getDay() + 7) % 7 || 7; // "sexta" dita numa sexta = a próxima
    data = somaDias(dia0, falta);
  } else if ((m = n.match(/\bdia (\d{1,2})\b(?!\/)/))) {
    const dd = Number(m[1]);
    if (dd >= 1 && dd <= 31) { data = new Date(agora.getFullYear(), agora.getMonth(), dd); if (data < dia0) data = new Date(agora.getFullYear(), agora.getMonth() + 1, dd); }
  }

  let hora = null;
  if ((m = n.match(/\b(\d{1,2}):(\d{2})\b/))) hora = [Number(m[1]), Number(m[2])];
  else if ((m = n.match(/\b(\d{1,2})\s*(?:h|horas?)(?:\s*(\d{2}))?(?![a-z0-9])/))) hora = [Number(m[1]), Number(m[2] || 0)];
  else if ((m = n.match(/\bas (\d{1,2})\b(?!\s*(?:dias?|reais|\/))/))) hora = [Number(m[1]), 0];
  else if (/\bmeio dia\b/.test(n)) hora = [12, 0];
  if (hora) {
    const per = n.match(/\b(?:da|de|a) (manha|tarde|noite)\b/);
    if (per && per[1] !== 'manha' && hora[0] < 12) hora[0] += 12;
    if (hora[0] > 23 || hora[1] > 59) hora = null;
  }
  const hh = hora ? String(hora[0]).padStart(2, '0') + ':' + String(hora[1]).padStart(2, '0') : null;
  if (hora && !data && acao === 'marcar') { // só a hora: hoje se ainda não passou, senão amanhã
    const hoje = new Date(dia0); hoje.setHours(hora[0], hora[1], 0, 0);
    data = hoje > agora ? dia0 : somaDias(dia0, 1);
  }
  return { acao, data, hora: hh };
}

function criarBarbeiro({ base = __dirname, cfg = {}, estado = {}, salvarEstado = () => {}, whatsapp = null, log = () => {}, perguntar = null }) {
  const ARQ = path.join(base, 'barbeiro-sessao.json');
  let cookie = carregarCookie();

  function carregarCookie() {
    try {
      const j = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
      if (j && j.cookie && Date.now() - j.em < 20 * 24 * 3600000) return j.cookie;
    } catch { /* sem sessão salva */ }
    return null;
  }
  function salvarCookie(c) {
    try { fs.writeFileSync(ARQ, JSON.stringify({ cookie: c, em: Date.now() }), { mode: 0o600 }); } catch { /* segue */ }
  }

  const telefone = () => String((cfg.corte && cfg.corte.telefone) || cfg.corteTelefone || '47996941137');

  async function api(caminho, { metodo = 'GET', corpo, comCookie = true } = {}) {
    const r = await fetch(BASE + caminho, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(comCookie && cookie ? { cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch { j = null; }
    if (!r.ok) { const e = new Error((j && (j.mensagem || j.message)) || ('site respondeu ' + r.status)); e.status = r.status; e.codigo = j && j.codigo; throw e; }
    return j;
  }

  /** Pede o código no site e lê a mensagem "Seu código de acesso é *123456*" no WhatsApp. */
  async function entrar({ timeoutMs = 90000 } = {}) {
    if (!whatsapp) throw new Error('sem acesso ao WhatsApp para ler o código');
    const desde = Math.floor(Date.now() / 1000);
    await api('/api/auth/codigo', { metodo: 'POST', comCookie: false, corpo: { telefone: telefone(), area: 'cliente' } });
    const fim = Date.now() + timeoutMs;
    while (Date.now() < fim) {
      await new Promise((ok) => setTimeout(ok, 4000));
      const msgs = await whatsapp.mensagens(CHAT_BLACK, 4).catch(() => []);
      for (const m of msgs) {
        if (Number(m.ts) < desde - 3) continue;
        const achado = String(m.texto || '').match(/(\d{6})/);
        if (!achado) continue;
        const r = await fetch(BASE + '/api/auth/entrar', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ telefone: telefone(), codigo: achado[1], area: 'cliente' }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error((j && (j.mensagem || j.message)) || 'login recusado');
        const c = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((x) => x.split(';')[0]).join('; ');
        if (c) { cookie = c; salvarCookie(c); }
        log('black barber: entrou');
        return true;
      }
    }
    throw new Error('o código não chegou no WhatsApp a tempo');
  }

  async function garantirSessao() {
    if (!cookie) await entrar();
    try { return await api('/api/cliente/agendamentos'); }
    catch (e) { if (e.status === 401 || e.status === 403) { cookie = null; await entrar(); return api('/api/cliente/agendamentos'); } throw e; }
  }

  const servicos = async () => api('/api/cliente/servicos');
  const agendamentos = async () => (await garantirSessao());
  const disponibilidade = async (data, servicoId) => {
    const j = await api('/api/cliente/disponibilidade?' + new URLSearchParams({ data, servicoId }).toString());
    return Array.isArray(j) ? j : (j.itens || []);
  };

  /** Cria o agendamento. Devolve { id, totalCentavos, faltaPagar }. */
  async function marcar({ data, hora, barbeiroId, servicoId, duracaoMin, precoCentavos }) {
    const sv = await servicos();
    const servico = sv.servicos.find((s) => s.id === servicoId);
    if (!servico) throw new Error('serviço não encontrado');
    const faixa = String(hora || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!faixa) throw new Error('hora inválida (use HH:MM)');
    const inicio = data + 'T' + String(faixa[1]).padStart(2, '0') + ':' + faixa[2] + ':00';
    const j = await api('/api/cliente/agendamentos', {
      metodo: 'POST',
      corpo: {
        servicoId, servicosAdicionais: [], precoEsperadoCentavos: precoCentavos ?? servico.precoCentavos,
        duracaoEsperadaMin: duracaoMin ?? servico.duracaoMin, barbeiroId, inicio,
        semPreferencia: false, forcarAvulso: false,
      },
    });
    log('black barber: agendado ' + inicio + ' (id ' + j.id + ')');
    return { id: j.id, totalCentavos: precoCentavos ?? servico.precoCentavos, faltaPagar: !!j.precoCentavos };
  }

  async function cancelar(id) { return api('/api/cliente/agendamentos/' + id, { metodo: 'DELETE' }); }


  // ------------------------------------------------------------------ comandos e rotina
  const SERVICO_PADRAO = () => String((cfg.corte && cfg.corte.servico) || 'Corte de cabelo');
  const rotina = () => {
    const C = (estado.corte = estado.corte || {});
    return { dias: Number(C.rotinaDias || (cfg.corte && cfg.corte.rotinaDias) || 0), servico: C.servico || SERVICO_PADRAO(), barbeiro: C.barbeiro || (cfg.corte && cfg.corte.barbeiro) || '' };
  };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // data LOCAL (em UTC, depois das 21h já era amanhã)
  const ddmm = (d) => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
  const hhmm = (x) => new Date(x).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const quando = (x) => new Date(x).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  /** Mapa barbeiroId -> nome (a disponibilidade devolve só o id). */
  function nomesDe(sv) {
    const m = {};
    for (const s of sv.servicos || []) for (const b of s.barbeiros || []) m[b.id] = b.nome;
    return m;
  }

  function servicoPorNome(sv, nome) {
    const n = String(nome || '').toLowerCase();
    return sv.servicos.find((s) => s.nome.toLowerCase() === n) || sv.servicos.find((s) => s.nome.toLowerCase().includes(n)) || sv.servicos.find((s) => s.nome.toLowerCase().includes('corte')) || sv.servicos[0];
  }

  /** Próximo agendamento e horários livres de hoje/amanhã. */
  async function resumo() {
    const ag = await agendamentos();
    const prox = (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date())[0];
    const sv = await servicos();
    const nomes = nomesDe(sv);
    const servico = servicoPorNome(sv, rotina().servico);
    const linhas = ['✂️ *Black Barber*'];
    linhas.push(prox ? 'Próximo: ' + quando(prox.inicio) + ' — R$ ' + (prox.precoCentavos / 100).toFixed(2) + ' (' + prox.status + ')' : 'Nenhum agendamento marcado.');
    for (const d of [new Date(), new Date(Date.now() + 86400000)]) {
      const disp = await disponibilidade(iso(d), servico.id).catch(() => []);
      const partes = [];
      for (const it of disp) {
        const h = (it.horarios || []).map(hhmm);
        if (h.length) partes.push((nomes[it.barbeiroId] || (it.barbeiroId || '').slice(-4)) + ': ' + h.slice(0, 4).join(', ') + (h.length > 4 ? ' (+' + (h.length - 4) + ')' : ''));
      }
      if (partes.length) linhas.push(ddmm(d) + ' — ' + partes.join(' | '));
    }
    const r = rotina();
    if (r.dias) linhas.push('Rotina: a cada ' + r.dias + ' dias (' + r.servico + (r.barbeiro ? ', ' + r.barbeiro : '') + ').');
    else linhas.push('Rotina: desligada. Ligue com "corte rotina 21".');
    return linhas.join('\n');
  }

  async function horarios(dataTxt) {
    const sv = await servicos();
    const servico = servicoPorNome(sv, rotina().servico);
    const dias = [];
    if (dataTxt) {
      const m = String(dataTxt).match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
      if (!m) throw new Error('use dia/mês, ex.: 12/12');
      const ano = Number(m[3]) || new Date().getFullYear();
      dias.push(new Date(ano, Number(m[2]) - 1, Number(m[1])));
    } else {
      for (let i = 0; i < 3; i += 1) dias.push(new Date(Date.now() + i * 86400000));
    }
    const nomes = nomesDe(sv);
    const linhas = ['✂️ ' + servico.nome + ' — R$ ' + (servico.precoCentavos / 100).toFixed(2) + ' (' + servico.duracaoMin + ' min)'];
    for (const d of dias) {
      const disp = await disponibilidade(iso(d), servico.id).catch(() => []);
      const partes = [];
      for (const it of disp) {
        const h = (it.horarios || []).map(hhmm);
        if (h.length) partes.push((nomes[it.barbeiroId] || (it.barbeiroId || '').slice(-4)) + ': ' + h.slice(0, 5).join(', ') + (h.length > 5 ? ' (+' + (h.length - 5) + ')' : ''));
      }
      linhas.push(ddmm(d) + (partes.length ? ' — ' + partes.join(' | ') : ' — sem horário'));
    }
    linhas.push('Para marcar: "corte marcar 12/12 10:40 Tainan".');
    return linhas.join('\n');
  }

  /** Marca. Devolve texto (inclui o link de pagamento). */
  async function marcarPorTexto(dataTxt, horaTxt, nomeBarbeiro) {
    const m = String(dataTxt || '').match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
    if (!m) throw new Error('use dia/mês e hora, ex.: "corte marcar 12/12 10:40 Tainan"');
    const ano = Number(m[3]) || new Date().getFullYear();
    const d = new Date(ano, Number(m[2]) - 1, Number(m[1]));
    const sv = await servicos();
    const servico = servicoPorNome(sv, rotina().servico);
    const disp = await disponibilidade(iso(d), servico.id).catch(() => []);
    const alvoHora = String(horaTxt || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!alvoHora) throw new Error('hora inválida: use HH:MM');
    const querHora = String(alvoHora[1]).padStart(2, '0') + ':' + alvoHora[2];
    for (const it of disp) {
      if (nomeBarbeiro && !new RegExp(nomeBarbeiro, 'i').test(it.barbeiroNome || '')) continue;
      const achou = (it.horarios || []).find((h) => hhmm(h) === querHora);
      if (!achou) continue;
      const r = await marcar({ data: iso(d), hora: querHora, barbeiroId: it.barbeiroId, servicoId: servico.id, duracaoMin: it.duracaoMin || servico.duracaoMin, precoCentavos: it.precoCentavos || servico.precoCentavos });
      const link = 'https://appblackbarber.com/c/pagar-horario/' + r.id;
      return '✅ Marquei ' + ddmm(d) + ' às ' + querHora + ' com ' + (it.barbeiroNome || 'o barbeiro') + ' — R$ ' + ((it.precoCentavos || servico.precoCentavos) / 100).toFixed(2) + '\n💳 Falta pagar para confirmar: ' + link;
    }
    throw new Error('não achei ' + querHora + ' em ' + ddmm(d) + (nomeBarbeiro ? ' com ' + nomeBarbeiro : '') + '. Veja "corte horarios ' + ddmm(d) + '".');
  }

  async function cancelarProximo() {
    const ag = await agendamentos();
    const prox = (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date())[0];
    if (!prox) return 'Não há agendamento futuro para cancelar.';
    await cancelar(prox.id);
    return '🗑️ Cancelei ' + quando(prox.inicio) + '.';
  }

  function textoRotina(dias) {
    const C = (estado.corte = estado.corte || {});
    const n = Number(dias);
    if (n === 0) { C.rotinaDias = 0; salvarEstado(); return '🔁 Rotina do corte desligada.'; }
    if (!n || n < 7 || n > 90) return 'Use "corte rotina 21" (entre 7 e 90 dias). Para desligar: "corte rotina 0".';
    C.rotinaDias = n;
    salvarEstado();
    return '🔁 Rotina ligada: a cada ' + n + ' dias eu tento marcar ' + rotina().servico + '. Desligar: "corte rotina 0".';
  }

  /**
   * Rotina: se passou N dias desde o último corte (ou não há nada futuro),
   * marca o primeiro horário livre a partir de hoje e devolve o texto (com o link de pagamento).
   */
  async function rotinaDiaria() {
    const r = rotina();
    if (!r.dias) return null;
    const ag = await agendamentos();
    const futuros = (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date());
    if (futuros.length) return null; // já tem corte marcado: a rotina não mexe
    const passados = [...(ag.historico || []), ...(ag.anteriores || [])].filter((a) => new Date(a.inicio) < new Date());
    const ultimo = passados.sort((a, b) => String(b.inicio).localeCompare(String(a.inicio)))[0];
    if (ultimo && (Date.now() - new Date(ultimo.inicio).getTime()) / 86400000 < r.dias) return null; // ainda não venceu
    const sv = await servicos();
    const servico = servicoPorNome(sv, r.servico);
    for (let i = 1; i <= 10; i += 1) {
      const d = new Date(Date.now() + i * 86400000);
      const disp = await disponibilidade(iso(d), servico.id).catch(() => []);
      for (const it of disp) {
        if (r.barbeiro && !new RegExp(r.barbeiro, 'i').test(it.barbeiroNome || '')) continue;
        const h = (it.horarios || [])[0];
        if (!h) continue;
        const hora = hhmm(h);
        const res = await marcar({ data: iso(d), hora, barbeiroId: it.barbeiroId, servicoId: servico.id, duracaoMin: it.duracaoMin || servico.duracaoMin, precoCentavos: it.precoCentavos || servico.precoCentavos });
        return '🔁 *Rotina do corte*: marquei ' + ddmm(d) + ' às ' + hora + ' com ' + (it.barbeiroNome || 'o barbeiro') + ' — R$ ' + ((it.precoCentavos || servico.precoCentavos) / 100).toFixed(2) + '\n💳 Pague para confirmar: https://appblackbarber.com/c/pagar-horario/' + res.id;
      }
    }
    return '🔁 Rotina do corte: não achei horário nos próximos 10 dias.';
  }

  /** t vem normalizado (pontuação vira espaço); a data e a hora são lidas do texto original (bruto). */
  /**
   * Lembretes (1 por dia no máximo):
   *  -agendamento futuro pendente de pagamento;
   *  - corte vencido e nada marcado (para o dono agendar).
   */
  async function lembrete(agenda = null) {
    const C = (estado.corte = estado.corte || {});
    const hoje = iso(new Date());
    const ag = agenda || await agendamentos().catch(() => null);
    if (!ag) return null;
    const prox = (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date())[0];
    if (prox && String(prox.status).toUpperCase() === 'PENDENTE' && C.avisoPagamento !== hoje) {
      C.avisoPagamento = hoje; salvarEstado();
      return '💳 Seu corte de ' + quando(prox.inicio) + ' ainda está PENDENTE de pagamento.\nConfirme aqui: https://appblackbarber.com/c/pagar-horario/' + prox.id;
    }
    const r = rotina();
    if (!r.dias || prox) return null;
    const passados = [...(ag.historico || []), ...(ag.anteriores || [])].filter((a) => new Date(a.inicio) < new Date());
    const ultimo = passados.sort((a, b) => String(b.inicio).localeCompare(String(a.inicio)))[0];
    const dias = ultimo ? Math.floor((Date.now() - new Date(ultimo.inicio).getTime()) / 86400000) : null;
    if ((dias === null || dias >= r.dias) && C.avisoVencido !== hoje) {
      C.avisoVencido = hoje; salvarEstado();
      return '✂️ ' + (dias === null ? 'Não achei corte recente' : 'Faz ' + dias + ' dias do último corte') + ' e não tem nada marcado.\nMande *corte* que eu mostro os horários, ou *corte marcar dd/mm HH:MM*.';
    }
    return null;
  }

  /** Horários livres de um dia, sem repetir a hora (viram opções de enquete). */
  async function horariosLivres(d) {
    const sv = await servicos();
    const servico = servicoPorNome(sv, rotina().servico);
    const nomes = nomesDe(sv);
    const disp = await disponibilidade(iso(d), servico.id).catch(() => []);
    const vistos = new Set(), lista = [];
    for (const it of disp) {
      for (const h of it.horarios || []) {
        const hm = hhmm(h);
        if (vistos.has(hm)) continue;
        vistos.add(hm); lista.push({ hora: hm, barbeiro: nomes[it.barbeiroId] || '' });
      }
    }
    return lista.sort((a, b) => a.hora.localeCompare(b.hora));
  }

  /** Pedido em linguagem natural: pergunta por enquete antes de marcar ou cancelar qualquer coisa. */
  async function pedidoNatural(p, agora = new Date()) {
    const perg = async (titulo, opcoes) => (perguntar ? perguntar(titulo, opcoes).catch(() => false) : false);
    try {
      if (p.acao === 'cancelar') {
        const ag = await agendamentos();
        const prox = (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date())[0];
        if (!prox) return 'Não há agendamento futuro para cancelar.';
        const ok = await perg('✂️ Cancelar o corte de ' + quando(prox.inicio) + '?', ['Cancelar corte', 'Manter corte']);
        return '✂️ Seu próximo corte é ' + quando(prox.inicio) + '. ' + (ok ? 'Toque na enquete para cancelar ou manter.' : 'Para cancelar mande *corte cancelar*.');
      }
      if (p.data && p.hora) {
        const [h, mi] = p.hora.split(':').map(Number);
        const alvo = new Date(p.data); alvo.setHours(h, mi, 0, 0);
        if (alvo <= agora) return '⏰ ' + ddmm(alvo) + ' às ' + p.hora + ' já passou. Diga outro dia e horário.';
        if (p.acao === 'marcar') {
          const ok = await perg('✂️ Marcar ' + rotina().servico + ' ' + quando(alvo) + '?', ['Marcar corte ' + ddmm(alvo) + ' ' + p.hora, 'Não marcar corte']);
          return ok
            ? '✂️ Posso marcar ' + quando(alvo) + '? Toque na enquete para confirmar (o site cobra depois: eu mando o link de pagamento).'
            : '✂️ Para marcar ' + quando(alvo) + ' mande: *corte marcar ' + ddmm(alvo) + ' ' + p.hora + '*';
        }
        return horarios(ddmm(alvo));
      }
      if (p.data) { // só o dia: os horários livres viram opções de enquete
        const livres = await horariosLivres(p.data);
        if (!livres.length) return '✂️ ' + ddmm(p.data) + ' — sem horário livre. Tente outro dia.';
        const ok = await perg('✂️ Que horário em ' + ddmm(p.data) + '?', livres.slice(0, 11).map((x) => 'Marcar corte ' + ddmm(p.data) + ' ' + x.hora).concat(['Nenhum desses horários']));
        return ok ? '✂️ Mandei os horários livres de ' + ddmm(p.data) + ' numa enquete: toque no que quiser.' : horarios(ddmm(p.data));
      }
      return horarios(null); // sem dia: mostra os próximos e como marcar
    } catch (e) {
      return '✂️ Não consegui falar com o Black Barber agora: ' + e.message;
    }
  }

  async function comando(t, bruto = '') {
    if (!t) return null;
    let m2;
    const original = String(bruto || t).trim();
    if (/^(corte|black|cabelo)$/.test(t)) return resumo();
    if (/^(corte|black) horarios?(\s+\d{1,2}( \d{1,2})?( \d{4})?)?$/.test(t)) {
      const m = original.match(/(\d{1,2}\/\d{1,2}(?:\/\d{4})?)/);
      return horarios(m ? m[1] : null);
    }
    if (/^(corte|black) marcar\b/.test(t) && (m2 = original.match(/marcar\s+(\d{1,2}\/\d{1,2}(?:\/\d{4})?)\s+(\d{1,2}:\d{2})(?:\s+(.+))?$/i))) {
      return marcarPorTexto(m2[1], m2[2], m2[3]);
    }
    if (/^(corte|black) cancelar$/.test(t)) return cancelarProximo();
    if ((m2 = original.match(/^\s*(?:corte|black)\s+barbeiro\s+(.{2,40})$/i))) {
      const C = (estado.corte = estado.corte || {}); C.barbeiro = m2[1].trim(); salvarEstado();
      return '✂️ Barbeiro da rotina: ' + C.barbeiro;
    }
    if ((m2 = original.match(/^\s*(?:corte|black)\s+servico\s+(.{3,40})$/i))) {
      const C = (estado.corte = estado.corte || {}); C.servico = m2[1].trim(); salvarEstado();
      return '✂️ Serviço da rotina: ' + C.servico;
    }
    if ((m2 = t.match(/^(?:corte|black) rotina\s+(\d+)$/))) return textoRotina(m2[1]);
    const natural = lerPedidoNatural(original);
    if (natural) return pedidoNatural(natural);
    return null;
  }

  return { entrar, servicos, agendamentos, disponibilidade, marcar, cancelar, telefone, CHAT_BLACK, comando, resumo, rotinaDiaria, lembrete, rotina };
}


module.exports = { criarBarbeiro, CHAT_BLACK, lerPedidoNatural };
