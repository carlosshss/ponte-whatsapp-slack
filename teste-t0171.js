'use strict';
// T-0171: responder CITANDO um arquivo na conversa direta (fatura) é como mandar o arquivo de novo com o pedido.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const LEITURA = 'RESUMO: Fatura de internet da Unifique em nome de Carlos Henrique.\nCONTEÚDO:\nCliente: Carlos Henrique\nCPF: 123.456.789-01\nEndereço: Rua das Flores, 10';
const PDF = Buffer.from('%PDF-1.4 fatura falsa').toString('base64');

function cofreFalso() {
  const itens = []; let n = 0;
  return {
    itens,
    salvar(item, arquivos = []) { const it = { id: ++n, ...item, criado: new Date().toISOString(), arquivos: arquivos.length, _arquivos: arquivos }; itens.push(it); return it; },
    resumo: () => itens.map((i) => ({ id: i.id, tipo: i.tipo, titulo: i.titulo, criado: i.criado, arquivos: i.arquivos })),
    pegar: (id) => itens.find((i) => i.id === id) || null,
    apagar: (id) => { const i = itens.findIndex((x) => x.id === id); if (i >= 0) itens.splice(i, 1); },
    listar: () => itens,
  };
}
function criar(extra = {}) {
  const { criarAgente } = require('./agente');
  const estado = { perfis: { julio: { falarComo: 'Júlio', detalhes: '' }, carlos: { falarComo: 'Carlos Henrique', detalhes: '' }, fernanda: { falarComo: 'Fernanda', detalhes: '' } }, perfilPadrao: 'carlos' };
  const cofre = cofreFalso();
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath, contatos: [] }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {}, cofre, ...extra });
  return { agente, estado, cofre };
}
function responderFalso(ditas) {
  const r = async (t) => { ditas.push(String(t)); return true; };
  r.origemPesquisa = 'avisos:t0171'; r.autorizado = () => true; r.arquivo = async () => true;
  return r;
}
function citadaFalsa(baixar, texto = 'Salva esses dados dessa fatura') {
  return { id: { _serialized: 'R1:citada' }, type: 'document', body: texto, _data: { filename: 'nota_fiscal.pdf', mimetype: 'application/pdf' }, downloadMedia: baixar };
}
const opcoesCitacao = { citada: true, contexto: 'Texto original da mensagem citada (só contexto): "Salva meus dados dessa conta"\n', semArquivo: '📎 Não consegui recuperar o arquivo da mensagem que você citou. Reenvie o arquivo.' };

test('T-0171 citação de documento (Baileys): vem a descrição do arquivo, sem chaves de mídia', async () => {
  const { deBaileys, daMensagem } = require('./referencia-direta');
  const x = { extendedTextMessage: { text: 'Salva esses dados dessa fatura', contextInfo: { remoteJid: '5547@s.whatsapp.net', stanzaId: 'Q1', quotedMessage: { documentWithCaptionMessage: { message: { documentMessage: { caption: 'Salva meus dados dessa conta', fileName: 'nota_fiscal.pdf', mimetype: 'application/pdf', mediaKey: 'SEGREDO', url: 'https://x' } } } } } } };
  const r = deBaileys(x, '5547@s.whatsapp.net');
  assert.equal(r.conversaDireta, true);
  assert.equal(r.texto, 'Salva meus dados dessa conta');
  assert.deepEqual(r.midia, { tipo: 'document', id: 'Q1', nome: 'nota_fiscal.pdf', mimetype: 'application/pdf' });
  assert.ok(!JSON.stringify(r).includes('SEGREDO'), 'chave de mídia não vai para o texto da IA');
  // sem legenda também conta como citação (antes sumia)
  const semLegenda = deBaileys({ extendedTextMessage: { contextInfo: { remoteJid: '5547@s.whatsapp.net', stanzaId: 'Q2', quotedMessage: { imageMessage: { mimetype: 'image/jpeg' } } } } }, '5547@s.whatsapp.net');
  assert.equal(semLegenda.midia.tipo, 'image'); assert.equal(semLegenda.texto, '');
  assert.deepEqual((await daMensagem({ referenciaCitada: r })).midia, r.midia);
  // texto puro continua como antes
  assert.equal(deBaileys({ extendedTextMessage: { contextInfo: { remoteJid: 'a', quotedMessage: { conversation: 'oi' } } } }, 'a').midia, undefined);
});

test('T-0171 citação de fatura → baixa → Claude salva no perfil do dono sem repetir o CPF', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente, cofre } = criar();
  const ditas = [], pedidos = [];
  definirRemoto(async (p) => {
    pedidos.push(p);
    if (/RESUMO:/.test(p.sistema) && /CONTE[UÚ]DO/.test(p.sistema)) return LEITURA;
    return JSON.stringify({ acoes: [{ acao: 'dados_perfil', perfil: 'carlos', dados: { cpf: '12345678901', endereco: 'Rua das Flores, 10' } }] });
  });
  let baixou = 0;
  try { await agente.receberAnexoLivre(citadaFalsa(async () => { baixou++; return { mimetype: 'application/pdf', data: PDF, filename: 'nota_fiscal.pdf' }; }), responderFalso(ditas), null, opcoesCitacao); }
  finally { definirRemoto(null); }
  assert.equal(baixou, 1);
  const perfil = cofre.itens.find((i) => i.titulo === 'perfil carlos');
  assert.ok(perfil, 'dados salvos no perfil carlos');
  assert.equal(JSON.parse(perfil.conteudo).cpf, '12345678901');
  const tudo = ditas.join('\n');
  assert.ok(!tudo.includes('12345678901'), 'CPF não aparece no chat: ' + tudo);
  assert.match(tudo, /cpf: •••01/);
  const decisao = pedidos.find((p) => /ARQUIVO JUNTO/.test(p.sistema));
  assert.match(decisao.entrada, /mensagem que o dono citou/);
  assert.match(decisao.entrada, /Salva meus dados dessa conta/);
  assert.match(decisao.entrada, /carlos: fala como Carlos Henrique.*\[PERFIL ATIVO\]/);
  assert.match(decisao.sistema, /MENSAGEM CITADA/);
  assert.match(decisao.sistema, /"meus dados" são do perfil marcado \[PERFIL ATIVO\]/);
  assert.ok(!/só são permitidas respostas e pesquisas/.test(decisao.sistema), 'a frase que fazia o robô recusar saiu');
});

