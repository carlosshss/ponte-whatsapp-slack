// Importa um arquivo de contatos (.vcf ou .csv) para a agenda da ponte, pelo PC.
// Uso: node importar_contatos.js "C:\caminho\contatos.vcf"
// (Também dá para mandar o arquivo no grupo "Meu": a ponte importa sozinha.)

const fs = require('fs');
const path = require('path');
const u = require('./util');
const { criarAgenda } = require('./agenda');

const arq = process.argv[2];
if (!arq || !fs.existsSync(arq)) {
  console.error('Uso: node importar_contatos.js "<arquivo .vcf ou .csv>"');
  process.exit(1);
}
const r = u.contatosDeArquivo(fs.readFileSync(arq), path.basename(arq));
if (!r || !r.contatos.length) {
  console.error('Não achei contatos nesse arquivo (precisa ser .vcf, ou .csv com colunas de nome e telefone).');
  process.exit(1);
}
const s = criarAgenda({ arquivo: path.join(__dirname, 'agenda.json'), log: console.log }).importar(r.contatos);
console.log(`Lidos ${r.contatos.length} contatos (${r.formato}); ${r.ignorados} sem nome ou sem número com DDD ficaram de fora.`);
console.log(`${s.novos} novo(s), ${s.atualizados} com número novo. Total na agenda: ${s.total}.`);
