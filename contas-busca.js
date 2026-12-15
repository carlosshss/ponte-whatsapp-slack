'use strict';
/**
 * Busca das contas de casa (energia, água, internet, lixo): e-mail primeiro e, se não chegou, pede no WhatsApp da empresa.
 *
 * Energia, água e internet: o dono mandou buscar sempre (12/12), no dia da leitura ou emissão; se ainda não saiu, avisa e tenta no dia seguinte.
 * As outras só depois do toque dele ("Pedir ..." / "Sempre pedir ..."). Nunca paga nada.
 * Água: só a da casa dele, pelo chat do site da Casan (casan-chat.js) e, de reserva, pelo e-mail da Casan (suafatura@casandigital.com.br) quando o texto ou o PDF traz a matrícula dele. A fatura da Casan que chegava por e-mail antes de 15/12 era de outra casa: ignorar.
 * Energia por e-mail: só a unidade dele.
 * A conta que chega por WhatsApp só vale se veio da conversa da própria empresa, e o código de barras tem de conferir
 * (dígitos verificadores e valor): boleto trocado é o golpe mais comum.
 * Antes de atualizar uma conta, conferem-se a unidade (consumidora/matrícula) e a competência da fatura: uma fatura
 * de outro endereço ou de outro mês não sobrescreve a mais nova nem a conta deste mês.
 * Estado em estado.contas.busca = { <chave>: { apelido, sempre, pedidoEm, enviadaEm, falhaEnvio, falhaChat,
 *   chegadas: { 'AAAA-MM': { valor, venc, codigo, pix, em, conciliada, conta, pago } }, chegou: <a mais nova> } }
 */
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const brl = (n) => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const p2 = (n) => String(n).padStart(2, '0');
const diaISO = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const dm = (s) => `${s.slice(8)}/${s.slice(5, 7)}`;
const mesAno = (s) => `${s.slice(5, 7)}/${s.slice(0, 4)}`;
const DIA = 86400000;
const UNIDADES_PADRAO = ['4.227.202.011-77'];
const unidadesDe = (C) => ((C && Array.isArray(C.faturasUnidades) && C.faturasUnidades.length) ? C.faturasUnidades : UNIDADES_PADRAO).slice();
/** Unidades consumidoras que o texto declara (energia): [] quando não fala de nenhuma. */
const unidadesNoTexto = (t) => [...String(t || '').matchAll(/\b\d{1,2}\.\d{3}\.\d{3}\.\d{3}-\d{2}\b/g)].map((m) => m[0]);
/** Matrículas que o texto declara (água), só os dígitos. */
const matriculasNoTexto = (t) => [...String(t || '').matchAll(/matr[íi]cula[^0-9]{0,20}([\d][\d./-]{3,})/gi)].map((m) => String(m[1]).replace(/\D/g, ''));

