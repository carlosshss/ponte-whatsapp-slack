'use strict';
// Todo texto vindo da ponte entra por textContent (nunca innerHTML): nomes de produtos vêm da internet/OCR.
const raiz = document.getElementById('raiz'), recado = document.getElementById('recado');
let csrf = '', D = null;
const ABAS = [['hoje', '☀️', 'Hoje'], ['dinheiro', '💰', 'Dinheiro'], ['casa', '🧺', 'Casa'], ['melhorias', '🛠️', 'Melhorias'], ['robo', '🤖', 'Robô']];
const abaAtual = () => { const a = location.hash.slice(1); return ABAS.some(([k]) => k === a) ? a : 'hoje'; };
const reais = (n) => (Number(n) < 0 ? '- ' : '') + 'R$ ' + Math.abs(Number(n || 0)).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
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
  const r = await fetch(caminho, corpo ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': csrf }, body: JSON.stringify(corpo) } : {});
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.erro || 'Não deu certo agora.'); e.status = r.status; throw e; } return j;
}
let sumir = null;
function avisar(texto) { recado.textContent = texto; recado.className = 'ver'; clearTimeout(sumir); sumir = setTimeout(() => { recado.className = ''; }, 3500); }
function ir(aba) { if (aba !== abaAtual()) location.hash = aba; }

/** Botão que manda um pedido, mostra o que aconteceu e atualiza a tela. */
function botao(rotulo, corpo, { classe = '', rota = '/api/acao', pergunta = '', depois = '', rotuloLongo = '', aoDar = null, extra = {} } = {}) {
  const b = el('button', { class: classe, type: 'button', 'aria-label': rotuloLongo || null, ...extra, onclick: async () => {
    const c = typeof corpo === 'function' ? corpo() : corpo;
    if (!c || (pergunta && !confirm(pergunta))) return;
    b.disabled = true;
    try {
      const r = await api(rota, c); if (aoDar) aoDar();
      avisar(r.texto || (rota === '/api/reiniciar' ? 'Reiniciando. Volte em uns 2 minutos.' : 'Feito.'));
      await carregar(); if (depois) ir(depois);
    } catch (e) { if (e.status === 401) { iniciar(); return; } avisar(e.status ? e.message : 'Sem conexão com o robô.'); b.disabled = false; }
  } }, rotulo);
  return b;
}
const abertos = new Set();
function dobra(chave, titulo, ...conteudo) {
  const d = el('details', { open: abertos.has(chave) }, el('summary', {}, titulo), ...conteudo);
  d.addEventListener('toggle', () => { if (d.open) abertos.add(chave); else abertos.delete(chave); });
  return d;
}
const lista = (itens) => el('div', { class: 'lista' }, itens);
const vazio = (t) => el('p', { class: 'suave' }, t);

function telaLogin(semSenha, msg) {
  raiz.replaceChildren(el('div', { class: 'entrar cartao' }, el('h1', {}, 'Painel'),
    semSenha ? el('p', { class: 'erro' }, 'A senha do painel ainda não foi definida.') : null,
    el('form', { onsubmit: async (ev) => { ev.preventDefault(); const i = ev.target.senha; try { await api('/api/login', { senha: i.value }); i.value = ''; iniciar(); } catch (e) { telaLogin(semSenha, e.status ? e.message : 'Sem conexão com o robô.'); } } },
      el('label', {}, 'Senha', el('input', { type: 'password', name: 'senha', autocomplete: 'current-password', autofocus: true })), el('button', { class: 'on', type: 'submit' }, 'Entrar'), msg ? el('p', { class: 'erro', role: 'alert' }, msg) : null)));
}

