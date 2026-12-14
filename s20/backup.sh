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
if [ "$(date '+%u')" = "7" ]; then DOMINGO=1; else DOMINGO=0; fi

ARQUIVOS="estado.json estado.json.valido config.json agenda.json documentos.json aprendizado.json segredos.enc oauth-mercado-livre.enc conexao-mercado-livre.enc segredos.json painel-senha.json"
PASTAS="cofre relatorios documentos-recebidos webhook"
STAGE=""
LOCKDIR=""
SAIDA_TEMP=""
DIAS_DADOS=14
SESSOES=2
MODO="fazer"

uso() {
  cat <<'FIM'
Backup diário da ponte no próprio celular.
  sh s20/backup.sh            faz o backup do dia e apaga os antigos
  sh s20/backup.sh --listar   mostra o que faria, sem gravar nada
  sh s20/backup.sh --verificar-copia-cifrada ARQUIVO   decifra e confere uma cópia externa
  sh s20/backup.sh --verificar AAAA-MM-DD   confere o backup em uma pasta isolada
  sh s20/backup.sh --exportar-cifrado AAAA-MM-DD [PASTA]   gera uma cópia GPG verificada
  sh s20/backup.sh --verificar-sessao AAAA-MM-DD   confere a sessão sem ativá-la
  sh s20/backup.sh --preparar-sessao AAAA-MM-DD PASTA   extrai a sessão em pasta isolada
  sh s20/backup.sh --exportar-sessao-cifrada AAAA-MM-DD [PASTA]   gera a cópia GPG da sessão
Salva estado, config, agenda, documentos, aprendizado, segredos, senha do painel e cofre/.
Mantém 14 dias. Aos domingos guarda também a sessão do WhatsApp (as 2 últimas).
FIM
}

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"
  printf '%s\n' "$*"
}

# ---------------------------------------------------------------- trava
limpar() {
  if [ -n "$SAIDA_TEMP" ]; then rm -f -- "$SAIDA_TEMP"; fi
  if [ -n "$STAGE" ]; then rm -rf -- "$STAGE"; fi
  if [ -n "$LOCKDIR" ]; then rm -f -- "$LOCKDIR/pid"; rmdir "$LOCKDIR"; fi
}

pegar_lock() {
  if ! mkdir -p "$LOGS"; then
    printf 'backup: não consegui criar a pasta de registros\n' >&2
    exit 1
  fi
  # A trava de kernel acaba junto com o processo e impede duas cópias simultâneas.
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$LOCK" || exit 1
    if ! flock -n 9; then
      log "backup: já existe uma execução"
      exit 0
    fi
  else
    if ! mkdir "$LOCK.dir" 2>/dev/null; then
      log "backup: trava ocupada em $LOCK.dir; confira o PID se uma execução anterior foi interrompida"
      exit 0
    fi
    LOCKDIR="$LOCK.dir"
    printf '%s\n' "$$" > "$LOCKDIR/pid"
  fi
  trap limpar 0
  trap 'exit 1' 1 2 15
}

# ---------------------------------------------------------------- dados
tamanho_kb() {
  du -sk "$1" 2>/dev/null | cut -f1
}

