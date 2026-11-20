"use client";

/**
 * O ÍNDICE "TODOS OS AJUSTES" COMO NO DESENHO APROVADO (revisão visual de 18/11/2026).
 *
 * Substitui `components/nautilus/IndiceDeAjustes.tsx` na tela `/app/settings`:
 * - a seção aberta no cabeçalho (Todos, Conta, Empresa, Canais, Equipe,
 *   Avançado) filtra o índice; "Todos" mostra tudo, com o Avançado fechado;
 * - cada linha tem o ícone branco num quadrado colorido, o nome em negrito e,
 *   à direita, o valor atual quando a tela o conhece (nome, empresa);
 * - "Falta configurar" mostra o que a configuração guiada ainda não marcou,
 *   e o cabeçalho ganha o anel "x de y" ao lado de "Configuração guiada".
 *
 * A explicação de cada tela saiu da linha (o desenho não a tem e ela cortava
 * com reticências), mas continua valendo para a busca.
 */
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { AnelDeProgresso } from "@/components/ui/progresso";
import { useT } from "@/hooks/i18n/useT";
import {
  PALAVRAS_DO_AJUSTE,
  casaComABusca,
  type GrupoDeAjustes,
} from "@/lib/nautilus/indice-de-ajustes";
import { GRUPOS_NOVOS, secaoDoAjuste, type IdDaSecaoDeAjustes } from "@/lib/nautilus/menu-novo";
import { NAV_DESTINATIONS } from "@/lib/navigation/registry";
import { CaretRight, ListChecks, MagnifyingGlass, Warning } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/** A tela que ensina o caminho: vai para o cabeçalho quando a pessoa pode abri-la. */
const GUIADA = "/app/settings/configuracao-guiada";

const POR_HREF = new Map(NAV_DESTINATIONS.map((d) => [d.href, d]));

/** Os nomes curtos que o menu já usa ("API", "Ligações"), para índice e trilha dizerem o mesmo. */
const ROTULOS = GRUPOS_NOVOS.find((g) => g.id === "ajustes")?.rotulos ?? {};

/** Os títulos dos grupos como no desenho: "Conta", não "Sua conta". */
const TITULO_DO_GRUPO: Record<GrupoDeAjustes["id"], string> = {
  conta: "Conta",
  empresa: "Empresa",
  canais: "Canais",
  equipe: "Equipe",
  cobranca: "Cobrança",
  avancado: "Avançado",
};

/**
 * A cor do quadrado de cada tela, como nos Ajustes do iPhone. Só tokens de
 * estado e do destaque; a tela que não está aqui fica no azul do destaque, e o
 * Avançado no neutro.
 */
const COR_DO_ICONE: Readonly<Record<string, string>> = {
  "/app/settings/security": "bg-success",
  "/app/settings/notifications": "bg-error",
  "/app/settings/aplicativo": "bg-info",
  "/app/settings/marca": "bg-info",
  "/app/settings/tenant/financeiro": "bg-warning",
  "/app/settings/recuperacao": "bg-warning",
  "/app/settings/tags": "bg-info",
  "/app/settings/instagram": "bg-error",
  "/app/settings/chat-do-site": "bg-success",
  "/app/settings/atendimento": "bg-warning",
  "/app/settings/billing": "bg-success",
};

function corDoIcone(href: string): string {
  return (
    COR_DO_ICONE[href] ?? (secaoDoAjuste(href) === "avancado" ? "bg-neutral-500" : "bg-accent-500")
  );
}

/** A frase de exemplo da busca só cabe no computador; no celular fica o começo. */
const LARGO = "(min-width: 768px)";
function inscreverNaLargura(avisar: () => void): () => void {
  const consulta = window.matchMedia(LARGO);
  consulta.addEventListener("change", avisar);
  return () => consulta.removeEventListener("change", avisar);
}
const ehLargo = () => window.matchMedia(LARGO).matches;
const noServidor = () => true;

export interface PendenciaDaConfiguracao {
  id: string;
  titulo: string;
  detalhe: string;
  onde: string;
}

