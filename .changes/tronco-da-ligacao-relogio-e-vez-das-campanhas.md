---
impacto: nada_mudou
secao: corrigido
titulo: Ligação pelo tronco da própria empresa, relógio só para quem administra a instalação e vez repartida nas campanhas
---
A ligação, manual ou da IA, sai sempre pelo tronco SIP com o nome que a tela de Trunk SIP mostra para colar no Asterisk, e a atualização acerta o nome guardado de quem tinha outro. O número de destino aceita só dígitos, com o + opcional na frente; espaços, hífens e parênteses digitados para facilitar a leitura são retirados. A empresa que desligou o próprio tronco não liga mais pelo tronco padrão do servidor e recebe a mensagem para ativá-lo em Configurações > Trunk SIP; a empresa que nunca cadastrou tronco segue no padrão como antes. A batida manual do relógio passa a exigir o administrador da instalação, além do segredo interno que o cron já usa, e a resposta informa só quais tarefas rodaram. A rodada de campanhas reparte a vez entre as empresas, e cada uma com campanha em andamento avança, mesmo quando outra tem muitas campanhas esperando o próprio horário ou teto do dia.
