// Segundo WhatsApp (número só de avisos). A ponte usa essa sessão para mandar ao número principal do dono
// os avisos, lembretes e resumos; assim o celular toca (o WhatsApp não notifica mensagens que você manda para si mesmo).
// Pedidos e conversas continuam no grupo "Meu". Se a sessão de avisos não estiver pronta, o aviso comum cai no grupo;
// o aviso financeiro/privado (banco, prazos, e-mails, empresas, resumo do dia) fica em espera e é reenviado no mesmo número.
// Comandos no grupo: avisos ligar | avisos desligar | avisos status | avisos teste | avisos foto

const { semDicas } = require('./menu');
const { randomUUID } = require('node:crypto');
const { criarRegistroMensagens, criarControle, atrasadaValida, avisoInterrompida } = require('./mensagens-dono');
const MINUTO = 60000;

/** Por que deu errado, em palavras simples: o detalhe técnico fica no log (T-0016 W4). */
const motivoAviso = (e) => {
  const m = String((e && e.message) || e || '');
  if ((e && e.limiteUso) || /limit|limite de uso/i.test(m)) return 'o limite de uso da IA estourou';
  if (/tempo esgotado|timeout|timed? out|demor/i.test(m)) return 'demorou demais';
  if (/ECONN|ENOTFOUND|ETIMEDOUT|fetch failed|network|socket|\brede\b|conex[ãa]o|desconectado/i.test(m)) return 'a conexão falhou';
  return 'deu um erro inesperado';
};

const TIPOS = {
  remedio: 'remédio da manhã', agua: 'água', mercado: 'mercado (estoque, preços, relatório semanal)', resumos: 'resumo do dia',
  prazos: 'prazos, manutenções e aniversários', grupos: 'resumo e menções em grupos', empresas: 'empresas (protocolo, golpe, cobrar resposta)', emails: 'e-mails (contas, rastreio)', banco: 'banco (saídas sem explicação e entradas)',
  aparelho: 'aparelho (S20 fora da tomada, bateria baixa, quente, memória cheia ou reiniciado)',
  refeicoes: 'refeições de sempre (pergunta no café, almoço e janta se você comeu aquilo)',
};
const ALIAS = { remedio: 'remedio', remedios: 'remedio', agua: 'agua', mercado: 'mercado', estoque: 'mercado', resumo: 'resumos', resumos: 'resumos', prazo: 'prazos', prazos: 'prazos', aniversario: 'prazos', aniversarios: 'prazos', grupo: 'grupos', grupos: 'grupos', empresa: 'empresas', empresas: 'empresas', email: 'emails', emails: 'emails', banco: 'banco', bancos: 'banco', aparelho: 'aparelho', celular: 'aparelho', servidor: 'aparelho', bateria: 'aparelho', refeicao: 'refeicoes', refeicoes: 'refeicoes', comida: 'refeicoes', calorias: 'refeicoes' };

