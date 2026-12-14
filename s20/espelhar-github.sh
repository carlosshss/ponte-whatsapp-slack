#!/data/data/com.termux/files/usr/bin/bash
# Espelha o Git do celular no GitHub pessoal (T-0029). Chamado de 5 em 5 minutos pelo s20/iniciar.sh.
# O token fica em ~/.git-credentials (0600), fora do repositório; este script nunca imprime segredo.
set -u
LOG="$HOME/ponte/s20/logs/github.log"
mkdir -p "$(dirname "$LOG")" 2>/dev/null || true
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 500000 ]; then
  tail -n 400 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
fi
diz() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

ESPELHO="$HOME/git/ponte.git"
TRABALHO="$HOME/src/ponte"
if ! git -C "$ESPELHO" remote get-url github >/dev/null 2>&1; then
  diz "sem remoto 'github' em $ESPELHO; nada a fazer"
  exit 0
fi

# 1) a cópia de trabalho mantém o bare atualizado (todas as branches locais e as tags)
if ! saida=$(git -C "$TRABALHO" push --quiet origin --all 2>&1); then
  diz "aviso ao atualizar o bare (branches): $(printf '%s' "$saida" | tail -1)"
fi
if ! saida=$(git -C "$TRABALHO" push --quiet origin --tags 2>&1); then
  diz "aviso ao atualizar o bare (tags): $(printf '%s' "$saida" | tail -1)"
fi

# 2) o bare espelha tudo no GitHub (master, branches de tarefa e tags)
if saida=$(git -C "$ESPELHO" push --quiet --mirror github 2>&1); then
  diz "espelho ok: $(git --git-dir="$ESPELHO" rev-parse --short=10 master 2>/dev/null)"
else
  diz "! falhou: $(printf '%s' "$saida" | tail -1)"
fi