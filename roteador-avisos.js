'use strict';
// T-0232/R2 — Roteador de entrada do número de avisos (balcão).
// A tabela ROTAS é a fonte da verdade da ordem das rotas do receberAviso: predicado puro (quando)
// + execução nomeada (executar). Nada aqui fala com WhatsApp, IA ou disco — tudo chega injetado em
// deps. As funções de execução são cópias fiéis das ramificações antigas do ponte.js; a R1 garante
// a ordem com os testes golden (teste-t0232.js).
const u = require('./util');
const { COM_ARQUIVO, nomeDoTipo, pedidoSemArquivo } = require('./anexo-livre');

// Tipos sem arquivo e sem legenda de mídia que o "Claude primeiro" de texto não engole.
const FALA_DIRETA = new Set(['chat', 'ptt', 'audio', 'vcard', 'multi_vcard']);
const RECONFIRMA_POR_VOZ = /^(?:confirmar|autorizar|(?:retomar|cancelar) pedido|cancelar operacao|cancelar agendamento)\b/;
const LEGENDA_NOTA = /^(nota|cupom|nf|nfce|recibo)\b/;
const LEGENDA_AMAZON = /\bamazon\b|\bcarrinho\b|parecid|semelhante|similar/;
const LEGENDA_PRODUTO = /^(mercado|produto|mais barato|vigia|achei)\b/;
const LEGENDA_REFEICAO = /^(comi|calorias?|kcal)\b/;
const COMI_EXATO = /^comi\s/i;
const REFEICAO_TEXTO = /^comi\s+.{3,}/i;
const REFEICAO_PARECIDA = /^(comi|calorias?|kcal|almocei|jantei|lanchei|bebi|tomei (um |uma )?(cafe|suco|leite|vitamina)|(no |de )?(almoco|jantar|janta|cafe da manha|lanche)\b)/;
const EMAIL_AVISO = /^\s*me avis.*\be[- ]?mail/i;
const SEM_LEGENDA_ARQUIVO = '📎 Arquivo recebido. Reenvie com a legenda *ler*, *resumir*, *investigar [assunto]*, *guardar [título]* ou *nota*.';
const SEM_LEGENDA_SEM_OPCOES = '📎 Arquivo recebido. Envie no grupo *Meu* para leitura ou reenvie aqui com a legenda *nota* para lançar uma nota fiscal.';

/** Sondas padrão: devolvem nulo (classificação só com o que é visível na própria mensagem).
 *  A de legenda direta usa o extrator puro de anexos-diretos; as demais esperam injeção (deps). */
const SONDAS_PADRAO = {
  receberContatos: () => null, anexosDireto: (corpo) => require('./anexos-diretos').interpretarLegenda(corpo), temAmazonDaFoto: () => true,
  referencia: () => null, retomarAnexoDireto: () => null, comandoPedidoDireto: () => null,
  respostaDoNumero: () => null, confirmacaoDigitada: () => null, confirmacaoDireta: () => null,
  menuTexto: () => null, pesquisa: () => null, agendamento: () => null, consultaPeriodo: () => null,
  consultaBanco: () => null, emailAviso: () => null, lembreteNatural: () => null,
  compra: () => null, cadeia: () => null,
};

/** Contexto de decisão: flags de configuração/módulos + sondas. Ver SONDAS_PADRAO para as funções. */
const contexto = (parcial = {}) => ({
  autorizado: true, gravavel: true, temAgente: true, temMenu: true, temEmail: true,
  claudePrimeiro: false, operacoesAtivas: true, ...parcial,
  sondas: { ...SONDAS_PADRAO, ...(parcial.sondas || {}) },
});

const corpoDe = (msg) => String((msg && msg.body) || '').trim();
const tipoDe = (msg) => String((msg && msg.type) || '');
const legDe = (msg) => u.normalizarOpcao(corpoDe(msg));

// ---------------------------------------------------------------------------
// Execução das rotas: cópias fiéis das ramificações do receberAviso, com as
// dependências chegando em c.deps. Cada função devolve o mesmo retorno de antes
// (texto, objeto de resposta ou null).
// ---------------------------------------------------------------------------

