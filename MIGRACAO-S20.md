# Migração para o S20 (Termux) — plano, inventário e o que muda

Para conferir a interface do painel no celular, abra Hoje, toque em Estoque da casa, filtre os itens e use Preços para voltar aos produtos acompanhados. Confira também se o atalho Contas do mês abre a lista a pagar. O painel usa os arquivos estáticos de `painel-web/`.

Na revisão T-0010, abra **Casa → Preços** e filtre por situação. Em **Melhorias → Histórico**, abra um pedido longo. Em **Robô**, confira Preferências e abra um registro em Diagnóstico. A entrega inclui `mercado.js` e `melhorias.js`, que enviam os detalhes ao painel.

Na revisão T-0011, use **Melhorias → Histórico** para procurar um pedido pelo número. No celular, abra o pedido e volte à lista para conferir se a busca e o filtro foram mantidos. O endereço do pedido deve abrir os mesmos detalhes ao ser recarregado.

Na revisão T-0012, abra **Dinheiro**, confira o valor disponível e a previsão do mês, e abra **Ver composição**. Depois abra **Contas**, **Cartões**, **Gastos** e **Banco**. Os atalhos de Hoje devem abrir a seção correspondente.

Na revisão financeira FIN01–FIN12 (17/12/2026), confira em **Dinheiro**: (1) Disponível agora = saldo em conta corrente, sem reservas; reservas e margem após compromissos separadas; (2) cartões sem crédito negativo fabricado, total explícito uma vez e diferença como valor não conciliado; (3) Próximo mês com fatura de janeiro só em janeiro, vencidas visíveis e ponte do banco com diferença explícita; (4) Contas com pagamento conciliado sem desfazer manual e integrada protegida; (5) Extrato separando caixa/competência e cobertura parcial de fatura; (6) Gastos com categorias normalizadas e totais bruto/estorno; (7) Financiamentos com todos os contratos e data de leitura; (8) telas 320–1440 claras/escuras. Homologação visual real em browser/iPhone e smoke read-only em produção ficam pendentes após a publicação.

Na revisão T-0013, confira os pedidos em **Melhorias → Em andamento** e o formulário de **Novo pedido**. Em **Robô → Diagnóstico**, abra e feche um registro. Em **Hoje**, confira a agenda por data. Em **Casa**, filtre o estoque e busque nas compras registradas.

Na revisão UX37–UX44 (17/12/2026), confira no celular em **Casa**: (1) **Estoque/Preços** — conflito de marca ou pacote alerta e não recomenda; editar marca/tamanho invalida a cotação sem apagar histórico; kit aparece como referência fora do preço exato/plano/cobertura; leitura de site antigo aparece como histórico externo sem "Preço encontrado"; (2) **Ofertas locais** — anúncio de outro produto não aparece como opção; tamanho diferente/indefinido aparece como alternativa a conferir com motivo correto; (3) **Dinheiro** — total da Casa só soma escopo doméstico comprovado, com fora do escopo e a classificar separados; (4) **Ofertas e preços** — quadro de apps mostra tentativa, último sucesso, ciclo, fila e itens compatíveis antes da grade; falha não vira "Atualizado"; (5) **Compras e entregas / Carrinho / Links** — cartões com pacote/unitário/total/frete, ações dentro do cartão, link salvo com loja/tipo, importação com quantidade a confirmar e breadcrumb **Encomendas / Pedido**; (6) layout 320–1440 em claro/escuro e foco visível. A homologação visual real em browser/iPhone e o smoke read-only em produção ficam pendentes após a publicação.

> **Documento histórico.** A migração terminou em 12/12/2026 e foi além deste plano: a estação do WhatsApp e o cofre também estão no S20, e o notebook não roda mais nada. Onde este texto disser "fica no notebook", vale o `CONTEXTO-DEEPSEEK.md`, seções 16 a 20.

Estado: **fase 0 concluída** em 12/12/2026.
Linha de base no git: commit `e2751c5` (80 arquivos de código/documentação; segredos, sessões, dados pessoais, cópias antigas e modelos ficaram fora).

---

## 1. Arquitetura alvo

```
NOTEBOOK (Windows, em casa)                 S20 (Android/Termux)
zap.js + Chrome + .sessao-whatsapp          ponte.js + ia.js + vigia.js
prints, menu, print-dia, relatorio-pdf      Slack, estado, config, CLIs
        ↑ HTTP 3994 (LAN)  ────────────────→  ZAP_URL / ZAP_TOKEN
```

