'use strict';
// Mensagens do dono ao número de avisos que não podem sumir calado quando a ponte reinicia.
// - Registro pequeno em arquivo próprio (mensagens-dono.json, 0600, fora do git): id, situação e, até terminar, o texto.
//   Situações: 'recebida' (chegou, ainda não começou), 'em tratamento', 'terminada'.
// - Controle: nunca trata o mesmo id duas vezes, para de aceitar mensagens novas ao desligar e espera as em andamento.
const fs = require('node:fs');
const path = require('node:path');
const { gravarAtomico } = require('./gravacao-atomica');

const MAX_ITENS = 200;
const MAX_DIAS = 7;
const MAX_TEXTO = 2000;
const DIA = 86400000;
const RECENTE_MS = 2 * 3600000; // mensagem que chegou com a ponte fora só vale até 2 h depois
const FOLGA_MS = 90000;         // o batimento é de 1 min: a margem cobre o que chegou entre o último batimento e a queda

function criarRegistroMensagens({ base, log = () => {}, agora = () => Date.now(), arquivo = 'mensagens-dono.json', maxItens = MAX_ITENS, maxDias = MAX_DIAS }) {
  const caminho = path.join(base, arquivo);
  let dados = { vivoEm: null, itens: {} };
  let existia = false;
  try {
    const lido = JSON.parse(fs.readFileSync(caminho, 'utf8'));
    if (lido && typeof lido === 'object' && lido.itens && typeof lido.itens === 'object') {
      dados = { vivoEm: Number(lido.vivoEm) || null, itens: lido.itens };
      existia = true;
    }
  } catch (e) { if (e.code !== 'ENOENT') log(`! mensagens do dono: registro ilegível (${e.message}); começando vazio.`); }

  function podar() {
    const limite = agora() - maxDias * DIA;
    const ids = Object.keys(dados.itens);
    for (const id of ids) { const i = dados.itens[id]; if (i.situacao === 'terminada' && (i.em || 0) < limite) delete dados.itens[id]; }
    // limite de quantidade: tira as terminadas mais antigas primeiro; o que ainda não terminou fica
    const resto = Object.values(dados.itens).sort((a, b) => (a.em || 0) - (b.em || 0));
    for (const i of resto) {
      if (Object.keys(dados.itens).length <= maxItens) break;
      if (i.situacao === 'terminada') delete dados.itens[i.id];
    }
  }
  function gravar() {
    try { podar(); gravarAtomico(caminho, JSON.stringify(dados)); }
    catch (e) { log(`! mensagens do dono: não consegui gravar o registro (${e.message}).`); }
  }
  const mudar = (id, f) => { const i = dados.itens[id]; if (!i) return null; f(i); i.em = agora(); gravar(); return i; };

  return {
    /** Primeira partida com este código: ainda não há registro nem batimento. */
    primeiraVez: () => !existia && dados.vivoEm == null,
    vivoEm: () => dados.vivoEm,
    existe: (id) => !!dados.itens[id],
    situacao: (id) => (dados.itens[id] || {}).situacao || null,
    /** false se o id já estava registrado (mesma mensagem entregue de novo). */
    registrar(id, { texto = '', tipo = 'chat', dono = '' } = {}) {
      id = String(id || '');
      if (!id || dados.itens[id]) return false;
      dados.itens[id] = { id, situacao: 'recebida', em: agora(), tipo, dono, texto: String(texto || '').slice(0, MAX_TEXTO) };
      gravar();
      return true;
    },
    iniciar: (id) => mudar(id, (i) => { i.situacao = 'em tratamento'; }),
    terminar: (id, extra = {}) => mudar(id, (i) => { i.situacao = 'terminada'; delete i.texto; Object.assign(i, extra); }),
    /** Ainda não terminadas, da mais antiga para a mais nova. */
    abertas: () => Object.values(dados.itens).filter((i) => i.situacao !== 'terminada').sort((a, b) => (a.em || 0) - (b.em || 0)).map((i) => ({ ...i })),
    /** Marca que a ponte está de pé e recebendo (chamado de minuto em minuto, só com o número de avisos conectado). */
    batida() { dados.vivoEm = agora(); gravar(); },
  };
}