/** Funções auxiliares do fluxo de mídia, montadas por mensagem em montarContexto. */
function montarAuxiliares(msg, c) {
  const corpo = corpoDe(msg), id = (msg.id && msg.id._serialized) || null;
  const usarAnexo = (uso, texto, m, autorizado) => uso === 'nota' ? c.deps.registrarNota(m, texto, autorizado)
      : uso === 'produto' ? c.deps.registrarFoto(m, texto, autorizado)
      : uso === 'refeicao' ? c.deps.registrarFotoRefeicao(m, texto, autorizado)
      // Amazon: vale a legenda do dono (só ela decide "carrinho"); nunca finaliza compra
      : uso === 'amazon' && c.deps.amazonDaFoto ? c.deps.amazonDaFoto(m, corpo, c.deps.responderDireto.origemPesquisa || 'meu:foto', autorizado)
      : 'Essa função não está disponível agora. Nada foi feito com o arquivo.';
  const midia = (tipo, executar) => {
    if (!c.temAgente) return 'Ainda estou iniciando. Reenvie o arquivo daqui a pouco.';
    c.deps.tarefaDireta(c.deps.responderDireto, tipo, id, async (responder) => {
      const r = await executar(responder);
      if (!responder.autorizado()) return { situacao: 'interrompido' };
      const retorno = typeof r === 'object' ? r?.texto : r;
      if (typeof retorno === 'string' && !await responder(retorno)) return { situacao: 'parcial' };
      if (r?.depois) await r.depois();
      return r;
    }).catch(async () => {
      await c.deps.responderDireto('Não consegui confirmar o processamento. Consulte *pedidos whatsapp* antes de repetir.').catch(() => {});
    });
    return null;
  };
  const anotar = (r) => { c.deps.acompanhar(r); return r; };
  return { corpo, id, usarAnexo, midia, anotar };
}

/** Monta o contexto completo de execução: decisão + auxiliares + corpo/legenda/texto. */
function montarContexto(msg, parcial) {
  const c = contexto(parcial);
  const a = montarAuxiliares(msg, c);
  return Object.assign(c, a, { texto: a.corpo, leg: legDe(msg) });
}

