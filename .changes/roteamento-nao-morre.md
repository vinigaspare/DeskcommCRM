---
impacto: nada_mudou
secao: corrigido
titulo: Conversa em rodízio não perde a distribuição quando o sistema reinicia
---

Uma conversa esperando atendente livre podia sair da fila de distribuição para sempre se o processo fosse reiniciado na hora errada: ela seguia aberta, sem dono, e nada mais tentava entregá-la. Agora ela continua na fila, e as que tinham caído assim voltam para a distribuição na atualização. Mover negócios em lote também deixou de deixar um registro parado como pendente no histórico de eventos. Nada muda na instalação.
