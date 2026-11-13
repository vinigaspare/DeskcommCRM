/**
 * POST /api/v1/agencia/empresas — a agência cria a empresa do cliente a partir
 * de um modelo (Nautilus 6.10).
 *
 * A agência é a empresa ATIVA da sessão; o corpo só escolhe o modelo, o nome e
 * o e-mail do dono. Quem confere tudo de novo é o banco
 * (`fn_agencia_criar_empresa`): admin de verdade da agência, agência marcada
 * pelo dono da plataforma e modelo que é da própria agência.
 *
 * A cópia do modelo roda depois da criação. Se ela falhar, a empresa nova é
 * apagada (tudo o que a cópia gravou cai em cascata) e a resposta diz o que
 * falhou: empresa pela metade seria pior que nenhuma.
 *
 * Aceita `Idempotency-Key`: com a chave, uma retentativa devolve a empresa já
 * criada em vez de criar outra.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { chaveDaRequisicao, comIdempotencia } from "@/lib/api/idempotency";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { issueInvite } from "@/lib/auth/issue-invite";
import { registrarConviteEmitido } from "@/lib/team/convites";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { lerAgenciaDaSessao, slugDaEmpresa } from "@/lib/nautilus/agencia/agencia";
import { copiarModelo, type ResumoDaCopia } from "@/lib/nautilus/agencia/copiar-modelo";
import { ligarInterfaceNovaNaEmpresaCriada } from "@/lib/nautilus/empresa-nova";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const ENDPOINT = "POST /api/v1/agencia/empresas";

const corpoSchema = z.object({
  nome: z.string().trim().min(2).max(80),
  modelo_id: z.string().uuid(),
  dono_email: z.string().trim().toLowerCase().email().max(254).optional(),
});

interface Criada {
  id: string;
  nome: string;
  copia: ResumoDaCopia;
  convite: { email: string; enviado: boolean } | null;
}

type Resultado = { status: 201; criada: Criada } | { status: 403 | 422 | 500; code: string; message: string };

export async function POST(req: NextRequest) {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agencia_empresas" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;
  const t = (texto: string) => traduzir(texto, user.idioma);

  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("validation_failed", t("Corpo da requisição inválido."), 400, { requestId });
  }
  const parsed = corpoSchema.safeParse(body);
  if (!parsed.success) {
    return fail("validation_failed", t("Confira o nome da empresa, o modelo e o e-mail do dono."), 422, {
      requestId,
      details: parsed.error.flatten(),
    });
  }
  const entrada = parsed.data;

  const admin = createAdminClient();
  const agencia = await lerAgenciaDaSessao(admin, user.id, org.orgId);
  if (!agencia.ok) {
    return fail(
      "agencia_required",
      agencia.motivo === "nao_e_agencia"
        ? t("Esta empresa não é uma agência. Quem marca é o dono da plataforma.")
        : t("Só quem administra a agência cria empresas por ela."),
      403,
      { requestId },
    );
  }

  const criar = async (): Promise<{ resposta: Resultado; status: number }> => {
    const { data: criada, error } = await admin.rpc("fn_agencia_criar_empresa", {
      p_actor: user.id,
      p_agencia: agencia.agenciaId,
      p_modelo: entrada.modelo_id,
      p_request: { display_name: entrada.nome, slug: slugDaEmpresa(entrada.nome, randomUUID().slice(0, 6)) },
    });
    if (error) {
      const recusa: Resultado = /modelo_invalido/.test(error.message ?? "")
        ? { status: 422, code: "modelo_invalido", message: t("Esse modelo não é desta agência.") }
        : /modelo_sem_acesso/.test(error.message ?? "")
          ? { status: 403, code: "modelo_sem_acesso", message: t("Você não tem acesso a essa empresa. Entre nela pelo painel ou escolha outro modelo.") }
          : /agencia_required/.test(error.message ?? "")
          ? { status: 403, code: "agencia_required", message: t("Só quem administra a agência cria empresas por ela.") }
          : { status: 500, code: "internal_error", message: t("Não foi possível criar a empresa.") };
      return { resposta: recusa, status: recusa.status };
    }
    const nova = criada as { id: string; display_name: string; invite_id: string; issued_at: number };

    let copia: ResumoDaCopia;
    try {
      await ligarInterfaceNovaNaEmpresaCriada(admin, nova.id);
      copia = await copiarModelo(admin, { origem: entrada.modelo_id, destino: nova.id, autor: user.id });
    } catch (erro) {
      logger.error("[agencia] cópia do modelo falhou; apagando a empresa nova", {
        organizationId: nova.id,
        error: erro instanceof Error ? erro.message : String(erro),
      });
      const { error: erroAoApagar } = await admin.from("organizations").delete().eq("id", nova.id);
      if (erroAoApagar)
        logger.error("[agencia] empresa nova ficou pela metade", { organizationId: nova.id, error: erroAoApagar.message });
      const falha: Resultado = {
        status: 500,
        code: "copia_falhou",
        message: t("A cópia do modelo falhou e a empresa nova foi desfeita. Tente de novo."),
      };
      return { resposta: falha, status: 500 };
    }

    let convite: Criada["convite"] = null;
    if (entrada.dono_email && entrada.dono_email !== user.email?.trim().toLowerCase()) {
      const inviterName = agencia.nome || user.email || "Agência";
      const enviado = await issueInvite({
        email: entrada.dono_email,
        role: "admin",
        organizationId: nova.id,
        orgName: nova.display_name,
        inviterId: user.id,
        inviterName,
        requestId,
        inviteId: nova.invite_id,
        issuedAt: nova.issued_at,
      });
      // A linha em `team_invites` é o que faz o link valer no aceite e o que a
      // saída da agência revoga. Se ela não for gravada, o convite conta como não
      // enviado: o link mandado não abriria.
      let registrado = true;
      try {
        await registrarConviteEmitido(admin, {
          inviteId: enviado.invite_id,
          organizationId: nova.id,
          email: enviado.email,
          role: "admin",
          inviterId: user.id,
          inviterName,
          emailDispatched: enviado.email_dispatched,
          expiresAt: enviado.expires_at,
        });
      } catch (erro) {
        registrado = false;
        logger.error("[agencia] convite do dono sem linha; reenvie pela tela de Equipe", {
          organizationId: nova.id,
          error: erro instanceof Error ? erro.message : String(erro),
        });
      }
      convite = { email: entrada.dono_email, enviado: registrado && Boolean(enviado.email_dispatched) };
    }

    await audit({
      action: "agencia.empresa_criada",
      actorUserId: user.id,
      organizationId: nova.id,
      resourceType: "organization",
      resourceId: nova.id,
      requestId,
      metadata: { agencia_id: agencia.agenciaId, modelo_id: entrada.modelo_id, copia, dono_convidado: Boolean(convite) },
    });
    return { resposta: { status: 201, criada: { id: nova.id, nome: nova.display_name, copia, convite } }, status: 201 };
  };

  const chave = chaveDaRequisicao(req);
  const desfecho =
    chave === null
      ? { tipo: "executou" as const, ...(await criar()) }
      : await comIdempotencia({
          db: await createClient(),
          organizationId: agencia.agenciaId,
          endpoint: ENDPOINT,
          chave,
          corpo: entrada,
          executar: criar,
        });

  if (desfecho.tipo === "conflito")
    return fail("idempotency_conflict", t("Esta chave de idempotência já foi usada com outro conteúdo."), 409, { requestId });
  if (desfecho.tipo === "em_curso")
    return fail("idempotency_in_progress", t("A mesma requisição ainda está em curso. Tente de novo em instantes."), 409, {
      requestId,
    });
  const r = desfecho.resposta;
  if (r.status === 201) return ok(r.criada, { status: 201, requestId });
  return fail(r.code, r.message, r.status, { requestId });
}
