import type { ComponentType } from "react";

import {
  Bell,
  Brain,
  EnvelopeSimple,
  FlowArrow,
  Funnel,
  InstagramLogo,
  GitBranch,
  ChatCircle,
  ClockCountdown,
  Kanban,
  ListChecks,
  Megaphone,
  Phone,
  PaperPlaneTilt,
  Play,
  Sparkle,
  Tag,
  UserCircle,
  UsersThree,
  WebhooksLogo,
} from "@/lib/ui/icons";

import { ACTION_LABELS, type ActionType } from "../../../_components/labels";

/**
 * A cara de cada caixa do designer — o MESMO vocabulário visual do construtor
 * de follow-up (`app/app/ai/followups/[id]/_components/nodes/nodeVisuals.ts`):
 * chip de ícone com o par de tokens Sage do tipo e a borda esquerda na cor
 * dele. Onde a caixa é a mesma ideia do follow-up (gatilho, mensagem, tarefa,
 * tag, IA), o ícone e a cor também são os mesmos.
 */
export interface VisualDaCaixa {
  icon: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;
  chipClassName: string;
  borderClassName: string;
  /** Rótulo curto da paleta. O título da caixa é o rótulo completo da ação. */
  paleta: string;
}

const ACCENT = {
  chipClassName: "bg-accent-soft text-accent",
  borderClassName: "border-l-accent-500",
};
const ACCENT_SOLIDO = {
  chipClassName: "bg-accent text-accent-foreground",
  borderClassName: "border-l-accent-700",
};
const INFO = { chipClassName: "bg-info-bg text-info-fg", borderClassName: "border-l-info" };
const AVISO = {
  chipClassName: "bg-warning-bg text-warning-fg",
  borderClassName: "border-l-warning",
};
const SUCESSO = {
  chipClassName: "bg-success-bg text-success-fg",
  borderClassName: "border-l-success",
};

export const VISUAL_DO_GATILHO: VisualDaCaixa = { icon: Play, paleta: "Gatilho", ...ACCENT };
export const VISUAL_DAS_CONDICOES: VisualDaCaixa = { icon: Funnel, paleta: "Condições", ...AVISO };
/** O passo que hoje só nasce pela API: aparece, mas não está na paleta. */
export const VISUAL_DA_IA: VisualDaCaixa = { icon: Brain, paleta: "A IA decide", ...ACCENT_SOLIDO };
/** Nautilus: os dois passos de fluxo. A espera é neutra (não faz nada, só segura). */
export const VISUAL_DA_ESPERA: VisualDaCaixa = {
  icon: ClockCountdown,
  paleta: "Esperar",
  chipClassName: "bg-muted text-text-muted",
  borderClassName: "border-l-border",
};
export const VISUAL_DO_SE: VisualDaCaixa = { icon: GitBranch, paleta: "Se (sim ou não)", ...AVISO };

export const VISUAL_DA_ACAO: Record<ActionType, VisualDaCaixa> = {
  create_or_move_lead: { icon: Kanban, paleta: "Criar ou mover negócio", ...INFO },
  send_whatsapp_message: { icon: PaperPlaneTilt, paleta: "Mensagem no WhatsApp", ...SUCESSO },
  send_email: { icon: EnvelopeSimple, paleta: "Enviar e-mail", ...SUCESSO },
  send_ai_message: { icon: Sparkle, paleta: "Mensagem pela IA", ...ACCENT_SOLIDO },
  add_tag: { icon: Tag, paleta: "Adicionar tag", ...ACCENT },
  assign_owner: { icon: UserCircle, paleta: "Atribuir atendente", ...INFO },
  call_webhook: { icon: WebhooksLogo, paleta: "Avisar outro sistema", ...ACCENT },
  start_message_flow: { icon: FlowArrow, paleta: "Iniciar follow-up", ...SUCESSO },
  handoff_to_team: { icon: FlowArrow, paleta: "Passar para a equipe", ...SUCESSO },
  create_task: { icon: Bell, paleta: "Tarefa interna", ...AVISO },
  apply_task_plan: { icon: ListChecks, paleta: "Plano de tarefas", ...AVISO },
  // #2642 — o único destino que não é o lead: a EQUIPE. UsersThree porque quem
  // recebe é gente da casa (o WhatsApp cadastrado em Avisos), e SUCESSO
  // porque a caixa envia, como as
  // duas vizinhas de mensagem. Entrada exigida pelo Record<ActionType, …> da
  // main (o tipo ganhou `notify_team` neste PR).
  notify_team: { icon: UsersThree, paleta: "Mensagem para a equipe", ...SUCESSO },
  // Nautilus (9915): as duas ações do Instagram. SUCESSO porque enviam, como as
  // outras de mensagem; o ícone separa o comentário público da conversa.
  instagram_reply_comment: { icon: ChatCircle, paleta: "Responder comentário", ...SUCESSO },
  instagram_send_dm: { icon: InstagramLogo, paleta: "DM no Instagram", ...SUCESSO },
  // Nautilus (9922): ACCENT como o webhook, porque avisa um sistema de fora.
  send_platform_event: { icon: Megaphone, paleta: "Evento para as plataformas", ...ACCENT },
  // Nautilus 6.6: SUCESSO como as mensagens, porque fala com o cliente.
  call_with_ai: { icon: Phone, paleta: "IA liga", ...SUCESSO },
};

/** A ordem da paleta: a mesma do seletor "Adicionar ação" do editor de hoje. */
export const ACOES_DA_PALETA = Object.keys(ACTION_LABELS) as ActionType[];

export function visualDaAcao(tipo: string): VisualDaCaixa {
  if (tipo === "ai_decide") return VISUAL_DA_IA;
  if (tipo === "esperar") return VISUAL_DA_ESPERA;
  if (tipo === "se") return VISUAL_DO_SE;
  return VISUAL_DA_ACAO[tipo as ActionType] ?? { icon: Play, paleta: tipo, ...AVISO };
}

/**
 * A frase do gatilho sem o "Quando" da frente: "Quando alguém faltar ao
 * compromisso" vira "Alguém faltar ao compromisso". A caixa e o painel já
 * trazem "Quando" como rótulo em cima; com a frase inteira embaixo, o gatilho
 * dizia "Quando" duas vezes (três, com a palavra "Gatilho" no meio). Vale para
 * as frases traduzidas também ("Cuando", "When"); frase sem esse começo volta
 * como veio.
 */
export function fraseDoGatilhoSemQuando(frase: string): string {
  const resto = frase.replace(/^\s*(quando|cuando|when)\s+/i, "");
  if (resto === frase || resto === "") return frase;
  return resto.charAt(0).toLocaleUpperCase() + resto.slice(1);
}
