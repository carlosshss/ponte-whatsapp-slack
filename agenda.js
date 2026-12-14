// Agenda de contatos do dono (importada de um .vcf ou .csv). Fica só no PC,
// em agenda.json. Não cria canal no Slack: o canal só nasce quando o dono
// pede para mandar mensagem a alguém da agenda.

const fs = require('fs');
const u = require('./util');
const { lerJsonSeguro, gravarJsonSeguro } = require('./armazem-json');

function criarAgenda({ arquivo, log = () => {} }) {
  let cache = null;
  let mtime = -1;

  function ler() {
    try {
      const st = fs.statSync(arquivo);
      if (!cache || st.mtimeMs !== mtime) {
        const r = lerJsonSeguro(arquivo, null, { validar: (x) => !!x && typeof x === 'object' && !Array.isArray(x) });
        if (r.dados === null) throw new Error('agenda.json ilegível e sem cópia válida; o arquivo foi preservado');
        if (r.origem === 'copia') log('! agenda: arquivo ilegível; usando a última cópia válida');
        cache = r.dados;
        if (!Array.isArray(cache.contatos)) cache.contatos = [];
        mtime = st.mtimeMs;
      }
    } catch (e) {
      if (e.code !== 'ENOENT') log(`! agenda: ${e.message}`);
      if (!cache) cache = { contatos: [] };
    }
    return cache;
  }

  function salvar(contatos) {
    const dados = { atualizado: new Date().toISOString(), contatos };
    gravarJsonSeguro(arquivo, dados, { validar: (x) => !!x && Array.isArray(x.contatos) });
    cache = dados;
    mtime = fs.statSync(arquivo).mtimeMs;
  }

  /** Junta contatos novos aos que já estão (mesmo nome: soma os números). */
  function importar(novos) {
    const lista = ler().contatos.map((c) => ({ ...c, numeros: [...c.numeros] }));
    const porNome = new Map(lista.map((c) => [u.normalizarOpcao(c.nome), c]));
    let novosN = 0, atualizados = 0;
    for (const n of novos) {
      const k = u.normalizarOpcao(n.nome);
      const ex = porNome.get(k);
      if (ex) {
        const antes = ex.numeros.length;
        ex.numeros = [...new Set([...ex.numeros, ...n.numeros])];
        if (ex.numeros.length > antes) atualizados++;
      } else {
        const c = { nome: n.nome, numeros: [...new Set(n.numeros)] };
        lista.push(c);
        porNome.set(k, c);
        novosN++;
      }
    }
    salvar(lista);
    log(`agenda: ${novosN} novo(s), ${atualizados} atualizado(s), ${lista.length} no total`);
    return { novos: novosN, atualizados, total: lista.length };
  }

  /** Contatos cujo nome bate com o procurado (se algum bate exato, só esses). */
  function buscar(nome) {
    const achados = ler().contatos.map((c) => ({ ...c, nota: u.nomeCasa(c.nome, nome) })).filter((c) => c.nota);
    const exatos = achados.filter((c) => c.nota === 2);
    return exatos.length ? exatos : achados;
  }

  return { importar, buscar, total: () => ler().contatos.length };
}

module.exports = { criarAgenda };
