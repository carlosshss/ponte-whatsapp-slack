'use strict';
/**
 * M16: tira segredos e identificadores pessoais de qualquer texto que vá para log, histórico ou diagnóstico.
 * Regra: na dúvida, oculta. O texto original nunca é alterado em lugar nenhum além da cópia que vai para o registro.
 */

const OCULTO = '[oculto]';
const NOMES = '(?:token|senha|secret|segredo|password|passwd|chave|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|authorization|cookie|sessao)';

const REGRAS = [
  // Cookies HTTP podem conter vários pares; nunca deixar os pares seguintes no log.
  [/(\b(?:set-cookie|cookie)\s*:\s*)[^\r\n]+/gi, '$1' + OCULTO],
  // Valores entre aspas podem conter espaços, pontuação e caracteres escapados.
  [new RegExp('(\\b' + NOMES + '[\\w-]*["\\\']?\\s*[:=]\\s*")((?:\\\\.|[^"\\\\])*)(")', 'gi'), '$1' + OCULTO + '$3'],
  // Cabeçalho ou valor "Bearer xxx" / "Basic xxx"
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 ' + OCULTO],
  // nome: valor, nome=valor, "nome":"valor" (o nome fica, o valor some)
  [new RegExp('(\\b' + NOMES + '[\\w-]*["\']?\\s*[:=]\\s*["\']?)(?!(?:Bearer|Basic)\\b|\\[oculto\\])([^\\s"\',;&]{4,})', 'gi'), '$1' + OCULTO],
  // chaves com prefixo conhecido (Slack, GitHub, OpenAI/DeepSeek, Google)
  [/\b(?:xox[abprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{30,})/g, OCULTO],
  // JWT
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, OCULTO],
  // CPF e CNPJ com pontuação
  [/(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g, '[cpf oculto]'],
  [/(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)/g, '[cnpj oculto]'],
  // sequências longas de hexadecimal (tokens de 24 bytes ou mais). Hash de commit (40) passa.
  [/\b[a-f0-9]{48,}\b/gi, OCULTO],
];

function luhn(digitos) {
  let soma = 0, dobra = false;
  for (let i = digitos.length - 1; i >= 0; i--) {
    let n = digitos.charCodeAt(i) - 48;
    if (dobra) { n *= 2; if (n > 9) n -= 9; }
    soma += n;
    dobra = !dobra;
  }
  return soma % 10 === 0;
}

/** Prefixo e tamanho de bandeira conhecida: telefone (55...) e carimbo de tempo (17...) não são tratados como cartão. */
function pareceCartao(d) {
  if (/^(?:4|5[1-5]|2[2-7]|6)/.test(d)) return d.length === 16 || d.length === 19;
  if (/^3[47]/.test(d)) return d.length === 15;
  if (/^3[068]/.test(d)) return d.length === 14;
  return false;
}

function redigir(entrada) {
  if (entrada === null || entrada === undefined) return '';
  let texto = String(entrada);
  if (!texto) return texto;
  for (const [regra, troca] of REGRAS) texto = texto.replace(regra, troca);
  // número de cartão (13 a 19 dígitos, com espaços ou hífens) só quando passa no dígito verificador
  texto = texto.replace(/(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g, (achado) => {
    const digitos = achado.replace(/\D/g, '');
    return pareceCartao(digitos) && luhn(digitos) ? '[cartão oculto]' : achado;
  });
  return texto;
}

module.exports = { redigir, OCULTO };
