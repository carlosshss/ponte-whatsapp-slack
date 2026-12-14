'use strict';

const SEGUNDO = 1000;
const MINUTO = 60 * SEGUNDO;
const HISTORICO = 10;

function criarAgendador({ estado, salvarEstado, log, agora = Date.now, gravavel = () => true }) {
  const historico = (estado.rotinas ||= {});
  const rotinas = [];
  const ocupados = new Set();
  const controladores = new Map();
  let timer;

  function incluir(chave, { nome, intervalo, atraso = intervalo, fila = chave, prazo = 10 * MINUTO, prioridade = 0, disponivel = () => true, executar }) {
    const em = agora();
    if (rotinas.some(j=>j.chave===chave)) throw new Error('Rotina duplicada: '+chave);
    const r = (historico[chave] ||= { proxima: em + atraso });
    if (r.situacao === 'executando' || r.situacao === 'tempo excedido' || r.situacao==='cancelamento solicitado') {
      r.situacao = 'interrompida';
      delete r.aguardaEncerramento;
      r.proxima = r.solicitacao ? em : em + atraso;
    }
    rotinas.push({ chave, nome, intervalo, fila, prazo, prioridade, disponivel, executar, r });
  }

  function solicitar(chave, evento) {
    const job = rotinas.find((j) => j.chave === chave);
    if (!job || !/^[a-f0-9]{64}$/.test(evento)) throw new Error('Solicitação de rotina inválida');
    const r = job.r;
    const ids = r.eventos || [];
    if (ids.includes(evento)) return;
    const anterior = { ...r };
    r.eventos = [...ids, evento].slice(-200);
    const solicitava = r.solicitacao || 0;
    r.solicitacao = solicitava + 1;
    if (!solicitava || r.situacao === 'executando') r.proxima = Math.min(r.proxima, agora());
    try { salvarEstado(true); }
    catch (e) {
      for (const k of Object.keys(r)) delete r[k];
      Object.assign(r, anterior);
      throw e;
    }
  }

  async function rodar(job) {
    const { nome, intervalo, fila, prazo, executar, r } = job;
    ocupados.add(fila);
    const inicio = agora(), solicitacao = r.solicitacao;
    const controlador = new AbortController();
    controladores.set(job.chave,controlador);
    delete r.aguardaEncerramento;
    Object.assign(r, { situacao: 'executando', ultima: inicio, proxima: inicio + intervalo });
    let limite;
    try {
      salvarEstado(true);
      limite = setTimeout(() => {
        if (controlador.signal.aborted) return;
        controlador.abort('prazo');
        r.situacao = 'tempo excedido';
        r.aguardaEncerramento = true; // não liberar fila enquanto a operação ainda pode produzir efeitos
        try { salvarEstado(true); } catch { log('! agendador: prazo excedido; registro indisponível'); }
      }, prazo);
      limite.unref();
      await executar(controlador.signal);
      if (controlador.signal.aborted) throw new Error('tempo excedido');
      r.falhas = 0;
      r.situacao = 'concluída';
      if (solicitacao === r.solicitacao) delete r.solicitacao;
      else r.proxima = agora();
    } catch (e) {
      r.falhas = (r.falhas || 0) + 1;
      r.situacao = controlador.signal.reason==='cancelado' ? 'cancelada' : controlador.signal.aborted ? 'tempo excedido' : 'falhou';
      r.proxima = controlador.signal.reason==='cancelado' ? agora()+intervalo : agora() + Math.min(intervalo, MINUTO * 2 ** Math.min(5, r.falhas - 1));
      log('! rotina ' + nome + ': ' + require('./redigir').redigir(String(e?.message||'falha de execução')));
    } finally {
      clearTimeout(limite);
      delete r.aguardaEncerramento;
      controladores.delete(job.chave);
      r.duracaoMs = agora() - inicio;
      // M10: as últimas execuções ficam registradas para o painel mostrar o que aconteceu
      r.historico = [...(r.historico || []), { em: inicio, duracaoMs: r.duracaoMs, situacao: r.situacao }].slice(-HISTORICO);
      ocupados.delete(fila);
      salvarEstado(!!solicitacao);
    }
  }

  function tique() {
    if (!gravavel()) return;
    // M10/M21: rotina de maior prioridade escolhe a vaga primeiro; empate segue a ordem de cadastro
    for (const job of [...rotinas].sort((a, b) => b.prioridade - a.prioridade)) {
      if (ocupados.size >= 2) break;
      if (ocupados.has(job.fila) || agora() < job.r.proxima) continue;
      try {
        if (!job.disponivel()) { job.r.situacao = 'aguarda dependência'; continue; }
      } catch {
        job.r.situacao = 'dependência indisponível';
        job.r.proxima = agora()+MINUTO;
        continue;
      }
      rodar(job).catch(() => log('! agendador: não foi possível registrar o fim de uma rotina'));
    }
  }

  // Cancela a execução atual, não desabilita a programação periódica.
  // Uma rotina que ignora AbortSignal mantém a vaga até realmente parar.
  function cancelar(chave) {
    const controle=controladores.get(chave),job=rotinas.find(j=>j.chave===chave);
    if(!controle||controle.signal.aborted||!job)return false;
    controle.abort('cancelado');
    job.r.situacao='cancelamento solicitado';job.r.aguardaEncerramento=true;
    try{salvarEstado(true);}catch{log('! agendador: cancelamento solicitado; registro indisponível');}
    return true;
  }

  function iniciar() {
    if (timer) return;
    timer = setInterval(()=>{try{tique();}catch{log('! agendador: verificação indisponível');}}, 5 * SEGUNDO);
    timer.unref();
  }

  function listar() {
    return rotinas.map(({ nome, r: { eventos, solicitacao, ...r } }) => ({ nome, ...r, solicitada: !!solicitacao }));
  }

  return { incluir, iniciar, listar, solicitar, tique, cancelar };
}

module.exports = { criarAgendador };
