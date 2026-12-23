'use strict';
/**
 * Folhas de pagamento no app do Wiipo (pedido do dono, 23/12/2026). Só leitura.
 *
 * Quem abre a tela, segura a trava e devolve o brilho é o apps-celular.js; aqui fica só o caminho dentro do app:
 * Holerite → lista de meses → cada folha que ainda não temos.
 *
 * REGRA DOS TOQUES: todo toque passa por `tocar(nome, nós)`, e só existem os de TOQUES. O alvo é procurado de novo na tela
 * lida naquele instante e precisa estar inteiro, dentro da área útil e sem outro botão por cima. Fora isso, só rolar e voltar.
 * Tela que não se reconhece (oferta, termos, atualização, login) termina a leitura com um código próprio.
 *
 * Uma folha só é entregue inteira e com proventos - descontos = líquido em centavos, sempre sob o título pedido.
 * Nada daqui escreve valor, nome ou empresa no log.
 */
const { createHash } = require('node:crypto');

const PACOTE = 'com.wiipo';
const PACOTE_PDF = 'com.google.android.apps.docs';
/** Área em que um item pode ser lido e tocado: abaixo do cabeçalho e acima da barra do app. */
const TOPO = 160, BASE = 2060;
const LIMITES = { esperas: 15, passo: 2000, abrindo: 30, telasLista: 12, telasFolha: 14, vezes: 2 };
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const BLOCOS = { proventos: 'content-payslip-resume-inf-button-2', descontos: 'content-payslip-resume-inf-button-1' };
const LINHA = 'content-payslip-resume-inf-text', SELETOR = 'picker-choose-month-text-1', OLHO = 'button-toggle-show-values';

const simples = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const RE_VALOR = /^-?\s*R\$\s*-?\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})$/, RE_NUMERO = /^-?\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})$/;
/** "R$ 1.234,56" → 123456. null se o texto não é só um valor. `solto`: aceita sem o R$. */
function centavos(t, solto = false) {
  const m = RE_VALOR.exec(String(t || '').trim()) || (solto ? RE_NUMERO.exec(String(t || '').trim()) : null);
  return m ? Number(m[1].replace(/\./g, '')) * 100 + Number(m[2]) : null;
}
const diaISO = (t) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(t || '')); return m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31 ? `${m[3]}-${m[2]}-${m[1]}` : null; };

const TIPOS = [[/^adiantamento 13\S* salario\b/, 'adiantamento13'], [/^13\S* salario integral\b/, '13'], [/^recibo de ferias\b/, 'ferias'], [/^calculo mensal\b/, 'mensal']];
/** "Cálculo Mensal - novembro - 2026" → { titulo, tipo, competencia, chave }. null se não é título de folha. */
function lerTitulo(texto) {
  const m = /^(.+?)\s+-\s+([a-zç]+)\s+-\s+(\d{4})$/i.exec(String(texto || '').trim());
  const mes = m ? MESES.indexOf(simples(m[2])) + 1 : 0;
  if (!mes) return null;
  const nome = simples(m[1]), tipo = (TIPOS.find(([re]) => re.test(nome)) || [null, 'outro'])[1], competencia = `${m[3]}-${String(mes).padStart(2, '0')}`;
  return { titulo: texto.trim(), tipo, competencia, chave: chaveDaFolha({ tipo, competencia, titulo: m[1] }) };
}
/** Identidade da folha: 'mensal 2026-11'. As de tipo que não conhecemos levam o nome junto, para duas no mesmo mês não se misturarem. */
function chaveDaFolha({ tipo, competencia, titulo }) {
  return `${tipo} ${competencia}` + (tipo === 'outro' ? ' ' + (simples(titulo).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'sem-nome') : '');
}
const RE_CHAVE = /^(?:(?:mensal|ferias|13|adiantamento13) \d{4}-\d{2}|outro \d{4}-\d{2} [a-z0-9-]{1,60})$/;
/** Muda se a folha mudou de líquido ou de data. É um resumo, não o valor. */
const marcaDe = ({ chave, liquidoCent, pagoEm }) => createHash('sha256').update([chave, liquidoCent, pagoEm].join('|')).digest('hex').slice(0, 16);

