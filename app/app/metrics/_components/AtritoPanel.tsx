"use client";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useState } from "react";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAtritoMetrics, useSalvarReguaAbandono } from "@/hooks/metrics/useAtritoMetrics";
import { formatarMedida, type Medida, type Par } from "@/lib/metrics/atrito";

/**
 * Índice de Atrito (spec 17) — a medida do PROPÓSITO.
 *
 * Desenho imposto pela doutrina §3.3: eficiência e dano ficam no MESMO cartão,
 * lado a lado. Não é preferência estética — separados (abas, seções, telas), a
 * métrica de eficiência vence sempre, porque é a que sobe e a que alguém pede
 * para ver. O tipo `Par` torna impossível renderizar uma eficiência sozinha.
 *
 * Fica ACIMA do funil e da performance por atendente de propósito (§3.6): é o
 * número que pertence ao sistema inteiro, e ao qual as métricas de área se
 * subordinam. Embaixo, viraria rodapé.
 */

function MedidaLinha({ m }: { m: Medida }) {
  // Os rótulos do Atrito nascem em `lib/metrics/atrito.ts`, que é lógica pura e
  // não conhece idioma. Traduzir no PONTO DE RENDERIZAÇÃO é o padrão adotado no
  // resto do produto: o texto fixo casa no dicionário, e o que traz número
  // interpolado degrada para português sem quebrar nada.
  const t = useT();
  const idioma = useTagDeIdioma();
  return (
    <li className="flex items-baseline justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <p className="text-[15px] leading-snug text-foreground lg:text-sm">{t(m.rotulo)}</p>
        {m.nota ? (
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{t(m.nota)}</p>
        ) : null}
      </div>
      <span className="shrink-0 text-[15px] font-semibold text-foreground tabular-nums lg:text-sm">
        {formatarMedida(m, idioma)}
      </span>
    </li>
  );
}

/**
 * Base E: o cartão de custo. Em cima o número que o sistema é empurrado a
 * maximizar, em peso leve; embaixo, no MESMO cartão, as linhas do que isso
 * custou. Não usa `CartaoDeNumero` porque ele não aceita a lista de danos, e a
 * doutrina proíbe mostrar a eficiência sozinha.
 */
function ParCard({ par }: { par: Par }) {
  const t = useT();
  const idioma = useTagDeIdioma();
  return (
    <Card className="flex flex-col p-4 sm:p-5">
      <h3 className="text-[13px] font-semibold text-muted-foreground">{t(par.titulo)}</h3>
      {/* Eficiência — o que o sistema é empurrado a maximizar. */}
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="ds-numero-grande whitespace-nowrap text-foreground">
          {formatarMedida(par.eficiencia, idioma)}
        </span>
        <span className="text-[15px] leading-snug text-foreground lg:text-sm">
          {t(par.eficiencia.rotulo)}
        </span>
      </div>
      {par.eficiencia.nota ? (
        <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">
          {t(par.eficiencia.nota)}
        </p>
      ) : null}

      {/* O custo disso. Mesmo cartão, sempre. */}
      <p className="mt-4 text-[13px] font-medium text-muted-foreground">{t("O que isso custou")}</p>
      <ul className="mt-1 divide-y divide-border border-t border-border">
        {par.danos.map((d) => (
          <MedidaLinha key={d.chave} m={d} />
        ))}
      </ul>
    </Card>
  );
}

/**
 * A régua do abandono, VISÍVEL e editável ao lado do número que ela governa
 * (invariante 6: ver + mudar + falha visível; e cap. 3.4 regra 4: a régua viaja
 * com o número). Só manager+ edita — redefinir o que conta como perda é decisão
 * de quem responde pelo resultado, não de quem opera.
 */
