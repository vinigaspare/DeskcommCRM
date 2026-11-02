/**
 * NAUTILUS (6.3 do pós-virada): a configuração da recuperação de lead.
 *
 * Mora em `organizations.settings.recuperacao`. A empresa liga, escolhe os
 * passos (o dia depois da perda, o canal e o texto) e, para e-mail, o domínio
 * e o remetente já verificados nas campanhas de e-mail. O padrão é o do plano:
 * dias 30, 60, 90, 120, 150 e 180, depois a cada 15 dias até o dia 365.
 *
 * O canal do passo é o preferido, não uma garantia: a P7 decide na hora
 * (`lib/recuperacao/canal.ts`). WhatsApp automático só vai para quem já
 * conversou com a empresa.
 */
import { z } from "zod";

export const CANAIS_DA_RECUPERACAO = ["whatsapp", "email", "ligacao"] as const;
export type CanalDaRecuperacao = (typeof CANAIS_DA_RECUPERACAO)[number];

export const DIAS_PADRAO: readonly number[] = [
  30, 60, 90, 120, 150, 180,
  ...Array.from({ length: 12 }, (_, i) => 195 + i * 15),
];

const TEXTO_PADRAO =
  "Oi, {nome}! Faz um tempo que conversamos. {motivo_do_momento} Se fizer sentido retomar, é só responder esta mensagem.";

export const passoSchema = z.object({
  dia: z.number().int().min(1).max(365),
  canal: z.enum(CANAIS_DA_RECUPERACAO),
  texto: z.string().trim().min(1).max(1000),
  /** O motivo do momento (promoção, novidade) que o texto cita em {motivo_do_momento}. */
  motivo_do_momento: z.string().trim().max(300).optional(),
});
export type PassoDaRecuperacao = z.infer<typeof passoSchema>;

export const PASSOS_PADRAO: PassoDaRecuperacao[] = DIAS_PADRAO.map((dia) => ({
  dia,
  canal: "whatsapp",
  texto: TEXTO_PADRAO,
}));

export const recuperacaoSchema = z.object({
  ligada: z.boolean().default(false),
  passos: z
    .array(passoSchema)
    .min(1)
    .max(30)
    .refine((ps) => ps.every((p, i) => i === 0 || p.dia > ps[i - 1]!.dia), "Os dias dos passos têm de crescer.")
    .default(PASSOS_PADRAO),
  /** Remetente do e-mail: um domínio verificado em Campanhas › E-mail. Sem ele, não há passo por e-mail. */
  email: z
    .object({
      dominio_id: z.string().uuid().nullable().default(null),
      remetente: z.string().trim().regex(/^[a-z0-9._-]{1,64}$/i).nullable().default(null),
      nome: z.string().trim().max(80).nullable().default(null),
      assunto: z.string().trim().max(150).nullable().default(null),
    })
    .default({ dominio_id: null, remetente: null, nome: null, assunto: null }),
});
export type ConfigDaRecuperacao = z.infer<typeof recuperacaoSchema>;

/** Lê a configuração da empresa; valor estragado vira o padrão desligado. */
export function configDaRecuperacao(settings: unknown): ConfigDaRecuperacao {
  const bruto = (settings as { recuperacao?: unknown } | null)?.recuperacao;
  const lido = recuperacaoSchema.safeParse(bruto ?? {});
  return lido.success ? lido.data : recuperacaoSchema.parse({});
}

/** A data do passo `indice`, contada do dia da perda. `null` quando os passos acabaram. */
export function dataDoPasso(perdidoEm: Date, passos: readonly PassoDaRecuperacao[], indice: number): Date | null {
  const passo = passos[indice];
  if (!passo) return null;
  return new Date(perdidoEm.getTime() + passo.dia * 86_400_000);
}

/** O texto do passo, com o primeiro nome e o motivo do momento. */
export function textoDoPasso(passo: PassoDaRecuperacao, primeiroNome: string | null): string {
  return passo.texto
    .split("{nome}")
    .join(primeiroNome ?? "")
    .split("{motivo_do_momento}")
    .join(passo.motivo_do_momento ?? "")
    .replace(/ +([,.!?])/g, "$1")
    .replace(/ {2,}/g, " ")
    .replace(/^Oi, ?!/, "Oi!")
    .trim();
}