// ---------- Hoje ----------
function abaHoje(d) {
  const n = d.hoje.length;
  const o = [el('h1', {}, n ? (n === 1 ? '1 coisa para ver' : n + ' coisas para ver') : 'Tudo em dia'),
    el('p', { class: 'suave' }, maiuscula(new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })))];
  const acaoDe = (a, i) => (a.link ? el('a', { class: 'bt' + (i ? '' : ' on'), href: a.link, target: '_blank', rel: 'noopener noreferrer' }, a.rotulo)
    : a.aba ? el('button', { type: 'button', onclick: () => ir(a.aba) }, a.rotulo) : botao(a.rotulo, a.corpo, { classe: i ? '' : 'on', depois: a.depois }));
  if (n) {
    o.push(lista(d.hoje.map((p) => el('div', { class: 'item pend' }, el('span', { class: 'ic', 'aria-hidden': 'true' }, p.icone),
      el('div', { class: 'corpo' }, el('div', { class: 'nome' }, p.titulo), p.texto ? el('div', { class: 'suave' }, p.texto) : null, p.acoes.length ? el('div', { class: 'botoes' }, p.acoes.map(acaoDe)) : null)))));
  } else o.push(el('div', { class: 'cartao' }, 'Nada precisa de você agora.'));
  const prox = [...d.compromissos.map((c) => ({ q: new Date(c.quando), t: c.texto, l: c.local, h: true })),
    ...((d.dia && d.dia.contas && d.dia.contas.aPagar) || []).map((c) => ({ q: new Date(c.data + 'T12:00:00'), t: c.nome + ' · ' + reais(c.valor) }))]
    .filter((x) => x.q > new Date(Date.now() - 3600000) && x.q < new Date(Date.now() + 8 * 86400000)).sort((a, b) => a.q - b.q);
  if (prox.length) {
    o.push(el('h2', {}, 'Próximos 7 dias'), lista(prox.map((x) => el('div', { class: 'item' },
      el('div', { class: 'suave' }, x.q.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + (x.h ? ' às ' + x.q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')),
      el('div', {}, x.t), x.l ? el('div', { class: 'suave' }, x.l) : null))));
  }
  return o;
}

// ---------- Dinheiro ----------
function formConta() {
  const n = el('input', { name: 'nome', placeholder: 'Ex.: Luz' }), v = el('input', { name: 'valor', inputmode: 'decimal', placeholder: '150,00' });
  const dia = el('input', { name: 'dia', inputmode: 'numeric', placeholder: '10' }), rep = el('input', { type: 'checkbox', name: 'rep' });
  rep.checked = true;
  const pegar = (tipo) => () => ({ acao: 'novaConta', tipo, nome: n.value, valor: v.value, dia: dia.value.trim(), repete: rep.checked });
  const limpar = () => { for (const i of [n, v, dia]) i.value = ''; };
  return el('div', { class: 'cartao' }, el('label', {}, 'Nome', n), el('div', { class: 'campos' }, el('label', {}, 'Valor', v), el('label', {}, 'Dia do mês', dia)),
    el('label', { class: 'marca' }, rep, 'Repete todo mês'),
    el('div', { class: 'botoes' }, botao('É uma conta', pegar('despesa'), { classe: 'on', aoDar: limpar }), botao('É dinheiro que entra', pegar('entrada'), { aoDar: limpar })));
}
/** Cada cartão com o que já tem na próxima fatura; as parceladas (e a casa) ficam à parte. */
function blocoCartoes(k) {
  const dm = diaMes, mesAno = (m) => m.slice(5) + '/' + m.slice(0, 4);
  const linha = (nome, valor, ...sub) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', { class: 'nome' }, nome), el('span', { class: 'valor' }, reais(valor))), ...sub);
  const suave = (t, cl) => el('div', { class: cl || 'suave' }, t), q = new Date(k.em);
  const o = [el('h2', {}, 'Cartões'), el('p', { class: 'suave' }, 'O que já está na próxima fatura, sem as parceladas. Vem do banco: lido ' + (q.toDateString() === new Date().toDateString() ? 'hoje' : 'em ' + q.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })) + ' às ' + q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.'),
    lista(k.lista.map((c) => linha(c.nome, c.aVista, c.vence ? suave('Vence dia ' + dm(c.vence)) : null,
      c.fechada ? (c.fechada.falta ? suave('Fatura fechada de ' + reais(c.fechada.falta) + ', vence ' + dm(c.fechada.vence), 'aviso') : suave('Fatura de ' + dm(c.fechada.vence) + ' já paga (' + reais(c.fechada.total) + ')')) : null)))];
  const itens = k.parcelas.map((p) => linha(p.nome, p.valor, suave('Parcela ' + p.numero + ' de ' + p.total + ' · ' + p.cartao), suave('Faltam ' + reais(p.resta) + (p.fim ? ', termina em ' + mesAno(p.fim) : ''))));
  if (k.casa) itens.unshift(linha('Casa (financiamento)', k.casa.valor, suave(k.casa.pagas + ' de ' + k.casa.total + ' parcelas pagas' + (k.casa.paga ? ' · a deste mês já foi paga' : ' · a deste mês está em aberto')), k.casa.n ? el('div', { class: 'botoes' }, botao('Paguei', { acao: 'pagar', id: k.casa.n }, { classe: 'on', rotuloLongo: 'Paguei: Casa' })) : null));
  o.push(el('h2', {}, 'Compras parceladas'), el('p', { class: 'suave' }, itens.length ? 'Parcelas deste ciclo: ' + reais(k.parceladas) + '. Compra parcelada nova entra aqui sozinha.' : 'Nenhuma agora. Compra parcelada nova entra aqui sozinha.'));
  if (itens.length) o.push(lista(itens));
  if (k.foraDaLista.length) o.push(dobra('nocartao', 'Contas que já vêm no cartão (' + k.foraDaLista.length + ')', lista(k.foraDaLista.map((n) => el('div', { class: 'item linha' }, el('span', {}, n), botao('Voltar para as contas', { acao: 'noCartao', nome: n, vai: false }, { classe: 'leve', rotuloLongo: 'Voltar ' + n + ' para as contas' }))))));
  return o;
}
function abaDinheiro(d) {
  const c = d.dia && d.dia.contas, o = [el('h1', {}, 'Dinheiro'), el('p', { class: 'suave' }, maiuscula(nomeMes(d.resumo.mes)))];
  if (c) {
    const caixa = (r, v, cl) => el('div', { class: cl || '' }, el('div', { class: 'suave' }, r), el('div', { class: 'g' }, reais(v)));
    const k = c.cartoes;
    o.push(el('div', { class: 'cartao numeros' }, caixa('Entra no mês', c.entradas), caixa('Contas do mês', c.despesas), k ? caixa('Cartões até agora', k.total) : null, k ? caixa('Parceladas e casa', k.parceladas) : null, c.podeCopiar ? null : caixa(c.saldo < 0 ? 'Vai faltar' : k ? 'Sobra depois de tudo' : 'Sobra depois das contas', Math.abs(c.saldo), 'todo')));
  }
  const v = d.dia && d.dia.livre;
  if (v) {
    const ln = (r, x) => el('div', { class: 'linha suave' }, el('span', {}, r), el('span', {}, x));
    o.push(el('div', { class: 'cartao' }, el('div', { class: 'suave' }, v.livre < 0 ? 'Falta para cobrir tudo' : 'Livre para gastar agora'), el('div', { class: 'g livre' }, reais(Math.abs(v.livre))),
      ...v.contas.map((x) => ln('Em conta: ' + x.nome, reais(x.valor))), ln('Contas em aberto', '− ' + reais(v.abertas)), ln('Próximas faturas e parceladas', '− ' + reais(v.cartoes)),
      ...v.ondeGuardado.map((x) => ln('Guardado em ' + x.nome + ' (não contei)', reais(x.valor)))));
  }
  if (c) {
    const conta = (l, rot) => el('div', { class: 'item linha' }, el('div', {}, el('div', { class: 'nome' }, l.nome), el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data))), botao(rot, { acao: 'pagar', id: l.n }, { classe: 'on', rotuloLongo: rot + ': ' + l.nome }));
    if (c.cartoes) o.push(...blocoCartoes(c.cartoes));
    o.push(el('h2', {}, 'Contas a pagar'));
    if (c.aPagar.length) o.push(lista(c.aPagar.map((l) => conta(l, 'Paguei'))));
    else o.push(vazio(c.podeCopiar ? 'Este mês ainda está sem contas.' : 'Nenhuma conta em aberto.'));
    if (c.podeCopiar) o.push(botao('Repetir as contas do mês passado (' + c.podeCopiar + ')', { acao: 'copiarMes' }, { classe: 'on' }));
    if (c.aReceber.length) o.push(el('h2', {}, 'A receber'), lista(c.aReceber.map((l) => conta(l, 'Recebi'))));
    o.push(dobra('nova', 'Adicionar conta ou entrada', formConta()));
    const abertas = [...c.aPagar, ...c.aReceber];
    if (abertas.length) o.push(dobra('apagar', 'Apagar uma conta errada', lista(abertas.map((l) => el('div', { class: 'item linha' }, el('div', {}, l.nome, el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data))), botao('Apagar', { acao: 'apagarConta', id: l.n }, { rotuloLongo: 'Apagar: ' + l.nome, pergunta: 'Apagar ' + l.nome + ' de ' + reais(l.valor) + '? Só a deste mês.' }))))));
    if (c.cartoes && c.aPagar.length) o.push(dobra('vaicartao', 'Alguma conta vem no cartão?', lista([...new Set(c.aPagar.map((l) => l.nome))].map((n) => el('div', { class: 'item linha' }, el('span', {}, n), botao('Vem no cartão', { acao: 'noCartao', nome: n, vai: true }, { rotuloLongo: n + ' vem no cartão' }))))));
    if (c.feitas.length) {
      o.push(dobra('feitas', 'Já pagas e recebidas (' + c.feitas.length + ')', lista(c.feitas.map((l) => el('div', { class: 'item linha' },
        el('div', {}, l.nome, el('div', { class: 'suave' }, reais(l.valor) + ' · dia ' + diaMes(l.data) + (l.doBanco ? ' · visto no banco' : '') + (l.previsto ? ' (previsto ' + reais(l.previsto) + ')' : ''))), botao('Desfazer', { acao: 'naoPagar', id: l.n }, { classe: 'leve', rotuloLongo: 'Desfazer: ' + l.nome }))))));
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
  const b = d.banco;
  if (b.conectado) {
    o.push(el('h2', {}, 'No banco, mês a mês'));
    if (b.carregando) o.push(vazio('Lendo o banco…'));
    else if (b.erro) o.push(el('p', { class: 'erro' }, 'Não consegui ler o banco agora.'));
    else {
      const ln = (r, x) => el('div', { class: 'linha' }, el('span', {}, r), el('span', { class: 'valor' }, reais(x)));
      const grupos = (t, l) => (l.length ? [el('div', { class: 'nome' }, t), ...l.map((g) => el('div', {}, ln(g.nome, g.valor), g.itens.length > 1 ? el('div', { class: 'suave' }, g.itens.map((y) => y.nome + ' ' + reais(y.valor)).join(' · ')) : null))] : []);
      o.push(el('p', { class: 'suave' }, 'Só o que entrou e saiu de verdade. Pix entre as suas contas e dinheiro guardado não contam, e o cartão conta quando a fatura é paga.'));
      o.push(lista([...b.meses].reverse().map((x, j) => el('div', { class: 'item' }, el('div', { class: 'nome' }, maiuscula(nomeMes(x.mes)) + (j ? '' : ' (até agora)')), ln('Entrou', x.entradas), ln('Saiu', x.saidas),
        Math.abs(x.guardou) >= 1 ? ln(x.guardou > 0 ? 'Guardou' : 'Tirou do guardado', Math.abs(x.guardou)) : null, ln(x.mudou < 0 ? 'Saldo em conta caiu' : 'Saldo em conta subiu', Math.abs(x.mudou)),
        dobra('mes' + x.mes, 'Ver detalhes', ...grupos('De onde veio', x.deOnde), ...grupos('Para onde foi', x.paraOnde), x.entreContas ? el('p', { class: 'suave' }, 'Passou entre as suas contas e não contei: ' + reais(x.entreContas)) : null)))));
      if (b.assinaturas.length) o.push(dobra('assin', 'Assinaturas (' + b.assinaturas.length + ')', lista(b.assinaturas.map((a) => el('div', { class: 'item linha' }, el('span', {}, a.nome), el('span', { class: 'valor' }, reais(a.valor)))))));
    }
  }
  const outros = [], cb = d.combustivel[i];
  if (cb && (cb.bruto || cb.devolvido)) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Combustível do seu bolso'), el('span', { class: 'valor' }, reais(cb.liquido))), cb.devolvido ? el('div', { class: 'suave' }, 'Gastou ' + reais(cb.bruto) + ' e devolveram ' + reais(cb.devolvido)) : null));
  if (c && c.casa && !c.cartoes) outros.push(el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, 'Financiamento da casa'), el('span', { class: 'valor' }, c.casa.saldoDevedor == null ? '' : reais(c.casa.saldoDevedor))), el('div', { class: 'suave' }, c.casa.pagas + ' de ' + c.casa.total + ' parcelas pagas')));
  if (outros.length) o.push(el('h2', {}, 'Outros'), lista(outros));
  return o;
}

