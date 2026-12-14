# Ponte WhatsApp â‡„ Slack â€” resumo do projeto (13/12/2026)

Documento para encaminhar. Diz o que Ã©, onde roda, como acessar, como operar e o que mudou
na migraÃ§Ã£o para o celular. O cÃ³digo e as regras completas estÃ£o no repositÃ³rio Git.

---

## 1. O que Ã©

Uma **ponte** entre o WhatsApp pessoal e o Slack, com agentes de IA:

- espelha no Slack as conversas autorizadas do WhatsApp (canal `#wa-<contato>`);
- deixa responder pelo Slack (o que comeÃ§a com `//` Ã© nota e nÃ£o sai);
- executa pedidos feitos no grupo **"Meu"** e no **nÃºmero de avisos** (agenda, empresas, finanÃ§as,
  mercado, documentos, melhorias no prÃ³prio cÃ³digo);
- mantÃ©m um **painel web** com chat para trÃªs IAs (Claude, ChatGPT/Codex, DeepSeek), cofre de senhas,
  agenda, documentos, situaÃ§Ã£o dos serviÃ§os e publicaÃ§Ã£o de ediÃ§Ãµes.

Tudo roda **24 h num celular Android** (Termux), sem computador ligado.

---

## 2. Onde roda

O servidor Ã© o **S20** â€” na verdade um **Galaxy S21+ (SM-G996B)**, Android 15, 7,2 GB de RAM,
Termux + Ubuntu (proot-distro). Ele Ã© a produÃ§Ã£o desde 12/12/2026.

| Processo | Porta | Papel |
|---|---|---|
| `ponte.js` | 3999 | cÃ©rebro: Slack, comandos, estado, canais |
| `painel.js` | 3998 | painel web (senha em `painel-senha.json`) |
| `ia.js` (dentro do Ubuntu/proot) | 3993 | estaÃ§Ã£o de IA: Claude Code, Codex CLI e DeepSeek |
| `zap.js` + Chromium | 3994 | dono da sessÃ£o do WhatsApp (WhatsApp Web headless) |
| `vigia.js` | 3995 | saÃºde dos serviÃ§os, Healthchecks, sobe o que caiu |
| `webhook.js` | 3996 | recebe eventos com token |
| `publicador-chat.js` | â€” | laÃ§o que lÃª a fila de publicaÃ§Ãµes e publica (roda na cÃ³pia com Git) |
| `s20/backup.sh` | â€” | backup diÃ¡rio (dados + retenÃ§Ã£o de 14 dias) |

**O notebook nÃ£o roda mais nada.** Ele guarda uma cÃ³pia de leitura do Git e serve de terminal.

---

## 3. Como acessar

| O quÃª | EndereÃ§o |
|---|---|
| SSH (rede de casa) | `ssh -p 8022 u0_a324@192.168.1.9` (atalho: `ssh s20`) |
| SSH (fora de casa, Tailscale) | `u0_a324@100.118.43.97`, mesma porta 8022 |
| Painel | `http://192.168.1.9:3998` (LAN) ou `http://100.118.43.97:3998` (Tailscale) |
| Git | `ssh://u0_a324@192.168.1.9:8022/data/data/com.termux/files/home/git/ponte.git` |

- **AutenticaÃ§Ã£o SSH**: por chave (`~/.ssh/ponte_s20`), sem senha. A senha do Termux foi definida
  no aparelho com `passwd` e nÃ£o Ã© guardada no projeto.
- **Painel**: protegido por senha; o hash/segredo fica em `painel-senha.json` no celular.
- **Nunca** exponha 3998/3999/8022 na internet: o acesso remoto Ã© pelo Tailscale.

---

## 4. Git â€” a fonte da verdade

- RepositÃ³rio **bare** no celular: `~/git/ponte.git` (46 branches, ~2,2 MB).
- CÃ³pia de trabalho gravÃ¡vel: `~/src/ponte` (branch `master`, Ã© dela que se publica).
- ProduÃ§Ã£o: `~/ponte` â€” **somente leitura**; quem troca a versÃ£o Ã© o `s20/aplicar.js`.
- O notebook tem um clone de leitura, sincronizado por `git bundle` (o ssh do notebook bloqueia
  git sobre ssh no ambiente do agente).

### Fluxo de uma mudanÃ§a

1. Branch prÃ³pria a partir do `master`: `t/<tarefa>-<agente>` (ex.: `t/0025-deepseek`).
2. Trabalho + testes **no S20** (`node teste.js`, hoje 267 testes, ~1 min).
3. Merge no `master` (`--ff-only`) na cÃ³pia `~/src/ponte`.
4. PublicaÃ§Ã£o com **um comando sÃ³**, no prÃ³prio celular:

```sh
cd ~/src/ponte
node publicar.js --quem deepseek                          # sÃ³ confere e testa; nÃ£o troca nada
node publicar.js --quem deepseek --ok-do-dono "publica"   # instala (with backup e rollback)
```

