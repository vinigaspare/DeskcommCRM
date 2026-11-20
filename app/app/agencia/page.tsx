/**
 * Agência (Nautilus 6.10): as empresas que a agência criou, num painel só, e o
 * formulário para criar a próxima a partir de um modelo.
 *
 * Só abre quando a empresa ativa é uma agência (o dono da plataforma marca) e
 * quem olha é admin dela de verdade. A lista é recortada pela agência ativa:
 * nunca mostra empresa de outra agência, mesmo que a pessoa administre duas.
 */
import { redirect } from "next/navigation";

import { Card } from "@/components/ui/card";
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
    <div className="flex w-full flex-col gap-4">
      {/* O nome da tela já está na aba da casca; o título fica para leitor de tela e para as specs. */}
      <h2 className="sr-only">{t("Agência")}</h2>

      {/* A explicação vem antes do estado: é o que a tela é. Embaixo do cartão,
          e com `px-1`, ela ficava 4px fora da borda dele e parecia rodapé. */}
      <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
        {t(
          "As empresas dos seus clientes num lugar só. Cada empresa nova nasce copiando um modelo: funis, agentes, automações, respostas rápidas, etiquetas e tipos de agenda.",
        )}
      </p>

      {agencia.ok ? (
        <PainelDaAgencia
          agenciaId={agencia.agenciaId}
          agenciaNome={agencia.nome}
          empresas={await listarEmpresasDaAgencia(admin, agencia.agenciaId)}
          fuso={daEmpresa?.timezone ?? "America/Sao_Paulo"}
        />
      ) : (
        <Card className="p-5 text-sm">
          <p className="text-[15px] font-semibold lg:text-sm">
            {agencia.motivo === "nao_e_agencia"
              ? t("Esta empresa não é uma agência.")
              : t("Só quem administra a agência vê este painel.")}
          </p>
          <p className="mt-1 text-muted-foreground">
            {agencia.motivo === "nao_e_agencia"
              ? t(
                  "Quem marca uma empresa como agência é o dono da plataforma. Se você trabalha numa agência, peça a ele.",
                )
              : t("Peça a quem administra a agência para ver as empresas dos clientes.")}
          </p>
        </Card>
      )}
    </div>
  );
}
