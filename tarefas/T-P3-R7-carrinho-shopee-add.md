# P3 R7 — carrinho Shopee: botão exato e adição controlada

- O seletor antigo `button.btn-solid-primary.btn--l` batia no botão **comprar agora** e a proteção `ACAO_FINAL` recusou o clique (bom). O `button:has-text(...)` não é CSS válido no Chrome.
- HTML real do anúncio: o botão de adicionar é `button[class*="btn-tinted"]` com `img[alt="icon-add-to-cart"]` e texto “Adicionar ao carrinho”; o “comprar agora” é `btn-solid-primary`.
- Novo seletor Shopee: `button:has(img[alt="icon-add-to-cart"])`. `adicionarAoCarrinho` agora espera o botão existir/estabilizar (evitou “Node is detached from document”) antes de clicar.
- Teste real (via Chrome normal remoto): `adicionarAoCarrinho('shopee', link do Kit 3 Café Pilão 250g, 1)` → `ok:true, situacao:'clique_enviado'`; `lerCarrinho('shopee')` foi de **5 → 6 itens**.
- **Efeito colateral:** o Kit 3 Café Pilão 250g (R$ 79,99) ficou no seu carrinho Shopee. Remova se não quiser.
- Ainda **não** marquei `homologado:true`: falta o contrato de inventário (vendedor/variante/preço), `adicionarVerificado` e a sincronização. A suíte passou (519 testes, 516 pass, 0 fail, 3 skip).
