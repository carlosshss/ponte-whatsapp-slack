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

function orcamentoDaCasa(d) {
  const x = d.dia || {};
  let o = x.orcamento || null;
  if (o && o.falhou) return secao('orcamento', 'Orçamento da casa', falhaDaFonte('o orçamento', o.motivo));
  const baseO = o;
  // Mês CONSULTADO ('orc-ver'): governa título, linhas, totais, fontes, listas e links. Separado do mês do formulário de limite ('orc-mes').
  const selecionado = rascunhos.get('orc-ver') || baseO?.mes || '';
  const doMes = baseO && baseO.porMes?.[selecionado];
  const mesBase = !!(baseO && selecionado === baseO.mes);
  // Mês sem entrada (e que não é o mês base): nunca cai em outro mês; a tela mostra "período sem dados".
  const periodoSemDados = !!(baseO && selecionado && ((doMes && doMes.semDados === true) || (!doMes && !mesBase)));
  o = !baseO ? baseO : doMes
    ? { ...doMes, porMes: baseO.porMes, previstosPorMes: baseO.previstosPorMes, fonte: baseO.fonte, atualizadoEm: baseO.atualizadoEm }
    : mesBase ? baseO : null;
  const ver = campoCasa('orc-ver', { type: 'month', 'aria-label': 'Mês consultado' });
  ver.value = selecionado;
  ver.addEventListener('change', () => { rascunhos.set('orc-ver', ver.value); desenhar(); }); // só consulta: nada é gravado no servidor
  const seletorMes = baseO ? el('div', { class: 'botoes' }, el('label', {}, 'Mês consultado', ver)) : null;
  const mes = campoCasa('orc-mes', { type: 'month' });
  const cat = campo('orc-cat', 'select', {});
  for (const [k, n] of [['alimentacao', 'Alimentação'], ['higiene', 'Higiene'], ['limpeza', 'Limpeza'], ['pet', 'Pet'], ['manutencao', 'Manutenção'], ['utilidades', 'Utilidades'], ['outros', 'Outros']]) cat.append(el('option', { value: k }, n));
  // Mês do formulário de limite: o que a pessoa digitou; sem digitar, começa no mês consultado (sem ficar amarrado a ele).
  mes.value = rascunhos.get('orc-mes') || baseO?.mes && selecionado || '';
  mes.addEventListener('change', () => { rascunhos.set('orc-mes', mes.value); });
  cat.value = rascunhos.get('orc-cat') || 'alimentacao';
  const valor = campoCasa('orc-valor', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal' });
  const form = formularioCasa('orc-def', 'Definir ou atualizar orçamento', () => (valor.value ? { acao: 'orcamentoDefinir', mes: mes.value, categoria: cat.value, valor: Number(valor.value) } : null),
    ['Mês', mes], ['Categoria', cat], ['Valor previsto (R$) — exemplo: 300,00', valor]);
  // Sem valor previsto não existe "restante": mostra só o que já foi pago/registrado, sem saldo negativo.
  const linhas = ((o && o.linhas) || []).map((l) => {
    const definido = l.definido === true || (l.definido === undefined && l.previsto > 0);
    const semPrevisto = !definido;
    const pago = l.realizado || 0, aPagar = l.comprometido || 0, conhecido = Math.round((pago + aPagar) * 100) / 100;
    return {
      termo: l.categoria, tipo: semPrevisto ? 'sem' : l.restante < 0 ? 'estourou' : 'ok',
      no: el('article', { class: 'item' }, el('strong', {}, String(l.categoria).replace(/^./, (c) => c.toUpperCase())),
        el('p', { class: 'suave' }, semPrevisto
          ? 'Sem orçamento definido · pago/registrado ' + reais(pago) + (aPagar > 0 ? ' · a pagar ' + reais(aPagar) : '') + ' · total conhecido ' + reais(conhecido)
          : (l.definido === true && !(l.previsto > 0) ? 'Orçamento definido: ' + reais(0) : 'Previsto ' + reais(l.previsto)) + ' · pago/registrado ' + reais(pago) + (aPagar > 0 ? ' · a pagar ' + reais(aPagar) : '') + ' · total conhecido ' + reais(conhecido) + ' · sobra ' + reais(l.restante)),
        semPrevisto ? null : l.restante < 0 ? etiqueta('Acima do previsto', 'atencao') : null),
    };
  });
  const mesDoTitulo = periodoSemDados ? selecionado : o?.mes;
  const mesTitulo = mesDoTitulo && /^\d{4}-\d{2}$/.test(mesDoTitulo) ? nomeMes(mesDoTitulo) + ' de ' + mesDoTitulo.slice(0, 4) : (mesDoTitulo || '');
  const temPrevisto = !!(o && o.total && ((o.linhas || []).some((l) => l.definido === true) || o.total.previsto > 0));
  const temCategoriaSemLimite = (o?.linhas || []).some((l) => !l.definido && Number(l.conhecido || 0) !== 0);
  const pago = Number(o?.total?.realizado || 0), aPagar = Number(o?.total?.comprometido || 0);
  const conhecido = Math.round((pago + aPagar) * 100) / 100;
  const conferir = o ? (o.aConferir || 0) + ((o.divergencias || []).length) : 0;
  const duplicados = Number(o?.duplicadosIgnorados || 0);
  const excluidos = o?.excluidosPorMotivo || {};
  const rotuloExcl = { sem_data: 'sem data', sem_valor: 'sem valor', outra_area: 'outra área', fora_escopo: 'fora do escopo doméstico', sem_escopo_domestico: 'a classificar (sem escopo doméstico comprovado)', pedido_sem_data_ou_valor: 'pedido sem data ou valor' };
  const exclTexto = Object.entries(excluidos).filter(([, n]) => n).map(([k, n]) => n + ' ' + (rotuloExcl[k] || k)).join(' · ');
  const outDet = o?.detalheOutros || [];
  const outSoma = outDet.reduce((soma, g) => soma + Number(g.valor || 0), 0);
  const pendentesCl = o?.aClassificar || { quantidade: 0, total: 0, itens: [] };
  const porRegra = o?.classificadosPorRegra || [], regras = o?.regrasDoDono || [];
  const fontesTxt = Object.entries(o?.porFonte || {}).filter(([, v]) => v.n).map(([k, v]) => ({ manual: 'anotado à mão', banco: 'banco', nota: 'nota fiscal', pedido: 'pedido' }[k] || k) + ': ' + v.n + ' (' + reais(v.total) + ')').join(' · ');
  const semConhecido = conhecido === 0 && (o?.semValor || o?.excluidosSemDataOuValor);
  const comMes = (a) => { a.addEventListener('click', () => { rascunhos.set('gastos-mes', selecionado); rascunhos.delete('gastos-pagina'); }); return a; }; // a lista de gastos filtra pelo mês consultado
  if (periodoSemDados) {
    const guardados = Object.keys(baseO.porMes || {}).length;
    return secao('orcamento', 'Orçamento da casa' + (mesTitulo ? ' · ' + mesTitulo : ''),
      fonteLeitura(baseO.fonte, baseO.atualizadoEm), seletorMes,
      el('p', { role: 'status' }, 'Período sem dados: nenhum gasto, pedido ou orçamento registrado em ' + mesTitulo + '.'),
      guardados >= 12 ? el('p', { class: 'suave' }, 'Os meses guardados aqui são os que têm dados, dentro dos últimos 12 meses com registro; um mês mais antigo pode estar fora.') : null,
      dobra('orc-novo', 'Definir ou atualizar orçamento do mês', form));
  }
  return secao('orcamento', 'Orçamento da casa' + (mesTitulo ? ' · ' + mesTitulo : ''),
    fonteLeitura(o && o.fonte, o && o.atualizadoEm), seletorMes,
    o?.parcial || duplicados || conferir || fontesTxt ? dobra('orc-composicao', 'Como a conta foi feita',
      o?.parcial || duplicados || conferir ? el('p', { role: 'status' }, [
        o?.excluidosSemDataOuValor || o?.semValor ? quantidade(o.excluidosSemDataOuValor || o.semValor, 'compra ficou', 'compras ficaram') + ' fora da conta porque veio sem valor ou sem data (excluída, não zero)' + (exclTexto ? ' — ' + exclTexto : '') : '',
        duplicados ? quantidade(duplicados, 'lançamento repetido foi ignorado', 'lançamentos repetidos foram ignorados') + ' para não contar duas vezes' : '',
        conferir ? quantidade(conferir, 'compra parece', 'compras parecem') + ' repetida, sem identificador ou com valor diferente: vale conferir' : ''].filter(Boolean).join('. ') + '.') : null,
      fontesTxt ? el('p', { class: 'suave' }, 'Composição por fonte: ' + fontesTxt + '.') : null) : null,
    o && o.total ? el('div', { class: 'resumo-areas' },
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Previsto'), el('strong', { class: 'indicador-valor' + (!temPrevisto ? ' casa-valor-texto' : '') }, temPrevisto ? reais(o.total.previsto) : 'Não definido'), el('span', { class: 'suave' }, temPrevisto ? 'no mês' : 'Sem orçamento definido')),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Gasto doméstico identificado'), el('strong', { class: 'indicador-valor' + (semConhecido ? ' casa-valor-texto' : '') }, semConhecido ? 'Nenhum valor conhecido' : reais(pago)), el('span', { class: 'suave' }, 'Pago ou registrado · gastos, notas e pedidos comprovados; não afirma banco/quitado')),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Compromissos comprovados'), el('strong', { class: 'indicador-valor' + (aPagar === 0 && (o?.semValor || o?.excluidosSemDataOuValor) ? ' casa-valor-texto' : '') }, aPagar === 0 && (o?.semValor || o?.excluidosSemDataOuValor) ? 'Nenhum compromisso com valor conhecido' : reais(aPagar)), el('span', { class: 'suave' }, 'A pagar (comprometido) · pedidos com etapa comprovada')),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'A classificar (fora do total)'), el('strong', { class: 'indicador-valor' }, reais(pendentesCl.total || 0)), el('span', { class: 'suave' }, quantidade(pendentesCl.quantidade || 0, 'lançamento sem escopo doméstico comprovado', 'lançamentos sem escopo doméstico comprovado'))),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Total conhecido da Casa'), el('strong', { class: 'indicador-valor' + (semConhecido ? ' casa-valor-texto' : '') }, semConhecido ? 'Nenhum compromisso com valor conhecido' : reais(conhecido)), el('span', { class: 'suave' }, 'Total conhecido · pago mais comprometido')),
      temPrevisto ? el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, temCategoriaSemLimite ? 'Sobra nas categorias com limite' : 'Sobra'), el('strong', { class: 'indicador-valor' }, reais(o.total.restante)), el('span', { class: 'suave' }, temCategoriaSemLimite ? 'Não inclui categorias sem orçamento definido' : 'depois dos gastos e do que falta pagar')) : null) : null,
    el('div', { class: 'botoes' }, comMes(atalho('dinheiro/gastos', 'Consultar gastos no Dinheiro'))),
    pendentesCl.quantidade ? dobra('orc-a-classificar', 'A classificar (fora do total) (' + pendentesCl.quantidade + ' · ' + reais(pendentesCl.total) + ')',
      el('p', { class: 'suave' }, 'Estes lançamentos não têm área casa, NF vinculada nem categoria doméstica aprovada; ficam fora do total da Casa até você responder. Toque em "É da casa" ou "Não é": a resposta vale para os próximos lançamentos do mesmo estabelecimento (parcelas e outras datas), sem mexer no que você já classificou à mão.'),
      lista((pendentesCl.itens || []).slice(0, 80).map((g) => el('article', { class: 'item' },
        el('div', { class: 'linha' }, el('strong', {}, g.estab || 'Sem estabelecimento'), el('span', { class: 'valor' }, reais(g.valor))),
        el('p', { class: 'suave' }, [diaMes(g.dia), g.fonte, 'categoria bancária: ' + (g.cat || 'outros'), 'classificação doméstica: pendente'].filter(Boolean).join(' · ')),
        g.marcadoPorVoce ? el('p', { class: 'suave' }, 'Você escolheu a categoria deste lançamento à mão; a regra do estabelecimento não o muda.') : null,
        g.chave && !g.marcadoPorVoce ? el('div', { class: 'botoes' }, [
          botao('É da casa', { acao: 'orcamentoClassificar', id: g.id, chave: g.chave, casa: true }, { rotuloLongo: (g.estab || 'Lançamento') + ' é da casa' }),
          botao('Não é', { acao: 'orcamentoClassificar', id: g.id, chave: g.chave, casa: false }, { rotuloLongo: (g.estab || 'Lançamento') + ' não é da casa' })]) : null,
        g.id != null ? atalho('dinheiro/gastos/' + g.id, 'Abrir lançamento') : null))),
      el('div', { class: 'botoes' }, comMes(atalho('dinheiro/gastos', 'Consultar todos os gastos')))) : null,
    porRegra.length || regras.length ? dobra('orc-classificados', 'Classificados por você (' + porRegra.length + ')',
      el('p', { class: 'suave' }, 'Cada regra vale para o estabelecimento todo (nomes que só diferem por números ou parcela viram um só). "Desfazer" tira a regra e todos os lançamentos dele voltam a "a classificar". Gasto que você marcou à mão não entra na regra.'),
      lista(regras.map((r) => {
        const doMesR = porRegra.filter((g) => g.chave === r.chave), nomes = r.nomes || [];
        return el('article', { class: 'item' },
          el('div', { class: 'linha' }, el('strong', {}, String(r.chave).replace(/^./, (c) => c.toUpperCase())), etiqueta(r.casa ? 'É da casa' : 'Não é da casa', r.casa ? 'ok' : 'neutro')),
          el('p', { class: 'suave' }, [nomes.length ? quantidade(nomes.length, 'nome', 'nomes') + ': ' + nomes.join(', ') : 'nenhum lançamento ainda',
            doMesR.length ? 'neste mês: ' + quantidade(doMesR.length, 'lançamento', 'lançamentos') + ' · ' + reais(doMesR.reduce((s2, g) => s2 + Number(g.valor || 0), 0)) : null].filter(Boolean).join(' · ')),
          el('div', { class: 'botoes' }, [botao('Desfazer', { acao: 'orcamentoClassificar', chave: r.chave, casa: null }, { rotuloLongo: 'Desfazer a classificação de ' + r.chave })]));
      }))) : null,
    dobra('orc-novo', 'Definir ou atualizar orçamento do mês', form),
    outDet.length ? dobra('orc-outros', 'Lançamentos em Outros (' + outDet.length + ' · ' + reais(outSoma) + ')',
      el('p', { class: 'suave' }, 'Cada linha que compõe Outros, com fonte, loja e data; distingue categoria bancária e classificação doméstica; nenhum lançamento é reclassificado automaticamente.'),
      filtravel('orc-outros', 'Buscar em Outros', [['', 'Todas'], ['nota', 'Nota fiscal'], ['banco', 'Banco'], ['manual', 'Manual'], ['pedido', 'Pedido']],
        outDet.map((g) => ({ termo: [g.estab, g.fonte, g.cat, g.categoriaBancaria].filter(Boolean).join(' '), tipo: g.origem || 'manual',
          no: el('article', { class: 'item' },
            el('div', { class: 'linha' }, el('strong', {}, g.estab || 'Sem estabelecimento'), el('span', { class: 'valor' }, reais(g.valor))),
            el('p', { class: 'suave' }, [diaMes(g.dia), g.fonte, 'categoria bancária: ' + (g.categoriaBancaria || g.cat || 'outros'), 'classificação doméstica: ' + (g.categoriaDomestica || g.cat || 'outros')].filter(Boolean).join(' · ')),
            g.origem !== 'pedido' && g.id != null ? atalho('dinheiro/gastos/' + g.id, 'Abrir lançamento') : g.origem === 'pedido' ? el('span', { class: 'suave' }, 'pedido') : null) })), 'lista', 'Nenhum lançamento em Outros.', 'Nenhum lançamento corresponde ao filtro.')) : null,
    filtravel('orcamento', 'Buscar categoria', [['', 'Todas'], ['ok', 'Dentro do previsto'], ['estourou', 'Acima do previsto'], ['sem', 'Sem orçamento']], linhas, 'lista', 'Nenhum orçamento definido para este mês.', 'Nenhuma categoria neste filtro.'));
}
// "Este mês R$ 0,00 · 0 compras" com compras no Histórico confundia: diz quantas foram e por que não há economia.
function textoDaEconomia(e) {
  const n = e.comprasMes || 0, itens = e.itensMes || 0;
  if (!n) return 'Nenhuma compra registrada este mês. Economia só é calculada para compra cujo preço pago foi confirmado e tem preço anterior do mesmo anúncio/medida (mediana de 90 dias); preço anunciado não conta.';
  const quantas = quantidade(n, 'compra', 'compras') + ' este mês' + (itens > n ? ', com ' + itens + ' itens' : '');
  if (!e.quantidade) return quantas + '; nenhuma tinha preço pago confirmado com base anterior comparável, então a economia continua não calculável (não é R$ 0 de resultado).';
  return quantas + '. Economia calculada só para compras com preço pago confirmado e base anterior do mesmo anúncio/medida (mediana de 90 dias).';
}

