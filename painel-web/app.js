'use strict';
// Todo texto vindo da ponte entra por textContent (nunca innerHTML): nomes de produtos vêm da internet/OCR.
const raiz = document.getElementById('raiz');
let csrf = '';
const COR = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#7A7A7A', '#8C6BB1'];
const reais = (n) => 'R$ ' + Number(n || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const nomeMes = (m) => { const [a, x] = m.split('-'); return ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+x - 1] + '/' + a.slice(2); };
function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  for (const f of filhos.flat()) if (f != null) e.append(f.nodeType ? f : document.createTextNode(String(f)));
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, ...filhos) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const f of filhos.flat()) if (f != null) e.append(f.nodeType ? f : document.createTextNode(String(f))); return e; }

async function api(caminho, corpo) {
  const r = await fetch(caminho, corpo ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': csrf }, body: JSON.stringify(corpo) } : {});
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.erro || r.status); e.status = r.status; throw e; } return j;
}

function telaLogin(semSenha, msg) {
  raiz.replaceChildren(el('div', { class: 'entrar cartao' }, el('h1', {}, 'Painel da ponte'),
    semSenha ? el('p', { class: 'erro' }, 'Senha ainda não definida. No PC, rode: node senha-painel.js') : null,
    el('form', { onsubmit: async (ev) => { ev.preventDefault(); const i = ev.target.senha; try { await api('/api/login', { senha: i.value }); i.value = ''; iniciar(); } catch (e) { telaLogin(semSenha, e.message); } } },
      el('input', { type: 'password', name: 'senha', placeholder: 'Senha', autocomplete: 'current-password', autofocus: '' }), el('button', { class: 'on', type: 'submit' }, 'Entrar'), msg ? el('p', { class: 'erro' }, msg) : null)));
}

function barrasEmpilhadas(meses, series) {
  const W = 520, H = 220, m = { e: 44, d: 8, t: 8, b: 24 }, w = W - m.e - m.d, h = H - m.t - m.b;
  const tot = meses.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.valores[i]), 0)); const max = Math.max(1, ...tot);
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': 'Gastos por mês e categoria' });
  for (let k = 0; k <= 4; k++) { const y = m.t + h - h * k / 4; g.append(svg('line', { x1: m.e, x2: W - m.d, y1: y, y2: y, class: 'eixo' }), svg('text', { x: m.e - 4, y: y + 4, 'text-anchor': 'end' }, Math.round(max * k / 4))); }
  const bw = w / meses.length * 0.6;
  meses.forEach((mes, i) => {
    let y = m.t + h; const x = m.e + w / meses.length * (i + 0.2);
    series.forEach((s, j) => { const v = Math.max(0, s.valores[i]); if (!v) return; const alt = h * v / max; y -= alt; g.append(svg('rect', { x, y, width: bw, height: alt, fill: COR[j % COR.length], rx: 2 }, svg('title', {}, `${s.cat} ${nomeMes(mes)}: ${reais(v)}`))); });
    g.append(svg('text', { x: x + bw / 2, y: H - 6, 'text-anchor': 'middle' }, nomeMes(mes)));
  });
  return g;
}
function barrasAgrupadas(meses, series) {
  const W = 520, H = 200, m = { e: 44, d: 8, t: 8, b: 24 }, w = W - m.e - m.d, h = H - m.t - m.b;
  const max = Math.max(1, ...series.flatMap((s) => s.valores));
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img' });
  for (let k = 0; k <= 4; k++) { const y = m.t + h - h * k / 4; g.append(svg('line', { x1: m.e, x2: W - m.d, y1: y, y2: y, class: 'eixo' }), svg('text', { x: m.e - 4, y: y + 4, 'text-anchor': 'end' }, Math.round(max * k / 4))); }
  const gw = w / meses.length, bw = gw * 0.7 / series.length;
  meses.forEach((mes, i) => { series.forEach((s, j) => { const alt = h * s.valores[i] / max; g.append(svg('rect', { x: m.e + gw * i + gw * 0.15 + bw * j, y: m.t + h - alt, width: bw - 2, height: alt, fill: s.cor, rx: 2 }, svg('title', {}, `${s.nome} ${nomeMes(mes)}: ${reais(s.valores[i])}`))); }); g.append(svg('text', { x: m.e + gw * i + gw / 2, y: H - 6, 'text-anchor': 'middle' }, nomeMes(mes))); });
  return g;
}
const legenda = (itens) => el('div', { class: 'leg' }, itens.map(([n, c]) => el('span', {}, el('i', { style: `background:${c}` }), n)));

