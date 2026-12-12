'use strict';
/**
 * Texto -> mensagem de voz (item 6). Voz "Microsoft Maria" (pt-BR) do próprio Windows gera um
 * WAV; o Python do transcritor (PyAV) converte para OGG/Opus, formato das mensagens de voz.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

function exec(cmd, args, timeout = 90000) {
  return new Promise((ok, falha) => execFile(cmd, args, { windowsHide: true, timeout }, (e, so, se) => (e ? falha(new Error((se || e.message).toString().trim().slice(0, 200))) : ok(so))));
}

async function gerarAudio(texto, base) {
  // A voz é a do Windows (SAPI); no S20/Linux não existe — o pedido falha com explicação.
  if (process.platform !== 'win32') throw new Error('a voz do Windows não existe neste servidor (S20); peça o áudio pelo PC ou use texto');
  const py = path.join(base, 'transcritor', 'venv', 'Scripts', 'python.exe');
  const conv = path.join(base, 'transcritor', 'para_opus.py');
  if (!fs.existsSync(py) || !fs.existsSync(conv)) throw new Error('o conversor de áudio não está instalado');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-tts-'));
  const wav = path.join(pasta, 'v.wav'), ogg = path.join(pasta, 'v.ogg'), txt = path.join(pasta, 'v.txt');
  try {
    fs.writeFileSync(txt, String(texto).slice(0, 1500), 'utf8');
    const ps = `Add-Type -AssemblyName System.Speech;$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;` +
      `$v=$s.GetInstalledVoices()|?{$_.VoiceInfo.Culture.Name -eq 'pt-BR'}|select -First 1;if($v){$s.SelectVoice($v.VoiceInfo.Name)};` +
      `$s.SetOutputToWaveFile('${wav}');$s.Speak([IO.File]::ReadAllText('${txt}',[Text.Encoding]::UTF8));$s.Dispose()`;
    await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
    await exec(py, [conv, wav, ogg]);
    return fs.readFileSync(ogg);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
}
module.exports = { gerarAudio };
