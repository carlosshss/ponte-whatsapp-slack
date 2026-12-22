'use strict';
// ---------- Aspirador: planta da casa com as barreiras do robô (parede virtual e zona proibida) ----------
// O desenho é um rascunho desta tela até "Enviar ao robô", que substitui TODAS as barreiras do robô e só diz "confirmou" se ele relatar
// as mesmas. Quem fala com o robô é a ponte (robo-barreiras.js); aqui só circulam frações da planta (0 a 1).
const plantaVazia = () => ({ editando: false, ferramenta: 'parede', itens: [], inicial: '', versao: '', historico: [], sel: -1, zoom: 1, cx: 0.5, cy: 0.5, encaixar: false, confirmar: '' });
let planta = plantaVazia();
let plantaNos = null, plantaGesto = null, plantaPendente = false;
const plantaDedos = new Map();
const PLANTA_FERRAMENTAS = [['parede', 'Parede', 'Arraste de uma ponta à outra da parede.'], ['zona', 'Zona', 'Zona proibida: arraste de um canto ao outro da área.'],
  ['mover', 'Selecionar', 'Toque numa barreira para mover ou esticar pelas pontas. Fora dela, arraste para andar pela planta.'], ['apagar', 'Apagar', 'Toque na barreira que quer tirar.']];
const PLANTA_ZOOM = 8, PLANTA_ALCANCE = 24; // vezes; distância do dedo até a barreira, em pixels da tela
const plantaLimitar = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));
const plantaArredondar = (n) => Math.round(plantaLimitar(n) * 1e5) / 1e5;
const plantaDados = () => aspiradorPainel.dados?.barreiras || null;
const plantaItens = (b) => [...(b?.paredes || []).map((pontos) => ({ tipo: 'parede', pontos })), ...(b?.zonas || []).map((pontos) => ({ tipo: 'zona', pontos }))];
const plantaContar = (itens) => [itens.filter((i) => i.tipo === 'parede').length, itens.filter((i) => i.tipo === 'zona').length];
const plantaResumo = (itens) => { const [p, z] = plantaContar(itens); return p + (p === 1 ? ' parede' : ' paredes') + ', ' + z + (z === 1 ? ' zona' : ' zonas'); };
const plantaCentro = (pontos) => [0, 1].map((k) => pontos.reduce((s, p) => s + p[k], 0) / pontos.length);
const plantaMudada = () => JSON.stringify(planta.itens) !== planta.inicial;
/** Redesenha a tela inteira. No meio de um gesto espera o dedo sair, para não perder o traço. */
function plantaRedesenhar() {
  if (plantaGesto || plantaDedos.size) { plantaPendente = true; plantaPintar(); return; }
  versaoFormAspirador++; desenharAspirador();
}
function plantaNome(itens, i) {
  const { tipo, pontos } = itens[i], n = itens.slice(0, i + 1).filter((x) => x.tipo === tipo).length;
  const [x, y] = plantaCentro(pontos);
  const comodo = (aspiradorPainel.dados?.mapa?.comodos || []).filter((c) => c.limites && x >= c.limites[0] && x <= c.limites[2] && y >= c.limites[1] && y <= c.limites[3])
    .sort((a, b) => (a.limites[2] - a.limites[0]) * (a.limites[3] - a.limites[1]) - (b.limites[2] - b.limites[0]) * (b.limites[3] - b.limites[1]))[0];
  return { tipo: tipo === 'parede' ? 'Parede' : 'Zona', n, onde: comodo ? comodo.nome : 'fora dos cômodos' };
}

