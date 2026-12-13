// Segundo WhatsApp (número só de avisos). A ponte usa essa sessão para mandar ao número principal do dono
// os avisos, lembretes e resumos; assim o celular toca (o WhatsApp não notifica mensagens que você manda para si mesmo).
// Pedidos e conversas continuam no grupo "Meu". Se a sessão de avisos não estiver pronta, o aviso cai no grupo.
// Comandos no grupo: avisos ligar | avisos desligar | avisos status | avisos teste | avisos foto

const { semDicas } = require('./menu');
const MINUTO = 60000;

const TIPOS = {
  remedio: 'remédio da manhã', agua: 'água', mercado: 'mercado (estoque, preços, relatório semanal)', resumos: 'resumo do dia',
  prazos: 'prazos, manutenções e aniversários', grupos: 'resumo e menções em grupos', empresas: 'empresas (protocolo, golpe, cobrar resposta)', emails: 'e-mails (contas, rastreio)', banco: 'banco (saídas sem explicação e entradas)',
};
const ALIAS = { remedio: 'remedio', remedios: 'remedio', agua: 'agua', mercado: 'mercado', estoque: 'mercado', resumo: 'resumos', resumos: 'resumos', prazo: 'prazos', prazos: 'prazos', aniversario: 'prazos', aniversarios: 'prazos', grupo: 'grupos', grupos: 'grupos', empresa: 'empresas', empresas: 'empresas', email: 'emails', emails: 'emails', banco: 'banco', bancos: 'banco' };

