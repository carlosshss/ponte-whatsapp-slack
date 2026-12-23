'use strict';
/**
 * Leitura das telas dos apps de mercado e de loja. Só funções puras: recebem o XML que o Android
 * devolve e dizem que produtos com preço estão ali. Os formatos foram tirados de telas reais
 * (testes/telas-apps), um leitor por app.
 */
const { lerMedida } = require('../medida-preco');

const NOMES = {
  fort: { nome: 'Fort', de: 'do Fort', loja: 'Fort Atacadista', mercado: true },
  catarinao: { nome: 'Catarinão', de: 'do Catarinão', loja: 'Catarinão', mercado: true },
  brasilAtacadista: { nome: 'Brasil Atacadista', de: 'do Brasil Atacadista', loja: 'Brasil Atacadista', mercado: true },
  amazon: { nome: 'Amazon', de: 'da Amazon', loja: 'Amazon', mercado: false },
  mercadoLivre: { nome: 'Mercado Livre', de: 'do Mercado Livre', loja: 'Mercado Livre', mercado: false },
  shopee: { nome: 'Shopee', de: 'da Shopee', loja: 'Shopee', mercado: false },
};

const entidades = (s) => String(s || '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Nós da tela, na ordem em que o Android os lista (inclui os que estão fora da parte visível). */
function nosDoXml(xml) {
  return [...String(xml || '').matchAll(/<node([^>]+)>/g)].map((m) => {
    const a = m[1];
    const pega = (nome) => entidades((a.match(new RegExp('(?:^|\\s)' + nome + '="([^"]*)"')) || [])[1]);
    const b = pega('bounds').match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
    const [x1, y1, x2, y2] = b ? b.slice(1).map(Number) : [0, 0, 0, 0];
    return {
      texto: pega('text').replace(/ |﻿/g, ' ').trim(), desc: pega('content-desc').replace(/ |﻿/g, ' ').trim(),
      id: pega('resource-id').replace(/^.*:id\//, ''), pacote: pega('package'), clicavel: /clickable="true"/.test(a),
      x1, y1, x2, y2, x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2),
    };
  });
}

const RE_VALOR = /R\$\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})/;
const valor = (t) => { const m = String(t || '').match(RE_VALOR); return m ? Number(m[1].replace(/\./g, '') + '.' + m[2]) : null; };
const soPreco = (t) => /^R\$\s*\d[\d.]*,\d{2}$/.test(String(t || '').trim());
const limpo = (t) => String(t || '').replace(/\s+/g, ' ').trim();

function produto(loja, nome, preco, extra = {}) {
  const titulo = limpo(nome).replace(/[.\s]+$/, '').slice(0, 160);
  if (titulo.length < 4 || !(preco > 0) || preco > 100000) return null;
  const de = extra.de > preco ? extra.de : null;
  const m = lerMedida(titulo);
  return {
    loja, produto: titulo, preco, de,
    quantidade: m.base ? m.qtd : m.pacote || null, medida: m.base || (m.pacote ? 'un' : null), pacote: m.pacote, kit: m.kit,
    exclusiva: !!extra.exclusiva, validade: extra.validade || null,
    frete: extra.frete ?? null, condicao: extra.condicao || null,
  };
}
function semRepetir(lista) {
  const vistos = new Map();
  for (const p of lista) {
    if (!p) continue;
    const k = p.produto.toLowerCase() + '|' + p.preco;
    const antes = vistos.get(k);
    if (!antes) vistos.set(k, p);
    else if (!antes.validade && p.validade) antes.validade = p.validade;
  }
  return [...vistos.values()];
}

// ---------- mercados ----------
function ofertasFort(nos) {
  const saida = [];
  for (const n of nos) {
    const linhas = n.desc.split('\n').map(limpo).filter(Boolean);
    const precos = linhas.filter(soPreco).map(valor);
    if (linhas.length < 2 || !precos.length || precos.length > 2) continue;
    const nome = linhas[linhas.length - 1];
    if (soPreco(nome) || /^-?\d+\s*%$/.test(nome)) continue;
    saida.push(produto('fort', nome, precos[precos.length - 1], { de: precos.length === 2 ? precos[0] : null, exclusiva: linhas.some((l) => /clube|exclusiv/i.test(l)) }));
  }
  return semRepetir(saida);
}

