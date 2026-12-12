@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ====================================================
echo   Ponte WhatsApp - Slack: iniciar com o Windows
echo ====================================================
echo.

if not exist ".env" (
    echo [!] Falta o arquivo .env com os tokens do Slack. Veja o LEIAME.md, passo 2.
    pause
    exit /b 1
)
if not exist ".sessao-whatsapp" (
    echo [!] Conecte o WhatsApp antes: rode iniciar.bat uma vez e escaneie o QR code.
    pause
    exit /b 1
)

set "PASTA=%~dp0"
set "PASTA=%PASTA:~0,-1%"
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PonteWhatsApp.lnk"

powershell -NoProfile -Command ^
  "$s = (New-Object -COM WScript.Shell).CreateShortcut('%LNK%');" ^
  "$s.TargetPath = $env:WINDIR + '\System32\wscript.exe';" ^
  "$s.Arguments = '""%PASTA%\iniciar_estacao_oculto.vbs"" auto';" ^
  "$s.WorkingDirectory = '%PASTA%';" ^
  "$s.WindowStyle = 7;" ^
  "$ErrorActionPreference = 'Stop'; $s.Save()"

if exist "%LNK%" (
    echo [OK] A ESTACAO do WhatsApp vai ligar escondida no proximo login do Windows.
    echo      A ponte, a IA e o vigia rodam no celular; aqui fica so a estacao.
    echo.
    echo Para DESATIVAR, apague este atalho:
    echo    %LNK%
) else (
    echo [ERRO] Nao consegui criar o atalho de inicializacao.
)
echo.
pause
