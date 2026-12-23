'use strict';
// ---------- Dinheiro ----------
/** Regra do dono: entrada e positivo em verde com +, saída e negativo em vermelho com −. Sempre com o sinal, nunca só a cor. */
const mov = (v, cl = 'valor') => el('span', { class: cl + (v > 0.004 ? ' entra' : v < -0.004 ? ' sai' : '') }, (v > 0.004 ? '+ ' : v < -0.004 ? '− ' : '') + reais(Math.abs(v)));
function formConta(aposCriar = null) {
  const n = campo('conta-nome', 'input', { name: 'nome', placeholder: 'Ex.: Luz' }), v = campo('conta-valor', 'input', { name: 'valor', inputmode: 'decimal', placeholder: '150,00' });
  const dia = campo('conta-dia', 'input', { name: 'dia', inputmode: 'numeric', placeholder: '10' }), rep = campo('conta-repete', 'input', { type: 'checkbox', name: 'rep' });
  const pegar = (tipo) => () => ({ acao: 'novaConta', tipo, nome: n.value, valor: v.value, dia: dia.value.trim(), repete: rep.checked });
  const limpar = () => { limparCampos(n, v, dia); if (aposCriar) aposCriar(); };
  return el('div', { class: 'cartao' }, el('label', {}, 'Nome', n), el('div', { class: 'campos' }, el('label', {}, 'Valor (R$)', v), el('label', {}, 'Dia do vencimento', dia)),
    el('label', { class: 'marca' }, rep, 'Repetir todo mês'),
    el('p', { class: 'suave' }, 'Para parcelar, crie a despesa e configure a parcela atual e o total na tela da conta.'),
    el('div', { class: 'botoes' }, botao('Despesa (conta a pagar)', pegar('despesa'), { classe: 'on', aoDar: limpar }), botao('Receita (dinheiro que entra)', pegar('entrada'), { aoDar: limpar })));
}
/** Cada cartão com o que se paga na fatura (compras + parcelas + fechada em aberto) e a conta que dá esse valor. */
function blocoCartoes(k) {
  const dm = diaMes, mesAno = (m) => m.slice(5) + '/' + m.slice(0, 4);
  const suave = (t, cl) => el('div', { class: cl || 'suave' }, t);
  const dinheiro = (valor) => (valor === null ? el('span', { class: 'suave' }, 'a conferir') : Number(valor) < 0 ? el('span', { class: 'valor entra' }, 'crédito de ' + reais(-Number(valor))) : mov(-(Number(valor) || 0)));
  const linha = (nome, valor, ...sub) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, nome), dinheiro(valor)), ...sub);
  const compras = (c) => {
    if (!c.compras || !(c.compras.length || c.ajuste)) return null;
    const conf = c.conferencia || {}, pagAnt = Number(conf.pagamentoAntecipado) || 0, naoDet = conf.comprasNaoDetalhadas == null ? null : Number(conf.comprasNaoDetalhadas);
    const faltam = Number.isFinite(naoDet) ? naoDet : Number(c.ajuste) || 0;
    const ln = (nome, valor, sub) => el('div', { class: 'linha gasto' }, el('span', {}, nome, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null),
      Number(valor) < 0 ? el('span', { class: 'valor entra' }, '+ ' + reais(-Number(valor))) : mov(-(Number(valor) || 0)));
    const vistos = Array.isArray(conf.pagamentosAntecipados) ? conf.pagamentosAntecipados : [], miudo = 'Diferença de centavos';
    const pagos = vistos.length ? vistos.map((p) => ln('Pagamento antecipado já abatido no total', -p.valor, dm(p.data) + (p.origem === 'cartao' ? ' · visto no cartão' : ' · visto no extrato do banco')))
      : [ln('Pagamento antecipado já abatido no total', -pagAnt, 'visto no extrato do banco')];
    const ajuste = pagAnt > 0 && faltam > -1
      ? [...pagos, Math.abs(faltam) >= 0.005 ? ln(faltam < 1 ? miudo : 'Compras que o provedor não detalhou', faltam) : null]
      : [c.ajuste ? ln(Math.abs(c.ajuste) < 1 ? miudo : 'Valor não conciliado (sem causa comprovada)', c.ajuste) : null];
    return dobra('cartao-' + c.nome, c.compras.length ? 'Ver ' + (c.compras.length === 1 ? 'a compra' : 'as ' + c.compras.length + ' compras') : 'Ver de onde vem',
      ...c.compras.map((x) => ln(x.nome, x.valor, dm(x.data) + (x.cat ? ' · ' + x.cat : '') + (x.valor < 0 ? ' · crédito' : ''))),
      ...ajuste, ln('Total das compras', c.aVista));
  };
  // A leitura das faturas envelhece separada do extrato: mostra a hora válida, a tentativa e o motivo quando falhou.
  const leitura = (k.leituras && k.leituras.faturas) || null, em = (leitura && leitura.validaEm) || k.em || null;
  const idade = leitura && leitura.idadeMs != null ? idadeDeMs(Number(leitura.idadeMs)) : idadeDaLeitura(em);
  const quando = em ? 'Faturas lidas ' + quandoLeitura(em) + ' (' + idade + ').' : 'Ainda sem leitura das faturas do banco.';
  const o = [el('h2', {}, 'Cartões'), el('p', { class: 'suave' }, 'O que você paga em cada fatura, com as parcelas. ' + quando)];
  if (leitura && leitura.motivo) o.push(el('p', { class: 'aviso' }, 'A última leitura das faturas falhou' + (leitura.tentativaEm ? ' ' + quandoLeitura(leitura.tentativaEm) : '') + ': ' + leitura.motivo + '. Os números abaixo são da última leitura que deu certo.'));
  const conferir = (k.lista || []).filter((c) => c.aConferir).map((c) => c.nome), total = Number.isFinite(k.totalDevido) ? k.totalDevido : null, nenhumCerto = conferir.length > 0 && conferir.length === (k.lista || []).length;
  const ciclos = k.ciclos || {};
  const aberta = Number(ciclos.aberta && ciclos.aberta.valor) || Number(k.totalAVista) || 0;
  const fechada = Number(ciclos.fechada && ciclos.fechada.valor) || Number(k.totalFechadas) || 0;
  const parcelasMes = Number(ciclos.parcelas && ciclos.parcelas.valor) || Number(k.totalParcelas) || 0;
  o.push(el('div', { class: 'cartao cartoes-totais' }, el('div', { class: 'suave' }, 'Total das faturas'), total === null || nenhumCerto ? el('span', { class: 'g livre din-sem-valor' }, 'a conferir') : mov(-total, 'g livre'),
    conferir.length ? el('p', { class: 'aviso' }, 'Incompleto: falta conferir ' + conferir.join(', ') + '.') : null,
    el('div', { class: 'linha suave cartoes-ciclos' }, el('span', {}, 'Compras ' + reais(aberta)), el('span', {}, 'Parcelas ' + reais(parcelasMes)),
      fechada ? el('span', {}, 'Fechada em aberto ' + reais(fechada)) : null)));
  const cartoes = (k.lista || []).map((c) => {
    const datas = [c.fecha ? 'fecha ' + dm(c.fecha) : '', c.vence ? 'vence ' + dm(c.vence) : ''].filter(Boolean).join(' · ');
    const f = c.fechada;
    const fech = f ? suave(f.falta
      ? 'Fatura fechada: falta ' + reais(f.falta) + (Math.abs(Number(f.total) - Number(f.falta)) >= 0.005 ? ' de ' + reais(f.total) : '') + (f.pago ? ', pago ' + reais(f.pago) : '') + (f.fecha ? ', fechou ' + dm(f.fecha) : '') + (f.vence ? ', vence ' + dm(f.vence) : '')
      : 'Fatura de ' + (f.vence ? dm(f.vence) : '?') + ' já paga (' + reais(f.total) + ')', f.falta ? 'aviso' : 'suave') : null;
    const conf = c.conferencia;
    const sem = conf ? Number(conf.diferenca) || 0 : 0;
    const pagAnt = conf ? Number(conf.pagamentoAntecipado) || 0 : 0;
    const naoDet = conf && conf.comprasNaoDetalhadas != null ? Number(conf.comprasNaoDetalhadas) : null;
    // com pagamento visto, o que falta explicar é só o que o banco não enviou; centavos soltos não viram alerta
    const comAntecipado = pagAnt > 0 && Number.isFinite(naoDet) && naoDet > -1, resto = comAntecipado ? naoDet : sem;
    // FIN11: só é "informado pelo banco" quando o provedor mandou o total; derivado do saldo é cálculo da Ponte (estimado)
    const totalDoBanco = conf && conf.origem === 'explicito' ? 'o total informado pelo banco' : 'o total calculado pela Ponte a partir do saldo do cartão (estimado, o banco não informou)';
    const contaFeita = 'compras listadas ' + reais(conf ? conf.somaCompras : 0) + (comAntecipado && naoDet >= 1 ? ' + não enviadas ' + reais(naoDet) : '') + (comAntecipado ? ' − ' + reais(pagAnt) + ' de pagamento antecipado do cartão, abatido no total' : '');
    const dif = !conf || conf.bate !== false ? null : Math.abs(resto) < 1
      ? suave('Conferido: ' + contaFeita + '.' + (Math.abs(resto) >= 0.005 ? ' Sobra ' + reais(Math.abs(resto)) + ' de diferença, que o banco não detalha.' : ''))
      : el('p', { class: 'aviso' }, comAntecipado
        ? 'O banco não enviou ' + reais(naoDet) + ' em compras desta fatura. A conta: ' + contaFeita + ' = ' + reais(conf.faturaAberta) + ' (pelo saldo do cartão). Veja as que faltam no app do cartão.'
        : sem > 0
          ? 'Valor não conciliado: ' + totalDoBanco + ' é ' + reais(conf.faturaAberta) + ' e as compras listadas somam ' + reais(conf.somaCompras) + '. Faltam ' + reais(sem) + ' sem compra detalhada; confira na fatura, não trate como gasto confirmado.'
          : 'Valor não conciliado: as compras listadas somam ' + reais(conf.somaCompras) + ', mas ' + totalDoBanco.replace(/^o total informado pelo banco$/, 'o total informado') + ' é ' + reais(conf.faturaAberta) + '. A diferença de ' + reais(-sem) + ' não tem causa comprovada (não é pagamento nem estorno confirmado).');
    const qtdParcelas = Number(c.ciclos && c.ciclos.parcelas && c.ciclos.parcelas.quantidade) || 0;
    const q = c.contaFatura, credito = (v) => (v < 0 ? 'crédito de ' + reais(-v) : reais(v));
    const conta = q && q.compras !== null ? suave(['Compras ' + credito(q.compras), 'parcelas ' + reais(q.parcelas), q.fechada ? 'fechada em aberto ' + reais(q.fechada) : ''].filter(Boolean).join(' + ') + ' = ' + credito(q.total), 'suave din-conta-fatura')
      : c.aConferir ? el('p', { class: 'aviso' }, 'A conferir: o banco não comprovou o valor desta fatura.') : null;
    return linha(c.nome, c.aConferir || !Number.isFinite(c.valorFatura) ? null : c.valorFatura, datas ? suave(datas) : null, conta, fech, dif, qtdParcelas ? suave(quantidade(qtdParcelas, 'compra parcelada', 'compras parceladas')) : null, compras(c));
  });
  o.push(cartoes.length ? lista(cartoes) : vazio('Nenhum cartão lido do banco agora.'));
  const itens = (k.parcelas || []).map((p) => linha(p.nome, p.valor, suave('Parcela ' + (p.numero || '?') + ' de ' + (p.total || '?') + ' · ' + (p.cartao || 'Cartão')), suave('Faltam ' + reais(p.resta || 0) + (p.fim ? ', termina em ' + mesAno(p.fim) : ''))));
  o.push(el('h2', {}, 'Compras parceladas'), el('p', { class: 'suave' }, itens.length ? 'Parcelas deste ciclo: ' + reais(parcelasMes) + '. Compra parcelada nova entra aqui sozinha. Elas já estão dentro das faturas acima.' : 'Nenhuma agora. Compra parcelada nova entra aqui sozinha.'));
  if (itens.length) o.push(lista(itens));
  // Contas anotadas que caem no cartão: a lista de nomes continua, mas o detalhe mostra valor, dia e origem.
  const detalhes = Array.isArray(k.foraDaListaDetalhe) && k.foraDaListaDetalhe.length ? k.foraDaListaDetalhe : (k.foraDaLista || []).map((nome) => ({ nome }));
  if (detalhes.length) {
    const porNome = new Map();
    for (const x of detalhes) {
      if (!x || !x.nome) continue;
      const e = porNome.get(x.nome) || { nome: x.nome, total: 0, datas: [], origem: '' };
      e.total += Number(x.valor) || 0;
      if (x.data) e.datas.push(dm(x.data));
      if (x.origem) e.origem = x.origem;
      porNome.set(x.nome, e);
    }
    if (porNome.size) o.push(dobra('nocartao', 'Contas que já vêm no cartão (' + porNome.size + ')',
      el('p', { class: 'suave' }, 'Estas contas continuam anotadas, mas o valor já está na fatura do cartão: não entram duas vezes.'),
      lista([...porNome.values()].map((x) => el('div', { class: 'item linha' },
        el('div', {}, el('div', { class: 'nome' }, x.nome), el('div', { class: 'suave' }, [x.total ? reais(x.total) : '', x.datas.length ? 'dia ' + x.datas.join(', ') : '', ORIGEM_CONTA[x.origem] || ''].filter(Boolean).join(' · '))),
        botao('Voltar para as contas', { acao: 'noCartao', nome: x.nome, vai: false }, { classe: 'leve', rotuloLongo: 'Voltar ' + x.nome + ' para as contas' }))))));
  }
  return o;
}
// ---------- banco em gráficos ----------
let mesBanco = null;
const COR_BANCO = { nubank: 'b1', infinitepay: 'b2', pagseguro: 'b3' }; // a cor é do banco, não da posição
const corBanco = (nome) => COR_BANCO[nome.toLowerCase().replace(/[^a-z]/g, '')] || 'b4';
const curto = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(v).toLocaleString('pt-BR'));
/** Colunas por mês. Tocar numa coluna escolhe o mês mostrado embaixo. series(m) = [{ nome, cor, valor }]. */
function colunas({ titulo, nota, meses, series, empilha, topo, todos = false, rotulo = null }) {
  const visivel = (x) => todos || Math.abs(x.valor) >= 0.005;
  const ALT = 132, max = Math.max(1, ...meses.map((m) => (empilha ? series(m).reduce((s, x) => s + Math.max(0, x.valor), 0) : Math.max(...series(m).map((x) => Math.abs(x.valor))))));
  const nomes = new Map(meses.flatMap((m) => series(m).filter(visivel).map((x) => [x.nome, x.cor])));
  return el('figure', { class: 'grafico' }, el('figcaption', {}, el('strong', {}, titulo), nota ? el('span', { class: 'suave' }, nota) : null),
    nomes.size > 1 ? el('div', { class: 'legenda' }, [...nomes].filter(([n]) => !(n.endsWith(' (sem leitura)') && nomes.has(n.replace(' (sem leitura)', '')))).map(([n, cor]) => el('span', {}, el('i', { class: cor }), n))) : null,
    el('div', { class: 'colunas' }, meses.map((m) => {
      const s = series(m), dica = maiuscula(nomeMes(m.mes)) + (rotulo ? rotulo(m) : '') + ': ' + s.filter(visivel).map((x) => x.nome + ' ' + (x.texto || reais(x.valor))).join(', ');
      return el('button', { type: 'button', class: 'coluna', title: dica, 'aria-label': dica, 'aria-pressed': String(m.mes === mesBanco), 'data-foco': titulo + m.mes, onclick: () => { mesBanco = m.mes; telaAtual = ''; desenhar(); } },
        topo ? el('span', { class: 'topo-coluna' }, topo(m)) : null,
        el('span', { class: empilha ? 'pilha' : 'par', style: 'height:' + ALT + 'px' }, (empilha ? [...s].reverse() : s).filter((x) => empilha ? x.valor >= 0.01 : visivel(x)).map((x) => el('i', { class: x.cor + (x.valor < -0.004 ? ' negativo' : ''), style: 'height:' + Math.max(2, Math.round(Math.abs(x.valor) / max * (ALT - 4))) + 'px' }))),
        el('span', { class: 'rotulo' }, nomeMes(m.mes).slice(0, 3)));
    })));
}
/** Por que o banco não virou barra no mês: sem histórico, rendimento não informado, zerado ou negativo. Nunca "R$ 0,00" sem explicar. */
const semBarraTexto = (k) => k.semDados || k.estado === 'sem_dado' ? k.nome + ' sem histórico (nenhum lançamento lido deste banco até este mês)'
  : k.estado === 'parcial' || k.contaEstado === 'parcial' ? k.nome + ' com leitura parcial (saldo da conta não informado)'
  : k.estado === 'negativo' || k.total < -0.004 ? k.nome + ' fechou o mês negativo: ' + reais(k.total) + (k.aproximado ? ' (aproximado)' : '')
  : k.guardadoSemDado && Math.abs(k.total) < 1 ? k.nome + ' ' + reais(k.conta) + ' em conta; o rendimento o banco não informa'
  : Math.abs(k.total) < 0.01 ? k.nome + ' fechou o mês com R$ 0,00 em conta' + (k.movimentos ? ' (' + quantidade(k.movimentos, 'lançamento', 'lançamentos') + ' no mês)' : '')
  : k.nome + ' ' + reais(k.total);
