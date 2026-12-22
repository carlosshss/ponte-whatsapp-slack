'use strict';
/**
 * Comandos de texto do robô aspirador (número de avisos e grupo Meu; o áudio chega aqui pelo Claude, ação "comando").
 * Sintaxe (documentada no catalogo-comandos.js):
 *   aspirador                       estado, bateria e ajustes
 *   aspirador comodos               cômodos do mapa
 *   aspirador plano sala 3, corredor 2, quarto, banheiro 1 pano 2 [agua media] [succao alta] [sem base]
 *                                   limpa NA ORDEM; número = passadas (padrão 1); pano N = troca de pano a cada N cômodos
 *   aspirador limpar tudo | pausar | retomar | continuar | parar | base | localizar | ajuda
 *   aspirador succao baixa|normal|alta | agua desligada|baixa|media|alta | volume N
 *   aspirador nao perturbe ligar|desligar | retomada ligar|desligar | pano em y ligar|desligar
 * Também aceita "robô aspirador ..." e "robô plano/limpa/base ...". Com o plano esperando a troca de pano,
 * "já troquei", "pano trocado" e "continua" seguem o plano.
 *
 * CONFIRMAÇÃO (pedido do dono, 15/12): o que faz o robô andar ou muda ajuste físico (limpar tudo, plano, retomar, base,
 * localizar, sucção/água/pano em Y/retomada/não perturbe) NÃO executa aqui: vira um resumo exato + enquete
 * "Sim, executar / Não" (avisos.telaMenu). Só executa por tocar() com o id daquela enquete, ou por confirmacaoDigitada()
 * ("confirmar aspirador CÓDIGO", chamada pela ponte no caminho exato, antes do Claude). Vence em 5 min. Ler, pausar,
 * parar e "já troquei" seguem na hora. O Claude só chega a comando() (propõe), nunca a tocar()/confirmacaoDigitada().
 */
const simples = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const VERBOS_ROBO = 'plano|limpa|limpar|aspira|aspirar|base|pausa|pausar|para|parar|localiza|localizar|apita|apitar|comodos|bateria|succao|agua|volume';
const PREFIXO = new RegExp(`^(?:robo aspirador|aspirador de po|aspirador|robo(?= (?:${VERBOS_ROBO})(?: |$)))(?: (.*))?$`);
const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5 };
const VEZ = new Set(['vez', 'vezes', 'x', 'passada', 'passadas']);
const PREP = new Set(['no', 'na', 'nos', 'nas', 'em', 'o', 'a', 'pelo', 'pela']);
const VAZIAS = new Set(['e', 'o', 'a', 'os', 'as', 'no', 'na', 'nos', 'nas', 'do', 'da', 'de', 'em', 'depois', 'entao', 'primeiro', 'por', 'ultimo',
  'limpa', 'limpar', 'limpe', 'aspira', 'aspirar', 'passa', 'passar', 'passe', 'plano', 'comodo', 'comodos', 'com', 'so', 'tambem', 'mais', 'faz', 'faca',
  'pelo', 'pela', 'robo', 'aspirador', 'vez', 'vezes', 'x', 'passada', 'passadas', 'cada', 'ai', 'agora', 'pra', 'para', 'favor']);
const APELIDOS = { lavanderia: 'lavacao', 'area de servico': 'lavacao', 'area servico': 'lavacao', banheiros: 'banheiro', quartos: 'quarto', 'sala de estar': 'sala' };
const SUCCAO = { baixa: 'baixa', fraca: 'baixa', silenciosa: 'baixa', normal: 'normal', media: 'normal', alta: 'alta', forte: 'alta', maxima: 'alta' };
const AGUA = { desligada: 'desligada', desligar: 'desligada', sem: 'desligada', nenhuma: 'desligada', baixa: 'baixa', pouca: 'baixa', media: 'media', alta: 'alta', muita: 'alta' };
const LIGA = /^(?:ligar|ligado|liga|ativar|ativado|sim|on)$/, DESLIGA = /^(?:desligar|desligado|desliga|desativar|desativado|nao|off)$/;
const CONTINUAR_SOLTO = /^(?:ja troquei(?: o pano)?|troquei(?: o pano)?|pano trocado|ja trocou|pode continuar|continua|continuar|continue|segue|pode seguir|ja troquei pode continuar)$/;

function numero(tok) {
  if (/^\d{1,2}$/.test(tok)) return { n: Number(tok), vez: false };
  if (/^\d{1,2}x$/.test(tok)) return { n: Number(tok.slice(0, -1)), vez: true };
  if (NUMEROS[tok]) return { n: NUMEROS[tok], vez: false };
  return null;
}

