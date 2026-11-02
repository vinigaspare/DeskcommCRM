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
| `6.1-agente-respondeu-foto-pdf-audio-longo.png` | No crm-teste (versão `8fda20f`), pela conta da atendente de teste: a foto e o comprovante em PDF com o selo "A IA viu o arquivo" e as respostas da IA com os dados certos; o áudio de 6 min 10 s com o motivo e o cartão "Por que a IA passou para você", com o cliente avisado. |
| `6.1-agente-respondeu-video.png` | No crm-teste (versão `2de06b9`, worker com ffmpeg): o vídeo com o selo "A IA leu pela descrição", a descrição do quadro e a resposta da IA usando o endereço da unidade. |
| `6.1-midias-na-conversa.png` | Leitura feita pelo worker do crm-teste: a descrição da foto e o texto do comprovante em PDF aparecem como "Descrição para a IA"; o áudio curto mostra o motivo de não ter sido transcrito (sem chave da OpenAI na Beta naquele momento). Registro em `6.1-midias-registro.json`. |

Os turnos do agente de teste, mídia por mídia, estão em `6.1-turnos-registro.json`. Na primeira rodada, o áudio curto e o vídeo foram gravados sem `media_url`, e o turno não esperou a leitura; na repetição, com o campo preenchido como a entrada do WhatsApp grava, a IA respondeu com a transcrição ("quinta-feira às três da tarde") e com a descrição do vídeo.

## Chave de leitura de vídeo no editor do agente

Depois do 6.1, a leitura de vídeo ganhou chave no editor do agente ("Vídeos do cliente"), e uma versão nova que não manda o campo herda o valor da anterior. Provado no CRM local com um agente temporário da Beta, já apagado.

| Imagem | O que mostra |
|---|---|
| `evidence/bloco-6/chave-de-video/01-abre-ligada-da-v1-publicada.jpg` | O editor abre com a chave "Deixar o agente assistir aos vídeos que o cliente manda" ligada, lida da v1 publicada. |
| `evidence/bloco-6/chave-de-video/02-rascunho-v2-religado-apos-recarregar.jpg` | O rascunho v2 salvo com a chave ligada continua ligado depois de recarregar a página. |

## 6.3: recuperação de negócios perdidos

| Imagem | O que mostra |
|---|---|
| `6.3-configuracao-da-recuperacao.png` | Configurações › Recuperação de negócios perdidos aberta como a Empresa Alfa no servidor local, sem salvar: a explicação da P7 (WhatsApp automático só para quem já conversou, base fria por e-mail, ligação vira tarefa, "pare" e descadastro param tudo), o interruptor desligado e os primeiros passos do padrão do plano. |
