'use strict';

const { createHash, randomBytes } = require('node:crypto');
const { PAGAMENTOS } = require('./compras-custos');
const viva = require('./compras-revisao-viva');

const EXPIRA = 10 * 60000;
const LOJAS = new Set(['mercadoLivre', 'amazon', 'shopee']);
const terminou = (p, agora) => p.situacao === 'cancelado' ||
  (p.situacao === 'aguardando_autorizacao' && p.expira <= agora) ||
  (p.registros.length > 0 && p.registros.every((r) => ['recebido', 'reembolso_anotado'].includes(r.situacao)));
const donoDe = (origem) => createHash('sha256').update(origem).digest('hex');
const erro = (texto) => ({ ok: false, texto });
const chaveRegistro=(loja,numero)=>createHash('sha256').update(JSON.stringify([loja,numero])).digest('hex');
const registroExiste=(atual,loja,numero)=>(atual.registrosEncerrados||[]).includes(chaveRegistro(loja,numero)) || (atual.pedidos||[]).some(p=>p.registros.some(r=>r.loja===loja&&r.numero===numero));
const registrarEncerrado=(atual,p)=>[...new Set([...(atual.registrosEncerrados||[]),...p.registros.map(r=>chaveRegistro(r.loja,r.numero))])].slice(-2000);
const gravar = (proximo, texto, extra = {}) => ({ ok: true, texto, proximo, ...extra });

function preparar(atual, origem, agora) {
  if (!origem) return erro('Abra a revisão no painel ou envie o pedido diretamente pelo WhatsApp.');
  const itens = atual.itens;
  if (!itens.length || itens.some((i) => !i.oferta)) {
    return erro('Selecione um anúncio para cada item antes de preparar a revisão da compra.');
  }
  const anteriores = atual.pedidos || [];
  const anterioresAtivos = anteriores.filter((p) => p.revisao === atual.revisao && p.situacao !== 'cancelado' &&
    (p.situacao !== 'aguardando_autorizacao' || p.expira > agora));
  if (anterioresAtivos.length) return erro('Já existe uma revisão para este carrinho. Consulte os pedidos antes de abrir outra.');
  const id = randomBytes(5).toString('hex');
  const pedido = {
    id, dono: donoDe(origem), revisao: atual.revisao, preparadoEm: agora, expira: agora + EXPIRA,
    situacao: 'aguardando_autorizacao',
    itens: itens.map((i) => ({ id: i.id, nome: i.nome, qtd: i.qtd, oferta: { ...i.oferta } })),
    condicoes: { ...atual.condicoes },
    registros: [],
  };
  const pedidos = anteriores.slice();
  let registrosEncerrados=atual.registrosEncerrados||[];
  if (pedidos.length >= 100) {
    const antigo = pedidos.findIndex((p) => terminou(p, agora));
    if (antigo < 0) return erro('Há 100 revisões em acompanhamento. Encerre uma revisão antiga para continuar.');
    registrosEncerrados=registrarEncerrado(atual,pedidos[antigo]);
    pedidos.splice(antigo, 1);
  }
  return gravar({ ...atual, registrosEncerrados, pedidos: [...pedidos, pedido] }, 'Revisão ' + id + ' preparada. Confira os itens e as lojas antes de continuar.', { id });
}

function textoRevisao(p, nomeLoja, dinheiro) {
  const linhas = p.itens.slice(0, 12).map((i) => `• ${i.qtd} × ${i.oferta.nome || i.nome} · ${nomeLoja(i.oferta.loja)} · ${dinheiro(i.qtd * i.oferta.preco)}`);
  if (p.itens.length > 12) linhas.push('Confira os demais itens no painel.');
  for (const [loja, g] of Object.entries(p.condicoes || {})) {
    if (Number.isSafeInteger(g.total)) linhas.push(nomeLoja(loja) + ' · Total informado: ' + dinheiro(g.total));
    for (const [tipo, rotulo] of Object.entries(PAGAMENTOS)) {
      const p = g.pagamentos;
      if (Number.isSafeInteger(p?.[tipo])) linhas.push(nomeLoja(loja) + ' · ' + rotulo + ' ' + dinheiro(p[tipo]) +
        (tipo === 'parcelado' && p.parcelas ? ' em ' + p.parcelas + ' vezes' : ''));
    }
  }
  return [`*Revisão ${p.id}*`, ...linhas, 'Frete, estoque, prazo, descontos e valor final serão conferidos nas lojas.'].join('\n');
}