// ---------- o que está na tela ----------
const visivel = (n) => n.x2 > n.x1 && n.y2 - n.y1 >= 12 && n.y1 >= TOPO && n.y2 <= BASE;
const doApp = (nos) => nos.some((n) => n.pacote === PACOTE);
const listaAberta = (nos) => nos.some((n) => /^escolha o holerite/.test(simples(n.texto)));
const abaHolerite = (nos) => nos.find((n) => simples(n.desc) === 'holerite' && n.clicavel && n.y1 > 1900 && n.y2 > n.y1);
const oculto = (nos) => nos.some((n) => /\*{4}/.test(n.texto));
/** Título da folha aberta, no seletor. */
function tituloAberto(nos) {
  if (listaAberta(nos)) return null;
  const n = nos.find((x) => x.desc === SELETOR && lerTitulo(x.texto)) || nos.find((x) => lerTitulo(x.texto));
  return n ? lerTitulo(n.texto) : null;
}
const naFolha = (nos) => doApp(nos) && !listaAberta(nos) && (nos.some((n) => n.desc === SELETOR) || !!tituloAberto(nos)) && nos.some((n) => simples(n.texto) === 'meu holerite' || n.desc === OLHO);
/** 'lista', 'holerite', 'inicio' (tem a aba Holerite), 'login', 'atualizar', 'fora' (outro app) ou 'estranha'. */
function qualTela(nos) {
  if (!doApp(nos)) return 'fora';
  if (listaAberta(nos)) return 'lista';
  if (naFolha(nos)) return 'holerite';
  if (abaHolerite(nos)) return 'inicio';
  const t = nos.flatMap((n) => [simples(n.texto), simples(n.desc)]).filter((x) => x && x.length < 200);
  if (t.some((x) => /atualiz(e|ar) (o |seu )?(app|aplicativo)|nova versao|versao desatualizada/.test(x))) return 'atualizar';
  // tela de termos também fala em "entrar": só é login se pedir a identificação
  if (t.some((x) => /^(entrar|fazer login|login|acessar|acessar conta|acesse sua conta)$/.test(x)) || t.some((x) => /\b(esqueci (a |minha )?senha|(digite|informe|insira|confirme) (o |a )?(seu |sua )?(cpf|senha|e-?mail|celular|codigo|pin)|codigo de (acesso|verificacao))\b/.test(x))) return 'login';
  return 'estranha';
}
/** As linhas da lista que estão inteiras na tela: [{ ...título, no }]. A folha aberta atrás da lista não conta. */
function linhasDaLista(nos) {
  const i = nos.findIndex((n) => /^escolha o holerite/.test(simples(n.texto)));
  if (i < 0) return [];
  return nos.slice(i + 1).filter((n) => n.desc !== SELETOR && visivel(n) && n.y1 >= nos[i].y2).map((no) => ({ ...lerTitulo(no.texto), no })).filter((x) => x.chave);
}
/** Quanto a página andou entre duas telas, pelos itens que aparecem nas duas. 0 = parada; null = nada em comum. */
function quantoAndou(antes, depois) {
  const k = (n) => n.texto + '|' + n.desc, votos = new Map();
  const uteis = (nos) => nos.filter((n) => n.texto && visivel(n));
  const a = uteis(antes), b = uteis(depois), contar = (l, x) => l.filter((n) => k(n) === k(x)).length;
  for (const x of a) for (const y of b) {
    if (k(x) !== k(y)) continue;
    const d = x.y1 - y.y1;
    votos.set(d, (votos.get(d) || 0) + (contar(a, x) === 1 && contar(b, y) === 1 ? 10 : 1)); // descrição repetida vale menos
  }
  const peso = (d) => [...votos].reduce((s, [v, p]) => s + (Math.abs(v - d) <= 2 ? p : 0), 0);
  const andou = [...votos.keys()].filter((d) => Math.abs(d) > 2 && peso(d) >= 10).sort((x, y) => peso(y) - peso(x))[0];
  return andou ?? (votos.size ? 0 : null);
}
/** As linhas (nome e valor) dos blocos que estão inteiras na tela. */
function linhasDosBlocos(nos) {
  const partes = nos.filter((n) => n.desc.startsWith(LINHA) && n.texto && visivel(n)), comSimbolo = partes.some((n) => centavos(n.texto) !== null);
  const linhas = [];
  let nome = null;
  for (const n of partes) {
    const v = centavos(n.texto, !comSimbolo);
    if (v === null) { nome = n; continue; }
    if (nome && n.y1 < nome.y2 + 90 && n.y2 > nome.y1 - 10) linhas.push({ nome: nome.texto.replace(/\s+/g, ' ').trim(), valor: v, y: nome.y1 });
    nome = null;
  }
  return linhas.filter((l) => !/^(proventos|descontos|liquido|total( .*)?)$/.test(simples(l.nome)));
}
/** Valores que podem ser o do rótulo: o do próprio texto, o seguinte, o anterior e o mais perto. */
function valoresDoRotulo(nos, re) {
  const uteis = nos.filter((n) => n.texto && !n.desc.startsWith(LINHA)), v = uteis.map((n) => centavos(n.texto)), achados = new Set();
  uteis.forEach((n, i) => {
    if (v[i] !== null || !re.test(simples(n.texto))) return;
    const dentro = /R\$\s*-?[\d.]+,\d{2}/.exec(n.texto);
    if (dentro) { achados.add(centavos(dentro[0])); return; }
    const vizinhos = [v.findIndex((x, j) => j > i && x !== null), v.findLastIndex((x, j) => j < i && x !== null),
      ...uteis.map((_, j) => j).filter((j) => v[j] !== null).sort((a, b) => Math.hypot(uteis[a].x - n.x, uteis[a].y - n.y) - Math.hypot(uteis[b].x - n.x, uteis[b].y - n.y)).slice(0, 1)];
    for (const j of vizinhos) if (j >= 0) achados.add(v[j]);
  });
  return achados;
}
/** A data de "Recebeu dia". */
function dataDoPagamento(nos) {
  const i = nos.findIndex((n) => /\breceb\w* (no )?dia\b/.test(simples(n.texto)));
  return i < 0 ? null : diaISO(nos[i].texto) || nos.slice(i + 1).map((n) => diaISO(n.texto)).find(Boolean) || null;
}
/** Nomes repetidos ("Empréstimo eConsignado" duas vezes) ficam os dois: o segundo vira "Empréstimo eConsignado 2". */
function mapaDasLinhas(linhas) {
  const m = {};
  for (const l of linhas) { let nome = l.nome; for (let i = 2; Object.hasOwn(m, nome); i++) nome = `${l.nome} ${i}`; m[nome] = l.valor / 100; }
  return m;
}
/** O recibo de férias em PDF: { inicio, fim, dias, retorno, aquisitivo, salarioBase }. null sem o período. */
function lerReciboDeFerias(texto) {
  const t = String(texto || '').replace(/\s+/g, ' '), dia = '(\\d{2}/\\d{2}/\\d{4})';
  const p = new RegExp(`Per[ií]odo de F[ée]rias:?\\s*${dia}\\s*a\\s*${dia}`, 'i').exec(t);
  const inicio = p && diaISO(p[1]), fim = p && diaISO(p[2]);
  if (!inicio || !fim || fim < inicio) return null;
  const dias = /Dias (?:de )?F[ée]rias:?\s*(\d{1,2})\b/i.exec(t), volta = new RegExp(`Retorno ao Trabalho:?\\s*${dia}`, 'i').exec(t);
  const aq = new RegExp(`Per[ií]odo Aquisitivo:?\\s*${dia}\\s*a\\s*${dia}`, 'i').exec(t), base = /Sal[áa]rio Base:?\s*(?:R\$\s*)?([\d.]+,\d{2})/i.exec(t);
  return { inicio, fim, dias: dias ? Number(dias[1]) : Math.round((Date.parse(fim) - Date.parse(inicio)) / 86400000) + 1, retorno: volta ? diaISO(volta[1]) : null,
    aquisitivo: aq ? { inicio: diaISO(aq[1]), fim: diaISO(aq[2]) } : null, salarioBase: base ? (centavos(base[1], true) || 0) / 100 || null : null };
}

