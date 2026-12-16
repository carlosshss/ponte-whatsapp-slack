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
  const itens = Array.isArray(anterior) ? anterior.filter(x=>x && typeof x.chave==='string' && Number.isSafeInteger(x.preco) && Number.isFinite(x.em) && x.em>=agora-90*86400000 && x.em<=agora) : [];
  const proximos = [...itens];
  for (const o of ofertas || []) {
    // Não armazena termo, conta, vendedor ou URL com rastreamento: somente identidade do anúncio.
    if (!o?.idExterno?.id || !['amazon','shopee','mercadoLivre'].includes(o.loja) || centavos(o.preco)===null || o.preco===0) continue;
    const chave = o.loja+':'+o.idExterno.id;
    const em=Number.isFinite(o.leitura)&&o.leitura<=agora?o.leitura:agora;
    if(em<agora-90*86400000)continue;
    const ultimo=proximos.filter(x=>x.chave===chave).sort((a,b)=>b.em-a.em)[0];
    if(ultimo&&em<=ultimo.em)continue;
    if (ultimo?.preco===o.preco && em-ultimo.em<86400000) continue;
    proximos.push({ chave, preco:o.preco, em });
  }
  return proximos.slice(-1000);
}
function historico(anterior, oferta) {
  const chave=oferta?.idExterno?.id ? oferta.loja+':'+oferta.idExterno.id:null;
  return chave?(Array.isArray(anterior)?anterior:[]).filter(o=>o.chave===chave).slice(-30).map(({preco,em})=>({preco,em})):[];
}
// Estimativa de compras individuais: não simula desconto de frete de carrinho agrupado.
function otimizar(itens, ofertas, agora=Date.now()){
  const escolhas=[], faltam=[];
  for(const i of itens||[]){
    const ref=i.oferta;
    const equivalentes=(ofertas||[]).filter(o=>{
      if(!ref||!o||o.disponivel!==true||!Number.isFinite(o.leitura)||o.leitura>agora||agora-o.leitura>86400000)return false;
      return o.id===ref.id || (gtinValido(ref.gtin)&&ref.gtin===o.gtin&&compativel({titulo:ref.nome,base:ref.unidade,quantidade:ref.quantidade},{titulo:o.nome,base:o.unidade,quantidade:o.quantidade}).compativel);
    });
    if(ref&&ref.disponivel===true&&Number.isFinite(ref.leitura)&&ref.leitura<=agora&&agora-ref.leitura<=86400000&&!equivalentes.some(o=>o.id===ref.id))equivalentes.push(ref);
    const candidatos=equivalentes.flatMap(o=>{
      // Multiplicação de frete por unidade é apenas uma estimativa de envios individuais.
      // Sem frete cotado a oferta ainda serve para comparar preço; só fica marcada como parcial.
      const custo=custoEfetivo(o);
      if(!Number.isSafeInteger(custo.total)||!Number.isInteger(i.qtd)||i.qtd<1||!Number.isSafeInteger(custo.total*i.qtd))return [];
      return [{id:i.id,oferta:o.id,loja:o.loja,total:custo.total*i.qtd,qtd:i.qtd,parcial:!custo.completo}];
    }).sort((a,b)=>a.total-b.total);
    if(candidatos.length)escolhas.push(candidatos[0]);else faltam.push(i.id);
  }
  const total=escolhas.reduce((s,x)=>s+x.total,0);
  const parcial=escolhas.some((x)=>x.parcial);
  // Regra do projeto: sem frete (ou sem todos os itens) NÃO se anuncia "melhor custo"/total.
  // O que dá para fazer é comparar preço, marcando que o valor não é de checkout.
  return {escolhas,faltam,parcial,somaComparacao:(!escolhas.length||!Number.isSafeInteger(total))?null:total,
    totalEstimado:faltam.length||parcial||!escolhas.length||!Number.isSafeInteger(total)?null:total,
    nota:parcial||faltam.length
      ? 'Comparação de preço SEM frete em algumas ofertas e/ou sem todos os itens: não é valor de checkout nem melhor custo confirmado.'
      : 'Estimativa por envios individuais com custos informados; não comprova frete combinado, estoque para toda a quantidade, nem valor final.'};
}
// Compara alternativas já cotadas para o mesmo conjunto de itens e destino.
// O total a pagar exclui cashback futuro; valores incompletos não elegem vencedor.
function compararCestas(cestas,{escopo,agora=Date.now(),validadeMs=15*60000}={}){
  if(typeof escopo!=='string'||!escopo||!Array.isArray(cestas)||cestas.length>100)return {alternativas:[],melhor:null};
  const alternativas=cestas.filter(c=>c&&typeof c.id==='string'&&c.escopo===escopo).map(c=>{
    const r=c.resumo||{};
    const atual=Number.isFinite(c.em)&&c.em<=agora&&agora-c.em<=validadeMs;
    const valores=['subtotal','frete','taxas','desconto','total'];
    const numerico=valores.every(k=>centavos(r[k])!==null);
    const soma=numerico?r.subtotal+r.frete+r.taxas-r.desconto:null;
    const completo=atual&&c.homologado===true&&r.conciliado===true&&numerico&&Number.isSafeInteger(soma)&&soma>=0&&soma===r.total;
    return {id:c.id,loja:c.loja,atual,completo,totalAPagar:completo?r.total:null,
      cashback:completo&&centavos(r.cashback)!==null&&r.cashback<=r.total?r.cashback:null,
      subtotal:centavos(r.subtotal),motivo:completo?null:!atual?'cotacao_expirada':'condicoes_nao_confirmadas'};
  }).sort((a,b)=>Number(b.completo)-Number(a.completo)||(a.totalAPagar??Infinity)-(b.totalAPagar??Infinity));
  return {alternativas,melhor:alternativas.find(c=>c.completo)?.id??null,
    nota:'Somente cotações completas e atuais da mesma cesta/destino; cashback não reduz o pagamento.'};
}
module.exports={avaliar,registrarPrecos,historico,otimizar,compararCestas};
