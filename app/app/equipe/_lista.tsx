"use client";
import { useEffect, useRef, type ReactNode } from "react";

import { EmptyState } from "@/components/empty/EmptyState";
import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import type { AssignableMember } from "@/hooks/inbox/useAssignableMembers";
import type { CanalComContagem, CanalDoChat } from "@/lib/chat-da-equipe/regras";
import { Archive, CaretRight, ChatsCircle } from "@/lib/ui/icons";
import { rotuloDoAtendente } from "@/lib/users/rotulo-do-atendente";
import { cn } from "@/lib/utils";

import { contagemCurta, presencaDe, type Presenca } from "./_regras";

/**
 * Nautilus, base E: a lista do chat da equipe. Dois grupos, "Canais" e
 * "Mensagens diretas", e os arquivados quando pedidos.
 *
 * No computador é um cartão estreito só, com os grupos separados por um fio. No
 * celular cada grupo é um cartão, com a seta à direita em cada linha, como a
 * lista agrupada da base E. As linhas não usam `LinhaDaLista` porque precisam
 * de `aria-current` e de `data-testid` próprios.
 */

const ROTULO_DA_PRESENCA = { online: "online", fora: "offline" } as const satisfies Record<
  Presenca,
  string
>;
const COR_DA_PRESENCA: Record<Presenca, string> = { online: "bg-success", fora: "bg-neutral-400" };

const GRUPO = "max-md:overflow-hidden max-md:rounded-xl max-md:bg-surface max-md:shadow-sm";
const TITULO_DO_GRUPO =
  "px-4 pt-4 pb-2 text-lg leading-tight font-semibold tracking-[-0.01em] text-foreground md:px-3 md:pt-4 md:pb-1.5 md:text-[13px] md:font-semibold md:tracking-normal md:text-muted-foreground";
const LINHA =
  "flex min-h-14 w-full items-center gap-3 px-4 text-left text-[15px] leading-snug text-foreground transition-colors duration-fast hover:bg-surface-elevated/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset active:bg-surface-elevated disabled:opacity-60 md:min-h-11 md:rounded-lg md:px-3 md:py-1 md:text-[15px] lg:text-sm";
/** O fio entre as linhas só existe no celular, e começa depois do respiro da linha. */
const ITEM =
  "max-md:mx-4 max-md:border-b max-md:border-border max-md:last:border-b-0 max-md:[&>button]:px-0";
const AVISO = "px-4 py-3 text-[13px] text-muted-foreground md:px-3";

function Pilula({ children, tom }: { children: ReactNode; tom: "novas" | "mencoes" }) {
  return (
    <span
      className={cn(
        "grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
        tom === "novas" ? "bg-accent text-accent-foreground" : "bg-warning text-white",
      )}
    >
      {children}
    </span>
  );
}

function Esqueleto({ comFoto }: { comFoto?: boolean }) {
  return (
    <ul aria-busy className="px-4 pb-3 md:px-3">
      {[0, 1, 2].map((i) => (
        <li key={i} className="flex min-h-14 items-center gap-3 md:min-h-11">
          {comFoto && (
            <span className="ds-esqueleto h-10 w-10 shrink-0 rounded-full md:h-8 md:w-8" />
          )}
          <span className="ds-esqueleto block h-3 w-3/5 rounded-full" />
        </li>
      ))}
    </ul>
  );
}

interface Props {
  className?: string;
  canais: CanalComContagem[];
  diretas: CanalComContagem[];
  arquivados: CanalDoChat[];
  colegas: AssignableMember[];
  /** A disponibilidade da equipe, de onde sai o ponto de presença. */
  equipe: readonly { user_id: string; present: boolean }[] | undefined;
  canalId: string | null;
  carregandoCanais: boolean;
  erroNosCanais: boolean;
  onTentarDeNovo: () => void;
  carregandoColegas: boolean;
  verArquivados: boolean;
  onAlternarArquivados: () => void;
  abrindoDireta: boolean;
  onAbrirCanal: (canalId: string) => void;
  onConversarCom: (userId: string) => void;
  onNovoCanal: () => void;
}