const EXECUTORES = {
  'sem-autorizacao': async () => null,
  'armazenamento-indisponivel': async () => 'Os pedidos estão pausados porque o armazenamento está indisponível. Confira o painel.',
  'contato': async (msg, c) => {
    const contatos = await c.sondas.receberContatos(msg); // mesma chamada já feita pela rota (cache por mensagem)
    if (contatos && contatos.jaRespondido) return null; // já respondido (ex.: cartão de loja incluído na seleção)
    if (contatos) return contatos;
    if (tipoDe(msg) !== 'document') return '📇 Não consegui ler o número desse contato.';
    return undefined; // document sem contatos: segue o fluxo normal (mesma continuação de antes)
  },
  'encaminhado': async () => 'Recebi o encaminhamento. Para pedir uma ação, escreva o pedido em uma nova mensagem e cite o encaminhamento como referência.',
  'anexo-livre': async (msg, c) => {
    c.deps.receberAnexoLivre(msg, c.deps.responderDireto, c.usarAnexo).catch(async () => {
      await c.deps.responderDireto('Não consegui concluir o tratamento do arquivo. Confira *pedidos whatsapp* antes de repetir.').catch(() => {});
    });
    return null;
  },
  'tipo-sem-texto': async (msg, c) => {
    c.deps.pedidoLivre(pedidoSemArquivo(msg), c.deps.responderDireto, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.arquivo, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.autorizado, null, (msg.id && msg.id._serialized) || null).catch(async () => {
      await c.deps.responderDireto('⚠️ Recebi sua ' + nomeDoTipo(msg.type) + ', mas não consegui processar. Tente de novo ou escreva o pedido.').catch(() => {});
    });
    return null;
  },
  'legenda-direta': async (msg, c) => {
    const pedido = require('./anexos-diretos').interpretarLegenda(c.corpo);
    if (pedido) {
      c.deps.receberArquivoDireto(msg, pedido, c.deps.responderDireto, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.autorizado).catch(async () => {
        await c.deps.responderDireto('Não consegui concluir o tratamento do arquivo. Confira *pedidos whatsapp* antes de repetir.').catch(() => {});
      });
      return null;
    }
    return undefined;
  },
  'nota': async (msg, c) => {
    const legenda = c.corpo.replace(/^(nota|cupom|nf|nfce|recibo)\s*/i, '').trim();
    return c.midia('nota', (r) => c.deps.registrarNota(msg, legenda, r.autorizado));
  },
  'amazon-foto': async (msg, c) => c.midia('produto', (r) => c.deps.amazonDaFoto(msg, c.corpo, c.deps.responderDireto.origemPesquisa || 'meu:foto', r.autorizado)),
  'produto-foto': async (msg, c) => {
    const legenda = c.corpo.replace(/^(mercado|produto|mais barato|vigia|achei)\s*/i, '').trim();
    return c.midia('produto', (r) => c.deps.registrarFoto(msg, legenda, r.autorizado));
  },
  'refeicao-foto': async (msg, c) => {
    const legenda = c.corpo.replace(/^(comi|calorias?|kcal)\s*/i, '').trim();
    return c.midia('refeicao', (r) => c.deps.registrarFotoRefeicao(msg, legenda, r.autorizado));
  },
  'foto-sem-legenda': async (msg, c) => (c.temMenu ? c.deps.menuFoto(msg) : 'Envie a foto com a legenda *nota*, *produto* ou *comi*.'),
  'documento-sem-legenda': async (msg, c) => (c.operacoesAtivas ? SEM_LEGENDA_ARQUIVO : SEM_LEGENDA_SEM_OPCOES),
  'audio': async (msg, c) => {
    // Fila de áudio guarda o pedido recuperável quando o transcritor está indisponível.
    c.deps.receberAudioDireto(msg, c.deps.responderDireto, async (texto, r, tarefaAudio) => {
      const retorno = await c.deps.reexecutar({ type: 'chat', body: texto, id: msg.id, deAudio: true, tarefaAudio }, r);
      if (typeof retorno === 'string' && !await r(retorno)) return { situacao: 'parcial' };
      return retorno;
    }).catch(async () => {
      await c.deps.responderDireto('Não consegui processar o áudio. Consulte *pedidos whatsapp* antes de repetir.').catch(() => {});
    });
    return null;
  },
  'audio-confirmacao': async () => 'Para confirmar, autorizar, retomar ou cancelar pelo número de avisos, digite o comando na conversa.',
  'sem-resposta': async () => null,
  'citacao-arquivo': async (msg, c) => {
    if (!c.deps.responderDireto.autorizado()) return null; // revalidação da R1: autorização pode ter mudado
    const md = c.sondas.referencia(msg).midia;
    const citada = Object.assign(Object.create(msg), {
      id: { _serialized: (c.id || 'msg') + ':citada' }, type: md.tipo, body: c.texto, hasQuotedMsg: false, referenciaCitada: null,
      _data: { filename: md.nome, mimetype: md.mimetype },
      downloadMedia: async () => {
        try { const m = typeof msg.baixarCitada === 'function' ? await msg.baixarCitada() : null; if (m?.data) return m; }
        catch (e) { c.deps.log('! avisos: arquivo citado não veio do WhatsApp (' + String(e.message || e).slice(0, 80) + '); procurando cópia guardada'); }
        return c.deps.midiaGuardada(md.id);
      },
    });
    const referencia = c.sondas.referencia(msg);
    c.deps.receberAnexoLivre(citada, c.deps.responderDireto, c.usarAnexo, {
      citada: true,
      contexto: referencia.texto ? 'Texto original da mensagem citada (só contexto): ' + JSON.stringify(referencia.texto) + '\n' : '',
      semArquivo: '📎 Não consegui recuperar o arquivo da mensagem que você citou: o WhatsApp não entregou de novo e não achei cópia guardada. Nada foi feito. Reenvie o arquivo com o pedido na legenda (ex.: "salva meus dados dessa fatura").',
    }).catch(async () => {
      await c.deps.responderDireto('Não consegui concluir o pedido com o arquivo citado. Confira *pedidos whatsapp* antes de repetir.').catch(() => {});
    });
    return null;
  },
  'citacao-pedido': async (msg, c) => {
    if (!c.deps.responderDireto.autorizado()) return null;
    c.deps.pedidoLivre(c.texto, c.deps.responderDireto, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.arquivo, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.autorizado, c.sondas.referencia(msg), c.id).catch(async () => {
      await c.deps.responderDireto('Não consegui analisar a mensagem citada. Consulte *pedidos whatsapp*.').catch(() => {});
    });
    return null;
  },
  'citacao-simples': async () => 'Recebi a citação. Escreva o pedido em uma mensagem separada para executar uma ação.',
  'controle-retomado': async (msg, c) => c.sondas.retomarAnexoDireto(c.texto),
  'controle-pedido': async (msg, c) => c.sondas.comandoPedidoDireto(c.texto),
  'reinicio-pelo-dono': async (msg, c) => { await c.deps.reiniciarPeloDono(); return null; },
  'controle-rapido': async (msg, c) => {
    const rr = await c.deps.comandoGrupoTeste(c.sondas.respostaDoNumero(c.texto), c.deps.responderDireto.origemPesquisa);
    return rr && rr !== true ? c.anotar(rr) : null;
  },
  'confirmacao-digitada': async (msg, c) => c.sondas.confirmacaoDigitada(c.texto),
  'confirmacao': async (msg, c) => c.sondas.confirmacaoDireta(c.texto),
  'menu-ia': async (msg, c) => c.anotar(await c.sondas.menuTexto(c.texto)),
  'audio-tarefa': async (msg, c) => c.deps.interpretarAudioNaTarefa(c.texto, c.deps.responderDireto, msg.tarefaAudio, !c.operacoesAtivas),
  'ia-primeiro': async (msg, c) => {
    const responder = async (t, opcoes) => {
      const entregue = await c.deps.responderDireto(c.anotar(t), opcoes);
      if (!entregue) c.deps.log('! avisos: resposta direta não confirmada; não mudei de canal');
      return entregue;
    };
    if (typeof c.deps.responderDireto.enquete === 'function') responder.enquete = c.deps.responderDireto.enquete;
    c.deps.pedidoLivre(c.texto, responder, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.arquivo, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.autorizado, null, c.id).catch(async () => {
      c.deps.log('! avisos: falha no pedido livre');
      await c.deps.responderDireto('⚠️ Não consegui concluir seu pedido. Confira o status antes de repetir, para evitar ações duplicadas.').catch(() => {});
    });
    return null;
  },
  'pesquisa': async (msg, c) => c.sondas.pesquisa(c.texto),
  'agenda': async (msg, c) => c.sondas.agendamento(c.texto),
  'consulta-periodo': async (msg, c) => {
    await c.deps.responderDireto(c.sondas.consultaPeriodo(c.texto), { breve: true });
    return null;
  },
  'consulta-banco': async (msg, c) => {
    c.deps.receberConsultaBancaria(c.sondas.consultaBanco(c.texto), c.id, c.deps.responderDireto, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.autorizado);
    return null;
  },
  'email-aviso': async (msg, c) => (await c.sondas.emailAviso(c.texto)) || undefined,
  'lembrete-natural': async (msg, c) => c.sondas.lembreteNatural(c.texto),
  'menu-texto': async (msg, c) => c.anotar(await c.sondas.menuTexto(c.texto)),
  'refeicao-texto': async (msg, c) => c.midia('refeicao', (r) => c.deps.registrarTextoRefeicao(c.texto.replace(/^comi\s+/i, ''), r.autorizado)),
  'compras': async (msg, c) => c.sondas.compra(c.texto),
  'cadeia-propria': async () => null, // o comando já respondeu por conta própria
  'cadeia': async (msg, c) => c.anotar(c.sondas.cadeia(c.texto)),
  'voz-livre': async (msg, c) => c.deps.interpretarAudioNaTarefa(c.texto, c.deps.responderDireto, msg.tarefaAudio, !c.operacoesAtivas),
  'balcao-ia': async (msg, c) => {
    // Resposta solicitada não é notificação: não entra no lote do minuto, não depende da
    // preferência "resumos" e nunca é desviada ao grupo.
    const responder = async (t, opcoes) => {
      const entregue = await c.deps.responderDireto(c.anotar(t), opcoes);
      if (!entregue) c.deps.log('! avisos: resposta direta não confirmada; não mudei de canal');
      return entregue;
    };
    if (typeof c.deps.responderDireto.enquete === 'function') responder.enquete = c.deps.responderDireto.enquete;
    c.deps.pedidoLivre(c.texto, responder, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.arquivo, c.deps.responderDireto.origemPesquisa, c.deps.responderDireto.autorizado, null, c.id).catch(async () => {
      c.deps.log('! avisos: falha no pedido livre');
      await c.deps.responderDireto('⚠️ Não consegui concluir seu pedido. Confira o status antes de repetir, para evitar ações duplicadas.').catch(() => {});
    });
    return null;
  },
  'nao-entendi': async (msg, c) => c.anotar(c.temMenu ? await c.deps.menuNaoEntendi(c.texto) : '🤔 Não entendi. Mande *ajuda* para ver o que posso fazer, ou tente de novo em um minuto.'),
  'refeicao-final': async (msg, c) => c.midia('refeicao', (r) => c.deps.registrarTextoRefeicao(c.texto.replace(/^(comi|calorias?)\s+/i, ''), r.autorizado)),
};