// ---------- Casa ----------
function campoNovo(dica, rotulo, montar) {
  const i = el('input', { placeholder: dica, 'aria-label': dica });
  const b = botao(rotulo, () => { if (!i.value.trim()) { i.focus(); return null; } return montar(i.value.trim()); }, { classe: 'on', aoDar: () => { i.value = ''; } });
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') b.click(); });
  return el('div', { class: 'junto' }, i, b);
}
function abaCasa(d) {
  const x = d.dia || { estoque: [], precos: [] }, o = [el('h1', {}, 'Casa'), el('h2', {}, 'O que tem em casa')];
  const estados = [['tem', 'Tem', ''], ['acabando', 'Acabando', 'b'], ['acabou', 'Acabou', 'c']];
  if (x.estoque.some((e) => !e.estado)) o.push(el('p', { class: 'suave' }, 'Toque em como está cada item. O que acabar aparece em Hoje.'));
  if (x.estoque.length) {
    o.push(lista(x.estoque.map((e) => el('div', { class: 'item' }, el('div', { class: 'nome' }, maiuscula(e.nome)),
      el('div', { class: 'tres', role: 'group', 'aria-label': e.nome }, estados.map(([k, r, c]) => botao(r, { acao: 'estoque', nome: e.nome, estado: k }, { classe: c, extra: { 'aria-pressed': String(e.estado === k) } })))))));
  } else o.push(vazio('Sua lista está vazia.'));
  o.push(campoNovo('Novo item, ex.: arroz', 'Adicionar', (nome) => ({ acao: 'estoqueNovo', nome })));
  if (x.estoque.length) o.push(dobra('tirar', 'Tirar itens da lista', lista(x.estoque.map((e) => el('div', { class: 'item linha' }, el('span', {}, maiuscula(e.nome)), botao('Tirar', { acao: 'estoqueTirar', nome: e.nome }, { rotuloLongo: 'Tirar ' + e.nome + ' da lista', pergunta: 'Tirar ' + e.nome + ' da lista?' }))))));
  o.push(el('h2', {}, 'Preços que acompanho'), el('p', { class: 'suave' }, 'Procuro uma vez por dia, das 9h às 21h. Só aviso quando acho mais barato e nunca compro nada.'));
  const cor = { barato: 'ok', falhou: 'aviso' };
  if (x.precos.length) {
    o.push(lista(x.precos.map((p) => el('div', { class: 'item' }, el('div', { class: 'nome' }, p.nome), p.pago ? el('div', { class: 'suave' }, p.pago) : null, el('div', { class: cor[p.tipo] || '' }, p.texto),
      el('div', { class: 'botoes' }, p.link ? el('a', { class: 'bt' + (p.tipo === 'barato' ? ' on' : ''), href: p.link, target: '_blank', rel: 'noopener noreferrer' }, p.origem === 'link' ? 'Abrir anúncio' : 'Abrir oferta') : null,
        p.origem === 'produto' ? botao('Procurar agora', { acao: 'procurar', id: p.id }, { extra: { disabled: p.tipo === 'buscando' } }) : null,
        botao('Parar', { acao: p.origem === 'produto' ? 'pararProduto' : 'pararVigia', id: p.id }, { classe: 'leve', pergunta: 'Parar de acompanhar ' + p.nome + '?' }))))));
  } else o.push(vazio('Nenhum produto ainda.'));
  o.push(campoNovo('Produto, marca e tamanho', 'Procurar', (nome) => ({ acao: 'procurarNome', nome })));
  if (d.maisCompra.length) o.push(dobra('mais', 'O que você mais compra', lista(d.maisCompra.map((m) => el('div', { class: 'item linha' }, el('span', {}, m.nome, el('span', { class: 'suave' }, ' · ' + m.vezes + 'x')), el('span', { class: 'valor' }, reais(m.total)))))));
  const be = d.bemEstar;
  if (be && (be.refeicoes || be.aguaMl)) {
    o.push(el('h2', {}, 'Você hoje'), el('div', { class: 'cartao numeros' }, el('div', {}, el('div', { class: 'suave' }, 'Água'), el('div', { class: 'g' }, be.aguaMl + ' ml'), be.metaAguaMl ? el('div', { class: 'suave' }, 'Meta ' + be.metaAguaMl + ' ml') : null),
      el('div', {}, el('div', { class: 'suave' }, 'Calorias (estimativa)'), el('div', { class: 'g' }, be.kcal), be.metaKcal ? el('div', { class: 'suave' }, 'Meta ' + be.metaKcal) : null)));
  }
  return o;
}

