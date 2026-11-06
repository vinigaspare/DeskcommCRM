---
impacto: nada_mudou
secao: corrigido
titulo: "Anonimizar um contato agora também limpa o arquivo de webhooks"
---

O corpo cru dos webhooks ficava legível até a retenção esvaziá-lo, em 7 dias, e o identificador das mensagens do WhatsApp, que traz o telefone, ficava até a linha ser apagada, em 90. Agora esses dados saem na hora de anonimizar, e uma mensagem na fila de reprocessamento não volta a entrar. Quem já estava anonimizado segue nos prazos da retenção, porque os dados que localizavam essas linhas já saíram da ficha. Nada a fazer na VPS.