function dataEm(agora, dias) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(agora + dias * 86400000));
}
function ofertasBrasil(nos, agora) {
  const validades = [];
  for (const n of nos) {
    const t = n.desc || n.texto;
    let dias = null;
    const m = t.match(/^Expira em (\d+) dias?$/i);
    if (m) dias = Number(m[1]); else if (/^Expira hoje$/i.test(t)) dias = 0; else if (/^Expira amanh[ãa]$/i.test(t)) dias = 1;
    if (dias !== null) validades.push({ x: n.x, y1: n.y1, dias });
  }
  const saida = [];
  for (const n of nos) {
    const linhas = n.desc.split('\n').map(limpo).filter(Boolean);
    if (linhas.length < 2 || linhas.length > 4 || soPreco(linhas[0]) || /^Economize/i.test(linhas[0])) continue;
    const precos = linhas.slice(1).filter(soPreco).map(valor);
    if (!precos.length || precos.length > 2) continue;
    const v = validades.filter((e) => e.x > n.x1 && e.x < n.x2 && e.y1 >= n.y2 - 120 && e.y1 < n.y2 + 260).sort((a, b) => a.y1 - b.y1)[0];
    saida.push(produto('brasilAtacadista', linhas[0], precos[precos.length - 1], { de: precos.length === 2 ? precos[0] : null, exclusiva: true, validade: v ? dataEm(agora, v.dias) : null }));
  }
  return semRepetir(saida);
}

function ofertasCatarinao(nos) {
  const saida = [];
  let nome = '', precos = [], exclusiva = false, marca = false;
  const fechar = () => {
    if (nome && precos.length) saida.push(produto('catarinao', nome, precos[precos.length - 1], { de: precos.length >= 2 ? precos[0] : null, exclusiva }));
    nome = ''; precos = []; exclusiva = false;
  };
  for (const n of nos) {
    const t = limpo(n.texto);
    if (!t || /^[-\s]+$/.test(t)) continue;
    if (/^OFERTA APP$/i.test(t)) { fechar(); marca = true; continue; }
    if (soPreco(t)) { if (nome && precos.length < 2) precos.push(valor(t)); continue; }
    if (/^[\w-]{10,}$/.test(t)) { fechar(); continue; }
    if (/^\d+$/.test(t) || /^(Promoções|Em Promoção|Indicados|Indicados pra você|Destaques|Categoria|Etiquetas|Favoritos|NOVO)$/i.test(t)) { fechar(); continue; }
    fechar();
    nome = t; exclusiva = marca; marca = false;
  }
  fechar();
  return semRepetir(saida);
}

/** Ofertas com preço de uma tela do app de um mercado. */
function lerOfertas(loja, nos, { agora = Date.now() } = {}) {
  if (loja === 'fort') return ofertasFort(nos);
  if (loja === 'brasilAtacadista') return ofertasBrasil(nos, agora);
  if (loja === 'catarinao') return ofertasCatarinao(nos);
  return [];
}

