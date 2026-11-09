---
impacto: nada_mudou
secao: corrigido
titulo: Login, código de recuperação, chat do site e restauração de backup mais seguros
---
O bloqueio por senhas erradas passa a contar por conta e por endereço de origem, com um teto mais alto para a conta inteira, e concluir a troca de senha pelo link do e-mail libera o login. O código de recuperação da verificação em duas etapas ganhou limite de tentativas, as tentativas erradas vão para a auditoria e, quando o código é usado, as sessões abertas da conta são encerradas e a pessoa recebe um aviso por e-mail se a instalação tiver envio configurado. O chat do site conta o limite pelo endereço que o proxy da frente registrou e ganhou um teto por canal para novas conversas e mensagens. O restore.sh reaplica as permissões do banco depois de carregar o backup. A instalação feita pelo script Maestro nasce com cadastro só por convite, sem mudar uma escolha que já exista.
