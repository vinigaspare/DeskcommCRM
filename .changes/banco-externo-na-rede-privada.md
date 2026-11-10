---
impacto: exige_acao
secao: alterado
titulo: Banco de dados externo na rede privada passa a depender de liberação da instalação
---
O banco de dados externo deixa de aceitar, por padrão, endereço da rede privada (10.x, 172.16.x a 172.31.x e 192.168.x). Quem administra a instalação libera em Administração › Recursos opcionais, e com a liberação ligada tudo funciona como antes. Endereço interno do próprio servidor continua recusado sempre. A conexão já cadastrada fica gravada; enquanto a liberação estiver desligada, ela não abre e a tela da conexão explica o motivo.

## Requer atenção
Se alguma empresa usa banco externo num endereço da rede privada, depois de atualizar ligue a liberação em Administração › Recursos opcionais. Sem isso, as consultas a esse banco param.
