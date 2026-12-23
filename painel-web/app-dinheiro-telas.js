'use strict';
// ---------- Dinheiro: Mês, Contas, Extrato e Longo prazo ----------
// Os números vêm do payload e a tela não recalcula nada. Cada tela responde uma pergunta; o que é detalhe abre na janela lateral.
// Os hashes antigos (contas, cartoes, gastos, extrato, banco, projecao, financiamentos) abrem a tela, a vista ou a janela certa.
const TELAS_DINHEIRO = SUBABAS.dinheiro;
// Estado de cada fonte do vigia (vigia-fontes.js): "sem leitura" nunca aparece como "em dia".
const ESTADO_VIGIA = { atualizada: ['em dia', 'bom'], atrasada: ['atrasada', 'aviso'], sem_leitura: ['sem leitura válida', 'neutro'] };

/** A tela do extrato: a sub-aba Extrato (o endereço dela é traduzido para "mes" + apelido) ou um lançamento aberto (#dinheiro/extrato/<id>). */
function naTelaDoExtrato() {
  const [aba, parte, id, apelido] = destinoAtual();
  return aba === 'dinheiro' && (parte === 'extrato' || subAbaPublica(aba, parte, id, apelido) === 'extrato');
}

// ----- Peças do Dinheiro: janela que acompanha os dados, linhas "Mais detalhes" e barra de busca, mês e filtros -----
let janelaViva = null;
/** Janela lateral cujo conteúdo é refeito quando os dados mudam (marcar, classificar, salvar), sem fechar: guarda rolagem, dobras abertas e foco. */
function abrirJanelaViva(d, { titulo, valor = '', apoio = '', montar }) {
  const area = el('div', { class: 'din-janela' });
  const pintar = () => {
    for (const x of area.querySelectorAll('details')) { if (x.open) abertos.add(x.dataset.dobra); else abertos.delete(x.dataset.dobra); }
    const ativo = area.contains && area.contains(document.activeElement) ? document.activeElement : null, foco = ativo && ativo.dataset.foco;
    const cursor = ativo ? [ativo.selectionStart, ativo.selectionEnd] : [], rolagem = janelaViva ? janelaViva.janela.janela.scrollTop : 0;
    area.replaceChildren(...[montar(D || d)].flat(Infinity).filter((no) => no && no.nodeType));
    if (!janelaViva) return;
    janelaViva.janela.janela.scrollTop = rolagem;
    if (!ativo) return;
    const volta = foco && [...area.querySelectorAll('[data-foco]')].find((n) => n.dataset.foco === foco);
    (volta || janelaViva.janela.janela).focus({ preventScroll: true });
    if (volta && cursor[0] != null && typeof volta.setSelectionRange === 'function') volta.setSelectionRange(...cursor);
  };
  area.addEventListener('click', (ev) => { if (ev.target && ev.target.closest && ev.target.closest('a[href^="#"]')) fecharJanela(); });
  pintar();
  const janela = abrirJanelaDetalhe({ titulo, valor, apoio, corpo: area, aoFechar: () => { janelaViva = null; } });
  janelaViva = { janela, pintar };
  return janela;
}
/** Depois de redesenhar a tela, a janela aberta mostra os mesmos dados novos. */
const atualizarJanelaViva = () => setTimeout(() => { if (janelaViva && janelaDetalhe === janelaViva.janela) janelaViva.pintar(); }, 0);
/** Endereço antigo que hoje é uma janela (#dinheiro/cartoes, #dinheiro/projecao): abre uma vez por navegação, sem reabrir a cada leitura. */
function abrirJanelaPeloApelido(chave, apelido, abrir) {
  const marca = 'casa-abriu-din-' + chave;
  if (apelido !== chave) { rascunhos.delete(marca); return; }
  if (rascunhos.get(marca)) return;
  rascunhos.set(marca, '1');
  setTimeout(abrir, 0);
}
/** Linha que abre uma janela com o detalhe. */
const linhaAbre = (nome, apoio, valor, aoAbrir) => {
  const no = linhaItem({ nome, apoio, valor, aoAbrir, acao: el('span', { class: 'din-seta', 'aria-hidden': 'true' }, '›') });
  no.classList.add('din-linha-abre');
  no.querySelector('button')?.setAttribute('aria-haspopup', 'dialog');
  return no;
};
/** Um bloco só com o que é detalhe da tela; cada linha abre na janela lateral. */
const blocoMais = (...linhas) => { const l = linhas.filter(Boolean); return l.length ? blocoPn('Mais detalhes', '', null, ...l) : null; };
/** Botões lado a lado que trocam o que a tela mostra. */
const alternador = (rotulo, atual, opcoes, trocar) => el('div', { class: 'din-seg', role: 'group', 'aria-label': rotulo }, opcoes.map(([chave, nome]) =>
  el('button', { type: 'button', class: chave === atual ? 'on' : '', 'aria-pressed': String(chave === atual), 'data-foco': 'seg-' + chave, onclick: () => trocar(chave) }, nome)));
