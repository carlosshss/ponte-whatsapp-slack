'use strict';
// Todo texto vindo da ponte entra por textContent (nunca innerHTML): nomes de produtos vêm da internet/OCR.
const raiz = document.getElementById('raiz'), recado = document.getElementById('recado');
let csrf = '', D = null, emAcao = false;
const ABAS = [['hoje', '☼', 'Hoje'], ['dinheiro', 'R$', 'Dinheiro'], ['casa', '⌂', 'Casa'], ['melhorias', '✧', 'Melhorias'], ['robo', '⚙︎', 'Robô']];
const DESTINOS = {
  hoje: ['atalhos'], dinheiro: ['resumo', 'contas', 'cartoes', 'gastos', 'banco'], casa: ['estoque', 'precos', 'compras'],
  melhorias: ['em-andamento', 'historico', 'novo-pedido'], robo: ['conexao', 'preferencias', 'diagnostico'],
};
function destinoAtual() {
  const [aba, parte, id] = location.hash.slice(1).split('/');
  if (!ABAS.some(([k]) => k === aba)) return ['hoje', ''];
  const pedido = aba === 'melhorias' && parte === 'historico' && /^[1-9]\d*$/.test(id || '') ? id : '';
  return [aba, DESTINOS[aba]?.includes(parte) ? parte : '', pedido];
}
const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format;
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m) => MES[Number(m.split('-')[1]) - 1];
const diaMes = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
  for (const f of filhos.flat(2)) if (f != null && f !== false) e.append(f.nodeType ? f : document.createTextNode(String(f)));
  return e;
}

async function api(caminho, corpo) {
  const opcoes = { signal: AbortSignal.timeout(15000) };
  if (corpo) Object.assign(opcoes, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': csrf }, body: JSON.stringify(corpo) });
  const r = await fetch(caminho, opcoes);
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.erro || 'Não deu certo agora.'); e.status = r.status; throw e; } return j;
}
let sumir = null;
function avisar(texto, erro = false) {
  recado.textContent = texto;
  recado.className = erro ? 'ver erro' : 'ver';
  clearTimeout(sumir);
  sumir = setTimeout(() => { recado.className = ''; recado.textContent = ''; }, erro ? 10000 : 5000);
}
const icone = (s) => el('span', { class: 'simbolo', 'aria-hidden': 'true' }, s);
function atalho(destino, texto, classe = 'bt') {
  return el('a', { href: '#' + destino, class: classe, onclick: (e) => {
    if (location.hash === '#' + destino && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      desenhar({ navegar: true });
    }
  } }, texto);
}
function linkExterno(link, texto, classe) {
  try {
    const url = new URL(link);
    if (['http:', 'https:'].includes(url.protocol)) return el('a', { class: classe, href: url.href, target: '_blank', rel: 'noopener noreferrer' }, texto);
  } catch { /* link indisponível */ }
  return null;
}

function aoProcessar(ocupado) {
  emAcao = ocupado;
  for (const b of document.querySelectorAll('[data-acao]')) b.setAttribute('aria-disabled', String(ocupado));
}

/** Botão que manda um pedido, mostra o que aconteceu e atualiza a tela. */
function botao(rotulo, corpo, { classe = '', rota = '/api/acao', pergunta = '', depois = '', rotuloLongo = '', aoDar = null, chave = '', extra = {} } = {}) {
  const foco = typeof corpo === 'function' ? chave : rota + JSON.stringify(corpo);
  const b = el('button', { class: classe, type: 'button', 'aria-label': rotuloLongo || null, ...extra,
    'data-acao': true, 'data-foco': foco || null, 'aria-disabled': String(emAcao), onclick: async () => {
    if (emAcao) return;
    const c = typeof corpo === 'function' ? corpo() : corpo;
    if (!c || (pergunta && !confirm(pergunta))) return;
    const origem = location.hash;
    aoProcessar(true);
    b.textContent = 'Aguarde…';
    try {
      await buscaAtual;
      if (!csrf) return;
      const r = await api(rota, c);
      if (aoDar) aoDar();
      avisar(r.texto || (rota === '/api/reiniciar' ? 'Reiniciando. Volte em uns 2 minutos.' : 'Feito.'));
      if (depois && location.hash === origem) location.hash = depois;
      await carregar();
    } catch (e) {
      if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else avisar(e.status ? e.message : 'A conexão caiu. Atualize para conferir se a ação foi registrada.', true);
    } finally {
      if (b.isConnected) b.textContent = rotulo;
      aoProcessar(false);
    }
  } }, rotulo);
  return b;
}
const abertos = new Set();
function dobra(chave, titulo, ...conteudo) {
  const d = el('details', { open: abertos.has(chave), 'data-dobra': chave },
    el('summary', { 'data-foco': 'dobra-' + chave }, titulo), ...conteudo);
  return d;
}
const lista = (itens) => el('div', { class: 'lista' }, itens);
const vazio = (t) => el('p', { class: 'suave' }, t);

const rascunhos = new Map();
function campo(chave, tag, atributos = {}) {
  const c = el(tag, { ...atributos, 'data-foco': chave });
  const checkbox = atributos.type === 'checkbox';
  const prop = checkbox ? 'checked' : 'value';
  c[prop] = rascunhos.get(chave) ?? (checkbox ? !!atributos.checked : '');
  c.addEventListener(checkbox ? 'change' : 'input', () => rascunhos.set(chave, c[prop]));
  return c;
}
function limparCampos(...campos) {
  for (const c of campos) { rascunhos.delete(c.dataset.foco); c.value = ''; }
}
const secao = (id, titulo, ...itens) => el('section', { class: 'secao', id, 'aria-labelledby': id + '-titulo' },
  el('h2', { id: id + '-titulo', tabindex: '-1' }, titulo), ...itens);
const cabecalho = (titulo, detalhe) => el('div', { class: 'titulo-pagina' }, el('h1', { tabindex: '-1' }, titulo), detalhe ? el('p', { class: 'suave' }, detalhe) : null);

function telaLogin(semSenha, msg) {
  const senha = el('input', { type: 'password', name: 'senha', autocomplete: 'current-password', required: true });
  const entrar = el('button', { class: 'on', type: 'submit', disabled: semSenha }, 'Entrar');
  const erro = el('p', { class: 'erro', role: 'alert', hidden: !msg }, msg);
  raiz.replaceChildren(el('main', { class: 'entrada' }, el('div', { class: 'entrar cartao' }, marcaPainel(),
    el('h1', {}, 'Entrar no painel'),
    semSenha ? el('p', { class: 'erro' }, 'A senha do painel ainda não foi definida.') : null,
    el('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      if (entrar.disabled) return;
      entrar.disabled = true;
      entrar.textContent = 'Entrando…';
      erro.hidden = true;
      try {
        await api('/api/login', { senha: senha.value });
        senha.value = '';
        await iniciar();
      } catch (e) {
        erro.textContent = e.status ? e.message : 'Sem conexão com o robô. Tente novamente.';
        erro.hidden = false;
        senha.focus();
        senha.select();
      } finally {
        entrar.disabled = false;
        entrar.textContent = 'Entrar';
      }
    } }, el('label', {}, 'Senha do painel', senha), entrar, erro))));
  if (msg) senha.focus();
}

