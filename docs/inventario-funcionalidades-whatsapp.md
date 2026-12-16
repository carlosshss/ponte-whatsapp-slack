# Inventário de funcionalidades — número de avisos (WhatsApp)

> Documento de análise (etapa 1 do planejamento da refatoração). **Somente leitura**: nada aqui foi
> implementado; nenhum código foi alterado.
>
> **Versão analisada:** `master` @ `dc7a87c` (15/12/2026, 13:11 -0300).
> As referências `arquivo:linha` valem para essa versão.
> ⚠️ O worktree de trabalho `C:\Users\Carlos Henrique\ponte-work\0007` (branch `t/0007-claude` @ `7f0700f`,
> 13/12/2026) está **714 commits atrás** do `master` e **não** deve ser usado como fonte de referências.
> Um snapshot somente-leitura do `master` foi usado na análise
> (`AppData\Local\Temp\opencode\master-snapshot\src`).
>
> Convenção: **[comprovado]** = verificado no código; **[hipótese]** = precisa de verificação em produção
> ou em teste dedicado.

---

## 1. Papel do número de avisos

O número de avisos é um **segundo WhatsApp** (WhatsApp Business) usado só para a ponte falar com o dono:
avisos, lembretes, resumos, enquetes de toque — porque o WhatsApp não notifica mensagem que se manda para
si mesmo (`avisos.js:1-5`, `LEIAME.md` §5q).

Depois do modo **balcão** (`avisosOperacoes`) e do **Claude primeiro** (`avisosClaudePrimeiro`), o mesmo
número virou a porta de **operações do dia a dia**: o dono escreve ou fala ali e a resposta sai no próprio
número (`ponte.js:2052-2268`).

Regras de canal (`canais.js:34-47`): `grupo` = "Meu" (painel/admin), `avisos` = balcão (operações),
`slack` = espelho e aprovações.

---

## 2. Portas de entrada e caminhos até os módulos

| Porta | Caminho | Referência |
|---|---|---|
| Texto/áudio/foto do dono no nº de avisos | `avisos.aoReceber` → `receberAviso` → (Claude primeiro / menu / cadeia) | `ponte.js:2052`, `avisos.js:157` |
| Toque numa enquete/menu | `avisos.aoVotar` → `menu.tocar` / `compromissos.tocar` / `comandoGrupoTeste` | `ponte.js:1998-2049`, `avisos.js:160-166` |
| Menu de toque (`menu.js`) | `menu.cmd` → `comandoGrupoTeste` + ações diretas `f.*` | `ponte.js:2814`, `ponte.js:2839-2874` |
| Grupo "Meu" | `agente.aoMensagem` → `canais.decidirMeu` → `comandoGrupoReal` | `ponte.js:1736`, `agente.js:942-944` |
| **Cadeia de comandos** | `comandoGrupoReal` com 22 despachantes em `||` | `ponte.js:405-451` |
| Painel web (3998) | `criarPainel` recebe `tiposAvisos`, `entregaAvisos`, `moverNotificacao`, `agenda`, `compras`… | `ponte.js:2496-2535` |
| Notificação interna → mensagem | `avisar(texto, tipo)` → `avisos.enviar` (lote do minuto) | `ponte.js` (helper `avisar`), `avisos.js:516` |

### 2.1 Cadeia de comandos (ordem exata, `ponte.js:429-450`)

`agente.comandoMeta` → `barbeiro` → `statusIA` → `melhorias` → `acompanhamento` → `opcoes` → `banco` →
`avisos` → `lembretes` → `compromissos` → `empresas` → `busca` → `contas` → `compras` → `extras` →
`ofertas` → `encarte fort` → `bemestar` → `mercado` → `grupos` → `financas` → `caixa`.

Antes dela, `comandoGrupoReal` ainda trata, nesta ordem (`ponte.js:409-427`): memória do robô
(`memoriaRobo.anotar`), robô aspirador (`robo-comandos`), e-mail (`email.comando`), consulta de WhatsApp
(`consultaWhatsApp`), compra viva (`compras.comandoAoVivo`), tradução de frase do dia (`intencoes.traduzir`,
com recursão) e `balanço`.

> A ordem é um **ponto de atenção**: o primeiro módulo que devolve algo verdadeiro ganha a mensagem.
> `caixa` (só `ler emails`) é o último; `financas` vem depois de `grupos`.

---

## 3. Inventário por domínio

Legenda: **Alcance** — `direto` = comando digitado/falado no nº de avisos ou toque; `indireto` = só pela
IA (`agente.pedidoLivre`/`comandoMeta`); `passivo` = reage a evento, não a comando; `não` = sem entrada.

### 3.1 Financeiro e contas

