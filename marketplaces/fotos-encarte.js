'use strict';
/**
 * Fila das fotos de encarte que esperam a IA. A foto entra na fila na hora em que é tirada e só sai do disco depois de
 * lida ou vencida: se a IA está no limite ou fora, ela volta sozinha, sem abrir o app de novo, mesmo depois de reiniciar.
 * Recebe tudo de fora: `arquivo` (índice; sem ele a fila fica só na memória), `lerImagem` e o relógio.
 *
 * Índice: { fotos: [{ arq, loja, digest, em, bytes, capa, pagina, tentativas,  proxima, motivo, itens? }], esperaIa,
 *   paginas: { [loja]: { [digest]: { em, capa, itens, trecho?, saiu? } } }, capas: { [loja]: { [capa]: { inicio, validade, em } } } }
 * Lida, a foto sai do disco e os `itens` ficam no índice até `confirmar`: cair entre ler e guardar as ofertas não gasta a IA de novo.
 * `lerImagem(arq, loja, opcoes)` devolve os itens ([] = a IA leu e não há oferta) ou lança; e.codigo 'iaLimite'
 * (com e.voltaEm, se souber) para a fila inteira; qualquer outro erro conta só para aquela foto.
 * A página lida guarda as ofertas dela: enquanto o encarte valer, a leitura seguinte reconhece a página e repete as ofertas sem IA.
 * No Jornal do Brasil a página muda de altura a cada leitura: vale o `trecho` (trecho-jornal.js), não a impressão digital. Página
 * que não aparece mais inteira fica marcada `saiu`: as ofertas dela não se repetem, e o que sobrou no app é lido de novo na próxima leitura.
 */
const fs = require('node:fs');
const path = require('node:path');
const { gravarAtomico } = require('../gravacao-atomica');

const horaSp = require('../hora-sp');
const T = require('./trecho-jornal');
const { chaveDaOferta, mesmaOferta } = require('./mesma-oferta');

const DIA = 86400000, MIN = 60000;
/** Um encarte por capa, com uma validade só (Fort e Catarinão). O Jornal do Brasil emenda vários na mesma rolagem: não dá para presumir. */
const UMA_VALIDADE_POR_CAPA = new Set(['fort', 'catarinao']);
/** Uma imagem comprida, de rolagem livre: as fotos caem em alturas diferentes a cada leitura. */
const JORNAL = new Set(['brasilAtacadista']);
const LIMITES = { maxFotos: 200, maxBytes: 300 * 1024 * 1024, dias: 7, esperaLimite: 30 * MIN, falhasSeguidas: 3, tentativas: 8, reservaNa: 5, maxPaginas: 300, maxTrechos: 90 };