function acaoPedido(atual, c, origem, agora, ofertas, financeiro) {
  if (c.acao === 'preparar') return preparar(atual, origem, agora);
  const p = (atual.pedidos || []).find((i) => i.id === String(c.pedido || ''));
  if (!p) return erro('Pedido indisponível.');
  const salvar = (mudancas, texto, extra) => {
    const novo = { ...p, ...mudancas, atualizadoEm: agora };
    return gravar({ ...atual, pedidos: atual.pedidos.map((i) => i === p ? novo : i) }, texto, extra);
  };

  if (c.acao === 'autorizar') {
    if (!origem || p.dono !== donoDe(origem) || p.expira <= agora || p.situacao !== 'aguardando_autorizacao') {
      return erro('Revisão vencida, já utilizada ou criada em outra sessão.');
    }
    if (p.revisao !== atual.revisao || p.itens.some((i) => !ofertas.some((o) => o.id === i.oferta.id && o.preco === i.oferta.preco && o.url === i.oferta.url))) {
      return erro('O carrinho ou os anúncios mudaram. Cancele a revisão antiga e prepare outra.');
    }
    const exigeConferencia = p.itens.some(i=>i.oferta.fonte==='navegador') || !!p.conferenciaViva;
    const conferenciaViva = exigeConferencia ? viva.autorizar(p,origem,agora) : null;
    if (exigeConferencia && !conferenciaViva) return erro('Confira os anúncios ao vivo nesta sessão antes de autorizar; se mudaram, prepare nova revisão.');
    return salvar({ situacao: 'checkout_assistido', autorizadoEm: agora, ...(conferenciaViva?{conferenciaViva}:{}) },
      'Anúncios liberados. Revise as condições de compra no site de cada loja.', { links: p.itens.map((i) => i.oferta.url) });
  }
  if (c.acao === 'cancelarRevisao') {
    if (p.situacao==='aguardando_autorizacao' && (!origem || p.dono!==donoDe(origem))) return erro('Revisão criada em outra sessão.');
    if (!['aguardando_autorizacao', 'checkout_assistido'].includes(p.situacao)) return erro('Esta revisão já tem um pedido anotado.');
    return salvar({ situacao: 'cancelado' }, 'Revisão local cancelada. Confira pedidos já realizados diretamente na loja.');
  }
  if (c.acao === 'pedidoAnotar') {
    if (!['checkout_assistido', 'pedido_anotado'].includes(p.situacao)) return erro('Abra o checkout assistido antes de anotar um pedido.');
    const loja = String(c.loja || '');
    const numero = String(c.numero || '').trim().toUpperCase();
    const rastreio = String(c.rastreio || '').trim().toUpperCase();
    if (!LOJAS.has(loja) || !p.itens.some((i) => i.oferta.loja === loja) || !/^[A-Z0-9][A-Z0-9 _-]{2,47}$/.test(numero)) {
      return erro('Informe a loja da revisão e o número exibido no comprovante.');
    }
    if (rastreio && !/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(rastreio)) return erro('Informe um código dos Correios ou deixe o rastreio em branco.');
    if (registroExiste(atual,loja,numero)) {
      return erro('Esse número de pedido já está registrado.');
    }
    if (p.registros.length >= 20) return erro('A revisão já tem 20 pedidos anotados.');
    const r = { id: randomBytes(5).toString('hex'), loja, numero, rastreio: rastreio || null, situacao: 'anotado', em: agora };
    return salvar({ registros: [...p.registros, r], situacao: 'pedido_anotado' }, 'Pedido anotado com base no comprovante informado.');
  }
  const registro = p.registros.find((r) => r.id === c.registro);
  if (!registro) return erro('Compra anotada indisponível.');
  const atualizar = (novo, texto) => salvar({ registros: p.registros.map((i) => i === registro ? novo : i) }, texto);
  if (c.acao === 'pedidoComprovante') {
    const novo = financeiro.atualizarComprovante(registro, c);
    return novo ? atualizar(novo, 'Data e valor do comprovante registrados.') : erro('Informe a data e o valor do comprovante.');
  }
  if (c.acao === 'pedidoVincular') {
    const f = financeiro.candidatos(registro).find((i) => i.id === c.fonte);
    if (!f) return erro('O lançamento mudou. Atualize a página e confira os candidatos.');
    return atualizar({ ...registro, vinculos: { ...registro.vinculos, [f.tipo]: f } }, 'Lançamento vinculado ao pedido.');
  }
  if (c.acao === 'pedidoDesvincular') {
    if (!Object.hasOwn(registro.vinculos || {}, c.tipo)) return erro('Vínculo indisponível.');
    const vinculos = { ...registro.vinculos };
    const bloqueiosAutomaticos = { ...registro.bloqueiosAutomaticos, [c.tipo]: true };
    delete vinculos[c.tipo];
    return atualizar({ ...registro, vinculos, bloqueiosAutomaticos }, 'Vínculo removido.');
  }
  if (c.acao === 'pedidoPrazo') {
    if (registro.situacao !== 'anotado') return erro('Este pedido já saiu da lista de entregas.');
    const data = String(c.dia || '');
    if (data) {
      const d = new Date(data + 'T12:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== data) {
        return erro('Informe uma data de entrega válida.');
      }
    }
    return atualizar({ ...registro, entregaPrevista: data || null }, data ? 'Prazo de entrega registrado.' : 'Prazo de entrega removido.');
  }
  let situacao, texto;
  if (c.acao === 'pedidoRecebido' && registro.situacao === 'anotado') {
    situacao = 'recebido';
    texto = 'Recebimento registrado.';
  } else if (c.acao === 'pedidoDevolucao' && ['recebido', 'anotado'].includes(registro.situacao)) {
    situacao = 'devolucao_pendente';
    texto = 'Devolução registrada para acompanhamento. Solicite a devolução no site da loja.';
  } else if (c.acao === 'pedidoReembolso' && registro.situacao === 'devolucao_pendente') {
    situacao = 'reembolso_anotado';
    texto = 'Reembolso anotado. Confira o crédito na fatura ou no extrato.';
  } else return erro('Ação indisponível para a situação deste pedido.');
  const reposicao = c.acao==='pedidoRecebido' && Array.isArray(c.repor) ? c.repor.map(v=>({id:v.id,qtd:v.qtd})) : null;
  const registros = p.registros.map((i) => i === registro ? { ...i, situacao, atualizadoEm: agora, ...(reposicao?{reposicao}: {}) } : i);
  return salvar({ registros }, texto);
}

