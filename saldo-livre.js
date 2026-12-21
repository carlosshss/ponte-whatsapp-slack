'use strict';
// Definição ÚNICA de saldo livre, reservas e patrimônio, em centavos inteiros (FIN02).
// Quem precisa desses números (aba Dinheiro, Hoje, payload do painel, assistente, WhatsApp) lê o resultado de
// contas.livre(), que chama só esta função. Nada de recalcular no painel ou no assistente.
//
// Métricas, cada uma com um nome só:
//   conta            (A) disponível agora: saldo em conta corrente. Sem reservas, limite, cartão ou previsão. Pode ser negativo.
//   reservasLivres   (B) reservas que podem ser usadas (o que excede a fatura vinculada a elas)
//   reservasVinculadas   reservas que servem de garantia a uma fatura (pelo ID, nunca pelo nome)
//   reservasIndisponiveis reservas bloqueadas; reservasIgnoradas ficam fora de todos os totais
//   patrimonio       (C) conta + reservas (não é dinheiro livre; transferência/resgate não muda)
//   margem           (E) conta - compromissos brutos, sem tocar nas reservas (pode ser negativa)
// Ausência não é zero: sem saldo conhecido, conta/patrimonio/margem são null.

const emCentavos = (v) => Math.round((Number(v) || 0) * 100 + (Number(v) < 0 ? -1e-9 : 1e-9));
const emReais = (c) => (c === null ? null : c / 100);

/**
 * @param {object} e
 * @param {Array<{valor:number|null}>} e.contas saldos por conta corrente (null = não lido)
 * @param {number|null} e.totalInformado total de contas informado pelo banco (tem prioridade sobre a soma)
 * @param {Array<{valor:number,bloqueado?:boolean,ignorado?:boolean,fatura?:number,cobertura?:number}>} e.reservas
 * @param {number|null} e.totalGuardadoInformado
 * @param {number} e.compromissosBrutos em reais
 */
function calcularSaldo({ contas = [], totalInformado = null, reservas = [], totalGuardadoInformado = null, compromissosBrutos = 0 } = {}) {
  const lidas = contas.filter((c) => c && c.valor !== null && c.valor !== undefined && Number.isFinite(Number(c.valor)));
  const infos = totalInformado === null || totalInformado === undefined || !Number.isFinite(Number(totalInformado)) ? null : emCentavos(totalInformado);
  const conta = infos !== null ? infos : lidas.length ? lidas.reduce((a, c) => a + emCentavos(c.valor), 0) : null;
  const parcial = contas.some((c) => !c || c.valor === null || c.valor === undefined) || (infos === null && !lidas.length);

  let livres = 0, vinculadas = 0, indisponiveis = 0, ignoradas = 0, cobertos = 0, somaConsiderada = 0;
  for (const r of reservas) {
    const valor = emCentavos(r.valor), fatura = emCentavos(r.fatura || 0);
    cobertos += emCentavos(r.cobertura || 0);
    if (r.ignorado) { ignoradas += valor; continue; }
    somaConsiderada += valor;
    if (r.bloqueado) { indisponiveis += valor; continue; }
    if (fatura > 0) { vinculadas += Math.min(valor, fatura); livres += Math.max(0, valor - fatura); } else livres += valor;
  }
  const guardadoInfo = totalGuardadoInformado === null || totalGuardadoInformado === undefined || !Number.isFinite(Number(totalGuardadoInformado)) ? null : emCentavos(totalGuardadoInformado);
  const reservasTotal = guardadoInfo !== null ? guardadoInfo : somaConsiderada;
  const brutos = emCentavos(compromissosBrutos);
  const patrimonio = conta === null ? null : conta + reservasTotal;
  const margem = conta === null ? null : conta - brutos;
  const margemComGarantia = conta === null ? null : conta - (brutos - cobertos);
  const compromissoLiquido = conta === null ? null : brutos - cobertos;
  const centavos = { conta, reservas: reservasTotal, reservasLivres: livres, reservasVinculadas: vinculadas, reservasIndisponiveis: indisponiveis, reservasIgnoradas: ignoradas, patrimonio, compromissosBrutos: brutos, cobertos, margem, margemComGarantia, compromissoLiquido };
  const reais = {}; for (const k of Object.keys(centavos)) reais[k] = emReais(centavos[k]);
  return { centavos, reais, parcial };
}

module.exports = { calcularSaldo, emCentavos, emReais };
