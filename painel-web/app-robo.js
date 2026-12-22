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
  if (aparelho.lendo || !csrf || document.visibilityState !== 'visible' || (!noDiagnostico() && (telaDoRobo() !== 'estado' || Date.now() - aparelho.consultaEm < 60000))) return;
  aparelho.lendo = true; aparelho.consultaEm = Date.now();
  const comSerie = Date.now() - aparelho.serieEm > 5 * 60000;
  try {
    const r = await api('/api/aparelho' + (comSerie ? '?serie=1' : ''));
    aparelho.dados = r; aparelho.lidoEm = r.em || Date.now(); aparelho.erro = '';
    if (r.serie) { aparelho.serie = r.serie; aparelho.serieEm = Date.now(); }
  } catch (e) {
    if (e.status === 401) { aparelho.lendo = false; return abrirLogin('Sua sessão expirou. Entre para continuar.'); }
    aparelho.erro = e.status === 404 ? 'As medidas do aparelho não estão disponíveis.' : 'Não consegui medir agora. Tento de novo em instantes.';
  }
  aparelho.lendo = false;
  atualizarEstadoAparelho();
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
      el('div', { class: 'botoes' }, ver)),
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
    el('button', { type: 'button', onclick: () => carregarMemoria().then(pintarJanelaRobo) }, 'Tentar novamente'));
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
const ROTINA_COM_PROBLEMA = new Set(['falhou', 'tempo excedido', 'interrompida', 'dependência indisponível']);
function resumoChecagem(r) {
  if (!r?.dia) return 'Sem checagem registrada';
  const estado = r.ok === false ? 'Divergências' : r.ok === true ? 'Sem divergências detectadas' : 'Resultado indisponível';
  return estado + ' em ' + r.dia.split('-').reverse().join('/') + (r.naoConferidos?.length ? ' · checagem parcial' : '');
}