fazer_dados() {
  if [ ! -d "$BASE" ]; then
    log "! pasta de trabalho indisponível"
    return 1
  fi
  if [ ! -f "$BASE/estado.json" ] || [ ! -f "$BASE/config.json" ]; then
    log "! estado ou configuração ausente; último arquivo de backup preservado"
    return 1
  fi
  mkdir -p "$DADOS" || return 1
  STAGE="$(mktemp -d "$DADOS/.backup.XXXXXX")" || return 1
  mkdir -p "$STAGE/$HOJE" || return 1
  salvos=0
  {
    printf 'formato=2\ncriado_em=%s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')"
    for nome in $ARQUIVOS $PASTAS; do
      if [ -f "$BASE/$nome" ] || [ -d "$BASE/$nome" ]; then
        if cp -R -- "$BASE/$nome" "$STAGE/$HOJE/$nome"; then
          salvos=$((salvos + 1))
          printf 'incluido=%s\n' "$nome"
        else
          log "! falha parcial em $nome; último arquivo de backup preservado"
          return 1
        fi
      else
        printf 'ausente=%s\n' "$nome"
      fi
    done
  } > "$STAGE/$HOJE/MANIFESTO" || return 1
  if ! node -e '
    const fs = require("node:fs"), path = require("node:path");
    const raiz = process.argv[1];
    require(path.join(process.argv[2], "estado-disco.js")).validarEstado(fs.readFileSync(path.join(raiz, "estado.json")));
    for (const n of fs.readdirSync(raiz).filter(a => a.endsWith(".json") && a !== "estado.json")) {
      JSON.parse(fs.readFileSync(path.join(raiz, n)));
    }
  ' "$STAGE/$HOJE" "$BASE"; then
    log "! dados de origem não passaram na validação; último arquivo de backup preservado"
    return 1
  fi
  if ! (cd "$STAGE/$HOJE" && find . -type f ! -path './SHA256SUMS' -exec sha256sum -- {} + > SHA256SUMS); then
    log "! não consegui gerar o manifesto de integridade"
    return 1
  fi
  if ! tar -czf "$STAGE/dados.tar.gz" -C "$STAGE" "$HOJE" || ! tar -tzf "$STAGE/dados.tar.gz" >/dev/null; then
    log "! compactação inválida; último arquivo de backup preservado"
    return 1
  fi
  if ! mv -f -- "$STAGE/dados.tar.gz" "$DADOS/$HOJE.tar.gz"; then
    log "! não consegui instalar o novo backup"
    return 1
  fi
  log "dados: $salvos fontes em $HOJE.tar.gz ($(tamanho_kb "$DADOS/$HOJE.tar.gz") KB)"
  return 0
}

dias_salvos() {
  for f in "$DADOS"/????-??-?? "$DADOS"/????-??-??.tar.gz; do
    [ -e "$f" ] || continue
    nome="${f##*/}"
    printf '%s\n' "${nome%.tar.gz}"
  done | LC_ALL=C sort -u
}

podar_dados() {
  dias="$(dias_salvos)"
  [ -z "$dias" ] && return 0
  total="$(printf '%s\n' "$dias" | wc -l)"
  sobra=$((total - DIAS_DADOS))
  if [ "$sobra" -gt 0 ]; then
    printf '%s\n' "$dias" | head -n "$sobra" | while IFS= read -r nome; do
      rm -rf -- "$DADOS/$nome"
      rm -f -- "$DADOS/$nome.tar.gz"
      log "  backup antigo removido: $nome"
    done
    total=$DIAS_DADOS
  fi
  log "retenção: $total dia(s) guardado(s) (limite $DIAS_DADOS)"
}

validar_data() {
  case "${1:-}" in
    [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]) return 0 ;;
    *) printf 'Use a data do backup no formato AAAA-MM-DD.\n' >&2; return 1 ;;
  esac
}

# Aceita somente arquivos comuns e diretórios dentro do primeiro componente esperado.
conferir_membros() {
  fonte="$1"
  prefixo="$2"
  tar -tzf "$fonte" --quoting-style=escape > "$STAGE/membros" &&
    tar -tvzf "$fonte" --quoting-style=escape > "$STAGE/tipos" &&
    awk -v raiz="$prefixo" '
      index($0, raiz "/") != 1 || $0 ~ /(^|\/)\.\.(\/|$)/ || index($0, "\\") { exit 1 }
      END { if (!NR) exit 1 }
    ' "$STAGE/membros" &&
    awk '!/^[-d]/ { exit 1 } END { if (!NR) exit 1 }' "$STAGE/tipos"
}

