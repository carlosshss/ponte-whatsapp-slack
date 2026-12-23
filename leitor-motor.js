'use strict';
/**
 * O motor da leitura dos apps: a parte mecânica. Fila do celular (um app por vez, o que o dono pede na frente, sem
 * repetir), horários, retomada, a volta das lojas pela lista, medição e fotos dos encartes.
 *
 * Não compara preço, não guarda oferta, não avisa ninguém: o que saiu de cada leitura vai para `entregar(evento)`, e quem
 * recebe decide (apps-casa.js). O mesmo motor roda dentro da Ponte ou no processo separado (leitor.js).
 *
 * Eventos: { tipo: 'mercado', loja, r, medida, digests } | { tipo: 'fotos', loja, produtos, digests }
 *   | { tipo: 'item', itemChave, item, respostas, novas, registrar, ciclos, pedidos }
 *   | { tipo: 'folha', chave, marca, titulo, folha, ferias, semPeriodo, mudou } | { tipo: 'folhaFim', codigo, motivo, leuLista, naLista, lidas, faltam, falhas, dobradas, pedidos }
 *   | { tipo: 'lote', alvo, tipoLote, mercados, lojas, volta, pedidos, fechou, rs }
 * Amazon, Mercado Livre e Shopee são lidas só pela busca de cada item da lista (decisão do dono, 23/12/2026): as ofertas delas
 * saem dessa busca (apps-casa.js). Não há leitura de páginas de promoção; o que ficou gravado dela é esquecido (esquecerPromocoes).
 * `dados` (gravado por quem chama): { apps, horarios, feitos, leituras, cicloLojas, itensParciais, paginasLidas }.
 * `folhas()` devolve as folhas de pagamento que a Ponte já tem ([{ chave, marca }]); null = a Ponte não guarda folhas e nada é lido.
 * `lista()` devolve os itens prontos para procurar: [{ chave, nome, termo, termoChave, item }], ou null se ainda não há lista.
 */
const horaSp = require('./hora-sp');
const L = require('./marketplaces/apps-leitores');
const { MERCADOS, LOJAS } = require('./marketplaces/apps-celular');
const LA = require('./leitura-apps');
const { criarCicloLojas } = require('./ciclo-lojas');

const HORA = 3600000;
const PADRAO = { mercados: ['07:00', '12:00', '18:00'], lojas: ['09:00', '14:00', '20:00'] };
/** Registro antigo das promoções de página (leituras['promocoes:<loja>']): hoje só serve para reconhecer e jogar fora. */
const lojaDasPromocoes = (id) => (String(id).startsWith('promocoes:') ? String(id).slice(10) : null);
/** Tira dos dados gravados o que era das páginas de promoção, para não reabrir leitura nem aparecer como problema. */
function esquecerPromocoes(A) {
  if (A.feitos) delete A.feitos.promocoes;
  for (const k of Object.keys(A.leituras || {})) if (lojaDasPromocoes(k)) delete A.leituras[k];
  for (const c of Object.values(A.cicloLojas || {})) if (c && typeof c === 'object') { delete c.promocoes; delete c.promocoesLidas; }
}
/** Folhas de pagamento no Wiipo: uma conferência por dia, antes dos mercados. A lista basta quando não há nada novo. */
const FOLHA = { horarios: ['06:30'], meses: 12, confirmar: 20 * HORA, mensalACada: 7 * 24 * HORA, falhas: 3 };
const ROTULO_GRUPO = { mercados: 'Ofertas dos mercados', lojas: 'Preços das lojas' };
const horariosDe = (A) => ({ mercados: A.horarios?.mercados || PADRAO.mercados, lojas: A.horarios?.lojas || PADRAO.lojas });

/** "7, 12, 18" ou "07:00 12:30" → ['07:00', '12:30']. null se não der para entender. */
function lerHorarios(texto) {
  const partes = String(texto ?? '').toLowerCase().replace(/\be\b/g, ' ').split(/[\s,;]+/).filter(Boolean);
  if (!partes.length || partes.length > 8) return null;
  const saida = [];
  for (const p of partes) {
    const m = p.match(/^(\d{1,2})(?:(?::|h)(\d{2})?)?$/);
    if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) return null;
    saida.push(m[1].padStart(2, '0') + ':' + (m[2] || '00'));
  }
  return [...new Set(saida)].sort();
}

/** Próximo horário real (America/Sao_Paulo) de uma lista ['07:00', '12:00']. */
function proximoHorario(lista, em) {
  const p = horaSp.partes(em);
  if (!p || !Array.isArray(lista) || !lista.length) return null;
  const minutos = lista.map((h) => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; })
    .filter((m) => m != null).sort((a, b) => a - b);
  if (!minutos.length) return null;
  const atual = p.hora * 60 + p.minuto;
  const hoje = minutos.find((m) => m > atual);
  const alvo = hoje ?? minutos[0];
  const dia = horaSp.dia(em);
  const base = horaSp.inicioDoDia(hoje !== undefined || alvo > atual ? dia : horaSp.somarDias(dia, 1));
  return base + alvo * 60000;
}
const jobDoApp = (job, id) => job.chave === 'mercado:' + id || (id === 'folha' && job.chave === 'folha') || (job.chave.startsWith('item:') && !!job.chave.split(':')[2]?.split('+').includes(id));
/**
 * O que o painel mostra, a partir dos dados gravados e da situação da fila ({ atual, progresso, fila }). Não lê nada de fora:
 * serve à Ponte com os dados dela e, com o leitor separado, com a última cópia que ele mandou.
 */
