'use strict';
/** Liga o código autenticador do painel. SÓ o dono roda, num terminal: o segredo aparece na tela dele e não vai para log nenhum. */
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path'), readline = require('node:readline');
const { chaveTotp, conferirTotp } = require('../painel-login');
const env = path.join(__dirname, '..', '.env');
if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error('Rode você mesmo, num terminal interativo.'); process.exit(1); }
const atual = fs.existsSync(env) ? fs.readFileSync(env, 'utf8') : '';
if (/^PONTE_PAINEL_TOTP=.+$/m.test(atual)) { console.log('O autenticador já está configurado. Para trocar, apague a linha PONTE_PAINEL_TOTP do .env e rode de novo.'); process.exit(0); }
const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const bits = [...crypto.randomBytes(20)].map((b) => b.toString(2).padStart(8, '0')).join('');
const segredo = bits.match(/.{5}/g).map((g) => alfabeto[parseInt(g, 2)]).join('');
console.log('\nNo aplicativo autenticador, escolha "inserir chave de configuração" (tipo: baseada em tempo).\nNome: Painel da ponte\nChave: ' + segredo.match(/.{4}/g).join(' ') + '\n');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('Digite o código de 6 números que o aplicativo mostrar: ', (codigo) => {
  rl.close();
  if (conferirTotp(chaveTotp(segredo), codigo.trim(), Date.now(), -1) === null) { console.log('Código não confere. Nada foi gravado. Rode de novo.'); process.exit(1); }
  fs.writeFileSync(env, atual.replace(/^PONTE_PAINEL_TOTP=.*\r?\n?/m, '').replace(/\n?$/, '\n') + 'PONTE_PAINEL_TOTP=' + segredo + '\n', { mode: 0o600 });
  console.log('Gravado. Mande *reinicia* no grupo Meu. Daí em diante o painel pede senha e código, também em casa.');
});
