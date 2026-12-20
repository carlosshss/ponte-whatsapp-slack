'use strict';
/**
 * Formatação de dinheiro em reais para as mensagens da Ponte (WhatsApp, painel, avisos).
 * A saída é exatamente a que extras.js, banco.js e precos-estoque.js já usavam:
 *   brl(1234.56)  → 'R$ 1234,56'
 *   brl(-5)       → 'R$ -5,00'
 * Não usa Intl.NumberFormat de propósito: ele põe separador de milhar e espaço fixo (U+00A0),
 * o que mudaria mensagens já gravadas e testes existentes.
 */
const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');

module.exports = { brl };
