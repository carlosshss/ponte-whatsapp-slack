'use strict';
/**
 * Robô aspirador KaBuM! Smart 700 pela rede local (Tuya 3.3), direto do S20, sem nuvem e sem pacote novo.
 * Porta as funções do programa "Robô Aspirador" do notebook (CantosSmart700): estado, iniciar, pausar, retomar,
 * parar, voltar à base, localizar, ajustes, limpar cômodos e o PLANO em sequência com troca de pano.
 *
 * Dados (fora do git e de ~/ponte; nunca em config.json/estado.json):
 *   ~/ponte-work/robo/robo.json  { ip, id, protocolo, chave, presets }   modo 600. A chave nunca vai a log nem a mensagem.
 *   ~/ponte-work/robo/mapa.json  { comodos:[{nome,id,passadas,incluido,limites}], imagemPng, geometria }   (sem segredo)
 * O IP muda por DHCP: se a conexão falha, a ponte escuta o anúncio UDP 6667 do robô (gwId = id) e grava o IP novo.
 * O robô aceita UMA conexão TCP por vez: cada ação abre, faz e fecha. Se o programa do notebook estiver conectado,
 * a resposta é "ocupado" (sem tentar em laço).
 *
 * API (aba do painel e WhatsApp). Mesmo objeto para todos: const robo = require('./robo-aspirador').padrao();
 *   await robo.estado()          → {ok:true, bateria, estado, estadoTexto, modo, falha, falhaTexto, area, minutos,
 *                                    ajustes:{succao,agua,volume,naoPerturbe,retomar,panoY}, ip, lidoEm}
 *                                   ou {ok:false, motivo:'ocupado'|'offline'|'chave'|'sem-config'|'erro', texto}
 *   await robo.acao(nome, args)  → {ok, texto, estado?}   nome: iniciar | pausar | retomar | parar | base | localizar | limparFalha | ajustar
 *                                   ajustar: {succao:'baixa'|'normal'|'alta', agua:'desligada'|'baixa'|'media'|'alta',
 *                                             volume:0-100, naoPerturbe:bool, retomar:bool, panoY:bool}
 *   robo.comodos()               → [{nome, id, passadas, incluido}]   (do mapa salvo)
 *   robo.mapa()                  → {imagemPng, comodos:[{nome,id,limites}], geometria, padroes:{panoACada, terminarNaBase}} | null
 *   await robo.plano(itens, op)  → {ok, texto}   itens: [{comodo:'Sala', passadas:3}, ...] na ordem
 *                                   op: {panoACada:N (0 = sem troca), terminarNaBase:true, succao, agua}
 *                                   confere o robô e devolve; a limpeza segue em segundo plano e avisa o andamento.
 *   robo.continuar()             → {ok, texto}   depois da troca de pano
 *   await robo.cancelar()        → {ok, texto}   cancela o plano e para o robô
 *   robo.planoAtual()            → null | {id, situacao:'rodando'|'esperando-pano'|'concluido'|'interrompido'|'cancelado',
 *                                    itens:[{comodo,id,passadas,feitas,situacao}], atual, mensagens:[{em,texto}], inicio, fim}
 *   robo.aoMudar(fn)             → assina mudanças do plano: fn(planoAtual()); devolve a função que desassina
 *   (15/12, acréscimos compatíveis)
 *   robo.prepararPlano(itens, op) → {ok:true, itens:[{comodo,id,passadas}], opcoes} | {ok:false, texto}  (só confere, não toca o robô)
 *   robo.planoSalvo()            → plano que estava andando quando a ponte caiu (de ~/ponte-work/robo/plano.json) ou null
 *   robo.restantes(plano)        → [{comodo, passadas}] que faltam desse plano (o cômodo da vez com as passadas que faltam)
 *   robo.planoParado()           → último plano interrompido ou cancelado que ainda dá para seguir (até 24 h) ou null
 *   await robo.retomarPlano()    → {ok, texto}   segue o plano parado do ponto em que ficou
 *   await robo.comodoPronto(i, nome) → {ok, texto}   o dono diz que o cômodo i do plano já está pronto: sai da fila; se é o da vez, o robô para e segue
 *   robo.descartarPlanoSalvo(t)  → marca o plano salvo como interrompido (não mexe no robô)
 *   robo.barreiras()             → {situacao(), ler(), enviar(pedido)} paredes virtuais e zonas proibidas, pela rede local (robo-barreiras.js)
 *   robo.aguaDosComodos()        → {Sala:'alta', ...} água que o robô usou em cada cômodo da última vez (vista durante a limpeza)
 * CONFIRMAÇÃO: este módulo executa o que pedem. A confirmação do dono (enquete "Sim, executar") fica em robo-comandos.js,
 * que é a porta do WhatsApp e do Claude. Notificações do plano saem por `avisar` (agrupadas e limitadas, nunca em laço).
 * Plano em andamento é gravado em ~/ponte-work/robo/plano.json (sem chave): se a ponte reiniciar, robo-comandos avisa e pergunta.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { gravarAtomico } = require('./gravacao-atomica');

// ------------------------------------------------------------------ protocolo Tuya 3.3 (puro, testável)
const PREFIXO = 0x000055aa, SUFIXO = 0x0000aa55;
const CMD = { CONTROL: 7, STATUS: 8, HEART_BEAT: 9, DP_QUERY: 10, CONTROL_NEW: 13 };
const SEM_CABECALHO = new Set([CMD.DP_QUERY, CMD.HEART_BEAT]); // na 3.3 estes vão sem o "3.3" + 12 zeros
const CHAVE_ANUNCIO = crypto.createHash('md5').update('yGAdlopoPVldABfn').digest();

const TABELA_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff; for (const b of buf) c = TABELA_CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}
const cifrar = (chave, dados) => { const c = crypto.createCipheriv('aes-128-ecb', chave, null); return Buffer.concat([c.update(dados), c.final()]); };
const decifrar = (chave, dados) => { const d = crypto.createDecipheriv('aes-128-ecb', chave, null); return Buffer.concat([d.update(dados), d.final()]); };

/** Quadro 0x000055AA | seq | cmd | tamanho | [retorno] payload | crc32 | 0x0000AA55. */
function montarQuadro(seq, cmd, payload, retorno = null) {
  const corpo = retorno == null ? Buffer.from(payload) : Buffer.concat([u32(retorno), Buffer.from(payload)]);
  const cab = Buffer.alloc(16);
  cab.writeUInt32BE(PREFIXO, 0); cab.writeUInt32BE(seq >>> 0, 4); cab.writeUInt32BE(cmd, 8); cab.writeUInt32BE(corpo.length + 8, 12);
  const semCrc = Buffer.concat([cab, corpo]);
  return Buffer.concat([semCrc, u32(crc32(semCrc)), u32(SUFIXO)]);
}
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; }

/** Lê os quadros completos do buffer. comRetorno: quadros do robô trazem 4 bytes de código de retorno. */
function lerQuadros(buf, comRetorno = true) {
  const quadros = [];
  let p = 0;
  while (buf.length - p >= 24) {
    if (buf.readUInt32BE(p) !== PREFIXO) { const i = buf.indexOf(Buffer.from([0, 0, 0x55, 0xaa]), p + 1); if (i < 0) { p = buf.length; break; } p = i; continue; }
    const tam = buf.readUInt32BE(p + 12);
    if (tam < 8 || tam > 65536) { p += 4; continue; }
    const total = 16 + tam;
    if (buf.length - p < total) break;
    const q = buf.subarray(p, p + total);
    let corpo = q.subarray(16, total - 8);
    const crcOk = crc32(q.subarray(0, total - 8)) === q.readUInt32BE(total - 8) && q.readUInt32BE(total - 4) === SUFIXO;
    let retorno = null;
    if (comRetorno && corpo.length >= 4 && (corpo.readUInt32BE(0) & 0xffffff00) === 0) { retorno = corpo.readUInt32BE(0); corpo = corpo.subarray(4); }
    quadros.push({ seq: q.readUInt32BE(4), cmd: q.readUInt32BE(8), retorno, payload: Buffer.from(corpo), crcOk });
    p += total;
  }
  return { quadros, resto: buf.subarray(p) };
}

function codificar(chave, cmd, obj) {
  const cifrado = cifrar(chave, Buffer.from(JSON.stringify(obj)));
  return SEM_CABECALHO.has(cmd) ? cifrado : Buffer.concat([Buffer.from('3.3'), Buffer.alloc(12), cifrado]);
}
/** Payload do robô → objeto JSON, texto ou null. Lança {chave:true} se não decifra com a chave (chave errada). */
function decodificar(chave, payload) {
  if (!payload || !payload.length) return null;
  let p = payload;
  if (p.length >= 15 && p.subarray(0, 3).toString('latin1') === '3.3') p = p.subarray(15);
  if (p.length && p.length % 16 === 0) {
    try { p = decifrar(chave, p); } catch { const e = new Error('chave'); e.chave = true; throw e; }
  }
  const t = p.toString('utf8');
  try { return JSON.parse(t); } catch { return t; }
}

/** Comando complexo (DP 105) "limpar cômodos" no quadro curto do app Tuya: AA tam 37 passadas qtd ids… soma, em Base64. */
function quadroComodos(ids, passadas = 1) {
  const corpo = Buffer.from([0x37, passadas, ids.length, ...ids]);
  let soma = 0; for (const b of corpo) soma = (soma + b) % 256;
  return Buffer.concat([Buffer.from([0xaa, corpo.length]), corpo, Buffer.from([soma])]).toString('base64');
}
/** Lê um quadro curto 0x37/0x14/0x15 (o robô às vezes relata os cômodos): {cmd, passadas, ids} | null. */
function lerQuadroComodos(valor) {
  if (typeof valor !== 'string' || valor.length > 1024) return null;
  let raw; try { raw = Buffer.from(valor, 'base64'); } catch { return null; }
  if (raw.length < 5 || raw[0] !== 0xaa || raw.length !== raw[1] + 3) return null;
  const corpo = raw.subarray(2, 2 + raw[1]);
  if (![0x14, 0x15, 0x37].includes(corpo[0])) return null;
  const d = corpo.subarray(1);
  if (d.length >= 3 && d[0] >= 1 && d[0] <= 5 && d[1] === d.length - 2) return { cmd: corpo[0], passadas: d[0], ids: [...d.subarray(2)] };
  if (d.length >= 2 && d[0] === d.length - 1) return { cmd: corpo[0], passadas: null, ids: [...d.subarray(1)] };
  return null;
}

