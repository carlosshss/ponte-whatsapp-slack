'use strict';
// Meta de calorias por dia, calculada no servidor (o painel e o WhatsApp usam a mesma conta).
//   gasto basal (Mifflin-St Jeor) × nível de atividade − déficit (leve 250, moderado 500)
// Limites de segurança: déficit de no máximo 25% do gasto; meta nunca abaixo de 1.500 kcal (homem) / 1.200 (mulher)
// nem abaixo do gasto basal. Só para 18 anos ou mais com IMC a partir de 18,5.
// Peso, altura e idade são dado pessoal: moram só em estado.bemestar.perfil. Nada daqui vai para o log.
//
// B = estado.bemestar. B.metaModo: 'auto' (recalcula quando o perfil muda), 'manual' (nunca é sobrescrita) ou '' (desligada).
// Meta antiga, sem metaModo, conta como digitada à mão.

const ATIVIDADES = { parado: ['Quase sem exercício', 1.2], leve: ['Leve, 1 a 3 dias por semana', 1.375], moderado: ['Moderada, 3 a 5 dias por semana', 1.55],
  alto: ['Alta, 6 a 7 dias por semana', 1.725], intenso: ['Muito alta, treino ou trabalho pesado', 1.9] };
const RITMOS = { leve: ['Leve', 250], moderado: ['Moderado', 500] };
const PISO = { m: 1500, f: 1200 };
const CAMPOS = { peso: 'peso', altura: 'altura', idade: 'idade', sexo: 'sexo', atividade: 'nível de atividade' };
const AVISO = 'É uma estimativa e não substitui nutricionista.';

const pad = (n) => String(n).padStart(2, '0');
const isoDia = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const milhar = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');
const decimal = (n) => String(n).replace('.', ',');
const numero = (v) => { const s = String(v).trim().replace(',', '.'); return /^\d{1,4}(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; };
const vazio = (v) => v === null || v === undefined || String(v).trim() === '';

/** Anos completos entre dois dias AAAA-MM-DD. */
function anosEntre(de, ate) {
  return Number(ate.slice(0, 4)) - Number(de.slice(0, 4)) - (ate.slice(5) < de.slice(5) ? 1 : 0);
}
/** Idade de hoje: pelo nascimento, ou pela idade informada mais os anos que passaram desde então. */
function idadeDe(perfil, hoje) {
  if (perfil.nascimento) return anosEntre(perfil.nascimento, hoje);
  return Number.isInteger(perfil.idade) ? perfil.idade + Math.max(0, anosEntre(perfil.idadeEm || hoje, hoje)) : null;
}
function lerNascimento(v, hoje) {
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/), i = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m && !i) return null;
  const [a, me, d] = m ? [m[3], m[2], m[1]].map(Number) : i.slice(1).map(Number);
  const data = new Date(a, me - 1, d);
  if (data.getFullYear() !== a || data.getMonth() !== me - 1 || data.getDate() !== d) return null;
  const iso = isoDia(data);
  return iso <= hoje && anosEntre(iso, hoje) <= 120 ? iso : null;
}

/**
 * Confere os campos que vieram e devolve o perfil já juntado ao que existia: { ok, perfil } ou { ok: false, texto }.
 * Campo ausente fica como estava; campo vazio apaga. `nascimento` aceita data ou idade.
 */
function juntarPerfil(atual, novo, agora = new Date()) {
  const p = { ...(atual || {}) }, hoje = isoDia(agora), erro = (texto) => ({ ok: false, texto });
  if (!novo || typeof novo !== 'object' || Array.isArray(novo)) return erro('Dados inválidos.');
  if ('peso' in novo) {
    if (vazio(novo.peso)) delete p.peso;
    else { const n = numero(novo.peso); if (!(n >= 30 && n <= 300)) return erro('Informe o peso em kg, entre 30 e 300. Ex.: 82,5'); p.peso = n; }
  }
  if ('altura' in novo) {
    if (vazio(novo.altura)) delete p.altura;
    else {
      let n = numero(novo.altura);
      if (n > 0 && n < 3) n = Math.round(n * 100); // 1,78 m
      if (!(n >= 120 && n <= 230)) return erro('Informe a altura em cm, entre 120 e 230. Ex.: 178');
      p.altura = Math.round(n);
    }
  }
  if ('nascimento' in novo) {
    delete p.nascimento; delete p.idade; delete p.idadeEm;
    if (!vazio(novo.nascimento)) {
      const s = String(novo.nascimento).trim();
      if (/^\d{1,3}$/.test(s) && Number(s) >= 1 && Number(s) <= 120) {
        // a mesma idade de antes não recomeça a contagem dos anos
        const antiga = atual && !atual.nascimento && idadeDe(atual, hoje) === Number(s);
        p.idade = antiga ? atual.idade : Number(s); p.idadeEm = antiga ? atual.idadeEm : hoje;
      }
      else { p.nascimento = lerNascimento(s, hoje); if (!p.nascimento) return erro('Informe a idade em anos ou o nascimento. Ex.: 40 ou 10/05/1986'); }
    }
  }
  for (const [k, validos, texto] of [['sexo', PISO, 'Escolha o sexo usado na conta.'], ['atividade', ATIVIDADES, 'Escolha o nível de atividade.'], ['ritmo', RITMOS, 'Escolha o ritmo: leve ou moderado.']]) {
    if (!(k in novo)) continue;
    if (vazio(novo[k])) delete p[k];
    else if (typeof novo[k] !== 'string' || !Object.hasOwn(validos, novo[k])) return erro(texto);
    else p[k] = novo[k];
  }
  return { ok: true, perfil: p };
}