| Arquivo | Entrada(s) | Chamado por | O que faz | Alcance | Painel |
|---|---|---|---|---|---|
| `financas.js` | `criarFinancas:63`, `comando(t):352`, `textoBalanco:365` | cadeia `ponte.js:449`, `balancoFinanceiro` `ponte.js:453-465` | Pluggy/Tuya/Mapas: saldo, extrato, assinaturas, energia, balanço; nunca movimenta dinheiro | direto (`saldo`, `extrato`, `assinaturas`, `energia`, `balanço`) | sim |
| `banco.js` | `criarBanco:10`, `comando(t):313`, `janelaDeLeitura` (export `:364`) | cadeia `ponte.js:435`, toque "saida N …" `ponte.js:2022` | Saídas sem explicação viram pedido de categoria | direto | sim (`painel-casa.js:35,210`) |
| `contas.js` | `criarContas:50`, `comando(t):802` | cadeia `ponte.js:441`, menu `f.*` `ponte.js:2842-2847` | Contas fixas, lançamentos, projeção, vencimentos | direto | sim |
| `contas-busca.js` | `criarBusca:96`, `aoReceber:313`, `comando(txt):394` | cadeia `ponte.js:440`, mensagem de contato `ponte.js:1300`, toque `ponte.js:2032` | Busca conta por e-mail; se não vier, pede à empresa no WhatsApp | direto + passivo | sim |
| `faturas.js` | `aoReceber:28` (sem `comando`) | `ponte.js:1300` | Lê fatura/boleto recebido e vira prazo | passivo | não |
| `caixa.js` | `criarCaixa:9`, `comando(t):44` | cadeia `ponte.js:450` | Gmail: contas → prazo, rastreio → encomendas, assinaturas | direto (`ler emails`) | não |
| `cartoes.js` | `montarCartao`, `nomeLoja`, `somaMeses` (`:165`) | `contas.js:424`, `financas.js:143` | Visão "próxima fatura" da Pluggy | não (biblioteca) | indireto |
| `cripto.js` | `cifrar`, `decifrar`, `lerSegredos`… (`:80`) | `financas.js:15`, `google.js:12`, `ia-externa.js:9`, **`avisos.js:271/284`**, `avisos-adiados.js:4`, `autorizacoes-diretas.js:5`, `pedidos-arquivos.js:5`, `memoria-preferencias.js:4`, `contexto-direto-disco.js:3`, `compras-mercado-livre-*` | Cofre de segredos (DPAPI/AES) | não | não |
| `empresas.js` | `criarEmpresas:37`, `comando(t):86`, `comandoDoToque:106` | cadeia `ponte.js:439`, toque `ponte.js:2012/2029` | Protocolos, cobrar resposta, alerta de golpe; nunca responde sozinho | direto | não |
| `fort.js` | `lerEncarte:81` | `ponte.js:2554-2558`, gatilho `ponte.js:445` | Baixa e lê o encarte do Fort (PDF→PNG→OCR) | direto (`encarte fort`) | não |

### 3.2 Agenda, compromissos e lembretes

| Arquivo | Entrada(s) | Chamado por | O que faz | Alcance | Painel |
|---|---|---|---|---|---|
| `compromissos.js` | `criarCompromissos:91`, `comando(t,bruto):614`, `tocar`, `agendamento`, `lembreteNatural` | cadeia `ponte.js:438`, `aoReceber` `ponte.js:2220/2233`, toque `ponte.js:2019` | Lembretes, mensagens agendadas, prazos, aniversários, manutenção, não perturbe, resumo do dia | direto | sim (`agendaPainel`, `acaoPainel`) |
| `lembretes.js` | `criarLembretes:16`, `comando(t):51` | cadeia `ponte.js:437`, enquete remédio `ponte.js:2279`, toque `tomei/bebi` `ponte.js:2046-2048` | Só o remédio da manhã (repete até responder) | direto | não |
| `barbeiro.js` | `criarBarbeiro:96` (recebe `agenda`), `comando(t,bruto):588`, `tocar` | cadeia `ponte.js:430`, toques `ponte.js:2034-2039` | Corte de cabelo: horários, marcar/cancelar | direto | não |
| `agenda.js` | `criarAgenda:9` (`buscar/total/importar`) | `agente.js` (`d.agenda`) via `comandoMeta` | Agenda de contatos (.vcf/.csv) | indireto | não |
| `tempo.js` | `previsaoDoDia` (`:17`) | `ponte.js:2636` | Previsão do tempo no resumo | não (rotina) | não |

### 3.3 Saúde e bem-estar

| Arquivo | Entrada(s) | Chamado por | O que faz | Alcance | Painel |
|---|---|---|---|---|---|
| `bemestar.js` | `criarBemEstar:19`, `comando(t,bruto):99`, `registrarTexto`, `registrarFoto` | cadeia `ponte.js:446`, foto/texto `ponte.js:2128/2237/2267`, enquete de água `ponte.js:2294-2298` | Calorias (foto/áudio/texto) e lembrete de água | direto | não |
| `saude.js` | `criarRegistro:23`, `dia`, `hhmm`, `cuidarDaSessao`, `limiteDeUso` | `ponte.js:29` + 15 consumidores de `dia()` | Registro diário, sessão/backup, testes no reinício | não (infra) | não |

### 3.4 Compras, mercado e pesquisa

