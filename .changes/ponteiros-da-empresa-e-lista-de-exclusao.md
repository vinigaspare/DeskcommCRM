---
impacto: nada_mudou
secao: corrigido
titulo: Dados de uma empresa só apontam para dados da mesma empresa, e a lista de exclusão guarda hash com chave
---
Uma etapa, tarefa, demanda ou qualquer outro registro da empresa não aceita mais o id de um registro de outra empresa, inclusive nas tabelas que um módulo cria ao ser instalado. Na atualização, o registro antigo que apontava para outra empresa perde essa ligação quando ela é opcional, e a auditoria da empresa diz quantos foram. A exclusão de uma empresa que ainda tem um registro de outra apontando para ela é recusada com o nome da tabela, em vez de dizer que a empresa não está mais suspensa. Conta do Instagram ligada sem login, que impedia a dona de conectar a própria conta, é desligada. O telefone da lista de exclusão das campanhas passa a ser guardado com uma chave da instalação. Os números já cadastrados continuam valendo, e o worker regrava os que têm contato três horas depois de subir. Se a instalação voltar para uma versão anterior, os números cadastrados ou regravados depois da atualização deixam de barrar campanha até a atualização ser refeita.
