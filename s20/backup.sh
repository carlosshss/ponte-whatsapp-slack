#!/data/data/com.termux/files/usr/bin/sh
# Backup diário dos dados da ponte, no próprio celular (S20/Termux).
#
#   sh s20/backup.sh            -> faz o backup de hoje
#   sh s20/backup.sh --listar   -> mostra o que faria, sem gravar nada
#
# O que é salvo, retenção e como restaurar: s20/LEIAME.md (seção "Backup dos dados").
# Quem chama todo dia é o laço iniciado por s20/iniciar.sh (um único processo `sh`).
set -u
umask 077

BASE="${PONTE_BASE:-$HOME/ponte}"
DADOS="$BASE/backup-dados"
SESSAO="$BASE/.sessao-whatsapp"
SESSAO_BACKUP="$BASE/backup-sessao"
LOGS="$BASE/s20/logs"
LOG="$LOGS/backup.log"
LOCK="$LOGS/backup.lock"
PIDFILE="$LOGS/backup.loop.pid"

HOJE="$(date '+%Y-%m-%d')"
DIA="$DADOS/$HOJE"
if [ "$(date '+%u')" = "7" ]; then DOMINGO=1; else DOMINGO=0; fi

ARQUIVOS="estado.json config.json agenda.json documentos.json aprendizado.json segredos.json painel-senha.json"
DIAS_DADOS=14
SESSOES=2
MODO="fazer"

uso() {
  cat <<'FIM'
Backup diário da ponte no próprio celular.
  sh s20/backup.sh            faz o backup do dia e apaga os antigos
  sh s20/backup.sh --listar   mostra o que faria, sem gravar nada
Salva estado, config, agenda, documentos, aprendizado, segredos, senha do painel e cofre/.
Mantém 14 dias. Aos domingos guarda também a sessão do WhatsApp (as 2 últimas).
FIM
}

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"
  printf '%s\n' "$*"
}

# ---------------------------------------------------------------- trava
pegar_lock() {
  if ! mkdir -p "$LOGS"; then
    printf 'backup: não consegui criar %s\n' "$LOGS" >&2
    exit 1
  fi
  if [ -f "$LOCK" ]; then
    pid_antigo="$(cat "$LOCK" 2>/dev/null || true)"
    if [ -n "$pid_antigo" ] && kill -0 "$pid_antigo" 2>/dev/null; then
      log "backup: já tem um rodando (pid $pid_antigo); saí sem fazer nada"
      exit 0
    fi
    log "backup: lock velho (pid ${pid_antigo:-?}) não existe mais; refazendo"
    rm -f "$LOCK"
  fi
  printf '%s\n' "$$" > "$LOCK" || exit 1
  # se dois começaram juntos, o último a escrever fica com a trava
  if [ "$(cat "$LOCK" 2>/dev/null || true)" != "$$" ]; then
    log "backup: outro processo pegou a trava; saí sem fazer nada"
    exit 0
  fi
  trap 'rm -f -- "$LOCK"' 0
  trap 'rm -f -- "$LOCK"; exit 1' 1 2 15
}

# ---------------------------------------------------------------- dados
tamanho_kb() {
  du -sk "$1" 2>/dev/null | cut -f1
}