/**
 * Tabela ordenada de rotas: { rota, quando(msg, ctx) } avaliada de cima para baixo; a primeira
 * verdadeira vence — igual às linhas do receberAviso original. Sondas só são chamadas quando a
 * rota é alcançada (mesma preguiça do código original) e, no caminho de executar, ficam em cache.
 */
const ROTAS = [
  { rota: 'sem-autorizacao', quando: (m, c) => !c.autorizado },
  { rota: 'armazenamento-indisponivel', quando: (m, c) => !c.gravavel },
  // vcard/multi_vcard sempre passam pelo leitor de contatos; document só quando ele devolve algo
  { rota: 'contato', quando: (m, c) => {
    if (!c.temAgente || !['vcard', 'multi_vcard', 'document'].includes(tipoDe(m))) return false;
    const r = c.sondas.receberContatos(m);
    return !!r || tipoDe(m) !== 'document';
  } },
  { rota: 'encaminhado', quando: (m) => !!(m && (m.isForwarded || (m._data && m._data.isForwarded))) },
  { rota: 'anexo-livre', quando: (m, c) => c.claudePrimeiro && COM_ARQUIVO.has(tipoDe(m)) },
  { rota: 'tipo-sem-texto', quando: (m, c) => c.claudePrimeiro && !FALA_DIRETA.has(tipoDe(m)) },
  { rota: 'legenda-direta', quando: (m, c) => c.operacoesAtivas && c.temAgente && ['image', 'document'].includes(tipoDe(m)) && !!c.sondas.anexosDireto(corpoDe(m)) },
  { rota: 'nota', quando: (m, c) => ['image', 'document'].includes(tipoDe(m)) && LEGENDA_NOTA.test(legDe(m)) },
  { rota: 'amazon-foto', quando: (m, c) => tipoDe(m) === 'image' && !LEGENDA_REFEICAO.test(legDe(m))
      && LEGENDA_AMAZON.test(legDe(m)) && !!c.sondas.temAmazonDaFoto() },
  { rota: 'produto-foto', quando: (m, c) => tipoDe(m) === 'image' && LEGENDA_PRODUTO.test(legDe(m)) },
  { rota: 'refeicao-foto', quando: (m, c) => tipoDe(m) === 'image' && LEGENDA_REFEICAO.test(legDe(m)) },
  { rota: 'foto-sem-legenda', quando: (m) => tipoDe(m) === 'image' },
  { rota: 'documento-sem-legenda', quando: (m) => tipoDe(m) === 'document' },
  { rota: 'audio', quando: (m) => ['ptt', 'audio'].includes(tipoDe(m)) },
  { rota: 'audio-confirmacao', quando: (m, c) => !!(m && m.deAudio) && RECONFIRMA_POR_VOZ.test(legDe(m)) },
  { rota: 'sem-resposta', quando: (m, c) => !corpoDe(m) || !c.autorizado },
  { rota: 'citacao-arquivo', quando: (m, c) => {
    const r = c.sondas.referencia(m);
    return !!(r && r.conversaDireta && r.midia && c.claudePrimeiro);
  } },
  { rota: 'citacao-pedido', quando: (m, c) => !!c.sondas.referencia(m) },
  { rota: 'citacao-simples', quando: (m) => !!(m && m.hasQuotedMsg) },
  { rota: 'controle-retomado', quando: (m, c) => c.temAgente && !!c.sondas.retomarAnexoDireto(corpoDe(m)) },
  { rota: 'controle-pedido', quando: (m, c) => c.temAgente && !!c.sondas.comandoPedidoDireto(corpoDe(m)) },
  { rota: 'reinicio-pelo-dono', quando: (m, c) => c.temAgente && c.sondas.respostaDoNumero(corpoDe(m)) === 'reinicia' },
  { rota: 'controle-rapido', quando: (m, c) => c.temAgente && !!c.sondas.respostaDoNumero(corpoDe(m)) },
  { rota: 'confirmacao-digitada', quando: (m, c) => !!c.sondas.confirmacaoDigitada(corpoDe(m)) },
  { rota: 'confirmacao', quando: (m, c) => c.operacoesAtivas && c.temAgente && !!c.sondas.confirmacaoDireta(corpoDe(m)) },
  // bloco "Claude primeiro para texto": o menu tem a palavra antes do pedido livre; "comi ..." não entra
  { rota: 'menu-ia', quando: (m, c) => c.operacoesAtivas && c.temAgente && c.claudePrimeiro && !COMI_EXATO.test(corpoDe(m)) && !!c.sondas.menuTexto(corpoDe(m)) },
  { rota: 'audio-tarefa', quando: (m, c) => c.operacoesAtivas && c.temAgente && c.claudePrimeiro && !COMI_EXATO.test(corpoDe(m)) && !!(m && m.deAudio && m.tarefaAudio) },
  { rota: 'ia-primeiro', quando: (m, c) => c.operacoesAtivas && c.temAgente && c.claudePrimeiro && !COMI_EXATO.test(corpoDe(m)) },
  { rota: 'pesquisa', quando: (m, c) => c.operacoesAtivas && c.temAgente && !!c.sondas.pesquisa(corpoDe(m)) },
  { rota: 'agenda', quando: (m, c) => !!c.sondas.agendamento(corpoDe(m)) },
  { rota: 'consulta-periodo', quando: (m, c) => !!c.sondas.consultaPeriodo(corpoDe(m)) },
  { rota: 'consulta-banco', quando: (m, c) => !!c.sondas.consultaBanco(corpoDe(m)) },
  { rota: 'email-aviso', quando: (m, c) => c.temEmail && EMAIL_AVISO.test(corpoDe(m)) && !!c.sondas.emailAviso(corpoDe(m)) },
  { rota: 'lembrete-natural', quando: (m, c) => !!c.sondas.lembreteNatural(corpoDe(m)) },
  { rota: 'menu-texto', quando: (m, c) => c.temMenu && !!c.sondas.menuTexto(corpoDe(m)) },
  { rota: 'refeicao-texto', quando: (m) => REFEICAO_TEXTO.test(corpoDe(m)) },
  { rota: 'compras', quando: (m, c) => !!c.sondas.compra(corpoDe(m)) },
  { rota: 'cadeia-propria', quando: (m, c) => c.sondas.cadeia(corpoDe(m)) === true },
  { rota: 'cadeia', quando: (m, c) => !!c.sondas.cadeia(corpoDe(m)) },
  // sem rota determinística: voz livre, balcão (IA) ou "não entendi" — só o que parece refeição vira refeição
  { rota: 'voz-livre', quando: (m, c) => !REFEICAO_PARECIDA.test(legDe(m)) && !!(m && m.deAudio && m.tarefaAudio) && c.temAgente },
  { rota: 'balcao-ia', quando: (m, c) => !REFEICAO_PARECIDA.test(legDe(m)) && c.operacoesAtivas && c.temAgente },
  { rota: 'nao-entendi', quando: (m, c) => !REFEICAO_PARECIDA.test(legDe(m)) },
  { rota: 'refeicao-final', quando: () => true },
].map((r) => ({ ...r, executar: EXECUTORES[r.rota] }));

