'use strict';
// T-0232/R1 — Roteador de entrada do número de avisos (balcão): decide a ROTA de uma mensagem recebida.
// Espelho fiel da ordem de checagens do receberAviso (ponte.js); funções puras aqui, sem WhatsApp,
// sem IA e sem ações: as sondas que tocam o mundo chegam injetadas em ctx.sondas e os testes as
// falsificam. Enquanto a R2 não delega a execução a esta tabela, o ponte.js só usa classificar()
// no log estruturado — nenhuma mudança de comportamento.
// Ordem é lei: a tabela ROTAS segue a sequência exata do código atual; trocar linhas muda a rota.
const u = require('./util');
const { COM_ARQUIVO } = require('./anexo-livre');

// Tipos sem arquivo e sem legenda de mídia que o "Claude primeiro" de texto não engole.
const FALA_DIRETA = new Set(['chat', 'ptt', 'audio', 'vcard', 'multi_vcard']);
const RECONFIRMA_POR_VOZ = /^(?:confirmar|autorizar|(?:retomar|cancelar) pedido|cancelar operacao|cancelar agendamento)\b/;
const LEGENDA_NOTA = /^(nota|cupom|nf|nfce|recibo)\b/;
const LEGENDA_AMAZON = /\bamazon\b|\bcarrinho\b|parecid|semelhante|similar/;
const LEGENDA_PRODUTO = /^(mercado|produto|mais barato|vigia|achei)\b/;
const LEGENDA_REFEICAO = /^(comi|calorias?|kcal)\b/;
const COMI_EXATO = /^comi\s/i;
const REFEICAO_TEXTO = /^comi\s+.{3,}/i;
const REFEICAO_PARECIDA = /^(comi|calorias?|kcal|almocei|jantei|lanchei|bebi|tomei (um |uma )?(cafe|suco|leite|vitamina)|(no |de )?(almoco|jantar|janta|cafe da manha|lanche)\b)/;
const EMAIL_AVISO = /^\s*me avis.*\be[- ]?mail/i;

/** Sondas padrão: devolvem nulo (classificação só com o que é visível na própria mensagem).
 *  A de legenda direta usa o extrator puro de anexos-diretos; as demais esperam injeção (R2). */
const SONDAS_PADRAO = {
  receberContatos: () => null, anexosDireto: (corpo) => require('./anexos-diretos').interpretarLegenda(corpo), temAmazonDaFoto: () => true,
  referencia: () => null, retomarAnexoDireto: () => null, comandoPedidoDireto: () => null,
  respostaDoNumero: () => null, confirmacaoDigitada: () => null, confirmacaoDireta: () => null,
  menuTexto: () => null, pesquisa: () => null, agendamento: () => null, consultaPeriodo: () => null,
  consultaBanco: () => null, emailAviso: () => null, lembreteNatural: () => null,
  compra: () => null, cadeia: () => null,
};

/** Contexto de decisão: flags de configuração/módulos + sondas. Ver SONDAS_PADRAO para as funções. */
const contexto = (parcial = {}) => ({
  autorizado: true, gravavel: true, temAgente: true, temMenu: true, temEmail: true,
  claudePrimeiro: false, operacoesAtivas: true, ...parcial,
  sondas: { ...SONDAS_PADRAO, ...(parcial.sondas || {}) },
});

const corpoDe = (msg) => String((msg && msg.body) || '').trim();
const tipoDe = (msg) => String((msg && msg.type) || '');

/**
 * Tabela ordenada de rotas: { rota, quando(msg, ctx) } avaliada de cima para baixo; a primeira
 * verdadeira vence — igual às linhas do receberAviso. Sondas só são chamadas quando a rota é
 * alcançada (mesma preguiça do código original).
 */