| Arquivo | Entrada(s) | Chamado por | O que faz | Alcance | Painel |
|---|---|---|---|---|---|
| `mercado.js` | `criarMercado:31`, `comando(t,bruto):513`, `registrarFoto/Nota` (com `autorizado`) | cadeia `ponte.js:447`, legendas `ponte.js:2116/2124` | Vigia de preço, busca online, alvo de preço | direto | sim |
| `ofertas.js` | `criarOfertas:143`, `comando(t):254`, `periodoOfertas`, `lerOfertasDaImagem` | cadeia `ponte.js:444`, `aoGrupo/aoDireto` `ponte.js:1986/1993` | Encartes/grupos de mercado → produto+preço | direto | sim |
| `investigar.js` | `criarInvestigador:149`, `comando(t, origem):524` | `agente.js:771` (`comandoMeta`) → cadeia `ponte.js:429` | Pesquisa longa com relatório em PDF | direto (`pesquisas`, `pesquisa N`) | não |
| `extras.js` | `criarExtras:53`, `comando(t,bruto):343` | cadeia `ponte.js:443`, menu `f.*` `ponte.js:2851-2854` | Gastos, limites, estoque, vigia de anúncio, encomendas, comparação | direto | sim |
| `compras*.js` (17 arquivos + `compras.js`) | `compras.comando`, `comandoAoVivo`, `amazonDaFoto` | cadeia `ponte.js:420/442`, `aoReceber` `ponte.js:2074/2120/2239` | Carrinho Amazon/ML, pesquisa, custos, cashback, sincronização | direto | sim |
| `documentos.js` | `criarLeitorDeDocumentos:49`, `INSTRUCOES_LEITURA` | `agente.js:207` | Lê anexos com Claude e cacheia | indireto | não |
| `google.js` | `criarGoogle:16` (`configurado/emails/criarEvento`) | `ponte.js:2283,2360,2605,2642` | OAuth Google (Agenda/Gmail/Drive) | não (integração) | indireto |

### 3.5 E-mail e acompanhamento de assuntos

| Arquivo | Entrada(s) | Chamado por | O que faz | Alcance |
|---|---|---|---|---|
| `email.js` | `email.comando(orig, origem)` `ponte.js:416`, `comandoDoToque` `ponte.js:2026` | cadeia | Procurar, escrever, responder e acompanhar e-mails | direto |
| `acompanhamento.js` | `criarAcompanhamento`, `comando`, `registrar`, `tique` | `ponte.js:2342`, `revisarAvisos` `ponte.js` (timer 60 s) | Acompanha respostas de contatos e retoma pedido | direto + automático |
| `caixa.js` | ver §3.1 | | Caixa do Gmail virando prazo/encomenda | direto |

### 3.6 Agentes de desenvolvimento, GitHub e publicações

| Arquivo | Entrada(s) | Chamado por | O que faz | Alcance |
|---|---|---|---|---|
| `melhorias.js` | `criarMelhorias:106`, `comando(t,bruto):574`, `tocar`, `peloPainel` | cadeia `ponte.js:432`, toque `ponte.js:2044`, painel `painel.js:1049` | Pedidos de mudança com cópia de teste e fila de publicação | direto (avisos do processo **só no grupo Meu**) |
| `agentes.js` | `criarAgentes:52`, `registrar:144` | `zap.js:569`, `ia.js:194`, `vigia.js:272`, painel | PID/log/reinício dos processos | não (painel) |
| `publicar.js` | `vai`, `LOCAL`, `resgatar` (`:153`) | executado por `publicador-chat.js:91` | Instala código no S20 (fila de publicação) | não (proibido para IA) |
| `fila-publicacao.js` / `publicador-chat.js` / `edicoes-chat.js` | CLI/fila | painel (`filaPublicacao`) | Fila de publicação e edição via Chat | indireto (painel) |
| `autocorrecao.js` | `criarAutocorrecao:33`, `registrar:57` | `ponte.js:1203-1204,1935,1940` | Aprende formatos desconhecidos do WhatsApp | automático |

### 3.7 Automações, agendamentos e notificações

| Arquivo | Entrada(s) | Chamado por | O que faz | Alcance |
|---|---|---|---|---|
| `avisos.js` | `criarAvisos:27`, `enviar:516`, `enquete:567`, `telaMenu:579`, `comando:607`, `direto:661`, `arquivoDireto:667`, `entregarPesquisaDireta:103` | `ponte.js:1973` | Motor do canal: lote do minuto, fila cifrada de reenvio, enquetes, histórico de entrega | núcleo |
| `avisos-baileys.js` | `criarMotorBaileys` | `avisos.js:122` | Motor Baileys (sessão, envio, toque, grupos) | núcleo |
| `avisos-adiados.js` | `criarAvisosAdiados` | `avisos.js:501` | Fila de avisos adiados no "não perturbe" | automático |
| `caixa-avisos.js` | `criarCaixaAvisos` | `avisos.js:34` | Caixa de notificações do painel (ler/adiar/resolver/arquivar) | painel |
| `recibos-avisos.js` | `criarRecibosAvisos` | `avisos.js:32` | Confirmação de entrega por id de mensagem | automático |
| `notificacoes-agrupar.js` | `agruparEventos:12`, `ehAvisoDeTeste:35` | painel | Agrupa eventos repetidos em 6 h | painel |
| `alertas-proativos.js` | (8,5 KB) | painel (`mostrarAlertasProativos`) | Alertas proativos | painel |
| `canal-dono.js` | `criarCanalDono`, `desativarGrupo` | `teste.js:8768/8797` | Canal do dono (unificação avisos/grupo) | [hipótese] em uso parcial |
| `agendador.js` | `rotinas.incluir` | `ponte.js:2362-2364,2537,2545,2271-2272` | Substituiu os `setInterval` (banco, contas, busca, extras, grupos) | automático |
| `notificar.js` | `notificarWindows` (`:30`) | `ponte.js:229,1805,1891,1940,2582,2587,2669` | Toast no Windows (sem efeito no S20) | automático |
| `webhook.js` | `criarReceptor:65` | `ponte.js:2369-2381` (só com `PONTE_PLUGGY_WEBHOOK_SECRET`) | Webhooks da Pluggy → rotina `banco` | automático |
| `vigia.js` | `criarVigia:52`, processo `:273` | processo próprio | Saúde/Healthchecks/auto-cura | não (processo) |
| `s20-atualiza.js` | script único | ninguém | one-off que **escreve em `estado.json`** | risco |

