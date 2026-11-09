---
impacto: nada_mudou
secao: corrigido
titulo: E-mail sem domínio verificado não fala pela ficha do contato, e um e-mail com defeito não trava a caixa
---
No canal de e-mail, o CRM passa a ler o resultado da verificação de domínio que o servidor da sua caixa grava em cada e-mail recebido (SPF, DKIM e DMARC). Quando nenhum deles aprova o domínio do remetente, o e-mail entra na ficha do endereço como antes, mas o pedido de parar dele não bloqueia a ficha nem encerra negócio ou demanda: só o e-mail daquela conversa para, a Inbox mostra o aviso e quem é gerente ou admin pode reabrir. Nesses e-mails a IA responde sem usar os dados da ficha e sem gravar memória. A ordem das mensagens na conversa passa a ser a hora em que o e-mail chegou, e não a data escrita no cabeçalho. Um e-mail que não consegue entrar no CRM é tentado em três leituras seguidas; depois disso a leitura passa dele, os seguintes entram normalmente e a Central avisa a equipe. Ele continua na caixa de entrada do e-mail.
