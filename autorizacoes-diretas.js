'use strict';

const { randomBytes, randomUUID } = require('node:crypto');
const { normalizarOpcao } = require('./util');
const { cifrar, decifrar } = require('./cripto');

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
      fila = new Map(registros.filter((p) => /^[a-f0-9]{8}$/.test(p?.codigo) && p.ate > agora() && p.acao && typeof p.origem === 'string')
        .slice(-limite).map((p) => [p.codigo, p]));
    } catch { bloqueada = true; }
  }

  const pedidoValido = (v) => typeof v === 'string' && /^W[1-9]\d*$/.test(v);

  function anotar(p, situacao) {
    if (!estado || !p) return;
    p.id ||= randomUUID();
    const eventos = estado.historicoAutorizacoes || [];
    const anterior = eventos.find((i) => i.id === p.id);
    const registro = {
      id: p.id, canal: p.origem.startsWith('meu:') ? 'grupo Meu' : 'WhatsApp privado',
      tipo: p.acao.acao || p.acao.tipo,
      ...(pedidoValido(p.pedido) ? { pedido: p.pedido } : {}),
      ...(pedidoValido(p.confirmacao) ? { confirmacao: p.confirmacao } : {}),
      em: anterior?.em || agora(), ate: p.ate, atualizada: agora(), situacao,
    };
    estado.historicoAutorizacoes = [...eventos.filter((i) => i.id !== p.id), registro].slice(-120);
  }

  function trocar(proxima, p, situacao) {
    if (bloqueada) throw new Error('Não consegui abrir o registro de autorizações.');
    if (estado) {
      const anterior = estado[campo], historico = estado.historicoAutorizacoes;
      try {
        if (senha()) estado[campo] = cifrar(Buffer.from(JSON.stringify([...proxima.values()])), senha()).toString('base64');
        anotar(p, situacao);
        salvarEstado(true);
      } catch (e) {
        if (anterior === undefined) delete estado[campo]; else estado[campo] = anterior;
        if (historico === undefined) delete estado.historicoAutorizacoes; else estado.historicoAutorizacoes = historico;
        throw e;
      }
    }
    fila = proxima;
  }

  function concluir(p, situacao) {
    if (['atendida', 'recusada', 'indeterminada'].includes(situacao)) trocar(fila, p, situacao);
  }

  function limpar() {
    for (const [k, p] of fila) if (p.ate <= agora()) fila.delete(k);
  }

  function solicitar(origem, acao, { descricao, revisao, pedido }) {
    limpar();
    const proxima = new Map(fila);
    while (proxima.size >= limite) proxima.delete(proxima.keys().next().value);
    let codigo;
    do { codigo = randomBytes(4).toString('hex'); } while (proxima.has(codigo));
    const p = { id: randomUUID(), codigo, origem, acao: JSON.parse(JSON.stringify(acao)), descricao: String(descricao).slice(0, 1000), revisao, ate: agora() + ttl, ...(pedidoValido(pedido) ? { pedido } : {}) };
    proxima.set(codigo, p);
    trocar(proxima, p, 'pendente');
    return { codigo, ate: p.ate };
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
    return l.length ? '*Autorizações pendentes*\n' + l.map((p) => '• ' + p.descricao + ' — confirmar operação ' + p.codigo).join('\n') :
      'Nenhuma autorização pendente nesta conversa.';
  }

  function interpretar(texto) {
    const t = normalizarOpcao(texto).replace(/[?!.]+$/, '');
    if (/^(autorizacoes|autorizacoes pendentes|confirmacoes pendentes)$/.test(t)) return { tipo: 'listar' };
    const m = t.match(/^(confirmar|cancelar) operacao ([a-f0-9]{8})$/);
    return m ? { tipo: m[1] === 'confirmar' ? 'confirmar' : 'cancelar', codigo: m[2] } : null;
  }

  lerFila();
  return { solicitar, consumir, cancelar, concluir, lista, interpretar };
}

module.exports = { criarAutorizacoesDiretas };
