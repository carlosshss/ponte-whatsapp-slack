// Bem-estar: calorias (foto, áudio ou texto) e lembrete de água.
// Tudo é estimativa e fica só no PC (estado.bemestar). Os avisos de água vão pelo número de avisos, se ligado.
//
// Comandos no grupo "Meu":
//   comi <o que comeu>          estima calorias/proteína/carbo/gordura e soma no dia (também: foto com legenda "comi")
//   calorias [hoje|ontem]       total do dia; refeições  lista; desfaz refeição | apaga refeição N
//   meta calorias 2000          meta diária (mostra quanto falta)
//   bebi [ml]                   registra água (padrão 250 ml); agua  mostra o dia
//   agua pausar | agua ligar | agua das 9 as 21 | agua a cada 90 min | meta agua 2500
const fs = require('fs');
const os = require('os');
const path = require('path');

const SISTEMA = `Você estima valores nutricionais de refeições para uma pessoa no Brasil. Responda SÓ com JSON:
{"itens":[{"nome":"...","porcao":"ex.: 1 concha, 150 g","kcal":0,"p":0,"c":0,"g":0}],"obs":"<opcional: suposição importante, ex. 'assumi 150 g de arroz'>"}
p = proteína (g), c = carboidrato (g), g = gordura (g), kcal inteiro. Use porções típicas brasileiras quando não houver medida e diga a suposição em "obs".
Se não houver comida na descrição/foto, responda {"itens":[],"obs":"não vi comida"}. Seja realista, sem inventar precisão: é estimativa.`;

