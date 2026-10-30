import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { roleAtLeast } from "@/lib/auth/types";
import { ChatDaEquipeClient } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chat da equipe" };

/**
 * Nautilus: o chat da equipe. O servidor só confere quem é e se pode estar no
 * chat (agent+, o mesmo grupo que a menção alcança); canais e mensagens vêm do
 * cliente por `/api/v1/chat-da-equipe`.
 */
export default async function ChatDaEquipePage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!roleAtLeast(activeOrg.role, "agent")) redirect("/app");
  return (
    <Suspense>
      <ChatDaEquipeClient />
    </Suspense>
  );
}
