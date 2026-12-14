# Ideias e tarefas pendentes da ponte (11/12/2026)
> **Reconciliado em 14/12/2026 (M25):** este arquivo é histórico de 11/12. O que vale hoje está em `tarefas/T-EVOLUCAO-V4-CODEX.md` e `tarefas/T-P2-claude-lotes-5-8.md`. Já feito desde então: vigia de memória do Chrome (só mede), `avisos foto`, painel com mais dados, TOTP no painel (`PONTE_PAINEL_TOTP`), backup com manifesto e verificação isolada, webhook durável, carrinho e compras. Apple Pay, Telegram, Pix por API e Open Finance adicional continuam descartados.


Leia primeiro o CONTEXTO-DEEPSEEK.md (regras do dono e como operar). Itens marcados [DONO] dependem de algo que só o Carlos pode fazer (conta, chave, QR, decisão).

## Apple Pay: RETIRADO em 12/12/2026
O dono desistiu: os cartões da carteira agora vêm todos pelo banco (Pluggy) e o Apple Pay só duplicaria os lançamentos. O código antigo está em `arquivo-morto\applepay\`. Não refazer sem ele pedir.

## A. Depende só de código (pode começar já)
1. Juntar vários avisos num só e deixar a mensagem mais curta, com o detalhe no painel (o dono quer o chat e o número de avisos o menos poluídos possível).
2. A opção de chat `detalhes` existe mas ainda não muda nada: usá-la para encurtar as respostas de pesquisa e de nota.
3. Comando para trocar a foto do perfil do número de avisos.
4. Painel: mostrar mais do que a ponte guarda (estoque, vigias, prazos, aniversários, encomendas, água e calorias, uso do Claude e dos outros modelos), além de editar configurações com segurança.
5. Painel: segundo fator (código no celular, TOTP) antes de ir para a internet, e HTTPS na frente.
6. Memória: vigia que soma os bytes privados do Chrome a cada 60 s e recicla o navegador acima de ~1,1 GB, no máximo a cada 30 min; registrar 48 h para medir o crescimento.
7. Memória: encerrar o Whisper depois de ~10 min sem uso.
8. Memória: reduzir os `fetchMessages` de 150/300/500 mensagens em `ponte.js`.
9. Memória: testar `headless: 'shell'` e `--in-process-gpu` só numa sessão de teste (nunca no número do pai) e medir antes de aplicar.
10. "Ler mais": expandir mensagens longas e prints (hoje só existe no whatsapp-web.js).
11. Calorias: usar a tabela TACO só como calibração das estimativas do Claude (as APIs da TACO são de terceiros, não oficiais).
12. Mercado: melhorar a extração de preço (Shopee e Amazon bloqueiam), comparar kits e preço por unidade, e relatório semanal do que mais compra.
13. Foto de produto sem nome legível (ex.: lenço umedecido "Leve 100, pague 90"): perguntar o nome ao dono em vez de descartar.
14. Resumo de grupos às 21:00 e menções em grupos: nunca foram testados ao vivo.
15. Comandos por voz e "salvar contato": nunca foram testados ao vivo.
16. Confirmar se a voz do TTS (`/teste-voz`) soa bem; o dono ainda não disse.
17. Medir o custo real da cadeia de IA (Claude × ChatGPT pelo plano × DeepSeek) em 3 ou 4 melhorias e comparar custo e taxa de erro.
18. Nomes de modelos mudam (`gpt-4o-mini`, `deepseek-chat`): conferir a lista atual antes de fixar.

## B. Depende do Carlos [DONO]
19. Número de avisos (Baileys): escanear o QR (`avisos ligar`), e depois validar `avisos teste`, enquetes (Tomei/Bebi), foto/áudio/texto recebidos e o reconhecimento do dono (LID).
20. Instalar o Codex (`npm i -g @openai/codex`, `codex login` com a conta ChatGPT) e criar a chave do DeepSeek em `segredos.json`; depois reiniciar e testar a cadeia de reserva (Claude → ChatGPT → DeepSeek com aviso).
23. Chave do Google Maps e endereço de casa (`mapas.chave`, `mapas.casa`) para o resumo da manhã com carro, moto, Uber, hora de sair e último horário.
25. Decidir a melhoria 2 aberta (previsão do tempo já foi feita direto; o pedido continua aberto: `descartar 2`).

## C. Arquitetura e hospedagem (pesquisa ou projeto grande)
29. Migrar o número principal do whatsapp-web.js para Baileys, em etapas, só depois de testar bem o de avisos. Reescrever o toque em menus (Caixa e Nio), prints, "Ler mais", `_data`, `getChats`/`fetchMessages` (precisa de store próprio, por exemplo SQLite) e o mapeamento LID↔número. Manter o whatsapp-web.js de reserva.
30. Dividir a ponte em processos (WhatsApp separado do core) para reiniciar só o core. Está em espera. Se for feito: operações fixas permitidas, só localhost, token em `.env`. Nunca um RPC que executa código arbitrário (o classificador de segurança bloqueia).
31. Rodar os WhatsApps (Baileys) num Samsung S20 parado, sempre no carregador, via Termux: `termux-wake-lock`, bateria sem restrição, app fixado, SSH numa VPN privada (por exemplo Tailscale), limite de carga em 80%, vigiar a bateria. O core avisa quando um WhatsApp cair; ligação celular→core com senha e criptografia. Testar vários dias antes de mexer na nuvem.
32. Core na nuvem: Oracle A1 numa região do Brasil (uma conta só); o Google Cloud grátis (1 GB) é pequeno demais. Esperando o IP público do dono para a VM; chave SSH `~/.ssh/oracle_ponte`.
33. RAM do notebook (Dell Latitude E5430): 2 slots ocupados com 4+4 GB DDR3 SODIMM 1600, máximo 16 GB. Plano do dono: trocar um pente por 8 GB (12 GB). Confirmar DDR3 ou DDR3L e a tensão antes de comprar.

## E. Decisões já tomadas (não refazer)
- Telegram descartado. Avisos ficam no WhatsApp (número de avisos) e no grupo "Meu".
- Duas contas Google Cloud sem vínculo violam os termos: não usar.
- O número do pai só migra para Baileys depois de o de avisos ser testado.
- 11/12, decisões do dono: **Pluggy/Nubank, substituto gratuito da Pluggy, Open Finance, Pix por API e Viacredi saíram da lista** (ele decide depois). Siri, criptografia dos dados em disco e regra de firewall: fora por enquanto (ele não precisa). Tuya: espera ele comprar o medidor. Apple Pay: ele faz o atalho; a ponte precisa do receptor.
- Black Barber: o código de confirmação chega pelo próprio WhatsApp, então a ponte só coleta e entrega ao dono no grupo "Meu"; nada vai ao barbeiro sem ele ver antes.
- Nio: resolvido em 10/12. O formulário de endereço o bot não abre, mas o CEP e o número foram enviados por texto; a Nio respondeu que **não há viabilidade de cabos no local** e encerrou. Nada a fazer.
- **Coordenação**: o Claude coordena e revisa o que o DeepSeek faz (fluxo de melhorias: DeepSeek gera, Claude revisa, dono manda reiniciar).

## ATUALIZAÇÃO 11/12/2026 (coordenação Claude + ChatGPT + DeepSeek, aplicado no código mas a ponte AINDA NÃO foi reiniciada)
FEITO (revisado pelo Claude, 63 testes passando): Apple Pay (receptor /api/applepay + `applepay token`; retirado em 12/12); cartões do painel (vigias e água/calorias, DeepSeek); opção `detalhes` ativa (respostas curtas); avisos juntos no mesmo minuto e comando `avisos foto` (ChatGPT); vigia de memória do Chrome (só mede, grava zap/memoria.jsonl; reciclagem desligada: `zap.reciclar:false`), Whisper fecha após 10 min parado, `fetchMessages` começa com 20 (ChatGPT); foto de produto sem nome vira pergunta `produto N <nome>` e linha "Mais comprados (30 dias)" (ChatGPT); previsão do tempo no resumo da manhã; correção CRLF no aplicador de blocos do DeepSeek.
AINDA ABERTO, COM DECISÃO:
- `avisos foto` precisa do pacote `jimp` (o Baileys usa para redimensionar): rodar `npm install jimp` na pasta da ponte SÓ com o ok do dono (não instalado).
- Reciclagem automática do Chrome: depois de ~48 h de medidas em `zap/memoria.jsonl`, decidir se liga (`zap.reciclar:true` ainda não faz nada, falta implementar o reload seguro).
- Calorias com TACO e "Ler mais": não feitos de propósito (TACO só tem APIs de terceiros; "Ler mais" mexe no núcleo do WhatsApp).
- Painel com segundo fator (TOTP) e HTTPS: só quando for expor à internet.
- Testes ao vivo que dependem do dono: resumo de grupos 21h, menções, comandos por voz, "salvar contato", `avisos foto`, avisos juntos.
- Medir custo real Claude × ChatGPT × DeepSeek depois de alguns dias (painel e `ia status` já mostram o uso).
COMO CONTINUAR COM AGENTES: `node coordenador.js criar <id>`, escrever `multi/<id>.txt` (tarefa), `node coordenador.js codex <id>` (ChatGPT) ou listar arquivos em `multi/<id>.arq` e `node coordenador.js deepseek <id>`; depois `testar`, `diff`, revisar e `aplicar`. Nunca reiniciar sem o ok do dono.