export function ListaDoChat({
  className,
  canais,
  diretas,
  arquivados,
  colegas,
  equipe,
  canalId,
  carregandoCanais,
  erroNosCanais,
  onTentarDeNovo,
  carregandoColegas,
  verArquivados,
  onAlternarArquivados,
  abrindoDireta,
  onAbrirCanal,
  onConversarCom,
  onNovoCanal,
}: Props) {
  const t = useT();

  // O grupo dos arquivados nasce no fim da lista: traz para a vista ao abrir.
  const grupoDosArquivados = useRef<HTMLElement>(null);
  useEffect(() => {
    if (verArquivados) grupoDosArquivados.current?.scrollIntoView?.({ block: "nearest" });
  }, [verArquivados, arquivados.length]);

  return (
    <aside
      className={cn(
        "min-h-0 w-full shrink-0 flex-col md:w-64 md:overflow-hidden md:rounded-xl md:bg-surface md:shadow-sm lg:w-72",
        className,
      )}
      aria-label={t("Canais e mensagens diretas")}
    >
      {/* No celular a rolagem vai até a borda da tela, senão ela corta a sombra dos cartões.
          `flex-initial` no celular: esticada, a lista empurrava o "Ver arquivados"
          para uns 190px abaixo do último cartão. Ela ainda encolhe e rola quando
          não cabe. */}
      <nav className="min-h-0 flex-initial overflow-y-auto max-md:-mx-4 max-md:space-y-4 max-md:px-4 max-md:pb-2 md:flex-1 md:p-2">
        <section className={GRUPO}>
          <h2 className={TITULO_DO_GRUPO}>{t("Canais")}</h2>
          {carregandoCanais ? (
            <Esqueleto />
          ) : erroNosCanais ? (
            <div className="px-4 pb-4 md:px-3">
              <p className="text-[15px] text-muted-foreground lg:text-sm">
                {t("Não foi possível carregar agora.")}
              </p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={onTentarDeNovo}>
                {t("Tentar de novo")}
              </Button>
            </div>
          ) : canais.length === 0 ? (
            <EmptyState
              icon={ChatsCircle}
              headline={t("Nenhum canal ativo")}
              subcopy={t("Crie um para a equipe conversar.")}
              primary={{ label: t("Novo canal"), onClick: onNovoCanal }}
            />
          ) : (
            <ul className="max-md:pb-1 md:space-y-0.5">
              {canais.map((c) => {
                const aberto = c.id === canalId;
                const comNovidade = c.nao_lidas > 0 && !aberto;
                return (
                  <li key={c.id} className={ITEM}>
                    <button
                      type="button"
                      data-testid="canal-do-chat"
                      onClick={() => onAbrirCanal(c.id)}
                      aria-current={aberto ? "page" : undefined}
                      className={cn(
                        LINHA,
                        aberto && "md:bg-accent-50 md:hover:bg-accent-50",
                        (aberto || comNovidade) && "font-bold",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        <span className="mr-1.5 text-xl leading-none font-normal text-muted-foreground">
                          #
                        </span>{" "}
                        {c.nome}
                      </span>
                      {c.mencoes > 0 && !aberto && <Pilula tom="mencoes">@{c.mencoes}</Pilula>}
                      {comNovidade && <Pilula tom="novas">{contagemCurta(c.nao_lidas)}</Pilula>}
                      <CaretRight
                        size={16}
                        aria-hidden
                        className="shrink-0 text-neutral-400 md:hidden"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={cn(GRUPO, "md:mt-2 md:border-t md:border-border md:pt-1")}>
          <h2 className={TITULO_DO_GRUPO}>{t("Mensagens diretas")}</h2>
          {carregandoColegas ? (
            <Esqueleto comFoto />
          ) : colegas.length === 0 ? (
            <p className={AVISO}>{t("Ninguém mais na equipe por enquanto.")}</p>
          ) : (
            <ul className="max-md:pb-1 md:space-y-0.5">
              {colegas.map((p) => {
                const conversa = diretas.find((d) => d.com === p.user_id);
                const aberta = !!conversa && conversa.id === canalId;
                const naoLidas = conversa && !aberta ? conversa.nao_lidas : 0;
                const presenca = presencaDe(p.user_id, equipe);
                return (
                  <li key={p.user_id} className={ITEM}>
                    <button
                      type="button"
                      data-testid="direta-do-chat"
                      disabled={abrindoDireta}
                      onClick={() => onConversarCom(p.user_id)}
                      aria-current={aberta ? "page" : undefined}
                      className={cn(
                        LINHA,
                        "max-md:min-h-16",
                        aberta && "md:bg-accent-50 md:hover:bg-accent-50",
                      )}
                    >
                      <span className="relative shrink-0">
                        <FotoDaPessoa
                          nome={p.full_name}
                          url={p.avatar_url}
                          className="h-10 w-10 md:h-9 md:w-9"
                          classeDasIniciais="text-sm md:text-xs"
                        />
                        {presenca && (
                          <span
                            aria-hidden
                            data-presenca={presenca}
                            className={cn(
                              "absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-surface",
                              COR_DA_PRESENCA[presenca],
                            )}
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">
                          {rotuloDoAtendente(p.full_name, t)}
                        </span>
                        {presenca && (
                          <span className="block truncate text-[13px] font-normal text-muted-foreground md:sr-only">
                            {t(ROTULO_DA_PRESENCA[presenca])}
                          </span>
                        )}
                      </span>
                      {naoLidas > 0 && <Pilula tom="novas">{contagemCurta(naoLidas)}</Pilula>}
                      <CaretRight
                        size={16}
                        aria-hidden
                        className="shrink-0 text-neutral-400 md:hidden"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {verArquivados && (
          <section
            ref={grupoDosArquivados}
            className={cn(GRUPO, "md:mt-2 md:border-t md:border-border md:pt-1")}
          >
            <h2 className={TITULO_DO_GRUPO}>{t("Arquivados")}</h2>
            {arquivados.length === 0 ? (
              <p className={AVISO}>{t("Nenhum canal arquivado.")}</p>
            ) : (
              <ul className="max-md:pb-1 md:space-y-0.5">
                {arquivados.map((c) => (
                  <li key={c.id} className={ITEM}>
                    <button
                      type="button"
                      onClick={() => onAbrirCanal(c.id)}
                      className={cn(
                        LINHA,
                        "text-muted-foreground",
                        c.id === canalId && "md:bg-surface-elevated",
                      )}
                    >
                      <Archive size={16} aria-hidden className="shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{c.nome}</span>
                      <CaretRight
                        size={16}
                        aria-hidden
                        className="shrink-0 text-neutral-400 md:hidden"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </nav>

      <div className="shrink-0 max-md:pt-1 md:border-t md:border-border md:p-2">
        <button
          type="button"
          onClick={onAlternarArquivados}
          aria-expanded={verArquivados}
          // Sobre o fundo cinza do celular o texto de destaque usa o grau 700.
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[15px] font-medium text-accent-700 transition-colors duration-fast hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden md:text-accent"
        >
          <Archive size={18} aria-hidden />
          {verArquivados ? t("Esconder arquivados") : t("Ver arquivados")}
        </button>
      </div>
    </aside>
  );
}
