'use strict';
// R11 (T-0235): gestão doméstica — equipamentos da casa, garantias, manutenções preventivas e
// histórico de manutenção. Fonte única deste cadastro: não duplica contas, agenda nem estoque.
// Nunca compra nem paga: o custo de manutenção só vira gasto anotado quando o dono registra.

const DIA = 86400000;
/** Último dia do mês (AAAA-MM). */
const ultimoDiaDoMes = (ano, mes) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
/** Soma meses a uma data AAAA-MM-DD com regra de fim de mês (31/01 + 1 mês = 28 ou 29/02) e
 * calendário local America/Sao_Paulo: a data é do dia, sem deslocamento por fuso. */
const somarMeses = (iso, meses) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const add = Number(meses);
  if (!m || !Number.isFinite(add)) return null;
  const ano = Number(m[1]), mes = Number(m[2]), dia = Number(m[3]);
  const total = ano * 12 + (mes - 1) + Math.trunc(add);
  const alvoAno = Math.floor(total / 12), alvoMes = (total % 12) + 1;
  const diaAlvo = Math.min(dia, ultimoDiaDoMes(alvoAno, alvoMes));
  return alvoAno + '-' + String(alvoMes).padStart(2, '0') + '-' + String(diaAlvo).padStart(2, '0');
};
/** Hoje no fuso America/Sao_Paulo (UTC-03:00, sem horário de verão desde 2019). */
const hojeSP = (ms = Date.now()) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);
const dm = (iso) => (String(iso || '').length === 10 ? iso.split('-').reverse().join('/') : '');