/** Itens do plano a partir das palavras ("sala 3 corredor 2" ou "2 vezes no corredor, 3 vezes na sala"). */
function lerItens(texto, comodos) {
  const nomes = comodos.map((c) => ({ nome: c.nome, chave: simples(c.nome).split(' ') }));
  const tokens = simples(texto).split(' ').filter(Boolean);
  const itens = [], desconhecidas = [];
  const acharEm = (i) => {
    for (let tam = 3; tam >= 1; tam--) {
      const pedaco = tokens.slice(i, i + tam).join(' ');
      if (!pedaco) continue;
      const alvo = APELIDOS[pedaco] || pedaco;
      const c = nomes.find((x) => x.chave.join(' ') === alvo) || (tam === 1 && alvo.length >= 4 ? nomes.find((x) => x.chave.join(' ').startsWith(alvo)) : null);
      if (c) return { nome: c.nome, tam };
    }
    return null;
  };
  const pegar = (nome) => { let it = itens.find((x) => x.comodo === nome); if (!it) { it = { comodo: nome, passadas: null }; itens.push(it); } return it; };
  let ultimo = null;
  for (let i = 0; i < tokens.length;) {
    const c = acharEm(i);
    if (c) { ultimo = pegar(c.nome); i += c.tam; continue; }
    const num = numero(tokens[i]);
    if (num) {
      let j = i + 1, vez = num.vez;
      if (!vez && VEZ.has(tokens[j])) { vez = true; j++; }
      // "2 vezes no corredor": número + vez(es) + preposição + cômodo vai para o cômodo seguinte
      if (vez && PREP.has(tokens[j])) {
        let k = j; while (PREP.has(tokens[k])) k++;
        const prox = acharEm(k);
        if (prox) { pegar(prox.nome).passadas = num.n; ultimo = null; i = k + prox.tam; continue; }
      }
      if (ultimo && ultimo.passadas == null) ultimo.passadas = num.n;
      else if (!ultimo) { const prox = acharEm(j); if (prox) { pegar(prox.nome).passadas = num.n; i = j + prox.tam; continue; } desconhecidas.push(tokens[i]); }
      else ultimo.passadas = num.n;
      i = j; continue;
    }
    if (!VAZIAS.has(tokens[i])) desconhecidas.push(tokens[i]);
    i++;
  }
  return { itens: itens.map((x) => ({ comodo: x.comodo, passadas: x.passadas == null ? 1 : x.passadas })), desconhecidas };
}

/** Texto → pedido ao robô, ou null se não for comando do aspirador. Puro (testável). */
function interpretar(texto, { comodos = () => [], esperandoPano = false } = {}) {
  const s = simples(texto);
  if (!s) return null;
  const m = PREFIXO.exec(s);
  if (!m) return esperandoPano && CONTINUAR_SOLTO.test(s) ? { acao: 'continuar' } : null;
  let r = (m[1] || '').trim();
  if (/^confirm/.test(r)) return { acao: 'confirmar-texto' }; // "aspirador confirmar X" pode vir do Claude: não confirma nada
  if (!r || /^(?:estado|status|situacao|bateria|como esta|como ta|ta onde|onde ta|onde esta)$/.test(r)) return /^onde/.test(r) ? { acao: 'localizar' } : { acao: 'estado' };
  if (/^(?:comodos|lista|lista comodos|quais comodos|mapa)$/.test(r)) return { acao: 'comodos' };
  if (/^(?:ajuda|comandos|o que voce faz)$/.test(r)) return { acao: 'ajuda' };
  if (/^(?:limpa|limpar|aspira|aspirar|iniciar|inicia|ligar|liga|comecar|comeca)(?: (?:a )?(?:casa )?(?:tudo|toda|inteira|geral|a casa toda|a casa inteira))?$/.test(r) && /tud|toda|inteira|geral|^inici|^liga|^comec/.test(r)) return { acao: 'iniciar' };
  if (/^(?:pausa|pausar|pause)$/.test(r)) return { acao: 'pausar' };
  if (CONTINUAR_SOLTO.test(r) || /^(?:retoma|retomar|retome)$/.test(r)) return { acao: esperandoPano ? 'continuar' : (/^retom/.test(r) ? 'retomar' : 'continuar') };
  if (/^(?:para|parar|pare|cancela|cancelar|cancele|chega|stop|desliga)(?: (?:o )?(?:plano|robo|limpeza|tudo))?$/.test(r)) return { acao: 'parar' };
  if (/^(?:(?:volta|voltar|volte|vai|ir)(?: (?:pra|para|a|pro))?(?: a)? )?(?:base|carregar|recarregar|casa)$/.test(r)) return { acao: 'base' };
  if (/^(?:localiza|localizar|apita|apitar|acha|achar|onde (?:esta|ta)(?: voce)?)$/.test(r)) return { acao: 'localizar' };
  let a;
  if ((a = /^succao (\w+)$/.exec(r)) && SUCCAO[a[1]]) return { acao: 'ajustar', args: { succao: SUCCAO[a[1]] } };
  if ((a = /^agua (\w+)$/.exec(r)) && AGUA[a[1]]) return { acao: 'ajustar', args: { agua: AGUA[a[1]] } };
  if ((a = /^volume (\d{1,3})$/.exec(r))) return { acao: 'ajustar', args: { volume: Number(a[1]) } };
  if ((a = /^nao perturbe (\w+)$/.exec(r)) && (LIGA.test(a[1]) || DESLIGA.test(a[1]))) return { acao: 'ajustar', args: { naoPerturbe: LIGA.test(a[1]) } };
  if (/^(?:limpar|apagar|tirar) (?:a |o )?(?:falha|erro|aviso)$/.test(r)) return { acao: 'limparFalha' };
  if ((a = /^(?:retomada|retomar apos recarga|retomar depois de carregar) (\w+)$/.exec(r)) && (LIGA.test(a[1]) || DESLIGA.test(a[1]))) return { acao: 'ajustar', args: { retomar: LIGA.test(a[1]) } };
  if ((a = /^pano em y (\w+)$/.exec(r)) && (LIGA.test(a[1]) || DESLIGA.test(a[1]))) return { acao: 'ajustar', args: { panoY: LIGA.test(a[1]) } };
  if (/^(?:plano|limpa|limpar|limpe|aspira|aspirar|passa|passar)\b/.test(r)) {
    const op = { panoACada: 0, terminarNaBase: true };
    r = r.replace(/\b(?:(?:e )?(?:troca|trocar|troque|trocando)(?: (?:de|o|do))? )?pano (?:a cada |cada |de )?(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco)(?: em \d{1,2})?(?: comodos?)?\b/, (_x, n) => { op.panoACada = numero(n).n; return ' '; });
    r = r.replace(/\bsem (?:voltar (?:a |pra |para (?:a )?)?)?base\b/, () => { op.terminarNaBase = false; return ' '; });
    r = r.replace(/\bagua (\w+)\b/, (x, v) => { if (!AGUA[v]) return x; op.agua = AGUA[v]; return ' '; });
    r = r.replace(/\bsuccao (\w+)\b/, (x, v) => { if (!SUCCAO[v]) return x; op.succao = SUCCAO[v]; return ' '; });
    const { itens, desconhecidas } = lerItens(r, comodos());
    if (desconhecidas.length) return { acao: 'erro', texto: `Não entendi "${desconhecidas.join(' ')}" no plano. Cômodos do mapa: ${comodos().map((c) => c.nome).join(', ') || '(nenhum)'}.` };
    if (!itens.length) return { acao: 'erro', texto: `Diga quais cômodos limpar. Ex.: *aspirador plano sala 3, corredor 2 pano 2*. Cômodos: ${comodos().map((c) => c.nome).join(', ') || '(nenhum)'}.` };
    return { acao: 'plano', itens, opcoes: op };
  }
  return { acao: 'erro', texto: 'Não conheço esse comando do aspirador. Diga *aspirador ajuda*.' };
}

