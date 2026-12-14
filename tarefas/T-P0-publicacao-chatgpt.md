# P0 — concorrência do publicador (ChatGPT)

Objetivo: impedir que uma execução com revisão antiga sobrescreva uma publicação nova, tratar 409 da fila como condição recuperável e permitir reenvio de falhas pelo painel.

Arquivos: publicacoes-chat.js, publicador-chat.js, painel-web/app.js, teste.js.

Aceite: nova tentativa não pode ser encerrada por revisão anterior; 409 não vira falha ou conflito de Git; atualização concorrente não continua com a revisão de outro trabalhador; botão de nova tentativa mantém autorização; suíte no S20 antes da publicação.

Atenção: sincronizar o commit com o Git do S20. O script de espelho ainda usa push --mirror nesta revisão; evitar sobrescrita do remoto durante a sincronização inversa. Atualizar o processo publicador somente fora de publicação ativa, mediante autorização. Não apagar a fila nem alterar dados de produção.
