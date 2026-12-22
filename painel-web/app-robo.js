'use strict';
// ---------- Robô ----------
const NOMES_CHAT = {
  ocr: ['Texto de fotos e PDFs', 'Manda no número de avisos o texto lido de fotos e PDFs.'],
  status: ['Mensagens de andamento', 'Avisa no chat enquanto o robô analisa um pedido.'],
  detalhes: ['Respostas detalhadas', 'Inclui listas completas em pesquisas e notas.'],
};
const NOMES_PROCESSOS = {
  ponte: ['Ponte', 'Mensagens entre WhatsApp e Slack'],
  zap: ['Estação do WhatsApp', 'Conexão com a conta do WhatsApp'],
  ia: ['Estação de IA', 'Respostas dos modelos'],
  vigia: ['Monitoramento', 'Detecção de quedas e recuperação'],
};
function preferencia(a, rota, [titulo, descricao] = [maiuscula(a.nome)]) {
  return el('div', { class: 'item preferencia' }, el('div', {},
    el('h3', { class: 'nome' }, titulo), descricao ? el('p', { class: 'suave' }, descricao) : null),
  botao(a.ligado ? 'Ativado' : 'Desativado', { chave: a.chave, ligado: !a.ligado },
    { rota, classe: 'interruptor', rotuloLongo: titulo, extra: { role: 'switch', 'aria-checked': String(a.ligado) } }));
}
function preferenciasRobo(d) {
  const grupo = (titulo, opcoes, texto, rota, nomes, rodape) => opcoes.length ? el('div', { class: 'robo-preferencias-grupo' },
    el('div', { class: 'linha' }, el('h3', {}, titulo), el('span', { class: 'suave' }, opcoes.filter((a) => a.ligado).length + ' de ' + opcoes.length + ' ativados')),
    el('p', { class: 'suave' }, texto), lista(opcoes.map((a) => preferencia(a, rota, nomes?.[a.chave]))), rodape) : null;
  return secao('preferencias', 'Avisos', el('div', { class: 'robo-preferencias-grade' },
    grupo('Mensagens no chat', d.opcoes, 'Escolha quais detalhes aparecem nas respostas e nos avisos de andamento.', '/api/opcoes', NOMES_CHAT),
    grupo('Avisos que você recebe', d.avisos, 'Os lembretes que você pede sempre chegam.', '/api/avisos', null,
      dobra('avisos-em-lote', 'Alterar todos os tipos de aviso', el('div', { class: 'botoes' },
        botao('Ligar todos', { chave: 'todos', ligado: true }, { rota: '/api/avisos' }),
        botao('Desligar todos', { chave: 'todos', ligado: false }, { rota: '/api/avisos', pergunta: 'Desligar todos os avisos?' }))))),
    !d.opcoes.length && !d.avisos.length ? vazio('Nenhuma preferência disponível.') : null);
}

async function carregarRegistro(nome) {
  const requisicao = { nome, carregando: true };
  registro = requisicao;
  desenhar();
  try {
    const r = await api('/api/agentes/log?nome=' + encodeURIComponent(nome) + '&linhas=120');
    if (registro !== requisicao) return;
    registro = { nome, texto: r.texto || 'Nenhuma linha registrada.' };
    desenhar();
    const pre = document.querySelector('#registro-agente pre');
    if (pre) { pre.scrollTop = pre.scrollHeight; pre.focus(); }
  } catch (e) {
    if (registro !== requisicao) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else {
      registro = { nome, erro: e.status ? e.message : 'Não consegui carregar o registro.' };
      desenhar();
    }
  }
}

// ---------- aparelho (S20) ao vivo: só este pedaço da tela é refeito, sem mexer no resto ----------
const aparelho = { dados: null, serie: null, serieEm: 0, erro: '', lendo: false };
const gigas = (b) => (b / 1073741824).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' GB';
const noDiagnostico = () => !!document.querySelector('[data-dobra="robo-diagnostico"][open]');

