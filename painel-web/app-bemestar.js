'use strict';
// ---------- Água e refeições: as duas linhas de Hoje e a janela lateral com metas, refeições do dia, gráficos e "Minha meta" ----------
const mostraMl = (v) => v.toLocaleString('pt-BR');
const rotuloRefeicoes = (n) => quantidade(n, 'refeição', 'refeições');
/** Barra de progresso de uma meta; passou da meta, fica cheia e na cor de atenção (o texto ao lado diz o número). */
const barraDaMeta = (valor, meta, tetoDiario = false) => el('span', { class: 'track', 'aria-hidden': 'true' },
  el('span', { class: 'fill' + (tetoDiario && valor > meta ? ' passou' : ''), style: 'width:' + Math.min(100, Math.round(valor / meta * 100)) + '%' }));

/** Bloco "Água e refeições" de Hoje: só as barras e os números; o detalhe fica na janela. */
function blocoAguaRefeicoes(b) {
  const tem = numeroDisponivel(b?.aguaMl), meta = numeroDisponivel(b?.metaAguaMl) && b.metaAguaMl > 0 ? b.metaAguaMl : 0;
  const temKcal = numeroDisponivel(b?.kcal), metaKcal = numeroDisponivel(b?.metaKcal) && b.metaKcal > 0 ? b.metaKcal : 0;
  const abrir = () => abrirJanelaDetalhe(opcoesJanelaAgua(b));
  const kcal = !temKcal ? 'Não disponível' : mostraMl(b.kcal) + (metaKcal ? ' de ' + mostraMl(metaKcal) : '') + ' kcal' + (numeroDisponivel(b.refeicoes) ? ' | ' + rotuloRefeicoes(b.refeicoes) : '');
  return el('div', { class: 'block', id: 'agua' },
    el('div', { class: 'bhead' }, el('h3', {}, 'Água e refeições'), el('button', { type: 'button', class: 'btn-link', 'data-foco': 'hoje-agua', onclick: abrir }, 'Histórico ›')),
    linhaItem({ nome: 'Água', apoio: tem && meta ? barraDaMeta(b.aguaMl, meta) : '', valor: tem ? mostraMl(b.aguaMl) + (meta ? ' de ' + mostraMl(meta) + ' ml' : ' ml') : 'Não disponível', aoAbrir: abrir }),
    linhaItem({ nome: 'Refeições', apoio: temKcal && metaKcal ? barraDaMeta(b.kcal, metaKcal, true) : '', valor: kcal, aoAbrir: abrir }));
}

const diaDoGrafico = (iso, hoje) => (iso === hoje ? 'hoje' : diaMes(iso));
/**
 * Gráfico de linha por dia com a meta tracejada. Dia sem registro é um buraco na linha, nunca zero.
 * Passar o dedo ou o mouse mostra o dia; "Ver os valores" traz a mesma coisa em tabela.
 */
