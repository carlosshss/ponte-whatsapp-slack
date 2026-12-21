'use strict';
// O que o painel mostra e faz no dia a dia: pendências de hoje, contas, gastos sem categoria, estoque e preços.
// Só números e nomes de itens: nada de conversas nem do cofre. Nunca compra nem paga: "Paguei" só marca.
const { ofertasParaCasa } = require('./ofertas');
const brl = (n) => 'R$ ' + Number(n || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const p2 = (n) => String(n).padStart(2, '0');
const diaISO = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const CATEGORIAS = [['mercado', 'Mercado'], ['combustivel', 'Combustível'], ['comida', 'Comida fora'], ['lazer', 'Lazer'], ['estudo', 'Estudo/Trabalho'], ['carro', 'Carro'], ['saude', 'Saúde'], ['gatos', 'Gatos'], ['casa', 'Casa e contas'], ['construcao', 'Construção'], ['roupas', 'Roupas'], ['lojas', 'Lojas'], ['outros', 'Outros']];
const maiuscula = (s) => { const t = String(s || ''); return t.charAt(0).toUpperCase() + t.slice(1); };
/** Mesma chave de comparação do mercado: sem acento, sem pontuação e sem caixa. */
const chaveProduto = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const limparProduto = (x, max) => String(x ?? '').replace(/[\u0000-\u001f*_~\x60]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** "Molho de tomates, sabão de lava-loça." junta dois produtos: devolve as partes (lista vazia se for um produto só). Mesmo critério de partesDoProduto no app.js. */
function dividirProduto(nome) {
  const partes = String(nome || '').replace(/[.;,\s]+$/, '').split(/\s*[,;]\s*|\s+\+\s+/).map((x) => x.trim()).filter(Boolean);
  const produto = (x) => x.split(/\s+/).length >= 2 && /\p{L}{4,}/u.test(x) && !/^(tipo|sabor|marca|com|sem|cor|tamanho|pacote|caixa|refil|fardo|kit)\b/i.test(x);
  if (partes.length < 2 || !partes.every(produto)) return [];
  return partes.map((x) => { const s = x.replace(/\blava-?lo[cç]as?\b/gi, 'lava-louça'); return s.charAt(0).toUpperCase() + s.slice(1); });
}
/** Quando o pedido saiu: "às 09:12" se foi hoje, senão "em 12/12/2026". */
const quandoPedido = (ts) => { if (!ts) return ''; const d = new Date(ts); return diaISO(d) === diaISO() ? 'às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'em ' + d.toLocaleDateString('pt-BR'); };

function criarPainelCasa({ estado, salvarEstado, extras = null, mercado = null, contas = null, banco = null, financas = null, busca = null, problemas = () => [], mostrarGastosParecidos = () => false, mostrarAlertasProativos = () => false, precosDaLista = null, aCaminho = () => [], equipamentos = null, conversaBalcao = () => null, avisosDoBalc = () => null, assistenteDoBalc = () => null, appsCasa = () => null }) {
  // Links para comprar (pedido do dono, 17/12/2026): Comprei e Descartar só marcam.
  const links = require('./links-compra').criarLinksCompra({ estado, salvarEstado });
  const gastosSemCategoria = () => ((estado.extras && estado.extras.gastos) || []).filter((g) => g.banco && g.valor > 0 && g.cat === 'outros' && !g.confirmado && g.dia >= diaISO(new Date(Date.now() - 35 * 86400000)));

  const chaveLoja = (g) => String(g.estab || '#' + g.id).toLowerCase();
  /** Gastos que faltam dizer o que foi: compras sem categoria e saídas do banco sem explicação, numa lista só. */
  function aExplicar() {
    const lojas = new Map(); // a mesma loja é uma pergunta só
    for (const g of gastosSemCategoria()) {
      const nome = String(g.estab || g.desc || 'Compra').slice(0, 50) + (g.empresa && String(g.empresa).toLowerCase() !== String(g.estab || '').toLowerCase() ? ` (${String(g.empresa).slice(0, 40)})` : ''), k = chaveLoja(g), j = lojas.get(k);
      if (j) { j.valor += g.valor; j.vezes++; if (g.dia > j.dia) j.dia = g.dia; } else lojas.set(k, { acao: 'categoria', id: g.id, nome, valor: g.valor, dia: g.dia, detalhe: g.detalhe || '', vezes: 1 });
    }
    const a = [...lojas.values()];
    const b = (banco ? banco.pendentes() : []).map((s) => ({ acao: 'explicar', id: s.n, nome: String(s.desc).slice(0, 50), valor: s.valor, dia: s.data, detalhe: s.detalhe || '' }));
    return [...a, ...b].sort((x, y) => String(y.dia).localeCompare(String(x.dia))).slice(0, 40);
  }

  // R28: dados das telas novas (orçamento, lotes e recorrência), sempre com fonte e horário.
  // O horário é o da fonte real: a última gravação do estado (estado.salvoEm, posto pelo
  // estado-disco). Sem gravação registrada (testes/estados antigos), cai no relógio atual.
  const lidoEm = () => estado.salvoEm || Date.now();
  const orcamentoDoMes = () => {
    try {
      const O = require('./orcamento');
      const mes = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
      const r = O.doPainel(estado, mes);
      return { ...r, previstosPorMes: estado.extras?.orcamentos || {}, fonte: 'Gastos registrados e pedidos em aberto', atualizadoEm: lidoEm() };
    } catch (e) { return { falhou: true, motivo: String(e.message).slice(0, 120) }; }
  };
  const recorrenciaDaCasaDados = () => {
    try {
      const R = require('./recorrencias');
      const X = estado.extras || {};
      const nomeDe = (item) => { const e = (extras && extras.listaEstoque ? extras.listaEstoque() : []).find((i) => chaveProduto(i.nome) === chaveProduto(item)); return e ? e.nome : item; };
      return {
        configuradas: Object.entries(X.estoque || {}).filter(([, e]) => e && e.recorrencia).map(([item, e]) => ({ item, nome: nomeDe(item), ...e.recorrencia })),
        sugestoes: R.sugestoes(X, Date.now()), fonte: 'recorrencias.js', atualizadoEm: lidoEm(),
      };
    } catch (e) { return { falhou: true, motivo: String(e.message).slice(0, 120) }; }
  };
  const lotesDaCasaDados = () => {
    try {
      const L = require('./lotes');
      const X = estado.extras || {};
      return {
        itens: (extras && extras.listaEstoque ? extras.listaEstoque() : []).map((i) => {
          const chave = Object.keys(X.estoque || {}).find((k) => chaveProduto(k) === chaveProduto(i.nome));
          const s = chave ? L.saldos(X, chave) : null;
          return { nome: i.nome, chave, qtd: i.qtd ?? null, validade: i.validade ?? null, lotes: s ? s.lotes : [], fisico: s ? s.fisico : null, vencido: s ? s.vencido : null, apto: s ? s.apto : null };
        }),
        fonte: 'lotes.js + estoque', atualizadoEm: lidoEm(),
      };
    } catch (e) { return { falhou: true, motivo: String(e.message).slice(0, 120) }; }
  };
  function dados(opcoes = {}) {
    const estoque = extras ? extras.listaEstoque() : [];
    const estoqueInfo = extras && extras.infoEstoque ? extras.infoEstoque(estoque) : {};
    // UX56: a contagem da Casa é calculada aqui, uma vez; o painel só lê (contagem-casa.js). Cada item da lista de preços leva o seu balde.
    const CC = require('./contagem-casa');
    const ofertasLocais = ofertasParaCasa(estado, estoque);
    const appsLojas = appsCasa()?.painel() || null;
    const precosLista = (precosDaLista ? precosDaLista() : []).map((i) => ({ ...i, balde: CC.baldeDePreco(i) }));
    const contagens = CC.contagemCasa({ estoque, precosDaLista: precosLista, ofertas: ofertasLocais, ciclo: appsLojas ? appsLojas.ultima : null, agora: Date.now() });
    return {
      contagens, estoqueInfo,
      categorias: CATEGORIAS, aExplicar: aExplicar(),
      entregas: require('./compras-entregas').unificar({ pedidos: estado.compras?.pedidos || [], encomendas: estado.extras?.encomendas || [], appPedidos: require('./compras-entregas').appPedidosDe(estado), agora: Date.now() }),
      previsao: require('./consumo-previsao').prever(extras ? extras.listaEstoque() : [], { agora: Date.now(), aCaminhoPorNome: new Map(aCaminho().map((i) => [chaveProduto(i.nome), i])) }),
      equipamentos: equipamentos ? equipamentos.listar() : [], vencimentosCasa: equipamentos ? equipamentos.vencimentos() : null,
      energia: contas && contas.historicoEnergia ? contas.historicoEnergia() : [],
      utilidades: require('./utilidades').painel(estado.utilidades || null, { agora: Date.now() }),
      tarefasCasa: require('./tarefas-casa').listarDe(estado, { agora: Date.now() }),
      orcamento: orcamentoDoMes(), recorrencia: recorrenciaDaCasaDados(), lotes: lotesDaCasaDados(),
      monitoramento: (estado.casaMonitoramentos && estado.casaMonitoramentos.itens) || [],
      filaCasa: (estado.automacaoCasa?.eventos || []).filter((e) => !e.entregue).length,
      eventosCasa: (estado.automacaoCasa?.eventos || []).filter((e) => !e.entregue).slice(-20).reverse(),
      lidoEm: lidoEm(),
      economia: require('./compras-economia').resumoDaCasa(estado, Date.now()),
      contas: contas ? contas.doPainel(undefined, { trs: opcoes.trs }) : null, contasCasa: busca ? busca.painel() : null, livre: contas && contas.livre ? contas.livre() : null, projecao: contas && contas.projecao ? contas.projecao() : null,
      problemasApps: appsCasa()?.problemas() || [],
      linksCompra: links.listar(),
      sugestoesNomes: [...new Set([...estoque.map((i) => i.nome), ...(estado.mercadoProd?.itens || []).map((i) => i.nome)])].flatMap((nome) => {
        const sugestao = require('./casa-produtos').sugerirNome(nome);
        return sugestao && !estado.nomesRecusados?.includes(nome) ? [{ nome, sugestao }] : [];
      }),
      estoque, ofertasLocais, appsLojas: appsLojas ? { ...appsLojas, ciclo: contagens.ciclo } : null,
      precos: [...(mercado ? mercado.listaPainel().map((p) => {
        const externo = p.origemLeitura === 'historico_externo' || p.resultado?.origemLeitura === 'historico_externo' || p.legado === true;
        return { ...p, ...(externo ? { origemLeitura: 'historico_externo', legado: true } : {}),
          pareceMesmo: estoque.find((e) => chaveProduto(e.nome) !== chaveProduto(p.nome) && require('./casa-produtos').pareceMesmo(p.nome, e.nome))?.nome || null };
      }) : []), ...(extras ? extras.vigiasPainel() : [])],
      precosDaLista: precosLista,
      // T-0232/R3: continuidade da conversa do balcão — só metadados, nunca conteúdo.
      conversaBalcao: (() => { const cb = conversaBalcao(); return cb && cb.metadados ? cb.metadados() : null; })(),
      // T-0232/R8: controle do assistente — estado dos avisos (sem conteúdo de conversa).
      avisosBalcao: (() => { const av = avisosDoBalc(); return av && av.tipos ? { ligado: av.ligado ? av.ligado() !== false : true, tipos: av.tipos().map((t) => ({ chave: t.chave, ligado: t.ligado })) } : null; })(),
      // T-0245/R14: central do assistente — estado real, IA, memória e acompanhamentos (metadados).
      assistente: (() => {
        const av = avisosDoBalc(), cb = conversaBalcao(), pr = assistenteDoBalc() || {};
        return {
          whatsapp: av ? av.ligado() !== false : false,
          tipos: av && av.tipos ? av.tipos().map((t) => ({ chave: t.chave, ligado: t.ligado })) : [],
          conversa: cb && cb.metadados ? cb.metadados() : null,
          acompanhamentos: pr.proatividade ? pr.proatividade.listar() : [],
          // R32: as consultas do balcão e a saúde das fontes, da mesma persistência que o WhatsApp usa
          consultas: (estado.assistenteConsultas || []).slice(-15).reverse(),
          saudeFontes: estado.assistenteSaudeFontes || {},
          // R35: pedidos do WhatsApp por ID, com estado explícito, entrega e tempos (sem conteúdo)
          pedidos: (() => { try { const PD = require('./pedidos-diretos'); return ((estado.pedidosDiretos || {}).itens || []).slice(-15).reverse().map((i) => PD.diagnostico(i)); } catch { return []; } })(),
          // R35: qual versão está no ar (escrita pela instalação da fila de publicação)
          versao: (() => { try { const v = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, 'VERSAO.json'), 'utf8')); return { commit: String(v.commit || '').slice(0, 10), quem: v.quem || null, em: v.em || null }; } catch { return null; } })(),
          ia: pr.consumo ? pr.consumo() : null,
          config: estado.assistenteCfg || {}, horariosApps: appsCasa()?.horarios() || null,
        };
      })(),
    };
  }

  /** Só o que pede alguma coisa dele. d = dados() + { melhorias, estacao, claude }. */
  function hoje(d) {
    const o = [], h = diaISO();
    if (d.estacao && d.estacao.ok === false) o.push({ icone: '🔴', titulo: 'WhatsApp fora do ar', texto: 'O robô não está conseguindo falar com o WhatsApp.', acoes: [{ rotulo: 'Ver situação', aba: 'robo' }] });
    else if (d.estacao && d.estacao.ok && !d.estacao.pronto) o.push({ icone: '🟠', titulo: 'WhatsApp desconectado', texto: 'Se não voltar em alguns minutos, pode precisar ler o QR code de novo.', acoes: [{ rotulo: 'Ver situação', aba: 'robo' }] });
    if (mostrarGastosParecidos()) {
      const { despesasParecidas } = require('./sugestoes-financeiras');
      o.push(...despesasParecidas(estado.extras?.gastos || []));
    }
    if (mostrarAlertasProativos()) {
      try { o.push(...require('./alertas-proativos').gerar({ gastos: estado.extras?.gastos || [], pedidos: estado.compras?.pedidos || [], historicoPrecos: estado.compras?.historicoPrecos || [], sincronizacoes: estado.compras?.sincronizacoesExternas || {}, hoje: h })); }
      catch { /* sugestão é opcional: nunca derruba a tela Hoje */ }
    }
    for (const p of problemas()) o.push({ icone: '🟠', titulo: p.titulo, texto: p.texto, acoes: [] });
    // Apps das lojas pedindo login: quem digita a senha é o dono, no celular — aqui é só o aviso.
    for (const [loja, s] of Object.entries(estado.compras?.sessoes || {})) {
      if (!s || !['sessao_expirada', 'verificacao_humana_necessaria', 'aguardando_autenticacao', 'acesso_restrito'].includes(s.estado)) continue;
      const nome = ({ shopee: 'Shopee', mercadoLivre: 'Mercado Livre', amazon: 'Amazon' })[loja] || loja;
      o.push({ icone: '🟠', titulo: nome + ' pediu login', texto: 'Abra o app da loja no celular e entre na conta para as leituras voltarem (preços, pedidos e entregas). A ponte nunca digita sua senha.', acoes: [{ rotulo: 'Ver compras', aba: 'casa', destino: 'casa/compras' }] });
    }
    if (d.livre && d.livre.livre < 0) o.push({ icone: '🔴', titulo: `Faltam ${brl(-d.livre.livre)} para cobrir tudo`, texto: 'O que está em conta e guardado hoje não paga todas as contas em aberto e as próximas faturas. Não contei o que ainda vai entrar.', acoes: [{ rotulo: 'Ver', aba: 'dinheiro' }] });
    for (const q of d.duvidas || []) o.push({ icone: '❓', titulo: `O dinheiro com ${q.nome} é da casa?`, texto: `Nos últimos meses você recebeu ${brl(q.entrou)} e mandou ${brl(q.saiu)}. Se for da casa, conto só a diferença.`, acoes: [{ rotulo: 'Sim, é da casa', corpo: { acao: 'contaNossa', nome: q.nome, sim: true } }, { rotulo: 'Não', corpo: { acao: 'contaNossa', nome: q.nome, sim: false } }] });
    const quandoPrazo = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    for (const m of [...(d.conversas || [])].filter((x) => x.situacao === 'decisao').sort((a, b) => a.ate - b.ate)) {
      o.push({ icone: '🔴', titulo: `Atendimento com ${m.apelido} esperando sua decisão`, texto: `${m.ate ? 'Prazo ' + quandoPrazo(m.ate) + '. ' : ''}${String(m.pergunta || '').replace(/\s+/g, ' ').slice(0, 160)}`.trim(), acoes: [{ rotulo: 'Decidir', aba: 'hoje', destino: 'hoje/conversas/' + m.id }] });
    }
    if (d.bateria && !d.bateria.naTomada) o.push({ icone: '🔴', titulo: `O celular está fora da tomada (${d.bateria.nivel}%)`, texto: 'Coloque na tomada para a ponte não parar.', acoes: [] });
    const casa = d.contasCasa || (busca ? busca.painel() : { faltando: [], recebidas: [] });
    for (const f of casa.faltando) {
      const quando = `Vence perto do dia ${f.vence.slice(8)}.`;
      if (f.situacao === 'falhou_envio') {
        o.push({ icone: '🟠', titulo: `Não consegui pedir a conta de ${f.conta}`, texto: `${f.detalhe || 'O pedido não saiu.'} A conta continua em aberto.`, acoes: [{ rotulo: 'Tentar de novo', corpo: { acao: 'pedirConta', nome: f.conta } }, { rotulo: 'Este mês não', corpo: { acao: 'naoPedirConta', nome: f.conta } }] });
        continue;
      }
      if (f.situacao === 'sem_fatura') {
        o.push({ icone: '⏳', titulo: `A conta de ${f.conta} não chegou`, texto: `${f.detalhe || 'A empresa informou que não há conta em aberto.'} Confira em Contas se o valor ainda vale.`, acoes: [{ rotulo: 'Ver contas', aba: 'dinheiro' }, { rotulo: 'Este mês não', corpo: { acao: 'naoPedirConta', nome: f.conta } }] });
        continue;
      }
      if (f.situacao === 'pedido_enviado') {
        o.push({ icone: '📨', titulo: `Conta de ${f.conta}: pedido enviado`, texto: `Pedi ${f.canal === 'chat' ? 'no chat' : 'para o WhatsApp'} da ${f.empresa}${f.pedidoEm ? ' ' + quandoPedido(f.pedidoEm) : ''}. ${quando} Aviso quando chegar${f.rotina ? '; se não vier, tento de novo amanhã' : ''}.`, acoes: [{ rotulo: 'Ver contas', aba: 'dinheiro' }] });
        continue;
      }
      o.push({ icone: '🧾', titulo: `A conta de ${f.conta} não chegou`, texto: f.semContato ? `${quando} Ainda não sei o WhatsApp da ${f.empresa}. Compartilhe o contato no grupo Meu e escreva *contato da ${f.conta} <nome>*.` : `${quando} Posso pedir ${f.canal === 'chat' ? 'no chat' : 'no WhatsApp'} da ${f.empresa}.`,
        acoes: [...(f.semContato ? [{ rotulo: 'Como pedir', corpo: { acao: 'pedirConta', nome: f.conta } }] : [{ rotulo: 'Pedir agora', corpo: { acao: 'pedirConta', nome: f.conta } }]), { rotulo: 'Este mês não', corpo: { acao: 'naoPedirConta', nome: f.conta } }] });
    }
    for (const f of casa.recebidas) {
      const comp = f.competencia !== diaISO().slice(0, 7) ? ` (competência ${f.competencia.slice(5, 7)}/${f.competencia.slice(0, 4)})` : '';
      o.push({ icone: '🧾', titulo: `Chegou a conta de ${f.conta}`, texto: `${brl(f.valor)}, vence ${f.venc.slice(8)}/${f.venc.slice(5, 7)}${comp}. A fatura chegou, mas ainda não está em Contas e não foi paga.`, acoes: [{ rotulo: 'Ver contas', aba: 'dinheiro' }] });
    }
    const c = d.contas;
    if (c) {
      const limite = diaISO(new Date(Date.now() + 3 * 86400000));
      if (c.atrasadas?.length) o.push({ icone: '🧾', titulo: `${c.atrasadas.length} ${c.atrasadas.length === 1 ? 'conta antiga sem marcação' : 'contas antigas sem marcação'}`, texto: 'De meses anteriores. Confira o mês e marque o que já foi pago.', acoes: [{ rotulo: 'Conferir', aba: 'dinheiro', destino: 'dinheiro/contas' }] });
      const vencendo = c.aPagar.filter((x) => x.data <= limite), atrasadas = vencendo.filter((x) => x.data < h).length;
      if (vencendo.length > 3) { // muitas: uma linha só, para o resto do dia não sumir
        o.push({ icone: atrasadas ? '🔴' : '💸', titulo: `${vencendo.length} contas para pagar: ${brl(vencendo.reduce((s, x) => s + x.valor, 0))}`, texto: atrasadas ? `${atrasadas} já ${atrasadas === 1 ? 'venceu' : 'venceram'}. Marque as que você já pagou.` : 'Vencem nos próximos 3 dias.', acoes: [{ rotulo: 'Ver contas', aba: 'dinheiro' }] });
      } else for (const l of vencendo) {
        const quando = l.data < h ? 'Atrasada, venceu dia ' + l.data.slice(8) : l.data === h ? 'Vence hoje' : 'Vence dia ' + l.data.slice(8);
        o.push({ icone: l.data < h ? '🔴' : '💸', titulo: `${l.nome}: ${brl(l.valor)}`, texto: quando, acoes: [{ rotulo: 'Já paguei', corpo: { acao: 'pagar', id: l.n } }] });
      }
      for (const k of (c.cartoes ? c.cartoes.lista : []).filter((x) => x.fechada && x.fechada.falta && x.fechada.vence <= diaISO(new Date(Date.now() + 5 * 86400000)))) {
        o.push({ icone: k.fechada.vence < h ? '🔴' : '💳', titulo: `Fatura ${k.nome}: ${brl(k.fechada.falta)}`, texto: `${k.fechada.vence < h ? 'Venceu' : 'Vence'} dia ${k.fechada.vence.slice(8)}. Quando o banco mostrar o pagamento, sai daqui sozinha.`, acoes: [] });
      }
      for (const l of c.aReceber.filter((x) => x.data <= h)) o.push({ icone: '💰', titulo: `${l.nome}: ${brl(l.valor)}`, texto: `Previsto para o dia ${l.data.slice(8)}. Já caiu?`, acoes: [{ rotulo: 'Sim, recebi', corpo: { acao: 'pagar', id: l.n } }] });
      if (c.podeCopiar) o.push({ icone: '📒', titulo: 'Este mês está sem contas', texto: `No mês passado foram ${c.podeCopiar}. Quer repetir todas?`, acoes: [{ rotulo: 'Repetir as contas', corpo: { acao: 'copiarMes' } }] });
    }
    if (d.aExplicar.length) o.push({ icone: '❓', titulo: d.aExplicar.length === 1 ? 'Falta dizer o que foi 1 gasto' : `Falta dizer o que foram ${d.aExplicar.length} gastos`, texto: 'É só tocar na categoria.', acoes: [{ rotulo: 'Responder', aba: 'dinheiro' }] });
    const faltando = d.estoque.filter(require('./contagem-casa').emFalta);
    // f04/UX55: item em falta sem pacote ou sem contagem não gera um aviso por item: vira UM aviso só, e a ação de definir fica no cartão do item.
    const aDefinir = (e) => { const i = (d.estoqueInfo || {})[e.nome]; return i ? i.definirPacoteQtd === true : !Number.isFinite(e.qtd); };
    const semDados = faltando.filter(aDefinir);
    if (faltando.length > 2) o.push({ icone: '🧺', titulo: `${faltando.length} itens para repor`, texto: faltando.slice(0, 4).map((e) => maiuscula(e.nome)).join(', ') + (faltando.length > 4 ? ' e mais ' + (faltando.length - 4) : '') + (semDados.length ? ` · ${semDados.length} sem pacote ou quantidade definidos` : ''), acoes: [{ rotulo: 'Ver a lista', aba: 'casa', destino: 'casa/lista' }] });
    // 2 itens sem pacote ou quantidade viram um aviso só (a ação fica no cartão de cada item); 1 item continua com o aviso dele.
    else if (semDados.length >= 2) o.push({ icone: '🧺', titulo: `${semDados.length} itens para repor sem pacote ou quantidade`, texto: semDados.map((e) => maiuscula(e.nome)).join(', ') + ': sem pacote ou quantidade definidos. Defina no cartão de cada item.',
      acoes: [{ rotulo: 'Ver a lista', aba: 'casa', destino: 'casa/lista' }] });
    if (faltando.length <= 2) for (const e of faltando.filter((x) => semDados.length < 2 || !aDefinir(x))) {
      o.push({ icone: '🧺', titulo: `${maiuscula(e.nome)}: ${e.estado}`, texto: '', acoes: [{ rotulo: 'Já comprei', corpo: { acao: 'estoque', nome: e.nome, estado: 'tem' } }, { rotulo: 'Procurar preço', corpo: { acao: 'procurarNome', nome: e.nome }, depois: 'casa/precos' }] });
    }
    const acabam = (d.previsao || []).filter((p) => p.estado === 'tem' && p.duracaoDias <= 7);
    if (acabam.length) {
      const melhor = acabam[0];
      const dias = Math.round(melhor.duracaoDias);
      const precoBom = ((d.precosDaLista || []).find((x) => chaveProduto(x.nome) === chaveProduto(melhor.nome)) || {}).tom === 'bom';
      o.push({ icone: '⏳', titulo: acabam.length === 1 ? maiuscula(melhor.nome) + ' deve acabar em ' + dias + (dias === 1 ? ' dia' : ' dias') : acabam.length + ' produtos devem acabar em até 7 dias',
        texto: acabam.slice(0, 4).map((p) => maiuscula(p.nome) + ' (~' + Math.round(p.duracaoDias) + ' dias' + (p.aCaminho ? ', ' + p.aCaminho + ' a caminho' : '') + ')').join(', ') + (precoBom ? '. O preço de ' + melhor.nome + ' está bom para comprar agora.' : '.'),
        acoes: [{ rotulo: 'Ver a lista', aba: 'casa', destino: 'casa/lista' }, { rotulo: 'Procurar preço', corpo: { acao: 'procurarNome', nome: melhor.nome }, depois: 'casa/precos' }] });
    }
    for (const p of d.problemasApps || []) o.push({ icone: '🟠', titulo: 'Leitura do app ' + p.app, texto: p.motivo,
      acoes: [{ rotulo: 'Ver apps', aba: 'casa', destino: 'casa/ofertas' }] });
    const venc = d.vencimentosCasa;
    if (venc && (venc.garantiasVencendo.length || venc.garantiasVencidas.length)) {
      const g = (venc.garantiasVencendo[0] || venc.garantiasVencidas[0]);
      const dias = venc.garantiasVencendo.length ? venc.garantiasVencendo[0].dias : null;
      o.push({ icone: '🛡️', titulo: venc.garantiasVencendo.length === 1 ? 'Garantia de ' + g.nome + ' vence em ' + dias + (dias === 1 ? ' dia' : ' dias') : (venc.garantiasVencendo.length || venc.garantiasVencidas.length) + ' garantias pedem atenção',
        texto: [...venc.garantiasVencendo, ...venc.garantiasVencidas].slice(0, 4).map((x) => x.nome + ' (até ' + x.garantiaAte.split('-').reverse().join('/') + ')').join(', ') + '.',
        acoes: [{ rotulo: 'Ver equipamentos', aba: 'casa', destino: 'casa/estoque' }] });
    }
    if (venc && (venc.preventivasVencidas.length || venc.preventivasProximas.length)) {
      const m = venc.preventivasVencidas[0] || venc.preventivasProximas[0];
      o.push({ icone: '🛠️', titulo: (venc.preventivasVencidas.length ? m.nome + ': ' + m.tipo + ' vencida' : m.nome + ': ' + m.tipo + ' em ' + m.proximaEm.split('-').reverse().join('/')),
        texto: [...venc.preventivasVencidas, ...venc.preventivasProximas].slice(0, 4).map((x) => x.nome + ' — ' + x.tipo + ' (' + x.proximaEm.split('-').reverse().join('/') + ')').join(', ') + '.',
        acoes: [{ rotulo: 'Registrar manutenção', corpo: { acao: 'manutencaoRegistrar', id: m.id }, depois: 'casa/estoque' }] });
    }
    const validades = (d.estoque || []).filter((e) => e.validade).map((e) => ({ nome: e.nome, validade: e.validade, dias: Math.round((Date.parse(e.validade + 'T23:59:59') - Date.now()) / 86400000) })).filter((e) => e.dias <= 7).sort((a, b) => a.dias - b.dias);
    if (validades.length) {
      const v0 = validades[0];
      o.push({ icone: '⏳', titulo: v0.dias < 0 ? maiuscula(v0.nome) + ' venceu em ' + v0.validade.split('-').reverse().join('/') : maiuscula(v0.nome) + ' vence em ' + v0.dias + (v0.dias === 1 ? ' dia' : ' dias'),
        texto: validades.slice(0, 4).map((v) => maiuscula(v.nome) + ' (' + v.validade.split('-').reverse().join('/') + ')').join(', ') + '.',
        acoes: [{ rotulo: 'Ver a lista', aba: 'casa', destino: 'casa/estoque' }] });
    }
    for (const p of d.precos.filter((x) => ['barato', 'alvo'].includes(x.tipo) && (x.origem === 'link' || Date.now() - x.resultado?.conferido < 86400000))) {
      o.push({ icone: '🏷️', titulo: `${p.tipo === 'alvo' ? 'Atingiu o preço-alvo' : 'Mais barato'}: ${p.nome}`, texto: p.texto, acoes: [p.link ? { rotulo: 'Abrir oferta', link: p.link } : { rotulo: 'Ver preços', aba: 'casa/precos' }] });
    }
    const { rotuloEntrega } = require('./compras-entregas');
    const unificadas = require('./compras-entregas').unificar({ pedidos: estado.compras?.pedidos || [], encomendas: estado.extras?.encomendas || [], appPedidos: require('./compras-entregas').appPedidosDe(estado), agora: Date.now() });
    for (const e of unificadas.entregas) {
      if (e.etapa === 'entregue' && !e.confirmado && e.leituraAtual) {
        o.push({ icone: '📦', titulo: 'A loja informou a entrega · ' + rotuloEntrega(e),
          texto: 'Confira o recebimento antes de atualizar o estoque.',
          acoes: [{ rotulo: 'Abrir pedido', aba: 'casa', destino: 'casa/carrinho/' + e.pedido }] });
        continue;
      }
      if (e.pagamento === 'recusado' && e.leituraAtual) {
        o.push({ icone: '🟠', titulo: 'Pagamento recusado · ' + rotuloEntrega(e),
          texto: 'A loja informou problema no pagamento. Confira o pedido.',
          acoes: [{ rotulo: 'Abrir pedido', aba: 'casa', destino: 'casa/carrinho/' + e.pedido }] });
        continue;
      }
      if (['entregue', 'cancelado', 'reembolsado'].includes(e.etapa) || !e.atrasoDias) continue;
      o.push({ icone: '📦', titulo: 'Entrega atrasada · ' + rotuloEntrega(e) + ' (' + e.atrasoDias + (e.atrasoDias === 1 ? ' dia' : ' dias') + ' de atraso)',
        texto: (e.prazo ? 'A previsão de entrega informada pela loja era ' + require('./compras-entregas').dataCurta(Date.parse(e.prazo + 'T12:00:00-03:00')) : 'A loja não informou a previsão de entrega') + '. Confira o pedido na loja.',
        acoes: [{ rotulo: 'Abrir pedido', aba: 'casa', destino: 'casa/carrinho/' + e.pedido }] });
    }
    const falhas = d.precos.filter((x) => x.tipo === 'falhou');
    if (falhas.length) o.push({ icone: '🟠', titulo: 'A busca de preços falhou', texto: falhas[0].texto, acoes: [{ rotulo: 'Procurar agora', corpo: { acao: 'procurarTudo' }, depois: 'casa/precos' }] });
    const pedidos = (d.melhorias || []).filter((x) => !['aplicada', 'descartada'].includes(x.estado));
    const falharam = pedidos.filter((x) => x.estado === 'falhou'), aguardam = pedidos.filter((x) => x.esperaVoce && x.estado !== 'falhou');
    const esperando = [...aguardam, ...falharam];
    if (esperando.length) o.push({ icone: '🛠️', quantidade: esperando.length, titulo: [aguardam.length ? (aguardam.length === 1 ? '1 pedido aguardando sua decisão' : aguardam.length + ' pedidos aguardando sua decisão') : null, falharam.length ? (falharam.length === 1 ? '1 pedido falhou' : falharam.length + ' pedidos falharam') : null].filter(Boolean).join(' · '), texto: esperando.slice(0, 3).map((x) => x.titulo || String(x.texto).slice(0, 45)).join(' · '), acoes: [{ rotulo: 'Ver', aba: 'melhorias' }] });
    if ((d.melhorias || []).some((x) => x.faltaReiniciar)) o.push({ icone: '🔄', titulo: 'Tem melhoria pronta para valer', texto: 'Falta só reiniciar o robô.', acoes: [{ rotulo: 'Ver', aba: 'melhorias' }] });
    return o;
  }

  /**
   * Corrige nome, marca e tamanho do produto. A lista do estoque é a fonte única; quando existe
   * vigia de preço do mesmo produto, ela é renomeada no mesmo item (nunca duplicada) e a busca
   * antiga é descartada junto com as ofertas que ela tinha.
   */
  function editarProdutoDoCasa(c) {
    const nome = limparProduto(c.nome, 60), marca = limparProduto(c.marca, 40);
    const numero = String(c.qtd ?? '').trim();
    const qtd = /^\d+(?:[.,]\d{1,3})?$/.test(numero) ? Number(numero.replace(',', '.')) : NaN;
    const un = String(c.un || '').toLowerCase();
    if (!nome || ['__proto__', 'constructor', 'prototype'].includes(nome.toLowerCase()) || !(qtd > 0 && qtd <= 100000) || !['kg', 'g', 'l', 'ml', 'un'].includes(un) || (un === 'un' && !Number.isInteger(qtd)))
      return { ok: false, texto: 'Confira o nome, a marca e o tamanho do pacote.' };
    const vigias = mercado ? mercado.listaPainel().filter((p) => p.origem !== 'link') : [];
    const atual = c.id != null && Number.isFinite(Number(c.id)) ? vigias.find((p) => p.id === Number(c.id)) : null;
    if (c.id != null && !atual) return { ok: false, texto: 'Produto não encontrado. Atualize a página.' };
    const nomeAtual = limparProduto(c.nomeAtual || (atual ? atual.nome : ''), 60);
    if (!nomeAtual) return { ok: false, texto: 'Produto não encontrado. Atualize a página.' };
    const estoque = extras ? extras.listaEstoque() : [];
    const noEstoque = estoque.some((e) => chaveProduto(e.nome) === chaveProduto(nomeAtual));
    const vigia = atual || vigias.find((p) => chaveProduto(p.nome) === chaveProduto(nomeAtual)) || null;
    if (vigia && vigias.some((p) => p !== vigia && chaveProduto(p.nome) === chaveProduto(nome)))
      return { ok: false, texto: 'Já existe outro produto acompanhado com esse nome. Use um nome diferente.' };
    if (noEstoque && estoque.some((e) => chaveProduto(e.nome) !== chaveProduto(nomeAtual) && chaveProduto(e.nome) === chaveProduto(nome)))
      return { ok: false, texto: 'Já existe um produto com esse nome na lista. Use um nome diferente.' };
    const historicos = estado.precosEstoque?.itens || {};
    const chaveAntiga = require('./util').chaveProduto(nomeAtual), chaveNova = require('./util').chaveProduto(nome);
    if (chaveNova !== chaveAntiga && historicos[chaveNova]) return { ok: false, texto: 'Já existe um histórico com esse nome. Confira os dois produtos antes de juntar.' };
    let salvo = nome;
    if (vigia) {
      if (!mercado.editarProduto(vigia.id, { nome, marca, qtd: numero, un }))
        return { ok: false, texto: 'Confira o nome, a marca e o tamanho do pacote.' };
      const depois = mercado.listaPainel().find((p) => p.id === vigia.id);
      if (depois) salvo = depois.nome;
    }
    if (noEstoque) {
      const r = extras.editarEstoque(nomeAtual, { nome: salvo, marca, qtdPacote: numero, unPacote: un });
      if (!r) return { ok: false, texto: 'Não consegui salvar a lista. Confira o nome e o tamanho do pacote.' };
    }
    const registros = estado.precosEstoque?.itens;
    const chaveDe = require('./util').chaveProduto;
    const anterior = chaveDe(nomeAtual), posterior = chaveDe(salvo);
    const chaveRegistro = registros && (registros[anterior] ? anterior : Object.keys(registros).find((k) => registros[k] && chaveDe(registros[k].nome) === anterior));
    if (chaveRegistro) {
      const reg = registros[chaveRegistro];
      if (chaveRegistro !== posterior) { registros[posterior] = reg; delete registros[chaveRegistro]; }
      reg.nome = salvo;
      // Mudou a ficha: a cotação antiga deixa de valer, mas o histórico fica preservado.
      delete reg.atual; delete reg.erro; delete reg.semOferta; delete reg.motivoSemOferta; delete reg.motivoSemResultado;
      reg.proxima = 0; reg.revalidacaoPendente = true;
      salvarEstado();
    }
    return { ok: true, texto: vigia ? 'Produto salvo. A busca antiga foi descartada e o preço será procurado de novo.' : 'Produto salvo. A cotação antiga foi descartada; o histórico continua guardado.' };
  }

  /** Um toque no painel. Devolve { ok, texto }. Só aceita as ações desta lista. */
  function acao(c) {
    const id = Number(c.id), nome = String(c.nome || '').replace(/[\u0000-\u001f*_~`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const r = (texto) => ({ ok: !!texto, texto: texto || 'Não achei esse item. Atualize a página.' });
    const cat = CATEGORIAS.find(([k]) => k === c.cat);
    switch (c.acao) {
      case 'juntarProduto': {
        if (!extras || !mercado) return r('');
        const destino = extras.listaEstoque().find((i) => chaveProduto(i.nome) === chaveProduto(c.destino));
        const origem = mercado.listaPainel().find((i) => i.id === id);
        if (!destino || !origem || !require('./casa-produtos').pareceMesmo(origem.nome, destino.nome)) return r('');
        return editarProdutoDoCasa({ id, nomeAtual: origem.nome, nome: destino.nome,
          marca: origem.marca || '', qtd: origem.qtd || 1, un: origem.un || 'un' });
      }
      case 'nomeRecusar': {
        const proposta = require('./casa-produtos').sugerirNome(nome);
        if (!proposta) return r('');
        estado.nomesRecusados = [...new Set([...(estado.nomesRecusados || []), nome])];
        salvarEstado();
        return r('Vou manter esse nome.');
      }
      case 'nomeCorrigir': {
        const proposta = require('./casa-produtos').sugerirNome(nome);
        if (!proposta) return r('');
        const estoque = extras?.listaEstoque().find((i) => chaveProduto(i.nome) === chaveProduto(nome));
        const vigia = mercado?.listaPainel().find((i) => chaveProduto(i.nome) === chaveProduto(nome));
        return editarProdutoDoCasa({
          nomeAtual: nome, nome: proposta, id: vigia?.id,
          marca: vigia?.marca || estoque?.marca || '', qtd: vigia?.qtd || estoque?.qtdPacote || 1,
          un: vigia?.un || estoque?.unPacote || 'un',
        });
      }
      case 'lojaApelido': {
        const salvo = require('./casa-produtos').definirApelido(estado, c.loja, c.apelido);
        if (salvo) salvarEstado();
        return r(salvo ? 'Nome da loja atualizado em todas as compras.' : '');
      }
      case 'limparConversaBalcao': { const cb = conversaBalcao(); return cb && cb.limpar() !== false ? r('Continuidade da conversa do balcão limpa.') : r(''); }
      // T-0232/R8: controle do assistente pelo painel — as preferências usam os mesmos comandos
      // do WhatsApp (avisos.comando), então nada de comportamento duplicado.
      case 'avisosLigar': case 'avisosDesligar': {
        const av = avisosDoBalc();
        return av ? Promise.resolve(av.comando(c.acao === 'avisosLigar' ? 'avisos ligar' : 'avisos desligar')).then((t) => r(t || 'Feito.')) : r('');
      }
      case 'avisoSilencio': case 'avisoLimite': {
        const av = avisosDoBalc();
        const tipo = String(c.tipo || '').slice(0, 20), valor = String(c.valor || '').slice(0, 5);
        if (!av || !tipo || !valor) return r('');
        const cmd = c.acao === 'avisoSilencio' ? `aviso silencio ${tipo} ${valor}` : `aviso limite ${tipo} ${valor}`;
        return Promise.resolve(av.comando(cmd)).then((t) => r(t || 'Feito.'));
      }
      case 'acompanhamentoEncerrar': case 'acompanhamentoPausar': case 'acompanhamentoRetomar': {
        const pr = assistenteDoBalc();
        const prog = pr && pr.proatividade;
        if (!prog) return r('');
        const a = c.acao === 'acompanhamentoEncerrar' ? prog.encerrar(String(c.id || '')) : c.acao === 'acompanhamentoPausar' ? prog.pausar(String(c.id || '')) : prog.retomar(String(c.id || ''));
        return r(a ? `Acompanhamento "${String(a.assunto).slice(0, 40)}" ${c.acao === 'acompanhamentoEncerrar' ? 'encerrado' : c.acao === 'acompanhamentoPausar' ? 'pausado' : 'retomado'}.` : '');
      }
      // T-0247/R17: configurações reais do assistente (lidas pelo agente/orçamento em tempo real).
      case 'assistenteConfig': {
        const campos = new Set(['modeloEconomico', 'modeloAvancado', 'orcamentoIaPorCanal', 'tetoCustoDiaUsd', 'janelaProativa', 'maxProativosDia', 'memoriaTtlDias', 'memoriaTtlLongoDias']);
        const campo = String(c.campo || ''), valor = String(c.valor ?? '').slice(0, 30);
        if (!campos.has(campo) || !valor) return r('');
        estado.assistenteCfg = { ...(estado.assistenteCfg || {}), [campo]: /^\d+$/.test(valor) ? Number(valor) : valor };
        salvarEstado();
        return r(`Configuração ${campo} = ${valor}.`);
      }
      case 'pagar': return r(contas && contas.marcar(id, true));
      case 'naoPagar': return r(contas && contas.marcar(id, false));
      case 'quitarMes': { const k = contas ? contas.quitarMes(c.mes) : 0; return { ok: true, texto: k ? `Marquei ${k} conta(s) como paga(s).` : 'Não havia conta em aberto nesse mês.' }; }
      case 'novaConta': return contas ? contas.nova({ tipo: c.tipo, nome, valor: c.valor, dia: c.dia, repete: c.repete === true }) : r('');
      case 'apagarConta': return contas ? contas.apagarLancamento(id) : r('');
      case 'editarConta': return contas ? contas.editar(id, c) : r('');
      case 'recorrenciaConta': return contas ? contas.configurarRecorrencia(id, c.modo, c.numero, c.total) : r('');
      case 'pedirConta': {
        if (!busca) return r('');
        const pedir = busca.pedirPeloPainel ? busca.pedirPeloPainel(nome) : busca.comando('pedir conta: ' + nome);
        return Promise.resolve(pedir).then(r).catch(() => r('Não consegui pedir agora. Tente de novo em alguns minutos.'));
      }
      case 'naoPedirConta': return busca ? Promise.resolve(busca.comando('não pedir: ' + nome)).then(r) : r('');
      case 'contaNossa': return r(financas && financas.contaNossa && financas.contaNossa(nome, c.sim === true));
      case 'noCartao': return r(contas && contas.irNoCartao(nome, c.vai !== false));
      case 'copiarMes': { const k = contas ? contas.copiarMes() : 0; return { ok: true, texto: k ? `Repeti ${k} lançamento(s) do mês passado.` : 'Este mês já tem tudo do mês passado.' }; }
      case 'categoria': {
        const g = cat && gastosSemCategoria().find((x) => x.id === id); if (!g) return r('');
        const novo = extras.categoriaDe(cat[0]);
        for (const x of gastosSemCategoria().filter((y) => chaveLoja(y) === chaveLoja(g))) { x.cat = novo; x.confirmado = true; }
        if (g.estab && cat[0] !== 'outros') extras.aprenderLoja(g.estab, novo);
        salvarEstado(); return r(`${g.estab || 'Gasto'}: ${cat[1]}.`);
      }
      case 'explicar': return r(banco && (cat || c.cat === 'ignorar') && banco.comando(`explico ${id} ${cat ? cat[0] : 'ignorar'}`) ? (cat ? `Anotado em ${cat[1]}.` : 'Tirei da lista.') : '');

      case 'embalagemConfirmar': {
        // Um toque num tamanho oferecido: fica guardado para o mesmo item (a mesma resposta do WhatsApp).
        const ok = nome && require('./embalagem-item').responderEmbalagem(estado, nome, c.qtd, c.un);
        if (!ok) return { ok: false, texto: 'Não entendi o tamanho do pacote. Escolha uma das opções.' };
        salvarEstado();
        return { ok: true, texto: `${maiuscula(nome)}: pacote anotado.` };
      }
      case 'estoque': return r(extras && extras.marcarEstoque(nome, c.estado) && `${maiuscula(nome)}: ${c.estado}.`);
      case 'estoqueNovo': {
        if (!extras || !nome) return { ok: false, texto: 'Escreva o nome do item.' };
        const chave = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
        if (extras.listaEstoque().some((e) => chave(e.nome) === chave(nome))) return { ok: false, texto: 'Esse item já está no estoque. Busque pelo nome para alterar a situação.' };
        const temExtras = ['marca', 'qtd', 'un', 'disponivel', 'minimo'].some((k) => c[k] !== undefined);
        if (!extras.marcarEstoque(nome, c.estado || 'tem', { criar: true })) return { ok: false, texto: 'Não consegui cadastrar. Confira o nome, a situação e o limite de 80 itens.' };
        if (temExtras) {
          const opcoes = { nome, marca: c.marca || '', qtdPacote: c.qtd !== undefined ? c.qtd : null, unPacote: c.un || '',
            ...('disponivel' in c ? { disponivel: c.disponivel } : {}), ...('minimo' in c ? { minimo: c.minimo } : {}) };
          if (c.qtd !== undefined && String(c.qtd).trim() === '') { opcoes.qtdPacote = null; opcoes.unPacote = ''; }
          if (!extras.editarEstoque(nome, opcoes)) {
            extras.tirarEstoque(nome);
            return { ok: false, texto: 'Confira a marca, o tamanho do pacote, a quantidade disponível e o mínimo (números inteiros de 0 a 999; unidade inteira).' };
          }
        }
        if (c.buscar !== true) return r(`${maiuscula(nome)} entrou no estoque.`);
        // Na aba Preços o produto nasce no estoque e já entra na fila de busca uma única vez.
        const buscando = mercado ? mercado.acompanhar(nome, { alvo: c.alvo }) : null;
        return r(buscando ? `${maiuscula(nome)} entrou no estoque. Buscando preço de ${nome} online.`
          : `${maiuscula(nome)} entrou no estoque, mas não consegui agendar a busca. Confira o preço-alvo ou libere uma vaga entre os 20 produtos acompanhados.`);
      }
      case 'estoqueQtd': {
        if (!extras) return r('');
        if ('disponivel' in c || 'minimo' in c) {
          return extras.opcoesEstoque(nome, { disponivel: c.disponivel !== undefined ? c.disponivel : c.qtd, minimo: c.minimo })
            ? r(`Quantidade de ${nome} atualizada.`) : { ok: false, texto: 'Informe uma quantidade inteira de 0 a 999 (vazio = não informada) e um mínimo inteiro.' };
        }
        return extras.quantidadeEstoque(nome, c.qtd)
          ? r(`Quantidade de ${nome} atualizada.`) : { ok: false, texto: 'Informe uma quantidade inteira de 0 a 999 para um item do estoque.' };
      }
      case 'estoqueTirar': {
        if (!extras || !extras.tirarEstoque(nome)) return r('');
        const parou = mercado ? mercado.pararPorNome(nome) : 0;
        return r(`${maiuscula(nome)} saiu da lista.${parou ? ' Também parei de vigiar o preço.' : ''}`);
      }
      case 'linkMarcar': {
        const x = links.marcar(String(c.id || ''), String(c.situacao || ''));
        return x.ok ? { ok: true, texto: { comprei: 'Marcado como comprado. Estoque e gastos não mudam: o lançamento vem pela nota ou pelo banco.', descartado: 'Link descartado.', aberto: 'Link reaberto.' }[c.situacao] } : x;
      }
      case 'linkColar': return links.colar(String(c.link || '').slice(0, 600), String(c.produto || '').slice(0, 80));
      case 'appsAtualizar': {
        const apps = appsCasa();
        if (!apps) return r('');
        const x = apps.atualizar(String(c.alvo || ''));
        return { ok: x.ok, texto: x.mensagem };
      }
      case 'appsHorarios': {
        const apps = appsCasa();
        if (!apps) return r('');
        const x = apps.configurar(String(c.grupo || ''), c.horarios);
        return { ok: x.ok, texto: x.mensagem };
      }
      case 'procurar': {
        if (!mercado) return r('');
        if (mercado.procurarAgora([id])) return r('Busca agendada. O andamento aparece em Preços online.');
        return mercado.listaPainel().some((p) => p.id === id) ? r('Essa busca já está na fila.') : r('');
      }
      case 'procurarTudo': {
        // Fila única: com os apps ligados, atualizar preços é a mesma leitura de lojas, não a vigia legada.
        const apps = appsCasa();
        if (apps) {
          const x = apps.atualizar('lojas');
          return { ok: x.ok, texto: x.mensagem };
        }
        const n = mercado ? mercado.procurarAgora() : 0;
        return r(n ? `${n} ${n === 1 ? 'busca agendada' : 'buscas agendadas'}. Veja o andamento em Preços online.` : 'Nenhuma nova busca entrou na fila.');
      }
      case 'acompanharProduto': {
        if (!mercado || !nome) return { ok: false, texto: 'Escreva o nome do produto.' };
        const alvo = c.alvo ?? '';
        const qtd = c.qtd ? Number(String(c.qtd).replace(',', '.')) : null;
        const un = c.un || null;
        if (qtd != null && !(qtd > 0)) return { ok: false, texto: 'Confira o tamanho do pacote.' };
        if (c.destino && c.destino.startsWith('estoque')) {
          const estado = { 'estoque-tem': 'tem', 'estoque-acabou': 'acabou', 'estoque-acabando': 'acabando' }[c.destino] || 'acabou';
          const ja = extras && extras.listaEstoque().find((e) => chaveProduto(e.nome) === chaveProduto(nome));
          if (!ja) {
            const rr = acao({ acao: 'estoqueNovo', nome, estado, marca: c.marca || '', ...(c.qtd ? { qtd: c.qtd, un: c.un || 'un' } : {}), ...('disponivel' in c ? { disponivel: c.disponivel } : {}), ...('minimo' in c ? { minimo: c.minimo } : {}) });
            if (!rr.ok) return rr;
          }
        }
        const ok = mercado.acompanhar(nome, { alvo, marca: c.marca || '', qtd, un });
        if (!ok) return { ok: false, texto: 'Confira o preço-alvo (maior que zero) e o nome do produto.' };
        const criou = c.destino && c.destino.startsWith('estoque') ? ' Também criei na Lista e estoque.' : ' Não alterei a Lista e estoque.';
        return r(`Acompanhando o preço de ${nome}.${criou}`);
      }
      case 'procurarNome': {
        if (appsCasa() && nome) {
          appsCasa().procurar([nome]).catch(() => {});
          return r('Busca nos apps agendada. O preço aparece na lista quando a leitura terminar.');
        }
        if (!mercado || !nome) return { ok: false, texto: 'Escreva o nome do produto.' };
        const e = extras ? extras.listaEstoque().find((x) => chaveProduto(x.nome) === chaveProduto(nome)) : null;
        return mercado.acompanhar(nome, { alvo: c.alvo, marca: e && e.marca, qtd: e && e.qtdPacote, un: e && e.unPacote }) ? r(`Busca de ${nome} agendada.`) : { ok: false, texto: 'Confira o preço-alvo ou libere uma vaga entre os 20 produtos acompanhados.' };
      }
      case 'editarProduto': return editarProdutoDoCasa(c);
      case 'separarProduto': {
        // um toque do dono separa o produto que juntou dois itens; cada parte ganha a sua busca de preço
        const p = mercado ? mercado.listaPainel().find((x) => x.origem !== 'link' && x.id === id) : null;
        if (!p || !extras) return { ok: false, texto: 'Produto não encontrado. Atualize a página.' };
        const partes = dividirProduto(p.nome);
        if (partes.length < 2) return { ok: false, texto: 'Este nome não parece juntar mais de um produto.' };
        const antes = extras.listaEstoque().find((e) => chaveProduto(e.nome) === chaveProduto(p.nome));
        const feito = editarProdutoDoCasa({ id: p.id, nomeAtual: p.nome, nome: partes[0], marca: p.marca || '', qtd: String(p.qtd || 1), un: p.un || 'un' });
        if (!feito.ok) return feito;
        const faltaram = [];
        const tokensDe = (x) => require('./util').tokensProduto(x).sort().join(' ');
        for (const parte of partes.slice(1)) {
          // parte que já existe no estoque (mesmo nome ou as mesmas palavras) não vira item novo:
          // a separação adota o nome que o dono já usa
          const ja = extras.listaEstoque().find((e) => chaveProduto(e.nome) === chaveProduto(parte) || tokensDe(e.nome) === tokensDe(parte));
          const nome = ja ? ja.nome : parte;
          if (!ja) extras.marcarEstoque(nome, antes ? antes.estado : 'tem', { criar: true });
          if (!mercado.listaPainel().some((x) => chaveProduto(x.nome) === chaveProduto(nome) || tokensDe(x.nome) === tokensDe(nome)) && !mercado.acompanhar(nome)) faltaram.push(nome);
        }
        return { ok: true, texto: `Separei em ${partes.length} produtos: ${partes.join(', ')}.` + (faltaram.length ? ` Não consegui agendar a busca de ${faltaram.join(', ')} (limite de 20 produtos).` : ' O preço de cada um será procurado de novo.') };
      }
      case 'precoAlvo': return mercado && mercado.definirAlvo(id, c.alvo)
        ? r(c.alvo === '' ? 'Preço-alvo removido.' : 'Preço-alvo salvo.') : { ok: false, texto: 'Informe um preço-alvo maior que zero.' };
      case 'pararProduto': return r(mercado && mercado.parar(id) && 'Parei de acompanhar.');
      case 'pausarProduto': return r(mercado && mercado.pausarProduto(id) && 'Busca de preço pausada. O produto continua na lista.');
      case 'retomarProduto': return r(mercado && mercado.retomarProduto(id) && 'Busca de preço retomada.');
      case 'conferirVigia': return r(extras && extras.conferirVigia(id) && 'Conferindo o preço do anúncio.');
      case 'pararVigia': return r(extras && extras.tirarVigia(id) && 'Parei de acompanhar.');
      case 'estoqueValidade':
        if (c.lote) {
          const k = Object.keys(estado.extras?.estoque || {}).find((x) => chaveProduto(x) === chaveProduto(nome));
          const lote = k && estado.extras.estoque[k].lotes?.find((l) => l.id === c.lote);
          if (!lote || (c.validade !== '' && !require('./lotes').dataValida(c.validade))) return { ok: false, texto: 'Confira o lote e a validade.' };
          lote.validade = c.validade || null;
          salvarEstado(true);
          return r('Validade do lote de ' + nome + ' atualizada.');
        }
        return r(extras && extras.definirValidade(nome, c.validade) ? (c.validade ? 'Validade de ' + nome + ' registrada.' : 'Validade removida.') : '');
      case 'loteNovo': {
        const k = Object.keys(estado.extras?.estoque || {}).find((x) => chaveProduto(x) === chaveProduto(nome));
        const L = require('./lotes');
        const res = k ? L.adicionarLote(estado.extras, k, { qtd: Number(c.qtd), entrada: c.entrada || undefined, validade: c.validade || null, ...(c.origem && c.id != null ? { origem: String(c.origem), id: String(c.id) } : {}) }) : { ok: false };
        if (res.ok && res.repetido) return r('Esse lote de ' + nome + ' já estava registrado; não somei de novo.'); // f04/UX55: importação idempotente
        if (res.ok) salvarEstado(true);
        return r(res.ok ? 'Lote de ' + nome + ' registrado.' : '');
      }
      case 'loteBaixa': {
        const k = Object.keys(estado.extras?.estoque || {}).find((x) => chaveProduto(x) === chaveProduto(nome));
        const L = require('./lotes');
        const alvo = k && estado.extras.estoque[k].lotes?.find((l) => l.id === c.lote);
        if (!alvo || !(Number(c.qtd) > 0 && Number(c.qtd) <= alvo.qtd)) return { ok: false, texto: 'Confira o lote e a quantidade disponível antes da baixa.' };
        const res = k ? L.baixa(estado.extras, k, { loteId: c.lote || null, qtd: Number(c.qtd), motivo: c.motivo, em: Date.now() }) : { ok: false };
        if (res.ok) salvarEstado(true);
        return r(res.ok ? 'Baixa de ' + nome + ' registrada (' + res.motivo + ').' : '');
      }
      case 'orcamentoDefinir': {
        const O = require('./orcamento');
        if (c.mes && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(c.mes))) return { ok: false, texto: 'Confira o mês do orçamento.' };
        const mes = /^\d{4}-\d{2}$/.test(String(c.mes || '')) ? String(c.mes) : new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
        const res = O.definir(estado.extras || (estado.extras = {}), mes, String(c.categoria || ''), Number(c.valor));
        if (res.ok) salvarEstado(true);
        return r(res.ok ? 'Orçamento de ' + res.categoria + ' para ' + mes + ': ' + Number(c.valor).toFixed(2).replace('.', ',') + ' reais.' : '');
      }
      case 'orcamentoClassificar': {
        // Um toque em "É da casa" / "Não é" (ou casa:null para desfazer): vale para o estabelecimento todo.
        const O = require('./orcamento');
        if (!(c.casa === true || c.casa === false || c.casa === null)) return { ok: false, texto: 'Escolha "É da casa" ou "Não é".' };
        const gasto = Number.isFinite(id) ? (estado.extras?.gastos || []).find((x) => x && x.id === id) : null;
        const chave = O.chaveEstab(gasto ? (gasto.estab || gasto.desc) : String(c.chave || '').slice(0, 120));
        if (!chave) return { ok: false, texto: 'Não achei esse estabelecimento. Atualize a página.' };
        const res = O.classificarEstab(estado.extras || (estado.extras = {}), chave, c.casa);
        if (!res.ok) return { ok: false, texto: 'Não consegui guardar a resposta. Atualize a página.' };
        salvarEstado(true);
        return { ok: true, texto: c.casa === null ? 'Resposta desfeita: ' + chave + ' volta a classificar.' : (c.casa ? 'Anotado: ' + chave + ' é da casa.' : 'Anotado: ' + chave + ' não é da casa.') + ' Vale para os próximos lançamentos iguais.' };
      }
      case 'recorrenciaPausar': {
        const R = require('./recorrencias');
        const k = Object.keys(estado.extras?.estoque || {}).find((x) => chaveProduto(x) === chaveProduto(nome));
        const res = k ? R.pausar(estado.extras, k, c.ativo !== false) : { ok: false };
        if (res.ok) salvarEstado(true);
        return r(res.ok ? (c.ativo !== false ? 'Recorrência de ' + nome + ' retomada.' : 'Recorrência de ' + nome + ' pausada.') : '');
      }
      case 'recorrenciaConfigurar': {
        const k = Object.keys(estado.extras?.estoque || {}).find((x) => chaveProduto(x) === chaveProduto(nome));
        const R = require('./recorrencias');
        const res = k ? R.configurar(estado.extras, k, { qtd: c.qtd, aCadaDias: c.aCadaDias, proximaEm: c.proximaEm, minimo: c.minimo, diasAntecedencia: c.diasAntecedencia, loja: c.loja, ativo: c.ativo }) : { ok: false };
        if (res.ok) salvarEstado(true);
        return r(res.ok ? 'Recorrência de ' + nome + ' salva.' : '');
      }
      case 'estoqueRecorrente': return r(extras && extras.marcarRecorrente(nome, c.ligado !== false) ? (c.ligado !== false ? maiuscula(nome) + ' marcado como compra recorrente.' : maiuscula(nome) + ' saiu das compras recorrentes.') : '');
      case 'equipamentoNovo': return equipamentos ? equipamentos.adicionar(c) : r('');
      case 'equipamentoEditar': return equipamentos ? equipamentos.editar(id, c) : r('');
      case 'equipamentoRemover': return equipamentos ? equipamentos.remover(id) : r('');
      case 'manutencaoRegistrar': return equipamentos ? equipamentos.registrarManutencao(id, c) : r('');
      case 'preventivaConfigurar': return equipamentos ? equipamentos.configurarPreventiva(id, c) : r('');
      case 'preventivaRemover': return equipamentos ? equipamentos.removerPreventiva(id, c.tipo) : r('');
      default: return { ok: false, texto: 'ação desconhecida' };
    }
  }
  return { dados, hoje, acao };
}
module.exports = { criarPainelCasa, CATEGORIAS };
