/**
 * Labels pt-br congelados da aba Automações (UI-T3). Fonte única — a timeline
 * de atividade (UI-T4) importa os mesmos mapas, nunca redeclara os textos.
 */
import type { TRIGGER_EVENTS } from "@/lib/schemas/webhooks";

export type TriggerEvent = (typeof TRIGGER_EVENTS)[number];
export type ActionType =
  | "create_or_move_lead"
  | "send_whatsapp_message"
  | "send_email"
  | "send_ai_message"
  | "add_tag"
  | "assign_owner"
  | "call_webhook"
  | "start_message_flow"
  | "handoff_to_team"
  | "create_task"
  | "apply_task_plan"
  // #2642 — o único destino que não é o lead: a EQUIPE.
  | "notify_team"
  // Nautilus (9915): as duas ações do Instagram.
  | "instagram_reply_comment"
  | "instagram_send_dm"
  // Nautilus (9922): o evento de uma regra de "Eventos para as plataformas".
  | "send_platform_event"
  // Nautilus 6.6: a IA liga para o contato.
  | "call_with_ai";

export const TRIGGER_LABELS: Record<TriggerEvent, string> = {
  "lead.created": "Quando chegar um contato pelo formulário",
  "lead.stage_changed": "Quando um negócio mudar de etapa",
  // #1528 — os quatro que nascem do trigger do banco e valem para todo caminho
  // que termina num UPDATE do lead (arraste, botão, lote, IA, o mover da
  // automação). Criar já ganho/perdido ou já com dono NÃO emite: o trigger
  // retorna cedo no INSERT. A frase diz o DESFECHO, que é
  // o que quem integra escuta — não o botão que a pessoa apertou.
  "lead.won": "Quando um negócio for ganho",
  "lead.lost": "Quando um negócio for perdido",
  "lead.reopened": "Quando um negócio encerrado for reaberto",
  "lead.assigned": "Quando o responsável do negócio mudar",
  "message.received": "Quando chegar mensagem no WhatsApp",
  // A frase é do ponto de vista de quem RECEBE o aviso: a falha é do envio, e
  // é ela que manda o integrador verificar. "não for entregue" cobre os dois
  // caminhos que emitem (recusa da plataforma e pré-voo), sem prometer que a
  // causa é sempre a mesma.
  "message.failed": "Quando uma mensagem não for entregue",
  "lead.tag_added": "Quando um negócio ganhar uma etiqueta",
  "contact.tag_added": "Quando um contato ganhar uma tag",
  // #2812 — a frase diz a TRANSIÇÃO (ficha que estava SEM número recebe um), e
  // não "contato atualizado": o que interessa a quem monta a regra é o fato
  // novo, e "atualizado" aconteceria em toda edição de ficha.
  "contact.phone_added": "Quando um contato ganhar um telefone",
  // A frase evita "agendamento criado", que não diz ao operador o que ele vê na
  // agenda: um horário marcado pode nascer pendente (o tipo pede confirmação) ou
  // já confirmado, e os dois caem aqui.
  "appointment.created": "Quando um horário for marcado",
  "appointment.confirmed": "Quando um horário pendente for confirmado",
  "appointment.rescheduled": "Quando um horário for remarcado",
  "appointment.cancelled": "Quando um horário for cancelado",
  // O desfecho (#1612): a frase diz o que a EQUIPE registrou na tela —
  // "compareceu" e "faltou" são os botões Realizado/Faltou do histórico, e
  // usar outro vocabulário aqui faria o operador procurar o gatilho que já viu.
  "appointment.completed": "Quando alguém comparecer ao compromisso",
  "appointment.no_show": "Quando alguém faltar ao compromisso",
  "contact.birthday": "No aniversário de um contato",
  // A frase diz o que a regra vê ("uma data do funil"), e não o que o operador
  // escreveu — o campo é escolhido embaixo, e o mesmo rótulo serve para "data
  // do casamento", "vencimento" e "data da prova".
  "lead.date_field_due": "Quando faltarem N dias para uma data do funil",
  // #1540 — gatilhos por TEMPO: a frase diz a DURAÇÃO, e os detalhes (N, direção,
  // funil) ficam embaixo, na configuração da regra.
  "lead.silent_for": "Quando ficar N dias sem mensagem",
  "lead.stage_stale": "Quando um negócio ficar N dias na mesma etapa",
  // Nautilus (9915): os gatilhos do Instagram. Post, palavras e origem ficam
  // embaixo, na configuração do gatilho.
  "instagram.comment_received": "Comentário no Instagram",
  "instagram.dm_received": "DM no Instagram",
  // Nautilus (9916): o toque num botão "continuar fluxo" de uma DM da automação.
  "instagram.button_clicked": "Clique em botão do Instagram",
};

