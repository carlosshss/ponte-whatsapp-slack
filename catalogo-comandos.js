'use strict';
/**
 * O que a ponte já sabe fazer, em forma de comando digitado. A IA usa este catálogo para ligar
 * qualquer jeito de pedir (texto ou áudio) à função que já existe.
 *
 * permitido() é a trava: só passa o que está aqui. 'livre' = consulta ou registro que dá para desfazer;
 * 'confirmar' = apaga, cobra empresa ou mexe no próprio robô; null = a IA não pode rodar.
 */
const TEXTO = `DINHEIRO: balanço | saldo | extrato | assinaturas | mês a mês | livre (quanto dá para gastar) | energia (medidor de luz) | boletos | gastos | gastei VALOR CATEGORIA | abasteci VALOR | me pagaram VALOR do combustível | combustível | limite CATEGORIA VALOR | categoria N CATEGORIA | explico N CATEGORIA | sem explicação | apaga gasto N | contas | a pagar | paguei N | recebi N | nova conta NOME VALOR dia DIA | nova entrada NOME VALOR dia DIA | apagar conta N | contas copiar mês | pedir conta de água | relatório | uso
AGENDA: agenda | resumo do dia | o que vence hoje | agendar CONTATO QUANDO MENSAGEM (manda na hora marcada) | apaga N (tira da agenda) | local N ENDEREÇO | aniversário NOME DD/MM | prazo NOME DD/MM anual | prazo NOME DD/MM mensal (repete todo mês e avisa antes: use para "todo dia 10 pagar a luz", ex.: prazo pagar a luz 10/01 mensal) | manutenção NOME a cada N meses | reclamação EMPRESA em N dias | protocolos | protocolos EMPRESA | não perturbe 22-7 | não perturbe desligar
SAÚDE: tomei | não tomei | remédio | teve hoje | bebi VALOR | água | água ligar | água pausar | água das 8 às 20 | água a cada 60 min | meta água VALOR | calorias | calorias ontem | refeições | desfaz refeição | meta calorias VALOR | meta calorias automática (calcula por peso, altura, idade, sexo e atividade) | meu peso VALOR | minha altura VALOR | minha idade VALOR | sexo masculino | sexo feminino | atividade parada/leve/moderada/alta/intensa | déficit leve | déficit moderado
MEMÓRIA: memorizar TEXTO (guarda um fato duradouro: preferência, correção, regra da casa; use quando o dono corrigir você ou disser "sempre/nunca/na verdade") | memória (lista o que já guardou)
LISTA DE COMPRAS DA CASA: lista add ITEM; ITEM; ITEM (põe na lista de compras da casa, que aparece no painel; use SEMPRE que o dono disser "põe/coloca/anota ... na lista de compras", nunca o cofre) | lista de compras (manda todos os itens com o preço da Amazon e se vale comprar agora) | lista de compras local (cruza as ofertas dos mercados e diz em qual mercado comprar cada item, ou se vale ir em um só). Pedido "põe X, Y na lista de compras E pesquisa o mais barato na Amazon" = DUAS ações: comando "lista add X; Y" + comando "mais barato amazon X; Y" (até 20 itens; sem mexer no carrinho).
COMPRAS (preço e busca só pelos apps do celular, nunca pelo site das lojas; a Ponte NÃO põe nada no carrinho de loja nenhuma por enquanto: quando ele pedir carrinho, ela procura nos apps, manda o melhor de cada loja com o link e salva o link no painel, em Casa › Links para comprar; pedido e pagamento são com ele, no app da loja; nunca use o comando "carrinho" para isso): estoque | estoque ITEM N | usei ITEM | acabou ITEM | mínimo ITEM N | produtos | produto N NOME | busca produto N | tira produto N | carrinho | mais barato amazon ITEM; ITEM (procura no app da Amazon e traz o link) | carrinho amazon ITEM; ITEM (não põe no carrinho: procura no app, manda o link e salva no painel; use medidas como 1kg, 500g, 2l) | compara PRODUTO | ofertas PRODUTO | histórico BUSCA | vigia LINK PREÇO | vigias | tira vigia N | rastreia CÓDIGO NOME | encomendas | entregue N
LISTA DE LOJAS (permanente; o dono guarda lojas para contatar depois): lojas add NOME, CIDADE NÚMERO (SÓ salva na lista, não manda nada; cidade e número são opcionais: sem número a ponte pesquisa o WhatsApp. Use SEMPRE que o dono disser "adiciona/põe/salva/inclui X na lista de lojas", também citando um cartão de contato ou logo depois de mandar um: pegue o nome e o número do cartão em "Mensagens que você mandou ao dono há pouco" ou na mensagem citada; "põe ela/esse na lista de lojas" logo depois do cartão = lojas add sem nome. Adicionar na lista NUNCA pergunta o que fazer com a loja e NUNCA usa contatar_lojas nem conversar) | lojas (mostra a lista e manda a enquete para marcar quais contatar; use para "minhas lojas", "lista de lojas", "mostra as lojas") | lojas contatar (use para "entra em contato com as lojas da lista" SEM assunto definido: ele marca na enquete e a ponte pergunta o que dizer depois; COM assunto e nomes, use contatar_lojas, que já usa o número salvo) | lojas remover NOME (pede o toque de confirmação antes de tirar)
EMPRESAS E CONVERSAS: contatos | pedidos ativos | cobra EMPRESA | reabre EMPRESA | grupos
CORTE: corte | corte horários | corte barbeiro NOME | corte serviço NOME
CASA (previsão, equipamentos e entregas): o que está faltando em casa | monta minha lista de compras | onde consigo comprar mais barato | acompanha o preço do café | quanto tempo X vai durar | previsão de consumo | o que vai acabar | o que preciso comprar nesta semana | quanto vou gastar para repor meu estoque | quais encomendas ainda não chegaram | o que está a caminho | entregas pendentes | quais tarefas domésticas estão pendentes | garantias | equipamentos | manutenções | histórico de manutenção X | cadastra equipamento X garantia N meses | validades | validade ITEM DD/MM/AAAA | plano de compras do mês | promoções | quanto economizei
PESQUISAS: pesquisas | pesquisa N cancelar | pesquisa N retomar | pesquisa N reenviar
E-MAIL: emails (lê a caixa: contas, encomendas, assinaturas)
ROBÔ: status | ajuda | ajuda TEMA | pedidos whatsapp | autorizações pendentes | desempenho whatsapp | avisos lista | avisos status | desligar aviso TIPO | ligar aviso TIPO | opções | ligar OPÇÃO | desligar OPÇÃO | ia status | ia assumir | ia voltar
ASPIRADOR (robô aspirador Smart 700 da casa; use só quando o dono pedir algo do aspirador. VOCÊ SÓ PROPÕE: o que faz o robô andar ou muda ajuste físico (plano, limpar tudo, retomar, base, localizar, sucção, água, pano em y, retomada, não perturbe) gera um resumo e uma enquete, e o robô só se mexe quando o DONO toca "Sim, executar" ou digita a confirmação; diga que mandou para ele confirmar, nunca que o robô já começou, e nunca mande "confirmar aspirador". Estado, cômodos, pausar, parar, volume e "já troquei" valem na hora): aspirador (estado e bateria) | aspirador comodos | aspirador plano CÔMODO N, CÔMODO N pano N (limpa os cômodos NA ORDEM que ele falou; N depois do cômodo = passadas, padrão 1; pano N = parar e pedir a troca do pano a cada N cômodos; opcional: agua desligada|baixa|media|alta, succao baixa|normal|alta, sem base) | aspirador limpar tudo (casa toda) | aspirador pausar | aspirador retomar | aspirador continuar (ele trocou o pano: "já troquei", "pode seguir") | aspirador parar (cancela o plano e para o robô) | aspirador base | aspirador localizar | aspirador succao baixa|normal|alta | aspirador agua desligada|baixa|media|alta | aspirador volume N | aspirador nao perturbe ligar|desligar | aspirador retomada ligar|desligar | aspirador pano em y ligar|desligar. Ex.: "limpa a sala, o corredor e o quarto, passa 2 vezes no corredor, 3 vezes na sala, 1 vez no banheiro, troca de pano a cada 2 cômodos" → aspirador plano sala 3, corredor 2, quarto 1, banheiro 1 pano 2
MELHORIAS: melhorias | melhorias todas | fazer N | aplicar N | descartar N`;

