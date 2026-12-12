@echo off
chcp 65001 >nul
rem Desliga a ponte (inclusive quando ela roda escondida) fechando o WhatsApp Web direito.
powershell -NoProfile -Command "try { Invoke-RestMethod -Method Post http://127.0.0.1:3999/parar -TimeoutSec 5 | Out-Null; Write-Host 'Ponte desligando...'; Start-Sleep 5; Write-Host 'Ponte desligada. Para ligar de novo: iniciar_oculto.vbs' } catch { Write-Host 'A ponte nao parece estar rodando.' }"
timeout /t 4 >nul