const AJUDA = `🤖 *Aspirador* (robô Smart 700, pela rede de casa)
• *aspirador* — estado e bateria
• *aspirador cômodos* — cômodos do mapa
• *aspirador plano sala 3, corredor 2, quarto pano 2* — limpa nessa ordem; número = passadas (padrão 1); pano 2 = para e pede troca de pano a cada 2 cômodos. Opcional: água baixa/média/alta, sucção baixa/normal/alta, sem base
• *aspirador limpar tudo* · *retomar* · *base* · *localizar* · *limpar falha*
• *aspirador pausar* · *aspirador parar* — na hora, sem confirmação
• *já troquei* — segue o plano depois da troca do pano
• *aspirador sucção alta* · *água média* · *volume 60* · *não perturbe ligar* · *retomada ligar* · *pano em y ligar*
🔒 O que faz o robô andar ou muda como ele limpa pede *confirmação*: mando o resumo e uma enquete; ele só se mexe quando você toca *Sim, executar* (ou escreve *confirmar aspirador CÓDIGO*). Vale por 5 min.
🔔 Aviso o começo, cada cômodo, troca de pano, bateria, pausas, erros e o fim.
Por áudio, fale do seu jeito: "limpa a sala e o corredor, 2 vezes no corredor, troca o pano a cada 2 cômodos".`;

const NIVEL = { desligada: 'desligada', baixa: 'baixa', media: 'média', alta: 'alta' };
const SUCCAO_TXT = { baixa: 'baixa', normal: 'normal', alta: 'alta' };
const AJUSTE_NOME = { succao: 'Sucção', agua: 'Água', volume: 'Volume', naoPerturbe: 'Não perturbe', retomar: 'Retomar após recarga', panoY: 'Pano em Y' };
const OPCAO_SIM = 'Sim, executar', OPCAO_NAO = 'Não';
const OPCAO_CONTINUAR = 'Continuar o plano', OPCAO_CANCELAR = 'Cancelar o plano';
const OPCAO_PARAR = 'Parar o plano', OPCAO_SEGUIR = 'Deixar rodando', OPCAO_TROQUEI = 'Já troquei o pano';
// Pedido do dono (20/12/2026): "sempre de forma interativa sem ter que escrever nada" — o plano em andamento vem com botões.
const BOTOES = { plano: ['Aspirador: plano em andamento', [OPCAO_PARAR, OPCAO_SEGUIR]], pano: ['Aspirador: troca de pano', [OPCAO_TROQUEI, OPCAO_PARAR]] };
const PRAZO = 5 * 60000, PRAZO_REINICIO = 3 * 3600000; // reinício da ponte: retoma sozinho por até 3 h (pedido do dono, 20/12/2026)
const ESPERAR_PARA_RETOMAR = new Set(['estado', 'bateria']); // robô ainda limpando, voltando ou carregando: tenta no próximo minuto
const PASSAGEIRO = new Set(['ocupado', 'offline', 'mudo', 'derrubou', 'recusou', 'erro']);

function textoEstado(e, plano) {
  if (!e.ok) return '🤖 ' + e.texto;
  const linhas = [`🤖 *Aspirador*: ${e.estadoTexto}${e.bateria != null ? ` · bateria ${e.bateria}%` : ''}`];
  if (e.falha) linhas.push(`⚠️ Falha: ${e.falhaTexto}`);
  linhas.push(require('./robo-aspirador').textoAjustes(e.ajustes));
  if (e.area != null || e.minutos != null) linhas.push(`Última limpeza: ${e.area ?? '?'} m² em ${e.minutos ?? '?'} min`);
  const p = textoPlano(plano);
  if (p) linhas.push(p);
  return linhas.join('\n');
}
function textoPlano(p) {
  if (!p) return '';
  const feitos = p.itens.filter((i) => i.situacao === 'concluido').length;
  const atual = p.atual != null ? p.itens[p.atual] : null;
  const nomes = { rodando: 'em andamento', 'esperando-pano': 'esperando a troca do pano', concluido: 'concluído', interrompido: 'interrompido', cancelado: 'cancelado' };
  return `Plano ${nomes[p.situacao] || p.situacao}: ${feitos} de ${p.itens.length} cômodos` + (atual && p.situacao === 'rodando' ? ` · agora ${atual.comodo} (${atual.feitas}/${atual.passadas} passadas)` : '');
}

