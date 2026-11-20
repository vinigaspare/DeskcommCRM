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
  detalheDoEstado,
  ajustar,
  idioma,
}: {
  recurso: RecursoOpcional;
  estado: EstadoDoRecurso;
  /** Já traduzido. Curto: "Ligado", "Desligado". */
  rotuloDoEstado: string;
  /** Já traduzido. O porquê do selo ("Desligado por quem administra o servidor"), no `title` e para leitor de tela. */
  detalheDoEstado?: string;
  /** `null` = sem botão (não há tela, ou quem vê não pode abri-la). */
  ajustar: string | null;
  idioma: Idioma;
}) {
  // Revisão visual de 18/11/2026: a linha do desenho tem o nome e o selo. O que o
  // recurso faz cabe numa linha (o texto inteiro fica no `title`), e quem decide e
  // o padrão vão para o `title` do nome, em vez de uma terceira linha de 12px.
  const oQueFaz = traduzir(recurso.oQueFaz, idioma);
  const comoLigar =
    recurso.comoLigar && estado !== "ligado" ? traduzir(recurso.comoLigar, idioma) : null;
  const quemDecide = `${traduzir(ROTULO_DE_QUEM_DECIDE[recurso.quemDecide], idioma)} · ${traduzir(ROTULO_DO_PADRAO[recurso.padrao], idioma)}`;
  return (
    <li
      className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border py-3 last:border-b-0"
      data-recurso={recurso.id}
      data-estado={estado}
    >
      <div className="min-w-0 flex-1 basis-56">
        <p
          className="text-[15px] leading-snug font-semibold text-foreground lg:text-sm"
          title={quemDecide}
        >
          {traduzir(recurso.nome, idioma)}
        </p>
        <p
          // Duas linhas em vez de uma com reticências: a tela existe para
          // explicar cada recurso (revisão de 19/11/2026). O texto inteiro
          // continua no `title`.
          className="line-clamp-2 text-[13px] leading-snug text-muted-foreground"
          title={comoLigar ? `${oQueFaz} ${comoLigar}` : oQueFaz}
        >
          {comoLigar ?? oQueFaz}
        </p>
      </div>
      <Badge
        variant={VARIANTE[estado]}
        className="shrink-0 whitespace-nowrap"
        title={detalheDoEstado}
      >
        {rotuloDoEstado}
        {detalheDoEstado ? <span className="sr-only">{`: ${detalheDoEstado}`}</span> : null}
      </Badge>
      {/* Sem tela para ajustar, a linha guarda o lugar do botão (invisível, só
          a partir de `sm`): assim o selo fica na mesma coluna em toda linha. */}
      {!ajustar ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-hidden
          tabIndex={-1}
          className="invisible shrink-0 max-sm:hidden"
        >
          {traduzir("Ajustar", idioma)}
        </Button>
      ) : null}
      {ajustar && (
        <Button asChild size="sm" variant="outline" className="shrink-0">
          <Link
            href={ajustar}
            aria-label={`${traduzir("Ajustar", idioma)}: ${traduzir(recurso.nome, idioma)}`}
          >
            {traduzir("Ajustar", idioma)}
          </Link>
        </Button>
      )}
    </li>
  );
}
