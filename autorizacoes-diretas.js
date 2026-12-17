'use strict';

const { randomBytes, randomUUID } = require('node:crypto');
const { normalizarOpcao } = require('./util');
const { cifrar, decifrar } = require('./cripto');

function chavesDeEnquete(valor) {
  const s = String(valor || '').trim();
  if (!s) return [];
  const chaves = new Set([s]);
  const partes = s.split('_');
  if (partes.length >= 3 && partes[2]) chaves.add(partes[2]);
  return [...chaves];
}

function mesmaEnquete(a, b) {
  const cb = new Set(chavesDeEnquete(b));
  return chavesDeEnquete(a).some((x) => cb.has(x));
}

function criarAutorizacoesDiretas({ agora = Date.now, ttl = 5 * 60000, limite = 20, estado = null, salvarEstado = () => {}, campo = 'autorizacoesDiretasCifradas' } = {}) {
  const senha = () => estado && process.env.PONTE_SENHA;
  let fila = new Map();
  let bloqueada = false;

  function lerFila() {
    if (!estado?.[campo]) return;
    if (!senha()) { bloqueada = true; return; }
    try {
      const registros = JSON.parse(decifrar(Buffer.from(estado[campo], 'base64'), senha()).toString('utf8'));
      if (!Array.isArray(registros)) throw new Error('registro de autorizações inválido');
      const validos = registros.filter((p) => /^[a-f0-9]{8}$/.test(p?.codigo) && Number.isFinite(p.ate) && p.acao && typeof p.origem === 'string' && p.origem);
      fila = new Map(validos.map(p=>[p.codigo,p]));
    } catch { bloqueada = true; }
  }

  const pedidoValido = (v) => typeof v === 'string' && /^W[1-9]\d*$/.test(v);

  function anotar(p, situacao) {
    if (!estado || !p) return;
    p.id ||= randomUUID();
    const eventos = estado.historicoAutorizacoes || [];
    const anterior = eventos.find((i) => i.id === p.id);
    const registro = {
      id: p.id, origem: p.origem, canal: p.origem.startsWith('meu:') ? 'grupo Meu' : 'WhatsApp privado',
      tipo: p.acao.acao || p.acao.tipo,
      ...(pedidoValido(p.pedido) ? { pedido: p.pedido } : {}),
      ...(pedidoValido(p.confirmacao) ? { confirmacao: p.confirmacao } : {}),
      ...(p.enquete ? { enquete: p.enquete, campo } : {}),
      em: anterior?.em || agora(), ate: p.ate, atualizada: agora(), situacao,
    };
    const atualizados = [...eventos.filter((i) => i.id !== p.id), registro];
    // O limite se aplica ao histórico concluído, nunca a autorizações ainda
    // pendentes ou já consumidas cujo desfecho está em andamento.
    const emCurso = atualizados.filter(i=>['pendente','consumida'].includes(i.situacao));
    const finalizados = atualizados.filter(i=>!['pendente','consumida'].includes(i.situacao));
    const vagas = Math.max(0,120-emCurso.length);
    const manter = new Set([...emCurso,...(vagas ? finalizados.slice(-vagas) : [])]);
    estado.historicoAutorizacoes = atualizados.filter(i=>manter.has(i));
  }

  function trocar(proxima, p, situacao, adicionais = []) {
    if (bloqueada || (estado?.[campo] && !senha())) throw new Error('Não consegui abrir o registro de autorizações.');
    if (estado) {
      const anterior = estado[campo], historico = estado.historicoAutorizacoes;
      try {
        if (senha()) estado[campo] = cifrar(Buffer.from(JSON.stringify([...proxima.values()])), senha()).toString('base64');
        for (const [registro, status] of adicionais) anotar(registro, status);
        anotar(p, situacao);
        if (salvarEstado(true) === false) throw new Error('Não consegui gravar a autorização.');
      } catch (e) {
        if (anterior === undefined) delete estado[campo]; else estado[campo] = anterior;
        if (historico === undefined) delete estado.historicoAutorizacoes; else estado.historicoAutorizacoes = historico;
        throw e;
      }
    }
    fila = proxima;
  }

  function concluir(p, situacao) {
    if (!p || !['atendida', 'recusada', 'indeterminada'].includes(situacao)) return;
    if (estado && !(estado.historicoAutorizacoes || []).some(i=>i.id===p.id && i.situacao==='consumida')) return;
    trocar(fila, p, situacao);
  }

  function limpar() {
    const vencidos = [...fila.values()].filter(p=>p.ate<=agora());
    if (!vencidos.length) return;
    const proxima = new Map(fila);
    for (const p of vencidos) proxima.delete(p.codigo);
    trocar(proxima, null, null, vencidos.map(p=>[p,'expirada']));
  }

  function solicitar(origem, acao, { descricao, revisao, pedido }) {
    if (typeof origem !== 'string' || !origem.trim()) throw new Error('Origem da autorização inválida.');
    limpar();
    const proxima = new Map(fila);
    if (proxima.size >= limite) throw new Error('Limite de autorizações pendentes. Confirme ou cancele uma operação antes de solicitar outra.');
    let codigo;
    do { codigo = randomBytes(4).toString('hex'); } while (proxima.has(codigo));
    const p = { id: randomUUID(), codigo, origem, acao: JSON.parse(JSON.stringify(acao)), descricao: String(descricao).slice(0, 1000), revisao, ate: agora() + ttl, ...(pedidoValido(pedido) ? { pedido } : {}) };
    proxima.set(codigo, p);
    trocar(proxima, p, 'pendente');
    return { codigo, ate: p.ate };
  }

  function vincularEnquete(origem, codigo, enquete) {
    limpar();
    const p = fila.get(codigo);
    if (!p || p.origem !== origem) return false;
    const id = String(enquete || '').trim();
    if (!id) return false;
    if (p.enquete === id) return true;
    const proxima = new Map(fila);
    const atualizado = { ...p, enquete: id };
    proxima.set(codigo, atualizado);
    trocar(proxima, atualizado, 'pendente');
    return true;
  }

  function porEnquete(origem, enquete) {
    if (bloqueada) return null;
    try { limpar(); } catch { /* confere o que ainda está na memória */ }
    const p = [...fila.values()].find((x) => x.origem === origem && mesmaEnquete(x.enquete, enquete));
    if (p) return { estado: 'pendente', p };
    const historico = Array.isArray(estado?.historicoAutorizacoes) ? estado.historicoAutorizacoes : [];
    if (historico.some((i) => i && i.campo === campo && i.origem === origem && i.enquete && mesmaEnquete(i.enquete, enquete))) return { estado: 'encerrada' };
    return null;
  }

  function consumir(origem, codigo, situacao = 'consumida', confirmacao = null) {
    limpar();
    const p = fila.get(codigo);
    if (!p || p.origem !== origem) return null;
    const proxima = new Map(fila);
    proxima.delete(codigo);
    const registro = pedidoValido(confirmacao) ? { ...p, confirmacao } : p;
    trocar(proxima, registro, situacao);
    return registro;
  }

  function cancelar(origem, codigo) { return !!consumir(origem, codigo, 'cancelada'); }

  function lista(origem) {
    if (bloqueada) return 'O registro de autorizações está indisponível.';
    limpar();
    const l = [...fila.values()].filter((p) => p.origem === origem);
    return l.length ? '*Autorizações pendentes*\n' + l.map((p) => '• ' + p.descricao + ' — confirmar operação ' + p.codigo + ' (até '+new Date(p.ate).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+')\n  cancelar operação '+p.codigo).join('\n') :
      'Nenhuma autorização pendente nesta conversa.';
  }

  function interpretar(texto) {
    const t = normalizarOpcao(texto).replace(/[?!.]+$/, '');
    if (/^(autorizacoes|autorizacoes pendentes|confirmacoes pendentes)$/.test(t)) return { tipo: 'listar' };
    const m = t.match(/^(confirmar|cancelar) operacao ([a-f0-9]{8})$/);
    return m ? { tipo: m[1] === 'confirmar' ? 'confirmar' : 'cancelar', codigo: m[2] } : null;
  }

  lerFila();
  if (!bloqueada) {
    try {
      limpar();
      const historico = estado?.historicoAutorizacoes;
      if (Array.isArray(historico) && historico.some(i=>i.situacao==='consumida')) {
        estado.historicoAutorizacoes = historico.map(i=>i.situacao==='consumida'?{...i,situacao:'indeterminada',atualizada:agora()}:i);
        try { if (salvarEstado(true) === false) throw new Error('Gravação indisponível'); }
        catch(e) { estado.historicoAutorizacoes=historico; throw e; }
      }
    } catch { bloqueada=true; }
  }
  return { solicitar, vincularEnquete, porEnquete, consumir, cancelar, concluir, lista, interpretar };
}

module.exports = { criarAutorizacoesDiretas };
