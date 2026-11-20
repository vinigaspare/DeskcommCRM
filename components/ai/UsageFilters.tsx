"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CaretDown } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { useT } from "@/hooks/i18n/useT";
import { PONTO_POR_ID } from "@/lib/ai/pontos/registro";

export interface UsageFiltersAgent {
  id: string;
  name: string;
}

interface Props {
  agents: UsageFiltersAgent[];
  /** Os `llm_calls.purpose` que aparecem no período — a lista vem do banco, nunca fixa. */
  kinds: string[];
  initial: {
    agent_id?: string;
    invocation_kind?: string;
    from?: string;
    to?: string;
  };
}

const ALL_AGENTS = "all";
const DEBOUNCE_MS = 300;

export function UsageFilters({ agents, kinds, initial }: Props) {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [agentId, setAgentId] = useState<string>(initial.agent_id ?? ALL_AGENTS);
  const [kind, setKind] = useState<string>(initial.invocation_kind ?? "all");
  const [from, setFrom] = useState<string>(initial.from ?? "");
  const [to, setTo] = useState<string>(initial.to ?? "");

  // A lista era fixa e quase toda de nomes que `llm_calls.purpose` não tem
  // (`sentiment_check`, `embed_chunk`...): escolher um desses devolvia zero. O escolhido entra
  // mesmo fora do período, senão o gatilho fica em branco e esconde o filtro ativo.
  const kindOptions = [...new Set(kind === "all" ? kinds : [...kinds, kind])]
    .map((value) => {
      const ponto = PONTO_POR_ID.get(value);
      return { value, label: ponto ? t(ponto.rotulo) : value };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "pt"));

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstRunRef = useRef(true);

  useEffect(() => {
    if (firstRunRef.current) {
      firstRunRef.current = false;
      return;
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const sp = new URLSearchParams(searchParams.toString());
      const setOrDelete = (k: string, v: string | null | undefined) => {
        if (v && v !== "all" && v !== "") sp.set(k, v);
        else sp.delete(k);
      };
      setOrDelete("agent_id", agentId);
      setOrDelete("invocation_kind", kind);
      setOrDelete("from", from);
      setOrDelete("to", to);
      const qs = sp.toString();
      router.replace(qs ? `?${qs}` : "?", { scroll: false });
    }, DEBOUNCE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, kind, from, to]);

  const nomeDoAgente =
    agentId === ALL_AGENTS
      ? t("todos")
      : (agents.find((a) => a.id === agentId)?.name ?? t("todos"));
  const nomeDoTipo =
    kind === "all" ? t("todos") : (kindOptions.find((o) => o.value === kind)?.label ?? kind);
  const dataCurta = (iso: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : iso;
  const periodo =
    from && to
      ? t("{de} a {ate}").replace("{de}", dataCurta(from)).replace("{ate}", dataCurta(to))
      : from
        ? `${t("desde")} ${dataCurta(from)}`
        : to
          ? `${t("até")} ${dataCurta(to)}`
          : // Sem data, a rota de uso lê os últimos 30 dias (`resolveRange`).
            t("últimos 30 dias");

  // Pílulas compactas com o rótulo dentro ("Agente: todos ⌄"), como no
  // desenho: os quatro campos com rótulo em cima tomavam a largura inteira e,
  // no celular, empurravam os números para baixo da barra. As datas moram numa
  // pílula "Período" que abre os dois campos.
  const pilula =
    "h-11 w-auto max-w-full gap-2 rounded-full border-0 bg-surface px-4 text-sm shadow-xs lg:h-9";

  return (
    // No celular uma linha só, que rola para o lado: quebrando, o "Período"
    // ficava sozinho numa segunda linha e empurrava os números para baixo.
    <div className="flex items-center gap-2 max-md:-mx-4 max-md:[scrollbar-width:none] max-md:overflow-x-auto max-md:px-4 md:flex-wrap max-md:[&>*]:shrink-0">
      <Select value={agentId} onValueChange={setAgentId}>
        <SelectTrigger aria-label={t("Agente")} className={pilula}>
          <SelectValue>
            {t("Agente")}: {nomeDoAgente}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_AGENTS}>{t("Todos")}</SelectItem>
          {agents.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={kind} onValueChange={setKind}>
        <SelectTrigger aria-label={t("Tipo de uso")} className={pilula}>
          <SelectValue>
            {t("Tipo de uso")}: {nomeDoTipo}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("Todas")}</SelectItem>
          {kindOptions.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              pilula,
              "inline-flex min-h-11 items-center whitespace-nowrap text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-0",
            )}
          >
            {t("Período")}: {periodo}
            <CaretDown aria-hidden className="size-4 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="grid w-72 gap-3">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="usage-from" className="text-[13px] text-muted-foreground">
              {t("De")}
            </Label>
            <Input
              id="usage-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor="usage-to" className="text-[13px] text-muted-foreground">
              {t("Até")}
            </Label>
            <Input id="usage-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {from || to ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => {
                setFrom("");
                setTo("");
              }}
            >
              {t("Limpar datas")}
            </Button>
          ) : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}
