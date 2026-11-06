# Anonimização pela tela, no crm-teste

Prova da migration 9931, feita em 05/11/2026 na imagem `479cb08`, na organização Beta, com dados fictícios. Nenhuma mensagem foi enviada, e o contato, a conversa, o lead, a regra e o usuário da prova foram apagados pelo id no fim. Os 18 passos medidos estão em `registro.json`, e o roteiro em `prova-no-ar.mjs`.

![Ficha do contato antes de anonimizar](1-contato-antes.png)

![Confirmação da anonimização](2-confirmacao.png)

![Ficha do contato depois de anonimizar](3-contato-depois.png)

![Aba de atividade com o motivo da parada](4-atividade.png)

As imagens 1 e 3 foram cortadas para não mostrar o nome de um funil da organização.

## Migration 9932 e prospecção

Prova feita em 06/11/2026 na imagem `b7f2627`, também na Beta e com dados fictícios. O roteiro é `prova-event-log-e-agente.mjs`, e o resultado está em `registro-event-log-e-agente.json`.

Os 12 passos do `event_log` passaram, com o contato anonimizado pela tela. Os eventos da prova nasceram como `done`, então nenhum consumidor os pegou. O gatilho de `messages` não entrou aqui, porque uma mensagem nova poderia acionar um agente. Ele é medido em `tests/invariants/lgpd-eventos-do-contato-anonimizado.test.ts`.

Os 2 passos da prospecção falharam antes de chegar à correção: a rota recusou com 422 porque a sessão de WhatsApp da Beta está `FAILED`. A correção não foi provada no ar. A medição dela é a de `tests/invariants/prospecting-agent-setup.test.ts`.
