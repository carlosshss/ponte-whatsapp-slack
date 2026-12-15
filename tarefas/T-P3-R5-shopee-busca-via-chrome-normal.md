# P3 R5 — busca da Shopee funcionando pelo Chrome normal (CDP remoto)

**Quando:** 14/12/2026, 22:18–22:32 (America/Sao_Paulo) · **Agente:** DeepSeek local

## O que aconteceu

1. A pedido do dono, reabri o Chrome normal (perfil novo `C:\Users\Public\ponte-login-shopee2`, `--remote-debugging-port=9224`, sem automação, `navigator.webdriver=false`) na página de login da Shopee. O dono fez o login novamente às 22:19:11; o monitor capturou `SPC_U` (61 cookies brutos → 20 válidos salvos e cifrados no S20). `verificarSessao('shopee')` → `autenticado_verificado`.
2. Infelizmente o Chromium **local do S20** (headless) continuou recebendo `/verify/captcha` depois do relogin: mesmo `anti_bot_tracking_id=gqRjZGVr…`. Re-login sozinho não resolveu.
3. Mas a **mesma sessão no Chrome normal** (perfil acima, reaberto via CDP) pesquisou “café pilão” normalmente: título “café pilão em Promoção na Shopee Brasil 2026”, 26 links de produto, preços etc. — sem CAPTCHA.
4. Expus o CDP 9224 para o S20 por túnel SSH reverso (`ssh -R 127.0.0.1:9333:127.0.0.1:9224 s20`) e, de dentro do S20, conectei via `puppeteer.connect` ao Chrome normal: `verificarSessao('shopee')` → `autenticado_verificado`; `pesquisar('shopee','café pilão')` → **18 ofertas**, `bloqueio:null`, ~20 s.

## Código (este commit)

- `marketplaces/navegador.js`: `interfaceDaPagina` extraída; novo `lancarCDPShopee` (conecta em `http://127.0.0.1:9333`, abre página e ao fim fecha só a página e faz disconnect — não fecha o Chrome do dono). `lancarPuppeteer` para Shopee tenta primeiro esse CDP; se não existir, cai no Chromium local (comportamento antigo, que continua bloqueado).
- `marketplaces/extrair.js`: novo `shopeeBuscaDom` extrai os cartões da busca (âncora `href` com `-i.<loja>.<produto>`, título de `aria-label` ou do slug, preço R$ da vista, link). Teste em teste-p2.js.
- `teste-p2.js`: teste P3 R5 do extrator Shopee (2 cartões sintéticos). Suíte: **519 testes, 516 pass, 0 fail, 3 skip**.

## Dependência operacional

Para a busca Shopee continuar funcionando, precisam estar de pé: o Chrome normal do Windows com o perfil acima e a porta 9224, e o túnel SSH reverso Windows→S20 (`127.0.0.1:9333` → `127.0.0.1:9224`). Sem isso, o S20 usa o Chromium local e volta a receber CAPTCHA. Próximo passo: automatizar/ supervisionar esse túnel e o Chrome.