const EMPRESAS = {
  energia: { empresa: 'Celesc', conta: 'energia', nome: /^(energia|luz|celesc)/, quem: /celesc/, emails: 'from:celesc-fatura@celesc.com.br newer_than:45d', numero: '554898600067', apelido: 'celesc', site: /^https:\/\/([a-z0-9-]+\.)*celesc\.com\.br\//i }, // número conferido com a conversa que o dono já tinha (PDF de 06/2026); o e-mail também é lido em contas.js (só a unidade dele)
  agua: { empresa: 'Casan', conta: 'água', nome: /^(agua|casan)/, quem: /casan/, emails: null, chat: true, emails: 'from:suafatura@casandigital.com.br newer_than:45d', site: /^https:\/\/([a-z0-9-]+\.)*casan\.com\.br\//i }, // e-mail: reserva do chat (15/12 o dono cadastrou o e-mail na Casan); o mesmo remetente mandava a fatura de OUTRA casa, então só vale com a matrícula dele no texto
  internet: { empresa: 'Unifique', conta: 'internet', nome: /^(net|internet|unifique)/, quem: /unifique/, emails: 'from:unifique.com.br newer_than:40d', site: /^https:\/\/([a-z0-9-]+\.)*unifique\.com\.br\//i, dica: 'A resposta automática costuma ser só um botão "Canal exclusivo", que não serve. Nesse caso peça para falar com um atendente e peça o código de barras ou o Pix por escrito. ' },
  lixo: { empresa: 'coleta de lixo', conta: 'lixo', nome: /^(lixo|coleta)/, quem: /lixo|coleta|residuo/, emails: null },
};

/** Estados do pedido de fatura. "Recebida" é ter a fatura; "conciliada" é ela já estar na conta do mês — nunca é pagamento. */
const SITUACAO = { naoChegou: 'nao_chegou', enviada: 'pedido_enviado', falhou: 'falhou_envio', recebida: 'recebida', conciliada: 'conciliada', semFatura: 'sem_fatura' };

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
  const unidades = () => unidadesDe(C);
  const contaDoMes = (k, mes) => (C.lanc || []).find((l) => l.tipo === 'despesa' && l.data.slice(0, 7) === mes && EMPRESAS[k].nome.test(norm(l.nome)));
  const FALHAS_CHAT = {
    sem_conexao: 'o chat não abriu', sem_sessao: 'o chat não confirmou o início do atendimento',
    sessao_recusada: 'o chat recusou iniciar o atendimento', sem_saudacao: 'o chat abriu, mas não enviou a primeira mensagem',
    sem_retorno: 'o chat parou de responder durante a busca', encerrado: 'o atendimento encerrou antes de enviar a fatura',
    conexao_caiu: 'a conexão caiu durante a busca', prazo_total: 'o atendimento demorou demais',
    precisa_acao: 'o chat apresentou um passo que precisa da sua atenção',
  };

  /** A fatura declarou outra unidade/matrícula? Sem declaração, não há o que conferir. */
  function unidadeConfere(k, texto) {
    if (!texto) return true;
    if (k === 'energia') { const us = unidadesNoTexto(texto); if (us.length && !us.some((u) => unidades().includes(u))) return false; }
    if (k === 'agua') {
      const esperada = String(reg('agua').matricula || dadosDe('agua').matricula || '').replace(/\D/g, '');
      const ms = matriculasNoTexto(texto);
      if (esperada && ms.length) { const semZero = (x) => x.replace(/^0+/, ''); if (!ms.some((m) => semZero(m) === semZero(esperada))) return false; }
    }
    return true;
  }
  /** Fatura da competência (mês do vencimento), inclusive para o estado gravado antes de existir chegadas. */
  const chegadaDe = (k, mes) => { const r = reg(k), c = r.chegadas && r.chegadas[mes]; return c || (r.chegou && r.chegou.venc.slice(0, 7) === mes ? r.chegou : null); };
  /** A fatura está na conta daquele mês? O vínculo vale enquanto a conta existir; sem vínculo, procura pela competência. */
  const linhaDe = (c) => (c && c.conta != null ? (C.lanc || []).find((x) => x.n === c.conta) || null : null);
  const conciliadaDe = (k, c) => { if (!c) return false; if (linhaDe(c)) return true; return !!contaDoMes(k, c.venc.slice(0, 7)); };
  /** Explicação curta de uma falha, sem termo técnico e sem dado pessoal. */
  function motivoTexto(k, motivo) {
    const E = EMPRESAS[k], t = String(motivo || '');
    if (!t) return '';
    if (t === 'sem-contato') return `Ainda não sei o WhatsApp da ${E.empresa}. Compartilhe o contato aqui e escreva: *contato da ${norm(E.conta)} <nome>*.`;
    if (t === 'sem-whatsapp') return 'O WhatsApp não está pronto agora.';
    if (t === 'falha') return 'O WhatsApp não aceitou o pedido.';
    if (t === 'sem_fatura') return `A ${E.empresa} informou que não há conta em aberto.`;
    if (t === 'outro_endereco') return `A ${E.empresa} apresentou uma conta de outro endereço.`;
    if (t.startsWith('falta-')) return `A ${E.empresa} pediu ${t.slice(6)} para buscar a conta. Complete esse dado no perfil do titular.`;
    return 'Na tentativa, ' + (FALHAS_CHAT[t] || 'a busca terminou antes de receber a conta') + '.';
  }
  /** Situação do pedido deste mês: ainda não chegou, pedido enviado, não consegui enviar, recebida ou conciliada. */
  function situacaoDe(k, hoje = new Date()) {
    const mes = diaISO(hoje).slice(0, 7), r = reg(k), c = chegadaDe(k, mes);
    if (c) return { situacao: conciliadaDe(k, c) ? SITUACAO.conciliada : SITUACAO.recebida, motivo: null, em: c.em || null };
    if (r.falhaChat === 'sem_fatura') return { situacao: SITUACAO.semFatura, motivo: 'sem_fatura', detalhe: motivoTexto(k, 'sem_fatura'), em: r.falhaChatEm || r.pedidoEm || null };
    if (r.falhaChat) return { situacao: SITUACAO.falhou, motivo: r.falhaChat, detalhe: motivoTexto(k, r.falhaChat), em: r.falhaChatEm || r.pedidoEm || null };
    if (r.falhaEnvio && !(r.falhaEnvio.motivo === 'sem-contato' && apelidoDe(k))) return { situacao: SITUACAO.falhou, motivo: r.falhaEnvio.motivo, detalhe: motivoTexto(k, r.falhaEnvio.motivo), em: r.falhaEnvio.em || null };
    if (chats.has(k)) return { situacao: SITUACAO.enviada, motivo: null, em: r.pedidoEm || null };
    if (r.enviadaEm && hoje.getTime() - r.enviadaEm < 3 * DIA) return { situacao: SITUACAO.enviada, motivo: null, em: r.enviadaEm };
    return { situacao: SITUACAO.naoChegou, motivo: null, em: null };
  }
  /** O que o painel mostra: o estado de cada conta e as faturas recebidas que ainda não estão em contas. */
  function painel(hoje = new Date()) {
    const mes = diaISO(hoje).slice(0, 7), pend = faltando(hoje), porChave = new Map(pend.map((x) => [x.chave, x]));
    const faturas = Object.keys(EMPRESAS).map((k) => {
      const E = EMPRESAS[k], r = reg(k), s = situacaoDe(k, hoje), c = r.chegou || chegadaDe(k, mes), l = contaDoMes(k, mes), p = porChave.get(k), li = linhaDe(c);
      return {
        chave: k, conta: E.conta, empresa: E.empresa, canal: E.chat && pedirNoChat ? 'chat' : 'whatsapp',
        situacao: s.situacao, motivo: s.motivo || null, detalhe: s.detalhe || null,
        pedidoEm: r.pedidoEm || null, enviadaEm: r.enviadaEm || null, falhaEm: s.situacao === SITUACAO.falhou || s.situacao === SITUACAO.semFatura ? s.em || null : null,
        semContato: !(E.chat && pedirNoChat) && !apelidoDe(k), rotina: naRotina(k),
        vence: p ? p.vence : l && !l.pago ? l.data : null, valorConta: l ? l.valor : null, previstoConta: l && l.previsto != null ? l.previsto : null, pago: l ? !!l.pago : null,
        chegou: c ? { valor: c.valor, venc: c.venc, competencia: c.venc.slice(0, 7), em: c.em || null, conciliada: conciliadaDe(k, c), conta: c.conta == null ? null : c.conta, pago: li ? !!li.pago : false, codigo: c.codigo || null, pix: c.pix || null } : null,
      };
    });
    return { faturas, faltando: pend, recebidas: recebidas(hoje) };
  }
  /** Faturas recebidas que não estão ligadas a nenhuma conta do mês: a tela Hoje tem o que dizer. */
  function recebidas(hoje = new Date()) {
    const t = hoje.getTime(), lista = [];
    for (const k of Object.keys(EMPRESAS)) {
      const r = reg(k), todas = Object.entries(r.chegadas || {}).map(([comp, c]) => ({ ...c, competencia: comp }));
      if (!todas.length && r.chegou) todas.push({ ...r.chegou, competencia: r.chegou.venc.slice(0, 7) });
      for (const c of todas) {
        if (new Date(c.venc + 'T23:59:59').getTime() < t - 10 * DIA) continue;
        if (conciliadaDe(k, c)) continue;
        const l = contaDoMes(k, c.venc.slice(0, 7));
        if (l && l.pago) continue;
        lista.push({ chave: k, conta: EMPRESAS[k].conta, empresa: EMPRESAS[k].empresa, valor: c.valor, venc: c.venc, competencia: c.competencia, em: c.em || null });
      }
    }
    return lista.sort((a, b) => a.venc.localeCompare(b.venc));
  }

  /** Lista de contas de casa no WhatsApp: cada uma no estado em que está, sem confundir fatura com pagamento. */
  function textoContas(hoje = new Date()) {
    const mes = diaISO(hoje).slice(0, 7);
    return '🧾 Contas de casa\n' + painel(hoje).faturas.map((f) => {
      const r = reg(f.chave), c = f.chegou && f.chegou.venc.slice(0, 7) >= mes ? f.chegou : null;
      if (f.pago) return `✅ ${f.conta}: paga (${brl(f.valorConta)})`;
      if (c) return `📬 ${f.conta}: ${brl(c.valor)}, vence ${dm(c.venc)} — ${c.conciliada ? 'conciliada com a conta do mês; não é pagamento' : 'recebida, ainda não está em contas'}${c.pix ? `\n${c.pix}` : c.codigo ? `\n${c.codigo}` : ''}`;
      if (f.situacao === SITUACAO.falhou) return `🟠 ${f.conta}: não consegui pedir — ${f.detalhe}`;
      if (f.situacao === SITUACAO.semFatura) return `⏳ ${f.conta}: a empresa informou que não há conta em aberto; a fatura não chegou`;
      if (f.situacao === SITUACAO.enviada) return `📨 ${f.conta}: pedido enviado${f.pedidoEm ? ' em ' + dm(diaISO(new Date(f.pedidoEm))) : ''}; ainda não chegou`;
      return `⏳ ${f.conta}: ainda não chegou${naRotina(f.chave) && r.proxima ? `, busco no dia ${dm(r.proxima)}` : ''}${r.sempre ? ' (peço sozinho)' : ''}${f.semContato ? ', falta o WhatsApp da empresa' : ''}`;
    }).join('\n');
  }

  /** Contas do mês em aberto, que vencem em até 8 dias e ainda não chegaram. */
  function faltando(hoje = new Date()) {
    const mes = diaISO(hoje).slice(0, 7);
    return Object.keys(EMPRESAS).map((k) => ({ k, l: contaDoMes(k, mes) })).filter(({ k, l }) => {
      if (!l || l.pago || reg(k).naoPedir === mes) return false;
      return !chegadaDe(k, mes) && !l.daFatura && new Date(l.data + 'T12:00:00') - hoje <= 8 * DIA;
    }).map(({ k, l }) => {
      const E = EMPRESAS[k], usaChat = !!(E.chat && pedirNoChat), s = situacaoDe(k, hoje);
      return { chave: k, conta: E.conta, empresa: E.empresa, vence: l.data, canal: usaChat ? 'chat' : 'whatsapp',
        pedido: s.situacao === SITUACAO.enviada, semContato: !usaChat && !apelidoDe(k), rotina: naRotina(k),
        situacao: s.situacao, motivo: s.motivo || null, detalhe: s.detalhe || null, pedidoEm: reg(k).pedidoEm || null,
        falhaEm: s.situacao === SITUACAO.falhou || s.situacao === SITUACAO.semFatura ? s.em || null : null };
    });
  }

  const instrucao = (k) => (EMPRESAS[k].dica || '') + (dadosDe(k).cliente ? `O código do cliente é ${dadosDe(k).cliente}. ` : '') + (k === 'energia' ? `A unidade consumidora é ${unidades().join(' ou ')}; só interessa a conta dela. ` : '') + `Pedir a 2ª via da conta de ${EMPRESAS[k].conta} deste mês: quero o valor, o vencimento e o código de barras ou o Pix copia e cola (texto ou PDF). `
    + 'Se for um robô com menu, escolha a opção de 2ª via, fatura ou boleto. Se pedirem o CPF do titular ou o número da unidade/matrícula, use só o que estiver nos dados do perfil; se faltar, pergunte ao dono. '
    + 'Não aceite acordo, parcelamento, troca de plano nem débito automático. Não confirme pagamento. Quando a conta chegar, ou se disserem que não há conta em aberto, conclua.';

  async function pedirConta(k, hoje = new Date(), op = {}) {
    const E = EMPRESAS[k], r = reg(k); if (!E) return null;
    const manual = op.manual === true;
    /** Falha do pedido: guarda o motivo para a tela Hoje dizer o que aconteceu depois do toque. */
    const falhou = (motivo, texto) => { if (manual) { r.falhaEnvio = { motivo, em: Date.now() }; delete r.enviadaEm; salvarEstado(); } return texto; };
    if (E.chat && pedirNoChat) return pedirPeloChat(k, hoje, op);
    const ap = apelidoDe(k);
    if (!ap) return falhou('sem-contato', `Ainda não sei qual é o WhatsApp da conta de ${E.conta}. Compartilhe o contato no grupo *Meu* e escreva: *contato da ${norm(E.conta)} <nome>*.`);
    if (!pedir) return falhou('sem-whatsapp', 'O WhatsApp não está pronto agora. Tente em alguns minutos.');
    const antes = r.pedidoEm; r.pedidoEm = hoje.getTime(); salvarEstado();
    try { await pedir(ap, instrucao(k), contatos().includes(ap) ? '' : EMPRESAS[k].numero || '', dadosDe(k).perfil || ''); }
    catch (e) { r.pedidoEm = antes; salvarEstado(); log(`! busca ${k}: ${e.message}`); return falhou('falha', `Não consegui pedir a conta de ${E.conta}. O WhatsApp não aceitou o pedido agora; tente de novo em alguns minutos.`); }
    r.enviadaEm = Date.now(); delete r.falhaEnvio; salvarEstado();
    return `📨 Pedi a conta de ${E.conta} para a ${E.empresa}. Aviso quando chegar.`;
  }

  /** Pedido feito pela tela (Hoje): a falha fica gravada para a própria tela explicar o que aconteceu. */
  async function pedirPeloPainel(qual) {
    const k = chaveDe(qual || ''); if (!k) return 'Qual conta? Busco a de energia, água ou internet.';
    return pedirConta(k, new Date(), { manual: true });
  }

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
      const falha = (chave, texto) => { e.falhaChat = chave; e.falhaChatEm = Date.now(); delete e.enviadaEm; salvarEstado(); return texto; };
      const deuCerto = () => { delete e.falhaChat; delete e.falhaChatAvisada; e.enviadaEm = Date.now(); salvarEstado(); };
      if (f && !daCasa(k, r.texto)) return falha('outro_endereco', 'A Casan apresentou uma fatura de outro endereço. Mantive a conta da sua casa como estava.');
      if (f) {
        deuCerto();
        return registrar(k, f, E.empresa, r.texto) || `A ${E.empresa} ainda só tem a conta que venceu em ${dm(f.venc)}.`;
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

  /**
   * Chegou uma conta: confere unidade e competência, acerta a conta daquele mês e entrega o código.
   * Devolve o aviso, ou null se já era conhecida (ou se a unidade não é desta casa).
   */
  function registrar(k, f, origem, texto = '') {
    const r = reg(k), comp = f.venc.slice(0, 7), c = chegadaDe(k, comp); let l = contaDoMes(k, comp);
    if (!unidadeConfere(k, texto)) { log(`busca: conta de ${k} de outra unidade, não mexi`); return null; }
    const prox = f.proxima || (f.emissao ? maisUmMes(f.emissao) : null);
    if (prox && prox > (r.proxima || '')) { r.proxima = prox; r.tentativas = 0; salvarEstado(); }
    if (c && c.venc === f.venc && Math.abs(c.valor - f.valor) < 0.005 && (c.codigo || c.pix || !(f.codigo || f.pix))) return null;
    if (!prox && (!r.proxima || r.proxima <= diaISO())) r.proxima = maisUmMes(diaISO()); // sem data na fatura: daqui a um mês
    r.tentativas = 0;
    if (!l) l = contas?.registrarIntegrada?.(k, EMPRESAS[k].conta, f.valor, f.venc) || null;
    if (l) l.integracao = k;
    // uma fatura por competência: a de outro mês não sobrescreve esta, e a mais nova é a de referência
    r.chegadas = r.chegadas || {};
    r.chegadas[comp] = { valor: f.valor, venc: f.venc, codigo: f.codigo, pix: f.pix, em: Date.now(), conciliada: !!l, conta: l ? l.n : null, pago: !!(l && l.pago) };
    for (const x of Object.keys(r.chegadas).sort().slice(0, -6)) delete r.chegadas[x];
    if (!r.chegou || comp >= r.chegou.venc.slice(0, 7)) r.chegou = r.chegadas[comp];
    delete r.falhaChat; delete r.falhaChatAvisada; delete r.falhaEnvio;
    let extra = '';
    if (l && !l.pago) { if (Math.abs(l.valor - f.valor) >= 0.005) { l.previsto = l.valor; l.valor = f.valor; } l.data = f.venc; l.daFatura = true; } else if (l) extra = ' Esta já está marcada como paga.';
    salvarEstado();
    const doMes = comp === diaISO().slice(0, 7) ? '' : ` (competência ${mesAno(comp + '-01')})`;
    return `📬 Conta de ${EMPRESAS[k].conta}${origem ? ` (${origem})` : ''}${doMes}: ${brl(f.valor)}, vence ${dm(f.venc)}.${extra}`
      + (l ? (l.pago ? '' : '\nA fatura chegou; isso não marca a conta como paga.') : '\nAinda não está na lista de contas: lance em *contas*.')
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
    if (f && documento && tudo !== texto && !daCasa(k, tudo)) { log(`busca: conta de ${k} de outro endereço, não mexi`); return true; }
    if (!f || new Date(f.venc + 'T23:59:59') < Date.now() - 10 * DIA) return false;
    const aviso = registrar(k, f, EMPRESAS[k].empresa, tudo); if (aviso) await enviar(aviso);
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
        if (k === 'agua') { const mat = String(reg('agua').matricula || dadosDe('agua').matricula || '').replace(/\D/g, ''); if (!mat || !tudo.replace(/\D/g, '').includes(mat)) continue; } // só a matrícula dele (a Casan já mandou por e-mail a fatura de outra casa)
        const f = lerFatura(tudo); if (!f || new Date(f.venc + 'T23:59:59') < Date.now() - 10 * DIA) continue;
        const aviso = registrar(k, f, 'e-mail', tudo); if (aviso) await enviar(aviso);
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
      const antes = JSON.stringify(r.chegadas || null), txt = await pedirConta(k, hoje), chegou = JSON.stringify(r.chegadas || null) !== antes;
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
    const c = chegadaDe(k, diaISO().slice(0, 7)) || reg(k).chegou, l = c && contaDoMes(k, c.venc.slice(0, 7));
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
    if ((m = t.match(/^matricula d[ao] (?:agua|casan) ([\d-]{4,12})$/))) { const r = reg('agua'); r.matricula = m[1]; r.tentouDia = null; if (String(r.falhaChat || '').startsWith('falta-')) delete r.falhaChat; salvarEstado(); return '✅ Guardei a matrícula da água. Uso na próxima busca.'; }
    if ((m = t.match(/^contato d[ao] (.+?) ([a-z0-9-]+)$/))) {
      const k = chaveDe(m[1]); if (!k) return null;
      if (!contatos().includes(m[2])) return `Não conheço o contato *${m[2]}*. Primeiro compartilhe o contato no grupo.`;
      const r = reg(k); r.apelido = m[2]; if (r.falhaEnvio && r.falhaEnvio.motivo === 'sem-contato') delete r.falhaEnvio; salvarEstado();
      return `✅ A conta de ${EMPRESAS[k].conta} eu peço para *${m[2]}*.`;
    }
    if (/^(buscar contas|contas (para|pra) buscar|boletos|codigos?( das contas)?)$/.test(t)) return textoContas();
    return null;
  }
  return { EMPRESAS, SITUACAO, rotina, buscarUma, faltando, painel, recebidas, pedirConta, pedirPeloPainel, aoReceber, lerEmails, tique, comando, registrar };
}

/** Endereços dos botões de uma mensagem interativa do WhatsApp. */
function linksDosBotoes(d) {
  const bs = (d && d.interactivePayload && d.interactivePayload.buttons) || [];
  return bs.map((b) => { try { return String(JSON.parse(b.buttonParamsJson).url || ''); } catch { return ''; } }).filter((x) => /^https:\/\//.test(x));
}

module.exports = { vencDoBoleto, linksDosBotoes, criarBusca, lerFatura, lerCodigo, lerPix, EMPRESAS, SITUACAO, unidadesDe, unidadesNoTexto, matriculasNoTexto };
