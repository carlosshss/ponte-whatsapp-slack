'use strict';
// ---------- Dinheiro em 3 telas (f08 etapa 4): Agora, O mês, Longo prazo ----------
// Estas funções só COMPÕEM as que já existem (visaoDinheiro, blocoSaldoAgora, blocoFaltaPagar, blocoContas, blocoCartoes, blocoGastos,
// blocoBanco, conferirMeses, abaExtrato, telaFinanciamentos, telaProjecao, fontesFinanceiras...): os números vêm do payload e a tela não
// recalcula nada. Cada tela é uma página, com o principal aberto no topo e o resto em blocos recolhidos (dobra) que abrem com um toque.
// Os hashes antigos (contas, cartoes, gastos, extrato, banco, projecao, financiamentos) abrem a tela nova com o bloco certo aberto.

// f11-1: as sub-abas do Dinheiro são Mês, Contas, Extrato e Longo prazo (SUBABAS). Por enquanto apontam para o conteúdo de antes:
// Mês = Agora + O mês; Contas e Extrato = O mês com o bloco certo aberto; Longo prazo igual. As etapas seguintes separam cada uma.
const TELAS_DINHEIRO = SUBABAS.dinheiro;
// Estado de cada fonte do vigia (vigia-fontes.js): "sem leitura" nunca aparece como "em dia".
const ESTADO_VIGIA = { atualizada: ['em dia', 'bom'], atrasada: ['atrasada', 'aviso'], sem_leitura: ['sem leitura válida', 'neutro'] };

/** Bloco recolhido do Dinheiro. O título do bloco substitui o h2 de abertura da função que ele guarda (escondido por CSS). */
function blocoDin(chave, titulo, ...conteudo) {
  const bloco = dobra('din-' + chave, titulo, ...conteudo);
  bloco.classList.add('din-bloco');
  return bloco;
}
/** O extrato só é pedido ao servidor quando o bloco abre (ou quando o hash antigo #dinheiro/extrato abriu o bloco). */
function blocoDinExtrato(titulo, ...conteudo) {
  const bloco = blocoDin('extrato', titulo, ...conteudo);
  bloco.addEventListener('toggle', () => {
    if (!bloco.isConnected) return;
    if (bloco.open) {
      abertos.add('din-extrato');
      carregarExtrato();
    } else abertos.delete('din-extrato');
  });
  return bloco;
}
/** A tela do extrato é a antiga (#dinheiro/extrato/<id>) ou o bloco do extrato dentro de "O mês". */
function naTelaDoExtrato() {
  const [aba, parte] = destinoAtual();
  return aba === 'dinheiro' && (parte === 'extrato' || (parte === 'mes' && abertos.has('din-extrato')));
}

/** Fontes do banco no vigia (payload vigiaFontes, só as de chave "banco-"): nome, estado em texto, última leitura boa, prazo e silêncio. */
function blocoFontesBanco(d) {
  const fontes = (Array.isArray(d.vigiaFontes) ? d.vigiaFontes : []).filter((f) => String(f && f.chave).startsWith('banco-'));
  if (!fontes.length) return null;
  return el('section', { class: 'cartao din-fontes-banco', 'aria-label': 'Fontes do banco' },
    el('h3', {}, 'Fontes do banco'),
    fontes.map(linhaFonteVigiada));
}

function linhaFonteVigiada(f) {
  const prazo = (ms) => { const dias = Number(ms) / 86400000; return Number.isFinite(dias) && dias > 0 ? 'prazo de ' + (dias < 1 ? 'menos de 1 dia' : dias.toLocaleString('pt-BR') + (dias === 1 ? ' dia' : ' dias')) : null; };
  const [rotulo, tom] = ESTADO_VIGIA[f.estado] || ESTADO_VIGIA.sem_leitura;
  return el('div', { class: 'fonte-financeira' }, el('div', {}, el('strong', {}, f.nome || f.chave),
    el('div', { class: 'suave' }, [f.validaEm ? 'Última leitura boa: ' + quandoLeitura(f.validaEm) : 'Sem leitura válida disponível', prazo(f.prazo)].filter(Boolean).join(' · ')),
    f.silenciadaAte ? el('div', { class: 'suave' }, 'Aviso silenciado até ' + quandoLeitura(f.silenciadaAte)) : null,
    f.motivo && f.estado !== 'atualizada' ? el('div', { class: 'suave' }, 'Último erro: ' + f.motivo) : null),
  etiqueta(rotulo, tom));
}

/** Agora: o que sobra, o que falta pagar e para onde ir, o que resolver, a próxima saída a classificar e as fontes do banco. */
function telaAgora(d) {
  const [principal, ...resto] = visaoDinheiro(d, [...blocoSaldoAgora(d), ...blocoFaltaPagar(d)]);
  const classificar = blocoClassificar(d);
  return [principal, classificar.length ? el('div', { class: 'din-classificar' }, classificar) : null, blocoFontesBanco(d), ...resto];
}

