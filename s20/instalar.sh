#!/data/data/com.termux/files/usr/bin/bash
# Instala o que a ponte precisa no Termux (S20). Rode uma vez, dentro de ~/ponte:
#   bash s20/instalar.sh
set -e

echo "== pacotes =="
pkg update -y
pkg install -y nodejs-lts git openssh termux-api poppler procps tar

echo "== manter acordado =="
termux-wake-lock 2>/dev/null || true

echo "== dependencias do projeto (sem baixar Chrome) =="
cd "$HOME/ponte"
if [ ! -f package.json ]; then
  echo "ERRO: copie o codigo para ~/ponte antes de rodar este script."
  exit 1
fi
PUPPETEER_SKIP_DOWNLOAD=1 npm install --omit=dev

echo
echo "OK. Faltam os arquivos de dados:"
echo "  .env  config.json  estado.json  segredos.json  zap/token.txt"
echo "Depois: bash s20/iniciar.sh"
