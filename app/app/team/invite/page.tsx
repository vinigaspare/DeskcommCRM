import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { Button } from "@/components/ui/button";
import { CaretLeft } from "@/lib/ui/icons";
import { InviteForm } from "./_components/InviteForm";

export const dynamic = "force-dynamic";

export default async function TeamInvitePage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg || ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    redirect("/403");
  }
  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);

  return (
    // Base E: o nome da tela é da casca, e a coluna não tem respiro de fora. O
    // título antigo fica para leitor de tela.
    <div className="flex w-full flex-col gap-4">
      <h2 className="sr-only">{t("Convidar membros")}</h2>
      {/* `-ml-3` alinha o texto com a borda dos cartões; a seta diz que é volta. */}
      <Button asChild variant="ghost" size="sm" className="-ml-3 self-start">
        <Link href="/app/team">
          <CaretLeft size={14} aria-hidden />
          {t("Voltar para a equipe")}
        </Link>
      </Button>
      <InviteForm />
    </div>
  );
}
