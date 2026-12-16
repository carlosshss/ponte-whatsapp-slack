'use strict';
// Ofertas dos mercados locais pelos APPS oficiais (Brasil Atacadista, Fort/Clube Mais, Catarinão).
// O leitor de cada app fica em marketplaces/apps-leitores.js; aqui é só o nome antigo da função.
const { lerOfertas } = require('./marketplaces/apps-leitores');
function ofertasDaTela(tela, loja, opcoes) { return lerOfertas(loja, tela, opcoes); }
module.exports = { ofertasDaTela };
