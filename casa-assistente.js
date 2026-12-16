'use strict';
// R12 (T-0235): a Casa falando com o assistente pessoal. Fachada estruturada sobre os módulos
// já existentes (estoque, lista, preços, entregas, previsão, equipamentos) + respostas naturais
// para as perguntas do dia a dia. Só consulta e registro reversível: nunca compra nem paga.

const { chaveProduto } = require('./util');
const DIA = 86400000;

function criarCasaAssistente({ estado = null, extras = null, compras = null, precosEstoque = null, mercado = null, contas = null, equipamentos = null, agora = Date.now } = {}) {
  const estoque = () => (extras && extras.listaEstoque ? extras.listaEstoque() : []);
  const aCaminho = () => {
    const lista = compras && compras.itensACaminho ? compras.itensACaminho() : [];
    return new Map(lista.map((i) => [chaveProduto(i.nome), i]));
  };
  const previsao = () => {
    if (compras && typeof compras.preverConsumo === 'function') { try { return compras.preverConsumo(null); } catch { /* segue abaixo */ } }
    try {
      const { prever } = require('./consumo-previsao');
      return prever(estoque(), { agora: agora(), aCaminhoPorNome: new Map([...aCaminho()].map(([k, v]) => [k, v.qtd])) });
    } catch { return []; }
  };

  /** O que está faltando em casa, já contando o que está a caminho. */
  function faltando() {
    const caminho = aCaminho();
    return estoque().filter((i) => ['acabou', 'acabando'].includes(i.estado)).map((i) => ({
      nome: i.nome, estado: i.estado, qtd: i.qtd ?? null, minimo: i.minimo ?? 1,
      aCaminho: caminho.get(chaveProduto(i.nome))?.qtd || 0,
    }));
  }

  /** O que comprar nesta semana: faltando + o que deve acabar em até 7 dias, com sugestão. */
  function semana() {
    const prev = new Map(previsao().map((p) => [chaveProduto(p.nome), p]));
    const caminho = aCaminho();
    const itens = [];
    for (const i of faltando()) itens.push({ ...i, motivo: 'em falta', sugerido: prev.get(chaveProduto(i.nome))?.sugerido || 1 });
    for (const p of previsao()) {
      if (p.estado !== 'tem' || !p.estimativaDisponivel || p.duracaoDias > 7 || itens.some((i) => chaveProduto(i.nome) === chaveProduto(p.nome))) continue;
      itens.push({ nome: p.nome, estado: p.estado, motivo: 'acaba em ~' + Math.round(p.duracaoDias) + ' dias', sugerido: p.sugerido, aCaminho: p.aCaminho });
    }
    return itens.filter((i) => !i.aCaminho);
  }

  /** Quanto custa repor o estoque: itens em falta com preço conhecido (sem frete afirmado). */
  function custoReposicao() {
    const precos = new Map((precosEstoque && precosEstoque.painel ? precosEstoque.painel() : []).map((p) => [chaveProduto(p.nome), p]));
    let total = 0, comPreco = 0;
    const itens = semana().map((i) => {
      const p = precos.get(chaveProduto(i.nome));
      const sugerido = i.sugerido || 1;
      const preco = p && Number.isFinite(p.preco) ? p.preco : null;
      if (preco !== null) { total += preco * sugerido; comPreco++; }
      return { nome: i.nome, sugerido, preco, parcial: preco === null };
    });
    return { itens, total: comPreco ? Math.round(total * 100) / 100 : null, comPreco, total_itens: itens.length };
  }

  /** Acompanha o preço de um produto (reversível): já monitorado mostra o estado; senão, começa. */
  function acompanharPreco(termo) {
    if (!mercado || !mercado.acompanhar) return null;
    const alvo = String(termo || '').trim();
    if (!alvo || alvo.length < 3) return 'Diga o produto para acompanhar o preço (ex.: acompanha o preço do café).';
    const existente = mercado.listaPainel ? mercado.listaPainel().find((p) => chaveProduto(p.nome).includes(chaveProduto(alvo))) : null;
    if (existente) {
      const preco = existente.resultado && Number.isFinite(existente.resultado.valor) ? ' Último preço: R$ ' + (existente.resultado.valor / 100).toFixed(2).replace('.', ',') + '.' : '';
      return 'Já acompanho o preço de ' + existente.nome + '.' + preco + ' Aviso quando atingir o preço-alvo ou ficar mais barato.';
    }
    const e = estoque().find((i) => chaveProduto(i.nome).includes(chaveProduto(alvo)));
    const item = mercado.acompanhar(alvo, { marca: e && e.marca, qtd: e && e.qtdPacote, un: e && e.unPacote });
    if (!item) return 'Não consegui começar a acompanhar ' + alvo + '. Confira o nome do produto.';
    if (mercado.procurarAgora) mercado.procurarAgora([item.id]);
    return 'Passando a acompanhar o preço de ' + alvo + '. Aviso quando encontrar preço bom ou quando você perguntar.';
  }

  function textoFaltando() {
    const f = faltando();
    if (!f.length) return '🧺 Nada em falta em casa agora.';
    return ['🧺 *Faltando em casa*', ...f.slice(0, 10).map((i) => '• ' + i.nome + ' (' + i.estado + (i.aCaminho ? ', ' + i.aCaminho + ' a caminho' : '') + ')')].join('\n');
  }

  function textoEncomendas() {
    if (!compras || !compras.resumoPosCompra) return '📦 Não tenho pedidos registrados para acompanhar.';
    const r = compras.resumoPosCompra();
    const linhas = (r.entregas || []).slice(0, 8).map((i) => {
      const estado = ({ pago: 'compra feita, sem leitura de envio', separando: 'em separação', enviado: 'enviado', entregue: 'entregue pela loja', devolucao: 'em devolução', reembolsado: 'reembolso', cancelado: 'cancelado', aguardando_pagamento: 'pagamento pendente' })[i.etapa] || i.situacao.replaceAll('_', ' ');
      return '• ' + i.loja + ' · ' + estado + (i.atrasoDias > 0 ? ' · ' + i.atrasoDias + ' dia(s) de atraso' : '') + (i.prazo ? ' · prazo ' + i.prazo.split('-').reverse().join('/') : '');
    });
    const correios = (r.correios || []).slice(0, 4).map((e) => '• Correios · ' + e.numero + (e.nome ? ' (' + e.nome + ')' : ''));
    const todos = [...linhas, ...correios];
    return todos.length ? ['📦 *O que ainda não chegou*', ...todos].join('\n') : '📦 Nenhuma encomenda a caminho.';
  }

  function textoSemana() {
    const itens = semana();
    if (!itens.length) return '🛒 Nada urgente para comprar nesta semana.';
    return ['🛒 *Para comprar nesta semana*', ...itens.slice(0, 10).map((i) => '• ' + i.nome + ' — ' + i.motivo + (i.sugerido ? ' · sugerido ' + i.sugerido : ''))].join('\n');
  }

  function textoCusto() {
    const c = custoReposicao();
    if (!c.itens.length) return '🛒 Nada para repor no estoque agora.';
    const linhas = c.itens.slice(0, 10).map((i) => '• ' + i.nome + ' · ' + i.sugerido + (i.preco !== null ? ' × R$ ' + i.preco.toFixed(2).replace('.', ',') : ' (sem preço ainda)'));
    const total = c.total !== null ? 'Estimativa do que já tem preço (' + c.comPreco + ' de ' + c.total_itens + '): *R$ ' + c.total.toFixed(2).replace('.', ',') + '*. Sem frete.' : 'Ainda sem preço para estimar o total.';
    return ['💸 *Custo de reposição do estoque*', ...linhas, '', total].join('\n');
  }

  function textoTarefas() {
    const linhas = [];
    const v = equipamentos && equipamentos.vencimentos ? equipamentos.vencimentos() : null;
    if (v) {
      for (const m of v.preventivasVencidas.slice(0, 3)) linhas.push('• ' + m.nome + ': ' + m.tipo + ' vencida');
      for (const m of v.preventivasProximas.slice(0, 3)) linhas.push('• ' + m.nome + ': ' + m.tipo + ' até ' + m.proximaEm.split('-').reverse().join('/'));
      for (const g of v.garantiasVencendo.slice(0, 3)) linhas.push('• Garantia de ' + g.nome + ' vence em ' + g.dias + ' dias');
    }
    for (const i of faltando().slice(0, 5)) linhas.push('• Comprar ' + i.nome);
    if (contas && contas.aPagar) {
      try { for (const c of contas.aPagar().slice(0, 3)) linhas.push('• Pagar ' + c.nome + ' (dia ' + String(c.data || '').slice(8) + ')'); } catch { /* contas variam por versão */ }
    }
    return linhas.length ? ['🛠️ *Tarefas e pendências da casa*', ...linhas].join('\n') : '🛠️ Nenhuma tarefa doméstica pendente agora.';
  }

  /** Perguntas naturais da Casa; o que não casa aqui segue para o assistente, como sempre. */
  async function responder(texto) {
    const s = String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[?!.]+\s*$/, '').replace(/\s+/g, ' ').trim();
    if (!s || s.split(' ').length > 16) return null;
    if (/^(?:o que (?:esta|ta) faltando(?: em casa)?|o que falta(?: em casa)?|o que (?:eu )?(?:tenho|preciso) (?:que )?comprar(?: em casa)?|o que (?:eu )?preciso ter em casa)$/.test(s)) return textoFaltando();
    if (/^(?:monta(?:r)?|monte|me monta|faz|faca) (?:a |minha )?lista(?: de compras)?$/.test(s)) return precosEstoque && precosEstoque.textoLista ? precosEstoque.textoLista() : textoFaltando();
    if (/^onde (?:eu )?(?:consigo|posso|devo|compro|encontro)/.test(s)) {
      const termo = s.replace(/^onde (?:eu )?(?:consigo|posso|devo|compro|encontro)/, '').replace(/^(?:o |a |os |as |mais ?barato |de |da |do |em |por |no |na )+/, '').replace(/ (?:mais ?barato)?$/, '').trim();
      if (termo.length >= 3 && extras && extras.comando) {
        const c = await extras.comando('compara ' + termo);
        if (c) return c;
      }
      return precosEstoque && precosEstoque.textoLocal ? precosEstoque.textoLocal() : 'Ainda não tenho ofertas dos mercados para comparar.';
    }
    if (/^(?:acompanh[ae]|acompanhar|vigia|vigiar|monitora|monitorar) (?:o |a )?preco(?: d[eoa])? ([a-z0-9 ]{2,40})$/.test(s)) return acompanharPreco((s.match(/preco(?: d[eoa])? ([a-z0-9 ]{2,40})$/) || [])[1] || '');
    if (/^quanto tempo (?:minha |meu |o |a )?([a-z0-9 ]{2,40}) vai durar$/.test(s)) {
      const termo = (s.match(/^quanto tempo (?:minha |meu |o |a )?([a-z0-9 ]{2,40}) vai durar$/) || [])[1];
      return compras && compras.comando ? compras.comando('quanto tempo ' + termo + ' vai durar') : 'Ainda não tenho histórico de consumo para estimar.';
    }
    if (/^(?:(?:quais|quais sao) (?:minhas )?(?:encomendas|compras|pedidos) (?:que )?(?:ainda )?nao (?:chegaram|foram entregues)|o que (?:ainda )?nao chegou|o que (?:esta|ta) a caminho|encomendas a caminho|minhas encomendas)$/.test(s)) return textoEncomendas();
    if (/^o que (?:eu )?preciso comprar (?:nesta|nessa|esta|essa|na) semana$/.test(s)) return textoSemana();
    if (/^(?:quanto (?:eu )?(?:vou|irei) gastar(?: para| pra) repor(?: o| a)?(?: meu| minha)? estoque|quanto custa repor(?: o| a)?(?: meu| minha)? estoque|custo de reposicao)$/.test(s)) return textoCusto();
    if (/^(?:(?:quais|quais sao) (?:as |os |minhas |meus )?(?:tarefas|afazeres|coisas) (?:domesticas|de casa)(?: (?:que )?(?:estao|ficam|estao) )?(?:pendentes|em aberto|para fazer|abertas)?|o que (?:eu )?tenho (?:que )?fazer em casa)$/.test(s)) return textoTarefas();
    if (/^(?:validades|o que (?:esta|ta) perto de vencer|o que vence (?:em breve|logo|proximamente)|o que (?:esta|ta) vencendo)$/.test(s)) return textoValidades();
    const val = s.match(/^validade ([a-z0-9 ]{2,40}) (\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
    if (val) {
      if (!extras || !extras.definirValidade) return 'Não consigo registrar validade agora.';
      const ano = val[4] ? (val[4].length === 2 ? '20' + val[4] : val[4]) : String(new Date(agora()).getFullYear());
      const iso = ano + '-' + String(val[3]).padStart(2, '0') + '-' + String(val[2]).padStart(2, '0');
      return extras.definirValidade(val[1].trim(), iso) ? 'Validade de ' + val[1].trim() + ' registrada: ' + val[2] + '/' + val[3] + '/' + ano + '.' : 'Não achei ' + val[1].trim() + ' no estoque ou a data é inválida.';
    }
    if (/^(?:plano (?:de compras|mensal)(?: (?:do|desse|deste|neste|nesse) mes)?|plano do mes|planejamento (?:mensal|do mes)|o que vou comprar (?:esse|este|neste) mes)$/.test(s)) return precosEstoque && precosEstoque.textoPlanoMensal ? precosEstoque.textoPlanoMensal() : 'Ainda não tenho previsões para montar o plano do mês.';
    if (/^(?:o que (?:esta|ta) em promocao|promocoes|o que vale a pena comprar)$/.test(s)) return textoPromocoes();
    if (/^(?:quanto (?:eu )?economizei|economia|minhas economias)(?: (?:esse|este|neste) mes)?$/.test(s)) return textoEconomia();
    return null;
  }

  const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',');

  /** Itens com validade perto (ou vencida): controle de validade da despensa. */
  function validades({ dias = 30 } = {}) {
    return estoque().filter((i) => i.validade).map((i) => ({ nome: i.nome, validade: i.validade, dias: Math.round((Date.parse(i.validade + 'T23:59:59') - agora()) / DIA) }))
      .filter((i) => i.dias <= dias).sort((a, b) => a.dias - b.dias);
  }

  function textoValidades() {
    const v = validades({ dias: 30 });
    if (!v.length) return '🗓️ Nenhum produto com validade cadastrada perto de vencer. Use *validade ITEM DD/MM/AAAA* para cadastrar.';
    return ['🗓️ *Validades*', ...v.slice(0, 10).map((i) => '• ' + i.nome + ': ' + (i.dias < 0 ? 'vencido em ' : 'vence em ') + i.validade.split('-').reverse().join('/') + (i.dias >= 0 ? ' (' + i.dias + ' dias)' : ''))].join('\n');
  }

  /** Ofertas bem abaixo do preço usual do produto (mediana do histórico do mercado). */
  function textoPromocoes() {
    try {
      const { ofertasParaCasa } = require('./ofertas');
      const promo = ofertasParaCasa(estado || {}, estoque()).ofertas.filter((o) => o.promocao);
      if (!promo.length) return '🏷️ Nenhuma promoção vantajosa entre as ofertas lidas agora.';
      return ['🏷️ *Promoções que valem a pena* (abaixo do preço usual)', ...promo.slice(0, 10).map((o) => '• ' + o.produto + ' — ' + o.loja + ' — ' + brl(o.preco) + (o.itens.length ? ' · na sua lista: ' + o.itens.join(', ') : ''))].join('\n');
    } catch { return '🏷️ Não consegui ler as ofertas agora.'; }
  }

  /** Economia real: preço pago contra o preço usual do mesmo anúncio, quando há histórico. */
  function textoEconomia() {
    if (!compras || !compras.economia) return '💰 Ainda sem histórico de economia.';
    const inicioDoMes = new Date(agora()); inicioDoMes.setDate(1); inicioDoMes.setHours(0, 0, 0, 0);
    const doMes = compras.economia(inicioDoMes.getTime());
    const total = compras.economia(0);
    const centavos = (v) => 'R$ ' + (v / 100).toFixed(2).replace('.', ',');
    const linhas = doMes.eventos.slice(0, 6).map((e) => '• ' + e.item + ' · economia ' + centavos(e.economia) + ' (pagou ' + centavos(e.preco) + ' em vez de ' + centavos(e.usual) + ')');
    return ['💰 *Economia nas compras*', 'Este mês: ' + centavos(doMes.total) + ' em ' + doMes.quantidade + ' compra(s).', 'Desde o começo: ' + centavos(total.total) + '.', ...linhas,
      'Comparo o preço pago com o preço usual do mesmo anúncio; sem histórico, não conto economia.'].join('\n');
  }

  return { responder, faltando, semana, custoReposicao, previsao, acompanharPreco, validades, textoFaltando, textoEncomendas, textoSemana, textoCusto, textoTarefas, textoValidades, textoPromocoes, textoEconomia,
    planoMensal: () => (precosEstoque && precosEstoque.planoMensal ? precosEstoque.planoMensal() : { itens: [], total: null }) };
}

module.exports = { criarCasaAssistente };