extrair_e_conferir_dados() {
  arquivo_dados="$1"
  pasta_dados="$2"
  conferir_membros "$arquivo_dados" "$pasta_dados" &&
    tar --no-same-owner --no-same-permissions -xzf "$arquivo_dados" -C "$STAGE" || return 1
  (
    cd "$STAGE/$pasta_dados" || exit 1
    [ -s estado.json ] && [ -s config.json ] &&
      awk '
        substr($0, 1, 64) ~ /[^a-fA-F0-9]/ || substr($0, 65, 4) != "  ./" || \
        $0 ~ /(^|\/)\.\.(\/|$)/ || index($0, "\\") { exit 1 }
        END { if (!NR) exit 1 }
      ' SHA256SUMS && sha256sum -c --status --strict SHA256SUMS
  ) || { printf 'Falha de integridade do backup %s.\n' "$pasta_dados" >&2; return 1; }
  printf 'Backup %s extraído e conferido em pasta isolada.\n' "$pasta_dados"
}

verificar() {
  data="$1"
  validar_data "$data" || return 1
  arquivo="$DADOS/$data.tar.gz"
  [ -f "$arquivo" ] || return 1
  STAGE="$(mktemp -d "$DADOS/.verificacao.XXXXXX")" || return 1
  extrair_e_conferir_dados "$arquivo" "$data"
}

cifrar_copia() {
  origem="$1"
  pasta="$2"
  [ -d "$pasta" ] || { printf 'Pasta de destino indisponível.\n' >&2; return 1; }
  command -v gpg >/dev/null 2>&1 || { printf 'Instale GnuPG para cifrar a cópia.\n' >&2; return 1; }
  saida="$pasta/${origem##*/}.gpg"
  SAIDA_TEMP="$(mktemp "$pasta/.ponte-cifra.XXXXXX")" || return 1
  gpg --symmetric --cipher-algo AES256 --output - "$origem" > "$SAIDA_TEMP" || return 1
  gpg --output "$STAGE/conferencia.tar.gz" --decrypt "$SAIDA_TEMP" || return 1
  cmp -s "$STAGE/conferencia.tar.gz" "$origem" || return 1
  rm -f -- "$STAGE/conferencia.tar.gz"
  mv -f -- "$SAIDA_TEMP" "$saida" || return 1
  SAIDA_TEMP=""
  printf 'Cópia cifrada conferida em %s.\n' "$saida"
}

extrair_e_conferir_sessao() {
  fonte_sessao="$1"
  conferir_membros "$fonte_sessao" ".sessao-whatsapp" &&
    tar --no-same-owner --no-same-permissions -xzf "$fonte_sessao" -C "$STAGE" &&
    [ -d "$STAGE/.sessao-whatsapp/session" ] &&
    [ -n "$(find "$STAGE/.sessao-whatsapp/session" -type f -print -quit)" ] || return 1
  printf 'Backup de sessão extraído e conferido em pasta isolada.\n'
}

conferir_sessao() {
  data="$1"
  validar_data "$data" || return 1
  arquivo="$SESSAO_BACKUP/sessao-$data.tar.gz"
  [ -f "$arquivo" ] || return 1
  STAGE="$(mktemp -d "$SESSAO_BACKUP/.verificacao.XXXXXX")" || return 1
  extrair_e_conferir_sessao "$arquivo"
}