/** O mês: como o mês fecha (aberto, é o resumo) e, recolhidos, contas, cartões, gastos, banco e extrato do mês. */
function telaMes(d, { apelido }) {
  const c = d.dia && d.dia.contas;
  for (const [chave, apelidos] of [['contas', ['contas']], ['cartoes', ['cartoes']], ['gastos', ['gastos']], ['banco', ['banco']], ['extrato', ['extrato']]]) abrirBlocoPeloApelido('din-' + chave, apelidos, apelido);
  const vazioBloco = (t) => vazio(t || 'Nenhum dado disponível nesta seção.');
  const contas = blocoContas(d);
  if (c && c.anteriores && c.anteriores.length) contas.push(conferirMeses(c));
  const casa = d.dia && d.dia.contasCasa;
  if (casa && ((casa.faltando || []).length + (casa.recebidas || []).length)) contas.push(dobra('contas-faturas-casa', 'Faturas da casa (pedir e acompanhar)', faturasDaCasa(casa)));
  const cartoes = blocoCartoesDoMes(d);
  const aPagar = c && Array.isArray(c.aPagar) ? c.aPagar.length : 0;
  return [
    ...blocoComoMesFecha(d),
    blocoDin('contas', 'Contas do mês' + (aPagar ? ' (' + quantidade(aPagar, 'a pagar', 'a pagar') + ')' : ''), contas.length ? contas : vazioBloco()),
    blocoDin('cartoes', 'Cartões e compras parceladas', cartoes.length ? cartoes : vazioBloco('Nenhum cartão lido do banco agora.')),
    // o financiamento da casa não repete aqui: mora em Longo prazo
    blocoDin('gastos', 'Gastos', blocoGastosDoMes(d), blocoGastosPorCategoria(d), blocoOutrosGastos(d, false)),
    blocoDin('banco', 'Banco, mês a mês', d.banco && d.banco.conectado ? blocoBanco(d.banco) : vazioBloco('Banco não conectado agora.')),
    blocoDinExtrato('Extrato do mês', abaExtrato()),
    fontesFinanceiras(d),
  ];
}

/** Longo prazo: financiamentos e a projeção do mês que vem. Blocos recolhidos. */
function telaLongoPrazo(d, { apelido }) {
  abrirBlocoPeloApelido('din-financiamentos', ['financiamentos'], apelido);
  abrirBlocoPeloApelido('din-projecao', ['projecao'], apelido);
  return [
    blocoDin('financiamentos', 'Financiamentos', telaFinanciamentos(d)),
    blocoDin('projecao', 'Próximo mês (projeção)', telaProjecao(d.dia && d.dia.projecao)),
    fontesFinanceiras(d),
  ];
}

// ---------- f11-2: as quatro sub-abas do protótipo (Mês, Contas, Extrato, Longo prazo) ----------
// Todos os números de topo vêm de `dados.totais` (totais-painel.js); nada é somado aqui. Sem `totais`, mostra "Não disponível" (ausência não é zero).
const totaisDinheiro = (d) => (d && d.totais && typeof d.totais === 'object' ? d.totais : null);
const reaisOuNada = (v) => (numeroDisponivel(v) ? reais(v) : 'Não disponível');
const rotuloAte = (fp) => (fp ? fp.rotulo || (fp.ate ? 'até ' + diaMes(fp.ate) : '') : '');
const fecharJanela = () => { if (janelaDetalhe) janelaDetalhe.fechar(); };
const verTudo = (destino, texto) => { const a = atalho(destino, texto, 'btn-link'); return a; };
const botaoPequeno = (rotulo, corpo, opcoes = {}) => botao(rotulo, corpo, { ...opcoes, classe: ((opcoes.classe || 'btn-secundario') + ' din-pequeno').trim() });
/** Bloco do protótipo: título, total e link à direita, linhas embaixo. */
const blocoPn = (titulo, total, link, ...linhas) => el('section', { class: 'din-pn-bloco', 'aria-label': titulo },
  el('div', { class: 'din-pn-cab' }, el('h3', {}, titulo), el('span', { class: 'din-pn-total' }, total ? el('span', { class: 'din-pn-numero' }, total) : null, link)), ...linhas);
const forcarTela = () => { telaAtual = ''; };

// ----- Classificar (fila de gastos sem categoria; uma janela por gasto) -----
let classificandoAgora = false, avancandoClassificacao = false;
const classificarPulados = new Set();
const filaClassificar = (d) => (d.dia && Array.isArray(d.dia.aExplicar) ? d.dia.aExplicar : []);
/** Janela "Classificar gastos": um gasto por vez; confirmar vai para o próximo, pular manda o gasto para o fim da fila. */
function abrirClassificar(d) {
  const todos = filaClassificar(d), fila = [...todos.filter((g) => !classificarPulados.has(g.id)), ...todos.filter((g) => classificarPulados.has(g.id))];
  if (!fila.length) { classificandoAgora = false; return null; }
  classificandoAgora = true;
  const g = fila[0], cats = (d.dia && d.dia.categorias) || [];
  const avancar = () => { avancandoClassificacao = true; forcarTela(); fecharJanela(); };
  const t = totaisDinheiro(d), sem = t && t.semCategoria;
  const corpo = [el('p', { class: 'din-classificar-pergunta' }, g.detalhe ? (g.vezes > 1 ? g.vezes + ' compras. A última: ' : '') + g.detalhe : (g.vezes > 1 ? g.vezes + ' compras. ' : '') + 'Em qual categoria do painel este gasto entra?'),
    el('div', { class: 'din-categorias' }, cats.map(([k, n]) => botao(n, { acao: g.acao, id: g.id, cat: k }, { classe: 'btn-secundario', aoDar: avancar }))),
    g.acao === 'explicar' ? botao('Ignorar este gasto', { acao: g.acao, id: g.id, cat: 'ignorar' }, { classe: 'btn-link', pergunta: 'Ignorar este gasto? Ele sai da fila e não entra em nenhuma categoria.', aoDar: avancar }) : null,
    el('p', { class: 'suave' }, 'Na próxima compra na mesma loja eu já sei. O que você pular volta para o fim da fila.')];
  const pular = el('button', { type: 'button', class: 'btn-secundario', onclick: () => { classificarPulados.add(g.id); avancandoClassificacao = true; fecharJanela(); abrirClassificar(d); } }, 'Pular');
  return abrirJanelaDetalhe({ titulo: 'Classificar gastos', valor: numeroDisponivel(Number(g.valor)) ? '− ' + reais(Math.abs(Number(g.valor))) : '', apoio: (g.nome || 'Gasto') + ' · 1 de ' + fila.length + (sem && numeroDisponivel(sem.total) ? ' · ' + reais(sem.total) + ' sem categoria no total' : ''),
    corpo, acoes: [pular], aoFechar: () => { if (avancandoClassificacao) avancandoClassificacao = false; else classificandoAgora = false; } });
}
/** Depois de uma classificação a tela se redesenha e a janela abre no gasto seguinte. */
function retomarClassificar(d) { if (classificandoAgora && !janelaDetalhe && filaClassificar(d).length) setTimeout(() => { if (classificandoAgora && !janelaDetalhe) abrirClassificar(d); }, 0); }
const botaoClassificar = (d, rotulo, classe) => (filaClassificar(d).length
  ? el('button', { type: 'button', class: classe, onclick: () => abrirClassificar(d) }, rotulo) : atalho('dinheiro/extrato', rotulo, classe));
