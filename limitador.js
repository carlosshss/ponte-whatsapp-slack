'use strict';
/**
 * M12: limita quantas tarefas pesadas (IA, pesquisa na internet, leitura de arquivo, navegador) rodam ao mesmo tempo.
 * No S20 a memória é curta: sem limite, três pesquisas longas mais um OCR competem com o WhatsApp e o Android mata processos.
 *
 * Cada "pool" tem um limite de execução simultânea e uma fila com prioridade (maior primeiro, empate por ordem de chegada).
 * Um pedido cancelado (AbortSignal) sai da fila sem rodar. A espera na fila tem prazo e a fila tem tamanho máximo:
 * ao passar disso o pedido falha com um erro claro, em vez de acumular sem fim.
 */

const PADRAO = Object.freeze({ ia: 3, leitura: 2, pesquisa: 2, navegador: 1 });

function limiteDoAmbiente(pool, padrao, env) {
  const v = env['PONTE_LIMITE_' + pool.toUpperCase()];
  return /^\d{1,2}$/.test(v || '') && Number(v) >= 1 ? Number(v) : padrao;
}

function criarLimitador({ limites = {}, tamanhoFila = 20, esperaMaximaMs = 10 * 60000, agora = Date.now, env = process.env } = {}) {
  const pools = new Map();
  let ordem = 0;

  function pool(nome) {
    if (!pools.has(nome)) {
      pools.set(nome, {
        limite: limites[nome] ?? limiteDoAmbiente(nome, PADRAO[nome] ?? 2, env),
        ativos: 0, fila: [], concluidos: 0, falhas: 0, rejeitados: 0, cancelados: 0, ultimaEsperaMs: 0, maiorEsperaMs: 0,
      });
    }
    return pools.get(nome);
  }

  function liberar(p) {
    while (p.ativos < p.limite && p.fila.length) {
      // maior prioridade primeiro; empate: quem chegou antes
      let melhor = 0;
      for (let i = 1; i < p.fila.length; i++) {
        const a = p.fila[i], b = p.fila[melhor];
        if (a.prioridade > b.prioridade || (a.prioridade === b.prioridade && a.ordem < b.ordem)) melhor = i;
      }
      const pedido = p.fila.splice(melhor, 1)[0];
      pedido.iniciar();
    }
  }

  /** Roda `fn` quando houver vaga no pool. `fn` recebe o sinal de cancelamento. */
  function executar(nome, fn, { prioridade = 0, sinal = null } = {}) {
    const p = pool(nome);
    return new Promise((ok, falha) => {
      if (sinal?.aborted) { p.cancelados++; return falha(Object.assign(new Error('cancelado'), { cancelado: true })); }
      const chegou = agora();
      let temporizador = null, finalizado = false;
      const pedido = { prioridade, ordem: ++ordem };
      const sairDaFila = () => { const i = p.fila.indexOf(pedido); if (i >= 0) p.fila.splice(i, 1); };
      const aoCancelar = () => {
        if (finalizado) return;
        finalizado = true;
        clearTimeout(temporizador);
        sairDaFila();
        p.cancelados++;
        falha(Object.assign(new Error('cancelado'), { cancelado: true }));
      };
      pedido.iniciar = () => {
        if (finalizado) return;
        finalizado = true;
        clearTimeout(temporizador);
        sinal?.removeEventListener('abort', aoCancelar);
        p.ultimaEsperaMs = agora() - chegou;
        p.maiorEsperaMs = Math.max(p.maiorEsperaMs, p.ultimaEsperaMs);
        p.ativos++;
        Promise.resolve().then(() => fn(sinal)).then((r) => { p.concluidos++; ok(r); }, (e) => { p.falhas++; falha(e); })
          .finally(() => { p.ativos--; liberar(p); });
      };
      if (p.ativos < p.limite) return pedido.iniciar();
      if (p.fila.length >= tamanhoFila) {
        p.rejeitados++;
        return falha(Object.assign(new Error('Há tarefas demais na fila de ' + nome + '. Tente de novo em alguns minutos.'), { codigo: 'FILA_CHEIA', transitorio: true }));
      }
      p.fila.push(pedido);
      sinal?.addEventListener('abort', aoCancelar, { once: true });
      temporizador = setTimeout(() => {
        if (finalizado) return;
        finalizado = true;
        sinal?.removeEventListener('abort', aoCancelar);
        sairDaFila();
        p.rejeitados++;
        falha(Object.assign(new Error('A tarefa esperou tempo demais na fila de ' + nome + '.'), { codigo: 'ESPERA_EXCEDIDA', transitorio: true }));
      }, esperaMaximaMs);
    });
  }

  function estado() {
    return Object.fromEntries([...pools].map(([nome, p]) => [nome, {
      limite: p.limite, ativos: p.ativos, esperando: p.fila.length, concluidos: p.concluidos, falhas: p.falhas,
      rejeitados: p.rejeitados, cancelados: p.cancelados, ultimaEsperaMs: p.ultimaEsperaMs, maiorEsperaMs: p.maiorEsperaMs,
    }]));
  }

  return { executar, estado };
}

/** Escolhe o pool e a prioridade de uma pergunta à IA pelo que ela pede. Conversa curta passa na frente de pesquisa longa. */
function classificarPergunta(o = {}) {
  const ferramentas = String(o.ferramentas || '');
  if (/WebSearch|WebFetch/i.test(ferramentas)) return { pool: 'pesquisa', prioridade: 0 };
  if (/\bRead\b/.test(ferramentas)) return { pool: 'leitura', prioridade: 5 };
  return { pool: 'ia', prioridade: 10 };
}

module.exports = { criarLimitador, classificarPergunta, PADRAO };
