"use client";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/hooks/i18n/useT";
import { MagnifyingGlass } from "@/lib/ui/icons";
import type { AgentStatus } from "./AgentStatusBadge";

export type StatusFilter = AgentStatus | "all";

interface Props {
  status: StatusFilter;
  onStatusChange: (s: StatusFilter) => void;
  query: string;
  onQueryChange: (q: string) => void;
  showArchived: boolean;
  onShowArchivedChange: (v: boolean) => void;
}

/**
 * A barra de filtros da lista (base E): busca em pílula com a lupa dentro, a
 * situação em pílula ao lado e a caixa dos arquivados. O filtro é local, pelo
 * nome, sobre a lista que a tela já recebeu.
 */
export function AgentsListFilters({
  status,
  onStatusChange,
  query,
  onQueryChange,
  showArchived,
  onShowArchivedChange,
}: Props) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
      <div className="relative md:w-80 md:shrink-0">
        <MagnifyingGlass
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-neutral-500"
        />
        <Input
          type="search"
          placeholder={t("Buscar agente")}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="rounded-full pl-10"
          aria-label={t("Buscar agentes")}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Select value={status} onValueChange={(v) => onStatusChange(v as StatusFilter)}>
          <SelectTrigger
            className="h-11 w-auto min-w-[9.5rem] gap-2 rounded-full border-0 bg-surface px-4 text-sm shadow-xs lg:h-9"
            aria-label={t("Filtrar por status")}
          >
            <SelectValue placeholder={t("Status")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Todos")}</SelectItem>
            <SelectItem value="published">{t("Publicado")}</SelectItem>
            <SelectItem value="draft">{t("Rascunho")}</SelectItem>
            <SelectItem value="paused">{t("Pausado")}</SelectItem>
            <SelectItem value="archived">{t("Arquivado")}</SelectItem>
          </SelectContent>
        </Select>
        <label className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground lg:min-h-9">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => onShowArchivedChange(e.target.checked)}
            className="size-4"
          />
          {t("Incluir arquivados")}
        </label>
      </div>
    </div>
  );
}
