'use strict';
const u = require('./util');
const { hora, erroParaDono } = require('./agente-comum');

function criarStatus(ctx) {
  const { log, estado, d } = ctx;
  const perfilPara = (...a) => ctx.perfilPara(...a);
  const descreverPerfis = (...a) => ctx.descreverPerfis(...a);
  const origemDe = (...a) => ctx.origemDe(...a);
  const executar = (...a) => ctx.executar(...a);
  const contatoLojas = (...a) => ctx.contatoLojas(...a);
  const pesquisas = (...a) => ctx.pesquisas(...a);

  /**
   * "status": o que ESPERA VOCÊ, o que está rodando, IA, conexões e próximos dias (cada parte só aparece se tiver algo),
   * mais conversas, perfil e cofre. As partes dos outros módulos vêm de d.statusExtra() (montado na ponte).
   */
  async function textoStatus() {
    let x = {};
    if (d.statusExtra) { try { x = (await d.statusExtra()) || {}; } catch (e) { log(`! status: ${e.message}`); } }
    const esperando = [], conversas = [];
    for (const [ap, m] of Object.entries(estado.missoes)) {
      const p = perfilPara(ap);
      if (m.aguardando) esperando.push(`Conversa *${ap}* pergunta: ${String(m.aguardando.texto || '').replace(/\s+/g, ' ').slice(0, 150)}`);
      conversas.push(`• *${ap}* ${m.aguardando ? '⏸️ esperando você' : m.pausada ? '⏸️ pausada' : '▶️ ativa'}${p ? ` (como ${p.falarComo})` : ''}, até ${hora(Math.floor(m.ate / 1000))} — pedido pelo ${origemDe(m)}`);
    }
    if (estado.offline) esperando.push(`${estado.offline.n} pedido(s) de quando eu estava fora: responda *refazer* ou *ignorar*`);
    esperando.push(...(x.esperando || []));
    const bloco = (titulo, linhas) => (linhas.length ? `\n${titulo}\n${linhas.map((l) => `• ${l}`).join('\n')}` : '');
    const n = d.cofre ? d.cofre.resumo().filter((i) => i.tipo !== 'perfil').length : 0;
    return `📊 *STATUS* (${hora(Math.floor(Date.now() / 1000))})\n`
      + (esperando.length ? bloco('⏳ *Esperando você*', esperando).trimStart() : '✅ Nada esperando você.')
      + bloco('⚙️ *Rodando agora*', x.rodando || [])
      + (x.ia ? `\n🤖 IA: ${x.ia}` : '')
      + (x.conexoes ? `\n🔌 Conexões: ${x.conexoes}` : '')
      + bloco('📅 *Próximos dias*', x.proximos || [])
      + (conversas.length ? `\n💬 *Conversas com contatos*\n${conversas.join('\n')}` : '')
      + `\n👤 Perfil padrão: ${estado.perfilPadrao || '(nenhum)'} · 🗂️ Cofre: ${n} iten(s)\n_Escreva "ajuda" para ver tudo o que dá para pedir._`;
  }

  /** "agenda Zé" / "busca contato Zé": o nome a procurar; null se não é busca de contato ("agenda" sozinha são seus compromissos). */
  function nomeDeContato(t) {
    const explicita = t.match(/^(?:busca|buscar|procura|procurar|acha|achar)(?: o| a)? contatos? (?:do |da |de )?(.+)$/);
    if (explicita) return explicita[1];
    const curta = t.match(/^agenda (.+)$/); // "agenda" também é verbo: só busca se achar alguém
    return curta && curta[1].split(' ').length <= 4 && d.agenda.buscar(curta[1]).length ? curta[1] : null;
  }

  /**
   * "cobra <contato>" e "reabre <contato>": manda o agente retomar a conversa (o aviso de empresas.js pede isso).
   * Devolve undefined se o nome não é um contato conhecido (aí vale o caminho normal: no grupo, o roteador entende pedidos livres).
   * O agente segue as regras de sempre: empresa ele resolve, pessoa ele mostra antes; e o mesmo pedido não sai duas vezes em 15 min.
   */
  async function cobrarOuReabrir(verbo, nome) {
    const ap = u.normalizarApelido(nome);
    const c = ap && d.contatoPorApelido ? d.contatoPorApelido(ap) : null;
    if (!c) return undefined;
    const reabrir = /^reabr/.test(verbo);
    const recentes = (estado.cobrancasManuais = estado.cobrancasManuais || {});
    const chave = `${reabrir ? 'reabrir' : 'cobrar'}:${c.apelido}`;
    if (recentes[chave] && Date.now() - recentes[chave] < 15 * 60000) return `⏳ Esse pedido para *${c.apelido}* eu já fiz há poucos minutos. Se não houver resposta, peça de novo mais tarde.`;
    const espera = estado.empresas && estado.empresas.espera && estado.empresas.espera[c.apelido];
    const horas = espera ? Math.max(1, Math.round((Date.now() - espera.desde) / 3600000)) : 0;
    const instrucao = reabrir
      ? 'O atendimento foi encerrado por falta de resposta. O dono pediu para reabrir a conversa: mande uma mensagem curta e educada retomando o assunto que estava em aberto e pedindo para continuar o atendimento. Não invente dados.'
      : `O contato não responde há ${horas ? horas + ' h' : 'bastante tempo'}. O dono pediu para cobrar uma resposta: mande uma mensagem curta e educada perguntando se há novidade sobre o assunto que estava em aberto. Não invente dados.`;
    try { await executar({ acao: 'conversar', apelido: c.apelido, instrucao }); }
    catch (e) { return erroParaDono(e, { oQue: `${reabrir ? 'reabrir a conversa com' : 'cobrar'} *${c.apelido}*`, gravou: 'Nada foi enviado ao contato.', onde: 'A conversa continua no WhatsApp e em *status*.', tentar: 'Peça de novo em alguns minutos.' }); }
    recentes[chave] = Date.now(); d.salvarEstado();
    return `📨 Certo: ${reabrir ? 'reabrindo a conversa com' : 'cobrando uma resposta de'} *${c.apelido}* agora. Se eu precisar da sua decisão, aviso no grupo Meu.`;
  }

  /**
   * Consultas que valem no grupo "Meu" E no número de avisos: status, ajuda, pesquisas a fundo e contatos.
   * t = texto normalizado sem pontuação final; bruto = como foi escrito. Devolve texto, true (já respondeu) ou null.
   */
  async function comandoMeta(t, bruto, origemPesquisa = null) {
    if (/^(status|situacao|pendencias?)$/.test(t)) return textoStatus(); { const rl = await contatoLojas().comando(bruto == null ? t : bruto); if (rl) return rl; } // lista de lojas permanente: lojas, lojas add, lojas remover, lojas contatar (15/12)
    const tema = u.pedidoDeAjuda(bruto == null ? t : bruto);
    if (tema !== null) return u.textoAjuda(tema, { perfis: descreverPerfis(), conversas: Object.keys(estado.missoes) });
    // "cobra closet" / "reabre closet": é o que o aviso de empresas manda dizer. Só vale para contato que existe; o resto segue o caminho normal.
    const pedidoEmpresa = String(bruto == null ? t : bruto).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[*_~`]+/g, '').replace(/[?!.]+\s*$/, '').trim()
      .match(/^(cobra|cobrar|reabre|reabrir)\s+(?:(?:a|o|de|do|da|com)\s+)?(\S+(?:\s+\S+)?)$/);
    if (pedidoEmpresa) { const r = await cobrarOuReabrir(pedidoEmpresa[1], pedidoEmpresa[2]); if (r) return r; }
    if (d.pastaRelatorios || d.investigador) { // "pesquisas", "pesquisa 3 cancelar"...
      const inv = pesquisas();
      const r = inv ? await inv.comando(t, origemPesquisa || 'grupo') : null;
      if (r) return r;
    }
    if (d.agenda) {
      if (/^(contatos|meus contatos|agenda de contatos|quantos contatos)$/.test(t)) return textoAgenda('');
      const nome = nomeDeContato(t);
      if (nome !== null) return textoAgenda(nome);
    }
    return null;
  }

  function textoAgenda(nome) {
    const total = d.agenda.total();
    if (!nome) return `📇 *AGENDA*: ${total} contato(s) guardado(s).${total ? '' : ' Mande aqui o arquivo de contatos (.vcf ou .csv) para importar.'}\nPara procurar: "agenda Fulano".`;
    const achados = d.agenda.buscar(nome);
    if (!achados.length) return `📇 Não achei "${nome}" na agenda (${total} contatos).`;
    const linhas = achados.slice(0, 15).map((c) => `• ${c.nome}: ${c.numeros.map((n) => '+' + n).join(', ')}`);
    return `📇 *${achados.length} na agenda com "${nome}"*:\n${linhas.join('\n')}${achados.length > 15 ? `\n• ... e mais ${achados.length - 15}` : ''}`;
  }

  function descreverCofre() {
    if (!d.cofre) return '(cofre indisponível)';
    const itens = d.cofre.resumo();
    if (!itens.length) return '(vazio)';
    return itens.map((i) => `- id ${i.id} — ${i.tipo} — ${i.titulo}${i.arquivos ? ` (${i.arquivos} arquivo${i.arquivos > 1 ? 's' : ''})` : ''} — salvo em ${i.criado.slice(0, 10)}`).join('\n');
  }

  return { comandoMeta, descreverCofre, textoStatus };
}

module.exports = { criarStatus };