/** Anúncio UDP 6667 do robô → {ip, gwId, version, productKey} | null. */
function lerAnuncio(msg) {
  const { quadros } = lerQuadros(Buffer.from(msg), true);
  const q = quadros[0];
  if (!q || !q.payload.length) return null;
  let p = q.payload;
  try { if (p.length % 16 === 0) p = decifrar(CHAVE_ANUNCIO, p); } catch { /* 3.1 manda em texto */ }
  try { const j = JSON.parse(p.toString('utf8').replace(/^[^{]*/, '')); return j && j.gwId ? j : null; } catch { return null; }
}

// ------------------------------------------------------------------ o que cada DP quer dizer (perfil "Smart 700 original")
const DP = { ativo: '2', modo: '3', estado: '5', bateria: '6', localizar: '13', succao: '14', area: '16', minutos: '17', falha: '18',
  pausa: '101', agua: '102', comando: '105', naoPerturbe: '107', msgComodos: '109', retomar: '110', volume: '112', panoY: '113' };
const DPS_CONHECIDOS = ['2', '3', '5', '6', '14', '16', '17', '18', '101', '102', '107', '109', '110', '111', '112', '113'];
const SUCCAO = { baixa: 'quiet', normal: 'normal', alta: 'strong' };
const AGUA = { desligada: '0', baixa: '1', media: '2', alta: '3' };
const ESTADOS = {
  standby: 'Em espera', charging: 'Carregando na base', charge_done: 'Carregado na base', docked: 'Na base', sleep: 'Em repouso',
  wall_follow: 'Seguindo paredes', wallfollow: 'Seguindo paredes', wall_clean: 'Seguindo paredes', smart_clean: 'Limpando', smart: 'Limpando',
  cleaning: 'Limpando', zone_clean: 'Limpando área', part_clean: 'Limpeza pontual', paused: 'Pausado', pause: 'Pausado',
  to_charge: 'Voltando à base', goto_charge: 'Voltando à base', fault: 'Falha no robô', select_room: 'Limpando cômodo', selectroom: 'Limpando cômodo',
  pick_zone: 'Limpeza por zona', pick_zone_clean: 'Limpando zona', goto_pos: 'Indo ao ponto',
};
const FALHAS = { 2: 'roda esquerda suspensa', 4: 'escova central travada', 8: 'roda direita suspensa', 16: 'roda esquerda travada',
  32: 'roda direita travada', 64: 'desnível detectado', 128: 'escova lateral travada', 512: 'colisão', 1024: 'reservatório de pó',
  4096: 'sensor de piso', 32768: 'motor de sucção travado', 65536: 'corrente alta', 131072: 'contato da base' };
const LIMPANDO = new Set(['smart_clean', 'smart', 'cleaning', 'zone_clean', 'part_clean', 'selectroom', 'select_room', 'pick_zone_clean']);
const BORDAS = new Set(['wall_follow', 'wallfollow', 'wall_clean']);
const NA_BASE = new Set(['charging', 'charge_done', 'docked']);
const PODE_INICIAR = new Set([...NA_BASE, 'standby', 'sleep', 'pause', 'paused']);
const ENTRE_COMODOS = new Set([...NA_BASE, 'standby', 'sleep']);
const COMODO = new Set(['selectroom', 'select_room']);
const VOLTANDO = new Set(['to_charge', 'goto_charge']);
const PAUSADO = new Set(['pause', 'paused']);

const textoFalha = (codigo) => (Number.isInteger(codigo) && codigo > 0)
  ? (Object.entries(FALHAS).filter(([b]) => codigo & Number(b)).map(([, t]) => t).join(', ') || `código ${codigo} (desconhecido; veja no app KaBuM! Smart)`) : '';

// ------------------------------------------------------------------ segredos: a chave nunca sai em log, aviso, resposta ou erro
const SEGREDOS = new Set();
const escaparRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Tira a chave (e qualquer campo "chave"/"key" de JSON) de um texto antes de ele sair do módulo. */
function redigir(texto) {
  let t = String(texto == null ? '' : texto);
  for (const s of SEGREDOS) if (s) t = t.replace(new RegExp(escaparRx(s), 'g'), '[chave oculta]').replace(new RegExp(escaparRx(JSON.stringify(s).slice(1, -1)), 'g'), '[chave oculta]');
  return t.replace(/("?(?:chave|local_?key|localKey|key)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,}]+)/gi, '$1"[oculto]"');
}
const nomeDe = (mapa, valor) => (Object.entries(mapa).find(([, v]) => v === String(valor)) || [])[0] || null;
const inteiro = (v) => (Number.isInteger(v) ? v : (/^\d+$/.test(String(v ?? '')) ? Number(v) : null));

/** dps cru → resumo legível (o mesmo para o painel e o WhatsApp). */
function resumirEstado(dps) {
  const d = dps || {};
  const falha = inteiro(d[DP.falha]);
  return {
    bateria: inteiro(d[DP.bateria]), estado: d[DP.estado] ?? null, estadoTexto: ESTADOS[d[DP.estado]] || (d[DP.estado] ? String(d[DP.estado]) : 'desconhecido'),
    modo: d[DP.modo] ?? null, falha: falha || 0, falhaTexto: textoFalha(falha), area: inteiro(d[DP.area]), minutos: inteiro(d[DP.minutos]),
    ajustes: {
      succao: nomeDe(SUCCAO, d[DP.succao]), agua: nomeDe(AGUA, d[DP.agua]), volume: inteiro(d[DP.volume]),
      naoPerturbe: typeof d[DP.naoPerturbe] === 'boolean' ? d[DP.naoPerturbe] : null,
      retomar: typeof d[DP.retomar] === 'boolean' ? d[DP.retomar] : null, panoY: typeof d[DP.panoY] === 'boolean' ? d[DP.panoY] : null,
    },
  };
}

// ------------------------------------------------------------------ erros e tempos
class ErroRobo extends Error { constructor(motivo, texto) { super(redigir(texto)); this.motivo = motivo; } }
class Interrompido extends Error {}
class Pulado extends Error {} // o dono marcou o cômodo da vez como pronto
const TEXTOS = {
  ocupado: 'O robô aspirador não atendeu: o programa "Robô Aspirador" do notebook (ou o app do celular) está usando o robô. Feche o programa no notebook e tente de novo.',
  offline: 'Não achei o robô aspirador na rede: ele não respondeu no IP salvo e não se anunciou no Wi-Fi. Veja se está ligado e no Wi-Fi.',
  mudo: 'O robô aspirador conectou, mas não respondeu: o programa "Robô Aspirador" do notebook pode estar usando o robô (feche e tente de novo). Se continuar, a chave salva pode estar desatualizada.',
  chave: 'A chave local do robô não confere (ele foi pareado de novo no app?). É preciso exportar a chave de novo do notebook.',
  'sem-config': 'O robô aspirador ainda não foi configurado neste aparelho (falta ~/ponte-work/robo/robo.json).',
  'config-invalida': 'O arquivo do robô aspirador (~/ponte-work/robo/robo.json) está com defeito: não é um JSON válido ou falta IP/id/chave. Exporte de novo do notebook.',
  tempo: 'O robô aspirador demorou demais para responder (tempo esgotado). Veja se ele está ligado e no Wi-Fi.',
};
/** Erro de rede/robô em português simples (para avisos ao dono). */
const MOTIVOS = { ocupado: 'robô ocupado (o programa do notebook ou o app do celular está conectado nele)', offline: 'sem conexão com o robô (não achei ele no Wi-Fi)',
  mudo: 'o robô conectou mas não respondeu', chave: 'a chave do robô não confere', 'sem-config': 'robô não configurado', 'config-invalida': 'arquivo do robô com defeito',
  derrubou: 'o robô derrubou a conexão', recusou: 'o robô recusou a conexão', erro: 'erro ao falar com o robô' };
const TEMPOS = {
  conectar: 4000, resposta: 5000, retentar: 1500, folga: 250, descoberta: 8000, cacheDescoberta: 60000, intervalo: 700, confirmaAcao: 2000, inicioGeral: 5000,
  enquete: 3000, leitura: 30000, respostaComodo: 4000, autoInicio: 3000, inicioPoll: 6000, confirmarInicio: 2000, entreTentativas: 2000,
  aposErroEnvio: 3000, pausaVolta: 15000, tentativasPausa: 3, assentar: 1000, esperaBase: 240000, retornoBase: 240000, acordar: 45000,
  falhaConfirma: 3000, offline: 90000, limiteComodo: 3600000, recarga: 5 * 3600000, cheioGraca: 240000, avisoRecarga: 300000,
  lembretePano: 30 * 60000, limitePano: 6 * 3600000,
  batida: 10000, passoLongo: 200,
  semResposta: 20000, avisoRepetido: 10 * 60000, avisosPorHora: 30, acompanhar: 15000, limiteGeral: 4 * 3600000,
};
const BATERIA_MINIMA = 20, BATERIA_PASSADA = 30, BATERIA_SEM_RETOMADA = 40, BATERIA_RETOMA = 60, VOLTA_SOZINHO = 21, CHEIA = 95;

// ------------------------------------------------------------------ conexão curta com o robô
class Sessao {
  constructor(sock, chave, id, T, estadoProtocolo) {
    Object.assign(this, { sock, chave, id, T, proto: estadoProtocolo, seq: 1, buf: Buffer.alloc(0), fila: [], espera: null, fechado: false });
    sock.on('data', (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      const { quadros, resto } = lerQuadros(this.buf, true);
      this.buf = Buffer.from(resto);
      for (const q of quadros) {
        if (q.cmd === CMD.HEART_BEAT) continue;
        let dados; try { dados = decodificar(this.chave, q.payload); } catch { dados = { erroChave: true }; }
        if (this.aoDps && dados && dados.dps) this.aoDps(dados.dps); // sessão longa: vê tudo o que o robô informa
        this.fila.push({ cmd: q.cmd, dados });
      }
      if (quadros.length) this.acordar();
    });
    sock.on('close', () => { this.fechado = true; this.acordar(); });
    sock.on('error', () => {});
  }
  acordar() { const w = this.espera; this.espera = null; if (w) w(); }
  async proximo(ms) {
    const limite = Date.now() + ms;
    while (!this.fila.length) {
      if (this.fechado) throw new ErroRobo('derrubou', 'O robô fechou a conexão.');
      const resta = limite - Date.now();
      if (resta <= 0) return null;
      await new Promise((ok) => { const t = setTimeout(() => { this.espera = null; ok(); }, resta); this.espera = () => { clearTimeout(t); ok(); }; });
    }
    const m = this.fila.shift();
    if (m.dados && m.dados.erroChave) throw new ErroRobo('chave', TEXTOS.chave);
    return m;
  }
  enviar(cmd, obj) {
    if (this.fechado) throw new ErroRobo('derrubou', 'O robô fechou a conexão.');
    this.sock.write(montarQuadro(this.seq++, cmd, codificar(this.chave, cmd, obj)));
  }
  agoraT() { return String(Math.floor(Date.now() / 1000)); }
  /** Estado completo (o que traz o DP 5). Detecta o tipo "device22" (resposta "data unvalid") como o tinytuya. */
  async consultar() {
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      if (this.proto.device22) this.enviar(CMD.CONTROL_NEW, { devId: this.id, uid: this.id, t: this.agoraT(), dps: Object.fromEntries(DPS_CONHECIDOS.map((k) => [k, null])) });
      else this.enviar(CMD.DP_QUERY, { gwId: this.id, devId: this.id, uid: this.id, t: this.agoraT() });
      const junta = {}, limite = Date.now() + this.T.resposta;
      while (Date.now() < limite) {
        const m = await this.proximo(limite - Date.now());
        if (!m) break;
        if (typeof m.dados === 'string' && m.dados.includes('data unvalid')) { this.proto.device22 = true; break; }
        if (m.dados && m.dados.dps) {
          Object.assign(junta, m.dados.dps);
          // só a resposta ao pedido traz o estado completo; atualização avulsa (ex.: só o DP 5 ou o 17) não basta
          const resposta = m.cmd === CMD.DP_QUERY || (this.proto.device22 && (m.cmd === CMD.STATUS || m.cmd === CMD.CONTROL_NEW)) || DP.bateria in m.dados.dps;
          if (resposta && DP.estado in m.dados.dps) return junta;
        }
      }
    }
    throw new ErroRobo('mudo', 'O robô conectou, mas não respondeu ao pedido de estado.');
  }
  /** Envia DPs e junta o que o robô informar por até `ms` (ou até `ate(junta)` ser verdadeiro). */
  async definir(dps, { ms = 1200, ate = null } = {}) {
    this.mandouComando = true;
    this.enviar(CMD.CONTROL, { devId: this.id, uid: this.id, t: this.agoraT(), dps });
    const junta = {}, limite = Date.now() + ms;
    while (Date.now() < limite) {
      const m = await this.proximo(limite - Date.now());
      if (!m) break;
      if (m.dados && m.dados.dps) { Object.assign(junta, m.dados.dps); if (ate && ate(junta)) break; }
    }
    return junta;
  }
  fechar() { try { this.sock.destroy(); } catch { /* já fechado */ } }
}

function abrirSocket(net, ip, porta, ms) {
  return new Promise((ok, falha) => {
    const sock = net.connect({ host: ip, port: porta });
    const t = setTimeout(() => { sock.destroy(); falha(new ErroRobo('offline', 'tempo esgotado')); }, ms);
    sock.once('connect', () => { clearTimeout(t); sock.setNoDelay(true); ok(sock); });
    sock.once('error', (e) => {
      clearTimeout(t); sock.destroy();
      falha(new ErroRobo(e.code === 'ECONNREFUSED' ? 'recusou' : e.code === 'ECONNRESET' ? 'derrubou' : 'offline', e.code || 'erro de rede'));
    });
  });
}

/** Escuta o anúncio UDP do robô por até `ms`; devolve {ip, versao} do aparelho com esse id, ou null. */
function descobrir(id, { ms = 8000, porta = 6667, dgram = require('dgram') } = {}) {
  return new Promise((ok) => {
    let feito = false;
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const fim = (r) => { if (feito) return; feito = true; clearTimeout(t); try { s.close(); } catch { /* fechado */ } ok(r); };
    const t = setTimeout(() => fim(null), ms);
    s.on('error', () => fim(null));
    s.on('message', (m, rinfo) => { const a = lerAnuncio(m); if (a && a.gwId === id) fim({ ip: a.ip || rinfo.address, versao: a.version || null }); });
    try { s.bind(porta); } catch { fim(null); }
  });
}

// ------------------------------------------------------------------ o robô (estado, ações e plano)
const PASTA_PADRAO = path.join(os.homedir(), 'ponte-work', 'robo');
/** Lê JSON tolerando BOM. Erro de leitura NUNCA repete o conteúdo (o Node 20+ põe um pedaço do texto na mensagem do JSON.parse). */
function lerJson(f) {
  let bruto;
  try { bruto = fs.readFileSync(f, 'utf8'); } catch (e) { const x = new Error(`não li ${path.basename(f)} (${e.code || 'erro'})`); x.code = e.code; throw x; }
  try { return JSON.parse(bruto.replace(/^﻿/, '').trim()); } catch { const x = new Error(`${path.basename(f)} não é um JSON válido`); x.code = 'EJSON'; throw x; }
}
function gravarJson(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  gravarAtomico(f, JSON.stringify(obj, null, 2) + '\n');
}
const simples = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function criarRobo({ pasta = PASTA_PADRAO, avisar = null, log = () => {}, tempos = {}, net = require('net'), dgram = require('dgram'), portaAnuncio = 6667 } = {}) {
  const T = { ...TEMPOS, ...tempos };
  const arquivo = path.join(pasta, 'robo.json'), arquivoMapa = path.join(pasta, 'mapa.json');
  const arquivoPlano = path.join(pasta, 'plano.json'), arquivoAgua = path.join(pasta, 'agua-comodos.json');
  const proto = { device22: false };
  let fila = Promise.resolve(), descoberta = null, plano = null, idPlano = 0, fechouEm = 0, iniciando = false;
  const ouvintes = new Set();
  const opcoes = { avisar, log };
  const registrar = (t) => { try { opcoes.log(redigir(t)); } catch { /* log com defeito */ } };

  function lerConfig() {
    let c;
    try { c = lerJson(arquivo); } catch (e) { throw new ErroRobo(e.code === 'EJSON' ? 'config-invalida' : 'sem-config', TEXTOS[e.code === 'EJSON' ? 'config-invalida' : 'sem-config']); }
    if (c && typeof c.chave === 'string' && c.chave) SEGREDOS.add(c.chave);
    if (!c || typeof c !== 'object' || !c.ip || !c.id || typeof c.chave !== 'string' || Buffer.byteLength(c.chave) !== 16) throw new ErroRobo('config-invalida', TEXTOS['config-invalida']);
    if (c.protocolo && String(c.protocolo) !== '3.3') throw new ErroRobo('erro', `O protocolo ${String(c.protocolo).slice(0, 8)} do robô ainda não é suportado aqui (só 3.3).`);
    return c;
  }
  function salvarIp(ip) {
    try {
      const c = lerJson(arquivo);
      c.ip = ip; c.ipAtualizadoEm = new Date().toISOString();
      gravarJson(arquivo, c);
    } catch (e) { registrar('! robô aspirador: não gravei o IP novo (' + (e.code || 'erro') + ')'); }
  }
  const configurado = () => { try { lerConfig(); return true; } catch { return false; } };
  /** Por que o robô não está configurado (texto seguro) ou null. */
  const problemaConfig = () => { try { lerConfig(); return null; } catch (e) { return e instanceof ErroRobo ? e.message : TEXTOS['config-invalida']; } };

  // ---------------- plano gravado em disco (sem chave) para sobreviver a um reinício da ponte
  let planoGuardado = null, paradoGuardado = null, semRetomada = false; // parado: o último plano interrompido ou cancelado, que o dono pode retomar
  try {
    const salvo = lerJson(arquivoPlano);
    if (salvo && salvo.plano && ['rodando', 'esperando-pano'].includes(salvo.plano.situacao) && Array.isArray(salvo.plano.itens)) planoGuardado = salvo.plano;
    else if (salvo && salvo.plano && Array.isArray(salvo.plano.itens)) paradoGuardado = salvo.plano;
  } catch { /* sem plano salvo */ }
  function gravarPlano(f) {
    try { gravarJson(arquivoPlano, { versao: 1, salvoEm: new Date().toISOString(), plano: f }); } catch (e) { registrar('! robô aspirador: não gravei o andamento do plano (' + (e.code || 'erro') + ')'); }
  }
  function aguaDosComodos() {
    try { const a = lerJson(arquivoAgua); return Object.fromEntries(Object.entries(a.comodos || {}).map(([k, v]) => [k, v && v.agua]).filter(([, v]) => v)); } catch { return {}; }
  }
  function anotarAgua(comodo, nivel) {
    if (!nivel) return;
    try {
      let a = {}; try { a = lerJson(arquivoAgua); } catch { /* novo */ }
      a.comodos = a.comodos || {};
      if (a.comodos[comodo] && a.comodos[comodo].agua === nivel) return;
      a.comodos[comodo] = { agua: nivel, vistoEm: new Date().toISOString() };
      gravarJson(arquivoAgua, a);
    } catch { /* só informativo */ }
  }

  function emFila(fn) { const p = fila.then(fn, fn); fila = p.catch(() => {}); return p; }
  const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

  async function abrir(cfg, ip) {
    const falta = fechouEm + T.folga - Date.now();
    if (falta > 0) await pausa(falta); // o robô demora a soltar a conexão anterior
    const sock = await abrirSocket(net, ip, Number(cfg.porta) || 6668, T.conectar);
    return new Sessao(sock, Buffer.from(cfg.chave, 'utf8'), cfg.id, T, proto);
  }
  async function acharIp(cfg) {
    if (descoberta && descoberta.id === cfg.id && Date.now() - descoberta.em < T.cacheDescoberta) return descoberta.achado;
    const achado = await descobrir(cfg.id, { ms: T.descoberta, porta: portaAnuncio, dgram });
    descoberta = { id: cfg.id, em: Date.now(), achado };
    return achado;
  }
  /** Abre uma conexão curta, roda fn(sessão) e fecha. Uma de cada vez (o robô só aceita uma). */
  function comRobo(fn) {
    if (atendente) return atendente(fn); // sessão longa aberta: o pedido (ler, parar, ajustar) é atendido nela, sem esperar o fim
    return emFila(async () => {
      const cfg = lerConfig();
      let sess = null;
      try { sess = await abrir(cfg, cfg.ip); } catch (e) {
        if (!['recusou', 'derrubou', 'offline'].includes(e.motivo)) throw e;
        if (e.motivo !== 'offline') { await pausa(T.retentar); try { sess = await abrir(cfg, cfg.ip); } catch { sess = null; } }
        if (!sess) {
          const achado = await acharIp(cfg);
          if (!achado) throw new ErroRobo('offline', TEXTOS.offline);
          if (achado.ip === cfg.ip) throw new ErroRobo('ocupado', TEXTOS.ocupado);
          salvarIp(achado.ip); registrar(`robô aspirador: IP mudou para ${achado.ip}`);
          try { sess = await abrir({ ...cfg }, achado.ip); } catch (e2) { throw new ErroRobo(e2.motivo === 'offline' ? 'offline' : 'ocupado', e2.motivo === 'offline' ? TEXTOS.offline : TEXTOS.ocupado); }
        }
      }
      try {
        try { return await fn(sess); } catch (e) {
          // conexão aceita e logo fechada antes de qualquer comando: tenta uma vez de novo (nada foi mandado ao robô)
          if (e.motivo !== 'derrubou' || sess.mandouComando) throw e;
          sess.fechar(); fechouEm = Date.now(); await pausa(T.retentar);
          sess = await abrir(cfg, lerConfig().ip).catch((e2) => { throw new ErroRobo('derrubou', e2.message); });
          return await fn(sess);
        }
      } catch (e) {
        if (e.motivo === 'derrubou' || e.motivo === 'mudo') throw new ErroRobo('ocupado', e.motivo === 'mudo' ? TEXTOS.mudo : TEXTOS.ocupado);
        throw e;
      } finally { sess.fechar(); fechouEm = Date.now(); }
    });
  }
  const ler = () => comRobo((s) => s.consultar());

  // ---------------- barreiras: uma sessão longa (até alguns minutos) que continua atendendo os outros pedidos
  let atendente = null, reservado = '';
  /** Ninguém começa limpeza ou plano enquanto as barreiras são lidas ou enviadas. */
  function reservar(texto) {
    if (rodando() || iniciando) return { recusa: 'Há uma limpeza do aspirador em andamento. Espere terminar para mexer nas barreiras.' };
    if (reservado) return { recusa: reservado };
    reservado = texto;
    return () => { reservado = ''; };
  }
  function sessaoLonga(fn) {
    return comRobo(async (s) => {
      const pedidos = [];
      let batida = Date.now();
      const s2 = {
        aoRelato: null,
        async estado() { const d = await s.consultar(); return { pronto: ENTRE_COMODOS.has(d[DP.estado]), texto: textoEstado(d).toLowerCase() }; },
        enviar: (dps) => s.definir(dps, { ms: T.folga }),
        async esperar(ms, ate) {
          const limite = Date.now() + ms;
          for (;;) {
            while (pedidos.length) { const p = pedidos.shift(); try { p.ok(await p.fn(s)); } catch (e) { p.falha(e.motivo === 'derrubou' ? new ErroRobo('ocupado', TEXTOS.ocupado) : e); } }
            s.fila.length = 0;
            if (ate && ate()) return true;
            if (s.fechado) throw new ErroRobo('derrubou', 'O robô fechou a conexão.');
            const resta = limite - Date.now();
            if (resta <= 0) return false;
            if (Date.now() - batida >= T.batida) { batida = Date.now(); s.enviar(CMD.HEART_BEAT, { gwId: s.id, devId: s.id }); }
            await pausa(Math.min(T.passoLongo, resta));
          }
        },
      };
      s.aoDps = (dps) => { if (DP.comando in dps && s2.aoRelato) s2.aoRelato(dps[DP.comando]); };
      atendente = (f) => new Promise((ok, falha) => pedidos.push({ fn: f, ok, falha }));
      try { return await fn(s2); } finally {
        atendente = null; s.aoDps = null;
        for (const p of pedidos) comRobo(p.fn).then(p.ok, p.falha); // sobrou pedido: vai na próxima conexão
      }
    });
  }
  let barreirasDoRobo = null;
  function barreiras() {
    const arquivoBarreiras = path.join(pasta, 'barreiras.json');
    if (!barreirasDoRobo) barreirasDoRobo = require('./robo-barreiras').criarBarreiras({
      conexao: { reservar, usar: sessaoLonga }, log: registrar, tempos: T.barreiras,
      guardado: { ler: () => lerJson(arquivoBarreiras), gravar: (o) => gravarJson(arquivoBarreiras, o) },
      lerMapa() {
        let m; try { m = lerJson(arquivoMapa); } catch { return null; }
        let id = null; try { id = lerConfig().id; } catch { /* sem robô configurado: a ação avisa */ }
        return { ...m, outroRobo: !!(m.dispositivo && id && m.dispositivo !== id) };
      },
    });
    return barreirasDoRobo;
  }

  async function esperarEstado(s, esperados, ms) {
    const limite = Date.now() + ms;
    let ultimo = null;
    while (Date.now() < limite) {
      await pausa(Math.min(T.intervalo, Math.max(0, limite - Date.now())));
      try { ultimo = await s.consultar(); } catch (e) { if (e.motivo === 'chave') throw e; continue; }
      if (esperados.has(ultimo[DP.estado]) || ultimo[DP.estado] === 'fault') return ultimo;
    }
    return ultimo;
  }

  // ---------------- estado e ações avulsas
  async function estado() {
    try {
      const d = await ler();
      return { ok: true, ...resumirEstado(d), ip: lerConfig().ip, lidoEm: new Date().toISOString() };
    } catch (e) { return falhou(e); }
  }
  function falhou(e) {
    if (e instanceof ErroRobo) return { ok: false, motivo: e.motivo, texto: redigir(e.message) };
    registrar('! robô aspirador: ' + (e && e.message));
    return { ok: false, motivo: 'erro', texto: 'Não consegui falar com o robô aspirador agora.' };
  }
  const textoEstado = (d) => { const r = resumirEstado(d); return `${r.estadoTexto}${r.bateria != null ? ` · bateria ${r.bateria}%` : ''}`; };

  async function iniciarGeral() {
    await limparFalha(); // o dono mandou limpar: apaga o aviso de uma falha já resolvida
    return comRobo(async (s) => {
        const antes = await s.consultar();
        const st = antes[DP.estado];
        if (st === 'fault') return { ok: false, texto: `O robô informou uma falha${textoFalha(antes[DP.falha]) ? ': ' + textoFalha(antes[DP.falha]) : ''}. Resolva antes de limpar.` };
        if (!PODE_INICIAR.has(st)) return { ok: false, texto: `O robô não está pronto para começar (${textoEstado(antes)}).` };
        await s.definir({ [DP.modo]: 'smart' });
        let d = await esperarEstado(s, LIMPANDO, T.inicioGeral) || antes;
        if (!LIMPANDO.has(d[DP.estado]) && typeof antes[DP.ativo] === 'boolean' && PODE_INICIAR.has(d[DP.estado])) {
          await s.definir({ [DP.ativo]: true });
          d = await esperarEstado(s, LIMPANDO, T.inicioGeral) || d;
        }
        return LIMPANDO.has(d[DP.estado]) ? { ok: true, texto: '🧹 Limpeza geral iniciada (a casa toda).', estado: resumirEstado(d) }
          : { ok: false, texto: `Mandei começar, mas o robô ainda não confirmou (${textoEstado(d)}).`, estado: resumirEstado(d) };
      });
  }
  const ACOES = {
    async iniciar() {
      if (rodando() || iniciando) return { ok: false, motivo: 'plano', texto: 'Há um plano do aspirador em andamento. Diga *aspirador parar* antes.' };
      iniciando = true;
      try { const r = await iniciarGeral(); if (r.ok) semRetomada = true; return r; } finally { iniciando = false; } // limpou outra coisa: o plano velho não volta
    },
    async pausar() {
      return comRobo(async (s) => {
        const antes = await s.consultar();
        const st = antes[DP.estado];
        if (!LIMPANDO.has(st) && !BORDAS.has(st) && !VOLTANDO.has(st)) return { ok: false, texto: `Nada para pausar: o robô está ${textoEstado(antes).toLowerCase()}.` };
        await s.definir({ [DP.pausa]: true });
        const esperado = VOLTANDO.has(st) ? new Set(['pause', 'paused', 'standby']) : PAUSADO;
        const d = await esperarEstado(s, esperado, T.confirmaAcao) || antes;
        return esperado.has(d[DP.estado]) ? { ok: true, texto: VOLTANDO.has(st) ? '⏸️ Volta à base interrompida.' : '⏸️ Robô pausado.', estado: resumirEstado(d) }
          : { ok: false, texto: `Pedi a pausa, mas o robô ainda não confirmou (${textoEstado(d)}).`, estado: resumirEstado(d) };
      });
    },
    async retomar() {
      return comRobo(async (s) => {
        const antes = await s.consultar();
        if (!PAUSADO.has(antes[DP.estado])) return { ok: false, texto: `O robô não está pausado (${textoEstado(antes).toLowerCase()}).` };
        const volta = new Set([...LIMPANDO, ...BORDAS]);
        await s.definir({ [DP.pausa]: false });
        let d = await esperarEstado(s, volta, T.confirmaAcao) || antes;
        if (!volta.has(d[DP.estado]) && typeof antes[DP.ativo] === 'boolean') { await s.definir({ [DP.ativo]: true }); d = await esperarEstado(s, volta, T.confirmaAcao) || d; }
        return volta.has(d[DP.estado]) ? { ok: true, texto: '▶️ Limpeza retomada.', estado: resumirEstado(d) }
          : { ok: false, texto: `Pedi para retomar, mas o robô ainda não confirmou (${textoEstado(d)}).`, estado: resumirEstado(d) };
      });
    },
    async parar() {
      const tinhaPlano = rodando();
      if (tinhaPlano) return cancelar();
      return comRobo(async (s) => {
        const antes = await s.consultar();
        if (!LIMPANDO.has(antes[DP.estado]) && !BORDAS.has(antes[DP.estado]) && !PAUSADO.has(antes[DP.estado])) return { ok: true, texto: `Nenhuma limpeza em andamento (${textoEstado(antes).toLowerCase()}).`, estado: resumirEstado(antes) };
        await s.definir({ [DP.ativo]: false });
        const fim = new Set([...ENTRE_COMODOS, ...VOLTANDO]);
        const d = await esperarEstado(s, fim, T.confirmaAcao) || antes;
        return fim.has(d[DP.estado]) ? { ok: true, texto: '⏹️ Limpeza encerrada. Para mandar à base: *aspirador base*.', estado: resumirEstado(d) }
          : { ok: false, texto: `Pedi para parar, mas o robô ainda não confirmou (${textoEstado(d)}).`, estado: resumirEstado(d) };
      });
    },
    async base() {
      let nota = '';
      if (rodando()) { await cancelar({ parar: false, motivo: 'Plano cancelado: o robô foi mandado à base.' }); nota = ' (o plano em andamento foi cancelado)'; }
      return comRobo(async (s) => {
        const antes = await s.consultar();
        if (NA_BASE.has(antes[DP.estado])) return { ok: true, texto: `🏠 O robô já está na base (${textoEstado(antes).toLowerCase()})${nota}.`, estado: resumirEstado(antes) };
        await s.definir({ [DP.modo]: 'chargego' });
        const ok = new Set([...NA_BASE, ...VOLTANDO]);
        const d = await esperarEstado(s, ok, T.confirmaAcao * 3) || antes;
        return ok.has(d[DP.estado]) ? { ok: true, texto: `🏠 Robô voltando à base${nota}.`, estado: resumirEstado(d) }
          : { ok: false, texto: `Mandei voltar à base, mas o robô ainda não confirmou (${textoEstado(d)})${nota}.`, estado: resumirEstado(d) };
      });
    },
    async limparFalha() {
      const d = await limparFalha();
      return d[DP.estado] === 'fault' ? { ok: false, motivo: 'falha', texto: `O aviso voltou: ${textoFalha(d[DP.falha]) || 'falha no robô'}. Confira o robô e tente de novo.`, estado: resumirEstado(d) }
        : { ok: true, texto: `✅ Robô sem falha (${textoEstado(d).toLowerCase()}).`, estado: resumirEstado(d) };
    },
    async localizar() {
      return comRobo(async (s) => {
        await s.definir({ [DP.localizar]: true }, { ms: 600 });
        return { ok: true, texto: '🔊 Pedi para o robô avisar onde está (ele fala/apita).' };
      });
    },
    async ajustar(args = {}) {
      const quer = {};
      if (args.succao != null) { const v = SUCCAO[simples(args.succao)]; if (!v) return { ok: false, texto: 'Sucção: baixa, normal ou alta.' }; quer[DP.succao] = v; }
      if (args.agua != null) { const v = AGUA[simples(args.agua)]; if (!v) return { ok: false, texto: 'Água: desligada, baixa, média ou alta.' }; quer[DP.agua] = v; }
      if (args.volume != null) { const v = Number(args.volume); if (!Number.isInteger(v) || v < 0 || v > 100) return { ok: false, texto: 'Volume: de 0 a 100.' }; quer[DP.volume] = v; }
      for (const [k, dp] of [['naoPerturbe', DP.naoPerturbe], ['retomar', DP.retomar], ['panoY', DP.panoY]]) if (typeof args[k] === 'boolean') quer[dp] = args[k];
      if (!Object.keys(quer).length) return { ok: false, texto: 'Nenhum ajuste pedido.' };
      return comRobo(async (s) => {
        await s.definir(quer, { ms: 800 });
        await pausa(T.intervalo);
        const d = await s.consultar();
        const faltou = Object.entries(quer).filter(([dp, v]) => String(d[dp]) !== String(v)).map(([dp]) => ({ [DP.succao]: 'sucção', [DP.agua]: 'água', [DP.volume]: 'volume', [DP.naoPerturbe]: 'não perturbe', [DP.retomar]: 'retomar após recarga', [DP.panoY]: 'pano em Y' })[dp]);
        const r = resumirEstado(d);
        return faltou.length ? { ok: false, texto: `O robô não confirmou: ${faltou.join(', ')}.`, estado: r }
          : { ok: true, texto: `⚙️ Ajuste confirmado pelo robô. ${textoAjustes(r.ajustes)}`, estado: r };
      });
    },
  };
  async function acao(nome, args) {
    const f = ACOES[nome];
    if (!f) return { ok: false, texto: 'Ação desconhecida do aspirador.' };
    if (reservado && ['iniciar', 'retomar', 'base'].includes(nome)) return { ok: false, motivo: 'barreiras', texto: reservado };
    if (nome === 'parar') pararAcompanhamento();
    if (nome === 'pausar' && acompanhamento) acompanhamento.pausaPedida = true;
    let r;
    try { r = await f(args); } catch (e) { return falhou(e); }
    // acompanha o que ficou andando fora de um plano: avisa o fim, falha, bateria baixa e pausa
    if (r && r.ok && !rodando()) {
      if (nome === 'iniciar') acompanhar('A limpeza geral');
      else if (nome === 'retomar') acompanhar('A limpeza');
      else if (nome === 'base' && !/já está na base/.test(r.texto)) acompanhar('base');
    }
    return r;
  }

  // ---------------- cômodos e mapa
  function mapa() {
    try { const m = lerJson(arquivoMapa); return { imagemPng: m.imagemPng || null, geometria: m.geometria || null, padroes: { panoACada: Number.isInteger(m.trocaPanoACada) ? m.trocaPanoACada : 0, terminarNaBase: m.terminarNaBase !== false }, comodos: (m.comodos || []).map((c) => ({ nome: c.nome, id: c.id, limites: c.limites || null })) }; } catch { return null; }
  }
  function comodos() {
    let m; try { m = lerJson(arquivoMapa); } catch { return []; }
    return (m.comodos || []).filter((c) => c && c.nome && Number.isInteger(c.id) && c.id >= 0 && c.id < 32)
      .map((c) => ({ nome: String(c.nome), id: c.id, passadas: Number.isInteger(c.passadas) ? c.passadas : 1, incluido: c.incluido !== false }));
  }
  function acharComodo(nome) {
    const lista = comodos(), alvo = simples(nome);
    return lista.find((c) => simples(c.nome) === alvo) || lista.find((c) => simples(c.nome).startsWith(alvo) && alvo.length >= 3) || null;
  }

  // ---------------- plano em sequência
  const rodando = () => !!(plano && (plano.situacao === 'rodando' || plano.situacao === 'esperando-pano'));
  const fotografia = (j) => j && {
    id: j.id, situacao: j.situacao, atual: j.atual, inicio: j.inicio, fim: j.fim || null, opcoes: { ...j.opcoes },
    itens: j.itens.map((i) => ({ comodo: i.comodo, id: i.id, passadas: i.passadas, feitas: i.feitas, situacao: i.situacao, minutos: i.minutos ?? null })),
    mensagens: j.mensagens.slice(-30),
    diagnostico: (j.diagnostico || []).slice(-40), // DPs lidos/devolvidos nas pausas da volta: só registro interno, nunca vai ao WhatsApp
  };
  const planoAtual = () => fotografia(plano);
  function mudou() {
    const f = planoAtual();
    if (f) gravarPlano(f);
    for (const fn of ouvintes) { try { fn(f); } catch { /* ouvinte com defeito */ } }
  }
  function aoMudar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }
  // Avisos ao dono: sem repetir o mesmo texto em T.avisoRepetido e no máximo T.avisosPorHora por hora (o resto fica no log e no painel).
  const enviados = new Map();
  let janelaHora = { desde: 0, n: 0, calou: false };
  async function enviarAviso(texto, { forcar = false } = {}) {
    if (typeof opcoes.avisar !== 'function') return false;
    const t = redigir(texto), agora = Date.now();
    for (const [k, em] of enviados) if (agora - em > T.avisoRepetido) enviados.delete(k);
    if (!forcar && enviados.has(t)) return false;
    if (agora - janelaHora.desde > 3600000) janelaHora = { desde: agora, n: 0, calou: false };
    if (!forcar && janelaHora.n >= T.avisosPorHora) {
      if (!janelaHora.calou) { janelaHora.calou = true; try { await opcoes.avisar('🤖 Muitos avisos do aspirador nesta hora: sigo só com o fim, erros e trocas de pano. O andamento completo fica em *aspirador*.'); } catch { /* segue */ } }
      return false;
    }
    enviados.set(t, agora); janelaHora.n++;
    try { await opcoes.avisar(t); return true; } catch { registrar('! robô aspirador: aviso não saiu'); return false; }
  }
  /** avisar: false | true (aviso comum) | 'importante' (fim, erro, troca de pano: passa do limite por hora). */
  /** Botões no WhatsApp (robo-comandos liga): 'plano' = parar/deixar rodando; 'pano' = já troquei/parar. Nunca derruba o plano. */
  function oferecerBotoes(tipo, idPlano) { try { if (typeof opcoes.botoes === 'function') opcoes.botoes(tipo, idPlano); } catch { /* sem botões: o texto ainda explica */ } }
  function informar(job, texto, avisar = false) {
    job.mensagens.push({ em: new Date().toISOString(), texto: redigir(texto) });
    if (job.mensagens.length > 80) job.mensagens.splice(0, job.mensagens.length - 80);
    registrar('robô aspirador: ' + texto);
    mudou();
    if (avisar) return enviarAviso('🤖 ' + texto, { forcar: avisar === 'importante' });
    return null;
  }
  function esperar(job, ms) {
    if (job.cancelado) return Promise.reject(new Interrompido(job.motivoCancelar));
    if (job.pular) return Promise.reject(new Pulado());
    return new Promise((ok, falha) => {
      const fim = () => { clearTimeout(t); job.despertar.delete(fim); if (job.cancelado) falha(new Interrompido(job.motivoCancelar)); else if (job.pular) falha(new Pulado()); else ok(); };
      const t = setTimeout(fim, Math.max(0, ms));
      job.despertar.add(fim);
    });
  }
  const checar = (job) => { if (job.cancelado) throw new Interrompido(job.motivoCancelar); if (job.pular) throw new Pulado(); };
  const bateria = (d) => inteiro(d && d[DP.bateria]) ?? 0;
  const retomaSozinho = (d) => d[DP.retomar] !== false && d[DP.naoPerturbe] !== true;
  const minimoPassada = (d) => (retomaSozinho(d) ? BATERIA_PASSADA : BATERIA_SEM_RETOMADA);

  /** Leitura no plano: aguenta falhas passageiras por até T.leitura. */
  async function lerPlano(job) {
    const limite = Date.now() + T.leitura;
    for (;;) {
      checar(job);
      try { return await ler(); } catch (e) {
        if (['chave', 'sem-config', 'config-invalida'].includes(e.motivo) || Date.now() >= limite) throw new Interrompido(e.motivo === 'ocupado' ? `O robô ficou ocupado (${MOTIVOS.ocupado}).` : e.message);
        await esperar(job, Math.min(1000, T.enquete));
      }
    }
  }
  /** O robô guarda a falha até receber um comando, mesmo já resolvida (visto no Smart 700 em 22/12). Encerrar a tarefa (2:false) apaga o aviso
   *  sem mover o robô; se o problema continua, a falha volta. Só a pedido do dono. Devolve a última leitura. */
  function limparFalha() {
    return comRobo(async (s) => {
      let d = await s.consultar();
      if (d[DP.estado] !== 'fault') return d;
      await s.definir({ [DP.ativo]: false }, { ms: 500 });
      const limite = Date.now() + T.confirmaAcao;
      do { await pausa(T.intervalo); try { d = await s.consultar(); } catch (e) { if (e.motivo === 'chave') throw e; } } while (d[DP.estado] === 'fault' && Date.now() < limite);
      if (d[DP.estado] !== 'fault') { await pausa(T.assentar); d = await s.consultar(); } // confere que não voltou
      return d;
    });
  }
  async function falhaConfirmada(job, d, onde) {
    await esperar(job, T.falhaConfirma);
    const de_novo = await lerPlano(job);
    if (de_novo[DP.estado] === 'fault') { const f = textoFalha(de_novo[DP.falha] ?? d[DP.falha]); throw new Interrompido(`O robô informou uma falha ${onde}${f ? ': ' + f : ''}. Confira o robô.`); }
    return de_novo;
  }

  async function esperarFimDoComodo(job, it, { cedo = false, saida = null } = {}) {
    let prazo = Date.now() + T.limiteComodo, confirma = 0, pronto = 0, offlineDesde = null, ultimaBat = null, recarga = null, avisouSemResposta = false;
    while (Date.now() < prazo) {
      await esperar(job, T.enquete);
      let d;
      try { d = await ler(); } catch (e) {
        if (e.motivo === 'chave' || e.motivo === 'sem-config' || e.motivo === 'config-invalida') throw new Interrompido(e.message);
        pronto = 0; offlineDesde = offlineDesde || Date.now();
        if (!avisouSemResposta && Date.now() - offlineDesde >= T.semResposta) {
          avisouSemResposta = true;
          informar(job, `⚠️ ${it.comodo}: sem resposta do robô (${MOTIVOS[e.motivo] || 'erro de conexão'}). Sigo tentando por até ${Math.round(T.offline / 60000) || 1} min; se o programa do notebook estiver aberto, feche-o.`, true);
        }
        if (Date.now() - offlineDesde >= T.offline) throw new Interrompido(`Perdi a conexão com o robô durante ${it.comodo} (${MOTIVOS[e.motivo] || e.message}).`);
        continue;
      }
      if (avisouSemResposta) { avisouSemResposta = false; informar(job, `${it.comodo}: o robô voltou a responder.`, true); }
      offlineDesde = null; job.ultimo = d;
      const st = d[DP.estado], bat = inteiro(d[DP.bateria]), agora = Date.now();
      if (st === 'fault') { pronto = 0; if (++confirma >= 2) { const f = textoFalha(d[DP.falha]); throw new Interrompido(`O robô informou uma falha em ${it.comodo}${f ? ': ' + f : ''}.`); } continue; }
      if (COMODO.has(st) || BORDAS.has(st)) {
        if (bat != null) ultimaBat = bat;
        pronto = confirma = 0;
        if (recarga) { recarga = null; prazo = agora + T.limiteComodo; informar(job, `🔋 ${it.comodo}: o robô recarregou (bateria ${bat ?? '?'}%) e voltou a limpar.`, true); }
        continue;
      }
      if (!ENTRE_COMODOS.has(st) && !VOLTANDO.has(st)) {
        if (++confirma >= 2) throw new Interrompido(PAUSADO.has(st) ? `A limpeza de ${it.comodo} foi pausada por fora; o plano parou.` : `O estado do robô mudou durante ${it.comodo} (${ESTADOS[st] || st}); o plano parou.`);
        continue;
      }
      confirma = 0;
      const vistas = [bat, ultimaBat].filter((n) => n != null);
      const baixa = vistas.length > 0 && Math.min(...vistas) <= VOLTA_SOZINHO;
      if (!recarga && baixa && retomaSozinho(d)) {
        recarga = { desde: agora, cheioDesde: null, avisado: agora };
        prazo = Math.max(prazo, agora + T.recarga);
        informar(job, `🔋 ${it.comodo}: bateria baixa (${Math.min(...vistas)}%); o robô voltou para carregar. Com ${BATERIA_RETOMA}% ele volta a limpar.`, true);
      }
      if (recarga) {
        pronto = 0;
        if (agora - recarga.avisado >= T.avisoRecarga) { recarga.avisado = agora; informar(job, `${it.comodo}: aguardando a recarga (bateria ${bat ?? '?'}%).`); }
        // Decisão-do-dono (22/12/2026): com 60% ele volta a limpar. O robô diz que retoma sozinho, mas nunca retomou: quem manda é a Ponte
        const daParaVoltar = NA_BASE.has(st) && bat != null && bat >= BATERIA_RETOMA && bat < CHEIA;
        recarga.prontoDesde = daParaVoltar ? recarga.prontoDesde || agora : null;
        if (saida && daParaVoltar && agora - recarga.prontoDesde >= T.cheioGraca) { saida.bateriaBaixa = Math.min(ultimaBat ?? VOLTA_SOZINHO, VOLTA_SOZINHO); return d; }
        if (NA_BASE.has(st) && (st === 'charge_done' || (bat != null && bat >= CHEIA))) {
          recarga.cheioDesde = recarga.cheioDesde || agora;
          if (agora - recarga.cheioDesde >= T.cheioGraca) { informar(job, `🔋 ${it.comodo}: carregado e o robô não retomou sozinho; considero a passada concluída.`, true); return d; }
        } else recarga.cheioDesde = null;
        if (agora - recarga.desde > T.recarga) throw new Interrompido(`A recarga durante ${it.comodo} demorou demais.`);
        continue;
      }
      if (saida && baixa) saida.bateriaBaixa = Math.min(...vistas);
      if (cedo) return d;
      if (VOLTANDO.has(st)) { pronto = 0; continue; }
      if (++pronto >= 2) return d;
    }
    throw new Interrompido(`${it.comodo} não terminou em uma hora; o plano parou.`);
  }

  async function esperarCarga(job, it) {
    const limite = Date.now() + T.recarga;
    let mandou = false, avisou = false;
    while (Date.now() < limite) {
      await esperar(job, Math.max(T.enquete, 1));
      let d; try { d = await ler(); } catch { continue; }
      const st = d[DP.estado], b = bateria(d);
      if (!avisou && b < BATERIA_RETOMA) { avisou = true; informar(job, `🔋 ${it.comodo}: bateria em ${b}%; espero carregar até ${BATERIA_RETOMA}% antes de seguir.`, true); }
      if (st === 'fault') { await falhaConfirmada(job, d, `carregando antes de ${it.comodo}`); continue; }
      if (NA_BASE.has(st) && b >= BATERIA_RETOMA) { informar(job, `🔋 Bateria em ${b}%: sigo para ${it.comodo}.`, true); return d; }
      if (!mandou && ['standby', 'sleep', 'pause', 'paused'].includes(st)) { mandou = true; await garantirBase(job); }
    }
    throw new Interrompido(`A recarga antes de ${it.comodo} demorou demais.`);
  }
  async function garantirBase(job) {
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      checar(job);
      try { await comRobo(async (s) => { const d = await s.consultar(); if (typeof d[DP.ativo] === 'boolean' && d[DP.ativo]) await s.definir({ [DP.ativo]: false }, { ms: 500 }); await s.definir({ [DP.modo]: 'chargego' }, { ms: 500 }); }); } catch { /* tenta de novo */ }
      const limite = Date.now() + T.retornoBase;
      while (Date.now() < limite) {
        await esperar(job, T.enquete);
        let d; try { d = await ler(); } catch { continue; }
        if (NA_BASE.has(d[DP.estado])) return d;
        if (d[DP.estado] === 'fault') await falhaConfirmada(job, d, 'voltando à base');
      }
      informar(job, `O robô ainda não voltou à base (tentativa ${tentativa}/3); repito o comando.`);
    }
    throw new Interrompido('O robô não respondeu ao comando de voltar à base. Verifique-o.');
  }
  async function acordar(job) {
    try { await comRobo((s) => s.definir({ [DP.modo]: 'chargego' }, { ms: 500 })); } catch { /* segue olhando */ }
    const limite = Date.now() + T.acordar;
    while (Date.now() < limite) {
      await esperar(job, Math.min(1000, T.enquete));
      let d; try { d = await ler(); } catch { continue; }
      if (VOLTANDO.has(d[DP.estado]) || NA_BASE.has(d[DP.estado]) || d[DP.estado] === 'fault') return d;
    }
    return null;
  }
  /** Registro interno (arquivo do plano) dos DPs 2, 3, 5 e 101: o que o robô mostrava e o que devolveu ao comando. */
  const DPS_DIAGNOSTICO = ['2', '3', '5', '101'];
  function diagnosticar(job, quando, dps) {
    const o = {}; for (const k of DPS_DIAGNOSTICO) if (dps && k in dps) o[k] = dps[k];
    (job.diagnostico || (job.diagnostico = [])).push({ em: new Date().toISOString(), quando, dps: o });
    if (job.diagnostico.length > 80) job.diagnostico.splice(0, job.diagnostico.length - 80);
    mudou();
  }
  /** Interrompe a volta à base para começar a próxima passada. O DP 101 alterna o andamento da tarefa: durante a volta ele vem true
   *  e escrever o valor OPOSTO (false) pausa; escrever true de novo retoma (a volta). Por isso UMA escrita por tentativa, nunca o valor de volta,
   *  e nada é reenviado enquanto o robô já está pausado. Janela de T.pausaVolta por tentativa. */
  async function pausarVolta(job) {
    let st = (await lerPlano(job))[DP.estado];
    if (PODE_INICIAR.has(st)) return true;
    if (!VOLTANDO.has(st)) return false;
    for (let tentativa = 1; tentativa <= T.tentativasPausa; tentativa++) {
      checar(job);
      let antes = null; try { antes = await ler(); diagnosticar(job, `antes da tentativa ${tentativa}`, antes); } catch { /* segue sem leitura */ }
      if (!(antes && PODE_INICIAR.has(antes[DP.estado]))) {
        try {
          const valor = antes && typeof antes[DP.pausa] === 'boolean' ? !antes[DP.pausa] : true;
          const devolvido = await comRobo((s) => s.definir({ [DP.pausa]: valor }, { ms: 300 }));
          diagnosticar(job, `101:${valor} da tentativa ${tentativa} devolveu`, devolvido);
        } catch { /* confere pelo estado */ }
      }
      const limite = Date.now() + T.pausaVolta;
      while (Date.now() < limite) {
        await esperar(job, T.intervalo);
        let d; try { d = await ler(); } catch { continue; }
        st = d[DP.estado];
        if (st === 'fault') return false;
        if (PODE_INICIAR.has(st)) {
          await esperar(job, T.assentar);
          let de_novo = st; try { de_novo = (await ler())[DP.estado]; } catch { /* usa a anterior */ }
          if (PODE_INICIAR.has(de_novo)) return true;
        }
      }
      try { diagnosticar(job, `fim da janela da tentativa ${tentativa}`, await ler()); } catch { /* segue */ }
      if (!VOLTANDO.has(st) && !COMODO.has(st)) return false;
    }
    return false;
  }
  async function esperarNaBase(job, it) {
    const limite = Date.now() + T.esperaBase;
    while (Date.now() < limite) {
      await esperar(job, Math.max(T.enquete, 1));
      let d; try { d = await ler(); } catch { continue; }
      if (d[DP.estado] === 'fault') d = await falhaConfirmada(job, d, `antes de ${it.comodo}`);
      if (!VOLTANDO.has(d[DP.estado])) return d;
    }
    return null;
  }
  /** Manda o cômodo (DP 105) e confirma pelo DP 109 / estado; se o robô só aceitar a seleção, dá a partida. */
  function enviarComodo(id) {
    return comRobo(async (s) => {
      const atual = await s.consultar();
      if (!PODE_INICIAR.has(atual[DP.estado]) && !VOLTANDO.has(atual[DP.estado])) return atual;
      const quadro = quadroComodos([id], 1);
      let veredito = null;
      const junta = await s.definir({ [DP.comando]: quadro }, {
        ms: T.respostaComodo,
        ate: (j) => {
          const msg = inteiro(j[DP.msgComodos]) || 0, rel = lerQuadroComodos(j[DP.comando]);
          if (COMODO.has(j[DP.estado])) veredito = 'iniciou';
          else if (msg & 512) veredito = 'nao-encontrado';
          else if (msg & 1024) veredito = 'quantidade';
          else if (msg & 2048 || (rel && rel.cmd === 0x15 && rel.ids.length === 1 && rel.ids[0] === id)) veredito = 'aceito';
          else if (msg & 8) veredito = 'voltando';
          return !!veredito;
        },
      });
      if (veredito === 'nao-encontrado') throw new Interrompido('O robô não encontrou esse cômodo no mapa dele (o mapa mudou?). Confira no app KaBuM! Smart.');
      if (veredito === 'quantidade') throw new Interrompido('O robô recusou a seleção de cômodos.');
      if (veredito === 'iniciou') return { ...atual, ...junta };
      if (veredito !== 'aceito') return await s.consultar();
      let d = await esperarEstado(s, COMODO, T.autoInicio) || atual;
      if (!COMODO.has(d[DP.estado])) { await s.definir({ [DP.modo]: 'selectroom' }, { ms: 300 }); d = await esperarEstado(s, COMODO, T.inicioPoll) || d; }
      if (!COMODO.has(d[DP.estado]) && d[DP.modo] === 'selectroom' && PODE_INICIAR.has(d[DP.estado]) && typeof atual[DP.ativo] === 'boolean') {
        await s.definir({ [DP.ativo]: true }, { ms: 300 }); d = await esperarEstado(s, COMODO, T.inicioPoll) || d;
      }
      return d;
    });
  }
  async function tentarIniciar(job, it) {
    let d = null;
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      checar(job);
      if (tentativa > 1) {
        try { const agora = await ler(); if (COMODO.has(agora[DP.estado])) return agora; if (agora[DP.estado] === 'fault') await falhaConfirmada(job, agora, `ao iniciar ${it.comodo}`); } catch { /* tenta enviar */ }
      }
      try {
        const pre = await ler(); diagnosticar(job, `${it.comodo}: antes do início, tentativa ${tentativa}`, pre);
        if (PAUSADO.has(pre[DP.estado]) && pre[DP.ativo] === true) { // tarefa pausada ainda aberta: o robô ignora o cômodo; encerra como parar/garantirBase
          const fim = await comRobo((s) => s.definir({ [DP.ativo]: false }, { ms: 500 }));
          diagnosticar(job, `${it.comodo}: 2:false (encerrar a pausada) devolveu`, fim);
          await esperar(job, T.assentar);
        }
      } catch { /* envia mesmo assim */ }
      try { d = await enviarComodo(it.id); diagnosticar(job, `${it.comodo}: depois do início, tentativa ${tentativa}`, d); } catch (e) {
        if (e instanceof Interrompido || e instanceof Pulado) throw e;
        job.ultimoErro = e.message;
        informar(job, `${it.comodo}: falha ao mandar o cômodo (${e.message}) · tentativa ${tentativa}/3.`);
        await esperar(job, T.aposErroEnvio); continue;
      }
      if (d && d[DP.estado] === 'fault') d = await falhaConfirmada(job, d, `ao iniciar ${it.comodo}`);
      if (d && COMODO.has(d[DP.estado])) {
        await esperar(job, T.confirmarInicio);
        let c = d; try { c = await ler(); } catch { /* usa a anterior */ }
        if (COMODO.has(c[DP.estado])) return c;
        d = c;
      }
      informar(job, `${it.comodo}: o robô não confirmou o início (tentativa ${tentativa}/3).`);
      await esperar(job, T.entreTentativas);
    }
    return d;
  }
  async function iniciarPassada(job, it, volta) {
    let d, st;
    for (let k = 0; k < 4; k++) {
      d = await lerPlano(job); st = d[DP.estado];
      if (st === 'fault') { await falhaConfirmada(job, d, `antes de ${it.comodo}`); continue; }
      if (COMODO.has(st) || BORDAS.has(st)) { informar(job, `${it.comodo}: o robô ainda está limpando; espero terminar antes da passada ${volta}.`); await esperarFimDoComodo(job, it, { cedo: true }); continue; }
      if (st === 'sleep') { informar(job, `${it.comodo}: o robô está em repouso; acordando.`); await acordar(job); continue; }
      if (bateria(d) < minimoPassada(d)) { await esperarCarga(job, it); continue; }
      break;
    }
    if (VOLTANDO.has(st)) {
      informar(job, `${it.comodo}: pausando a volta à base para a passada ${volta}.`);
      if (!(await pausarVolta(job))) {
        const agora = await lerPlano(job);
        if (VOLTANDO.has(agora[DP.estado])) { informar(job, `${it.comodo}: o robô não atendeu a pausa; espero chegar à base.`); await esperarNaBase(job, it); }
      }
    }
    d = await tentarIniciar(job, it);
    if (d && COMODO.has(d[DP.estado])) return d;
    informar(job, `${it.comodo}: não iniciou; mando o robô à base e tento de novo.`, true);
    await garantirBase(job);
    d = await tentarIniciar(job, it);
    if (d && COMODO.has(d[DP.estado])) return d;
    throw new Interrompido(`O robô não iniciou ${it.comodo} nem depois de voltar à base.` + (job.ultimoErro ? ` Último erro: ${job.ultimoErro}` : ''));
  }
  /** Sucção do plano: escrita com o robô já limpando (uma vez; se ele não mantiver, desiste). Água: o robô usa a do cômodo; só confere. */
  async function ajustesDoComodo(job, it) {
    const { succao, agua } = job.opcoes;
    const primeira = !job.aguaVista.has(it.comodo); // lê uma vez por cômodo a água que o robô usa (fica gravada para o próximo resumo)
    if (!succao && !agua && !primeira) return;
    try {
      const d = await comRobo(async (s) => {
        if (succao && !job.succaoTravada) await s.definir({ [DP.succao]: SUCCAO[succao] }, { ms: 300 });
        await pausa(T.assentar);
        return s.consultar();
      });
      if (COMODO.has(d[DP.estado])) { const nivel = nomeDe(AGUA, d[DP.agua]); if (nivel) { job.aguaVista.add(it.comodo); it.agua = nivel; anotarAgua(it.comodo, nivel); } }
      if (succao && !job.succaoTravada && d[DP.succao] !== SUCCAO[succao]) { job.succaoTravada = true; informar(job, `${it.comodo}: o robô não aceitou sucção ${succao} na limpeza por cômodo; segue com ${nomeDe(SUCCAO, d[DP.succao]) || d[DP.succao]}.`); }
      if (agua && d[DP.agua] != null && String(d[DP.agua]) !== AGUA[agua]) {
        if (AGUA[agua] === '0') {
          try { await comRobo((s) => s.definir({ [DP.ativo]: false }, { ms: 300 })); } catch { /* o plano para de qualquer jeito */ }
          throw new Interrompido(`${it.comodo} pede água desligada, mas o robô está molhando (água ${nomeDe(AGUA, d[DP.agua])} gravada no cômodo). Parei para não molhar o piso; desligue a água desse cômodo no app KaBuM! Smart.`);
        }
        if (!job.aguaAvisada.has(it.comodo)) { job.aguaAvisada.add(it.comodo); informar(job, `${it.comodo}: o robô usa a água gravada no cômodo (${nomeDe(AGUA, d[DP.agua])}), não a do plano (${agua}).`); }
      }
    } catch (e) { if (e instanceof Interrompido) throw e; }
  }
  async function esperarTrocaPano(job, feitos, total) {
    job.situacao = 'esperando-pano'; job.continuado = false;
    const texto = `🧽 ${feitos} de ${total} cômodos prontos e o robô está indo para a base. Estou esperando você: troque o pano e toque *Já troquei o pano*. Para encerrar, toque *Parar o plano*.`;
    informar(job, texto, 'importante');
    oferecerBotoes('pano', job.id);
    const desde = Date.now();
    let lembrou = desde;
    while (!job.continuado) {
      await esperar(job, Math.max(T.enquete, 1));
      if (job.continuado) break;
      if (Date.now() - desde >= T.limitePano) throw new Interrompido('Ninguém confirmou a troca do pano em 6 horas; encerrei o plano.');
      if (Date.now() - lembrou >= T.lembretePano) { lembrou = Date.now(); informar(job, `Lembrete: o aspirador espera a troca do pano (${feitos} de ${total} cômodos prontos). Toque *Já troquei o pano* na enquete.`, 'importante'); }
    }
    job.situacao = 'rodando'; mudou();
    informar(job, 'Pano trocado: seguindo para o próximo cômodo.');
  }
  /** Cancelamento pedido pelo dono: se parar a limpeza fez o robô voltar à base, pausa a volta para ele ficar onde está
   *  (o plano novo começa dali). Devolve 'parado' (pausa confirmada), 'voltando' (não confirmou) ou null (não estava voltando).
   *  Reusa pausarVolta; ela e as esperas dela recusam um plano cancelado, por isso roda numa visão do plano sem o cancelamento. */
  async function segurarNoLugar(job) {
    let d; try { d = await ler(); } catch { return null; }
    if (!VOLTANDO.has(d[DP.estado])) return null;
    const livre = Object.create(job, { cancelado: { value: false } });
    informar(job, 'Pausando a volta à base para o robô ficar onde está.');
    try { return (await pausarVolta(livre)) ? 'parado' : 'voltando'; } catch { return 'voltando'; }
  }
  async function pararDepoisDeInterromper() {
    for (let k = 0; k < 3; k++) {
      let d; try { d = await ler(); } catch { await pausa(T.retentar); continue; }
      const st = d[DP.estado];
      if (!COMODO.has(st) && !(PAUSADO.has(st) && d[DP.modo] === 'selectroom')) return true;
      try {
        const ok = new Set([...PODE_INICIAR, ...VOLTANDO]);
        const fim = await comRobo(async (s) => { await s.definir({ [DP.ativo]: false }, { ms: 300 }); return esperarEstado(s, ok, T.confirmaAcao * 2); });
        if (fim && ok.has(fim[DP.estado])) return true;
      } catch { /* tenta de novo */ }
    }
    return false;
  }

  async function rodarPlano(job) {
    const n = job.itens.length, prontos = () => job.itens.filter((x) => x.situacao === 'concluido').length;
    let feitos = 0, talvezLimpando = !!job.retomada, ultimo = job.ultimo, nota = '', retomavel = false; // retomada: o robô pode estar limpando desde a ponte velha
    try {
      for (let i = 0; i < n; i++) {
        const it = job.itens[i];
        if (it.situacao === 'concluido') { feitos = prontos(); continue; } // o dono já marcou como pronto
        try {
        job.atual = i; checar(job);
        // prepara: se ainda limpa, espera; se a bateria está baixa, carrega antes
        let d = await lerPlano(job);
        if (d[DP.estado] === 'fault') d = await falhaConfirmada(job, d, `antes de ${it.comodo}`);
        if (COMODO.has(d[DP.estado]) || BORDAS.has(d[DP.estado])) { informar(job, `${it.comodo}: o robô ainda está limpando; espero terminar.`); d = await esperarFimDoComodo(job, it, { cedo: true }); }
        const permitidos = i === 0 && !job.retomada ? new Set([...ENTRE_COMODOS, ...PAUSADO, ...VOLTANDO]) : new Set([...PODE_INICIAR, ...VOLTANDO]);
        if (!permitidos.has(d[DP.estado])) throw new Interrompido(`O robô não está pronto para limpar ${it.comodo} (${ESTADOS[d[DP.estado]] || d[DP.estado]}).`);
        // ponte que reiniciou com o robô carregando: a espera até BATERIA_RETOMA continua (sem isto ele saía com 33%)
        const minimo = i === 0 && job.retomada && NA_BASE.has(d[DP.estado]) ? BATERIA_RETOMA : minimoPassada(d);
        if (bateria(d) < minimo) d = await esperarCarga(job, it);
        const emenda = job.itens.slice(i + 1).some((x) => x.situacao !== 'concluido') && !(job.opcoes.panoACada && (i + 1) % job.opcoes.panoACada === 0);
        it.situacao = 'limpando'; const inicio = Date.now();
        informar(job, `Cômodo ${i + 1} de ${n}: ${it.comodo} (${it.passadas} passada${it.passadas > 1 ? 's' : ''}).`);
        talvezLimpando = true;
        for (let volta = 1; volta <= it.passadas; volta++) {
          let refeitas = 0;
          for (;;) {
            checar(job);
            ultimo = await iniciarPassada(job, it, volta);
            if (volta === 1 && !refeitas && !it.avisouInicio) { it.avisouInicio = true; informar(job, `▶️ Começou ${it.comodo}: cômodo ${i + 1} de ${n}, ${it.passadas} passada${it.passadas > 1 ? 's' : ''}${bateria(ultimo) ? ` · bateria ${bateria(ultimo)}%` : ''}.`, true); }
            await ajustesDoComodo(job, it);
            const saida = {};
            ultimo = await esperarFimDoComodo(job, it, { cedo: volta < it.passadas || emenda, saida });
            if (saida.bateriaBaixa == null) break;
            if (refeitas >= 1) { informar(job, `${it.comodo}: a passada ${volta} terminou de novo com bateria baixa (${saida.bateriaBaixa}%); sigo o plano.`, true); break; }
            refeitas++;
            informar(job, `${it.comodo}: a bateria acabou no meio (${saida.bateriaBaixa}%); com ${BATERIA_RETOMA}% refaço a passada ${volta}.`, true);
            ultimo = await esperarCarga(job, it);
          }
          it.feitas = volta; mudou();
        }
        if (!emenda && !ENTRE_COMODOS.has(ultimo[DP.estado])) ultimo = await esperarFimDoComodo(job, it);
        talvezLimpando = false;
        it.situacao = 'concluido'; feitos = prontos(); it.minutos = Math.max(1, Math.round((Date.now() - inicio) / 60000));
        informar(job, `✅ ${it.comodo} pronto (${it.passadas} passada${it.passadas > 1 ? 's' : ''}, ${it.minutos} min) · ${feitos} de ${n}.`, true);
        if (job.opcoes.panoACada && feitos < n && feitos % job.opcoes.panoACada === 0) await esperarTrocaPano(job, feitos, n);
        } catch (e) {
          if (!(e instanceof Pulado) || job.cancelado) throw e;
          job.pular = false; it.situacao = 'concluido'; it.feitas = it.passadas; feitos = prontos();
          informar(job, `✅ ${it.comodo}: você disse que já está pronto · ${feitos} de ${n}. Paro aqui e sigo para o próximo.`, true);
          if (!(await pararDepoisDeInterromper())) throw new Interrompido(`Não confirmei que o robô parou em ${it.comodo}.`);
          talvezLimpando = false; ultimo = await lerPlano(job);
        }
      }
      checar(job);
      job.situacao = 'concluido';
      nota = `🏁 Plano do aspirador concluído: ${feitos} de ${n} cômodos (${resumoItens(job)}) em ${duracao(job)}${bateria(ultimo) ? ` · bateria ${bateria(ultimo)}%` : ''}.`;
      if (job.opcoes.terminarNaBase !== false && !NA_BASE.has(ultimo && ultimo[DP.estado]) && !VOLTANDO.has(ultimo && ultimo[DP.estado])) {
        try { await comRobo((s) => s.definir({ [DP.modo]: 'chargego' }, { ms: 500 })); nota += ' Mandei o robô para a base.'; } catch { nota += ' Não consegui mandar o robô à base.'; }
      }
    } catch (e) {
      const motivo = e instanceof Interrompido || e instanceof ErroRobo ? e.message : `Erro inesperado (${e && e.message})`;
      job.situacao = job.cancelado ? 'cancelado' : 'interrompido'; job.pular = false;
      if (job.ultimo) diagnosticar(job, `parou: última leitura, ${inteiro(job.ultimo[DP.area]) ?? '?'} m² em ${inteiro(job.ultimo[DP.minutos]) ?? '?'} min`, job.ultimo);
      const it = job.itens[job.atual];
      if (it && it.situacao !== 'concluido') it.situacao = 'interrompido';
      const faltam = job.itens.filter((x) => x.situacao !== 'concluido').map((x) => `${x.comodo} ×${Math.max(1, x.passadas - (x.feitas || 0))}`).join(', ');
      retomavel = !!faltam;
      nota = `${job.cancelado ? '⏹️' : '⚠️'} ${motivo} Concluídos: ${feitos} de ${n}${feitos ? ` (${resumoItens(job, true)})` : ''}${faltam ? `; faltaram: ${faltam}` : ''} · ${duracao(job)}.`;
      if (talvezLimpando && job.pararRobo !== false) {
        const parou = await pararDepoisDeInterromper().catch(() => false);
        const segurou = parou && job.cancelado ? await segurarNoLugar(job) : null;
        nota += !parou ? ' Confira o robô: não confirmei que ele parou.'
          : segurou === 'parado' ? ' O robô parou onde estava (não voltou à base).'
          : segurou === 'voltando' ? ' O robô está voltando à base: não consegui segurar.' : ' O robô parou.';
      }
    }
    if (retomavel && !job.cancelado) nota += ' Depois de resolver, diga *aspirador retomar* (ou toque em Retomar no painel) para seguir do ponto em que parou. Se algum cômodo já ficou pronto, marque *Já está pronto* no painel antes.';
    job.fim = new Date().toISOString(); job.atual = null;
    await informar(job, nota, 'importante');
  }
  function resumoItens(job, soFeitos = false) {
    return job.itens.filter((x) => !soFeitos || x.situacao === 'concluido').map((x) => `${x.comodo} ×${x.passadas}${x.situacao === 'concluido' ? ' ✅' : ''}`).join(', ');
  }
  function duracao(job) {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(job.inicio)) / 60000));
    return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
  }

  /** Confere o pedido de plano sem tocar no robô: {ok, itens, opcoes} ou {ok:false, texto}. */
  function prepararPlano(itens, op = {}) {
    if (!Array.isArray(itens) || !itens.length) return { ok: false, texto: 'Diga quais cômodos limpar.' };
    if (itens.length > 20) return { ok: false, texto: 'No máximo 20 cômodos por plano.' };
    const lista = [];
    for (const x of itens) {
      const c = acharComodo(x && x.comodo);
      if (!c) return { ok: false, texto: `Não conheço o cômodo "${String(x && x.comodo).slice(0, 40)}". Cômodos do mapa: ${comodos().map((m) => m.nome).join(', ') || '(mapa não copiado)'}.` };
      const passadas = x.passadas == null ? 1 : Number(x.passadas);
      if (!Number.isInteger(passadas) || passadas < 1 || passadas > 5) return { ok: false, texto: `Passadas em ${c.nome}: de 1 a 5.` };
      lista.push({ comodo: c.nome, id: c.id, passadas });
    }
    const panoACada = op.panoACada == null ? 0 : Number(op.panoACada);
    if (!Number.isInteger(panoACada) || panoACada < 0 || panoACada > 20) return { ok: false, texto: 'Troca de pano: a cada 1 a 20 cômodos (0 = sem troca).' };
    if (op.succao && !SUCCAO[op.succao]) return { ok: false, texto: 'Sucção: baixa, normal ou alta.' };
    if (op.agua && !AGUA[op.agua]) return { ok: false, texto: 'Água: desligada, baixa, média ou alta.' };
    return { ok: true, itens: lista, opcoes: { panoACada, terminarNaBase: op.terminarNaBase !== false, succao: op.succao || null, agua: op.agua || null } };
  }
  async function iniciarPlano(itens, op = {}) {
    if (reservado) return { ok: false, motivo: 'barreiras', texto: reservado };
    if (rodando() || iniciando) return { ok: false, motivo: 'plano', texto: 'Já há um plano do aspirador em andamento. Diga *aspirador parar* para cancelar antes.' };
    const prep = prepararPlano(itens, op);
    if (!prep.ok) return prep;
    iniciando = true;
    try { return await iniciarPlanoAgora(prep, op); } finally { iniciando = false; }
  }
  async function iniciarPlanoAgora(prep, op) {
    let d;
    try { d = await ler(); } catch (e) { return falhou(e); }
    if (rodando()) return { ok: false, motivo: 'plano', texto: 'Já há um plano do aspirador em andamento. Diga *aspirador parar* para cancelar antes.' };
    if (d[DP.estado] === 'fault' && !op.retomada) { try { d = await limparFalha(); } catch (e) { return falhou(e); } } // o dono confirmou o plano: apaga o aviso antigo
    const st = d[DP.estado];
    if (st === 'fault') return { ok: false, motivo: 'falha', texto: `O robô informou uma falha${textoFalha(d[DP.falha]) ? ': ' + textoFalha(d[DP.falha]) : ''}. ${op.continuacao ? 'Tentei apagar o aviso e ele voltou: confira o robô, coloque ele no chão e peça para retomar de novo.' : 'Resolva antes de começar.'}` };
    // retomada (plano que a ponte interrompeu ao reiniciar): o robô pode estar pausado entre passadas, voltando à base ou
    // terminando o cômodo; o plano pega daí (espera o fim, pausa a volta e segue), sem mandá-lo antes à base
    const retomada = op.retomada === true;
    const aceitos = retomada ? new Set([...PODE_INICIAR, ...VOLTANDO, ...COMODO, ...BORDAS]) : new Set([...ENTRE_COMODOS, ...PAUSADO, ...(op.continuacao ? VOLTANDO : [])]); // pausado fora da base: sobra de um cancelamento (o robô fica onde estava)
    if (!aceitos.has(st)) return { ok: false, motivo: 'estado', texto: `O robô precisa estar na base ou parado para começar o plano (agora: ${textoEstado(d).toLowerCase()}).` };
    if (!retomada && bateria(d) < BATERIA_MINIMA) return { ok: false, motivo: 'bateria', texto: `Bateria em ${bateria(d)}%: carregue o robô até pelo menos ${BATERIA_MINIMA}% antes do plano.` };
    pararAcompanhamento();
    try { if (fs.existsSync(arquivoPlano)) fs.copyFileSync(arquivoPlano, path.join(path.dirname(arquivoPlano), 'plano-anterior.json')); } catch { /* só para diagnóstico */ }
    const lista = prep.itens.map((x) => ({ ...x, feitas: 0, situacao: 'aguardando' }));
    const { panoACada } = prep.opcoes;
    const job = { id: ++idPlano, situacao: 'rodando', itens: lista, atual: 0, inicio: new Date().toISOString(), fim: null, mensagens: [], diagnostico: [],
      opcoes: { ...prep.opcoes }, retomada,
      cancelado: false, motivoCancelar: 'Plano cancelado.', despertar: new Set(), continuado: false, aguaAvisada: new Set(), aguaVista: new Set(), ultimo: d };
    plano = job;
    paradoGuardado = null; semRetomada = false;
    if (planoGuardado) planoGuardado = null; // o plano novo substitui o que ficou do reinício
    const ordem = lista.map((x, i) => `${i + 1}) ${x.comodo} ×${x.passadas}`).join(' → ');
    const texto = `${op.continuacao ? '▶️ Plano do aspirador retomado de onde parou' : '🧹 Plano do aspirador começou'} (bateria ${bateria(d)}%): ${ordem}.`
      + (panoACada ? ` Troca de pano a cada ${panoACada} cômodo${panoACada > 1 ? 's' : ''}: aviso aqui e espero você dizer *já troquei*.` : '')
      + (job.opcoes.succao ? ` Sucção ${job.opcoes.succao}.` : '') + (job.opcoes.agua ? ` Água ${job.opcoes.agua} (o robô usa a gravada em cada cômodo).` : '')
      + (job.opcoes.terminarNaBase ? ' No fim volta à base.' : '') + ' Para cancelar, toque *Parar o plano*.';
    informar(job, (op.continuacao ? 'Plano retomado: ' : 'Plano começou: ') + ordem, op.avisarInicio === false ? false : true);
    job.promessa = rodarPlano(job).catch((e) => registrar('! robô aspirador: plano ' + (e && e.message)));
    return { ok: true, texto };
  }
  // ---------------- plano que ficou do reinício da ponte (não continua sozinho: robo-comandos pergunta ao dono)
  const planoSalvo = () => (planoGuardado && !rodando() ? JSON.parse(JSON.stringify(planoGuardado)) : null);
  function restantes(p) {
    return ((p && p.itens) || []).filter((x) => x.situacao !== 'concluido')
      .map((x) => ({ comodo: x.comodo, passadas: Math.max(1, (Number(x.passadas) || 1) - (Number(x.feitas) || 0)) }));
  }
  function descartarPlanoSalvo(motivo = 'Plano interrompido pelo reinício da ponte.') {
    if (!planoGuardado) return false;
    const f = { ...planoGuardado, situacao: 'interrompido', fim: new Date().toISOString(), atual: null,
      mensagens: [...(planoGuardado.mensagens || []), { em: new Date().toISOString(), texto: redigir(motivo) }].slice(-30) };
    planoGuardado = null; paradoGuardado = f;
    if (!plano) gravarPlano(f);
    return true;
  }

  // ---------------- plano que parou no meio (falha do robô, pausa, cancelamento): só volta quando o dono pede
  const RETOMAVEL_POR = 24 * 3600000;
  /** O último plano parado, ou null se não há o que retomar: já anda outro, passou de um dia ou houve limpeza geral depois. */
  function planoParado() {
    if (rodando() || iniciando || planoGuardado || semRetomada) return null;
    const p = plano ? fotografia(plano) : paradoGuardado;
    if (!p || !['interrompido', 'cancelado'].includes(p.situacao) || !(Date.now() - Date.parse(p.fim) < RETOMAVEL_POR)) return null;
    return restantes(p).length ? JSON.parse(JSON.stringify(p)) : null;
  }
  /** Segue o plano parado: o cômodo da vez com as passadas que faltam e depois os outros, com as mesmas opções. */
  async function retomarPlano({ avisarInicio = true } = {}) {
    if (rodando() || iniciando) return { ok: false, motivo: 'plano', texto: 'O plano do aspirador já está em andamento.' };
    const p = planoParado();
    if (!p) return { ok: false, motivo: 'sem-plano', texto: 'Não há plano parado para retomar. Monte uma limpeza nova.' };
    return iniciarPlano(restantes(p), { ...(p.opcoes || {}), avisarInicio, continuacao: true });
  }

  /** O dono diz que um cômodo já ficou pronto (o robô nem sempre conta a passada). Parado: só sai da lista. Andando: se é o cômodo da vez, o robô para e segue para o próximo. */
  function comodoPronto(indice, nome) {
    if (iniciando) return { ok: false, motivo: 'plano', texto: 'O plano está começando. Espere alguns segundos.' };
    const ativo = rodando(), p = ativo ? plano : planoParado() && (plano || paradoGuardado);
    const it = p && Number.isInteger(indice) ? p.itens[indice] : null;
    if (!it || it.comodo !== nome) return { ok: false, motivo: 'sem-plano', texto: 'O plano mudou. Confira a lista e tente de novo.' };
    if (it.situacao === 'concluido') return { ok: true, texto: `${it.comodo} já estava pronto.` };
    if (ativo && indice === plano.atual) {
      plano.pular = true;
      for (const fn of [...plano.despertar]) fn();
      return { ok: true, texto: `${it.comodo} marcado como pronto. O robô para e segue para o próximo.` };
    }
    it.situacao = 'concluido'; it.feitas = it.passadas;
    const texto = `${it.comodo} marcado como pronto.`;
    if (plano) informar(plano, texto); else { p.mensagens = [...(p.mensagens || []), { em: new Date().toISOString(), texto }].slice(-30); gravarPlano(p); }
    return { ok: true, texto: texto + (ativo || restantes(p).length ? '' : ' Não falta mais nenhum cômodo.') };
  }

  // ---------------- acompanhamento das ações avulsas (limpar tudo, retomar, base): avisa o fim, falhas e bateria
  let acompanhamento = null;
  function pararAcompanhamento() { if (acompanhamento) { acompanhamento.parar = true; acompanhamento = null; } }
  function acompanhar(rotulo) {
    pararAcompanhamento();
    const a = { parar: false };
    acompanhamento = a;
    const aviso = (t, imp = false) => (a.parar ? null : enviarAviso('🤖 ' + t, { forcar: imp }));
    (async () => {
      const inicio = Date.now(), limite = inicio + T.limiteGeral;
      let erroDesde = null, avisouErro = false, avisouFalha = false, avisouPausa = false, recarga = false, parado = 0, viuMexer = rotulo !== 'base', cheioDesde = null;
      while (!a.parar && Date.now() < limite) {
        await pausa(T.acompanhar);
        if (a.parar || rodando()) break;
        let d;
        try { d = await ler(); } catch (e) {
          erroDesde = erroDesde || Date.now();
          if (!avisouErro && Date.now() - erroDesde >= T.semResposta) { avisouErro = true; aviso(`⚠️ Sem resposta do robô (${MOTIVOS[e.motivo] || 'erro de conexão'}). Continuo olhando.`); }
          if (Date.now() - erroDesde >= T.offline * 10) { aviso('⚠️ Parei de acompanhar o aspirador: ele não responde há muito tempo. Confira o robô.', true); break; }
          continue;
        }
        if (avisouErro) { avisouErro = false; aviso('O robô voltou a responder.'); }
        erroDesde = null;
        const st = d[DP.estado], bat = inteiro(d[DP.bateria]);
        if (st === 'fault') { if (!avisouFalha) { avisouFalha = true; aviso(`⚠️ O robô parou com falha: ${textoFalha(d[DP.falha]) || 'falha sem código'}. Confira o robô.`, true); } continue; }
        avisouFalha = false;
        if (LIMPANDO.has(st) || BORDAS.has(st)) { viuMexer = true; parado = 0; avisouPausa = false; cheioDesde = null; if (recarga) { recarga = false; aviso(`🔋 O robô recarregou (bateria ${bat ?? '?'}%) e voltou a limpar.`); } continue; }
        if (PAUSADO.has(st)) { if (!avisouPausa) { avisouPausa = true; if (!a.pausaPedida) aviso('⏸️ O robô foi pausado (por fora). Para seguir: *aspirador retomar*.'); } continue; }
        a.pausaPedida = false;
        if (VOLTANDO.has(st)) { viuMexer = true; if (!recarga && bat != null && bat <= VOLTA_SOZINHO && rotulo !== 'base') { recarga = retomaSozinho(d); aviso(`🔋 Bateria baixa (${bat}%): o robô voltou para carregar${recarga ? '; ele retoma sozinho depois.' : '.'}`); } continue; }
        if (recarga && NA_BASE.has(st)) {
          if (st === 'charge_done' || (bat != null && bat >= CHEIA)) { cheioDesde = cheioDesde || Date.now(); if (Date.now() - cheioDesde < T.cheioGraca) continue; }
          else continue;
        }
        if (!viuMexer) continue;
        if (++parado < 2) continue;
        const min = Math.max(0, Math.round((Date.now() - inicio) / 60000));
        aviso(rotulo === 'base' ? `🏠 O robô chegou à base (${textoEstado(d).toLowerCase()}).`
          : `🏁 ${rotulo} terminou: ${textoEstado(d).toLowerCase()}${inteiro(d[DP.area]) != null ? ` · ${inteiro(d[DP.area])} m²` : ''} · ${min} min acompanhando.`, true);
        break;
      }
      if (acompanhamento === a) acompanhamento = null;
    })().catch(() => {});
  }

  function continuar() {
    if (!plano || plano.situacao !== 'esperando-pano') return { ok: false, texto: rodando() ? 'O plano não está esperando troca de pano agora.' : 'Não há plano do aspirador esperando.' };
    plano.continuado = true;
    for (const fim of [...plano.despertar]) fim();
    return { ok: true, texto: '👍 Pano trocado: o aspirador segue para o próximo cômodo.' };
  }
  async function cancelar({ parar = true, motivo = 'Plano cancelado a seu pedido.' } = {}) {
    if (!rodando()) return { ok: false, texto: 'Não há plano do aspirador em andamento.' };
    const job = plano;
    job.cancelado = true; job.motivoCancelar = motivo; job.pararRobo = parar;
    for (const fim of [...job.despertar]) fim();
    let relogio = null;
    await Promise.race([job.promessa, new Promise((ok) => { relogio = setTimeout(ok, T.confirmaAcao * 10); })]);
    clearTimeout(relogio);
    return { ok: true, texto: rodando() ? '⏹️ Cancelando o plano do aspirador…' : '⏹️ Plano do aspirador cancelado.' };
  }

  return {
    estado, acao, comodos, mapa, plano: iniciarPlano, continuar, cancelar, planoAtual, aoMudar, configurado,
    problemaConfig, prepararPlano, planoSalvo, restantes, descartarPlanoSalvo, planoParado, retomarPlano, comodoPronto, barreiras, aguaDosComodos, acompanhando: () => !!acompanhamento, pararAcompanhamento,
    definirAvisos(av, lg) { if (typeof av === 'function') opcoes.avisar = av; if (typeof lg === 'function') opcoes.log = lg; },
    definirBotoes(fn) { if (typeof fn === 'function') opcoes.botoes = fn; },
    _tempos: T,
  };
}

function textoAjustes(a) {
  const sl = (v) => (v == null ? '?' : v ? 'ligado' : 'desligado');
  return `Sucção ${a.succao || '?'} · água ${a.agua === 'media' ? 'média' : a.agua || '?'} · volume ${a.volume ?? '?'}% · não perturbe ${sl(a.naoPerturbe)} · retomar após recarga ${sl(a.retomar)} · pano em Y ${sl(a.panoY)}`;
}

let instancia = null;
/** O robô da ponte (o mesmo objeto para WhatsApp e painel). As opções valem na primeira chamada; avisar/log se atualizam. */
function padrao(op = {}) {
  if (!instancia) instancia = criarRobo(op);
  else instancia.definirAvisos(op.avisar, op.log);
  return instancia;
}

module.exports = {
  criarRobo, padrao, resumirEstado, textoAjustes, ErroRobo, DP, SUCCAO, AGUA, ESTADOS, redigir, textoFalha, MOTIVOS,
  _protocolo: { montarQuadro, lerQuadros, codificar, decodificar, cifrar, decifrar, crc32, quadroComodos, lerQuadroComodos, lerAnuncio, CHAVE_ANUNCIO, CMD, descobrir },
};
