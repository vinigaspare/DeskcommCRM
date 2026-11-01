/**
 * NAUTILUS: os modelos prontos de automação (repaginação, Etapa 8).
 *
 * "Nova automação" na interface nova começa de um destes, com o desenho já
 * montado: gatilho, ações e os textos escritos. O que depende da empresa
 * (número, agente, funil) fica em branco e o desenho aponta a caixa que falta,
 * como já faz com qualquer caixa nova. A automação nasce pausada.
 *
 * Nenhum modelo puxa conversa com quem nunca falou com a empresa: cada um parte
 * de algo que o próprio cliente fez (comentou, marcou horário, falou e sumiu).
 */
import type { RegraGravada } from "@/lib/automation/desenho-da-regra";

export interface ModeloDeAutomacao {
  id: string;
  nome: string;
  /** Uma frase: o que acontece, na ordem. */
  descricao: string;
  /** O que a pessoa ainda escolhe no desenho depois de abrir o modelo. */
  falta: string | null;
  regra: RegraGravada;
}

export const MODELOS_DE_AUTOMACAO: readonly ModeloDeAutomacao[] = [
  {
    id: "comentou-recebe-material",
    nome: "Comentou, recebe o material",
    descricao: "Quem comenta a palavra no post ganha uma resposta no comentário e o material no direct.",
    falta: "Troque a palavra e cole o link do material na mensagem.",
    regra: {
      trigger_event: "instagram.comment_received",
      trigger_config: { palavras: ["quero"], uma_vez_por_contato: true },
      conditions: [],
      actions: [
        { type: "instagram_reply_comment", config: { respostas: ["Te mandei no direct, confere lá!"] } },
        {
          type: "instagram_send_dm",
          config: { mensagem: "Oi! Que bom que você comentou. Aqui está o material que você pediu: (cole o link aqui)" },
        },
      ],
    },
  },
  {
    id: "faltou-remarcar",
    nome: "Faltou ao horário, chama para remarcar",
    descricao: "Quando alguém falta, recebe uma mensagem para marcar outro horário e a equipe ganha uma tarefa.",
    falta: "Escolha o número que manda a mensagem.",
    regra: {
      trigger_event: "appointment.no_show",
      trigger_config: {},
      conditions: [],
      actions: [
        {
          type: "send_whatsapp_message",
          config: {
            channel_session_id: "",
            template: 'Oi, {{primeiro_nome|"tudo bem"}}! Sentimos sua falta hoje. Quer que eu marque um novo horário para você?',
          },
        },
        {
          type: "create_task",
          config: { titulo: "Remarcar com {{contact.name}}", vence_em_dias: 1, atribuir_a: "dono_do_lead", prioridade: "medium" },
        },
      ],
    },
  },
  {
    id: "formulario-vira-tarefa",
    nome: "Contato novo do formulário vira tarefa",
    descricao: "Quem preenche o formulário do site ganha a etiqueta e alguém da equipe recebe a tarefa de ligar no mesmo dia.",
    falta: null,
    regra: {
      trigger_event: "lead.created",
      trigger_config: {},
      conditions: [],
      actions: [
        { type: "add_tag", config: { tags: ["formulario"] } },
        {
          type: "create_task",
          config: { titulo: "Ligar para {{contact.name}}", vence_em_dias: 0, atribuir_a: "dono_do_lead", prioridade: "high" },
        },
      ],
    },
  },
  {
    id: "negocio-ganho",
    nome: "Negócio ganho vira cliente",
    descricao: "Quando um negócio é ganho, o contato ganha a etiqueta cliente e a equipe recebe o resumo no WhatsApp.",
    falta: null,
    regra: {
      trigger_event: "lead.won",
      trigger_config: {},
      conditions: [],
      actions: [
        { type: "add_tag", config: { tags: ["cliente"] } },
        { type: "notify_team", config: { canal: "whatsapp" } },
      ],
    },
  },
  {
    id: "sumiu-ia-retoma",
    nome: "Sumiu há 7 dias, a IA retoma",
    descricao: "Se o cliente não responde há 7 dias e não tem horário marcado, a IA da empresa retoma a conversa.",
    falta: "Escolha o agente de IA e o número.",
    regra: {
      trigger_event: "lead.silent_for",
      trigger_config: { dias: 7, direcao: "do_cliente", pipeline_id: null, proteger_pela_agenda: true },
      conditions: [],
      actions: [
        {
          type: "send_ai_message",
          config: {
            agent_id: "",
            channel_session_id: "",
            instruction:
              "Retome a conversa de forma leve, lembrando do que o cliente pediu, e pergunte se ainda faz sentido seguir.",
          },
        },
      ],
    },
  },
];

export function modeloDeAutomacao(id: string | null | undefined): ModeloDeAutomacao | null {
  if (!id) return null;
  return MODELOS_DE_AUTOMACAO.find((m) => m.id === id) ?? null;
}
