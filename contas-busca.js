'use strict';
/**
 * Busca das contas de casa (energia, água, internet, lixo): e-mail primeiro e, se não chegou, pede no WhatsApp da empresa.
 *
 * Energia, água e internet: o dono mandou buscar sempre (12/12), no dia da leitura ou emissão; se ainda não saiu, avisa e tenta no dia seguinte.
 * As outras só depois do toque dele ("Pedir ..." / "Sempre pedir ..."). Nunca paga nada.
 * Água: só a da casa dele, pelo chat do site da Casan (casan-chat.js). A fatura da Casan que chega por e-mail é de outra casa: ignorar.
 * Energia por e-mail: só a unidade dele.
 * A conta que chega por WhatsApp só vale se veio da conversa da própria empresa, e o código de barras tem de conferir
 * (dígitos verificadores e valor): boleto trocado é o golpe mais comum.
 * Estado em estado.contas.busca = { <chave>: { apelido, sempre, pedidoEm, depois, chegou: {valor, venc, codigo, pix, em} } }
 */
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const brl = (n) => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const p2 = (n) => String(n).padStart(2, '0');
const diaISO = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const dm = (s) => `${s.slice(8)}/${s.slice(5, 7)}`;
const DIA = 86400000;

const EMPRESAS = {
  energia: { empresa: 'Celesc', conta: 'energia', nome: /^(energia|luz|celesc)/, quem: /celesc/, emails: 'from:celesc-fatura@celesc.com.br newer_than:45d', numero: '554898600067', apelido: 'celesc', site: /^https:\/\/([a-z0-9-]+\.)*celesc\.com\.br\//i }, // número conferido com a conversa que o dono já tinha (PDF de 06/2026); o e-mail também é lido em contas.js (só a unidade dele)
  agua: { empresa: 'Casan', conta: 'água', nome: /^(agua|casan)/, quem: /casan/, emails: null, chat: true, site: /^https:\/\/([a-z0-9-]+\.)*casan\.com\.br\//i },
  internet: { empresa: 'Unifique', conta: 'internet', nome: /^(net|internet|unifique)/, quem: /unifique/, emails: 'from:unifique.com.br newer_than:40d', site: /^https:\/\/([a-z0-9-]+\.)*unifique\.com\.br\//i, dica: 'A resposta automática costuma ser só um botão "Canal exclusivo", que não serve. Nesse caso peça para falar com um atendente e peça o código de barras ou o Pix por escrito. ' },
  lixo: { empresa: 'coleta de lixo', conta: 'lixo', nome: /^(lixo|coleta)/, quem: /lixo|coleta|residuo/, emails: null },
};

// ---------- leitura da fatura ----------
const mod10 = (s) => { let t = 0, p = 2; for (let i = s.length - 1; i >= 0; i--) { const x = Number(s[i]) * p; t += x > 9 ? x - 9 : x; p = p === 2 ? 1 : 2; } return (10 - (t % 10)) % 10; };
const mod11 = (s) => { let t = 0, p = 2; for (let i = s.length - 1; i >= 0; i--) { t += Number(s[i]) * p; p = p === 9 ? 2 : p + 1; } const r = t % 11; return r; };
/** Linha digitável: confere os dígitos e tira o valor. 48 números = conta de consumo; 47 = boleto de banco. null se não conferir. */
function lerCodigo(txt) {
  const d = String(txt || '').replace(/\D/g, '');
  if (d.length === 48 && d[0] === '8') {
    const dez = d[2] === '6' || d[2] === '7', dv = (b) => { if (dez) return mod10(b); const r = mod11(b); return r < 2 ? 0 : 11 - r; };
    const blocos = [0, 12, 24, 36].map((i) => d.slice(i, i + 12));
    if (!blocos.every((b) => dv(b.slice(0, 11)) === Number(b[11]))) return null;
    const barra = blocos.map((b) => b.slice(0, 11)).join('');
    return { codigo: d, valor: d[2] === '6' || d[2] === '8' ? Number(barra.slice(4, 15)) / 100 : null };
  }
  if (d.length === 47) {
    if (mod10(d.slice(0, 9)) !== Number(d[9]) || mod10(d.slice(10, 20)) !== Number(d[20]) || mod10(d.slice(21, 31)) !== Number(d[31])) return null;
    return { codigo: d, valor: Number(d.slice(37)) / 100 || null };
  }
  return null;
}
/** Boleto de 47 números traz o vencimento: dias desde 22/02/2025 (a contagem recomeçou em 1000). */
function vencDoBoleto(d) { const n = d && d.length === 47 ? Number(d.slice(33, 37)) : 0; return n >= 1000 ? diaISO(new Date(2025, 1, 22 + n - 1000, 12)) : null; }
/** Pix copia e cola: confere o código de segurança do fim (CRC16). */
function lerPix(txt) {
  const m = String(txt || '').match(/000201[\s\S]{20,600}?6304[0-9A-Fa-f]{4}/); if (!m) return null;
  const s = m[0]; let c = 0xffff;
  for (const ch of Buffer.from(s.slice(0, -4), 'utf8')) { c ^= ch << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c.toString(16).padStart(4, '0').toUpperCase() === s.slice(-4).toUpperCase() ? s : null;
}
/** Tira vencimento, valor e códigos de um texto (mensagem, e-mail ou PDF já lido). null se faltar vencimento ou valor. */
function lerFatura(texto, hoje = new Date()) {
  const t = String(texto || '').replace(/[*_]/g, ' ').replace(/[ \t ]+/g, ' ');
  let codigo = null;
  for (const m of t.matchAll(/\d[\d .\-]{45,75}\d/g)) { const d = m[0].replace(/\D/g, ''); codigo = lerCodigo(d) || (d.length > 48 && d.length < 52 ? lerCodigo(d.slice(-47)) : null); if (codigo) break; } // o boleto traz o número do banco antes
  const dataBR = '(\\d{2})/(\\d{2})/(\\d{4})', isoDe = (m, i) => (m ? `${m[i + 2]}-${m[i + 1]}-${m[i]}` : null);
  const doBoleto = vencDoBoleto(codigo && codigo.codigo);
  const junto = t.match(new RegExp(dataBR + '\\s*R\\$\\s*(\\d{1,3}(?:\\.\\d{3})*,\\d{2})')); // no PDF, vencimento e total ficam lado a lado
  const v = (doBoleto && ['', doBoleto.slice(8), doBoleto.slice(5, 7), doBoleto.slice(0, 4)]) || junto || t.match(/(?:vencimento|vence(?:r[aá])?|venc\.?)[^\d\n]{0,25}\n?\s*(\d{2})[/.](\d{2})(?:[/.](\d{4}|\d{2}))?/i); if (!v) return null;
  let ano = v[3] ? Number(v[3].length === 2 ? '20' + v[3] : v[3]) : hoje.getFullYear();
  if (!v[3] && Number(v[2]) < hoje.getMonth() + 1 - 6) ano++;
  const venc = `${ano}-${v[2]}-${v[1]}`, data = new Date(venc + 'T12:00:00');
  if (isNaN(data) || diaISO(data) !== venc || Math.abs(data - hoje) > 100 * DIA) return null;
  const va = (junto && isoDe(junto, 1) === venc && ['', junto[4]]) || t.match(/(?:valor|total)[^\d\n]{0,40}\n?\s*R?\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/i) || t.match(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/);
  const escrito = va ? Number(va[1].replace(/\./g, '').replace(',', '.')) : null, valor = escrito || (codigo && codigo.valor);
  if (!valor || valor > 20000) return null;
  // valor do código diferente do escrito: não entrego o código
  const confere = !codigo || codigo.valor == null || Math.abs(codigo.valor - valor) < 0.015;
  // datas da leitura: "anterior  atual  (dias)  próxima" (Celesc) ou "anterior 000902 atual 000911 próxima" (Casan)
  const le = t.match(new RegExp(`${dataBR}\\s+(?:\\d{4,7}\\s*)?${dataBR}\\s+(?:\\d{1,3}\\s+[A-Za-zÀ-ú]+\\s+|\\d{6}\\s*)${dataBR}`));
  const em = t.match(new RegExp(`(?:emiss[aã]o|data do documento)\\s*:?\\s*${dataBR}`, 'i'));
  return { valor, venc, codigo: codigo && confere ? codigo.codigo : null, pix: lerPix(t), suspeito: !confere, ...(le ? { proxima: isoDe(le, 7) } : {}), ...(em ? { emissao: isoDe(em, 1) } : le ? { emissao: isoDe(le, 4) } : {}) };
}

/**
 * contas = módulo contas.js; pedir(apelido, instrucao, numero) começa a conversa; perguntar(titulo, opcoes) faz a enquete;
 * emails(q, n) lê a caixa; enviar(texto) avisa o dono.
 */
function criarBusca({ estado, salvarEstado, contas, pedir = null, pedirNoChat = null, perguntar = async () => false, emails = null, enviar = async () => {}, contatos = () => [], log = () => {} }) {
  const C = (estado.contas = estado.contas || {}), B = (C.busca = C.busca || {});
  const reg = (k) => (B[k] = B[k] || {});
  /** Dados da ligação, tirados das faturas que o dono mandou: { perfil (titular), unidade, cliente, matricula, confere } */
  const dadosDe = (k) => (C.dadosCasa || {})[k] || {};
  const chats = new Map();
  const ROTINA = ['energia', 'agua', 'internet'], naRotina = (k) => ROTINA.includes(k) && !!C.rotinaFaturas;
  const maisUmMes = (s) => { const d = new Date(s + 'T12:00:00'), dia = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return diaISO(d); };
  /** Outra casa da família? Com documento na mão, o endereço tem de ser o da casa dele. */
  const daCasa = (k, t) => { const c = dadosDe(k).confere; return !c || norm(t).includes(norm(c)); };
  const chaveDe = (nome) => Object.keys(EMPRESAS).find((k) => EMPRESAS[k].nome.test(norm(nome)) || EMPRESAS[k].quem.test(norm(nome))) || null;
  /** Contato já cadastrado da empresa: o que o dono ensinou ou um apelido com o nome dela. */
  const apelidoDe = (k) => reg(k).apelido || (contatos().find((a) => EMPRESAS[k].quem.test(norm(a))) || (EMPRESAS[k].numero ? EMPRESAS[k].apelido : null));
  const unidades = () => C.faturasUnidades || ['4.227.202.011-77'];
  const contaDoMes = (k, mes) => (C.lanc || []).find((l) => l.tipo === 'despesa' && l.data.slice(0, 7) === mes && EMPRESAS[k].nome.test(norm(l.nome)));

  /** Contas do mês em aberto, que vencem em até 8 dias e ainda não chegaram. */
  function faltando(hoje = new Date()) {
    const mes = diaISO(hoje).slice(0, 7);
    return Object.keys(EMPRESAS).map((k) => ({ k, l: contaDoMes(k, mes) })).filter(({ k, l }) => {
      if (!l || l.pago || reg(k).naoPedir === mes) return false;
      const c = reg(k).chegou;
      return !(c && c.venc.slice(0, 7) === mes) && !l.daFatura && new Date(l.data + 'T12:00:00') - hoje <= 8 * DIA;
    }).map(({ k, l }) => {
      const E = EMPRESAS[k], usaChat = !!(E.chat && pedirNoChat);
      return { chave: k, conta: E.conta, empresa: E.empresa, vence: l.data, canal: usaChat ? 'chat' : 'whatsapp',
        pedido: usaChat ? chats.has(k) : !!reg(k).pedidoEm && hoje - reg(k).pedidoEm < 3 * DIA, semContato: !usaChat && !apelidoDe(k) };
    });
  }

  const instrucao = (k) => (EMPRESAS[k].dica || '') + (dadosDe(k).cliente ? `O código do cliente é ${dadosDe(k).cliente}. ` : '') + (k === 'energia' ? `A unidade consumidora é ${unidades().join(' ou ')}; só interessa a conta dela. ` : '') + `Pedir a 2ª via da conta de ${EMPRESAS[k].conta} deste mês: quero o valor, o vencimento e o código de barras ou o Pix copia e cola (texto ou PDF). `
    + 'Se for um robô com menu, escolha a opção de 2ª via, fatura ou boleto. Se pedirem o CPF do titular ou o número da unidade/matrícula, use só o que estiver nos dados do perfil; se faltar, pergunte ao dono. '
    + 'Não aceite acordo, parcelamento, troca de plano nem débito automático. Não confirme pagamento. Quando a conta chegar, ou se disserem que não há conta em aberto, conclua.';

  async function pedirConta(k, hoje = new Date()) {
    const E = EMPRESAS[k]; if (!E) return null;
    if (E.chat && pedirNoChat) return pedirPeloChat(k, hoje);
    const ap = apelidoDe(k);
    if (!ap) return `Ainda não sei qual é o WhatsApp da conta de ${E.conta}. Compartilhe o contato no grupo *Meu* e escreva: *contato da ${norm(E.conta)} <nome>*.`;
    if (!pedir) return 'O WhatsApp não está pronto agora. Tente em alguns minutos.';
    const antes = reg(k).pedidoEm; reg(k).pedidoEm = hoje.getTime(); salvarEstado();
    try { await pedir(ap, instrucao(k), contatos().includes(ap) ? '' : EMPRESAS[k].numero || '', dadosDe(k).perfil || ''); } catch (e) { reg(k).pedidoEm = antes; salvarEstado(); log(`! busca ${k}: ${e.message}`); return `Não consegui pedir a conta de ${E.conta}: ${e.message}`; }
    return `📨 Pedi a conta de ${E.conta} para a ${E.empresa}. Aviso quando chegar.`;
  }


  const FALHAS_CHAT = {
    sem_conexao: 'o chat não abriu', sem_sessao: 'o chat não confirmou o início do atendimento',
    sessao_recusada: 'o chat recusou iniciar o atendimento', sem_saudacao: 'o chat abriu, mas não enviou a primeira mensagem',
    sem_retorno: 'o chat parou de responder durante a busca', encerrado: 'o atendimento encerrou antes de enviar a fatura',
    conexao_caiu: 'a conexão caiu durante a busca', prazo_total: 'o atendimento demorou demais',
    precisa_acao: 'o chat apresentou um passo que precisa da sua atenção',
  };

  /** Casan: reaproveita a tentativa em andamento e tenta mais uma vez se o atendimento não chegou a começar. */
  function pedirPeloChat(k, hoje = new Date()) {
    if (chats.has(k)) return chats.get(k);
    const busca = (async () => {
      const E = EMPRESAS[k], e = reg(k), dados = { ...dadosDe(k), matricula: e.matricula || dadosDe(k).matricula };
      e.pedidoEm = hoje.getTime();
      salvarEstado();
      const pedir = async () => {
        try { return await pedirNoChat(k, dados) || { motivo: 'sem_retorno' }; }
        catch { log('! busca água: falha ao abrir o chat'); return { motivo: 'sem_conexao' }; }
      };
      let r = await pedir();
      if (['sem_conexao', 'sem_sessao', 'sem_saudacao'].includes(r.motivo)) r = await pedir();
      const f = r.texto && lerFatura(r.texto, hoje);
      const falha = (chave, texto) => { e.falhaChat = chave; salvarEstado(); return texto; };
      if (f && !daCasa(k, r.texto)) return falha('outro_endereco', 'A Casan apresentou uma fatura de outro endereço. Mantive a conta da sua casa como estava.');
      if (f) {
        delete e.falhaChat; delete e.falhaChatAvisada;
        salvarEstado();
        return registrar(k, f, E.empresa) || `A ${E.empresa} ainda só tem a conta que venceu em ${dm(f.venc)}.`;
      }
      if (r.falta) {
        if (r.falta === 'a matrícula') return falha('falta-matricula', 'A Casan pediu a matrícula da água. Para guardar a matrícula, use *matricula da agua 12345-6*.');
        const primeiroNome = String(dados.titular || '').trim().split(/\s+/)[0];
        const titular = primeiroNome ? ' de ' + primeiroNome : ' do titular';
        return falha('falta-' + r.falta, `A Casan pediu ${r.falta}${titular} para buscar a conta de água. Complete esse dado no perfil do titular.`);
      }
      if (r.motivo === 'sem_fatura' || /sem contas? em aberto/.test(norm(r.parou)) || /nao (?:ha|existem?) contas? em aberto/.test(norm(r.parou))) {
        return falha('sem_fatura', 'Conta de água. A Casan informou que está sem conta em aberto.');
      }
      const motivo = r.motivo || 'sem_retorno';
      return falha(motivo, `Não consegui pegar a conta de água. Na tentativa, ${FALHAS_CHAT[motivo] || 'a busca terminou antes de receber a fatura'}.`);
    })().finally(() => chats.delete(k));
    chats.set(k, busca);
    return busca;
  }

  /** Chegou uma conta: acerta valor e vencimento e entrega o código. Devolve o aviso, ou null se já era conhecida. */
  function registrar(k, f, origem) {
    const r = reg(k), c = r.chegou;
    const prox = f.proxima || (f.emissao ? maisUmMes(f.emissao) : null);
    if (prox && prox > (r.proxima || '')) { r.proxima = prox; r.tentativas = 0; salvarEstado(); }
    if (c && c.venc === f.venc && Math.abs(c.valor - f.valor) < 0.005 && (c.codigo || c.pix || !(f.codigo || f.pix))) return null;
    const l = contaDoMes(k, f.venc.slice(0, 7));
    if (!prox && (!r.proxima || r.proxima <= diaISO())) r.proxima = maisUmMes(diaISO()); // sem data na fatura: daqui a um mês
    r.tentativas = 0; r.chegou = { valor: f.valor, venc: f.venc, codigo: f.codigo, pix: f.pix, em: Date.now() };
    let extra = '';
    if (l && !l.pago) { if (Math.abs(l.valor - f.valor) >= 0.005) { l.previsto = l.valor; l.valor = f.valor; } l.data = f.venc; l.daFatura = true; } else if (l) extra = ' Esta já está marcada como paga.';
    salvarEstado();
    return `📬 Conta de ${EMPRESAS[k].conta}${origem ? ` (${origem})` : ''}: ${brl(f.valor)}, vence ${dm(f.venc)}.${extra}`
      + (l && l.pago ? '' : f.suspeito ? '\n⚠️ O código de barras tem um valor diferente do escrito. Não mando o código: confira com a empresa antes de pagar.' : f.pix ? `\nPix copia e cola:\n${f.pix}` : f.codigo ? `\nCódigo de barras:\n${f.codigo}` : '');
  }

  /** Mensagem de um contato. texto() lê o PDF só quando a conversa é de uma dessas empresas. Devolve true se era conta. */
  async function aoReceber({ apelido, texto = '', documento = null, links = [] }) {
    const k = Object.keys(EMPRESAS).find((x) => apelidoDe(x) === apelido); if (!k) return false;
    let f = lerFatura(texto), tudo = texto;
    // a empresa respondeu só com um botão: o link vai para o dono, e só se for do site dela
    const link = links.find((x) => EMPRESAS[k].site && EMPRESAS[k].site.test(x));
    if (!f && link && reg(k).pedidoEm > Date.now() - 3 * DIA && reg(k).linkEm !== reg(k).pedidoEm) { reg(k).linkEm = reg(k).pedidoEm; salvarEstado(); await enviar(`🔗 A ${EMPRESAS[k].empresa} respondeu com um link para a conta de ${EMPRESAS[k].conta}: ${link}`); return true; }
    if (documento && (!f || !(f.codigo || f.pix))) { const d = await documento().catch((e) => { log(`! busca: ${e.message}`); return ''; }); f = lerFatura(d) || f; tudo += '\n' + d; }
    if (f && k === 'energia') { const un = [...tudo.matchAll(/\b\d{1,2}\.\d{3}\.\d{3}\.\d{3}-\d{2}\b/g)].map((m) => m[0]); if (un.length && !un.some((x) => unidades().includes(x))) { log('busca: conta de energia de outra unidade, não mexi'); return true; } }
    if (f && documento && tudo !== texto && !daCasa(k, tudo)) { log(`busca: conta de ${k} de outro endereço, não mexi`); return true; }
    if (!f || new Date(f.venc + 'T23:59:59') < Date.now() - 10 * DIA) return false;
    const aviso = registrar(k, f, EMPRESAS[k].empresa); if (aviso) await enviar(aviso);
    return true;
  }

  async function lerEmails() {
    if (!emails) return;
    C.buscaLidos = C.buscaLidos || [];
    for (const k of Object.keys(EMPRESAS).filter((x) => EMPRESAS[x].emails)) {
      for (const e of (await emails(EMPRESAS[k].emails, 10)).reverse()) {
        if (C.buscaLidos.includes(e.id)) continue;
        let tudo = e.texto || '';
        for (const p of e.pdfs || []) tudo += '\n' + require('./pdf-texto').textoPdf(await p.ler());
        C.buscaLidos = [...C.buscaLidos, e.id].slice(-100); salvarEstado();
        if (k === 'energia' && !unidades().some((u) => tudo.includes(u))) continue; // só a unidade dele
        const f = lerFatura(tudo); if (!f || new Date(f.venc + 'T23:59:59') < Date.now() - 10 * DIA) continue;
        const aviso = registrar(k, f, 'e-mail'); if (aviso) await enviar(aviso);
      }
    }
  }

  /**
   * Energia, água e internet no dia da leitura/emissão. Uma tentativa por dia; o e-mail já foi lido antes.
   * Não veio: avisa uma vez no dia e tenta no seguinte. Depois de 10 dias para e avisa.
   */
  async function rotina(hoje = new Date(), forcar = false) {
    if (!C.rotinaFaturas) return;
    const dia = diaISO(hoje);
    for (const k of ROTINA) {
      const r = reg(k), E = EMPRESAS[k];
      if (r.proxima && dia < r.proxima) continue;
      if (r.tentouDia === dia && !forcar) {
        if (r.esperando && hoje - r.pedidoEm > 2 * 3600000) { r.esperando = false; salvarEstado(); await enviar(`📭 A conta de ${E.conta} ainda não está disponível. Tento de novo amanhã.`); }
        continue;
      }
      if ((r.tentativas || 0) >= 10 && !forcar) { if (!r.desisti) { r.desisti = true; salvarEstado(); await enviar(`⚠️ Tentei 10 dias e a conta de ${E.conta} não saiu. Parei de pedir. Para voltar, escreva *buscar faturas*.`); } continue; }
      r.tentouDia = dia; r.tentativas = (r.tentativas || 0) + 1; r.desisti = false; r.esperando = false; salvarEstado();
      const antes = r.chegou && r.chegou.em, txt = await pedirConta(k, hoje), chegou = r.chegou && r.chegou.em !== antes;
      if (!chegou && !E.chat && /^📨/.test(txt)) { r.esperando = true; salvarEstado(); log(`busca: pedi a conta de ${k}`); continue; } // a resposta vem pela conversa
      if (E.chat && r.falhaChat) {
        if (!forcar && r.falhaChatAvisada === r.falhaChat) continue;
        await enviar(`📭 ${txt}${r.falhaChat.startsWith('falta-') || r.falhaChat === 'precisa_acao' ? '' : ' Tento de novo amanhã.'}`);
        r.falhaChatAvisada = r.falhaChat; salvarEstado();
        continue;
      }
      await enviar(chegou ? txt : `📭 ${txt}${txt.includes('Me mande') ? '' : ' Tento de novo amanhã.'}`);
    }
  }

  /** De hora em hora, em horário comercial: lê os e-mails e, para o que falta, pergunta uma vez por mês (ou pede direto, se ele já autorizou). */
  async function tique(hoje = new Date()) {
    const h = hoje.getHours(), mes = diaISO(hoje).slice(0, 7);
    if (h < 8 || h >= (C.rotinaFaturas ? 22 : 20)) return;
    try { await lerEmails(); } catch (e) { log(`! busca por e-mail: ${e.message}`); }
    await rotina(hoje); // os atendimentos são robôs: vale todo dia
    if (hoje.getDay() === 0 || h >= 18) return;
    for (const x of faltando(hoje).filter((y) => !naRotina(y.chave))) {
      const r = reg(x.chave); if (x.pedido || x.semContato) continue;
      if (r.sempre) { if (r.pedidoMes === mes) continue; r.pedidoMes = mes; salvarEstado(); await enviar(await pedirConta(x.chave, hoje)); continue; }
      if (r.perguntei === mes) continue;
      if (await perguntar(`A conta de ${x.conta} ainda não chegou (vence perto do dia ${x.vence.slice(8)}). Peço para a ${x.empresa} no WhatsApp?`, [`Pedir conta: ${x.conta}`, `Sempre pedir: ${x.conta}`, `Não pedir: ${x.conta}`])) { r.perguntei = mes; salvarEstado(); }
    }
  }

  /** Toque na enquete ou comando digitado. null = não é comigo. */
  /** O dono pediu uma conta: se já tenho a deste mês em aberto, mostro; senão vou buscar agora. */
  async function buscarUma(qual) {
    const k = chaveDe(qual || ''); if (!k) return 'Qual conta? Busco a de energia, água ou internet.';
    if (EMPRESAS[k].emails && naRotina(k)) await lerEmails().catch((e) => log(`! busca por e-mail: ${e.message}`));
    const c = reg(k).chegou, l = c && contaDoMes(k, c.venc.slice(0, 7));
    if (c && c.venc >= diaISO() && !(l && l.pago)) return `📬 Conta de ${EMPRESAS[k].conta}: ${brl(c.valor)}, vence ${dm(c.venc)}.${c.codigo ? `\nCódigo de barras:\n${c.codigo}` : ''}`;
    return pedirConta(k);
  }
  async function comando(txt) {
    const t = norm(txt).replace(/[^a-z0-9: \-]+/g, ' ').replace(/\s+/g, ' ').trim(); let m;
    if ((m = t.match(/^(pedir|sempre pedir|nao pedir)(?: a)?(?: conta)?(?: d[ea])?:? (.+)$/))) {
      const k = chaveDe(m[2]); if (!k) return null;
      const r = reg(k);
      if (m[1] === 'nao pedir') { r.sempre = false; r.naoPedir = diaISO().slice(0, 7); salvarEstado(); return `👍 Não peço a conta de ${EMPRESAS[k].conta} este mês.`; }
      if (m[1] === 'sempre pedir') { r.sempre = true; r.pedidoMes = diaISO().slice(0, 7); salvarEstado(); }
      delete r.naoPedir;
      return await pedirConta(k) + (r.sempre && m[1] === 'sempre pedir' ? ' Nos próximos meses peço sozinho se ela não chegar.' : '');
    }
    // do jeito que ele fala: "pega a conta de água", "consegue buscar a fatura da celesc pra mim"
    if ((m = t.match(/^(?:oi |por favor |pode |consegue |voce |tenta |tente |quero que )*(?:pega|pegue|pegar|busca|busque|buscar|baixa|baixe|baixar|puxa|puxe|puxar|traz|traga|trazer|consulta|consulte|consultar)(?: pra mim| ai| a| minha| ultima| nova| segunda via| 2a? via| d[ea])* (?:conta|fatura|boleto)(?: d[aeo])? ([a-z ]{3,20}?)(?: de casa| do mes| agora| hoje| pra mim| para mim| por favor)*$/))) { const k = chaveDe(m[1]); if (k) return buscarUma(k); }
    if (/^buscar (as )?(faturas|contas)( agora)?$/.test(t)) { if (!C.rotinaFaturas) return null; for (const k of ROTINA) { reg(k).tentativas = 0; } await lerEmails().catch((e) => log(`! busca por e-mail: ${e.message}`)); await rotina(new Date(), true); return '🔎 Procurei as faturas.\n' + await comando('boletos'); }
    if ((m = t.match(/^matricula d[ao] (?:agua|casan) ([\d-]{4,12})$/))) { reg('agua').matricula = m[1]; reg('agua').tentouDia = null; salvarEstado(); return '✅ Guardei a matrícula da água. Uso na próxima busca.'; }
    if ((m = t.match(/^contato d[ao] (.+?) ([a-z0-9-]+)$/))) {
      const k = chaveDe(m[1]); if (!k) return null;
      if (!contatos().includes(m[2])) return `Não conheço o contato *${m[2]}*. Primeiro compartilhe o contato no grupo.`;
      reg(k).apelido = m[2]; salvarEstado(); return `✅ A conta de ${EMPRESAS[k].conta} eu peço para *${m[2]}*.`;
    }
    if (/^(buscar contas|contas (para|pra) buscar|boletos|codigos?( das contas)?)$/.test(t)) {
      const mes = diaISO().slice(0, 7), ls = Object.keys(EMPRESAS).map((k) => {
        const c = reg(k).chegou, l = contaDoMes(k, mes), E = EMPRESAS[k];
        if (l && l.pago) return `✅ ${E.conta}: paga (${brl(l.valor)})`;
        if (c && c.venc.slice(0, 7) >= mes) return `📬 ${E.conta}: ${brl(c.valor)}, vence ${dm(c.venc)}${c.pix ? `\n${c.pix}` : c.codigo ? `\n${c.codigo}` : ''}`;
        return `⏳ ${E.conta}: ainda não chegou${naRotina(k) && reg(k).proxima ? `, busco no dia ${dm(reg(k).proxima)}` : ''}${reg(k).sempre ? ' (peço sozinho)' : ''}${apelidoDe(k) || (E.chat && pedirNoChat) ? '' : ', falta o WhatsApp da empresa'}`;
      });
      return '🧾 Contas de casa\n' + ls.join('\n');
    }
    return null;
  }
  return { EMPRESAS, rotina, buscarUma, faltando, pedirConta, aoReceber, lerEmails, tique, comando, registrar };
}

/** Endereços dos botões de uma mensagem interativa do WhatsApp. */
function linksDosBotoes(d) {
  const bs = (d && d.interactivePayload && d.interactivePayload.buttons) || [];
  return bs.map((b) => { try { return String(JSON.parse(b.buttonParamsJson).url || ''); } catch { return ''; } }).filter((x) => /^https:\/\//.test(x));
}

module.exports = { vencDoBoleto, linksDosBotoes, criarBusca, lerFatura, lerCodigo, lerPix, EMPRESAS };
