/**
 * NAUTILUS: A EXECUÇÃO DA MACRO — no navegador, passo a passo, pelas rotas de sempre.
 *
 * Cada passo é o mesmo pedido que o clique à mão faria, com a sessão de quem
 * clicou: a rota confere papel, dono da conversa, janela de 24h e audita. Para
 * no primeiro passo que falhar e diz qual foi; o que já rodou fica feito, como
 * ficaria se a pessoa tivesse clicado um por um.
 */
import { interpolateTemplate, type TemplateContact } from "@/lib/inbox/template-vars";

import { comEtiqueta, negocioParaMover, ordemDeExecucao, type Macro, type PassoDaMacro } from "./regras";

/** O pedaço do `apiClient` que a execução usa. Injetável para o teste. */
export interface ClienteDaMacro {
  get<T>(url: string): Promise<T>;
  post<T>(url: string, body?: unknown): Promise<T>;
  patch<T>(url: string, body?: unknown): Promise<T>;
}

export interface ConversaDaMacro {
  id: string;
  contact_id: string;
  contato: TemplateContact;
}

export interface ResultadoDaMacro {
  feitos: number;
  total: number;
  falha: { passo: PassoDaMacro; erro: string } | null;
}

export async function executarMacro(
  api: ClienteDaMacro,
  macro: Macro,
  conversa: ConversaDaMacro,
): Promise<ResultadoDaMacro> {
  const passos = ordemDeExecucao(macro.passos);
  let feitos = 0;
  for (const passo of passos) {
    try {
      await executarPasso(api, passo, conversa);
      feitos++;
    } catch (err) {
      return { feitos, total: passos.length, falha: { passo, erro: mensagemDoErro(err) } };
    }
  }
  return { feitos, total: passos.length, falha: null };
}

async function executarPasso(api: ClienteDaMacro, passo: PassoDaMacro, conversa: ConversaDaMacro): Promise<void> {
  const base = `/api/v1/conversations/${conversa.id}`;
  switch (passo.tipo) {
    case "mensagem":
      await api.post("/api/v1/messages", {
        conversation_id: conversa.id,
        type: "text",
        body: interpolateTemplate(passo.texto, conversa.contato),
      });
      return;
    case "nota":
      await api.post(`${base}/notes`, { body: passo.texto });
      return;
    case "etiqueta": {
      // Lê as etiquetas de AGORA: a lista da tela pode estar velha, e o PATCH
      // grava a lista inteira.
      const atual = await api.get<{ data: { tags?: string[] | null } }>(base);
      await api.patch(base, { tags: comEtiqueta(atual.data.tags ?? [], passo.etiqueta) });
      return;
    }
    case "etapa": {
      const resumo = await api.get<{
        data: { leads: Array<{ id: string; pipeline_id: string; status: string; stage_id?: string }> };
      }>(`/api/v1/contacts/${conversa.contact_id}/crm-summary`);
      const negocio = negocioParaMover(resumo.data.leads ?? [], passo.pipeline_id);
      if (!negocio) throw new Error("O contato não tem negócio aberto neste funil");
      if (negocio.stage_id === passo.stage_id) return;
      await api.post("/api/v1/leads/bulk", {
        action: "move",
        lead_ids: [negocio.id],
        params: { stage_id: passo.stage_id },
      });
      return;
    }
    case "transferir":
      await api.post(`${base}/transfer`, { to_user_id: passo.user_id });
      return;
    case "encerrar":
      await api.post(`${base}/close`, {});
      return;
  }
}

function mensagemDoErro(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return "Falhou";
}
