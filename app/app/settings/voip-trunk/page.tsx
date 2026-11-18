import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { createClient } from "@/lib/supabase/server";
import { TrunkSettingsClient, type TrunkSettingsRow } from "./_client";
import { LigacaoPelaElevenLabs } from "./_elevenlabs";
import { HorarioDaLigacaoIa } from "./_horario-da-ia";

export const dynamic = "force-dynamic";

const SAFE_COLUMNS =
  "organization_id, host, port, username, password_last4, from_domain, endpoint_name, is_active, updated_by, created_at, updated_at, elevenlabs_key_last4, elevenlabs_agent_id, elevenlabs_phone_number_id, elevenlabs_synced_at";

export default async function TrunkSettingsPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }
  const idioma = user.idioma;

  const supabase = await createClient();
  const { data } = await supabase
    .from("voip_trunk_settings_safe")
    .select(SAFE_COLUMNS)
    .eq("organization_id", activeOrg.orgId)
    .maybeSingle();

  const canWrite = ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin;

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      {/* O título visível é da casca (a aba da tela). A explicação mora no cartão do provedor. */}
      <h2 className="sr-only">{traduzir("Trunk SIP", idioma)}</h2>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <TrunkSettingsClient initialData={(data as TrunkSettingsRow | null) ?? null} canWrite={canWrite} />
        {/* A coluna da direita leva a IA e o horário dela: sem o vão embaixo do
            cartão curto da ElevenLabs (revisão visual de 18/11/2026). */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Nautilus 6.6, parte 1: a ligação da IA pela ElevenLabs Agents. Só admin edita, como a rota. */}
          <LigacaoPelaElevenLabs podeEditar={canWrite} />
          {/* Nautilus 6.6: o horário da ligação feita pela IA. Gerente edita, como a rota. */}
          <HorarioDaLigacaoIa podeEditar={ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager} />
        </div>
      </div>
    </div>
  );
}
