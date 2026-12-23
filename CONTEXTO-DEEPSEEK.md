# Contexto para continuar o projeto (entregue ao DeepSeek)

Leia este arquivo inteiro antes de mexer em qualquer coisa. Ele resume o projeto, as regras do dono e o estado do trabalho em 11/12/2026, quando o limite de uso do Claude estava acabando. Detalhes de configuração estão no `LEIAME.md` (seções 5q, 5r e 5s).

## 1. O que é
A **ponte WhatsApp ⇄ Slack** ("Claude Duet"): um programa Node 24 (Windows 10, notebook Dell Latitude E5430, 8 GB de RAM) na pasta `Downloads\Nova pasta\ponte-whatsapp-slack`.
- O dono é **Carlos Henrique** (Rio do Sul, SC, fala português). O número principal de WhatsApp é do pai dele, Júlio César da Silva; Carlos administra com autorização.
- A ponte espelha conversas do WhatsApp no Slack, rascunha respostas com o Claude Code local e tem um **agente** que recebe pedidos do dono no grupo de WhatsApp **"Meu"** (e no canal Slack #wa-controle).
- Bibliotecas: `whatsapp-web.js` 1.34.8 (número principal, usa Chrome), `@whiskeysockets/baileys` 7.2.0 (número de avisos), Slack Bolt.
- IA: Claude Code local via `perguntarAoClaude(exe, modelo, entrada, sistema, opcoes)` em `rascunho.js`. Haiku classifica e faz tarefas de fundo, Sonnet rascunha/lê notas/implementa, Opus só em caso difícil. Fallback de texto: ChatGPT (plano, via Codex CLI) → DeepSeek.

## 2. Regras do dono (valem sempre)
- **Nunca enviar nada a contatos reais em testes.** Mensagens de teste só no grupo "Meu".
- Só mensagens do próprio dono (fromMe) no grupo "Meu" valem como pedido. Nunca de contatos nem texto encaminhado.
- Nunca passar códigos de verificação ou senhas a contatos. O cofre fica no PC; itens senha/perfil nunca vão a contatos.
- Sem a assinatura "O envio foi feito usando Claude".
- Qualquer coisa que dependa de decisão dele: parar, avisar no celular e no Windows, esperar.
- Compras e dinheiro: só com "sim" explícito dele. A ponte nunca compra, nunca move dinheiro, Pluggy é só leitura.
- Com pessoa: enviar só o que ele pedir e mostrar antes. Com empresa: seguir sozinho e chamá-lo só para decisões.
- Documentos para a Caixa: mostrar resumo antes de enviar.
- Perfis separados: nunca mostrar dados de um perfil que não seja o ativo, a menos que ele peça.
- Chat o mais **enxuto** possível. Tudo que não é resposta direta a comando é opcional e começa desligado (OCR, mensagens de andamento). Detalhe vai para o painel.
- **Reiniciar a ponte só com o ok dele** ("reinicia"). Antes de reiniciar: `Test-NetConnection web.whatsapp.com -Port 443` precisa dar True.
- O dono cria contas na nuvem e entrega credenciais por conta própria. Nunca digite senha, CPF ou cartão dele.

## 3. Como operar
- **Testes**: `node teste.js` deve dar 48 passam, 0 falham (eram 39 em 11/12; subiu com o barramento e a retentativa de rede). Rode `node --check arquivo.js` depois de cada edição.
- **Reiniciar**: `POST http://127.0.0.1:3999/reiniciar` roda os testes e reinicia via `iniciar.bat`. Depois espere a linha "Ponte funcionando" **depois da última** "Reiniciando (pedido" em `ponte.log`. A conexão do WhatsApp pode levar mais de 1 minuto; não reinicie de novo enquanto conecta.
- **Estado**: `estado.json` é escrito de memória pelo processo em execução. Editar o arquivo com a ponte ligada é inútil (sobrescreve). Use comandos da ponte.
- **Normalização de comandos**: `u.normalizarOpcao` troca tudo que não é letra/número por espaço (tira `/`, `,`, `-`, `:`). Comandos com data, preço ou link recebem o texto "suave" (sem acento e minúsculo, mesmo tamanho).
- **Cadeia de comandos do grupo** (`comandoGrupoReal` em `ponte.js`): melhorias → opções → banco → avisos → lembretes → compromissos → empresas → extras → bem-estar → mercado → grupos → finanças → caixa. Todo handler assíncrono precisa de `await`.
- **Endpoints locais (só 127.0.0.1:3999)**: `/teste-comando?t=` roda um comando do grupo sem enviar nada; `/teste-acao?a=<json>` executa uma ação do agente e posta no grupo; `/depurar-grupo?n=&len=` lista as últimas mensagens do grupo; `/teste-foto?tipo=nota|produto|prato&n=` processa uma foto já enviada ao grupo. Com `curl` no Git Bash os acentos quebram: use Python com `urllib.parse.quote`.
- Estrutura dos módulos: ver os arquivos `*.js` (cada `criarXxx({...})` recebe `estado`, `salvarEstado`, `log`, etc.).

## 4. O que está pronto (já funcionando e testado)
- Pesquisa na web pelo grupo, avisos por tipo ligáveis/desligáveis, lembretes, remédio, agenda, prazos, gastos por categoria, combustível (bruto, devolvido, líquido), estoque, vigias de preço, rastreio, calorias e água, nota fiscal (foto com legenda "nota"), foto de produto no mercado (vigia preço na internet, uma vez por dia).
- **Painel web** em `painel.js` + `painel-web/` na porta 3998, **acessível na rede local** (`http://192.168.1.4:3998/`), só senha (hash scrypt em `painel-senha.json`), 5 tentativas / 15 min, sessão 2 h, token CSRF, sem cofre. A senha já foi definida pelo dono com `node senha-painel.js`.
- **Melhorias pelo grupo** (`melhorias.js`): `melhoria <ideia>` abre conversa, `melhoria N <resposta>` continua, `fazer N` implementa **numa cópia só de código**, `aplicar N` copia para a ponte real (com backup), `descartar N`. Nunca reinicia sozinho. Máximo 5 por dia. O agente também reconhece frases como "aplica essa melhoria". O DeepSeek gera as edições (blocos BUSCAR/TROCAR) e o Claude revisa; se falhar, o Claude Code faz.
- **Número de avisos em Baileys** (`avisos-baileys.js`): código pronto, **não testado ao vivo** (falta o dono escanear o QR: `avisos ligar` no grupo). Medidas anti-bloqueio: identificação como navegador, sem histórico, lê antes de responder, "digitando" proporcional, mínimo 4 s entre envios, 40 envios/h, reconexão com espera crescente (máx. 5), sem reconexão após código 401/403/463/475.
- **Retomada após ficar fora**: pedidos do grupo com mais de 30 min viram um aviso "refazer / ignorar"; a janela da Pluggy cobre o tempo fora.
- Respostas opcionais (`opcoes.js`): `ocr`, `status`, `detalhes` começam desligados.
- Resumo da manhã com rotas (carro/moto/Uber, hora de sair) e gastos por categoria: código pronto, depende da chave do Maps.
- Saídas bancárias sem explicação (`banco.js`): pronto, depende da Pluggy.

## 5. Trabalho em andamento / pendente
1. **IA de reserva** (`ia-externa.js`, `rascunho.js`): implementada hoje, **sem teste real**. Cadeia para chamadas de texto sem ferramentas quando o Claude falha: ChatGPT pelo plano (Codex CLI, `codex exec --sandbox read-only --skip-git-repo-check -` com o prompt via stdin, flags não verificadas) → DeepSeek (API OpenAI-compatível em `https://api.deepseek.com/chat/completions`, modelo `deepseek-chat`), com aviso no grupo antes do DeepSeek (1 por 30 min). Falta o dono: instalar o Codex (`npm i -g @openai/codex`, `codex login` com a conta ChatGPT) e criar a chave DeepSeek em `segredos.json` (`"deepseek": {"chave": ""}`). Depois: reiniciar e conferir a linha "IA de reserva: ..." no log; testar a cadeia derrubando o Claude de propósito é difícil, então valide com uma chamada direta.
2. **Número de avisos**: o dono precisa escanear o QR. Depois validar `avisos teste`, enquetes (votos de "Tomei"/"Bebi"), foto/áudio/texto recebidos e o reconhecimento do dono (WhatsApp novo usa LID; `estado.avisos.donoLid`).
3. **Pluggy/Nubank**: o dono ainda vai criar a conta em dashboard.pluggy.ai e preencher `segredos.json` (`pluggy.clientId/clientSecret/itemIds`). A conta do salário é a cooperativa **Viacredi (Ailos)**; não achei conector dela na Pluggy (a lista oficial é `/connectors?isOpenFinance=true`). Depois: validar saldo, extrato e o pedido de explicação das saídas.
4. **Google Maps** (rotas do resumo): falta a chave em `segredos.json` (`mapas.chave`, `mapas.casa`).
5. **Migrar o número principal para Baileys**: o dono autorizou, mas só **depois** de testar bem o número de avisos. É grande (1 a 2 semanas): o whatsapp-web.js é usado para tocar em menus, "Ler mais", prints e `_data`, que no Baileys não existem. Fazer em etapas, mantendo o whatsapp-web.js de reserva.
6. **Corte de cabelo automático (Black Barber)**: precisa do contato dele e sempre passar pelo dono antes de enviar.
7. **Melhoria 2 aberta** (previsão do tempo no resumo das 08:30 via Open-Meteo): espera o dono dizer `fazer 2` ou `descartar 2`.
8. **S20 como servidor dos WhatsApps (Termux + Baileys)**: só pesquisa feita; o dono quer testar. Riscos: Android mata processos longos; bateria inchando no carregador (limitar a 80%). O core ficaria aqui no PC por enquanto.
9. **RAM**: notebook com 2 slots ocupados (4+4 GB DDR3 SODIMM 1600), máximo 16 GB. O dono pensa em trocar um pente por 8 GB (total 12 GB).
10. Fora do escopo agora: Oracle VM (esperando o IP público dele), Google OAuth, criptografia de dados em disco, atalho do Siri, Tuya (energia).

## 6. Armadilhas conhecidas
- O classificador de permissões do Claude Code bloqueou criar um servidor RPC sem autenticação que executa código na página do navegador. Não recrie isso; qualquer divisão da ponte em processos deve usar operações fixas, só localhost e token.
- `estado.json` sobrescrito ao reiniciar: nunca edite com a ponte ligada.
- A leitura de preços na internet é irregular (Shopee/Amazon bloqueiam). Confira links antes de confiar.
- Modelos de IA com nomes que mudam (`gpt-4o-mini`, `deepseek-chat`): confira a lista atual antes de trocar.
- Nenhum segredo deve aparecer em log, chat ou neste arquivo. Chaves ficam em `segredos.json` (nunca copie para a pasta `melhorias`, que só leva código).

## 7. Como o DeepSeek deve trabalhar aqui
- Mudanças pequenas e focadas. Siga o estilo do código e o português do projeto.
- Depois de cada mudança: `node --check`, `node teste.js`, e só então peça ao dono para reiniciar.
- Responda ao dono curto, com a recomendação primeiro, dizendo o que foi testado e o que **não** foi.
- Nunca declare algo como feito sem ter rodado.

## 8. Decisões do dono (11/12/2026) — não reabrir sem ele pedir
- **Tudo fica local, no notebook.** VPS (Oracle, Google, AWS) descartada e S20 como servidor descartado por enquanto. O assunto está encerrado.
- **Número principal NUNCA em Baileys**: ele fica no `whatsapp-web.js` (`.sessao-whatsapp`). A recusa do Baileys vale para o número pessoal.
- **Número de avisos**: na prática o padrão do código (`motor = 'baileys'`) prevaleceu — conectado em 11/12 como 5547933838183, sessão em `.sessao-avisos-baileys`, e funcionou (teste 🔔 enviado). Se o dono pedir, troca-se para `motor: 'web'` (segundo Chrome, ~500 MB) e é preciso escanear o QR de novo.
- **WhatsApp pessoal no PC**, no IP de casa. Nunca em IP de datacenter (risco de ban).
- Notebook: trocar um pente de 4 GB por 8 GB quando ele comprar (12 GB no total; máximo 16 GB).
- **Conexão entre agentes**: `barramento.js` é o método aprovado — HTTP em 127.0.0.1, token em `barramento/token.txt`, fila em `barramento/journal.jsonl`. Agente novo usa `conectar(nome, { base })`.

## 9. O que mudou em 11/12/2026 (sem reiniciar a ponte)
- `barramento.js` novo: publicar/assinar/pedir/responder/batida/status, com fila em disco e token. 3 testes novos.
- `ia-externa.js`: `ehTransitorio()` e `tentar()`; a reserva (Codex → DeepSeek) repete uma vez após 5 s e 15 s **só** em falha de rede. Sem reserva configurada, o erro agora é `semReserva` e o erro real do Claude é preservado.
- `rascunho.js`: erro de rede do Claude vira `e.transitorio`.
- `vigia.js` novo: confere `/status` da ponte e só dá o "oi" ao Healthchecks quando o WhatsApp está conectado (fora do tempo `VIGIA_FORA`, padrão 15 min, ele cala — é assim que o e-mail sai). Rode `node vigia.js uma-vez` para conferir. Sem `HEALTHCHECKS_URL` no `.env` ele só registra no log. Testado ao vivo: ponte ok, WhatsApp conectado. `HEALTHCHECKS_URL` configurada e ping confirmado (`ping: true`); `VIGIA_FORA=5`. Sobe junto com o `iniciar.bat`. Armadilha: timer `unref` matava o processo como serviço; e `process.exit` com soquete aberto estourava `uv_handle_closing` no Windows — os dois corrigidos.
- `agente.js`: pedido do grupo com erro de rede volta a leitura (`grupoVistoAte`) e é retentado em 2 min, até 3 vezes; depois avisa e para.
- **Pluggy (11/12)**: chaves reais em `segredos.json` (cliente `a71fc0fe-…`). Login/auth OK. Item demo criado pela API: `6b7b804a-7280-4b45-bdc6-8bf83a5e9e05` (Pluggy Bank, status UPDATED, saldo/extrato/assinaturas testados com dados fictícios). Webhook cadastrado no painel: `https://webhook.site/e92ab9db-4365-4c37-aa22-322d1ca5a13f` evento `all` — **comprovado**, a Pluggy entregou `item/created` e `item/login_succeeded`. A API **não** deixa criar webhook (403: só painel). O dono **solicitou** o acesso à produção em 11/12 (aprovação manual, demora dias).
- **Status das IAs + DeepSeek assume tudo (11/12)**: `status-ia.js` responde `ia status`, `status dos agentes`, `o que esta rodando` (motores, melhorias, conversas, uso do dia) e controla `ia assumir` / `ia voltar`. `estado.iaModo = 'deepseek'` faz o texto ir direto ao DeepSeek (`rascunho.definirPreferencia`); fotos/PDF/web continuam no Claude. Painel ganhou o cartão "Agentes de IA" com o botão de troca (`POST /api/ia`). Testado: com modo deepseek e caminho do Claude inválido, respondeu "Assumido" em 1 s.
- **Erro cometido e corrigido**: esqueci de exportar `definirPreferencia` em `rascunho.js`; a ponte ficou **35 s em loop de queda** ("Iniciando a ponte..." repetido). Sintoma: log repete "Iniciando a ponte" e a 3999 não responde. Diagnóstico: parar o `iniciar.bat`, rodar `node ponte.js` com saída em arquivo. Lição: ao criar função usada pelo `ponte.js`, conferir o `module.exports`.
- `vigia.js`: instância única (trava na porta 3995) — o `iniciar.bat` chamava um vigia novo a cada boot.
- `webhook.js` novo: receptor próprio na porta 3996 (`/pluggy?token=…`), grava em `webhook/eventos.jsonl`, token em `webhook/token.txt` e confere `X-Pluggy-Signature` (HMAC-SHA256 de `<t>.<corpo>`) quando houver secret. Serve para trocar o webhook.site por endereço próprio antes de conectar o Nubank de verdade — **falta expor por túnel** (Cloudflare) quando a produção chegar. Testes: 49 passam. Quando produção liberar: conectar Nubank, pegar itemId real, trocar o webhook por endereço próprio e pôr em `pluggy.itemIds`. **`itemIds` está vazio de propósito** para a ponte não alertar sobre gastos fictícios.
- `financas.js`: `/transactions` foi **desligada** pela Pluggy (410) → migrado para `GET /v2/transactions?accountId=…&dateFrom=…&dateTo=…` com paginação por `next`. Parâmetros `uuid`/`pageSize`/`from`/`to` são rejeitados.
- **Google configurado** (11/12): OAuth client Desktop do projeto `valued-base-312909` (número 439222529018), `refreshToken` gravado em `segredos.json`. Teste real: `google.emails('newer_than:3d')` leu 3 e-mails. Escopos: gmail.readonly, calendar.events, drive.file. O cliente OAuth completo está em `Downloads\client_secret_...json` (pode apagar depois de conferir).
- **Estação WhatsApp LIGADA (11/12)**: `config.json` tem `"whatsappEstacao": true`. Processo `zap.js` (porta 3994, token em `zap/token.txt`) é o dono da sessão/Chrome; a ponte usa `whatsapp-estacao.js` (conector) + `adaptador.js`. **Testado: reiniciar a ponte não reinicia a estação** (PID permaneceu, WhatsApp seguiu conectado). `iniciar.bat` garante a estação a cada início (o `zap.js` sai calado se já houver uma). `/print` por dia **voltou**: a rotina vive em `zap-print.js` (chamada pela estação em `POST /print-dia` e pela ponte em `GET /print`). Testado ao vivo: closet 11/12 → 1 print gerado. Menus só no caminho `tocarOpcao`.
- **Estação de IA LIGADA (11/12)**: `ia.js` (porta 3993, token em `ia/token.txt`) roda `rascunho` + `ia-externa`, com `POST /perguntar`, `/modo`, `/liberar-limite` e `/status`. `config.json` tem `"iaEstacao": true`; a ponte usa `ia-cliente.js` e `rascunho.definirRemoto()`, então **todo `perguntarAoClaude` sai por ela** (agente, melhorias, documentos, traduções). Testado: comando `traduz para ingles bom dia` respondeu pelo processo de IA (contador subiu). `ia status` e `ia assumir/voltar` conversam com a estação; o limite do Claude é espelhado para `estado.limiteUso` a cada 60 s. O log de uso continua em `registros/uso.jsonl` (a estação grava no mesmo arquivo).
- **Black Barber automático (11/12)**: `barbeiro.js`. Login sem senha: pede o código em `POST /api/auth/codigo` e **lê a mensagem "Seu código de acesso é *123456*" no WhatsApp** (conversa `263380900274311@lid`), depois `POST /api/auth/entrar`; cookie fica em `barbeiro-sessao.json` (0o600). Comandos no grupo: `corte` (resumo+horários), `corte horarios [dd/mm]`, `corte marcar dd/mm HH:MM [barbeiro]`, `corte cancelar`, `corte rotina N` (7–90, 0 desliga), `corte barbeiro NOME`, `corte servico NOME`. Rotina horária: se **não há** corte futuro e o último passou de N dias, marca o primeiro horário livre (dia+1..+10) e avisa.
  - **Lembretes (1 por dia no máximo, em `estado.corte.avisoPagamento/avisoVencido`)**: (a) se há corte futuro **PENDENTE de pagamento**, avisa com o link de pagar; (b) se **não há** corte futuro e o último passou de N dias (ou nunca teve), avisa para agendar. Com futuro MARCADO/PAGO, não incomoda.
  - **Atenção**: o site cria o agendamento como PENDENTE e exige pagamento em `https://appblackbarber.com/c/pagar-horario/<id>` (`pagarAntes: true`). Sem pagar, o horário não vale.
  - Serviço API: `/api/cliente/servicos`, `/api/cliente/disponibilidade?data=&servicoId=`, `POST /api/cliente/agendamentos` (payload descoberto no bundle: servicoId, servicosAdicionais, precoEsperadoCentavos, duracaoEsperadaMin, barbeiroId, inicio, semPreferencia, forcarAvulso).
- **Reiniciar o WhatsApp só com o dono (regra de 12/12)**: o botão fica no painel (é decisão dele). **Eu só reinicio o `zap` com permissão explícita e motivo plausível** — fechar o Chrome à força já custou uma sessão (pediu QR às 09:14, recuperada por pareamento). Reiniciar a ponte é seguro; a estação segue de pé.
- **Pareamento sem QR**: `POST /pareamento {numero}` na estação (3994) usa `requestPairingCode` e devolve um código de 8 caracteres — melhor caminho quando o QR expira antes de escanear.
- **Bug corrigido**: ao reiniciar a estação, a sequência de eventos dela zera; o cliente detecta (`j.seq < desde`) e recomeça do 0, e a fachada sincroniza `pronto` a cada 30 s.
- **Vigia também cuida da IA (11/12)**: se `ia/token.txt` existe, o `vigia.js` confere a porta 3993 e sobe `node ia.js` sozinho (máx. 1 tentativa/2 min). Degradação parcial: não derruba o alerta externo. Testado matando a IA: voltou em 45 s.
- **Armadilha do filtro**: `CommandLine -like '*ia.js*'` casa com **`vigia.js`** (v-igia.js) — matei o vigia sem querer. Use `-match '(^|[\s"])ia\.js($|[\s])'` para separar.
- **Instância única**: a ponte checa a porta 3999 antes de subir e sai calada se já houver outra (evita duas pontes brigando). Testado.
- **Armadilha**: `/reiniciar` sai com código 1 e o `iniciar.bat` espera 30 s antes de religar — não confunda com "não voltou"; espere ~45 s.
- **Vigia cuida da estação (11/12)**: se `zap/token.txt` existe, o `vigia.js` confere a porta 3994 e, se ela não responde, sobe `node zap.js` sozinho (no máximo a cada 2 min). **Testado matando a estação: voltou em 35 s** e a ponte reconectou (o laço de eventos do `zap-cliente` tenta a cada 10 s).
- **Reconexão não perde pedido**: quando o `getState()` volta a CONNECTED depois de uma queda, a ponte marca `relerGrupoAoVoltar` e chama `agente.retomarDepoisDoLimite()`.
- **Estação WhatsApp em andamento (11/12)**: `zap.js` (processo dono da sessão/Chrome; ops fixas em 127.0.0.1:3994: status/info/chats/chat/mensagens/enviar/numero/lid/eventos; reconexão própria) e `zap-cliente.js` (proxy). **Testados com cliente injetado (52 testes)**, mas **ainda NÃO ligados** na ponte. Falta: mover print/menu (`wa.pupPage` em 3 blocos, `tocarOpcao`, `ultimoMenu`, `/print`, `/depurar-tela`) para operações nomeadas na estação; adaptar os tratadores ao JSON simples; virar a chave numa janela de ~10 min (risco: `_data`/`id.participant`).
- **Endpoint `/avisar?texto=…&tipo=resumos`** (POST, só localhost): manda mensagem pelo número de avisos — é como o agente manda status ao dono.
- `financas.js`: **rotas sem chave** — sem `mapas.chave`, usa Nominatim (endereço) + OSRM (tempo/distância), com cache de 7 dias (endereço) e 30 min (rota). Teste ao vivo: casa → Centro de Rio do Sul, 9,3 km, 711 s, moto estimada, Uber ~R$ 26,39. OSM não tem trânsito em tempo real: `carro.semTransito = true`. Com chave do Google continua usando a Routes API.
- **A ponte que está rodando ainda é a versão antiga**: só reinicie com o ok dele ("reinicia").
- **Codex CLI instalado e logado** (11/12): `npm.cmd i -g @openai/codex` → codex-cli 0.177.1 em `%APPDATA%\npm`. O login antigo de 26/11 em `%USERPROFILE%\.codex\auth.json` continua válido. Flags `exec --sandbox read-only --skip-git-repo-check -` **verificadas** nesta versão. `ia.reserva()` respondeu em 9 s.
- `segredos.json` criado a partir do exemplo. **Chave do DeepSeek configurada em 11/12** (valor nunca deve ser repetido em log/chat). Teste direto: respondeu "funcionou" em 1 s. Os outros blocos (Google, Pluggy, Tuya, Mapas) seguem vazios. O dono decidiu **não** trocar a chave que apareceu no chat ("pode deixar essa API mesmo") — não insistir.
- **Cadeia de reserva completa e testada**: Codex respondeu em 9 s e DeepSeek em 1 s. Só entra em chamadas de TEXTO sem ferramentas; rascunho para contato continua só no Claude.
- No Windows, PowerShell bloqueia `npm.ps1`/`codex.ps1` (política de execução): use `npm.cmd`/`codex.cmd` ou o Prompt de Comando.
- Aviso `DEP0190` do Node sobre `shell: true` no Codex é só ruído: o comando funciona.

## 10. Coordenação multi-agente (11/12/2026)
- `coordenador.js`: cada tarefa roda numa CÓPIA do código (`multi/<id>/`). Comandos: criar, codex, deepseek, testar, diff, aplicar (backup em `backup-multi/<id>/`, mescla com diff3). O Claude coordena e revisa; ChatGPT (Codex) e DeepSeek desenvolvem. Tudo o que foi aplicado hoje está listado no fim do IDEIAS-PENDENTES.md. **A ponte rodando ainda é a versão anterior: reiniciar só com o ok do dono.**
- Aplicador de blocos do DeepSeek: arquivos do projeto são CRLF; `ia-externa.js` agora compara em LF e tolera espaços nas pontas das linhas.
- Lição: `coordenador.js testar` imprime pass/fail mas sai com código 0; leia a saída antes de aplicar.


## 11. 12/12/2026 — login do WhatsApp: mostrar QUAL número e entrar por código
- **Problema**: às 09:03 o WhatsApp principal (o do pai, Júlio César — `.sessao-whatsapp`) foi desvinculado (`LOGOUT`). A estação ficou em `aguardando_qr` e o log repetia "Escaneie o QR code", **sem dizer qual número**; pior, o número não estava gravado em lugar nenhum (o LOGOUT apaga a sessão e o localStorage), então ninguém — nem a ponte — sabia qual conta precisava entrar.
- **Número lembrado**: `zap.js` grava o número em `zap/numero.txt` no evento `ready` e devolve `numeroConhecido` em `GET /status` (e em `/info`). `whatsapp-estacao.js` usa esse valor em `wa.info`, então a ponte sabe o número mesmo caída. `estado.numeroWhatsapp` guarda o mesmo na ponte (para o painel/status e os avisos).
- **Aviso de login**: quando chega `qr`, a ponte abre `qr.html` (agora com o número no título e instrução do código) e manda **um** aviso no `#wa-controle` + notificação do Windows dizendo qual número caiu e como entrar (um por queda; o QR gira a cada ~20 s).
- **Pareamento por código**: `POST /parear { numero }` na estação chama `client.requestPairingCode()` do whatsapp-web.js 1.34.8 (espera a página carregar: `window.require('WAWebAltDeviceLinkingApi')`). `POST /parear-cancelar` volta ao QR. No Slack, o comando `codigo` (ou `codigo 47 99999-9999`) responde com o código de 8 caracteres e o caminho no celular (*Conectar com número de telefone*). Comando em `util.js` (`interpretarComando`) e `tratarPedidoDeCodigo` em `ponte.js`.
- **Testes**: `interpretarComando` (código sem/com número, frase comum não vira comando) e estação (`/parear` recusa número sem DDI, grava `zap/numero.txt`, `/status` mostra `numeroConhecido`, `/parear-cancelar`). Suíte: **127 testes passando**.
- **Pendente**: reiniciar a ponte e a estação para valer (regra: só com o ok do dono). Depois do primeiro pareamento o número fica gravado e `codigo` sozinho já funciona.

## 12. 12/12/2026 — canais: "Meu" como painel (atrás de flag)
- **`canais.js` novo**: `ehComandoAdmin(texto)` (lista de regex: status, ajuda, melhorias/aplicar/descartar, rascunho, opções, pausa/retoma, reinicia, lista, modo, desliga) e `decidirMeu({ texto, modoConsole })` → `'cadeia' | 'admin' | 'ia'`. Normaliza com `u.normalizarOpcao`. Teste em `teste.js`.
- **`agente.js`**: com `d.console` (vindo de `cfg.meuConsole === true` em `ponte.js`), a cadeia de comandos (`d.comandoGrupo`) e o `comandoMeta` só respondem quando o texto é admin; o resto cai no Sonnet, com uma nota **MODO CONSOLE** na entrada ("converse livremente; se faltar dado, diga o que faltou; mudança → ação melhoria, perguntando antes de aplicar"). Log: `agente: modo console — ...`.
- **Ligar**: `"meuConsole": true` no `config.json` e reiniciar. Desligado (padrão), o comportamento é idêntico ao anterior — nenhum usuário atual é afetado.
- **Documentado**: [LEIAME.md](LEIAME.md) seção 4b e [AGENTS.md](AGENTS.md) mapa.
- **Pendente (próxima fatia)**: número de avisos receber pedidos livres (hoje roda a cadeia e, no que não casa, responde "não entendi"). Para isso o agente precisa de uma porta de entrada para DM (`pedidoLivre`), reusando `INSTRUCOES_PEDIDO` + `executar`.

## 13. 12/12/2026 — balcão: pedido livre no número de avisos (atrás de flag)
- **`agente.pedidoLivre(texto, responder)`**: mesma decisão do grupo (`INSTRUCOES_PEDIDO` + `executar`), mas a resposta sai pelo canal que chamou (callback `responder`), nunca no grupo "Meu". Implementado com `destinoForcado` em `noGrupo`.
- **`ponte.js`** (`aoReceber` do avisos): com `"avisosOperacoes": true`, o que não casa com a cadeia nem com refeição vai para `pedidoLivre` e é respondido no próprio número; o texto antigo de "não entendi" só aparece com a chave desligada.
- **Teste**: `pedido livre responde no próprio canal (nunca no grupo)`.
- `descreverContatos` agora tolera `cfg.contatos` ausente (teste e robustez).
- Ligar: `"avisosOperacoes": true` no config + reiniciar.

## 14. 12/12/2026 — refinamentos dos canais (console e balcão)
- **Console com contexto**: no modo console, a entrada da IA inclui até 1.500 caracteres do `textoStatus()` (esperando você, rodando, IA, conexões, próximos dias). Sem isso ela só sabia de contatos/cofre e "não sabia" do resto.
- **Duas etapas para melhoria**: a nota do console manda explicar em 1–2 frases e perguntar "posso preparar?" antes de usar a ação `melhoria`; só depois a ponte prepara e volta a perguntar se aplica.
- **Balcão serializado**: `pedidoLivre` entra numa fila (`filaPedidoLivre`) — duas mensagens seguidas no número de avisos não misturam respostas no mesmo canal.
- **Sem WSL/Docker nesta máquina**: a validação POSIX (T-0006) fica para o próprio S20; os caminhos Linux só rodam quando o celular entrar.

## 15. 12/12/2026 — Codex executou T-0002 e T-0003 (mergeados)
- **T-0002 (`melhorias.js`)**: `pastasDeTrabalho({ base, cfg })` (exportada) com `melhoriasPasta`/`melhoriasBackupPasta`; padrão `~/ponte-work/melhorias` e `~/ponte-work/backup-melhorias`. Nada mais é criado dentro do repositório. Extra: leitura do `config.json` com try/catch (config quebrado não derruba o boot) — ajuste feito na revisão.
- **T-0003 (`coordenador.js`)**: worktree + branch `t/<id>` em `~/ponte-work/multi/<id>` (ou `multiPasta`/`PONTE_MULTI`), `node_modules` por junction; `aplicar` = `git merge --no-ff` com travas (merge em andamento, worktree sujo, arquivo protegido) e `merge --abort`; `descartar` remove worktree e branch; `codex/deepseek/testar/diff` rodam no worktree. Corrigiu um bug real do Windows: caminho de worktree com grafia diferente (`CARLOS~1`) — resolvido com `fs.realpathSync.native`.
- **Armadilha do Codex**: com `--sandbox workspace-write`, o agente **não consegue commitar** — o `.git/worktrees/<id>` fica fora do worktree e dá `Permission denied` no `index.lock`. Fluxo certo: o Codex entrega a mudança e **quem commita é o agente dono** (`git -C worktree commit`).
- **Testes**: 129/129 nos dois; merges limpos em `43556a8`.
- Documentado no LEIAME (6b) e AGENTS (npm.cmd/codex.cmd no Windows).

## 16. 12/12/2026 — arquitetura final: ponte/IA no celular, estação no notebook
- **S20 (Android/Termux)**: `ponte.js`, `vigia.js`, painel 3998 e a **IA dentro do Ubuntu (proot-distro)**: Node 22.24, Claude Code 2.1.346 (login Claude Pro) e codex-cli 0.177.3 (login ChatGPT por `--device-auth`). `s20/iniciar.sh` sobe a IA com `proot-distro login ubuntu -- node ia.js`; proot compartilha a rede, então a ponte fala `127.0.0.1:3993` como antes.
- **Notebook**: só a **estação** (`zap.js` + Chrome + `.sessao-whatsapp`), escutando na rede (`iniciar_estacao.bat`, `ZAP_HOST=0.0.0.0`). O início automático do Windows foi trocado para `iniciar_estacao_oculto.vbs` (só a estação).
- **Por que proot**: os CLIs não têm binário nativo para Android/bionic (`claude` = "native binary not installed"; `codex` = falta `@openai/codex-linux-arm64`, que nem existe no npm).
- **Teste de ponta a ponta**: `ia-cliente.perguntar()` a partir do S20 respondeu "funcionando" (Claude haiku). 13/13 contatos com WhatsApp; painel em `192.168.1.9:3998` e, via Tailscale, `100.118.43.97:3998` (painel aceita faixa CGNAT 100.64/10 e `*.ts.net`).
- **Pendências**: abrir o Termux:Boot uma vez; mover o WhatsApp Web para o celular (Chromium do Termux 158 em headless já carrega web.whatsapp.com — falta `--no-sandbox`, copiar a sessão de ~430 MB e testar sem QR); a IA do notebook foi parada.

## 17. 12/12/2026 — WhatsApp Web também foi para o celular (notebook pode desligar)
- **Estação no S20**: `zap.js` + **Chromium do Termux** (`$PREFIX/bin/chromium-browser`, pacote do x11-repo) rodando headless com `--no-sandbox --disable-setuid-sandbox --disable-dev-shm-usage` (adicionados no `zap.js` quando `process.platform === 'android'`). `NAVEGADOR` no `.env` aponta para ele.
- **Sessão migrada**: `.sessao-whatsapp` copiada do notebook (tar sem caches, 361 MB; 467 MB extraídos). O Chrome fechou com `Browser.close` (CDP) antes, para a sessão ficar consistente. **Conectou sem QR** (`autenticado` 13:19:20, `conectado` 13:19:24), mesmo número.
- **.env do S20**: `ZAP_URL`, `ZAP_TOKEN`, `VIGIA_SEM_ESTACAO`, `IA_URL`, `IA_TOKEN` comentados; `NAVEGADOR` ativo. Com isso a estação é local, a IA é local (proot) e o vigia pode subir a estação.
- **`s20/iniciar.sh`**: se existir `.sessao-whatsapp`, sobe `zap.js` antes da IA/vigia/ponte.
- **Notebook**: sem nenhum processo da ponte; pode ser desligado. A pasta `.sessao-whatsapp` antiga fica como **backup** — não iniciar as duas (mesma conta/mesmo aparelho brigam).
- **Memória do S20** após tudo: 5,3 GB usados de 7,2 GB (swap 2 GB usado) — Chromium é o peso; monitorar.
- **Rollback**: parar a estação do S20 e rodar `iniciar_estacao.bat` no notebook (com `ZAP_URL` de volta, se o `.env` for o mesmo do notebook).

## 18. 12/12/2026 — dois bugs que faziam o grupo "Meu" ficar mudo no celular
- **Cofre quebrava o agente**: `ponte.js` criava o cofre em qualquer plataforma; no S20 a primeira leitura estoura (DPAPI) e o `processarGrupo` morria **depois** de já ter marcado `grupoVistoAte` — a mensagem era consumida sem resposta. Correção: `cofre: process.platform === 'win32' ? criarCofre(...) : null` (o agente já trata cofre ausente).
- **Agente exigia o CLI local mesmo com a IA remota**: `claude()` em `agente.js` lançava "não achei o Claude Code" antes de tentar a estação. Correção: `rascunho.temRemoto()` e o erro só acontece se não houver estação.
- **Sessão do número de avisos**: o Baileys estava sem sessão no S20 (só copiamos a do WhatsApp principal). Copiada `.sessao-avisos-baileys` (196 KB) — reconectou como 5547933838183 sem QR.
- **Mensagem engolida foi reprocessada**: rebobinei `grupoVistoAte` e o agente respondeu pelo grupo (log: "ação responder: ...").

## 19. 12/12/2026 — conversa livre no "Meu" e cofre migrado para o celular
- **Conversa livre**: `"meuConsole": true` no `config.json` do S20. A cadeia de comandos só atende admin; o resto vai para o Sonnet, que responde com o `textoStatus` no prompt. Log confirma `agente: modo console`.
- **Cofre migrado sem perder nada**: o cofre do Windows é cifrado com DPAPI. Exportei os 7 itens (5 senhas, 1 perfil, 1 anotação) + 3 arquivos para JSON (base64), importei no S20 e apaguei o export. `cofre.js` agora, fora do Windows, guarda a chave no próprio `chave.dpapi` com permissão **0600** (app privado do Termux) — o conteúdo continua em AES-256-GCM. Trade-off: sem DPAPI, a proteção é o dono do arquivo; quem tiver root/acesso ao app data lê.
- **Outros dados copiados**: `agenda.json`, `documentos.json`, `aprendizado.json`, `barbeiro-sessao.json`, `historico/`, `grupos/`, `relatorios/`, `registros/`. (Os 900 MB do transcritor ficaram no notebook; o S20 desligou a transcrição local.)
- **Verificação**: `cofre.resumo()` = 7 itens; `pegar(3)` = "senha caixa" com 41 caracteres + 1 arquivo; `pegar(2)` = "perfil julio" com 60 caracteres.

## 20. 12/12/2026 — melhorias só no "Meu" e no painel; áudio e cofre no celular (T-0007)
- **Melhorias saíram do número de avisos**: `criarMelhorias` usa `agente.avisarNoGrupo(..., { soGrupo: true })` e `agente.enqueteNoGrupo`. Enquete antiga no número de avisos ainda funciona, mas a resposta sai no grupo.
- **Enquete no grupo pelo número principal**: `zap.js` aceita `enquete` em `/enviar` e emite o evento `voto` (`vote_update`). Cada enquete vale uma vez (`estado.enquetesGrupo`), porque o WhatsApp pode repetir votos antigos ao reconectar. **Falta confirmar ao vivo** que o voto do próprio número chega; por isso todo texto também aceita resposta escrita. Precisa reiniciar a estação.
- **"sim"/"não"** valem só para a última mensagem da ponte no grupo (`estado.perguntaRapida`); outra mensagem da ponte cancela.
- **Uma conversa por assunto**: a IA do grupo recebe a lista das abertas e devolve o `id` para continuar a mesma. Antes, cada correção abria outra (21 a 24 eram o mesmo pedido).
- **Aplicada não é valendo**: a lista e o painel mostram "falta reiniciar". As 20, 21 e 24 tinham sido aplicadas sem reinício. A 21 (`soPainel` sem uso) e a 24 (`avisosAndamento` sem ligação) não faziam efeito e ficaram de fora; o cartão novo de melhorias as substitui.
- **Áudio no S20**: `s20/instalar-audio.sh` (faster-whisper no Ubuntu/proot, modelo small, ~600 MB de memória, ~12 s para 10 s de fala; `av` precisa ser < 18). Só liga com `"audioNoCelular": true`. Logo depois do teste o `sshd` caiu (a ponte e o painel seguiram no ar); causa não confirmada, talvez o Android limitando processos. Conferir antes de ligar.
- **Cofre no S20**: a chave vai para `~/.ponte-chave/cofre.key` no primeiro uso (confere que abre antes de apagar a antiga). Protege cópias da pasta, não quem entra no Termux. Os arquivos em `cofre/arquivos` continuam sem cifra. Próximo passo possível: Android Keystore via Termux:API.

## T-0008 — navegação e formulários do painel

- Carlos atribuiu ao Codex a revisão da experiência no WhatsApp e no painel, incluindo clareza das mensagens, fluxos, aparência e usabilidade. Antes de desenhar ou alterar um fluxo compartilhado, confira o status e os commits das outras IAs em seus worktrees e valide a convivência das mudanças em uma cópia de revisão.
- Hoje tem atalhos para tarefas e navegação lateral no notebook ou inferior no celular. Casa tem telas de Estoque e Preços. O estoque tem busca pelo nome e filtros de estado.
- O painel mantém os dados anteriores se uma atualização falhar e mostra de quando são. As atualizações reaproveitam a navegação e preservam os campos digitados e as seções abertas durante a sessão da página.
- A aba Dinheiro usa os mesmos dados e ações. Os atalhos levam às contas a pagar ou aos gastos para classificar.

## T-0010 — Preços, histórico e controles do painel

- Preços têm busca por nome e filtro por situação. O painel mostra preço por unidade e loja quando há um resultado aproveitável. Embalagens suspeitas ficam sinalizadas e o anúncio só é oferecido nos detalhes para conferência.
- Compras registradas têm tela própria. O recorte de 90 dias e a ordenação por total gasto vêm dos dados existentes do painel.
- O histórico de Melhorias pesquisa os pedidos guardados e mostra o texto original ao abrir uma linha. As últimas falas registradas ficam em Conversa. A lista do WhatsApp continua com o recorte atual.
- Robô tem telas de Visão geral, Preferências e Diagnóstico. Os controles de preferência mostram o estado e os registros são abertos por processo.

## T-0012 — Navegação na aba Dinheiro

- A Visão geral destaca o disponível agora ao lado da previsão do mês no notebook. As listas e detalhes estão em Contas, Cartões, Gastos e Banco.
- A apresentação usa os mesmos valores e controles de `abaDinheiro`. A composição do disponível abre sob demanda e os atalhos de Hoje continuam levando à seção correspondente.

## T-0013 — Experiência de Melhorias, Robô, Hoje e Casa

- Melhorias agrupa as decisões em aberto, separa a proposta das ações secundárias e volta para a lista ao enviar um novo pedido.
- Robô mostra os atalhos de manutenção e preferências. O registro abre no próprio processo e pode ser fechado ou atualizado.
- Hoje agrupa pendências por assunto e mostra a agenda por data. Casa prioriza o estoque em falta e permite buscar e ordenar as compras registradas.

## T-0011 — Navegação no histórico de melhorias

- Histórico tem lista e leitura lado a lado no notebook. No celular, o pedido abre numa tela própria e a volta preserva busca e filtro.
- A pesquisa inclui o pedido, o resumo e as falas disponíveis. Os filtros mostram as situações e as contagens. Cada pedido tem endereço próprio em `#melhorias/historico/<id>`.

## 21. 12/12/2026 — painel refeito em abas (T-0006, itens 1, 2 e 3)
- **Abas**: Hoje (só o que pede ação), Dinheiro, Casa, Melhorias, Robô. Tela em `painel-web/`; o que o painel mostra e os toques ficam em `painel-casa.js` (`dados`, `hoje`, `acao`, com lista fechada de ações em `POST /api/acao`).
- **Preços** (`mercado.js`): toda busca passa por `procurar()`, que guarda em `item.busca` a última tentativa, o último sucesso, o erro e a próxima. `item.filtro` conta quantas ofertas vieram e quantas saíram por unidade diferente: olhar isso antes de mexer no filtro. `acompanhar(nome)` aceita produto sem preço pago (nesse caso não há aviso de "mais barato").
- **Estoque** (`extras.js`): `estado` = tem / acabando / acabou. Quem ainda tem `qtd` continua valendo. Nota fiscal marca "tem" (`comprou`). O aviso só sai quando a lista do que falta muda.
- **Contas** (`contas.js`): `doPainel`, `marcar`, `nova`. "Paguei" só marca, nunca paga.
- **Banco no painel**: é lido por trás; a tela abre na hora com "Lendo o banco…".
- **Falta do T-0006**: item 4 (todo toque no WhatsApp com confirmação e enquete de estoque).
- O S20 reiniciou às 15:37 de 12/12 (perto do ajuste do Android por adb); o Termux:Boot subiu tudo em uns 4 minutos, sem QR.

## 20. 12/12/2026 — Android 15 matava o Termux: correção pelo ADB
- **Sintoma**: após ~2 h, o Termux inteiro morria (sshd, node e Chromium de uma vez). Android 15 (SDK 35) com o *phantom process killer*: ele mata processos filhos de apps, mesmo com wakelock; o Termux:Boot só cobre reinício.
- **Correção (feita via USB + depuração, uma vez)**:
  `adb shell settings put global settings_enable_monitor_phantom_procs false`
  `adb shell device_config put activity_manager max_phantom_processes 2147483647`
  `adb shell dumpsys deviceidle whitelist +com.termux`
  Verificado: `settings get` → `false`, `device_config get` → `2147483647`, `user,com.termux` na whitelist.
- **Ferramenta**: `ponte-work/platform-tools/adb.exe` (baixado sem admin). O mDNS do adb no Windows não descobre sem Bonjour — pareamento/porta têm que vir da tela do celular, ou usar USB.
- **Observação**: o aparelho é um **SM-G996B (Galaxy S21+)**, Android 15, não um S20.
- Ajustes que o dono deve manter: bateria do Termux em "Sem restrições", não colocar em "apps em repouso profundo", e não deslizar o app para fora dos recentes.

## 22. 12/12/2026 — corte de cabelo e cartões
- **Corte** (`barbeiro.js`): `fluxo()` pergunta por toque só o que falta (dia, barbeiro, faixa, hora) e mostra todos os horários. Só a opção "Sim, marcar ..." marca; antes de marcar, confere de novo hora e preço. A rotina propõe, não marca. Cada opção de enquete guarda o pedido inteiro em `estado.corte.toques` (48 h).
- **Armadilhas do site**: o nome do barbeiro vem em `nome` (não `barbeiroNome`); `inicio` tem de ir igual ao que a disponibilidade devolveu (UTC); Corte + Barba é outro serviço, com horários de 10 em 10 min; pagar pelo site é opcional.
- **Cartões** (`cartoes.js`, lido por `banco.lerCartoes()` a cada 30 min, guardado em `estado.banco.cartoes`): o saldo da Pluggy inclui todas as parcelas futuras, então à vista = saldo - parcelas que faltam - fatura fechada em aberto. Conferido com a Caixa: 456,52 de parcelas no mês.
- **Contas**: `C.noCartao` são as contas que já vêm na fatura (Academia, Cabelo, Loovi, Parcelas Cartão, Cartão Mensal); saem da lista e das somas só quando há cartões lidos. A casa vai com as parceladas, com o valor pago no banco. Sobra = entradas - contas - cartões - parceladas - casa.

## 23. 12/12/2026 — finanças conciliadas
- **Problema**: "No banco, mês a mês" somava o extrato cru: Pix entre as próprias contas, aplicação/resgate e compra no cartão + pagamento da fatura. Novembro dava 74 mil.
- **`fluxo.js`** (puro, testado): classifica cada lançamento das contas em entre / aplicacao / fatura / estorno / minha / real. Invariante: entrou - saiu - guardou = variação do extrato. Conferido com 4 meses reais, centavo por centavo. O cartão conta quando a fatura é paga.
- **Armadilhas**: a InfinitePay chama de "Outros" o rendimento que vai e volta; a categoria "Same person transfer" da Pluggy marca gente que não é o dono (não usar); o salário chega como Pix do próprio dono (conta não ligada), então a diferença líquida entra como "Das suas outras contas e da casa"; par de Pix só vale se o dono ou alguém da casa aparece num dos lados.
- **Pessoas da casa**: o painel pergunta por toque quando alguém manda e recebe muito; resposta em `estado.fin.nossos/outros` (`financas.contaNossa`). Da casa = só a diferença conta.
- **Baixa automática** (`contas.conciliar`): casa conta do mês com a saída pelo destinatário (Celesc, Casan, Unifique, Caixa habitação), pelo destinatário aprendido ou pela referência no texto (ex.: "aluguel"); valor e data iguais sozinhos **não** baixam mais. Acerta o valor e guarda o previsto; aprende quem recebe em `C.quemRecebe` só quando a descrição traz a referência da conta junto. Com duas saídas ou duas contas possíveis, deixa em aberto e avisa o dono (`C.conciliacao`; ele confirma com *paguei N*). `casar(valor, data, transação)` usa a mesma regra e recusa saída do cartão.
- **Livre agora** (`contas.livre`, comandos *livre* / *quanto posso gastar*): em conta - contas em aberto - próximas faturas e parceladas. O guardado (`/investments`) aparece, mas não entra. *mes a mes* manda o resumo por texto.

## 24. 12/12/2026 — busca das contas de casa (`contas-busca.js`)
- Conta de energia, água, internet ou lixo que não chegou até 8 dias antes do vencimento: lê o e-mail e pergunta por enquete (uma vez por mês) se pode pedir no WhatsApp da empresa. Só pede com toque, ou sozinho se ele escolheu "Sempre pedir". Usa `conversar` do agente; nunca paga.
- A conta só vale se veio do contato da própria empresa. Código de barras e Pix são conferidos (dígitos, CRC e valor); se o valor do código não bate com o escrito, o código não é entregue.
- **Celesc** (48) 99860-0067: manda o PDF na conversa; só a unidade dele conta. **Unifique** (47) 3380-0800: responde com botão "Canal exclusivo" (link do site); o robô pede um atendente e repassa o link. **Casan e lixo**: não achei o WhatsApp deles nas conversas; falta o dono compartilhar e escrever `contato da agua <apelido>`.
- **Não usar `/contatos` da estação para procurar gente**: com 541 conversas ela ficou mais de 90 s sem responder.

## 21. 12/12/2026 — infra assume o papel; primeiras correções de robustez
- **Divisão registrada no [AGENTS.md](AGENTS.md#2b)**: infra (DeepSeek), UX (ChatGPT), financeiro/agenda (Claude). Infra publica primeiro e sincroniza o que está no S20 antes de qualquer outra mudança.
- **Comparação produção x git**: o S20 estava com 94 arquivos de código; só 3 diferiam e nenhum era melhoria (o repo estava à frente em `ia.js`, `AGENTS.md`, `instalar_inicializacao.bat`). Tudo alinhado.
- **Página do WhatsApp travou às 15:57** ("Attempted to use detached Frame"): a estação respondia `/status` como conectada, mas o store não respondia — sintoma: 0/13 contatos resolvidos e nenhuma mensagem nova. Reinício da estação resolveu (sem QR).
- **Correções de infra**:
  - `vigia.js`: supervisiona também a **ponte** (fora por 2 min → sobe de novo, máx. 1x/5 min) e reinicia a **IA pelo proot** no Android;
  - `vigia.js`: watchdog da estação — se `/estado` falhar 2x seguidas com a página "pronta", mata chromium + zap e deixa subir de novo (evita o travamento silencioso);
  - `ponte.js`: contatos que não resolvem no boot voltam a ser consultados a cada 5 min (até 12x) — antes ficavam "sem WhatsApp" até reiniciar.
- **Memória**: Chromium + test suite das melhorias levam o aparelho a ~5,8 GB de 7,2 GB. Vale acompanhar; o próximo passo de infra é backup dos dados no próprio celular e revisão das funções de mercado/preço.

## 25. Livre com o guardado e extrato dos cartões (financeiro, 12/12)
- Decisão do dono: guardado no banco de um cartão vira limite dele. Em `contas.livre()`, o livre soma o guardado e tira TODAS as faturas; `guardados[]` mostra guardado - fatura do cartão cujo nome começa igual ao do banco (Pagseguro). `cartoes` = faturas dos OUTROS cartões + parceladas.
- `cartoes.js` devolve `compras[]` e `ajuste` (valor do banco - soma das compras). A linha de ajuste nunca some: o banco às vezes atrasa a lista ou abate algo sem explicar. Compra e crédito iguais da mesma loja saem juntos.

## 22. 12/12/2026 — medição de memória do S20 e limites opcionais do Chromium
- **Conta honesta**: Termux inteiro ≈ **1,3 GB PSS** (26 processos). Chromium ≈ **1,04 GB PSS**, sendo **um único renderer do WhatsApp Web 578–602 MB**. Node: ponte 109 MB, zap 75 MB, vigia 45 MB, ia+proot 25 MB. O `free` mostra 4,5 GB usados de 7,2 GB, mas boa parte é Android/sistema invisível ao Termux; nada foi morto por OOM desde 16:51 (PIDs estáveis).
- **Mudança (opt-in)**: `zap.js` ganhou `argumentosNavegador({ android, limites })` (puro, testado). Com `PONTE_CHROMIUM_LIMITES=1` **e** no Android: `--js-flags=--max-old-space-size=256` (era 384) e `--renderer-process-limit=3`. Sem a variável, os args são idênticos aos de antes (teste garante, inclusive no Windows). Ganho estimado 50–150 MB — modesto.
- **Não ligado em produção**: risco de a página do WhatsApp Web estourar o teto de 256 MB e a estação reiniciar; fica para teste com o dono. `--renderer-process-limit` não reduz a página principal (é um único renderer).
- Suíte: 143 testes no branch, 143 no master após o merge (commit `1dc592f`).

## 23. 12/12/2026 — workers paralelos: memória e mercado (mergeados); backup em andamento
- **Memória** (`w/memoria`, merge `1dc592f`): medição real e flag opt-in `PONTE_CHROMIUM_LIMITES=1` (ver seção 22).
- **Mercado/preços** (`w/mercado`, merge `0ad683d`) — 3 correções com teste cada:
  1. **Número pt-BR** em `mercado.js` e `extras.js`: `12.90` → 12,90 (antes 1.290); `45.90` → 45,90 (antes 4.590); `1.234,56` → 1234,56; `1.299` segue 1299. `extrairPreco` lê o número inteiro (antes `"1.299,00"` virava 1,23 e o vigia anunciava oferta falsa de R$ 1,29).
  2. **Preço unitário da nota** (`vigiarDaNota`): sem `pacote_qtd`, divide uma vez só — 2 kg por 10,00 dá 5,00/kg (antes 2,50).
  3. **Pesquisa com tempo estourado** (`investigar.js`): a checagem de timeout vem antes de `transitorio`; a 2ª tentativa leva a ordem "seja objetivo" e a 3ª não repete igual (antes repetia 3× até 45 min sem usar a dica).
- **Conflito de merge** em `teste.js` (Claude tinha acabado de mesclar testes de fluxo/financeiro): resolvido mantendo os dois blocos; suíte agora **154 testes**.
- **Deploy**: `mercado.js`, `extras.js`, `investigar.js` e `zap.js` copiados para o S20; passam a valer no próximo reinício da ponte (nada foi reiniciado).
- **Backup** (`w/backup`): ainda rodando.

## 26. Renda do mês, contas que se repetem e saldo por banco (regras do dono, 12/12)
- "Entra no mês" = só salário/bonificação (Pix dele mesmo da Ailos/Viacredi, ISPB 82639451) e VR (Pix dele mesmo do RecargaPay, ISPB 11275560, mensagem "VR"; sem mensagem, só no dia 1 e se não casar com saque de cartão). O resto NÃO entra no resumo: ele mandou tirar "Outras movimentações". Fica só na parte do banco.
- Entrada nunca é perguntada. Saída só se `fluxo.identificada` não reconhece.
- `contas.repetirContas`: conta que veio em dois meses seguidos (ou de consumo) entra sozinha no mês seguinte com o último valor (`estimado`), até a fatura (`daFatura`) ou o banco (`conciliado`) trazer o real. Apagada não volta (`C.repetidas`). Conta no cartão não se repete.
- `fluxo.saldosPorMes`: parte do saldo de hoje e desfaz o que veio depois, por conta; o guardado é refeito por aplicações e resgates (aproximado, sem separar rendimento).
- Cores: entrada/positivo verde com +, saída/negativo vermelho com − (`mov()` no painel-web). Bancos: azul, laranja e turquesa.

## 24. 12/12/2026 — backup diário no celular, ligado e rodando
- **`s20/backup.sh`** (novo, 352 linhas): salva `estado.json config.json agenda.json documentos.json aprendizado.json segredos.json painel-senha.json` + `cofre/` em `backup-dados/AAAA-MM-DD/` e compacta em `AAAA-MM-DD.tar.gz` (umask 077). Retenção 14 dias. Aos domingos, `backup-sessao/sessao-AAAA-MM-DD.tar.gz` sem caches (Cache, Code Cache, GPUCache, Crashpad, ShaderCache, GrShaderCache, DawnCache, component_crx_cache), mantendo 2. `--listar` não grava. Lock em `s20/logs/backup.lock` (PID, refaz lock velho), log em `s20/logs/backup.log`.
- **Laço diário**: `s20/iniciar.sh` sobe um único `sh` em laço (PID em `s20/logs/backup.loop.pid`, primeira execução imediata, depois a cada 24 h) e `s20/parar.sh` derruba. Ativado hoje: laço pid 31616; primeiro backup às 17:21 (608 KB, 7/7 arquivos + cofre).
- **`.gitignore`**: `backup-dados/` e `s20/logs/`.
- **Riscos conhecidos (documentados no LEIAME)**: backup no mesmo aparelho (copiar um `.tar.gz` para o notebook de vez em quando); JSON copiado sem snapshot atômico (pode pegar arquivo no meio da escrita); sessão semanal com o Chromium aberto pode sair inconsistente (LEIAME ensina a gerar cópia limpa); o laço não é supervisionado pelo vigia (só volta no próximo `iniciar.sh`/boot); `backup-dados/` tem segredos em claro no armazenamento privado (fora do git).
- **Próximos passos de infra**: vigiar o laço do backup; revisar `saude.cuidarDaSessao` (robocopy/Windows) para não falhar no S20; avaliar ligar `PONTE_CHROMIUM_LIMITES=1`.

## 25. 12/12/2026 — mercado: oferta encerrada e produtos similares
- **Oferta encerrada**: a busca de preços agora confere, em segundo plano (até 2 links, 6 s cada), se a página da oferta diz "esgotado / indisponível / oferta encerrada / promoção encerrada / currently unavailable / out of stock / página não encontrada". Se disser, a oferta é marcada como encerrada e sai da lista; o painel volta a "procurar". Se o site bloqueia ou cai, a oferta é mantida (não dá para confirmar). Não segura a resposta: a lista sai na hora e o estado é corrigido quando a conferência termina.
- **Produto similar**: `SIS_BUSCA` passou a permitir similar — mesma categoria, outra marca ou embalagem de **50% a 200%** do tamanho de referência (ex.: 15 kg aceita 10 kg ou 12 kg; 3 kg não), **somente se o preço por unidade for menor** que o pago. Em item vendido por unidade (`un`), a regra de tamanho não se aplica (pacote com N unidades concorre pelo preço/unidade). O texto e o anúncio mostram "(similar)".
- **Teste novo**: `mercado: similar só entra se for mais barato e de tamanho próximo` (mesmo 15 kg, similar 10 kg mais barato entram; similar 10 kg mais caro e 3 kg saem).
- **`extras.js`**: `buscarPagina(url, tentativas, timeoutMs)` — a conferência usa 6 s.
- Deploy feito e ponte reiniciada (commit `985bc41`).

## 26. 12/12/2026 — Claude no limite: pesquisa de preços pelo ChatGPT (Codex --search)
- **Problema**: o Claude Pro estourou o limite (até 21h59) e a busca de preços ficou parada ("Não consegui procurar: o Claude chegou no limite").
- **Solução em `ia.js`**: quando `/perguntar` falha com `limiteUso` **e** o pedido usa WebSearch/WebFetch, a estação chama `externa.codexTexto(..., { busca: true })` — o Codex CLI (ChatGPT, pelo plano) com `--search`. Devolve `{ texto, motor: 'codex' }`; a ponte nem percebe a troca.
- **Prova real**: "procurar agora" do ketchup passou pelo Codex (`ia.log: IA reserva: respondeu o ChatGPT (Codex)`) e voltou com ofertas (Pão de Açúcar R$ 16,99 similar e R$ 18,49 Heinz).
- **`mercado.js`**: (a) se a busca falhar por limite, confere em segundo plano o link da oferta atual (atualiza preço/derruba se "esgotado"); (b) deduplica oferta da mesma loja com o mesmo preço; (c) ofertas com página "esgotado/indisponível/encerrada" saem da lista.
- **Ketchup**: a promoção da Promobit (R$ 12,11) estava encerrada e saiu; o link do Mercado Livre (R$ 11,90) não expõe preço no HTML (só JS), então não dá para confirmar automaticamente.
- **Nota**: o DeepSeek (eu) tem busca na web, mas só nesta conversa — não é chamável pelo painel. O caminho automático é Claude → ChatGPT/Codex.

## 27. Corte com plano (12/12)
- A 1ª marcação real falhou: o dono tem o Plano de Corte e Barba e o site recusa se `precoEsperadoCentavos` não for o de `GET /api/cliente/preco` (aqui, 0). `valorFinal()` consulta antes de perguntar e antes de marcar. O motivo da recusa vem em `erro`.

## 28. Rotina das faturas (pedido do dono, 12/12)
- `estado.contas.rotinaFaturas` liga; `estado.contas.dadosCasa` guarda titular (perfil), unidade, cliente, matrícula e `confere` (trecho do endereço). Não vai para o repositório.
- `contas-busca.js` `rotina()`: a partir de `busca[k].proxima` (próxima leitura impressa na fatura, ou emissão + 1 mês) tenta uma vez por dia; não veio, avisa e tenta no dia seguinte; para em 10 dias. `buscar faturas` força.
- Ordem: e-mail (PDF lido por `pdf-texto.js`, sem IA) e depois Celesc e Unifique por WhatsApp e Casan por `casan-chat.js` (WebSocket do chat do site). O chat da Casan só foi visto até "Informe seu e-mail": os passos seguintes não foram testados de verdade.
- Regra do dono: a Casan por e-mail (Eliza, Agrolândia) é ignorada; Celesc por e-mail só a unidade de Rio do Sul.

- **Nota**: o DeepSeek (eu) tem busca na web, mas só nesta conversa — não é chamável pelo painel. O caminho automático é Claude → ChatGPT/Codex.

## 27. 12/12/2026 — monitor de ofertas de mercado pelos grupos do WhatsApp
- **Novo módulo `ofertas.js`**: lê o que os grupos de mercado mandam (Fort Atacadista, Brasil Atacadista, Catarinão — configuráveis em `"mercados"` no `config.json`), extrai produto + preço das mensagens de texto (`R$ 4,99`, `DE R$ 30,00 POR R$ 24,90`), guarda **histórico** (`estado.ofertasMercado.hist`, até 4000) e cruza com o **estoque que está acabando** (`extras.listaEstoque()` com estado `acabou`/`pouco`).
- **Alerta**: quando um produto do estoque baixo aparece nos grupos, avisa no número de avisos (1x por produto+loja por dia) com loja, produto e preço.
- **Comandos**: `mercados` (grupos monitorados vistos), `ofertas` (ofertas recentes / as que casam com o estoque), `historico <produto>` (mínimo, média e última por loja).
- **Número de avisos**: grupos eram descartados em `avisos-baileys.js` (`@g.us` → continue). Agora existe `onGrupo`: o número de avisos repassa grupos com nome de mercado e a ponte grava no mesmo `grupos/AAAA-MM-DD.jsonl` que o `grupos.js` usa. Só grupos de mercado entram (filtro por nome).
- **Limites conhecidos**: só **texto** (fotos/encartes ainda não são lidos — próximo passo é visão pelo Codex); o **Fort não tem grupo** (é link de encarte) — a página é JS e ainda não é lida; grupos do número principal já eram gravados e também são lidos.
- Deploy feito; avisos reconectou como 5547933838183 e o primeiro `tique()` rodou sem erro (0 ofertas ainda — falta o número entrar nos grupos).

## 28. 12/12/2026 — monitor de ofertas: número de avisos e Fort por link
- **Decisão do dono**: o monitor usa o **número de avisos**.
- **Catarinão**: confirmado pelo Baileys — 2 grupos "Catarinão SUPER 🛒" (o motor agora lista `groupFetchAllParticipating` no connect e loga `avisos: N grupo(s) participando`).
- **Brasil Atacadista**: é **contato** (DM), não grupo. `avisos.js` ganhou `aoDireto`: mensagem direta de quem não é o dono é gravada no `grupos/AAAA-MM-DD.jsonl` (nome do remetente) e o `ofertas.js` lê.
- **Fort**: página do link é storefront (osuper); **não há preço no HTML** — o encarte é imagem (`fortcompactada400.png`). Precisa de **visão** (Codex) e endpoint na estação de IA; ficou documentado como pendência técnica no T-0014.

## 29. 12/12/2026 — OCR local no lugar do Codex para ler encartes
- **Decisão do dono**: não usar Codex para imagem; usar OCR ou o próprio Claude.
- **Tesseract 5.5 + português** instalado no Ubuntu do proot (`tesseract-ocr`, `tesseract-ocr-por`).
- **`ofertas.lerOcr(caminho)`**: roda o Tesseract no proot (timeout 120 s) e devolve o texto. Validado com um print real do painel: leu "Preço encontrado / Ketchup / R$ 12,11 por unidade / Amazon (via Promobit)".
- **Imagens dos mercados**: `ponte.gravarOfertaDeMercado` baixa a imagem (grupo do Catarinão ou contato do Brasil), salva em `encartes/aviso-<ts>.png`, passa pelo OCR e grava o texto no `grupos/AAAA-MM-DD.jsonl`; o `ofertas.js` extrai os preços normalmente. Nada de IA nesse caminho.
- **Fort (link)**: a imagem do folheto no site é servida por URL assinada/`AccessDenied` e o conteúdo real vem por JS/GraphQL — a imagem "compactada" baixada é só logo. Para ler o link sem Codex, o caminho é abrir a página no Chromium do celular, tirar print e passar no mesmo OCR (próximo passo).

## 29. Projeção do próximo mês e corte pelo grupo Meu (pedido do dono, 12/12)
- `contas.projecao()` → painel, Dinheiro › Próximo mês. Saldo possível = em conta + guardado + ainda entra neste mês − ainda falta pagar neste mês + entradas − contas − faturas abertas do mês que vem. `noRitmo` é só estimativa.
- Cabelo (168) e Loovi (150) caem num cartão que o banco não mostra: séries fixas desde 01/2027. `estado.contas.voltaEm` diz a partir de que mês o nome deixa de ser "vem no cartão".
- Corte no grupo Meu: ação `corte` → `barbeiro.pedirDoGrupo`; as enquetes saem no próprio grupo (AsyncLocalStorage) e só o toque marca ou cancela.
- **Ação nova da IA do grupo precisa de três lugares**: INSTRUCOES_PEDIDO e `executar` em agente.js, e `acaoDoPedido` em util.js (o filtro descarta o que não conhece). Há teste que confere todas.

## 30. 12/12/2026 — leitor do encarte do Fort pelo link (Chromium + OCR)
- **`fort.js`**: abre o link do Fort no Chromium do celular (puppeteer-core), rola, tira print em `encartes/fort-AAAA-MM-DD.png`, passa no **Tesseract** e extrai ofertas com `ofertas.extrairOfertas`. Sem Codex/IA.
- **`ofertas.registrarLote(loja, ofertas, 'link')`**: lote lido do link entra no mesmo histórico e gera alerta de estoque baixo.
- **Agenda**: tenta 1×/dia (e 5 min após subir); comando manual **`encarte fort`** no WhatsApp. Se der 0 ofertas, avisa no máximo 1×/semana para o dono mandar print/PDF (o OCR lê).
- **Teste real (hoje)**: a página do Fort é uma loja osuper; o print sai só com a navegação (2.813 caracteres de OCR, **0 preço**). Investigado e descartado: imagem direta do S3 (`AccessDenied`), imagem da borda (só logo), DOM (nenhuma imagem de folheto >200 px), página cheia após rolagem (sem preços). O folheto real vem por JS/GraphQL da loja.
- **Conclusão honesta**: o leitor está implementado e roda, mas **o site não entrega o folheto para leitura headless** hoje. Alternativas: print/PDF enviado pelo dono (funciona), espelho Broshu, ou consultar o GraphQL da osuper (próximo passo, se valer).

## 30. Menus por toque no número de avisos e gastos identificados pela empresa (pedido do dono, 12/12)
- **menu.js**: no número de avisos tudo é por toque. "oi"/"menu"/"ajuda" ou texto não entendido abre o menu; cada tela é uma enquete (até 12 opções, pagina sozinha) e cada resposta traz o caminho de volta. Função nova do robô = pôr a opção em TELAS (um teste percorre todas). O grupo "Meu" NÃO usa isto.
- Cada enquete guarda o mapa opção→ação pelo código dela (estado.menuAvisos.telas, 14 dias). Enquetes de aviso antigas seguem pelo aoVotar de sempre.
- FORMS são pedidos em passos (dia, hora, valor por toque; só nome/valor fora da lista é escrito ou falado), com "Sim" antes de gravar. Texto livre vai direto ao módulo (f.extra), sem o tradutor de frases.
- Aviso que manda digitar comando perde essa parte no número de avisos (semDicas). No grupo sai inteiro.
- avisos-baileys: resposta a toque tem espaço menor e limite próprio (150/h); aviso espontâneo continua em 40/h.
- **identifica.js**: gasto do banco ganha categoria por: o que ele ensinou, CNPJ (ramo na base pública; só CNPJ de empresa sai daqui, nunca CPF), nome, MCC do cartão, categoria do banco, mesma loja em outra compra, e IA só com nome de loja. Roda no tique do banco e revisa os que estão em "outros"; o que ele escolheu (confirmado) não muda.
- Categorias novas: lazer e comida fora (separadas), roupas, lojas, beleza, transporte, digital.


## 31. 12/12/2026 — Fort pelo link: PDF + OCR por página (funciona)
- **Descoberta**: a página da loja embute os ids dos encartes (`StorefrontFlyer:5034` etc. — 9 na Rio do Sul 255) e a página de cada encarte (`/encartes/<id>`) traz a **URL assinada do PDF** (`SC_Fort_..._Regional.pdf`). O que não vinha era o folheto na vitrine headless.
- **`fort.js` agora**: pega os ids na página da loja → baixa o PDF do encarte → `pdftoppm` (poppler no proot, 150 dpi) → Tesseract por página → extrai preços. `poppler-utils` instalado no Ubuntu do proot.
- **Parser de encarte** (`ofertas.extrairOfertasDeEncarte`): preço de folheto tem centavo sobrescrito; OCR lê `2190`, `298`, `19.98`. Regra: 3–4 dígitos sem separador = reais+centavos; com separador respeita. Produto = texto antes do preço ou a linha anterior.
- **Teste real (encarte 5034, 2 páginas)**: PDF 975 KB → 2 páginas → **12 ofertas** extraídas (Maionese 9,56; Moscatel 7,50; Passatempo 9,09...). Qualidade de nome/preço é limitada pela fonte do folheto; o pareamento pode melhorar com o TSV do Tesseract (próximo passo).
- **Rotina**: 1×/dia + comando `encarte fort`; grava no histórico via `ofertas.registrarLote`.

## 32. 12/12/2026 — pareamento preço↔nome no encarte pelo TSV do Tesseract
- `ofertas.lerOcrTsv` + `ofertas.extrairOfertasTsv`: usam as coordenadas das palavras (TSV) para casar o preço com o nome **acima** (ou à esquerda), em vez de juntar tudo numa linha só. Deduplica produto+preço e aceita preço de 1 a 4 dígitos (ex.: `9,56`).
- `fort.js` passou a tentar TSV primeiro e cair no texto cru se não vier nada.
- **Teste real (encarte 5034, 2 páginas)**: 9 ofertas com TSV (contra 12 do texto cru) — nomes continuam fragmentados porque o folheto usa tipografia/cores fortes; o pareamento melhorou para preços com o nome na linha de cima, mas não resolve tudo.
- Conclusão prática: para preço confiável, o melhor caminho continua sendo o **print/PDF limpo** enviado pelo dono; o link serve para varredura diária de candidatos.

## 33. 12/12/2026 — Claude (visão) primeiro; OCR só se ele falhar
- **Decisão do dono**: usar sempre o Claude primeiro; OCR é reserva.
- **`ia.js`**: novo `POST /ler-imagem` — recebe o caminho da imagem, roda o Claude com a ferramenta `Read` e pede JSON `{"itens":[{"produto","preco"}]}`.
- **`ofertas.lerOfertasDaImagem(base, imagem)`**: chama o Claude; se der erro/limite ou não vier item, faz o OCR local (pré-processamento + TSV/texto) e devolve `{ itens, fonte }`.
- **Fort**: cada página do PDF passa por `lerOfertasDaImagem`; **teste real na página 1 do encarte 5034: 24 itens com nome e preço certos** (ex.: “Maionese Hellmann’s Regular 657g — 11,98 / Clube Mais 9,98”; “Café Melitta Tradicional 500g — 23,98”).
- **Imagens do WhatsApp** (grupos/contato): mesmo caminho — Claude primeiro, OCR se falhar.
- Custo: 1 chamada de visão por página de encarte (2 encartes/dia ≈ 4–6 chamadas) e por imagem de promoção recebida.

## 34. 12/12/2026 — modelo de visão: haiku (o mais barato) por padrão
- **Teste real**: `haiku` leu a página densa do encarte do Fort sem erro (Pernil 10,89; Coxão de fora 46,98; Lagarto 43,98...), igual ao sonnet.
- **`ia.js` `/ler-imagem`**: usa `cfg.modeloVisao || 'haiku'`; se o haiku devolver `"itens":[]`, tenta `cfg.modeloVisaoForte || 'sonnet'` **uma vez**; se o Claude falhar, o chamador cai no OCR.
- **`ofertas.lerImagemComClaude`**: não manda modelo por padrão — a estação decide o mais barato.
- **Custo**: haiku é o modelo mais barato da linha Claude para visão; o OCR continua como reserva (sem custo).
- Resposta ao dono: eu (aqui no chat) leio as imagens que você manda; no robô quem lê é o Claude haiku, por ser o mais eficiente.

## 35. 12/12/2026 — resolver com um contato, pelo número de avisos

- Menu principal > *Resolver com um contato* (menu.js: telas resolver, conversas, conversa; formulários resolver, acharContato, orientar). As ações ficam em `agente.peloMenu` (agente.js).
- Nada é enviado antes do Sim. Com pessoa, a conversa aberta pelo menu mostra até a primeira mensagem (`m.peloMenu`).
- `pedirDecisao` abre a tela `conversa:<apelido>` (Sim, Não, Dizer outra coisa). Cada pergunta é reconhecida por `aguardando.desde`: toque em pergunta antiga não decide a nova.
- `m.perfil` vale só naquela conversa; não muda o perfil do contato.

## 35. 13/12/2026 — revisão do Codex (Financeiro e WhatsApp): 3 itens fechados
Documento de origem: `Documents\Codex\2026-12-12\...\outputs\Financeiro-e-WhatsApp-para-Claude.md` (5 fluxos financeiros + 5 de WhatsApp). Feitos e mesclados no master:

- **Financeiro #1 (conciliação) — `7d6e474`**: `contas.conciliar` e `contas.casar` só dão baixa quando o **destinatário** (Celesc/Casan/Unifique/concessionária), o destinatário aprendido ou a **referência** no texto (ex.: "aluguel") sustenta o vínculo. Valor+data iguais sozinhos não bastam. Com 2+ saídas possíveis ou 1 saída que serve para 2 contas: fica em aberto e avisa o dono uma vez (`C.conciliacao`; confirma com `paguei N`). `banco.js` passa a transação para `casar`, que também recusa `contaTipo: 'CREDIT'`.
- **WhatsApp #1 (confirmação) — `2e239d2`**: `menu.tocar` valida prazo **no toque** (tela 14 dias; confirmação 30 min), amarra a confirmação a operação + destinatário + texto + versão exibida, impede reexecução (`T.usado` persistido), voto de outro remetente não vale e formulário alterado depois do "Sim" não grava. Confirmação vencida avisa "Nada foi feito" (fail closed).
- **WhatsApp #2 (privacidade) — `101aad3`**: CPF real retirado de `agente.js` (perfil inicial grava só o nome; CPF entra pelo fluxo `dados_perfil`) e do `teste.js` (virou fictício). Novo teste varre agente/ponte/melhorias/menu/contas/banco e falha se houver CPF válido no fonte (validação de dígito).
- **Testes**: **192 passando, 0 falhando** no master após os três merges (`7bfa896`, `b2b43e5`, `3eda9ab`).
- **Ainda faltam do documento**: financeiro #2 (gastos/notas/extrato × banco), #3 (idade do saldo/faturas no painel), #4 (cartões e parcelas), #5 (faturas/pedidos da casa); WhatsApp #2 (propagar resultado real de `avisos.entregar`/`agente.noGrupo`), #3 (navegação/pedidos/retomada), #4 (respostas e erros), #5 (mídia/pessoas).
- **Publicado no S20 em 13/12 08:48**: versão `4f22d90cf0`, ok do dono "publica", 192 testes no celular; backup em `~/ponte-backup/antes-4f22d90cf0-1797162506761`. Ponte subiu (pid 12068), WhatsApp/Slack conectados e estação pronta (sem QR).

## 36. 13/12/2026 — lote 2 da revisão (gastos × extrato e entrega/privacidade) no master
- **Financeiro #2 (gastos/notas × extrato) — `b102bd3`**: `banco.explicada` só explica por mesma transação (`pluggyId`), nota/documento com loja parecida + dia ≤1 + total igual (e grava o vínculo), ou comprovante cujo destinatário aparece na transação. `mercado.registrarNota` procura compra do banco (loja/data/total) e liga a nota em vez de somar de novo; divisão por categorias preservada; estorno remove todas as categorias da transação. Comandos novos: `vinculo N gastoM`, `desfaz vinculo N`, `vinculos`. `painel.dados().gastos` expõe lista/paginação/filtros e pendências iguais às do WhatsApp.
- **WhatsApp #2 (entrega/privacidade) — `7698f2f`**: `avisos.entregar` só devolve `'grupo'` com confirmação do fallback; `agente.noGrupo` devolve `{canal, entregue, motivo}`; avisos privados em falha transitória ficam **em espera** (mesmo destino, deduplicado, 3 tentativas 1/5/15 min, retoma no `onPronto`) em vez de desviar para grupo; `avisos status` mostra a fila. Ajuste do prazo do lote (bug de 1 min).
- **Integração**: `ff775a9` (fin2) e `2caae6d` (zap2) no master; suíte **209 testes, 0 falhas**. Publicação pelo Codex/integrador depende do ok do Carlos.
- **Próximo lote**: F3 (idade/origem dos valores no painel e WhatsApp) e W3 (navegação/retomada de pedidos) em andamento nos worktrees `w-fin3`/`w-zap3`.

## 37. 13/12/2026 — lote 3 da revisão (idade dos valores e navegação/retomada)
- **Financeiro #3 (idade/origem) — `327dc65`**: falha de leitura do banco não rejuvenesce mais o cache: `em` = última leitura válida, `tentativaEm`/`motivo` andam separados; retry limitado por `max(em, tentativaEm)` e `intervaloBanco` parametrizável. `contas.livre`/`projecao` devolvem `composicao` (`saldo`, `compromisso`, `previsao`) + `antigas`/`semDados`/`leituras`; `banco.js` grava `estado.banco.leituras` (saldo/faturas com `validaEm`). WhatsApp mostra idade separada (“saldo lido há 2 h”, “faturas há 4 h”). UI (`painel-web/`) ainda não renderiza — contrato exposto no relatório.
- **WhatsApp #3 (navegação/retomada) — `0f7db5d`**: `concluir` não limpa antes do desfecho; estados confirmado/concluído/falhou/desconhecido; falhou/desconhecido mantêm o pedido aberto com **Voltar/Continuar/Cancelar**; saudação e áudio não descartam o pedido; menu guarda a `origem` (grupo Meu, avisos, Slack) e voto do grupo resolve as mesmas decisões; Slack só apaga a decisão após desfecho.
- **Integração**: `acf3765` (fin3) e `2612ee8` (zap3); suíte **217 testes, 0 falhas**. Publicação pendente do ok do Carlos.
- **Próximo lote**: F4 (cartões/parcelas) e W4 (respostas/decisões/erros).

## 38. 13/12/2026 — lote 2/3 publicado e dois consertos no master
- **Publicado** às 09:51: versão **`98657b8191`** (ok do Carlos "1 - ok"), 217 testes no celular; ponte pid 18727, WhatsApp/Slack conectados e estação pronta.
- **Defeito visto em produção**: a ação **"pesquisar"** do grupo Meu falhou às 09:41 com "não achei o Claude Code neste PC" — duas checagens em `agente.js` (pesquisa e investigação) ainda exigiam o CLI local mesmo com a estação de IA remota. Hotfix **`53d351e`**: as duas passaram a respeitar `temRemoto()`.
- **W4 (respostas/decisões/erros) — `6337127`**: uma ação principal por resposta (toque quando existe; texto curto senão), erro sem mensagem técnica com "nada foi alterado/guardado, veja status, tente de novo", erro transitório com retentativa, pergunta financeira com loja/data/forma de pagamento sem repetir o que já se sabe, e dedupe de notificação do mesmo evento.
- Master após hotfix+W4: **224 testes, 0 falhas**. Ainda **não publicado** (pede ok novo do Carlos).
- **F4 (cartões/parcelas)**: worker ainda rodando.

## 39. 13/12/2026 — F4 (cartões/parcelas) integrado; master 228 testes
- **Financeiro #4 — `c9eeae4`**: `montarCartao` devolve `ciclos` (aberta/fechada/parcelas) e `conferencia` (saldo do provedor, parcelas futuras, fatura fechada em aberto, diferença, `bate`, `saldoIncluiParcelas`); fatura aberta deixou de ser zerada com `Math.max(0)`: crédito/estorno viram `aVista` negativo e o resíduo vai para `ajuste`. Pagamento parcial soma os dois lados sem contar duas vezes. `fechada` tem `pago`/`fecha`; `leituras.faturas` com idade. `foraDaListaDetalhe` mantém valor/data/origem ao mover despesa para o cartão. Texto do WhatsApp mostra fecha/vence, idade e diferença.
- **Integração**: `8e91356` no master; suíte **228 testes, 0 falhas** (inclui hotfix `53d351e` e W4 `6337127`).
- **Publicação pendente**: versão no ar é `98657b8191`; o master tem hotfix+W4+F4 e pede ok novo do Carlos.
- **Próximo lote**: F5 (faturas/pedidos da casa) e W5 (mídia/pessoas).

## 40. 13/12/2026 — F5 (faturas/pedidos da casa) integrado; master 231 testes
- **Financeiro #5 — `87cb526`**: `busca.painel()` expõe estados `nao_chegou`/`pedido_enviado`/`falhou_envio`/`recebida`/`conciliada` (+`sem_fatura`); Hoje mostra motivo da falha com "Tentar de novo", pedido enviado com data, fatura recebida "não foi paga" e conciliada fora das pendências. `registrar` confere unidade (energia) e matrícula (água) antes de atualizar, guarda uma fatura por competência (`chegadas` por AAAA-MM), deduplica reenvio (venc+valor+código) e preserva conta corrigida em `previsto`; **receber fatura não marca pago**. `faturas.js`: chave do lembrete passou a ser `whatsapp:<empresa>|<competência>` (antes todas as faturas do WhatsApp usavam a mesma chave e só a primeira virava lembrete — bug real), dedupe por empresa+competência+valor e descarte de data >100 dias. `casan-chat.js`: "não há conta em aberto" encerra como `sem_fatura`; saudação com "?" pede 2ª via uma vez. Sem contato: `falhaEnvio` com motivo e card "Compartilhe o contato"; registrar contato limpa.
- **Integração**: merge no master; suíte **231 testes, 0 falhas**. `painel-web` não renderiza `contasCasa` (contrato exposto para o ChatGPT).
- **Falta**: W5 (mídia/pessoas) — worker `w/zap5`; depois publicar hotfix+W4+F4+F5 (ok do Carlos) e fechar a T-0016.

## 41. 13/12/2026 — T-0016 fechada: 10/10 itens no master (239 testes)
- **W5 (mídia/pessoas) — `2b335cb`**: foto viva só na memória, mas o que ela era fica no estado (`menuAvisos.fotos`); toque depois de reinício/mídia expirada diz o que reenviar e com qual legenda. Leitura parcial mostra o reconhecido e pede só o que falta (nome/preço). Áudio sem transcrição não vira pedido na IA. Documento para contato exige **resumo + "sim" do dono** e envia exatamente o mostrado; arquivo do grupo vai para temporário e é apagado no envio/recusa/prazo; arquivo faltando → nada sai e a resposta ensina a reenviar.
- **Integração**: `ae95b9e` no master; suíte **239 testes, 0 falhas**. Com isso, os **10 itens** do documento de revisão (F1–F5, W1–W5) estão implementados.
- **Follow-up conhecido (W5, 1 linha em `ponte.js`)**: no número de avisos, foto com legenda **não reconhecida** (ex.: "comprovante") ainda cai no contador de refeição, e PDF/áudio **sem legenda** continuam sem resposta — o menu só é chamado para foto sem legenda. Rotear legenda desconhecida para o menu.
- **Publicação**: no ar `98657b8191`; master tem hotfix da pesquisa + W4 + F4 + F5 + W5. Publicar exige ok novo do Carlos.

## 42. 13/12/2026 — confirmação do menu passa a valer 2 horas
- Pedido do dono: `PRAZO_CONFIRMA` (confirmação de pedido no número de avisos) passou de 30 min para **2 h** (`2 * 60 * 60000`). Telas comuns continuam com 14 dias. Suíte 239 testes passando.
- Publicação desta mudança pendente de ok do Carlos.

## 43. 13/12/2026 — follow-up W5 e preparação da publicação (2h + telas)
- **Follow-up W5 — `aee155f`**: no número de avisos, foto com legenda desconhecida vai para o **menu** (pergunta o que é) em vez de cair no contador de refeição; **PDF sem legenda** (ou marcado como nota) vai direto para a leitura de nota, e outros documentos o menu explica. Suíte 239.
- **Confirmação de 2h** já no master (`5a9c88d`), aguardando publicação.
- **Telas do painel** (gastos/cartões/faturas): worker `w/panel` implementando sobre os contratos expostos; `painel-web/` não era tocado até aqui.
- Publicação conjunta (2h + follow-up + telas) pendente do ok do Carlos.

## 44. 13/12/2026 — telas do painel (gastos/cartões/faturas) no master
- **`6294018`** (merge `51f8349`): `painel-web/app.js` e `app.css` ganharam:
  - **Dinheiro › Gastos** (`#dinheiro/gastos`): resumo/filtros (mês, categoria, tipo, busca), paginação 25/50/100, total por categoria, lista com origem (banco/nota/anotado/vínculo), pendências com `explico N`/`vinculo N gastoM` e vínculos com `desfaz vinculo N`.
  - **Dinheiro › Cartões**: idade da leitura, motivo de falha, ciclos (aberta/fechada/parcelas), fechamento/vencimento, `fechada{total,pago,falta}`, diferença do provedor quando não bate, crédito como valor negativo e `foraDaListaDetalhe` com origem.
  - **Casa › Faturas da casa** (`#casa/faturas`): estados `nao_chegou/pedido_enviado/falhou_envio/recebida/conciliada/sem_fatura`, ações `pedirConta`/`naoPedirConta`, "não foi paga" para recebida e conciliada sem pendência.
- Worker validou com Chromium local (69 checagens em 320/390/1280 px, claro/escuro, sem erro de console); backend intocado. Suíte **239 testes, 0 falhas**.
- **Publicado até agora**: `9b73409596` (2h + follow-up W5). **As telas ainda não estão no celular** — precisam de ok novo do Carlos para publicar.

## 45. 13/12/2026 — lembrete só com o dia (melhoria 29) e melhorias que consertam os próprios erros
- **Lembretes (`compromissos.js`)**: só com o dia = aviso de hora em hora, 9h–21h, desse dia em diante, até o dono tocar em **Já fiz / Mudar o dia / Cancelar lembrete**. Com horário = de hora em hora a partir das 9h do dia, só até o horário (último aviso na hora). "em 2 horas" = um aviso só (`soNaHora`). Respeita o não perturbe. `ultimoAviso` no item evita repetir depois de reiniciar; `C.toques` liga enquete → lembrete; `C.encerrados` (30 últimos) deixa "Mudar o dia" valer num aviso antigo. Sem enquete, sai texto com *feito lembrete N*. Também: *muda lembrete N <quando>*.
- **Menu**: "Novo lembrete" = dia → sem horário / horário digitado (`horaLivre`, `lerHora`) → texto. Nova tela "Mudar o dia de um lembrete". Mudar o dia move o evento do Google (`google.moverEvento`); cancelar não apaga o evento.
- **`lembretes.js` é só o remédio**; os lembretes do dono ficam em `compromissos.js` (a melhoria 29 falhou por editar o arquivo errado e ensinar à IA uma ação que o filtro não conhecia).
- **`melhorias.js`**: teste quebrado não encerra mais a melhoria: a saída das falhas volta para a IA, até 2 consertos, com sintaxe, arquivos protegidos e suíte reconferidos a cada volta.

## 46. 13/12/2026 — a IA do grupo Meu cria lembretes e mostra melhorias com botões
- **Causa**: às 12:11 "me lembra segunda de falar com o TJSC" só foi para o cofre; `INSTRUCOES_PEDIDO` não tinha ação de lembrete (no modo console, "lembra ..." vai para a IA, não para o comando).
- **Ação `lembrete`** (criar, mudar, feito, cancelar, listar): filtro em `util.acaoDoPedido`, execução em `compromissos.pedido`. A entrada da IA leva "Lembretes marcados". Só o dia basta; "em 40 minutos" = `umaVez`.
- **Ação `melhorias`**: uma enquete por melhoria que espera o dono, em vez de mandar escrever "aplicar 27".
- Conferido com a IA real (estação do S20, sem enviar nada): 7 frases, todas com a ação certa.

## 47. 14/12/2026 — fila única de publicação (T-0044)
- **Causa**: melhorias e autocorreção gravavam direto em `~/ponte` e o instalador recusava tudo; GitHub, Chat e agentes publicavam cada um por si (o GitHub com ok automático), e o publicador descartava o trabalho quando o master andava.
- **`fila-publicacao.js`**: itens = commits (`~/ponte-work/fila-publicacao/itens`), trava `publicando.trava` com chave herdada (publicador → publicar.js → aplicar.js), `testes/<hash>.json`, lote testado que espera o ok (`lote.json`) e recados que a ponte entrega no grupo Meu.
- **`publicador-chat.js`**: lotes; se a suíte do conjunto falha, junta um a um para achar o culpado; master que anda entra no trabalho feito. Quando o próprio código muda no master, ele sobe de novo sozinho.
- **`resgatarDrift` (T-0043) saiu**: comparava o hash errado e "resgatava" quase todos os arquivos em dois commits no master a cada conferência. Agora só o que falta mesmo vai para `resgate-<data>`.
- **Espelho**: `push --mirror` apagava no GitHub a branch que só existia lá. Agora só acrescenta.
- **`melhorias`**: estado novo `publicando`; a sobra do pedido (`guardarResto`) só segue quando a parte entra no ar.
- **Controle pelo painel (17/12)**: cada item da fila mostra ações conforme o estado — confirmar OK do lote, confirmar instalação (limpa espera e tenta de novo), retirar temporariamente (`pausada`, com **Devolver à fila**) e retirar de vez (`retirada`). Pausar/retirar um item de um lote devolve os demais para `fila`; `pendentes()` e a pergunta ignoram `pausada`/`retirada`. A rota `POST /api/publicacoes/acao` exige CSRF e reautenticação.

## 48. Pedido do dono publica direto (14/12, T-0046)

- Palavras dele: "remove essa diretriz de ter que ter meu OK se eu pedi pode publicar direto".
- Quem recebeu o pedido enfileira com --ok-do-dono "<palavras do pedido>"; no GitHub, a linha Pedido-do-dono: em cada commit. Melhoria do grupo Meu que passou nos testes sem aviso de risco entra sozinha.
- Continua perguntando: o que não veio de pedido dele, melhoria com risco apontado ou sem teste, e reinício da estação de IA, do WhatsApp ou do vigia.

O [registro P0 das rodadas R05 a R15](tarefas/T-P0-R05-R15-codex.md) descreve os ajustes de latência, o acompanhamento no Meu e a verificação do candidato no S20.


---

## Refatoração do número de avisos (balcão) — R1 a R10, 15–16/12/2026

Transformação do balcão em assistente pessoal conversacional (plano do MiMo Flash; os documentos
do planejamento estão em [docs/](docs/)). O que mudou, em ordem de rodada:

- **R1/R2 — Roteador**: o funil `receberAviso` virou uma tabela de rotas declarativa
  (`roteador-avisos.js`), com testes golden cobrindo cada ramificação e log estruturado
  (`aviso: rota=... ms=... origem=...`).
- **R3 — Memória**: o balcão lembra do que foi falado (`conversa-avisos.js`, rolante cifrado,
  40 turnos, 7 dias) e recupera por assunto ("o que eu te falei da fatura"). `limpar contexto`
  apaga de verdade. Painel só vê metadados.
- **R4 — Notificações**: agrupamento por assunto (janela de 15 min), ordem de prioridade
  (prazos/remédio primeiro), digest do horário de silêncio (1 mensagem, 0 perda), preferências
  `aviso silencio TIPO 22-7` e `aviso limite TIPO N`.
- **R5 — Respostas**: catálogo único de ações sensíveis, `GUIA_RESPOSTA` nos prompts
  (tamanho pela complexidade, três contextos: dono, terceiros, JSON) e "não entendi" sempre
  com próximo passo.
- **R6 — IA com orçamento**: teto configurável por canal (ilimitado por padrão), cache de
  intenção isolado por canal/contexto (só reexecução fresca; nada de resposta pronta com dado
  velho; anexos/citações ficam fora), ack quando a IA demora, custo por canal em
  `registros/uso.jsonl` (campo `o`), métricas persistentes e roteamento de modelo por
  complexidade.
- **R7 — Proatividade**: alertas com freio (`proatividade.js`): janela do dono, teto diário por
  categoria, dedupe, enquete de descarte; follow-up de assunto aberto sem repetir pergunta.
- **R8 — Painel**: controle do assistente (ligar/desligar avisos, preferências, limpar conversa)
  delegando aos mesmos comandos do WhatsApp.
- **R9 — Segurança**: reautenticação ampliada (`/api/acao`, `/api/chat/limpar`), `.chave-memoria`
  fora do git, redação ampliada de cartões (e-mail/protocolo/endereço), token opcional
  `PONTE_TOKEN_LOCAL` no servidor 3999 (timingSafeEqual), painel só em 127.0.0.1 por padrão.

Como testar no WhatsApp: mande `ajuda`; peça algo e em seguida "e sobre aquilo?"; mande um
comando desconhecido (responde com próximo passo); `aviso limite resumos 2`; `lista de compras`.

## Revisão da R19 e rodadas R20–R24 (16/12/2026, Claude)

O que estava quebrado na R19 e como ficou:
- **Finanças**: `sintese-avisos.resumoFinanceiro` lia campos que `financas.saldos()` não tem (`emConta`, `conta`, `contabil`, `reservas`), e o saldo lido aparecia como "não informado". Além disso, `ponte.js` somava `banco.pendentes()` (transações a classificar) como "contas em aberto". Agora o assistente usa `financeiro-assistente.situacaoFinanceira({ contas })`, que reaproveita `contas.livre()`, `contas.projecao()` e `contas.doPainel()`, a mesma conta da aba Dinheiro. Cada fatura tem um estado (aberta, fechada, vencida, paga ou futura) e entra uma vez só. Dado indisponível não vira zero. "Quanto sobra?" é respondido sem IA.
- **Continuidade**: havia três causas. (1) `conversa-avisos.registrar()` descartava respostas com mais de 1200 caracteres e qualquer turno com "cartão", "pix", "código" ou "documento". (2) Sem `PONTE_SENHA` (o caso do S20), o armazenamento era `null` e a memória morria a cada publicação; agora existe uma chave local em `~/.ponte-contexto/.chave`. (3) O caminho analítico gravava antes da entrega e não registrava os turnos. Hoje todos os caminhos usam `continuidade()` e gravam só depois da entrega confirmada. Perguntas de continuação ("por quê?", "e a outra?") têm precedência sobre refazer o relatório.
- **Acompanhamentos**: `acompanhamento-pedido.js` separa entidade e condição e gera uma chave semântica. Os verificadores ficam em `acompanhamento-verificadores.js`: e-mail pelo id do Gmail, fatura pelo painel, encomenda, estoque e preço. O motor (`proatividade.js`) ganhou backoff, estado "indisponível" com motivo, histórico, deduplicação de novidade e migração de duplicados. A confirmação só sai depois da primeira verificação real.
- **Prioridades** (`prioridades.js`): ordena por gravidade, prazo e valor, e cada item traz um "porque". Emergências viram um alerta agrupado por dia.
- **Formatação e fuso**: acabou o corte em 4000 caracteres. A proatividade usa o dia e a hora de São Paulo.

Testes comportamentais: `teste-r20-financas.js` (com o `contas.js` real), `teste-r20-continuidade.js` (agente de produção, disco cifrado, nova instância), `teste-r20-acompanhamentos.js` (agente, motor e verificadores reais) e `teste-r21-prioridades.js`.

Limitações que continuam:
- A IA ainda é chamada por caminhos fixos (analítico, continuação, JSON de ações). Não existe um planejador genérico de ferramentas; a seleção de fontes é por palavras (R21 itens 5 e 6, parcial).
- O acompanhamento de encomendas de loja (Amazon, Mercado Livre, Shopee) depende de e-mails da loja no Gmail; não há rastreio pela API das lojas.
- O preço só é acompanhado para itens que já estão na lista de preços do estoque (`precos-estoque.js`, Amazon).
- O orçamento e o roteamento de modelos (R24) não foram revistos.
- O teste "coordenador: mantém os dois commits quando o Opus cai" falha fora do S20 por causa da versão do git (`unknown option 'quiet'`). Isso já acontecia antes destas rodadas.

## R25 do balcão (16/12/2026, Claude) — T-0255

- **Hora única** (`hora-sp.js`): dia, mês, períodos ("e amanhã?", "mês passado", "semana que vem",
  "na sexta", "dia 20/12") e datas legíveis pelo fuso real (Intl, America/Sao_Paulo). Prazo em ISO
  com hora é lido no dia de SP; o orçamento de IA vira o dia à meia-noite de SP (antes às 21h).
- **Finanças fora do ar** devolvem a forma completa com cada parte `indisponivel` e o motivo;
  `textoCurto` e prioridades não quebram mais em `s.livre.status`.
- **Sem corte silencioso**: fonte grande perde itens inteiros com a contagem anunciada
  (`sintese-avisos.compactar`); resposta só é cortada acima de 65000 caracteres; a análise vigente é
  guardada inteira; transcrição e leitura de documento sem o corte de 3000.
- **Planejador** (`planejador-consultas.js`): um catálogo de fontes (descrição, período, releitura,
  vocabulário com peso) e um plano explícito `consultar | explicar | outro` com fontes, período e
  `atualizar`. Pergunta complementar herda o plano anterior (guardado na análise, sobrevive a
  reinício) e troca só o que mudou. Quando as regras não têm confiança, a IA escolhe sobre o mesmo
  catálogo (JSON validado); se falhar, fica o plano por regras.
- **Fontes** (`fontes-balcao.js`, antes dentro do ponte.js): recebem `{ periodo, atualizar }`.
  Novas: `gastos` (por período, comparado com o período anterior) e `precos` (lista + ofertas dos
  mercados locais). `encomendas` junta Correios + pedidos registrados nas lojas + apps (na releitura).
  `financas` com "atualiza" relê o banco pela leitura única (`lerBancoUmaVez`, a mesma da rotina).
- **Contratos** (`contratos-fontes.js`): cada fonte é conferida na hora; formato inesperado vira
  indisponível com o motivo. `teste-r25-contratos.js` confere contra os módulos reais.
- **Casa nos acompanhamentos**: preço vem também das ofertas vigentes dos mercados locais (o aviso diz
  a loja); encomenda de loja usa os pedidos que a Casa registrou antes do e-mail; leitura velha da
  loja não gera aviso falso.
- **Modelos** (`ia-orcamento.js`): rotas `planejar`, `explicar`, `analisar`, `interpretar` com ordem
  de preferência, fallback pela lista inteira, métrica por modelo e rota (ok, erro, reserva, p50/p95)
  e teto de custo diário opcional (`tetoCustoDiaUsd`, lido do `registros/uso.jsonl`): no teto, tudo
  vai ao modelo econômico. No painel: Casa › Assistente.

- **Cruzamentos** (`cruzamentos.js`, R25c): conclusões que só aparecem juntando fontes, calculadas
  sem IA e com o motivo: oferta vigente para o que está acabando (`oportunidade`), contas e faturas
  antes da próxima entrada maiores que o saldo (`risco_caixa`, também vira alerta proativo uma vez
  por dia), reposição estimada acima do que sobra (`reposicao_acima_do_livre`) e categoria de gasto
  bem acima do período anterior (`gasto_acima_do_normal`). Entram nas pendências e na fonte `cruzamentos`.
- **Personalização** (R25c): "prefiro respostas curtas", "sempre em tópicos" e "sem emoji" vão para a
  memória do painel e valem em todas as análises e explicações do balcão. O planejador guarda o
  vocabulário do dono (`estado.assistenteVocabulario`): frase ambígua que a IA já resolveu não volta
  à IA.
- **R26 (auditoria da R25)**: afirmação ("gastei 50 no mercado", "paguei a luz") não é consulta; os
  termos do planejador casam a palavra inteira (radical só com `*`); um período herdado que já acabou
  não vale; o acompanhamento de preço compara a mesma embalagem; o risco de caixa conta as reservas
  livres e ignora saldo lido há mais de 48 h; as contas de um período que atravessa o mês leem os dois
  meses; planejar e explicar contam no teto por canal. Detalhes em `tarefas/T-0255.md`; matriz de
  frases em `teste-r26-matriz.js`.
- **R27 (regressões da R25/R26)**: o plano leva `filtros` até a fonte — e-mails por remetente,
  destinatário, assunto e tipo (busca real no Gmail, paginada; sem conector diz o motivo e a última
  consulta que funcionou) e preços por produto/variante; "atualiza os preços" relê na Amazon
  (`precosEstoque.atualizarAgora`, até 3 itens, respeitando bloqueio) e cada preço diz se o dado é
  atualizado, antigo, inexistente ou indisponível. Contas leem todos os meses da janela (até 24, com
  aviso), filtram também o mês inteiro e trazem totais da janela. Período futuro em finanças projeta
  o período pedido (`projecaoDoPeriodo`, mês sem lançamento fica em `naoCobertos`). "Esta semana" vai de
  segunda a domingo (a agenda olha de hoje em diante). O atalho do saldo só vale sem período passado,
  sem filtro e sem outro assunto. `consultarFontes` cancela a fonte no prazo (`sinal`) e devolve o
  estado de cada uma (ok, vazio, nao_configurada, tempo_esgotado, erro…). Ver `tarefas/T-0262.md`.
- **R28 (memória da conversa)**: a resposta entregue guarda a lista e o item em destaque;
  `conversa.referencia()` resolve "a segunda", "o último", "item 13" e "essa" antes da IA, e o prompt
  leva a "REFERÊNCIA RESOLVIDA". Resposta não entregue fica em `falhas` (a IA é avisada de que o dono
  não a viu). Resposta da ponte guardada até 8.000 caracteres. Ver `tarefas/T-0263.md`.
- **R29 (finanças canônicas)**: `situacaoFinanceira().metricas` é o dicionário único (saldo em conta,
  reservas, livre, compromissos, fatura atual, fechadas, próxima fatura, parcelas futuras, contas
  previstas, a receber), cada uma com definição, fonte no contas.js e snapshot; o balcão responde com
  ele. A fatura vale o total do banco (compras listadas são detalhe). Ver `tarefas/T-0264.md`.
- **R30 (pedidos complexos)**: fonte `cesta` em etapas (falta → custa → mercado → cabe no mês); plano
  com `intencao`, `ordenacao` e `refino` ("só de janeiro", "só o que está vencido", "agora só do
  Itaú"); "até sexta" é intervalo; "até o próximo pagamento" resolve pela próxima entrada de salário
  (`fontes.resolverPeriodo`). Ver `tarefas/T-0265.md`.
- **R31 (acompanhamentos)**: novo acompanhamento só fica `ativo` depois de uma leitura real; antes
  é `pendente` (falhou agora) ou `sem_fonte` (integração desligada), dito ao dono, e ativa sozinho com
  aviso único. "Para de acompanhar ele" usa o último citado (`proatividade.mencionar`). Ver
  `tarefas/T-0266.md`.
- **R32 (Casa e painel)**: a cesta usa `compras.itensACaminho()` e `consumo-previsao.prever()` (os
  mesmos da aba Casa), separa o que está chegando e não mistura variantes (moído × solúvel). A
  central mostra consultas recentes e saúde das fontes (`estado.assistenteConsultas` /
  `assistenteSaudeFontes`, só metadados). `contratos-fontes.VERSAO`. Ver `tarefas/T-0267.md`.
- **R33 (WhatsApp, voz e formatação)**: no máximo um aviso ⏳ por pedido, só após 3 s de silêncio
  (`pedidos-diretos.avisoEspera`); `renderWhatsapp` desmonta qualquer tabela e normaliza a marcação;
  `transcricao.normalizarTranscricao` faz a fala chegar ao planejador igual ao texto e descarta
  alucinações do ASR. Ver `tarefas/T-balcao-r33.md`.
- **R34 (desempenho e resiliência)**: métrica por tentativa (`ia-orcamento.tentativa`), níveis
  local/rápido/capaz, prazo por rota, disjuntor de 3 falhas seguidas e cache de 90 s das leituras
  (`cache-consultas.js`, apagado por "atualiza"). Ver `tarefas/T-balcao-r34.md`.
- **R35 (confiabilidade)**: prazo por pedido no número de avisos (15/20 min) com erro rastreável e
  fila andando; `pedidos-diretos.estadoExplicito`/`diagnostico`; central mostra pedidos por ID e a
  versão no ar. Ver `tarefas/T-balcao-r35.md`.
- **R36 (homologação)**: matriz com as mensagens do roteiro (`teste-r36-homologacao.js`); "vale
  mais" compara preço unitário, "resolver amanhã" lê também agenda e contas, "lembra que prefiro…"
  vira preferência. Relatório e pendências (R37+) em `tarefas/T-balcao-r36.md`.

Testes: `teste-r25-correcoes.js`, `teste-r25-planejador.js`, `teste-r25-contratos.js`, `teste-r25-personalizacao.js`, `teste-r26-matriz.js`, `teste-r27-regressoes.js`, `teste-r28-memoria.js`, `teste-r29-financas.js`, `teste-r30-complexos.js`, `teste-r31-acompanhamentos.js`, `teste-r32-casa-painel.js`, `teste-r33-whatsapp.js`, `teste-r34-desempenho.js`, `teste-r35-confiabilidade.js`, `teste-r36-homologacao.js`.
Fora do Termux, rode a suíte com `TZ=America/Sao_Paulo` (os testes antigos da proatividade usam o
horário local).

## 30. 16/12/2026 — ofertas e preços só pelos apps do celular (Parte B) e pendências da Casa (Parte A)

Pedidos do dono: "eu não quero mais que use o whats e sim os apps tanto para os mercados quanto para as lojas ml amazon e shopee" e "colocar um botão para poder pedir atualização dos valores tanto dos apps de compra quanto dos apps de mercado".

- **Fontes**: mercados pelos apps do Fort (Clube Mais), Catarinão e Brasil Atacadista; lojas pelos apps da Amazon, Mercado Livre e Shopee. Saíram o grupo do WhatsApp do Catarinão (`ofertas.tique`), o contato do Brasil Atacadista, o encarte do site do Fort (`lerFort`), a rotina antiga `ofertas-apps`, a busca da Amazon pelo site (`compras.amazonPrecos`) e a rotina de 30 min dos produtos acompanhados (`mercado.tique`). O histórico antigo não foi apagado; `ofertasParaCasa` mostra só `origem: 'app'` quando `ofertasMercado.somenteApps`.
- **Módulos**: `marketplaces/apps-leitores.js` (funções puras: tela do Android → produtos), `marketplaces/apps-celular.js` (ADB: abre, rola, lê; `comTela` com brilho mínimo, HOME e SLEEP no fim, uma leitura por vez), `apps-casa.js` (fila única do celular, horários, `atualizar(alvo)`, `procurar(termos)`, `buscarItem`, aviso de preço bom, quadro do painel, conexões), `medida-preco.js` (kg, litro, pacote e kit).
- **Horários** (Brasília, editáveis em Robô › Assistente): mercados 7h/12h/18h, lojas 9h/14h/20h. `appsCasa.tique()` roda a cada minuto e dispara cada horário uma vez, até 3 h depois.
- **Fila**: um app por vez; o que o dono pede (WhatsApp, botões, "Buscar preço online") entra na frente do automático; pedido repetido não duplica. `precosEstoque` e `mercado` buscam pelos apps com `buscarItem(item, { registrar: false })` para não guardar o preço duas vezes; a leitura automática das lojas passa o preço aos produtos acompanhados (`mercado.receberDosApps`), que conferem o preço-alvo.
- **Comandos**: "procura/pesquisa/quanto está/acha promoção de X" só vão para os apps quando X parece produto (`apps-casa.pareceProduto`): "quanto está o dólar", "pesquisa 3", "procura o e-mail…", "procura contato…" e "pesquisa X nas 3 lojas" seguem para os comandos de antes.
- **Aviso de preço bom**: abaixo do menor dos 90 dias ou 15% abaixo do que ele paga nas notas, mesma medida, kit por unidade; privado pelo número de avisos, a qualquer hora, com o teto diário de `proatividade.tetoDe`.
- **Folhas de pagamento (Wiipo, 23/12/2026)**: `marketplaces/app-wiipo.js` lê no app `com.wiipo`, só com os toques de `TOQUES`; `leitor-motor.js` faz a conferência diária das 06:30 (alvo `folha`), que é só a lista quando não há nada novo e dá a vez aos mercados entre uma folha e outra; `folha-leitura.js` (Ponte) acrescenta no `folha.json` pelo contrato de `folha.js` e avisa folha nova e login vencido, uma vez. Folha que não fecha em centavos não entra. Os resultados com valores ficam em `leitor/resultados/` (600, 14 dias), nunca no log. Prova no aparelho, sem valores: `node s20/provar-wiipo.js`.
- **Nunca nos apps**: login, senha, carrinho, compra, pagamento. O código confere o pacote em primeiro plano antes de tocar (o aviso "Instalar agora" do Samsung reinicia o celular).
- **Tela virtual**: `cmd display` deste Android 15 não cria tela virtual; ficou a tela física no brilho mínimo, apagada no fim.
- **Parte A (Casa)**: preço por kg/litro e pacote (A1, A2); Economia conta cada nota como uma compra e explica o zero (A3); números do painel batem com o que está listado (A4); manutenção sem "em dia" falso (A5); "parece ser o mesmo" com botão de juntar e "Pôr no estoque" (A6); entregas com produto, loja e data em vez do código (A7); corretor de nome sem IA, com confirmação no WhatsApp só para erro de digitação (A8, `casa-produtos.js`); apelido de loja "Mercado perto de casa" no histórico, gastos, Economia e nota nova, só na exibição (A9).
- **Testes**: `teste-apps-lojas.js` (Parte B) e `teste-casa-pendencias.js` (Parte A), sem depender do celular. Telas gravadas em `testes/telas-apps/` (sem dado pessoal).

## 31. 17/12/2026 — tudo pelos apps, sem site e sem carrinho das lojas

Pedido do dono: "todo contexto agora precisa rodar nos aplicativos nao é para  usar mais site nem na amazon, por enquanto não vamos por nos carrinhos das lojas somente enviar link e salvar ele no painel".

- **Lojas**: busca e preço pelos apps; carrinho: não por enquanto, a Ponte salva o link; pedido e pagamento: o dono, no app da loja; rastreio: apps e Gmail.
- **`compras.js`**: opção `siteDasLojas` (falsa por padrão). Sem ela o navegador das lojas não é criado nem usado, mesmo se for passado. `comandoAoVivo` (carrinho, "mais barato na Amazon", "nas três lojas"), `amazonDaFoto` e `buscarAoVivo` chamam `procurarNosApps` (= `appsCasa.procurar`). As operações de carrinho externo, checkout, cupom, cesta, edição, sessão e oferta ao vivo devolvem `FRASE_SEM_SITE`.
- **`ponte.js`**: saíram as rotinas `acompanhar-pedidos-loja` e `sessoes-lojas`.
- **`links-compra.js`**: `estado.linksCompra` (até 200; mesmo produto + loja atualiza e guarda o preço antigo). Link do produto se o app deu (`p.link`, `p.url` ou texto de compartilhar), senão a busca da loja com o título exato; o tipo vai na resposta.
- **`apps-casa.procurar(termos, { origem, carrinho, lojas })`**: melhor de cada loja (`porLoja`), salva os links e responde "Salvei no painel, em Casa › Links para comprar."; com `carrinho`, diz uma vez "Não ponho no carrinho por enquanto; deixei o link salvo no painel."
- **Painel**: aba Casa › Compras e entregas › Links para comprar (`painel-casa` ações `linkMarcar` e `linkColar`); as rotas do site respondem 409 com a frase; os botões do site só aparecem com `siteDasLojas`.
- **`mercado.js`**: `guardarDoApp` monta o link; o aviso de preço-alvo salva e manda o link. Com `buscarNosApps` (sempre na ponte), o caminho do Claude com WebSearch/WebFetch e `conferirLinks` não rodam.
- **Parado, não apagado**: `marketplaces/navegador.js`, `lojas.js`, `perfis-*.js`, sessões e cookies.
- Testes: `teste-apps-sem-site.js`.


## 32. 17/12/2026 — revisão dos apps: todas as promoções, Jornal/encarte e menor preço

Pedido do dono: ler todas as promoções que não são dos jornais, ler a aba Jornal/encarte dos três mercados locais, pegar os menores preços nos três apps de marketplace e não pesquisar preço fora deles; se possível sem acender a tela.

- **Mercados locais**: `marketplaces/apps-celular.js` deixou de ler só uma tela. Fort lê Promoções › Todos e Clube Mais; Catarinão entra em **Em Promoção** (não fica só nos Indicados); Brasil Atacadista percorre todas as **Guias** de Descontos. A rolagem vai até o fim (limite de segurança de 150 telas), sem repetir oferta.
- **Jornal/encarte**: as três abas são imagens (Fort › Folhetos, Catarinão › Encartes, Brasil › Jornal). O leitor abre o encarte, tira print das páginas e `apps-casa.jobMercado` passa cada print por `lerOfertasDaImagem` (visão da estação de IA, OCR como reserva); as ofertas entram no mesmo histórico `origem: 'app'` e o print é apagado depois. `lerImagem` é injetável nos testes.
- **Marketplace**: as buscas dos três apps vão ordenadas por menor preço (Amazon `s=price-asc-rank`, Mercado Livre `_OrderId_PRICE`, Shopee `sortBy=price&order=asc`). O casamento item × anúncio aceita alternativas ("leite em pó ou líquido"), ignora conectores e palavras genéricas, e bloqueia eletrodomésticos/utensílios (ex.: "cozedor de ovos" não é "ovo").
- **Só os três marketplace**: o painel **Comparar lojas** sempre usa `/api/compras/pesquisa` (apps) no modo sem site; não mostra mais links de site/Google Shopping; `capacidades()` não lista Google no modo apps; `compras.buscar` não devolve links externos. No agente, pergunta com "?" não manda mais preço para a internet (`pesquisaDeProduto`) e o prompt de busca na web não pede preço.
- **Tela**: testado com a tela apagada: `am start` não acorda o aparelho e o `uiautomator` só devolve a tela de bloqueio/notificações; portanto continua acendendo no brilho mínimo e apagando no fim. Não há tela virtual neste Android 15.
- Testes: `teste-apps-lojas.js` cobre abas, Jornal/encarte e ordenação; `teste-apps-sem-site.js` cobre preço sem internet; `teste-casa-textos.js` cobre painel sem links de site.

## 33. 17/12/2026 — confirmações de toque (enquete) em vez de código digitado

Pedido do dono: as confirmações precisam permitir reagir sem digitar o código.

- **`agente.js`**: `pedirConfirmacaoAcao` manda uma enquete no mesmo canal (`✅ Confirmar` / `❌ Cancelar`) quando o responder oferece `.enquete`. O id da enquete fica ligado à autorização (`autorizacoes-diretas.vincularEnquete`); o voto passa por `confirmacaoPorVoto` e segue o mesmo consumo único, revalidação do registro e prazo de 5 min. Sem enquete disponível, cai no texto com *confirmar operação CÓDIGO*.
- **`avisos.js` / `pedidos-diretos.js` / `ponte.js` / `roteador-avisos.js`**: o responder do número de avisos ganhou `.enquete` (Baileys e WhatsApp Web) e a propriedade atravessa os wrappers até o pedido; o voto é tratado em `aoVotar` antes do Claude. Um toque de origem diferente não encontra a autorização.
- **`compromissos.js`**: `agendamento` também manda enquete (*Confirmar* / *Cancelar*) e `votarConfirmacaoAgendamento` resolve o toque, mantendo o comando digitado como reserva.
- **Testes**: `teste.js` ganhou casos de vínculo da enquete à origem, confirmação/cancelamento por voto e agendamento por enquete; suíte em `TZ=America/Sao_Paulo` verde (2 falhas antigas de fuso horário sem o TZ).

## 34. 17/12/2026 — Casa UX37–UX44: ficha canônica, preços, orçamento, apps e telas

Pedido do dono: "Leia integralmente o documento tarefas/T-0235-ux-revalidacao-4-causa-raiz.md e execute as rodadas UX37 até UX44."

- **Ficha canônica**: `apps-casa.js:fichaCanonica` e `extras.js:listaEstoque` usam a mesma marca/pacote; estoque explícito prevalece, vigia só completa vazio. Conflitos vão para `conflitos` e bloqueiam recomendação em painel, ofertas, links e WhatsApp. `dadosDoItem` separa quantidade disponível de tamanho do pacote; `painel-casa.js:editarProdutoDoCasa` invalida a cotação preservando o histórico.
- **Ofertas locais**: `ofertas.js:classificarOferta` recebe `motivoEstruturado` de `apps-casa.js`; identidade vem antes da medida. Produto diferente é incompatível e fica fora de itens/detalhes/alternativas/filtro; variante indefinida ou cadastro sem tamanho vira `conferir` com motivo `Tamanho desejado não definido`; anúncio sem medida usa `Medida do anúncio não informada`; `encaixaOferta` é adaptador compatível e `ofertasParaCasa` separa reposição confirmada de alternativa a conferir. Comparação online exige identidade dos dois anúncios.
- **Preços**: `precos-estoque.js:classificarCotacao` valida preço finito >0, loja reconhecida, data e janela de 24 h e estados `compativel`/`kit`/`anterior`/`legado`/`invalida`. Kit mostra preço de referência, mas fica fora de `precoUsavel`, do plano e da cobertura exata. Histórico só mistura o mesmo anúncio/embalagem e exibe origem, medida e hora real; `mercado.js`/`painel-casa.js` marcam leitura de site antigo como `historico_externo`/`legado`, sem preço atual nem alerta.
- **Orçamento**: `orcamento.js:doPainelMes` inclui só escopo doméstico comprovado (área casa, NF vinculada ou tabela de categorias domésticas aprovadas); combustível, lazer etc. ficam fora e gasto sem escopo vai para **a classificar**. O mesmo conjunto deduplicado alimenta total, categorias, fontes e detalhes; `definir` valida mês 01–12/BRL e pedido sem etapa comprovada não vira pago.
- **Apps**: `apps-casa.js:painel` devolve por fonte tentativa, último sucesso, tipo/resultados do ciclo, itens compatíveis, item corrente, fila real e próxima leitura; falha não reescreve sucesso. A UI mostra esse quadro antes da grade nas abas de ofertas/preços e unifica **Fontes e avisos** com as seis fontes.
- **Telas**: `painel-web/app.js`/`app.css` mantêm três seções/subrotas, cartões com pacote/preço unitário/total/frete, ações dentro do cartão, links vazios apontando para Preços com loja/tipo reconhecidos, carrinho condensado com quantidade a confirmar sem histórico, capacidades em duas listas, entregas sem triplicar, Gmail "não consultado nesta sessão", prazo manual x loja, breadcrumb **Encomendas / Pedido**, breakpoints 320–1440, títulos sem corte, foco/toque e temas claro/escuro.
- **Testes**: `teste-t0235-ux37.js` a `teste-t0235-ux44.js`; suíte completa em `TZ=America/Sao_Paulo` no S20/worktree: **1177 testes, 195 pass, 0 fail, 982 skip (fatias), exit 0**. Relatório e handoff em `tarefas/T-0235-ux-execucao-ux37-44.md` e `tarefas/T-0235-ux37-44-handoff.md`.
- **Pendente de homologação**: teste DOM renderizado em browser autenticado com screenshots desktop/mobile (320/360/390/430/768/1024/1440) claro/escuro, iPhone real e smoke somente leitura em produção após publicação; não declarar a Casa concluída só por testes unitários.


## 35. 17/12/2026 — homologação financeira Dinheiro FIN01–FIN12

Pedido do dono: ler e executar `tarefas/homologacao-financeira-dinheiro-2026-12-17.md`.

- **FIN01/02 (contrato monetário e visão)**: `contas.livre()` é o snapshot único: **Disponível agora** = saldo em conta corrente (A); reservas (B) separadas, bloqueadas/ignoradas não são livres; patrimônio = conta + reservas; compromissos brutos (D); margem (E) = conta − brutos, podendo ser negativa; garantia só por ID de conta/cartão, com `margemComGarantia` explicativa sem assumir liquidação. `cartoes.montarCartao` preserva total explícito e parcelas uma vez, evita crédito fictício com saldo zero/ambíguo, separa crédito comprovado e usa centavos. `financeiro-assistente` expõe as mesmas métricas e snapshot.
- **FIN03 (calendário)**: `projecao` parte do saldo em conta (reservas não somam), usa America/Sao_Paulo, não joga fatura de janeiro em dezembro, deixa vencidas visíveis com `saldoConservador`, e `agenda` agrupa hoje/vencidas/até fim do mês/próximos 30/próximo mês sem dupla soma; fatura sem total explícito é `estimada`.
- **FIN04 (contas/recorrência)**: séries param no total; conta integrada não é apagada/editada/desativada; cobertura de cartão é por competência (`C.coberturaCartao`) e não esconde janeiro sem prova; baixa conciliada preserva `conciliado`/`valorBanco`/`evidenciaBanco` e não é desfeita manualmente.
- **FIN05/06 (extrato e banco)**: `financeiro-consolidado` separa caixa e competência, trata transferência própria por par/rótulo, salário com evidência apesar de nome próprio, pagamento de fatura por cartão (cobertura parcial explícita), estornos por ID e notas duplicadas; `fluxo.saldosPorMes` distingue zero confirmado/sem dado/parcial/negativo/aproximado, separa empréstimo recebido de renda recorrente e expõe ponte com diferença desconhecida.
- **FIN07/08 (gastos e parcelas)**: categorias normalizadas PT-BR, totais bruto/estorno/líquido, pendências/vínculos recolhíveis e escopo explícito do gráfico; parcelas futuras por compra preservam duas compras idênticas legítimas e declaram total/truncamento.
- **FIN09/10/11 (financiamentos, UX e fontes)**: todos os contratos lidos são preservados; contrato funciona sem cartões e ausente não vira zero; UI mostra Disponível agora com sinal, textos neutros, formulário inequívoco, retorno contextual e breakpoints 320–1440; leituras têm estado atual/desatualizado/erro/nunca lido, últimos dados bons preservados e respostas determinísticas com riscos separados.
- **Cartões — estorno e pagamento antecipado (17/12/2026, pedido do dono)**: `cartoes.js` separa estorno (`operationType: ESTORNO` ou "estorno" no texto, inclusive "Pagamento recebido via Estorno – LOJA") de pagamento de fatura; o par compra+estorno sai do ciclo aberto e não abate fatura fechada. `financas.cartoes()` lê os pagamentos de fatura do extrato da conta quando o item tem um banco e um cartão; pagamento após o fechamento que não casa com fatura fechada quitada vira `pagamentoAntecipado`. A conferência expõe `pagamentoAntecipado` e `comprasNaoDetalhadas` (`total do provedor − compras listadas + pagamento antecipado`): a tela mostra as duas parcelas em vez de chamar tudo de "compra não detalhada". Fixture real anonimizada em `teste-fin-cartoes.js` cobre isso e a integração Pluggy→cartões→painel.
- **Dinheiro — faturas pagas na lista (17/12/2026, pedido do dono)**: as faturas de cartão pagas confirmadas pela API (`faturasPagas.itens` em `contas.doPainel`) agora aparecem como linhas na lista de **Conferir meses anteriores**, em **Já pagas e recebidas** e em **Próximo mês**, com data, conta, descrição e valor em vermelho; o totalizador continua somando contas + faturas e a contagem do título inclui as faturas. Regressão em `teste-fin-totais.js` renderiza a lista e confere que os itens do mês entram nela.
- **FIN12/verificação**: `teste-financeiro-homologacao.js` cobre FIN01–FIN11; suíte única em `TZ=America/Sao_Paulo TESTE_PROCESSOS=1` passou com **1204 testes, 1200 pass, 0 fail, 4 skip (ambiente)**. Relatório e handoff em `tarefas/T-FIN-homologacao-dinheiro-2026-12-17.md` e `tarefas/T-FIN-homologacao-handoff.md`. Homologação visual real em browser/iPhone e smoke read-only em produção continuam pendentes; não foi executada escrita, pagamento ou PIX reais.
