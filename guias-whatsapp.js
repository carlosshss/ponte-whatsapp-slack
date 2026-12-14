'use strict';

// Guias determinísticos, sem leitura de dados pessoais nem efeitos externos.
// O Meu continua console; o balcão continua menu de operações.
const { normalizarOpcao } = require('./util');

const REDIRECIONAR_MELHORIAS = '🛠️ As melhorias ficam no grupo *Meu* e no painel. No Meu, escreva *menu melhorias* para ver como acompanhar. Nenhuma melhoria foi alterada.';
const normal = t => normalizarOpcao(t).replace(/[?!.]+$/, '').trim();
function melhoriaRestrita(texto, origem) {
  return typeof origem === 'string' && origem.startsWith('avisos:') &&
    (/^(?:melhorias?|fazer|aplicar|descartar|pensar)(?:\s|$)/.test(normal(texto)) ||
      /^(?:mudar|feita|concluida|aplicada) \d+$|^reiniciar depois$|^(?:pode |quero |manda )?(?:aplicar?|faz(?:er)?|faca) (?:essa |esta |a )?melhoria$|^(?:pode )?aplicar?(?: essa| esta| isso)?$/.test(normal(texto)));
}
function guia(area, { privado = false, operacoes = false } = {}) {
  if (area === 'documentos') {
    if (privado && !operacoes) return '*Documentos*\nA leitura e guarda de documentos estão desativadas neste balcão. Use o grupo *Meu*. Aqui você pode enviar uma nota fiscal com legenda *nota*. Não envie senhas.';
    return privado
      ? '*Documentos*\n• Envie foto ou PDF com legenda *ler* ou *resumir*.\n• Para investigar: legenda *investigar [assunto]*.\n• Para guardar: legenda *guardar [título]*.\n• Para recuperar: escreva o pedido explícito do documento; a entrega exige confirmação.\n• Consulte *pedidos whatsapp* ou *autorizações pendentes*.\nNão envie senhas por este menu.'
      : '*Documentos no Meu*\n• Envie PDF ou foto e escreva o que deseja ler, resumir ou guardar.\n• Para recuperar um documento, peça pelo nome ou ID; respeite a confirmação quando solicitada.\n• Consulte *pesquisas* para relatórios.\nNão envie senhas pelo menu.';
  }
  if (area === 'melhorias') return privado ? REDIRECIONAR_MELHORIAS :
    '*Melhorias no Meu*\n• Escreva *melhorias* para acompanhar propostas e pendências.\n• Descreva a alteração desejada em uma mensagem.\n• Use as opções de revisão e publicação apresentadas pela ponte.\nUma proposta não significa que a alteração foi implantada.';
  const grupos = {
    principal: '*Menu do Meu*\nEscreva *menu hoje*, *menu dinheiro*, *menu compras*, *menu casa*, *menu agenda*, *menu contatos*, *menu documentos*, *menu ia*, *menu melhorias* ou *menu sistema*.\nO número de avisos tem seu próprio menu interativo.',
    hoje: '*Hoje*\n• agenda hoje\n• o que vence hoje\n• pedidos ativos',
    dinheiro: '*Dinheiro*\n• saldo\n• extrato\n• quanto gastei hoje?\n• quanto posso gastar?',
    compras: '*Compras*\n• estoque\n• produtos\n• carrinho\n• comparar lojas [produto]',
    casa: '*Casa*\n• contas a pagar\n• o que vence esta semana?\n• energia\n• o que está faltando em casa?',
    agenda: '*Agenda*\n• agenda amanhã\n• me lembre amanhã de [assunto]',
    contatos: '*Contatos*\n• contatos\n• agenda [nome]\n• descreva o atendimento desejado',
    ia: '*IA*\n• status\n• pesquisas\n• pedidos whatsapp',
    sistema: '*Sistema*\n• status\n• desempenho whatsapp\n• desempenho consultas\n• avisos status',
  };
  return Object.hasOwn(grupos,area) ? grupos[area] : null;
}
function guiaMeu(texto) {
  const n=normal(texto);
  const m=n.match(/^menu(?: (principal|hoje|dinheiro|compras|casa|agenda|contatos|documentos|ia|melhorias|sistema))?$/);
  return m ? guia(m[1] || 'principal') : null;
}
module.exports={guia,guiaMeu,melhoriaRestrita,REDIRECIONAR_MELHORIAS};
