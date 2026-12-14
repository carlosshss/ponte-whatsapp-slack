# P0 W02 — continuidade cifrada após reinício

Retenção curta de seis consultas por 30 minutos, com isolamento por hash de origem e remoção por expiração ou nova conversa. Usa AES-GCM existente e PONTE_SENHA se configurada; sem senha fica em RAM, nunca grava texto puro. Arquivo fora do repositório sincronizado. Não armazena ações de escrita; filtro sensível não garante anonimização. Homologação adiada. Teste incluído, não executado.
