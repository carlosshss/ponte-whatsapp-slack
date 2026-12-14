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

## Revisão obrigatória de segurança — 14/12/2026

O modo remoto começa DESLIGADO. A variável PONTE_PAINEL_REMOTO_ATIVO=1 e um arquivo local privado .painel-sessoes/remoto-ativo com 64 caracteres hexadecimais aleatórios são ambos necessários. Sem marcador, nem páginas nem APIs passam. Não criar marcador durante preparação. O modo remoto exige PONTE_PAINEL_TOTP válido e porta 3998. Exige JWT Access, Host exato, loopback e X-Forwarded-Proto=https. Cloudflare deve redirecionar HTTP para HTTPS na borda, sem encaminhar HTTP ao serviço. Não configurar Tailscale Funnel, SSH, 3999, aspirador ou outras rotas. O trecho HTTP é exclusivamente loopback no mesmo S20, nunca pela internet. O botão Robô > Acesso externo > Desligar acesso externo remove o marcador e invalida novas solicitações; não cancela operações que já começaram. Para desfazer também na infraestrutura: parar cloudflared pelo supervisor, desabilitar seu autostart, remover a rota/DNS público e manter política Access até retirada. Para restabelecer LAN, PONTE_PAINEL_REMOTO_ATIVO=0 e reiniciar somente a ponte após parar o túnel. Nunca reativar o marcador sem autorização do dono. Criar novo valor aleatório a cada reativação, para invalidar sessões antigas. Não versionar marcador ou TOTP.

Bloqueio de autenticação: cinco falhas somadas entre origens em janela de inatividade de 30 minutos bloqueiam novas tentativas de senha/TOTP por 15 minutos, inclusive após restart. A falha seguinte depois do prazo pode reativar bloqueio enquanto o contador não expirar. Sessões existentes continuam válidas até expirar ou desligar o acesso externo. Estado privado persistido, falha de gravação suspende novas autenticações. Testes adicionados; publicação S20 e homologação externa ainda pendentes.
Revisão adicional: conexões de IP público diretamente na interface local são recusadas mesmo com PAINEL_HTTPS. Cabeçalhos Cloudflare no modo local são recusados. Se a chave de ativação mudar durante a autenticação, o login não emite nova sessão. Não substitui o bloqueio de portas e a remoção da rota no Cloudflare. Configurar o túnel apenas para o hostname autorizado, nunca reescrever Host para localhost.

## Preparação no S20 (14/12/2026)

- Desativação completa: sh ~/ponte/s20/desligar-acesso-remoto.sh
- Estado (só leitura): node ~/ponte/s20/homologar-acesso-remoto.js
- Autenticador (só o dono, no Termux): cd ~/ponte && node s20/configurar-totp.js
- Modelo do túnel: s20/cloudflared.exemplo.yml
- Ativar o acesso externo exige autorização expressa do dono.
