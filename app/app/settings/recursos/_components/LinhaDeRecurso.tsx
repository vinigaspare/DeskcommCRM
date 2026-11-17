/**
 * Uma linha do mapa de recursos opcionais, no desenho da base E: nome e selo
 * de estado na primeira linha, o que o recurso faz embaixo, e o "Ajustar" que
 * leva à tela onde a chave mora.
 *
 * Só LEITURA, como a `LinhaDoRecurso` que o Admin continua usando: quem liga é
 * a tela do assunto, nunca esta (doc 80). Por isso o desenho aprovado mostra
 * interruptor e aqui fica o selo.
 */
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import {
  ROTULO_DE_QUEM_DECIDE,
  ROTULO_DO_PADRAO,
  type EstadoDoRecurso,
  type RecursoOpcional,
} from "@/lib/recursos-opcionais/catalogo";

const VARIANTE: Record<EstadoDoRecurso, "success" | "neutral" | "info" | "warning"> = {
  ligado: "success",
  desligado: "neutral",
  varia: "info",
  nao_verificado: "info",
  nao_lido: "warning",
};

export function LinhaDeRecurso({
  recurso,
  estado,
  rotuloDoEstado,
  ajustar,
  idioma,
}: {
  recurso: RecursoOpcional;
  estado: EstadoDoRecurso;
  /** Já traduzido. */
  rotuloDoEstado: string;
  /** `null` = sem botão (não há tela, ou quem vê não pode abri-la). */
  ajustar: string | null;
  idioma: Idioma;
}) {
  return (
    <li
      className="flex flex-col gap-1.5 border-b border-border py-3.5 last:border-b-0"
      data-recurso={recurso.id}
      data-estado={estado}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-[15px] leading-snug font-semibold text-foreground">
          {traduzir(recurso.nome, idioma)}
        </p>
        <Badge variant={VARIANTE[estado]} className="shrink-0 whitespace-nowrap">
          {rotuloDoEstado}
        </Badge>
      </div>
      <p className="text-[13px] leading-snug text-muted-foreground">
        {traduzir(recurso.oQueFaz, idioma)}
      </p>
      {recurso.comoLigar && (
        <p className="text-[13px] leading-snug text-muted-foreground">
          {traduzir(recurso.comoLigar, idioma)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-xs text-muted-foreground">
          {traduzir(ROTULO_DE_QUEM_DECIDE[recurso.quemDecide], idioma)} ·{" "}
          {traduzir(ROTULO_DO_PADRAO[recurso.padrao], idioma)}
        </p>
        {ajustar && (
          <Button asChild size="sm" variant="outline">
            <Link
              href={ajustar}
              aria-label={`${traduzir("Ajustar", idioma)}: ${traduzir(recurso.nome, idioma)}`}
            >
              {traduzir("Ajustar", idioma)}
            </Link>
          </Button>
        )}
      </div>
    </li>
  );
}
