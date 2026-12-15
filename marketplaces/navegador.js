'use strict';
/**
 * C01/C02/C07/C10: conector único das lojas pelo navegador (Mercado Livre, Amazon Brasil, Shopee).
 *
 * O que faz: pesquisa, lê anúncio (para revalidar preço/estoque), mexe no carrinho da própria conta e deixa o checkout
 * pronto para o dono conferir e pagar. O que NÃO faz, por regra do código e não só por configuração:
 *  - não clica em "finalizar/pagar/comprar agora" (a confirmação é do dono, no aparelho dele);
 *  - não resolve CAPTCHA, login nem verificação em duas etapas: para e devolve `bloqueio` para o dono agir;
 *  - não sai dos domínios da própria loja (nem por redirecionamento);
 *  - não guarda cartão, CVV nem códigos.
 * Todas as operações passam pelo limitador "navegador" (1 por vez no S20) e têm prazo.
 */
const { LOJAS, urlPermitida, detectarBloqueio } = require('./lojas');
const { extrairOfertas } = require('./extrair');
const pedidosLoja=require('./pedidos');
const cuponsLoja=require('./cupons');
const {cepValido,extrairFrete,validarContratoResumo,normalizarResumo,validarContratoFrete,normalizarFreteDinamico,normalizarPagamento}=require('./condicoes');
const { validarContrato, normalizarLinhas, assinaturaLinhas, validarContratoAnuncio, normalizarAnuncio } = require('./inventario');
const sessao = require('./sessao');
const { normalizarOferta, idExterno } = require('../compras-normalizacao');

const ACAO_FINAL = /finalizar|fechar\s+(?:o\s+)?pedido|confirmar\s+(?:a\s+)?(?:compra|pedido|pagamento)|pagar|comprar\s+agora|fazer\s+(?:o\s+)?pedido|place\s+your\s+order|buy\s+now|pay\s+now/i;
const PRAZO_PADRAO = 90000;

const erro = (codigo, texto) => Object.assign(new Error(texto), { codigo });

