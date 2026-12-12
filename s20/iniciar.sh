#!/data/data/com.termux/files/usr/bin/bash
# Sobe a ponte, a IA e o vigia no S20, sem janela.
#   bash s20/iniciar.sh
# A estação do WhatsApp NÃO sobe aqui: ela continua no notebook (ZAP_URL no .env).
cd "$HOME/ponte" || exit 1

# .env vira variáveis de ambiente (não depende do --env-file do Node)
if [ -f .env ]; then set -a; . ./.env; set +a; fi
export PONTE_NAO_ABRIR=1
export VIGIA_SEM_ESTACAO=1

termux-wake-lock 2>/dev/null || true
mkdir -p s20/logs

subir() {
  nome="$1"
  if pgrep -f "node .*$nome\.js" >/dev/null 2>&1; then
    echo "$nome já está rodando (pid $(pgrep -f "node .*$nome\.js" | head -n1))"
    return 0
  fi
  nohup node "$nome.js" >> "s20/logs/boot.log" 2>&1 &
  echo "$nome subiu (pid $!)"
  sleep 1
}

subir ia
subir vigia
subir ponte

sleep 3
echo
echo "== status da ponte (3999) =="
curl -s --max-time 5 http://127.0.0.1:3999/status || echo "ainda não respondeu; veja: bash s20/ver_log.sh"
echo
