'use strict';
/**
 * Barreiras do robô aspirador KaBuM! Smart 700: parede virtual e zona proibida.
 * Portado do programa "Robô Aspirador" do dono (qt_tuya_oem.py e cantos_protocol.py, v38).
 *
 * Tudo passa pelo DP 105, em quadros curtos Base64:  AA | tamanho | corpo | soma
 *   comando (soma SÓ do corpo):  0x11 N + 2 pontos por parede · 0x14 N + 4 pontos por zona · 0x11 00 e 0x14 00 limpam
 *   relato do robô (soma inclui o AA e o tamanho): 0x21 N paredes · 0x24 N zonas · 0x20 e 0x23 = outros tipos, que esta tela não mostra
 *   sincronização (faz o robô gravar o mapa e relatar): 104=in_map, 106={"cmd":101,...}, 108=save_rooms, 105=0x30
 * Cada comando SUBSTITUI o conjunto daquele tipo: todas as paredes vão num comando só e todas as zonas em outro.
 * Ponto no fio: X = px*10 − origin_x; Y = origin_y − px*10 (Y cresce para cima); px = fração × tamanho da imagem + offset.
 *
 * O transporte é injetado (hoje a rede local, em robo-aspirador.js; a conta Tuya poderia entrar no lugar):
 *   conexao.reservar(texto) → função que solta | {recusa: texto}        (ninguém começa plano ou limpeza enquanto isso)
 *   conexao.usar(async (s) => ...)   s.estado() → {pronto, texto} · s.enviar(dps) · s.esperar(ms, ate) → bool · s.aoRelato = fn(valor do DP 105)
 */
const crypto = require('node:crypto');

const LIMPAR_PAREDES = 'qgIRABE=', LIMPAR_ZONAS = 'qgIUABQ=', SINCRONIZAR = 'qgEwMA==';
const TRAJETO = 'eyJjbWQiOjEwMSwiZGF0YSI6eyJzdGFydG5vIjowfX0='; // {"cmd":101,"data":{"startno":0}}
// o quadro curto leva até 255 bytes de corpo: 2 + 16 por zona, então cabem no máximo 15 zonas num comando
const LIMITES = { paredes: 20, zonas: 15, minimoPx: 2 };
const TOLERANCIA = 1; // unidade do fio = 1/10 de pixel da planta: só o arredondamento
const TEMPOS_BARREIRAS = { entreComandos: 2000, antesDoSync: 2500, entreSync: 1000, relato: 90000, semLeituraVale: 10 * 60000 };

// ------------------------------------------------------------------ quadros (puro)
const soma = (b) => { let s = 0; for (const x of b) s = (s + x) % 256; return s; };
function quadroComando(corpo) {
  if (!corpo.length || corpo.length > 255) throw new Error('Quadro de barreiras fora do tamanho.');
  return Buffer.from([0xaa, corpo.length, ...corpo, soma(corpo)]).toString('base64');
}
function comando(cmd, itens, pontos, maximo) {
  if (!itens.length || itens.length > maximo) throw new Error('Quantidade de barreiras fora do limite.');
  const corpo = Buffer.alloc(2 + itens.length * pontos * 4);
  corpo[0] = cmd; corpo[1] = itens.length;
  let p = 2;
  for (const item of itens) {
    if (item.length !== pontos) throw new Error('Barreira com número errado de pontos.');
    for (const [x, y] of item) { corpo.writeInt16BE(x, p); corpo.writeInt16BE(y, p + 2); p += 4; }
  }
  return quadroComando(corpo);
}
const comandoParedes = (paredes) => comando(0x11, paredes, 2, LIMITES.paredes);
const comandoZonas = (zonas) => comando(0x14, zonas, 4, LIMITES.zonas);
/** Limpa os dois tipos e recria cada um num comando só. */
function comandosPara({ paredes, zonas }) {
  return [LIMPAR_PAREDES, LIMPAR_ZONAS, ...(paredes.length ? [comandoParedes(paredes)] : []), ...(zonas.length ? [comandoZonas(zonas)] : [])];
}