// ---------- rascunho ----------
function plantaEditar() {
  const b = plantaDados();
  if (!b?.editavel) return;
  const itens = plantaItens(b);
  planta = { ...plantaVazia(), editando: true, itens, inicial: JSON.stringify(itens), versao: b.versao, encaixar: true };
  confirmaAspirador = null;
  plantaRedesenhar();
}
function plantaMudar(fazer) {
  const antes = JSON.stringify(planta.itens);
  fazer();
  if (JSON.stringify(planta.itens) === antes) return false;
  planta.historico = [...planta.historico, antes].slice(-50);
  planta.confirmar = '';
  return true;
}
function plantaDesfazer() {
  if (!planta.historico.length) return;
  planta.itens = JSON.parse(planta.historico.pop());
  planta.sel = -1; planta.confirmar = '';
  plantaRedesenhar();
}
function plantaRemover(i) {
  if (!planta.editando) plantaEditar();
  if (!planta.editando) return;
  plantaMudar(() => planta.itens.splice(i, 1));
  planta.sel = -1;
  plantaRedesenhar();
}
/** Cabe no robô e tem tamanho? Devolve o motivo da recusa, ou ''. */
function plantaRecusa(item, itens) {
  const b = plantaDados(), lim = b.limites, [p, z] = plantaContar(itens);
  if (item.tipo === 'parede' && p > lim.paredes) return 'O robô aceita no máximo ' + lim.paredes + ' paredes.';
  if (item.tipo === 'zona' && z > lim.zonas) return 'O robô aceita no máximo ' + lim.zonas + ' zonas proibidas.';
  const lado = (a, c) => Math.hypot((a[0] - c[0]) * b.largura, (a[1] - c[1]) * b.altura), pts = item.pontos;
  const lados = item.tipo === 'parede' ? [lado(pts[0], pts[1])] : pts.map((q, i) => lado(q, pts[(i + 1) % 4]));
  return lados.some((d) => d < lim.minimoPx) ? (item.tipo === 'parede' ? 'Arraste para desenhar a parede: ela ficou curta demais.' : 'Arraste para desenhar a zona: ela ficou pequena demais.') : '';
}
function plantaIncluir(item) {
  const recusa = plantaRecusa(item, [...planta.itens, item]);
  if (recusa) { avisar(recusa, true); return false; }
  plantaMudar(() => planta.itens.push(item));
  planta.sel = planta.itens.length - 1;
  return true;
}
const plantaRetangulo = ([x0, y0], [x1, y1]) => { const a = Math.min(x0, x1), b = Math.min(y0, y1), c = Math.max(x0, x1), d = Math.max(y0, y1); return [[a, b], [c, b], [c, d], [a, d]]; };
/** Traço quase reto na horizontal ou na vertical fica reto. */
function plantaEndireitar(a, p) {
  const { largura, altura } = plantaDados(), dx = Math.abs(p[0] - a[0]) * largura, dy = Math.abs(p[1] - a[1]) * altura;
  return dy < dx * 0.07 ? [p[0], a[1]] : dx < dy * 0.07 ? [a[0], p[1]] : p;
}
function plantaDeslocar(pontos, dx, dy) {
  const xs = pontos.map((p) => p[0]), ys = pontos.map((p) => p[1]);
  const x = plantaLimitar(dx, -Math.min(...xs), 1 - Math.max(...xs)), y = plantaLimitar(dy, -Math.min(...ys), 1 - Math.max(...ys));
  return pontos.map((p) => [plantaArredondar(p[0] + x), plantaArredondar(p[1] + y)]);
}
/** Puxa uma ponta. Na zona retangular o canto oposto fica parado; numa zona torta só o canto puxado anda. */
function plantaPuxar(item, ponta, p) {
  if (item.tipo === 'parede') return item.pontos.map((q, i) => (i === ponta ? plantaEndireitar(item.pontos[1 - ponta], p) : q));
  const [a, b, c, d] = item.pontos, reto = a[1] === b[1] && c[1] === d[1] && a[0] === d[0] && b[0] === c[0];
  return reto ? plantaRetangulo(item.pontos[(ponta + 2) % 4], p) : item.pontos.map((q, i) => (i === ponta ? p : q));
}

