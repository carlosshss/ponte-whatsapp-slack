#!/data/data/com.termux/files/usr/bin/bash
# Traz do GitHub os commits feitos direto lá (T-0035/T-0036/T-0037).
# Roda a cada 15 s; o teste "tem algo novo?" é só um ls-remote (barato), o fetch acontece quando muda.
#  - remoto com trabalho novo -> avança e sobrescreve o local;
#  - divergiu -> mescla, com o remoto tendo preferência nos conflitos;
#  - remoto atrás -> não faz nada (nunca regride o servidor).
# Antes de sobrescrever, o local vira backup-sync-<data>. A produção só muda pelo publicar.js.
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

if [ -f "$HOME/ponte-work/publicando.trava" ]; then exit 0; fi   # publicação em andamento: espera
git -C "$ESPELHO" remote get-url github >/dev/null 2>&1 || exit 0

local=$(git -C "$ESPELHO" rev-parse --verify --quiet refs/heads/master || echo '')
remoto=$(git -C "$ESPELHO" ls-remote github refs/heads/master 2>/dev/null | cut -f1)
if [ -z "$remoto" ]; then diz "o GitHub ainda não tem master"; exit 0; fi

if [ "$remoto" != "$local" ]; then
  git -C "$ESPELHO" fetch --quiet --prune --force github 2>>"$LOG" || { diz "! não consegui buscar do GitHub"; exit 0; }
  remoto=$(git -C "$ESPELHO" rev-parse --verify --quiet refs/remotes/github/master 2>/dev/null || echo "$remoto")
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
    else diz "! não consegui integrar o remoto; vejo de novo no próximo ciclo"; exit 1; fi
  fi
fi

atual=$(git -C "$TRABALHO" rev-parse HEAD 2>/dev/null || echo '')
noar=$(no_ar)
ja_no_ar=0
if [ -n "$atual" ] && [ -n "$noar" ]; then
  # VERSAO.json guarda o commit curto (10); o atual é completo: comparo por prefixo (T-0038).
  case "$atual" in "$noar"*) ja_no_ar=1 ;; esac
fi
if [ -n "$atual" ] && [ "$ja_no_ar" = 0 ]; then
  diz "publicando no S20 a versão $(echo "$atual" | cut -c1-10)"
  if ( cd "$TRABALHO" && node publicar.js --quem github --ok-do-dono "sincronizacao automatica do GitHub pedida pelo dono" >>"$LOG" 2>&1 ); then
    diz "publicado: $(git -C "$TRABALHO" rev-parse --short=10 HEAD)"
    sh "$HOME/ponte/s20/espelhar-github.sh"   # o GitHub já recebe o merge na mesma rodada
  else
    diz "! a publicação falhou (o publicar.js volta sozinho para a versão anterior); veja o log acima"
  fi
fi