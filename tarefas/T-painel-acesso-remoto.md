# Acesso remoto do painel — contrato de integração S20

Modo remoto desativado por padrão. No arquivo .env privado do S20 (não versionar):
PONTE_PAINEL_REMOTO_HOST=agente.example.com
PONTE_PAINEL_CF_TEAM=equipe
PONTE_PAINEL_CF_AUD=<AUD de 64 caracteres hexadecimais da aplicação Access>
PONTE_PAINEL_CF_EMAIL=<email exato autorizado>

Substituir os exemplos. TEAM é somente o nome da equipe, sem https ou sufixo. Variáveis parciais impedem iniciar o painel, não o bot. Modo remoto força 127.0.0.1; usa cfg.painel.porta (3998 padrão). Não requer PAINEL_HTTPS. Acesso pela LAN/IP deixa de funcionar neste modo: usar o mesmo hostname HTTPS dentro e fora da rede. Não usar cabeçalhos de proxy como autorização.

Cloudflared: encaminhar somente o hostname para http://127.0.0.1:3998, preservando Host externo (ou httpHostHeader igual ao hostname). originRequest.access.required=true; teamName e audTag correspondentes; rota final http_status:404. Access protege todos os caminhos, sem bypass; política restrita ao dono com MFA. Desativar cache. Não publicar o hostname antes de confirmar as duas barreiras. Documentação oficial: https://developers.cloudflare.com/tunnel/reference/origin-parameters/ e https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/

Aplicação valida JWT RS256 com JWKS HTTPS do emissor fixo, audiência, tipo app, email, subject, exp/iat/nbf. Cache de chaves 5 min, atualização limitada a cada 30s; falha fechada. Exige loopback, hostname exato, Origin HTTPS em POST, mantém senha/TOTP/CSRF/reautenticação e cookies Secure/HttpOnly/SameSite. HSTS e no-store. Não propaga credenciais do Access ao bot nem confia em email informado por header. Limite de login compartilhado no modo remoto. Interface não segue redirecionamento de API nem repete POST na reconexão.

Homologação: primeiro local com hostname e sem JWT deve retornar 403; testar Host incorreto 421; depois Access autorizado, login próprio, PWA, reinício, logout, expiração, reautenticação, negativa de usuário externo e tentativa de bypass. Verificar que a LAN não abre a porta, logs não expõem tokens e nenhuma outra rota é publicada. Testes sintéticos adicionados, suíte oficial S20 e fluxo real Cloudflare pendentes.

Passkeys, push e sessões de 30 dias são melhorias separadas, não necessárias para o túnel e não implementadas aqui; mantidos 2h/30min atuais.
