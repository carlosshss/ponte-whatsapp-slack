// Coordenação multi-agente: cada tarefa roda numa CÓPIA do código (multi/<id>/), nunca no código ativo.
// Uso:  node coordenador.js criar <id>      -> copia o código (multi/<id>/) e guarda a base (multi/<id>.base/)
//       node coordenador.js codex <id>      -> ChatGPT (Codex CLI, plano) desenvolve a partir de multi/<id>.txt
//       node coordenador.js testar <id>     -> node --check + node teste.js na cópia
//       node coordenador.js diff <id>       -> arquivos mudados e diff
//       node coordenador.js aplicar <id>    -> copia/patch para o código ativo, com backup em backup-multi/<id>/ (NÃO reinicia)
// Regras: nunca mexe em segredos.json/estado.json/config.json; PROIBIDOS não são aplicados.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const BASE = __dirname, M = path.join(BASE, 'multi');
const CODIGO = /\.(js|md|bat|vbs|html|css)$|^(package\.json|package-lock\.json|config\.exemplo\.json|segredos\.exemplo\.json)$/;
const PROIBIDOS = new Set(['melhorias.js', 'senha-painel.js', 'painel-senha.json', 'ia-externa.js', 'coordenador.js', 'segredos.json', 'estado.json', 'config.json']);
const PULA = new Set(['node_modules', 'multi', 'melhorias', 'backup-melhorias', 'backup-multi', 'backup-sessao', 'cofre', 'registros', 'historico', 'grupos', 'ia', 'zap', 'webhook', 'prints', 'transcritor', 'barramento']);
function arquivos(dir, rel = '') {
  const r = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (PULA.has(e.name) || e.name.startsWith('.')) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (e.name === 'painel-web') r.push(...arquivos(dir, p)); }
    else if (CODIGO.test(e.name)) r.push(p);
  }
  return r;
}
function copiar(origem, destino) {
  fs.rmSync(destino, { recursive: true, force: true });
  for (const f of arquivos(origem)) { fs.mkdirSync(path.dirname(path.join(destino, f)), { recursive: true }); fs.copyFileSync(path.join(origem, f), path.join(destino, f)); }
}
function mudados(id) {
  const cop = path.join(M, id), base = path.join(M, id + '.base');
  const a = new Set([...arquivos(cop), ...arquivos(base)]), r = [];
  for (const f of a) {
    const c = path.join(cop, f), b = path.join(base, f);
    const ec = fs.existsSync(c), eb = fs.existsSync(b);
    if (ec && eb && fs.readFileSync(c).equals(fs.readFileSync(b))) continue;
    r.push(f);
  }
  return r;
}
const acao = process.argv[2], id = process.argv[3];
if (!acao || !id) { console.log('uso: node coordenador.js criar|codex|testar|diff|aplicar <id>'); process.exit(1); }
const cop = path.join(M, id), base = path.join(M, id + '.base');
fs.mkdirSync(M, { recursive: true });
if (acao === 'criar') {
  copiar(BASE, cop); copiar(BASE, base);
  try { fs.symlinkSync(path.join(BASE, 'node_modules'), path.join(cop, 'node_modules'), 'junction'); } catch {}
  console.log(`cópia criada em multi/${id} (${arquivos(cop).length} arquivos)`);
} else if (acao === 'codex') {
  const prompt = fs.readFileSync(path.join(M, id + '.txt'), 'utf8');
  const r = cp.spawnSync('codex.cmd', ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-'], { cwd: cop, input: prompt, encoding: 'utf8', shell: true, timeout: 40 * 60000, maxBuffer: 20 * 1024 * 1024 });
  fs.writeFileSync(path.join(M, id + '.log'), `${r.stdout || ''}\n--- stderr ---\n${r.stderr || ''}`);
  console.log(`codex terminou (código ${r.status}); veja multi/${id}.log. Mudados: ${mudados(id).join(', ') || 'nenhum'}`);
} else if (acao === 'deepseek') {
  // DeepSeek (API): recebe a tarefa (multi/<id>.txt) e os arquivos listados em multi/<id>.arq; devolve blocos BUSCAR/TROCAR.
  (async () => {
    const ia = require('./ia-externa').criarIAExterna({ base: BASE, cfg: (() => { try { return JSON.parse(fs.readFileSync(path.join(BASE, 'config.json'), 'utf8')); } catch { return {}; } })(), log: console.log });
    if (!ia.temDeepseek()) { console.log('DeepSeek sem chave em segredos.json'); process.exit(1); }
    const tarefa = fs.readFileSync(path.join(M, id + '.txt'), 'utf8');
    const lista = fs.readFileSync(path.join(M, id + '.arq'), 'utf8').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const ctx = lista.map((f) => `===== ${f} =====\n${fs.readFileSync(path.join(cop, f), 'utf8').replace(/\r\n/g, '\n')}`).join('\n\n');
    const sistema = 'Você é um desenvolvedor Node.js sênior alterando a "ponte" WhatsApp⇄Slack. Responda SOMENTE neste formato, sem markdown em volta:\n### ARQUIVO: nome.js\n<<<<<<< BUSCAR\ntrecho EXATO que existe hoje (aparece uma única vez; inclua linhas vizinhas)\n=======\ntrecho novo\n>>>>>>> TROCAR\n(repita blocos; arquivo novo: <<<<<<< NOVO ... >>>>>>> FIM). No final: "RESUMO:" com até 3 linhas em português. Regras: estilo e português do projeto; sem segredos, eval, execução de comandos por mensagem; não altere melhorias.js, senha-painel.js, ia-externa.js, coordenador.js; novos testes em teste.js usando test() e assert como os existentes.';
    const msgs = [{ role: 'system', content: sistema }, { role: 'user', content: `${tarefa}\n\nArquivos atuais:\n${ctx}` }];
    let resp = await ia.deepseek(msgs, { maxTokens: 8000 });
    let r = ia.aplicarBlocos(resp, cop);
    for (let tent = 0; tent < 2 && r.erros.length; tent++) {
      copiar(base, cop); try { fs.symlinkSync(path.join(BASE, 'node_modules'), path.join(cop, 'node_modules'), 'junction'); } catch {}
      msgs.push({ role: 'assistant', content: resp }, { role: 'user', content: `Os blocos falharam:\n${r.erros.join('\n')}\nRefaça TODOS os blocos copiando o trecho BUSCAR literalmente dos arquivos acima.` });
      resp = await ia.deepseek(msgs, { maxTokens: 8000 }); r = ia.aplicarBlocos(resp, cop);
    }
    fs.writeFileSync(path.join(M, id + '.log'), resp);
    console.log(`deepseek: mudou ${r.mudou.join(', ') || 'nada'}; erros: ${r.erros.join(' | ') || 'nenhum'}`);
  })().catch((e) => { console.log('ERRO deepseek:', e.message); process.exit(1); });
} else if (acao === 'testar') {
  let ok = true;
  for (const f of mudados(id).filter((x) => x.endsWith('.js') && fs.existsSync(path.join(cop, x)))) { const r = cp.spawnSync('node', ['--check', f], { cwd: cop, encoding: 'utf8' }); if (r.status) { ok = false; console.log(`SINTAXE ${f}: ${r.stderr.split('\n')[0]}`); } }
  const t = cp.spawnSync('node', ['teste.js'], { cwd: cop, encoding: 'utf8', timeout: 180000 });
  const m = (t.stdout || '').match(/ℹ (pass|fail) \d+/g) || [];
  console.log(`${ok ? 'sintaxe ok' : 'SINTAXE COM ERRO'}; testes: ${m.join(' ')}`);
} else if (acao === 'diff') {
  for (const f of mudados(id)) {
    const r = cp.spawnSync('diff', ['-u', path.join(base, f), path.join(cop, f)], { encoding: 'utf8' });
    console.log(`\n##### ${f}${PROIBIDOS.has(f) ? '  (PROIBIDO)' : ''}\n${r.stdout || '(novo ou apagado)'}`);
  }
} else if (acao === 'aplicar') {
  const bk = path.join(BASE, 'backup-multi', id); const feitos = [], falhas = [];
  for (const f of mudados(id)) {
    if (PROIBIDOS.has(f)) { falhas.push(`${f}: protegido`); continue; }
    const vivo = path.join(BASE, f), c = path.join(cop, f), b = path.join(base, f);
    if (!fs.existsSync(c)) { falhas.push(`${f}: apagado na cópia (não aplico)`); continue; }
    if (fs.existsSync(vivo)) { fs.mkdirSync(path.dirname(path.join(bk, f)), { recursive: true }); fs.copyFileSync(vivo, path.join(bk, f)); }
    if (!fs.existsSync(vivo) || (fs.existsSync(b) && fs.readFileSync(vivo).equals(fs.readFileSync(b)))) { fs.mkdirSync(path.dirname(vivo), { recursive: true }); fs.copyFileSync(c, vivo); feitos.push(f); continue; }
    // o arquivo ativo mudou desde a base (outra tarefa): mescla com diff3
    const r = cp.spawnSync('diff3', ['-m', vivo, b, c], { encoding: 'utf8' });
    if (r.status === 0) { fs.writeFileSync(vivo, r.stdout); feitos.push(`${f} (mesclado)`); } else falhas.push(`${f}: conflito na mescla (ativo foi mudado por outra tarefa); refaça com base nova`);
  }
  console.log(`aplicados: ${feitos.join(', ') || 'nenhum'}\nnão aplicados: ${falhas.join(' | ') || 'nenhum'}\nbackup em backup-multi/${id}/. Reinicie só com o ok do dono.`);
}
