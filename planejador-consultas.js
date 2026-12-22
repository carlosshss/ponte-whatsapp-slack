'use strict';
// R25b — Planejador genérico de consultas do balcão.
//
// Antes, cada caminho tinha a sua regex: uma decidia se era "analítico", outra se era "explicativo"
// (e "e amanhã?" caía no explicativo, que só reaproveitava o dado velho), e oito regex escolhiam as
// fontes. Agora há UM catálogo de ferramentas (fontes) com descrição, parâmetros e vocabulário, e um
// planejador que devolve um plano explícito:
//
//   { tipo: 'consultar' | 'explicar' | 'outro', fontes: [...], periodo, atualizar, herdado, via, motivo }
//
// - 'explicar'  → a resposta está no que já foi dito (por quê? detalha, a primeira…). Sem dado novo.
// - 'consultar' → precisa ler fontes (novas, de outro período ou atualizadas). Pergunta complementar
//                 herda as fontes do plano anterior e troca só o que mudou ("e amanhã?" muda o período;
//                 "e as contas?" troca a fonte; "atualiza" relê).
// - 'outro'     → não é consulta: segue para o interpretador de ações (JSON) de sempre.
//
// O plano por regras é rápido e determinístico; quando ele não tem confiança, a IA escolhe sobre o
// MESMO catálogo (JSON validado contra o catálogo: fonte inexistente é descartada). Se a IA falhar,
// fica o plano por regras. Nada aqui executa ação.