// ---------- lojas: busca ----------
function buscaAmazon(nos) {
  const vezes = new Map();
  for (const n of nos) if (n.desc) vezes.set(n.desc, (vezes.get(n.desc) || 0) + 1);
  const saida = [];
  let titulo = '', preco = null, de = null, frete = null, condicao = null;
  const fechar = () => {
    if (titulo && preco) saida.push(produto('amazon', titulo, preco, { de, frete, condicao }));
    titulo = ''; preco = de = frete = condicao = null;
  };
  for (const n of nos) {
    const d = n.desc, t = n.texto;
    if (/^(Adicionar ao carrinho|Ver opções)$/.test(d)) { fechar(); continue; }
    if (d && vezes.get(d) >= 2 && d.length >= 15 && !/^ref=|[?&][\w-]+=|^\S{40,}$/.test(d) && !/^(Coração|Ver |Mais semelhantes|R\$|Entrega|Oferta R\$|Nenhuma opção)/.test(d) && !/estrelas/.test(d)) {
      const nome = d.replace(/^Anúncio patrocinado\s*[–-]\s*/, '');
      if (nome !== titulo) { titulo = nome; preco = de = frete = condicao = null; }
      continue;
    }
    if (d && titulo && !preco && /^(?:Oferta\s+)?R\$|^Nenhuma opção de compra em destaque\s*R\$/.test(d)) {
      preco = valor(d);
      const antes = d.match(/De:\s*(R\$\s*[\d.]+,\d{2})/);
      if (antes) de = valor(antes[1]);
      continue;
    }
    if (d && titulo && /^Entrega /.test(d) && frete === null) {
      if (/^Entrega GR[ÁA]TIS/i.test(d)) { frete = 0; if (/primeiro pedido/i.test(d)) condicao = 'frete grátis no primeiro pedido'; }
      else frete = valor(d);
      continue;
    }
    if (t && preco && !condicao && /^à vista no Pix/i.test(t)) condicao = 'no Pix';
  }
  fechar();
  return semRepetir(saida);
}

function buscaMercadoLivre(nos) {
  const saida = [];
  for (let i = 0; i < nos.length; i++) {
    const n = nos[i];
    if (n.id !== 'current amount') continue;
    const m = n.desc.match(/^([\d.]+) Reais(?: e (\d+) Centavos)?/i);
    const preco = m ? Number(m[1].replace(/\./g, '')) + Number(m[2] || 0) / 100 : valor(n.texto.replace(/\[space\]/g, ' ').replace(/\[decimals\]/g, ','));
    let titulo = '', de = null;
    for (let j = i - 1; j >= 0 && i - j <= 8; j--) {
      const o = nos[j];
      if (o.id === 'current amount' || o.id === 'polycard_component') break;
      if (Math.abs(o.x1 - n.x1) > 20) continue;
      const antes = o.desc.match(/^Antes: ([\d.]+) Reais(?: e (\d+) Centavos)?/i);
      if (antes) { de = Number(antes[1].replace(/\./g, '')) + Number(antes[2] || 0) / 100; continue; }
      if (!o.id && o.texto.length >= 15 && !/R\$|\[space\]|OFERTA IMPERD/.test(o.texto)) { titulo = o.texto; break; }
    }
    if (!titulo) continue;
    let frete = null;
    for (let j = i + 1; j < nos.length && j - i <= 10; j++) {
      const o = nos[j];
      if (o.id === 'current amount' || o.id === 'polycard_component') break;
      const t = o.desc || o.texto;
      if (/^(Frete )?gr[áa]tis$/i.test(t)) { frete = 0; break; }
      if (/^Frete grátis a partir de/i.test(t)) break;
    }
    saida.push(produto('mercadoLivre', titulo, preco, { de, frete }));
  }
  return semRepetir(saida);
}

function buscaShopee(nos) {
  const saida = [];
  let cartao = [];
  for (const n of nos) {
    if (/^itemCardLocation_/.test(n.id)) {
      const titulo = cartao.map((o) => o.texto.replace(/^[!\s]+/, '')).find((t) => t.length >= 15 && !/R\$|Vendido|Aval|^-\d+%$|^\d[.,]\d/.test(t)) || '';
      const precos = cartao.map((o) => o.texto).filter(soPreco).map(valor);
      const condicao = cartao.some((o) => /^no Pix$/i.test(o.texto)) ? 'no Pix' : cartao.some((o) => /^com cupom$/i.test(o.texto)) ? 'com cupom' : null;
      const frete = cartao.some((o) => /frete gr[áa]tis/i.test(o.texto)) ? 0 : null;
      if (titulo && precos.length) saida.push(produto('shopee', titulo, precos[0], { de: precos[1] || null, frete, condicao }));
      cartao = [];
    } else if (n.texto) cartao.push(n);
  }
  return semRepetir(saida);
}