function criarAvisos({ base, estado, salvarEstado, log, destino, abrirQr, paginaQr, acharNavegador, argsNavegador = [], fallback, aoReceber = null, aoVotar = null, aoGrupo = null, aoDireto = null, motor = 'baileys' }) {
  const path = require('path');
  const fs = require('fs');
  const A = (estado.avisos = estado.avisos || { ativo: false });
  A.tipos = A.tipos || {};
  let cli = null;
  let pronto = false;
  let numero = '';
  let qrAberto = false;
  let lote = null;
  const ARQ_QR = path.join(base, 'qr-avisos.html');

  // ---------- motor Baileys (padrão): sem navegador, muito mais leve ----------
  let mb = null;
  const estaPronto = () => pronto && (motor !== 'baileys' || !!mb?.ligado());
  const mesmoNumero = (alvo) => numero && alvo && alvo.replace(/\D/g, '').startsWith(numero);
  const jidDono = () => { const a = destino(); return a ? `${a.split('@')[0]}@s.whatsapp.net` : ''; };
  const ehDono = (m) => {
    const meu = (destino() || '').split('@')[0]; if (!meu) return false;
    const cand = [m.key.remoteJid, m.key.remoteJidAlt, m.key.participantAlt, m.key.senderPn].filter(Boolean).map((j) => String(j).split('@')[0].split(':')[0]);
    if (cand.includes(meu)) { const lid = String(m.key.remoteJid || '').endsWith('@lid') ? String(m.key.remoteJid).split('@')[0] : ''; if (lid && A.donoLid !== lid) { A.donoLid = lid; salvarEstado(); } return true; }
    return !!(A.donoLid && cand.includes(A.donoLid));
  };
  /** Resposta do dono: texto, { texto, depois } (manda o texto e depois a enquete de volta) ou true (já respondeu por conta própria). */
  async function entregarResposta(resp, mandar) {
    if (!resp || resp === true) return;
    const texto = typeof resp === 'object' ? resp.texto : resp;
    if (texto) await mandar(texto);
    if (resp.depois) await resp.depois();
  }
  function iniciarBaileys() {
    if (mb) return;
    mb = require('./avisos-baileys').criarMotorBaileys({
      base, log,
      onQr: async (qr) => {
        pronto = false;
        log('avisos: escaneie o QR do número de avisos (WhatsApp Business → Aparelhos conectados).');
        const img = await require('qrcode').toDataURL(qr, { margin: 2, scale: 8 });
        fs.writeFileSync(ARQ_QR, paginaQr(`<h2>Conecte o número de AVISOS</h2><img src="${img}" alt="QR code"><p>No celular do <b>segundo número</b> (WhatsApp Business): Configurações → <b>Aparelhos conectados</b> → <b>Conectar aparelho</b>. NÃO use o WhatsApp do número principal. O código muda sozinho.</p>`, true));
        if (!qrAberto) { qrAberto = true; abrirQr(ARQ_QR); }
      },
      onPronto: (n) => { pronto = true; numero = n; cli = { baileys: true }; },
      onCaiu: (motivo, grave) => { pronto = false; cli = null; mb = null; log(`! avisos: ${grave ? 'sessão encerrada ou restrita' : 'sem conexão'} (${motivo}). Os avisos voltam a sair no grupo.`); fallback(`⚠️ O número de avisos caiu (${motivo}). Os avisos saem aqui até você religar com *avisos ligar*.${grave ? ' Não vou reconectar sozinho: se o WhatsApp restringiu o número, é melhor esperar.' : ''}`).catch(() => {}); },
      onMensagem: async (msg, m, ctx) => {
        // Mensagem direta de quem não é o dono: pode ser um mercado (Brasil Atacadista) mandando
        // oferta no contato. Não é comando; vai para o monitor de ofertas.
        if (!ehDono(m)) {
          if (A.ativo && aoDireto) { try { await aoDireto(msg, m, ctx); } catch (e) { log(`! avisos: direto: ${e.message}`); } }
          return;
        }
        if (!A.ativo || !aoReceber) return;
        try { await entregarResposta(await aoReceber(msg), (x) => ctx.responder(m.key.remoteJid, x)); }
        catch (e) { log(`! avisos: ${e.message}`); try { await ctx.responder(m.key.remoteJid, `⚠️ ${e.message}`); } catch { /* ignora */ } }
      },
      onVoto: async (opcao, jid, ctx) => { if (!A.ativo || !aoVotar) return; try { await entregarResposta(await aoVotar(opcao, ctx.enquete), (x) => ctx.responder(jid, x)); } catch (e) { log(`! avisos: toque: ${e.message}`); await ctx.responder(jid, '⚠️ Não deu certo agora. Tente de novo daqui a pouco.').catch(() => {}); } },
      onGrupo: aoGrupo,
    });
    cli = { baileys: true, aguardando: true };
    mb.iniciar().catch((e) => { log(`! avisos: ${e.message}`); mb = null; cli = null; pronto = false; });
  }

  function iniciar() {
    if (motor === 'baileys') return iniciarBaileys();
    if (cli) return;
    const { Client, LocalAuth } = require('whatsapp-web.js');
    cli = new Client({
      authStrategy: new LocalAuth({ dataPath: path.join(base, '.sessao-avisos'), clientId: 'avisos' }),
      puppeteer: { headless: true, executablePath: acharNavegador(), args: argsNavegador },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      authTimeoutMs: 90000,
    });
    cli.on('qr', async (qr) => {
      pronto = false;
      log('avisos: escaneie o QR do número de avisos (WhatsApp Business → Aparelhos conectados).');
      try {
        const img = await require('qrcode').toDataURL(qr, { margin: 2, scale: 8 });
        fs.writeFileSync(ARQ_QR, paginaQr(`<h2>Conecte o número de AVISOS</h2><img src="${img}" alt="QR code"><p>No celular do <b>segundo número</b> (WhatsApp Business): Configurações → <b>Aparelhos conectados</b> → <b>Conectar aparelho</b>. NÃO use o WhatsApp do número principal. O código muda sozinho.</p>`, true));
        if (!qrAberto) { qrAberto = true; abrirQr(ARQ_QR); }
      } catch (e) { log(`! avisos: QR: ${e.message}`); }
    });
    cli.on('ready', () => { pronto = true; numero = cli.info && cli.info.wid ? cli.info.wid.user : ''; log(`avisos: conectado como ${numero}.`); });
    // o dono escreve para o número de avisos (foto/áudio/texto da refeição, comandos): responde por aqui
    cli.on('message', async (msg) => {
      try {
        if (!A.ativo || !aoReceber || msg.fromMe || String(msg.from).endsWith('@g.us') || msg.from === 'status@broadcast') return;
        const alvo = destino();
        const meu = alvo ? alvo.split('@')[0] : '';
        const ct = await msg.getContact().catch(() => null);
        const numero = ct && (ct.number || (ct.id && ct.id.user)) || String(msg.from).split('@')[0];
        if (!meu || numero !== meu) return; // só responde ao dono
        await entregarResposta(await aoReceber(msg), (x) => cli.sendMessage(msg.from, x));
      } catch (e) {
        log(`! avisos: ${e.message}`);
        try { await cli.sendMessage(msg.from, `⚠️ ${e.message}`); } catch { /* ignora */ }
      }
    });
    // voto em enquete (botões de verdade não funcionam mais no WhatsApp Web; enquete funciona)
    cli.on('vote_update', async (voto) => {
      try {
        if (!A.ativo || !aoVotar || !voto || !voto.selectedOptions || !voto.selectedOptions.length) return;
        const quem = String(voto.voter || '').split('@')[0];
        const alvo = destino();
        if (!alvo || quem !== alvo.split('@')[0]) {
          const ct = await cli.getContactById(voto.voter).catch(() => null);
          if (!ct || ct.number !== (alvo || '').split('@')[0]) return;
        }
        const id = voto.parentMessage && voto.parentMessage.id && voto.parentMessage.id._serialized;
        await entregarResposta(await aoVotar(voto.selectedOptions[0].name, id), (x) => cli.sendMessage(voto.voter, x));
      } catch (e) { log(`! avisos: voto: ${e.message}`); }
    });
    cli.on('disconnected', (m) => { pronto = false; log(`! avisos: desconectado (${m}). Os avisos voltam a sair no grupo.`); try { cli.destroy(); } catch { /* já fechado */ } cli = null; });
    cli.on('auth_failure', (m) => log(`! avisos: falha de autenticação (${m})`));
    cli.initialize().catch((e) => { log(`! avisos: ${e.message}`); try { cli.destroy(); } catch { /* ignora */ } cli = null; pronto = false; });
  }

  async function entregar(texto, limite) {
    const alvo = destino();
    if (A.ativo && estaPronto() && alvo && cli) {
      if (mesmoNumero(alvo)) throw new Error('o número de avisos é o mesmo do principal');
      // aqui se responde por toque: a dica "mande *comando*" sai do texto e vira o caminho do menu
      const limpo = semDicas(texto), visto = limpo === texto ? texto : `${limpo}\n_Para responder, mande *oi* e toque no menu._`;
      try { if (mb) await mb.enviarTexto(jidDono(), `🔔 ${visto}`, null, limite); else await cli.sendMessage(alvo, `🔔 ${visto}`); return 'avisos'; }
      catch (e) { log(`! avisos: envio falhou (${e.message}); usando o grupo`); }
    }
    await fallback(texto);
    return 'grupo';
  }

  /** Junta os textos do minuto, na ordem. Cada chamada recebe o canal usado na entrega. */
  async function enviar(texto, tipo, { imediato = false } = {}) {
    if (tipo && A.tipos[tipo] === false) return 'mudo';
    if (imediato) return entregar(texto);
    const agora = Date.now();
    const fim = (Math.floor(agora / MINUTO) + 1) * MINUTO;
    if (lote && lote.fim !== fim) lote.entregar();
    if (!lote) {
      const atual = { fim, textos: [] };
      atual.resultado = new Promise((ok, falha) => {
        const timer = setTimeout(() => atual.entregar(), fim - agora);
        atual.entregar = () => {
          clearTimeout(timer);
          lote = null;
          entregar(atual.textos.join('\n'), agora + MINUTO).then(ok, falha);
        };
      });
      lote = atual;
    }
    lote.textos.push(texto);
    return lote.resultado;
  }

  const lista = () => `🔔 Avisos:\n${Object.entries(TIPOS).map(([k, v]) => `• ${A.tipos[k] === false ? '🔕 desligado' : '🔔 ligado'} — ${k}: ${v}`).join('\n')}\nPara mudar: *desligar aviso agua*, *ligar aviso agua*, *avisos todos desligar* ou *avisos todos ligar*. Seus lembretes ("lembra ...") sempre saem.`;
  /** Manda uma enquete (botões de toque) pelo número de avisos. Devolve false se não deu (quem chamou manda texto). */
  async function enquete(titulo, opcoes, tipo) {
    if (tipo && A.tipos[tipo] === false) return true;
    const alvo = destino();
    if (!(A.ativo && estaPronto() && alvo && cli)) return false;
    try {
      if (mb) { await mb.enviarEnquete(jidDono(), `🔔 ${titulo}`, opcoes); return true; }
      const { Poll } = require('whatsapp-web.js');
      await cli.sendMessage(alvo, new Poll(`🔔 ${titulo}`, opcoes, { allowMultipleAnswers: false }));
      return true;
    } catch (e) { log(`! avisos: enquete falhou (${e.message})`); return false; }
  }
  /** Tela do menu: devolve o código da enquete (para saber depois qual foi tocada) ou null se não deu. */
  async function telaMenu(titulo, opcoes) {
    const alvo = destino();
    if (!(A.ativo && estaPronto() && alvo && cli)) return null;
    if (mb) { const r = await mb.enviarEnquete(jidDono(), titulo, opcoes, { resposta: true }); return (r && r.key && r.key.id) || null; }
    const { Poll } = require('whatsapp-web.js');
    const r = await cli.sendMessage(alvo, new Poll(titulo, opcoes, { allowMultipleAnswers: false }));
    return (r && r.id && r.id._serialized) || null;
  }
  async function trocarFoto(msg) {
    const atual = mb;
    const conectado = () => A.ativo && atual && mb === atual && estaPronto();
    const desconectado = '⚠️ O Baileys do número de avisos não está conectado.';
    if (!conectado()) return desconectado;
    try {
      const foto = msg.type === 'image' ? msg : (msg.hasQuotedMsg ? await msg.getQuotedMessage() : null);
      if (foto?.type !== 'image') return '📷 Envie uma imagem com a legenda *avisos foto* ou responda a uma imagem com esse comando.';
      const midia = await foto.downloadMedia();
      if (!midia?.data) return '⚠️ Não consegui baixar a imagem.';
      if (!conectado()) return desconectado;
      if (mesmoNumero(destino())) return '⚠️ O número de avisos é o mesmo do principal.';
      await atual.trocarFoto(Buffer.from(midia.data, 'base64'));
      return '📷 Foto do número de avisos atualizada.';
    } catch (e) {
      if (!conectado()) return desconectado;
      log(`! avisos: foto: ${e.message}`);
      return '⚠️ Não consegui atualizar a foto do número de avisos.';
    }
  }
  async function comando(t) {
    let m;
    if (/^avisos? (lista|tipos|quais)$/.test(t) || /^quais avisos$/.test(t)) return lista();
    if ((m = t.match(/^avisos? (?:todos|tudo)\s+(ligar|liga|desligar|desliga)$/)) || (m = t.match(/^(ligar|liga|desligar|desliga)\s+(?:todos os |todos |tudo )avisos?$/))) {
      const lig = /^lig/.test(m[1]);
      for (const k of Object.keys(TIPOS)) { if (lig) delete A.tipos[k]; else A.tipos[k] = false; }
      salvarEstado(); return `${lig ? '🔔 Todos os avisos ligados.' : '🔕 Todos os avisos desligados (menos seus "lembra ...").'}\n${lista()}`;
    }
    if ((m = t.match(/^(ligar|liga|desligar|desliga)\s+avisos?\s+(?:de |do |da |dos |das )?(\w+)$/)) || (m = t.match(/^avisos?\s+(?:de |do |da |dos |das )?(\w+)\s+(ligar|liga|desligar|desliga)$/))) {
      const [acao, nome] = /^(lig|desl)/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
      const k = ALIAS[nome];
      if (!k) return `🔔 Não conheço o aviso "${nome}". Tipos: ${Object.keys(TIPOS).join(', ')}.`;
      if (/^lig/.test(acao)) delete A.tipos[k]; else A.tipos[k] = false;
      salvarEstado(); return `${/^lig/.test(acao) ? '🔔 Ligado' : '🔕 Desligado'}: ${k} — ${TIPOS[k]}.`;
    }
    if (/^avisos? (ligar|liga|ativar|ativa)$/.test(t)) {
      A.ativo = true; salvarEstado(); iniciar();
      return estaPronto() ? '🔔 Avisos ligados.' : '🔔 Ligando o número de avisos. Abri uma página com o QR code no PC: escaneie com o WhatsApp Business do SEGUNDO número (Aparelhos conectados → Conectar aparelho). Enquanto não conectar, os avisos continuam no grupo.';
    }
    if (/^avisos? (desligar|desliga|desativar|desativa)$/.test(t)) {
      A.ativo = false; salvarEstado();
      if (mb) { mb.destruir(); mb = null; cli = null; pronto = false; }
      return '🔕 Avisos pelo segundo número desligados. Voltam a sair aqui no grupo. (A sessão continua guardada; "avisos ligar" religa.)';
    }
    if (/^avisos?( status)?$/.test(t)) {
      const conectada = estaPronto();
      return `🔔 Avisos pelo segundo número: ${A.ativo ? 'ligado' : 'desligado'}; sessão ${conectada ? `conectada (${numero})` : 'não conectada'}. ${A.ativo && !conectada ? 'Os avisos saem no grupo até conectar.' : ''}`;
    }
    if (/^avisos? teste$/.test(t)) {
      const via = await enviar('Teste de aviso da ponte. Se o celular tocou, está tudo certo.', null, { imediato: true });
      return via === 'avisos' ? '🔔 Teste enviado pelo número de avisos. Chegou no seu celular?' : '🔔 O número de avisos não está pronto; o teste saiu aqui no grupo.';
    }
    return null;
  }

  if (A.ativo) iniciar();
  return { telaMenu, tipos: () => Object.entries(TIPOS).map(([chave, nome]) => ({ chave, nome: nome.replace(/ \(.*$/, ''), ligado: A.tipos[chave] !== false })), enviar, enquete, comando, trocarFoto, iniciar, pronto: estaPronto, ligado: (tipo) => A.tipos[tipo] !== false, grupos: () => (mb && mb.gruposParticipando ? mb.gruposParticipando() : []) };
}
module.exports = { criarAvisos, TIPOS };