// ---------- desenho: camada das barreiras por cima da planta ----------
function plantaPintar() {
  if (!plantaNos) return;
  const { camada, rotulos } = plantaNos, b = plantaDados();
  if (!b?.editavel) return;
  const { largura: L, altura: A } = b;
  const itens = planta.editando ? planta.itens : plantaItens(b), partes = [], etiquetas = [];
  const pc = (n) => (n * 100).toFixed(3) + '%', em = ([x, y]) => 'left:' + pc(x) + ';top:' + pc(y);
  const forma = (tipo, pontos, classe) => {
    const pts = pontos.map(([x, y]) => (x * L).toFixed(2) + ',' + (y * A).toFixed(2)).join(' ');
    if (tipo === 'zona') return [svg('polygon', { points: pts, class: 'planta-zona ' + classe })];
    return [svg('polyline', { points: pts, class: 'planta-halo ' + classe }), svg('polyline', { points: pts, class: 'planta-parede ' + classe })];
  };
  if (planta.editando && planta.versao !== b.versao) for (const i of plantaItens(b)) partes.push(...forma(i.tipo, i.pontos, 'no-robo'));
  itens.forEach((i, k) => {
    const sel = planta.editando && k === planta.sel, nome = plantaNome(itens, k);
    partes.push(...forma(i.tipo, i.pontos, sel ? 'selecionada' : ''));
    etiquetas.push(el('span', { class: 'planta-rotulo ' + i.tipo + (sel ? ' selecionada' : ''), style: em(i.tipo === 'parede' ? plantaCentro(i.pontos) : i.pontos[0]) }, el('b', {}, nome.tipo + ' '), String(nome.n)));
    if (sel) for (const p of i.pontos) etiquetas.push(el('span', { class: 'planta-ponta', style: em(p) }));
  });
  const g = plantaGesto;
  if (g?.previa) partes.push(...forma(g.previa.tipo, g.previa.pontos, 'previa'));
  camada.replaceChildren(...partes);
  rotulos.replaceChildren(...etiquetas);
}
/** Tamanho e posição da planta dentro da janela (zoom e centro guardados em `planta`). */
function plantaPosicionar() {
  if (!plantaNos || !plantaNos.janela.isConnected) return;
  const { janela, folha } = plantaNos, { largura, altura } = plantaDados(), J = janela.clientWidth, H = janela.clientHeight;
  if (!J || !H) return;
  if (planta.encaixar) { planta.encaixar = false; planta.zoom = plantaLimitar(H / (J * altura / largura), 1, 4); }
  const w = J * planta.zoom, h = w * altura / largura;
  const eixo = (centro, tam, cabe) => { const meia = cabe / tam / 2; return tam <= cabe ? 0.5 : plantaLimitar(centro, meia, 1 - meia); };
  planta.cx = eixo(planta.cx, w, J); planta.cy = eixo(planta.cy, h, H);
  folha.style.width = w + 'px'; folha.style.left = J / 2 - planta.cx * w + 'px'; folha.style.top = H / 2 - planta.cy * h + 'px';
  janela.classList.toggle('ampliada', planta.zoom > 1.01);
}
function plantaAmpliar(vezes) {
  planta.zoom = vezes ? plantaLimitar(planta.zoom * vezes, 1, PLANTA_ZOOM) : 1;
  plantaPosicionar();
}

