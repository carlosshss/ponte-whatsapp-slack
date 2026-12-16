'use strict';

const { createHash } = require('node:crypto');
const { cifrar, decifrar } = require('./cripto');

const CAMPO = 'adiadosSilencioCifrados';
const LIMITE = 100;
const VALIDADE = 24 * 3600000;
const PRAZO_ENTRE_AVISOS = 5000;
const REVISAR_EM = 60000;

function criarAvisosAdiados({ estado, salvarEstado, log, silencio, origem, decidir, entregar, registrar, ordem = null, entregarLote = null }) {
  const itens = new Map();
  let timer = null, processando = false, processamentoBloqueado = false;
  const senha = () => process.env.PONTE_SENHA;
  const idDe = (p) => createHash('sha256').update(JSON.stringify([p.origem, p.tipo, p.texto])).digest('hex');

  function trocar(proximos) {
    if (processamentoBloqueado || (estado[CAMPO] && !senha())) return false;
    if (senha()) {
      const anterior = estado[CAMPO];
      try {
        if (proximos.size) estado[CAMPO] = cifrar(Buffer.from(JSON.stringify([...proximos.values()])), senha()).toString('base64');
        else delete estado[CAMPO];
        if (salvarEstado(true) === false) throw new Error('Armazenamento indisponível.');
      } catch {
        if (anterior === undefined) delete estado[CAMPO]; else estado[CAMPO] = anterior;
        log('! avisos: fila cifrada do horário de silêncio indisponível');
        return false;
      }
    }
    itens.clear();
    for (const [id, p] of proximos) itens.set(id, p);
    return true;
  }

  function alterar(id, registro) {
    const proximos = new Map(itens);
    if (registro) proximos.set(id, registro); else proximos.delete(id);
    return trocar(proximos);
  }

  function restaurar() {
    if (!estado[CAMPO] || !senha()) return;
    try {
      const dados = JSON.parse(decifrar(Buffer.from(estado[CAMPO], 'base64'), senha()).toString('utf8'));
      if (!Array.isArray(dados)) throw new Error('fila inválida');
      for (const p of dados.slice(-LIMITE)) {
        if (!p || typeof p.texto !== 'string' || typeof p.tipo !== 'string' || !p.origem ||
            !Number.isFinite(p.ate) || p.id !== idDe(p)) continue;
        itens.set(p.id, p);
      }
    } catch {
      processamentoBloqueado = true;
      log('! avisos: não foi possível ler a fila cifrada do horário de silêncio');
    }
  }

  function programar(ms = REVISAR_EM) {
    if (timer || processando || !itens.size) return;
    timer = setTimeout(() => {
      timer = null;
      processar().catch(() => log('! avisos: não foi possível liberar a fila do horário de silêncio'));
    }, ms);
    timer.unref?.();
  }

  async function processar() {
    if (processando) return;
    processando = true;
    let aguardar = REVISAR_EM;
    try {
      // T-0232/R4: o que sai do silêncio sai em ordem de prioridade e, quando vários itens se
      // liberam juntos para o mesmo destino, viram UM digest (0 perda: cada item é registrado).
      const liberados = [];
      for (const p of [...itens.values()]) {
        const situacao = p.emEnvio ? 'desconhecido' : p.ate <= Date.now() ? 'expirado' : decidir(p);
        if (situacao === 'esperar') continue;
        if (situacao !== 'liberar') {
          if (!alterar(p.id, null)) break;
          registrar(situacao, p);
          continue;
        }
        if (silencio()) continue;
        liberados.push(p);
      }
      if (liberados.length) {
        if (typeof ordem === 'function') liberados.sort((a, b) => ordem(a) - ordem(b));
        const porDestino = new Map();
        for (const p of liberados) {
          const k = JSON.stringify(p.origem);
          if (!porDestino.has(k)) porDestino.set(k, []);
          porDestino.get(k).push(p);
        }
        const grupo = porDestino.values().next().value; // um destino por passo, mesmo ritmo de antes
        let travou = false;
        for (const p of grupo) if (!alterar(p.id, { ...p, emEnvio: true })) { travou = true; break; }
        if (!travou) {
          try {
            if (grupo.length === 1 || typeof entregarLote !== 'function') await entregar(grupo[0]);
            else await entregarLote(grupo);
          } catch {
            for (const p of grupo) registrar('desconhecido', p);
          }
          for (const p of grupo) alterar(p.id, null);
          aguardar = PRAZO_ENTRE_AVISOS;
        }
      }
    } finally {
      processando = false;
      programar(aguardar);
    }
  }

  function adiar(texto, tipo, quantidade, origemOriginal = origem()) {
    const p = { texto, tipo, quantidade, origem: origemOriginal, ate: Date.now() + VALIDADE };
    if (!p.origem?.numero && !p.origem?.grupo) return false;
    p.id = idDe(p);
    if (itens.has(p.id)) return true;
    if (itens.size >= LIMITE || !alterar(p.id, p)) return false;
    programar();
    return true;
  }

  restaurar();
  programar();
  return { adiar, total: () => itens.size, processar };
}

module.exports = { criarAvisosAdiados };