function criarAvisos({ base, estado, salvarEstado, log, destino, destinoPersistido = () => null, destinoGrupo = () => null, abrirQr, paginaQr, acharNavegador, argsNavegador = [], fallback, aoReceber = null, aoVotar = null, aoGrupo = null, aoDireto = null, motor = 'baileys', silencio = () => false }) {
  const path = require('path');
  const fs = require('fs');
  const A = (estado.avisos = estado.avisos || { ativo: false });
  A.tipos = A.tipos || {};
  // T-0232/R4: preferências por assunto — janela de silêncio ('22-7') e teto diário por tipo.
  A.silencioPorTipo = A.silencioPorTipo || {};
  A.limiteDiarioPorTipo = A.limiteDiarioPorTipo || {};
  const recibos = require('./recibos-avisos').criarRecibosAvisos(A, salvarEstado);
  const adiaveis = new Set(['mercado', 'resumos', 'grupos', 'agua', 'emails', 'banco']);
  const caixaAvisos = require('./caixa-avisos').criarCaixaAvisos(A, salvarEstado);
  let cli = null;
  let pronto = false;
  let numero = '';
  let qrAberto = false;
  const lotes = new Map();
  const imediatos = new Map(); // somente envios simultâneos, não suprime eventos legítimos posteriores
  const entregas = { avisos: 0, grupo: 0, espera: 0, falhas: 0, desconhecido: 0, mudo: 0 };
  // Histórico operacional. O texto aparece no painel do dono (pedido dele), sem senha, código nem números longos;
  // nada de telefone, endereço ou mensagem de erro bruta.
  const textoDoCartao = (t) => {
    const s = String(t ?? '').replace(/\n_Para responder[^\n]*_$/, '').trim();
    if (!s) return {};
    if (/senha|c[óo]digo de|\btoken\b|\bpin\b|\bcvv\b/i.test(s)) return { texto: 'Conteúdo protegido (senha ou código).', inteiro: false };
    // T-0232/R9 (P9): e-mails, protocolos/matrículas e endereços também saem mascarados.
    const limpo = s
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '•••')
      .replace(/\b(protocolo|matr[íi]cula|contrato|inscri[çc][ãa]o)\b[\s:]*[\d./-]{4,}/gi, '$1 •••')
      .replace(/\b(rua|av\.?|avenida|travessa|alameda|estrada)\s+[^,;\n]{3,40}(?:,?\s*(?:n[ºo°.]*\s*)?\d{1,5})?/gi, '$1 •••')
      .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\d{8,}/g, '•••');
    return { texto: limpo.slice(0, 1200), inteiro: limpo === s && s.length <= 1200 };
  };
  const categoriaAviso = t => typeof t === 'string' && Object.hasOwn(TIPOS,t) ? t : 'outros';
  function registrarEntrega(situacao, tipos, privado, quantidade=1, extra={}) {
    const lista = Array.isArray(A.historicoEntrega) ? A.historicoEntrega : [];
    const item = { id: randomUUID(), em: Date.now(), situacao, tipos: [...new Set(tipos.map(categoriaAviso))],
      privado: !!privado, quantidade: Math.max(1, Math.min(10000, Number(quantidade) || 1)), ...extra };
    lista.push(item);
    A.historicoEntrega=lista.slice(-120);
    try{salvarEstado();}catch{log('! avisos: histórico operacional indisponível');}
    return item;
  }
  const ARQ_QR = path.join(base, 'qr-avisos.html');

  // ---------- motor Baileys (padrão): sem navegador, muito mais leve ----------
  let mb = null;
  const estaPronto = () => pronto && (motor !== 'baileys' || !!mb?.ligado());
  const mesmoNumero = (alvo) => numero && alvo && alvo.replace(/\D/g, '').startsWith(numero);
  const jidDono = () => { const a = destino(); return a ? `${a.split('@')[0]}@s.whatsapp.net` : ''; };
  const ehDono = (m) => {
    const meu = (destino() || '').split('@')[0]; if (!meu) return false;
    const candidatos = [m.key.remoteJid, m.key.remoteJidAlt, m.key.participantAlt, m.key.senderPn].filter(Boolean);
    const id = (j) => String(j).split('@')[0].split(':')[0];
    const numeroConfirmado = candidatos.some((j) => /@s\.whatsapp\.net$/.test(j) && id(j) === meu);
    const idVinculo = meu + ':' + numero;
    const lid = String(m.key.remoteJid || '').endsWith('@lid') ? id(m.key.remoteJid) : null;
    if (numeroConfirmado) {
      if (lid && numero && (A.donoLid !== lid || A.donoLidDe !== idVinculo)) {
        A.donoLid = lid;
        A.donoLidDe = idVinculo;
        salvarEstado();
      }
      return true;
    }
    return !!(lid && numero && A.donoLidDe === idVinculo && A.donoLid === lid);
  };
  /** Resposta do dono: texto, { texto, depois } (manda o texto e depois a enquete de volta) ou true (já respondeu por conta própria). */
  async function entregarResposta(resp, mandar) {
    if (!resp || resp === true) return;
    const texto = typeof resp === 'object' ? resp.texto : resp;
    if (texto) await mandar(texto);
    if (resp.depois) await resp.depois();
  }
  // Arquivos são fornecidos pelo cofre interno, não por caminhos sugeridos pelo modelo.
  async function conferirArquivo(arquivo) {
    const st = await fs.promises.stat(arquivo.caminho);
    if (!st.isFile() || st.size > 25 * 1024 * 1024) throw new Error('Arquivo indisponível ou maior que 25 MB.');
  }
  // O identificador de origem não contém o número em claro e é conferido novamente
  // em toda entrega assíncrona, inclusive após reiniciar.
  const origemPesquisa = () => {
    const alvo = destino();
    return alvo ? 'avisos:' + require('crypto').createHash('sha256').update(alvo).digest('hex') : null;
  };
  async function entregarPesquisaDireta(origem, texto, arquivo = null) {
    const alvo = destino(), motorAtual = mb, clienteAtual = cli;
    const pode = () => !!(alvo && A.ativo && estaPronto() && cli === clienteAtual && mb === motorAtual && origem === origemPesquisa());
    if (!pode()) return false;
    if (arquivo) {
      await conferirArquivo(arquivo);
      if (!pode()) return false;
      if (mb) await motorAtual.enviarDocumento(jidDono(), arquivo, texto, null, pode);
      else {
        const media = require('whatsapp-web.js').MessageMedia.fromFilePath(arquivo.caminho);
        media.filename = arquivo.nome; media.mimetype = arquivo.mimetype;
        await clienteAtual.sendMessage(alvo, media, { caption: texto, sendMediaAsDocument: true });
      }
    } else if (mb) await motorAtual.enviarTexto(jidDono(), texto, null, undefined, true, pode);
    else await clienteAtual.sendMessage(alvo, texto);
    return true;
  }
  // ---------- mensagens do dono que não podem sumir num reinício (mensagens-dono.js) ----------
  let registroM = null, controleM = null, vivoAntesDaConexao = null, batimento = null, retomando = false;
  const registroMsgs = () => registroM || (registroM = criarRegistroMensagens({ base, log }));
  const controleMsgs = () => controleM || (controleM = criarControle({ registro: registroMsgs(), log }));
  async function tratarVoto(opcao, jid, ctx) {
    const dono = destino();
    if (!A.ativo || !aoVotar || !dono || !ehDono({ key: { remoteJid: jid } })) return;
    if (ctx.votante && !ehDono({ key: { remoteJid: ctx.votante } })) return;
    try { await entregarResposta(await aoVotar(opcao, ctx.enquete, origemPesquisa(), { titulo: ctx.titulo, opcoes: ctx.opcoes, escolhidas: ctx.escolhidas }), (x) => destino() === dono ? ctx.responder(jid, x) : false); }
    catch (e) { log('! avisos: falha ao tratar voto'); if (destino() === dono) await ctx.responder(jid, '⚠️ Não consegui confirmar o resultado. Confira o status antes de repetir.').catch(() => {}); }
  }
  async function tratarDoDono(msg, m, responder) {
    const dono = destino(), jid = m.key.remoteJid, motorAtual = mb;
    const podeResponder = () => A.ativo && destino() === dono && estaPronto() && mb === motorAtual;
    const responderDireto = async (texto, { breve = false } = {}) => {
      if (!podeResponder()) return false;
      await responder(jid, texto, podeResponder, breve);
      return true;
    };
    responderDireto.autorizado = podeResponder;
    responderDireto.origemPesquisa = origemPesquisa();
    responderDireto.arquivo = async (arquivo, legenda) => {
      if (!podeResponder()) return false;
      await conferirArquivo(arquivo);
      if (!podeResponder()) return false;
      await motorAtual.enviarDocumento(jid, arquivo, legenda, m.key, podeResponder);
      return true;
    };
    responderDireto.enquete = async (titulo, opcoes) => {
      if (!podeResponder()) return null;
      const r = await motorAtual.enviarEnquete(jid, String(titulo || '').slice(0, 250), (opcoes || []).map(String), { resposta: true });
      return (r && ((r.key && r.key.id) || r.id)) || null;
    };
    try { await entregarResposta(await aoReceber(msg, responderDireto), responderDireto); }
    catch (e) { log(`! avisos: ${e.message}`); try { await responderDireto(`⚠️ Não consegui confirmar o resultado (${motivoAviso(e)}). Confira o status antes de repetir o pedido.`); } catch { /* ignora */ } }
  }
  /**
   * Na partida: o que chegou e não começou é tratado uma vez; o que estava em tratamento quando a ponte morreu NÃO roda de novo
   * (poderia lançar o gasto ou agir duas vezes): o dono é avisado uma vez para conferir. Tenta de novo no próximo batimento se ainda não deu.
   */
  async function retomarMensagens() {
    if (retomando || !A.ativo || !mb || !estaPronto() || !destino() || !aoReceber) return;
    const motorAtual = mb, controle = controleMsgs(), registro = registroMsgs();
    const abertas = registro.abertas().filter((i) => !controle.emVoo(i.id));
    if (!abertas.length) return;
    retomando = true;
    try {
      for (const item of abertas) {
        if (mb !== motorAtual || !estaPronto()) return;
        if (item.dono && item.dono !== destino()) { registro.terminar(item.id); continue; } // era de outro dono: não é mais nosso
        const jid = jidDono();
        if (item.situacao === 'recebida' && item.tipo === 'chat' && item.texto) {
          log(`avisos: tratando a mensagem ${item.id} que chegou durante o desligamento.`);
          const msg = { id: { _serialized: item.id }, from: jid, body: item.texto, type: 'chat', fromMe: false, hasMedia: false, vCards: [], _data: {}, isForwarded: false, hasQuotedMsg: false };
          await controle.executar(item.id, () => tratarDoDono(msg, { key: { remoteJid: jid, id: item.id } }, (j, t, aut, breve) => motorAtual.enviarTexto(j, t, null, undefined, true, aut, breve)));
          continue;
        }
        // em tratamento (ou mídia que não dá para refazer): só avisa, uma vez
        try {
          await motorAtual.enviarTexto(jid, avisoInterrompida(item), null, undefined, true, () => A.ativo && destino() === item.dono);
          registro.terminar(item.id, { interrompida: true });
          log(`avisos: avisei o dono que reiniciei enquanto lia a mensagem ${item.id}.`);
        } catch (e) { log(`! avisos: não consegui avisar da mensagem interrompida ${item.id} (${e.message}); tento de novo.`); }
      }
    } finally { retomando = false; }
  }
  /** Desligando: não aceita mensagem nova do dono e espera as em andamento (até `prazoMs`). Devolve quantas ficaram sem terminar. */
  async function aguardarMensagens(prazoMs) {
    const n = await controleMsgs().encerrar(prazoMs);
    if (estaPronto()) { try { registroMsgs().batida(); } catch { /* só um registro */ } }
    return n;
  }
  function iniciarBatimento() {
    if (batimento) return;
    batimento = setInterval(() => {
      if (!estaPronto()) return;
      try { registroMsgs().batida(); } catch { /* o registro avisa sozinho */ }
      retomarMensagens().catch((e) => log(`! avisos: retomada: ${e.message}`));
    }, MINUTO);
    batimento.unref();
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
      onPronto: (n) => {
        pronto = true; numero = n; cli = { baileys: true }; retomarPendentes();
        // o último batimento ANTES desta conexão separa o que chegou com a ponte fora do histórico velho
        vivoAntesDaConexao = registroMsgs().vivoEm(); iniciarBatimento();
        retomarMensagens().catch((e) => log(`! avisos: retomada: ${e.message}`));
      },
      onCaiu: (motivo, grave) => { pronto = false; cli = null; mb = null; log(`! avisos: ${grave ? 'sessão encerrada ou restrita' : 'sem conexão'} (${motivo}). Os avisos comuns voltam a sair no grupo; os privados ficam em espera.`); fallback(`⚠️ O número de avisos caiu (${motivo}). Os avisos comuns saem aqui até você religar com *avisos ligar*; os financeiros/privados ficam em espera.${grave ? ' Não vou reconectar sozinho: se o WhatsApp restringiu o número, é melhor esperar.' : ''}`).catch(() => {}); },
      onMensagem: async (msg, m, ctx) => {
        // Mensagem direta de quem não é o dono: pode ser um mercado (Brasil Atacadista) mandando
        // oferta no contato. Não é comando; vai para o monitor de ofertas.
        if (!ehDono(m)) {
          if (ctx.atrasada) return; // o que chegou com a ponte fora só vale se for do dono
          if (A.ativo && aoDireto) { try { await aoDireto(msg, m, ctx); } catch (e) { log(`! avisos: direto: ${e.message}`); } }
          return;
        }
        if (!A.ativo || !aoReceber) return;
        const id = m.key.id;
        if (ctx.atrasada && !atrasadaValida({ registro: registroMsgs(), id, tsMs: ctx.atrasada.em, vivoAntes: vivoAntesDaConexao })) return;
        // cada mensagem do dono é tratada uma só vez e fica registrada até terminar (mensagens-dono.js)
        await controleMsgs().tratar(id, { texto: msg.body, tipo: msg.type, dono: destino() }, () => tratarDoDono(msg, m, ctx.responder));
      },
      onVoto: (opcao, jid, ctx) => controleMsgs().acompanhar(tratarVoto(opcao, jid, ctx)), // o desligamento espera o toque em andamento
      onGrupo: aoGrupo, aceitarAtrasadas: true,
      onEntrega: (k) => {
        const alvo = destino();
        if (alvo && ehDono({ key: k })) recibos.receber(k.id, alvo);
      },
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
    cli.on('ready', () => { pronto = true; numero = cli.info && cli.info.wid ? cli.info.wid.user : ''; log(`avisos: conectado como ${numero}.`); retomarPendentes(); });
    // o dono escreve para o número de avisos (foto/áudio/texto da refeição, comandos): responde por aqui
    cli.on('message', async (msg) => {
      try {
        if (!A.ativo || !aoReceber || msg.fromMe || String(msg.from).endsWith('@g.us') || msg.from === 'status@broadcast') return;
        const alvo = destino();
        const meu = alvo ? alvo.split('@')[0] : '';
        const ct = await msg.getContact().catch(() => null);
        const numero = ct && (ct.number || (ct.id && ct.id.user)) || String(msg.from).split('@')[0];
        if (!meu || numero !== meu || destino() !== alvo) return; // só responde ao dono atual
        const dono = destino(), jid = msg.from, clienteAtual = cli;
        const podeResponder = () => A.ativo && destino() === dono && estaPronto() && cli === clienteAtual;
        const responderDireto = async (texto) => {
          if (!podeResponder()) return false;
          await clienteAtual.sendMessage(jid, texto);
          return true;
        };
        responderDireto.autorizado = podeResponder;
        responderDireto.origemPesquisa = origemPesquisa();
        responderDireto.arquivo = async (arquivo, legenda) => {
          if (!podeResponder()) return false;
          await conferirArquivo(arquivo);
          if (!podeResponder()) return false;
          const media = require('whatsapp-web.js').MessageMedia.fromFilePath(arquivo.caminho);
          media.filename = arquivo.nome;
          if (arquivo.mimetype) media.mimetype = arquivo.mimetype;
          await clienteAtual.sendMessage(jid, media, { caption: legenda, sendMediaAsDocument: true });
          return true;
        };
        responderDireto.enquete = async (titulo, opcoes) => {
          if (!podeResponder()) return null;
          const { Poll } = require('whatsapp-web.js');
          const r = await clienteAtual.sendMessage(jid, new Poll(String(titulo || '').slice(0, 250), (opcoes || []).map(String), { allowMultipleAnswers: false }));
          return (r && r.id && (r.id._serialized || r.id.id)) || null;
        };
        await entregarResposta(await aoReceber(msg, responderDireto), responderDireto);
      } catch (e) {
        log(`! avisos: ${e.message}`);
        // A identidade e o cliente podem ter mudado durante a falha.
      }
    });
    // voto em enquete (botões de verdade não funcionam mais no WhatsApp Web; enquete funciona)
    cli.on('message_ack', (msg, ack) => {
      const alvo = destino();
      if (ack >= 2 && msg.fromMe && msg.to === alvo) recibos.receber(msg.id?._serialized, alvo);
    });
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
        if (destino() !== alvo) return;
        await entregarResposta(await aoVotar(voto.selectedOptions[0].name, id, origemPesquisa()), (x) => destino() === alvo ? cli.sendMessage(voto.voter, x) : false);
      } catch (e) { log(`! avisos: voto: ${e.message}`); }
    });
    cli.on('disconnected', (m) => { pronto = false; log(`! avisos: desconectado (${m}). Os avisos voltam a sair no grupo.`); try { cli.destroy(); } catch { /* já fechado */ } cli = null; });
    cli.on('auth_failure', (m) => log(`! avisos: falha de autenticação (${m})`));
    cli.initialize().catch((e) => { log(`! avisos: ${e.message}`); try { cli.destroy(); } catch { /* ignora */ } cli = null; pronto = false; });
  }

  // ---------- entrega: desfecho real por canal ----------
  // 'avisos'    → entregue no número de avisos
  // 'grupo'     → entregue no grupo (fallback), só quando o fallback CONFIRMA a entrega
  // 'mudo'      → aviso desligado pelo dono; nada foi enviado
  // 'em espera' → falha transitória no canal do dono; reenvio idempotente agendado
  // false       → não entregue e sem reenvio (erro definitivo); nunca é "grupo" por engano
  const PRIVADOS = new Set(['banco', 'prazos', 'emails', 'empresas', 'resumos']);
  // T-0232/R4: ordem de entrega explícita quando várias coisas saem juntas (menos ruído, nada perdido)
  const PRIORIDADE = ['prazos', 'remedio', 'banco', 'empresas', 'agenda', 'emails', 'mercado', 'grupos', 'resumos', 'aparelho', 'outros'];
  const ordemDeEntrega = (tipos) => Math.min(...((tipos && tipos.length ? tipos : ['outros']).map((t) => { const i = PRIORIDADE.indexOf(t); return i < 0 ? PRIORIDADE.length - 1 : i; })));
  const JANELA_ASSUNTO = 15 * 60000;
  const horaNaJanela = (j, d = new Date()) => {
    const m2 = String(j || '').match(/^(\d{1,2})\s*(?:-|a?s?)\s*(\d{1,2})$/i);
    if (!m2) return false;
    const h = d.getHours(), a = Number(m2[1]), b = Number(m2[2]);
    return a === b ? false : (a < b ? h >= a && h < b : h >= a || h < b);
  };
  const silencioDoTipo = (tipo) => horaNaJanela((A.silencioPorTipo || {})[tipo]);
  // Aviso sem tipo definido conta como privado: na dúvida, não muda de destino sozinho.
  const ehPrivado = (tipo) => !tipo || PRIVADOS.has(tipo);
  const pendentes = new Map(); // id -> { id, texto, tentativas, timer, enviando }
  let pendentesBloqueados = false;
  const LIMITE_PENDENTES = 100;
  // Não persistir texto privado sem criptografia. O arquivo fica no estado local cifrado.
  function salvarPendentes() {
    if (pendentesBloqueados || !process.env.PONTE_SENHA) return false;
    try {
      const { cifrar } = require('./cripto');
      const dados = [...pendentes.values()].map(({ id, texto, alvo, expira, tentativas, enviando, tipos }) => ({ id, texto, alvo, expira, tentativas, tipos, enviando: !!enviando }));
      const anterior = A.pendentesCifrados;
      A.pendentesCifrados = cifrar(Buffer.from(JSON.stringify(dados)), process.env.PONTE_SENHA).toString('base64');
      try { if (salvarEstado(true) === false) throw new Error('Armazenamento indisponível.'); }
      catch (e) { A.pendentesCifrados = anterior; throw e; }
      return true;
    } catch { log('! avisos: persistência cifrada da fila indisponível'); return false; }
  }
  function restaurarPendentes() {
    if (!A.pendentesCifrados) return;
    if (!process.env.PONTE_SENHA) { pendentesBloqueados = true; return; }
    try {
      const { decifrar } = require('./cripto');
      const dados = JSON.parse(decifrar(Buffer.from(A.pendentesCifrados, 'base64'), process.env.PONTE_SENHA).toString('utf8'));
      if (!Array.isArray(dados)) throw new Error('fila inválida');
      for (const p of dados) {
        if (!p || typeof p.texto !== 'string' || typeof p.alvo !== 'string' || p.id !== identificador(p.alvo + '\n' + p.texto) || !Number.isFinite(p.expira) || p.expira <= Date.now() || !Number.isInteger(p.tentativas) || p.tentativas < 0 || p.tentativas >= MAX_REENVIOS) continue;
        // Um envio interrompido pode já ter sido aceito pelo WhatsApp. Não repetir sem evidência.
        if (p.enviando) { registrarEntrega('desconhecido',['outros'],true); continue; }
        pendentes.set(p.id, { ...p, timer: null, enviando: false });
      }
      salvarPendentes();
    } catch {
      pendentesBloqueados = true;
      pendentes.clear();
      log('! avisos: não foi possível restaurar a fila cifrada; preservada sem sobrescrever');
    }
  }
  const MAX_REENVIOS = 3;
  const VALIDADE_REENVIO = 24 * 60 * MINUTO;
  const ESPERA_REENVIO = [MINUTO, 5 * MINUTO, 15 * MINUTO];
  const identificador = (texto) => require('crypto').createHash('sha256').update(String(texto)).digest('hex');

  /** Só conta como entregue no grupo quando o fallback devolve um desfecho que confirma. */
  function desfechoDoFallback(r) {
    if (r === 'grupo' || r === true) return { entregue: true, canal: 'grupo' };
    if (r && typeof r === 'object' && r.entregue === true) return { entregue: true, canal: r.canal || 'grupo' };
    if (r && typeof r === 'object' && r.entregue === false) return { entregue: false, canal: r.canal || 'grupo', motivo: r.motivo };
    if (r === 'mudo') return { entregue: false, canal: 'grupo', motivo: 'o aviso está desligado' };
    if (r === 'em espera') return { entregue: false, canal: 'grupo', motivo: 'ficou em espera de reenvio' };
    return { entregue: false, canal: 'grupo', motivo: 'o fallback não confirmou a entrega' };
  }
  async function entregarNoGrupo(texto, grupoEsperado) {
    if (grupoEsperado && destinoGrupo() !== grupoEsperado) {
      log('! avisos: grupo original indisponível ou alterado; não redirecionei');
      return false;
    }
    try {
      const d = desfechoDoFallback(await fallback(texto, grupoEsperado));
      if (d.entregue) return 'grupo';
      log(`! avisos: o grupo não confirmou a entrega${d.motivo ? ` (${d.motivo})` : ''}; não vou dizer que saiu.`);
      return false;
    } catch (e) {
      log(`! avisos: o grupo não confirmou a entrega (${e.message}); não vou dizer que saiu.`);
      return false;
    }
  }
  function agendarReenvio(p, espera = null) {
    if (p.timer) clearTimeout(p.timer);
    // Desligado: não enviar, mas manter o relógio de expiração ativo.
    const restante = p.expira - Date.now();
    const intervalo = espera || ESPERA_REENVIO[Math.min(p.tentativas, ESPERA_REENVIO.length - 1)];
    const ms = restante <= 0 ? MINUTO : Math.min(restante, A.ativo ? intervalo : restante);
    p.timer = setTimeout(() => { tentarReenvio(p).catch(() => log('! avisos: não consegui concluir o reenvio')); }, ms);
    if (p.timer && p.timer.unref) p.timer.unref();
  }
  /** Guarda o aviso do canal do dono para reenviar no MESMO destino. Nunca desvia para o grupo. */
  function emEspera(texto, motivo, alvo = destino(), tipos = ['outros']) {
    if (!alvo) { log('! avisos: destinatário privado não identificado; não vou reenviar'); return false; }
    const id = identificador(alvo + '\n' + texto);
    if (pendentes.has(id)) return 'em espera'; // reenvio idempotente: uma cópia por aviso
    if (pendentesBloqueados || pendentes.size >= LIMITE_PENDENTES) {
      log('! avisos: fila privada indisponível ou cheia; não confirmei armazenamento');
      return false;
    }
    const p = { id, texto, alvo, tipos, expira: Date.now() + VALIDADE_REENVIO, tentativas: 0, timer: null, enviando: false };
    pendentes.set(id, p);
    if (process.env.PONTE_SENHA && !salvarPendentes()) {
      pendentes.delete(id);
      return false;
    }
    log(`! avisos: ${motivo}; aviso privado em espera de reenvio (não mudei de destino).`);
    agendarReenvio(p);
    return 'em espera';
  }
  async function enviarPeloNumero(texto, limite, alvo = destino()) {
    const autorizado = () => !!alvo && A.ativo && destino() === alvo;
    if (!autorizado()) throw new Error('autorização do envio revogada');
    if (mb) return mb.enviarTexto(`${alvo.split('@')[0]}@s.whatsapp.net`, `🔔 ${texto}`, null, limite, false, autorizado);
    try { return await cli.sendMessage(alvo, `🔔 ${texto}`); }
    catch (causa) {
      const erro = new Error('Resultado do envio pelo WhatsApp desconhecido', { cause: causa });
      erro.envioIndeterminado = true;
      throw erro;
    }
  }
  // Um descarte por preferência ou identidade deve sobreviver ao reinício.
  function resolver(p, situacao) {
    const h = (A.historicoEntrega || []).find((i) => i.ref === p.id && (i.situacao === 'espera' || i.situacao === 'silencio'));
    if (!h) return registrarEntrega(situacao, p.tipos || ['outros'], true, 1, textoDoCartao(p.texto));
    h.situacao = situacao;
    try { salvarEstado(); } catch { log('! avisos: histórico operacional indisponível'); }
    return h;
  }
  /** Depois de reiniciar: o que aparecia "aguardando reenvio" e não está mais na fila volta para ela ou vira falha. */
  function conferirPerdidos() {
    if (pendentesBloqueados) return;
    let mudou = false;
    for (const h of A.historicoEntrega || []) {
      if (!h.privado || (h.situacao !== 'espera' && h.situacao !== 'silencio')) continue;
      if (h.ref ? pendentes.has(h.ref) : pendentes.size) continue;
      const alvo = destino();
      if (h.inteiro && alvo && h.ref === identificador(alvo + '\n' + h.texto) && Date.now() < h.em + VALIDADE_REENVIO) {
        pendentes.set(h.ref, { id: h.ref, texto: h.texto, alvo, tipos: h.tipos, expira: h.em + VALIDADE_REENVIO, tentativas: 0, timer: null, enviando: false });
        continue;
      }
      h.situacao = 'falhas';
      h.caixa = 'nova';
      entregas.falhas++;
      mudou = true;
    }
    if (mudou) { try { salvarEstado(); } catch { /* fica para a próxima */ } }
  }
  function descartarPendente(p, situacao) {
    pendentes.delete(p.id);
    if (process.env.PONTE_SENHA && !salvarPendentes()) {
      pendentes.set(p.id,p); agendarReenvio(p, MINUTO); return false;
    }
    resolver(p, situacao);
    return true;
  }
  async function tentarReenvio(p) {
    p.timer = null;
    if (pendentes.get(p.id) !== p || p.enviando) return;
    if (Date.now() >= p.expira) {
      descartarPendente(p, 'expirado'); return;
    }
    if (!A.ativo) return agendarReenvio(p);
    if (destino() && destino() !== p.alvo) { if (descartarPendente(p, 'descartado')) log('! avisos: destinatário mudou; aviso privado antigo descartado sem envio'); return; }
    if (silencio() && p.tipos?.some((t) => adiaveis.has(t))) return agendarReenvio(p, MINUTO);
    if (p.tipos?.length && p.tipos.every((t) => A.tipos[t] === false)) {
      descartarPendente(p, 'mudo'); return;
    }
    // canal fora do ar: espera o `onPronto` ou confere de novo em 15 min (sem gastar as 3 tentativas de envio)
    if (!(estaPronto() && destino() && cli)) return agendarReenvio(p, 15 * MINUTO);
    p.enviando = true;
    if (process.env.PONTE_SENHA && !salvarPendentes()) {
      p.enviando = false;
      agendarReenvio(p, 15 * MINUTO);
      return;
    }
    try {
      // prazo novo a cada tentativa: o reenvio não herda o prazo (já vencido) do primeiro envio
      const msg = await enviarPeloNumero(p.texto, Math.min(p.expira, Date.now() + MINUTO), p.alvo);
      pendentes.delete(p.id);
      salvarPendentes();
      recibos.vincular(resolver(p, 'reenviado'), msg?.key?.id || msg?.id?._serialized, p.alvo);
      log('avisos: aviso privado em espera entregue no reenvio.');
    } catch (e) {
      if (e.envioIndeterminado) {
        pendentes.delete(p.id);
        salvarPendentes();
        resolver(p, 'desconhecido');
        entregas.desconhecido++;
        log('! avisos: resultado do reenvio desconhecido; confira a conversa');
        return;
      }
      p.tentativas += 1;
      p.enviando = false;
      salvarPendentes();
      log(`! avisos: reenvio falhou (${e.message}).`);
      if (p.tentativas < MAX_REENVIOS) agendarReenvio(p);
      else { pendentes.delete(p.id); salvarPendentes(); resolver(p, 'falhas'); entregas.falhas++; log('! avisos: desisti de reenviar um aviso privado; não mudei de destino.'); }
    } finally { p.enviando = false; }
  }
  /** Canal voltou: tenta agora os avisos que estavam em espera, cada um uma vez. */
  function retomarPendentes() {
    for (const p of [...pendentes.values()]) {
      if (p.timer) { clearTimeout(p.timer); p.timer = null; }
      tentarReenvio(p).catch((e) => log(`! avisos: reenvio: ${e.message}`));
    }
  }

  function textoDoNumero(texto) {
    const limpo = semDicas(texto);
    return limpo === texto ? texto : `${limpo}\n_Para responder, mande *oi* e toque no menu._`;
  }

  async function entregar(texto, limite, { privado = false, alvoOriginal = destino(), grupoEsperado, recebido = () => {}, tipos = ['outros'] } = {}) {
    const alvo = destino();
    if (estado.grupoAposentado) privado = true; // grupo Meu desativado: o que não sai agora espera o número voltar
    if (!privado && grupoEsperado !== undefined && !alvoOriginal) return entregarNoGrupo(texto, grupoEsperado);
    if ((privado || grupoEsperado !== undefined) && alvo && alvoOriginal !== alvo) { log('! avisos: destinatário privado mudou; não enviei o lote antigo'); return false; }
    // aqui se responde por toque: a dica "mande *comando*" sai do texto e vira o caminho do menu
    const visto = textoDoNumero(texto);
    if (!A.ativo) return privado ? emEspera(visto,'o canal privado está desativado',alvoOriginal, tipos) : entregarNoGrupo(texto, grupoEsperado); // privado nunca muda de canal
    if (!(estaPronto() && alvo && cli)) {
      // canal configurado mas fora do ar: privado espera, o resto cai no grupo
      if (privado) return emEspera(visto, 'o número de avisos está fora do ar', alvoOriginal, tipos);
      return entregarNoGrupo(texto, grupoEsperado);
    }
    if (mesmoNumero(alvo)) throw new Error('o número de avisos é o mesmo do principal');
    if (pendentes.has(identificador(alvo + '\n' + visto))) return 'em espera'; // já tem uma cópia esperando: não manda de novo
    try {
      const msg = await enviarPeloNumero(visto, limite, alvo);
      recebido(msg?.key?.id || msg?.id?._serialized);
      return 'avisos';
    }
    catch (e) {
      if (e.envioIndeterminado) return 'desconhecido';
      log(`! avisos: envio falhou (${e.message})${privado ? '; aviso privado fica em espera' : '; usando o grupo'}`);
      if (privado && destino() !== alvo) return false;
      if (privado) return emEspera(visto, 'o envio pelo número de avisos falhou', alvo, tipos);
      return entregarNoGrupo(texto, grupoEsperado);
    }
  }

  async function enviarLote(t, l, tipos, n, ePrivado, alvo, grupoEsperado) {
    let id;
    try {
      const r = await entregar(t, l, { privado: ePrivado, alvoOriginal: alvo, grupoEsperado, recebido: (chave) => { id = chave; }, tipos });
      const situacao = r === 'em espera' ? 'espera' : r || 'falhas';
      entregas[situacao]++;
      const extra = { ...textoDoCartao(t), ...(ePrivado && situacao === 'espera' ? { ref: identificador(alvo + '\n' + textoDoNumero(t)) } : {}) };
      recibos.vincular(registrarEntrega(situacao, tipos, ePrivado, n, extra), id, alvo);
      if (r === 'desconhecido') log('! avisos: resultado do envio desconhecido; confira a conversa');
      return r === 'desconhecido' ? false : r;
    } catch (e) { entregas.falhas++; registrarEntrega('falhas', tipos, ePrivado, n, textoDoCartao(t)); throw e; }
  }

  const filaSilencio = require('./avisos-adiados').criarAvisosAdiados({
    estado: A, salvarEstado, log, silencio,
    ordem: (p) => ordemDeEntrega([p.tipo]),
    // T-0232/R4: o que se acumulou no silêncio sai como UM digest por destino (0 perda: cada item
    // continua registrado); com um item só, segue o envio normal.
    entregarLote: (ps) => {
      const tipos = [...new Set(ps.map((p) => p.tipo))];
      const texto = '📋 O que se acumulou no horário de silêncio:\n' + ps.map((p) => '• ' + p.texto).join('\n');
      return enviarLote(texto, Math.min(...ps.map((p) => p.ate), Date.now() + MINUTO), tipos, ps.reduce((s, p) => s + (p.quantidade || 1), 0), false, ps[0].origem.numero, ps[0].origem.grupo);
    },
    origem: () => ({ numero: destino() || destinoPersistido(), grupo: destinoGrupo() }),
    decidir: (p) => {
      if (A.tipos[p.tipo] === false) return 'mudo';
      const numeroAtual = destino() || destinoPersistido();
      const grupoAtual = destinoGrupo();
      if ((p.origem.numero && numeroAtual && numeroAtual !== p.origem.numero) || (grupoAtual && p.origem.grupo && grupoAtual !== p.origem.grupo)) return 'descartado';
      if (p.origem.numero && A.ativo && estaPronto() && cli && destino() === p.origem.numero) return 'liberar';
      return grupoAtual && grupoAtual === p.origem.grupo ? 'liberar' : 'esperar';
    },
    entregar: (p) => enviarLote(p.texto, Math.min(p.ate, Date.now() + MINUTO), [p.tipo], p.quantidade, false, p.origem.numero, p.origem.grupo),
    registrar: (situacao, p) => registrarEntrega(situacao, [p.tipo], false, p.quantidade),
  });

  // T-0232/R4: janelas de assunto abertas — as novidades seguintes acumulam até a janela fechar.
  const assuntos = new Map();
  function fecharAssunto(chave) {
    const a = assuntos.get(chave);
    if (!a) return;
    assuntos.delete(chave);
    if (a.timer) clearTimeout(a.timer);
    if (!a.textos.length) return; // janela sem novidade: nada a juntar
    const n = a.textos.length;
    a.entregarTexto(a.textos.join('\n'), n).then((r) => { for (const ok of a.oks) ok(r); }, (e) => { for (const f of a.falhas) f(e); });
  }
  /** Fecha tudo o que está acumulado (uso em testes e ao encerrar). */
  const fecharAssuntos = () => { for (const chave of [...assuntos.keys()]) fecharAssunto(chave); };
  /** Entrega imediata dos lotes do minuto em andamento (uso em testes e ao encerrar). */
  const fecharLotes = () => { for (const l of [...lotes.values()]) l.entregar(); };

  async function enviar(texto, tipo, { imediato = false, privado = null, urgente = false } = {}) {
    const ePrivado = privado == null ? ehPrivado(tipo) : !!privado;
    const alvo = destino() || (ePrivado ? destinoPersistido() : null);
    const grupoOriginal = destinoGrupo() || undefined;
    const origemSilencio = { numero: alvo || destinoPersistido(), grupo: grupoOriginal };
    const adiavel = !urgente && adiaveis.has(tipo);
    const entregarAgora = (t, l, n) => {
      if (tipo && A.tipos[tipo] === false) {
        entregas.mudo++;
        registrarEntrega('mudo', [tipo], ePrivado, n, textoDoCartao(t));
        return 'mudo';
      }
      // T-0232/R4: teto diário por assunto ("máx. N por dia"); o excedente fica de fora, registrado.
      const teto = Number((A.limiteDiarioPorTipo || {})[tipo]) || 0;
      if (teto > 0) {
        const hoje = new Date().toISOString().slice(0, 10);
        if (!A.contagemDiaria || A.contagemDiaria.dia !== hoje) A.contagemDiaria = { dia: hoje, tipos: {} };
        const usados = (A.contagemDiaria.tipos[tipo] || 0) + n;
        if (usados > teto) {
          entregas.mudo++;
          registrarEntrega('mudo', [tipo], ePrivado, n, { ...textoDoCartao(t), motivo: 'teto diário do assunto' });
          return 'mudo';
        }
        A.contagemDiaria.tipos[tipo] = usados;
        salvarEstado();
      }
      if (adiavel && (silencio() || silencioDoTipo(tipo))) {
        const r = ePrivado ? emEspera(textoDoNumero(t), 'horário de silêncio', alvo, [tipo]) : filaSilencio.adiar(t, tipo, n, origemSilencio);
        registrarEntrega(r ? 'silencio' : 'falhas', [tipo], ePrivado, n, { ...textoDoCartao(t), ...(ePrivado ? { ref: identificador(alvo + '\n' + textoDoNumero(t)) } : {}) });
        return r ? 'em espera' : false;
      }
      return enviarLote(t, l, [tipo], n, ePrivado, alvo, ePrivado ? undefined : grupoOriginal);
    };
    if (imediato || (adiavel && (silencio() || silencioDoTipo(tipo))) || (tipo && A.tipos[tipo] === false)) {
      const chave = identificador(JSON.stringify([alvo,grupoOriginal,ePrivado,tipo,adiavel,urgente,texto]));
      if (imediatos.has(chave)) return imediatos.get(chave);
      const promessa = Promise.resolve().then(()=>entregarAgora(texto,undefined,1));
      imediatos.set(chave,promessa);
      try { return await promessa; }
      finally { if(imediatos.get(chave)===promessa) imediatos.delete(chave); }
    }

    // T-0232/R4: agrupamento por assunto (chave: destino + tipo; janela de 15 min) além do lote do
    // minuto: a janela abre quando a primeira novidade é ENTREGUE; as seguintes da janela se
    // acumulam e saem juntas numa mensagem só. Enquanto a primeira ainda não saiu (mesmo lote do
    // minuto), o comportamento é exatamente o de antes. Urgente/imediato nunca entra aqui.
    const chaveAssunto = JSON.stringify([alvo, grupoOriginal, ePrivado, tipo, adiavel]);
    const emCurso = assuntos.get(chaveAssunto);
    if (emCurso && emCurso.entregue) {
      if (!emCurso.textos.includes(texto)) emCurso.textos.push(texto);
      return new Promise((ok, falha) => { emCurso.oks.push(ok); emCurso.falhas.push(falha); });
    }

    const agora = Date.now(), fim = (Math.floor(agora / MINUTO) + 1) * MINUTO;
    const chave = JSON.stringify([alvo, grupoOriginal, ePrivado, tipo, adiavel]);
    let lote=lotes.get(chave);
    if(lote && lote.fim!==fim){lote.entregar();lote=null;}
    if(!lote){
      const atual={fim,textos:[],enviado:false};
      atual.resultado=new Promise((ok,falha)=>{
        const timer=setTimeout(()=>atual.entregar(),fim-agora);
        atual.entregar=()=>{
          if(atual.enviado)return;
          atual.enviado=true;clearTimeout(timer);
          if(lotes.get(chave)===atual)lotes.delete(chave);
          Promise.resolve().then(() => entregarAgora(atual.textos.join('\n'), Date.now() + MINUTO, atual.textos.length)).then(ok, falha);
        };
      });
      lotes.set(chave,atual);lote=atual;
    }
    if(!lote.textos.includes(texto))lote.textos.push(texto);
    // T-0232/R4: quando a primeira novidade é de fato entregue, abre a janela do assunto para
    // agrupar as seguintes (as promessas delas só se resolvem quando o grupo sai).
    lote.resultado.then(() => {
      if (!assuntos.has(chaveAssunto)) {
        const janela = { entregue: true, textos: [], oks: [], falhas: [], timer: null, entregarTexto: (t2, n) => entregarAgora(t2, undefined, n) };
        janela.timer = setTimeout(() => fecharAssunto(chaveAssunto), JANELA_ASSUNTO);
        janela.timer.unref?.();
        assuntos.set(chaveAssunto, janela);
      }
    }, () => {});
    return lote.resultado;
  }

  const lista = () => `🔔 Avisos:\n${Object.entries(TIPOS).map(([k, v]) => `• ${A.tipos[k] === false ? '🔕 desligado' : '🔔 ligado'} — ${k}: ${v}`).join('\n')}\nPara mudar: *desligar aviso agua*, *ligar aviso agua*, *avisos todos desligar* ou *avisos todos ligar*. Seus lembretes ("lembra ...") sempre saem.`;
  /** Manda uma enquete (botões de toque) pelo número de avisos. Devolve false se não deu (quem chamou manda texto). */
  async function enquete(titulo, opcoes, tipo, { multipla = false } = {}) {
    if (tipo && A.tipos[tipo] === false) return true;
    const alvo = destino();
    if (!(A.ativo && estaPronto() && alvo && cli)) return false;
    try {
      if (mb) { await mb.enviarEnquete(jidDono(), `🔔 ${titulo}`, opcoes, { multipla }); return true; }
      const { Poll } = require('whatsapp-web.js');
      await cli.sendMessage(alvo, new Poll(`🔔 ${titulo}`, opcoes, { allowMultipleAnswers: false }));
      return true;
    } catch (e) { log(`! avisos: enquete falhou (${e.message})`); return false; }
  }
  /** Pergunta de um tipo desligável, com código para reconhecer o toque: só fora do silêncio (geral e do tipo) e com o canal no ar. */
  const podePerguntar = (tipo) => A.tipos[tipo] !== false && !silencio() && !silencioDoTipo(tipo) && !!(A.ativo && estaPronto() && destino() && cli);
  const pergunta = async (titulo, opcoes, tipo) => (podePerguntar(tipo) ? telaMenu(`🔔 ${titulo}`, opcoes) : null);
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
    // T-0232/R4: preferências por assunto — janela de silêncio própria e teto diário.
    if ((m = t.match(/^aviso silencio (\w+) (desligar|\d{1,2}\s*-\s*\d{1,2})$/))) {
      const k = ALIAS[m[1]];
      if (!k) return `🔔 Não conheço o aviso "${m[1]}". Tipos: ${Object.keys(TIPOS).join(', ')}.`;
      if (/^desligar$/i.test(m[2])) delete A.silencioPorTipo[k]; else A.silencioPorTipo[k] = m[2].replace(/\s+/g, '');
      salvarEstado();
      return A.silencioPorTipo[k] ? `🔕 ${k}: em silêncio das ${A.silencioPorTipo[k].replace('-', ' às ')} — o que chegar nesse horário fica para depois.` : `🔔 ${k}: sem janela de silêncio própria (vale o horário geral).`;
    }
    if ((m = t.match(/^aviso limite (\w+) (desligar|\d+)$/))) {
      const k = ALIAS[m[1]];
      if (!k) return `🔔 Não conheço o aviso "${m[1]}". Tipos: ${Object.keys(TIPOS).join(', ')}.`;
      if (/^desligar$/i.test(m[2])) delete A.limiteDiarioPorTipo[k]; else A.limiteDiarioPorTipo[k] = Math.max(1, Number(m[2]));
      salvarEstado();
      return A.limiteDiarioPorTipo[k] ? `📏 ${k}: no máximo ${A.limiteDiarioPorTipo[k]} por dia; o que passar disso fica de fora.` : `📏 ${k}: sem teto diário.`;
    }
    if (/^avisos? (ligar|liga|ativar|ativa)$/.test(t)) {
      A.ativo = true; salvarEstado(); iniciar();
      if (estaPronto()) retomarPendentes();
      return estaPronto() ? '🔔 Avisos ligados.' : '🔔 Ligando o número de avisos. Abri uma página com o QR code no PC: escaneie com o WhatsApp Business do SEGUNDO número (Aparelhos conectados → Conectar aparelho). Enquanto não conectar, ' + (estado.grupoAposentado ? 'os avisos ficam em espera.' : 'os avisos comuns saem no grupo; os financeiros/privados ficam em espera.');
    }
    if (/^avisos? (desligar|desliga|desativar|desativa)$/.test(t)) {
      A.ativo = false; salvarEstado();
      if (mb) { mb.destruir(); mb = null; cli = null; pronto = false; }
      return `🔕 Avisos pelo segundo número desligados. ${estado.grupoAposentado ? 'Eles ficam em espera por até 24 h.' : 'Voltam a sair aqui no grupo.'}${pendentes.size ? ` (${pendentes.size} aviso(s) privado(s) em espera: diga *avisos ligar* para entregá-los no número de avisos.)` : ''} A sessão continua guardada.`;
    }
    if (/^avisos?( status)?$/.test(t)) {
      const conectada = estaPronto();
      const em = Date.now();
      const vencidos = [...pendentes.values()].filter(p=>!p.enviando && p.expira<=em);
      // Mesmo desligado, um aviso vencido não deve continuar aparecendo como aguardando entrega.
      if(vencidos.length && !pendentesBloqueados) {
        for(const p of vencidos) pendentes.delete(p.id);
        if(!process.env.PONTE_SENHA || salvarPendentes()) {
          for(const p of vencidos) {clearTimeout(p.timer);registrarEntrega('expirado',p.tipos||['outros'],true);}
        } else for(const p of vencidos) pendentes.set(p.id,p);
      }
      const espera = pendentesBloqueados ? ' Fila privada cifrada indisponível; dados preservados, sem sobrescrever. Confira o armazenamento.' : pendentes.size ? ` ${pendentes.size} aviso(s) privado(s) em espera de reenvio; não mudei de destino.` : '';
      return `🔔 Avisos pelo segundo número: ${A.ativo ? 'ligado' : 'desligado'}; sessão ${conectada ? `conectada (${numero})` : 'não conectada'}. ${A.ativo && !conectada ? (estado.grupoAposentado ? 'Os avisos ficam em espera até conectar.' : 'Os avisos comuns saem no grupo até conectar; os privados ficam em espera.') : ''}${espera}`;
    }
    if (/^avisos? teste$/.test(t)) {
      const via = await enviar('Teste de aviso da ponte. Se o celular tocou, está tudo certo.', null, { imediato: true, privado: false });
      if (via === 'avisos') return '🔔 Teste enviado pelo número de avisos. Chegou no seu celular?';
      if (via === 'grupo') return '🔔 O número de avisos não está pronto; o teste saiu aqui no grupo (a entrega foi confirmada).';
      if (via === 'em espera') return '⏳ O número de avisos está fora do ar; o teste ficou em espera de reenvio.';
      return '⚠️ Não consegui enviar o teste: nem o número de avisos nem o grupo confirmaram a entrega.';
    }
    return null;
  }

  restaurarPendentes();
  conferirPerdidos();
  for (const p of pendentes.values()) agendarReenvio(p);
  if (A.ativo) iniciar();
  /** Canal único: fala com o dono agora. false = não saiu (quem chamou decide a reserva); nunca cai no grupo por aqui. */
  async function direto(texto) {
    const alvo = destino();
    if (!(A.ativo && estaPronto() && alvo && cli)) return false;
    try { await enviarPeloNumero(texto, Date.now() + MINUTO, alvo); return true; }
    catch (e) { log(`! avisos: envio direto falhou (${e.message})`); return !!e.envioIndeterminado; } // pode ter saído: não repete
  }
  async function arquivoDireto(caminho, nome, legenda) {
    const alvo = destino(), atual = mb;
    if (!(A.ativo && atual && estaPronto() && alvo)) return false;
    try {
      await conferirArquivo({ caminho, nome });
      await atual.enviarDocumento(jidDono(), { caminho, nome }, legenda, null, () => A.ativo && destino() === alvo && mb === atual);
      return true;
    } catch (e) { log(`! avisos: arquivo não saiu (${e.message})`); return false; }
  }

  return { podePerguntar, pergunta, historicoDe: (ids) => (mb && mb.historicoDe ? mb.historicoDe(ids) : Promise.resolve({ ok: false, motivo: 'número de avisos desconectado', mensagens: [] })), direto, arquivoDireto, numeroAvisos: () => numero, resumoEntrega: () => ({...entregas,lotes:lotes.size,pendentes:pendentes.size,adiadosSilencio:filaSilencio.total(),conectado:estaPronto(),historico: caixaAvisos.listar() }), moverNotificacao: caixaAvisos.mover, origemPesquisa, entregarPesquisaDireta, telaMenu, tipos: () => Object.entries(TIPOS).map(([chave, nome]) => ({ chave, nome: nome.replace(/ \(.*$/, ''), ligado: A.tipos[chave] !== false })), enviar, enquete, comando, trocarFoto, iniciar, aguardarMensagens, retomarMensagens, pronto: estaPronto, ligado: (tipo) => A.tipos[tipo] !== false, pendentes: () => pendentes.size, grupos: () => (mb && mb.gruposParticipando ? mb.gruposParticipando() : []), fecharAssuntos, fecharLotes, ordemDeEntrega };
}
module.exports = { criarAvisos, TIPOS };
