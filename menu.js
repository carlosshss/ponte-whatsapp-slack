'use strict';
/**
 * Menus por toque do número de avisos (pedido do dono, 12/12): nada de comando digitado. Qualquer "oi" abre o menu; cada tela é
 * uma enquete e cada resposta termina com o caminho de volta. Só se escreve (ou fala) o que não dá para tocar: um nome, um
 * endereço, um valor fora da lista. O grupo "Meu" não usa isto: lá continua a conversa com a IA.
 *
 * Cada enquete guarda o próprio mapa opção -> ação, pelo código dela. Assim um toque antigo nunca vira outra coisa.
 * Enquete fora do prazo não vale mais, e uma confirmação só vale para a mesma operação, o mesmo destinatário e o
 * mesmo texto que foram mostrados — uma vez só. O prazo é conferido no toque, não só quando outra tela é aberta.
 */
const { normalizarOpcao } = require('./util');

const p2 = (n) => String(n).padStart(2, '0');
const brl = (v) => (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim()))) && Number.isFinite(Number(v))
  ? 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'Valor indisponível';
const { corpoDaPergunta } = require('./titulo-pergunta');
const curto = (s, n = 45) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const diaMes = (iso) => typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : 'data indisponível';
const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const br = (s) => diaMes(s) === 'data indisponível' ? 'data indisponível' : diaMes(s) + '/' + s.slice(0, 4);
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MAX = 12; // o WhatsApp aceita 12 opções por enquete
const TITULO_MAX = 240; // e 255 letras na pergunta
const PRAZO_TELA = 14 * 86400000; // o mesmo prazo que a limpeza das telas já usava
const PRAZO_CONFIRMA = 2 * 60 * 60000; // confirmação parada perde a validade: a operação pode ter mudado nesse meio-tempo
const PRAZO_REPETIDA = 30 * 1000; // mensagem repetida (reconexão do WhatsApp) não anda o pedido duas vezes
const PRAZO_EXECUCAO = 2 * 60000; // passou disso, o processo caiu no meio: o desfecho é desconhecido
const VOLTA = '☰ Menu principal', CANCELA = '✖️ Cancelar';
const FORA = '⚠️ Não consegui abrir o menu agora. Mande *oi* daqui a um minuto.';
const GASTOS = [['🛒 Mercado', 'mercado'], ['⛽ Combustível', 'combustível'], ['🍔 Comida fora', 'comida'], ['🎉 Lazer', 'lazer'], ['📚 Estudo/Trabalho', 'estudo'], ['💊 Saúde', 'saúde'], ['🏠 Casa e contas', 'casa'], ['🚗 Carro', 'carro'], ['🐱 Gatos', 'gatos'], ['🧱 Construção', 'construção'], ['👕 Roupas', 'roupas'], ['📦 Outros', 'outros']];
const VALORES = [10, 20, 30, 50, 100, 150, 200];

/** Assinatura curta e estável de uma operação (não é segurança: é para saber se ainda é a mesma coisa mostrada). */
function assinatura(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v) || '';
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36) + ':' + s.length;
}

