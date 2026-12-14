#!/data/data/com.termux/files/usr/bin/bash
# Traz do GitHub os commits feitos direto lá e integra no S20 (pedido do dono, T-0035/T-0036):
#  - o remoto tem trabalho novo -> avança (fast-forward) e sobrescreve o local;
#  - divergiu -> mescla, com o remoto tendo preferência nos conflitos;
#  - o remoto está atrás -> não faz nada (nunca regride o servidor).
# Antes de sobrescrever, o local vira um branch backup-sync-<data>. A produção só muda pelo publicar.js.
set -u
LOG="$HOME/ponte/s20/logs/github-sync.log"
mkdir -p "$(dirname "$LOG")" 2>/dev/null || true
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 500000 ]; then
  tail -n 400 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
fi
diz() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

ESPELHO="$HOME/git/ponte.git"
TRABALHO="$HOME/src/ponte"
no_ar() { node -e 'try { process.stdout.write(require(process.env.HOME + "/ponte/VERSAO.json").commit) } catch {}' 2>/dev/null; }

# Nunca mexer no repositório no meio de uma publicação.
if [ -f "$HOME/ponte-work/publicando.trava" ]; then diz "publicação em andamento; não sincronizo agora"; exit 0; fi
git -C "$ESPELHO" remote get-url github >/dev/null 2>&1 || { diz "sem remoto 'github'"; exit 0; }
git -C "$ESPELHO" fetch --quiet --prune --force github 2>>"$LOG" || { diz "! não consegui buscar do GitHub"; exit 0; }

remoto=$(git -C "$ESPELHO" rev-parse --verify --quiet refs/remotes/github/master || echo '')
local=$(git -C "$ESPELHO" rev-parse --verify --quiet refs/heads/master || echo '')
if [ -z "$remoto" ]; then diz "o GitHub ainda não tem master"; exit 0; fi

if [ "$remoto" != "$local" ]; then
  if git -C "$ESPELHO" merge-base --is-ancestor "$remoto" "$local" 2>/dev/null; then
    diz "o remoto está atrás ($(echo "$remoto" | cut -c1-10) < $(echo "$local" | cut -c1-10)); não regrido"
  else
    marca=$(date '+%Y%m%d-%H%M%S')
    if [ -n "$(git -C "$TRABALHO" status --porcelain)" ]; then
      git -C "$TRABALHO" add -A 2>/dev/null
      git -C "$TRABALHO" commit -qm "estado local antes de sincronizar com o GitHub ($marca)" 2>/dev/null || true
    fi
    git -C "$TRABALHO" branch -f "backup-sync-$marca" master 2>/dev/null || true
    feito=0
    if git -C "$ESPELHO" merge-base --is-ancestor "$local" "$remoto" 2>/dev/null; then
      diz "avançando: $(echo "$local" | cut -c1-10) -> $(echo "$remoto" | cut -c1-10) (backup-sync-$marca)"
      if git -C "$ESPELHO" update-ref refs/heads/master "$remoto"; then
        git -C "$TRABALHO" fetch --quiet origin 2>>"$LOG" || true
        git -C "$TRABALHO" reset --hard origin/master >>"$LOG" 2>&1 && feito=1
      fi
    else
      diz "divergiu: mesclando com o remoto tendo preferência (backup-sync-$marca)"
      git -C "$TRABALHO" fetch --quiet "$ESPELHO" '+refs/remotes/github/master:refs/remotes/github/master' 2>>"$LOG" || true
      if git -C "$TRABALHO" merge --no-edit -X theirs refs/remotes/github/master >>"$LOG" 2>&1; then
        git -C "$TRABALHO" push --quiet origin master >>"$LOG" 2>&1 && feito=1
      fi
    fi
    if [ "$feito" = 1 ]; then diz "cópia de trabalho agora em $(git -C "$TRABALHO" rev-parse --short=10 HEAD)"
    else diz "! não consegui integrar o remoto; veja o log acima"; exit 1; fi
  fi
fi

# A produção só muda pelo publicar.js (testa antes, guarda a anterior e volta atrás sozinho).
atual=$(git -C "$TRABALHO" rev-parse HEAD 2>/dev/null || echo '')
if [ -n "$atual" ] && [ "${NOAR:-$(no_ar)}" != "$atual" ]; then
  diz "publicando no S20 a versão $(echo "$atual" | cut -c1-10)"
  if ( cd "$TRABALHO" && node publicar.js --quem github --ok-do-dono "sincronizacao automatica do GitHub pedida pelo dono" >>"$LOG" 2>&1 ); then
    diz "publicado: $(git -C "$TRABALHO" rev-parse --short=10 HEAD)"
  else
    diz "! a publicação falhou (o publicar.js volta sozinho para a versão anterior); veja o log acima"
  fi
elif [ -n "$atual" ]; then diz "produção já está nessa versão"
fi