/** Quadros curtos em sequência → [{cmd, dados}]. Qualquer defeito invalida o valor inteiro (lista vazia). */
function lerQuadrosCurtos(valor) {
  if (typeof valor !== 'string' || valor.length < 8 || valor.length > 4096) return [];
  const hexa = /^aa(?:[0-9a-f]{2})+$/i.test(valor);
  if (!hexa && !/^[A-Za-z0-9+/]+={0,2}$/.test(valor)) return [];
  const b = Buffer.from(valor, hexa ? 'hex' : 'base64'), quadros = [];
  for (let p = 0; p < b.length;) {
    const tam = b[p + 1] || 0, fim = p + 2 + tam;
    if (b[p] !== 0xaa || tam < 1 || fim >= b.length || ![soma(b.subarray(p + 2, fim)), soma(b.subarray(p, fim))].includes(b[fim])) return [];
    quadros.push({ cmd: b[p + 2], dados: b.subarray(p + 3, fim) });
    p = fim + 1;
  }
  return quadros;
}
function itensDoQuadro(dados, pontos) {
  if (!dados.length || dados.length !== 1 + dados[0] * pontos * 4) return null; // cortado ou com sobra: não vale
  return Array.from({ length: dados[0] }, (_, i) => Array.from({ length: pontos }, (_, k) => {
    const p = 1 + (i * pontos + k) * 4;
    return [dados.readInt16BE(p), dados.readInt16BE(p + 2)];
  }));
}
/** Relato do robô → só o que ele trouxe: {paredes?, zonas?, outras?}, ou null se não fala de barreiras. */
function lerRelato(valor) {
  const r = {};
  for (const { cmd, dados } of lerQuadrosCurtos(valor)) {
    if (cmd === 0x21) { const v = itensDoQuadro(dados, 2); if (!v) return null; r.paredes = v; }
    else if (cmd === 0x24) { const v = itensDoQuadro(dados, 4); if (!v) return null; r.zonas = v; }
    else if (cmd === 0x20 || cmd === 0x23) r.outras = (r.outras || 0) + (dados[0] || 0);
  }
  return Object.keys(r).length ? r : null;
}
const completo = (r) => !!(r && r.paredes && r.zonas);

// ------------------------------------------------------------------ coordenadas (puro)
/** Arredonda como o Python (meio vai para o par), para o comando sair igual byte a byte ao da referência. */
function arredondar(v) { const b = Math.floor(v), d = v - b; return d > 0.5 || (d === 0.5 && b % 2 !== 0) ? b + 1 : b; }
/** Só com origem, recorte e tamanho da imagem conhecidos dá para converter. */
function geometriaDe(m) {
  const g = m && m.geometria, png = m && typeof m.imagemPng === 'string' ? Buffer.from(m.imagemPng.slice(0, 64), 'base64') : null;
  if (!g || !png || png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) return null;
  const r = { ox: g.origin_x, oy: g.origin_y, dx: g.offset_x, dy: g.offset_y, largura: png.readUInt32BE(16), altura: png.readUInt32BE(20) };
  return Object.values(r).every((n) => typeof n === 'number' && Number.isFinite(n)) && r.largura > 0 && r.altura > 0 && r.largura <= 8192 && r.altura <= 8192 ? r : null;
}
const paraFio = ([x, y], g) => [arredondar((x * g.largura + g.dx) * 10) - g.ox, g.oy - arredondar((y * g.altura + g.dy) * 10)];
const paraFracao = ([x, y], g) => [((x + g.ox) / 10 - g.dx) / g.largura, ((g.oy - y) / 10 - g.dy) / g.altura];
const cinco = (n) => Math.round(n * 1e5) / 1e5;

const ordenar = (pontos) => pontos.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const perto = (a, b) => a.length === b.length && a.some((_, inicio) => [1, -1].some((sentido) =>
  a.every(([x, y], i) => { const q = b[(inicio + sentido * i + b.length * 2) % b.length]; return Math.abs(x - q[0]) <= TOLERANCIA && Math.abs(y - q[1]) <= TOLERANCIA; })));
/** Mesma quantidade e mesmos pontos, em qualquer ordem, a menos do arredondamento. */
function mesmas(a, b) {
  const lista = (x, y) => { const resta = y.slice(); return x.length === y.length && x.every((i) => { const k = resta.findIndex((j) => perto(i, j)); if (k < 0) return false; resta.splice(k, 1); return true; }); };
  return lista(a.paredes, b.paredes) && lista(a.zonas, b.zonas);
}
const versaoDe = (c) => crypto.createHash('sha256').update(JSON.stringify([c.paredes.map(ordenar).sort(), c.zonas.map(ordenar).sort(), c.outras || 0])).digest('hex').slice(0, 16);

