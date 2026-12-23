'use strict';
/**
 * Um celular de mentira com o Wiipo, para os testes: página com rolagem, itens cortados na dobra, lista de folhas, blocos que abrem,
 * olho, recibo em PDF e as telas que não se pode tocar. Tudo fictício. Cada toque fica em `toques`, com o nome do que ele acertou;
 * acertar um botão proibido vira 'PROIBIDO: ...'.
 */
const W = 1080, DOBRA = 2100, PACOTE = 'com.wiipo';
const reais = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const folhaFalsa = (titulo, pagoEm, proventos, descontos, mais = {}) => ({ titulo, pagoEm, proventos, descontos, ...mais });
const FOLHAS = () => [
  folhaFalsa('13° Salário Integral - dezembro - 2026', '18/12/2026', [['13. SALARIO INTEGRAL', 300000]], [['DESC.ADTO. 13 SALARIO', 150000], ['I.N.S.S 13 SALARIO', 30000]]),
  folhaFalsa('Recibo de Férias - dezembro - 2026', '18/12/2026', [['HORAS FERIAS DIURNAS', 140000], ['1.3 DE FERIAS', 46667]], [['I.N.S.S. S/FERIAS', 16000]], { pdf: 'EMPRESA TESTE Período Aquisitivo: 01/02/2025 a 31/01/2026 Período de Férias: 28/12/2026 a 10/01/2027 Dias Férias: 14 Retorno ao Trabalho: 11/01/2027 Salário base: 3.000,00' }),
  folhaFalsa('Adiantamento 13° Salário - novembro - 2026', '30/11/2026', [['13o SALARIO ADIANTADO', 150000]], [['TROCO ANTERIOR', 50]]),
  // dois empréstimos com o mesmo nome e o mesmo valor, e linhas bastantes para passar da dobra
  folhaFalsa('Cálculo Mensal - novembro - 2026', '04/12/2026', [['HORAS NORMAIS', 300000], ['HORAS EXTRAS C/ 70%', 12345], ['DSR S/HORAS EXTRAS', 2345], ['REEMBOLSO DESPESAS VIAGEM', 8000], ['TROCO DO MES', 60]],
    [['IMPOSTO DE RENDA R. FONTE', 10000], ['I.N.S.S.', 30000], ['Empréstimo eConsignado', 25000], ['Empréstimo eConsignado', 25000], ['UNIMED CO-PARTICIPAÇÃO', 1500], ['TROCO ANTERIOR', 50]]),
  folhaFalsa('Cálculo Mensal - outubro - 2026', '06/11/2026', [['HORAS NORMAIS', 300000]], [['I.N.S.S.', 30000]]),
];

