'use strict';
/**
 * Frases do dia a dia viram o comando certo: "quanto gastei esse mês?" → "gastos", "como estão as melhorias?" → "melhorias".
 * Roda ANTES da cadeia de comandos, tanto no grupo "Meu" quanto no número de avisos (texto e áudio transcrito).
 *
 * Só CONSULTAS curtas e inconfundíveis (cada regra tem que casar a frase inteira). Pedido de ação, mensagem para
 * contato ou qualquer frase que não case continua indo para o assistente, como sempre.
 */
const { normalizarOpcao } = require('./util');

// "oi, por favor, me mostra ..." / "... por favor": enfeites que não mudam o pedido
const INICIO = ['voce pode me dizer', 'voce poderia me dizer', 'pode me dizer', 'poderia me dizer', 'pode me mostrar', 'poderia me mostrar', 'da pra ver', 'tem como ver', 'gostaria de saber',
  'queria saber', 'quero saber', 'preciso saber', 'queria ver', 'quero ver', 'me diz ai', 'me fala ai', 'me diga', 'me diz', 'me fale', 'me fala', 'me mostre', 'me mostra', 'me manda', 'me mande',
  'me passa', 'me passe', 'bom dia', 'boa tarde', 'boa noite', 'e ai', 'por favor', 'ola', 'oi', 'opa', 'ei', 'ponte', 'assistente', 'pfv', 'pf']
  .sort((a, b) => b.length - a.length);
const FIM = ['por favor', 'pfv', 'pf', 'obrigado', 'obrigada', 'valeu', 'vlw', 'ai', 'agora'];

function limpar(t) {
  let s = normalizarOpcao(t);
  for (let volta = 0; volta < 6; volta++) {
    const antes = s;
    for (const p of INICIO) if (s.startsWith(p + ' ')) { s = s.slice(p.length + 1).trim(); break; }
    for (const p of FIM) if (s.endsWith(' ' + p)) { s = s.slice(0, -(p.length + 1)).trim(); break; }
    if (s === antes) break;
  }
  return s;
}

const PERIODO = '(?: (?:hoje|amanha|essa semana|esta semana|nesta semana|nessa semana|essa quinzena|esse mes|este mes|neste mes|nesse mes|nos proximos dias|ate agora|ate hoje))?';

// "me mostra o extrato", "o saldo", "meus compromissos": artigo + substantivo de um comando que só consulta.
const SUBSTANTIVOS = {
  saldo: 'saldo', extrato: 'extrato', gastos: 'gastos', balanco: 'balanco', assinaturas: 'assinaturas', energia: 'energia', contas: 'contas',
  melhorias: 'melhorias', pesquisas: 'pesquisas', agenda: 'agenda', compromissos: 'agenda', lembretes: 'agenda',
  encomendas: 'encomendas', vigias: 'vigias', estoque: 'estoque', produtos: 'produtos', carrinho: 'carrinho', relatorio: 'relatorio',
  refeicoes: 'refeicoes', calorias: 'calorias', agua: 'agua', protocolos: 'protocolos',
};
const ARTIGOS = /^(?:(?:o|a|os|as|meu|meus|minha|minhas|seu|seus|sua|suas) )+([a-z]+)$/;

