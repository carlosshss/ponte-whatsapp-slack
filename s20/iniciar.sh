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

# A IA roda dentro do Ubuntu (proot-distro), porque os CLIs do Claude e do Codex
# não têm binário nativo para Android/Termux. Proot compartilha a rede: 127.0.0.1:3993.
subir_ia() {
  if pgrep -f "node .*ia\.js" >/dev/null 2>&1; then
    echo "ia já está rodando (pid $(pgrep -f "node .*ia\.js" | head -n1))"
    return 0
  fi
  nohup proot-distro login ubuntu -- bash -lc \
    'cd /data/data/com.termux/files/home/ponte && exec node ia.js' >> "s20/logs/ia-proot.log" 2>&1 &
  echo "ia (proot) subiu (pid $!)"
  sleep 2
}

# Estação local (depois que o WhatsApp Web passar a rodar no celular): se a sessão
# estiver aqui, sobe o zap.js antes de tudo. Enquanto a estação estiver no notebook,
# o .env aponta ZAP_URL para lá e nada sobe aqui.
subir_estacao() {
  if [ -d "$HOME/ponte/.sessao-whatsapp" ]; then
    subir zap
  else
    echo "estação: sessão não está aqui (fica no notebook, via ZAP_URL)"
  fi
}

subir_estacao
subir_ia
subir vigia
subir ponte

sleep 3
echo
echo "== status da ponte (3999) =="
curl -s --max-time 5 http://127.0.0.1:3999/status || echo "ainda não respondeu; veja: bash s20/ver_log.sh"
echo
