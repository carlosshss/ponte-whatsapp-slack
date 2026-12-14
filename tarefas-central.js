'use strict';
// Central de tarefas (P1/M06): dá a cada tarefa os mesmos campos, qualquer que seja a origem.
// Recebe a lista de painel-trabalho.tarefasDoEstado e devolve cópias com:
//   categoria, prioridade (alta|normal|baixa), prazo (ms ou null), responsavel (dono|robo|ia|ninguem),
//   proximaAcao, registro (rota do registro original), acoes (o que existe de verdade nessa origem) e chave única.
// Resolver uma tarefa nunca a esconde só na tela: concluir, adiar e cancelar rodam no serviço de origem
// (agenda, contas, fila do WhatsApp) e a tarefa some quando a origem muda. Sem rede, sem estado: testado em teste-p1.js.

const DIA = 86400000;
const CATEGORIAS = {
  WhatsApp: 'Pedidos do WhatsApp', Pesquisa: 'Pesquisas', 'Pesquisa privada': 'Pesquisas', Melhoria: 'Desenvolvimento', Agenda: 'Agenda',
  Contas: 'Finanças', Atendimento: 'Atendimentos', Encomendas: 'Entregas', Compras: 'Compras',
};
const RESPONSAVEL_POR_SITUACAO = { debate: 'dono', pendente: 'dono', aguardando_autorizacao: 'dono', atrasado: 'dono', retomavel: 'dono', agendado: 'robo',
  fila: 'robo', rodando: 'robo', andamento: 'robo', pronta: 'dono', fazendo: 'ia' };

/** O que cada origem permite fazer de verdade. `onde: 'aqui'` = botão na própria central; 'registro' = na tela do registro original. */
function acoesDaOrigem(t) {
  const sem = (motivo) => ({ concluir: null, adiar: null, cancelar: null, motivo });
  switch (t.origem) {
    case 'WhatsApp': return t.cancelavel
      ? { concluir: null, adiar: null, cancelar: { onde: 'aqui', rota: '/api/tarefas/cancelar' }, motivo: 'Concluir e adiar acontecem no WhatsApp de origem.' }
      : sem('Este pedido não aceita cancelamento agora; acompanhe pelo WhatsApp de origem.');
    case 'Agenda': return { concluir: { onde: 'registro', acao: 'agendaFeito' }, adiar: { onde: 'registro', acao: 'agendaMudar' }, cancelar: { onde: 'registro', acao: 'agendaCancelar' }, motivo: '' };
    case 'Contas': return { concluir: { onde: 'registro', acao: 'pagar' }, adiar: null, cancelar: null, motivo: 'Dar baixa na conta atualiza o registro de contas.' };
    case 'Atendimento': return { concluir: { onde: 'registro', acao: 'decidir' }, adiar: null, cancelar: null, motivo: 'A decisão fica na tela do atendimento.' };
    case 'Compras': return { concluir: { onde: 'registro', acao: 'revisar' }, adiar: null, cancelar: null, motivo: 'A revisão e o recebimento ficam no registro da compra.' };
    case 'Encomendas': return { concluir: { onde: 'registro', acao: 'recebido' }, adiar: null, cancelar: null, motivo: '' };
    case 'Melhoria': return sem('Aplicar ou descartar fica em Melhorias.');
    default: return sem('Resolva no canal de origem.');
  }
}

function prazoDe(t) {
  const candidatos = [t.prazoAutorizacao, t.prazoEntrega, t.recuperavelAte];
  if (t.semHora && t.em != null) { const d = new Date(t.em); if (Number.isFinite(d.getTime())) candidatos.push(d.setHours(23, 59, 59, 0)); }
  else if (['Agenda', 'Contas'].includes(t.origem) && t.em != null) { const x = typeof t.em === 'number' ? t.em : Date.parse(String(t.em).length <= 10 ? t.em + 'T23:59:59' : t.em); if (Number.isFinite(x)) candidatos.push(x); }
  const validos = candidatos.filter((x) => Number.isFinite(x));
  return validos.length ? Math.min(...validos) : null;
}

function prioridadeDe(t, prazo, agora) {
  if (!t.ativo) return 'baixa';
  if (t.autorizacoesPendentes && prazo != null && prazo - agora < DIA) return 'alta';
  if (['atrasado', 'debate'].includes(t.situacao)) return 'alta';
  if (t.origem === 'Contas' && prazo != null && prazo < agora) return 'alta';
  return 'normal';
}

/** Mesma tarefa vinda duas vezes (mesma origem e id) vira uma só; a primeira vale. */
function enriquecer(tarefas, { agora = Date.now() } = {}) {
  const vistas = new Set(), saida = [];
  for (const t of Array.isArray(tarefas) ? tarefas : []) {
    if (!t || typeof t !== 'object') continue;
    const chave = `${t.origem}|${t.id}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    const prazo = prazoDe(t);
    const responsavel = !t.ativo ? 'ninguem' : t.autorizacoesPendentes ? 'dono' : RESPONSAVEL_POR_SITUACAO[t.situacao] || 'robo';
    saida.push({
      ...t, chave, categoria: CATEGORIAS[t.origem] || 'Outras', prazo, prioridade: prioridadeDe(t, prazo, agora), responsavel,
      proximaAcao: t.proximo || (t.ativo ? 'Abra o registro para decidir.' : 'Nada a fazer.'), registro: t.destino || null, acoes: acoesDaOrigem(t),
    });
  }
  const peso = { alta: 0, normal: 1, baixa: 2 };
  return saida.sort((a, b) => peso[a.prioridade] - peso[b.prioridade] || (a.prazo ?? Infinity) - (b.prazo ?? Infinity) || (b.em && a.em ? new Date(b.em) - new Date(a.em) : 0));
}

module.exports = { enriquecer, acoesDaOrigem, CATEGORIAS };