export const ACTION_LABELS: Record<ActionType, string> = {
  create_or_move_lead: "Criar ou mover o negócio no funil",
  send_whatsapp_message: "Enviar mensagem no WhatsApp",
  // #2726 — mesma altura das irmãs: a frase diz o CANAL, que é o que quem
  // monta a regra escolhe. "E-mail" e não "correo": o rótulo é o do produto.
  send_email: "Enviar e-mail",
  send_ai_message: "Mensagem escrita pela IA",
  add_tag: "Adicionar tag",
  assign_owner: "Atribuir a um atendente",
  call_webhook: "Avisar outro sistema",
  start_message_flow: "Iniciar fluxo de mensagem",
  // A IA para de falar com o cliente; a conversa vai para a equipe, sem mensagem.
  handoff_to_team: "Passar a conversa para a equipe (a IA para)",
  // #1540 — a ação que não fala com o cliente: o lembrete é da equipe.
  create_task: "Criar tarefa interna (sem mensagem ao cliente)",
  // #1752 — a SEQUÊNCIA em vez do lembrete único: aplica um plano salvo em
  // Tarefas › Planos ao negócio, criando as N tarefas de uma vez e na ordem.
  apply_task_plan: "Aplicar um plano de tarefas ao negócio",
  // #2642 — o único destino que não é o lead. A frase diz "equipe" e não
  // "WhatsApp" porque quem recebe é o WhatsApp cadastrado em Avisos, e quem
  // lê a lista precisa saber que quem recebe é GENTE DA CASA, não o cliente.
  notify_team: "Mensagem para a equipe (resumo do negócio ganho)",
  // Nautilus (9915): "(público)" porque a resposta aparece no post, para todo
  // mundo; a conversa privada é a DM.
  instagram_reply_comment: "Responder o comentário (público)",
  instagram_send_dm: "Mandar DM no Instagram",
  send_platform_event: "Mandar evento para as plataformas",
  call_with_ai: "A IA liga para o contato",
};

export const MENSAGEM_SO_NO_COMENTARIO = "Esta ação só funciona com o gatilho de comentário no Instagram.";
export const MENSAGEM_SO_NO_INSTAGRAM = "Esta ação só funciona com os gatilhos do Instagram.";

const GATILHOS_QUE_MANDAM_DM = ["instagram.comment_received", "instagram.dm_received", "instagram.button_clicked"];

/**
 * Nautilus (9915): as ações do Instagram só funcionam nos gatilhos do
 * Instagram, porque é o evento que traz o comentário e a conta que responde.
 * Responder o comentário só existe no gatilho de comentário. Devolve a frase
 * da trava, ou `null` quando a ação cabe no gatilho.
 */
export function travaDaAcaoDoInstagram(evento: string, tipo: string): string | null {
  if (tipo === "instagram_reply_comment") {
    return evento === "instagram.comment_received" ? null : MENSAGEM_SO_NO_COMENTARIO;
  }
  if (tipo === "instagram_send_dm") {
    return GATILHOS_QUE_MANDAM_DM.includes(evento) ? null : MENSAGEM_SO_NO_INSTAGRAM;
  }
  return null;
}
