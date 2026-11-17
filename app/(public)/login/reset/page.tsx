import {
  APOIO_DE_ACESSO,
  CABECA_DE_ACESSO,
  TITULO_DE_ACESSO,
} from "@/components/auth/MolduraDeAcesso";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { createClient } from "@/lib/supabase/server";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { traduzir } from "@/lib/i18n/dicionario";
import { tituloDaTelaPublica } from "@/lib/i18n/titulo-da-tela-publica";

// A aba no idioma do visitante, como o corpo (`lib/i18n/titulo-da-tela-publica.ts`).
export const generateMetadata = () => tituloDaTelaPublica((t) => t("Nova senha"));

export default async function ResetPasswordPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const idioma = await idiomaDoVisitante(
    (user?.user_metadata?.locale as string | undefined) ?? null,
  );
  const t = (texto: string) => traduzir(texto, idioma);

  return (
    <div className="space-y-6">
      <div className={CABECA_DE_ACESSO}>
        <h1 className={TITULO_DE_ACESSO}>{t("Definir nova senha")}</h1>
        <p className={APOIO_DE_ACESSO}>
          {t("Escolha uma nova senha para sua conta")}
        </p>
      </div>
      <ResetPasswordForm />
    </div>
  );
}