// ---------- Hoje ----------
function abaHoje(d) {
  const n = d.hoje.length;
  const agora = new Date();
  const data = maiuscula(agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
  const atencao = el('div', { class: 'resumo-hoje' }, el('div', {},
    el('p', { class: 'legenda' }, 'Visão geral'),
    el('p', { class: 'chamada' }, n ? (n === 1 ? '1 pendência' : n + ' pendências') : 'Tudo em dia'),
    el('p', {}, n ? 'Veja abaixo o que precisa de você.' : 'Nenhuma pendência para resolver agora.')),
  el('span', { class: 'resumo-icone', 'aria-hidden': 'true' }, n ? '☼' : '✓'));
  const destino = (a) => {
    if (a.aba === 'dinheiro') return a.rotulo === 'Responder' ? 'dinheiro/gastos' : 'dinheiro/contas';
    if (a.aba === 'robo') return 'robo/conexao';
    if (a.aba === 'casa') return 'casa/precos';
    if (a.aba === 'melhorias') return 'melhorias/em-andamento';
    return a.aba;
  };
  const acaoDe = (a, i) => {
    const classe = i ? 'bt' : 'bt on';
    if (a.link) return linkExterno(a.link, a.rotulo, classe) || atalho('casa/precos', 'Ver preços');
    if (a.aba) return atalho(destino(a), a.rotulo, classe);
    return botao(a.rotulo, a.corpo, { classe: i ? '' : 'on', depois: a.depois === 'casa' ? 'casa/precos' : a.depois });
  };
  const pendencias = n ? secao('pendencias', 'Para resolver', lista(d.hoje.map((p) =>
    el('article', { class: 'item pend' }, el('span', { class: 'ic', 'aria-hidden': 'true' }, p.icone),
      el('div', { class: 'corpo' }, el('h3', { class: 'nome' }, p.titulo), p.texto ? el('p', { class: 'suave' }, p.texto) : null,
        p.acoes.length ? el('div', { class: 'botoes' }, p.acoes.map(acaoDe)) : null))))) : null;
  const atalhos = [
    ['dinheiro/contas', 'R$', 'Contas do mês'],
    ['casa/estoque', '⌂', 'Estoque da casa'],
    ['casa/precos', '↘', 'Preços acompanhados'],
    ['melhorias/novo-pedido', '✧', 'Pedir uma melhoria'],
  ];
  const inicioDia = new Date(agora), limite = new Date(agora);
  inicioDia.setHours(0, 0, 0, 0);
  limite.setHours(0, 0, 0, 0);
  limite.setDate(limite.getDate() + 8);
  const prox = [...d.compromissos.map((c) => ({ q: new Date(c.quando), t: c.texto, l: c.local, h: true })),
    ...((d.dia && d.dia.contas && d.dia.contas.aPagar) || []).map((c) => ({ q: new Date(c.data + 'T12:00:00'), t: c.nome + ' · ' + reais(c.valor) }))]
    .filter((x) => x.q >= (x.h ? agora.getTime() - 3600000 : inicioDia.getTime()) && x.q < limite).sort((a, b) => a.q - b.q);
  const agenda = prox.length ? lista(prox.map((x) => el('div', { class: 'item compromisso' },
    el('time', { class: 'calendario', datetime: x.q.toISOString(), 'aria-label': x.q.toLocaleDateString('pt-BR') },
      el('strong', {}, String(x.q.getDate()).padStart(2, '0')), x.q.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')),
    el('div', {}, el('div', { class: 'nome' }, x.t), x.h ? el('div', { class: 'suave' },
      [x.q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), x.l].filter(Boolean).join(' · ')) : null))))
    : el('div', { class: 'cartao' }, vazio('Nenhum compromisso ou conta a vencer no período.'));
  return [cabecalho('Hoje', data), el('div', { class: 'grade-hoje' },
    el('div', {}, atencao, atalho('hoje/atalhos', 'Ir para os atalhos ↓', 'salto-atalhos'), pendencias),
    el('div', {}, secao('atalhos', 'Acesso rápido', el('div', { class: 'lista atalhos' }, atalhos.map(([href, marca, titulo]) =>
      atalho(href, [icone(marca), el('span', {}, titulo), el('span', { class: 'seta', 'aria-hidden': 'true' }, '›')], 'atalho')))),
    secao('agenda', 'Hoje e próximos 7 dias', agenda)))];
}

// ---------- Dinheiro ----------
function formConta() {
  const n = campo('conta-nome', 'input', { name: 'nome', placeholder: 'Ex.: Luz' }), v = campo('conta-valor', 'input', { name: 'valor', inputmode: 'decimal', placeholder: '150,00' });
  const dia = campo('conta-dia', 'input', { name: 'dia', inputmode: 'numeric', placeholder: '10' }), rep = campo('conta-repete', 'input', { type: 'checkbox', name: 'rep', checked: true });
  const pegar = (tipo) => () => ({ acao: 'novaConta', tipo, nome: n.value, valor: v.value, dia: dia.value.trim(), repete: rep.checked });
  const limpar = () => limparCampos(n, v, dia);
  return el('div', { class: 'cartao' }, el('label', {}, 'Nome', n), el('div', { class: 'campos' }, el('label', {}, 'Valor', v), el('label', {}, 'Dia do mês', dia)),
    el('label', { class: 'marca' }, rep, 'Repete todo mês'),
    el('div', { class: 'botoes' }, botao('É uma conta', pegar('despesa'), { classe: 'on', aoDar: limpar }), botao('É dinheiro que entra', pegar('entrada'), { aoDar: limpar })));
}
/** Cada cartão com o que já tem na próxima fatura; as parceladas (e a casa) ficam à parte. */
function blocoCartoes(k) {
  const dm = diaMes, mesAno = (m) => m.slice(5) + '/' + m.slice(0, 4);
  const linha = (nome, valor, ...sub) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, nome), el('span', { class: 'valor' }, reais(valor))), ...sub);
  const suave = (t, cl) => el('div', { class: cl || 'suave' }, t), q = new Date(k.em);
  const compras = (c) => {
    if (!c.compras || !(c.compras.length || c.ajuste)) return null;
    const ln = (nome, valor, sub) => el('div', { class: 'linha gasto' }, el('span', {}, nome, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null), el('span', { class: 'valor' }, (valor < 0 ? '− ' : '') + reais(Math.abs(valor))));
    return dobra('cartao-' + c.nome, c.compras.length ? 'Ver ' + (c.compras.length === 1 ? 'a compra' : 'as ' + c.compras.length + ' compras') : 'Ver de onde vem',
      ...c.compras.map((x) => ln(x.nome, x.valor, dm(x.data) + (x.cat ? ' · ' + x.cat : '') + (x.valor < 0 ? ' · crédito' : ''))),
      c.ajuste ? ln(c.ajuste < 0 ? 'Abatido pelo banco, sem detalhe (pode ser pagamento adiantado)' : 'Compras que o banco ainda não detalhou', c.ajuste) : null, ln('Total', c.aVista));
  };
  const o = [el('h2', {}, 'Cartões'), el('p', { class: 'suave' }, 'O que já está na próxima fatura, sem as parceladas. Vem do banco: lido ' + (q.toDateString() === new Date().toDateString() ? 'hoje' : 'em ' + q.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })) + ' às ' + q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.'),
    lista(k.lista.map((c) => linha(c.nome, c.aVista, c.vence ? suave('Vence dia ' + dm(c.vence)) : null,
      c.fechada ? (c.fechada.falta ? suave('Fatura fechada de ' + reais(c.fechada.falta) + ', vence ' + dm(c.fechada.vence), 'aviso') : suave('Fatura de ' + dm(c.fechada.vence) + ' já paga (' + reais(c.fechada.total) + ')')) : null, compras(c))))];
  const itens = k.parcelas.map((p) => linha(p.nome, p.valor, suave('Parcela ' + p.numero + ' de ' + p.total + ' · ' + p.cartao), suave('Faltam ' + reais(p.resta) + (p.fim ? ', termina em ' + mesAno(p.fim) : ''))));
  if (k.casa) itens.unshift(linha('Casa (financiamento)', k.casa.valor, suave(k.casa.pagas + ' de ' + k.casa.total + ' parcelas pagas' + (k.casa.paga ? ' · a deste mês já foi paga' : ' · a deste mês está em aberto')), k.casa.n ? el('div', { class: 'botoes' }, botao('Paguei', { acao: 'pagar', id: k.casa.n }, { classe: 'on', rotuloLongo: 'Paguei: Casa' })) : null));
  o.push(el('h2', {}, 'Compras parceladas'), el('p', { class: 'suave' }, itens.length ? 'Parcelas deste ciclo: ' + reais(k.parceladas) + '. Compra parcelada nova entra aqui sozinha.' : 'Nenhuma agora. Compra parcelada nova entra aqui sozinha.'));
  if (itens.length) o.push(lista(itens));
  if (k.foraDaLista.length) o.push(dobra('nocartao', 'Contas que já vêm no cartão (' + k.foraDaLista.length + ')', lista(k.foraDaLista.map((n) => el('div', { class: 'item linha' }, el('span', {}, n), botao('Voltar para as contas', { acao: 'noCartao', nome: n, vai: false }, { classe: 'leve', rotuloLongo: 'Voltar ' + n + ' para as contas' }))))));
  return o;
}
// ---------- banco em gráficos ----------
let mesBanco = null;
const COR_BANCO = { nubank: 'b1', infinitepay: 'b2', pagseguro: 'b3' }; // a cor é do banco, não da posição
const corBanco = (nome) => COR_BANCO[nome.toLowerCase().replace(/[^a-z]/g, '')] || 'b4';
const curto = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(v).toLocaleString('pt-BR'));
/** Colunas por mês. Tocar numa coluna escolhe o mês mostrado embaixo. series(m) = [{ nome, cor, valor }]. */
function colunas({ titulo, nota, meses, series, empilha, topo }) {
  const ALT = 132, max = Math.max(1, ...meses.map((m) => (empilha ? series(m).reduce((s, x) => s + Math.max(0, x.valor), 0) : Math.max(...series(m).map((x) => x.valor)))));
  const nomes = new Map(meses.flatMap((m) => series(m).filter((x) => x.valor >= 1).map((x) => [x.nome, x.cor])));
  return el('figure', { class: 'grafico' }, el('figcaption', {}, el('strong', {}, titulo), nota ? el('span', { class: 'suave' }, nota) : null),
    nomes.size > 1 ? el('div', { class: 'legenda' }, [...nomes].map(([n, cor]) => el('span', {}, el('i', { class: cor }), n))) : null,
    el('div', { class: 'colunas' }, meses.map((m) => {
      const s = series(m), dica = maiuscula(nomeMes(m.mes)) + ': ' + s.filter((x) => x.valor >= 1).map((x) => x.nome + ' ' + reais(x.valor)).join(', ');
      return el('button', { type: 'button', class: 'coluna', title: dica, 'aria-label': dica, 'aria-pressed': String(m.mes === mesBanco), 'data-foco': titulo + m.mes, onclick: () => { mesBanco = m.mes; telaAtual = ''; desenhar(); } },
        topo ? el('span', { class: 'topo-coluna' }, topo(m)) : null,
        el('span', { class: empilha ? 'pilha' : 'par', style: 'height:' + ALT + 'px' }, (empilha ? [...s].reverse() : s).filter((x) => x.valor >= 1).map((x) => el('i', { class: x.cor, style: 'height:' + Math.max(2, Math.round(x.valor / max * (ALT - 4))) + 'px' }))),
        el('span', { class: 'rotulo' }, nomeMes(m.mes).slice(0, 3)));
    })));
}
function blocoBanco(b) {
  const o = [el('h2', {}, 'No banco, mês a mês')];
  if (b.carregando) return [...o, vazio('Lendo o banco…')];
  if (b.erro) return [...o, el('p', { class: 'erro' }, 'Não consegui ler o banco agora.')];
  const ms = b.meses; if (!ms.some((m) => m.mes === mesBanco)) mesBanco = ms[ms.length - 1].mes;
  const x = ms.find((m) => m.mes === mesBanco), atual = x === ms[ms.length - 1], s = x.saldo;
  const ln = (r, v, cl) => el('div', { class: 'linha ' + (cl || '') }, el('span', {}, r), el('span', { class: 'valor' }, reais(v)));
  const graf = [];
  if (ms.every((m) => m.saldo)) graf.push(colunas({ titulo: 'Saldo no fim do mês', nota: 'Em conta mais o guardado, por banco', meses: ms, empilha: true, topo: (m) => curto(m.saldo.total), series: (m) => m.saldo.bancos.map((k) => ({ nome: k.nome, cor: corBanco(k.nome), valor: k.total })) }));
  graf.push(colunas({ titulo: 'Entrou e saiu', nota: 'Sem contar o que só passou entre as suas contas', meses: ms, series: (m) => [{ nome: 'Entrou', cor: 'entrou', valor: m.entradas }, { nome: 'Saiu', cor: 'saiu', valor: m.saidas }] }));
  o.push(el('div', { class: 'cartao graficos' }, graf, el('p', { class: 'suave dica-mes' }, 'Toque em um mês para ver os números dele.')));
  const nomeM = maiuscula(nomeMes(x.mes)), det = [el('h3', {}, nomeM + (atual ? ' (até agora)' : ''))];
  if (s) det.push(el('div', { class: 'suave' }, atual ? 'Saldo hoje' : 'Saldo final do mês' + (s.guardado >= 1 ? ' (aproximado)' : '')), el('div', { class: 'g livre' }, reais(s.total)),
    ...s.bancos.filter((k) => k.total >= 0.01 || k.total < 0).map((k) => el('div', { class: 'linha-banco' }, el('div', { class: 'linha' }, el('span', {}, el('i', { class: 'ponto-banco ' + corBanco(k.nome) }), k.nome), el('span', { class: 'valor' }, reais(k.total))),
      k.guardado >= 0.01 ? el('div', { class: 'suave' }, reais(k.conta) + ' em conta e ' + reais(k.guardado) + ' guardado') : null)),
    el('p', { class: 'suave' }, 'Bancos que entram nesta conta: ' + s.bancos.map((k) => k.nome).join(', ') + '.'));
  det.push(ln('Entrou', x.entradas, 'gasto'), ln('Saiu', x.saidas, 'gasto'));
  if (Math.abs(x.guardou) >= 1) det.push(ln(x.guardou > 0 ? 'Guardou' : 'Tirou do guardado', Math.abs(x.guardou), 'gasto'));
  const barras = (t, l, chave) => {
    if (!l.length) return null; const max = Math.max(1, ...l.map((g) => g.valor));
    return el('div', { class: 'barras-mes' }, el('h3', {}, t), l.map((g) => el('div', { class: 'faixa' }, g.itens.length > 1
      ? el('details', { open: abertos.has(chave + g.nome), 'data-dobra': chave + g.nome }, el('summary', { 'data-foco': 'dobra-' + chave + g.nome }, el('span', { class: 'linha' }, el('span', {}, g.nome), el('span', { class: 'valor' }, reais(g.valor)))),
        g.itens.map((y) => el('div', { class: 'linha suave' }, el('span', {}, y.nome), el('span', {}, reais(y.valor)))))
      : ln(g.nome, g.valor), el('div', { class: 'barra', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(1, g.valor / max * 100).toFixed(1) + '%' })))));
  };
  det.push(barras('Para onde foi', x.paraOnde, 'saiu' + x.mes), barras('De onde veio', x.deOnde, 'veio' + x.mes));
  if (x.entreContas) det.push(el('p', { class: 'suave' }, 'Passou entre as suas contas e não contei: ' + reais(x.entreContas) + '.'));
  o.push(el('div', { class: 'cartao detalhe-mes', 'aria-live': 'polite' }, det));
  if (b.assinaturas.length) o.push(dobra('assin', 'Assinaturas (' + b.assinaturas.length + ')', lista(b.assinaturas.map((a) => el('div', { class: 'item linha' }, el('span', {}, a.nome), el('span', { class: 'valor' }, reais(a.valor)))))));
  return o;
}
function abaDinheiro(d) {
  const c = d.dia && d.dia.contas, o = [el('h1', {}, 'Dinheiro'), el('p', { class: 'suave' }, maiuscula(nomeMes(d.resumo.mes)))];
  if (c) {
    const k = c.cartoes, entra = c.renda && c.renda.length ? c.renda.map((x) => x.nome + ' ' + (x.nota || '')).join(' · ') : '';
    const faixa = (nome, valor, sub) => el('div', { class: 'faixa' }, el('div', { class: 'linha' }, el('span', {}, nome, sub ? el('span', { class: 'suave' }, ' · ' + sub) : null), el('span', { class: 'valor' }, reais(valor))),
      el('div', { class: 'barra', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.min(100, Math.max(valor > 0 ? 1 : 0, valor / Math.max(1, c.entradas) * 100)).toFixed(1) + '%' })));
    o.push(el('div', { class: 'cartao resumo-mes' }, el('div', { class: 'suave' }, 'Entra no mês'), el('div', { class: 'g livre' }, reais(c.entradas)), entra ? el('div', { class: 'suave' }, entra) : null,
      faixa('Contas do mês', c.despesas), k ? faixa('Cartões até agora', k.total) : null, k ? faixa('Parceladas e casa', k.parceladas) : null,
      c.podeCopiar ? null : el('div', { class: 'linha sobra' }, el('span', {}, c.saldo < 0 ? 'Vai faltar' : k ? 'Sobra depois de tudo' : 'Sobra depois das contas'), el('span', { class: 'g' }, reais(Math.abs(c.saldo))))));
  }
  const v = d.dia && d.dia.livre;
  if (v) {
    const ln = (r, x) => el('div', { class: 'linha suave' }, el('span', {}, r), el('span', {}, x));
    o.push(el('div', { class: 'cartao' }, el('div', { class: 'suave' }, v.livre < 0 ? 'Falta para cobrir tudo' : 'Livre para gastar agora'), el('div', { class: 'g livre' }, reais(Math.abs(v.livre))),
      ...v.contas.map((x) => ln('Em conta: ' + x.nome, reais(x.valor))), ln('Contas em aberto', '− ' + reais(v.abertas)), ln(v.guardados.some((x) => x.fatura) ? 'Faturas dos outros cartões e parceladas' : 'Próximas faturas e parceladas', '− ' + reais(v.cartoes)),
      ...v.guardados.map((x) => ln('Guardado em ' + x.nome + (x.fatura ? ', menos a fatura de lá (' + reais(x.valor) + ' − ' + reais(x.fatura) + ')' : ''), (x.livre < 0 ? '− ' : '') + reais(Math.abs(x.livre))))));
  }
  if (d.banco.conectado) o.push(...blocoBanco(d.banco));
  if (c) {
    const ORIGEM = { anterior: 'valor do mês passado até a conta chegar', chegou: 'a conta já chegou', fixa: 'valor fixo', semBanco: 'marcada à mão, ainda não vi no banco', banco: 'visto no banco' };
    const conta = (l, rot) => el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, l.nome), el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data) + (ORIGEM[l.origem] ? ' · ' + ORIGEM[l.origem] : ''))), botao(rot, { acao: 'pagar', id: l.n }, { classe: 'on', rotuloLongo: rot + ': ' + l.nome }));
    if (c.cartoes) o.push(...blocoCartoes(c.cartoes));
    o.push(el('h2', {}, 'Contas a pagar'));
    if (c.aPagar.length) o.push(lista(c.aPagar.map((l) => conta(l, 'Paguei'))));
    else o.push(vazio(c.podeCopiar ? 'Este mês ainda está sem contas.' : 'Nenhuma conta em aberto.'));
    if (c.podeCopiar) o.push(botao('Repetir as contas do mês passado (' + c.podeCopiar + ')', { acao: 'copiarMes' }, { classe: 'on' }));
    if (c.aReceber.length) o.push(el('h2', {}, 'A receber'), lista(c.aReceber.map((l) => conta(l, 'Recebi'))));
    if (c.proximo && c.proximo.contas.length) o.push(dobra('proximo', maiuscula(nomeMes(c.proximo.mes)) + ': ' + c.proximo.contas.length + ' contas, ' + reais(c.proximo.total),
      lista(c.proximo.contas.map((l) => el('div', { class: 'item linha' }, el('div', {}, l.nome, el('div', { class: 'suave' }, 'dia ' + diaMes(l.data) + (ORIGEM[l.origem] ? ' · ' + ORIGEM[l.origem] : ''))), el('span', { class: 'valor' }, reais(l.valor)))))));
    o.push(dobra('nova', 'Adicionar conta ou entrada', formConta()));
    const abertas = [...c.aPagar, ...c.aReceber];
    if (abertas.length) o.push(dobra('apagar', 'Apagar uma conta errada', lista(abertas.map((l) => el('div', { class: 'item linha' }, el('div', {}, l.nome, el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data))), botao('Apagar', { acao: 'apagarConta', id: l.n }, { rotuloLongo: 'Apagar: ' + l.nome, pergunta: 'Apagar ' + l.nome + ' de ' + reais(l.valor) + '? Só a deste mês.' }))))));
    if (c.cartoes && c.aPagar.length) o.push(dobra('vaicartao', 'Alguma conta vem no cartão?', lista([...new Set(c.aPagar.map((l) => l.nome))].map((n) => el('div', { class: 'item linha' }, el('span', {}, n), botao('Vem no cartão', { acao: 'noCartao', nome: n, vai: true }, { rotuloLongo: n + ' vem no cartão' }))))));
    if (c.feitas.length) {
      o.push(dobra('feitas', 'Já pagas e recebidas (' + c.feitas.length + ')', lista(c.feitas.map((l) => el('div', { class: 'item linha' },
        el('div', {}, l.nome, el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data) + (ORIGEM[l.origem] ? ' · ' + ORIGEM[l.origem] : '') + (l.previsto ? ' (previsto ' + reais(l.previsto) + ')' : ''))), botao('Desfazer', { acao: 'naoPagar', id: l.n }, { classe: 'leve', rotuloLongo: 'Desfazer: ' + l.nome }))))));
    }
  }
  const ex = (d.dia && d.dia.aExplicar) || [];
  if (ex.length) {
    o.push(el('h2', {}, 'O que foi este gasto?'), el('p', { class: 'suave' }, 'Toque na categoria. Na próxima compra na mesma loja eu já sei.'),
      lista(ex.slice(0, 1).map((g) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, g.nome), el('span', { class: 'valor' }, reais(g.valor))), el('div', { class: 'suave' }, (g.vezes > 1 ? g.vezes + ' compras, a última no dia ' : 'Dia ') + diaMes(g.dia)),
        el('div', { class: 'botoes' }, d.dia.categorias.map(([k, n]) => botao(n, { acao: g.acao, id: g.id, cat: k })), g.acao === 'explicar' ? botao('Ignorar', { acao: g.acao, id: g.id, cat: 'ignorar' }, { classe: 'leve' }) : null)))));
    if (ex.length > 1) o.push(vazio('Depois deste, ' + (ex.length === 2 ? 'falta 1.' : 'faltam ' + (ex.length - 1) + '.')));
  }
  const i = d.meses.length - 1, cats = d.porCategoria.map((s) => ({ n: s.cat, v: s.valores[i] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v), max = Math.max(1, ...cats.map((x) => x.v));
  o.push(el('h2', {}, 'Compras por tipo'), el('p', { class: 'suave' }, 'Cartão, débito e o que você anotou em ' + nomeMes(d.resumo.mes) + ': ' + reais(d.resumo.totalMes)));
  o.push(cats.length ? lista(cats.map((x) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, maiuscula(x.n)), el('span', { class: 'valor' }, reais(x.v))),
    el('div', { class: 'barra' }, el('i', { style: 'width:' + Math.max(2, Math.round(x.v / max * 100)) + '%' }))))) : vazio('Nenhum gasto anotado neste mês.'));
  const outros = [], cb = d.combustivel[i];
  if (cb && (cb.bruto || cb.devolvido)) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Combustível do seu bolso'), el('span', { class: 'valor' }, reais(cb.liquido))), cb.devolvido ? el('div', { class: 'suave' }, 'Gastou ' + reais(cb.bruto) + ' e devolveram ' + reais(cb.devolvido)) : null));
  if (c && c.casa && !c.cartoes) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Financiamento da casa'), el('span', { class: 'valor' }, c.casa.saldoDevedor == null ? '' : reais(c.casa.saldoDevedor))), el('div', { class: 'suave' }, c.casa.pagas + ' de ' + c.casa.total + ' parcelas pagas')));
  if (outros.length) o.push(el('h2', {}, 'Outros'), lista(outros));
  return o;
}

