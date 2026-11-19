import type { ModuloOpcional } from "@/lib/instalacao/modulos";
import type { CapacidadeDaOrganizacao } from "@/lib/organizacao/capacidades";
import type { InterfaceSettings } from "@/lib/navigation/interface";
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import type { Role } from "@/lib/auth/types";
import { permissaoDaCapacidade } from "@/lib/extensions/capacidades";
import { portasLegiveis } from "@/lib/extensions/portas-legiveis";
import { localize, type ExtensionManifest } from "@/lib/extensions/manifest";
import type { ExtensionGuideView } from "@/lib/extensions/view";
import { traduzir } from "@/lib/i18n/dicionario";
import { IDIOMA_PADRAO, type Idioma } from "@/lib/i18n/idiomas";
import { CLASSES_DA_COR, corNoMais, tituloNoMais } from "@/lib/nautilus/mais-da-area";
import { hubSections, type NavDestination, type NavGroupId } from "@/lib/navigation/registry";
import { BookOpen, CaretRight, Lightbulb, ListChecks, Warning } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { MaisDaArea } from "./MaisDaArea";

interface NavHubProps {
  interfaceSettings?: InterfaceSettings;
  /**
   * Módulos opcionais ligados na instalação. OBRIGATÓRIO: quando era opcional,
   * ausente queria dizer "não filtra", e o hub de IA mostrava a porta de um
   * módulo desligado — o clique dava 404 (revisão do #1573, B1).
   */
  modulosLigados: readonly ModuloOpcional[];
  /** Capacidades que a organização ligou. Ausente = o hub não filtra por capacidade. */
  capacidadesLigadas?: readonly CapacidadeDaOrganizacao[];
  group: NavGroupId;
  isPlatformAdmin: boolean;
  role: Role | null;
  title: string;
  subtitle: string;
  extensionGuides?: ExtensionGuideView[];
  extensionsUnavailable?: boolean;
  /** Nautilus: seções já reagrupadas pela interface nova; `recolhida` começa fechada. */
  secoesProntas?: Array<{ section: string; items: NavDestination[]; recolhida?: boolean }>;
  /** A casca já escreve o título desta área: a tela não repete o `<h1>`. */
  semTitulo?: boolean;
  /** Base E: seções em duas colunas, cada uma como lista agrupada. */
  emLista?: boolean;
  /**
   * Base E, o "Mais" de uma área (Clientes, IA, Resultados): busca no topo,
   * quadrado de ícone na cor de cada tela e título curto da seção
   * (`components/shell/MaisDaArea.tsx`). `area` é o nome da área já traduzido,
   * para "Procurar em Clientes". Com `emLista`, listas em duas colunas; sem,
   * cartões em grade.
   */
  mais?: { area: string };
  /**
   * Idioma da interface. `traduzir` é pura — roda em Server Component sem
   * provider. O default mantém os demais hubs (ex.: /app/ai) como estão até
   * que a página deles passe o locale; o que não tem entrada no dicionário
   * degrada para pt-BR, que é o comportamento de antes.
   */
  locale?: Idioma;
}

const EXTENSION_ICONS: Record<ExtensionManifest["display"]["icon"], typeof ListChecks> = {
  ListChecks,
  BookOpen,
  Lightbulb,
};

/**
 * Vitrine de um grupo do registro de navegação.
 *
 * O sidebar carrega o uso diário; o hub carrega o inventário — todas as telas
 * do grupo, cada uma com a frase que explica para que serve. Era isso que
 * faltava: telas como Conhecimento e Credenciais existiam só como aba dentro de
 * `/app/ai`, invisíveis para quem ainda não estava lá.
 *
 * As seções vêm do campo `section` do registro e são a JORNADA de quem usa o
 * grupo (montar → ensinar → acompanhar), não uma taxonomia técnica. Reordenar a
 * jornada é reordenar o array do registro.
 */
/**
 * `aria-labelledby` separa múltiplos ids por ESPAÇO — então um id com espaço
 * ("hub-ia-Ensinar o agente") vira três referências quebradas e a seção fica sem
 * rótulo acessível. O slug é o que mantém a região anunciável.
 */