/** Produtos com preço da tela de resultado de busca do app de uma loja. */
function lerBusca(loja, nos) {
  if (loja === 'amazon') return buscaAmazon(nos);
  if (loja === 'mercadoLivre') return buscaMercadoLivre(nos);
  if (loja === 'shopee') return buscaShopee(nos);
  return [];
}

// ---------- lojas: página de promoções ----------
/**
 * Cartão da Amazon: uma descrição só com selo, preço, preço anterior e nome; a entrega vem nos textos depois dela.
 * "Com oferta especial" é o preço de quem assina o Prime. Faixa de preço ("R$ 10,00 - R$ 20,00") não é preço.
 */
function promocoesAmazon(nos) {
  const saida = [];
  let p = null;
  for (const n of nos) {
    const m = n.desc.match(/(Preço da Oferta|Com oferta especial):\s*(R\$\s*[\d.]+,\d{2})(?:\s*De:\s*(R\$\s*[\d.]+,\d{2}))?\s*(.+)$/);
    if (m) {
      const prime = /especial/.test(m[1]);
      p = /^(?:[-–]|até|a)\s*R\$/i.test(m[4]) ? null : produto('amazon', m[4], valor(m[2]), { de: m[3] ? valor(m[3]) : null, exclusiva: prime, condicao: prime ? 'só para assinante Prime' : null });
      saida.push(p);
      continue;
    }
    if (!p) continue;
    if (/^title-/.test(n.id)) continue;
    if (/^Entrega GR[ÁA]TIS/i.test(n.texto)) p.frete = 0;
    else if (/^Entrega R\$/i.test(n.texto)) { const f = n.texto.match(/R\$\s*([\d.]+)(?:,(\d{2}))?/); if (f) p.frete = Number(f[1].replace(/\./g, '') + '.' + (f[2] || 0)); }
    else if (/primeiro pedido/i.test(n.texto) && p.frete === 0) p.frete = null; // grátis só para quem nunca comprou: para os outros, o frete não aparece
  }
  return semRepetir(saida);
}
/** Lista de ofertas do Mercado Livre: um `polycard_component` por produto. A vitrine (sem eles) é lida como a busca. */
function promocoesMercadoLivre(nos) {
  const cartoes = [];
  for (const n of nos) { if (n.id === 'polycard_component') cartoes.push([]); else if (cartoes.length) cartoes.at(-1).push(n); }
  if (!cartoes.length) return buscaMercadoLivre(nos);
  const reaisDe = (d) => { const m = d.match(/([\d.]+) Reais(?: e (\d+) Centavos)?/i); return m ? Number(m[1].replace(/\./g, '')) + Number(m[2] || 0) / 100 : null; };
  return semRepetir(cartoes.map((c) => {
    const i = c.findIndex((n) => n.id === 'current amount');
    // cartão cortado no alto da tela: tem preço, mas o nome já saiu; ele foi lido na tela anterior
    const titulo = c.slice(0, Math.max(0, i)).find((n) => !n.id && n.texto.length >= 8 && !/^(OFERTA|MAIS VENDIDO|RECOMENDADO|Patrocinado)|R\$|\d% ?OFF/.test(n.texto));
    if (!titulo) return null;
    const antes = c.find((n) => /^Antes: /i.test(n.desc)), depois = c.slice(i + 1).map((n) => n.desc || n.texto);
    return produto('mercadoLivre', titulo.texto, reaisDe(c[i].desc), { de: antes ? reaisDe(antes.desc) : null,
      frete: depois.some((t) => /^(?:(?:Frete|Chegará) )?gr[áa]tis(?! a partir)/i.test(t)) ? 0 : null, condicao: depois.some((t) => /^(?:\d+% OFF )?no Pix$/i.test(t)) ? 'no Pix' : null });
  }));
}
function promocoesShopee(nos) {
  const saida = [];
  let titulo = '', de = null, ultimo = null;
  for (const n of nos) {
    if (n.id === 'labelOriginalPrice') { de = valor(n.texto); continue; }
    if (n.id === 'labelActualPrice') {
      const preco = valor('R$ ' + n.texto);
      const p = titulo ? produto('shopee', titulo, preco, { de }) : null;
      saida.push(p); ultimo = p;
      titulo = ''; de = null; continue;
    }
    if (ultimo && /^(no Pix|com cupom)$/i.test(n.texto)) { ultimo.condicao = n.texto.toLowerCase().replace('pix', 'Pix'); continue; }
    if (!n.id && n.texto.length >= 25 && !/R\$|Pesquise aqui/.test(n.texto)) { titulo = n.texto.replace(/^[0!\s]+(?=\D)/, '').replace(/^\s*\[Ad\]\s*/i, ''); ultimo = null; }
  }
  return semRepetir(saida);
}
function lerPromocoes(loja, nos) {
  if (loja === 'amazon') return promocoesAmazon(nos);
  if (loja === 'mercadoLivre') return promocoesMercadoLivre(nos);
  if (loja === 'shopee') return promocoesShopee(nos);
  return [];
}

