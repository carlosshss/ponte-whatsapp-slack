#!/data/data/com.termux/files/usr/bin/bash
# Desliga a ponte, a IA e o vigia no S20. O WhatsApp do notebook não é tocado.
#   bash s20/parar.sh
cd "$HOME/ponte" || exit 1

parar() {
  pids="$(pgrep -f "node .*$1\.js" || true)"
  if [ -n "$pids" ]; then
    kill $pids && echo "$1 parado ($pids)"
  else
    echo "$1 não estava rodando"
  fi
}

parar ponte
parar vigia
parar ia
termux-wake-unlock 2>/dev/null || true