/** A conta inteira, sem efeito nenhum. ok=false traz `motivo` ('faltam', 'idade' ou 'imc') e um `texto` para mostrar. */
function calcularMeta(perfil, agora = new Date()) {
  const p = perfil || {}, idade = idadeDe(p, isoDia(agora));
  const faltam = Object.keys(CAMPOS).filter((k) => (k === 'idade' ? idade === null : !p[k]));
  // a idade decide antes do resto: menor de 18 não recebe déficit nem o pedido de completar os dados
  if (idade !== null && idade < 18) return { ok: false, motivo: 'idade', texto: 'Esta conta é só para maiores de 18 anos. Antes disso o corpo ainda está crescendo: vale conversar com um pediatra ou nutricionista.' };
  const imc = p.peso && p.altura ? p.peso / (p.altura / 100) ** 2 : null;
  if (imc !== null && imc < 18.5) return { ok: false, motivo: 'imc', imc: Math.round(imc * 10) / 10, texto: 'Pelo peso e altura informados, comer menos não é indicado agora. Um nutricionista pode ajudar a montar um plano bom para você.' };
  if (faltam.length) return { ok: false, motivo: 'faltam', faltam, texto: 'Falta informar: ' + faltam.map((k) => CAMPOS[k]).join(', ') + '.' };
  const basal = Math.round(10 * p.peso + 6.25 * p.altura - 5 * idade + (p.sexo === 'm' ? 5 : -161));
  const gasto = Math.round(basal * ATIVIDADES[p.atividade][1]);
  const ritmo = p.ritmo || 'moderado', pedido = RITMOS[ritmo][1], teto = Math.floor(gasto * 0.25), minimo = PISO[p.sexo];
  const limites = [];
  let alvo = gasto - pedido;
  if (pedido > teto) { alvo = gasto - teto; limites.push('O corte foi limitado a 25% do seu gasto.'); }
  if (alvo < Math.max(minimo, basal)) {
    alvo = Math.max(minimo, basal);
    limites.push(alvo === minimo ? `A meta parou no mínimo seguro de ${milhar(minimo)} kcal.` : `A meta parou no seu gasto em repouso (${milhar(basal)} kcal): menos que isso não é seguro.`);
  }
  const meta = Math.ceil(alvo / 10) * 10; // arredonda para cima: nunca fura um limite
  if (meta >= gasto) limites.push('Com isso não sobra corte: aumentar a atividade ajuda mais do que comer menos.');
  return { ok: true, idade, imc: Math.round(imc * 10) / 10, basal, fator: ATIVIDADES[p.atividade][1], gasto, ritmo, deficitPedido: pedido, deficit: gasto - meta, meta, limites };
}

/** Frase da conta, igual no painel e no WhatsApp. */
function textoDaConta(c) {
  if (!c.ok) return c.texto;
  const corte = c.deficit > 0 ? ` − ${milhar(c.deficit)} de corte` : '';
  return [`Em repouso ${milhar(c.basal)} × ${decimal(c.fator)} de atividade = ${milhar(c.gasto)} kcal de gasto${corte}. Meta: ${milhar(c.meta)} kcal por dia.`, ...c.limites, AVISO].join(' ');
}

