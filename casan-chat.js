'use strict';
/**
 * Chat do site da Casan (endereço que o dono passou): pede a 2ª via da água conversando com o robô de lá.
 * Responde só o que é pergunta conhecida (e-mail, CPF, matrícula, nome, telefone, menu). Pergunta desconhecida, aceite de
 * termo, acordo ou atendente humano: para, encerra e conta ao dono. Os dados pessoais nunca vão para log nem para IA.
 */
const CHAVE = 'ayOX5HbJxwiiSgxWULUouPUtI38A', ENDERECO = 'wss://chatenginecasan.pamsolucoes.com.br';
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[*_~]/g, '').replace(/[ \t]+/g, ' ').trim();
const limpo = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/[*_~]/g, '').replace(/\s+/g, ' ').trim();
const SITE = /^https:\/\/([a-z0-9-]+\.)*(casan\.com\.br|casandigital\.com\.br|pamsolucoes\.com\.br)\//i;

function opcoesDe(m) {
  const a = typeof m.custom_attributes === 'string' ? (() => { try { return JSON.parse(m.custom_attributes) || {}; } catch { return {}; } })() : m.custom_attributes || {};
  if (m.content_type === 'interactive_buttons') return (a.buttons || []).map((b) => ({ tipo: 'button_id', id: b.id, texto: b.text }));
  if (m.content_type === 'interactive_list') return (a.sections || []).flatMap((s) => s.options || []).map((o) => ({ tipo: 'option_id', id: o.id, texto: o.text, extra: o.description }));
  return [...String(m.message_text || '').replace(/<[^>]+>/g, '').matchAll(/^\s*\*?\[?(\d{1,2})\]?\*?\s*(?:[-–—.):]|️⃣)\s*(.{2,80})$/gm)].map((x) => ({ tipo: null, id: x[1], texto: x[2].trim() }));
}

/** O que responder. { valor, option } | { falta } | { parar } */
function decidir(msgs, dados, usadas = new Set()) {
  const t = norm(msgs.map((m) => m.message_text || '').join('\n')), ops = msgs.flatMap(opcoesDe), fim = norm((msgs[msgs.length - 1] || {}).message_text);
  if (/(aceit|concord)[a-z]* (com |os |a |as )*(termo|politica|condic)/.test(fim)) return { parar: true };
  if (ops.length) {
    const nota = (o) => { const n = norm(o.texto + ' ' + (o.extra || '')); if (/acordo|parcel|negoci|debito automatico|atendente|humano|religa|vazament|cancel/.test(n)) return -1;
      return (dados.confere && n.includes(norm(dados.confere)) ? 9 : 0) + (/(2a?|segunda) ?[ªa]? ?via/.test(n) ? 6 : 0) + (/fatura|boleto/.test(n) ? 4 : 0) + (/\bcontas?\b|debitos?\b|pagament/.test(n) ? 2 : 0) + (/\bpdf\b|codigo de barras|\bpix\b/.test(n) ? 3 : 0) + (/consumidor|residencial|ja sou|\bcpf\b/.test(n) ? 1 : 0) + (/confirm|corret|dados/.test(fim) && /^sim\b/.test(n) ? 5 : 0); };
    const b = ops.map((o) => ({ o, n: nota(o) })).filter((x) => x.n > 0 && !usadas.has(norm(x.o.texto) + '|' + fim)).sort((a, z) => z.n - a.n)[0];
    if (b) { usadas.add(norm(b.o.texto) + '|' + fim); return { valor: b.o.tipo ? b.o.texto : b.o.id, opcao: b.o }; }
    return { parar: true };
  }
  const q = fim || t;
  const campo = /matricula/.test(q) && dados.matricula ? ['matricula', 'a matrícula'] : /\bcpf\b|cnpj/.test(q) ? ['cpf', 'o cpf'] : /matricula/.test(q) ? ['matricula', 'a matrícula'] : /e-?mail/.test(q) ? ['email', 'o email'] : /telefone|celular/.test(q) ? ['telefone', 'o telefone'] : /\bnome\b/.test(q) ? ['nome_completo', 'o nome'] : null;
  if (!campo) return /\?|informe|digite|escolha|selecione/.test(q) ? { parar: true } : { esperar: true };
  if (!/informe|digite|qual|preciso|por favor|insira|envie|\?|:$/.test(q)) return { esperar: true };
  const v = dados[campo[0]]; if (!v) return { falta: campo[1] };
  if (usadas.has(campo[0])) return { parar: true }; // perguntou de novo: a resposta não serviu
  usadas.add(campo[0]); return { valor: campo[0] === 'cpf' ? String(v).replace(/\D/g, '') : String(v), campo: campo[0] };
}

