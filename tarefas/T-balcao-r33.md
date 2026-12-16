# T-balcao-r33 — Balcão R33: experiência no WhatsApp, voz e formatação

Roteiro do dono R27–R36, rodada R33.

## Feito
- **Aviso único de espera** (`pedidos-diretos.js`): só sai se o pedido passar de 3 s sem nenhuma
  mensagem ao dono, e no máximo um por pedido. Texto informativo ("⏳ Estou cuidando disso e te
  respondo aqui assim que terminar. (W12)"; áudio: "Recebi seu áudio; …"). O número fica entre
  parênteses só como referência; não pede mais "Consulte *pedido W12*". A resposta chega sozinha.
- **Formatação** (`sintese-avisos.renderWhatsapp`): tabela com ou sem linha separadora vira lista
  `• Coluna: valor · …` com nomes e valores inteiros; `***x***`/`**x**` → `*x*`; `~~x~~` → `~x~`;
  `-`/`*` de lista → `•`; `[texto](link)` → `texto: link`; linhas horizontais e asteriscos soltos
  somem. Emoji, acentos, itálico e valores em R$ ficam como estão.
- **Voz** (`transcricao.normalizarTranscricao`, aplicada em `agente.transcreverAudioDireto`): tira
  hesitações ("é...", "hum", "ahn"), palavras repetidas e corrige termos ("nu bank" → Nubank,
  "imeio" → e-mail, "pics" → Pix). Alucinações típicas do Whisper em áudio sem fala ("Legendas pela
  comunidade…", "[Música]", "...") viram texto vazio → "Não ouvi fala nesse áudio", sem inventar.
  Não muda maiúsculas, para comandos exatos continuarem iguais.

## Critérios de aceite (teste-r33-whatsapp.js)
- Consulta rápida não gera aviso antes da resposta; lenta gera exatamente um.
- Relatório financeiro com tabela quebrada sai sem `|`, sem `**` e sem `#`.
- Áudio "quanto eu gastei essa semana?" gera o mesmo plano (fontes e período seg–dom) que o texto.
- Relatório de 400 linhas chega inteiro.

## Como testar no WhatsApp
No número de avisos: pergunte "qual meu saldo?" (resposta direta, sem ⏳) e "analisa minha
situação financeira" (no máximo um ⏳ e depois o relatório em listas). Mande um áudio "quanto eu
gastei essa semana?".
