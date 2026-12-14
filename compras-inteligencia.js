'use strict';
// P2 C03–C08/C15: comparador ligado às ofertas do orquestrador. Não presume equivalência
// a partir de uma busca vaga; custos incompletos nunca se tornam preços finais.
const { normalizarOferta, lerQuantidade, gtinValido } = require('./compras-normalizacao');
const { custoEfetivo, compativel } = require('./compras-comparacao');
const norm = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const centavos = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
function avaliar(termo, ofertas, { livre = null, leituraSaldo = null } = {}) {
  const q = lerQuantidade(termo), ref = { titulo: termo, ...q };
  const resultados = [], excluidas = [];
  for (const o of ofertas || []) {
    const n = normalizarOferta({ ...o, titulo:o.nome || o.titulo, link:o.url || o.link, lidoEm:o.leitura, frete:o.frete });
    const compat = compativel(ref, n);
    if (o.disponivel === false || !compat.compativel || !n.preco) {
      excluidas.push({ id:o.id, motivo:o.disponivel === false ? 'indisponível' : !n.preco ? 'preço desconhecido' : compat.motivos.join('; ') }); continue;
    }
    // Título igual é indício, não prova de variante; GTIN só é exato se o termo inteiro é o código.
    const exata = gtinValido(termo) && String(termo).trim() === n.gtin;
    const custo = custoEfetivo({ ...n, taxas:centavos(o.taxas) });
    resultados.push({ id:o.id, tipo:exata?'exata':'a_verificar', custo, precoUnitario:n.precoUnitario,
      leitura:o.leitura ?? null, disponivel:o.disponivel ?? null, fonte:o.fonte || 'monitoramento' });
  }
  resultados.sort((a,b) => Number(b.tipo==='exata')-Number(a.tipo==='exata') || Number(b.custo.completo)-Number(a.custo.completo) || a.custo.total-b.custo.total);
  const primeira = resultados.find(o=>o.tipo==='exata'&&o.custo.completo&&o.disponivel===true) || null;
  return { resultados, excluidas, recomendacao:primeira?.id ?? null,
    orcamento:{ disponivel:centavos(livre), leitura:leituraSaldo, impacto:primeira&&centavos(livre)!==null?livre-primeira.custo.total:null },
    nota:'Custos parciais não são totais de checkout; correspondências sem GTIN confirmado exigem conferência. Cupons e cashback só após confirmação.' };
}
function registrarPrecos(anterior, ofertas, agora) {
  const itens = Array.isArray(anterior) ? anterior.filter(x=>x && typeof x.chave==='string' && Number.isSafeInteger(x.preco) && Number.isFinite(x.em) && x.em>=agora-90*86400000) : [];
  const proximos = [...itens];
  for (const o of ofertas || []) {
    // Não armazena termo, conta, vendedor ou URL com rastreamento: somente identidade do anúncio.
    if (!o?.idExterno?.id || !['amazon','shopee','mercadoLivre'].includes(o.loja) || centavos(o.preco)===null || o.preco===0) continue;
    const chave = o.loja+':'+o.idExterno.id;
    const ultimo = proximos.findLast(x=>x.chave===chave);
    if (ultimo?.preco===o.preco && agora-ultimo.em<86400000) continue;
    proximos.push({ chave, preco:o.preco, em:agora });
  }
  return proximos.slice(-1000);
}
function historico(anterior, oferta) {
  const chave=oferta?.idExterno?.id ? oferta.loja+':'+oferta.idExterno.id:null;
  return chave?(anterior||[]).filter(o=>o.chave===chave).slice(-30).map(({preco,em})=>({preco,em})):[];
}
module.exports={avaliar,registrarPrecos,historico};
