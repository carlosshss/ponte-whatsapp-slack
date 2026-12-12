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
| `bash s20/iniciar.sh` | sobe ia + vigia + ponte, sem janela, e mostra o `/status` |
| `bash s20/ver_log.sh` | últimas linhas dos logs |
| `bash s20/ver_log.sh seguir` | acompanha ao vivo |
| `bash s20/parar.sh` | desliga tudo (o WhatsApp do notebook segue no ar) |

## Subir sozinho quando o celular reiniciar

Crie `~/.termux/boot/ponte.sh` (o Termux:Boot executa no boot):

```bash
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
sleep 20
bash $HOME/ponte/s20/iniciar.sh
```

Depois abra o Termux:Boot uma vez (ele precisa de uma execução para registrar).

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