test('T-0171 citação: download falha → resposta clara pedindo reenvio, sem chamar a IA', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente } = criar();
  const ditas = [], pedidos = [];
  definirRemoto(async (p) => { pedidos.push(p); return '{}'; });
  try { await agente.receberAnexoLivre(citadaFalsa(async () => null), responderFalso(ditas), null, opcoesCitacao); }
  finally { definirRemoto(null); }
  assert.equal(pedidos.length, 0);
  assert.deepEqual(ditas, [opcoesCitacao.semArquivo]);
  assert.ok(!/não tenho acesso/i.test(ditas[0]));
});

test('T-0171 citação com IA fora: "salva ..." guarda a fatura no cofre (reserva)', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente, cofre } = criar();
  const ditas = [];
  definirRemoto(async (p) => { if (/RESUMO:/.test(p.sistema)) return LEITURA; throw new Error('estação fora'); });
  try { await agente.receberAnexoLivre(citadaFalsa(async () => ({ mimetype: 'application/pdf', data: PDF, filename: 'nota_fiscal.pdf' })), responderFalso(ditas), null, opcoesCitacao); }
  finally { definirRemoto(null); }
  const guardado = cofre.itens.find((i) => i.tipo === 'documento');
  assert.ok(guardado, ditas.join(' | '));
  assert.equal(guardado._arquivos[0].nome, 'nota_fiscal.pdf');
  assert.ok(ditas.some((t) => /usei a função pela legenda \(\*guardar\*\)/.test(t)));
});

test('T-0171 cópia guardada: arquivo recebido antes volta pelo id; prazo de 7 dias; catálogo de documentos lidos', () => {
  const { criarMidiaCitavel, doCatalogo } = require('./midia-citavel');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 't0171-'));
  try {
    let agora = Date.now();
    const c = criarMidiaCitavel(path.join(pasta, 'cit'), { agora: () => agora });
    assert.equal(c.guardar('MSG1', { mimetype: 'application/pdf', data: PDF, filename: 'f.pdf' }), true);
    assert.deepEqual(c.ler('MSG1'), { mimetype: 'application/pdf', filename: 'f.pdf', data: PDF });
    assert.equal(c.ler('OUTRA'), null);
    agora += 8 * 24 * 3600000;
    assert.equal(c.ler('MSG1'), null, 'vence em 7 dias');
    assert.equal(c.guardar('MSG2', { data: Buffer.alloc(21 * 1024 * 1024).toString('base64') }), false, 'acima de 20 MB não guarda');
    // documentos.json do leitor (chave do whatsapp-web.js contém o id da mensagem)
    fs.mkdirSync(path.join(pasta, 'documentos-arquivos'));
    fs.writeFileSync(path.join(pasta, 'documentos-arquivos', 'abc.pdf'), Buffer.from(PDF, 'base64'));
    fs.writeFileSync(path.join(pasta, 'documentos.json'), JSON.stringify({ 'true_5547@c.us_3AB1A8AA88B50341_x@lid': { resumo: 'Fatura', tipo: 'application/pdf', arquivo: 'fatura.pdf', original: 'abc.pdf' } }));
    assert.deepEqual(doCatalogo(path.join(pasta, 'documentos.json'), '3AB1A8AA88B50341'), { mimetype: 'application/pdf', filename: 'fatura.pdf', data: PDF });
    assert.equal(doCatalogo(path.join(pasta, 'documentos.json'), 'NAOTEM00'), null);
    const { agente } = criar({ midiaCitavel: c, arquivoDocumentos: path.join(pasta, 'documentos.json') });
    assert.equal(agente.midiaGuardada('3AB1A8AA88B50341').filename, 'fatura.pdf');
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('T-0171 confirmação de dados de perfil não repete documento inteiro', () => {
  const u = require('./util');
  assert.equal(u.mascararDadoPessoal('cpf', '12345678901'), '•••01');
  assert.equal(u.mascararDadoPessoal('rg', '1234567'), '•••67');
  assert.equal(u.mascararDadoPessoal('cargo', 'gerente'), 'gerente');
  assert.equal(u.mascararDadoPessoal('endereco', 'Rua A'), 'Rua A');
});

test('T-0171 ponte: citação de arquivo na conversa direta vai ao fluxo de arquivo do Claude (com cópia guardada de reserva)', () => {
  // A rota da citação vive no roteador do balcão desde a T-0232/R2; a ligação com a cópia guardada
  // continua no ponte.js (deps.midiaGuardada) e o download da citada segue no roteador.
  const rt = fs.readFileSync(path.join(__dirname, 'roteador-avisos.js'), 'utf8');
  assert.match(rt, /conversaDireta && r\.midia && c\.claudePrimeiro/);
  assert.match(rt, /msg\.baixarCitada/);
  const src = fs.readFileSync(path.join(__dirname, 'ponte.js'), 'utf8');
  assert.match(src, /agente\.midiaGuardada\(/);
  const bl = fs.readFileSync(path.join(__dirname, 'avisos-baileys.js'), 'utf8');
  assert.match(bl, /async baixarCitada\(\)/);
});