`publicar.js` recusa se: a pasta nÃ£o estiver no `master`, houver alteraÃ§Ã£o nÃ£o salva, outra
publicaÃ§Ã£o estiver em andamento, o celular tiver cÃ³digo que nÃ£o estÃ¡ no Git, ou os testes falharem.
Ele guarda a versÃ£o anterior, instala, confere (WhatsApp conectado, processo de pÃ© 20 s depois) e
**volta sozinho** para a versÃ£o anterior se a nova nÃ£o subir. Os reinÃ­cios de `ia`, `zap` e `vigia`
exigem autorizaÃ§Ã£o explÃ­cita (`--reiniciar-servicos`).

### PublicaÃ§Ã£o pelo painel (chat)

No painel, cada conversa com uma IA (Claude/ChatGPT/DeepSeek) pode gerar uma **ediÃ§Ã£o**: a IA mexe
numa cÃ³pia com Git prÃ³prio (`~/ponte-work/edicoes-chat/<id>/codigo`), roda os testes e salva um patch.
Ao mandar publicar, o pedido entra na fila (`~/ponte-work/publicacoes-chat/`) e o laÃ§o do publicador:

1. integra o patch num worktree de publicaÃ§Ã£o, com `coordenador.js`;
2. em conflito, tenta resolver com **Opus** e, na falta dele, com **Codex** e depois **DeepSeek**;
3. roda a suÃ­te no celular;
4. faz merge no `master` e instala com `publicar.js`.

O painel mostra o andamento (fila â†’ integrando â†’ testando â†’ publicando â†’ publicada / conflito) e o
**log do publicador** em tempo real.

---

## 5. As IAs

| IA | Como roda | Para quÃª |
|---|---|---|
| **Claude** (Claude Code, plano Pro) | dentro do Ubuntu (proot) no celular | motor principal: conversas, cÃ³digo, revisÃ£o, conflitos (Opus) |
| **ChatGPT** (Codex CLI, plano) | dentro do Ubuntu (proot) | reserva de texto, imagens, pesquisa na internet |
| **DeepSeek** (API, chave em `segredos.json`) | por rede | reserva de texto e de cÃ³digo; Ãºltima reserva da cadeia |

- **Modo "DeepSeek assume"**: comando `ia assumir` (ou `deepseek assume`) faz o DeepSeek responder
  tudo que Ã© texto; `ia voltar` devolve o comando ao Claude. Fica gravado em `estado.json` (`iaModo`).
- Fotos continuam indo pelo ChatGPT (o DeepSeek nÃ£o vÃª imagem); pesquisa na internet segue no Claude.
- Limite do plano do Claude Ã© detectado e avisado; reserva e custos aparecem em `ia status` / `uso`.

---

## 6. Canais e o que o sistema faz

| Canal | Regra |
|---|---|
| Grupo **"Meu"** | comandos de admin + pedidos livres para a IA (console) |
| **NÃºmero de avisos** | balcÃ£o de comandos (agenda, empresas, finanÃ§as, mercado) e IA |
| **Slack** | `#wa-<contato>` espelha a conversa; `#wa-controle` aprova sessÃ£o (`novo`, `codigo`, `aplicar N`) |

Comandos Ãºteis (WhatsApp/Slack): `status`, `ia status`, `ia assumir`, `ia voltar`, `uso`, `agenda`,
`melhorias`, `opÃ§Ãµes`, `pausa <contato>`, `reinicia` (pede confirmaÃ§Ã£o).

---

## 7. Dados e segredos (nunca versionados)

| Item | O que Ã© |
|---|---|
| `config.json` | contatos autorizados, canais, opÃ§Ãµes |
| `estado.json` | canais criados, o que jÃ¡ foi espelhado, melhorias, modo da IA |
| `segredos.json` | tokens do Slack e chaves de API |
| `.sessao-whatsapp/`, `backup-sessao/` | sessÃ£o da conta pessoal (Ã© a chave da conta: **nÃ£o perder**) |
| `cofre/` | senhas/documentos cifrados (AES-256-GCM; chave em `~/.ponte-chave/cofre.key`) |
| `agenda.json`, `documentos.json`, `aprendizado.json` | dados de trabalho |
| `painel-senha.json` | segredo do painel |
| `VERSAO.json` | commit instalado, quem publicou, autorizaÃ§Ã£o usada, backup guardado |
| `s20/logs/` | logs dos processos, backup e publicador |

**Backup**: diÃ¡rio (`s20/backup.sh`), em `backup-dados/AAAA-MM-DD/` + `.tar.gz`, retenÃ§Ã£o de 14 dias;
a sessÃ£o do WhatsApp Ã© copiada aos domingos (2 cÃ³pias). RestauraÃ§Ã£o passo a passo em `s20/LEIAME.md`.

---

## 8. OperaÃ§Ã£o (comandos prontos)

