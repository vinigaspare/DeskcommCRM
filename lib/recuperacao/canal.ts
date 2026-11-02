/**
 * NAUTILUS (6.3 do pós-virada): o canal de cada toque da recuperação, pela P7.
 *
 * O passo diz o canal preferido; esta regra decide o que pode sair agora:
 * - WhatsApp automático só para quem já conversou com a empresa, e pelo número
 *   em que conversou. Base fria nunca recebe WhatsApp do CRM sozinho.
 * - E-mail só com endereço válido, não descadastrado, e remetente configurado.
 * - Ligação vira tarefa para a equipe: quem liga é uma pessoa.
 * Quando o preferido não pode, tenta o outro canal de mensagem; sem nenhum, o
 * passo passa sem toque e o motivo fica registrado.
 */
import type { CanalDaRecuperacao } from "./config";

export type CanalEscolhido = CanalDaRecuperacao | "nenhum";

export interface FatosDoContato {
  /** Escreveu para a empresa alguma vez e tem conversa num número de WhatsApp ativo. */
  whatsappPermitido: boolean;
  /** Tem e-mail válido, não descadastrado, e a empresa configurou o remetente. */
  emailPermitido: boolean;
}

export function canalDoToque(preferido: CanalDaRecuperacao, fatos: FatosDoContato): CanalEscolhido {
  if (preferido === "ligacao") return "ligacao";
  const ordem: CanalDaRecuperacao[] = preferido === "email" ? ["email", "whatsapp"] : ["whatsapp", "email"];
  for (const canal of ordem) {
    if (canal === "whatsapp" && fatos.whatsappPermitido) return "whatsapp";
    if (canal === "email" && fatos.emailPermitido) return "email";
  }
  return "nenhum";
}
