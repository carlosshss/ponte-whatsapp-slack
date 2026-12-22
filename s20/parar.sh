#!/data/data/com.termux/files/usr/bin/bash
# Desliga a ponte, a IA, o vigia, o publicador e o laço do backup no S20. O WhatsApp do notebook não é tocado.
#   bash s20/parar.sh
cd "$HOME/ponte" || exit 1

parar() {
  pids="$(pgrep -f "^([^ ]*/)?node (-[^ ]* )*([^ ]*/)?$1\.js( |\$)" || true)" # só o programa, nunca um ssh que cite o nome
  if [ -n "$pids" ]; then
    kill $pids && echo "$1 parado ($pids)"
  else
    echo "$1 não estava rodando"
  fi
}

parar ponte
parar publicador-chat
parar vigia
parar leitor
parar ia

# O laço do backup diário (um backup em andamento termina sozinho e solta a trava).
pidfile="s20/logs/backup.loop.pid"
if [ -f "$pidfile" ]; then
  pid_loop="$(cat "$pidfile" 2>/dev/null || true)"
  if [ -n "$pid_loop" ] && kill -0 "$pid_loop" 2>/dev/null; then
    if [ -r "/proc/$pid_loop/cmdline" ] && ! tr '\0' ' ' < "/proc/$pid_loop/cmdline" | grep -q "s20/backup\.sh"; then
      echo "backup: pid $pid_loop não é o laço; não mexi"
    else
      kill "$pid_loop" 2>/dev/null && echo "backup parado (laço pid $pid_loop)"
    fi
  else
    echo "backup não estava rodando"
  fi
  rm -f "$pidfile"
else
  echo "backup não estava rodando"
fi

# O laço do espelho do GitHub (T-0029)
pidfile="s20/logs/espelho.loop.pid"
if [ -f "$pidfile" ]; then
  pid_loop="$(cat "$pidfile" 2>/dev/null || true)"
  if [ -n "$pid_loop" ] && kill -0 "$pid_loop" 2>/dev/null; then
    if [ -r "/proc/$pid_loop/cmdline" ] && ! tr '\0' ' ' < "/proc/$pid_loop/cmdline" | grep -q "espelhar-github\.sh"; then
      echo "espelho: pid $pid_loop não é o laço; não mexi"
    else
      kill "$pid_loop" 2>/dev/null && echo "espelho do GitHub parado (laço pid $pid_loop)"
    fi
  else
    echo "espelho do GitHub não estava rodando"
  fi
  rm -f "$pidfile"
else
  echo "espelho do GitHub não estava rodando"
fi

# O laço da sincronia do GitHub (T-0035)
pidfile="s20/logs/sync.loop.pid"
if [ -f "$pidfile" ]; then
  pid_loop="$(cat "$pidfile" 2>/dev/null || true)"
  if [ -n "$pid_loop" ] && kill -0 "$pid_loop" 2>/dev/null; then
    if [ -r "/proc/$pid_loop/cmdline" ] && ! tr '\0' ' ' < "/proc/$pid_loop/cmdline" | grep -q "sincronizar-github\.sh"; then
      echo "sincronia: pid $pid_loop não é o laço; não mexi"
    else
      kill "$pid_loop" 2>/dev/null && echo "sincronia do GitHub parada (laço pid $pid_loop)"
    fi
  else
    echo "sincronia do GitHub não estava rodando"
  fi
  rm -f "$pidfile"
else
  echo "sincronia do GitHub não estava rodando"
fi

termux-wake-unlock 2>/dev/null || true