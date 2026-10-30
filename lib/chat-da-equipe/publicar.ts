import "server-only";

/**
 * NAUTILUS: mandar uma mensagem no chat da equipe, com ou sem anexo.
 *
 * As duas rotas que escrevem (`canais/[id]/mensagens`, só texto, e
 * `canais/[id]/anexos`, com arquivo) passam por aqui, para a regra ser uma só:
 * o canal precisa ser desta empresa e visível para quem escreve, arquivado não
 * recebe, resposta vai no fio da raiz, menção só a quem pode ver a conversa,
 * e quem foi citado (ou a outra pessoa da direta) recebe o aviso no celular.
 * A auditoria guarda canal, fio, contagem de menções e de anexos, nunca o texto.
 */
import { audit } from "@/lib/audit";
import { fail } from "@/lib/api/wrappers";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { textoLegivelDeMencao } from "@/lib/notifications/mentions";
import { truncar } from "@/lib/notifications/push_payload";
import { enviarPushAoUsuario } from "@/lib/notifications/web_push";
import type { createAdminClient } from "@/lib/supabase/admin";

import {
  enderecoDoChat,
  mencionadosDoCorpo,
  outraPessoa,
  type AnexoGuardado,
  type CanalDoChat,
  type MensagemDoChat,
} from "./regras";
import { COLUNAS_DA_MENSAGEM, canalDaEmpresa, membrosDaEmpresa } from "./servidor";

type Admin = ReturnType<typeof createAdminClient>;

export interface Autor {
  orgId: string;
  userId: string;
  nome: string | null;
  idioma: Idioma;
}

export interface Pedido {
  canalId: string;
  corpo: string;
  respostaA: string | null;
  requestId: string;
  /**
   * Sobe os arquivos DEPOIS de o canal estar conferido e devolve o que gravar,
   * ou a recusa. Sem anexo, não passe nada.
   */
  anexos?: (canal: CanalDoChat) => Promise<AnexoGuardado[] | Response>;
  /** Desfaz o upload se a mensagem não chegar a ser gravada. */
  descartar?: (anexos: AnexoGuardado[]) => Promise<void>;
}

export async function publicarMensagem(
  admin: Admin,
  autor: Autor,
  pedido: Pedido,
): Promise<{ mensagem: MensagemDoChat } | { recusa: Response }> {
  const { orgId, userId } = autor;
  const { canalId, corpo, requestId } = pedido;
  const t = (texto: string) => traduzir(texto, autor.idioma);
  const recusa = (r: Response) => ({ recusa: r });

  const canal = await canalDaEmpresa(admin, orgId, canalId, userId);
  if (!canal) return recusa(fail("not_found", t("Canal não encontrado."), 404, { requestId }));
  if (canal.arquivado_em) {
    return recusa(
      fail("state_conflict", t("Este canal está arquivado. Desarquive para conversar nele."), 409, {
        requestId,
      }),
    );
  }

  // A resposta vai no fio de uma mensagem DO CANAL, desta empresa e deste canal.
  // Resposta a resposta vira resposta no mesmo fio: um nível só.
  let fio: string | null = null;
  if (pedido.respostaA) {
    const { data: original } = await admin
      .from("team_chat_messages")
      .select("id, resposta_a")
      .eq("organization_id", orgId)
      .eq("canal_id", canalId)
      .eq("id", pedido.respostaA)
      .maybeSingle();
    if (!original)
      return recusa(fail("not_found", t("Mensagem não encontrada."), 404, { requestId }));
    const o = original as { id: string; resposta_a: string | null };
    fio = o.resposta_a ?? o.id;
  }

  // Na conversa direta só as duas pessoas podem ser citadas: o terceiro não
  // enxerga a conversa, e um aviso para ele abriria uma tela de 404.
  let membros: string[];
  try {
    membros =
      canal.tipo === "direta"
        ? [canal.pessoa_a, canal.pessoa_b].filter((p): p is string => !!p)
        : (await membrosDaEmpresa(admin, orgId)).map((m) => m.user_id);
  } catch {
    return recusa(fail("internal_error", "Erro ao mandar a mensagem.", 500, { requestId }));
  }
  const mencionados = mencionadosDoCorpo(corpo, membros, userId);
  const outra = outraPessoa(canal, userId);

  let anexos: AnexoGuardado[] = [];
  if (pedido.anexos) {
    const preparados = await pedido.anexos(canal);
    if (preparados instanceof Response) return recusa(preparados);
    anexos = preparados;
  }

  const { data, error } = await admin
    .from("team_chat_messages")
    .insert({
      organization_id: orgId,
      canal_id: canalId,
      resposta_a: fio,
      autor_id: userId,
      autor_nome: autor.nome,
      corpo,
      mencionados,
      anexos: anexos as unknown as never,
    })
    .select(COLUNAS_DA_MENSAGEM)
    .single();
  if (error || !data) {
    if (anexos.length > 0) await pedido.descartar?.(anexos);
    return recusa(fail("internal_error", "Erro ao mandar a mensagem.", 500, { requestId }));
  }
  const mensagem = data as unknown as MensagemDoChat;

  // Quem escreve leu o canal até aqui: a própria mensagem não acende o menu.
  void admin
    .from("team_chat_reads")
    .upsert(
      { organization_id: orgId, canal_id: canalId, user_id: userId, lido_ate: mensagem.created_at },
      { onConflict: "canal_id,user_id" },
    )
    .then(() => undefined);

  void audit({
    action: "team_chat.message_posted",
    actorUserId: userId,
    organizationId: orgId,
    resourceType: "team_chat_message",
    resourceId: mensagem.id,
    requestId,
    metadata: {
      canal_id: canalId,
      resposta: fio !== null,
      mencoes: mencionados.length,
      direta: canal.tipo === "direta",
      anexos: anexos.length,
    },
  });

  const avisados = [...new Set(outra ? [outra, ...mencionados] : mencionados)];
  if (avisados.length > 0) {
    const texto = textoLegivelDeMencao(corpo).trim();
    const legivel =
      texto || (anexos.length === 1 ? "Mandou um arquivo" : `Mandou ${anexos.length} arquivos`);
    const nome = autor.nome?.trim() || null;
    void Promise.all(
      avisados.map((destino) =>
        enviarPushAoUsuario(
          orgId,
          destino,
          outra
            ? {
                title: nome ?? "Mensagem direta",
                body: truncar(legivel),
                // Na tela bloqueada sem prévia: só quem mandou.
                corpoSemPrevia: nome ? `Mensagem direta de ${nome}` : "Nova mensagem direta",
                tag: `equipe:${canalId}`,
                href: enderecoDoChat(canalId, fio),
              }
            : {
                title: `#${canal.nome}`,
                body: truncar(nome ? `${nome}: ${legivel}` : legivel),
                // Na tela bloqueada sem prévia: só que alguém citou a pessoa no canal.
                corpoSemPrevia: nome ? `${nome} mencionou você` : "Você foi mencionado",
                tag: `equipe:${canalId}`,
                href: enderecoDoChat(canalId, fio),
              },
        ).catch(() => undefined),
      ),
    );
  }

  return { mensagem };
}
