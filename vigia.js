'use strict';
/**
 * Vigia da ponte — o lado de FORA do alarme.
 *
 * Ele confere a ponte de tempos em tempos e dá um "oi" para o Healthchecks SÓ quando
 * está tudo bem. Se a ponte morrer, travar ou o WhatsApp ficar desconectado, o oi para
 * de chegar e o Healthchecks manda e-mail. É o contrário da lógica normal: silêncio = problema.
 *
 * Uso:
 *   node vigia.js            fica vigiando (1 minuto entre conferências)
 *   node vigia.js uma-vez    confere uma vez e mostra o resultado (bom para testar)
 *
 * Configuração (.env, opcional):
 *   HEALTHCHECKS_URL=https://hc-ping.com/xxxxxxxx   (sem isso ele só registra no log)
 *   VIGIA_URL=http://127.0.0.1:3999                 (endereço da ponte)
 *   VIGIA_INTERVALO=60                              (segundos entre conferências)
 *   VIGIA_FORA=15                                   (minutos de WhatsApp fora antes de calar o ping)
 */
const fs = require('fs');
const path = require('path');

const URL_PADRAO = 'http://127.0.0.1:3999';
const INTERVALO_PADRAO_S = 60;
const FORA_PADRAO_MIN = 15;

function lerEnv(base) {
  const env = { ...process.env };
  try {
    const txt = fs.readFileSync(path.join(base, '.env'), 'utf8');
    for (const linha of txt.split(/\r?\n/)) {
      const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* sem .env */ }
  return env;
}

async function pegar(url, timeoutMs = 5000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    // connection: close evita socket keep-alive pendurado (foi o que derrubou o Node ao sair no Windows)
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'ponte-vigia/1', connection: 'close' } });
    return { ok: r.ok, status: r.status, texto: await r.text().catch(() => '') };
  } finally { clearTimeout(t); }
}

/**
 * Cria o vigia. Devolve { conferir, bater, umaVez, iniciar, estado, parar }.
 * avisar(texto): opcional, chamado quando muda de estado (útil para postar no Slack).
 */
