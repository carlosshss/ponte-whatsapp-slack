# Contexto da refatoração — número de avisos

> Documento de contexto (etapa 3 do planejamento). **Somente leitura**: nada foi implementado nesta etapa.
> Público-alvo: o agente **MiMo V2.6 Pro**, que vai implementar a refatoração sem precisar releer o
> repositório inteiro.
>
> **Versão analisada:** `master` @ `dc7a87c` (15/12/2026). Todas as referências `arquivo:linha` valem
> para essa versão. O worktree `C:\Users\Carlos Henrique\ponte-work\0007` (branch `t/0007-claude` @
> `7f0700f`, 13/12) está **714 commits atrás** — não usar como fonte. Snapshot somente-leitura usado na
> análise: `AppData\Local\Temp\opencode\master-snapshot\src`.

---

## 1. O que é o projeto

"Ponte": conecta o WhatsApp do dono ao Slack e a IAs (Claude/Codex/DeepSeek), espelhando conversas em
canais `#wa-<apelido>`, executando pedidos do grupo "Meu" e do **número de avisos**, e publicando código
no celular (S20) por uma fila de publicação.

Documentos mandantes (ler antes de mexer):

| Documento | Papel |
|---|---|
| `AGENTS.md` | contrato para qualquer agente (regras de git, segredos, testes, publicação) |
| `ARQUITETURA.md` | mapa curto: processos, portas, canais, módulos |
| `LEIAME.md` | manual do dono (§4b canais/console, §5q número de avisos, §5r painel) |
| `CONTEXTO-DEEPSEEK.md` | decisões e armadilhas do projeto (46+ seções cronológicas) |
| `IDEIAS-PENDENTES.md` | fila de ideias e pendências do dono |
| `MIGRACAO-S20.md` | o que falta para rodar no celular |

---

## 2. Arquitetura atual (master @ dc7a87c)

### 2.1 Processos e portas

| Processo | Porta | Papel | Onde roda |
|---|---|---|---|
| `zap.js` (estação) | 3994 | dono da sessão do WhatsApp principal (Chrome/estação) | S20 (produção) |
| `ponte.js` | 3999 | cérebro: canais, comandos, estado, notificações | S20 |
| `ia.js` (estação de IA) | 3993 | chamadas Claude/Codex/DeepSeek, limite de uso | S20 (proot Ubuntu) |
| `painel.js` | 3998 | painel web (senha hash, sessões, 2FA/remote) | S20 |
| `vigia.js` | 3995 | saúde, Healthchecks, religa o que caiu | S20 |
| `webhook.js` | 3996 | webhooks Pluggy (só com `PONTE_PLUGGY_WEBHOOK_SECRET`) | S20 |
| **número de avisos** | — | motor Baileys (`avisos-baileys.js`) dentro do processo `ponte.js` | S20 |

### 2.2 Fluxo do número de avisos — recebido

```
WhatsApp (2º número, WhatsApp Business)
   │  Baileys (avisos-baileys.js: criarMotorBaileys)
   ▼
avisos.js iniciarBaileys → onMensagem (avisos.js:133)
   ├─ não é o dono (ehDono, avisos.js:68) → aoDireto (ofertas de mercado)   [ponte.js:1993]
   ├─ é o dono → aoReceber(msg, responderDireto)                            [ponte.js:2052]
   └─ voto em enquete → aoVotar(opcao, id, origem, contexto)                [ponte.js:1998]
▼
ponte.js receberAviso (ponte.js:2052-2268) — decisão em camadas:
   1. autorização + armazenamento gravável            :2053-2054
   2. contato (vcard) / encaminhado                   :2056-2063
   3. "Claude primeiro" p/ anexos e tipos não-texto   :2066-2087
   4. legenda direta (nota/produto/comi/amazon)       :2089-2136
   5. áudio → transcrição → recursão como texto       :2137-2147
   6. citação de arquivo (referencia-direta)          :2154-2183
   7. comandos de controle (fila/pedido/pergunta)     :2186-2197
   8. confirmações digitadas (robo-comandos/IA)       :2198-2201
   9. Claude primeiro p/ texto livre                  :2204-2216  (menu.texto antes)
  10. rotas rápidas (consulta período/banco, agenda)  :2217-2234
  11. menu.texto (passo em andamento)                 :2235
  12. "comi ..." → bemestar                          :2236-2238
  13. compras.comando                                 :2239
  14. comandoGrupoTeste → cadeia de 22 módulos        :2241 → ponte.js:405-451
  15. pedido livre p/ IA (balcão) ou "não entendi"    :2252-2265
```

