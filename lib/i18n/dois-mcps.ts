/**
 * Textos do 6.7 do Nautilus (dois MCPs e configuração guiada), em arquivo
 * próprio como os da recuperação: a chave é o texto em português e só o
 * espanhol tem linha. Entra no `DICIONARIO` por espalhamento.
 */
export const TEXTOS_DOIS_MCPS = {
  "Configuração guiada": { es: "Configuración guiada" },
  "O que a empresa precisa ter para começar. Cada item fica marcado sozinho quando está pronto.": {
    es: "Lo que la empresa necesita tener para empezar. Cada ítem se marca solo cuando está listo.",
  },
  "{feitos} de {total} prontos": { es: "{feitos} de {total} listos" },
  Essencial: { es: "Esencial" },
  "Quem implanta pelo assistente externo lê esta mesma lista, em Configurações › Assistente externo (MCP).": {
    es: "Quien implementa con el asistente externo lee esta misma lista, en Configuración › Asistente externo (MCP).",
  },
  "Ver a configuração completa": { es: "Ver la configuración completa" },
  "O que a empresa precisa ter para começar, com o que já está pronto.": {
    es: "Lo que la empresa necesita tener para empezar, con lo que ya está listo.",
  },
  // Os itens da lista (lib/nautilus/configuracao-guiada.ts).
  "Publicar os horários de atendimento": { es: "Publicar los horarios de atención" },
  "Os dias e horas de cada pessoa, para a agenda e o rodízio saberem quem está.": {
    es: "Los días y horas de cada persona, para que la agenda y la rotación sepan quién está.",
  },
  "Criar os tipos de agendamento": { es: "Crear los tipos de cita" },
  "O que o cliente pode marcar (consulta, visita, reunião) e quanto tempo dura.": {
    es: "Lo que el cliente puede agendar (consulta, visita, reunión) y cuánto dura.",
  },
  "Ensinar a IA sobre a empresa": { es: "Enseñarle a la IA sobre la empresa" },
  "Preços, serviços e perguntas frequentes, para a IA responder com o que é da empresa.": {
    es: "Precios, servicios y preguntas frecuentes, para que la IA responda con lo que es de la empresa.",
  },
  "Ligar uma automação": { es: "Activar una automatización" },
  "Uma tarefa que se repete e que o sistema pode fazer sozinho.": {
    es: "Una tarea que se repite y que el sistema puede hacer solo.",
  },
  "Definir as metas": { es: "Definir las metas" },
  "Quanto vender no mês e quantas agendas marcar por dia, para o painel medir.": {
    es: "Cuánto vender en el mes y cuántas citas agendar por día, para que el panel lo mida.",
  },
  "Trazer os contatos": { es: "Traer los contactos" },
  "A base de clientes que a empresa já tem, importada de uma planilha.": {
    es: "La base de clientes que la empresa ya tiene, importada de una hoja de cálculo.",
  },
  // Assistente externo (MCP).
  "Assistente externo (MCP)": { es: "Asistente externo (MCP)" },
  "Usar o CRM de dentro do Claude: o seu token pessoal e o de quem implanta.": {
    es: "Usar el CRM desde Claude: tu token personal y el de quien implementa.",
  },
  "Use o CRM de dentro do Claude ou de outro assistente que aceite MCP: pedir relatório, criar tarefa, mover negócio. O assistente age com as suas permissões, e nada dele manda mensagem a cliente.":
    {
      es: "Usa el CRM desde Claude o desde otro asistente que acepte MCP: pedir un informe, crear una tarea, mover un negocio. El asistente actúa con tus permisos, y nada de lo que hace envía mensajes a clientes.",
    },
  "Endereço do servidor MCP": { es: "Dirección del servidor MCP" },
  "O mesmo endereço para os dois tokens. É o token que decide o que o assistente pode fazer.": {
    es: "La misma dirección para los dos tokens. Es el token el que decide lo que el asistente puede hacer.",
  },
  "Para você usar": { es: "Para que lo uses tú" },
  "O assistente age como você: vê o que você vê na tela e faz o que você pode fazer. Pede relatório da equipe, cria tarefa, move negócio de etapa, liga e desliga automação. Se você sair da empresa ou mudar de papel, o token acompanha na hora.":
    {
      es: "El asistente actúa como tú: ve lo que ves en la pantalla y hace lo que puedes hacer. Pide el informe del equipo, crea tareas, mueve negocios de etapa, activa y pausa automatizaciones. Si sales de la empresa o cambias de rol, el token lo acompaña al instante.",
    },
  "Para quem implanta": { es: "Para quien implementa" },
  "Para quem monta a empresa: lê a configuração guiada, cria funil, agente e automação, convida a equipe e importa contatos. O agente nasce desligado e a automação nasce pausada; ligar fica com a empresa. Não mexe em conversa, negócio nem agenda.":
    {
      es: "Para quien arma la empresa: lee la configuración guiada, crea embudo, agente y automatización, invita al equipo e importa contactos. El agente nace apagado y la automatización nace pausada; activarlos queda en manos de la empresa. No toca conversaciones, negocios ni agenda.",
    },
  "Copie agora: este token não aparece de novo.": { es: "Cópialo ahora: este token no vuelve a aparecer." },
  "No Claude Code, cole no terminal:": { es: "En Claude Code, pégalo en la terminal:" },
  "Copiar token": { es: "Copiar token" },
  "Copiar comando": { es: "Copiar comando" },
  "Já copiei": { es: "Ya lo copié" },
  "Dê um nome ao token, por exemplo onde você vai usar.": { es: "Ponle un nombre al token, por ejemplo dónde lo vas a usar." },
  "Nome do token": { es: "Nombre del token" },
  "Ex.: Claude no meu computador": { es: "Ej.: Claude en mi computadora" },
  "Ex.: Implantação da agência": { es: "Ej.: Implementación de la agencia" },
  "Criar token": { es: "Crear token" },
  "Carregando os tokens": { es: "Cargando los tokens" },
  "Nenhum token ativo.": { es: "Ningún token activo." },
  "Último uso": { es: "Último uso" },
  Vence: { es: "Vence" },
  "O token vale por 90 dias. Revogado, para de funcionar na hora.": {
    es: "El token vale 90 días. Revocado, deja de funcionar al instante.",
  },
  "MCP de uso": { es: "MCP de uso" },
  "MCP de implantação": { es: "MCP de implementación" },
  "Dê um nome ao token.": { es: "Ponle un nombre al token." },
  "Só quem administra a empresa cria o token de implantação.": {
    es: "Solo quien administra la empresa crea el token de implementación.",
  },
  "Token não encontrado.": { es: "Token no encontrado." },
} as const;