function slug(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function NavHub({
  group,
  isPlatformAdmin,
  role,
  title,
  subtitle,
  interfaceSettings,
  modulosLigados,
  capacidadesLigadas,
  locale = IDIOMA_PADRAO,
  extensionGuides = [],
  extensionsUnavailable = false,
  secoesProntas,
  semTitulo = false,
  emLista = false,
  mais,
}: NavHubProps) {
  // Nautilus: a interface nova pode mandar as seções já reagrupadas (o "Tudo de
  // IA" da Etapa 9); sem elas, as seções vêm do catálogo, como sempre.
  const secoes: Array<{ section: string; items: NavDestination[]; recolhida?: boolean }> =
    secoesProntas ??
    hubSections(
      group,
      isPlatformAdmin,
      role,
      interfaceSettings,
      modulosLigados,
      capacidadesLigadas,
    );

  return (
    <div className={cn("flex h-full flex-col gap-7", !semTitulo && "p-6")}>
      {/* Base E: nas áreas em que a casca já escreve o título (`semTitulo`), a
          tela começa direto nas seções. */}
      {semTitulo ? null : (
        <header>
          <h1 className="ds-titulo-de-tela">{traduzir(title, locale)}</h1>
          {subtitle && (
            <p className="text-sm text-muted-foreground">{traduzir(subtitle, locale)}</p>
          )}
        </header>
      )}

      {/* Base E: o "Mais" de Clientes, IA e Resultados, com busca e cor por tela. */}
      {mais ? (
        <MaisDaArea
          emCartoes={!emLista}
          rotuloDaBusca={traduzir("Procurar em {area}", locale).replace("{area}", mais.area)}
          vazio={traduzir("Nenhuma tela com esse nome.", locale)}
          secoes={secoes.map(({ section, items, recolhida }) => ({
            id: `hub-${group}-${slug(section)}`,
            titulo: traduzir(tituloNoMais(section), locale),
            recolhida,
            itens: items.map((item) => {
              const Icon = item.icon;
              return {
                href: item.href,
                titulo: traduzir(item.label, locale),
                descricao: traduzir(item.description, locale),
                icone: (
                  <span
                    className={cn(
                      "grid size-10 place-items-center rounded-md md:size-11 md:rounded-lg [&_svg]:size-[22px]",
                      CLASSES_DA_COR[corNoMais(item.href)],
                    )}
                    aria-hidden
                  >
                    <Icon weight="regular" />
                  </span>
                ),
              };
            }),
          }))}
        />
      ) : null}

      {/* Base E: em lista (`emLista`), as seções ficam em duas colunas e cada uma
          é uma lista agrupada, com ícone, nome, descrição e seta. */}
      {/* `minmax(0,1fr)` no celular: sem coluna declarada a grade cria uma coluna
          do tamanho do conteúdo, e a lista passava da borda direita da tela, com
          a descrição cortada e a seta fora da vista (revisão visual de 18/11/2026). */}
      {mais ? null : (
        <div
          className={cn(
            emLista
              ? "grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 gap-y-7 lg:grid-cols-2"
              : "contents",
          )}
        >
          {secoes.map(({ section, items, recolhida }) => {
            const grade = emLista ? (
              <ListaAgrupada>
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <LinhaDaLista
                      key={item.href}
                      href={item.href}
                      inicio={
                        <span
                          className="grid size-10 place-items-center rounded-lg bg-accent-soft text-accent-500"
                          aria-hidden
                        >
                          <Icon size={20} weight="regular" />
                        </span>
                      }
                      titulo={traduzir(item.label, locale)}
                      descricao={traduzir(item.description, locale)}
                    />
                  );
                })}
              </ListaAgrupada>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link key={item.href} href={item.href} className="block">
                      <Card className="flex h-full items-center gap-3.5 p-4 transition-shadow hover:shadow-md">
                        {/* Base E: o ícone em quadro azul claro, como nos cartões do desenho. */}
                        <span
                          className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-500"
                          aria-hidden
                        >
                          <Icon size={22} weight="regular" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-[15px] leading-tight font-semibold lg:text-sm">
                            {traduzir(item.label, locale)}
                          </h3>
                          <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
                            {traduzir(item.description, locale)}
                          </p>
                        </div>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            );
            return recolhida ? (
              <details key={section} className="group space-y-3" data-secao-recolhida="">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[13px] font-semibold text-muted-foreground">
                  <CaretRight
                    size={12}
                    className="transition-transform group-open:rotate-90"
                    aria-hidden
                  />
                  {traduzir(section, locale)}
                </summary>
                {grade}
              </details>
            ) : (
              <section
                key={section}
                aria-labelledby={`hub-${group}-${slug(section)}`}
                className="space-y-3"
              >
                <h2
                  id={`hub-${group}-${slug(section)}`}
                  className="ds-titulo-de-cartao text-foreground"
                >
                  {traduzir(section, locale)}
                </h2>
                {grade}
              </section>
            );
          })}
        </div>
      )}

      {group === "crm" && (extensionGuides.length > 0 || extensionsUnavailable) ? (
        <section aria-labelledby="hub-crm-orientacoes-instaladas" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2
                id="hub-crm-orientacoes-instaladas"
                className="text-[13px] font-semibold text-muted-foreground"
              >
                {traduzir("Orientações instaladas", locale)}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {traduzir(
                  "Guias adicionados depois da instalação, sem acesso aos dados do CRM.",
                  locale,
                )}
              </p>
            </div>
            <Link
              href="/app/extensions"
              className="text-xs font-medium text-accent underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:outline-hidden"
            >
              {traduzir("Gerenciar extensões", locale)}
            </Link>
          </div>

          {extensionsUnavailable ? (
            <Card className="flex gap-3 border-warning/40 bg-warning-bg p-4">
              <Warning
                size={20}
                weight="duotone"
                aria-hidden
                className="mt-0.5 shrink-0 text-warning-fg"
              />
              <div>
                <h3 className="text-sm font-semibold">
                  {traduzir("Não foi possível conferir as orientações instaladas", locale)}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {traduzir(
                    "Abra Extensões para tentar novamente e ver o estado registrado no servidor.",
                    locale,
                  )}
                </p>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {extensionGuides.flatMap((guide) =>
                // `?? []`: módulo de DADOS não contribui card; ele aparece na ficha do contato,
                // não no hub. Sem a guarda, o hub quebraria ao encontrar um instalado.
                (guide.manifest.contributions.crm_cards ?? []).map((contribution) => {
                  const Icon = EXTENSION_ICONS[contribution.icon];
                  const compact = guide.configuration.density === "compact";
                  return (
                    <Link
                      key={`${guide.installation_id}:${contribution.id}`}
                      href={`/app/extensions/${encodeURIComponent(guide.installation_id)}?card=${encodeURIComponent(contribution.id)}`}
                      data-testid={`extension-contribution-${guide.installation_id}-${contribution.id}`}
                      className="block rounded-lg focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:outline-hidden"
                    >
                      <Card
                        className={`flex h-full gap-3 transition-shadow hover:shadow-md ${compact ? "p-3" : "p-4"}`}
                      >
                        <Icon
                          size={20}
                          weight="duotone"
                          aria-hidden
                          className="mt-0.5 shrink-0 text-accent"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-medium text-muted-foreground">
                            {localize(guide.manifest.display.title, locale).text}
                          </p>
                          <h3 className="mt-0.5 text-sm font-semibold">
                            {localize(contribution.title, locale).text}
                          </h3>
                          {guide.configuration.show_description ? (
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                              {localize(contribution.description, locale).text}
                            </p>
                          ) : null}
                          {localize(contribution.title, locale).fallback ||
                          (guide.configuration.show_description &&
                            localize(contribution.description, locale).fallback) ? (
                            <p className="mt-1 text-[11px] text-warning-fg">
                              {traduzir("Texto disponível em português.", locale)}
                            </p>
                          ) : null}
                          <p className="mt-2 text-[11px] text-text-subtle">
                            {portasLegiveis(
                              [permissaoDaCapacidade(contribution.action.capability)],
                              (texto) => traduzir(texto, locale),
                            )}
                          </p>
                        </div>
                      </Card>
                    </Link>
                  );
                }),
              )}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
