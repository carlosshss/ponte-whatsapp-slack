# P0 — Inventário estático e matriz de aceite

Baseline: `ad9cf6b`. Inspeção estática; não equivale a execução real. Meu e Avisos têm políticas próprias; Slack, contatos e painel não são automaticamente autorizados por este inventário.

| Jornada | Serviços e entrada | Critério de aceite / pendência |
|---|---|---|
| Finanças | consultas-whatsapp, contas, financas, banco | saldo x livre, fonte, período, valores ausentes; texto e áudio |
| Casa e compras | extras, mercado, compras, ofertas | reposição, editar, marcar comprado, comparar preços registrados; sem simular checkout P2 |
| Agenda | compromissos, lembretes, menu | criar, editar, concluir, cancelar; agendamento externo confirmado |
| Atendimento | agente, empresas, menu | identificar contato, acompanhar missão, autorização, estado real |
| Documentos | anexos-diretos, documentos, agente | ler PDF/foto/nota, deduplicar, autorizar envio |
| Pesquisa | agente, investigar | ID, fontes, recuperação, entrega na origem |
| Desenvolvimento | melhorias, publicador | revisão, testes, publicação e diagnóstico |
| Continuidade | contexto-direto, pedidos-diretos, consultas-whatsapp | retomar, alternar, cancelar, referências, isolamento |
| Saúde/corte/encomendas | bemestar, barbeiro, extras | ações disponíveis, autorização externa, estado verdadeiro |
| Avisos e sistema | avisos, avisos-baileys, status-ia, opcoes | recibos, silêncio, reconexão, preferências, identidade |

## Rotas e menus identificados

### ponte.js

- L380: `function consultaWhatsApp(texto, origem = null) {`
- L400: `async function comandoGrupoReal(t, bruto, origemPesquisa = null) {`
- L414: `|| (barbeiro ? await barbeiro.comando(t, bruto) : null)`
- L415: `|| (statusIA ? await statusIA.comando(t) : null)`
- L416: `|| (melhorias ? melhorias.comando(t, bruto) : null)`
- L417: `|| (acompanhamento ? await acompanhamento.comando(t) : null)`
- L418: `|| (opcoes ? opcoes.comando(t) : null)`
- L419: `|| (banco ? banco.comando(t) : null)`
- L420: `|| (avisos ? await avisos.comando(semEmoji) : null)`
- L421: `|| (lembretes ? lembretes.comando(t) || lembretes.comando(semEmoji) : null)`
- L422: `|| (compromissos ? await compromissos.comando(suave, bruto) : null)`
- L423: `|| (empresas ? empresas.comando(t) : null)`
- L424: `|| (busca ? await busca.comando(suave) : null)`
- L425: `|| (contas ? contas.comando(suave) : null)`
- L426: `|| (compras ? compras.comando(suave, bruto, origemPesquisa) : null)`
- L427: `|| (extras ? await extras.comando(suave, bruto) : null)`
- L428: `|| (ofertas ? await ofertas.comando(t) : null)`
- L430: `|| (bemestar ? await bemestar.comando(suave, bruto) : null)`
- L431: `|| (mercado ? await mercado.comando(suave, bruto) : null)`
- L432: `|| (grupos ? await grupos.comando(t) : null)`
- L433: `|| (financas ? await financas.comando(t) : null)`
- L434: `|| (caixa ? await caixa.comando(t) : null);`
- L496: `function comandoGrupoTeste(bruto, origemPesquisa = null) {`
- L1551: `async function tratarPedidoDeCodigo(cmd, canal) {`
- L1580: `async function tratarComando(m) {`

### menu.js

- L171: `principal`
- L176: `dinheiro`
- L180: `combustivel`
- L181: `acertar`
- L182: `semTipo`
- L183: `semTipo1`
- L184: `explicar`
- L185: `explicar1`
- L186: `trocar`
- L187: `trocar1`
- L188: `apagarGasto`
- L190: `contas`
- L194: `pagar`
- L195: `receber`
- L196: `apagarConta`
- L197: `fatura`
- L199: `agenda`
- L202: `agendar`
- L203: `mudarDia`
- L204: `endereco`
- L205: `apagarAgenda`
- L206: `silencio`
- L208: `saude`
- L209: `remedio`
- L210: `agua`
- L211: `aguaAvisos`
- L212: `comida`
- L213: `meta`
- L215: `mercado`
- L218: `estoque`
- L219: `item`
- L220: `produtos`
- L221: `produto`
- L222: `encomendas`
- L223: `links`
- L225: `corte`
- L226: `rotina`
- L228: `resolver`
- L229: `tirarContato`
- L230: `porContato`
- L231: `conversas`
- L232: `conversa`
- L240: `empresas`
- L241: `cobrar`
- L242: `reabrir`
- L244: `resumos`
- L246: `avisos`
- L247: `tipos`
- L249: `robo`
- L250: `opcoes`

### agente.js