// ---------- Casa ----------
function campoNovo(chave, rotuloCampo, dica, rotulo, montar) {
  const i = campo(chave, 'input', { placeholder: dica, autocomplete: 'off' });
  const b = botao(rotulo, () => {
    if (!i.value.trim()) { i.focus(); return null; }
    return montar(i.value.trim());
  }, { classe: 'on', chave: chave + '-enviar', aoDar: () => limparCampos(i) });
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) b.click(); });
  return el('div', { class: 'cartao formulario-curto' }, el('label', {}, rotuloCampo, i), b);
}

let filtroEstoque = '';
const ESTADOS_ESTOQUE = [['tem', 'Tem', ''], ['acabando', 'Acabando', 'b'], ['acabou', 'Acabou', 'c']];
const normalizarBusca = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
const quantidade = (n, singular, plural) => n + ' ' + (n === 1 ? singular : plural);
function subsecoes(aba, atual, opcoes) {
  return el('nav', { class: 'subnav paginas', 'aria-label': 'Seções de ' + ABAS.find(([k]) => k === aba)[2] },
    opcoes.map(([parte, nome, n]) => el('a', { href: '#' + aba + '/' + parte, 'aria-current': parte === atual ? 'page' : null },
      nome, n > 0 ? el('span', { class: 'contagem' }, n) : null)));
}
function filtravel(id, dica, opcoes, linhas, classe, vazioOriginal, vazioFiltro) {
  const busca = campo(id + '-busca', 'input', { type: 'search', placeholder: dica, autocomplete: 'off', 'aria-label': dica });
  const estado = campo(id + '-filtro', 'select', { 'aria-label': 'Filtrar por situação' });
  const selecionado = rascunhos.get(id + '-filtro');
  for (const [k, nome] of opcoes) estado.append(el('option', { value: k }, nome));
  estado.value = opcoes.some(([k]) => k === selecionado) ? selecionado : '';
  const resultado = el('span', { class: 'suave', role: 'status' });
  const grupo = el('div', { class: classe }, linhas.map((l) => l.no));
  const semItens = el('p', { class: 'estado-vazio' }, linhas.length ? vazioFiltro : vazioOriginal);
  const filtrar = () => {
    const termo = normalizarBusca(busca.value).replace(/^#/, '');
    let n = 0;
    for (const l of linhas) {
      l.no.hidden = !!estado.value && estado.value !== l.tipo || !normalizarBusca(l.termo).includes(termo);
      if (!l.no.hidden) n++;
    }
    resultado.textContent = quantidade(n, 'resultado', 'resultados');
    semItens.hidden = !!n;
    grupo.hidden = !n;
  };
  busca.addEventListener('input', filtrar);
  estado.addEventListener('input', filtrar);
  filtrar();
  return [linhas.length ? el('div', { class: 'ferramentas' }, busca, estado, resultado) : null, grupo, semItens];
}
function estoqueDaCasa(estoque) {
  const novo = campoNovo('novo-item', 'Adicionar ao estoque', 'Ex.: arroz', 'Adicionar', (nome) => ({ acao: 'estoqueNovo', nome }));
  if (!estoque.length) return secao('estoque', 'Estoque', novo, el('div', { class: 'cartao' }, vazio('Sua lista está vazia.')));
  const busca = campo('busca-estoque', 'input', { type: 'search', placeholder: 'Buscar por nome', autocomplete: 'off' });
  const total = el('p', { class: 'suave', role: 'status' });
  const semItens = vazio('Nenhum item com esse filtro.');
  busca.addEventListener('input', atualizarFiltro);
  const opcoes = [['', 'Todos'], ...ESTADOS_ESTOQUE.slice(1)];
  const filtros = opcoes.map(([k, r]) =>
    el('button', { type: 'button', class: 'filtro', 'data-foco': 'filtro-' + k, onclick: () => {
      filtroEstoque = k;
      atualizarFiltro();
    } }, r));
  const linhas = estoque.map((e) => {
    const nome = maiuscula(e.nome);
    const titulo = el('h3', { class: 'nome' }, nome);
    const status = ESTADOS_ESTOQUE.find(([k]) => k === e.estado);
    const remover = botao('Remover', { acao: 'estoqueTirar', nome: e.nome }, {
      classe: 'leve', rotuloLongo: 'Remover ' + nome, pergunta: 'Tirar ' + nome + ' da lista?',
    });
    const controles = ESTADOS_ESTOQUE.map(([k, r, c]) => botao(r, { acao: 'estoque', nome: e.nome, estado: k }, {
      classe: c, extra: { 'aria-pressed': String(e.estado === k) },
    }));
    const linha = el('article', { class: 'item estoque-item' }, el('div', { class: 'linha' },
      el('div', {}, titulo, el('span', { class: 'selo ' + (status?.[2] || '') }, status?.[1] || 'Sem estado')), remover),
    el('div', { class: 'tres', role: 'group', 'aria-label': 'Estoque de ' + nome }, controles));
    return { e, linha };
  });
  function atualizarFiltro() {
    const termo = normalizarBusca(busca.value);
    let visiveis = 0;
    for (const { e, linha } of linhas) {
      const visivel = (!filtroEstoque || filtroEstoque === e.estado) && normalizarBusca(e.nome).includes(termo);
      linha.hidden = !visivel;
      if (visivel) visiveis++;
    }
    filtros.forEach((b, i) => b.setAttribute('aria-pressed', String(filtroEstoque === opcoes[i][0])));
    total.textContent = visiveis === estoque.length ? estoque.length + (estoque.length === 1 ? ' item' : ' itens') : visiveis + ' de ' + estoque.length + ' itens';
    semItens.hidden = !!visiveis;
  }
  atualizarFiltro();
  return secao('estoque', 'Estoque', novo, el('label', {}, 'Buscar no estoque', busca),
    el('div', { class: 'botoes', role: 'group', 'aria-label': 'Filtrar estoque' }, filtros),
    total, semItens, el('div', { class: 'grade-estoque' }, linhas.map(({ linha }) => linha)));
}

function abaCasa(d, parte) {
  const x = d.dia || { estoque: [], precos: [] };
  const o = [cabecalho('Casa'), subsecoes('casa', parte || 'estoque', [['estoque', 'Estoque'], ['precos', 'Preços'], ['compras', 'Compras registradas']])];
  if (parte === 'compras') return [...o, comprasRegistradas(d.maisCompra || [])];
  if (parte !== 'precos') {
    o.push(estoqueDaCasa(x.estoque));
    const be = d.bemEstar;
    if (be && (be.refeicoes || be.aguaMl)) {
      o.push(secao('bem-estar', 'Bem-estar hoje', el('div', { class: 'cartao numeros' },
        el('div', {}, el('div', { class: 'suave' }, 'Água'), el('div', { class: 'g' }, be.aguaMl + ' ml'), be.metaAguaMl ? el('div', { class: 'suave' }, 'Meta ' + be.metaAguaMl + ' ml') : null),
        el('div', {}, el('div', { class: 'suave' }, 'Calorias (estimativa)'), el('div', { class: 'g' }, be.kcal), be.metaKcal ? el('div', { class: 'suave' }, 'Meta ' + be.metaKcal) : null))));
    }
    return o;
  }
  const novo = campoNovo('novo-produto', 'Produto para acompanhar', 'Ex.: café torrado 500 g', 'Adicionar', (nome) => ({ acao: 'procurarNome', nome }));
  const filtros = [['', 'Todas'], ['oferta', 'Com oferta'], ['conferir', 'Conferir'], ['sem', 'Sem oferta melhor'], ['busca', 'Aguardando busca'], ['falhou', 'Falha na busca']];
  const itens = [...x.precos].sort((a, b) => estadoPreco(a).ordem - estadoPreco(b).ordem).map((p) => ({
    termo: p.nome, tipo: estadoPreco(p).filtro, no: cartaoPreco(p),
  }));
  return [...o, secao('precos', 'Preços acompanhados',
    x.precos.length ? el('div', { class: 'acao-secao' }, dobra('adicionar-preco', 'Acompanhar produto', novo)) : novo,
    filtravel('precos', 'Buscar produto', filtros, itens, 'grade-precos', 'Adicione um produto para procurar preços.', 'Nenhum produto corresponde a esses filtros.'))];
}

function estadoPreco(p) {
  if (p.tipo === 'barato') return { filtro: 'oferta', selo: p.origem === 'link' ? 'Chegou ao preço-alvo' : 'Abaixo do preço pago', tom: 'bom', ordem: 0 };
  if (p.tipo === 'achou') return { filtro: 'oferta', selo: 'Preço encontrado', tom: 'bom', ordem: 1 };
  if (p.tipo === 'conferir') return { filtro: 'conferir', selo: 'Conferir embalagem', tom: 'atencao', ordem: 2 };
  if (p.tipo === 'falhou') return { filtro: 'falhou', selo: 'Falha na busca', tom: 'atencao', ordem: 3 };
  if (p.tipo === 'buscando') return { filtro: 'busca', selo: 'Buscando', tom: 'info', ordem: 4 };
  if (p.tipo === 'nunca') return { filtro: 'busca', selo: 'Ainda sem busca', tom: 'neutro', ordem: 5 };
  return { filtro: 'sem', selo: p.origem === 'link' ? 'Acima do preço-alvo' : 'Sem oferta melhor', tom: 'neutro', ordem: 6 };
}
const etiqueta = (texto, tom) => el('span', { class: 'etiqueta ' + tom }, texto);
function cartaoPreco(p) {
  const s = estadoPreco(p), produto = p.origem !== 'link', chave = 'preco-' + p.origem + '-' + p.id;
  const preco = p.resultado && s.filtro === 'oferta' ? p.resultado : null;
  const resumo = preco ? preco.loja : p.tipo === 'conferir' ? 'A quantidade do anúncio pode ser diferente da sua.' : p.texto;
  const abrivel = !produto || s.filtro === 'oferta';
  const link = p.link && abrivel ? linkExterno(p.link, produto ? 'Ver oferta' : 'Abrir anúncio', s.filtro === 'oferta' ? 'bt on' : 'bt') : null;
  const conferir = produto && ['conferir', 'nada'].includes(p.tipo) && p.link
    ? linkExterno(p.link, p.tipo === 'conferir' ? 'Conferir anúncio' : 'Ver anúncio encontrado', 'bt') : null;
  const gerir = botao('Parar de acompanhar', { acao: produto ? 'pararProduto' : 'pararVigia', id: p.id },
    { classe: 'leve', pergunta: 'Parar de acompanhar ' + p.nome + '?', rotuloLongo: 'Parar de acompanhar ' + p.nome });
  return el('article', { class: 'cartao cartao-preco' },
    el('div', { class: 'cabeca-preco' }, etiqueta(s.selo, s.tom), el('h3', { class: 'nome' }, maiuscula(p.nome))),
    el('div', { class: 'leitura-preco' },
      preco ? el('p', { class: 'preco-medida' }, el('strong', {}, reais(preco.valor)), preco.unidade
        ? el('span', { class: 'suave' }, 'por ' + (preco.unidade === 'un' ? 'unidade' : preco.unidade)) : null) : null,
      resumo ? el('p', { class: 'suave' }, resumo) : null,
      p.pago ? el('p', { class: 'preco-referencia' }, p.pago) : null),
    el('div', { class: 'rodape-preco' }, el('div', { class: 'botoes' }, link,
      produto ? botao(p.tipo === 'buscando' ? 'Buscando…' : 'Procurar agora', { acao: 'procurar', id: p.id }, { extra: { disabled: p.tipo === 'buscando' } }) : null),
    dobra(chave, 'Detalhes', resumo !== p.texto ? el('p', { class: 'suave' }, p.texto) : null, el('div', { class: 'botoes' }, conferir, gerir))));
}

function comprasRegistradas(compras) {
  return secao('compras', 'Maiores gastos por produto', el('p', { class: 'suave' }, 'Compras registradas nos últimos 90 dias'),
    compras.length ? el('div', { class: 'lista' }, el('table', { class: 'tabela-compras' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Produto'), el('th', { scope: 'col' }, 'Registros'), el('th', { scope: 'col' }, 'Total gasto'))),
      el('tbody', {}, compras.map((m) => el('tr', {}, el('th', { scope: 'row' }, maiuscula(m.nome)), el('td', {}, m.vezes), el('td', { class: 'valor' }, reais(m.total)))))))
      : el('p', { class: 'estado-vazio' }, 'Nenhuma compra registrada nesse período.'));
}

// ---------- Melhorias ----------
function mensagensMelhoria(m) {
  const mensagens = m.historico || [];
  return mensagens.length ? el('ol', { class: 'conversa-melhoria' }, mensagens.map((h) =>
    el('li', { class: h.de === 'dono' ? 'fala-dono' : 'fala-robo' },
      el('strong', {}, h.de === 'dono' ? 'Você' : 'Robô'), el('p', { class: 'quebra' }, h.txt)))) : null;
}

function conversaMelhoria(m) {
  const conversa = mensagensMelhoria(m);
  return conversa ? dobra('conversa-' + m.id, 'Conversa (' + m.historico.length + ')', conversa) : null;
}

const ROTA_HISTORICO = '#melhorias/historico';
const ESTADOS_HISTORICO = {
  aplicada: ['Aplicada', 'bom', 'Aplicadas'],
  reiniciar: ['Aguardando reinício', 'atencao', 'Aguardando reinício'],
  descartada: ['Descartada', 'neutro', 'Descartadas'],
};
const dataHistorico = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });

