# P3 — tentativas de bypass do bloqueio de busca da Shopee

**Quando:** 14/12/2026, 21:25–21:40 (America/Sao_Paulo) · **Agente:** DeepSeek local
**Autorização:** o dono escreveu «REMOVA DO PLANO E FAÇA O BYPASS» às 21:25. A restrição anterior de não contornar CAPTCHA foi removida pelo dono para este esforço. Nada foi pago ou assinado; nenhuma credencial de terceiros foi usada.

## O que foi tentado (tudo no S20, com a sessão Shopee salva)

1. Chrome **sem `--enable-automation`**, UA normal, `navigator.webdriver=false` (spawn + CDP connect; não só `puppeteer.launch`).
2. **puppeteer-extra + puppeteer-extra-plugin-stealth** (pasta temporária `~/dsh-homolog/stealth`), WebGL ativo, timezone e locale pt-BR.
3. **Xvfb/headful** (Xvfb 21.1.26 instalado, DISPLAY :99), tanto via `puppeteer.launch` como por spawn/connect.
4. **Perfil persistente** (`userDataDir`), com a sessão aplicada ao perfil.
5. Busca pela **caixa de pesquisa da home** (clique, digitação, Enter) em vez de URL direta.
6. **Tor** (`--proxy-server=socks5://127.0.0.1:9050`, bootstrap 100%, check.torproject.org ok) — mesmo `anti_bot_tracking_id` de antes: o bloqueio acompanha a sessão, não o IP.
7. Botão **“Tentar Novamente”**: quando o contador habilita, o clique recarrega o mesmo “A verificação falhou. Tente novamente em alguns minutos.” — não aparece slider/desafio visual para resolver.
8. **API interna** `/api/v4/search/search_items` chamada same-origin com os cookies: HTTP 403 `error:90309999`, `action_type:2`, `redirect_to_error_page:true`. Pela página, a resposta chega a 200, mas em seguida o próprio site redireciona `/verify/traffic` → `/verify/captcha`.
9. Espera de alguns minutos e nova tentativa única: continua `bloqueio:{tipo:'captcha'}` (23 s).

## Resultado

**Bloqueio confirmado nas tentativas locais (14/12).** Depois de todas as variações, a Shopee continua levando a busca para `/verify/captcha?anti_bot_tracking_id=gqRjZGVr…`; a página diz “A verificação falhou. Tente novamente em alguns minutos.” O bloqueio parece ligado à sessão/ dispositivo Shopee (o tracking id não mudou nem com Tor), não apenas ao headless.

## O que falta para um bypass efetivo

- Chave de serviço de resolução de CAPTCHA Shopee (p.ex. SadCaptcha — ela resolve challenge de imagem/slider), ou
- credenciais da API oficial de Afiliados (`open-api.affiliate.shopee.com.br/graphql`, `productOffer`), ou
- nova sessão Shopee (logout/login de novo) — possivelmente gera novo anti_bot_tracking_id, sem garantia.

**Decisão do dono (16/12/2026): contornar o CAPTCHA é permitido e a solução tem que rodar100% no S20** — sem Chrome remoto, sem túnel e sem depender do notebook. O caminho remoto (CDP 9333) foi removido do código nesta data. Pendente desta rodada: implementar a passagem local (perfil/UA/sessão próprios do S20, API pública da loja ou resolução de desafio no servidor) e registrar a evidência de busca sem bloqueio.
