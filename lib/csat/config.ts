/**
 * NAUTILUS: A PESQUISA DE SATISFAÇÃO (CSAT) — a configuração, pura.
 *
 * Mora em `organizations.settings.csat`. Desligada por padrão: só o booleano
 * `true` em `ativo` liga, e config antiga ou quebrada no jsonb volta ao padrão
 * em vez de derrubar o encerramento.
 */
import { z } from "zod";

export const PERGUNTA_PADRAO =
  "Antes de encerrar, como você avalia o nosso atendimento?\nResponda só com um número de 1 a 5, sendo 1 muito ruim e 5 excelente";
export const AGRADECIMENTO_PADRAO = "Obrigado pela sua avaliação, ela ajuda muito a gente a melhorar";

/** Nota 4 ou 5 conta como cliente satisfeito (a régua usual do CSAT). */
export const NOTA_SATISFEITO = 4;

export interface ConfigCsat {
  ativo: boolean;
  pergunta: string;
  agradecimento: string;
}

function texto(valor: unknown, padrao: string): string {
  if (typeof valor !== "string") return padrao;
  const limpo = valor.trim();
  return limpo.length > 0 && limpo.length <= 1000 ? limpo : padrao;
}

export function configCsat(settings: Record<string, unknown> | null | undefined): ConfigCsat {
  const bruto = settings?.csat;
  const c = bruto && typeof bruto === "object" ? (bruto as Record<string, unknown>) : {};
  return {
    ativo: c.ativo === true,
    pergunta: texto(c.pergunta, PERGUNTA_PADRAO),
    agradecimento: texto(c.agradecimento, AGRADECIMENTO_PADRAO),
  };
}

/** O corpo do PATCH de `/api/v1/settings/csat`. */
export const csatEntradaSchema = z.object({
  ativo: z.boolean(),
  pergunta: z.string().trim().min(1).max(1000),
  agradecimento: z.string().trim().min(1).max(1000),
});

/** Média e satisfeitos de uma lista de notas. Puro, para a rota e o teste. */
export function resumoDasNotas(notas: number[]): {
  respostas: number;
  media: number | null;
  satisfeitosPct: number | null;
  distribuicao: [number, number, number, number, number];
} {
  const distribuicao: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (const n of notas) if (n >= 1 && n <= 5) distribuicao[n - 1]!++;
  const respostas = distribuicao.reduce((a, b) => a + b, 0);
  if (respostas === 0) return { respostas, media: null, satisfeitosPct: null, distribuicao };
  const soma = distribuicao.reduce((a, q, i) => a + q * (i + 1), 0);
  const satisfeitos = distribuicao[3] + distribuicao[4];
  return {
    respostas,
    media: Math.round((soma / respostas) * 10) / 10,
    satisfeitosPct: Math.round((satisfeitos / respostas) * 100),
    distribuicao,
  };
}