// ------------------------------------------------------------------ confirmação do dono (uma pendente por vez, por robô)
const estados = new WeakMap();
function estadoDe(robo) {
  let st = estados.get(robo);
  if (!st) { st = { pendente: null, historico: new Map(), reinicio: null, reinicioTentativas: 0, reinicioVisto: false, botoes: new Map() }; estados.set(robo, st); }
  return st;
}
function lembrarEnquete(st, id, motivo) {
  if (!id) return;
  st.historico.set(id, motivo);
  while (st.historico.size > 30) st.historico.delete(st.historico.keys().next().value);
}
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const gerarCodigo = () => Array.from({ length: 4 }, () => ALFABETO[require('crypto').randomInt(ALFABETO.length)]).join('');
const hora = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const curtoTitulo = (t) => (t.length > 200 ? t.slice(0, 197) + '…' : t);
function roboDe(deps) {
  const roboMod = require('./robo-aspirador');
  const robo = deps.robo || roboMod.padrao({ avisar: deps.avisar, log: deps.log });
  if (typeof robo.definirBotoes === 'function') robo.definirBotoes((tipo, idPlano) => oferecerBotoes(robo, deps, tipo, idPlano));
  return robo;
}
/** Enquete com os botões do plano, um pouco depois do texto (que sai pelo mesmo número). Vale só para aquele plano. */
function oferecerBotoes(robo, deps, tipo, idPlano) {
  const b = BOTOES[tipo];
  if (!b || idPlano == null) return;
  const st = estadoDe(robo);
  const t = setTimeout(async () => {
    const id = await enquete(deps, b[0], b[1]);
    if (!id) return;
    st.botoes.set(id, { tipo, idPlano });
    while (st.botoes.size > 20) st.botoes.delete(st.botoes.keys().next().value);
  }, deps.atrasoBotoes ?? 1500);
  if (t.unref) t.unref();
}
async function avisarDono(deps, texto) {
  if (typeof deps.avisar !== 'function') return false;
  try { return (await deps.avisar(require('./robo-aspirador').redigir(texto))) !== false; } catch { return false; }
}
async function enquete(deps, titulo, opcoes) {
  if (typeof deps.perguntar !== 'function') return null;
  try { const id = await deps.perguntar(curtoTitulo(titulo), opcoes); return typeof id === 'string' && id ? id : null; } catch { return null; }
}

/** Resumo exato do que vai acontecer (para o dono decidir). Lê o robô uma vez; se não der, diz por quê. */
function montarResumo(robo, pedido, prep, e) {
  const linhas = [], avisos = [];
  const bateria = e && e.ok ? `Bateria agora: ${e.bateria ?? '?'}% (${e.estadoTexto})` : `Não consegui ler o robô agora: ${e ? e.texto : 'sem resposta'} Se continuar assim quando você confirmar, nada acontece e eu aviso.`;
  let curto = '';
  if (pedido.acao === 'plano') {
    const agua = robo.aguaDosComodos ? robo.aguaDosComodos() : {};
    linhas.push('🧹 *Plano por cômodos, nesta ordem:*');
    prep.itens.forEach((x, i) => linhas.push(`${i + 1}) ${x.comodo} — ${x.passadas} passada${x.passadas > 1 ? 's' : ''} · água ${agua[x.comodo] ? NIVEL[agua[x.comodo]] || agua[x.comodo] : 'a gravada no cômodo'}`));
    const op = prep.opcoes;
    linhas.push(op.panoACada ? `🧽 Troca de pano: a cada ${op.panoACada} cômodo${op.panoACada > 1 ? 's' : ''} (paro e espero você dizer *já troquei*).` : '🧽 Sem troca de pano no meio.');
    linhas.push(`💨 Sucção: ${op.succao ? `${SUCCAO_TXT[op.succao]} (peço ao robô em cada cômodo)` : `a atual do robô${e && e.ok && e.ajustes.succao ? ` (${SUCCAO_TXT[e.ajustes.succao] || e.ajustes.succao})` : ''}`}.`);
    linhas.push('💧 Água: o robô usa a gravada em cada cômodo no app KaBuM! Smart (não dá para mudar daqui; acima, a última que ele usou).');
    if (op.agua && op.agua !== 'desligada') avisos.push(`O nível de água pedido (${NIVEL[op.agua]}) não vale na limpeza por cômodo.`);
    if (op.agua === 'desligada') avisos.push('Você pediu água desligada: se o robô molhar em algum cômodo, paro o plano na hora.');
    linhas.push(op.terminarNaBase ? '🏠 No fim: volta à base.' : '🏠 No fim: fica onde terminar.');
    curto = prep.itens.map((x) => `${x.comodo}×${x.passadas}`).join(' → ') + (op.panoACada ? `, pano a cada ${op.panoACada}` : '');
    if (e && e.ok && !['charging', 'charge_done', 'docked', 'standby', 'sleep'].includes(e.estado)) avisos.push(`O robô está ${String(e.estadoTexto).toLowerCase()}: o plano só começa com ele na base ou parado.`);
    if (e && e.ok && e.bateria != null && e.bateria < 20) avisos.push('Bateria abaixo de 20%: o plano não começa assim.');
  } else if (pedido.acao === 'iniciar') {
    linhas.push('🧹 *Limpar a casa toda* (limpeza geral do robô).');
    if (e && e.ok) linhas.push(`💨 Sucção ${SUCCAO_TXT[e.ajustes.succao] || '?'} · 💧 água ${NIVEL[e.ajustes.agua] || '?'} (os ajustes atuais).`);
    linhas.push('No fim ele volta à base sozinho.');
    curto = 'limpar a casa toda';
  } else if (pedido.acao === 'retomar-plano') {
    linhas.push('▶️ *Retomar o plano do ponto em que parou:*');
    prep.itens.forEach((x, i) => linhas.push(`${i + 1}) ${x.comodo} — ${x.passadas} passada${x.passadas > 1 ? 's' : ''}`));
    linhas.push(prep.opcoes.terminarNaBase !== false ? '🏠 No fim: volta à base.' : '🏠 No fim: fica onde terminar.');
    curto = 'retomar: ' + prep.itens.map((x) => `${x.comodo}×${x.passadas}`).join(' → ');
    if (e && e.ok && e.estado === 'fault') avisos.push(`O robô ainda acusa falha${e.falhaTexto ? ' (' + e.falhaTexto + ')' : ''}: resolva antes de confirmar.`);
  } else if (pedido.acao === 'retomar') {
    linhas.push('▶️ *Retomar a limpeza pausada*.');
    curto = 'retomar a limpeza';
    if (e && e.ok && !['pause', 'paused'].includes(e.estado)) avisos.push(`O robô não está pausado agora (${String(e.estadoTexto).toLowerCase()}).`);
  } else if (pedido.acao === 'base') {
    linhas.push('🏠 *Mandar o robô de volta à base*.');
    const p = robo.planoAtual();
    if (p && ['rodando', 'esperando-pano'].includes(p.situacao)) avisos.push('Isso cancela o plano em andamento.');
    curto = 'voltar à base';
  } else if (pedido.acao === 'localizar') {
    linhas.push('🔊 *Localizar*: o robô fala/apita para você achá-lo (ele não anda).');
    curto = 'localizar (apitar)';
  } else if (pedido.acao === 'ajustar') {
    linhas.push('⚙️ *Mudar ajustes do robô:*');
    const a = (e && e.ok && e.ajustes) || {};
    const sl = (v) => (v == null ? '?' : v ? 'ligado' : 'desligado');
    for (const [k, v] of Object.entries(pedido.args || {})) {
      const antes = k === 'succao' ? SUCCAO_TXT[a.succao] : k === 'agua' ? NIVEL[a.agua] : k === 'volume' ? (a.volume != null ? a.volume + '%' : null) : sl(a[k]);
      const depois = k === 'succao' ? SUCCAO_TXT[v] : k === 'agua' ? NIVEL[v] : k === 'volume' ? v + '%' : sl(v);
      linhas.push(`• ${AJUSTE_NOME[k]}: ${antes || '?'} → ${depois}`);
    }
    if (pedido.args && pedido.args.agua) avisos.push('A água vale na limpeza geral; na limpeza por cômodo o robô usa a gravada em cada cômodo.');
    if (pedido.args && pedido.args.retomar === true) avisos.push('Com isso ligado, o robô volta a limpar sozinho depois de recarregar.');
    curto = 'ajustes: ' + Object.entries(pedido.args || {}).map(([k, v]) => `${AJUSTE_NOME[k].toLowerCase()} ${typeof v === 'boolean' ? (v ? 'ligado' : 'desligado') : (NIVEL[v] || SUCCAO_TXT[v] || v)}`).join(', ');
  }
  linhas.push('🔋 ' + bateria);
  for (const a of avisos) linhas.push('⚠️ ' + a);
  return { texto: linhas.join('\n'), curto };
}

