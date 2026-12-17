# AGENTS.md — contrato para qualquer agente que trabalhe neste repositório

Vale para Claude, ChatGPT/Codex, DeepSeek e qualquer agente futuro. Se você é um agente
lendo isto: estas regras vêm antes da sua tarefa.

## 1. A verdade é o git

- O código ativo é **a raiz do repositório**. Não existe "a versão da pasta melhorias" nem "a cópia do multi".
- Histórico e rollback vêm de `git log` / `git checkout`. **Não crie pastas de backup do projeto** — commits fazem isso.
- Trabalhe em **branch** (`t/<id>-<agente>`) ou em `git worktree` fora da pasta, nunca editando a raiz em paralelo com outro agente.
- Antes de propor qualquer mudança: `git status` limpo e testes passando no S20.

## 2. Nunca

- Nunca commite segredos: `.env`, `segredos.json`, tokens, `cofre/`, `.sessao-*`, `barbeiro-sessao.json`. O [.gitignore](.gitignore) é lei — se precisar de um arquivo novo sensível, ignore-o primeiro.
- Nunca reinicie a ponte, a estação ou o celular sem um "ok" explícito do dono. Reiniciar a estação pode pedir QR.
- Nunca apague ou mova `.sessao-whatsapp`, `backup-sessao`, `config.json`, `estado.json` ou qualquer pasta de dados.
- Nunca compartilhe um worktree com outro agente em atividade.
- Nunca "conserte" mudando dado de produção (config/estado) para fazer teste passar.

## 2b. Trabalho em paralelo

- Claude Code, Codex e DeepSeek podem atuar em qualquer parte do projeto, cada um com um ID, um branch e um worktree próprios. Dois agentes podem propor mudanças para o mesmo arquivo em seus respectivos worktrees.
- Quem integra ao master é a fila (2c). Para juntar dois trabalhos antes disso, use `node coordenador.js aplicar <id>` dentro do seu worktree. O coordenador chama o Claude Opus quando o Git encontra um conflito. A revisão fica em um worktree isolado e preserva o histórico dos dois lados.
- Se a revisão precisar do Carlos, ele pode resolver e aceitar, rejeitar ou deixar o conflito pendente para tentar o Opus quando estiver disponível. Os comandos e os caminhos são mostrados pelo coordenador.
- Antes de publicar, confira o que já está no Git e no S20. Valide as mudanças no S20.

## 2c. Pôr código no celular: só pela fila de publicação (pedido do dono, 12/12 e 14/12/2026)

Em 12/12 uma IA copiou a pasta dela por cima do que a outra tinha acabado de instalar, e a ponte ficou fora do ar. Por isso:

