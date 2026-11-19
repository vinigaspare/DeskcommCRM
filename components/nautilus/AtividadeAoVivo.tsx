"use client";

/**
 * NAUTILUS, base E: "ATIVIDADE AO VIVO", no Início.
 *
 * O que a equipe e a IA fizeram nas últimas 24 horas, o mais recente primeiro.
 * Lê o mesmo relatório da tela Atividades (`/api/v1/reports/activities`) e
 * consulta de novo a cada minuto: é isso que faz o "ao vivo" ser verdade sem
 * abrir uma conexão a mais.
 *
 * O brilho marca o que foi feito pela IA; as pessoas, o que foi feito pela equipe;
 * a engrenagem, o que o sistema fez sozinho. Ícone, nunca só cor.
 */
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import type { RelatorioComJanela } from "@/hooks/reports/useActivityReport";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { Gear, Sparkle, UsersThree } from "@/lib/ui/icons";

/** Quantas linhas o cartão mostra. A lista inteira está em Resultados › Atividades. */
export const LINHAS_DE_ATIVIDADE = 5;

function haQuanto(iso: string, agora: number, t: (s: string) => string): string {
  const min = Math.max(1, Math.round((agora - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h` : `${Math.round(h / 24)} ${t("dias")}`;
}

export function AtividadeAoVivo() {
  const t = useT();
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { data, isLoading, isError, dataUpdatedAt } = useQuery({
    queryKey: ["reports", "activities", 1, fuso],
    queryFn: async () =>
      apiClient.get<{ data: RelatorioComJanela }>(
        `/api/v1/reports/activities?days=1&tz=${encodeURIComponent(fuso)}`,
      ),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const linhas = (data?.data.atividades ?? []).slice(0, LINHAS_DE_ATIVIDADE);

  return (
    <section
      aria-labelledby="atividade-ao-vivo"
      className="min-w-0 rounded-xl bg-surface p-4 shadow-sm sm:p-5"
      data-atividade-ao-vivo=""
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="atividade-ao-vivo" className="ds-titulo-de-cartao text-foreground">
          {t("Atividade ao vivo")}
        </h2>
        <Link
          href="/app/activities"
          // No celular o alvo tem 44px de altura sem crescer o cabeçalho.
          className="shrink-0 text-[13px] font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:-my-3 max-md:inline-flex max-md:min-h-11 max-md:items-center"
        >
          {t("Ver tudo")}
        </Link>
      </div>
      {isLoading ? (
        <ul aria-busy className="mt-3 space-y-3">
          {[0, 1, 2].map((i) => (
            <li key={i} className="ds-esqueleto h-5 rounded-full" />
          ))}
        </ul>
      ) : isError ? (
        <p className="mt-3 text-[15px] text-muted-foreground lg:text-sm">
          {t("Não foi possível carregar agora.")}
        </p>
      ) : linhas.length === 0 ? (
        <p className="mt-3 text-[15px] text-muted-foreground lg:text-sm">
          {t("Nada registrado nas últimas 24 horas.")}
        </p>
      ) : (
        <ul className="mt-2">
          {linhas.map((a) => {
            const daIa = a.atorForma === "ring";
            // Três autores, três ícones: a IA, gente da equipe e o próprio sistema (regra, relógio).
            const Icone = daIa ? Sparkle : a.atorForma === "dashed" ? Gear : UsersThree;
            // O que o sistema fez sozinho já leva a engrenagem: o prefixo
            // "Sistema:" repetia o ícone em toda linha (base E).
            const doSistema = a.atorForma === "dashed";
            const texto = (
              <>
                {doSistema ? null : (
                  <>
                    <span className="font-medium">{a.atorNome}</span>
                    {": "}
                  </>
                )}
                {t(a.rotulo)}
                {a.negocioTitulo
                  ? ` · ${a.negocioTitulo}`
                  : a.contatoNome
                    ? ` · ${a.contatoNome}`
                    : ""}
              </>
            );
            return (
              <li
                key={a.id}
                className="flex min-h-11 items-center gap-3 border-b border-border py-1.5 text-[15px] last:border-b-0 max-md:py-0 lg:min-h-9 lg:text-sm"
              >
                <Icone
                  size={18}
                  aria-hidden
                  className={daIa ? "shrink-0 text-accent-500" : "shrink-0 text-muted-foreground"}
                />
                {a.negocioId ? (
                  <Link
                    href={`/app/leads/${a.negocioId}`}
                    // No celular a linha quebra em duas em vez de cortar: o corte
                    // caía no nome do negócio, o único pedaço que diferencia uma
                    // linha da outra. O respiro vertical faz do link o alvo inteiro.
                    className="min-w-0 flex-1 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:line-clamp-2 max-md:py-[11px] md:truncate"
                  >
                    {texto}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 max-md:line-clamp-2 max-md:py-[11px] md:truncate">
                    {texto}
                  </span>
                )}
                <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                  {haQuanto(a.quando, dataUpdatedAt, t)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
