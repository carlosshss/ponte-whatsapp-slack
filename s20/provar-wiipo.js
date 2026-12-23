'use strict';
/**
 * Prova da leitura das folhas no aparelho: abre o Wiipo, lê a lista e UMA folha, e diz só os títulos e se a conta fechou.
 * Não mostra valor, não grava nada e não avisa ninguém. Espera a vez se o leitor estiver usando o celular.
 *
 * Uso: node s20/provar-wiipo.js [mensal|ferias|13|adiantamento13]   (sem nada: a última mensal; "ferias" prova também o PDF)
 *   PONTE_BASE = pasta da Ponte, para usar a mesma trava da tela que o leitor.
 */
const fs = require('node:fs');
const path = require('node:path');
const { criarAppsCelular } = require('../marketplaces/apps-celular');
const { criarTravaDaTela } = require('../tela-trava');

const base = process.env.PONTE_BASE || ['/data/data/com.termux/files/home/ponte', path.join(__dirname, '..')].find((p) => fs.existsSync(path.join(p, 'leitor')));
const tipo = process.argv[2] || 'mensal';
if (!base) { console.error('Não achei a pasta da Ponte. Diga em PONTE_BASE.'); process.exit(2); }

(async () => {
  const log = (t) => console.log('  ' + t);
  const apps = criarAppsCelular({ log, trava: criarTravaDaTela({ arquivo: path.join(base, 'leitor', 'tela.trava'), quem: 'provar-wiipo', log }), arquivoTempoDeTela: path.join(base, 'leitor', 'tempo-de-tela.txt') });
  // interrompida com Ctrl+C: devolve brilho e tempo de tela e solta a trava
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { apps.largarTela().finally(() => process.exit(130)); });
  const inicio = Date.now();
  let lida = null, pedida = null;
  const r = await apps.lerFolhas({ so: (folhas) => { pedida = folhas.find((f) => f.tipo === tipo) || null; return pedida ? [pedida] : []; }, aoLer: async (f) => { lida = f; } });
  console.log(r.leuLista ? `Folhas na lista: ${r.naLista}` : 'Não cheguei à lista.');
  for (const t of r.titulos || []) console.log('  - ' + t);
  if (r.dobradas.length) console.log('Com nome repetido, não lidas: ' + r.dobradas.join(', '));
  if (lida) {
    console.log(`Li "${lida.titulo}": a conta fecha em centavos (${Object.keys(lida.folha.proventos).length} proventos, ${Object.keys(lida.folha.descontos).length} descontos, com a data do pagamento).`);
    if (tipo === 'ferias') console.log(lida.ferias ? 'O PDF do recibo trouxe o período das férias.' : 'O PDF do recibo não trouxe o período: a folha vale sem ele.');
  } else if (r.leuLista) console.log(pedida ? `Não li "${pedida.titulo}".` : `Não há folha do tipo ${tipo} na lista.`);
  if (r.codigo) console.log(`Parou: ${r.codigo}${r.motivo ? ' (' + r.motivo + ')' : ''}`);
  console.log(`Levou ${Math.round((Date.now() - inicio) / 1000)} s.`);
  process.exit(lida && !r.codigo ? 0 : 1);
})().catch(() => { console.error('A prova falhou.'); process.exit(1); });
