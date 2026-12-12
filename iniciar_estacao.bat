@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Estacao WhatsApp (a ponte roda no S20)

rem Depois da migracao, o notebook so cuida da ESTACAO (Chrome + sessao).
rem A ponte, a IA e o vigia rodam no celular (S20) e falam com esta estacao pelo IP da rede.
rem ZAP_HOST=0.0.0.0 aceita conexao da rede local; o token (zap\token.txt) continua obrigatorio.
rem Se preferir fechar mais, troque por: set ZAP_HOST=<ip-do-notebook>

set ZAP_HOST=0.0.0.0
set PONTE_NAO_ABRIR=1

:loop
node zap.js
echo.
echo A estacao caiu. Reiniciando em 15 s... feche esta janela para parar.
timeout /t 15 /nobreak >nul
goto loop
