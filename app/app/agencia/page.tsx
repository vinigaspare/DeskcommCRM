/**
 * Agência (Nautilus 6.10): as empresas que a agência criou, num painel só, e o
 * formulário para criar a próxima a partir de um modelo.
 *
 * Só abre quando a empresa ativa é uma agência (o dono da plataforma marca) e
 * quem olha é admin dela de verdade. A lista é recortada pela agência ativa:
 * nunca mostra empresa de outra agência, mesmo que a pessoa administre duas.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { lerAgenciaDaSessao, listarEmpresasDaAgencia } from "@/lib/nautilus/agencia/agencia";
import { createAdminClient } from "@/lib/supabase/admin";

import { PainelDaAgencia } from "./_components/PainelDaAgencia";

export const metadata = { title: "Agência" };
export const dynamic = "force-dynamic";

export default async function AgenciaPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) redirect("/403");
  const t = (texto: string) => traduzir(texto, user.idioma);

  const admin = createAdminClient();
  const agencia = await lerAgenciaDaSessao(admin, user.id, activeOrg.orgId);
  const { data: daEmpresa } = await admin
    .from("organizations")
    .select("timezone")
    .eq("id", activeOrg.orgId)
    .maybeSingle();

  return (
    <div
      data-superficie="clara"
      className="-m-4 flex min-h-[calc(100%+2rem)] flex-col gap-6 bg-bg p-4 text-text sm:-m-6 sm:min-h-[calc(100%+3rem)] sm:p-6"
    >
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Agência")}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {t(
            "As empresas dos seus clientes num lugar só. Cada empresa nova nasce copiando um modelo: funis, agentes, automações, respostas rápidas, etiquetas e tipos de agenda.",
          )}
        </p>
      </header>

      {agencia.ok ? (
        <PainelDaAgencia
          agenciaId={agencia.agenciaId}
          agenciaNome={agencia.nome}
          empresas={await listarEmpresasDaAgencia(admin, agencia.agenciaId)}
          fuso={daEmpresa?.timezone ?? "America/Sao_Paulo"}
        />
      ) : (
        <div className="rounded-md border p-6 text-sm">
          <p className="font-medium">
            {agencia.motivo === "nao_e_agencia"
              ? t("Esta empresa não é uma agência.")
              : t("Só quem administra a agência vê este painel.")}
          </p>
          <p className="mt-1 text-muted-foreground">
            {agencia.motivo === "nao_e_agencia"
              ? t("Quem marca uma empresa como agência é o dono da plataforma. Se você trabalha numa agência, peça a ele.")
              : t("Peça a quem administra a agência para ver as empresas dos clientes.")}
          </p>
        </div>
      )}
    </div>
  );
}
