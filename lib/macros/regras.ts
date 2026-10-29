/**
 * NAUTILUS: AS MACROS DA INBOX — várias ações num clique.
 *
 * Uma macro é uma lista de passos que o atendente dispara na conversa aberta:
 * mandar uma mensagem, deixar nota interna, pôr etiqueta, mover o negócio de
 * etapa, transferir e encerrar. Cada passo chama a MESMA rota que o clique à mão
 * chamaria (`lib/macros/executar.ts`), com a sessão de quem clicou: nenhuma
 * regra nova de permissão, de janela de 24h ou de auditoria nasce aqui.
 *
 * As macros moram em `organizations.settings.macros`: são poucas por empresa,
 * editadas por gerente, e não precisam de tabela.
 */
import { z } from "zod";

export const MAX_MACROS = 50;
export const MAX_PASSOS = 10;

const textoDoPasso = z.string().trim().min(1).max(4096);

export const passoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("mensagem"), texto: textoDoPasso }),
  z.object({ tipo: z.literal("nota"), texto: textoDoPasso }),
  z.object({ tipo: z.literal("etiqueta"), etiqueta: z.string().trim().min(1).max(60) }),
  z.object({
    tipo: z.literal("etapa"),
    pipeline_id: z.string().uuid(),
    stage_id: z.string().uuid(),
  }),
  z.object({ tipo: z.literal("transferir"), user_id: z.string().uuid() }),
  z.object({ tipo: z.literal("encerrar") }),
]);
export type PassoDaMacro = z.infer<typeof passoSchema>;
export type TipoDePasso = PassoDaMacro["tipo"];

export const macroSchema = z.object({
  id: z.string().uuid(),
  nome: z.string().trim().min(1).max(60),
  passos: z.array(passoSchema).min(1).max(MAX_PASSOS),
});
export type Macro = z.infer<typeof macroSchema>;

/** O corpo do PUT de `/api/v1/settings/macros`: a lista inteira. */
export const macrosEntradaSchema = z.object({
  macros: z
    .array(macroSchema)
    .max(MAX_MACROS)
    .refine((ms) => new Set(ms.map((m) => m.id)).size === ms.length, "id repetido")
    .refine((ms) => ms.every((m) => m.passos.filter((p) => p.tipo === "encerrar").length <= 1), "encerrar repetido"),
});

/**
 * As macros gravadas. Macro quebrada no jsonb (editada à mão, versão antiga)
 * some da lista em vez de derrubar a Inbox.
 */
export function lerMacros(settings: Record<string, unknown> | null | undefined): Macro[] {
  const bruto = settings?.macros;
  if (!Array.isArray(bruto)) return [];
  const validas: Macro[] = [];
  for (const m of bruto) {
    const r = macroSchema.safeParse(m);
    if (r.success) validas.push(r.data);
  }
  return validas.slice(0, MAX_MACROS);
}

/**
 * A ordem em que os passos rodam: "encerrar" vai sempre por último, porque
 * depois de encerrar a conversa os outros passos perdem o sentido (e a mensagem
 * sairia depois da pesquisa de satisfação).
 */
export function ordemDeExecucao(passos: PassoDaMacro[]): PassoDaMacro[] {
  return [...passos.filter((p) => p.tipo !== "encerrar"), ...passos.filter((p) => p.tipo === "encerrar")];
}

/** As etiquetas da conversa com a nova, sem repetir (ignora maiúscula). */
export function comEtiqueta(atuais: string[], nova: string): string[] {
  const limpa = nova.trim();
  return atuais.some((e) => e.toLowerCase() === limpa.toLowerCase()) ? atuais : [...atuais, limpa];
}

/** O negócio aberto do contato no funil do passo, ou null. */
export function negocioParaMover<T extends { id: string; pipeline_id: string; status: string }>(
  negocios: T[],
  pipelineId: string,
): T | null {
  return negocios.find((n) => n.pipeline_id === pipelineId && n.status === "open") ?? null;
}