/**
 * Decide se uma mensagem que chegou com a ponte fora ('append') ainda vale.
 * `vivoAntes` = último batimento anterior a esta conexão (null na primeira partida com este código: nenhuma vale).
 */
function atrasadaValida({ registro, id, tsMs, vivoAntes, agora = Date.now() }) {
  if (!id || !Number.isFinite(tsMs) || vivoAntes == null) return false;
  if (registro.existe(id)) return false;
  if (agora - tsMs > RECENTE_MS || tsMs > agora + 60000) return false;
  return tsMs >= vivoAntes - FOLGA_MS;
}

function criarControle({ registro, log = () => {} }) {
  let aceitando = true;
  const emVoo = new Map(); // id (ou símbolo) -> promessa
  const rastrear = (chave, p) => { emVoo.set(chave, p); p.then(() => emVoo.delete(chave), () => emVoo.delete(chave)); return p; };

  return {
    aceitando: () => aceitando,
    emTratamento: () => emVoo.size,
    emVoo: (id) => emVoo.has(id),
    /**
     * Mensagem nova do dono. 'repetida' (mesmo id), 'adiada' (ponte desligando: fica 'recebida' e é tratada na próxima partida)
     * ou 'tratada'. `fn` roda no máximo uma vez por id.
     */
    async tratar(id, info, fn) {
      if (!registro.registrar(id, info)) return 'repetida';
      if (!aceitando) { log(`mensagem do dono ${id} chegou com a ponte desligando; fica para a próxima partida.`); return 'adiada'; }
      await this.executar(id, fn);
      return 'tratada';
    },
    /** Roda `fn` para um id já registrado (nova ou retomada), marcando em tratamento e terminada. */
    executar(id, fn) {
      registro.iniciar(id);
      const p = (async () => { try { return await fn(); } finally { registro.terminar(id); } })();
      return rastrear(id, p);
    },
    /** Acompanha uma tarefa sem registro (ex.: toque em enquete) para o desligamento esperar por ela. */
    acompanhar(p) { return rastrear(Symbol('tarefa'), Promise.resolve(p)); },
    /** Para de aceitar e espera o que está em andamento, até `prazoMs`. Devolve quantas ficaram sem terminar. */
    async encerrar(prazoMs) {
      aceitando = false;
      if (!emVoo.size) return 0;
      log(`desligando: esperando ${emVoo.size} mensagem(ns) do dono em tratamento (até ${Math.round(prazoMs / 1000)} s).`);
      let timer;
      const prazo = new Promise((ok) => { timer = setTimeout(ok, prazoMs); });
      try {
        await Promise.race([prazo, (async () => { while (emVoo.size) await Promise.race([...emVoo.values()].map((p) => p.catch(() => {}))); })()]);
      } finally { clearTimeout(timer); }
      if (emVoo.size) log(`! desligando com ${emVoo.size} mensagem(ns) do dono ainda em tratamento; o dono será avisado na próxima partida.`);
      return emVoo.size;
    },
  };
}

const NOMES_TIPO = { image: 'foto', ptt: 'áudio', audio: 'áudio', document: 'documento', video: 'vídeo', ptv: 'vídeo', sticker: 'figurinha', location: 'localização', vcard: 'contato', multi_vcard: 'contatos' };
/** Trecho curto da mensagem para o aviso de interrupção. */
function trechoDe(item) {
  const t = String(item.texto || '').replace(/\s+/g, ' ').trim();
  if (t) return t.length > 80 ? t.slice(0, 77) + '...' : t;
  return `(${NOMES_TIPO[item.tipo] || 'mensagem'})`;
}
const avisoInterrompida = (item) => `Reiniciei enquanto lia sua mensagem "${trechoDe(item)}". Confira se foi feita; se não, mande de novo.`;

module.exports = { criarRegistroMensagens, criarControle, atrasadaValida, avisoInterrompida, trechoDe, RECENTE_MS };