/** Primeira rota da tabela cuja condição vale para a mensagem. Nunca executa ações. */
async function classificar(msg, ctxParcial) {
  const ctx = contexto(ctxParcial);
  for (const r of ROTAS) if (await r.quando(msg, ctx)) return r.rota;
  return 'sem-rota';
}

/** Sondas reais em cache por mensagem: cada efeito acontece uma vez só, como no código antigo. */
function sondasEmCache(fabrica) {
  const cache = new Map();
  return (nome, ...args) => {
    if (!cache.has(nome)) cache.set(nome, fabrica(nome)(...args));
    return cache.get(nome);
  };
}

/**
 * Executa o fluxo completo do balcão para uma mensagem: decide a rota pela tabela e roda o
 * executor dela. deps é a montagem do ponte.js (agente, menu, módulos e funções de apoio);
 * nada de WhatsApp/IA acontece aqui fora de deps.
 */
async function executar(msg, deps) {
  const memo = sondasEmCache((nome) => {
    const d = deps.sondas && deps.sondas[nome];
    return d ? (...args) => d(...args) : SONDAS_PADRAO[nome];
  });
  const c = montarContexto(msg, {
    autorizado: deps.responderDireto.autorizado(), gravavel: !!deps.gravavel,
    temAgente: !!deps.temAgente, temMenu: !!deps.temMenu, temEmail: !!deps.temEmail,
    claudePrimeiro: !!deps.claudePrimeiro, operacoesAtivas: !!deps.operacoesAtivas,
    sondas: {
      receberContatos: (m) => memo('receberContatos', m),
      anexosDireto: (corpo) => memo('anexosDireto', corpo),
      temAmazonDaFoto: () => memo('temAmazonDaFoto'),
      referencia: (m) => memo('referencia', m),
      retomarAnexoDireto: (t) => memo('retomarAnexoDireto', t),
      comandoPedidoDireto: (t) => memo('comandoPedidoDireto', t),
      respostaDoNumero: (t) => memo('respostaDoNumero', t),
      confirmacaoDigitada: (t) => memo('confirmacaoDigitada', t),
      confirmacaoDireta: (t) => memo('confirmacaoDireta', t),
      menuTexto: (t) => memo('menuTexto', t),
      pesquisa: (t) => memo('pesquisa', t),
      agendamento: (t) => memo('agendamento', t),
      consultaPeriodo: (t) => memo('consultaPeriodo', t),
      consultaBanco: (t) => memo('consultaBanco', t),
      emailAviso: (t) => memo('emailAviso', t),
      lembreteNatural: (t) => memo('lembreteNatural', t),
      compra: (t) => memo('compra', t),
      cadeia: (t) => memo('cadeia', t),
    },
  });
  c.deps = deps;
  for (const r of ROTAS) {
    if (!(await r.quando(msg, c))) continue;
    if (deps.aoEscolher) deps.aoEscolher(r.rota);
    const feito = await r.executar(msg, c);
    // 'contato', 'legenda-direta' e 'email-aviso' podem devolver undefined quando seguem o fluxo
    if (feito !== undefined) return feito;
  }
  return null;
}

module.exports = { ROTAS, classificar, executar, montarContexto, contexto, SONDAS_PADRAO, COM_ARQUIVO, FALA_DIRETA };
