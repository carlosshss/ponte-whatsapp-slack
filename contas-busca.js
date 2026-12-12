'use strict';
/**
 * Busca das contas de casa (energia, água, internet, lixo): e-mail primeiro e, se não chegou, pede no WhatsApp da empresa.
 *
 * Só pede depois do toque do dono ("Pedir ...") ou se ele escolheu "Sempre pedir ..." para aquela conta. Nunca paga nada.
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
  energia: { empresa: 'Celesc', conta: 'energia', nome: /^(energia|luz|celesc)/, quem: /celesc/, emails: null, numero: '554898600067', apelido: 'celesc', site: /^https:\/\/([a-z0-9-]+\.)*celesc\.com\.br\//i }, // número conferido com a conversa que o dono já tinha (PDF de 06/2026); o e-mail da Celesc já é lido em contas.js (só a unidade dele)
  agua: { empresa: 'Casan', conta: 'água', nome: /^(agua|casan)/, quem: /casan/, emails: 'from:casan.com.br newer_than:40d', site: /^https:\/\/([a-z0-9-]+\.)*casan\.com\.br\//i },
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
  const v = t.match(/(?:vencimento|vence(?:r[aá])?|venc\.?)[^\d\n]{0,25}\n?\s*(\d{2})[/.](\d{2})(?:[/.](\d{4}|\d{2}))?/i); if (!v) return null;
  let ano = v[3] ? Number(v[3].length === 2 ? '20' + v[3] : v[3]) : hoje.getFullYear();
  if (!v[3] && Number(v[2]) < hoje.getMonth() + 1 - 6) ano++;
  const venc = `${ano}-${v[2]}-${v[1]}`, data = new Date(venc + 'T12:00:00');
  if (isNaN(data) || diaISO(data) !== venc || Math.abs(data - hoje) > 100 * DIA) return null;
  let codigo = null;
  for (const m of t.matchAll(/\d[\d .\-]{45,70}\d/g)) { codigo = lerCodigo(m[0]); if (codigo) break; }
  const va = t.match(/(?:valor|total)[^\d\n]{0,40}\n?\s*R?\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/i) || t.match(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/);
  const escrito = va ? Number(va[1].replace(/\./g, '').replace(',', '.')) : null, valor = escrito || (codigo && codigo.valor);
  if (!valor || valor > 20000) return null;
  // valor do código diferente do escrito: não entrego o código
  const confere = !codigo || codigo.valor == null || Math.abs(codigo.valor - valor) < 0.015;
  return { valor, venc, codigo: codigo && confere ? codigo.codigo : null, pix: lerPix(t), suspeito: !confere };
}

/**
 * contas = módulo contas.js; pedir(apelido, instrucao, numero) começa a conversa; perguntar(titulo, opcoes) faz a enquete;
 * emails(q, n) lê a caixa; enviar(texto) avisa o dono.
 */