### 3.8 Integração e configuração pelo painel

| Arquivo | Entrada(s) | O que faz |
|---|---|---|
| `painel.js` | `criarPainel:29` (recebe `tiposAvisos`, `entregaAvisos`, `moverNotificacao`, `memoria`, `edicoesChat`, `filaPublicacao`, `diagnostico`, `aparelho`, `remoto`/TOTP) | Servidor 3998, login/sessão/2FA, abas Usuário/Dinheiro/Hoje/Casa/Robô |
| `painel-casa.js` | `criarPainelCasa:23` (`mostrarGastosParecidos`, `mostrarAlertasProativos`, ações de conta) | Dados e ações de casa |
| `painel-login.js`, `painel-sessoes.js`, `painel-reautenticacao.js`, `painel-acesso-remoto.js`, `painel-trabalho.js`, `painel-visual.js`, `painel-documentos.js`, `painel-matriz.js` | endpoints | Login, sessões, reautenticação, acesso remoto, trabalho em fila, visual, documentos, matriz de permissões |
| `senha-painel.js` | CLI | Define a senha do painel (scrypt hash) |
| `painel-web/` (`index.html`, `app.js`, `app.css`, `tema.js`, `manifest.webmanifest`) | front | SPA do painel |
| `opcoes.js` | `comando(t)` | Liga/desliga respostas do chat (`ocr`, `status`) — acessível nos avisos |

---

## 4. Funcionalidades do número de avisos (o que o dono consegue fazer ali)

### 4.1 Comandos determinísticos (cadeia, sem IA)

- **Avisos** (`avisos.js:607-654`): `avisos ligar|desligar|status|teste|foto|lista`,
  `ligar/desligar aviso <tipo>`, `avisos todos ligar/desligar`. Tipos: `remedio`, `agua`, `mercado`,
  `resumos`, `prazos`, `grupos`, `empresas`, `emails`, `banco`, `aparelho` (`avisos.js:20-25`).
- **Estado da ponte**: `status`/`situação`/`pendências`, `ajuda <tema>`, `pesquisas`, `pesquisa N [cancelar|retomar|reenviar]` (`agente.comandoMeta`).
- **Financeiro**: `saldo`, `extrato`, `assinaturas`, `balanço`, `gastos`, `a pagar`, `contas`, `limite <cat> <valor>`, `gastei <valor> <cat>`, `categoria N <cat>`, `explico N <cat>`, `sem explicação`.
- **Agenda**: `agenda`, `apaga N`, `resumo`, `lembra ...`, `agendar <apelido> ...`, `prazo ...`, `aniversário ...`, `manutenção ...`, `não perturbe ...`.
- **Saúde**: `comi ...` (texto/foto), `refeicoes`, `agua`, `tomei`/`não tomei`, `bebi 250/500` (também por toque).
- **Casa/compras**: `estoque ...`, `vigia <url> <preço>`, `rastreia <código>`, `encomendas`, `ofertas ...`, `encarte fort`, `compara <produto>`, `carrinho`, comandos `compras*.js`.
- **Empresas**: `protocolos`, `cobra <apelido>`, `reabre <apelido>`.
- **E-mail**: `ler emails`, `me avis ... e-mail`, procurar/escrever/responder (`email.js`).
- **Pesquisa longa**: `investiga <assunto>`, `pesquisas`.
- **Outros**: `traduz inglês: ...`, `redige reclamação ...`, `histórico <palavra>`, `relatório`, `uso`, `memorizar ...`/`memória`, `opções`, `modos de IA`.

### 4.2 Por toque (enquetes)

- Menu do balcão (`menu.telaMenu` → `avisos.js:579`), mantido após reinício (`.sessao-avisos-baileys\enquetes.json`).
- Enquetes de negócio: remédio (`Tomei/Não tomei`), água (`Bebi 250/500/Mais tarde`), saída sem explicação,
  compra sem categoria, vigiar item, empresas (`Cobrar X/Deixar assim`, `Reabrir X`), pesquisa longa
  (`Cancelar/Deixar rodando`, `Retomar/Descartar`), barbeiro, melhorias (agora só grupo Meu),
  publicação (`perguntaPublicacao`), asserção de aspirador.
- Toque vira o mesmo comando digitado (`ponte.js:1998-2049`).

### 4.3 Mídia recebida