// ---------- os toques permitidos ----------
/** Todos os toques que este arquivo sabe dar. Cada um diz qual nó da tela é o alvo; nome fora daqui não existe. */
const TOQUES = {
  holerite: (nos) => abaHolerite(nos),
  olho: (nos) => nos.find((n) => n.desc === OLHO),
  seletor: (nos) => (listaAberta(nos) ? null : nos.find((n) => n.desc === SELETOR)),
  linha: (nos, chave) => linhasDaLista(nos).find((l) => l.chave === chave)?.no,
  setaProventos: (nos) => nos.find((n) => n.desc === BLOCOS.proventos),
  setaDescontos: (nos) => nos.find((n) => n.desc === BLOCOS.descontos),
  pdf: (nos) => (doApp(nos) ? nos.find((n) => simples(n.texto) === 'visualizar pdf') : null),
  // a janela "Abrir com" é do Android, não do Wiipo
  visualizador: (nos) => (doApp(nos) || !nos.some((n) => /^abrir com/.test(simples(n.texto))) ? null : nos.find((n) => simples(n.texto) === 'visualizador de pdf do drive')),
  soUmaVez: (nos) => (doApp(nos) || !nos.some((n) => /visualizador de pdf do drive/.test(simples(n.texto))) ? null : nos.find((n) => simples(n.texto) === 'so uma vez')),
};
/** Botão desenhado depois do alvo, por cima do ponto do toque e que não faz parte dele. */
function temBotaoPorCima(nos, alvo) {
  const dentro = (n) => n.x1 >= alvo.x1 && n.x2 <= alvo.x2 && n.y1 >= alvo.y1 && n.y2 <= alvo.y2;
  return nos.slice(nos.indexOf(alvo) + 1).some((n) => n.clicavel && n.x1 <= alvo.x && n.x2 >= alvo.x && n.y1 <= alvo.y && n.y2 >= alvo.y && !dentro(n));
}