// ---------- toque e mouse ----------
const plantaFracao = (ev) => { const r = plantaNos.folha.getBoundingClientRect(); return [plantaArredondar((ev.clientX - r.left) / r.width), plantaArredondar((ev.clientY - r.top) / r.height)]; };
function plantaDistancia(p, a, b) { // do ponto ao segmento, em pixels
  const dx = b[0] - a[0], dy = b[1] - a[1], t = plantaLimitar(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
/** O que está sob o dedo: {i} da barreira mais perto e, na selecionada, {ponta}. */
function plantaSob(ev) {
  const r = plantaNos.folha.getBoundingClientRect(), dedo = [ev.clientX - r.left, ev.clientY - r.top], tela = (p) => [p[0] * r.width, p[1] * r.height];
  const s = planta.itens[planta.sel];
  if (s) {
    const d = s.pontos.map((p) => Math.hypot(...tela(p).map((n, k) => n - dedo[k]))), menor = Math.min(...d);
    if (menor <= PLANTA_ALCANCE) return { i: planta.sel, ponta: d.indexOf(menor) };
  }
  let melhor = { i: -1, d: PLANTA_ALCANCE };
  planta.itens.forEach(({ tipo, pontos }, i) => {
    const q = pontos.map(tela);
    let d = Math.min(...q.map((p, k) => plantaDistancia(dedo, p, q[(k + 1) % q.length])));
    if (tipo === 'zona' && q.filter((p, k) => { const n = q[(k + 1) % 4]; return (p[1] > dedo[1]) !== (n[1] > dedo[1]) && dedo[0] < (n[0] - p[0]) * (dedo[1] - p[1]) / (n[1] - p[1]) + p[0]; }).length % 2) d = Math.min(d, 6);
    if (d < melhor.d) melhor = { i, d };
  });
  return melhor;
}
function plantaDesce(ev) {
  if (ev.button > 0 || (!planta.editando && planta.zoom <= 1.01)) return;
  plantaDedos.set(ev.pointerId, [ev.clientX, ev.clientY]);
  try { plantaNos.janela.setPointerCapture(ev.pointerId); } catch { /* sem captura o gesto ainda funciona dentro da planta */ }
  if (plantaDedos.size > 1) { plantaPinca(true); return; }
  const p = plantaFracao(ev), livre = planta.editando && !plantaDados().andamento && !emAcao, f = livre ? planta.ferramenta : '';
  plantaGesto = { modo: 'andar', x: ev.clientX, y: ev.clientY, cx: planta.cx, cy: planta.cy, inicio: p };
  if (f === 'parede' || f === 'zona') plantaGesto = { modo: 'desenhar', tipo: f, inicio: p };
  if (f === 'apagar') plantaGesto = { modo: 'apagar', alvo: plantaSob(ev).i };
  if (f === 'mover') {
    const s = plantaSob(ev);
    planta.sel = s.i;
    if (s.i >= 0) plantaGesto = { modo: 'mover', i: s.i, ponta: s.ponta, inicio: p, antes: planta.itens[s.i] };
  }
  plantaPintar();
}
/** Dois dedos: abandona o traço e passa a andar e ampliar. */
function plantaPinca(comeco) {
  const [a, b] = [...plantaDedos.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (comeco) {
    if (plantaGesto?.modo === 'mover') planta.itens[plantaGesto.i] = plantaGesto.antes;
    plantaGesto = { modo: 'pinca', d, m, zoom: planta.zoom, cx: planta.cx, cy: planta.cy };
    plantaPintar(); return;
  }
  const g = plantaGesto, { largura, altura } = plantaDados();
  planta.zoom = plantaLimitar(g.zoom * d / g.d, 1, PLANTA_ZOOM);
  const w = plantaNos.janela.clientWidth * planta.zoom;
  planta.cx = g.cx - (m[0] - g.m[0]) / w; planta.cy = g.cy - (m[1] - g.m[1]) / (w * altura / largura);
  plantaPosicionar();
}
function plantaAnda(ev) {
  if (!plantaDedos.has(ev.pointerId)) return;
  plantaDedos.set(ev.pointerId, [ev.clientX, ev.clientY]);
  const g = plantaGesto;
  if (!g) return;
  if (g.modo === 'pinca') { if (plantaDedos.size > 1) plantaPinca(false); return; }
  const p = plantaFracao(ev);
  if (g.modo === 'andar') {
    const r = plantaNos.folha.getBoundingClientRect();
    planta.cx = g.cx - (ev.clientX - g.x) / r.width; planta.cy = g.cy - (ev.clientY - g.y) / r.height;
    plantaPosicionar(); return;
  }
  if (g.modo === 'desenhar') g.previa = { tipo: g.tipo, pontos: g.tipo === 'parede' ? [g.inicio, plantaEndireitar(g.inicio, p)] : plantaRetangulo(g.inicio, p) };
  if (g.modo === 'mover') planta.itens[g.i] = { ...g.antes, pontos: g.ponta != null ? plantaPuxar(g.antes, g.ponta, p) : plantaDeslocar(g.antes.pontos, p[0] - g.inicio[0], p[1] - g.inicio[1]) };
  plantaPintar();
}
function plantaSolta(ev) {
  if (!plantaDedos.delete(ev.pointerId)) return;
  const g = plantaGesto;
  if (plantaDedos.size) { if (g?.modo !== 'pinca') plantaGesto = null; return; }
  plantaGesto = null;
  const valeu = ev.type === 'pointerup' && !plantaDados()?.andamento;
  if (g?.modo === 'desenhar' && valeu) {
    if (g.previa) plantaIncluir(g.previa); else avisar(g.tipo === 'parede' ? 'Arraste para desenhar a parede.' : 'Arraste para desenhar a zona.', true);
  } else if (g?.modo === 'mover') {
    const novo = planta.itens[g.i];
    planta.itens[g.i] = g.antes;
    if (valeu && novo !== g.antes) { const recusa = plantaRecusa(novo, planta.itens); if (recusa) avisar('Ficou pequena demais; voltei ao tamanho anterior.', true); else plantaMudar(() => { planta.itens[g.i] = novo; }); }
  } else if (g?.modo === 'apagar' && valeu && g.alvo >= 0) plantaMudar(() => planta.itens.splice(g.alvo, 1)), planta.sel = -1;
  if (plantaPendente || !g || !['andar', 'pinca'].includes(g.modo)) { plantaPendente = false; plantaRedesenhar(); }
}
/** Teclado: Enter cria no meio da planta, setas movem (Shift: 10 vezes), Alt+setas esticam, Delete apaga, Ctrl+Z desfaz. */
function plantaTecla(ev) {
  if (!planta.editando || plantaDados().andamento || emAcao) return;
  const b = plantaDados(), passo = ev.shiftKey ? 10 : 1, seta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key], s = planta.itens[planta.sel];
  if (ev.key === 'Enter' && ['parede', 'zona'].includes(planta.ferramenta)) {
    const { cx, cy } = planta, dx = 20 / b.largura, dy = 12 / b.altura, a = [cx - dx, cy - (planta.ferramenta === 'zona' ? dy : 0)].map(plantaArredondar), c = [cx + dx, cy + (planta.ferramenta === 'zona' ? dy : 0)].map(plantaArredondar);
    plantaIncluir({ tipo: planta.ferramenta, pontos: planta.ferramenta === 'zona' ? plantaRetangulo(a, c) : [a, c] });
  } else if (seta && s) {
    const d = [seta[0] * passo / b.largura, seta[1] * passo / b.altura], fim = s.tipo === 'parede' ? 1 : 2;
    const p = s.pontos[fim].map((n, k) => plantaArredondar(n + d[k]));
    const novo = { ...s, pontos: ev.altKey ? (s.tipo === 'parede' ? [s.pontos[0], p] : plantaPuxar(s, fim, p)) : plantaDeslocar(s.pontos, d[0], d[1]) };
    if (!plantaRecusa(novo, planta.itens)) plantaMudar(() => { planta.itens[planta.sel] = novo; });
  } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && s) { plantaMudar(() => planta.itens.splice(planta.sel, 1)); planta.sel = -1; }
  else if (ev.key === 'Escape' && s) planta.sel = -1;
  else if (ev.key === 'z' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); plantaDesfazer(); return; }
  else return;
  ev.preventDefault();
  plantaRedesenhar();
}