// ---------- Melhorias ----------
function abaMelhorias(d) {
  const l = d.melhorias || [], o = [el('h1', {}, 'Melhorias')];
  const mb = (rotulo, corpo, op = {}) => botao(rotulo, corpo, { rota: '/api/melhorias', ...op });
  const escrever = (dica, rotulo, montar) => {
    const t = el('textarea', { rows: '3', placeholder: dica, 'aria-label': dica });
    return el('div', {}, t, el('div', { class: 'botoes' }, mb(rotulo, () => { if (!t.value.trim()) { t.focus(); return null; } return montar(t.value); }, { classe: 'on', aoDar: () => { t.value = ''; } })));
  };
  const paradas = l.filter((x) => x.faltaReiniciar);
  if (paradas.length) o.push(el('div', { class: 'cartao' }, el('div', { class: 'nome' }, 'Falta reiniciar para valer'), el('p', { class: 'suave' }, paradas.map((x) => x.titulo || x.texto.slice(0, 50)).join(' · ')), botaoReiniciar('on')));
  const abertas = l.filter((x) => !['aplicada', 'descartada'].includes(x.estado)).sort((a, b) => Number(b.esperaVoce) - Number(a.esperaVoce) || b.id - a.id), resto = l.filter((x) => !abertas.includes(x));
  if (!abertas.length) o.push(vazio('Nenhuma melhoria em andamento.'));
  for (const x of abertas) {
    const texto = x.estado === 'debate' ? x.resposta : x.estado === 'pronta' ? x.resumo : '', bs = [];
    if (x.estado === 'debate') bs.push(x.esperaVoce ? mb('Pode fazer', { acao: 'fazer', id: x.id }, { classe: 'on' }) : mb('Responder de novo', { acao: 'pensar', id: x.id }));
    if (x.estado === 'pronta') bs.push(x.reinicio ? mb('Começar a usar', { acao: 'aplicar e reiniciar', id: x.id }, { classe: 'on', pergunta: 'O robô vai reiniciar e fica uns 2 minutos fora do ar. Pode ser agora?' }) : mb('Começar a usar', { acao: 'aplicar', id: x.id }, { classe: 'on' }));
    if (x.estado === 'falhou') bs.push(mb('Tentar de novo', { acao: 'fazer', id: x.id }, { classe: 'on' }));
    if (x.estado !== 'fazendo') bs.push(mb('Descartar', { acao: 'descartar', id: x.id }, { pergunta: 'Descartar esta melhoria?' }));
    const titulo = x.titulo || (x.texto.length > 90 ? x.texto.slice(0, 90) + '…' : x.texto);
    const longo = texto && texto.length > 320;
    o.push(el('div', { class: 'cartao' }, el('div', { class: 'nome' }, titulo), el('div', { class: 'suave' }, 'Nº ' + x.id + ' · ' + x.rotulo),
      texto ? el('p', { class: 'quebra' }, longo ? texto.slice(0, 300) + '…' : texto) : null, longo ? dobra('ler' + x.id, 'Ler tudo', el('p', { class: 'quebra' }, texto)) : null,
      bs.length ? el('div', { class: 'botoes' }, bs) : null,
      x.estado !== 'fazendo' ? dobra('mudar' + x.id, 'Quero diferente', escrever('O que você quer diferente?', 'Enviar', (t) => ({ acao: 'mudar', id: x.id, texto: t }))) : null));
  }
  o.push(el('h2', {}, 'Pedir uma melhoria'), el('div', { class: 'cartao' }, escrever('Descreva do seu jeito', 'Pedir', (t) => ({ acao: 'nova', texto: t }))));
  if (resto.length) o.push(dobra('enc', 'Encerradas (' + resto.length + ')', lista([...resto].reverse().map((x) => el('div', { class: 'item' }, el('div', {}, x.titulo || x.texto.slice(0, 110)), el('div', { class: 'suave' }, 'Nº ' + x.id + ' · ' + x.rotulo))))));
  return o;
}
const botaoReiniciar = (classe = '') => botao('Reiniciar o robô', {}, { rota: '/api/reiniciar', classe, pergunta: 'O robô faz os testes, reinicia e fica uns 2 minutos fora do ar. Pode ser agora?' });