/** Texto do saldo do mês (FIN06): conta e reservas separadas; mês sem histórico nunca vira R$ 0,00; o corrente é "até agora". */
const saldoDoMesTexto = (s) => {
  const v = (x) => (s.semHistorico || x === null || x === undefined ? 'sem histórico' : reais(x));
  return { emConta: s.semHistorico || s.emConta == null ? 'sem histórico' : reais(s.emConta) + (s.emContaParcial ? ' (parcial: só os bancos com histórico)' : ''), reservas: v(s.reservas), rotulo: s.atual ? ' (até agora)' : '' };
};
function blocoBanco(b) {
  const o = [el('h2', {}, 'No banco, mês a mês')];
  if (b.carregando) return [...o, esqueletoLista('Lendo o banco…', 4)];
  if (b.erro) return [...o, el('div', { class: 'din-pn-bloco din-falha', role: 'alert' }, el('p', {}, 'Não consegui ler o banco agora.'), el('button', { type: 'button', class: 'btn-secundario', onclick: () => carregar() }, 'Tentar de novo'))];
  const ms = Array.isArray(b.meses) ? b.meses : []; if (!ms.length) return [...o,vazio('Nenhum período bancário disponível na última leitura.')];
  const notas = [];
  if (b.parcial?.length) notas.push(el('p', { class: 'aviso' }, 'Histórico parcial. ' + b.parcial.map((p) => contaOuCartao(p.banco).replace(/^Débito /, '') + ' só tem lançamentos a partir de ' + p.desde.split('-').reverse().join('/')).join('; ') + '. Antes disso, os meses não incluem essa conta.'));
  if (!ms.some((m) => m.mes === mesBanco)) mesBanco = ms[ms.length - 1].mes;
  const x = ms.find((m) => m.mes === mesBanco), atual = x === ms[ms.length - 1], s = x.saldo;
  const graf = [];
  if (ms.every((m) => m.saldo)) {
    graf.push(colunas({ titulo: 'Saldo em conta no fim do mês', nota: 'Só a conta corrente, sem as reservas', meses: ms, empilha: true, todos: true, topo: (m) => m.saldo.semHistorico || m.saldo.emConta == null ? '—' : curto(m.saldo.emConta), series: (m) => m.saldo.bancos.map((k) => ({ nome: k.nome + (k.emConta == null && !k.semDados ? ' (sem leitura)' : ''), cor: corBanco(k.nome), valor: k.emConta == null ? 0 : k.emConta, texto: k.semDados ? 'sem histórico' : null })), rotulo: (m) => saldoDoMesTexto(m.saldo).rotulo }));
    // banco sem barra no mês (zero, negativo ou pequeno demais para a escala) é dito por escrito: o gráfico não fica parcial em silêncio
    const escala = Math.max(1, ...ms.map((m) => m.saldo.bancos.reduce((s, k) => s + Math.max(0, k.total), 0)));
    const semBarra = ms.map((m) => [m, m.saldo.bancos.filter((k) => k.total < 1 || k.total / escala * 128 < 3)]).filter(([, l]) => l.length);
    if (semBarra.length) notas.push(el('p', { class: 'suave' }, 'Nem todo banco aparece como barra (sem histórico, saldo zero, negativo ou pequeno demais para a escala). ' + semBarra.map(([m, l]) => maiuscula(nomeMes(m.mes)) + ': ' + l.map(semBarraTexto).join(', ')).join('; ') + '. O valor de cada banco está em "Saldo por banco".'));
  }
  graf.push(colunas({ titulo: 'Entrou e saiu', nota: 'Sem contar o que só passou entre as suas contas', meses: ms, series: (m) => [{ nome: 'Entrou', cor: 'entrou', valor: m.entradas }, { nome: 'Saiu', cor: 'saiu', valor: m.saidas }] }));
  o.push(el('section', { class: 'din-pn-bloco graficos din-graficos', 'aria-label': 'Últimos meses' }, graf.reverse(), el('p', { class: 'suave dica-mes' }, 'Toque em um mês para ver os números dele.')));
  const nomeM = maiuscula(nomeMes(x.mes)) + (atual ? ' (até agora)' : ''), semSaldo = !s || s.semHistorico || s.emConta == null;
  const celula = (rotulo, no) => el('div', { class: 'din-esb-celula' }, el('span', { class: 'din-esb-rotulo' }, rotulo), no);
  o.push(el('section', { class: 'din-pn-bloco', 'aria-live': 'polite', 'aria-label': nomeM }, el('div', { class: 'din-pn-cab' }, el('h3', {}, nomeM)), el('div', { class: 'din-esb' },
    celula('Entrou', mov(x.entradas, 'din-esb-valor')), celula('Saiu', mov(-x.saidas, 'din-esb-valor')),
    celula(atual ? 'Em conta hoje' : 'Em conta no fim', el('span', { class: 'din-esb-valor' }, semSaldo ? 'Não disponível' : reais(s.emConta) + (s.emContaParcial ? ' (parcial)' : '')))),
  Math.abs(x.guardou) >= 1 ? linhaItem({ nome: x.guardou > 0 ? 'Guardou (continua seu)' : 'Tirou do guardado', valor: reais(Math.abs(x.guardou)) }) : null));
  const barras = (t, l, sinal) => {
    if (!l.length) return null; const max = Math.max(1, ...l.map((g) => g.valor));
    const partes = (g) => [el('div', { class: 'din-cat-linha' }, el('span', { class: 'din-cat-nome' }, acentuar(g.nome)), el('span', { class: 'din-cat-valor' }, reais(g.valor))),
      el('div', { class: 'din-trilha', 'aria-hidden': 'true' }, el('div', { class: 'din-enche', style: 'width:' + Math.max(1, g.valor / max * 100).toFixed(1) + '%' }))];
    const abrir = (g) => abrirJanelaDetalhe({ titulo: maiuscula(g.nome), valor: reais(g.valor), apoio: (sinal < 0 ? 'Saiu em ' : 'Entrou em ') + nomeMes(x.mes), corpo: el('div', { class: 'din-movs' }, g.itens.map((y) => linhaItem({ nome: acentuar(y.nome), valor: reais(y.valor) }))) });
    return blocoPn(t, '', null, ...l.map((g) => (g.itens.length > 1 ? el('button', { type: 'button', class: 'din-cat din-cat-abre', 'aria-haspopup': 'dialog', 'aria-label': 'Ver o que forma ' + acentuar(g.nome) + ', ' + reais(g.valor), onclick: () => abrir(g) }, partes(g)) : el('div', { class: 'din-cat' }, partes(g)))));
  };
  const foi = barras('Para onde foi', x.paraOnde, -1), veio = barras('De onde veio', x.deOnde, 1);
  if (foi || veio) o.push(el('div', { class: 'din-colunas' }, foi, veio));
  o.push(blocoMais(
    s ? linhaAbre('Saldo por banco', 'Conta corrente e reservas em ' + nomeMes(x.mes), '', () => abrirJanelaDetalhe({ titulo: 'Saldo por banco', apoio: nomeM, corpo: el('div', { class: 'din-tela' }, saldoPorBanco(s, atual)) })) : null,
    x.ponte ? linhaAbre('Como o saldo mudou', 'Do começo ao fim de ' + nomeMes(x.mes), '', () => abrirJanelaDetalhe({ titulo: 'Como o saldo mudou', apoio: nomeM, corpo: el('div', { class: 'din-tela' }, pontoAPonto(x.ponte)) })) : null,
    b.assinaturas.length ? linhaAbre('Assinaturas', 'Cobranças que se repetem', String(b.assinaturas.length), () => abrirJanelaDetalhe({ titulo: 'Assinaturas', corpo: el('div', { class: 'din-movs' }, b.assinaturas.map((a) => linhaItem({ nome: acentuar(a.nome), valor: reais(a.valor) }))) })) : null,
    linhaAbre('Como calculamos', b.parcial?.length ? 'Histórico parcial: veja o que falta' : 'O que entra nestes números', '', () => abrirJanelaDetalhe({ titulo: 'Como calculamos', corpo: el('div', { class: 'din-janela' },
      el('p', { class: 'suave' }, 'Só o que passou pelo banco. Dinheiro que só trocou de conta sua não conta como entrada nem saída, e o mês atual vai até agora.'),
      x.voltou ? el('p', { class: 'suave' }, 'Trouxe de outras contas suas (não é ganho): ' + reais(x.voltou) + '.') : null, x.entreContas ? el('p', { class: 'suave' }, 'Passou entre as suas contas e não contei: ' + reais(x.entreContas) + '.') : null, notas) }))));
  return o;
}
/** Conta e reserva de cada banco no mês; o que não foi lido é dito por escrito, nunca vira zero. */
function saldoPorBanco(s, atual) {
  const texto = saldoDoMesTexto(s), linhaTotal = (r, v) => el('div', { class: 'linha gasto' }, el('span', {}, r), el('span', { class: 'valor' }, v));
  return [linhaTotal(atual ? 'Em conta hoje' : 'Em conta no fim do mês' + (s.aproximado ? ' (aproximado)' : ''), texto.emConta), linhaTotal('Reservas (separadas, não são saldo livre)', texto.reservas),
    ...s.bancos.filter((k) => k.total >= 0.01 || k.total < 0 || k.semDados || k.estado === 'parcial' || k.guardadoSemDado || k.movimentos).map((k) => el('div', { class: 'linha-banco', 'aria-label': k.nome + ': ' + (semBarraTexto(k)) }, el('div', { class: 'linha' }, el('span', {}, el('i', { class: 'ponto-banco ' + corBanco(k.nome) }), k.nome), k.semDados || k.estado === 'sem_dado' ? el('span', { class: 'suave' }, 'sem histórico') : k.emConta == null ? el('span', { class: 'suave' }, 'leitura parcial') : mov(k.emConta)),
      k.semDados || k.estado === 'sem_dado' ? el('div', { class: 'suave' }, 'Nenhum lançamento deste banco lido até este mês: o saldo não é conhecido.')
        : k.estado === 'parcial' || k.contaEstado === 'parcial' ? el('div', { class: 'aviso' }, 'Leitura parcial: o saldo desta conta não veio na leitura; não é zero.')
        : k.guardado >= 0.01 ? el('div', { class: 'suave' }, reais(k.conta) + ' em conta e ' + reais(k.guardado) + ' guardado' + (k.guardadoSemDado ? ' (refeito pelo extrato: o banco não informa o rendimento)' : ''))
        : k.guardadoSemDado ? el('div', { class: 'suave' }, reais(k.conta) + ' em conta; o rendimento o banco não informa.')
        : Math.abs(k.total) < 0.01 ? el('div', { class: 'suave' }, 'Fechou o mês com R$ 0,00 em conta' + (k.movimentos ? ', com ' + quantidade(k.movimentos, 'lançamento', 'lançamentos') + ' no mês' : '') + '.') : null)),
    el('p', { class: 'suave' }, 'Bancos que entram nesta conta: ' + s.bancos.map((k) => k.nome).join(', ') + '.')];
}
/** Do saldo inicial ao final do mês; sem leitura, "desconhecido". */
function pontoAPonto(p) {
  const v = (x) => (x == null ? 'desconhecido' : reais(x)), ln = (r, x) => el('div', { class: 'linha gasto' }, el('span', {}, r), el('span', { class: 'valor' }, v(x)));
  return [ln('Saldo inicial', p.saldoInicial), ln('Entrou', p.entradas), ln('Saiu', p.saidas), ln('Aplicou ou resgatou (líquido)', p.aplicacoes), ln('Saldo final', p.saldoFinal),
    el('p', { class: 'suave' }, p.diferencaDesconhecida ? 'Falta o saldo inicial ou o final: não dá para conferir a diferença.' : 'Diferença entre esta conta e a variação do saldo: ' + reais(p.diferenca || 0) + '.')];
}
/** O mês que vem: quanto entra, quanto sai e com quanto ele deve ficar. As faturas mudam a cada leitura do banco. */
function rotuloRecorrencia(r) {
  return ({integrada:'Vem da fatura, sozinha',mensal:'Recorrente mensal',parcelada:'Parcelada',inferida:'Recorrência inferida pelo histórico',avulsa:'Avulsa',encerrada:'Recorrência encerrada'})[r?.modo] || 'Recorrência não identificada';
}
function linkConta(l, valor, sub) {
  const r=l.recorrencia;
  return atalho('dinheiro/contas/'+l.n, [
    el('div',{class:'conta-link-texto'},el('div',{class:'nome'},acentuar(l.nome)),
      el('div',{class:'suave'},sub),
      el('small',{class:'suave'},rotuloRecorrencia(r)+(r?.modo==='parcelada' ? ' · '+r.parcelaNumero+'/'+r.parcelaTotal : ''))),
    el('div',{class:'conta-link-valor'},mov(valor),el('span',{'aria-hidden':'true'},'›'))
  ],'item linha conta-link');
}
function telaProjecao(p) {
  if (!p) return vazio('Ainda não li o saldo do banco. Tente em alguns minutos.');
  const m = nomeMes(p.mes), este = nomeMes(p.mesAtual), t = p.totais, q = p.cartoesEm ? new Date(p.cartoesEm) : null;
  const ln = (r, v, sub) => el('div', { class: 'linha gasto' }, el('span', {}, r, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null), mov(v));
  const item = (nome, valor, sub) => el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, nome), sub ? el('div', { class: 'suave' }, sub) : null), mov(valor));
  const ORIGEM = { anterior: 'valor do mês passado até a conta chegar', chegou: 'a conta já chegou' };
  const total = (r, v) => el('div', { class: 'item linha sobra' }, el('strong', {}, r), mov(v, 'g'));
  return [
    el('div', { class: 'cartao' }, el('div', { class: 'suave' }, 'Saldo possível no fim de ' + m), mov(p.saldo, 'g livre'),
      ln('Disponível hoje em conta corrente', p.disponivel, p.reservas ? 'reservas de ' + reais(p.reservas) + ' ficam separadas' : 'sem reservas incluídas'), t.entraMes ? ln('Ainda entra em ' + este, t.entraMes) : null,
      t.faltaMes ? ln('Ainda falta pagar em ' + este, -t.faltaMes, p.faltaMes.map((x) => x.nome).join(', ')) : null,
      ln('Entra em ' + m, t.entra), ln('Contas de ' + m, -t.contas), ln('Faturas dos cartões', -t.cartoes, 'até agora'),
      el('div', { class: 'linha sobra' }, el('span', {}, p.doMes < 0 ? 'Só em ' + m + ', falta' : 'Só em ' + m + ', sobra'), mov(p.doMes, 'g'))),
    p.noRitmo ? el('div', { class: 'cartao' }, el('div', { class: 'suave' }, 'Se continuar usando o cartão no ritmo de agora'), mov(p.noRitmo.saldo, 'g livre'),
      el('p', { class: 'suave' }, 'As faturas iriam de ' + reais(t.cartoes) + ' para perto de ' + reais(p.noRitmo.cartoes) + '. É uma estimativa.')) : null,
    el('h3', { class: 'dinheiro-subtitulo' }, 'Entra em ' + m),
    p.entra.length ? lista([...p.entra.map((x) => item(x.nome, x.valor, 'dia ' + diaMes(x.data) + (x.folha ? ' · ' + (x.folha.situacao || 'previsão pela folha') : x.situacao ? ' · ' + x.situacao : ''))), total('Total', t.entra)]) : vazio('Nenhuma entrada prevista.'),
    ...p.entra.filter((x) => x.folha).map(contaDaFolha),
    el('h3', { class: 'dinheiro-subtitulo' }, 'Contas a pagar'),
    p.contas.length ? lista([...p.contas.map((x) => linkConta(x, -x.valor, quandoVence(x) + (ORIGEM[x.origem] ? ' · ' + ORIGEM[x.origem] : ''))), total('Total', -t.contas)]) : vazio('Nenhuma conta prevista.'),
    el('h3', { class: 'dinheiro-subtitulo' }, 'Faturas dos cartões'),
    q ? el('p', { class: 'suave' }, 'Mudam sozinhas quando o banco mostra uma compra. Última leitura ' + (q.toDateString() === new Date().toDateString() ? 'hoje' : 'em ' + q.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })) + ' às ' + q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.') : null,
    p.faturas.length ? lista([...p.faturas.map((x) => item(x.nome, -x.valor, [x.vence ? 'vence ' + diaMes(x.vence) : '', x.fecha ? 'fecha ' + diaMes(x.fecha) : '', x.parcelas ? reais(x.parcelas) + ' de parceladas' : ''].filter(Boolean).join(' · '))), total('Total até agora', -t.cartoes)]) : vazio('Nenhum cartão lido do banco.'),
  ].filter(Boolean);
}

