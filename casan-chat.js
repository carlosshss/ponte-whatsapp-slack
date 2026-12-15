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

/** O robô disse que não há conta em aberto? (as frases variam bastante) */
function semContaEmAberto(texto) {
  const t = norm(texto);
  return /\bsem contas? (?:em|a) aberto/.test(t)
    || /nao (?:ha|existem?|possui|tem)\b[^.]{0,40}\b(?:contas?|debitos?|pendencias?)\b/.test(t)
    || /nao constam (?:contas?|debitos?|pendencias?)/.test(t)
    || /nada (?:em|a) aberto/.test(t)
    || /nao (?:encontr\w+|localiz\w+|identific\w+)[^.]{0,30}\b(?:nenhum[a]?|qualquer)\b[^.]{0,30}\b(?:faturas?|contas?|debitos?|pendencias?)\b/.test(t) // 15/12, texto real da Casan: "Não encontrei nenhuma fatura pendente no nosso sistema"
    || /nenhum[a]? (?:faturas?|contas?|debitos?) (?:pendente|em aberto|a pagar)/.test(t);
}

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
  const UNIDADE = /unidade consumidora|numero da unidade|inscricao/; // 15/12: na Casan a matrícula é o número da unidade consumidora (o dono: "21614172 é o número"); pergunta com outro nome, em geral só com dígitos, e vale como resposta nova (não como repetição da matrícula)
  const campo = /matricula/.test(q) && dados.matricula ? ['matricula', 'a matrícula'] : UNIDADE.test(q) && !/matricula/.test(q) ? ['unidade', 'a matrícula'] : /\bcpf\b|cnpj/.test(q) ? ['cpf', 'o cpf'] : /matricula/.test(q) ? ['matricula', 'a matrícula'] : /e-?mail/.test(q) ? ['email', 'o email'] : /telefone|celular/.test(q) ? ['telefone', 'o telefone'] : /\bnome\b/.test(q) ? ['nome_completo', 'o nome'] : null;
  if (!campo) {
    // abertura com "Como posso ajudar?" é conversa, não pedido de dado: pede a fatura uma vez em vez de desistir
    if (/\?/.test(q) && (/^(ola|bom dia|boa tarde|boa noite|seja bem|bem[- ]?vindo)/.test(q) || /(?:como|em que|no que) posso (?:te )?ajudar/.test(q)) && !usadas.has('abertura')) { usadas.add('abertura'); return { valor: 'Quero a 2ª via da fatura de água.' }; }
    return /\?|informe|digite|escolha|selecione/.test(q) ? { parar: true } : { esperar: true };
  }
  if (!/informe|digite|qual|preciso|por favor|insira|envie|\?|:$/.test(q)) return { esperar: true };
  const v = campo[0] === 'unidade' ? dados.matricula : dados[campo[0]]; if (!v) return { falta: campo[1] };
  if (usadas.has(campo[0])) return { parar: true }; // perguntou de novo: a resposta não serviu
  usadas.add(campo[0]); return { valor: campo[0] === 'cpf' || campo[0] === 'unidade' ? String(v).replace(/\D/g, '') : String(v), campo: campo[0] };
}

/**
 * Conversa até a fatura vir. Falhas devolvem etapa e motivo sem repetir mensagens do fornecedor,
 * que podem conter dados do titular.
 */
