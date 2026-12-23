'use strict';
/**
 * O lado da Ponte da leitura das folhas de pagamento: recebe o que o leitor viu no Wiipo (marketplaces/app-wiipo.js), acrescenta
 * no folha.json pelo contrato do folha.js e avisa o dono. Pedido dele, 23/12/2026.
 *
 * - Cada folha é conferida sozinha antes de entrar: uma ruim não impede as outras. O que já está no arquivo fica como está.
 * - Reinício no meio: o evento volta e a folha não entra duas vezes nem avisa duas vezes (`gravando` marca a que estava entrando).
 * - Avisos: folha nova (nunca na primeira carga nem de folha antiga) e login vencido, um só até a leitura voltar a dar certo.
 * dados = { carregou, conferidaEm, problema, gravando, loginAvisado, avisadas: [], aAvisar: [{ tipo, texto, em }] }. Sem valores no log.
 */
const fs = require('node:fs');
const path = require('node:path');
const horaSp = require('./hora-sp');
const { brl } = require('./formato-moeda');
const { chaveDaFolha, marcaDe } = require('./marketplaces/app-wiipo');

const DIAS_DO_AVISO = 35, AVISO_VALE = 3 * 86400000;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const AVISO_LOGIN = 'O wiipo pediu login de novo. Abra o app no S20 e entre.';
const centavosDe = (n) => Math.round(Number(n) * 100);

function textoDaFolha(f, hoje, semPeriodo) {
  const mes = MESES[Number(f.competencia.slice(5)) - 1], nome = { mensal: 'a folha', 13: 'o 13º', adiantamento13: 'o adiantamento do 13º', ferias: 'o recibo de férias' }[f.tipo] || (f.titulo || 'um pagamento da empresa');
  return `Saiu ${nome} de ${mes}: ${brl(f.liquido)} líquidos, ${f.pagoEm >= hoje ? 'cai' : 'caiu'} em ${horaSp.diaBR(f.pagoEm)}` + (semPeriodo ? '. Não consegui ler o período das férias no PDF' : '');
}