fazer_dados() {
  if [ ! -d "$BASE" ]; then
    log "! pasta $BASE não existe; confira onde a ponte está instalada"
    return 1
  fi
  case "$DIA" in
    "$DADOS"/????-??-??) ;;
    *) log "! caminho inesperado para o backup do dia: $DIA"; return 1 ;;
  esac
  if ! mkdir -p "$DADOS" || ! mkdir -p "$DIA"; then
    log "! não consegui criar $DIA"
    return 1
  fi
  # se já rodou hoje (laço + manual), refaz em vez de misturar arquivos velhos
  rm -f -- "$DIA"/*.json "$DIA"/*.tar.gz 2>/dev/null || true
  rm -rf -- "$DIA/cofre" 2>/dev/null || true
  rm -f -- "$DADOS/$HOJE.tar.gz.tmp."* 2>/dev/null || true

  salvos=0
  faltou=""
  for nome in $ARQUIVOS; do
    if [ -f "$BASE/$nome" ]; then
      if cp -- "$BASE/$nome" "$DIA/$nome"; then
        salvos=$((salvos + 1))
      else
        log "! falhou ao copiar $nome"
      fi
    else
      faltou="$faltou $nome"
    fi
  done

  tem_cofre=0
  if [ -d "$BASE/cofre" ]; then
    if cp -R -- "$BASE/cofre" "$DIA/cofre"; then
      tem_cofre=1
    else
      log "! falhou ao copiar cofre/"
    fi
  else
    faltou="$faltou cofre/"
  fi

  if [ "$salvos" -eq 0 ] && [ "$tem_cofre" -eq 0 ]; then
    log "! nada para salvar em $BASE (nem os .json, nem cofre/)"
    rmdir "$DIA" 2>/dev/null || true
    return 1
  fi

  compacto="$DADOS/$HOJE.tar.gz"
  if tar -czf "$compacto.tmp.$$" -C "$DADOS" "$HOJE"; then
    mv -f -- "$compacto.tmp.$$" "$compacto"
  else
    rm -f -- "$compacto.tmp.$$"
    log "! falhou ao compactar o dia em $compacto"
    return 1
  fi

  cofre_txt="sem cofre"
  if [ "$tem_cofre" -eq 1 ]; then cofre_txt="com cofre"; fi
  kb="$(tamanho_kb "$compacto")"
  log "dados: $salvos de 7 arquivo(s), $cofre_txt -> $compacto (${kb:-?} KB)"
  if [ -n "$faltou" ]; then
    log "  não estavam lá:$faltou"
  fi
  return 0
}

podar_dados() {
  total=0
  for d in "$DADOS"/????-??-??; do
    [ -d "$d" ] || continue
    total=$((total + 1))
  done
  sobra=$((total - DIAS_DADOS))
  if [ "$sobra" -gt 0 ]; then
    n=0
    for d in "$DADOS"/????-??-??; do
      [ -d "$d" ] || continue
      n=$((n + 1))
      [ "$n" -le "$sobra" ] || break
      nome="${d##*/}"
      rm -rf -- "$d"
      rm -f -- "$DADOS/$nome.tar.gz"
      log "  apagado backup antigo: $nome"
    done
    total=$DIAS_DADOS
  fi
  log "retenção: $total dia(s) guardado(s) (limite $DIAS_DADOS)"
}

# ---------------------------------------------------------------- sessão
fazer_sessao() {
  if [ "$DOMINGO" -ne 1 ]; then
    log "sessão: só aos domingos (hoje não é); nada a fazer"
    return 0
  fi
  if [ ! -d "$SESSAO/session" ]; then
    log "sessão: $SESSAO não está aqui; nada a fazer"
    return 0
  fi
  if ! mkdir -p "$SESSAO_BACKUP"; then
    log "! não consegui criar $SESSAO_BACKUP"
    return 1
  fi
  destino="$SESSAO_BACKUP/sessao-$HOJE.tar.gz"
  rm -f -- "$destino.tmp."* 2>/dev/null || true
  log "sessão: compactando .sessao-whatsapp sem os caches..."
  # --exclude sem barra casa o nome em qualquer profundidade (GNU tar, o do Termux)
  if tar \
    --exclude='Cache' \
    --exclude='Code Cache' \
    --exclude='GPUCache' \
    --exclude='Crashpad' \
    --exclude='ShaderCache' \
    --exclude='GrShaderCache' \
    --exclude='DawnCache' \
    --exclude='component_crx_cache' \
    -czf "$destino.tmp.$$" -C "$BASE" .sessao-whatsapp; then
    mv -f -- "$destino.tmp.$$" "$destino"
  else
    rm -f -- "$destino.tmp.$$"
    log "! falhou ao compactar a sessão; esta semana ficou sem backup dela"
    return 1
  fi
  kb="$(tamanho_kb "$destino")"
  log "sessão: $destino (${kb:-?} KB)"
  return 0
}

podar_sessoes() {
  total=0
  for f in "$SESSAO_BACKUP"/sessao-????-??-??.tar.gz; do
    [ -f "$f" ] || continue
    total=$((total + 1))
  done
  sobra=$((total - SESSOES))
  if [ "$sobra" -gt 0 ]; then
    n=0
    for f in "$SESSAO_BACKUP"/sessao-????-??-??.tar.gz; do
      [ -f "$f" ] || continue
      n=$((n + 1))
      [ "$n" -le "$sobra" ] || break
      rm -f -- "$f"
      log "  apagado backup antigo de sessão: ${f##*/}"
    done
    total=$SESSOES
  fi
  log "sessão: $total backup(s) guardado(s) (limite $SESSOES)"
}

# ---------------------------------------------------------------- listar
listar_apagar_dados() {
  total=0
  tem_hoje=0
  for d in "$DADOS"/????-??-??; do
    [ -d "$d" ] || continue
    total=$((total + 1))
    if [ "$d" = "$DIA" ]; then tem_hoje=1; fi
  done
  if [ "$tem_hoje" -eq 0 ]; then total=$((total + 1)); fi
  sobra=$((total - DIAS_DADOS))
  if [ "$sobra" -le 0 ]; then return 0; fi
  n=0
  for d in "$DADOS"/????-??-??; do
    [ -d "$d" ] || continue
    if [ "$d" = "$DIA" ]; then continue; fi
    n=$((n + 1))
    if [ "$n" -le "$sobra" ]; then
      printf '  apagaria %s/ e %s.tar.gz\n' "${d##*/}" "${d##*/}"
    fi
  done
}

