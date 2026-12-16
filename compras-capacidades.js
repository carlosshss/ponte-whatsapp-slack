'use strict';

// Inventário do que a Ponte realmente oferece, não de permissões presumidas da loja.
const ETAPAS = Object.freeze({
  busca: 'Busca', catalogo: 'Catálogo', conta: 'Conta compradora', frete: 'Frete',
  cupons: 'Cupons', carrinho: 'Carrinho externo', pedido: 'Pedido', pagamento: 'Pagamento',
  rastreio: 'Rastreio', devolucao: 'Devolução', reembolso: 'Reembolso',
});
function cfgParaCarrinho(id){
  const cfg=require('./marketplaces/lojas').LOJAS[id],I=require('./marketplaces/inventario');
  return cfg?.homologado===true&&I.validarContrato(cfg.inventario);
}
function matrizDaLoja(id, api = false, pedidos = false, navegador = false, pesquisaAoVivo = false, appsDoCelular = false) {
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
  if (navegador && loja) {
    // Sessão autorizada pelo dono (C02). Seletores ainda não homologados em conta real: a tela diz isso.
    const nota = ' (navegador autorizado; a validar no S20)';
    dados.busca = 'Pesquisa e leitura de anúncios pelo navegador' + nota;
    dados.conta = 'Sessão guardada cifrada; login, MFA e CAPTCHA são seus';
    const cfg=require('./marketplaces/lojas').LOJAS[id];
    dados.carrinho = cfgParaCarrinho(id)?'Inventário conferido; '+(cfg.adicaoHomologada===true?'sincronização conservadora':'adição aguarda homologação')+'; '+(cfg.edicaoHomologada===true?'edição autorizada':'edição aguarda homologação')+'; sem pagamento':'Carrinho externo: leitura parcial disponível; escrita bloqueada até homologação' + nota;
    dados.frete = cfg.freteHomologado===true?'Cotação por formulário de anúncio quando disponível; confirmar no checkout':'Frete declarado para CEP quando disponível; formulário dinâmico aguarda homologação';
    dados.cupons = cfg.cuponsHomologados===true?'Consulta de cupons; '+(cfg.aplicarCupomHomologado===true&&cfg.condicoesHomologadas===true?'aplicação por plano autorizado e verificado':'aplicação aguarda homologação')+'; cashback posterior':'Consulta e aplicação autorizada desenvolvidas; contratos ainda não homologados';
    dados.pedido = 'Checkout assistido; '+(cfg.pedidosHomologados===true?'consulta de pedidos pelo navegador':'consulta pelo navegador depende de homologação dos seletores')+'; pagamento no site';
    dados.rastreio = cfg.pedidosHomologados===true?'Consulta de rastreio da conta compradora':ml&&pedidos?condicionado:'Leitura de rastreio desenvolvida; validação da loja pendente';
    dados.pagamento = 'Você confirma no site, no seu aparelho';
  }
  if (pesquisaAoVivo && loja) dados.busca = 'Pesquisa ao vivo pelo navegador quando você pede; conta e disponibilidade ainda não testadas';
  // Apps instalados no celular: só leitura de busca, preço e promoções. Carrinho, pedido e pagamento nunca são feitos neles.
  if (appsDoCelular && loja) {
    dados.busca = 'Busca e preço pelo app da loja no celular, só leitura: nos horários automáticos e quando você pede';
    dados.catalogo = 'Promoções lidas no app da loja, cruzadas com a sua lista';
    dados.carrinho = pesquisa ? fora : 'Nunca pelo app do celular; ' + dados.carrinho.charAt(0).toLowerCase() + dados.carrinho.slice(1);
    dados.pagamento = 'Nunca pelo app do celular; ' + dados.pagamento.charAt(0).toLowerCase() + dados.pagamento.slice(1);
  }
  return Object.entries(ETAPAS).map(([chave, nome]) => ({ id: chave, nome, estado: dados[chave] }));
}
module.exports = { matrizDaLoja };
