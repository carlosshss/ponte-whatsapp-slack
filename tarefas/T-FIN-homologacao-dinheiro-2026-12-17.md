# Homologação financeira Dinheiro — execução FIN01–FIN12 (17/12/2026)

Fonte: `tarefas/homologacao-financeira-dinheiro-2026-12-17.md`.
Escopo: correção semântica de valores, conciliação, rastreabilidade e experiência do módulo Dinheiro, sem nova aba, sem credenciais reais, sem mutação em produção e sem alterar arquivos/rotas da Casa.

## Resultado por rodada

- **FIN01 — PASS (unidade)**: `cartoes.js:montarCartao` preserva total explícito uma única vez, evita crédito negativo fabricado com saldo zero/ausente, separa crédito comprovado de dívida, mantém centavos e propaga o valor devido normalizado para painel/assistente.
- **FIN02 — PASS (unidade)**: `contas.livre()` centraliza snapshot: Disponível agora é saldo em conta corrente; reservas ficam separadas e bloqueadas/vinculadas por ID; margem após compromissos não toca reservas e pode ser negativa; garantia só é relacionada por identificador.
- **FIN03 — PASS (unidade)**: projeção usa calendário de competência/vencimento/caixa, começa só pelo saldo em conta, não desconta janeiro em dezembro, entra fatura de janeiro uma vez, explicita vencidas e saldo conservador, usa fuso America/Sao_Paulo e grupos de agenda sem dupla soma.
- **FIN04 — PASS (unidade)**: parcelamento 3/5 → 4/5 → 5/5 termina sem duplicar; integrada não é apagada/editada/desativada (inclusive histórico quando marcada como integrada); cobertura de cartão é por competência; baixa conciliada preserva transação/evidência e impede baixa duplicada; baixa manual pode ser desfeita.
- **FIN05 — PASS (unidade)**: consolidação separa caixa × competência; transferência própria por par/rótulo não vira renda; salário comprovado apesar de nome próprio permanece receita; pagamento de fatura só fica fora quando há compras do mesmo cartão; pagamento sem compras do cartão fica explícito; estornos iguais por IDs distintos contam os dois; `fatura-cobertura-parcial` não some do total.
- **FIN06 — PASS (unidade)**: histórico por banco distingue zero confirmado, sem dado, parcial, negativo e aproximado; rendimento não informado não vira zero; empréstimo `Pix parcelado` aparece em De onde veio e é separado da renda recorrente; ponte saldo inicial + entradas − saídas ± aplicações = saldo final com diferença desconhecida quando falta dado.
- **FIN07 — PASS (unidade)**: gastos aceitam categorias/aliases PT-BR sem acento/caixa, filtram e paginam com clamp, distinguem bruto/estorno/líquido/sem valor, explicitam escopo de registros, pendências/vínculos em blocos recolhíveis e retorno contextual.
- **FIN08 — PASS (unidade)**: parcelamento 10x na 5/10 devolve 6 restantes, 5 futuras, 500 futuras e 600 restantes; compras idênticas legítimas geram séries distintas; extrato avisa total de parcelas futuras e truncamento.
- **FIN09 — PASS (unidade)**: todos os contratos lidos são preservados; cada contrato mantém contrato/data/leitura/parcelas/saldo/estado; contrato da casa aparece uma vez em Contas/Resumo/Projeção; contrato sem cartões continua acessível e ausente não vira zero.
- **FIN10 — PASS (unidade/estático)**: Disponível agora mantém sinal negativo; textos de cartão deixam de acusar o banco sem prova; formulário diferencia despesa/receita; previsão separa reservas; navegação de detalhe tem retorno; CSS cobre 320–1440 e não depende só da cor.
- **FIN11 — PASS (unidade)**: leituras têm estado atual/desatualizado/erro/nunca lido, snapshot determinístico; valor sem fonte fica null; falha preserva última leitura boa; assistente usa métricas determinísticas com disponível, margem, reservas e riscos separados.
- **FIN12 — PASS (regressão unitária)**: suíte única em processo único com `TZ=America/Sao_Paulo`: **1204 testes, 1200 pass, 0 fail, 4 skip (dependências de ambiente), exit 0**.

## Testes adicionados/atualizados

- `teste-financeiro-homologacao.js`: fixtures sintéticas FIN01–FIN11, relógio congelado, centavos, nulabilidade, idempotência e regressão de contratos antigos.
- Testes antigos cujas premissas mudaram junto com o contrato (`teste.js`) foram reforçados para a definição nova: `livre` sem reservas, `composicao` nova, projeção a partir da conta, reserva por ID e Disponível agora com sinal.

## Limites e pendências de homologação

- Não foram executadas ações de escrita em produção, pagamentos, PIX, envio real de mensagens nem uso de conta real.
- Testes de browser autenticado com screenshots desktop/mobile, iPhone físico, claro/escuro, zoom 200% e smoke read-only em produção depois da publicação ficam pendentes; a rodada é PASS de lógica/regressão, **PARCIAL** de homologação visual real.
- O relatório não confirma dados do banco de produção: os números usados são fixtures sintéticas.
- Nenhum arquivo/rota da Casa foi alterado por esta frente.
