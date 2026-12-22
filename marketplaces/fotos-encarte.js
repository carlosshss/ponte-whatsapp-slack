'use strict';
/**
 * Fila das fotos de encarte que esperam a IA. A foto entra na fila na hora em que é tirada e só sai do disco depois de
 * lida ou vencida: se a IA está no limite ou fora, ela volta sozinha, sem abrir o app de novo, mesmo depois de reiniciar.
 * Recebe tudo de fora: `arquivo` (índice; sem ele a fila fica só na memória), `lerImagem` e o relógio.
 *
 * Índice: { fotos: [{ arq, loja, digest, em, bytes, capa, pagina, tentativas,  proxima, motivo, itens? }], esperaIa }
 * Lida, a foto sai do disco e os `itens` ficam no índice até `confirmar`: cair entre ler e guardar as ofertas não gasta a IA de novo.
 * `lerImagem(arq, loja, opcoes)` devolve os itens ([] = a IA leu e não há oferta) ou lança; e.codigo 'iaLimite'
 * (com e.voltaEm, se souber) para a fila inteira; qualquer outro erro conta só para aquela foto.
 */
const fs = require('node:fs');
const path = require('node:path');
const { gravarAtomico } = require('../gravacao-atomica');

const DIA = 86400000, MIN = 60000;
const LIMITES = { maxFotos: 200, maxBytes: 300 * 1024 * 1024, dias: 7, esperaLimite: 30 * MIN, falhasSeguidas: 3, tentativas: 8, reservaNa: 5 };

function criarFotosEncarte({ arquivo = null, lerImagem = null, agora = Date.now, log = () => {}, limites = {} } = {}) {
  const l = { ...LIMITES, ...limites };
  let dados = { fotos: [], esperaIa: 0 };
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
  function guardar({ loja, arq, digest = null, capa = null, pagina = null }) {
    if (dados.fotos.some((f) => f.arq === arq || (digest && f.loja === loja && f.digest === digest))) return false;
    let bytes = 0;
    try { bytes = fs.statSync(arq).size; } catch { /* quem lê decide */ }
    dados.fotos.push({ arq, loja, digest, em: agora(), bytes, capa, pagina, tentativas: 0, proxima: 0, motivo: null });
    limpar();
    gravar();
    return true;
  }
  const pendente = (loja, digest) => dados.fotos.some((f) => f.loja === loja && f.digest === digest);
  const pendentes = (loja) => dados.fotos.filter((f) => !f.itens && (!loja || f.loja === loja)).length;
  const naVez = (f, t) => !f.itens && !(f.proxima > t) && f.tentativas < l.tentativas;
  /** Lojas com foto que já pode ser tentada agora. */
  const lojasParaLer = () => [...new Set(dados.fotos.filter((f) => f.itens || (lerImagem && !(dados.esperaIa > agora()) && naVez(f, agora()))).map((f) => f.loja))];

  let vez = Promise.resolve();
  /** Lê as fotos da loja que estão na vez. Uma leitura de cada vez. Devolve as lidas ainda não confirmadas: [{ digest, capa, itens }]. */
  function ler(loja) {
    const p = vez.then(() => lerAgora(loja));
    vez = p.catch(() => {});
    return p;
  }
  async function lerAgora(loja) {
    const lidas = () => dados.fotos.filter((f) => f.loja === loja && f.itens).map(({ arq, digest, capa, itens }) => ({ arq, digest, capa, itens }));
    if (limpar()) gravar();
    if (!lerImagem || dados.esperaIa > agora()) return lidas();
    let seguidas = 0;
    for (const f of dados.fotos.filter((x) => x.loja === loja && naVez(x, agora()))) {
      try {
        // nas últimas chances vale também o OCR do próprio celular, que é pior mas não depende da IA
        f.itens = (await lerImagem(f.arq, loja, { soIa: f.tentativas < l.reservaNa })) || [];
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
    const arqs = new Set(lidas.map((f) => f.arq));
    dados.fotos = dados.fotos.filter((f) => !f.itens || !arqs.has(f.arq));
    gravar();
  }
  const resumo = () => ({ fotos: pendentes(), bytes: dados.fotos.reduce((s, f) => s + (f.bytes || 0), 0), esperaIa: dados.esperaIa > agora() ? dados.esperaIa : 0 });
  return { guardar, pendente, pendentes, lojasParaLer, ler, confirmar, limpar, resumo };
}
module.exports = { criarFotosEncarte, LIMITES };
