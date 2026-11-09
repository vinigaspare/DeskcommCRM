---
impacto: nada_mudou
secao: corrigido
titulo: Captação de leads com limite de tamanho e de envios, e automação dentro do teto diário do número
---
A rota que recebe leads de formulários e integrações passou a recusar envios grandes demais (acima de 256 KB) e guarda no arquivo de recebimento só o começo de corpos longos. O limite de envios agora vale por remetente, então um remetente com pressa não segura os envios dos outros, e numa fonte com assinatura só os envios assinados contam para a cota da fonte. Quando há recusa por tamanho ou por limite, a tela Leads recebidos mostra uma linha com o motivo, no máximo uma por minuto.

Um envio sem assinatura não altera mais o consentimento de um contato que já existia nem autoriza o contato para a IA, inclusive no formato do Respondi. A resposta continua visível no card novo. Numa fonte do Respondi sem assinatura, o contato deixa de ficar autorizado para a IA automaticamente.

As mensagens de automação passaram a contar no mesmo registro de envios do agente e das campanhas, e o teto diário do número (o limite configurado e o aquecimento de número novo) volta a valer para elas. Quando o teto do dia chega, a mensagem fica para a abertura da janela do dia seguinte.
