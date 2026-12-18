# Orquestração multiagente do OpenCode no S20

18 de dezembro de 2026 · Ubuntu ARM64 em PRoot · Termux

**Modo gratuito ativo.** A API do OpenCode 1.19.6 respondeu na porta 4096. Uma tarefa real passou por planejamento, delegação nativa, leitura de um arquivo de laboratório e revisão independente. O custo registrado nos testes desta implantação foi **US$ 0**. A liberação de gastos continua pendente de autorização.

## Funcionamento

O servidor existente atende em `http://192.168.1.10:4096` na sessão nativa `opencode-lan`. O processo OpenCode observado ao concluir tinha PID 28980. O roteador Python, PID 29041, é filho dele, atende apenas em loopback e exige autenticação interna. O plugin injeta essa autenticação no servidor. A configuração do provedor local contém um marcador sem valor secreto. A senha da interface permaneceu inalterada. Use HTTP apenas em uma LAN confiável.

A seleção padrão é `hybrid/auto` com o agente Build. O classificador local considera risco e termos do pedido. O tamanho isolado não aumenta o nível. Plan, títulos e outras tarefas auxiliares permanecem em caminhos gratuitos. A lista de provedores ativos foi restringida durante a validação. Os cadastros e credenciais anteriores foram mantidos.

| Nível | Planejamento | Execução |
|---|---|---|
| Simples | Direto, sem gerente | Gemma Free, Free Router ou GLM Free |
| Intermediário | Gratuito. Terra é candidato em integrações ou planejamento avançado autorizado | GLM Free, Gemma Free, Free Router. Flash ou GPT-OSS se permitidos |
| Complexo | Sol ou Sonnet se autorizados. Alternativa gratuita | Mesma sequência econômica |
| Crítico | Interrompe para aprovação individual com identificador, modelo, validade e orçamento. Opus ou Astra apenas com permissão explícita | Executor gratuito sob o controle da tarefa |

Um gerente por vez recebe o pedido limitado e instruções de planejamento. Ele não recebe ferramentas. O controlador valida tipos, chaves, limites, caminhos relativos, dependências anteriores e nome do executor no JSON. Ignora o orçamento sugerido para fins de autorização. Até quatro subtarefas seguem em sequência. A ferramenta nativa `task` abre uma sessão filha para o agente `executor`, com a subtarefa, critérios, resultados resumidos de dependências e eventual correção.

O executor consulta o projeto e usa ferramentas permitidas. Comandos sensíveis podem pedir confirmação. O plugin controla concorrência de mutações, bloqueia algumas operações de publicação e reduz saídas extensas. A revisão gratuita usa critérios de aceite, resumo e evidência curta de ferramentas. O retorno de um comando com erro impede aprovação automática. Uma rejeição pode gerar correção limitada. Uma resposta inválida do revisor deixa o resultado pendente. A segunda rejeição pode solicitar orientação paga dentro da política.

## Catálogo e custos