const H = require('./hora-sp');
// "e-mail" vira "email" antes de tirar a pontuação: senão "e-mails do Nubank" parecia complemento ("e …")
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\be-(mails?)\b/g, 'e$1').replace(/[^a-z0-9%/ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Catálogo de ferramentas de consulta. `termos`: radicais com peso (a soma decide); `periodo`: a
 * fonte filtra por período; `atualizavel`: dá para reler a origem na hora.
 */
const CATALOGO = {
  financas: { descricao: 'saldo em conta, reservas, quanto sobra depois dos compromissos do mês, faturas por estado, previsão do próximo mês', periodo: true, atualizavel: true,
    termos: { saldo: 3, sobra: 3, livre: 2, dinheiro: 3, 'financ*': 3, 'na conta': 3, 'em conta': 3, banco: 2, reserva: 2, investido: 2, guardado: 2, fatura: 2, cartao: 2, cartoes: 2, gastar: 2, orcamento: 2, previsao: 2, 'fim do mes': 2, 'proximo mes': 1, caixa: 1, vermelho: 3, 'negativ*': 2, 'cheque especial': 3, 'apertad*': 2, 'no azul': 3 } },
  gastos: { descricao: 'gastos lançados por categoria e período (mercado, farmácia, combustível…), comparação com o mês anterior', periodo: true,
    termos: { gasto: 3, gastei: 3, despesa: 2, categoria: 2, 'economi*': 3, economizar: 3, mercado: 1, farmacia: 1, combustivel: 1, gasolina: 1, ifood: 1, delivery: 1, 'quanto foi': 2 } },
  contas: { descricao: 'contas a pagar e a receber do mês (luz, água, internet, aluguel), vencimentos, pagas e em atraso', periodo: true,
    termos: { conta: 2, contas: 3, boleto: 3, vencimento: 3, 'vence*': 2, pagar: 2, paguei: 2, 'atrasad*': 2, luz: 2, agua: 2, internet: 2, aluguel: 2, receber: 1 } },
  agenda: { descricao: 'compromissos, consultas, prazos, aniversários e lembretes marcados', periodo: true,
    termos: { agenda: 3, compromisso: 3, consulta: 2, 'reuni*': 3, prazo: 2, aniversario: 3, marcado: 2, horario: 1, evento: 2, 'tenho algo': 3, ocupado: 2, livrehorario: 4 } },
  estoque: { descricao: 'o que acabou ou está acabando em casa (estoque e lista de compras)', periodo: false,
    termos: { estoque: 3, acabou: 3, acabando: 3, faltando: 3, falta: 1, 'lista de compras': 3, comprar: 1, casa: 1, racao: 2, despensa: 3 } },
  encomendas: { descricao: 'entregas e pedidos de lojas (Correios, Shopee, Mercado Livre, Amazon) e a situação de cada um', periodo: false, atualizavel: true,
    termos: { encomenda: 3, entrega: 3, rastreio: 3, rastrear: 3, correio: 3, pedido: 2, chegou: 1, chegar: 1, shopee: 2, 'mercado livre': 2, amazon: 2, pacote: 3 } },
  precos: { descricao: 'preços acompanhados dos produtos da casa e ofertas dos mercados locais', periodo: false, atualizavel: true,
    termos: { preco: 3, precos: 3, oferta: 3, 'promoc*': 3, barato: 2, baratear: 2, caro: 1, custa: 2, valor_produto: 1 } },
  emails: { descricao: 'e-mails recentes e importantes da caixa de entrada', periodo: true, atualizavel: true,
    termos: { email: 3, 'e mail': 3, emails: 3, caixa: 1, mensagem: 1, respondeu: 1, inbox: 3 } },
  cesta: { descricao: 'pedido encadeado de compras: o que falta em casa → quanto custa → qual mercado compensa → cabe no mês (sem comprar nada)', periodo: false,
    termos: { 'quanto custaria': 3, 'quanto vai custar': 3, 'quanto fica': 2, compensa: 3, 'qual mercado': 3, 'melhor mercado': 3, 'compara os mercados': 3, 'compara mercados': 3, cesta: 3, 'monta a lista': 3, 'montar a lista': 3, 'o que comprar primeiro': 3, 'comprar primeiro': 3 } },
  acompanhamentos: { descricao: 'o que o assistente está acompanhando para o dono e as novidades de cada um', periodo: false,
    termos: { acompanhamento: 3, acompanhando: 3, acompanhar: 1, monitorando: 3, 'de olho': 2, portabilidade: 2, protocolo: 2 } },
  cruzamentos: { descricao: 'conclusões que só aparecem cruzando fontes: oferta para o que está faltando, contas antes do salário maiores que o saldo, reposição que não cabe no mês, gasto acima do normal', periodo: false,
    termos: { 'vale a pena': 3, aproveitar: 3, 'da pra': 2, 'da para': 2, consigo: 2, cabe: 2, 'antes do salario': 3, aperto: 3, 'fim do mes': 1, oportunidade: 3, economizar: 1, economia: 1, 'fora do normal': 3, 'acima do normal': 3, subiu: 2 } },
  pendencias: { descricao: 'tudo o que exige atenção, já priorizado por consequência (emergência, hoje, semana)', periodo: true,
    termos: { pendencia: 3, urgente: 3, importante: 1, prioridade: 3, atencao: 2, resolver: 2, 'organiz*': 2, 'o que preciso': 3, 'o que devo': 3, semana: 1, hoje: 1, geral: 2, situacao: 1 } },
};
const FONTES = Object.keys(CATALOGO);

// Sinais de pedido (não de assunto): o que distingue "quanto gastei?" de "manda mensagem dizendo que gastei".
const PERGUNTA = /^(?:e |mas |entao |agora |ok |certo |tá |ta )?(?:quanto|quantos|quantas|qual|quais|quando|onde|como|o que|oque|que |tenho|tem |ha |existe|ja |devo|preciso|posso|vai |vou |estou|to |sobra|falta|chegou|venceu|vence|paguei|gastei)|\?$/;
const ANALISE = /\b(?:analisa|analise|analisar|resumo|resume|resumir|economia|economizar|onde (?:posso )?(?:cortar|economizar)|dicas?|mostra|lista|listar|compara|comparar|verifica|verificar|confere|conferir|ve |ver |veja|olha|checa|checar|situacao|panorama|balanco|relatorio|como estou|como esta|como tao|onde estou|organiza|monta|montar)\b/;
const ATUALIZAR = /(?:^| )(?:atualiz\w*|de novo|novamente|agora mesmo|recarreg\w*|releia|rele|le de novo|busca de novo|consulta de novo|confere de novo|mudou algo|alguma novidade|ainda esta|ainda ta|e agora)(?= |$)/;
// Ações: vão para o interpretador de sempre (escrever, enviar, comprar, marcar…). Pergunta sobre a
// ação ("já paguei a luz?") continua consulta.
const ACAO = /^(?:por favor |pf |pfv )?(?:me lembra|me lembre|me manda|me envia|manda|mande|envia|envie|enviar|mandar|fala|fale|diz|diga|responde|responda|escreve|escreva|salva|salve|guarda|guarde|anota|anote|registra|registre|lanca|lance|cria|crie|agende|marca|marque|lembra|lembre|lembrete|apaga|apague|remove|remova|tira|tire|exclui|compra|compre|adiciona|adicione|coloca|coloque|poe|ponha|pesquisa|pesquise|procura|procure|busca|busque|acompanha|acompanhe|monitora|me avisa|me avise|pausa|retoma|cancela|para de|paga|pague|transfere|faz um pix|abre|abra|liga|ligue|desliga|toca|cancele)\b/;
// Continuação que só pede explicação do que já foi dito (sem dado novo).
const EXPLICAR = /^(?:e |mas )?(?:por ?que|porque|pq|como assim|me explica|explica|explique|detalha|detalhe|o que (?:voce )?quis dizer|qual o motivo|isso (?:e|significa)|faz sentido|tem certeza|de onde (?:veio|saiu|tirou)|como (?:voce )?chegou|qual delas|qual deles|a primeira|o primeiro|a segunda|o segundo|a ultima|o ultimo|a outra|o outro|essa|esse|isso)\b/;
// Pergunta complementar curta: "e amanhã?", "e as contas?", "e no Nubank?", "e o resto?".
// R30: refino ("só de janeiro", "apenas o que está vencido", "agora só do Nubank") também é complemento.
const COMPLEMENTO = /^(?:(?:agora |e )?(?:so|somente|apenas)\b|(?:nao |na verdade |eu )?(?:eu )?quis dizer\b|na verdade\b|nao era\b|e|e quanto|e o|e a|e os|e as|e no|e na|e nos|e nas|e de|e do|e da|e pra|e para|e se|mas e|tambem|e sobre|e quanto a|compara com|e comparado)\b/;

/**
 * Pontua as fontes pelo vocabulário do catálogo (não é uma regex por caminho). Termo comum casa a
 * palavra inteira (com plural): "conta" não pega "contato", "casa" não pega "casamento". Termo com
 * `*` é radical ("financ*" pega financeiro, finanças).
 */
function pontuar(texto) {
  // "estou livre amanhã?" é agenda, não dinheiro livre
  const t = ' ' + norm(texto).replace(/\b(?:estou|to|fico|ficar|estarei|estaria|tou) livre\b/g, 'livrehorario') + ' ';
  const pontos = {};
  for (const [nome, f] of Object.entries(CATALOGO)) {
    let p = 0;
    for (const [termo, peso] of Object.entries(f.termos)) {
      const radical = termo.endsWith('*'), k = termo.replace(/[_*].*/, '');
      if (k.includes(' ') ? t.includes(' ' + k + ' ') || t.includes(' ' + k) : new RegExp(radical ? `\\b${k}` : `\\b${k}(?:s|es)?\\b`).test(t)) p += peso;
    }
    if (p) pontos[nome] = p;
  }
  return pontos;
}

// R27: palavras que, depois de "do/da/de", são período ou genéricas — não são remetente nem produto
const PARADA = /^(?:mes|semana|ano|dia|hoje|ontem|amanha|passad[oa]|ultim[oa]s?|proxim[oa]s?|este|esse|essa|esta|meu|minha|meus|minhas|seu|sua|banco|trabalho|eu|voce|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|semana|hoje)$/;
const FIM_FILTRO = '(?:\\s+(?:do|da|de|no|na|em|nesta|neste|nessa|nesse|desta|deste|essa|esse|este|esta|ultim[oa]s?|proxim[oa]s?)\\s+(?:mes|semana|ano|hoje|ontem|amanha|estoque|mercado|amazon|casa|fort|atacadao|assai)\\b|\\s+(?:hoje|ontem|amanha|agora)|$)';

/**
 * R27: filtros do pedido que precisam chegar à fonte (antes só o período chegava):
 * e-mails → remetente, destinatário, assunto e tipo (recebidos/enviados); preços → produto/variante.
 */
function filtrosDoTexto(pedido, fontes = []) {
  const t = norm(pedido).replace(/\?+$/, '');
  const f = {};
  if (fontes.includes('emails')) {
    if (/\b(?:enviei|mandei|enviados?|que eu (?:enviei|mandei)|saida)\b/.test(t)) f.tipo = 'enviados';
    else if (/\b(?:recebi|recebidos?|chegaram|chegou)\b/.test(t)) f.tipo = 'recebidos';
    let m = t.match(/\bemails?\s+(?:que\s+(?:chegaram|chegou|vieram|veio)\s+)?(?:do|da|de|dos|das)\s+([a-z0-9_-]+)/) || t.match(/\b(?:do|da|de)\s+([a-z0-9_-]+)\s+(?:mandou|enviou|chegou|respondeu)\b/);
    if (m && !PARADA.test(m[1])) f.remetente = m[1];
    if (f.tipo === 'enviados' && (m = t.match(/\b(?:para|pra|pro)\s+(?:a |o )?([a-z0-9_-]+)/)) && !PARADA.test(m[1])) f.destinatario = m[1];
    if ((m = t.match(new RegExp('\\b(?:sobre|assunto|com o assunto)\\s+(?:o |a |de |do |da )?([a-z0-9 ]{3,40}?)' + FIM_FILTRO)))) f.assunto = m[1].trim();
  }
  if (fontes.includes('precos')) {
    const m = t.match(new RegExp('\\b(?:precos?|ofertas?|promocao|promocoes)\\s+(?:do|da|de|dos|das)\\s+(?:meu |minha |meus |minhas )?([a-z0-9 ]{2,40}?)' + '(?:\\s+mais\\s+barat\\w*.*|\\s+por\\s+(?:quilo|kg|litro).*|' + FIM_FILTRO.slice(3)));
    if (m) { const prod = m[1].replace(/\b(?:do estoque|da casa|da lista)\b/g, '').replace(/\b(?:de|com) (\d)/g, '$1').replace(/\s+/g, ' ').trim(); if (prod && !PARADA.test(prod)) f.produto = prod; }
  }
  return f;
}

/**
 * Plano por regras. `anterior`: o plano que gerou a última resposta (para perguntas complementares).
 * Devolve também `confianca` (0–1): abaixo de 0.6 o agente pode pedir à IA.
 */
function planejarPorRegrasBruto(pedido, { anterior = null, temAnterior = false, agora = Date.now() } = {}) {
  const t = norm(pedido);
  if (anterior?.fontes?.includes('emails') && /^(?:(?:mostra|ver|traz) )?(?:mais emails|proximos emails|proxima pagina(?: de emails)?)$/.test(t)) {
    return { tipo: 'consultar', fontes: ['emails'], filtros: anterior.filtros || {}, periodo: anterior.periodo || null,
      pagina: anterior.proximaPagina || null, fimEmails: !anterior.proximaPagina, via: 'regras', confianca: 1, herdado: true };
  }
  const palavras = t.split(' ').filter(Boolean).length;
  // "agora só do Itaú" é refino, não "hoje"
  const periodo = H.periodoDoTexto(String(pedido).replace(/^\s*agora\s+(?=s[oó]\s|somente\b|apenas\b)/i, ''), agora);
  const atualizar = ATUALIZAR.test(t) && !/^agora (?:so|somente|apenas)\b/.test(t);
  const pontos = pontuar(pedido);
  const ordenadas = Object.entries(pontos).sort((a, b) => b[1] - a[1]);
  // fonte entra se tem peso próprio (≥ 2) e não é só ruído perto da principal (≥ um terço dela): na dúvida, ler a mais é melhor que faltar dado
  const fortes = ordenadas.filter(([, p]) => p >= 2 && p >= ordenadas[0][1] / 3).map(([n]) => n);
  const pergunta = PERGUNTA.test(t) || /\?\s*$/.test(String(pedido));
  const analise = ANALISE.test(t);
  const complemento = !!temAnterior && palavras <= 12 && (COMPLEMENTO.test(t) || (atualizar && palavras <= 6));
  const filtros = filtrosDoTexto(pedido, [...Object.keys(pontos), ...(anterior && anterior.fontes ? anterior.fontes : [])]);
  if (/\b(?:vencid[oa]s?|atrasad[oa]s?|em atraso)\b/.test(t)) filtros.situacao = 'vencido';
  const ordenacao = /\bmais barat[oa]s? (?:por|no|pelo) (?:quilo|kg|litro|unidade|grama)\b|\bpor (?:quilo|kg|litro)\b|\bpreco por (?:quilo|kg|litro|unidade)\b/.test(t) ? 'unitario' : /\bmais barat[oa]s?\b|\bmenor preco\b/.test(t) ? 'preco' : /\bmais urgentes?\b|\bprioridade\b/.test(t) ? 'prioridade' : null;
  const intencao = ACAO.test(t) ? 'acao' : /\b(?:compara|comparar|compensa|vale mais|qual (?:e )?melhor|mais barat)/.test(t) ? 'comparacao' : EXPLICAR.test(t) ? 'explicacao' : ANALISE.test(t) ? 'analise' : 'consulta';
  const base = { periodo, atualizar, filtros, ordenacao, intencao, via: 'regras' };

  // Ação explícita (manda, salva, compra…) não é consulta — a menos que seja pergunta sobre ela.
  if (ACAO.test(t) && !/^(?:ja |sera que |)?(?:paguei|comprei|mandei|enviei)/.test(t)) return { ...base, tipo: 'outro', fontes: [], confianca: 0.9, motivo: 'pedido de ação' };

  // Afirmação não é consulta: "gastei 50 no mercado", "paguei a luz", "tenho consulta amanhã às 10"
  // são lançamento/registro e seguem para o interpretador de ações. Pergunta continua consulta
  // ("já paguei a luz?", "quanto gastei?").
  const interrogativo = /\?\s*$/.test(String(pedido)) || /\b(?:quanto|quantos|quantas|qual|quais|quando|onde|como|o que|oque|sera|sera que|se ja)\b/.test(t);
  if (!interrogativo && (/^(?:hoje |ontem |ja )?(?:paguei|gastei|comprei|recebi|transferi|depositei|recebemos|pagamos|gastamos)\b/.test(t) ||
      (/^(?:eu )?(?:tenho|vou|estou|to|preciso|devo)\b/.test(t) && /\d/.test(t)))) {
    return { ...base, tipo: 'outro', fontes: [], confianca: 0.85, motivo: 'afirmação/lançamento, não pergunta' };
  }

  // Pergunta complementar: herda do plano anterior e troca só o que mudou.
  if (complemento && anterior && anterior.tipo === 'consultar') {
    const novas = fortes.length ? fortes : anterior.fontes;
    const mudou = !!periodo || atualizar || fortes.some((f) => !anterior.fontes.includes(f));
    const refino = /^(?:(?:agora |e )?(?:so|somente|apenas)\b)/.test(t);
    if (mudou || refino || !EXPLICAR.test(t)) {
      // período herdado que já passou (conversa de outro dia) não vale: "e as contas?" na quarta não responde a terça
      const herdavel = anterior.periodo && anterior.periodo.ate && (refino || anterior.periodo.ate >= H.dia(agora)) ? anterior.periodo : null;
      // R30: "só do Nubank" depois de e-mails é remetente; depois de outra fonte vira o termo do filtro
      const so = t.match(/^(?:agora |e )?(?:so|somente|apenas)\s+(?:d[oa]s?|n[oa]s?|com|o que|os|as|a|o)\s+([a-z0-9]+)/);
      if (so && !periodo && !filtros.situacao && !Object.keys(filtros).length && !/^(?:que|esta|ta|vence|venc)/.test(so[1]) && !H.periodoDoTexto(so[1], agora)) {
        if (novas.includes('emails')) filtros.remetente = so[1]; else if (novas.includes('precos')) filtros.produto = so[1]; else filtros.termo = so[1];
      }
      // filtros ("do Nubank", "do café") seguem enquanto o assunto é o mesmo: "e do mês passado?" ainda é do Nubank
      const filtrosH = { ...((novas.every((f) => anterior.fontes.includes(f)) && anterior.filtros) || {}), ...filtros }; // o novo filtro soma ao anterior
      return { ...base, filtros: filtrosH, tipo: 'consultar', fontes: novas, periodo: periodo || herdavel || null, herdado: !fortes.length, confianca: 0.85,
        ...(refino ? { refino: true } : {}),
        motivo: [refino ? 'refina a consulta anterior' : null, periodo ? `período agora é ${periodo.rotulo}` : null, atualizar ? 'pediu dados atualizados' : null, fortes.length && !fortes.every((f) => anterior.fontes.includes(f)) ? 'assunto novo: ' + fortes.join(', ') : null].filter(Boolean).join('; ') || 'complemento do assunto anterior' };
    }
  }
  // "por quê?", "detalha", "a primeira": a resposta está no que já foi dito.
  if (temAnterior && EXPLICAR.test(t) && palavras <= 16 && !periodo && !atualizar && !fortes.some((f) => !(anterior && anterior.fontes || []).includes(f))) {
    return { ...base, tipo: 'explicar', fontes: [], confianca: 0.85, motivo: 'explicação do que já foi respondido' };
  }
  // Complemento sem plano anterior de consulta (a última resposta veio do caminho normal):
  // com período ou atualização, consulta o assunto citado agora; sem assunto, é explicação.
  if (complemento && (periodo || atualizar) && !fortes.length) return { ...base, tipo: 'explicar', fontes: [], confianca: 0.5, motivo: 'complemento sem assunto identificável' };

  // R36: "qual opção vale mais?", "qual compensa mais?" → comparação de preços pelo valor unitário;
  // o produto vem do texto, da consulta anterior de preços ou (no agente) da preferência anotada.
  const VALE_MAIS = /\b(?:vale mais|compensa mais|vale (?:mais )?a pena|mais em conta|melhor (?:custo|preco|opcao|compra|negocio)|custo[- ]?beneficio|qual (?:e )?(?:a )?(?:opcao )?mais barat[oa])\b/;
  if (pergunta && VALE_MAIS.test(t) && fortes.every((f) => ['precos', 'cesta', 'estoque'].includes(f))) {
    const herdaProduto = anterior && anterior.tipo === 'consultar' && (anterior.fontes || []).some((f) => ['precos', 'cesta'].includes(f)) && anterior.filtros && anterior.filtros.produto;
    const qual = t.match(/^qual (?:o |a )?([a-z]{3,}(?: (?:de )?\d+ ?(?:g|kg|ml|l))?)\s+(?:vale|compensa|e mais|sai mais)/);
    if (qual && !filtros.produto && !/^(?:opcao|mercado|loja|deles|delas|desses|dessas)$/.test(qual[1])) filtros.produto = qual[1].replace(/ de (\d)/, ' $1');
    return { ...base, tipo: 'consultar', fontes: ['precos'], ordenacao: 'unitario', intencao: 'comparar', filtros: { ...(herdaProduto ? { produto: anterior.filtros.produto } : {}), ...filtros }, confianca: 0.75, motivo: 'qual opção compensa: preço por unidade de medida' };
  }

  if (fortes.length && (pergunta || analise || atualizar)) {
    // R32: "o que preciso comprar (primeiro)?" é a cesta + o que está chegando, não o panorama geral
    const compra = /\b(?:comprar|compra|repor|reposicao)\b/.test(t) && (fortes.includes('cesta') || fortes.includes('estoque'));
    const geral = !compra && /\b(?:geral|tudo|completo|como estou|pendencias|o que preciso|o que devo|organiza)\b/.test(t);
    if (compra) { const fontes = [...new Set(['cesta', 'encomendas', ...fortes.filter((f) => f !== 'estoque')])]; return { ...base, tipo: 'consultar', fontes, confianca: 0.85, motivo: 'o que comprar: cesta (estoque → preço → mercado) + o que já está chegando' }; }
    let fontes = geral ? [...new Set(['pendencias', 'financas', 'cruzamentos', ...fortes])] : fortes;
    // R36: "o que tenho para resolver amanhã?" = pendências + agenda + contas daquele dia
    if (periodo && fontes.length === 1 && fontes[0] === 'pendencias') fontes = ['pendencias', 'agenda', 'contas'];
    return { ...base, tipo: 'consultar', fontes, confianca: ordenadas[0][1] >= 3 ? 0.85 : 0.65, motivo: 'consulta sobre ' + fontes.join(', ') };
  }
  // "o que tenho amanhã?", "tem algo na sexta?": pergunta com data e sem assunto = agenda + pendências do dia
  if (periodo && !fortes.length && pergunta && /\b(?:tenho|tem|ha|preciso|devo|vou ter|rola)\b/.test(t)) {
    return { ...base, tipo: 'consultar', fontes: ['agenda', 'pendencias'], confianca: 0.7, motivo: `o que há em ${periodo.rotulo}` };
  }
  if (analise && /\b(?:geral|tudo|situacao|como estou|onde estou|meu dia|minha semana)\b/.test(t)) {
    return { ...base, tipo: 'consultar', fontes: ['pendencias', 'financas', 'agenda', 'estoque', 'encomendas', 'cruzamentos'], confianca: 0.7, motivo: 'panorama geral' };
  }
  // Fraco: algum assunto, mas sem sinal claro de pergunta → a IA decide (ou segue como "outro").
  return { ...base, tipo: 'outro', fontes: [], confianca: fortes.length ? 0.4 : 0.75, motivo: fortes.length ? 'assunto sem pedido claro' : 'nenhuma fonte citada' };
}

const SO_PASSADO = new Set(['emails', 'gastos']);
/** R30: mês dito pelo nome ("só de janeiro") em fonte que só olha para trás é o janeiro que passou. */
function ajustarPeriodo(plano, agora = Date.now()) {
  const p = plano && plano.periodo;
  if (p && p.nomeMes && p.anterior && p.de > H.dia(agora) && plano.fontes && plano.fontes.length && plano.fontes.every((f) => SO_PASSADO.has(f))) {
    plano.periodo = { ...p, de: p.anterior.de, ate: p.anterior.ate, rotulo: `${p.rotulo} de ${p.anterior.de.slice(0, 4)}` };
  }
  return plano;
}

function planejarPorRegras(pedido, opcoes = {}) {
  return ajustarPeriodo(planejarPorRegrasBruto(pedido, opcoes), opcoes.agora || Date.now());
}

/** Texto do catálogo para a IA planejadora. */
function catalogoParaIa() {
  return FONTES.map((n) => `- ${n}: ${CATALOGO[n].descricao}${CATALOGO[n].periodo ? ' [aceita período]' : ''}${CATALOGO[n].atualizavel ? ' [pode reler a origem]' : ''}`).join('\n');
}

const SISTEMA_PLANEJADOR = `Você é o planejador de consultas de um assistente pessoal. NÃO responda ao dono: só escolha o que consultar.
Devolva SOMENTE um JSON: {"tipo":"consultar"|"explicar"|"outro","fontes":[...],"periodo":"texto do período ou null","atualizar":true|false,"filtros":{"remetente":"","destinatario":"","assunto":"","tipo":"recebidos|enviados","produto":""},"motivo":"curto"}
- "filtros": só o que o dono disse (remetente/assunto de e-mail, produto de preço); omita o que ele não disse.
- "consultar": a resposta precisa de dados das fontes (inclusive pergunta complementar que muda o período, o assunto ou pede dado atualizado).
- "explicar": a resposta já está no que foi dito antes (por quê, detalhe, qual delas) e NÃO precisa de dado novo.
- "outro": é pedido de ação (enviar, salvar, comprar, marcar, lembrar, pesquisar na internet) ou conversa — não consulta.
- "fontes": só nomes do catálogo. Em pergunta complementar, mantenha as fontes do plano anterior se o assunto não mudou.
- "atualizar": true só se o dono pede dado novo/atualizado ("atualiza", "de novo", "e agora?", "mudou algo?").
Catálogo:
`;

/** Valida a resposta da IA contra o catálogo. JSON ruim ou tipo inválido → null. */
function validarPlanoIa(texto, { agora = Date.now(), anterior = null } = {}) {
  const s = String(texto || ''); const i = s.indexOf('{'), f = s.lastIndexOf('}');
  if (i < 0 || f <= i) return null;
  let j; try { j = JSON.parse(s.slice(i, f + 1)); } catch { return null; }
  if (!j || !['consultar', 'explicar', 'outro'].includes(j.tipo)) return null;
  const fontes = [...new Set((Array.isArray(j.fontes) ? j.fontes : []).map(String).filter((x) => FONTES.includes(x)))];
  if (j.tipo === 'consultar' && !fontes.length) return null;
  const periodo = j.periodo ? H.periodoDoTexto(String(j.periodo), agora) : null;
  const filtros = {};
  if (j.filtros && typeof j.filtros === 'object') for (const k of ['remetente', 'destinatario', 'assunto', 'produto']) if (typeof j.filtros[k] === 'string' && j.filtros[k].trim()) filtros[k] = norm(j.filtros[k]).slice(0, 40);
  if (j.filtros && ['enviados', 'recebidos'].includes(j.filtros.tipo)) filtros.tipo = j.filtros.tipo;
  return { tipo: j.tipo, filtros, fontes: j.tipo === 'consultar' ? fontes : [], periodo: periodo || (j.tipo === 'consultar' && anterior && anterior.periodo && anterior.periodo.ate >= H.dia(agora) && anterior.periodo) || null, atualizar: !!j.atualizar,
    via: 'ia', confianca: 0.8, motivo: String(j.motivo || '').slice(0, 200), herdado: !!(anterior && anterior.fontes && fontes.every((x) => anterior.fontes.includes(x))) };
}

/**
 * Planeja. `ia(entrada, sistema)` é opcional e só é chamada quando as regras não têm confiança.
 * Nunca lança: falha da IA mantém o plano por regras.
 */
async function planejar(pedido, { anterior = null, temAnterior = false, agora = Date.now(), ia = null, ultimaResposta = '', vocabulario = null } = {}) {
  const r = planejarPorRegras(pedido, { anterior, temAnterior, agora });
  if (r.confianca >= 0.6) return r;
  // R25c: frase do dono que a IA já resolveu antes vira vocabulário dele — sem gastar IA de novo
  const chave = chaveVocabulario(pedido);
  const visto = vocabulario && typeof vocabulario.ler === 'function' ? vocabulario.ler(chave) : null;
  if (visto && ['consultar', 'outro'].includes(visto.tipo)) {
    const fontes = (visto.fontes || []).filter((f) => FONTES.includes(f));
    if (visto.tipo === 'outro' || fontes.length) return { ...r, filtros: filtrosDoTexto(pedido, fontes), tipo: visto.tipo, fontes: visto.tipo === 'consultar' ? fontes : [], via: 'vocabulário do dono', confianca: 0.8, motivo: 'já entendido antes: ' + (visto.motivo || visto.tipo) };
  }
  if (typeof ia !== 'function') return r;
  try {
    const entrada = `PLANO ANTERIOR: ${anterior ? JSON.stringify({ tipo: anterior.tipo, fontes: anterior.fontes, periodo: anterior.periodo && anterior.periodo.rotulo }) : 'nenhum'}\n` +
      (ultimaResposta ? `ÚLTIMA RESPOSTA DADA (resumo): ${String(ultimaResposta).slice(0, 600)}\n` : '') +
      `HOJE: ${H.dia(agora)} (America/Sao_Paulo)\nPEDIDO ATUAL: ${pedido}`;
    const v = validarPlanoIa(await ia(entrada, SISTEMA_PLANEJADOR + catalogoParaIa()), { agora, anterior });
    if (!v) return { ...r, motivo: r.motivo + ' (IA sem plano válido)' };
    if (!v.periodo && r.periodo) v.periodo = r.periodo;
    // Decisão-do-dono (21/12/2026, "Próximos 30 dias"): "contas a pagar" sem período dito é o Falta pagar (30 dias), não "este mês" que a IA costuma supor.
    if (!r.periodo && v.tipo === 'consultar' && v.fontes.length === 1 && v.fontes[0] === 'contas' && !(anterior && COMPLEMENTO.test(norm(pedido)))) v.periodo = null;
    if (r.atualizar) v.atualizar = true;
    v.filtros = { ...(v.filtros || {}), ...filtrosDoTexto(pedido, v.fontes) }; // o que as regras leram do texto vale mais
    v.ordenacao = r.ordenacao; v.intencao = r.intencao;
    ajustarPeriodo(v, agora);
    // explicar e plano herdado da conversa do momento ("e no Nubank?" depois de e-mails) não viram vocabulário
    if (vocabulario && typeof vocabulario.gravar === 'function' && v.tipo !== 'explicar' && !(anterior && COMPLEMENTO.test(norm(pedido)))) vocabulario.gravar(chave, { tipo: v.tipo, fontes: v.fontes, motivo: v.motivo });
    return v;
  } catch (e) {
    return { ...r, motivo: r.motivo + ' (IA do planejador falhou: ' + String(e && e.message || e).slice(0, 60) + ')' };
  }
}

/** Chave do vocabulário: a frase sem período nem pontuação ("gastos com mercado mês passado" = "gastos com mercado"). */
function chaveVocabulario(pedido) {
  return norm(pedido).replace(/\b(?:hoje|amanha|ontem|agora|semana que vem|proxima semana|semana passada|esta semana|essa semana|mes que vem|proximo mes|mes passado|este mes|esse mes|depois de amanha|\d{1,2}\/\d{1,2}(?:\/\d{4})?)\b/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** Vocabulário persistente (estado.assistenteVocabulario), com teto e o mais antigo saindo primeiro. */
function criarVocabulario(estado, salvar = () => {}, max = 200) {
  const V = () => (estado.assistenteVocabulario = estado.assistenteVocabulario || {});
  return {
    ler: (k) => (k && V()[k]) || null,
    gravar(k, plano) {
      if (!k || k.length < 3) return;
      const v = V(); v[k] = { ...plano, em: Date.now() };
      const ks = Object.keys(v); if (ks.length > max) for (const x of ks.sort((a, b) => v[a].em - v[b].em).slice(0, ks.length - max)) delete v[x];
      salvar();
    },
    esquecer(k) { const v = V(); const n = Object.keys(v).filter((x) => !k || x.includes(k)); for (const x of n) delete v[x]; salvar(); return n.length; },
    listar: () => Object.entries(V()).map(([frase, p]) => ({ frase, ...p })),
  };
}

/** Resumo legível do plano (vai para o prompt e para o log). */
function descrever(plano) {
  if (!plano) return '';
  return `${plano.tipo}${plano.fontes && plano.fontes.length ? ' em ' + plano.fontes.join(', ') : ''}${plano.periodo ? ` · período: ${plano.periodo.rotulo} (${plano.periodo.de} a ${plano.periodo.ate})` : ''}${plano.filtros && Object.keys(plano.filtros).length ? ' · filtros: ' + Object.entries(plano.filtros).map(([k, v]) => k + '=' + v).join(', ') : ''}${plano.ordenacao ? ' · ordem: ' + plano.ordenacao : ''}${plano.atualizar ? ' · relendo as origens' : ''}${plano.herdado ? ' · assunto herdado da pergunta anterior' : ''} · via ${plano.via}${plano.motivo ? ' — ' + plano.motivo : ''}`;
}

module.exports = { CATALOGO, FONTES, filtrosDoTexto, chaveVocabulario, criarVocabulario, pontuar, planejarPorRegras, planejar, validarPlanoIa, catalogoParaIa, descrever, SISTEMA_PLANEJADOR };
