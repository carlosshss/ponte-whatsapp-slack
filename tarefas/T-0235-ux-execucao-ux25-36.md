# T-0235 — execução UX25–UX36 (DeepSeek), 17/12/2026

Branch: `t/0235-ux-deepseek-3`, base UX24 `1a2ab79` + auditoria `4b8b758` (603e5e5). Sem escrita em produção.
Cada rodada tem commit próprio; o relatório é atualizado a cada rodada e consolidado em UX36.

## Matriz de execução

### UX25 — identidade e variantes
- **Causa encontrada:** `tipo-produto.js` não reconhecia brinquedo/plástico/Páscoa/chocolate, não comparava variantes de café/arroz/papel/sabão; `motivoIncompativel` aceitava título vazio, rejeitava a consulta inteira se uma alternativa de "ou" falhava e não preservava a marca quando `alvo` vinha com campo vazio; `palavrasProduto` não ligava `Nescafé` a `café`.
- **Arquivos/funções:** `tipo-produto.js` (`GRUPOS`, `FAMILIAS`, `variantesDe`, `outroTipo`, `MAQUINA`); `apps-casa.js` (`palavrasProduto`, `motivoIncompativel`, merge de cadastro em `buscarItem`/`registrar`); `precos-estoque.js` (`classificarCotacao`, `registrar` guarda motivo de resultado recusado); `teste-t0235-ux25.js`; `teste.js`.
- **Teste/resultado:** `node --test teste-t0235-ux25.js` + UX17/18/19/24/T0230: **28 pass, 0 fail**. Cobre A01–A12, título vazio, alternativas `ou`, marca Heinz no caminho integrado do registro, variante de café/arroz, kit de feijão, ração 10×10,1 kg e saco 100 L.
- **Pendência:** leitura real dos apps e iPhone não executados nesta sessão.

### UX26 — preço atual, histórico, frete e cobertura
- **Causa encontrada:** `avaliar` usava histórico sem validar compatibilidade/base/kit; item legado sem loja virava compatível; `resumirErro` só deduplicava texto idêntico; painel não mostrava dia/hora do preço anterior; alternativas apareciam como “Também encontrado” sem frete/data/unidade; cobertura colapsava falhas/sem resultado/pendentes num só número.
- **Arquivos/funções:** `precos-estoque.js` (`resumirErro`, `quandoCurto`, `avaliar(r, item)`, `classificarCotacao` estado `legado`, painel com `situacao` datada, alternativas com `em` e medida, histórico com loja/texto/hora); `painel-web/app.js` (`cartaoPrecoDaLista` linhas de outras lojas com frete/data/medida/link rotulado e histórico compatível; `precosDaCasa` cobertura reconciliada incluindo kits; `precosDaListaDeCompras`); `teste-t0235-ux26.js`; `teste.js`; fixtures antigas de `teste-casa.js`/`teste-casa-numeros.js` atualizadas para título/loja explícitos.
- **Teste/resultado:** `teste-t0235-ux26.js` **6 pass, 0 fail**; regressões UX17–UX26 + T0230 + Casa (145+) passando, com `teste-casa.js` 80/80.
- **Pendência:** frete por pedido compartilhado e histórico de anúncio versus categoria seguem sem dados reais para homologação; não foi feita leitura real.
