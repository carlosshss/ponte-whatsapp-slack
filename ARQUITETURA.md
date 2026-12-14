# Arquitetura (mapa curto)

Uma frase: **a ponte espelha conversas autorizadas do WhatsApp em canais do Slack, deixa você
(ou o Claude) responder por lá, e executa pedidos feitos no grupo "Meu" e no número de avisos.**
Desde 12/12/2026 roda inteira num **celular Android (o S20)**, sem computador ligado.

```
S20 (Termux + Ubuntu/proot)                                    Slack
  zap.js + Chromium ──3994──┐                              #wa-<contato>
                            │                                   ▲
  ponte.js ──── 3999 ───────┴────── socket mode ────────────────┘
    │  └── 3993 ──→ ia.js (proot) ──→ Claude Code, Codex CLI, DeepSeek (API)
    ├── painel.js 3998  (chat das 3 IAs, publicações, cofre, agenda, documentos)
    ├── vigia.js 3995   webhook.js 3996
    └── publicador-chat.js  (fila única → Git → testes → publicar.js)

  Git: ~/git/ponte.git (bare, fonte da verdade)  +  ~/src/ponte (cópia de trabalho, master)
  Produção: ~/ponte (somente leitura; só o s20/aplicar.js troca)
```

## Processos e portas

| Processo | Porta | Papel |
|---|---|---|
| `zap.js` (estação) | 3994 | dona da sessão do WhatsApp; Chromium headless; prints; menus |
| `ponte.js` | 3999 | cérebro: Slack, comandos, estado, canais |
| `ia.js` (estação de IA) | 3993 | chamadas ao Claude/Codex/DeepSeek, limite de uso, modo "DeepSeek assume" |
| `painel.js` | 3998 | painel web (senha em `painel-senha.json`) |
| `vigia.js` | 3995 | saúde, Healthchecks, sobe o que caiu |
| `webhook.js` | 3996 | recebe eventos (Pluggy) com token |
| `publicador-chat.js` | — | publicador único: consome a fila em lotes, junta, testa e publica no próprio celular |
| `s20/backup.sh` | — | backup diário dos dados e da sessão |

O notebook não roda nada: guarda só um clone de leitura do Git.

## Dados (nunca versionados)

| Arquivo/pasta | O que é |
|---|---|
| `.env`, `segredos.json` | tokens do Slack e chaves de API |
| `config.json` | contatos autorizados, nomes de canais, opções |
| `estado.json` | canais do Slack, o que já foi espelhado, missões, melhorias, modo da IA |
| `.sessao-whatsapp/`, `backup-sessao/` | sessão da conta pessoal (é a chave da conta) |
| `zap/token.txt`, `ia/token.txt` | tokens dos servidores internos |
| `cofre/` | senhas/documentos cifrados (AES-256-GCM; chave em `~/.ponte-chave/cofre.key`) |
| `registros/`, `historico/`, `grupos/`, `prints/`, `documentos-recebidos/` | histórico e saídas |
| `VERSAO.json` | commit no ar, quem publicou, autorização, backup guardado |

## Canais

| Canal | Regra |
|---|---|
| **Grupo "Meu"** | painel: admin determinístico + IA livre. Com `"meuConsole": true`, só comandos de admin passam pela cadeia; o resto vai para a IA, que vê o status da ponte. |
| **Número de avisos** | balcão: cadeia de comandos inteira (agenda, empresas, finanças, mercado...). Com `"avisosOperacoes": true`, o que não for comando vai para a IA e é respondido no próprio número. |
| **Slack** | espelho das conversas (`#wa-<apelido>`) e aprovação (`#wa-controle`: `novo`, `codigo`, `rascunho`, `aplicar N`...). |

## Fluxos principais

