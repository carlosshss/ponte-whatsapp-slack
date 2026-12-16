'use strict';
// R25 — Hora única do assistente: America/Sao_Paulo, sem conversão dupla.
//
// Antes cada módulo tinha o seu "-3 horas" (ou nenhum: ia-orcamento virava o dia às 21h, e o prazo
// de um compromisso gravado em ISO/UTC às 22h caía no dia seguinte). Aqui tudo passa pelo Intl com
// o fuso de verdade, então uma eventual volta do horário de verão não exige mexer em nada.
//
// Convenção: "dia" é AAAA-MM-DD em São Paulo; "mes" é AAAA-MM; instantes são epoch (ms).

const FUSO = 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' });
const SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Converte epoch, Date, ISO ("2026-12-16T01:00:00Z") ou dia puro ("2026-12-16") em epoch. */
function instante(em) {
  if (em == null || em === '') return NaN;
  if (em instanceof Date) return em.getTime();
  if (typeof em === 'number') return em;
  const s = String(em).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return meioDia(s); // dia puro é dia de São Paulo, não meia-noite UTC
  // data e hora sem fuso ("2026-12-16T22:00") é hora de São Paulo, não a do processo (o proot roda em UTC)
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(s)) {
    const comoUtc = Date.parse(s.replace(' ', 'T') + 'Z');
    if (!Number.isFinite(comoUtc)) return NaN;
    const p = partesBrutas(comoUtc);
    const desvio = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo) - Math.floor(comoUtc / 1000) * 1000;
    return comoUtc - desvio;
  }
  return Date.parse(s);
}

function partesBrutas(t) {
  const o = {};
  for (const p of fmt.formatToParts(new Date(t))) o[p.type] = p.value;
  return { ano: +o.year, mes: +o.month, dia: +o.day, hora: +o.hour, minuto: +o.minute, segundo: +o.second, semana: SEMANA[o.weekday] };
}

/** Partes da data/hora em São Paulo. */
function partes(em = Date.now()) {
  const t = instante(em);
  if (!Number.isFinite(t)) return null;
  const o = {};
  for (const p of fmt.formatToParts(new Date(t))) o[p.type] = p.value;
  return { ano: +o.year, mes: +o.month, dia: +o.day, hora: +o.hour, minuto: +o.minute, segundo: +o.second, semana: SEMANA[o.weekday] };
}

const z = (n) => String(n).padStart(2, '0');
/** AAAA-MM-DD em São Paulo. Dia puro passa direto (já é um dia, não um instante). */
function dia(em = Date.now()) {
  if (typeof em === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(em.trim())) return em.trim();
  const p = partes(em);
  return p ? `${p.ano}-${z(p.mes)}-${z(p.dia)}` : null;
}
const mes = (em = Date.now()) => { const d = dia(em); return d ? d.slice(0, 7) : null; };
/** Minutos desde a meia-noite em São Paulo. */
const minutoDoDia = (em = Date.now()) => { const p = partes(em); return p ? p.hora * 60 + p.minuto : null; };

