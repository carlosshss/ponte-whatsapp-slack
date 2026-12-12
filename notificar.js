// Notificação do Windows (balão no canto da tela), sem instalar nada.
// O texto vai por variável de ambiente, nunca montado dentro do comando.
const { spawn } = require('child_process');

const SCRIPT = [
  '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
  '$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
  '$t = $x.GetElementsByTagName("text")',
  '$t.Item(0).AppendChild($x.CreateTextNode($env:PONTE_T1)) > $null',
  '$t.Item(1).AppendChild($x.CreateTextNode($env:PONTE_T2)) > $null',
  '$n = [Windows.UI.Notifications.ToastNotification]::new($x)',
  '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe").Show($n)',
].join('; ');

function notificarWindows(titulo, texto, log = () => {}) {
  // Fora do Windows (S20/Linux) não existe toast: o aviso já vai pelo Slack.
  if (process.platform !== 'win32') return;
  try {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', SCRIPT], {
      env: { ...process.env, PONTE_T1: String(titulo).slice(0, 120), PONTE_T2: String(texto).slice(0, 400) },
      windowsHide: true,
      stdio: 'ignore',
    });
    p.on('error', (e) => log(`! notificação do Windows: ${e.message}`));
  } catch (e) {
    log(`! notificação do Windows: ${e.message}`);
  }
}

module.exports = { notificarWindows };