async function propor(robo, st, pedido, deps) {
  const agora = (deps.agora || Date.now)();
  let prep = null;
  const p = robo.planoAtual();
  const andando = !!(p && ['rodando', 'esperando-pano'].includes(p.situacao));
  if (pedido.acao === 'plano') {
    prep = robo.prepararPlano(pedido.itens, pedido.opcoes);
    if (!prep.ok) return '🤖 ' + prep.texto;
  }
  if (andando && ['plano', 'iniciar'].includes(pedido.acao)) return `🤖 Já há um plano do aspirador em andamento (${textoPlano(p)}). Não começo outro ao mesmo tempo: diga *aspirador parar* antes.`;
  if (pedido.acao === 'retomar-plano') { const parado = robo.planoParado(); if (!parado) return '🤖 Não há plano parado para retomar.'; prep = { itens: robo.restantes(parado), opcoes: parado.opcoes || {} }; }
  const e = await robo.estado();
  const { texto, curto } = montarResumo(robo, pedido, prep, e);
  let substituiu = '';
  if (st.pendente) { lembrarEnquete(st, st.pendente.idEnquete, 'foi substituída por um pedido mais novo'); substituiu = `\n(O pedido anterior, código ${st.pendente.codigo}, foi descartado.)`; }
  const prazo = deps.prazo || PRAZO;
  const pend = { codigo: gerarCodigo(), pedido, prep, curto, criadoEm: agora, expiraEm: agora + prazo, idEnquete: null, usado: false, executando: false };
  st.pendente = pend;
  const atraso = deps.atrasoEnquete == null ? 1500 : deps.atrasoEnquete;
  const mandar = async () => {
    const id = await enquete(deps, `Aspirador (${pend.codigo}): ${curto}. Executar?`, [OPCAO_SIM, OPCAO_NAO]);
    if (id) { if (st.pendente === pend) pend.idEnquete = id; else lembrarEnquete(st, id, 'foi substituída por um pedido mais novo'); }
    pend.enqueteEnviada = !!id;
  };
  pend.enviandoEnquete = new Promise((ok) => { const t = setTimeout(() => mandar().catch(() => {}).finally(ok), atraso); if (t.unref) t.unref(); });
  const min = Math.round(prazo / 60000);
  return `🤖 *Confirme antes de eu mexer no robô* (código ${pend.codigo})\n${texto}\n👉 Toque *${OPCAO_SIM}* na enquete (ou escreva *confirmar aspirador ${pend.codigo}*) até ${hora(pend.expiraEm)} (${min} min). Sem confirmação, nada acontece.${substituiu}`;
}

const pedidoRetoma = (pend) => pend.pedido.acao === 'retomar-plano'; // com o robô ainda em falha o pedido continua valendo até o prazo
async function executarPedido(robo, pend) {
  const { pedido, prep } = pend;
  if (pedido.acao === 'plano') return robo.plano(prep.itens.map(({ comodo, passadas }) => ({ comodo, passadas })), { ...prep.opcoes, avisarInicio: false });
  if (pedido.acao === 'retomar-plano') return robo.retomarPlano({ avisarInicio: false });
  if (pedido.acao === 'ajustar') return robo.acao('ajustar', pedido.args);
  return robo.acao(pedido.acao);
}

