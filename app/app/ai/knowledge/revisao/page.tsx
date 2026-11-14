import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { LIMITE_DE_TRECHOS_PENDENTES, listarPendentes } from "@/lib/ai/rag/revisao";
import { createAdminClient } from "@/lib/supabase/admin";
import { ArrowLeft } from "@/lib/ui/icons";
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

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
      <header className="space-y-2">
        <Link
          href="/app/ai/knowledge/sources"
          className="inline-flex items-center gap-1 text-sm text-text-muted hover:text-foreground focus-visible:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t("Voltar ao acervo")}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("Revisar o que o agente aprende com conversas")}
        </h1>
        <p className="text-sm text-text-muted">
          {t(
            "Cada trecho abaixo veio de uma conversa marcada como exemplo para a IA, já com os dados pessoais que o sistema reconhece trocados por marcadores. O agente só usa o trecho depois que alguém aprova. Se ainda aparecer um nome, um sobrenome ou qualquer coisa que identifique o cliente, descarte.",
          )}
        </p>
      </header>

      {leitura ? (
        <RevisaoClient
          trechosIniciais={leitura.trechos}
          totalInicial={leitura.total}
          limite={LIMITE_DE_TRECHOS_PENDENTES}
        />
      ) : (
        <p className="text-sm text-error-fg" data-testid="revisao-erro">
          {t("Não consegui ler a fila de revisão agora.")}
        </p>
      )}
    </div>
  );
}