export function IndiceDosAjustes({
  grupos,
  secao,
  valores = {},
  progresso,
}: {
  grupos: GrupoDeAjustes[];
  secao: IdDaSecaoDeAjustes;
  /** O valor atual de cada tela, quando o servidor o conhece: href → texto. */
  valores?: Readonly<Record<string, string>>;
  /** A configuração guiada desta empresa; ausente para quem não a abre. */
  progresso?: { feitos: number; total: number; pendentes: PendenciaDaConfiguracao[] } | null;
}) {
  const t = useT();
  const largo = useSyncExternalStore(inscreverNaLargura, ehLargo, noServidor);
  const [busca, setBusca] = useState("");
  const buscando = busca.trim() !== "";

  const visiveis = useMemo(
    () =>
      grupos
        .map((g) => ({
          ...g,
          itens: g.hrefs
            .filter((h) => secao === "todos" || secaoDoAjuste(h) === secao)
            .map((h) => POR_HREF.get(h))
            .filter((d): d is NonNullable<typeof d> => d !== undefined)
            .map((d) => (ROTULOS[d.href] ? { ...d, label: ROTULOS[d.href]! } : d))
            .filter((d) =>
              casaComABusca(busca, t(d.label), t(d.description), PALAVRAS_DO_AJUSTE[d.href] ?? ""),
            ),
        }))
        .filter((g) => g.itens.length > 0),
    [grupos, busca, secao, t],
  );

  const temGuiada = grupos.some((g) => g.hrefs.includes(GUIADA));
  // Numa seção só, nada fica fechado: a pessoa pediu exatamente aquilo.
  const comuns = visiveis.filter((g) => !g.recolhido || secao !== "todos");
  const recolhidos = visiveis.filter((g) => g.recolhido && secao === "todos");
  const pendentes = progresso && secao === "todos" && !buscando ? progresso.pendentes : [];

  const lista = (g: (typeof visiveis)[number]) => (
    <ListaAgrupada>
      {g.itens.map((d) => {
        const Icone = d.icon;
        const valor = valores[d.href];
        return (
          <LinhaDaLista
            key={d.href}
            href={d.href}
            inicio={
              <span
                className={cn(
                  "grid size-9 place-items-center rounded-[10px] text-white",
                  corDoIcone(d.href),
                )}
                aria-hidden
              >
                <Icone size={20} weight="regular" />
              </span>
            }
            titulo={
              <span className="text-[15px] font-bold lg:text-sm lg:font-semibold">
                {t(d.label)}
              </span>
            }
            fim={
              valor ? (
                <span className="max-w-[45vw] truncate text-[15px] md:max-w-64 lg:text-sm lg:text-muted-foreground">
                  {valor}
                </span>
              ) : undefined
            }
          />
        );
      })}
    </ListaAgrupada>
  );

  return (
    <div className="flex flex-col gap-6" data-indice-de-ajustes="" data-secao={secao}>
      {temGuiada ? (
        <NoCabecalho>
          {progresso ? (
            <span className="hidden items-center gap-2 text-[15px] font-semibold text-foreground md:inline-flex lg:text-sm">
              <AnelDeProgresso
                valor={progresso.feitos}
                maximo={progresso.total}
                rotulo={t("{feitos} de {total} prontos")
                  .replace("{feitos}", String(progresso.feitos))
                  .replace("{total}", String(progresso.total))}
                tamanho={30}
                espessura={4}
                tom={progresso.feitos === progresso.total ? "sucesso" : "destaque"}
              />
              <span aria-hidden className="tabular-nums">
                {t("{feitos} de {total}")
                  .replace("{feitos}", String(progresso.feitos))
                  .replace("{total}", String(progresso.total))}
              </span>
            </span>
          ) : null}
          <Button
            asChild
            variant="outline"
            aria-label={t("Configuração guiada")}
            className="max-md:w-11 max-md:px-0"
          >
            <Link href={GUIADA}>
              <ListChecks size={18} aria-hidden />
              <span className="max-md:hidden">{t("Configuração guiada")}</span>
            </Link>
          </Button>
        </NoCabecalho>
      ) : null}
      <div className="relative mx-auto w-full max-w-3xl">
        {/* `z-[1]`: o campo usa `ds-vidro` (backdrop-filter), que abre contexto de
            empilhamento e vem depois no DOM. Sem isto a lupa ficava pintada
            DEBAIXO do vidro e sumia (revisão de 19/11/2026). */}
        <MagnifyingGlass
          size={18}
          className="pointer-events-none absolute top-1/2 left-4 z-[1] -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={
            largo
              ? t("Procurar um ajuste: WhatsApp, senha, equipe, marca…")
              : t("Procurar um ajuste")
          }
          aria-label={t("Procurar nos ajustes")}
          className="ds-vidro h-12 w-full rounded-full pr-4 pl-11 text-base text-foreground [--vidro-sombra:var(--shadow-xs)] placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden md:h-11 lg:h-10 lg:text-sm"
        />
      </div>

      {pendentes.length > 0 ? (
        <section
          className="rounded-xl bg-surface p-4 shadow-sm sm:p-5"
          aria-labelledby="falta-configurar"
          data-falta-configurar=""
        >
          <h2
            id="falta-configurar"
            className="flex items-center gap-2 text-[15px] font-bold text-foreground lg:text-sm"
          >
            <span
              className="grid size-7 place-items-center rounded-md bg-warning-bg text-warning-fg"
              aria-hidden
            >
              <Warning size={16} />
            </span>
            {t("Falta configurar")}
            <Badge variant="warning" className="tabular-nums">
              {progresso!.total - progresso!.feitos}
            </Badge>
          </h2>
          {/* Uma pendência só ocupa a linha inteira (lote 5, visto na conta da
              Alfa): em meia coluna, o "Abrir" ficava solto no meio do cartão. */}
          <ul
            className={cn(
              "mt-2 grid",
              pendentes.length > 1 && "md:grid-cols-2 md:divide-x md:divide-border",
            )}
          >
            {pendentes.map((p) => (
              <li
                key={p.id}
                className="flex min-w-0 items-center gap-3 border-t border-border py-3 first:border-t-0 md:border-t-0 md:px-5 md:first:pl-0 md:last:pr-0"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                    {t(p.titulo)}
                  </span>
                  <span className="block text-[13px] leading-snug text-muted-foreground">
                    {t(p.detalhe)}
                  </span>
                </span>
                <Button asChild variant="outline" size="sm" className="shrink-0 text-accent-700">
                  <Link href={p.onde}>{t("Abrir")}</Link>
                </Button>
              </li>
            ))}
          </ul>
          {/* O selo conta TODAS as pendências e a lista mostra só as primeiras;
              sem este link "Falta configurar 5" ao lado de dois itens lia como
              conta errada (revisão de 19/11/2026). */}
          {progresso!.total - progresso!.feitos > pendentes.length ? (
            <div className="mt-1 border-t border-border pt-3 md:mt-2">
              <Link
                href={GUIADA}
                className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent-700 hover:underline lg:min-h-0"
              >
                {t("Ver as {n} pendências").replace(
                  "{n}",
                  String(progresso!.total - progresso!.feitos),
                )}
                <CaretRight size={12} aria-hidden />
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      {visiveis.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Nenhum ajuste com esse nome.")}</p>
      ) : (
        <>
          {/* Duas colunas que enchem de cima para baixo: grupo curto não deixa buraco ao lado de grupo comprido. */}
          <div className="gap-x-6 lg:columns-2">
            {comuns.map((g) => (
              <section
                key={g.id}
                className="mb-6 break-inside-avoid space-y-2"
                data-grupo-de-ajustes={g.id}
              >
                <h2 className="px-1 text-[15px] font-semibold text-muted-foreground lg:text-[13px]">
                  {t(TITULO_DO_GRUPO[g.id])}
                </h2>
                {lista(g)}
              </section>
            ))}
          </div>
          {recolhidos.map((g) => (
            <details
              key={g.id}
              className="group space-y-2"
              open={buscando || undefined}
              data-grupo-de-ajustes={g.id}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-1 text-[15px] font-semibold text-muted-foreground lg:min-h-9 lg:text-[13px]">
                <CaretRight
                  size={12}
                  className="transition-transform group-open:rotate-90"
                  aria-hidden
                />
                {t(TITULO_DO_GRUPO[g.id])}
              </summary>
              <div className="lg:max-w-[calc(50%-0.75rem)]">{lista(g)}</div>
            </details>
          ))}
        </>
      )}
    </div>
  );
}
