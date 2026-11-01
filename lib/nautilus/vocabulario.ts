/**
 * NAUTILUS: o vocabulário da interface nova (repaginação, Etapa 14).
 *
 * A chave é a frase de hoje (que também é a chave do dicionário); o valor é como
 * ela fica na interface nova, em português e em espanhol. Quem troca é o `useT`
 * (`lib/i18n/IdiomaProvider.tsx`), e só com a chave `interface_nova` ligada e o
 * idioma em português ou espanhol: a interface de hoje, os outros idiomas e os
 * testes dela continuam com o texto de sempre.
 *
 * A regra é o princípio 8 do plano: na tela de quem atende, "negócio" no lugar
 * de "lead", "Conversas" no lugar de "Inbox", "empresa" no lugar de "tenant",
 * sem "webhook" onde a pessoa só quer saber o que acontece. Termo técnico fica
 * onde ele é o nome certo para quem configura uma integração (a URL do webhook,
 * o token da API). Na virada (Etapa 15) estas frases podem passar para o
 * dicionário de vez.
 */
export const VOCABULARIO_DA_INTERFACE_NOVA: Readonly<Record<string, { pt: string; es: string }>> = {
  "Novo Lead": { pt: "Novo negócio", es: "Nuevo negocio" },
  "Criar lead": { pt: "Criar negócio", es: "Crear negocio" },
  "Editar lead": { pt: "Editar negócio", es: "Editar negocio" },
  "Ações do lead": { pt: "Ações do negócio", es: "Acciones del negocio" },
  "Lead atualizado": { pt: "Negócio atualizado", es: "Negocio actualizado" },
  "Salve o lead antes de anexar arquivos.": { pt: "Salve o negócio antes de anexar arquivos.", es: "Guarda el negocio antes de adjuntar archivos." },
  "Nenhum lead nesta pipeline ainda.": { pt: "Nenhum negócio neste funil ainda.", es: "Todavía no hay negocios en este embudo." },
  "Crie um lead manualmente neste pipeline.": { pt: "Crie um negócio à mão neste funil.", es: "Crea un negocio a mano en este embudo." },
  "Sem contato, este lead não recebe WhatsApp nem entra nas automações.": { pt: "Sem contato, este negócio não recebe WhatsApp nem entra nas automações.", es: "Sin contacto, este negocio no recibe WhatsApp ni entra en las automatizaciones." },
  "Importar leads de uma planilha": { pt: "Importar negócios de uma planilha", es: "Importar negocios desde una hoja de cálculo" },
  "leads criados": { pt: "negócios criados", es: "negocios creados" },
  "Campos do lead neste funil": { pt: "Campos do negócio neste funil", es: "Campos del negocio en este embudo" },
  "Leads": { pt: "Negócios", es: "Negocios" },
  "lead(s) e": { pt: "negócio(s) e", es: "negocio(s) y" },
  "Inbox": { pt: "Conversas", es: "Conversaciones" },
  "Abrir esta conversa no Inbox": { pt: "Abrir esta conversa", es: "Abrir esta conversación" },
  "Abrir conversa no Inbox": { pt: "Abrir conversa", es: "Abrir conversación" },
  "no Inbox": { pt: "em Conversas", es: "en Conversaciones" },
  "Novas conversas do Inbox entram em…": { pt: "Novas conversas entram em…", es: "Las conversaciones nuevas entran en…" },
  "Etapa de entrada das conversas do Inbox": { pt: "Etapa de entrada das conversas novas", es: "Etapa de entrada de las conversaciones nuevas" },
  "Macros da Inbox": { pt: "Macros das conversas", es: "Macros de las conversaciones" },
  "Instagram conectado. As mensagens do Direct aparecem na Inbox.": { pt: "Instagram conectado. As mensagens do Direct aparecem em Conversas.", es: "Instagram conectado. Los mensajes del Direct aparecen en Conversaciones." },
  "Caixa conectada. Os e-mails que chegarem a partir de agora aparecem na Inbox.": { pt: "Caixa conectada. Os e-mails que chegarem a partir de agora aparecem em Conversas.", es: "Buzón conectado. Los correos que lleguen a partir de ahora aparecen en Conversaciones." },
  "Mostrar na barra do Inbox": { pt: "Mostrar na barra da conversa", es: "Mostrar en la barra de la conversación" },
  "Desmarcado, a resposta sai da barra do Inbox e continua no atalho /.": { pt: "Desmarcado, a resposta sai da barra da conversa e continua no atalho /.", es: "Desmarcada, la respuesta sale de la barra de la conversación y sigue en el atajo /." },
  "Respostas rápidas: o texto cai no campo editável do Inbox; a imagem e o áudio entram na fila de anexos, com prévia, e você revisa antes de enviar.": { pt: "Respostas rápidas: o texto cai no campo de escrever da conversa; a imagem e o áudio entram na fila de anexos, com prévia, e você revisa antes de enviar.", es: "Respuestas rápidas: el texto cae en el campo de escribir de la conversación; la imagen y el audio entran en la fila de adjuntos, con vista previa, y revisas antes de enviar." },
  "O áudio fica na biblioteca e entra no Inbox na fila de anexos, como o `/`.": { pt: "O áudio fica na biblioteca e entra na conversa pela fila de anexos, como o `/`.", es: "El audio queda en la biblioteca y entra en la conversación por la fila de adjuntos, como el `/`." },
  "As mensagens continuam chegando ao Inbox, e sua equipe pode responder manualmente. Os testes são mensagens reais no WhatsApp, com os custos normais de uso.": { pt: "As mensagens continuam chegando em Conversas, e sua equipe pode responder à mão. Os testes são mensagens reais no WhatsApp, com os custos normais de uso.", es: "Los mensajes siguen llegando a Conversaciones y tu equipo puede responder a mano. Las pruebas son mensajes reales en WhatsApp, con los costos normales de uso." },
  "Quando entrar um contato novo (webhook)": { pt: "Quando chegar um contato pelo formulário", es: "Cuando llegue un contacto por el formulario" },
  "Quando um lead mudar de etapa": { pt: "Quando um negócio mudar de etapa", es: "Cuando un negocio cambie de etapa" },
  "Quando um lead encerrado for reaberto": { pt: "Quando um negócio encerrado for reaberto", es: "Cuando se reabra un negocio cerrado" },
  "Quando o responsável do lead mudar": { pt: "Quando o responsável do negócio mudar", es: "Cuando cambie el responsable del negocio" },
  "Quando um lead ganhar uma tag": { pt: "Quando um negócio ganhar uma etiqueta", es: "Cuando un negocio reciba una etiqueta" },
  "Quando um lead ficar N dias na mesma etapa": { pt: "Quando um negócio ficar N dias na mesma etapa", es: "Cuando un negocio pase N días en la misma etapa" },
  "Criar/mover lead no funil": { pt: "Criar ou mover o negócio no funil", es: "Crear o mover el negocio en el embudo" },
  "Criar/mover lead": { pt: "Criar ou mover negócio", es: "Crear o mover negocio" },
  "Avisar outro sistema (webhook)": { pt: "Avisar outro sistema", es: "Avisar a otro sistema" },
  "Disparado por uma automação em Webhooks": { pt: "Disparado por uma automação", es: "Activado por una automatización" },
  "Leads recebidos": { pt: "Contatos recebidos", es: "Contactos recibidos" },
  "Título do lead": { pt: "Título do negócio", es: "Título del negocio" },
  "Contato do lead": { pt: "Contato do negócio", es: "Contacto del negocio" },
  "Nome do lead": { pt: "Nome do contato", es: "Nombre del contacto" },
  "Tags do lead": { pt: "Etiquetas do negócio", es: "Etiquetas del negocio" },
  "Ver o lead no funil": { pt: "Ver o negócio no funil", es: "Ver el negocio en el embudo" },
  "Cadastrar como campo do lead": { pt: "Cadastrar como campo do negócio", es: "Registrar como campo del negocio" },
  "Campo cadastrado. Ele já aparece no card do lead e pode ser usado nas mensagens.": { pt: "Campo cadastrado. Ele já aparece no cartão do negócio e pode ser usado nas mensagens.", es: "Campo registrado. Ya aparece en la tarjeta del negocio y se puede usar en los mensajes." },
  "Funcionou! Um lead de teste entrou no seu funil.": { pt: "Funcionou! Um negócio de teste entrou no seu funil.", es: "¡Funcionó! Un negocio de prueba entró en tu embudo." },
  "Cada envio para o endereço abaixo vira um lead no seu funil, automaticamente.": { pt: "Cada envio para o endereço abaixo vira um negócio no seu funil, sozinho.", es: "Cada envío a la dirección de abajo se convierte en un negocio en tu embudo, solo." },
  "3. Cole no seu site — cada envio vira um lead aqui dentro.": { pt: "3. Cole no seu site. Cada envio vira um negócio aqui dentro.", es: "3. Pégalo en tu sitio. Cada envío se convierte en un negocio aquí dentro." },
  "Autorizar IA para leads deste formulário": { pt: "Deixar a IA atender quem vem deste formulário", es: "Dejar que la IA atienda a quien llega por este formulario" },
  "Cada lead vai para a próxima pessoa da fila, nesta ordem. Quem está pausado é pulado sem sair da fila.": { pt: "Cada negócio vai para a próxima pessoa da fila, nesta ordem. Quem está pausado é pulado sem sair da fila.", es: "Cada negocio va a la siguiente persona de la fila, en este orden. Quien está en pausa se salta sin salir de la fila." },
  "Lead criado": { pt: "Negócio criado", es: "Negocio creado" },
  "Cancelar se o lead responder": { pt: "Cancelar se o cliente responder", es: "Cancelar si el cliente responde" },
  "Tags para gravar no lead": { pt: "Etiquetas para gravar no negócio", es: "Etiquetas para guardar en el negocio" },
  "Separe por vírgula. Tags que o lead já tem são mantidas e nada é apagado.": { pt: "Separe por vírgula. As etiquetas que o negócio já tem continuam e nada é apagado.", es: "Separa con comas. Las etiquetas que el negocio ya tiene se mantienen y no se borra nada." },
  "O lead não receberá mais mensagens deste fluxo. Diferente de pausar, isto não pode ser desfeito.": { pt: "O cliente não vai receber mais mensagens deste fluxo. Diferente de pausar, isto não pode ser desfeito.", es: "El cliente no recibirá más mensajes de este flujo. A diferencia de pausar, esto no se puede deshacer." },
  "O lead não receberá mais mensagens deste fluxo. Essa ação não pode ser desfeita.": { pt: "O cliente não vai receber mais mensagens deste fluxo. Isso não pode ser desfeito.", es: "El cliente no recibirá más mensajes de este flujo. Esto no se puede deshacer." },
  "a pessoa da tarefa não é desta conta; a tarefa vai para o dono do lead.": { pt: "a pessoa da tarefa não é desta conta; a tarefa vai para o dono do negócio.", es: "la persona de la tarea no es de esta cuenta; la tarea va al dueño del negocio." },
  "Fluxos automáticos de reengajamento — silêncio, etapa, webhook ou resposta do contato, sem intervenção em cada mensagem.": { pt: "Retomam sozinhos a conversa que esfriou: por silêncio, por etapa, por automação ou pela resposta do cliente, sem você mexer em cada mensagem.", es: "Retoman solos la conversación que se enfrió: por silencio, por etapa, por automatización o por la respuesta del cliente, sin que toques cada mensaje." },
  "Gestão de membros, roles e atendimento do tenant.": { pt: "Quem trabalha aqui, com qual papel e como atende.", es: "Quién trabaja aquí, con qué rol y cómo atiende." },
  "perderá acesso ao tenant. Esta ação pode ser desfeita reconvidando o membro.": { pt: "vai perder o acesso à empresa. Para desfazer, é só convidar de novo.", es: "perderá el acceso a la empresa. Para deshacerlo, basta con invitarle de nuevo." },
  "Audit Log": { pt: "Histórico de ações", es: "Historial de acciones" },
  "Dashboard": { pt: "Painel", es: "Panel" },
  "Tenants": { pt: "Empresas", es: "Empresas" },
  "Audit": { pt: "Auditoria", es: "Auditoría" },
  "Incidents": { pt: "Incidentes", es: "Incidentes" },
  "Usage": { pt: "Uso", es: "Uso" },
  "Users": { pt: "Usuários", es: "Usuarios" },
  "Platform Admins": { pt: "Administradores", es: "Administradores" },
  "Novo tenant": { pt: "Nova empresa", es: "Nueva empresa" },
  "Tenant criado com sucesso!": { pt: "Empresa criada.", es: "Empresa creada." },
  "Erro ao criar tenant:": { pt: "Erro ao criar a empresa:", es: "Error al crear la empresa:" },
  "Erro inesperado ao criar tenant": { pt: "Erro inesperado ao criar a empresa", es: "Error inesperado al crear la empresa" },
  "Reativar tenant": { pt: "Reativar empresa", es: "Reactivar empresa" },
  "Suspender tenant": { pt: "Suspender empresa", es: "Suspender empresa" },
  "Excluir tenant": { pt: "Excluir empresa", es: "Eliminar empresa" },
  "Nenhum tenant encontrado": { pt: "Nenhuma empresa encontrada", es: "No se encontró ninguna empresa" },
  "Ver tenant": { pt: "Ver empresa", es: "Ver empresa" },
  "Filtrar por tenant": { pt: "Filtrar por empresa", es: "Filtrar por empresa" },
  "Visão cross-tenant — atualiza a cada 30 segundos.": { pt: "Todas as empresas. Atualiza a cada 30 segundos.", es: "Todas las empresas. Se actualiza cada 30 segundos." },
  "Consumo de mensagens, conversas e AI por tenant": { pt: "Consumo de mensagens, conversas e IA por empresa", es: "Consumo de mensajes, conversaciones e IA por empresa" },
  "Não foi possível carregar os dados do tenant. Tente recarregar a página.": { pt: "Não foi possível carregar os dados da empresa. Tente recarregar a página.", es: "No fue posible cargar los datos de la empresa. Intenta recargar la página." },
  "Não foi possível carregar o status de saúde do tenant. Tente recarregar a página.": { pt: "Não foi possível carregar a saúde da empresa. Tente recarregar a página.", es: "No fue posible cargar el estado de la empresa. Intenta recargar la página." },
  "Não foi possível carregar o agente do tenant. Tente recarregar a página.": { pt: "Não foi possível carregar o agente da empresa. Tente recarregar a página.", es: "No fue posible cargar el agente de la empresa. Intenta recargar la página." },
  "Nenhuma empresa paga ainda. Atribua um plano no painel da empresa, em Tenants.": { pt: "Nenhuma empresa paga ainda. Atribua um plano no painel da empresa, em Empresas.", es: "Ninguna empresa paga todavía. Asigna un plan en el panel de la empresa, en Empresas." },
  "Anonimização tenant": { pt: "Anonimizar empresa", es: "Anonimizar empresa" },
  "LGPD — Cross-tenant": { pt: "LGPD de todas as empresas", es: "LGPD de todas las empresas" },
  "LGPD Cross-tenant": { pt: "LGPD de todas as empresas", es: "LGPD de todas las empresas" },
  "Somente leitura — aprovação é feita pelo operador no contexto do tenant.": { pt: "Só leitura. Quem aprova é a própria empresa, dentro do sistema dela.", es: "Solo lectura. Quien aprueba es la propia empresa, dentro de su sistema." },
};

/** A frase da interface nova, ou `null` quando a frase não muda (ou o idioma não é pt/es). */
export function fraseDaInterfaceNova(texto: string, idioma: string): string | null {
  const entrada = VOCABULARIO_DA_INTERFACE_NOVA[texto];
  if (!entrada) return null;
  if (idioma === "es") return entrada.es;
  if (idioma === "pt-BR" || idioma === "pt") return entrada.pt;
  return null;
}

/** A frase que segue para o `traduzir`: a nova, com a chave ligada e a frase na lista; senão, a de sempre. */
export function paraOVocabulario(texto: string, idioma: string, interfaceNova: boolean): string {
  return (interfaceNova ? fraseDaInterfaceNova(texto, idioma) : null) ?? texto;
}
