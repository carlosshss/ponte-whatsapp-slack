'use strict';
// Folha de pagamento: o arquivo privado folha.json (fora do git, na pasta da Ponte, permissão 600) e as previsões feitas com ele.
// Sem o arquivo, ou com ele inválido, tudo segue como antes.
//
// CONTRATO com quem lê o Wiipo:
//   validar(dados) -> { ok, motivo }          formato e aritmética (proventos - descontos = líquido, em cada folha)
//   ler(base)      -> dados | null            null se ausente ou inválido
//   gravar(base, dados) -> { mudou }          atômica, 600; recusa (lança) dados inválidos e não regrava o que já está igual
//   base = a pasta da Ponte. A Ponte relê sozinha quando o arquivo muda, sem reiniciar.
// Formato: { fonte, salarioBase, ferias?: { inicio, fim, dias, retorno }, admissao?, desligamento?, folhas: [folha] }
//   folha: { tipo, competencia: 'AAAA-MM', pagoEm: 'AAAA-MM-DD', liquido, proventos: { nome: valor }, descontos: { nome: valor } }
//   tipo: 'mensal' | 'adiantamento13' | '13' | 'ferias' | 'outro'. A de férias pode trazer inicio, fim, dias, retorno e diasRestantes.
const fs = require('fs');
const path = require('path');
const HSP = require('./hora-sp');
const { gravarAtomico } = require('./gravacao-atomica');

const ARQUIVO = 'folha.json';
const NOMES = { mensal: 'Salário', ferias: 'Férias', 13: '13º salário', adiantamento13: 'Adiantamento do 13º', outro: 'Outro pagamento da empresa' };
const cent = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// ---------- arquivo ----------
const diaValido = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)) && Number.isFinite(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
const mapaDeValores = (m) => !!m && typeof m === 'object' && !Array.isArray(m) && Object.values(m).every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
const somar = (m, re) => cent(Object.entries(m).filter(([nome]) => !re || re.test(nome)).reduce((s, [, v]) => s + v, 0));
const periodoValido = (p) => diaValido(p.inicio) && diaValido(p.fim) && p.inicio <= p.fim;
/** '' ou o que está errado, sem citar valores. */
function erroNosDados(d) {
  if (!d || typeof d !== 'object' || !(typeof d.salarioBase === 'number' && d.salarioBase > 0 && Number.isFinite(d.salarioBase)) || !Array.isArray(d.folhas)) return 'formato inesperado';
  if (d.ferias && !periodoValido(d.ferias)) return 'período de férias inválido';
  if ((d.admissao && !diaValido(d.admissao)) || (d.desligamento && !diaValido(d.desligamento))) return 'data de admissão ou saída inválida';
  for (const f of d.folhas) {
    if (!f || !Object.hasOwn(NOMES, f.tipo) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(f.competencia)) || !diaValido(f.pagoEm) || !(typeof f.liquido === 'number' && f.liquido >= 0) || !mapaDeValores(f.proventos) || !mapaDeValores(f.descontos)) return 'folha com campo inválido';
    if (Math.abs(somar(f.proventos) - somar(f.descontos) - f.liquido) >= 0.015) return `a folha ${f.tipo} de ${f.competencia} não fecha`;
    if ((f.inicio || f.fim) && !periodoValido(f)) return 'período de férias inválido';
  }
  return '';
}
function validar(dados) { const motivo = erroNosDados(dados); return { ok: !motivo, motivo }; }

/** Texto do arquivo, com a permissão fechada; null se ele não existe. */
function lerTexto(arquivo) {
  let s; try { s = fs.statSync(arquivo); } catch { return null; }
  if (process.platform !== 'win32' && (s.mode & 0o077)) try { fs.chmodSync(arquivo, 0o600); } catch { /* volume sem permissões */ }
  try { return fs.readFileSync(arquivo, 'utf8'); } catch { return ''; }
}
function interpretar(texto) {
  let dados = null; try { dados = JSON.parse(texto); } catch { return { dados: null, motivo: 'não é um JSON legível' }; }
  const { ok, motivo } = validar(dados); return { dados: ok ? dados : null, motivo };
}
function ler(base) { const t = lerTexto(path.join(base, ARQUIVO)); return t === null ? null : interpretar(t).dados; }
function gravar(base, dados) {
  const { ok, motivo } = validar(dados); if (!ok) throw new Error('folha não gravada: ' + motivo);
  const arquivo = path.join(base, ARQUIVO), texto = JSON.stringify(dados, null, 1) + '\n';
  if (lerTexto(arquivo) === texto) return { mudou: false };
  gravarAtomico(arquivo, texto); return { mudou: true };
}

