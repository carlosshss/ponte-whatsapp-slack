# Rodadas da Casa — contexto em andamento (DeepSeek, 17/12/2026)

Arquivo de contexto das rodadas G1–G7. Atualizado a cada passo; a verdade é o git.

## Onde estou

- Worktree: `~/src/t-apps-sem-site` (clone de `~/src/t-casa-fim`, origin `~/src/t-casa-gpt`).
- Branch: `t/apps-sem-site`. Cabeça: ver `git log -1` (começou em `7159d20`).
- S20: master em `~/src/ponte` = `b307684`; produção `~/ponte` intocada; publicador-chat rodando.
- Fila: `node ~/src/ponte/fila-publicacao.js listar`.

## Rodadas (aceites na mensagem do dono)

| Rodada | Estado | Evidência |
|---|---|---|
| G7-pre (precursor) | **Enfileirado** `20261217-035855-8bb42f` (commit `6b9a30e`, branch `t/apps-sem-site-pre` em `~/src/t-apps-sem-site-pre`): fixtures `testes/telas-apps/*.xml` + `vai()` no `publicar.js`. Esperando o publicador. | falha antiga: item `20261217-032939-5c01a3` (`7159d20`) falhou no S20 com 3 testes que leem as telas; o master não empacotava a pasta. |
| G1 | **Feito** — commit `d4cbc84`. `teste-casa-acoes.js` (18 testes) cobre todas as ações da Casa: responde { ok, texto }, estado muda na releitura, alvo errado é erro claro, nunca exceção. | Bug corrigido: `novaConta`, `apagarConta`, `editarConta`, `recorrenciaConta` devolviam texto cru (o painel respondia 400 depois de salvar). |
| G2 | em andamento | nomes duplicados só com toque em Juntar |
| G3 | pendente | ofertas e comparações |
| G4 | pendente | números, vazios, lidoEm/atualizadoEm reais, "Tentar novamente" |
| G5 | pendente | varredura de textos legados na Casa |
| G6 | pendente | acessibilidade e uso |
| G7 | pendente | suíte inteira no S20 + reenfileirar |

## Como os commits chegam ao S20

1. Commitar no branch (um assunto por commit, linha `Pedido-do-dono:` com as palavras dele).
2. `git push origin t/apps-sem-site` (de dentro do worktree).
3. `git -C ~/src/ponte fetch /data/data/com.termux/files/home/src/t-casa-gpt t/apps-sem-site`.
4. `cd ~/src/ponte && node fila-publicacao.js enfileirar --quem deepseek --commit <sha> --titulo "…" --ok-do-dono "<palavras dele>"`.
   - Precursor já na fila: só reenfileirar o novo HEAD quando G1–G6 estiverem feitos.
   - Nada vai ao master na mão; nada de editar `~/ponte`.

## Casos vivos do relatório (lidos da produção em 17/12 ~04:00)

`estado.json` de `~/ponte`:

- Mercado acompanhados: Toalha umedecida Amor em Dobro Baby; Papel higiênico folha simples 60 metros 4un; Bom Bril; ketchup 1kg (heinz); racao special cat castrados 15kg; massa tapioca 1kg; **"Molho de tomates, sabão de lava-loça."** (item juntado); sacos de lixo 100l; desinfetante pinho.
- Estoque (todos `acabou`): cafe; racao special cat castrados 15kg; ketchup 1kg; molho de tomate; arroz 1kg; feijão 1kg; sabão lava louças; tapioca 1kg; suco em pó; papel higiênico 4 rolos; **alho triturado**; **mix de temperos**; sabão roupas líquido refil; café solúvel em refil; **"leite em pó ou leite líquido 4l"**; sacos de lixo 100l; lenço umedecidos; desinfetante pinho; **"tempero alho,cebole e salça"**; tempero para feijão; creme de leite; ovo; peito de frango.
- Duplicidades que o relatório apontou: "Papel higiênico folha simples 60 metros 4un" × "papel higiênico 4 rolos" (pareceMesmo já cobre); "massa tapioca 1kg" × "tapioca 1kg" (cobre); ketchup 743 g × 1 kg e Bom Bril (G3); "Mix de temperos → Lemon Pepper" e "alho triturado" × temperos precisam de regra nova no `pareceMesmo` (G2).
- Item juntado "Molho de tomates, sabão de lava-loça." já tem as partes no estoque: `juntadoResolvido` esconde dos Preços.

## Decisões tomadas

- G2 mantém o toque em **Juntar** (nada de renomear sem confirmação — aceite da rodada).
- G1: "importar reposição" é ação do `compras.acao({ acao: 'importar' })`, já coberta; contas/banco/busca/finanças usam duplos fiéis nos testes.
- Lotes: `loteBaixa` só aceita motivo vencimento/perda/descarte (consumo normal é FEFO) — comportamento certo, virado teste.

## Próximos passos

1. Fechar G2: regras do `pareceMesmo` para os casos vivos (alho triturado, mix de temperos/Lemon Pepper), testes com `juntarProduto`/`separarProduto`/`sugerirNome`/`juntadoResolvido`/`chaveParecida`, e conferir que a tela não repete produto.
2. G3: toalha kit 24, ketchup 743g × 1kg, Bom Bril pacote 8, ovos de codorna, macarrão com ovos, risoto, suco de uva × suco em pó, duplicatas (`medida-preco`, `encaixaOferta`, `outroTipo`, `chaveParecida`).
3. G4–G6 conforme os aceites.
4. G7: suíte inteira (S20), push, fetch, enfileirar HEAD, conferir publicação.