/** Busca e mês à vista; os outros filtros atrás do botão "Filtros", que diz quantos estão ligados. */
function barraFiltros(chave, busca, mes, campos, ativos, limpar) {
  const marca = 'filtros-' + chave, painel = el('div', { class: 'din-filtros', id: marca }, campos.map(([rotulo, c]) => el('label', {}, rotulo, c)));
  painel.hidden = !abertos.has(marca);
  const abrir = el('button', { type: 'button', class: 'btn-secundario din-abre-filtros', 'data-foco': marca, 'aria-controls': marca, 'aria-expanded': String(!painel.hidden), onclick: () => {
    painel.hidden = !painel.hidden;
    if (painel.hidden) abertos.delete(marca); else abertos.add(marca);
    abrir.setAttribute('aria-expanded', String(!painel.hidden));
  } }, 'Filtros' + (ativos ? ' · ' + ativos : ''));
  return el('div', { class: 'din-barra' }, busca, mes, abrir, limpar, painel);
}
const nomeMesAno = (m) => maiuscula(nomeMes(m)) + ' de ' + m.slice(0, 4);
const somarMes = (m, n) => { const x = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n; return Math.floor(x / 12) + '-' + doisDigitos(x % 12 + 1); };
/** "Hoje", "Ontem" ou "21/12, segunda". */
function diaDoExtrato(dia) {
  if (!dia) return 'Sem data';
  const h = new Date(), iso = (x) => x.getFullYear() + '-' + doisDigitos(x.getMonth() + 1) + '-' + doisDigitos(x.getDate()), agora = iso(h);
  if (dia === agora) return 'Hoje';
  if (dia === iso(new Date(h.getFullYear(), h.getMonth(), h.getDate() - 1))) return 'Ontem';
  return diaMes(dia) + (dia.slice(0, 4) === agora.slice(0, 4) ? '' : '/' + dia.slice(0, 4)) + ', ' + ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][new Date(dia + 'T12:00:00').getDay()];
}
/** Lista separada por dia, na ordem em que os itens chegam. */
function listaPorDia(itens, diaDe, linha) {
  const grupos = [];
  for (const i of itens) { const dia = diaDe(i) || ''; if (!grupos.length || grupos[grupos.length - 1][0] !== dia) grupos.push([dia, []]); grupos[grupos.length - 1][1].push(linha(i)); }
  return grupos.map(([dia, linhas]) => el('section', { class: 'din-dia', 'aria-label': diaDoExtrato(dia) }, el('h3', {}, diaDoExtrato(dia)), linhas));
}
const paginador = (texto, anterior, proxima) => el('div', { class: 'din-paginas' }, anterior, el('span', { class: 'suave', role: 'status' }, texto), proxima);
/** Lista cinza enquanto os dados chegam; quem usa leitor de tela ouve `texto`. */
const esqueletoLista = (texto, n = 6) => el('div', { class: 'din-pn-bloco din-esqueleto', role: 'status' }, el('span', { class: 'sr-only' }, texto),
  Array.from({ length: n }, () => el('div', { class: 'esq-linha', 'aria-hidden': 'true' }, el('div', { class: 'esq-textos' }, el('span', { class: 'esqueleto din-esq-nome' }), el('span', { class: 'esqueleto din-esq-apoio' })), el('span', { class: 'esqueleto esq-valor' }))));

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
/** O mesmo bloco com um total em reais no cabeçalho e um apoio discreto (quantidade, até quando) junto do título. */
const blocoTotal = (titulo, apoio, total, ...linhas) => el('section', { class: 'din-pn-bloco', 'aria-label': titulo },
  el('div', { class: 'din-pn-cab' }, el('h3', {}, titulo, apoio ? el('small', { class: 'din-cab-apoio' }, apoio) : null), total ? el('span', { class: 'din-pn-total' }, el('span', { class: 'din-pn-numero' }, total)) : null), ...linhas);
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
function abrirComoCalculamos(d) {
  return abrirJanelaDetalhe({ titulo: 'Como calculamos', corpo: el('div', { class: 'din-janela' },
    [['Pode gastar agora', 'Saldo em conta mais o próximo salário previsto, menos as contas e as faturas de cartão dos próximos 30 dias. VR, bonificação e reservas não entram.'], ['Entrou', 'O que o controle de contas prevê receber no mês.'],
      ['Saiu', 'Os gastos do mês já lançados.'], ['Sobra prevista', 'Entrou menos Saiu.']].map(([nome, t]) => el('p', { class: 'din-explica' }, el('strong', {}, nome), t)),
    blocoComoMesFecha(d)) });
}
/** Uma conta de somar e tirar: linhas e o resultado em destaque. */
const contaDeSomar = (linhas, resultado) => el('div', { class: 'din-soma' }, linhas.filter(Boolean).map(([nome, valor, apoio]) => el('div', { class: 'din-soma-linha' }, el('span', {}, nome, apoio ? el('small', {}, apoio) : null), el('span', { class: 'din-soma-valor' }, valor))),
  el('div', { class: 'din-soma-linha din-soma-total' }, el('strong', {}, resultado[0]), el('strong', { class: 'din-soma-valor' }, resultado[1])));