function montarPainel(A, { atual = null, progresso = null, fila = [] }, agora = Date.now) {
  const diario = LA.criarDiarioDeLeituras({ dados: A.leituras, agora });
  const emFila = (loja) => fila.some((j) => jobDoApp(j, loja));
  const hs = horariosDe(A);
  const naFilaDe = (id) => fila.filter((j) => jobDoApp(j, id));
  const apps = [...MERCADOS, ...LOJAS].map((id) => {
    const a = A.apps[id] || {}, mercado = !!L.NOMES[id].mercado, grupo = mercado ? 'mercados' : 'lojas';
    const naFila = emFila(id);
    const lendo = !!atual && jobDoApp(atual, id);
    const motivo = a.motivo || null;
    const status = lendo ? 'lendo' : naFila ? 'na_fila' : motivo && a.parcial ? 'parcial' : motivo ? (/bloquead|tela bloqueada|desbloqueie|celular.*bloqueado/i.test(motivo) ? 'bloqueado' : 'falhou')
      : a.em ? 'atualizado' : a.tentou ? 'tentou' : 'nunca_lido';
    const ciclo = a.ultimoCiclo || null;
    const compat = typeof a.compat === 'number' ? a.compat : (typeof ciclo?.itensCompativeis === 'number' ? ciclo.itensCompativeis : null);
    const filaFonte = naFilaDe(id);
    const proximoJob = filaFonte[0] || null;
    return { id, nome: L.NOMES[id].nome, origem: 'app ' + L.NOMES[id].de, mercado, grupo,
      ultima: a.em || 0, ultimoSucesso: a.ultimoSucesso || a.em || 0, ultimaTentativa: a.tentou || a.em || 0,
      produtos: a.n || 0, unidade: mercado ? 'ofertas lidas' : 'anuncios lidos', unidadeSingular: mercado ? 'oferta lida' : 'anuncio lido',
      status, motivo, naFila, lendo, encartes: a.encartes || null,
      leitura: diario.resumo(id, { sucessoAntigo: a.ultimoSucesso || a.em || 0 }), medicao: A.leituras[id]?.ultima || null,
      naFilaQuantidade: filaFonte.length + (lendo ? 1 : 0),
      itemCorrente: lendo ? (atual.rotulo || null) : (proximoJob ? (proximoJob.rotulo || null) : null),
      tipoCiclo: ciclo?.tipo || null, cicloTipo: ciclo?.tipo || null,
      resultadosCiclo: typeof ciclo?.resultados === 'number' ? ciclo.resultados : null,
      anunciosTotais: typeof ciclo?.anuncios === 'number' ? ciclo.anuncios : null,
      ofertasTotais: typeof ciclo?.ofertas === 'number' ? ciclo.ofertas : null,
      itensCompativeis: compat, compat,
      ultimoCiclo: ciclo,
      proximoEm: proximoHorario(hs[grupo], agora()), horarios: hs[grupo] };
  });
  const filaInfo = { total: fila.length + (atual ? 1 : 0), aguardando: fila.length, lendo: atual ? { chave: atual.chave, rotulo: atual.rotulo } : null };
  return {
    progresso, naFila: fila.length, totalNaFila: filaInfo.total, fila: filaInfo, atual: atual ? { chave: atual.chave, rotulo: atual.rotulo } : null,
    lendo: !!atual, ultima: A.ultima || null, ultimoCicloConcluido: A.ultima || null, horarios: hs,
    grupos: { mercados: { ultimoSucesso: Math.max(0, ...apps.filter((x) => x.grupo === 'mercados').map((x) => x.ultimoSucesso)), proximoEm: proximoHorario(hs.mercados, agora()),
      naFila: apps.filter((x) => x.grupo === 'mercados').reduce((s, x) => s + x.naFilaQuantidade, 0), lendo: apps.some((x) => x.grupo === 'mercados' && x.lendo) },
      lojas: { ultimoSucesso: Math.max(0, ...apps.filter((x) => x.grupo === 'lojas').map((x) => x.ultimoSucesso)), proximoEm: proximoHorario(hs.lojas, agora()),
      naFila: apps.filter((x) => x.grupo === 'lojas').reduce((s, x) => s + x.naFilaQuantidade, 0), lendo: apps.some((x) => x.grupo === 'lojas' && x.lendo) } },
    apps,
    folha: { lendo: atual?.chave === 'folha', naFila: fila.some((j) => j.chave === 'folha'), leitura: diario.resumo('folha'), ultima: A.leituras.folha?.ultima || null, proximoEm: proximoHorario(FOLHA.horarios, agora()) },
  };
}
/** Apps que pediram algo que só o dono resolve, para o aviso de saúde. */
function problemasDe(A) {
  return Object.entries(A.apps).flatMap(([id, a]) => a.motivo && !a.parcial && L.NOMES[id] ? [{ app: L.NOMES[id].nome, motivo: a.motivo }] : []);
}

/** Uma linha por app na lista de conexões do painel (saúde): última leitura e o motivo quando falhou. */
function conexoesDe(A, agora = Date.now) {
  const diario = LA.criarDiarioDeLeituras({ dados: A.leituras, agora });
  return [...MERCADOS, ...LOJAS].map((id) => {
    const a = A.apps[id] || {}, n = L.NOMES[id];
    return { nome: 'App ' + n.de, capacidade: n.mercado ? 'Ofertas do mercado, só leitura' : 'Busca e preço, só leitura',
      estado: a.parcial ? 'Lido em parte' : a.motivo ? a.motivo : a.em ? 'Leitura feita' : 'Ainda não lido', em: a.em || null, falhou: !!a.motivo && !a.parcial,
      leitura: diario.resumo(id, { sucessoAntigo: a.ultimoSucesso || a.em || 0 })?.frase || null };
  });
}


function alvosDe(alvo) {
  if (alvo === 'mercados') return { mercados: MERCADOS, lojas: [] };
  if (alvo === 'lojas') return { mercados: [], lojas: LOJAS };
  if (alvo === 'folha') return { mercados: [], lojas: [], folha: true };
  if (alvo === 'tudo') return { mercados: MERCADOS, lojas: LOJAS };
  // painel antigo: as lojas não têm mais página de promoção, então o pedido vira a atualização pela lista
  if (alvo === 'promocoes') return { mercados: [], lojas: LOJAS };
  if (LOJAS.includes(lojaDasPromocoes(alvo))) return { mercados: [], lojas: [lojaDasPromocoes(alvo)] };
  if (MERCADOS.includes(alvo)) return { mercados: [alvo], lojas: [] };
  if (LOJAS.includes(alvo)) return { mercados: [], lojas: [alvo] };
  return null;
}
function validarHorarios(grupo, texto) {
  if (!PADRAO[grupo]) return { ok: false, mensagem: 'Não conheço esse horário.' };
  const horarios = lerHorarios(texto);
  if (!horarios) return { ok: false, mensagem: 'Não entendi os horários. Escreva assim: 7, 12, 18.' };
  return { ok: true, horarios, mensagem: `${ROTULO_GRUPO[grupo]}: ${horarios.join(', ')}.` };
}

