'use strict';
/**
 * M18/C17: sugestões que a Ponte faz sozinha, sempre com motivo, dados e próxima ação, e sempre só para conferir:
 * nada aqui baixa conta, cancela, compra ou reclassifica por inferência. Desligado por padrão (opção `alertasProativos`).
 */
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const DIA = 86400000;
const emDias = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DIA);
const centavos = (v) => Math.round(Number(v) * 100);
const nomeDe = (g) => String(g.estab || g.desc || '').replace(/\s+/g, ' ').trim().slice(0, 60);
const chaveNome = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function porEstabelecimento(gastos) {
  const m = new Map();
  for (const g of gastos) {
    if (!g?.banco || !(g.valor > 0) || !Number.isFinite(g.valor) || !/^\d{4}-\d{2}-\d{2}$/.test(g.dia || '')) continue;
    const nome = nomeDe(g);
    if (!nome) continue;
    const k = chaveNome(nome);
    if (!m.has(k)) m.set(k, { nome, itens: [] });
    m.get(k).itens.push({ id: g.id, idFonte:g.pluggyId||g.id, dia: g.dia, c: centavos(g.valor) });
  }
  return m;
}

/** Mesma cobrança, valor quase igual, a cada ~30 dias, em pelo menos 3 meses seguidos: parece assinatura. */
function assinaturas(gastos, hoje = new Date().toISOString().slice(0, 10)) {
  const saida = [];
  for (const { nome, itens } of porEstabelecimento(gastos).values()) {
    const ordenados = itens.sort((a, b) => a.dia.localeCompare(b.dia));
    const ultimos = ordenados.slice(-4);
    if (ultimos.length < 3) continue;
    const intervalos = ultimos.slice(1).map((x, i) => emDias(ultimos[i].dia, x.dia));
    const mensal = intervalos.every((d) => d >= 26 && d <= 35);
    const medio = ultimos.reduce((s, x) => s + x.c, 0) / ultimos.length;
    const estavel = ultimos.every((x) => Math.abs(x.c - medio) <= Math.max(200, medio * 0.05));
    if (!mensal || !estavel || (emDias(ultimos.at(-1).dia, hoje) > 45 || emDias(ultimos.at(-1).dia, hoje) < 0)) continue;
    const valor = Math.round(medio);
    saida.push({
      icone: '🔁', titulo: 'Cobrança que parece assinatura: ' + nome,
      texto: `${brl(valor)} por mês em ${ultimos.length} meses seguidos (última em ${ultimos.at(-1).dia.split('-').reverse().join('/')}). Se não usa mais, vale cancelar na própria empresa.`,
      motivo: 'mesmo estabelecimento, valor quase igual e intervalo de cerca de 30 dias',
      dados: { estabelecimento: nome, valorMensal: valor, ocorrencias: ultimos.length, porAno: valor * 12 },
      acoes: ultimos.slice(-2).map((x) => ({ rotulo: 'Ver gasto ' + x.id, aba: 'dinheiro', destino: 'dinheiro/gastos/' + x.id })),
    });
  }
  return saida.sort((a, b) => b.dados.valorMensal - a.dados.valorMensal).slice(0, 5);
}

/** Gasto de hoje muito acima do que o mesmo estabelecimento costuma custar. Só avisa; não muda nada. */
function anomalias(gastos, hoje = new Date().toISOString().slice(0, 10)) {
  const saida = [];
  for (const { nome, itens } of porEstabelecimento(gastos).values()) {
    const recentes = itens.filter((x) => x.dia === hoje || emDias(x.dia, hoje) === 1);
    const antes = itens.filter((x) => emDias(x.dia, hoje) > 1 && emDias(x.dia, hoje) <= 180).map((x) => x.c).sort((a, b) => a - b);
    if (!recentes.length || antes.length < 4) continue;
    const mediana = antes[Math.floor(antes.length / 2)];
    for (const r of recentes) {
      if (r.c >= 10000 && r.c > mediana * 3) {
        saida.push({
          icone: '⚠️', titulo: 'Gasto bem acima do normal: ' + nome,
          texto: `${brl(r.c)} em ${r.dia.split('-').reverse().join('/')}. O comum nesse lugar é cerca de ${brl(mediana)}. Pode ser compra grande ou cobrança errada.`,
          motivo: 'mais de 3 vezes a mediana dos últimos 6 meses no mesmo estabelecimento',
          dados: { estabelecimento: nome, valor: r.c, mediana, historico: antes.length },
          acoes: [{ rotulo: 'Ver gasto ' + r.id, aba: 'dinheiro', destino: 'dinheiro/gastos/' + r.id }],
        });
      }
    }
  }
  return saida.slice(0, 3);
}