const FRASES = {
  login: 'O wiipo pediu login de novo', atualizar: 'O app do wiipo pediu para atualizar', telaEstranha: 'O wiipo mostrou uma tela que não conheço; saí sem tocar em nada',
  semCaminho: 'Abri o wiipo, mas não cheguei à lista das folhas', naoFecha: 'Uma folha não fechou a conta e não foi guardada', naoAbriu: 'O app do wiipo não abriu',
  aviso: 'Apareceu um aviso do celular por cima do wiipo', bloqueado: 'O celular está com senha na tela', telaApagada: 'A tela do celular não acendeu para a leitura',
  celular: 'O celular não respondeu', cancelado: 'Você cancelou esta leitura',
};
const falha = (codigo) => Object.assign(new Error(codigo), { codigo });

/**
 * `capturar()` lê a tela; `olhar()` lê e confere que é o Wiipo ({ nos } ou { codigo }); `sh(comando)` fala com o celular.
 * ler() supõe a tela acesa e a trava com quem chamou.
 */
function criarAppWiipo({ capturar, olhar, sh, esperar, log = () => {}, limites = {} }) {
  const l = { ...LIMITES, ...limites };
  async function tela() {
    const v = await olhar();
    if (v.codigo) throw falha(v.codigo);
    return v.nos;
  }
  async function tocar(nome, nos, ...mais) {
    const alvo = TOQUES[nome](nos, ...mais);
    const cabe = alvo && alvo.x2 > alvo.x1 && alvo.y2 - alvo.y1 >= 12 && alvo.y1 >= 60 && alvo.y2 <= (['holerite', 'visualizador', 'soUmaVez'].includes(nome) ? 2400 : BASE);
    if (!cabe) return false;
    if (temBotaoPorCima(nos, alvo)) throw falha('telaEstranha');
    await sh(`input tap ${alvo.x} ${alvo.y}`);
    await esperar(1500);
    return true;
  }
  const voltar = async () => { await sh('input keyevent BACK'); await esperar(1500); };
  const rolar = async () => { await sh('input swipe 540 1600 540 900 400'); await esperar(1200); };
  async function aoTopo() { for (let i = 0; i < 3; i++) { await sh('input swipe 540 700 540 1900 200'); await esperar(600); } await esperar(600); }
  /** Espera uma das telas; login, atualização e tela desconhecida que não passa encerram a leitura. */
  async function chegar(...quais) {
    let q = '', nos = [];
    // abrindo, o app fica numa tela animada sem texto nenhum (15 s ou mais no S20): ela não gasta as tentativas, só o seu próprio prazo
    for (let i = 0, abrindo = 0; i < l.esperas; i++) {
      nos = await tela(); q = qualTela(nos);
      if (q === 'estranha' && abrindo < l.abrindo && !nos.some((n) => n.texto || n.desc)) { abrindo++; i--; await esperar(l.passo); continue; }
      if (quais.includes(q)) return { q, nos };
      if (q === 'atualizar' || (q === 'login' && i >= 2)) break; // o login pode aparecer um instante enquanto a sessão carrega
      await esperar(l.passo);
    }
    if (q === 'estranha') {
      // só os nomes técnicos dos componentes: servem para achar a causa e não trazem dado de ninguém
      const nomes = [...new Set(nos.map((n) => n.desc).filter((d) => /^[a-z]+(-[a-z0-9]+)+$/.test(d)))].slice(0, 12);
      log('! apps: wiipo: tela desconhecida; componentes: ' + (nomes.join(', ') || 'nenhum'));
    }
    throw falha(q === 'login' || q === 'atualizar' ? q : q === 'estranha' ? 'telaEstranha' : 'semCaminho');
  }
  async function abrir() {
    await sh(`am force-stop ${PACOTE}`).catch(() => {}); // começa sempre do mesmo ponto, como nos outros apps
    for (let vez = 1; ; vez++) {
      await sh(`monkey -p ${PACOTE} -c android.intent.category.LAUNCHER 1`);
      await esperar(6000);
      const v = await olhar();
      if (!v.codigo) break;
      if (v.codigo !== 'naoAbriu' || vez >= l.vezes) throw falha(v.codigo);
    }
    return irAoHolerite();
  }
  async function irAoHolerite() {
    for (let i = 0; i < 3; i++) {
      const { q, nos } = await chegar('inicio', 'holerite', 'lista');
      if (q === 'holerite') return nos;
      if (q === 'lista') await voltar();
      else { if (!await tocar('holerite', nos)) throw falha('semCaminho'); await esperar(2000); }
    }
    throw falha('semCaminho');
  }
  let mostrou = false; // os valores estão à vista: no fim é preciso ocultar
  const temValores = (nos) => nos.some((n) => centavos(n.texto) !== null);
  async function mostrarValores() {
    for (let i = 0; i < 6; i++) {
      await aoTopo();
      const { nos } = await chegar('holerite');
      if (!oculto(nos) && temValores(nos)) { mostrou = true; return; }
      if (oculto(nos) && await tocar('olho', nos)) mostrou = true;
    }
    throw falha('semCaminho');
  }
  /** Fim da leitura, dê no que der: valores ocultos de novo. Não confere cancelamento. false = não deu para confirmar. */
  async function ocultarValores() {
    for (let i = 0; i < 6; i++) {
      let nos = await capturar();
      if (!doApp(nos)) return false;
      if (listaAberta(nos)) { await voltar(); continue; }
      await aoTopo();
      nos = await capturar();
      const q = qualTela(nos);
      if (q === 'inicio') { await tocar('holerite', nos); await esperar(2000); continue; }
      if (q !== 'holerite') return false;
      if (oculto(nos)) return true;
      if (temValores(nos)) await tocar('olho', nos); // sem valor nenhum, ainda está carregando: tocar agora mostraria
    }
    return oculto(await capturar());
  }

  // ---------- a lista ----------
  async function abrirLista() {
    let nos = await tela();
    if (listaAberta(nos)) return;
    await aoTopo();
    for (let i = 0; i < 2; i++) {
      ({ nos } = await chegar('holerite', 'lista'));
      if (listaAberta(nos)) return;
      if (!await tocar('seletor', nos)) throw falha('semCaminho');
      await esperar(1000);
      if (listaAberta(await tela())) return;
    }
    throw falha('semCaminho');
  }
  async function subirLista() { for (let i = 0; i < 3; i++) { await sh('input swipe 540 1100 540 1900 200'); await esperar(500); } await esperar(500); }
  /** Todas as folhas da lista a partir de `desde` (AAAA-MM), da mais nova para a mais antiga, sem repetir. */
  async function lerLista(desde) {
    const vistas = new Map(), dobradas = new Set();
    await abrirLista();
    for (let t = 0, paradas = 0; t < l.telasLista && paradas < 2; t++) {
      const nos = await tela();
      if (!listaAberta(nos)) throw falha('semCaminho');
      const linhas = linhasDaLista(nos), antes = vistas.size;
      for (const { no, ...x } of linhas) {
        if (linhas.filter((y) => y.chave === x.chave).length > 1) dobradas.add(x.chave); // duas com o mesmo nome: não dá para saber qual abriu
        vistas.set(x.chave, x);
      }
      if (linhas.length && linhas.every((x) => x.competencia < desde)) break;
      paradas = vistas.size === antes ? paradas + 1 : 0;
      await rolar();
    }
    if (!vistas.size) throw falha('semCaminho');
    return { folhas: [...vistas.values()].filter((x) => x.competencia >= desde && !dobradas.has(x.chave)).sort((a, b) => b.competencia.localeCompare(a.competencia)), dobradas: [...dobradas] };
  }
  /** Valores e datas da tela: muda quando a folha aberta muda. */
  const assinatura = (nos) => (oculto(nos) || !temValores(nos) ? null : nos.filter((n) => centavos(n.texto) !== null || diaISO(n.texto)).map((n) => n.texto).join('|'));
  /** A folha na tela, com os valores à vista. */
  async function pronta(nos) { if (!oculto(nos)) { mostrou = true; return nos; } await mostrarValores(); return tela(); }
  /** Abre uma folha da lista e só volta quando o título na tela é o dela e os valores já não são os da folha anterior. */
  async function abrirFolha(f) {
    let nos = await tela(), anterior = null;
    if (!listaAberta(nos)) {
      await aoTopo();
      nos = await tela();
      if (tituloAberto(nos)?.chave === f.chave) return pronta(nos);
      anterior = assinatura(nos);
      await abrirLista();
    }
    await subirLista();
    let tocou = false;
    for (let t = 0; t < l.telasLista && !tocou; t++) {
      nos = await tela();
      const linha = linhasDaLista(nos).find((x) => x.chave === f.chave);
      // perto do fim da tela o toque não pega: sobe a linha primeiro, se a lista ainda rolar
      if (linha && linha.no.y2 > 1800) {
        await sh('input swipe 540 1600 540 1200 400'); await esperar(1200);
        nos = await tela();
      }
      tocou = await tocar('linha', nos, f.chave);
      if (!tocou) await rolar();
    }
    if (!tocou) throw falha('naoAchei');
    for (let i = 0; i < 8; i++) {
      await esperar(1500);
      nos = await tela();
      if (tituloAberto(nos)?.chave === f.chave && (oculto(nos) || (temValores(nos) && assinatura(nos) !== anterior))) return pronta(nos);
    }
    throw falha('tituloTrocado');
  }

  // ---------- uma folha ----------
  /** As linhas à vista entre a seta de um bloco e a seguinte. */
  function linhasSobASeta(nos, desc) {
    const b = nos.find((n) => n.desc === desc);
    if (!b) return null;
    const proxima = Math.min(Infinity, ...Object.values(BLOCOS).filter((d) => d !== desc).flatMap((d) => nos.filter((n) => n.desc === d && n.y1 > b.y1).map((n) => n.y1)));
    return linhasDosBlocos(nos).filter((x) => x.y >= b.y1 && x.y < proxima).length;
  }
  /** Abre os blocos pedidos. Se o toque fechou (o bloco já estava aberto), toca de novo. */
  async function abrirBlocos(quais = Object.keys(BLOCOS)) {
    const falta = new Set(quais);
    await aoTopo();
    let nos = await tela(), fim = false;
    for (let t = 0; t < l.telasFolha && falta.size; t++) {
      for (const bloco of [...falta]) {
        const desc = BLOCOS[bloco], seta = bloco === 'proventos' ? 'setaProventos' : 'setaDescontos';
        for (let vez = 0; vez < 3 && falta.has(bloco); vez++) {
          const b = nos.find((n) => n.desc === desc);
          if (!b || !visivel(b) || (b.y1 > 1600 && !fim)) break; // embaixo demais: as linhas não apareceriam
          const antes = linhasSobASeta(nos, desc);
          if (!await tocar(seta, nos)) break;
          nos = await tela();
          const agora = linhasSobASeta(nos, desc);
          if (agora === null || agora > antes || vez === 2) falta.delete(bloco); // não abriu em três: a conta dirá
        }
      }
      if (!falta.size || fim) break;
      const antes = nos;
      await rolar();
      nos = await tela();
      fim = quantoAndou(antes, nos) === 0;
    }
  }
  /** Percorre a folha aberta, do topo ao fim, juntando as linhas pela posição na página. */
  async function percorrer(f) {
    await aoTopo();
    let nos = await tela(), desloc = 0, parada = 0;
    const linhas = [], botoes = [], outros = new Set(), liquidos = new Set();
    let pagoEm = null;
    for (let t = 0; t < l.telasFolha; t++) {
      if (oculto(nos)) throw falha('oculto');
      const titulo = tituloAberto(nos);
      if ((titulo || !t) && titulo?.chave !== f.chave) throw falha('tituloTrocado');
      pagoEm = pagoEm || dataDoPagamento(nos);
      for (const n of nos) for (const [bloco, desc] of Object.entries(BLOCOS)) if (n.desc === desc && visivel(n) && !botoes.some((b) => b.bloco === bloco)) botoes.push({ bloco, y: n.y1 + desloc });
      for (const x of linhasDosBlocos(nos)) { const y = x.y + desloc; if (!linhas.some((z) => Math.abs(z.y - y) <= 8 && z.nome === x.nome && z.valor === x.valor)) linhas.push({ ...x, y }); }
      for (const n of nos) if (!n.desc.startsWith(LINHA) && centavos(n.texto) !== null) outros.add(centavos(n.texto));
      for (const v of valoresDoRotulo(nos, /\bliquido\b/)) liquidos.add(v);
      if (nos.some((n) => simples(n.texto) === 'powered by' && visivel(n))) break;
      const antes = nos;
      await rolar();
      nos = await tela();
      const d = quantoAndou(antes, nos);
      if (d === null) throw falha('naoFecha'); // perdeu a emenda entre as telas: nada garante que não faltou linha
      desloc += d;
      parada = d ? 0 : parada + 1;
      if (parada >= 2) break;
    }
    return { linhas, botoes, outros, liquidos, pagoEm };
  }
  /** Lê a folha que está aberta. Lança 'naoFecha' se a conta não bater em centavos com o que o app mostra. */
  async function lerAberta(f) {
    const partes = { proventos: [], descontos: [] };
    const juntar = ({ linhas, botoes }, quais) => {
      for (const x of linhas.sort((a, b) => a.y - b.y)) {
        const b = botoes.filter((z) => z.y <= x.y).sort((a, c) => c.y - a.y)[0];
        if (!b) throw falha('naoFecha');
        if (quais.includes(b.bloco)) partes[b.bloco].push(x);
      }
    };
    await abrirBlocos();
    const lido = await percorrer(f), { outros, liquidos, pagoEm } = lido;
    juntar(lido, Object.keys(partes));
    // se abrir um bloco fechar o outro, o que ficou vazio é lido à parte
    for (const bloco of Object.keys(partes)) if (!partes[bloco].length && lido.botoes.some((b) => b.bloco === bloco)) { await abrirBlocos([bloco]); juntar(await percorrer(f), [bloco]); }
    const soma = (p) => p.reduce((s, x) => s + x.valor, 0), P = soma(partes.proventos), D = soma(partes.descontos), L = P - D;
    // os três totais do app têm de ser os das linhas: assim nenhuma linha faltou nem foi contada duas vezes
    if (!pagoEm || !P || L < 0 || !liquidos.has(L) || !outros.has(P) || (D && !outros.has(D))) throw falha('naoFecha');
    return { chave: f.chave, marca: marcaDe({ chave: f.chave, liquidoCent: L, pagoEm }),
      folha: { tipo: f.tipo, competencia: f.competencia, pagoEm, liquido: L / 100, proventos: mapaDasLinhas(partes.proventos), descontos: mapaDasLinhas(partes.descontos), ...(f.tipo === 'outro' ? { titulo: f.titulo.replace(/\s+-\s+\S+\s+-\s+\d{4}$/, '') } : {}) } };
  }
  /** Período das férias, no PDF do recibo. null se não der: a folha vale sem ele. */
  async function lerPdf() {
    try {
      await aoTopo();
      for (let t = 0, tocou = false; !tocou; t++) {
        const nos = await tela();
        tocou = await tocar('pdf', nos);
        if (!tocou) { if (t >= l.telasFolha || nos.some((n) => simples(n.texto) === 'powered by' && visivel(n))) return null; await rolar(); }
      }
      for (let i = 0, escolheu = false; i < 10; i++) {
        await esperar(2000);
        const nos = await capturar();
        if (!escolheu && await tocar('visualizador', nos)) { escolheu = true; continue; }
        if (await tocar('soUmaVez', nos)) continue;
        if (nos.some((n) => n.pacote === PACOTE_PDF)) { const r = lerReciboDeFerias(nos.flatMap((n) => [n.desc, n.texto]).join(' ')); if (r) return r; }
      }
      return null;
    } catch (e) { if (e.codigo === 'cancelado') throw e; return null; }
    finally { for (let i = 0; i < 4 && !doApp(await capturar()); i++) await voltar(); }
  }
  /** Lê uma folha da lista; se o título ou a conta não baterem, tenta mais uma vez. null = não deu, e nada dela é entregue. */
  async function lerFolha(f, anterior) {
    for (let vez = 1; ; vez++) {
      try {
        await abrirFolha(f);
        const r = await lerAberta(f);
        // com outro título e os mesmos valores, o app ainda estava com a folha anterior na tela
        if (anterior && anterior.chave !== f.chave && marcaDe({ chave: anterior.chave, liquidoCent: Math.round(r.folha.liquido * 100), pagoEm: r.folha.pagoEm }) === anterior.marca) throw falha('tituloTrocado');
        if (f.tipo !== 'ferias') return r;
        const recibo = await lerPdf();
        return { ...r, ferias: recibo, semPeriodo: !recibo };
      } catch (e) {
        if (!['naoFecha', 'tituloTrocado', 'naoAchei', 'oculto'].includes(e.codigo)) throw e;
        log(`! apps: wiipo: ${f.chave}: ${{ naoFecha: 'a conta não fechou', tituloTrocado: 'o app não abriu a folha pedida', naoAchei: 'não achei a linha na lista', oculto: 'os valores estavam ocultos' }[e.codigo]} (tentativa ${vez} de ${l.vezes})`);
        if (vez >= l.vezes) return null;
      }
    }
  }
  /** A última mensal que já temos continua igual? Só olha o começo dela. Na dúvida, true. */
  async function continuaIgual(f, marca) {
    let nos;
    try { nos = await abrirFolha(f); } catch (e) { if (['tituloTrocado', 'naoAchei'].includes(e.codigo)) return true; throw e; }
    const pagoEm = dataDoPagamento(nos), liquidos = [...valoresDoRotulo(nos, /\bliquido\b/)];
    return !pagoEm || !liquidos.length || liquidos.some((v) => marcaDe({ chave: f.chave, liquidoCent: v, pagoEm }) === marca);
  }

  /**
   * conhecidas: { [chave]: marca } do que já temos; desde: 'AAAA-MM'; pular: chaves que já falharam demais;
   * conferirMensal: abre também a última mensal que já temos e a relê se mudou (sem isso, nada novo = só a lista);
   * aoLer(r): recebe cada folha pronta, na hora; parar(): depois de cada folha, um código para parar por aqui; so: filtro (usado na prova).
   * Devolve { codigo, motivo, leuLista, naLista, lidas, faltam, falhas, dobradas }. Nunca lança.
   */
  async function ler({ conhecidas = {}, desde = '0000-00', pular = [], conferirMensal = false, aoLer = async () => {}, parar = () => null, so = null } = {}) {
    const r = { codigo: null, motivo: null, leuLista: false, naLista: 0, lidas: 0, faltam: 0, falhas: [], dobradas: [] };
    try {
      mostrou = false;
      const inicio = await abrir();
      if (temValores(inicio)) mostrou = true; // já estavam à vista: também saem ocultos
      const { folhas, dobradas } = await lerLista(desde);
      Object.assign(r, { leuLista: true, naLista: folhas.length, dobradas, titulos: folhas.map((f) => f.titulo) });
      let fazer = folhas.filter((f) => !Object.hasOwn(conhecidas, f.chave) && !pular.includes(f.chave));
      if (so) fazer = so(folhas);
      const mensal = so || !conferirMensal ? null : folhas.find((f) => f.tipo === 'mensal');
      r.faltam = fazer.length;
      if (mensal && conhecidas[mensal.chave] && !await continuaIgual(mensal, conhecidas[mensal.chave])) { fazer.unshift(mensal); r.faltam++; }
      let anterior = null;
      for (const f of fazer) {
        const lida = await lerFolha(f, anterior);
        if (!lida) { r.falhas.push(f.chave); r.faltam--; } else {
          anterior = lida;
          const mudou = Object.hasOwn(conhecidas, f.chave);
          if (!mudou || lida.marca !== conhecidas[f.chave]) { await aoLer({ ...lida, titulo: f.titulo, mudou }); r.lidas++; }
          r.faltam--;
        }
        const porque = r.faltam ? parar() : null;
        if (porque) { r.codigo = porque; break; }
      }
      if (!r.codigo && r.falhas.length) r.codigo = 'naoFecha';
    } catch (e) {
      r.codigo = e.codigo || 'celular';
      if (!e.codigo) log('! apps: wiipo: o celular não respondeu'); // a mensagem do erro pode trazer o comando inteiro
      if (r.codigo === 'telaEstranha') await voltar().catch(() => {});
    }
    if (mostrou) try { if (!await ocultarValores()) log('! apps: wiipo: não confirmei os valores ocultos no fim'); } catch { log('! apps: wiipo: não consegui ocultar os valores no fim'); }
    r.motivo = r.codigo ? FRASES[r.codigo] || null : null;
    return r;
  }
  return { ler };
}

module.exports = { criarAppWiipo, PACOTE, TOQUES, FRASES, RE_CHAVE, BLOCOS, lerTitulo, chaveDaFolha, marcaDe, centavos, qualTela, linhasDaLista, linhasDosBlocos, quantoAndou, mapaDasLinhas, valoresDoRotulo, dataDoPagamento, lerReciboDeFerias, simples };
