'use strict';
// Chat do painel com as IAs: cada conversa tem o seu histórico, guardado em chats/<ia>.jsonl.
// O navegador só recebe o texto das mensagens; chaves, cofre e segredos nunca passam por aqui.
const fs = require('fs');
const path = require('path');

const IAS = ['claude', 'codex', 'deepseek'];
const NOMES = { claude: 'Claude', codex: 'ChatGPT', deepseek: 'DeepSeek' };
const MAX_HISTORICO = 200; // o arquivo guarda as últimas 200 mensagens de cada IA
const MAX_LISTA = 50;      // a tela mostra as últimas 50
const MAX_TEXTO = 4000;    // o mesmo limite do campo no painel
const MAX_RESPOSTA = 20000;
const MAX_CONTEXTO = 20;   // falas anteriores que acompanham a pergunta
const MAX_CONTEXTO_CHARS = 6000;
const MOTORES = { claude: 'Claude, via Claude Code', codex: 'Codex, via Codex CLI', deepseek: 'DeepSeek, via API' };

function sistemaDoChat(ia) {
  return `Neste chat, o usuário está conversando com ${MOTORES[ia]}. Você é ${MOTORES[ia]}: se perguntarem quem você é, diga isso. A conversa acontece no painel da ponte, um robô que liga o WhatsApp ao Slack, roda no celular S20 do dono e tem as áreas Hoje, Dinheiro, Casa, Pedidos e Robô. Responda à mensagem atual com naturalidade, no idioma e no formato pedidos. Uma resposta anexada de outra IA é contexto para a mensagem do usuário. Se a pessoa pedir uma alteração de código no modo de conversa, informe que a ação Editar projeto desta aba grava as alterações numa cópia Git. Se mencionar ações, diferencie o que você realmente fez do que está propondo.

O QUE O ROBÔ FAZ (explique com essas palavras; nunca diga que não conhece o robô). Para mandar fazer algo, o dono fala ou digita no número de avisos do WhatsApp; este chat só conversa e, se ele pedir, edita o projeto. Lembrete avulso é em linguagem comum, por exemplo "me lembre amanhã às 9 de ligar para o banco" (dá para pedir "me avise 1 hora antes", listar, mudar e cancelar). O grupo "Meu" não é mais usado.
${require('./catalogo-comandos').TEXTO}
No painel: Hoje (pendências, agenda, documentos, água e refeições); Dinheiro (resumo, próximo mês, contas, cartões, gastos, extrato, banco, financiamentos); Casa (lista e estoque, ofertas, compras); Pedidos; Publicações; Robô (visão geral, avisos, conexões, histórico).`;
}

const falha = (texto, status) => Object.assign(new Error(texto), { status });

function normalizarTexto(texto) {
  return String(texto == null ? '' : texto).replace(/\r\n/g, '\n').trim().slice(0, MAX_TEXTO);
}

/**
 * Histórico e envio do chat. `perguntar(ia, entrada)` devolve o texto da IA; quem monta esse
 * caminho é a ponte (estação de IA, ia-externa), então aqui não se fala com provedor nenhum.
 */
const SISTEMA_INTENCAO = 'Você classifica uma mensagem do dono no chat do projeto. Responda SOMENTE com JSON: {"mudanca":true} quando ele pede alteração no código (corrigir, implementar, ajustar, adicionar, remover, aplicar uma proposta anterior) e {"mudanca":false} quando é conversa, pergunta, opinião ou pedido de informação. Na dúvida, use true.';
const APROVA = /^(sim|pode|aplic[ae]|manda|faz|vai|ok|beleza|isso|bora|claro|confirma)\b/i;