let pasta = '', avisar = () => {}, lido = { texto: null, dados: null };
/** Diz onde está o arquivo (a Ponte chama ao ligar). Sem isso não há folha: testes e simulações nunca leem o arquivo de verdade. */
function configurar(base, { log = () => {} } = {}) { pasta = base || ''; avisar = log; lido = { texto: null, dados: null }; }
/** Os dados da folha para as previsões, conferidos de novo só quando o arquivo muda; null se ausente ou inválido. */
function atual() {
  if (!pasta) return null;
  const texto = lerTexto(path.join(pasta, ARQUIVO)); if (texto === null) { lido = { texto, dados: null }; return null; }
  if (lido.texto === texto) return lido.dados;
  const { dados, motivo } = interpretar(texto); if (motivo) avisar('! folha: ignorada, ' + motivo);
  lido = { texto, dados }; return dados;
}

// ---------- constantes de 2026, conferidas com as folhas; se a tabela mudar, vale a última folha real (referencia) ----------
const REGRAS = {
  ano: 2026,
  irAliquota: 0.275, // última faixa da tabela mensal do IR
  irDeduzir: 908.73, // parcela a deduzir da última faixa
  irBaseMinima: 4664.68, // acima desta base (bruto - INSS) vale a última faixa
  redutorAcimaDe: 5000, redutorAte: 7350, // renda tributável em que há redução parcial do IR (Lei 15.270/2025)
  redutorFixo: 978.62, redutorTaxa: 0.133145, // redução = fixo - taxa x renda tributável
  inssFaixas: [[1621, 0.075], [2902.84, 0.09], [4354.27, 0.12], [8475.55, 0.14]], // até o limite da última; acima, o teto
};

