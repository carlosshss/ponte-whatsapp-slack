# Kit do S20 (Termux)

Scripts para o celular rodar **ponte + ia + vigia**. A estação do WhatsApp (Chrome)
continua no notebook — este kit não mexe nela.

## Antes de começar

No notebook, a estação precisa aceitar conexão da rede local:

1. Descubra o IP do notebook (`ipconfig`) — ex.: `192.168.0.10`.
2. Antes de subir a estação, defina `ZAP_HOST` com esse IP (ou `0.0.0.0`) e reinicie só a estação.
   Sem isso ela escuta só em `127.0.0.1` e o S20 não enxerga.
3. O firewall do Windows precisa liberar a porta **3994** para a rede local.

## No S20, uma vez

1. Instale pelo **F-Droid**: `Termux`, `Termux:Boot` e `Termux:API`.
2. Abra o Termux e copie o código para `~/ponte` (o notebook envia por `scp` ou `git bundle`).
3. Rode:

   ```bash
   cd ~/ponte
   bash s20/instalar.sh
   chmod +x s20/*.sh
   ```

4. Copie do notebook para `~/ponte` (são dados, não vão no git):

   | Arquivo | Para quê |
   |---|---|
   | `.env` | tokens do Slack + `ZAP_URL` + `ZAP_TOKEN` |
   | `config.json` | contatos e opções |
   | `estado.json` | canais e histórico (evita reprocessar tudo) |
   | `segredos.json` | chaves de API |
   | `zap/token.txt` | token da estação (o vigia usa para conferir o WhatsApp) |

5. Ajuste o `.env` do S20:

   ```env
   ZAP_URL=http://192.168.0.10:3994
   ZAP_TOKEN=<o mesmo token de zap/token.txt>
   PONTE_NAO_ABRIR=1
   VIGIA_SEM_ESTACAO=1
   ```

## Rodar

| Comando | O que faz |
|---|---|
| `bash s20/iniciar.sh` | sobe ia + vigia + ponte, sem janela, e mostra o `/status`; também liga o backup diário |
| `bash s20/ver_log.sh` | últimas linhas dos logs |
| `bash s20/ver_log.sh seguir` | acompanha ao vivo |
| `bash s20/parar.sh` | desliga tudo (o WhatsApp do notebook segue no ar) |
| `sh s20/backup.sh` | faz o backup de hoje agora (o mesmo que o laço faz todo dia) |
| `sh s20/backup.sh --listar` | mostra o que o backup faria, sem gravar nada |

## Subir sozinho quando o celular reiniciar

Crie `~/.termux/boot/ponte.sh` (o Termux:Boot executa no boot):

```bash
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
sleep 20
bash $HOME/ponte/s20/iniciar.sh
```

Depois abra o Termux:Boot uma vez (ele precisa de uma execução para registrar).

## Backup dos dados (no próprio celular)

O `s20/iniciar.sh` sobe um laço `sh` que faz o backup assim que o celular liga e
repete a cada 24 h. É **um único processo** (o PID fica em `s20/logs/backup.loop.pid`)
e não depende do notebook. Se o laço já estiver rodando, o `iniciar.sh` não sobe outro.

O que é salvo:

| O quê | Onde |
|---|---|
| Estado atual e última versão válida, configuração, agenda, documentos, aprendizado, credenciais, cofre, relatórios, arquivos recebidos e fila do webhook | `backup-dados/AAAA-MM-DD.tar.gz`. O manifesto interno lista arquivos presentes e ausentes. |
| `.sessao-whatsapp`, sem os caches, **só aos domingos** | `backup-sessao/sessao-AAAA-MM-DD.tar.gz` |

- **Retenção**: os **14** backups diários mais novos e as **2** últimas sessões; o mais antigo é apagado sozinho.
- **Caches que ficam de fora da sessão**: `Cache`, `Code Cache`, `GPUCache`, `Crashpad`, `ShaderCache`, `GrShaderCache`, `DawnCache`, `component_crx_cache`.
- **Log**: `s20/logs/backup.log`, uma linha com data por passo (deu certo, o que faltou, o que foi apagado).
- Uma execução por vez com `flock` ou com a pasta `s20/logs/backup.lock.dir`. Na alternativa por pasta, confira o PID antes de liberar uma trava deixada por interrupção.
- `sh s20/backup.sh --listar` mostra o que seria salvo e apagado, sem gravar nada.
- `bash s20/parar.sh` também para o laço (um backup em andamento termina sozinho).