/** A conta do salário previsto pela folha: base, o que já foi pago nas férias, descontos e o líquido. Sempre "previsão". */
function contaDaFolha(s) {
  const f = s && s.folha, c = f && f.conta;
  if (!f) return s && s.semFolha ? el('p', { class: 'suave' }, 'Salário anotado: não usei a folha porque ' + s.semFolha + '.') : null;
  if (!c) return null;
  if (f.situacao) return el('section', { class: 'din-folha', 'aria-label': 'Folha do salário' }, el('h3', {}, 'Folha de ' + nomeMes(f.competencia)),
    contaDeSomar([['Proventos', reais(c.proventos)], ['− Descontos', reais(c.descontos)]], ['Líquido da folha', reais(s.valor)]), el('p', { class: 'suave' }, maiuscula(f.situacao) + '.'));
  const dias = quantidade(c.diasFerias, 'dia', 'dias');
  return el('section', { class: 'din-folha', 'aria-label': 'Previsão do salário' }, el('h3', {}, 'Previsão do salário de ' + diaMes(s.data)),
    contaDeSomar([['Salário base', reais(c.salarioBase)], c.diasFerias ? ['− Férias já pagas', reais(c.jaPagoNasFerias), dias] : null,
      ['− INSS', reais(c.inss)], ['− Imposto de renda', reais(c.ir)], c.consignado ? ['− Consignado', reais(c.consignado)] : null], ['Líquido previsto', reais(s.valor)]),
    f.faixa ? el('p', { class: 'suave' }, 'Pode ficar entre ' + reais(f.faixa.de) + ' e ' + reais(f.faixa.ate) + '. Uso o menor.') : null,
    el('p', { class: 'suave' }, 'É uma previsão pela última folha, sem horas extras, reembolso nem 13º.' + (c.diasFerias ? ' O recibo das férias já trouxe parte dos descontos.' : '')));
}
/** Longo prazo: o que a empresa deve pagar por mês. Mostra três meses; a janela traz os doze, previsto x caiu e os dias de férias. */
function blocoProventos(c) {
  const p = c && c.proventos; if (!p) return null;
  const meses = [...new Set(p.itens.map((x) => x.mes))], doMes = (m) => p.itens.filter((x) => x.mes === m);
  const linhaMes = (m) => { const l = doMes(m); return linhaItem({ nome: maiuscula(nomeMes(m)) + (m.slice(0, 4) !== c.mes.slice(0, 4) ? ' de ' + m.slice(0, 4) : ''),
    apoio: l.map((x) => x.nome + ' ' + diaMes(x.data) + (l.length > 1 ? ', ' + reais(x.valor) : '') + (x.situacao ? ', ' + x.situacao : x.folha && x.folha.menor ? ', ' + x.folha.menor : '')).join(' · '), valor: reais(l.reduce((s, x) => s + x.valor, 0)) }); };
  const hist = p.historico || [], avisos = [p.motivo ? el('p', { class: 'suave' }, 'Falta parte da previsão: ' + p.motivo + '.') : null, p.diasRestantes ? el('p', { class: 'suave' }, 'Férias: ainda há ' + quantidade(p.diasRestantes, 'dia', 'dias') + ' a tirar. Sem data marcada, não entram na conta.') : null].filter(Boolean);
  const abrir = () => abrirJanelaDetalhe({ titulo: 'Da empresa, mês a mês', apoio: 'Previsão pela folha, sem horas extras nem reembolso.', corpo: el('div', { class: 'din-janela' }, ...meses.map(linhaMes), ...avisos,
    ...(hist.length ? [el('h3', {}, 'Previsto e o que caiu'), ...hist.map((x) => linhaItem({ nome: x.nome + ' de ' + nomeMes(x.mes), valor: reais(x.real), apoio: 'previsto ' + reais(x.previsto) + (Math.abs(x.diferenca) < 0.005 ? ', certo' : ', ' + reais(Math.abs(x.diferenca)) + (x.diferenca > 0 ? ' a mais' : ' a menos')) + (x.reembolso ? ', fora ' + reais(x.reembolso) + ' de reembolso' : '') }))] : [])) });
  return blocoPn('Da empresa', 'previsão', el('button', { type: 'button', class: 'btn-link', 'aria-haspopup': 'dialog', onclick: abrir }, 'Ver 12 meses ›'), ...(meses.length ? meses.slice(0, 3).map(linhaMes) : [vazio('Sem previsão pela folha agora.')]), ...(meses.length ? [] : avisos));
}
/** O que ficou de fora de uma soma e por quê: valor a conferir e fatura que só vence depois da janela. */
function avisosDaSoma(t) {
  const soma = t && t.totalAPagar, fora = (t && t.cartoes && t.cartoes.foraDaJanela) || [];
  return [soma && soma.incompleto ? el('p', { class: 'aviso' }, 'Incompleto: ' + soma.motivos.join('; ') + '.') : null,
    ...fora.map((x) => el('p', { class: 'suave' }, 'Fora da soma: fatura ' + x.nome + ' de ' + reais(x.valor) + ', que só vence em ' + diaMes(x.vence) + '.'))].filter(Boolean);
}
/** Detalhe do "Pode gastar agora": saldo + salário previsto − contas − cartões. */
function abrirContaPodeGastar(d) {
  const t = totaisDinheiro(d), p = t.podeGastar, tela = podeGastarNaTela(t), ate = rotuloAte(t.faltaPagar);
  return abrirJanelaDetalhe({ titulo: 'Pode gastar agora', valor: tela.valor, corpo: el('div', { class: 'din-janela' },
    contaDeSomar([['Saldo em conta', reaisOuNada(p.saldo)], p.salario ? ['+ Salário previsto', reais(p.salario.valor), diaMes(p.salario.data)] : ['+ Salário previsto', 'nenhum', ate],
      ['− Contas', reaisOuNada(p.contas), ate], ['− Cartões', numeroDisponivel(p.cartoes) ? reais(p.cartoes) : 'a conferir', 'compras e parcelas']],
    [p.incompleto ? 'Com o que já se sabe' : 'Pode gastar', reaisOuNada(p.valor)]),
    tela.aviso ? el('p', { class: 'aviso' }, tela.aviso) : null, avisosDaSoma(t), contaDaFolha(p.salario),
    el('p', { class: 'suave' }, 'Conta só o próximo salário. VR, bonificação e reservas não entram. Quando o salário cai, ele passa a fazer parte do saldo.')) });
}
/** Mês: Pode gastar agora e Saldo atual, Entrou/Saiu/Sobra, de onde veio, Falta pagar (5), gastos por categoria com teto e o próximo mês em uma linha. */
function desenharDinheiroMes(d) {
  const t = totaisDinheiro(d), c = d.dia && d.dia.contas, fp = t && t.faltaPagar, pg = t && t.podeGastar, m = t && t.mes;
  const ate = rotuloAte(fp), pode = podeGastarNaTela(t), soma = t && t.totalAPagar;
  const hero = el('div', { class: 'din-hero' }, cartaoResumo({ rotulo: 'Pode gastar agora', destaque: true, valor: pode.valor, apoio: pode.apoio,
    lado: pg && numeroDisponivel(pg.saldo) ? { rotulo: 'Saldo atual', valor: reais(pg.saldo), apoio: 'em conta no banco' } : null }),
  pode.aviso ? el('p', { class: 'aviso' }, pode.aviso) : null,
  pg && numeroDisponivel(pg.saldo) && soma ? el('button', { type: 'button', class: 'btn-link din-ver-conta', 'aria-haspopup': 'dialog', onclick: () => abrirContaPodeGastar(d) }, 'Ver a conta ›') : null);
  const sobra = m && numeroDisponivel(m.sobra) ? m.sobra : null;
  const larg = m && numeroDisponivel(m.entrou) && m.entrou > 0 && numeroDisponivel(m.saiu) ? Math.min(100, Math.max(0, m.saiu / m.entrou * 100)) : null;
  const celula = (rotulo, no, cls = '') => el('div', { class: 'din-esb-celula ' + cls }, el('span', { class: 'din-esb-rotulo' }, rotulo), no);
  const fecha = el('section', { class: 'din-pn-bloco din-fecha', 'aria-label': 'Como o mês fecha' },
    el('div', { class: 'din-pn-cab' }, el('h3', {}, 'Como ' + (m && m.rotulo ? m.rotulo.split(' de ')[0] : 'o mês') + ' fecha'),
      el('button', { type: 'button', class: 'btn-link', 'aria-haspopup': 'dialog', onclick: () => abrirComoCalculamos(d) }, 'Como calculamos')),
    larg === null ? null : el('div', { class: 'din-pilha', 'aria-hidden': 'true' }, el('span', { class: 'din-pilha-saiu', style: 'width:' + larg.toFixed(1) + '%' }), el('span', { class: 'din-pilha-sobra', style: 'width:' + (100 - larg).toFixed(1) + '%' })),
    el('div', { class: 'din-esb' },
      celula('Entrou', m && numeroDisponivel(m.entrou) ? mov(m.entrou, 'din-esb-valor') : el('span', { class: 'din-esb-valor' }, 'Não disponível')),
      celula('Saiu', m && numeroDisponivel(m.saiu) ? mov(-m.saiu, 'din-esb-valor') : el('span', { class: 'din-esb-valor' }, 'Não disponível')),
      celula('Sobra prevista', el('span', { class: 'din-esb-valor' + (sobra > 0 ? ' entra' : sobra < 0 ? ' sai' : '') }, reaisOuNada(sobra)))));
  const lista5 = fp && Array.isArray(fp.contas) ? fp.contas.slice(0, 5) : [];
  const falta = blocoPn('Falta pagar' + (ate ? ' · ' + ate : ''), fp ? reaisOuNada(fp.total) : '', fp && fp.quantidade > 0 ? verTudo('dinheiro/contas', 'Ver as ' + fp.quantidade + ' ›') : null,
    ...(fp ? (lista5.length ? lista5.map((x) => linhaFalta(x, c)) : [vazio('Nenhuma conta para os próximos 30 dias.')]) : [vazio('Sem leitura das contas agora.')]),
    soma && numeroDisponivel(soma.total) ? linhaItem({ nome: 'Total com os cartões', apoio: 'faturas: ' + (numeroDisponivel(soma.cartoes) ? reais(soma.cartoes) : 'a conferir') + (soma.incompleto ? ' · incompleto' : ''), valor: reais(soma.total) }) : null);
  const mesNome = m && m.rotulo ? ' em ' + m.rotulo.split(' de ')[0] : '', entradas = m && Array.isArray(m.entradas) ? m.entradas : null;
  const maiorEntrada = Math.max(1, ...(entradas || []).map((x) => x.valor));
  const veio = blocoPn('De onde veio' + mesNome, m && numeroDisponivel(m.entrou) ? reais(m.entrou) : '', null,
    ...(entradas && entradas.length ? entradas.map((x) => linhaCategoria(() => abrirEntrada(x, mesNome), 'Ver de onde veio: ' + acentuar(x.nome) + ', ' + reais(x.valor),
      el('div', { class: 'din-cat-linha' }, el('span', { class: 'din-cat-nome' }, acentuar(x.nome)), el('span', { class: 'din-cat-valor' }, reais(x.valor), x.nota ? el('small', {}, x.nota) : null)),
      el('div', { class: 'din-trilha', 'aria-hidden': 'true' }, el('div', { class: 'din-enche', style: 'width:' + Math.max(2, Math.round(x.valor / maiorEntrada * 100)) + '%' }))))
      : [vazio(entradas ? 'Nenhuma entrada neste mês.' : 'Sem o detalhe das entradas agora.')]));
  const cats = t && Array.isArray(t.categorias) ? t.categorias.slice(0, 5) : [];
  const escala = Math.max(1, ...cats.map((x) => Number(x.total) || 0), ...cats.map((x) => Number(x.teto) || 0));
  const gastos = blocoPn('Para onde foi' + mesNome, m && numeroDisponivel(m.saiu) ? reais(m.saiu) : '', verTudo('dinheiro/gastos', 'Ver todas ›'),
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
    el('div', { class: 'din-par' }, orcamentoDaCasa(d), economiaDaCasa(d))];
}
/** De onde vem o valor de uma conta, em duas palavras; a explicação inteira está na tela da conta. */
const origemCurta = (origem, fixo) => { const t = { anterior: 'valor estimado', chegou: 'conta chegou', fixa: 'valor fixo' }[origem] || ORIGEM_CONTA[origem] || (fixo ? 'fixa' : ''); return t ? ' · ' + t : ''; };
function linhaFalta(x, c) {
  const cheia = c && Array.isArray(c.aPagar) ? c.aPagar.find((l) => l.n === x.n) : null;
  const origem = origemCurta(cheia && cheia.origem, x.fixo);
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
  const origem = origemCurta(l.origem, l.fixo);
  const no = linhaItem({ nome: acentuar(l.nome), apoio: 'vence ' + diaMes(l.data || l.vence) + origem, valor: numeroDisponivel(l.valor) ? reais(l.valor) : 'sem valor', href: 'dinheiro/contas/' + l.n,
    acao: [botaoPequeno(rotulo, { acao, id: l.n }, { classe: 'btn-principal', rotuloLongo: (acao === 'pagar' && rotulo === 'Paguei' ? 'Marcar como paga: ' : 'Marcar como recebida: ') + l.nome }),
      el('button', { type: 'button', class: 'btn-link din-mais', 'aria-label': 'Mais opções de ' + l.nome, onclick: () => abrirOpcoesConta(l, c) }, '⋯')] });
  no.classList.add('din-linha-conta'); no.setAttribute('data-termo', [l.nome, l.data || l.vence].filter(Boolean).join(' '));
  return no;
}
function janelaNovaConta() {
  return abrirJanelaDetalhe({ titulo: 'Nova conta', apoio: 'Conta a pagar ou dinheiro que entra', corpo: formConta(fecharJanela) });
}
const abrirCartoes = (d) => abrirJanelaViva(d, { titulo: 'Cartões e faturas', montar: (x) => { const l = blocoCartoesDoMes(x).slice(1); return el('div', { class: 'din-tela' }, l.length ? l : vazio('Nenhum cartão lido do banco agora.')); } });
/** Contas: A pagar (próximos 30 dias), Pagas e Meses anteriores; ao lado, cartões, a receber e o que é detalhe. */
function desenharDinheiroContas(d, { apelido = '' } = {}) {
  abrirJanelaPeloApelido('cartoes', apelido, () => abrirCartoes(D || d));
  const t = totaisDinheiro(d), c = d.dia && d.dia.contas, fp = t && t.faltaPagar;
  if (!c) return [vazio('Ainda não li as contas. Tente em alguns minutos.')];
  const visao = ['pagar', 'pagas', 'anteriores'].includes(rascunhos.get('din-contas-visao')) ? rascunhos.get('din-contas-visao') : 'pagar';
  const aPagar = fp && Array.isArray(fp.contas) ? fp.contas : (c.aPagar || []).map((l) => ({ ...l, vence: l.data }));
  const feitas = Array.isArray(c.feitas) ? c.feitas : [];
  const topo = el('div', { class: 'din-contas-topo' },
    alternador('Quais contas mostrar', visao, [['pagar', 'A pagar · ' + (fp ? fp.quantidade : aPagar.length)], ['pagas', 'Pagas · ' + feitas.length], ['anteriores', 'Meses anteriores']],
      (chave) => { rascunhos.set('din-contas-visao', chave); forcarTela(); desenhar(); }),
    el('button', { type: 'button', class: 'btn-principal', onclick: janelaNovaConta }, '+ Nova conta'));
  const filtrar = (area, campoBusca) => campoBusca.addEventListener('input', () => {
    for (const no of area.querySelectorAll('.din-linha-conta')) no.hidden = !combinaBusca(no.getAttribute('data-termo') || '', campoBusca.value || '');
  });
  const o = [], lado = [];
  if (visao === 'pagar') {
    // os grupos e os totais vêm prontos (totais-painel.js); sem eles, separa pelas datas e mostra só a quantidade
    const hoje = new Date(), iso = (x) => x.getFullYear() + '-' + doisDigitos(x.getMonth() + 1) + '-' + doisDigitos(x.getDate());
    const hojeIso = iso(hoje), limite = iso(new Date(hoje.getTime() + 10 * 86400000));
    const grupos = fp && Array.isArray(fp.grupos) ? fp.grupos.map((g) => [g.titulo, aPagar.filter((x) => g.contas.includes(x.n)), g.total]) : [['Atrasadas', aPagar.filter((x) => x.vence < hojeIso)], ['Vence até ' + diaMes(limite), aPagar.filter((x) => x.vence >= hojeIso && x.vence <= limite)],
      ['Depois' + (fp && fp.ate ? ', até ' + diaMes(fp.ate) : ''), aPagar.filter((x) => x.vence > limite)]].filter(([, l]) => l.length);
    const busca = campo('din-contas-busca', 'input', { type: 'search', placeholder: 'Buscar conta', autocomplete: 'off', 'aria-label': 'Buscar conta' });
    const linhasDo = (l) => l.map((x) => linhaContaDin({ ...(c.aPagar || []).find((y) => y.n === x.n), ...x }, c)), varios = grupos.length > 1;
    const area = el('div', { class: 'din-contas-lista' }, blocoTotal('Contas ' + rotuloAte(fp), quantidade(fp ? fp.quantidade : aPagar.length, 'conta', 'contas'), fp ? reaisOuNada(fp.total) : '',
      ...(grupos.length ? grupos.map(([titulo, l, total]) => el('div', { class: 'din-grupo' }, varios || titulo === 'Atrasadas' ? el('div', { class: 'din-grupo-cab' }, el('h4', {}, titulo),
        el('span', {}, el('small', {}, quantidade(l.length, 'conta', 'contas')), varios && total !== undefined ? el('strong', {}, reaisOuNada(total)) : null)) : null, linhasDo(l))) : [vazio('Nenhuma conta para os próximos 30 dias.')])));
    filtrar(area, busca);
    o.push(el('div', { class: 'din-busca-contas' }, busca), area);
    const soma = t && t.totalAPagar;
    if (soma) lado.push(blocoTotal('Total a pagar', rotuloAte(fp) + (soma.incompleto ? ' · incompleto' : ''), '', contaDeSomar([['Contas', reaisOuNada(soma.contas)], ['Cartões', numeroDisponivel(soma.cartoes) ? reais(soma.cartoes) : t.cartoes && t.cartoes.lidos ? 'a conferir' : 'Não disponível']],
      ['Contas + cartões', reaisOuNada(soma.total)]), avisosDaSoma(t)));
    if (Array.isArray(c.aReceber) && c.aReceber.length) lado.push(blocoPn('A receber', '', null, ...c.aReceber.map((l) => linhaContaDin(l, c, { rotulo: 'Recebi' }))));
    if (c.podeCopiar) o.push(botao('Repetir as contas do mês passado (' + c.podeCopiar + ')', { acao: 'copiarMes' }, { classe: 'btn-secundario', pergunta: 'Copiar as contas do mês passado para este mês?' }));
  } else if (visao === 'pagas') {
    const pago = c.totaisFeitas && c.totaisFeitas.pagas;
    const faturas = (pago && pago.faturasPagas && pago.faturasPagas.itens) || [];
    o.push(blocoPn('Pagas e recebidas', pago && numeroDisponivel(pago.total) ? 'pago ' + reais(pago.total) : '', null,
      ...(feitas.length || faturas.length ? [...feitas.map((l) => linhaItem({ nome: acentuar(l.nome), apoio: quandoFoi(l), href: 'dinheiro/contas/' + l.n, valor: numeroDisponivel(l.valorBanco ?? l.valor) ? (l.tipo === 'entrada' ? '+ ' : '− ') + reais(l.valorBanco ?? l.valor) : 'sem valor',
        acao: l.doBanco && l.pago ? selo('✓ no banco', 'ok') : botaoPequeno('Desfazer', { acao: 'naoPagar', id: l.n }, { classe: 'btn-link', rotuloLongo: 'Desfazer: ' + l.nome, pergunta: 'Desfazer a baixa de ' + acentuar(l.nome) + '? A conta volta para "a pagar".' }) })),
        ...faturas.map((f) => linhaItem({ nome: 'Fatura paga' + (f.conta ? ' · ' + f.conta : ''), apoio: [f.data ? diaMes(f.data) : '', f.descricao || ''].filter(Boolean).join(' · '), valor: '− ' + reais(Math.abs(Number(f.valor) || 0)), selo: selo('✓ no banco', 'ok') }))] : [vazio('Nenhuma conta paga neste mês.')])));
  } else o.push(c.anteriores && c.anteriores.length ? conferirMeses(c) : vazio('Nenhum mês anterior para conferir.'));
  const k = c.cartoes, casa = d.dia && d.dia.contasCasa;
  const kt = t && t.cartoes, foraDaSoma = (nome) => ((kt && kt.foraDaJanela) || []).some((y) => y.nome === nome);
  const valorDaFatura = (x) => (x.aConferir || !numeroDisponivel(x.valorFatura) ? 'a conferir' : (x.valorFatura < 0 ? 'crédito de ' : '') + reais(Math.abs(x.valorFatura)));
  if (k) lado.unshift(blocoTotal('Cartões', kt && kt.aConferir.length ? 'incompleto' : '', kt ? (kt.total === null ? 'a conferir' : reais(kt.total)) : reaisOuNada(k.totalDevido),
    ...(k.lista || []).map((x) => linhaAbre(x.nome, [x.fecha ? 'fecha ' + diaMes(x.fecha) : '', x.vence ? 'vence ' + diaMes(x.vence) : '', foraDaSoma(x.nome) ? 'vence depois da janela: fora do total' : ''].filter(Boolean).join(' · '), valorDaFatura(x), () => abrirCartoes(D || d))),
    linhaAbre('Faturas, compras e parcelas', (k.parcelas || []).length ? quantidade(k.parcelas.length, 'compra parcelada', 'compras parceladas') : 'O que já está em cada fatura', '', () => abrirCartoes(D || d))));
  const antigas = c.atrasadas || [], pedidos = casa ? (casa.faltando || []).length + (casa.recebidas || []).length : 0;
  lado.push(blocoMais(
    antigas.length ? linhaAbre('Antigas sem marcação', quantidade(antigas.length, 'conta', 'contas') + ' fora do total a pagar', '', () => abrirJanelaViva(d, { titulo: 'Antigas sem marcação', apoio: 'Ficam fora do total a pagar. Marque as que já pagou.',
      montar: (x) => { const y = x.dia.contas, l = y.atrasadas || []; return l.length ? el('div', { class: 'din-tela' }, l.map((i) => linhaContaDin(i, y))) : vazio('Tudo marcado.'); } })) : null,
    pedidos ? linhaAbre('Faturas da casa', (casa.faltando || []).length ? quantidade(casa.faltando.length, 'conta ainda não chegou', 'contas ainda não chegaram') : 'Pedir e acompanhar', '', () => abrirJanelaViva(d, { titulo: 'Faturas da casa', montar: (x) => el('div', { class: 'din-tela' }, faturasDaCasa(x.dia.contasCasa)) })) : null));
  const colunaLado = lado.filter(Boolean);
  return [topo, colunaLado.length ? el('div', { class: 'din-contas' }, el('div', { class: 'din-coluna' }, o), el('div', { class: 'din-coluna' }, colunaLado)) : o];
}