function ReguaAbandono({
  horas,
  padrao,
  podeEditar,
}: {
  horas: number;
  padrao: number;
  podeEditar: boolean;
}) {
  const t = useT();
  const [valor, setValor] = useState(String(horas));
  const salvar = useSalvarReguaAbandono();
  const n = Number(valor);
  const valido = Number.isInteger(n) && n >= 1 && n <= 24 * 90;
  const sujo = String(horas) !== valor.trim();

  if (!podeEditar) {
    return (
      <p className="text-[13px] leading-snug text-muted-foreground">
        {t("Uma conversa conta como perdida no silêncio após")} <strong>{horas}h</strong>{" "}
        {t("sem resposta")}
        {horas === padrao ? ` ${t("(padrão do sistema)")}` : ""}.
      </p>
    );
  }

  return (
    // No celular a frase fica numa linha e, embaixo, o campo com "horas sem
    // resposta.": o campo de 44px no meio do texto de 13px partia a frase e
    // desalinhava as linhas. O campo tem 16px no celular, senão o iPhone dá zoom.
    <div className="flex flex-col gap-2 text-[13px] text-muted-foreground md:flex-row md:flex-wrap md:items-center">
      <span>{t("Contar como perdida no silêncio após")}</span>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="h-11 w-24 text-base md:h-7 md:w-20 md:text-xs"
          value={valor}
          inputMode="numeric"
          aria-label={t("Horas de silêncio até considerar a conversa perdida")}
          onChange={(e) => setValor(e.target.value)}
        />
        <span>{t("horas sem resposta.")}</span>
        {sujo ? (
          <Button
            size="sm"
            variant="outline"
            className="md:h-7"
            disabled={!valido || salvar.isPending}
            onClick={() => salvar.mutate(n)}
          >
            {salvar.isPending ? t("Salvando…") : t("Salvar")}
          </Button>
        ) : null}
      </div>
      {sujo && !valido ? (
        <span className="text-destructive">{t("Use um número inteiro entre 1 e 2160.")}</span>
      ) : null}
      {/* Falha VISÍVEL: sem isto, um erro de escrita deixaria a tela mostrando o
          valor digitado como se tivesse sido salvo. */}
      {salvar.isError ? (
        <span className="text-destructive">{t("Não foi possível salvar. Tente de novo.")}</span>
      ) : null}
      {horas === padrao && !sujo ? <span>{t("(padrão do sistema)")}</span> : null}
    </div>
  );
}

export function AtritoPanel({ podeEditarRegua }: { podeEditarRegua: boolean }) {
  const t = useT();
  const { data, isLoading, isError } = useAtritoMetrics();

  if (isLoading) {
    // O esqueleto ocupa o lugar do painel (cabeçalho e os quatro cartões, na
    // mesma grade), para o que vem abaixo não pular quando ele chega.
    return (
      <div
        className="flex flex-col gap-4"
        role="status"
        aria-busy="true"
        aria-label={t("Carregando o índice de atrito…")}
      >
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[420px] w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }
  // Falha aberta na informação: dizer que não carregou é melhor que sumir com a
  // seção — seção ausente lê-se como "não há atrito" (doutrina cap. 4.5).
  if (isError || !data) {
    return (
      <Card className="p-4 sm:p-5">
        <h2 className="ds-titulo-de-cartao text-foreground">{t("Atrito")}</h2>
        <p className="mt-2 text-sm text-destructive">{t("Erro ao carregar o índice de atrito.")}</p>
      </Card>
    );
  }

  const { escopo, pares, regua } = data.data;
  const temMedidaAusente = pares.some(
    (p) => p.eficiencia.valor === null || p.danos.some((d) => d.valor === null),
  );

  return (
    <section className="flex flex-col gap-4">
      <Card className="p-4 sm:p-5">
        <h2 className="ds-titulo-de-cartao text-foreground">{t("Atrito")}</h2>
        <p className="mt-1 text-[15px] leading-snug text-muted-foreground lg:text-sm">
          {t("O que o resultado custou para os dois lados.")}{" "}
          {escopo.demandas === 0 ? (
            <>{t("Nenhuma demanda encerrada no período. Os números abaixo ainda não têm base.")}</>
          ) : (
            <>
              {t("Base:")} {escopo.demandas}{" "}
              {escopo.demandas === 1 ? t("demanda encerrada") : t("demandas encerradas")}{" "}
              {t("nos últimos 30 dias, e")} {escopo.demandas_abertas} {t("ainda abertas.")}
            </>
          )}
        </p>
        {/* A régua fica AQUI, no cabeçalho, e não no rodapé da seção: o rótulo
            do dano interpola as horas ("após 72h") e quem lê o número precisa
            enxergar de onde ele veio sem rolar a tela (cap. 3.4, regra 4). */}
        <div className="mt-3">
          <ReguaAbandono
            horas={regua.abandono_horas}
            padrao={regua.default}
            podeEditar={podeEditarRegua}
          />
        </div>
      </Card>

      {/* Duas colunas, e não quatro como no desenho: cada cartão leva de três a
          seis linhas de custo com a ressalva de cada uma, e em quatro colunas
          de 250px o texto vira coluna de uma palavra por linha. */}
      <div className="grid gap-4 md:grid-cols-2">
        {pares.map((p) => (
          <ParCard key={p.chave} par={p} />
        ))}
      </div>

      {/* A legenda só existe se houver o que legendar. Explicar um símbolo que
          não está na tela é ruído, e ruído compete com o que importava. */}
      {temMedidaAusente ? (
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t(
            '"—" significa que não houve dado suficiente para medir, e não que o valor seja zero.',
          )}
        </p>
      ) : null}
    </section>
  );
}