- O notebook **continua ligado** (é o Chrome da conta pessoal). O S20 tira de lá a ponte, a IA e os agentes.
- Comunicação: mesma rede (IP local) ou Tailscale. A estação continua escutando em `127.0.0.1:3994`; para o S20 acessar, precisa escutar na interface da LAN (`host` configurável) e o token continua obrigatório.

## 2. Inventário do que depende de Windows

| Arquivo:linha | Dependência | O que acontece no S20 | Correção |
|---|---|---|---|
| [notificar.js](notificar.js#L17) | PowerShell + toast do Windows | falha silenciosa (erro é capturado) | no-op fora do Windows; opcional `termux-notification` |
| [tts.js](tts.js#L23) | `System.Speech` (SAPI, voz Maria) | comando `áudio:` quebra | recusar com mensagem clara (ou `espeak` no Termux) |
| [cofre.js](cofre.js#L17) | DPAPI via PowerShell (`Protect`/`Unprotect`) | cofre não abre | manter cofre no notebook **ou** migrar para `age`/`gpg` (fase futura) |
| [agentes.js](agentes.js#L28) | `Get-CimInstance`/`Get-Process` | listar/matar processos de agente quebra | `ps -eo pid,args` e `kill` no POSIX |
| [agentes.js](agentes.js#L121) | `timeout /t 1` | espera quebra | `sleep 1` |
| [rascunho.js](rascunho.js#L43) | `where claude` fixo | não acha o CLI no Linux | `which` quando `process.platform !== 'win32'` |
| [saude.js](saude.js#L81) | `robocopy` (backup da sessão) | falha | guardar com `win32` — a sessão fica no notebook |
| [relatorio-pdf.js](relatorio-pdf.js#L157) | Chrome headless | falha | relatório/print ficam na estação; no S20 recusar com clareza |
| [transcricao.js](transcricao.js#L59) | Python + venv/modelos (~900 MB) | não cabe | desligar transcrição no S20 (ou API) |
| [ponte.js](ponte.js#L2100) | chama `saude.cuidarDaSessao` | tentaria copiar sessão que não existe lá | guardar por plataforma |
| [ponte.js](ponte.js#L628), [634](ponte.js#L634), [1650](ponte.js#L1650), [2009](ponte.js#L2009) | textos/fluxo do `iniciar.bat` | mensagens erradas | trocar por "serviço"/`iniciar.sh` |
| `iniciar.bat`, `iniciar_oculto.vbs`, `parar.bat`, `ver_log.bat`, `instalar_inicializacao.bat` | Windows | não existem | criar `iniciar.sh`, `parar.sh`, `ver_log.sh` + `termux-services`/`Termux:Boot` |
| [ia-externa.js](ia-externa.js#L69), [ia-arquivos.js](ia-arquivos.js#L58) | `where`/`which` | **já tratado** | — |
| [ponte.js](ponte.js#L144), [zap.js](zap.js#L181) | win32 | **já guardado** | — |

## 3. Correções pequenas antes de migrar — **feitas em 12/12/2026**

As seis correções abaixo estão aplicadas no código (suíte: 127 testes passando). No Windows o comportamento não muda; no S20/Linux cada peça passa a recusar com mensagem clara em vez de estourar.

1. `rascunho.js`: usar `which` no POSIX.
2. `ponte.js`: só chamar `cuidarDaSessao` no Windows.
3. `notificar.js`: virar no-op fora do Windows.
4. `tts.js` e `cofre.js`: mensagem explícita de "não disponível neste servidor".
5. `agentes.js`: `ps`/`kill`/`sleep` no POSIX.
6. Mensagens que citam `iniciar.bat`/`parar.bat`: texto neutro ("o serviço religa").

Todas são pequenas e testáveis com `npm test` antes de qualquer mudança de comportamento.

## 4. O que vai para o S20 (arquivos de dados)

| Item | Por quê |
|---|---|
| código (git) | `git bundle` do commit de linha de base, sem segredos |
| `.env` | tokens do Slack |
| `config.json` | contatos autorizados e opções |
| `estado.json` | canais, histórico de processamento (evita reprocessar tudo) |
| `segredos.json` | chaves de API (DeepSeek, Google, Pluggy…) |
| `zap/token.txt` | token da estação (ou `ZAP_TOKEN` no ambiente) |
| `barbeiro-sessao.json` | cookie do Black Barber, se for usar lá |

Nada de `.sessao-whatsapp`, `backup-sessao`, `transcritor/modelos`, `node_modules` (instalar no destino).

## 5. Passos da fase 1 (quando o SSH do S20 estiver de pé)

O kit de scripts já está em [s20/](s20/LEIAME.md) (`instalar.sh`, `iniciar.sh`, `parar.sh`, `ver_log.sh`).

1. `pkg install -y openssh nodejs-lts git` (já feito pelo dono), `termux-wake-lock`.
2. Copiar o código (`scp`/`git bundle`) para `~/ponte`.
3. `npm install --omit=dev` (sem baixar Chrome: `PUPPETEER_SKIP_DOWNLOAD=1`).
4. Copiar os arquivos de dados do item 4 e ajustar `.env`:
   `ZAP_URL=http://<ip-do-notebook>:3994`, `PONTE_NAO_ABRIR=1`.
5. Criar `iniciar.sh` (ponte + ia + vigia), serviço no `termux-services` e script no `Termux:Boot`.
6. Testes de aceite:
   - `curl 127.0.0.1:3999/status` → `whatsapp: conectado`, `slack: conectado`;
   - mensagem de contato chega ao Slack e a resposta volta ao WhatsApp;
   - `status`, `agenda`, `gastos` respondem no grupo "Meu";
   - rascunho automático responde com o Claude CLI;
   - reboot do celular → serviços voltam sozinhos.

## 5b. Janela de troca (a "próxima parada")

A troca em si leva ~5 minutos de ponte parada. **Tudo o que dá para fazer antes, faça antes.**

### Antes da janela (sem parar nada)

- [ ] S20 formatado, com F-Droid, **Termux**, **Termux:Boot** e **Termux:API**; `pkg install -y openssh procps`; `passwd`; `sshd`.
- [ ] Código copiado para `~/ponte` (o notebook envia: `scp -P 8022 -r ...` ou `git bundle`), `bash s20/instalar.sh` e `chmod +x s20/*.sh`.
- [ ] Dados copiados: `.env`, `config.json`, `estado.json`, `segredos.json`, `zap/token.txt` e, se usar, `barbeiro-sessao.json`.
- [ ] `.env` do S20 ajustado (`ZAP_URL=http://<ip-do-notebook>:3994`, `ZAP_TOKEN`, `PONTE_NAO_ABRIR=1`, `VIGIA_SEM_ESTACAO=1`).
- [ ] Login dos CLIs no S20: `claude` (abre URL) e `codex login`.
- [ ] No notebook: anotar o IP (`ipconfig`) e liberar a porta **3994** no firewall para a rede local.
- [ ] Teste de rede: do S20, `curl "http://<ip-do-notebook>:3994/status?token=<token>"` (antes da troca pode dar "connection refused" porque a estação ainda escuta só em 127.0.0.1 — é esperado).

### Na janela (ponte parada)

1. No notebook: parar a ponte (`parar.bat` ou `POST 127.0.0.1:3999/parar`). A estação também para.
2. No notebook: abrir [iniciar_estacao.bat](iniciar_estacao.bat) — sobe **só a estação**, já com `ZAP_HOST=0.0.0.0`. O Chrome reabre e reconecta pela sessão salva (sem QR, em condições normais).
3. Conferir: `curl "http://127.0.0.1:3994/status?token=<token>"` → `pronto: true` e o número.
4. No S20: `bash s20/iniciar.sh` e conferir `curl 127.0.0.1:3999/status`.
5. Testes de fumaça: `status` no `#wa-controle`; mensagem de um contato chegando no Slack; resposta pelo Slack chegando no WhatsApp.

### Depois da troca (no notebook)

- **Desligar o início automático da ponte** (`instalar_inicializacao.bat` aponta para o `iniciar.bat`, que subiria uma segunda ponte e brigaria pelo Slack). Troque o atalho para o `iniciar_estacao.bat`.
- Não rode `iniciar.bat` no notebook enquanto o S20 estiver no ar: ele checa a porta 3999 **local**, que estará livre.

### Voltar atrás (rollback, ~2 minutos)

1. No S20: `bash s20/parar.sh`.
2. No notebook: feche a estação e rode `iniciar.bat` (sem `ZAP_HOST`) — a estação volta a escutar em `127.0.0.1` e a ponte sobe como antes.
3. Se a estação tiver pedido QR, escaneie ou use `codigo` no `#wa-controle` (o S20 não interfere nisso).

## 6. Riscos conhecidos

- **Android matando o Termux** mesmo com wakelock: mitigar com Termux:Boot, otimização de bateria desligada e serviço `sv`; se morrer, reabrir o Termux.
- **Codex CLI em ARM**: se não houver binário, o Claude continua e a reserva cai no DeepSeek por API.
- **Login dos CLIs**: OAuth exige uma vez o navegador (celular ou PC).
- **Bateria/calor**: celular na tomada com limite de 85%.
- **IP da LAN muda**: usar Tailscale (app no Android) para achar o S20 e o notebook.