/** Devolução pedida e reembolso sem aparecer depois de `dias`. */
function reembolsosParados(pedidos, agora = Date.now(), dias = 10) {
  const saida = [];
  for (const p of pedidos || []) {
    for (const r of p.registros || []) {
      if (r.situacao !== 'devolucao_pendente') continue;
      const desde = r.atualizadoEm || r.em;
      if (!Number.isFinite(desde) || agora - desde < dias * DIA) continue;
      const parados = Math.floor((agora - desde) / DIA);
      const E = require('./compras-entregas');
      // data da compra: a do registro do pedido (r.em); a da devolução: quando a situação mudou (atualizadoEm)
      const compra = { loja: r.loja, nome: (p.itens || []).map((i) => i.nome).filter(Boolean)[0] || '', pedidoEm: Number.isFinite(r.em) ? r.em : null };
      const devolucao = Number.isFinite(r.atualizadoEm)
        ? `A devolução foi anotada em ${E.dataCurta(r.atualizadoEm, agora)}, há ${parados} dias,`
        : `A devolução está pendente desde o pedido, há ${parados} dias,`;
      saida.push({
        icone: '💸', titulo: 'Reembolso ainda não apareceu: ' + E.rotuloEntrega(compra, agora),
        texto: `${devolucao} e o reembolso não foi registrado. Confira o extrato e, se não chegou, fale com a loja.`,
        motivo: `devolução pendente há mais de ${dias} dias sem reembolso anotado`,
        dados: { loja: r.loja, pedido: r.numero, dias: parados },
        acoes: [{ rotulo: 'Abrir compras', aba: 'casa', destino: 'casa/carrinho' }],
      });
    }
  }
  return saida.slice(0, 3);
}

/** Cobranças distintas com mesmo estabelecimento, valor e dia: suspeita, não dedução contábil. */
function duplicidades(gastos, hoje) {
  const saida=[];
  for(const {nome,itens} of porEstabelecimento(gastos).values()){
    const grupos=new Map();
    for(const i of itens){
      if(!i.id||emDias(i.dia,hoje)<0||emDias(i.dia,hoje)>7)continue;
      const k=i.dia+':'+i.c;
      if(!grupos.has(k))grupos.set(k,new Map());
      grupos.get(k).set(i.idFonte,i);
    }
    for(const g of grupos.values()){
      if(g.size<2)continue;
      const a=[...g.values()], valor=a[0].c;
      saida.push({icone:'⚠️',titulo:'Possível cobrança repetida: '+nome,
        texto:a.length+' lançamentos de '+brl(valor)+' na mesma data. Podem ser compras legítimas distintas; confira o extrato.',
        motivo:'mesmo estabelecimento, data e valor em identificadores distintos', dados:{valor,quantidade:a.length,dia:a[0].dia},
        acoes:a.slice(0,3).map(i=>({rotulo:'Ver gasto '+i.id,aba:'dinheiro',destino:'dinheiro/gastos/'+i.id}))});
    }
  }
  return saida.slice(0,3);
}
// M18: oportunidade baseada no mesmo anúncio e em leituras distintas, não em preço riscado.
function quedasDePreco(historico,agora=Date.now()){
  const grupos=new Map();
  for(const h of Array.isArray(historico)?historico:[]){
    if(!h||typeof h.chave!=='string'||!Number.isSafeInteger(h.preco)||h.preco<=0||!Number.isFinite(h.em)||h.em>agora||agora-h.em>30*DIA)continue;
    if(!grupos.has(h.chave))grupos.set(h.chave,new Map());
    grupos.get(h.chave).set(h.em,h.preco);
  }
  const saida=[];
  for(const [chave,m] of grupos){
    const leituras=[...m.entries()].sort((a,b)=>a[0]-b[0]),ultima=leituras.pop();
    if(!ultima||agora-ultima[0]>DIA||leituras.length<2)continue;
    const anteriores=leituras.map(x=>x[1]).sort((a,b)=>a-b),mediana=anteriores[Math.floor(anteriores.length/2)];
    if(ultima[1]>mediana*0.85||mediana-ultima[1]<500)continue;
    saida.push({icone:'🏷️',titulo:'Preço de anúncio caiu',texto:brl(ultima[1])+' na última leitura, ante '+brl(mediana)+' na mediana anterior. Confira variante, frete e estoque.',
      motivo:'mesmo identificador externo, duas ou mais leituras anteriores e queda de pelo menos 15%',dados:{chave,preco:ultima[1],mediana,em:ultima[0]},acoes:[{rotulo:'Ver compras',aba:'casa',destino:'casa/carrinho'}]});
  }
  return saida.sort((a,b)=>(b.dados.mediana-b.dados.preco)-(a.dados.mediana-a.dados.preco)).slice(0,3);
}
function revisoesPendentes(sincronizacoes){
  return Object.entries(sincronizacoes||{}).filter(([loja,r])=>['amazon','mercadoLivre','shopee'].includes(loja)&&['executando','indeterminado'].includes(r?.situacao))
    .map(([loja,r])=>({icone:'⚠️',titulo:'Carrinho externo a conferir: '+loja,
      texto:'A operação anterior não teve confirmação. Verifique o resultado diretamente na loja; não repita a adição.',
      motivo:'barreira persistida antes da ação externa',dados:{loja,em:r.em||null},acoes:[{rotulo:'Ver compras',aba:'casa',destino:'casa/carrinho'}]}));
}
function gerar({ gastos = [], pedidos = [], historicoPrecos = [], sincronizacoes = {}, hoje, agora = Date.now() } = {}) {
  const dia = hoje || new Date(agora).toISOString().slice(0, 10);
  return [...revisoesPendentes(sincronizacoes), ...anomalias(gastos, dia), ...duplicidades(gastos,dia), ...reembolsosParados(pedidos, agora), ...quedasDePreco(historicoPrecos,agora), ...assinaturas(gastos, dia)];
}

module.exports = { assinaturas, anomalias, duplicidades, reembolsosParados, quedasDePreco, revisoesPendentes, gerar };
