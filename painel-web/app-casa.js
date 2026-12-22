'use strict';
// ---------- Casa ----------
const ESTADOS_ESTOQUE = [['tem', 'Tem', ''], ['acabando', 'Acabando', 'b'], ['acabou', 'Acabou', 'c']];
const normalizarBusca = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
/** O mesmo produto na lista do estoque e na vigia de preço: sem acento, pontuação ou caixa. */
const chaveProduto = (s) => normalizarBusca(String(s || '')).replace(/[^a-z0-9]+/g, ' ').trim();
const combinaBusca = (texto, busca) => {
  const alvo = normalizarBusca(texto);
  return normalizarBusca(busca).split(/\s+/).every((t) => alvo.includes(t));
};
const quantidade = (n, singular, plural) => n + ' ' + (n === 1 ? singular : plural);
function subsecoes(aba, atual, opcoes) {
  return el('nav', { class: 'subnav paginas', 'aria-label': 'Seções de ' + ABAS.find(([k]) => k === aba)[2] },
    opcoes.map(([parte, nome, n]) => el('a', { href: '#' + aba + '/' + parte, 'aria-current': parte === atual ? 'page' : null },
      nome, n > 0 ? el('span', { class: 'contagem' }, n) : null)));
}
/** `extras`: filtros a mais ({ chave, rotulo, opcoes: [[valor, nome]] | tipo: 'data-de'|'data-ate', combina(linha, valor) }), todos combinados com a busca e o filtro principal. */
function filtravel(id, dica, opcoes, linhas, classe, vazioOriginal, vazioFiltro, rotuloFiltro = 'Filtrar por situação', extras = []) {
  const busca = campo(id + '-busca', 'input', { type: 'search', placeholder: dica, autocomplete: 'off', 'aria-label': dica });
  const estado = campo(id + '-filtro', 'select', { 'aria-label': rotuloFiltro });
  const selecionado = rascunhos.get(id + '-filtro');
  for (const [k, nome] of opcoes) estado.append(el('option', { value: k }, nome));
  estado.value = opcoes.some(([k]) => k === selecionado) ? selecionado : '';
  const extraCampos = extras.map((x) => {
    if (x.opcoes) {
      const c = campo(id + '-' + x.chave, 'select', { 'aria-label': x.rotulo }), salvo = rascunhos.get(id + '-' + x.chave);
      for (const [v, nome] of x.opcoes) c.append(el('option', { value: v }, nome));
      c.value = x.opcoes.some(([v]) => v === salvo) ? salvo : '';
      return { x, c };
    }
    return { x, c: campo(id + '-' + x.chave, 'input', { type: 'date', 'aria-label': x.rotulo, title: x.rotulo }) };
  });
  const resultado = el('span', { class: 'suave', role: 'status' });
  const sobDemanda = linhas.some((l) => typeof l.no === 'function');
  const grupo = el('div', { class: classe }, sobDemanda ? [] : linhas.map((l) => l.no));
  const porPagina=/^(publicacoes|arvore-pedidos)$/.test(id)?8:24, chavePagina=id+'-pagina';
  let pagina=Math.max(1,Number(rascunhos.get(chavePagina))||1);
  const anterior=el('button',{type:'button',class:'leve','aria-label':'Página anterior',onclick:()=>{pagina--;filtrar();}},'Anterior');
  const seguinte=el('button',{type:'button',class:'leve','aria-label':'Próxima página',onclick:()=>{pagina++;filtrar();}},'Próxima');
  const paginaTexto=el('span',{class:'suave',role:'status'});
  const paginacao=el('div',{class:'paginacao-lista'},anterior,paginaTexto,seguinte);
  const semItens = el('div', { class: 'estado-vazio' }, linhas.length ? vazioFiltro : vazioOriginal);
  const limpar = el('button', { type: 'button', class: 'leve', 'data-foco': id + '-limpar', onclick: () => {
    limparCampos(busca, estado, ...extraCampos.map((e) => e.c));
    pagina=1;filtrar();
    busca.focus();
  } }, 'Limpar filtros');
  const filtrar = () => {
    const termo = normalizarBusca(busca.value).replace(/^#/, '');
    const filtradas=linhas.filter(l=>(!estado.value||[].concat(l.tipo).includes(estado.value))&&combinaBusca(l.termo,termo)&&extraCampos.every(({x,c})=>!c.value||x.combina(l,c.value)));
    const n=filtradas.length, paginas=Math.max(1,Math.ceil(n/porPagina));
    pagina=Math.min(paginas,Math.max(1,pagina));
    rascunhos.set(chavePagina,String(pagina));
    const visiveis=new Set(filtradas.slice((pagina-1)*porPagina,pagina*porPagina));
    if (sobDemanda) grupo.replaceChildren(...[...visiveis].map((l) => typeof l.no === 'function' ? l.no() : l.no));
    else for(const l of linhas)l.no.hidden=!visiveis.has(l);
    anterior.disabled=pagina<=1;seguinte.disabled=pagina>=paginas;
    paginaTexto.textContent='Página '+pagina+' de '+paginas;
    paginacao.hidden=paginas<=1;
    resultado.textContent = quantidade(n, 'resultado', 'resultados')+(paginas>1?' · '+((pagina-1)*porPagina+1)+'–'+Math.min(pagina*porPagina,n):'');
    semItens.hidden = !!n;
    grupo.hidden = !n;
    limpar.hidden = !busca.value && !estado.value && extraCampos.every((e) => !e.c.value);
  };
  busca.addEventListener('input', ()=>{pagina=1;filtrar();});
  estado.addEventListener('input', ()=>{pagina=1;filtrar();});
  for (const { c } of extraCampos) c.addEventListener('input', () => { pagina = 1; filtrar(); });
  filtrar();
  return [linhas.length ? el('div', { class: 'ferramentas' }, busca, estado, ...extraCampos.map((e) => e.c),
    el('div', { class: 'resumo-filtro' }, resultado, limpar)) : null, grupo, semItens, paginacao];
}

// ---------- R28: confirmação por releitura dos formulários da Casa ----------
// O corpo salvo fica guardado; ao desenhar de novo (com os dados frescos do backend) o veredito
// compara o que foi pedido com o que VEIO na releitura. Só então aparece "Salvo e conferido".
const CONFERENCIAS = {
  estoqueValidade: (corpo, D2) => {
    if (corpo.lote) {
      const item = D2?.dia?.lotes?.itens?.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
      const lote = item?.lotes?.find((l) => l.id === corpo.lote);
      return !!lote && (lote.validade || '') === corpo.validade;
    }
    const itens = (D2 && D2.dia && D2.dia.estoque) || [];
    const e = itens.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
    return !!e && String(e.validade || '') === String(corpo.validade || '');
  },
  recorrenciaConfigurar: (corpo, D2) => {
    const r = (D2 && D2.dia && D2.dia.recorrencia && D2.dia.recorrencia.configuradas) || [];
    const e = r.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
    return !!e && Number(e.qtd) === Number(corpo.qtd) && Number(e.aCadaDias) === Number(corpo.aCadaDias);
  },
  loteNovo: (corpo, D2) => {
    const l = (D2 && D2.dia && D2.dia.lotes && D2.dia.lotes.itens) || [];
    const e = l.find((i) => normalizarBusca(i.nome) === normalizarBusca(corpo.nome));
    return !!e && (e.lotes || []).some((x) => (corpo.validade ? x.validade === corpo.validade : true));
  },
  orcamentoDefinir: (corpo, D2) => {
    const o = D2 && D2.dia && D2.dia.orcamento;
    if (corpo.mes && corpo.mes !== o?.mes) return o?.previstosPorMes?.[corpo.mes]?.[corpo.categoria] === Number(corpo.valor);
    const linha = o && (o.linhas || []).find((l) => l.categoria === corpo.categoria);
    return !!linha && Number(linha.previsto) === Math.round(Number(corpo.valor) * 100) / 100;
  },
};
function conferenciaDeReleitura(chave) {
  const salvo = rascunhos.get(chave + '-enviado');
  if (!salvo) return null;
  let corpo = null;
  try { corpo = JSON.parse(salvo); } catch { return null; }
  const confere = CONFERENCIAS[corpo && corpo.acao];
  if (!confere) return null;
  const veredito = D ? confere(corpo, D) : null;
  const texto = veredito === true ? 'Salvo e conferido na releitura' : veredito === false ? 'Salvo, mas ainda não apareceu na releitura — atualize de novo' : 'Salvo; aguardando a releitura';
  return el('div', { class: 'conferencia-releitura', role: 'status' },
    etiqueta(texto, veredito === true ? 'bom' : veredito === false ? 'atencao' : 'neutro'),
    el('button', { type: 'button', class: 'leve', onclick: () => { rascunhos.delete(chave + '-enviado'); desenhar(); } }, 'Fechar'));
}

function formularioCasa(chave, rotulo, montar, ...campos) {
  const enviar = () => {
    if (!b.form.reportValidity()) return null;
    const corpo = montar();
    if (corpo) enviado = JSON.stringify(corpo);
    return corpo;
  };
  let enviado;
  const b = botao(rotulo, enviar, { classe: 'on', chave: chave + '-enviar', aoDar: () => {
    rascunhos.set(chave + '-enviado', enviado);
    limparCampos(...campos.map(([_, c]) => c));
  } });
  b.type = 'submit';
  return el('form', { class: 'formulario-casa', onsubmit: (e) => e.preventDefault() },
    campos.map(([r, c]) => el('label', {}, r, c)), b, conferenciaDeReleitura(chave));
}

// ---------- R28: telas novas da Casa — lotes, orçamento, economia e recorrência ----------
// Nome de arquivo (lotes.js, recorrencias.js) não diz nada ao dono: vira o nome do que foi lido.
const FONTE_SIMPLES = { 'lotes.js': 'estoque da casa', estoque: 'estoque da casa', 'recorrencias.js': 'compras recorrentes', 'tarefas-casa': 'tarefas da casa' };
const fonteSimples = (fonte) => [...new Set((Array.isArray(fonte) ? fonte : String(fonte || 'casa').split(/\s*\+\s*/))
  .map((f) => FONTE_SIMPLES[String(f).trim()] || String(f).trim().replace(/\.js$/, '')))].join(' e ');
const fonteLeitura = (fonte, em) => el('p', { class: 'suave', role: 'status' },
  'Fonte: ' + fonteSimples(fonte) + (em ? ' · leitura ' + quandoLeitura(em) : ' · sem horário da leitura'));
/** Fonte que falhou: erro claro e um botão para tentar de novo (nunca um zero silencioso). */
const falhaDaFonte = (secao, motivo) => el('div', { class: 'cartao aviso', role: 'alert' },
  el('p', {}, 'Não consegui montar ' + secao + (motivo ? ': ' + motivo : '') + '. Nada foi apagado.'),
  el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'bt on', onclick: () => carregar() }, 'Tentar novamente')));
