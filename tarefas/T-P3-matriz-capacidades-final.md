# P3 — matriz de capacidades e evidências (14/12/2026)

Atualiza a matriz estática de T-P2-R14 e a auditoria T-P3-R1 com o que foi executado ao vivo no S20.
**Hash instalado ao fechar:** 1848b5851b. Suíte imediatamente antes: 514 pass / 0 fail / 3 skip (517).

| Capacidade | Amazon | Mercado Livre | Shopee | Evidência / limitação |
|---|---|---|---|---|
| Sessão guardada e cifrada | 16 cookies (20:02) | 23 válidos (20:53) | 20 válidos (20:54) | `~/ponte/navegador-lojas/*.cookies.enc`, permissão 600; chave local; valores nunca logados. |
| Verificação de sessão | `autenticado_verificado` | `autenticado_verificado` | `autenticado_verificado` | Página autenticada: “Sua conta” / “Minha conta” / “Carrinho” sem “Entrar”. Ver R2/R3. |
| Login | já existia | Login concluído no Chrome normal (usuário digitou); `ssid` | Login Google+2FA do dono no Chrome normal; `SPC_U` | Puppeteer headful no ML deu “limite de tentativas”. O caminho normal (sem automação) funcionou. |
| Pesquisa real | **38 ofertas** “café pilão” (~7,8 s) | **29 ofertas** (~7,2 s) | **18 ofertas via Chrome normal remoto** | R3: Amazon/ML. R5: Shopee só funciona pelo Chrome normal do dono via túnel CDP (9333→9224); no Chromium local do S20 ainda `/verify/captcha`. |
| Leitura de anúncio | ok (R1) | preço 2399, disponível, reputação 4,9 | não testado (sem link) | `lerAnuncio` ML conferido após a correção. |
| Comparação/equivalência, cupom, frete | implementado e testado em teste-p2 | idem | idem | Não re-homologado com dados reais nesta rodada; herda limitações de T-P2-R14 (frete confiável, cupom real não confirmado). |
| Carrinho/otimização e sincronização externa | leitura existe; **escrita não homologada** | idem | idem | Seletores `homologado:false`; checkout nunca finaliza/paga; não foi alterado. |
| WhatsApp — comandos de compras | — | — | — | R11: comando de linguagem natural de busca ao vivo agora integrado (`comandoAoVivo`, `interpretarBuscaAoVivo`); testado com fake. Publicado em 1848b58. |
| Painel — diagnóstico de sessão | — | — | — | Rota `POST /api/compras/sessao` + mostrador de última verificação (399f6ab); exige CSRF. |
| Proteção a CAPTCHA/login/MFA | — | — | — | `detectarBloqueio` reconhece as páginas reais e para a operação; ver T-P3-R4 sobre as tentativas de bypass a pedido do dono. |

## Limitações que continuam abertas

1. **Shopee — busca ao vivo continua bloqueada** por `/verify/captcha` depois de login válido e home autenticada; tentativas de bypass esgotadas sem credencial externa (T-P3-R4).
2. **Mercado Livre e Shopee não têm escrita de carrinho homologada** (seletores desabilitados no código); checkout é sempre assistido, sem pagamento automático.
3. **Frete/cupom/cashback reais** não são confirmados; contas só comparam componentes conhecidos e marcam parcial.
4. **API oficial de Afiliados Shopee / OAuth do ML**: código/credenciais não configurados; ML OAuth condicionado.
5. A otimização de carrinho não considera frete compartilhado entre itens (herdado de P2).

## Evidências

- `tarefas/T-P3-R1-auditoria-compras.md`, `T-P3-R2-sessoes-e-login-assistido.md`, `T-P3-R3-busca-real-tres-lojas.md`, `T-P3-R4-tentativas-bypass-shopee.md`
- Commits desta frente: b82e6fb, 0400a98, a29e662, 1160d39, 399f6ab, a015522, 70fa49c (c535916), 4d54344/1e63105 (1848b58).
