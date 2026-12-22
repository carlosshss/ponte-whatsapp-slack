'use strict';
// Refeições de sempre: olha só o histórico registrado e diz o prato que se repete no café, no almoço e na janta. Função pura, sem IA.
//
// REGRA (usa os últimos 28 dias, sem contar hoje; conta DIAS, não registros):
//   1. A refeição vem do texto ("almoço", "café da manhã", "janta") ou, sem isso, do horário: café 4h às 10h29, almoço 10h30 às 15h59, janta 18h às 23h59.
//   2. Dois pratos são o mesmo quando compartilham pelo menos 60% das palavras (sem acento, plural, números, medidas e ligações).
//   3. Há hábito quando o mesmo prato aparece em 3 dias ou mais E em mais da metade dos dias que têm aquela refeição anotada.
//      Primeiro olha só o mesmo dia da semana (ex.: as sextas); se não fechar, o grupo do dia: segunda a sexta ou fim de semana.
//   4. Pelo grupo, não pergunta se naquele dia da semana ele costuma comer outra coisa (2 registros ou mais, nenhum igual ao prato).
//   5. As calorias são a mediana das vezes em que comeu; o horário é a mediana dos horários (sem horário válido: 8h, 12h30 e 19h30).

const DIAS = 28, MINIMO = 3, PARECIDO = 0.6;
const REFEICOES = { cafe: { nome: 'Café da manhã', padrao: 480, de: 240, ate: 630 }, almoco: { nome: 'Almoço', padrao: 750, de: 630, ate: 960 }, janta: { nome: 'Janta', padrao: 1170, de: 1080, ate: 1440 } };
const VAZIAS = new Set(('a o as os e com de da do das dos no na nos nas em um uma uns umas eu comi almocei jantei tomei foi hoje ontem mais meu minha para pro pra manha almoco janta jantar ' +
  'desjejum prato foto colher colheres sopa concha conchas fatia fatias copo copos xicara xicaras unidade unidades un porcao porcoes pedaco pedacos g gr grama gramas kg ml litro pouco bastante grande pequeno pequena medio media').split(' '));

const simples = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const singular = (p) => (p.length > 3 && /(oes|aes)$/.test(p) ? p.slice(0, -3) + 'ao' : p.length > 3 && p.endsWith('s') ? p.slice(0, -1) : p);
const minutos = (h) => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})$/); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null; };
const hora = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const mediana = (xs) => { const o = [...xs].sort((a, b) => a - b); return o[Math.floor((o.length - 1) / 2)]; };

/** Texto do prato: a descrição, ou os itens quando a refeição veio de foto sem legenda. */
function textoDoPrato(r) {
  const d = String(r.desc || '').replace(/^\s*comi\s+/i, '').trim();
  return !d || /^foto do prato$/i.test(d) ? (r.itens || []).map((i) => i.nome).filter(Boolean).join(', ') : d;
}
const palavras = (texto) => new Set(simples(texto).split(/[^a-z]+/).filter((p) => p.length > 1 && !VAZIAS.has(p)).map(singular));
function semelhanca(a, b) {
  if (!a.size || !b.size) return 0;
  const comuns = [...a].filter((x) => b.has(x)).length;
  return comuns / (a.size + b.size - comuns);
}
/** 'cafe' | 'almoco' | 'janta' | null (lanche, madrugada). `ref` gravado no registro manda. */
function refeicaoDe(r) {
  if (Object.hasOwn(REFEICOES, r.ref || '')) return r.ref;
  const t = simples(r.desc);
  if (/\bcafe da manha\b|\bdesjejum\b/.test(t)) return 'cafe';
  if (/\balmoco\b|\balmocei\b/.test(t)) return 'almoco';
  if (/\bjanta(r)?\b|\bjantei\b/.test(t)) return 'janta';
  if (/\blanche(i)?\b/.test(t)) return null;
  const m = minutos(r.hora);
  return m === null ? null : Object.keys(REFEICOES).find((k) => m >= REFEICOES[k].de && m < REFEICOES[k].ate) || null;
}
const dataDe = (dia) => { const [a, m, d] = String(dia).split('-').map(Number); return new Date(a, m - 1, d, 12); };
const fimDeSemana = (dia) => [0, 6].includes(dataDe(dia).getDay());
const contaDias = (xs) => new Set(xs.map((x) => x.r.dia)).size;

function dominante(lista) {
  let melhor = null;
  for (const base of lista) {
    const iguais = lista.filter((x) => semelhanca(base.p, x.p) >= PARECIDO), dias = contaDias(iguais);
    if (!melhor || dias > melhor.dias) melhor = { iguais, dias };
  }
  return melhor && melhor.dias >= MINIMO && melhor.dias * 2 > contaDias(lista) ? melhor : null;
}

/** Prato de sempre daquela refeição naquele dia (AAAA-MM-DD), ou null. */
function refeicaoHabitual(refeicoes, dia, refeicao) {
  const alvo = dataDe(dia).getTime(), semana = dataDe(dia).getDay();
  const lista = (refeicoes || []).filter((r) => {
    const atras = Math.round((alvo - dataDe(r.dia).getTime()) / 86400000);
    return atras >= 1 && atras <= DIAS && Number(r.kcal) > 0 && refeicaoDe(r) === refeicao;
  }).map((r) => ({ r, p: palavras(textoDoPrato(r)) })).filter((x) => x.p.size);
  const doDia = lista.filter((x) => dataDe(x.r.dia).getDay() === semana);
  let achou = dominante(doDia);
  if (!achou) {
    achou = dominante(lista.filter((x) => fimDeSemana(x.r.dia) === fimDeSemana(dia)));
    if (achou && contaDias(doDia) >= 2 && !doDia.some((x) => achou.iguais.includes(x))) return null;
  }
  if (!achou) return null;
  const iguais = achou.iguais.map((x) => x.r).sort((a, b) => (a.dia + a.hora < b.dia + b.hora ? -1 : 1));
  const kcal = mediana(iguais.map((r) => r.kcal)), modelo = iguais.filter((r) => r.kcal === kcal).at(-1);
  const horarios = iguais.map((r) => minutos(r.hora)).filter((m) => m !== null && m >= REFEICOES[refeicao].de && m < REFEICOES[refeicao].ate);
  return { refeicao, nome: REFEICOES[refeicao].nome, desc: textoDoPrato(modelo).slice(0, 120), kcal, itens: modelo.itens || [], p: modelo.p || 0, c: modelo.c || 0, g: modelo.g || 0,
    minuto: horarios.length ? mediana(horarios) : REFEICOES[refeicao].padrao, hora: hora(horarios.length ? mediana(horarios) : REFEICOES[refeicao].padrao), vezes: achou.dias };
}

module.exports = { refeicaoHabitual, refeicaoDe, semelhanca, palavras, REFEICOES };