function chaveLigaDesliga(rotulo, ligado, aoMudar) {
  const b = el('button', { class: ligado ? 'on' : '', onclick: async () => { b.disabled = true; try { await aoMudar(!ligado); } catch (e) { alert(e.message); } carregar(); } }, ligado ? 'Ligado' : 'Desligado');
  return el('div', { class: 'chave' }, el('span', {}, rotulo), b);
}

function cartaoAgentes(lista) {
  const c = el('div', { class: 'cartao largo' }, el('h2', {}, 'Agentes'));
  const tempo = (s) => s == null ? '—' : (s < 60 ? s + 's' : s < 3600 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h');
  const pre = el('pre', { class: 'log', style: 'display:none' });
  for (const a of lista) {
    const verLog = el('button', { class: 'sec', onclick: async () => {
      try {
        const r = await api('/api/agentes/log?nome=' + encodeURIComponent(a.nome) + '&linhas=120');
        pre.textContent = r.texto || '(log vazio)';
        pre.style.display = pre.style.display === 'none' ? 'block' : 'none';
        pre.scrollTop = pre.scrollHeight;
      } catch (e) { alert(e.message); }
    } }, 'Log');
    const reiniciar = a.reiniciavel ? el('button', { class: 'sec', onclick: async () => {
      if (!confirm('Reiniciar ' + a.nome + '?' + (a.aviso ? '\n\n⚠️ ' + a.aviso : ''))) return;
      try { await api('/api/agentes/reiniciar', { nome: a.nome }); setTimeout(() => carregar(), 3000); } catch (e) { alert(e.message); }
    } }, 'Reiniciar') : el('span', { class: 'suave' }, 'reinicia pelo botão da ponte');
    c.append(el('div', { class: 'chave' },
      el('span', {}, a.nome + ' — ' + a.descricao),
      el('span', { class: a.vivo ? 'vale' : 'nao' }, a.vivo ? 'no ar há ' + tempo(a.haSegundos) : 'parado'),
      verLog, reiniciar));
  }
  const bPonte = el('button', { class: 'sec', onclick: async () => {
    if (!confirm('Reiniciar a ponte? Ela roda os testes antes e volta em uns 2 minutos.')) return;
    try { await api('/api/reiniciar', {}); alert('Reiniciando. Espere uns 2 minutos e entre de novo.'); } catch (e) { alert(e.message); }
  } }, 'Reiniciar a ponte');
  c.append(el('div', { class: 'chave' }, el('span', {}, 'Ponte (roda testes antes)'), bPonte));
  c.append(pre);
  return c;
}

function cartaoIA(ias) {
  const c = el('div', { class: 'cartao largo' }, el('h2', {}, 'Agentes de IA'));
  c.append(el('p', {}, el('strong', {}, 'Quem responde: '), ias.modo === 'deepseek' ? 'DeepSeek (assumiu tudo)' : 'Claude, com reserva automática'));
  const linha = (rotulo, ok, detalhe) => el('div', { class: 'chave' }, el('span', {}, rotulo), el('span', { class: ok ? 'vale' : 'nao' }, detalhe));
  const det = (o) => (!o || !o.disponivel) ? 'não configurado' : ([o.ok ? 'respondeu ' + o.ok + 'x' : null, o.falhas ? 'falhou ' + o.falhas + 'x' : null].filter(Boolean).join(', ') || 'pronto');
  c.append(linha('Claude', ias.claude.estado === 'disponivel', ias.claude.estado === 'disponivel' ? 'disponível' : 'pausado até ' + ias.claude.voltaAs));
  c.append(linha('ChatGPT (Codex)', !!(ias.codex && ias.codex.disponivel), det(ias.codex)));
  c.append(linha('DeepSeek', !!(ias.deepseek && ias.deepseek.disponivel), det(ias.deepseek)));
  const mel = ias.melhorias || [];
  c.append(el('p', { class: 'suave' }, ias.ocupado ? 'Implementando uma melhoria agora.' : (mel.length ? 'Melhorias abertas: ' + mel.map((m) => m.id + ' [' + m.estado + ']').join(' · ') : 'Nenhuma melhoria aberta.')));
  if ((ias.conversas || []).length) c.append(el('p', { class: 'suave' }, 'Conversas ativas: ' + ias.conversas.map((x) => x.apelido).join(', ')));
  const por = Object.entries(ias.uso.por || {}).map(([m, n]) => m + ' ' + n).join(', ');
  c.append(el('p', { class: 'suave' }, 'Hoje: ' + ias.uso.chamadas + ' chamada(s)' + (por ? ' — ' + por : '') + (ias.uso.usd ? ' — US$ ' + Number(ias.uso.usd).toFixed(2) : '')));
  const b = el('button', { class: ias.modo === 'deepseek' ? 'on' : 'sec', onclick: async () => { b.disabled = true; try { await api('/api/ia', { modo: ias.modo === 'deepseek' ? 'auto' : 'deepseek' }); } catch (e) { alert(e.message); } carregar(); } }, ias.modo === 'deepseek' ? 'Devolver ao Claude' : 'DeepSeek assume tudo');
  c.append(el('div', { class: 'chave' }, el('span', {}, 'Controle'), b));
  return c;
}

function cartaoServidor(s) {
  const c = el('div', { class: 'cartao largo' }, el('h2', {}, 'Servidor' + (s.nome ? ' — ' + s.nome : '')));
  const gb = (b) => (Number(b || 0) / 1073741824).toFixed(1) + ' GB';
  const pct = (parte, total) => (total ? Math.round(100 * parte / total) + '%' : '—');
  const dur = (seg) => {
    const d = Math.floor(seg / 86400), h = Math.floor((seg % 86400) / 3600), m = Math.floor((seg % 3600) / 60);
    return d ? d + ' d ' + h + ' h' : h ? h + ' h ' + m + ' min' : m + ' min';
  };
  const linha = (rotulo, valor, detalhe) => el('div', { class: 'chave' }, el('span', {}, rotulo), el('span', {}, valor + (detalhe ? ' ' : ''), detalhe ? el('span', { class: 'suave' }, detalhe) : null));
  if (s.memoria) {
    const usada = s.memoria.total - s.memoria.livre;
    c.append(linha('Memória', gb(usada) + ' de ' + gb(s.memoria.total), '(' + pct(usada, s.memoria.total) + ' usada)'));
  }
  if (s.disco) c.append(linha('Disco', gb(s.disco.livre) + ' livres', 'de ' + gb(s.disco.total)));
  if (s.carga) c.append(linha('Carga', s.carga.join(' / '), 'em ' + (s.nucleos || '?') + ' núcleo(s)'));
  if (s.processoMb) c.append(linha('Processo da ponte', s.processoMb + ' MB'));
  if (s.noAr) c.append(linha('No ar', dur(s.noAr)));
  if (s.bateria != null) c.append(linha('Bateria', s.bateria + '%', s.bateriaEstado ? '(' + s.bateriaEstado + ')' : ''));
  if (s.estacao) {
    const e = s.estacao;
    c.append(linha('WhatsApp (estação)', e.ok ? (e.pronto ? 'conectada' : 'sem sessão') : 'fora', e.ok ? (e.numero ? '· ' + e.numero : '') : '· ' + (e.motivo || '')));
  }
  c.append(el('p', { class: 'suave' }, [s.plataforma, s.node ? 'Node ' + s.node : null, s.modelo || null].filter(Boolean).join(' · ')));
  return c;
}

/** Melhorias: o que espera você vem primeiro, com botões. As encerradas ficam recolhidas. */
function cartaoMelhorias(lista) {
  const c = el('div', { class: 'cartao largo' }, el('h2', {}, 'Melhorias'));
  const aviso = el('p', { class: 'suave' });
  const mandar = async (botao, corpo) => {
    botao.disabled = true;
    try { const r = await api('/api/melhorias', corpo); if (r.texto) aviso.textContent = r.texto; setTimeout(carregar, 1500); } catch (e) { aviso.textContent = e.message; botao.disabled = false; }
  };
  const botao = (rotulo, classe, corpo, pergunta) => { const b = el('button', { class: classe, onclick: () => { if (!pergunta || confirm(pergunta)) mandar(b, corpo); } }, rotulo); return b; };
  const escrever = (rotulo, dica, montar) => {
    const t = el('textarea', { rows: '2', placeholder: dica, 'aria-label': dica });
    const b = el('button', { class: 'sec', onclick: () => { if (t.value.trim()) mandar(b, montar(t.value)); else t.focus(); } }, rotulo);
    return el('div', { class: 'escrever' }, t, b);
  };
  const abertas = lista.filter((x) => !['aplicada', 'descartada'].includes(x.estado)), resto = lista.filter((x) => !abertas.includes(x));
  const paradas = resto.filter((x) => x.faltaReiniciar);
  if (paradas.length) {
    const b = el('button', { class: 'on', onclick: async () => { if (!confirm('Reiniciar a ponte agora? Ela fica uns 2 minutos fora do ar.')) return; b.disabled = true; try { await api('/api/reiniciar', {}); aviso.textContent = 'Reiniciando. Volte em uns 2 minutos.'; } catch (e) { aviso.textContent = e.message; } } }, 'Reiniciar agora');
    c.append(el('div', { class: 'chave' }, el('span', {}, 'Aplicada, mas só vale depois de reiniciar: ' + paradas.map((x) => '#' + x.id).join(', ')), b));
  }
  if (!abertas.length) c.append(el('p', { class: 'suave' }, 'Nenhuma melhoria aberta.'));
  for (const x of [...abertas].sort((a, b) => Number(b.esperaVoce) - Number(a.esperaVoce) || b.id - a.id)) {
    const item = el('div', { class: 'melhoria' },
      el('div', {}, el('strong', {}, '#' + x.id + ' '), el('span', { class: x.esperaVoce ? 'vale' : 'nao' }, x.rotulo)),
      el('div', {}, x.titulo || x.texto));
    const detalhe = x.estado === 'debate' ? x.resposta : x.estado === 'pronta' ? x.resumo : '';
    if (detalhe) item.append(el('div', { class: 'suave quebra' }, detalhe));
    const bs = el('div', { class: 'botoes' });
    if (x.estado === 'debate') bs.append(x.esperaVoce ? botao('Pode fazer', 'on', { acao: 'fazer', id: x.id }) : botao('Responder de novo', 'sec', { acao: 'pensar', id: x.id }));
    if (x.estado === 'pronta') bs.append(x.reinicio
      ? botao('Aplicar e reiniciar', 'on', { acao: 'aplicar e reiniciar', id: x.id }, 'Aplicar a melhoria ' + x.id + ' e reiniciar? Fica uns 2 minutos fora do ar.')
      : botao('Aplicar', 'on', { acao: 'aplicar', id: x.id }, 'Aplicar a melhoria ' + x.id + '?'));
    if (x.estado === 'falhou') bs.append(botao('Tentar de novo', 'on', { acao: 'fazer', id: x.id }));
    if (x.estado !== 'fazendo') bs.append(botao('Descartar', 'sec', { acao: 'descartar', id: x.id }, 'Descartar a melhoria ' + x.id + '?'));
    item.append(bs);
    if (x.estado !== 'fazendo') item.append(escrever('Mudar', 'O que você quer diferente?', (t) => ({ acao: 'mudar', id: x.id, texto: t })));
    c.append(item);
  }
  c.append(aviso, el('h3', {}, 'Pedir uma melhoria'), escrever('Pedir', 'Descreva o que você quer, do seu jeito', (t) => ({ acao: 'nova', texto: t })));
  if (resto.length) c.append(el('details', {}, el('summary', {}, 'Encerradas (' + resto.length + ')'), el('table', {}, [...resto].reverse().map((x) => el('tr', {}, el('td', {}, '#' + x.id), el('td', {}, x.rotulo), el('td', {}, x.titulo || x.texto))))));
  return c;
}

function desenhar(d) {
  const grade = el('div', { class: 'grade' });
  grade.append(cartaoMelhorias(d.melhorias || []));
  if (d.servidor) grade.append(cartaoServidor(d.servidor));
  if (d.ias) grade.append(cartaoIA(d.ias));
  if (d.agentes && d.agentes.length) grade.append(cartaoAgentes(d.agentes));
  grade.append(el('div', { class: 'cartao' }, el('h2', {}, 'Gasto do mês (' + nomeMes(d.resumo.mes) + ')'), el('div', { class: 'num' }, reais(d.resumo.totalMes)), el('div', { class: 'suave' }, 'Projeção até o fim do mês: ' + reais(d.resumo.projecaoMes) + ' (só o que você registrou)')));
  const c = d.combustivel[d.combustivel.length - 1];
  grade.append(el('div', { class: 'cartao' }, el('h2', {}, 'Combustível no mês'), el('div', { class: 'num' }, reais(c.liquido)), el('div', { class: 'suave' }, `bruto ${reais(c.bruto)} · devolvido ${reais(c.devolvido)} · líquido é o que saiu do seu bolso`)));
  const ag = el('div', { class: 'cartao largo' }, el('h2', {}, 'Próximos 7 dias'));
  const fq = (q) => new Date(q).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  ag.append(d.compromissos.length ? el('table', {}, d.compromissos.map((c) => el('tr', {}, el('td', {}, fq(c.quando)), el('td', {}, c.texto), el('td', { class: 'suave' }, c.local)))) : el('p', { class: 'suave' }, 'Nada marcado.'));
  grade.append(ag);
  const cat = el('div', { class: 'cartao largo' }, el('h2', {}, 'Gastos por categoria, mês a mês'));
  if (d.porCategoria.length) { cat.append(barrasEmpilhadas(d.meses, d.porCategoria), legenda(d.porCategoria.map((s, j) => [s.cat, COR[j % COR.length]]))); } else cat.append(el('p', { class: 'suave' }, 'Nada registrado ainda.'));
  grade.append(cat);
  grade.append(el('div', { class: 'cartao' }, el('h2', {}, 'Combustível: bruto × líquido'), barrasAgrupadas(d.combustivel.map((x) => x.mes), [{ nome: 'bruto', cor: COR[1], valores: d.combustivel.map((x) => x.bruto) }, { nome: 'líquido', cor: COR[0], valores: d.combustivel.map((x) => x.liquido) }]), legenda([['bruto', COR[1]], ['líquido', COR[0]]])));
  const mc = el('div', { class: 'cartao' }, el('h2', {}, 'O que mais compra (90 dias, das notas)'));
  mc.append(d.maisCompra.length ? el('table', {}, d.maisCompra.map((i) => el('tr', {}, el('td', {}, i.nome), el('td', { class: 'd' }, i.vezes + 'x'), el('td', { class: 'd' }, reais(i.total))))) : el('p', { class: 'suave' }, 'Mande fotos de notas com a legenda "nota".'));
  grade.append(mc);
  const sg = el('div', { class: 'cartao largo' }, el('h2', {}, 'Compras: vale a pena comprar na internet?'));
  sg.append(d.sugestoes.length ? el('table', {}, el('tr', {}, el('th', {}, 'Produto'), el('th', { class: 'd' }, 'Você pagou'), el('th', { class: 'd' }, 'Melhor achado'), el('th', { class: 'd' }, 'Economia'), el('th', {}, 'Veredito')),
    d.sugestoes.map((s) => el('tr', {}, el('td', {}, s.nome), el('td', { class: 'd' }, `${reais(s.pagoUnit)}/${s.base}`),
      el('td', { class: 'd' }, s.melhor ? [`${reais(s.melhor.preco_unit)}/${s.base} · `, s.melhor.link ? el('a', { href: s.melhor.link, target: '_blank', rel: 'noopener noreferrer' }, s.melhor.loja || 'link') : s.melhor.loja] : '—'),
      el('td', { class: 'd' }, s.economia == null ? '—' : s.economia + '%'), el('td', { class: s.veredito === 'vale a pena' ? 'vale' : 'nao' }, s.veredito)))) : el('p', { class: 'suave' }, 'Nenhum produto vigiado. Mande a foto do produto com a legenda "mercado".'));
  sg.append(el('p', { class: 'suave' }, 'Preços da internet: confira frete e prazo. A ponte nunca compra nada.'));
  grade.append(sg);
  if (d.contas && d.contas.length) {
    grade.append(el('div', { class: 'cartao largo' }, el('h2', {}, 'Contas a pagar'),
      el('table', {}, d.contas.map((c) => el('tr', {},
        el('td', { class: 'd' }, new Date(c.quando).toLocaleDateString('pt-BR')),
        el('td', {}, c.texto))))));
  }
  if (d.estoque && d.estoque.length) {
    grade.append(el('div', { class: 'cartao' }, el('h2', {}, 'Estoque da casa'),
      el('table', {}, d.estoque.slice(0, 10).map((i) => el('tr', {},
        el('td', {}, i.nome),
        el('td', { class: 'd' }, i.qtd == null ? '—' : String(i.qtd)),
        el('td', { class: 'd suave' }, i.min == null ? '' : 'mín ' + i.min))))));
  }
  const b = d.banco, bc = el('div', { class: 'cartao largo' }, el('h2', {}, 'Conta bancária: entradas e saídas'));
  if (!b.conectado) bc.append(el('p', { class: 'suave' }, 'Pluggy ainda não conectada. Quando estiver, aparecem aqui entradas, saídas, projeção e assinaturas.'));
  else if (b.erro) bc.append(el('p', { class: 'erro' }, b.erro));
  else { bc.append(barrasAgrupadas(b.meses.map((x) => x.mes), [{ nome: 'entradas', cor: COR[2], valores: b.meses.map((x) => x.entradas) }, { nome: 'saídas', cor: COR[5], valores: b.meses.map((x) => x.saidas) }]), legenda([['entradas', COR[2]], ['saídas', COR[5]]]), el('p', { class: 'suave' }, `Projeção do mês: saídas ${reais(b.projecao.saidas)} · entradas até agora ${reais(b.projecao.entradas)}`));
    if (b.assinaturas.length) bc.append(el('p', { class: 'suave' }, 'Assinaturas: ' + b.assinaturas.map((a) => `${a.nome} ${reais(a.valor)}`).join(' · '))); }
  grade.append(bc);
  if (d.semExplicacao.length) grade.append(el('div', { class: 'cartao largo' }, el('h2', {}, 'Saídas sem explicação'), el('table', {}, d.semExplicacao.map((x) => el('tr', {}, el('td', {}, '#' + x.n), el('td', {}, x.data), el('td', {}, x.desc), el('td', { class: 'd' }, reais(x.valor))))), el('p', { class: 'suave' }, 'Explique no chat: explico N mercado (ou ignorar).')));
  if (d.vigias && d.vigias.length) {
    const cv = el('div', { class: 'cartao' }, el('h2', {}, 'Vigias de preço ativos'));
    cv.append(el('table', {}, d.vigias.map((x) => el('tr', {}, el('td', {}, x.nome), el('td', { class: 'd' }, reais(x.pagoUnit) + '/' + x.base), el('td', { class: 'd' }, x.melhor ? reais(x.melhor) + '/' + x.base : '—'), el('td', { class: 'suave' }, x.loja || '')))));
    cv.append(el('p', { class: 'suave' }, 'Preços da internet: confira frete e prazo. A ponte nunca compra nada.'));
    grade.append(cv);
  }
  if (d.bemEstar && (d.bemEstar.refeicoes || d.bemEstar.aguaMl)) {
    const cb = el('div', { class: 'cartao' }, el('h2', {}, 'Hoje: água e calorias'));
    const b = d.bemEstar;
    cb.append(el('div', { class: 'num' }, b.kcal + ' kcal'), el('div', { class: 'suave' }, b.refeicoes + ' refeição(ões)' + (b.metaKcal ? ' · meta ' + b.metaKcal + ' kcal' : '')));
    cb.append(el('div', { class: 'num' }, b.aguaMl + ' ml'), el('div', { class: 'suave' }, 'água' + (b.metaAguaMl ? ' · meta ' + b.metaAguaMl + ' ml' : '')));
    cb.append(el('p', { class: 'suave' }, 'Valores estimados.'));
    grade.append(cb);
  }
  const av = el('div', { class: 'cartao' }, el('h2', {}, 'Avisos por tipo'), d.avisos.map((a) => chaveLigaDesliga(a.nome, a.ligado, (v) => api('/api/avisos', { chave: a.chave, ligado: v }))),
    el('div', { class: 'chave' }, el('span', { class: 'suave' }, 'Todos'), el('span', {}, el('button', { class: 'sec', onclick: async () => { await api('/api/avisos', { chave: 'todos', ligado: true }); carregar(); } }, 'Ligar todos'), ' ', el('button', { class: 'sec', onclick: async () => { await api('/api/avisos', { chave: 'todos', ligado: false }); carregar(); } }, 'Desligar todos'))),
    el('p', { class: 'suave' }, 'Seus "lembra ..." sempre saem. Número de avisos: ' + (d.numeroAvisos ? 'ativado' : 'desligado (avisos vão ao grupo "Meu")')));
  const op = el('div', { class: 'cartao' }, el('h2', {}, 'Respostas no chat'), d.opcoes.map((o) => chaveLigaDesliga(o.nome, o.ligado, (v) => api('/api/opcoes', { chave: o.chave, ligado: v }))), el('p', { class: 'suave' }, 'Desligado = o detalhe fica aqui no painel e o chat fica limpo.'));
  grade.append(av, op);
  return grade;
}
async function carregar() {
  try { const d = await api('/api/dados'); raiz.replaceChildren(el('main', {}, el('header', {}, el('h1', {}, 'Painel da ponte'), el('button', { class: 'sec', onclick: async () => { await api('/api/sair', {}); iniciar(); } }, 'Sair')), desenhar(d))); }
  catch (e) { if (e.status === 401) iniciar(); else raiz.replaceChildren(el('main', {}, el('p', { class: 'erro' }, e.message))); }
}
async function iniciar() {
  const s = await api('/api/sessao').catch(() => ({ logado: false }));
  if (!s.logado) return telaLogin(s.semSenha);
  csrf = s.csrf; carregar();
}
iniciar();
// não atualiza enquanto você escreve: apagaria o texto
const escrevendo = () => [...document.querySelectorAll('textarea')].some((t) => t.value.trim() || t === document.activeElement);
setInterval(() => { if (csrf && document.visibilityState === 'visible' && !escrevendo()) carregar(); }, 60000);
