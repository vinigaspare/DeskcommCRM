"use client";

import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

import { fundoDaTrilha } from "./paleta";
import type { Pessoa } from "./tipos";

/**
 * A LEGENDA DA GRADE (base E, Etapa 7).
 *
 * O desenho aprovado lista os tipos de horário, um por cor. Nesta tela a cor do
 * bloco é de QUEM ATENDE (a trilha da pessoa), e o compromisso carregado não
 * traz o tipo: a legenda diz o que a grade de fato pinta, e não uma cor por
 * tipo que ela não usa.
 */
export function LegendaDaAgenda({ pessoas, className }: { pessoas: Pessoa[]; className?: string }) {
  const t = useT();
  return (
    <Card data-testid="legenda-da-agenda" className={cn("p-4 sm:p-5", className)}>
      <h3 className="ds-titulo-de-cartao text-foreground">{t("Legenda")}</h3>
      {pessoas.length > 0 && (
        <>
          <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
            {t("A cor do bloco é de quem atende.")}
          </p>
          <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
            {pessoas.map((p) => (
              <li key={p.id} className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                {/* Amostra quadrada com o mesmo fundo do bloco da grade (base E),
                    agora que o bloco não tem mais a faixa lateral. */}
                <span
                  aria-hidden
                  className="h-4 w-4 shrink-0 rounded-[5px]"
                  style={{
                    background: fundoDaTrilha(p.trilha, 22),
                    boxShadow: `inset 0 0 0 1px ${fundoDaTrilha(p.trilha, 40)}`,
                  }}
                />
                <span className="truncate" title={p.nome}>
                  {p.nome}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <ul
        className={cn(
          "space-y-2 text-[13px] leading-snug text-muted-foreground",
          pessoas.length > 0 ? "mt-4 border-t border-border/60 pt-3" : "mt-3",
        )}
      >
        <li className="flex items-start gap-2">
          <span
            aria-hidden
            className="mt-0.5 h-4 w-4 shrink-0 rounded-[5px] border border-dashed border-warning"
          />
          <span>{t("Borda tracejada âmbar: aguardando confirmação")}</span>
        </li>
        <li className="flex items-start gap-2">
          <span
            aria-hidden
            className="mt-0.5 h-4 w-4 shrink-0 rounded-[5px] border border-border/60"
            style={{
              background:
                "repeating-linear-gradient(135deg, var(--color-surface-elevated) 0 3px, var(--color-surface) 3px 6px)",
            }}
          />
          <span>{t("Listrado: ocupado na agenda do Google")}</span>
        </li>
      </ul>
    </Card>
  );
}