function leituraHistorico(registro) {
  const { m, titulo, pedido, criadoEm, tipo } = registro;
  const [estado, tom] = ESTADOS_HISTORICO[tipo];
  const conversa = mensagensMelhoria(m);
  return el('article', { class: 'historico-leitura', 'aria-labelledby': 'historico-pedido-titulo' },
    el('header', {}, el('div', { class: 'historico-ficha' },
      titulo ? el('span', {}, 'Melhoria #' + m.id) : null, etiqueta(estado, tom)),
      el('h3', { id: 'historico-pedido-titulo', tabindex: '-1', 'data-foco': 'historico-leitura-titulo' }, titulo || 'Melhoria #' + m.id),
      criadoEm ? el('p', { class: 'suave' }, 'Pedido em ' + criadoEm) : null),
    el('div', { class: 'historico-corpo' },
      el('div', {}, el('h4', {}, 'Pedido original'), el('p', { class: 'quebra' }, pedido || 'Pedido sem descrição.')),
      m.resumo && m.resumo.trim() !== pedido ? el('div', {}, el('h4', {}, 'Resumo'), el('p', { class: 'quebra' }, m.resumo)) : null,
      conversa ? el('div', { class: 'historico-conversa' }, el('h4', {}, 'Conversa', el('span', {}, quantidade(m.historico.length, 'mensagem', 'mensagens'))), conversa) : null));
}

