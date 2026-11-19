/**
 * IA › Acompanhar o agente › **Aviso no WhatsApp** (`/app/ai/cases/avisos`).
 *
 * ## Por que aqui e não em Configurações
 *
 * Configurações › Atendimento é `manager` e trata de rodízio e visibilidade.
 * Esta tela é `admin` porque escolhe um número conectado e manda dado de
 * cliente para um celular — misturar os dois papéis numa página só faria o gate
 * de papel virar detalhe de componente. E não é uma aba de Conexões porque
 * Conexões é POR conexão; esta configuração é da organização e fala de casos.
 *
 * ## O rótulo é "Aviso no WhatsApp", nunca "Avisos"
 *
 * "Alertas" já é a Central, na MESMA seção deste menu, e todo o vocabulário
 * interno dela é "aviso" (`POLITICAS_DE_AVISO`, `REFERENCIAS_DE_AVISO`). Para
 * quem não programa, "Avisos" ao lado de "Alertas" é a mesma palavra duas
 * vezes. O rótulo nomeia o CANAL e o destinatário.
 *
 * ## `metadata.title` declarado
 *
 * Sem ele a aba herda o título default do `app/layout.tsx`, que é a frase de
 * venda inteira da landing. `tests/e2e/qa-titulos-das-telas.spec.ts` mede isso
 * por ferramenta (`page.title()`), e esta rota entrou na lista dele.
 */
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { AvisoNoWhatsApp } from "./_components/AvisoNoWhatsApp";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Aviso no WhatsApp" };

export default async function AvisoDeCasoPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  // O MESMO gate da rota (`requireRole("admin")`) e da RLS de
  // `config_aviso_de_caso`. Mostrar a tela a quem a API recusa seria oferecer
  // um formulário que nunca salva.
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    redirect("/403");
  }
  const idioma = user.idioma;

  return (
    // max-w-7xl, como as telas irmãs: em 6xl o bloco ficava 2px para dentro.
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      {/* O título "IA" é da casca. O nome da tela fica para leitor de tela, e a
          frase diz para que ela serve. */}
      <h2 className="sr-only">{traduzir("Aviso no WhatsApp", idioma)}</h2>
      <p className="max-w-2xl text-[15px] leading-snug text-muted-foreground lg:text-sm">
        {traduzir(
          "Escolha um número da equipe para receber uma mensagem toda vez que a IA travar e precisar de uma pessoa.",
          idioma,
        )}
      </p>
      <AvisoNoWhatsApp />
    </div>
  );
}