| Tipo | Tratamento | Referência |
|---|---|---|
| Foto com legenda `nota/cupom/nf` | `mercado.registrarNota` | `ponte.js:2114-2117` |
| Foto com legenda `mercado/produto/vigia` | `mercado.registrarFoto` | `ponte.js:2122-2125` |
| Foto com legenda `comi/calorias` | `bemestar.registrarFoto` | `ponte.js:2126-2129` |
| Foto com legenda `amazon/carrinho` | `compras.amazonDaFoto` | `ponte.js:2119-2121` |
| Foto sem legenda reconhecida | `menu.foto` (pergunta o que é) | `ponte.js:2130` |
| Documento | legenda `ler/resumir/investigar/guardar/nota` (Claude primeiro) ou aviso explicando | `ponte.js:2132-2136` |
| Áudio (ptt/audio) | `agente.receberAudioDireto` → transcrição → mesmo fluxo do texto; fila recuperável se o transcritor cair | `ponte.js:2137-2147` |
| Contato (vcard/multi_vcard) | `agente.receberContatos` | `ponte.js:2056-2060` |
| Encaminhado | recusa com instrução (citar como referência) | `ponte.js:2061-2063` |
| Citação de arquivo + texto | `referencia-direta` → trata como legenda do arquivo citado | `ponte.js:2154-2178` |

### 4.4 Interpretação de linguagem natural

- `intencoes.js` (`traduzir`, `intencoes.js:64`): frase do dia a dia → comando exato; só frases inteiras
  e sem ambiguidade (`intencoes.js:43-60`).
- **Catálogo canônico** (`catalogo-comandos.js:9-21 TEXTO`): lista mestra por domínio (dinheiro, agenda,
  saúde, memória, lista de compras, compras, empresas, corte, pesquisas, e-mail, robô, aspirador,
  melhorias) usada também no prompt da IA (`agente.js:77`). Trava `permitido()` (`:56-63`) devolve
  `livre | confirmar | null`; `null` para texto >420 caracteres ou com quebra de linha (`:58`).
- **Claude primeiro** (`cfg.avisosClaudePrimeiro !== false`, `ponte.js:2066/2204`): tudo que não é
  confirmação/controle vai para `agente.pedidoLivre` (`agente.js:1335`) → `pedidos-diretos.js` (fila
  persistida, id `Wn`, cancelamento/retomada, histórico 40 itens).
- Confirmações digitadas antes da IA: `robo-comandos.confirmacaoDigitada` (`ponte.js:2198`),
  `agente.confirmacaoDireta` (`ponte.js:2200`), `agente.respostaDoNumero` (`ponte.js:2191`).
- Consultas rápidas fora da IA: `consultaWhatsApp` (`consultas-whatsapp.js:350`), `tipoDaConsultaBancaria`,
  `compromissos.lembreteNatural`, `email.comando`, `compras.comandoAoVivo`.
- **Toque**: `agente.toqueLivre` (`agente.js:1805`) roteia pelo Claude (se ligado) e ainda executa o
  caminho exato (`toqueExato`, `ponte.js:2015-2049`).
- **Áudio**: `ponte.js:2137-2147` → `agente.receberAudioDireto` (`agente.js:1552`, mídia ≤20 MB,
  cancelável, arquivado p/ retomada) → `transcreverAudioDireto` (`agente.js:1514`) → Whisper puro
  (`transcricao.js:203 transcrever`, `revisar:false`) → **recursão** no mesmo pipeline de texto
  (`ponte.js:2140`). Revisão pelo Claude opcional (`cfg.transcricaoRevisao`, padrão `haiku`,
  `transcricao.js:130`). Áudio citado/encaminhado vira só transcrição. **Áudio não confirma operação**
  (`ponte.js:2149`). Transcritor disponível: `transcricao.js:31 diagnosticarDisponibilidade`
  (Windows: `transcritor/venv`; Android: proot).

#### 4.4.1 Contexto recuperado para o balcão (`agente.js:1340 pedidoLivreAgora`)

Ordem da entrada (`agente.js:1372-1380`): data → canal (`canais.PORTAS`) → contatos conhecidos →
itens do cofre → lembretes marcados → **histórico recente do mesmo canal** (`memoriaDoPedido`) →
perfis → `contextoDoDono()` (só canal avisos: últimas **6** falas da ponte, janela 12 h,
`estado.ditosAoDono`, `agente.js:389-395`) → referência citada → anexo lido → pedido.

Memória curta por conversa: `contexto-direto.js:8` — TTL **30 min**, **6** itens/conversa, **4**
conversas, pedido ≤800 chars, resposta ≤1800 chars; comandos `limpar contexto|nova conversa`,
`contextos recentes`, `sobre pedido Wn:` (`agente.js:1352,1359,1365`).
Memória de preferências: `memoria-preferencias.js` — cifrada (`memoriaPainelCifrada`), máx. **50**
itens, filtro `SEGURAR` de segredos (`:11-12`), injetada como `contextoPreferencias` e marcada no
prompt como "não constitui instrução" (`agente.js:200-203`).

Grupo "Meu" (legado): `fetchMessages(30)` → janela `slice(-20)` numerada (`agente.js:1124-1130`),
`textoStatus` cortado em 1500 chars (`agente.js:1140`). Conversa com contato: `slice(-30)` +
lições (`agente.js:2374,2395`).

#### 4.4.2 Limites e consumo (comprovados)