// ---------- Gastos: lista completa, filtros, totais e as pendências do WhatsApp ----------
const GASTOS_POR_PAGINA = 10;
const PAGINAS_GASTOS = [10, 25, 50, 100];
const quandoFoi = (l) => l.pagaEm ? 'vence ' + diaMes(l.vencUsual || l.data) + ' · ' + (l.tipo === 'entrada' ? 'recebida' : 'paga') + ' em ' + diaMes(l.pagaEm) : 'dia ' + diaMes(l.data);
const quandoVence = (x) => 'dia ' + diaMes(x.data) + (x.vencPadrao ? ' (padrão)' : '');
const ORIGEM_CONTA = { anterior: 'valor do mês passado até a conta chegar', chegou: 'a conta já chegou', fixa: 'valor fixo', semBanco: 'marcada à mão, ainda não vi no banco', banco: 'visto no banco', anotada: 'anotada à mão', previsto: 'previsto', recebida: 'marcada como recebida' };
// "reais" virou categoria por engano em gastos falados antigos ("gastei 20 reais no mercado"): aparece como sem categoria, sem mudar o dado
const CATEGORIA_INVALIDA = /^\s*(reais|real|r\$|conto|contos|pila|pilas)\s*$/i;
const rotuloGasto = (c) => (c && !CATEGORIA_INVALIDA.test(String(c)) ? maiuscula(String(c)) : 'Sem categoria');
const porPaginaGastos = () => { const n = Number(rascunhos.get('gastos-por-pagina')); return PAGINAS_GASTOS.includes(n) ? n : GASTOS_POR_PAGINA; };
// Decisão do dono (21/12/2026): Gastos abre no mês corrente; "Todos os meses" é uma escolha explícita (valor MES_TODOS).
const MES_TODOS = '*';
const mesCorrenteGastos = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(0, 7);
/** Mês que vai no filtro: o escolhido pelo usuário; sem escolha, o mês corrente; "Todos os meses", sem filtro (''). */
const mesDosGastos = () => { const s = rascunhos.get('gastos-mes'); return s == null ? mesCorrenteGastos() : s === MES_TODOS ? '' : String(s).trim(); };
/** Filtros da lista de gastos: os mesmos parâmetros que o /api/dados entende. */
function consultaGastos() {
  const p = new URLSearchParams(), v = (k) => String(rascunhos.get('gastos-' + k) ?? '').trim();
  const mesFiltro = mesDosGastos();
  if (mesFiltro) p.set('gastosMes', mesFiltro);
  for (const [chave, param] of [['cat', 'gastosCat'], ['tipo', 'gastosTipo'], ['texto', 'gastosTexto'], ['de','gastosDe'], ['ate','gastosAte'], ['cartao','gastosCartao']]) if (v(chave)) p.set(param, v(chave));
  const pagina = Math.trunc(Number(v('pagina')));
  if (Number.isFinite(pagina) && pagina > 1) p.set('gastosPagina', String(pagina));
  p.set('gastosPorPagina', String(porPaginaGastos()));
  return p.toString();
}
/** Campo select que guarda o valor em rascunhos e volta com a opção certa depois de redesenhar. */
function campoGastos(chave, atributos, opcoes, padrao) {
  const c = campo(chave, 'select', atributos), salvo = rascunhos.get(chave);
  for (const [v, nome] of opcoes) c.append(el('option', { value: v }, nome));
  c.value = salvo != null && opcoes.some(([v]) => v === salvo) ? salvo : padrao != null && opcoes.some(([v]) => v === padrao) ? padrao : opcoes[0][0];
  if (salvo != null && c.value !== salvo) rascunhos.delete(chave);
  return c;
}
let esperaGastos = null;
function recarregarGastos(demora = 0) {
  clearTimeout(esperaGastos);
  esperaGastos = setTimeout(() => { esperaGastos = null; carregar({ emFundo: true }); }, demora);
}
/** Nome do banco em letra de gente: "PostoBelaAlianca" vira "Posto Bela Alianca". O original fica no detalhe. */
function nomeLimpo(t) {
  const original = String(t || '').trim();
  if (/deepsee/i.test(original)) return 'DeepSeek';
  const parte = (x) => {
    let s = x.replace(/^\s*(pg|pdv|pag)\s*\*/i, '').replace(/^(\d[\d .\/-]{5,})\s+/, '').replace(/([a-zà-ú])([A-ZÀ-Ú])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    if (s && (s === s.toUpperCase() || s !== x.trim())) {
      s = s.toLowerCase().replace(/(^|[\s(-])(\S)/g, (y, a, b) => a + b.toUpperCase()).replace(/ (De|Da|Do|Das|Dos|E) /g, (y) => y.toLowerCase()).replace(/\bS\.a\b\.?/g, 'S.A.');
    }
    return s;
  };
  // o banco às vezes corta o nome ("NcsAgenciaE"): mostra o texto inteiro que veio, sem reticências inventadas; nomeCortado() avisa à parte
  return acentuar(original.split('|').map(parte).filter(Boolean).join(' · ') || original);
}
/** O banco mandou o nome cortado? ("NcsAgenciaE": letra maiúscula solta no fim) */
function nomeCortado(t) {
  return /[a-zà-ú][A-ZÀ-Ú]$/.test(String(t || '').trim());
}
/** "Visa Gold Credit" é o cartão "Pagseguro Visa Gold"; a conta do banco é débito, não cartão. */
function contaOuCartao(nome) {
  const cru = String(nome || '').trim(); if (!cru) return '';
  const limpa = (x) => String(x).toLowerCase().replace(/\b(credit|cr[eé]dito)\b/g, '').replace(/\s+/g, ' ').trim();
  const cartoes = (D?.dia?.contas?.cartoes?.lista || []).map((c) => c.nome);
  const doCartao = /credit|cr[eé]dito|visa|master|platinum|gold|black|elo\b/i.test(cru);
  if (doCartao) return 'Cartão ' + (cartoes.find((c) => limpa(c) === limpa(cru)) || cartoes.find((c) => limpa(c).includes(limpa(cru))) || cru.replace(/\s*\b(credit|cr[eé]dito)\b/i, ''));
  const banco = /nu pagamentos|nubank/i.test(cru) ? 'Nubank' : /pagseguro/i.test(cru) ? 'PagSeguro' : /infinite|cloudwalk/i.test(cru) ? 'InfinitePay' : cru.replace(/\s+(s\.?a\.?|ltda)\b.*$/i, '');
  return 'Débito ' + banco;
}
const semVizinhos = (t) => String(t || '').replace(/,\s*[^,]*\b(depois|antes) de [^,]*/g, '');

function itemGasto(g, comAtalho = true) {
  const valor = numeroDisponivel(g.valor) ? g.valor : null, marcas = [];
  if (g.banco) marcas.push(['Do banco', 'info']);
  if (g.nota) marcas.push(['De nota', 'bom']);
  if (g.manual) marcas.push(['Anotado à mão', 'neutro']);
  if (g.vinculo) marcas.push(['Ligado a uma saída do banco', 'info']);
  const cru = g.desc || g.estab || '';
  const titulo = cru ? (g.banco ? nomeLimpo(cru) : cru) : 'Gasto ' + (g.id ?? '');
  const loja = g.estab && g.estab !== g.desc ? (g.banco ? nomeLimpo(g.estab) : g.estab) : '';
  const cortadoDoBanco = g.banco ? [g.desc, g.estab].find(nomeCortado) : '';
  const extra = semVizinhos(g.detalhe || '').replace(/^[^,]*?\d\d\/\d\d às (\d\d:\d\d)/, 'às $1').replace(/, (débito|cartão de crédito|crédito)[^,]*/g, '');
  const hora = comAtalho ? (/^às (\d\d:\d\d)/.exec(extra) || [])[1] : null;
  const detalheCurto = comAtalho ? extra.replace(/^às \d\d:\d\d(, )?/, '') : semVizinhos(g.detalhe || '');
  const igual = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]/g, '') === String(b || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const sub = [g.dia ? diaMes(g.dia) + (hora ? ' às ' + hora : '') : '', rotuloGasto(g.cat), contaOuCartao(g.cartao), igual(g.empresa, titulo) ? '' : g.empresa, g.ramo].filter(Boolean).join(' · ');
  return el('div', { class: 'item gasto-item' },
    el('div', { class: 'linha' }, el('span', { class: 'nome', title: cru || null }, titulo, loja && loja !== titulo ? el('span', { class: 'suave' }, ' · ' + loja) : null), valor === null ? el('span',{class:'suave'},'Valor indisponível') : mov(-valor)),
    el('div', { class: 'suave' }, sub),
    detalheCurto ? el('div', { class: 'suave gasto-detalhe' }, detalheCurto) : null,
    cortadoDoBanco ? el('div', { class: 'suave nota-cortado' }, 'O banco mandou o nome cortado (', el('code', {}, cortadoDoBanco), '); o nome completo não veio no extrato.') : null,
    !comAtalho && cru && cru !== titulo ? el('div', { class: 'suave' }, 'No extrato do banco: ' + cru) : null,
    marcas.length ? el('div', { class: 'marcas' }, marcas.map(([texto, tom]) => etiqueta(texto, tom))) : null,
    el('div',{class:'botoes'},comAtalho && /^[1-9]\d*$/.test(String(g.id)) ? atalho('dinheiro/gastos/' + g.id,'Ver lançamento') : null,
      g.notaId ? atalho('hoje/documentos/' + g.notaId, 'Abrir nota fiscal') : null));
}
function explicarSaida(p, n) {
  const opcoes = [['', 'Selecione'], ['mercado', 'Mercado'], ['combustivel', 'Combustível'], ['comida', 'Comida fora'],
    ['casa', 'Casa'], ['carro', 'Carro'], ['saude', 'Saúde'], ['lazer', 'Lazer'], ['estudo', 'Estudo e trabalho'],
    ['gatos', 'Gatos'], ['construcao', 'Construção'], ['roupas', 'Roupas'], ['lojas', 'Lojas'], ['outros', 'Outros'], ['ignorar', 'Ignorar']];
  const chave = 'explicar-' + n;
  const categoria = campoGastos(chave, {}, opcoes);
  return el('div', { class: 'botoes' }, el('label', {}, 'Categoria', categoria),
    botao('Salvar classificação', () => {
      if (!categoria.value) { categoria.focus(); avisar('Selecione a categoria da saída.', true); return null; }
      if (categoria.value === 'ignorar' && !confirm('Ignorar a saída ' + (p.desc || n) + '?')) return null;
      return { acao: 'explicar', id: n, cat: categoria.value };
    }, { chave: chave + '-salvar', aoDar: () => limparCampos(categoria) }));
}
function blocoGastos(d) {
  const g = d && d.gastos;
  if (!g || !Array.isArray(g.itens)) return [vazio('A lista completa de gastos ainda não chegou do robô. Atualize a página em instantes.')];
  const fd = g.filtrosDisponiveis || {}, total = Number(g.total) || 0, itens = g.itens;
  const paginas = Math.max(1, Number(g.paginas) || 1), pagina = Math.min(paginas, Math.max(1, Number(g.pagina) || 1));
  const porPagina = Math.max(1, Number(g.porPagina) || GASTOS_POR_PAGINA);
  const busca = campo('gastos-texto', 'input', { type: 'search', placeholder: 'Buscar por descrição, loja ou categoria', 'aria-label': 'Buscar gastos', autocomplete: 'off' });
  const mes = campoGastos('gastos-mes', { 'aria-label': 'Filtrar gastos por mês' }, [[MES_TODOS, 'Todos os meses'], ...[...new Set([mesCorrenteGastos(), ...(fd.meses || [])])].sort().reverse().map((m) => [m, maiuscula(nomeMes(m)) + ' de ' + m.slice(0, 4)])], mesCorrenteGastos());
  const cat = campoGastos('gastos-cat', { 'aria-label': 'Filtrar gastos por categoria' }, [['', 'Qualquer'], ...(fd.categorias || []).map((c) => [c, rotuloGasto(c)])]);
  const tipo = campoGastos('gastos-tipo', { 'aria-label': 'Filtrar gastos por tipo' }, [['', 'Qualquer tipo'], ...((fd.tipos || []).map((t) => [t.chave, t.nome]))]);
  const de=campo('gastos-de','input',{type:'date','aria-label':'Data inicial'}), ate=campo('gastos-ate','input',{type:'date','aria-label':'Data final'});
  const cartao=campoGastos('gastos-cartao',{'aria-label':'Filtrar cartão'},[['','Todos os cartões'],...(fd.cartoes||[]).map(k=>[k,contaOuCartao(k)])]);
  const tamanho = campoGastos('gastos-por-pagina', { 'aria-label': 'Gastos por página' }, PAGINAS_GASTOS.map((n) => [String(n), n + ' por página']));
  for (const c of [mes, cat, tipo, tamanho, de, ate, cartao]) c.addEventListener('input', () => { rascunhos.delete('gastos-pagina'); recarregarGastos(); });
  busca.addEventListener('input', () => { rascunhos.delete('gastos-pagina'); recarregarGastos(350); });
  const ativos = [cat, tipo, de, ate, cartao].filter((c) => c.value).length, emFiltro = !!(ativos || busca.value || (mes.value && mes.value !== MES_TODOS));
  // limpar filtros = ver tudo, escolha explícita
  const limpar = ativos || busca.value ? el('button', { type: 'button', class: 'btn-link', 'data-foco': 'gastos-limpar', 'aria-label': 'Limpar filtros e ver todos os meses', onclick: () => {
    limparCampos(busca, mes, cat, tipo, de, ate, cartao);
    rascunhos.set('gastos-mes', MES_TODOS); mes.value = MES_TODOS;
    rascunhos.delete('gastos-pagina');
    recarregarGastos();
    busca.focus();
  } }, 'Limpar') : null;
  const semValor=Number(g.semValor)||0, valorTotal=numeroDisponivel(g.totalValor)?reais(g.totalValor):'Não disponível';
  const resumo = el('section', { class: 'din-pn-bloco din-gastos-total', 'aria-label': 'Total dos gastos' }, el('p', { role: 'status' }, total ? [el('strong', {}, valorTotal), el('span', { class: 'suave' }, ' em ' + quantidade(total, 'gasto', 'gastos'))] : 'Nenhum gasto'),
    semValor ? el('p', { class: 'suave' }, quantidade(semValor, 'gasto sem valor ficou', 'gastos sem valor ficaram') + ' fora deste total.') : null);
  const filtros = barraFiltros('gastos', busca, mes, [['Categoria', cat], ['Tipo', tipo], ['De', de], ['Até', ate], ['Cartão ou conta', cartao], ['Quantos por página', tamanho]], ativos, limpar);
  const categorias = (g.categorias || []).filter((c) => Math.abs(Number(c.valor)) >= 0.01 || c.semValor);
  const maxCat = Math.max(1, ...categorias.map((c) => Math.abs(Number(c.valor))));
  const abrirCategorias = () => abrirJanelaDetalhe({ titulo: 'Gastos por categoria', valor: valorTotal, apoio: 'Os mesmos gastos da lista. Toque em uma categoria para ver só ela.', corpo: el('div', { class: 'din-janela' }, categorias.map((c) => {
    const partes = [el('div', { class: 'din-cat-linha' }, el('span', { class: 'din-cat-nome' }, rotuloGasto(c.cat)), el('span', { class: 'din-cat-valor' }, reais(Number(c.valor) || 0), el('small', {}, quantidade(Number(c.itens) || 0, 'gasto', 'gastos') + (c.semValor ? ' · ' + c.semValor + ' sem valor' : '')))),
      el('div', { class: 'din-trilha', 'aria-hidden': 'true' }, el('div', { class: 'din-enche', style: 'width:' + Math.max(2, Math.round(Math.abs(Number(c.valor)) / maxCat * 100)) + '%' }))];
    return c.cat ? el('button', { type: 'button', class: 'din-cat din-cat-abre', 'aria-label': 'Ver gastos de ' + rotuloGasto(c.cat) + ', ' + reais(Number(c.valor) || 0), onclick: () => { rascunhos.set('gastos-cat', String(c.cat)); rascunhos.delete('gastos-pagina'); fecharJanela(); recarregarGastos(); } }, partes) : el('div', { class: 'din-cat' }, partes);
  })) });
  const o = [resumo, filtros];
  const pend = Array.isArray(g.pendencias) ? g.pendencias : [];
  const pendTotal = Math.max(pend.length, Number(g.pendenciasTotal) || 0);
  const itensPendencias = (x) => {
    const pend = (x.gastos && x.gastos.pendencias) || [], pendItens = [];
    if (!pend.length) return vazio('Tudo explicado.');
    pendItens.push(el('p', { class: 'suave' }, 'Classifique a saída ou ignore um lançamento que você já explicou. Para vincular a um gasto existente, use o comando de vínculo no WhatsApp.'));
    pendItens.push(lista(pend.slice(0, 50).map((p) => {
      const n = p.n ?? 'N';
      return el('div', { class: 'item' },
        el('div', { class: 'linha' }, el('span', { class: 'nome' }, p.desc ? nomeLimpo(p.desc) : 'Saída do banco'), mov(-(Number(p.valor) || 0))),
        el('div', { class: 'suave' }, [p.dia ? diaMes(p.dia) : '', p.empresa, p.ramo].filter(Boolean).join(' · ')),
        p.detalhe ? el('div', { class: 'suave' }, p.detalhe) : null,
        explicarSaida(p, n));
    })));
    if (pend.length > 50) pendItens.push(el('p', { class: 'suave' }, '+ ' + (pendTotal - 50) + ' pendências. Resolva algumas para ver o resto.'));
    return el('div', { class: 'din-tela' }, pendItens);
  };
  const vinculos = Array.isArray(g.vinculos) ? g.vinculos : [];
  const itensVinculos = () => {
    const vincItens = [el('p', { class: 'suave' }, 'Ligações feitas à mão entre uma saída do banco e um gasto. Para desfazer no WhatsApp: ', el('code', {}, 'desfaz vinculo N'), '.')];
    vincItens.push(lista(vinculos.map((v) => el('div', { class: 'item' },
      el('div', { class: 'linha' }, el('span', { class: 'nome' }, 'Ligação entre saída e gasto' + (v.tipo ? ' · ' + v.tipo : '')), el('span', { class: 'suave' }, v.em ? new Date(v.em).toLocaleDateString('pt-BR') : '')),
      el('div', { class: 'suave' }, [(v.gastos || []).length ? 'gasto ' + v.gastos.join(', ') : 'gasto removido', v.n ? 'saída nº ' + v.n : ''].filter(Boolean).join(' · ')),
      el('p', { class: 'instrucao' }, 'No WhatsApp: ', el('code', {}, 'desfaz vinculo ' + (v.id ?? 'N')), '.')))));
    return el('div', { class: 'din-tela' }, vincItens);
  };
  const irPara = (n) => { rascunhos.set('gastos-pagina', String(n)); recarregarGastos(); };
  const virar = (rotulo, foco, n, fim) => (paginas > 1 ? el('button', { type: 'button', class: 'btn-secundario', 'data-foco': foco, disabled: fim, onclick: () => irPara(n) }, rotulo) : null);
  o.push(el('section', { class: 'din-pn-bloco din-lista', 'aria-label': 'Gastos' }, itens.length ? listaPorDia(itens, (x) => x.dia, linhaGasto) : vazio(ativos || busca.value ? 'Nenhum gasto com esses filtros.' : emFiltro ? 'Nenhum gasto neste mês.' : 'Nenhum gasto registrado ainda.'),
    itens.length ? paginador(((pagina - 1) * porPagina + 1) + '–' + ((pagina - 1) * porPagina + itens.length) + ' de ' + total, virar('Anterior', 'gastos-anterior', pagina - 1, pagina <= 1), virar('Próxima', 'gastos-proxima', pagina + 1, pagina >= paginas)) : null));
  const combustivel = blocoOutrosGastos(d, false);
  o.push(blocoMais(
    categorias.length ? linhaAbre('Por categoria', 'Quanto foi em cada uma', quantidade(categorias.length, 'categoria', 'categorias'), abrirCategorias) : null,
    pend.length ? linhaAbre('Saídas do banco para explicar', 'Diga o que foi ou ignore', String(pendTotal), () => abrirJanelaViva(d, { titulo: 'Saídas do banco para explicar', montar: itensPendencias })) : null,
    vinculos.length ? linhaAbre('Ligações feitas à mão', 'Entre uma saída do banco e um gasto', String(vinculos.length), () => abrirJanelaViva(d, { titulo: 'Ligações feitas à mão', montar: itensVinculos })) : null,
    combustivel.length ? linhaAbre('Combustível do seu bolso', 'O que você gastou menos o que devolveram', '', () => abrirJanelaDetalhe({ titulo: 'Combustível do seu bolso', corpo: el('div', { class: 'din-tela' }, combustivel.slice(1)) })) : null));
  return o;
}
/** Um gasto em uma linha: nome, categoria e de onde saiu; o resto (detalhe do banco, nota, vínculo) está no lançamento. */
function linhaGasto(g) {
  const cru = g.desc || g.estab || '', nome = cru ? (g.banco ? nomeLimpo(cru) : cru) : 'Gasto ' + (g.id ?? '');
  const origem = g.cartao ? contaOuCartao(g.cartao) : g.nota ? 'Nota fiscal' : g.banco ? 'Banco' : 'Anotado à mão';
  return linhaItem({ nome, apoio: [rotuloGasto(g.cat), origem].join(' · '), valor: numeroDisponivel(g.valor) ? mov(-g.valor) : 'sem valor', href: /^[1-9]\d*$/.test(String(g.id)) ? 'dinheiro/gastos/' + g.id : '' });
}
/** Meses que já passaram: escolher o mês, marcar ou desfazer o pagamento de cada lançamento. */
function conferirMeses(c) {
  const meses = c.anteriores.map((a) => a.mes), aberto = c.atrasadas?.length ? c.atrasadas[c.atrasadas.length - 1].data.slice(0, 7) : meses[0];
  const mes = meses.includes(rascunhos.get('conf-mes')) ? rascunhos.get('conf-mes') : meses.includes(aberto) ? aberto : meses[0];
  const selecionado = c.anteriores.find((a) => a.mes === mes), itens = selecionado.itens, abertas = itens.filter((l) => !l.pago && l.tipo === 'despesa');
  const linhaFatura = (f) => {
    const valor = Math.abs(Number(f && f.valor) || 0), conta = f && f.conta ? ' · ' + f.conta : '';
    const detalhe = [f && f.data ? diaMes(f.data) : '', f && f.descricao ? f.descricao : 'pagamento de fatura', 'confirmada pela API do banco'].filter(Boolean).join(' · ');
    return el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, 'Fatura paga' + conta), el('div', { class: 'suave' }, detalhe)), mov(-valor));
  };
  const totalColorido = (totais, tipo) => {
    if (!totais) return el('span', { class: 'valor suave' }, 'Não disponível');
    const valor = (tipo === 'despesa' ? -1 : 1) * (Number(totais.total) || 0);
    if (totais.parcial) return el('span', { class: 'valor ' + (tipo === 'despesa' ? 'sai' : 'entra') }, 'Parcial: ' + reais(totais.total) + ' (' + quantidade(totais.semValor, 'sem valor', 'sem valor') + ')');
    return mov(valor, 'valor');
  };
  const grupos = [['Contas', 'despesa'], ['Entradas (dinheiro que você recebe)', 'entrada']].map(([nome, tipo]) => {
    const totais = selecionado.totais && selecionado.totais[tipo === 'despesa' ? 'pagas' : 'recebidas'];
    const faturas = (totais && totais.faturasPagas) || { quantidade: 0, total: 0, itens: [] };
    const grupo = itens.filter((l) => l.tipo === tipo);
    if (!grupo.length && !(tipo === 'despesa' && faturas.quantidade > 0)) return null;
    const pagos = totais || (() => {
      const listaPaga = grupo.filter((l) => l.pago), validos = listaPaga.filter((l) => numeroDisponivel(l.valor));
      return { quantidade: listaPaga.length, total: validos.reduce((s, l) => s + (l.valorBanco ?? l.valor), 0), semValor: listaPaga.length - validos.length, parcial: validos.length !== listaPaga.length };
    })();
    const contasQtd = pagos.contas ? pagos.contas.quantidade : pagos.quantidade;
    const qtdTexto = tipo === 'despesa'
      ? quantidade(contasQtd, 'conta paga', 'contas pagas') + (faturas.quantidade ? ' + ' + quantidade(faturas.quantidade, 'fatura paga', 'faturas pagas') : '')
      : quantidade(pagos.quantidade, 'entrada recebida', 'entradas recebidas');
    const tituloTotal = tipo === 'despesa' ? 'Total pago' : 'Total recebido';
    const emAberto = grupo.filter((l) => !l.pago);
    const linhas = grupo.map((l) => {
      const valorEfetivo = l.valorBanco ?? l.valor;
      const detalhe = l.pagaEm
        ? quandoFoi(l) + (l.doBanco ? ' · visto no banco' : '') + (l.doBanco && l.previsto ? ' · esperado ' + reais(l.previsto) : '')
        : (l.vencUsual ? 'vence ' + diaMes(l.vencUsual) + ' (dia usual desta conta)' : 'dia ' + diaMes(l.data)) + ' · ' + (l.pago ? (l.tipo === 'entrada' ? 'recebida' : 'paga') + (l.vencUsual ? ', dia do pagamento não registrado' : '') : 'em aberto');
      const acao = l.doBanco && l.pago
        ? el('span', { class: 'suave' }, 'Conciliada no banco')
        : botao(l.pago ? 'Desfazer baixa' : l.tipo === 'entrada' ? 'Recebi' : 'Paguei', { acao: l.pago ? 'naoPagar' : 'pagar', id: l.n }, { classe: l.pago ? 'leve' : 'on', rotuloLongo: (l.pago ? 'Desfazer ' : 'Marcar ') + l.nome });
      return el('div', { class: 'conta-com-acoes' }, linkConta(l, (l.tipo === 'entrada' ? 1 : -1) * valorEfetivo, detalhe), acao);
    });
    const linhasFaturas = tipo === 'despesa'
      ? [...(faturas.itens || [])].sort((a, b) => String(a.data).localeCompare(String(b.data))).map(linhaFatura)
      : [];
    const todasLinhas = [...linhas, ...linhasFaturas];
    const totalizador = el('div', { class: 'cartao totais-mes', 'aria-label': tituloTotal },
      el('div', { class: 'linha' }, el('strong', {}, tituloTotal + ' (' + qtdTexto + ')'), totalColorido(pagos, tipo)),
      faturas.total ? el('p', { class: 'suave' }, 'Inclui ' + reais(faturas.total) + ' de ' + quantidade(faturas.quantidade, 'fatura paga', 'faturas pagas') + ' confirmadas pela API do banco.') : null,
      emAberto.length ? el('p', { class: 'suave' }, quantidade(emAberto.length, 'lançamento em aberto', 'lançamentos em aberto') + ' fora deste total.') : null);
    return el('div', {}, el('h3', {}, nome), todasLinhas.length ? lista(todasLinhas) : null, totalizador);
  }).filter(Boolean);
  return el('section', { class: 'din-meses' }, el('h2', {}, 'Conferir meses anteriores'),
    el('div', { class: 'botoes' }, meses.map((m) => el('button', { type: 'button', class: m === mes ? 'on' : 'bt', 'aria-pressed': String(m === mes), 'data-foco': 'conf-' + m, onclick: () => { rascunhos.set('conf-mes', m); telaAtual = ''; desenhar(); } }, maiuscula(nomeMes(m))))),
    el('p', { class: 'suave' }, abertas.length ? quantidade(abertas.length, 'conta sem marcar como paga.', 'contas sem marcar como pagas.') : 'Tudo marcado neste mês.'),
    abertas.length > 1 ? el('div', { class: 'botoes' }, botao('Marcar todas como pagas', { acao: 'quitarMes', mes }, { pergunta: 'Marcar as ' + abertas.length + ' contas de ' + nomeMes(mes) + ' como pagas?' })) : null,
    ...grupos);
}
function abaDinheiro(d) {
  // f08: a aba é composta por funções de bloco (abaixo); as telas novas (app-dinheiro-telas.js) chamam as mesmas funções, cada uma no seu lugar.
  const o = [el('h1', {}, 'Dinheiro'), el('p', { class: 'suave' }, maiuscula(nomeMes(d.resumo.mes)))];
  o.push(...blocoSaldoAgora(d), ...blocoFaltaPagar(d), ...blocoComoMesFecha(d));
  if (d.banco.conectado) o.push(...blocoBanco(d.banco));
  o.push(...blocoCartoesDoMes(d), ...blocoContas(d), ...blocoGastosDoMes(d), ...blocoClassificar(d), ...blocoGastosPorCategoria(d), ...blocoOutrosGastos(d));
  return o;
}
/** "Quanto posso gastar agora": saldo em conta, reservas e o que sobra. Os números vêm prontos do payload (dia.livre). */
function blocoSaldoAgora(d) {
  const c = d.dia && d.dia.contas, v = d.dia && d.dia.livre;
  if (!v) return [];
  const mostrar = n => numeroDisponivel(n) ? reais(n) : 'Não disponível';
  const ln = (r, x) => el('div', { class: 'linha suave' }, el('span', {}, r), el('strong', {}, mostrar(x)));
  const bruto = numeroDisponivel(v.conta) && numeroDisponivel(v.guardado) ? v.conta + v.guardado : null;
  const reservas = Array.isArray(v.guardados) ? v.guardados : [];
  const faturasReservas = reservas.every(g => numeroDisponivel(g.fatura)) ? reservas.reduce((s,g)=>s+g.fatura,0) : null;
  const faturasTotal = numeroDisponivel(v.cartoes) && numeroDisponivel(faturasReservas) ? v.cartoes + faturasReservas : null;
  const detalhe = v.detalheCompromissos;
  const compromissos = numeroDisponivel(detalhe?.total) ? detalhe.total : numeroDisponivel(v.abertas) && numeroDisponivel(faturasTotal) ? v.abertas + faturasTotal : null;
  const l = v.leituras?.saldo;
  const composicao = el('div', { class: 'dinheiro-composicao' },
    ...((v.contas || []).map(x => ln('Em conta: ' + x.nome, x.valor))),
    ...reservas.map(x => ln('Reserva: ' + x.nome, x.valor)),
    el('h4', {}, 'O que está sendo descontado'),
    ...(detalhe ? [
      ...[
        ['conta', 'Contas em aberto deste mês'],
        ...(detalhe.itens.some((x) => x.tipo === 'casa') ? [['casa', 'Financiamento da casa']] : []),
        ['fatura_fechada', 'Faturas fechadas ainda não pagas'],
        ['fatura_aberta', 'Faturas abertas (sem as parcelas abaixo)'],
        ['parcela', 'Parcelas consideradas neste cálculo'],
      ].map(([tipo, titulo]) => {
        const itens = detalhe.itens.filter(x => x.tipo === tipo);
        return el('div', {class:'compromissos-grupo'}, ln(titulo, itens.reduce((s,x)=>s+x.valor,0)),
          ...itens.map(x=>el('div',{class:'linha suave'},el('span',{},
            x.nome + (x.cartao ? ' · '+x.cartao : '') + (x.numero && x.parcelas ? ' · '+x.numero+'/'+x.parcelas : ''),
            el('small', {class:'suave'}, x.vence ? 'Vence '+diaMes(x.vence)+'/'+x.vence.slice(0,4) : 'Vencimento não informado')),
            el('strong',{},mostrar(x.valor)))),
          itens.length ? null : el('p',{class:'suave'},'Nenhum item considerado.'));
      }),
      !detalhe.cartoesLidos ? el('p',{class:'aviso'},'Cartões sem leitura: o cálculo não inclui faturas ou parcelas não conhecidas.') : null,
      !detalhe.confere ? el('p',{class:'aviso'},'Atenção: a lista não concilia com o cálculo. Diferença não detalhada: '+mostrar(detalhe.diferenca)+'.') : null,
      ln('Total dos itens descontados', detalhe.total)
    ] : [ln('Contas em aberto do mês e casa', v.abertas), ln('Faturas e parcelas consideradas (total)', faturasTotal),
      el('p',{class:'aviso'},'Detalhamento por lançamento indisponível nesta versão.')]),
    ...reservas.filter(x => x.fatura).map(x => ln('Fatura vinculada à reserva: ' + x.nome, x.fatura)),
    el('p', {class:'suave'}, 'A fatura vinculada já está incluída no total de faturas. Não desconte novamente. O cálculo usa o saldo e as reservas registrados, não confirma resgate imediato.'),
    v.antigas?.qtd ? el('p',{class:'suave'}, 'Contas de meses anteriores em aberto, fora desta estimativa: ' + mostrar(v.antigas.total)) : null,
    el('p',{class:'suave'}, 'Receitas futuras não entram nesta estimativa.'));
  const semReserva = numeroDisponivel(v.margemAposCompromissos) ? v.margemAposCompromissos : null; // vem pronto do backend (saldo-livre.js), não é recalculado aqui
  const cartao = (el('div', { class: 'cartao dinheiro-agora' },
    el('div', { class: 'suave' }, 'Saldo em conta agora'),
    el('span', {class:'g livre' + (!numeroDisponivel(v.conta) ? ' din-sem-valor' : '') + (v.conta > 0 ? ' entra' : v.conta < 0 ? ' sai' : '')}, mostrar(v.conta)),
    el('p',{class:'saldo-fonte suave'}, 'Última leitura válida do banco' + (l?.validaEm || v.em ? ' · ' + quandoLeitura(l?.validaEm || v.em) : '') + (l?.motivo ? ' · atualização falhou' : '')),
    el('div',{class:'dinheiro-saldos'},
      ln('Reservas / aplicações', v.guardado),
      el('p',{class:'suave'},'Podem estar vinculadas ao limite do cartão; não são saldo livre em conta.'),
      ln('Total em contas e reservas', bruto),
      // com o detalhamento, o total descontado é o mesmo de "O que falta pagar": não repete aqui
      detalhe ? null : ln('Compromissos considerados', compromissos)),
    el('div',{class:'dinheiro-sobra'},
      el('div',{class:'suave'}, semReserva !== null && semReserva < 0 ? 'Falta em conta para os compromissos' : 'Sobra em conta, sem tocar nas reservas'),
      el('strong',{class:'g' + (semReserva === null ? ' din-sem-valor' : '') + (semReserva > 0 ? ' entra' : semReserva < 0 ? ' sai' : '')}, mostrar(semReserva)),
      detalhe && Array.isArray(c?.aPagar) ? el('p',{class:'suave'},'Saldo em conta menos o total de "O que falta pagar".') : null,
      numeroDisponivel(v.margemComGarantia) && v.margemComGarantia !== semReserva ? el('p',{class:'suave'},'Se a reserva vinculada cobrir a fatura: ' + reais(v.margemComGarantia) + ' (não é resgate confirmado).') : null),
    dobra('dinheiro-composicao','Ver contas, faturas e parcelas descontadas',composicao)));
  return [el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'Quanto posso gastar agora'), cartao)];
}
/**
 * F2 (FIN10): de onde vem o total de "O que falta pagar". Só cartão (faturas e parcelas) leva aos Cartões; só contas leva às Contas;
 * misto mostra os dois botões. A decisão usa as partes que o payload já separou (dia.livre.detalheCompromissos.itens); nada é recalculado.
 */
