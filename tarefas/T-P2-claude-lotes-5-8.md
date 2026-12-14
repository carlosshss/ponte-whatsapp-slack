# T-P2-claude — lotes 5 a 8 (P2)

Base: ec6678cfbf2364ac16ec1b76b48c0348c0d26091. Branch `t/P2-L5-claude`. Pedido do dono (14/12/2026): "Assume a P2 toda"; decisão posterior: lojas pelo navegador, com login uma vez só.
Os commits NÃO trazem `Pedido-do-dono:`; entram na fila e esperam o toque do dono. Nada foi publicado, reiniciado ou gravado em produção.

## Estado de cada item

| Item | Situação no master antes | O que este trabalho fez |
|---|---|---|
| M04 painel | já tinha limite por origem/global, scrypt limitado, TOTP, reautenticação, auditoria | testes de aceite (bloqueio, expiração, recuo, TOTP uso único, reautenticação, auditoria) |
| M05 persistência | `estado-disco.js` já validava, guardava cópia e entrava em modo degradado | `armazem-json.js` nos JSON que gravavam direto (comprovantes, lições, agenda); testes de JSON inválido, disco cheio, encerramento no meio e `recuperar` |
| M10/M21 agendador | fila compartilhada, backoff, prazo, espera do canal | prioridade e histórico de 10 execuções; primeiros testes do agendador |
| M22 webhook | já gravava antes do 200 e deduplicava | testes: duplicata, consumidor falhando, reinício, 503 com disco ruim |
| M13 backup | manifesto, SHA-256, verificação isolada, GPG | verificado na prática com `backup.sh` (gera, verifica, preserva o último válido com origem corrompida) |
| M12 recursos | medidor e diagnóstico | `limitador.js` ligado à estação de IA; estado em Diagnóstico |
| M16 auditoria | ID por ação no painel e linha do tempo dos pedidos | `redigir.js` no `log()` da ponte |
| M18 proativo | só gastos parecidos | assinaturas, gasto fora do normal, reembolso parado (opção desligada por padrão) |
| C01/C02 lojas | link de pesquisa e API do ML | conector pelo navegador (ML, Amazon, Shopee), sessão cifrada, login único |
| C03–C06 | comparador básico | normalização (ASIN/MLB/Shopee, GTIN, unidades), custo efetivo, cupons, exata × similar |
| C09–C11 | revisão local e checkout assistido | máquina de estados, autorização de uso único, revalidação, estado desconhecido (módulo pronto, sem execução ligada) |
| M08, M14, M11 | já existiam (memória cifrada por perfil, integrações, reserva com prazo global e pausa após 3 falhas) | sem mudança |
| M19 modularização | — | só módulos novos separados; nenhuma extração de `ponte.js`/`agente.js` (sem teste de caracterização, risco sem ganho) |
| M25 docs | — | LEIAME 5w, ARQUITETURA, nota em IDEIAS-PENDENTES, esta tarefa |

## Pendências que dependem do dono ou do S20
1. Rodar `npm test` no S20 (aqui a suíte tem 4 falhas anteriores a este trabalho, de `git merge-tree --quiet` e testes de melhoria, ligadas à versão do git/Node do ambiente).
2. Fazer o login das três lojas (`marketplaces/login.js`) e levar os `.cookies.enc` ao S20 em `navegador-lojas/`.
3. Homologar os seletores de carrinho e checkout em conta real (`marketplaces/lojas.js`, `homologado: false`).
4. `ligar assinaturas` se quiser as sugestões em Hoje.
5. Decidir se o `compras-transacao.js` passa a comandar o checkout (hoje o checkout continua assistido).
6. Logs de zap, ia e vigia ainda não passam por `redigir.js`.

## Aceite
`node --test teste-p2.js` (45 testes, inclui um Chromium real contra página local). Suíte completa: sem regressão em relação às 3 falhas de base.
