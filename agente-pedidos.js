'use strict';
const u = require('./util');
const canais = require('./canais');
const { TIPOS_IGNORADOS, idDe, ehDoAgente, ehAudio, erroParaDono, hora, dadosDe, agora, motivoSimples, P } = require('./agente-comum');

function criarPedidos(ctx) {
  const { estado, minhas, wa, log, contextoPreferencias, claude, cfg, FORTE, d, pedidoDoGrupo, pedidosDiretos, acoesComConfirmacao, INSTRUCOES_PEDIDO } = ctx;
  const noGrupo = (...a) => ctx.noGrupo(...a);
  const respostaRapida = (...a) => ctx.respostaRapida(...a);
  const reiniciarPeloDono = (...a) => ctx.reiniciarPeloDono(...a);
  const enviarRascunho = (...a) => ctx.enviarRascunho(...a);
  const pesquisas = (...a) => ctx.pesquisas(...a);
  const confirmacaoDireta = (...a) => ctx.confirmacaoDireta(...a);
  const respostaAoPrecoNosApps = (...a) => ctx.respostaAoPrecoNosApps(...a);
  const atenderPrecoNosApps = (...a) => ctx.atenderPrecoNosApps(...a);
  const retomarAnexoDireto = (...a) => ctx.retomarAnexoDireto(...a);
  const receberConsultaBancaria = (...a) => ctx.receberConsultaBancaria(...a);
  const pedirConfirmacaoAcao = (...a) => ctx.pedirConfirmacaoAcao(...a);
  const comandoMeta = (...a) => ctx.comandoMeta(...a);
  const descreverCofre = (...a) => ctx.descreverCofre(...a);
  const textoStatus = (...a) => ctx.textoStatus(...a);
  const docs = (...a) => ctx.docs(...a);
  const transcreverNoGrupo = (...a) => ctx.transcreverNoGrupo(...a);
  const descreverContatos = (...a) => ctx.descreverContatos(...a);
  const descreverPerfis = (...a) => ctx.descreverPerfis(...a);
  const perfisCitados = (...a) => ctx.perfisCitados(...a);
  const executar = (...a) => ctx.executar(...a);

  async function lerGrupo(chat) {
    return (await chat.fetchMessages({ limit: 30 })).filter((m) => !TIPOS_IGNORADOS.has(m.type));
  }
  function ehNovaDoDono(m, visto) {
    if (/^poll/.test(m.type || '') || (estado.consultasGrupo || []).includes(idDe(m))) return false; // enquete da ponte e voto não são pedidos
    return m.fromMe && !ehDoAgente(m) && !minhas.has(idDe(m)) && m.timestamp > visto;
  }

  let vistoAntes = 0;
  function processarGrupo(op) { return pedidoDoGrupo.run(true, () => processarPedidosDoGrupo(op)); }
  async function processarPedidosDoGrupo({ atrasado = false } = {}) {
    if (!ctx.grupoId || estado.grupoAposentado) return;
    const chat = await wa.getChatById(ctx.grupoId);
    const visto = estado.grupoVistoAte || 0;
    vistoAntes = visto;
    let msgs = await lerGrupo(chat);
    let novas = msgs.filter((m) => ehNovaDoDono(m, visto));
    if (!novas.length) return;
    // Respostas ao aviso de "pedidos de quando eu estava fora": refazer (processa de novo) ou ignorar.
    if (estado.offline) {
      const cmd = novas.find((m) => /^(refazer|ignorar)$/.test(u.normalizarOpcao(m.body || '').trim()));
      if (cmd) {
        const refaz = /^refazer/.test(u.normalizarOpcao(cmd.body));
        const desde = estado.offline.desde; delete estado.offline;
        if (!refaz) { estado.grupoVistoAte = cmd.timestamp; d.salvarEstado(); return noGrupo('👍 Ignorei os pedidos de quando eu estava fora.'); }
        estado.grupoVistoAte = desde; d.salvarEstado();
        await noGrupo('↩️ Refazendo agora os pedidos de quando eu estava fora.');
        return processarGrupo();
      }
    }
    novas = novas.filter((m) => !/^(refazer|ignorar)$/.test(u.normalizarOpcao(m.body || '').trim()));
    if (!novas.length) return;
    if (atrasado && Date.now() / 1000 - novas[novas.length - 1].timestamp > 1800) {
      // velho demais para agir sozinho (um "manda mensagem" de horas atrás pode já não fazer sentido): não perde, guarda e pergunta UMA vez
      const lista = novas.map((m) => String(m.body || '').replace(/\s+/g, ' ').slice(0, 50) || `[${m.type}]`);
      estado.offline = { desde: visto, n: novas.length, em: Date.now() };
      if (d.perguntar) d.perguntar(`${novas.length} pedido(s) de quando eu estava fora. O que faço?`, ['Refazer pedidos', 'Ignorar pedidos']).catch(() => false);
      estado.grupoVistoAte = novas[novas.length - 1].timestamp;
      d.salvarEstado();
      return noGrupo(`📥 Você mandou ${novas.length} pedido(s) enquanto eu estava fora: ${lista.slice(0, 4).join(' | ')}${lista.length > 4 ? ' ...' : ''}. Passou de 30 min, então não agi. Responda *refazer* para eu fazer agora ou *ignorar*.`);
    }

    // Áudios: transcreve antes (leva um tempo) e relê o grupo, porque o
    // "transcreva" pode chegar nesse meio-tempo. O que não der para transcrever não vira "[áudio]"
    // para a IA adivinhar: depois dos pedidos de transcrição, o dono recebe o que aconteceu e o
    // que fazer (falar de novo ou escrever). Assim um áudio mudo/ilegível não vira pedido inventado.
    const transcricoes = new Map();
    const audiosAvisados = new Set();
    const audiosSemTexto = new Map(); // id -> 'sem transcritor' | 'não deu para transcrever' | 'sem fala'
    const audiosNovos = novas.filter(ehAudio);
    const revisaoVoz = /^melhoria \d+$/.test(estado.perguntaRapida?.livre || '') && Date.now()-estado.perguntaRapida.em<=12*3600000 ? estado.perguntaRapida : null;
    if (!d.transcritor && audiosNovos.length) {
      for (const a of audiosNovos) audiosSemTexto.set(idDe(a), 'sem transcritor');
    } else if (d.transcritor && audiosNovos.length) {
      const seg = audiosNovos.reduce((s, a) => s + ((a._data && a._data.duration) || 0), 0);
      await noGrupo(`⏳ Recebi seu áudio. Transcrevendo${seg ? ` (uns ${Math.max(10, Math.round(seg * 1.3))} s)` : ''}...`, { preservarRapida: !!revisaoVoz });
      for (const a of audiosNovos) {
        audiosAvisados.add(idDe(a));
        try {
          const bruto = String((await d.transcritor.bruto(a)).bruto || '').trim();
          if (bruto) transcricoes.set(idDe(a), bruto);
          else audiosSemTexto.set(idDe(a), 'sem fala');
        } catch (e) {
          log(`! transcritor: ${e.message}`);
          audiosSemTexto.set(idDe(a), 'não deu para transcrever');
        }
      }
      msgs = await lerGrupo(chat);
      novas = msgs.filter((m) => ehNovaDoDono(m, visto));
    }
    estado.grupoVistoAte = novas[novas.length - 1].timestamp;
    d.salvarEstado();

    // 1) Pedidos de transcrição: "transcreva" escrito (respondendo o áudio ou
    //    junto dele) ou falado no começo do áudio. Só transcreve, não age.
    const tratadas = new Set();
    // 0) "ajuda" / "comandos": lista o que dá para pedir (sem chamar o Sonnet)
    for (const m of novas) {
      if (d.fotoAvisos && (m.type === 'chat' || m.type === 'image') && /^avisos? foto$/.test(u.normalizarOpcao(m.body || '').trim())) {
        tratadas.add(idDe(m));
        if (!m.isForwarded && !(m._data && m._data.isForwarded)) await noGrupo(await d.fotoAvisos(m));
        continue;
      }
      if (m.type !== 'chat') continue;
      if (!m.isForwarded && !m._data?.isForwarded && !m.hasQuotedMsg) {
        const grupoAtual = ctx.grupoId, origem = 'meu:' + grupoAtual;
        const guia = require('./guias-whatsapp').guiaMeu(m.body);
        if (guia) { tratadas.add(idDe(m)); await noGrupo(guia, { citar: idDe(m), soGrupo: true, grupoEsperado: grupoAtual }); continue; }
        const normalizado = u.normalizarOpcao(m.body).replace(/[?!.]+$/, '').trim();
        const consulta = require('./intencoes').traduzir(m.body) || normalizado;
        const resposta = consulta === 'melhorias'
          ? await d.comandoGrupo?.(consulta, consulta, origem)
          : await pesquisas()?.comando(consulta, 'grupo');
        if (resposta) {
          tratadas.add(idDe(m));
          if (resposta !== true) await noGrupo(resposta, { citar: idDe(m), soGrupo: true, grupoEsperado: grupoAtual });
          continue;
        }
        const autorizacao = d.aprovacaoNoGrupo && confirmacaoDireta(m.body, (t) => noGrupo(t, { citar: idDe(m), soGrupo: true, grupoEsperado: grupoAtual }),
          origem, () => ctx.grupoId === grupoAtual, { grupo: true });
        if (autorizacao) {
          tratadas.add(idDe(m));
          if (autorizacao !== true) await noGrupo(autorizacao, { citar: idDe(m), soGrupo: true, grupoEsperado: grupoAtual });
          continue;
        }
        const precoApps = respostaAoPrecoNosApps(m.body);
        if (precoApps) { tratadas.add(idDe(m)); await atenderPrecoNosApps(precoApps, (t) => noGrupo(t, { citar: idDe(m), soGrupo: true, grupoEsperado: grupoAtual })); continue; }
        const r = d.agendamento?.(m.body, origem) || d.consultaLocal?.(m.body, origem) || await d.comandoComprasAoVivo?.(m.body, origem) || d.comandoCompras?.(m.body, origem) || await d.lembreteNatural?.(m.body);
        if (r) { tratadas.add(idDe(m)); await noGrupo(r, { citar: idDe(m) }); continue; }
        const responderPedido = (texto) => noGrupo(texto, { citar: idDe(m), soGrupo: true, grupoEsperado: grupoAtual });
        const autorizadoPedido = () => ctx.grupoId === grupoAtual;
        const retomada = retomarAnexoDireto(m.body, responderPedido, origem, autorizadoPedido);
        const filaDireta = retomada || pedidosDiretos.comando(m.body, origem);
        if (filaDireta) {
          tratadas.add(idDe(m));
          if (filaDireta !== true) await responderPedido(filaDireta);
          continue;
        }
        const tipoDaConsulta = d.tipoDaConsultaBancaria?.(m.body);
        if (tipoDaConsulta) {
          tratadas.add(idDe(m));
          receberConsultaBancaria(tipoDaConsulta, idDe(m), responderPedido, origem, autorizadoPedido);
          continue;
        }
      }
      const rapido = m.isForwarded || m._data?.isForwarded || m.hasQuotedMsg ? null : respostaRapida(m.body);
      if (rapido) {
        tratadas.add(idDe(m)); delete estado.perguntaRapida;
        if (rapido === 'reinicia') { await reiniciarPeloDono(); continue; }
        const r = await d.comandoGrupo(u.normalizarOpcao(rapido), rapido);
        if (r && r !== true) await noGrupo(r);
        continue;
      }
      // "reinicia": só com o ok do dono
      if (!m.isForwarded && !m._data?.isForwarded && !m.hasQuotedMsg && /^(reinicia|reiniciar|reinicie|pode reiniciar|reinicia a ponte|reiniciar a ponte)$/.test(u.normalizarOpcao(m.body).replace(/[?!.]+$/, '').trim())) {
        tratadas.add(idDe(m));
        await reiniciarPeloDono();
        continue;
      }
      if (m.isForwarded || (m._data && m._data.isForwarded)) {
        // texto encaminhado não altera melhorias nem completa o cadastro de um produto
        if (/^(?:(?:melhorias?|aplicar|descartar|reinicia|reiniciar|reinicie|pode reiniciar|cobra|cobrar|reabre|reabrir)\b|produto\s+\d+\s+)/.test(u.normalizarOpcao(m.body || ''))) { tratadas.add(idDe(m)); continue; }
      }
      // Modo console (grupo "Meu" = painel): só o que é admin passa pela cadeia de comandos;
      // o resto vai para a IA, sem resposta enlatada de robô.
      const ntDoPedido = u.normalizarOpcao(m.body).replace(/[?!.]+$/, '').trim();
      const ehAdmin = canais.decidirMeu({ texto: ntDoPedido, modoConsole: !!d.console }) !== 'ia';
      if (d.comandoGrupo && ehAdmin) {
        const r = await d.comandoGrupo(ntDoPedido, m.body);
        if (r) { tratadas.add(idDe(m)); if (r !== true) await noGrupo(r); continue; }
      }
      {
        const comRascunho = Object.keys(estado.missoes).filter((ap) => estado.missoes[ap].aguardando && estado.missoes[ap].aguardando.rascunho);
        const nt = u.normalizarOpcao(m.body).replace(/[?!.]+$/, '').trim();
        const alvo = comRascunho.length === 1 ? comRascunho[0] : comRascunho.find((ap) => nt.startsWith(ap + ' '));
        if (alvo && !m.isForwarded && !m._data?.isForwarded && !m.hasQuotedMsg && (u.ehAprovacao(nt.replace(alvo + ' ', '')) || /^(sim|pode|pode mandar|manda|envia)( ?\w*)?$/.test(nt.replace(alvo + ' ', '')))) {
          tratadas.add(idDe(m));
          await enviarRascunho(alvo);
          continue;
        }
      }
      // status, ajuda, pesquisas e contatos: a cadeia de comandos (acima) já responde; isto é a rede de segurança.
      // No modo console, só admin: o resto é conversa/pedido para a IA.
      if (ehAdmin) {
        const meta = await comandoMeta(ntDoPedido, m.body);
        if (meta) { tratadas.add(idDe(m)); if (meta !== true) await noGrupo(meta); continue; }
      }
    }
    // 0b) Arquivo de contatos (.vcf / .csv): guarda na agenda, sem criar canal.
    for (const m of novas) {
      if (!d.agenda || tratadas.has(idDe(m)) || m.type !== 'document') continue;
      const nomeArq = (m._data && m._data.filename) || '';
      const tipo = (m._data && m._data.mimetype) || '';
      if (!/\.(vcf|csv)$/i.test(nomeArq) && !/vcard|csv/i.test(tipo)) continue;
      const media = await m.downloadMedia().catch(() => null);
      if (!media || !media.data) continue;
      const r = u.contatosDeArquivo(Buffer.from(media.data, 'base64'), media.filename || nomeArq, media.mimetype || tipo);
      if (!r || !r.contatos.length) continue; // não é lista de contatos: segue como pedido normal
      tratadas.add(idDe(m));
      const s = d.agenda.importar(r.contatos);
      await noGrupo(`📇 *Agenda atualizada*: li ${r.contatos.length} contato(s) do arquivo` +
        `${s.novos ? `, ${s.novos} novo(s)` : ''}${s.atualizados ? `, ${s.atualizados} com número novo` : ''}` +
        `${r.ignorados ? ` (${r.ignorados} sem nome ou sem número com DDD ficaram de fora)` : ''}. ` +
        `Agora são ${s.total} na agenda. Nenhum canal foi criado.\n` +
        `Para falar com alguém: "manda mensagem pro Fulano dizendo ...". Para procurar: "agenda Fulano".`, { citar: idDe(m) });
    }
    // 0b2) Foto de prato com legenda "comi ..." / "calorias": estima as calorias
    for (const m of novas) {
      if (tratadas.has(idDe(m)) || m.type !== 'image' || !d.refeicaoFoto) continue;
      const leg = u.normalizarOpcao(m.body || '');
      if (!/^(comi|calorias?|kcal|quantas calorias)\b/.test(leg)) continue;
      tratadas.add(idDe(m));
      await noGrupo('🍽️ Olhando o prato...', { citar: idDe(m) });
      try { await noGrupo(await d.refeicaoFoto(m, String(m.body || '').replace(/^(comi|calorias?|kcal)\s*/i, '').trim()), { citar: idDe(m) }); }
      catch (e) {
        if (e.limiteUso) { estado.grupoVistoAte = vistoAntes; estado.relerGrupoAoVoltar = true; d.salvarEstado(); return noGrupo('⏸️ Acabou o limite de uso do Claude. Estimo o prato quando voltar.'); }
        await noGrupo(erroParaDono(e, { oQue: 'estimar as calorias do prato', gravou: 'Nada foi anotado.', onde: 'A foto continua no grupo.', tentar: 'Mande a foto de novo com a legenda *comi ...* para tentar outra vez.' }), { citar: idDe(m) });
      }
    }
    // 0b4) Foto da nota fiscal / cupom, legenda "nota ...": lança nos gastos e guarda os itens
    for (const m of novas) {
      if (tratadas.has(idDe(m)) || !['image', 'document'].includes(m.type) || !d.notaFoto) continue;
      const leg = u.normalizarOpcao(m.body || '');
      if (!/^(nota|cupom|nf|nfce|recibo)\b/.test(leg)) continue;
      tratadas.add(idDe(m));
      if (d.opcaoChat('status')) await noGrupo('🧾 Lendo a nota...', { citar: idDe(m) });
      try { await noGrupo(await d.notaFoto(m, String(m.body || '').replace(/^(nota|cupom|nf|nfce|recibo)\s*/i, '').trim()), { citar: idDe(m) }); }
      catch (e) {
        if (e.limiteUso) { estado.grupoVistoAte = vistoAntes; estado.relerGrupoAoVoltar = true; d.salvarEstado(); return noGrupo('⏸️ Acabou o limite de uso do Claude. Leio a nota quando voltar.'); }
        await noGrupo(erroParaDono(e, { oQue: 'ler a nota', gravou: 'Nada foi lançado nos gastos.', onde: 'A nota continua no grupo.', tentar: 'Mande a nota de novo com a legenda *nota* para tentar outra vez.' }), { citar: idDe(m) });
      }
    }
    // 0b3) Foto de produto no mercado, legenda "mercado ..." / "produto" / "mais barato": identifica, guarda o preço e pesquisa
    for (const m of novas) {
      if (tratadas.has(idDe(m)) || m.type !== 'image' || !d.produtoFoto) continue;
      const leg = u.normalizarOpcao(m.body || '');
      if (!/^(mercado|produto|mais barato|vigia|achei)\b/.test(leg)) continue;
      tratadas.add(idDe(m));
      if (m.isForwarded || (m._data && m._data.isForwarded)) continue;
      if (d.opcaoChat('status')) await noGrupo('🛒 Olhando o produto...', { citar: idDe(m) });
      try {
        const r = await d.produtoFoto(m, String(m.body || '').replace(/^(mercado|produto|mais barato|vigia|achei)\s*/i, '').trim());
        if (r) await noGrupo(r, { citar: idDe(m) });
      }
      catch (e) {
        if (e.limiteUso) { estado.grupoVistoAte = vistoAntes; estado.relerGrupoAoVoltar = true; d.salvarEstado(); return noGrupo('⏸️ Acabou o limite de uso do Claude. Olho o produto quando voltar.'); }
        await noGrupo(erroParaDono(e, { oQue: 'ler o produto', gravou: 'Nada foi guardado.', onde: 'A foto continua no grupo.', tentar: 'Mande a foto de novo com a legenda *mercado* para tentar outra vez.' }), { citar: idDe(m) });
      }
    }
    // 0c) Foto ou PDF seu, sem legenda (ou "lê isso", "o que diz"): lê (OCR) e mostra o resumo e o conteúdo aqui.
    for (const m of novas) {
      if (tratadas.has(idDe(m)) || !['image', 'document'].includes(m.type)) continue;
      const leg = u.normalizarOpcao(m.body || '').replace(/[?!.]+$/, '').trim();
      const pediuLer = !!leg;
      if (leg && !/^(le|ler|resume|resuma|resumir|le isso|le essa|le esse|o que (diz|tem|e)( isso| aqui)?|extrai|extrair|transcreve( a)? (imagem|foto)|ocr)$/.test(leg)) continue;
      const L = docs();
      if (!L || !L.legivel(m)) continue;
      tratadas.add(idDe(m));
      if (pediuLer || d.opcaoChat('status')) await noGrupo('👁️ Lendo a imagem...', { citar: idDe(m) });
      try {
        const r = await L.ler(m);
        // sem legenda, a leitura fica só guardada (e pesquisável); no chat aparece se a opção "ocr" estiver ligada
        if (!pediuLer && !d.opcaoChat('ocr')) continue;
        await noGrupo(`📄 *${r.resumo}*\n\n${r.conteudo.slice(0, 60000)}${/nota fiscal|cupom fiscal|nfc-?e|danfe/i.test(r.resumo) ? '\n\n🧾 Parece uma nota fiscal. Para lançar nos gastos e vigiar preços, mande de novo com a legenda *nota*.' : ''}`, { citar: idDe(m) });
      } catch (e) {
        if (e.limiteUso) { estado.grupoVistoAte = vistoAntes; estado.relerGrupoAoVoltar = true; d.salvarEstado(); return noGrupo('⏸️ Acabou o limite de uso do Claude. Leio a imagem quando voltar.'); }
        await noGrupo(erroParaDono(e, { oQue: 'ler o arquivo', gravou: 'Nada foi guardado.', onde: 'O arquivo continua no grupo.', tentar: 'Mande o arquivo de novo para tentar outra vez.' }), { citar: idDe(m) });
      }
    }
    for (const m of novas) {
      if (m.type !== 'chat' || tratadas.has(idDe(m)) || !u.ehPedidoTranscricao(m.body)) continue;
      tratadas.add(idDe(m));
      let alvos = [];
      if (m.hasQuotedMsg) {
        const q = await m.getQuotedMessage().catch(() => null);
        if (q && ehAudio(q)) alvos = [q];
      }
      if (!alvos.length) alvos = novas.filter((x) => ehAudio(x) && !tratadas.has(idDe(x)));
      if (!alvos.length) {
        const ult = [...msgs].reverse().find((x) => ehAudio(x) && x.timestamp <= m.timestamp);
        if (ult && m.timestamp - ult.timestamp <= 900) alvos = [ult];
      }
      if (!alvos.length) {
        await noGrupo('Não achei o áudio para transcrever. Responda o áudio (arraste para o lado) com "transcreva".', { citar: idDe(m) });
        continue;
      }
      for (const a of alvos) {
        tratadas.add(idDe(a));
        if (!d.transcritor) { await noGrupo('⚠️ O transcritor não está instalado.'); break; }
        await transcreverNoGrupo(a);
      }
    }
    for (const a of novas) {
      if (!ehAudio(a) || tratadas.has(idDe(a))) continue;
      const tx = transcricoes.get(idDe(a));
      if (tx && u.tirarMarcaTranscricao(tx) !== null) {
        tratadas.add(idDe(a));
        await transcreverNoGrupo(a, { tirarMarca: true, jaAvisado: audiosAvisados.has(idDe(a)) });
      }
    }
    // Áudio que não deu para ouvir não vai para a IA como "[áudio]" (ela adivinharia o pedido). O dono
    // recebe o motivo e o caminho: falar de novo mais perto do microfone, mandar o áudio de novo ou escrever.
    for (const [id, motivo] of audiosSemTexto) {
      if (tratadas.has(id)) continue; // o dono pediu "transcreva": o próprio transcritor já explicou o erro
      tratadas.add(id);
      const texto = motivo === 'sem transcritor'
        ? '🎤 Recebi seu áudio, mas o transcritor não está instalado agora — não consigo ouvir. Escreva o pedido que você falou ou mande o áudio de novo quando eu avisar que ele voltou.'
        : motivo === 'sem fala'
          ? '🎤 Não ouvi fala nesse áudio (o áudio continua no grupo). Mande de novo falando mais perto do microfone ou escreva o pedido.'
          : '🎤 Não consegui transcrever seu áudio (o áudio continua no grupo). Fale de novo mais perto do microfone ou escreva o pedido.';
      await noGrupo(texto);
    }
    for (const m of novas) {
      if (!ehAudio(m) || tratadas.has(idDe(m)) || m.isForwarded || m._data?.isForwarded || m.hasQuotedMsg) continue;
      const texto = transcricoes.get(idDe(m));
      if (!texto) continue;
      const grupoAtual = ctx.grupoId, origem = 'meu:' + grupoAtual;
      const responderPedido = (resposta) => noGrupo(resposta, { citar: idDe(m), soGrupo: true, grupoEsperado: grupoAtual });
      const autorizadoPedido = () => ctx.grupoId === grupoAtual;
      if (revisaoVoz && estado.perguntaRapida === revisaoVoz && d.comandoGrupo) {
        const cmd = revisaoVoz.livre+' '+texto.trim();
        delete estado.perguntaRapida; d.salvarEstado(); tratadas.add(idDe(m));
        const resposta=await d.comandoGrupo(u.normalizarOpcao(cmd),cmd);
        if(resposta && resposta!==true) await responderPedido(resposta);
        continue;
      }
      const precoApps = respostaAoPrecoNosApps(texto);
      if (precoApps) { tratadas.add(idDe(m)); await atenderPrecoNosApps(precoApps, responderPedido); continue; }
      const r = d.agendamento?.(texto, origem) || d.consultaLocal?.(texto, origem) || await d.comandoComprasAoVivo?.(texto, origem) || d.comandoCompras?.(texto, origem) || await d.lembreteNatural?.(texto);
      if (r) { tratadas.add(idDe(m)); await responderPedido(r); continue; }
      // Consultas bancárias por voz usam a mesma fila e origem do texto.
      // Não encaminhar comandos de autorização/cancelamento a partir da fala.
      const tipoDaConsulta = d.tipoDaConsultaBancaria?.(texto);
      if (tipoDaConsulta && typeof d.leituraBancaria === 'function') {
        tratadas.add(idDe(m));
        receberConsultaBancaria(tipoDaConsulta, idDe(m), responderPedido, origem, autorizadoPedido);
      }
    }
    const pendentes = new Set(novas.filter((m) => !tratadas.has(idDe(m))).map(idDe));
    if (!pendentes.size) return;

    // Foto com pergunta na legenda: descreve antes, para o assistente responder sabendo o que há nela.
    for (const m of novas) {
      if (m.type !== 'image' || !pendentes.has(idDe(m))) continue;
      const L = docs();
      if (!L || !L.legivel(m)) continue;
      try { await L.ler(m); } catch (e) { log(`! documentos: ${e.message}`); }
    }

    // 2) Pedido para o agente: texto, contato compartilhado ou áudio sem "transcreva".
    const janela = msgs.slice(-20);
    const linhas = janela.map((m, i) => {
      const quem = !m.fromMe ? 'OUTRA PESSOA' : (ehDoAgente(m) || minhas.has(idDe(m))) ? 'Ponte' : 'Dono';
      const nova = pendentes.has(idDe(m)) ? ' (NOVA)' : '';
      const documento = m.type === 'image' && ctx.leitorDocsAtual() ? ctx.leitorDocsAtual().lido(m) : null; // foto já descrita (vale para perguntas seguintes)
      return `#${i} [${hora(m.timestamp)}] ${quem}${nova}: ${u.mensagemWaEmTexto({ ...dadosDe(m), documento, transcricao: transcricoes.get(idDe(m)) })}`;
    });
    let entrada = `Agora: ${agora()}\n\nContatos que você já conhece (apelido — número — situação):\n${descreverContatos()}\n\n` +
      `Perfis (em nome de quem a ponte fala com os contatos). REGRA DE PRIVACIDADE: use e mostre SÓ os dados do perfil ativo; dados de outro perfil nunca devem ser citados, listados nem oferecidos para copiar, a menos que o dono peça isso explicitamente. Se faltar um dado no perfil ativo, diga apenas que esse perfil não tem o dado salvo:\n${descreverPerfis(perfisCitados(novas.map((m) => m.body || '')))}\n\n` +
      `Itens salvos no cofre do PC (id — tipo — título):\n${descreverCofre()}\n\n` +
      `Últimas mensagens do grupo (mais antiga primeiro):\n${linhas.join('\n')}\n\nResponda com o JSON.`;
    // Modo console: o grupo "Meu" é o painel. A IA conversa livremente e trata pedido de
    // mudança como melhoria (propondo antes de aplicar), nunca com resposta enlatada.
    try { const l = d.lembretesMarcados ? d.lembretesMarcados() : ''; entrada += `\n\nLembretes marcados (número — quando — o quê):\n${l || '(nenhum)'}`; } catch (e) { log(`! lembretes: ${e.message}`); }
    if (d.console) {
      let contexto = '';
      try { contexto = String(await textoStatus()).slice(0, 1500); } catch { /* segue sem status */ }
      entrada += '\n\nMODO CONSOLE: este grupo é o painel de administração da ponte. Converse livremente com o dono e responda o que você sabe; se faltar um dado, diga exatamente o que faltou (nunca responda apenas "não sei"). Se o pedido for uma mudança no sistema (melhorar, corrigir, acrescentar recurso): use a ação "melhoria" direto, sem perguntar antes e sem "responder" junto: ela só abre a proposta, e a própria ponte mostra o plano e pede o ok dele antes de mudar qualquer coisa.' +
        (d.melhoriasAbertas && d.melhoriasAbertas().length ? `\n\nMelhorias abertas (número — situação — pedido):\n${d.melhoriasAbertas().map((i) => `${i.id} — ${i.estado} — ${i.texto}`).join('\n')}` : '') +
        (contexto ? `\n\nContexto atual da ponte (use para responder; não invente além disso):\n${contexto}` : '');
    }

    const novosPedidos = novas.filter((m) => pendentes.has(idDe(m)) && !m.isForwarded && !m._data?.isForwarded && !m.hasQuotedMsg)
      .map((m) => transcricoes.get(idDe(m)) || m.body || '').join(' ');
    const sistema = INSTRUCOES_PEDIDO + contextoPreferencias(novosPedidos, 'meu');

    log('agente: lendo pedido no grupo...');
    if (d.opcaoChat('status')) await noGrupo('🔎 Analisando seu pedido...');
    let acoes;
    try {
      try {
        acoes = u.interpretarPedidoAgente(await claude(entrada, sistema, cfg.agenteModeloPedido || cfg.agenteModelo));
      } catch (e) {
        if (e.limiteUso || (cfg.agenteModeloPedido || cfg.agenteModelo) === cfg.agenteModelo) throw e;
        log(`agente: ${cfg.agenteModeloPedido} não deu conta do pedido (${e.message}); tentando o ${cfg.agenteModelo}`);
        acoes = u.interpretarPedidoAgente(await claude(entrada, sistema, cfg.agenteModelo));
      }
      if (acoes.some((a) => a.acao === 'escalar')) {
        log('agente: pedido difícil, chamando o modelo forte');
        await noGrupo('🧠 Pedido complexo. Pensando com o Opus...');
        acoes = u.interpretarPedidoAgente(await claude(entrada, sistema, FORTE())).filter((a) => a.acao !== 'escalar');
      }
    } catch (e) {
      if (e.limiteUso) {
        // relê estes pedidos quando o limite voltar
        estado.grupoVistoAte = vistoAntes;
        estado.relerGrupoAoVoltar = true;
        d.salvarEstado();
        return noGrupo(`⏸️ Acabou o limite de uso do Claude. Guardei seu pedido e retomo sozinho${e.voltaEm ? ` por volta das ${new Date(e.voltaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}.`);
      }
      // Falha de rede: o pedido continua seu. Volta a leitura do grupo e tenta de novo em 2 min (até 3 vezes).
      if (e.transitorio) {
        estado.grupoVistoAte = vistoAntes;
        estado.relerGrupoAoVoltar = true;
        const r = (estado.retentativaRede = estado.retentativaRede || { n: 0 });
        if (r.n < 3) {
          r.n += 1;
          d.salvarEstado();
          const t = setTimeout(() => { try { d.enfileirar('agente-grupo', () => processarGrupo()); } catch { /* o próximo ciclo tenta */ } }, 2 * 60000);
          if (t.unref) t.unref();
          return noGrupo(`📡 A IA não respondeu agora (${motivoSimples(e) || 'a conexão falhou'}). Seu pedido ficou guardado; tento de novo em 2 minutos (${r.n}/3).`);
        }
        d.salvarEstado();
        return noGrupo(`📡 A IA continua sem responder (${motivoSimples(e) || 'a conexão falhou'}). Parei de insistir e seu pedido continua guardado; para tentar de novo, mande o pedido outra vez.`);
      }
      return noGrupo(erroParaDono(e, { oQue: 'entender o pedido', gravou: 'Seu pedido continua no grupo.', tentar: 'Mande o pedido de novo em uma frase.' }));
    }
    delete estado.retentativaRede;
    delete estado.relerGrupoAoVoltar; // deu certo: não precisa reler o grupo depois
    if (!acoes.length) {
      log('agente: mensagem do grupo não era pedido.');
      return noGrupo('🤷 Não vi um pedido nessa mensagem. Se era para eu fazer algo, me diga com outras palavras.');
    }
    for (const a of acoes) {
      try {
        if (d.aprovacaoNoGrupo && acoesComConfirmacao.has(a.acao)) {
          const responderGrupo = (t) => noGrupo(t, { soGrupo: true });
          responderGrupo.enquete = async (titulo, opcoes) => {
            if (!ctx.grupoId || typeof wa.enviarEnquete !== 'function') return null;
            const m = await wa.enviarEnquete(ctx.grupoId, `${P} ${titulo}`.slice(0, 250), opcoes);
            if (m && m.id) minhas.add(m.id);
            return (m && (m.idCurto || m.id)) || null;
          };
          await pedirConfirmacaoAcao('meu:' + ctx.grupoId, a, responderGrupo);
        } else await executar({ ...a, origem: canais.portaDe('grupo') }, janela);
      } catch (e) {
        log(`! agente: ${e.message}`);
        await noGrupo(erroParaDono(e, { oQue: 'concluir o pedido', gravou: 'O que já estava salvo continua salvo.', onde: 'Veja o que espera você em *status*.', tentar: 'Mande o pedido de novo.' }));
      }
    }
  }

  const vistoAntesAtual = () => vistoAntes;
  return { processarGrupo, vistoAntesAtual };
}

module.exports = { criarPedidos };
