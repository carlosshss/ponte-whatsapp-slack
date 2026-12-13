'use strict';

const { normalizarOpcao } = require('./util');
const HORA = 3600000;
const TEMAS = {
  retomar: 'Quando uma opção fica antiga, mostrar como retomar o pedido sem começar tudo de novo.',
  entender: 'Quando o pedido não for entendido, sugerir um caminho do menu ou perguntar só o que faltou.',
  erro: 'Quando uma ação falhar, explicar se algo foi salvo e mostrar como tentar novamente.',
};

function criarAcompanhamento({ estado, salvarEstado, perguntar, avisar, melhorar, agora = Date.now }) {
  const A = (estado.acompanhamento = estado.acompanhamento || {});
  A.sugestoes = A.sugestoes || [];
  A.sinais = A.sinais || {};
  let emCurso = false;

  // Só guarda o tipo de dificuldade, sem o conteúdo das mensagens ou o nome de contatos.
  function registrar(resposta) {
    const t = normalizarOpcao(typeof resposta === 'string' ? resposta : resposta?.texto || '');
    const tema = /pedido ja terminou|comec[ae] de novo|opcao antiga|sessao expirou/.test(t) ? 'retomar'
      : /\bnao entendi\b/.test(t) ? 'entender'
      : /\bnao consegui\b|\bnao deu certo\b/.test(t) ? 'erro' : null;
    if (!tema) return;
    A.sinais[tema] = Math.min(100, (A.sinais[tema] || 0) + 1);
    salvarEstado();
  }

  async function tique() {
    const em = agora(), hora = Math.floor(em / HORA);
    if (emCurso || A.hora === hora || !Object.keys(A.sinais).length) return null;
    emCurso = true;
    try {
      const lote = A.sinais;
      A.sinais = {};
      A.hora = hora;
      const tema = Object.keys(TEMAS).filter((k) => lote[k] && !A.sugestoes.some((s) => s.tema === k && em - s.em < 24 * HORA))
        .sort((a, b) => lote[b] - lote[a])[0];
      if (!tema) { salvarEstado(); return null; }
      const s = { id: (A.seq || 0) + 1, em, tema, estado: 'aberta' };
      A.seq = s.id;
      A.sugestoes = [...A.sugestoes, s].slice(-20);
      salvarEstado();
      const sim = 'sugestao sim ' + s.id, nao = 'sugestao nao ' + s.id;
      const titulo = '🔍 Sugestão ' + s.id + ' do número de avisos\n' + TEMAS[tema] + '\nQuer que eu prepare uma proposta?';
      if (!(await perguntar(titulo, ['Sugestão sim ' + s.id, 'Sugestão não ' + s.id]))) {
        await avisar(titulo + '\nResponda *' + sim + '* ou *' + nao + '*.');
      }
      return s;
    } finally { emCurso = false; }
  }

  async function comando(texto) {
    const m = normalizarOpcao(texto).match(/^sugestao (sim|nao) (\d+)$/);
    if (!m) return null;
    const s = A.sugestoes.find((i) => i.id === Number(m[2]));
    if (!s || s.estado !== 'aberta' || agora() - s.em >= 24 * HORA) return 'Essa sugestão já foi respondida ou expirou.';
    s.estado = m[1] === 'sim' ? 'aceita' : 'recusada';
    salvarEstado();
    if (s.estado === 'recusada') return 'Certo, deixei como está.';
    try {
      const r = await melhorar('melhoria no número de avisos: ' + TEMAS[s.tema]);
      if (r) return r;
    } catch { /* a proposta pode ser solicitada novamente */ }
    s.estado = 'aberta'; salvarEstado();
    return 'Não consegui abrir a proposta agora. Tente de novo em alguns minutos.';
  }

  return { registrar, tique, comando };
}

module.exports = { criarAcompanhamento };
