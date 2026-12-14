'use strict';

const SEGUNDO = 1000;
const MINUTO = 60 * SEGUNDO;

function criarAgendador({ estado, salvarEstado, log, agora = Date.now }) {
  const historico = (estado.rotinas ||= {});
  const rotinas = [];
  const ocupados = new Set();
  let timer;

  function incluir(chave, { nome, intervalo, atraso = intervalo, fila = chave, prazo = 10 * MINUTO, disponivel = () => true, executar }) {
    const em = agora();
    const r = (historico[chave] ||= { proxima: em + atraso });
    if (r.situacao === 'executando' || r.situacao === 'tempo excedido') {
      r.situacao = 'interrompida';
      r.proxima = em + atraso;
    }
    rotinas.push({ nome, intervalo, fila, prazo, disponivel, executar, r });
  }

  async function rodar(job) {
    const { nome, intervalo, fila, prazo, executar, r } = job;
    ocupados.add(fila);
    const inicio = agora();
    const controlador = new AbortController();
    Object.assign(r, { situacao: 'executando', ultima: inicio, proxima: inicio + intervalo });
    let limite;
    try {
      salvarEstado(true);
      limite = setTimeout(() => {
        controlador.abort();
        r.situacao = 'tempo excedido';
        salvarEstado();
      }, prazo);
      limite.unref();
      await executar(controlador.signal);
      if (controlador.signal.aborted) throw new Error('tempo excedido');
      r.falhas = 0;
      r.situacao = 'concluída';
    } catch (e) {
      r.falhas = (r.falhas || 0) + 1;
      r.situacao = controlador.signal.aborted ? 'tempo excedido' : 'falhou';
      r.proxima = agora() + Math.min(intervalo, MINUTO * 2 ** Math.min(5, r.falhas - 1));
      log('! rotina ' + nome + ': ' + e.message);
    } finally {
      clearTimeout(limite);
      r.duracaoMs = agora() - inicio;
      ocupados.delete(fila);
      salvarEstado();
    }
  }

  function tique() {
    for (const job of rotinas) {
      if (ocupados.size >= 2) break;
      if (ocupados.has(job.fila) || agora() < job.r.proxima) continue;
      if (!job.disponivel()) {
        job.r.situacao = 'aguarda dependência';
        continue;
      }
      rodar(job).catch(() => log('! agendador: não foi possível registrar o fim de uma rotina'));
    }
  }

  function iniciar() {
    if (timer) return;
    timer = setInterval(tique, 5 * SEGUNDO);
    timer.unref();
  }

  function listar() {
    return rotinas.map(({ nome, r }) => ({ nome, ...r }));
  }

  return { incluir, iniciar, listar };
}

module.exports = { criarAgendador };
