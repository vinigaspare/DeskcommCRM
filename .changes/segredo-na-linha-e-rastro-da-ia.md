---
impacto: nada_mudou
secao: corrigido
titulo: Segredos presos à própria linha, rastro da IA limpo na anonimização e datas da agência no fuso da empresa
---
Cada segredo guardado (chave de IA, senha do banco externo, senha do trunk, chave do servidor MCP externo e segredos da tela de configuração) passa a abrir só na linha onde foi gravado. Quem copiar o texto cifrado de um lugar para outro no banco não consegue mais abri-lo. O que já estava guardado continua funcionando, e o worker converte para o formato novo três horas depois de subir, quando a janela de volta automática da atualização já fechou. Se a instalação voltar para uma versão anterior depois disso, as chaves ficam sem abrir até a atualização ser refeita. O rastro de cada turno da IA passa a gravar o texto de erro sem chave de provedor, e anonimizar um contato apaga esse texto nos turnos dele. As datas do painel da agência e da agência na tela da empresa saem no fuso da empresa, e deixam de trocar de dia quando a página termina de carregar depois das 21h no horário de Brasília.
