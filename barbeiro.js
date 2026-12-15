'use strict';
/**
 * Black Barber: entrar, ver horários, marcar e cancelar — pelo WhatsApp e pela rotina.
 *
 * Login sem senha: pede o código na API do site e LÊ o código na conversa "Black Barber"
 * do próprio WhatsApp do dono (a estação zap.js entrega as mensagens).
 *
 * O pagamento pelo site é opcional (o próprio site diz que dá para pagar na barbearia): marcar devolve o link
 * só para quem quiser adiantar. O início vai exatamente como a disponibilidade devolveu (ISO em UTC): montar a
 * hora sem fuso marcaria 3 horas antes.
 */
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

const BASE = 'https://appblackbarber.com';
const CHAT_BLACK = '263380900274311@lid';

// ---------------------------------------------------------------- pedido em linguagem natural
const DIAS_SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Uma letra de diferença ("fauly", "jaisom")? */
function quaseIgual(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i += 1;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
/** Nome completo do barbeiro citado no texto (por qualquer parte do nome), ou null. */
function acharBarbeiro(texto, nomes = []) {
  const ps = semAcento(texto).split(/[^a-z]+/).filter((x) => x.length >= 4);
  return nomes.find((n) => semAcento(n).split(' ').some((p) => p.length >= 4 && ps.includes(p)))
    || nomes.find((n) => ps.some((x) => quaseIgual(x, semAcento(n).split(' ')[0]))) || null;
}
const somaDias = (d, k) => { const r = new Date(d); r.setDate(r.getDate() + k); return r; };

/**
 * Lê um pedido solto sobre o corte. Devolve null quando não parece pedido de corte (conversa com contato,
 * compra de produto, frase comprida) ou { acao: 'marcar' | 'horarios' | 'cancelar', data, hora: 'HH:MM', servico: 'corte' | 'barba' | 'corte+barba', barbeiro, parte } (o que faltar vem null).
 * nomes = barbeiros conhecidos: "horário sexta com Fauli" vale mesmo sem a palavra cabelo.
 */
function lerPedidoNatural(texto, agora = new Date(), nomes = []) {
  const n = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[?!,;]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || n.split(' ').length > 18) return null;
  const barbeiro = acharBarbeiro(n, nomes);
  const comNome = barbeiro && /\b(horario\w*|vaga\w*|marc\w*|agend\w*)\b/.test(n) && !/\b(reuniao|consulta|medico|dentista|jantar|almoco)\b/.test(n);
  if (!comNome && !/\b(corte|cortar|cabelo|barba|barbeiro|barbearia|black ?barber)\b/.test(n)) return null;
  // falar COM alguém ou comprar produto não é marcar corte
  if (/\b(mensagem|manda|mande|envia|envie|fala com|fale com|pergunta|pergunte|avisa|avise|diz|diga|escreve|escreva|whatsapp|zap|comprar|comprei|shampoo|pomada|gel|tesoura|maquina|produto)\b/.test(n)) return null;
  let acao = null;
  if (/\b(cancel\w*|desmarc\w*)\b/.test(n)) acao = 'cancelar';
  else if (/\b(marc\w*|agend\w*|reserv\w*)\b/.test(n) || /\b(quero|queria|preciso|precisava|vou|bora)\b.*\b(cortar|corte)\b/.test(n)) acao = 'marcar';
  else if (/\b(horario\w*|vaga\w*|disponivel|disponibilidade|livre\w*)\b/.test(n)) acao = 'horarios';
  if (!acao && barbeiro && !/\b(paguei|gastei|custou|reais|r\$)/.test(n)) acao = 'horarios'; // "cabelo sexta com Fauli"
  if (!acao) return null;
  const temBarba = /\bbarba\b/.test(n), soBarba = temBarba && !/\bcabelo\b/.test(n) && (!/\bcort/.test(n) || /\bcort(e|ar) (d?a |minha )?barba\b/.test(n));
  const servico = soBarba ? 'barba' : temBarba ? 'corte+barba' : /\b(cabelo|cortar)\b/.test(n) ? 'corte' : null;

  const dia0 = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  let data = null, m;
  if (/\bdepois de amanha\b/.test(n)) data = somaDias(dia0, 2);
  else if (/\bamanha\b/.test(n)) data = somaDias(dia0, 1);
  else if (/\bhoje\b/.test(n)) data = dia0;
  else if ((m = n.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    const ano = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : agora.getFullYear();
    const d = new Date(ano, Number(m[2]) - 1, Number(m[1]));
    if (d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[1])) { data = d; if (!m[3] && data < dia0) data = new Date(ano + 1, d.getMonth(), d.getDate()); }
  } else if ((m = n.match(/\bdia (\d{1,2})\b(?!\/)/)) && Number(m[1]) >= 1 && Number(m[1]) <= 31) { // "sexta feira dia 18": vale o número
    data = new Date(agora.getFullYear(), agora.getMonth(), Number(m[1]));
    if (data < dia0) data = new Date(agora.getFullYear(), agora.getMonth() + 1, Number(m[1]));
    if (data.getDate() !== Number(m[1])) data = null;
  } else if ((m = n.match(/\b(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:\s*-?\s*feira)?\b/))) {
    const falta = (DIAS_SEMANA.indexOf(m[1]) - dia0.getDay() + 7) % 7 || 7; // "sexta" dita numa sexta = a próxima
    data = somaDias(dia0, falta);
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
  const pt = !hora && n.match(/\b(?:da|de|pela|a) (manha|tarde|noite)\b/);
  return { acao, data, hora: hh, servico, barbeiro, parte: pt ? pt[1] : null };
}

function criarBarbeiro({ base = __dirname, cfg = {}, estado = {}, salvarEstado = () => {}, whatsapp = null, log = () => {}, perguntar = null, agenda = null }) {
  const canal = new AsyncLocalStorage(); // pedido feito no grupo Meu: as enquetes saem lá, e não no número de avisos
  const perguntaAqui = () => canal.getStore() || perguntar;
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
    // consulta que falha por rede ou pelo servidor tenta de novo; marcar e cancelar nunca repetem sozinhos
    let r, t;
    for (let i = 0; ; i += 1) {
      const ultima = metodo !== 'GET' || i >= 2;
      try {
        r = await fetch(BASE + caminho, {
          method: metodo, signal: AbortSignal.timeout(25000),
          headers: { 'content-type': 'application/json', ...(comCookie && cookie ? { cookie } : {}) },
          body: corpo === undefined ? undefined : JSON.stringify(corpo),
        });
        t = await r.text();
        if (ultima || !(r.status >= 500)) break;
      } catch (e) { if (ultima) throw e; }
      await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
    }
    let j = null; try { j = JSON.parse(t); } catch { j = null; }
    if (!r.ok) { const e = new Error((j && (j.erro || j.mensagem || j.message)) || ('site respondeu ' + r.status)); e.status = r.status; e.codigo = j && j.codigo; throw e; }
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
  const disponibilidade = async (data, servicoId, barbeiroId = null) => {
    const j = await api('/api/cliente/disponibilidade?' + new URLSearchParams({ data, servicoId, ...(barbeiroId ? { barbeiroId } : {}) }).toString());
    return Array.isArray(j) ? j : (j.itens || []);
  };

  /**
   * Valor final deste horário para o dono. A disponibilidade só traz o preço de tabela; com plano o valor é outro
   * (ele tem o "Plano de Corte e Barba": R$ 0) e o site RECUSA a marcação se o valor enviado não for este.
   * bloqueio = regra do plano que faz cobrar por fora; a ponte mostra antes de perguntar.
   */
  async function valorFinal(x, servicoId) {
    const p = await api('/api/cliente/preco?' + new URLSearchParams({ servicoId, barbeiroId: x.barbeiroId, inicio: x.inicio }).toString());
    if (!p || !Number.isFinite(p.precoCentavos)) throw new Error('o site não informou o valor');
    return { ...x, precoCentavos: p.precoCentavos, nota: p.nota || '', bloqueio: p.bloqueio || '' };
  }

  /** Cria o agendamento. inicio = o texto da disponibilidade, sem mexer. Devolve { id, totalCentavos }. */
  async function marcar({ inicio, barbeiroId, servicoId, duracaoMin, precoCentavos, bloqueio }) {
    if (!inicio || !barbeiroId || !servicoId) throw new Error('faltou horário, barbeiro ou serviço');
    const jaTem = async () => { const ag = await agendamentos(); return (ag.proximos || []).find((a) => new Date(a.inicio).getTime() === new Date(inicio).getTime()) || null; };
    let j; try { j = await api('/api/cliente/agendamentos', {
      metodo: 'POST',
      corpo: {
        servicoId, servicosAdicionais: [], precoEsperadoCentavos: precoCentavos,
        duracaoEsperadaMin: duracaoMin, barbeiroId, inicio,
        semPreferencia: false, forcarAvulso: !!bloqueio, // igual ao site
      },
    }); } catch (e) {
      if (e.status >= 400 && e.status < 500) throw e;
      j = await jaTem().catch(() => null); if (!j) throw e; // a resposta se perdeu, mas o horário ficou marcado
    }
    if (!j || !j.id) j = await jaTem().catch(() => null);
    if (!j || !j.id) throw new Error('o site não confirmou a marcação');
    log('black barber: agendado ' + inicio + ' (id ' + j.id + ')');
    return { id: j.id, totalCentavos: precoCentavos };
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

  // ------------------------------------------------------------------ horários, sempre como o site mostra
  const corteDe = () => (estado.corte = estado.corte || {});
  const reais = (c) => 'R$ ' + (Number(c || 0) / 100).toFixed(2).replace('.', ',');
  const valorEscrito = (x) => (x.precoCentavos ? reais(x.precoCentavos) : 'sem custo') + (x.nota ? ', ' + x.nota.charAt(0).toLowerCase() + x.nota.slice(1) : '');
  const diaCurto = (d) => d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '') + ' ' + ddmm(d);
  const primeiroNome = (n) => String(n || '').split(' ')[0];
  const plural = (n) => n + (n === 1 ? ' horário' : ' horários');
  const proximoDe = (ag) => (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date()).sort((a, b) => new Date(a.inicio) - new Date(b.inicio))[0];

  /** Serviços do site (entra de novo se a sessão venceu) e guarda os nomes dos barbeiros para entender "com Fauli". */
  async function lerServicos() {
    const sv = await servicos().catch(async (e) => { if (e.status !== 401 && e.status !== 403) throw e; cookie = null; await entrar(); return servicos(); });
    const nomes = [...new Set(Object.values(nomesDe(sv)))];
    if (nomes.length && JSON.stringify(nomes) !== JSON.stringify(corteDe().nomes)) { corteDe().nomes = nomes; salvarEstado(); }
    return sv;
  }

  /** 'corte' | 'barba' | 'corte+barba' viram o serviço do site; sem pedido, vale o da rotina. */
  function servicoPedido(sv, tipo) {
    const n = (s) => semAcento(s.nome);
    if (tipo === 'corte+barba') return sv.servicos.find((s) => /corte/.test(n(s)) && /barba/.test(n(s))) || null;
    if (tipo === 'barba') return sv.servicos.find((s) => n(s) === 'barba') || null;
    if (tipo === 'corte') return sv.servicos.find((s) => n(s) === 'corte de cabelo') || servicoPorNome(sv, 'corte');
    return servicoPorNome(sv, rotina().servico);
  }

  /** Horários livres de um dia. Falha do site NÃO vira "sem horário": o erro sobe para quem chamou. */
  async function livresDe(d, servico, barbeiroId, nomes = {}) {
    const disp = await disponibilidade(iso(d), servico.id, barbeiroId);
    const lista = [];
    for (const it of disp) {
      if (barbeiroId && it.barbeiroId !== barbeiroId) continue;
      for (const h of it.horarios || []) {
        if (new Date(h) <= new Date()) continue;
        const esp = it.especiaisPorHorario && it.especiaisPorHorario[h];
        lista.push({
          inicio: h, hora: hhmm(h), barbeiroId: it.barbeiroId, barbeiro: it.nome || it.barbeiroNome || nomes[it.barbeiroId] || '',
          duracaoMin: (it.duracoesPorHorario && it.duracoesPorHorario[h]) || it.duracaoMin || servico.duracaoMin,
          precoCentavos: (esp && esp.precoCentavos) ?? it.precoCentavos ?? servico.precoCentavos,
        });
      }
    }
    return lista.sort((a, b) => a.hora.localeCompare(b.hora));
  }
  const semRepetir = (l) => l.filter((x, i) => l.findIndex((y) => y.hora === x.hora) === i);
  const naParte = (l, parte) => (!parte ? l : l.filter((x) => (parte === 'manha' ? x.hora < '12:00' : parte === 'tarde' ? x.hora >= '12:00' && x.hora < '18:00' : x.hora >= '18:00')));

  /** Mostra TODOS os horários; sequência longa de 10 em 10 min vira "08:30 a 10:40 (de 10 em 10 min)". */
  function porExtenso(l) {
    const hs = semRepetir(l).map((x) => x.hora), min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3)), o = [];
    for (let i = 0; i < hs.length;) {
      let j = i;
      while (j + 1 < hs.length && min(hs[j + 1]) - min(hs[j]) === 10) j += 1;
      if (j - i >= 3) { o.push(hs[i] + ' a ' + hs[j] + ' (de 10 em 10 min)'); i = j + 1; } else { o.push(hs[i]); i += 1; }
    }
    return o.join(', ');
  }

  /**
   * Enquete em que cada opção lembra o pedido inteiro (dia, serviço, barbeiro). Fica em estado.corte.toques,
   * então vale depois de reiniciar a ponte. Devolve false se não deu para mandar.
   */
  async function enquete(titulo, opcoes, nao) {
    if (!perguntaAqui()) return false;
    const C = corteDe(), agora = Date.now();
    const T = Object.fromEntries(Object.entries(C.toques || {}).filter(([, v]) => agora - v.em < 48 * 3600000));
    for (const o of opcoes) T[semAcento(o.texto)] = { ...o.pedido, em: agora };
    T[semAcento(nao)] = { fazer: 'nada', em: agora };
    C.toques = T; salvarEstado();
    return perguntaAqui()('✂️ ' + titulo, opcoes.map((o) => o.texto).concat([nao])).catch(() => false);
  }

  /** Toque numa enquete do corte. Devolve null se a opção não é daqui. Só "Sim, marcar ..." marca de verdade. */
  async function tocar(opcao) {
    const T = corteDe().toques || {}, k = semAcento(opcao), p = T[k];
    if (!p) return null;
    if (Date.now() - p.em > 48 * 3600000) { delete T[k]; salvarEstado(); return '✂️ Essa pergunta já venceu. Peça os horários de novo.'; }
    if (p.fazer === 'nada') return /^manter/.test(k) ? '👍 Ok, mantive o corte.' : '👍 Ok, não marquei nada.';
    if (p.fazer === 'cancelar') {
      delete T[k]; salvarEstado();
      try { await garantirSessao(); await cancelar(p.id); return '🗑️ Cancelei ' + quando(p.inicio) + '.'; } catch (e) { return naoConsegui(e).replace('Nada foi marcado', 'Nada foi cancelado'); }
    }
    const pedido = { ...p, data: p.dia ? new Date(p.dia + 'T00:00:00') : null };
    try {
      if (p.fazer !== 'marcar') return await fluxo(pedido);
      delete T[k]; salvarEstado(); // um toque, uma marcação
      return await marcarConferindo(pedido);
    } catch (e) { return naoConsegui(e); }
  }
  const naoConsegui = (e) => (e.status >= 400 && e.status < 500 ? '✂️ O site da Black Barber recusou: ' + String(e.message).replace(/[.\s]+$/, '') + '. Nada foi marcado.' : '✂️ Não consegui falar com o site da Black Barber agora (' + e.message + '). Confira no site antes de tentar de novo.');

  /** Confere de novo no site se a hora continua livre e pelo mesmo preço; só então marca. */
  async function marcarConferindo(p) {
    const sv = await lerServicos(), servico = sv.servicos.find((s) => s.id === p.servicoId);
    if (!servico) return '✂️ O site não tem mais esse serviço. Nada foi marcado.';
    const livre = (await livresDe(p.data, servico, p.barbeiroId, nomesDe(sv))).find((y) => y.hora === p.hora);
    if (!livre) return '✂️ ' + p.hora + ' de ' + diaCurto(p.data) + ' acabou de ser ocupado. Nada foi marcado.\n' + await fluxo({ ...p, hora: null });
    const x = await valorFinal(livre, servico.id);
    if (p.precoCentavos === undefined ? x.bloqueio : x.precoCentavos !== p.precoCentavos) return fluxo(p); // o preço mudou (ou o plano não cobre): pergunta de novo
    const r = await marcar({ ...x, servicoId: servico.id });
    sincronizarAgenda().catch((e) => log('! corte → agenda: ' + e.message)); // o que o robô marcou entra na agenda sozinho
    return '✅ Marcado: ' + servico.nome + ', ' + diaCurto(p.data) + ' às ' + x.hora + ' com ' + x.barbeiro + ' (' + valorEscrito(x) + ').' + (x.precoCentavos ? '\nVocê paga na barbearia ou, se quiser adiantar, aqui: ' + BASE + '/c/pagar-horario/' + r.id : '');
  }

  /** Vai do que já se sabe (dia, hora, barbeiro, serviço) até a confirmação, perguntando por toque só o que falta. */
  async function fluxo(p, antes = '') {
    const sv = await lerServicos(), nomes = nomesDe(sv);
    const servico = p.servicoId ? sv.servicos.find((s) => s.id === p.servicoId) : servicoPedido(sv, p.servico);
    if (!servico) return '✂️ O site não tem esse serviço agora.';
    let barbeiroId = p.barbeiroId || null;
    if (!barbeiroId && p.barbeiro) {
      barbeiroId = Object.keys(nomes).find((id) => nomes[id] === p.barbeiro) || null;
      if (!barbeiroId) return '✂️ Não achei ' + p.barbeiro + ' na Black Barber. Os barbeiros são: ' + Object.values(nomes).map(primeiroNome).join(', ') + '.';
    }
    const quem = barbeiroId ? ' com ' + primeiroNome(nomes[barbeiroId]) : '';
    const base = { servicoId: servico.id, barbeiroId, qualquer: !!p.qualquer, parte: p.parte || null };
    const cab = (antes ? antes + '\n' : '') + '✂️ *' + servico.nome + quem + '*';
    const dica = (ok) => (ok ? '\nToque na enquete.' : '\nPara marcar, mande: *corte marcar dd/mm HH:MM nome*' + (/barba/i.test(servico.nome) ? ' *barba*' : ''));

    if (!p.data) {
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      const dias = [];
      for (let i = 0; i < 9; i += 1) {
        const d = somaDias(hoje, i), n = semRepetir(naParte(await livresDe(d, servico, barbeiroId, nomes), p.parte)).length;
        if (n) dias.push({ d, n });
      }
      if (!dias.length) return cab + '\nNenhum horário livre nos próximos 9 dias.';
      const ok = await enquete('Que dia? ' + servico.nome + quem, dias.map(({ d, n }) => ({ texto: diaCurto(d) + quem + ' (' + plural(n) + ')', pedido: { ...base, dia: iso(d) } })), 'Nenhum desses dias');
      return cab + '\n' + dias.map(({ d, n }) => '• ' + diaCurto(d) + ': ' + plural(n)).join('\n') + dica(ok);
    }

    const quando1 = diaCurto(p.data), dia = iso(p.data);
    const livres = naParte(await livresDe(p.data, servico, barbeiroId, nomes), p.hora ? null : p.parte);
    if (!livres.length) return fluxo({ ...p, ...base, data: null, hora: null }, 'Sem horário livre em ' + quando1 + quem + (p.parte && !p.hora ? ' nessa parte do dia' : '') + '. Veja outros dias:');
    const opcaoHora = (x) => ({ texto: ddmm(p.data) + ' às ' + x.hora + ' com ' + primeiroNome(x.barbeiro), pedido: { ...base, barbeiroId: x.barbeiroId, dia, hora: x.hora } });

    if (p.hora) {
      const livre = livres.find((y) => y.hora === p.hora);
      if (livre) {
        const x = await valorFinal(livre, servico.id);
        const prox = await agendamentos().then(proximoDe).catch(() => null);
        const frase = servico.nome + ', ' + quando1 + ' às ' + x.hora + ' com ' + x.barbeiro + ', ' + valorEscrito(x);
        const ok = await enquete('Marcar ' + frase + '?', [{ texto: 'Sim, marcar ' + ddmm(p.data) + ' ' + x.hora + ' ' + primeiroNome(x.barbeiro) + ' (' + servico.nome + ')', pedido: { ...base, fazer: 'marcar', barbeiroId: x.barbeiroId, dia, hora: x.hora, precoCentavos: x.precoCentavos } }], 'Não marcar');
        return '✂️ ' + frase + '.' + (x.bloqueio ? '\n⚠️ Regra do plano: ' + x.bloqueio : '') + (prox ? '\n⚠️ Você já tem um horário em ' + quando(prox.inicio) + '. Este seria mais um.' : '') + (ok ? '\nToque na enquete para confirmar.' : '\nPara marcar, mande: *corte marcar ' + ddmm(p.data) + ' ' + x.hora + ' ' + primeiroNome(x.barbeiro) + (/barba/i.test(servico.nome) ? ' barba' : '') + '*');
      }
      const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
      const perto = semRepetir(livres).sort((a, b) => Math.abs(min(a.hora) - min(p.hora)) - Math.abs(min(b.hora) - min(p.hora))).slice(0, 6).sort((a, b) => a.hora.localeCompare(b.hora));
      const ok = await enquete(p.hora + ' não está livre. Serve um destes?', perto.map(opcaoHora), 'Nenhum desses horários');
      return cab + '\n' + p.hora + ' de ' + quando1 + ' não está livre. Mais perto: ' + perto.map((x) => x.hora).join(', ') + '.' + dica(ok);
    }

    const porBarbeiro = new Map();
    for (const x of livres) porBarbeiro.set(x.barbeiroId, [...(porBarbeiro.get(x.barbeiroId) || []), x]);
    const texto = cab + ' — ' + quando1 + '\n' + [...porBarbeiro.values()].map((l) => (barbeiroId ? '' : '*' + primeiroNome(l[0].barbeiro) + '*: ') + porExtenso(l)).join('\n');
    if (porBarbeiro.size > 1 && !barbeiroId && !p.qualquer) {
      const ok = await enquete('Com quem em ' + quando1 + '?', [...porBarbeiro.entries()].slice(0, 10).map(([id, l]) => ({ texto: ddmm(p.data) + ' com ' + primeiroNome(l[0].barbeiro) + ' (' + plural(l.length) + ')', pedido: { ...base, barbeiroId: id, dia } }))
        .concat([{ texto: ddmm(p.data) + ' com qualquer um', pedido: { ...base, qualquer: true, dia } }]), 'Nenhum deles');
      return texto + dica(ok);
    }
    const horas = semRepetir(livres).filter((x) => !p.de || (x.hora >= p.de && x.hora <= p.ate));
    let ok;
    if (horas.length <= 11) ok = await enquete('Que horário em ' + quando1 + quem + '?', horas.map(opcaoHora), 'Nenhum desses horários');
    else { // a enquete só aceita 12 opções: primeiro a faixa, depois a hora exata
      const n = Math.ceil(horas.length / 11), tam = Math.ceil(horas.length / n), faixas = [];
      for (let i = 0; i < horas.length; i += tam) faixas.push(horas.slice(i, i + tam));
      ok = await enquete('Que parte do dia em ' + quando1 + quem + '?', faixas.map((f) => ({ texto: ddmm(p.data) + quem + ', das ' + f[0].hora + ' às ' + f[f.length - 1].hora + ' (' + plural(f.length) + ')', pedido: { ...base, dia, de: f[0].hora, ate: f[f.length - 1].hora } })), 'Nenhum desses horários');
    }
    return (p.de ? cab + ' — ' + quando1 + '\n' + horas.map((x) => x.hora).join(', ') : texto) + dica(ok);
  }

  const lerData = (txt) => {
    const m = String(txt || '').match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
    if (!m) throw new Error('use dia/mês, ex.: 12/12');
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const d = new Date(Number(m[3]) || hoje.getFullYear(), Number(m[2]) - 1, Number(m[1]));
    if (!m[3] && d < hoje) d.setFullYear(d.getFullYear() + 1);
    return d;
  };

  /** Próximo agendamento e os dias com vaga. */
  async function resumo() {
    try {
      const prox = proximoDe(await agendamentos());
      const r = rotina();
      return await fluxo({}, '📌 ' + (prox ? 'Próximo: ' + quando(prox.inicio) + (prox.barbeiro && prox.barbeiro.nome ? ' com ' + primeiroNome(prox.barbeiro.nome) : '') + '.' : 'Nenhum horário marcado.')
        + (r.dias ? ' Rotina: a cada ' + r.dias + ' dias.' : ''));
    } catch (e) { return naoConsegui(e); }
  }

  async function horarios(dataTxt) {
    try { return await fluxo({ data: dataTxt ? lerData(dataTxt) : null }); } catch (e) { return naoConsegui(e); }
  }

  /** Comando digitado por inteiro ("corte marcar 18/12 14:20 Fauli barba"): marca direto. */
  async function marcarPorTexto(dataTxt, horaTxt, resto) {
    const sv = await lerServicos(), nomes = nomesDe(sv);
    const servico = servicoPedido(sv, /\bbarba\b/i.test(resto || '') ? 'corte+barba' : null);
    const nome = acharBarbeiro(resto, Object.values(nomes));
    const sobra = semAcento(resto).replace(/\b(com|o|a|e|corte|cabelo|barba)\b|[+*]/g, ' ').trim();
    if (sobra && !nome) return '✂️ Não achei "' + sobra + '" na Black Barber. Os barbeiros são: ' + Object.values(nomes).map(primeiroNome).join(', ') + '.';
    const data = lerData(dataTxt), hora = String(horaTxt).padStart(5, '0');
    const barbeiroId = nome ? Object.keys(nomes).find((id) => nomes[id] === nome) : null;
    const x = (await livresDe(data, servico, barbeiroId, nomes)).find((y) => y.hora === hora);
    if (!x) return fluxo({ data, hora, servicoId: servico.id, barbeiroId });
    return marcarConferindo({ data, hora, servicoId: servico.id, barbeiroId: x.barbeiroId });
  }

  /**
   * Todo horário futuro do site entra uma vez só na agenda do painel e no Google Agenda (com aviso 2 h antes);
   * se foi cancelado, sai de lá. Roda ao marcar, ao cancelar, de hora em hora e ao ligar.
   */
  async function sincronizarAgenda() {
    if (!agenda) return { novos: 0, removidos: 0 };
    const ag = await agendamentos();
    const futuros = (ag.proximos || []).filter((a) => a && a.id && new Date(a.inicio) > new Date());
    const C = corteDe(); C.naAgenda = C.naAgenda || {};
    let novos = 0, removidos = 0;
    for (const a of futuros) {
      const chave = 'barbearia:' + a.id;
      if (C.naAgenda[chave]) continue;
      const quem = a.barbeiro && a.barbeiro.nome ? primeiroNome(a.barbeiro.nome) : '';
      const nomeServico = (a.servico && (a.servico.nome || (typeof a.servico === 'string' ? a.servico : ''))) || 'Corte de cabelo';
      const r = await agenda.agendar({ chave, texto: nomeServico + ' na Black Barber' + (quem ? ' com ' + quem : ''), inicio: a.inicio, antes: 120 });
      if (r) { C.naAgenda[chave] = { inicio: new Date(a.inicio).toISOString(), em: Date.now() }; novos += 1; salvarEstado(); }
    }
    const vivos = new Set(futuros.map((a) => 'barbearia:' + a.id));
    for (const [chave, v] of Object.entries(C.naAgenda)) {
      if (vivos.has(chave) || !v.inicio || new Date(v.inicio) <= new Date()) continue; // já passou: fica no histórico
      await agenda.remover(chave); delete C.naAgenda[chave]; removidos += 1; salvarEstado();
    }
    return { novos, removidos };
  }

  async function cancelarProximo() {
    const ag = await agendamentos();
    const prox = (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date())[0];
    if (!prox) return 'Não há agendamento futuro para cancelar.';
    await cancelar(prox.id);
    sincronizarAgenda().catch((e) => log('! corte → agenda: ' + e.message));
    return '🗑️ Cancelei ' + quando(prox.inicio) + '.';
  }

  function textoRotina(dias) {
    const C = (estado.corte = estado.corte || {});
    const n = Number(dias);
    if (n === 0) { C.rotinaDias = 0; salvarEstado(); return '🔁 Rotina do corte desligada.'; }
    if (!n || n < 7 || n > 90) return 'Use "corte rotina 21" (entre 7 e 90 dias). Para desligar: "corte rotina 0".';
    C.rotinaDias = n;
    salvarEstado();
    return '🔁 Rotina ligada: a cada ' + n + ' dias eu te proponho um horário de ' + rotina().servico + ' e só marco se você tocar em Sim. Desligar: "corte rotina 0".';
  }

  /**
   * Rotina: se passou N dias desde o último corte (ou não há nada futuro),
   * propõe o primeiro horário livre (1 vez por dia). Nunca marca sozinha: espera o toque do dono.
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
    const C = corteDe(), hoje = iso(new Date());
    if (C.avisoRotina === hoje) return null;
    const sv = await lerServicos(), nomes = nomesDe(sv);
    const servico = servicoPorNome(sv, r.servico), nome = acharBarbeiro(r.barbeiro, Object.values(nomes));
    for (let i = 1; i <= 10; i += 1) {
      const d = somaDias(new Date(), i);
      const x = (await livresDe(d, servico, nome ? Object.keys(nomes).find((id) => nomes[id] === nome) : null, nomes))[0];
      if (!x) continue;
      // só propõe: quem marca é o toque do dono
      C.avisoRotina = hoje; salvarEstado();
      return '🔁 *Rotina do corte*: já faz ' + r.dias + ' dias.\n' + await fluxo({ data: d, hora: x.hora, servicoId: servico.id, barbeiroId: x.barbeiroId });
    }
    C.avisoRotina = hoje; salvarEstado();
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
      return '💳 Seu corte de ' + quando(prox.inicio) + ' ainda está PENDENTE de pagamento.\nPague na barbearia ou adiante aqui: https://appblackbarber.com/c/pagar-horario/' + prox.id;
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

  /** Pedido em linguagem natural: pergunta por enquete antes de marcar ou cancelar qualquer coisa. */
  async function pedidoNatural(p, agora = new Date()) {
    try {
      if (p.acao === 'cancelar') {
        const ag = await agendamentos();
        const futuros = (ag.proximos || []).filter((a) => new Date(a.inicio) > new Date()).sort((a, b) => new Date(a.inicio) - new Date(b.inicio));
        if (!futuros.length) return 'Não há agendamento futuro para cancelar.';
        const doDia = p.data ? futuros.filter((a) => iso(new Date(a.inicio)) === iso(p.data)) : futuros;
        if (!doDia.length) return '✂️ Não há corte marcado em ' + ddmm(p.data) + '. Marcado: ' + futuros.map((a) => quando(a.inicio)).join('; ') + '.';
        const prox = doDia[0];
        const ok = await enquete('Cancelar qual corte?', doDia.slice(0, 5).map((a) => ({ texto: 'Cancelar corte de ' + ddmm(new Date(a.inicio)) + ' ' + hhmm(a.inicio), pedido: { fazer: 'cancelar', id: a.id, inicio: a.inicio } })), 'Manter corte');
        return '✂️ Seu próximo corte é ' + quando(prox.inicio) + '. ' + (ok ? 'Toque na enquete para cancelar ou manter.' : 'Para cancelar mande *corte cancelar*.');
      }
      if (p.data && p.hora) {
        const [h, mi] = p.hora.split(':').map(Number);
        const alvo = new Date(p.data); alvo.setHours(h, mi, 0, 0);
        if (alvo <= agora) return '⏰ ' + ddmm(alvo) + ' às ' + p.hora + ' já passou. Diga outro dia e horário.';
      }
      return await fluxo(p);
    } catch (e) {
      return naoConsegui(e);
    }
  }

  /** Pedido já entendido pela IA do grupo Meu: { tipo: 'proximo'|'horarios'|'marcar'|'cancelar', data: 'AAAA-MM-DD', hora, barbeiro, servico, parte }. Só consulta e pergunta; quem marca é o toque. */
  async function pedirDoGrupo(a, perguntaNoGrupo = null) {
    const d = String(a.data || '').match(/^(\d{4})-(\d{2})-(\d{2})/), h = String(a.hora || '').match(/^(\d{1,2})(?::|h)?(\d{2})?$/), hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const data = d ? new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3])) : null;
    if (data && data < hoje) return '⏰ ' + ddmm(data) + ' já passou. Diga outro dia.';
    const ir = async () => {
      try {
        if (a.tipo === 'proximo') {
          const f = ((await agendamentos()).proximos || []).filter((x) => new Date(x.inicio) > new Date()).sort((x, y) => new Date(x.inicio) - new Date(y.inicio));
          return f.length ? '✂️ Marcado na Black Barber:\n' + f.map((x) => '• ' + quando(x.inicio) + (x.barbeiro && x.barbeiro.nome ? ' com ' + primeiroNome(x.barbeiro.nome) : '')).join('\n') : '✂️ Você não tem corte marcado.';
        }
        let barbeiro = null;
        if (a.barbeiro) { const nomes = [...new Set(Object.values(nomesDe(await lerServicos())))]; barbeiro = acharBarbeiro(a.barbeiro, nomes); if (!barbeiro) return '✂️ Não achei ' + String(a.barbeiro).slice(0, 30) + ' na Black Barber. Os barbeiros são: ' + nomes.map(primeiroNome).join(', ') + '.'; }
        return await pedidoNatural({ acao: a.tipo === 'cancelar' ? 'cancelar' : a.tipo === 'marcar' ? 'marcar' : 'horarios', data, hora: h ? h[1].padStart(2, '0') + ':' + (h[2] || '00') : null, barbeiro, servico: ['corte', 'barba', 'corte+barba'].includes(a.servico) ? a.servico : null, parte: ['manha', 'tarde', 'noite'].includes(a.parte) ? a.parte : null });
      } catch (e) { return naoConsegui(e); }
    };
    return perguntaNoGrupo ? canal.run(perguntaNoGrupo, ir) : ir();
  }
  const tocarEm = (opcao, perguntaNoGrupo) => (perguntaNoGrupo ? canal.run(perguntaNoGrupo, () => tocar(opcao)) : tocar(opcao));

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
    // "horário sexta com Fauli" (sem falar em cabelo): só dá para entender conhecendo os nomes dos barbeiros
    if (!corteDe().nomes && / com \w{4,}/.test(semAcento(original)) && /\b(horario\w*|agend\w*|marc\w*|cabelo|corte|barba)\b/.test(semAcento(original)) && original.length < 120) await lerServicos().catch(() => {});
    const natural = lerPedidoNatural(original, new Date(), corteDe().nomes || []);
    if (natural) return pedidoNatural(natural);
    return null;
  }

  return { entrar, servicos, agendamentos, disponibilidade, marcar, cancelar, telefone, CHAT_BLACK, comando, tocar: tocarEm, pedirDoGrupo, pedir: fluxo, resumo, rotinaDiaria, sincronizarAgenda, lembrete, rotina };
}


module.exports = { criarBarbeiro, CHAT_BLACK, lerPedidoNatural };
