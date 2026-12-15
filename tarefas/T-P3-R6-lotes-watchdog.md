# P3 R6 — lotes da busca Shopee e watchdog do Chrome/túnel

Depois de publicar 40c1b8d (busca Shopee via Chrome normal remoto):

- Após o watchdog reabrir o Chrome, a mesma busca voltou com **4 ofertas** (a página carrega em lotes), porque o laço parava no primeiro resultado não vazio.
- `marketplaces/navegador.js` passou a esperar o número de ofertas parar de crescer (3 leituras iguais, 400 ms cada; continua rechecando bloqueio). Resultado ao vivo: **18 ofertas**, sem bloqueio, ~16,8 s.
- Suíte: 519 testes, **516 pass / 0 fail / 3 skip**.

## Watchdog (no Windows, fora do git)

- `_shopee_cdp_watchdog.js` (workspace do agente) verifica a cada 20 s `http://127.0.0.1:9224/json/version` e o PID do túnel SSH reverso (`127.0.0.1:9333` no S20 → 9224 no Windows). Se faltar, reabre o Chrome normal com o perfil `C:\Users\Public\ponte-login-shopee2` ou o túnel `ssh -R 127.0.0.1:9333:127.0.0.1:9224 s20`.
- Testado de verdade: matei o túnel (watchdog reabriu em ~20 s), matei o Chrome (watchdog reabriu; a busca voltou a funcionar depois).
- Não sobrevive a reinício do Windows ainda (roda só enquanto o Windows/este agente está ativo). Próximo: colocar no início do Windows.
