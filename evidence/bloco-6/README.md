# Bloco 6 do pós-virada: 6.1 e 6.2

Provas de 02/11/2026 na Empresa Beta, no banco de teste, com contatos de número inválido e canais que não mandam nada para fora. O relato completo está na nota do plano ("Execução do Bloco 6 (6.1 e 6.2)").

## 6.2: resposta de campanha no rodízio

O envio da campanha deixou as 3 conversas sem dono, e cada resposta caiu numa pessoa diferente. Registro passo a passo em `6.2-registro.json`, incluindo o controle: a versão anterior entregou a conversa ao Bruno no envio, antes de qualquer resposta.

| Imagem | O que mostra |
|---|---|
| `6.2-caixa-de-entrada-ana.png` | A Ana vê em "Minhas" só a conversa do contato 1, com as três mensagens dele, inclusive a que reabriu a conversa encerrada. |
| `6.2-caixa-de-entrada-bruno.png` | O Bruno vê a conversa do contato 3 e a do contato de controle, que a versão anterior entregou a ele no envio. |
| `6.2-caixa-de-entrada-carla.png` | A Carla vê só a conversa do contato 2, com a mensagem da campanha e a resposta "Tem sábado?". |

## 6.1: IA lendo áudio e imagem

| Imagem | O que mostra |
|---|---|
| `6.1-audio-longo-na-conversa.png` | Nota de voz de 6 min 10 s: o balão diz que a IA não leu o arquivo e por quê (acima do limite de 5 minutos). Registro em `6.1-audio-longo-registro.json`. |
| `6.1-midias-na-conversa.png` | Leitura feita pelo worker do crm-teste: a descrição da foto e o texto do comprovante em PDF aparecem como "Descrição para a IA"; o áudio curto mostra o motivo de não ter sido transcrito (sem chave da OpenAI na Beta naquele momento). Registro em `6.1-midias-registro.json`. |
