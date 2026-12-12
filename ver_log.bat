@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Ponte WhatsApp - log (fechar esta janela NAO desliga a ponte)
echo Mostrando o que a ponte faz. Fechar esta janela nao desliga a ponte (para isso: parar.bat).
echo.
powershell -NoProfile -Command "Get-Content -Path 'ponte.log' -Encoding UTF8 -Tail 40 -Wait"