function criarNavegador({ base, lancar, limitador = null, log = () => {}, prazoMs = PRAZO_PADRAO, hostsExtras = [], senha, agora = Date.now }) {
  if (typeof lancar !== 'function') throw new Error('lancar é obrigatório');

  async function comPagina(loja, { exigeSessao = false, sinal = null } = {}, fn) {
    if (!Object.hasOwn(LOJAS, loja)) throw erro('LOJA', 'Loja desconhecida.');
    const controle = new AbortController();
    const cancelar = () => controle.abort();
    const limite = setTimeout(cancelar, prazoMs);
    const sinalLocal = controle.signal;
    if (sinal?.aborted) cancelar();
    else sinal?.addEventListener('abort', cancelar, { once: true });
    const conferirPrazo = () => { if (sinalLocal.aborted) throw erro('PRAZO', 'Prazo da consulta encerrado.'); };
    const rodar = async () => {
      conferirPrazo();
      // Leia a sessão somente depois de obter a vaga: uma sessão revogada na fila
      // não pode ser reaproveitada a partir de um snapshot antigo.
      const s = sessao.carregar(base, loja, senha);
      if (exigeSessao && !s.cookies.length) return { bloqueio: { tipo: 'login', semSessao: true, motivo: s.motivo } };
      let sessaoNavegador;
      let rejeitar;
      const aoAbortar = () => rejeitar(erro('PRAZO', 'A loja demorou demais para responder.'));
      const interrupcao = new Promise((_, rej) => { rejeitar = rej; });
      sinalLocal.addEventListener('abort', aoAbortar, { once: true });
      // Um driver que termina de abrir depois do cancelamento também deve fechar.
      const abrir = Promise.resolve().then(() => {
        conferirPrazo();
        return lancar({ loja, cookies: s.cookies, permitir: (u) => urlPermitida(loja, u, { hostsExtras }), sinal: sinalLocal });
      }).then(async (aberto) => {
        if (sinalLocal.aborted) {
          try { await aberto.fechar(); } catch {}
          conferirPrazo();
        }
        sessaoNavegador = aberto;
        return envolver(loja, aberto.pagina, sinalLocal);
      });
      try {
        const pagina = await Promise.race([abrir, interrupcao]);
        conferirPrazo();
        const r = await Promise.race([Promise.resolve().then(() => fn(pagina)), interrupcao]);
        conferirPrazo();
        return r;
      } finally {
        sinalLocal.removeEventListener('abort', aoAbortar);
        // A resposta pode expirar, mas a vaga só é liberada após a abertura tardia fechar.
        if (sinalLocal.aborted && !sessaoNavegador) await abrir.catch(() => {});
        try { await sessaoNavegador?.fechar(); } catch {}
      }
    };
    let rejeitarGlobal;
    const aoPrazo = () => rejeitarGlobal(erro('PRAZO', 'Prazo da consulta encerrado.'));
    const expiracao = new Promise((_, rejeitar) => { rejeitarGlobal = rejeitar; });
    sinalLocal.addEventListener('abort', aoPrazo, { once:true });
    try {
      conferirPrazo();
      const trabalho = limitador ? limitador.executar('navegador', rodar, { sinal: sinalLocal }) : rodar();
      return await Promise.race([expiracao,trabalho]);
    } finally {
      sinalLocal.removeEventListener('abort', aoPrazo);
      clearTimeout(limite);
      sinal?.removeEventListener('abort', cancelar);
    }
  }

  /** Página com as travas da Ponte: host permitido, bloqueio detectado e nenhuma ação final. */
  function envolver(loja, p, sinal) {
    const permitidoNavegar = u => { try { const x=new URL(u); return (x.protocol==='https:' || (x.protocol==='http:'&&hostsExtras.includes(x.host))) && urlPermitida(loja,u,{hostsExtras}); } catch{return false;} };
    const conferir = async () => {
      sinal.throwIfAborted();
      const u = await p.url();
      if (!permitidoNavegar(u)) throw erro('REDIRECIONAMENTO', 'A página saiu do domínio da loja e foi bloqueada.');
      return detectarBloqueio(loja, u, await p.html());
    };
    return {
      async ir(url) {
        if (!permitidoNavegar(url)) throw erro('URL', 'Endereço fora da loja.');
        sinal.throwIfAborted();
        await p.ir(url);
        return conferir();
      },
      html: () => p.html(), url: () => p.url(), conferir, textoDe: (sel) => p.textoDe(sel),
      async clicar(seletores, { autorizado = ()=>true, rotuloExato = null } = {}) {
        for (const sel of [].concat(seletores)) {
          sinal.throwIfAborted();
          if (await p.contar(sel)!==1) continue;
          const rotulo = String(await p.textoDe(sel) ?? '');
          if (ACAO_FINAL.test(rotulo)) throw erro('ACAO_FINAL', 'A Ponte não confirma pagamento: essa etapa é sua.');
          if (!rotulo.trim() || (rotuloExato && rotulo.trim()!==rotuloExato)) continue;
          sinal.throwIfAborted();
          if (!autorizado()) return false;
          if (await p.clicar(sel,{rotulo,autorizado:()=>!sinal.aborted&&autorizado()})) return true;
        }
        return false;
      },
      definirQuantidade: (sel, qtd) => { sinal.throwIfAborted(); return p.definirQuantidade(sel, qtd); },
      contar: (sel) => p.contar(sel),
      lerInventario: p.lerInventario ? (spec,loja) => p.lerInventario(spec,loja) : null,
      lerIdentidadeAnuncio: p.lerIdentidadeAnuncio ? spec=>p.lerIdentidadeAnuncio(spec) : null,
      mapearInventario: p.mapearInventario ? (sel) => p.mapearInventario(sel) : null,
      mapearEstrutura: p.mapearEstrutura ? ()=>p.mapearEstrutura() : null,
      lerResumo: p.lerResumo ? (spec) => p.lerResumo(spec) : null,
      lerCupons: p.lerCupons ? spec=>p.lerCupons(spec) : null,
      aplicarCupom: p.aplicarCupom ? async (spec,codigo,autorizado)=>{sinal.throwIfAborted();if(await conferir()||!autorizado())return false;return p.aplicarCupom(spec,codigo,()=>!sinal.aborted&&autorizado());} : null,
      lerPedidos: p.lerPedidos ? (spec) => p.lerPedidos(spec) : null,
      consultarFreteDinamico: p.consultarFreteDinamico ? async (spec,cep)=>{sinal.throwIfAborted();if(await conferir())return false;return p.consultarFreteDinamico(spec,cep,()=>!sinal.aborted);} : null,
      lerFreteDinamico: p.lerFreteDinamico ? spec=>p.lerFreteDinamico(spec) : null,
      alterarLinha: p.alterarLinha ? async (args) => {sinal.throwIfAborted();if(await conferir()||!args.autorizado())return false;return p.alterarLinha({...args,autorizado:()=>!sinal.aborted&&args.autorizado()});} : null,
    };
  }

  const normalizar = (loja) => (o) => normalizarOferta({ ...o, loja, fonte: 'navegador', lidoEm: agora() }, agora());

  /** Pesquisa na loja. Devolve ofertas normalizadas ou o bloqueio que precisa do dono. */
  async function pesquisar(loja, consulta, { sinal = null } = {}) {
    const q = String(consulta || '').trim().slice(0, 120);
    if (q.length < 2) throw erro('CONSULTA', 'Informe o que procurar.');
    return comPagina(loja, { sinal }, async (p) => {
      const bloqueio = await p.ir(LOJAS[loja].busca(q));
      if (bloqueio) return { loja, ofertas: [], bloqueio };
      const montar = async () => {
        const url = await p.url();
        const ofertas = extrairOfertas(await p.html(), url).map(o => {
          let link; try { link = new URL(o.link, url).href; } catch { return null; }
          if (!urlPermitida(loja, link, { hostsExtras }) || idExterno(link)?.loja !== loja) return null;
          return { ...normalizar(loja)({ ...o, link }), disponivel: o.disponivel ?? null };
        }).filter(o => o?.preco);
        return { loja, ofertas, bloqueio: null };
      };
      let r = await montar(), iguais = 0;
      // A página de busca do ML e a SPA da Shopee montam depois do domcontentloaded.
      // Se já achou ofertas, espera o número parar de crescer (a Shopee chega em lotes: 4 > 18).
      for (let i = 0; i < 30; i++) {
        if (r.ofertas.length > 0 && iguais >= 3) break;
        if (r.ofertas.length === 0 && i >= 15) break;
        await new Promise((ok) => setTimeout(ok, 400));
        const b = await p.conferir();
        if (b) return { loja, ofertas: [], bloqueio: b };
        const antes = r.ofertas.length;
        r = await montar();
        iguais = (r.ofertas.length > 0 && r.ofertas.length === antes) ? iguais + 1 : 0;
      }
      return r;
    });
  }

  /** Lê o anúncio agora (preço, vendedor, estoque) para revalidar antes de qualquer compra. */
  async function lerAnuncio(loja, link, { sinal = null } = {}) {
    const id = idExterno(link);
    if (!id || id.loja !== loja) throw erro('URL', 'Link não é de um anúncio desta loja.');
    return comPagina(loja, { sinal }, async (p) => {
      const bloqueio = await p.ir(link);
      if (bloqueio) return { loja, bloqueio };
      const atual = idExterno(await p.url());
      if (!atual || atual.loja !== id.loja || atual.id !== id.id) return { loja, bloqueio: null, anuncio: null, motivo: 'anuncio_alterado' };
      const o = extrairOfertas(await p.html(), link).find(v => {
        try { const i = idExterno(new URL(v.link, link).href); return i?.loja === loja && i.id === id.id; } catch { return false; }
      });
      const cfg=LOJAS[loja];
      if(cfg.anuncioHomologado===true&&validarContratoAnuncio(cfg.anuncioExato)&&p.lerIdentidadeAnuncio){
        const a=normalizarAnuncio(loja,await p.url(),await p.lerIdentidadeAnuncio(cfg.anuncioExato),cfg.anuncioExato);
        if(!a||a.id!==id.id)return {loja,bloqueio:null,anuncio:null,motivo:'identidade_nao_confirmada'};
        const titulo=o?.titulo||(await p.contar('h1')===1?String(await p.textoDe('h1')??'').trim():null);
        if(!titulo)return {loja,bloqueio:null,anuncio:null,motivo:'titulo_nao_confirmado'};
        const b=await p.conferir();if(b)return {loja,bloqueio:b,anuncio:null};
        return {loja,bloqueio:null,anuncio:{...normalizar(loja)({...o,titulo,link,sku:a.variante,vendedor:a.vendedor,preco:a.preco,disponivel:true}),disponivel:true}};
      }
      if(!o)return {loja,bloqueio:null,anuncio:null};
      return { loja, bloqueio: null, anuncio: { ...normalizar(loja)({ ...o, link }), disponivel: o.disponivel } };
    });
  }

  // Inspeciona apenas a presença e o rótulo dos controles candidatos.
  // Não preenche CEP, não aplica cupom, não altera quantidade nem clica.
  // Inventário de nomes estruturais da página, sem HTML, texto, links,
  // valores de campos, cookies ou identificadores da conta.
  async function diagnosticarEstrutura(loja,tipo,{link=null,sinal=null}={}){
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    if(!cfg||!['carrinho','anuncio','pedidos'].includes(tipo))throw erro('CONTRATO','Página inválida.');
    const destino=tipo==='anuncio'?link:cfg[tipo];
    if(tipo==='anuncio'&&idExterno(destino)?.loja!==loja)throw erro('URL','Anúncio inválido.');
    return comPagina(loja,{exigeSessao:true,sinal},async p=>{
      const b=await p.ir(destino);if(b)return {loja,bloqueio:b,homologado:false};
      if(!p.mapearEstrutura)return {loja,situacao:'driver_indisponivel',homologado:false};
      await new Promise(ok=>setTimeout(ok,700));
      const bloqueio=await p.conferir();if(bloqueio)return {loja,bloqueio,homologado:false};
      return {loja,tipo,homologado:false,mapa:await p.mapearEstrutura()};
    });
  }
  async function diagnosticarControles(loja,link,controles,{sinal=null}={}){
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    if(!cfg||(link!==cfg.carrinho&&idExterno(link)?.loja!==loja)||!Array.isArray(controles)||controles.length>20||
       !controles.every(c=>c&&typeof c.nome==='string'&&c.nome.length<=60&&typeof c.seletor==='string'&&c.seletor.trim()&&c.seletor.length<=300&&(c.rotulo==null||typeof c.rotulo==='string'&&c.rotulo.length<=100)))throw erro('CONTRATO','Controles candidatos inválidos.');
    return comPagina(loja,{exigeSessao:true,sinal},async p=>{
      const bloqueio=await p.ir(link);if(bloqueio)return {loja,bloqueio,homologado:false};
      const resultados=[];
      for(const c of controles){
        const quantidade=await p.contar(c.seletor);
        const rotulo=quantidade===1&&c.rotulo!=null?String(await p.textoDe(c.seletor)??'').trim():null;
        resultados.push({nome:c.nome,quantidade,rotuloConfere:c.rotulo==null?null:rotulo===c.rotulo&&!ACAO_FINAL.test(rotulo||'')});
      }
      const b=await p.conferir();if(b)return {loja,bloqueio:b,homologado:false};
      return {loja,homologado:false,resultados};
    });
  }

  async function diagnosticarAnuncio(loja,link,spec,{sinal=null}={}){
    const id=idExterno(link);
    if(id?.loja!==loja||!validarContratoAnuncio(spec))throw erro('CONTRATO','Anúncio ou contrato candidato inválido.');
    return comPagina(loja,{sinal,exigeSessao:true},async p=>{
      const bloqueio=await p.ir(link);if(bloqueio)return {loja,bloqueio,homologado:false};
      if(!p.lerIdentidadeAnuncio)return {loja,situacao:'driver_indisponivel',homologado:false};
      const ler=async()=>normalizarAnuncio(loja,await p.url(),await p.lerIdentidadeAnuncio(spec),spec);
      const a=await ler();await new Promise(ok=>setTimeout(ok,700));
      const b=await p.conferir();if(b)return {loja,bloqueio:b,homologado:false};
      const c=await ler(),estavel=!!a&&a.id===id.id&&JSON.stringify(a)===JSON.stringify(c);
      return {loja,situacao:estavel?'candidato_estavel':'candidato_incompleto',homologado:false,identidade:estavel?c:null};
    });
  }

  async function cotarFrete(loja,link,cep,{quantidade=1,sinal=null}={}){
    const id=idExterno(link);
    if(id?.loja!==loja||!cepValido(cep)||!Number.isInteger(quantidade)||quantidade<1||quantidade>99)throw erro('COTACAO','Anúncio, CEP ou quantidade inválida.');
    return comPagina(loja,{sinal},async p=>{
      const bloqueio=await p.ir(link);
      if(bloqueio)return {loja,bloqueio,frete:null,prazo:null};
      const atual=idExterno(await p.url());
      if(atual?.loja!==loja||atual.id!==id.id)return {loja,frete:null,prazo:null,situacao:'anuncio_alterado'};
      const r=extrairFrete(await p.html(),{loja,link,cep,quantidade});
      const b=await p.conferir();if(b)return {loja,bloqueio:b,frete:null,prazo:null};
      const cfg=LOJAS[loja],spec=cfg.freteAnuncio;
      if(r.frete!==null||quantidade!==1||cfg.freteHomologado!==true||!validarContratoFrete(spec)||!p.consultarFreteDinamico||!p.lerFreteDinamico)
        return {loja,...r,em:agora()};
      if(!await p.consultarFreteDinamico(spec,cepValido(cep)))return {loja,...r,em:agora()};
      let anterior=null;
      for(let i=0;i<12;i++){
        await new Promise(ok=>setTimeout(ok,500));
        const bloqueio=await p.conferir();if(bloqueio)return {loja,bloqueio,frete:null,prazo:null};
        const atual=idExterno(await p.url());if(atual?.loja!==loja||atual.id!==id.id)return {loja,frete:null,prazo:null,situacao:'anuncio_alterado'};
        const leitura=normalizarFreteDinamico(await p.lerFreteDinamico(spec),cep);
        if(leitura&&anterior&&JSON.stringify(leitura)===JSON.stringify(anterior))return {loja,...leitura,em:agora()};
        anterior=leitura;
      }
      return {loja,...r,em:agora()};
    });
  }

  async function adicionarAoCarrinho(loja, link, qtd = 1) {
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 99) throw erro('QTD', 'Quantidade inválida.');
    const id = idExterno(link);
    if (!id || id.loja !== loja) throw erro('URL', 'Link não é de um anúncio desta loja.');
    return comPagina(loja, { exigeSessao: true }, async (p) => {
      const bloqueio = await p.ir(link);
      if (bloqueio) return { loja, ok: false, bloqueio };
      const passos = LOJAS[loja].passos;
      // Página de produto dinâmica (Shopee): espera o botão existir e estabilizar.
      for (let i=0;i<20;i++) {
        let achou=false; for (const sel of passos.adicionar) { if (await p.contar(sel)>0) { achou=true; break; } }
        if (achou) break;
        await new Promise((ok)=>setTimeout(ok, 500));
        const b=await p.conferir(); if (b) return {loja, ok:false, bloqueio:b};
      }
      await new Promise((ok)=>setTimeout(ok, 800));
      const atual = idExterno(await p.url());
      if (atual?.loja !== loja || atual.id !== id.id) return {loja,ok:false,bloqueio:null,motivo:'anuncio_alterado'};
      const antes = await p.conferir();
      if (antes) return {loja,ok:false,bloqueio:antes};
      if (qtd > 1 && await p.definirQuantidade(passos.qtd, qtd)!==true) return {loja,ok:false,bloqueio:null,motivo:'Quantidade não confirmada antes do clique.'};
      const antesClique = await p.conferir();
      if (antesClique) return {loja,ok:false,bloqueio:antesClique};
      const destino = idExterno(await p.url());
      if (destino?.loja !== loja || destino.id !== id.id) return {loja,ok:false,bloqueio:null,motivo:'anuncio_alterado'};
      const clicou = await p.clicar(passos.adicionar);
      if (!clicou) return { loja, ok: false, bloqueio: null, motivo: 'botão de adicionar não encontrado (seletor a homologar)' };
      const bloqueioDepois=await p.conferir();
      return { loja, ok: !bloqueioDepois, bloqueio: bloqueioDepois, id: id.id, situacao: bloqueioDepois?'indeterminado':'clique_enviado', verificacaoPendente:true };
    });
  }

  /** Amazon: quais destes produtos (ASIN) aparecem no carrinho agora. Só lê; não clica em nada. */
  function conferirNoCarrinho(loja, ids) {
    const lista = (Array.isArray(ids) ? ids : []).filter((x) => /^[A-Z0-9]{10}$/.test(String(x))).slice(0, 12);
    if (loja !== 'amazon' || !lista.length) return Promise.resolve({ loja, presentes: [], lido: false });
    return comPagina(loja, { exigeSessao: true }, async (p) => {
      const bloqueio = await p.ir(LOJAS[loja].carrinho);
      if (bloqueio) return { loja, bloqueio, presentes: [], lido: false };
      let presentes = [];
      for (let i = 0; i < 12; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        const b = await p.conferir(); if (b) return { loja, bloqueio: b, presentes: [], lido: false };
        presentes = [];
        for (const id of lista) if (await p.contar('[data-asin="' + id + '"]') > 0) presentes.push(id);
        if (presentes.length === lista.length) break;
      }
      return { loja, presentes, lido: true };
    });
  }

  function lerCarrinho(loja, { sinal = null } = {}) {
    return comPagina(loja, { exigeSessao: true, sinal }, async (p) => {
      const bloqueio = await p.ir(LOJAS[loja].carrinho);
      if (bloqueio) return { loja, bloqueio, itens: null };
      const cfg=LOJAS[loja];
      let itens=await p.contar(cfg.passos.itensCarrinho);
      // Carrinho de SPA (Shopee/ML) monta depois do domcontentloaded; espera até aparecer ou estabilizar.
      for (let i=0;i<15 && itens===0;i++) {
        await new Promise((ok)=>setTimeout(ok, 400));
        const b=await p.conferir(); if(b) return {loja, bloqueio:b, itens:null};
        itens=await p.contar(cfg.passos.itensCarrinho);
      }
      // Só um contrato de seletores explicitamente homologado pode confirmar linhas ou vazio.
      let linhas=null;
      if (cfg.homologado && cfg.inventario && p.lerInventario) {
        const primeira=await p.lerInventario(cfg.inventario,loja);
        await new Promise(ok=>setTimeout(ok,400));
        const b=await p.conferir(); if(b) return {loja,bloqueio:b,itens:null};
        const segunda=await p.lerInventario(cfg.inventario,loja);
        const assinatura=assinaturaLinhas(primeira);
        if(assinatura!==null&&assinatura===assinaturaLinhas(segunda)&&segunda.length===await p.contar(cfg.inventario.linha)) linhas=segunda;
      }
      // Contagem de seletores não é inventário: não concluir que o carrinho está vazio.
      return { loja, bloqueio: null, itens, homologado: cfg.homologado, inventarioConfirmado:Array.isArray(linhas), linhas, link:cfg.carrinho };
    });
  }

  // Consulta somente leitura, com número de pedido exato, sem gravar dados de outros pedidos.
  async function consultarPedido(loja,numero,{sinal=null,spec=null}={}){
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    const contrato=spec||cfg?.contratoPedidos;
    if(!cfg||!pedidosLoja.numeroValido(numero))throw erro('PEDIDO','Pedido inválido.');
    if(!cfg.pedidos||!pedidosLoja.validarContrato(contrato)||(!spec&&cfg.pedidosHomologados!==true))return {loja,situacao:'contrato_pendente',pedido:null,homologado:false};
    return comPagina(loja,{exigeSessao:true,sinal},async p=>{
      const bloqueio=await p.ir(cfg.pedidos);if(bloqueio)return {loja,bloqueio,pedido:null};
      if(!p.lerPedidos)return {loja,situacao:'driver_indisponivel',pedido:null};
      let a=null,b=null;
      for(let i=0;i<12;i++){
        a=pedidosLoja.normalizarPedido(await p.lerPedidos(contrato),numero,0);
        await new Promise(ok=>setTimeout(ok,500));
        const bloqueio=await p.conferir();if(bloqueio)return {loja,bloqueio,pedido:null};
        b=pedidosLoja.normalizarPedido(await p.lerPedidos(contrato),numero,0);
        if(a&&b&&JSON.stringify(a)===JSON.stringify(b))return {loja,situacao:'encontrado',pedido:{...b,em:agora()},homologado:!spec&&cfg.pedidosHomologados===true};
      }
      return {loja,situacao:'nao_confirmado',pedido:null,homologado:false};
    });
  }

  async function aplicarCupomVerificado(loja,{codigo,linhas,antes,autorizado=()=>false}={}){
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    const assinatura=assinaturaLinhas(linhas);
    if(!cfg?.homologado||cfg.aplicarCupomHomologado!==true||cfg.cuponsHomologados!==true||cfg.condicoesHomologadas!==true||!cuponsLoja.validarAplicacao(cfg.aplicarCupom)||!cuponsLoja.codigoValido(codigo)||assinatura===null||!linhas.length||!antes?.conciliado||!autorizado())
      return {ok:false,situacao:'nao_executado'};
    let tentou=false;
    try{
      const r=await comPagina(loja,{exigeSessao:true},async p=>{
        if(await p.ir(cfg.carrinho)||!p.lerResumo||!p.lerInventario||!p.aplicarCupom)return {ok:false};
        const atual=await p.lerInventario(cfg.inventario,loja),resumo=normalizarResumo(await p.lerResumo(cfg.condicoesCarrinho),atual);
        if(assinaturaLinhas(atual)!==assinatura||JSON.stringify(resumo)!==JSON.stringify(antes)||!autorizado())return {ok:false};
        if(resumo.cupom?.toUpperCase()===codigo.toUpperCase())return {ok:true,jaAplicado:true};
        tentou=true;
        if(!await p.aplicarCupom(cfg.aplicarCupom,codigo,autorizado))return {ok:false};
        return {ok:true};
      });
      if(!r?.ok)return {ok:false,situacao:tentou?'indeterminado':'nao_executado'};
      const leitura=await lerCondicoesCarrinho(loja,{incluirInventario:true});
      const confirmado=leitura?.homologado===true&&assinaturaLinhas(leitura.linhas)===assinatura&&cuponsLoja.conferirAplicacao(codigo,antes,leitura.resumo);
      return confirmado?{ok:true,situacao:'conferido',...confirmado}:{ok:false,situacao:'indeterminado'};
    }catch{return {ok:false,situacao:tentou?'indeterminado':'nao_executado'};}
  }

  async function consultarCupons(loja,{sinal=null,spec=null}={}){
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    if(!cfg)throw erro('LOJA','Loja desconhecida.');
    const contrato=spec||cfg.cuponsCarrinho;
    if(!cuponsLoja.validarContrato(contrato)||(!spec&&cfg.cuponsHomologados!==true))return {loja,situacao:'contrato_pendente',cupons:null,homologado:false};
    return comPagina(loja,{exigeSessao:true,sinal},async p=>{
      const bloqueio=await p.ir(cfg.carrinho);if(bloqueio)return {loja,bloqueio,cupons:null};
      if(!p.lerCupons)return {loja,situacao:'driver_indisponivel',cupons:null};
      const a=cuponsLoja.normalizarCupons(await p.lerCupons(contrato));
      await new Promise(ok=>setTimeout(ok,700));
      const b=await p.conferir();if(b)return {loja,bloqueio:b,cupons:null};
      const c=cuponsLoja.normalizarCupons(await p.lerCupons(contrato));
      if(!a||!c||JSON.stringify(a)!==JSON.stringify(c))return {loja,situacao:'leitura_instavel',cupons:null};
      return {loja,situacao:'consultado',cupons:c,homologado:!spec&&cfg.cuponsHomologados===true,em:agora(),aviso:'Cupons exibidos pela loja; disponibilidade e aplicação a confirmar.'};
    });
  }

  // Resumo de condições comerciais do carrinho, exclusivamente leitura.
  async function lerCondicoesCarrinho(loja,{sinal=null,spec=null,cep=null,paraComparacao=false,incluirInventario=false,inventarioCandidato=null}={}){
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    if(!cfg)throw erro('LOJA','Loja desconhecida.');
    const contrato=spec||cfg.condicoesCarrinho;
    if(!validarContratoResumo(contrato))return {loja,situacao:'contrato_pendente',resumo:null,homologado:false};
    return comPagina(loja,{exigeSessao:true,sinal},async p=>{
      const bloqueio=await p.ir(cfg.carrinho);if(bloqueio)return {loja,bloqueio,resumo:null,homologado:false};
      if(!p.lerResumo)return {loja,situacao:'driver_indisponivel',resumo:null,homologado:false};
      const contratoInventario=spec&&validarContrato(inventarioCandidato)?inventarioCandidato:cfg.homologado?cfg.inventario:null;
      const inventario=contratoInventario&&p.lerInventario;
      const antes=inventario?await p.lerInventario(contratoInventario,loja):null;
      const r1=await p.lerResumo(contrato);
      await new Promise(ok=>setTimeout(ok,700));
      const b=await p.conferir();if(b)return {loja,bloqueio:b,resumo:null,homologado:false};
      const r2=await p.lerResumo(contrato),depois=inventario?await p.lerInventario(contratoInventario,loja):null;
      if(!r1||!r2||JSON.stringify(r1)!==JSON.stringify(r2))return {loja,situacao:'resumo_instavel',resumo:null,homologado:false};
      const chave=assinaturaLinhas(antes),linhas=chave!==null&&chave===assinaturaLinhas(depois)?depois:null;
      const resumo=normalizarResumo(r2,linhas);
      // Mesmo um resumo conciliado não é homologação dos seletores comerciais.
      const homologado=!spec&&!inventarioCandidato&&cfg.condicoesHomologadas===true&&resumo.conciliado;
      const destinoConfirmado=!!cepValido(cep)&&cepValido(r2.cepDestino)===cepValido(cep);
      return {loja,situacao:homologado?'conciliado':'candidato',homologado,resumo,em:agora(),
        ...(paraComparacao||incluirInventario?{destinoConfirmado,linhas:homologado&&(incluirInventario||destinoConfirmado)?linhas:null}:{}),
        pagamentos:homologado?normalizarPagamento(r2):null};
    });
  }

  // P3: diagnóstico somente leitura, separado da sincronização. Nunca concede homologação.
  async function diagnosticarInventario(loja, { spec = null, sinal = null } = {}) {
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    if(!cfg)throw erro('LOJA','Loja desconhecida.');
    if(spec!==null&&!validarContrato(spec))
      throw erro('CONTRATO','Contrato candidato incompleto.');
    const resumir=linhas=>{
      if(!Array.isArray(linhas)||linhas.length>50)return null;
      const chaves=new Set();
      for(const i of linhas){
        if(!i?.id||!i.vendedor||!i.variante||!Number.isSafeInteger(i.qtd)||i.qtd<1||i.qtd>99||!Number.isSafeInteger(i.preco)||i.preco<1)return null;
        const k=JSON.stringify([i.id,i.vendedor,i.variante]);if(chaves.has(k))return null;chaves.add(k);
      }
      return JSON.stringify(linhas.map(i=>JSON.stringify([i.id,i.vendedor,i.variante,i.qtd,i.preco])).sort());
    };
    return comPagina(loja,{exigeSessao:true,sinal},async p=>{
      const bloqueio=await p.ir(cfg.carrinho);
      if(bloqueio)return {loja,bloqueio,homologado:false};
      const seletor=spec?.linha||cfg.passos.itensCarrinho;
      let contagem=await p.contar(seletor);
      for(let i=0;i<15&&contagem===0;i++){
        await new Promise(ok=>setTimeout(ok,400));
        const b=await p.conferir();if(b)return {loja,bloqueio:b,homologado:false};
        contagem=await p.contar(seletor);
      }
      const mapa=p.mapearInventario?await p.mapearInventario(seletor):null;
      const primeira=spec&&p.lerInventario?await p.lerInventario(spec,loja):null;
      await new Promise(ok=>setTimeout(ok,700));
      const b=await p.conferir();if(b)return {loja,bloqueio:b,homologado:false};
      const segunda=spec&&p.lerInventario?await p.lerInventario(spec,loja):null;
      const final=await p.contar(seletor);
      const a=resumir(primeira),c=resumir(segunda);
      const estavel=a!==null&&a===c&&contagem===final&&segunda.length===final;
      // Mesmo um candidato estável ainda precisa de conferência visual de preço unitário,
      // variante selecionada, vendedor, carrinho vazio e identidade no anúncio.
      return {loja,bloqueio:null,homologado:false,contagem:final,mapa,
        situacao:!spec?'mapa_estrutural':estavel?'candidato_estavel':'candidato_incompleto_ou_instavel',
        linhasCandidatas:estavel?segunda:null};
    });
  }

  /** Leva ao ponto de conferência do checkout e PARA. O link serve para o dono concluir no aparelho dele. */
  function prepararCheckout(loja) {
    return comPagina(loja, { exigeSessao: true }, async (p) => {
      const bloqueio = await p.ir(LOJAS[loja].carrinho);
      if (bloqueio) return { loja, pronto: false, bloqueio };
      const avancou = await p.clicar(LOJAS[loja].passos.continuarCompra);
      const bloqueioDepois = avancou ? await p.conferir() : null;
      return { loja, pronto: avancou && !bloqueioDepois, bloqueio: bloqueioDepois, link: await p.url(), homologado: LOJAS[loja].homologado,
        aviso: 'Confira endereço, valor e pagamento e conclua no site. A Ponte não confirma pagamento.' };
    });
  }

  // Alteração explícita de uma linha, nunca parte da sincronização aditiva.
  // O chamador deve persistir a barreira de operação antes de autorizar o clique.
  async function editarCarrinhoVerificado(loja,{antes,alvo,qtd,autorizado=()=>false}={}){
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null, ed=cfg?.edicaoCarrinho;
    const assinatura=assinaturaLinhas(antes);
    if(!cfg?.homologado||cfg.edicaoHomologada!==true||!cfg.inventario||!ed||assinatura===null||!alvo||!Number.isInteger(qtd)||qtd<0||qtd>99||!autorizado())return {ok:false,situacao:'nao_executado'};
    const igual=i=>i.id===alvo.id&&i.vendedor===alvo.vendedor&&i.variante===alvo.variante;
    const linha=antes.find(igual);
    if(!linha||linha.preco!==alvo.preco||linha.qtd!==alvo.qtd)return {ok:false,situacao:'nao_executado'};
    if(linha.qtd===qtd)return {ok:true,situacao:'ja_corresponde'};
    const esperado=antes.flatMap(i=>igual(i)?qtd?[{...i,qtd}]:[]:[i]);
    const regra=qtd===0?ed.remover:ed.quantidade;
    if(!regra||typeof regra.seletor!=='string'||(qtd===0&&!/^(Excluir|Remover|Apagar|Delete|Remove)(?: item| produto)?$/i.test(regra.rotulo||'')))return {ok:false,situacao:'nao_executado'};
    let tentou=false;
    try{
      const r=await comPagina(loja,{exigeSessao:true},async p=>{
        const bloqueio=await p.ir(cfg.carrinho);if(bloqueio)return {ok:false,bloqueio,situacao:'nao_executado'};
        if(!p.alterarLinha||!p.lerInventario)return {ok:false,situacao:'nao_executado'};
        const atual=await p.lerInventario(cfg.inventario,loja);
        if(assinaturaLinhas(atual)!==assinatura||!autorizado())return {ok:false,situacao:'nao_executado'};
        tentou=true;
        if(await p.alterarLinha({loja,spec:cfg.inventario,linha,qtd,regra,autorizado})!==true)return {ok:false,situacao:'indeterminado'};
        const depois=await p.conferir();if(depois)return {ok:false,bloqueio:depois,situacao:'indeterminado'};
        return {ok:true,situacao:'verificacao_posterior_obrigatoria'};
      });
      if(!r?.ok)return {...r,ok:false,situacao:r?.situacao||(tentou?'indeterminado':'nao_executado')};
      const final=await lerCarrinho(loja);
      if(final.inventarioConfirmado&&assinaturaLinhas(final.linhas)===assinaturaLinhas(esperado))return {ok:true,situacao:'conferido'};
      return {ok:false,situacao:'indeterminado'};
    }catch{return {ok:false,situacao:tentou?'indeterminado':'nao_executado'};}
  }

  // Contrato adicional para o fluxo integrado. A configuração permanece desligada
  // até a homologação dos seletores e da identidade da variante por loja.
  async function adicionarVerificado(loja,item,{autorizado=()=>false}={}) {
    const cfg=Object.hasOwn(LOJAS,loja)?LOJAS[loja]:null;
    if(!cfg?.homologado||cfg.adicaoHomologada!==true||cfg.anuncioHomologado!==true||!cfg.inventario||(!cfg.varianteAnuncio&&!validarContratoAnuncio(cfg.anuncioExato))||typeof cfg.adicionarExato?.seletor!=='string'||!['Adicionar ao carrinho','Adicionar ao Carrinho','Add to Cart'].includes(cfg.adicionarExato.rotulo)||!autorizado())
      return {ok:false,situacao:'nao_executado'};
    const id=idExterno(item?.url);
    if(id?.loja!==loja||id.id!==item.id||!Number.isInteger(item.qtd)||item.qtd<1||item.qtd>99||!Number.isSafeInteger(item.preco)||item.preco<=0||typeof item.variante!=='string'||!item.variante.trim()||typeof item.vendedor!=='string'||!item.vendedor.trim())return {ok:false,situacao:'nao_executado'};
    return comPagina(loja,{exigeSessao:true},async p=>{
      const bloqueio=await p.ir(item.url);
      if(bloqueio)return {ok:false,bloqueio};
      const atual=idExterno(await p.url());if(atual?.loja!==loja||atual.id!==item.id)return {ok:false};
      const confereOferta=async()=>{
        const atual=idExterno(await p.url());
        if(atual?.loja!==loja||atual.id!==item.id)return false;
        if(validarContratoAnuncio(cfg.anuncioExato)){
          if(!p.lerIdentidadeAnuncio)return false;
          const a=normalizarAnuncio(loja,await p.url(),await p.lerIdentidadeAnuncio(cfg.anuncioExato),cfg.anuncioExato);
          return !!a&&a.id===item.id&&a.variante===item.variante&&a.vendedor===item.vendedor&&a.preco===item.preco;
        }
        const ofertas=extrairOfertas(await p.html(),item.url).filter(o=>{const i=idExterno(o.link);return i?.loja===loja&&i.id===item.id;});
        // Não escolher arbitrariamente entre ofertas do mesmo anúncio.
        return ofertas.length===1&&ofertas.every(a=>a.sku===item.variante&&a.vendedor===item.vendedor&&a.preco===item.preco&&a.disponivel===true);
      };
      const varianteVisivel=async()=>validarContratoAnuncio(cfg.anuncioExato)||await p.contar(cfg.varianteAnuncio)===1&&String(await p.textoDe(cfg.varianteAnuncio)??'').trim()===item.variante;
      if(!await confereOferta()||!await varianteVisivel()||!autorizado())return {ok:false,situacao:'nao_executado'};
      if(await p.definirQuantidade(cfg.quantidadeAnuncio||cfg.passos.qtd,item.qtd)!==true||!autorizado())return {ok:false,situacao:'nao_executado'};
      const bloqueioAntes=await p.conferir();
      if(bloqueioAntes)return {ok:false,bloqueio:bloqueioAntes,situacao:'nao_executado'};
      if(!await confereOferta()||!await varianteVisivel()||!autorizado())return {ok:false,situacao:'nao_executado'};
      const clicou=await p.clicar(cfg.adicionarExato.seletor,{autorizado,rotuloExato:cfg.adicionarExato.rotulo});
      return {ok:clicou===true&&!(await p.conferir()),situacao:'verificacao_posterior_obrigatoria'};
    });
  }
  // C02: presença de cookies não é prova de autenticação. A confirmação vem de uma página
  // autenticada de cada loja: bloqueio de login/CAPTCHA/MFA para a consulta; sem a marca da conta,
  // o resultado é só "aguardando_autenticacao" — nunca autenticado_verificado.
  const MARCA_CONTA = {
    amazon: /Sua conta/i,
    mercadoLivre: /(?:^|\n)\s*Sair\s*(?:\n|$)|Meus dados|Minha conta/i,
    shopee: /(?:^|\n)\s*Sair\s*(?:\n|$)|Minha conta|Perfil/i,
  };
  async function verificarSessao(loja, { sinal = null } = {}) {
    if (!Object.hasOwn(LOJAS, loja)) return { loja, estado: 'nao_configurado', verificadoEm: agora() };
    let s;
    try { s = sessao.situacao(base, loja, senha); } catch { return { loja, estado: 'indisponibilidade_temporaria', verificadoEm: agora() }; }
    if (!s.cookies) return { loja, estado: s.motivo === 'vencida' ? 'sessao_expirada' : s.motivo === 'ilegivel' ? 'acesso_restrito' : 'nao_configurado', motivo: s.motivo || null, verificadoEm: agora() };
    if (!LOJAS[loja].verificar) return { loja, estado: 'indisponibilidade_temporaria', motivo: 'sem_pagina_de_verificacao', verificadoEm: agora() };
    try {
      const r = await comPagina(loja, { exigeSessao: true, sinal }, async (p) => {
        await p.ir(LOJAS[loja].verificar);
        await new Promise((ok) => setTimeout(ok, 1500));
        const bloqueio = await p.conferir();
        if (bloqueio) return { loja, bloqueio, estado: bloqueio.tipo === 'login' ? 'sessao_expirada' : ['captcha', 'mfa'].includes(bloqueio.tipo) ? 'verificacao_humana_necessaria' : 'acesso_restrito' };
        const html = await p.html();
        const texto = (await p.textoDe('body')) || '';
        if (/Hubo un error accediendo|web-risk-verification|verifica[cç][aã]o de seguran[cç]a/i.test(html + ' ' + texto)) return { loja, estado: 'verificacao_humana_necessaria', motivo: 'pagina_de_seguranca' };
        const marca = loja === 'shopee' ? (/\bCarrinho\b/i.test(texto) && !/\bEntrar\b/i.test(texto)) : (MARCA_CONTA[loja].test(html) || MARCA_CONTA[loja].test(texto));
        if (!marca) return { loja, estado: 'aguardando_autenticacao', motivo: 'pagina_sem_marca_de_conta' };
        return { loja, estado: 'autenticado_verificado', evidencia: 'pagina_autenticada' };
      });
      return { ...r, verificadoEm: agora() };
    } catch (e) {
      return { loja, estado: 'indisponibilidade_temporaria', motivo: e && e.codigo ? e.codigo : 'falha_verificacao', verificadoEm: agora() };
    }
  }

  return { conferirNoCarrinho, pesquisar, lerAnuncio, diagnosticarAnuncio, diagnosticarControles, diagnosticarEstrutura, cotarFrete, consultarPedido, consultarCupons, aplicarCupomVerificado, lerCondicoesCarrinho, adicionarAoCarrinho, lerCarrinho, diagnosticarInventario, prepararCheckout, adicionarVerificado, editarCarrinhoVerificado, verificarSessao };
}

