# T-balcao-r34 — Balcão R34: desempenho, modelos e resiliência

Roteiro do dono R27–R36, rodada R34. (Nomes `T-balcao-rNN` para não colidir com a numeração da Casa.)

## Feito
- **Métrica por tentativa** (`ia-orcamento.tentativa`, em `estado.iaUso.tentativas`, últimas 100):
  provedor, modelo, nível, rota, ordem, ok, ms, tokens, custo, motivo. Tentativas da mesma chamada
  têm o mesmo `chamada`; só a última é `final`. Um fallback aparece como duas tentativas e um
  resultado. Tokens e custo ficam `null` quando o provedor não informa (indisponível, não zero).
- **Níveis de execução**: local (regras, sem IA; latência em `local`), rápido (modelo econômico) e
  capaz (avançado/forte/padrão). `metricas().porNivel`.
- **Prazo por rota** (`TIMEOUT_ROTA`: planejar 30 s, explicar 60 s, analisar 150 s, interpretar
  90–150 s). Passou do prazo, a tentativa falha e o próximo modelo assume.
- **Disjuntor**: erro transitório já tirava o modelo por 10 min; agora 3 falhas seguidas de qualquer
  tipo também tiram. Sucesso zera a contagem; depois da janela, uma tentativa de prova.
- **Cache das leituras** (`cache-consultas.js`): mesma conversa, fontes, período, filtros e página
  em até 90 s reaproveita a leitura (só se nenhuma fonte falhou). "Atualiza"/"agora" apaga o cache
  da conversa e relê. A central marca `doCache` e as latências ficam em `fontes` e `fontes:cache`.

## Critérios de aceite (teste-r34-desempenho.js)
- Fallback = duas tentativas, um resultado final.
- Consulta válida repetida não relê a fonte e é mais rápida; "atualiza agora" relê.
- Disjuntor abre após 3 falhas seguidas e fecha em meia-abertura depois da janela.
