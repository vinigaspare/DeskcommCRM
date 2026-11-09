---
impacto: nada_mudou
secao: corrigido
titulo: A leitura de vídeo recebido tem prazo e não segura a fila
---
Quando a leitura de vídeo está ligada, cada etapa de processamento do vídeo que o contato manda tem prazo de dois minutos. Passado o prazo, o processamento daquele vídeo para e a conversa segue sem a descrição dele, e os outros eventos da instalação não ficam esperando atrás. O registro de erro do processamento também ficou com tamanho limitado.