async function confirmarPendente(robo, st, deps) {
  const pend = st.pendente, agora = (deps.agora || Date.now)();
  if (!pend) return '⌛ Não há pedido do aspirador esperando confirmação. Nada foi feito.';
  if (agora > pend.expiraEm) { st.pendente = null; lembrarEnquete(st, pend.idEnquete, 'venceu'); return `⌛ O pedido do aspirador (código ${pend.codigo}) venceu às ${hora(pend.expiraEm)}. Nada foi feito; peça de novo.`; }
  if (pend.executando) return '⏳ Já estou executando esse pedido do aspirador. Espere a resposta.';
  pend.executando = true;
  let r;
  try { r = await executarPedido(robo, pend); } catch { r = { ok: false, motivo: 'erro', texto: 'Não consegui falar com o robô aspirador agora.' }; }
  finally { pend.executando = false; }
  if (!r.ok && (PASSAGEIRO.has(r.motivo) || (pedidoRetoma(pend) && r.motivo === 'falha'))) {
    // robô ocupado/sem conexão: o pedido NÃO se perde; continua valendo até o prazo
    return `⚠️ Nada foi executado: ${r.texto}\nO pedido (código ${pend.codigo}) continua valendo até ${hora(pend.expiraEm)}: resolva e toque *${OPCAO_SIM}* de novo (ou escreva *confirmar aspirador ${pend.codigo}*).`;
  }
  if (st.pendente === pend) st.pendente = null;
  lembrarEnquete(st, pend.idEnquete, 'já foi respondida');
  if (r.ok && ['plano', 'retomar-plano'].includes(pend.pedido.acao) && robo.planoAtual) { const p = robo.planoAtual(); if (p) oferecerBotoes(robo, deps, 'plano', p.id); }
  return r.ok ? `✅ Confirmado (${pend.codigo}). ${r.texto}` : `⚠️ Nada foi executado: ${r.texto}`;
}
function negarPendente(st) {
  const pend = st.pendente;
  if (!pend) return '👍 Nada pendente no aspirador.';
  st.pendente = null;
  lembrarEnquete(st, pend.idEnquete, 'já foi respondida');
  return `👍 Ok, não mexi no robô (pedido ${pend.codigo} descartado).`;
}

// ------------------------------------------------------------------ plano que ficou do reinício da ponte
// Desde 20/12/2026 o plano continua sozinho depois de um reinício (antes perguntava e descartava em 15 min sem resposta:
// "toda vez que o painel reinicia ele perde o trabalho que o robô tá fazendo"). O dono é avisado e pode cancelar.
async function perguntarReinicio(robo, st, deps) {
  const salvo = robo.planoSalvo ? robo.planoSalvo() : null;
  if (!salvo) { st.reinicioVisto = true; return false; }
  let faltam = robo.restantes(salvo);
  if (!faltam.length) { robo.descartarPlanoSalvo('Plano já tinha terminado quando a ponte reiniciou.'); st.reinicioVisto = true; return false; }
  const e = await robo.estado();
  // o robô seguiu sozinho a passada que estava fazendo quando a ponte caiu: ela conta como feita
  const daVez = salvo.itens.find((x) => x.situacao === 'limpando');
  const limpava = !!(e.ok && ['selectroom', 'select_room'].includes(e.estado));
  if (limpava && daVez && faltam[0] && faltam[0].comodo === daVez.comodo) {
    faltam = faltam[0].passadas > 1 ? [{ ...faltam[0], passadas: faltam[0].passadas - 1 }, ...faltam.slice(1)] : faltam.slice(1);
  }
  if (!faltam.length) { robo.descartarPlanoSalvo('O robô terminou sozinho o último cômodo depois do reinício da ponte.'); st.reinicioVisto = true; return false; }
  const agora = (deps.agora || Date.now)();
  const codigo = gerarCodigo();
  const feitos = salvo.itens.filter((x) => x.situacao === 'concluido').map((x) => x.comodo);
  const ondeRobo = e.ok ? `o robô está ${String(e.estadoTexto).toLowerCase()}${e.bateria != null ? `, bateria ${e.bateria}%` : ''}` : `não consegui ler o robô (${e.texto})`;
  const r = { codigo, salvo, faltam, expiraEm: agora + (deps.prazoReinicio || PRAZO_REINICIO), idEnquete: null, executando: false, sozinho: true };
  st.reinicio = r;
  st.reinicioVisto = true;
  // tenta já: com várias publicações no dia, cada reinício vira uma mensagem só
  const retomou = await continuarReinicio(robo, st, deps, { sozinho: true });
  const lista = faltam.map((x) => `${x.comodo} ×${x.passadas}`).join(', ');
  if (retomou && st.reinicio !== r) { await avisarDono(deps, `🤖 🔄 A ponte reiniciou no meio do plano do aspirador. ${retomou.replace(/^✅ /, '')}` + (feitos.length ? `\nJá feitos antes: ${feitos.join(', ')}.` : '')); return true; }
  const texto = `🤖 ⚠️ A ponte reiniciou no meio do plano do aspirador. Agora ${ondeRobo}.\n`
    + (feitos.length ? `Já feitos: ${feitos.join(', ')}.\n` : '')
    + `Faltam: ${lista}.\n`
    + `Continuo sozinho assim que o robô responder. Para não continuar, toque *${OPCAO_CANCELAR}*.`;
  if (await avisarDono(deps, texto)) {
    const id = await enquete(deps, `Aspirador (${codigo}): a ponte reiniciou; faltam ${faltam.map((x) => `${x.comodo}×${x.passadas}`).join(', ')}. Continuo sozinho.`, [OPCAO_CONTINUAR, OPCAO_CANCELAR]);
    if (id) r.idEnquete = id;
  }
  return true;
}
/** Retoma o plano antigo. `sozinho`: tentativa do tique, que espera calada enquanto o robô não está pronto (devolve null). */
async function continuarReinicio(robo, st, deps, { sozinho = false } = {}) {
  const r = st.reinicio;
  if (!r) return sozinho ? null : '⌛ Não há plano antigo do aspirador esperando decisão.';
  if ((deps.agora || Date.now)() > r.expiraEm) return sozinho ? null : '⌛ Esse pedido venceu: o plano antigo foi descartado. Peça um plano novo.';
  if (r.executando) return sozinho ? null : '⏳ Já estou retomando o plano. Espere a resposta.';
  r.executando = true;
  let x;
  try { x = await robo.plano(r.faltam, { ...(r.salvo.opcoes || {}), avisarInicio: false, retomada: true }); } catch { x = { ok: false, motivo: 'erro', texto: 'Não consegui falar com o robô aspirador agora.' }; }
  finally { r.executando = false; }
  if (!x.ok && (PASSAGEIRO.has(x.motivo) || ESPERAR_PARA_RETOMAR.has(x.motivo))) {
    if (sozinho) return null;
    return `⚠️ Ainda não retomei: ${x.texto}\nSigo tentando sozinho até ${hora(r.expiraEm)}.`;
  }
  st.reinicio = null;
  lembrarEnquete(st, r.idEnquete, 'já foi respondida');
  if (!x.ok) { robo.descartarPlanoSalvo('Não deu para retomar: ' + x.texto); return `⚠️ Não retomei o plano do aspirador: ${x.texto} Descartei o plano antigo.`; }
  { const p = robo.planoAtual ? robo.planoAtual() : null; if (p) oferecerBotoes(robo, deps, 'plano', p.id); }
  return `✅ Retomei o plano do aspirador que a ponte interrompeu (${r.codigo}). ${x.texto}`;
}
async function cancelarReinicio(robo, st, motivo = 'Cancelado por você depois do reinício da ponte.') {
  const r = st.reinicio;
  st.reinicio = null;
  if (r) lembrarEnquete(st, r.idEnquete, 'já foi respondida');
  robo.descartarPlanoSalvo(motivo);
  const e = await robo.estado();
  if (e.ok && ['selectroom', 'select_room', 'pause', 'paused'].includes(e.estado)) {
    const p = await robo.acao('parar');
    return `⏹️ Plano antigo do aspirador cancelado. ${p.ok ? p.texto : 'Tentei parar o robô, mas ele não confirmou: ' + p.texto}`;
  }
  return `⏹️ Plano antigo do aspirador cancelado. O robô não estava limpando cômodo${e.ok ? ` (${String(e.estadoTexto).toLowerCase()})` : ''}.`;
}

