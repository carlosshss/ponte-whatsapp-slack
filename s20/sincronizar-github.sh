#!/data/data/com.termux/files/usr/bin/bash
# Traz do GitHub o que foi feito direto lá e põe na fila de publicação (T-0044).
# Só isso: não mexe no master, na pasta de trabalho nem na ponte. Quem junta, testa e instala é o publicador-chat.js,
# O que traz a linha "Pedido-do-dono:" em todos os commits sai direto; o resto fica testado, esperando o toque dele.
set -u
LOG="${SYNC_LOG:-$HOME/ponte/s20/logs/github-sync.log}"
mkdir -p "$(dirname "$LOG")" 2>/dev/null || true
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 500000 ]; then
  tail -n 400 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
fi
diz() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

ESPELHO="$HOME/git/ponte.git"
TRABALHO="$HOME/src/ponte"
git -C "$ESPELHO" remote get-url github >/dev/null 2>&1 || exit 0

remoto=$(git -C "$ESPELHO" ls-remote github refs/heads/master 2>/dev/null | cut -f1)
[ -n "$remoto" ] || exit 0
# já conhecido e já contido no master daqui: nada a fazer
git -C "$TRABALHO" merge-base --is-ancestor "$remoto" master 2>/dev/null && exit 0

if ! git -C "$TRABALHO" cat-file -e "$remoto^{commit}" 2>/dev/null; then
  git -C "$ESPELHO" fetch --quiet github 2>>"$LOG" || { diz "! não consegui buscar do GitHub"; exit 0; }
  git -C "$TRABALHO" fetch --quiet "$ESPELHO" '+refs/remotes/github/master:refs/remotes/github/master' 2>>"$LOG" || { diz "! não consegui trazer para a cópia de trabalho"; exit 0; }
  git -C "$TRABALHO" merge-base --is-ancestor "$remoto" master 2>/dev/null && exit 0
fi
# a fila ignora o commit que já conhece, então repetir a cada 15 s não duplica nada
if saida=$(cd "$TRABALHO" && node fila-publicacao.js enfileirar --quem github --origem github --commit "$remoto" 2>&1); then
  [ "$saida" = "$(tail -n 1 "$LOG" 2>/dev/null | sed 's/^\[[^]]*\] na fila: //')" ] || diz "na fila: $saida"
else
  diz "! não consegui pôr na fila: $(printf '%s' "$saida" | tail -1)"
fi
