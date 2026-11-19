"use client";
/**
 * A lista de campanhas (PRD §24), em cartão.
 *
 * Mostra o que decide o próximo clique: o nome, por onde sai, em que pé está,
 * para quantas pessoas e quando. No computador ela fica à esquerda da campanha
 * aberta; no celular é a tela inteira, e cada linha leva à campanha.
 *
 * A situação escolhida no filtro viaja na URL (`?situacao=`): abrir uma campanha
 * troca de rota, e sem isso a lista voltaria para "Todas" a cada clique.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { EstadoDaCampanha } from "@/components/campanhas/EstadoDaCampanha";
import { EmptyState } from "@/components/empty";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useCampanhas, type CampanhaDaLista } from "@/hooks/campanhas/useCampanhas";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { STATUS_DA_CAMPANHA, type StatusDaCampanha } from "@/lib/campanhas/tipos";
import { EnvelopeSimple, Megaphone, WhatsappLogo } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export type EstadoDaLista = "carregando" | "erro" | "vazia" | "sem-resultado" | "com-dados";

const ROTULO_DA_SITUACAO: Record<StatusDaCampanha, string> = {
  draft: "Rascunho",
  preparing: "Montando a lista",
  ready: "Pronta para iniciar",
  scheduled: "Agendada",
  running: "Enviando",
  paused: "Pausada",
  completed: "Concluída",
  cancelled: "Cancelada",
  failed: "Falhou",
};

const TODAS = "todas";

function situacaoValida(valor: string | null | undefined): string {
  return valor && (STATUS_DA_CAMPANHA as readonly string[]).includes(valor) ? valor : "";
}

export function ListaLateralDeCampanhas({
  abertaId,
  situacaoInicial,
  onLista,
}: {
  /** A campanha à mostra ao lado: ganha o destaque na lista. */
  abertaId: string | null;
  /** O `?situacao=` da URL. */
  situacaoInicial?: string | null;
  /** Avisa a moldura: qual é a primeira campanha e em que estado a lista está. */
  onLista?: (primeiraId: string | null, estado: EstadoDaLista) => void;
}) {
  const t = useT();
  // A data segue quem está lendo, não o idioma de quem escreveu a tela.
  const idioma = useTagDeIdioma();
  const [status, setStatus] = useState<string>(() => situacaoValida(situacaoInicial));
  const filtros = useMemo(() => ({ status: status || undefined, limit: 30 }), [status]);
  const q = useCampanhas(filtros);
  const campanhas = useMemo(() => q.data?.pages.flatMap((p) => p.data) ?? [], [q.data]);

  const primeiraId = campanhas[0]?.id ?? null;
  const estado: EstadoDaLista = q.isLoading
    ? "carregando"
    : q.isError
      ? "erro"
      : campanhas.length > 0
        ? "com-dados"
        : status
          ? "sem-resultado"
          : "vazia";
  useEffect(() => {
    onLista?.(primeiraId, estado);
  }, [onLista, primeiraId, estado]);

  // Sem campanha nenhuma e sem filtro: o convite ocupa o cartão inteiro, e o
  // filtro (que não teria o que filtrar) não aparece.
  if (estado === "vazia") {
    return (
      <Card className="p-2" data-testid="lista-de-campanhas">
        <EmptyState
          icon={Megaphone}
          headline={t("Nenhuma campanha ainda.")}
          subcopy={t(
            "Uma campanha fala com uma lista de contatos que você escolhe: no WhatsApp, no ritmo do número e nunca em rajada; no e-mail, do domínio da sua empresa.",
          )}
          primary={{ label: t("Nova campanha"), href: "/app/campaigns/new" }}
        />
      </Card>
    );
  }

  return (
    <Card className="p-2 lg:h-full" data-testid="lista-de-campanhas">
      {/* O filtro em pílula cinza sem contorno, como os secundários da base E,
          no lugar do seletor nativo do navegador. "Todas" é o valor vazio da
          URL; o Radix não aceita valor vazio, daí o `TODAS`. */}
      <div className="px-2 pt-1 pb-2">
        <Select value={status || TODAS} onValueChange={(v) => setStatus(v === TODAS ? "" : v)}>
          <SelectTrigger
            id="filtro-status"
            aria-label={t("Situação")}
            className="h-11 w-auto max-w-full gap-2 rounded-full border-0 bg-surface-elevated px-4 text-[15px] lg:h-9 lg:text-sm"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>{t("Todas as situações")}</SelectItem>
            {STATUS_DA_CAMPANHA.map((s) => (
              <SelectItem key={s} value={s}>
                {t(ROTULO_DA_SITUACAO[s])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {estado === "carregando" ? (
        // Cada linha do esqueleto tem a altura de uma campanha da lista.
        <div className="space-y-1" aria-busy>
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[92px] w-full rounded-lg" />
          ))}
        </div>
      ) : estado === "erro" ? (
        <div className="p-4 text-center" role="alert">
          <p className="text-sm text-error-fg">{t("Erro ao carregar as campanhas.")}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => q.refetch()}>
            {t("Tentar novamente")}
          </Button>
        </div>
      ) : estado === "sem-resultado" ? (
        <div className="p-4 text-center">
          <p className="text-sm text-muted-foreground">{t("Nenhuma campanha nesta situação.")}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => setStatus("")}>
            {t("Ver todas")}
          </Button>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border" aria-label={t("Campanhas")}>
            {campanhas.map((c) => {
              const aberta = c.id === abertaId;
              return (
                <li key={c.id}>
                  <Link
                    href={`/app/campaigns/${c.id}${status ? `?situacao=${status}` : ""}`}
                    aria-current={aberta ? "true" : undefined}
                    className={cn(
                      "block rounded-lg p-3 transition-colors duration-fast focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                      aberta ? "bg-accent-soft" : "hover:bg-surface-elevated",
                    )}
                  >
                    <span className="block truncate text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                      {c.name}
                    </span>
                    <span className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                        {c.canal === "email" ? (
                          <EnvelopeSimple size={20} aria-hidden className="shrink-0" />
                        ) : (
                          <WhatsappLogo
                            size={20}
                            weight="fill"
                            aria-hidden
                            className="shrink-0 text-canal-whatsapp"
                          />
                        )}
                        <span className="truncate">
                          {c.canal === "email" ? t("E-mail") : t("WhatsApp")}
                        </span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap">
                        <EstadoDaCampanha status={c.status} />
                      </span>
                    </span>
                    {/* Quebra em vez de cortar: antes a data saía "terminou 27/10/2..." */}
                    <span className="mt-1.5 block text-[13px] leading-snug text-muted-foreground">
                      {c.snapshot_eligible > 0
                        ? `${c.snapshot_eligible} ${t("contatos na lista")}`
                        : t("lista ainda não preparada")}
                      {c.snapshot_excluded > 0 ? ` · ${c.snapshot_excluded} ${t("fora")}` : ""}
                      {" · "}
                      {/* A data e a hora não se separam: "14:34" sozinho na linha de baixo não diz de quê. */}
                      <span className="whitespace-nowrap">{quando(c, t, idioma)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {q.hasNextPage && (
            <div className="flex justify-center p-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => q.fetchNextPage()}
                disabled={q.isFetchingNextPage}
              >
                {q.isFetchingNextPage ? t("Carregando…") : t("Carregar mais")}
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** O lugar da lista enquanto ela ainda não foi montada (mesma altura do que chega). */
export function EsqueletoDaLista() {
  return (
    <Card className="space-y-1 p-2" aria-busy>
      <Skeleton className="h-11 w-40 rounded-full lg:h-9" />
      {[1, 2, 3, 4].map((i) => (
        <Skeleton key={i} className="h-[92px] w-full rounded-lg" />
      ))}
    </Card>
  );
}

/** A data que importa depende do estado: "criada em" numa campanha que já terminou é ruído. */
export function quando(
  c: Pick<
    CampanhaDaLista,
    "status" | "scheduled_at" | "started_at" | "completed_at" | "created_at"
  >,
  t: (s: string) => string,
  idioma: string,
): string {
  // Dia, mês e hora, sem ano: "começou 13/11 09:00", como no desenho. O ano só
  // aparece quando não é o deste ano.
  const fmt = (iso: string) => {
    const d = new Date(iso);
    const outroAno = d.getFullYear() !== new Date().getFullYear();
    return d
      .toLocaleString(idioma, {
        day: "2-digit",
        month: "2-digit",
        ...(outroAno ? { year: "numeric" as const } : {}),
        hour: "2-digit",
        minute: "2-digit",
      })
      .replace(",", "");
  };
  if (c.status === "scheduled" && c.scheduled_at) return `${t("começa")} ${fmt(c.scheduled_at)}`;
  if (c.completed_at) return `${t("terminou")} ${fmt(c.completed_at)}`;
  if (c.started_at) return `${t("começou")} ${fmt(c.started_at)}`;
  return `${t("criada")} ${fmt(c.created_at)}`;
}
