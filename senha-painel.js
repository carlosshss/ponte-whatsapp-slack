// Define (ou troca) a senha do painel. Uso: node senha-painel.js   (a senha não aparece na tela nem no histórico)
const fs = require('fs'); const path = require('path');
const { hashSenha } = require('./painel');

function perguntar(texto) {
  return new Promise((ok) => {
    process.stdout.write(texto);
    const ent = process.stdin;
    if (!ent.isTTY) { // entrada redirecionada (teste): lê uma linha
      let b = ''; ent.setEncoding('utf8');
      ent.on('data', (c) => { b += c; const i = b.indexOf('\n'); if (i >= 0) { ent.pause(); ent.removeAllListeners('data'); ok(b.slice(0, i).replace(/\r$/, '')); } });
      return;
    }
    let s = '';
    ent.setRawMode(true); ent.resume(); ent.setEncoding('utf8');
    const ao = (c) => {
      for (const ch of c) {
        if (ch === '\r' || ch === '\n') { ent.setRawMode(false); ent.pause(); ent.removeListener('data', ao); process.stdout.write('\n'); return ok(s); }
        if (ch === '\u0003') { process.stdout.write('\nCancelado.\n'); process.exit(1); }
        if (ch === '\u007f' || ch === '\b') { if (s.length) { s = s.slice(0, -1); process.stdout.write('\b \b'); } continue; }
        if (ch >= ' ') { s += ch; process.stdout.write('*'); }
      }
    };
    ent.on('data', ao);
  });
}

(async () => {
  const a = await perguntar('Nova senha do painel (mínimo 10 caracteres): ');
  if (a.length < 10) { console.log('Muito curta. Nada foi alterado.'); return; }
  const b = await perguntar('Repita a senha: ');
  if (a !== b) { console.log('As senhas não conferem. Nada foi alterado.'); return; }
  fs.writeFileSync(path.join(__dirname, 'painel-senha.json'), JSON.stringify(hashSenha(a)));
  console.log('Senha salva (só o hash). Reinicie a ponte para ligar o painel: http://192.168.1.4:3998/');
})();
