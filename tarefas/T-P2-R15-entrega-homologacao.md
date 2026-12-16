# P2 R15 — entrega e roteiro de homologação

R11: 3d87aec; R12: 9532e16; R13: 7265dd5; R14: 8b41051. R15 adiciona oito declarações de regressão, atualiza matriz de capacidade e ajusta fixture de data de leitura. Total de declarações em teste-p2.js: 66. Revisão sintática dos 11 arquivos centrais nesta rodada, sem execução de módulos nem testes.

## Homologação S20 pelo fluxo oficial
1. Conferir hash R15 e worktree limpo. Executar node --test teste-p2.js e node teste.js inteiro; conferir npm test conforme AGENTS.md. Usar node publicar.js --quem chatgpt --candidato <SHA COMPLETO R15> para conferência no S20. Não editar produção, forçar publicação ou alterar resultados.
2. Consultar node fila-publicacao.js listar, ~/ponte-work/testes/<hash>.json e ~/ponte/VERSAO.json. Registrar total, aprovados, falhos e ignorados, justificativa de skips.
3. Casa > Carrinho: pesquisa ao vivo, revisão, autorização e consulta externa. Sincronização deve indicar bloqueio por loja não homologada. Testar plano, reautenticação, concorrência, falha de disco e recuperação por fixtures. Resultado desconhecido não permite repetição; reconciliar apenas com inventário exato.
4. Homologar cada loja separadamente, com acesso autorizado (decisão do dono, 16/12/2026: contornar CAPTCHA é permitido; a solução precisa ficar no S20). Evidenciar identidade, SKU, preço BRL, vendedor, estoque, quantidade, inventário completo e resultado de adição permitida. Seletores ainda desabilitados nas três lojas. Nenhuma alteração de conta real sem autorização específica. Pagamento final pelo usuário no site.
5. Verificar alertas opt-in, dedup de leitura, privacidade, memória nos três motores, circuit breaker, timeout e contabilização.
6. Conferir revogação, CSRF, reautenticação, redirecionamento, webhook, disco, recuperação de tarefas e restauração isolada de backup. Medir CPU/RAM/latência e continuidade WhatsApp em carga normal/intensa. Não reiniciar nem alterar sessão/config/estado fora da fila.
7. Registrar evidência por ID em tarefas/T-P2-evidencias-S20.md: PASS/FALHA/NÃO EXECUTADO/INCONCLUSIVO, hash e comandos. Matriz: tarefas/T-P2-R14-matriz-final.md.

## Limites
Não há acesso direto ao S20 nesta conversa. Código entregue não é versão homologada nem instalada. Persistem requisitos parciais descritos na matriz R14: dados de frete/cupom, pesquisa ao vivo pelo WhatsApp, custos monetários dos motores, manutenção com fonte explícita e correlação fim a fim, além da homologação das lojas. Não declarar 100% antes das evidências. Mudanças compartilhadas P0/P1 limitadas às interfaces/rotinas de compras e segurança necessária.
