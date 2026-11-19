import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { LIMITE_DE_TRECHOS_PENDENTES, listarPendentes } from "@/lib/ai/rag/revisao";
import { createAdminClient } from "@/lib/supabase/admin";
import { Card } from "@/components/ui/card";
import { CaretDown } from "@/lib/ui/icons";
import { FileiraDoConhecimento } from "../_fileira";
import { RevisaoClient, type TrechoNaTela } from "./_client";

export const dynamic = "force-dynamic";

/**
 * REVISAR O QUE O AGENTE APRENDE COM CONVERSAS (migration 9974).
 *
 * O trecho de conversa entra no acervo pendente: o anonimizador não reconhece
 * todo nome, e o acervo é lido pela IA ao atender outros clientes. Esta tela
 * mostra o trecho como ele vai ficar (o texto anonimizado, que é o que a IA
 * leria) para quem revisa enxergar o que passou, e aprovar ou descartar.
 *
 * O papel é o mesmo do resto do acervo: gerente ou administrador. A leitura usa
 * a chave de serviço com o org da sessão, a mesma de `GET /ai/knowledge/revisao`.
 */
export default async function RevisaoPage() {
  const user = await requireAuth();
  const t = (texto: string) => traduzir(texto, user.idioma);
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");

  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }

  let leitura: { trechos: TrechoNaTela[]; total: number } | null = null;
  try {
    const { trechos, total } = await listarPendentes(createAdminClient(), activeOrg.orgId);
    const formato = new Intl.DateTimeFormat(tagDeIdioma(user.idioma), {
      dateStyle: "short",
      timeStyle: "short",
    });
    leitura = {
      total,
      trechos: trechos.map((tr) => ({
        id: tr.id,
        content: tr.content,
        conversation_id: tr.conversation_id,
        quando: formato.format(new Date(tr.created_at)),
      })),
    };
  } catch {
    leitura = null;
  }

  const explicacao = t(
    "Cada trecho abaixo veio de uma conversa marcada como exemplo para a IA, já com os dados pessoais que o sistema reconhece trocados por marcadores. O agente só usa o trecho depois que alguém aprova. Se ainda aparecer um nome, um sobrenome ou qualquer coisa que identifique o cliente, descarte.",
  );

  return (
    // A largura das abas irmãs (Materiais e Memória): em max-w-3xl a tela
    // pulava ao trocar de aba. Só o texto longo fica na medida de leitura.
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <FileiraDoConhecimento atual="revisao" t={t} />

      <section className="space-y-1.5" aria-labelledby="revisao-titulo">
        {/* O título da tela ("IA") é da casca: este é o título da região. */}
        <h2 id="revisao-titulo" className="ds-titulo-de-cartao">
          {t("Revisar o que o agente aprende com conversas")}
        </h2>
        {/* No celular a explicação (seis linhas antes do primeiro trecho) fica
            recolhida em "Como funciona"; no computador ela cabe aberta. Só uma
            das duas é desenhada em cada largura. */}
        <p className="max-w-3xl text-sm text-muted-foreground max-md:hidden">{explicacao}</p>
        <details className="group md:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-accent-700 [&::-webkit-details-marker]:hidden">
            {t("Como funciona")}
            <CaretDown
              aria-hidden
              className="size-4 transition-transform duration-fast group-open:rotate-180"
            />
          </summary>
          <p className="text-sm text-muted-foreground">{explicacao}</p>
        </details>
      </section>

      {leitura ? (
        <RevisaoClient
          trechosIniciais={leitura.trechos}
          totalInicial={leitura.total}
          limite={LIMITE_DE_TRECHOS_PENDENTES}
        />
      ) : (
        <Card className="p-4 sm:p-5">
          <p className="text-sm text-error-fg" data-testid="revisao-erro">
            {t("Não consegui ler a fila de revisão agora.")}
          </p>
        </Card>
      )}
    </div>
  );
}
