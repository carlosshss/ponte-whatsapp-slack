'use strict';
let painelCompras = { dados: null, erro: false };
let cotacaoCompras = null, requisicaoCompras = null, sugestoesCompras = null;
let leituraCarrinhoExterno = null;
let planoSincronizacao = null;

const telaDoCarrinho = () => { const [aba, parte] = destinoAtual(); return aba === 'casa' && (parte === 'compras' || parte === 'carrinho' || parte === 'onde-comprar' || parte === 'falta'); }; // f11-1: Casa › Lista mostra Onde comprar junto
function recarregarTelaCompras() {
  if (D && csrf && telaDoCarrinho()) desenhar();
}
function carregarCompras() {
  const id = destinoAtual()[2];
  if (requisicaoCompras?.id === id) return requisicaoCompras;
  const token = csrf;
  const r = api('/api/compras' + (id ? '?pedido=' + id : '')).then((dados) => {
    if (csrf === token && requisicaoCompras === r) painelCompras = { dados, erro: false, id };
  }).catch((e) => {
    if (csrf !== token || requisicaoCompras !== r) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else painelCompras = { dados: painelCompras.id === id ? painelCompras.dados : null, erro: true, id };
  }).finally(() => {
    if (requisicaoCompras === r) requisicaoCompras = null;
    if (csrf === token) recarregarTelaCompras();
  });
  r.id = id;
  requisicaoCompras = r;
  return r;
}
async function buscarCompras(q, aoVivo = false) {
  const termo = q.trim();
  if (termo.length < 2) return;
  const token = csrf, consulta = { termo, aoVivo, situacao: 'carregando' };
  cotacaoCompras = consulta;
  recarregarTelaCompras();
  try {
    const r = aoVivo ? await api('/api/compras/pesquisa', { termo }, 135000) : await api('/api/compras?q=' + encodeURIComponent(termo));
    if (csrf === token && cotacaoCompras === consulta) cotacaoCompras = { ...r, aoVivo, situacao: 'pronta' };
  } catch (e) {
    if (csrf !== token || cotacaoCompras !== consulta) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else cotacaoCompras = { ...consulta, situacao: 'erro' };
  }
  recarregarTelaCompras();
}
async function consultarCarrinhoExterno(loja) {
  if (leituraCarrinhoExterno?.carregando && leituraCarrinhoExterno.token === csrf) return;
  const token = csrf, consulta = leituraCarrinhoExterno = { loja, token, carregando: true };
  recarregarTelaCompras();
  try {
    const r = await api('/api/compras/carrinho-externo', { loja }, 105000);
    if (csrf === token && leituraCarrinhoExterno === consulta) leituraCarrinhoExterno = { ...r, token };
  } catch (e) {
    if (csrf !== token || leituraCarrinhoExterno !== consulta) return;
    if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
    else leituraCarrinhoExterno = { loja, token, erro: e.message };
  }
  if (csrf === token) recarregarTelaCompras();
}