```sh
# no celular (Termux)
cd ~/ponte
bash s20/iniciar.sh          # sobe IA, vigia, ponte, publicador e o backup diÃ¡rio
bash s20/parar.sh            # para tudo (nÃ£o mexe na estaÃ§Ã£o do WhatsApp)
bash s20/ver_log.sh          # Ãºltimas linhas dos logs
curl -s 127.0.0.1:3999/status # situaÃ§Ã£o da ponte (WhatsApp, Slack, contatos)

# git e publicaÃ§Ã£o (na cÃ³pia de trabalho)
cd ~/src/ponte
git log --oneline -10
node publicar.js --quem <agente>                       # conferir
node publicar.js --quem <agente> --ok-do-dono "palavras do dono"

# fila de publicaÃ§Ãµes do chat
cd ~/ponte && node publicacoes-chat.js fila
```

---

## 9. Regras de ouro

1. **A verdade Ã© o Git.** Nada de pastas de backup do projeto; rollback Ã© `git`.
2. **Segredo nunca entra no Git** (`.env`, `segredos.json`, tokens, `cofre/`, sessÃµes).
3. **CÃ³digo no celular sÃ³ pelo `publicar.js`.** Nada de `scp`/`ssh` escrevendo em `~/ponte`.
4. **Testes sÃ³ no S20** (Ã© o ambiente de produÃ§Ã£o).
5. **Reiniciar serviÃ§o sÃ³ com autorizaÃ§Ã£o** do dono, com as palavras dele.
6. Nunca apague `~/ponte/.sessao-whatsapp`, `backup-sessao/`, `config.json`, `estado.json`.
7. NÃ£o rode a ponte no notebook: Ã© a mesma conta do WhatsApp e as duas brigam.

---

## 10. O que mudou em 13/12/2026 (migraÃ§Ã£o para o celular)

| Tarefa | O que fez |
|---|---|
| T-0023 | Git no S20 (`~/git/ponte.git` + `~/src/ponte`); `publicar.js` passou a rodar **no celular**, sem ssh |
| T-0024 | LaÃ§o do publicador rodando no S20, lendo a fila local; sobe no `s20/iniciar.sh`, para no `parar.sh` |
| T-0025 | Conflitos resolvidos no celular pelo Opus (estaÃ§Ã£o local) e, na falta dele, Codex â†’ DeepSeek |
| T-0026 | Painel mostra o **log do publicador** junto do andamento da publicaÃ§Ã£o |
| T-0027 | A cadeia de conflito vale em qualquer mÃ¡quina (nÃ£o sÃ³ no celular) |

Resultado: **dependÃªncia zero do notebook**. PublicaÃ§Ã£o, testes, Git, IAs e painel vivem no S20.
O ciclo completo (IA edita â†’ fila â†’ publicador â†’ branch â†’ testes â†’ master â†’ produÃ§Ã£o) foi validado
de ponta a ponta no prÃ³prio celular.

---

## 11. Riscos e limitaÃ§Ãµes

- **MemÃ³ria**: 7,2 GB, com Chromium + ponte + IA girando em ~5,3 GB. Rodar muitas coisas ao mesmo
  tempo pode fazer o Android matar processos.
- **Um celular sÃ³**: se o aparelho desligar, tudo para (o Termux:Boot sobe de novo em ~4 min).
- **Bateria**: fica no carregador; limite de carga em 80 % recomendado.
- **SessÃ£o do WhatsApp**: Ã© o ativo mais frÃ¡gil. Se pedir QR, alguÃ©m com o celular da conta precisa
  ler. Backups semanais existem para isso.
- **PublicaÃ§Ã£o reinicia a ponte** por alguns segundos (o WhatsApp reconecta sozinho, sem QR).

---

## 12. Para se aprofundar (no repositÃ³rio)

| Arquivo | ConteÃºdo |
|---|---|
| `AGENTS.md` | regras para qualquer agente (Git, segredos, testes, entrega) |
| `LEIAME.md` | manual do dono: instalaÃ§Ã£o, comandos, problemas |
| `ARQUITETURA.md` | mapa curto dos processos e fluxos |
| `CONTEXTO-DEEPSEEK.md` | decisÃµes e armadilhas do projeto (histÃ³rico) |
| `MIGRACAO-S20.md` | como foi a migraÃ§Ã£o para o celular |
| `s20/LEIAME.md` | kit do celular, backup e restauraÃ§Ã£o |
| `tarefas/T-XXXX.md` | cada tarefa com objetivo e critÃ©rio de aceite |

---

## 13. Se algo cair (roteiro rÃ¡pido)

1. `ssh s20` e rode `bash ~/ponte/s20/ver_log.sh` para ver o que parou.
2. `bash ~/ponte/s20/iniciar.sh` sobe o que estiver faltando (nÃ£o duplica o que jÃ¡ roda).
3. Se o WhatsApp pedir QR: `#wa-controle` no Slack â†’ `novo` e depois `codigo`.
4. Se uma publicaÃ§Ã£o falhar, o `publicar.js` jÃ¡ volta para a versÃ£o anterior; `VERSAO.json` diz
   qual estÃ¡ no ar e onde estÃ¡ o backup (`~/ponte-backup/antes-<commit>-<hora>`).
5. RestauraÃ§Ã£o completa de dados/sessÃ£o: `s20/LEIAME.md`, seÃ§Ã£o de backup.