// ---------- Robô ----------
function ligar(rotulo, ligado, rota, chave) {
  return el('div', { class: 'item linha' }, el('span', {}, maiuscula(rotulo)), botao(ligado ? 'Ligado' : 'Desligado', { chave, ligado: !ligado }, { rota, classe: ligado ? 'on' : '', rotuloLongo: rotulo, extra: { 'aria-pressed': String(ligado) } }));
}
function abaRobo(d) {
  const s = d.servidor || {}, e = s.estacao || {}, ia = d.ias, o = [el('h1', {}, 'Robô')], gb = (b) => (Number(b || 0) / 1073741824).toFixed(1).replace('.', ',') + ' GB';
  const st = (n, bom, t) => el('div', { class: 'item linha' }, el('span', {}, n), el('span', { class: bom ? 'ok' : 'aviso' }, t));
  const linhas = [st('WhatsApp', e.ok && e.pronto, e.ok ? (e.pronto ? 'Conectado' : 'Desconectado') : 'Fora do ar')];
  if (ia) linhas.push(st('Inteligência', ia.claude.estado === 'disponivel' || ia.modo === 'deepseek', ia.modo === 'deepseek' ? 'DeepSeek responde tudo' : ia.claude.estado === 'disponivel' ? 'Claude disponível' : 'Claude volta às ' + ia.claude.voltaAs));
  if (s.memoria) { const u = 1 - s.memoria.livre / s.memoria.total; linhas.push(st('Memória do celular', u < 0.9, Math.round(u * 100) + '% em uso')); }
  if (s.disco) linhas.push(st('Espaço livre', s.disco.livre > 5e9, gb(s.disco.livre)));
  o.push(lista(linhas), el('div', { class: 'botoes' }, botaoReiniciar(), ia ? botao(ia.modo === 'deepseek' ? 'Voltar para o Claude' : 'Usar só o DeepSeek', { modo: ia.modo === 'deepseek' ? 'auto' : 'deepseek' }, { rota: '/api/ia' }) : null));
  o.push(dobra('avisos', 'Quais avisos eu recebo', el('div', { class: 'botoes' }, botao('Ligar todos', { chave: 'todos', ligado: true }, { rota: '/api/avisos' }), botao('Desligar todos', { chave: 'todos', ligado: false }, { rota: '/api/avisos' })),
    lista(d.avisos.map((a) => ligar(a.nome, a.ligado, '/api/avisos', a.chave))), vazio('Os lembretes que você pede sempre chegam.')));
  if (d.opcoes.length) o.push(dobra('opcoes', 'O que ele escreve no chat', lista(d.opcoes.map((a) => ligar(a.nome, a.ligado, '/api/opcoes', a.chave)))));
  const pre = el('pre', { class: 'log', hidden: true });
  const verLog = (n) => el('button', { type: 'button', onclick: async () => { try { const r = await api('/api/agentes/log?nome=' + encodeURIComponent(n) + '&linhas=120'); pre.textContent = r.texto || '(vazio)'; pre.hidden = false; pre.scrollTop = pre.scrollHeight; pre.scrollIntoView({ block: 'nearest' }); } catch (x) { avisar(x.message); } } }, 'Registro');
  const tec = (d.agentes || []).map((a) => el('div', { class: 'item' }, el('div', { class: 'linha' }, el('span', {}, a.descricao), el('span', { class: a.vivo ? 'ok' : 'aviso' }, a.vivo ? 'No ar' : 'Parado')),
    el('div', { class: 'botoes' }, verLog(a.nome), a.reiniciavel ? botao('Reiniciar', { nome: a.nome }, { rota: '/api/agentes/reiniciar', pergunta: 'Reiniciar ' + a.nome + '?' + (a.aviso ? '\n\n' + a.aviso : '') }) : null)));
  const uso = ia && ia.uso ? ia.uso.chamadas + ' chamadas de IA hoje' + (ia.uso.usd ? ' (US$ ' + Number(ia.uso.usd).toFixed(2) + ')' : '') : '';
  o.push(dobra('tec', 'Detalhes técnicos', tec.length ? lista(tec) : null, pre, el('p', { class: 'suave' }, [s.nome, s.plataforma, s.node && 'Node ' + s.node, s.processoMb && 'robô usa ' + s.processoMb + ' MB', uso].filter(Boolean).join(' · '))));
  o.push(el('button', { type: 'button', class: 'leve', onclick: async () => { await api('/api/sair', {}).catch(() => {}); D = null; iniciar(); } }, 'Sair do painel'));
  return o;
}

