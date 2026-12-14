#!/data/data/com.termux/files/usr/bin/sh
# Desativação completa do acesso de fora. Pode rodar quantas vezes quiser.
P="$HOME/ponte"; falha=0
rm -f "$P/.painel-sessoes/remoto-ativo"
[ -e "$P/.painel-sessoes/remoto-ativo" ] && { echo "ERRO: o marcador continua lá"; falha=1; } || echo "1. marcador removido"
pkill -x cloudflared 2>/dev/null; sleep 2
pgrep -x cloudflared >/dev/null && { echo "ERRO: o túnel continua rodando"; falha=1; } || echo "2. túnel parado"
rm -f "$HOME"/.termux/boot/*cloudflared* 2>/dev/null
grep -ls cloudflared "$HOME"/.termux/boot/* "$P/s20/iniciar.sh" 2>/dev/null && { echo "ERRO: os arquivos acima ainda ligam o túnel sozinhos"; falha=1; } || echo "3. nada liga o túnel sozinho"
if grep -q '^PONTE_PAINEL_REMOTO_ATIVO=' "$P/.env"; then sed -i 's/^PONTE_PAINEL_REMOTO_ATIVO=.*/PONTE_PAINEL_REMOTO_ATIVO=0/' "$P/.env"; else printf '\nPONTE_PAINEL_REMOTO_ATIVO=0\n' >> "$P/.env"; fi
echo "4. PONTE_PAINEL_REMOTO_ATIVO=0"
curl -s -m 20 -X POST http://127.0.0.1:3999/reiniciar >/dev/null && echo "5. ponte reiniciando (o painel volta só na rede de casa)" || echo "5. não consegui reiniciar: mande *reinicia* no grupo Meu"
echo "6. NO SITE DA CLOUDFLARE: apague a rota pública e o registro DNS do endereço; só depois apague a política do Access."
exit $falha
