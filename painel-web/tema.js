// Aplica o tema salvo antes da primeira pintura, para não piscar a tela clara.
// Fica em arquivo próprio porque a política de segurança do painel (script-src 'self') bloqueia script dentro do HTML.
try {
  var t = localStorage.getItem('tema');
  if (t === 'claro' || t === 'escuro') document.documentElement.dataset.tema = t;
} catch (e) { /* sem localStorage: segue o sistema */ }
