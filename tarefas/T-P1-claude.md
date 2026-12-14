# T-P1-claude — Conclusão da P1 (painel web)

Branch: `t/P1-claude` (base `ec6678c`). Commits: 83240e3, c458183, fab0198, 1567a8e (+ este documento).

## Situação por estado (não misturar)
| Estado | Situação |
|---|---|
| 1 Implementado | Sim — M01, M02, M03, M06, M15, M17, M24, M20 (parcial, ver lacunas) |
| 2 Testado | Sim, no ambiente de desenvolvimento: `teste-p1.js` (25 testes, inclui navegador real) e suíte completa 364 ok / 3 falhas conhecidas (git merge-tree, ambiente) / 13 ignorados. Autoridade final: fila de testes do S20 — **ainda não rodou** |
| 3 Revisado | Autorrevisão e harness visual (`node painel-visual.js`: 48 destinos × 390/768/1440 × claro/escuro = 288 telas, 0 problemas). Sem revisão independente |
| 4 Publicado no GitHub | **Não** — sem `Pedido-do-dono` nos commits e sem acesso de push; entra pela fila quando o dono autorizar |
| 5 Implantado em produção | **Não** |
| 6 Validado em produção | **Não** (S20, iPhone/Safari e dados bancários reais não verificados) |

## Requisitos
- M01 tema claro/escuro (`tema.js`, compatível com CSP), navegação compacta, sem rolagem horizontal.
- M02 matriz Fonte→Campo→Endpoint→Tela (`PAINEL-MATRIZ.md`, `painel-matriz.js`), `procedencia.js`.
- M03 `financeiro-consolidado.js` em centavos, `/api/financeiro`, tela Extrato, sem dupla contagem.
- M06 `tarefas-central.js`. M15 `notificacoes-agrupar.js`. M17 busca inclui lançamentos. M24 biblioteca de documentos com categoria/origem/cópias, cofre nunca exposto.
- Correções reais: Notificações e Desempenho mostravam `[object HTMLElement]`; Hoje com ✓ sem dados; "R$ NaN" em preços sem valor.

## Lacunas conhecidas
Contatos não é domínio de busca separado; filtros de documentos agem nas 180 mais recentes; lançamentos bancários sem página individual; confirmação proporcional ao risco e retry em erros só parcialmente revisados; memória no S20 não medida. P0 não tocada; P2 segue suspensa (`t/P2-L5-claude`).
