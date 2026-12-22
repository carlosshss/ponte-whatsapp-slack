'use strict';
const u = require('./util');
const { TIPOS_IGNORADOS, dadosDe, hora, agora, erroParaDono } = require('./agente-comum');

function criarConversa(ctx) {
  const { timers, log, rodando, repetir, estado, wa, cfg, FORTE, claude, d, contextoResposta, INSTRUCOES_CONVERSA } = ctx;
  const pedirDecisao = (...a) => ctx.pedirDecisao(...a);
  const ativo = (...a) => ctx.ativo(...a);
  const noGrupo = (...a) => ctx.noGrupo(...a);
  const executar = (...a) => ctx.executar(...a);
  const arquivosDoCofre = (...a) => ctx.arquivosDoCofre(...a);
  const prepararEnvio = (...a) => ctx.prepararEnvio(...a);
  const limparTemporarios = (...a) => ctx.limparTemporarios(...a);
  const resumoEnvio = (...a) => ctx.resumoEnvio(...a);
  const mandarArquivos = (...a) => ctx.mandarArquivos(...a);
  const contarNosAvisos = (...a) => ctx.contarNosAvisos(...a);
  const contatoLojas = (...a) => ctx.contatoLojas(...a);
  const concluir = (...a) => ctx.concluir(...a);
  const historicoDoContato = (...a) => ctx.historicoDoContato(...a);
  const gafeDaResposta = (...a) => ctx.gafeDaResposta(...a);
  const guardarLicao = (...a) => ctx.guardarLicao(...a);
  const licoesPara = (...a) => ctx.licoesPara(...a);
  const lerDocumentos = (...a) => ctx.lerDocumentos(...a);
  const comDocumento = (...a) => ctx.comDocumento(...a);
  const perfilPara = (...a) => ctx.perfilPara(...a);
  const dadosLoja = (...a) => ctx.dadosLoja(...a);
  const textoDados = (...a) => ctx.textoDados(...a);
  const dadosPerfil = (...a) => ctx.dadosPerfil(...a);

  // ------------------------------------------------------------- conversa
  function agendar(c, ms, pedido = false) {
    clearTimeout(timers.get(c.apelido));
    // Atendimento futuro é uma tarefa independente do pedido que o agendou.
    contextoResposta.exit(() => timers.set(c.apelido, setTimeout(() => agir(c, { pedido }).catch((e) => log(`! agente ${c.apelido}: ${e.message}`)), ms)));
  }

  /** A loja indicou outra pessoa/número (vendedor): a conversa continua com ele, sem o dono precisar fazer nada. Só para conversas de loja. */
  async function passarParaOutroNumero(c, m, saida) {
    const [numRaw, quem, combinado] = String(saida.texto || '').split('|').map((s) => s.trim());
    const numero = require('./contato-lojas').numeroValido(numRaw);
    const loja = !!(m.semDadosPessoais && m.contatoLojas);
    if (!loja || !numero || numero === c.numero) {
      return pedirDecisao(c, `${c.apelido} indicou outro contato${quem ? ` (${quem})` : ''}${numRaw ? `: ${numRaw}` : ''}${combinado ? `. ${combinado}` : ''}. Quer que eu fale com ele? (responda *sim* ou o número)`);
    }
    const apelido = u.normalizarApelido(`${c.apelido}-${String(quem || 'contato').split(/[\s(,]/)[0]}`) || `${c.apelido}-2`;
    try {
      await executar({ acao: 'conversar', apelido, numero, da_conversa: c.apelido, origem: m.origem ? undefined : undefined,
        instrucao: `A loja (${c.apelido}) indicou ${quem || 'este contato'} para seguir o atendimento${combinado ? ` (${combinado})` : ''}. Continue o objetivo original com ele.` }, [], {});
    } catch (e) {
      log(`! agente: ${c.apelido}: não consegui seguir com ${quem || numero}: ${e.message}`);
      return pedirDecisao(c, `${c.apelido} indicou ${quem || 'outro contato'} (${numRaw}), mas não consegui falar com esse número: ${String(e.message).replace(/\*/g, '').slice(0, 160)}. O que faço?`);
    }
    contarNosAvisos(`↪️ A loja *${c.apelido}* indicou ${quem || 'outro contato'} (${numRaw}). Continuei a conversa com ele.`);
    await concluir(c, `A loja indicou ${quem || 'outro contato'}${combinado ? ` (${combinado})` : ''}; a conversa seguiu com ${apelido}.`);
  }
  async function agir(c, { pedido = false } = {}) {
    if (rodando.has(c.apelido)) { repetir.set(c.apelido, pedido || repetir.get(c.apelido) || false); return; }
    const m = estado.missoes[c.apelido];
    if (!m || (!pedido && !ativo(c.apelido))) return;
    rodando.add(c.apelido);
    try {
      let msgs = [];
      try { msgs = await (await wa.getChatById(c.chatId)).fetchMessages({ limit: 40 }); } catch { /* conversa nova */ }
      msgs = msgs.filter((x) => !TIPOS_IGNORADOS.has(x.type));
      const ultima = msgs[msgs.length - 1];
      if (!pedido && (!ultima || ultima.fromMe)) return; // nada novo do contato

      const umaHora = Date.now() - 3600000;
      m.enviadas = (m.enviadas || []).filter((x) => x > umaHora);
      if (m.enviadas.length >= (cfg.agenteMaxPorHora || 12)) {
        m.pausada = true;
        d.salvarEstado();
        return pedirDecisao(c, `Já mandei ${m.enviadas.length} mensagens na última hora (proteção contra robô respondendo robô). Me diga como continuar.`);
      }

      // aprender: a última resposta funcionou?
      const simples = msgs.slice(-12).map((x) => ({ fromMe: x.fromMe, texto: u.mensagemWaEmTexto(dadosDe(x)) }));
      const falha = pedido ? null : u.detectarFalha(simples);
      let aviso = '';
      if (falha) {
        m.falhas = (m.falhas || 0) + 1;
        m.ultimaFalha = { pergunta: falha.pergunta };
        guardarLicao(c.apelido, falha);
        if (m.falhas >= (cfg.agenteMaxNaoEntendi || 3)) {
          m.pausada = true;
          d.salvarEstado();
          return pedirDecisao(c, `${c.apelido} não entendeu ${m.falhas} respostas seguidas (${falha.motivo}). Parei para não ficar em loop. Como sigo?`);
        }
        aviso = `\nATENÇÃO: sua última resposta ("${falha.enviado.slice(0, 80)}") NÃO funcionou: ${falha.motivo}. Responda de outro jeito.\n`;
      } else if (!pedido && m.ultimaFalha && m.falhas) {
        const enviada = [...simples].reverse().find((x) => x.fromMe);
        if (enviada) guardarLicao(c.apelido, { pergunta: m.ultimaFalha.pergunta, funcionou: enviada.texto });
        m.falhas = 0;
        delete m.ultimaFalha;
      }

      await lerDocumentos(msgs);
      const conversa = msgs.slice(-30)
        .map((x) => `[${hora(x.timestamp)}] ${x.fromMe ? 'Você (dono)' : c.apelido}: ${u.mensagemWaEmTexto(comDocumento(x))}`)
        .join('\n');
      const lic = licoesPara(c.apelido);
      const p = perfilPara(c.apelido);
      const dono = p
        ? `Perfil desta conversa: você escreve como ${p.falarComo}, em primeira pessoa.${p.detalhes ? ` ${p.detalhes}` : ''} Nunca mencione quem manda os pedidos.\n` +
          (m.semDadosPessoais && Object.keys(dadosLoja(p.nome)).length ? `Dados de ${p.falarComo} que você PODE informar a esta loja quando ela pedir e for necessário para o pedido, SEM perguntar ao dono (foi o dono que mandou entrar em contato): ${textoDados(dadosLoja(p.nome))}. NUNCA informe senhas, número de cartão, códigos de verificação ou de segurança, nem tokens.\n` : '') +
          (!m.semDadosPessoais && Object.keys(dadosPerfil(p.nome)).length ? `Dados de ${p.falarComo} (informe quando o contato pedir e for necessário para o pedido; não pergunte ao dono o que já está aqui): ${textoDados(dadosPerfil(p.nome))}\n` : '')
        : '';
      let tipoContato = '';
      let ehEmpresa = c.tipo ? c.tipo === 'empresa' : null;
      try {
        const ct = await wa.getContactById(c.chatId);
        tipoContato = ct.isBusiness || ct.isEnterprise ? ' — conta comercial do WhatsApp' : ' — conta pessoal do WhatsApp';
        if (ehEmpresa === null) ehEmpresa = !!(ct.isBusiness || ct.isEnterprise);
      } catch { /* ignora */ }
      if (ehEmpresa === null) ehEmpresa = /^0?800|^\d{2}(?:3|4)\d{3}/.test(String(c.numero).replace(/^55/, '')) ; // 0800 e fixo: empresa
      const entrada = `Agora: ${agora()}\n${dono}Contato: ${c.apelido} (${c.numero})${tipoContato}\n\n` +
        `Pedidos do dono para esta conversa (mais antigo primeiro):\n${m.instrucoes.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\n` +
        historicoDoContato(c) +
        (lic.length ? `Lições de erros anteriores (siga-as):\n${lic.map((x) => '- ' + x).join('\n')}\n\n` : '') +
        (arquivosDoCofre().length ? `Documentos do cofre que podem ser enviados (id — título${(m.autorizados || []).length ? `; já liberados pelo dono nesta conversa: ${m.autorizados.join(', ')}` : ''}):\n${arquivosDoCofre().map((i) => `- ${i.id} — ${i.titulo}`).join('\n')}\n\n` : '') +
        `Conversa no WhatsApp até agora (mais antiga primeiro):\n${conversa || '(nenhuma mensagem ainda: você vai iniciar a conversa)'}\n` + aviso + '\n' +
        (pedido ? 'O dono acabou de fazer o último pedido da lista.' : `${c.apelido} acabou de responder.`) + ' Decida a próxima ação.';

      // erros repetidos: vai direto para o modelo forte
      let modelo = (m.falhas || 0) >= 2 ? FORTE() : cfg.agenteModelo;
      log(`agente: pedindo ao ${modelo} (${c.apelido})...`);
      let pedidosDeAnexo = [];
      const lerSaida = (bruta) => {
        const s = u.separarAnexos(bruta);
        pedidosDeAnexo = s.anexos;
        return u.interpretarSaidaAgente(s.resto);
      };
      let saida = lerSaida(await claude(entrada, INSTRUCOES_CONVERSA, modelo));
      if (saida.tipo === 'dificil' && modelo !== FORTE()) {
        log(`agente: ${c.apelido}: difícil para o Sonnet (${saida.texto}); chamando o modelo forte`);
        await noGrupo(`🧠 *${c.apelido}*: caso difícil. Pensando com o Opus...`);
        modelo = FORTE();
        saida = lerSaida(await claude(entrada, INSTRUCOES_CONVERSA, modelo));
      }
      if (saida.tipo === 'dificil') saida = { tipo: 'pergunta', texto: `Não consegui decidir o próximo passo: ${saida.texto}` };
      if (saida.tipo === 'identidade') saida = { tipo: 'pergunta', texto: saida.texto };

      // proteção: nunca aceitar uma proposta do contato sem você ter acabado de decidir
      const doContato = [...msgs].reverse().find((x) => !x.fromMe);
      if (saida.tipo === 'resposta' && !pedido && doContato && u.pareceAceite(u.mensagemWaEmTexto(dadosDe(doContato)), saida.texto)) {
        saida = { tipo: 'pergunta', texto: `${c.apelido} pediu uma confirmação: "${u.mensagemWaEmTexto(dadosDe(doContato)).slice(0, 300)}". Eu ia responder "${saida.texto}". Posso? (responda sim, não, ou o que devo dizer)` };
      }

      // arquivos do cofre: o dono é o único autorizador. Item novo vira um pedido de autorização com o resumo
      // do que sairia; item já liberado nesta conversa pode ir, com o resumo do envio saindo antes.
      if (pedidosDeAnexo.length && saida.tipo !== 'pergunta') {
        const liberados = pedidosDeAnexo.filter((id) => (m.autorizados || []).includes(id));
        const pendentes = pedidosDeAnexo.filter((id) => !liberados.includes(id));
        if (pendentes.length) {
          const preparo = await prepararEnvio({ itens: pendentes }, []);
          if (preparo.problemas.length) {
            await noGrupo(`⚠️ *${c.apelido}* pediu um documento, mas não consegui preparar:\n${preparo.problemas.map((x) => '• ' + x).join('\n')}\n_${preparo.precisaReenviar ? 'Nada foi enviado. Mande o arquivo no grupo e escreva *salva ...* para eu guardar no cofre; depois peça de novo.' : 'Nada foi enviado.'}_`);
            limparTemporarios(preparo);
            return;
          }
          await pedirDecisao(c, resumoEnvio(c, preparo, ''), { envio: { arquivos: preparo.arquivos, itens: pendentes, legenda: '', instrucao: `O dono autorizou mandar para ${c.apelido} o documento que ele pediu.`, dir: preparo.dir } });
          return;
        }
        const preparo = await prepararEnvio({ itens: liberados }, []);
        if (preparo.problemas.length) {
          await noGrupo(`⚠️ Não consegui preparar o documento que *${c.apelido}* pediu:\n${preparo.problemas.map((x) => '• ' + x).join('\n')}\n_${preparo.precisaReenviar ? 'Nada foi enviado. Mande o arquivo no grupo e escreva *salva ...* para eu guardar no cofre; depois peça de novo.' : 'Nada foi enviado.'}_`);
          limparTemporarios(preparo);
          saida = { tipo: 'pergunta', texto: `Não consegui mandar o arquivo que ${c.apelido} pediu (veja os avisos acima). O que faço?` };
        } else {
          const { enviados } = await mandarArquivos(c, preparo.arquivos);
          if (!enviados.length) saida = { tipo: 'pergunta', texto: `Não consegui mandar o arquivo que ${c.apelido} pediu (veja os avisos acima). O que faço?` };
        }
      }

      // com pessoa: nunca responde sem mostrar ao dono (o 1º envio pedido no grupo vai direto; pelo menu, ele vê até o 1º)
      if (saida.tipo === 'resposta' && saida.texto && (m.confirmarPrimeira || ((!pedido || m.peloMenu) && !ehEmpresa && cfg.aprovarRespostaPessoa !== false))) {
        await pedirDecisao(c, `Para *${c.apelido}* eu responderia:\n"${saida.texto}"\nPosso enviar? (responda *sim*, *não* ou o que devo dizer)`, { rascunho: saida.texto });
        return;
      }

      if (saida.tipo === 'resposta' && saida.texto) {
        const gafe = gafeDaResposta(saida.texto, m);
        if (gafe) { m.pausada = true; d.salvarEstado(); return pedirDecisao(c, `Eu ia responder *${c.apelido}*: "${String(saida.texto).slice(0, 220)}"\nMas ${gafe}. Nada foi enviado. O que devo dizer?`); }
        if (m.semDadosPessoais && require('./contato-lojas').problemaDeTexto(saida.texto, contatoLojas().sensiveis())) { // loja: nunca CPF, códigos, senhas nem dados do dono
          m.pausada = true; d.salvarEstado();
          return pedirDecisao(c, `Eu ia responder *${c.apelido}* com um dado pessoal, código ou senha; para loja eu não mando isso. Nada foi enviado. O que devo dizer?`);
        }
        const ok = await d.enviar(c, saida.texto);
        if (ok) {
          m.enviadas.push(Date.now());
          delete m.confirmarPrimeira; if (m.peloMenu && pedido) contarNosAvisos(`📤 Mandei para *${c.apelido}*${cfg.espelharContatos === true ? `: ${saida.texto}` : '. A conversa segue no chat dele.'}`);
          if (cfg.espelharContatos === true) await noGrupo(`→ *${c.apelido}*${p ? ` (como ${p.falarComo})` : ''}${modelo === FORTE() ? ' (Opus)' : ''}: ${saida.texto}`);
          else if (pedido && !m.peloMenu) await noGrupo(`📤 Enviado para *${c.apelido}*. A conversa segue no chat dele.`); // sem espelhar o texto (pedido do dono, 15/12)
        } else {
          if (m.peloMenu) contarNosAvisos(`⚠️ Não consegui enviar a mensagem para *${c.apelido}*.`);
          await noGrupo(`⚠️ Não consegui enviar para *${c.apelido}* (veja o Slack).`);
        }
        if (saida.concluido) await concluir(c, saida.concluido);
      } else if (saida.tipo === 'pergunta') {
        await pedirDecisao(c, saida.texto);
      } else if (saida.tipo === 'outro_numero') {
        await passarParaOutroNumero(c, m, saida);
      } else if (saida.tipo === 'concluido') {
        await concluir(c, saida.texto);
      } else if (pedido) {
        if (!/A ponte JÁ mandou ao contato/.test(m.instrucoes[m.instrucoes.length - 1] || '')) await noGrupo(`📭 Não mandei nada para *${c.apelido}* agora${saida.texto ? `: ${saida.texto}` : ''}. Se quiser que eu mande algo, diga o quê (ou *parar*). Continuo de olho nas respostas.`); // nada a enviar num pedido do dono: diz o motivo e pergunta, sem silêncio
      } else {
        log(`agente: ${c.apelido}: nada a responder (${saida.texto})`);
      }
      d.salvarEstado();
    } catch (e) {
      log(`! agente ${c.apelido}: ${e.message}`);
      if (e.limiteUso) { m && (m.esperaLimite = true); d.salvarEstado(); }
      else {
        const texto = erroParaDono(e, { oQue: `continuar a conversa com *${c.apelido}*`, gravou: 'A conversa e a sua decisão continuam guardadas.', onde: 'Confira as conversas em *status*.', tentar: 'Tente de novo pelo menu do número de avisos ou pelo grupo.' });
        if (m.peloMenu) contarNosAvisos(texto);
        await noGrupo(texto);
      }
    } finally {
      rodando.delete(c.apelido);
      if (repetir.has(c.apelido)) {
        const p = repetir.get(c.apelido);
        repetir.delete(c.apelido);
        agendar(c, 2000, p);
      }
    }
  }

  return { agir, agendar };
}

module.exports = { criarConversa };