function criarEquipamentos({ estado, salvarEstado = () => {}, extras = null, log = () => {}, agora = Date.now } = {}) {
  const E = (estado.equipamentos = estado.equipamentos || {});
  E.itens = Array.isArray(E.itens) ? E.itens : [];
  E.seq = Number.isFinite(E.seq) ? E.seq : 0;
  const erro = (texto) => ({ ok: false, texto });
  const bom = (texto, extra = {}) => ({ ok: true, texto, ...extra });
  const limpar = (x, max) => String(x ?? '').replace(/[\u0000-\u001f*_~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const numPositivo = (x) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null; };
  /** Vínculo com o pedido de compra (loja, número, item): só guarda o que foi informado. */
  const normalizarPedido = (p) => {
    if (!p || typeof p !== 'object') return null;
    const out = { loja: limpar(p.loja, 30), numero: limpar(p.numero, 40), item: limpar(p.item, 40) };
    return out.loja || out.numero ? out : null;
  };
  const achar = (id) => E.itens.find((i) => i.id === Number(id)) || null;
  const acharPeloNome = (nome) => {
    const alvo = String(nome || '').trim().toLowerCase();
    return E.itens.find((i) => i.nome.toLowerCase() === alvo) || E.itens.find((i) => i.nome.toLowerCase().includes(alvo) && alvo.length >= 3) || null;
  };

  /** Garantia: duração desconhecida (nula/em branco) NÃO vira zero nem expira; 0 = sem garantia;
   * 1..120 meses conta a partir da compra com regra de fim de mês no fuso local. */
  function datasDe(compradoEm, garantiaMeses) {
    const compra = /^\d{4}-\d{2}-\d{2}$/.test(String(compradoEm || '')) ? compradoEm : null;
    const bruto = garantiaMeses;
    if (bruto === null || bruto === undefined || String(bruto).trim() === '') return { compradoEm: compra, garantiaMeses: null, garantiaAte: null };
    const meses = Number(bruto);
    if (!Number.isFinite(meses) || meses < 0 || meses > 120) return { compradoEm: compra, garantiaMeses: null, garantiaAte: null };
    const inteiro = Math.trunc(meses);
    return { compradoEm: compra, garantiaMeses: inteiro, garantiaAte: compra && inteiro > 0 ? somarMeses(compra, inteiro) : null };
  }

  function adicionar({ nome, marca = '', modelo = '', categoria = '', local = '', compradoEm = null, garantiaMeses = null, valor = null, obs = '', serie = '', comprovante = '', pedido = null, consumoMes = null, potenciaW = null, horasDia = null } = {}) {
    const n = limpar(nome, 60);
    if (!n) return erro('Informe o nome do equipamento.');
    if (E.itens.some((i) => i.nome.toLowerCase() === n.toLowerCase())) return erro('Já existe um equipamento com esse nome.');
    if (E.itens.length >= 100) return erro('O cadastro chegou a 100 equipamentos.');
    const d = datasDe(compradoEm, garantiaMeses);
    const v = Number(valor);
    const item = {
      id: ++E.seq, nome: n, marca: limpar(marca, 40), modelo: limpar(modelo, 40), categoria: limpar(categoria, 30), local: limpar(local, 40),
      ...d, valor: Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null, obs: limpar(obs, 200),
      serie: limpar(serie, 40), comprovante: limpar(comprovante, 200), pedido: normalizarPedido(pedido),
      consumoMes: numPositivo(consumoMes), potenciaW: numPositivo(potenciaW), horasDia: numPositivo(horasDia),
      criadoEm: agora(), manutencoes: [], preventivas: [],
    };
    E.itens.push(item); salvarEstado();
    return bom(item.nome + ' entrou no cadastro.' + (item.garantiaAte ? ' Garantia até ' + dm(item.garantiaAte) + '.' : ''), { id: item.id });
  }

  function editar(id, dados = {}) {
    const i = achar(id);
    if (!i) return erro('Equipamento não encontrado.');
    const n = dados.nome !== undefined ? limpar(dados.nome, 60) : i.nome;
    if (!n) return erro('Informe o nome do equipamento.');
    if (E.itens.some((x) => x !== i && x.nome.toLowerCase() === n.toLowerCase())) return erro('Já existe um equipamento com esse nome.');
    i.nome = n;
    for (const campo of ['marca', 'modelo', 'categoria', 'local', 'obs']) {
      if (dados[campo] !== undefined) i[campo] = limpar(dados[campo], campo === 'obs' ? 200 : 40);
    }
    if (dados.compradoEm !== undefined || dados.garantiaMeses !== undefined) {
      const d = datasDe(dados.compradoEm !== undefined ? dados.compradoEm : i.compradoEm, dados.garantiaMeses !== undefined ? dados.garantiaMeses : i.garantiaMeses);
      Object.assign(i, d);
    }
    if (dados.valor !== undefined) {
      const v = Number(dados.valor);
      i.valor = Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
    }
    for (const campo of ['serie', 'comprovante']) {
      if (dados[campo] !== undefined) i[campo] = limpar(dados[campo], campo === 'comprovante' ? 200 : 40);
    }
    if (dados.pedido !== undefined) i.pedido = normalizarPedido(dados.pedido);
    for (const campo of ['consumoMes', 'potenciaW', 'horasDia']) {
      if (dados[campo] !== undefined) i[campo] = numPositivo(dados[campo]);
    }
    salvarEstado();
    return bom(i.nome + ' atualizado.' + (i.garantiaAte ? ' Garantia até ' + dm(i.garantiaAte) + '.' : ''));
  }

  function remover(id) {
    const antes = E.itens.length;
    E.itens = E.itens.filter((i) => i.id !== Number(id));
    if (E.itens.length === antes) return erro('Equipamento não encontrado.');
    salvarEstado();
    return bom('Equipamento removido do cadastro.');
  }

  /** Manutenção feita entra no histórico, avança a preventiva do mesmo tipo e anota o custo nos
   * gastos. Com eventoId, a repetição do mesmo acontecimento não duplica registro nem despesa. */
  function registrarManutencao(id, { tipo = '', em = null, custo = null, quem = '', obs = '', eventoId = null } = {}) {
    const i = achar(id);
    if (!i) return erro('Equipamento não encontrado.');
    const ev = eventoId ? String(eventoId).slice(0, 60) : null;
    if (ev) {
      const ja = (i.manutencoes || []).find((m) => m.eventoId === ev) || (E.itens || []).flatMap((x) => x.manutencoes || []).find((m) => m.eventoId === ev);
      if (ja) return bom('Manutenção de ' + i.nome + ' já estava registrada em ' + dm(ja.em) + '.', { id: i.id, repetido: true });
    }
    const data = /^\d{4}-\d{2}-\d{2}$/.test(String(em || '')) ? em : hojeSP(agora());
    const c = Number(custo);
    const registro = { tipo: limpar(tipo, 40) || 'manutenção', em: data, custo: Number.isFinite(c) && c > 0 ? Math.round(c * 100) / 100 : null, quem: limpar(quem, 40), obs: limpar(obs, 120), ...(ev ? { eventoId: ev } : {}) };
    i.manutencoes = [...(Array.isArray(i.manutencoes) ? i.manutencoes : []), registro].slice(-100);
    for (const p of i.preventivas || []) {
      if (p.tipo === registro.tipo) { p.ultimaEm = data; p.proximaEm = somarMeses(data, p.aCadaMeses); }
    }
    salvarEstado();
    let gasto = '';
    if (registro.custo && extras && typeof extras.adicionarGasto === 'function') {
      try { extras.adicionarGasto(registro.custo, 'casa', 'manutenção ' + i.nome, { dia: data, eventoId: ev || undefined }); gasto = ' Custo anotado nos gastos.'; }
      catch { gasto = ' Não consegui anotar o custo nos gastos.'; }
    }
    return bom('Manutenção de ' + i.nome + ' registrada em ' + dm(data) + '.' + gasto, { id: i.id, repetido: false });
  }

  /** Preventiva: tipo de manutenção a cada N meses. Próxima data calculada a partir da última. */
  function configurarPreventiva(id, { tipo, aCadaMeses, ultimaEm = null } = {}) {
    const i = achar(id);
    if (!i) return erro('Equipamento não encontrado.');
    const t = limpar(tipo, 40);
    const meses = Number(aCadaMeses);
    if (!t || !Number.isFinite(meses) || meses < 1 || meses > 60) return erro('Informe o tipo de manutenção e o intervalo de 1 a 60 meses.');
    const ultima = /^\d{4}-\d{2}-\d{2}$/.test(String(ultimaEm || '')) ? ultimaEm : null;
    i.preventivas = (Array.isArray(i.preventivas) ? i.preventivas : []).filter((p) => p.tipo !== t);
    i.preventivas.push({ tipo: t, aCadaMeses: meses, ultimaEm: ultima, proximaEm: somarMeses(ultima || hojeSP(agora()), meses) });
    salvarEstado();
    return bom('Manutenção preventiva de ' + i.nome + ': ' + t + ' a cada ' + meses + ' meses.');
  }

  function removerPreventiva(id, tipo) {
    const i = achar(id);
    if (!i) return erro('Equipamento não encontrado.');
    const antes = (i.preventivas || []).length;
    i.preventivas = (i.preventivas || []).filter((p) => p.tipo !== limpar(tipo, 40));
    if (i.preventivas.length === antes) return erro('Preventiva não encontrada.');
    salvarEstado();
    return bom('Preventiva removida.');
  }

  /** O que pede atenção: garantias vencidas e vencendo, preventivas vencidas e próximas. */
  function vencimentos({ diasGarantia = 30, diasPreventiva = 7 } = {}) {
    const hoje = hojeSP(agora());
    const saida = { garantiasVencidas: [], garantiasVencendo: [], preventivasVencidas: [], preventivasProximas: [] };
    for (const i of E.itens) {
      if (i.garantiaAte) {
        const dias = Math.round((Date.parse(i.garantiaAte + 'T23:59:59') - agora()) / DIA);
        const linha = { id: i.id, nome: i.nome, garantiaAte: i.garantiaAte, dias };
        if (dias < 0) saida.garantiasVencidas.push(linha);
        else if (dias <= diasGarantia) saida.garantiasVencendo.push(linha);
      }
      for (const p of i.preventivas || []) {
        if (!p.proximaEm) continue;
        const dias = Math.round((Date.parse(p.proximaEm + 'T23:59:59') - agora()) / DIA);
        const linha = { id: i.id, nome: i.nome, tipo: p.tipo, proximaEm: p.proximaEm, dias };
        if (dias < 0) saida.preventivasVencidas.push(linha);
        else if (dias <= diasPreventiva) saida.preventivasProximas.push(linha);
      }
    }
    const porPrazo = (a, b) => a.dias - b.dias;
    for (const k of Object.keys(saida)) saida[k].sort(porPrazo);
    return saida;
  }

  /** Lista para o painel, com situação da garantia e resumo das manutenções. */
  function listar() {
    const hoje = hojeSP(agora());
    return E.itens.map((i) => ({
      id: i.id, nome: i.nome, marca: i.marca, modelo: i.modelo, categoria: i.categoria, local: i.local,
      compradoEm: i.compradoEm, garantiaMeses: i.garantiaMeses, garantiaAte: i.garantiaAte, valor: i.valor, obs: i.obs,
      serie: i.serie || '', comprovante: i.comprovante || '', pedido: i.pedido || null,
      consumoMes: i.consumoMes ?? null, potenciaW: i.potenciaW ?? null, horasDia: i.horasDia ?? null,
      garantia: !i.garantiaAte ? (i.garantiaMeses === 0 ? 'sem garantia' : 'desconhecida') : i.garantiaAte < hoje ? 'vencida em ' + dm(i.garantiaAte) : 'até ' + dm(i.garantiaAte),
      preventivas: (i.preventivas || []).map((p) => ({ ...p })),
      manutencoes: (i.manutencoes || []).slice(-5).reverse().map((m) => ({ ...m })),
      totalManutencoes: (i.manutencoes || []).length,
    }));
  }

  function textoGarantias() {
    const v = vencimentos();
    const linhas = [];
    for (const g of v.garantiasVencendo) linhas.push('• ' + g.nome + ': garantia até ' + dm(g.garantiaAte) + ' (' + g.dias + ' dias)');
    for (const g of v.garantiasVencidas.slice(0, 6)) linhas.push('• ' + g.nome + ': garantia vencida em ' + dm(g.garantiaAte));
    if (!linhas.length) return '🛡️ Nenhuma garantia perto do vencimento.' + (E.itens.length ? '' : ' Cadastre equipamentos no painel, em Casa.');
    return ['🛡️ *Garantias*', ...linhas].join('\n');
  }

  function textoManutencoes() {
    const v = vencimentos();
    const linhas = [];
    for (const m of v.preventivasVencidas) linhas.push('🔴 ' + m.nome + ': ' + m.tipo + ' vencida (' + dm(m.proximaEm) + ')');
    for (const m of v.preventivasProximas) linhas.push('• ' + m.nome + ': ' + m.tipo + ' em ' + dm(m.proximaEm) + ' (' + m.dias + ' dias)');
    if (!linhas.length) return '🛠️ Nenhuma manutenção preventiva vencendo.';
    return ['🛠️ *Manutenções da casa*', ...linhas].join('\n');
  }

  function comando(t, bruto = t) {
    const s = String(t || '').trim().toLowerCase();
    if (/^equipamentos?$/.test(s)) {
      if (!E.itens.length) return '🏠 Nenhum equipamento cadastrado. Use o painel, em Casa, para cadastrar.';
      return ['🏠 *Equipamentos da casa*', ...E.itens.slice(0, 12).map((i) => '• ' + i.nome + (i.marca ? ' ' + i.marca : '') + ' — ' + i.garantia)].join('\n');
    }
    if (/^garantias?$/.test(s)) return textoGarantias();
    if (/^(?:manutencoes|manutencao pendente|manutencoes pendentes)$/.test(s)) return textoManutencoes();
    const hist = s.match(/^historico de manutencao (.+)$/);
    if (hist) {
      const i = acharPeloNome(hist[1]);
      if (!i) return 'Não achei esse equipamento no cadastro.';
      const m = i.manutencoes || [];
      if (!m.length) return i.nome + ' ainda não tem manutenção registrada.';
      return ['🛠️ *Manutenções de ' + i.nome + '*', ...m.slice(-10).reverse().map((x) => '• ' + dm(x.em) + ' — ' + x.tipo + (x.custo ? ' — R$ ' + x.custo.toFixed(2).replace('.', ',') : '') + (x.quem ? ' (' + x.quem + ')' : ''))].join('\n');
    }
    const novo = s.match(/^cadastr[a]? equipamento (.+?)$/);
    if (novo) {
      const texto = String(bruto || novo[1]).trim();
      const g = texto.match(/garantia\s+(\d{1,3})\s+meses/i);
      const nome = texto.replace(/,?\s*garantia\s+\d{1,3}\s+meses/i, '').trim();
      return adicionar({ nome, garantiaMeses: g ? Number(g[1]) : null }).texto;
    }
    return null;
  }

  /** Vínculo do equipamento com o pedido de compra (loja, número, item): origem rastreável. */
  function vincularPedido(id, pedido) {
    const i = achar(id);
    if (!i) return erro('Equipamento não encontrado.');
    const p = normalizarPedido(pedido);
    if (!p) return erro('Informe a loja ou o número do pedido.');
    i.pedido = { ...(i.pedido || {}), ...p };
    salvarEstado();
    return bom(i.nome + ' vinculado ao pedido ' + (p.numero || p.loja) + '.', { id: i.id });
  }

  /** Alertas de garantia e manutenção com ID persistente: reexecutar (inclusive após
   * reinício) não reenvia o mesmo alerta. O envio é injetado — nos testes, outbox simulado;
   * daqui nunca sai mensagem real. */
  async function alertas({ enviar = null, diasGarantia = 30, diasPreventiva = 7, agora: ms = agora() } = {}) {
    E.alertas = E.alertas && typeof E.alertas === 'object' && !Array.isArray(E.alertas) ? E.alertas : {};
    const v = vencimentos({ diasGarantia, diasPreventiva });
    const pendentes = [];
    for (const g of v.garantiasVencendo) pendentes.push({ chave: 'garantia:' + g.id + ':' + g.garantiaAte, texto: '⚠️ Garantia de ' + g.nome + ' vence em ' + dm(g.garantiaAte) + ' (' + g.dias + ' dias).' });
    for (const g of v.garantiasVencidas) pendentes.push({ chave: 'garantia-vencida:' + g.id + ':' + g.garantiaAte, texto: '🔴 Garantia de ' + g.nome + ' venceu em ' + dm(g.garantiaAte) + '.' });
    for (const m of v.preventivasVencidas) pendentes.push({ chave: 'manutencao:' + m.id + ':' + m.tipo + ':' + m.proximaEm, texto: '🔴 ' + m.nome + ': ' + m.tipo + ' vencida desde ' + dm(m.proximaEm) + '.' });
    for (const m of v.preventivasProximas) pendentes.push({ chave: 'manutencao:' + m.id + ':' + m.tipo + ':' + m.proximaEm, texto: '🛠️ ' + m.nome + ': ' + m.tipo + ' em ' + dm(m.proximaEm) + ' (' + m.dias + ' dias).' });
    const novos = pendentes.filter((p) => !E.alertas[p.chave]);
    for (const n of novos) E.alertas[n.chave] = ms;
    if (novos.length) salvarEstado();
    if (novos.length && typeof enviar === 'function') {
      try { await enviar(novos.map((n) => n.texto).join('\n')); }
      catch { /* outbox indisponível: o alerta fica registrado e sai na próxima */ }
    }
    return { novos: novos.length, total: pendentes.length, textos: novos.map((n) => n.texto) };
  }

  return { adicionar, editar, remover, listar, achar, acharPeloNome, registrarManutencao, configurarPreventiva, removerPreventiva, vencimentos, vincularPedido, alertas, comando, textoGarantias, textoManutencoes };
}

module.exports = { criarEquipamentos, somarMeses };