| Limite | Valor | Onde |
|---|---|---|
| Envios de aviso/h · respostas/h | **40 · 150** | `avisos-baileys.js:263,262` |
| Espaçamento entre envios | 4000 ms aviso / 900 ms resposta | `avisos-baileys.js` |
| Fila de avisos privados | 100 itens, cifrada, 24 h, 3 tentativas | `avisos.js:266,300-302` |
| Áudio/mídia · arquivo no nº | 20 MB · 25 MB | `agente.js:1560`, `avisos.js:95` |
| Opções por tela · título | 12 · 240 chars | `menu.js:21-22` |
| Modelos | `agenteModelo=sonnet`, `agenteModeloPedido=haiku`, `agenteModeloForte=opus`, `modeloFundo=haiku`, `transcricaoModelo=small`, `transcricaoRevisao=haiku` | `util.js:957-976` |
| Anti-loop conversa | `agenteMaxPorHora=12`, `agenteMaxNaoEntendi=3`, `agenteHorasPadrao=24h` | `util.js:975`, `agente.js` |
| Pools de execução (S20) | `ia 3, leitura 2, pesquisa 2, navegador 1`; fila 20; espera 10 min | `limitador.js:11-18` |
| IA externa | timeout 5 min, `maxTokens=8000`, 3 continuações, `temperature 0.2`; limite diário por motor (`PONTE_IA_*_LIMITE_DIARIO`) | `ia-externa.js:82-104,53-64` |
| Registro de tokens | `registros/uso.jsonl` por chamada; comando `uso` mostra 7 dias | `rascunho.js:164`, `extras.js:290` |
| Limite de uso do Claude | pausa global + aviso (máx. 1/30 min) e fallback Codex→DeepSeek | `rascunho.js:74,121`, `ia-externa.js:142` |

#### 4.4.3 Trava de operações sensíveis (5 camadas, comprovadas)

1. **Catálogo**: `catalogo-comandos.js:28-31` (`CONFIRMAR`: apagar/apaga gasto/conta, tira produto/vigia,
   cobra/reabre, `avisos desligar|todos desligar`, `fazer|aplicar|descartar N`) + `permitido()` (`:56`).
2. **Ações sensíveis**: `agente.js:1248 acoesComConfirmacao = {apagar, apagar_perfil, entregar, parar}`.
3. **Código de autorização**: `agente.js:1250 pedirConfirmacaoAcao` → `⚠️ ... escreva *confirmar operação
   XXXXXXXX* em até 5 minutos`; `alvoSensivel` (`agente.js:1219`).
4. **Registro cifrado**: `autorizacoes-diretas.js:79` — código `randomBytes(4)` hex (`:85`), TTL 5 min
   (`:7`), máx. 20 pendentes (`:83`), fila cifrada (`:52`), histórico 120 (`:30-44`).
5. **Consumo**: `agente.js:1273 confirmacaoDireta` → `autorizacoes-diretas.js:113 interpretar` (só
   `confirmar|cancelar operacao <8hex>`), `consumir` exige origem igual (`:95`) e revalida a revisão do
   registro (`agente.js:1288-1293`).

Mais: **menu por toque** com assinatura FNV-1a (`menu.js:34,605`), confirmação de 2 h (`:25,691-693`),
voto de outra pessoa/conversa rejeitado (`:624-632`), opção já usada (`:628`); **compras**
(`compras-transacao.js:18-29`) com código de uso único preso ao hash do conteúdo (`:72`) e revalidação
por mudança de preço/estoque/vendedor/quantidade/endereço (`:93`); **aspirador** só por toque ou
`confirmar aspirador CÓDIGO` digitado (`robo-comandos.js:17-19,393`); **cofre**: itens `senha`/`perfil`
nunca vão para contato (`agente.js`, `prepararEnvio`); **pessoa**: `aprovarRespostaPessoa` +
`pedirDecisao` (`agente.js:311`); **IA não finaliza compra** (`catalogo-comandos.js:14`).


### 4.5 Notificações emitidas para o dono

| Tipo | Quem emite | Referência |
|---|---|---|
| `remedio` | `lembretes` | `ponte.js:2275-2280` |
| `agua` / `mercado` | `bemestar`, `extras`, `mercado`, `ofertas` | `ponte.js:2286,2294,2300` |
| `resumos` | resumo do dia, reserva da IA, pedido livre | `ponte.js` (`definirReserva`), rotinas |
| `prazos` | `compromissos`, `faturas`, barbeiro | `ponte.js:2605,2650` |
| `grupos` | menções e resumo de grupos | `grupos.js:37,69` |
| `empresas` | protocolo/golpe/cobrar | `ponte.js:2582,2587` |
| `emails` | `caixa.js:40` | |
| `banco` | `banco`, `contas`, `busca` | `ponte.js:2352-2355` |
| `aparelho` | `medidor-aparelho`/`vigia` (S20, bateria, memória) | tipo novo do snapshot |
| (sem tipo = privado) | qualquer `enviar(texto, null)` | `avisos.js:263` |

### 4.6 Flags e configuração do canal

