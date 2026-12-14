#!/data/data/com.termux/files/usr/bin/bash
# Espelha o Git do celular no GitHub pessoal (T-0029). Chamado de 5 em 5 minutos pelo s20/iniciar.sh.
# Só ACRESCENTA: nunca apaga nem força branch no GitHub (T-0044). O --mirror de antes apagava lá a branch que outro
# agente tivesse criado direto no GitHub. O que o GitHub tem a mais no master fica para a sincronia trazer.
# O token fica em ~/.git-credentials (0600), fora do repositório; este script nunca imprime segredo.
set -u
LOG="${ESPELHO_LOG:-$HOME/ponte/s20/logs/github.log}"
mkdir -p "$(dirname "$LOG")" 2>/dev/null || true
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 500000 ]; then
  tail -n 400 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
fi
diz() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

ESPELHO="$HOME/git/ponte.git"
TRABALHO="$HOME/src/ponte"
git -C "$ESPELHO" remote get-url github >/dev/null 2>&1 || { diz "sem remoto 'github' em $ESPELHO; nada a fazer"; exit 0; }

# 1) a cópia de trabalho mantém o bare atualizado (todas as branches locais e as tags)
if ! saida=$(git -C "$TRABALHO" push --quiet origin --all 2>&1); then
  diz "aviso ao atualizar o bare (branches): $(printf '%s' "$saida" | tail -1)"
fi
if ! saida=$(git -C "$TRABALHO" push --quiet origin --tags 2>&1); then
  diz "aviso ao atualizar o bare (tags): $(printf '%s' "$saida" | tail -1)"
fi

# 2) branches: cada uma sobe se for avanço; a que divergiu é recusada só ela e o resto segue
saida=$(git -C "$ESPELHO" push --porcelain github 'refs/heads/*:refs/heads/*' 2>&1); certo=$?
subiu=$(printf '%s\n' "$saida" | grep -c '^[ *]' || true)
[ "$subiu" = 0 ] || diz "espelho: $subiu branch(es) atualizadas; master $(git --git-dir="$ESPELHO" rev-parse --short=10 master 2>/dev/null)"
if [ "$certo" != 0 ]; then
  recusadas=$(printf '%s\n' "$saida" | grep '^!' | cut -f2 | cut -d: -f1 | sed 's#refs/heads/##' | tr '\n' ' ')
  novo="espelho: o GitHub tem outra versão de: ${recusadas:-$(printf '%s' "$saida" | tail -1)}"
  tail -n 5 "$LOG" 2>/dev/null | grep -qF "$novo" || diz "$novo"
fi
# 3) tags novas (nunca trocadas)
git -C "$ESPELHO" push --quiet github --tags >/dev/null 2>&1 || true