const ROTAS = [
  { rota: 'sem-autorizacao', quando: (m, c) => !c.autorizado },
  { rota: 'armazenamento-indisponivel', quando: (m, c) => !c.gravavel },
  // vcard/multi_vcard sempre passam pelo leitor de contatos; document só quando ele devolve algo
  { rota: 'contato', quando: (m, c) => {
    if (!c.temAgente || !['vcard', 'multi_vcard', 'document'].includes(tipoDe(m))) return false;
    const r = c.sondas.receberContatos(m);
    return !!r || tipoDe(m) !== 'document';
  } },
  { rota: 'encaminhado', quando: (m) => !!(m && (m.isForwarded || (m._data && m._data.isForwarded))) },
  { rota: 'anexo-livre', quando: (m, c) => c.claudePrimeiro && COM_ARQUIVO.has(tipoDe(m)) },
  { rota: 'tipo-sem-texto', quando: (m, c) => c.claudePrimeiro && !FALA_DIRETA.has(tipoDe(m)) },
  { rota: 'legenda-direta', quando: (m, c) => c.operacoesAtivas && c.temAgente && ['image', 'document'].includes(tipoDe(m)) && !!c.sondas.anexosDireto(corpoDe(m)) },
  { rota: 'nota', quando: (m, c) => ['image', 'document'].includes(tipoDe(m)) && LEGENDA_NOTA.test(u.normalizarOpcao(corpoDe(m))) },
  { rota: 'amazon-foto', quando: (m, c) => tipoDe(m) === 'image' && !LEGENDA_REFEICAO.test(u.normalizarOpcao(corpoDe(m)))
      && LEGENDA_AMAZON.test(u.normalizarOpcao(corpoDe(m))) && !!c.sondas.temAmazonDaFoto() },
  { rota: 'produto-foto', quando: (m, c) => tipoDe(m) === 'image' && LEGENDA_PRODUTO.test(u.normalizarOpcao(corpoDe(m))) },
  { rota: 'refeicao-foto', quando: (m, c) => tipoDe(m) === 'image' && LEGENDA_REFEICAO.test(u.normalizarOpcao(corpoDe(m))) },
  { rota: 'foto-sem-legenda', quando: (m) => tipoDe(m) === 'image' },
  { rota: 'documento-sem-legenda', quando: (m) => tipoDe(m) === 'document' },
  { rota: 'audio', quando: (m) => ['ptt', 'audio'].includes(tipoDe(m)) },
  { rota: 'audio-confirmacao', quando: (m, c) => !!(m && m.deAudio) && RECONFIRMA_POR_VOZ.test(u.normalizarOpcao(corpoDe(m))) },
  { rota: 'sem-resposta', quando: (m, c) => !corpoDe(m) || !c.autorizado },
  { rota: 'citacao-arquivo', quando: (m, c) => {
    const r = c.sondas.referencia(m);
    return !!(r && r.conversaDireta && r.midia && c.claudePrimeiro);
  } },
  { rota: 'citacao-pedido', quando: (m, c) => !!c.sondas.referencia(m) },
  { rota: 'citacao-simples', quando: (m) => !!(m && m.hasQuotedMsg) },
  { rota: 'controle-retomado', quando: (m, c) => c.temAgente && !!c.sondas.retomarAnexoDireto(corpoDe(m)) },
  { rota: 'controle-pedido', quando: (m, c) => c.temAgente && !!c.sondas.comandoPedidoDireto(corpoDe(m)) },
  { rota: 'reinicio-pelo-dono', quando: (m, c) => c.temAgente && c.sondas.respostaDoNumero(corpoDe(m)) === 'reinicia' },
  { rota: 'controle-rapido', quando: (m, c) => c.temAgente && !!c.sondas.respostaDoNumero(corpoDe(m)) },
  { rota: 'confirmacao-digitada', quando: (m, c) => !!c.sondas.confirmacaoDigitada(corpoDe(m)) },
  { rota: 'confirmacao', quando: (m, c) => c.operacoesAtivas && c.temAgente && !!c.sondas.confirmacaoDireta(corpoDe(m)) },
  // bloco "Claude primeiro para texto": o menu tem a palavra antes do pedido livre; "comi ..." não entra
  { rota: 'menu-ia', quando: (m, c) => c.operacoesAtivas && c.temAgente && c.claudePrimeiro && !COMI_EXATO.test(corpoDe(m)) && !!c.sondas.menuTexto(corpoDe(m)) },
  { rota: 'audio-tarefa', quando: (m, c) => c.operacoesAtivas && c.temAgente && c.claudePrimeiro && !COMI_EXATO.test(corpoDe(m)) && !!(m && m.deAudio && m.tarefaAudio) },
  { rota: 'ia-primeiro', quando: (m, c) => c.operacoesAtivas && c.temAgente && c.claudePrimeiro && !COMI_EXATO.test(corpoDe(m)) },
  { rota: 'pesquisa', quando: (m, c) => c.operacoesAtivas && c.temAgente && !!c.sondas.pesquisa(corpoDe(m)) },
  { rota: 'agenda', quando: (m, c) => !!c.sondas.agendamento(corpoDe(m)) },
  { rota: 'consulta-periodo', quando: (m, c) => !!c.sondas.consultaPeriodo(corpoDe(m)) },
  { rota: 'consulta-banco', quando: (m, c) => !!c.sondas.consultaBanco(corpoDe(m)) },
  { rota: 'email-aviso', quando: (m, c) => c.temEmail && EMAIL_AVISO.test(corpoDe(m)) && !!c.sondas.emailAviso(corpoDe(m)) },
  { rota: 'lembrete-natural', quando: (m, c) => !!c.sondas.lembreteNatural(corpoDe(m)) },
  { rota: 'menu-texto', quando: (m, c) => c.temMenu && !!c.sondas.menuTexto(corpoDe(m)) },
  { rota: 'refeicao-texto', quando: (m) => REFEICAO_TEXTO.test(corpoDe(m)) },
  { rota: 'compras', quando: (m, c) => !!c.sondas.compra(corpoDe(m)) },
  { rota: 'cadeia-propria', quando: (m, c) => c.sondas.cadeia(corpoDe(m)) === true },
  { rota: 'cadeia', quando: (m, c) => !!c.sondas.cadeia(corpoDe(m)) },
  // sem rota determinística: voz livre, balcão (IA) ou "não entendi" — só o que parece refeição vira refeição
  { rota: 'voz-livre', quando: (m, c) => !REFEICAO_PARECIDA.test(u.normalizarOpcao(corpoDe(m))) && !!(m && m.deAudio && m.tarefaAudio) && c.temAgente },
  { rota: 'balcao-ia', quando: (m, c) => !REFEICAO_PARECIDA.test(u.normalizarOpcao(corpoDe(m))) && c.operacoesAtivas && c.temAgente },
  { rota: 'nao-entendi', quando: (m, c) => !REFEICAO_PARECIDA.test(u.normalizarOpcao(corpoDe(m))) },
  { rota: 'refeicao-final', quando: () => true },
];

/** Primeira rota da tabela cuja condição vale para a mensagem. Nunca executa ações. */
async function classificar(msg, ctxParcial) {
  const ctx = contexto(ctxParcial);
  for (const r of ROTAS) if (await r.quando(msg, ctx)) return r.rota;
  return 'sem-rota';
}

module.exports = { ROTAS, classificar, contexto, SONDAS_PADRAO, COM_ARQUIVO, FALA_DIRETA };
