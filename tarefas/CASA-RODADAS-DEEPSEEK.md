# Rodadas da Casa — contexto em andamento (DeepSeek, 17/12/2026)

Arquivo de contexto das rodadas G1–G7. Atualizado a cada passo; a verdade é o git.

## Onde estou

- Worktree: `~/src/t-apps-sem-site` (clone de `~/src/t-casa-fim`, origin `~/src/t-casa-gpt`).
- Branch: `t/apps-sem-site`, com o master novo já juntado (merge `dfd9caa`; o master andou: o item "só apps" do Claude foi publicado, meu precursor `6b9a30e` entrou no ar via `59fcae7`).
- Cabeça atual: `719a06f` (ver `git log -1`).
- S20: master em `~/src/ponte`; produção `~/ponte` intocada; publicador-chat rodando.
- Fila: `node ~/src/ponte/fila-publicacao.js listar`. Meu item antigo `20261217-035855-8bb42f` (`6b9a30e`) ficou órfão: o commit já está no master, o publicador deve marcá-lo como já publicado.

## Rodadas (aceites na mensagem do dono)

| Rodada | Estado | Evidência |
|---|---|---|
| G7-pre (precursor) | **Resolvido por outro caminho** — `6b9a30e` foi juntado ao master e publicado (`59fcae7`; conflito em teste.js resolvido pelo Claude). | Fila própria dispensada. |
| G1 | **Feito** — `d4cbc84` + correção `719a06f`. `teste-casa-acoes.js` (18 testes): todas as ações respondem { ok, texto }, estado muda na releitura, alvo errado é erro claro. | Atenção: `novaConta`/`apagarConta`/`editarConta`/`recorrenciaConta` já devolviam { ok, texto } do contas.js — o embrulho foi revertido. |
| G2 | **Feito** — `4ef3e6c`. `pareceMesmo` reconhece medida de um lado só, plural e "de" ("sabão de lava-louça" × "sabão lava louças"); ofertas com gênero/caixa diferentes aparecem uma vez; separar o juntado adota os nomes do estoque. Testes: `teste-casa-duplicidades.js` (6). | Medidas diferentes ("café 500g" × "1kg") e palavra a mais continuam separadas. |
| G3 | **Feito** — `dbe35d2`. Toalha kit 24 e Bom Bril pacote 8 com preço por unidade; "em pó" vale dos dois lados; item de uma palavra atrás de com/de/c/ não é o produto da oferta; concentrado/codorna/risoto/triturado rejeitados. Testes: `teste-casa-ofertas-casos.js` (7). | Ketchup 743g × 1kg compara por kg mas não é "o item" da oferta local (tolerância ±3x é do Amazon). |
| G4 | **Feito** — `24072fd`. Selo de Preços conta o mesmo "X de N com preço"; orçamento sem previsto não gera "restante" negativo; `lidoEm`/`atualizadoEm` vêm de `estado.salvoEm` (gravado pelo estado-disco só quando algo muda); fonte que falha vira erro com "Tentar novamente". Testes: `teste-casa-numeros.js` (7). | |
| G5 | **Feito** — `6dd3c3e`. Zero "site"/"navegador"/"checkout" nas telas ativas ("app da loja", "Ver anúncio", "valores finais da loja"); matriz em modo apps limpa; botões do site atrás do `siteDasLojas` desligado. Testes: `teste-casa-textos.js` (4). | |
| G6 | **Feito** — `b2383c4`. Campo de data dos lotes de volta a 44px; checklist de acessibilidade em `teste-casa-acessibilidade.js` (4): temas, 44px, larguras 380–1220, aria-live, foco preservado. | |
| G7 | **Suíte verde no S20**: `TZ=America/Sao_Paulo node teste.js` → 168 pass, 0 fail, 878 skip. Falta enfileirar o HEAD. | A primeira rodada pegou 2 falhas: o teste antigo do selo (fórmula antiga) e o "Hoje só mostra" (embrulho do novaConta) — ambos corrigidos em `719a06f`. |

## Decisões tomadas

- G2 mantém o toque em **Juntar** (nada de renomear sem confirmação — aceite da rodada).
- Lotes: `loteBaixa` só aceita motivo vencimento/perda/descarte (consumo normal é FEFO) — comportamento certo, virado teste.
- Ofertas locais exigem o tamanho do item (estrito); a tolerância ±3× continua sendo do Amazon (`outroTipo`).
- `salvoEm` só é gravado quando o estado muda de verdade (não regrava o disco à toa).

## Como os commits chegam ao S20

1. Commitar no branch (um assunto por commit, linha `Pedido-do-dono:` com as palavras dele).
2. `git push origin t/apps-sem-site` (de dentro do worktree).
3. `git -C ~/src/ponte fetch /data/data/com.termux/files/home/src/t-casa-gpt t/apps-sem-site`.
4. `cd ~/src/ponte && node fila-publicacao.js enfileirar --quem deepseek --commit <sha> --titulo "…" --ok-do-dono "<palavras dele>"`.
5. Acompanhar em `node fila-publicacao.js listar` até "publicada"; não tocar no master nem em `~/ponte`.

## Próximos passos

1. Enfileirar o HEAD `719a06f` (G7).
2. Conferir a publicação na Árvore do painel e o item `20261217-035855-8bb42f` órfão (deve virar "publicada" por já estar no ar).
3. O que o dono ainda pode querer conferir ao vivo (ficou anotado): "Alho triturado", "Ração", "Tempero alho/cebola/salsa", "Mix de temperos → Lemon Pepper" e a toalha kit 24 — os casos têm testes agora; a validação na tela é dele.
