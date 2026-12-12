#!/data/data/com.termux/files/usr/bin/bash
# Instala o transcritor de áudio no celular, dentro do Ubuntu (proot-distro).
#   bash s20/instalar-audio.sh
# Antes, copie do notebook a pasta transcritor/ (transcrever.py e modelos/, uns 600 MB), sem a venv do Windows.
set -e
proot-distro login ubuntu -- bash -c '
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq python3-venv
python3 -m venv /opt/transcritor
# av 19 quebra o faster-whisper 1.2.1 (erro "metadata_errors")
/opt/transcritor/bin/pip install --only-binary=:all: "faster-whisper==1.2.1" "av<18"
/opt/transcritor/bin/python -c "import faster_whisper; print(\"transcritor pronto\")"'
