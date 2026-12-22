#!/data/data/com.termux/files/usr/bin/bash
# Sobe a ponte, a IA, o vigia e o publicador no S20, sem janela.
#   bash s20/iniciar.sh
# A estação do WhatsApp sobe aqui se a pasta .sessao-whatsapp existir.
cd "$HOME/ponte" || exit 1

# .env vira variáveis de ambiente (não depende do --env-file do Node)
if [ -f .env ]; then set -a; . ./.env; set +a; fi
export PONTE_NAO_ABRIR=1
export VIGIA_SEM_ESTACAO=1

termux-wake-lock 2>/dev/null || true
mkdir -p s20/logs

# Só o programa de verdade conta: um comando ssh que cite "node ponte.js" não é a ponte (12/12: ela ficou fora do ar por isso).
pid_de() { pgrep -f "^([^ ]*/)?node (-[^ ]* )*([^ ]*/)?$1\.js( |\$)" | head -n1; }

subir() {
  nome="$1"
  if [ -n "$(pid_de "$nome")" ]; then
    echo "$nome já está rodando (pid $(pid_de "$nome"))"
    return 0
  fi
  nohup node "$nome.js" >> "s20/logs/boot.log" 2>&1 &
  echo "$nome subiu (pid $!)"
  sleep 1
}

# A IA roda dentro do Ubuntu (proot-distro), porque os CLIs do Claude e do Codex
# não têm binário nativo para Android/Termux. Proot compartilha a rede: 127.0.0.1:3993.
subir_ia() {
  if [ -n "$(pid_de ia)" ]; then
    echo "ia já está rodando (pid $(pid_de ia))"
    return 0
  fi
  nohup proot-distro login ubuntu -- bash -lc \
    'cd /data/data/com.termux/files/home/ponte && exec node ia.js' >> "s20/logs/ia-proot.log" 2>&1 &
  echo "ia (proot) subiu (pid $!)"
  sleep 2
}

# Backup diário no próprio celular: um único processo `sh` em laço (o PID fica em
# s20/logs/backup.loop.pid). A primeira execução é imediata; depois, a cada 24 h.
# Se já existe um laço vivo, não sobe outro.
backup_rodando() {
  [ -f s20/logs/backup.loop.pid ] || return 1
  pid_loop="$(cat s20/logs/backup.loop.pid 2>/dev/null || true)"
  [ -n "$pid_loop" ] || return 1
  kill -0 "$pid_loop" 2>/dev/null || return 1
  # confere que o PID ainda é o laço (PID reaproveitado por outro processo não conta)
  if [ -r "/proc/$pid_loop/cmdline" ]; then
    tr '\0' ' ' < "/proc/$pid_loop/cmdline" | grep -q "s20/backup\.sh" || return 1
  fi
  echo "backup já está rodando (laço pid $pid_loop)"
  return 0
}

subir_backup() {
  if backup_rodando; then return 0; fi
  rm -f s20/logs/backup.loop.pid
  nohup sh -c 'echo $$ > s20/logs/backup.loop.pid; while :; do sh s20/backup.sh; sleep 86400; done' \
    > /dev/null 2>> s20/logs/backup.log &
  echo "backup diário subiu (laço pid $!)"
}

# O publicador lê a fila, integra, testa e publica no próprio celular (T-0024).
# Ele roda na cópia de trabalho, que é a única com git; a produção (~/ponte) é do aplicar.js.
# No notebook ele deixou de ser necessário: nada mais depende de lá.
subir_publicador() {
  if [ -n "$(pid_de publicador-chat)" ]; then
    echo "publicador já está rodando (pid $(pid_de publicador-chat))"
    return 0
  fi
  if [ ! -d "$HOME/src/ponte/.git" ]; then
    echo "publicador: a cópia de trabalho $HOME/src/ponte não existe; não subiu"
    return 0
  fi
  ( cd "$HOME/src/ponte" && nohup node publicador-chat.js >> "$HOME/ponte/s20/logs/publicador.log" 2>&1 & )
  sleep 1
  echo "publicador subiu (pid $(pid_de publicador-chat))"
}

# Espelho do Git no GitHub pessoal: mantém o repositório remoto com os commits (T-0029).
# Um único processo `sh` em laço; se já existe um vivo, não sobe outro.
espelho_rodando() {
  [ -f s20/logs/espelho.loop.pid ] || return 1
  pid_loop="$(cat s20/logs/espelho.loop.pid 2>/dev/null || true)"
  [ -n "$pid_loop" ] || return 1
  kill -0 "$pid_loop" 2>/dev/null || return 1
  if [ -r "/proc/$pid_loop/cmdline" ]; then
    tr '\0' ' ' < "/proc/$pid_loop/cmdline" | grep -q "espelhar-github\.sh" || return 1
  fi
  echo "espelho do GitHub já está rodando (laço pid $pid_loop)"
  return 0
}

subir_espelho() {
  if espelho_rodando; then return 0; fi
  rm -f s20/logs/espelho.loop.pid
  nohup sh -c 'echo $$ > s20/logs/espelho.loop.pid; while :; do sh s20/espelhar-github.sh; sleep 15; done' \
    > /dev/null 2>> s20/logs/github.log &
  echo "espelho do GitHub subiu (laço pid $!)"
}

# Traz do GitHub os commits feitos direto lá e põe na fila de publicação (T-0044), em laço de 15 s.
sincronia_rodando() {
  [ -f s20/logs/sync.loop.pid ] || return 1
  pid_loop="$(cat s20/logs/sync.loop.pid 2>/dev/null || true)"
  [ -n "$pid_loop" ] || return 1
  kill -0 "$pid_loop" 2>/dev/null || return 1
  if [ -r "/proc/$pid_loop/cmdline" ]; then
    tr '\0' ' ' < "/proc/$pid_loop/cmdline" | grep -q "sincronizar-github\.sh" || return 1
  fi
  echo "sincronia do GitHub já está rodando (laço pid $pid_loop)"
  return 0
}

subir_sincronia() {
  if sincronia_rodando; then return 0; fi
  rm -f s20/logs/sync.loop.pid
  nohup sh -c 'echo $$ > s20/logs/sync.loop.pid; while :; do sh s20/sincronizar-github.sh; sleep 15; done' \
    > /dev/null 2>> s20/logs/github-sync.log &
  echo "sincronia do GitHub subiu (laço pid $!)"
}

# Estação local (depois que o WhatsApp Web passar a rodar no celular): se a sessão
# estiver aqui, sobe o zap.js antes de tudo. Enquanto a estação estiver no notebook,
# o .env aponta ZAP_URL para lá e nada sobe aqui.
subir_estacao() {
  if [ -d "$HOME/ponte/.sessao-whatsapp" ]; then
    subir zap
  else
    echo "estação: sessão não está aqui (fica no notebook, via ZAP_URL)"
  fi
}

# O leitor dos apps (dono da tela do celular) só sobe com "leitorSeparado": true no config.json.
# Quem decide a versão (a nova ou a anterior guardada) é o leitor-troca.js, o mesmo do vigia e do publicador.
subir_leitor() { node leitor-troca.js subir; }

subir_estacao
subir_ia
subir_leitor
subir vigia
subir ponte
subir_publicador
subir_backup
subir_espelho
subir_sincronia

sleep 3
echo
echo "== status da ponte (3999) =="
curl -s --max-time 5 http://127.0.0.1:3999/status || echo "ainda não respondeu; veja: bash s20/ver_log.sh"
echo