/** UA do próprio Chrome (não HeadlessChrome): o ML bloqueia o UA padrão do headless; CAPTCHA continua sendo bloqueio. */
const UA_NAVEGADOR = process.env.PONTE_UA_NAVEGADOR || 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
function interfaceDaPagina(pagina) {
  return {
        ir: (url) => pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }),
        url: async () => pagina.url(),
        html: () => pagina.content(),
        textoDe: (sel) => pagina.$eval(sel, (e) => (e.innerText || e.value || '').trim()).catch(() => null),
        clicar: async (sel,{rotulo,autorizado=()=>false}={}) => {
          const es=await pagina.$$(sel).catch(()=>[]);
          try{
            if(es.length!==1||!autorizado())return false;
            const e=es[0],info=await e.evaluate(n=>({rotulo:(n.innerText||n.value||'').trim(),desabilitado:n.disabled||n.getAttribute('aria-disabled')==='true',visivel:n.getClientRects().length>0}));
            if(!info.visivel||info.desabilitado||!info.rotulo||ACAO_FINAL.test(info.rotulo)||info.rotulo!==rotulo||!autorizado())return false;
            await e.click();await new Promise(ok=>setTimeout(ok,1500));return true;
          }finally{for(const e of es)await e.dispose().catch(()=>{});}
        },
        definirQuantidade: async (sel,qtd)=>{
          if(!Number.isInteger(qtd)||qtd<1||qtd>99)return false;
          const es=await pagina.$$(sel).catch(()=>[]);
          try{
            if(es.length!==1)return false;
            const e=es[0],tipo=await e.evaluate(n=>n.disabled||n.readOnly||!n.getClientRects().length?null:n.tagName.toLowerCase());
            if(tipo==='select')return (await e.select(String(qtd))).includes(String(qtd));
            if(tipo!=='input')return false;
            return await e.evaluate((n,v)=>{
              if(!['number','text','tel'].includes(n.type))return false;
              const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!set)return false;
              set.call(n,String(v));n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));return n.value===String(v);
            },qtd);
          }finally{for(const e of es)await e.dispose().catch(()=>{});}
        },
        contar: async (sel) => (await pagina.$$(sel).catch(() => [])).length,
        // Mapa estrutural local: não exporta HTML, valores de inputs, tokens, URLs ou texto da conta.
        lerIdentidadeAnuncio: async spec=>pagina.evaluate(s=>{
          const resultado={};
          for(const k of ['vendedor','variante','preco','disponibilidade']){
            const r=s[k],sel=typeof r==='string'?r:r.seletor;
            const ns=[...document.querySelectorAll(sel)].filter(n=>n.getClientRects().length>0);
            if(ns.length!==1)return null;
            const n=ns[0],a=typeof r==='object'?r.atributo:null;
            resultado[k]=String(a?n.getAttribute(a)??'':n.value??n.innerText??n.textContent??'').trim();
          }
          return resultado;
        },spec).catch(()=>null),
        lerPedidos: async spec=>pagina.evaluate(s=>{
          const rows=[...document.querySelectorAll(s.linha)].filter(n=>n.getClientRects().length>0);
          if(rows.length>100)return null;
          return rows.map(row=>{
            const r={};
            for(const k of ['numero','situacao','envio','rastreio','pagamento']){
              if(typeof s[k]!=='string'){r[k]=null;continue;}
              const ns=[...row.querySelectorAll(s[k])].filter(n=>n.getClientRects().length>0);
              r[k]=ns.length===1?(ns[0].innerText||'').trim().slice(0,120):null;
            }
            return r;
          });
        },spec).catch(()=>null),
        consultarFreteDinamico: async (spec,cep,autorizado)=>{
          if(!validarContratoFrete(spec)||!cepValido(cep)||!autorizado())return false;
          const formularios=await pagina.$$(spec.formulario);
          try{
            if(formularios.length!==1||!autorizado())return false;
            const form=formularios[0],inputs=await form.$$(spec.cep),botoes=await form.$$(spec.botao);
            try{
              if(inputs.length!==1||botoes.length!==1||!autorizado())return false;
              const campo=inputs[0],botao=botoes[0];
              const info=await botao.evaluate(n=>({rotulo:(n.innerText||n.value||'').trim(),visivel:n.getClientRects().length>0,desabilitado:n.disabled||n.getAttribute('aria-disabled')==='true'}));
              if(!info.visivel||info.desabilitado||info.rotulo!==spec.rotulo||ACAO_FINAL.test(info.rotulo)||!autorizado())return false;
              const preenchido=await campo.evaluate((n,v)=>{
                if(n.tagName!=='INPUT'||!['text','tel','search'].includes(n.type)||n.disabled||n.readOnly||!n.getClientRects().length)return false;
                const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!set)return false;
                set.call(n,v);n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));return n.value.replace(/[^0-9]/g,'')===v;
              },cep);
              if(!preenchido||!autorizado())return false;
              const rotulo=await botao.evaluate(n=>(n.innerText||n.value||'').trim());
              if(rotulo!==spec.rotulo||ACAO_FINAL.test(rotulo)||!autorizado())return false;
              await botao.click();return true;
            }finally{for(const e of [...inputs,...botoes])await e.dispose().catch(()=>{});}
          }finally{for(const e of formularios)await e.dispose().catch(()=>{});}
        },
        lerFreteDinamico: async spec=>pagina.evaluate(s=>{
          const raiz=[...document.querySelectorAll(s.resultado)].filter(n=>n.getClientRects().length>0);
          if(raiz.length!==1)return null;
          const campo=sel=>{
            if(!sel)return null;
            const ns=[...raiz[0].querySelectorAll(sel)].filter(n=>n.getClientRects().length>0);
            return ns.length===1?(ns[0].innerText||ns[0].value||'').trim():null;
          };
          return {destino:campo(s.destino),valor:campo(s.valor),prazo:campo(s.prazo)};
        },spec).catch(()=>null),
        aplicarCupom: async (spec,codigo,autorizado)=>{
          if(!cuponsLoja.validarAplicacao(spec)||!cuponsLoja.codigoValido(codigo)||!autorizado())return false;
          const forms=await pagina.$$(spec.formulario);
          try{
            if(forms.length!==1)return false;
            const campos=await forms[0].$$(spec.campo),botoes=await forms[0].$$(spec.botao);
            try{
              if(campos.length!==1||botoes.length!==1||!autorizado())return false;
              const botao=botoes[0],campo=campos[0];
              const rotulo=()=>botao.evaluate(n=>n.disabled||!n.getClientRects().length?'':(n.innerText||n.value||'').trim());
              if(await rotulo()!==spec.rotulo||ACAO_FINAL.test(spec.rotulo)||!autorizado())return false;
              const ok=await campo.evaluate((n,v)=>{
                if(n.tagName!=='INPUT'||!['text','search'].includes(n.type)||n.disabled||n.readOnly||!n.getClientRects().length)return false;
                const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!set)return false;
                set.call(n,v);n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));return n.value===v;
              },codigo);
              if(!ok||await rotulo()!==spec.rotulo||!autorizado())return false;
              await botao.click();await new Promise(ok=>setTimeout(ok,1000));return true;
            }finally{for(const e of [...campos,...botoes])await e.dispose().catch(()=>{});}
          }finally{for(const e of forms)await e.dispose().catch(()=>{});}
        },
        lerCupons: async spec=>pagina.evaluate(s=>{
          const rows=[...document.querySelectorAll(s.linha)].filter(n=>n.getClientRects().length>0);
          if(rows.length>50)return null;
          return rows.map(row=>{
            const r={};
            for(const k of ['codigo','descricao','validade','condicoes']){
              if(!s[k]){r[k]=null;continue;}
              const ns=[...row.querySelectorAll(s[k])].filter(n=>n.getClientRects().length>0);
              r[k]=ns.length===1?(ns[0].innerText||'').trim():null;
            }return r;
          });
        },spec).catch(()=>null),
        lerResumo: async spec=>pagina.evaluate(s=>{
          const r={};
          for(const k of ['subtotal','frete','taxas','desconto','cashback','total','cupom','cepDestino','pixTotal','cartaoTotal','parceladoTotal','parcelas']){
            if(typeof s[k]!=='string'){r[k]=null;continue;}
            const ns=[...document.querySelectorAll(s[k])].filter(n=>n.getClientRects().length>0);
            r[k]=ns.length===1?(ns[0].innerText||'').trim():null;
          }
          return r;
        },spec).catch(()=>null),
        mapearEstrutura: async ()=>pagina.evaluate(()=>{
          const mapa=new Map(),termos=/cart|carrinho|quantity|quantidade|seller|vendedor|variant|variacao|sku|price|preco|subtotal|total|shipping|frete|delivery|entrega|coupon|cupom|discount|desconto|cashback|order|pedido|tracking|rastre|stock|estoque|available|dispon|payment|pagamento|parcel|empty|vazio|remove|delete|excluir|remover/i;
          const token=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(v)&&!/\d{4,}/.test(v)&&termos.test(v);
          for(const n of [...document.querySelectorAll('a,button,input,select,div,span,li,p,strong,section')].slice(0,12000)){
            if(!n.getClientRects().length)continue;
            const tag=n.tagName.toLowerCase(),ss=[];
            for(const a of ['id','data-testid','data-test','data-qa','name']){
              const v=n.getAttribute(a);if(token(v))ss.push(tag+'['+a+'="'+v+'"]');
            }
            for(const c of [...n.classList].filter(token).slice(0,4))ss.push(tag+'.'+c);
            for(const sel of ss)mapa.set(sel,(mapa.get(sel)||0)+1);
          }
          return [...mapa].map(([seletor,ocorrencias])=>({seletor,ocorrencias})).sort((a,b)=>a.ocorrencias-b.ocorrencias||a.seletor.localeCompare(b.seletor)).slice(0,150);
        }).catch(()=>null),
        mapearInventario: async (sel) => pagina.evaluate(seletor=>{
          const rows=[...document.querySelectorAll(seletor)];
          if(rows.length>50)return {motivo:'mais_de_50_linhas'};
          const grupos=new Map();
          const token=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(v)&&!/[0-9]{5,}/.test(v);
          for(const row of rows.slice(0,8)){
            const vistos=new Set();
            for(const e of [...row.querySelectorAll('*')].slice(0,400)){
              const tag=e.tagName.toLowerCase();
              if(!/^(a|div|span|p|label|select|input|button|li|strong|small)$/.test(tag))continue;
              const seletores=[];
              const teste=e.getAttribute('data-testid'),role=e.getAttribute('role');
              if(token(teste))seletores.push(tag+'[data-testid="'+teste+'"]');
              if(token(role))seletores.push(tag+'[role="'+role+'"]');
              for(const classe of [...e.classList].filter(token).slice(0,4))seletores.push(tag+'.'+classe);
              if(tag==='a')seletores.push('a[href]');
              if(tag==='select'||tag==='input')seletores.push(tag);
              for(const s of seletores){
                if(!grupos.has(s))grupos.set(s,{seletor:s,linhas:0,ocorrencias:0});
                const g=grupos.get(s);g.ocorrencias++;
                if(!vistos.has(s)){g.linhas++;vistos.add(s);}
              }
            }
          }
          return {linhasAmostradas:Math.min(rows.length,8),candidatos:[...grupos.values()].sort((a,b)=>b.linhas-a.linhas||a.ocorrencias-b.ocorrencias||a.seletor.localeCompare(b.seletor)).slice(0,100)};
        },sel).catch(()=>null),
        alterarLinha: async ({loja,spec,linha,qtd,regra,autorizado})=>{
          if(!validarContrato(spec)||!autorizado())return false;
          const rows=await pagina.$$(spec.linha);if(rows.length>50)return false;
          const matches=[];
          try{
            for(const row of rows){
              const bruto=await row.evaluate((e,s)=>{
                const campo=(r,link=false)=>{
                  const sel=typeof r==='string'?r:r.seletor;
                  const ns=sel===':self'?[e]:e.querySelectorAll(sel);if(ns.length!==1)return null;
                  const n=ns[0],a=typeof r==='object'?r.atributo:null;
                  return String(a?n.getAttribute(a)??'':link?n.href??'':n.value??n.textContent??'').trim();
                };
                return {link:campo(s.link,true),vendedor:campo(s.vendedor),variante:campo(s.variante),quantidade:campo(s.quantidade),preco:campo(s.preco)};
              },spec);
              const l=normalizarLinhas(loja,[bruto],{base:LOJAS[loja].carrinho,precoFormato:spec.precoFormato})?.[0];
              if(l&&assinaturaLinhas([l])===assinaturaLinhas([linha]))matches.push(row);
            }
            if(matches.length!==1||!autorizado())return false;
            const controles=await matches[0].$$(regra.seletor);
            try{
              if(controles.length!==1||!autorizado())return false;
              const e=controles[0];
              const info=await e.evaluate(n=>({tag:n.tagName.toLowerCase(),tipo:n.type,rotulo:(n.innerText||n.getAttribute('aria-label')||n.value||'').trim(),desabilitado:n.disabled||n.getAttribute('aria-disabled')==='true'}));
              if(info.desabilitado||ACAO_FINAL.test(info.rotulo)||!autorizado())return false;
              if(qtd===0){
                if(info.rotulo!==regra.rotulo)return false;
                await e.click();
              }else if(info.tag==='select'){
                if(!(await e.select(String(qtd))).includes(String(qtd)))return false;
              }else if(info.tag==='input'&&['number','text'].includes(info.tipo)){
                if(!await e.evaluate((n,v)=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!set)return false;set.call(n,String(v));n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));return n.value===String(v);},qtd))return false;
              }else return false;
              await new Promise(ok=>setTimeout(ok,1000));return true;
            }finally{for(const c of controles)await c.dispose().catch(()=>{});}
          }finally{for(const row of rows)await row.dispose().catch(()=>{});}
        },
        lerInventario: async (spec,loja) => {
          if(!validarContrato(spec))return null;
          const bruto=await pagina.evaluate(s=>{
            const linhas=[...document.querySelectorAll(s.linha)];
            const vazios=document.querySelectorAll(s.vazio);
            if(!linhas.length)return vazios.length===1?[]:null;
            if(vazios.length||linhas.length>50||linhas.some(e=>linhas.some(o=>o!==e&&e.contains(o))))return null;
            const unico=(e,regra)=>{const sel=typeof regra==='string'?regra:regra.seletor;if(sel===':self')return e;const ns=e.querySelectorAll(sel);return ns.length===1?ns[0]:null;};
            const campo=(e,regra,link=false)=>{const n=unico(e,regra);if(!n)return null;const atributo=typeof regra==='object'?regra.atributo:null;const v=atributo?n.getAttribute(atributo):link?n.href:(n.value??n.textContent);return typeof v==='string'?v.trim():null;};
            return linhas.map(e=>({link:campo(e,s.link,true),vendedor:campo(e,s.vendedor),variante:campo(e,s.variante),quantidade:campo(e,s.quantidade),preco:campo(e,s.preco)}));
          },spec).catch(()=>null);
          return normalizarLinhas(loja,bruto,{base:LOJAS[loja].carrinho,precoFormato:spec.precoFormato});
        },
  };
}