function criarBusca({ estado, salvarEstado, contas, pedir = null, perguntar = async () => false, emails = null, enviar = async () => {}, contatos = () => [], log = () => {} }) {
  const C = (estado.contas = estado.contas || {}), B = (C.busca = C.busca || {});
  const reg = (k) => (B[k] = B[k] || {});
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
    }).map(({ k, l }) => ({ chave: k, conta: EMPRESAS[k].conta, empresa: EMPRESAS[k].empresa, vence: l.data, pedido: !!reg(k).pedidoEm && hoje - reg(k).pedidoEm < 3 * DIA, semContato: !apelidoDe(k) }));
  }

  const instrucao = (k) => (EMPRESAS[k].dica || '') + (k === 'energia' ? `A unidade consumidora é ${unidades().join(' ou ')}; só interessa a conta dela. ` : '') + `Pedir a 2ª via da conta de ${EMPRESAS[k].conta} deste mês: quero o valor, o vencimento e o código de barras ou o Pix copia e cola (texto ou PDF). `
    + 'Se for um robô com menu, escolha a opção de 2ª via, fatura ou boleto. Se pedirem o CPF do titular ou o número da unidade/matrícula, use só o que estiver nos dados do perfil; se faltar, pergunte ao dono. '
    + 'Não aceite acordo, parcelamento, troca de plano nem débito automático. Não confirme pagamento. Quando a conta chegar, ou se disserem que não há conta em aberto, conclua.';

  async function pedirConta(k, hoje = new Date()) {
    const E = EMPRESAS[k]; if (!E) return null;
    const ap = apelidoDe(k);
    if (!ap) return `Ainda não sei qual é o WhatsApp da conta de ${E.conta}. Compartilhe o contato no grupo *Meu* e escreva: *contato da ${norm(E.conta)} <nome>*.`;
    if (!pedir) return 'O WhatsApp não está pronto agora. Tente em alguns minutos.';
    const antes = reg(k).pedidoEm; reg(k).pedidoEm = hoje.getTime(); salvarEstado();
    try { await pedir(ap, instrucao(k), contatos().includes(ap) ? '' : EMPRESAS[k].numero || ''); } catch (e) { reg(k).pedidoEm = antes; salvarEstado(); log(`! busca ${k}: ${e.message}`); return `Não consegui pedir a conta de ${E.conta}: ${e.message}`; }
    return `📨 Pedi a conta de ${E.conta} para a ${E.empresa}. Aviso quando chegar.`;
  }

  /** Chegou uma conta: acerta valor e vencimento e entrega o código. Devolve o aviso, ou null se já era conhecida. */
  function registrar(k, f, origem) {
    const r = reg(k), c = r.chegou;
    if (c && c.venc === f.venc && Math.abs(c.valor - f.valor) < 0.005 && (c.codigo || c.pix || !(f.codigo || f.pix))) return null;
    const l = contaDoMes(k, f.venc.slice(0, 7));
    r.chegou = { valor: f.valor, venc: f.venc, codigo: f.codigo, pix: f.pix, em: Date.now() };
    let extra = '';
    if (l && !l.pago) { if (Math.abs(l.valor - f.valor) >= 0.005) { l.previsto = l.valor; l.valor = f.valor; } l.data = f.venc; l.daFatura = true; } else if (l) extra = ' Esta já está marcada como paga.';
    salvarEstado();
    return `📬 Conta de ${EMPRESAS[k].conta}${origem ? ` (${origem})` : ''}: ${brl(f.valor)}, vence ${dm(f.venc)}.${extra}`
      + (f.suspeito ? '\n⚠️ O código de barras tem um valor diferente do escrito. Não mando o código: confira com a empresa antes de pagar.' : f.pix ? `\nPix copia e cola:\n${f.pix}` : f.codigo ? `\nCódigo de barras:\n${f.codigo}` : '');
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
    if (!f || new Date(f.venc + 'T23:59:59') < Date.now() - 10 * DIA) return false;
    const aviso = registrar(k, f, EMPRESAS[k].empresa); if (aviso) await enviar(aviso);
    return true;
  }

  async function lerEmails() {
    if (!emails) return;
    C.buscaVistos = C.buscaVistos || [];
    for (const k of Object.keys(EMPRESAS).filter((x) => EMPRESAS[x].emails)) {
      for (const e of await emails(EMPRESAS[k].emails, 5)) {
        if (C.buscaVistos.includes(e.id)) continue;
        C.buscaVistos = [...C.buscaVistos, e.id].slice(-100); salvarEstado();
        const f = lerFatura(e.texto); if (!f || new Date(f.venc + 'T23:59:59') < Date.now() - 10 * DIA) continue;
        const aviso = registrar(k, f, 'e-mail'); if (aviso) await enviar(aviso);
      }
    }
  }

  /** De hora em hora, em horário comercial: lê os e-mails e, para o que falta, pergunta uma vez por mês (ou pede direto, se ele já autorizou). */
  async function tique(hoje = new Date()) {
    const h = hoje.getHours(), mes = diaISO(hoje).slice(0, 7);
    if (h < 8 || h >= 20) return;
    try { await lerEmails(); } catch (e) { log(`! busca por e-mail: ${e.message}`); }
    if (hoje.getDay() === 0 || h >= 18) return;
    for (const x of faltando(hoje)) {
      const r = reg(x.chave); if (x.pedido || x.semContato) continue;
      if (r.sempre) { if (r.pedidoMes === mes) continue; r.pedidoMes = mes; salvarEstado(); await enviar(await pedirConta(x.chave, hoje)); continue; }
      if (r.perguntei === mes) continue;
      if (await perguntar(`A conta de ${x.conta} ainda não chegou (vence perto do dia ${x.vence.slice(8)}). Peço para a ${x.empresa} no WhatsApp?`, [`Pedir conta: ${x.conta}`, `Sempre pedir: ${x.conta}`, `Não pedir: ${x.conta}`])) { r.perguntei = mes; salvarEstado(); }
    }
  }

  /** Toque na enquete ou comando digitado. null = não é comigo. */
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
        return `⏳ ${E.conta}: ainda não chegou${reg(k).sempre ? ' (peço sozinho)' : ''}${apelidoDe(k) ? '' : ', falta o WhatsApp da empresa'}`;
      });
      return '🧾 Contas de casa\n' + ls.join('\n');
    }
    return null;
  }
  return { EMPRESAS, faltando, pedirConta, aoReceber, lerEmails, tique, comando, registrar };
}

/** Endereços dos botões de uma mensagem interativa do WhatsApp. */
function linksDosBotoes(d) {
  const bs = (d && d.interactivePayload && d.interactivePayload.buttons) || [];
  return bs.map((b) => { try { return String(JSON.parse(b.buttonParamsJson).url || ''); } catch { return ''; } }).filter((x) => /^https:\/\//.test(x));
}

module.exports = { linksDosBotoes, criarBusca, lerFatura, lerCodigo, lerPix, EMPRESAS };
