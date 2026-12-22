// Motor Baileys (sem navegador, ~100 MB a menos) para o número de AVISOS. O número principal continua no whatsapp-web.js.
// Medidas anti-bloqueio: identifica-se como navegador, não baixa histórico, não fica "online" à toa, lê antes de responder,
// "digita" por um tempo proporcional ao texto, espaça envios, reconexão com espera crescente e NUNCA em laço
// (cai de volta ao grupo depois de 5 falhas), e não tenta parear de novo se o WhatsApp restringir o número.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const entre = (a, b) => a + Math.random() * (b - a);

// Os bytes (segredo da enquete) vão para o arquivo em base64, no mesmo formato que o próprio Baileys usa.
const codificar = (_, v) => (Buffer.isBuffer(v) || v instanceof Uint8Array || (v && v.type === 'Buffer' && Array.isArray(v.data))
  ? { type: 'Buffer', data: Buffer.from(v.data || v).toString('base64') } : v);
const decodificar = (_, v) => (v && typeof v === 'object' && v.type === 'Buffer' && typeof v.data === 'string' ? Buffer.from(v.data, 'base64') : v);

// O Baileys escreve num "logger". Ele fica mudo (senão enche o log), exceto por UM aviso: "não consegui decifrar um toque em enquete".
// Antes tudo ia para um logger mudo e, quando o voto não decifrava, o toque morria sem deixar rastro.
function criarLoggerBaileys(log) {
  const vistos = new Set();
  const nada = () => {};
  const falha = (obj, msg) => {
    if (msg !== 'could not decrypt message addon' || !obj) return;
    const chave = `${obj.reason}:${obj.key && obj.key.id}`;
    if (vistos.has(chave) || vistos.size >= 200) return;
    vistos.add(chave);
    const oque = obj.kind === 'pollVote' ? 'um toque em enquete' : `um complemento de mensagem (${obj.kind})`;
    log(`! avisos: não consegui decifrar ${oque} (motivo: ${obj.reason}${obj.err && obj.err.message ? ': ' + obj.err.message : ''}).`);
  };
  const l = { level: 'warn', trace: nada, debug: falha, info: nada, warn: falha, error: nada, fatal: nada, child: () => l };
  return l;
}

// No voto, cada opção escolhida vem como o hash sha256 do texto da opção, em bytes. O Baileys 7.x entrega esses bytes como
// Uint8Array puro, e o agregador dele (getAggregateVotesInPollMessage) compara por toString(), que só casa com Buffer:
// todo toque virava "Unknown" e não fazia nada. Aqui a comparação é por hexadecimal, que vale para os dois tipos.
const paraHex = (x) => { try { return Buffer.from(x && x.type === 'Buffer' && x.data ? x.data : x).toString('hex'); } catch { return ''; } };
function nomesVotados(mensagemDaEnquete, voto) {
  const conteudo = mensagemDaEnquete || {};
  const chave = Object.keys(conteudo).find((k) => /^pollCreationMessage/.test(k));
  const opcoes = (chave && conteudo[chave] && conteudo[chave].options) || [];
  const porHash = new Map(opcoes.map((o) => [crypto.createHash('sha256').update(Buffer.from(o.optionName || '')).digest('hex'), o.optionName || '']));
  return ((voto && voto.selectedOptions) || []).map((h) => porHash.get(paraHex(h))).filter(Boolean);
}

/** Abre os embrulhos do WhatsApp (temporária, ver uma vez, documento com legenda). Edição não é aberta: não é pedido novo. */
function desembrulhar(x) {
  for (let i = 0; i < 5 && x; i++) {
    const e = x.ephemeralMessage || x.viewOnceMessage || x.viewOnceMessageV2 || x.viewOnceMessageV2Extension || x.documentWithCaptionMessage;
    if (!e || !e.message) break;
    x = e.message;
  }
  return x || {};
}
/** Título e opções de uma enquete guardada (para o Claude rotear o toque). */
function infoDaEnquete(message) {
  const p = message && (message.pollCreationMessageV3 || message.pollCreationMessageV2 || message.pollCreationMessage);
  return p ? { titulo: String(p.name || ''), opcoes: (p.options || []).map((o) => String(o.optionName || '')).filter(Boolean) } : {};
}