// ---------- calendário ----------
const FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
/** Sexta-feira Santa: dois dias antes da Páscoa (algoritmo de Meeus). */
function sextaSanta(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), l = (32 + 2 * e + 2 * i - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return HSP.somarDias(`${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, -2);
}
const feriadoNacional = (dia) => FIXOS.includes(dia.slice(5)) || dia === sextaSanta(Number(dia.slice(0, 4)));
const semanaDe = (dia) => new Date(dia + 'T12:00:00Z').getUTCDay();
/** 5º dia útil do mês (sábado conta, feriado nacional não); se cair num sábado, o último dia de banco antes dele. */
function dataDoPagamento(mes) {
  const util = (d) => semanaDe(d) !== 0 && !feriadoNacional(d);
  let d = mes + '-01';
  for (let n = util(d) ? 1 : 0; n < 5;) { d = HSP.somarDias(d, 1); if (util(d)) n += 1; }
  return semanaDe(d) === 6 ? diaDeBancoAte(d) : d;
}

/** Último dia de banco até a data. */
function diaDeBancoAte(d) { while (semanaDe(d) === 0 || semanaDe(d) === 6 || feriadoNacional(d)) d = HSP.somarDias(d, -1); return d; }

// ---------- contas ----------
const RE_INSS = /i\.?\s*n\.?\s*s\.?\s*s/i, RE_IR = /imposto de renda|\bi\.?r\.?(?:r\.?f)?\b/i, RE_CONSIGNADO = /consignad/i, RE_REEMBOLSO = /reembolso/i, RE_NAO_TRIBUTA = /reembolso|troco/i;
const LIBERADA = 'folha liberada, falta cair';
const falha = (motivo) => ({ ok: false, motivo });
const tributavel = (f) => cent(somar(f.proventos) - somar(f.proventos, RE_NAO_TRIBUTA));
/** IR do mês pela última faixa, com o redutor. null fora dela: não adivinha as outras faixas. */
function impostoDaTabela(renda, inss) {
  const base = cent(renda - inss);
  if (!(base > REGRAS.irBaseMinima) || !(renda > REGRAS.redutorAcimaDe)) return null;
  const redutor = renda <= REGRAS.redutorAte ? Math.max(0, REGRAS.redutorFixo - REGRAS.redutorTaxa * renda) : 0;
  return cent(Math.max(0, base * REGRAS.irAliquota - REGRAS.irDeduzir - redutor));
}
/** INSS progressivo; cada faixa é cortada em centavos, como a folha faz. */
function inssDaTabela(renda) {
  let de = 0, total = 0;
  for (const [ate, aliquota] of REGRAS.inssFaixas) { if (renda > de) total += Math.floor((Math.min(renda, ate) - de) * aliquota * 100 + 1e-6) / 100; de = ate; }
  return cent(total);
}

/** Os períodos de férias conhecidos (o do topo e os dos recibos), cada um uma vez, com o recibo quando já foi pago. */
function periodosDeFerias(d) {
  const recibos = d.folhas.filter((f) => f.tipo === 'ferias'), r = new Map();
  for (const f of recibos) if (f.inicio && f.fim) r.set(f.inicio, { inicio: f.inicio, fim: f.fim, recibo: f });
  if (d.ferias && !r.has(d.ferias.inicio)) r.set(d.ferias.inicio, { inicio: d.ferias.inicio, fim: d.ferias.fim,
    recibo: recibos.find((f) => !f.inicio && f.pagoEm <= d.ferias.inicio && HSP.diasEntre(f.pagoEm, d.ferias.inicio) <= 45) || null });
  return [...r.values()].map((p) => ({ ...p, dias: HSP.diasEntre(p.inicio, p.fim) + 1 })).sort((a, b) => a.inicio.localeCompare(b.inicio));
}
/** Quantos dias de um período caem na competência. */
function diasNoMes(p, competencia) {
  const de = [p.inicio, competencia + '-01'].sort()[1], ate = [p.fim, HSP.ultimoDiaDoMes(competencia)].sort()[0];
  return de > ate ? 0 : HSP.diasEntre(de, ate) + 1;
}

/**
 * O mês cheio de onde saem os descontos: a última folha mensal sem férias no meio. INSS e IR precisam bater com as constantes.
 * Se a tabela do ano mudou (folha de ano mais novo que não bate), vale a folha real mais nova cujo salário é o salário base.
 */
function referencia(d) {
  const periodos = periodosDeFerias(d), base = cent(d.salarioBase);
  const cheias = d.folhas.filter((f) => f.tipo === 'mensal' && !periodos.some((p) => diasNoMes(p, f.competencia))).sort((a, b) => b.competencia.localeCompare(a.competencia));
  if (!cheias.length) return falha('não há folha mensal cheia para servir de referência');
  const consignado = somar(cheias[0].descontos, RE_CONSIGNADO), anoNovo = Number(cheias[0].competencia.slice(0, 4)) > REGRAS.ano;
  const usar = (f) => {
    const renda = tributavel(f), inss = somar(f.descontos, RE_INSS), ir = somar(f.descontos, RE_IR), igual = Math.abs(renda - base) < 0.01, conta = impostoDaTabela(renda, inss);
    const daTabela = Math.abs(inssDaTabela(renda) - inss) <= 0.02;
    if (inss > 0 && conta !== null && Math.abs(conta - ir) <= 0.02) {
      if (!daTabela && !igual) return falha('o INSS da última folha não vale para o salário base');
      const inssDe = (x) => (Math.abs(x - base) < 0.01 && igual ? inss : daTabela ? inssDaTabela(x) : null);
      return impostoDaTabela(base, inssDe(base)) === null ? falha('o salário base está fora da faixa de 27,5% do IR') : { ok: true, inssDe, impostoDe: impostoDaTabela };
    }
    if (anoNovo && igual && inss > 0) return { ok: true, tabelaMudou: true, inssDe: (x) => (Math.abs(x - base) < 0.01 ? inss : null), impostoDe: (x) => (Math.abs(x - base) < 0.01 ? ir : null) };
    return falha(conta === null ? 'a renda da última folha está fora da faixa de 27,5% do IR' : 'o IR da última folha não bate com a fórmula');
  };
  const r = (anoNovo ? cheias.map(usar).find((x) => x.ok) : null) || usar(cheias[0]);
  return r.ok ? { ...r, base, consignado, competencia: cheias[0].competencia, periodos } : r;
}
/** Líquido a partir das partes; null se algum imposto não puder ser calculado ou algum desconto ficar negativo. */
function liquidoDe(ref, bruto, inss, consignado) {
  if (inss === null || inss < 0 || consignado < 0) return null;
  const ir = ref.impostoDe(bruto, inss);
  return ir === null ? null : { bruto, inss, ir, consignado, liquido: cent(bruto - inss - ir - consignado) };
}
/** O pagamento de férias marcadas e ainda não pagas: dias + 1/3, com INSS, IR e a parte do consignado. */
function feriasDe(ref, p) {
  const bruto = cent(ref.base * p.dias / 30 * 4 / 3);
  return liquidoDe(ref, bruto, ref.inssDe(bruto), cent(ref.consignado * p.dias / 30));
}

/** Previsão do salário de uma competência ("2027-01"), pago no mês seguinte. Folha já liberada: o líquido dela. */
function previsaoDaCompetencia(d, competencia, ref = referencia(d)) {
  const mesPagamento = HSP.somarMeses(competencia, 1), data = dataDoPagamento(mesPagamento);
  const pronta = d.folhas.find((f) => f.tipo === 'mensal' && f.competencia === competencia);
  if (pronta) return { ok: true, competencia, mesPagamento, data: pronta.pagoEm.slice(0, 7) === mesPagamento ? pronta.pagoEm : data, valor: cent(pronta.liquido), faixa: null, menor: '', situacao: LIBERADA,
    conta: { proventos: somar(pronta.proventos), descontos: somar(pronta.descontos) } };
  if (!ref.ok) return ref;
  if (competencia < ref.competencia) return falha('mês anterior à última folha');
  if (d.desligamento && competencia >= d.desligamento.slice(0, 7)) return falha('há data de saída da empresa');
  const { base, consignado } = ref, inss = ref.inssDe(base), normal = liquidoDe(ref, base, inss, consignado);
  if (!normal || !(normal.liquido > 0)) return falha('não dá para calcular o mês cheio pela última folha');
  const pronto = (c, mais = {}) => ({ ok: true, competencia, mesPagamento, data, valor: c.liquido, faixa: null, menor: '', situacao: '',
    conta: { salarioBase: base, diasFerias: 0, jaPagoNasFerias: 0, bruto: c.bruto, inss: c.inss, ir: c.ir, consignado: c.consignado }, ...mais });

  const doMes = ref.periodos.map((p) => ({ ...p, aqui: diasNoMes(p, competencia) })).filter((p) => p.aqui), dias = doMes.reduce((s, p) => s + p.aqui, 0);
  if (!dias) return pronto(normal);
  if (dias >= 30) return pronto({ bruto: 0, inss: 0, ir: 0, consignado: 0, liquido: 0 }, { menor: 'mês inteiro de férias' });
  let inssBaixa = 0, consBaixa = 0, inssAlta = 0, consAlta = 0, pagasEm = '';
  for (const p of doMes) {
    const e = p.recibo ? null : feriasDe(ref, p), i = p.recibo ? somar(p.recibo.descontos, RE_INSS) : e && e.inss, c = p.recibo ? somar(p.recibo.descontos, RE_CONSIGNADO) : e && e.consignado;
    if (!p.recibo && !e) return falha('não dá para calcular o desconto das férias marcadas');
    const parte = p.aqui / p.dias, primeira = p.inicio.slice(0, 7) === competencia ? 1 : parte;
    inssBaixa += i * parte; consBaixa += c * parte; inssAlta += i * primeira; consAlta += c * primeira; if (p.recibo) pagasEm = p.recibo.pagoEm;
  }
  // Hipótese mais baixa, a adotada: 30 avos, e o que o recibo já descontou dividido pelos dias das férias em cada mês.
  const baixa = liquidoDe(ref, cent(base * (30 - dias) / 30), cent(inss - inssBaixa), cent(consignado - consBaixa));
  if (!baixa || !(baixa.liquido > 0)) return falha('o salário do mês das férias sai da faixa de 27,5% do IR');
  // Hipótese mais alta: dias trabalhados pelo calendário e o desconto do recibo inteiro no mês em que as férias começam.
  const trabalhados = Math.min(30, Math.max(30, Number(HSP.ultimoDiaDoMes(competencia).slice(8))) - dias);
  const alta = liquidoDe(ref, cent(base * trabalhados / 30), cent(inss - inssAlta), cent(consignado - consAlta));
  const ate = Math.max(baixa.liquido, Math.min(normal.liquido, alta ? alta.liquido : 0));
  const p = pronto(baixa, { faixa: ate > baixa.liquido ? { de: baixa.liquido, ate } : null, menor: baixa.liquido < normal.liquido ? 'menor por causa das férias' : '' });
  Object.assign(p.conta, { diasFerias: dias, jaPagoNasFerias: cent(base - baixa.bruto), ...(pagasEm ? { feriasPagasEm: pagasEm } : {}) });
  return p;
}
/** Previsão do salário que cai num mês ("2027-01" recebe a competência 2026-12). */
const previsaoDoPagamento = (d, mes, ref) => previsaoDaCompetencia(d, HSP.somarMeses(mes, -1), ref);

/** Avos do 13º: 12, menos em ano de admissão ou de saída (conta o mês com 15 dias ou mais). */
function avosDoAno(d, ano) {
  let n = 0;
  for (let i = 1; i <= 12; i++) {
    const m = `${ano}-${String(i).padStart(2, '0')}`, de = [m + '-01', d.admissao || ''].sort()[1], ate = [HSP.ultimoDiaDoMes(m), d.desligamento || '9999-12-31'].sort()[0];
    if (de <= ate && HSP.diasEntre(de, ate) + 1 >= 15) n += 1;
  }
  if (d.admissao || n < 12) return n;
  // sem a data de admissão, o adiantamento já pago diz os avos: valor = salário x avos / 24
  const a = d.folhas.find((f) => f.tipo === 'adiantamento13' && f.competencia.startsWith(ano + '-')), pago = a ? Math.max(...Object.values(a.proventos)) : 0;
  const salarios = [d.salarioBase, ...d.folhas.filter((f) => f.tipo === 'mensal').map((f) => Math.max(...Object.values(f.proventos)))];
  const achado = salarios.map((s) => pago * 24 / s).find((x) => x >= 0.99 && x < 12.01 && Math.abs(x - Math.round(x)) < 0.002);
  return achado ? Math.round(achado) : 12;
}
/** As duas partes do 13º de um ano que ainda não têm folha. */
function decimoTerceiro(d, ano, ref) {
  if (!ref.ok || d.folhas.some((f) => f.tipo === '13' && f.competencia.startsWith(ano + '-'))) return [];
  if (d.desligamento && d.desligamento.slice(0, 4) <= String(ano)) return []; // na saída ele vem na rescisão
  const avos = avosDoAno(d, ano), integral = cent(ref.base * avos / 12), paga = d.folhas.find((f) => f.tipo === 'adiantamento13' && f.competencia.startsWith(ano + '-')), r = [];
  if (!avos) return r;
  const metade = cent(integral / 2), inss = ref.inssDe(integral), c = inss === null ? null : liquidoDe(ref, integral, inss, 0);
  if (!paga) r.push({ tipo: '13a', nome: '13º, 1ª parte', data: diaDeBancoAte(`${ano}-11-30`), valor: metade, conta: { integral, avos } });
  const primeira = paga ? tributavel(paga) : metade;
  if (c && c.liquido > primeira) r.push({ tipo: '13b', nome: '13º, 2ª parte', data: diaDeBancoAte(`${ano}-12-20`), valor: cent(c.liquido - primeira), conta: { integral, avos, primeira, inss: c.inss, ir: c.ir } });
  return r;
}

const TIPOS = { mensal: ['salario', 'Salário'], adiantamento13: ['13a', '13º, 1ª parte'], 13: ['13b', '13º, 2ª parte'], ferias: ['ferias', 'Férias'], outro: ['outro', NOMES.outro] };
/** A folha e o depósito são o mesmo dinheiro: líquido igual em centavos e até 3 dias de diferença. */
const casa = (f, x) => Math.round(f.liquido * 100) === Math.round(Number(x.valor) * 100) && f.liquido > 0 && diaValido(x.data) && Math.abs(HSP.diasEntre(f.pagoEm, x.data)) <= 3;
/**
 * Tudo o que a empresa deve pagar, do mês de `hoje` em diante: salário, 13º, férias marcadas e folhas liberadas que ainda não caíram.
 * caiu(folha): o depósito dela já apareceu? Hora extra e reembolso não são previstos. Devolve { itens, motivo, diasRestantes }.
 */
function projetar(d, { hoje, meses = 12, caiu = () => false }) {
  const ref = referencia(d), de = hoje.slice(0, 7), fim = HSP.somarMeses(de, meses - 1), itens = []; let motivo = ref.ok ? '' : ref.motivo;
  for (let m = de; m <= fim; m = HSP.somarMeses(m, 1)) {
    const p = previsaoDoPagamento(d, m, ref);
    if (!p.ok) { motivo = motivo || p.motivo; continue; }
    const { ok, valor, data, ...folha } = p; if (data >= hoje || (folha.situacao && HSP.somarDias(data, 3) >= hoje)) itens.push({ tipo: 'salario', nome: 'Salário', data, valor, situacao: folha.situacao, folha });
  }
  for (let ano = Number(de.slice(0, 4)); ano <= Number(fim.slice(0, 4)); ano++) itens.push(...decimoTerceiro(d, ano, ref).filter((x) => x.data >= hoje));
  if (ref.ok) for (const p of ref.periodos.filter((x) => !x.recibo)) {
    const c = feriasDe(ref, p), data = diaDeBancoAte(HSP.somarDias(p.inicio, -2));
    if (data >= hoje && c) itens.push({ tipo: 'ferias', nome: 'Férias', data, valor: c.liquido, conta: { ...c, dias: p.dias, inicio: p.inicio, fim: p.fim } });
    else if (data >= hoje) motivo = motivo || 'não dá para calcular o pagamento das férias marcadas';
  }
  for (const f of d.folhas) if (f.tipo !== 'mensal' && f.liquido > 0 && HSP.somarDias(f.pagoEm, 3) >= hoje && !caiu(f)) itens.push({ tipo: TIPOS[f.tipo][0], nome: TIPOS[f.tipo][1], data: f.pagoEm, valor: cent(f.liquido), situacao: LIBERADA });
  const dentro = itens.map((x) => ({ mes: x.data.slice(0, 7), situacao: '', ...x })).filter((x) => x.mes >= de && x.mes <= fim).sort((a, b) => a.data.localeCompare(b.data));
  const recibo = d.folhas.filter((f) => f.tipo === 'ferias').sort((a, b) => b.pagoEm.localeCompare(a.pagoEm))[0];
  return { itens: dentro, motivo, diasRestantes: recibo && Number.isInteger(recibo.diasRestantes) && recibo.diasRestantes > 0 ? recibo.diasRestantes : null };
}

/** A folha de um depósito do banco, a mais próxima na data; null se nenhuma casa. */
function folhaDoDeposito(d, x) {
  if (!d || !x) return null;
  const longe = (f) => Math.abs(HSP.diasEntre(f.pagoEm, x.data));
  return d.folhas.filter((f) => casa(f, x)).sort((a, b) => longe(a) - longe(b))[0] || null;
}
/** O nome certo do depósito ("Férias", "13º salário"...); '' se não casa com folha nenhuma. */
function nomeDoDeposito(d, x) { const f = folhaDoDeposito(d, x); return f ? NOMES[f.tipo] : ''; }
/** O depósito aberto em renda e reembolso, com a mesma soma. null se não casa com folha nenhuma. */
function partesDoDeposito(d, x) {
  const f = folhaDoDeposito(d, x); if (!f) return null;
  const reembolso = somar(f.proventos, RE_REEMBOLSO), valor = cent(x.valor);
  return reembolso > 0 && reembolso < valor ? [{ nome: NOMES[f.tipo], valor: cent(valor - reembolso) }, { nome: 'Reembolso', valor: reembolso }] : [{ nome: NOMES[f.tipo], valor }];
}

module.exports = { validar, ler, gravar, configurar, atual, projetar, previsaoDaCompetencia, previsaoDoPagamento, casa, nomeDoDeposito, partesDoDeposito, dataDoPagamento, feriadoNacional, inssDaTabela, REGRAS };