// ---------- tela ----------
function desenhar() {
  const a = abaAtual(), tela = { hoje: abaHoje, dinheiro: abaDinheiro, casa: abaCasa, melhorias: abaMelhorias, robo: abaRobo }[a];
  raiz.replaceChildren(el('main', {}, tela(D)), el('nav', { 'aria-label': 'Partes do painel' }, el('div', {}, ABAS.map(([k, ic, n]) => el('button', { type: 'button', 'aria-current': k === a ? 'page' : null, onclick: () => ir(k) },
    el('span', { 'aria-hidden': 'true' }, ic), n, k === 'hoje' && D.hoje.length ? el('b', {}, D.hoje.length) : null)))));
}
let logo = null;
async function carregar() {
  try {
    D = await api('/api/dados'); const y = scrollY; desenhar(); scrollTo(0, y);
    clearTimeout(logo); // algo em andamento: olha de novo logo
    if ((D.banco && D.banco.carregando) || (D.dia && D.dia.precos.some((p) => p.tipo === 'buscando'))) logo = setTimeout(() => { if (!escrevendo()) carregar(); }, 6000);
  } catch (e) {
    if (e.status === 401) return iniciar();
    if (D) return avisar('Sem conexão com o robô. Tento de novo em 1 minuto.');
    raiz.replaceChildren(el('main', {}, el('p', { class: 'erro' }, 'Não consegui abrir o painel agora.'), el('button', { class: 'on', onclick: carregar }, 'Tentar de novo')));
  }
  return undefined;
}
async function iniciar() {
  const s = await api('/api/sessao').catch(() => ({ logado: false }));
  if (!s.logado) { csrf = ''; return telaLogin(s.semSenha); }
  csrf = s.csrf; return carregar();
}
addEventListener('hashchange', () => { if (D && csrf) { recado.className = ''; desenhar(); scrollTo(0, 0); } });
// não atualiza enquanto você escreve: apagaria o texto
const escrevendo = () => [...document.querySelectorAll('textarea,input:not([type=checkbox])')].some((t) => t.value.trim() || t === document.activeElement);
setInterval(() => { if (csrf && document.visibilityState === 'visible' && !escrevendo()) carregar(); }, 60000);
iniciar();
