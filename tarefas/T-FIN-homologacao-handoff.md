# Handoff FIN01–FIN12 — Dinheiro (17/12/2026)

## O que foi entregue
- Commits pequenos por rodada FIN01–FIN11 na branch `t/fin-opencode`, sobre o master `247bfed` (Casa UX37–UX44).
- Contrato canônico em `contas.js` (`livre`, `doPainel`, `projecao`, `leituraBanco`), `cartoes.js`, `financeiro-consolidado.js`, `financeiro-assistente.js`, `fluxo.js`, `painel.js` e `painel-web/app.js/app.css`.
- Testes novos em `teste-financeiro-homologacao.js`; suíte antiga atualizada sem remover asserções, apenas adequando as premissas corrigidas.

## Decisões que não podem ser desfeitas sem revisão
- **Disponível agora** = saldo em conta corrente (A), não inclui reservas, cartão, limite ou previsão.
- **Reservas** são separadas; bloqueadas/ignoradas não são livres; garantia só é relacionada por ID de conta/cartão e não presume resgate.
- **Margem** = conta corrente − compromissos brutos; pode ser negativa; **margemComGarantia** é explicativa, sem assumir liquidação.
- **Fatura**: total explícito confirmado prevalece e entra uma única vez; crédito comprovado não abate outros cartões nem vira dinheiro; saldo zero/ausente ambíguo fica parcial/desconhecido.
- **Projeção**: saldo inicial só em conta corrente; fatura de janeiro entra em janeiro uma única vez; vencidas visíveis e saldo conservador opcional; fuso America/Sao_Paulo.
- **Extrato**: caixa e competência são visões distintas; pagamento de fatura só sai da competência quando há compras do mesmo cartão; cobertura parcial fica explícita; estornos por ID.
- **Integrações**: conta marcada como integrada não é apagada/desativada/editada manualmente; baixa conciliada preserva evidência e não é desfeita manualmente.
- **Gastos**: categoria normalizada em PT-BR; totais bruto/estorno/líquido; o gráfico de tipos é explicitamente mês inteiro fora do filtro da lista.
- **Banco**: zero confirmado ≠ sem dado ≠ parcial ≠ negativo ≠ aproximado; ponte mensal não inventa rendimento.

## Verificação
- `TZ=America/Sao_Paulo TESTE_PROCESSOS=1 node teste.js`: **1204 testes, 1200 pass, 0 fail, 4 skip, exit 0**.
- Em worktree, `node_modules` foi apontado por symlink para o da pasta principal apenas para rodar a suíte; isso não vai no commit.
- Antes de publicar, repetir a suíte no S20 no pacote real e rodar o smoke de browser/iPhone; a publicação deve entrar pela fila com o texto literal do pedido.

## Pendências
- Homologação visual real em browser autenticado (desktop e mobile 320/360/390/430/500/768/1280/1440, claro/escuro, zoom 200%, offline/sessão vencida) e iPhone físico.
- Smoke read-only em produção após publicação; nenhuma escrita/pagamento/PIX foi testado.
- Alguns detalhes finos de UI/gráfico de banco e conciliação de notas podem ser refinados depois de evidência real, mas os contratos de valores e centavos estão cobertos pelos testes.
