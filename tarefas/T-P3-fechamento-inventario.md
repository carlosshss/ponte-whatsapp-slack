# P3 — fechamento da homologação de inventário

Estado: ferramenta e regressão implementadas; validação real pendente. Nenhuma loja foi marcada como homologada. Os testes anteriores da matriz não são reexecução desta alteração.

## Executar no S20 com o ambiente da Ponte

Usar a raiz da cópia publicada, com os mesmos arquivos de sessão, variáveis e navegador já configurados para a Ponte. Não iniciar em paralelo com operação de escrita do carrinho.

```sh
node --env-file-if-exists=.env marketplaces/homologar-inventario.js "$HOME/ponte" amazon
node --env-file-if-exists=.env marketplaces/homologar-inventario.js "$HOME/ponte" mercadoLivre
node --env-file-if-exists=.env marketplaces/homologar-inventario.js "$HOME/ponte" shopee
```

Ajustar BASE se o diretório de dados da instalação for outro. O mapa mostra candidatos estruturais, não valores da conta. Se login, CAPTCHA ou MFA aparecerem, a ponte tenta resolver pelo próprio S20 (bypass local autorizado pelo dono em 16/12/2026); intervenção humana só se persistir.

## Conferir o contrato candidato

Para cada loja, criar arquivo JSON local fora do repositório com as sete chaves de seletores CSS: linha, vazio, link, vendedor, variante, quantidade, preco. Seletores de campos devem localizar um único elemento dentro de cada linha; preco deve identificar o preço unitário efetivo em BRL, não subtotal, parcela ou valor riscado. Vendedor e SKU/variante precisam ser os mesmos identificadores explícitos do anúncio; se a loja não expuser um deles, manter pendente e implementar fonte verificável. Não inventar identificador.

```sh
node --env-file-if-exists=.env marketplaces/homologar-inventario.js "$HOME/ponte" amazon /caminho/local/contrato-amazon.json --detalhes
node --test teste-p2.js
```

Repetir para as demais lojas. A saída detalhada é apenas local; não versionar dados do carrinho, cookies, HTML integral, tokens ou informações pessoais. O retorno candidato_estavel é somente evidência técnica parcial. Comparar cada linha com a tela, inclusive preço unitário, vendedor, variante e quantidade >1. Testar marcador explícito de carrinho vazio em conta/ambiente autorizado; nunca esvaziar o carrinho real automaticamente.

## Aceite por loja

- Inventário estável, completo, sem duplicatas; ausência de seletor não significa vazio.
- Anúncio revalidado com ID, SKU, vendedor, disponibilidade e preço iguais.
- Seletor e rótulo exatos de adicionar, distintos de Comprar agora ou Pagar.
- Adição controlada, com autorização para alterar o carrinho; confirmar inventário antes/depois; não repetir quando resultado for indeterminado.
- Suite de regressão executada; registrar somente evidências sanitizadas, instante, commit, contagens e resultados.
- Apenas após estes passos configurar inventario, varianteAnuncio, adicionarExato e homologado:true na loja específica. Não habilitar as demais por associação.
- Não executar checkout final nem pagamento.

A ferramenta não ativa homologação automaticamente; cabe ao executor local validar os critérios e publicar a alteração específica.