function medidor(rotulo, valor, detalhe) {
  const tem = numeroDisponivel(valor), nivel = !tem ? '' : valor >= 90 ? 'alto' : valor >= 75 ? 'medio' : '';
  return el('div', { class: 'medidor' }, el('span', { class: 'medidor-nome' }, rotulo),
    el('div', { class: 'medidor-trilho', role: 'meter', 'aria-label': rotulo, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': tem ? String(valor) : null },
      el('i', { class: nivel, style: 'width:' + (tem ? valor : 0) + '%' })),
    el('strong', {}, tem ? valor + '%' : '—'), el('span', { class: 'suave medidor-detalhe' }, detalhe || ''));
}
function svg(tag, attrs = {}, ...filhos) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...filhos); return e;
}
/** Uma medida por gráfico, sempre de 0 a 100%. Buraco na linha = ponte parada naquele horário. */
function graficoDia(titulo, serie, campo, fim) {
  const L = 600, A = 120, inicio = fim - 86400000, x = (em) => (em - inicio) / 86400000 * L, y = (v) => A - v / 100 * A;
  const pontos = serie.filter((p) => numeroDisponivel(p[campo]) && p.em >= inicio);
  if (!pontos.length) return null;
  const trechos = [];
  for (const p of pontos) { const u = trechos.at(-1); if (u && p.em - u.at(-1).em <= 11 * 60000) u.push(p); else trechos.push([p]); }
  const hora = (em) => new Date(em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const valores = pontos.map((p) => p[campo]), ultimo = pontos.at(-1);
  const resumo = 'Agora ' + ultimo[campo] + '% · menor ' + Math.min(...valores) + '% · maior ' + Math.max(...valores) + '%';
  const leitura = el('span', { class: 'suave' }, resumo), guia = el('i', { class: 'grafico-guia', hidden: true });
  const desenho = svg('svg', { viewBox: '0 0 ' + L + ' ' + A, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    ...[0, 50, 100].map((v) => svg('line', { x1: 0, x2: L, y1: y(v), y2: y(v), class: 'grade' })),
    ...trechos.flatMap((t) => {
      const c = t.map((p) => x(p.em).toFixed(1) + ',' + y(p[campo]).toFixed(1));
      if (c.length === 1) c.push((x(t[0].em) + 2).toFixed(1) + ',' + y(t[0][campo]).toFixed(1));
      return [svg('polygon', { class: 'area', points: c[0].split(',')[0] + ',' + A + ' ' + c.join(' ') + ' ' + c.at(-1).split(',')[0] + ',' + A }), svg('polyline', { class: 'traco', points: c.join(' ') })];
    }));
  const mostrar = (ev) => {
    const r = area.getBoundingClientRect(), em = inicio + (ev.clientX - r.left) / r.width * 86400000;
    const p = pontos.reduce((a, b) => (Math.abs(b.em - em) < Math.abs(a.em - em) ? b : a));
    guia.hidden = false; guia.style.left = x(p.em) / L * 100 + '%'; leitura.textContent = hora(p.em) + ' · ' + p[campo] + '%';
  };
  const area = el('div', { class: 'grafico-dia', role: 'img', 'aria-label': titulo + ' nas últimas 24 horas. ' + resumo, onpointermove: mostrar, onpointerdown: mostrar,
    onpointerleave: () => { guia.hidden = true; leitura.textContent = resumo; } }, desenho, guia);
  return el('figure', { class: 'grafico' }, el('figcaption', {}, el('strong', {}, titulo), leitura),
    el('div', { class: 'grafico-corpo' }, el('div', { class: 'eixo-v suave', 'aria-hidden': 'true' }, el('span', {}, '100%'), el('span', {}, '50%'), el('span', {}, '0%')), area),
    el('div', { class: 'eixo-h suave', 'aria-hidden': 'true' }, ...[0, 6, 12, 18, 24].map((h) => el('span', {}, h === 24 ? 'agora' : hora(inicio + h * 3600000)))));
}
function partesAparelho() {
  const a = aparelho.dados;
  if (!a) return [el('p', { class: aparelho.erro ? 'erro' : 'suave', role: 'status' }, aparelho.erro || 'Medindo o aparelho…')];
  const b = a.bateria, m = a.memoria, ghz = (k) => (k / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dias = Math.floor(a.ligadoHa / 86400), horas = Math.floor(a.ligadoHa % 86400 / 3600), min = Math.floor(a.ligadoHa % 3600 / 60);
  return [
    el('p', { class: aparelho.erro ? 'erro' : 'suave' }, aparelho.erro || 'Ao vivo · ligado há ' + (dias ? quantidade(dias, 'dia', 'dias') + ' e ' : '') + horas + ' h' + (dias ? '' : ' ' + min + ' min')),
    el('div', { class: 'aparelho-grade' },
      el('div', { class: 'cartao' }, el('h3', {}, 'Processador'),
        ...a.nucleos.map((n) => medidor('Núcleo ' + n.numero, n.uso, n.agora && n.maximo ? ghz(n.agora) + ' de ' + ghz(n.maximo) + ' GHz' : '')),
        el('div', { class: 'medidor-total' }, medidor('Média', a.cpu))),
      el('div', { class: 'aparelho-coluna' }, el('div', { class: 'cartao' }, el('h3', {}, 'Memória'),
        m ? medidor('Memória', Math.round(m.usada / m.total * 100), gigas(m.usada) + ' de ' + gigas(m.total)) : vazio('Indisponível'),
        m && m.extraTotal ? medidor('Memória extra', Math.round(m.extraUsada / m.extraTotal * 100), gigas(m.extraUsada) + ' de ' + gigas(m.extraTotal)) : null,
        a.programas.length ? [el('p', { class: 'suave programas-titulo' }, 'Programas que mais usam (aproximado)'),
          el('ul', { class: 'programas' }, a.programas.map((p) => el('li', {}, el('span', {}, p.nome), el('strong', {}, Math.round(p.bytes / 1048576).toLocaleString('pt-BR') + ' MB'))))] : null),
      el('div', { class: 'cartao' }, el('h3', {}, 'Bateria'),
        b ? [el('p', { class: 'g' }, b.nivel + '%'), el('p', { class: b.naTomada ? 'suave' : 'aviso' }, b.carregando ? 'Carregando' : b.naTomada ? 'Na tomada' : 'Fora da tomada'),
          b.temperatura !== null ? el('p', { class: 'suave' }, 'Temperatura: ' + b.temperatura.toLocaleString('pt-BR') + ' °C') : null,
          b.saude ? el('p', { class: 'suave' }, 'Saúde: ' + ({ GOOD: 'boa', OVERHEAT: 'superaquecida', DEAD: 'ruim', COLD: 'fria', OVER_VOLTAGE: 'tensão alta' }[b.saude] || 'desconhecida')) : null]
          : el('p', { class: 'suave' }, 'Não consegui ler a bateria agora (o Termux:API precisa estar instalado e respondendo no S20). Tento de novo a cada minuto.')))),
  ];
}
function graficosAparelho() {
  const s = aparelho.serie || [], fim = aparelho.serieEm || Date.now();
  const g = [graficoDia('Processador', s, 'cpu', fim), graficoDia('Memória', s, 'mem', fim), graficoDia('Bateria', s, 'bat', fim)].filter(Boolean);
  if (!g.length) return aparelho.dados ? [el('h3', {}, 'Últimas 24 horas'), vazio('O gráfico começa a aparecer em alguns minutos.')] : [];
  const porHora = new Map();
  for (const p of s) porHora.set(new Date(p.em).setMinutes(0, 0, 0), p);
  const pc = (v) => (numeroDisponivel(v) ? v + '%' : '—');
  return [el('h3', {}, 'Últimas 24 horas'), el('div', { class: 'cartao graficos' }, g),
    dobra('aparelho-horas', 'Ver os números', lista([...porHora.values()].reverse().map((p) => el('div', { class: 'item linha' }, el('strong', {}, quandoLeitura(p.em)),
      el('span', { class: 'suave' }, 'Processador ' + pc(p.cpu) + ' · Memória ' + pc(p.mem) + (numeroDisponivel(p.bat) ? ' · Bateria ' + pc(p.bat) : ''))))))];
}
function secaoAparelho() {
  setTimeout(lerAparelho, 0);
  return el('div', { class: 'aparelho' }, el('div', { id: 'aparelho-vivo' }, partesAparelho()), el('div', { id: 'aparelho-dia' }, graficosAparelho()));
}
async function lerAparelho() {
  if (aparelho.lendo || !csrf || document.visibilityState !== 'visible' || !noDiagnostico()) return;
  aparelho.lendo = true;
  const comSerie = Date.now() - aparelho.serieEm > 5 * 60000;
  try {
    const r = await api('/api/aparelho' + (comSerie ? '?serie=1' : ''));
    aparelho.dados = r; aparelho.erro = '';
    if (r.serie) { aparelho.serie = r.serie; aparelho.serieEm = Date.now(); }
  } catch (e) {
    if (e.status === 401) { aparelho.lendo = false; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    aparelho.erro = e.status === 404 ? 'As medidas do aparelho não estão disponíveis.' : 'Não consegui medir agora. Tento de novo em instantes.';
  }
  aparelho.lendo = false;
  document.getElementById('aparelho-vivo')?.replaceChildren(...partesAparelho());
  if (comSerie) {
    const dia = document.getElementById('aparelho-dia'), dobraHoras = dia?.querySelector('[data-dobra]');
    if (dobraHoras) { if (dobraHoras.open) abertos.add('aparelho-horas'); else abertos.delete('aparelho-horas'); }
    dia?.replaceChildren(...graficosAparelho());
  }
}
setInterval(lerAparelho, 3000);


function diagnosticoRobo(d) {
  const s = d.servidor || {}, ia = d.ias;
  const tec = (d.agentes || []).map((a) => {
    const [nome, detalhe] = NOMES_PROCESSOS[a.nome] || [a.descricao];
    const aberto = registro?.nome === a.nome;
    const ver = el('button', { type: 'button', 'data-foco': 'registro-' + a.nome, 'aria-expanded': String(aberto), onclick: () => {
      if (aberto) { registro = null; desenhar(); } else carregarRegistro(a.nome);
    } }, aberto ? 'Fechar registro' : 'Ver registro');
    return el('article', { class: 'item processo-registro' }, el('div', { class: 'linha processo' },
      el('div', {}, el('h3', { class: 'nome' }, nome), detalhe ? el('p', { class: 'suave' }, detalhe) : null),
      etiqueta(a.vivo ? 'No ar' : 'Parado', a.vivo ? 'bom' : 'atencao'),
      a.vivo && (numeroDisponivel(a.pss) || numeroDisponivel(a.rss)) ? el('span', { class: 'suave' }, 'Memória ' + Math.round((numeroDisponivel(a.pss) ? a.pss : a.rss) / 1048576) + ' MB') : null,
      el('div', { class: 'botoes' }, ver,
        a.reiniciavel ? botao('Reiniciar', { nome: a.nome }, {
          rota: '/api/agentes/reiniciar', rotuloLongo: 'Reiniciar ' + nome, classe: 'leve',
          pergunta: 'Reiniciar ' + nome + '?' + (a.aviso ? '\n\n' + a.aviso : ''),
        }) : null)),
    aberto ? el('div', { id: 'registro-agente', class: 'registro-agente' },
      registro.carregando ? el('p', { class: 'suave', role: 'status' }, 'Carregando registro…')
        : el('div', {}, el('div', { class: 'linha' }, el('span', { class: 'suave' }, 'Últimas 120 linhas'),
          el('button', { type: 'button', class: 'leve', onclick: () => carregarRegistro(a.nome) }, registro.erro ? 'Tentar novamente' : 'Atualizar registro')),
        registro.erro ? el('p', { class: 'erro', role: 'alert' }, registro.erro)
          : el('pre', { class: 'log', tabindex: '0', 'aria-label': 'Registro de ' + nome }, registro.texto))) : null);
  });
  const uso = ia && ia.uso ? ia.uso.chamadas + ' chamadas de IA hoje' + (ia.uso.usd ? ' (US$ ' + Number(ia.uso.usd).toFixed(2) + ')' : '') : '';
  const sistema = [s.nome, s.plataforma, s.node && 'Node ' + s.node, s.processoMb && 'Robô usa ' + s.processoMb + ' MB', uso].filter(Boolean);
  const m = d.diagnostico;
  const fonte = (v, unidade) => numeroDisponivel(v) ? v + unidade : 'Indisponível';
  const historico = m?.historico?.slice(-12).reverse();
  const armazenamento = d.estadoDisco;
  return secao('diagnostico', 'Diagnóstico',
    armazenamento && !armazenamento.gravavel ? el('div', { class: 'destaque', role: 'status' },
      el('strong', {}, armazenamento.motivo),
      el('p', {}, 'As ações do painel e as rotinas estão pausadas desde ' + quandoLeitura(armazenamento.desde) + '.'),
      el('p', {}, 'No S20, confira o armazenamento e use o comando de diagnóstico do estado.'),
      el('code', {}, 'node estado-disco.js verificar')) : null,
    secaoAparelho(),
    m && !aparelho.dados && aparelho.erro ? el('div', { class: 'resumo-areas' }, ...[
      ['CPU', fonte(m.cpu, '%')], ['Temperatura da bateria', fonte(m.temperatura, ' °C')],
      ['Interfaces ativas', fonte(m.rede, '')],
    ].map(([n, v]) => el('div', { class: 'cartao' }, el('p', { class: 'suave' }, n), el('strong', { class: 'g' }, v)))) : null,
    historico?.length && aparelho.erro ? dobra('recursos-historico', 'Últimas leituras', lista(historico.map((i) => el('div', { class: 'item linha' },
      el('strong', {}, quandoLeitura(i.em)), el('span', { class: 'suave' }, 'CPU ' + fonte(i.cpu, '%') + ' · Memória livre ' + fonte(Math.round(i.memoriaLivre / 1048576), ' MB')))))) : null,
    el('h3', {}, 'Processos da ponte'),
    tec.length ? lista(tec) : el('p', { class: 'estado-vazio' }, 'Nenhum processo para exibir.'),
    sistema.length ? dobra('sistema', 'Informações do sistema', el('ul', { class: 'suave' }, sistema.map((t) => el('li', {}, t)))) : null);
}

function desempenhoIA(ia) {
  const nomes = { codex: 'Codex', deepseek: 'DeepSeek' };
  if (!ia) return null;
  const ordem = (ia.ordemReservaLocal || []).map((motor) => nomes[motor]).filter(Boolean);
  const motores = Object.entries(nomes).map(([motor, nome]) => {
    const m = ia[motor] || {}, limite = ia.limiteDiarioLocal?.[motor];
    const detalhes = [
      m.modelo,
      Number.isFinite(m.latenciaMs) ? 'Última execução em ' + (m.latenciaMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' s' : '',
      limite && numeroDisponivel(limite.limite) ? limite.chamadas + ' de ' + limite.limite + ' chamadas locais hoje' : '',
      m.pausaAte > Date.now() ? 'Pausado até ' + quandoLeitura(m.pausaAte) : '',
      m.ultimoErro ? 'Último erro: ' + m.ultimoErro : '',
    ].filter(Boolean);
    return el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, nome),
      etiqueta(m.disponivel ? 'Disponível' : 'Indisponível', 'neutro')),
      detalhes.length ? el('p', { class: 'suave' }, detalhes.join(' · ')) : null);
  });
  return secao('desempenho-ia', 'IA de reserva',
    ordem.length ? el('p', { class: 'suave' }, 'Ordem local: ' + ordem.join(' → ')) : null, lista(motores));
}

function desempenhoRobo(d){
  const m=d.metricasWhatsApp, a=d.entregaAvisos;
  const tempo=v=>Number.isFinite(v)?(v/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' s':'Sem amostra';
  const medida=(titulo,x)=>el('div',{class:'cartao indicador'},el('dt',{},titulo),el('dd',{},tempo(x?.ms)),el('dd',{class:'suave'},'Quase todos levam até isso · '+(x?.amostra||0)+' pedidos medidos'));
  return [secao('desempenho','Pedidos do WhatsApp',m?el('dl',{class:'indicadores'},medida('Primeira resposta',m.primeiraResposta),medida('Espera na fila',m.espera),medida('Duração da execução',m.duracao)):vazio('Métricas ainda indisponíveis.'),
    m?el('p',{class:'suave'},m.fila+' na fila · '+m.rodando+' processando · '+m.falhas+' falhas · '+m.interrompidos+' interrompidos. Amostra: '+m.total+' registros recentes. Primeira resposta inclui aviso de andamento; não comprova leitura pelo destinatário.'):null,
    m?.desde != null ? el('p',{class:'suave'},'Registros recebidos de '+quandoLeitura(m.desde)+' até '+quandoLeitura(m.ate)+'.') : null,
    m?.canais?.length ? el('div',{class:'resumo-areas'},m.canais.map(c=>el('article',{class:'cartao'},
      el('h3',{},c.canal), el('p',{class:'suave'},quantidade(c.total,'pedido registrado','pedidos registrados')),
      el('dl',{class:'indicadores'},medida('Primeira resposta',c.primeiraResposta),medida('Espera na fila',c.espera)),
      el('p',{class:'suave'},c.ate3s.amostra ? c.ate3s.quantidade+' de '+c.ate3s.amostra+' primeiras respostas medidas em até 3 s.' : 'Ainda sem primeiras respostas medidas.'),
      el('p',{class:'suave'},c.semPrimeiraResposta+' sem primeira resposta medida · '+c.falhas+' falhas · '+c.contagem.parcial+' parciais · '+c.contagem.cancelado+' cancelados.')))) : null,
    el('p',{class:'suave'},'Os tempos juntam pedidos rápidos e demorados.'),
    atalho('hoje/tarefas','Ver tarefas')),
    secao('entregas','Notificações',a?el('div',{class:'resumo-areas'},
      ...[['Enviados por avisos',a.avisos],['Enviados ao grupo',a.grupo],['Juntando para enviar',a.lotes],['Reenvios pendentes',a.pendentes],['Falhas de entrega',a.falhas],['Suprimidos por preferência',a.mudo]].map(([k,v])=>el('div',{class:'cartao'},el('p',{class:'suave'},k),el('strong',{class:'g'},v)))):vazio('Sem leitura do transporte de avisos.'),
      el('p',{class:'suave'},'Contadores de notificações desde a inicialização; não incluem mensagens diretas.'),
      atalho('robo/notificacoes','Histórico de notificações'),atalho('robo/preferencias','Configurar notificações')), desempenhoIA(d.ias)];
}
function centralNotificacoes(d) {
  const a = d.entregaAvisos;
  const rotulos = {
    avisos: 'Aceito pelo número de avisos', grupo: 'Aceito pelo grupo', espera: 'Aguardando reenvio',
    falhas: 'Não foi enviado', mudo: 'Suprimido por preferência', reenviado: 'Reenvio aceito',
    silencio: 'Adiado por horário de silêncio', descartado: 'Descartado', expirado: 'Prazo de envio vencido', desconhecido: 'Resultado do envio desconhecido',
  };
  const caixa = { nova: 'Nova', lida: 'Lida', adiada: 'Adiada', arquivada: 'Arquivada', resolvida: 'Resolvida' };
  const categorias = new Map((d.avisos || []).map((i) => [i.chave, i.nome]));
  const itens = a?.historico || [];
  // eventos repetidos já chegam agrupados do servidor (P1/M15); sem agrupamento cada evento é um grupo de um
  const grupos = a?.grupos || itens.map((i) => ({ ...i, ids: [i.id], repeticoes: 1, primeiraEm: i.em, ultimaEm: i.em, confirmadas: i.entregueEm ? 1 : 0, naoConfirmadas: i.entregueEm ? 0 : 1 }));
  const mudar = (i, acao, texto) => botao(texto + (i.repeticoes > 1 ? ' (' + i.repeticoes + ')' : ''), i.repeticoes > 1 ? { ids: i.ids, acao } : { id: i.id, acao }, { rota: '/api/notificacoes', classe: 'leve' });
  const linhas = grupos.map((i) => {
    const tipo = (i.tipos || []).map((k) => maiuscula(categorias.get(k) || k)).join(' · ') || 'Outros';
    const nome = caixa[i.caixa] || 'Nova';
    // só chama de entrega o que tem confirmação; falha ou resultado desconhecido continua aparecendo como tal
    const situacao = i.repeticoes > 1
      ? (i.confirmadas === i.repeticoes ? 'Entrega confirmada em todos' : i.confirmadas ? i.confirmadas + ' de ' + i.repeticoes + ' com entrega confirmada · ' + (rotulos[i.situacao] || 'Estado desconhecido') : rotulos[i.situacao] || 'Estado desconhecido')
      : i.entregueEm ? 'Entrega confirmada ' + quandoLeitura(i.entregueEm) : rotulos[i.situacao] || 'Estado desconhecido';
    const emAberto = i.caixa === 'nova' || i.caixa === 'lida';
    return {
      termo: [tipo, situacao, i.situacao, nome, i.privado ? 'privado' : 'comum'].join(' '), tipo: i.caixa || 'nova', tipos: i.tipos?.length ? i.tipos : ['outros'],
      no: el('article', { class: 'item aviso-historico' },
        el('div', { class: 'linha' }, el('strong', { class: 'nome' }, tipo), etiqueta(nome, i.caixa === 'nova' ? 'info' : 'neutro')),
        (i.textos?.length || i.texto) ? (i.textos?.length ? i.textos : [i.texto]).map((t) => el('p', { class: 'texto-aviso' }, t)) : el('p', { class: 'suave' }, 'O texto deste aviso não foi guardado (registro antigo).'),
        el('p', { class: 'suave' }, [situacao, i.repeticoes > 1 ? quantidade(i.repeticoes, 'evento igual', 'eventos iguais') + ' de ' + quandoLeitura(i.primeiraEm) + ' a ' + quandoLeitura(i.ultimaEm) : quandoLeitura(i.em), i.privado ? 'Privada' : 'Comum', quantidade(i.quantidade || 1, 'mensagem', 'mensagens')].filter(Boolean).join(' · ')),
        i.adiadoAte ? el('p', { class: 'suave' }, 'Volta à caixa em ' + quandoLeitura(i.adiadoAte)) : null,
        i.ids?.length && i.ids.every(Boolean) ? el('div', { class: 'botoes' },
          i.caixa === 'nova' ? mudar(i, 'lida', 'Marcar como lida') : mudar(i, 'nova', 'Voltar à caixa'),
          emAberto ? mudar(i, 'adiada', 'Adiar por 1 hora') : null,
          emAberto ? mudar(i, 'resolvida', 'Resolver') : null,
          i.caixa !== 'arquivada' ? mudar(i, 'arquivada', 'Arquivar') : null) : null),
    };
  });
  return [secao('notificacoes', 'Central de notificações',
    !a ? vazio('Transporte de avisos indisponível nesta leitura.') : el('div', { class: 'resumo-areas' },
      ...[[grupos.filter((i) => i.caixa === 'nova').length, 'Na caixa'], [a.pendentes, 'Reenvios privados'], [a.adiadosSilencio, 'Avisos comuns em silêncio'], [grupos.filter((i) => i.situacao === 'falhas').length, 'Não enviados']]
        .map(([v, t]) => el('div', { class: 'cartao' }, el('p', { class: 'suave' }, t), el('strong', { class: 'g' }, numeroDisponivel(v) ? v : 'Indisponível')))),
    el('p', { class: 'suave' }, 'Histórico operacional dos últimos 120 eventos. As ações organizam a caixa do painel.'),
    el('div', { class: 'botoes' }, atalho('robo/preferencias', 'Preferências de avisos'), atalho('robo/desempenho', 'Ver desempenho')),
    filtravel('historico-avisos', 'Buscar categoria ou situação', [['', 'Todas as notificações'], ...Object.entries(caixa)], linhas,
      'lista', 'Nenhum evento de notificação registrado.', 'Nenhuma notificação corresponde aos filtros.', 'Estado na caixa', [
        { chave: 'categoria', rotulo: 'Categoria', opcoes: [['', 'Todas as categorias'], ...[...categorias].map(([k, n]) => [k, n]), ['outros', 'Outros']], combina: (l, v) => l.tipos.includes(v) }]),
    a?.testes?.length ? dobra('avisos-teste', 'Mensagens de teste (' + a.testes.length + ')', el('p', { class: 'suave' }, 'Envios feitos para testar o número de avisos. Ficam guardados aqui, mas não contam como avisos reais nem entram no Resumo do dia.'),
      lista(a.testes.map((i) => el('div', { class: 'item' }, el('p', { class: 'texto-aviso' }, i.texto), el('p', { class: 'suave' }, quandoLeitura(i.em)))))) : null)];
}
let conexaoMercadoLivre = null, requisicaoConexaoMercadoLivre = null, formConexaoMercadoLivre = null;

function carregarConexaoMercadoLivre() {
  if (requisicaoConexaoMercadoLivre) return requisicaoConexaoMercadoLivre;
  const token = csrf;
  const r = api('/api/compras/conexao').then((dados) => {
    if (csrf === token) conexaoMercadoLivre = dados;
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else conexaoMercadoLivre = { erro: true };
  }).finally(() => {
    if (requisicaoConexaoMercadoLivre === r) requisicaoConexaoMercadoLivre = null;
    if (D && csrf === token && destinoAtual().slice(0, 2).join('/') === 'robo/conexao') desenhar();
  });
  requisicaoConexaoMercadoLivre = r;
  return r;
}

function ajustarConexaoMercadoLivre(c) {
  const chave = JSON.stringify([c.revisao, c.ativa, c.podeEditar, c.compras]);
  if (formConexaoMercadoLivre?.chave === chave) return formConexaoMercadoLivre.no;
  const campos = [
    ['clientId', 'ID da aplicação', 'text'], ['clientSecret', 'Segredo da aplicação', 'password'],
    ['accessToken', 'Token de acesso', 'password'], ['refreshToken', 'Token de renovação', 'password'],
  ].map(([k, rotulo, type]) => {
    const entrada = el('input', { type, maxlength: 1024, autocomplete: type === 'password' ? 'new-password' : 'off',
      autocapitalize: 'off', spellcheck: 'false', 'data-foco': 'ml-credencial-' + k });
    return { k, entrada, no: el('label', {}, rotulo, entrada) };
  });
  const compras = el('input', { type: 'checkbox', checked: c.compras, 'data-foco': 'ml-permissao-compras' });
  const rota = '/api/compras/conexao';
  const no = el('div', { class: 'cartao' },
    el('p', { class: 'suave' }, 'Mantenha todos os campos vazios para mudar apenas a permissão de compras. Para trocar a credencial, preencha os dados da nova autorização.'),
    el('div', { class: 'campos' }, campos.map((i) => i.no)),
    el('label', {}, compras, ' Acompanhar pedidos da conta compradora'),
    botao('Salvar conexão', () => ({
      acao: 'salvar', revisao: c.revisao, compras: compras.checked,
      ...Object.fromEntries(campos.map(({ k, entrada }) => [k, entrada.value.trim()])),
    }), { rota, chave: 'ml-credencial-salvar', classe: 'on', aoDar: () => {
      for (const { entrada } of campos) entrada.value = '';
      formConexaoMercadoLivre = null;
    } }));
  formConexaoMercadoLivre = { chave, no };
  return no;
}

function conexaoDoMercadoLivre() {
  const c = conexaoMercadoLivre;
  const rota = '/api/compras/conexao';
  let conteudo;
  if (!c) conteudo = el('p', { class: 'suave', role: 'status' }, 'Carregando conexão…');
  else if (c.erro || c.indisponivel) conteudo = el('div', {}, vazio('A conexão do Mercado Livre está indisponível.'),
    el('button', { type: 'button', onclick: carregarConexaoMercadoLivre }, 'Tentar novamente'));
  else conteudo = el('div', {},
    el('p', { class: 'suave' }, c.configurada ? [c.ativa ? 'Ativa' : 'Pausada',
      c.renovacao ? 'Renovação disponível' : 'Token de acesso', c.compras ? 'Acompanhamento de compras habilitado' : ''].filter(Boolean).join(' · ') :
      'Aguardando configuração.'),
    c.transportePrivado ? c.podeEditar ? ajustarConexaoMercadoLivre(c) : vazio('A chave PONTE_SENHA habilita a edição cifrada da conexão.') :
      vazio('Abra o painel por HTTPS ou no endereço local do servidor para gerenciar credenciais.'),
    el('div', { class: 'botoes' },
      c.configurada && c.ativa && c.transportePrivado ? botao('Testar conexão', { acao: 'testar', revisao: c.revisao }, { rota }) : null,
      c.configurada && c.podeEditar ? botao(c.ativa ? 'Pausar conexão' : 'Reativar conexão',
        { acao: c.ativa ? 'pausar' : 'reativar', revisao: c.revisao }, { rota }) : null,
       c.configurada && c.podeEditar ? botao('Desconectar da Ponte', { acao: 'desconectar', revisao: c.revisao },
         { rota, pergunta: 'Desativar esta conexão e remover a credencial ativa local? Para revogar o acesso na loja, faça também a revogação na conta do Mercado Livre.' }) : null));
  return dobra('integracoes-mercado-livre', 'Gerenciar Mercado Livre', conteudo);
}

function abaIntegracoes(d) {
  const linhas = (d.integracoes || []).map((i) => el('article', { class: 'item' },
    el('div', { class: 'linha robo-integracao' }, el('strong', { class: 'nome' }, i.nome), etiqueta(i.teste?.ok === false ? 'Com erro' : i.estado, i.falhou || i.teste?.ok === false ? 'aviso' : i.teste?.ok ? 'bom' : 'neutro'),
      i.testavel ? el('div', { class: 'botoes' }, botao('Testar', { nome: i.nome }, { rota: '/api/integracoes/testar', rotuloLongo: 'Testar ' + i.nome })) : null),
    el('p', { class: 'suave' }, [i.capacidade, i.ultimoRecebido ? 'Último evento recebido ' + quandoLeitura(i.ultimoRecebido) : '',
      i.em ? (i.ultimoRecebido ? 'Último encaminhamento ' : 'Último sucesso ') + quandoLeitura(i.em) : '', i.falhou ? 'Falha na última tentativa' : ''].filter(Boolean).join(' · ')),
    i.teste ? el('p', { class: i.teste.ok ? 'suave' : 'aviso' }, i.teste.ok ? 'Teste deu certo ' + quandoLeitura(i.teste.em) : 'Último erro ' + quandoLeitura(i.teste.em) + ': ' + i.teste.erro) : null,
    !i.teste?.ok && i.teste?.sucesso ? el('p', { class: 'suave' }, 'Último sucesso ' + quandoLeitura(i.teste.sucesso)) : null,
    i.testavel && !i.teste && !i.em ? el('p', { class: 'suave' }, 'Ainda não foi testada.') : null));
  return secao('integracoes', 'Integrações', linhas.length ? lista(linhas) : vazio('Não há leitura disponível.'), conexaoDoMercadoLivre(),
    dobra('integracoes-google', 'Autorizar ou cancelar o Google',
      el('p', { class: 'suave' }, 'É feito no próprio celular do robô, com o seu login. Comandos para quem for fazer:'),
      el('code', {}, 'node google.js autorizar'), el('br'), el('code', {}, 'node google.js revogar')));
}

const ROTA_LEGIVEL = { '/api/login': 'Entrada no painel', '/api/sair': 'Saída do painel', '/api/reautenticar': 'Confirmação de senha', '/api/acao': 'Ação no painel', '/api/conversas': 'Atendimento', '/api/notificacoes': 'Notificações', '/api/integracoes/testar': 'Teste de integração', '/api/senha': 'Troca de senha', '/api/chat': 'Chat', '/api/acesso-remoto/desligar': 'Desligar acesso de fora' };
const resultadoLegivel = (n) => (n < 400 ? 'deu certo' : n === 401 ? 'senha recusada' : n === 403 ? 'sem permissão' : n === 429 ? 'muitas tentativas' : n < 500 ? 'recusado' : 'erro');
function abaAuditoria(d) {
  const linhas = (d.auditoria || []).map((i) => ({
    termo: [i.rota, i.id, i.resultado, i.pedido].join(' '), tipo: i.resultado >= 400 ? 'falhas' : 'sucesso',
    no: el('article', { class: 'item' },
      el('div', { class: 'linha' }, el('strong', { class: 'nome' }, ROTA_LEGIVEL[i.rota] || i.rota), etiqueta(resultadoLegivel(i.resultado), i.resultado >= 400 ? 'aviso' : 'neutro')),
      el('p', { class: 'suave' }, quandoLeitura(i.em)),
      i.pedido ? atalho('hoje/tarefas/' + i.pedido, 'Abrir ' + i.pedido) : null),
  }));
  return secao('auditoria', 'Registro do painel', filtravel('auditoria', 'Buscar no registro', [['', 'Todos'], ['sucesso', 'Sucesso'], ['falhas', 'Falhas']],
    linhas, 'lista', 'Nenhuma operação recente registrada.', 'Nenhuma operação corresponde aos filtros.'));
}
let painelMemoria = null, requisicaoMemoria = null;
function carregarMemoria() {
  if (requisicaoMemoria) return requisicaoMemoria;
  const token = csrf;
  const r = api('/api/memoria').then((dados) => {
    if (csrf === token) painelMemoria = dados;
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else painelMemoria = { ...painelMemoria, erro: true };
  }).finally(() => {
    if (requisicaoMemoria === r) requisicaoMemoria = null;
    if (D && csrf === token && destinoAtual().slice(0, 2).join('/') === 'robo/configuracoes') desenhar();
  });
  requisicaoMemoria = r;
  return r;
}
function abaMemoria() {
  const m = painelMemoria;
  if (!m) return secao('memoria', 'Memória da Ponte', el('p', { role: 'status' }, 'Carregando preferências…'));
  if (m.erro && !m.itens) return secao('memoria', 'Memória da Ponte', vazio('Não consegui ler as preferências.'),
    el('button', { type: 'button', onclick: () => carregarMemoria() }, 'Tentar novamente'));
  if (!m.disponivel) return secao('memoria', 'Memória da Ponte', vazio('Memória cifrada indisponível. Confira PONTE_SENHA no S20.'));
  const canais = { painel: 'Chat do painel', avisos: 'WhatsApp privado', meu: 'Grupo Meu' };
  const tipos = m.tipos || { preferencia: 'Preferência' };
  const formulario = (i) => {
    const chave = 'memoria-' + (i?.id || 'nova');
    const texto = campo(chave + '-texto', 'textarea', { maxlength: 420, rows: 3, required: true });
    const tags = campo(chave + '-tags', 'input', { maxlength: 180, placeholder: 'relatórios trabalho', required: true });
    if (!rascunhos.has(texto.dataset.foco)) texto.value = i?.texto || '';
    if (!rascunhos.has(tags.dataset.foco)) tags.value = i?.tags?.join(' ') || '';
    const perfil = campo(chave + '-perfil', 'select');
    perfil.append(el('option', { value: '' }, 'Preferência geral'),
      ...(m.perfis || []).map((nome) => el('option', { value: nome }, nome)));
    perfil.value = rascunhos.get(perfil.dataset.foco) ?? i?.perfil ?? '';
    const escolhas = Object.entries(canais).map(([canal, nome]) => {
      const caixa = campo(chave + '-canal-' + canal, 'input', { type: 'checkbox', checked: (i?.canais || ['painel']).includes(canal) });
      return { canal, caixa, no: el('label', {}, caixa, ' ' + nome) };
    });
    const tipo = campo(chave + '-tipo', 'select');
    tipo.append(...Object.entries(tipos).map(([value, label]) => el('option', { value }, label)));
    tipo.value = rascunhos.get(tipo.dataset.foco) ?? i?.tipo ?? 'preferencia';
    const projeto = campo(chave + '-projeto', 'input', { maxlength: 60, placeholder: 'Nome que aparece no pedido' });
    const expira = campo(chave + '-expira', 'input', { type: 'date' });
    const confianca = campo(chave + '-confianca', 'select');
    confianca.append(el('option', { value: 'confirmada' }, 'Confirmado'), el('option', { value: 'hipotese' }, 'Hipótese'));
    confianca.value = rascunhos.get(confianca.dataset.foco) ?? i?.confianca ?? 'confirmada';
    if (!rascunhos.has(projeto.dataset.foco)) projeto.value = i?.projeto || '';
    if (!rascunhos.has(expira.dataset.foco)) expira.value = i?.expira || '';
    const campos = [texto, tags, perfil, tipo, projeto, expira, confianca, ...escolhas.map(({ caixa }) => caixa)];
    return el('div', { class: 'cartao' },
      el('label', {}, 'Registro', texto),
      el('div', { class: 'campos' }, el('label', {}, 'Tipo', tipo), el('label', {}, 'Projeto (quando se aplicar)', projeto),
        el('label', {}, 'Confiança', confianca), el('label', {}, 'Válido até', expira)),
      el('label', {}, 'Palavras que aparecem no pedido', tags),
      el('label', {}, 'Perfil', perfil),
      el('fieldset', {}, el('legend', {}, 'Onde usar a preferência'), escolhas.map(({ no }) => no)),
      el('div', { class: 'botoes' },
        botao('Salvar registro', () => texto.reportValidity() && tags.reportValidity() ? {
          acao: 'salvar', tipo: tipo.value, projeto: projeto.value, confianca: confianca.value, expira: expira.value, id: i?.id, revisao: i?.revisao, texto: texto.value, tags: tags.value, perfil: perfil.value,
          canais: escolhas.filter(({ caixa }) => caixa.checked).map(({ canal }) => canal),
        } : null, { rota: '/api/memoria', classe: 'on', chave: chave + '-salvar', aoDar: () => limparCampos(...campos) }),
        i ? botao('Remover', { acao: 'apagar', id: i.id, revisao: i.revisao }, { rota: '/api/memoria', pergunta: 'Remover este registro?', aoDar: () => limparCampos(...campos) }) : null));
  };
  return secao('memoria', 'Memória da Ponte',
    el('p', {}, 'É o que o robô lembra sobre você, como preferências e decisões. Exemplo: "prefiro respostas curtas".'),
    el('p', { class: 'suave' }, 'Antes de responder, o robô procura aqui o que tem a ver com o seu pedido. Se uma anotação é de um projeto, cite o nome do projeto quando pedir.'),
    m.erro ? el('p', { class: 'aviso' }, 'Exibindo a última leitura.') : null,
    dobra('memoria-nova', 'Novo registro', formulario(null)),
    m.itens.length ? lista(m.itens.map((i) => el('article', { class: 'item' },
      el('div', { class: 'linha' }, etiqueta(tipos[i.tipo] || 'Preferência', 'neutro'),
        i.vencida ? etiqueta('Validade vencida', 'aviso') : i.confianca === 'hipotese' ? etiqueta('Hipótese', 'neutro') : null),
      el('p', {}, i.texto), el('p', { class: 'suave' }, [i.projeto, i.expira ? 'Validade ' + i.expira.split('-').reverse().join('/') : '',
        ...i.tags, i.perfil, ...(i.canais || ['painel']).map((c) => canais[c])].filter(Boolean).join(' · ')),
      dobra('memoria-editar-' + i.id, 'Editar ou remover', formulario(i))))) : vazio('Nenhum registro na memória.'));
}
function abaAutorizacoes(d) {
  const rotulos = { apagar: 'Apagar item do cofre', apagar_perfil: 'Apagar perfil', entregar: 'Entregar item do cofre',
    parar: 'Encerrar atendimento', agendada: 'Agendar mensagem', compra: 'Revisar compra' };
  const situacoes = { pendente: 'Aguarda confirmação', expirada: 'Vencida', consumida: 'Confirmação utilizada',
    atendida: 'Operação processada', recusada: 'Revisão recusada', indeterminada: 'Resultado desconhecido', cancelada: 'Cancelada' };
  const linhas = (d.autorizacoes || []).map((i) => ({
    termo: [rotulos[i.tipo], i.canal, situacoes[i.situacao]].join(' '), tipo: i.situacao,
    no: el('article', { class: 'item' }, el('div', { class: 'linha' },
      el('strong', { class: 'nome' }, rotulos[i.tipo] || 'Operação'), etiqueta(situacoes[i.situacao] || i.situacao, 'neutro')),
      el('p', { class: 'suave' }, [i.canal, quandoLeitura(i.em), i.situacao === 'pendente' ? 'Vence ' + quandoLeitura(i.ate) : ''].filter(Boolean).join(' · ')),
      i.destino ? atalho(i.destino, 'Abrir revisão') : i.situacao === 'pendente' ? vazio('Confirme na conversa que solicitou a operação.') : null),
  }));
  return secao('autorizacoes', 'Autorizações', el('p', {}, 'Registro do que você autorizou o robô a fazer. Vazio quer dizer que nada foi registrado ainda.'), el('div', { class: 'botoes' }, atalho('arvore', 'Publicações'), atalho('robo/auditoria', 'Registro do painel')),
    filtravel('autorizacoes', 'Buscar operação ou canal', [['', 'Todas as situações'], ...Object.entries(situacoes)], linhas, 'lista',
      'Nenhuma autorização registrada.', 'Nenhuma autorização corresponde aos filtros.'));
}

const ROTINA_COM_PROBLEMA = new Set(['falhou', 'tempo excedido', 'interrompida', 'dependência indisponível']);
// o "armado" fica fora do botão: a tela pode ser redesenhada entre o primeiro e o segundo toque
let desligarArmadoEm = 0;
function cartaoAcessoExterno() {
  const armado = () => Date.now() - desligarArmadoEm < 8000;
  return el('div',{class:'cartao'},el('h3',{},'Acesso externo'),
    el('p',{class:'suave'},acessoRemotoAtivo?'Ligado por HTTPS. Para desligar são dois toques; depois só dá para religar no celular do robô.':'Desligado no painel local. A ativação só pode ser feita no S20.'),
    acessoRemotoAtivo ? el('button',{type:'button',class:'leve','data-foco':'desligar-externo',onclick:async(ev)=>{
      const b=ev.currentTarget;
      if(!armado()){desligarArmadoEm=Date.now();b.textContent='Confirmar: desligar agora';avisar('Toque de novo para desligar.',true);setTimeout(()=>{if(!armado()&&b.isConnected)b.textContent='Desligar acesso externo';},8100);return;}
      if(Date.now()-desligarArmadoEm<600) return;
      desligarArmadoEm=0;
      try { await api('/api/acesso-remoto/desligar',{}); acessoRemotoAtivo=false; abrirLogin(); raiz.replaceChildren(el('main',{class:'entrada'},el('div',{class:'cartao'},el('h1',{},'Acesso externo desligado'),el('p',{},'O robô continua funcionando. Para reativar, use o painel local no S20.')))); }
      catch(e){avisar('Não consegui confirmar o desligamento. Pare o túnel no S20.',true);}
    }},armado() ? 'Confirmar: desligar agora' : 'Desligar acesso externo') : null);
}
function fontesDoRobo(d) {
  const r = d.coerencia;
  const fontes = Array.isArray(d.vigiaFontes) ? d.vigiaFontes : [];
  return [
    fontes.length ? lista(fontes.map(linhaFonteVigiada)) : vazio('Fontes sem informação.'),
    el('h3', {}, 'Checagem diária'),
    r ? el('div', {}, el('p', {}, resumoChecagem(r)),
      (r.divergencias || []).map(x => el('p', {}, x.numero + ' · ' + x.onde,
        el('br'), Object.entries(x.valores || {}).map(([k,v]) => k + ' ' + (v ?? 'sem dado')).join(' · '))),
      (r.naoConferidos || []).map(x => el('p', {}, 'Não conferido · ' + x))) : vazio('Sem checagem registrada.'),
  ];
}
function resumoChecagem(r) {
  if (!r?.dia) return 'Sem checagem registrada';
  const estado = r.ok === false ? 'Divergências' : r.ok === true ? 'Sem divergências detectadas' : 'Resultado indisponível';
  return estado + ' em ' + r.dia.split('-').reverse().join('/') + (r.naoConferidos?.length ? ' · checagem parcial' : '');
}

function abaRobo(d, parte, id, apelido) {
  const grupo = APELIDOS_DESTINO.robo[parte] || parte;
  // f11-1: Estado, Atividade e Ajustes (os blocos de dentro são os de Conexão, Histórico e Configurações)
  const nav = subsecoes('robo', subAbaPublica('robo', parte, id, apelido), SUBABAS.robo);
  nav.classList.add('casa-nav');
  const o = [cabecalho('Robô'), nav];
  const bloco = (chave, nome, ...nos) => {
    abrirBlocoPeloApelido('robo-' + chave, [chave], apelido || parte);
    const detalhe = dobra('robo-' + chave, nome, ...nos);
    detalhe.classList.add('robo-bloco');
    o.push(detalhe);
  };
  if (grupo === 'historico') {
    bloco('auditoria', 'Registro do painel', abaAuditoria(d));
    bloco('autorizacoes', 'Autorizações', abaAutorizacoes(d));
    bloco('notificacoes', 'Avisos enviados', centralNotificacoes(d));
    bloco('desempenho', 'Desempenho', desempenhoRobo(d));
    return o;
  }
  if (grupo === 'configuracoes') {
    o.push(secao('tema', 'Aparência', botaoTema()));
    const ajustes = [['preferencias', 'Avisos'], ['assistente', 'Assistente'], ['memoria', 'Memória'], ['acesso', 'Acesso externo']];
    const conteudo = {
      preferencias: preferenciasRobo(d),
      assistente: d.dia ? assistenteDaCasa(d.dia.assistente) : vazio('A leitura do assistente está indisponível.'),
      memoria: abaMemoria(),
      acesso: cartaoAcessoExterno(),
    };
    for (const [chave, titulo] of ajustes) bloco(chave, titulo, conteudo[chave]);
    return [...o, ...segurancaDoPainel()];
  }
  const s = d.servidor || {}, e = s.estacao || {}, ia = d.ias;
  const st = (n, t, classe = '', nota) => el('div', { class: 'cartao indicador' }, el('dt', {}, n), el('dd', { class: classe }, t),
    nota ? el('dd', { class: 'suave' }, nota) : null);
  const conectado = e.pronto && e.ok;
  // (o botão de tema fica no topo; ver botaoTema em atualizarCabecalho)
  const linhas = [st('WhatsApp', e.ok ? (e.pronto ? 'Conectado' : 'Desconectado') : 'Fora do ar', conectado ? 'ok' : 'aviso',
    conectado ? null : atalho('robo/diagnostico', 'Ver diagnóstico', 'robo-atalho'))];
  if (ia) {
    const disponivel = ia.claude?.estado === 'disponivel';
    linhas.push(st('Assistente', ia.modo === 'deepseek' ? 'DeepSeek ativo' : disponivel ? 'Claude disponível' : ia.claude?.voltaAs ? 'Claude volta às ' + ia.claude.voltaAs : 'Claude indisponível',
      disponivel || ia.modo === 'deepseek' ? 'ok' : 'aviso'));
  }
  if (s.memoria?.total > 0) {
    const uso = Math.round(Math.max(0, Math.min(1, 1 - s.memoria.livre / s.memoria.total)) * 100);
    linhas.push(st('Memória em uso', uso + '%', '', el('meter', { min: 0, max: 100, high: 90, optimum: 0, value: uso, 'aria-label': 'Memória em uso' })));
  }
  if (s.disco) linhas.push(st('Armazenamento livre', (s.disco.livre / 1073741824).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB'));
  o.push(secao('conexao', 'Conexão e servidor', el('dl', { class: 'indicadores' }, linhas),
    dobra('manutencao', 'Manutenção', el('div', { class: 'botoes' }, botaoReiniciar(), ia ? botao(ia.modo === 'deepseek' ? 'Voltar para o Claude' : 'Usar só o DeepSeek', { modo: ia.modo === 'deepseek' ? 'auto' : 'deepseek' }, { rota: '/api/ia' }) : null))));
  if (d.rotinas?.length) {
    const linha = (r) => el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, r.nome), etiqueta(({ 'aguarda dependência': 'Esperando outro serviço', 'dependência indisponível': 'Um serviço está fora do ar' })[r.situacao] || r.situacao || 'Programada', ROTINA_COM_PROBLEMA.has(r.situacao) ? 'aviso' : 'neutro')),
      r.ultima ? el('p', { class: 'suave' }, 'Última execução ' + new Date(r.ultima).toLocaleString('pt-BR')) : null,
      r.proxima && r.situacao !== 'executando' ? el('p', { class: 'suave' }, 'Próxima ' + new Date(r.proxima).toLocaleString('pt-BR')) : null);
    const comProblema = d.rotinas.filter((r) => ROTINA_COM_PROBLEMA.has(r.situacao));
    o.push(secao('rotinas', 'Rotinas automáticas', comProblema.length ? lista(comProblema.map(linha)) : el('p', { class: 'suave' }, 'Todas funcionando.'),
      dobra('rotinas-todas', 'Ver todas as rotinas (' + d.rotinas.length + ')', lista(d.rotinas.map(linha)))));
  }
  bloco('fontes', 'Fontes e checagem diária', fontesDoRobo(d));
  bloco('diagnostico', 'Diagnóstico', diagnosticoRobo(d));
  bloco('integracoes', 'Integrações e Mercado Livre', abaIntegracoes(d));
  bloco('leituras', 'Quando os dados foram lidos', leiturasDoPainel(d));
  return o;
}

/** "Tela atualizada hoje às 18:08": a hora do navegador. O topo só mostra "Atualizado às 18:08"; o detalhe fica aqui, em Robô › Estado. */
const textoLeituraTela = () => ultimaLeitura ? 'Tela atualizada ' + quandoLeitura(ultimaLeitura.getTime()) : 'Sem leitura completa confirmada';
/** As informações que saíram do cabeçalho de todas as telas: hora da tela, leitura de cada fonte, dados da casa, atualização da seção e versão no ar. */
function leiturasDoPainel(d) {
  const versao = d.dia?.assistente?.versao, noAr = (pubVivo.dados || d.acompanhamento)?.noAr;
  const textoVersao = versao?.commit ? 'Versão no ar: ' + versao.commit + (versao.quem ? ' · publicada por ' + versao.quem : '') + (versao.em ? ' · ' + horaSP(versao.em) : '')
    : noAr?.commit ? 'Versão no ar: ' + noAr.commit + (noAr.em ? ', desde ' + quandoLeitura(Date.parse(noAr.em)) : '') : '';
  return [el('p', { class: 'suave', id: 'leitura-tela', role: 'status' }, textoLeituraTela()),
    el('p', { class: 'suave', id: 'leitura-fontes' }, textoLeituraPorFonte(d)),
    d.dia?.lidoEm ? el('p', { class: 'suave', role: 'status' }, 'Dados da casa lidos ' + quandoLeitura(d.dia.lidoEm) + '.') : null,
    el('p', { class: 'suave', id: 'leitura-secao', hidden: true }),
    textoVersao ? el('p', { class: 'suave' }, textoVersao) : null];
}

function segurancaDoPainel() {
  const o = [];
  o.push(cartaoSenha());
  o.push(el('button', { type: 'button', class: 'leve', 'data-foco': 'sair', onclick: sairDoPainel }, 'Sair do painel'));
  return o;
}

// ---------- Senha do painel ----------
function cartaoSenha() {
  const atual = campo('senha-atual', 'input', { type: 'password', autocomplete: 'current-password', required: true });
  const nova = campo('senha-nova', 'input', { type: 'password', autocomplete: 'new-password', minlength: '10', required: true });
  const confirma = campo('senha-confirma', 'input', { type: 'password', autocomplete: 'new-password', minlength: '10', required: true });
  const erro = el('p', { class: 'erro', role: 'alert', hidden: true });
  const codigo = exigeSegundoFator ? campo('senha-codigo', 'input', { type: 'text', autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: '6', required: true }) : null;
  const enviar = el('button', { class: 'on', type: 'submit' }, 'Redefinir senha');
  const form = el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    erro.hidden = true;
    if (nova.value.length < 10) { erro.textContent = 'A nova senha precisa ter pelo menos 10 caracteres.'; erro.hidden = false; return; }
    if (nova.value !== confirma.value) { erro.textContent = 'As senhas novas não conferem.'; erro.hidden = false; return; }
    if (emAcao) return;
    aoProcessar(true);
    enviar.disabled = true;
    enviar.textContent = 'Salvando…';
    try {
      const r = await api('/api/senha', { atual: atual.value, nova: nova.value, ...(codigo ? { codigo: codigo.value } : {}) });
      limparCampos(atual, nova, confirma, ...(codigo ? [codigo] : []));
      avisar(r.texto || 'Senha alterada.');
    } catch (e) {
      if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else { erro.textContent = e.status ? e.message : 'Sem conexão com o robô. Tente novamente.'; erro.hidden = false; }
    } finally {
      enviar.disabled = false;
      enviar.textContent = 'Redefinir senha';
      aoProcessar(false);
    }
  } }, el('label', {}, 'Senha atual', atual), el('label', {}, 'Nova senha (mínimo 10 caracteres)', nova), el('label', {}, 'Repita a nova senha', confirma),
    codigo ? el('label', {}, 'Código do autenticador', codigo) : null, enviar, erro);
  return secao('senha', 'Senha do painel', el('div', { class: 'cartao' },
    el('p', { class: 'suave' }, 'Troque a senha de acesso ao painel. As outras sessões abertas serão encerradas.'), form));
}

