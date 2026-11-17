/**
 * Configurações → Recuperação de negócios perdidos (Nautilus 6.3).
 *
 * A porta de `organizations.settings.recuperacao`. A regra mora em
 * `lib/recuperacao/config.ts`; a leitura e a gravação, em
 * `/api/v1/settings/recuperacao`. A tela é `manager+`, a mesma régua do PATCH:
 * quem decide escrever para quem a empresa perdeu é quem responde pela venda.
 *
 * A tela explica a P7 em português de quem não é técnico: o WhatsApp
 * automático só vai para quem já conversou com a empresa; quem nunca escreveu
 * recebe e-mail, e "ligação" vira tarefa para a equipe.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK, escreveComoPlatformAdmin } from "@/lib/auth/types";
import { Card } from "@/components/ui/card";
import { traduzir } from "@/lib/i18n/dicionario";

import { TelasIrmas } from "../tenant/_irmas";
import { FormularioDaRecuperacao } from "./_form";

export const metadata = { title: "Recuperação de negócios perdidos" };
export const dynamic = "force-dynamic";

export default async function RecuperacaoPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }

  const t = (texto: string) => traduzir(texto, user.idioma);
  // A MESMA régua de `settings/metas/page.tsx`: gerente, ou o dono da instalação
  // com escrita plena fora do modo suporte. Sem ela a irmã não aparece na fileira.
  const podeAbrirMetas =
    (escreveComoPlatformAdmin(user) && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;

  return (
    // Base E: o nome da tela é da casca; o título antigo fica para leitor de tela.
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <h2 className="sr-only">{t("Recuperação de negócios perdidos")}</h2>
      <TelasIrmas atual="recuperacao" esconder={podeAbrirMetas ? [] : ["metas"]} />

      <FormularioDaRecuperacao />

      {/* As regras que não se editam: o que a recuperação faz e por onde fala. */}
      <Card className="space-y-3 p-4 sm:p-5">
        <h2 className="ds-titulo-de-cartao">{t("Por qual canal cada cliente recebe")}</h2>
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t(
            "Quando um negócio é marcado como perdido, o sistema volta a falar com o cliente nos dias que você escolher, contados a partir da perda. Se o cliente responder, a recuperação daquele negócio para e a conversa segue com a equipe.",
          )}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            {t(
              "WhatsApp automático só vai para quem já conversou com a sua empresa. Mandar mensagem para quem nunca escreveu é o que faz o número ser bloqueado.",
            )}
          </li>
          <li>
            {t(
              "Quem nunca conversou recebe por e-mail. Para isso a empresa precisa de um domínio de e-mail verificado em Campanhas, Configuração.",
            )}
          </li>
          <li>{t("O canal Ligação não manda nada: cria uma tarefa para alguém da equipe ligar.")}</li>
          <li>
            {t(
              "Se o cliente pedir para parar, ou se descadastrar do e-mail, a recuperação dele para por completo e não volta sozinha.",
            )}
          </li>
        </ul>
      </Card>
    </div>
  );
}
