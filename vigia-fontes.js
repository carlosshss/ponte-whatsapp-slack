'use strict';
/**
 * Vigia das fontes de dados (f06a, etapa 2): cada fonte tem um prazo de frescor e, quando atrasa, um aviso único no WhatsApp
 * com os botões "Ler agora" e "Silenciar 1 dia". O estado de cada leitura segue a regra única procedencia.leituraDeFonte.
 *
 * Estado gravado em estado.vigiaFontes:
 *   prazos[chave]    prazo configurado, em DIAS (número > 0, aceita fração: 0.5 = 12 h). Sem valor válido, vale o padrão do código.
 *   avisos[chave]    { desde, avisadoEm }: o problema que já foi avisado. Sai quando a fonte deixa de estar atrasada (aí pode avisar de novo).
 *   silenciadas[chave]  instante (ms) até quando a fonte não avisa.
 * Estados da avaliação: 'atualizada' | 'atrasada' | 'sem_leitura' (nunca lida, ou só falhou: nunca vira "atualizada" nem "atrasada").
 * Fontes sem horário gravado em estado (robô, Gmail de pedidos, notas fiscais) ficam fora desta lista até terem gravação própria.
 */
const { leituraDeFonte } = require('./procedencia');

const DIA = 86400000;
const OPCAO_LER = 'Ler agora', OPCAO_SILENCIAR = 'Silenciar 1 dia', OPCAO_DEIXAR = 'Deixar assim';

const maisNovo = (...v) => Math.max(0, ...v.map((x) => Number(x) || 0)) || null;

/** Lista das fontes: chave, nome, prazo padrão (dias), gatilho (nome do que já existe para ler agora) e leitura(estado) → { validaEm, tentativaEm, motivo }. */
const FONTES = [
  { chave: 'banco-saldo', nome: 'Banco: saldo', prazoDias: 2, gatilho: 'banco', leitura: (e) => (((e.banco || {}).leituras || {}).saldo) || {} },
  { chave: 'banco-faturas', nome: 'Banco: faturas dos cartões', prazoDias: 2, gatilho: 'banco', leitura: (e) => (((e.banco || {}).leituras || {}).faturas) || {} },
  { chave: 'banco-extrato', nome: 'Banco: extrato', prazoDias: 2, gatilho: 'banco', leitura: (e) => {
    const x = (((e.banco || {}).leituras || {}).extrato) || {};
    return { ...x, validaEm: maisNovo(x.validaEm, (e.banco || {}).ultimo) };
  } },
  { chave: 'apps-mercado', nome: 'Apps de mercado', prazoDias: 2, gatilho: 'apps-mercado', leitura: (e) => {
    const L = require('./marketplaces/apps-leitores');
    const apps = ((e.appsLojas || {}).apps) || {};
    let validaEm = null, tentativaEm = null, motivo = null;
    for (const id of Object.keys(apps)) {
      if (!(L.NOMES[id] && L.NOMES[id].mercado)) continue;
      const a = apps[id] || {};
      validaEm = maisNovo(validaEm, a.ultimoSucesso, a.em);
      const t = maisNovo(a.ultimaTentativa, a.tentou, a.em);
      if (t && t >= (tentativaEm || 0)) { tentativaEm = t; motivo = a.motivo || null; }
    }
    return { validaEm, tentativaEm, motivo };
  } },
  { chave: 'encartes', nome: 'Encartes dos mercados', prazoDias: 8, gatilho: 'apps-mercado', leitura: (e) => ({ validaEm: (e.ofertasMercado || {}).ultimaLeitura || null }) },
  { chave: 'gmail-balcao', nome: 'Gmail do balcão', prazoDias: 3, gatilho: null, leitura: (e) => {
    const x = e.balcaoEmails || {};
    return { validaEm: x.ultimaConsulta || null, tentativaEm: maisNovo(x.ultimaConsulta, x.ultimoErro && x.ultimoErro.em), motivo: x.ultimoErro ? x.ultimoErro.motivo : null };
  } },
];

