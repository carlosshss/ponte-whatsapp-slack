function criarCodigos() {
// ----------------------------------------------------------------- códigos
const codigos = [];
const esperando = new Set();

function registrarCodigo(c, codigo, msg) {
  const item = {
    codigo,
    de: c.apelido,
    numero: c.numero,
    texto: msg.body,
    recebidoEm: new Date(msg.timestamp * 1000).toISOString(),
    _ms: msg.timestamp * 1000,
    usado: false,
  };
  codigos.push(item);
  if (codigos.length > 50) codigos.shift();
  for (const w of esperando) w.verificar();
}

function pegarCodigo(de, desdeMs) {
  for (let i = codigos.length - 1; i >= 0; i--) {
    const k = codigos[i];
    if (k.usado || k._ms < desdeMs) continue;
    if (de && k.de !== de) continue;
    k.usado = true;
    const { _ms, usado, ...resposta } = k;
    return resposta;
  }
  return null;
}

  return { registrarCodigo, pegarCodigo, esperando };
}

module.exports = { criarCodigos };
