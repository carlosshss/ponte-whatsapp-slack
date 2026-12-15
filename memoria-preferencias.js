'use strict';

const { randomUUID } = require('node:crypto');
const { cifrar, decifrar } = require('./cripto');
const { redigir }=require('./redigir');

const CAMPO = 'memoriaPainelCifrada';
const CANAIS = ['painel', 'avisos', 'meu'];
const TIPOS = { preferencia: 'Preferência', projeto: 'Contexto de projeto', decisao: 'Decisão', historico: 'Histórico de tarefa', temporaria: 'Nota temporária' };
const CONFIANCA = ['confirmada', 'hipotese'];
const SENSIVEL = /\b(?:senh[a-z]*|token|cvv|pin|cpf|cnpj|pix|credencia\w*|password|bearer|secret|api.?key)\b|\d{7,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
const seguro=s=>typeof s==='string'&&!SENSIVEL.test(s)&&redigir(s)===s;
const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const palavras = (s) => normalizar(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 3);

function diaValido(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T12:00:00');
  return Number.isFinite(d.getTime()) && require('./saude').dia(d) === v ? v : null;
}

function criarMemoriaPreferencias({ estado, salvarEstado, agora = Date.now, base = null }) {
  let cache = null;
  // sem PONTE_SENHA: chave própria, criada só enquanto ainda não existe memória gravada (nunca troca a chave de dados antigos)
  function chaveLocal() {
    if (!base) return undefined;
    const fs = require('node:fs'), arquivo = require('node:path').join(base, '.chave-memoria');
    try {
      if (!estado[CAMPO]) { try { fs.writeFileSync(arquivo, require('node:crypto').randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
      return fs.readFileSync(arquivo, 'utf8').trim() || undefined;
    } catch { return undefined; }
  }
  const senha = () => process.env.PONTE_SENHA || chaveLocal();
  function ler() {
    if (!senha()) return { disponivel: false, itens: [] };
    const dado = estado[CAMPO];
    if (!dado) return { disponivel: true, itens: [] };
    if (cache?.dado === dado && cache?.senha === senha()) return cache.resultado;
    try {
      const itens = JSON.parse(decifrar(Buffer.from(dado, 'base64'), senha()).toString('utf8'));
      if (!Array.isArray(itens)) throw new Error('Memória inválida');
      const resultado = { disponivel: true, itens: itens.filter((i) => i && seguro(i.texto) && Array.isArray(i.tags) && i.tags.every(seguro) && (!i.projeto||seguro(i.projeto)) && (!i.perfil||seguro(i.perfil)) && (!i.canais||Array.isArray(i.canais)&&i.canais.every(c=>CANAIS.includes(c)))).slice(-50) };
      cache = { dado, senha: senha(), resultado };
      return resultado;
    } catch { return { disponivel: false, itens: [] }; }
  }

  const vencida = (i) => !!i.expira && require('./saude').dia(agora()) > i.expira;

  function atualizar(c) {
    const { itens, disponivel } = ler();
    if (!disponivel) return { ok: false, texto: 'Memória cifrada indisponível.' };
    const atual = c.id ? itens.find((i) => i.id === c.id) : null;
    if (c.id && (!atual || atual.revisao !== c.revisao)) return { ok: false, texto: 'A memória mudou. Atualize a lista antes de editar.' };
    let proximo;
    if (c.acao === 'apagar' && atual) {
      proximo = itens.filter((i) => i !== atual);
    } else if (c.acao === 'salvar') {
      const texto = String(c.texto || '').trim();
      const tags = [...new Set(palavras(String(c.tags || '').slice(0, 180)))].slice(0, 6);
      if (texto.length < 3 || texto.length > 420 || !tags.length || !seguro(texto) || !seguro(tags.join(' '))) {
        return { ok: false, texto: 'Informe uma nota com palavras de busca. Retire senhas, chaves e identificadores pessoais.' };
      }
      const mantidos = itens.filter((i) => i === atual || !vencida(i));
      if (!atual && mantidos.length >= 150) return { ok: false, texto: 'A memória já tem 150 registros ativos. Apague os que não servem mais no painel.' };
      const tipo = c.tipo === undefined ? atual?.tipo || 'preferencia' : c.tipo;
      const confianca = c.confianca === undefined ? atual?.confianca || 'confirmada' : c.confianca;
      const projeto = String(c.projeto === undefined ? atual?.projeto || '' : c.projeto).trim().replace(/\s+/g, ' ');
      const validade = c.expira === undefined ? atual?.expira || '' : c.expira;
      const expira = validade ? diaValido(validade) : null;
      if (typeof tipo !== 'string' || !Object.hasOwn(TIPOS, tipo) || !CONFIANCA.includes(confianca) ||
          projeto.length > 60 || (projeto && (!palavras(projeto).length || !seguro(projeto)))) {
        return { ok: false, texto: 'Revise o tipo, a confiança ou o nome do projeto.' };
      }
      if (['projeto', 'decisao', 'historico'].includes(tipo) && !projeto) {
        return { ok: false, texto: 'Informe o projeto deste registro.' };
      }
      if (((validade || tipo === 'temporaria') && !expira) || (expira && vencida({ expira }))) {
        return { ok: false, texto: 'Informe uma data de validade a partir de hoje.' };
      }
      const canais = c.canais === undefined ? atual?.canais || ['painel'] : c.canais;
      const perfil = c.perfil === undefined ? atual?.perfil || '' : c.perfil;
      if (!Array.isArray(canais) || !canais.length || canais.length > CANAIS.length ||
          !canais.every((canal) => CANAIS.includes(canal)) || typeof perfil !== 'string' || (perfil && (!seguro(perfil)||!perfis().includes(perfil)))) {
        return { ok: false, texto: 'Escolha os canais e um perfil disponível.' };
      }
      const nota = { id: atual?.id || randomUUID(), revisao: randomUUID(), texto, tags, canais: [...new Set(canais)], perfil, em: agora(),
        tipo, projeto, confianca, expira, origem: c.origem === 'robo' ? 'robo' : 'painel' };
      proximo = atual ? mantidos.map((i) => i === atual ? nota : i) : [...mantidos, nota];
    } else return { ok: false, texto: 'Ação de memória indisponível.' };
    const anterior = estado[CAMPO];
    estado[CAMPO] = cifrar(Buffer.from(JSON.stringify(proximo)), senha()).toString('base64');
    try { salvarEstado(true); }
    catch (e) {
      if (anterior === undefined) delete estado[CAMPO]; else estado[CAMPO] = anterior;
      throw e;
    }
    return { ok: true, texto: c.acao === 'apagar' ? 'Registro removido da memória.' : 'Registro salvo na memória.' };
  }

  const PARADAS = new Set(['para', 'com', 'que', 'uma', 'uns', 'umas', 'dos', 'das', 'nos', 'nas', 'por', 'mais', 'muito', 'sempre', 'quando', 'sobre', 'entre', 'esta', 'este', 'isso', 'esse', 'essa', 'meu', 'minha', 'dono', 'robo', 'tambem', 'como', 'foi', 'sao', 'ele', 'ela']);
  /** O próprio robô guarda um fato duradouro (preferência, correção, regra da casa). Sem duplicar; recusa dados sensíveis. */
  function anotar(texto, { tipo = 'preferencia' } = {}) {
    const t = String(texto || '').trim().replace(/\s+/g, ' ');
    const chave = normalizar(t).replace(/[^a-z0-9]+/g, ' ').trim();
    if (ler().itens.some((i) => normalizar(i.texto).replace(/[^a-z0-9]+/g, ' ').trim() === chave)) return { ok: true, texto: 'Isso já estava na memória.', repetido: true };
    const tags = [...new Set(palavras(t).filter((p) => p.length >= 4 && !PARADAS.has(p)))].sort((a, b) => b.length - a.length).slice(0, 6);
    return atualizar({ acao: 'salvar', texto: t, tags: tags.join(' '), tipo, canais: ['painel', 'avisos', 'meu'], origem: 'robo' });
  }
  const resumo = (n = 10) => ler().itens.filter((i) => !vencida(i)).slice(-n).reverse().map((i) => '• ' + i.texto);

  const perfis = () => Object.keys(estado.perfis || {}).filter((k) => /^[a-z0-9_-]{1,40}$/i.test(k));

  function perfilDaEntrada(entrada) {
    const texto = normalizar(entrada);
    const citados = perfis().filter((nome) => new RegExp('(?:^|[^a-z0-9_-])perfil\\s+' + normalizar(nome) + '(?:$|[^a-z0-9_-])').test(texto));
    if (citados.length) return citados.length === 1 ? citados[0] : '';
    return perfis().includes(estado.perfilPadrao) ? estado.perfilPadrao : '';
  }

  function selecionar(entrada, { canal = 'painel', perfil = perfilDaEntrada(entrada) } = {}) {
    const termos = new Set(palavras(entrada));
    const frase = ' ' + normalizar(entrada).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
    const citaProjeto = (i) => !i.projeto || frase.includes(' ' + normalizar(i.projeto).replace(/[^a-z0-9]+/g, ' ').trim() + ' ');
    return ler().itens
      .filter((i) => !vencida(i) && citaProjeto(i))
      .filter((i) => (Array.isArray(i.canais) ? i.canais : ['painel']).includes(canal) && (!i.perfil || i.perfil === perfil))
      .map((i) => ({ i, peso: i.tags.filter((t) => termos.has(t)).length }))
      .filter((x) => x.peso).sort((a, b) => b.peso - a.peso || b.i.em - a.i.em).slice(0, 5).map(({ i }) => {
        if (!i.projeto && (!i.tipo || i.tipo === 'preferencia') && i.confianca !== 'hipotese') return i.texto;
        return [i.projeto, TIPOS[i.tipo], i.confianca === 'hipotese' ? 'hipótese informada no painel' : 'registrado no painel', i.texto]
          .filter(Boolean).join(' · ');
      });
  }

  return { anotar, resumo, listar: () => { const r = ler(); return { ...r, itens: r.itens.map((i) => ({ ...i, tags: [...i.tags], canais: [...(i.canais||['painel'])], vencida: vencida(i) })), perfis: perfis(), tipos: TIPOS }; }, atualizar, selecionar };
}

module.exports = { criarMemoriaPreferencias };
