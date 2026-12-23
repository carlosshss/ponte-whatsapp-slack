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

module.exports = { validar, ler, gravar, configurar, atual };