function anotarSugestao(atual, i, agora) {
  if (!i || !LOJAS.has(i.loja) || registroExiste(atual,i.loja,i.numero)) {
    return erro('Essa sugestão venceu ou já foi importada.');
  }
  const pedidos = (atual.pedidos || []).slice();
  let registrosEncerrados=atual.registrosEncerrados||[];
  if (pedidos.length >= 100) {
    const antigo = pedidos.findIndex((p) => terminou(p, agora));
    if (antigo < 0) return erro('Há 100 revisões em acompanhamento. Encerre uma revisão antiga para continuar.');
    registrosEncerrados=registrarEncerrado(atual,pedidos[antigo]);
    pedidos.splice(antigo, 1);
  }
  pedidos.push({
    id: randomBytes(5).toString('hex'), situacao: 'pedido_anotado', origem: 'gmail',
    preparadoEm: agora, itens: [], registros: [{
      id: randomBytes(5).toString('hex'), loja: i.loja, numero: i.numero, rastreio: null, situacao: 'anotado', em: i.em || agora,
    }],
  });
  return gravar({ ...atual, registrosEncerrados, pedidos }, 'Pedido registrado a partir do e-mail selecionado. Pagamento, itens, valor e trânsito ficam como situação desconhecida até você conferir.');
}

function revisar(p, origem, agora) {
  const { dono, conferenciaViva, ...dados } = p;
  const autorizado = ['checkout_assistido', 'pedido_anotado'].includes(p.situacao);
  return {
    ...dados,
    conferenciaViva: viva.resumo(conferenciaViva),
    exigeConferencia: p.itens.some(i=>i.oferta.fonte==='navegador'),
    podeAutorizar: !!origem && donoDe(origem) === dono && p.situacao === 'aguardando_autorizacao' && p.expira > agora,
    situacao: p.situacao === 'aguardando_autorizacao' && p.expira <= agora ? 'expirado' : p.situacao,
    itens: dados.itens.map((i) => ({ ...i, oferta: { ...i.oferta, url: autorizado ? i.oferta.url : null } })),
  };
}

module.exports = { acaoPedido, revisar, textoRevisao, anotarSugestao, registroExiste };