const modoDaMeta = (B) => (B.metaModo === 'auto' ? 'auto' : Number(B.metaKcal) > 0 ? 'manual' : '');
/** Só mexe na meta quando ela é automática. Faltando dado, fica como está; se deixou de ser seguro cortar, desliga. */
function recalcular(B, agora = new Date()) {
  const conta = calcularMeta(B.perfil, agora);
  if (B.metaModo !== 'auto') return { conta, mudou: false };
  const antes = Number(B.metaKcal) || 0;
  if (conta.ok) B.metaKcal = conta.meta;
  else if (conta.motivo !== 'faltam') B.metaKcal = 0;
  return { conta, mudou: antes !== (Number(B.metaKcal) || 0) };
}
function guardarPerfil(B, novo, agora = new Date()) {
  const r = juntarPerfil(B.perfil, novo, agora);
  if (!r.ok) return r;
  B.perfil = r.perfil;
  return { ok: true, ...recalcular(B, agora) };
}
/** Liga a meta automática. Faltando dado, fica combinada e a meta atual não muda até completar; sem segurança, não liga. */
function ligarAutomatica(B, agora = new Date()) {
  const conta = calcularMeta(B.perfil, agora);
  if (!conta.ok && conta.motivo !== 'faltam') { recalcular(B, agora); return { ok: false, conta }; }
  B.metaModo = 'auto';
  return { ok: true, ...recalcular(B, agora) };
}
function definirManual(B, kcal) { B.metaKcal = kcal; B.metaModo = kcal > 0 ? 'manual' : ''; }
const avisoMetaBaixa = (kcal) => (kcal > 0 && kcal < 1200 ? ' Abaixo de 1.200 kcal só com acompanhamento de um profissional.' : '');

/** Pedido do painel (POST /api/bemestar). Muda só B; quem chama grava o estado quando `gravar` vier. */
function acaoPainel(B, c, agora = new Date()) {
  const acao = c && typeof c === 'object' && typeof c.acao === 'string' ? c.acao : '';
  if (acao === 'calcular') {
    const r = juntarPerfil(B.perfil, c.perfil, agora);
    if (!r.ok) return r;
    const conta = calcularMeta(r.perfil, agora);
    return { ok: true, conta, texto: textoDaConta(conta) };
  }
  if (acao === 'automatica') {
    const r = guardarPerfil(B, c.perfil || {}, agora);
    if (!r.ok) return r;
    const a = ligarAutomatica(B, agora);
    const texto = a.conta.ok ? `Meta automática: ${milhar(a.conta.meta)} kcal por dia.` : a.ok ? 'Dados guardados. ' + a.conta.texto + ' A meta continua como estava.' : 'Dados guardados. ' + a.conta.texto;
    return { ok: true, gravar: true, conta: a.conta, texto };
  }
  if (acao === 'manual') {
    const kcal = /^\d{3,5}$/.test(String(c.kcal ?? '').trim().replace(/^(\d{1,2})\.(\d{3})$/, '$1$2')) ? Number(String(c.kcal).replace('.', '')) : NaN;
    if (!(kcal >= 800 && kcal <= 10000)) return { ok: false, texto: 'Digite uma meta entre 800 e 10.000 kcal.' };
    definirManual(B, kcal);
    return { ok: true, gravar: true, texto: `Meta: ${milhar(kcal)} kcal por dia.${avisoMetaBaixa(kcal)}` };
  }
  if (acao === 'desligar') { definirManual(B, 0); return { ok: true, gravar: true, texto: 'Meta de calorias desligada.' }; }
  return { ok: false, texto: 'Pedido inválido.' };
}

/** Números de hoje e dos últimos 14 dias para o painel. Dia sem registro vem null: é lacuna, não zero. */
function resumoPainel(estadoB, agora = new Date(), dias = 14) {
  const B = estadoB || {}, hoje = isoDia(agora), A = B.agua || {};
  const soma = (lista, campo) => lista.reduce((s, x) => s + (Number(x[campo]) || 0), 0);
  const refs = (d) => (B.refeicoes || []).filter((r) => r.dia === d), copos = (d) => (A.copos || []).filter((x) => x.dia === d);
  const serie = Array.from({ length: dias }, (_, i) => {
    const d = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - (dias - 1 - i))), r = refs(d), c = copos(d);
    return { dia: d, kcal: r.length ? soma(r, 'kcal') : null, aguaMl: c.length ? soma(c, 'ml') : null };
  });
  const p = B.perfil || {}, conta = calcularMeta(p, agora);
  return {
    kcal: soma(refs(hoje), 'kcal'), refeicoes: refs(hoje).length, metaKcal: Number(B.metaKcal) || 0, aguaMl: soma(copos(hoje), 'ml'), metaAguaMl: Number(A.metaMl || 0),
    metaModo: modoDaMeta(B), dias: serie,
    lista: refs(hoje).map((r) => ({ id: r.id, hora: r.hora || '', nome: String(r.desc || '').slice(0, 200), kcal: Number(r.kcal) || 0 })),
    perfil: { peso: p.peso ?? null, altura: p.altura ?? null, nascimento: p.nascimento || null, idade: idadeDe(p, hoje), sexo: p.sexo || '', atividade: p.atividade || '', ritmo: p.ritmo || 'moderado' },
    conta: Object.keys(p).length ? { ok: conta.ok, texto: textoDaConta(conta) } : null,
  };
}