- L661: `async function comandoMeta(t, bruto, origemPesquisa = null) {`
- L1090: `if (a.acao === 'entregar')`
- L1097: `if (a.acao === 'parar')`
- L1140: `function confirmacaoDireta(texto, responder, origem, autorizado, { enviarArquivo, grupo = false } = {}) {`
- L1189: `function pedidoLivre(texto, responder, canal = 'avisos', enviarArquivo = null, origemPesquisa = null, autorizado = () => true, referencia = `
- L1194: `async function pedidoLivreAgora(texto, responder, canal, enviarArquivo, origemPesquisa, autorizado, referencia, tarefa) {`
- L1358: `function receberAudioDireto(msg, responder, aoTexto) {`
- L1384: `async function executarConsultaBancaria(dados, tarefa, responder, autorizado) {`
- L1412: `function receberConsultaBancaria(consulta, mensagemId, responder, origem, autorizado) {`
- L1425: `function retomarAnexoDireto(texto, responder, origem, autorizado, balcaoBasico = false) {`
- L1449: `function receberArquivoDireto(msg, pedido, responder, origem, autorizado) {`
- L1653: `async function executar(a, refs = [], op = {}) {`
- L1657: `if (a.acao === 'responder')`
- L1658: `if (a.acao === 'refeicao')`
- L1663: `if (a.acao === 'melhoria')`
- L1681: `if (a.acao === 'investigar')`
- L1708: `if (a.acao === 'pesquisar')`
- L1734: `if (a.acao === 'salvar')`
- L1735: `if (a.acao === 'entregar')`
- L1736: `if (a.acao === 'criar_perfil')`
- L1747: `if (a.acao === 'usar_perfil')`
- L1764: `if (a.acao === 'corte')`
- L1765: `if (a.acao === 'lembrete')`
- L1766: `if (a.acao === 'melhorias')`
- L1776: `if (a.acao === 'buscar_fatura')`
- L1777: `if (a.acao === 'email_rascunho')`
- L1778: `if (a.acao === 'dados_perfil')`
- L1783: `if (a.acao === 'apagar_perfil')`
- L1795: `if (a.acao === 'apagar')`
- L1802: `if (a.acao === 'ler_documento')`
- L1818: `if (a.acao === 'parar')`

### intencoes.js

- L18: `function limpar(t) {`
- L45: `[new RegExp('^(?:quanto (?:eu )?(?:ja )?gastei${PERIODO}|(?:meus|os) gastos${PERIODO}|(?:o )?gasto (?:do|deste|desse) mes|(?:quais|como esta`
- L47: `[/^(?:qual (?:e )?(?:o )?(?:meu )?saldo(?: (?:do banco|da conta|atual|disponivel))?|quanto (?:eu )?tenho (?:na conta|no banco|de saldo|dispo`
- L48: `[/^(?:como (?:esta|estao) (?:o )?(?:meu )?(?:dinheiro|financeiro|bolso|financas|as financas|minhas financas)|minha situacao financeira|resum`
- L50: `[/^(?:(?:quais|como (?:estao|esta|andam|anda)|ver|listar|lista|minhas|me mostra) (?:as |os |de |das )?(?:minhas )?melhorias?(?: (?:que )?(?:`
- L52: `[/^(?:(?:como (?:esta|estao|andam|anda)|quais|minhas|ver|status (?:da|das|de)) (?:a |as |minha |minhas )?pesquisas?(?: (?:a fundo|em andamen`
- L54: `[new RegExp('^(?:o que (?:eu )?tenho (?:marcado|agendado|pra fazer|para fazer)${PERIODO}|o que (?:tem|ha) (?:marcado|agendado)${PERIODO}|(?:`
- L56: `[/^quanta agua (?:eu )?(?:ja )?bebi(?: hoje)?$/, 'agua'],`
- L57: `[/^quantas calorias (?:eu )?(?:ja )?(?:comi|consumi)(?: hoje)?$/, 'calorias'],`
- L58: `[/^(?:o que (?:eu )?(?:ja )?comi(?: hoje)?|minhas refeicoes(?: de hoje)?)$/, 'refeicoes'],`
- L60: `[/^(?:o que (?:esta|ta|tem|ha) (?:pendente|rodando|acontecendo|em andamento|esperando (?:eu|por mim|voce|resposta|decisao))|(?:tem|ha) (?:al`
- L64: `function traduzir(texto) {`
- L76: `function tipoConsultaBancaria(texto) {`

### canais.js

- L17: `const ADMIN = [`
- L42: `function portaDe(nome = 'grupo') {`
- L51: `function ehComandoAdmin(texto) {`
- L61: `function decidirMeu({ texto, modoConsole = false } = {}) {`
- L66: `module.exports = { ehComandoAdmin, decidirMeu, portaDe, PORTAS };`

## Transporte, notificações e normalização

- avisos.js: seleção de destino, espera cifrada, lote, silêncio, recibos e preferências.
- avisos-baileys.js: texto/documento/enquete, identidade validada no transporte.
- zap.js e zap-cliente.js: transporte principal e reconexão; não trocar sessão.
- formatos.js e util.js: normalização de entradas, datas, valores, interpretação de ações.
- teste.js: suíte de regressão única no S20.

## Evidência restante

Mapeamento estático não enumera automaticamente os aliases dinâmicos de cada módulo. Revisar ações específicas do menu e dos módulos chamados em homologação, coletar baseline, transcrições anonimizadas, testes nos dois números e métricas W09. Não declarar W01/W10 completos sem essas evidências.