const simples = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[?!.]+\s*$/, '').replace(/\s+/g, ' ').trim();

const N = '\\d{1,6}', V = '(?:r\\$ ?)?\\d[\\d.]*(?:,\\d{1,2})?';
const rx = (lista) => new RegExp(`^(?:${lista.join('|')})$`);

const CONFIRMAR = rx([
  `apaga(?:r)? ${N}`, `apaga(?:r)? gasto ${N}`, `apaga(?:r)? conta ${N}`, `tira (?:produto|vigia) ${N}`,
  '(?:cobra|reabre) [a-z0-9 -]{2,40}', 'avisos (?:desligar|todos desligar)', `(?:fazer|aplicar|descartar) ${N}`,
]);

/** T-0232/R5: registro ÚNICO de ações sensíveis (exigem toque/confirmação humana). Consumido pelo
 *  agente e pelo catálogo — ação sensível nova entra AQUI e vale para os dois de uma vez. */
const ACAES_SENSIVEIS = ['apagar', 'apagar_perfil', 'entregar', 'parar'];

/** T-0232/R5/R6: guia de tom das respostas — padrão único em qualquer módulo. O tamanho acompanha
 *  a complexidade: respostas simples são curtas; relatórios e análises completas são preservados
 *  quando o pedido pede. Sem emoji obrigatório nem próximo passo desnecessário. */
