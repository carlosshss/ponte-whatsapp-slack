#!/data/data/com.termux/files/usr/bin/bash
# Mostra o que a ponte está fazendo (as últimas linhas dos logs).
#   bash s20/ver_log.sh          -> últimas 60 linhas
#   bash s20/ver_log.sh seguir   -> acompanha ao vivo (Ctrl+C sai)
cd "$HOME/ponte" || exit 1
if [ "$1" = "seguir" ]; then
  exec tail -n 40 -f ponte.log
fi
echo "== ponte.log (últimas 60) =="
tail -n 60 ponte.log 2>/dev/null || echo "(sem log ainda)"
echo
echo "== ia.log (últimas 20) =="
tail -n 20 ia.log 2>/dev/null || true
echo
echo "== vigia.log (últimas 10) =="
tail -n 10 vigia.log 2>/dev/null || true