/** Epoch do meio-dia de um dia de São Paulo (âncora segura para somar dias). */
function meioDia(d) {
  const [a, m, di] = String(d).split('-').map(Number);
  return Date.UTC(a, m - 1, di, 15, 0, 0); // 12h em SP = 15h UTC (sem horário de verão); o Intl confere abaixo
}
/** Epoch da 00:00 de um dia de São Paulo, robusto a mudança de fuso. */
function inicioDoDia(d) {
  const [a, m, di] = String(d).split('-').map(Number);
  let t = Date.UTC(a, m - 1, di, 3, 0, 0);
  for (let i = 0; i < 3; i++) { const p = partes(t); const erro = (p.hora * 60 + p.minuto) + (dia(t) === d ? 0 : dia(t) < d ? -1440 : 1440); if (!erro) break; t -= erro * 60000; }
  return t;
}
function somarDias(d, n) { const t = new Date(meioDia(d)); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function diasEntre(de, ate) { return Math.round((meioDia(ate) - meioDia(de)) / 86400000); }
/** Dias do instante/dia `alvo` contados a partir de hoje em SP (negativo = passou). */
function diasAte(alvo, agora = Date.now()) { const d = dia(alvo); return d ? diasEntre(dia(agora), d) : null; }
function ultimoDiaDoMes(m) { const [a, mm] = m.split('-').map(Number); return `${m}-${z(new Date(Date.UTC(a, mm, 0)).getUTCDate())}`; }
function somarMeses(m, n) { const [a, mm] = m.split('-').map(Number); const t = new Date(Date.UTC(a, mm - 1 + n, 1)); return t.toISOString().slice(0, 7); }

/** "16/12 07:40" ou "16/12/2026 07:40" em São Paulo. */
function legivel(em, { ano = false, hora = true } = {}) {
  const p = partes(em);
  if (!p) return null;
  return `${z(p.dia)}/${z(p.mes)}${ano ? '/' + p.ano : ''}${hora ? ` ${z(p.hora)}:${z(p.minuto)}` : ''}`;
}
const diaBR = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : null);

const NOMES_SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const NOMES_MES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Período citado num pedido, em dias de São Paulo: { de, ate, rotulo, tipo }.
 * Sem período explícito → null (o chamador decide o padrão). Puro: não lê relógio fora de `agora`.
 */
