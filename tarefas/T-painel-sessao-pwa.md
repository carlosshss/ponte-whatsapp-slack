# Sessão persistente do painel

A sessão sobrevive ao reinício da ponte. Mantidos 2h de validade, 30min de inatividade e reautenticação sensível. O cookie nunca vai ao disco; o hash, CSRF e metadados ficam em .painel-sessoes/ (privado, ignorado pelo Git). O primeiro deploy exige novo login porque sessões antigas só existiam em memória. Troca de senha/TOTP invalida sessões anteriores. A atividade é persistida a cada 30s. Testes de regressão acrescentados; homologação S20 pendente.
