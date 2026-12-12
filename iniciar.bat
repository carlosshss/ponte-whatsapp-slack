@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Ponte WhatsApp - Slack

rem Vigia: da o "oi" ao Healthchecks enquanto a ponte estiver bem.
rem Se a ponte morrer, travar ou o WhatsApp ficar fora, o oi para e o email sai.
start "" /b node vigia.js

rem Reinicia sozinho se a ponte cair (queda de internet, WhatsApp desconectado).
:loop
rem Estacao do WhatsApp: garante que existe uma (se ja houver, o proprio zap.js sai calado).
start "" /b node zap.js
rem Estacao de IA: idem (sai calada se ja houver uma na porta 3993).
start "" /b node ia.js
node --env-file-if-exists=.env ponte.js
rem 2 = erro de configuracao (config.json ou tokens): nao adianta reiniciar
if errorlevel 2 (
    echo.
    echo Corrija o problema acima e abra este arquivo de novo.
    if not defined PONTE_OCULTA pause
    exit /b 2
)
if errorlevel 1 (
    echo.
    echo A ponte parou. Reiniciando em 30 segundos... ^(feche esta janela para parar de vez^)
    timeout /t 30 /nobreak >nul
    goto loop
)
