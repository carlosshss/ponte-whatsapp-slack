# P3 — encerramento de desenvolvimento R01–R06

## Entregas
- R01 Amazon, R02 Mercado Livre, R03 Shopee: perfis separados com seletores previamente registrados, modelos de todos os contratos, diagnóstico estrutural de carrinho/anúncio/pedidos e controles. Sem acesso ao DOM autenticado, os campos desconhecidos continuam não preenchidos.
- R04: matriz de capacidades diferencia funcionalidades implementadas das habilitadas. A desativação de acompanhamento de pedido é respeitada mesmo durante consulta.
- R05: recuperação de sincronização parcialmente executada somente quando o inventário confirmado está entre o inicial e o alvo, sem itens extras, redução de quantidade ou preço divergente. Novo plano necessário; nenhuma repetição automática de cliques.
- R06: configuração operacional versionada em marketplaces/perfis-revisados.json, validação estrutural e dependências de habilitação, testes de regressão escritos e não executados.

## Configuração antes da homologação
Gerar os modelos e preencher campos a partir do DOM real:
    node marketplaces/contratos-p3.js amazon > perfil-amazon.json
    node marketplaces/contratos-p3.js mercadoLivre > perfil-mercadoLivre.json
    node marketplaces/contratos-p3.js shopee > perfil-shopee.json

Para diagnóstico estrutural, com sessão autorizada local:
    node --env-file-if-exists=.env marketplaces/preparar-homologacao.js BASE amazon perfil-amazon.json --estrutura

Repetir para as outras lojas. Usar P3_ANUNCIO_DIAGNOSTICO, P3_PEDIDO_DIAGNOSTICO e P3_CEP_DIAGNOSTICO localmente quando necessário; não publicar esses dados.

Após observar e revisar o DOM, colocar os contratos em marketplaces/perfis-revisados.json no campo perfil de cada loja. Manter habilitar vazio até evidência de homologação de cada capacidade. O campo evidencias recebe referências às evidências revisadas; não inserir dados pessoais. O código exige contrato válido e referência para habilitar inventario, frete, condicoes, cupons ou pedidos. A referência por si só não prova homologação.

## Pendências reais
R01–R03 ainda parciais: não há contratos completos observados das páginas autenticadas. Não marcar como concluídos. R04–R06 implementados nesta frente, sujeitos a regressões. R07 suíte, R08 homologação, R09 correções e R10 publicação não executados. Nenhuma compra, pagamento, alteração de carrinho real ou habilitação foi realizada nesta frente.
