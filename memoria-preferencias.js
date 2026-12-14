'use strict';

const { randomUUID } = require('node:crypto');
const { cifrar, decifrar } = require('./cripto');

const CAMPO = 'memoriaPainelCifrada';
const SENSIVEL = /\b(?:senh[a-z]*|token|cvv|pin|cpf|cnpj|pix|credencia\w*|password|bearer|secret|api.?key)\b|\d{7,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const palavras = (s) => normalizar(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 3);

function criarMemoriaPreferencias({ estado, salvarEstado, agora = Date.now }) {
  let cache = null;
  const senha = () => process.env.PONTE_SENHA;
  function ler() {
    if (!senha()) return { disponivel: false, itens: [] };
    const dado = estado[CAMPO];
    if (!dado) return { disponivel: true, itens: [] };
    if (cache?.dado === dado && cache?.senha === senha()) return cache.resultado;
    try {
      const itens = JSON.parse(decifrar(Buffer.from(dado, 'base64'), senha()).toString('utf8'));
      if (!Array.isArray(itens)) throw new Error('Memória inválida');
      const resultado = { disponivel: true, itens: itens.filter((i) => i && typeof i.texto === 'string' && !SENSIVEL.test(i.texto) && Array.isArray(i.tags)).slice(-50) };
      cache = { dado, senha: senha(), resultado };
      return resultado;
    } catch { return { disponivel: false, itens: [] }; }
  }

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
      if (texto.length < 3 || texto.length > 420 || !tags.length || SENSIVEL.test(texto) || SENSIVEL.test(tags.join(' '))) {
        return { ok: false, texto: 'Informe uma preferência com palavras de busca. Retire senhas, chaves e identificadores pessoais.' };
      }
      if (!atual && itens.length >= 50) return { ok: false, texto: 'A memória já tem 50 preferências.' };
      const nota = { id: atual?.id || randomUUID(), revisao: randomUUID(), texto, tags, em: agora() };
      proximo = atual ? itens.map((i) => i === atual ? nota : i) : [...itens, nota];
    } else return { ok: false, texto: 'Ação de memória indisponível.' };
    const anterior = estado[CAMPO];
    estado[CAMPO] = cifrar(Buffer.from(JSON.stringify(proximo)), senha()).toString('base64');
    try { salvarEstado(true); }
    catch (e) {
      if (anterior === undefined) delete estado[CAMPO]; else estado[CAMPO] = anterior;
      throw e;
    }
    return { ok: true, texto: c.acao === 'apagar' ? 'Preferência removida.' : 'Preferência salva.' };
  }

  function selecionar(entrada) {
    const termos = new Set(palavras(entrada));
    return ler().itens.map((i) => ({ i, peso: i.tags.filter((t) => termos.has(t)).length }))
      .filter((x) => x.peso).sort((a, b) => b.peso - a.peso || b.i.em - a.i.em).slice(0, 3).map(({ i }) => i.texto);
  }

  return { listar: ler, atualizar, selecionar };
}

module.exports = { criarMemoriaPreferencias };
