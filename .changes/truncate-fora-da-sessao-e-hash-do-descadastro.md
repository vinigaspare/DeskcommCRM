---
impacto: nada_mudou
secao: corrigido
titulo: Nenhuma sessão esvazia tabela, e a lista de descadastro de e-mail não revela quem saiu
---
Uma sessão do sistema não consegue mais esvaziar uma tabela inteira de uma vez, nem nas tabelas que forem criadas depois. Antes, esse comando passava por cima da separação entre empresas. A lista de quem pediu para não receber mais e-mail de campanha passa a guardar o endereço com uma chave que fica só no servidor. Sem ela, ninguém confere um e-mail conhecido contra a lista, e o mesmo endereço não se repete entre duas empresas. Quem já estava na lista continua bloqueado, e a regravação no formato novo acontece sozinha algumas horas depois da atualização.
