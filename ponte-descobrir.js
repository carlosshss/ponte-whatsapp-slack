function criarDescobrir(ctx) {
  const { wa, log } = ctx;

// ----------------------------------------------------------------- modo descobrir
async function descobrir(msg) {
  if (msg.fromMe) return;
  const outro = msg.from;
  if (!/@(c\.us|lid)$/.test(outro)) return;
  let numero = outro.split('@')[0];
  if (outro.endsWith('@lid')) {
    try {
      const [r] = await wa.getContactLidAndPhone([outro]);
      if (r && r.pn) numero = r.pn.split('@')[0];
    } catch { /* ignora */ }
  }
  let nome = '';
  try {
    const ct = await msg.getContact();
    nome = ct.verifiedName || ct.name || ct.pushname || '';
  } catch { /* ignora */ }
  log(`mensagem de ${numero}${nome ? ` (${nome})` : ''}`);
}

async function listarConversasRecentes() {
  const chats = await wa.getChats();
  const individuais = chats.filter((ch) => !ch.isGroup && /@(c\.us|lid)$/.test(ch.id._serialized)).slice(0, 40);
  console.log('\nConversas recentes (número — nome):');
  for (const ch of individuais) {
    let numero = ch.id.user;
    if (ch.id._serialized.endsWith('@lid')) {
      try {
        const [r] = await wa.getContactLidAndPhone([ch.id._serialized]);
        if (r && r.pn) numero = r.pn.split('@')[0];
      } catch { /* ignora */ }
    }
    console.log(`  ${numero} — ${ch.name || ''}`);
  }
  console.log('\nCopie para o config.json o número de quem você quer autorizar.');
  console.log('Mensagens novas que chegarem vão aparecer abaixo (só o remetente, sem o texto). Ctrl+C para sair.\n');
}

  return { descobrir, listarConversasRecentes };
}

module.exports = { criarDescobrir };