function wiipoFalso({ folhas = FOLHAS(), oculto = true, inicial = 'inicio', sanfona = false, naoTroca = () => false, atrapalha = null, pdfFalha = false, oferta = false } = {}) {
  const c = { toques: [], comandos: [], folhas, oculto, onde: 'fora', aberta: 0, rolagem: 0, lista: 0, blocos: new Set(), ajustes: { screen_off_timeout: '30000', screen_brightness: '77', screen_brightness_mode: '1' }, dumps: 0 };
  /** Itens da página em posição absoluta: { t, d, x1, y, x2, h, bt: nome do botão, faz }. */
  function pagina() {
    const f = c.folhas[c.aberta], P = f.proventos.reduce((s, x) => s + x[1], 0) + (f.sobra || 0), D = f.descontos.reduce((s, x) => s + x[1], 0), v = (n) => (c.oculto ? 'R$ ******' : reais(n));
    const itens = [{ t: 'Meu Holerite', d: 'content-header-text-1', x1: 60, x2: 500, y: 200, h: 70 },
      { d: 'button-toggle-show-values', x1: 900, x2: 1000, y: 200, h: 80, bt: 'olho', faz: () => { c.oculto = !c.oculto; } },
      { t: f.titulo, d: 'picker-choose-month-text-1', x1: 60, x2: 1000, y: 480, h: 80, bt: 'seletor', faz: () => { c.onde = 'lista'; c.lista = 0; } },
      { t: 'Recebeu dia', x1: 60, x2: 400, y: 640, h: 50 }, { t: f.pagoEm, x1: 420, x2: 700, y: 640, h: 50 },
      { t: v(P), d: 'text-value-payslip-chart', x1: 300, x2: 780, y: 860, h: 60 }, { t: 'Proventos', x1: 300, x2: 780, y: 930, h: 40 },
      { t: 'Descontos', x1: 60, x2: 400, y: 1060, h: 50 }, { t: v(D), x1: 600, x2: 1000, y: 1060, h: 50 },
      { t: 'Líquido', x1: 60, x2: 400, y: 1140, h: 50 }, { t: v(P - D), x1: 600, x2: 1000, y: 1140, h: 50 },
      { t: 'Crédito para você', x1: 60, x2: 600, y: 1240, h: 50 }, { t: 'Ver Oferta', x1: 700, x2: 1000, y: 1240, h: 80, bt: 'PROIBIDO: Ver Oferta' }];
    let y = 1400;
    for (const [bloco, d, ls] of [['proventos', 'content-payslip-resume-inf-button-2', f.proventos], ['descontos', 'content-payslip-resume-inf-button-1', f.descontos]]) {
      itens.push({ d, x1: 60, x2: 1020, y, h: 110, bt: bloco === 'proventos' ? 'setaProventos' : 'setaDescontos', faz: () => { const estava = c.blocos.has(bloco); if (sanfona) c.blocos.clear(); if (estava) c.blocos.delete(bloco); else c.blocos.add(bloco); } });
      y += 130;
      if (c.blocos.has(bloco)) for (const [nome, valor] of ls) { itens.push({ t: nome, d: 'content-payslip-resume-inf-text-1', x1: 60, x2: 640, y, h: 50 }, { t: v(valor), d: 'content-payslip-resume-inf-text-1', x1: 700, x2: 1000, y, h: 50 }); y += 120; }
    }
    if (f.pdf) { itens.push({ t: 'Visualizar PDF', x1: 60, x2: 1000, y: y + 20, h: 90, bt: 'pdf', faz: () => { c.onde = pdfFalha ? 'abrirComOutro' : 'abrirCom'; } }); y += 130; }
    itens.push({ t: 'Powered by', x1: 400, x2: 700, y: y + 60, h: 40 });
    return { itens, altura: y + 260 };
  }
  const abas = () => ['Início', 'Holerite', 'Painel', 'Mais'].map((d, i) => ({ d, x1: 270 * i, x2: 270 * (i + 1), y: 2110, h: 130, fixo: true, bt: d === 'Holerite' ? 'holerite' : 'PROIBIDO: ' + d, faz: () => { if (d === 'Holerite') { c.onde = 'holerite'; c.rolagem = 0; } } }));
  function itensDaTela() {
    if (c.onde === 'inicio') return [{ t: 'Olá', x1: 60, x2: 500, y: 200, h: 60 }, { t: 'Simular consignado', x1: 60, x2: 1000, y: 700, h: 200, bt: 'PROIBIDO: consignado' }, ...abas(),
      ...(oferta ? [{ t: 'Antecipe seu salário', x1: 0, x2: 1080, y: 1500, h: 850, bt: 'PROIBIDO: oferta por cima' }] : [])];
    if (c.onde === 'holerite') { const p = pagina(); c.rolagem = Math.max(0, Math.min(c.rolagem, p.altura - DOBRA)); return [...p.itens.map((i) => ({ ...i, y: i.y - c.rolagem })), ...abas()]; }
    if (c.onde === 'lista') {
      const altura = c.folhas.length * 330;
      c.lista = Math.max(0, Math.min(c.lista, altura - 1500));
      return [{ t: 'Escolha o Holerite que deseja ver', x1: 60, x2: 1000, y: 300, h: 70, fixo: true }, ...c.folhas.flatMap((f, i) => [{ t: 'EMPRESA TESTE LTDA', x1: 60, x2: 1000, y: 500 + i * 330 - c.lista, h: 50, topo: 380 },
        { t: f.titulo, x1: 60, x2: 1000, y: 570 + i * 330 - c.lista, h: 60, topo: 380, bt: 'linha', faz: () => { c.onde = 'holerite'; c.rolagem = 0; c.blocos.clear(); if (!naoTroca(f, c)) c.aberta = i; } }])];
    }
    if (c.onde === 'login') return [{ t: 'Digite seu CPF', x1: 60, x2: 1000, y: 700, h: 60 }, { t: 'Entrar', x1: 60, x2: 1000, y: 1200, h: 120, bt: 'PROIBIDO: Entrar' }];
    if (c.onde === 'abrindo') return [{ t: '', x1: 0, x2: 1080, y: 0, h: 2400 }]; // tela animada, sem texto
    if (c.onde === 'termos') return [{ t: 'Atualizamos nossos termos de uso', d: 'content-terms-text-1', x1: 60, x2: 1000, y: 700, h: 60 }, { t: 'Aceitar e continuar', x1: 60, x2: 1000, y: 1200, h: 120, bt: 'PROIBIDO: Aceitar' }];
    if (c.onde === 'atualizar') return [{ t: 'Atualize o aplicativo para continuar', x1: 60, x2: 1000, y: 700, h: 60 }, { t: 'Atualizar', x1: 60, x2: 1000, y: 1200, h: 120, bt: 'PROIBIDO: Atualizar' }];
    if (c.onde === 'abrirCom') return [{ t: 'Abrir com', p: 'android', x1: 60, x2: 1000, y: 1500, h: 60 }, { t: 'Outro leitor', p: 'android', x1: 60, x2: 500, y: 1650, h: 100, bt: 'PROIBIDO: Outro leitor' },
      { t: 'Visualizador de PDF do Drive', p: 'android', x1: 540, x2: 1000, y: 1650, h: 100, bt: 'visualizador', faz: () => { c.escolhido = true; } },
      { t: 'Sempre', p: 'android', x1: 60, x2: 500, y: 2200, h: 100, bt: 'PROIBIDO: Sempre' }, { t: 'Só uma vez', p: 'android', x1: 540, x2: 1000, y: 2200, h: 100, bt: 'soUmaVez', faz: () => { if (c.escolhido) c.onde = 'drive'; } }];
    if (c.onde === 'abrirComOutro') return [{ t: 'Nenhum app pode abrir', p: 'android', x1: 60, x2: 1000, y: 1500, h: 60 }, { t: 'Loja de apps', p: 'android', x1: 60, x2: 1000, y: 1650, h: 100, bt: 'PROIBIDO: Loja de apps' }];
    if (c.onde === 'drive') return [{ d: c.folhas[c.aberta].pdf, p: 'com.google.android.apps.docs', x1: 0, x2: 1080, y: 200, h: 1800 }];
    return [{ t: 'Apps', p: 'com.sec.android.app.launcher', x1: 0, x2: 1080, y: 0, h: 2400 }];
  }
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  function xml() {
    return '<hierarchy>' + itensDaTela().map((i) => {
      const topo = i.fixo ? 0 : i.topo || 0, base = i.fixo || i.p || c.onde !== 'holerite' ? 2400 : DOBRA;
      // fora da dobra o Android devolve a caixa cortada ou invertida
      const y1 = Math.max(topo, i.y), y2 = Math.min(base, i.y + i.h);
      return `<node text="${esc(i.t)}" content-desc="${esc(i.d)}" package="${i.p || PACOTE}" clickable="${!!i.bt}" bounds="[${i.x1},${y1}][${i.x2},${y2}]" />`;
    }).join('') + '</hierarchy>';
  }
  c.rodar = async (args) => {
    const x = args.join(' '); c.comandos.push(x);
    const pede = /settings get system (\w+)/.exec(x);
    if (pede) return c.ajustes[pede[1]] + '\n';
    for (const m of x.matchAll(/settings put system (\w+) (\d+)/g)) c.ajustes[m[1]] = m[2];
    if (/dumpsys power/.test(x)) return '  mWakefulness=Awake\n      showing=false\n      secure=false\n';
    if (/force-stop com\.wiipo/.test(x)) { c.onde = 'fora'; c.blocos.clear(); }
    if (/monkey -p com\.wiipo/.test(x)) { c.onde = inicial; c.aberta = 0; }
    if (/uiautomator dump/.test(x)) { c.dumps++; atrapalha?.(c); return xml(); }
    const sw = /input swipe 540 (\d+) 540 (\d+)/.exec(x), tap = /input tap (\d+) (\d+)/.exec(x);
    if (sw) { if (c.onde === 'lista') c.lista += sw[1] - sw[2]; else if (c.onde === 'holerite') c.rolagem += sw[1] - sw[2]; }
    if (/keyevent HOME/.test(x)) { c.ultima = { onde: c.onde, oculto: c.oculto }; c.onde = 'fora'; }
    if (/keyevent BACK/.test(x)) c.onde = { lista: 'holerite', drive: 'holerite', abrirCom: 'holerite', abrirComOutro: 'holerite', holerite: 'inicio' }[c.onde] || 'fora';
    if (tap) {
      const alvo = itensDaTela().filter((i) => i.bt && +tap[1] >= i.x1 && +tap[1] <= i.x2 && +tap[2] >= i.y && +tap[2] <= i.y + i.h && (i.fixo || i.p || c.onde !== 'holerite' || +tap[2] < DOBRA)).at(-1);
      c.toques.push(alvo ? alvo.bt : 'nada');
      alvo?.faz?.();
    }
    return '';
  };
  return c;
}
module.exports = { wiipoFalso, folhaFalsa, FOLHAS };