// ---------- envio ----------
function plantaEnviar(substituir = false) {
  const b = plantaDados();
  if (emAcao || b.andamento) return;
  planta.confirmar = ''; planta.enviado = true;
  enviarAspirador({ acao: 'barreirasEnviar', confirmado: true, versao: planta.versao, paredes: planta.itens.filter((i) => i.tipo === 'parede').map((i) => i.pontos),
    zonas: planta.itens.filter((i) => i.tipo === 'zona').map((i) => i.pontos), ...(substituir ? { substituir: true } : {}) }, 'Falando com o robô sobre as barreiras…');
}
const plantaLer = () => { if (!emAcao && !plantaDados().andamento) enviarAspirador({ acao: 'barreirasLer' }, 'Falando com o robô sobre as barreiras…'); };
/** O robô confirmou (ou já estava igual ao desenho): o rascunho acabou. */
function plantaConferir(b) {
  if (planta.enviado && !b.andamento && b.ultimo) {
    planta.enviado = false;
    if (b.ultimo.tipo === 'enviar' && ['confirmado', 'iguais'].includes(b.ultimo.situacao)) planta = plantaVazia();
  }
}
/** Por que não dá para falar com o robô sobre barreiras agora, ou ''. */
function plantaImpedida(x) {
  if (planoAtivo(x.plano)) return 'Há uma limpeza em andamento. Dá para desenhar; ler e enviar só depois que ela terminar.';
  return ['limpando', 'pausada', 'voltando', 'falha'].includes(faseAspirador(x)) ? 'Dá para desenhar agora; ler e enviar só com o robô parado na base.' : '';
}