function graficoPorDia({ titulo, dias, campo, meta = 0, unidade }) {
  const lidos = dias.filter((d) => numeroDisponivel(d[campo])), hoje = dias.at(-1)?.dia;
  const cab = (texto) => el('div', { class: 'grafico-cab' }, el('h3', {}, titulo), texto);
  if (!lidos.length) return el('div', { class: 'grafico-bem' }, cab(null), el('p', { class: 'suave' }, 'Nada registrado nos últimos ' + dias.length + ' dias.'));
  const L = 380, A = 132, topo = 16, base = 110, esq = 6, dir = 374;
  const maximo = Math.max(meta, ...lidos.map((d) => d[campo])) * 1.08 || 1;
  const x = (i) => esq + (dir - esq) * i / Math.max(1, dias.length - 1), y = (v) => base - (base - topo) * v / maximo, f1 = (n) => n.toFixed(1);
  const trechos = [];
  dias.forEach((d, i) => {
    if (!numeroDisponivel(d[campo])) return;
    if (i && numeroDisponivel(dias[i - 1][campo])) trechos.at(-1).push(f1(x(i)) + ',' + f1(y(d[campo])));
    else trechos.push([f1(x(i)) + ',' + f1(y(d[campo]))]);
  });
  const frase = (d) => diaDoGrafico(d.dia, hoje) + ': ' + (numeroDisponivel(d[campo]) ? mostraMl(d[campo]) + ' ' + unidade : 'sem registro');
  const leitura = el('span', { class: 'grafico-leitura num' }, frase(lidos.at(-1)));
  const guia = svg('line', { class: 'guia', x1: -9, x2: -9, y1: topo, y2: base });
  const desenho = svg('svg', { viewBox: '0 0 ' + L + ' ' + A, role: 'img', 'aria-label': titulo + ', últimos ' + dias.length + ' dias. ' + quantidade(lidos.length, 'dia com registro', 'dias com registro') +
      (meta ? '; meta de ' + mostraMl(meta) + ' ' + unidade : '') + '. ' + frase(lidos.at(-1)) + '.' },
    ...[svg('line', { class: 'chao', x1: esq, x2: dir, y1: base, y2: base }),
    meta ? svg('line', { class: 'meta', x1: esq, x2: dir, y1: f1(y(meta)), y2: f1(y(meta)) }) : null,
    guia,
    ...trechos.filter((t) => t.length > 1).map((t) => svg('polyline', { class: 'linha', points: t.join(' ') })),
    ...dias.map((d, i) => (numeroDisponivel(d[campo]) ? svg('circle', { class: 'ponto', cx: f1(x(i)), cy: f1(y(d[campo])), r: 4 }) : null)),
    meta ? svg('text', { x: esq, y: f1(y(meta) - 5) }, 'meta ' + mostraMl(meta)) : null,
    svg('text', { x: esq, y: A - 6 }, diaDoGrafico(dias[0].dia, hoje)),
    svg('text', { x: f1(x(Math.floor(dias.length / 2))), y: A - 6, 'text-anchor': 'middle' }, diaDoGrafico(dias[Math.floor(dias.length / 2)].dia, hoje)),
    svg('text', { x: dir, y: A - 6, 'text-anchor': 'end' }, 'hoje')].filter(Boolean));
  const apontar = (ev) => {
    const r = desenho.getBoundingClientRect();
    const i = Math.max(0, Math.min(dias.length - 1, Math.round(((ev.clientX - r.left) / r.width * L - esq) / (dir - esq) * (dias.length - 1))));
    guia.setAttribute('x1', f1(x(i))); guia.setAttribute('x2', f1(x(i)));
    leitura.textContent = frase(dias[i]);
  };
  desenho.addEventListener('pointermove', apontar);
  desenho.addEventListener('pointerdown', apontar);
  desenho.addEventListener('pointerleave', () => { guia.setAttribute('x1', -9); guia.setAttribute('x2', -9); leitura.textContent = frase(lidos.at(-1)); });
  return el('div', { class: 'grafico-bem' }, cab(leitura), desenho,
    el('details', {}, el('summary', {}, 'Ver os valores'),
      el('table', {}, el('caption', { class: 'so-leitor' }, titulo), el('tbody', {}, [...dias].reverse().map((d) => el('tr', {}, el('th', { scope: 'row' }, diaDoGrafico(d.dia, hoje)),
        el('td', { class: 'num' }, numeroDisponivel(d[campo]) ? mostraMl(d[campo]) + ' ' + unidade : 'sem registro')))))));
}

