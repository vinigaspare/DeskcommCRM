/**
 * Configurações → Assistente externo (MCP) (Nautilus 6.7).
 *
 * Os dois MCPs do Nautilus, para usar o CRM de dentro do Claude ou de outro
 * assistente que fale MCP:
 *
 * - "Para você usar": o token PESSOAL. Cada pessoa cria o seu; o assistente
 *   age como ela, com as permissões dela (lib/mcp/sessao-da-pessoa.ts).
 * - "Para quem implanta": o token de implantação, só para quem administra, com
 *   as ferramentas de montar a empresa e nada do dia a dia.
 *
 * O endereço é um só (`/api/mcp`); o token decide o que cada um alcança.
 */
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { FileiraDeTelas } from "@/components/recursos-opcionais/FileiraDeTelas";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";

import { AssistenteExterno } from "./_cliente";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assistente externo (MCP)" };

export default async function AssistenteExternoPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  const t = (texto: string) => traduzir(texto, user.idioma);
  const endereco = `${(env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/api/mcp`;

  const ehAdmin = ROLE_RANK[org.role] >= ROLE_RANK.admin;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      {/* O nome da tela já está na aba da casca; o título fica para leitor de tela e para as specs. */}
      <h2 className="sr-only">{t("Assistente externo (MCP)")}</h2>
      <FileiraDeTelas
        rotulo={t("API e assistente externo")}
        telas={[
          // A tela de API é só de quem administra a empresa: os outros não veem o link.
          ...(ehAdmin ? [{ href: "/app/settings/api-tokens", rotulo: t("API"), atual: false }] : []),
          { href: "/app/settings/assistente-externo", rotulo: t("Assistente externo"), atual: true },
        ]}
      />
      <AssistenteExterno
        endereco={endereco}
        ehAdmin={ehAdmin}
        descricao={t(
          "Use o CRM de dentro do Claude ou de outro assistente que aceite MCP: pedir relatório, criar tarefa, mover negócio. O assistente age com as suas permissões, e nada dele manda mensagem a cliente.",
        )}
      />
    </div>
  );
}