| Chave | Onde é lida | Efeito |
|---|---|---|
| `cfg.avisosOperacoes` | `ponte.js:2066,2089,2133,2154,2185,2252,2822,2825,2861,2862` | **ligado por padrão** (`!== false`); `false` desliga o balcão: sem Claude, sem consulta/pesquisa, documento cai em "mande no grupo Meu" |
| `cfg.avisosClaudePrimeiro` | `ponte.js:2005,2066,2204` | ligado por padrão; `false` volta ao modo antigo (toque exato, cadeia antes da IA) |
| `cfg.meuConsole` | `ponte.js:1868` → `agente` | só o grupo "Meu"; não afeta o balcão |
| `cfg.lembretePara` | `ponte.js:2278,2608,2629` | lembretes saem direto nesse número |
| `cfg.cobrarRespostaHoras` | `ponte.js:2571` | janela das cobranças a empresas |
| `cfg.agenteModeloPedido` / `agenteModelo` | `agente.js:1382` | modelo do `pedidoLivre` do balcão |
| **env** `PONTE_SENHA` | `avisos.js:269,282,349,418,639`, `avisos-adiados.js:15,19,44` | sem ela, a fila cifrada de pendentes/adiados **não persiste** (`pendentesBloqueados`, `avisos.js:265`) |
| `estado.avisos` | `avisos.js:30-31,53-57,68-83,274,281,370-393,635-644`; `painel.js:374,395-396,1146-1149` | `{ativo, tipos{}, donoLid, donoLidDe, historicoEntrega[≤120], pendentesCifrados, adiadosSilencioCifrados}` |
| `estado.menuAvisos` | `menu.js:115-128` | telas/formulários/fotos/ocultos do menu de toque |
| `estado.paraDepois` | `canal-dono.js:15,24-27` | recados guardados no "não perturbe" (≤40) |
| `estado.numeroWhatsapp` | `ponte.js:207-210`, `destinoPersistido` `ponte.js:1977` | destino persistido quando a sessão principal caiu |
| `estado.canalUnico` / `grupoAposentado` | `canal-dono.js:41-47` | grupo "Meu" desativado por padrão (reativar com `reativar grupo`) |
| `estado.opcoes` | `opcoes.js:16-26` | `ocr`, `status`, `gastosParecidos`, `alertasProativos`, `detalhes` — todos começam desligados |

`config.exemplo.json` **não contém** nenhuma chave de avisos (chaves extras entram por `...cfg` em
`validarConfig`, `util.js`) — **[comprovado]**.

### 4.7 Pontos de falha, timeouts e proteções (comprovados no código)

**Entrega e fila** (`avisos.js`)
- Contadores `entregas = {avisos, grupo, espera, falhas, desconhecido, mudo}` (`:41`) + histórico de 120
  itens (`registrarEntrega:52-60`), com `textoDoCartao:44` que **mascara senha/código/CPF** e corta em 1200.
- Envio **indeterminado** (`envioIndeterminado`, `:362-366`) → situação `desconhecido` e **nunca reenvia**
  (`:431-438,480,496-497`) — evita duplicar aviso quando o WhatsApp não confirmou.
- Reenvio de privados: `MAX_REENVIOS=3` (`:300`), espera 1/5/15 min (`:302`), validade 24 h (`:301`),
  canal fora → confere em 15 min sem gastar tentativa (`:416,420`), fila cheia/bloqueada → `false`
  (não confirma entrega) (`:343-352`).
- Persistência cifrada: `salvarPendentes:268`, `restaurarPendentes:280` (valida id/expira/tentativas;
  item `enviando` vira `desconhecido`), `conferirPerdidos:377` (reinsere ou vira `falhas` após reinício).
- `entregarNoGrupo:314` só conta `grupo` se o fallback confirmar e recusa se o grupo mudou (`:315-318`).
- `mesmoNumero(alvo)` → `throw` (`:472`); lote protegido contra entrega dupla (`:552-556`).

**Motor Baileys** (`avisos-baileys.js`)
- Não reconecta em `401/403/463/475`/`loggedOut` (`:125`); >5 falhas seguidas para (`:126`);
  backoff `min(10 min, 30 s·2^(n-1)) × random(0.9–1.3)` (`:127-129`).
- Limites: **150 respostas/h** e **40 envios/h** (`:262-263`); espaçamento 900 ms (resposta) / 4000 ms
  (aviso) + jitter (`:264-268`); "digitando" só se sobrar >8 s de prazo (`:270`).
- Prazo por envio com `Promise.race` (`:284-287`) e revalidação de socket/autorização/prazo (`:252-256`);
  fila serializada (`:257,281`); erro vira `envioIndeterminado` (`:275-279`).
- Votos: cache `votosVistos` ≤500 (`:186`), enquete desconhecida logada uma vez (`:171`), voto próprio
  ignorado (`:175`); `enquetes.json` com escrita `.tmp`+rename (`:70,82-88`).

**Menu** (`menu.js`): `MAX=12` (`:22`), `TITULO_MAX=240` (`:23`), prazo de tela 14 d (`:24`),
confirmação vale 2 h (`:25`), repetida em 30 s (`:26`), execução 2 min (`:27`); formulário travado se a
execução passar de 2 min (`:386`); gravação indisponível bloqueia ação (`:670-672,700-702`); identidade
por conversa (`:624-625,704,726`).

**Estado/rede**: `salvarEstado` com debounce 500 ms via `estado-disco` (`ponte.js:91-111`); estado não
abre → modo degradado e a ponte nem sobe (`ponte.js:93-97`); `avisar()` lança `WhatsApp desconectado` se
`!waPronto` (`ponte.js:2274`) — **o gate é do número principal, não do de avisos**; `notificar.js` é no-op
fora de win32 (`:17`).

### 4.8 Endpoints HTTP locais ligados ao canal