function criarFotosEncarte({ arquivo = null, lerImagem = null, agora = Date.now, log = () => {}, limites = {} } = {}) {
  const l = { ...LIMITES, ...limites };
  let dados = { fotos: [], esperaIa: 0, paginas: {}, capas: {} };
  if (arquivo) try { dados = { ...dados, ...JSON.parse(fs.readFileSync(arquivo, 'utf8')) }; } catch (e) { if (e.code !== 'ENOENT') log('! fotos de encarte: índice ilegível, começando outro: ' + e.message); }
  if (arquivo) dados.fotos = dados.fotos.filter((f) => f && f.arq && (f.itens || fs.existsSync(f.arq)));
  function gravar() {
    if (!arquivo) return;
    try { fs.mkdirSync(path.dirname(arquivo), { recursive: true }); gravarAtomico(arquivo, JSON.stringify(dados)); }
    catch (e) { log('! fotos de encarte: não gravei o índice: ' + e.message); }
  }
  const apagar = (f) => { try { fs.unlinkSync(f.arq); } catch { /* já não está no disco */ } };
  const tirar = (f) => { dados.fotos = dados.fotos.filter((x) => x !== f); };
  const venceEm = (f) => f.em + l.dias * DIA;

  /** Tira as vencidas e o que passar do teto (as mais antigas primeiro), avisando no log. */
  function limpar() {
    const vencidas = dados.fotos.filter((f) => !f.itens && venceEm(f) <= agora());
    for (const f of vencidas) { apagar(f); tirar(f); }
    if (vencidas.length) log(`! fotos de encarte: ${vencidas.length} venceram sem a IA ler e foram apagadas`);
    let bytes = dados.fotos.reduce((s, f) => s + (f.bytes || 0), 0), fora = 0;
    const comFoto = dados.fotos.filter((f) => !f.itens);
    while (comFoto.length > l.maxFotos || (bytes > l.maxBytes && comFoto.length > 1)) {
      const f = comFoto.shift();
      apagar(f); tirar(f); bytes -= f.bytes || 0; fora++;
    }
    if (fora) log(`! fotos de encarte: espaço cheio, ${fora} das mais antigas foram apagadas sem a IA ler`);
    return vencidas.length + fora;
  }
  /** Põe uma foto na fila. Repetir a mesma foto não duplica. */
  function guardar({ loja, arq, digest = null, capa = null, pagina = null, trecho = null }) {
    if (dados.fotos.some((f) => f.arq === arq || (digest && f.loja === loja && f.digest === digest))) return false;
    let bytes = 0;
    try { bytes = fs.statSync(arq).size; } catch { /* quem lê decide */ }
    dados.fotos.push({ arq, loja, digest, em: agora(), bytes, capa, pagina, tentativas: 0, proxima: 0, motivo: null, ...(trecho ? { trecho } : {}) });
    limpar();
    gravar();
    return true;
  }
  const pendente = (loja, digest) => dados.fotos.some((f) => f.loja === loja && f.digest === digest);
  const pendentes = (loja) => dados.fotos.filter((f) => !f.itens && (!loja || f.loja === loja)).length;
  const naVez = (f, t) => !f.itens && !(f.proxima > t) && f.tentativas < l.tentativas;
  /** Lojas com foto que já pode ser tentada agora. */
  const lojasParaLer = () => [...new Set(dados.fotos.filter((f) => f.itens || (lerImagem && !(dados.esperaIa > agora()) && naVez(f, agora()))).map((f) => f.loja))];

  // ---------- páginas já lidas e validade do encarte ----------
  const periodoDa = (loja, capa) => {
    const p = capa && dados.capas[loja]?.[capa];
    return p ? { ...(p.inicio ? { inicio: p.inicio } : {}), validade: p.validade } : null;
  };
  /** Guarda a validade lida na página. Data vencida ou a mais de 60 dias é erro de leitura: não vale. */
  function aprenderValidade(f) {
    const { inicio, validade } = f.itens.find((i) => i.validade) || {};
    f.itens = f.itens.map(({ inicio: _i, validade: _v, ...i }) => i); // a validade é da capa, não de cada item
    const hoje = horaSp.dia(agora());
    if (!f.capa || !UMA_VALIDADE_POR_CAPA.has(f.loja) || !validade || validade < hoje || validade > horaSp.somarDias(hoje, 60)) return;
    (dados.capas[f.loja] = dados.capas[f.loja] || {})[f.capa] = { ...(inicio ? { inicio } : {}), validade, em: agora() };
  }
  const comPeriodo = (loja, capa, itens) => { const p = periodoDa(loja, capa); return p ? itens.map((i) => ({ ...i, ...p })) : itens; };
  /** A página já foi lida e ainda vale: até o último dia do encarte ou, sem validade conhecida, por 7 dias. */
  function valePagina(loja, digest) {
    const p = dados.paginas[loja]?.[digest];
    if (!p || p.saiu) return false;
    const periodo = periodoDa(loja, p.capa);
    return periodo ? periodo.validade >= horaSp.dia(agora()) : agora() - p.em < l.dias * DIA;
  }
  const ofertasDaPagina = (loja, digest) => (valePagina(loja, digest) ? comPeriodo(loja, dados.paginas[loja][digest].capa, dados.paginas[loja][digest].itens) : []);
  function podarPaginas(loja) {
    const vivas = Object.entries(dados.paginas[loja] || {}).filter(([d, p]) => valePagina(loja, d) || (p.saiu && agora() - p.em < l.dias * DIA)).sort((a, b) => b[1].em - a[1].em).slice(0, l.maxPaginas);
    dados.paginas[loja] = Object.fromEntries(vivas);
    const usadas = new Set([...vivas.map(([, p]) => p.capa), ...dados.fotos.map((f) => f.capa)]);
    for (const c of Object.keys(dados.capas[loja] || {})) if (!usadas.has(c)) delete dados.capas[loja][c];
  }

  // ---------- Jornal: o mesmo trecho em outra altura ----------
  /**
   * Acompanha uma leitura do Jornal, foto a foto. Null se a loja não tem Jornal. `olhar(foto, digest)` compara com tudo o que já foi
   * lido ou espera a IA e devolve null (não deu para comparar: vale a impressão digital) ou
   *   { foto, trecho, esperando, saltou }: `foto` é o PNG que falta ler (só a parte nova, com folga) ou null se não há nada novo;
   *   `saltou`: a rolagem andou demais e uma oferta pode ter ficado cortada entre a foto anterior e esta.
   * `fechar(chegouAoFim)` devolve as páginas já lidas que continuam inteiras no Jornal.
   */
  function abrirJornal(loja) {
    if (!JORNAL.has(loja)) return null;
    const conhecidas = [];
    const conhecer = (digest, trecho, lida) => { const a = trecho && T.abrirAssinatura(trecho); if (a) conhecidas.push({ digest, lida, vistos: [], ...a }); };
    const porData = (a, b) => b[1].em - a[1].em;
    for (const [d, p] of Object.entries(dados.paginas[loja] || {}).filter(([d]) => valePagina(loja, d)).sort(porData).slice(0, l.maxTrechos)) conhecer(d, p.trecho, true);
    for (const f of dados.fotos) if (f.loja === loja) conhecer(f.digest, f.trecho, false);
    let anterior = null;
    function olhar(buf, digest) {
      const img = T.abrirPng(buf);
      if (!img) return null;
      const medida = T.medir(img), busca = T.prepararBusca(medida), alt = medida.alt, iguais = [], fontes = [];
      for (const c of conhecidas) {
        const achados = T.trechosIguais(busca, c);
        if (!achados.length) continue;
        iguais.push(...achados); fontes.push(c);
        for (const t of achados) c.vistos.push([t.deLa, t.ateLa]);
      }
      const saltou = !!anterior && !T.trechosIguais(busca, anterior).some((t) => t.ate - t.de >= T.OFERTA && t.ateLa >= (anterior.n - 3) * T.FAIXA);
      const inteira = T.assinar(medida, 0, alt);
      anterior = T.abrirAssinatura(inteira);
      const nova = T.parteNova(alt, iguais);
      if (!nova) return { foto: null, trecho: null, saltou, esperando: fontes.some((c) => !c.lida && !c.desta) };
      // parte nova grande: vai a foto inteira
      const cortar = nova.ate - nova.de <= alt * 2 / 3;
      const trecho = cortar ? T.assinar(medida, nova.de, nova.ate) : inteira;
      conhecer(digest, trecho, false);
      conhecidas.at(-1).desta = true;
      return { foto: cortar ? T.recortar(img, nova.de, nova.ate) : buf, trecho, saltou, esperando: false };
    }
    function fechar(chegouAoFim) {
      const lidas = conhecidas.filter((c) => c.lida), inteiras = lidas.filter((c) => T.vistaInteira(c, c.vistos));
      const sairam = chegouAoFim ? lidas.filter((c) => !inteiras.includes(c)) : [];
      for (const c of sairam) { const p = dados.paginas[loja]?.[c.digest]; if (p) { p.saiu = true; delete p.trecho; } }
      if (sairam.length) { log(`apps: ${loja}: ${sairam.length} páginas já lidas do Jornal mudaram ou saíram`); gravar(); }
      return inteiras.map((c) => c.digest);
    }
    return { olhar, fechar };
  }
  /** A IA escreve a mesma oferta de jeitos diferentes: vale o nome que já foi usado para ela neste Jornal. */
  function usarNomeConhecido(f) {
    if (!JORNAL.has(f.loja)) return;
    const jaEscritas = [...Object.values(dados.paginas[f.loja] || {}), ...dados.fotos.filter((x) => x !== f && x.loja === f.loja && x.itens)].flatMap((p) => p.itens).map(chaveDaOferta);
    f.itens = f.itens.map((i) => {
      const c = chaveDaOferta(i), igual = jaEscritas.find((x) => mesmaOferta(x, c));
      if (igual) return { ...i, produto: igual.produto };
      jaEscritas.push(c);
      return i;
    });
  }
  /** As fotos do Jornal se sobrepõem: a oferta que saiu inteira em duas é entregue uma vez. */
  function semRepetir(loja, lidas) {
    if (!JORNAL.has(loja)) return lidas;
    const vistas = new Set();
    return lidas.map((f) => ({ ...f, itens: f.itens.filter((i) => { const k = i.produto + '|' + i.preco; return !vistas.has(k) && vistas.add(k); }) }));
  }

  let vez = Promise.resolve();
  /** Lê as fotos da loja que estão na vez. Uma leitura de cada vez. Devolve as lidas ainda não confirmadas: [{ digest, capa, itens }]. */
  function ler(loja) {
    const p = vez.then(() => lerAgora(loja));
    vez = p.catch(() => {});
    return p;
  }
  async function lerAgora(loja) {
    const lidas = () => semRepetir(loja, dados.fotos.filter((f) => f.loja === loja && f.itens).map(({ arq, digest, capa, itens }) => ({ arq, digest, capa, itens: comPeriodo(loja, capa, itens) })));
    if (limpar()) gravar();
    if (!lerImagem || dados.esperaIa > agora()) return lidas();
    let seguidas = 0;
    for (const f of dados.fotos.filter((x) => x.loja === loja && naVez(x, agora()))) {
      try {
        // nas últimas chances vale também o OCR do próprio celular, que é pior mas não depende da IA
        const periodo = periodoDa(loja, f.capa);
        f.itens = (await lerImagem(f.arq, loja, { soIa: f.tentativas < l.reservaNa, ...(periodo ? { periodo } : { lerValidade: UMA_VALIDADE_POR_CAPA.has(loja) }) })) || [];
        aprenderValidade(f);
        usarNomeConhecido(f);
        seguidas = 0;
        dados.esperaIa = 0;
        f.bytes = 0;
        gravar(); apagar(f);
      } catch (e) {
        log(`! apps: encarte ${loja}: ${e.message}${e.codigo === 'iaLimite' ? ' (IA no limite)' : ''}; a foto fica guardada`);
        f.motivo = e.codigo || 'iaFora';
        if (e.codigo === 'iaLimite') { // não gasta tentativa: a foto não tem culpa
          dados.esperaIa = Math.max(Number(e.voltaEm) || 0, agora() + l.esperaLimite);
          gravar(); break;
        }
        f.tentativas++;
        f.proxima = agora() + Math.min(12 * 60 * MIN, l.esperaLimite * 2 ** (f.tentativas - 1));
        const parar = ++seguidas >= l.falhasSeguidas;
        if (parar) dados.esperaIa = agora() + l.esperaLimite;
        gravar();
        if (parar) break;
      }
    }
    return lidas();
  }
  /** As ofertas destas fotos já estão guardadas: saem do índice. */
  function confirmar(lidas) {
    if (!lidas.length) return;
    const arqs = new Set(lidas.map((f) => f.arq)), lojas = new Set();
    for (const f of dados.fotos) if (f.itens && f.digest && arqs.has(f.arq)) {
      (dados.paginas[f.loja] = dados.paginas[f.loja] || {})[f.digest] = { em: agora(), capa: f.capa, itens: f.itens, ...(f.trecho ? { trecho: f.trecho } : {}) };
      lojas.add(f.loja);
    }
    dados.fotos = dados.fotos.filter((f) => !f.itens || !arqs.has(f.arq));
    lojas.forEach(podarPaginas);
    gravar();
  }
  /** Ao ligar: `entregueEm(loja, digest)` diz quando as ofertas da página saíram. O que já saiu não é entregue de novo. */
  const confirmarEntregues = (entregueEm) => confirmar(dados.fotos.filter((f) => f.itens && f.digest && entregueEm(f.loja, f.digest) >= f.em));
  const resumo = () => ({ fotos: pendentes(), bytes: dados.fotos.reduce((s, f) => s + (f.bytes || 0), 0), esperaIa: dados.esperaIa > agora() ? dados.esperaIa : 0 });
  return { guardar, pendente, pendentes, lojasParaLer, ler, confirmar, confirmarEntregues, valePagina, ofertasDaPagina, abrirJornal, limpar, resumo };
}
module.exports = { criarFotosEncarte, LIMITES };
