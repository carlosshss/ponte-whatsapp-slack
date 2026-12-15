# P3 — matriz de capacidades e evidências (14/12/2026)

Atualiza a matriz estática de T-P2-R14 e a auditoria T-P3-R1 com o que foi executado ao vivo no S20.
**Hash instalado ao fechar (atualização 23:11):** 014ff3e. Suíte imediatamente antes: 519 testes, 516 pass / 0 fail / 3 skip.

| Capacidade | Amazon | Mercado Livre | Shopee | Evidência / limitação |
|---|---|---|---|---|
| Sessão guardada e cifrada | 16 cookies (20:02) | 23 válidos (20:53) | 20 válidos (20:54) | `~/ponte/navegador-lojas/*.cookies.enc`, permissão 600; chave local; valores nunca logados. |
| Verificação de sessão | `autenticado_verificado` | `autenticado_verificado` | `autenticado_verificado` | Página autenticada: “Sua conta” / “Minha conta” / “Carrinho” sem “Entrar”. Ver R2/R3. |
| Login | já existia | Login concluído no Chrome normal (usuário digitou); `ssid` | Login Google+2FA do dono no Chrome normal; `SPC_U` | Puppeteer headful no ML deu “limite de tentativas”. O caminho normal (sem automação) funcionou. |
| Pesquisa real | **38 ofertas** “café pilão” (~7,8 s) | **29 ofertas** (~7,2 s) | **18 ofertas via Chrome normal remoto** | R3: Amazon/ML. R5: Shopee só funciona pelo Chrome normal do dono via túnel CDP (9333→9224); no Chromium local do S20 ainda `/verify/captcha`. |
| Leitura de anúncio | ok (R1) | preço 2399, disponível, reputação 4,9 | botão “Adicionar ao carrinho” localizado (img alt icon-add-to-cart) | Shopee mudou para o botão “comprar agora” no mesmo seletor antigo: a trava ACAO_FINAL impediu o clique. |
| Comparação/equivalência, cupom, frete | implementado e testado em teste-p2 | idem | idem | Não re-homologado com dados reais nesta rodada; herda limitações de T-P2-R14 (frete confiável, cupom real não confirmado). |
| Carrinho — leitura | 4 itens | 5 itens (`.cl-item-card`, `/gz/cart/v2`) | 5 itens → 6 após teste | `lerCarrinho` espera o SPA. `homologado:false` ainda. |
| Carrinho — adição | não testado ao vivo nesta rodada | não testado | **ok:true** (Kit 3 Café Pilão; 5→6) | Seletor Shopee exato + espera do botão. Teste deixou 1 item no carrinho da Shopee. |
| Sincronização externa | **não homologada** | não homologada | não homologada | Falta inventário (vendedor/variante/preço), `adicionarVerificado` e `homologado:true`; checkout nunca finaliza/paga. |
| WhatsApp — comandos de compras | — | — | — | R11: comando de linguagem natural de busca ao vivo agora integrado (`comandoAoVivo`, `interpretarBuscaAoVivo`); testado com fake. Publicado em 1848b58. |
| Painel — diagnóstico de sessão | — | — | — | Rota `POST /api/compras/sessao` + mostrador de última verificação (399f6ab); exige CSRF. |
| Proteção a CAPTCHA/login/MFA | — | — | — | `detectarBloqueio` reconhece as páginas reais e para a operação; ver T-P3-R4 sobre as tentativas de bypass a pedido do dono. |
| Chrome normal remoto | — | — | **18 ofertas** por túnel CDP 9333→9224 | Watchdog reabre Chrome/túnel (testado); após relogin, o Chrome normal do Windows passou; S20 local (headless, headful Xvfb) segue CAPTCHA. |

## Limitações que continuam abertas

1. **Shopee local no S20 ainda bloqueada** por `/verify/captcha` (headless e headful Xvfb, pós-relogin); a busca funciona pelo Chrome normal do Windows via túnel CDP. Sem túnel, cai no bloqueio.
2. **Homologação completa do carrinho não foi fechada**: conta e adição Shopee funcionam ao vivo (5→6), mas faltam inventário (vendedor/variante), `adicionarVerificado` e `homologado:true`; sincronização externa continua parada. Checkout é sempre assistido, sem pagamento automático.
3. **Frete/cupom/cashback reais** não são confirmados; contas só comparam componentes conhecidos e marcam parcial. Otimização não considera frete compartilhado.
4. **OAuth/API oficial**: descartados pelo dono para comprar; não são pendência.
5. O watchdog do Chrome/túnel não sobrevive a reinício do Windows (falta startup).

## Evidências

- `tarefas/T-P3-R1-auditoria-compras.md`, `T-P3-R2-sessoes-e-login-assistido.md`, `T-P3-R3-busca-real-tres-lojas.md`, `T-P3-R4-tentativas-bypass-shopee.md`
- Commits desta frente: b82e6fb, 0400a98, a29e662, 1160d39, 399f6ab, a015522, 70fa49c (c535916), 4d54344/1e63105 (1848b58), 40c1b8d (busca Shopee remota), 0d0e9a7 (lotes), d18fef9 (carrinho espera), 09b3558 (carrinho ML), 9a2350e (adição Shopee).
- `T-P3-R5-shopee-busca-via-chrome-normal.md`, `T-P3-R6-lotes-watchdog.md`, `T-P3-R7-carrinho-shopee-add.md`.
