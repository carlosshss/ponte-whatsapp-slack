'use strict';
const { limpar } = require('./intencoes');
const iso = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const dia = d => new Date(d.getFullYear(),d.getMonth(),d.getDate());
const mais = (d,n) => { const x=dia(d); x.setDate(x.getDate()+n); return x; };
const dinheiro = n => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const br = s => s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4);
const P = '(hoje|ontem|amanha|(?:essa|esta|nesta|nessa) semana|semana passada|proxima semana|(?:esse|este|neste|nesse) mes|mes passado|proximo mes|nos proximos (?:7 |sete )?dias|ate hoje)';
function periodo(p,agora,tipo) {
  const h=dia(agora), semana=mais(h,-(h.getDay()+6)%7);
  let de=h,ate=h;
  if(p==='ontem') de=ate=mais(h,-1);
  else if(p==='amanha') de=ate=mais(h,1);
  else if(/semana passada/.test(p)) { de=mais(semana,-7); ate=mais(semana,-1); }
  else if(/proxima semana/.test(p)) { de=mais(semana,7); ate=mais(semana,13); }
  else if(/semana/.test(p)) { de=semana; ate=mais(semana,6); }
  else if(p==='mes passado') { de=new Date(h.getFullYear(),h.getMonth()-1,1); ate=new Date(h.getFullYear(),h.getMonth(),0); }
  else if(p==='proximo mes') { de=new Date(h.getFullYear(),h.getMonth()+1,1); ate=new Date(h.getFullYear(),h.getMonth()+2,0); }
  else if(/mes|ate hoje/.test(p)) { de=new Date(h.getFullYear(),h.getMonth(),1); ate=new Date(h.getFullYear(),h.getMonth()+1,0); }
  else if(/proximos/.test(p)) ate=mais(h,6);
  if(tipo==='gastos' && ate>h) ate=h;
  if(de>ate) return {de:iso(de),ate:iso(ate),futuro:true};
  return {de:iso(de),ate:iso(ate)};
}
function interpretar(texto,ultimoTipo=null) {
  const t=limpar(String(texto||'')).replace(/[?!.]+$/,'').trim();
  const regras=[
    ['gastos',new RegExp('^(?:quanto (?:eu )?(?:ja )?gastei|(?:meus |os )?gastos|quanto foi (?:o )?gasto) '+P+'$')],
    ['agenda',new RegExp('^(?:o que (?:eu )?tenho (?:marcado|agendado|pra fazer|para fazer)|(?:minha )?agenda|(?:meus |os )?(?:compromissos|lembretes)|o que (?:tem|ha) marcado) '+P+'$')],
    ['contas',new RegExp('^(?:o que (?:eu )?(?:tenho|devo|falta|preciso) (?:pra|para|de) pagar|o que vence|contas (?:a pagar|pendentes|em aberto|que vencem)|(?:tem|ha) (?:alguma )?contas?(?: (?:pra pagar|a pagar|vencendo))?) '+P+'$')]
  ];
  for(const [tipo,re] of regras) { const m=t.match(re); if(m)return {tipo,periodo:m[1]}; }
  const m=ultimoTipo&&t.match(new RegExp('^e '+P+'$'));
  return m?{tipo:ultimoTipo,periodo:m[1]}:null;
}
function criarConsultas({gastos,agenda,contas,agora=()=>new Date()}={}) {
  let contexto=null;
  function consultar(texto,origem=null) {
    const h=agora();
    const ultima=origem && contexto?.origem===origem && h.getTime()-contexto.em<10*60000?contexto.tipo:null;
    const c=interpretar(texto,ultima);
    if(!c)return null;
    if(origem) contexto={origem,tipo:c.tipo,em:h.getTime()};
    const p=periodo(c.periodo,h,c.tipo), intervalo=p.futuro?'período futuro':p.de===p.ate?br(p.de):br(p.de)+' a '+br(p.ate);
    if(p.futuro)return 'Não existem gastos realizados nesse período futuro. Para previsões, consulte o próximo mês.';
    const fonte=c.tipo==='gastos'?gastos:c.tipo==='agenda'?agenda:contas;
    const l=fonte?.();
    if(!Array.isArray(l))return 'Dados de '+c.tipo+' indisponíveis agora. Não vou apresentar um valor sem registros.';
    if(c.tipo==='gastos') {
      const itens=l.filter(g=>g&&String(g.dia)>=p.de&&String(g.dia)<=p.ate&&Number.isFinite(Number(g.valor)));
      const cats=new Map();
      let total=0;
      for(const g of itens){const v=Number(g.valor);total+=v;const k=String(g.cat||'Sem categoria');cats.set(k,(cats.get(k)||0)+v);}
      const top=[...cats].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,v])=>'• '+k+': '+dinheiro(v));
      return '*Gastos registrados — '+intervalo+'*\n'+dinheiro(total)+' em '+itens.length+' lançamento(s).'+(top.length?'\n'+top.join('\n'):'\nNenhum gasto registrado nesse período.')+'\n_Registro consolidado disponível; não é todo o extrato bancário._';
    }
    if(c.tipo==='agenda') {
      const itens=l.filter(i=>{const q=new Date(i.quando);return Number.isFinite(q.getTime())&&iso(q)>=p.de&&iso(q)<=p.ate;}).sort((a,b)=>new Date(a.quando)-new Date(b.quando));
      const linhas=itens.slice(0,8).map(i=>{const q=new Date(i.quando);return '• '+br(iso(q))+(i.temHora!==false?' '+q.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'')+' — '+String(i.texto||'Compromisso').slice(0,150);});
      return '*Agenda registrada — '+intervalo+'*\n'+(linhas.join('\n')||'Nenhum compromisso no período.')+(itens.length>8?'\n+'+(itens.length-8)+' registros.':'')+'\n_Agenda local; eventos não sincronizados podem estar ausentes._';
    }
    const itens=l.filter(i=>String(i.data)>=p.de&&String(i.data)<=p.ate).sort((a,b)=>String(a.data).localeCompare(String(b.data)));
    const completo=itens.every(i=>typeof i.valor==='number'&&Number.isFinite(i.valor));
    const linhas=itens.slice(0,8).map(i=>'• '+br(i.data)+' — '+String(i.nome||'Conta').slice(0,80)+' — '+(typeof i.valor==='number'&&Number.isFinite(i.valor)?dinheiro(i.valor):'valor indisponível'));
    return '*Contas em aberto — '+intervalo+'*\n'+(completo?dinheiro(itens.reduce((s,i)=>s+i.valor,0)):'Total indisponível')+' · '+itens.length+' registro(s).\n'+(linhas.join('\n')||'Nenhuma conta listada nesse período.')+(itens.length>8?'\n+'+(itens.length-8)+' registros.':'')+'\n_Lista do módulo de contas; faturas e financiamentos podem aparecer em separado._';
  }
  return {consultar};
}
module.exports={criarConsultas,interpretar,periodo};