/** Conversa até a fatura vir. Devolve { texto } (com o PDF já lido), { falta } ou { parou }. */
function pedirFatura({ dados = {}, log = () => {}, abrir = () => new WebSocket(ENDERECO), baixar = async (u) => { const r = await fetch(u); if (!r.ok || Number(r.headers.get('content-length') || 0) > 10e6) throw new Error('não baixei o arquivo'); return Buffer.from(await r.arrayBuffer()); }, prazoMs = 240000, calma = 5000 }) {
  return new Promise((ok, falhou) => {
    const { lerFatura } = require('./contas-busca');
    const ws = abrir(), usadas = new Set(), novas = []; let id = null, aberta = false, fim = false, espera = null, tudo = '', ultima = '', baixando = 0, vazias = 0;
    const mandar = (o) => { try { ws.send(JSON.stringify(o)); } catch { /* caiu */ } };
    const acabar = (r) => { if (fim) return; fim = true; clearTimeout(prazo); clearTimeout(espera); if (aberta) mandar({ event: 'close_conversation', secretkey: CHAVE, identifier: id }); setTimeout(() => { try { ws.close(); } catch { /* já fechou */ } }, 500); if (r instanceof Error) falhou(r); else ok(r); };
    const prazo = setTimeout(() => acabar(tudo && lerFatura(tudo) ? { texto: tudo } : { parou: ultima || 'sem resposta' }), prazoMs);
    const dizer = (valor, opcao) => { const o = { event: 'new_message', value: valor, secretkey: CHAVE, identifier: id, tmp_id: Date.now() + '-' + Math.random().toString(36).slice(2, 7) }; if (opcao && opcao.tipo) o[opcao.tipo] = opcao.id; mandar(o); };
    const pensar = () => {
      if (fim) return; if (baixando) { agendar(); return; }
      if (lerFatura(tudo)) return acabar({ texto: tudo });
      const lote = novas.splice(0); if (!lote.length) return;
      const d = decidir(lote, dados, usadas);
      if (d.esperar) { if (++vazias > 12) acabar({ parou: ultima }); return; }
      if (d.falta) return acabar({ falta: d.falta });
      if (d.parar) return acabar({ parou: ultima });
      log(`casan: respondi ${d.campo ? 'o campo ' + d.campo : 'a opção "' + limpo(d.opcao.texto).slice(0, 40) + '"'}`); dizer(d.valor, d.opcao);
    };
    const agendar = () => { clearTimeout(espera); espera = setTimeout(pensar, calma); };
    ws.onopen = () => mandar({ event: 'start_conversation', secretKey: CHAVE, identifier: null, name: '', email: null, phone_number: null, features: ['interactive'], fwd_token: null, flowbot: false });
    ws.onerror = () => acabar(new Error('o chat não abriu')); ws.onclose = () => acabar(aberta ? { parou: ultima || 'a conversa caiu' } : new Error('o chat fechou'));
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event === 'ping') mandar({ event: 'pong' });
      else if (m.event === 'new_identifier') id = m.identifier;
      else if (m.event === 'start_conversation') { if (!m.status) return acabar(new Error('a conversa não abriu')); aberta = true; dizer('[início automatico]'); }
      else if (m.event === 'close_conversation') { aberta = false; acabar({ parou: ultima || 'encerraram a conversa' }); }
      else if (m.event === 'new_message' && m.message_type !== 'incoming') {
        if (m.message_id) mandar({ event: 'message_received', status: true, message_id: m.message_id });
        const t = String(m.message_text ?? ''); novas.push({ ...m, message_text: t }); tudo += '\n' + t.replace(/<[^>]+>/g, ' '); if (limpo(t)) ultima = limpo(t);
        const links = [(m.fileData || {}).url, ...[...t.matchAll(/https:\/\/[^\s)"'<>]+/g)].map((x) => x[0]).filter((x) => /\.pdf(\?|$)/i.test(x))].filter((x) => x && SITE.test(x));
        for (const u of links) { baixando++; baixar(u).then((b) => { tudo += '\n' + require('./pdf-texto').textoPdf(b); }).catch((e) => log(`! casan: ${e.message}`)).finally(() => { baixando--; }); }
        agendar();
      }
    };
  });
}
module.exports = { pedirFatura, decidir, opcoesDe };
