/**
 * Análise → Resultado por campanha (Nautilus 5.9).
 *
 * Leads, agendamentos, vendas e valor por origem, campanha, conjunto e
 * anúncio, no primeiro ou no último toque, com o custo que o CRM lê da Meta e
 * do Google: custo por lead, custo por venda e retorno. A conta mora em
 * `lib/conversoes/relatorio-por-campanha.ts`; esta página lê os filtros da URL
 * (para o link poder ser mandado a alguém) e desenha.
 *
 * `manager`, como Meta Ads, a vizinha no menu: custo e retorno são da empresa
 * inteira, sem recorte por pessoa.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import {
  lerRelatorioPorCampanha,
  MODELOS,
  NIVEIS,
  type LinhaDoRelatorio,
  type Modelo,
  type Nivel,
} from "@/lib/conversoes/relatorio-por-campanha";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { createAdminClient } from "@/lib/supabase/admin";

import { ExportarPlanilha } from "./_exportar";

export const metadata = { title: "Resultado por campanha" };
export const dynamic = "force-dynamic";

const PERIODOS = [7, 30, 90] as const;

export default async function ResultadoPorCampanhaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }
  const p = await searchParams;
  const dias = PERIODOS.find((d) => String(d) === p.dias) ?? 30;
  const modelo: Modelo = (MODELOS as readonly string[]).includes(p.modelo ?? "") ? (p.modelo as Modelo) : "ultimo";
  const nivel: Nivel = (NIVEIS as readonly string[]).includes(p.nivel ?? "") ? (p.nivel as Nivel) : "campanha";

  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);
  const ate = new Date();
  const de = new Date(ate.getTime() - dias * 86_400_000);

  const leitura = await lerRelatorioPorCampanha(createAdminClient(), activeOrg.orgId, {
    de: de.toISOString(),
    ate: ate.toISOString(),
    nivel,
    modelo,
  }).catch(() => null);

  const rotuloDoNivel: Record<Nivel, string> = {
    origem: t("Origem"),
    campanha: t("Campanha"),
    conjunto: t("Conjunto"),
    anuncio: t("Anúncio"),
  };
  const rotuloDoModelo: Record<Modelo, string> = {
    ultimo: t("Último toque"),
    primeiro: t("Primeiro toque"),
  };
  const nomeDaPlataforma: Record<string, string> = {
    meta_ads: "Meta",
    google_ads: "Google",
    tiktok_ads: "TikTok",
    microsoft_ads: "Microsoft",
    linkedin_ads: "LinkedIn",
  };
  const nomeDoCanal: Record<string, string> = {
    "canal:anuncio_whatsapp": t("Anúncio de WhatsApp"),
    "canal:site": t("Site"),
    "canal:formulario": t("Formulário"),
    "canal:pagina_de_captura": t("Página de captura"),
    "canal:link_rastreavel": t("Link rastreável"),
    "canal:lead_ads": t("Formulário da Meta"),
    "canal:manual": t("Cadastro manual"),
    sem_origem: t("Sem origem registrada"),
  };
  const nomeDaLinha = (l: LinhaDoRelatorio) => {
    if (nivel === "origem") return nomeDaPlataforma[l.nome] ?? nomeDoCanal[l.nome] ?? l.nome;
    if (l.chave === "sem_origem") return t("Sem origem registrada");
    if (l.nome === "Sem campanha") return t("Sem campanha");
    if (l.nome === "Sem conjunto") return t("Sem conjunto");
    if (l.nome === "Sem anúncio") return t("Sem anúncio");
    return l.nome;
  };

  const moeda = leitura?.relatorio.moeda ?? "BRL";
  const dinheiro = new Intl.NumberFormat(tagDeIdioma(idioma), { style: "currency", currency: moeda });
  const reais = (c: number | null) => (c === null ? "—" : dinheiro.format(c / 100));
  const vezes = (r: number | null) => (r === null ? "—" : `${r.toLocaleString(tagDeIdioma(idioma))}×`);

  const link = (mudar: Record<string, string>) => {
    const q = new URLSearchParams({ dias: String(dias), modelo, nivel, ...mudar });
    return `?${q.toString()}`;
  };
  const filtro = (ativo: boolean) =>
    ativo
      ? "rounded-md bg-accent-soft px-3 py-1.5 text-sm font-medium text-accent"
      : "rounded-md px-3 py-1.5 text-sm text-text-muted hover:bg-surface-elevated hover:text-text";

  const semCusto = (leitura?.avisos ?? []).map((a) =>
    a.motivo === "sem_conta"
      ? t("Meta: escolha a conta de anúncios padrão em Configurações para ver o custo.")
      : a.motivo === "falha"
        ? `${nomeDaPlataforma[a.plataforma]}: ${t("não deu para ler o custo agora.")}`
        : null,
  ).filter((x): x is string => Boolean(x));
  // Nenhuma das duas conectada: o custo some sem explicação se a tela não disser.
  if ((leitura?.avisos ?? []).filter((a) => a.motivo === "sem_conexao").length === 2)
    semCusto.push(t("A leitura de anúncios da Meta e do Google não está conectada, então o custo fica em branco."));

  return (
    <div className="flex min-w-0 flex-col gap-6 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text">{t("Resultado por campanha")}</h1>
        <p className="max-w-3xl text-sm text-text-muted">
          {t(
            "Quantos negócios novos, agendamentos e vendas cada campanha trouxe, e quanto custou cada um. O custo vem da Meta e do Google no momento em que a página abre.",
          )}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <a href="/app/ads/meta" className="font-medium text-accent underline underline-offset-2">
            {t("Campanhas na Meta")}
          </a>
          <a href="/app/ads/google" className="font-medium text-accent underline underline-offset-2">
            {t("Campanhas no Google")}
          </a>
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <nav aria-label={t("Período")} className="flex flex-wrap items-center gap-1">
          <span className="mr-2 text-xs font-medium uppercase tracking-wide text-text-muted">{t("Período")}</span>
          {PERIODOS.map((d) => (
            <a key={d} href={link({ dias: String(d) })} aria-current={d === dias ? "page" : undefined} className={filtro(d === dias)}>
              {d === 7 ? t("7 dias") : d === 30 ? t("30 dias") : t("90 dias")}
            </a>
          ))}
        </nav>
        <nav aria-label={t("Ver por")} className="flex flex-wrap items-center gap-1">
          <span className="mr-2 text-xs font-medium uppercase tracking-wide text-text-muted">{t("Ver por")}</span>
          {NIVEIS.map((n) => (
            <a key={n} href={link({ nivel: n })} aria-current={n === nivel ? "page" : undefined} className={filtro(n === nivel)}>
              {rotuloDoNivel[n]}
            </a>
          ))}
        </nav>
        <nav aria-label={t("Contar pelo")} className="flex flex-wrap items-center gap-1">
          <span className="mr-2 text-xs font-medium uppercase tracking-wide text-text-muted">{t("Contar pelo")}</span>
          {MODELOS.map((m) => (
            <a key={m} href={link({ modelo: m })} aria-current={m === modelo ? "page" : undefined} className={filtro(m === modelo)}>
              {rotuloDoModelo[m]}
            </a>
          ))}
        </nav>
      </div>

      {!leitura ? (
        <p role="alert" className="rounded-md border border-error/40 p-4 text-sm text-error-fg">
          {t("Não foi possível montar o relatório agora. Atualize a página para tentar novamente.")}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                [t("Negócios novos"), String(leitura.relatorio.totais.leads)],
                [t("Vendas"), String(leitura.relatorio.totais.vendas)],
                [t("Custo por negócio"), reais(leitura.relatorio.totais.custoPorLeadCentavos)],
                [t("Retorno"), vezes(leitura.relatorio.totais.retorno)],
              ] as const
            ).map(([rotulo, valor]) => (
              <div key={rotulo} className="rounded-lg border border-border bg-surface p-4">
                <dt className="text-xs text-text-muted">{rotulo}</dt>
                <dd className="mt-1 text-2xl font-semibold text-text tabular-nums">{valor}</dd>
              </div>
            ))}
          </dl>

          {semCusto.length > 0 || leitura.relatorio.moedasMisturadas || leitura.cortado ? (
            <ul className="flex flex-col gap-1 rounded-md bg-warning-bg p-3 text-sm text-warning-fg">
              {semCusto.map((s) => (
                <li key={s}>{s}</li>
              ))}
              {leitura.relatorio.moedasMisturadas ? (
                <li>{t("Há vendas em mais de uma moeda: o retorno não é calculado.")}</li>
              ) : null}
              {leitura.cortado ? <li>{t("O período tem muitos registros e foi cortado em 5.000. Escolha um período menor.")}</li> : null}
            </ul>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text">
              {rotuloDoNivel[nivel]} · {rotuloDoModelo[modelo]}
            </h2>
            <ExportarPlanilha relatorio={leitura.relatorio} arquivo={`resultado-por-${nivel}-${dias}-dias.csv`} />
          </div>

          {leitura.relatorio.linhas.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-sm text-text-muted">
              {t("Nenhum negócio novo, agendamento, venda ou custo no período.")}
            </p>
          ) : (
            <div tabIndex={0} className="overflow-x-auto rounded-lg border border-border focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden">
              <table className="w-full min-w-[56rem] text-sm">
                <thead className="bg-surface-elevated text-left text-xs text-text-muted">
                  <tr>
                    <th className="p-3 font-medium">{rotuloDoNivel[nivel]}</th>
                    <th className="p-3 text-right font-medium">{t("Negócios novos")}</th>
                    <th className="p-3 text-right font-medium">{t("Agendamentos")}</th>
                    <th className="p-3 text-right font-medium">{t("Vendas")}</th>
                    <th className="p-3 text-right font-medium">{t("Valor")}</th>
                    <th className="p-3 text-right font-medium">{t("Custo")}</th>
                    <th className="p-3 text-right font-medium">{t("Custo por negócio")}</th>
                    <th className="p-3 text-right font-medium">{t("Custo por venda")}</th>
                    <th className="p-3 text-right font-medium">{t("Retorno")}</th>
                  </tr>
                </thead>
                <tbody>
                  {leitura.relatorio.linhas.map((l) => (
                    <tr key={l.chave} className="border-t border-border">
                      <td className="p-3">
                        <span className="font-medium text-text">{nomeDaLinha(l)}</span>
                        <span className="block text-xs text-text-muted">
                          {[l.plataforma ? nomeDaPlataforma[l.plataforma] : null, nivel !== "origem" ? l.campanha : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </td>
                      <td className="p-3 text-right tabular-nums">{l.leads}</td>
                      <td className="p-3 text-right tabular-nums">{l.agendamentos}</td>
                      <td className="p-3 text-right tabular-nums">{l.vendas}</td>
                      <td className="p-3 text-right tabular-nums">{reais(l.valorCentavos)}</td>
                      <td className="p-3 text-right tabular-nums">{reais(l.custoCentavos)}</td>
                      <td className="p-3 text-right tabular-nums">{reais(l.custoPorLeadCentavos)}</td>
                      <td className="p-3 text-right tabular-nums">{reais(l.custoPorVendaCentavos)}</td>
                      <td className="p-3 text-right tabular-nums">{vezes(l.retorno)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-text-muted">
            {t(
              "Custo só aparece por campanha e por origem: é o nível em que a Meta e o Google informam o gasto. TikTok ainda não tem leitura de custo.",
            )}
          </p>
        </>
      )}
    </div>
  );
}