/** Tira das respostas as frases que mandam digitar comando ("Para desfazer: *apagar conta 3*."): aqui tudo é toque. */
function semDicas(texto) {
  // comando = texto em negrito que começa com letra minúscula; valor e nome em negrito ficam
  const dica = /^[_(]*(use|para|quando|veja|escreva|mande|diga|responda|detalhes|se já tiver|avisos por tipo)\b[^*]*\*[a-zà-ú][^*]*\*/i, solto = /\*[a-zà-ú][^*]*\*/;
  const noMeio = /\s*[;,(]\s*(?:para [a-zà-ú ]+, )?(?:use|ou|responda|mande|diga) \*[a-zà-ú][^*]*\*\)?/g;
  const linhas = String(texto).split('\n').map((l0) => {
    const l = l0.replace(noMeio, '');
    const frases = l.split(/(?<=[.!?)_*])\s+(?=[_(]*[A-ZÀ-Ú])/);
    const ficam = frases.filter((x) => !(dica.test(x) && solto.test(x)));
    return ficam.length === frases.length ? l : (ficam.length ? ficam.join(' ') : null);
  }).filter((l) => l !== null);
  return linhas.join('\n').replace(/\n{3,}/g, '\n\n').trim() || String(texto);
}

/** Por que deu errado, em palavras simples: o detalhe técnico fica no log (T-0016 W4). */
function motivoSimples(e) {
  const m = String((e && e.message) || e || '');
  if ((e && e.limiteUso) || /limit|limite de uso/i.test(m)) return 'o limite de uso da IA estourou';
  if (/tempo esgotado|timeout|timed? out|demor/i.test(m)) return 'demorou demais';
  if (/ECONN|ENOTFOUND|ETIMEDOUT|fetch failed|network|socket|\brede\b|conex[ãa]o/i.test(m)) return 'a conexão falhou';
  return 'deu um erro inesperado';
}

// ---------------------------------------------------------------- mídia que não dá mais para ler (T-0016 W5)
// O arquivo chega na mensagem, mas o WhatsApp apaga a mídia depois de um tempo e o processo pode reiniciar
// enquanto o dono escolhe o que é a foto. Em vez de sumir com a foto em silêncio, dizer o que reenviar.
const DICA_DE_REENVIO = {
  fotoRefeicao: 'Mande a foto do prato de novo — sozinha, com ou sem a legenda *comi ...* — e toque em *O que eu comi*.',
  fotoProduto: 'Mande a foto do produto de novo, de perto, mostrando a embalagem e a etiqueta de preço — ou já com a legenda *mercado*.',
  fotoNota: 'Mande a foto da nota de novo, reta e inteira — ou já com a legenda *nota*.',
};
function oQueReenviar(uso) {
  return DICA_DE_REENVIO[uso] || 'Mande a foto de novo. Para eu já processar sem perguntar, use a legenda *nota* (nota fiscal), *mercado* (produto) ou *comi ...* (refeição).';
}
/** A notícia de que o arquivo não existe mais; sempre junto do que reenviar. */
function textoMidiaPerdida(uso) {
  return `📷 Não consigo mais abrir aquela foto: o robô reiniciou (ou o WhatsApp já apagou o arquivo). ${oQueReenviar(uso)}`;
}
/** A leitura falhou agora (mídia indisponível, IA fora do ar): diz o motivo em palavras simples e o que reenviar. */
function textoMidiaFalhou(uso, e) {
  const m = String((e && e.message) || e || '');
  if (/baixar|download|m[íi]dia|arquivo|expirad|indispon|not found|404|ENOENT/i.test(m)) {
    return `📷 Não consegui baixar a foto que você mandou (o WhatsApp apaga a mídia depois de um tempo). Nada foi anotado. ${oQueReenviar(uso)}`;
  }
  return `📷 Não consegui ler a foto agora (${motivoSimples(e)}). Nada foi anotado. ${oQueReenviar(uso)}`;
}
/** O que já foi reconhecido na foto (para pedir só o dado que faltou). */
function resumoReconhecido(info, preco) {
  if (!info) return '';
  const partes = [];
  if (info.produto) partes.push(`*${curto(info.produto, 40)}*${info.marca ? ` (${curto(info.marca, 30)})` : ''}`);
  else if (info.marca) partes.push(`marca *${curto(info.marca, 30)}*`);
  const qtd = [info.quantidade, info.unidade].filter(Boolean).join(' ');
  if (qtd) partes.push(qtd);
  if (Number(preco) > 0) partes.push(brl(preco));
  return partes.join(', ');
}

/**
 * perguntar(titulo, opcoes) -> código da enquete (ou null); cmd(texto) -> resposta de um comando da ponte;
 * f = funções que o menu chama direto.
 */
/** Horário escrito ou falado: "15:30", "15h30", "15h", "15", "3 da tarde", "3 e meia da tarde". null = não entendi. */
function lerHora(t) {
  const n = normalizarOpcao(t).replace(/[.]+$/, '').replace(/^(?:ate )?(?:as|a) /, '').trim();
  if (/^meio dia$/.test(n)) return '12:00';
  const m = n.match(/^(\d{1,2})(?:\s*(?:h|horas?|e)?\s*(\d{2}|meia))?(?:\s*(?:h|horas?|min|minutos))?(?:\s*e meia)?(?:\s*(?:da|de)\s*(manha|tarde|noite))?$/);
  if (!m) return null;
  let h = Number(m[1]); const mi = m[2] === 'meia' || /e meia/.test(n) ? 30 : Number(m[2] || 0);
  if (/tarde|noite/.test(m[3] || '') && h < 12) h += 12;
  return h > 23 || mi > 59 ? null : `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

function criarMenu({ estado, salvarEstado, perguntar, cmd, f = {}, log = () => {}, aoNaoEntender = () => {}, porta = 'número de avisos' }) {
  const M = (estado.menuAvisos = estado.menuAvisos || {});
  M.telas = M.telas || {};
  const fotos = new Map(); // id -> mensagem viva (só na memória: o objeto do WhatsApp não vai para o estado)
  // O que foi mandado fica no estado (id, tipo e hora) para, depois de reiniciar, explicar o que reenviar em vez de
  // dizer só "não tenho mais essa foto". Nunca guarda o arquivo nem o objeto da mensagem.
  const fotosPend = () => (M.fotos = M.fotos || []);
  const lembrarFoto = (id, tipo) => {
    const agora = Date.now();
    M.fotos = [...fotosPend().filter((x) => agora - (Number(x.em) || 0) < PRAZO_TELA), { id, tipo, em: agora }].slice(-10);
  };
  const esquecerFoto = (id) => { M.fotos = fotosPend().filter((x) => x.id !== id); };
  let seq = 0, seqCorte = 0;
  // A passagem do relógio não prova que uma promessa local terminou.
  const formulariosEmExecucao = new Set();

  // ---------------------------------------------------------------- telas
  const c = (texto, comando, volta) => ({ texto, cmd: comando, volta });
  const v = (texto, tela) => ({ texto, tela });
  const fm = (texto, form, dados) => ({ texto, form, dados });
  const fn = (texto, nome, args = [], volta) => ({ texto, fn: nome, args, volta });
  const sim = (texto, pergunta, acao) => ({ texto, confirma: pergunta, acao });
  const ocultos = () => (M.ocultos = M.ocultos || []);
  const lista = (nome) => { const l = f[nome] ? f[nome]() || [] : []; return /^contatos/.test(nome) ? l.filter((a) => !ocultos().includes(a)) : l; }; // contato tirado da lista some de todas as telas
  const semTipo = () => { // a mesma loja é uma pergunta só: a resposta vale para as outras
    const vistas = new Set(), chave = (g) => String(g.estab || '#' + g.id).toLowerCase();
    return (x().gastos || []).filter((g) => g.banco && g.valor > 0 && g.cat === 'outros' && !g.confirmado).sort((a, b) => String(b.dia).localeCompare(String(a.dia))).filter((g) => !vistas.has(chave(g)) && vistas.add(chave(g)));
  };
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  /**
   * Pergunta sobre um gasto com o contexto que já se sabe (loja, data, forma de pagamento e o que o
   * banco contou), sem repetir o que já está no detalhe e sem cortar a pergunta no fim.
   */
  const perguntaGasto = (s, fim) => {
    const detalhe = String(s.detalhe || '').replace(/\s+/g, ' ').trim();
    const tem = (t) => !!t && semAcento(detalhe).includes(semAcento(t));
    const loja = curto(s.estab || s.desc || '', 40);
    const partes = [];
    if (loja) partes.push(loja);
    partes.push(brl(s.valor));
    if (s.empresa && !tem(curto(s.empresa, 40)) && semAcento(s.empresa) !== semAcento(loja)) partes.push(`Empresa: ${curto(s.empresa, 40)}`);
    if (s.ramo && !tem(curto(s.ramo, 40))) partes.push(`Ramo: ${curto(s.ramo, 40)}`);
    const dia = String(s.dia || s.data || '').slice(0, 10), ddmm = /^\d{4}-\d{2}-\d{2}$/.test(dia) ? diaMes(dia) : '';
    if (ddmm && !tem(ddmm)) partes.push(`dia ${ddmm}`);
    const pagamento = s.cartao || s.formaPagamento;
    if (pagamento && !tem(curto(pagamento, 30)) && !/cart[ãa]o|d[ée]bito|cr[ée]dito|pix|dinheiro/i.test(detalhe)) partes.push(`pago com ${curto(pagamento, 30)}`);
    const ini = partes.join(', ') + '.';
    const sobra = TITULO_MAX - 20 - ini.length - fim.length;
    const d = detalhe ? ` ${detalhe.charAt(0).toUpperCase()}${detalhe.slice(1)}.` : '';
    return ini + (d && sobra > 12 ? curto(d, sobra) : '').replace(/^(?=\S)/, ' ') + ' ' + fim;
  };
  const conversas = () => lista('conversas');
  const semPerfil = () => { const p = lista('perfis'); return p.length > 1 ? {} : { perfil: p.length ? p[0][1] : '' }; }; // só pergunta em nome de quem se há escolha
  const contas = () => (f.contas ? f.contas() : { aPagar: [], aReceber: [] });
  const x = () => estado.extras || {};
  const produtos = () => (estado.mercadoProd || {}).itens || [];
  const compromissos = () => ((estado.compromissos || {}).itens || []).slice().sort((a, b) => String(a.quando).localeCompare(String(b.quando)));
  const nomeConta = (l) => `${curto(l.nome, 35)}: ${brl(l.valor)}, dia ${diaMes(l.data)}`;

  const TELAS = {
    principal: { titulo: 'O que você quer ver?', itens: () => [
      v('💰 Dinheiro', 'dinheiro'), v('🧾 Contas de casa', 'contas'), v('📅 Agenda e lembretes', 'agenda'), v('💊 Saúde', 'saude'),
      v('🛒 Mercado e compras', 'mercado'), v('✂️ Corte de cabelo', 'corte'), v('🗣️ Resolver com um contato', 'resolver'), v('💬 Empresas', 'empresas'), v('☀️ Hoje e resumos', 'resumos'),
      v('🔔 Avisos', 'avisos'), v('⚙️ Robô', 'robo'), v('📁 Documentos e melhorias', 'documentosMelhorias')] },
    documentosMelhorias: { titulo: '📁 Documentos e melhorias', pai: 'principal', itens: () => [v('📄 Documentos', 'documentos'), v('🛠️ Melhorias', 'melhorias')] },
    documentos: { titulo: '📄 Documentos', pai: 'documentosMelhorias', itens: () => [
      fn('📖 Como ler, guardar ou recuperar', 'guiaDocumentos'), c('📋 Pedidos recentes', 'pedidos whatsapp'),
      ...(f.operacoesDocumentos?.() === true ? [c('🔐 Autorizações pendentes', 'autorizacoes pendentes'), c('🔬 Pesquisas e relatórios', 'pesquisas')] : [])] },
    melhorias: { titulo: '🛠️ Melhorias', pai: 'documentosMelhorias', itens: () => [fn('📖 Como acompanhar', 'guiaMelhorias')] },

    dinheiro: { titulo: '💰 Dinheiro', itens: () => [
      c('💵 Quanto posso gastar', 'livre'), fn('🔮 Próximo mês', 'projecao'), c('🏦 Saldo', 'saldo'), c('📄 Extrato', 'extrato'),
      c('📊 Balanço completo', 'balanco'), c('🧺 Gastos do mês', 'gastos'), c('↕️ Entrou e saiu por mês', 'mes a mes'),
      c('🔁 Assinaturas', 'assinaturas'), fm('✍️ Anotar um gasto', 'gasto'), v('⛽ Combustível', 'combustivel'), v('🗂️ Acertar gastos', 'acertar')] },
    combustivel: { titulo: '⛽ Combustível', pai: 'dinheiro', itens: () => [c('Ver o mês', 'combustivel'), fm('Abasteci', 'abasteci'), fm('Me devolveram', 'devolveram')] },
    acertar: { titulo: '🗂️ Acertar gastos', pai: 'dinheiro', itens: () => [v(`❔ Gastos sem tipo (${semTipo().length})`, 'semTipo'), fn('🔄 Descobrir os tipos de novo', 'reclassificar', [], 'acertar'), v('💬 Explicar uma saída do banco', 'explicar'), v('🏷️ Trocar o tipo de um gasto', 'trocar'), v('🗑️ Apagar um gasto', 'apagarGasto'), fm('🚧 Limite por mês', 'limite')] },
    semTipo: { titulo: 'Qual gasto você quer dizer o que foi?', pai: 'acertar', vazio: '✅ Nenhum gasto sem tipo.', itens: () => semTipo().map((g) => v(`${curto(g.estab || g.desc, 35)}: ${brl(g.valor)}, ${diaMes(g.dia)} (${g.id})`, 'semTipo1:' + g.id)) },
    semTipo1: { titulo: (n) => { const g = (x().gastos || []).find((y) => y.id === Number(n)); return g ? perguntaGasto(g, 'O que foi?') : 'O que foi?'; }, pai: 'semTipo', itens: (n) => GASTOS.map(([t, k]) => c(t, `categoria ${n} ${k}`, 'semTipo')) },
    explicar: { titulo: 'Qual saída você quer explicar?', pai: 'acertar', vazio: '✅ Nenhuma saída sem explicação.', itens: () => lista('pendentes').map((s) => v(`${curto(s.desc, 35)}: ${brl(s.valor)} (${s.n})`, 'explicar1:' + s.n)) },
    explicar1: { titulo: (n) => { const s = lista('pendentes').find((y) => y.n === Number(n)); return s ? perguntaGasto(s, 'O que foi?') : 'O que foi?'; }, pai: 'explicar', itens: (n) => [...GASTOS.map(([t, k]) => c(t, `explico ${n} ${k}`, 'explicar')), c('Ignorar', `explico ${n} ignorar`, 'explicar')] },
    trocar: { titulo: 'Qual gasto está com o tipo errado?', pai: 'acertar', vazio: 'Nenhum gasto anotado.', itens: () => (x().gastos || []).slice(-30).reverse().map((g) => v(`${curto(g.desc || g.cat, 30)}: ${brl(g.valor)}, ${g.cat} (${g.id})`, 'trocar1:' + g.id)) },
    trocar1: { titulo: (n) => { const g = (x().gastos || []).find((y) => y.id === Number(n)); return g ? perguntaGasto(g, `Está em ${g.cat}. Qual é o certo?`) : 'Qual é o certo?'; }, pai: 'trocar', itens: (n) => GASTOS.map(([t, k]) => c(t, `categoria ${n} ${k}`, 'trocar')) },
    apagarGasto: { titulo: 'Qual gasto apagar?', pai: 'acertar', vazio: 'Nenhum gasto anotado.', itens: () => (x().gastos || []).slice(-30).reverse().map((g) => sim(`${curto(g.desc || g.cat, 35)}: ${brl(g.valor)} (${g.id})`, `Apagar o gasto ${curto(g.desc || g.cat, 60)}, ${brl(g.valor)}?`, c('🗑️ Sim, apagar', 'apaga gasto ' + g.id))) },

    contas: { titulo: '🧾 Contas de casa', itens: () => [
      c('💸 O que falta pagar', 'a pagar'), v('✅ Marcar como paga', 'pagar'), v('💰 Marcar como recebida', 'receber'), c('📒 Contas do mês', 'contas'),
      c('🧾 Boletos e códigos', 'boletos'), v('🔎 Buscar uma fatura', 'fatura'), fm('➕ Nova conta', 'conta', { tipo: 'despesa' }), fm('➕ Nova entrada', 'conta', { tipo: 'entrada' }),
      v('🗑️ Apagar uma conta', 'apagarConta'), c('🏠 Financiamento da casa', 'financiamento'), c('⚡ Consumo de energia', 'energia')] },
    pagar: { titulo: 'Qual conta você já pagou?', pai: 'contas', vazio: '✅ Nenhuma conta em aberto.', itens: () => contas().aPagar.map((l) => c(nomeConta(l), 'paguei ' + l.n)) },
    receber: { titulo: 'O que você recebeu?', pai: 'contas', vazio: '✅ Nada a receber.', itens: () => contas().aReceber.map((l) => c(nomeConta(l), 'recebi ' + l.n)) },
    apagarConta: { titulo: 'Qual conta apagar?', pai: 'contas', vazio: 'Nenhuma conta em aberto.', itens: () => [...contas().aPagar, ...contas().aReceber].map((l) => sim(nomeConta(l), `Apagar ${nomeConta(l)}?`, c('🗑️ Sim, apagar', 'apagar conta ' + l.n))) },
    fatura: { titulo: 'Qual fatura eu busco agora?', pai: 'contas', itens: () => [fn('⚡ Energia (Celesc)', 'buscarFatura', ['energia']), fn('💧 Água (Casan)', 'buscarFatura', ['agua']), fn('🌐 Internet (Unifique)', 'buscarFatura', ['internet'])] },

    agenda: { titulo: '📅 Agenda e lembretes', itens: () => [
      c('📋 Ver a agenda', 'agenda'), fm('⏰ Novo lembrete', 'lembrete'), fm('🎂 Aniversário', 'aniversario'), fm('📌 Prazo', 'prazo'), fm('🛠️ Manutenção', 'manutencao'),
      v('📤 Agendar mensagem', 'agendar'), v('📅 Mudar o dia de um lembrete', 'mudarDia'), v('📍 Pôr endereço', 'endereco'), v('🗑️ Apagar da agenda', 'apagarAgenda'), v('🔕 Não perturbe', 'silencio')] },
    agendar: { titulo: 'Mensagem para quem?', pai: 'agenda', vazio: 'Nenhum contato ligado ao robô.', itens: () => lista('contatos').map((a) => fm(a, 'mensagem', { para: a })) },
    mudarDia: { titulo: 'Mudar o dia de qual lembrete?', pai: 'agenda', vazio: 'Nenhum lembrete na agenda.', itens: () => compromissos().filter((i) => i.tipo === 'lembrete').map((i) => fm(`${curto(i.texto)} (${i.id})`, 'mudarLembrete', { id: i.id })) },
    endereco: { titulo: 'Endereço de qual compromisso?', pai: 'agenda', vazio: 'Nenhum lembrete na agenda.', itens: () => compromissos().filter((i) => i.tipo === 'lembrete').map((i) => fm(`${curto(i.texto)} (${i.id})`, 'local', { id: i.id })) },
    apagarAgenda: { titulo: 'O que apagar da agenda?', pai: 'agenda', vazio: 'A agenda está vazia.', itens: () => compromissos().map((i) => sim(`${curto(i.texto)} (${i.id})`, `Apagar "${curto(i.texto, 100)}"?`, c('🗑️ Sim, apagar', 'apaga ' + i.id))) },
    silencio: { titulo: '🔕 Não perturbe', pai: 'agenda', itens: () => [c('Como está', 'nao perturbe'), c('Das 21h às 8h', 'nao perturbe 21-8'), c('Das 22h às 7h', 'nao perturbe 22-7'), c('Das 23h às 7h', 'nao perturbe 23-7'), c('Das 0h às 8h', 'nao perturbe 0-8'), c('Desligar', 'nao perturbe desligar')] },

    saude: { titulo: '💊 Saúde', itens: () => [v('💊 Remédio', 'remedio'), v('💧 Água', 'agua'), v('🍽️ Comida', 'comida')] },
    remedio: { titulo: '💊 Remédio', pai: 'saude', itens: () => [c('Tomei', 'tomei'), c('Não tomei', 'nao tomei'), c('Como está', 'remedio'), c('Teve hoje', 'teve hoje'), c('Teve ontem', 'teve ontem')] },
    agua: { titulo: '💧 Água', pai: 'saude', itens: () => [c('Bebi 250 ml', 'bebi 250'), c('Bebi 300 ml', 'bebi 300'), c('Bebi 500 ml', 'bebi 500'), c('Bebi 1 litro', 'bebi 1000'), c('Quanto já bebi', 'agua'), c('Desfazer o último copo', 'desfaz copo'), v('Ajustar os avisos', 'aguaAvisos')] },
    aguaAvisos: { titulo: '💧 Avisos de água', pai: 'agua', itens: () => [c('Ligar os avisos', 'agua ligar'), c('Pausar os avisos', 'agua pausar'), c('A cada 1 hora', 'agua a cada 60 min'), c('A cada 1 hora e meia', 'agua a cada 90 min'), c('A cada 2 horas', 'agua a cada 120 min'), c('Das 8h às 20h', 'agua das 8 as 20'), c('Das 9h às 21h', 'agua das 9 as 21'), c('Meta de 2 litros', 'meta agua 2000'), c('Meta de 2,5 litros', 'meta agua 2500'), c('Meta de 3 litros', 'meta agua 3000')] },
    comida: { titulo: '🍽️ Comida', pai: 'saude', itens: () => [fm('Anotar o que comi', 'refeicao'), c('Calorias de hoje', 'calorias'), c('Calorias de ontem', 'calorias ontem'), c('Refeições de hoje', 'refeicoes'), sim('Desfazer a última refeição', 'Apagar a última refeição anotada?', c('🗑️ Sim, apagar', 'desfaz refeicao')), v('Meta por dia', 'meta')] },
    meta: { titulo: 'Meta de calorias por dia', pai: 'comida', itens: () => [c('Calcular por peso e altura', 'meta calorias automatica'), ...[1500, 1800, 2000, 2200, 2500, 3000].map((n) => c(n + ' kcal', 'meta calorias ' + n))] },

    mercado: { titulo: '🛒 Mercado e compras', itens: () => [
      c('📋 Lista de compras', 'estoque'), v('🧺 Acabou ou comprei', 'estoque'), fm('➕ Pôr item na lista', 'item'), fm('🔎 Procurar oferta', 'oferta'), v('🏷️ Produtos que acompanho', 'produtos'),
      c('📖 Ler encarte do Fort', 'encarte fort'), c('🛒 Meu carrinho', 'carrinho'), fm('⚖️ Comparar um produto', 'comparar'), v('📦 Encomendas', 'encomendas'), v('🔗 Preço de um link', 'links')] },
    estoque: { titulo: 'Qual item?', pai: 'mercado', vazio: 'A lista está vazia.', itens: () => lista('estoque').map((e) => v(`${curto(e.nome, 40)}: ${e.estado}`, 'item:' + e.nome)) },
    item: { titulo: (n) => curto(n, 60), pai: 'estoque', itens: (n) => [fn('✅ Comprei, tem', 'marcarEstoque', [n, 'tem'], 'estoque'), fn('🟡 Está acabando', 'marcarEstoque', [n, 'acabando'], 'estoque'), fn('🔴 Acabou', 'marcarEstoque', [n, 'acabou'], 'estoque'), sim('🗑️ Tirar da lista', `Tirar ${curto(n, 60)} da lista?`, fn('🗑️ Sim, tirar', 'tirarEstoque', [n], 'estoque'))] },
    produtos: { titulo: '🏷️ Produtos que acompanho', pai: 'mercado', itens: () => [c('📋 Ver todos', 'produtos'), fm('➕ Acompanhar um produto', 'produto'), ...produtos().map((i) => v(`${curto(i.nome)} (${i.id})`, 'produto:' + i.id))] },
    produto: { titulo: (id) => { const i = produtos().find((y) => y.id === Number(id)); return i ? curto(i.nome, 60) : 'Produto'; }, pai: 'produtos', itens: (id) => [c('🔎 Procurar preço agora', 'busca produto ' + id, 'produtos'), sim('🗑️ Parar de acompanhar', 'Parar de acompanhar este produto?', c('🗑️ Sim, parar', 'tira produto ' + id, 'produtos'))] },
    encomendas: { titulo: '📦 Encomendas', pai: 'mercado', itens: () => [c('📋 Ver todas', 'encomendas'), fm('➕ Nova encomenda', 'rastreio'), ...(x().encomendas || []).map((e) => c(`Chegou: ${curto(e.nome || e.cod, 40)} (${e.id})`, 'entregue ' + e.id))] },
    links: { titulo: '🔗 Preço de um link', pai: 'mercado', itens: () => [c('📋 Ver todos', 'vigias'), fm('➕ Vigiar um link', 'vigia'), ...(x().vigias || []).map((i) => sim(`Parar o nº ${i.id}, alvo ${brl(i.alvo)}`, `Parar de vigiar o link nº ${i.id}?`, c('🗑️ Sim, parar', 'tira vigia ' + i.id)))] },

    corte: { titulo: '✂️ Corte de cabelo', itens: () => [fn('📌 O que está marcado', 'corte', [{ tipo: 'proximo' }]), fn('✂️ Marcar só corte', 'corte', [{ tipo: 'marcar', servico: 'corte' }]), fn('✂️ Marcar corte e barba', 'corte', [{ tipo: 'marcar', servico: 'corte+barba' }]), fn('🧔 Marcar só barba', 'corte', [{ tipo: 'marcar', servico: 'barba' }]), fn('🗑️ Cancelar um horário', 'corte', [{ tipo: 'cancelar' }]), v('🔁 Lembrar de cortar', 'rotina')] },
    rotina: { titulo: 'Lembrar de cortar a cada quantos dias?', pai: 'corte', itens: () => [...[14, 21, 28, 35].map((n) => c(n + ' dias', `corte rotina ${n}`)), c('Não lembrar', 'corte rotina 0')] },

    resolver: { titulo: '🗣️ Com quem eu falo?', itens: () => [...(conversas().length ? [v(`💬 Conversas em andamento (${conversas().length})`, 'conversas')] : []), fm('✍️ Outro contato', 'acharContato'), ...lista('contatosResolver').map((a) => fm(a, 'resolver', { para: a, ...semPerfil() })), ...(lista('contatosResolver').length || ocultos().length ? [v('🗑️ Tirar alguém da lista', 'tirarContato')] : [])] },
    tirarContato: { titulo: 'Toque em quem você quer tirar da lista. A conversa no WhatsApp não é apagada.', pai: 'resolver', vazio: 'A lista está vazia.', itens: () => [...(ocultos().length ? [v(`↩️ Pôr de volta (${ocultos().length})`, 'porContato')] : []), ...lista('contatosResolver').map((a) => ({ texto: '🗑️ ' + a, oculta: a }))] },
    porContato: { titulo: 'Quem volta para a lista?', pai: 'tirarContato', vazio: 'Ninguém foi tirado da lista.', itens: () => ocultos().map((a) => ({ texto: '↩️ ' + a, mostra: a })) },
    conversas: { titulo: '💬 Conversas em andamento', pai: 'resolver', vazio: 'Nenhuma conversa em andamento.', itens: () => conversas().map((y) => v(`${y.pergunta ? '❓ ' : y.pausada ? '⏸️ ' : '▶️ '}${y.apelido}: ${y.pergunta ? 'espera você' : y.pausada ? 'pausada' : 'andando'}`, 'conversa:' + y.apelido)) },
    conversa: { titulo: (a) => { const y = conversas().find((z) => z.apelido === a); return !y ? `${a}: conversa terminada.` : y.pergunta ? `❓ ${a}: ${corpoDaPergunta(y.pergunta, 190)}` : `💬 ${a}: ${y.pausada ? 'conversa pausada.' : 'conversa andando, eu respondo sozinho.'}`; }, pai: 'conversas', itens: (a) => {
      const y = conversas().find((z) => z.apelido === a);
      if (!y) return [];
      return [...(y.pergunta ? [fn(y.rascunho ? '✅ Sim, pode enviar' : '✅ Sim', 'decidir', [a, y.desde, 'sim'], 'resolver'), fn(y.rascunho ? '❌ Não enviar' : '❌ Não', 'decidir', [a, y.desde, 'não'], 'conversa:' + a)] : []),
        fm(y.pergunta ? '✍️ Dizer outra coisa' : '✍️ Dar uma orientação', 'orientar', { para: a, desde: y.desde }), fn('📜 Ver as últimas mensagens', 'ultimas', [a], 'conversa:' + a),
        ...(y.pergunta ? [] : [y.pausada ? fn('▶️ Continuar', 'continuar', [a], 'conversas') : fn('⏸️ Pausar', 'pausar', [a], 'conversa:' + a)]), sim('⏹️ Encerrar', `Encerrar a conversa com ${a}?`, fn('⏹️ Sim, encerrar', 'encerrar', [a], 'resolver'))];
    } },

    empresas: { titulo: '💬 Empresas', itens: () => [v('🗣️ Resolver com um contato', 'resolver'), c('🔖 Protocolos', 'protocolos'), v('📣 Cobrar uma resposta', 'cobrar'), v('↩️ Reabrir atendimento', 'reabrir')] },
    cobrar: { titulo: 'Cobrar quem?', pai: 'empresas', vazio: 'Nenhum contato ligado ao robô.', itens: () => lista('contatos').map((a) => sim(a, `Mandar mensagem para ${a} cobrando resposta?`, c('📣 Sim, cobrar ' + a, 'cobra ' + a, 'empresas'))) },
    reabrir: { titulo: 'Reabrir com quem?', pai: 'empresas', vazio: 'Nenhum contato ligado ao robô.', itens: () => lista('contatos').map((a) => sim(a, `Mandar mensagem para ${a} reabrindo o atendimento?`, c('↩️ Sim, reabrir ' + a, 'reabre ' + a, 'empresas'))) },

    resumos: { titulo: '☀️ Hoje e resumos', itens: () => [c('☀️ Resumo do dia', 'resumo do dia'), c('📅 Agenda de hoje', 'agenda hoje'), c('💸 Contas de hoje', 'o que vence hoje'), c('⏳ O que espera por mim', 'status'), c('👥 Grupos de hoje', 'grupos'), v('📧 E-mail (ler, escrever, acompanhar)', 'email'), c('📈 Relatório da semana', 'relatorio'), c('🔬 Pesquisas', 'pesquisas')] },

    email: { titulo: '📧 E-mail', pai: 'resumos', itens: () => [fm('✍️ Escrever e-mail', 'emailNovo'), fm('🔎 Procurar e-mail', 'emailBuscar'), fm('👀 Acompanhar resposta', 'emailSeguir'), c('📋 O que estou acompanhando', 'acompanhamentos de email'), c('🔄 Verificar respostas agora', 'verificar acompanhamentos'), c('📥 Ler os e-mails recentes', 'emails'), c('❓ Como pedir', 'ajuda email')] },

    avisos: { titulo: '🔔 Avisos', itens: () => [c('📊 Estado da entrega de avisos', 'avisos status'), v('🎚️ Ligar ou desligar', 'tipos'), c('🔔 Ligar todos', 'avisos todos ligar'), sim('🔕 Desligar todos', 'Desligar todos os avisos? Só os seus lembretes continuam.', c('🔕 Sim, desligar todos', 'avisos todos desligar')), v('🌙 Não perturbe', 'silencio')] },
    tipos: { titulo: 'Toque no aviso para ligar ou desligar', pai: 'avisos', itens: () => lista('tiposAviso').map((t) => c(`${t.ligado ? '🔔 Ligado' : '🔕 Desligado'}: ${curto(t.nome, 70)}`, `${t.ligado ? 'desligar' : 'ligar'} aviso ${t.chave}`)) },

    robo: { titulo: '⚙️ Robô', itens: () => [c('📊 Situação', 'status'), c('🤖 Quem está respondendo', 'ia status'), sim('DeepSeek responde tudo', 'Passar todas as respostas para o DeepSeek?', c('Sim, DeepSeek assume', 'ia assumir')), c('Claude volta a responder', 'ia voltar'), c('🪙 Uso das IAs', 'uso'), c('📋 Pedidos recentes', 'pedidos whatsapp'), c('⏳ Pedidos ativos', 'pedidos ativos'), c('⏱️ Desempenho dos pedidos', 'desempenho whatsapp'), c('⏱️ Desempenho das consultas', 'desempenho consultas'), v('💬 O que eu escrevo', 'opcoes')] },
    opcoes: { titulo: 'Toque para ligar ou desligar', pai: 'robo', itens: () => lista('opcoes').map((o) => c(`${o.ligado ? '✅ Ligado' : '⬜ Desligado'}: ${curto(o.nome, 70)}`, `${o.ligado ? 'desligar' : 'ligar'} ${o.chave}`)) },
  };
  const partes = (id) => { const [k, ...r] = String(id).split(':'); return TELAS[k] ? { k, T: TELAS[k], a: r.join(':') } : { k: 'principal', T: TELAS.principal, a: '' }; };
  const tituloDe = (id) => { const { T, a } = partes(id); return typeof T.titulo === 'function' ? T.titulo(a) : T.titulo; };

  /** Manda uma enquete e guarda o que cada opção faz. `extra` diz o prazo e, na confirmação, a que operação ela pertence. */
  const textoDaTela = (T) => `${T.titulo}\n${Object.keys(T.mapa).map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\nPara escolher, escreva *opção ${T.codigo} N* (troque N pelo número).`;
  async function tela(titulo, itens, origem = 'principal', extra = {}) {
    const mapa = Object.create(null), textos = [];
    for (const i of itens) {
      let t = String(i.texto).slice(0, 95);
      for (let n = 2; mapa[t]; n++) t = `${String(i.texto).slice(0, 90)} #${n}`;
      mapa[t] = i; textos.push(t);
    }
    if (textos.length > MAX) log(`! menu: "${titulo}" tem ${textos.length} opções`);
    const agora = Date.now(), quem = f.identidadeMenu?.() || null;
    const codigo = require('node:crypto').randomBytes(4).toString('hex');
    const T = { titulo: String(titulo), codigo, quem, em: agora, origem, mapa, expiraEm: agora + (extra.prazo || PRAZO_TELA), ...(extra.conf ? { conf: extra.conf } : {}) };
    let id = null;
    try { id = await perguntar(curto(titulo, TITULO_MAX) === titulo ? titulo : String(titulo).slice(0, TITULO_MAX), textos); } catch (e) { log(`! menu: ${e.message}`); }
    if (quem && f.identidadeMenu?.() !== quem) return false;
    if (!id) {
      if (!quem || !f.enviarMenuTexto) return false;
      try { if (!(await f.enviarMenuTexto(quem, textoDaTela(T)))) return false; } catch { return false; }
      if (f.identidadeMenu?.() !== quem) return false;
      id = 'texto-' + codigo;
    }
    const ficam = Object.entries(M.telas).filter(([, t]) => agora - t.em < PRAZO_TELA).sort((a, b) => b[1].em - a[1].em).slice(0, 39);
    M.telas = Object.fromEntries(ficam);
    M.telas[id] = T; M.ultimaTela = id;
    salvarEstado();
    return true;
  }

  async function abrir(id = 'principal', pagina = 0, aviso = '') {
    const { k, T, a } = partes(id);
    const todos = T.itens(a);
    if (!todos.length) return comVolta(T.vazio || 'Nada aqui agora.', T.pai || 'principal');
    const fixos = k === 'principal' ? [] : [...(T.pai ? [v('⬅️ Voltar', T.pai)] : []), v(VOLTA, 'principal')];
    const divide = todos.length > MAX - fixos.length;
    const por = MAX - fixos.length - (divide ? 2 : 0);
    const paginas = Math.max(1, Math.ceil(todos.length / por));
    pagina = Math.max(0, Math.min(paginas - 1, Math.trunc(Number(pagina)) || 0));
    const parte = todos.slice(pagina * por, (pagina + 1) * por);
    if (divide && pagina > 0) parte.push({ texto: '⬅️ Página anterior', tela: id, pagina: pagina - 1 });
    if (divide && (pagina + 1) * por < todos.length) parte.push({ texto: '➡️ Próxima página', tela: id, pagina: pagina + 1 });
    const nome = aviso + tituloDe(id);
    // numa pergunta o número da página vai na frente, para ela continuar terminando na pergunta
    const marca = divide ? `página ${pagina + 1}/${paginas}` : '', pergunta = /\?$/.test(nome);
    return (await tela(!marca ? nome : pergunta ? marca + ' · ' + nome : nome + ' · ' + marca, [...parte, ...fixos], id)) ? true : FORA;
  }

  /** Resposta + caminho de volta. Se a resposta é curta, as duas coisas saem numa mensagem só. */
  async function comVolta(texto, id) {
    const { k } = partes(id);
    const opcoes = k === 'principal' ? [v(VOLTA, 'principal'), v('💰 Dinheiro', 'dinheiro')] : [v('⬅️ ' + curto(tituloDe(id).replace(/^[^\p{L}]+/u, ''), 60), id), v(VOLTA, 'principal')];
    const limpo = String(texto).replace(/[*_]/g, '');
    if (limpo.length <= TITULO_MAX && limpo.split('\n').length <= 4 && !/https?:\/\//.test(limpo)) return (await tela(limpo, opcoes, id)) ? true : texto;
    return texto + '\n\nPara abrir outra opção, escreva *menu*.';
  }

  // ---------------------------------------------------------------- pedidos em passos
  const quando = (d) => br(d.dia) + (d.hora ? ' ' + d.hora : '');
  const valor = (n) => Number(n).toFixed(2).replace('.', ',');
  // passo: [campo, tipo, pergunta, opções]. Tudo que grava ou envia passa por um resumo com Sim, menos o que só consulta.
  const FORMS = {
    gasto: { pai: 'dinheiro', passos: [['cat', 'lista', 'Gasto com quê?', GASTOS], ['valor', 'valor', 'Quanto foi?']], resumo: (d) => `Anotar ${brl(d.valor)} em ${d.cat}?`, fim: (d) => cmd(`gastei ${valor(d.valor)} ${d.cat}`) },
    abasteci: { pai: 'combustivel', passos: [['valor', 'valor', 'Quanto abasteceu?', [50, 100, 150, 200, 250, 300]]], resumo: (d) => `Anotar ${brl(d.valor)} de combustível?`, fim: (d) => cmd(`abasteci ${valor(d.valor)}`) },
    devolveram: { pai: 'combustivel', passos: [['valor', 'valor', 'Quanto devolveram?', [20, 50, 100, 150, 200]]], resumo: (d) => `Anotar que devolveram ${brl(d.valor)} do combustível?`, fim: (d) => cmd(`me pagaram ${valor(d.valor)} do combustivel`) },
    limite: { pai: 'acertar', passos: [['cat', 'lista', 'Limite para quê?', GASTOS], ['valor', 'valor', 'Até quanto por mês?', [200, 300, 500, 800, 1000, 1500]]], resumo: (d) => `Avisar quando ${d.cat} passar de ${brl(d.valor)} no mês?`, fim: (d) => cmd(`limite ${d.cat} ${valor(d.valor)}`) },
    conta: { pai: 'contas', passos: [['nome', 'texto', 'Qual é o nome? Ex.: Seguro'], ['valor', 'valor', 'Qual é o valor?', [50, 100, 150, 200, 300, 500, 1000]], ['diaMes', 'diaMes', 'Que dia do mês?'], ['repete', 'lista', 'Repete?', [['🔁 Todo mês', 'sim'], ['Só uma vez', 'nao']]]], resumo: (d) => `${d.tipo === 'entrada' ? 'Nova entrada' : 'Nova conta'}: ${d.nome}, ${brl(d.valor)}, dia ${d.diaMes}, ${d.repete === 'sim' ? 'todo mês' : 'só uma vez'}. Está certo?`, fim: (d) => f.novaConta({ tipo: d.tipo, nome: d.nome, valor: d.valor, dia: d.diaMes, repete: d.repete === 'sim' }) },
    lembrete: { pai: 'agenda', passos: [['dia', 'dia', 'Que dia?'], ['hora', 'horaLivre', 'Quer pôr um horário?'], ['nome', 'texto', 'Lembrar de quê?']], resumo: (d) => `Lembrar em ${br(d.dia)}: ${curto(d.nome, 110)}?\n${d.hora ? `Aviso de hora em hora, só até as ${d.hora}.` : 'Aviso de hora em hora até você dizer que fez, mudar o dia ou cancelar.'}`, fim: (d) => f.extra('compromissos', `lembra ${quando(d)} ${d.nome}`) },
    mudarLembrete: { pai: 'agenda', passos: [['dia', 'dia', 'Para que dia?']], fim: (d) => {
      if (d.revisao && !f.lembreteVigente?.(d.id, d.revisao)) return '⚠️ O lembrete mudou. Abra a agenda e confira o horário atual.';
      return f.extra('compromissos', `muda lembrete ${d.id} ${br(d.dia)}`);
    } },
    mensagem: { pai: 'agenda', passos: [['dia', 'dia', 'Que dia eu mando?'], ['hora', 'hora', 'Que horas?'], ['nome', 'texto', 'Qual é a mensagem?']], resumo: (d) => `Mandar para ${d.para} em ${quando(d)}: "${d.nome}"?`, fim: (d) => f.extra('compromissos', `agendar ${d.para} ${quando(d)} ${d.nome}`) },
    local: { pai: 'agenda', passos: [['nome', 'texto', 'Qual é o endereço?']], resumo: (d) => `Usar o endereço ${d.nome}?`, fim: (d) => f.extra('compromissos', `local ${d.id} ${d.nome}`) },
    aniversario: { pai: 'agenda', passos: [['nome', 'texto', 'De quem é o aniversário?'], ['dia', 'data', 'Em que mês?']], resumo: (d) => `Aniversário de ${d.nome} em ${diaMes(d.dia)}, todo ano?`, fim: (d) => f.extra('compromissos', `aniversario ${d.nome} ${diaMes(d.dia)}`) },
    prazo: { pai: 'agenda', passos: [['nome', 'texto', 'Prazo de quê? Ex.: IPVA'], ['dia', 'data', 'Em que mês vence?'], ['repete', 'lista', 'Repete?', [['Só desta vez', ''], ['Todo mês', 'mensal'], ['Todo ano', 'anual']]]], resumo: (d) => `${d.nome} vence em ${br(d.dia)}${d.repete ? ', ' + (d.repete === 'anual' ? 'todo ano' : 'todo mês') : ''}. Está certo?`, fim: (d) => f.extra('compromissos', `prazo ${d.nome} ${br(d.dia)}${d.repete ? ' ' + d.repete : ''}`) },
    manutencao: { pai: 'agenda', passos: [['nome', 'texto', 'Manutenção de quê? Ex.: óleo do carro'], ['meses', 'lista', 'De quanto em quanto tempo?', [1, 2, 3, 6, 12, 24].map((n) => [n === 1 ? '1 mês' : n + ' meses', String(n)])]], resumo: (d) => `${d.nome} a cada ${d.meses} ${d.meses === '1' ? 'mês' : 'meses'}, contando de hoje?`, fim: (d) => f.extra('compromissos', `manutencao ${d.nome} a cada ${d.meses} ${d.meses === '1' ? 'mes' : 'meses'}`) },
    acharContato: { pai: 'resolver', passos: [['nome', 'texto', 'Qual é o nome ou o número do contato?', 80]], fim: async (d) => {
      const achou = await f.procurarContato(d.nome);
      if (!achou.length) return `Não achei "${d.nome}" nos seus contatos. Mande outro nome ou o número com DDD.`;
      return (await tela(achou.length > 1 ? 'Qual destes?' : 'É este?', [...achou.map((p) => fm(`${curto(p.nome, 50)} (+${p.numero})`, 'resolver', { para: p.nome.replace(/^\+/, ''), numero: p.numero, ...semPerfil(), ...(d.texto ? { tipo: 'outro', nome: d.texto } : {}) })), fm('🔎 Procurar outro', 'acharContato', d.texto ? { texto: d.texto } : {}), v(VOLTA, 'principal')], 'resolver')) ? true : FORA;
    } },
    resolver: { pai: 'resolver', passos: [
      ['tipo', 'lista', (d) => `O que eu faço com ${curto(d.para, 60)}?`, [['🛠️ Resolver um problema', 'problema'], ['❓ Pedir uma informação', 'info'], ['🧾 Pedir a segunda via', 'via'], ['💬 Outro assunto', 'outro']]],
      ['perfil', 'lista', 'Em nome de quem eu falo?', () => lista('perfis')],
      ['nome', 'texto', (d) => ({ problema: 'Conte o problema e o que você quer que aconteça. Pode ser por áudio.', info: 'Qual informação você quer?', via: 'Segunda via de quê? Ex.: internet de dezembro' })[d.tipo] || 'O que eu digo ou peço? Pode ser por áudio.', 1500]],
      resumo: (d) => `Falar com ${curto(d.para, 50)}${(lista('perfis').find((p) => p[1] === d.perfil) || [])[0] ? ' em nome de ' + curto(lista('perfis').find((p) => p[1] === d.perfil)[0], 30) : ''} sobre: ${curto(d.nome, 110)}?`,
      fim: (d) => { M.ocultos = ocultos().filter((y) => y !== d.para); return f.comecarConversa({ para: d.para, numero: d.numero, tipo: d.tipo, texto: d.nome, perfil: d.perfil }); } }, // voltou a falar com ele: volta para a lista
    emailNovo: { pai: 'email', passos: [['para', 'texto', 'Para quem? Ex.: unifamma ou nome@empresa.com'], ['nome', 'texto', 'O que o e-mail deve dizer ou perguntar? Pode ser por áudio.', 1500]], fim: (d) => cmd(`manda email para ${d.para} sobre ${d.nome}`) },
    emailBuscar: { pai: 'email', passos: [['nome', 'texto', 'Procurar de quem ou sobre o quê?']], fim: (d) => cmd(`email de ${d.nome}`) },
    emailSeguir: { pai: 'email', passos: [['nome', 'texto', 'Acompanhar resposta de quem? Ex.: nubank portabilidade']], fim: (d) => cmd(`acompanhar email de ${d.nome}`) },
    orientar: { pai: 'conversas', passos: [['nome', 'texto', (d) => `O que eu faço com ${d.para}?`, 1500]], fim: (d) => (d.desde ? f.decidir(d.para, d.desde, d.nome) : f.orientar(d.para, d.nome)) },
    refeicao: { pai: 'comida', passos: [['nome', 'texto', 'O que você comeu? Escreva, fale ou mande a foto do prato.']], fim: (d) => f.refeicao(d.nome) },
    item: { pai: 'mercado', passos: [['nome', 'texto', 'Qual item está faltando?']], fim: (d) => f.novoItem(d.nome) },
    oferta: { pai: 'mercado', passos: [['nome', 'texto', 'Oferta de qual produto?']], fim: (d) => f.extra('ofertas', 'ofertas ' + d.nome) },
    produto: { pai: 'produtos', passos: [['nome', 'texto', 'Qual produto? Diga a marca e o tamanho, se souber.']], fim: (d) => f.acompanhar(d.nome) },
    precoFoto: { pai: 'produtos', passos: [['valor', 'valor', 'Quanto custou?']], fim: (d) => f.extra('mercado', `preco ${valor(d.valor)}`) },
    nomeFoto: { pai: 'produtos', passos: [['nome', 'texto', 'Qual é o produto da foto?']], fim: async (d) => depoisDoProduto(await f.extra('mercado', `produto ${d.id} ${d.nome}`)) },
    comparar: { pai: 'mercado', passos: [['nome', 'texto', 'Comparar qual produto?']], fim: (d) => cmd('comparar lojas ' + d.nome, f.identidadeMenu?.()) },
    rastreio: { pai: 'encomendas', passos: [['nome', 'texto', 'Mande o código de rastreio.']], confere: (d) => (/^[a-z]{2}\d{9}[a-z]{2}$/i.test(d.nome.replace(/\s/g, '')) ? null : 'Esse código não parece dos Correios (2 letras, 9 números, 2 letras). Mande de novo.'), fim: (d) => f.extra('extras', 'rastreia ' + d.nome.replace(/\s/g, '').toUpperCase()) },
    vigia: { pai: 'links', passos: [['nome', 'texto', 'Mande o link do anúncio.'], ['valor', 'valor', 'Avisar quando chegar a quanto?', [50, 100, 200, 300, 500, 1000]]], confere: (d) => (/^https:\/\/\S+$/i.test(d.nome) ? null : 'Preciso do link completo, começando com https. Mande de novo.'), resumo: (d) => `Avisar quando esse anúncio chegar a ${brl(d.valor)}?`, fim: (d) => f.extra('extras', `vigia ${d.nome} ${valor(d.valor)}`) },
  };
  const passoDe = (F) => FORMS[F.nome] && FORMS[F.nome].passos[F.passo];
  const largar = () => { if (M.form) { M.form = null; salvarEstado(); } };
  /** Formulário que já não existe neste código (estado antigo, do celular): descarta sem perder o menu. */
  function esquecerFormInvalido() {
    if (M.form && !FORMS[M.form.nome]) { M.form = null; salvarEstado(); return true; }
    return false;
  }
  /** O que já veio respondido não é perguntado. */
  const pular = () => { const F = M.form; while (passoDe(F) && (F.fixos || []).includes(passoDe(F)[0])) F.passo += 1; };
  /** De quem é a pergunta que o formulário está mostrando agora. */
  function tituloDoPedido(F) {
    const P = passoDe(F), D = FORMS[F.nome];
    if (!P) return D.resumo(F.dados);
    return typeof P[2] === 'function' ? P[2](F.dados) : P[2];
  }
  /**
   * Em que pé está o formulário: null (andando), 'executando' (a ação está acontecendo agora),
   * 'falhou' (nada foi feito) ou 'desconhecido' (falhou no meio: não dá para afirmar se terminou).
   * Se o processo caiu no meio, 'executando' velho vira 'desconhecido' — nunca some com os dados.
   */
  function situacaoDoPedido(F) {
    if (formulariosEmExecucao.has(F)) return 'executando';
    if (F.desfecho !== 'executando') return F.desfecho || null;
    if (Date.now() - (F.desdeDesfecho || 0) < PRAZO_EXECUCAO) return 'executando';
    F.desfecho = 'desconhecido'; F.motivo = 'o processo reiniciou no meio'; F.tentativa = (F.tentativa || 0) + 1; F.desdeDesfecho = Date.now(); salvarEstado();
    return 'desconhecido';
  }
  async function iniciarForm(nome, dados = {}, aviso = '', origem = porta) {
    M.form = { nome, dados: { ...dados }, passo: 0, fixos: Object.keys(dados), id: Date.now().toString(36) + (++seq), em: Date.now(), origem, quem: f.identidadeMenu?.() || null, tentativa: 0, desfecho: null };
    pular();
    return perguntarPasso('', aviso);
  }

  async function perguntarPasso(sub = '', aviso = '') {
    const F = M.form, P = passoDe(F), D = FORMS[F.nome];
    const r = (texto, val) => ({ texto, resp: val, de: F.id, passo: F.passo });
    const s = (texto, proximo) => ({ texto, sub: proximo, de: F.id, passo: F.passo });
    const tipo = P ? P[1] : 'resumo';
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    let titulo = P ? (typeof P[2] === 'function' ? P[2](F.dados) : P[2]) : '', itens = [];
    F.digita = null; F.em = Date.now(); delete F.desfecho; delete F.desdeDesfecho;
    if (tipo === 'resumo') { titulo = D.resumo(F.dados) + (F.origem && F.origem !== porta ? `\n_${curto(F.origem, 80)}_` : ''); itens = [{ texto: '✅ Sim', conclui: true, de: F.id, versao: assinatura({ formulario: F.nome, dados: F.dados, tentativa: F.tentativa || 0 }) }]; }
    else if (tipo === 'texto') { F.digita = 'texto'; titulo = '✍️ ' + titulo; }
    else if (tipo === 'horaLivre') {
      if (sub === 'escreverHora') { F.digita = 'hora'; titulo = '✍️ Mande o horário. Ex.: 15:30'; }
      else itens = [r('Sem horário (aviso de hora em hora)', ''), s('✍️ Pôr um horário', 'escreverHora')];
    }
    else if (sub === 'digitar') { F.digita = 'valor'; titulo = '✍️ Mande só o valor. Ex.: 35,90'; }
    else if (tipo === 'lista') itens = (typeof P[3] === 'function' ? P[3]() : P[3]).map(([t, val]) => r(t, val));
    else if (tipo === 'valor') itens = [...(P[3] || VALORES).map((n) => r(brl(n), n)), s('✍️ Outro valor', 'digitar')];
    else if (tipo === 'diaMes') {
      if (!sub) itens = [...[1, 5, 10, 15, 20, 25].map((n) => r('Dia ' + n, n)), s('Outro dia', 'faixas')];
      else if (sub === 'faixas') itens = [[1, 8], [9, 16], [17, 24], [25, 31]].map(([a, b]) => s(`Do ${a} ao ${b}`, `dias:${a}:${b}`));
      else { const [a, b] = sub.split(':').slice(1).map(Number); for (let i = a; i <= b; i++) itens.push(r('Dia ' + i, i)); }
    } else if (tipo === 'dia' || tipo === 'data') {
      const vale = (d) => F.nome === 'aniversario' || d >= hoje;
      if (!sub && tipo === 'dia') {
        for (let i = 0; i < 7; i++) { const d = new Date(hoje); d.setDate(d.getDate() + i); itens.push(r(`${i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : SEMANA[d.getDay()]} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}`, iso(d))); }
        itens.push(s('Outro dia', 'meses:0'));
      } else if (!sub || sub.startsWith('meses:')) {
        const ini = Number((sub || 'meses:0').split(':')[1]);
        titulo = 'Em que mês?';
        for (let i = 0; i < 6; i++) { const d = new Date(hoje.getFullYear(), hoje.getMonth() + ini + i, 1); itens.push(s(F.nome === 'aniversario' ? MESES[d.getMonth()] : `${MESES[d.getMonth()]} de ${d.getFullYear()}`, `mes:${d.getFullYear()}:${d.getMonth()}`)); }
        itens.push(ini ? s('⏮️ Primeiros meses', 'meses:0') : s('➡️ Outros meses', 'meses:6'));
      } else if (sub.startsWith('mes:')) {
        const [a, m] = sub.split(':').slice(1).map(Number), n = new Date(a, m + 1, 0).getDate();
        titulo = `Que dia de ${MESES[m]}?`;
        itens = [[1, 8], [9, 16], [17, 24], [25, n]].filter(([, b]) => vale(new Date(a, m, b))).map(([i, b]) => s(`Do ${i} ao ${b}`, `dias:${a}:${m}:${i}:${b}`));
      } else {
        const [a, m, i0, b] = sub.split(':').slice(1).map(Number);
        titulo = `Que dia de ${MESES[m]}?`;
        for (let i = i0; i <= b; i++) { const d = new Date(a, m, i); if (vale(d)) itens.push(r(`${F.nome === 'aniversario' ? 'Dia' : SEMANA[d.getDay()]} ${p2(i)}/${p2(m + 1)}`, iso(d))); }
      }
    } else if (tipo === 'hora') {
      const agora = new Date(), min = agora.getHours() * 60 + agora.getMinutes();
      const ok = (h, mi) => F.dados.dia !== iso(agora) || h * 60 + mi > min; // hoje, só o que ainda não passou
      if (sub.startsWith('min:')) {
        const h = Number(sub.split(':')[1]);
        titulo = `${h}h e quantos minutos?`;
        itens = [0, 5, 10, 15, 20, 30, 40, 45, 50, 55].filter((mi) => ok(h, mi)).map((mi) => r(`${p2(h)}:${p2(mi)}`, `${p2(h)}:${p2(mi)}`));
      } else if (sub.startsWith('horas:')) {
        const h0 = Number(sub.split(':')[1]);
        for (let h = h0; h < h0 + 6; h++) if (ok(h, 55)) itens.push(s(h + 'h', 'min:' + h));
      } else if (sub === 'periodo') itens = [['Madrugada (0h às 5h)', 0], ['Manhã (6h às 11h)', 6], ['Tarde (12h às 17h)', 12], ['Noite (18h às 23h)', 18]].filter(([, h]) => ok(h + 5, 55)).map(([t, h]) => s(t, 'horas:' + h));
      else itens = [...[8, 9, 12, 14, 18, 20].filter((h) => ok(h, 0)).map((h) => r(h + 'h', p2(h) + ':00')), s('Outra hora', 'periodo')];
      if (!itens.length) { // "hoje" já não tem hora livre: volta para o dia
        F.passo = D.passos.findIndex((y) => y[0] === 'dia');
        return perguntarPasso('', 'Hoje não dá mais tempo. ');
      }
    }
    if (itens.length > MAX - 1) itens = sub === 'mais' ? [...itens.slice(MAX - 2), s('⏮️ Voltar ao começo', '')] : [...itens.slice(0, MAX - 2), s('➡️ Ver mais', 'mais')];
    salvarEstado();
    return (await tela(aviso + titulo, [...itens, { texto: CANCELA, cancela: true, de: F.id }, ...(itens.length ? [] : [v(VOLTA, 'principal')])], D.pai, tipo === 'resumo' ? { prazo: PRAZO_CONFIRMA } : {})) ? true : FORA;
  }

  async function responder(val) {
    const F = M.form, D = FORMS[F.nome], P = passoDe(F);
    if (!P) return concluir();
    F.dados[P[0]] = val;
    const erro = P[1] === 'texto' && D.confere ? D.confere(F.dados) : null;
    if (erro) { delete F.dados[P[0]]; return '🤔 ' + erro; }
    F.passo += 1; pular(); F.em = Date.now(); salvarEstado();
    return passoDe(F) || D.resumo ? perguntarPasso() : concluir();
  }
  /**
   * Confirmação, conclusão e resultado desconhecido são coisas diferentes:
   * - confirmado: a ação disse que foi entregue (objeto com `entregue: true`);
   * - concluído: a ação terminou (texto normal, `true`, objeto com `ok: true`);
   * - falhou: a ação disse que não deu (false, null, `ok: false`, `entregue: false`, texto de erro);
   * - desconhecido: a ação lançou erro no meio — pode ter feito ou não.
   */
  function desfechoDe(r) {
    if (r === true) return { estado: 'concluido' };
    if (r === false || r == null) return { estado: 'falhou' };
    if (typeof r === 'object') {
      if (Object.prototype.hasOwnProperty.call(r, 'entregue')) {
        return r.entregue === true
          ? { estado: 'confirmado', canal: r.canal || null }
          : { estado: 'falhou', motivo: r.motivo || r.erro || 'a entrega não foi confirmada' };
      }
      if (r.ok === false) return { estado: 'falhou', motivo: r.motivo || r.texto };
      if (r.estado === 'desconhecido') return { estado: 'desconhecido', motivo: r.motivo };
      if (r.estado === 'falhou') return { estado: 'falhou', motivo: r.motivo };
      if (r.estado === 'concluido' || r.estado === 'confirmado') return { estado: r.estado, canal: r.canal };
    }
    const t = String(typeof r === 'object' ? r.texto || '' : r);
    if (!t.trim()) return { estado: 'falhou' };
    if (/^\s*(?:⚠️|⛔|⌛|❌|🤔)/u.test(t)) return { estado: 'falhou', motivo: t.replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 120) };
    return { estado: 'concluido' };
  }
  /** Passo anterior de verdade (pula os campos que já vieram preenchidos). */
  function passoAnterior(F) {
    const passos = FORMS[F.nome].passos;
    let i = Math.min(Number(F.passo) || 0, passos.length) - 1;
    while (i > 0 && (F.fixos || []).includes(passos[i][0])) i--;
    return Math.max(0, i);
  }
  /**
   * Tela do pedido aberto: de onde ele veio, em que passo está e o que fazer.
   * Voltar mexe nos dados guardados; Continuar mostra a pergunta (ou o resumo) de novo;
   * Cancelar é o único caminho que joga o formulário fora.
   */
  const revisaoPedido = F => assinatura({ id: F.id, passo: F.passo, dados: F.dados, digita: F.digita,
    tentativa: F.tentativa || 0, desfecho: F.desfecho || null });
  async function abrirPedido(aviso = '') {
    const F = M.form;
    if (!F) return abrir();
    const D = FORMS[F.nome];
    if (!D) { largar(); return abrir('principal', 0, '🤔 Aquele pedido antigo não existe mais. '); }
    const sit = situacaoDoPedido(F);
    if (sit === 'executando') return comVolta('⏳ Ainda estou terminando este pedido. Espere a resposta antes de tentar de novo.', D.pai || 'principal');
    const de = F.origem || porta;
    const agora = curto(String(tituloDoPedido(F)).replace(/\s+/g, ' '), 110);
    const problema = sit === 'desconhecido'
      ? `⚠️ Não sei se a última tentativa terminou${F.motivo ? ` (${curto(F.motivo, 50)})` : ''}. Confira antes de repetir; os dados do pedido continuam guardados. `
      : sit === 'falhou' ? `⚠️ A última tentativa não deu certo${F.motivo ? ` (${curto(F.motivo, 50)})` : ''}; nada foi alterado e os dados do pedido continuam guardados. ` : '';
    const titulo = String(`${aviso}📝 Pedido aberto (${de}). ${problema}Agora: ${agora}`).slice(0, TITULO_MAX);
    const itens = [
      ...(F.passo > 0 ? [{ texto: '⬅️ Voltar', pedido: 'voltar' }] : []),
      { texto: sit ? '🔁 Continuar (tentar de novo)' : '▶️ Continuar', pedido: 'continuar' },
      { texto: '✖️ Cancelar', pedido: 'cancelar' },
    ];
    const revisao = revisaoPedido(F);
    return (await tela(titulo, itens.map(i => ({ ...i, dePedido: F.id, revisao })), D.pai || 'principal', { prazo: PRAZO_TELA })) ? true : FORA;
  }
  async function concluir() {
    const F = M.form;
    if (!F) return comVolta('⌛ Esse pedido já terminou. Comece de novo pelo menu.', 'principal');
    const D = FORMS[F.nome];
    if (!D) { largar(); return comVolta('⌛ Esse pedido antigo não existe mais. Nada foi feito. Abra o menu de novo.', 'principal'); }
    if (situacaoDoPedido(F) === 'executando') return comVolta('⏳ Ainda estou terminando este pedido. Espere a resposta antes de tentar de novo.', D.pai || 'principal');
    if (F.quem && f.identidadeMenu?.() !== F.quem) return 'A conversa original mudou. Nada foi executado.';
    F.desfecho = 'executando'; F.desdeDesfecho = Date.now(); F.em = Date.now();
    try {
      if (salvarEstado(true) === false) throw new Error('gravação indisponível');
    } catch {
      F.desfecho = 'falhou'; F.motivo = 'armazenamento indisponível antes da execução';
      return 'Armazenamento indisponível. Nada foi executado. Seus campos continuam no pedido; consulte *menu* antes de tentar novamente.';
    }
    let r = null, erro = null;
    formulariosEmExecucao.add(F);
    try {
      r = await D.fim(F.dados);
    } catch (e) {
      erro = e;
      log(`! menu: ${F.nome}: ${e.message}`);
    } finally { formulariosEmExecucao.delete(F); }
    const d = erro ? { estado: 'desconhecido', motivo: motivoSimples(erro) } : desfechoDe(r);
    if (d.estado === 'confirmado' || d.estado === 'concluido') {
      const aindaEste = M.form === F; // a ação pode ter aberto um pedido novo (foto que pede o nome/preço)
      if (aindaEste) M.form = null;
      // a última fala que respondeu o pedido não pode voltar a valer como comando depois de concluído
      if (F.ultima) M.ultimaConcluida = { chave: F.ultima.chave, em: Date.now() };
      salvarEstado(); // só limpa depois de saber que terminou
      return entregar(r, D.pai, d);
    }
    if (M.form !== F) return comVolta(d.estado === 'desconhecido'
      ? '⚠️ Não sei se o pedido anterior terminou (ele foi trocado no meio). Confira antes de repetir.'
      : '⚠️ O pedido anterior não deu certo e foi trocado no meio. Nada foi feito.', D.pai || 'principal');
    // não limpa antes do desfecho: os campos ficam guardados para conferir, corrigir ou tentar de novo
    F.desfecho = d.estado; F.motivo = d.motivo || ''; F.tentativa = (F.tentativa || 0) + 1; F.desdeDesfecho = Date.now(); F.em = Date.now(); salvarEstado();
    return abrirPedido('⚠️ ');
  }
  /** A foto não mostrou o nome ou o preço: mostra o que foi reconhecido e pergunta só o que falta. */
  async function depoisDoProduto(r) {
    const P = estado.mercadoProd || {}, agora = Date.now(), t = String(r || '');
    const id = (t.match(/produto da foto (\d+)/) || [])[1];
    if (id) {
      const p = (P.fotosPend || []).find((x) => String(x.id) === String(id)) || {};
      const visto = resumoReconhecido(p.info, p.preco);
      return iniciarForm('nomeFoto', { id: Number(id) }, visto ? `Vi ${visto}. ` : '');
    }
    if (P.pendente && agora - P.pendente.em < 60000) return iniciarForm('precoFoto', {}, semDicas(t).replace(/\s*Quanto custou\?.*$/s, '') + ' ');
    return r;
  }
  async function cancelar() {
    const F = M.form;
    if (!F) return abrir();
    if (!FORMS[F.nome]) { largar(); return comVolta('👍 Cancelei um pedido antigo que não existe mais. Nada foi mudado.', 'principal'); }
    const pai = FORMS[F.nome].pai;
    if (situacaoDoPedido(F) === 'executando') return comVolta('⏳ Ainda estou terminando este pedido; não dá para cancelar no meio.', pai);
    const incerto = situacaoDoPedido(F) === 'desconhecido';
    largar(); // o único caminho que descarta os dados
    return comVolta(incerto ? 'Pedido encerrado. O resultado da tentativa anterior é desconhecido; confira o registro antes de repetir.' : '👍 Cancelado. Nada foi mudado.', pai);
  }
  function entregar(r, volta, d) {
    if (r === true) return true; // quem atendeu já respondeu
    const t = r && typeof r === 'object' ? r.texto : r;
    if (d && d.estado === 'confirmado') {
      const canal = d.canal && d.canal !== 'canal' ? ` (${d.canal})` : '';
      return comVolta(`✅ Confirmado${canal}: ${semDicas(String(t || 'ação concluída.'))}`, volta || 'principal');
    }
    return comVolta(t ? semDicas(t) : '🤔 Não deu certo. Nada foi mudado.', volta || 'principal');
  }

  // ---------------------------------------------------------------- entradas
  /** A ação de uma opção, para comparar a operação sem olhar o texto do botão. */
  const acaoDe = (i) => ({ fn: i && i.acao && i.acao.fn, args: i && i.acao && i.acao.args, cmd: i && i.acao && i.acao.cmd });
  /** A confirmação ainda aponta para a mesma tela, o mesmo texto e a mesma ação que foram mostrados? */
  function aindaVale(c) {
    try {
      const { T, a } = partes(c.origem);
      const itens = T.itens ? T.itens(a) : [];
      return itens.some((i) => String(i.texto) === c.texto && String(i.confirma || '') === c.pergunta && assinatura(acaoDe(i)) === c.chave);
    } catch (e) { log(`! menu: conferir confirmação: ${e.message}`); return false; } // na dúvida, não faz
  }
  /** Até quando esta enquete vale. Confirmação vence antes: a operação e o destinatário podem ter mudado. */
  const prazoDe = (T) => T.expiraEm || (Number(T.em) || Date.now()) + (T.conf || Object.values(T.mapa).some((i) => i.unico || i.conclui) ? PRAZO_CONFIRMA : PRAZO_TELA);

  /**
   * Toque numa tela do menu. null = a enquete não é daqui. Devolve texto, { texto, depois } ou true (já mandou outra tela).
   * Enquete vencida não executa nada, e confirmação só executa a mesma operação/destinatário/texto que foi mostrado, uma vez.
   * `quem` é quem votou, quando a camada do WhatsApp sabe: voto de outra pessoa não vale.
   */
  async function tocar(opcao, idEnquete, quem) {
    esquecerFormInvalido();
    const T = idEnquete && M.telas[idEnquete];
    if (!T || !Object.prototype.hasOwnProperty.call(T.mapa, opcao)) return null;
    if (T.quem && (T.quem !== quem || (f.identidadeMenu && f.identidadeMenu() !== T.quem))) return '⛔ Essa opção não pertence a esta conversa. Nada foi feito.';
    if (M.form?.quem && M.form.quem !== quem) return 'Há um pedido de outra conversa. Nenhuma informação ou operação foi acessada.';
    if (Date.now() > prazoDe(T)) return comVolta('⌛ Esse pedido venceu (foi mostrado há tempo demais). Nada foi feito. Abra o menu de novo.', T.origem);
    const a = T.mapa[opcao];
    if (T.opcoesUsadas?.includes(opcao)) return 'Essa opção já foi usada. Escreva *menu* para abrir outra.';
    // confirmação de antes de um pedido em passos: não executa nem joga o pedido fora
    if (M.form && T.conf) return abrirPedido('👆 ');
    if (T.conf) {
      if (T.conf.quem && T.conf.quem !== quem) return comVolta('⛔ Esse pedido não é desta conversa. Nada foi feito.', T.origem);
      if (T.usado) return comVolta('👍 Isso já foi respondido.', T.origem);
      if (a.nao) { T.usado = true; salvarEstado(); return comVolta('👍 Ok, deixei como está.', T.origem); }
      // só a opção que faz alguma coisa é conferida; "Não" e "Menu principal" seguem valendo
      if (a.unico && !aindaVale(T.conf)) { T.usado = true; salvarEstado(); return comVolta('⏳ Isso mudou desde que eu perguntei. Nada foi feito. Abra o menu de novo.', T.origem); }
    }
    // tela do pedido aberto: Voltar, Continuar ou Cancelar
    if (a.pedido) {
      const F = M.form;
      if (!F) return comVolta('⌛ Esse pedido já terminou. Comece de novo pelo menu.', T.origem);
      if (a.dePedido !== F.id || a.revisao !== revisaoPedido(F)) return abrirPedido('⌛ Opção antiga; confira o pedido atual. ');
      const sit = situacaoDoPedido(F);
      if (sit === 'executando') return comVolta('⏳ Ainda estou terminando este pedido. Espere a resposta antes de tentar de novo.', FORMS[F.nome].pai || 'principal');
      if (a.pedido === 'cancelar') return cancelar();
      if (a.pedido === 'voltar') F.passo = passoAnterior(F);
      F.desfecho = null; delete F.desdeDesfecho; delete F.motivo; F.em = Date.now(); salvarEstado();
      return perguntarPasso();
    }
    if (a.de) {
      const F = M.form;
      if (!F || F.id !== a.de) return comVolta('⌛ Esse pedido já terminou. Comece de novo pelo menu.', T.origem);
      if (a.cancela) return cancelar();
      if (situacaoDoPedido(F)) return abrirPedido('👆 ');
      if (a.conclui) {
        // o resumo só vale para os dados que ele mostrou: se o formulário mudou depois, nada é gravado/enviado
        if (a.versao && a.versao !== assinatura({ formulario: F.nome, dados: F.dados, tentativa: F.tentativa || 0 })) return comVolta('⏳ O pedido mudou depois que mostrei o resumo. Nada foi feito. Comece de novo pelo menu.', FORMS[F.nome].pai);
        return passoDe(F) ? perguntarPasso() : concluir();
      }
      if (a.passo > F.passo) return perguntarPasso();
      F.passo = a.passo; // tocou numa pergunta anterior: corrige a partir dali
      return a.sub !== undefined ? perguntarPasso(a.sub) : responder(a.resp);
    }
    // qualquer outro toque com um pedido aberto não pode apagar os campos: mostra o pedido e as saídas
    if (M.form) return abrirPedido('👆 ');
    largar();
    if (a.unico) {
      if (T.usado) return comVolta('👍 Isso já foi respondido.', a.volta || T.origem);
      T.usado = true;
      try {
        if (salvarEstado(true) === false) throw new Error('gravação indisponível');
      } catch { return 'Armazenamento indisponível. Não executei a operação. Abra o menu novamente após resolver a falha.'; }
    }
    if (a.usar) {
      const m = fotos.get(a.foto); fotos.delete(a.foto);
      const sabia = fotosPend().some((x) => x.id === a.foto); esquecerFoto(a.foto); salvarEstado();
      if (a.usar === 'nada') return '👍 Ok.';
      if (!m) return comVolta(sabia ? textoMidiaPerdida(a.usar) : `📷 Não tenho mais aquela foto. ${oQueReenviar(a.usar)}`, 'principal');
      try {
        const r = a.usar === 'fotoProduto' ? await depoisDoProduto(await f.fotoProduto(m)) : await f[a.usar](m);
        return entregar(r, 'principal');
      } catch (e) {
        log(`! menu: foto (${a.usar}): ${e.message}`);
        return comVolta(textoMidiaFalhou(a.usar, e), 'principal');
      }
    }
    if (a.oculta) { if (!ocultos().includes(a.oculta)) ocultos().push(a.oculta); salvarEstado(); return abrir('tirarContato', 0, `✅ Tirei ${a.oculta}. `); }
    if (a.mostra) { M.ocultos = ocultos().filter((y) => y !== a.mostra); salvarEstado(); return ocultos().length ? abrir('porContato', 0, `✅ ${a.mostra} voltou. `) : abrir('resolver', 0, `✅ ${a.mostra} voltou. `); }
    if (a.tela) return abrir(a.tela, a.pagina || 0);
    if (a.form) return iniciarForm(a.form, a.dados);
    if (a.confirma) {
      const conf = { origem: T.origem, texto: a.texto, pergunta: String(a.confirma), chave: assinatura(acaoDe(a)), quem: quem || null };
      return (await tela(a.confirma, [{ ...a.acao, unico: true, volta: a.acao.volta || T.origem }, { texto: '❌ Não', nao: true, unico: true }, v(VOLTA, 'principal')], T.origem, { prazo: PRAZO_CONFIRMA, conf })) ? true : FORA;
    }
    if (a.nao) return comVolta('👍 Ok, deixei como está.', T.origem);
    if (a.fn && typeof f[a.fn] !== 'function') return 'Esta ação está indisponível agora. Nada foi executado. Abra *menu* para escolher outra opção.';
    if (a.fn || a.cmd) {
      if (Date.now() - T.em > PRAZO_CONFIRMA) return 'Essa opção ficou antiga. Abra o menu novamente.';
      (T.opcoesUsadas ||= []).push(opcao);
      try {
        if (salvarEstado(true) === false) throw new Error('gravação indisponível');
      } catch { return 'Armazenamento indisponível. Não executei a operação. Abra o menu novamente após resolver a falha.'; }
      const origem = T.quem || quem || null;
      if (T.quem && f.identidadeMenu && f.identidadeMenu() !== T.quem) return 'A conversa original mudou. Nada foi executado.';
      if (a.fn === 'corte') { // mesma proteção contra repetição das outras ações
        const antes = seqCorte; const r = await f.corte(...(a.args || []));
        return antes === seqCorte ? entregar(r, 'corte') : true;
      }
      const r = a.fn ? await f[a.fn](...(a.args || [])) : await cmd(a.cmd, origem);
      return entregar(r, a.volta || T.origem);
    }
    return null;
  }

  /**
   * Texto escrito ou falado: "oi" abre o menu; se um passo espera texto, é a resposta dele. null = não é do menu.
   * Com um pedido aberto nada é descartado: a saudação ou um texto fora de hora mostra o pedido com
   * Voltar / Continuar / Cancelar. Mensagem repetida depois de reconectar não anda o pedido de novo.
   */
  const SAUDACAO = /^(menu|menu principal|ajuda|comandos?|inicio|comecar|voltar|(oi+|ola|opa|e ai)( (bom dia|boa tarde|boa noite|tudo bem))?|bom dia|boa tarde|boa noite)$/;
  async function texto(t, quem = null) {
    esquecerFormInvalido();
    const entrada = normalizarOpcao(t).replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
    const n = entrada.replace(/^(voltar|pagina anterior|proxima pagina) do menu$/, '$1');
    const F = M.form;
    if (F?.quem && (F.quem !== quem || (f.identidadeMenu && f.identidadeMenu() !== F.quem))) return 'Há um pedido de outra conversa. Nenhuma informação ou operação foi acessada.';
    if (n === 'opcoes' || n === 'menu texto' || /^opcao [a-f0-9]{8} \d{1,2}$/.test(n)) {
      const id = M.ultimaTela, T = M.telas[id];
      if (!T || !T.codigo || (T.quem && T.quem !== quem) || Date.now() > prazoDe(T)) return 'Menu indisponível ou vencido. Escreva *menu* para abrir outro.';
      if (n === 'opcoes' || n === 'menu texto') return textoDaTela(T);
      const [, codigo, pos] = n.split(' ');
      const opcao = Object.keys(T.mapa)[Number(pos) - 1];
      if (codigo !== T.codigo || !opcao || T.textoUsado) return 'Opção inválida, antiga ou já usada. Escreva *opções* para consultar o menu atual.';
      T.textoUsado = true; salvarEstado();
      return tocar(opcao, id, quem);
    }
    if (!F) {
      const atalhos = { principal: 'principal', hoje: 'resumos', ia: 'robo', dinheiro: 'dinheiro', compras: 'mercado', mercado: 'mercado', casa: 'contas', agenda: 'agenda', email: 'email', contatos: 'resolver', avisos: 'avisos', sistema: 'robo', robo: 'robo', saude: 'saude', resumos: 'resumos', empresas: 'empresas', documentos: 'documentos', melhorias: 'melhorias' };
      // Apenas navegação: nunca seleciona comando, confirmação ou formulário por texto genérico.
      if (/^(voltar|pagina anterior|proxima pagina)$/.test(n)) {
        const T = M.telas[M.ultimaTela];
        if (T && (!T.quem || T.quem === quem) && Date.now() <= prazoDe(T) && !T.conf) {
          if (n === 'voltar') {
            const pai = partes(T.origem).T.pai || 'principal';
            return abrir(pai);
          }
          const a = Object.values(T.mapa).find(i => i.tela === T.origem && Number.isInteger(i.pagina) &&
            normalizarOpcao(i.texto).includes(n));
          if (a) return abrir(a.tela, a.pagina);
        }
        return n === 'voltar' ? abrir() : 'Não há essa página no menu atual. Escreva *menu* para navegar.';
      }
      const area = n.match(/^menu (.+)$/)?.[1];
      if (area && Object.hasOwn(atalhos, area)) return abrir(atalhos[area]);
    }
    if (F && /^(cancelar?|deixa|esquece)$/.test(n)) return cancelar();
    const bruto = String(t).replace(/\s+/g, ' ').trim();
    const chave = assinatura(bruto);
    if (!F && M.ultimaConcluida && M.ultimaConcluida.chave === chave && Date.now() - M.ultimaConcluida.em < PRAZO_REPETIDA) return '🔁 Essa mensagem já foi considerada.';
    const sit = F ? situacaoDoPedido(F) : null;
    if (sit === 'executando') return comVolta('⏳ Ainda estou terminando este pedido. Espere a resposta antes de mandar outra coisa.', FORMS[F.nome].pai || 'principal');
    // a mesma fala chegando de novo (reconexão do WhatsApp) não responde o passo seguinte
    if (F && F.ultima && F.ultima.chave === chave && Date.now() - F.ultima.em < PRAZO_REPETIDA && F.passo === F.ultima.proximo) return perguntarPasso('', '🔁 Essa mensagem já foi considerada. ');
    // formulário esperando texto: a fala transcrita é a resposta (até um "bom dia" pode ser a mensagem)
    if (F && F.digita && Date.now() - F.em <= 30 * 60000) {
      if (/^(cancelar?|deixa|esquece)$/.test(n)) return cancelar();
      if (/^(menu|menu principal|ajuda|comandos?|voltar|pagina anterior|proxima pagina)$/.test(n)) return abrirPedido('👋 ');
      const antes = F.passo;
      let r;
      if (F.digita === 'valor') {
        const m = bruto.match(/\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?/);
        const val = m ? Number(/\.\d{3}/.test(m[0]) ? m[0].replace(/\./g, '').replace(',', '.') : m[0].replace(',', '.')) : 0;
        r = val > 0 ? await responder(val) : '🤔 Não achei o valor. Mande só o número. Ex.: 35,90';
      } else if (F.digita === 'hora') {
        const h = lerHora(bruto), ag = new Date();
        r = !h ? '🤔 Não entendi o horário. Mande só ele. Ex.: 15:30'
          : F.dados.dia === iso(ag) && h <= `${p2(ag.getHours())}:${p2(ag.getMinutes())}` ? `🤔 Hoje ${h} já passou. Mande outro horário.`
            : await responder(h);
      } else {
        r = await responder(bruto.slice(0, passoDe(F)[3] || 300));
      }
      if (M.form === F && F.passo !== antes) F.ultima = { chave, em: Date.now(), passo: antes, proximo: F.passo };
      else if (!M.form) M.ultimaConcluida = { chave, em: Date.now() };
      salvarEstado();
      return r;
    }
    if (SAUDACAO.test(n)) return F ? abrirPedido('👋 ') : abrir();
    if (!F) return null;
    return abrirPedido('🤔 '); // texto/áudio fora do passo não joga o pedido fora
  }
  /** "fala com a Unifique e resolve a internet": vira o pedido em passos, já preenchido; só começa depois do Sim. */
  const PEDIDO = /\b(fal(a|ar|e)|convers(a|ar|e)|resolv(e|er|a)|reclam(a|ar|e)|pergunt(a|ar|e)|ped(e|ir)|avis(a|ar|e)|entra em contato|mand(a|ar|e) (uma )?mensagem)\b.{0,60}\b(com|para|pra|pro|ao?|na|no)\b/;
  function naoEntendi(t = '') {
    esquecerFormInvalido();
    const F = M.form;
    if (F) { // não entendeu a fala/texto, mas o pedido continua aberto
      if (situacaoDoPedido(F) === 'executando') return comVolta('⏳ Ainda estou terminando este pedido. Espere a resposta.', FORMS[F.nome].pai || 'principal');
      return abrirPedido('🤔 ');
    }
    largar();
    const n = normalizarOpcao(t);
    if (n.split(/\s+/).length < 4 || !PEDIDO.test(n) || !f.comecarConversa) {
      aoNaoEntender();
      // não entendeu: indica o caminho no menu em vez de só dizer "não entendi"
      const candidatas = [
        ['resolver', /\b(?:contatos?|conversas?|empresas?|protocolos?|cobrar|reabrir|falar com)\b/],
        ['dinheiro', /\b(?:gastos?|gastei|dinheiro|paguei|saldo|extrato|contas?|boletos?|assinaturas?|limites?|orcamentos?)\b/],
        ['agenda', /\b(?:agenda|agendado|lembrete|lembretes|lembrar|compromissos?|aniversarios?|prazos?|manutencao|horarios?|marcado)\b/],
        ['saude', /\b(?:remedios?|agua|comi|comida|calorias?|refeicoes?|peso|saude)\b/],
        ['mercado', /\b(?:mercado|compras?|comprei|comprar|estoque|produtos?|ofertas?|encartes?|encomendas?|carrinho|precos?)\b/],
        ['resumos', /\b(?:resumos?|e ?mails?|relatorios?|pesquisas?|grupos?)\b/],
        ['avisos', /\b(?:avisos?|notificacoes?|perturbe|silencio)\b/],
        ['robo', /\b(?:robo|ia|deepseek|claude|status)\b/],
      ].filter(([,re])=>re.test(n));
      const dica = candidatas.length === 1 ? candidatas[0][0] : null;
      return abrir(dica || 'principal', 0, dica ? '🤔 Não entendi esse pedido. Toque no que você quer: ' : '🤔 Não entendi. ');
    }
    const texto = String(t).replace(/\s+/g, ' ').trim().slice(0, 1500), quem = (f.contatosResolver() || []).filter((a) => ` ${n.replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${normalizarOpcao(a).replace(/[^a-z0-9]+/g, ' ')} `)).sort((a, b) => b.length - a.length)[0];
    return quem ? iniciarForm('resolver', { para: quem, tipo: 'outro', nome: texto, ...semPerfil() }, '', 'pedido escrito no número de avisos') : iniciarForm('acharContato', { texto }, 'Entendi o pedido. ', 'pedido escrito no número de avisos');
  }

  /**
   * Foto sem legenda: pergunta o que é, em vez de adivinhar. A foto fica viva na memória e o que ela era fica no
   * estado: se o processo reiniciar (ou o WhatsApp apagar a mídia), o toque explica o que reenviar em vez de perder.
   * Com pedido aberto, a foto não o descarta — avisa e pede para mandar de novo depois.
   */
  async function foto(msg) {
    esquecerFormInvalido();
    if (M.form && M.form.nome === 'refeicao' && M.form.digita) { // a foto é a resposta do passo "o que você comeu?"
      try {
        const r = await f.fotoRefeicao(msg);
        largar();
        return entregar(r, 'comida');
      } catch (e) { // o pedido continua aberto: nada foi anotado
        log(`! menu: foto da refeição: ${e.message}`);
        return comVolta(textoMidiaFalhou('fotoRefeicao', e), 'comida');
      }
    }
    if (M.form) return abrirPedido('📷 Recebi a foto, mas ainda tem um pedido aberto. Termine ou cancele o pedido e mande a foto de novo. ');
    const tipo = String((msg && msg.type) || 'image');
    if (tipo !== 'image' && tipo !== 'sticker') {
      const rotulo = /pdf|document/i.test(tipo) ? 'arquivo (PDF ou documento)' : /audio|ptt/i.test(tipo) ? 'áudio' : 'vídeo';
      return comVolta(`📎 Recebi um ${rotulo}, não uma foto. Para *nota fiscal, produto ou prato* eu preciso da foto; para documento (PDF, boleto, comprovante) reenvie aqui com a legenda *ler*, *resumir* ou *guardar [título]*.`, 'principal');
    }
    const id = Date.now().toString(36) + (++seq);
    fotos.set(id, msg); if (fotos.size > 10) fotos.delete(fotos.keys().next().value);
    lembrarFoto(id, tipo); salvarEstado();
    const o = [['🍽️ O que eu comi', 'fotoRefeicao'], ['🛒 Produto do mercado', 'fotoProduto'], ['🧾 Nota fiscal', 'fotoNota'], ['Nada, deixa', 'nada']];
    return (await tela('O que é esta foto?', o.map(([t, k]) => ({ texto: t, foto: id, usar: k })))) ? true : FORA;
  }

  /** Tocou em "Mudar o dia" num aviso de lembrete. */
  function mudarLembrete({ id, texto: t, revisao }) {
    esquecerFormInvalido();
    if (M.form) return abrirPedido('👆 Termine ou cancele este pedido antes de mudar o lembrete. ');
    return iniciarForm('mudarLembrete', { id, revisao }, `"${curto(t, 100)}": `);
  }

  return { perguntouCorte: () => { seqCorte++; }, mudarLembrete, abrir, tocar, texto, foto, naoEntendi, telas: TELAS, formularios: FORMS };
}
module.exports = { criarMenu, lerHora, semDicas, PRAZO_CONFIRMA, PRAZO_TELA };
