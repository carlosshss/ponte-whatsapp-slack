'use strict';
// Ofertas dos mercados locais pelos APPS oficiais (Brasil Atacadista, Fort/Clube Mais, Catarinão).
// A tela traz produto, preço "de/por" e a seção de exclusivas do app; só leitura.
function decodificar(s) { return String(s || '').replace(/&#[0-9]+;/g, ' ').replace(/\s+/g, ' ').trim(); }
function ofertasDaTela(tela) {
  const ofertas = [];
  for (const n of tela) {
    const bruto = [n.texto, n.desc].filter(Boolean).map(decodificar).join('\n');
    const exclusivaDaSecao = /exclusiv|s[óo] no app|clube/i.test(bruto.split('\n')[0] || '');
    const linhas = bruto.split('\n').map((s) => s.trim()).filter(Boolean);
    let nome = '', precos = [], exclusiva = exclusivaDaSecao;
    const fechar = () => {
      if (nome && precos.length) {
        const fim = precos[precos.length - 1];
        if (fim > 0 && fim < 100000) ofertas.push({ produto: nome.slice(0, 70), preco: Math.round(fim) / 100, de: precos[0] > fim ? Math.round(precos[0]) / 100 : null, exclusiva: !!exclusiva });
      }
      nome = ''; precos = [];
    };
    for (const l of linhas) {
      const m = l.match(/^R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})$/);
      if (m) { const v = Math.round(Number(m[1].replace(/\./g, '').replace(',', '.')) * 100); if (v > 0) precos.push(v); continue; }
      if (/exclusiv|s[óo] no app/i.test(l)) { exclusiva = true; continue; }
      if (/^(r\$|saldo|voc[êe] j[áa]|minhas ofertas|guia|descontos|ler qrcode|ol[áa]|economizou|clube|fort|brasil|catar)/i.test(l)) continue;
      if (precos.length) fechar();
      nome = l; exclusiva = exclusivaDaSecao;
    }
    fechar();
  }
  const vistas = new Set();
  return ofertas.filter((o) => { const k = o.produto + '|' + o.preco; if (vistas.has(k)) return false; vistas.add(k); return true; });
}
module.exports = { ofertasDaTela, decodificar };
