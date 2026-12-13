# AGENTS.md — contrato para qualquer agente que trabalhe neste repositório

Vale para Claude, ChatGPT/Codex, DeepSeek e qualquer agente futuro. Se você é um agente
lendo isto: estas regras vêm antes da sua tarefa.

## 1. A verdade é o git

- O código ativo é **a raiz do repositório**. Não existe "a versão da pasta melhorias" nem "a cópia do multi".
- Histórico e rollback vêm de `git log` / `git checkout`. **Não crie pastas de backup do projeto** — commits fazem isso.
- Trabalhe em **branch** (`t/<id>-<agente>`) ou em `git worktree` fora da pasta, nunca editando a raiz em paralelo com outro agente.
- Antes de propor qualquer mudança: `git status` limpo e `npm test` passando.

## 2. Nunca

- Nunca commite segredos: `.env`, `segredos.json`, tokens, `cofre/`, `.sessao-*`, `barbeiro-sessao.json`. O [.gitignore](.gitignore) é lei — se precisar de um arquivo novo sensível, ignore-o primeiro.
- Nunca reinicie a ponte, a estação ou o celular sem um "ok" explícito do dono. Reiniciar a estação pode pedir QR.
- Nunca apague ou mova `.sessao-whatsapp`, `backup-sessao`, `config.json`, `estado.json` ou qualquer pasta de dados.
- Nunca rode dois agentes no mesmo arquivo ao mesmo tempo.
- Nunca "conserte" mudando dado de produção (config/estado) para fazer teste passar.

## 2b. Divisão de responsabilidades (12/12/2026)

| Dono | Área | Onde mexe |
|---|---|---|
| **DeepSeek (infra)** | infraestrutura do projeto: processos, estações, S20/Termux/proot, deploy, sincronização git, testes, monitoramento, backups, e as funções que ninguém pegou — **mercado, busca de preços, investigação, extras** | `s20/`, `zap.js`, `ia.js`, `vigia.js`, `ia-cliente.js`, `painel.js` (parte de infra), `mercado.js`, `extras.js`, `investigar.js`, `formatos.js`, `util.js`, `teste.js` |
| **ChatGPT (UX)** | experiência do usuário: texto/funções do WhatsApp e do painel, aparência, usabilidade | `agente.js` (prompts/mensagens), `painel-web/`, textos de `LEIAME.md`, mensagens ao dono |
| **Claude (financeiro)** | finanças, agendamentos, contas da casa (energia etc.) | `financas.js`, `banco.js`, `contas.js`, `faturas.js`, `caixa.js`, `agenda.js`, `compromissos.js`, `lembretes.js`, `barbeiro.js` |

Regras de convivência:

- **Antes de editar, olhe o que o outro já mudou**: `git log --oneline -10` e, quando houver dúvida, compare com o que está rodando no S20 (fonte de produção).
- **Não edite arquivo de outra área sem avisar no commit** (`coord: <área> — motivo`).
- **Infra publica primeiro**: quando o S20 e o repositório divergirem, a infra sincroniza (branch `s20-producao`) antes de qualquer outra mudança entrar.
- **UX e financeiro pedem à infra o que precisar de processo/deploy**; a infra não muda regra de negócio deles.
- Toda mudança que afeta o usuário final passa pelos testes (`node --test teste.js`) e é descrita no commit.

## 2c. Pôr código no celular: só pelo publicar.js (pedido do dono, 12/12/2026)

Em 12/12 uma IA copiou a pasta dela por cima do que a outra tinha acabado de instalar, e a ponte ficou fora do ar. Por isso:

- **O único jeito de mudar código no S20 é `node publicar.js`.** Nada de `scp`, `tar`, `cat >` ou editar por ssh em `~/ponte`. Os arquivos de lá são somente leitura: "Permission denied" é de propósito. **Não use chmod para contornar.**
- **Ordem**: trabalhe no seu branch → testes → traga o master para o seu branch → leve ao master (`git merge --ff-only`) → `node publicar.js --quem <você>` (só confere) → peça o ok do dono → `node publicar.js --quem <você> --ok-do-dono "<palavras dele>"`.
- **Cada reinício precisa de um ok novo.** Nunca invente nem reaproveite o texto do ok.
- Ele publica o master inteiro. Recusa se alguém tem mudança não salva na pasta principal, se outra publicação está em andamento, se o celular tem código que não está no git, ou se algum teste falha. Se a versão nova não subir, volta sozinho para a anterior.
- **Recusou? Não force.** "Código que não está no git" quase sempre é uma melhoria aplicada pelo grupo Meu: traga esse arquivo para o master e publique de novo.
- Não edite a pasta principal direto. Se editou, salve no git antes de parar: mudança solta trava a publicação de todos.
- `ia.js`, `zap.js` e `vigia.js` são trocados mas não reiniciados; cada um precisa do próprio ok.

## 3. Duas plataformas

**No Windows deste PC:** `npm` e `codex` são `.ps1` e a política de execução os bloqueia — use
`npm.cmd` / `codex.cmd`, ou direto `node --test teste.js`. Vale para qualquer comando novo.

| Onde | O que roda | Regras |
|---|---|---|
| S20 (Android/Termux), **produção desde 12/12/2026** | tudo: `zap.js` + Chromium + `.sessao-whatsapp`, `ponte.js`, `vigia.js`, painel, avisos, cofre; `ia.js` + CLIs (e o transcritor) dentro do Ubuntu (proot) | sem PowerShell, sem DPAPI, sem SAPI; memória apertada; o Android pode fechar processos |
| Notebook (Windows) | só o repositório (código, git, testes) e cópias antigas dos dados | **não subir ponte nem estação aqui**: é a mesma conta do WhatsApp e as duas brigam |

O código do S20 não tem git e pode estar à frente do repositório: melhorias aplicadas pelo grupo mudam só o S20. **Antes de publicar, compare com o S20 e traga o que mudou lá** (o `publicar.js` confere e recusa se faltar). `estado.json`, `config.json` e logs do notebook estão parados em 12/12/2026 às 12:43: não servem para saber a situação atual.

Todo código novo precisa funcionar nas duas: use `process.platform`, não assuma caminho nem shell.
Referência do que já foi tratado: [MIGRACAO-S20.md](MIGRACAO-S20.md#3). Estrutura atual: [CONTEXTO-DEEPSEEK.md](CONTEXTO-DEEPSEEK.md), seções 16 a 20.

## 4. Fluxo de trabalho

1. **Tarefa com ID**: um arquivo `tarefas/T-0001.md` com objetivo, arquivos previstos e critério de aceite.
2. **Implemente no branch**, mexendo no menor número de arquivos possível.
3. **Rode** `npm test` (127+ testes) e, quando a mudança for visível ao dono, descreva o teste manual.
4. **Entregue**: um diff (`git diff main...HEAD`) + a saída dos testes + o que mudou de comportamento.
5. **Não aplique na raiz** sem revisão do dono. Aplicar é `git merge`/`cherry-pick` depois do ok.

## 5. Critério de pronto

- Testes passando, sem teste novo falhando por "ambiente".
- Nenhum `console.log` de depuração esquecido (use o `log` do projeto).
- Documentação atualizada quando o comportamento muda: [LEIAME.md](LEIAME.md), [CONTEXTO-DEEPSEEK.md](CONTEXTO-DEEPSEEK.md), [MIGRACAO-S20.md](MIGRACAO-S20.md).
- Se a mudança afeta um canal do WhatsApp/Slack, diga explicitamente **onde** ela aparece e **como testar**.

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