function linhaSemCategoria(d) {
  const t = totaisDinheiro(d), sem = t && t.semCategoria;
  if (!sem || !(sem.quantidade > 0)) return null;
  return linhaItem({ nome: quantidade(sem.quantidade, 'gasto sem categoria', 'gastos sem categoria'), apoio: 'já contam no "Saiu"', valor: reaisOuNada(sem.total), acao: botaoClassificar(d, 'Classificar', 'btn-secundario din-pequeno') });
}

// ----- Movimentações de uma linha do Mês (janela à direita; no celular, folha por baixo) -----
const linhaCategoria = (abrir, rotulo, ...partes) => el('button', { type: 'button', class: 'din-cat din-cat-abre', 'aria-haspopup': 'dialog', 'aria-label': rotulo, onclick: abrir }, partes);
/** Uma entrada do "De onde veio": a movimentação do banco que caiu; o previsto diz que ainda não caiu. */
function abrirEntrada(x, mesNome) {
  const v = x.mov;
  return abrirJanelaDetalhe({ titulo: acentuar(x.nome), valor: '+ ' + reais(x.valor), apoio: 'Entrou' + mesNome + (x.nota ? ' · ' + x.nota : ''),
    corpo: v ? el('div', { class: 'din-movs' }, linhaItem({ nome: v.descricao || acentuar(x.nome), apoio: [diaMes(v.data), v.conta].filter(Boolean).join(' · '), valor: '+ ' + reais(v.valor) }))
      : el('p', { class: 'suave' }, /previst/.test(x.nota || '') ? 'Ainda não caiu no banco: este é o valor previsto.' : 'Entrada anotada à mão, sem movimentação do banco ligada a ela.') });
}
/** Os gastos do mês de uma categoria, do mais novo para o mais antigo. Mesma regra do total: "outros" ainda sem confirmar fica em "sem categoria". */
function listaMovimentacoes(g, nome) {
  const itens = (g.itens || []).filter((i) => nome !== 'outros' || i.confirmado);
  if (!itens.length) return [vazio('Nenhuma movimentação nesta categoria.')];
  const porDia = new Map();
  for (const i of itens) porDia.set(i.dia || '', [...(porDia.get(i.dia || '') || []), i]);
  return [el('p', { class: 'suave' }, quantidade(itens.length, 'movimentação', 'movimentações') + (g.total > (g.itens || []).length ? ' (as mais novas)' : '')),
    ...[...porDia].map(([dia, lista]) => el('section', { class: 'din-movs', 'aria-label': dia ? diaMes(dia) : 'Sem data' }, el('h3', {}, dia ? diaMes(dia) : 'Sem data'),
      lista.map((i) => {
        const v = Number(i.valor), cru = i.desc || i.estab || '', nome = cru ? (i.banco ? nomeLimpo(cru) : cru) : 'Gasto ' + (i.id ?? '');
        const hora = (/às (\d\d:\d\d)/.exec(i.detalhe || '') || [])[1], abre = /^[1-9]\d*$/.test(String(i.id));
        const no = linhaItem({ nome, apoio: [hora, i.cartao ? contaOuCartao(i.cartao) : i.banco ? 'conta' : i.nota ? 'nota fiscal' : 'anotado à mão', i.ramo].filter(Boolean).join(' · '),
          valor: i.valor === null || !numeroDisponivel(v) ? 'sem valor' : (v < 0 ? '+ ' : '') + reais(Math.abs(v)), selo: v < 0 ? selo('estorno', 'ok') : null, href: abre ? 'dinheiro/gastos/' + i.id : '' });
        no.querySelector('a')?.addEventListener('click', fecharJanela);
        return no;
      })))];
}
function abrirCategoria(x, m) {
  const area = el('div', { class: 'din-movs-area', role: 'status' }, el('p', { class: 'suave' }, 'Lendo as movimentações…'));
  const aberta = abrirJanelaDetalhe({ titulo: maiuscula(x.nome), valor: reais(x.total), apoio: 'Saiu em ' + m.rotulo.split(' de ')[0] + (numeroDisponivel(x.teto) ? ' · teto ' + reais(x.teto) : ''), corpo: area });
  const ler = async () => {
    try {
      const r = await api('/api/dados?' + new URLSearchParams({ area: 'gastos', gastosMes: m.mes, gastosCat: x.nome, gastosTodos: '1' }));
      if (janelaDetalhe === aberta) area.replaceChildren(...listaMovimentacoes(r.gastos || {}, x.nome));
    } catch {
      if (janelaDetalhe === aberta) area.replaceChildren(el('p', { class: 'suave' }, 'Não consegui ler as movimentações agora.'), el('button', { type: 'button', class: 'btn-secundario', onclick: ler }, 'Tentar de novo'));
    }
  };
  ler();
  return aberta;
}

