# Ligar pelo CRM: prova pela tela

Tiradas em 12/11/2026 no app local apontado para o banco de teste, com as contas de teste da Beta e da Alfa. As ligações de teste foram só para o celular de teste do Vinicius.

## Eu ligo (API4COM)

1. ![token falso recusado](01-token-recusado.jpg): o cartão "Telefone para ligar pelo CRM" recusa um token falso com a frase de como gerar um token novo.
2. ![linha conectada](02-linha-conectada.jpg): a linha conectada ao ramal 1045, com o titular e os quatro últimos caracteres do token.
3. ![webphone fechado](03-webphone-fechado.jpg): "Eu ligo" com o Webphone fechado; a API4COM respondeu 424 sem discar, e a ficha diz o que fazer.
4. ![registro em Chamadas](04-registro-em-chamadas.jpg): a tentativa em Chamadas, como "Falhou", com o motivo.
5. ![chamando](05-chamando.jpg): a ligação de verdade, com o ramal atendido por um Asterisk de teste no lugar do Webphone.
6. ![na linha do tempo](06-ligacao-na-linha-do-tempo.jpg): a ligação fechada (caixa postal, 26 s) e a atividade na linha do tempo do negócio.
7. ![resultado e gravação](07-resultado-e-gravacao.jpg): o resultado "Caixa postal" com a anotação, e a gravação tocando em Chamadas.

## Ligar pelo WhatsApp (WaCalls)

8. ![os dois botões na Alfa](08-alfa-eu-ligo-e-whatsapp.jpg): "Eu ligo" e "Ligar pelo WhatsApp" na ficha da Alfa, com o 2342 pareado.
9. ![chamando pelo WhatsApp](09-whatsapp-chamando.jpg): o painel "Chamando…"; o painel de navegador do app bloqueia o microfone, por isso o aviso.
10. ![na linha do tempo](10-whatsapp-na-linha-do-tempo.jpg): a ligação sem resposta registrada na linha do tempo do negócio.

## Gravar e transcrever

11. ![transcrição e áudio](11-transcricao-e-audio-em-chamadas.jpg): a ligação pelo WhatsApp em Chamadas, com o áudio guardado pelo CRM tocando e as falas de equipe e cliente intercaladas. O áudio é um diálogo sintetizado com a voz do macOS, enviado pela mesma rota que o navegador usa; o texto truncado é da voz sintética.
12. ![interruptor ligado](12-gravar-e-transcrever-ligado.png): o interruptor "Gravar e transcrever as ligações da equipe", em Chamadas.
