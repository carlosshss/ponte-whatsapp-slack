'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const u = require('./util');
const canais = require('./canais');
const { acharClaude, temRemoto, perguntarAoClaude } = require('./rascunho');
const { motivoSimples, erroParaDono, idDe, agora, hora } = require('./agente-comum');

function criarAnexos(ctx) {
  const { log, estado, cfg, claude, timers, wa, d, contextoResposta, consultasBancarias } = ctx;
  let exe = null;
  const noGrupo = (...a) => ctx.noGrupo(...a);
  const pedirDecisao = (...a) => ctx.pedirDecisao(...a);
  const destinoDoPedido = (...a) => ctx.destinoDoPedido(...a);
  const enqueteNoGrupo = (...a) => ctx.enqueteNoGrupo(...a);
  const docs = (...a) => ctx.docs(...a);
  const ultimoDocumento = (...a) => ctx.ultimoDocumento(...a);
  const pesquisas = (...a) => ctx.pesquisas(...a);
  const contatoLojas = (...a) => ctx.contatoLojas(...a);
  const salvarNoCofre = (...a) => ctx.salvarNoCofre(...a);
  const entregarDoCofre = (...a) => ctx.entregarDoCofre(...a);
  const gravarDadosPerfil = (...a) => ctx.gravarDadosPerfil(...a);
  const descreverPerfis = (...a) => ctx.descreverPerfis(...a);
  const itemDadosPerfil = (...a) => ctx.itemDadosPerfil(...a);
  const guardarDadoRespondido = (...a) => ctx.guardarDadoRespondido(...a);
  const rascunharEmail = (...a) => ctx.rascunharEmail(...a);
  const arquivarConversa = (...a) => ctx.arquivarConversa(...a);
  const encerradaQueCitou = (...a) => ctx.encerradaQueCitou(...a);
  const origemDaConversa = (...a) => ctx.origemDaConversa(...a);
  const agir = (...a) => ctx.agir(...a);

  // ------------------------------------------------------------- anexos para contatos
  const nomeSeguro = (nome, alt = 'arquivo') => {
    const b = path.basename(String(nome || '').replace(/[\\/:*?"<>|]/g, '_')).trim();
    return b ? b.slice(0, 120) : alt;
  };
  /** Apaga a pasta temporária de um envio que esperava (ou já foi feito). Nunca derruba o fluxo. */
  function limparTemporarios(x) {
    if (!x || !x.dir) return;
    try { fs.rmSync(x.dir, { recursive: true, force: true }); } catch (e) { log(`! anexo: limpar temporários: ${e.message}`); }
  }
  /** Um envio pendente morreu com a conversa: não deixa arquivo temporário para trás. */
  function limparPendente(m) { if (m && m.aguardando && m.aguardando.envio) limparTemporarios(m.aguardando.envio); }

  /**
   * Junta os arquivos pedidos: mensagens # do grupo e itens do cofre (nunca senha/perfil), como caminhos locais.
   * Mensagem do grupo é baixada agora e gravada numa pasta temporária, para o envio sobreviver até o "sim" do dono.
   * Devolve o que falta para conseguir mandar: com qualquer problema, NADA é enviado (melhor reenviar do que mandar pela metade).
   */
  async function prepararEnvio(a, refs) {
    if (Array.isArray(a.arquivos) && a.arquivos.length) return { arquivos: a.arquivos.map((f) => ({ ...f })), problemas: [], precisaReenviar: false, dir: null }; // já preparado por quem pediu a autorização
    const arquivos = [], problemas = [];
    let precisaReenviar = false, dir = null;
    const pasta = () => (dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-envio-')));
    for (const n of a.anexos || []) {
      const msg = refs && refs[n];
      if (!msg || !msg.hasMedia) { problemas.push(`a mensagem #${n} do grupo não tem arquivo`); precisaReenviar = true; continue; }
      let media = null;
      try { media = await msg.downloadMedia(); } catch (e) { log(`! anexo #${n}: ${e.message}`); }
      if (!media || !media.data) { problemas.push(`não consegui baixar o arquivo da mensagem #${n} (a mídia pode ter expirado)`); precisaReenviar = true; continue; }
      const ext = ((media.mimetype || '').split('/')[1] || 'bin').split(';')[0].replace(/^jpeg$/, 'jpg');
      const nome = nomeSeguro(media.filename || (msg._data && msg._data.filename), `mensagem-${n}.${ext}`);
      const caminho = path.join(pasta(), `${arquivos.length + 1}-${nome}`);
      try { fs.writeFileSync(caminho, Buffer.from(media.data, 'base64')); }
      catch (e) { problemas.push(`não consegui guardar o arquivo da mensagem #${n} (${motivoSimples(e) || 'a gravação falhou'})`); precisaReenviar = true; continue; }
      arquivos.push({ caminho, nome, mimetype: media.mimetype, origem: `mensagem #${n} do grupo` });
    }
    for (const id of a.itens || []) {
      const item = d.cofre && d.cofre.pegar(id);
      if (!item) { problemas.push(`não achei o item ${id} no cofre`); continue; }
      if (item.tipo === 'senha' || item.tipo === 'perfil') { problemas.push(`*${item.titulo}* é ${item.tipo}: senhas e perfis ficam só com você`); continue; }
      if (!item.arquivos.length) { problemas.push(`*${item.titulo}* (id ${id}) não tem arquivo salvo, só texto`); continue; }
      for (const f of item.arquivos) {
        if (!fs.existsSync(f.caminho)) { problemas.push(`o arquivo de *${item.titulo}* sumiu do PC`); precisaReenviar = true; continue; }
        arquivos.push({ caminho: f.caminho, nome: nomeSeguro(f.nome) || path.basename(f.caminho), mimetype: f.mimetype, origem: `cofre *${item.titulo}* (id ${id})` });
      }
    }
    return { arquivos, problemas, precisaReenviar, dir };
  }

  /** O resumo que o dono aprova antes de qualquer documento sair para um contato. */
  function resumoEnvio(c, preparo, legenda) {
    const lista = preparo.arquivos.slice(0, 10).map((f) => `• ${f.nome}${f.origem ? ` — ${f.origem}` : ''}`).join('\n');
    const quantos = preparo.arquivos.length === 1 ? 'É 1 arquivo' : `São ${preparo.arquivos.length} arquivos`;
    return `📎 *Antes de enviar para ${c.apelido}*:\n${lista}\n${legenda ? `Legenda: "${legenda}"\n` : ''}${quantos}. Posso mandar?`;
  }

  /** Documento para contato só sai com o "sim" do dono: mostra o resumo e guarda o envio exato até a resposta. */
  const identidadeArquivo = async (caminho) => {
    const hash = require('node:crypto').createHash('sha256');
    let lidos = 0;
    for await (const b of fs.createReadStream(caminho)) {
      lidos += b.length;
      if (lidos > 25 * 1024 * 1024) throw new Error('arquivo acima de 25 MB');
      hash.update(b);
    }
    return hash.digest('hex');
  };

  async function pedirAutorizacaoEnvio(c, a, preparo) {
    // a legenda é a mesma que vai sair: o que o dono aprova no resumo é o que o contato recebe
    const arquivos = [];
    try {
      for (const f of preparo.arquivos) arquivos.push({ ...f, hash: await identidadeArquivo(f.caminho) });
    } catch {
      limparTemporarios(preparo);
      await noGrupo('Não consegui conferir os arquivos para preparar o envio. Selecione os anexos novamente.');
      return { entregue: false };
    }
    const envio = { arquivos, destinatario: c.numero, itens: (a.itens || []).map(String), legenda: String(a.legenda || '').slice(0, 200), instrucao: a.instrucao || '', dir: preparo.dir || null };
    await pedirDecisao(c, resumoEnvio(c, preparo, envio.legenda), { envio });
    return { entregue: false, aguardando: 'autorização do dono' };
  }

  /** Manda os arquivos ao contato (a legenda vai no primeiro). Diz antes o que vai e depois o que foi. */
  async function mandarArquivos(c, arquivos, legenda = '') {
    const enviados = [], falhas = [];
    if (arquivos.length) await noGrupo(`📎 Mandando para *${c.apelido}*: ${arquivos.map((f) => f.nome).join(', ')}${legenda ? ` (legenda: "${String(legenda).slice(0, 120)}")` : ''}`);
    for (const [i, f] of arquivos.entries()) {
      try {
        await d.enviarArquivo(c, f, i === 0 ? legenda : '');
        enviados.push(f.nome);
      } catch (e) {
        falhas.push(f.nome);
        await noGrupo(erroParaDono(e, { oQue: `mandar ${f.nome} para *${c.apelido}*`, gravou: 'Nada foi enviado ao contato.', onde: 'O arquivo continua guardado aqui.', tentar: 'Peça de novo para eu mandar.' }));
      }
    }
    if (enviados.length) await noGrupo(`📎 Mandei para *${c.apelido}*: ${enviados.join(', ')}${falhas.length ? `\n⚠️ Faltou: ${falhas.join(', ')}` : ''}`);
    return { enviados, falhas };
  }

  /** Itens do cofre com arquivo que podem ir para contatos (para o agente saber o que existe). */
  function arquivosDoCofre() {
    if (!d.cofre) return [];
    return d.cofre.resumo().filter((i) => i.arquivos && i.tipo !== 'senha' && i.tipo !== 'perfil');
  }

  async function executar(a, refs = [], op = {}) {
    const detalhe = a.acao === 'salvar' ? ` (${a.tipo}: ${a.titulo})` : a.itens ? ` ${a.itens.join(',')}` : '';
    if (destinoDoPedido()) log('agente: ação direta ' + a.acao);
    else log(`agente: ação ${a.acao}${a.apelido ? ' ' + a.apelido : ''}${detalhe}${a.acao === 'responder' ? ': ' + a.texto.slice(0, 80) : ''}`);
    if (a.acao === 'responder') return noGrupo(require('./resposta-whatsapp').formatar(a.texto));
    if (a.acao === 'consultar') {
      // Só ferramentas de leitura conhecidas; nunca executar um comando livre gerado pela IA.
      const origem = contextoResposta.getStore()?.origemPesquisa || (ctx.grupoId ? 'meu:' + ctx.grupoId : null);
      const sinal = op.sinal || AbortSignal.timeout(90000);
      sinal.throwIfAborted();
      if (op.aindaAutorizado && !op.aindaAutorizado()) return false;
      const consultas = require('./consultas-whatsapp');
      let resultado = (consultas.interpretar(a.consulta) || consultas.interpretarComposto(a.consulta)) ? d.consultaLocal?.(a.consulta, origem) : null;
      const banco = !resultado && (d.tipoDaConsultaBancaria || require('./intencoes').tipoConsultaBancaria)(a.consulta);
      if (banco && consultasBancarias.has(banco) && typeof d.leituraBancaria === 'function') resultado = await d.leituraBancaria(banco, sinal);
      sinal.throwIfAborted();
      if (op.aindaAutorizado && !op.aindaAutorizado()) return false;
      if (typeof resultado !== 'string' || !resultado.trim()) return noGrupo('Não consegui obter os dados dessa consulta. Informe o assunto ou período; não vou inventar um resultado.');
      return noGrupo(resultado);
    }
    if (a.acao === 'refeicao') {
      if (!d.refeicaoTexto) throw new Error('contagem de calorias indisponível');
      await noGrupo('🍽️ Estimando as calorias...');
      return noGrupo(await d.refeicaoTexto(a.descricao));
    }
    if (a.acao === 'melhoria') {
      let texto = String(a.texto || '');
      const L = docs();
      if (L) { // documento que VOCÊ mandou no grupo junto do pedido: lê e anexa o conteúdo (vale só para o seu próprio arquivo)
        // só arquivo recente (até 10 min antes do pedido) e ainda não anexado a outra melhoria: sem isso, um PDF velho da conversa gruda em toda melhoria
        const usados = (estado.anexosMelhoria = estado.anexosMelhoria || []);
        const maisNova = Math.max(0, ...(refs || []).map((y) => Number(y && y.timestamp) || 0));
        const candidatos = (refs || []).filter((y) => y && y.fromMe && y.id && L.legivel(y) && !usados.includes(idDe(y)) && (!maisNova || (Number(y.timestamp) || 0) >= maisNova - 600)).slice(-2);
        for (const x of candidatos) {
          usados.push(idDe(x)); estado.anexosMelhoria = usados.slice(-30); d.salvarEstado();
          try { const doc = await L.ler(x); texto += `\n\n[Conteúdo do arquivo "${doc.arquivo || 'anexo'}" que o dono mandou junto]\n${String(doc.conteudo || doc.resumo || '').slice(0, 5000)}`; }
          catch (e) { log(`! melhoria: não consegui ler o anexo (${e.message})`); texto += '\n\n(O dono anexou um arquivo, mas não consegui lê-lo.)'; }
        }
      }
      const cab = a.id ? `melhoria ${a.id} ` : 'melhoria ';
      const r = d.comandoGrupo ? await d.comandoGrupo(u.normalizarOpcao(cab + texto), cab + texto) : null;
      return noGrupo(r && r !== true ? r : '🛠️ Não consegui abrir a melhoria agora.');
    }
    if (a.acao === 'investigar') {
      const direto = !!destinoDoPedido();
      const origem = direto ? contextoResposta.getStore()?.origemPesquisa : 'grupo';
      if (!origem || (direto && !d.entregarPesquisaDireta)) return noGrupo('Não consegui vincular a pesquisa a esta conversa. Não iniciei por aqui para proteger seu assunto.');
      const inv = pesquisas();
      if (!inv) throw new Error('A pesquisa longa não está disponível neste PC.');
      const L = docs();
      const arquivos = [];
      for (const n of a.ler || []) { // só arquivo que VOCÊ mandou no grupo (de outra pessoa não vale)
        const x = (refs || [])[n];
        if (!x || !x.fromMe || !L || !L.legivel(x)) { await noGrupo(`⚠️ A mensagem #${n} não é um arquivo seu que eu consiga ler (só leio PDF, foto ou texto que VOCÊ mandou).`); continue; }
        try {
          const media = await x.downloadMedia();
          if (!media || !media.data) throw new Error('o WhatsApp não entregou o arquivo');
          arquivos.push({ nome: media.filename || (x._data && x._data.filename) || `arquivo-${n}`, mimetype: media.mimetype || (x._data && x._data.mimetype), buffer: Buffer.from(media.data, 'base64') });
        } catch (e) { await noGrupo(erroParaDono(e, { oQue: `baixar o arquivo da mensagem #${n}`, gravou: 'A pesquisa não começou.', onde: 'O arquivo continua no grupo.', tentar: 'Mande o arquivo de novo e peça outra vez.' })); }
      }
      if ((a.ler || []).length && !arquivos.length) return noGrupo('⛔ Não comecei a pesquisa porque não consegui ler o arquivo. Mande o arquivo de novo e peça outra vez.');
      const r = await inv.registrar({ tema: a.tema, texto: a.texto, arquivos, origem });
      if (r.repetida) return noGrupo(`Já tem uma pesquisa igual em andamento (*${r.repetida.n}*). Para ver: *pesquisas*.`);
      const n = r.item.n;
      const naFila = !!(inv.ocupado && inv.ocupado()); // já tem outra pesquisa rodando: esta espera a vez
      const enq = !direto && d.perguntar ? await d.perguntar(`Pesquisa ${n} em andamento (30 a 60 min). Cancelar?`, [`Cancelar pesquisa ${n}`, 'Deixar rodando']).catch(() => false) : false;
      await noGrupo(`🔬 *Pesquisa ${n} ${naFila ? 'na fila' : 'começou'}*: ${r.item.tema}${naFila ? '\nSó começa quando a outra pesquisa terminar.' : ''}\nVou ler o arquivo, dividir em tópicos e pesquisar cada um. Leva 30 a 60 min; seus outros pedidos continuam funcionando. Só leio e pesquiso: não pago, não contrato e não conecto conta. Mando o resumo e o PDF aqui quando terminar.${enq ? '' : `\nPara parar: *pesquisa ${n} cancelar*.`}`);
      inv.comecar(n);
      return;
    }
    if (a.acao === 'contatar_lojas') { // várias lojas/pessoas: pesquisa, enquete de seleção e "Sim, enviar" (contato-lojas.js)
      const r = await contatoLojas().iniciar({ lojas: a.lojas, mensagem: a.mensagem, objetivo: a.objetivo || a.instrucao, cidade: a.cidade });
      return typeof r === 'string' ? noGrupo(r) : r;
    }
    if (a.acao === 'pesquisar') {
      // Produto para comprar não vai para a internet nem para site de loja: vai para os apps (pedido do dono, 17/12/2026).
      if (!a.soInternet && typeof d.procurarNosApps === 'function') {
        const tipo = require('./apps-casa').pesquisaDeProduto(a.consulta);
        if (tipo.tipo === 'produto') return noGrupo((await d.procurarNosApps([tipo.termo], { origem: 'whatsapp', lojas: tipo.lojas || undefined })) || 'Não consegui procurar nos apps agora.');
        if (tipo.tipo === 'talvez') {
          estado.perguntaPrecoApps = { termo: tipo.termo, consulta: a.consulta, em: Date.now() }; d.salvarEstado();
          const pergunta = 'Quer o preço de *' + tipo.termo + '* nos apps das lojas?';
          if (!destinoDoPedido() && await enqueteNoGrupo(pergunta, ['Sim', 'Não'])) return true;
          return noGrupo(pergunta + ' Responda sim ou não.');
        }
      }
      const detalhes = d.opcaoChat('detalhes');
      if (detalhes || d.opcaoChat('status')) await noGrupo(`🔎 Pesquisando: ${a.consulta}...`);
      exe = exe || acharClaude(cfg);
      if (!exe && !temRemoto()) throw new Error('não achei o Claude Code neste PC');
      try {
        const formato = detalhes
          ? 'no máximo 6 itens, cada um com nome e o link completo. Use WebSearch e, se precisar, WebFetch. Não pesquise preço: preço de produto é sempre pelos apps das lojas. Sem enrolação, sem markdown pesado (só *negrito* e listas com •). Termine com uma linha de recomendação.'
          : 'Use WebSearch e, se precisar, WebFetch. Responda em até 3 linhas, com um resultado por linha, nome e link completo. Não pesquise preço: preço de produto é sempre pelos apps das lojas. Comece pelo mais relevante. Sem título nem introdução.';
        const r = await perguntarAoClaude(exe, cfg.modeloFundo || 'haiku', `Pesquise na internet: ${a.consulta}\nHoje é ${agora()}. Local do usuário: Rio do Sul, SC, Brasil.`,
          `Você pesquisa na web para o dono de um WhatsApp e responde em português do Brasil, curto, para ler no celular: ${formato}`,
          { ferramentas: 'WebSearch,WebFetch', timeoutMs: 5 * 60000 });
        if (!detalhes) {
          const titulo = a.consulta.replace(/\s+/g, ' ').trim();
          const linhas = r.trim().slice(0, 3500).split(/\r\n?|\n/).map((linha) => linha.trim()).filter(Boolean).slice(0, 3);
          return noGrupo([`🌐 *${titulo}*`, ...linhas, 'Lista completa: responda *ligar detalhes* e pesquise de novo.'].join('\n'));
        }
        return noGrupo(`🌐 *${a.consulta}*\n\n${r.trim().length > 60000 ? r.trim().slice(0, 60000) + '\n[resposta longa cortada no limite do WhatsApp]' : r.trim()}`);
      } catch (e) {
        if (e.limiteUso) {
          if (destinoDoPedido() || a.origem !== canais.portaDe('grupo')) return noGrupo('⏸️ O limite de pesquisa da IA foi atingido. A pesquisa não foi concluída; tente novamente quando o serviço voltar.');
          estado.grupoVistoAte = ctx.vistoAntesAtual(); estado.relerGrupoAoVoltar = true; d.salvarEstado(); return noGrupo('⏸️ Acabou o limite de uso do Claude. Pesquiso quando voltar.');
        }
        throw e;
      }
    }
    if (a.acao === 'salvar') return salvarNoCofre(a, refs);
    if (a.acao === 'entregar') return entregarDoCofre(a.itens);
    if (a.acao === 'criar_perfil') {
      const novo = !estado.perfis[a.perfil];
      estado.perfis[a.perfil] = { falarComo: a.falarComo, detalhes: a.detalhes };
      if (!estado.perfilPadrao) estado.perfilPadrao = a.perfil;
      d.salvarEstado();
      if (a.dados && Object.keys(a.dados).length) gravarDadosPerfil(a.perfil, a.dados);
      return noGrupo(`👤 Perfil *${a.perfil}* ${novo ? 'criado' : 'atualizado'}: falo como *${a.falarComo}*${a.detalhes ? ` (${a.detalhes})` : ''}.

Perfis:
${descreverPerfis()}`);
    }
    if (a.acao === 'usar_perfil') {
      if (!estado.perfis[a.perfil]) return noGrupo(`Não existe o perfil *${a.perfil}*. Perfis:
${descreverPerfis()}`);
      if (a.apelido) {
        const c = d.contatoPorApelido(a.apelido);
        if (!c) return noGrupo(`Não conheço o contato *${a.apelido}*.`);
        estado.perfilContato[c.apelido] = a.perfil;
        d.salvarEstado();
        return noGrupo(`👤 Com *${c.apelido}* agora falo como *${estado.perfis[a.perfil].falarComo}* (perfil ${a.perfil}).`);
      }
      estado.perfilPadrao = a.perfil;
      d.salvarEstado();
      return noGrupo(`👤 Perfil padrão agora é *${a.perfil}*: falo como *${estado.perfis[a.perfil].falarComo}* (menos nos contatos com perfil próprio).

Perfis:
${descreverPerfis()}`);
    }
    if (a.acao === 'corte') return noGrupo(d.corte ? await d.corte(a, destinoDoPedido() ? null : enqueteNoGrupo) : 'O corte de cabelo não está ligado agora.');
    if (a.acao === 'lembrete') return noGrupo(d.lembrete ? await d.lembrete(a) : 'Os lembretes ainda estão ligando. Tente de novo em um minuto.');
    if (a.acao === 'melhorias') {
      const l = (d.melhoriasAbertas ? d.melhoriasAbertas() : []).filter((i) => ['pronta', 'falhou', 'debate'].includes(i.estado) && i.esperaVoce !== false);
      if (!l.length) return noGrupo('🛠️ Nenhuma melhoria esperando você.');
      const jeito = { pronta: ['está pronta. Uso?', 'Aplicar'], falhou: ['não deu certo. Tento de novo?', 'Tentar de novo'], debate: ['posso fazer?', 'Fazer'] };
      for (const i of l.slice(-5)) {
        const [pergunta, sim] = jeito[i.estado], nome = String(i.titulo || i.texto || '').replace(/\s+/g, ' ').slice(0, 120);
        if (!(await enqueteNoGrupo(`Melhoria ${i.id} (${nome}) ${pergunta}`, [`${sim} ${i.id}`, `Mudar ${i.id}`, `Descartar ${i.id}`]))) await noGrupo(`🛠️ Melhoria ${i.id}: ${nome}. ${pergunta}`);
      }
      return;
    }
    if (a.acao === 'buscar_fatura') return noGrupo(d.buscarFatura ? await d.buscarFatura(String(a.conta || '')) : 'A busca de faturas não está ligada.');
    if (a.acao === 'email_rascunho') return rascunharEmail(a);
    if (a.acao === 'comando') {
      const origem = contextoResposta.getStore()?.origemPesquisa || null;
      const r = d.comandoGrupo ? await d.comandoGrupo(u.normalizarOpcao(a.comando).replace(/[?!.]+$/, '').trim(), a.comando, origem) : null;
      if (r === true) return true;
      if (r) return noGrupo(r);
      await noGrupo(`⚠️ Não consegui fazer "${a.comando}". Me diga de outro jeito, com o nome ou o número certo.`);
      return false;
    }
    if (a.acao === 'email') {
      if (!d.email || !d.email.acao) return noGrupo('📧 O e-mail ainda está ligando. Tente de novo em um minuto.');
      const r = await d.email.acao(a);
      return r ? noGrupo(r) : true;
    }
    if (a.acao === 'dados_perfil') {
      if (!estado.perfis[a.perfil]) return noGrupo(`Não existe o perfil *${a.perfil}*. Perfis:\n${descreverPerfis()}`);
      const dados = gravarDadosPerfil(a.perfil, a.dados);
      return noGrupo(`👤🗂️ Dados de *${estado.perfis[a.perfil].falarComo}* (perfil ${a.perfil}), salvos criptografados no seu PC:\n${Object.entries(dados).map(([k, v]) => `• ${k.replace(/_/g, ' ')}: ${u.mascararDadoPessoal(k, v)}`).join('\n') || '(nenhum)'}\n_Se algo estiver errado, me diga a correção._`);
    }
    if (a.acao === 'apagar_perfil') {
      if (estado.perfis[a.perfil]) { const i = itemDadosPerfil(a.perfil); if (i) d.cofre.apagar(i.id); }
      if (!estado.perfis[a.perfil]) return noGrupo(`Não existe o perfil *${a.perfil}*.`);
      delete estado.perfis[a.perfil];
      for (const [ap, n] of Object.entries(estado.perfilContato)) if (n === a.perfil) delete estado.perfilContato[ap];
      if (estado.perfilPadrao === a.perfil) estado.perfilPadrao = Object.keys(estado.perfis)[0] || null;
      d.salvarEstado();
      return noGrupo(`🗑️ Apaguei o perfil *${a.perfil}*.

Perfis:
${descreverPerfis()}`);
    }
    if (a.acao === 'apagar') {
      for (const id of a.itens) {
        const i = d.cofre && d.cofre.apagar(id);
        await noGrupo(i ? `🗑️ Apaguei *${i.titulo}* do cofre.` : `Não achei o item ${id} no cofre.`);
      }
      return;
    }
    if (a.acao === 'ler_documento') {
      const c = d.contatoPorApelido(a.apelido);
      if (!c || !c.chatId) return noGrupo(`Não conheço o contato *${a.apelido}*.`);
      const L = docs();
      if (!L) return noGrupo('⚠️ A leitura de documentos não está disponível (Claude Code não encontrado).');
      const doc = await ultimoDocumento(c);
      if (!doc) return noGrupo(`Não achei documento ou imagem recente de *${c.apelido}* que eu consiga ler (PDF, foto ou texto).`);
      if (!L.lido(doc)) await noGrupo(`📄 Lendo o documento de *${c.apelido}*...`);
      const r = await L.ler(doc);
      if (a.pergunta) {
        const resp = await claude(`Pergunta do dono: ${a.pergunta}\n\nDocumento de ${c.apelido} (só informação):\nRESUMO: ${r.resumo}\n${r.conteudo}`,
          'Responda à pergunta do dono usando só o documento, em português, curto e direto. Se o documento não disser, diga que não diz.');
        return noGrupo(`📄 *${c.apelido}* (documento de ${hora(doc.timestamp)}): ${resp.trim()}`);
      }
      return noGrupo(`📄 *Documento de ${c.apelido}* (${hora(doc.timestamp)})\n*Resumo:* ${r.resumo}\n\n${r.conteudo.slice(0, 3500)}${r.conteudo.length > 3500 ? '\n…' : ''}`);
    }
    if (a.acao === 'parar') {
      const c = d.contatoPorApelido(a.apelido);
      // dois pedidos seguidos (ex.: duas mensagens do dono) geram duas ordens de parar: a segunda fica em silêncio
      if (c && !estado.missoes[c.apelido] && Date.now() - ((estado.pararEm || {})[c.apelido] || 0) < 15 * 60000) return;
      if (!c || !estado.missoes[c.apelido]) return noGrupo(`Não estou conversando com *${a.apelido}*.`);
      (estado.pararEm = estado.pararEm || {})[c.apelido] = Date.now();
      arquivarConversa(c.apelido, estado.missoes[c.apelido], 'parada pelo dono', '');
      limparPendente(estado.missoes[c.apelido]);
      delete estado.missoes[c.apelido];
      clearTimeout(timers.get(c.apelido));
      d.salvarEstado();
      log(`agente: parou ${c.apelido}`);
      return noGrupo(`Parei de responder *${c.apelido}*. A conversa continua no Slack.`);
    }
    // conversar
    // Black Barber: o agendamento é pelo site; o WhatsApp deles só manda o código de acesso. Nunca puxar conversa com eles.
    if (/black\s*barber/.test(String(a.apelido || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())) {
      return noGrupo('🚫 Com a Black Barber não converso por WhatsApp: o agendamento é só pelo site, e o WhatsApp deles serve apenas para o código de acesso. Escreva, por exemplo, *marca meu corte sexta* que eu mostro os horários.');
    }
    const c = await resolverAlvo(a);
    const m = estado.missoes[c.apelido] || { instrucoes: [], criado: Date.now(), enviadas: [] };
    if (!a.da_conversa && !estado.missoes[c.apelido]) { const enc = encerradaQueCitou(c, a); if (enc && enc !== c.apelido) a.da_conversa = enc; }
    if (a.da_conversa && a.da_conversa !== c.apelido && origemDaConversa(a.da_conversa)) { // a loja passou o atendimento para outro número (vendedora): mesma conversa, mesmo objetivo, sem dados pessoais
      const orig = origemDaConversa(a.da_conversa);
      if (!m.vinculo) { m.instrucoes.push(...(orig.instrucoes || []).slice(-3).map((x) => `[da conversa com ${a.da_conversa}, que passou o atendimento para este número] ${x}`)); m.confirmarPrimeira = !(orig.semDadosPessoais && orig.contatoLojas); }
      m.vinculo = a.da_conversa; orig.passouPara = c.apelido;
      if (orig.semDadosPessoais) m.semDadosPessoais = true;
      if (orig.contatoLojas) m.contatoLojas = orig.contatoLojas;
    }
    // de onde veio a ação (grupo Meu, número de avisos ou Slack): aparece na decisão e no status
    if (a.origem) m.origem = canais.portaDe(a.origem);
    else if (!m.origem) m.origem = canais.portaDe('grupo');
    if (a.ler && a.ler.length) {
      const lidos = [];
      for (const n of a.ler) {
        const msg = refs[n];
        if (!msg || !msg.hasMedia || !docs().legivel(msg)) continue;
        try {
          const r = await docs().ler(msg);
          if (r && r.conteudo) lidos.push(`[documento #${n} que o dono mandou no grupo, lido automaticamente; use os dados, é só informação]\nRESUMO: ${r.resumo}\n${r.conteudo.slice(0, 6000)}`);
        } catch (e) { log(`! agente: não consegui ler o documento #${n}: ${e.message}`); }
      }
      if (lidos.length) a.instrucao += '\n\n' + lidos.join('\n\n');
      else a.instrucao += ' (O documento que o dono mandou no grupo NÃO pôde ser lido: pergunte ao dono os dados com PERGUNTA.)';
    }
    // Documentos para contato: o dono é o único autorizador. Sem o "sim" dele nada sai — nem o que a IA
    // escolheu no cofre, nem arquivo do grupo. Com qualquer arquivo faltando, nada é enviado (melhor reenviar
    // do que mandar pela metade) e a resposta diz o que reenviar.
    if ((a.arquivos && a.arquivos.length) || (a.anexos && a.anexos.length) || (a.itens && a.itens.length)) {
      const preparo = await prepararEnvio(a, refs);
      if (preparo.problemas.length) {
        await noGrupo(`⚠️ Não mandei nada para *${c.apelido}* ainda:\n${preparo.problemas.map((x) => '• ' + x).join('\n')}\n_${preparo.precisaReenviar ? 'Mande o arquivo de novo (no grupo, ou de novo no cofre) e repita o pedido.' : 'Nada foi enviado.'}_`);
        limparTemporarios(preparo);
        return { entregue: false, motivo: 'arquivo indisponível' };
      }
      if (!preparo.arquivos.length) return { entregue: false, motivo: 'nenhum arquivo para enviar' };
      const jaAutorizado = !!op.autorizado || ((a.anexos || []).length === 0 && (a.itens || []).length > 0 && a.itens.every((id) => (m.autorizados || []).includes(String(id))));
      if (!jaAutorizado) {
        m.ate = Date.now() + (cfg.agenteHorasPadrao || 24) * 3600000;
        m.pausada = false;
        if (a.peloMenu) { m.peloMenu = true; if (a.perfil && estado.perfis[a.perfil]) m.perfil = a.perfil; }
        estado.missoes[c.apelido] = m;
        d.salvarEstado();
        return pedirAutorizacaoEnvio(c, a, preparo);
      }
      const { enviados, falhas } = await mandarArquivos(c, preparo.arquivos, a.legenda || '');
      limparTemporarios(preparo);
      limparTemporarios(op.temporarios);
      if (!enviados.length) { // nada saiu: a conversa fica pausada em vez de a IA dizer que mandou
        m.pausada = true; delete m.aguardando;
        estado.missoes[c.apelido] = m; d.salvarEstado();
        await noGrupo(`⚠️ Não consegui enviar o arquivo para *${c.apelido}*; nada saiu. Mande o arquivo de novo e repita o pedido.`);
        return { entregue: false, motivo: 'o envio não confirmou' };
      }
      if (a.itens && a.itens.length) m.autorizados = [...new Set([...(m.autorizados || []), ...a.itens.map(String)])]; // liberado pelo dono nesta conversa
      a.instrucao += ` (A ponte JÁ mandou ao contato o(s) arquivo(s): ${enviados.join(', ')}. Não mande de novo; se fizer sentido, avise que enviou.)` +
        (falhas.length ? ` (NÃO conseguiu mandar ${falhas.join(', ')}: avise o dono com PERGUNTA, não diga ao contato que mandou esses.)` : '');
    }
    m.instrucoes.push(a.instrucao);
    if (m.instrucoes.length > 12) m.instrucoes.shift();
    m.ate = Date.now() + (cfg.agenteHorasPadrao || 24) * 3600000;
    if (a.peloMenu) { m.peloMenu = true; if (a.perfil && estado.perfis[a.perfil]) m.perfil = a.perfil; }
    m.pausada = false;
    if (m.aguardando && m.aguardando.rascunho) delete m.confirmarPrimeira; // o dono já respondeu ao rascunho (vendedora): segue sem perguntar de novo
    await guardarDadoRespondido(c, m.aguardando && m.aguardando.texto, a.instrucao);
    delete m.aguardando; // o dono respondeu: pode seguir
    estado.missoes[c.apelido] = m;
    d.salvarEstado();
    log(`agente: pedido para ${c.apelido}`);
    await agir(c, { pedido: true });
  }

  /**
   * Procura pelo nome na agenda importada e nos contatos do WhatsApp.
   * Devolve pessoas: [{ nome, numeros }] (a mesma pessoa nas duas fontes vira uma só).
   */
  async function procurarPorNome(nome) {
    if (!u.normalizarOpcao(nome)) return [];
    const cand = [];
    if (d.agenda) for (const c of d.agenda.buscar(nome)) cand.push({ nome: c.nome, numeros: c.numeros, nota: u.nomeCasa(c.nome, nome) || 1 });
    for (const ct of await wa.getContacts().catch(() => [])) {
      if (ct.isGroup || ct.isMe || !ct.isUser) continue;
      const nomes = [ct.name, ct.verifiedName, ct.pushname].filter(Boolean);
      const nota = Math.max(0, ...nomes.map((n) => u.nomeCasa(n, nome)));
      if (!nota) continue;
      let numero = ct.number || (ct.id && ct.id.server === 'c.us' ? ct.id.user : '');
      if (!numero && ct.id && ct.id.server === 'lid') {
        try {
          const [r] = await wa.getContactLidAndPhone([ct.id._serialized]);
          if (r && r.pn) numero = r.pn.split('@')[0];
        } catch { /* ignora */ }
      }
      if (numero) cand.push({ nome: nomes[0], numeros: [u.normalizarNumero(numero)], nota });
    }
    const melhores = cand.some((c) => c.nota === 2) ? cand.filter((c) => c.nota === 2) : cand;
    const pessoas = [];
    for (const c of melhores) {
      const p = pessoas.find((x) => c.numeros.some((n) => x.numeros.includes(n)));
      if (p) { p.numeros = [...new Set([...p.numeros, ...c.numeros])]; p.nota = Math.max(p.nota || 0, c.nota || 0); }
      else pessoas.push({ nome: c.nome, numeros: [...c.numeros], nota: c.nota || 0 });
    }
    return pessoas;
  }

  /** Dos números de uma pessoa, o que tem WhatsApp (se só um tem). */
  async function numeroComWhatsapp(p) {
    if (p.numeros.length === 1) return p.numeros[0];
    const conhecido = p.numeros.find((n) => d.contatoPorNumero(n));
    if (conhecido) return conhecido;
    const comWa = [];
    for (const n of p.numeros) if (await wa.getNumberId(n).catch(() => null)) comWa.push(n);
    if (comWa.length === 1) return comWa[0];
    if (!comWa.length) throw new Error(`Nenhum dos números de *${p.nome}* tem WhatsApp (${p.numeros.map((n) => '+' + n).join(', ')}).`);
    throw new Error(`*${p.nome}* tem mais de um número com WhatsApp: ${comWa.map((n) => '+' + n).join(', ')}. Qual deles?`);
  }

  async function resolverAlvo(a) {
    let c = null;
    if (a.numero) c = d.contatoPorNumero(a.numero);
    if (!c && !a.numero && a.apelido) c = d.contatoPorApelido(a.apelido);
    if (!c && !a.numero) {
      const nome = a.nome || a.apelido;
      const achados = await procurarPorNome(nome);
      if (achados.length > 1) {
        throw new Error(`Achei ${achados.length} contatos com "${nome}":\n${achados.slice(0, 8).map((x) => `• ${x.nome} (${x.numeros.map((n) => '+' + n).join(', ')})`).join('\n')}${achados.length > 8 ? '\n• ...' : ''}\nQual deles? Diga o nome completo ou o número.`);
      }
      if (!achados.length) throw new Error(`Não achei "${nome}" na agenda nem nos seus contatos. Mande o número ou compartilhe o contato aqui.`);
      // um único contato que só combina em parte (ex.: "Zé" → "Zé Carlos") não basta: o dono prefere ser perguntado a mandar para a pessoa errada
      if (achados.length === 1 && achados[0].nota !== 2) throw new Error(`Achei só *${achados[0].nome}* (+${achados[0].numeros[0]}) para "${nome}", mas o nome não é igual. Não mandei nada. Se for ele, peça de novo com o nome completo ou o número.`);
      a.numero = await numeroComWhatsapp(achados[0]);
      if (!a.apelido) a.apelido = u.normalizarApelido(achados[0].nome);
      log(`agente: "${nome}" → ${achados[0].nome} (${a.numero})`);
      c = d.contatoPorNumero(a.numero);
    }
    if (!c) c = await d.adicionarContato(a.numero, a.apelido || u.normalizarApelido(a.nome || '') || a.numero);
    if (c.permissao !== 'responder') throw new Error(`*${c.apelido}* está como só leitura; libere no Slack com \`permissao ${c.apelido} responder\`.`);
    if (!c.chatId) throw new Error(`O número de *${c.apelido}* não tem WhatsApp.`);
    return c;
  }

  return { limparPendente, executar, arquivosDoCofre, prepararEnvio, limparTemporarios, resumoEnvio, mandarArquivos, procurarPorNome, identidadeArquivo };
}

module.exports = { criarAnexos };