// ----- Mês -----
/** Mês: Pode gastar agora e Saldo atual, Entrou/Saiu/Sobra, de onde veio, Falta pagar (5), gastos por categoria com teto e o próximo mês em uma linha. */
function desenharDinheiroMes(d) {
  const t = totaisDinheiro(d), c = d.dia && d.dia.contas, fp = t && t.faltaPagar, pg = t && t.podeGastar, m = t && t.mes;
  const ate = rotuloAte(fp);
  const hero = el('div', { class: 'din-hero' }, cartaoResumo({ rotulo: 'Pode gastar agora', destaque: true, valor: pg ? reaisOuNada(pg.valor) : 'Não disponível',
    apoio: pg && numeroDisponivel(pg.valor) ? 'Saldo atual − ' + reais(fp.total) + ' que falta pagar ' + ate : 'Sem leitura do saldo ou das contas agora',
    lado: pg && numeroDisponivel(pg.saldo) ? { rotulo: 'Saldo atual', valor: reais(pg.saldo), apoio: 'em conta no banco' } : null }));
  const sobra = m && numeroDisponivel(m.sobra) ? m.sobra : null;
  const larg = m && numeroDisponivel(m.entrou) && m.entrou > 0 && numeroDisponivel(m.saiu) ? Math.min(100, Math.max(0, m.saiu / m.entrou * 100)) : null;
  const celula = (rotulo, no, cls = '') => el('div', { class: 'din-esb-celula ' + cls }, el('span', { class: 'din-esb-rotulo' }, rotulo), no);
  const fecha = el('section', { class: 'din-pn-bloco din-fecha', 'aria-label': 'Como o mês fecha' },
    el('div', { class: 'din-pn-cab' }, el('h3', {}, 'Como ' + (m && m.rotulo ? m.rotulo.split(' de ')[0] : 'o mês') + ' fecha')),
    larg === null ? null : el('div', { class: 'din-pilha', 'aria-hidden': 'true' }, el('span', { class: 'din-pilha-saiu', style: 'width:' + larg.toFixed(1) + '%' }), el('span', { class: 'din-pilha-sobra', style: 'width:' + (100 - larg).toFixed(1) + '%' })),
    el('div', { class: 'din-esb' },
      celula('Entrou', m && numeroDisponivel(m.entrou) ? mov(m.entrou, 'din-esb-valor') : el('span', { class: 'din-esb-valor' }, 'Não disponível')),
      celula('Saiu', m && numeroDisponivel(m.saiu) ? mov(-m.saiu, 'din-esb-valor') : el('span', { class: 'din-esb-valor' }, 'Não disponível')),
      celula('Sobra prevista', el('span', { class: 'din-esb-valor' + (sobra > 0 ? ' entra' : sobra < 0 ? ' sai' : '') }, reaisOuNada(sobra)))),
    dobra('din-como-calculamos', 'ⓘ Como calculamos', el('p', { class: 'suave' }, 'Entrou: o que o controle de contas prevê receber no mês. Saiu: os gastos do mês já lançados. Sobra prevista = Entrou − Saiu. Pode gastar agora = saldo em conta − o que falta pagar nos próximos 30 dias; as reservas não entram.'), blocoComoMesFecha(d)));
  const lista5 = fp && Array.isArray(fp.contas) ? fp.contas.slice(0, 5) : [];
  const falta = blocoPn('Falta pagar' + (ate ? ' · ' + ate : ''), fp ? reaisOuNada(fp.total) : '', fp && fp.quantidade > 0 ? verTudo('dinheiro/contas', 'Ver as ' + fp.quantidade + ' ›') : null,
    ...(fp ? (lista5.length ? lista5.map((x) => linhaFalta(x, c)) : [vazio('Nenhuma conta para os próximos 30 dias.')]) : [vazio('Sem leitura das contas agora.')]));
  const mesNome = m && m.rotulo ? ' em ' + m.rotulo.split(' de ')[0] : '', entradas = m && Array.isArray(m.entradas) ? m.entradas : null;
  const maiorEntrada = Math.max(1, ...(entradas || []).map((x) => x.valor));
  const veio = blocoPn('De onde veio' + mesNome, m && numeroDisponivel(m.entrou) ? reais(m.entrou) : '', null,
    ...(entradas && entradas.length ? entradas.map((x) => linhaCategoria(() => abrirEntrada(x, mesNome), 'Ver de onde veio: ' + acentuar(x.nome) + ', ' + reais(x.valor),
      el('div', { class: 'din-cat-linha' }, el('span', { class: 'din-cat-nome' }, acentuar(x.nome)), el('span', { class: 'din-cat-valor' }, reais(x.valor), x.nota ? el('small', {}, x.nota) : null)),
      el('div', { class: 'din-trilha', 'aria-hidden': 'true' }, el('div', { class: 'din-enche', style: 'width:' + Math.max(2, Math.round(x.valor / maiorEntrada * 100)) + '%' }))))
      : [vazio(entradas ? 'Nenhuma entrada neste mês.' : 'Sem o detalhe das entradas agora.')]));
  const cats = t && Array.isArray(t.categorias) ? t.categorias.slice(0, 5) : [];
  const escala = Math.max(1, ...cats.map((x) => Number(x.total) || 0), ...cats.map((x) => Number(x.teto) || 0));
  const gastos = blocoPn('Para onde foi' + mesNome, m && numeroDisponivel(m.saiu) ? reais(m.saiu) : '', verTudo('dinheiro/extrato', 'Ver todas ›'),
    ...(cats.length ? cats.map((x) => {
      const passou = numeroDisponivel(x.teto) && x.total > x.teto;
      return linhaCategoria(() => abrirCategoria(x, m), 'Ver movimentações de ' + x.nome + ', ' + reais(x.total),
        el('div', { class: 'din-cat-linha' }, el('span', { class: 'din-cat-nome' }, maiuscula(x.nome), passou ? selo('passou do teto', 'ruim') : null),
          el('span', { class: 'din-cat-valor' }, reais(x.total), el('small', {}, numeroDisponivel(x.teto) ? 'teto ' + reais(x.teto) : 'sem teto'))),
        el('div', { class: 'din-trilha', 'aria-hidden': 'true' }, el('div', { class: 'din-enche' + (passou ? ' passou' : ''), style: 'width:' + Math.max(2, Math.round((Number(x.total) || 0) / escala * 100)) + '%' }),
          numeroDisponivel(x.teto) ? el('div', { class: 'din-teto', style: 'left:' + Math.round(x.teto / escala * 100) + '%' }) : null));
    }) : [vazio(t ? 'Nenhum gasto com categoria neste mês.' : 'Sem leitura dos gastos agora.')]), linhaSemCategoria(d));
  const prox = c && c.proximo && Array.isArray(c.proximo.contas) && c.proximo.contas.length ? c.proximo : null, proj = d.dia && d.dia.projecao;
  const janeiro = prox ? blocoPn('Próximo mês', '', null, linhaItem({ nome: maiuscula(nomeMes(prox.mes)) + ': ' + quantidade(prox.contas.length, 'conta', 'contas') + (numeroDisponivel(prox.total) ? ' · ' + reais(prox.total) : ''),
    apoio: proj && numeroDisponivel(proj.doMes) ? (proj.doMes < 0 ? 'Se nada mudar, vai faltar ' : 'Se nada mudar, deve sobrar ') + reais(Math.abs(proj.doMes)) : 'Previsão ainda sem leitura do banco',
    acao: el('button', { type: 'button', class: 'btn-link', onclick: () => abrirJanelaDetalhe({ titulo: 'Próximo mês: ' + maiuscula(nomeMes(prox.mes)), apoio: 'Previsão: muda quando entram contas e faturas novas.', corpo: telaProjecao(proj) }) }, 'Ver ' + nomeMes(prox.mes) + ' ›') })) : null;
  return [hero, fecha, el('div', { class: 'din-colunas' }, el('div', { class: 'din-coluna' }, veio, falta), gastos), janeiro,
    blocoDin('orcamento', 'Orçamento da casa', orcamentoDaCasa(d)), blocoDin('economia', 'Economia das compras', economiaDaCasa(d))];
}
function linhaFalta(x, c) {
  const cheia = c && Array.isArray(c.aPagar) ? c.aPagar.find((l) => l.n === x.n) : null;
  const origem = cheia && ORIGEM_CONTA[cheia.origem] ? ' · ' + ORIGEM_CONTA[cheia.origem] : x.fixo ? ' · fixa' : '';
  return linhaItem({ nome: acentuar(x.nome), apoio: 'vence ' + diaMes(x.vence) + origem, valor: numeroDisponivel(x.valor) ? reais(x.valor) : 'sem valor', href: 'dinheiro/contas/' + x.n,
    acao: botaoPequeno('Paguei', { acao: 'pagar', id: x.n }, { classe: 'btn-principal', rotuloLongo: 'Marcar como paga: ' + x.nome }) });
}