function criarVigia({ base = __dirname, url = null, healthchecksUrl = null, intervaloMs = null, foraMs = null, timeoutMs = 5000, log = () => {}, avisar = null, estacaoUrl = null, cuidarEstacao = null } = {}) {
  const env = lerEnv(base);
  const alvo = String(url || env.VIGIA_URL || URL_PADRAO).replace(/\/$/, '');
  const hc = healthchecksUrl === null ? String(env.HEALTHCHECKS_URL || '').trim() : String(healthchecksUrl || '').trim();
  const intervalo = intervaloMs || Number(env.VIGIA_INTERVALO || INTERVALO_PADRAO_S) * 1000;
  const foraMax = foraMs || Number(env.VIGIA_FORA || FORA_PADRAO_MIN) * 60000;

  // Estação do WhatsApp (zap.js): se existir token, ela é cuidada também.
  const tokenEstacao = (() => { try { return fs.readFileSync(path.join(base, 'zap', 'token.txt'), 'utf8').trim(); } catch { return ''; } })();
  const zapUrl = String(estacaoUrl || env.ZAP_URL || 'http://127.0.0.1:3994').replace(/\/$/, '');
  const cuidarZap = cuidarEstacao === null ? !!tokenEstacao : !!cuidarEstacao;
  // A estação só pode ser levantada por quem tem o Chrome dela. No S20 a estação fica no
  // notebook: ZAP_URL aponta para a rede e aqui não se sobe `zap.js`. VIGIA_SEM_ESTACAO=1 força o mesmo.
  const estacaoLocal = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(zapUrl);
  const podeSubirZap = cuidarZap && estacaoLocal && process.env.VIGIA_SEM_ESTACAO !== '1';
  let ultimaTentativaZap = 0;
  let zapVivo = null;

  const estado = {
    em: 0, ok: false, whatsapp: null, slack: null, motivo: '', foraDesde: 0,
    pings: 0, falhas: 0, ultimoPing: 0, ultimoErro: '', desde: Date.now(),
    estacao: null,
  };

  /** A estação responde? Se não, tenta subir (no máximo a cada 2 min) e considera a ponte doente. */
  async function conferirEstacao() {
    if (!cuidarZap) return { ok: true, pulou: true };
    try {
      const r = await pegar(zapUrl + '/status?token=' + encodeURIComponent(tokenEstacao), 4000);
      if (!r.ok) throw new Error('estação respondeu ' + r.status);
      let j = {}; try { j = JSON.parse(r.texto); } catch { throw new Error('estação respondeu algo que não é JSON'); }
      zapVivo = !!j.pronto;
      estado.estacao = { ok: true, pronto: zapVivo, numero: j.numero || '' };
      return { ok: true, pronto: zapVivo };
    } catch (e) {
      estado.estacao = { ok: false, motivo: e.message };
      if (podeSubirZap && Date.now() - ultimaTentativaZap > 120000) {
        ultimaTentativaZap = Date.now();
        log('! vigia: estação fora (' + e.message + '); tentando subir de novo');
        try {
          const p = require('child_process').spawn(process.execPath, ['zap.js'], { cwd: base, detached: true, stdio: 'ignore', windowsHide: true });
          p.unref();
        } catch (err) { log('! vigia: não consegui subir a estação: ' + err.message); }
      }
      return { ok: false, motivo: 'estação do WhatsApp fora' };
    }
  }
  // Estação de IA (ia.js): se houver token, vigia e levanta também. Não derruba o alerta
  // externo, porque a ponte segue de pé — é degradação parcial, não queda.
  const tokenIA = (() => { try { return fs.readFileSync(path.join(base, 'ia', 'token.txt'), 'utf8').trim(); } catch { return ''; } })();
  const iaUrl = String(env.IA_URL || 'http://127.0.0.1:3993').replace(/\/$/, '');
  let ultimaTentativaIA = 0;
  let iaViva = null;
  async function conferirIA() {
    if (!tokenIA) return;
    try {
      const r = await pegar(iaUrl + '/status?token=' + encodeURIComponent(tokenIA), 4000);
      if (!r.ok) throw new Error('IA respondeu ' + r.status);
      iaViva = true;
    } catch (e) {
      iaViva = false;
      if (Date.now() - ultimaTentativaIA > 120000) {
        ultimaTentativaIA = Date.now();
        log('! vigia: estação de IA fora (' + e.message + '); tentando subir de novo');
        try {
          const p = require('child_process').spawn(process.execPath, ['ia.js'], { cwd: base, detached: true, stdio: 'ignore', windowsHide: true });
          p.unref();
        } catch (err) { log('! vigia: não consegui subir a IA: ' + err.message); }
      }
    }
  }

  let timer = null;
  let ultimoOk = null;

  /** Confere a ponte. Não lança: devolve sempre { ok, motivo }. */
  async function conferir() {
    const antes = { ...estado };
    estado.em = Date.now();
    // Primeiro a estação: sem ela o WhatsApp não existe, mesmo com a ponte de pé.
    const est = await conferirEstacao();
    await conferirIA();
    estado.ia = { viva: iaViva };
    if (!est.ok) {
      estado.ok = false;
      estado.whatsapp = null;
      estado.motivo = est.motivo;
      if (ultimoOk !== false) { ultimoOk = false; avisar && avisar('⚠️ Vigia: ' + est.motivo + '.').catch(() => {}); }
      return { ok: false, motivo: estado.motivo, antes };
    }
    try {
      const r = await pegar(alvo + '/status', timeoutMs);
      if (!r.ok) throw new Error('a ponte respondeu ' + r.status);
      let j = {};
      try { j = JSON.parse(r.texto); } catch { throw new Error('a ponte respondeu algo que não é JSON'); }
      estado.whatsapp = j.whatsapp || null;
      estado.slack = j.slack || null;
      const zapOk = estado.whatsapp === 'conectado';
      if (zapOk) { estado.ok = true; estado.foraDesde = 0; estado.motivo = ''; }
      else {
        estado.ok = false;
        if (!estado.foraDesde) estado.foraDesde = Date.now();
        const fora = Date.now() - estado.foraDesde;
        estado.motivo = 'WhatsApp ' + (estado.whatsapp || 'desconhecido') + ' há ' + Math.round(fora / 60000) + ' min';
        // Reconectando: só vira "problema" depois do tempo limite.
        if (fora < foraMax) { estado.ok = true; estado.motivo += ' (dentro do tempo de reconexão)'; }
      }
      if (ultimoOk !== estado.ok) {
        ultimoOk = estado.ok;
        avisar && avisar(estado.ok ? '✅ Vigia: a ponte voltou a responder.' : '⚠️ Vigia: ' + estado.motivo + '.').catch(() => {});
      }
      return { ok: estado.ok, motivo: estado.motivo, antes };
    } catch (e) {
      estado.ok = false;
      estado.whatsapp = null;
      estado.slack = null;
      estado.ultimoErro = e.name === 'AbortError' ? 'a ponte não respondeu em ' + Math.round(timeoutMs / 1000) + ' s' : e.message;
      estado.motivo = estado.ultimoErro;
      if (ultimoOk !== false) {
        ultimoOk = false;
        avisar && avisar('⚠️ Vigia: ' + estado.ultimoErro).catch(() => {});
      }
      return { ok: false, motivo: estado.motivo, antes };
    }
  }

  /** Dá o "oi" para o Healthchecks, só quando saudável. Sem URL configurada, não faz nada. */
  async function bater(saudavel) {
    if (!hc) return { ping: false, motivo: 'HEALTHCHECKS_URL não configurado' };
    if (!saudavel) return { ping: false, motivo: 'não dei o oi (ponte com problema: é assim que o e-mail sai)' };
    try {
      const r = await pegar(hc, timeoutMs);
      if (!r.ok) throw new Error('Healthchecks respondeu ' + r.status);
      estado.pings += 1;
      estado.ultimoPing = Date.now();
      return { ping: true };
    } catch (e) {
      estado.falhas += 1;
      estado.ultimoErro = 'ping: ' + e.message;
      log('! vigia: ' + estado.ultimoErro);
      return { ping: false, motivo: e.message };
    }
  }

  async function umaVez() {
    const c = await conferir();
    const b = await bater(c.ok);
    return { ok: c.ok, motivo: c.motivo, ping: b.ping, semPing: b.motivo || null, whatsapp: estado.whatsapp };
  }

  async function passo() {
    const r = await umaVez();
    if (!r.ok) log('! vigia: ' + r.motivo);
    return r;
  }

  function iniciar() {
    log('vigia: conferindo ' + alvo + ' a cada ' + Math.round(intervalo / 1000) + ' s' + (hc ? '; oi para o Healthchecks quando estiver bem' : '; sem HEALTHCHECKS_URL, só registro no log'));
    passo().catch(() => {});
    // SEM unref: quem roda como serviço precisa deste timer vivo (com unref o Node encerra sozinho)
    timer = setInterval(() => { passo().catch(() => {}); }, intervalo);
    return { parar };
  }

  function parar() { if (timer) clearInterval(timer); timer = null; }

  return { conferir, bater, umaVez, iniciar, parar, estado };
}

module.exports = { criarVigia };

if (require.main === module) {
  const uma = process.argv[2] === 'uma-vez';
  const logar = require('./agentes').registrar({ base: __dirname, nome: 'vigia', arquivo: 'vigia.log' });
  const v = criarVigia({ log: logar });
  if (uma) {
    // sem process.exit: deixa o Node fechar sozinho (sair na força com soquete aberto trava no Windows)
    v.umaVez().then((r) => { console.log(JSON.stringify(r, null, 1)); process.exitCode = r.ok ? 0 : 1; });
  } else {
    // Instância única: se já houver um vigia rodando, sai calado (o iniciar.bat chama este comando a cada boot).
    const trava = require('net').createServer();
    trava.once('error', (e) => {
      if (e.code === 'EADDRINUSE') { console.log('vigia: já tem um rodando, não subi outro.'); process.exit(0); }
      console.error('vigia: ' + e.message); process.exit(1);
    });
    trava.listen(3995, '127.0.0.1', () => {
      v.iniciar();
      process.on('SIGINT', () => { v.parar(); trava.close(); process.exit(0); });
    });
  }
}
