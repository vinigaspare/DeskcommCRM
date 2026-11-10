import { z } from "zod";

import { numeroDeDestino } from "@/lib/voip/discagem";

export const createCallSchema = z.object({
  // Só dígitos, com `+` opcional na frente, no tamanho do E.164: o número entra
  // na string de discagem do Asterisk compartilhado. Espaço, hífen, ponto e
  // parênteses saem antes; o que sobra além disso recusa o número.
  toNumber: z
    .string()
    .transform((bruto, ctx) => {
      const numero = numeroDeDestino(bruto);
      if (!numero) {
        ctx.addIssue({
          code: "custom",
          message: "Use só dígitos, com + opcional no início (E.164, de 8 a 15 dígitos).",
        });
        return z.NEVER;
      }
      return numero;
    }),
  leadId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  mode: z.enum(["ai", "human"]).default("ai"),
});

export const listCallsQuerySchema = z.object({
  direction: z.enum(["outbound", "inbound"]).optional(),
  status: z
    .enum(["queued", "ringing", "in_progress", "completed", "no_answer", "busy", "failed", "canceled"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