// ----- Extrato -----
// Uma lista por vez, para não misturar as fontes: tudo o que entrou e saiu (banco, cartões e anotados, sem contar duas vezes), só os gastos anotados, ou o banco mês a mês.
const VISTAS_EXTRATO = [['tudo', 'Entradas e saídas'], ['gastos', 'Só gastos'], ['banco', 'Por mês']];
/** Vista escolhida; um link antigo (#dinheiro/gastos, #dinheiro/banco) escolhe a dele uma vez por navegação. */
function vistaDoExtrato(apelido) {
  const marca = 'casa-abriu-din-vista';
  if (!rascunhos.get(marca)) { rascunhos.set(marca, '1'); rascunhos.set('din-extrato-vista', apelido === 'gastos' || apelido === 'banco' ? apelido : 'tudo'); }
  return rascunhos.get('din-extrato-vista') || 'tudo';
}
function desenharDinheiroExtrato(d, { apelido = '' } = {}) {
  const vista = vistaDoExtrato(apelido), t = totaisDinheiro(d), sem = t && t.semCategoria, fila = filaClassificar(d);
  retomarClassificar(d);
  const faixa = sem && sem.quantidade > 0 ? el('div', { class: 'din-pn-bloco din-faixa' }, linhaItem({ nome: quantidade(sem.quantidade, 'gasto sem categoria', 'gastos sem categoria'), apoio: reaisOuNada(sem.total), acao: fila.length ? botaoClassificar(d, 'Classificar agora', 'btn-secundario') : null })) : null;
  const banco = () => (d.banco && d.banco.conectado ? blocoBanco(d.banco).slice(1) : vazio('Banco não conectado agora.'));
  return [alternador('O que mostrar', vista, VISTAS_EXTRATO, (v) => { rascunhos.set('din-extrato-vista', v); forcarTela(); desenhar(); }), vista === 'banco' ? null : faixa,
    el('div', { class: 'din-extrato' }, vista === 'gastos' ? blocoGastosDoMes(d).slice(1) : vista === 'banco' ? banco() : abaExtrato(d))];
}