const GUIA_RESPOSTA = 'GUIA DE RESPOSTA: o tamanho acompanha a complexidade do pedido — respostas simples são curtas e diretas; relatórios, listas completas e análises devem sair completos quando o pedido pedir isso. Nada de emoji obrigatório nem fórmula pronta; termine com um próximo passo só quando ele ajudar o dono a continuar. Três contextos, três tons: (1) CONVERSA COM O DONO — natural e direto, *negrito* no essencial; (2) MENSAGEM PARA TERCEIROS (empresa, loja, contato) — escreva como uma pessoa, educada e clara, sem revelar que é robô e sem expor dados do dono; (3) SAÍDA ESTRUTURADA EM JSON — siga exatamente o schema pedido, sem texto solto junto. Em erro, diga o que aconteceu e o que fazer agora; nunca confirme uma ação antes de executá-la.';

const LIVRE = rx([
  'lista(?: de compras)?(?: add| adiciona| adicionar|\\+|:) .{2,800}|lista de compras(?: local)?|lista local|esquece(?:r)? .{3,120}|corrigir (?:a )?memoria.{3,200} para .{2,400}|acompanha(?:r)? .{3,200}|acompanhamentos|para de acompanhar .{2,120}|encerra(?:r)? acompanhamento .{2,120}',
  'memoriza(?:r)? .{6,400}|memoria',
  'lojas(?: lista| salvas| contatar| contato)?|minhas lojas|lista de lojas', 'lojas (?:add|adiciona|adicionar|salva|salvar|inclui|incluir)(?: .{1,200})?', 'lojas (?:remover|remove|tira|tirar) .{1,80}',
  'balanco|saldo|extrato|assinaturas|mes a mes|livre|energia|boletos|gastos(?: hoje| ontem)?|combustivel|sem explicacao|contas|a pagar|contas copiar mes|relatorio|uso',
  `gastei ${V} [a-z0-9 ]{2,40}`, `abasteci ${V}(?: [\\d,]+ ?l)?`, `me pagaram ${V} do combustivel`, `limite [a-z ]{2,30} ${V}`,
  `(?:categoria|explico) ${N} [a-z ]{2,30}`, `(?:paguei|recebi) ${N}`, `nova (?:conta|entrada) [a-z0-9 ]{2,40} ${V} dia \\d{1,2}`, 'pedir conta d[eao] [a-z ]{2,20}',
  'agenda(?: [a-z ]{2,30})?|resumo do dia|o que vence hoje|compromissos', 'agendar .{6,400}', `local ${N} .{3,200}`,
  'aniversario [a-z ]{2,40} \\d{1,2}/\\d{1,2}(?:/\\d{4})?', 'prazo [a-z0-9 ]{2,40} \\d{1,2}/\\d{1,2}(?:/\\d{4})?(?: anual| mensal)?',
  `manutencao [a-z0-9 ]{2,40} a cada ${N} (?:mes|meses)`, `reclamacao [a-z0-9 ]{2,40} em ${N} dias`, 'protocolos(?: [a-z0-9 ]{2,40})?',
  'nao perturbe(?: desligar| \\d{1,2}(?::\\d{2})? ?- ?\\d{1,2}(?::\\d{2})?)?',
  'tomei|nao tomei|remedio|teve (?:hoje|ontem|\\d{1,2}/\\d{1,2})', `bebi(?: ${N})?`, 'agua(?: ligar| pausar| das \\d{1,2} as \\d{1,2}| a cada \\d{1,3} min)?',
  `meta (?:agua|calorias) ${N}`, 'calorias(?: ontem)?|refeicoes|desfaz (?:refeicao|copo)',
  'meta calorias automatica|meu peso \\d{2,3}(?:[.,]\\d{1,2})?(?: kg)?|minha altura (?:\\d{3}|[12][.,]\\d{1,2})|minha idade \\d{1,3}|sexo (?:masculino|feminino)|atividade (?:parada|leve|moderada|alta|intensa)|deficit (?:leve|moderado)',
  `estoque(?: [a-z0-9 ]{2,40} ${N})?`, '(?:usei|acabou) [a-z0-9 ]{2,40}', `minimo [a-z0-9 ]{2,40} ${N}`,
  `produtos|produto ${N} .{2,80}|busca produto ${N}|carrinho|vigias|encomendas`, '(?:mais barato|carrinho) amazon:? .{2,900}', '(?:compara|comparar lojas|ofertas|historico) .{2,80}', 'ofertas',
  `vigia https://\\S{4,300} ${V}`, 'rastreia [a-z0-9]{8,30}(?: .{1,60})?', `entregue ${N}`,
  'contatos|pedidos ativos|grupos', 'corte(?: horarios| barbeiro [a-z ]{2,30}| servico [a-z+ ]{2,30})?',
  `pesquisas|pesquisa ${N} (?:cancelar|retomar|reenviar)`, 'emails',
  'status|ajuda(?: [a-z ]{2,30})?|pedidos whatsapp|autorizacoes pendentes|desempenho (?:whatsapp|consultas)',
  'garantias?|equipamentos?|manutencoes|manutencao pendente|manutencoes pendentes|historico de manutencao [a-z0-9 ]{2,40}',
  'quanto tempo [a-z0-9 ]{2,40} vai durar|previsao (?:de consumo|de reposicao)|o que vai acabar',
  'entregas pendentes|entregas das compras|acompanhar minhas compras|o que (?:esta|ta) a caminho|encomendas a caminho|o que (?:ainda )?nao chegou|minhas encomendas',
  'cadastr[a]? equipamento [a-z0-9 ]{2,60}(?: garantia [0-9]{1,3} meses)?',
  'validades|validade [a-z0-9 ]{2,40} [0-9]{1,2}/[0-9]{1,2}(?:/[0-9]{2,4})?|plano (?:de compras|do mes|mensal)|promocoes|quanto (?:eu )?economizei(?: (?:esse|este) mes)?|economia',
  'avisos (?:lista|status|ligar|teste|todos ligar)', '(?:ligar|desligar) aviso [a-z ]{2,30}', 'opcoes|(?:ligar|desligar) (?:ocr|status|detalhes)',
  '(?:robo )?aspirador(?: [^\\n]{1,300})?|robo (?:plano|limpa|limpar|aspira|aspirar|base|pausa|pausar|para|parar|localiza|localizar|comodos|bateria)(?: [^\\n]{1,300})?',
  'ia (?:status|assumir|voltar)|melhorias(?: todas)?',
]);

function permitido(comando) {
  const s = simples(comando);
  if (!s || s.length > 420 || /[\n\r]/.test(String(comando))) return null;
  // confirmação do aspirador é só do dono (toque na enquete ou digitada por ele): a IA nunca manda
  if (/\b(?:aspirador|robo)\b/.test(s) && /\bconfirm/.test(s)) return null;
  if (CONFIRMAR.test(s)) return 'confirmar';
  return LIVRE.test(s) ? 'livre' : null;
}

module.exports = { TEXTO, permitido, ACAES_SENSIVEIS, GUIA_RESPOSTA };