function criarChats({ base, perguntar = null, editar = null, log = () => {} } = {}) {
  const pasta = path.join(base, 'chats');
  const cache = new Map(); // ia -> mensagens (as últimas MAX_HISTORICO)
  const filas = new Map(); // ia -> promessa: uma pergunta por vez, para não embaralhar a conversa

  const nomeDe = (ia) => NOMES[ia] || ia;
  function conferirIA(ia) {
    if (!IAS.includes(ia)) throw falha('Escolha Claude, ChatGPT ou DeepSeek.', 400);
    return ia;
  }
  const arquivo = (ia) => path.join(pasta, ia + '.jsonl');

  function ler(ia) {
    if (cache.has(ia)) return cache.get(ia);
    const lista = [];
    try {
      for (const linha of fs.readFileSync(arquivo(ia), 'utf8').split(/\r?\n/)) {
        if (!linha.trim()) continue;
        try {
          const m = JSON.parse(linha);
          if (!m || (m.de !== 'voce' && m.de !== 'ia')) continue;
          const texto = String(m.texto == null ? '' : m.texto);
          if (!texto.trim()) continue;
          const em = Number(m.em);
          const item = { de: m.de, texto: texto.slice(0, MAX_RESPOSTA), em: Number.isFinite(em) && em > 0 ? em : 0 };
          if (m.de === 'voce' && IAS.includes(m.referencia?.ia) && typeof m.referencia.texto === 'string') {
            item.referencia = { ia: m.referencia.ia, texto: m.referencia.texto.slice(0, MAX_RESPOSTA) };
          }
          if (m.de === 'ia' && typeof m.edicao?.id === 'string' && Array.isArray(m.edicao.arquivos)) {
            item.edicao = { id: m.edicao.id, arquivos: m.edicao.arquivos.filter((f) => typeof f === 'string'),
              ...(m.edicao.incompleta === true ? { incompleta: true } : {}) };
          }
          lista.push(item);
        } catch { /* linha corrompida: ignora, sem apagar o resto */ }
      }
    } catch { /* ainda não existe */ }
    const corte = lista.slice(-MAX_HISTORICO);
    cache.set(ia, corte);
    return corte;
  }

  function gravar(ia, lista) {
    const corte = lista.slice(-MAX_HISTORICO);
    try {
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      const tmp = arquivo(ia) + '.tmp';
      fs.writeFileSync(tmp, corte.map((m) => JSON.stringify(m)).join('\n') + '\n', { mode: 0o600 });
      fs.renameSync(tmp, arquivo(ia));
    } catch (e) {
      log(`! chat ${ia}: não consegui gravar o histórico: ${String(e.message).slice(0, 160)}`);
      throw falha('A IA respondeu, mas não consegui guardar o histórico. Tente de novo.', 500);
    }
    cache.set(ia, corte);
  }

  /** Últimas mensagens da IA (até 50 na tela), sem entregar o array interno. */
  function listar(ia, limite = MAX_LISTA) {
    const mensagens = ler(conferirIA(ia));
    const n = Math.max(1, Math.min(MAX_HISTORICO, Math.trunc(Number(limite)) || MAX_LISTA));
    return mensagens.slice(-n).map((m) => ({
      ...m,
      ...(m.referencia ? { referencia: { ...m.referencia } } : {}),
      ...(m.edicao ? { edicao: { ...m.edicao, arquivos: [...m.edicao.arquivos] } } : {}),
    }));
  }

  /** A pergunta leva as últimas falas junto: a IA continua a conversa em vez de recomeçar. */
  function montarEntrada(anteriores, texto) {
    const linhas = anteriores.slice(-MAX_CONTEXTO).map((m) => {
      const t = m.texto.replace(/\s*\n\s*/g, ' ');
      return (m.de === 'ia' ? 'IA: ' : 'Você: ') + (t.length > 800 ? t.slice(0, 800) + '…' : t);
    });
    let bloco = linhas.join('\n');
    while (linhas.length > 1 && bloco.length > MAX_CONTEXTO_CHARS) { linhas.shift(); bloco = linhas.join('\n'); }
    return bloco ? `Conversa até agora (mais antiga primeiro):\n${bloco}\n\nNova mensagem do dono:\n${texto}` : texto;
  }

  /** Nada do que o provedor respondeu (chave, caminho, código HTTP) chega ao navegador. */
  function erroAmigavel(ia, causa) {
    const quem = nomeDe(ia), bruto = String((causa && causa.message) || causa || '');
    let texto;
    if (causa && causa.limiteUso) {
      const hora = causa.voltaEm ? new Date(Number(causa.voltaEm)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
      texto = `O ${quem} está no limite de uso${hora ? ' e só volta às ' + hora : ''}. O histórico foi mantido.`;
    } else if (causa && causa.cancelado) {
      texto = `O pedido ao ${quem} foi cancelado. O histórico foi mantido.`;
    } else if (ia === 'claude' && /não instalado|não encontrad|not found|ENOENT/i.test(bruto)) {
      texto = 'O Claude não está disponível nesta máquina. O histórico foi mantido.';
    } else if (ia === 'codex' && /não instalado|not found|ENOENT/i.test(bruto)) {
      texto = 'O ChatGPT não está instalado neste computador. O histórico foi mantido.';
    } else if (ia === 'deepseek' && /chave|configurad/i.test(bruto)) {
      texto = 'A chave do DeepSeek não está configurada. O histórico foi mantido.';
    } else {
      texto = `Não consegui falar com o ${quem} agora. Tente de novo em instantes; o histórico foi mantido.`;
    }
    return Object.assign(falha(texto, 502), { amigavel: true, causa });
  }

  function textoComReferencia({ texto, referencia }) {
    if (!referencia) return texto;
    return `Resposta de ${NOMES[referencia.ia]} anexada pelo usuário como contexto:\n${JSON.stringify(referencia.texto)}\n\nMensagem do usuário:\n${texto}`;
  }

  function naFila(ia, tarefa) {
    const anterior = filas.get(ia) || Promise.resolve();
    const atual = anterior.then(tarefa);
    filas.set(ia, atual.catch(() => {}));
    return atual;
  }

  /** A mensagem pede alteração no código? Aprovação curta conta como pedido; o resto a IA classifica. */
  async function pedeMudanca(ia, texto, anteriores) {
    if (APROVA.test(String(texto).trim())) return true;
    const ultima = [...anteriores].reverse().find((m) => m.de === 'ia');
    const entrada = (ultima ? 'Última resposta da IA, para contexto:\n' + String(ultima.texto).slice(0, 1200) + '\n\n' : '') + 'Mensagem do dono:\n' + texto;
    try {
      const bruta = await perguntar(ia, entrada, undefined, SISTEMA_INTENCAO);
      return /"mudanca"\s*:\s*true/.test(String(bruta || '').toLowerCase());
    } catch (e) {
      log(`! chat ${ia}: intenção não classificada (${String((e && e.message) || e).slice(0, 120)})`);
      return false;
    }
  }

  function enviar(ia, texto, contextoDe = '', { modo = 'conversa', edicaoAnterior = '' } = {}) {
    conferirIA(ia);
    if (!['conversa', 'edicao', 'auto'].includes(modo)) throw falha('Modo de chat inválido.', 400);
    if (modo === 'edicao' && !editar) throw falha('A edição de projeto está indisponível neste painel.', 503);
    if (modo !== 'edicao' && !perguntar) return Promise.reject(falha('O chat com as IAs não está disponível neste painel.', 503));
    const limpo = normalizarTexto(texto);
    if (!limpo) return Promise.reject(falha('Escreva uma mensagem antes de enviar.', 400));
    if (contextoDe && conferirIA(contextoDe) === ia) throw falha('Escolha outra IA para anexar uma resposta.', 400);
    return naFila(ia, async () => {
      const anteriores = ler(ia);
      // Modo automático (só o botão Enviar): a IA decide se é conversa ou edição (T-0030).
      let alvo = modo;
      if (alvo === 'auto') {
        alvo = await pedeMudanca(ia, limpo, anteriores) ? 'edicao' : 'conversa';
        if (alvo === 'edicao' && !editar) alvo = 'conversa';
      }
      const pergunta = { de: 'voce', texto: limpo };
      if (contextoDe) {
        const ultima = ler(contextoDe).at(-1);
        if (ultima?.de !== 'ia') throw falha('Essa IA ainda não tem uma resposta para anexar.', 400);
        pergunta.referencia = { ia: contextoDe, texto: ultima.texto };
      }
      const contexto = textoComReferencia(pergunta);
      const entrada = montarEntrada(anteriores, contexto);
      const mensagens = anteriores.slice(-MAX_CONTEXTO).map((m) => ({
        role: m.de === 'ia' ? 'assistant' : 'user', content: textoComReferencia(m).slice(0, 800),
      }));
      while (mensagens.reduce((total, m) => total + m.content.length, 0) > MAX_CONTEXTO_CHARS) mensagens.splice(0, 2);
      mensagens.push({ role: 'user', content: contexto });
      let resposta, edicao;
      try {
        if (alvo === 'edicao') {
          const r = await editar(ia, entrada, edicaoAnterior);
          resposta = String(r?.texto || '').trim();
          edicao = r?.edicao;
        } else {
          const bruta = await perguntar(ia, entrada, mensagens);
          resposta = bruta == null ? '' : String(bruta).trim();
        }
      } catch (e) {
        log(`! chat ${ia}: ${String((e && e.message) || e).slice(0, 200)}`);
        if (alvo === 'edicao' && [400, 404, 409, 422].includes(e?.status)) throw e;
        throw erroAmigavel(ia, e);
      }
      if (!resposta) {
        log(`! chat ${ia}: resposta vazia`);
        throw erroAmigavel(ia, new Error('resposta vazia'));
      }
      const agora = Date.now();
      gravar(ia, [...anteriores,
        { ...pergunta, em: agora },
        { de: 'ia', texto: resposta.slice(0, MAX_RESPOSTA), em: agora, ...(edicao ? { edicao } : {}) },
      ]);
      return { ia, mensagens: listar(ia) };
    });
  }

  /** Apaga só a conversa desta IA; entra na fila para não apagar embaixo de uma resposta em curso. */
  function limpar(ia) {
    conferirIA(ia);
    return naFila(ia, () => {
      try { fs.rmSync(arquivo(ia), { force: true }); }
      catch (e) {
        log(`! chat ${ia}: não consegui limpar: ${String(e.message).slice(0, 160)}`);
        throw falha('Não consegui apagar o histórico agora. Tente de novo.', 500);
      }
      cache.delete(ia);
      return { ok: true };
    });
  }

  return { listar, enviar, limpar };
}

module.exports = { criarChats, sistemaDoChat, IAS, NOMES, MAX_HISTORICO, MAX_LISTA };