verificar_copia_cifrada() {
  copia="$1"
  case "$copia" in /*) ;; *) copia="$PWD/$copia" ;; esac
  [ -f "$copia" ] || { printf 'Arquivo cifrado indisponível.\n' >&2; return 1; }
  command -v gpg >/dev/null 2>&1 || { printf 'Instale GnuPG para verificar a cópia.\n' >&2; return 1; }
  nome="${copia##*/}"
  case "$nome" in
    sessao-????-??-??.tar.gz.gpg) tipo="sessao"; data="${nome#sessao-}" ;;
    ????-??-??.tar.gz.gpg) tipo="dados"; data="$nome" ;;
    *) printf 'Use o nome AAAA-MM-DD.tar.gz.gpg ou sessao-AAAA-MM-DD.tar.gz.gpg.\n' >&2; return 1 ;;
  esac
  data="${data%.tar.gz.gpg}"
  validar_data "$data" || return 1
  STAGE="$(mktemp -d "${TMPDIR:-/tmp}/ponte-verificacao.XXXXXX")" || return 1
  trap limpar 0
  trap 'exit 1' 1 2 15
  gpg --output "$STAGE/copia.tar.gz" --decrypt "$copia" || return 1
  if [ "$tipo" = "sessao" ]; then extrair_e_conferir_sessao "$STAGE/copia.tar.gz"
  else extrair_e_conferir_dados "$STAGE/copia.tar.gz" "$data"
  fi
}

preparar_sessao() {
  [ -d "$2" ] && conferir_sessao "$1" || return 1
  destino="$(mktemp -d "$2/ponte-sessao.XXXXXX")" || return 1
  if ! cp -R -- "$STAGE/.sessao-whatsapp" "$destino/"; then
    rm -rf -- "$destino"
    return 1
  fi
  printf 'Sessão disponível para recuperação manual em %s.\n' "$destino"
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
    --exclude='Singleton*' \
    --exclude='Cache' \
    --exclude='Code Cache' \
    --exclude='GPUCache' \
    --exclude='Crashpad' \
    --exclude='ShaderCache' \
    --exclude='GrShaderCache' \
    --exclude='DawnCache' \
    --exclude='component_crx_cache' \
    -czf "$destino.tmp.$$" -C "$BASE" .sessao-whatsapp; then
    if ! tar -tzf "$destino.tmp.$$" >/dev/null || ! mv -f -- "$destino.tmp.$$" "$destino"; then
      rm -f -- "$destino.tmp.$$"
      log "! sessão: o novo arquivo não foi validado"
      return 1
    fi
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
  dias="$( { dias_salvos; printf '%s\n' "$HOJE"; } | LC_ALL=C sort -u)"
  total="$(printf '%s\n' "$dias" | wc -l)"
  sobra=$((total - DIAS_DADOS))
  if [ "$sobra" -gt 0 ]; then printf '%s\n' "$dias" | head -n "$sobra"; fi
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

  for nome in $ARQUIVOS $PASTAS; do
    if [ -e "$BASE/$nome" ]; then
      printf '  incluiria %s\n' "$nome"
    else
      printf '  registraria a ausência de %s\n' "$nome"
    fi
  done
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
  --verificar-copia-cifrada)
    [ "$#" -eq 2 ] || { uso; exit 2; }
    verificar_copia_cifrada "$2"
    exit "$?"
    ;;
  --verificar|--verificar-sessao)
    [ "$#" -eq 2 ] || { uso; exit 2; }
    pegar_lock
    if [ "$1" = "--verificar" ]; then verificar "$2"; else conferir_sessao "$2"; fi
    exit "$?"
    ;;
  --exportar-cifrado|--exportar-sessao-cifrada)
    [ "$#" -ge 2 ] && [ "$#" -le 3 ] || { uso; exit 2; }
    pegar_lock
    if [ "$1" = "--exportar-cifrado" ]; then
      verificar "$2" && cifrar_copia "$DADOS/$2.tar.gz" "${3:-$DADOS}"
    else
      conferir_sessao "$2" && cifrar_copia "$SESSAO_BACKUP/sessao-$2.tar.gz" "${3:-$SESSAO_BACKUP}"
    fi
    exit "$?"
    ;;
  --preparar-sessao)
    [ "$#" -eq 3 ] || { uso; exit 2; }
    pegar_lock
    preparar_sessao "$2" "$3"
    exit "$?"
    ;;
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
