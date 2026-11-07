/**
 * O HORÁRIO DE FUNCIONAMENTO DA ORGANIZAÇÃO e a resposta de fora do horário: a
 * configuração, pura.
 *
 * Mora em `organizations.settings.horario_atendimento`, e o fuso NÃO mora aqui:
 * é `organizations.timezone`, o mesmo que o resto do produto usa. Duas fontes de
 * fuso divergem na primeira vez que alguém muda uma só.
 *
 * Desligada por padrão: só o booleano `true` em `ativo` liga. Config antiga ou
 * quebrada no jsonb volta ao padrão (desligada) em vez de mandar mensagem com
 * base num horário que ninguém consegue ler.
 */
import { z } from "zod";

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export const TAMANHO_MAXIMO_DO_TEXTO = 1000;

export interface IntervaloDoDia {
  inicio: string;
  fim: string;
}

export interface ConfigForaDoHorario {
  ativo: boolean;
  /** Sete posições, 0 = domingo … 6 = sábado. `null` = dia fechado. */
  dias: Array<IntervaloDoDia | null>;
  texto: string;
}

const intervaloSchema = z
  .object({
    inicio: z.string().regex(HORA, "Use o formato HH:MM."),
    fim: z.string().regex(HORA, "Use o formato HH:MM."),
  })
  .refine((i) => i.inicio < i.fim, {
    message: "O horário de abertura precisa vir antes do de fechamento.",
  });

/** O corpo do PATCH de `/api/v1/settings/horario-atendimento`. */
export const foraDoHorarioEntradaSchema = z
  .object({
    ativo: z.boolean(),
    dias: z.array(intervaloSchema.nullable()).length(7),
    texto: z.string().trim().max(TAMANHO_MAXIMO_DO_TEXTO),
  })
  .superRefine((c, ctx) => {
    if (!c.ativo) return;
    if (c.texto === "") {
      ctx.addIssue({
        code: "custom",
        path: ["texto"],
        message: "Escreva o texto da resposta para poder ligar.",
      });
    }
    // Sem um dia aberto não existe "período fechado": ele nunca termina, e a
    // promessa de uma resposta por período não teria régua nenhuma.
    if (c.dias.every((d) => d === null)) {
      ctx.addIssue({
        code: "custom",
        path: ["dias"],
        message: "Abra pelo menos um dia da semana para poder ligar.",
      });
    }
  });

const SEG_A_SEX: IntervaloDoDia = { inicio: "08:00", fim: "18:00" };

export const CONFIG_PADRAO: ConfigForaDoHorario = {
  ativo: false,
  dias: [null, SEG_A_SEX, SEG_A_SEX, SEG_A_SEX, SEG_A_SEX, SEG_A_SEX, null],
  texto: "",
};

/** Nunca lança. O que não passa pela validação da tela não liga nada. */
export function lerConfigForaDoHorario(
  settings: Record<string, unknown> | null | undefined,
): ConfigForaDoHorario {
  const lido = foraDoHorarioEntradaSchema.safeParse(settings?.horario_atendimento);
  return lido.success ? lido.data : CONFIG_PADRAO;
}
