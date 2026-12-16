'use strict';
// R12 (T-0235): a Casa falando com o assistente pessoal. Fachada estruturada sobre os módulos
// já existentes (estoque, lista, preços, entregas, previsão, equipamentos) + respostas naturais
// para as perguntas do dia a dia. Só consulta e registro reversível: nunca compra nem paga.

const { chaveProduto } = require('./util');
const DIA = 86400000;

function criarCasaAssistente({ estado = null, salvarEstado = () => {}, extras = null, compras = null, precosEstoque = null, mercado = null, contas = null, equipamentos = null, monitoramento = null, conversa = null, ferramentas = null, agora = Date.now } = {}) {
  // R27: acompanhamento único de preços, referências da conversa e ferramentas estruturadas.
  const E = estado || {};
  const mon = monitoramento || require('./casa-monitoramento').criarMonitoramentoPrecos({ estado: E, mercado, agora, salvarEstado });
  const conv = conversa || require('./casa-conversa').criarConversaCasa({ estado: E, agora });
  const lembrada = (tipo, itens, texto) => { try { conv.lembrar('dono', { tipo, itens }); } catch { /* contexto é auxílio, nunca trava */ } return texto; };
  const estoque = () => (extras && extras.listaEstoque ? extras.listaEstoque() : []);
  const aCaminho = () => {
    const lista = compras && compras.itensACaminho ? compras.itensACaminho() : [];
    return new Map(lista.map((i) => [chaveProduto(i.nome), i]));
  };
  const previsao = () => {
    if (compras && typeof compras.preverConsumo === 'function') { try { return compras.preverConsumo(null); } catch { /* segue abaixo */ } }
    try {
      const { prever } = require('./consumo-previsao');
      return prever(estoque(), { agora: agora(), aCaminhoPorNome: aCaminho() });
    } catch { return []; }
  };

  /** O que está faltando em casa, já contando o que está a caminho. */
  function faltando() {
    const caminho = aCaminho();
    return estoque().filter((i) => ['acabou', 'acabando', 'pouco'].includes(i.estado)).map((i) => ({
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
    for (const p of prev.values()) {
      if (p.estado !== 'tem' || !p.estimativaDisponivel || p.duracaoDias > 7 || itens.some((i) => chaveProduto(i.nome) === chaveProduto(p.nome))) continue;
      itens.push({ nome: p.nome, estado: p.estado, motivo: 'acaba em ~' + Math.round(p.duracaoDias) + ' dias', sugerido: p.sugerido, aCaminho: p.aCaminho });
    }
    return itens.flatMap((i) => {
      const p = prev.get(chaveProduto(i.nome));
      if (p?.cobertura && !p.comprar) return [];
      return [{ ...i, sugerido: p?.comprar || 1, prazoIncerto: !!p?.prazoIncerto }];
    });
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

  /** "preço do café do meu estoque abaixo de 12,50" → produto resolvido no estoque + condição. */
  function interpretarAcompanhar(bruto) {
    let resto = String(bruto || '').trim().toLowerCase();
    resto = resto.replace(/\s+e (?:me )?avis(?:a|e) (?:quando|se) (?:o preco )?(?:baixar|cair|diminuir)[.!?]*$/, '').trim();
    let condicao = null;
    const c = resto.match(/(?:abaixo de|menos (?:de|que)|ate|embaixo de|por menos de|por ate|mais barato (?:de|que)) (?:r\$ ?)?(\d+(?:[.,]\d{1,2})?)/);
    if (c) {
      condicao = 'abaixo de R$ ' + c[1].replace('.', ',');
      resto = (resto.slice(0, c.index) + ' ' + resto.slice(c.index + c[0].length)).replace(/\s+/g, ' ').trim();
    }
    resto = resto.replace(/ (?:do|da|de|no|na) (?:meu|minha|nosso|nossa) (?:estoque|casa|lista|cozinha|despensa)\b/g, ' ').replace(/\s+/g, ' ').trim();
    resto = resto.replace(/^(?:o |a |os |as )+/, '').replace(/ (?:mais barato|mais barata)$/, '').trim();
    if (!resto) return null;
    // Resolve para o nome do ESTOQUE quando existe — nunca nomeia o acompanhamento pela frase recebida.
    const lista = estoque();
    const e = lista.find((i) => chaveProduto(i.nome) === chaveProduto(resto)) || lista.find((i) => chaveProduto(resto).includes(chaveProduto(i.nome)) && chaveProduto(i.nome).length >= 3);
    return { produto: e ? e.nome : resto, condicao, noEstoque: !!e };
  }

  /** Acompanha o preço (reversível) pelo registro único do mercado/Casa + balcão. */
  function acompanharPreco(bruto) {
    const alvo = interpretarAcompanhar(bruto);
    if (!alvo || alvo.produto.length < 2) return 'Diga o produto para acompanhar o preço (ex.: acompanha o preço do café).';
    const e = estoque().find((i) => chaveProduto(i.nome) === chaveProduto(alvo.produto));
    const r = mon.acompanhar({ produto: alvo.produto, condicao: alvo.condicao, dono: 'dono', marca: e && e.marca, qtd: e && e.qtdPacote, un: e && e.unPacote });
    if (!r.ok) return 'A busca de preços não confirmou o acompanhamento de ' + alvo.produto + '. Tente novamente mais tarde.';
    const cond = alvo.condicao ? ' com aviso ' + alvo.condicao : '';
    const origem = alvo.noEstoque ? ' É o produto do seu estoque.' : '';
    if (r.registro?.estado === 'pausado') return 'O acompanhamento de ' + alvo.produto + ' continua pausado.';
    if (r.novo) return 'Passando a acompanhar o preço de ' + alvo.produto + cond + '.' + origem + ' Aviso quando encontrar preço bom ou quando você perguntar.';
    return (r.alterado ? 'Atualizei o acompanhamento de ' + alvo.produto + cond + '.' : 'Já acompanho o preço de ' + alvo.produto + cond + '.') + origem + ' Para parar: *para de acompanhar ' + alvo.produto + '*.';
  }

  /** "para de acompanhar esse café" — resolve a referência e cancela o MESMO registro. */
  function textoPararAcompanhar(termo) {
    const achado = mon.porReferencia(termo, 'dono') || (() => { const r = conv.resolver('dono', String(termo || '')); return r.achado && r.item ? mon.porReferencia(r.item.nome, 'dono') : null; })();
    if (!achado) return 'Não achei nenhum acompanhamento para ' + String(termo || '').trim() + '. Diga o nome do produto (ex.: para de acompanhar café).';
    const r = mon.cancelar(achado.id, 'dono');
    return r.ok ? 'Parei de acompanhar ' + r.registro.produto + '. Ele não está mais na lista de preços.' : 'Não consegui parar o acompanhamento agora.';
  }

  function textoPausarRetomar(termo, pausar) {
    const achado = mon.porReferencia(termo, 'dono');
    if (!achado) return 'Não achei acompanhamento para ' + String(termo || '').trim() + '.';
    const r = pausar ? mon.pausar(achado.id, 'dono') : mon.retomar(achado.id, 'dono');
    return r.ok ? (pausar ? '⏸ Paussei a busca de ' + r.registro.produto + '. Ele continua na lista.' : '▶️ Retomei a busca de ' + r.registro.produto + '.') : 'Não consegui mudar o acompanhamento agora.';
  }

  /** Resposta a uma referência ("e o segundo?", "esse café", "a mais barata"): o item e seus dados. */
  function textoReferencia(ref) {
    if (!ref.item) {
      if (ref.itens && ref.itens.length) return 'Da última resposta, o que falta é: ' + ref.itens.map((x) => x.nome).join(', ') + '.';
      return conv.pedirEsclarecimento(ref);
    }
    const i = ref.item;
    const pos = ['', 'primeiro', 'segundo', 'terceiro', 'quarto', 'quinto'][ref.indice] || (ref.indice + 'º');
    const detalhes = [];
    if (i.estado) detalhes.push('estado: ' + String(i.estado).replace(/_/g, ' '));
    if (i.motivo) detalhes.push(String(i.motivo));
    const valor = i.preco ?? i.precoUnitario ?? i.valor;
    if (Number.isFinite(valor)) detalhes.push('R$ ' + Number(valor).toFixed(2).replace('.', ','));
    if (i.aCaminho) detalhes.push(i.aCaminho + ' a caminho' + (i.prazoIncerto ? ' — confirme o prazo antes de comprar' : ''));
    return 'O ' + pos + ' da última resposta é *' + i.nome + '*' + (detalhes.length ? ' — ' + detalhes.join(' · ') : '') + '.';
  }

  /** R27: "monta a lista e vê onde fica mais barato" — o que falta + preço conhecido + melhor oferta. */
  function montarListaComPrecos() {
    const itens = semana();
    const precos = new Map((precosEstoque && precosEstoque.painel ? precosEstoque.painel() : []).map((p) => [chaveProduto(p.nome), p]));
    let ofertas = [];
    try { ofertas = require('./ofertas').ofertasParaCasa(estado || {}, estoque(), agora()).ofertas; } catch { /* sem ofertas lidas agora */ }
    const linhas = itens.map((i) => {
      const p = precos.get(chaveProduto(i.nome));
      const candidatas = ofertas.filter((o) => Number.isFinite(o.preco) && (chaveProduto(o.produto).includes(chaveProduto(i.nome)) || (o.itens || []).some((x) => chaveProduto(x) === chaveProduto(i.nome)))).sort((a, b) => a.preco - b.preco);
      const melhor = candidatas[0] || null;
      return { nome: i.nome, sugerido: i.sugerido || 1, preco: p && Number.isFinite(p.preco) ? p.preco : null, melhorPreco: melhor ? melhor.preco : null, melhorLoja: melhor ? melhor.loja : null };
    });
    return { itens: linhas, total: Math.round(linhas.reduce((s, i) => s + ((i.melhorPreco ?? i.preco) || 0) * (i.sugerido || 1), 0) * 100) / 100 };
  }

  function textoListaComPrecos() {
    const m = montarListaComPrecos();
    if (!m.itens.length) return '🛒 Nada urgente para comprar nesta semana.';
    const linhas = m.itens.map((i) => '• ' + i.nome + ' · sugerido ' + i.sugerido +
      (i.melhorPreco !== null ? ' · mais barato R$ ' + i.melhorPreco.toFixed(2).replace('.', ',') + (i.melhorLoja ? ' em ' + i.melhorLoja : '') : i.preco !== null ? ' · preço conhecido R$ ' + i.preco.toFixed(2).replace('.', ',') : ' · sem preço ainda'));
    return ['🛒 *Lista com preços* — o que falta e onde está mais barato', ...linhas, '',
      'Estimativa do que já tem preço: *R$ ' + m.total.toFixed(2).replace('.', ',') + '*. Sem frete.'].join('\n');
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

  /** R31: resumo LOCAL da casa — eventos da automação + o que falta. Texto pronto, sem envio. */
  function textoResumoCasa() {
    const evs = ((E.automacaoCasa && E.automacaoCasa.eventos) || []).filter((e) => !e.entregue).slice(-8);
    const linhas = [];
    for (const e of evs) linhas.push('• ' + e.assunto + ': ' + String(e.tipo).replace(/_/g, ' ') + (e.chave ? ' (' + e.chave + ')' : ''));
    for (const i of faltando().slice(0, 5)) linhas.push('• estoque: repor ' + i.nome);
    if (!linhas.length) return '🏠 Nada pendente na casa agora.';
    return ['🏠 *Resumo da casa*', ...linhas, 'Este resumo é local: diga *resumo da casa* quando quiser.'].join('\n');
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
    if (!s) return null;
    // R27: sem limite arbitrário de palavras. Continuação de lista ("mais"), referências
    // ("e o segundo?", "esse café", "a mais barata"), acompanhamento de preço com produto e
    // condição resolvidos, e a ação composta lista + preços. O resto segue como sempre.
    if (s === 'mais' || s === 'continuar' || s === 'proximo') {
      const ctx = conv.contexto('dono');
      if (ctx && ctx.itens.length > 10) {
        const ja = Number(ctx.mostrados || 10);
        const prox = ctx.itens.slice(ja, ja + 10);
        if (prox.length) {
          ctx.mostrados = ja + prox.length;
          return prox.map((i) => '• ' + i.nome).join('\n') + (ctx.itens.length > ctx.mostrados ? '\n\nTem mais ' + (ctx.itens.length - ctx.mostrados) + '. Diga *mais*.' : '');
        }
      }
    }
    if (/^monta(?:r)? (?:a |minha )?lista(?: de compras)?\b.*\b(?:mais barato|mais barata|onde|precos|preco|confere|ve|veja|olha)\b/.test(s)) return lembrada('lista-precos', montarListaComPrecos().itens, textoListaComPrecos());
    const parar = s.match(/^(?:para|pare|deixa de|cancela|cancelar|tira|desliga) (?:de )?(?:acompanhar|vigiar|monitorar) (.+)$/);
    if (parar) return textoPararAcompanhar(parar[1]);
    const pausa = s.match(/^(?:pausa|pausar|retoma|retomar) (?:o |a )?(?:preco|acompanhamento|busca)(?: d[eoa])? (.+)$/);
    if (pausa) return textoPausarRetomar(pausa[1], /^paus/.test(s));
    if (/^(?:o que (?:voce )?acompanha|acompanhamentos|o que (?:esta|ta) sendo acompanhado|produtos monitorados)$/.test(s)) return mon.texto('dono');
    const achou = s.match(/^(?:acompanh[ae]|acompanhar|monitora|monitorar|vigia|vigiar|quero acompanhar) (?:o |a )?preco(?: d[eoa])? (.+)$/);
    if (achou) return acompanharPreco(achou[1]);

    if (/^(?:o que (?:esta|ta) faltando(?: em casa)?|o que falta(?: em casa)?|o que (?:eu )?(?:tenho|preciso) (?:que )?comprar(?: em casa)?|o que (?:eu )?preciso ter em casa)$/.test(s)) return lembrada('faltando', faltando(), textoFaltando());
    if (/^(?:monta(?:r)?|monte|me monta|faz|faca) (?:a |minha )?lista(?: de compras)?$/.test(s)) return precosEstoque && precosEstoque.textoLista ? precosEstoque.textoLista() : textoFaltando();
    if (/^onde (?:eu )?(?:consigo|posso|devo|compro|encontro)/.test(s)) {
      const termo = s.replace(/^onde (?:eu )?(?:consigo|posso|devo|compro|encontro)/, '').replace(/^(?:o |a |os |as |mais ?barato |de |da |do |em |por |no |na )+/, '').replace(/ (?:mais ?barato)?$/, '').trim();
      if (termo.length >= 3 && extras && extras.comando) {
        const c = await extras.comando('compara ' + termo);
        if (c) return c;
      }
      return precosEstoque && precosEstoque.textoLocal ? precosEstoque.textoLocal() : 'Ainda não tenho ofertas dos mercados para comparar.';
    }
    if (/^quanto tempo (?:minha |meu |o |a )?([a-z0-9 ]{2,40}) vai durar$/.test(s)) {
      const termo = (s.match(/^quanto tempo (?:minha |meu |o |a )?([a-z0-9 ]{2,40}) vai durar$/) || [])[1];
      return compras && compras.comando ? compras.comando('quanto tempo ' + termo + ' vai durar') : 'Ainda não tenho histórico de consumo para estimar.';
    }
    if (/^(?:(?:quais|quais sao) (?:minhas )?(?:encomendas|compras|pedidos) (?:que )?(?:ainda )?nao (?:chegaram|foram entregues)|o que (?:ainda )?nao chegou|o que (?:esta|ta) a caminho|encomendas a caminho|minhas encomendas)$/.test(s)) return textoEncomendas();
    if (/^o que (?:eu )?preciso comprar (?:nesta|nessa|esta|essa|na) semana$/.test(s)) return lembrada('semana', semana(), textoSemana());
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
    if (/^(?:resumo da casa|avisos da casa|o que aconteceu em casa)$/.test(s)) return textoResumoCasa();
    // R27: referência difusa ("e o segundo?", "esse café", "a mais barata") só DEPOIS das
    // rotas explícitas — intent claro nunca é engolido por uma leitura de contexto.
    const referenciaSimples = /^(?:e\s+)?(?:o |a |os |as )?(?:primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|\d{1,2})(?: (?:item|opcao|da lista|do resultado))?$|^(?:e\s+)?(?:o |a )?(?:mais|menos) (?:barat[oa]|economica?)?$|^(?:e\s+)?(?:esse|essa|este|esta|aquele|aquela) \S+$/.test(s);
    if (referenciaSimples || conv.contexto('dono')) {
      const ref = conv.resolver('dono', s);
      if (ref.achado || referenciaSimples) return textoReferencia(ref);
    }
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

  const api = { responder, faltando, semana, custoReposicao, previsao, acompanharPreco, validades, textoFaltando, textoEncomendas, textoSemana, textoCusto, textoTarefas, textoValidades, textoPromocoes, textoEconomia, textoListaComPrecos, interpretarAcompanhar, textoResumoCasa,
    monitoramento: mon, conversa: conv,
    planoMensal: () => (precosEstoque && precosEstoque.planoMensal ? precosEstoque.planoMensal() : { itens: [], total: null }) };
  // R27: ferramentas estruturadas para o planejador do balcão (Opus) — mesmo envelope em todas.
  api.ferramentas = ferramentas || require('./casa-ferramentas').criarCasaFerramentas({
    estado: E, agora, casa: api, extras, compras, precosEstoque, mercado, contas, equipamentos, monitoramento: mon, conversa: conv,
  });
  return api;
}

module.exports = { criarCasaAssistente };
