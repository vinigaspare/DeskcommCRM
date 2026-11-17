/**
 * /descadastro/<token> — a página do link "Não quero mais receber" dos e-mails
 * de campanha (Nautilus). Pública. Abrir a página não descadastra (robôs de
 * segurança abrem links); o botão confirma, pelo POST de
 * `/api/v1/email/descadastro`. O idioma é o do navegador de quem abriu.
 */
import {
  APOIO_DE_ACESSO,
  CABECA_DE_ACESSO,
  MolduraDeAcesso,
  TITULO_DE_ACESSO,
} from "@/components/auth/MolduraDeAcesso";
import { lerTokenDeDescadastro, mascararEmail } from "@/lib/email-marketing/descadastro";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";

import { ConfirmarDescadastro } from "./_confirmar";

export const dynamic = "force-dynamic";

export default async function PaginaDoDescadastro({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const idioma = await idiomaDoVisitante(null);
  const t = (texto: string) => traduzir(texto, idioma);
  const carga = lerTokenDeDescadastro(token, env.INTERNAL_SECRET);
  return (
    <MolduraDeAcesso principal>
      {carga ? (
        <>
          <div className={CABECA_DE_ACESSO}>
            <h1 className={TITULO_DE_ACESSO}>{t("Parar de receber estes e-mails")}</h1>
            <p className={`${APOIO_DE_ACESSO} break-words`}>
              {mascararEmail(carga.email)} · {t("não vai mais receber campanhas desta empresa.")}
            </p>
          </div>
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
        <div className={CABECA_DE_ACESSO}>
          <h1 className={TITULO_DE_ACESSO}>{t("Link inválido")}</h1>
          <p className={APOIO_DE_ACESSO}>
            {t("Este link de descadastro não é válido. Use o link do e-mail mais recente.")}
          </p>
        </div>
      )}
    </MolduraDeAcesso>
  );
}
