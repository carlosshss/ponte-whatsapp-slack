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
• *aspirador limpar tudo* · *pausar* · *retomar* · *parar* · *base* · *localizar*
• *já troquei* — segue o plano depois da troca do pano
• *aspirador sucção alta* · *água média* · *volume 60* · *não perturbe ligar* · *retomada ligar* · *pano em y ligar*
Por áudio, fale do seu jeito: "limpa a sala e o corredor, 2 vezes no corredor, troca o pano a cada 2 cômodos".`;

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

/** Comando de texto → resposta (string) ou null se não for do aspirador. deps: {avisar(texto), log} (robo: só nos testes). */
async function comando(texto, deps = {}) {
  const roboMod = require('./robo-aspirador');
  const robo = deps.robo || roboMod.padrao({ avisar: deps.avisar, log: deps.log });
  const p = robo.planoAtual();
  const pedido = interpretar(texto, { comodos: () => robo.comodos(), esperandoPano: !!(p && p.situacao === 'esperando-pano') });
  if (!pedido) return null;
  if (pedido.acao === 'ajuda') return AJUDA;
  if (pedido.acao === 'erro') return '🤖 ' + pedido.texto;
  if (!robo.configurado()) return '🤖 O robô aspirador ainda não foi configurado neste aparelho (falta a chave do robô em ~/ponte-work/robo).';
  if (pedido.acao === 'comodos') {
    const l = robo.comodos();
    return l.length ? `🤖 Cômodos do mapa do aspirador: ${l.map((c) => c.nome).join(', ')}.` : '🤖 O mapa do aspirador ainda não foi copiado para cá.';
  }
  if (pedido.acao === 'estado') return textoEstado(await robo.estado(), robo.planoAtual());
  if (pedido.acao === 'continuar') {
    if (p && p.situacao === 'esperando-pano') return '🤖 ' + robo.continuar().texto;
    if (p && p.situacao === 'rodando') return '🤖 O plano do aspirador já está andando.';
    const r = await robo.acao('retomar');
    return '🤖 ' + r.texto;
  }
  if (pedido.acao === 'plano') return '🤖 ' + (await robo.plano(pedido.itens, pedido.opcoes)).texto;
  const r = await robo.acao(pedido.acao, pedido.args);
  return '🤖 ' + r.texto;
}

module.exports = { comando, interpretar, lerItens, AJUDA };