const fimDoMes = (m) => m + '-' + doisDigitos(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate());
/** O período pedido, do jeito que o campo Mês mostra: 'AAAA-MM', 'tudo' ou 'outro' (datas escolhidas em Filtros). */
function periodoDoExtrato() {
  const de = String(rascunhos.get('extrato-de') || ''), ate = String(rascunhos.get('extrato-ate') || '');
  if (!de && !ate) return rascunhos.get('extrato-tudo') ? 'tudo' : inicioDoMes().slice(0, 7);
  const m = de.slice(0, 7);
  return de === m + '-01' && ate === fimDoMes(m) ? m : 'outro';
}
function campoMesExtrato() {
  const atual = inicioDoMes().slice(0, 7), periodo = periodoDoExtrato(), meses = Array.from({ length: 12 }, (_, n) => somarMes(atual, -n));
  if (/^\d{4}-/.test(periodo) && !meses.includes(periodo)) meses.push(periodo);
  const c = el('select', { 'aria-label': 'Mês', 'data-foco': 'extrato-mes' }, meses.map((m) => el('option', { value: m }, nomeMesAno(m))), el('option', { value: 'tudo' }, 'Todo o período'), periodo === 'outro' ? el('option', { value: 'outro' }, 'Datas escolhidas') : null);
  c.value = periodo;
  c.addEventListener('change', () => {
    if (c.value === 'outro') return;
    if (c.value === 'tudo') mudarExtrato({ de: '', ate: '', tudo: '1', id: '' });
    else mudarExtrato(c.value === atual ? { de: '', ate: '', tudo: '', id: '' } : { de: c.value + '-01', ate: fimDoMes(c.value), tudo: '', id: '' });
  });
  return c;
}
/** Uma linha do extrato; o que o banco mandou e os avisos abrem na janela. */
function linhaLancamento(x, comData = false) {
  const marcas = marcasDoLancamento(x).map(([t]) => t.split(':')[0]);
  const no = linhaItem({ nome: tituloDoLancamento(x), apoio: [comData && x.data ? diaMes(x.data) : '', marcas.join(' · '), contaOuCartao(x.conta || x.cartao), x.categoria ? rotuloGasto(x.categoria) : ''].filter(Boolean).join(' · '),
    valor: x.centavos === null ? 'sem valor' : mov(x.centavos / 100), aoAbrir: () => abrirLancamento(x) });
  if (x.fora) no.classList.add('din-fora');
  if (x.id && x.id === destaqueExtrato) no.classList.add('lancamento-aberto');
  no.setAttribute('data-lancamento', x.id || '');
  return no;
}
function abrirLancamento(x) {
  const gastoId = /^g:([1-9]\d*)$/.exec(x.id)?.[1], fora = x.fora ? FORA_DO_TOTAL[x.fora] : null;
  const ver = gastoId ? atalho('dinheiro/gastos/' + gastoId, 'Ver lançamento', 'btn-secundario') : null;
  if (ver) ver.addEventListener('click', fecharJanela);
  return abrirJanelaDetalhe({ titulo: tituloDoLancamento(x), valor: x.centavos === null ? 'Valor indisponível' : (x.centavos > 0 ? '+ ' : x.centavos < 0 ? '− ' : '') + emReais(Math.abs(x.centavos)),
    apoio: [x.data ? String(x.data).split('-').reverse().join('/') : 'Sem data', contaOuCartao(x.conta || x.cartao), x.categoria ? rotuloGasto(x.categoria) : ''].filter(Boolean).join(' · '),
    corpo: el('div', { class: 'din-janela' }, marcasDoLancamento(x).map(([t, tom]) => etiqueta(t, tom)), fora ? el('p', { class: 'suave' }, fora[1]) : null,
      x.descricao ? el('p', { class: 'quebra suave' }, 'Como veio do banco: ' + x.descricao) : null), acoes: ver ? [ver] : [] });
}
const botaoTentarExtrato = () => el('button', { type: 'button', class: 'btn-secundario', onclick: () => tentarExtrato() }, 'Tentar de novo');
/** Extrato: totais do período, busca e mês, a lista por dia. Fontes, o que ficou fora e parcelas futuras abrem em "Mais detalhes". */
function abaExtrato(d = D) {
  const e = extratoPainel, j = e.dados;
  if (!j || j.carregando) {
    if (e.situacao === 'erro') return el('div', { class: 'din-pn-bloco din-falha', role: 'alert' }, el('p', {}, 'Não consegui carregar o extrato.'), botaoTentarExtrato());
    const demora = e.desde && Date.now() - e.desde > 40000;
    return [demora ? el('div', { class: 'din-pn-bloco din-falha', role: 'status' }, el('p', {}, 'O banco está demorando para responder. Continuo tentando; "Só gastos" já está pronto.'), botaoTentarExtrato()) : null, esqueletoLista('Carregando o extrato…')];
  }
  const aberto = lancamentoAberto();
  if (aberto) return e.consulta === consultaExtrato() ? extratoAberto(aberto, j) : e.situacao === 'erro' ? el('div', { class: 'din-pn-bloco din-falha', role: 'alert' }, el('p', {}, 'Não consegui abrir o lançamento.'), botaoTentarExtrato()) : esqueletoLista('Abrindo o lançamento…', 1);
  const r = j.resumo, ativo = j.filtros?.indicador || '', atrasado = e.consulta !== consultaExtrato();
  const q = campo('extrato-q', 'input', { type: 'search', placeholder: 'Buscar no extrato', autocomplete: 'off', 'aria-label': 'Buscar no extrato por descrição, conta ou categoria' });
  const de = campo('extrato-de', 'input', { type: 'date' }), ate = campo('extrato-ate', 'input', { type: 'date' });
  const fonte = campoGastos('extrato-fonte', {}, FONTES_EXTRATO), ordem = campoGastos('extrato-ordem', {}, ORDENS_EXTRATO);
  let espera = null;
  const aplicar = () => { clearTimeout(espera); espera = setTimeout(() => mudarExtrato({ id: '', q: q.value.trim(), de: de.value, ate: ate.value, fonte: fonte.value, ordem: ordem.value === 'data-desc' ? '' : ordem.value }), 350); };
  for (const c of [q, de, ate, fonte, ordem]) c.addEventListener('input', aplicar);
  const periodo = periodoDoExtrato(), ativos = [fonte.value, ordem.value !== 'data-desc', periodo === 'outro', ativo].filter(Boolean).length;
  const limpar = ativos || q.value || periodo !== inicioDoMes().slice(0, 7) ? el('button', { type: 'button', class: 'btn-link', 'aria-label': 'Limpar filtros', onclick: () => { limparFiltrosExtrato(); carregarExtrato(true); recarregarTelaExtrato(); } }, 'Limpar') : null;
  // banco nunca lido e nada na lista: o zero seria inventado
  const semLeitura = j.fontes?.extrato && j.fontes.extrato.estado !== 'real' && !j.fontes.extrato.em && !j.total;
  const total = (rotulo, t, indicador) => el('button', { type: 'button', class: 'din-esb-celula din-esb-botao', 'aria-pressed': String(ativo === indicador), 'data-foco': 'extrato-total-' + indicador, title: ativo === indicador ? 'Mostrar tudo de novo' : 'Mostrar só estes lançamentos',
    onclick: () => mudarExtrato({ indicador: ativo === indicador ? '' : indicador }) }, el('span', { class: 'din-esb-rotulo' }, rotulo), semLeitura ? el('span', { class: 'din-esb-valor' }, 'Não disponível') : mov(t.centavos / 100, 'din-esb-valor'), semLeitura ? null : el('span', { class: 'din-esb-rotulo' }, quantidade(t.quantidade, 'lançamento', 'lançamentos')));
  const porData = ordem.value.startsWith('data');
  const corpo = !j.itens.length ? vazio(ativos || q.value ? 'Nenhum lançamento com estes filtros.' : 'Nenhum lançamento neste período.') : porData ? listaPorDia(j.itens, (x) => x.data, (x) => linhaLancamento(x))
    : j.itens.map((x) => linhaLancamento(x, true));
  const virar = (rotulo, longo, n, fim) => el('button', { type: 'button', class: 'btn-secundario', disabled: fim, 'aria-label': longo, 'data-foco': 'extrato-' + rotulo, onclick: () => mudarExtrato({ pagina: String(n) }, false) }, rotulo);
  const antiga = j.fontes?.extrato?.estado && j.fontes.extrato.estado !== 'real' ? j.fontes.extrato : null;
  return [
    rascunhos.get('extrato-id') ? el('p', { class: 'aviso', role: 'status' }, 'Mostrando só o lançamento aberto pela busca. ', el('button', { type: 'button', class: 'btn-link', onclick: () => mudarExtrato({ id: '' }) }, 'Ver o extrato completo')) : null,
    e.situacao === 'erro' ? el('div', { class: 'din-pn-bloco din-falha', role: 'alert' }, el('p', {}, atrasado ? 'Não consegui trazer o que você pediu. A lista abaixo é a anterior.' : 'A última atualização falhou; estes dados podem estar velhos.'), botaoTentarExtrato()) : null,
    antiga && e.situacao !== 'erro' ? el('p', { class: 'aviso din-aviso' }, antiga.conectado === false ? 'Banco não conectado: aqui estão só os gastos anotados.' : antiga.em ? 'O banco foi lido pela última vez ' + quandoLeitura(antiga.em) + '. Pode faltar algo novo.' : 'O banco ainda não foi lido. Pode faltar algo.') : null,
    el('section', { class: 'din-pn-bloco', 'aria-label': 'Totais do período' }, el('div', { class: 'din-esb' }, total('Entrou', r.receitas, 'receitas'), total('Saiu', r.despesas, 'despesas'),
      el('div', { class: 'din-esb-celula' }, el('span', { class: 'din-esb-rotulo' }, r.saldo.centavos < 0 ? 'Faltou' : 'Sobrou'), el('span', { class: 'din-esb-valor' }, semLeitura ? 'Não disponível' : emReais(Math.abs(r.saldo.centavos))), semLeitura ? null : el('span', { class: 'din-esb-rotulo' }, r.parcial ? 'total parcial: ' + r.semValor + ' sem valor' : 'entrou − saiu')))),
    barraFiltros('extrato', q, campoMesExtrato(), [['De', de], ['Até', ate], ['Origem', fonte], ['Ordem', ordem]], ativos, limpar),
    el('section', { class: 'din-pn-bloco din-lista' + (atrasado && e.situacao !== 'erro' ? ' din-atualizando' : ''), 'aria-label': 'Lançamentos', 'aria-busy': atrasado && e.situacao !== 'erro' ? 'true' : null }, corpo,
      !j.total ? null : paginador(quantidade(j.total, 'lançamento', 'lançamentos') + (j.paginas > 1 ? ' · página ' + j.pagina + ' de ' + j.paginas : ''), j.paginas > 1 ? virar('Anterior', 'Página anterior', j.pagina - 1, j.pagina <= 1) : null, j.paginas > 1 ? virar('Próxima', 'Próxima página', j.pagina + 1, j.pagina >= j.paginas) : null)),
    maisDoExtrato(d, j, ativo),
  ];
}
function maisDoExtrato(d, j, ativo) {
  const fora = Object.entries(j.resumo.fora || {}).filter(([, t]) => t.quantidade > 0), futuras = j.parcelasFuturas, m = totaisDinheiro(d) && totaisDinheiro(d).mes;
  const abrirFora = () => abrirJanelaDetalhe({ titulo: 'Fora do total', apoio: 'Estes lançamentos aparecem na lista, mas não entram em Entrou nem em Saiu.', corpo: el('div', { class: 'din-janela' }, fora.map(([k, t]) => el('section', { class: 'din-explica' },
    el('div', { class: 'linha' }, el('strong', {}, FORA_DO_TOTAL[k]?.[0] || k), el('span', {}, emReais(t.centavos))), el('p', { class: 'suave' }, FORA_DO_TOTAL[k]?.[1] || ''),
    el('button', { type: 'button', class: 'btn-secundario', onclick: () => { fecharJanela(); mudarExtrato({ indicador: ativo === 'fora:' + k ? '' : 'fora:' + k }); } }, ativo === 'fora:' + k ? 'Voltar a todos' : 'Ver os ' + t.quantidade)))) });
  const abrirFuturas = () => abrirJanelaDetalhe({ titulo: 'Parcelas futuras (estimativa)', valor: emReais(futuras.centavos), apoio: 'Total estimado de todas: ' + quantidade(futuras.total, 'parcela', 'parcelas') + '. Calculadas pelo número da parcela; o banco só confirma quando entra na fatura.' + (futuras.truncado ? ' (lista truncada em ' + futuras.exibidas + ' itens)' : ''),
    corpo: el('div', { class: 'din-janela din-lista' }, listaPorDia(futuras.itens, (x) => x.data, (x) => linhaLancamento(x)), futuras.total > futuras.itens.length ? el('p', { class: 'suave' }, 'Mostrando ' + futuras.itens.length + ' de ' + futuras.total + '.') : null) });
  const n = (tipo) => (j.avisos || []).filter((a) => a.tipo === tipo).length, pares = n('possivel-duplicata');
  const abrirFontes = () => abrirJanelaDetalhe({ titulo: 'Como calculamos', corpo: el('div', { class: 'din-janela' },
    el('p', { class: 'din-explica' }, el('strong', {}, 'O que entra nesta lista'), 'Banco, cartões e gastos anotados, sem contar duas vezes. Saiu já desconta os estornos.'),
    m && (numeroDisponivel(m.entrou) || numeroDisponivel(m.saiu)) ? el('p', { class: 'din-explica' }, el('strong', {}, 'Por que pode ser diferente de Mês'), 'Dinheiro › Mês usa o controle de contas e os gastos anotados: entrou ' + reaisOuNada(m.entrou) + ' e saiu ' + reaisOuNada(m.saiu) + '. Aqui vale o que o banco mostrou.') : null,
    j.resumo.parcial ? el('p', { class: 'din-explica' }, el('strong', {}, 'Total parcial'), quantidade(j.resumo.semValor, 'lançamento veio sem valor e ficou', 'lançamentos vieram sem valor e ficaram') + ' fora de Entrou, Saiu e Sobrou.') : null,
    pares ? el('p', { class: 'din-explica' }, el('strong', {}, 'Vale conferir'), quantidade(pares, 'par de lançamentos parecidos', 'pares de lançamentos parecidos') + ' em origens diferentes: pode ser repetição. Não removi nada sozinho.') : null,
    n('fatura-cobertura-parcial') ? el('p', { class: 'suave' }, 'Há pagamento de fatura sem todas as compras do cartão lidas: ficou no total.') : null,
    n('fatura-sem-compras') ? el('p', { class: 'suave' }, 'Pagamento de fatura sem compras do cartão ficou no total para não sumir.') : null,
    fonteDoExtrato({ ...j.fontes.extrato, nome: 'Extrato do banco e cartões' }), fonteDoExtrato({ ...j.fontes.gastos, nome: 'Gastos anotados', local: true })) });
  return blocoMais(
    fora.length ? linhaAbre('Fora do total', 'Entre suas contas, aplicações e faturas', quantidade(fora.reduce((a, [, t]) => a + t.quantidade, 0), 'lançamento', 'lançamentos'), abrirFora) : null,
    futuras?.total ? linhaAbre('Parcelas futuras', quantidade(futuras.total, 'parcela', 'parcelas') + ', estimativa', emReais(futuras.centavos), abrirFuturas) : null,
    linhaAbre('Como calculamos', pares ? quantidade(pares, 'possível repetição', 'possíveis repetições') + ' para conferir' : 'De onde vêm estes números', '', abrirFontes));
}

