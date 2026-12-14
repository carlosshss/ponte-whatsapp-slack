# T-P2-C02 — Desconexão local do Mercado Livre

Base: c1af4676edf31c8bd27126348d37749ae5ef0e74.

Robô › Integrações › Mercado Livre: desconectar exige revisão atual, transporte protegido, CSRF, reautenticação e confirmação. Grava configuração vazia cifrada, que prevalece sobre configuração legada. Não permite reativar sem nova credencial. Consultas em andamento não entregam resultado de outra revisão; cache e compartilhamento de chamadas são isolados por revisão.

Limites: desconexão não revoga o consentimento remoto nem promete apagar segredos históricos de backups, configurações legadas ou arquivo de renovação. Uma chamada já enviada ao provedor pode terminar; a Ponte bloqueia novas chamadas da revisão antiga nos pontos verificados. Revogação remota deve ser efetuada na conta oficial. Sem exclusão de arquivos de produção neste lote.

Aceite: executar npm test no S20; com credencial de teste, salvar, pausar, reativar e desconectar; testar revisão concorrente e ausência de credenciais no retorno. Teste automatizado incluído; não executado no S20. Publicação pela fila vigente.
