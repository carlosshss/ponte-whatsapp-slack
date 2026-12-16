'use strict';
// T-0232/R1 — Testes golden do balcão (número de avisos): entrada esperada → rota escolhida.
// Cobrem todas as ramificações do receberAviso na ordem real (roteador-avisos.js) e as inversões
// de ordem que mudariam de rota. Só fakes: nada de WhatsApp, IA ou estado de produção.
const test = require('node:test');
const assert = require('node:assert/strict');
const { classificar, ROTAS } = require('./roteador-avisos');

const msg = (extra) => ({ type: 'chat', body: 'bom dia', ...extra });
const ctx = (extra = {}) => extra;

// [nome, mensagem, contexto, rota esperada]
const CASOS = [
  // ordem: autorização e armazenamento vêm antes de tudo
  ['sem autorização', msg({ body: 'agenda' }), ctx({ autorizado: false }), 'sem-autorizacao'],
  ['armazenamento indisponível', msg(), ctx({ gravavel: false }), 'armazenamento-indisponivel'],
  ['autorização vence armazenamento', msg(), ctx({ autorizado: false, gravavel: false }), 'sem-autorizacao'],
  // entradas especiais
  ['vcard vai ao leitor de contatos', msg({ type: 'vcard', body: '' }), ctx(), 'contato'],
  ['contato encaminhado ainda é contato', msg({ type: 'vcard', body: '', isForwarded: true }), ctx(), 'contato'],
  ['document que virou contato', msg({ type: 'document', body: 'cartão' }), ctx({ sondas: { receberContatos: () => ({ ok: true }) } }), 'contato'],
  ['encaminhado sem arquivo', msg({ isForwarded: true }), ctx(), 'encaminhado'],
  ['encaminhado em _data', msg({ _data: { isForwarded: true } }), ctx(), 'encaminhado'],
  // mídia: Claude primeiro engole os tipos com arquivo
  ['foto com Claude primeiro', msg({ type: 'image', body: '' }), ctx({ claudePrimeiro: true }), 'anexo-livre'],
  ['vídeo com Claude primeiro', msg({ type: 'video' }), ctx({ claudePrimeiro: true }), 'anexo-livre'],
  ['localização sem texto é tipo sem texto', msg({ type: 'location' }), ctx({ claudePrimeiro: true }), 'tipo-sem-texto'],
  ['foto sem Claude primeiro cai nas legendas', msg({ type: 'image', body: '' }), ctx({ claudePrimeiro: false }), 'foto-sem-legenda'],
  // legendas diretas (sem Claude primeiro)
  ['legenda guardar vira legenda direta', msg({ type: 'image', body: 'guardar fatura da luz' }), ctx({ claudePrimeiro: false }), 'legenda-direta'],
  ['legenda ler vence legenda nota', msg({ type: 'document', body: 'ler nota do mercado' }), ctx({ claudePrimeiro: false }), 'legenda-direta'],
  ['legenda nota', msg({ type: 'image', body: 'nota mercado 45,00' }), ctx({ claudePrimeiro: false }), 'nota'],
  ['nota em documento', msg({ type: 'document', body: 'cupom padaria' }), ctx({ claudePrimeiro: false }), 'nota'],
  ['legenda amazon', msg({ type: 'image', body: 'amazon mochila parecida' }), ctx({ claudePrimeiro: false }), 'amazon-foto'],
  ['comi na foto vence amazon', msg({ type: 'image', body: 'comi arroz amazon' }), ctx({ claudePrimeiro: false }), 'refeicao-foto'],
  ['legenda produto', msg({ type: 'image', body: 'produto café 500g' }), ctx({ claudePrimeiro: false }), 'produto-foto'],
  ['legenda refeição na foto', msg({ type: 'image', body: 'calorias almoço' }), ctx({ claudePrimeiro: false }), 'refeicao-foto'],
  ['documento sem legenda útil', msg({ type: 'document', body: 'segue o arquivo' }), ctx({ claudePrimeiro: false }), 'documento-sem-legenda'],
  // áudio
  ['áudio vai à transcrição', msg({ type: 'ptt', body: '' }), ctx(), 'audio'],
  ['áudio curto também', msg({ type: 'audio', body: '' }), ctx(), 'audio'],
  ['confirmação por voz não confirma', msg({ deAudio: true, body: 'confirmar operação' }), ctx({ sondas: { confirmacaoDigitada: () => 'ok' } }), 'audio-confirmacao'],
  // vazio
  ['sem texto não responde', msg({ body: '   ' }), ctx(), 'sem-resposta'],
  // citações
  ['citação com arquivo vai ao anexo livre', msg({ body: 'salva esses dados', hasQuotedMsg: true }),
    ctx({ claudePrimeiro: true, sondas: { referencia: () => ({ conversaDireta: true, midia: { id: 'x' } }) } }), 'citacao-arquivo'],
  ['citação com referência vira pedido', msg({ body: 'e esse aqui?', hasQuotedMsg: true }),
    ctx({ claudePrimeiro: true, sondas: { referencia: () => ({ texto: 'fatura' }) } }), 'citacao-pedido'],
  ['citação sem referência é orientada', msg({ body: 'isso aqui', hasQuotedMsg: true }), ctx(), 'citacao-simples'],
  // controle e confirmações
  ['retomada de anexo', msg({ body: 'retomar pedido' }), ctx({ sondas: { retomarAnexoDireto: () => 'W3' } }), 'controle-retomado'],
  ['comando de pedido', msg({ body: 'pedido W3' }), ctx({ sondas: { comandoPedidoDireto: () => 'W3' } }), 'controle-pedido'],
  ['reinício pedido pelo dono', msg({ body: 'reinicia' }), ctx({ sondas: { respostaDoNumero: () => 'reinicia' } }), 'reinicio-pelo-dono'],
  ['resposta rápida do número', msg({ body: 'status' }), ctx({ sondas: { respostaDoNumero: () => 'status' } }), 'controle-rapido'],
  ['confirmação digitada do robô', msg({ body: 'confirmar aspirador ABC1' }), ctx({ sondas: { confirmacaoDigitada: () => 'ok' } }), 'confirmacao-digitada'],
  ['confirmação de operação', msg({ body: 'confirmar operação 8f3a' }), ctx({ sondas: { confirmacaoDireta: () => 'ok' } }), 'confirmacao'],
  ['confirmação sem operações não passa', msg({ body: 'confirmar operação 8f3a' }), ctx({ operacoesAtivas: false }), 'nao-entendi'],
  // Claude primeiro para texto
  ['menu tem a palavra antes do pedido livre', msg({ body: 'oi' }), ctx({ claudePrimeiro: true, sondas: { menuTexto: () => 'menu' } }), 'menu-ia'],
  ['voz com tarefa vai à interpretação', msg({ body: 'qualquer coisa', deAudio: true, tarefaAudio: {} }), ctx({ claudePrimeiro: true }), 'audio-tarefa'],
  ['texto livre vai ao Claude primeiro', msg({ body: 'quanto gastei no mês?' }), ctx({ claudePrimeiro: true }), 'ia-primeiro'],
  ['comi escapa do Claude primeiro', msg({ body: 'comi arroz e feijão' }), ctx({ claudePrimeiro: true }), 'refeicao-texto'],
  // rotas rápidas (modo clássico)
  ['pesquisa direta', msg({ body: 'pesquisa preços de arroz' }), ctx({ sondas: { pesquisa: () => 'plano' } }), 'pesquisa'],
  ['agendamento natural', msg({ body: 'me lembra amanhã' }), ctx({ sondas: { agendamento: () => 'ok' } }), 'agenda'],
  ['consulta de período', msg({ body: 'mensagens de ontem' }), ctx({ sondas: { consultaPeriodo: () => 'lista' } }), 'consulta-periodo'],
  ['consulta bancária', msg({ body: 'saldo do banco' }), ctx({ sondas: { consultaBanco: () => 'saldo' } }), 'consulta-banco'],
  ['aviso de e-mail', msg({ body: 'me avisa por email quando chegar' }), ctx({ sondas: { emailAviso: () => 'ok' } }), 'email-aviso'],
  ['lembrete natural', msg({ body: 'amanhã pagar a luz' }), ctx({ sondas: { lembreteNatural: () => 'ok' } }), 'lembrete-natural'],
  ['menu responde "oi"', msg({ body: 'oi' }), ctx({ sondas: { menuTexto: () => 'menu' } }), 'menu-texto'],
  ['refeição digitada', msg({ body: 'comi banana' }), ctx(), 'refeicao-texto'],
  ['comando de compras', msg({ body: 'lista de compras' }), ctx({ sondas: { compra: () => 'lista' } }), 'compras'],
  ['cadeia respondeu por conta própria', msg({ body: 'agua' }), ctx({ sondas: { cadeia: () => true } }), 'cadeia-propria'],
  ['cadeia devolve texto', msg({ body: 'balanco' }), ctx({ sondas: { cadeia: () => 'resposta' } }), 'cadeia'],
  // sem rota determinística
  ['voz livre na tarefa', msg({ body: 'resolve isso pra mim', deAudio: true, tarefaAudio: {} }), ctx(), 'voz-livre'],
  ['balcão com operações', msg({ body: 'resolve isso pra mim' }), ctx(), 'balcao-ia'],
  ['sem operações é não entendi', msg({ body: 'resolve isso pra mim' }), ctx({ operacoesAtivas: false }), 'nao-entendi'],
  ['almoço não vai à IA', msg({ body: 'almocei cedo' }), ctx(), 'refeicao-final'],
  ['sem agente sem resposta', msg({ body: 'oi' }), ctx({ temAgente: false, temMenu: false }), 'nao-entendi'],
];

for (const [nome, mensagem, contexto, esperada] of CASOS) {
  test(`balcão golden: ${nome} → ${esperada}`, async () => {
    assert.equal(await classificar(mensagem, contexto), esperada);
  });
}

test('balcão golden: toda rota da tabela aparece em pelo menos um caso e a ordem é estável', () => {
  const usadas = new Set(CASOS.map(([, , , e]) => e));
  const faltando = ROTAS.map((r) => r.rota).filter((r) => !usadas.has(r));
  assert.deepEqual(faltando, [], 'ramificação sem teste golden');
  assert.equal(ROTAS[0].rota, 'sem-autorizacao');
  assert.equal(ROTAS.at(-1).rota, 'refeicao-final');
  assert.equal(new Set(ROTAS.map((r) => r.rota)).size, ROTAS.length, 'rota repetida na tabela');
});
