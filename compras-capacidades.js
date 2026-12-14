'use strict';

// Inventário do que a Ponte realmente oferece, não de permissões presumidas da loja.
const ETAPAS = Object.freeze({
  busca: 'Busca', catalogo: 'Catálogo', conta: 'Conta compradora', frete: 'Frete',
  cupons: 'Cupons', carrinho: 'Carrinho externo', pedido: 'Pedido', pagamento: 'Pagamento',
  rastreio: 'Rastreio', devolucao: 'Devolução', reembolso: 'Reembolso',
});
function matrizDaLoja(id, api = false, pedidos = false) {
  const pesquisa = id === 'google';
  const ml = id === 'mercadoLivre';
  const loja = ['mercadoLivre', 'amazon', 'shopee'].includes(id);
  if (!pesquisa && !loja) return [];
  const fora = 'Não se aplica à fonte de pesquisa';
  const assistido = 'No site da loja';
  const condicionado = 'API configurada; acesso real a validar';
  const dados = {
    busca: 'Link oficial de pesquisa' + (loja ? ' e ofertas acompanhadas' : ''),
    catalogo: ml ? (api ? condicionado + ' (anúncio individual)' : 'API depende de credencial') :
      pesquisa ? 'Resultados de pesquisa' : 'Ofertas acompanhadas; API não integrada',
    conta: pesquisa ? fora : ml && pedidos ? condicionado + ' (verifica comprador)' : 'Não integrada; acesso no site',
    frete: pesquisa ? fora : ml && api ? condicionado + ' (uma unidade); carrinho inteiro manual' : 'Cotação manual no carrinho',
    cupons: pesquisa ? fora : 'Desconto informado manualmente; elegibilidade não verificada',
    carrinho: pesquisa ? fora : 'Carrinho interno; sincronização externa não integrada',
    pedido: pesquisa ? fora : ml && pedidos ? condicionado + ' (consulta)' : 'Registro manual ou sugestão pelo Gmail',
    pagamento: pesquisa ? fora : assistido + '; sem execução pela Ponte',
    rastreio: pesquisa ? fora : ml && pedidos ? condicionado + ' (quando a API expõe envio)' : 'Código informado ou site da loja',
    devolucao: pesquisa ? fora : assistido + '; registro local manual',
    reembolso: pesquisa ? fora : assistido + '; registro e conciliação locais',
  };
  return Object.entries(ETAPAS).map(([chave, nome]) => ({ id: chave, nome, estado: dados[chave] }));
}
module.exports = { matrizDaLoja };