function economiaDaCasa(d) {
  const x = d.dia || {}, e = x.economia || { eventos: [], total: 0, quantidade: 0, comprasMes: 0 };
  const temBase = (e.quantidade || 0) > 0;
  const linhas = (e.eventos || []).map((ev) => ({
    termo: String(ev.item || ''), tipo: 'evento',
    no: el('article', { class: 'item' }, el('strong', {}, ev.item || 'Item'),
      el('p', { class: 'suave' }, 'Economia de ' + reais((ev.economia || 0) / 100) + ' — pagou ' + reais((ev.preco || 0) / 100) + ' em vez de ' + reais((ev.usual || 0) / 100) + (ev.loja ? ' · ' + ev.loja : ''))),
  }));
  return secao('economia', 'Economia das compras',
    fonteLeitura('histórico de preços do mesmo anúncio (mediana de 90 dias)', x.lidoEm),
    el('div', { class: 'resumo-areas' },
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Este mês'), el('strong', { class: 'indicador-valor' }, temBase ? reais((e.total || 0) / 100) : 'Economia ainda não calculável'), el('span', { class: 'suave' }, quantidade(e.comprasMes ?? e.quantidade ?? 0, 'compra', 'compras'))),
      el('span', { class: 'resumo-area' }, el('span', { class: 'suave' }, 'Cobertura'), el('strong', { class: 'indicador-valor' }, (e.quantidade || 0) + ' de ' + (e.comprasMes || 0)), el('span', { class: 'suave' }, temBase ? 'compras com base anterior para comparar' : 'compras com base anterior para comparar'))),
    temBase ? null : etiqueta('Sem base de comparação', 'neutro'),
    el('p', { class: 'suave' }, textoDaEconomia(e)),
    el('p', { class: 'suave' }, 'Critério: compra cujo preço pago foi confirmado, no período deste mês, comparada à mediana de 90 dias do mesmo anúncio/medida; frete/condição só quando registrados. O Histórico NF (itens de nota, ' + ((d.maisCompra || []).length) + ' produto(s) nos últimos 90 dias) é outro universo e não é somado a estas compras.'),
    filtravel('economia', 'Buscar item economizado', [['', 'Todos']], linhas, 'lista', 'Nenhum evento de economia registrado.', 'Nenhum resultado.'));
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

