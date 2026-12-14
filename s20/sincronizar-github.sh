#!/data/data/com.termux/files/usr/bin/bash
# Traz para o S20 os commits feitos direto no GitHub e SOBRESCREVE o local (pedido do dono, T-0035).
# Regras: só age quando o remoto tem trabalho novo (nunca regride o servidor); guarda o local num
# branch de backup antes de sobrescrever; a produção só muda pelo publicar.js (teste antes).
set -u
LOG="$HOME/ponte/s20/logs/github-sync.log"
mkdir -p "$(dirname "$LOG")" 2>/dev/null || true
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 500000 ]; then
  tail -n 400 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
fi
diz() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

ESPELHO="$HOME/git/ponte.git"
TRABALHO="$HOME/src/ponte"

# Nunca mexer no repositório no meio de uma publicação.
if [ -f "$HOME/ponte-work/publicando.trava" ]; then diz "publicação em andamento; não sincronizo agora"; exit 0; fi

if ! git -C "$ESPELHO" remote get-url github >/dev/null 2>&1; then diz "sem remoto 'github'"; exit 0; fi

if ! git -C "$ESPELHO" fetch --quiet --prune --force github 2>>"$LOG"; then diz "! não consegui buscar do GitHub"; exit 0; fi

remoto=$(git -C "$ESPELHO" rev-parse --verify --quiet refs/remotes/github/master || echo '')
local=$(git -C "$ESPELHO" rev-parse --verify --quiet refs/heads/master || echo '')
[ -n "$remoto" ] || { diz "o GitHub ainda não tem master"; exit 0; }
[ "$remoto" = "$local" ] && exit 0

if git -C "$ESPELHO" merge-base --is-ancestor "$remoto" "$local" 2>/dev/null; then
  diz "o remoto está atrás do local ($(echo "$remoto" | cut -c1-10) < $(echo "$local" | cut -c1-10)); não regrido o servidor"
  exit 0
fi
if ! git -C "$ESPELHO" merge-base --is-ancestor "$local" "$remoto" 2>/dev/null; then
  diz "remoto e local divergiram; não sobrescrevo (resolva com um merge manual)"
  exit 0
fi

marca=$(date '+%Y%m%d-%H%M%S')
git -C "$TRABALHO" branch -f "backup-sync-$marca" master 2>/dev/null || true
if [ -n "$(git -C "$TRABALHO" status --porcelain)" ]; then
  git -C "$TRABALHO" add -A 2>/dev/null
  git -C "$TRABALHO" commit -qm "estado local antes de sincronizar com o GitHub ($marca)" 2>/dev/null || true
  git -C "$TRABALHO" branch -f "backup-sync-$marca" master 2>/dev/null || true
fi
diz "sobrescrevendo o local com o GitHub: $(echo "$local" | cut -c1-10) -> $(echo "$remoto" | cut -c1-10) (backup-sync-$marca)"

git -C "$ESPELHO" update-ref refs/heads/master "$remoto" || { diz "! falhei ao mover o bare"; exit 1; }
git -C "$TRABALHO" fetch --quiet origin 2>>"$LOG" || true
if ! git -C "$TRABALHO" reset --hard origin/master >>"$LOG" 2>&1; then diz "! falhei ao sobrescrever a cópia de trabalho"; exit 1; fi
diz "cópia de trabalho agora em $(git -C "$TRABALHO" rev-parse --short=10 HEAD)"

# A produção só muda pelo publicar.js (testa antes, guarda a anterior e volta atrás sozinho).
no_ar=$(node -e 'try { process.stdout.write(require(process.env.HOME + "/ponte/VERSAO.json").commit) } catch {}' 2>/dev/null)
atual=$(git -C "$TRABALHO" rev-parse HEAD)
if [ "${no_ar:-}" = "$atual" ]; then diz "produção já está nessa versão"; exit 0; fi
diz "publicando no S20 a versão $(echo "$atual" | cut -c1-10)"
if ( cd "$TRABALHO" && node publicar.js --quem github --ok-do-dono "sincronizacao automatica do GitHub pedida pelo dono" >>"$LOG" 2>&1 ); then
  diz "publicado: $(git -C "$TRABALHO" rev-parse --short=10 HEAD)"
else
  diz "! a publicação falhou (o publicar.js volta sozinho para a versão anterior); veja o log acima"
fi