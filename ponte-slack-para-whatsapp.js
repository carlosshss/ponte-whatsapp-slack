const fs = require('fs');
const u = require('./util');

function criarSlackParaWhatsapp(ctx) {
  const { cfg, estado, log, wa, BASE, registro, dormir, enfileirar, marcarVisto, reagir, postar, garantirCanal, processadas, marcarProcessada, permitidos, contatoPorCanal, enviadasPelaPonte, ultimoMenu, tocarOpcao, tratarComando } = ctx;

// ----------------------------------------------------------------- Slack → WhatsApp
async function enviarWa(c, texto, m) {
  try {
    let menu = null;
    let op = null;
    try {
      menu = await ultimoMenu(c);
      op = menu && u.acharOpcao(texto, menu.dados, { permitirNumero: menu.ehUltima });
    } catch { /* sem menu */ }
    if (op) {
      try {
        const resposta = await tocarOpcao(c, menu, op);
        marcarVisto(c, resposta.id._serialized, resposta.timestamp);
        await reagir(m.channel, m.ts, 'white_check_mark');
        log(`→ ${c.apelido}: opção "${op.rotulo}" escolhida no menu`);
        return true;
      } catch (e) {
        log(`! ${c.apelido}: não consegui tocar na opção "${op.rotulo}" (${e.message}); mando como texto`);
        await postar(m.channel, `:information_source: Não consegui tocar na opção "${u.paraSlack(op.rotulo)}" do menu (${e.message}). Mandei como texto.`, { thread_ts: m.ts });
        texto = op.rotulo;
      }
    }
    try {
      const chat = await wa.getChatById(c.chatId);
      if (chat) {
        await chat.sendStateTyping();
        await dormir(Math.min(1200 + texto.length * 25, 5000)); // ritmo de gente digitando
      }
    } catch { /* conversa nova: segue sem "digitando" */ }
    const enviada = await wa.sendMessage(c.chatId, texto);
    try { const ms = estado.missoes && estado.missoes[c.apelido]; if (ctx.empresas && ms && !ms.pausada) ctx.empresas.enviada(c); } catch { /* ignora */ }
    if (enviada && enviada.id) {
      enviadasPelaPonte.add(enviada.id._serialized);
      marcarVisto(c, enviada.id._serialized, enviada.timestamp);
    }
    await reagir(m.channel, m.ts, 'white_check_mark');
    log(`→ ${c.apelido}: enviada pelo Slack`);
    return true;
  } catch (e) {
    await reagir(m.channel, m.ts, 'x');
    await postar(m.channel, `:x: Não consegui enviar no WhatsApp: ${e.message}`, { thread_ts: m.ts });
    log(`! falha ao enviar para ${c.apelido}: ${e.message}`);
    return false;
  }
}

/**
 * Manda um arquivo ao contato no WhatsApp (pedido pelo agente) e registra no canal do Slack.
 * arquivo: { buffer | caminho, nome, mimetype }
 */
async function enviarArquivoWa(c, arquivo, legenda = '') {
  const { MessageMedia } = require('whatsapp-web.js');
  if (!ctx.waPronto || !c.chatId) throw new Error('o WhatsApp não está conectado agora');
  const buf = arquivo.buffer || fs.readFileSync(arquivo.caminho);
  if (buf.length > 60 * 1024 * 1024) throw new Error(`o arquivo ${arquivo.nome} passa de 60 MB`);
  const media = new MessageMedia(arquivo.mimetype || 'application/octet-stream', buf.toString('base64'), arquivo.nome);
  const comoImagem = /^image\/(jpeg|png|webp)/.test(media.mimetype);
  const enviada = await wa.sendMessage(c.chatId, media, { caption: legenda || undefined, sendMediaAsDocument: !comoImagem });
  if (enviada && enviada.id) {
    enviadasPelaPonte.add(enviada.id._serialized);
    marcarVisto(c, enviada.id._serialized, enviada.timestamp);
  }
  try {
    const canal = await garantirCanal(c);
    await ctx.slack.client.files.uploadV2({
      channel_id: canal, file: buf, filename: arquivo.nome,
      initial_comment: `*Você via Sonnet (WhatsApp):* :paperclip: ${u.paraSlack(legenda || arquivo.nome)}`,
    });
  } catch (e) { log(`! ${c.apelido}: arquivo enviado, mas não consegui registrar no Slack: ${e.message}`); }
  log(`→ ${c.apelido}: arquivo ${arquivo.nome} (${Math.round(buf.length / 1024)} KB)`);
}

async function aoReceberSlack(m) {
  if (m.subtype && m.subtype !== 'file_share' && m.subtype !== 'thread_broadcast') return;
  if (m.bot_id) return;
  const chave = `${m.channel}:${m.ts}`;
  if (processadas.has(chave)) return; // reentrega do Slack
  marcarProcessada(m.channel, m.ts);

  if (m.channel === estado.controle) return tratarComando(m);

  const c = contatoPorCanal(m.channel);
  if (!c) return;

  if (!permitidos.has(m.user)) {
    await reagir(m.channel, m.ts, 'no_entry');
    return postar(m.channel, ':no_entry: Só o dono deste Slack pode enviar mensagens pelo WhatsApp.', { thread_ts: m.ts });
  }
  const texto = u.slackParaWhatsapp(u.textoSemRodape(m));
  if (m.thread_ts && m.thread_ts !== m.ts) {
    // resposta em thread: aprova/ajusta rascunho; nunca vai direto para o WhatsApp
    if (ctx.rascunhador && await ctx.rascunhador.aoResponderThread(m, texto)) return;
    if (texto && !texto.startsWith('//')) {
      await postar(m.channel, ':information_source: Respostas em thread não vão para o WhatsApp. Para enviar, escreva direto no canal.', { thread_ts: m.thread_ts });
    }
    return;
  }
  if (texto.startsWith('//')) return; // nota
  if (m.subtype === 'file_share') {
    await postar(m.channel, ':warning: Envio de arquivos pelo Slack ainda não é suportado. Só o texto foi considerado.', { thread_ts: m.ts });
  }
  if (!texto) return;
  if (c.permissao !== 'responder') {
    await reagir(m.channel, m.ts, 'no_entry');
    return postar(m.channel, `:no_entry: *${c.apelido}* está como *só leitura*. Nada foi enviado. Para liberar, escreva \`permissao ${c.apelido} responder\` em <#${estado.controle}>.`, { thread_ts: m.ts });
  }
  if (!ctx.waPronto || !c.chatId) {
    await reagir(m.channel, m.ts, 'warning');
    return postar(m.channel, ':warning: O WhatsApp não está conectado agora. Nada foi enviado; escreva de novo quando a ponte voltar.', { thread_ts: m.ts });
  }
  // "áudio: texto" no canal do contato: a ponte fala o texto (voz do Windows) e manda como mensagem de voz
  const pedidoVoz = texto.match(/^(?:[aá]udio|voz)\s*[:\-]\s*([\s\S]{2,1500})$/i);
  if (pedidoVoz) return enfileirar(c.apelido, () => enviarVozWa(c, pedidoVoz[1].trim(), m));
  if (ctx.rascunhador) await ctx.rascunhador.aoResponderVoce(c);
  return enfileirar(c.apelido, () => enviarWa(c, texto, m));
}

async function enviarVozWa(c, texto, m) {
  const { MessageMedia } = require('whatsapp-web.js');
  try {
    await reagir(m.channel, m.ts, 'hourglass_flowing_sand');
    const ogg = await require('./tts').gerarAudio(texto, BASE);
    const media = new MessageMedia('audio/ogg; codecs=opus', ogg.toString('base64'), 'voz.ogg');
    const enviada = await wa.sendMessage(c.chatId, media, { sendAudioAsVoice: true });
    if (enviada && enviada.id) { enviadasPelaPonte.add(enviada.id._serialized); marcarVisto(c, enviada.id._serialized, enviada.timestamp); }
    if (ctx.rascunhador) await ctx.rascunhador.aoResponderVoce(c);
    await reagir(m.channel, m.ts, 'white_check_mark');
    registro.contar('enviadas', { contato: c.apelido, detalhe: 'voz' });
    log(`→ ${c.apelido}: mensagem de voz (${texto.length} caracteres)`);
  } catch (e) {
    log(`! ${c.apelido}: voz: ${e.message}`);
    await reagir(m.channel, m.ts, 'warning');
    await postar(m.channel, `:warning: Não consegui mandar o áudio (${u.paraSlack(e.message)}). Nada foi enviado.`, { thread_ts: m.ts });
  }
}

/** Mensagens escritas no Slack enquanto a ponte estava desligada: não envia, só avisa. */
async function avisarPerdidasNoSlack() {
  const desde = estado.slackVistoAte;
  if (!desde) return;
  for (const c of cfg.contatos) {
    const canal = estado.canais[c.apelido];
    if (!canal) continue;
    let r;
    try {
      r = await ctx.slack.client.conversations.history({ channel: canal, oldest: String(desde - 120), limit: 50 });
    } catch { continue; }
    for (const m of (r.messages || []).reverse()) {
      if (m.bot_id || (m.subtype && m.subtype !== 'file_share') || !permitidos.has(m.user)) continue;
      if (processadas.has(`${canal}:${m.ts}`)) continue;
      if (u.slackParaWhatsapp(u.textoSemRodape(m)).startsWith('//')) continue;
      marcarProcessada(canal, m.ts);
      await reagir(canal, m.ts, 'warning');
      await postar(canal, ':warning: Esta mensagem foi escrita com a ponte desligada e *não* foi enviada. Se ainda quiser enviar, escreva de novo.', { thread_ts: m.ts });
    }
  }
}

  return { aoReceberSlack, enviarWa, enviarArquivoWa, avisarPerdidasNoSlack };
}

module.exports = { criarSlackParaWhatsapp };