/** Rotina de 1 em 1 minuto da ponte: vence confirmações antigas, avisa o plano que ficou do reinício e o retoma quando o robô estiver pronto. */
async function tique(deps = {}) {
  const robo = roboDe(deps);
  const st = estadoDe(robo), agora = (deps.agora || Date.now)();
  const pend = st.pendente;
  if (pend && !pend.executando && agora > pend.expiraEm) {
    st.pendente = null; lembrarEnquete(st, pend.idEnquete, 'venceu');
    await avisarDono(deps, `⌛ O pedido do aspirador (código ${pend.codigo}: ${pend.curto}) venceu sem confirmação. Nada foi feito.`);
  }
  if (st.reinicio && !st.reinicio.executando && agora > st.reinicio.expiraEm) {
    const r = st.reinicio; st.reinicio = null; lembrarEnquete(st, r.idEnquete, 'venceu');
    robo.descartarPlanoSalvo('O robô não ficou pronto para retomar o plano depois do reinício da ponte.');
    await avisarDono(deps, '⌛ O robô não ficou pronto para retomar o plano antigo do aspirador em ' + Math.round((deps.prazoReinicio || PRAZO_REINICIO) / 3600000) + ' h: descartei (não mexi no robô).');
  }
  if (st.reinicio && st.reinicio.sozinho && !st.reinicio.executando) {
    const t = await continuarReinicio(robo, st, deps, { sozinho: true });
    if (t) await avisarDono(deps, '🤖 ' + t);
  }
  if (!st.reinicioVisto && robo.configurado()) await perguntarReinicio(robo, st, deps);
}

/** Toque numa enquete do número de avisos. Só responde às enquetes do aspirador (pelo id); as outras seguem adiante (null). */
async function tocar(opcao, idEnquete, deps = {}) {
  if (!idEnquete) return null;
  const robo = roboDe(deps);
  const st = estadoDe(robo);
  const op = simples(opcao);
  if (st.reinicio && st.reinicio.idEnquete === idEnquete) {
    if (op === simples(OPCAO_CONTINUAR)) return '🤖 ' + await continuarReinicio(robo, st, deps);
    if (op === simples(OPCAO_CANCELAR)) return '🤖 ' + await cancelarReinicio(robo, st);
    return null;
  }
  if (st.pendente && st.pendente.idEnquete === idEnquete) {
    if (op === simples(OPCAO_SIM)) return '🤖 ' + await confirmarPendente(robo, st, deps);
    if (op === simples(OPCAO_NAO)) return '🤖 ' + negarPendente(st);
    return null;
  }
  if (st.botoes.has(idEnquete)) {
    const b = st.botoes.get(idEnquete), p = robo.planoAtual ? robo.planoAtual() : null;
    if (!BOTOES[b.tipo][1].some((o) => simples(o) === op)) return null; // só as opções daquela enquete
    if (!p || p.id !== b.idPlano || !['rodando', 'esperando-pano'].includes(p.situacao)) return '⌛ Esse plano do aspirador já terminou. Nada foi feito.';
    if (op === simples(OPCAO_PARAR)) { st.botoes.delete(idEnquete); const r = await robo.acao('parar'); return '🤖 ' + (r && r.texto ? r.texto : 'Pedi para parar o plano.'); }
    if (op === simples(OPCAO_SEGUIR)) return '👍 Sigo com o plano do aspirador.';
    if (op === simples(OPCAO_TROQUEI)) return p.situacao === 'esperando-pano' ? '🤖 ' + robo.continuar().texto : '👍 O plano não está esperando troca de pano agora.';
    return null;
  }
  if (st.historico.has(idEnquete)) return `⌛ Essa enquete do aspirador ${st.historico.get(idEnquete)}. Nada foi feito.`;
  return null;
}