// ---------- WhatsApp ----------
const ATIVIDADE_DITA = { parado: 'parado', parada: 'parado', sedentario: 'parado', sedentaria: 'parado', leve: 'leve', moderado: 'moderado', moderada: 'moderado', media: 'moderado', alto: 'alto', alta: 'alto', intenso: 'intenso', intensa: 'intenso' };
const COMO = { peso: '*meu peso 82*', altura: '*minha altura 178*', idade: '*minha idade 40*', sexo: '*sexo masculino* ou *sexo feminino*', atividade: '*atividade parada*, *leve*, *moderada*, *alta* ou *intensa*' };
/** "meu peso 82", "minha altura 1,78"...: devolve o campo do perfil ou null. `t` vem sem acento e em minúsculas. */
function lerFrase(t) {
  let m;
  if ((m = t.match(/^(?:o )?meu peso(?: agora| hoje)?(?: e| eh|:)?\s+(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:kg|quilos?|kilos?)?$/))) return { peso: m[1] };
  if ((m = t.match(/^(?:a )?minha altura(?: e| eh|:)?\s+(\d{3}|[12][.,]\d{1,2})\s*(?:cm|m|metros?|centimetros?)?$/))) return { altura: m[1] };
  if ((m = t.match(/^(?:a )?minha idade(?: e| eh|:)?\s+(\d{1,3})(?:\s*anos)?$/))) return { nascimento: m[1] };
  if ((m = t.match(/^(?:meu nascimento|minha data de nascimento)(?: e| eh|:)?\s+(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})$/))) return { nascimento: m[1] };
  if ((m = t.match(/^(?:meu )?sexo(?: e| eh|:)?\s+(masculino|feminino|homem|mulher)$/))) return { sexo: /^(m|h)/.test(m[1]) && m[1] !== 'mulher' ? 'm' : 'f' };
  if ((m = t.match(/^(?:minha |nivel de )?atividade(?: fisica)?(?: e| eh|:)?\s+(\w+)$/)) && Object.hasOwn(ATIVIDADE_DITA, m[1])) return { atividade: ATIVIDADE_DITA[m[1]] };
  if ((m = t.match(/^deficit\s+(leve|moderado)$/))) return { ritmo: m[1] };
  return null;
}
const pedirFaltas = (conta) => 'Falta: ' + conta.faltam.map((k) => COMO[k]).join('; ') + '.';
/** Comandos de perfil e meta automática. null = não é daqui. */
function comandoMeta(B, t, agora = new Date()) {
  if (/^meta (?:de )?calorias automatica$/.test(t)) {
    const r = ligarAutomatica(B, agora);
    if (r.conta.ok) return '🎯 Meta automática ligada. ' + textoDaConta(r.conta);
    return r.ok ? '🎯 Meta automática combinada. A meta atual fica como está até eu ter tudo. ' + pedirFaltas(r.conta) : '🎯 ' + r.conta.texto;
  }
  const campo = lerFrase(t);
  if (!campo) return null;
  const r = guardarPerfil(B, campo, agora);
  if (!r.ok) return '🎯 ' + r.texto;
  if (B.metaModo === 'auto') return r.conta.ok ? '✅ Anotado. ' + textoDaConta(r.conta) : '✅ Anotado. ' + (r.conta.motivo === 'faltam' ? pedirFaltas(r.conta) : r.conta.texto);
  return '✅ Anotado. ' + (Number(B.metaKcal) > 0 ? 'Sua meta digitada não mudou. ' : '') + 'Para eu calcular a meta: *meta calorias automática*.';
}

module.exports = { ATIVIDADES, RITMOS, calcularMeta, juntarPerfil, textoDaConta, recalcular, guardarPerfil, ligarAutomatica, definirManual, avisoMetaBaixa, acaoPainel, resumoPainel, comandoMeta, idadeDe };