Retorno: `entregarResposta` (`avisos.js:86`) manda `resp.texto` pelo próprio canal e roda `resp.depois`
(ex.: reabrir enquete). `true` = "já respondi por conta própria".

### 2.3 Fluxo do número de avisos — enviado (notificações)

```
módulo (lembretes, banco, contas, mercado, grupos, empresas, caixa, extras, vigia…)
   ▼
avisar(texto, tipo)  →  avisos.enviar(texto, tipo, {imediato, privado, urgente})   [avisos.js:516]
   ├─ tipo desligado? → 'mudo' (+ registro)
   ├─ "não perturbe" e tipo adiável? → emEspera/filaSilencio
   ├─ imediato → entregarAgora
   └─ senão → lote do minuto (agrupa textos iguais, entrega no fim do minuto)
        ▼
      entregar (avisos.js:460)
        ├─ canal pronto → enviarPeloNumero (Baileys) → 'avisos'
        ├─ canal fora e privado → emEspera (fila cifrada, reenvio 1/5/15 min, máx 3, 24 h)
        └─ comum → fallback p/ grupo "Meu" (só conta se confirmar) → 'grupo'
        ▼
      registrarEntrega → estado.avisos.historicoEntrega (120 itens) → caixa do painel
```

Desfechos possíveis: `avisos | grupo | mudo | em espera | desconhecido | false` (`avisos.js:255-263`).

### 2.4 Roteador de canais

`canais.js`: `decidirMeu({texto, modoConsole})` → `'cadeia' | 'admin' | 'ia'`; `ehComandoAdmin` usa a
lista `ADMIN` (`canais.js:17-28`); `portaDe` normaliza rótulos (`canais.js:41-47`).
Flags no `config.json`: `meuConsole` (grupo "Meu" vira painel), `avisosOperacoes` (balcão: o que não é
comando vai para a IA), `avisosClaudePrimeiro` (Claude decide antes da cadeia).

### 2.5 Estado e dados (nunca versionados)

| Arquivo/pasta | Conteúdo | Escrita relevante para avisos |
|---|---|---|
| `estado.json` | canais, avisos, missões, melhorias, pesquisas | `estado.avisos` = `{ativo, tipos, donoLid, donoLidDe, pendentesCifrados, historicoEntrega}` (`avisos.js:30`) |
| `config.json` | contatos autorizados, flags de canal, limites | `avisosOperacoes`, `avisosClaudePrimeiro`, `meuConsole` |
| `.sessao-avisos-baileys/` | sessão Baileys + `enquetes.json` (últimas 40 enquetes) | `avisos-baileys.js` |
| `registros/AAAA-MM-DD.json` | recebidas/enviadas/erros do dia | `saude.js` |
| `historico/`, `grupos/`, `documentos-recebidos/` | mensagens e anexos guardados | `extras`, `grupos`, `documentos` |
| `relatorios/pesquisa-N-.../` | pesquisa longa (plano, notas, PDF) | `investigar.js` |
| `cofre/` | itens cifrados (DPAPI no Windows) | `cofre.js` |
| `painel-senha.json` | hash scrypt da senha do painel | `senha-painel.js` |

### 2.6 Plataformas e publicação

- **Produção = S20** (Android/Termux): tudo roda lá; sem PowerShell, sem DPAPI, memória apertada.
- **Git vive no S20** (`~/git/ponte.git`); o notebook guarda só um clone de leitura.
- **Publicação só pela fila**: `node fila-publicacao.js enfileirar --quem <você> --commit <branch>
  --titulo "..."` + `publicador-chat.js`; commit sem a linha `Pedido-do-dono:` espera o ok no WhatsApp.
