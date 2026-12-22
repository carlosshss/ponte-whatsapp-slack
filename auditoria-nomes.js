'use strict';
// Nome legível de cada ação do painel, em lista fixa. O registro guarda só o código da ação (uma chave daqui),
// nunca o corpo do pedido: nada de valor, nome, texto, senha ou token. Ação fora da lista fica sem detalhe.
const FILA = { 'confirmar-ok': 'Publicação confirmada', 'confirmar-instalacao': 'Nova tentativa de publicação', pausar: 'Publicação retirada por enquanto', retomar: 'Publicação devolvida à fila', retirar: 'Publicação retirada de vez' };
const CONFIG = { modeloEconomico: 'Modelo do assistente alterado', modeloAvancado: 'Modelo avançado do assistente alterado', orcamentoIaPorCanal: 'Limite de IA por conversa alterado', tetoCustoDiaUsd: 'Teto de gasto com IA alterado',
  janelaProativa: 'Horário dos avisos alterado', maxProativosDia: 'Número de avisos por dia alterado', memoriaTtlDias: 'Prazo da memória alterado', memoriaTtlLongoDias: 'Prazo longo da memória alterado' };
const daArea = (area, acoes) => Object.fromEntries(Object.entries(acoes).map(([k, nome]) => [k, [nome, area]]));