/** Driver real: Chromium pelo puppeteer-core, um contexto novo por operação, só recursos da própria loja, sem imagens. */
function lancarPuppeteer({ executavel = process.env.NAVEGADOR || (process.env.PREFIX ? process.env.PREFIX + '/bin/chromium-browser' : 'chromium-browser'), argumentos = [] } = {}) {
  return async ({ loja, cookies, permitir, sinal }) => {
    const puppeteer = require('puppeteer-core');
    sinal?.throwIfAborted();
    // Shopee: se o Chrome normal do dono estiver exposto por um túnel CDP local (9333), usa-o.
    // Foi o único caminho que passou da busca sem CAPTCHA depois do relogin (T-P3-R5).
    if (loja === 'shopee') {
      const remoto = (process.env.PONTE_CDP_SHOPEE || 'http://127.0.0.1:9333').replace(/\/+$/, '');
      try {
        const v = await fetch(remoto + '/json/version', { signal: AbortSignal.timeout(700) });
        if (v.ok) return await lancarCDPShopee(remoto)({ loja, cookies, permitir, sinal });
      } catch { /* sem o Chrome remoto: segue o Chromium local */ }
    }
    const navegador = await puppeteer.launch({ executablePath: executavel, headless: 'new', timeout: 20000,
      ignoreDefaultArgs: ['--enable-automation'],
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--user-agent=' + UA_NAVEGADOR, ...argumentos] });
    let fechando;
    const fechar = () => (fechando ||= navegador.close().catch(() => {}));
    const aoAbortar = () => { void fechar(); };
    sinal?.addEventListener('abort', aoAbortar, { once: true });
    try {
    sinal?.throwIfAborted();
    const pagina = await navegador.newPage();
    await pagina.setViewport({ width: 1280, height: 900 });
    await pagina.setRequestInterception(true);
    pagina.on('request', (r) => {
      if (!permitir(r.url()) || ['image', 'font', 'media'].includes(r.resourceType())) return r.abort().catch(() => {});
      return r.continue().catch(() => {});
    });
    if (cookies.length) await pagina.setCookie(...cookies.map((c) => ({ ...c, expires: c.expires > 0 ? c.expires : undefined })));
    return {
      fechar: () => { sinal?.removeEventListener('abort', aoAbortar); return fechar(); },
      pagina: interfaceDaPagina(pagina)
    };
    } catch (e) { sinal?.removeEventListener('abort', aoAbortar); await fechar(); throw e; }
  };
}

/** Usa o Chrome normal do dono (por túnel SSH/CDP) — caminho que passou da busca Shopee. */
function lancarCDPShopee(browserURL = process.env.PONTE_CDP_SHOPEE || 'http://127.0.0.1:9333') {
  return async ({ loja, sinal }) => {
    if (loja !== 'shopee') throw new Error('O Chrome remoto só atende a Shopee.');
    const puppeteer = require('puppeteer-core');
    sinal?.throwIfAborted();
    const base = String(browserURL).replace(/\/+$/, '');
    const v = await (await fetch(base + '/json/version', { signal: AbortSignal.timeout(1500) })).json();
    let ws = v.webSocketDebuggerUrl;
    try { const porta = new URL(base).port; if (porta) ws = ws.replace(/:\d+\//, ':' + porta + '/'); } catch { /* usa o ws como veio */ }
    const navegador = await puppeteer.connect({ browserWSEndpoint: ws, defaultViewport: null });
    let pagina = null, fechando;
    const fechar = () => (fechando ||= (async () => { try { await pagina?.close(); } catch {} try { await navegador.disconnect(); } catch {} })());
    const aoAbortar = () => { void fechar(); };
    sinal?.addEventListener('abort', aoAbortar, { once: true });
    try {
      sinal?.throwIfAborted();
      pagina = await navegador.newPage();
      await pagina.setViewport({ width: 1280, height: 900 });
      // Não mexe nos cookies do Chrome normal: a sessão dele já é a válida (o login foi feito ali).
      return { fechar: () => { sinal?.removeEventListener('abort', aoAbortar); return fechar(); }, pagina: interfaceDaPagina(pagina) };
    } catch (e) { sinal?.removeEventListener('abort', aoAbortar); await fechar(); throw e; }
  };
}

module.exports = { criarNavegador, lancarPuppeteer, lancarCDPShopee, ACAO_FINAL };