- **Testes só no S20** (regra do `AGENTS.md` da versão master); `node teste.js` (suíte única).

---

## 3. Regras obrigatórias desta etapa (já respeitadas)

1. Não modificar código das funcionalidades — ✅ nenhum arquivo de código alterado.
2. Não interferir nas alterações de outros agentes — ✅ análise feita em snapshot em `Temp`, fora do repo.
3. Não trocar de branch no diretório compartilhado — ✅ `git checkout/switch` não executado.
4. Nenhum git destrutivo (`reset`, `stash`, checkout de arquivos) — ✅ só `git log/diff/archive/branch -a`.
5. Nenhum commit nesta etapa — ✅ documentos ficam **não commitados** (ver §6).
6. Nenhuma homologação em produção / nenhum envio real — ✅ nada foi enviado ao WhatsApp.
7. Nenhuma credencial ou dado pessoal nos documentos — ✅ usar só nomes de arquivo/função; nunca valores
   de `config.json`, `segredos.json`, `estado.json`, tokens ou números de telefone.
8. Buscas direcionadas — ✅ leituras pontuais + 4 explorações paralelas; sem releitura cega.
9. Diferenciar comprovado × hipótese — ✅ marcação **[comprovado]** / **[hipótese]** em todo o material.

---

## 4. Problemas comprovados (baseline desta análise)

| # | Problema | Evidência |
|---|---|---|
| P1 | Worktree de análise 714 commits atrás do `master` | `git rev-list --count HEAD..master` = 714; `master` @ `dc7a87c` (15/12) × HEAD @ `7f0700f` (13/12) |
| P2 | Suíte do worktree com 1 teste falhando | `node --test teste.js` → 244 pass / 1 fail: `teste.js:4058` "menu: toda opção de toda tela…" (`remedio > Tomei` → `perdidos = ['tomei']`) |
| P3 | Suíte do `master` com 4 falhas ao rodar no Windows | `node --test teste.js` (snapshot `dc7a87c`) → **618 testes, 608 pass, 4 fail, 507 s**. Falhas: `teste-robo-aspirador.js:200` ("robô ocupado… tentou 3 vezes"), `teste.js:5731` (coordenador/Opus), `teste.js:6800` (conflito/Opus), `teste.js:8140` (troca de senha do painel devolve 500 em vez de 200). **[comprovado no Windows]** — as 4 parecem depender de ambiente/Opus/timing: **confirmar no S20** antes de tratar como regressão (**[hipótese]**). Observação: o `AGENTS.md` do master manda rodar a suíte **no S20**. |

---

## 5. Glossário

| Termo | Significado |
|---|---|
| **ponte** | processo `ponte.js`, cérebro do sistema |
| **estação** | `zap.js`, dono da sessão do WhatsApp principal |
| **grupo "Meu"** | grupo do dono com a própria conta: painel/administrativo |
| **número de avisos / balcão** | segundo WhatsApp: avisos + operações do dia a dia |
| **cadeia** | `comandoGrupoReal` com 22 módulos em `||` |
| **Claude primeiro / balcão** | modo em que a IA decide antes da cadeia (`avisosClaudePrimeiro`) |
| **lote do minuto** | agrupamento de avisos enviados na mesma janela de 60 s |
| **fila de reenvio / em espera** | avisos privados guardados para reentregar quando o canal voltar |
| **enquete** | mensagem de toque (Poll) do WhatsApp; toque vira comando |
| **S20** | celular Android onde roda a produção |
| **fila de publicação** | caminho único para levar código ao S20 (`fila-publicacao.js`) |

---

## 6. Pendências desta etapa (para quem integrar)

- Os três documentos gerados ficam **não commitados** neste worktree
  (`ponte-work/0007/docs/*.md`), por restrição da tarefa ("não publique commits nesta etapa").
  Quem integrar deve levá-los ao `master` pelo fluxo normal (commit pequeno, sem segredos).
- O snapshot em `Temp` é descartável (não é fonte de verdade).
- Antes de implementar: `git pull` no `master` do S20 e checagem de que as linhas citadas continuam válidas.