// ----- Contas -----
/** ⋯ de uma conta: abrir, "vem no cartão" e apagar (o que apaga pede confirmação). */
function abrirOpcoesConta(l, c) {
  const nome = acentuar(l.nome), rec = l.recorrencia;
  const abrir = atalho('dinheiro/contas/' + l.n, 'Abrir a conta', 'btn-secundario');
  abrir.addEventListener('click', fecharJanela);
  const acoes = [abrir,
    c && c.cartoes && !l.pago ? botao('Vem no cartão', { acao: 'noCartao', nome: l.nome, vai: true }, { classe: 'btn-secundario', rotuloLongo: nome + ' vem no cartão', pergunta: nome + ' já vem na fatura do cartão? Ela sai da lista de contas para não contar duas vezes.', aoDar: fecharJanela }) : null,
    rec && !rec.protegida && !l.pago ? botao('Apagar esta conta', { acao: 'apagarConta', id: l.n }, { classe: 'btn-perigo', rotuloLongo: 'Apagar: ' + l.nome, pergunta: 'Apagar ' + nome + '? Só esta ocorrência, se ainda não estiver paga.', aoDar: fecharJanela }) : null].filter(Boolean);
  return abrirJanelaDetalhe({ titulo: nome, valor: numeroDisponivel(l.valor) ? reais(l.valor) : '', apoio: 'vence ' + diaMes(l.data || l.vence) + (rec ? ' · ' + rotuloRecorrencia(rec) : ''), acoes });
}
function linhaContaDin(l, c, { rotulo = 'Paguei', acao = 'pagar' } = {}) {
  const origem = ORIGEM_CONTA[l.origem] ? ' · ' + ORIGEM_CONTA[l.origem] : l.fixo ? ' · fixa' : '';
  const no = linhaItem({ nome: acentuar(l.nome), apoio: 'vence ' + diaMes(l.data || l.vence) + origem, valor: numeroDisponivel(l.valor) ? reais(l.valor) : 'sem valor', href: 'dinheiro/contas/' + l.n,
    acao: [botaoPequeno(rotulo, { acao, id: l.n }, { classe: 'btn-principal', rotuloLongo: (acao === 'pagar' && rotulo === 'Paguei' ? 'Marcar como paga: ' : 'Marcar como recebida: ') + l.nome }),
      el('button', { type: 'button', class: 'btn-link din-mais', 'aria-label': 'Mais opções de ' + l.nome, onclick: () => abrirOpcoesConta(l, c) }, '⋯')] });
  no.classList.add('din-linha-conta'); no.setAttribute('data-termo', [l.nome, l.data || l.vence].filter(Boolean).join(' '));
  return no;
}
function janelaNovaConta() {
  return abrirJanelaDetalhe({ titulo: 'Nova conta', apoio: 'Conta a pagar ou dinheiro que entra', corpo: formConta(fecharJanela) });
}
/** Contas: A pagar (próximos 30 dias), Pagas e Meses anteriores; cartões e faturas ficam recolhidos embaixo. */
function desenharDinheiroContas(d, { apelido = '' } = {}) {
  abrirBlocoPeloApelido('din-cartoes', ['cartoes'], apelido);
  const t = totaisDinheiro(d), c = d.dia && d.dia.contas, fp = t && t.faltaPagar;
  if (!c) return [vazio('Ainda não li as contas. Tente em alguns minutos.')];
  const visao = ['pagar', 'pagas', 'anteriores'].includes(rascunhos.get('din-contas-visao')) ? rascunhos.get('din-contas-visao') : 'pagar';
  const aPagar = fp && Array.isArray(fp.contas) ? fp.contas : (c.aPagar || []).map((l) => ({ ...l, vence: l.data }));
  const feitas = Array.isArray(c.feitas) ? c.feitas : [];
  const opcao = (chave, rotulo) => el('button', { type: 'button', class: chave === visao ? 'on' : '', 'aria-pressed': String(chave === visao), onclick: () => { rascunhos.set('din-contas-visao', chave); forcarTela(); desenhar(); } }, rotulo);
  const topo = el('div', { class: 'din-contas-topo' },
    el('div', { class: 'din-seg' }, opcao('pagar', 'A pagar · ' + (fp ? fp.quantidade : aPagar.length)), opcao('pagas', 'Pagas · ' + feitas.length), opcao('anteriores', 'Meses anteriores')),
    el('button', { type: 'button', class: 'btn-principal', onclick: janelaNovaConta }, '+ Nova conta'));
  const filtrar = (area, campoBusca) => campoBusca.addEventListener('input', () => {
    for (const no of area.querySelectorAll('.din-linha-conta')) no.hidden = !combinaBusca(no.getAttribute('data-termo') || '', campoBusca.value || '');
  });
  const o = [topo];
  if (visao === 'pagar') {
    const hoje = new Date(), iso = (x) => x.getFullYear() + '-' + doisDigitos(x.getMonth() + 1) + '-' + doisDigitos(x.getDate());
    const hojeIso = iso(hoje), limite = iso(new Date(hoje.getTime() + 10 * 86400000));
    const grupos = [['Atrasadas', aPagar.filter((x) => x.vence < hojeIso)], ['Vence até ' + diaMes(limite), aPagar.filter((x) => x.vence >= hojeIso && x.vence <= limite)],
      ['Depois' + (fp && fp.ate ? ', até ' + diaMes(fp.ate) : ''), aPagar.filter((x) => x.vence > limite)]].filter(([, l]) => l.length);
    const busca = campo('din-contas-busca', 'input', { type: 'search', placeholder: 'Buscar conta', autocomplete: 'off', 'aria-label': 'Buscar conta' });
    const area = el('div', { class: 'din-contas-lista' }, grupos.length ? grupos.map(([titulo, l]) => blocoPn(titulo, quantidade(l.length, 'conta', 'contas'), null, ...l.map((x) => linhaContaDin({ ...(c.aPagar || []).find((y) => y.n === x.n), ...x }, c)))) : [vazio('Nenhuma conta para os próximos 30 dias.')]);
    filtrar(area, busca);
    o.push(busca, area);
    if (fp) o.push(el('p', { class: 'din-rodape' }, 'Total a pagar ' + rotuloAte(fp) + ': ', el('strong', {}, reaisOuNada(fp.total)), ' · o mesmo número de Hoje e de Dinheiro › Mês'));
    if (c.atrasadas && c.atrasadas.length) o.push(blocoDin('antigas', 'Antigas sem marcação (' + c.atrasadas.length + ')', el('p', { class: 'suave' }, 'Ficam fora do total acima. Marque as que já pagou.'), c.atrasadas.map((l) => linhaContaDin(l, c))));
    if (Array.isArray(c.aReceber) && c.aReceber.length) o.push(blocoPn('A receber', '', null, ...c.aReceber.map((l) => linhaContaDin(l, c, { rotulo: 'Recebi' }))));
    if (c.podeCopiar) o.push(botao('Repetir as contas do mês passado (' + c.podeCopiar + ')', { acao: 'copiarMes' }, { classe: 'btn-secundario', pergunta: 'Copiar as contas do mês passado para este mês?' }));
  } else if (visao === 'pagas') {
    const pago = c.totaisFeitas && c.totaisFeitas.pagas;
    const faturas = (pago && pago.faturasPagas && pago.faturasPagas.itens) || [];
    o.push(blocoPn('Pagas e recebidas', pago && numeroDisponivel(pago.total) ? 'pago ' + reais(pago.total) : '', null,
      ...(feitas.length || faturas.length ? [...feitas.map((l) => linhaItem({ nome: acentuar(l.nome), apoio: quandoFoi(l), href: 'dinheiro/contas/' + l.n, valor: numeroDisponivel(l.valorBanco ?? l.valor) ? (l.tipo === 'entrada' ? '+ ' : '− ') + reais(l.valorBanco ?? l.valor) : 'sem valor',
        acao: l.doBanco && l.pago ? selo('✓ no banco', 'ok') : botaoPequeno('Desfazer', { acao: 'naoPagar', id: l.n }, { classe: 'btn-link', rotuloLongo: 'Desfazer: ' + l.nome, pergunta: 'Desfazer a baixa de ' + acentuar(l.nome) + '? A conta volta para "a pagar".' }) })),
        ...faturas.map((f) => linhaItem({ nome: 'Fatura paga' + (f.conta ? ' · ' + f.conta : ''), apoio: [f.data ? diaMes(f.data) : '', f.descricao || ''].filter(Boolean).join(' · '), valor: '− ' + reais(Math.abs(Number(f.valor) || 0)), selo: selo('✓ no banco', 'ok') }))] : [vazio('Nenhuma conta paga neste mês.')])));
  } else o.push(c.anteriores && c.anteriores.length ? conferirMeses(c) : vazio('Nenhum mês anterior para conferir.'));
  if (c.cartoes) o.push(blocoDin('cartoes', 'Cartões e faturas', blocoCartoesDoMes(d)));
  const casa = d.dia && d.dia.contasCasa;
  if (casa && ((casa.faltando || []).length + (casa.recebidas || []).length)) o.push(blocoDin('faturas-casa', 'Faturas da casa (pedir e acompanhar)', faturasDaCasa(casa)));
  return o;
}