// ---------- quando o app não deixa ler ----------
const MOTIVOS = {
  login: (app) => `O app ${app.de} pediu para entrar na conta`,
  atualizar: (app) => `O app ${app.de} pediu para atualizar`,
  verificacao: (app) => `O app ${app.de} pediu uma verificação de segurança`,
  naoAbriu: (app) => `O app ${app.de} não abriu`,
  aviso: (app) => `Apareceu um aviso do celular por cima do app ${app.de}`,
  bloqueado: () => 'O celular está com senha na tela',
  telaApagada: () => 'A tela do celular não acendeu para a leitura',
  celular: () => 'O celular não respondeu',
  semProduto: (app) => `Abri o app ${app.de}, mas não achei produto com preço na tela`,
  semLoja: (app) => `Abri o app ${app.de}, mas não achei a loja de Rio do Sul para escolher`,
  cancelado: () => 'Você cancelou esta leitura',
  semCaminho: (app) => `Abri o app ${app.de}, mas não achei onde ficam as ofertas`,
};
const fraseDoMotivo = (loja, codigo) => (MOTIVOS[codigo] || MOTIVOS.semProduto)(NOMES[loja] || { de: 'da loja' });

/** 'login', 'atualizar' ou 'verificacao' quando a tela pede algo que só o dono resolve; senão null. */
function pedidoDaTela(nos) {
  const textos = nos.flatMap((n) => [n.texto, n.desc]).map(limpo).filter(Boolean);
  if (textos.some((t) => t.length < 160 && /n[ãa]o sou um rob[ôo]|verifica[çc][ãa]o de seguran[çc]a|captcha|deslize para (verificar|completar)|digite os caracteres/i.test(t))) return 'verificacao';
  const temPreco = textos.some((t) => RE_VALOR.test(t));
  if (temPreco) return null;
  if (textos.some((t) => t.length < 200 && /atualiz(e|ar) (o |seu )?(app|aplicativo)|nova vers[ãa]o (est[áa] )?dispon[íi]vel|atualiza[çc][ãa]o (obrigat[óo]ria|necess[áa]ria)|para continuar (utilizando|usando) o app|vers[ãa]o desatualizada/i.test(t))) return 'atualizar';
  if (textos.some((t) => t.length < 120 && /^(entrar|fazer login|fa[çc]a (o )?(seu )?login|acesse (a )?sua conta|entrar na (sua )?conta|entre ou cadastre-se|entrar ou criar conta|continuar com (o )?google)$|(digite|informe) (o )?(seu|sua) (cpf|e-?mail|senha|telefone)/i.test(t))) return 'login';
  return null;
}

module.exports = { NOMES, nosDoXml, lerOfertas, lerBusca, lerPromocoes, pedidoDaTela, fraseDoMotivo };