// ----- Longo prazo -----
/** Longo prazo: financiamento da casa, compras parceladas e reservas. As fontes dos dados ficam uma vez só, recolhidas, no fim. */
function desenharDinheiroLongoPrazo(d, { apelido = '' } = {}) {
  const abrirProximo = () => abrirJanelaViva(d, { titulo: 'Próximo mês', apoio: 'Previsão: muda quando entram contas e faturas novas.', montar: (x) => el('div', { class: 'din-tela' }, telaProjecao(x.dia && x.dia.projecao)) });
  abrirJanelaPeloApelido('projecao', apelido, abrirProximo);
  const c = d.dia && d.dia.contas, v = d.dia && d.dia.livre;
  const fins = Array.isArray(c && c.financiamentos) && c.financiamentos.length ? c.financiamentos : (c && c.cartoes && c.cartoes.casa ? [c.cartoes.casa] : c && c.casa ? [c.casa] : []);
  const cartaoFin = (f) => {
    const prog = numeroDisponivel(f.pagas) && numeroDisponivel(f.total) && f.total > 0;
    const faltam = prog ? (numeroDisponivel(f.aVencer) ? f.aVencer : Math.max(0, f.total - f.pagas)) : null;
    const anos = faltam === null ? '' : Math.floor(faltam / 12) + ' anos' + (faltam % 12 ? ' e ' + (faltam % 12) + ' meses' : '');
    const paga = f.paga != null ? f.paga : (f.estadoPagamento === 'pago' ? true : f.estadoPagamento === 'aberto' ? false : null);
    return el('section', { class: 'din-pn-bloco din-financiamento', 'aria-label': 'Financiamento da casa' },
      el('div', { class: 'din-pn-cab' }, el('h3', {}, fins.length > 1 && f.nome ? acentuar(f.nome) : 'Financiamento da casa')),
      el('div', { class: 'din-fin-corpo' }, el('div', { class: 'suave' }, 'Quanto falta pagar'), el('div', { class: 'din-fin-valor' }, reaisOuNada(f.saldoDevedor)),
        prog ? [el('div', { class: 'din-trilha din-trilha-grossa', 'aria-hidden': 'true' }, el('div', { class: 'din-enche', style: 'width:' + Math.max(1, Math.round(Math.min(f.pagas, f.total) / f.total * 100)) + '%' })),
          el('div', { class: 'din-fin-prog suave' }, el('span', {}, quantidade(f.pagas, 'parcela paga', 'parcelas pagas')), el('span', {}, el('b', {}, 'Faltam ' + faltam + ' de ' + f.total), ' · cerca de ' + anos))] : null),
      numeroDisponivel(f.valor) ? linhaItem({ nome: 'Prestação do mês', apoio: paga === null ? 'situação ainda sem leitura' : '', valor: reais(f.valor), selo: paga === null ? null : selo(paga ? '✓ Paga' : 'Em aberto', paga ? 'ok' : 'aviso') }) : null);
  };
  const parcelas = (c && c.cartoes && c.cartoes.parcelas) || [];
  const reservas = v && Array.isArray(v.guardados) ? v.guardados : [];
  const vigiadas = (Array.isArray(d.vigiaFontes) ? d.vigiaFontes : []).filter((f) => String(f && f.chave).startsWith('banco-') && f.estado !== 'atualizada'), proj = d.dia && d.dia.projecao;
  return [
    el('div', { class: 'din-colunas' },
      el('div', { class: 'din-coluna' }, ...(fins.length ? fins.map(cartaoFin) : [blocoPn('Financiamento da casa', '', null, vazio('Nenhum financiamento na leitura atual. Isso não significa que não haja dívidas.'))]), blocoProventos(c)),
      el('div', { class: 'din-coluna' },
        blocoPn('Compras parceladas', parcelas.length ? quantidade(parcelas.length, 'compra', 'compras') : '', verTudo('dinheiro/cartoes', 'Ver cartões ›'),
          ...(parcelas.length ? parcelas.map((p) => linhaItem({ nome: acentuar(p.nome), apoio: [p.cartao, 'parcela ' + (p.numero || '?') + ' de ' + (p.total || '?'), numeroDisponivel(p.resta) ? 'faltam ' + reais(p.resta) : ''].filter(Boolean).join(' · '), valor: numeroDisponivel(Number(p.valor)) ? reais(Number(p.valor)) + '/mês' : 'Não disponível' })) : [vazio('Nenhuma compra parcelada agora.')])),
        blocoPn('Reservas', v && numeroDisponivel(v.guardado) ? reais(v.guardado) : '', null,
          ...(reservas.length ? reservas.map((r) => linhaItem({ nome: acentuar(r.nome), valor: reaisOuNada(r.valor) })) : [vazio(v && numeroDisponivel(v.guardado) ? (v.guardado > 0.05 ? 'Dinheiro guardado em reservas.' : 'Nada guardado ainda.') : 'Não disponível agora.')])))),
    blocoMais(
      fins.length ? linhaAbre('Contrato do financiamento', 'Prestação, leitura do contrato e conta vinculada', '', () => abrirJanelaViva(d, { titulo: 'Contrato do financiamento', montar: (x) => el('div', { class: 'din-tela' }, [telaFinanciamentos(x)].flat().slice(0, -1)) })) : null,
      linhaAbre('Próximo mês', proj ? 'O que entra, as contas e as faturas de ' + nomeMes(proj.mes) : 'Previsão ainda sem leitura do banco', proj && numeroDisponivel(proj.doMes) ? (proj.doMes < 0 ? 'falta ' : 'sobra ') + reais(Math.abs(proj.doMes)) : '', abrirProximo),
      linhaAbre('De onde vêm os dados', vigiadas.length ? vigiadas.map((f) => (f.nome || f.chave) + ': ' + (ESTADO_VIGIA[f.estado] || ESTADO_VIGIA.sem_leitura)[0]).join(' · ') : 'Quando cada banco foi lido', '',
        () => abrirJanelaViva(d, { titulo: 'De onde vêm os dados', montar: (x) => { abertos.add('fontes-financeiras'); return el('div', { class: 'din-tela' }, blocoFontesBanco(x), fontesFinanceiras(x)); } }))),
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
  atualizarJanelaViva();
  return [cabecalho('Dinheiro', mes), el('div', { class: 'dinheiro-painel din-tela' }, nav, tela)];
}