const OPCOES_META = {
  sexo: [['', 'Escolher'], ['m', 'Homem'], ['f', 'Mulher']],
  atividade: [['', 'Escolher'], ['parado', 'Quase sem exercício'], ['leve', 'Leve: 1 a 3 dias por semana'], ['moderado', 'Moderada: 3 a 5 dias por semana'], ['alto', 'Alta: 6 a 7 dias por semana'], ['intenso', 'Muito alta: treino ou trabalho pesado']],
  ritmo: [['moderado', 'Moderado: cerca de 500 kcal'], ['leve', 'Leve: cerca de 250 kcal']],
};
/** "Minha meta": os dados da conta, o resultado na hora (a conta é do servidor) e a meta digitada. `aoSalvar(novo)` recebe os números atualizados. */
function minhaMeta(b, aoSalvar) {
  const p = b.perfil || {}, texto = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
  const entrada = (nome, rotulo, valor, extra = {}) => { const c = el('input', { type: 'text', autocomplete: 'off', 'data-foco': 'meta-' + nome, ...extra }); c.value = valor; campos[nome] = c; return el('label', {}, rotulo, c); };
  const escolha = (nome, rotulo) => { const c = el('select', { 'data-foco': 'meta-' + nome }, OPCOES_META[nome].map(([v, t]) => el('option', { value: v }, t))); c.value = p[nome] || OPCOES_META[nome][0][0]; campos[nome] = c; return el('label', { class: nome === 'sexo' ? '' : 'inteira' }, rotulo, c); };
  const campos = {};
  const conta = el('p', { class: 'conta', role: 'status' }, b.conta?.texto || 'Preencha os dados para calcular a meta.');
  const erro = el('p', { class: 'erro', role: 'alert', hidden: true });
  const lerPerfil = () => Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value]));
  const mostrarErro = (t) => { erro.textContent = t; erro.hidden = !t; };
  const falhou = (e) => { if (e.status === 401) { fecharJanelaAberta(); abrirLogin('Sua sessão expirou. Entre para continuar.'); } else mostrarErro(e.status ? e.message : 'Sem conexão com o robô. Tente de novo.'); };
  let espera = null, vez = 0;
  const calcular = () => {
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const minha = ++vez;
      try { const r = await api('/api/bemestar', { acao: 'calcular', perfil: lerPerfil() }); if (minha === vez) { conta.textContent = r.texto; mostrarErro(''); } }
      catch (e) { if (minha === vez) falhou(e); }
    }, 450);
  };
  const enviar = async (botaoUsado, corpo) => {
    if (botaoUsado.disabled) return;
    clearTimeout(espera); vez++;
    botaoUsado.disabled = true;
    try {
      const r = await api('/api/bemestar', corpo);
      avisar(r.texto);
      if (r.bemEstar) aoSalvar(r.bemEstar);
      carregar();
    } catch (e) { falhou(e); } finally { botaoUsado.disabled = false; }
  };
  const kcal = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Ex.: 2000', 'data-foco': 'meta-kcal' });
  kcal.value = b.metaModo === 'manual' ? String(b.metaKcal) : '';
  const usar = el('button', { type: 'submit', class: 'btn-principal', 'data-foco': 'meta-usar' }, b.metaModo === 'auto' ? 'Atualizar minha meta' : 'Usar a meta calculada');
  const fixar = el('button', { type: 'submit', class: 'btn-secundario', 'data-foco': 'meta-fixar' }, 'Usar esta');
  const desligar = b.metaModo ? el('button', { type: 'button', class: 'btn-link', 'data-foco': 'meta-desligar', onclick: () => enviar(desligar, { acao: 'desligar' }) }, 'Desligar a meta') : null;
  const situacao = b.metaModo === 'auto' ? (b.metaKcal > 0 ? 'Automática: ' + mostraMl(b.metaKcal) + ' kcal por dia. Muda sozinha quando você muda o peso.' : 'Automática, ainda sem valor.')
    : b.metaModo === 'manual' ? 'Digitada por você: ' + mostraMl(b.metaKcal) + ' kcal por dia.' : 'Você está sem meta de calorias.';
  return el('div', { class: 'minha-meta' }, el('h3', {}, 'Minha meta'), el('p', { class: 'suave' }, situacao),
    el('form', { class: 'meta-dados', novalidate: true, oninput: calcular, onsubmit: (ev) => { ev.preventDefault(); enviar(usar, { acao: 'automatica', perfil: lerPerfil() }); } },
      entrada('peso', 'Peso (kg)', texto(p.peso), { inputmode: 'decimal', placeholder: 'Ex.: 82,5' }), entrada('altura', 'Altura (cm)', texto(p.altura), { inputmode: 'decimal', placeholder: 'Ex.: 178' }),
      entrada('nascimento', 'Idade ou nascimento', p.nascimento ? diaMes(p.nascimento) + '/' + p.nascimento.slice(0, 4) : texto(p.idade), { placeholder: '40 ou 10/05/1986' }), escolha('sexo', 'Sexo (muda a conta)'),
      escolha('atividade', 'Atividade física'), escolha('ritmo', 'Ritmo do déficit'), conta, erro, usar),
    el('form', { class: 'meta-digitada', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); enviar(fixar, { acao: 'manual', kcal: kcal.value }); } }, el('label', {}, 'Ou digite a meta (kcal por dia)', kcal), fixar),
    desligar);
}