const rotuloLote = (estado) => ({ vencido: ['Vencido', 'atencao'], perto: ['Vence em breve', 'atencao'], ok: ['Em dia', 'bom'], sem_validade: ['Sem validade', 'neutro'], desconhecida: ['Validade desconhecida', 'neutro'] })[estado] || ['Sem informação', 'neutro'];

function lotesDaCasa(d) {
  const x = d.dia || {}, base = x.lotes || { itens: [] };
  if (base.falhou) return secao('lotes', 'Lotes e validade', falhaDaFonte('os lotes', base.motivo));
  const linhas = [];
  const ordemUrgencia = { vencido: 0, perto: 1, desconhecida: 2, sem_validade: 3, ok: 4 };
  for (const i of base.itens || []) {
    // Item sem lote e sem nenhuma unidade não tem validade a acompanhar: não vira cartão "0 unidades".
    if (!(i.lotes || []).length && !(Number(i.qtd) > 0)) continue;
    const temLote = (i.lotes || []).length > 0;
    const lotes = temLote ? i.lotes : [{ id: null, qtd: i.qtd, validade: i.validade || null, estado: i.validade ? 'desconhecida' : 'sem_validade' }];
    for (const l of lotes) {
      const chave = 'lote-' + normalizarBusca(i.nome).replace(/\s+/g, '-') + '-' + (l.id || 'x');
      const [selo, tom] = rotuloLote(l.estado);
      const qtd = campoCasa(chave + '-qtd', { type: 'number', min: '0', step: 'any' });
      const motivo = campo(chave + '-motivo', 'select', {});
      for (const [v, n] of [['vencimento', 'Vencimento'], ['perda', 'Perda'], ['descarte', 'Descarte']]) motivo.append(el('option', { value: v }, n));
      motivo.value = rascunhos.get(chave + '-motivo') || 'vencimento';
      const validade = campoCasa(chave + '-val', { type: 'date' });
      validade.value = rascunhos.get(chave + '-val') ?? l.validade ?? '';
      qtd.required = true;
      qtd.max = String(l.qtd);
      qtd.setAttribute('min', '0.000001');
      linhas.push({
        termo: i.nome + ' ' + (l.validade || ''), tipo: l.estado || 'desconhecida', urg: ordemUrgencia[l.estado] ?? 9,
        no: el('article', { class: 'item casa-lote', 'data-lote-estado': l.estado || 'desconhecida' },
          el('div', { class: 'linha' }, el('strong', {}, i.nome), etiqueta(selo, tom)),
          el('p', { class: 'suave' }, (l.id ? 'Lote ' + l.id + ' · ' : 'Sem lote registrado · ') + 'Saldo: ' + quantidade(l.qtd ?? 0, 'unidade', 'unidades')
            + (l.validade ? ' · vence ' + diaMes(l.validade) + '/' + l.validade.slice(0, 4) : ' · sem validade cadastrada')),
          !temLote ? el('p', { class: 'suave' }, 'Quantidade sem lote/validade não é registro de validade. Use os controles do estoque para cadastrar o lote.') : null,
          temLote && i.fisico != null ? el('p', { class: 'suave' }, 'Saldo físico ' + i.fisico + ' · vencido ' + (i.vencido ?? 0) + ' · apto ' + (i.apto ?? 0)) : null,
          dobra(chave, l.id ? 'Editar validade ou registrar baixa' : 'Editar validade',
            formularioCasa(chave + '-val', 'Salvar validade', () => ({ acao: 'estoqueValidade', nome: i.nome, lote: l.id, validade: validade.value }), ['Validade', validade]),
            l.id && formularioCasa(chave + '-baixa', 'Registrar baixa', () => ({ acao: 'loteBaixa', nome: i.nome, lote: l.id, qtd: Number(qtd.value), motivo: motivo.value }), ['Quantidade', qtd], ['Motivo', motivo]))),
      });
    }
  }
  linhas.sort((a, b) => a.urg - b.urg || a.termo.localeCompare(b.termo, 'pt-BR'));
  const opcoes = [['', 'Todos os estados'], ['vencido', 'Vencidos'], ['perto', 'Vencendo'], ['ok', 'Em dia'], ['sem_validade', 'Sem validade'], ['desconhecida', 'Desconhecida']];
  const cta = atalho('casa/estoque', 'Registrar/consultar quantidade no estoque', 'bt');
  const nomesEstoque = [...new Set((base.itens || []).map((i) => i.nome).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const itemLote = campo('lote-novo-nome', 'select', { 'aria-label': 'Produto do estoque para o lote' });
  itemLote.append(el('option', { value: '' }, 'Escolha o produto do estoque'), ...nomesEstoque.map((n) => el('option', { value: n }, n)));
  const qtdLote = campoCasa('lote-novo-qtd', { type: 'number', min: '0.000001', step: 'any', required: true });
  const entradaLote = campoCasa('lote-novo-entrada', { type: 'date' });
  const validadeLote = campoCasa('lote-novo-validade', { type: 'date' });
  const formLote = nomesEstoque.length ? el('div', {}, formularioCasa('lote-novo', 'Cadastrar lote',
    () => itemLote.value && qtdLote.reportValidity() ? { acao: 'loteNovo', nome: itemLote.value, qtd: Number(qtdLote.value), entrada: entradaLote.value || undefined, validade: validadeLote.value || null } : null,
    ['Produto do estoque', itemLote], ['Quantidade do lote', qtdLote], ['Entrada', entradaLote], ['Validade', validadeLote])) : null;
  const vazioLotes = el('div', { class: 'casa-vazio' }, el('p', {}, 'Nenhum lote registrado no estoque. Quantidade sem lote ou validade não é registro de validade; cadastre a quantidade e o lote no formulário abaixo ou nos controles do estoque.'), cta, formLote);
  return secao('lotes', 'Lotes e validade', fonteLeitura(base.fonte, base.atualizadoEm),
    el('div', { class: 'casa-lista-acoes' }, el('p', { class: 'suave' }, 'Ordenado por urgência: vencidos, vencendo, validade desconhecida, sem validade e em dia. Baixa por vencimento, perda ou descarte exige a quantidade.'), cta),
    formLote ? dobra('lote-novo-dobra', 'Cadastrar lote e validade', formLote) : null,
    filtravel('lotes', 'Buscar produto ou validade', opcoes, linhas, 'grade-estoque', vazioLotes, 'Nenhum lote neste filtro.'));
}

// O orçamento em um bloco só: quanto a casa gastou no mês, a barra contra o orçamento e o que falta classificar. O resto abre em janelas.
const CATEGORIAS_ORCAMENTO = [['alimentacao', 'Alimentação'], ['higiene', 'Higiene'], ['limpeza', 'Limpeza'], ['pet', 'Pet'], ['manutencao', 'Manutenção'], ['utilidades', 'Utilidades'], ['outros', 'Outros']];
function orcamentoDaCasa(d) {
  const x = leituraDoOrcamento(d);
  atualizarJanelaViva();
  if (x.falhou) return el('section', { class: 'din-pn-bloco din-casa', id: 'orcamento', 'aria-labelledby': 'orcamento-titulo' }, cabecaDoBloco('orcamento', 'Gastos da casa'), falhaDaFonte('o orçamento', x.motivo));
  const { baseO, o, pago, aPagar, conhecido, semConhecido, temPrevisto, temCategoriaSemLimite, pendentesCl } = x;
  const definir = el('button', { type: 'button', class: 'btn-secundario', 'aria-haspopup': 'dialog', onclick: () => abrirDefinirOrcamento(d) }, temPrevisto ? 'Mudar orçamento' : 'Definir orçamento');
  const bloco = (...itens) => el('section', { class: 'din-pn-bloco din-casa', id: 'orcamento', 'aria-labelledby': 'orcamento-titulo' }, cabecaDoBloco('orcamento', 'Gastos da casa', baseO ? seletorDoMesOrcamento(x) : null), ...itens);
  if (x.periodoSemDados) {
    return bloco(el('div', { class: 'din-casa-corpo' }, el('p', { role: 'status' }, 'Nada registrado em ' + x.mesTitulo + '.'),
      Object.keys(baseO.porMes || {}).length >= 12 ? el('p', { class: 'suave' }, 'Aqui ficam só os últimos 12 meses com registro; um mês mais antigo pode estar fora.') : null, definir));
  }
  if (!o || !o.total) return bloco(el('div', { class: 'din-casa-corpo' }, el('p', { class: 'casa-valor-texto' }, 'Não disponível'), el('p', { class: 'suave' }, 'Ainda sem leitura dos gastos da casa.'), definir));
  // a barra compara só as categorias que têm limite: é a mesma conta do "sobra" que vem pronto
  const usado = temPrevisto && numeroDisponivel(o.total.restante) ? Math.max(0, o.total.previsto - o.total.restante) : null, passou = temPrevisto && o.total.restante < 0;
  return bloco(
    el('div', { class: 'din-casa-corpo' },
      el('p', { class: 'din-casa-valor' + (semConhecido ? ' casa-valor-texto' : '') }, semConhecido ? 'Não disponível' : reais(conhecido)),
      semConhecido ? el('p', { class: 'suave' }, 'As compras deste mês vieram sem valor.') : aPagar > 0 ? el('p', { class: 'suave' }, reais(pago) + ' já gastos e ' + reais(aPagar) + ' ainda a pagar') : null,
      usado === null || !(o.total.previsto > 0) ? null : el('div', { class: 'din-trilha din-trilha-grossa', 'aria-hidden': 'true' }, el('div', { class: 'din-enche' + (passou ? ' passou' : ''), style: 'width:' + Math.min(100, Math.round(usado / o.total.previsto * 100)) + '%' })),
      el('div', { class: 'din-casa-orc' }, el('p', { class: 'suave' + (temPrevisto ? '' : ' casa-valor-texto') }, temPrevisto
        ? [el('strong', { class: passou ? 'sai' : '' }, (passou ? 'Passou ' : 'Sobram ') + reais(Math.abs(o.total.restante))), ' do orçamento de ' + reais(o.total.previsto) + (temCategoriaSemLimite ? ', contando só as categorias com limite' : '')]
        : 'Sem orçamento definido'), definir)),
    pendentesCl.quantidade ? linhaItem({ nome: quantidade(pendentesCl.quantidade, 'gasto', 'gastos') + ' para classificar · ' + reais(pendentesCl.total), apoio: 'Ainda fora da conta acima',
      acao: el('button', { type: 'button', class: 'btn-principal', 'aria-haspopup': 'dialog', onclick: () => abrirJanelaViva(d, { titulo: 'É da casa?', apoio: 'Gastos ainda fora da conta da casa', montar: classificarDaCasa }) }, 'Classificar') }) : null,
    linhaAbre('Ver detalhes', 'Por categoria, suas escolhas e como calculamos', '', () => abrirJanelaViva(d, { titulo: 'Gastos da casa', apoio: maiuscula(x.mesTitulo), montar: detalhesDoOrcamento })));
}
const cabecaDoBloco = (id, titulo, lado = null) => el('div', { class: 'din-pn-cab' }, el('h3', { id: id + '-titulo', tabindex: '-1' }, titulo), lado);
/** O mês consultado, por nome, com setas; só consulta: nada é gravado no servidor. */
function seletorDoMesOrcamento({ baseO, selecionado }) {
  const base = /^\d{4}-\d{2}$/.test(baseO.mes || '') ? baseO.mes : inicioDoMes().slice(0, 7);
  const meses = [...new Set([...Array.from({ length: 14 }, (_, n) => somarMes(base, 1 - n)), ...Object.keys(baseO.porMes || {}), ...(/^\d{4}-\d{2}$/.test(selecionado) ? [selecionado] : [])])].sort().reverse();
  const ver = campo('orc-ver', 'select', { 'aria-label': 'Mês dos gastos da casa' });
  for (const m of meses) ver.append(el('option', { value: m }, nomeMesAno(m)));
  ver.value = selecionado;
  const trocar = (m) => { rascunhos.set('orc-ver', m); telaAtual = ''; desenhar(); };
  ver.addEventListener('change', () => trocar(ver.value));
  const seta = (sinal, nome, n) => { const m = meses[meses.indexOf(selecionado) + n]; return el('button', { type: 'button', class: 'btn-link din-seta-mes', 'aria-label': nome, 'data-foco': 'orc-seta' + n, disabled: !m, onclick: () => trocar(m) }, sinal); };
  return el('div', { class: 'din-mes' }, seta('‹', 'Mês anterior', 1), ver, seta('›', 'Próximo mês', -1));
}
/** Tudo o que as telas do orçamento usam, do mês consultado ('orc-ver'), separado do mês do formulário de limite ('orc-mes'). */
function leituraDoOrcamento(d) {
  const baseO = (d.dia || {}).orcamento || null;
  if (baseO && baseO.falhou) return { falhou: true, motivo: baseO.motivo };
  const selecionado = rascunhos.get('orc-ver') || baseO?.mes || '';
  const doMes = baseO && baseO.porMes?.[selecionado];
  const mesBase = !!(baseO && selecionado === baseO.mes);
  // Mês sem entrada (e que não é o mês base): nunca cai em outro mês; a tela diz que não há nada registrado.
  const periodoSemDados = !!(baseO && selecionado && ((doMes && doMes.semDados === true) || (!doMes && !mesBase)));
  const o = !baseO ? null : doMes
    ? { ...doMes, porMes: baseO.porMes, previstosPorMes: baseO.previstosPorMes, fonte: baseO.fonte, atualizadoEm: baseO.atualizadoEm }
    : mesBase ? baseO : null;
  const mesDoTitulo = periodoSemDados ? selecionado : o?.mes;
  const pago = Number(o?.total?.realizado || 0), aPagar = Number(o?.total?.comprometido || 0), conhecido = Math.round((pago + aPagar) * 100) / 100;
  return { baseO, o, selecionado, periodoSemDados, pago, aPagar, conhecido,
    mesTitulo: mesDoTitulo && /^\d{4}-\d{2}$/.test(mesDoTitulo) ? nomeMes(mesDoTitulo) + ' de ' + mesDoTitulo.slice(0, 4) : (mesDoTitulo || ''),
    temPrevisto: !!(o && o.total && ((o.linhas || []).some((l) => l.definido === true) || o.total.previsto > 0)),
    temCategoriaSemLimite: (o?.linhas || []).some((l) => !l.definido && Number(l.conhecido || 0) !== 0),
    semConhecido: conhecido === 0 && !!(o?.semValor || o?.excluidosSemDataOuValor),
    pendentesCl: o?.aClassificar || { quantidade: 0, total: 0, itens: [] } };
}
/** Janela "Definir orçamento": um limite por categoria e mês. */
function formDoOrcamento(d) {
  const { baseO, selecionado } = leituraDoOrcamento(d), inicial = rascunhos.get('orc-mes') || (baseO?.mes && selecionado) || '';
  const base = /^\d{4}-\d{2}$/.test(baseO?.mes || '') ? baseO.mes : inicioDoMes().slice(0, 7);
  // Mês do limite: o que a pessoa escolheu; sem escolher, começa no mês consultado (sem ficar amarrado a ele).
  const mes = campo('orc-mes', 'select', {});
  for (const m of [...new Set([...Array.from({ length: 24 }, (_, n) => somarMes(base, n - 11)), ...(/^\d{4}-\d{2}$/.test(inicial) ? [inicial] : [])])].sort()) mes.append(el('option', { value: m }, nomeMesAno(m)));
  mes.value = inicial || base;
  mes.addEventListener('change', () => { rascunhos.set('orc-mes', mes.value); });
  const cat = campo('orc-cat', 'select', {});
  for (const [k, n] of CATEGORIAS_ORCAMENTO) cat.append(el('option', { value: k }, n));
  cat.value = rascunhos.get('orc-cat') || 'alimentacao';
  const valor = campoCasa('orc-valor', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', placeholder: '300,00' });
  return formularioCasa('orc-def', 'Salvar orçamento', () => (valor.value ? { acao: 'orcamentoDefinir', mes: mes.value, categoria: cat.value, valor: Number(valor.value) } : null),
    ['Mês', mes], ['Categoria', cat], ['Limite (R$)', valor]);
}
const abrirDefinirOrcamento = (d) => abrirJanelaViva(d, { titulo: 'Definir orçamento', apoio: 'Quanto a casa pode gastar por mês em cada categoria', montar: formDoOrcamento });
/** A lista de gastos abre no mês consultado. */
const gastosDoMesConsultado = (rotulo, classe) => { const a = atalho('dinheiro/gastos', rotulo, classe); a.addEventListener('click', () => { rascunhos.set('gastos-mes', leituraDoOrcamento(D || {}).selecionado || mesCorrenteGastos()); rascunhos.delete('gastos-pagina'); }); return a; };
/** Janela "É da casa?": um toque por gasto. */
function classificarDaCasa(d) {
  const { pendentesCl } = leituraDoOrcamento(d);
  if (!pendentesCl || !pendentesCl.quantidade) return vazio('Tudo classificado neste mês.');
  return el('div', {}, el('p', { class: 'suave' }, 'Sua resposta vale também para as próximas compras no mesmo lugar. O que você já marcou à mão não muda.'),
    (pendentesCl.itens || []).slice(0, 80).map((g) => el('article', { class: 'din-escolha' },
      el('div', { class: 'linha' }, el('strong', {}, g.estab || 'Sem estabelecimento'), el('span', { class: 'valor' }, reais(g.valor))),
      el('p', { class: 'suave' }, [diaMes(g.dia), g.fonte, g.cat && g.cat !== 'outros' ? 'no banco: ' + g.cat : ''].filter(Boolean).join(' · ')),
      g.marcadoPorVoce ? el('p', { class: 'suave' }, 'Você escolheu a categoria deste gasto à mão; por isso não pergunto.') : null,
      el('div', { class: 'botoes' }, g.chave && !g.marcadoPorVoce ? [
        botao('É da casa', { acao: 'orcamentoClassificar', id: g.id, chave: g.chave, casa: true }, { classe: 'btn-secundario', rotuloLongo: (g.estab || 'Lançamento') + ' é da casa' }),
        botao('Não é', { acao: 'orcamentoClassificar', id: g.id, chave: g.chave, casa: false }, { classe: 'btn-secundario', rotuloLongo: (g.estab || 'Lançamento') + ' não é da casa' })] : null,
      g.id != null ? atalho('dinheiro/gastos/' + g.id, 'Abrir', 'btn-link') : null))),
    pendentesCl.quantidade > 80 ? el('p', { class: 'suave' }, 'Mostrando 80 de ' + pendentesCl.quantidade + '.') : null, gastosDoMesConsultado('Ver todos os gastos do mês', 'btn-link'));
}
/** Janela "Gastos da casa": categorias, o que você já respondeu, os gastos em Outros e como a conta foi feita. */
function detalhesDoOrcamento(d) {
  const { o, pago, aPagar, conhecido, semConhecido, temPrevisto, pendentesCl } = leituraDoOrcamento(d);
  if (!o) return vazio('Nada registrado neste mês.');
  const linhas = (o.linhas || []).map((l) => {
    const definido = l.definido === true || (l.definido === undefined && l.previsto > 0), aberto = l.comprometido || 0, total = Math.round(((l.realizado || 0) + aberto) * 100) / 100;
    return { termo: l.categoria, tipo: !definido ? 'sem' : l.restante < 0 ? 'estourou' : 'ok',
      no: linhaItem({ nome: (CATEGORIAS_ORCAMENTO.find(([k]) => k === l.categoria) || [0, maiuscula(l.categoria)])[1], valor: reais(total),
        apoio: (!definido ? 'Sem limite definido' : 'Limite ' + reais(l.previsto || 0) + (l.restante < 0 ? ' · passou ' : ' · sobram ') + reais(Math.abs(l.restante))) + (aberto > 0 ? ' · ' + reais(aberto) + ' ainda a pagar' : ''),
        selo: definido && l.restante < 0 ? selo('passou', 'ruim') : null }) };
  });
  const porRegra = o.classificadosPorRegra || [], regras = o.regrasDoDono || [], outDet = o.detalheOutros || [];
  const conferir = (o.aConferir || 0) + ((o.divergencias || []).length), duplicados = Number(o.duplicadosIgnorados || 0), foraDaConta = o.excluidosSemDataOuValor || o.semValor || 0;
  const rotuloExcl = { sem_data: 'sem data', sem_valor: 'sem valor', outra_area: 'outra área', fora_escopo: 'não é da casa', sem_escopo_domestico: 'para classificar', pedido_sem_data_ou_valor: 'pedido sem data ou valor' };
  const exclTexto = Object.entries(o.excluidosPorMotivo || {}).filter(([, n]) => n).map(([k, n]) => n + ' ' + (rotuloExcl[k] || k)).join(', ');
  const fontesTxt = Object.entries(o.porFonte || {}).filter(([, v]) => v.n).map(([k, v]) => ({ manual: 'anotado à mão', banco: 'banco', nota: 'nota fiscal', pedido: 'pedido' }[k] || k) + ' ' + reais(v.total) + ' (' + v.n + ')').join(' · ');
  const ln = (nome, v) => el('div', { class: 'linha gasto' }, el('span', {}, nome), el('span', { class: 'valor' }, v));
  return el('div', { class: 'din-tela' },
    el('h3', {}, 'Por categoria'),
    filtravel('orcamento', 'Buscar categoria', [['', 'Todas'], ['ok', 'Dentro do limite'], ['estourou', 'Passou do limite'], ['sem', 'Sem limite']], linhas, 'din-movs', 'Nenhum gasto por categoria neste mês.', 'Nenhuma categoria neste filtro.'),
    el('h3', {}, 'A conta'),
    ln('Já gasto', semConhecido ? 'Não disponível' : reais(pago)), ln('Ainda a pagar', aPagar === 0 && foraDaConta ? 'Não disponível' : reais(aPagar)), ln('Total da casa', semConhecido ? 'Não disponível' : reais(conhecido)),
    temPrevisto ? ln('Orçamento', reais(o.total.previsto)) : null, ln('Para classificar (fora do total)', reais(pendentesCl.total || 0)),
    dobra('orc-composicao', 'Como calculamos',
      el('p', { class: 'suave' }, 'Já gasto soma gastos anotados, notas e pedidos confirmados; não garante que o banco já debitou. Ainda a pagar são pedidos feitos e não pagos.'),
      foraDaConta || duplicados || conferir ? el('p', { role: 'status' }, [
        foraDaConta ? quantidade(foraDaConta, 'compra ficou', 'compras ficaram') + ' fora da conta por vir sem valor ou sem data (excluída, não zero)' + (exclTexto ? ' (' + exclTexto + ')' : '') : '',
        duplicados ? quantidade(duplicados, 'lançamento repetido não contou', 'lançamentos repetidos não contaram') + ' duas vezes' : '',
        conferir ? quantidade(conferir, 'compra parece repetida, está', 'compras parecem repetidas, estão') + ' sem identificador ou com valor diferente: vale conferir' : ''].filter(Boolean).join('. ') + '.') : null,
      fontesTxt ? el('p', { class: 'suave' }, 'De onde veio: ' + fontesTxt + '.') : null, fonteLeitura(o.fonte, o.atualizadoEm)),
    porRegra.length || regras.length ? dobra('orc-classificados', 'Classificados por você (' + porRegra.length + ')',
      el('p', { class: 'suave' }, 'Cada escolha vale para o lugar todo. "Desfazer" faz os gastos dele voltarem para classificar. O que você marcou à mão não muda.'),
      regras.map((r) => {
        const doMesR = porRegra.filter((g) => g.chave === r.chave), nomes = r.nomes || [];
        return el('article', { class: 'din-escolha' },
          el('div', { class: 'linha' }, el('strong', {}, maiuscula(r.chave)), selo(r.casa ? 'É da casa' : 'Não é da casa', r.casa ? 'ok' : 'neutro')),
          el('p', { class: 'suave' }, [nomes.length ? quantidade(nomes.length, 'nome', 'nomes') + ': ' + nomes.join(', ') : 'nenhum gasto ainda',
            doMesR.length ? 'neste mês: ' + quantidade(doMesR.length, 'gasto', 'gastos') + ' · ' + reais(doMesR.reduce((s2, g) => s2 + Number(g.valor || 0), 0)) : null].filter(Boolean).join(' · ')),
          el('div', { class: 'botoes' }, botao('Desfazer', { acao: 'orcamentoClassificar', chave: r.chave, casa: null }, { classe: 'btn-secundario', rotuloLongo: 'Desfazer a classificação de ' + r.chave })));
      })) : null,
    outDet.length ? dobra('orc-outros', 'Gastos em Outros (' + outDet.length + ' · ' + reais(outDet.reduce((soma, g) => soma + Number(g.valor || 0), 0)) + ')',
      el('p', { class: 'suave' }, 'Tudo o que forma a categoria Outros. Nada muda de categoria sozinho.'),
      filtravel('orc-outros', 'Buscar em Outros', [['', 'Todas as origens'], ['nota', 'Nota fiscal'], ['banco', 'Banco'], ['manual', 'Anotado à mão'], ['pedido', 'Pedido']],
        outDet.map((g) => ({ termo: [g.estab, g.fonte, g.cat, g.categoriaBancaria].filter(Boolean).join(' '), tipo: g.origem || 'manual',
          no: linhaItem({ nome: g.estab || 'Sem estabelecimento', valor: reais(g.valor), href: g.origem !== 'pedido' && g.id != null ? 'dinheiro/gastos/' + g.id : '',
            apoio: [diaMes(g.dia), g.origem === 'pedido' ? 'pedido' : g.fonte, 'no banco: ' + (g.categoriaBancaria || g.cat || 'outros'), 'na casa: ' + (g.categoriaDomestica || g.cat || 'outros')].filter(Boolean).join(' · ') }) })), 'din-movs', 'Nenhum gasto em Outros.', 'Nenhum gasto com este filtro.')) : null,
    gastosDoMesConsultado('Ver todos os gastos do mês', 'btn-secundario'));
}
// "Este mês R$ 0,00 · 0 compras" com compras no Histórico confundia: diz quantas foram e por que não há economia.
function textoDaEconomia(e) {
  const n = e.comprasMes || 0, itens = e.itensMes || 0;
  if (!n) return 'Nenhuma compra registrada este mês. Economia só é calculada para compra cujo preço pago foi confirmado e tem preço anterior do mesmo anúncio/medida (mediana de 90 dias); preço anunciado não conta.';
  const quantas = quantidade(n, 'compra', 'compras') + ' este mês' + (itens > n ? ', com ' + itens + ' itens' : '');
  if (!e.quantidade) return quantas + '; nenhuma tinha preço pago confirmado com base anterior comparável, então a economia continua não calculável (não é R$ 0 de resultado).';
  return quantas + '. Economia calculada só para compras com preço pago confirmado e base anterior do mesmo anúncio/medida (mediana de 90 dias).';
}

/** Economia das compras: o número do mês e quantas compras puderam ser comparadas; o critério e os itens abrem na janela. */
function economiaDaCasa(d) {
  const x = d.dia || {}, e = x.economia || { eventos: [], total: 0, quantidade: 0, comprasMes: 0 };
  const temBase = (e.quantidade || 0) > 0, compras = e.comprasMes ?? e.quantidade ?? 0;
  return el('section', { class: 'din-pn-bloco din-casa', id: 'economia', 'aria-labelledby': 'economia-titulo' }, cabecaDoBloco('economia', 'Economia das compras', el('span', { class: 'suave' }, 'este mês')),
    el('div', { class: 'din-casa-corpo' }, el('p', { class: 'din-casa-valor' + (temBase ? '' : ' casa-valor-texto') }, temBase ? reais((e.total || 0) / 100) : x.economia ? 'Economia ainda não calculável' : 'Não disponível'),
      el('p', { class: 'suave' }, !compras ? 'Nenhuma compra registrada este mês' : temBase ? 'Em ' + e.quantidade + ' de ' + quantidade(compras, 'compra', 'compras') + ', contra o preço de costume' : quantidade(compras, 'compra', 'compras') + ' sem preço anterior para comparar')),
    linhaAbre('Ver detalhes', 'Onde economizou e como calculamos', '', () => abrirJanelaViva(d, { titulo: 'Economia das compras', valor: temBase ? reais((e.total || 0) / 100) : '', montar: detalhesDaEconomia })));
}
function detalhesDaEconomia(d) {
  const x = d.dia || {}, e = x.economia || { eventos: [], total: 0, quantidade: 0, comprasMes: 0 };
  const linhas = (e.eventos || []).map((ev) => ({ termo: String(ev.item || ''), tipo: 'evento',
    no: linhaItem({ nome: ev.item || 'Item', apoio: 'Pagou ' + reais((ev.preco || 0) / 100) + ' em vez de ' + reais((ev.usual || 0) / 100) + (ev.loja ? ' · ' + ev.loja : ''), valor: reais((ev.economia || 0) / 100) }) }));
  return el('div', { class: 'din-tela' }, filtravel('economia', 'Buscar item', [['', 'Todos']], linhas, 'din-movs', 'Nenhuma economia registrada este mês.', 'Nenhum resultado.'),
    (e.quantidade || 0) > 0 ? null : selo('Sem base de comparação', 'neutro'),
    el('h3', {}, 'Como calculamos'), el('p', { class: 'suave' }, textoDaEconomia(e)),
    el('p', { class: 'suave' }, 'Entram só compras deste mês cujo preço pago foi confirmado, contra o preço do meio dos últimos 90 dias no mesmo anúncio e medida; frete só quando registrado. Os itens de nota fiscal (' + quantidade((d.maisCompra || []).length, 'produto', 'produtos') + ' em 90 dias) são outra conta e não entram aqui.'),
    fonteLeitura('histórico de preços', x.lidoEm));
}

function recorrenciaDaCasa(d) {
  const x = d.dia || {}, r = x.recorrencia || { configuradas: [], sugestoes: [] }, estoque = x.estoque || [];
  if (r.falhou) return secao('recorrencia', 'Compras recorrentes', falhaDaFonte('as recorrências', r.motivo));
  const nome = campo('rec-nome', 'select', { 'aria-label': 'Produto já cadastrado no estoque' });
  nome.append(el('option', { value: '' }, 'Escolha um produto do estoque'));
  const configuradas = r.configuradas || [];
  const nomes = [...new Set([...estoque.map((e) => e.nome), ...configuradas.map((c) => c.nome)])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  for (const n of nomes) {
    const e = estoque.find((x2) => chaveProduto(x2.nome) === chaveProduto(n));
    const medida = e && e.qtdPacote != null ? ' · ' + String(e.qtdPacote).replace('.', ',') + ' ' + (e.unPacote || 'un') : e && e.marca ? ' · ' + e.marca : '';
    nome.append(el('option', { value: n }, n + medida));
  }
  nome.value = rascunhos.get('rec-nome') ?? (configuradas[0]?.nome || '');
  const qtd = campoCasa('rec-qtd', { type: 'number', min: '0.001', step: 'any', placeholder: 'Ex.: 2' });
  const minimo = campoCasa('rec-minimo', { type: 'number', min: '0', step: '1', placeholder: 'Ex.: 1' });
  const dias = campoCasa('rec-dias', { type: 'number', min: '1', step: '1', placeholder: 'Ex.: 15' });
  const proxima = campoCasa('rec-prox', { type: 'date' });
  const loja = campoCasa('rec-loja', { type: 'text', maxlength: 30, placeholder: 'Texto livre, opcional' });
  const rotuloQtd = el('span', {}, 'Quantidade'), rotuloMin = el('span', {}, 'Mínimo no estoque');
  const ajudaRec = el('p', { class: 'suave' }, 'Quantidade e mínimo contados em unidades do estoque.');
  const preencher = () => {
    const e = estoque.find((x2) => chaveProduto(x2.nome) === chaveProduto(nome.value));
    const c = configuradas.find((x2) => chaveProduto(x2.nome) === chaveProduto(nome.value));
    const temPacote = e && e.qtdPacote != null && Number(e.qtdPacote) > 0;
    const pacoteTxt = temPacote ? String(e.qtdPacote).replace('.', ',') + ' ' + (e.unPacote || 'un') : '';
    const emPacotes = temPacote && String(e.unPacote || 'un').toLowerCase() !== 'un';
    const unidade = emPacotes ? 'pacotes de ' + pacoteTxt : (temPacote ? 'unidades do estoque' : ((e?.unPacote || 'un') === 'un' ? 'unidades do estoque' : (e?.unPacote || 'unidade')));
    rotuloQtd.textContent = emPacotes ? 'Quantidade de pacotes de ' + pacoteTxt : 'Quantidade (' + (unidade === 'un' ? 'unidades' : unidade) + ')';
    rotuloMin.textContent = 'Mínimo no estoque (' + (emPacotes ? 'pacotes de ' + pacoteTxt : (unidade === 'un' ? 'unidades' : unidade)) + ')';
    ajudaRec.textContent = temPacote ? '1 pacote = ' + pacoteTxt + ' · quantidade e mínimo contados em ' + (emPacotes ? 'pacotes do estoque' : 'unidades do estoque') + '.' : 'Quantidade e mínimo contados em unidades do estoque.';
    if (e) {
      if (!rascunhos.has('rec-qtd')) qtd.value = String(c?.qtd ?? (Number(e.minimo) > 1 ? e.minimo : 1));
      if (!rascunhos.has('rec-minimo')) minimo.value = String(c?.minimo ?? e.minimo ?? 1);
      if (!rascunhos.has('rec-dias')) dias.value = String(c?.aCadaDias ?? 15);
      if (!rascunhos.has('rec-prox')) proxima.value = c?.proximaEm || '';
      if (!rascunhos.has('rec-loja')) loja.value = c?.loja || '';
    }
  };
  nome.addEventListener('input', preencher);
  if (nome.value) preencher();
  const form = el('div', {}, formularioCasa('rec-config', 'Salvar recorrência',
    () => (nome.value.trim() ? { acao: 'recorrenciaConfigurar', nome: nome.value.trim(), qtd: Number(qtd.value) || 1, minimo: minimo.value === '' ? undefined : Number(minimo.value), aCadaDias: Number(dias.value) || 15, proximaEm: proxima.value || null, loja: loja.value.trim() } : null),
    ['Produto do estoque', nome], [rotuloQtd, qtd], [rotuloMin, minimo], ['A cada quantos dias (intervalo)', dias], ['Próxima reposição (primeira data)', proxima], ['Loja preferencial (texto livre; não garante disponibilidade nem vira fonte fora dos apps)', loja]), ajudaRec);
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const cardsConfig = configuradas.map((c) => {
    const atrasada = c.ativo !== false && c.proximaEm && c.proximaEm <= hoje;
    return {
      termo: c.nome, tipo: c.ativo === false ? 'pausada' : 'ativa',
      no: el('article', { class: 'item' }, el('strong', {}, c.nome), etiqueta(c.ativo === false ? 'Pausada' : 'Ativa', c.ativo === false ? 'neutro' : 'bom'),
        atrasada ? etiqueta('Reposição sugerida para ' + diaMes(c.proximaEm), 'atencao') : null,
        el('p', { class: 'suave' }, (c.qtd || 1) + ' a cada ' + (c.aCadaDias || '?') + ' dias' + (c.proximaEm ? ' · próxima compra prevista ' + diaMes(c.proximaEm) + '/' + c.proximaEm.slice(0, 4) : ' · sem data definida') + (c.loja ? ' · loja preferencial: ' + c.loja + ' (texto, sem garantia)' : '') + (c.minimo != null ? ' · mínimo ' + c.minimo : '')),
        el('div', { class: 'botoes' },
          botao(c.ativo === false ? 'Retomar' : 'Pausar', { acao: 'recorrenciaPausar', nome: c.nome, ativo: c.ativo === false }, { classe: 'leve', rotuloLongo: (c.ativo === false ? 'Retomar' : 'Pausar') + ' a recorrência de ' + c.nome }))),
    };
  });
  const sugestoes = (r.sugestoes || []).map((s) => ({
    termo: s.item, tipo: 'sugestao',
    no: el('article', { class: 'item' }, el('strong', {}, s.item),
      el('p', { class: 'suave' }, 'Repor ' + (s.qtd || 1) + (s.loja ? ' · ' + s.loja : '') + (s.proximaEm ? ' · previsto para ' + diaMes(s.proximaEm) : '') + (s.embalagem > 1 ? ' · ' + s.embalagem + ' embalagens' : ''))),
  }));
  const vazioRec = el('div', { class: 'casa-vazio' }, el('p', {}, 'Nenhuma compra recorrente configurada.'), atalho('casa/estoque', 'Escolher produto na Lista e estoque', 'bt'));
  return secao('recorrencia', 'Compras recorrentes',
    fonteLeitura(r.fonte, r.atualizadoEm),
    nomes.length ? dobra('rec-nova', 'Configurar recorrência', form) : el('div', { class: 'casa-vazio' }, el('p', {}, 'Cadastre um produto na Lista e estoque para criar uma compra recorrente.'), atalho('casa/estoque', 'Ir para Lista e estoque', 'bt')),
    filtravel('recorrencia', 'Buscar produto', [['', 'Todas'], ['ativa', 'Ativas'], ['pausada', 'Pausadas'], ['sugestao', 'Sugestões de reposição']], [...cardsConfig, ...sugestoes], 'lista', vazioRec, 'Nenhum item neste filtro.'));
}
const campoCasa = (chave, atributos) => campo(chave, 'input', { autocomplete: 'off', ...atributos });
// UX56: todo número da Casa vem pronto do backend (contagem-casa.js, em d.dia.contagens); aqui só se lê. Sem ele (payload antigo em cache): "—".
const contagensDe = (x) => (x && x.contagens && x.contagens.emFalta && x.contagens.precos && x.contagens.ofertas ? x.contagens : null);
// O predicado vem do backend (contagem-casa.js emFalta, em e.emFalta); payload antigo em cache cai na lista de estados.
const estoqueEmFalta = (e) => (typeof e.emFalta === 'boolean' ? e.emFalta : e.estado === 'acabou' || e.estado === 'acabando' || e.estado === 'pouco');
const etiqueta = (texto, tom) => el('span', { class: 'etiqueta ' + tom }, texto);
function estadoDoEstoque(e) {
  if (e.estado === 'acabou') return etiqueta('Acabou', 'atencao');
  if (estoqueEmFalta(e)) return etiqueta('Acabando', 'atencao');
  return etiqueta(e.estado === 'tem' ? 'Em estoque' : 'Sem situação', e.estado === 'tem' ? 'bom' : 'neutro');
}

function novaEntradaEstoque(chave = 'novo-item', inicial = 'tem') {
  const nome = campoCasa(chave, { placeholder: 'Ex.: arroz', required: true, maxlength: 60 });
  const marca = campoCasa(chave + '-marca', { placeholder: 'Ex.: Tio João (opcional)', maxlength: 40 });
  const qtdPacote = campoCasa(chave + '-qtd-pacote', { placeholder: 'Ex.: 1 (deixe vazio se não souber)', inputmode: 'decimal', maxlength: 12 });
  const un = campo(chave + '-un', 'select', { 'aria-label': 'Unidade do pacote' });
  un.append(...[['un', 'Unidade'], ['g', 'Grama'], ['kg', 'Quilo'], ['ml', 'Mililitro'], ['l', 'Litro']].map(([k, r]) => el('option', { value: k }, r)));
  const estado = campo(chave + '-estado', 'select');
  estado.append(...[['tem', 'Em estoque'], ['acabando', 'Acabando'], ['acabou', 'Acabou']].map(([k, r]) => el('option', { value: k }, r)));
  estado.value = rascunhos.get(chave + '-estado') || inicial;
  const disponivel = campoCasa(chave + '-disponivel', { placeholder: 'Deixe vazio se não souber', inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}' });
  const minimo = campoCasa(chave + '-minimo', { placeholder: 'Ex.: 1', inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}' });
  return formularioCasa(chave, 'Adicionar', () => nome.value.trim() && {
    acao: 'estoqueNovo', nome: nome.value.trim(), estado: estado.value,
    ...(marca.value.trim() ? { marca: marca.value.trim() } : {}),
    ...(qtdPacote.value.trim() ? { qtd: qtdPacote.value.trim(), un: un.value } : {}),
    ...(disponivel.value.trim() !== '' ? { disponivel: disponivel.value.trim() } : { disponivel: '' }),
    ...(minimo.value.trim() !== '' ? { minimo: minimo.value.trim() } : {}),
  }, ['Nome do item', nome], ['Marca (opcional)', marca], ['Tamanho do pacote (opcional)', qtdPacote], ['Unidade do pacote', un],
  ['Situação inicial', estado], ['Quantidade disponível (unidades; vazio = não informada)', disponivel], ['Mínimo desejado', minimo]);
}
function botaoBuscarCasa(nome) {
  return botao('Buscar preço online', { acao: 'procurarNome', nome }, { depois: '#casa/precos', rotuloLongo: 'Buscar preço de ' + nome,
    aoDar: () => { rascunhos.set('precos-busca', nome); rascunhos.delete('precos-filtro'); } });
}
function abrirOfertasDoItem(nome, n) {
  return el('a', { href: '#casa/ofertas', class: 'bt', onclick: (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    rascunhos.set('ofertas-busca', nome);
    rascunhos.delete('ofertas-filtro'); rascunhos.set('ofertas-necessidade', ''); rascunhos.set('ofertas-pagina', '1');
  } }, quantidade(n, 'oferta local', 'ofertas locais'));
}

// A fonte é uma só: o estoque. Lista de compras, Estoque e Preços online
// mostram os mesmos produtos e editam o mesmo item.
const ordemDoEstoque = (e) => e.estado === 'acabou' ? 0 : estoqueEmFalta(e) ? 1 : e.estado === 'tem' ? 2 : 3;
const ordemDaCasa = (a, b) => ordemDoEstoque(a) - ordemDoEstoque(b) || a.nome.localeCompare(b.nome, 'pt-BR');

/** Os três estados com um toque: os mesmos botões nas três telas da Casa. */
function botoesSituacao(e) {
  const nome = maiuscula(e.nome);
  return el('div', { class: 'tres', role: 'group', 'aria-label': 'Estoque de ' + nome },
    ESTADOS_ESTOQUE.map(([k, r, c]) => botao(k === 'tem' ? 'Tem' : r, { acao: 'estoque', nome: e.nome, estado: k }, {
      classe: c, extra: { 'aria-pressed': String(e.estado === k) },
    })));
}

/** Quantidade e remover: as mesmas ações mudam o mesmo estoque em qualquer aba. */
function controlesDeEstoque(e, chave) {
  const nome = maiuscula(e.nome);
  const qtd = campoCasa(chave + '-qtd', { value: e.qtd ?? '', placeholder: 'Deixe vazio se não souber', inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}' });
  const minimo = campoCasa(chave + '-minimo', { value: e.minimo ?? 1, inputmode: 'numeric', maxlength: 3, pattern: '[0-9]{0,3}', placeholder: 'Ex.: 1' });
  return {
    quantidade: formularioCasa(chave + '-qtd', 'Salvar', () => qtd.reportValidity() && minimo.reportValidity()
      ? { acao: 'estoqueQtd', nome: e.nome, disponivel: qtd.value, minimo: minimo.value } : null,
      ['Quantidade disponível (unidades; vazio = não informada)', qtd], ['Mínimo desejado (unidades)', minimo]),
    remover: botao('Remover item', { acao: 'estoqueTirar', nome: e.nome }, { classe: 'leve', pergunta: 'Remover ' + nome + ' do estoque?', rotuloLongo: 'Remover ' + nome }),
  };
}

/** O mesmo produto do estoque: cartão na Lista e no Estoque, linha compacta em Preços. */
function itemDoEstoque(e, chave, { ofertas = 0, jaComprei = false, compacto = false, precos = [], listaPrecos = [], janela = null } = {}) {
  const nome = maiuscula(e.nome);
  const { quantidade, remover } = controlesDeEstoque(e, chave);
  const buscar = botaoBuscarCasa(e.nome);
  const vigia = precos.find((p) => p.origem !== 'link' && chaveProduto(p.nome) === chaveProduto(e.nome));
  const cotacao = listaPrecos.find((p) => chaveProduto(p.nome) === chaveProduto(e.nome));
  const naLista = cotacao && cotacao.preco != null ? cotacao : null;
  // A ficha canônica vem do servidor: estoque explícito primeiro, vigia só completa campo vazio.
  const marca = e.marca || vigia?.marca || naLista?.marca || '';
  const qtdPacote = e.qtdPacote ?? (vigia && vigia.qtd != null ? vigia.qtd : null);
  const unPacote = e.unPacote || vigia?.un || '';
  const temPacote = qtdPacote != null && Number(qtdPacote) > 0 && !!unPacote;
  // Editar produto nas três telas grava na lista única; a vigia de preço do mesmo nome acompanha.
  // Uma ação só por item para definir pacote e quantidade (fonte única: e.definirPacoteQtd, calculado no backend).
  // f04/UX57: os tamanhos já vistos nos anúncios (e.embalagemOpcoes, do backend) vêm junto, nesta mesma ação; o cartão de preço só aponta para cá.
  const opcoesPacote = (e.embalagemOpcoes || []).length ? el('div', { class: 'casa-embalagem-opcoes' },
    el('p', { class: 'suave' }, 'Tamanho do pacote a confirmar. Toque no tamanho certo:'),
    el('div', { class: 'botoes' }, e.embalagemOpcoes.map((o) => botao(o.rotulo, { acao: 'embalagemConfirmar', nome: e.nome, qtd: o.qtd, un: o.un }, { rotuloLongo: 'O pacote de ' + e.nome + ' é de ' + o.rotulo })))) : null;
  const editar = dobra(chave + '-editar', e.definirPacoteQtd === true ? 'Definir pacote e quantidade' : 'Editar produto', opcoesPacote, editarProdutoForm({
    id: vigia && vigia.id, nomeAtual: e.nome, nome: e.nome, marca, qtd: temPacote ? qtdPacote : null, un: temPacote ? unPacote : '',
  }, chave + '-editar'));
  const embalagem = temPacote ? String(qtdPacote).replace('.', ',') + ' ' + unPacote : 'não informado';
  const tamanho = [marca, 'Embalagem: ' + embalagem].filter(Boolean).join(' · ');
  const conflitos = Array.isArray(e.conflitos) && e.conflitos.length
    ? el('p', { class: 'aviso', role: 'status' }, 'Conflito de cadastro: ' + e.conflitos.map((c) => c.campo === 'marca'
      ? 'marca no estoque (' + c.estoque + ') difere da vigia (' + c.vigia + ')' : c.campo === 'pacote'
        ? 'tamanho do pacote difere entre estoque e vigia' : 'há mais de um acompanhamento com este nome').join(' · ') + '. Corrija em Editar produto.')
    : null;
  const precoConhecido = conflitos || (naLista ? el('p', { class: 'suave casa-item-preco' }, (naLista.estadoCotacao === 'anterior' ? 'Preço anterior: ' : naLista.kit || naLista.estadoCotacao === 'kit' ? 'Preço do kit — conferir: ' : 'Preço confirmado: '), el('strong', {}, reais(naLista.preco)),
    ' · ' + [nomeLoja(naLista.loja), naLista.precoReferencia, naLista.frete === 0 ? 'frete grátis' : null].filter(Boolean).join(' · '),
    naLista.quando ? ' · leitura ' + quandoLeitura(naLista.quando) : '', naLista.legado ? ' · leitura antiga, ainda sem nova conferência' : null)
    : cotacao?.situacao ? el('p', { class: 'suave casa-item-preco' }, cotacao.situacao, cotacao.motivo ? ' (' + cotacao.motivo + ')' : '') : null);
  const falta = estoqueEmFalta(e);
  const abrirPrecos = (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    rascunhos.set('precos-busca', e.nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1');
  };
  const verPrecos = cotacao ? el('a', { href: '#casa/precos', class: 'bt', onclick: abrirPrecos }, 'Ver preços')
    : el('a', { href: '#casa/precos', class: 'bt', onclick: abrirPrecos }, 'Ver preços');
  const principal = falta
    ? (ofertas ? (() => { const a = abrirOfertasDoItem(e.nome, ofertas); a.textContent = 'Ver onde comprar'; a.classList.add('on'); return a; })() : verPrecos)
    : botao('Buscar preço online', { acao: 'procurarNome', nome: e.nome }, { classe: 'on', depois: '#casa/precos', rotuloLongo: 'Buscar preço de ' + nome,
      aoDar: () => { rascunhos.set('precos-busca', e.nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1'); } });
  const secundarias = el('div', { class: 'botoes' },
    !falta ? verPrecos : null,
    naLista?.link ? linkExterno(naLista.link, ['anuncio', 'produto'].includes(naLista.linkTipo) ? 'Ver anúncio' : 'Ver busca na loja', 'bt') : null);
  const emPacotes = temPacote && String(unPacote).toLowerCase() !== 'un';
  const unidadeContagem = emPacotes ? 'pacote(s) de ' + embalagem : 'unidade(s) do estoque';
  // Marcado em falta (acabou, acabando ou pouco) sem número é "sem contagem", diferente de zero contado. A contagem vem do backend.
  const faltaSemContagem = falta && (e.contagem ? e.contagem === 'sem_contagem' : e.qtd == null);
  const info = el('div', {},
    el('div', { class: 'linha casa-estoque-topo' }, el('h3', { class: 'nome' }, nome), estadoDoEstoque(e)),
    tamanho ? el('p', { class: 'suave' }, tamanho) : null,
    (e.validade || e.recorrente || e.essencial) ? el('p', { class: 'suave' }, [e.validade ? 'Validade ' + diaMes(e.validade) + '/' + e.validade.slice(0, 4) : '', e.recorrente ? 'compra recorrente' : '', e.essencial ? 'essencial' : ''].filter(Boolean).join(' · ')) : null,
    el('p', { class: 'suave' }, e.qtd != null
      ? 'Quantidade disponível: ' + e.qtd + ' ' + unidadeContagem + ' · mínimo: ' + e.minimo + ' ' + unidadeContagem + (e.qtd < e.minimo ? ' · comprar: ' + (e.minimo - e.qtd) : '')
      : 'Quantidade disponível: não informada (diferente de zero)' + (faltaSemContagem ? ' · marcado em falta, sem contagem' : '') + ' · mínimo: ' + e.minimo + ' · quantidade a comprar não calculável' + (temPacote ? '' : ' · edite quantidade e pacote para calcular')),
    precoConhecido,
    botoesSituacao(e));
  const marcarComprado = botao('Já comprei', { acao: 'estoque', nome: e.nome, estado: 'tem' }, { classe: 'leve', rotuloLongo: 'Já comprei ' + nome });
  const buscarNoDetalhe = falta ? buscar : null;
  if (janela) {
    // na janela do item o nome, o preço e a loja já estão em cima: aqui os fatos em pares, a situação e, recolhidos, a contagem e a edição
    const p = janela.preco, sobra = e.validade || e.recorrente || e.essencial;
    return el('div', { class: 'casa-janela-corpo' }, conflitos, p ? null : precoConhecido,
      botoesSituacao(e),
      casaFatos([['Por medida', p ? p.precoReferencia || (p.unitario ? reais(p.unitario.valor) + ' o ' + p.unitario.rotulo : null) : null], ['Preço lido', p ? (p.quando ? quandoLeitura(p.quando) : 'Não disponível') : null], ['Marca', marca || null],
        ['Embalagem', temPacote ? embalagem : 'Não informada'], ['Tem em casa', e.qtd != null ? e.qtd + ' ' + unidadeContagem : 'Não informado'], ['Mínimo', e.minimo != null ? String(e.minimo) : null],
        ['Comprar', e.qtd != null && e.qtd < e.minimo ? String(e.minimo - e.qtd) : null], ['Validade', e.validade ? diaMes(e.validade) + '/' + e.validade.slice(0, 4) : null],
        ['Marcado como', sobra ? [e.recorrente ? 'compra recorrente' : '', e.essencial ? 'essencial' : ''].filter(Boolean).join(', ') : null]]),
      falta ? el('div', { class: 'botoes' }, principal, p || !naLista?.link ? null : secundarias) : el('div', { class: 'botoes' }, verPrecos),
      dobra('gerir-estoque-' + chave, 'Quantidade e opções', quantidade, el('div', { class: 'botoes' }, remover)), editar);
  }
  if (compacto) return el('article', { class: 'item' }, info, principal, secundarias, quantidade, el('div', { class: 'botoes' }, remover), editar);
  return el('article', { class: 'cartao casa-estoque-item' }, info,
    el('div', { class: 'botoes botoes-principais' }, principal),
    secundarias,
    dobra('gerir-estoque-' + chave, 'Quantidade e opções', quantidade,
      el('div', { class: 'botoes' }, ...(falta ? [marcarComprado, buscarNoDetalhe] : []), remover)), editar);
}

/** Estoque e lista de compras na mesma tela: os cartões de cima filtram. */
function estoqueDaCasa(estoque, precos = [], locais = [], listaPrecos = [], contagens = null) {
  const novo = novaEntradaEstoque();
  const opcoes = [['', 'Todas as situações'], ['repor', 'Para repor'], ['acabou', 'Em falta'], ['acabando', 'Acabando'], ['tem', 'Em estoque'], ['sem', 'Sem situação']];
  const linhas = [...estoque].sort(ordemDaCasa).map((e) => ({ termo: [e.nome, e.marca].filter(Boolean).join(' '),
    tipo: [e.estado === 'pouco' ? 'acabando' : e.estado || 'sem', estoqueEmFalta(e) ? 'repor' : ''],
    no: itemDoEstoque(e, 'estoque-' + e.nome, { precos, listaPrecos, jaComprei: estoqueEmFalta(e),
      ofertas: estoqueEmFalta(e) ? locais.filter((o) => Array.isArray(o.itens) && o.itens.includes(e.nome)).length : 0 }) }));
  const faltam = contagens ? contagens.emFalta.acabou : null, acabando = contagens ? contagens.emFalta.acabando + contagens.emFalta.pouco : null;
  const cartao = (filtro, titulo, n, detalhe) => el('button', { type: 'button', class: 'resumo-area', 'data-foco': 'estoque-cartao-' + (filtro || 'todos'),
    'aria-pressed': String((rascunhos.get('estoque-filtro') || '') === filtro),
    // a tela só se redesenha quando os dados mudam: o cartão aplica o filtro direto no seletor da lista
    onclick: (ev) => {
      rascunhos.set('estoque-filtro', filtro); rascunhos.set('estoque-pagina', '1');
      const sel = document.querySelector('[data-foco="estoque-filtro"]');
      if (sel) { sel.value = filtro; sel.dispatchEvent(new Event('input')); }
      for (const b of ev.currentTarget.parentNode.querySelectorAll('button.resumo-area')) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
    } },
    el('span', { class: 'suave' }, titulo), el('strong', { class: 'indicador-valor' }, n == null ? '—' : quantidade(n, 'item', 'itens')), el('span', { class: 'suave' }, detalhe));
  return secao('estoque', 'Lista e estoque',
    el('p', { class: 'suave' }, 'O que falta repor, a situação de cada item, a medida cadastrada e o preço conhecido.'),
    el('div', { class: 'resumo-areas resumo-reposicao' },
      cartao('acabou', 'Em falta', faltam, 'Comprar primeiro'),
      cartao('acabando', 'Acabando', acabando, 'Próxima compra'),
      cartao('', 'Tudo', contagens ? contagens.emFalta.universoTotal : null, 'Ver o estoque inteiro')),
    estoque.length ? el('div', { class: 'acao-secao' }, dobra('adicionar-estoque', 'Adicionar item', novo)) : novo,
    filtravel('estoque', 'Buscar no estoque', opcoes, linhas, 'grade-estoque', 'Os itens cadastrados aparecem aqui.', 'Nenhum item neste filtro.'));
}
function avisosDeCasa(d) {
  const a = d.avisos?.find((o) => o.chave === 'mercado');
  if (!a) return null;
  // uma linha só (protótipo): nome e selo à esquerda, "Ajustar" discreto à direita
  return el('div', { class: 'casa-avisos' }, linhaItem({ nome: 'Avisos de mercado', selo: selo(a.ligado ? 'Ligados' : 'Desligados', a.ligado ? 'ok' : 'neutro'),
    acao: atalho('robo/preferencias', 'Ajustar avisos ›', 'btn-link') }));
}