// ------------------------------------------------------------------ pedido da tela (lista fechada)
const ehPonto = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1);
function convexa(p) {
  const s = p.map((a, i) => { const b = p[(i + 1) % 4], c = p[(i + 2) % 4]; return Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])); });
  return s[0] !== 0 && s.every((x) => x === s[0]);
}
/** {acao:'barreirasEnviar', paredes:[[[x,y],[x,y]]], zonas:[[4 cantos]], versao, substituir?} → {acao, pedido} | {erro}. */
function validarPedido(c) {
  for (const [k, pontos, nome] of [['paredes', 2, 'Parede'], ['zonas', 4, 'Zona proibida']]) {
    if (!Array.isArray(c[k])) return { erro: 'Barreiras inválidas.' };
    if (c[k].length > LIMITES[k]) return { erro: `No máximo ${LIMITES.paredes} paredes e ${LIMITES.zonas} zonas proibidas.` };
    const ruim = c[k].findIndex((i) => !Array.isArray(i) || i.length !== pontos || !i.every(ehPonto) || (pontos === 4 && !convexa(i)));
    if (ruim >= 0) return { erro: `${nome} ${ruim + 1} inválida.` };
  }
  if (typeof c.versao !== 'string' || !/^[0-9a-f]{16}$/.test(c.versao)) return { erro: 'Atualize a tela antes de enviar as barreiras.' };
  if (c.substituir !== undefined && typeof c.substituir !== 'boolean') return { erro: 'Barreiras inválidas.' };
  return { acao: 'barreirasEnviar', pedido: { paredes: c.paredes, zonas: c.zonas, versao: c.versao, substituir: c.substituir === true } };
}
/** Tamanho mínimo, medido em pixels da planta. */
function pequena(pontos, g) {
  const lado = (a, b) => Math.hypot((a[0] - b[0]) * g.largura, (a[1] - b[1]) * g.altura);
  return (pontos.length === 2 ? [lado(pontos[0], pontos[1])] : pontos.map((p, i) => lado(p, pontos[(i + 1) % 4]))).some((d) => d < LIMITES.minimoPx - 1e-6);
}
const quantas = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const resumo = (b) => `${quantas(b.paredes.length, 'parede', 'paredes')} e ${quantas(b.zonas.length, 'zona proibida', 'zonas proibidas')}`;

// ------------------------------------------------------------------ leitura e envio
/**
 * lerMapa() → mapa.json inteiro (ou null); guardado = {ler(), gravar(obj)} do que o robô informou por último (coordenadas do fio).
 * ler() e enviar() começam o trabalho e voltam na hora; o andamento e o resultado saem em situacao(). Nada é repetido sozinho.
 */