let leituraCondicoesP3=null, leituraPosCompraP3=null, checkoutP3=null, leituraCuponsP3=null;
async function consultarP3(tipo,loja,pedido,cep=null){
  const token=csrf, r={token,loja,pedido,carregando:true};
  const atual=()=>tipo==='condicoes'?leituraCondicoesP3:tipo==='pos'?leituraPosCompraP3:tipo==='cupons'?leituraCuponsP3:checkoutP3;
  const set=v=>{if(tipo==='condicoes')leituraCondicoesP3=v;else if(tipo==='pos')leituraPosCompraP3=v;else if(tipo==='cupons')leituraCuponsP3=v;else checkoutP3=v;};
  if(atual()?.token===token&&atual()?.carregando)return;
  set(r);recarregarTelaCompras();
  try{
    const v=await api('/api/compras/'+({condicoes:'condicoes-externas',pos:'pos-compra',checkout:'checkout-assistido',cupons:'cupons-externos'}[tipo]),tipo==='pos'?null:{loja,...(pedido?{pedido}:{}),...(cep?{cep}:{})},105000);
    if(csrf===token&&atual()===r)set({...r,...v,carregando:false});
  }catch(e){if(csrf===token&&atual()===r){if(e.status===401)abrirLogin('Sua sessão expirou.');else set({...r,carregando:false,erro:e.message});}}
  if(csrf===token)recarregarTelaCompras();
}
function painelPosCompraP3(c){
  const r=leituraPosCompraP3?.token===csrf?leituraPosCompraP3:null;
  const registros=(c.pedidos||[]).flatMap((p)=>(p.registros||[]).map((x)=>({...x,pedido:p.id})));
  // mesma contagem do cabeçalho e do resumo (entregas.contagem.semStatus); sem ela (tela isolada), o cálculo local
  const doBackend=typeof D!=='undefined'?D?.dia?.entregas?.contagem?.semStatus:undefined;
  const semInfo={length:Number.isFinite(doBackend)?doBackend:registros.filter((x)=>x.situacao==='anotado'&&!x.leituraLoja).length};
  const semPrazo = registros.filter((x) => !x.entregaPrevista).length;
  const resumoPedidos=registros.length
    ? el('div',{class:'casa-lista-acoes'},el('p',{class:'suave'},[quantidade(registros.length,'pedido registrado','pedidos registrados'),
        semInfo.length?quantidade(semInfo.length,'sem informação de trânsito','sem informação de trânsito') + ' (Situação desconhecida, sem leitura da loja)':null,
        semPrazo ? quantidade(semPrazo, 'com prazo não informado', 'com prazo não informado') : null].filter(Boolean).join(' · ')),
      el('div',{class:'botoes'},el('a',{href:'#casa/encomendas',class:'bt',onclick:()=>rascunhos.set('voltar-pedido','casa/compras')},'Ver entregas')))
    : el('p',{class:'suave'},'Nenhum pedido registrado ainda.');
  return dobra('p3-pos-compra','Entregas e reposição',resumoPedidos,
    el('button',{type:'button',disabled:r?.carregando||null,onclick:()=>consultarP3('pos')},'Atualizar acompanhamento'),
    r?.atualizadoEm?el('p',{class:'suave'},'Última atualização: '+quandoLeitura(r.atualizadoEm)):null,
    r?.carregando?vazio('Consultando…'):null,r?.erro?vazio(r.erro):null,
    r?.entregas?lista(r.entregas.map(i=>el('article',{class:'item'},el('strong',{},c.capacidade.find(l=>l.id===i.loja)?.nome||i.loja),
      vazio([i.situacao.replaceAll('_',' '),i.envio,i.prazo?'Prazo '+i.prazo:null,i.rastreio?'Rastreio '+i.rastreio:null].filter(Boolean).join(' · ')),
      i.confirmarRecebimento?vazio('A loja informa entrega; confirme o recebimento físico antes de repor estoque.'):null,
      i.reembolsoInformado?vazio('Reembolso informado pela loja. Confira o crédito no extrato.'):null,
      atalho('casa/carrinho/'+i.pedido,'Ver pedido')))):null,
    r?.cashback?.length?lista(r.cashback.map(i=>el('article',{class:'item'},el('strong',{},'Cashback · '+(c.capacidade.find(l=>l.id===i.loja)?.nome||i.loja)),
      vazio(reais((i.creditado??i.valor)/100)+' · '+(i.vencido?'prazo vencido':i.situacao.replaceAll('_',' '))),atalho('casa/carrinho/'+i.pedido,'Ver pedido')))):null,
    r?.reposicao?.length?vazio('Reposição: '+r.reposicao.map(i=>i.nome).join(', ')):null);
}
let planoEdicaoP3=null;
async function editarExternoP3(loja,alvo,qtd,escopo=null){
  const token=csrf;
  if(planoEdicaoP3?.token===token&&planoEdicaoP3.carregando)return;
  const req={token,loja,carregando:true};planoEdicaoP3=req;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/editar-externo',escopo?{acao:'executar',loja,escopo}:{acao:'planejar',loja,alvo,qtd},180000);
    if(csrf!==token||planoEdicaoP3!==req)return;
    planoEdicaoP3={...req,...r,carregando:false,executado:!!escopo};
    if(escopo){leituraCarrinhoExterno=null;await carregarCompras();await consultarCarrinhoExterno(loja);}
  }catch(e){if(csrf===token&&planoEdicaoP3===req){if(e.status===401)abrirLogin('Sua sessão expirou.');else planoEdicaoP3={...req,carregando:false,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
let comparacaoCestasP3=null;
async function compararCestaP3(loja,cep,revisao){
  const token=csrf;
  if(comparacaoCestasP3?.token===token&&comparacaoCestasP3.carregando)return;
  const consulta={token,loja,revisao,cep,carregando:true};comparacaoCestasP3=consulta;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/comparar-cesta',{loja,cep},105000);
    if(csrf===token&&comparacaoCestasP3===consulta)comparacaoCestasP3={...consulta,...r,carregando:false};
  }catch(e){if(csrf===token&&comparacaoCestasP3===consulta){if(e.status===401)abrirLogin('Sua sessão expirou.');else comparacaoCestasP3={...consulta,carregando:false,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
function painelCestasP3(c){
  const r=comparacaoCestasP3?.token===csrf&&comparacaoCestasP3.revisao===c.revisao?comparacaoCestasP3:null;
  const cep=campo('cestas-cep-p3','input',{inputmode:'numeric',maxlength:9,placeholder:'00000-000',required:true,pattern:'[0-9]{5}-?[0-9]{3}'});
  if(!rascunhos.has('cestas-cep-p3')&&r?.cep)cep.value=r.cep;
  const lojas=c.capacidade.filter(l=>['amazon','mercadoLivre','shopee'].includes(l.id));
  return dobra('cestas-p3','Comparar cestas completas',
    vazio('Compara os carrinhos existentes nas lojas para o mesmo destino e produtos equivalentes. Não modifica carrinhos.'),
    el('label',{},'CEP de entrega',cep),
    el('div',{class:'botoes'},lojas.map(l=>el('button',{type:'button',disabled:r?.carregando||null,onclick:()=>{if(cep.reportValidity())compararCestaP3(l.id,cep.value,c.revisao);}},'Cotar '+l.nome))),
    r?.carregando?vazio('Consultando a cesta…'):null,r?.erro?vazio(r.erro):null,r?.texto?vazio(r.texto):null,
    r?.alternativas?.length?lista(r.alternativas.map(i=>el('article',{class:'item'},el('strong',{},lojas.find(l=>l.id===i.loja)?.nome||i.loja),
      vazio(i.completo?'Total a pagar '+reais(i.totalAPagar/100):'Cesta ou condições não confirmadas'),
      i.cashback!=null?vazio('Cashback posterior: '+reais(i.cashback/100)):null,
      r.melhor===i.id&&r.alternativas.filter(a=>a.completo).length>1?vazio('Menor total entre as cotações confirmadas'):null))):null,
    r?.distribuicao?.melhor?el('article',{class:'item'},el('strong',{},'Melhor distribuição cotada: '+reais(r.distribuicao.melhor.total/100)),
      lista(r.distribuicao.melhor.partes.map(p=>el('p',{},(lojas.find(l=>l.id===p.loja)?.nome||p.loja)+' · '+p.itens.length+' item(ns) · '+reais(p.total/100))))):null,
    r?.distribuicao?.nota?vazio(r.distribuicao.nota):null,
    r?.nota?vazio(r.nota):null);
}
let planoCupomP3=null,recuperacaoP3=null;
async function operarCupomP3(loja,codigo,escopo=null){
  const token=csrf;
  if(planoCupomP3?.token===token&&planoCupomP3.carregando)return;
  const req={token,loja,carregando:true};planoCupomP3=req;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/cupom-externo',escopo?{acao:'executar',loja,escopo}:{acao:'planejar',loja,codigo},180000);
    if(csrf!==token||planoCupomP3!==req)return;
    planoCupomP3={...req,...r,carregando:false,executado:!!escopo};
    if(escopo){comparacaoCestasP3=null;await carregarCompras();await consultarP3('condicoes',loja);}
  }catch(e){if(csrf===token&&planoCupomP3===req){if(e.status===401)abrirLogin('Sua sessão expirou.');else planoCupomP3={...req,carregando:false,erro:e.message};if(escopo)await carregarCompras();}}
  if(csrf===token)recarregarTelaCompras();
}
async function recuperarExternoP3(loja){
  const token=csrf;if(recuperacaoP3?.token===token&&recuperacaoP3.carregando)return;
  const req={token,loja,carregando:true};recuperacaoP3=req;recarregarTelaCompras();
  try{
    const r=await api('/api/compras/sincronizar',{acao:'reconciliar',loja},180000);
    if(csrf===token&&recuperacaoP3===req){recuperacaoP3={...req,...r,carregando:false};await carregarCompras();}
  }catch(e){if(csrf===token&&recuperacaoP3===req){if(e.status===401)abrirLogin('Sua sessão expirou.');else recuperacaoP3={...req,carregando:false,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
function carrinhosExternos(c) {
  const r = leituraCarrinhoExterno?.token === csrf ? leituraCarrinhoExterno : null;
  const lojas = c.capacidade.filter(l => ['mercadoLivre','amazon','shopee'].includes(l.id));
  const cond=leituraCondicoesP3?.token===csrf?leituraCondicoesP3:null;
  const cupons=leituraCuponsP3?.token===csrf?leituraCuponsP3:null;
  const ed=planoEdicaoP3?.token===csrf?planoEdicaoP3:null;
  const cp=planoCupomP3?.token===csrf?planoCupomP3:null;
  const rec=recuperacaoP3?.token===csrf?recuperacaoP3:null;
  const podeEditar=lojas.find(l=>l.id===r?.loja)?.edicaoHomologada&&!lojas.find(l=>l.id===r?.loja)?.sincronizacaoPendente;
  return dobra('carrinhos-externos', 'Carrinhos nas lojas',
    vazio('Consultas não alteram produtos. Alterações exigem prévia, confirmação e homologação da loja.'),
    ...lojas.filter(l=>l.sincronizacaoPendente).map(l=>el('div',{class:'item'},vazio(l.nome+': operação externa pendente. Não repita antes de conferir.'),
      el('button',{type:'button',disabled:rec?.carregando||null,onclick:()=>recuperarExternoP3(l.id)},'Conferir operação anterior'))),
    rec?.carregando?vazio('Conferindo operação…'):null,rec?.erro?vazio(rec.erro):null,rec?.texto?vazio(rec.texto):null,
    el('div', { class: 'botoes' }, lojas.map(l => el('button', { type: 'button', disabled: r?.carregando || null, onclick: () => consultarCarrinhoExterno(l.id) }, 'Consultar ' + l.nome))),
    r?.carregando ? el('p', {role:'status'}, 'Consultando carrinho externo…') : null,
    r?.erro ? vazio(r.erro) : null,
    r?.situacao ? el('article',{class:'item'},el('strong',{},lojas.find(l=>l.id===r.loja)?.nome||r.loja),
      vazio(r.texto), r.contagem!=null ? vazio(r.inventarioConfirmado?'Linhas confirmadas: '+r.contagem:'Elementos identificados: '+r.contagem+' (não é quantidade confirmada)') : null,
      r.inventarioConfirmado?lista((r.linhas||[]).map((i,n)=>{
        const qtd=campo('externo-'+r.loja+'-'+n,'input',{type:'number',min:1,max:99,step:1,required:true});
        if(!rascunhos.has('externo-'+r.loja+'-'+n))qtd.value=i.qtd;
        return el('article',{class:'item'},el('p',{},i.id+' · '+i.vendedor+' · '+i.variante+' · '+i.qtd+' × '+reais(i.preco/100)),
          podeEditar?el('div',{class:'botoes'},el('label',{},'Nova quantidade',qtd),
            el('button',{type:'button',disabled:ed?.carregando||null,onclick:()=>{if(qtd.reportValidity())editarExternoP3(r.loja,i,Number(qtd.value));}},'Planejar alteração'),
            el('button',{type:'button',disabled:ed?.carregando||null,onclick:()=>editarExternoP3(r.loja,i,0)},'Planejar remoção')):null);
      })):null,
      ed?.loja===r.loja?el('div',{},ed.carregando?vazio('Preparando operação…'):null,ed.erro?vazio(ed.erro):null,ed.texto?vazio(ed.texto):null,
        ed.escopo&&!ed.executado&&!ed.carregando?el('div',{},vazio(ed.linha.id+' · '+ed.linha.variante+' · '+ed.linha.qtd+' → '+ed.qtd),
          el('button',{type:'button',onclick:()=>{if(confirm('Confirma esta alteração no carrinho externo?'))editarExternoP3(ed.loja,null,null,ed.escopo);}},'Confirmar alteração')):null):null,
      r.link ? linkExterno(r.link,'Abrir carrinho na loja','bt') : null) : null,
    el('div',{class:'botoes'},lojas.map(l=>el('button',{type:'button',disabled:cond?.carregando||null,onclick:()=>consultarP3('condicoes',l.id)},'Condições '+l.nome))),
    cond?.carregando?vazio('Consultando condições…'):null,cond?.erro?vazio(cond.erro):null,cond?.texto?vazio(cond.texto):null,
    cond?.resumo?el('div',{},...Object.entries({subtotal:'Subtotal',frete:'Frete',taxas:'Taxas',desconto:'Desconto',total:'Total exibido',cashback:'Cashback posterior'}).map(([k,n])=>vazio(n+': '+(cond.resumo[k]==null?'Não confirmado':reais(cond.resumo[k]/100))))):null,
    el('div',{class:'botoes'},lojas.map(l=>el('button',{type:'button',disabled:cupons?.carregando||null,onclick:()=>consultarP3('cupons',l.id)},'Consultar cupons '+l.nome))),
    cupons?.carregando?vazio('Consultando cupons…'):null,cupons?.erro?vazio(cupons.erro):null,cupons?.texto?vazio(cupons.texto):null,
    Array.isArray(cupons?.cupons)?(cupons.cupons.length?lista(cupons.cupons.map(c=>el('article',{class:'item'},el('strong',{},c.codigo),vazio(c.descricao),c.validade?vazio(c.validade):null,c.condicoes?vazio(c.condicoes):null,vazio('Elegibilidade a confirmar na loja.'),
      lojas.find(l=>l.id===cupons.loja)?.cupomHomologado&&!lojas.find(l=>l.id===cupons.loja)?.sincronizacaoPendente?el('button',{type:'button',disabled:cp?.carregando||null,onclick:()=>operarCupomP3(cupons.loja,c.codigo)},'Planejar aplicação'):null))):vazio('Nenhum cupom identificado nesta leitura.')):null,
    cp?.carregando?vazio('Conferindo cupom…'):null,cp?.erro?vazio(cp.erro):null,cp?.texto?vazio(cp.texto):null,
    cp?.escopo&&!cp.executado&&!cp.carregando?el('article',{class:'item'},vazio(cp.codigo+' · total anterior '+reais(cp.totalAntes/100)),cp.cupomAnterior?vazio('Cupom anterior: '+cp.cupomAnterior):null,
      el('button',{type:'button',onclick:()=>{if(confirm('Aplicar este cupom? A loja pode substituir o desconto atual.'))operarCupomP3(cp.loja,null,cp.escopo);}},'Confirmar cupom')):null,
    cp?.executado&&cp.total!=null?vazio('Total conferido '+reais(cp.total/100)+' · economia '+reais(cp.economia/100)):null,
    cp?.comparacao?.alternativas?.length?lista(cp.comparacao.alternativas.map(i=>el('p',{},i.codigo+' · '+reais(i.total/100)))):null);
}

function sugestoesDoGmail(loja, fazer) {
  const listaAtual = sugestoesCompras;
  const consultar = async () => {
    if (sugestoesCompras?.carregando) return;
    const token = csrf, consulta = sugestoesCompras = { carregando: true };
    recarregarTelaCompras();
    try {
      const r = await api('/api/compras/gmail', null, 180000);
      if (csrf === token && sugestoesCompras === consulta) sugestoesCompras = { itens: r.sugestoes || [], estado: r.estado || null };
    } catch (e) {
      if (csrf !== token || sugestoesCompras !== consulta) return;
      if (e.status === 401) abrirLogin('Sua sessão expirou. Entre para continuar.');
      else sugestoesCompras = { erro: e.message };
    }
    recarregarTelaCompras();
  };
  const est = listaAtual?.estado || null;
  const gmailNaoConsultado = !est || !est.ultimaTentativa;
  return dobra('compras-gmail', 'Pedidos encontrados no Gmail',
    el('p', { class: 'suave' }, 'A Ponte lê só metadados autenticados de e-mails de marketplaces e sugere pedidos para você registrar. O e-mail não traz itens nem valor; registrar não marca como pago nem mexe no estoque.'),
    el('p', { class: 'suave', role: 'status' }, [
      gmailNaoConsultado ? 'Gmail não consultado nesta sessão' : null,
      est ? 'Última tentativa: ' + (est.ultimaTentativa ? quandoLeitura(est.ultimaTentativa) : 'não informada') : null,
      est ? 'último sucesso: ' + (est.ultimoSucesso ? quandoLeitura(est.ultimoSucesso) : 'nenhum') : null,
      est?.ultimoErro ? 'falha: ' + est.ultimoErro : null,
      est?.mensagens ? quantidade(est.mensagens, 'mensagem lida', 'mensagens lidas') + ' · ' + est.novas + ' nova(s) versus ' + est.jaConhecidas + ' já conhecida(s)' : null,
    ].filter(Boolean).join(' · ')),
    el('button', { type: 'button', disabled: !!listaAtual?.carregando, onclick: consultar }, listaAtual?.erro ? 'Tentar novamente' : 'Consultar Gmail'),
    listaAtual?.carregando ? el('p', { role: 'status' }, 'Consultando o Gmail autorizado…') : null,
    listaAtual?.erro ? el('p', { class: 'erro', role: 'status' }, listaAtual.erro) : null,
    listaAtual?.itens?.length ? lista(listaAtual.itens.map((i) => el('div', { class: 'item linha' },
      el('div', {}, el('strong', {}, (loja.get(i.loja) || nomeLoja(i.loja)) + ' · ' + (i.nome || 'Pedido') + (i.numero ? ' · nº ' + i.numero : '')), i.em ? el('p', { class: 'suave' }, quandoLeitura(i.em)) : null),
      fazer('Registrar pedido do e-mail', 'importarGmail', { id: i.id }, { aoDar: () => {
        if (sugestoesCompras?.itens) sugestoesCompras = { ...sugestoesCompras, itens: sugestoesCompras.itens.filter((x) => x.id !== i.id) };
      } })))) : listaAtual?.itens ? vazio('Nenhuma sugestão nova nesta consulta.') : null);
}
function conciliarPedido(p, r, fazer) {
  const chave = 'conciliar-' + r.id;
  const tipos = { compra: 'Cobrança', nota: 'Nota fiscal', reembolso: 'Reembolso' };
  const ligado = r.conciliacao?.ligados || {};
  const fontes = r.conciliacao?.candidatos || [];
  const corpo = { pedido: p.id, registro: r.id };
  const formularios = ['compra', ...(['devolucao_pendente', 'reembolso_anotado'].includes(r.situacao) ? ['reembolso'] : [])].map((tipo) => {
    const data = campo(chave + '-' + tipo + '-data', 'input', { type: 'date', required: true });
    const valor = campo(chave + '-' + tipo + '-valor', 'input', { inputmode: 'decimal', maxlength: 10, placeholder: '0,00', required: true });
    const salvo = r.comprovantes?.[tipo];
    if (!rascunhos.has(data.dataset.foco)) data.value = salvo?.dia || '';
    if (!rascunhos.has(valor.dataset.foco)) valor.value = salvo ? (salvo.centavos / 100).toFixed(2).replace('.', ',') : '';
    const rotulos = tipo === 'compra' ? ['Data da cobrança', 'Valor cobrado'] : ['Data — ' + tipos[tipo], 'Valor — ' + tipos[tipo]];
    return el('div', { class: 'botoes' },
      el('label', {}, rotulos[0], data), el('label', {}, rotulos[1], valor),
      botao('Buscar ' + tipos[tipo].toLowerCase(), () => data.reportValidity() && valor.reportValidity() ?
        { ...corpo, acao: 'pedidoComprovante', tipo, dia: data.value, valor: valor.value } : null,
      { rota: '/api/compras', chave: chave + '-' + tipo + '-buscar', aoDar: () => limparCampos(data, valor) }));
  });
  const detalhes = (f) => el('span', {}, [tipos[f.tipo], f.dia, reais(f.centavos / 100), f.rotulo].filter(Boolean).join(' · '));
  const links = (f) => [f.nota ? atalho('hoje/documentos/' + f.nota, 'Abrir nota fiscal') : null,
    f.gasto ? atalho('dinheiro/gastos/' + f.gasto, 'Abrir gasto') : null];
  return dobra(chave, 'Comprovante e conciliação',
    el('p', { class: 'suave' }, 'Busca lançamentos existentes com loja, data e valor; o vínculo é escolha humana e não cria nem altera transações.'),
    formularios,
    Object.values(ligado).map((f) => el('div', { class: 'item' }, detalhes(f),
      f.automatico ? el('p', { class: 'suave' }, 'Vinculado pelo número do pedido no lançamento.') : null,
      f.indisponivel ? vazio('Registro original indisponível.') : null,
      el('div', { class: 'botoes' }, links(f), fazer('Desvincular', 'pedidoDesvincular', { ...corpo, tipo: f.tipo })))),
    fontes.length ? lista(fontes.map((f) => el('div', { class: 'item' }, detalhes(f),
      el('div', { class: 'botoes' }, links(f), fazer('Vincular ao pedido', 'pedidoVincular', { ...corpo, fonte: f.id }))))) :
      r.comprovantes && Object.values(ligado).length === 0 ? vazio('Nenhum lançamento corresponde à loja, ao valor e à data informados.') : null);
}

function leituraDoMarketplace(p, r) {
  if (!r.leituraLoja && !r.podeConsultarLoja) return null;
  const i = r.leituraLoja;
  const estados = { confirmed: 'Confirmado', payment_required: 'Aguardando pagamento', payment_in_process: 'Pagamento em análise',
    paid: 'Pago', partially_paid: 'Pagamento parcial', cancelled: 'Cancelado', invalid: 'Inválido',
    pending: 'Pendente', handling: 'Em preparação', ready_to_ship: 'Pronto para envio', shipped: 'Enviado',
    delivered: 'Entregue', not_delivered: 'Entrega não concluída', approved: 'Aprovado',
    in_process: 'Em análise', rejected: 'Recusado', refunded: 'Reembolsado', charged_back: 'Contestação registrada', authorized: 'Autorizado',processing:'Em preparação',returned:'Devolvido',return_requested:'Devolução solicitada',refund_pending:'Reembolso em processamento' };
  const acao = { pedido: p.id, registro: r.id };
  const reembolsado = i?.pagamentos?.length && i.pagamentos.every((pagamento) => pagamento === 'refunded');
  const encerrado = i && (i.situacao === 'cancelled' || reembolsado || (i.envio === 'delivered' && r.situacao !== 'devolucao_pendente'));
  const mostrar = (campo, valor) => valor ? el('div', {}, el('dt', {}, campo), el('dd', {}, valor)) : null;
  return dobra('pedido-loja-' + r.id, 'Situação informada pela loja',
    i ? el('dl', { class: 'indicadores' },
      mostrar('Pedido', estados[i.situacao] || 'Situação indisponível'),
      mostrar('Pagamentos', (i.pagamentos || []).map((k) => estados[k]).filter(Boolean).join(' · ')),
      mostrar('Envio', estados[i.envio] || (i.existeEnvio ? 'Situação indisponível' : 'Envio ainda sem registro')),
      mostrar('Devolução', estados[i.devolucao]||null),mostrar('Rastreamento',i.rastreio||null),
      mostrar('Última consulta', quandoLeitura(i.em))) : null,
    r.historicoLojaP3?.length?dobra('historico-loja-'+r.id,'Histórico da loja',lista(r.historicoLojaP3.slice().reverse().map(e=>el('p',{},[quandoLeitura(e.em),estados[e.situacao],estados[e.envio],estados[e.devolucao]].filter(Boolean).join(' · '))))):null,
    r.acompanharLoja ? vazio(r.falhouLoja ? 'A última consulta automática ficou indisponível. A situação acima é da leitura anterior.' :
      'Acompanhamento automático ligado.') : null,
    el('div', { class: 'botoes' },
      r.podeConsultarLoja ? botao('Consultar pedido na loja', acao, { rota: '/api/compras/pedido-loja' }) : null,
      r.acompanharLoja || (i && r.podeConsultarLoja && !encerrado) ?
        botao(r.acompanharLoja ? 'Desligar acompanhamento' : 'Acompanhar atualizações da loja',
          { ...acao, acao: 'acompanharPedidoLoja', ligado: !r.acompanharLoja }, { rota: '/api/compras' }) : null));
}

function prazoPedido(p, r) {
  const chave = 'entrega-' + r.id;
  const dia = campo(chave, 'input', { type: 'date' });
  if (!rascunhos.has(dia.dataset.foco)) dia.value = r.entregaPrevista || '';
  const daLoja = r.leituraLoja?.entregaPrevista || null;
  return dobra(chave, 'Prazo de entrega',
    el('p', { class: 'suave' }, 'Este prazo é registrado por você (anotação manual), não é confirmação da loja.'
      + (daLoja ? ' A loja informou ' + daLoja.split('-').reverse().join('/') + ' na última leitura; o valor confirmado pela loja fica em Situação informada pela loja.' : ' Nenhum prazo confirmado pela loja foi lido ainda.')),
    el('label', {}, 'Data registrada por você', dia),
    botao('Salvar prazo da entrega', () => ({ acao: 'pedidoPrazo', pedido: p.id, registro: r.id, dia: dia.value }), {
      rota: '/api/compras', chave: chave + '-salvar', aoDar: () => limparCampos(dia),
    }));
}

function confirmarRecebimento(p, r, fazer) {
  const corpo = { pedido: p.id, registro: r.id };
  const itens = (r.reposicao || []).map((i) => {
    const campoQtd = campo('repor-' + r.id + '-' + i.id, 'input', { type: 'number', min: 0, max: i.limite, step: 1 });
    return { i, campoQtd, no: el('label', {}, i.nome + ' (' + (i.qtd == null ? 'sem contagem' : i.qtd + ' em estoque') + ')', campoQtd) };
  });
  if (!itens.length) return fazer('Confirmar recebimento', 'pedidoRecebido', corpo, { pergunta: 'Você recebeu os produtos desse pedido?' });
  return dobra('receber-' + r.id, 'Confirmar recebimento e repor estoque',
    el('p', { class: 'suave' }, 'Informe quantas unidades chegaram de cada item que quer acrescentar ao estoque.'),
    el('div', { class: 'campos' }, itens.map(({ no }) => no)),
    botao('Registrar recebimento', () => {
      if (!itens.every(({ campoQtd }) => campoQtd.reportValidity())) return null;
      const repor = itens.filter(({ campoQtd }) => Number(campoQtd.value) > 0).map(({ i, campoQtd }) =>
        ({ id: i.id, atual: i.qtd, qtd: Number(campoQtd.value) }));
      return { ...corpo, acao: 'pedidoRecebido', repor };
    }, { rota: '/api/compras', chave: 'confirmar-' + r.id, pergunta: 'Registrar as quantidades recebidas?',
      aoDar: () => limparCampos(...itens.map(({ campoQtd }) => campoQtd)) }));
}

async function consultarPlanoCompra(pedido,loja,acao='planejar',escopo=null) {
  if(planoSincronizacao?.carregando)return;
  const token=csrf;
  planoSincronizacao={pedido,loja,token,carregando:true};recarregarTelaCompras();
  try{
    const r=await api('/api/compras/sincronizar',{acao,pedido,loja,...(escopo?{escopo}:{})},180000);
    if(csrf===token)planoSincronizacao={pedido,loja,token,...r,acao};
    if(acao!=='planejar'&&csrf===token)await carregarCompras();
  }catch(e){if(csrf===token){if(e.status===401)abrirLogin('Sua sessão expirou. Entre para continuar.');else planoSincronizacao={pedido,loja,token,erro:e.message};}}
  if(csrf===token)recarregarTelaCompras();
}
function painelSincronizacao(p,c){
  if(p.situacao!=='checkout_assistido')return null;
  const lojas=[...new Set(p.itens.map(i=>i.oferta.loja))];
  const r=planoSincronizacao?.pedido===p.id&&planoSincronizacao?.token===csrf?planoSincronizacao:null;
  const ck=checkoutP3?.pedido===p.id&&checkoutP3?.token===csrf?checkoutP3:null;
  const cep=campo('checkout-cep-'+p.id,'input',{inputmode:'numeric',maxlength:9,pattern:'[0-9]{5}-?[0-9]{3}',placeholder:'00000-000'});
  return dobra('sincronizar-'+p.id,'Sincronizar carrinho na loja',
    vazio('Somente adições verificadas, sem finalizar compra ou pagamento.'),
    el('div',{class:'botoes'},lojas.map(id=>{
      const l=c.capacidade.find(x=>x.id===id);
      if(l?.sincronizacaoPendente)return el('button',{type:'button',onclick:()=>consultarPlanoCompra(p.id,id,'reconciliar')},'Conferir resultado '+l.nome);
      return l?.sincronizacaoHomologada?el('button',{type:'button',onclick:()=>consultarPlanoCompra(p.id,id)},'Planejar '+l.nome):vazio((l?.nome||id)+': sincronização ainda não homologada.');
    })),
    r?.carregando?vazio('Consultando a loja…'):null,r?.erro?vazio(r.erro):null,
    r?.texto?vazio(r.texto):null,
    el('label',{},'CEP para conferir destino (opcional)',cep),
    el('div',{class:'botoes'},lojas.filter(id=>c.capacidade.find(l=>l.id===id)?.sincronizacaoHomologada).map(id=>el('button',{type:'button',disabled:ck?.carregando||null,onclick:()=>{if(cep.reportValidity())consultarP3('checkout',id,p.id,cep.value||null);}},'Conferir checkout '+id))),
    ck?.carregando?vazio('Conferindo…'):null,ck?.erro?vazio(ck.erro):null,ck?.texto?vazio(ck.texto):null,ck?.ok?vazio(ck.destinoConfirmado?'CEP confirmado na leitura.':'Destino não confirmado; confira o endereço na loja.'):null,
    ck?.condicoes?vazio('Total exibido: '+reais(ck.condicoes.total/100)):null,
    ck?.pagamentos?lista(Object.entries({pix:'Pix',aVista:'Cartão à vista',parcelado:'Total parcelado'}).filter(([k])=>ck.pagamentos[k]!=null).map(([k,n])=>el('p',{},n+' · '+reais(ck.pagamentos[k]/100)+(k==='parcelado'?' em '+ck.pagamentos.parcelas+' vezes':'')))):null,
    ck?.ok&&ck.link?linkExterno(ck.link,'Abrir loja para pagar manualmente','bt'):null,
    r?.acao==='planejar'&&r.faltantes?.length?el('div',{},lista(r.faltantes.map(i=>el('p',{},i.qtd+' × '+i.nome+' · '+i.vendedor+' · variante '+i.variante+' · '+reais(i.preco/100)))),
      el('button',{type:'button',onclick:()=>{if(confirm('Adicionar somente os itens acima? Nenhum pagamento será feito.'))consultarPlanoCompra(p.id,r.loja,'executar',r.escopo);}},'Autorizar adições')):null);
}
function cashbackPedidoP3(p,r){
  const k='cashback-'+r.id, c=r.cashbackP3;
  const valor=campo(k+'-valor','input',{inputmode:'decimal',maxlength:10,placeholder:'0,00',required:true});
  const dia=campo(k+'-dia','input',{type:'date'});
  const cond=campo(k+'-cond','input',{maxlength:240,placeholder:'Condições do benefício'});
  const corpo={acao:'pedidoCashback',pedido:p.id,registro:r.id};
  const previsto=!c||c.situacao==='previsto';
  return dobra(k,'Cashback',
    vazio('Benefício posterior: previsão não é valor efetivado nem entrada bancária, e não é subtraído da compra.'),
    c?vazio(({previsto:'previsto (não efetivado)',creditado:'creditado',nao_creditado:'não creditado'}[c.situacao]||c.situacao.replaceAll('_',' '))+' · '+reais((c.creditado??c.valor)/100)+(c.validade?' · prazo/validade '+c.validade:'')+(c.condicoes?' · '+c.condicoes:'')):null,
    previsto?el('div',{class:'campos'},el('label',{},'Valor do cashback (R$)',valor),el('label',{},c?'Data do crédito ou validade':'Validade (opcional)',dia),el('label',{},'Condições',cond),
      botao('Registrar previsão',()=>valor.reportValidity()?{...corpo,etapa:'previsto',valor:valor.value,validade:dia.value,condicoes:cond.value}:null,{rota:'/api/compras',chave:k+'-prev'}),
      c?botao('Confirmar crédito',()=>valor.reportValidity()&&dia.value?{...corpo,etapa:'creditado',valor:valor.value,dia:dia.value}:null,{rota:'/api/compras',chave:k+'-cred',pergunta:'Você conferiu o crédito efetivamente recebido?'}):null,
      c?botao('Registrar não creditado',{...corpo,etapa:'nao_creditado'},{rota:'/api/compras',pergunta:'Confirma que o benefício não foi creditado?'}):null):null);
}
/** Troca termos técnicos por palavras do dia a dia (telas de compras e lojas). */
function textoSimples(t) {
  return String(t || '')
    .replace(/\bfallback\b/gi, 'alternativa').replace(/\bAPIs?\b/g, 'integração oficial').replace(/\bMFA\b/g, 'código de verificação')
    .replace(/\bCAPTCHA\b/gi, 'verificação "não sou robô"').replace(/homologa[çc][ãa]o dos seletores/gi, 'teste da leitura do site')
    .replace(/contratos? n[ãa]o homologados?/gi, 'ainda não testado').replace(/\bn[ãa]o homologad[oa]s?\b/gi, 'ainda não testado')
    .replace(/\bhomologad[oa]s?\b/gi, 'testado').replace(/\bhomologa[çc][ãa]o\b/gi, 'teste').replace(/\(?a validar no S20\)?/gi, '(ainda não testado)')
    .replace(/\bscraping\b/gi, 'leitura do site').replace(/\bseletores\b/gi, 'leitura do site').replace(/\s{2,}/g, ' ').trim();
}
/** Nome legível de uma compra: o produto principal (ou a loja) e a data, nunca o código interno. */
function tituloDaCompra(p, loja) {
  const r0 = (p.registros || [])[0];
  const nomeLoja = r0 ? loja.get(r0.loja) || r0.loja : p.itens[0] ? loja.get(p.itens[0].oferta.loja) : null;
  const prod = p.itens.length ? (p.itens[0].oferta.nome || p.itens[0].nome) + (p.itens.length > 1 ? ' e mais ' + (p.itens.length - 1) : '') : null;
  const quando = (r0 && r0.em) || p.preparadoEm || p.criadoEm;
  const data = quando ? new Date(quando).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : null;
  return [prod || (p.origem === 'gmail' ? 'Compra' : 'Revisão de compra') + (nomeLoja ? ' na ' + nomeLoja : ''), prod && nomeLoja ? nomeLoja : null, data].filter(Boolean).join(' · ');
}
function revisoesDeCompra(c, loja, fazer, id) {
  const rotulos = { aguardando_autorizacao: 'Para revisar', checkout_assistido: 'Checkout assistido', expirado: 'Revisão vencida',
    pedido_anotado: 'Pedido anotado', cancelado: 'Revisão cancelada', anotado: 'Pedido anotado', recebido: 'Recebido',
    devolucao_pendente: 'Devolução pendente', reembolso_anotado: 'Reembolso anotado' };
  const estadosComLinks = new Set(['checkout_assistido', 'pedido_anotado']);
  const cards = (c.pedidos || []).filter((p) => !id || p.id === id).map((p) => {
    const seletor = campo('pedido-loja-' + p.id, 'select', { 'aria-label': 'Loja do comprovante' });
    const lojas = [...new Set(p.itens.map((i) => i.oferta.loja))];
    seletor.append(...lojas.map((k) => el('option', { value: k }, loja.get(k))));
    seletor.value = rascunhos.get(seletor.dataset.foco) || lojas[0];
    const numero = campo('pedido-numero-' + p.id, 'input', { maxlength: 48, placeholder: 'Número do comprovante' });
    const rastreio = campo('pedido-rastreio-' + p.id, 'input', { maxlength: 13, placeholder: 'Código dos Correios (opcional)' });
    const registros = (p.registros || []).map((r) => {
      const corpo = { pedido: p.id, registro: r.id };
      return el('article', { class: 'item' },
        el('div', { class: 'linha' }, el('strong', {}, (loja.get(r.loja) || nomeLoja(r.loja)) + ' · ' + (p.itens[0]?.nome || p.itens[0]?.oferta?.nome || 'Pedido') + (r.numero ? ' · nº ' + r.numero : '') + (r.em ? ' · ' + new Date(r.em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '')), etiqueta(rotulos[r.situacao] || r.situacao, 'neutro')),
        el('div', { class: 'botoes' },
          r.rastreio ? linkExterno('https://rastreamento.correios.com.br/app/index.php?objetos=' + encodeURIComponent(r.rastreio), 'Rastrear nos Correios', 'bt') : null,
          r.linkLoja ? linkExterno(r.linkLoja, 'Ver meus pedidos na ' + (loja.get(r.loja) || nomeLoja(r.loja)), 'bt') : null,
          ['anotado', 'recebido'].includes(r.situacao) ? fazer('Acompanhar devolução', 'pedidoDevolucao', corpo) : null,
          r.situacao === 'devolucao_pendente' ? fazer('Anotar reembolso', 'pedidoReembolso', corpo, { pergunta: 'Você confirmou o reembolso com a loja ou no extrato?' }) : null),
        r.entregaPrevista ? el('p', { class: 'suave' }, 'Entrega prevista: ' + r.entregaPrevista.split('-').reverse().join('/')) : null,
        r.situacao === 'anotado' ? prazoPedido(p, r) : null,
        r.situacao === 'anotado' ? confirmarRecebimento(p, r, fazer) : null,
        leituraDoMarketplace(p, r),
        cashbackPedidoP3(p,r),
        conciliarPedido(p, r, fazer));
    });
    const numerosPedido = (p.registros || []).map((r) => r.numero).filter(Boolean);
    return el('article', { class: 'item' },
      el('div', { class: 'linha' }, el('strong', {}, tituloDaCompra(p, loja)), etiqueta(rotulos[p.situacao] || p.situacao, 'neutro')),
      el('p', { class: 'suave' }, ['Origem: ' + (p.origem === 'gmail' ? 'e-mail de confirmação' : 'revisão/carrinho'), numerosPedido.length ? 'nº ' + numerosPedido.join(', ') : 'número do pedido não informado'].join(' · ')),
      p.origem === 'gmail' && !p.itens.length ? el('p', { class: 'suave' }, 'Veio do e-mail de confirmação da loja, que não traz os itens nem o valor. Para ver, abra o pedido na loja.') : null,
      (id ? el.bind(null, 'div', {}) : dobra.bind(null, 'revisao-' + p.id, 'Ver itens e etapas'))(
        lista(p.itens.map((i) => el('div', { class: 'item' },
          el('div', { class: 'linha' }, el('strong', { class: 'nome' }, i.qtd + ' × ' + (i.oferta.nome || i.nome)),
            el('span', {}, reais((i.qtd * i.oferta.preco) / 100))),
          el('p', { class: 'suave' }, [loja.get(i.oferta.loja) || nomeLoja(i.oferta.loja), i.oferta.similar ? 'Anúncio similar' : '', i.oferta.leitura ? 'Conferido ' + quandoLeitura(i.oferta.leitura) : 'Sem conferência recente'].filter(Boolean).join(' · ')),
          i.oferta.url ? linkExterno(i.oferta.url, 'Abrir anúncio oficial', 'bt') : null))),
        Object.entries(p.condicoes || {}).map(([k, g]) => el('div', { class: 'item' },
          el('strong', {}, loja.get(k)), Number.isSafeInteger(g.total) ?
            vazio('Total informado na revisão: ' + reais(g.total / 100)) : null, totaisPorPagamento(g))),
        c.siteDasLojas ? painelSincronizacao(p,c) : null,
        registros.length ? lista(registros) : null,
        p.itens.length && estadosComLinks.has(p.situacao) ? dobra('anotar-' + p.id, 'Anotar uma compra feita na loja',
          el('div', { class: 'campos' }, el('label', {}, 'Loja', seletor), el('label', {}, 'Número do pedido', numero),
            el('label', {}, 'Rastreio dos Correios', rastreio)),
          botao('Registrar comprovante', () => ({ acao: 'pedidoAnotar', pedido: p.id, loja: seletor.value, numero: numero.value, rastreio: rastreio.value }),
            { rota: '/api/compras', chave: 'pedido-registrar-' + p.id, aoDar: () => limparCampos(numero, rastreio) })) : null,
        el('div', { class: 'botoes' },
          c.siteDasLojas && p.podeAutorizar && p.exigeConferencia ? botao('Conferir anúncios ao vivo', { pedido: p.id }, { rota: '/api/compras/conferir-revisao', pergunta: 'Consultar preço, vendedor e disponibilidade nas lojas? Nenhuma compra será feita.' }) : null,
          p.conferenciaViva ? el('p', { class: 'suave' }, 'Conferência: ' + quandoLeitura(p.conferenciaViva.em) + ' · não inclui total final, endereço ou pagamento.') : null,
          c.siteDasLojas && p.podeAutorizar ? fazer('Liberar anúncios para checkout', 'autorizar', { pedido: p.id },
            { classe: 'on', pergunta: 'Abrir os anúncios desta revisão? Confira frete, variante, estoque, prazo e valor final na loja.' }) : null,
          ['aguardando_autorizacao', 'checkout_assistido', 'expirado'].includes(p.situacao) ?
            fazer('Cancelar revisão', 'cancelarRevisao', { pedido: p.id }, { pergunta: 'Cancelar esta revisão local?' }) : null)));
  });
  if (id) {
    const voltar = rascunhos.get('voltar-pedido') || 'casa/compras';
    return secao('revisoes-compra', 'Pedido', atalho(voltar, voltar === 'casa/encomendas' ? 'Voltar às encomendas' : 'Voltar para carrinho e compras'),
      cards.length ? lista(cards) : vazio('Esta revisão saiu do histórico de compras.'));
  }
  return secao('revisoes-compra', 'Revisão e pedidos',
    el('p', { class: 'suave' }, 'Você conclui a compra, o pagamento e a devolução no app da loja. Use esta seção para revisar itens e acompanhar o que registrar.'),
    c.siteDasLojas && c.itens.length ? fazer('Preparar revisão', 'preparar', {}, { classe: 'on' }) : null,
    sugestoesDoGmail(loja, fazer),
    cards.length ? lista(cards) : vazio('Nenhuma revisão registrada.'));
}

function consultaDaOferta(oferta) {
  if (!painelCompras?.dados?.siteDasLojas) return null; // sem o site das lojas: nem consulta ao vivo nem frete
  if (!oferta.podeConferir && !['amazon','mercadoLivre','shopee'].includes(oferta.loja)) return null;
  const resultado = el('p', { class: 'suave', role: 'status' });
  const consultar = el('button', { type: 'button', onclick: async () => {
    consultar.disabled = true;
    resultado.textContent = 'Consultando o catálogo…';
    try {
      const r = await api('/api/compras/oferta?id=' + oferta.id);
      const situacoes = { active: 'Anúncio ativo', paused: 'Anúncio pausado', closed: 'Anúncio encerrado', under_review: 'Anúncio em revisão', inactive: 'Anúncio inativo' };
      resultado.textContent = [reais(r.preco / 100), situacoes[r.situacao], 'conferido ' + quandoLeitura(r.leitura),
        r.preco !== oferta.preco ? 'O preço mudou. Confira o total no anúncio.' : ''].filter(Boolean).join(' · ');
    } catch (e) {
      if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.');
      resultado.textContent = e.status ? e.message : 'Consulta indisponível agora.';
    } finally { consultar.disabled = false; }
  } }, 'Consultar preço na loja');
  const cep = el('input', { inputmode: 'numeric', autocomplete: 'postal-code', maxlength: 9, required: true, pattern: '[0-9]{5}-?[0-9]{3}' });
  const frete = el('div', { class: 'suave', role: 'status' });
  const cotar = el('button', { type: 'submit' }, 'Consultar frete');
  const formulario = el('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    cotar.disabled = true;
    frete.textContent = 'Consultando opções para uma unidade…';
    try {
      const r = await api('/api/compras/frete', { id: oferta.id, cep: cep.value }, 105000);
      frete.replaceChildren(...(r.opcoes.length ? [el('ul', {}, r.opcoes.map((o) => el('li', {}, [
        o.nome, reais(o.custo / 100), o.data ? 'Estimativa ' + o.data.split('-').reverse().join('/') : o.prazo ? 'Prazo '+o.prazo.min+'–'+o.prazo.max+' dias'+(o.prazo.uteis?' úteis':'') : '',
      ].filter(Boolean).join(' · '))))] : [vazio('A loja não retornou uma opção de frete para este CEP.')]));
    } catch (e) {
      if (e.status === 401) return abrirLogin('Sua sessão expirou. Entre para continuar.');
      frete.textContent = e.status ? e.message : 'Consulta indisponível agora.';
    } finally { cotar.disabled = false; }
  } }, el('div', { class: 'botoes' }, el('label', {}, 'CEP de entrega', cep), cotar), frete);
  const conferirViva=oferta.fonte==='navegador'?el('button',{type:'button',onclick:async()=>{
    const token=csrf,origem=cotacaoCompras;conferirViva.disabled=true;resultado.textContent='Conferindo identidade e preço…';
    try{
      const r=await api('/api/compras/oferta-viva',{id:oferta.id},105000);
      if(csrf!==token||cotacaoCompras!==origem)return;
      cotacaoCompras={...origem,ofertasAoVivo:(origem.ofertasAoVivo||[]).map(o=>o.id===oferta.id?r.oferta:o)};
      avisar(r.texto);recarregarTelaCompras();
    }catch(e){if(csrf===token){if(e.status===401)abrirLogin('Sua sessão expirou.');else resultado.textContent=e.message;}}
    finally{conferirViva.disabled=false;}
  }},'Conferir vendedor, variante e preço'):null;
  return el('div', {}, oferta.podeConferir?consultar:conferirViva, resultado, dobra('frete-' + oferta.id, 'Frete para uma unidade', formulario));
}

const PAGAMENTOS_CARRINHO = { pix: 'Pix', aVista: 'Cartão à vista', parcelado: 'Cartão parcelado' };

function totaisPorPagamento(g) {
  const p = g.pagamentos || {};
  return Object.entries(PAGAMENTOS_CARRINHO).flatMap(([id, forma]) => Number.isSafeInteger(p[id]) ? [
    el('p', { class: 'suave' }, forma + ' · ' + reais(p[id] / 100) +
      (id === 'parcelado' && p.parcelas ? ' em ' + p.parcelas + ' vezes' : '')),
  ] : []);
}

function compararPagamentoCarrinho(c) {
  if (!c.cenarios?.length) return null;
  return secao('pagamentos-carrinho', 'Comparar pagamentos do carrinho',
    el('p', { class: 'suave' }, 'Comparação dos totais informados, sem comprovar limite, elegibilidade ou valor final. Confira antes de pagar.'),
    lista(c.cenarios.map(({ id, nome, total, escolhas }, i) => el('article', { class: 'item linha' },
      el('div', {}, el('strong', {}, nome),
        i && total > c.cenarios[0].total ? vazio(reais((total - c.cenarios[0].total) / 100) + ' a mais que ' + c.cenarios[0].nome) : null,
        id === 'misto' && escolhas?.length ? el('ul', {}, escolhas.map((e) => el('li', {},
          (c.capacidade.find((l) => l.id === e.loja)?.nome || e.loja) + ': ' + e.nome + ' ' + reais(e.total / 100) +
          (e.parcelas ? ' em ' + e.parcelas + ' vezes' : '')))) : null,
        id === 'pix' && numeroDisponivel(c.disponivel) ?
          vazio('Disponível estimado depois do Pix: ' + reais((c.disponivel - total) / 100)) : null),
      el('span', { class: 'valor' }, reais(total / 100))))));
}

function valoresPorLoja(g, nome, revisao) {
  const chave = 'custos-' + g.loja;
  const campos = [['frete', 'Frete'], ['taxas', 'Taxas'], ['desconto', 'Desconto']].map(([k, rotulo]) => {
    const c = campo(chave + '-' + k, 'input', { inputmode: 'decimal', maxlength: 10, placeholder: 'A confirmar' });
    if (!rascunhos.has(c.dataset.foco)) c.value = Number.isSafeInteger(g[k]) ? (g[k] / 100).toFixed(2).replace('.', ',') : '';
    return { k, c, no: el('label', {}, rotulo, c) };
  });
  const pagamentos = Object.entries(PAGAMENTOS_CARRINHO).map(([k, forma]) => {
    const c = campo(chave + '-' + k, 'input', { inputmode: 'decimal', maxlength: 10, placeholder: 'A confirmar' });
    const valor = g.pagamentos?.[k];
    if (!rascunhos.has(c.dataset.foco)) c.value = Number.isSafeInteger(valor) ? (valor / 100).toFixed(2).replace('.', ',') : '';
    return { k, c, no: el('label', {}, 'Total no ' + forma, c) };
  });
  const parcelas = campo(chave + '-parcelas', 'input', { type: 'number', min: 2, max: 24, step: 1 });
  if (!rascunhos.has(parcelas.dataset.foco)) parcelas.value = g.pagamentos?.parcelas ?? '';
  return el('article', { class: 'item' },
    el('div', { class: 'linha' }, el('strong', {}, nome), el('span', {}, 'Subtotal ' + reais(g.subtotal / 100))),
    el('p', { class: 'suave' }, g.total === null ? 'Total a confirmar' : 'Total informado: ' + reais(g.total / 100)),
    totaisPorPagamento(g),
    g.em ? el('p', { class: 'suave' }, 'Atualizado ' + quandoLeitura(g.em)) : null,
    dobra(chave, 'Registrar valores da loja',
      el('p', { class: 'suave' }, 'Use zero quando a loja confirmar que não há cobrança ou desconto. Deixe o campo em branco enquanto faltar o valor.'),
      el('div', { class: 'campos' }, campos.map(({ no }) => no)),
      el('p', { class: 'suave' }, 'Para comparar pagamentos, informe os valores finais da loja, já com frete, taxas e descontos.'),
      el('div', { class: 'campos' }, pagamentos.map(({ no }) => no), el('label', {}, 'Quantidade de parcelas', parcelas)),
      botao('Salvar valores', () => parcelas.reportValidity() ? ({
        acao: 'condicoes', loja: g.loja, revisao, ...Object.fromEntries(campos.map(({ k, c }) => [k, c.value])),
        pagamentos: { ...Object.fromEntries(pagamentos.map(({ k, c }) => [k, c.value])), parcelas: parcelas.value },
      }) : null, { rota: '/api/compras', chave: chave + '-salvar', aoDar: () => limparCampos(...[...campos, ...pagamentos].map(({ c }) => c), parcelas) })));
}

/** Resultado da busca nos apps em cartões por produto e loja, em vez de um parágrafo único. */
function resultadoPesquisaApps(r, loja = new Map()) {
  const itens = r.appsResultado?.itens || [];
  if (!itens.length) return el('p', { class: 'quebra' }, r.textoApps || '');
  return el('div', {},
    itens.map((it) => el('div', { class: 'casa-pesquisa-apps' },
      el('h4', { class: 'nome' }, maiuscula(it.termo)),
      (it.porLoja || []).length ? (it.porLoja || []).map((o) => el('article', { class: 'item' },
        el('div', { class: 'preco-topo' }, el('strong', { class: 'preco-principal' }, reais(o.preco)),
          o.unitario ? el('span', { class: 'preco-referencia' }, reais(o.unitario.valor) + ' por ' + o.unitario.rotulo) : null),
        el('p', { class: 'suave' }, (loja.get(o.loja) || nomeLoja(o.loja)) + ' · ' + (o.produto || it.termo) + ' · ' + (o.frete === 0 ? 'frete grátis' : Number.isFinite(o.frete) ? 'frete ' + reais(o.frete) : 'frete não informado') + (o.kit ? ' · é kit' : '')),
        el('div', { class: 'botoes' }, o.link ? linkExterno(o.link, ['anuncio', 'produto'].includes(o.linkTipo) ? 'Ver anúncio' : 'Ver busca na loja', 'bt') : null)))
        : it.melhor ? el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, it.melhor.produto), el('strong', {}, reais(it.melhor.preco))))
        : el('p', { class: 'suave' }, it.semOfertaAdequada ? 'Sem anúncio compatível com a marca, o tipo e a medida do pedido.' : (it.texto || 'Sem oferta nos apps.'))),
      (it.lojasResultado || []).length ? el('p', { class: 'suave' }, it.lojasResultado.map((l) => nomeLoja(l.loja) + ': ' + (l.estado === 'ok' ? 'preço compatível' : l.estado === 'sem_resultado' ? (l.motivo || 'sem resultado') : 'falha (' + (l.motivo || 'sem resposta') + ')')).join(' · ')) : null,
    ),
    el('p', { class: 'suave' }, 'Links válidos ficam salvos em Casa › Links para comprar.'));
}

/** O que cada loja permite: o que a Ponte faz e o que fica com você, por loja. Mora em Robô › Ajustes e na janela de Pedidos (f11-3). */
function capacidadesDasLojas(c) {
  const lojas = c.capacidade || [];
  const valorDe = (l, nome) => { const m = (l.matriz || []).find((x) => x.nome === nome); return m ? textoSimples(String(m.estado || '').replace(new RegExp('^\\s*' + String(nome).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:\\s*', 'i'), '')) : ''; };
  const etapas = [...new Set(lojas.flatMap((l) => (l.matriz || []).map((m) => m.nome)))];
  const comuns = etapas.filter((nome) => lojas.every((l) => valorDe(l, nome) === valorDe(lojas[0], nome)));
  const diferentes = etapas.filter((nome) => !comuns.includes(nome));
  const fazDe = (l, nomes) => (l.matriz || []).filter((m) => nomes.includes(m.nome) && !/^(?:Você|No site|No app)/i.test(String(m.estado || '')));
  const voceDe = (l, nomes) => (l.matriz || []).filter((m) => nomes.includes(m.nome) && /^(?:Você|No site|No app)/i.test(String(m.estado || '')));
  const listaCurta = (itens) => el('ul', { class: 'casa-fontes' }, itens.map((m) => el('li', {}, m.nome + ': ' + textoSimples(String(m.estado || '')))));
  return dobra('compras-capacidades', 'O que cada loja permite',
    el('p', { class: 'suave' }, 'Regras comuns a todas as lojas e diferenças reais; o que depende de você ou do app fica escrito, sem prometer automação nem carrinho externo.'),
    lojas.some((l) => l.verificacao) ? lista(lojas.filter((l) => l.verificacao).map((l) => el('article', { class: 'item' },
      el('strong', {}, l.nome), el('p', { class: 'suave' }, 'Login na loja: ' + textoSimples(String(l.verificacao.estado || '').replaceAll('_', ' ')) + (l.verificacao.verificadoEm ? ' · conferido ' + quandoLeitura(l.verificacao.verificadoEm) : ''))))) : null,
    comuns.length ? el('div', { class: 'item' }, el('strong', {}, 'Comum a todas:'),
      el('div', { class: 'casa-capacidade-listas' },
        el('div', {}, el('h4', {}, 'A Ponte faz'), listaCurta(fazDe(lojas[0], comuns))),
        el('div', {}, el('h4', {}, 'Você faz no aplicativo'), listaCurta(voceDe(lojas[0], comuns))))) : null,
    diferentes.length ? el('div', { class: 'casa-matriz-rolagem' }, el('div', { class: 'casa-matriz casa-capacidades' },
      el('p', { class: 'suave' }, 'Diferenças por loja:'),
      lojas.map((l) => el('article', { class: 'item casa-capacidade-loja' },
        el('strong', {}, l.nome),
        el('div', { class: 'casa-capacidade-listas' },
          el('div', {}, el('h4', {}, 'A Ponte faz'), listaCurta(fazDe(l, diferentes))),
          el('div', {}, el('h4', {}, 'Você faz no aplicativo'), listaCurta(voceDe(l, diferentes)))))))) : null);
}
/** `parte`: '' = tudo (como antes); 'lista' = tudo menos "Comparar lojas"; 'comparar' = só "Comparar lojas" (f08: ele mora em Onde comprar). */
function abaCarrinho(id, parte = '') {
  const { dados: c, erro } = painelCompras.id === id ? painelCompras : {};
  const consultarNovamente = el('button', { type: 'button', onclick: () => carregarCompras() }, 'Atualizar carrinho');
  if (!c) return secao('carrinho', 'Carrinho', erro ? vazio('Carrinho indisponível agora.') : vazio('Carregando carrinho…'), erro ? consultarNovamente : null);
  const loja = new Map(c.capacidade.map((l) => [l.id, l.nome]));
  const fazer = (rotulo, acao, args = {}, opcoes = {}) => botao(rotulo, { acao, revisao: c.revisao, ...args }, { rota: '/api/compras', ...opcoes });
  if (id) return revisoesDeCompra(c, loja, fazer, id);
  const nome = campo('carrinho-nome', 'input', { maxlength: 120, placeholder: 'Nome do produto', list: 'carrinho-produtos' });
  const listaCatalogo = el('datalist', { id: 'carrinho-produtos' }, (c.catalogo || []).map((e) => el('option', { value: e.nome }, [e.marca, e.qtdPacote != null ? String(e.qtdPacote).replace('.', ',') + ' ' + (e.unPacote || 'un') : null].filter(Boolean).join(' · '))));
  const qtd = campo('carrinho-qtd', 'input', { type: 'number', min: 1, max: 99, step: 1, required: true });
  if (!rascunhos.has('carrinho-qtd')) qtd.value = '1';
  const un = campo('carrinho-un', 'select', { 'aria-label': 'Unidade escolhida' });
  un.append(...[['', 'Unidade do cadastro (se houver)'], ['un', 'Unidade'], ['pacote', 'Pacote'], ['kg', 'Quilo'], ['g', 'Grama'], ['l', 'Litro'], ['ml', 'Mililitro']].map(([k, r]) => el('option', { value: k }, r)));
  const adicionar = botao('Adicionar item', () => qtd.reportValidity() ? { acao: 'adicionar', revisao: c.revisao, nome: nome.value, qtd: qtd.value, ...(un.value ? { un: un.value } : {}) } : null,
    { chave: 'carrinho-adicionar', rota: '/api/compras', classe: 'on', aoDar: () => limparCampos(nome, qtd) });
  const itens = c.itens.map((i) => {
    const chave = 'carrinho-qtd-' + i.id;
    const numero = campo(chave, 'input', { type: 'number', min: 1, max: 99, step: 1, required: true });
    if (!rascunhos.has(chave)) numero.value = i.qtd;
    return el('article', { class: 'item' }, el('div', { class: 'linha' },
      el('strong', { class: 'nome' }, i.nome), el('strong', {}, i.previsto === null ? 'Preço a definir' : reais(i.previsto / 100))),
      el('p', { class: 'suave' }, [i.qtd == null ? 'Quantidade a comprar: quantidade a confirmar' : 'Quantidade a comprar: ' + i.qtd, ' × ' + i.nome + ' (' + (i.un || 'unidade') + ')',
        i.qtdPacote != null ? 'pacote do cadastro: ' + i.qtdPacote + ' ' + (i.unPacote || 'un') : null,
        i.conteudoTotal != null ? 'conteúdo total: ' + i.conteudoTotal + ' ' + (i.unPacote || 'un') : null].filter(Boolean).join(' · ')),
      el('p', { class: 'suave' }, i.oferta
        ? 'Preço do pacote ' + reais(i.oferta.preco / 100) + ' · total parcial ' + reais(i.previsto / 100)
        : 'Preço do pacote a definir (não entra no subtotal)'),
      i.ofertaIncompativel ? el('p', { class: 'suave erro' }, 'Anúncio incompatível com o item (' + i.ofertaIncompativel + '); o preço fica fora do subtotal.') : null,
      i.oferta ? el('p', { class: 'suave' }, [loja.get(i.oferta.loja) || nomeLoja(i.oferta.loja), i.oferta.nome !== i.nome ? 'anúncio: ' + i.oferta.nome : null,
        i.oferta.similar ? 'Anúncio similar' : null, i.oferta.kit ? 'é kit, confira a quantidade' : null,
        i.atualizado ? 'Conferido ' + quandoLeitura(i.oferta.leitura) : 'Preço sem conferência recente'].filter(Boolean).join(' · ')) : null,
      el('div', { class: 'botoes' }, el('label', {}, 'Quantidade', numero),
        botao('Salvar quantidade', () => numero.reportValidity() ? { acao: 'quantidade', revisao: c.revisao, id: i.id, qtd: numero.value } : null,
          { chave: 'carrinho-salvar-' + i.id, rota: '/api/compras', aoDar: () => limparCampos(numero) }),
        // f08: "Comparar lojas" mora em Onde comprar; na Lista para comprar o botão leva até lá com o produto já escrito
        parte === 'lista' ? el('a', { href: '#casa/onde-comprar', class: 'bt', onclick: () => { rascunhos.set('compras-busca', i.nome); rascunhos.set('compras-pesquisa', i.nome); abertos.add('casa-comparar-lojas'); } }, 'Comparar lojas') :
        el('button', { type: 'button', class: 'bt', onclick: () => { rascunhos.set('compras-busca', i.nome); rascunhos.set('compras-pesquisa', i.nome); q.value = i.nome; q.scrollIntoView({ block: 'center' }); q.focus(); } }, 'Comparar lojas'),
        fazer('Tirar', 'remover', { id: i.id }, { pergunta: 'Tirar “' + i.nome + '” do carrinho?' })));
  });
  const q = campo('compras-pesquisa', 'input', { type: 'search', minlength: 2, maxlength: 120, required: true, 'aria-label': 'Produto para pesquisar' });
  const r = cotacaoCompras;
  const montarOfertas = (listaOfertas) => (listaOfertas || []).map((o) => {
    const seletor = campo('compras-destino-' + o.id, 'select', { 'aria-label': 'Item do carrinho para vincular à oferta' });
    seletor.append(el('option', { value: '' }, 'Adicionar novo item'),
      ...c.itens.map((i) => el('option', { value: String(i.id) }, 'Usar em ' + i.nome)));
    seletor.value = rascunhos.get('compras-destino-' + o.id) || '';
    return el('article', { class: 'item' }, el('div', { class: 'linha' }, el('strong', { class: 'nome' }, o.nome), el('strong', {}, reais(o.preco / 100))),
      el('p', { class: 'suave' }, [loja.get(o.loja) || nomeLoja(o.loja), o.fonte === 'navegador' ? 'Ao vivo · variante a conferir' : o.similar ? 'Produto similar' : '', o.leitura ? 'Conferido ' + quandoLeitura(o.leitura) : 'Preço sem conferência recente',
        o.unitario === null ? '' : reais(o.unitario / 100) + ' por ' + o.unidade].filter(Boolean).join(' · ')),
      o.fonte === 'navegador' ? el('p', { class: 'suave' }, ['Vendedor: '+(o.vendedor||'a conferir'),'Variante: '+(o.variante||'a conferir'),o.disponivel===true?'Estoque indicado':o.disponivel===false?'Indisponível':'Estoque não confirmado'].join(' · ')) : null,
      o.fonte === 'navegador' ? el('p', { class: 'suave' }, [o.frete === 0 ? 'Frete grátis' : o.frete != null ? 'Frete ' + reais(o.frete / 100) + ' · total ' + reais((o.preco + o.frete) / 100) : 'Frete a confirmar no anúncio', o.entrega, o.freteCondicao].filter(Boolean).join(' · ')) : null,
      consultaDaOferta(o),
      o.historico?.length > 1 ? el('p', { class: 'suave' }, 'Últimas leituras: ' + o.historico.slice(-3).map(h=>reais(h.preco/100)).join(' · ')) : null,
      el('div', { class: 'botoes' }, linkExterno(o.url, 'Ver anúncio', 'bt'), seletor, botao('Escolher esta oferta', () => {
        if (o.disponivel === false) { avisar('Anúncio indisponível.', true); return null; }
        if (o.similar && !confirm('Usar o produto similar “' + o.nome + '”? Confira a variante e a embalagem.')) return null;
        return { acao: seletor.value ? 'escolher' : 'adicionar', oferta: o.id, revisao: c.revisao, id: seletor.value, qtd: 1 };
      }, { rota: '/api/compras', chave: 'compras-oferta-' + o.id })));
  });
  const blocos = [
    secao('carrinho', 'Carrinho de planejamento (interno)',
      el('p', { class: 'suave' }, 'Este é o carrinho interno de planejamento, não o carrinho da loja. O subtotal conhecido é uma referência; a compra, o frete final e o pagamento continuam no app da loja.'),
      erro ? el('div', { class: 'cartao' }, vazio('Exibindo a última leitura do carrinho.'), consultarNovamente) : null,
      el('div', { class: 'resumo-areas' },
        el('div', { class: 'cartao' }, el('strong', {}, 'Subtotal conhecido'),
          el('p', { class: 'g' }, !c.itens.length ? 'Sem itens planejados' : c.itens.length > c.semPreco ? reais(c.subtotal / 100) : 'A definir'),
          el('p', { class: 'suave' }, !c.itens.length
            ? 'Nenhum item planejado: não há custo de reposição enquanto o carrinho estiver vazio.'
            : [c.semPreco ? quantidade(c.semPreco, 'item sem preço', 'itens sem preço') : '', c.desatualizados ? quantidade(c.desatualizados, 'preço a conferir', 'preços a conferir') : '',
              c.total === null ? 'Total com frete, taxas e descontos a confirmar' : 'Total com os valores informados: ' + reais(c.total / 100),
              'O total final é o exibido no app da loja.'].filter(Boolean).join(' · '))),
        ),
      el('div', { class: 'botoes' }, fazer('Importar lista de reposição', 'importar'), atalho('casa/lista', 'Abrir reposição')),
      el('p', { class: 'suave' }, 'Importar a reposição de novo não duplica itens; o que já está a caminho fica de fora. Sem histórico de consumo, a quantidade fica a confirmar em vez de supor 1 pacote.'),
      dobra('carrinho-novo', 'Adicionar item', el('div', { class: 'campos' }, el('label', {}, 'Produto (se for do cadastro, a embalagem acompanha)', nome), el('label', {}, 'Quantidade', qtd), el('label', {}, 'Unidade', un)), listaCatalogo, adicionar),
      itens.length ? lista(itens) : null,
      c.grupos.length ? dobra('carrinho-subtotais', 'Valores por marketplace',
        lista(c.grupos.map((g) => valoresPorLoja(g, loja.get(g.loja), c.revisao)))) : null),
    compararPagamentoCarrinho(c),
    // Sem o site das lojas (pedido do dono, 17/12): carrinho externo, cestas, cupom e checkout ficam escondidos.
    c.siteDasLojas ? carrinhosExternos(c) : null,
    c.siteDasLojas ? painelCestasP3(c) : null,
    painelPosCompraP3(c),
    parte === 'lista' ? null : capacidadesDasLojas(c),
    secao('pesquisar-lojas', 'Comparar lojas',
      el('p', { class: 'suave' }, 'A mesma busca e a mesma medida para as três lojas; cada loja mostra seu estado (compatível, sem resultado, falhou ou pendente), preço, unidade, tamanho, link e data.'),
      el('form', { class: 'busca-form', onsubmit: (ev) => { ev.preventDefault(); rascunhos.set('compras-busca', q.value); buscarCompras(q.value, !c.siteDasLojas); } },
        q, el('button', { type: 'submit', class: 'on' }, c.siteDasLojas ? 'Pesquisar acompanhados' : 'Pesquisar nos apps'),
        c.siteDasLojas ? el('button', { type: 'button', onclick: () => { if(q.reportValidity() && r?.situacao !== 'carregando') buscarCompras(q.value, true); } }, 'Pesquisar nas lojas ao vivo') : null),
      r?.situacao === 'carregando' ? el('p', { role: 'status' }, r.aoVivo ? (c.siteDasLojas ? 'Consultando as três lojas. Resultados podem ser parciais.' : 'Procurando nos apps do celular. Leva uns minutos.') : 'Consultando preços acompanhados…') : null,
      r?.situacao === 'erro' ? el('button', { type: 'button', onclick: () => buscarCompras(r.termo,r.aoVivo) }, 'Tentar novamente') : null,
      r?.situacao === 'pronta' ? el('div', {},
        r.aoVivo && r.pelosApps ? el('div', {}, el('h3', {}, 'Nos apps das lojas'), resultadoPesquisaApps(r, loja), atalho('casa/links', 'Ver links salvos')) :
        r.aoVivo ? el('div', {}, el('h3', {}, 'Ofertas ao vivo'), r.motivo ? vazio(r.motivo) : null,
          el('ul', {}, (r.lojasConsultadas||[]).map(l=>el('li', {}, (loja.get(l.loja)||nomeLoja(l.loja))+': '+({consultada:'consultada',sem_resultado:'sem anúncios identificados',bloqueio:'login ou verificação necessária',indisponivel:'indisponível',prazo_excedido:'prazo excedido'}[l.situacao]||'não confirmada')))),
          r.ofertasAoVivo?.length ? lista(montarOfertas(r.ofertasAoVivo)) : vazio('Nenhuma oferta ao vivo confirmada. Use os links oficiais.'),
          r.comparacao?.nota ? vazio(r.comparacao.nota) : null,
          r.otimizacaoCarrinho?.totalEstimado != null ? vazio('Estimativa de envios individuais: '+reais(r.otimizacaoCarrinho.totalEstimado/100)) : null) : null,
        el('h3', {}, 'Ofertas acompanhadas'), r.ofertas?.length ? lista(montarOfertas(r.ofertas)) : vazio('Nenhuma oferta acompanhada corresponde à busca.'),
        c.siteDasLojas ? el('div', { class: 'botoes' }, (r.links || []).map((l) => linkExterno(l.url, l.nome, 'bt'))) : null) : null),
    revisoesDeCompra(c, loja, fazer),
  ];
  // os dois últimos blocos são "Comparar lojas" e "Revisão e pedidos"
  return parte === 'comparar' ? blocos.slice(-2, -1) : parte === 'lista' ? [...blocos.slice(0, -2), blocos.at(-1)] : blocos;
}

/** Equipamentos da casa: garantias, manutenções preventivas e histórico (T-0235 R11/R13). */
function equipamentosDaCasa(d) {
  const eq = (d.dia && d.dia.equipamentos) || [];
  const venc = (d.dia && d.dia.vencimentosCasa) || { garantiasVencidas: [], garantiasVencendo: [], preventivasVencidas: [], preventivasProximas: [] };
  const dataBR = (iso) => iso ? diaMes(iso) + '/' + iso.slice(0, 4) : '';
  const alertas = [
    ...venc.garantiasVencendo.map((g) => ({ tom: 'atencao', texto: 'Garantia de ' + g.nome + ' vence em ' + g.dias + (g.dias === 1 ? ' dia' : ' dias') + ' (' + dataBR(g.garantiaAte) + ')' })),
    ...venc.garantiasVencidas.map((g) => ({ tom: 'atencao', texto: 'Garantia de ' + g.nome + ' vencida em ' + dataBR(g.garantiaAte) })),
    ...venc.preventivasVencidas.map((m) => ({ tom: 'atencao', texto: m.nome + ': ' + m.tipo + ' vencida (' + dataBR(m.proximaEm) + ')' })),
    ...venc.preventivasProximas.map((m) => ({ tom: 'info', texto: m.nome + ': ' + m.tipo + ' até ' + dataBR(m.proximaEm) })),
  ];
  const nome = campoCasa('equip-nome', { required: true, maxlength: 60, placeholder: 'Ex.: Geladeira' });
  const marca = campoCasa('equip-marca', { maxlength: 40, placeholder: 'Marca' });
  const modelo = campoCasa('equip-modelo', { maxlength: 40, placeholder: 'Modelo' });
  const local = campoCasa('equip-local', { maxlength: 40, placeholder: 'Onde fica' });
  const compra = campoCasa('equip-compra', { type: 'date' });
  const garantia = campoCasa('equip-garantia', { type: 'number', min: 0, max: 120, placeholder: 'Meses' });
  const valor = campoCasa('equip-valor', { inputmode: 'decimal', placeholder: 'Valor pago' });
  const numero = (v) => { const s = String(v || '').trim().replace(',', '.'); return s && Number.isFinite(Number(s)) ? Number(s) : null; };
  const novo = formularioCasa('equip-novo', 'Cadastrar equipamento',
    () => nome.value.trim() && { acao: 'equipamentoNovo', nome: nome.value.trim(), marca: marca.value.trim(), modelo: modelo.value.trim(), local: local.value.trim(), compradoEm: compra.value || null, garantiaMeses: garantia.value === '' ? null : Number(garantia.value), valor: numero(valor.value) },
    ['Nome', nome], ['Marca', marca], ['Modelo', modelo], ['Onde fica', local], ['Data da compra', compra], ['Garantia (meses)', garantia], ['Valor pago (R$)', valor]);
  const cartoes = eq.map((e) => {
    const chave = 'equip-' + e.id;
    const manut = (e.manutencoes || []).map((m) => el('li', {}, dataBR(m.em) + ' — ' + m.tipo + (m.custo ? ' · ' + reais(m.custo) : '') + (m.quem ? ' · ' + m.quem : '')));
    const prev = (e.preventivas || []).map((p) => el('li', {}, p.tipo + ' a cada ' + p.aCadaMeses + ' meses · próxima ' + (p.proximaEm ? dataBR(p.proximaEm) : 'a definir')));
    const iTipo = campoCasa(chave + '-mtipo', { maxlength: 40, placeholder: 'Tipo (ex.: limpeza)' });
    const iData = campoCasa(chave + '-mdata', { type: 'date' });
    const iCusto = campoCasa(chave + '-mcusto', { inputmode: 'decimal', placeholder: 'Custo (R$)' });
    const registrar = formularioCasa(chave + '-manut', 'Registrar manutenção',
      () => ({ acao: 'manutencaoRegistrar', id: e.id, tipo: iTipo.value.trim(), em: iData.value || null, custo: numero(iCusto.value) }),
      ['Tipo', iTipo], ['Data', iData], ['Custo', iCusto]);
    const pTipo = campoCasa(chave + '-ptipo', { maxlength: 40, placeholder: 'Tipo (ex.: revisão)' });
    const pMeses = campoCasa(chave + '-pmeses', { type: 'number', min: 1, max: 60, placeholder: 'Meses' });
    const pUltima = campoCasa(chave + '-pultima', { type: 'date' });
    const preventiva = formularioCasa(chave + '-prev', 'Preventiva',
      () => pTipo.value.trim() && pMeses.value && { acao: 'preventivaConfigurar', id: e.id, tipo: pTipo.value.trim(), aCadaMeses: Number(pMeses.value), ultimaEm: pUltima.value || null },
      ['Tipo', pTipo], ['A cada (meses)', pMeses], ['Última feita em', pUltima]);
    return el('article', { class: 'cartao casa-equipamento' },
      el('div', { class: 'linha' }, el('h3', { class: 'nome' }, e.nome + (e.marca ? ' · ' + e.marca : '')), e.valor ? el('strong', {}, reais(e.valor)) : null),
      el('p', { class: 'suave' }, [e.modelo, e.local, e.compradoEm ? 'comprado em ' + dataBR(e.compradoEm) : ''].filter(Boolean).join(' · ') || 'Sem detalhes cadastrados.'),
      el('p', {}, etiqueta(e.garantia, e.garantia.indexOf('vencida') >= 0 ? 'atencao' : e.garantia.indexOf('até') >= 0 ? 'info' : 'neutro')),
      prev.length ? el('div', {}, el('h4', {}, 'Preventivas'), el('ul', { class: 'casa-fontes' }, prev)) : null,
      manut.length ? dobra(chave + '-hist', 'Manutenções (' + e.totalManutencoes + ')', el('ul', { class: 'casa-fontes' }, manut)) : null,
      dobra(chave + '-acoes', 'Registrar e prevenir', registrar, preventiva,
        botao('Remover', { acao: 'equipamentoRemover', id: e.id }, { classe: 'leve', pergunta: 'Remover ' + e.nome + ' do cadastro?', rotuloLongo: 'Remover ' + e.nome + ' do cadastro' })));
  });
  return secao('equipamentos', 'Equipamentos e manutenção',
    el('p', { class: 'suave' }, 'Cadastro dos equipamentos da casa: garantia, manutenção preventiva e histórico. Nada é comprado nem pago aqui.'),
    alertas.length ? el('div', { class: 'lista' }, alertas.map((a) => el('p', { class: 'item' }, etiqueta(a.tom === 'atencao' ? 'Atenção' : 'Em breve', a.tom), ' ', a.texto))) : null,
    eq.length ? el('div', { class: 'grade-precos casa-equipamentos' }, cartoes) : el('p', { class: 'suave' }, 'Nenhum equipamento cadastrado.'),
    dobra('equip-novo-dobra', 'Cadastrar equipamento', novo));
}

function comprasRegistradas(compras) {
  if (!compras.length) return secao('compras', 'Histórico de compras', el('p', { class: 'estado-vazio' }, 'Nenhum item de nota fiscal registrado nos últimos 90 dias. Envie uma foto ou um PDF com a legenda “nota” no WhatsApp.'));
  const busca = campoCasa('compras-busca', { type: 'search', 'aria-label': 'Buscar por produto ou loja', placeholder: 'Buscar por produto ou loja' });
  const criterio = campo('compras-ordem', 'select', { 'aria-label': 'Ordenar compras por' });
  criterio.append(el('option', { value: 'valor' }, 'Maior gasto'), el('option', { value: 'frequencia' }, 'Mais registros'), el('option', { value: 'recente' }, 'Compra mais recente'));
  criterio.value = rascunhos.get('compras-ordem') || 'valor';
  const linhas = el('tbody');
  const tabela = el('div', { class: 'lista' }, el('table', { class: 'tabela-compras' }, el('thead', {},
    el('tr', {}, el('th', { scope: 'col' }, 'Produto e origem'), el('th', { scope: 'col' }, 'Registros'), el('th', { scope: 'col' }, 'Total gasto'))), linhas));
  const contagem = el('span', { class: 'suave', role: 'status' });
  const semItens = el('p', { class: 'estado-vazio' }, 'Nenhum produto encontrado.');
  let limite = 20;
  const mais = el('button', { type: 'button', class: 'casa-mais-compras', onclick: () => { limite += 20; atualizar(); } }, 'Mostrar mais produtos');
  function atualizar() {
    const itens = compras.filter((m) => combinaBusca(m.nome + ' ' + (m.loja || '') + ' ' + (m.lojas || []).join(' '), busca.value));
    if (criterio.value === 'frequencia') itens.sort((a, b) => b.vezes - a.vezes);
    if (criterio.value === 'recente') itens.sort((a, b) => (b.ultima || '').localeCompare(a.ultima || ''));
    linhas.replaceChildren(...itens.slice(0, limite).map((m) => el('tr', {}, el('th', { scope: 'row' }, maiuscula(m.nome),
      el('small', { class: 'suave' }, 'Origem: nota fiscal' + (m.ultima ? ' · ' + diaMes(m.ultima) + (m.ultima.slice(0, 4) ? '/' + m.ultima.slice(0, 4) : '') : '') + ((m.lojas || []).length ? ' · ' + m.lojas.join(', ') : m.loja ? ' · ' + m.loja : '')),
      m.pacote ? el('small', { class: 'suave' }, [m.pacote.qtd != null ? 'Pacote/quantidade: ' + String(m.pacote.qtd).replace('.', ',') + ' ' + (m.pacote.un || 'un') : null,
        m.pacote.precoMedida ? 'Preço por medida: ' + m.pacote.precoMedida : null].filter(Boolean).join(' · ')) : null,
      m.obs ? el('small', { class: 'suave' }, m.obs) : null,
      m.lojaOriginal && m.lojaOriginal === m.loja ? botao('Dar nome a esta loja', () => {
        const apelido = window.prompt('Nome da loja', m.loja || m.lojaOriginal);
        return apelido?.trim() ? { acao: 'lojaApelido', loja: m.lojaOriginal, apelido } : null;
      }) : null),
      el('td', {}, m.vezes), el('td', { class: 'valor' }, reais(m.total)))));
    tabela.hidden = !itens.length;
    semItens.hidden = !!itens.length;
    mais.hidden = itens.length <= limite;
    contagem.textContent = quantidade(itens.length, 'produto', 'produtos');
  }
  for (const c of [busca, criterio]) c.addEventListener('input', () => { limite = 20; atualizar(); });
  atualizar();
  return secao('compras', 'Histórico de compras', el('p', { class: 'suave' }, 'Itens das notas fiscais dos últimos 90 dias, com origem e data. Notas não são somadas a gastos bancários sem conciliação.'),
    el('div', { class: 'ferramentas' }, busca, criterio, contagem), tabela, mais, semItens);
}