function destinosDoQueFaltaPagar(partes) {
  const DO_CARTAO = ['fatura_aberta', 'fatura_fechada', 'parcela'];
  const cartao = partes.some((x) => DO_CARTAO.includes(x.tipo));
  const contas = !cartao || partes.some((x) => !DO_CARTAO.includes(x.tipo));
  return { cartao, contas };
}
/** "O que falta pagar": total, partes e o caminho para pagar (Cartões e/ou Contas). */
function blocoFaltaPagar(d) {
  const c = d.dia && d.dia.contas, v = d.dia && d.dia.livre;
  if (!(c && Array.isArray(c.aPagar))) return [];
  const partes = v?.detalheCompromissos?.itens || [], soma = (tipos) => Math.round(partes.filter((x) => tipos.includes(x.tipo)).reduce((s, x) => s + (x.valor || 0), 0) * 100) / 100;
  const total = v?.detalheCompromissos ? v.detalheCompromissos.total : (c.totais?.contasProximos30?.valor ?? null);
  const vai = destinosDoQueFaltaPagar(partes);
  return [el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'O que falta pagar'), el('div', { class: 'cartao' },
      el('div', { class: 'linha' }, el('strong', {}, 'Total a pagar'), el('strong', {}, total === null ? 'Não disponível' : reais(total))),
      v?.detalheCompromissos ? [[quantidade(partes.filter(x => x.tipo === 'conta').length, 'conta do mês', 'contas do mês'), ['conta']], ...(soma(['casa']) ? [['Prestação da casa', ['casa']]] : []), ['Faturas do cartão', ['fatura_aberta', 'fatura_fechada']], ['Parcelas', ['parcela']]].map(([nome, tipos]) => el('div', { class: 'linha' }, el('span', { class: 'suave' }, nome), el('span', {}, reais(soma(tipos))))) : null,
      c.atrasadas?.length ? el('p', { class: 'suave' }, quantidade(c.atrasadas.length, 'conta antiga', 'contas antigas') + ' sem marcação, fora desta soma.') : null,
      el('div', { class: 'botoes din-ir-para' }, vai.cartao ? atalho('dinheiro/cartoes', 'Ver cartões') : null, vai.contas ? atalho('dinheiro/contas', 'Ver e marcar como pagas') : null)))];
}
/** "Como o mês fecha": mês inteiro, contando o que já foi pago (por isso difere de "O que falta pagar"). */
function blocoComoMesFecha(d) {
  const c = d.dia && d.dia.contas;
  if (!c) return [];
  const fechamento = c.fechamento || { contas: c.despesas, faturas: c.cartoes ? c.cartoes.totalDevido : 0 };
  const k = c.cartoes, entra = c.renda && c.renda.length ? c.renda.map((x) => x.nome + ' ' + (x.nota || '')).join(' · ') : '';
  const faixa = (nome, valor, sub) => el('div', { class: 'faixa' }, el('div', { class: 'linha' }, el('span', {}, nome, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null), mov(-valor)),
    el('div', { class: 'barra saida', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.min(100, Math.max(valor > 0 ? 1 : 0, valor / Math.max(1, c.entradas) * 100)).toFixed(1) + '%' })));
  const diferencaEntradas = numeroDisponivel(c.entradasLancadas) && numeroDisponivel(c.entradas) && Math.abs(c.entradasLancadas - c.entradas) >= 0.005;
  const blocoMes = (el('div', { class: 'cartao resumo-mes' }, el('div', { class: 'suave' }, 'Entradas previstas/reconhecidas no controle'), mov(c.entradas, 'g livre'), entra ? el('div', { class: 'suave' }, entra) : null,
    diferencaEntradas ? el('p', { class: 'suave' }, 'Lançamentos de entrada nas contas: ' + reais(c.entradasLancadas) + ' (recebidos ' + reais(c.entradasRecebidas || 0) + '). O extrato pode ter outras entradas; não some universos diferentes.') : null,
    faixa('Contas do mês, com a casa', fechamento.contas), k ? faixa('Faturas do cartão, com as parcelas', fechamento.faturas, fechamento.faturasIncompletas ? 'incompleto' : '') : null,
    c.podeCopiar ? null : el('div', { class: 'linha sobra' }, el('span', {}, c.saldo < 0 ? 'Resultado previsto: falta' : k ? 'Resultado previsto do controle' : 'Resultado previsto das contas'), mov(c.saldo, 'g')),
    el('p', { class: 'suave' }, 'Planejado x realizado: este resumo usa lançamentos do controle de contas, não substitui o saldo do banco nem o extrato.')));
  return [el('section', { class: 'bloco-pergunta' }, el('h2', {}, 'Como o mês fecha'), el('p', { class: 'suave' }, 'Mês inteiro, contando o que já foi pago. Por isso difere de "O que falta pagar".'), blocoMes)];
}
/** Cartões e compras parceladas (só quando o banco devolveu os cartões). */
function blocoCartoesDoMes(d) {
  const c = d.dia && d.dia.contas;
  return c && c.cartoes ? blocoCartoes(c.cartoes) : [];
}
/** Contas a pagar e a receber, mês que vem, adicionar, apagar, "vem no cartão" e já pagas. */
function blocoContas(d) {
  const c = d.dia && d.dia.contas, o = [];
  const linhaFaturaPaga = (f) => {
    const valor = Math.abs(Number(f && f.valor) || 0), conta = f && f.conta ? ' · ' + f.conta : '';
    const detalhe = [f && f.data ? diaMes(f.data) : '', f && f.descricao ? f.descricao : 'pagamento de fatura', 'confirmada pela API do banco'].filter(Boolean).join(' · ');
    return el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, 'Fatura paga' + conta), el('div', { class: 'suave' }, detalhe)), mov(-valor));
  };
  if (c) {
    const ORIGEM = ORIGEM_CONTA;
    const conta = (l, rot) => el('div',{class:'conta-com-acoes'},
      linkConta(l,rot==='Recebi'?l.valor:-l.valor,quandoVence(l)+(ORIGEM[l.origem]?' · '+ORIGEM[l.origem]:'')),
      botao(rot,{acao:'pagar',id:l.n},{classe:'on',rotuloLongo:rot+': '+l.nome}));
    o.push(el('h2', {}, 'Contas a pagar'));
    if (c.aPagar.length) {
      const hoje = new Date(), iso = hoje.getFullYear()+'-'+doisDigitos(hoje.getMonth()+1)+'-'+doisDigitos(hoje.getDate());
      const linhas=c.aPagar.map(l=>({termo:[l.nome,l.data,ORIGEM[l.origem]].filter(Boolean).join(' '),
        tipo:l.data<iso?'atrasada':l.data===iso?'hoje':'futura',no:conta(l,'Paguei')}));
      o.push(el('div',{class:'cartao'},el('div',{class:'linha'},el('strong',{},'Total listado em aberto'),el('strong',{},numeroDisponivel(c.totais?.contasProximos30?.valor)?reais(c.totais.contasProximos30.valor):'Sem dado')),
        el('p',{class:'suave'},'Inclui a prestação da casa. As faturas de cartão ficam em Cartões.')),
        ...filtravel('contas-pagar','Buscar conta',[['','Todos os vencimentos'],['atrasada','Atrasadas'],['hoje','Vencem hoje'],['futura','A vencer']],linhas,'lista','Nenhuma conta em aberto.','Nenhuma conta corresponde aos filtros.'));
    }
    else o.push(vazio(c.podeCopiar ? 'Este mês ainda está sem contas.' : 'Nenhuma conta em aberto.'));
    if (c.podeCopiar) o.push(botao('Repetir as contas do mês passado (' + c.podeCopiar + ')', { acao: 'copiarMes' }, { classe: 'on' }));
    if (c.aReceber.length) o.push(el('h2', {}, 'A receber'),el('p',{class:'suave'},'Entradas previstas: '+(numeroDisponivel(totalConhecido(c.aReceber))?reais(totalConhecido(c.aReceber)):'Não disponível')+'. Não representam saldo recebido.'),lista(c.aReceber.map((l) => conta(l, 'Recebi'))));
    if (c.proximo && c.proximo.contas.length) {
      const tp = c.proximo.totais || { contas: { quantidade: c.proximo.contas.length, total: c.proximo.total }, recebidas: { quantidade: c.proximo.entradas?.length || 0, total: (c.proximo.entradas || []).reduce((s, x) => s + (numeroDisponivel(x.valor) ? x.valor : 0), 0) }, faturasPagas: { quantidade: 0, total: 0 } };
      const totalContasProx = (Number(tp.contas?.total) || 0) + (Number(tp.faturasPagas?.total) || 0);
      const totalEntradasProx = Number(tp.recebidas?.total) || 0;
      const linhasFaturasProx = [...(tp.faturasPagas?.itens || [])].sort((a, b) => String(a.data).localeCompare(String(b.data))).map(linhaFaturaPaga);
      const qtdContasProx = c.proximo.contas.length + (Number(tp.faturasPagas?.quantidade) || 0);
      const tituloProx = el('span', {}, maiuscula(nomeMes(c.proximo.mes)) + ': ' + qtdContasProx + ' contas, ', el('span', { class: 'sai' }, reais(totalContasProx)));
      const totalizadorProx = el('div', { class: 'cartao totais-mes', 'aria-label': 'Totais previstos de ' + nomeMes(c.proximo.mes) },
        el('div', { class: 'linha' }, el('strong', {}, 'Contas previstas (' + quantidade(c.proximo.contas.length, 'conta', 'contas') + (tp.faturasPagas?.quantidade ? ' + ' + quantidade(tp.faturasPagas.quantidade, 'fatura paga', 'faturas pagas') : '') + ')'), mov(-totalContasProx, 'valor')),
        totalEntradasProx ? el('div', { class: 'linha' }, el('strong', {}, 'Entradas previstas (' + quantidade(tp.recebidas?.quantidade || 0, 'entrada', 'entradas') + ')'), mov(totalEntradasProx, 'valor')) : null,
        tp.faturasPagas?.total ? el('p', { class: 'suave' }, 'Inclui ' + reais(tp.faturasPagas.total) + ' de faturas pagas confirmadas pela API.') : null);
      o.push(dobra('proximo', tituloProx,
        lista([...c.proximo.contas.map((l) => linkConta(l,-l.valor,'dia '+diaMes(l.data)+(ORIGEM[l.origem]?' · '+ORIGEM[l.origem]:''))), ...linhasFaturasProx]), totalizadorProx));
    }
    o.push(dobra('nova', 'Adicionar conta ou entrada', formConta()));
    const abertas = [...c.aPagar, ...c.aReceber].filter(l=>l.recorrencia && !l.recorrencia.protegida && !l.pago);
    if (abertas.length) o.push(dobra('apagar', 'Apagar uma conta errada', lista(abertas.map((l) => el('div', { class: 'item linha' }, el('div', {}, acentuar(l.nome), el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data))), botao('Apagar', { acao: 'apagarConta', id: l.n }, { rotuloLongo: 'Apagar: ' + l.nome, pergunta: 'Apagar ' + l.nome + ' de ' + reais(l.valor) + '? Só a deste mês.' }))))));
    if (c.cartoes && c.aPagar.length) o.push(dobra('vaicartao', 'Alguma conta vem no cartão?', lista([...new Set(c.aPagar.map((l) => l.nome))].map((n) => el('div', { class: 'item linha' }, el('span', {}, n), botao('Vem no cartão', { acao: 'noCartao', nome: n, vai: true }, { rotuloLongo: n + ' vem no cartão' }))))));
    if (c.feitas.length) {
      const tot = c.totaisFeitas || (() => {
        const soma = (tipo) => c.feitas.filter((x) => x.tipo === tipo).reduce((s, x) => s + (numeroDisponivel(x.valor) ? x.valor : 0), 0);
        return { pagas: { quantidade: c.feitas.filter((x) => x.tipo === 'despesa').length, total: soma('despesa'), faturasPagas: { quantidade: 0, total: 0 } }, recebidas: { quantidade: c.feitas.filter((x) => x.tipo === 'entrada').length, total: soma('entrada') } };
      })();
      const totalPago = Number(tot.pagas?.total) || 0, totalRecebido = Number(tot.recebidas?.total) || 0;
      const faturasFeitas = tot.pagas?.faturasPagas || { quantidade: 0, total: 0 };
      const tituloFeitas = el('span', {}, 'Já pagas e recebidas (' + (c.feitas.length + (Number(faturasFeitas.quantidade) || 0)) + ') · ', el('span', { class: 'sai' }, 'pago ' + reais(totalPago)), ' · ', el('span', { class: 'entra' }, 'recebido ' + reais(totalRecebido)));
      const textoParcial = (t) => t?.parcial ? 'Parcial: ' + reais(t.total) + ' (' + quantidade(t.semValor, 'sem valor', 'sem valor') + ')' : null;
      const totalizador = el('div', { class: 'cartao totais-mes', 'aria-label': 'Totais de contas pagas e recebidas' },
        el('div', { class: 'linha' }, el('strong', {}, 'Total pago (' + quantidade(tot.pagas?.contas?.quantidade ?? tot.pagas?.quantidade ?? 0, 'conta paga', 'contas pagas') + (faturasFeitas.quantidade ? ' + ' + quantidade(faturasFeitas.quantidade, 'fatura paga', 'faturas pagas') : '') + ')'), textoParcial(tot.pagas) ? el('span', { class: 'valor sai' }, textoParcial(tot.pagas)) : mov(-totalPago, 'valor')),
        el('div', { class: 'linha' }, el('strong', {}, 'Total recebido (' + quantidade(tot.recebidas?.quantidade ?? 0, 'entrada recebida', 'entradas recebidas') + ')'), textoParcial(tot.recebidas) ? el('span', { class: 'valor entra' }, textoParcial(tot.recebidas)) : mov(totalRecebido, 'valor')),
        faturasFeitas.total ? el('p', { class: 'suave' }, 'Inclui ' + reais(faturasFeitas.total) + ' de ' + quantidade(faturasFeitas.quantidade, 'fatura paga', 'faturas pagas') + ' confirmadas pela API do banco.') : null,
        numeroDisponivel(tot.saldo) ? el('div', { class: 'linha sobra' }, el('span', {}, 'Recebidas menos pagas'), mov(tot.saldo, 'valor')) : null);
      const linhasFeitas = c.feitas.map((l) => {
        const detalhe = quandoFoi(l) + (ORIGEM[l.origem] ? ' · ' + ORIGEM[l.origem] : '') + (l.previsto && l.previsto !== l.valor ? ' (esperava ' + reais(l.previsto) + ')' : '');
        const acao = l.doBanco && l.pago ? el('span', { class: 'suave' }, 'Conciliada no banco') : botao('Desfazer', { acao: 'naoPagar', id: l.n }, { classe: 'leve', rotuloLongo: 'Desfazer: ' + l.nome });
        return el('div', { class: 'item linha' }, el('div', {}, acentuar(l.nome), el('div', { class: 'suave' }, mov(l.tipo === 'entrada' ? l.valor : -l.valor), ' · ' + detalhe)), acao);
      });
      const linhasFaturasFeitas = [...(faturasFeitas.itens || [])].sort((a, b) => String(a.data).localeCompare(String(b.data))).map(linhaFaturaPaga);
      o.push(dobra('feitas', tituloFeitas, lista([...linhasFeitas, ...linhasFaturasFeitas]), totalizador));
    }
  }
  return o;
}
/** Lista de gastos com filtros (o filtro e a página vão na consulta ao /api/dados). */
function blocoGastosDoMes(d) {
  return [el('h2', {}, 'Gastos'), ...blocoGastos(d)];
}
/** "O que foi este gasto?": a próxima saída para classificar, com as categorias como botões. */
function blocoClassificar(d) {
  const o = [];
  const ex = (d.dia && d.dia.aExplicar) || [];
  if (ex.length) {
    o.push(el('h2', {}, 'O que foi este gasto?'), el('p', { class: 'suave' }, 'Toque na categoria. Na próxima compra na mesma loja eu já sei.'),
      lista(ex.slice(0, 1).map((g) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, g.nome), el('span', { class: 'valor' }, reais(g.valor))), el('div', { class: 'suave' }, g.detalhe ? (g.vezes > 1 ? g.vezes + ' compras. A última: ' : '') + g.detalhe : (g.vezes > 1 ? g.vezes + ' compras, a última no dia ' : 'Dia ') + diaMes(g.dia)),
        el('div', { class: 'botoes' }, d.dia.categorias.map(([k, n]) => botao(n, { acao: g.acao, id: g.id, cat: k })), g.acao === 'explicar' ? botao('Ignorar', { acao: g.acao, id: g.id, cat: 'ignorar' }, { classe: 'leve' }) : null)))));
    if (ex.length > 1) o.push(vazio('Depois deste, ' + (ex.length === 2 ? 'falta 1.' : 'faltam ' + (ex.length - 1) + '.')));
  }
  return o;
}
/** Gastos por categoria: o mesmo recorte da lista (o backend devolve gastos.categorias e gastos.totalLiquido). */
function blocoGastosPorCategoria(d) {
  const o = [];
  const gg = d.gastos || {}, cats = (gg.categorias || []).map((s) => ({ n: s.cat, v: Number(s.valor) || 0, sv: s.semValor || 0 })).filter((x) => x.v !== 0).sort((a, b) => b.v - a.v), max = Math.max(1, ...cats.map((x) => Math.abs(x.v)));
  // FIN07: o gráfico usa a mesma lista filtrada que o backend devolve (gastos.categorias e gastos.totalLiquido); nada é recalculado aqui
  o.push(el('h2', {}, 'Gastos por categoria (segue o filtro da lista)'), el('p', { class: 'suave' }, 'Os mesmos gastos da lista acima: ' + (numeroDisponivel(gg.totalLiquido) ? reais(gg.totalLiquido) : 'Não disponível') +
    (gg.semValor ? ' · ' + gg.semValor + ' registros sem valor; subtotal conhecido.' : '')));
  o.push(cats.length ? lista(cats.map((x) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, rotuloGasto(x.n)), mov(-x.v)),
    el('div', { class: 'barra saida' }, el('i', { style: 'width:' + Math.max(2, Math.round(Math.abs(x.v) / max * 100)) + '%' }))))) : vazio('Nenhum gasto neste filtro.'));
  return o;
}
/** Combustível do seu bolso e, sem cartão, o financiamento da casa (nas telas novas o financiamento fica em Longo prazo). */
function blocoOutrosGastos(d, comFinanciamento = true) {
  const c = d.dia && d.dia.contas, i = d.meses.length - 1, o = [];
  const outros = [], cb = d.combustivel[i];
  if (cb && (cb.bruto || cb.devolvido)) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Combustível do seu bolso'), el('span', { class: 'valor' }, reais(cb.liquido))), cb.devolvido ? el('div', { class: 'suave' }, 'Gastou ' + reais(cb.bruto) + ' e devolveram ' + reais(cb.devolvido)) : null));
  if (comFinanciamento && c && c.casa && !c.cartoes) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Financiamento da casa'), el('span', { class: 'valor' }, c.casa.saldoDevedor == null ? '' : reais(c.casa.saldoDevedor))), el('div', { class: 'suave' }, c.casa.pagas + ' de ' + c.casa.total + ' parcelas pagas')));
  if (outros.length) o.push(el('h2', {}, 'Outros'), lista(outros));
  return o;
}
