/**
 * /descadastro/<token> — a página do link "Não quero mais receber" dos e-mails
 * de campanha (Nautilus). Pública. Abrir a página não descadastra (robôs de
 * segurança abrem links); o botão confirma, pelo POST de
 * `/api/v1/email/descadastro`. O idioma é o do navegador de quem abriu.
 */
import { lerTokenDeDescadastro, mascararEmail } from "@/lib/email-marketing/descadastro";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { interfaceNovaLigada } from "@/lib/nautilus/interface-nova";
import { createAdminClient } from "@/lib/supabase/admin";
import { MarcadorDaInterfaceNova } from "@/components/nautilus/MarcadorDaInterfaceNova";

import { ConfirmarDescadastro } from "./_confirmar";

export const dynamic = "force-dynamic";

export default async function PaginaDoDescadastro({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const idioma = await idiomaDoVisitante(null);
  const t = (texto: string) => traduzir(texto, idioma);
  const carga = lerTokenDeDescadastro(token, env.INTERNAL_SECRET);
  // Nautilus: com a empresa do link na interface nova, a página acompanha.
  const interfaceNova = carga
    ? interfaceNovaLigada(
        (await createAdminClient().from("organizations").select("settings").eq("id", carga.organizationId).maybeSingle()).data?.settings,
      )
    : false;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6 text-center">
      {interfaceNova && <MarcadorDaInterfaceNova />}
      {carga ? (
        <>
          <h1 className="text-xl font-semibold">{t("Parar de receber estes e-mails")}</h1>
          <p className="text-sm text-muted-foreground">
            {mascararEmail(carga.email)} · {t("não vai mais receber campanhas desta empresa.")}
          </p>
          <ConfirmarDescadastro
            token={token}
            textos={{
              confirmar: t("Confirmar descadastro"),
              pronto: t("Pronto. Você não vai mais receber estes e-mails."),
              erro: t("Não deu certo. Tente de novo em instantes."),
            }}
          />
        </>
      ) : (
        <>
          <h1 className="text-xl font-semibold">{t("Link inválido")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("Este link de descadastro não é válido. Use o link do e-mail mais recente.")}
          </p>
        </>
      )}
    </main>
  );
}
