# P3 R8 — watchdog persistente no Windows

- Instalado `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\ponte-shopee-watchdog.vbs`; ele roda `node _shopee_cdp_watchdog.js` escondido no workspace.
- O watchdog agora grava seu próprio PID em `_shopee_cdp_watchdog.pid` e, ao iniciar, se já existe um PID vivo, sai (guarda de instância única).
- Testado: watchdog reiniciado pelo VBS (PID 33748), Chrome CDP 9224 + túnel 9333 vivos; segundo disparo do VBS reconheceu ‘watchdog ja existe pid 33748’ e não duplicou.
- Continua fora do git (configuração da máquina Windows).
