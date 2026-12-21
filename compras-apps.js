'use strict';
/**
 * Compras lidas nos APPS do celular (Shopee, Mercado Livre), pelo ADB do S20.
 * É a fonte que funciona onde o navegador é bloqueado (CAPTCHA). Só leitura: não mexe no carrinho
 * nem compra — para compra, a trava `compras-transacao.js` continua valendo.
 * Os resultados vêm SEM link (é o que aparece na tela do app) e por isso ficam numa faixa própria
 * da resposta; nunca entram no carrinho por engano.
 */
function criarAppsCompras({ apps, log = () => {}, agora = Date.now, aoLerEntregas = null } = {}) {
  /** Preços de uma busca nos apps. Cada loja falha sozinha: uma bloqueada não derruba as outras. */
  async function precos(termo, lojas = ['shopee', 'mercadoLivre']) {
    const saida = [];
    for (const loja of lojas) {
      try {
        const r = await apps.pesquisar(loja, termo);
        saida.push({ loja, produtos: (r.produtos || []).slice(0, 8), motivo: r.motivo || null });
      } catch (e) {
        log('! apps: ' + loja + ': ' + e.message);
        saida.push({ loja, produtos: [], motivo: 'indisponivel' });
      }
    }
    return saida;
  }
  /** Situação das entregas em cada app (o dono vê "a caminho", "entregue"…). */
  async function entregas(lojas = ['shopee', 'mercadoLivre', 'amazon']) {
    const saida = [];
    for (const loja of lojas) {
      try {
        const r = await apps.pedidos(loja);
        saida.push({ loja, itens: (r.itens || []).slice(0, 10), motivo: r.motivo || null });
      } catch (e) {
        log('! apps entregas: ' + loja + ': ' + e.message);
        saida.push({ loja, itens: [], motivo: 'indisponivel' });
      }
    }
    // quem chama pode gravar a última leitura (f04/UX58); falha ao gravar nunca derruba a leitura
    if (typeof aoLerEntregas === 'function') { try { aoLerEntregas(saida, agora()); } catch (e) { log('! apps entregas: gravar leitura: ' + e.message); } }
    return saida;
  }
  /** Alguém pediu login? A resposta só avisa — quem digita senha é o dono, no celular. */
  const pedidosDeLogin = (resultado) => (Array.isArray(resultado) ? resultado : [resultado]).filter((r) => r && r.motivo === 'login').map((r) => r.loja);
  const textoPrecos = (r) => {
    const linhas = [];
    for (const l of r) {
      if (l.motivo === 'login') { linhas.push('*' + nomeLoja(l.loja) + '*: o app pediu login — abra o app e entre na conta.'); continue; }
      if (l.motivo === 'bloqueado') { linhas.push('*' + nomeLoja(l.loja) + '*: o celular está com a tela bloqueada.'); continue; }
      if (['naoAbriu', 'aviso', 'atualizar', 'verificacao', 'indisponivel'].includes(l.motivo)) {
        linhas.push(require('./marketplaces/apps-leitores').fraseDoMotivo(l.loja, l.motivo === 'indisponivel' ? 'celular' : l.motivo) + '.');
        continue;
      }
      if (!l.produtos.length) { linhas.push('*' + nomeLoja(l.loja) + '*: nada encontrado no app.'); continue; }
      linhas.push('*' + nomeLoja(l.loja) + '* (no app):');
      for (const p of l.produtos.slice(0, 5)) linhas.push('• ' + p.nome + ' — ' + brl(p.preco));
    }
    return linhas.join('\n');
  };
  const nomeLoja = (k) => ({ shopee: 'Shopee', mercadoLivre: 'Mercado Livre', amazon: 'Amazon' })[k] || k;
  const brl = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
  return { precos, entregas, pedidosDeLogin, textoPrecos };
}
module.exports = { criarAppsCompras };