/** Confirmação DIGITADA pelo dono (caminho exato da ponte, antes do Claude): "confirmar aspirador CÓDIGO" / "cancelar aspirador CÓDIGO". */
async function confirmacaoDigitada(texto, deps = {}) {
  const s = simples(texto);
  const m = /^(confirmar|confirma|confirmo|cancelar|cancela) aspirador ([a-z0-9]{4})$/.exec(s);
  if (!m) return null;
  const robo = roboDe(deps);
  const st = estadoDe(robo), codigo = m[2].toUpperCase(), sim = /^confirm/.test(m[1]);
  if (st.pendente && st.pendente.codigo === codigo) return '🤖 ' + (sim ? await confirmarPendente(robo, st, deps) : negarPendente(st));
  if (st.reinicio && st.reinicio.codigo === codigo) return '🤖 ' + (sim ? await continuarReinicio(robo, st, deps) : await cancelarReinicio(robo, st));
  return `🤖 ⌛ O código ${codigo} do aspirador não confere ou já venceu. Nada foi feito.`;
}

/** Comando de texto → resposta (string) ou null se não for do aspirador. deps: {avisar(texto), perguntar(titulo, opcoes) → id da enquete, log} (robo: só nos testes).
 *  Ler (estado, cômodos), pausar e parar: na hora. O que faz o robô andar ou muda ajuste físico: só PROPÕE (resumo + enquete). */
async function comando(texto, deps = {}) {
  const robo = roboDe(deps);
  const st = estadoDe(robo);
  const p = robo.planoAtual();
  const pedido = interpretar(texto, { comodos: () => robo.comodos(), esperandoPano: !!(p && p.situacao === 'esperando-pano') });
  if (!pedido) return null;
  if (pedido.acao === 'ajuda') return AJUDA;
  if (pedido.acao === 'erro') return '🤖 ' + pedido.texto;
  if (pedido.acao === 'confirmar-texto') return `🤖 Para confirmar, toque *${OPCAO_SIM}* na enquete do aspirador ou escreva exatamente *confirmar aspirador CÓDIGO* (o código vem no resumo). Nada foi executado.`;
  if (!robo.configurado()) return '🤖 ' + ((robo.problemaConfig && robo.problemaConfig()) || 'O robô aspirador ainda não foi configurado neste aparelho (falta a chave do robô em ~/ponte-work/robo).');
  if (pedido.acao === 'comodos') {
    const l = robo.comodos();
    return l.length ? `🤖 Cômodos do mapa do aspirador: ${l.map((c) => c.nome).join(', ')}.` : '🤖 O mapa do aspirador ainda não foi copiado para cá.';
  }
  if (pedido.acao === 'estado') {
    let t = textoEstado(await robo.estado(), robo.planoAtual());
    if (st.pendente) t += `\n⏳ Esperando sua confirmação: ${st.pendente.curto} (código ${st.pendente.codigo}, até ${hora(st.pendente.expiraEm)}).`;
    if (st.reinicio) t += `\n⏳ Plano antigo (reinício da ponte): retomo sozinho quando o robô estiver pronto; *aspirador parar* cancela (código ${st.reinicio.codigo}).`;
    return t;
  }
  // segurança: na hora, sem confirmação
  if (pedido.acao === 'pausar') return '🤖 ' + (await robo.acao('pausar')).texto;
  if (pedido.acao === 'parar') {
    const notas = [];
    if (st.pendente) notas.push(negarPendente(st));
    if (st.reinicio) notas.push(await cancelarReinicio(robo, st, 'Cancelado por você (aspirador parar).'));
    const r = await robo.acao('parar');
    return '🤖 ' + [...notas, r.texto].join('\n');
  }
  if (pedido.acao === 'continuar') {
    if (p && p.situacao === 'esperando-pano') return '🤖 ' + robo.continuar().texto; // resposta do dono dentro do plano
    if (p && p.situacao === 'rodando') return '🤖 O plano do aspirador já está andando.';
    pedido.acao = 'retomar';
  }
  if (pedido.acao === 'limparFalha') return (await robo.acao('limparFalha')).texto;
  // plano parado no meio (falha, pausa por fora, cancelado): "retomar" segue o plano, não só o cômodo
  if (pedido.acao === 'retomar' && robo.planoParado && robo.planoParado()) return propor(robo, st, { acao: 'retomar-plano' }, deps);
  if (pedido.acao === 'ajustar' && Object.keys(pedido.args || {}).every((k) => k === 'volume')) return '🤖 ' + (await robo.acao('ajustar', pedido.args)).texto;
  return propor(robo, st, pedido, deps);
}

module.exports = { comando, interpretar, lerItens, tocar, tique, confirmacaoDigitada, AJUDA, OPCOES: { SIM: OPCAO_SIM, NAO: OPCAO_NAO, CONTINUAR: OPCAO_CONTINUAR, CANCELAR: OPCAO_CANCELAR, PARAR: OPCAO_PARAR, SEGUIR: OPCAO_SEGUIR, TROQUEI: OPCAO_TROQUEI },
  _pendente: (robo) => estadoDe(robo).pendente, _reinicio: (robo) => estadoDe(robo).reinicio };
