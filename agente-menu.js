'use strict';
const u = require('./util');
const canais = require('./canais');
const { acharClaude, temRemoto, perguntarAoClaude } = require('./rascunho');
const { agora, motivoSimples, erroParaDono, TIPOS_IGNORADOS, hora, dadosDe } = require('./agente-comum');

function criarMenu(ctx) {
  const { log, estado, cfg, wa, claude, timers, d, BLOQUEADOS_LOJA } = ctx;
  let exe = null;
  const noGrupo = (...a) => ctx.noGrupo(...a);
  const procurarPorNome = (...a) => ctx.procurarPorNome(...a);
  const executar = (...a) => ctx.executar(...a);
  const limparTemporarios = (...a) => ctx.limparTemporarios(...a);
  const dadosPerfil = (...a) => ctx.dadosPerfil(...a);
  const agendar = (...a) => ctx.agendar(...a);

  // ------------------------------------------------------------- conversas pelo menu do número de avisos
  function contarNosAvisos(texto) { if (d.contarNosAvisos) Promise.resolve(d.contarNosAvisos(texto)).catch((e) => log(`! avisos: ${e.message}`)); }
  // Contato com várias lojas/pessoas (W103, 15/12): pesquisa o WhatsApp de quem não tem número, enquete de seleção
  // múltipla no número de avisos, resumo exato + "Sim, enviar" antes de mandar e resumo final (contato-lojas.js).
  let contatoLojasCriado = null;
  function contatoLojas() {
    if (contatoLojasCriado) return contatoLojasCriado;
    const CL = require('./contato-lojas');
    contatoLojasCriado = CL.criarContatoLojas({
      estado, salvar: () => d.salvarEstado(), log,
      avisar: (texto) => noGrupo(texto),
      enquete: async (titulo, opcoes, op) => !!(d.enqueteSelecao && await d.enqueteSelecao(titulo, opcoes, op)),
      pesquisarNumero: ({ nome, cidade, evitar }) => {
        exe = exe || acharClaude(cfg);
        if (!exe && !temRemoto()) throw new Error('pesquisa indisponível');
        return perguntarAoClaude(exe, cfg.modeloFundo || 'haiku', CL.perguntaPesquisa({ nome, cidade, evitar, hoje: agora() }), CL.SISTEMA_PESQUISA, { ferramentas: 'WebSearch,WebFetch', timeoutMs: 4 * 60000 });
      },
      temWhatsapp: async (numero) => { if (!wa || typeof wa.getNumberId !== 'function') return null; try { return !!(await wa.getNumberId(numero)); } catch { return null; } },
      conhecido: async (nome) => {
        const c = d.contatoPorApelido && d.contatoPorApelido(u.normalizarApelido(nome));
        if (c && c.numero) return c.numero;
        const achados = await procurarPorNome(nome).catch(() => []);
        return achados.length === 1 && achados[0].nota === 2 && achados[0].numeros.length === 1 ? achados[0].numeros[0] : null;
      },
      comporMensagem: (objetivo) => claude(CL.perguntaMensagem(objetivo, agora()), CL.SISTEMA_MENSAGEM, cfg.agenteModelo),
      dadosSensiveis: () => Object.keys(estado.perfis || {}).flatMap((n) => Object.entries(dadosPerfil(n) || {}).filter(([k]) => BLOQUEADOS_LOJA.test(k)).map(([, v]) => v)),
      enviar: (loja, texto, sel) => enviarParaLoja(loja, texto, sel),
    });
    return contatoLojasCriado;
  }
  /** Manda a mensagem aprovada (texto exato) e deixa a conversa com a loja acompanhada, sem dados pessoais. */
  async function enviarParaLoja(loja, texto, sel) {
    let c = d.contatoPorNumero(loja.numero);
    try { if (!c) c = await d.adicionarContato(loja.numero, u.normalizarApelido(loja.nome) || loja.numero); }
    catch (e) { throw new Error(motivoSimples(e) || e.message); }
    if (!c) throw new Error('não consegui cadastrar o número');
    if (/black\W*barber/i.test(c.apelido)) throw new Error('com a Black Barber é só pelo site');
    if (c.permissao !== 'responder') throw new Error(`${c.apelido} está como só leitura`);
    if (!c.chatId) throw new Error('o número não tem WhatsApp');
    const ok = await Promise.resolve(d.enviar(c, texto)).catch(() => false);
    if (!ok) throw new Error('o WhatsApp não confirmou o envio');
    const m = estado.missoes[c.apelido] || { instrucoes: [], criado: Date.now(), enviadas: [] }; // missão da loja
    m.instrucoes.push(require('./contato-lojas').instrucaoMissao(sel.objetivo, texto));
    if (m.instrucoes.length > 12) m.instrucoes.shift();
    m.enviadas = [...(m.enviadas || []), Date.now()];
    m.ate = Date.now() + (cfg.agenteHorasPadrao || 24) * 3600000;
    m.origem = canais.portaDe('avisos'); m.semDadosPessoais = true; m.contatoLojas = sel.id; m.pausada = false;
    delete m.aguardando;
    estado.missoes[c.apelido] = m;
    d.salvarEstado();
    log(`agente: contato com loja ${c.apelido} (seleção ${sel.id})`);
    return { apelido: c.apelido };
  }
  const SO_SITE = /black\W*barber/i; // com a Black Barber só pelo site
  const decidindo = new Set();
  /** Faz em segundo plano (a IA leva até minutos); o menu responde na hora e o resultado chega depois. */
  function emFundo(apelido, fazer) {
    decidindo.add(apelido);
    Promise.resolve().then(fazer).catch((e) => { log(`! menu: ${apelido}: ${e.message}`); contarNosAvisos(erroParaDono(e, { oQue: `continuar com *${apelido}*`, gravou: 'A conversa e os pedidos continuam guardados.', onde: 'Confira as conversas em *status*.', tentar: 'Tente de novo pelo menu.' })); }).finally(() => decidindo.delete(apelido));
  }
  const peloMenu = {
    perfis: () => Object.entries(estado.perfis).map(([k, p]) => [p.falarComo, k]),
    contatos: () => (cfg.contatos || []).filter((c) => c.permissao === 'responder' && !SO_SITE.test(c.apelido)).map((c) => c.apelido).sort(),
    /**
     * Nome, número ou os dois juntos ("+55 51 3218-9000 Panvel") -> [{ nome, numero }]. Não manda nada.
     * Procura na agenda e nas conversas abertas: pedir todos os contatos à estação trava (500+ conversas).
     */
    async procurar(quem) {
      const t = String(quem), fone = (t.match(/\+?\d[\d\s().-]{8,}\d/) || [''])[0], n = fone.replace(/\D/g, '');
      const nome = t.replace(fone, ' ').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
      const numeroDoId = async (jid) => { // a estação devolve "…@lid", que NÃO é o telefone
        if (!/@lid$/.test(jid)) return String(jid).split('@')[0];
        const [r] = (await wa.getContactLidAndPhone([jid]).catch(() => [])) || [];
        return r && r.pn ? String(r.pn).split('@')[0] : '';
      };
      const achou = [], junta = (nm, numero) => { if (numero && !SO_SITE.test(nm) && !achou.some((p) => u.variantesNumero(p.numero).includes(numero))) achou.push({ nome: nm, numero }); };
      if (n.length >= 10) {
        const numero = u.normalizarNumero(n), id = await wa.getNumberId(numero).catch(() => null);
        if (id) { const certo = (await numeroDoId(id._serialized || '')) || numero, c = d.contatoPorNumero(certo); junta((c && c.apelido) || (/\p{L}/u.test(nome) ? nome : '+' + certo), certo); }
        if (achou.length || !/\p{L}/u.test(nome)) return achou;
      }
      if (!u.normalizarOpcao(nome)) return [];
      const conhecido = d.contatoPorApelido(u.normalizarApelido(nome)); if (conhecido) junta(conhecido.apelido, conhecido.numero);
      const chats = (await wa.getChats().catch((e) => { log(`! menu: conversas: ${e.message}`); return []; })).filter((c) => !c.isGroup && c.name);
      const buscar = async (alvo) => {
        if (d.agenda) for (const p of d.agenda.buscar(alvo)) for (const x of p.numeros) junta(p.nome, x);
        for (const c of chats.map((x) => ({ x, nota: u.nomeCasa(x.name, alvo) })).filter((x) => x.nota).sort((a, b) => b.nota - a.nota).slice(0, 8)) junta(c.x.name, await numeroDoId(c.x.id._serialized));
      };
      await buscar(nome);
      // nome escrito um pouco diferente: tenta cada palavra que diz alguma coisa
      if (!achou.length) for (const p of u.normalizarOpcao(nome).split(' ').filter((x) => x.length > 3 && !/^(farmacia|mercado|loja|empresa|restaurante|para|contato|numero)s?$/.test(x))) await buscar(p);
      return achou.slice(0, 8);
    },
    comecar({ para, numero, tipo, texto, perfil }) {
      const como = { problema: 'Resolver este problema, insistindo até ter solução', info: 'Pedir esta informação', via: 'Pedir a segunda via (o PDF ou o código para pagar)', outro: 'Pedido' };
      const chave = numero || para;
      if (decidindo.has(chave)) return '⏳ Já estou começando essa conversa.';
      emFundo(chave, () => executar({ acao: 'conversar', ...(numero ? { numero, apelido: u.normalizarApelido(para) || numero } : { apelido: para }), perfil, peloMenu: true, origem: canais.portaDe('avisos'), instrucao: `${como[tipo] || como.outro}: ${texto}` }));
      return `👍 Começando com *${para}*. Leva um ou dois minutos. Se precisar de você, eu pergunto aqui.`;
    },
    conversas: () => Object.entries(estado.missoes).filter(([, m]) => m.ate > Date.now()).map(([apelido, m]) => ({ apelido, pergunta: m.aguardando ? m.aguardando.texto : null, desde: m.aguardando ? m.aguardando.desde : 0, rascunho: !!(m.aguardando && m.aguardando.rascunho), pausada: !!m.pausada })),
    /** Resposta a UMA pergunta: se já veio outra depois, o toque antigo não vale. */
    decidir(apelido, desde, resposta) {
      const m = estado.missoes[apelido];
      if (!m || !m.aguardando || m.aguardando.desde !== desde || decidindo.has(apelido)) return '⌛ Essa pergunta já foi respondida.';
      m.peloMenu = true;
      if (resposta === 'não' && m.aguardando.envio) { // documento: não mandar é não mandar
        limparTemporarios(m.aguardando.envio);
        delete m.aguardando; m.pausada = true; d.salvarEstado();
        return `👍 Não mandei nenhum documento para *${apelido}*. A conversa ficou pausada.`;
      }
      if (resposta === 'não' && m.aguardando.rascunho) { // não enviar é não enviar: espera você dizer o que fazer
        delete m.aguardando; m.pausada = true; d.salvarEstado();
        return `👍 Não enviei. A conversa com *${apelido}* ficou pausada.`;
      }
      emFundo(apelido, async () => {
        if (resposta === 'sim' || resposta === 'não') return ctx.agenteAtual().decidirPeloSlack(`${apelido}: ${resposta}`, 'avisos');
        return executar({ acao: 'conversar', apelido, peloMenu: true, origem: canais.portaDe('avisos'), instrucao: `O dono respondeu à sua pergunta (${m.aguardando.texto}): "${resposta}". Siga exatamente a decisão dele.` });
      });
      return `👍 Certo. Seguindo com *${apelido}*.`;
    },
    orientar(apelido, texto) {
      const m = estado.missoes[apelido];
      if (!m) return `A conversa com *${apelido}* já terminou.`;
      if (m.aguardando) return peloMenu.decidir(apelido, m.aguardando.desde, texto);
      if (decidindo.has(apelido)) return '⏳ Ainda estou tratando o seu último toque. Tente em um minuto.';
      emFundo(apelido, () => executar({ acao: 'conversar', apelido, peloMenu: true, origem: canais.portaDe('avisos'), instrucao: texto }));
      return `👍 Certo. Seguindo com *${apelido}*.`;
    },
    pausar(apelido) {
      const m = estado.missoes[apelido]; if (!m) return `A conversa com *${apelido}* já terminou.`;
      m.pausada = true; clearTimeout(timers.get(apelido)); d.salvarEstado();
      return `⏸️ Pausei a conversa com *${apelido}*. Não respondo até você continuar.`;
    },
    continuar(apelido, porta = 'avisos') {
      const m = estado.missoes[apelido], c = d.contatoPorApelido(apelido); if (!m || !c) return `A conversa com *${apelido}* já terminou.`;
      m.pausada = false; m.peloMenu = porta === 'avisos'; m.origem = canais.portaDe(porta); m.enviadas = []; m.falhas = 0; d.salvarEstado(); agendar(c, 1000, true);
      return `▶️ Continuando com *${apelido}*.`;
    },
    async encerrar(apelido) {
      if (!estado.missoes[apelido]) return `A conversa com *${apelido}* já terminou.`;
      await executar({ acao: 'parar', apelido });
      return `⏹️ Encerrei. Não respondo mais *${apelido}*.`;
    },
    async ultimas(apelido) {
      const c = d.contatoPorApelido(apelido); if (!c) return 'Não achei esse contato.';
      const ms = (await (await wa.getChatById(c.chatId)).fetchMessages({ limit: 15 })).filter((x) => !TIPOS_IGNORADOS.has(x.type)).slice(-8);
      return ms.length ? `💬 *${apelido}*, últimas mensagens:\n\n` + ms.map((x) => `${x.fromMe ? '→ Nós' : '← ' + apelido} (${hora(x.timestamp)}): ${u.mensagemWaEmTexto(dadosDe(x)).replace(/\s+/g, ' ').slice(0, 300)}`).join('\n') : 'Ainda não há mensagens.';
    },
  };

  return { contatoLojas, contarNosAvisos, peloMenu };
}

module.exports = { criarMenu };
