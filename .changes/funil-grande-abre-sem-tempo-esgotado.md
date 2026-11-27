---
impacto: nada_mudou
secao: corrigido
titulo: Funil com milhares de negócios abre sem "tempo esgotado", inclusive com busca
---
Em funis com alguns milhares de negócios, o quadro e o "Carregar mais" de uma coluna podiam parar com a mensagem "canceling statement due to statement timeout". Para cada card, o banco procurava o telefone do contato mesmo sem nada digitado na busca, e cada leitura de contato conferia também a regra de quem pode editar contatos, linha por linha. Agora o telefone só é procurado quando há busca, e a regra de edição vale só para criar, editar e apagar. Quem pode ver e quem pode editar contatos não muda. Numa coluna de 9 mil negócios, a montagem caiu de cerca de 1 segundo para cerca de 30 milissegundos no banco de teste. A atualização aplica a mudança do banco sozinha.
