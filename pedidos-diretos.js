'use strict';
const { createHash } = require('node:crypto');
const ROTULO_TIPO = Object.freeze({ pedido: 'Pedido', audio: 'Áudio', nota: 'Nota fiscal', produto: 'Foto de produto', refeicao: 'Foto de refeição', documento: 'Documento', consulta_bancaria: 'Consulta bancária' });
const ROTULO = { fila: 'na fila', rodando: 'processando', encerrado: 'processamento encerrado; confira a resposta', falhou: 'erro; confira antes de repetir', cancelado: 'cancelado', interrompido: 'interrompido; confira antes de repetir', parcial: 'parcial; confira o resultado de cada etapa', nao_executado: 'nenhuma ação executada', aguardando_autorizacao: 'aguarda autorização; consulte autorizações pendentes', retomavel: 'arquivo disponível para retomar', expirado: 'prazo de recuperação vencido; envie o pedido original novamente' };
const ETAPAS = new Set(['fila', 'rodando', 'cancelado', 'interrompido', 'retomavel', 'expirado', 'encerrado', 'parcial', 'falhou',
  'nao_executado', 'aguardando_autorizacao', 'interpretacao', 'acao', 'entrega', 'leitura_banco', 'transcricao',
  'leitura_documento', 'cancelamento_solicitado', 'autorizacao', 'fontes', 'tempo_esgotado', 'entrega_tardia_descartada']);
const canalDe = (canal) => String(canal).startsWith('meu:') ? 'Meu' : 'Avisos';
const { VALIDADE } = require('./pedidos-arquivos');
/**
 * R35: estado explícito do pedido para o dono e o painel — recebido, planejado, processando,
 * concluído, parcial, falhou, cancelado, interrompido, aguardando, recuperável — e, separado, a
 * entrega (entregue, pendente, falhou, sem resposta). Só metadados.
 */
function estadoExplicito(i, em = Date.now()) {
  const sit = situacaoPedido(i, em), ev = (i.eventos || []).map((e) => e.etapa);
  const estado = { fila: 'recebido', rodando: ev.some((e) => ['interpretacao', 'fontes', 'acao', 'leitura_banco', 'transcricao', 'leitura_documento'].includes(e)) ? 'processando' : 'planejado',
    encerrado: 'concluido', parcial: 'parcial', falhou: 'falhou', cancelado: 'cancelado', interrompido: 'interrompido', nao_executado: 'concluido',
    aguardando_autorizacao: 'aguardando', retomavel: 'recuperavel', expirado: 'expirado' }[sit] || sit;
  const entrega = i.respostasAceitas ? 'entregue' : i.respostasSemConfirmacao ? 'falhou' : ['fila', 'rodando', 'aguardando_autorizacao'].includes(sit) ? 'pendente' : 'sem_resposta';
  return { estado, entrega };
}
/** R35: diagnóstico por ID — o que aconteceu, quando e quanto tempo levou (sem conteúdo). */
function diagnostico(i, em = Date.now()) {
  const { estado, entrega } = estadoExplicito(i, em);
  return { id: i.id, tipo: i.tipo, canal: i.canal, estado, entrega, situacao: situacaoPedido(i, em), criadoEm: i.criadoEm, iniciouEm: i.iniciouEm || null, terminouEm: i.terminouEm || null,
    primeiraRespostaMs: i.primeiraRespostaEm != null ? i.primeiraRespostaEm - i.criadoEm : null, totalMs: i.terminouEm ? i.terminouEm - i.criadoEm : null,
    motivo: i.motivo || null, etapas: (i.eventos || []).map((e) => ({ etapa: e.etapa, em: e.em, ...(e.modelo ? { modelo: e.modelo } : {}) })) };
}
function situacaoPedido(i, em = Date.now()) {
  return i.situacao === 'retomavel' && Number.isFinite(i.arquivoAte) && i.arquivoAte <= em ? 'expirado' : i.situacao;
}
/** R33: aviso único de espera — diz o que está acontecendo e que a resposta vem sozinha. */
function avisoEspera(item) {
  const oque = { audio: 'Recebi seu áudio', nota: 'Recebi a nota', produto: 'Recebi a foto', refeicao: 'Recebi a foto', documento: 'Recebi o documento' }[item.tipo];
  const fila = item.situacao === 'fila' ? ' Tem outro pedido na frente; este vem logo depois.' : '';
  return '⏳ ' + (oque ? oque + '; estou cuidando disso' : 'Estou cuidando disso') + ' e te respondo aqui assim que terminar.' + fila;
}

