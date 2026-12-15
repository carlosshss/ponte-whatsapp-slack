# P3 — preparação final antes dos testes

Esta frente complementa R01–R09, sem executar a suíte nem homologar marketplaces.

## Desenvolvimento adicional
- Identidade exata do anúncio pelo DOM: vendedor, variante, preço e disponibilidade, incluindo fallback quando não há JSON-LD. Inclusão exige identidade conferida antes e depois de ajustar quantidade.
- Reconferência de oferta ao vivo isolada por sessão; nova identidade de oferta e preço exigem nova seleção. Rota e botão no painel.
- Cotação de frete disponível no painel para as três lojas, inclusive ofertas ao vivo; prazo explícito quando disponível.
- Histórico de pedido, devolução e rastreamento no painel com rótulos independentes do marketplace.
- Modelos completos dos contratos por loja e diagnóstico de inventário, anúncio, condições, cupons, pedidos e presença/rótulo dos controles de escrita. O diagnóstico não preenche, clica, compra ou altera carrinhos.

## Preparar o ambiente local
A partir da raiz do repositório, gerar um modelo por loja:

    node marketplaces/contratos-p3.js amazon > perfil-amazon.json
    node marketplaces/contratos-p3.js mercadoLivre > perfil-mercadoLivre.json
    node marketplaces/contratos-p3.js shopee > perfil-shopee.json

O modelo contém campos nulos deliberadamente: substituir os obrigatórios por seletores comprovados; retirar os campos opcionais quando inexistentes. O seletor de linha pré-preenchido é candidato baseado no conector existente, não evidência de inventário completo. Não publicar cookies, tokens, CEP, número de pedido nem dados de conta.

Quando a etapa de teste for iniciada, executar localmente (BASE é a pasta de dados da Ponte, não necessariamente a raiz do repositório):

    node --env-file-if-exists=.env marketplaces/preparar-homologacao.js BASE amazon perfil-amazon.json

Repetir para as outras lojas. Variáveis locais opcionais P3_ANUNCIO_DIAGNOSTICO, P3_PEDIDO_DIAGNOSTICO e P3_CEP_DIAGNOSTICO permitem conferir os respectivos campos; elas não são exibidas no relatório. A CLI não ativa flags. Se o ambiente do navegador exigir outro driver autorizado, utilizar a mesma configuração da Ponte.

A inspeção estrutural não substitui a conferência visual e a validação real de mutações. Os seletores efetivos continuam pendentes de acesso ao DOM autenticado. Depois de preenchidos, revisar os contratos e habilitar cada capacidade apenas mediante evidência. Testes, homologação e confirmação do publicador continuam pendentes. Não declarar P3 100%.

## Aceite da etapa de testes
1. Executar npm test e corrigir regressões sem omitir testes.
2. Conferir individualmente inventário, anúncio, frete, cupons, pedidos, estados vazios e ambiguidades.
3. Validar com autorização do dono os controles de alteração de carrinho e aplicação de cupom; conferir recuperação após resultado indeterminado.
4. Validar o painel e os comandos WhatsApp, cashback manual, conciliação e checkout assistido.
5. Confirmar publicação, sem compra/pagamento automático nem contorno de autenticação.