function pedirFatura({ dados = {}, log = () => {}, abrir = () => new WebSocket(ENDERECO), baixar = async (u) => {
  const r = await fetch(u, { signal: AbortSignal.timeout(25000) });
  if (!r.ok || Number(r.headers.get('content-length') || 0) > 10e6) throw new Error('não baixei o arquivo');
  return Buffer.from(await r.arrayBuffer());
}, prazoMs = 240000, esperaMs = 30000, calma = 5000 } = {}) {
  return new Promise((ok) => {
    const { lerFatura } = require('./contas-busca');
    const usadas = new Set(), vistos = new Set(), linksVistos = new Set(), novas = [];
    let ws, id = null, aceitou = false, iniciou = false, fechou = false, fim = false;
    let prazo, espero, loteTimer, etapa = 'conexao', tudo = '', recebeuTexto = false, baixando = 0;
    const mudarEtapa = (nome) => { if (etapa !== nome) { etapa = nome; log('casan: ' + etapa); } };
    const mandar = (o) => { try { ws.send(JSON.stringify(o)); return true; } catch { return false; } };
    const acabar = (r) => {
      if (fim) return;
      fim = true;
      clearTimeout(prazo); clearTimeout(espero); clearTimeout(loteTimer);
      if (aceitou && id && !fechou) mandar({ event: 'close_conversation', secretkey: CHAVE, identifier: id });
      if (ws) {
        const fechar = setTimeout(() => { try { ws.close(); } catch { /* já fechou */ } }, 200);
        fechar.unref?.();
      }
      if (r.motivo) log('casan: terminou na etapa ' + etapa + ' (' + r.motivo + ')');
      ok(r);
    };
    const encerrar = (motivo) => acabar(lerFatura(tudo) ? { texto: tudo } : { motivo, etapa });
    const esperar = () => {
      clearTimeout(espero);
      espero = setTimeout(() => encerrar(etapa === 'conexao' ? 'sem_conexao' : !iniciou ? 'sem_sessao' : recebeuTexto ? 'sem_retorno' : 'sem_saudacao'), esperaMs);
    };
    const dizer = (valor, opcao) => {
      const o = { event: 'new_message', value: valor, secretkey: CHAVE, identifier: id, tmp_id: Date.now() + '-' + Math.random().toString(36).slice(2, 7) };
      if (opcao?.tipo) o[opcao.tipo] = opcao.id;
      esperar();
      if (!mandar(o)) encerrar('conexao_caiu');
    };
    const pensar = () => {
      if (fim) return;
      if (lerFatura(tudo)) return acabar({ texto: tudo });
      if (baixando) return;
      if (fechou) return encerrar('encerrado');
      if (!iniciou || !novas.length) return;
      const lote = novas.splice(0);
      if (lote.some((m) => semContaEmAberto(m.message_text))) return encerrar('sem_fatura');
      const d = decidir(lote, dados, usadas);
      if (d.esperar) return;
      if (d.falta) return acabar({ falta: d.falta });
      if (d.parar) { try { const ops = lote.flatMap(opcoesDe).map((o) => String(o.texto).slice(0, 40)).slice(0, 8), fim = String(lote[lote.length - 1].message_text || '').replace(/<[^>]+>/g, ' ').replace(/\d/g, '#').replace(/\s+/g, ' ').trim().slice(-160); log(`casan: passo sem resposta — opções: ${ops.length ? ops.join(' | ') : '(nenhuma)'} — fim da mensagem: ${fim}`); } catch { /* só diagnóstico */ } return encerrar('precisa_acao'); }
      mudarEtapa('busca_da_fatura');
      log('casan: respondeu ' + (d.campo || 'uma opção do menu'));
      dizer(d.valor, d.opcao);
    };
    const agendar = () => { clearTimeout(loteTimer); loteTimer = setTimeout(pensar, calma); };
    const iniciarSePronto = () => {
      if (fim || iniciou || !aceitou || !id) return;
      iniciou = true;
      mudarEtapa('saudacao');
      if (recebeuTexto) { esperar(); agendar(); }
      else dizer('[início automatico]');
    };
    try { ws = abrir(); } catch { return encerrar('sem_conexao'); }
    prazo = setTimeout(() => encerrar('prazo_total'), prazoMs);
    esperar();
    ws.onopen = () => {
      if (fim) return;
      mudarEtapa('abertura_da_sessao');
      esperar();
      if (!mandar({ event: 'start_conversation', secretKey: CHAVE, identifier: null, name: '', email: null, phone_number: null, features: ['interactive'], fwd_token: null, flowbot: false })) encerrar('sem_conexao');
    };
    ws.onerror = () => encerrar(iniciou ? 'conexao_caiu' : 'sem_conexao');
    ws.onclose = () => { fechou = true; if (!baixando) encerrar(iniciou ? 'encerrado' : 'sem_sessao'); };
    ws.onmessage = (ev) => {
      if (fim) return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event === 'ping') { mandar({ event: 'pong' }); return; }
      if (m.event === 'new_identifier') { id = m.identifier || id; iniciarSePronto(); return; }
      if (m.event === 'start_conversation') {
        if (!m.status) return encerrar('sessao_recusada');
        aceitou = true;
        id = m.identifier || id;
        iniciarSePronto();
        return;
      }
      if (m.event === 'close_conversation') { fechou = true; if (!baixando) encerrar('encerrado'); return; }
      if (m.event !== 'new_message' || m.message_type === 'incoming') return;
      if (m.message_id != null) {
        mandar({ event: 'message_received', status: true, message_id: m.message_id });
        if (vistos.has(m.message_id)) return;
        vistos.add(m.message_id);
      }
      const t = [m.message_text, m.data?.message_text, m.data?.text, m.data].find((x) => typeof x === 'string' && x.trim()) || '';
      novas.push({ ...m, message_text: t });
      tudo += '\n' + t.replace(/<[^>]+>/g, ' ');
      if (t || m.fileData?.url || opcoesDe(m).length) recebeuTexto = true;
      esperar();
      const links = [m.fileData?.url, ...[...t.matchAll(/https:\/\/[^\s)"'<>]+/g)].map((x) => x[0]).filter((x) => /\.pdf(\?|$)/i.test(x))];
      for (const u of links) {
        if (!u || !SITE.test(u) || linksVistos.has(u)) continue;
        linksVistos.add(u); baixando++;
        Promise.resolve().then(() => baixar(u)).then((b) => { tudo += '\n' + require('./pdf-texto').textoPdf(b); })
          .catch(() => log('! casan: falha ao ler o PDF recebido')).finally(() => { baixando--; if (!fim) agendar(); });
      }
      agendar();
    };
  });
}
module.exports = { pedirFatura, decidir, opcoesDe, semContaEmAberto };