/** R35: prazo do pedido no número de avisos. No grupo Meu não há prazo (melhorias e tarefas longas). */
function PRAZO_PADRAO(item) {
  if (item.canal === 'Meu') return Infinity;
  return item.tipo === 'consulta_bancaria' ? 20 * 60000 : 15 * 60000;
}

function criarPedidosDiretos({ estado, salvarEstado = () => {}, log = () => {}, agora = Date.now, apagarArquivo = () => {}, prazoArquivo = null, esperaAviso = 3000, limiteFila = 12, limiteHistorico = 40, prazoPedido = PRAZO_PADRAO } = {}) {
  const E = estado.pedidosDiretos ||= { seq: 0, itens: [] };
  E.itens ||= [];
  // Deduplicação independente da retenção de detalhes; contém somente hashes.
  const LIMITE_MENSAGENS = 256;
  E.mensagensRecentes = (Array.isArray(E.mensagensRecentes)?E.mensagensRecentes:[])
    .filter(v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v)).slice(-LIMITE_MENSAGENS);
  const fila = [];
  let rodando = false, atual = null;
  const chave = (canal) => createHash('sha256').update(String(canal || '')).digest('hex');
  const salvar = (imediato = false) => {
    try { return salvarEstado(imediato) !== false; }
    catch { log('! pedidos diretos: não gravei os metadados'); return false; }
  };
  function registrar(i, etapa, dados = {}, em = agora()) {
    if (!ETAPAS.has(etapa)) return;
    const modelo = typeof dados.modelo === 'string' && /^[a-z0-9._-]{1,48}$/i.test(dados.modelo) ? dados.modelo : undefined;
    const acao = typeof dados.acao === 'string' && /^[a-z_]{1,40}$/.test(dados.acao) ? dados.acao : undefined;
    const eventos = i.eventos || [];
    i.eventos = [...eventos, { etapa, em, ...(modelo ? { modelo } : {}), ...(acao ? { acao } : {}) }].slice(-32);
    salvar();
  }

  function marcar(i, situacao) {
    i.situacao = situacao;
    if (situacao !== 'rodando') delete i.cancelamentoPendente;
    i.em = agora();
    if (situacao === 'rodando') i.iniciouEm = i.em;
    else if (situacao === 'fila') delete i.terminouEm;
    else i.terminouEm = i.em;
    registrar(i, situacao, {}, i.em);
  }
  // Nunca repete operações potencialmente já executadas antes de uma queda.
  function apagarPendente(item) {
    if (!item.arquivoPendente) return;
    try { apagarArquivo(item.id); } catch { log('! pedidos diretos: retenção do arquivo será conferida na próxima limpeza'); }
    item.arquivoPendente = false;
    delete item.arquivoAte;
  }
  function conferirRecuperacao(i) {
    if (i.situacao !== 'retomavel') return;
    if (!Number.isFinite(i.arquivoAte) && prazoArquivo) {
      try {
        const ate = prazoArquivo(i.id);
        if (Number.isFinite(ate)) { i.arquivoAte = ate; salvar(); }
        else if (ate === null) {
          i.arquivoPendente = false;
          marcar(i, 'interrompido');
          return;
        }
      } catch { return; } // indisponibilidade temporária não equivale a expiração
    }
    if (situacaoPedido(i, agora()) === 'expirado') {
      i.arquivoPendente = false; // a rotina de limpeza já existente remove o arquivo vencido
      i.situacao = 'expirado';
      i.em = agora();
      registrar(i, 'expirado', {}, i.em);
    }
  }
  for (const i of E.itens) {
    const canceladoAntes = i.cancelamentoPendente && !i.efeitoIniciado;
    delete i.cancelavel;
    delete i.cancelamentoPendente;
    if (['fila','rodando','retomavel'].includes(i.situacao)) {
      if (i.efeitoIniciado) {
        // Mesmo que o arquivo ainda exista, a entrega ou ação pode já ter ocorrido.
        i.arquivoPendente = false;
        delete i.arquivoAte;
        marcar(i, 'interrompido');
      } else if (canceladoAntes) {
        apagarPendente(i);
        marcar(i, 'cancelado');
      } else if (i.situacao !== 'retomavel') marcar(i, i.arquivoPendente ? 'retomavel' : 'interrompido');
    }
    conferirRecuperacao(i);
  }
  async function bombear() {
    if (rodando) return;
    rodando = true;
    try {
      while (fila.length) {
        const j = fila.shift();
        if (j.item.situacao !== 'fila') { clearTimeout(j.timer); j.ok(null); continue; }
        atual = j;
        if (j.cancelavel) j.item.cancelavel = true;
        marcar(j.item, 'rodando');
        try {
          // O identificador chega ao disco antes de a rotina produzir efeitos, inclusive na retomada.
          if (!salvar(true)) {
            marcar(j.item, 'nao_executado');
            await j.responder('Não consegui registrar o pedido. A operação ficou sem execução.');
            j.ok(null);
            continue;
          }
          let barreiraConfirmada = false;
          const iniciarEfeito = () => {
            j.controle.signal.throwIfAborted();
            j.cancelavel = false;
            delete j.item.cancelavel;
            if (!barreiraConfirmada) {
              j.item.efeitoIniciado = true;
              // A barreira precisa estar no disco antes de permitir o efeito; na dúvida, falha fechado.
              if (!salvar(true)) throw new Error('Não foi possível registrar o início da ação.');
              barreiraConfirmada = true;
            }
          };
          // R35: prazo por pedido. Um pedido travado não segura a fila: passado o prazo, ele é
          // interrompido com erro rastreável (ID e etapa) e o próximo pedido segue.
          const PRAZO = Symbol('prazo');
          let timerPrazo;
          const limite = typeof prazoPedido === 'function' ? prazoPedido(j.item) : prazoPedido;
          const prazo = new Promise((res) => { if (Number.isFinite(limite) && limite > 0) timerPrazo = setTimeout(() => res(PRAZO), limite); });
          const execucao = (async () => j.executar(j.responder, {
            id: j.item.id, sinal: j.controle.signal,
            podeCancelar: () => {
              j.controle.signal.throwIfAborted();
              if (!j.item.efeitoIniciado) { j.cancelavel = true; j.item.cancelavel = true; }
            },
            registrar: (etapa, dados) => registrar(j.item, etapa, dados),
            iniciarAcao: iniciarEfeito,
            iniciarEntrega: () => {
              iniciarEfeito();
              registrar(j.item, 'entrega');
            },
            arquivado: (sim, ate = null) => {
              j.item.arquivoPendente = sim;
              if (sim) j.item.arquivoAte = Number.isFinite(ate) ? ate : agora() + VALIDADE;
              else delete j.item.arquivoAte;
              if (!salvar(true)) throw new Error('Metadados do pedido indisponíveis.');
            },
          }))(); // começa já, no mesmo passo (a barreira vai ao disco antes de qualquer espera)
          execucao.catch(() => {}); // se o prazo vencer antes, o erro tardio não fica solto
          const r = await Promise.race([execucao, prazo]).finally(() => clearTimeout(timerPrazo));
          if (r === PRAZO) {
            j.encerrado = true;
            j.controle.abort(Object.assign(new Error('tempo esgotado'), { tempoEsgotado: true }));
            const ultima = (j.item.eventos || []).filter((e) => !['rodando', 'fila'].includes(e.etapa)).at(-1);
            j.item.motivo = 'tempo esgotado após ' + (limite < 60000 ? Math.max(1, Math.round(limite / 1000)) + ' s' : Math.round(limite / 6000) / 10 + ' min') + (ultima ? ' (última etapa: ' + ultima.etapa + ')' : '');
            registrar(j.item, 'tempo_esgotado');
            marcar(j.item, j.item.efeitoIniciado ? 'interrompido' : 'falhou');
            apagarPendente(j.item);
            log('! pedidos diretos: ' + j.item.id + ' ' + j.item.motivo);
            await j.avisar('⚠️ O pedido *' + j.item.id + '* passou do tempo e parei de esperar por ele (' + j.item.motivo + ').' +
              (j.item.efeitoIniciado ? ' Uma ação pode ter começado: confira antes de repetir.' : ' Nada foi feito; pode pedir de novo.') + ' Detalhes: *pedido ' + j.item.id + '*.').catch(() => {});
            j.ok(null);
            continue;
          }
          let situacao = j.controle.signal.aborted ? 'cancelado' : ['retomavel','interrompido', 'parcial', 'falhou', 'nao_executado', 'aguardando_autorizacao'].includes(r?.situacao) ? r.situacao : 'encerrado';
          if (situacao === 'retomavel' && j.item.efeitoIniciado) situacao = 'interrompido';
          if (situacao === 'cancelado') apagarPendente(j.item);
          marcar(j.item, situacao);
          conferirRecuperacao(j.item);
          j.ok(r);
        }
        catch (e) {
          if (j.controle.signal.aborted) apagarPendente(j.item);
          marcar(j.item, j.controle.signal.aborted ? 'cancelado' : j.item.efeitoIniciado ? 'interrompido' : j.item.arquivoPendente ? 'retomavel' : 'falhou');
          conferirRecuperacao(j.item);
          if (j.controle.signal.aborted) j.ok(null);
          else j.falha(e);
        }
        finally { clearTimeout(j.timer); delete j.item.cancelavel; atual = null; }
      }
    } finally { rodando = false; }
  }
  function adicionar(canal, executar, responder, { tipo = 'pedido', mensagemId = null, cancelavel = false } = {}) {
    if (!Object.hasOwn(ROTULO_TIPO, tipo)) tipo = 'pedido';
    const dono = chave(canal);
    const mensagem = mensagemId ? chave(JSON.stringify([dono, tipo, mensagemId])) : null;
    if (mensagem && (E.mensagensRecentes.includes(mensagem) || E.itens.some((i) => i.mensagem === mensagem))) return Promise.resolve(null);
    if (fila.length >= limiteFila) return Promise.resolve(responder('A fila de pedidos está cheia. Consulte *pedidos whatsapp* e cancele um pedido em espera ou tente mais tarde. Não executei este pedido.'));
    // O limite do histórico não pode apagar um anexo ainda recuperável ou
    // ocultar uma tarefa que aguarda autorização válida.
    for (const i of E.itens) conferirRecuperacao(i);
    const protegidos = new Set((estado.historicoAutorizacoes||[])
      .filter(a=>(a.situacao==='pendente' && a.ate>agora()) || a.situacao==='consumida').map(a=>a.pedido));
    const capacidade = Math.max(1,Math.trunc(Number(limiteHistorico))||40);
    const removiveis=E.itens.filter(i=>!['fila','rodando','retomavel'].includes(i.situacao) && !protegidos.has(i.id));
    const remover = Math.max(0,E.itens.length-capacidade+1);
    if(removiveis.length<remover) return Promise.resolve(responder('Há muitos pedidos pendentes ou recuperáveis. Consulte *pedidos ativos* e conclua ou cancele um deles. Não executei este pedido.'));
    for(const antigo of removiveis.slice(0,remover)){
      E.itens.splice(E.itens.indexOf(antigo),1);
      if (typeof antigo.mensagem==='string' && /^[a-f0-9]{64}$/.test(antigo.mensagem)) {
        E.mensagensRecentes=[...E.mensagensRecentes.filter(h=>h!==antigo.mensagem),antigo.mensagem].slice(-LIMITE_MENSAGENS);
      }
      apagarPendente(antigo);
    }
    const item = { id: 'W' + (++E.seq), dono, canal: canalDe(canal), tipo, ...(mensagem ? { mensagem } : {}), situacao: 'fila', criadoEm: agora(), em: agora() };
    E.itens.push(item);
    registrar(item, 'fila', {}, item.criadoEm);
    return enfileirar(item, executar, responder, cancelavel);
  }

  function enfileirar(item, executar, responder, cancelavel) {
    return new Promise((ok, falha) => {
      const responderMedido = async (texto, opcoes) => {
        item.tentativasResposta=(item.tentativasResposta||0)+1;
        try {
          const r=await responder(texto, opcoes);
          // Aceite do transporte não equivale a recibo de entrega. Undefined,
          // silêncio e estado desconhecido não contam como resposta confirmada.
          const aceito=r===true||r==='grupo'||r==='avisos'||r?.entregue===true;
          if(aceito) {
            item.respostasAceitas=(item.respostasAceitas||0)+1;
            if(item.primeiraRespostaEm==null)item.primeiraRespostaEm=agora();
          } else item.respostasSemConfirmacao=(item.respostasSemConfirmacao||0)+1;
          return r;
        } catch(e) {
          item.respostasSemConfirmacao=(item.respostasSemConfirmacao||0)+1;
          throw e;
        } finally {salvar();}
      };
      if (responder && typeof responder.enquete === 'function') responderMedido.enquete = (titulo, opcoes) => responder.enquete(titulo, opcoes);
      let avisoEmCurso;
      const j = { item, executar, ok, falha, controle: new AbortController(), cancelavel, avisar: responderMedido,
        responder: async texto => {
          clearTimeout(j.timer);
          if (j.encerrado) { registrar(item, 'entrega_tardia_descartada'); return false; } // R35: já avisado do prazo
          if (avisoEmCurso) await avisoEmCurso;
          return responderMedido(texto);
        },
      };
      if (responderMedido.enquete) j.responder.enquete = (titulo, opcoes) => responderMedido.enquete(titulo, opcoes);
      j.timer = setTimeout(() => {
        if (!['fila', 'rodando'].includes(item.situacao) || item.cancelamentoPendente) return;
        // R33: um só aviso por pedido, e nenhum se algo já foi dito ao dono. O número fica para
        // consulta; não é tarefa do dono acompanhar.
        if (item.avisado || item.tentativasResposta) return;
        item.avisado = true;
        const texto = avisoEspera(item);
        log('pedidos diretos: aviso de espera enviado para ' + item.id);
        avisoEmCurso = responderMedido(texto, { breve: true }).catch(() => {});
      }, esperaAviso);
      j.timer.unref?.();
      fila.push(j);
      void bombear();
    });
  }
  function registrarCancelamento(item) {
    item.cancelamentoPendente = true;
    if (salvar(true)) return true;
    delete item.cancelamentoPendente;
    return false;
  }
  function cancelarItem(item) {
    if (!item) return false;
    conferirRecuperacao(item);
    if (atual?.item === item && atual.cancelavel && !atual.controle.signal.aborted) {
      if (!registrarCancelamento(item)) return false;
      delete item.cancelavel;
      atual.controle.abort();
      registrar(item, 'cancelamento_solicitado');
      return true;
    }
    if (item.situacao === 'retomavel') {
      if (!registrarCancelamento(item)) return false;
      apagarPendente(item);
      marcar(item, 'cancelado');
      return true;
    }
    if (item.situacao !== 'fila') return false;
    const pos = fila.findIndex((j) => j.item === item);
    if (pos < 0 || !registrarCancelamento(item)) return false;
    const [j] = fila.splice(pos, 1);
    clearTimeout(j.timer);
    apagarPendente(item);
    marcar(item, 'cancelado');
    j.ok(null);
    return true;
  }

  function comando(texto, canal, tiposPermitidos = null) {
    const t = String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/[?!.]+$/, '');
    if (tiposPermitidos && /^(ajuda whatsapp|como usar whatsapp)$/.test(t)) {
      return '*Pedidos no WhatsApp*\n• pedidos whatsapp — acompanhar áudios e consultas\n• pedido Wn — consultar\n• cancelar pedido Wn — interromper\n• retomar pedido Wn — recuperar um pedido pendente';
    }
    if (/^(ajuda whatsapp|como usar whatsapp)$/.test(t)) return '*O que posso fazer pelo WhatsApp*\n\n*Consultas*\n• quanto gastei hoje?\n• o que vence esta semana?\n• agenda de amanhã (ou agenda amanhã)\n\n*Tarefas*\n• pedidos whatsapp — acompanhar\n• pedido Wn — consultar\n• cancelar pedido Wn — cancelar na fila ou interromper uma leitura\n• retomar pedido Wn — retomar leitura ou transcrição\n• pesquisas — relatórios em andamento\n\n*Documentos e conversa*\n• envie arquivo com legenda ler, resumir, investigar ou guardar\n• nova conversa — limpar contexto recente\n• autorizações pendentes — conferir exclusões\n\n*Menus*\n• menu dinheiro, menu compras, menu agenda\n• opções — alternativa por texto\n\nVocê também pode escrever naturalmente. Algumas operações exigem autorização explícita.';
    const dono = chave(canal);
    const meus = E.itens.filter((i) => i.dono === dono && (!tiposPermitidos || tiposPermitidos.includes(i.tipo)));
    for (const i of meus) conferirRecuperacao(i);
    if (/^(?:desempenho whatsapp|metricas whatsapp)$/.test(t)) {
      const linhas=[];
      for(const tipo of Object.keys(ROTULO_TIPO)){
        const itens=meus.filter(i=>i.tipo===tipo);
        if(!itens.length)continue;
        const ms=itens.filter(i=>Number.isFinite(i.criadoEm)&&Number.isFinite(i.primeiraRespostaEm)&&i.primeiraRespostaEm>=i.criadoEm)
          .map(i=>i.primeiraRespostaEm-i.criadoEm).sort((a,b)=>a-b);
        const p95=ms.length?ms[Math.ceil(ms.length*.95)-1]:null;
        const sem=itens.length-ms.length;
        const duracoes=(inicio,fim)=>itens.filter(i=>Number.isFinite(i[inicio])&&Number.isFinite(i[fim])&&i[fim]>=i[inicio]).map(i=>i[fim]-i[inicio]).sort((a,b)=>a-b);
        const mostrarP95=a=>a.length?'P95 '+a[Math.ceil(a.length*.95)-1]+' ms ('+a.length+' amostras)':'sem amostra';
        const espera=duracoes('criadoEm','iniciouEm'), processamento=duracoes('iniciouEm','terminouEm');
        const estados=Object.entries(itens.reduce((acc,i)=>{const s=situacaoPedido(i,agora());if(Object.hasOwn(ROTULO,s))acc[s]=(acc[s]||0)+1;return acc;},Object.create(null))).map(([s,n])=>s.replace(/_/g,' ')+': '+n).join(', ');
        const tentativas=itens.reduce((n,i)=>n+(Number(i.tentativasResposta)||0),0);
        const aceitas=itens.reduce((n,i)=>n+(Number(i.respostasAceitas)||0),0);
        linhas.push('• '+ROTULO_TIPO[tipo]+': '+itens.length+' pedido(s); '+(p95===null?'P95 sem amostra':'P95 '+p95+' ms ('+ms.length+' amostras)')+
          '; '+sem+' sem feedback registrado; '+aceitas+'/'+tentativas+' respostas aceitas (instrumentação nova).'+
          '\n  Fila: '+mostrarP95(espera)+' · Processamento: '+mostrarP95(processamento)+'.'+
          (estados?'\n  Estados: '+estados+'.':''));
      }
      return '*Desempenho de pedidos desta conversa*\n'+(linhas.join('\n')||'Ainda não há amostras.')+
        '\nMeta de feedback inicial: até 3 s para pedidos demorados. Aceite do transporte não significa recibo de leitura. Consultas imediatas fora da fila não estão nesta medição. Amostra limitada ao histórico retido; fila e processamento usam os horários registrados, inclusive retomadas. Encerrado não significa sucesso de negócio.';
    }
    const historico=Array.isArray(estado.historicoAutorizacoes)?estado.historicoAutorizacoes:[];
    const autorizacoesDoPedido=i=>historico.filter(a=>a.pedido===i.id);
    const autorizacaoAtiva=a=>a.situacao==='consumida'||(a.situacao==='pendente'&&a.ate>agora());
    function rotuloPedido(i) {
      if (i.cancelamentoPendente) return 'cancelamento solicitado; aguardando interrupção';
      if (i.situacao!=='aguardando_autorizacao') return ROTULO[i.situacao] || 'desconhecido';
      const vinculadas=autorizacoesDoPedido(i);
      if (!vinculadas.length) return 'aguarda autorização; situação da aprovação não disponível neste histórico';
      const pendentes=vinculadas.filter(a=>a.situacao==='pendente'&&a.ate>agora()).length;
      const consumidas=vinculadas.filter(a=>a.situacao==='consumida').length;
      const encerradas=vinculadas.length-pendentes-consumidas;
      const partes=[];
      if (pendentes) partes.push(pendentes+' autorização(ões) pendente(s)');
      if (consumidas) partes.push(consumidas+' em execução ou confirmação de resultado');
      if (encerradas) partes.push(encerradas+' encerrada(s)');
      if (vinculadas.some(a=>a.situacao==='indeterminada')) partes.push('resultado indeterminado; confira antes de repetir');
      return partes.join('; ')+(pendentes?'; consulte autorizações pendentes':'')+'; aprovação não comprova conclusão da tarefa';
    }
    const linha = (i) => '• *' + i.id + '* · ' + (ROTULO_TIPO[i.tipo] || 'Pedido') + ' · ' + rotuloPedido(i);
    const seg = (ms) => (ms == null ? null : ms < 60000 ? Math.max(1, Math.round(ms / 1000)) + ' s' : Math.round(ms / 6000) / 10 + ' min');
    const detalhe = (i) => { const g = diagnostico(i, agora()); const partes = ['entrega: ' + { entregue: 'entregue', pendente: 'pendente', falhou: 'não confirmada', sem_resposta: 'sem resposta' }[g.entrega]];
      if (g.primeiraRespostaMs != null) partes.push('1ª resposta em ' + seg(g.primeiraRespostaMs)); if (g.totalMs != null) partes.push('total ' + seg(g.totalMs));
      return '\n' + partes.join(' · ') + (g.motivo ? '\nMotivo: ' + g.motivo : ''); };
    if (/^(?:pedidos ativos|tarefas ativas|o que esta rodando|o que estou aguardando)$/.test(t)) {
      const ativos=meus.filter(i=>{
        if (['fila','rodando','retomavel'].includes(i.situacao)) return true;
        if (i.situacao!=='aguardando_autorizacao') return false;
        const vinculadas=autorizacoesDoPedido(i);
        return !vinculadas.length || vinculadas.some(autorizacaoAtiva);
      });
      return ativos.length?'*Pedidos ativos desta conversa*\n'+ativos.slice(-12).reverse().map(linha).join('\n')+'\nConsulte o ID para ver o próximo passo.':'Nenhum pedido ativo nesta conversa.';
    }
    if (/^(?:cancelar|cancela|retomar|continuar) (?:aquele|esse|o ultimo) pedido$/.test(t)) {
      return 'Informe o ID do pedido para evitar agir sobre a tarefa errada.\n'+(meus.length?meus.slice(-8).reverse().map(linha).join('\n'):'Nenhum pedido recente nesta conversa.');
    }
    if (/^(?:pedidos (?:do )?whatsapp|meus pedidos whatsapp|acompanhar pedidos)$/.test(t)) return meus.length ? '*Pedidos recentes do WhatsApp*\n' + meus.slice(-8).reverse().map(linha).join('\n') + '\nPara cancelar um pedido na fila: *cancelar pedido Wn*.' : 'Nenhum pedido direto recente.';
    const m = t.match(/^(cancelar pedido|cancela pedido|pedido|status (?:do )?pedido)\s+(w\d+)$/);
    if (!m) return null;
    const item = meus.find((i) => i.id.toLowerCase() === m[2]);
    if (!item) return 'Não encontrei esse pedido nesta conversa.';
    if (m[1] === 'pedido' || m[1].startsWith('status')) return linha(item) + detalhe(item) + (item.situacao === 'retomavel' ?
      '\nEscreva *retomar pedido ' + item.id + '*.' + (Number.isFinite(item.arquivoAte) ? '\nDisponível até ' + new Date(item.arquivoAte).toLocaleString('pt-BR') + '.' : '') : '');
    if (item.cancelamentoPendente) return linha(item);
    if (!cancelarItem(item)) return linha(item) + '\nEsta etapa já começou e não aceita cancelamento.';
    return item.situacao === 'cancelado' ? '✅ Pedido *' + item.id + '* cancelado antes de continuar.' :
      'Cancelamento solicitado para *' + item.id + '*. Consulte o pedido para confirmar a interrupção.';
  }
  function retomar(id, canal, executar, responder, tiposPermitidos = null) {
    const i = E.itens.find((item) => item.id === id && item.dono === chave(canal));
    if (!i || (tiposPermitidos && !tiposPermitidos.includes(i.tipo))) return null;
    conferirRecuperacao(i);
    if (i.situacao === 'expirado') return Promise.resolve(responder('O prazo de recuperação deste pedido venceu. Envie o pedido original novamente.'));
    if (i.efeitoIniciado || i.situacao !== 'retomavel' || fila.length >= limiteFila) return null;
    marcar(i, 'fila');
    return enfileirar(i, executar, responder, true);
  }
  return { adicionar, comando, retomar, cancelarPeloPainel: (id) => cancelarItem(E.itens.find((i) => i.id === id)) };
}
module.exports = { avisoEspera, estadoExplicito, diagnostico, criarPedidosDiretos, ROTULO_TIPO, ETAPAS, situacaoPedido };