1. **Contato → Slack**: `zap.js` emite `mensagem` → `ponte` formata → `#wa-<apelido>` (+ mídia até 20 MB).
2. **Slack → contato**: mensagem no canal → `ponte` envia pela estação (`POST /enviar`); `//` é nota e não sai.
3. **Pedido no "Meu"**: mensagem → admin? cadeia : IA (`agente.js`) → ações (`conversar`, `pesquisar`, `melhorar`...) → resultado volta no grupo.
4. **Edição pelo chat do painel**: IA escolhida (Claude/ChatGPT/DeepSeek) → cópia com Git próprio → testes → patch → fila → `publicador-chat.js` integra no `master`, roda a suíte e chama `publicar.js`. Agentes, GitHub, melhorias e autocorreção entram pela mesma porta: um commit em `fila-publicacao.js`.
5. **Conflito**: o publicador (e o `coordenador.js`) tenta o **Opus**; sem ele, **Codex** e depois **DeepSeek**; se ninguém resolver, o master fica intacto, o trabalho vai para `conflito-<data>` e o dono é avisado (edição do Chat: ele decide no painel).
6. **Avisos**: mensagem do dono → cadeia → (se `avisosOperacoes`) IA no próprio número.

## Módulos que importam

| Arquivo | Papel |
|---|---|
| [ponte.js](ponte.js) | orquestra tudo; comandos do grupo; servidor 3999 |
| [agente.js](agente.js) | decisão dos pedidos (JSON de ações) e execução |
| [canais.js](canais.js) | roteador admin x IA |
| [melhorias.js](melhorias.js) | ciclo de mudança com cópia de teste |
| [publicar.js](publicar.js) / [s20/aplicar.js](s20/aplicar.js) | publicar e instalar com trava, backup, teste antes e volta atrás |
| [fila-publicacao.js](fila-publicacao.js) | fila única, trava, resultado dos testes por commit, lote que espera o ok |
| [publicador-chat.js](publicador-chat.js) / [publicacoes-chat.js](publicacoes-chat.js) | o laço que executa a fila / pedidos vindos do chat do painel |
| [edicoes-chat.js](edicoes-chat.js) | edição de código pelas três IAs, em cópia com Git |
| [chats.js](chats.js) / [conflitos-git.js](conflitos-git.js) | conversas das IAs e resolução de conflito (Opus → Codex → DeepSeek) |
| [avisos.js](avisos.js) / [avisos-baileys.js](avisos-baileys.js) | número de avisos (Baileys é o motor padrão) |
| [zap.js](zap.js) / [zap-cliente.js](zap-cliente.js) / [whatsapp-estacao.js](whatsapp-estacao.js) | estação e seu cliente |
| [medidor-aparelho.js](medidor-aparelho.js) | medidas do S20: núcleos, memória, bateria, 24 h e avisos (aba Robô → Diagnóstico) |
| [ia.js](ia.js) / [ia-externa.js](ia-externa.js) / [rascunho.js](rascunho.js) | modelos: Claude (plano), Codex (plano), DeepSeek (API) |

## Documentos que mandam

- [AGENTS.md](AGENTS.md) — regras para qualquer agente (git, segredos, testes, entrega).
- [LEIAME.md](LEIAME.md) — manual do dono (instalação, comandos, problemas).
- [RESUMO-PROJETO.md](RESUMO-PROJETO.md) — visão para encaminhar (acesso, operação, riscos).
- [CONTEXTO-DEEPSEEK.md](CONTEXTO-DEEPSEEK.md) — decisões e armadilhas do projeto.
- [MIGRACAO-S20.md](MIGRACAO-S20.md) — como foi a migração para o celular.
- [s20/LEIAME.md](s20/LEIAME.md) — kit do celular, backup e restauração.
## Módulos da P2 (14/12/2026)

| Arquivo | Papel |
|---|---|
| [limitador.js](limitador.js) | limite de tarefas pesadas por pool (IA, leitura, pesquisa, navegador) com prioridade e cancelamento |
| [redigir.js](redigir.js) | tira segredos e identificadores do log |
| [armazem-json.js](armazem-json.js) | JSON pequeno com gravação atômica, cópia válida e preservação do arquivo ruim |
| [marketplaces/](marketplaces/) | lojas pelo navegador: `lojas.js` (hosts, bloqueios), `extrair.js` (JSON-LD), `sessao.js` (cookies cifrados), `navegador.js` (conector), `login.js` (login único) |
| [compras-normalizacao.js](compras-normalizacao.js) / [compras-comparacao.js](compras-comparacao.js) | identificador, GTIN, unidade, custo efetivo, cupons |
| [compras-transacao.js](compras-transacao.js) | estados da compra, autorização de uso único, revalidação (sem execução financeira ligada) |
| [alertas-proativos.js](alertas-proativos.js) | sugestões com motivo, dados e ação (opção `alertasProativos`) |