Identificadores da [API do OpenRouter](https://openrouter.ai/api/v1/models) consultados na implantação. Todos os 13 estavam presentes e declaravam suporte a ferramentas. Para seleção direta no OpenCode, acrescente o prefixo de provedor `openrouter/`. Preços em dólares por milhão de tokens, sem descontos de cache. O catálogo pode mudar.

| Modelo OpenRouter | Entrada | Saída |
|---|---:|---:|
| openrouter/free | 0 | 0 |
| z-ai/glm-5.3:free | 0 | 0 |
| google/gemma-4-31b-it:free | 0 | 0 |
| openai/gpt-6-luna | 0,10 | 0,50 |
| openai/gpt-6.1-terra | 1 | 5 |
| openai/gpt-6.2-sol | 2 | 10 |
| openai/gpt-6.3-astra | 8 | 40 |
| anthropic/claude-sonnet-5.5 | 2 | 10 |
| anthropic/claude-opus-5.5 | 4 | 20 |
| openai/gpt-oss-120b | 0,09 | 0,36 |
| openai/gpt-oss-20b | 0,03 | 0,13 |
| deepseek/deepseek-v4-flash | 0,09 | 0,18 |
| deepseek/deepseek-v4.1-flash | 0,05 | 0,48 |

GPT-OSS-20B é uma alternativa barata para tarefas curtas. V4.1 Flash custa menos na entrada e mais na saída do que V4 Flash. Para geração extensa, V4 Flash tem vantagem de preço na saída. Luna, GPT-OSS-20B e V4.1 foram catalogados sem ativação automática nesta árvore.

## Política financeira

- Orçamento local inicial informado de US$ 10. O saldo da conta não foi verificado. Limite diário de US$ 0,50 em UTC. Simples US$ 0, intermediária US$ 0,05, complexa US$ 0,15. Crítica bloqueada sem aprovação específica.
- `enabled=false` e `emergency=true`. Comandos de chat não liberam cobrança. Não houve recarga ou mudança financeira no OpenRouter.
- SQLite usa transação imediata antes de reservar gastos. A política considera reservas concorrentes, custos confirmados e valores incertos. Reservas sem custo confirmado ficam retidas. Máximo de duas escaladas pagas e duas correções por tarefa.
- Catálogo com validade de 30 minutos. Para pedidos pagos elegíveis, a previsão usa tamanho serializado, margem para instruções, tarifa de cache, saída limitada e margem adicional. Bloqueia itens sem preço reconhecido, modalidades não suportadas e faixas de contexto incertas. Impõe filtros de preço ao provedor. A estimativa local não é garantia contratual de cobrança. Antes de liberar gastos, validar a contagem e o tratamento de raciocínio e taxas de cada endpoint. Enquanto houver incerteza, manter o bloqueio.
- Gerente com resposta de até 2.000 tokens e recorte conservador em bytes para meta de 15.000 tokens de contexto. Compactação automática e prune ativos. Sem cobrança para escolher o modelo.
- HTTP 429, erros temporários e timeout antes de iniciar a saída permitem alternativa com espera crescente limitada. Erros de autenticação, configuração e modelo inexistente interrompem o caminho. Não há repetição automática após começar a transmitir conteúdo.

## Operação e auditoria

Na interface, selecione Build e o modelo de orquestração. Os modos são por sessão e retornam ao gratuito quando o roteador reinicia.

| Comando | Função |
|---|---|
| `/free` | Somente gratuitos |
| `/eco` | Gratuitos primeiro e execução econômica sujeita aos controles |
| `/auto` | Classificação e planejamento segundo o nível |
| `/premium` | Planejamento avançado condicionado a autorização |
| `/financeiro` | Gasto confirmado e valores comprometidos |
| `/roteamento` | Prioridades e catálogo |
| `/diagnostico` | Roteador, catálogo e integridade básica da base |

No Termux, use `opencode-costs --follow` para acompanhar os eventos e `opencode-costs` para o resumo recente. Permanecem disponíveis `opencode-start`, `opencode-stop`, `opencode-restart`, `opencode-status`, `opencode-logs` e `opencode-backup`. O registro por tarefa contém hora UTC, identificador opaco, nível, etapa, modelo solicitado e efetivo, tentativa, motivo, resultado, tokens, previsão, custo e duração. Não grava prompts, arquivos ou credenciais. O histórico normal do OpenCode continua separado.

## Evidências

Laboratório isolado em `/root/.local/state/oc-lab`. A API da instância definitiva confirmou o diretório. Os sete comandos responderam. O teste de autenticação e permissões como tarefa crítica parou antes da execução.

Tarefa intermediária `f140d416d66b75e05f5c`, entre 14h31min32s e 14h32min25s UTC.

| Etapa | Resultado | Entrada | Saída |
|---|---|---:|---:|
| Gerente GLM-5.3 Free | Plano aceito e uma delegação | 264 | 1.167 |
| Executor GLM-5.3 Free | Chamou read | 8.196 | 859 |
| Executor GLM-5.3 Free | Entregou o valor CHECK-729 | 9.106 | 558 |
| Revisão Gemma Free | HTTP 429, sem uso informado | — | — |
| Revisão GLM-5.3 Free | Conferiu a evidência e aprovou | 575 | 714 |
| Total informado | US$ 0 | 18.141 | 3.298 |

Nas rodadas anteriores, uma revisão truncada ficou pendente. Um parâmetro incompatível produziu HTTP 400 sem escalada paga. Outra revisão rejeitou a falta de evidência e provocou nova delegação. A versão final fornece trecho curto ou hash na revisão e distingue ferramenta sem código de saída de falha confirmada.

27 verificações locais passaram em base descartável, incluindo planejamento pago simulado, JSON inválido, delegação de correções, 429, timeout, concorrência, bloqueio premium, custo incerto, teto diário, teto total, limites de passos e reinício de processo. Não houve chamada paga real. A suíte da Ponte no S20 em processo único executou 1.224 testes, com 1.219 aprovados, cinco pulados e nenhuma falha.

A verificação do banco preservou os identificadores das 28 sessões, 2.085 mensagens e 8.425 partes preexistentes. A senha, as credenciais e AGENTS.md global coincidiram byte a byte com o backup. O contador histórico de erros de modelo permaneceu em 13.

Amostra de seis segundos após a execução: OpenCode 505,29 MiB RSS e 1,67% de um núcleo, roteador 30,76 MiB e 0% na amostra. O roteador anterior ocupava 5,11 MiB na coleta inicial. A diferença observada foi de cerca de 25,65 MiB no roteador, com cargas distintas.

## Arquivos e recuperação

Em `/root/.config/opencode/`, foram atualizados `opencode.json`, `plugins/hybrid.js`, `hybrid/router.py`, `hybrid/costs.py` e `hybrid/tests.py`. A implementação adicionou `hybrid/budget.py`, `engine.py`, `controller.py`, `policy.json`, `catalog.json` e `tasks.sqlite` dentro de hybrid. O comando nativo `opencode-costs` passou a encaminhar argumentos. O inicializador e a sessão tmux mantêm os nomes originais.

Backup protegido anterior à mudança em `/root/backups-opencode/20261218-112244/`. Foram validados os hashes dos dados, projetos, snapshot SQLite e cópia específica `pre.tar`. Para reverter, execute `opencode-backup` e `opencode-stop` no Termux. Em seguida, no Ubuntu, execute o bloco abaixo.

```bash
set -e
B=/root/backups-opencode/20261218-112244
C=/root/.config/opencode
(cd "$B" && sha256sum -c pre.sha256)
mv "$C/hybrid" "$C/hybrid-guardado-$(date +%s)"
tar -xf "$B/pre.tar" -C "$C" hybrid plugins/hybrid.js opencode.json serve-lan.sh
install -m 700 "$B/opencode-costs" /data/data/com.termux/files/usr/bin/opencode-costs
```

O roteador anterior permitia gastos sem teto diário. Só reinicie essa versão com autorização financeira ou depois de bloquear sua rota paga. A reversão acima não substitui bancos de conversa nem projetos.

## Limites da validação

O ensaio real cobre leitura, streaming, delegação, fallback e revisão pela API web. Não comprova edição, compilação, lint ou publicação autônoma pelos modelos. Essas ações dependem das ferramentas, permissões e regras locais. Não houve reboot físico do Android nem teste no navegador Windows. O plano é reutilizado durante a tarefa em memória. Após reinício, não se retoma automaticamente uma edição interrompida. A classificação por regras pode errar. O bloqueio de concorrência e a detecção de comandos repetidos cobrem ferramentas instrumentadas, sem isolamento completo entre processos do mesmo usuário. O orçamento local só contabiliza o que passa pelo roteador desta implantação.