function criarMotor({ dados: A, salvar = () => {}, apps, fotos: fotosEncarte, lista = () => [], folhas = () => null, querSair = () => false, entregar, contarCompativeis = () => null, depoisDasFotos = async () => {}, aoMudar = () => {}, antesDeCada = null, pontos = null, recuperar = [], log = () => {}, agora = Date.now }) {
  for (const k of ['apps', 'horarios', 'feitos', 'leituras', 'cicloLojas', 'itensParciais']) A[k] = A[k] || {};
  const horarios = () => horariosDe(A);
  const diario = LA.criarDiarioDeLeituras({ dados: A.leituras, agora });
  esquecerPromocoes(A);
  const ciclos = criarCicloLojas({ dados: A.cicloLojas, parciais: A.itensParciais, agora });
  for (const ev of recuperar) refazer(ev);
  // leitura já fechada não tem de onde continuar: o ponto que sobrou dela é lixo de uma queda no último instante
  if (pontos) for (const loja of MERCADOS) if (diario.de(loja).ultima?.situacao !== 'lendo') pontos.limpar(loja);
  // as lojas não guardam ponto de leitura: o que havia era das páginas de promoção
  if (pontos) for (const loja of LOJAS) pontos.limpar(loja);
  // leitura aberta no disco = cortada pelo reinício: diz isso no painel em vez de deixar o "Atualizado" antigo
  for (const loja of diario.fecharCortadas()) {
    if (loja === 'folha') { diario.marcarRepeticao('folha', agora()); continue; } // as folhas já entregues não são lidas de novo
    const u = diario.de(loja).ultima;
    A.apps[loja] = { ...A.apps[loja], motivo: LA.frasePorque(u), parcial: u.situacao === 'parcial' };
    if (pontos?.ler(loja)) diario.marcarRepeticao(loja, agora(), u.tentativa); // continua de onde parou: não conta como falha
    else if (u.pedido === 'dono' && MERCADOS.includes(loja)) diario.marcarRepeticao(loja, agora()); // o horário tem a retomada dele
  }
  // volta das lojas que o reinício cortou: continua do item seguinte em vez de recomeçar a lista
  for (const loja of LOJAS) {
    const c = ciclos.aberto(loja);
    if (!c) continue;
    if (!ciclos.recente(loja)) { ciclos.fechar(loja); continue; }
    const comecou = (diario.de(loja).ultima?.inicio || 0) >= c.inicio;
    diario.marcarRepeticao(loja, agora(), ...(comecou ? [] : [1]));
  }

  // ---------- a fila do celular ----------
  const fila = [];
  let atual = null, rodando = false, cancelando = false;
  const lotes = [];

  function priorizar(job) {
    const i = fila.indexOf(job);
    if (i < 0 || job.dono) return;
    fila.splice(i, 1);
    job.dono = true;
    inserir(job);
  }

  function pedir(job) {
    const cobre = (j, k) => j.chave === k.chave || (!!j.lojas && !!k.volta && j.termo === k.termo && k.lojas.every((l) => j.lojas.includes(l)));
    const igual = (atual && cobre(atual, job)) ? atual : fila.find((j) => cobre(j, job));
    if (igual) {
      if (job.dono) priorizar(igual);
      if (job.pedido) igual.pedidos.push(job.pedido);
      return igual;
    }
    let pronto;
    const novo = { ...job, pedidos: job.pedido ? [job.pedido] : [], promessa: new Promise((ok) => { pronto = ok; }) };
    novo.pronto = pronto;
    // a volta por mais lojas engole a busca menor do mesmo item que ainda espera na fila
    if (novo.volta) for (const menor of fila.filter((j) => j.volta && cobre(novo, j))) {
      fila.splice(fila.indexOf(menor), 1);
      novo.dono = novo.dono || menor.dono;
      novo.pedidos.push(...menor.pedidos);
      novo.promessa.then(menor.pronto);
    }
    inserir(novo);
    setImmediate(trabalhar);
    return novo;
  }
  function inserir(job) {
    const i = job.dono ? fila.findIndex((j) => !j.dono) : -1;
    if (i < 0) fila.push(job); else fila.splice(i, 0, job);
  }
  async function trabalhar() {
    if (rodando) return;
    rodando = true;
    try {
      while (fila.length) {
        atual = fila.shift();
        cancelando = false;
        aoMudar();
        if (antesDeCada) await antesDeCada(); // o leitor separado aproveita o intervalo entre dois trabalhos para reiniciar
        let r = null;
        try { r = await atual.rodar(atual); }
        catch (e) { log(`! apps: ${atual.chave}: ${e.message}`); }
        const feito = atual;
        atual = null;
        feito.pronto(r);
      }
      aoMudar();
    } finally { rodando = false; }
  }
  /** Tira da fila os trabalhos de um pedido ou de um alvo; o que está rodando para na próxima tela. Devolve quantos parou. */
  function cancelar({ pedido = null, alvo = null }) {
    const quais = alvo ? alvosDe(alvo) : null;
    if (alvo && !quais) return 0;
    const doLote = new Set(lotes.filter((l) => pedido && l.pedidos.length === 1 && l.pedidos[0] === pedido).flatMap((l) => l.jobs));
    const alvos = quais ? [...quais.mercados, ...quais.lojas, ...(quais.folha ? ['folha'] : [])] : [];
    const meu = (j) => (quais ? (j.chave.startsWith('item:') ? j.lojas.every((l) => alvos.includes(l)) : alvos.some((l) => jobDoApp(j, l)))
      : j.pedidos.length ? j.pedidos.every((p) => p === pedido) : doLote.has(j) && !lotes.some((l) => !l.pedidos.includes(pedido) && l.jobs.includes(j)));
    const fora = fila.filter(meu);
    for (const j of fora) {
      fila.splice(fila.indexOf(j), 1);
      if (j.itemChave) ciclos.marcarItem(j.itemChave, j.lojas.map((loja) => ({ loja, codigo: 'cancelado' })), { soPendente: true });
      j.pronto(null);
    }
    const parando = !!atual && meu(atual);
    if (parando) cancelando = true;
    if (fora.length || parando) { log(`apps: leitura cancelada (${fora.length + (parando ? 1 : 0)})`); aoMudar(); }
    return fora.length + (parando ? 1 : 0);
  }

  /** "Encartes: 4 lidos, 10 páginas, parou por fim do encarte, 3 já vistas" a partir do resumo do leitor de encartes. */
  function textoDosEncartes(e) {
    if (!e || typeof e !== 'object') return null;
    const n = (v, um, varios) => `${v} ${v === 1 ? um : varios}`;
    const porque = { fim: 'fim do encarte', repetiu: 'página repetida', teto: 'limite de páginas', erro: 'erro' }[e.parou];
    if (!e.parou) return 'Encartes: nenhum encontrado';
    return `Encartes: ${n(e.encartes || 0, 'lido', 'lidos')}, ${n(e.paginas || 0, 'página', 'páginas')}, parou por ${porque || e.parou}`
      + (e.puladas > 0 ? `, ${n(e.puladas, 'já vista', 'já vistas')}` : '');
  }
  /**
   * Guarda o resultado de uma leitura no cartão do app. `situacao`: 'completa' é a única que vira "Atualizado";
   * 'parcial' guarda o que leu sem contar como sucesso; 'lendo' é um item no meio da volta das lojas (só soma).
   */
  function anotarApp(loja, r, somar, tipoCiclo = 'mercado', medida = null) {
    anotarCiclo(loja, r, somar, tipoCiclo, medida);
    if (tipoCiclo === 'mercado' && (r.encartes || !r.codigo)) A.apps[loja] = { ...A.apps[loja], encartes: textoDosEncartes(r.encartes) };
  }
  function anotarCiclo(loja, r, somar, tipoCiclo, medida) {
    const antes = A.apps[loja] || {};
    const t = agora();
    // uma busca avulsa não conserta uma volta que ficou pela metade: o cartão continua "em parte"
    const situacao = medida?.situacao || (antes.parcial && tipoCiclo !== 'mercado' ? 'lendo' : null) || (r.codigo && r.produtos?.length ? 'parcial' : 'completa');
    const produtos = Array.isArray(r.produtos) ? r.produtos.length : 0;
    const compat = contarCompativeis(r.produtos || []);
    if (produtos) {
      const mesmoLote = !!(somar && antes.lote === somar);
      const motivo = situacao === 'parcial' ? LA.frasePorque(medida || r) : null;
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t,
        ...(situacao === 'completa' ? { em: t, ultimoSucesso: t, motivo: null, parcial: false } : {}),
        ...(situacao === 'parcial' ? { motivo, parcial: true } : {}),
        n: (mesmoLote ? (antes.n || 0) : 0) + produtos,
        compat: mesmoLote && typeof antes.compat === 'number' ? antes.compat + compat : compat,
        lote: somar || null,
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: produtos, anuncios: produtos, ofertas: produtos, itensCompativeis: compat, status: situacao === 'parcial' ? 'parcial' : 'ok', ...(motivo ? { motivo } : {}) } };
    } else if (r.codigo === 'semProduto' && somar && antes.lote === somar && antes.n) {
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t,
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: 0, anuncios: 0, ofertas: 0, itensCompativeis: 0, status: 'ok' } };
    } else {
      const motivo = r.motivo || L.fraseDoMotivo(loja, 'semProduto');
      A.apps[loja] = { ...antes, tentou: t, ultimaTentativa: t, ultimoSucesso: antes.ultimoSucesso || antes.em || 0,
        ...(situacao === 'lendo' ? {} : { motivo, parcial: situacao === 'parcial' }),
        ...(somar && antes.lote !== somar && situacao === 'lendo' ? { n: 0, compat: null, lote: somar } : {}),
        ultimoCiclo: { tipo: tipoCiclo, em: t, resultados: 0, anuncios: 0, ofertas: 0, itensCompativeis: 0, status: 'falhou', motivo } };
    }
  }

  // ---------- a volta das lojas pela lista ----------
  /** Atualiza a medição da volta depois de cada item, para o reinício no meio não apagar o que já foi contado. */
  function medirLoja(loja) {
    if (!ciclos.aberto(loja)) return;
    const d = diario.de(loja);
    if (d.ultima?.situacao !== 'lendo') return;
    Object.assign(d.ultima, { itens: ciclos.medir(loja).itens });
  }
  function comecarLojas(lojas, job) {
    for (const loja of lojas) {
      if (!ciclos.aberto(loja) || diario.de(loja).ultima?.situacao === 'lendo') continue;
      diario.comecar(loja, { tipo: 'lojas', pedido: job.dono ? 'dono' : 'horario', horario: job.dono ? null : A.feitos.lojas || null });
      medirLoja(loja);
    }
  }
  /** Fim da volta de uma loja: só é "Atualizado" quando a lista terminou. */
  function fecharLoja(loja) {
    const medida = ciclos.medir(loja, { acabou: true });
    if (!medida || !ciclos.aberto(loja)) return;
    const reg = diario.terminar(loja, { ...medida, motivo: medida.codigo && medida.codigo !== 'reinicio' ? L.fraseDoMotivo(loja, medida.codigo) : null });
    ciclos.fechar(loja);
    const a = A.apps[loja] || {}, t = agora();
    if (reg.situacao === 'completa' && a.n > 0) A.apps[loja] = { ...a, em: t, ultimoSucesso: t, motivo: null, parcial: false };
    else if (reg.situacao === 'completa') A.apps[loja] = { ...a, tentou: t, ultimaTentativa: t, motivo: null, parcial: false };
    else A.apps[loja] = { ...a, tentou: t, ultimaTentativa: t, parcial: reg.situacao === 'parcial',
      motivo: reg.situacao === 'parcial' && reg.itens ? `Procurei ${reg.itens.procurados} de ${reg.itens.total} itens da lista. ${LA.frasePorque(reg)}` : LA.frasePorque(reg) };
  }

  // ---------- trabalhos ----------
  /** Jornal/encarte lidos por imagem viram ofertas no mesmo histórico do app; só a página lida deixa de ser relida. */
  function ofertasDasFotos(loja, lidas) {
    const digests = lidas.map((f) => f.digest).filter(Boolean);
    if (digests.length && typeof apps.marcarLidas === 'function') apps.marcarLidas(loja, digests);
    return ofertasDosItens(loja, lidas.flatMap((f) => f.itens));
  }
  function ofertasDosItens(loja, itensLidos) {
    const ofertasLidas = [];
    for (const it of itensLidos) {
      const nome = String(it.produto || it.nome || '').trim().slice(0, 160), preco = Number(it.preco);
      if (nome.length < 3 || !(preco > 0)) continue;
      ofertasLidas.push({ loja, produto: nome, preco, de: null, quantidade: null, medida: null, pacote: null, kit: false, exclusiva: false, validade: it.validade || null, ...(it.validade && it.inicio ? { inicio: it.inicio } : {}), frete: null, condicao: null });
    }
    return ofertasLidas;
  }
  /** Fotos que esperavam a IA: lê as que já podem ser tentadas, sem abrir app nenhum. Uma rodada por vez. */
  let lendoFotos = null;
  function lerFotosPendentes() {
    if (lendoFotos) return lendoFotos;
    const lojas = fotosEncarte.lojasParaLer().filter((loja) => atual?.chave !== 'mercado:' + loja && !pontos?.ler(loja)); // a leitura em curso (ou a retomar) já cuida das dela
    if (!lojas.length) return Promise.resolve(0);
    lendoFotos = (async () => {
      let total = 0;
      for (const loja of lojas) {
        const lidas = await fotosEncarte.ler(loja);
        if (!lidas.length) continue;
        const produtos = ofertasDasFotos(loja, lidas);
        total += lidas.length;
        log(`apps: ${loja}: a IA voltou e leu ${lidas.length} páginas guardadas (${produtos.length} ofertas); faltam ${fotosEncarte.pendentes(loja)}`);
        corrigirEspera(loja, produtos.length);
        const decidido = await entregar({ tipo: 'fotos', loja, produtos, digests: lidas.map((f) => f.digest) });
        salvar();
        fotosEncarte.confirmar(lidas);
        await depoisDasFotos(decidido);
      }
      return total;
    })().catch((e) => { log('! apps: fotos guardadas: ' + e.message); return 0; }).finally(() => { lendoFotos = null; });
    return lendoFotos;
  }
  /** A leitura que só esperava a IA vira completa quando a última foto dela é lida. */
  function corrigirEspera(loja, novas) {
    const reg = diario.corrigir(loja, (u) => {
      if (!u.encartes?.paginas.esperandoIa) return;
      const p = u.encartes.paginas;
      p.esperandoIa = Math.min(p.esperandoIa, fotosEncarte.pendentes(loja));
      p.lidas = p.vistas - p.esperandoIa;
      if (!p.esperandoIa && u.parou === 'iaLimite') u.parou = 'terminou';
    });
    if (!reg) return;
    const a = A.apps[loja] || {};
    A.apps[loja] = { ...a, n: (a.n || 0) + novas, ...(a.parcial && reg.situacao === 'completa' ? { em: reg.fim, ultimoSucesso: reg.fim, motivo: null, parcial: false } : {}) };
  }

  function jobMercado(loja, dono) {
    return pedir({ chave: 'mercado:' + loja, dono, rotulo: `Lendo app ${L.NOMES[loja].de}…`, rodar: async () => {
      pontos?.abrir(loja);
      diario.comecar(loja, { pedido: dono ? 'dono' : 'horario', horario: dono ? null : A.feitos.mercados || null });
      salvar();
      let r;
      try { r = await apps.lerMercado(loja); }
      catch (e) { diario.terminar(loja, { parou: 'erro', codigo: 'erro', motivo: null }); pontos?.limpar(loja); throw e; }
      const produtos = [...(r.produtos || [])];
      for (const arq of r.capturas || []) fotosEncarte.guardar({ loja, arq, digest: r.digests?.[arq] || null });
      const lidas = await fotosEncarte.ler(loja);
      produtos.push(...ofertasDasFotos(loja, lidas));
      // página já lida que continua no app: as ofertas dela seguem valendo hoje, sem gastar a IA
      const jaTem = new Set(produtos.map((p) => p.produto + '|' + p.preco));
      produtos.push(...ofertasDosItens(loja, (r.jaLidas || []).flatMap((d) => fotosEncarte.ofertasDaPagina?.(loja, d) || [])).filter((p) => {
        const k = p.produto + '|' + p.preco;
        if (jaTem.has(k)) return false;
        if (loja === 'brasilAtacadista') jaTem.add(k); // as páginas do Jornal se sobrepõem: a mesma oferta está em duas
        return true;
      }));
      const visto = r.encartes || {};
      const naoLidas = Math.min(fotosEncarte.pendentes(loja), Math.max((r.capturas || []).length, visto.paginas || 0) + (visto.esperando || 0));
      const r2 = { ...r, produtos };
      const medida = diario.terminar(loja, LA.medirMercado(r, { esperandoIa: naoLidas }));
      anotarApp(loja, r2, null, 'mercado', medida);
      const decidido = await entregar({ tipo: 'mercado', loja, r: r2, medida, digests: lidas.map((f) => f.digest) });
      salvar();
      fotosEncarte.confirmar(lidas);
      pontos?.limpar(loja);
      return decidido;
    } });
  }
  function jobItem(pronto, lojas, dono, lote, { registrar = true, pedido = null } = {}) {
    const { termo, nome, chave: itemChave } = pronto;
    return pedir({ chave: `item:${pronto.termoChave}:${lojas.join('+')}`, termo: pronto.termoChave, itemChave, lojas, volta: !!lote.ciclo, dono, pedido, rotulo: `Procurando ${nome} nos apps…`, rodar: async (job) => {
      if (lote.ciclo) { comecarLojas(lojas, job); salvar(); }
      const respostas = [];
      const todas = async () => {
        for (const loja of lojas) {
          try { respostas.push(await apps.buscarNaLoja(loja, termo)); }
          catch (e) { log('! apps: ' + e.message); }
        }
      };
      if (apps.comTela) await apps.comTela(todas).catch((e) => log('! apps: ' + e.message)); else await todas();
      for (const loja of lojas) if (!respostas.some((r) => r.loja === loja)) respostas.push({ loja, produtos: [], codigo: 'celular', motivo: L.fraseDoMotivo(loja, 'celular') });
      // Um anúncio só entra na comparação com título real, preço positivo finito e frete válido ou desconhecido.
      const valido = (p) => p && typeof p.produto === 'string' && p.produto.trim().length >= 3 && Number.isFinite(p.preco) && p.preco > 0
        && (p.frete == null || (Number.isFinite(p.frete) && p.frete >= 0));
      for (const r of respostas) r.produtos = (r.produtos || []).filter(valido);
      const ev = { tipo: 'item', itemChave, item: pronto.item, respostas, novas: respostas.length, registrar, volta: !!lote.ciclo, tipoLote: lote.tipo || 'consulta_item',
        ciclos: Object.fromEntries(lojas.map((l) => [l, (lote.ciclo && ciclos.id(l)) || lote.id])), pedidos: job.pedidos };
      anotarItem(ev);
      // item que só esperava uma loja: o preço é decidido com o que as outras já tinham respondido
      if (lote.ciclo) respostas.push(...ciclos.juntar(itemChave, respostas));
      job.visto = respostas.map((r) => ({ loja: r.loja, codigo: r.codigo && r.codigo !== 'semProduto' ? 'erro' : null, produtos: { length: r.produtos.length } }));
      const decidido = await entregar(ev);
      if (decidido?.melhor) ciclos.marcarPreco(respostas.map((r) => r.loja), itemChave);
      salvar();
      return decidido;
    } });
  }
  /** Marca nos dados o que as lojas responderam para um item. */
  function anotarItem(ev) {
    const novas = ev.respostas.slice(0, ev.novas);
    for (const r of novas) anotarApp(r.loja, r, ev.ciclos[r.loja], ev.tipoLote, ev.volta ? { situacao: 'lendo' } : null);
    ciclos.marcarItem(ev.itemChave, novas).forEach(medirLoja);
  }
  // ---------- folhas de pagamento ----------
  const registroDasFolhas = () => (A.folhasLidas = A.folhasLidas || { lidas: {}, falhas: {}, mensalEm: 0 });
  /**
   * O que não precisa ser lido: o que a Ponte diz que tem e o que foi entregue há pouco. Depois disso vale só a Ponte: folha que
   * ela não conseguiu gravar volta a ser lida na conferência seguinte.
   */
  function folhasConhecidas() {
    const lidas = registroDasFolhas().lidas;
    for (const [k, v] of Object.entries(lidas)) if (agora() - v.em > FOLHA.confirmar) delete lidas[k];
    return { ...Object.fromEntries((folhas() || []).map((f) => [f.chave, f.marca])), ...Object.fromEntries(Object.entries(lidas).map(([k, v]) => [k, v.marca])) };
  }
  function anotarFolha(ev) { const R = registroDasFolhas(); R.lidas[ev.chave] = { em: agora(), marca: ev.marca }; delete R.falhas[ev.chave]; }
  function fecharFolhas(ev) {
    const R = registroDasFolhas();
    for (const k of ev.falhas || []) R.falhas[k] = (R.falhas[k] || 0) + 1;
    const antes = diario.de('folha').ultima?.tentativa || 1;
    diario.terminar('folha', { parou: ev.codigo ? LA.parouDoCodigo(ev.codigo, { abriu: ev.leuLista }) : 'terminou', codigo: ev.codigo, motivo: ev.motivo, folhas: { naLista: ev.naLista, lidas: ev.lidas, faltam: ev.faltam } });
    // parou só para dar a vez ou para reiniciar: continua logo, sem contar como falha
    if (['cedeu', 'reinicio'].includes(ev.codigo)) diario.marcarRepeticao('folha', agora(), antes);
  }
  function jobFolha(dono, pedido) {
    return pedir({ chave: 'folha', dono, pedido, rotulo: 'Lendo as folhas de pagamento…', rodar: async (job) => {
      const R = registroDasFolhas(), conferirMensal = !!job.dono || agora() - R.mensalEm > FOLHA.mensalACada;
      diario.comecar('folha', { tipo: 'folha', pedido: job.dono ? 'dono' : 'horario', horario: job.dono ? null : A.feitos.folha || null });
      salvar();
      const r = await apps.lerFolhas({ conhecidas: folhasConhecidas(), desde: horaSp.somarMeses(horaSp.dia(agora()).slice(0, 7), -FOLHA.meses), conferirMensal,
        pular: job.dono ? [] : Object.keys(R.falhas).filter((k) => R.falhas[k] >= FOLHA.falhas),
        // entre uma folha e outra: o que chegou na fila (mercados, lojas) passa na frente
        parar: () => (querSair() ? 'reinicio' : (job.dono ? fila.some((j) => j.dono) : fila.length) ? 'cedeu' : null),
        aoLer: async (f) => { const ev = { tipo: 'folha', ...f }; await entregar(ev); anotarFolha(ev); salvar(); } });
      const { titulos, ...resto } = r, ev = { tipo: 'folhaFim', ...resto, pedidos: job.pedidos };
      if (!r.codigo && conferirMensal) R.mensalEm = agora();
      const decidido = await entregar(ev);
      fecharFolhas(ev);
      salvar();
      log(`apps: wiipo: ${r.naLista} folhas na lista, ${r.lidas} lidas` + (r.codigo ? `, parou: ${r.codigo}` : ''));
      return decidido;
    } });
  }
  function atualizarFolha({ dono, pedido }) {
    if (!folhas()) return { ok: false, mensagem: 'A leitura das folhas ainda não está ligada.', fim: Promise.resolve(null) };
    const repetido = naFilaOuLendo('folha'), ocupado = !!atual || fila.length > 0, fim = jobFolha(dono, pedido).promessa;
    return { ok: true, ...(repetido ? { repetido } : {}), mensagem: repetido ? 'Na fila. Essa leitura já foi pedida.' : ocupado ? 'Na fila. Começo assim que terminar a leitura de agora.' : 'Começando a leitura das folhas.', fim };
  }
  /** Outro uso do celular na mesma fila (entregas e preços pedidos pelas compras). */
  const pedirAvulso = ({ chave, rotulo, rodar, pedido }) => pedir({ chave: 'avulso:' + chave, dono: true, rotulo, pedido, rodar: (job) => rodar(job) });

  /**
   * Evento entregue por um processo que caiu antes de gravar os dados: refaz as marcas dele, sem ler nem entregar de novo.
   * Vem antes de fechar as leituras cortadas, por isso é opção da criação (`recuperar`).
   */
  function refazer(ev) {
    if (ev.tipo === 'mercado' && diario.de(ev.loja).ultima?.situacao === 'lendo') { diario.terminar(ev.loja, ev.medida); anotarApp(ev.loja, ev.r, null, 'mercado', ev.medida); }
    if (ev.tipo === 'item') { anotarItem(ev); if (ev.volta) ciclos.juntar(ev.itemChave, ev.respostas.slice(0, ev.novas)); }
    if (ev.tipo === 'lote') for (const loja of ev.fechou || []) fecharLoja(loja);
    if (ev.tipo === 'fotos') corrigirEspera(ev.loja, ev.produtos.length);
    if (ev.tipo === 'folha') anotarFolha(ev);
    if (ev.tipo === 'folhaFim' && diario.de('folha').ultima?.situacao === 'lendo') fecharFolhas(ev);
  }

  /**
   * Põe na fila a leitura de um alvo: 'mercados', 'lojas', 'tudo' ou um app. Devolve na hora
   * { ok, mensagem, fim }, onde fim é a promessa do resumo da leitura.
   */
  function atualizar(alvo, { dono = true, pedido = null } = {}) {
    if (alvo === 'promocoes') alvo = 'lojas'; // pedido de painel antigo
    const quais = alvosDe(alvo);
    if (!quais) return { ok: false, mensagem: 'Não conheço esse app.', fim: Promise.resolve(null) };
    if (quais.folha) return atualizarFolha({ dono, pedido });
    const aberto = lotes.find((l) => l.alvo === alvo);
    if (aberto) {
      if (dono) for (const j of aberto.jobs) priorizar(j);
      if (pedido) aberto.pedidos.push(pedido);
      return { ok: true, repetido: true, mensagem: 'Na fila. Essa leitura já foi pedida.', fim: aberto.fim };
    }
    const lote = { id: `${alvo}:${agora()}:${lotes.length}`, alvo, jobs: [], pedidos: pedido ? [pedido] : [], inicio: agora(),
      tipo: quais.lojas.length ? (dono ? 'consulta_item' : 'refresh_lote') : 'mercado' };
    const ocupado = !!atual || fila.length > 0;
    for (const loja of quais.mercados) lote.jobs.push(jobMercado(loja, dono));
    if (quais.lojas.length) {
      lote.ciclo = true; lote.lojas = quais.lojas;
      const itens = lista();
      const chaves = itens.map((i) => i.chave);
      for (const loja of quais.lojas) if (!lotes.some((l) => l.lojas?.includes(loja))) ciclos.abrir(loja, chaves, lote.id);
      for (const item of itens) pedirDaVolta(item, quais.lojas, dono, lote);
    }
    rodarLote(lote, quais);
    return { ok: true, mensagem: ocupado ? 'Na fila. Começo assim que terminar a leitura de agora.' : 'Começando a leitura dos apps.', fim: lote.fim };
  }
  /**
   * Pedido que um reinício cortou: só o que falta dele. App lido por inteiro depois de `desde` não é aberto de novo, e as
   * lojas seguem da lista de onde pararam. `rsAntes`: o que já tinha sido entregue, para o resumo do fim valer pelo pedido todo.
   */
  function retomarPedido({ alvo, desde, pedido, dono = true, rsAntes = [] }) {
    if (alvo === 'promocoes') alvo = 'lojas'; // pedido de painel antigo
    const quais = alvosDe(alvo);
    if (!quais) return null;
    if (quais.folha) return atualizarFolha({ dono, pedido }).fim; // o que já foi entregue não é lido de novo
    const lido = (loja) => { const u = diario.de(loja).ultima; return !!u && u.inicio >= desde && !['lendo', 'reinicio'].includes(u.codigo || u.situacao); };
    const itens = lista() || [];
    const chaves = itens.map((i) => i.chave), id = `retoma:${agora()}:${lotes.length}`;
    // volta já terminada depois do pedido não recomeça
    const lojas = quais.lojas.filter((loja) => (ciclos.aberto(loja) ? ciclos.reabrir(loja, chaves) : (A.cicloLojas[loja]?.fim || 0) < desde && ciclos.abrir(loja, chaves, id)));
    const lote = { id, alvo, jobs: [], pedidos: [pedido], inicio: agora(), rsAntes, tipo: quais.lojas.length ? 'consulta_item' : 'mercado', ...(lojas.length ? { ciclo: true, lojas } : {}) };
    for (const loja of quais.mercados) if (!lido(loja)) lote.jobs.push(jobMercado(loja, dono));
    if (lojas.length) pedirOQueFalta(lote, itens, lojas, dono);
    log(`apps: ${alvo}: retomando o pedido de onde parou (${lote.jobs.length} leituras)`);
    rodarLote(lote, quais);
    return lote.fim;
  }
  /** Um item da volta. Se outra busca igual já estava na fila, a resposta dela vale para esta volta. */
  function pedirDaVolta(item, lojas, dono, lote) {
    const job = jobItem(item, lojas, dono, lote), chave = item.chave;
    lote.jobs.push(job);
    job.promessa.then((r) => {
      if (!job.visto) return;
      ciclos.marcarItem(chave, job.visto, { soPendente: true }).forEach(medirLoja);
      if (r?.melhor) ciclos.marcarPreco(lojas, chave);
    });
  }
  /** Continua a volta das lojas de onde parou: só os itens que faltam em cada uma. */
  function continuarLojas(quais) {
    const itens = lista() || [], chaves = itens.map((i) => i.chave);
    const lojas = quais.filter((loja) => ciclos.reabrir(loja, chaves));
    for (const loja of quais) if (!lojas.includes(loja)) diario.de(loja).repetir = null; // passou da validade: o próximo horário lê
    if (!lojas.length) return [];
    const lote = { id: `continua:${agora()}:${lotes.length}`, alvo: 'continua', jobs: [], pedidos: [], inicio: agora(), tipo: 'refresh_lote', ciclo: true, lojas };
    pedirOQueFalta(lote, itens, lojas, false);
    log(`apps: ${lojas.join(', ')}: continuando a lista de onde parou (${lote.jobs.length} buscas)`);
    rodarLote(lote, { mercados: [], lojas });
    return lojas;
  }
  function pedirOQueFalta(lote, itens, lojas, dono) {
    for (const item of itens) {
      const faltam = lojas.filter((loja) => ciclos.pendente(loja, item.chave));
      if (faltam.length) pedirDaVolta(item, faltam, dono, lote);
    }
  }
  function rodarLote(lote, quais) {
    lotes.push(lote);
    lote.fim = Promise.all(lote.jobs.map((j) => j.promessa)).then(async (rs) => {
      lotes.splice(lotes.indexOf(lote), 1);
      const fechou = (lote.lojas || []).filter((loja) => !lotes.some((l) => l.lojas?.includes(loja)));
      fechou.forEach(fecharLoja);
      const r = await entregar({ tipo: 'lote', alvo: lote.alvo, tipoLote: lote.tipo, mercados: quais.mercados.length > 0, lojas: quais.lojas.length > 0, pedidos: lote.pedidos, fechou,
        volta: lote.alvo === 'continua' || (lote.rsAntes && quais.lojas.length) ? { ...ciclos.contagem(LOJAS), ids: Object.fromEntries(LOJAS.map((l) => [l, A.cicloLojas[l]?.id || null])) } : null, // a volta inteira, não só o que faltava
        rs: [...(lote.rsAntes || []), ...rs] });
      salvar();
      return r;
    });
  }

  const pedirItem = (pronto, { lojas = LOJAS, dono = true, lote, registrar = true, pedido = null } = {}) => jobItem(pronto, lojas, dono, lote || { id: 'item:' + agora(), tipo: 'consulta_item' }, { registrar, pedido });

  function configurar(grupo, texto) {
    const r = validarHorarios(grupo, texto), lidos = r.horarios;
    if (!r.ok) return r;
    A.horarios[grupo] = lidos;
    // horário novo que já passou hoje não dispara leitura na hora em que foi salvo
    const slot = slotDe(lidos);
    if (slot) A.feitos[grupo] = slot.id;
    salvar();
    return { ok: true, mensagem: r.mensagem };
  }
  function slotDe(lista) {
    const t = agora(), min = horaSp.minutoDoDia(t), dia = horaSp.dia(t);
    let achou = null;
    for (const h of lista) { const [a, b] = h.split(':').map(Number); if (a * 60 + b <= min && (!achou || a * 60 + b > achou.min)) achou = { min: a * 60 + b, id: dia + ' ' + h }; }
    return achou ? { id: achou.id, atraso: min - achou.min } : null;
  }
  /**
   * O horário é marcado como feito ANTES da leitura rodar e a fila só existe em memória. Se a Ponte
   * reinicia no meio, o app que não chegou a tentar ficaria sem leitura até o próximo horário.
   * Para o último horário já marcado (até 3 horas atrás), recoloca na fila o app cuja última tentativa
   * é anterior ao início do horário. Uma vez por app e horário por execução; a fila já evita repetir o que está nela.
   */
  const retomados = new Set();
  function retomarInterrompidas(grupos = ['mercados', 'lojas']) {
    const refeitos = [];
    for (const grupo of grupos) {
      const id = A.feitos[grupo], m = String(id || '').match(/^(\d{4}-\d{2}-\d{2}) (\d{1,2}):(\d{2})$/);
      if (!m) continue;
      const inicio = horaSp.inicioDoDia(m[1]) + (Number(m[2]) * 60 + Number(m[3])) * 60000;
      if (!(inicio <= agora()) || agora() - inicio > 3 * HORA) continue;
      const perdidas = [];
      for (const loja of grupo === 'mercados' ? MERCADOS : LOJAS) {
        const chave = id + '|' + loja;
        if (retomados.has(chave)) continue;
        const a = A.apps[loja] || {};
        if (Math.max(a.tentou || 0, a.ultimaTentativa || 0, a.em || 0) >= inicio) continue;
        retomados.add(chave);
        if (naFilaOuLendo(loja)) { refeitos.push(loja); continue; } // só está esperando a vez: não é leitura perdida
        if (diario.de(loja).repetir) { refeitos.push(loja); continue; } // já tem nova tentativa marcada, de onde parou
        log(`apps: ${loja}: leitura das ${m[2].padStart(2, '0')}:${m[3]} não chegou a rodar; recolocada na fila`);
        perdidas.push(loja);
        refeitos.push(loja);
      }
      // as três lojas juntas são uma volta só; pedir uma por uma faria três buscas por item
      if (grupo === 'lojas' && perdidas.length === LOJAS.length) atualizar('lojas', { dono: false });
      else for (const loja of perdidas) atualizar(loja, { dono: false });
    }
    return refeitos;
  }
  /** Falha que passa sozinha (tela apagada, app que não abriu): nova tentativa 10 minutos depois, até 3 por horário. */
  function repetirFalhas() {
    const todas = diario.paraRepetir();
    for (const id of todas) if (!MERCADOS.includes(id) && !LOJAS.includes(id) && id !== 'folha') diario.de(id).repetir = null; // registro de promoção que sobrou: não se repete
    const quais = todas.filter((id) => (MERCADOS.includes(id) || LOJAS.includes(id)) && !naFilaOuLendo(id));
    const lojas = LOJAS.filter((l) => quais.includes(l));
    if (lojas.length) continuarLojas(lojas);
    if (todas.includes('folha') && !naFilaOuLendo('folha')) atualizar('folha', { dono: false });
    for (const loja of quais.filter((l) => MERCADOS.includes(l))) {
      log(`apps: ${loja}: nova tentativa (${diario.de(loja).repetir.tentativa - 1} de ${LA.REPETIR.vezes})`);
      atualizar(loja, { dono: false });
    }
    return quais;
  }
  /** Chamado de minuto em minuto: dispara a leitura do horário que chegou (uma vez, até 3 horas depois). */
  function tique() {
    const disparados = [];
    const grupos = ['mercados', 'lojas'].filter((g) => g !== 'lojas' || lista()); // sem a lista da Casa ainda, as lojas esperam
    const novos = new Set();
    for (const grupo of grupos) {
      const slot = slotDe(horarios()[grupo]);
      if (slot && A.feitos[grupo] !== slot.id && slot.atraso * 60000 <= 3 * HORA) novos.add(grupo);
    }
    retomarInterrompidas(grupos.filter((g) => !novos.has(g)));
    for (const grupo of grupos) {
      const slot = slotDe(horarios()[grupo]);
      if (!slot || A.feitos[grupo] === slot.id || slot.atraso * 60000 > 3 * HORA) continue;
      A.feitos[grupo] = slot.id;
      salvar();
      atualizar(grupo, { dono: false });
      disparados.push(grupo);
    }
    const daFolha = folhas() ? slotDe(FOLHA.horarios) : null;
    if (daFolha && A.feitos.folha !== daFolha.id && daFolha.atraso * 60000 <= 3 * HORA) {
      A.feitos.folha = daFolha.id;
      diario.marcarRepeticao('folha', agora(), 1); // fica no disco: se reiniciar antes de começar, a conferência do dia não se perde
      salvar();
    }
    repetirFalhas(); // a conferência das folhas entra por aqui, no fim da fila
    lerFotosPendentes();
    return disparados;
  }

  const naFilaOuLendo = (id) => [atual, ...fila].some((j) => j && jobDoApp(j, id));

  function situacao() {
    const lote = atual && lotes.find((l) => l.jobs.includes(atual));
    return { atual: atual && { chave: atual.chave, rotulo: atual.rotulo }, fila: fila.map((j) => ({ chave: j.chave, rotulo: j.rotulo })),
      progresso: atual && atual.rotulo + (lote && lote.jobs.length > 1 ? ` ${lote.jobs.indexOf(atual) + 1} de ${lote.jobs.length}` : '') };
  }
  return { atualizar, retomarPedido, pedirItem, pedirAvulso, cancelar, parar: () => (cancelando ? 'cancelado' : null), lerFotosPendentes, tique, retomarInterrompidas, configurar, horarios, situacao,
    painel: () => montarPainel(A, situacao(), agora), problemas: () => problemasDe(A), conexoes: () => conexoesDe(A, agora), ocioso: () => !atual && !fila.length };
}
module.exports = { criarMotor, esquecerPromocoes, montarPainel, FOLHA, problemasDe, conexoesDe, horariosDe, lerHorarios, validarHorarios, alvosDe, PADRAO, MERCADOS, LOJAS };