/** rota → { area, nome (o que a rota sempre faz) ou generico (quando não se sabe a ação), acoes: { código: [nome, área] }, chave: corpo → código } */
const ROTAS = {
  '/api/login': { area: 'Acesso', nome: 'Entrada no painel' },
  '/api/sair': { area: 'Acesso', nome: 'Saída do painel' },
  '/api/reautenticar': { area: 'Acesso', nome: 'Confirmação de senha' },
  '/api/senha': { area: 'Acesso', nome: 'Troca de senha' },
  '/api/acesso-remoto/desligar': { area: 'Acesso', nome: 'Acesso de fora desligado' },
  '/api/reiniciar': { area: 'Robô', nome: 'Reinício do robô' },
  '/api/agentes/reiniciar': { area: 'Robô', nome: 'Reinício de um processo' },
  '/api/integracoes/testar': { area: 'Integrações', nome: 'Teste de integração' },
  '/api/tarefas/cancelar': { area: 'Pedidos', nome: 'Cancelamento de pedido' },
  '/api/chat': { area: 'Chat', nome: 'Mensagem no chat' },
  '/api/chat/limpar': { area: 'Chat', nome: 'Conversa do chat apagada' },
  '/api/chat/publicacoes': { area: 'Chat', nome: 'Publicação pedida pelo chat' },
  '/api/compras/frete': { area: 'Compras', nome: 'Consulta de frete' },
  '/api/compras/pedido-loja': { area: 'Compras', nome: 'Consulta de pedido na loja' },
  '/api/ia': { area: 'Assistente', generico: 'Modelo do assistente', chave: (c) => c.modo, acoes: daArea('Assistente', { auto: 'Assistente voltou para o Claude', deepseek: 'Assistente só com o DeepSeek' }) },
  '/api/avisos': { area: 'Avisos', generico: 'Avisos ligados ou desligados', chave: (c) => (c.ligado === true ? 'ligado' : 'desligado'), acoes: daArea('Avisos', { ligado: 'Aviso ligado', desligado: 'Aviso desligado' }) },
  '/api/opcoes': { area: 'Mensagens no chat', generico: 'Mensagens no chat', chave: (c) => (c.ligado === true ? 'ligado' : 'desligado'), acoes: daArea('Mensagens no chat', { ligado: 'Mensagem no chat ligada', desligado: 'Mensagem no chat desligada' }) },
  '/api/publicacoes/acao': { area: 'Publicações', generico: 'Ação em uma publicação', chave: (c) => (c.acao === 'remover' ? 'retirar' : c.acao), acoes: daArea('Publicações', FILA) },
  '/api/aspirador': { area: 'Aspirador', generico: 'Ação no aspirador', acoes: daArea('Aspirador', { iniciar: 'Aspirador: limpeza iniciada', plano: 'Aspirador: plano iniciado', pausar: 'Aspirador: pausado', retomar: 'Aspirador: limpeza retomada', parar: 'Aspirador: parado',
    base: 'Aspirador: volta à base', localizar: 'Aspirador: som para localizar', continuar: 'Aspirador: plano continuado', cancelar: 'Aspirador: plano cancelado', ajustar: 'Aspirador: ajuste alterado',
    retomarPlano: 'Aspirador: plano retomado', limparFalha: 'Aspirador: aviso de falha apagado', comodoPronto: 'Aspirador: cômodo marcado como pronto',
    barreirasLer: 'Aspirador: barreiras lidas', barreirasEnviar: 'Aspirador: barreiras enviadas' }) },
  '/api/agenda': { area: 'Agenda', generico: 'Ação na agenda', acoes: daArea('Agenda', { agendaCriar: 'Compromisso criado', agendaMudar: 'Compromisso alterado', agendaFeito: 'Lembrete marcado como feito', agendaCancelar: 'Lembrete cancelado', agendaRetirarEnvio: 'Envio agendado retirado', agendaSilencio: 'Horário de silêncio alterado' }) },
  '/api/conversas': { area: 'Atendimentos', generico: 'Ação em um atendimento', acoes: daArea('Atendimentos', { continuar: 'Atendimento retomado', pausar: 'Atendimento pausado', aprovar: 'Pedido do atendimento aprovado', recusar: 'Pedido do atendimento recusado', responder: 'Orientação enviada ao atendimento', encerrar: 'Atendimento encerrado' }) },
  '/api/memoria': { area: 'Assistente', generico: 'O que o robô lembra', acoes: daArea('Assistente', { salvar: 'Lembrança guardada', apagar: 'Lembrança removida' }) },
  '/api/notificacoes': { area: 'Avisos', generico: 'Ação em um aviso', acoes: daArea('Avisos', { lida: 'Aviso marcado como lido', nova: 'Aviso devolvido à caixa', adiada: 'Aviso adiado por 1 hora', resolvida: 'Aviso resolvido', arquivada: 'Aviso arquivado' }) },
  '/api/melhorias': { area: 'Pedidos de mudança', generico: 'Ação em um pedido de mudança', acoes: daArea('Pedidos de mudança', { nova: 'Pedido de mudança criado', fazer: 'Pedido de mudança iniciado', aplicar: 'Pedido de mudança aplicado', 'aplicar e reiniciar': 'Pedido de mudança aplicado', descartar: 'Pedido de mudança descartado', pensar: 'Pedido de mudança em nova análise', mudar: 'Pedido de mudança ajustado' }) },
  '/api/compras/conexao': { area: 'Compras', generico: 'Conexão com a loja', acoes: daArea('Compras', { salvar: 'Conexão com a loja salva', pausar: 'Conexão com a loja pausada', reativar: 'Conexão com a loja reativada', testar: 'Conexão com a loja testada', desconectar: 'Loja desconectada' }) },
  '/api/compras': { area: 'Compras', generico: 'Ação em compras', acoes: daArea('Compras', { adicionar: 'Produto posto na lista de compras', remover: 'Produto tirado da lista de compras', quantidade: 'Quantidade da compra alterada', escolher: 'Oferta escolhida', condicoes: 'Condições da compra alteradas', importar: 'Lista de compras importada', importarGmail: 'Pedido importado do e-mail',
    preparar: 'Revisão de compra preparada', autorizar: 'Compra autorizada', cancelarRevisao: 'Revisão de compra cancelada', pedidoAnotar: 'Pedido anotado', pedidoRecebido: 'Pedido marcado como recebido', pedidoDevolucao: 'Devolução anotada', pedidoReembolso: 'Reembolso anotado', pedidoPrazo: 'Prazo do pedido alterado',
    pedidoComprovante: 'Comprovante do pedido alterado', pedidoVincular: 'Pedido ligado ao pagamento', pedidoDesvincular: 'Pedido separado do pagamento', pedidoCashback: 'Cashback anotado', acompanharPedidoLoja: 'Pedido da loja acompanhado' }) },
  '/api/acao': { area: '', generico: 'Ação no painel', chave: (c) => (c.acao === 'assistenteConfig' ? 'assistenteConfig:' + c.campo : c.acao), acoes: {
    ...daArea('Assistente', { ...Object.fromEntries(Object.entries(CONFIG).map(([k, v]) => ['assistenteConfig:' + k, v])), limparConversaBalcao: 'Conversa guardada apagada', avisosLigar: 'Respostas no WhatsApp ligadas', avisosDesligar: 'Respostas no WhatsApp desligadas',
      acompanhamentoEncerrar: 'Acompanhamento encerrado', acompanhamentoPausar: 'Acompanhamento pausado', acompanhamentoRetomar: 'Acompanhamento retomado', avisoSilencio: 'Silêncio de um aviso alterado', avisoLimite: 'Limite de um aviso alterado' }),
    ...daArea('Dinheiro', { pagar: 'Conta marcada como paga', naoPagar: 'Conta voltou para em aberto', quitarMes: 'Contas do mês marcadas como pagas', novaConta: 'Conta criada', apagarConta: 'Conta apagada', editarConta: 'Conta alterada', recorrenciaConta: 'Repetição da conta alterada', pedirConta: 'Conta pedida a quem cobra',
      naoPedirConta: 'Conta fora dos pedidos automáticos', contaNossa: 'Pessoa marcada como da casa ou de fora', noCartao: 'Conta ligada ao cartão ou separada dele', copiarMes: 'Contas repetidas do mês passado', categoria: 'Categoria de gasto alterada', explicar: 'Gasto explicado', orcamentoDefinir: 'Limite do orçamento alterado', orcamentoClassificar: 'Gasto classificado no orçamento' }),
    ...daArea('Casa', { juntarProduto: 'Produtos juntados', separarProduto: 'Produto separado', editarProduto: 'Produto alterado', nomeRecusar: 'Nome sugerido recusado', nomeCorrigir: 'Nome do produto corrigido', lojaApelido: 'Nome da loja alterado', embalagemConfirmar: 'Embalagem confirmada', estoque: 'Estoque atualizado', estoqueNovo: 'Item criado no estoque',
      estoqueQtd: 'Quantidade do estoque alterada', estoqueTirar: 'Item tirado do estoque', estoqueValidade: 'Validade anotada', estoqueRecorrente: 'Item recorrente alterado', linkMarcar: 'Link de compra atualizado', linkColar: 'Link de compra salvo', appsAtualizar: 'Leitura dos apps pedida', appsHorarios: 'Horários de leitura dos apps alterados',
      procurar: 'Busca de preço pedida', procurarTudo: 'Busca de preços da lista pedida', procurarNome: 'Busca de preço pedida', acompanharProduto: 'Preço em acompanhamento', precoAlvo: 'Preço desejado alterado', pararProduto: 'Preço fora do acompanhamento', pausarProduto: 'Busca de preço pausada', retomarProduto: 'Busca de preço retomada',
      conferirVigia: 'Conferência de anúncio pedida', pararVigia: 'Anúncio fora do acompanhamento', loteNovo: 'Lote anotado', loteBaixa: 'Baixa de lote anotada', recorrenciaPausar: 'Compra recorrente pausada ou retomada', recorrenciaConfigurar: 'Compra recorrente configurada',
      equipamentoNovo: 'Equipamento criado', equipamentoEditar: 'Equipamento alterado', equipamentoRemover: 'Equipamento removido', manutencaoRegistrar: 'Manutenção anotada', preventivaConfigurar: 'Manutenção preventiva configurada', preventivaRemover: 'Manutenção preventiva removida' }) } },
};
const tem = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Código da ação (sempre uma chave da lista) ou null. */
function codigoDaAcao(rota, corpo) {
  const r = tem(ROTAS, rota) ? ROTAS[rota] : null;
  if (!r?.acoes || !corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return null;
  const k = r.chave ? r.chave(corpo) : corpo.acao;
  return typeof k === 'string' && tem(r.acoes, k) ? k : null;
}
/** O que o painel mostra de um registro: { nome, area, semDetalhe }. Registro antigo (sem código) diz que não tem detalhe. */
function legenda({ rota, acao }) {
  const r = tem(ROTAS, rota) ? ROTAS[rota] : null;
  if (!r) return { nome: 'Ação no painel', area: '', semDetalhe: true };
  if (r.nome) return { nome: r.nome, area: r.area, semDetalhe: false };
  if (typeof acao === 'string' && tem(r.acoes, acao)) return { nome: r.acoes[acao][0], area: r.acoes[acao][1], semDetalhe: false };
  return { nome: r.generico, area: r.area, semDetalhe: true };
}
module.exports = { ROTAS, codigoDaAcao, legenda };
