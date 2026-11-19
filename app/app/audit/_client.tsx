"use client";

/**
 * O Histórico de ações (base E): os filtros que a rota já aceita numa fileira,
 * a lista agrupada por dia (quem fez, o selo da ação, o recurso e o detalhe) e
 * "Carregar mais" no fim. "Exportar CSV" vai para o cabeçalho da casca.
 *
 * A rota devolve o IDENTIFICADOR de quem fez, não o nome: por isso a linha diz
 * o tipo de quem fez (pessoa da equipe, integração, suporte, sistema) e mostra
 * o começo do identificador, em vez de inventar um nome.
 */
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/empty";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ListaAgrupada } from "@/components/ui/lista-agrupada";
import { useAuditQuery, type AuditEntry, type AuditFilters } from "@/hooks/audit/useAuditQuery";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import {
  ClockCounterClockwise,
  DownloadSimple,
  Gear,
  Key,
  ShieldCheck,
  UserCircle,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/**
 * O detalhe da ação em "chave: valor", separado por ponto, no lugar do JSON cru
 * com chaves e aspas. Sem detalhe (nulo ou `{}`) não há linha nenhuma.
 */
function detalheLegivel(v: unknown, max = 120): string | null {
  if (v == null) return null;
  let s: string;
  if (typeof v === "object" && !Array.isArray(v)) {
    const pares = Object.entries(v as Record<string, unknown>).filter(
      ([, x]) => x !== null && x !== undefined && x !== "",
    );
    if (pares.length === 0) return null;
    s = pares
      .map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : String(x)}`)
      .join(" · ");
  } else {
    s = typeof v === "string" ? v : JSON.stringify(v);
  }
  if (!s) return null;
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/** A chave do dia no fuso de quem olha: é ela que separa os grupos da lista. */
function chaveDoDia(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function diaLegivel(iso: string, idioma: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(idioma, {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function horaLegivel(iso: string, idioma: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString(idioma, { hour12: false });
}

/** A lista vem do mais recente para o mais antigo: agrupa na ordem em que chega. */
export function agruparPorDia(linhas: AuditEntry[]): Array<{ chave: string; itens: AuditEntry[] }> {
  const grupos: Array<{ chave: string; itens: AuditEntry[] }> = [];
  for (const r of linhas) {
    const chave = chaveDoDia(r.created_at);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.chave === chave) ultimo.itens.push(r);
    else grupos.push({ chave, itens: [r] });
  }
  return grupos;
}

type TipoDeQuem = "suporte" | "pessoa" | "integracao" | "sistema";

/** A mesma ordem de sempre: suporte, pessoa, chave de integração, sistema. */
export function quemFez(r: AuditEntry): { tipo: TipoDeQuem; codigo: string | null } {
  if (r.acting_as_platform_admin) return { tipo: "suporte", codigo: "platform_admin" };
  if (r.actor_user_id) return { tipo: "pessoa", codigo: r.actor_user_id.slice(0, 8) };
  if (r.actor_api_token_id)
    return { tipo: "integracao", codigo: `token:${r.actor_api_token_id.slice(0, 8)}` };
  return { tipo: "sistema", codigo: "system" };
}

const ROTULO_DE_QUEM = {
  suporte: "Suporte da plataforma",
  pessoa: "Pessoa da equipe",
  integracao: "Integração",
  sistema: "Sistema",
} as const;
const ICONE_DE_QUEM = {
  suporte: ShieldCheck,
  pessoa: UserCircle,
  integracao: Key,
  sistema: Gear,
} as const;

function LinhaDoHistorico({ r }: { r: AuditEntry }) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const quem = quemFez(r);
  const Icone = ICONE_DE_QUEM[quem.tipo];
  const hora = horaLegivel(r.created_at, tagDoIdioma);
  const detalhe = detalheLegivel(r.metadata);
  // O identificador do pedido não aparece na linha (era "req:272c0d88" em fonte
  // de código); fica no `title` da linha e na planilha exportada.
  return (
    <li
      className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0"
      title={r.request_id ? `Request ID ${r.request_id}` : undefined}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full",
          quem.tipo === "pessoa"
            ? "bg-accent-soft text-accent-700"
            : "bg-surface-elevated text-muted-foreground",
        )}
      >
        <Icone size={20} aria-hidden />
      </span>
      <div className="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] md:gap-4">
        <div className="min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
              {t(ROTULO_DE_QUEM[quem.tipo])}
            </p>
            {/* No celular a hora sobe para a linha de quem fez: a coluna da
                direita tiraria largura do código da ação. */}
            <time
              dateTime={r.created_at}
              className="shrink-0 text-[13px] text-muted-foreground tabular-nums md:hidden"
            >
              {hora}
            </time>
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{quem.codigo}</p>
        </div>
        <div className="min-w-0 max-md:mt-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {/* O selo da ação: o código que a rota gravou, sem tradução. */}
            <Badge
              variant="neutral"
              className="block max-w-full truncate font-mono whitespace-nowrap"
            >
              {r.action}
            </Badge>
            <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
              {r.resource_type ?? "—"}
              {r.resource_id ? `:${r.resource_id.slice(0, 8)}` : ""}
            </span>
          </div>
          {detalhe ? (
            <p className="mt-1 text-[13px] leading-snug text-muted-foreground max-md:wrap-anywhere md:truncate">
              {detalhe}
            </p>
          ) : null}
        </div>
      </div>
      <time
        dateTime={r.created_at}
        className="shrink-0 pt-0.5 text-[13px] text-muted-foreground tabular-nums max-md:hidden"
      >
        {hora}
      </time>
    </li>
  );
}

export function AuditClient() {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const [actionInput, setActionInput] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const filters = useMemo<AuditFilters>(
    () => ({
      action: actionInput || undefined,
      resource_type: resourceType || undefined,
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
    }),
    [actionInput, resourceType, from, to],
  );

  const q = useAuditQuery(filters);
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.data) ?? [], [q.data]);
  const grupos = useMemo(() => agruparPorDia(rows), [rows]);

  function handleExport() {
    const qs = new URLSearchParams();
    if (filters.action) qs.set("action", filters.action);
    if (filters.resource_type) qs.set("resource_type", filters.resource_type);
    if (filters.from) qs.set("from", filters.from);
    if (filters.to) qs.set("to", filters.to);
    window.location.href = `/api/v1/audit/export?${qs.toString()}`;
  }

  return (
    <div className="flex flex-col gap-4">
      <NoCabecalho>
        <Button variant="outline" className="max-md:w-11 max-md:px-0" onClick={handleExport}>
          <DownloadSimple aria-hidden /> <span className="max-md:sr-only">{t("Exportar CSV")}</span>
        </Button>
      </NoCabecalho>

      <div
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
        role="group"
        aria-label={t("Filtros do histórico")}
      >
        <div className="col-span-2 space-y-1 md:col-span-1">
          <label htmlFor="audit-acao" className="block text-xs text-muted-foreground">
            {t("Ação contém")}
          </label>
          <Input
            id="audit-acao"
            className="rounded-full"
            value={actionInput}
            onChange={(e) => setActionInput(e.target.value)}
            placeholder="ex: lead.created"
          />
        </div>
        <div className="col-span-2 space-y-1 md:col-span-1">
          <label htmlFor="audit-recurso" className="block text-xs text-muted-foreground">
            {t("Tipo de recurso")}
          </label>
          <Input
            id="audit-recurso"
            className="rounded-full"
            value={resourceType}
            onChange={(e) => setResourceType(e.target.value)}
            placeholder="ex: contact"
          />
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="audit-de" className="block text-xs text-muted-foreground">
            {t("De")}
          </label>
          <Input
            id="audit-de"
            className="min-w-0 rounded-full"
            type="datetime-local"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="audit-ate" className="block text-xs text-muted-foreground">
            {t("Até")}
          </label>
          <Input
            id="audit-ate"
            className="min-w-0 rounded-full"
            type="datetime-local"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </div>

      {q.isLoading ? (
        <ListaAgrupada carregando linhasNoEsqueleto={8} data-testid="historico-carregando" />
      ) : q.isError ? (
        <Card
          className="flex flex-col items-start gap-3 p-5"
          role="alert"
          data-testid="historico-erro"
        >
          <p className="text-sm text-destructive">{t("Não foi possível carregar o histórico.")}</p>
          <Button type="button" variant="outline" onClick={() => void q.refetch()}>
            {t("Tentar de novo")}
          </Button>
        </Card>
      ) : rows.length === 0 ? (
        <Card data-testid="historico-vazio">
          <EmptyState
            icon={ClockCounterClockwise}
            headline={t("Nenhum log no período.")}
            subcopy={t("Mude os filtros ou as datas para ver outras ações.")}
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4" data-testid="lista-do-historico">
          {grupos.map((grupo) => (
            <section key={grupo.chave} className="flex flex-col gap-2">
              <h3 className="px-1 text-[13px] font-semibold text-muted-foreground first-letter:uppercase">
                {diaLegivel(grupo.itens[0]!.created_at, tagDoIdioma)}
              </h3>
              <ListaAgrupada>
                {grupo.itens.map((r) => (
                  <LinhaDoHistorico key={r.id} r={r} />
                ))}
              </ListaAgrupada>
            </section>
          ))}
        </div>
      )}

      {q.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            onClick={() => q.fetchNextPage()}
            disabled={q.isFetchingNextPage}
          >
            {q.isFetchingNextPage ? t("Carregando…") : t("Carregar mais")}
          </Button>
        </div>
      )}
    </div>
  );
}