/** folha: o módulo folha.js; base: a pasta do folha.json; avisar(texto): entrega ao dono, falso se não deu; podeAvisar(): o canal está pronto. */
function criarFolhaLeitura({ dados: D, salvar = () => {}, folha, base, avisar = async () => false, podeAvisar = () => true, log = () => {}, agora = Date.now }) {
  for (const k of ['avisadas', 'aAvisar']) D[k] = D[k] || [];
  const existe = () => fs.existsSync(path.join(base, 'folha.json'));
  /** O que já temos, para o leitor não reler. null = o arquivo existe e não dá para usar: não se lê nem se grava por cima. */
  function temos() {
    const d = folha.ler(base);
    if (!d) return existe() ? null : [];
    return d.folhas.map((f) => { const chave = chaveDaFolha(f); return { chave, marca: marcaDe({ chave, liquidoCent: centavosDe(f.liquido), pagoEm: f.pagoEm }) }; });
  }
  /** Acrescenta (ou troca, se o app mudou) uma folha. Devolve true se ela é nova. */
  function guardar(ev) {
    const { ferias: recibo } = ev, periodo = recibo ? { inicio: recibo.inicio, fim: recibo.fim, dias: recibo.dias, ...(recibo.retorno ? { retorno: recibo.retorno } : {}) } : null;
    const f = { ...ev.folha, ...(periodo || {}) };
    const so = folha.validar({ salarioBase: 1, folhas: [f] });
    if (!so.ok) throw new Error(so.motivo);
    const atual = folha.ler(base);
    if (!atual && existe()) throw new Error('o folha.json está ilegível; não gravei por cima');
    const antes = atual || { fonte: 'app wiipo', folhas: [] }, chave = chaveDaFolha(f);
    const iguais = antes.folhas.filter((x) => chaveDaFolha(x) === chave), mesma = iguais.find((x) => x.pagoEm === f.pagoEm);
    if (mesma && !ev.mudou) return D.gravando === chave + ' ' + f.pagoEm; // já estava; nova só se foi esta mesma entrega que a pôs lá
    const sai = ev.mudou ? mesma || iguais.at(-1) : null;
    const d = { ...antes, folhas: [...antes.folhas.filter((x) => x !== sai), sai ? { ...sai, ...f } : f].sort((a, b) => a.pagoEm.localeCompare(b.pagoEm)) };
    // o período do topo é o das férias mais recentes; o que já estava lá só sai se este recibo for de férias mais novas
    if (periodo && (!d.ferias || d.ferias.inicio < periodo.inicio)) d.ferias = periodo;
    if (!d.salarioBase) d.salarioBase = recibo?.salarioBase || Object.entries(f.proventos).find(([n]) => /^horas normais/i.test(n))?.[1];
    // aumento: a mensal mais nova (ou o recibo de férias mais novo) mostra um salário maior. Menor não troca: pode ser mês com férias ou faltas
    const maisNova = !antes.folhas.some((x) => x.tipo === f.tipo && x.competencia > f.competencia);
    const mostrado = maisNova && f.tipo === 'mensal' ? Object.entries(f.proventos).find(([n]) => /^horas normais/i.test(n))?.[1] : maisNova ? recibo?.salarioBase : null;
    if (mostrado > d.salarioBase) d.salarioBase = mostrado;
    if (!d.salarioBase) throw new Error('ainda não sei o salário base; entra na próxima conferência');
    if (!sai) { D.gravando = chave + ' ' + f.pagoEm; salvar(); }
    folha.gravar(base, d);
    return !sai;
  }
  function anunciar(tipo, texto) { D.aAvisar.push({ tipo, texto, em: agora() }); entregarAvisos(); }
  function receber(ev) {
    if (ev.tipo === 'folha') {
      let nova = false;
      try { nova = guardar(ev); D.problema = null; }
      catch (e) { D.problema = 'Uma folha lida não pôde ser guardada'; log(`! folhas: ${ev.chave}: não guardada: ${e.message}`); return { guardada: false }; }
      if (nova) {
        const id = ev.chave + ' ' + ev.folha.pagoEm, hoje = horaSp.dia(agora());
        if (D.carregou && ev.folha.pagoEm >= horaSp.somarDias(hoje, -DIAS_DO_AVISO) && !D.avisadas.includes(id)) anunciar('folha', textoDaFolha(ev.folha, hoje, ev.semPeriodo));
        D.avisadas = [...D.avisadas, id].slice(-60);
        log(`folhas: guardei ${ev.chave}` + (ev.semPeriodo ? ' (sem o período das férias: o PDF não abriu)' : ''));
      }
      return { guardada: true, nova };
    }
    if (ev.leuLista) { D.conferidaEm = ev.em || agora(); D.loginAvisado = null; D.aAvisar = D.aAvisar.filter((x) => x.tipo !== 'login'); }
    if (ev.leuLista && !ev.faltam) D.carregou = true;
    if (ev.codigo === 'login' && !D.loginAvisado) { D.loginAvisado = agora(); anunciar('login', AVISO_LOGIN); }
    return { lidas: ev.lidas, codigo: ev.codigo };
  }
  let entregando = false;
  /** O que ainda não saiu (WhatsApp desligado) espera; cada aviso sai da lista assim que é entregue. */
  async function entregarAvisos() {
    if (entregando) return;
    entregando = true;
    try {
      await null; // quem recebeu o resultado grava o estado antes de a mensagem sair
      D.aAvisar = D.aAvisar.filter((x) => x.tipo === 'login' || agora() - x.em < AVISO_VALE);
      while (D.aAvisar.length && podeAvisar()) {
        const x = D.aAvisar[0];
        if (!await avisar(x.texto)) break;
        D.aAvisar = D.aAvisar.filter((y) => y !== x);
        salvar();
      }
    } catch { log('! folhas: o aviso não saiu; tento de novo'); } finally { entregando = false; }
  }
  /** Para o painel: a última conferência e, se houver, o que está errado. */
  function painel(m) {
    const u = m?.ultima, lendo = !!m?.lendo, ruim = temos() === null ? 'O arquivo das folhas está ilegível; não leio nem gravo por cima.' : D.problema ? D.problema + '. Tento de novo na próxima conferência.'
      : u && !['completa', 'lendo'].includes(u.situacao) && u.codigo !== 'cedeu' && u.codigo !== 'reinicio' ? (u.codigo === 'login' ? AVISO_LOGIN : m.leitura?.frase || null) : null;
    return { em: D.conferidaEm || 0, quantas: temos()?.length ?? null, lendo, naFila: !!m?.naFila, proximoEm: m?.proximoEm || null, problema: lendo ? null : ruim };
  }
  return { temos, receber, painel, tique: () => { if (D.aAvisar.length) entregarAvisos(); } };
}
module.exports = { criarFolhaLeitura, AVISO_LOGIN };