function periodoDoTexto(texto, agora = Date.now()) {
  const t = norm(texto), hoje = dia(agora), m = mes(agora), sem = partes(agora).semana;
  const P = (de, ate, rotulo, tipo) => ({ de, ate, rotulo, tipo });
  let r;
  // R30: "até o próximo pagamento/salário": o fim depende das contas (fontes.resolverPeriodo)
  if (/\b(?:ate|antes)\s+(?:o |do )?(?:proximo )?(?:pagamento|salario)\b|\bno proximo pagamento\b/.test(t)) return { ...P(hoje, somarDias(hoje, 30), 'até o próximo pagamento', 'intervalo'), ateEvento: 'pagamento' };
  if (/\bdepois de amanha\b/.test(t)) { const d = somarDias(hoje, 2); return P(d, d, 'depois de amanhã', 'dia'); }
  if (/\bamanha\b/.test(t)) { const d = somarDias(hoje, 1); return P(d, d, 'amanhã', 'dia'); }
  if (/\bontem\b/.test(t)) { const d = somarDias(hoje, -1); return P(d, d, 'ontem', 'dia'); }
  if (/\b(?:proxim[oa]s?|nos proximos|nas proximas)\s+(\d{1,2})\s+dias\b/.test(t)) { const n = +t.match(/(\d{1,2})\s+dias/)[1]; return P(hoje, somarDias(hoje, n), `próximos ${n} dias`, 'intervalo'); }
  if (/\bultim[oa]s?\s+(\d{1,2})\s+dias\b/.test(t)) { const n = +t.match(/(\d{1,2})\s+dias/)[1]; return P(somarDias(hoje, -n), hoje, `últimos ${n} dias`, 'intervalo'); }
  if (/\b(?:semana que vem|proxima semana)\b/.test(t)) { const seg = somarDias(hoje, ((8 - sem) % 7) || 7); return P(seg, somarDias(seg, 6), 'semana que vem', 'semana'); }
  if (/\bsemana passada\b/.test(t)) { const seg = somarDias(hoje, -(((sem + 6) % 7) + 7)); return P(seg, somarDias(seg, 6), 'semana passada', 'semana'); }
  if (/\b(?:esta|essa|nesta|nessa) semana\b|\bda semana\b|\bna semana\b|\bsemana\b/.test(t)) { const seg = somarDias(hoje, -((sem + 6) % 7)); return P(seg, somarDias(seg, 6), 'esta semana', 'semana'); } // R27: segunda a domingo ("quanto gastei essa semana" conta desde segunda)
  if (/\b(?:mes que vem|proximo mes)\b/.test(t)) { const n = somarMeses(m, 1); return P(`${n}-01`, ultimoDiaDoMes(n), 'próximo mês', 'mes'); }
  if (/\b(?:mes passado|ultimo mes|mes anterior)\b/.test(t)) { const n = somarMeses(m, -1); return P(`${n}-01`, ultimoDiaDoMes(n), 'mês passado', 'mes'); }
  // "Marco" (nome, com maiúscula e sem ç) não é março: "mensagem do Marco?"
  if ((r = t.match(new RegExp(`\\b(?:em |de |no mes de )?(${NOMES_MES.join('|')})\\b`))) && !(r[1] === 'marco' && /\bMarco\b/.test(String(texto)))) {
    const i = NOMES_MES.indexOf(r[1]) + 1, ano = +m.slice(0, 4), alvo = `${i <= +m.slice(5) - 6 ? ano + 1 : ano}-${z(i)}`;
    // R30: o mês dito pelo nome escolhe o PRÓXIMO; `anterior` é o mesmo mês no passado (para fonte que só olha para trás: e-mails, gastos)
    const ant = alvo > m ? `${+alvo.slice(0, 4) - 1}-${alvo.slice(5)}` : alvo;
    return { ...P(`${alvo}-01`, ultimoDiaDoMes(alvo), NOMES_MES[i - 1].replace('marco', 'março'), 'mes'), nomeMes: true, anterior: { de: `${ant}-01`, ate: ultimoDiaDoMes(ant) } };
  }
  if (/\b(?:este|esse|neste|nesse) mes\b|\bdo mes\b|\bno mes\b/.test(t)) return P(`${m}-01`, ultimoDiaDoMes(m), 'este mês', 'mes');
  // "a segunda" sozinho é ordinal ("e a segunda?"), não dia da semana: exige "na/no/até…" ou "-feira".
  if ((r = t.match(new RegExp(`\\b(?:(?:na|no|nesta|neste|ate|proxima|proximo)\\s+(${NOMES_SEMANA.join('|')})|(segunda|terca|quarta|quinta|sexta)[- ]feira|(domingo|sabado))\\b`)))) {
    r[1] = r[1] || r[2] || r[3];
    const alvo = NOMES_SEMANA.indexOf(r[1]); const d = somarDias(hoje, ((alvo - sem + 7) % 7) || 7);
    const nome = r[1].replace('terca', 'terça').replace('sabado', 'sábado');
    // R30: "até sexta" é de hoje até sexta, não só a sexta
    if (new RegExp(`\\bate\\s+(?:a |o )?${r[1]}`).test(t)) return P(hoje, d, 'até ' + nome, 'intervalo');
    return P(d, d, nome, 'dia');
  }
  if ((r = t.match(/\b(?:dia )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/))) {
    let ano = r[3] ? +r[3] : +m.slice(0, 4); let d = `${ano}-${z(+r[2])}-${z(+r[1])}`;
    // sem ano, data mais de 2 meses no passado é do ano que vem ("5/1" dito em dezembro)
    if (!r[3] && d < somarDias(hoje, -60)) { ano += 1; d = `${ano}-${z(+r[2])}-${z(+r[1])}`; }
    const ok = +r[2] >= 1 && +r[2] <= 12 && +r[1] >= 1 && +r[1] <= +ultimoDiaDoMes(`${ano}-${z(+r[2])}`).slice(8);
    if (ok) return P(d, d, diaBR(d), 'dia');
  }
  if (/\bhoje\b|\bagora\b/.test(t)) return P(hoje, hoje, 'hoje', 'dia');
  return null;
}

/** O dia/instante `em` cai dentro do período? */
function noPeriodo(em, periodo) { const d = dia(em); return !!(d && periodo && d >= periodo.de && d <= periodo.ate); }

module.exports = { FUSO, instante, partes, dia, mes, minutoDoDia, inicioDoDia, somarDias, somarMeses, diasEntre, diasAte, ultimoDiaDoMes, legivel, diaBR, periodoDoTexto, noPeriodo };
