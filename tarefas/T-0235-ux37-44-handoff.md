# Handoff — próxima IA que assumir UX37–UX44 (Ponte/Casa)

## Onde está
- Worktree: `/root/projetos/t-ux37-44` (fora da pasta principal).
- Branch: `t/ux37-44-opencode`, base `528b9a5` (auditoria `tarefas/T-0235-ux-revalidacao-4-causa-raiz.md`).
- Pasta principal `/root/projetos/ponte` deve continuar em `master` limpa — nunca editar/commitar nela.
- Relatório desta execução: `tarefas/T-0235-ux-execucao-ux37-44.md`.
- Commits desta série: UX37 `1ded0cc`, UX38 `6f35097`, UX39 `1b7a630`, UX40 `274d60e`, UX41 `ef86858`, UX42 `abe7bd4`, UX43 `30eea98`, UX44 no HEAD desta branch.

## O que já foi resolvido (regras que não podem regredir)
- **Ficha canônica única:** `apps-casa.fichaCanonica` + `extras.listaEstoque` preferem dado explícito do estoque e só completam campo vazio com vigia; conflito de marca/pacote vira `conflitos` e bloqueia recomendação/preço em todos os consumidores. `dadosDoItem` não usa quantidade disponível como tamanho de pacote.
- **Motivo estruturado:** `motivoEstruturado` separa identidade, marca, variante, medida, kit, conflito e título ausente; motivo string continua compatível. Variante indefinida vira alternativa a conferir (não erro de identidade). Ofertas locais usam `classificarOferta` estruturado; anúncios de identidade diferente nunca entram em itens/detalhes/alternativas/filtro.
- **Preço:** `classificarCotacao` valida preço finito >0, loja reconhecida, data e janela de 24 h; kit é categoria `kit` (mostra referência, fora de `precoUsavel`, plano e cobertura exata); legado/site antigo é `legado`/`historico_externo`; histórico só usa mesmo anúncio (identidade + embalagem) e mostra origem/medida/hora real.
- **Orçamento:** `orcamento.doPainelMes` só inclui escopo doméstico comprovado (área casa, NF vinculada, categorias domésticas aprovadas); fora do escopo e `aClassificar` ficam separados; total/categoria/fonte/detalhe usam o mesmo conjunto deduplicado; mês validado (`01..12`); pedido sem etapa comprovada não vira pago.
- **Apps:** `appsCasa.painel` devolve telemetria por fonte (ciclo, resultados, compatíveis, fila real, item corrente, próximo horário); falha não vira “Atualizado”; UI mostra status/fila antes da grade.
- **Casa/UX42–43:** recorrência fala em pacotes do estoque; lotes usa `loteNovo` existente; links vazios apontam para Preços e têm preview de loja/tipo; importação sem histórico fica com quantidade a confirmar; capacidades em duas listas curtas; entregas sem triplicar; Gmail diz “não consultado nesta sessão”; prazo manual não se confunde com confirmado pela loja; breadcrumb `Encomendas / Pedido`.

## O que falta antes de declarar homologação concluída
1. **Inspeção real em browser autenticado** (puppeteer/Chromium existe no ambiente, mas não foi executado com servidor/dados reais nesta sessão): capturar screenshots redigidas em desktop e mobile (320/360/390/430/768/1024/1440), light/dark, cenário vazio e preenchido (lotes, recorrência, carrinho, links, página 2, filtros, histórico, fontes, pedido individual).
2. **DOM renderizado de verdade** para UX44 (não só asserts de `app.js`): validar telas da Casa com fixture anonimizada; hoje há apenas contrato de dados + estático.
3. **iPhone real** e cliques/rotas em produção somente leitura após publicação; confirmar SHA servido em `~/ponte/VERSAO.json` e backend/frontend iguais; não declarar mobile aprovado sem isso.
4. **Publicação:** commit desta branch precisa entrar na fila (`node fila-publicacao.js enfileirar --quem opencode --commit <branch> --titulo "..." --ok-do-dono "<palavras do dono>"` somente conforme regra do dono; sem ok, sem `--ok-do-dono` — a fila pergunta no WhatsApp). Nunca editar `~/ponte` nem contornar permissões.

## Testes
- Rodar a suíte completa no worktree: `TZ=America/Sao_Paulo node teste.js` (node_modules apontado para `/root/projetos/ponte/node_modules`).
- Rodadas: `node --test teste-t0235-ux37.js teste-t0235-ux38.js teste-t0235-ux39.js teste-t0235-ux40.js teste-t0235-ux41.js teste-t0235-ux42.js teste-t0235-ux43.js teste-t0235-ux44.js`.
- Contratos antigos que mudaram de propósito: orçamento (escopo Casa comprovado, pedido desconhecido não é pago), kit (referência fora do exato), ofertas genéricas mantêm adaptador legado de `encaixaOferta` para compatibilidade, mas identidade diferente é sempre rejeitada. Não afrouxar os testes de falso positivo nem voltar a somar fora do escopo no orçamento.