// ---------- f11-robo: Estado, Atividade e Ajustes (protótipo P11, P12 e P13) ----------
// Cada tela é uma função que devolve só o corpo; o roteador da casca (f11-1) põe título e abas.
// Funções expostas para o roteador: desenharRoboEstado(d), desenharRoboAtividade(d), desenharRoboAjustes(d).
const TELA_DO_ROBO = { conexao: 'estado', estado: 'estado', historico: 'atividade', atividade: 'atividade', configuracoes: 'ajustes', ajustes: 'ajustes' };
const telaDoRobo = () => { const [aba, parte] = destinoAtual(); return aba === 'robo' ? TELA_DO_ROBO[APELIDOS_DESTINO.robo[parte] || parte] || 'estado' : ''; };
/** Redesenha a tela do Robô mesmo quando o dado que mudou não está na lista que o roteador compara. */
function redesenharRobo() { if (D && telaDoRobo()) { telaAtual = ''; desenhar(); } }
// horaCurta(em): "18:05" — vem de app-aspirador.js (mesmo formato)
const emMs = (v) => (typeof v === 'number' ? v : Date.parse(v));
function emBreve(v) {
  const dif = emMs(v) - Date.now();
  if (!Number.isFinite(dif)) return '';
  if (dif < 60000) return 'agora';
  const min = Math.round(dif / 60000);
  if (min < 60) return 'em ' + min + ' min';
  return min < 1440 ? 'em ' + Math.floor(min / 60) + ' h' : quandoLeitura(emMs(v));
}
function rotuloDia(em) {
  const d = new Date(em), h = new Date(), zero = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dif = Math.round((zero(h) - zero(d)) / 86400000);
  if (dif === 0) return 'Hoje';
  if (dif === 1) return 'Ontem';
  return maiuscula(d.toLocaleDateString('pt-BR', { weekday: 'long' })) + ', ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
const seloRobo = (texto, tom = 'neutral') => el('span', { class: 'chip ' + tom }, texto);
/** Uma linha de item: nome e apoio à esquerda, selo ou ação à direita; a linha toda abre quando tem `abre` ou `href`. */
function linhaRobo({ hora, icone: simbolo, nome, meta, selo, abre, href, extra, classe = '', foco = '', seta = false }) {
  const texto = [el('div', { class: 'name' }, nome), meta ? el('div', { class: 'meta' }, meta) : null];
  const miolo = abre ? el('button', { type: 'button', class: 'l robo-abre', 'data-foco': foco || null, onclick: abre }, texto)
    : href ? el('a', { class: 'l robo-abre', href: '#' + href }, texto) : el('div', { class: 'l' }, texto);
  return el('div', { class: 'row ' + classe },
    hora ? el('span', { class: 'time' }, hora) : null, simbolo ? el('span', { class: 'ic ic-' + simbolo, 'aria-hidden': 'true' }) : null,
    miolo, selo || null, extra || null, (abre || href) && ((!selo && !extra) || seta) ? el('span', { class: 'more', 'aria-hidden': 'true' }, '›') : null);
}
const blocoRobo = (titulo, ...nos) => el('div', { class: 'block' }, titulo ? (typeof titulo === 'string' ? el('div', { class: 'bhead' }, el('h3', {}, titulo)) : titulo) : null, ...nos);
const vazioRobo = (simbolo, texto) => el('div', { class: 'empty' }, el('span', { class: 'chip ok', 'aria-hidden': 'true' }, simbolo), el('span', {}, texto));
/** Menu "⋯": botões de ação dentro de um details. */
const menuMaisRobo = (rotulo, ...itens) => el('details', { class: 'robo-mais' }, el('summary', { class: 'btn sm', 'aria-label': rotulo }, '⋯'), el('div', { class: 'menu' }, itens));

// ----- janela de detalhe (provisória até o componente da casca; o roteador pode trocar esta função) -----
let janelaRobo = null;
function fecharJanelaRobo() {
  const j = janelaRobo; janelaRobo = null;
  if (j?.fechar) return j.fechar();
  if (j) { try { j.no.close(); } catch { /* já fechada */ } j.no.remove(); }
}
function pintarJanelaRobo() {
  if (!janelaRobo) return;
  const { titulo, sub, corpo } = janelaRobo.montar();
  if (janelaRobo.fechar) return janelaRobo.no.replaceChildren(...[corpo].flat(Infinity).filter(Boolean));
  janelaRobo.no.replaceChildren(
    el('div', { class: 'dhead' }, el('div', {}, el('h2', { class: 'tj', id: 'robo-janela-titulo' }, titulo), sub ? el('div', { class: 'upd' }, sub) : null),
      el('button', { type: 'button', class: 'x', 'aria-label': 'Fechar', 'data-foco': 'robo-janela-fechar', onclick: fecharJanelaRobo }, '✕')),
    ...[corpo].flat(Infinity).filter(Boolean));
}
function abrirJanelaRobo(montar) {
  fecharJanelaRobo();
  if (typeof abrirJanelaDetalhe === 'function') {
    const { titulo, sub, corpo } = montar();
    const no = el('div', { class: 'robo-tela' }, [corpo].flat(Infinity));
    const { fechar } = abrirJanelaDetalhe({ titulo, apoio: sub, corpo: no, aoFechar: () => { janelaRobo = null; } });
    janelaRobo = { no, montar, fechar };
    return;
  }
  const no = el('dialog', { class: 'robo-tela robo-janela', 'aria-labelledby': 'robo-janela-titulo',
    onclick: (ev) => { if (ev.target === no) fecharJanelaRobo(); },
    onclose: () => { if (janelaRobo?.no === no) { janelaRobo = null; no.remove(); } } });
  janelaRobo = { no, montar };
  pintarJanelaRobo();
  (raiz || document.body).append(no);
  no.showModal?.();
}

/** Pedido que muda ajuste: o mesmo caminho do botao(), para seletores e interruptores que não são botões. */
async function enviarRobo(rota, corpo, { aoDar = null, ok = '' } = {}) {
  if (emAcao) return false;
  aoProcessar(true);
  try {
    await buscaAtual;
    if (!csrf) return false;
    const r = await api(rota, corpo);
    if (aoDar) await aoDar();
    if (rota === '/api/agenda' && typeof carregarAgenda === 'function') { await requisicaoAgenda; await carregarAgenda(); }
    if (rota === '/api/memoria') { await requisicaoMemoria; await carregarMemoria(); }
    avisar(r.texto || ok || 'Feito.');
    await carregar();
    redesenharRobo();
    return true;
  } catch (e) {
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else avisar(e.status ? e.message : 'A conexão caiu. Atualize para conferir se a ação foi registrada.', true);
    return false;
  } finally { aoProcessar(false); }
}
/** Seletor que mostra o valor que está valendo e muda ali mesmo. */
function seletorRobo(chave, rotulo, atual, opcoes, corpo) {
  const lista = opcoes.some(([v]) => v === String(atual)) ? opcoes : [[String(atual), atual === '' ? 'Padrão' : String(atual)], ...opcoes];
  const s = el('select', { class: 'sel', 'data-foco': 'ajuste-' + chave, 'aria-label': rotulo,
    onchange: async () => { if (!await enviarRobo('/api/acao', corpo(s.value))) s.value = String(atual); } }, lista.map(([v, n]) => el('option', { value: v, disabled: v === '' || null }, n)));
  s.value = String(atual);
  return s;
}
const linhaAjuste = (nome, meta, controle) => el('div', { class: 'row' }, el('div', { class: 'l' }, el('div', { class: 'name' }, nome), meta ? el('div', { class: 'meta' }, meta) : null), controle);

// ----- Estado -----
const DEFEITOS_ROTINA = new Set(['falhou', 'tempo excedido', 'interrompida']);
const SITUACAO_ROTINA = { 'aguarda dependência': 'Esperando outro serviço', 'dependência indisponível': 'Um serviço está fora do ar', falhou: 'Falhou', 'tempo excedido': 'Demorou demais', interrompida: 'Interrompida', executando: 'Executando' };
const atencaoRotina = (r) => ROTINA_COM_PROBLEMA.has(r.situacao) || r.situacao === 'aguarda dependência';
const FONTE_ESTADO = { atualizada: ['Em dia', 'ok'], atrasada: ['Atrasada', 'warn'], sem_leitura: ['Sem leitura', 'neutral'] };
function linhaFonteRobo(f) {
  const [rotulo, tom] = FONTE_ESTADO[f.estado] || FONTE_ESTADO.sem_leitura;
  const dias = Number(f.prazo) / 86400000;
  const meta = [f.validaEm ? 'última leitura boa ' + quandoLeitura(f.validaEm) : 'sem leitura válida', Number.isFinite(dias) && dias > 0 ? 'prazo de ' + (dias < 1 ? 'menos de 1 dia' : dias.toLocaleString('pt-BR') + (dias === 1 ? ' dia' : ' dias')) : '',
    f.silenciadaAte ? 'aviso silenciado até ' + quandoLeitura(f.silenciadaAte) : '', f.motivo && f.estado !== 'atualizada' ? 'erro: ' + f.motivo : ''].filter(Boolean).join(' · ');
  return linhaRobo({ nome: f.nome || f.chave, meta, selo: seloRobo(rotulo, tom) });
}
const nivelBateria = () => {
  const b = aparelho.dados?.bateria;
  if (b && numeroDisponivel(b.nivel)) return b.nivel;
  return (aparelho.serie || []).filter((p) => numeroDisponivel(p.bat)).at(-1)?.bat ?? null;
};
function tileBateria() {
  const n = nivelBateria(), b = aparelho.dados?.bateria;
  const em = numeroDisponivel(b?.nivel) ? aparelho.lidoEm : aparelho.serie?.filter(p => numeroDisponivel(p.bat)).at(-1)?.em;
  return el('div', { class: 'tile', id: 'robo-bateria' }, el('div', { class: 'lab' }, 'Bateria do S20'), el('div', { class: 'big md' }, n == null ? '—' : n + '%'),
    el('div', { class: 'sub' }, n == null ? (aparelho.erro ? 'sem leitura agora' : 'medindo…') : [b && !b.naTomada && !b.carregando ? el('span', { class: 'tom-warn' }, '▲ ') : null,
      b ? (b.carregando ? 'carregando' : b.naTomada ? 'na tomada' : 'fora da tomada') : 'último valor lido', em ? ' · lido às ' + horaCurta(em) : '']));
}
function resumoAparelho() {
  const a = aparelho.dados, m = a?.memoria, n = nivelBateria();
  const pc = (v) => (numeroDisponivel(v) ? Math.round(v) + '%' : '—');
  return 'Processador ' + pc(a?.cpu) + ' · Memória ' + pc(m ? m.usada / m.total * 100 : null) + ' · Bateria ' + pc(n);
}
function atualizarEstadoAparelho() {
  document.getElementById('robo-bateria')?.replaceWith(tileBateria());
  const r = document.getElementById('robo-resumo-tec');
  if (r) r.textContent = resumoAparelho();
}
/** O que olhar primeiro: tudo que não está bem, do mais grave ao mais leve. */
function problemasDoRobo(d) {
  const s = d.servidor || {}, e = s.estacao || {}, ia = d.ias, p = [];
  const ordem = { bad: 0, warn: 1, neutral: 2 };
  const add = (nome, meta, tom, rotulo) => p.push({ nome, meta, tom, rotulo });
  if (d.estadoDisco && !d.estadoDisco.gravavel) add('Armazenamento do robô', d.estadoDisco.motivo || 'não está gravando', 'bad', 'Parado');
  if (!(e.pronto && e.ok)) add('WhatsApp', e.ok ? 'desconectado' : 'fora do ar', 'bad', 'Sem conexão');
  for (const a of d.agentes || []) if (!a.vivo) add((NOMES_PROCESSOS[a.nome] || [a.descricao || a.nome])[0], 'processo parado', 'bad', 'Parado');
  if (ia && ia.modo !== 'deepseek' && ia.claude?.estado !== 'disponivel') add('Assistente (Claude)', ia.claude?.voltaAs ? 'volta às ' + ia.claude.voltaAs : 'indisponível agora', 'warn', 'Fora');
  const rotinas = (d.rotinas || []).filter(atencaoRotina);
  for (const r of rotinas) add(r.nome, [SITUACAO_ROTINA[r.situacao] || r.situacao, r.ultima ? 'última ' + idadeDeMs(Date.now() - emMs(r.ultima)) : ''].filter(Boolean).join(' · '), DEFEITOS_ROTINA.has(r.situacao) ? 'bad' : 'warn', DEFEITOS_ROTINA.has(r.situacao) ? 'Com problema' : 'Esperando');
  for (const f of Array.isArray(d.vigiaFontes) ? d.vigiaFontes : []) if (f.estado !== 'atualizada') add(f.nome || f.chave, f.validaEm ? 'última leitura boa ' + quandoLeitura(f.validaEm) : 'sem leitura válida', f.estado === 'atrasada' ? 'warn' : 'neutral', (FONTE_ESTADO[f.estado] || FONTE_ESTADO.sem_leitura)[0]);
  if (d.coerencia && d.coerencia.ok === false) add('Checagem diária dos números', resumoChecagem(d.coerencia), 'warn', 'Divergência');
  for (const i of d.integracoes || []) if (i.falhou || i.teste?.ok === false) add(i.nome, i.teste?.ok === false ? 'último teste: ' + (i.teste.erro || 'não deu certo') : 'falha na última tentativa', 'warn', 'Com erro');
  return p.sort((a, b) => ordem[a.tom] - ordem[b.tom]);
}
async function testarTodasIntegracoes(d) {
  const nomes = (d.integracoes || []).filter((i) => i.testavel).map((i) => i.nome);
  if (!nomes.length || emAcao) return;
  aoProcessar(true);
  let ok = 0;
  try {
    await buscaAtual;
    for (const nome of nomes) { try { const r = await api('/api/integracoes/testar', { nome }); if (r.texto === 'Teste deu certo.') ok++; } catch (e) { if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.'); } }
    avisar(ok === nomes.length ? 'Todas as ' + nomes.length + ' integrações responderam.' : ok + ' de ' + nomes.length + ' integrações responderam. As outras estão marcadas com erro.', ok !== nomes.length);
    await carregar();
  } finally { aoProcessar(false); redesenharRobo(); }
}
function acoesDoRobo(d) {
  const ia = d.ias, processos = (d.agentes || []).filter((a) => a.reiniciavel);
  return el('div', { class: 'actbox' }, el('h3', {}, 'Ações do robô'),
    el('p', {}, 'Use só se o robô parar de responder. Todas pedem confirmação.'),
    el('div', { class: 'btns' }, botaoReiniciar('btn danger'),
      ia ? botao(ia.modo === 'deepseek' ? 'Voltar para o Claude' : 'Usar só o DeepSeek', { modo: ia.modo === 'deepseek' ? 'auto' : 'deepseek' }, { rota: '/api/ia', classe: 'btn',
        pergunta: ia.modo === 'deepseek' ? 'Voltar a usar o Claude como assistente principal?' : 'Usar só o DeepSeek?\n\nO assistente deixa de usar o Claude até você voltar. Nada é apagado.' }) : null),
    processos.length ? dobra('robo-processos', 'Reiniciar só um processo', el('div', { class: 'btns' }, processos.map((a) => {
      const nome = (NOMES_PROCESSOS[a.nome] || [a.descricao || a.nome])[0];
      return botao(nome, { nome: a.nome }, { rota: '/api/agentes/reiniciar', classe: 'btn sm', rotuloLongo: 'Reiniciar ' + nome,
        pergunta: 'Reiniciar ' + nome + '?' + (a.aviso ? '\n\n' + a.aviso : '\n\nNada é apagado.') });
    }))) : null);
}
function integracoesDoRobo(d) {
  const linhas = (d.integracoes || []).map((i) => {
    const erro = i.falhou || i.teste?.ok === false;
    return linhaRobo({ nome: i.nome, selo: seloRobo(i.teste?.ok === false ? 'Com erro' : i.teste?.ok ? 'Testada' : i.estado, erro ? 'warn' : i.teste?.ok ? 'ok' : 'neutral'),
      meta: [i.teste ? (i.teste.ok ? 'teste deu certo ' + quandoLeitura(i.teste.em) : 'erro ' + quandoLeitura(i.teste.em) + ': ' + i.teste.erro) : i.testavel ? 'ainda não testada' : '', i.ultimoRecebido ? 'último evento ' + quandoLeitura(i.ultimoRecebido) : '', i.leitura || (i.em ? 'último sucesso ' + quandoLeitura(i.em) : '')].filter(Boolean).join(' · '),
      extra: i.testavel && erro ? botao('Testar de novo', { nome: i.nome }, { rota: '/api/integracoes/testar', rotuloLongo: 'Testar ' + i.nome, classe: 'btn sm' }) : null });
  });
  return [linhas.length ? el('div', { class: 'robo-lista' }, linhas) : vazio('Não há leitura disponível.'), conexaoDoMercadoLivre(),
    dobra('integracoes-google', 'Autorizar ou cancelar o Google',
      el('p', { class: 'suave' }, 'É feito no próprio celular do robô, com o seu login. Comandos para quem for fazer:'),
      el('code', {}, 'node google.js autorizar'), el('br'), el('code', {}, 'node google.js revogar'))];
}
/** Título de lista recolhida: o nome em destaque e o resumo ao lado, mais claro. */
const tituloDobra = (nome, detalhe) => el('span', {}, el('b', {}, nome), detalhe ? el('span', { class: 'det' }, ' · ' + detalhe) : null);
const dobraRobo = (chave, titulo, ...nos) => { const x = dobra(chave, titulo, ...nos); x.classList.add('robo-dobra'); return x; };
function desenharRoboEstado(d, apelido = '') {
  setTimeout(() => lerAparelho(), 0);
  if (d.integracoes?.some((i) => i.nome) && !conexaoMercadoLivre) carregarConexaoMercadoLivre();
  const s = d.servidor || {}, e = s.estacao || {}, ia = d.ias, problemas = problemasDoRobo(d);
  const rotinas = d.rotinas || [], fontes = Array.isArray(d.vigiaFontes) ? d.vigiaFontes : [];
  const rotinasOk = rotinas.filter((r) => !atencaoRotina(r)).length, fontesOk = fontes.filter((f) => f.estado === 'atualizada').length;
  const grave = problemas.some((p) => p.tom === 'bad'), n = problemas.length;
  const verificado = ultimaLeitura ? horaCurta(ultimaLeitura.getTime()) : '';
  const titulo = !n ? 'Tudo funcionando' + (rotinas.length ? ' · ' + quantidade(rotinas.length, 'rotina', 'rotinas') : '') + (fontes.length ? ' · ' + quantidade(fontesOk, 'fonte em dia', 'fontes em dia') : '')
    : grave ? 'Com problema: ' + problemas.filter((p) => p.tom === 'bad').slice(0, 2).map((p) => p.nome).join(' e ')
      : 'Funcionando, com ' + quantidade(n, 'aviso', 'avisos');
  const subtitulo = [rotinas.length ? rotinasOk + ' de ' + rotinas.length + ' rotinas ok' : '', fontes.length ? fontesOk + ' de ' + fontes.length + ' fontes em dia' : '', verificado ? 'verificado às ' + verificado : ''].filter(Boolean).join(' · ');
  const uso = s.memoria?.total > 0 && numeroDisponivel(s.memoria.livre) ? Math.round(Math.max(0, Math.min(1, 1 - s.memoria.livre / s.memoria.total)) * 100) : null;
  const assistente = !ia ? null : ia.modo === 'deepseek' ? ['DeepSeek', 'ativo', true] : ia.claude?.estado === 'disponivel' ? ['Claude', 'disponível', true] : ['Claude', ia.claude?.voltaAs ? 'volta às ' + ia.claude.voltaAs : 'indisponível', false];
  for (const c of [['fontes'], ['rotinas'], ['integracoes'], ['diagnostico'], ['leituras']]) abrirBlocoPeloApelido('robo-' + c[0], c, apelido);
  const ordemRotina = (r) => (atencaoRotina(r) ? 0 : r.situacao === 'executando' ? 1 : 2);
  const linhaRotina = (r) => linhaRobo({ nome: r.nome, selo: seloRobo(SITUACAO_ROTINA[r.situacao] || (r.situacao ? maiuscula(r.situacao) : 'Programada'), atencaoRotina(r) ? (DEFEITOS_ROTINA.has(r.situacao) ? 'bad' : 'warn') : r.situacao === 'executando' ? 'warn' : 'ok'),
    meta: [r.ultima ? idadeDeMs(Date.now() - emMs(r.ultima)) : 'ainda não rodou', r.proxima && r.situacao !== 'executando' ? 'próxima ' + emBreve(r.proxima) : ''].filter(Boolean).join(' · ') });
  return el('div', { class: 'robo-tela robo-estado' },
    el('div', { class: 'banner' + (grave ? ' bad' : '') }, el('span', { class: 'banner-ic', 'aria-hidden': 'true' }, grave ? '✕' : '✓'),
      el('div', {}, el('div', { class: 'big', role: 'status' }, titulo), el('div', { class: 'sub' }, subtitulo))),
    el('div', { class: 'tiles' },
      el('div', { class: 'tile' }, el('div', { class: 'lab' }, 'WhatsApp'), el('div', { class: 'big md ' + (e.pronto && e.ok ? 'tom-ok' : 'tom-bad') }, e.ok ? (e.pronto ? 'Conectado' : 'Desconectado') : 'Fora do ar')),
      assistente ? el('div', { class: 'tile so-pc' }, el('div', { class: 'lab' }, 'Assistente'), el('div', { class: 'big md ' + (assistente[2] ? 'tom-ok' : 'tom-warn') }, assistente[0]), el('div', { class: 'sub' }, assistente[1])) : null,
      uso != null ? el('div', { class: 'tile so-pc' }, el('div', { class: 'lab' }, 'Memória do S20'), el('div', { class: 'big md' }, uso + '%'),
        el('div', { class: 'sub' }, 'em uso' + (s.disco ? ' · disco livre: ' + (s.disco.livre / 1073741824).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB' : ''))) : null,
      tileBateria()),
    el('div', { class: 'cols' },
      el('div', {},
        n ? blocoRobo(el('div', { class: 'bhead' }, el('h3', {}, 'Precisa de atenção ', el('span', { class: 'count' }, n))),
          problemas.slice(0, 5).map((p) => linhaRobo({ nome: p.nome, meta: p.meta, selo: seloRobo(p.rotulo, p.tom) })),
          n > 5 ? el('div', { class: 'collapsed' }, el('span', {}, '+ ' + (n - 5) + ' abaixo, nas listas recolhidas')) : null)
          : blocoRobo(null, vazioRobo('✓', 'Nada precisa de você agora.')),
        blocoRobo(null,
          dobraRobo('robo-fontes', tituloDobra('Fontes', fontes.length ? fontesOk + ' de ' + fontes.length + ' em dia' : 'sem informação'), fontes.length ? el('div', { class: 'robo-lista' }, fontes.map(linhaFonteRobo)) : vazio('Fontes sem informação.'),
            el('h3', {}, 'Checagem diária'), d.coerencia ? el('div', {}, el('p', {}, resumoChecagem(d.coerencia)),
              (d.coerencia.divergencias || []).map((x) => el('p', {}, x.numero + ' · ' + x.onde, el('br'), Object.entries(x.valores || {}).map(([k, v]) => k + ' ' + (v ?? 'sem dado')).join(' · '))),
              (d.coerencia.naoConferidos || []).map((x) => el('p', {}, 'Não conferido · ' + x))) : vazio('Sem checagem registrada.')),
          rotinas.length ? dobraRobo('robo-rotinas', tituloDobra('Rotinas', rotinas.length + ' · ' + rotinasOk + ' ok' + (rotinas.length - rotinasOk ? ', ' + (rotinas.length - rotinasOk) + ' com aviso' : '')),
            el('div', { class: 'robo-lista' }, rotinas.slice().sort((a, b) => ordemRotina(a) - ordemRotina(b)).map(linhaRotina))) : null,
          dobraRobo('robo-integracoes', tituloDobra('Integrações', quantidade((d.integracoes || []).length, 'conexão', 'conexões')),
            el('div', { class: 'botoes' }, (d.integracoes || []).some((i) => i.testavel) ? el('button', { type: 'button', class: 'btn sm', 'data-foco': 'testar-todas', 'data-acao': true,
              'aria-disabled': String(emAcao), onclick: () => testarTodasIntegracoes(d) }, 'Testar todas') : null), integracoesDoRobo(d)))),
      el('div', {}, acoesDoRobo(d),
        blocoRobo(null, dobraRobo('robo-diagnostico', el('span', {}, el('b', {}, 'Detalhes técnicos'), el('span', { class: 'det' }, ' · ', el('span', { id: 'robo-resumo-tec' }, resumoAparelho()))), diagnosticoRobo(d),
          d.dia?.assistente?.versao?.commit ? el('p', {}, 'Versão no ar: ' + d.dia.assistente.versao.commit) : null)),
        blocoRobo(null, dobraRobo('robo-leituras', 'Quando os dados foram lidos', leiturasDoPainel(d))))));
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

// ----- Ajustes -----
const AVISOS_A_MOSTRAR = 3;
function toggleRobo(a, rota, rotulo) {
  return botao('', { chave: a.chave, ligado: !a.ligado }, { rota, classe: 'toggle' + (a.ligado ? ' on' : ''), rotuloLongo: rotulo || maiuscula(a.nome), aoDar: fecharJanelaRobo, extra: { role: 'switch', 'aria-checked': String(a.ligado) } });
}
function janelaAvisos() {
  abrirJanelaRobo(() => {
    const d = D || {}, avisos = d.avisos || [], chat = d.opcoes || [];
    const ligados = avisos.filter((a) => a.ligado).length, ligadosChat = chat.filter((a) => a.ligado).length;
    const linha = (a, rota, nomes) => el('div', { class: 'trow' }, el('span', {}, (nomes?.[a.chave] || [maiuscula(a.nome)])[0]), toggleRobo(a, rota, (nomes?.[a.chave] || [maiuscula(a.nome)])[0]));
    return { titulo: 'Avisos', sub: ligados + ' de ' + avisos.length + ' avisos ligados · ' + ligadosChat + ' de ' + chat.length + ' mensagens no chat',
      corpo: [el('div', { class: 'linha-acoes' }, el('span', { class: 'cap' }, 'Avisos que você recebe'),
        el('span', {}, botao('Ligar todos', { chave: 'todos', ligado: true }, { rota: '/api/avisos', aoDar: fecharJanelaRobo, classe: 'link' }), ' ',
          botao('Desligar todos', { chave: 'todos', ligado: false }, { rota: '/api/avisos', aoDar: fecharJanelaRobo, classe: 'link', pergunta: 'Desligar todos os avisos?' }))),
      el('div', {}, avisos.map((a) => linha(a, '/api/avisos'))),
      d.dia?.assistente ? linhaAjuste('Respostas no WhatsApp', null, botao(d.dia.assistente.whatsapp ? 'Desligar' : 'Ligar', { acao: d.dia.assistente.whatsapp ? 'avisosDesligar' : 'avisosLigar' }, { aoDar: fecharJanelaRobo })) : null,
      chat.length ? [el('div', { class: 'cap' }, 'Mensagens no chat'), el('div', {}, chat.map((a) => linha(a, '/api/opcoes', NOMES_CHAT)))] : null,
      !avisos.length && !chat.length ? vazio('Nenhuma preferência disponível.') : null,
      el('p', { class: 'note' }, 'Os lembretes que você pede sempre chegam.')] };
  });
}
function janelaAcompanha() {
  abrirJanelaRobo(() => {
    const s = D?.dia?.assistente, itens = s?.acompanhamentos || [];
    const horaSP2 = (em) => (em ? new Date(em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
    return { titulo: 'O que ele acompanha', sub: itens.length ? quantidade(itens.length, 'assunto', 'assuntos') + ' · ele avisa quando algo muda' : 'nada em acompanhamento',
      corpo: [itens.length ? el('div', { class: 'block sem-margem' }, itens.map((x) => el('div', { class: 'row' }, el('div', { class: 'l' }, el('div', { class: 'name' }, x.assunto),
        el('div', { class: 'meta' }, ({ pendente: 'ainda não ativo', sem_fonte: 'sem fonte', indisponivel: 'fonte fora do ar', pausado: 'pausado', ativo: 'ativo' }[x.estado] || x.estado) + (x.motivo ? ' (' + x.motivo + ')' : '') + (x.novidade ? ' · ' + x.novidade : '')),
        el('div', { class: 'meta' }, [x.ultimaVerificacao ? 'última leitura ' + horaSP2(x.ultimaVerificacao.em) : '', x.proximaEm ? 'próxima ' + horaSP2(x.proximaEm) : ''].filter(Boolean).join(' · '))),
        x.estado === 'pausado' ? botao('Retomar', { acao: 'acompanhamentoRetomar', id: x.id }, { classe: 'btn sm', aoDar: fecharJanelaRobo }) : botao('Pausar', { acao: 'acompanhamentoPausar', id: x.id }, { classe: 'btn sm', aoDar: fecharJanelaRobo }),
        menuMaisRobo('Mais ações', botao('Encerrar', { acao: 'acompanhamentoEncerrar', id: x.id }, { classe: 'menu-item red', pergunta: 'Encerrar o acompanhamento "' + x.assunto + '"?', aoDar: fecharJanelaRobo }))))) : vazio('Nenhum assunto em acompanhamento.'),
      el('p', { class: 'note' }, 'Para acompanhar algo novo, peça no WhatsApp: "acompanha o preço do arroz".')] };
  });
}
function janelaLembra() {
  if (!painelMemoria) carregarMemoria().then(pintarJanelaRobo);
  abrirJanelaRobo(() => {
    const m = painelMemoria;
    if (!m) return { titulo: 'O que ele lembra', corpo: el('p', { role: 'status' }, 'Carregando preferências…') };
    if (m.erro && !m.itens) return { titulo: 'O que ele lembra', corpo: [vazio('Não consegui ler as preferências.'), el('button', { type: 'button', class: 'btn', onclick: () => carregarMemoria().then(pintarJanelaRobo) }, 'Tentar novamente')] };
    if (!m.disponivel) return { titulo: 'O que ele lembra', corpo: vazio('A memória está indisponível agora. Confira PONTE_SENHA no S20.') };
    const canais = { painel: 'Chat do painel', avisos: 'WhatsApp privado', meu: 'Grupo Meu' }, tipos = m.tipos || { preferencia: 'Preferência' };
    const formulario = (i) => {
      const chave = 'lembra-' + (i?.id || 'nova');
      const texto = campo(chave + '-texto', 'textarea', { maxlength: 420, rows: 3, required: true, placeholder: 'Ex.: prefiro respostas curtas' });
      if (!rascunhos.has(texto.dataset.foco)) texto.value = i?.texto || '';
      const escolhas = Object.entries(canais).map(([canal, nome]) => {
        const caixa = campo(chave + '-canal-' + canal, 'input', { type: 'checkbox', checked: (i?.canais || ['painel']).includes(canal) });
        return { canal, caixa, no: el('label', { class: 'opcao' }, caixa, ' ' + nome) };
      });
      const tipo = campo(chave + '-tipo', 'select'); tipo.append(...Object.entries(tipos).map(([value, label]) => el('option', { value }, label))); tipo.value = rascunhos.get(tipo.dataset.foco) ?? i?.tipo ?? 'preferencia';
      const projeto = campo(chave + '-projeto', 'input', { maxlength: 60, placeholder: 'Nome que aparece no pedido' }); if (!rascunhos.has(projeto.dataset.foco)) projeto.value = i?.projeto || '';
      const expira = campo(chave + '-expira', 'input', { type: 'date' }); if (!rascunhos.has(expira.dataset.foco)) expira.value = i?.expira || '';
      const confianca = campo(chave + '-confianca', 'select'); confianca.append(el('option', { value: 'confirmada' }, 'Confirmado'), el('option', { value: 'hipotese' }, 'Hipótese')); confianca.value = rascunhos.get(confianca.dataset.foco) ?? i?.confianca ?? 'confirmada';
      const tags = campo(chave + '-tags', 'input', { maxlength: 180, placeholder: 'relatórios trabalho' }); if (!rascunhos.has(tags.dataset.foco)) tags.value = i?.tags?.join(' ') || '';
      const perfil = campo(chave + '-perfil', 'select'); perfil.append(el('option', { value: '' }, 'Preferência geral'), ...(m.perfis || []).map((nome) => el('option', { value: nome }, nome))); perfil.value = rascunhos.get(perfil.dataset.foco) ?? i?.perfil ?? '';
      const campos = [texto, tags, perfil, tipo, projeto, expira, confianca, ...escolhas.map(({ caixa }) => caixa)];
      const palavras = () => tags.value.trim() || (texto.value.toLowerCase().match(/\p{L}{4,}/gu) || []).slice(0, 6).join(' ');
      return el('div', { class: 'form-robo' }, el('div', { class: 'fld' }, el('label', {}, 'O que lembrar', texto)),
        el('div', { class: 'fld' }, el('span', { class: 'rotulo' }, 'Onde usar'), el('div', { class: 'opcoes' }, escolhas.map(({ no }) => no))),
        dobra(chave + '-avancado', 'Avançado · tipo, validade e palavras do pedido', el('div', { class: 'campos' }, el('label', {}, 'Tipo', tipo), el('label', {}, 'Projeto (quando se aplicar)', projeto), el('label', {}, 'Confiança', confianca), el('label', {}, 'Válido até', expira)),
          el('label', {}, 'Palavras que aparecem no pedido (se vazio, uso as do texto)', tags), el('label', {}, 'Perfil', perfil)),
        el('div', { class: 'btns' }, botao(i ? 'Guardar mudança' : 'Guardar', () => texto.reportValidity() && palavras() ? {
          acao: 'salvar', tipo: tipo.value, projeto: projeto.value, confianca: confianca.value, expira: expira.value, id: i?.id, revisao: i?.revisao, texto: texto.value, tags: palavras(), perfil: perfil.value,
          canais: escolhas.filter(({ caixa }) => caixa.checked).map(({ canal }) => canal) } : null, { rota: '/api/memoria', classe: 'btn p', chave: chave + '-salvar', aoDar: () => { limparCampos(...campos); fecharJanelaRobo(); } }),
        i ? botao('Remover', { acao: 'apagar', id: i.id, revisao: i.revisao }, { rota: '/api/memoria', classe: 'btn danger', pergunta: 'Remover este registro?', aoDar: () => { limparCampos(...campos); fecharJanelaRobo(); } }) : null));
    };
    return { titulo: 'O que ele lembra', sub: 'preferências e decisões que ele usa ao responder',
      corpo: [m.erro ? el('p', { class: 'info' }, 'Exibindo a última leitura.') : null,
        !m.itens.length ? el('p', { class: 'info' }, 'Nada guardado ainda. Exemplo do que guardar: "prefiro respostas curtas".') : null,
        formulario(null),
        m.itens.length ? el('div', { class: 'block sem-margem' }, m.itens.map((i) => el('div', { class: 'item-memoria' }, el('div', { class: 'row' }, el('div', { class: 'l' }, el('div', { class: 'name quebra' }, i.texto),
          el('div', { class: 'meta' }, [tipos[i.tipo] || 'Preferência', i.vencida ? 'validade vencida' : i.confianca === 'hipotese' ? 'hipótese' : '', i.projeto, i.expira ? 'validade ' + i.expira.split('-').reverse().join('/') : ''].filter(Boolean).join(' · '))),
          ), dobra('lembra-editar-' + i.id, 'Editar ou remover', formulario(i))))) : null] };
  });
}
function formularioSenha(aoTrocar) {
  const atual = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const nova = el('input', { type: 'password', autocomplete: 'new-password', minlength: '10', required: true });
  const confirma = el('input', { type: 'password', autocomplete: 'new-password', minlength: '10', required: true });
  const erro = el('p', { class: 'erro', role: 'alert', hidden: true });
  const codigo = exigeSegundoFator ? el('input', { type: 'text', autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: '6', required: true }) : null;
  const enviar = el('button', { class: 'btn p full', type: 'submit' }, 'Trocar senha');
  return el('form', { class: 'form-robo', onsubmit: async (ev) => {
    ev.preventDefault();
    erro.hidden = true;
    if (nova.value.length < 10) { erro.textContent = 'A nova senha precisa ter pelo menos 10 caracteres.'; erro.hidden = false; return; }
    if (nova.value !== confirma.value) { erro.textContent = 'As senhas novas não conferem.'; erro.hidden = false; return; }
    if (emAcao) return;
    aoProcessar(true); enviar.disabled = true; enviar.textContent = 'Salvando…';
    try {
      const r = await api('/api/senha', { atual: atual.value, nova: nova.value, ...(codigo ? { codigo: codigo.value } : {}) });
      limparCampos(atual, nova, confirma, ...(codigo ? [codigo] : []));
      avisar(r.texto || 'Senha alterada.');
      if (aoTrocar) aoTrocar();
    } catch (e) {
      if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else { erro.textContent = e.status ? e.message : 'Sem conexão com o robô. Tente novamente.'; erro.hidden = false; }
    } finally { enviar.disabled = false; enviar.textContent = 'Trocar senha'; aoProcessar(false); }
  } }, el('div', { class: 'fld' }, el('label', {}, 'Senha atual', atual)), el('div', { class: 'fld' }, el('label', {}, 'Nova senha · mínimo de 10 caracteres', nova)),
  el('div', { class: 'fld' }, el('label', {}, 'Repita a nova senha', confirma)), codigo ? el('div', { class: 'fld' }, el('label', {}, 'Código do autenticador', codigo)) : null,
  el('p', { class: 'info' }, 'As outras sessões abertas do painel serão encerradas.'), enviar, erro);
}
const janelaSenha = () => abrirJanelaRobo(() => ({ titulo: 'Trocar senha', sub: 'senha de acesso ao painel', corpo: formularioSenha(fecharJanelaRobo) }));
async function desligarAcessoExterno() {
  if (!confirm(acentuar('Desligar o acesso de fora?\n\nO robô continua funcionando. Depois só dá para religar no celular do robô (S20).'))) return;
  try {
    await api('/api/acesso-remoto/desligar', {}); acessoRemotoAtivo = false; abrirLogin();
    raiz.replaceChildren(el('main', { class: 'entrada' }, el('div', { class: 'cartao' }, el('h1', {}, 'Acesso externo desligado'), el('p', {}, 'O robô continua funcionando. Para reativar, use o painel local no S20.'))));
  } catch (e) { avisar('Não consegui confirmar o desligamento. Pare o túnel no S20.', true); }
}
const linhaLojasRobo = () => linhaRobo({ nome: 'O que cada loja permite', meta: 'preço, cupom, frete e pedidos de cada uma', abre: mostrarLojasRobo, foco: 'ajuste-lojas' });
function horariosDeLeitura(a) {
  const h = a?.horariosApps;
  if (!h) return null;
  const grupos = [['mercados', 'Mercados', 'horário de Brasília'], ['lojas', 'Lojas', 'Shopee, Mercado Livre…']];
  const atual = (g) => rascunhos.get('horarios-' + g) ?? (h[g] || []).join(',');
  const lista = (g) => atual(g).split(',').filter(Boolean).sort();
  const mudou = grupos.some(([g]) => lista(g).join(',') !== (h[g] || []).slice().sort().join(','));
  const guardar = (g, itens) => { rascunhos.set('horarios-' + g, [...new Set(itens)].sort().join(',')); redesenharRobo(); };
  return blocoRobo('Leitura dos apps', grupos.map(([g, nome, meta]) => {
    const novo = el('input', { type: 'time', class: 'hora-nova', hidden: true, 'aria-label': 'Acrescentar horário de ' + nome.toLowerCase(), 'data-foco': 'horario-novo-' + g, onchange: (ev) => { if (ev.target.value) guardar(g, [...lista(g), ev.target.value]); } });
    const mais = el('button', { type: 'button', class: 'hora', 'aria-label': 'Acrescentar horário de ' + nome.toLowerCase(), 'data-foco': 'horario-mais-' + g, onclick: () => { mais.hidden = true; novo.hidden = false; novo.focus(); } }, '+');
    return el('div', { class: 'row linha-horas' }, el('div', { class: 'l' }, el('div', { class: 'name' }, nome), el('div', { class: 'meta' }, meta)),
      el('span', { class: 'chips horas' }, lista(g).map((x) => el('button', { type: 'button', class: 'hora', 'aria-label': 'Tirar ' + x, 'data-foco': 'horario-' + g + '-' + x, onclick: () => guardar(g, lista(g).filter((y) => y !== x)) }, x + ' ✕')), mais, novo));
  }), linhaLojasRobo(), mudou ? el('div', { class: 'row fim' }, el('span', { class: 'meta' }, 'Horários mudados, ainda não salvos'), el('button', { type: 'button', class: 'btn p sm', 'data-foco': 'horarios-salvar', onclick: () => salvarHorariosLeitura(a) }, 'Salvar horários')) : null);
}
async function salvarHorariosLeitura(a) {
  const h = a?.horariosApps || {};
  for (const g of ['mercados', 'lojas']) {
    const novo = rascunhos.get('horarios-' + g);
    if (novo == null || novo === (h[g] || []).slice().sort().join(',')) continue;
    if (!novo) { avisar('Deixe pelo menos um horário em ' + g + '.', true); return false; }
    const ok = await enviarRobo('/api/acao', { acao: 'appsHorarios', grupo: g, horarios: novo.split(',').join(', ') }, { aoDar: () => rascunhos.delete('horarios-' + g) });
    if (!ok) return false;
  }
  return true;
}
async function mostrarLojasRobo() {
  await carregarCompras();
  if (telaDoRobo() !== 'ajustes' || !csrf) return;
  const lojas = painelCompras.dados?.capacidade || [];
  abrirJanelaRobo(() => ({ titulo: 'O que cada loja permite', corpo: lojas.length ? lojas.map(l =>
    blocoRobo(l.nome, (l.matriz || []).map(m => linhaAjuste(m.nome, textoSimples(String(m.estado || '')), null)))) : vazio('Não consegui ler as lojas agora.') }));
}
function desenharRoboAjustes(d, apelido = '') {
  abrirBlocoPeloApelido('robo-memoria', ['memoria'], apelido);
  if (!painelMemoria && csrf) carregarMemoria();
  if (csrf && typeof carregarAgenda === 'function' && !agendaPainel.silencio && !agendaPainel.erro) carregarAgenda().then(redesenharRobo);
  const a = d.dia?.assistente, cfg = a?.config || {}, ia = a?.ia || {}, avisos = d.avisos || [], chat = d.opcoes || [];
  const cfgAcao = (campoCfg) => (valor) => ({ acao: 'assistenteConfig', campo: campoCfg, valor });
  const todos = avisos.length + chat.length, ligados = [...avisos, ...chat].filter((x) => x.ligado).length;
  const sil = agendaPainel.silencio, memoria = painelMemoria;
  const teto = cfg.tetoCustoDiaUsd ?? ia.tetoCustoDia ?? 0;
  const guardados = (memoria?.itens || []).length;
  const acompanhados = a?.acompanhamentos || [];
  const temaAtual = temaSalvo();
  const seg = el('span', { class: 'seg', role: 'group', 'aria-label': 'Tema' }, TEMAS.slice().sort((x, y) => ['claro', 'escuro', 'auto'].indexOf(x[0]) - ['claro', 'escuro', 'auto'].indexOf(y[0])).map(([k, nome]) =>
    el('button', { type: 'button', 'aria-pressed': String(k === temaAtual), 'data-foco': 'tema-' + k, onclick: (ev) => { aplicarTema(k); for (const b of ev.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget)); } }, nome)));
  const [de, ate] = [sil?.de || '22:00', sil?.ate || '07:00'];
  const botaoSilencio = sil ? botao('', sil.ligado ? { acao: 'agendaSilencio', revisao: sil.revisao, ligado: false } : { acao: 'agendaSilencio', revisao: sil.revisao, ligado: true, de, ate }, { rota: '/api/agenda', classe: 'toggle' + (sil.ligado ? ' on' : ''), rotuloLongo: 'Horário de silêncio', extra: { role: 'switch', 'aria-checked': String(!!sil.ligado) } }) : null;
  const inicio = sil ? campo('ajuste-silencio-de', 'input', { type: 'time', required: true, 'aria-label': 'Início do silêncio' }) : null, fim = sil ? campo('ajuste-silencio-ate', 'input', { type: 'time', required: true, 'aria-label': 'Fim do silêncio' }) : null;
  if (sil) { if (!rascunhos.has('ajuste-silencio-de')) inicio.value = de; if (!rascunhos.has('ajuste-silencio-ate')) fim.value = ate; }
  return el('div', { class: 'robo-tela robo-ajustes' }, el('div', { class: 'cols' },
    el('div', {},
      blocoRobo('Assistente', a ? [
        linhaAjuste('Limite de IA por conversa', null, seletorRobo('limite-ia', 'Limite de IA por conversa', String(cfg.orcamentoIaPorCanal || 0), [['0', 'Sem limite'], ['10', '10 por dia'], ['20', '20 por dia'], ['50', '50 por dia']], cfgAcao('orcamentoIaPorCanal'))),
        linhaAjuste('Modelo', 'o econômico custa menos e responde mais rápido', seletorRobo('modelo', 'Modelo econômico', String(cfg.modeloEconomico || ''), [['haiku', 'Econômico (haiku)'], ['sonnet', 'Sonnet']], cfgAcao('modeloEconomico'))),
        linhaAjuste('Teto de gasto com IA', null, seletorRobo('teto', 'Teto de gasto com IA', String(teto), [['0', 'Sem teto'], ['2', 'US$ 2 por dia'], ['5', 'US$ 5 por dia']], cfgAcao('tetoCustoDiaUsd'))),
      ] : el('div', { class: 'empty' }, 'Os ajustes do assistente não puderam ser lidos agora.'),
      linhaRobo({ nome: 'O que ele lembra', meta: memoria?.disponivel === false ? 'memória indisponível' : guardados ? 'preferências e decisões · ' + quantidade(guardados, 'guardada', 'guardadas') : 'preferências e decisões · nada guardado ainda', abre: janelaLembra, foco: 'ajuste-lembra' }),
      a ? linhaRobo({ nome: 'O que ele acompanha', meta: acompanhados.length ? acompanhados.slice(0, 2).map((x) => x.assunto).join(' e ') + (acompanhados.length > 2 ? ' e mais ' + (acompanhados.length - 2) : '') : 'nada em acompanhamento', selo: el('span', { class: 'val' }, String(acompanhados.length)), abre: janelaAcompanha, foco: 'ajuste-acompanha', seta: true }) : null,
      a ? linhaAjuste('Conversa guardada', a.conversa?.turnos ? 'as ' + quantidade(a.conversa.turnos, 'mensagem mais recente', 'mensagens mais recentes') : 'vazia',
        botao('Limpar', { acao: 'limparConversaBalcao' }, { classe: 'btn sm', pergunta: 'Limpar a conversa guardada do balcão?\n\nO assistente deixa de lembrar o que vocês acabaram de conversar.' })) : null),
      apelido === 'memoria' ? dobraRobo('robo-memoria', 'Memória', abaMemoria()) : null,
      horariosDeLeitura(a), a && !a.horariosApps ? blocoRobo(null, linhaLojasRobo()) : null),
    el('div', {},
      blocoRobo(el('div', { class: 'bhead' }, el('h3', {}, 'Avisos ', el('span', { class: 'count' }, todos ? ligados + ' de ' + todos + ' ligados' : '')),
        null),
      a ? linhaAjuste('Avisos por dia', null, seletorRobo('alertas-dia', 'Avisos por dia', String(cfg.maxProativosDia || 3), [['1', '1'], ['3', '3'], ['5', '5'], ['10', '10']], cfgAcao('maxProativosDia'))) : null,
      a ? linhaAjuste('Horário dos avisos', null, seletorRobo('horario-avisos', 'Horário dos avisos automáticos', String(cfg.janelaProativa || '8-22'), [['8-22', 'Só das 8h às 22h'], ['0-24', 'A qualquer hora']], cfgAcao('janelaProativa'))) : null,
      sil ? linhaAjuste('Horário de silêncio', sil.ligado ? 'nada das ' + sil.de + ' às ' + sil.ate + (sil.ativo ? ' · ativo agora' : '') : 'desligado · quando ligado, nada das ' + de + ' às ' + ate, botaoSilencio) : null,
      sil ? el('details', { class: 'robo-dobra robo-silencio', 'data-dobra': 'ajuste-silencio', open: abertos.has('ajuste-silencio') }, el('summary', { 'data-foco': 'dobra-ajuste-silencio' }, 'Mudar o horário de silêncio'),
        el('div', { class: 'campos' }, el('label', {}, 'Início', inicio), el('label', {}, 'Fim', fim)),
        botao('Salvar horário', () => (inicio.reportValidity() && fim.reportValidity() ? { acao: 'agendaSilencio', revisao: sil.revisao, ligado: true, de: inicio.value, ate: fim.value } : null), { rota: '/api/agenda', classe: 'btn p sm', chave: 'ajuste-silencio-salvar', aoDar: () => limparCampos(inicio, fim) })) : null,
      linhaRobo({ nome: 'Escolher avisos', abre: janelaAvisos, foco: 'ajuste-avisos', meta: avisos.length ? fraseInicial(avisos.slice(0, AVISOS_A_MOSTRAR).map(x => x.nome).join(', ')) + (avisos.length > AVISOS_A_MOSTRAR ? ' e mais ' + (avisos.length - AVISOS_A_MOSTRAR) : '') : 'Mensagens no chat' })),
      blocoRobo('Conta e acesso',
        linhaAjuste('Tema', null, seg),
        linhaRobo({ nome: 'Trocar senha', abre: janelaSenha, foco: 'ajuste-senha' }),
        linhaAjuste('Acesso externo', acessoRemotoAtivo ? 'ligado · se desligar, só religa no celular do robô' : 'desligado · só dá para ligar no celular do robô', acessoRemotoAtivo ? el('button', { type: 'button', class: 'btn sm danger', 'data-foco': 'desligar-externo', onclick: desligarAcessoExterno }, 'Desligar') : null),
        linhaAjuste('Sair do painel', 'também fica no ⋯ do topo', el('button', { type: 'button', class: 'btn sm', 'data-foco': 'sair', onclick: sairDoPainel }, 'Sair'))))));
}

function abaRobo(d, parte, id, apelido) {
  const tela = TELA_DO_ROBO[APELIDOS_DESTINO.robo[parte] || parte] || 'estado';
  const nav = subsecoes('robo', subAbaPublica('robo', parte, id, apelido), SUBABAS.robo);
  nav.classList.add('casa-nav');
  return [cabecalho('Robô'), nav, tela === 'atividade' ? desenharRoboAtividade(d, apelido || parte) : tela === 'ajustes' ? desenharRoboAjustes(d, apelido || parte) : desenharRoboEstado(d, apelido || parte)];
}
