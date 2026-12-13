# T-0016 — Casan, Melhoria 28 e manutenção de Casa

## Objetivo

Distinguir onde travou a consulta da Casan. Validar a cópia antes e depois de uma melhoria. Recuperar o acompanhamento do número de avisos. Permitir corrigir um produto e manter as ofertas locais pelo período anunciado.

## Diagnóstico

- As duas tentativas da melhoria 28 no S20 tiveram 177 testes passando e um falhando. A cópia deixou de fora `s20/aplicar.js`. Reproduzido com o código anterior à melhoria.
- O aviso antigo da Casan usava “sem resposta” para diferentes falhas. O registro da tentativa não guardava a etapa.
- O Fort leu encartes, incluindo o 4996 e o 4995. A publicação identifica campanhas com fim em dias diferentes. O S20 não tinha entradas reconhecidas do Brasil e do Catarinão na verificação.
- O nome do grupo filho de avisos de uma comunidade pode diferir do nome da comunidade.

## Aceite

- Casan aguarda o identificador da sessão antes de enviar a primeira mensagem, aceita os formatos de mensagem usados pelo chat e diferencia falha de conexão, abertura e silêncio. A rotina repete falhas iniciais uma vez e evita avisos iguais em dias seguidos.
- A suíte que falha na cópia antes das edições interrompe a melhoria. Só uma mudança com suíte concluída pode ficar pronta.
- A cada hora, com dificuldades novas no número de avisos, o acompanhamento pode oferecer uma proposta no grupo Meu. Guarda categorias de dificuldade, sem armazenar o texto da conversa. O toque positivo abre a proposta.
- Em Casa, Editar produto permite corrigir nome, marca e tamanho. Resultados antigos não reaparecem depois de salvar.
- Promoções com validade informada aparecem até o fim da data publicada. Sem data informada, a janela de 48 horas continua e aparece identificada. O grupo filho do Catarinão pode ser reconhecido pela comunidade.