/** Corpo da janela; depois de salvar a meta, troca-se por inteiro com os números novos. */
function corpoAguaRefeicoes(b) {
  if (!b) return corpoHoje(el('p', { class: 'empty' }, 'O registro de água e refeições não respondeu agora.'));
  const linhaMeta = (nome, valor, meta, unidade, teto = false) => {
    const tem = numeroDisponivel(valor), com = tem && meta > 0;
    const resto = !com ? '' : teto && valor > meta ? 'passou ' + mostraMl(valor - meta) + ' ' + unidade : valor >= meta ? 'meta cumprida' : 'faltam ' + mostraMl(meta - valor) + ' ' + unidade;
    return el('div', { class: 'cat' }, el('div', { class: 't' }, el('span', {}, nome), el('span', { class: 'v num' }, tem ? mostraMl(valor) + (com ? '' : ' ' + unidade) : 'Não disponível', com ? el('small', {}, 'de ' + mostraMl(meta) + ' ' + unidade) : null)),
      com ? barraDaMeta(valor, meta, teto) : null, resto ? el('p', { class: 'resto' }, resto) : null);
  };
  const refeicoes = numeroDisponivel(b.refeicoes) ? b.refeicoes : null, itens = b.lista || [];
  const corpo = corpoHoje(
    linhaMeta('Água hoje', b.aguaMl, b.metaAguaMl, 'ml'),
    linhaMeta('Calorias hoje (estimativa)', b.kcal, b.metaKcal, 'kcal', true),
    el('div', {}, el('div', { class: 'kv' }, el('span', {}, 'Refeições hoje'), el('span', {}, refeicoes === null ? 'Não disponível' : refeicoes ? quantidade(refeicoes, 'registrada', 'registradas') : 'nenhuma registrada')),
      itens.map((r) => el('div', { class: 'refeicao-dia' }, el('span', { class: 'num suave' }, r.hora), el('span', { class: 'nome' }, r.nome), el('span', { class: 'num' }, mostraMl(r.kcal) + ' kcal')))),
    b.dias ? [graficoPorDia({ titulo: 'Calorias por dia', dias: b.dias, campo: 'kcal', meta: b.metaKcal, unidade: 'kcal' }), graficoPorDia({ titulo: 'Água por dia', dias: b.dias, campo: 'aguaMl', meta: b.metaAguaMl, unidade: 'ml' })] : null,
    b.perfil ? minhaMeta(b, (novo) => { corpo.replaceWith(corpoAguaRefeicoes(novo)); janelaDetalhe?.janela.focus({ preventScroll: true }); }) : null,
    el('p', { class: 'info' }, 'Para registrar, mande no WhatsApp: "bebi 300 ml" ou "comi arroz, feijão e salada". Aqui aparece só o que você registrou.'));
  return corpo;
}
const opcoesJanelaAgua = (b) => ({ titulo: 'Água e refeições', apoio: 'o que você registrou pelo WhatsApp', corpo: corpoAguaRefeicoes(b) });
