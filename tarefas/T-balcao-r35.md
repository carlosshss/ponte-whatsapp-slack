# T-balcao-r35 — Balcão R35: confiabilidade operacional e publicação

Roteiro do dono R27–R36, rodada R35.

## Já existia (conferido)
- Idempotência por mensagem: a mesma mensagem reentregue pelo WhatsApp não vira um segundo pedido
  (`pedidos-diretos.adicionar`, chave `mensagem`).
- Barreira de efeito no disco antes de qualquer ação; reinício transforma o pedido em
  `interrompido` (ação começada) ou `retomavel` (arquivo guardado) e nunca refaz sozinho.

## Feito
- **Prazo por pedido no número de avisos** (15 min; consulta bancária 20 min; grupo Meu sem prazo).
  Pedido travado não segura a fila: passado o prazo, é marcado `falhou` (ou `interrompido` se a ação
  começou), com motivo e última etapa; o dono recebe "⚠️ O pedido *W12* passou do tempo… Detalhes:
  *pedido W12*", e o próximo pedido segue. Resposta que chega depois do prazo é descartada e
  registrada (`entrega_tardia_descartada`).
- **Estado explícito** (`estadoExplicito`): recebido, planejado, processando, concluído, parcial,
  falhou, cancelado, interrompido, aguardando, recuperável; e a entrega separada (entregue,
  pendente, não confirmada, sem resposta).
- **Diagnóstico por ID** (`diagnostico`): estado, entrega, 1ª resposta e tempo total, motivo e etapas,
  sem conteúdo. "pedido W12" no WhatsApp mostra isso; a central do painel tem a seção "Pedidos do
  WhatsApp" e a linha "Versão no ar" (lida do `VERSAO.json` que a instalação grava).
- A etapa `fontes` registrada pelo balcão passou a ser aceita (antes era descartada).

## Critérios de aceite (teste-r35-confiabilidade.js)
- Pedido que passa do prazo dá erro rastreável e o pedido seguinte é respondido.
- Reinício no meio mantém o estado (`interrompido`) e a mesma mensagem não roda de novo.
- Diagnóstico traz estados, tempos e etapas, sem o texto da resposta.