function criarBemEstar({ estado, salvarEstado, claude, enviar, silencio = () => false, log = () => {} }) {
  const B = (estado.bemestar = estado.bemestar || {});
  B.refeicoes = B.refeicoes || []; B.seq = B.seq || 0; B.metaKcal = B.metaKcal || 0;
  B.agua = B.agua || { ativo: true, de: 9, ate: 21, cadaMin: 120, ultimo: 0, metaMl: 2000, copos: [] };
  const A = B.agua;
  const pad = (n) => String(n).padStart(2, '0');
  const dia = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const n0 = (x) => Math.round(Number(x) || 0);

  // ---------------------------------------------------------------- calorias
  function lerJson(txt) {
    const i = txt.indexOf('{'), f = txt.lastIndexOf('}');
    if (i < 0 || f < i) throw new Error('não entendi a resposta da estimativa');
    return JSON.parse(txt.slice(i, f + 1));
  }
  function registrar(desc, j) {
    const itens = (Array.isArray(j.itens) ? j.itens : []).map((x) => ({ nome: String(x.nome || '').slice(0, 80), porcao: String(x.porcao || '').slice(0, 60), kcal: n0(x.kcal), p: n0(x.p), c: n0(x.c), g: n0(x.g) }));
    if (!itens.length) return null;
    const soma = (k) => itens.reduce((s, x) => s + x[k], 0);
    const r = { id: ++B.seq, dia: dia(), hora: hm(), desc: String(desc || '').slice(0, 200), itens, kcal: soma('kcal'), p: soma('p'), c: soma('c'), g: soma('g'), obs: String(j.obs || '').slice(0, 200) };
    B.refeicoes.push(r);
    B.refeicoes = B.refeicoes.filter((x) => Date.now() - new Date(x.dia).getTime() < 120 * 86400000);
    salvarEstado();
    return r;
  }
  function totalDoDia(d) {
    const rs = B.refeicoes.filter((r) => r.dia === d);
    return { n: rs.length, kcal: rs.reduce((s, r) => s + r.kcal, 0), p: rs.reduce((s, r) => s + r.p, 0), c: rs.reduce((s, r) => s + r.c, 0), g: rs.reduce((s, r) => s + r.g, 0) };
  }
  function textoTotal(d = dia(), titulo = 'Hoje') {
    const t = totalDoDia(d);
    if (!t.n) return `🍽️ ${titulo}: nenhuma refeição anotada. Use: *comi arroz, feijão e bife* ou mande a foto do prato com a legenda "comi".`;
    const falta = B.metaKcal ? `\nMeta ${B.metaKcal} kcal: ${t.kcal <= B.metaKcal ? `faltam ${B.metaKcal - t.kcal}` : `passou ${t.kcal - B.metaKcal}`}.` : '';
    return `🍽️ ${titulo}: *${t.kcal} kcal* em ${t.n} refeição(ões) — proteína ${t.p} g, carboidrato ${t.c} g, gordura ${t.g} g.${falta}\n_Valores estimados, podem variar bastante._`;
  }
  function textoRefeicao(r) {
    const linhas = r.itens.map((x) => `• ${x.nome}${x.porcao ? ` (${x.porcao})` : ''}: ${x.kcal} kcal`);
    return `🍽️ Refeição nº ${r.id} (${r.hora}): *${r.kcal} kcal* — P ${r.p} g · C ${r.c} g · G ${r.g} g\n${linhas.join('\n')}${r.obs ? `\n_${r.obs}_` : ''}\n_É uma estimativa, não um valor exato._\n${textoTotal()}`;
  }
  async function registrarTexto(descricao, autorizado = () => true) {
    const saida = await claude('haiku', `Refeição: ${descricao}`, SISTEMA);
    if (!autorizado()) return null;
    const r = registrar(descricao, lerJson(saida));
    return r ? textoRefeicao(r) : '🍽️ Não consegui identificar comida nessa descrição. Descreva melhor (ex.: "comi 2 ovos mexidos e 1 pão com manteiga").';
  }
  /** m: mensagem de imagem (com downloadMedia). */
  async function registrarFoto(m, legenda = '', autorizado = () => true) {
    const media = await m.downloadMedia();
    if (!media || !media.data) throw new Error('não consegui baixar a foto');
    const ext = (String(media.mimetype || '').split('/')[1] || 'jpg').split(';')[0].replace('jpeg', 'jpg');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-prato-'));
    const arq = path.join(pasta, `prato.${ext}`);
    try {
      fs.writeFileSync(arq, Buffer.from(media.data, 'base64'));
      const saida = await claude('fundo', `Leia a foto ${arq} com a ferramenta Read e estime a refeição que aparece.${legenda ? ` Legenda do dono: ${legenda}` : ''}`, SISTEMA, { ferramentas: 'Read', pasta });
      if (!autorizado()) return null;
      const r = registrar(legenda || 'foto do prato', lerJson(saida));
      return r ? textoRefeicao(r) : '🍽️ Não vi comida nessa foto. Tente uma foto mais de perto, ou descreva: *comi ...*.';
    } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
  }

  // ---------------------------------------------------------------- água
  const mlDoDia = (d = dia()) => A.copos.filter((c) => c.dia === d).reduce((s, c) => s + c.ml, 0);
  function textoAgua() {
    const ml = mlDoDia();
    return `💧 Água hoje: *${ml} ml* de ${A.metaMl} ml (${Math.min(100, Math.round(ml * 100 / A.metaMl))}%).\nAviso ${A.ativo ? `ligado: a cada ${A.cadaMin} min, das ${A.de}h às ${A.ate}h` : 'pausado'}. Para registrar: *bebi* (250 ml) ou *bebi 500*.`;
  }
  async function tique() {
    if (!A.ativo || silencio()) return;
    const agora = new Date(); const h = agora.getHours() + agora.getMinutes() / 60;
    if (h < A.de || h >= A.ate) return;
    if (A.ultimo && Date.now() - A.ultimo < A.cadaMin * 60000 - 30000) return;
    if (mlDoDia() >= A.metaMl) return;
    A.ultimo = Date.now(); salvarEstado();
    const ml = mlDoDia();
    await enviar(`💧 Hora de beber água. Hoje: ${ml} de ${A.metaMl} ml. Responda *bebi* quando beber.`);
  }

  // ---------------------------------------------------------------- comandos
  async function comando(t, bruto = t) {
    let m;
    const orig = String(bruto || t).trim();
    if ((m = t.match(/^comi\s+(.{3,})$/s))) return registrarTexto(orig.slice(t.length - m[1].length));
    if (/^(calorias|calorias hoje|quantas calorias hoje|total do dia)$/.test(t)) return textoTotal();
    if (/^calorias ontem$/.test(t)) { const d = new Date(); d.setDate(d.getDate() - 1); return textoTotal(dia(d), 'Ontem'); }
    if (/^(refeicoes|minhas refeicoes)$/.test(t)) {
      const rs = B.refeicoes.filter((r) => r.dia === dia());
      return rs.length ? `🍽️ Refeições de hoje:\n${rs.map((r) => `${r.id}. ${r.hora} — ${r.desc} (${r.kcal} kcal)`).join('\n')}\n${textoTotal()}` : textoTotal();
    }
    if ((m = t.match(/^(?:desfaz|desfazer|apaga|apagar|remove)\s+refeicao(?:\s+(\d+))?$/))) {
      const alvo = m[1] ? B.refeicoes.find((r) => r.id === Number(m[1])) : [...B.refeicoes].reverse().find((r) => r.dia === dia());
      if (!alvo) return '🍽️ Não achei essa refeição. Veja a lista com *refeições*.';
      B.refeicoes = B.refeicoes.filter((r) => r !== alvo); salvarEstado();
      return `🗑️ Removi a refeição nº ${alvo.id} (${alvo.desc}).\n${textoTotal()}`;
    }
    if (/^meta calorias (0|desligar|sem meta)$/.test(t)) { B.metaKcal = 0; salvarEstado(); return '🎯 Meta de calorias desligada.'; }
    if (/^(?:desfaz|desfazer|apaga|apagar)\s+(?:copo|agua|bebi)$/.test(t)) {
      const i = A.copos.map((c) => c.dia).lastIndexOf(dia());
      if (i < 0) return '💧 Nada registrado hoje para desfazer.';
      const [x] = A.copos.splice(i, 1); salvarEstado(); return `🗑️ Removi ${x.ml} ml.\n${textoAgua().split('\n')[0]}`;
    }
    if ((m = t.match(/^meta calorias\s+(\d{3,5})$/))) { B.metaKcal = Number(m[1]); salvarEstado(); return `🎯 Meta diária: ${B.metaKcal} kcal.`; }
    if ((m = t.match(/^(?:bebi|tomei agua)(?:\s+(\d{2,4})\s*(?:ml)?)?$/))) {
      const ml = m[1] ? Number(m[1]) : 250;
      A.copos.push({ dia: dia(), hora: hm(), ml }); A.copos = A.copos.slice(-800); A.ultimo = Date.now(); salvarEstado();
      return `💧 +${ml} ml. ${textoAgua().split('\n')[0]}`;
    }
    if (/^(agua|agua hoje|lembrete de agua|aviso de agua)$/.test(t)) return textoAgua();
    if (/^agua (pausar|pausa|desligar|desliga|parar)$/.test(t)) { A.ativo = false; salvarEstado(); return '💧 Aviso de água pausado. Para voltar: *agua ligar*.'; }
    if (/^agua (ligar|liga|ativar|voltar)$/.test(t)) { A.ativo = true; salvarEstado(); return `💧 Aviso de água ligado: a cada ${A.cadaMin} min, das ${A.de}h às ${A.ate}h.`; }
    if ((m = t.match(/^agua das?\s+(\d{1,2})(?:h|:00)?\s*(?:as|a|-)\s*(\d{1,2})(?:h|:00)?$/)) && Number(m[1]) < Number(m[2]) && Number(m[2]) <= 24) {
      A.de = Number(m[1]); A.ate = Number(m[2]); salvarEstado(); return `💧 Aviso de água das ${A.de}h às ${A.ate}h, a cada ${A.cadaMin} min.`;
    }
    if ((m = t.match(/^agua a cada\s+(\d{1,3})\s*(min|minutos|h|hora|horas)$/))) {
      const min = /^h/.test(m[2]) ? Number(m[1]) * 60 : Number(m[1]);
      if (min < 20) return '💧 Intervalo mínimo: 20 min.';
      A.cadaMin = min; salvarEstado(); return `💧 Aviso de água a cada ${min} min, das ${A.de}h às ${A.ate}h.`;
    }
    if ((m = t.match(/^meta agua\s+(\d{3,5})(?:\s*ml)?$/))) { A.metaMl = Number(m[1]); salvarEstado(); return `💧 Meta de água: ${A.metaMl} ml por dia.`; }
    return null;
  }

  return { comando, tique, registrarTexto, registrarFoto, textoTotal, textoAgua };
}
module.exports = { criarBemEstar };
