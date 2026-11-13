---
impacto: nada_mudou
secao: alterado
titulo: Contato pessoal fica fora da lista do funil, do dossiê do negócio, do Início e da barra de pergunta
---
O filtro Pessoais da tela de Contatos passa a aparecer só para gerente e administrador, que são os papéis que marcam e desmarcam. Pela API, quem não é gerente, e qualquer token de integração, recebe recusa ao pedir essa lista. O negócio de contato pessoal deixa de aparecer na lista paginada do funil, nos negócios parados do Início e nos dados que a barra de pergunta manda para a IA. A linha do tempo e a lista de pessoas de um negócio de contato pessoal respondem como negócio não encontrado, igual à ficha do negócio, e a pessoa marcada como pessoal sai da lista de pessoas de um negócio comum. Ganhar ou perder um negócio de contato pessoal pela tela, pela API ou pelo agente passa a ser recusado, como a edição já era; o pedido do cliente para não receber mais mensagens continua encerrando o negócio aberto dele. A lista de negócios da API voltou a incluir os negócios sem contato quando a empresa tem algum contato pessoal.
