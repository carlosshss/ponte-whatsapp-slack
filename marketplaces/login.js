'use strict';
/**
 * Login único numa loja (C02). Rode num computador COM TELA (não no S20):
 *   PONTE_SENHA="..." node marketplaces/login.js amazon|mercadoLivre|shopee [PASTA_DESTINO]
 * Abre um Chromium visível; você entra na sua conta (senha, MFA e CAPTCHA são com você), volta ao terminal e aperta Enter.
 * Só os cookies da própria loja são guardados, cifrados com a PONTE_SENHA, em <PASTA_DESTINO>/navegador-lojas/<loja>.cookies.enc.
 * Depois copie esse arquivo cifrado para a pasta de dados da Ponte no S20 (navegador-lojas/). Ele não vale sem a mesma PONTE_SENHA.
 */
const path = require('node:path');
const readline = require('node:readline');
const { LOJAS } = require('./lojas');
const sessao = require('./sessao');

async function main() {
  const [loja, destino = process.cwd()] = process.argv.slice(2);
  if (!LOJAS[loja]) { console.error('Uso: node marketplaces/login.js ' + Object.keys(LOJAS).join('|') + ' [PASTA_DESTINO]'); process.exit(1); }
  if (!process.env.PONTE_SENHA) { console.error('Defina PONTE_SENHA antes (a mesma do S20).'); process.exit(1); }
  const puppeteer = require('puppeteer-core');
  const executavel = process.env.NAVEGADOR || process.env.CHROME_PATH;
  if (!executavel) { console.error('Defina NAVEGADOR com o caminho do Chrome/Chromium instalado.'); process.exit(1); }
  const navegador = await puppeteer.launch({ executablePath: executavel, headless: false, defaultViewport: null });
  try {
    const pagina = await navegador.newPage();
    await pagina.goto(new URL(LOJAS[loja].carrinho).origin, { waitUntil: 'domcontentloaded' });
    console.log('Entre na sua conta ' + LOJAS[loja].nome + ' na janela aberta. Quando terminar, volte aqui e aperte Enter.');
    await new Promise((ok) => { const rl = readline.createInterface({ input: process.stdin }); rl.once('line', () => { rl.close(); ok(); }); });
    const { cookies } = await pagina.createCDPSession().then((c) => c.send('Network.getAllCookies'));
    const r = sessao.guardar(path.resolve(destino), loja, cookies);
    console.log('Sessão de ' + LOJAS[loja].nome + ' guardada (' + r.cookies + ' cookies, cifrados).');
  } finally { await navegador.close().catch(() => {}); }
}
main().catch((e) => { console.error('Falhou:', e.message); process.exit(1); });
