import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { ArrowLeft } from "@/lib/ui/icons";
import { FunisClient, type FunilDaLista } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Funis" };

/** Link em pílula, sem importar valor de módulo de cliente numa página de servidor. */
const botaoDeVoltar =
  "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium text-accent hover:bg-accent-soft focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9";

/**
 * A lista de funis — e o lugar onde eles se gerenciam.
 *
 * ⚠️ O FILTRO DE `organization_id` NÃO É REDUNDANTE COM A RLS, e a falta dele era
 * um bug visível: a policy `crm_pipelines_select` libera TODAS as organizações do
 * usuário (`organization_id in fn_user_org_ids()`) e libera tudo para
 * `fn_is_platform_admin()`. Quem participa de duas organizações via as duas
 * listas misturadas — e como o gatilho `trg_seed_default_pipeline_for_org` semeia
 * um funil "Pedidos" em toda organização nova, a tela mostrava várias linhas
 * idênticas, indistinguíveis, cada uma levando a um quadro diferente. A RLS
 * responde "pode ver?"; a tela precisa responder "quer ver agora?".
 *
 * ⚠️ A LEITURA É ABERTA, A ESCRITA É manager+. Ver a lista e abrir o quadro é
 * trabalho de qualquer papel; criar, renomear, reordenar e arquivar é
 * configuração — e é o que `requireRole("manager")` cobra nas rotas.
 * `podeGerenciar` usa o MESMO critério delas (o papel na organização ativa, sem
 * atalho de platform admin, que as rotas não concedem por padrão): mostrar um
 * botão que o servidor recusaria seria prometer o que não se cumpre.
 */
/**
 * BASE E (Etapa 4): CLIENTES ABRE NO QUADRO.
 *
 * `/app/kanban` é o destino "Funil" do menu. Ele deixou de ser a lista de funis
 * e passou a levar direto ao quadro do funil padrão da empresa (o `is_default`,
 * ou o primeiro vivo quando nenhum está marcado). A lista de funis continua
 * aqui, na MESMA rota, atrás de `?gerenciar=1`: é o destino de "Gerenciar funis"
 * no seletor do quadro. Empresa sem funil vivo não tem para onde ir, então fica
 * nesta tela, com o vazio que cria o primeiro funil.
 *
 * Os outros parâmetros da URL seguem viagem no redirecionamento (um `?lead=`
 * colado num link antigo continua abrindo o negócio).
 */
export default async function KanbanPickerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");

  const supabase = await createClient();
  const { data } = await supabase
    .from("crm_pipelines")
    // `is_client_pipeline` entra: sem ela o selo "Clientes" não aparecia ao
    // carregar a página e o botão sempre oferecia "Funil de clientes", mesmo no
    // funil já marcado — só o corpo de um PATCH trazia a coluna.
    //
    // ⚠️ `is_archived` DEIXOU DE SER FILTRO E VIROU COLUNA (#979). Antes a
    // consulta cortava os arquivados no banco, e o resultado era um funil
    // invisível e indestrutível: quem arquivou não tinha como ver, tirar do
    // arquivo nem excluir o que arquivou. A separação passou para a partição
    // abaixo — a lista de trabalho continua só com os vivos.
    .select("id, name, slug, description, position, is_default, is_client_pipeline, is_archived")
    .eq("organization_id", activeOrg.orgId)
    .order("position");

  const todos = (data ?? []) as Array<FunilDaLista & { is_archived: boolean }>;
  const funis = todos.filter((f) => !f.is_archived);

  const parametros = await searchParams;
  const gerenciar = parametros.gerenciar !== undefined;
  const destino = funis.find((f) => f.is_default) ?? funis[0];
  if (!gerenciar && destino) {
    const resto = new URLSearchParams();
    for (const [chave, valor] of Object.entries(parametros)) {
      if (valor === undefined) continue;
      for (const v of Array.isArray(valor) ? valor : [valor]) resto.append(chave, v);
    }
    const qs = resto.toString();
    redirect(`/app/pipelines/${destino.id}${qs ? `?${qs}` : ""}`);
  }
  const podeGerenciar = ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;
  // O arquivo só vai para quem pode mexer nele: tirar do arquivo e excluir são
  // `requireRole("manager")` nas rotas, e mostrar a gaveta a quem receberia 403
  // seria prometer o que não se cumpre — mesmo critério de `podeGerenciar`.
  const arquivados = podeGerenciar ? todos.filter((f) => f.is_archived) : [];
  // Importar planilha é ESCRITA DE OPERAÇÃO, não configuração: quem atende
  // sobe a lista que recebeu. Espelha o `requireRole("agent")` da rota.
  const podeImportar = ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent;
  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);

  return (
    <div className="flex flex-col gap-4">
      {/* O `<h1>` da tela é da casca ("Clientes"). Aqui o título é da região:
          "Funis" continua sendo um título para leitor de tela e para quem
          procura a tela pelo nome. Era "Pipelines", nome de quem construiu o
          sistema, não de quem vende. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="ds-titulo-de-cartao">{t("Funis")}</h2>
        {destino ? (
          <Link
            href={`/app/pipelines/${destino.id}`}
            className={botaoDeVoltar}
            data-testid="voltar-ao-quadro"
          >
            <ArrowLeft size={16} aria-hidden />
            {t("Voltar ao quadro")}
          </Link>
        ) : null}
      </div>

      <FunisClient
        funis={funis}
        arquivados={arquivados}
        podeGerenciar={podeGerenciar}
        podeImportar={podeImportar}
      />
    </div>
  );
}
