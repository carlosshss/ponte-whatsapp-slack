# Sessão persistente do painel

A sessão sobrevive ao reinício da ponte. Mantidos 2h de validade, 30min de inatividade e reautenticação sensível. O cookie nunca vai ao disco; o hash, CSRF e metadados ficam em .painel-sessoes/ (privado, ignorado pelo Git). O primeiro deploy exige novo login porque sessões antigas só existiam em memória. Troca de senha/TOTP invalida sessões anteriores. A atividade é persistida a cada 30s. Testes de regressão acrescentados; homologação S20 pendente.

## Instalação no iPhone
Manifesto standalone, ícones PNG e metadados iOS. Safari > Compartilhar > Adicionar à Tela de Início > Abrir como App da Web. Sem cache de API ou service worker: dados pessoais sempre online. HTTPS privado recomendado; não publicar na internet nem relaxar controles de rede. O app pode exigir login próprio na primeira abertura. Recarregamento de leituras após reconexão, sem repetir POST. Testes de manifesto e ícones acrescentados. Homologação física pendente.
