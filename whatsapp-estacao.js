'use strict';
/**
 * "Conector" que faz a estação WhatsApp parecer o cliente antigo.
 *
 * A ponte continua chamando wa.sendMessage / wa.getChatById / wa.on('message_create')…
 * mas por baixo quem faz é a estação (zap.js). É o que permite tirar o Chrome da ponte
 * sem reescrever os tratadores.
 */
const { conectarZap } = require('./zap-cliente');
const { adaptarMensagem, adaptarChat } = require('./adaptador');

function enviadaSimples(r, chat) {
  return { id: { _serialized: r.id || '', id: String(r.id || '').split('_')[0], remote: chat }, timestamp: Math.floor(Date.now() / 1000), fromMe: true };
}

async function conectarEstacao({ base = __dirname, log = () => {} } = {}) {
  const z = await conectarZap({ base, log });
  const ouvintes = new Map();
  let infoAtual = { wid: { _serialized: '', user: '' }, pushname: '' };

  // 'ready' só sai quando a estação passa de fora para conectada: a partida (status), o evento 'conectado'
  // e a conferência de 30 s anunciam o MESMO fato, e o handler da ponte é pesado (refaz contatos e leituras).
  let prontoEmitido = false;
  const emitirReady = () => { if (prontoEmitido) return; prontoEmitido = true; fac.disparar('ready'); };
  const emitirQueda = (motivo) => { prontoEmitido = false; fac.disparar('disconnected', motivo); };

  const fac = {
    estacao: true,
    get info() { return infoAtual; },
    on(evento, fn) {
      if (!ouvintes.has(evento)) ouvintes.set(evento, []);
      ouvintes.get(evento).push(fn);
      return fac;
    },
    disparar(evento, ...args) {
      for (const fn of ouvintes.get(evento) || []) {
        try { fn(...args); } catch (e) { log('! handler ' + evento + ': ' + e.message); }
      }
    },
    async initialize() {
      const st = await z.status();
      // sem sessão, `numero` volta vazio, mas a estação lembra o último (numeroConhecido):
      // é ele que faz o canal de controle dizer QUAL número precisa entrar de novo.
      const conhecido = st.numero || st.numeroConhecido || '';
      infoAtual = { wid: { _serialized: conhecido + '@c.us', user: conhecido }, pushname: '' };
      z.aoEvento('mensagem', (d) => fac.disparar('message_create', adaptarMensagem(d.mensagem, z)));
      z.aoEvento('voto', (d) => fac.disparar('voto_enquete', d));
      z.aoEvento('desconectado', (d) => emitirQueda(d.motivo || ''));
      z.aoEvento('qr', (d) => {
        if (d.numero && d.numero !== infoAtual.wid.user) infoAtual = { wid: { _serialized: d.numero + '@c.us', user: d.numero }, pushname: '' };
        fac.disparar('qr', d.qr);
      });
      z.aoEvento('conectado', (d) => { infoAtual = { wid: { _serialized: (d.numero || '') + '@c.us', user: d.numero || '' }, pushname: '' }; emitirReady(); });
      z.aoEvento('autenticado', () => fac.disparar('authenticated'));
      z.aoEvento('estado', (d) => fac.disparar('change_state', d.estado));
      z.aoEvento('falha_auth', (d) => fac.disparar('auth_failure', d.motivo || ''));
      z.iniciarEventos();
      if (st.pronto) emitirReady();
      // rede de segurança: confere o estado na estação e avisa a ponte quando muda
      let ultimo = !!st.pronto;
      setInterval(async () => {
        try {
          const s = await z.status();
          if (!!s.pronto !== ultimo) {
            ultimo = !!s.pronto;
            if (ultimo) emitirReady(); else emitirQueda('estação desconectada');
          }
        } catch { /* estação fora: o laço de eventos avisa */ }
      }, 30000).unref();
      return fac;
    },
    getState: () => z.getEstado(),
    parear: (numero) => z.parear(numero),
    cancelarPareamento: () => z.cancelarPareamento(),
    getChats: async () => (await z.getChats()).map((c) => adaptarChat(c, z)),
    getChatById: async (id) => adaptarChat(await z.getChatById(id), z),
    async sendMessage(chat, conteudo, opcoes = {}) {
      if (typeof conteudo === 'string') return enviadaSimples(await z.enviar(chat, conteudo, opcoes.quotedMessageId), chat);
      const r = await z.enviarMidia(chat, { data: conteudo.data, mimetype: conteudo.mimetype, filename: conteudo.filename }, {
        legenda: opcoes.caption, voz: !!opcoes.sendAudioAsVoice, documento: !!opcoes.sendMediaAsDocument, citar: opcoes.quotedMessageId,
      });
      return enviadaSimples(r, chat);
    },
    /** Enquete (tocar em vez de escrever). Devolve o id curto, o mesmo que chega no evento 'voto_enquete'. */
    async enviarEnquete(chat, titulo, opcoes) { const r = await z.enviarEnquete(chat, titulo, opcoes); return { id: r.id || '', idCurto: String(r.id || '').split('_')[2] || '' }; },
    async getNumberId(n) { const id = await z.getNumberId(n); return id ? { _serialized: id, user: String(id).split('@')[0] } : null; },
    getContactLidAndPhone: (jids) => z.getContactLidAndPhone(jids),
    getContactById: (jid) => z.getContactById(jid),
    getContacts: async () => (await z.getContatos()).map((c) => ({
      id: { _serialized: c.id, user: c.numero }, number: c.numero, name: c.nome, pushname: c.pushname,
      verifiedName: c.verificado, isGroup: c.grupo, isMe: c.meu, isUser: c.usuario, isBusiness: c.negocio, isEnterprise: c.empresa,
    })),
    destroy: () => z.fechar(),
    // operações de tela (a ponte chama quando está no modo estação)
    tela: (chat) => z.tela(chat),
    printDia: (nome, dia, ate) => z.printDia(nome, dia, ate),
    menu: (chat, msg, rotulo, simular) => z.menu(chat, msg, rotulo, simular),
    tocarOpcao: (chat, msg, rotulo, simular) => z.tocarOpcao(chat, msg, rotulo, simular),
    lerMais: (chat, msg) => z.lerMais(chat, msg),
  };
  return fac;
}

module.exports = { conectarEstacao };
