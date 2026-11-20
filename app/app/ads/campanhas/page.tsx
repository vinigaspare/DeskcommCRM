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
import Link from "next/link";
import { redirect } from "next/navigation";

import { SeletorCompacto } from "@/components/analise/SeletorCompacto";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Card } from "@/components/ui/card";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { ArrowRight, ChartLineUp, CurrencyDollar, ShoppingCart, Users } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { FileiraDeAnuncios } from "../_fileira";
import { SemResultadoNoPeriodo } from "../_vazios";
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
  const modelo: Modelo = (MODELOS as readonly string[]).includes(p.modelo ?? "")
    ? (p.modelo as Modelo)
    : "ultimo";
  const nivel: Nivel = (NIVEIS as readonly string[]).includes(p.nivel ?? "")
    ? (p.nivel as Nivel)
    : "campanha";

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
  const dinheiro = new Intl.NumberFormat(tagDeIdioma(idioma), {
    style: "currency",
    currency: moeda,
  });
  const reais = (c: number | null) => (c === null ? "—" : dinheiro.format(c / 100));
  const vezes = (r: number | null) =>
    r === null ? "—" : `${r.toLocaleString(tagDeIdioma(idioma))}×`;

  const rotuloDoPeriodo = (d: number) =>
    d === 7 ? t("7 dias") : d === 30 ? t("30 dias") : t("90 dias");
  const link = (mudar: Record<string, string>) => {
    const q = new URLSearchParams({ dias: String(dias), modelo, nivel, ...mudar });
    return `?${q.toString()}`;
  };
  const semCusto = (leitura?.avisos ?? [])
    .map((a) =>
      a.motivo === "sem_conta"
        ? t("Meta: escolha a conta de anúncios padrão em Configurações para ver o custo.")
        : a.motivo === "falha"
          ? `${nomeDaPlataforma[a.plataforma]}: ${t("não deu para ler o custo agora.")}`
          : null,
    )
    .filter((x): x is string => Boolean(x));
  // Nenhuma das duas conectada: o custo some sem explicação se a tela não disser.
  // O aviso leva a saída junto ("Conectar"), em vez de só constatar.
  const nenhumaConectada =
    (leitura?.avisos ?? []).filter((a) => a.motivo === "sem_conexao").length === 2;

  const linhas = leitura?.relatorio.linhas ?? [];
  const totais = leitura?.relatorio.totais;
  /** A linha cinza embaixo do nome: a plataforma e, em conjunto e anúncio, a campanha. */
  const apoioDaLinha = (l: LinhaDoRelatorio) =>
    [l.plataforma ? nomeDaPlataforma[l.plataforma] : null, nivel !== "origem" ? l.campanha : null]
      .filter(Boolean)
      .join(" · ");

  return (
    // Base E: o título "Resultados" e as abas são da casca, que também dá o
    // respiro em volta. Aqui ficam a fileira das telas irmãs, os filtros em
    // pílulas (links, para o endereço poder ser mandado a alguém) e o relatório.
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-4">
      <h2 className="sr-only">{t("Resultado por campanha")}</h2>

      {/* O período mora no cabeçalho da casca, como no desenho: controle
          segmentado no computador e um seletor só no celular. "Ver por" e
          "Contar pelo" viram seletores na mesma linha da fileira. Antes eram
          quatro trilhos empilhados (cinco no celular) antes do primeiro número. */}
      <NoCabecalho>
        <nav aria-label={t("Período")} className={cn(trilhoSegmentado, "shrink-0 max-lg:hidden")}>
          {PERIODOS.map((d) => (
            <a
              key={d}
              href={link({ dias: String(d) })}
              aria-current={d === dias ? "page" : undefined}
              className={opcaoSegmentada(d === dias)}
            >
              {rotuloDoPeriodo(d)}
            </a>
          ))}
        </nav>
        <div className="lg:hidden">
          <SeletorCompacto
            rotulo={t("Período")}
            valor={String(dias)}
            opcoes={PERIODOS.map((d) => ({
              id: String(d),
              rotulo: rotuloDoPeriodo(d),
              href: link({ dias: String(d) }),
            }))}
          />
        </div>
      </NoCabecalho>

      <div className="flex min-w-0 flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
        <FileiraDeAnuncios atual="campanhas" t={t} />
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SeletorCompacto
            rotulo={t("Ver por")}
            prefixo={t("Ver por")}
            valor={nivel}
            opcoes={NIVEIS.map((n) => ({
              id: n,
              rotulo: rotuloDoNivel[n],
              href: link({ nivel: n }),
            }))}
          />
          <SeletorCompacto
            rotulo={t("Contar pelo")}
            valor={modelo}
            opcoes={MODELOS.map((m) => ({
              id: m,
              rotulo: rotuloDoModelo[m],
              href: link({ modelo: m }),
            }))}
          />
        </div>
      </div>

      {!leitura || !totais ? (
        <Card role="alert" className="bg-error-bg p-4 text-sm text-error-fg">
          {t("Não foi possível montar o relatório agora. Atualize a página para tentar novamente.")}
        </Card>
      ) : (
        <>
          {/* Baixar planilha mora no cabeçalho da casca; no celular, só o ícone. */}
          <ExportarPlanilha
            relatorio={leitura.relatorio}
            arquivo={`resultado-por-${nivel}-${dias}-dias.csv`}
          />

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <CartaoDeNumero
              rotulo={t("Negócios novos")}
              icone={Users}
              valor={String(totais.leads)}
            />
            <CartaoDeNumero
              rotulo={t("Vendas")}
              icone={ShoppingCart}
              valor={String(totais.vendas)}
            />
            <CartaoDeNumero
              rotulo={t("Custo por negócio")}
              icone={CurrencyDollar}
              valor={reais(totais.custoPorLeadCentavos)}
            />
            <CartaoDeNumero
              rotulo={t("Retorno")}
              icone={ChartLineUp}
              valor={vezes(totais.retorno)}
            />
          </div>

          {semCusto.length > 0 ||
          nenhumaConectada ||
          leitura.relatorio.moedasMisturadas ||
          leitura.cortado ? (
            <ul className="flex flex-col gap-1 rounded-xl bg-warning-bg p-4 text-sm text-warning-fg">
              {semCusto.map((s) => (
                <li key={s}>{s}</li>
              ))}
              {nenhumaConectada ? (
                <li>
                  {t(
                    "A leitura de anúncios da Meta e do Google não está conectada, então o custo fica em branco.",
                  )}{" "}
                  <Link href="/app/ads/meta" className="font-medium underline underline-offset-2">
                    {t("Conectar")}
                  </Link>
                </li>
              ) : null}
              {leitura.relatorio.moedasMisturadas ? (
                <li>{t("Há vendas em mais de uma moeda: o retorno não é calculado.")}</li>
              ) : null}
              {leitura.cortado ? (
                <li>
                  {t(
                    "O período tem muitos registros e foi cortado em 5.000. Escolha um período menor.",
                  )}
                </li>
              ) : null}
            </ul>
          ) : null}

          {/* Sem `px-1`: o título e a nota de rodapé alinham na borda dos cartões. */}
          <h3 className="ds-titulo-de-cartao text-foreground">
            {rotuloDoNivel[nivel]} · {rotuloDoModelo[modelo]}
          </h3>

          {linhas.length === 0 ? (
            <SemResultadoNoPeriodo />
          ) : (
            <>
              {/*
                Abaixo de `xl`: um cartão por linha, com o caminho de quem chegou
                até a venda (negócio novo, agendamento, venda). A tabela de nove
                colunas não cabe nessas larguras sem rolar para o lado.
              */}
              <ul className="grid gap-3 md:grid-cols-2 xl:hidden">
                {linhas.map((l) => (
                  <li key={l.chave}>
                    <Card className="flex h-full flex-col gap-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold break-words text-foreground">
                            {nomeDaLinha(l)}
                          </p>
                          {apoioDaLinha(l) ? (
                            <p className="text-[13px] break-words text-muted-foreground">
                              {apoioDaLinha(l)}
                            </p>
                          ) : null}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-xs text-muted-foreground">{t("Custo")}</p>
                          <p className="font-semibold whitespace-nowrap text-foreground tabular-nums">
                            {reais(l.custoCentavos)}
                          </p>
                        </div>
                      </div>
                      <ol
                        aria-label={t("Caminho até a venda")}
                        className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-1 rounded-lg bg-surface-elevated px-2 py-2.5 text-center"
                      >
                        <li>
                          <span className="ds-numero-medio block text-foreground tabular-nums">
                            {l.leads}
                          </span>
                          <span className="block text-xs leading-tight text-muted-foreground">
                            {t("Negócios novos")}
                          </span>
                        </li>
                        <li aria-hidden>
                          <ArrowRight size={16} className="text-muted-foreground" />
                        </li>
                        <li>
                          <span className="ds-numero-medio block text-foreground tabular-nums">
                            {l.agendamentos}
                          </span>
                          <span className="block text-xs leading-tight text-muted-foreground">
                            {t("Agendamentos")}
                          </span>
                        </li>
                        <li aria-hidden>
                          <ArrowRight size={16} className="text-muted-foreground" />
                        </li>
                        <li>
                          <span className="ds-numero-medio block text-foreground tabular-nums">
                            {l.vendas}
                          </span>
                          <span className="block text-xs leading-tight text-muted-foreground">
                            {t("Vendas")}
                          </span>
                        </li>
                      </ol>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                        {(
                          [
                            [t("Valor"), reais(l.valorCentavos)],
                            [t("Retorno"), vezes(l.retorno)],
                            [t("Custo por negócio"), reais(l.custoPorLeadCentavos)],
                            [t("Custo por venda"), reais(l.custoPorVendaCentavos)],
                          ] as const
                        ).map(([rotulo, valor]) => (
                          <div key={rotulo} className="min-w-0">
                            <dt className="text-xs text-muted-foreground">{rotulo}</dt>
                            <dd className="whitespace-nowrap text-foreground tabular-nums">
                              {valor}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </Card>
                  </li>
                ))}
              </ul>

              {/* De `xl` para cima: a tabela da fundação, com a linha de total que o relatório já traz. */}
              {/* Sem `p-2`: a linha cinza do Total vai de borda a borda do cartão, e a
                  primeira e a última coluna ganham 20px de respiro. */}
              <Card className="hidden overflow-hidden p-0 xl:block [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_th:first-child]:pl-5 [&_th:last-child]:pr-5">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{rotuloDoNivel[nivel]}</TableHead>
                      <TableHead numerico>{t("Negócios novos")}</TableHead>
                      <TableHead numerico>{t("Agendamentos")}</TableHead>
                      <TableHead numerico>{t("Vendas")}</TableHead>
                      <TableHead numerico>{t("Valor")}</TableHead>
                      <TableHead numerico>{t("Custo")}</TableHead>
                      <TableHead numerico>{t("Custo por negócio")}</TableHead>
                      <TableHead numerico>{t("Custo por venda")}</TableHead>
                      <TableHead numerico>{t("Retorno")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {linhas.map((l) => (
                      <TableRow key={l.chave}>
                        <TableCell className="max-w-72">
                          <span className="block font-medium break-words text-foreground">
                            {nomeDaLinha(l)}
                          </span>
                          <span className="block text-xs break-words text-muted-foreground">
                            {apoioDaLinha(l)}
                          </span>
                        </TableCell>
                        <TableCell numerico>{l.leads}</TableCell>
                        <TableCell numerico>{l.agendamentos}</TableCell>
                        <TableCell numerico>{l.vendas}</TableCell>
                        <TableCell numerico className="whitespace-nowrap">
                          {reais(l.valorCentavos)}
                        </TableCell>
                        <TableCell numerico className="whitespace-nowrap">
                          {reais(l.custoCentavos)}
                        </TableCell>
                        <TableCell numerico className="whitespace-nowrap">
                          {reais(l.custoPorLeadCentavos)}
                        </TableCell>
                        <TableCell numerico className="whitespace-nowrap">
                          {reais(l.custoPorVendaCentavos)}
                        </TableCell>
                        <TableCell numerico>{vezes(l.retorno)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell className="font-semibold">{t("Total")}</TableCell>
                      <TableCell numerico>{totais.leads}</TableCell>
                      <TableCell numerico>{totais.agendamentos}</TableCell>
                      <TableCell numerico>{totais.vendas}</TableCell>
                      <TableCell numerico className="whitespace-nowrap">
                        {reais(totais.valorCentavos)}
                      </TableCell>
                      <TableCell numerico className="whitespace-nowrap">
                        {reais(totais.custoCentavos)}
                      </TableCell>
                      <TableCell numerico className="whitespace-nowrap">
                        {reais(totais.custoPorLeadCentavos)}
                      </TableCell>
                      <TableCell numerico className="whitespace-nowrap">
                        {reais(totais.custoPorVendaCentavos)}
                      </TableCell>
                      <TableCell numerico>{vezes(totais.retorno)}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </Card>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            {t(
              "Custo só aparece por campanha e por origem: é o nível em que a Meta e o Google informam o gasto. TikTok ainda não tem leitura de custo.",
            )}
          </p>
        </>
      )}
    </div>
  );
}
