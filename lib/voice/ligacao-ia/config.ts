/**
 * NAUTILUS (6.6 do pós-virada): a configuração da ligação feita pela IA.
 *
 * Mora em `organizations.settings.ligacao_ia`, no mesmo molde da recuperação
 * (`lib/recuperacao/config.ts`): um schema só, lido aqui e em mais lugar
 * nenhum, e valor estragado vira o padrão.
 *
 * O padrão é o horário que o Vinicius aceitou em 03/11/2026, o do Ivanio:
 * dias úteis, das 8h30 às 17h, com pausa das 11h às 14h, e no máximo uma
 * ligação da IA por contato por dia. Cada empresa muda na tela da telefonia.
 *
 * `na_recuperacao` decide se o passo "ligação" da recuperação (6.3) pede a
 * ligação da IA. Desligado, o passo continua criando a tarefa para alguém ligar.
 */
import { z } from "zod";

const hhmm = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use o formato 08:30.");

export const pausaSchema = z.object({ inicio: hhmm, fim: hhmm });

export const janelaSchema = z
  .object({
    /** Domingo = 0, como `diaDaSemanaLocal`. */
    dias: z.array(z.number().int().min(0).max(6)).max(7),
    inicio: hhmm,
    fim: hhmm,
    pausas: z.array(pausaSchema).max(3),
  })
  .refine((j) => minutosDoDia(j.inicio) < minutosDoDia(j.fim), "O fim do horário tem de vir depois do início.")
  .refine(
    (j) => j.pausas.every((p) => minutosDoDia(p.inicio) < minutosDoDia(p.fim)),
    "Cada pausa tem de terminar depois de começar.",
  );
export type JanelaDeLigacao = z.infer<typeof janelaSchema>;

export const JANELA_PADRAO: JanelaDeLigacao = {
  dias: [1, 2, 3, 4, 5],
  inicio: "08:30",
  fim: "17:00",
  pausas: [{ inicio: "11:00", fim: "14:00" }],
};

export const ligacaoIaSchema = z.object({
  janela: janelaSchema.default(JANELA_PADRAO),
  max_por_dia: z.number().int().min(1).max(5).default(1),
  na_recuperacao: z.boolean().default(false),
  /**
   * Dias sem ligar de novo depois de cada resultado (6.6, parte 3; a lista de
   * bloqueio por qualificação e prazo da 3C). Zero desliga a pausa.
   */
  pausa_por_resultado: z
    .object({
      sem_interesse: z.number().int().min(0).max(365).default(30),
      numero_errado: z.number().int().min(0).max(3650).default(365),
    })
    .default({ sem_interesse: 30, numero_errado: 365 }),
});
export type ConfigDaLigacaoIa = z.infer<typeof ligacaoIaSchema>;

/** "08:30" → 510. Só para texto já validado pelo schema. */
export function minutosDoDia(texto: string): number {
  const [h, m] = texto.split(":");
  return Number(h) * 60 + Number(m);
}

/** Lê a configuração da empresa a partir de `organizations.settings`. */
export function configDaLigacaoIa(settings: unknown): ConfigDaLigacaoIa {
  const bruto = (settings as { ligacao_ia?: unknown } | null)?.ligacao_ia;
  const lido = ligacaoIaSchema.safeParse(bruto ?? {});
  return lido.success ? lido.data : ligacaoIaSchema.parse({});
}
