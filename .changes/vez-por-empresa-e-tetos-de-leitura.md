---
impacto: nada_mudou
secao: corrigido
titulo: Cada empresa tem a sua vez nas filas do servidor, e leituras de arquivo e de rede ganharam teto
---
Numa instalação com várias empresas, as mensagens agendadas, as esperas de automação, a fila de eventos, o despacho da IA, os turnos do agente, o lembrete de tarefa e as devoluções de atendimento passam a atender uma empresa de cada vez, em vez de deixar quem tem a fila maior ocupar a rodada inteira. Dentro da mesma empresa a ordem continua a de antes, e com uma empresa só nada muda. Quem quiser ajustar quantos turnos do agente uma empresa ocupa ao mesmo tempo quando outra também está esperando pode usar QUEUE_MAX_CONCURRENCY_POR_EMPRESA no .env; sem ela vale a metade de QUEUE_MAX_CONCURRENCY. A importação de planilha XLSX lê só a primeira aba e recusa arquivo malformado ou grande demais, o teste do provedor de IA personalizado lê a resposta com limite de tamanho e de tempo, e a imagem dos itens no PDF da proposta passa a ser baixada pelo servidor com as mesmas verificações da mídia, aceitando PNG e JPEG.