// ----- Extrato -----
/** Extrato: a fila "Classificar" no topo e um extrato só; gastos anotados (com filtros) e banco mês a mês ficam recolhidos. */
function desenharDinheiroExtrato(d, { apelido = '' } = {}) {
  for (const [chave, apelidos] of [['gastos', ['gastos']], ['banco', ['banco']]]) abrirBlocoPeloApelido('din-' + chave, apelidos, apelido);
  const t = totaisDinheiro(d), sem = t && t.semCategoria, fila = filaClassificar(d);
  retomarClassificar(d);
  const faixa = sem && sem.quantidade > 0 ? blocoPn('A classificar', '', null, linhaItem({ nome: quantidade(sem.quantidade, 'gasto sem categoria', 'gastos sem categoria') + ' · ' + reaisOuNada(sem.total),
    apoio: 'Um por vez: o robô sugere a categoria, e você confirma ou troca', acao: fila.length ? botaoClassificar(d, 'Classificar agora', 'btn-principal') : null })) : null;
  const resumo = t && t.mes ? el('p', { class: 'din-rodape' }, (t.mes.rotulo ? maiuscula(t.mes.rotulo) + ': ' : '') + 'entrou ', numeroDisponivel(t.mes.entrou) ? mov(t.mes.entrou) : 'Não disponível', ' · saiu ', numeroDisponivel(t.mes.saiu) ? mov(-t.mes.saiu) : 'Não disponível') : null;
  return [faixa, resumo, el('div', { class: 'din-extrato' }, abaExtrato()),
    blocoDin('gastos', 'Gastos anotados (com filtros)', blocoGastosDoMes(d), blocoGastosPorCategoria(d), blocoOutrosGastos(d, false)),
    blocoDin('banco', 'Banco, mês a mês', d.banco && d.banco.conectado ? blocoBanco(d.banco) : vazio('Banco não conectado agora.'))];
}