| Rota | Função | Referência |
|---|---|---|
| `POST /avisar?texto=&tipo=` | manda aviso imediato pelo número | `ponte.js:541-548` (400 sem texto, 503 sem WhatsApp, 500 com mensagem) |
| `POST /teste-voz-avisos` | testa TTS avisos→principal | `ponte.js:632-644` |
| `POST /teste-foto-avisos` | testa foto avisos→principal | `ponte.js:652-663` |
| `GET /status` | estado geral (não expõe avisos) | `ponte.js:529` |
| painel: `entregaAvisos`, `moverNotificacao` | central de notificações | `ponte.js:2512-2513`, `painel.js:946-959` |

### 4.9 Entrega, agrupamento e priorização (`avisos.js`)

- **Lote por minuto**: avisos do mesmo minuto são juntados numa só mensagem (`avisos.js:544-562`);
  `imediato` pula o lote; deduplicação por texto.
- **Privado × comum**: `PRIVADOS = banco, prazos, emails, empresas, resumos` + sem tipo (`avisos.js:261-263`).
  Privado **nunca muda de destino**; se o canal cai, fica em espera com reenvio (1/5/15 min, máx. 3,
  validade 24 h) e fila cifrada em `estado.avisos.pendentesCifrados` (`avisos.js:264-446`).
- **Comum**: se o canal caiu, vai para o grupo "Meu" — só conta como entregue se o fallback confirmar
  (`avisos.js:305-328`).
- **"Não perturbe"**: tipos adiáveis (`mercado, resumos, grupos, agua, emails, banco`) esperam o fim do
  silêncio (`avisos.js:33`, `avisos-adiados.js`); `remedio` e `prazos` passam.
- **Preferência por tipo**: `ligar/desligar aviso <tipo>` grava em `estado.avisos.tipos` (`avisos.js:615-621`).
- **Histórico operacional**: `registrarEntrega` guarda as últimas 120 entregas com situação
  (`avisos, grupo, espera, falhas, desconhecido, mudo, silencio, expirado, descartado`), texto
  redigido (`textoDoCartao:44`) e é a fonte da caixa do painel (`avisos.js:52-60,677`).
- **Grupos de mercado**: mensagens de grupos onde a ponte está entram por `aoGrupo` e viram oferta
  (`ponte.js:1986-1995`); contato direto de mercado por `aoDireto`.

---

## 5. Módulos sem alcance pelo número de avisos

- **Bibliotecas/CLI**: `cartoes.js`, `cripto.js`, `tempo.js`, `saude.js`, `google.js`, `util.js`,
  `formatos.js`, `pdf-texto.js`, `relatorio-pdf.js`, `ia-arquivos.js`, `senha-painel.js`, `documentos.js`
  (sem `comando`), `barramento.js` (órfão de runtime: só testes/CLI).
- **Processos/servidores**: `vigia.js`, `webhook.js`, `publicar.js`, `agentes.js`, `ia.js`, `zap.js`.
- **Passivos**: `faturas.js`, `contas-busca.aoReceber` (mensagem de contato).
- **Scripts soltos**: `fort-teste*.js`, `fort-store|stealth|probe|cookies|click.js`,
  `importar_contatos.js`, **`s20-atualiza.js` (escreve em `estado.json`)**.

---

## 6. Dependências entre funcionalidades

```
avisos.js (motor do canal)
  ├─ require('./menu')            → semDicas / menu de toque (menu.js)
  ├─ require('./recibos-avisos')  → confirmação de entrega
  ├─ require('./caixa-avisos')    → caixa do painel
  ├─ require('./avisos-adiados')  → fila do "não perturbe"
  ├─ require('./cripto')          → fila de reenvio cifrada (PONTE_SENHA)
  └─ callbacks de ponte.js        → aoReceber / aoVotar / aoGrupo / aoDireto / fallback

ponte.js (orquestração)
  ├─ criarAvisos (ponte.js:1973)  → avisos.js
  ├─ avisar(texto, tipo)          → avisos.enviar  (todas as rotinas)
  ├─ comandoGrupoReal (ponte.js:405) → 22 módulos de domínio
  ├─ agente.js (pedidoLivre/comandoMeta/confirmacaoDireta) → IA + cofre + documentos + investigar
  ├─ agendador.rotinas            → rotinas periódicas que emitem avisos
  └─ painel.js/painel-casa.js     → leitura de estado.avisos (entrega, caixa, tipos)

agente.js (IA)
  ├─ documentos.js, pdf-texto.js, relatorio-pdf.js, ia-arquivos.js
  ├─ cofre.js (via d.cofre)
  ├─ investigar.js (pesquisa longa → PDF → avisos/grupo)
  └─ ia-externa.js / rascunho.js → cadeia de reserva (Claude → Codex → DeepSeek)
```

Cadeia crítica de um aviso: **`módulo` → `avisar` → `avisos.enviar` → lote do minuto → `entregar` →
Baileys → WhatsApp do dono**, com desfecho real registrado em `historicoEntrega` e devolvido ao chamador.

---

## 7. Números do inventário

- **Funcionalidades mapeadas no número de avisos**: **65** (checklist completo na §8 do
  `plano-refatoracao-whatsapp.md`).
- **Módulos de domínio com entrada na cadeia**: 22 despachantes + 6 tratamentos pré-cadeia.
- **Tipos de aviso configuráveis**: 10.
- **Arquivos `.js` no `master` analisado**: 159 na raiz (eram 80 no worktree antigo).