function criarVigiaFontes({ estado, salvarEstado = () => {}, agora = Date.now, enviar = async () => null, gatilhos = {}, log = () => {} }) {
  const V = () => {
    const v = (estado.vigiaFontes = estado.vigiaFontes || {});
    v.prazos = v.prazos || {}; v.avisos = v.avisos || {}; v.silenciadas = v.silenciadas || {};
    return v;
  };
  const gatilhoDe = (f) => (f.gatilho && typeof gatilhos[f.gatilho] === 'function' ? gatilhos[f.gatilho] : null);
  const prazoDe = (f) => {
    const x = Number(V().prazos[f.chave]);
    return (Number.isFinite(x) && x > 0 ? x : f.prazoDias) * DIA;
  };

  /** Avaliação de todas as fontes, sem avisar nem gravar. */
  function avaliar() {
    const t = Number(agora());
    return FONTES.map((f) => {
      const prazo = prazoDe(f);
      const l = leituraDeFonte({ ...f.leitura(estado), agora: t });
      const estadoFonte = !l.validaEm ? 'sem_leitura' : (t - l.validaEm > prazo ? 'atrasada' : 'atualizada');
      const ate = Number(V().silenciadas[f.chave]) || 0;
      return { chave: f.chave, nome: f.nome, estado: estadoFonte, leitura: l.estado, validaEm: l.validaEm, tentativaEm: l.tentativaEm, motivo: l.motivo, prazo, silenciadaAte: ate > t ? ate : null, temGatilho: !!gatilhoDe(f) };
    });
  }

  const dias = (ms) => Math.floor(ms / DIA);
  const quando = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  function titulo(r, t) {
    const d = dias(t - r.validaEm);
    return `Fonte atrasada: ${r.nome}. Última leitura boa em ${quando(r.validaEm)} (${d <= 0 ? 'hoje' : `${d} dia${d > 1 ? 's' : ''} atrás`}; prazo de ${dias(r.prazo) || '<1'} dia${dias(r.prazo) > 1 ? 's' : ''}).${r.motivo ? ` Último erro: ${r.motivo}` : ''}`;
  }

  /** Avalia e manda no máximo um aviso por problema. Devolve a lista das chaves avisadas. */
  async function tique() {
    const t = Number(agora()), v = V(), avisadas = [];
    let mudou = false;
    for (const r of avaliar()) {
      if (r.estado !== 'atrasada') { if (v.avisos[r.chave]) { delete v.avisos[r.chave]; mudou = true; } continue; } // recuperou (ou voltou a "sem leitura"): o próximo atraso é problema novo
      if (v.avisos[r.chave] || r.silenciadaAte) continue;
      const opcoes = r.temGatilho ? [OPCAO_LER, OPCAO_SILENCIAR] : [OPCAO_SILENCIAR, OPCAO_DEIXAR]; // enquete pede 2 opções; sem leitura manual não há "Ler agora"
      let id = null;
      try { id = await enviar(titulo(r, t), opcoes); } catch (e) { log(`! vigia de fontes: aviso de ${r.chave} falhou (${e.message})`); }
      if (!id) continue; // não saiu (número de avisos fora): tenta de novo no próximo tique, sem gravar o aviso
      v.avisos[r.chave] = { desde: r.validaEm, avisadoEm: t };
      botoes.set(id, r.chave);
      while (botoes.size > 30) botoes.delete(botoes.keys().next().value);
      avisadas.push(r.chave); mudou = true;
    }
    if (mudou) salvarEstado();
    return avisadas;
  }

  const botoes = new Map(); // id da enquete -> chave da fonte
  const simples = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  /** Toque do dono numa enquete do vigia: devolve o texto da resposta, ou null se a enquete não é do vigia. */
  async function tocar(opcao, idEnquete) {
    const chave = botoes.get(idEnquete);
    const f = chave && FONTES.find((x) => x.chave === chave);
    if (!f) return null;
    const op = simples(opcao);
    if (op === simples(OPCAO_SILENCIAR)) {
      V().silenciadas[f.chave] = Number(agora()) + DIA; salvarEstado();
      return `🔕 Silenciei o aviso de ${f.nome} por 1 dia.`;
    }
    if (op === simples(OPCAO_DEIXAR)) return `👍 Deixo como está. Só aviso de ${f.nome} de novo se ela se recuperar e atrasar outra vez.`;
    if (op === simples(OPCAO_LER)) {
      const g = gatilhoDe(f);
      if (!g) return `${f.nome} não tem leitura manual. Nada foi feito.`;
      try { await g(); } catch (e) { return `⚠️ Não consegui pedir a leitura de ${f.nome}: ${String(e.message || e).slice(0, 120)}`; }
      return `📡 Pedi a leitura de ${f.nome}. Se não chegar, o aviso não se repete.`;
    }
    return null;
  }

  /** Para o painel (fase 8 mostra). */
  const painel = () => avaliar().map(({ chave, nome, estado: e, validaEm, prazo, silenciadaAte, motivo }) => ({ chave, nome, estado: e, validaEm, prazo, silenciadaAte, motivo }));

  return { avaliar, tique, tocar, painel };
}

module.exports = { criarVigiaFontes, FONTES, OPCOES: { LER: OPCAO_LER, SILENCIAR: OPCAO_SILENCIAR, DEIXAR: OPCAO_DEIXAR } };
