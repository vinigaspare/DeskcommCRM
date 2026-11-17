import Link from "next/link";

import {
  APOIO_DE_ACESSO,
  CABECA_DE_ACESSO,
  LINK_DE_ACESSO,
  TITULO_DE_ACESSO,
} from "@/components/auth/MolduraDeAcesso";
import { RecoveryForm } from "@/components/auth/RecoveryForm";
import { createClient } from "@/lib/supabase/server";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { traduzir } from "@/lib/i18n/dicionario";
import { tituloDaTelaPublica } from "@/lib/i18n/titulo-da-tela-publica";

// A aba no idioma do visitante, como o corpo (`lib/i18n/titulo-da-tela-publica.ts`).
export const generateMetadata = () => tituloDaTelaPublica((t) => t("Recuperar acesso"));

export default async function RecoveryPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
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
        <h1 className={TITULO_DE_ACESSO}>{t("Recuperar acesso")}</h1>
        <p className={APOIO_DE_ACESSO}>
          {t("Use um código de recuperação para reconfigurar sua autenticação em duas etapas.")}
        </p>
      </div>
      <RecoveryForm next={next} />
      <div className="text-center text-sm">
        <Link
          href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}
          className={LINK_DE_ACESSO}
        >
          {t("Voltar ao login")}
        </Link>
      </div>
    </div>
  );
}
