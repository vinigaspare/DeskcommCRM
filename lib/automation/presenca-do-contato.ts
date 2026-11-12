/**
 * A espera das ações que FALAM com o número: o contato que nasceu de uma
 * ligação recebida, de número que ninguém conferiu, só recebe mensagem ou
 * ligação automática depois de provar que está no número. A regra e o porquê
 * moram em `lib/voip/prova-de-presenca.ts`; aqui só a leitura do contexto da
 * automação, que já traz a linha inteira do contato.
 */
import type { ActionCtx } from "@/lib/automation/types";
import { faltaProvaDePresenca } from "@/lib/voip/prova-de-presenca";

export async function contatoSemProvaDePresenca(ctx: ActionCtx): Promise<boolean> {
  const contato = ctx.context.contact as { id?: unknown; source?: unknown; source_metadata?: unknown } | undefined;
  if (!contato || typeof contato.id !== "string") return false;
  return faltaProvaDePresenca(ctx.admin, ctx.organizationId, {
    id: contato.id,
    source: contato.source,
    source_metadata: contato.source_metadata,
  });
}