### Como restaurar

1. **Pare a ponte e o laço**: `bash s20/parar.sh`. Para restaurar a sessão do WhatsApp, confirme também que a estação (zap/Chromium) está parada — o `parar.sh` não mexe na estação.
2. **Veja o que tem**: `ls backup-dados/` e `ls backup-sessao/`.
3. **Dados**. Verifique e extraia para uma pasta separada antes de escolher quais arquivos restaurar.

   ```bash
   cd ~/ponte
   sh s20/backup.sh --verificar AAAA-MM-DD
   destino=$(mktemp -d)
   tar -xzf backup-dados/AAAA-MM-DD.tar.gz -C "$destino"
   cd "$destino/AAAA-MM-DD"
   sha256sum -c SHA256SUMS
   ```

   Restaure somente os arquivos necessários depois de conferir a pasta extraída e preservar a versão atual. Ao usar um `config.json` ou `estado.json` antigo, revise os contatos e canais que mudaram desde o dia do backup.

   Para gravar a cópia cifrada em uma pasta externa já montada, use `sh s20/backup.sh --exportar-cifrado AAAA-MM-DD PASTA`. A rotina usa GnuPG, decifra para conferência e só então instala a cópia final. Guarde a senha em outro local.
4. **Sessão do WhatsApp**. Valide a sessão escolhida e prepare a extração separadamente.

   ```bash
   sh s20/backup.sh --verificar-sessao AAAA-MM-DD
   sh s20/backup.sh --preparar-sessao AAAA-MM-DD PASTA
   ```

   Em outro dispositivo com uma cópia do repositório e GnuPG, confira o arquivo recebido diretamente com `sh s20/backup.sh --verificar-copia-cifrada ARQUIVO`. A rotina decifra, confere e limpa a pasta temporária sem consultar o backup original nem instalar a sessão.

   O comando de preparo informa a pasta onde extraiu `.sessao-whatsapp`. Para salvar a sessão cifrada em outro dispositivo montado, use `sh s20/backup.sh --exportar-sessao-cifrada AAAA-MM-DD PASTA`.
   Com a estação parada, preserve a sessão atual antes de instalar a extraída. Se a estação pedir QR depois de reiniciar, pare a estação e volte à sessão preservada.
5. **Confira** o `/status` e os logs (`bash s20/ver_log.sh`); se o backup era de outro dia, o WhatsApp pode demorar a sincronizar as mensagens.

**Importante**:

- O backup é no **mesmo aparelho**: protege de apagar sem querer, de atualização ruim e de arquivo corrompido — não de perder ou quebrar o celular. Guarde uma cópia `.tar.gz.gpg` em outro dispositivo.
- O backup automático da sessão pode rodar com o WhatsApp (Chromium) aberto, e aí a cópia pega arquivos no meio da escrita. Para um backup de sessão limpo, rode `sh s20/backup.sh` num domingo com a estação parada (ou depois de `bash s20/parar.sh` + fechar o zap).
- Dentro de `backup-dados/` vão `segredos.json`, `painel-senha.json` e o `cofre/`: trate como segredo. A pasta já está no `.gitignore`; não commite.
- A sessão é grande (centenas de MB); o `.tar.gz` sem caches ocupa bem menos, mas ainda pesa. Se o celular estiver sem espaço, o log avisa que a compactação falhou e o backup de dados continua valendo.

## Login dos CLIs (uma vez)

```bash
claude    # imprime uma URL: abra no navegador do celular/PC e aprove
codex login
```

## Se algo não subir

- `node -v` precisa ser 20 ou mais.
- `npm install` sem rede? Rode `pkg update && pkg install -y nodejs-lts` de novo.
- Android matando o processo: confirme `termux-wake-lock` e desligue a otimização de bateria do Termux.
- A ponte responde em `127.0.0.1:3999`; a estação, só pelo IP do notebook.

## Publicador no celular

Desde a T-0024 o laço do publicador roda no próprio S20: ele lê a fila local,
testa e publica sem precisar de ssh. Sobe junto com `bash s20/iniciar.sh` e
para com `bash s20/parar.sh`.