- **O único jeito de mudar código no S20 é um commit na fila.** O `publicador-chat.js` é o único que consome a fila: junta os commits de todos os agentes sobre o master, testa o conjunto uma vez e instala pelo `publicar.js`. Nada de `scp`, `tar`, `cat >` ou editar por ssh em `~/ponte`. Os arquivos de lá são somente leitura: "Permission denied" é de propósito. **Não use chmod para contornar.** Desde a T-0023/T-0024 ele roda **no próprio celular**, na cópia de trabalho `~/src/ponte`; rodar do notebook é o caminho antigo, que não é mais usado.
- **Ordem** (tudo no S20): trabalhe no seu branch, em worktree → testes → commit → `node fila-publicacao.js enfileirar --quem <você> --commit <branch> --titulo "o que muda, em português simples"`. **Não leve ao master você mesmo.**
- **O que o dono pediu é publicado direto** (regra dele, 14/12: "se eu pedi pode publicar direto"). O pedido já é o ok e vale para o reinício da ponte: enfileire com `--ok-do-dono "<palavras do pedido dele>"` e não pergunte de novo. Os testes continuam obrigatórios. No GitHub, o equivalente é a linha `Pedido-do-dono: <palavras dele>` no fim da mensagem de **cada** commit.
- **Sem pedido dele** (ideia sua, autocorreção, conserto que você achou sozinho, mudança além do que ele pediu): enfileire sem `--ok-do-dono`. O publicador testa e pergunta no grupo Meu ("Publico agora?").
- `--reiniciar-servicos ia,zap,vigia` continua só quando ele citou esses serviços. `node fila-publicacao.js listar` mostra a fila; `autorizar <lote> --ok-do-dono "<palavras dele>"` transmite um ok dado depois.
- Para conferir antes: `node publicar.js --quem <você> --candidato <commit completo>` (o commit precisa incluir o master). Não troca nada no celular.
- **Trava única** (`~/ponte-work/publicando.trava`): vale da junção à instalação. Quem chega depois espera.
- **Testes por commit**: o resultado fica em `~/ponte-work/testes/<hash>.json`. Commit que já passou não roda a suíte de novo na instalação.
- **Conflito**: merge normal; o que o Git não juntar vai ao Opus num worktree separado, e a solução só vale com a suíte passando. Sem solução, o master fica como estava, o trabalho vai para a branch `conflito-<data>` e o dono é avisado no WhatsApp.
- **GitHub**: commit feito direto lá entra na fila como qualquer outro. Só sai direto se todos os commits novos trazem a linha `Pedido-do-dono:`; sem ela, espera o toque dele. O espelho só acrescenta: nunca apaga nem força branch no GitHub.
- **Nunca invente nem reaproveite o texto do pedido ou do ok.** Cada publicação leva as palavras do pedido que a gerou. Reinício solto, sem publicação, ainda precisa de um ok.
- A publicação é recusada se alguém tem mudança não salva na pasta principal, se a versão no ar tem commits que a nova não tem, ou se algum teste falha. Se a versão nova não subir, volta sozinho para a anterior.
- **Nada é gravado direto em `~/ponte`**: as melhorias do grupo Meu e a autocorreção também viram commit e entram na fila (T-0044). Se mesmo assim aparecer código fora do Git, o `publicar.js` guarda numa branch `resgate-<data>` e avisa o dono. Recusou? Não force.
- Não edite a pasta principal direto. Se editou, salve no git antes de parar: mudança solta trava a publicação de todos.
- A estação de IA, o WhatsApp e o vigia só reiniciam se os serviços estiverem incluídos na autorização. No Chat, **Editar e publicar** e **Publicar edição** pedem essa autorização para a edição em andamento, e o publicador a transmite ao `publicar.js`.

### Como um commit seu chega ao celular (vale para Claude, GPT e qualquer outro)
1. Commits pequenos, um assunto cada, sobre o `master` atual do GitHub (faça `git pull` antes).
2. Cada commit (menos os de merge) termina com a linha `Pedido-do-dono: <palavras dele>`, escrita em UTF-8. Sem ela, fica esperando o ok no WhatsApp.
3. **Pasta nova de código:** o publicador só leva as pastas listadas em `publicar.js` (`vai` e a lista de `sub`). Criou pasta? Inclua lá e também em `melhorias.js` (`arquivosCodigo`), `edicoes-chat.js` e `ia-externa.js`, num commit que entre **antes** do que usa a pasta.
4. Rode `node teste.js` inteiro antes de enviar. Testes que dependem de rede, navegador ou programa que o celular não tem precisam de `skip`.
5. Envie para o `master` e confira na Árvore do painel (ou em `node fila-publicacao.js listar`) se ficou "publicada". "Falhou" mostra o motivo: conserte num commit novo.

## 3. Duas plataformas

**Testes só no S20.** Use a cópia de trabalho no S20 (`~/src/ponte` ou um worktree em `~/src/t-<id>`) para rodar a suíte e os testes pontuais. O `node publicar.js --quem <você>` roda no S20 e confere, testa e instala lá mesmo. No Windows, use `codex.cmd` para invocar o Codex CLI.

