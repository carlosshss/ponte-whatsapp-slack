// Opções de "o que a ponte escreve no chat". Tudo que não é resposta direta a um comando começa DESLIGADO,
// para deixar o grupo "Meu" e o número de avisos o menos poluídos possível. O detalhe fica no painel.
const OPCOES = {
  ocr: { padrao: false, nome: 'mostrar a leitura (OCR) de fotos e PDFs no grupo', alias: ['ocr', 'leitura', 'leituras'] },
  status: { padrao: false, nome: 'mensagens de andamento ("Lendo a imagem...", "Analisando seu pedido...")', alias: ['status', 'andamento', 'progresso'] },
  gastosParecidos: { padrao: false, nome: 'dicas de despesas parecidas em Hoje', alias: ['gastos-parecidos', 'duplicidades'] },
  alertasProativos: { padrao: false, nome: 'sugestões em Hoje: assinaturas, gasto fora do normal e reembolso parado', alias: ['alertas-proativos', 'assinaturas', 'proativo'] },
  detalhes: { padrao: false, nome: 'detalhes longos nas respostas de pesquisa e notas (listas completas)', alias: ['detalhes', 'detalhe'] },
};

function criarOpcoes({ estado, salvarEstado }) {
  const O = (estado.opcoes = estado.opcoes || {});
  const ligado = (k) => (O[k] === undefined ? !!(OPCOES[k] && OPCOES[k].padrao) : !!O[k]);
  const definir = (k, v) => { if (!OPCOES[k]) return false; O[k] = !!v; salvarEstado(); return true; };
  const achar = (nome) => Object.keys(OPCOES).find((k) => k.toLowerCase() === nome.toLowerCase() || OPCOES[k].alias.includes(nome));
  const lista = () => `⚙️ Respostas no chat:\n${Object.keys(OPCOES).map((k) => `• ${ligado(k) ? '✅ ligado' : '⬜ desligado'} — ${k}: ${OPCOES[k].nome}`).join('\n')}\nPara mudar: *ligar ocr*, *desligar status*, *opções*. Avisos por tipo: *avisos lista*.`;
  /** Comandos: "opções", "ligar ocr", "desligar status", "mostrar leitura", "ocultar leitura". Devolve texto ou null. */
  function comando(t) {
    let m;
    if (/^(opcoes|opcoes do chat|configuracoes do chat)$/.test(t)) return lista();
    if ((m = t.match(/^(ligar|desligar|ativar|desativar|mostrar|ocultar|esconder)\s+(?:a\s+|o\s+|as\s+|os\s+)?(?:opcao\s+)?(\S+)$/))) {
      const k = achar(m[2]); if (!k) return null;
      const lig = /^(ligar|ativar|mostrar)$/.test(m[1]);
      definir(k, lig);
      return `⚙️ ${k}: ${lig ? 'ligado' : 'desligado'} (${OPCOES[k].nome}).`;
    }
    return null;
  }
  return { ligado, definir, comando, lista, catalogo: () => Object.entries(OPCOES).map(([k, v]) => ({ chave: k, nome: v.nome, ligado: ligado(k) })) };
}
module.exports = { criarOpcoes, OPCOES };
