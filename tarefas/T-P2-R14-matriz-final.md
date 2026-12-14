# P2 R14 — matriz de rastreabilidade e critérios de encerramento

Referência: Plano de evolução v4, 13/12/2026, páginas 9–15, lotes 5–8. Auditoria estática do GitHub no candidato 7265dd5708ecb29f674f42f2ad321366f6a73886. Não representa homologação. Os requisitos de P0/P1 não são reclassificados como P2; M09/M23 são transversais e sua cobertura fora de compras depende dos respectivos agentes.

Legenda: I = implementação identificada e integrada no código, sem teste real confirmado; P = parcial/assistida; H = homologação ou evidência externa pendente. Os testes citados são declarações existentes ou previstos na R15, não resultado de execução.

| ID | Código/fluxo e evidência estática | Teste/cobertura a conferir no S20 | Lacuna / estado |
|---|---|---|---|
| M04 | painel.js, painel-login.js, painel-reautenticacao.js: CSRF, sessões e reautenticação | teste-p2.js M04, replay e expiração | I/H; HTTPS privado e bloqueios reais |
| M05 | estado-disco.js abrirEstado/validarEstado; gravacao-atomica.js | corrupção, fsync, falhas de I/O e recuperação | I/H; recuperação isolada, schema de todos os domínios não exaustivo |
| M07 | compras.js e módulos C01–18 abaixo | fluxo integrado, regressões P2 | P/H |
| M08 | memoria-preferencias.js selecionar/atualizar; origem, perfil, confiança, expiração | isolamento, notas sensíveis, três motores | I/H; confirmar contexto autorizado nos três motores |
| M09 | compras-revisao-viva.js, compras-transacao.js, compras-sincronizacao.js, painel-reautenticacao.js | uso único, replay, alteração, prazo | P/H; central transversal completa depende dos outros fluxos |
| M10/M21 | agendador.js incluir/solicitar/cancelar; ponte.js rotinas | concorrência, reinício, falha, cancelamento | I/H; executor que ignora sinal mantém vaga; filas de todos os domínios precisam ser verificadas |
| M11 | ia-externa.js reserva/diagnostico; orçamento de chamadas, timeout e circuit breaker | 429/5xx, cancelamento, truncamento, fallback | P/H; custos monetários e Claude não unificados |
| M12 | medidor-aparelho.js, vigia.js, limitador.js, navegador.js | medir RSS/PSS quando disponível, CPU, RAM, latência em carga | I/H; sem baseline real |
| M13 | s20/backup.sh, manifesto SHA-256 e recuperação | restauração isolada, retenção, falha parcial | I/H; destino externo não autorizado, não executar |
| M14 | painel.js integrações, compras-capacidades.js, marketplaces/sessao.js, compras-mercado-livre* | credencial revogada, mascaramento, permissões, sincronização | P/H; matriz de permissões e renovação real por provedor |
| M16 | redigir.js, auditoria painel, estados de compras | correlação, redação, retenção | P/H; correlação fim a fim entre todos os motores/canais não comprovada |
| M18 | alertas-proativos.js gerar, painel-casa.js hoje; histórico de preços e estoque | queda de preço, duplicidade, reembolso, opt-in | I/H; manutenção somente com fonte explícita, não inferir |
| M19 | módulos compras-* e marketplaces/*; contratos preservados | regressões de caracterização | I/H; refatoração incremental, não reescrever P0/P1 |
| M22 | webhook.js, agendador.js solicitar; persistência antes de 200, assinatura | falha disco, callback, assinatura, duplicata, reinício | I/H |
| M23 | compras-pesquisa.js, revisão e plano vinculados a origem; contextos P0 | dois números, Slack, painel simultâneos | P/H transversal |
| M25 | AGENTS.md, tarefas/T-P2-rodadas-chatgpt.md e esta matriz | confrontar versão no ar, docs e fila | I/H; evidência operacional pendente |

## C01–C18

| ID | Código/fluxo | Aceite/testes | Lacuna / estado |
|---|---|---|---|
| C01 | compras-capacidades.js matrizDaLoja, marketplaces/lojas.js, navegador.js | C01 conector, três lojas | P/H; Google Shopping assistido; API ML condicionada; matriz oficial comercial/custos não exaustiva |
| C02 | marketplaces/sessao.js, login.js, conexão ML, cripto.js | C02 sessão, desconexão/revogação | I/H; login e MFA reais pelo dono |
| C03 | compras-pesquisa.js, compras.js buscarAoVivo, mercado.js | pesquisa direta, falha parcial, fallback | I/H; foto/lista via fluxo existente, paralelo limitado pelo pool |
| C04 | compras-normalizacao.js, extrair.js | C03 extração, GTIN, moeda e variante | P/H; avaliações, garantia, frete e métodos nem sempre disponíveis |
| C05 | compras-comparacao.js, compras-inteligencia.js avaliar | comparação compatível, preço unitário | I/H; equivalência estrita exige evidência |
| C06 | compras-comparacao.js avaliarCupom, compras-custos.js | cupom vencido, mínimo, custo desconhecido | P/H; desconto/cashback não verificados no checkout real |
| C07 | compras.js carrinho/otimizarCarrinho, compras-sincronizacao.js | carrinho determinístico, inventário, adição, barreira | P/H; frete combinado/kits não comprovados; mutação externa bloqueada até homologação |
| C08 | compras-custos.js, contas.livre, compras-inteligencia.js | custo/parcelamento, leitura do saldo | I/H; projeção de limite e impacto futuro não exaustivos |
| C09 | compras-pedidos.js, compras-revisao-viva.js, painel | origem, expiração, alteração | I/H; aprovação cobre anúncio/subtotal, não total de checkout |
| C10 | navegador.js, compras-sincronizacao.js; checkout assistido oficial | reautenticação, nenhuma ação final | P/H; três seletores desabilitados, pagamento somente usuário |
| C11 | compras-transacao.js, barreira sincronizacoesExternas | replay, desconhecido, reinício, recuperação sem repetição | I/H; confirmar fsync no aparelho |
| C12 | compras.js comando, painel-web/app.js e rotas painel.js | pesquisa/carrinho/revisão, permissões | P/H; novos planos no painel; WhatsApp mantém comandos já existentes, pesquisa ao vivo no WhatsApp não integrada |
| C13 | compras-gmail.js, compras-mercado-livre.js, compras-pedidos.js | remetente validado, duplicatas, revogação | P/H; Gmail metadados, não nota e todos os itens |
| C14 | compras-financeiro.js, compras.js reconciliar/acompanharPedidosNaLoja | conciliação, recebimento, reposição | I/H; dados reais e cobertura de todas as lojas |
| C15 | mercado.js preço-alvo, compras-inteligencia.js histórico, rotina R11 | dedup, leitura recente, queda de preço | I/H; frequência/limites por loja não exaustivos |
| C16 | extras.js, ofertas.js, painel-casa.js, memória e orçamento | lista doméstica, preço equivalente | P/H; comparação local e e-commerce exige dados equivalentes |
| C17 | pedidos/reembolso/entrega, alertas-proativos.js, painel-casa.js | atraso, reembolso, possível cobrança duplicada | P/H; solicitações de suporte/garantia assistidas |
| C18 | compras-* separados; lojas.js HTTPS; navegador isolado e limitador | SSRF, redirecionamento, sessão, timeout | I/H; testes no S20 e revisão dos termos de cada loja |

## Dependências e gates

- P0: M23 e M09 transversais, jornadas dos dois números e permissões. Não modificar nem simular evidência dos outros agentes.
- P1: tela de compras integrada nas R8–R11; verificar UI e responsividade, fluxos financeiros (M03), tarefas (M06), navegação (M01/M02/M17/M20), avisos (M15) e documentos (M24) sem regressão. Não declarar conclusão da P1 por esta matriz.
- Não marcar qualquer marketplace homologado sem inventário inequívoco, prova de conta autorizada, seletores específicos, estado do carrinho e teste controlado; nenhuma compra real ou pagamento autorizado por este trabalho.
- R15: acrescentar regressões dos fluxos novos, revisar sintaxe, confirmar commit e encaminhar homologação pelo mecanismo oficial. Não há execução remota de testes no S20 nem confirmação de produção neste relatório.