| Onde | O que roda | Regras |
|---|---|---|
| S20 (Android/Termux), **produção desde 12/12/2026** | tudo: `zap.js` + Chromium + `.sessao-whatsapp`, `ponte.js`, `vigia.js`, painel, avisos, cofre; `ia.js` + CLIs (e o transcritor) dentro do Ubuntu (proot) | sem PowerShell, sem DPAPI, sem SAPI; memória apertada; o Android pode fechar processos |
| Notebook (Windows) | **nada do projeto roda**; no máximo um clone de leitura do Git e o terminal do agente | **não subir ponte nem estação aqui**: é a mesma conta do WhatsApp e as duas brigam |

Desde 13/12/2026 o **Git vive no S20**: `~/git/ponte.git` (bare, fonte da verdade) e `~/src/ponte` (cópia de trabalho no `master`); a produção é `~/ponte`, instalada pelo `publicar.js`. O notebook só guarda um clone de leitura — se ele estiver desligado, a operação continua. `estado.json`, `config.json` e logs do notebook estão parados em 12/12/2026 às 12:43: não servem para saber a situação atual.

Todo código novo precisa funcionar nas duas: use `process.platform`, não assuma caminho nem shell. Os worktrees de agente ficam no S20 (`~/src/t-<id>`), não no notebook.
Referência do que já foi tratado: [MIGRACAO-S20.md](MIGRACAO-S20.md#3). Estrutura atual: [CONTEXTO-DEEPSEEK.md](CONTEXTO-DEEPSEEK.md), seções 16 a 20.

## 4. Fluxo de trabalho

1. **Tarefa com ID**: um arquivo `tarefas/T-0001.md` com objetivo, arquivos previstos e critério de aceite.
2. **Implemente no branch**, mexendo no menor número de arquivos possível.
3. **Rode** a suíte no S20 e, quando a mudança for visível ao dono, descreva o teste manual.
4. **Entregue**: um diff (`git diff main...HEAD`) + a saída dos testes + o que mudou de comportamento.
5. **Não aplique na raiz** sem revisão do dono. Aplicar é `git merge`/`cherry-pick` depois do ok.

## 5. Critério de pronto

- Testes passando, sem teste novo falhando por "ambiente".
- Nenhum `console.log` de depuração esquecido (use o `log` do projeto).
- Documentação atualizada quando o comportamento muda: [LEIAME.md](LEIAME.md), [CONTEXTO-DEEPSEEK.md](CONTEXTO-DEEPSEEK.md), [MIGRACAO-S20.md](MIGRACAO-S20.md).
- Se a mudança afeta um canal do WhatsApp/Slack, diga explicitamente **onde** ela aparece e **como testar**.

## 5a. Gate obrigatório de qualidade funcional e semântica (pedido do dono, 17/12/2026)

**Uma suíte verde comprova somente os contratos que ela realmente testa. Não comprova que a recomendação, o cálculo ou a informação apresentados ao dono sejam corretos com dados reais.** Não confundir publicação técnica ("No ar") com homologação funcional ("Aprovada") e não declarar uma área pronta só porque os testes passaram.

Vale para todos os agentes (Claude, DeepSeek, Codex, ChatGPT, MiMo e demais), áreas e rodadas, especialmente Casa e Dinheiro:

1. Antes de editar, ler os contratos existentes e reproduzir o problema com evidência (versão, rota, entrada, saída observada e saída esperada). Investigar a origem do dado, não apenas ajustar rótulo ou CSS. 
2. Criar caso de regressão determinístico, com fixture anonimizada do formato real, que falhe pelo motivo certo antes da correção e passe depois; incluir positivos, negativos, valores ausentes, unidade incompatível, estados anteriores, erros de fonte, limites e reconciliação. Testar integração backend → payload → interface e demais consumidores (WhatsApp, histórico, planejamento, orçamento), não só substring de código ou objeto sintético isolado.
3. Nunca enfraquecer assert, remover/ignorar teste, fazer skip por conveniência, inventar dados, modificar produção ou redefinir um resultado incorreto como esperado para liberar publicação. Mudança legítima de contrato exige justificativa explícita e regressões que preservem as garantias anteriores. A execução da suíte completa continua obrigatória no S20, pela fila; nenhum contorno ou instalação forçada.
4. **Dados reais em homologação somente leitura:** usar painel e fontes já disponíveis, sem compra real, pagamento, checkout, envio de mensagens, alteração/exclusão de dados, atualização de apps disparada sem autorização ou contorno de segurança. Testar escrita com fakes/fixtures isoladas. Não commitar dados pessoais, tokens, ids de pedidos reais, registros bancários ou dumps reais.
5. Verificar todos os fluxos/telas afetados, inclusive conteúdo de abas secundárias, expansões, filtros, paginação, links, estados vazio/preenchido/erro e a apresentação visual em desktop e mobile quando disponíveis. Conferir se cada número pode ser reconstituído a partir de seus dados, com período, unidade, origem, denominador, arredondamento e critérios iguais entre telas. Ausência ≠ zero, referência ≠ confirmação, previsão ≠ compromisso/pagamento.
6. Em Casa: validar identidade do produto antes de preço; variante, marca quando exigida, embalagem e quantidade comparáveis; kit e medida desconhecida não são oferta exata; frete desconhecido não é grátis. O preço mais baixo só pode vencer dentro de alternativas comparáveis. Excluir incompatíveis de cobertura, melhor preço, planejamento, economia e avisos; preservar histórico sem promovê-lo a preço atual. Em Dinheiro: usar período correto, conciliar sem duplicar, separar valores identificados de não comprovados e classificação pendente.
7. Critério de bloqueio de homologação: qualquer falso positivo material (ex.: chocolate sabor café anunciado como café), comparação enganosa, indicador/total irreconciliável, mês que exibe outro período sem aviso, recomendação sem evidência, perda funcional, problema crítico visual ou risco de segurança. Corrigir a causa e repetir o gate; não mascarar falha com texto. Se faltar acesso, dados ou aparelho, marcar o cenário como **não homologado/pendente** (não como aprovado), relatar a limitação e seguir apenas no escopo verificável.
8. Entrega de cada rodada: SHA/versão candidata e em produção (quando observada), arquivos/funções alterados, evidência antes/depois, novos testes e resultados reais da suíte/fatias, verificações na interface, resultados de cálculo, falhas e pendências. Acompanhar a fila até resultado verificável e só declarar "No ar" quando o painel confirmar. Um teste verde nunca substitui a revisão real; quando candidato ainda não pode ser observado em produção, distinguir aprovação técnica em pré-publicação e validação funcional pós-publicação.

A referência concreta da Casa e o roteiro de correções UX52–UX61 estão em [tarefas/T-0235-ux52-61-qualidade-real.md](tarefas/T-0235-ux52-61-qualidade-real.md). Estas regras complementam (não substituem) as seções 2c, 3, 4 e 5.

## 6. Mapa rápido

| Arquivo | Papel |
|---|---|
| [ponte.js](ponte.js) | cérebro: Slack, comandos, estado, canais |
| [zap.js](zap.js) | estação dona da sessão do WhatsApp |
| [agente.js](agente.js) | pedidos pelo grupo "Meu" (Sonnet) |
| [canais.js](canais.js) | roteador dos canais (admin x IA), decisão pura |
| [avisos.js](avisos.js) / [avisos-baileys.js](avisos-baileys.js) | número de avisos |
| [ia.js](ia.js) / [ia-externa.js](ia-externa.js) / [rascunho.js](rascunho.js) | estação de IA e CLIs (Claude/Codex) |
| [melhorias.js](melhorias.js) | pedidos de mudança com cópia de teste |
| [s20/](s20/LEIAME.md) | kit do celular |
| [teste.js](teste.js) | suíte única (`npm test`) |

## 7. Se estiver em dúvida

Pergunte antes de mexer em: sessão do WhatsApp, `estado.json`, tokens, fluxo de reinício,
qualquer coisa que apague arquivo. O dono prefere esperar um minuto a perder a sessão.
