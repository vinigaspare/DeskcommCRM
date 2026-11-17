import Link from "next/link";

import { sairParaAbrirOLink } from "@/app/actions/auth/signOut";
import {
  APOIO_DE_ACESSO,
  CABECA_DE_ACESSO,
  LINK_DE_ACESSO,
  TITULO_DE_ACESSO,
} from "@/components/auth/MolduraDeAcesso";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { traduzir } from "@/lib/i18n/dicionario";
import { tituloDaTelaPublica } from "@/lib/i18n/titulo-da-tela-publica";

// A aba no idioma do visitante, como o corpo (`lib/i18n/titulo-da-tela-publica.ts`).
export const generateMetadata = () => tituloDaTelaPublica((t) => t("Confirmar acesso"));

/**
 * Parada dos links de e-mail (recuperação, convite, confirmação de cadastro).
 *
 * `/auth/confirm` não gasta mais o `token_hash` no GET: verificadores de link
 * (Safe Links do Hotmail/Outlook, gateways de e-mail corporativos) abrem o link
 * na entrega e ficavam com o token de uso único antes da pessoa. Esta tela só
 * devolve o token num formulário; quem o gasta é o POST do botão, que nenhum
 * verificador aperta. Sem JavaScript de propósito: o botão funciona em qualquer
 * navegador, inclusive o embutido do app de e-mail.
 *
 * Com o navegador já conectado, a tela não oferece "Continuar": diz com qual
 * conta está conectado e oferece Sair, que volta para esta mesma tela. O token
 * não diz de quem é antes de ser gasto, e gastá-lo trocaria a conta deste
 * navegador pela dona do link (decisão do dono do produto; `/auth/confirm`
 * recusa a troca do mesmo jeito, para quem chegar lá sem passar por aqui).
 */
export default async function ContinuarPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string }>;
}) {
  const { token_hash: tokenHash, type } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const idioma = await idiomaDoVisitante((user?.user_metadata?.locale as string | undefined) ?? null);
  const t = (texto: string) => traduzir(texto, idioma);

  if (!tokenHash || !type) {
    return (
      <div className="space-y-6 text-center">
        <h1 className={TITULO_DE_ACESSO}>{t("Link inválido ou incompleto")}</h1>
        <p className={APOIO_DE_ACESSO}>{t("Peça um novo link para continuar.")}</p>
        <Link href="/login/forgot" className={`${LINK_DE_ACESSO} text-sm`}>
          {t("Recuperar senha")}
        </Link>
      </div>
    );
  }

  if (user) {
    return (
      <div className="space-y-6">
        <div className={CABECA_DE_ACESSO}>
          <h1 className={TITULO_DE_ACESSO}>{t("Você já está conectado")}</h1>
          <p className={APOIO_DE_ACESSO}>
            {t("Este navegador está conectado como")}{" "}
            <span className="font-medium text-foreground" data-testid="conta-conectada">
              {user.email ?? t("outra conta")}
            </span>
            .
          </p>
          <p className={APOIO_DE_ACESSO}>
            {t("Este link pode ser de outra conta. Para abri-lo, saia primeiro.")}
          </p>
        </div>
        <form action={sairParaAbrirOLink}>
          <input type="hidden" name="token_hash" value={tokenHash} />
          <input type="hidden" name="type" value={type} />
          <Button type="submit" className="w-full">
            {t("Sair")}
          </Button>
        </form>
        <div className="text-center">
          <Link href="/app" className={`${LINK_DE_ACESSO} text-sm`}>
            {t("Voltar para o app")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className={CABECA_DE_ACESSO}>
        <h1 className={TITULO_DE_ACESSO}>{t("Confirmar acesso")}</h1>
        <p className={APOIO_DE_ACESSO}>
          {t("Para sua segurança, confirme que foi você quem abriu este link.")}
        </p>
      </div>
      <form method="post" action="/auth/confirm">
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <Button type="submit" className="w-full">
          {t("Continuar")}
        </Button>
      </form>
    </div>
  );
}