// ----- Longo prazo -----
/** Longo prazo: financiamento da casa, compras parceladas e reservas. As fontes dos dados ficam uma vez só, recolhidas, no fim. */
function desenharDinheiroLongoPrazo(d, { apelido = '' } = {}) {
  abrirBlocoPeloApelido('din-financiamentos', ['financiamentos'], apelido);
  abrirBlocoPeloApelido('din-projecao', ['projecao'], apelido);
  const c = d.dia && d.dia.contas, v = d.dia && d.dia.livre;
  const fins = Array.isArray(c && c.financiamentos) && c.financiamentos.length ? c.financiamentos : (c && c.cartoes && c.cartoes.casa ? [c.cartoes.casa] : c && c.casa ? [c.casa] : []);
  const cartaoFin = (f) => {
    const prog = numeroDisponivel(f.pagas) && numeroDisponivel(f.total) && f.total > 0;
    const faltam = prog ? (numeroDisponivel(f.aVencer) ? f.aVencer : Math.max(0, f.total - f.pagas)) : null;
    const anos = faltam === null ? '' : Math.floor(faltam / 12) + ' anos' + (faltam % 12 ? ' e ' + (faltam % 12) + ' meses' : '');
    const paga = f.paga != null ? f.paga : (f.estadoPagamento === 'pago' ? true : f.estadoPagamento === 'aberto' ? false : null);
    return el('section', { class: 'din-pn-bloco din-financiamento', 'aria-label': 'Financiamento da casa' },
      el('div', { class: 'din-pn-cab' }, el('h3', {}, fins.length > 1 && f.nome ? acentuar(f.nome) : 'Financiamento da casa'), verTudo('dinheiro/extrato', 'Ver no extrato ›')),
      el('div', { class: 'din-fin-corpo' }, el('div', { class: 'suave' }, 'Quanto falta pagar'), el('div', { class: 'din-fin-valor' }, reaisOuNada(f.saldoDevedor)),
        prog ? [el('div', { class: 'din-trilha din-trilha-grossa', 'aria-hidden': 'true' }, el('div', { class: 'din-enche', style: 'width:' + Math.max(1, Math.round(Math.min(f.pagas, f.total) / f.total * 100)) + '%' })),
          el('div', { class: 'din-fin-prog suave' }, el('span', {}, quantidade(f.pagas, 'parcela paga', 'parcelas pagas')), el('span', {}, el('b', {}, 'Faltam ' + faltam + ' de ' + f.total), ' · cerca de ' + anos))] : null),
      numeroDisponivel(f.valor) ? linhaItem({ nome: 'Prestação do mês', apoio: paga === null ? 'situação ainda sem leitura' : '', valor: reais(f.valor), selo: paga === null ? null : selo(paga ? '✓ Paga' : 'Em aberto', paga ? 'ok' : 'aviso') }) : null);
  };
  const parcelas = (c && c.cartoes && c.cartoes.parcelas) || [];
  const reservas = v && Array.isArray(v.guardados) ? v.guardados : [];
  return [
    ...(fins.length ? fins.map(cartaoFin) : [blocoPn('Financiamento da casa', '', null, vazio('Nenhum financiamento na leitura atual. Isso não significa que não haja dívidas.'))]),
    blocoPn('Compras parceladas', parcelas.length ? quantidade(parcelas.length, 'compra', 'compras') : '', parcelas.length ? null : verTudo('dinheiro/cartoes', 'Ver cartões ›'),
      ...(parcelas.length ? parcelas.map((p) => linhaItem({ nome: acentuar(p.nome) + (p.cartao ? ' · ' + p.cartao : ''), apoio: 'parcela ' + (p.numero || '?') + ' de ' + (p.total || '?') + (numeroDisponivel(p.resta) ? ' · faltam ' + reais(p.resta) : ''), valor: reaisOuNada(Number(p.valor)) + ' por mês' })) : [vazio('Nenhuma compra parcelada agora.')])),
    blocoPn('Reservas', v && numeroDisponivel(v.guardado) ? reais(v.guardado) : '', null,
      ...(reservas.length ? reservas.map((r) => linhaItem({ nome: acentuar(r.nome), valor: reaisOuNada(r.valor) })) : [vazio(v && numeroDisponivel(v.guardado) && v.guardado > 0.05 ? 'Dinheiro guardado em reservas.' : 'Nada guardado ainda.')])),
    fins.length ? blocoDin('financiamentos', 'Detalhes do contrato', [telaFinanciamentos(d)].flat().slice(0, -1)) : null,
    blocoDin('projecao', 'Próximo mês, em detalhe', telaProjecao(d.dia && d.dia.projecao)),
    blocoFontesBanco(d), fontesFinanceiras(d),
  ];
}

/** Cabeçalho, sub-abas e a tela da sub-aba pedida. */
function telaDinheiro(d, parte, apelido) {
  const mes = d.resumo && d.resumo.mes ? maiuscula(nomeMes(d.resumo.mes)) + ' de ' + d.resumo.mes.slice(0, 4) : '';
  const t = totaisDinheiro(d), qtd = t && t.faltaPagar ? t.faltaPagar.quantidade : 0;
  const sub = subAbaPublica('dinheiro', parte, '', apelido);
  const nav = subsecoes('dinheiro', sub, TELAS_DINHEIRO.map(([k, n]) => (k === 'contas' ? [k, n, qtd] : [k, n])));
  nav.classList.add('din-nav'); nav.setAttribute('aria-label', 'Telas do Dinheiro');
  const funcoes = { mes: desenharDinheiroMes, contas: desenharDinheiroContas, extrato: desenharDinheiroExtrato, 'longo-prazo': desenharDinheiroLongoPrazo };
  const tela = (funcoes[sub] || desenharDinheiroMes)(d, { apelido });
  return [cabecalho('Dinheiro', mes), el('div', { class: 'dinheiro-painel din-tela' }, nav, tela)];
}
