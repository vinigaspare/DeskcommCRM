import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { TemplatesClient } from "./_components/TemplatesClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Respostas rápidas" };

export default async function TemplatesPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app/inbox");
  const canShare = ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;
  // Base E (Etapa 3): o título "Conversas", as abas da área e o botão principal
  // são do cabeçalho da casca. A tela não escreve `<h1>` nem subtítulo: a
  // biblioteca e o editor nomeiam a própria região.
  //
  // "Respostas rápidas", não "Templates": estes são scripts do atendente,
  // consumidos pelo composer do inbox. O nome "Templates" pertence aos da Meta
  // (HSM), em Canais, onde é o termo técnico correto. A URL não muda.
  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4">
      <TemplatesClient canShare={canShare} currentUserId={user.id} />
    </div>
  );
}