// ---------- tela ----------
function cartaoMapaAspirador(x) {
  const m = x.mapa;
  if (!m || !m.imagem) return null;
  const b = x.barreiras?.editavel ? x.barreiras : null, f = formAspirador, p = x.plano;
  if (b) plantaConferir(b); else if (planta.editando) planta = plantaVazia();
  const editando = !!b && planta.editando;
  const marcados = new Set(f && !editando ? f.ordem.filter((n) => f.sel.get(n)?.marcado) : []);
  const agora = p && p.situacao === 'rodando' && p.atual != null ? p.itens[p.atual]?.comodo : null;
  const areas = m.comodos.filter((c) => c.limites).map((c) => {
    const [x0, y0, x1, y1] = c.limites, pc = (n) => (n * 100).toFixed(2) + '%';
    return el('span', { class: 'aspirador-area' + (c.nome === agora ? ' agora' : !planoAtivo(p) && marcados.has(c.nome) ? ' marcado' : ''),
      style: 'left:' + pc(x0) + ';top:' + pc(y0) + ';width:' + pc(x1 - x0) + ';height:' + pc(y1 - y0), title: c.nome }, el('span', {}, c.nome));
  });
  const legenda = 'O contorno de cada cômodo é aproximado' + (agora ? '; em laranja, o cômodo que está sendo limpo.' : marcados.size ? '; em verde, os marcados para limpar.' : '.');
  const imagem = el('img', { src: m.imagem, alt: 'Planta da casa salva pelo programa do notebook', draggable: 'false' });
  const titulo = el('h2', { id: 'asp-planta-t' }, editando ? 'Editar barreiras' : 'Planta da casa');
  if (!b) {
    plantaNos = null;
    return el('section', { class: 'cartao asp-cartao aspirador-mapa asp-mapa', 'aria-labelledby': 'asp-planta-t' }, titulo,
      el('div', { class: 'aspirador-planta' }, imagem, areas), el('p', { class: 'suave' }, legenda), x.barreiras?.texto ? el('p', { class: 'asp-nota' }, x.barreiras.texto) : null);
  }
  const dica = PLANTA_FERRAMENTAS.find(([k]) => k === planta.ferramenta)[2];
  const camada = svg('svg', { viewBox: '0 0 ' + b.largura + ' ' + b.altura, preserveAspectRatio: 'none', class: 'planta-camada', 'aria-hidden': 'true' });
  const rotulos = el('div', { class: 'planta-rotulos', 'aria-hidden': 'true' });
  const folha = el('div', { class: 'planta-folha', style: 'aspect-ratio:' + b.largura + '/' + b.altura }, imagem, areas, camada, rotulos);
  const janela = el('div', { class: 'aspirador-planta planta-janela' + (editando ? ' editando ferramenta-' + planta.ferramenta : ''), style: 'aspect-ratio:' + b.largura + '/' + b.altura,
    ...(editando ? { tabindex: '0', role: 'application', 'aria-label': 'Planta para desenhar barreiras. Enter cria no meio; setas movem; Alt e setas esticam; Delete apaga.', 'aria-describedby': 'asp-planta-dica', 'data-foco': 'asp-planta-tela' } : {}),
    onpointerdown: plantaDesce, onpointermove: plantaAnda, onpointerup: plantaSolta, onpointercancel: plantaSolta, onkeydown: plantaTecla }, folha);
  plantaNos = { janela, folha, camada, rotulos };
  plantaPintar();
  requestAnimationFrame(plantaPosicionar); // o tamanho só existe depois de entrar na tela
  const zoom = (rotulo, nome, vezes) => el('button', { type: 'button', class: 'leve', 'aria-label': nome, title: nome, 'data-foco': 'asp-zoom-' + rotulo, onclick: () => plantaAmpliar(vezes) }, rotulo);
  return el('section', { class: 'cartao asp-cartao aspirador-mapa asp-mapa', 'aria-labelledby': 'asp-planta-t' },
    el('div', { class: 'linha planta-cabeca' }, titulo, el('div', { class: 'planta-zoom', role: 'group', 'aria-label': 'Tamanho da planta' }, zoom('−', 'Diminuir a planta', 1 / 1.5), zoom('+', 'Ampliar a planta', 1.5), zoom('Inteira', 'Ver a planta inteira', 0))),
    editando ? plantaBarraFerramentas(b) : null,
    janela,
    editando ? el('p', { class: 'planta-dica', id: 'asp-planta-dica' }, dica + (window.innerWidth < 700 ? ' Com dois dedos, ande e amplie.' : '')) : el('p', { class: 'suave planta-legenda' }, legenda),
    plantaListaBarreiras(b, editando ? planta.itens : plantaItens(b), editando),
    plantaRecado(b, editando),
    plantaRodape(x, b, editando));
}
function plantaBarraFerramentas(b) {
  const parado = !!b.andamento;
  return el('div', { class: 'planta-ferramentas' },
    el('div', { class: 'planta-modos', role: 'group', 'aria-label': 'Ferramenta' }, PLANTA_FERRAMENTAS.map(([k, r]) => el('button', { type: 'button', 'aria-label': k === 'zona' ? 'Zona proibida' : null, 'aria-pressed': String(planta.ferramenta === k), disabled: parado, 'data-foco': 'asp-ferramenta-' + k,
      onclick: () => { planta.ferramenta = k; if (k === 'parede' || k === 'zona') planta.sel = -1; plantaRedesenhar(); } }, r))),
    el('button', { type: 'button', class: 'planta-desfazer', 'aria-label': 'Desfazer', title: 'Desfazer', disabled: parado || !planta.historico.length, 'data-foco': 'asp-desfazer', onclick: plantaDesfazer }, el('span', { 'aria-hidden': 'true' }, '↶'), el('span', { class: 'planta-so-largo' }, ' Desfazer')));
}
/** As mesmas barreiras em texto: para conferir, selecionar e remover sem depender do desenho. */
function plantaListaBarreiras(b, itens, editando) {
  if (!itens.length) return el('p', { class: 'suave planta-sem' }, editando ? 'Nenhuma barreira no desenho.' : 'Nenhuma barreira: o robô passa pela casa toda.');
  return el('ul', { class: 'planta-lista', 'aria-label': 'Barreiras' }, itens.map((i, k) => {
    const n = plantaNome(itens, k), nome = (i.tipo === 'parede' ? 'Parede ' : 'Zona proibida ') + n.n, texto = [el('span', { class: 'planta-amostra ' + i.tipo, 'aria-hidden': 'true' }), el('span', {}, el('span', { class: 'nome' }, nome), ' ', el('span', { class: 'suave' }, n.onde))];
    return el('li', { class: editando && k === planta.sel ? 'selecionada' : null },
      editando ? el('button', { type: 'button', class: 'leve planta-item', 'aria-pressed': String(k === planta.sel), 'data-foco': 'asp-barreira-' + i.tipo + n.n,
        onclick: () => { planta.sel = k === planta.sel ? -1 : k; if (planta.sel >= 0) { planta.ferramenta = 'mover'; [planta.cx, planta.cy] = plantaCentro(i.pontos); } plantaRedesenhar(); } }, texto) : el('div', { class: 'planta-item' }, texto),
      el('button', { type: 'button', class: 'leve', disabled: !!b.andamento, 'aria-label': 'Remover ' + nome.toLowerCase() + ', ' + n.onde, 'data-foco': 'asp-remover-' + i.tipo + n.n, onclick: () => plantaRemover(k) }, 'Remover'));
  }));
}
/** Andamento, resultado e as escolhas que o dono precisa fazer. */
function plantaRecado(b, editando) {
  if (b.andamento) return el('p', { class: 'planta-recado', role: 'status' }, el('b', {}, b.andamento.tipo === 'ler' ? 'Lendo do robô' : 'Enviando ao robô'), ' ', b.andamento.texto);
  const u = b.ultimo, avisos = [];
  if (u) avisos.push(el('p', { class: 'planta-recado ' + (u.ok ? 'bom' : 'atencao'), role: 'status' }, u.texto));
  if (editando && planta.versao !== b.versao) avisos.push(el('div', { class: 'planta-escolha' }, el('p', {}, el('b', {}, 'O robô tem barreiras diferentes das que você começou a editar.'), ' Elas aparecem em cinza na planta: ' + plantaResumo(plantaItens(b)) + '.'),
    el('div', { class: 'botoes' }, el('button', { type: 'button', 'data-foco': 'asp-trazer', onclick: () => { const ferramenta = planta.ferramenta; plantaEditar(); planta.ferramenta = ferramenta; plantaRedesenhar(); } }, 'Trazer as do robô'),
      el('button', { type: 'button', 'data-foco': 'asp-manter', onclick: () => { planta.versao = b.versao; planta.confirmar = 'enviar'; plantaRedesenhar(); } }, 'Manter o meu desenho'))));
  if (editando && u?.tipo === 'enviar' && u.situacao === 'sem-leitura') avisos.push(el('div', { class: 'botoes' }, el('button', { type: 'button', 'data-acao': true, 'data-foco': 'asp-ler-de-novo', onclick: plantaLer }, 'Tentar ler de novo'),
    el('button', { type: 'button', class: 'leve', 'data-acao': true, 'data-foco': 'asp-substituir', onclick: () => { planta.confirmar = 'substituir'; plantaRedesenhar(); } }, 'Substituir mesmo assim')));
  if (b.outras) avisos.push(el('p', { class: 'planta-recado atencao' }, 'O robô também tem ' + b.outras + (b.outras === 1 ? ' barreira' : ' barreiras') + ' de outro tipo, que esta tela não mostra. Veja no app do robô.'));
  if (b.cortadas) avisos.push(el('p', { class: 'asp-nota' }, 'Uma barreira do robô passa da borda da planta; aqui ela aparece até a borda.'));
  return avisos.length ? el('div', { class: 'planta-avisos' }, avisos) : null;
}
function plantaRodape(x, b, editando) {
  const impedida = plantaImpedida(x), parado = emAcao || !!b.andamento || !!impedida;
  const quando = (em) => diaCurto(em) + ' às ' + horaCurta(em);
  const origem = b.confirmadoEm ? 'Confirmadas pelo robô ' + quando(b.confirmadoEm) + '.' : b.lidoEm ? 'Lidas do robô ' + quando(b.lidoEm) + '.'
    : 'Vieram do programa do notebook; ainda não conferi com o robô. "Ler do robô" só consulta, não altera nada.';
  const enviar = (rotulo, extra) => el('button', { type: 'button', 'data-acao': true, 'aria-disabled': String(emAcao), ...extra }, rotulo);
  if (!editando) return el('div', { class: 'planta-rodape' }, el('p', { class: 'suave' }, origem, impedida ? ' ' + impedida : ''),
    el('div', { class: 'botoes' }, enviar('Ler do robô', { disabled: parado, 'data-foco': 'asp-ler-barreiras', onclick: plantaLer }),
      el('button', { type: 'button', class: 'on', disabled: !!b.andamento, 'data-foco': 'asp-editar', onclick: plantaEditar }, 'Editar barreiras')));
  if (b.andamento) return null;
  const nada = !planta.itens.length, resumo = plantaResumo(planta.itens), mudou = plantaMudada();
  if (planta.confirmar && !parado) return confirmacaoAcao({ id: 'asp-barreiras-confirma', perigo: nada || planta.confirmar === 'substituir', foco: 'asp-barreiras-confirmar', rotulo: nada ? 'Remover todas' : 'Enviar ao robô',
    titulo: nada ? 'Remover todas as barreiras do robô?' : 'Enviar ' + resumo.replace(', ', ' e ') + ' ao robô?',
    texto: (planta.confirmar === 'substituir' ? 'Não consegui ler o que o robô tem hoje: o que estiver lá se perde. ' : 'As barreiras que estão no robô hoje são substituídas por estas. ') + 'Pode levar uns 3 minutos; deixe o robô na base.',
    aoConfirmar: () => plantaEnviar(planta.confirmar === 'substituir'), aoCancelar: () => { planta.confirmar = ''; plantaRedesenhar(); } });
  return el('div', { class: 'planta-rodape' }, el('p', { class: 'suave' }, impedida || (mudou ? 'Rascunho: o robô só muda quando você enviar.' : 'Nada mudou ainda.')),
    el('div', { class: 'botoes' }, el('button', { type: 'button', 'data-foco': 'asp-cancelar-edicao', onclick: () => { planta = plantaVazia(); plantaRedesenhar(); } }, mudou ? 'Descartar' : 'Fechar'),
      enviar([el('span', {}, nada ? 'Remover todas' : 'Enviar ' + resumo), el('small', {}, 'substitui as do robô')], { class: 'on planta-enviar', disabled: parado || !mudou, 'data-foco': 'asp-enviar-barreiras', onclick: () => { planta.confirmar = 'enviar'; plantaRedesenhar(); } })));
}
addEventListener('resize', () => plantaPosicionar());
