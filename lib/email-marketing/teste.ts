/**
 * NAUTILUS: O ENVIO DE TESTE DA CAMPANHA DE E-MAIL.
 *
 * Vai para o endereço que quem testa digitou (o próprio, em geral), com os dados
 * de um contato escolhido para preencher as variáveis — como o teste do WhatsApp
 * usa o contato. Não toca nos destinatários da campanha. O assunto ganha
 * "[Teste]" na frente, para não ser confundido com o envio de verdade.
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { CampanhaCarregada, Desfecho } from "@/lib/campanhas/acoes";
import { camposDoDestinatario } from "@/lib/campanhas/consulta-de-audiencia";
import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";

import { emailValido, normalizarEmail } from "./descadastro";
import { descadastradosEntre } from "./eventos";
import { emailParaOLote, remetenteDaCampanha, type CampanhaDeEmailRow } from "./rodada";
import { enviarLote, ResendNaoConfigurado } from "./resend";

export async function testarEmailAcao(
  admin: SupabaseClient,
  c: CampanhaCarregada,
  entrada: { contactId: string; para: string; agora: Date; fuso: string },
): Promise<Desfecho<{ status: string }>> {
  const para = normalizarEmail(entrada.para);
  if (!emailValido(para)) {
    return { ok: false, codigo: "validation_failed", mensagem: "Escreva um e-mail válido para o teste.", status: 422 };
  }
  const remetente = await remetenteDaCampanha(admin, c);
  if (!remetente) {
    return {
      ok: false,
      codigo: "campanha_conteudo_invalido",
      mensagem: "O domínio de envio ainda não está verificado. Confira em Campanhas › Configuração › E-mail de campanhas.",
      status: 422,
    };
  }
  if ((await descadastradosEntre(admin, c.organization_id, [para])).size > 0) {
    return {
      ok: false,
      codigo: "campanha_conteudo_invalido",
      mensagem: "Este e-mail pediu para não receber mais e-mails desta empresa.",
      status: 422,
    };
  }
  const { data: contato } = await admin
    .from("contacts")
    .select("id, name, display_name")
    .eq("organization_id", c.organization_id)
    .eq("id", entrada.contactId)
    .maybeSingle();
  if (!contato) {
    return { ok: false, codigo: "campanha_nao_encontrada", mensagem: "Contato de teste não encontrado.", status: 404 };
  }
  const corpoTodo = [c.email_assunto, c.email_pre_cabecalho, c.message_body, c.email_html].filter(Boolean).join("\n");
  const campos = await camposDoDestinatario(admin, {
    organizationId: c.organization_id,
    contactId: entrada.contactId,
    corpo: corpoTodo,
  });
  const campanha = c as unknown as CampanhaDeEmailRow;
  const { email, faltando } = emailParaOLote({
    campanha,
    destinatario: {
      id: "teste",
      email: para,
      nome: nomeDoContato(contato as { name: string | null; display_name: string | null }),
      ...campos,
    },
    remetente,
    agora: entrada.agora,
    fuso: entrada.fuso,
  });
  if (faltando.length > 0) {
    return {
      ok: false,
      codigo: "campanha_conteudo_invalido",
      mensagem: `Falta ${faltando.join(", ")} no cadastro deste contato — escolha outro para o teste.`,
      status: 422,
    };
  }
  try {
    const r = await enviarLote([{ ...email, subject: `[Teste] ${email.subject}` }], `teste:${randomUUID()}`);
    if (!r.ok || !r.ids[0]) {
      const motivo = r.ok ? (r.erros[0]?.mensagem ?? "recusado") : r.mensagem;
      return { ok: false, codigo: "campanha_envio_falhou", mensagem: `O serviço de e-mail recusou: ${motivo}`, status: 502 };
    }
    return { ok: true, status: "sent" };
  } catch (erro) {
    if (erro instanceof ResendNaoConfigurado) {
      return { ok: false, codigo: "campanha_envio_falhou", mensagem: "O envio de e-mail da plataforma não está configurado.", status: 503 };
    }
    throw erro;
  }
}