function historicoMelhorias(encerradas, id) {
  if (!encerradas.length && !id) return secao('historico', 'Histórico de melhorias', el('p', { class: 'estado-vazio' }, 'Nenhuma melhoria encerrada.'));
  const busca = campo('historico-busca', 'input', { type: 'search', 'aria-label': 'Buscar no histórico', placeholder: 'Assunto, #número ou trecho', autocomplete: 'off' });
  const quantidadePedidos = el('p', { class: 'suave', role: 'status' });
  const vazia = el('p', { class: 'historico-vazio', hidden: true }, 'Nenhum pedido corresponde à busca e ao filtro.');
  const detalhe = el('div', { id: 'historico-detalhe' });
  const registros = encerradas.map((m) => {
    const pedido = (m.texto || '').trim(), titulo = (m.titulo || '').trim();
    const criado = m.criado ? new Date(m.criado) : null;
    const criadoEm = criado && !Number.isNaN(criado.getTime()) ? dataHistorico.format(criado) : '';
    const tipo = m.faltaReiniciar ? 'reiniciar' : m.estado;
    const [estado, tom] = ESTADOS_HISTORICO[tipo];
    const trecho = pedido.replace(/\s+/g, ' ');
    const link = el('a', { class: 'historico-link', href: ROTA_HISTORICO + '/' + m.id, 'data-foco': 'pedido-' + m.id },
      el('span', { class: 'historico-ficha' }, el('span', {}, '#' + m.id, criadoEm ? ' · ' + criadoEm : null), etiqueta(estado, tom)),
      el('span', { class: 'historico-assunto' }, titulo || trecho || 'Pedido sem descrição'));
    const textoPesquisa = normalizarBusca([titulo, pedido, m.resumo, ...(m.historico || []).map((h) => h.txt)].join(' '));
    return { m, titulo, pedido, criadoEm, tipo, textoPesquisa, link, no: el('li', {}, link) };
  });
  const lista = el('ul', { id: 'historico-pedidos', 'aria-label': 'Pedidos encontrados' }, registros.map((r) => r.no));
  const opcoes = [['', 'Todas', registros.length], ...Object.entries(ESTADOS_HISTORICO).map(([k, valores]) =>
    [k, valores[2], registros.filter((r) => r.tipo === k).length]).filter(([, , n]) => n > 0)];
  const salvo = rascunhos.get('historico-filtro');
  let filtro = opcoes.some(([k]) => k === salvo) ? salvo : '';
  let mostrado;
  const botoes = opcoes.map(([k, nome, n]) => el('button', {
    type: 'button', class: 'filtro', 'data-foco': 'historico-filtro-' + k, onclick: () => {
      filtro = k;
      rascunhos.set('historico-filtro', k);
      lista.scrollTop = 0;
      filtrar();
    },
  }, nome, el('span', {}, n)));
  const limpar = el('button', { type: 'button', class: 'leve', 'data-foco': 'historico-limpar', onclick: () => {
    limparCampos(busca);
    filtro = '';
    rascunhos.delete('historico-filtro');
    lista.scrollTop = 0;
    filtrar();
    busca.focus();
  } }, 'Limpar filtros');
  const selecionado = registros.find((r) => String(r.m.id) === id);
  function filtrar() {
    const termo = normalizarBusca(busca.value);
    const numero = termo.match(/^#?(\d+)$/)?.[1];
    let primeiro, n = 0;
    for (const r of registros) {
      const corresponde = numero ? String(r.m.id) === numero : r.textoPesquisa.includes(termo);
      r.no.hidden = !!filtro && r.tipo !== filtro || !corresponde;
      if (!r.no.hidden) { primeiro ||= r; n++; }
    }
    const atual = selecionado || (!id && primeiro);
    for (const r of registros) {
      r.link.toggleAttribute('data-selecionado', r === atual);
      if (r === selecionado) r.link.setAttribute('aria-current', 'page');
      else r.link.removeAttribute('aria-current');
    }
    if (mostrado !== (atual || null)) {
      mostrado = atual || null;
      detalhe.replaceChildren(atual ? leituraHistorico(atual)
        : el('p', { class: 'estado-vazio', id: 'historico-pedido-titulo', tabindex: '-1' },
          id ? 'Esse pedido não está no histórico disponível.' : 'Nenhum pedido para exibir.'));
    }
    botoes.forEach((b, i) => b.setAttribute('aria-pressed', String(opcoes[i][0] === filtro)));
    quantidadePedidos.textContent = quantidade(n, 'pedido', 'pedidos');
    lista.hidden = !n;
    vazia.hidden = !!n || !registros.length;
    limpar.hidden = !busca.value && !filtro;
  }
  busca.addEventListener('input', () => { lista.scrollTop = 0; filtrar(); });
  filtrar();
  const resultados = el('div', { class: 'historico-resultados' },
    el('div', { class: 'historico-controles' }, busca,
      el('div', { class: 'historico-filtros', role: 'group', 'aria-label': 'Situação da melhoria' }, botoes),
      el('div', { class: 'historico-contagem' }, quantidadePedidos, limpar)), lista, vazia);
  const voltar = id ? el('a', { class: 'historico-voltar', href: ROTA_HISTORICO, 'data-foco': 'historico-voltar' }, '← Voltar aos pedidos') : null;
  return secao('historico', 'Histórico de melhorias', el('div', { class: 'historico-painel', 'data-pedido': id || null },
    resultados, el('div', { class: 'historico-detalhe' }, voltar, detalhe)));
}

function abaMelhorias(d, parte, id) {
  const l = d.melhorias || [], andamento = [];
  const abertas = l.filter((x) => !['aplicada', 'descartada'].includes(x.estado)).sort((a, b) => Number(b.esperaVoce) - Number(a.esperaVoce) || b.id - a.id);
  const encerradas = l.filter((x) => ['aplicada', 'descartada'].includes(x.estado)).sort((a, b) => b.id - a.id);
  const o = [cabecalho('Melhorias'), subsecoes('melhorias', parte || 'em-andamento', [
    ['em-andamento', 'Em andamento', abertas.length], ['historico', 'Histórico', encerradas.length], ['novo-pedido', 'Novo pedido'],
  ])];
  if (parte === 'historico') return [...o, historicoMelhorias(encerradas, id)];
  const mb = (rotulo, corpo, op = {}) => botao(rotulo, corpo, { rota: '/api/melhorias', ...op });
  const escrever = (chave, rotuloCampo, dica, rotulo, montar) => {
    const t = campo(chave, 'textarea', { rows: '3', placeholder: dica });
    return el('div', {}, el('label', {}, rotuloCampo, t), el('div', { class: 'botoes' }, mb(rotulo, () => {
      if (!t.value.trim()) { t.focus(); return null; }
      return montar(t.value);
    }, { classe: 'on', chave: chave + '-enviar', aoDar: () => limparCampos(t) })));
  };
  const novoPedido = secao('novo-pedido', 'Pedir uma melhoria', el('div', { class: 'cartao' },
    escrever('nova-melhoria', 'O que você gostaria de melhorar?', '', 'Enviar pedido', (t) => ({ acao: 'nova', texto: t }))));
  if (parte === 'novo-pedido') return [...o, novoPedido];
  const paradas = l.filter((x) => x.faltaReiniciar);
  if (paradas.length) andamento.push(el('div', { class: 'cartao destaque' }, el('h3', { class: 'nome' }, 'Aguardando reinício'),
    el('p', {}, quantidade(paradas.length, 'melhoria aplicada aguarda o reinício', 'melhorias aplicadas aguardam o reinício')),
    el('div', { class: 'botoes' }, atalho('melhorias/historico', 'Ver histórico'), botaoReiniciar())));
  if (!abertas.length && !paradas.length) andamento.push(el('div', { class: 'cartao' }, vazio('Nenhuma melhoria em andamento.')));
  for (const x of abertas) {
    const texto = x.estado === 'debate' ? x.resposta : x.estado === 'pronta' ? x.resumo : '', bs = [];
    if (x.estado === 'debate') bs.push(x.esperaVoce ? mb('Pode fazer', { acao: 'fazer', id: x.id }, { classe: 'on' }) : mb('Responder de novo', { acao: 'pensar', id: x.id }));
    if (x.estado === 'pronta') bs.push(x.reinicio ? mb('Começar a usar', { acao: 'aplicar e reiniciar', id: x.id }, { classe: 'on', pergunta: 'O robô vai reiniciar e fica uns 2 minutos fora do ar. Pode ser agora?' }) : mb('Começar a usar', { acao: 'aplicar', id: x.id }, { classe: 'on' }));
    if (x.estado === 'falhou') bs.push(mb('Tentar de novo', { acao: 'fazer', id: x.id }, { classe: 'on' }));
    if (x.estado !== 'fazendo') bs.push(mb('Descartar', { acao: 'descartar', id: x.id }, { pergunta: 'Descartar esta melhoria?' }));
    const titulo = x.titulo || x.texto || 'Melhoria ' + x.id;
    const longo = texto && texto.length > 320;
    andamento.push(el('article', { class: 'cartao' }, el('div', { class: 'linha' }, el('h3', { class: 'nome' }, titulo), el('span', { class: 'suave' }, '#' + x.id)),
      el('span', { class: 'selo' + (x.esperaVoce ? ' b' : '') }, x.rotulo),
      texto && !longo ? el('p', { class: 'quebra' }, texto) : null, longo ? dobra('ler' + x.id, 'Ler detalhes', el('p', { class: 'quebra' }, texto)) : null,
      bs.length ? el('div', { class: 'botoes' }, bs) : null,
      conversaMelhoria(x),
      x.estado !== 'fazendo' ? dobra('mudar' + x.id, 'Pedir um ajuste', escrever('ajuste-' + x.id, 'O que você quer mudar?', '', 'Enviar', (t) => ({ acao: 'mudar', id: x.id, texto: t }))) : null));
  }
  return [...o, secao('em-andamento', 'Melhorias em andamento', andamento)];
}
const botaoReiniciar = (classe = '') => botao('Reiniciar o robô', {}, { rota: '/api/reiniciar', classe, pergunta: 'O robô faz os testes, reinicia e fica uns 2 minutos fora do ar. Pode ser agora?' });

// ---------- Robô ----------
const NOMES_CHAT = {
  ocr: ['Texto de fotos e PDFs', 'Publica no grupo o texto extraído dos arquivos.'],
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
  return secao('preferencias', 'Preferências',
    d.opcoes.length ? el('div', {}, el('h3', {}, 'O que aparece no chat'),
      lista(d.opcoes.map((a) => preferencia(a, '/api/opcoes', NOMES_CHAT[a.chave])))) : null,
    d.avisos.length ? el('div', { class: 'grupo-preferencias' }, el('h3', {}, 'Avisos que você recebe'),
      el('p', { class: 'suave' }, 'Os lembretes que você pede sempre chegam.'),
      lista(d.avisos.map((a) => preferencia(a, '/api/avisos'))),
      dobra('avisos-em-lote', 'Configurar todos os avisos', el('div', { class: 'botoes' },
        botao('Ligar todos', { chave: 'todos', ligado: true }, { rota: '/api/avisos' }),
        botao('Desligar todos', { chave: 'todos', ligado: false }, { rota: '/api/avisos', pergunta: 'Desligar todos os avisos?' })))) : null);
}

function diagnosticoRobo(d) {
  const s = d.servidor || {}, ia = d.ias;
  const log = el('div', { class: 'cartao', id: 'registro-agente', hidden: !registro },
    registro && el('h3', {}, 'Registro de ' + (NOMES_PROCESSOS[registro.nome]?.[0] || registro.nome)),
    registro && el('pre', { class: 'log', tabindex: '0', 'aria-label': 'Conteúdo do registro' }, registro.texto));
  const verLog = (n) => el('button', { type: 'button', 'data-foco': 'registro-' + n, onclick: async () => {
    try {
      const r = await api('/api/agentes/log?nome=' + encodeURIComponent(n) + '&linhas=120');
      if (!csrf) return;
      registro = { nome: n, texto: r.texto || '(vazio)' };
      desenhar();
      const pre = document.querySelector('#registro-agente pre');
      if (pre) { pre.scrollTop = pre.scrollHeight; pre.focus(); }
    } catch (x) {
      if (x.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else avisar(x.message, true);
    }
  } }, 'Ver registro');
  const tec = (d.agentes || []).map((a) => {
    const [nome, detalhe] = NOMES_PROCESSOS[a.nome] || [a.descricao];
    return el('article', { class: 'item linha processo' },
      el('div', {}, el('h3', { class: 'nome' }, nome), detalhe ? el('p', { class: 'suave' }, detalhe) : null),
      etiqueta(a.vivo ? 'No ar' : 'Parado', a.vivo ? 'bom' : 'atencao'),
      el('div', { class: 'botoes' }, verLog(a.nome),
        a.reiniciavel ? botao('Reiniciar', { nome: a.nome }, {
          rota: '/api/agentes/reiniciar', rotuloLongo: 'Reiniciar ' + nome, classe: 'leve',
          pergunta: 'Reiniciar ' + nome + '?' + (a.aviso ? '\n\n' + a.aviso : ''),
        }) : null));
  });
  const uso = ia && ia.uso ? ia.uso.chamadas + ' chamadas de IA hoje' + (ia.uso.usd ? ' (US$ ' + Number(ia.uso.usd).toFixed(2) + ')' : '') : '';
  const sistema = [s.nome, s.plataforma, s.node && 'Node ' + s.node, s.processoMb && 'Robô usa ' + s.processoMb + ' MB', uso].filter(Boolean);
  return secao('diagnostico', 'Diagnóstico', tec.length ? lista(tec) : el('p', { class: 'estado-vazio' }, 'Nenhum processo para exibir.'),
    log, sistema.length ? dobra('sistema', 'Informações do sistema', el('ul', { class: 'suave' }, sistema.map((t) => el('li', {}, t)))) : null);
}

function abaRobo(d, parte) {
  const o = [cabecalho('Robô'), subsecoes('robo', parte || 'conexao', [['conexao', 'Visão geral'], ['preferencias', 'Preferências'], ['diagnostico', 'Diagnóstico']])];
  if (parte === 'preferencias') return [...o, preferenciasRobo(d)];
  if (parte === 'diagnostico') return [...o, diagnosticoRobo(d)];
  const s = d.servidor || {}, e = s.estacao || {}, ia = d.ias;
  const st = (n, t, classe = '') => el('div', { class: 'cartao indicador' }, el('dt', {}, n), el('dd', { class: classe }, t));
  const linhas = [st('WhatsApp', e.ok ? (e.pronto ? 'Conectado' : 'Desconectado') : 'Fora do ar', e.pronto && e.ok ? 'ok' : 'aviso')];
  if (ia) {
    const disponivel = ia.claude?.estado === 'disponivel';
    linhas.push(st('Assistente', ia.modo === 'deepseek' ? 'DeepSeek ativo' : disponivel ? 'Claude disponível' : ia.claude?.voltaAs ? 'Claude volta às ' + ia.claude.voltaAs : 'Claude indisponível',
      disponivel || ia.modo === 'deepseek' ? 'ok' : 'aviso'));
  }
  if (s.memoria?.total > 0) linhas.push(st('Memória em uso', Math.round((1 - s.memoria.livre / s.memoria.total) * 100) + '%'));
  if (s.disco) linhas.push(st('Armazenamento livre', (s.disco.livre / 1073741824).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB'));
  o.push(secao('conexao', 'Conexão e servidor', el('dl', { class: 'indicadores' }, linhas),
    dobra('manutencao', 'Manutenção', el('div', { class: 'botoes' }, botaoReiniciar(), ia ? botao(ia.modo === 'deepseek' ? 'Voltar para o Claude' : 'Usar só o DeepSeek', { modo: ia.modo === 'deepseek' ? 'auto' : 'deepseek' }, { rota: '/api/ia' }) : null))));
  o.push(el('button', { type: 'button', class: 'leve', 'data-foco': 'sair', onclick: async () => {
    try { await api('/api/sair', {}); abrirLogin(); }
    catch (e) {
      if (e.status === 401) abrirLogin();
      else avisar('Não consegui encerrar a sessão. Tente novamente.', true);
    }
  } }, 'Sair do painel'));
  return o;
}

// ---------- tela ----------
let buscaAtual = null, logo = null, ultimaLeitura = null, falhaLeitura = false, registro = null;
let telaAtual = '';
const telas = { hoje: abaHoje, dinheiro: dinheiroComAtalhos, casa: abaCasa, melhorias: abaMelhorias, robo: abaRobo };

const SECOES_DINHEIRO = [
  ['resumo', 'Visão geral'], ['contas', 'Contas'], ['cartoes', 'Cartões'], ['gastos', 'Gastos'], ['banco', 'Banco'],
];
const TITULOS_DINHEIRO = new Map([
  ['Contas a pagar', 'contas'], ['A receber', 'contas'],
  ['Cartões', 'cartoes'], ['Compras parceladas', 'cartoes'],
  ['O que foi este gasto?', 'gastos'], ['Compras por tipo', 'gastos'], ['Para onde foi o dinheiro', 'gastos'], ['Outros', 'gastos'],
  ['No banco, mês a mês', 'banco'],
]);

function visaoDinheiro(d, conteudo) {
  const agora = conteudo.find((no) => no.matches('.cartao:not(.resumo-mes)') && no.querySelector(':scope > .g.livre'));
  if (agora) {
    const valor = agora.querySelector(':scope > .g.livre');
    const detalhes = [...agora.children].slice([...agora.children].indexOf(valor) + 1);
    agora.classList.add('dinheiro-agora');
    if (detalhes.length) agora.append(dobra('dinheiro-composicao', 'Ver composição', el('div', { class: 'dinheiro-composicao' }, detalhes)));
  }
  const previsao = conteudo.find((no) => no.matches('.cartao.numeros, .cartao.resumo-mes'));
  if (previsao) previsao.prepend(el('h3', { class: 'dinheiro-previsao' }, 'Previsão do mês'));
  const contas = d.dia?.contas?.aPagar?.length || 0, gastos = d.dia?.aExplicar?.length || 0;
  const pendencias = [
    ['contas', contas, quantidade(contas, 'conta a pagar', 'contas a pagar')],
    ['gastos', gastos, quantidade(gastos, 'gasto para classificar', 'gastos para classificar')],
  ].filter(([, n]) => n > 0);
  const acoes = pendencias.length ? el('div', { class: 'dinheiro-pendencias' }, el('h3', {}, 'Para resolver'),
    el('div', { class: 'lista atalhos' }, pendencias.map(([parte, , rotulo]) =>
      atalho('dinheiro/' + parte, [icone(parte === 'contas' ? 'R$' : '?'), el('span', {}, rotulo),
        el('span', { class: 'seta', 'aria-hidden': 'true' }, '›')], 'atalho')))) : null;
  if (agora) return el('div', { class: 'dinheiro-resumo' }, el('div', { class: 'dinheiro-prioridades' }, agora, acoes),
    conteudo.filter((no) => no !== agora));
  return [
    conteudo.length ? el('div', { class: 'dinheiro-resumo' }, conteudo) : vazio('Ainda não há um resumo para este mês.'),
    acoes,
  ];
}

function dinheiroComAtalhos(d, parte) {
  // Reusa os valores, listas e ações que a aba já gera. Aqui só muda a apresentação.
  const [titulo, mes, ...corpo] = abaDinheiro(d);
  const secoes = new Map(SECOES_DINHEIRO.map(([id]) => [id, []]));
  let grupo = 'resumo';
  for (const no of corpo) {
    if (no.tagName === 'H2') {
      grupo = TITULOS_DINHEIRO.get(no.textContent) || grupo;
      secoes.get(grupo).push(el('h3', { class: 'dinheiro-subtitulo' }, [...no.childNodes]));
    } else secoes.get(grupo).push(no);
  }
  const atual = parte || 'resumo', secoesAtivas = secoes.get(atual);
  const tituloSecao = SECOES_DINHEIRO.find(([id]) => id === atual)[1];
  const conteudo = atual === 'resumo' ? visaoDinheiro(d, secoesAtivas)
    : secoesAtivas.length ? secoesAtivas : el('p', { class: 'estado-vazio' }, 'Nenhum dado disponível nesta seção.');
  return [cabecalho(titulo.textContent, mes.textContent + ' de ' + d.resumo.mes.slice(0, 4)),
    el('div', { class: 'dinheiro-painel' }, subsecoes('dinheiro', atual, SECOES_DINHEIRO), secao(atual, tituloSecao, conteudo))];
}

function marcaPainel() {
  return el('div', { class: 'marca-painel' }, el('span', { class: 'marca-icone', 'aria-hidden': 'true' }, '↔'),
    el('span', {}, 'Painel da ponte'));
}
function montarPainel() {
  const links = ABAS.map(([k, ic, titulo]) => el('a', { href: '#' + k, 'data-aba': k },
    icone(ic), el('span', {}, titulo), k === 'hoje' ? el('b', { id: 'contagem', hidden: true, 'aria-hidden': 'true' }) : null));
  const topo = el('header', { class: 'topo' }, el('div', { class: 'topo-interno' },
    marcaPainel(),
    el('div', { class: 'acoes-topo' }, el('p', { class: 'conexao', id: 'whatsapp', role: 'status' }),
      el('button', { id: 'atualizar', class: 'atualizar', type: 'button', onclick: () => {
        if (!emAcao) carregar();
      } }, icone('↻'), el('span', {}, 'Atualizar')))));
  raiz.replaceChildren(el('div', { class: 'painel' },
    el('aside', { class: 'lateral' }, marcaPainel(), el('nav', { class: 'nav-principal', 'aria-label': 'Áreas do painel' }, links)),
    el('div', { class: 'area' }, topo, el('div', { class: 'pagina' },
      el('p', { id: 'falha-leitura', class: 'destaque', role: 'status', hidden: true }),
      el('main', { id: 'conteudo' })))));
}

function atualizarCabecalho() {
  const whatsapp = document.getElementById('whatsapp');
  if (!whatsapp) return;
  const estacao = D.servidor?.estacao;
  const tipo = falhaLeitura || !estacao ? 'neutro' : !estacao.ok || !estacao.pronto ? 'atencao' : 'bom';
  const texto = falhaLeitura || !estacao ? 'Sem status recente' : !estacao.ok ? 'WhatsApp fora do ar'
    : estacao.pronto ? 'WhatsApp conectado' : 'WhatsApp desconectado';
  if (whatsapp.textContent !== texto) {
    whatsapp.className = 'conexao ' + tipo;
    whatsapp.textContent = texto;
  }
  const falha = document.getElementById('falha-leitura');
  falha.hidden = !falhaLeitura;
  if (falhaLeitura) falha.textContent = 'Não consegui atualizar. Dados de ' + ultimaLeitura.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '. Use Atualizar para tentar novamente.';
  const b = document.getElementById('atualizar');
  b.setAttribute('aria-busy', String(!!buscaAtual));
  b.lastChild.textContent = buscaAtual ? 'Atualizando…' : 'Atualizar';
  const n = D.hoje.length, contagem = document.getElementById('contagem');
  contagem.hidden = !n;
  contagem.textContent = n;
  const hoje = document.querySelector('[data-aba="hoje"]');
  hoje.setAttribute('aria-label', n ? 'Hoje, ' + n + (n === 1 ? ' pendência' : ' pendências') : 'Hoje');
}

function dadosVisiveis(aba, parte) {
  const d = D;
  if (aba === 'hoje') return [new Date().toDateString(), d.hoje, d.compromissos, d.dia?.contas?.aPagar];
  if (aba === 'dinheiro') return [d.resumo, d.dia, d.meses, d.porCategoria, d.combustivel, d.banco];
  if (aba === 'casa') return parte === 'precos' ? d.dia?.precos : parte === 'compras' ? d.maisCompra : [d.dia?.estoque, d.bemEstar];
  if (aba === 'melhorias') return d.melhorias;
  const s = d.servidor || {};
  return [s.estacao, s.memoria?.total ? Math.round((1 - s.memoria.livre / s.memoria.total) * 100) : null, s.disco, s.nome,
    s.plataforma, s.node, s.processoMb, d.ias, d.agentes, d.avisos, d.opcoes, registro];
}

function desenhar({ navegar = false } = {}) {
  const [aba, parte, id] = destinoAtual();
  if (!document.getElementById('conteudo')) montarPainel();
  atualizarCabecalho();
  const principal = document.getElementById('conteudo');
  const historico = aba === 'melhorias' && parte === 'historico';
  const pedidoAnterior = historico ? principal.querySelector('.historico-painel')?.dataset.pedido : null;
  const versao = JSON.stringify([aba, parte, id, dadosVisiveis(aba, parte)]);
  if (versao !== telaAtual) {
    for (const d of principal.querySelectorAll('[data-dobra]')) {
      if (d.open) abertos.add(d.dataset.dobra);
      else abertos.delete(d.dataset.dobra);
    }
    const ativo = principal.contains(document.activeElement) ? document.activeElement : null;
    const chave = ativo?.dataset.foco;
    const sec = ativo?.closest('section')?.id;
    const posicao = [ativo?.selectionStart, ativo?.selectionEnd];
    const y = scrollY;
    const yLista = historico ? principal.querySelector('#historico-pedidos')?.scrollTop : null;
    principal.replaceChildren(...telas[aba](D, parte, id));
    const listaPedidos = principal.querySelector('#historico-pedidos');
    if (listaPedidos && yLista) listaPedidos.scrollTop = yLista;
    telaAtual = versao;
    if (!navegar) {
      if (chave) {
        const proximo = [...principal.querySelectorAll('[data-foco]')].find((e) => e.dataset.foco === chave && !e.closest('[hidden]'));
        const destino = proximo || document.getElementById(sec + '-titulo') || principal.querySelector('h1');
        destino?.focus({ preventScroll: true });
        if (proximo && posicao[0] != null) proximo.setSelectionRange(...posicao);
      }
      scrollTo(0, y);
    }
  }
  for (const link of document.querySelectorAll('[data-aba]')) {
    if (link.dataset.aba === aba) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (navegar) {
    if (historico && id) {
      document.getElementById('historico-pedido-titulo')?.focus({ preventScroll: true });
      scrollTo(0, 0);
      return;
    }
    if (historico && pedidoAnterior) {
      const linha = principal.querySelector('[data-foco="pedido-' + pedidoAnterior + '"]');
      if (linha && !linha.closest('[hidden]')) {
        linha.focus({ preventScroll: true });
        linha.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
    const alvo = parte && document.getElementById(parte + '-titulo');
    (alvo || principal.querySelector('h1'))?.focus({ preventScroll: true });
    if (alvo && aba === 'hoje') alvo.scrollIntoView({ block: 'start' });
    else scrollTo(0, 0);
  }
}

function agendarLeitura() {
  clearTimeout(logo);
  const andamento = D?.banco?.carregando || D?.dia?.precos.some((p) => p.tipo === 'buscando')
    || D?.melhorias?.some((m) => m.estado === 'fazendo');
  logo = setTimeout(() => {
    if (csrf && !emAcao && document.visibilityState === 'visible') carregar();
    else if (csrf) agendarLeitura();
  }, andamento && !falhaLeitura ? 6000 : 60000);
}
function mostrarErroInicial(tentar) {
  raiz.replaceChildren(el('main', { class: 'entrada' }, el('div', { class: 'entrar cartao' },
    marcaPainel(), el('h1', {}, 'Painel indisponível'), el('p', { class: 'suave' }, 'Confira a conexão com o robô e tente novamente.'),
    el('button', { class: 'on', type: 'button', onclick: tentar }, 'Tentar novamente'))));
}
function abrirLogin(msg, semSenha) {
  csrf = '';
  D = null;
  telaAtual = '';
  registro = null;
  filtroEstoque = '';
  ultimaLeitura = null;
  falhaLeitura = false;
  clearTimeout(logo);
  clearTimeout(sumir);
  recado.className = '';
  recado.textContent = '';
  rascunhos.clear();
  abertos.clear();
  telaLogin(semSenha, msg);
}
function carregar() {
  if (buscaAtual) return buscaAtual;
  const token = csrf;
  buscaAtual = api('/api/dados').then((dados) => {
    if (csrf !== token) return;
    const primeira = !D;
    D = dados;
    falhaLeitura = false;
    ultimaLeitura = new Date();
    desenhar({ navegar: primeira && !!destinoAtual()[1] });
  }).catch((e) => {
    if (csrf !== token) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else if (!D) mostrarErroInicial(carregar);
    else falhaLeitura = true;
  }).finally(() => {
    buscaAtual = null;
    if (!csrf) return;
    if (D) atualizarCabecalho();
    agendarLeitura();
  });
  if (D) atualizarCabecalho();
  return buscaAtual;
}
async function iniciar() {
  try {
    const s = await api('/api/sessao');
    if (!s.logado) return abrirLogin('', s.semSenha);
    csrf = s.csrf;
    await carregar();
  } catch { mostrarErroInicial(iniciar); }
}
addEventListener('hashchange', () => { if (D && csrf) desenhar({ navegar: true }); });
document.addEventListener('visibilitychange', () => {
  if (csrf && !emAcao && document.visibilityState === 'visible' && (!ultimaLeitura || Date.now() - ultimaLeitura > 60000)) carregar();
});
iniciar();
