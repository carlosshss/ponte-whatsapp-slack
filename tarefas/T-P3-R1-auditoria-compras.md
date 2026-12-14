# P3 — Rodada 1: auditoria da plataforma de compras

**Data:** 14/12/2026 (America/Sao_Paulo) · **Agente:** DeepSeek local · **Base:** `f93a396ded2290942605552e66a38767c86b928b`
**Commits desta rodada (já pelo fluxo oficial):** `b82e6fb` (extração Amazon por DOM), `0400a98` (preço principal via `aok-offscreen`), `a29e662` (verificação de sessão pela página autenticada).

## 1. Escopo e método

Leitura dos módulos de compras e teste no S20 (suíte oficial e execução direta com a sessão Amazon). Não houve compra, pagamento, alteração de carrinho real ou de qualquer conta. Os valores de cookie/sessão não aparecem aqui.
Não é a homologação final: as rodadas 2 a 18 continuam. Ver §5.

## 2. Mapa dos módulos

| Bloco | Módulos | Papel / estado |
|---|---|---|
| Orquestração | `compras.js` (38,9 KB) | `carrinho`, `buscar`, `buscarAoVivo`, `verificarRevisao`, carrinho externo, sincronização, compras acao/comando, capacidades, `verificarSessao`. Integra os demais. |
| Pesquisa | `compras-pesquisa.js`, `marketplaces/navegador.js`, `marketplaces/lojas.js`, `marketplaces/extrair.js` | pesquisa ao vivo por Chromium com sessão; URLs oficiais; bloqueio de login/CAPTCHA/MFA; extração JSON-LD/meta + fallback DOM Amazon. |
| Sessão | `marketplaces/sessao.js`, `marketplaces/login.js`, `sessao-verificacao` (em `navegador.js`) | cookies cifrados por loja (`navegador-lojas/<loja>.cookies.enc`), chave própria do celular (T-0067); verificação por página autenticada. |
| Identidade | `compras-normalizacao.js` | ASIN/MLB/SHOPEE, GTIN, quantidade/unidade, preço por unidade. |
| Comparação | `compras-comparacao.js`, `compras-custos.js`, `compras-inteligencia.js` | comparação por equivalente/similar, preço unitário, cupons, frete desconhecido ≠ zero, cenários de pagamento, otimização estimada. |
| Carrinho/sincronização | `compras-sincronizacao.js`, `compras-revisao-viva.js`, `compras-transacao.js` | plano de adição, escopo, barreira persistida, autorização única, revalidação, estado desconhecido bloqueia repetição. |
| Pedidos | `compras-pedidos.js`, `compras-gmail.js`, `compras-financeiro.js` | registro manual/Gmail, revisão de pedidos, conciliação financeira, recebimento→estoque. |
| Mercado Livre | `compras-mercado-livre*.js` | OAuth e catálogo/frete/pedidos via API, condicionados a configuração; não é login de comprador no navegador. |
| Interface | `painel.js`, `painel-web/app.js`, `painel-casa.js`, `compras-capacidades.js` | rotas `/api/compras/*`, tela de compras, matriz de capacidades, diagnósticos parciais. |
| Outros | `mercado.js`, `extras.js`, `ofertas.js` | ofertas monitoradas, estoque/lista de compras, preço-alvo e histórico. |

**Teste:** `teste-p2.js` tem 71 declarações, 0 skips; a suíte integrada tem 513 testes (510 pass, 0 fail, 3 skip de ambiente) no hash com a verificação de sessão.

## 3. Matriz de capacidades reais (estado em 14/12, 20:40)

