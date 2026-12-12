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

## 3. Duas plataformas

**No Windows deste PC:** `npm` e `codex` são `.ps1` e a política de execução os bloqueia — use
`npm.cmd` / `codex.cmd`, ou direto `node --test teste.js`. Vale para qualquer comando novo.

| Onde | O que roda | Regras |
|---|---|---|
| Notebook (Windows) | `zap.js` + Chrome + `.sessao-whatsapp` + `zap-print`/`relatorio-pdf`/`tts`/`cofre` | nada que quebre o WhatsApp; a sessão é a chave da conta |
| S20 (Android/Termux) | `ponte.js` + `ia.js` + `vigia.js` + CLIs | sem Chrome, sem PowerShell, sem DPAPI, sem SAPI |

Todo código novo precisa funcionar nas duas: use `process.platform`, não assuma caminho nem shell.
Referência do que já foi tratado: [MIGRACAO-S20.md](MIGRACAO-S20.md#3).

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
