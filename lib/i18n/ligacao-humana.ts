/**
 * Textos da ligação que a pessoa faz pelo CRM (Nautilus, Fase 2 da paridade com
 * a 3C), no molde dos outros assuntos: a chave é o texto em português e só o
 * espanhol tem linha. Entra no `DICIONARIO` por espalhamento.
 */
export const TEXTOS_LIGACAO_HUMANA = {
  // Ficha do negócio: o botão Ligar e o resultado.
  "Eu ligo": { es: "Yo llamo" },
  "Ligar pelo WhatsApp": { es: "Llamar por WhatsApp" },
  "Ligando para o contato…": { es: "Llamando al contacto…" },
  "Não deu para ligar agora.": { es: "No se pudo llamar ahora." },
  "Em ligação. Fale pelo Webphone.": { es: "En llamada. Hable por el Webphone." },
  "Chamando o contato. Fale pelo Webphone.": { es: "Llamando al contacto. Hable por el Webphone." },
  "ninguém atendeu": { es: "nadie contestó" },
  "Marcar como foi a ligação": { es: "Registrar cómo fue la llamada" },
  "Conecte o seu telefone": { es: "Conecte su teléfono" },
  "A API4COM recusou o seu token. Cole um token novo no seu perfil para voltar a ligar.": {
    es: "API4COM rechazó su token. Pegue un token nuevo en su perfil para volver a llamar.",
  },
  "Para ligar daqui, conecte a sua linha da API4COM no seu perfil. Você atende no Webphone da API4COM, a extensão do Chrome, e cada ligação fica registrada na ficha.": {
    es: "Para llamar desde aquí, conecte su línea de API4COM en su perfil. Usted atiende en el Webphone de API4COM, la extensión de Chrome, y cada llamada queda registrada en la ficha.",
  },
  "Agora não": { es: "Ahora no" },
  "Ir para o perfil": { es: "Ir al perfil" },
  "Como foi a ligação?": { es: "¿Cómo fue la llamada?" },
  "Fica registrado na ligação, aqui na ficha e em Chamadas.": { es: "Queda registrado en la llamada, aquí en la ficha y en Llamadas." },
  "Resultado da ligação": { es: "Resultado de la llamada" },
  "Anotação (opcional)": { es: "Anotación (opcional)" },
  "Ex.: pediu proposta por e-mail até sexta": { es: "Ej.: pidió la propuesta por correo hasta el viernes" },
  "Não deu para salvar agora.": { es: "No se pudo guardar ahora." },
  "Marcou horário": { es: "Agendó un horario" },
  "Pediu retorno": { es: "Pidió que lo llamen de nuevo" },
  "Caixa postal": { es: "Buzón de voz" },
  // Perfil: o telefone da pessoa.
  "Telefone para ligar pelo CRM": { es: "Teléfono para llamar desde el CRM" },
  "As ligações saem pela API4COM, com o seu usuário de lá. Você atende no Webphone da API4COM, a extensão do Chrome, e cada ligação fica registrada na ficha do negócio.": {
    es: "Las llamadas salen por API4COM, con su usuario de allí. Usted atiende en el Webphone de API4COM, la extensión de Chrome, y cada llamada queda registrada en la ficha del negocio.",
  },
  "A API4COM recusou o seu token. Cole um token novo para voltar a ligar.": {
    es: "API4COM rechazó su token. Pegue un token nuevo para volver a llamar.",
  },
  "Conectado ao ramal {ramal}, de {titular}.": { es: "Conectado a la extensión {ramal}, de {titular}." },
  "Conectado ao ramal {ramal}.": { es: "Conectado a la extensión {ramal}." },
  "Token terminado em {fim}.": { es: "Token que termina en {fim}." },
  "O resultado de cada ligação aparece na ficha cerca de um minuto depois que ela termina.": {
    es: "El resultado de cada llamada aparece en la ficha cerca de un minuto después de que termina.",
  },
  "Para ligar, deixe o Webphone aberto no Chrome, com \"Você está online\", e use o botão Eu ligo na ficha do negócio.": {
    es: "Para llamar, deje el Webphone abierto en Chrome, con \"Você está online\", y use el botón Yo llamo en la ficha del negocio.",
  },
  "Trocar token": { es: "Cambiar token" },
  "No Portal da API4COM, abra o menu Webphone, instale a extensão no Chrome e entre com o seu usuário.": {
    es: "En el Portal de API4COM, abra el menú Webphone, instale la extensión en Chrome e ingrese con su usuario.",
  },
  "Ainda no Portal, em Tokens de acesso, crie um token com a validade Nunca expira.": {
    es: "En el mismo Portal, en Tokens de acceso, cree un token con la validez Nunca expira.",
  },
  "Cole o token abaixo. Ele fica guardado cifrado e só serve para as suas ligações.": {
    es: "Pegue el token abajo. Queda guardado cifrado y solo sirve para sus llamadas.",
  },
  "Token da API4COM": { es: "Token de API4COM" },
  "Não deu para conectar agora.": { es: "No se pudo conectar ahora." },
  "Cole o token inteiro, como a API4COM mostrou.": { es: "Pegue el token completo, como lo mostró API4COM." },
  "A API4COM recusou esse token. Gere um novo em Tokens de acesso, com validade Nunca expira, e cole aqui.": {
    es: "API4COM rechazó ese token. Genere uno nuevo en Tokens de acceso, con validez Nunca expira, y péguelo aquí.",
  },
  "Esse usuário da API4COM ainda não tem ramal. Peça a quem administra a conta da API4COM para liberar o plano e tente de novo.": {
    es: "Ese usuario de API4COM todavía no tiene extensión. Pida a quien administra la cuenta de API4COM que habilite el plan e intente de nuevo.",
  },
  "Não deu para falar com a API4COM agora. Tente de novo em alguns segundos.": {
    es: "No se pudo hablar con API4COM ahora. Intente de nuevo en unos segundos.",
  },
  "O servidor não conseguiu guardar o token. Avise quem administra a instalação.": {
    es: "El servidor no pudo guardar el token. Avise a quien administra la instalación.",
  },
  "O servidor não conseguiu guardar o token. Tente de novo.": { es: "El servidor no pudo guardar el token. Intente de nuevo." },
  // Por que a ligação não saiu.
  "Você ainda não conectou o seu telefone. Cole o seu token da API4COM em Configurações › Perfil, em Telefone.": {
    es: "Usted todavía no conectó su teléfono. Pegue su token de API4COM en Configuración › Perfil, en Teléfono.",
  },
  "A API4COM recusou o seu token. Cole um token novo em Configurações › Perfil, em Telefone.": {
    es: "API4COM rechazó su token. Pegue un token nuevo en Configuración › Perfil, en Teléfono.",
  },
  "O seu plano na API4COM não permite ligar agora. Fale com quem administra a conta da API4COM.": {
    es: "Su plan en API4COM no permite llamar ahora. Hable con quien administra la cuenta de API4COM.",
  },
  "A API4COM não achou o seu ramal. Tente de novo; se continuar, conecte o telefone de novo em Configurações › Perfil, em Telefone.": {
    es: "API4COM no encontró su extensión. Intente de nuevo; si continúa, conecte el teléfono de nuevo en Configuración › Perfil, en Teléfono.",
  },
  "A API4COM recusou o número do contato. Confira o telefone na ficha.": {
    es: "API4COM rechazó el número del contacto. Revise el teléfono en la ficha.",
  },
  "O seu Webphone da API4COM está fechado ou offline. Abra a extensão no Chrome, confira se aparece \"Você está online\" e tente de novo.": {
    es: "Su Webphone de API4COM está cerrado o sin conexión. Abra la extensión en Chrome, verifique que aparezca \"Você está online\" e intente de nuevo.",
  },
  "Foram muitas ligações neste minuto. Espere um pouco e tente de novo.": {
    es: "Fueron muchas llamadas en este minuto. Espere un poco e intente de nuevo.",
  },
  "A API4COM está indisponível agora. Tente de novo em alguns segundos.": {
    es: "API4COM no está disponible ahora. Intente de nuevo en unos segundos.",
  },
  "Você já está numa ligação. Desligue no Webphone antes de ligar de novo.": {
    es: "Usted ya está en una llamada. Cuelgue en el Webphone antes de llamar de nuevo.",
  },
  // Chamadas: o registro.
  "A IA liga para esse número e conduz a chamada. Para falar você mesmo, use o botão Eu ligo na ficha do negócio.": {
    es: "La IA llama a ese número y conduce la llamada. Para hablar usted mismo, use el botón Yo llamo en la ficha del negocio.",
  },
  "Histórico das ligações da IA e das ligações feitas pela equipe no CRM.": {
    es: "Historial de las llamadas de la IA y de las llamadas que hizo el equipo en el CRM.",
  },
  "A API4COM não devolveu o resultado desta ligação.": { es: "API4COM no devolvió el resultado de esta llamada." },
  "Quem ligou ainda não marcou como foi.": { es: "Quien llamó todavía no registró cómo fue." },
  "Gravação": { es: "Grabación" },
  "Ligação não encontrada.": { es: "Llamada no encontrada." },
  "Esta ligação não tem gravação.": { es: "Esta llamada no tiene grabación." },
  "Não deu para buscar a gravação agora. Tente de novo.": { es: "No se pudo obtener la grabación ahora. Intente de nuevo." },
  "A gravação ainda não ficou pronta. Tente de novo em alguns minutos.": {
    es: "La grabación todavía no está lista. Intente de nuevo en unos minutos.",
  },
  "Só quem fez a ligação marca o resultado.": { es: "Solo quien hizo la llamada registra el resultado." },
  "A ligação ainda não terminou.": { es: "La llamada todavía no terminó." },
  // Gravar e transcrever as ligações da equipe.
  "As ligações da equipe passam a ser gravadas e transcritas.": { es: "Las llamadas del equipo pasan a ser grabadas y transcritas." },
  "Gravação e transcrição desligadas.": { es: "Grabación y transcripción desactivadas." },
  "Gravar e transcrever as ligações da equipe": { es: "Grabar y transcribir las llamadas del equipo" },
  "Vale para o Eu ligo e para o Ligar pelo WhatsApp. O áudio e o texto ficam na ligação, aqui em Chamadas. A transcrição usa a chave de IA da empresa. Avise o cliente, no começo da ligação, que ela é gravada.": {
    es: "Vale para Yo llamo y para Llamar por WhatsApp. El audio y el texto quedan en la llamada, aquí en Llamadas. La transcripción usa la clave de IA de la empresa. Avise al cliente, al comienzo de la llamada, que está siendo grabada.",
  },
  "Gravando esta ligação": { es: "Grabando esta llamada" },
  "A gravação das ligações está desligada nesta empresa.": { es: "La grabación de las llamadas está desactivada en esta empresa." },
  "Só quem fez a ligação manda o áudio dela.": { es: "Solo quien hizo la llamada envía su audio." },
  "Áudio vazio.": { es: "Audio vacío." },
  "Formato de áudio não aceito.": { es: "Formato de audio no aceptado." },
  "O áudio passou do tamanho máximo.": { es: "El audio superó el tamaño máximo." },
  "Não deu para guardar o áudio.": { es: "No se pudo guardar el audio." },
  "A transcrição desta ligação ainda não saiu. O CRM tenta de novo sozinho.": { es: "La transcripción de esta llamada todavía no salió. El CRM lo intenta de nuevo solo." },
  "Esta ligação não tem áudio para transcrever.": { es: "Esta llamada no tiene audio para transcribir." },
  "Não há quem transcreva: cadastre a chave de IA da empresa em Provedores de IA.": { es: "No hay quién transcriba: registre la clave de IA de la empresa en Proveedores de IA." },
  "O limite de gasto com IA deste mês foi atingido, e a transcrição parou.": { es: "Se alcanzó el límite de gasto con IA de este mes, y la transcripción se detuvo." },
  // Painel do gestor: as ligações da equipe por pessoa.
  "Ligações da equipe": { es: "Llamadas del equipo" },
  "Pessoa que saiu da equipe": { es: "Persona que dejó el equipo" },
  "Abrir Chamadas": { es: "Abrir Llamadas" },
  "Marcaram horário": { es: "Agendaron horario" },
  "Pelo WhatsApp": { es: "Por WhatsApp" },
} as const;
