'use strict';

// P2 C01/C02: busca explicitamente solicitada. Sem checkout, sem gravação de cookies,
// sem usar a sessão WhatsApp. Ofertas transitórias são isoladas por origem.
const { createHash } = require('node:crypto');
const { idExterno } = require('./compras-normalizacao');
const LOJAS = ['mercadoLivre', 'amazon', 'shopee'];
// Shopee desligada por enquanto (pedido do dono, 15/12): a pesquisa de rotina não abre mais aba dela no notebook. Só uma consulta explícita pede a Shopee.
const LOJAS_PADRAO = ['mercadoLivre', 'amazon'];
const VALIDADE = 10 * 60000;
const LIMITE_ORIGENS = 20;
const LIMITE_OFERTAS = 10;
const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 24);
const limpar = v => String(v ?? '').replace(/[\u0000-\u001f*_~\x60]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

function ofertaDaLoja(loja, o, termo, em, lote) {
  if (!o || o.loja !== loja || !Number.isSafeInteger(o.preco) || o.preco <= 0) return null;
  let u;
  try { u = new URL(o.link); } catch { return null; }
  const id = idExterno(u.href);
  if (!id || id.loja !== loja || u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const url = u.origin + u.pathname;
  const nome = limpar(o.titulo);
  if (!nome) return null;
  return { id: hash([lote, loja, url, o.preco, o.vendedor ?? null,o.variante??null]), loja, url, nome, referencia: termo,
    preco: o.preco, leitura: em, fonte: 'navegador', similar: true, correspondencia: 'a verificar',
    unidade: o.base || null, unitario: Number.isSafeInteger(o.precoUnitario) ? o.precoUnitario : null,
    quantidade: Number.isFinite(o.quantidade) && o.quantidade > 0 ? o.quantidade : null,
    variante: limpar(o.variante) || null, vendedor: limpar(o.vendedor) || null, marca: limpar(o.marca) || null, gtin: o.gtin || null,
    frete: Number.isSafeInteger(o.frete) && o.frete >= 0 ? o.frete : null, taxas: null, disponivel: o.disponivel ?? null,
    entrega: limpar(o.entrega) || null, freteCondicao: limpar(o.freteCondicao) || null,
    idExterno: id, podeConferir: false };
}

const paraComparar = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/(\d)\s+(g|kg|mg|ml|l|un)\b/g, '$1$2');
/** "1kg" também vale para "1,033 kg" (Heinz) e "980g": mesma grandeza, até 8% de diferença; "743g" ou "500g" não valem. */
function medidaConfere(p, nome) {
  const pedida = p.match(/^(\d+(?:[.,]\d+)?)(kg|g|ml|l)$/);
  if (!pedida) return false;
  const base = (v, u) => Number(String(v).replace(',', '.')) * (u === 'kg' || u === 'l' ? 1000 : 1);
  const grandeza = (u) => (u === 'kg' || u === 'g' ? 'm' : 'v');
  const alvo = base(pedida[1], pedida[2]);
  for (const m of nome.matchAll(/(\d+(?:[.,]\d+)?)(kg|g|ml|l)\b/g)) {
    if (grandeza(m[2]) !== grandeza(pedida[2])) continue;
    const v = base(m[1], m[2]);
    if (alvo > 0 && Math.abs(v - alvo) / alvo <= 0.08) return true;
  }
  return false;
}
function soDoItem(ofertas, termo) {
  const palavras = paraComparar(termo).split(/[^a-z0-9,.]+/).filter((p) => p.length > 1 && !['de', 'da', 'do', 'com', 'para', 'em'].includes(p));
  const certas = ofertas.filter((o) => { const nome = paraComparar(o.nome); return palavras.every((p) => /\d/.test(p) ? (new RegExp('(^|[^0-9,.])' + p.replace(/[.]/g, '\\.') + '(?![a-z0-9])').test(nome) || medidaConfere(p, nome)) : nome.includes(p)); });
  const t = paraComparar(termo);
  return certas.filter((o) => /lou[cç]a/.test(paraComparar(o.nome)) ? /lou[cç]a/.test(t) : true);
}
function doItem(ofertas, termo) { const c = soDoItem(ofertas, termo); return c.length ? c : ofertas; }

function criarPesquisaLojas({ navegador, agora = Date.now, prazoMs = 120000 }) {
  const cache = new Map(), emCurso = new Map();
  let seq = 0;
  function vigentes(origem) {
    const r = cache.get(origem);
    if (!r || r.expira <= agora()) { cache.delete(origem); return []; }
    return r.ofertas.map(o => ({ ...o, idExterno: { ...o.idExterno } }));
  }
  async function pesquisar(termo, origem, lojas = LOJAS_PADRAO, opcoes = {}) {
    const q = limpar(termo);
    if (q.length < 2 || typeof origem !== 'string' || !origem.trim()) return { termo: q, ofertas: [], lojas: [], motivo: 'Consulta ou origem inválida.' };
    const selecionadas = [...new Set(Array.isArray(lojas) ? lojas : [])].filter(l => LOJAS.includes(l));
    if (!navegador) return { termo: q, ofertas: [], lojas: selecionadas.map(loja => ({ loja, situacao: 'indisponivel' })) };
    if (emCurso.has(origem) || emCurso.size >= 3) return { termo: q, ofertas: [], lojas: [], motivo: 'Há uma pesquisa em andamento. Tente novamente após a resposta.' };
    const lote = hash([origem, agora(), ++seq]);
    emCurso.set(origem, lote);
    cache.delete(origem);
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), prazoMs);
    try {
      const ofertas = [], situacoes = [];
      for (const loja of selecionadas) {
        if (controle.signal.aborted) { situacoes.push({ loja, situacao: 'prazo_excedido' }); continue; }
        let aoAbortar;
        try {
          const prazo = new Promise((_, rejeitar) => { aoAbortar = () => rejeitar(new Error('prazo')); controle.signal.addEventListener('abort', aoAbortar, { once:true }); });
          const r = await Promise.race([Promise.resolve().then(() => navegador.pesquisar(loja, q, { sinal: controle.signal })), prazo]);
          if (r?.bloqueio) {
            const tipo = ['login','mfa','captcha'].includes(r.bloqueio.tipo) ? r.bloqueio.tipo : 'outro';
            situacoes.push({ loja, situacao: 'bloqueio', motivo: tipo });
            continue;
          }
          const em = agora(), vistas = new Set(), daLoja = [];
          for (const bruta of (Array.isArray(r?.ofertas) ? r.ofertas : []).slice(0,40)) {
            const o = ofertaDaLoja(loja, bruta, q, em, lote);
            if (!o) continue;
            const identidade=JSON.stringify([o.url,o.vendedor,o.variante,o.preco]);
            if(vistas.has(identidade))continue;
            vistas.add(identidade); daLoja.push(o);
          }
          const escolhidas = (opcoes && opcoes.semFiltro ? daLoja : doItem(daLoja, q)).slice(0, LIMITE_OFERTAS);
          ofertas.push(...escolhidas);
          situacoes.push({ loja, situacao: escolhidas.length ? 'consultada' : 'sem_resultado', quantidade: escolhidas.length });
        } catch { situacoes.push({ loja, situacao: controle.signal.aborted ? 'prazo_excedido' : 'indisponivel' }); }
        finally { controle.signal.removeEventListener('abort', aoAbortar); }
      }
      if (cache.size >= LIMITE_ORIGENS) cache.delete(cache.keys().next().value);
      cache.set(origem, { expira: agora() + VALIDADE, ofertas });
      return { termo: q, ofertas: vigentes(origem), lojas: situacoes };
    } finally { clearTimeout(timer); emCurso.delete(origem); }
  }
  async function conferirOferta(origem,id){
    const registro=cache.get(origem);
    const anterior=vigentes(origem).find(o=>o.id===id);
    if(!anterior||!navegador?.lerAnuncio||emCurso.has(origem)||emCurso.size>=3)return {ok:false,texto:'Oferta indisponível. Pesquise novamente.'};
    emCurso.set(origem,'conferencia:'+id);
    try{
      const r=await navegador.lerAnuncio(anterior.loja,anterior.url),a=r?.anuncio;
      if(cache.get(origem)!==registro||registro.expira<=agora())return {ok:false,texto:'A pesquisa venceu ou mudou.'};
      if(!a||a.disponivel!==true||!a.vendedor||!a.variante||!Number.isSafeInteger(a.preco)||a.preco<=0||a.idExterno?.id!==anterior.idExterno.id||a.loja!==anterior.loja)return {ok:false,texto:'Vendedor, variante, disponibilidade ou preço não confirmados.'};
      const identidade=hash([id,a.preco,a.vendedor,a.variante]);
      const oferta={...anterior,id:identidade,preco:a.preco,leitura:agora(),vendedor:a.vendedor,variante:a.variante,disponivel:true,gtin:a.gtin||anterior.gtin,frete:null,unitario:a.precoUnitario??null};
      registro.ofertas=registro.ofertas.filter(o=>o.id!==id&&o.id!==identidade).concat(oferta);
      return {ok:true,oferta,texto:'Oferta atualizada. Confira vendedor, variante e preço antes de selecioná-la.'};
    }catch{return {ok:false,texto:'Não consegui conferir o anúncio.'};}
    finally{emCurso.delete(origem);}
  }
  return { pesquisar, vigentes, conferirOferta };
}
module.exports = { criarPesquisaLojas, ofertaDaLoja, soDoItem };
