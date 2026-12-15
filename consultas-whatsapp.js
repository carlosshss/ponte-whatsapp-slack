'use strict';
const { limpar } = require('./intencoes');
const iso = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const dia = d => new Date(d.getFullYear(),d.getMonth(),d.getDate());
const mais = (d,n) => { const x=dia(d); x.setDate(x.getDate()+n); return x; };
const dinheiro = n => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const br = s => s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4);
const dataValida = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s+'T00:00:00Z')) && new Date(s+'T00:00:00Z').toISOString().slice(0,10) === s;
const centavos = v => (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim()))) &&
  Number.isFinite(Number(v)) && Number.isSafeInteger(Math.round(Number(v)*100)) ? Math.round(Number(v)*100) : null;
// normalizarOpcao converte barras em espaços; as datas exigem um prefixo explícito.
const DATA = '\\d{1,2} \\d{1,2}(?: \\d{4})?';
const P = '(hoje|ontem|anteontem|amanha|depois de amanha|restante do mes|restante da semana|(?:essa|esta|nesta|nessa) semana|semana passada|proxima semana|(?:essa|esta|nessa|nesta) quinzena|(?:esse|este|neste|nesse|no) mes|mes passado|proximo mes|nos proximos (?:(?:\\d{1,3}|sete) )?dias|nos ultimos (?:(?:\\d{1,3}|sete) )?dias|ate hoje|(?:no )?dia '+DATA+'|de '+DATA+' a '+DATA+')';
function dataInformada(texto, ano) {
  const m = texto.match(/^(\d{1,2}) (\d{1,2})(?: (\d{4}))?$/);
  if (!m) return null;
  const s = (m[3] || String(ano))+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  if (!dataValida(s)) return null;
  const [a,b,c]=s.split('-').map(Number);
  if (a<1900 || a>2200) return null;
  return new Date(a,b-1,c);
}
function periodo(p,agora,tipo) {
  const h=dia(agora), semana=mais(h,-(h.getDay()+6)%7);
  let de=h,ate=h;
  if(p==='ontem') de=ate=mais(h,-1);
  else if(p==='anteontem') de=ate=mais(h,-2);
  else if(p==='amanha') de=ate=mais(h,1);
  else if(p==='depois de amanha') de=ate=mais(h,2);
  else if(p==='restante do mes') ate=new Date(h.getFullYear(),h.getMonth()+1,0);
  else if(p==='restante da semana') ate=mais(semana,6);
  else if (/^(?:no )?dia /.test(p)) {
    de=ate=dataInformada(p.replace(/^(?:no )?dia /,''),h.getFullYear());
    if (!de) return {invalido:true};
  }
  else if (p.startsWith('de ')) {
    const datas=p.slice(3).split(' a ');
    de=dataInformada(datas[0]||'',h.getFullYear());
    ate=dataInformada(datas[1]||'',h.getFullYear());
    if (!de || !ate || de>ate) return {invalido:true};
  }
  else if(/semana passada/.test(p)) { de=mais(semana,-7); ate=mais(semana,-1); }
  else if(/proxima semana/.test(p)) { de=mais(semana,7); ate=mais(semana,13); }
  else if(/semana/.test(p)) { de=semana; ate=mais(semana,6); }
  else if(/quinzena/.test(p)) { de=new Date(h.getFullYear(),h.getMonth(),h.getDate()<=15?1:16); ate=h.getDate()<=15?new Date(h.getFullYear(),h.getMonth(),15):new Date(h.getFullYear(),h.getMonth()+1,0); }
  else if(p==='mes passado') { de=new Date(h.getFullYear(),h.getMonth()-1,1); ate=new Date(h.getFullYear(),h.getMonth(),0); }
  else if(p==='proximo mes') { de=new Date(h.getFullYear(),h.getMonth()+1,1); ate=new Date(h.getFullYear(),h.getMonth()+2,0); }
  else if(p==='ate hoje') { de=new Date(h.getFullYear(),h.getMonth(),1); }
  else if(/mes/.test(p)) { de=new Date(h.getFullYear(),h.getMonth(),1); ate=new Date(h.getFullYear(),h.getMonth()+1,0); }
  else if(/proximos|ultimos/.test(p)) {
    const n=Number(p.match(/\b\d{1,3}\b/)?.[0]||7);
    if (n<1 || n>366) return {invalido:true};
    if (/proximos/.test(p)) ate=mais(h,n-1);
    else de=mais(h,1-n);
  }
  if(tipo==='gastos' && ate>h) ate=h;
  if(de>ate) return {de:iso(de),ate:iso(ate),futuro:true};
  return {de:iso(de),ate:iso(ate)};
}
function interpretar(texto,ultimoTipo=null) {
  const t=limpar(String(texto||'').replace(/\bat[ée]\s+agora(?=\s*(?:[,?!.]*\s*(?:por favor|pfv|pf|obrigad[oa]|valeu|vlw|a[ií]))*\s*[?!.]*\s*$)/i,'até hoje')).replace(/[?!.]+$/,'').trim()
    .replace(/\b(?:na|durante a) semana passada\b/g,'semana passada')
    .replace(/\b(?:na|durante a) proxima semana\b/g,'proxima semana')
    .replace(/\b(?:no|durante o) mes passado\b/g,'mes passado')
    .replace(/\b(?:no|durante o) proximo mes\b/g,'proximo mes')
    .replace(/\b(?:nos|durante os) ultimos sete dias\b/g,'nos ultimos 7 dias')
    .replace(/\b(?:na|durante a) semana atual\b/g,'essa semana')
    .replace(/\b(?:no|durante o) mes atual\b/g,'esse mes')
    .replace(/\b(?:na|durante a) quinzena atual\b/g,'essa quinzena')
    .replace(/\b(?:ate (?:o )?fim|no restante) (?:do|deste|desse) mes$/,'restante do mes')
    .replace(/\b(?:ate (?:o )?fim|no restante) (?:da|desta|dessa) semana$/,'restante da semana');
  if (/^(?:(?:qual|quais)(?: (?:foi|foram|sao|e))? )?(?:os |meus )?(?:ultimos gastos|gastos recentes)$/.test(t)) return {tipo:'gastos',periodo:'recentes'};
  if (/^(?:(?:qual|quais)(?: (?:sao|e))? )?(?:os |meus )?(?:proximos )?compromissos$/.test(t) || /^minha agenda$/.test(t)) return {tipo:'agenda',periodo:'nos proximos 7 dias'};
  const regras=[
    ['gastos',new RegExp('^(?:quanto (?:eu )?(?:ja )?gastei|(?:meus |os )?gastos|quanto foi (?:o )?gasto|quanto (?:eu )?desembolsei) (?:(?:de|do|da) (?=hoje|ontem|anteontem|mes passado|semana passada|essa semana|esta semana))?'+P+'$')],
    ['agenda',new RegExp('^(?:o que (?:eu )?tenho (?:marcado|agendado|pra fazer|para fazer|de compromissos?|na agenda)|(?:minha )?agenda|(?:(?:quais sao|quais) )?(?:meus |os )?(?:compromissos|lembretes)|o que (?:tem|ha) marcado) (?:de (?=hoje|ontem|anteontem|amanha))?'+P+'$')],
    ['contas',new RegExp('^(?:o que (?:eu )?(?:tenho|devo|falta|preciso) (?:pra|para|de) pagar|o que vence|(?:contas|boletos|faturas) (?:a pagar|pra pagar|para pagar|pendentes|em aberto|que vencem)|(?:tem|ha) (?:alguma )?contas?(?: (?:pra pagar|a pagar|vencendo))?) '+P+'$')]
  ];
  { const mc=t.replace(/^e /,'').match(new RegExp('^(?:quanto (?:eu )?(?:ja )?(?:gastei|desembolsei)|(?:meus |os )?gastos) (?:com|em|no|na|de|do|da) (?:o |a |os |as )?([a-z]+?)(?: '+P+')?$'));
    if (mc && !/^(?:hoje|ontem|anteontem|mes|semana|quinzena|dia|esse|essa|esta|este|restante|ate)$/.test(mc[1])) return {tipo:'gastos',periodo:mc[2]||'esse mes',categoria:mc[1]}; }
  for(const [tipo,re] of regras) { const m=t.replace(/^e /,'').match(re); if(m)return {tipo,periodo:m[1]}; }
  if (/^(?:quanto (?:eu )?(?:posso|consigo|da pra|da para) gastar(?: restante do mes)?|quanto (?:me )?sobra (?:no|este|esse) mes|quanto (?:eu )?tenho livre)$/.test(t)) return { tipo: 'livre' };
  if (/^(?:o que (?:esta |ta )?faltando (?:em casa|na casa|aqui em casa)|o que falta (?:em|na) casa|o que (?:preciso|tenho que) (?:repor|comprar) (?:pra|para) casa|lista de (?:compras|reposicao))$/.test(t)) return { tipo: 'reposicao' };
  const m=['gastos','contas','agenda'].includes(ultimoTipo)&&t.match(new RegExp('^(?:e )?'+P+'$'));
  return m?{tipo:ultimoTipo,periodo:m[1]}:null;
}
// Só compõe consultas locais se TODAS as partes forem inequivocamente leituras.
function interpretarComposto(texto) {
  const original=String(texto||'').trim();
  if (original.length>600 || original.includes('://')) return null;
  const partes=original.split(/(?:[;\n]+|\?\s+|\s+e\s+)/i).map(x=>x.trim()).filter(Boolean);
  if (partes.length<2 || partes.length>4) return null;
  let tipo=null;
  const consultas=[];
  for(const parte of partes) {
    const c=interpretar(parte,tipo);
    if(!c)return null;
    consultas.push({texto:parte,...c});
    tipo=c.tipo;
  }
  return consultas;
}
const POR_PAGINA = 6;
const ORDINAIS = ['primeiro', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto'];

function criarConsultas({ gastos, agenda, contas, estoque, livre, agora = () => new Date() } = {}) {
  const contextos = new Map();
  // Apenas tempos de processamento local, separados por origem. Não guardamos texto ou valores.
  const metricas = new Map();
  const relogio = () => require('node:perf_hooks').performance.now();
  function medir(origem, duracao) {
    if (!origem) return;
    const amostras = metricas.get(origem) || [];
    amostras.push(Math.max(0,duracao));
    if(amostras.length>200)amostras.shift();
    metricas.delete(origem); metricas.set(origem,amostras);
    if(metricas.size>20)metricas.delete(metricas.keys().next().value);
  }
  function resumoMetricas(origem) {
    const a=[...(metricas.get(origem)||[])].sort((x,y)=>x-y);
    const p95=a.length?Math.ceil(a[Math.ceil(a.length*.95)-1]):null;
    return '*Desempenho de consultas locais*\n'+(p95===null?'Sem amostras desta conversa.':`${a.length} amostra(s) · P95 ${p95} ms de processamento local.`)+'\nNão inclui transporte, fila, IA ou recibo de leitura; não comprova a meta de 2 s de ponta a ponta. Amostras em memória (até 200 por conversa).';
  }
  const TTL = 10 * 60000, MAX_ITENS = 200;
  function obter(origem, em) {
    if (!origem) return null;
    const c = contextos.get(origem);
    if (!c) return null;
    for (const [tipo, consulta] of c.consultas) {
      if (em < consulta.em || em - consulta.em >= TTL) c.consultas.delete(tipo);
    }
    if (!c.consultas.has(c.ativa)) c.ativa = null; // não selecionar outro assunto implicitamente
    if (!c.consultas.size) { contextos.delete(origem); return null; }
    return c;
  }
  function registrar(origem, consulta, em) {
    if (!origem) return;
    const c = obter(origem, em) || { ativa:null, consultas:new Map() };
    c.ativa = consulta.tipo;
    c.consultas.set(consulta.tipo, { ...consulta, em, pagina:0,
      ...(Array.isArray(consulta.itens) ? { itens:consulta.itens.slice(0,MAX_ITENS), totalItens:consulta.itens.length } : {}) });
    contextos.delete(origem);
    contextos.set(origem, c);
    if (contextos.size > 20) contextos.delete(contextos.keys().next().value);
  }
  function limparTipo(origem, tipo, em) {
    const c = obter(origem, em);
    if (!c) return;
    c.consultas.delete(tipo);
    c.ativa = null;
    if (!c.consultas.size) contextos.delete(origem);
  }

  function pagina(c, delta = 0) {
    const todos = c.itens;
    if (!todos?.length) return 'Nenhum registro para detalhar nesta consulta.';
    const fim = Math.ceil(todos.length / POR_PAGINA);
    c.pagina = Math.min(fim - 1, Math.max(0, c.pagina + delta));
    const de = c.pagina * POR_PAGINA;
    const fatia = todos.slice(de, de + POR_PAGINA);
    const acoes = ['*detalhe 1* mostra o primeiro item desta página'];
    if (c.pagina > 0) acoes.push('*página anterior da consulta*');
    if (c.pagina + 1 < fim) acoes.push('*próxima página da consulta*');
    return [`*Detalhes · ${c.titulo} · ${c.pagina + 1}/${fim}*`,
      ...fatia.map((item, i) => `${i + 1}. ${item.resumo}`),
      ...(c.totalItens > todos.length ? ['Mostrando até '+todos.length+' de '+c.totalItens+' registros. Refine a consulta pelo período.'] : []),
      acoes.join(' · '),
    ].join('\n');
  }
  function consultarUnica(texto,origem=null,h=agora(),consultaExplicita=null) {
    const em = h.getTime();
    const entrada = limpar(texto).replace(/[?!.]+$/, '').trim();
    const navConsulta = entrada.match(/^(detalhes|mais detalhes|ver detalhes|pagina anterior|proxima pagina|detalhe [1-6]) da consulta$/);
    const t = navConsulta ? navConsulta[1] : entrada;
    const grupo = obter(origem, em);
    const anterior = grupo?.consultas.get(grupo.ativa) || null;
    if (origem && /^(nova conversa|limpar contexto|esquecer conversa)$/.test(t)) {
      contextos.delete(origem);
      return null; // o fluxo conversacional também limpa sua própria memória
    }
    if (/^(?:consultas recentes|minhas consultas|consultas abertas)$/.test(t)) {
      if (!grupo) return 'Nenhuma consulta recente nesta conversa.';
      return ['*Consultas recentes desta conversa*',
        ...[...grupo.consultas.values()].filter(c=>c.titulo && Array.isArray(c.itens)).map(c=>
          '• '+c.titulo+(grupo.ativa===c.tipo?' (atual)':'')+' — *retomar consulta '+c.tipo+'*'),
        'Resultados temporários: até 10 minutos. Nenhuma operação é repetida.'].join('\n');
    }
    const retomar = t.match(/^(?:retomar|voltar (?:a|para)) (?:a )?consulta (gastos|agenda|contas|reposicao)$/);
    if (retomar) {
      const c = grupo?.consultas.get(retomar[1]);
      if (!c?.titulo || !Array.isArray(c.itens)) return 'Não há uma consulta recente desse assunto nesta conversa. Faça a consulta novamente.';
      grupo.ativa = c.tipo;
      c.detalhesAbertos = true;
      return '*Resultado anterior* · consultado às '+new Date(c.em).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+
        '. Não é uma nova leitura.\n'+pagina(c);
    }
    // Paginação genérica sem uma lista aberta pertence ao menu ou ao fluxo seguinte.
    // O sufixo "da consulta" escolhe explicitamente este mecanismo.
    if (!anterior && (navConsulta || /^(?:detalhes? [1-6])$/.test(t))) {
      return 'Não há uma lista recente nesta conversa. Faça a consulta novamente antes de escolher uma opção.';
    }
    if (anterior) {
      if (/^(mais detalhes|ver detalhes|detalhes|proxima pagina)$/.test(t)) {
        if (t === 'proxima pagina' && !anterior.detalhesAbertos && !navConsulta) return null;
        const delta = anterior.detalhesAbertos && ['mais detalhes','proxima pagina'].includes(t) ? 1 : 0;
        anterior.detalhesAbertos = true;
        return pagina(anterior, delta);
      }
      if (t === 'pagina anterior') return anterior.detalhesAbertos ? pagina(anterior, -1) : navConsulta ? 'Abra a lista com *detalhes* primeiro.' : null;
      if (anterior.detalhesAbertos) {
        const numero = t.match(/^detalhes? ([1-6])$/)?.[1];
        const ordinal = ORDINAIS.indexOf(t.replace(/^(?:e )?(?:o |a )?/, '').replace(/a$/, 'o'));
        if (numero || ordinal >= 0) {
          const pos = Number(numero || ordinal + 1) - 1;
          const item = anterior.itens?.[anterior.pagina * POR_PAGINA + pos];
          return item ? item.detalhe : 'Essa opção não está na página atual. Escreva *detalhes* para rever a lista.';
        }
      }
    }
    // Uma continuação temporal sem assunto não pode escolher silenciosamente
    // entre várias consultas recentes, mesmo que uma delas seja a última.
    const temporal = !consultaExplicita && interpretar(texto,'gastos') && !interpretar(texto);
    if (temporal && grupo) {
      const candidatos=[...grupo.consultas.keys()].filter(k=>['gastos','agenda','contas'].includes(k));
      if (candidatos.length>1) return 'Qual assunto deseja consultar nesse período? '+candidatos.map(k=>'*'+k+'*').join(', ')+'. Escreva o assunto e o período, por exemplo *agenda amanhã*.';
    }
    const c = consultaExplicita || interpretar(texto, anterior?.tipo);
    if (!c) return null;
    if (c.tipo === 'livre') {
      if (grupo) grupo.ativa = null;
      return livre?.() || 'A estimativa de disponibilidade está indisponível. Consulte o saldo do banco.';
    }
    if (c.tipo === 'reposicao') {
      limparTipo(origem, 'reposicao', em);
      const lista = estoque?.();
      if (!Array.isArray(lista)) return 'Estoque indisponível agora.';
      const grupos = [['acabou', 'Em falta'], ['acabando', 'Acabando']];
      const selecionados = grupos.flatMap(([estado, titulo]) => lista.filter((i) => i.estado === estado).map((i) => ({ ...i, titulo })));
      const itens = selecionados.map((i) => ({
        resumo: [i.nome, i.titulo].join(' · '),
        detalhe: [`*${i.nome}*`, i.titulo, i.marca, Number.isFinite(i.qtd) ? `${i.qtd} no estoque` : 'Quantidade desconhecida'].filter(Boolean).join('\n'),
      }));
      registrar(origem, { ...c, titulo: 'Reposição', itens }, em);
      const linhas = grupos.flatMap(([estado, titulo]) => {
        const doGrupo = selecionados.filter((i) => i.estado === estado);
        return doGrupo.length ? [`*${titulo}* · ${doGrupo.length}`, ...doGrupo.slice(0, 4).map((i) => '• ' + i.nome)] : [];
      });
      if (!linhas.length) return lista.length ? 'Nenhum item do estoque está marcado para repor. Confira as quantidades em *estoque*.' : 'Estoque sem itens cadastrados.';
      const dica = origem ? 'Escreva *mais detalhes* para percorrer a lista ou *menu compras* no número de avisos.' : 'Consulte o estoque para alterar um item.';
      return ['*O que repor em casa*', ...linhas, dica].join('\n');
    }
    limparTipo(origem,c.tipo,em);
    if (c.tipo === 'gastos' && c.periodo === 'recentes') {
      const l = gastos?.();
      if (!Array.isArray(l)) return 'Dados de gastos indisponíveis agora.';
      const semData = l.filter(g => !g || !dataValida(g.dia)).length;
      const ultimos = l.filter(g => g && dataValida(g.dia) && g.dia <= iso(h)).sort((a,b) => b.dia.localeCompare(a.dia)).slice(0,5);
      const itens = ultimos.map(g => {
        const valor = centavos(g.valor);
        const resumo = [g.estab || g.desc || g.cat || 'Gasto registrado', valor===null?'Valor indisponível':dinheiro(valor/100), br(g.dia)].join(' · ');
        return { resumo, detalhe: [resumo, g.banco?'Banco':g.nota?'Nota fiscal':'Registro manual'].join('\n') };
      });
      registrar(origem, { ...c, titulo:'Últimos gastos registrados', itens }, em);
      return '*Últimos gastos registrados (até 5)*\n'+(itens.map(i=>'• '+i.resumo).join('\n') || 'Nenhum gasto com data válida registrado.')+(semData?'\n'+semData+' registro(s) sem data válida; lista parcial.':'')+'\n_Registro consolidado disponível; não é todo o extrato bancário._';
    }
    const p=periodo(c.periodo,h,c.tipo);
    if(p.invalido)return 'Período inválido. Confira as datas (dia/mês/ano), a ordem inicial/final ou informe entre 1 e 366 dias.';
    const intervalo=p.futuro?'período futuro':p.de===p.ate?br(p.de):br(p.de)+' a '+br(p.ate);
    if(p.futuro)return 'Não existem gastos realizados nesse período futuro. Para previsões, consulte o próximo mês.';
    const fonte=c.tipo==='gastos'?gastos:c.tipo==='agenda'?agenda:contas;
    const l=fonte?.();
    if(!Array.isArray(l))return 'Dados de '+c.tipo+' indisponíveis agora. Não vou apresentar um valor sem registros.';
    const titulo = { gastos: 'Gastos', agenda: 'Agenda', contas: 'Contas em aberto' }[c.tipo] + ' · ' + intervalo;
    const guardar = (itens) => registrar(origem, { ...c, titulo, itens }, em);
    const dica = (itens) => origem && itens.length ? '\nEscreva *mais detalhes* para ver os registros.' : '';
    if(c.tipo==='gastos') {
      const semData=l.filter(g=>!g||!dataValida(g.dia)).length;
      const registros=l.filter(g=>g&&dataValida(g.dia)&&g.dia>=p.de&&g.dia<=p.ate&&(!c.categoria||limpar([g.cat,g.estab,g.desc].filter(Boolean).join(' ')).includes(c.categoria)));
      const itens=registros.filter(g=>centavos(g.valor)!==null);
      const ausentes=registros.length-itens.length;
      guardar([...registros].sort((a, b) => String(b.dia).localeCompare(String(a.dia))).map(g => {
        const nome = g.estab || g.desc || g.cat || 'Gasto registrado';
        const valor=centavos(g.valor);
        const resumo = [nome, valor===null?'Valor indisponível':dinheiro(valor/100), br(g.dia)].join(' · ');
        const fonte = g.banco ? 'Banco' : g.nota ? 'Nota fiscal' : 'Registro manual';
        return { resumo, detalhe: [resumo, [g.cat, fonte, g.cartao].filter(Boolean).join(' · ')].join('\n') };
      }));
      const cats=new Map();
      let total=0;
      for(const g of itens){const v=centavos(g.valor);total+=v;const k=String(g.cat||'Sem categoria');cats.set(k,(cats.get(k)||0)+v);}
      const top=[...cats].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,v])=>'• '+k+': '+dinheiro(v/100));
      const parcial=ausentes>0||semData>0;
      const resumo=parcial&&!itens.length?'Total indisponível':(parcial?'Subtotal conhecido: ':'')+dinheiro(total/100)+' em '+itens.length+' lançamento(s).';
      return '*Gastos registrados'+(c.categoria?' ('+c.categoria+')':'')+' — '+intervalo+'*\n'+resumo+(top.length?'\n'+top.join('\n'):!parcial?'\nNenhum gasto registrado nesse período.':'')+
        (ausentes?'\n'+ausentes+' registro(s) sem valor válido; não incluídos no total.':'')+
        (semData?'\n'+semData+' registro(s) sem data válida; não foi possível determinar se pertencem ao período.':'')+'\n_Registro consolidado disponível; não é todo o extrato bancário._'+dica(registros);
    }
    if(c.tipo==='agenda') {
      const dataAgendaValida=i=>i&&i.quando&&Number.isFinite(new Date(i.quando).getTime());
      const semData=l.filter(i=>!dataAgendaValida(i)).length;
      const itens=l.filter(i=>{if(!dataAgendaValida(i))return false;const q=new Date(i.quando);return iso(q)>=p.de&&iso(q)<=p.ate;}).sort((a,b)=>new Date(a.quando)-new Date(b.quando));
      const linhas = itens.map((i) => {
        const q = new Date(i.quando);
        const quando = br(iso(q)) + (i.temHora !== false ? ' ' + q.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ' · Sem horário');
        const resumo = quando + ' — ' + String(i.texto || 'Compromisso').slice(0, 150);
        return { resumo, detalhe: [resumo, i.local, i.repete ? 'Recorrência ' + i.repete : '', i.tipo === 'lembrete' && i.id ? 'Lembrete nº ' + i.id : ''].filter(Boolean).join('\n') };
      });
      guardar(linhas);
      return '*Agenda registrada — '+intervalo+'*\n'+(linhas.slice(0, 8).map((i) => '• ' + i.resumo).join('\n')||(semData?'Nenhum compromisso com data válida no período.':'Nenhum compromisso no período.'))+(semData?'\n'+semData+' registro(s) sem data válida; agenda parcial.':'')+(itens.length>8?'\n+'+(itens.length-8)+' registros.':'')+'\n_Agenda local; eventos não sincronizados podem estar ausentes._'+dica(itens);
    }
    const itens=l.filter(i=>i&&dataValida(i.data)&&i.data>=p.de&&i.data<=p.ate).sort((a,b)=>a.data.localeCompare(b.data));
    const semData=l.filter(i=>!i||!dataValida(i.data)).length;
    const completo=!semData&&itens.every(i=>centavos(i.valor)!==null);
    const linhas = itens.map((i) => {
      const resumo = [i.nome || 'Conta', br(i.data), centavos(i.valor)!==null ? dinheiro(centavos(i.valor)/100) : 'Valor indisponível'].join(' · ');
      return { resumo, detalhe: [resumo, i.n ? 'Conta nº ' + i.n : '', i.origem === 'chegou' ? 'Valor da fatura recebida' : 'Registro de contas da ponte'].filter(Boolean).join('\n') };
    });
    guardar(linhas);
    return '*Contas em aberto — '+intervalo+'*\n'+(completo?dinheiro(itens.reduce((s,i)=>s+centavos(i.valor),0)/100):'Total indisponível')+' · '+itens.length+' registro(s).\n'+(linhas.slice(0, 8).map((i) => '• ' + i.resumo).join('\n')||(semData?'Nenhuma conta com data válida nesse período.':'Nenhuma conta listada nesse período.'))+(semData?'\n'+semData+' registro(s) sem data válida; lista parcial.':'')+(itens.length>8?'\n+'+(itens.length-8)+' registros.':'')+'\n_Lista do módulo de contas; faturas e financiamentos podem aparecer em separado._'+dica(itens);
  }
  function consultarInterna(texto,origem=null) {
    const h=agora();
    const partes=interpretarComposto(texto);
    if(!partes){
      // Uma falha do provedor local não deve cair na IA como se a consulta não existisse.
      const contexto=obter(origem,h.getTime());
      const c=interpretar(texto,contexto?.ativa);
      try { return consultarUnica(texto,origem,h); }
      catch (erro) {
        if(!c)throw erro;
        limparTipo(origem,c.tipo,h.getTime());
        return 'Não consegui ler os dados de '+c.tipo+'. Nenhum valor foi presumido. Tente novamente.';
      }
    }
    // Mesma referência de data para toda a mensagem. Só a última consulta de
    // cada assunto fica aberta; o usuário pode alternar assuntos explicitamente.
    const respostas=[];
    for(const c of partes) {
      try {
        respostas.push(consultarUnica(c.texto,origem,h,c));
      } catch {
        limparTipo(origem,c.tipo,h.getTime());
        respostas.push('Não consegui ler os dados de '+c.tipo+'. Nenhum valor foi presumido.');
      }
    }
    return '*Consultas solicitadas*\n\n'+respostas.join('\n\n────────\n\n')+
      '\n\nPara retornar a outro assunto: *consultas recentes*.';
  }
  function consultar(texto,origem=null) {
    const t=limpar(texto);
    if (/^(?:desempenho|metricas) (?:das )?consultas(?: locais)?$/.test(t)) return resumoMetricas(origem);
    if (/^(nova conversa|limpar contexto|esquecer conversa)$/.test(t)) metricas.delete(origem);
    const inicio=relogio();
    const resposta=consultarInterna(texto,origem);
    if(resposta!==null && resposta!==undefined)medir(origem,relogio()-inicio);
    return resposta;
  }
  return {consultar};
}
module.exports={criarConsultas,interpretar,interpretarComposto,periodo};
