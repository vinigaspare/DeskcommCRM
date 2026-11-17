import { requireAuth } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { FileiraDeIrmas } from "../profile/_irmas";
import { AplicativoNoCelular } from "./_client";

export const dynamic = "force-dynamic";

/**
 * Instalar o sistema no celular (ADR-0006, fase F1).
 *
 * O servidor não sabe em que aparelho, navegador ou endereço a pessoa está —
 * tudo o que decide o passo a passo é lido no cliente, depois de montar.
 */
export default async function AplicativoPage() {
  const user = await requireAuth();
  const t = (texto: string) => traduzir(texto, user.idioma);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      {/* O título visível é da casca (a aba "App no celular"); este fica para leitor de tela. */}
      <h2 className="sr-only">{t("App no celular")}</h2>
      <FileiraDeIrmas
        rotulo={t("Notificações e app no celular")}
        atual="/app/settings/aplicativo"
        telas={[
          { href: "/app/settings/notifications", rotulo: t("Notificações") },
          { href: "/app/settings/aplicativo", rotulo: t("App no celular") },
        ]}
      />
      <AplicativoNoCelular />
    </div>
  );
}
