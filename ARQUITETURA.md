# Arquitetura (mapa curto)

Uma frase: **a ponte espelha conversas autorizadas do WhatsApp em canais do Slack, deixa você
(ou o Claude) responder por lá, e executa pedidos feitos no grupo "Meu" e no número de avisos.**

```
WhatsApp (conta pessoal)                 PC (Windows)                      Slack
        │                                    │                              │
   Chrome + zap.js  ←── HTTP 3994 ───→  ponte.js  ←── socket mode ───→  #wa-<contato>
   (sessão, prints, menus)               │       └── HTTP 3993 ──→ ia.js      #wa-controle
                                         │                          │        (aprovações)
                                    estado/config              Claude Code / Codex CLI
                                              │                (ou DeepSeek por API)
                                         vigia.js (saúde, Healthchecks, sobe o que caiu)
```

## Processos e portas

| Processo | Porta | Papel | Onde pode rodar |
|---|---|---|---|
| `zap.js` (estação) | 3994 | dono da sessão do WhatsApp; Chrome; prints; menus | **só no notebook** (tem a conta pessoal) |
| `ponte.js` | 3999 | cérebro: Slack, comandos, estado, canais | notebook ou S20 |
| `ia.js` (estação de IA) | 3993 | chamadas ao Claude/Codex/DeepSeek, limite de uso | notebook ou S20 |
| `painel.js` | 3998 | painel web (senha em `painel-senha.json`) | onde a ponte roda |
| `vigia.js` | 3995 | saúde, Healthchecks, religa estação/IA | onde a ponte roda |
| `webhook.js` | 3996 | recebe eventos (Pluggy) com token | onde a ponte roda |

## Dados (nunca versionados)

| Arquivo/pasta | O que é |
|---|---|
| `.env`, `segredos.json` | tokens do Slack e chaves de API |
| `config.json` | contatos autorizados, nomes de canais, opções |
| `estado.json` | canais do Slack, o que já foi espelhado, missões, melhorias |
| `.sessao-whatsapp/`, `backup-sessao/` | sessão da conta pessoal (é a chave da conta) |
| `zap/token.txt`, `ia/token.txt` | tokens dos servidores internos |
| `cofre/` | senhas/documentos criptografados com DPAPI (só Windows) |
| `registros/`, `historico/`, `grupos/`, `prints/`, `documentos-recebidos/` | histórico e saídas |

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
4. **Melhoria**: IA propõe → dono confirma → `melhorias.js` monta a cópia de teste, roda os testes, aplica → dono manda `reinicia`.
5. **Avisos**: mensagem do dono → cadeia → (se `avisosOperacoes`) IA no próprio número.

## Módulos que importam

| Arquivo | Papel |
|---|---|
| [ponte.js](ponte.js) | orquestra tudo; comandos do grupo; servidor 3999 |
| [agente.js](agente.js) | decisão dos pedidos (JSON de ações) e execução |
| [canais.js](canais.js) | roteador admin x IA |
| [melhorias.js](melhorias.js) | ciclo de mudança com cópia de teste |
| [avisos.js](avisos.js) / [avisos-baileys.js](avisos-baileys.js) | número de avisos (Baileys é o motor padrão) |
| [zap.js](zap.js) / [zap-cliente.js](zap-cliente.js) / [whatsapp-estacao.js](whatsapp-estacao.js) | estação e seu cliente |
| [ia.js](ia.js) / [ia-externa.js](ia-externa.js) / [rascunho.js](rascunho.js) | modelos: Claude (plano), Codex (plano), DeepSeek (API) |

## Documentos que mandam

- [AGENTS.md](AGENTS.md) — regras para qualquer agente (git, segredos, testes, entrega).
- [LEIAME.md](LEIAME.md) — manual do dono (instalação, comandos, problemas).
- [CONTEXTO-DEEPSEEK.md](CONTEXTO-DEEPSEEK.md) — decisões e armadilhas do projeto.
- [MIGRACAO-S20.md](MIGRACAO-S20.md) — o que falta para a ponte rodar no celular.
