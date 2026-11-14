---
impacto: nada_mudou
secao: alterado
titulo: Restaurar um backup não traz de volta quem pediu para ser apagado
---
O restore.sh agora aceita BANCO_ANTERIOR, com a connection string do banco que o backup vai substituir ou um dump dele tirado na hora pelo backup.sh. Antes de restaurar, ele guarda a lista de quem foi apagado a pedido nesse banco, e depois de restaurar anonimiza essas pessoas de novo, pela mesma anonimização do CRM. Sem BANCO_ANTERIOR o restore funciona como antes e avisa, antes de confirmar e no fim, que os apagamentos feitos depois do backup não foram reaplicados. Dá para reaplicar depois com restore.sh --reaplicar-apagamentos, enquanto o banco anterior existir.
