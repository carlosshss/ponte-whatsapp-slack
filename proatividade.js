'use strict';
// T-0244/R13 — Proatividade v2: gerenciador de assuntos acompanhados, importância (urgente ×
// relevante × informativo) e correções do motor (follow-up bloqueado não conta como enviado;
// alerta relevante bloqueado é adiado, nunca eliminado em silêncio; entrega efetiva antes de
// concluir). Freios e persistência da R7 preservados.
const { createHash } = require('node:crypto');
const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Entidades de um assunto para dedupe semântico (produto, instituição, condição). */
const tokens2 = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((p) => p.length > 3 && !['quando', 'para', 'com', 'sem', 'mais', 'isso', 'avisa', 'avisar', 'acompanhar', 'acompanha', 'novidade', 'quero', 'preciso'].includes(p));

function criarProatividade({ estado, salvarEstado = () => {}, cfg = {}, avisar, perguntar, log = () => {}, agora = Date.now }) {
  const P = (estado.proatividade = estado.proatividade || {});
  P.off = P.off || {};
  P.doDia = P.doDia || { dia: '', n: {} };
  P.vistos = P.vistos || {};
  P.assuntos = P.assuntos || [];
  P.sugestoes = P.sugestoes || {};
  P.adiados = P.adiados || [];
  // R24: dia e hora de São Paulo (antes UTC: o "dia" virava às 21h e a janela 8-22 deslocava 3h no S20 em UTC)
  const H = require('./hora-sp');
  const hoje = () => H.dia(agora());
  const naJanela = () => {
    // o painel (Assistente > Configurações) grava em estado.assistenteCfg; vale por cima do config.json
    const m = String(((estado && estado.assistenteCfg) || {}).janelaProativa || cfg.janelaProativa || '8-22').match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
    if (!m) return true;
    const h = H.partes(agora()).hora, a = Number(m[1]), b = Number(m[2]);
    return a === b ? true : (a < b ? h >= a && h < b : h >= a || h < b);
  };
  const tetoDe = (importancia) => (importancia === 'urgente' ? Infinity : importancia === 'informativo' ? 1 : (Number(((estado && estado.assistenteCfg) || {}).maxProativosDia) || Number(cfg.maxProativosDia) || 3));

  async function alertar({ categoria, texto, tipo = 'resumos', comDescarte = true, importancia = 'relevante' }) {
    if (P.off[categoria]) return 'descartado';
    if (P.doDia.dia !== hoje()) P.doDia = { dia: hoje(), n: {} };
    const teto = tetoDe(importancia);
    const chave = createHash('sha256').update(String(categoria) + '|' + String(texto)).digest('hex');
    if (P.vistos[chave] && agora() - P.vistos[chave] < 8 * 3600000) return 'duplicado';
    if (importancia !== 'urgente') {
      if (!naJanela()) {
        if (importancia === 'relevante') { adiar({ categoria, texto, tipo, comDescarte, importancia }); return 'adiado'; }
        return 'fora da janela';
      }
      if ((P.doDia.n[categoria] || 0) >= teto) {
        if (importancia === 'relevante') { adiar({ categoria, texto, tipo, comDescarte, importancia }); return 'adiado'; }
        return 'teto do dia';
      }
    }
    P.doDia.n[categoria] = (P.doDia.n[categoria] || 0) + 1;
    salvarEstado();
    try {
      const r = await avisar(texto, tipo);
      if (r === false) throw new Error('entrega não confirmada');
    } catch (e) {
      // R17: entrega NÃO confirmada não conta como enviada; a notificação volta para a fila.
      P.doDia.n[categoria] = Math.max(0, (P.doDia.n[categoria] || 1) - 1);
      adiar({ categoria, texto, tipo, comDescarte, importancia });
      log('! proatividade: entrega falhou, reagendado (' + String(e && e.message || e).slice(0, 60) + ')');
      return 'adiado';
    }
    P.vistos[chave] = agora(); // dedupe só DEPOIS da entrega confirmada
    for (const [k, v] of Object.entries(P.vistos)) if (agora() - v > 48 * 3600000) delete P.vistos[k];
    salvarEstado();
    if (comDescarte) await Promise.resolve(perguntar(`Avisos de ${categoria}`, ['Manter', `desligar aviso ${tipo}`])).catch(() => false);
    return 'enviado';
  }

  /** Fila de adiados sem duplicação; lotada, registra e preserva o mais antigo relevante. */
  function adiar(item) {
    const h = createHash('sha256').update(String(item.categoria) + '|' + String(item.texto)).digest('hex');
    if (P.adiados.some((p) => p.h === h || (p.categoria === item.categoria && p.texto === item.texto))) { salvarEstado(); return; }
    if (P.adiados.length >= 50) {
      const i = P.adiados.findIndex((p) => p.importancia === 'informativo');
      if (i >= 0) P.adiados.splice(i, 1);
      else if (item.importancia === 'informativo') return;
      else if (P.adiados.length === 50) log('! proatividade: mais de 50 avisos relevantes pendentes');
    }
    P.adiados.push({ ...item, h, em: agora() });
    salvarEstado();
  }

  /** Assunto acompanhado: objetivo, prazo, estado, última verificação, próxima ação e frequência.
   *  T-0252/R19: dedupe SEMÂNTICO — assunto equivalente (mesmas entidades/condição) é reaproveitado
   *  e atualizado, nunca duplicado. */
  function assunto({ id, assunto: nome, objetivo = '', prazo = 0, pergunta = '', frequenciaH = 24, soNovidade = false, entidade = null, condicao = null, chave: chaveSem = null }) {
    // R20: com entidade/condição, a identidade é a chave SEMÂNTICA (tipo:referência:condição)
    const chave = chaveSem || [...new Set([...tokens2(nome), ...tokens2(objetivo), ...tokens2(pergunta)])].sort().join('|');
    const existente = chave && P.assuntos.find((x) => x.estado !== 'encerrado' && x.chave === chave);
    const a = existente || P.assuntos.find((x) => x.id === id) || { id, criado: agora(), perguntadoEm: 0, mudouEm: 0 };
    if (entidade) a.entidade = entidade;
    if (condicao) a.condicao = condicao;
    if (chaveSem) a.chave = chaveSem;
    a.verificacoes = a.verificacoes || []; a.notificacoes = a.notificacoes || []; a.notificados = a.notificados || [];
    Object.assign(a, { chave: a.chave || chave, assunto: nome || a.assunto, objetivo: objetivo || a.objetivo, prazo: Number(prazo) || a.prazo || 0, pergunta: pergunta || a.pergunta, frequenciaH: Number(frequenciaH) || a.frequenciaH || 24, soNovidade: soNovidade || a.soNovidade, estado: a.estado && a.estado !== 'encerrado' && a.estado !== 'com erro' ? a.estado : 'pendente', verificadoEm: a.verificadoEm || 0 });
    // R31: novo começa 'pendente'; só vira 'ativo' depois da 1ª leitura real (testar/tique)
    if (!P.assuntos.includes(a)) P.assuntos.push(a);
    P.mencionado = { id: a.id, em: agora() };
    salvarEstado();
    return existente ? { ...a, reaproveitado: true } : a;
  }
  const achar = (trecho) => {
    const n = norm(trecho).trim();
    const ativos = P.assuntos.filter((a) => a.estado !== 'encerrado');
    const direto = ativos.find((a) => norm(a.id).includes(n) || norm(a.assunto).includes(n) || norm(a.objetivo).includes(n));
    if (direto) return direto;
    // R20: "para de acompanhar o café" acha "o preço de Café Melitta 500g" por palavras em comum
    const alvo = tokens2(trecho).concat(norm(trecho).split(/\W+/).filter((p) => p.length === 3 || p.length === 4));
    let melhor = null, nota = 0;
    for (const a of ativos) {
      const t = norm([a.assunto, a.objetivo, a.entidade && a.entidade.ref, a.entidade && a.entidade.tipo].join(' '));
      const k = alvo.filter((p) => p && t.includes(p)).length;
      if (k > nota) { melhor = a; nota = k; }
    }
    return melhor;
  };
  /** R31: "para de acompanhar ele/isso" → o acompanhamento citado por último (criado, confirmado ou listado). */
  const PRONOME = /^(?:ele|ela|isso|esse|essa|este|esta|dele|dela|disso|o ultimo|a ultima|esse acompanhamento|este acompanhamento)$/;
  function mencionar(id) { P.mencionado = { id, em: agora() }; salvarEstado(); }
  const acharComPronome = (trecho) => {
    const n = norm(trecho).trim();
    if (!n || PRONOME.test(n)) {
      const m = P.mencionado && P.assuntos.find((a) => a.id === P.mencionado.id && a.estado !== 'encerrado');
      return m || null;
    }
    return achar(trecho);
  };
  function mudar(trecho, estado2) {
    const a = acharComPronome(trecho);
    if (!a) return null;
    a.estado = estado2;
    salvarEstado();
    return a;
  }
  /** Integrações avisam mudança relevante; "só me avisa quando houver novidade" depende disso. */
  function registrarMudanca(id) {
    const a = P.assuntos.find((x) => x.id === id);
    if (!a) return false;
    a.mudouEm = agora();
    salvarEstado();
    return true;
  }
  function listar() {
    return P.assuntos.filter((a) => a.estado !== 'encerrado').map((a) => ({ id: a.id, assunto: a.assunto, estado: a.estado, prazo: a.prazo, verificadoEm: a.verificadoEm,
      entidade: a.entidade || null, condicao: a.condicao || null, motivo: a.motivo || null, falhas: a.falhas || 0, proximaEm: a.proximaEm || 0,
      ultimaVerificacao: (a.verificacoes || []).at(-1) || null, ultimaNotificacao: (a.notificacoes || []).at(-1) || null, novidade: a.ultimaNovidade || null,
      temVerificador: !!verificadorPara(a) }));
  }
  /** R20: muda só a condição ("me avisa somente quando baixar 10%"), mantendo histórico e referência. */
  function alterar(trecho, condicao) {
    const a = achar(trecho); if (!a || !condicao) return null;
    a.condicao = { ...condicao }; a.soNovidade = true; if (a.estado === 'pausado') a.estado = 'ativo';
    salvarEstado(); return a;
  }

  /** Verificadores reais: cada assunto é observado por um módulo (preços, encomendas...).
   *  Sem verificador compatível, o agente NÃO diz que está acompanhando (só oferece lembrete). */
  const verificadores = [];
  function registrarVerificador({ nome, palavras = [], tipo = null, verificar, intervaloMin = 0 }) { verificadores.push({ nome, tipo: tipo || nome, palavras: palavras.map(norm), verificar, intervaloMin }); }
  // R20: assunto com entidade usa o verificador do TIPO (não a primeira palavra que bater)
  const verificadorPara = (x) => {
    if (x && typeof x === 'object' && x.entidade) return verificadores.find((v) => v.tipo === x.entidade.tipo) || null;
    const t = norm(typeof x === 'object' && x ? [x.assunto, x.objetivo].join(' ') : String(x || ''));
    return verificadores.find((v) => v.palavras.some((p) => t.includes(p))) || null;
  };
  const guardar = (lista, item, n = 20) => { lista.push(item); while (lista.length > n) lista.shift(); };
  /** Condição do dono aplicada sobre o VALOR observado (preço): queda, queda ≥ N%, abaixo de X. */
  function avaliarValor(a, r) {
    const v = Number(r.valor); if (!Number.isFinite(v)) return r;
    // R25: o verificador diz ONDE está o preço (Amazon, Fort, Brasil Atacadista…); o aviso leva a loja
    const onde = r.loja ? ` em ${r.loja}` : '';
    if (!Number.isFinite(a.referencia)) { a.referencia = v; return { ...r, mudou: false, relevante: false, resumo: r.resumo || `preço de referência: ${brl(v)}${onde}` }; }
    // Queda de mais de 95% não é promoção: é dado errado guardado antes (ex.: centavos lidos como reais).
    // A referência passa a ser o valor atual, sem aviso.
    const absurdo = (x) => v > 0 && Number.isFinite(x) && x > v * 20;
    if (absurdo(a.referencia) || absurdo(a.ultimoAvisado)) { a.referencia = v; delete a.ultimoAvisado; return { ...r, mudou: false, relevante: false, resumo: `preço de referência corrigido: ${brl(v)}${onde}` }; }
    const c = a.condicao || { tipo: 'queda' }, base = Number.isFinite(a.ultimoAvisado) ? a.ultimoAvisado : a.referencia;
    if (c.tipo === 'abaixo' && v <= c.valor) return { ...r, atingido: true, resumo: `chegou a ${brl(v)}${onde} (alvo ${brl(c.valor)})` };
    if (c.tipo === 'queda_pct' && v <= a.referencia * (1 - c.pct / 100)) return { ...r, mudou: true, relevante: true, chaveNovidade: 'v' + v, resumo: `baixou ${Math.round((1 - v / a.referencia) * 100)}%: ${brl(v)}${onde} (era ${brl(a.referencia)})` };
    if (c.tipo === 'queda' && v < base - 0.004) return { ...r, mudou: true, relevante: true, chaveNovidade: 'v' + v, resumo: `baixou para ${brl(v)}${onde} (era ${brl(base)})` };
    return { ...r, mudou: false, relevante: false };
  }

  const SEM_FONTE = /n[aã]o (?:est[aá] )?(?:conectad|ligad|configurad)|sem acesso|n[aã]o h[aá] verifica/i;
  async function entregarPendente(p) {
    if (!p || !P.adiados.includes(p)) return 'ignorado';
    const resultado = await alertar(p).catch(() => 'erro');
    if (['enviado', 'duplicado', 'descartado'].includes(resultado)) {
      const i = P.adiados.indexOf(p);
      if (i >= 0) P.adiados.splice(i, 1);
      salvarEstado();
    }
    return resultado;
  }
  let emTique = false;
  async function tique() {
    if (emTique) return; // R15: reentrância não duplica follow-ups nem avisos
    emTique = true;
    const fila = P.adiados.slice();
    try {
    for (const a of P.assuntos) {
      if (a.estado === 'pausado' || a.estado === 'encerrado') continue;
      if (a.prazo && a.prazo < agora() - 7 * 86400000) { a.estado = 'encerrado'; salvarEstado(); continue; } // sem atividade: encerra
      // R17/R20: verificação real (estado anterior × atual), com backoff, histórico e estado honesto
      const ver = verificadorPara(a);
      if (ver) {
        if (a.proximaEm && agora() < a.proximaEm) continue; // frequência/backoff
        let r = null, erro = null;
        try { r = await ver.verificar(a); } catch (e) { erro = String((e && e.message) || e).slice(0, 120); }
        a.verificacoes = a.verificacoes || []; a.notificacoes = a.notificacoes || []; a.notificados = a.notificados || [];
        if (!r || r.disponivel === false) { // fonte fora: diz a verdade e tenta de novo sozinho
          a.falhas = (a.falhas || 0) + 1; a.motivo = (r && r.motivo) || erro || 'fonte sem resposta';
          a.estado = ['pendente', 'sem_fonte'].includes(a.estado) ? (SEM_FONTE.test(a.motivo) ? 'sem_fonte' : 'pendente') : 'indisponivel';
          a.proximaEm = agora() + Math.min(6 * 3600000, 10 * 60000 * 2 ** Math.min(6, a.falhas - 1));
          guardar(a.verificacoes, { em: agora(), ok: false, resumo: a.motivo });
          if (a.falhas === 3) await alertar({ categoria: 'integracoes', texto: `⚠️ Não consigo verificar ${a.assunto} desde ${new Date(a.verificacoes.at(-3).em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}: ${a.motivo}. Sigo tentando sozinho.`, comDescarte: false, importancia: 'informativo' }).catch(() => {});
          salvarEstado(); continue;
        }
        const ativouAgora = ['pendente', 'sem_fonte'].includes(a.estado) && a.avisarAtivacao;
        delete a.avisarAtivacao;
        if (['indisponivel', 'com erro', 'pendente', 'sem_fonte'].includes(a.estado)) { a.estado = 'ativo'; a.motivo = null; }
        if (ativouAgora) await alertar({ categoria: 'follow-up', texto: `✅ Agora consigo verificar ${a.assunto}: o acompanhamento está ativo.`, comDescarte: false, importancia: 'informativo' }).catch(() => {});
        a.falhas = 0; a.verificadoEm = agora(); a.proximaEm = ver.intervaloMin ? agora() + ver.intervaloMin * 60000 : 0;
        r = avaliarValor(a, r);
        guardar(a.verificacoes, { em: agora(), ok: true, resumo: String(r.resumo || (r.mudou ? 'mudou' : 'sem mudança')).slice(0, 160) });
        const jaAvisado = r.chaveNovidade && a.notificados.includes(r.chaveNovidade);
        if (r.atingido) {
          const aviso = { categoria: 'follow-up', texto: `✅ ${a.assunto}: ${r.resumo || 'objetivo atingido — acompanhamento encerrado'}`, comDescarte: false, importancia: 'relevante' };
          a.estado = 'encerrado';
          adiar(aviso); // persiste encerramento e aviso juntos antes de aguardar a entrega
          const res = await entregarPendente(P.adiados.find((p) => p.categoria === aviso.categoria && p.texto === aviso.texto));
          guardar(a.notificacoes, { em: agora(), texto: String(r.resumo || '').slice(0, 160), resultado: res });
          continue;
        }
        if (r.mudou && !jaAvisado) { a.mudouEm = agora(); a.ultimaNovidade = String(r.resumo || '').slice(0, 300); }
        if (jaAvisado || (!r.mudou && (a.soNovidade || a.entidade))) { salvarEstado(); continue; } // R20: só novidade relevante e inédita
        if (!r.mudou && a.perguntadoEm && agora() - a.perguntadoEm < (a.frequenciaH || 24) * 3600000) { salvarEstado(); continue; } // status periódico
        const r2 = await alertar({ categoria: 'follow-up', texto: `📌 ${a.assunto}: ${r.resumo || a.pergunta || 'novidade no assunto'}`, comDescarte: false, importancia: r.mudou ? 'relevante' : 'informativo' }).catch(() => 'erro');
        guardar(a.notificacoes, { em: agora(), texto: String(r.resumo || '').slice(0, 160), resultado: r2 });
        if (r2 === 'enviado' || r2 === 'adiado') {
          if (r.chaveNovidade) { a.notificados.push(r.chaveNovidade); a.notificados = a.notificados.slice(-200); }
          if (Number.isFinite(Number(r.valor))) a.ultimoAvisado = Number(r.valor);
        }
        if (r2 === 'enviado') a.perguntadoEm = agora();
        salvarEstado();
        continue;
      }
      if (a.perguntadoEm && agora() - a.perguntadoEm < (a.frequenciaH || 24) * 3600000) continue; // genérico: respeita frequência
      if (a.soNovidade && !a.mudouEm) continue; // "só me avisa quando houver novidade"
      const r = await alertar({ categoria: 'follow-up', texto: `📌 ${a.assunto}: ${a.pergunta || 'segue em acompanhamento'}`, comDescarte: false, importancia: a.soNovidade ? 'relevante' : 'informativo' }).catch(() => 'erro');
      // ENTREGA efetiva é o que marca; bloqueado volta a tentar na próxima (R13)
      if (r === 'enviado') { a.perguntadoEm = agora(); a.verificadoEm = agora(); salvarEstado(); }
    }
    // libera o que foi adiado quando a janela abre (sem duplicar: passa pelo dedupe)
    if (naJanela() && P.adiados.length) {
      for (const p of fila) await entregarPendente(p);
    }
    P.assuntos = P.assuntos.filter((a) => a.estado !== 'encerrado' || agora() - (a.verificadoEm || a.criado || 0) < 30 * 86400000);
    salvarEstado();
    } finally { emTique = false; }
  }

  /** R20: acompanhamentos antigos ganham entidade/condição/chave semântica; equivalentes são
   *  fundidos (fica o mais antigo, com histórico) — sem apagar nada que o dono não pediu. */
  function migrar(interpretar) {
    if (typeof interpretar !== 'function') return 0;
    let fundidos = 0;
    for (const a of P.assuntos) {
      if (a.estado === 'encerrado' || a.entidade) continue;
      const i = interpretar([a.assunto, a.objetivo].filter(Boolean).join(' — '));
      if (i) { a.entidade = i.entidade; a.condicao = a.condicao || i.condicao; a.chave = i.chave; a.assunto = i.rotulo; }
      a.verificacoes = a.verificacoes || []; a.notificacoes = a.notificacoes || []; a.notificados = a.notificados || [];
    }
    const porChave = new Map();
    for (const a of [...P.assuntos].sort((x, y) => (x.criado || 0) - (y.criado || 0))) {
      if (a.estado === 'encerrado' || !a.chave) continue;
      const dono = porChave.get(a.chave);
      if (!dono) { porChave.set(a.chave, a); continue; }
      dono.verificacoes = [...(dono.verificacoes || []), ...(a.verificacoes || [])].slice(-20);
      dono.notificados = [...new Set([...(dono.notificados || []), ...(a.notificados || [])])].slice(-200);
      a.estado = 'encerrado'; a.motivo = 'duplicado de ' + dono.id; a.verificadoEm = agora(); fundidos++;
    }
    if (fundidos) log('proatividade: ' + fundidos + ' acompanhamento(s) duplicado(s) fundido(s)');
    salvarEstado();
    return fundidos;
  }

  async function sugerir(chave, texto) {
    if (P.sugestoes[chave] && agora() - P.sugestoes[chave] < 7 * 86400000) return false;
    P.sugestoes[chave] = agora();
    salvarEstado();
    await alertar({ categoria: 'sugestao', texto, comDescarte: false, importancia: 'informativo' });
    return true;
  }

  /** R20: primeira verificação na hora do pedido (marca a base) — a confirmação ao dono depende dela. */
  async function testar(id) {
    const a = P.assuntos.find((x) => x.id === id); if (!a) return { ok: false, motivo: 'acompanhamento não encontrado' };
    const ver = verificadorPara(a); if (!ver) return { ok: false, semRotina: true, motivo: 'não há verificação automática para isso' };
    let r = null, erro = null;
    try { r = await ver.verificar(a); } catch (e) { erro = String((e && e.message) || e).slice(0, 120); }
    a.verificacoes = a.verificacoes || [];
    if (!r || r.disponivel === false) {
      // R31: a primeira leitura falhou → o acompanhamento NÃO está ativo. 'sem_fonte' quando a
      // integração nem está ligada; 'pendente' quando só falhou agora. O motor tenta sozinho e avisa
      // quando ativar de verdade.
      a.motivo = (r && r.motivo) || erro || 'fonte sem resposta';
      a.estado = a.estado === 'ativo' && a.verificadoEm ? 'indisponivel' : SEM_FONTE.test(a.motivo) ? 'sem_fonte' : 'pendente';
      a.falhas = 1; a.proximaEm = agora() + 10 * 60000;
      if (a.estado !== 'indisponivel') a.avisarAtivacao = true; // o dono ouviu "não está ativo": avisar quando ativar
      guardar(a.verificacoes, { em: agora(), ok: false, resumo: a.motivo }); salvarEstado();
      return { ok: false, motivo: a.motivo, estado: a.estado };
    }
    r = avaliarValor(a, r);
    a.estado = 'ativo'; a.motivo = null; a.falhas = 0; a.verificadoEm = agora(); a.proximaEm = ver.intervaloMin ? agora() + ver.intervaloMin * 60000 : 0;
    guardar(a.verificacoes, { em: agora(), ok: true, resumo: String(r.resumo || 'base marcada').slice(0, 160) }); salvarEstado();
    return { ok: true, resumo: r.resumo || null, valor: Number.isFinite(Number(r.valor)) ? Number(r.valor) : null };
  }

  return { alertar, tetoDe, assunto, tique, mencionar, acharComPronome, sugerir, registrarMudanca, listar, achar, registrarVerificador, verificadorPara, alterar, migrar, testar,
    pausar: (t) => mudar(t, 'pausado'), retomar: (t) => mudar(t, 'ativo'), encerrar: (t) => mudar(t, 'encerrado'),
    desligar: (c) => { P.off[c] = true; salvarEstado(); } };
}

module.exports = { criarProatividade };
