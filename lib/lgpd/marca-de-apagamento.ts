/**
 * A MARCA DE APAGAMENTO nas entradas automáticas e em lote.
 *
 * Quando um titular é anonimizado a pedido, o cadastro perde o telefone e fica
 * só a marca (`lgpd_marcas_de_apagamento`, um HMAC por organização). Quem cria
 * contato por número sem que a pessoa tenha agido (a agenda do celular, o
 * histórico do canal, a planilha) pergunta à marca antes de criar: sem a
 * pergunta, a próxima sincronização devolvia ao CRM, com nome e número, a
 * pessoa que pediu para sair (decisão do dono: a marca vale para a agenda, o
 * histórico e o CSV; mensagem nova do próprio titular e cadastro manual
 * continuam criando, porque ali é a pessoa que voltou).
 *
 * A pergunta é a mesma RPC da Meta e do histórico, `fn_titular_apagado_a_pedido`,
 * que só a chave de serviço executa. O `organizationId` vem de quem chama, já
 * resolvido de fonte confiável.
 *
 * Falha FECHADA: erro ou resposta que não é sim/não LANÇA. Quem chama conta a
 * linha como não gravada, e o contato não nasce na dúvida.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function titularApagadoAPedido(
  servico: Pick<SupabaseClient, "rpc">,
  onde: { organizationId: string; telefone: string | null; lid?: string | null },
): Promise<boolean> {
  if (!onde.telefone && !onde.lid) return false;
  const { data, error } = await servico.rpc("fn_titular_apagado_a_pedido" as never, {
    p_org: onde.organizationId,
    p_telefone: onde.telefone,
    p_lid: onde.lid ?? null,
  } as never);
  if (error) throw new Error(`fn_titular_apagado_a_pedido: ${error.message}`);
  if (typeof data !== "boolean") throw new Error("fn_titular_apagado_a_pedido: resposta sem booleano");
  return data;
}