function criarBarreiras({ conexao, lerMapa, guardado, log = () => {}, tempos = {} }) {
  const T = { ...TEMPOS_BARREIRAS, ...tempos };
  let andamento = null, ultimo = null, trabalho = Promise.resolve(), semLeituraEm = 0, salvo;
  const lerGuardado = () => {
    if (salvo === undefined) { try { salvo = guardado.ler() || null; } catch { salvo = null; } if (salvo && !completo(salvo)) salvo = null; }
    return salvo;
  };
  function guardar(novo) { salvo = novo; try { guardado.gravar(novo); } catch (e) { log('! robô aspirador: não gravei as barreiras lidas (' + ((e && e.code) || 'erro') + ')'); } }

  /** O que a tela conhece: a última leitura do robô ou, sem ela, o que veio no mapa copiado do notebook. */
  function conhecidas(m, g) {
    const s = lerGuardado();
    if (s) return { ...s, origem: 'robo' };
    const fio = (lista) => lista.filter((p) => p.every(ehPonto)).map((p) => p.map((q) => paraFio(q, g)));
    const paredes = (Array.isArray(m.paredes) ? m.paredes : []).map((p) => (p && Array.isArray(p.points) && p.points.length === 2 ? p.points : [null]));
    const zonas = (Array.isArray(m.areas) ? m.areas : []).filter((a) => a && a.mode === 'forbid' && Array.isArray(a.bounds) && a.bounds.length === 4)
      .map(({ bounds: [a, b, c, d] }) => [[a, b], [c, b], [c, d], [a, d]]);
    return { paredes: fio(paredes), zonas: fio(zonas), outras: 0, lidoEm: null, confirmadoEm: null, origem: 'notebook' };
  }
  /** Para a tela: frações da imagem, versão do conjunto, quando foi lido e o andamento. Sem chave, IP ou id. */
  function situacao() {
    const m = lerMapa(), g = geometriaDe(m);
    if (!g) return { editavel: false, texto: 'O mapa copiado do notebook não traz as coordenadas do robô; sem elas não dá para desenhar barreiras.' };
    const c = conhecidas(m, g);
    let cortadas = false;
    const dentro = (n) => { if (n < -1e-4 || n > 1 + 1e-4) cortadas = true; return cinco(Math.min(1, Math.max(0, n))); };
    const mostrar = (lista) => lista.map((p) => p.map((q) => paraFracao(q, g).map(dentro)));
    return { editavel: true, largura: g.largura, altura: g.altura, paredes: mostrar(c.paredes), zonas: mostrar(c.zonas), outras: c.outras || 0, cortadas,
      versao: versaoDe(c), origem: c.origem, lidoEm: c.lidoEm, confirmadoEm: c.confirmadoEm, limites: { ...LIMITES }, andamento, ultimo };
  }

  function comecar(tipo, texto, fn) {
    if (andamento) return { ok: false, motivo: 'barreiras', texto: 'Já estou falando com o robô sobre as barreiras. Espere terminar.' };
    const soltar = conexao.reservar('Estou lendo ou enviando as barreiras do robô. Espere terminar.');
    if (typeof soltar !== 'function') return { ok: false, motivo: 'plano', texto: soltar.recusa };
    andamento = { tipo, texto, inicio: new Date().toISOString() };
    ultimo = null;
    const passo = (t) => { andamento = { ...andamento, texto: t }; };
    const feito = { mandou: false }; // já saiu algum comando que mexe nas barreiras?
    trabalho = Promise.resolve().then(() => conexao.usar((s) => fn(s, passo, feito))).catch((e) => {
      const porque = e && e.motivo ? e.message : 'Não consegui falar com o robô aspirador agora.';
      if (!(e && e.motivo)) log('! robô aspirador: barreiras: ' + (e && e.message));
      return feito.mandou
        ? { ok: false, situacao: 'interrompido', texto: 'A conexão com o robô caiu no meio do envio: ele pode ter ficado sem barreiras. Leia as barreiras do robô antes de mandar limpar.' }
        : { ok: false, situacao: 'erro', texto: porque + ' As barreiras do robô não foram alteradas.' };
    }).then((r) => {
      ultimo = { tipo, em: new Date().toISOString(), ...r }; andamento = null; soltar();
      log(`robô aspirador: barreiras, ${tipo}: ${r.situacao}`);
      return ultimo;
    });
    return { ok: true, texto };
  }
  const conferirEstado = async (s) => { const e = await s.estado(); return e.pronto ? null : { ok: false, situacao: 'recusado', texto: `Só mexo nas barreiras com o robô parado na base ou em espera (agora: ${e.texto}). Nada foi alterado.` }; };
  /** Junta os relatos do DP 105 a partir de agora; cada tipo vale pelo último que chegou. */
  function escutar(s) { const visto = {}; s.aoRelato = (v) => { const r = lerRelato(v); if (r) Object.assign(visto, r); }; return visto; }
  async function sincronizar(s) {
    for (const dps of [{ 104: 'in_map' }, { 106: TRAJETO }, { 108: 'save_rooms' }, { 105: SINCRONIZAR }]) { await s.enviar(dps); await s.esperar(T.entreSync); }
  }
  /** Só sincroniza (não limpa nem cria) e espera o robô relatar paredes E zonas. null = não relatou. */
  async function lerDoRobo(s) {
    const visto = escutar(s);
    await sincronizar(s);
    await s.esperar(T.relato, () => completo(visto));
    if (!completo(visto)) { semLeituraEm = Date.now(); return null; }
    semLeituraEm = 0;
    const lidas = { paredes: visto.paredes, zonas: visto.zonas, outras: visto.outras || 0, lidoEm: new Date().toISOString(), confirmadoEm: null };
    guardar(lidas);
    return lidas;
  }

  function conferirMapa() {
    const m = lerMapa(), g = geometriaDe(m);
    if (!g) return { erro: { ok: false, motivo: 'mapa', texto: 'O mapa salvo não traz as coordenadas do robô.' } };
    if (m.outroRobo) return { erro: { ok: false, motivo: 'mapa', texto: 'O mapa salvo é de outro robô. Copie de novo o mapa do notebook.' } };
    return { m, g };
  }
  function ler() {
    const { erro } = conferirMapa();
    if (erro) return erro;
    return comecar('ler', 'Lendo as barreiras do robô, sem alterar nada. Leva até 1 minuto e meio.', async (s) => {
      const recusa = await conferirEstado(s);
      if (recusa) return recusa;
      const lidas = await lerDoRobo(s);
      return lidas ? { ok: true, situacao: 'lidas', texto: `O robô está com ${resumo(lidas)}.` }
        : { ok: false, situacao: 'sem-leitura', texto: 'O robô não informou as barreiras que tem. Nada foi alterado.' };
    });
  }
  function enviar({ paredes, zonas, versao, substituir = false }) {
    const { erro, m, g } = conferirMapa();
    if (erro) return erro;
    if ([...paredes, ...zonas].some((p) => pequena(p, g))) return { ok: false, motivo: 'pequena', texto: 'Há uma barreira pequena demais. Aumente ou remova.' };
    const antes = conhecidas(m, g);
    if (versao !== versaoDe(antes)) return { ok: false, motivo: 'mudou', texto: 'As barreiras conhecidas mudaram desde que a tela abriu. Confira o desenho antes de enviar.' };
    const quer = { paredes: paredes.map((p) => p.map((q) => paraFio(q, g))), zonas: zonas.map((p) => p.map((q) => paraFio(q, g))) };
    const comandos = comandosPara(quer);
    // "substituir sem ler" só vale depois de uma leitura que acabou de falhar: o dono viu que não dá para saber o que o robô tem
    const semLer = substituir && semLeituraEm > 0 && Date.now() - semLeituraEm < T.semLeituraVale;
    return comecar('enviar', 'Conferindo as barreiras que o robô tem agora…', async (s, passo, feito) => {
      const recusa = await conferirEstado(s);
      if (recusa) return recusa;
      if (!semLer) {
        const lidas = await lerDoRobo(s);
        if (!lidas) return { ok: false, situacao: 'sem-leitura', texto: 'O robô não informou as barreiras que tem, então nada foi enviado. Se substituir mesmo assim, as que estiverem lá se perdem.' };
        if (mesmas(lidas, quer)) return { ok: true, situacao: 'iguais', texto: `O robô já está com ${resumo(lidas)}, iguais ao desenho. Nada precisou ser enviado.` };
        if (!mesmas(lidas, antes) || lidas.outras !== (antes.outras || 0)) return { ok: false, situacao: 'diferentes', texto: `O robô está com ${resumo(lidas)}, diferente do que a tela mostrava. Nada foi enviado.` };
        const agora = await conferirEstado(s); // a leitura pode ter levado um minuto e meio
        if (agora) return agora;
      }
      passo('Enviando as barreiras ao robô…');
      let visto = {};
      for (const c of comandos) { feito.mandou = true; visto = escutar(s); await s.enviar({ 105: c }); await s.esperar(T.entreComandos); }
      await s.esperar(T.antesDoSync);
      passo('Esperando o robô confirmar. Leva até 1 minuto e meio.');
      await sincronizar(s);
      const certo = () => completo(visto) && mesmas(visto, quer);
      if (await s.esperar(T.relato, certo) || certo()) {
        const em = new Date().toISOString();
        guardar({ paredes: visto.paredes, zonas: visto.zonas, outras: visto.outras || 0, lidoEm: em, confirmadoEm: em });
        semLeituraEm = 0;
        return { ok: true, situacao: 'confirmado', texto: `O robô confirmou ${resumo(quer)}.` };
      }
      if (completo(visto)) {
        guardar({ paredes: visto.paredes, zonas: visto.zonas, outras: visto.outras || 0, lidoEm: new Date().toISOString(), confirmadoEm: null });
        return { ok: false, situacao: 'nao-confirmado', texto: `Não confirmado: o robô informou ${resumo(visto)}, diferente do que foi enviado. A tela mostra o que ele informou.` };
      }
      return { ok: false, situacao: 'nao-confirmado', texto: 'O envio saiu, mas o robô não confirmou: ele pode estar com as barreiras novas, com as antigas ou sem nenhuma. Leia as barreiras do robô antes de mandar limpar.' };
    });
  }
  return { situacao, ler, enviar, _trabalho: () => trabalho };
}

module.exports = { criarBarreiras, validarPedido, comandosPara, comandoParedes, comandoZonas, lerQuadrosCurtos, lerRelato, geometriaDe, paraFio, paraFracao, mesmas, versaoDe, LIMITES,
  LIMPAR_PAREDES, LIMPAR_ZONAS, SINCRONIZAR, TRAJETO };