// Ordem importa: as regras mais específicas vêm primeiro.
const TABELA = [
  // contas a vencer
  [new RegExp(`^(?:o que (?:eu )?(?:tenho|devo|falta|preciso) (?:pra|para|de) pagar${PERIODO}|o que vence${PERIODO}|o que (?:esta|ta) pra vencer|(?:tem|ha) (?:alguma )?(?:conta|boleto|fatura)s?(?: (?:pra|para|a) pagar| vencendo| pra vencer)?${PERIODO}|(?:contas|boletos|faturas) (?:pra|para|a) pagar|(?:contas|boletos|faturas) (?:pendentes|vencendo|em aberto))$`), 'a pagar'],
  // gastos do mês
  [new RegExp(`^(?:quanto (?:eu )?(?:ja )?gastei${PERIODO}|(?:meus|os) gastos${PERIODO}|(?:o )?gasto (?:do|deste|desse) mes|(?:quais|como estao) (?:meus|os) gastos${PERIODO})$`), 'gastos'],
  // saldo e balanço
  [/^(?:(?:(?:qual (?:e )?|(?:consultar|consulte|consulta (?:de|do)|ver|veja|mostrar|mostre|informar|informe|checar|cheque|quero|preciso de|verificar|verifique) )?(?:o )?(?:meu )?saldo(?: (?:bancario|dos bancos|do banco|da (?:minha )?conta(?: bancaria)?|das (?:minhas )?contas(?: bancarias)?|atual|disponivel|total|em conta|no banco)(?: (?:atual|disponivel|total))?)?)|quanto (?:eu )?tenho (?:na (?:minha )?conta(?: bancaria)?|nas (?:minhas )?contas(?: bancarias)?|no banco|nos bancos|de saldo(?: bancario)?|disponivel|em conta))$/, 'saldo'],
  [/^(?:como (?:esta|estao) (?:o )?(?:meu )?(?:dinheiro|financeiro|bolso|financas|as financas|minhas financas)|minha situacao financeira|resumo (?:do )?(?:meu )?(?:dinheiro|financeiro))$/, 'balanco'],
  // melhorias
  [/^(?:(?:quais|como (?:estao|esta|andam|anda)|ver|listar|lista|minhas|me mostra) (?:as |os |de |das )?(?:minhas )?melhorias?(?: (?:que )?(?:eu )?(?:pedi|pedidas|abertas|pendentes|em andamento))?|(?:as )?melhorias (?:que )?(?:eu )?pedi|(?:tem|ha) (?:alguma )?melhoria (?:pendente|aberta|esperando|em andamento)?|status (?:das|de) melhorias?)$/, 'melhorias'],
  // pesquisas a fundo
  [/^(?:(?:como (?:esta|estao|andam|anda)|quais|minhas|ver|status (?:da|das|de)) (?:a |as |minha |minhas )?pesquisas?(?: (?:a fundo|em andamento|rodando))?|(?:tem|ha) (?:alguma )?pesquisa (?:rodando|em andamento|aberta)|pesquisas? (?:a fundo )?(?:em andamento|rodando))$/, 'pesquisas'],
  // compromissos e lembretes
  [new RegExp(`^(?:o que (?:eu )?tenho (?:marcado|agendado|pra fazer|para fazer)${PERIODO}|o que (?:tem|ha) (?:marcado|agendado)${PERIODO}|(?:meus|os) (?:compromissos|lembretes)${PERIODO}|quais (?:sao )?(?:os )?(?:meus )?(?:compromissos|lembretes)${PERIODO}|qual (?:e )?(?:a )?minha agenda${PERIODO})$`), 'agenda'],
  // saúde
  [/^quanta agua (?:eu )?(?:ja )?bebi(?: hoje)?$/, 'agua'],
  [/^quantas calorias (?:eu )?(?:ja )?(?:comi|consumi)(?: hoje)?$/, 'calorias'],
  [/^(?:o que (?:eu )?(?:ja )?comi(?: hoje)?|minhas refeicoes(?: de hoje)?)$/, 'refeicoes'],
  // pendências em geral
  [/^(?:o que (?:esta|ta|tem|ha) (?:pendente|rodando|acontecendo|em andamento|esperando (?:eu|por mim|voce|resposta|decisao))|(?:tem|ha) (?:alguma )?(?:coisa|algo) (?:pendente|rodando|esperando(?: (?:eu|por mim|voce|resposta|decisao))?)|(?:minhas )?pendencias?|o que (?:eu )?(?:preciso|tenho que|tenho de|falta eu|falta) (?:decidir|responder|aprovar|resolver)|o que (?:ainda )?falta|o que (?:esta|ta) esperando (?:eu|por mim|voce|resposta|decisao)|como (?:esta|estao) (?:as coisas|tudo|a ponte)|o que (?:esta|ta) pegando)$/, 'status'],
];

/** Devolve o comando de verdade ("gastos", "a pagar"...) ou null quando a frase não é uma dessas consultas. */
function traduzir(texto) {
  const original = normalizarOpcao(texto);
  if (!original || original.split(' ').length > 14) return null;
  const s = limpar(texto);
  if (!s) return null;
  const sub = s.match(ARTIGOS);
  if (sub && SUBSTANTIVOS[sub[1]]) return SUBSTANTIVOS[sub[1]];
  for (const [regra, comando] of TABELA) if (regra.test(s) && s !== comando) return comando;
  return null;
}

/** Somente consultas bancárias inequívocas entram na fila W; nenhuma operação de escrita. */
function tipoConsultaBancaria(texto) {
  const t = limpar(texto);
  if (['saldo','extrato','assinaturas'].includes(t)) return t;
  if (/^(mes a mes|entrou e saiu|entradas e saidas|quanto (?:entrou|saiu|gastei no banco)(?: hoje| ontem| esse mes| este mes| no mes)?)$/.test(t)) return 'fluxo';
  if (/^(balanco|balanco (?:financeiro|geral)|resumo financeiro|situacao financeira|minhas financas|financas)$/.test(t)) return 'balanco';
  const via = traduzir(texto);
  return ['saldo','extrato','assinaturas','balanco'].includes(via) ? via : null;
}
module.exports = { traduzir, limpar, tipoConsultaBancaria };
