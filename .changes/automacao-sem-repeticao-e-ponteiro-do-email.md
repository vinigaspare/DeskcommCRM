---
impacto: nada_mudou
secao: corrigido
titulo: Automação não repete o mesmo evento e a leitura do e-mail não desfaz ajustes do canal
---
Uma regra de automação roda no máximo uma vez para cada evento. Quando o mesmo evento voltava à fila (uma gravação que falhou ou um passo que demorou demais), a regra podia rodar de novo e mandar a mensagem, o e-mail ou o webhook duas vezes. A fila de eventos também deixa de sobrescrever o resultado de outra rodada que já tinha concluído o mesmo evento.

A leitura periódica da caixa de e-mail grava só a posição da leitura. Fechar a IA do canal, pausar o canal, reconectar a caixa ou desconectá-la enquanto a leitura roda deixa de ser desfeito por ela.

A cobrança só reativa uma empresa suspensa por um período de teste que ainda vale. Plano com entrada paga e teste vencido esperam a confirmação do provedor de pagamento.
