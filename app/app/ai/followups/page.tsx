import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { ROLE_RANK } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import type { FollowupFlowPointerRow } from "@/hooks/followup/useFollowupFlows";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FlowsList } from "./_components/FlowsList";
import { QueueTab } from "./_components/QueueTab";

export const dynamic = "force-dynamic";

const FLOW_COLUMNS = "id, name, status, active_version_id, handoff_policy, updated_at";

export default async function FollowupFlowsPage() {
  const user = await requireAuth();
  // `t` local em vez do hook: esta página é componente de SERVIDOR, e lá o
  // idioma vem resolvido em `user.idioma` (a cadeia pessoa → organização →
  // padrão vive em `lib/auth/server.ts`).
  const t = (texto: string) => traduzir(texto, user.idioma);
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  // Fluxos (edição) segue exigindo manager+; a Fila (leitura) é de qualquer
  // member — o gate por tela fica dentro das abas (canWrite), não na rota.

  const supabase = await createClient();
  const { data } = await supabase
    .from("followup_flow_pointers")
    .select(FLOW_COLUMNS)
    .eq("organization_id", activeOrg.orgId)
    // Roteiro de atendimento não é follow-up (prova do #1130): tem tela própria.
    .neq("surface", "atendimento")
    .order("updated_at", { ascending: false });

  const flows = (data ?? []) as unknown as FollowupFlowPointerRow[];
  const canWrite = ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;

  return (
    // Base E: o título "IA" e as abas da área são da casca, e ela já dá o
    // respiro em volta. Aqui fica só um título de região para leitor de tela.
    <div className="flex flex-col gap-3">
      <h2 className="sr-only">{t("Follow-ups")}</h2>
      <Tabs defaultValue="fluxos" className="flex flex-1 flex-col">
        {/* No celular o controle ocupa a largura, cada opção com a metade
            (desenho). "Modelos e fluxos" diz o que a aba tem: os modelos prontos
            no topo e os fluxos da empresa embaixo. */}
        <TabsList className="self-start max-md:flex max-md:w-full max-md:self-stretch">
          <TabsTrigger value="fluxos" className="max-md:flex-1">
            {t("Modelos e fluxos")}
          </TabsTrigger>
          <TabsTrigger value="fila" className="max-md:flex-1">
            {t("Fila")}
          </TabsTrigger>
        </TabsList>
        {/* `forceMount`: os botões de criar e importar moram no cabeçalho da
            casca e nascem dentro desta aba. Montada sempre, eles continuam lá
            quando a pessoa está na Fila. */}
        <TabsContent value="fluxos" forceMount className="mt-4 data-[state=inactive]:hidden">
          <FlowsList initialData={flows} canWrite={canWrite} />
        </TabsContent>
        <TabsContent value="fila" className="mt-4">
          <QueueTab canWrite={canWrite} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
