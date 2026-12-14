'use strict';
/** Só lê: mostra em que estado está o acesso de fora. Não imprime segredo nenhum. */
const fs = require('node:fs'), path = require('node:path'), net = require('node:net'), os = require('node:os'), cp = require('node:child_process');
const P = path.join(__dirname, '..'), casa = os.homedir();
const env = fs.existsSync(path.join(P, '.env')) ? fs.readFileSync(path.join(P, '.env'), 'utf8') : '';
const valor = (k) => ((env.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1] || '').trim();
const roda = (c, a) => { try { return cp.execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const porta = (host, p) => new Promise((ok) => { const s = net.connect({ host, port: p, timeout: 800 }); s.on('connect', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); s.on('timeout', () => { s.destroy(); ok(false); }); });
(async () => {
  console.log('PONTE_PAINEL_REMOTO_ATIVO:', valor('PONTE_PAINEL_REMOTO_ATIVO') || '(ausente)');
  console.log('marcador remoto-ativo:', fs.existsSync(path.join(P, '.painel-sessoes', 'remoto-ativo')) ? 'EXISTE' : 'não existe');
  console.log('autenticador TOTP do painel:', valor('PONTE_PAINEL_TOTP') ? 'configurado' : 'FALTA');
  console.log('dados do Cloudflare no .env:', ['HOST', 'CF_TEAM', 'CF_AUD', 'CF_EMAIL'].filter((k) => !valor('PONTE_PAINEL_' + (k === 'HOST' ? 'REMOTO_HOST' : k))).map((k) => 'falta ' + k).join(', ') || 'completos');
  console.log('cloudflared instalado:', roda('sh', ['-c', 'command -v cloudflared']) ? 'sim' : 'não', '| rodando:', roda('pgrep', ['-x', 'cloudflared']) ? 'SIM' : 'não', '| credencial do túnel:', fs.existsSync(path.join(casa, '.cloudflared')) ? 'existe' : 'não existe');
  const boot = path.join(casa, '.termux', 'boot'), liga = [...(fs.existsSync(boot) ? fs.readdirSync(boot).map((f) => path.join(boot, f)) : []), path.join(P, 's20', 'iniciar.sh')].filter((f) => /cloudflared/.test(fs.readFileSync(f, 'utf8')));
  console.log('liga o túnel sozinho:', liga.length ? 'SIM: ' + liga.join(', ') : 'não');
  const ip = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  for (const p of [3998, 3999, 8022]) console.log(`porta ${p}: no próprio celular ${await porta('127.0.0.1', p) ? 'aberta' : 'fechada'}${ip ? ', na rede de casa ' + (await porta(ip, p) ? 'aberta' : 'fechada') : ''}`);
})();