| Capacidade | Amazon | Mercado Livre | Shopee |
|---|---|---|---|
| Sessão de navegador guardada | **sim** — 16 cookies, cifrada; salva 20:02; `autenticado_verificado` pela página “Sua conta” | **não configurada** (`nao_configurado`) | **não configurada** (`nao_configurado`) |
| Pesquisa ao vivo | **funcional** — “café pilão” devolveu 38 ofertas reais (~3,9 s); não depende de JSON-LD | implementada (JSON-LD) — não testada com sessão real | implementada (JSON-LD) — não testada com sessão real |
| Leitura do anúncio | **funcional** — título, preço principal (21,86), disponibilidade (`true`), reputação | implementada — não testada ao vivo | implementada — não testada ao vivo |
| Identidade/variante | ASIN e preço por unidade (kg/L/un) por `compras-normalizacao` | MLB; idem | Shopee id; idem |
| Carrinho externo | leitura abre sem bloqueio; contagem de seletor é 4 mas `homologado:false`/`inventarioConfirmado:false`; não confirma itens | não homologado | não homologado |
| Adicionar ao carrinho / sincronizar | **bloqueado** (`homologado:false`); protocolo pronto | bloqueado | bloqueado |
| Checkout assistido | preparado até a conferência; nunca finaliza/paga | idem | idem |
| Frete e cupons | desconhecido no resultado quando não cotado; não presumir zero | API condicionada (uma unidade); resto manual | não cotado |
| Pedidos / rastreio | registro manual / site | API OAuth condicionada (`pedidos`), sem configuração registrada agora | registro manual |
| Pagamento | **nunca pela Ponte** (ação final bloqueada) | idem | idem |

Estados de sessão implementados em `verificarSessao`: `nao_configurado`, `aguardando_autenticacao`, `autenticado_verificado`, `sessao_expirada`, `verificacao_humana_necessaria`, `acesso_restrito`, `indisponibilidade_temporaria`. Presença de cookie nunca vira “autenticado” sem a marca da página autenticada; resultado fica em `estado.compras.sessoes[loja]`.

## 4. Achados desta rodada e o que já foi corrigido

1. **Amazon sem JSON-LD** (verificado no S20): a busca e o anúncio autenticados não trazem `application/ld+json`; `extrairOfertas` devolvia 0 de 48 blocos. Corrigido com leitura do DOM (`s-search-result`, `productTitle`, contêineres de preço) em `b82e6fb`. Testes novos em `teste-p2.js`.
2. **Preço principal x preço por kg**: o primeiro `a-offscreen` era o preço acessível em `aok-offscreen` (R$ 21,86); o extrator lia R$ 87,44 (por kg). Corrigido em `0400a98`; `lerAnuncio` agora devolve 21.86 e `disponivel:true`.
3. **Verificação de sessão**: não existia; `capacidades()` dizia só “Sessão guardada; login a validar”. Implementada em `a29e662`: a página autenticada é a prova; login → `sessao_expirada`, CAPTCHA/MFA → `verificacao_humana_necessaria`, falha de navegador → `indisponibilidade_temporaria`. Amazon: `autenticado_verificado` ao vivo.
4. **Login Mercado Livre/Shopee**: a janela visível do Chrome normal só carrega o ML; em headless o ML responde “Hubo un error accediendo a esta página”. Com o dono digitando usuário/senha no navegador visível, o script detecta `ssid`/`SPC_U`, guarda os cookies e o S20 cifra com a `.chave`. **Pendente**: conclusão humana (a janela foi aberta e está em `aguardando_ml`).

## 5. Lacunas que as próximas rodadas precisam fechar

- Concluir login humano ML/Shopee, verificar sessão e repetir a pesquisa real dos três (R4/R5).
- Fluxo de login assistido: exibir/abrir pista no painel e registrar estados; ainda é script local + janela Chrome.
- `compras-capacidades` ainda descreve `homologado:false` para carrinho/checkout nos três (seletores não homologados em conta real).
- Frete combinado, cupons reais, prazo, avaliações e parcelas variam por loja e não foram todos confirmados.
- Pesquisa ao vivo pelo WhatsApp continua fora do comando (só ofertas monitoradas) e o painel ainda não tem tela de diagnóstico de sessão.
- Otimização de carrinho não considera frete compartilhado/descontos progressivos ainda; ficar explícito o que é estimativa.
- Autenticação de IA, limites, cache e circuit breaker já existem em parte (P2 R6/R12) — falta medir no S20 com carga.

Próximo passo: concluir login assistido; rodada 2/3 (verificação de sessão, recuperação após reinício); depois voltar à pesquisa/comparador.
