'use strict';
/**
 * Canal único: o que a ponte manda ao dono sai pelo número de avisos.
 * No "não perturbe" o recado fica guardado e sai quando o silêncio acabar (nunca vai para o grupo por isso).
 */
function criarCanalDono({ avisos, silencio = () => false, estado, salvarEstado = () => {}, log = () => {} }) {
  const pronto = () => { const a = avisos(); return a && a.pronto() ? a : null; };
  const mandar = async (item) => {
    const a = pronto();
    if (!a) return false;
    return !!(item.opcoes ? await a.enquete(item.titulo, item.opcoes) : await a.direto(item.texto));
  };
  const entregar = async (item) => {
    if (!pronto()) return false; // número fora do ar: quem chamou usa a reserva
    if (silencio()) { estado.paraDepois = [...(estado.paraDepois || []), item].slice(-40); salvarEstado(); return true; }
    return mandar(item);
  };
  let soltando = false;
  async function soltar() {
    if (soltando || silencio() || !pronto()) return 0;
    soltando = true;
    let n = 0;
    try {
      while ((estado.paraDepois || []).length) {
        const [item] = estado.paraDepois;
        if (!(await mandar(item))) break;
        estado.paraDepois = estado.paraDepois.slice(1); n++; salvarEstado();
      }
    } catch (e) { log(`! recados guardados: ${e.message}`); }
    finally { soltando = false; }
    return n;
  }
  return {
    enviar: (texto) => entregar({ texto }),
    enquete: (titulo, opcoes) => entregar({ titulo, opcoes }),
    arquivo: async (caminho, nome, legenda) => { const a = pronto(); return !!(a && await a.arquivoDireto(caminho, nome, legenda)); },
    soltar,
  };
}
/** Uma vez só: o grupo "Meu" deixa de receber pedidos (ordem do dono em 14/12). "reativar grupo", escrito lá, desfaz e não volta a fechar. */
function desativarGrupo({ estado, salvarEstado = () => {}, agora = Date.now }) {
  if (estado.canalUnico) return false;
  estado.canalUnico = agora();
  estado.grupoAposentado = agora();
  estado.paraDepois = [...(estado.paraDepois || []), { texto: '📍 O grupo Meu foi desativado. A partir de agora todos os pedidos são aqui, por texto ou áudio. Para usar o grupo de novo, escreva *reativar grupo* nele.' }];
  salvarEstado();
  return true;
}
module.exports = { criarCanalDono, desativarGrupo };
