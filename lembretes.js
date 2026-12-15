'use strict';
/**
 * Lembrete discreto "remédio da manhã" (PrEP sob demanda).
 * - Dias fixos (padrão sex, sáb, dom, seg) a partir de lembreteHora (padrão 08:00).
 * - Pede "tomei" / "não tomei"; repete de hora em hora até a resposta, e para aí.
 * - "teve hoje" / "teve ontem" / "teve 12/12": estende os lembretes diários até 2 dias
 *   depois da última relação (esquema 2+1+1 do Ministério da Saúde: dose dupla 2 a 24 h
 *   antes, 1 comprimido 24 h e 1 comprimido 48 h depois da dose dupla; se as relações
 *   continuarem, 1 por dia até 48 h depois da última).
 * Estado em estado.lembrete. Envio por `enviar(texto)` (WhatsApp).
 */
const { dia } = require('./saude');

const NOMES_DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

function criarLembretes({ cfg, estado, salvarEstado, enviar, log = () => {} }) {
  const L = (estado.lembrete = estado.lembrete || { historico: [] });
  const dias = (cfg.lembreteDias || ['sex', 'sab', 'dom', 'seg']).map((x) => NOMES_DIAS.indexOf(String(x).slice(0, 3).toLowerCase().replace('á', 'a')));
  const [hIni, mIni] = String(cfg.lembreteHora || '08:00').split(':').map(Number);
  const hFim = Number(cfg.lembreteHoraFim || 22);
  const intervaloMin = Number(cfg.lembreteIntervaloMin || 60);

  const hoje = () => dia();
  function devidoHoje(t = new Date()) {
    if (cfg.lembreteAtivo === false) return false;
    return dias.includes(t.getDay()) || (L.estenderAte && dia(t) <= L.estenderAte);
  }
  function registrar(resposta) {
    L.historico = [...(L.historico || []), { dia: hoje(), resposta, hora: new Date().toTimeString().slice(0, 5) }].slice(-60);
  }
  const br = (d) => d.split('-').reverse().slice(0, 2).join('/');

  async function tique() {
    const agora = new Date();
    if (!devidoHoje(agora)) return;
    if (L.dia !== hoje()) { L.dia = hoje(); L.confirmado = null; L.avisos = 0; L.ultimoAviso = 0; salvarEstado(); }
    if (L.confirmado) return;
    const min = agora.getHours() * 60 + agora.getMinutes();
    if (min < hIni * 60 + (mIni || 0) || agora.getHours() >= hFim) return;
    if (L.ultimoAviso && Date.now() - L.ultimoAviso < intervaloMin * 60000) return;
    L.ultimoAviso = Date.now();
    L.avisos = (L.avisos || 0) + 1;
    salvarEstado();
    const texto = L.avisos === 1
      ? '💊 Bom dia! Remédio da manhã. Já tomou? Responda *tomei* ou *não tomei*.'
      : `💊 Lembrete (${L.avisos}º): remédio da manhã. Responda *tomei* quando tomar, ou *não tomei*.`;
    try { await enviar(texto); log(`lembrete: remédio da manhã (${L.avisos}º aviso)`); } catch (e) { log(`! lembrete: ${e.message}`); }
  }

  /** Comando do dono no grupo (texto já normalizado, sem acento). Devolve a resposta ou null. */
  function comando(t) {
    if (/^(tomei|ja tomei|tomei sim|tomado|tomei o remedio|tomei remedio)$/.test(t)) {
      // o botão do menu existe todo dia: fora dos dias do remédio ele responde, em vez de não fazer nada
      if (!devidoHoje()) return /^(nao )?tomei$/.test(t) ? '💊 Hoje não é dia do remédio da manhã; não anotei nada.' : null;
      L.dia = hoje(); L.confirmado = 'tomei'; registrar('tomei'); salvarEstado();
      return '✅ Anotado: tomou hoje. Paro os lembretes de hoje.';
    }
    if (/^(nao tomei|ainda nao|nao vou tomar|hoje nao)$/.test(t)) {
      // o botão do menu existe todo dia: fora dos dias do remédio ele responde, em vez de não fazer nada
      if (!devidoHoje()) return /^(nao )?tomei$/.test(t) ? '💊 Hoje não é dia do remédio da manhã; não anotei nada.' : null;
      L.dia = hoje(); L.confirmado = 'nao'; registrar('nao tomei'); salvarEstado();
      return '📝 Anotado: não tomou hoje. Paro os lembretes de hoje.';
    }
    const teve = t.match(/^(?:teve|houve|rolou)(?: relacao)? (hoje|ontem|anteontem|(\d{1,2})\/(\d{1,2}))$/);
    if (teve) {
      const d = new Date();
      if (teve[1] === 'ontem') d.setDate(d.getDate() - 1);
      else if (teve[1] === 'anteontem') d.setDate(d.getDate() - 2);
      else if (teve[2]) { d.setMonth(Number(teve[3]) - 1, Number(teve[2])); if (d > new Date()) d.setFullYear(d.getFullYear() - 1); }
      const ate = new Date(d); ate.setDate(ate.getDate() + 2);
      const fim = dia(ate);
      if (!L.estenderAte || fim > L.estenderAte) L.estenderAte = fim;
      L.historico = [...(L.historico || []), { dia: dia(d), resposta: 'teve' }].slice(-60);
      salvarEstado();
      return `📝 Anotado (${br(dia(d))}). Vou lembrar todo dia até ${br(L.estenderAte)}: 1 por dia até 2 dias depois da última vez (esquema 2+1+1 do Ministério da Saúde).`;
    }
    if (/^(remedio|lembrete do remedio|remedio status)$/.test(t)) {
      const ult = (L.historico || []).slice(-6).map((h) => `${br(h.dia)} ${h.resposta}`).join(', ');
      return `💊 Lembretes: ${dias.map((x) => NOMES_DIAS[x]).join(', ')} às ${String(hIni).padStart(2, '0')}:${String(mIni || 0).padStart(2, '0')}, de ${intervaloMin} em ${intervaloMin} min até responder.` +
        (L.estenderAte && L.estenderAte >= hoje() ? ` Estendido até ${br(L.estenderAte)}.` : '') +
        `\nHoje: ${devidoHoje() ? (L.dia === hoje() && L.confirmado ? (L.confirmado === 'tomei' ? 'tomou' : 'não tomou') : 'aguardando') : 'sem lembrete'}.` +
        (ult ? `\nÚltimos: ${ult}.` : '');
    }
    return null;
  }

  return { tique, comando, devidoHoje };
}

module.exports = { criarLembretes };