listar() {
  printf '== backup da ponte — só mostrando, nada será gravado ==\n'
  printf 'base: %s\n' "$BASE"
  if [ "$DOMINGO" -eq 1 ]; then
    printf 'hoje: %s (domingo)\n' "$HOJE"
  else
    printf 'hoje: %s\n' "$HOJE"
  fi
  if [ ! -d "$BASE" ]; then
    printf 'AVISO: %s não existe; num backup de verdade eu pararia aqui.\n' "$BASE"
  fi

  if [ -d "$DIA" ]; then
    printf 'pasta do dia: %s/ (já existe; seria refeita)\n' "$DIA"
  else
    printf 'pasta do dia: %s/ (seria criada)\n' "$DIA"
  fi
  for nome in $ARQUIVOS; do
    if [ -f "$BASE/$nome" ]; then
      bytes="$(wc -c < "$BASE/$nome" 2>/dev/null | tr -d ' ')"
      printf '  salvaria %-18s (%s bytes)\n' "$nome" "${bytes:-?}"
    else
      printf '  faltaria %-18s (não existe)\n' "$nome"
    fi
  done
  if [ -d "$BASE/cofre" ]; then
    kb="$(tamanho_kb "$BASE/cofre")"
    printf '  salvaria cofre/            (%s KB)\n' "${kb:-?}"
  else
    printf '  faltaria cofre/            (não existe)\n'
  fi
  printf 'compacto do dia: %s\n' "$DADOS/$HOJE.tar.gz"

  printf 'retenção de dados: manter os %s dias mais novos\n' "$DIAS_DADOS"
  apagar="$(listar_apagar_dados)"
  if [ -n "$apagar" ]; then printf '%s\n' "$apagar"; else printf '  (nada seria apagado)\n'; fi

  if [ "$DOMINGO" -ne 1 ]; then
    printf 'sessão: só aos domingos (hoje não é); nada seria feito\n'
  elif [ ! -d "$SESSAO/session" ]; then
    printf 'sessão: %s não existe; nada seria feito\n' "$SESSAO"
  else
    printf 'sessão: criaria %s/sessao-%s.tar.gz (sem caches)\n' "$SESSAO_BACKUP" "$HOJE"
    total=0
    for f in "$SESSAO_BACKUP"/sessao-????-??-??.tar.gz; do
      [ -f "$f" ] || continue
      total=$((total + 1))
    done
    sobra=$((total + 1 - SESSOES))
    if [ "$sobra" -gt 0 ]; then
      n=0
      for f in "$SESSAO_BACKUP"/sessao-????-??-??.tar.gz; do
        [ -f "$f" ] || continue
        n=$((n + 1))
        [ "$n" -le "$sobra" ] || break
        printf '  apagaria %s\n' "${f##*/}"
      done
    fi
  fi

  if [ -f "$PIDFILE" ]; then
    pid_loop="$(cat "$PIDFILE" 2>/dev/null || true)"
    if [ -n "$pid_loop" ] && kill -0 "$pid_loop" 2>/dev/null; then
      printf 'laço diário: rodando (pid %s)\n' "$pid_loop"
    else
      printf 'laço diário: parado (sobe com s20/iniciar.sh)\n'
    fi
  else
    printf 'laço diário: parado (sobe com s20/iniciar.sh)\n'
  fi
  printf 'nada foi criado, alterado ou apagado.\n'
}

# ---------------------------------------------------------------- principal
case "${1:-}" in
  --listar) MODO="listar" ;;
  -h|--ajuda|--help) uso; exit 0 ;;
  "") ;;
  *) printf 'opção desconhecida: %s\n\n' "$1" >&2; uso >&2; exit 2 ;;
esac

if [ "$MODO" = "listar" ]; then
  listar
  exit 0
fi

pegar_lock
log "== backup $HOJE =="
fazer_dados
rc_dados=$?
fazer_sessao
rc_sessao=$?
if [ "$rc_dados" -eq 0 ]; then
  podar_dados
fi
if [ "$DOMINGO" -eq 1 ] && [ -f "$SESSAO_BACKUP/sessao-$HOJE.tar.gz" ]; then
  podar_sessoes
fi
if [ "$rc_dados" -ne 0 ] || [ "$rc_sessao" -ne 0 ]; then
  log "== fim com problema (dados=$rc_dados, sessão=$rc_sessao) =="
  exit 1
fi
log "== fim ok =="
exit 0
