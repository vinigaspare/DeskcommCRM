---
impacto: capacidade_nova
secao: adicionado
titulo: Menu de filas na entrada, com o rodízio respeitando o setor escolhido
---

Em Configurações › Distribuição de atendimento dá para configurar um menu: a mensagem, as opções (número de 1 a 9 para cada setor) e a mensagem de opção inválida. Com ele ligado, a primeira mensagem de um atendimento novo recebe a pergunta, e a conversa só vai para o rodízio depois da escolha. O número escolhido grava o setor na conversa, e só quem é daquele setor recebe. Sem ninguém disponível no setor, a conversa espera e a Central avisa, como já acontece hoje, sem escapar para outro setor. No modo manual o setor é gravado e ninguém recebe automaticamente. O destino padrão do número não vence o setor escolhido, e os responsáveis do número continuam valendo.

Resposta inválida recebe a mensagem de opção inválida no máximo duas vezes, contando no máximo uma a cada 60 segundos. Depois disso, ou 30 minutos sem resposta desde a última pergunta, a conversa sai sem setor e vai para o rodízio geral. Setor sem atendente ativo não aparece como opção. O menu não vale para grupos, contatos bloqueados, anonimizados ou pessoais, número interno, quem pediu para sair, conversas que o agente de IA atende, conversas que já têm responsável e atendimentos em que já saiu mensagem de pessoa, campanha ou follow-up. Quando alguém da equipe responde durante o menu, ele se encerra. A lista da Inbox mostra o setor da conversa e ganhou o filtro por setor.

O menu depende do módulo Setores de atendimento, ligado em Administração › Sistema, e a tela diz isso quando ele está desligado. Nasce desligado em toda organização, e nada muda para quem não ligar. A atualização traz a coluna `conversations.sector_id` e a tabela `conversation_queue_menus`, aplicadas sozinhas pelo `update.sh`; quem integra pela API passa a receber `sector_id` nas conversas e pode filtrar a lista por ele.