function criarMotorBaileys({ base, log, onQr, onPronto, onMensagem, onGrupo = null, onVoto, onCaiu, onEntrega = () => {}, aceitarAtrasadas = false, pasta = '.sessao-avisos-baileys', carregarBaileys = () => import('@whiskeysockets/baileys') }) {
  let sock = null, parado = false, tentativas = 0, enviosHora = [], respostasHora = [];
  let fila = Promise.resolve();
  let ultimoEnvio = -Infinity;
  const enquetes = new Map(); // id -> mensagem (para decifrar os votos)
  const votosVistos = new Set();
  const semEnquete = new Set();
  let numero = '', enquetesLidas = false;
  const dirAuth = path.join(base, pasta);
  const arqEnquetes = path.join(dirAuth, 'enquetes.json');
  const ligado = () => !!(sock && numero);

  // O voto só se decifra com a mensagem original da enquete. Só na memória, todo reinício "esquecia" as enquetes
  // anteriores e tocar numa delas não fazia nada; guardadas aqui (na pasta da sessão, que já é privada), continuam valendo.
  function lerEnquetes() {
    if (enquetesLidas) return;
    enquetesLidas = true;
    try {
      for (const [id, v] of JSON.parse(fs.readFileSync(arqEnquetes, 'utf8'), decodificar)) if (id && v && v.message && !enquetes.has(id)) enquetes.set(id, v);
    } catch (e) { if (e.code !== 'ENOENT') log(`! avisos: não consegui ler as enquetes guardadas (${e.message}); só valem as novas.`); }
  }
  function guardarEnquetes() {
    try {
      fs.mkdirSync(dirAuth, { recursive: true });
      fs.writeFileSync(arqEnquetes + '.tmp', JSON.stringify([...enquetes], codificar));
      fs.renameSync(arqEnquetes + '.tmp', arqEnquetes);
    } catch (e) { log(`! avisos: não consegui guardar a enquete (${e.message}); tocar nela depois de um reinício pode não valer.`); }
  }

  async function iniciar() {
    if (sock) return;
    parado = false;
    lerEnquetes();
    const B = await carregarBaileys();
    const makeWASocket = B.default || B.makeWASocket;
    const { state, saveCreds } = await B.useMultiFileAuthState(dirAuth);
    let version; try { version = (await B.fetchLatestBaileysVersion()).version; } catch { /* usa a versão embutida */ }
    if (parado) return;
    const logger = criarLoggerBaileys(log);
    const s = (sock = makeWASocket({
      auth: state, logger, ...(version ? { version } : {}),
      browser: B.Browsers.macOS('Chrome'),
      printQRInTerminal: false, syncFullHistory: false, markOnlineOnConnect: false, generateHighQualityLinkPreview: false,
      getMessage: async (key) => (enquetes.get(key.id) || {}).message,
    }));
    s.ev.on('creds.update', saveCreds);
    s.ev.on('connection.update', async (u) => {
      if (sock !== s) return;
      const { connection, lastDisconnect, qr } = u;
      if (qr) { try { await onQr(qr); } catch (e) { log(`! avisos: QR: ${e.message}`); } }
      if (connection === 'open') {
        tentativas = 0; numero = String((s.user && s.user.id) || '').split(':')[0].split('@')[0];
        log(`avisos (Baileys): conectado como ${numero}.`); onPronto(numero);
        // Grupos em que o número de avisos está: é por aqui que as ofertas dos mercados entram.
        listarGrupos(s).then((lista) => {
          gruposAtuais = lista;
          log(`avisos: ${lista.length} grupo(s) participando${lista.length ? ': ' + lista.slice(0, 15).join(' | ') : ''}`);
        }).catch((e) => log(`! avisos: não consegui listar os grupos (${e.message})`));
      }
      if (connection === 'close') {
        const cod = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
        sock = null; numero = '';
        if (parado) return;
        // 401 = desconectado pelo celular; 403/463/475 = restrição/bloqueio. Nesses casos NÃO tenta de novo (re-parear piora).
        if ([401, 403, 463, 475].includes(cod) || cod === B.DisconnectReason.loggedOut) { log(`! avisos (Baileys): sessão encerrada/restrita (código ${cod}). Não vou reconectar sozinho.`); onCaiu(`código ${cod}`, true); return; }
        if (++tentativas > 5) { log('! avisos (Baileys): 5 falhas seguidas; paro de tentar.'); onCaiu('falhas seguidas', false); return; }
        const espera = Math.min(10 * 60000, 30000 * 2 ** (tentativas - 1)) * entre(0.9, 1.3);
        log(`avisos (Baileys): caiu (${cod || '?'}); tentativa ${tentativas}/5 em ${Math.round(espera / 1000)} s.`);
        setTimeout(() => { if (!parado) iniciar().catch((e) => log(`! avisos: ${e.message}`)); }, espera);
      }
    });
    const nomesGrupos = new Map();
    const metadados = (jid) => s.groupMetadata(jid);
    s.ev.on('messages.upsert', async ({ messages, type }) => {
      // 'append' = chegou com a ponte fora (o Baileys marca o que vem do atributo offline do servidor, messages-recv.js).
      // Só vale se quem chamou pediu; e só conversa direta: grupos e o resto ficam como sempre foram.
      const atrasada = type !== 'notify';
      if (atrasada && !(type === 'append' && aceitarAtrasadas)) return;
      for (const m of messages) {
        try {
          if (!m.message || m.key.fromMe || /status@broadcast|@newsletter$/.test(m.key.remoteJid || '')) continue;
          const jid = m.key.remoteJid || '';
          if (atrasada && /@g\.us$/.test(jid)) continue;
          if (/@g\.us$/.test(jid)) {
            // Grupos: sem `onGrupo` são ignorados (comportamento antigo). Com ele, só repassa
            // mensagens dos grupos de mercado (quem filtra é o chamador, pelo nome).
            if (!onGrupo) continue;
            const msg = paraMsg(m, B, s, logger);
            if (!msg) continue;

            let fonte = nomesGrupos.get(jid);
            if (!fonte) {
              try {
                const info = await metadados(jid);
                fonte = await fonteDoGrupo(info, metadados);
                if (!info.linkedParent || fonte.comunidade) nomesGrupos.set(jid, fonte);
              } catch { fonte = { nome: jid }; }
            }
            try { await onGrupo(msg, m, fonte); } catch (e) { log(`! avisos grupo: ${e.message}`); }
            continue;
          }
          const msg = paraMsg(m, B, s, logger);
          if (!msg) continue;
          await onMensagem(msg, m, { atrasada: atrasada ? { em: Number(m.messageTimestamp) * 1000 } : null, responder: (jid, texto, autorizado, breve) => enviarTexto(jid, texto, m.key, undefined, true, autorizado, breve) });
        } catch (e) { log(`! avisos: ${e.message}`); }
      }
    });
    s.ev.on('messages.update', async (ups) => {
      for (const up of ups) {
        try {
          if (up.key?.fromMe && [3, 4, 5].includes(up.update?.status)) onEntrega(up.key);
          if (!up.update || !up.update.pollUpdates) continue;
          const original = enquetes.get(up.key.id);
          if (!original) {
            if (!semEnquete.has(up.key.id) && semEnquete.size < 200) { semEnquete.add(up.key.id); log('avisos: alguém tocou numa enquete que não tenho mais (é de antes de eu guardar as enquetes); ignorei.'); }
            continue;
          }
          for (const pu of up.update.pollUpdates) {
            if (pu?.pollUpdateMessageKey?.fromMe === true) continue;
            const escolhidas = nomesVotados(original.message, pu && pu.vote);
            if (!escolhidas.length) {
              // voto retirado (nenhuma opção) é normal; opção que não bate com nenhuma da enquete é defeito e fica no log
              const quantas = pu && pu.vote && pu.vote.selectedOptions ? pu.vote.selectedOptions.length : 0;
              if (quantas) log(`! avisos: um toque numa enquete não bate com nenhuma das opções (${quantas} escolhida(s)); ignorei.`);
              continue;
            }
            // cada toque tem o próprio código; o mesmo toque entregue duas vezes só vale uma, mas tocar de novo na mesma opção vale
            const idVoto = (pu.pollUpdateMessageKey && pu.pollUpdateMessageKey.id) || `${up.key.id}:${escolhidas[0]}`;
            if (votosVistos.has(idVoto)) continue;
            votosVistos.add(idVoto); if (votosVistos.size > 500) votosVistos.delete(votosVistos.values().next().value);
            log(`avisos: toque na enquete: "${escolhidas[0]}".`);
            await onVoto(escolhidas[0], original.jid, { enquete: up.key.id, escolhidas, ...infoDaEnquete(original.message), votante: pu?.pollUpdateMessageKey?.participant || pu?.pollUpdateMessageKey?.remoteJid || null, responder: (jid, texto, autorizado) => enviarTexto(jid, texto, null, undefined, true, autorizado) });
          }
        } catch (e) { log(`! avisos: voto: ${e.message}`); }
      }
    });
  }

  /**
   * Últimas mensagens de uma conversa, pedidas ao celular deste mesmo número (histórico sob demanda do WhatsApp).
   * Não manda nada a contato nenhum. O celular pode não responder; aí volta vazio com o motivo.
   */
  async function historicoDe(ids, n = 40, esperaMs = 45000) {
    const s = sock;
    if (!s || !numero || typeof s.fetchMessageHistory !== 'function') return { ok: false, motivo: 'número de avisos desconectado', mensagens: [] };
    const B = await carregarBaileys(), logger = criarLoggerBaileys(log);
    const quer = new Set(ids.map(String)), achadas = new Map();
    const id = (j) => String(j || '').split('@')[0].split(':')[0];
    const ouvir = (h) => {
      for (const m of (h && h.messages) || []) {
        const k = m.key || {};
        if (k.fromMe || !m.message || !(quer.has(id(k.remoteJid)) || quer.has(id(k.remoteJidAlt)))) continue;
        const msg = paraMsg(m, B, s, logger);
        if (msg) achadas.set(k.id, { msg, m });
      }
    };
    s.ev.on('messaging-history.set', ouvir);
    let pedidos = 0, erro = '';
    try {
      for (const alvo of quer) {
        const jid = alvo + (alvo.length >= 15 ? '@lid' : '@s.whatsapp.net');
        try { await s.fetchMessageHistory(n, { remoteJid: jid, fromMe: false, id: '3EB0' + Date.now().toString(16).toUpperCase() }, Date.now()); pedidos++; }
        catch (e) { erro = e.message; }
      }
      if (pedidos) await new Promise((ok) => setTimeout(ok, esperaMs));
    } finally { s.ev.off('messaging-history.set', ouvir); }
    if (achadas.size) return { ok: true, mensagens: [...achadas.values()] };
    return { ok: false, motivo: pedidos ? 'o WhatsApp não devolveu nenhuma mensagem desse contato' : (erro || 'não consegui pedir o histórico'), mensagens: [] };
  }

  function paraMsg(m, B, s, logger) {
    // vídeo, figurinha e localização também chegam (Claude primeiro em tudo, 15/12); embrulhos (temporária, ver uma vez, documento com legenda) são abertos
    const x = desembrulhar(m.message);
    const img = x.imageMessage, aud = x.audioMessage, doc = x.documentMessage, vid = x.videoMessage || x.ptvMessage, fig = x.stickerMessage, loc = x.locationMessage || x.liveLocationMessage;
    const arq = img || aud || doc || vid || fig;
    const texto = x.conversation || (x.extendedTextMessage && x.extendedTextMessage.text) || (img && img.caption) || (doc && doc.caption) || (vid && vid.caption) || (loc && loc.comment) || '';
    const cartoes = x.contactMessage ? [x.contactMessage.vcard] : (x.contactsArrayMessage?.contacts || []).map((c) => c.vcard);
    const vCards = cartoes.filter(Boolean);
    const type = img ? 'image' : aud ? (aud.ptt ? 'ptt' : 'audio') : doc ? 'document' : vid ? (x.ptvMessage ? 'ptv' : 'video') : fig ? 'sticker' : loc ? 'location' : vCards.length ? (vCards.length > 1 ? 'multi_vcard' : 'vcard') : (texto ? 'chat' : null);
    if (!type) return null;
    const contexto = x.extendedTextMessage?.contextInfo || (arq || loc)?.contextInfo;
    const isForwarded = !!(contexto?.isForwarded || contexto?.forwardingScore > 0);
    const referenciaCitada = require('./referencia-direta').deBaileys(x,m.key.remoteJid);
    return {
      vCards, _data: doc ? { filename: doc.fileName || '', mimetype: doc.mimetype || '' } : {},
      id: { _serialized: m.key.id }, from: m.key.remoteJid, body: texto || vCards[0] || '', type, fromMe: false, hasMedia: !!arq, isForwarded, location: loc ? { latitude: loc.degreesLatitude, longitude: loc.degreesLongitude, name: loc.name || '', address: loc.address || '' } : undefined, hasQuotedMsg: !!contexto?.quotedMessage, referenciaCitada,
      // arquivo da mensagem CITADA (o dono respondeu a um arquivo antigo): baixa pelas chaves que vêm na própria citação
      async baixarCitada() {
        if (!contexto?.quotedMessage || !contexto.stanzaId) return null;
        const q = desembrulhar(contexto.quotedMessage);
        const md = q.documentMessage || q.imageMessage || q.videoMessage || q.ptvMessage || q.audioMessage || q.stickerMessage;
        if (!md) return null;
        const eu = String(s.user?.id || '').split('@')[0].split(':')[0];
        const deMim = !!(eu && contexto.participant && String(contexto.participant).split('@')[0].split(':')[0] === eu);
        const buf = await B.downloadMediaMessage({ key: { remoteJid: m.key.remoteJid, id: contexto.stanzaId, fromMe: deMim }, message: contexto.quotedMessage }, 'buffer', {}, { logger, reuploadRequest: s.updateMediaMessage });
        return { mimetype: md.mimetype || 'application/octet-stream', data: Buffer.from(buf).toString('base64'), filename: md.fileName || null };
      },
      async downloadMedia() {
        const buf = await B.downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: s.updateMediaMessage });
        const mt = (arq || {}).mimetype || 'application/octet-stream';
        return { mimetype: mt, data: Buffer.from(buf).toString('base64'), filename: (doc && doc.fileName) || null };
      },
    };
  }

  async function digitar(s, jid, tamanho, chaveLida, rapido = false, breve = false) {
    try {
      if (chaveLida) { await dorme(breve ? entre(100, 200) : rapido ? entre(300, 800) : entre(1000, 3000)); await s.readMessages([chaveLida]); }
      await s.presenceSubscribe(jid);
      await s.sendPresenceUpdate('composing', jid);
      const espera = breve ? entre(180, 300) : rapido
        ? Math.min(2000, entre(400, 800) + tamanho * 4)
        : Math.min(8000, entre(1500, 2500) + tamanho * 35);
      await dorme(espera);
      await s.sendPresenceUpdate('paused', jid);
    } catch { /* presença é só aparência */ }
  }

  /**
   * Serializa as operações do número de avisos e aplica o espaçamento e o limite de 40/h. Resposta a um toque ou pedido do dono
   * (resposta = true) é conversa, não aviso: espaço menor e conta à parte (150/h), para o menu não travar nem tirar a vez dos avisos.
   */
  function enfileirar(acao, { jid, tamanho, chaveLida, limite = Infinity, resposta = false, autorizado = null, breve = false } = {}) {
    if (!ligado()) return Promise.reject(new Error('avisos desconectado'));
    const s = sock;
    const erroPrazo = 'acabou o tempo de espera do aviso';
    let timer, expirou = false;
    const conferir = () => {
      if (sock !== s || !ligado()) throw new Error('avisos desconectado');
      if (autorizado && !autorizado()) throw new Error('autorização do envio revogada');
      if (expirou || Date.now() > limite) throw new Error(erroPrazo);
    };
    const envio = fila.then(async () => {
      conferir();
      const agora = Date.now();
      enviosHora = enviosHora.filter((t) => agora - t < 3600000);
      respostasHora = respostasHora.filter((t) => agora - t < 3600000);
      if (resposta && respostasHora.length >= 150) throw new Error('limite de 150 respostas por hora no número de avisos');
      if (!resposta && enviosHora.length >= 40) throw new Error('limite de 40 envios por hora no número de avisos');
      const sobra = (resposta ? 900 : 4000) - (agora - ultimoEnvio);
      if (sobra > 0) {
        if (agora + sobra >= limite) throw new Error(erroPrazo);
        await dorme(sobra + (agora + sobra + 1500 < limite ? entre(0, resposta ? 300 : 1500) : 0));
      }
      conferir();
      if (jid && limite - Date.now() > 8000) await digitar(s, jid, tamanho, chaveLida, resposta, resposta && breve);
      conferir();
      clearTimeout(timer); // a entrega já começou; não deve sair também no grupo por causa do prazo da fila
      (resposta ? respostasHora : enviosHora).push(Date.now());
      try { return await acao(s); }
      catch (causa) {
        const erro = new Error('Resultado do envio pelo WhatsApp desconhecido', { cause: causa });
        erro.envioIndeterminado = true;
        throw erro;
      } finally { ultimoEnvio = Date.now(); }
    });
    fila = envio.catch(() => {});
    if (limite === Infinity) return envio;

    const prazo = new Promise((_, falha) => {
      timer = setTimeout(() => { expirou = true; falha(new Error(erroPrazo)); }, Math.max(0, limite - Date.now()));
    });
    return Promise.race([envio, prazo]).finally(() => clearTimeout(timer));
  }
  function enviarTexto(jid, texto, chaveLida = null, limite, resposta = false, autorizado = null, breve = false) {
    const text = String(texto);
    return enfileirar((s) => s.sendMessage(jid, { text }), { jid, tamanho: text.length, chaveLida, limite, resposta, autorizado, breve });
  }
  // Documentos de um pedido direto usam a mesma fila e limite de respostas.
  function enviarDocumento(jid, arquivo, legenda, chaveLida = null, autorizado = null) {
    return enfileirar((s) => s.sendMessage(jid, {
      document: { url: arquivo.caminho },
      fileName: arquivo.nome,
      mimetype: arquivo.mimetype || 'application/octet-stream',
      caption: legenda,
    }), { jid, tamanho: String(legenda || '').length, chaveLida, resposta: true, autorizado });
  }
  async function enviarEnquete(jid, titulo, opcoes, { resposta = false, multipla = false } = {}) {
    const r = await enfileirar((s) => s.sendMessage(jid, { poll: { name: titulo, values: opcoes, selectableCount: multipla ? opcoes.length : 1 } }), { jid, tamanho: 20, resposta });
    if (r && r.key) { enquetes.set(r.key.id, { message: r.message, jid }); if (enquetes.size > 160) enquetes.delete(enquetes.keys().next().value); guardarEnquetes(); }
    return r;
  }
  function trocarFoto(imagem) {
    return enfileirar((s) => s.updateProfilePicture(s.user.id, imagem));
  }
  async function destruir() {
    parado = true; const s = sock; sock = null; numero = '';
    try { if (s) s.end(undefined); } catch { /* já fechado */ }
  }
  let gruposAtuais = [];
  async function listarGrupos(s) {
    const todos = await s.groupFetchAllParticipating();

    const grupos = Object.values(todos || {}).filter(Boolean);
    const pais = new Map();
    const metadados = (id) => {
      if (!pais.has(id)) pais.set(id, todos?.[id] || s.groupMetadata(id));
      return pais.get(id);
    };
    const fontes = await Promise.all(grupos.map((g) => fonteDoGrupo(g, metadados)));
    return [...new Set(fontes.flatMap((f) => [f.nome, f.comunidade]).filter(Boolean))].sort();
  }

  return { historicoDe, iniciar, enviarTexto, enviarDocumento, enviarEnquete, trocarFoto, destruir, numero: () => numero, ligado, gruposParticipando: () => gruposAtuais.slice() };
}
async function fonteDoGrupo(grupo, metadados) {
  const nome = grupo.subject || grupo.id;
  let comunidade = '';
  if (grupo.linkedParent) {
    try { comunidade = (await metadados(grupo.linkedParent))?.subject || ''; } catch { /* o grupo ainda pode ter a loja no próprio nome */ }
  }
  return { nome, comunidade };
}

module.exports = { criarMotorBaileys, nomesVotados, criarLoggerBaileys, fonteDoGrupo };
