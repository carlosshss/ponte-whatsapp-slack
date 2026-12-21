const u = require('./util');
const saude = require('./saude');

function criarComandos(ctx) {
  const { cfg, estado, salvarEstado, salvarConfig, log, wa, meuNumero, contatoPorNumero, contatoPorApelido, resolverContato, esquecerContato, formatarNumero, garantirCanal, postar, permitidos, AJUDA_CONTROLE, recuperarAtrasadas } = ctx;

// ----------------------------------------------------------------- comandos
function hoje() {
  return saude.dia(); // data local
}

/** Autoriza um número novo (comando novo no Slack ou pedido no grupo). Lança Error com o motivo. */
async function adicionarContato(numero, apelido, { permissao = 'responder', por = 'slack' } = {}) {
  numero = u.normalizarNumero(numero);
  if (numero.length < 12 || numero.length > 15) throw new Error(`número inválido: ${numero}`);
  const existente = contatoPorNumero(numero);
  if (existente) return existente;
  let base = u.normalizarApelido(apelido) || numero;
  let ap = base;
  for (let i = 2; contatoPorApelido(ap); i++) ap = `${base}-${i}`;
  if (estado.novos.dia !== hoje()) estado.novos = { dia: hoje(), qtd: 0 };
  if (estado.novos.qtd >= cfg.limiteNovosPorDia) {
    throw new Error(`Limite de ${cfg.limiteNovosPorDia} números novos por dia atingido (proteção contra bloqueio do WhatsApp). Ajuste "limiteNovosPorDia" no config.json se precisar.`);
  }
  if (!ctx.waPronto) throw new Error('O WhatsApp não está conectado agora; tente de novo quando a ponte voltar.');
  const wid = await wa.getNumberId(numero).catch(() => null);
  if (!wid) throw new Error(`O número ${formatarNumero(numero)} não tem WhatsApp.`);
  const c = { numero, apelido: ap, permissao, adicionadoPor: por, adicionadoEm: new Date().toISOString() };
  cfg.contatos.push(c);
  salvarConfig();
  estado.novos.qtd += 1;
  await resolverContato(c);
  estado.ultimoWaTs[c.apelido] = estado.ultimoWaTs[c.apelido] || Math.floor(Date.now() / 1000) - 1;
  await garantirCanal(c);
  await recuperarAtrasadas(c);
  log(`Número novo autorizado (${por}): ${c.apelido} (${c.numero}), ${c.permissao}.`);
  return c;
}

/** Código de pareamento (8 caracteres) para entrar sem QR — pedido pelo #wa-controle. */
async function tratarPedidoDeCodigo(cmd, canal) {
  if (ctx.waPronto) {
    return postar(canal, `:white_check_mark: O WhatsApp já está conectado${meuNumero() ? ' (' + formatarNumero(meuNumero()) + ')' : ''}. Não precisa de código.`);
  }
  const numero = cmd.numero || meuNumero();
  if (!numero) {
    return postar(canal, ':x: Ainda não sei qual número precisa entrar. Escreva `codigo 47 99999-9999` (DDD + número) ou escaneie o QR em `qr.html`.');
  }
  if (!wa || (typeof wa.parear !== 'function' && typeof wa.requestPairingCode !== 'function')) {
    return postar(canal, ':x: O WhatsApp não está aberto agora (a estação não respondeu). Se ela estiver conectada, reinicie a ponte; senão escaneie o QR em `qr.html`.');
  }
  try {
    // estação (zap.js) ou Chrome local: os dois sabem pedir o código
    const r = typeof wa.parear === 'function'
      ? await wa.parear(numero)
      : { ok: true, codigo: await wa.requestPairingCode(numero, true), numero };
    if (r && r.numero) { estado.numeroWhatsapp = r.numero; salvarEstado(); }
    log(`código de pareamento pedido para ${formatarNumero(numero)}`);
    return postar(canal, [
      `:key: *Código de pareamento para ${formatarNumero(numero)}:* \`${r.codigo}\``,
      'No celular desse número: WhatsApp → Configurações → *Aparelhos conectados* → *Conectar aparelho* → *Conectar com número de telefone* → digite o código acima.',
      'O código vale poucos minutos. Se expirar, escreva `codigo` de novo.',
    ].join('\n'));
  } catch (e) {
    log(`! código de pareamento: ${e.message}`);
    return postar(canal, `:x: Não consegui gerar o código: ${u.paraSlack(e.message)}`);
  }
}

async function tratarComando(m) {
  const canal = m.channel;
  const cmd = u.interpretarComando(u.textoSemRodape(m));
  if (!cmd) {
    // não é comando: pode ser a sua resposta a uma pergunta ❓ do agente
    if (!ctx.agente || !permitidos.has(m.user)) return;
    try {
      const r = await ctx.agente.decidirPeloSlack(u.textoSemRodape(m));
      if (r) return postar(canal, r);
    } catch (e) {
      log(`! decisão pelo Slack: ${e.message}`);
      return postar(canal, `:x: ${e.message}`);
    }
    return;
  }
  if (!permitidos.has(m.user)) {
    return postar(canal, ':no_entry: Só o dono deste Slack pode usar os comandos.');
  }
  if (cmd.acao === 'erro') return postar(canal, `:x: ${cmd.motivo}. Escreva \`ajuda\` para ver o formato.`);
  if (cmd.acao === 'ajuda') return postar(canal, AJUDA_CONTROLE);
  if (cmd.acao === 'codigo') return tratarPedidoDeCodigo(cmd, canal);
  if (cmd.acao.startsWith('rascunho')) return postar(canal, ctx.rascunhador.comando(cmd));

  if (cmd.acao === 'lista') {
    if (!cfg.contatos.length) return postar(canal, 'Nenhum número autorizado ainda.');
    const linhas = cfg.contatos.map((c) => {
      const ch = estado.canais[c.apelido] ? `<#${estado.canais[c.apelido]}>` : '(sem canal)';
      return `• *${c.apelido}* ${formatarNumero(c.numero)} — ${c.permissao === 'responder' ? 'ler e responder' : 'só leitura'} — ${ch}${c.chatId ? '' : ' — :warning: sem WhatsApp'}`;
    });
    return postar(canal, linhas.join('\n'));
  }

  if (cmd.acao === 'novo') {
    if (contatoPorApelido(cmd.apelido)) return postar(canal, `:x: Já existe um contato com o apelido *${cmd.apelido}*.`);
    const repetido = contatoPorNumero(cmd.numero);
    if (repetido) return postar(canal, `:information_source: Esse número já está autorizado como *${repetido.apelido}*: <#${estado.canais[repetido.apelido]}>.`);
    let c;
    try {
      c = await adicionarContato(cmd.numero, cmd.apelido, { permissao: cmd.permissao, por: 'slack' });
    } catch (e) {
      return postar(canal, `:x: ${e.message}`);
    }
    const id = estado.canais[c.apelido];
    return postar(canal, `:white_check_mark: *${c.apelido}* (${formatarNumero(c.numero)}) autorizado para *${c.permissao === 'responder' ? 'ler e responder' : 'só leitura'}*. Canal: <#${id}>. Escreva lá a primeira mensagem para iniciar a conversa.`);
  }

  const c = contatoPorApelido(cmd.apelido);
  if (!c) return postar(canal, `:x: Não achei o contato *${cmd.apelido}*. Escreva \`lista\` para ver os apelidos.`);

  if (cmd.acao === 'permissao') {
    c.permissao = cmd.permissao;
    salvarConfig();
    return postar(canal, `:white_check_mark: *${c.apelido}* agora está como *${c.permissao === 'responder' ? 'ler e responder' : 'só leitura'}*.`);
  }
  if (cmd.acao === 'remover') {
    cfg.contatos = cfg.contatos.filter((x) => x !== c);
    salvarConfig();
    esquecerContato(c);
    if (estado.canais[c.apelido]) {
      await postar(estado.canais[c.apelido], ':no_entry_sign: Este número foi removido da lista. A ponte parou de espelhar esta conversa.').catch(() => {});
    }
    return postar(canal, `:white_check_mark: *${c.apelido}* removido da lista.`);
  }
}

  return { tratarComando, adicionarContato };
}

module.exports = { criarComandos };
