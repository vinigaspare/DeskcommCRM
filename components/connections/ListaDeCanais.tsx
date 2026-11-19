"use client";

/**
 * A COLUNA DA ESQUERDA DE CONEXÕES (base E, Etapa 3): os canais agrupados por
 * tipo, cada um com ícone, nome e estado.
 *
 * Substitui a fileira de abas por tipo de transporte. Escolher uma linha troca
 * o endereço (`?aba=`, `?canal=`), e o cartão da direita desenha o detalhe. É
 * um componente só para as duas rotas que mostram a moldura: Conexões e a loja.
 *
 * No computador é um cartão estreito com os grupos dentro e o ponto de estado
 * à direita. No celular cada grupo vira um cartão, com o selo por extenso e a
 * seta: a lista ocupa a tela e tocar numa linha abre o detalhe.
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  channelLabel,
  useChannelSessions,
  type ChannelSession,
} from "@/hooks/channels/useChannelSessions";
import { useT } from "@/hooks/i18n/useT";
import { usePhoneNumbers } from "@/hooks/telefonia/usePhoneNumbers";
import { apiClient } from "@/lib/api/client";
import { rotuloDoEstadoDoCanal } from "@/lib/channels/estado";
import { CaretRight, Play } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import {
  ROTULO_DO_ESTADO,
  montarGrupos,
  type EstadoDaLinha,
  type LinhaDeCanal,
} from "./canais-da-lista";
import { COR_DO_PONTO, IconeDoCanal, TOM_DO_SELO } from "./PecasDoDetalhe";

export function ListaDeCanais({
  aberta,
  graphParceiro,
  loja,
  vozConfigurada,
  rodape,
}: {
  /** A chave da linha aberta (`chaveDoLugar`), ou `loja`. */
  aberta: string | null;
  graphParceiro: { label: string } | null;
  loja: { estado: EstadoDaLinha } | null;
  /** O serviço de chamada de voz está apontado nesta instalação? */
  vozConfigurada: boolean;
  /** O pé do cartão: o botão "Conectar canal". */
  rodape?: ReactNode;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { data: sessoes, isLoading, isError } = useChannelSessions({ refetchInterval: 10_000 });
  const telefones = usePhoneNumbers();
  // A mesma leitura que a tela de chamada de voz faz ao abrir. Só o estado do
  // pareamento interessa aqui; sem o serviço apontado nem se pergunta.
  const voz = useQuery({
    queryKey: ["voice-session-status"],
    enabled: vozConfigurada,
    queryFn: () => apiClient.get<{ data: { paired: boolean } }>("/api/v1/voice/sessions/status"),
  });
  const [retomando, setRetomando] = useState<string | null>(null);

  const grupos = montarGrupos({
    sessoes,
    graphParceiro,
    loja,
    // Leitura que não chegou não vira "não conectado": a linha fica sem estado.
    telefone: telefones.data
      ? telefones.data.some((n) => n.is_active)
        ? "conectado"
        : "desligado"
      : null,
    voz: !vozConfigurada
      ? "desligado"
      : voz.data
        ? voz.data.data?.paired
          ? "conectado"
          : "desligado"
        : null,
  });

  // A mesma escrita do botão "Retomar" do detalhe: tira a pausa do canal.
  async function retomar(c: ChannelSession) {
    setRetomando(c.id);
    try {
      await apiClient.patch(`/api/v1/channel-sessions/${c.id}/disabled`, { disabled: false });
      toast.success(t("Canal reativado."));
    } catch {
      toast.error(t("Não foi possível mudar o estado do canal."));
    } finally {
      setRetomando(null);
      void qc.invalidateQueries({ queryKey: ["channel-sessions"] });
      void qc.invalidateQueries({ queryKey: ["pacing-knobs"] });
      void qc.invalidateQueries({ queryKey: ["social-connections"] });
    }
  }

  return (
    <div
      data-testid="lista-de-canais"
      className="flex flex-col gap-4 lg:gap-1 lg:rounded-xl lg:bg-surface lg:p-4 lg:shadow-sm"
    >
      {isError ? (
        // A listagem falhou: as linhas abaixo são só os TIPOS, e dizer "não
        // conectado" a quem tem número no ar seria o convite a parear de novo.
        <p
          role="alert"
          className="rounded-lg bg-error-bg px-3 py-2 text-[13px] leading-snug text-error-fg"
        >
          {t("Não foi possível carregar seus números.")}
        </p>
      ) : null}
      {grupos.map((grupo) => {
        // Grupo de uma linha só com o mesmo nome dela ("Redes sociais" sobre
        // "Redes sociais"): no computador o título repetido sai da vista e fica
        // para o leitor de tela, que ainda precisa do nome da seção.
        const unica = grupo.linhas.length === 1 ? grupo.linhas[0] : undefined;
        const tituloRepete = !!unica && !unica.canal && unica.rotulo === grupo.titulo;
        return (
          <section
            key={grupo.id}
            aria-labelledby={`grupo-de-canais-${grupo.id}`}
            // No computador um fio fino separa os grupos, como no desenho.
            className="lg:border-t lg:border-border lg:pt-1 lg:first-of-type:border-t-0 lg:first-of-type:pt-0"
          >
            <h3
              id={`grupo-de-canais-${grupo.id}`}
              className={cn(
                "px-1 pb-1.5 text-[13px] font-semibold text-muted-foreground lg:px-2 lg:pt-2 lg:pb-1",
                tituloRepete && "lg:sr-only",
              )}
            >
              {t(grupo.titulo)}
            </h3>
            {isLoading ? (
              <ul
                aria-busy
                className="overflow-hidden rounded-xl bg-surface shadow-sm lg:rounded-none lg:bg-transparent lg:shadow-none"
              >
                {/* Uma linha de esqueleto por linha que vai chegar: com uma só, a
                  lista crescia ao carregar e a tela pulava. */}
                {grupo.linhas.map((linha) => (
                  <li
                    key={linha.chave}
                    className="flex min-h-14 items-center gap-3 px-4 lg:min-h-9 lg:px-2"
                  >
                    <span className="ds-esqueleto size-6 shrink-0 rounded-full" />
                    <span className="ds-esqueleto block h-3 w-2/5 rounded-full" />
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="overflow-hidden rounded-xl bg-surface shadow-sm lg:overflow-visible lg:rounded-none lg:bg-transparent lg:shadow-none">
                {grupo.linhas.map((linha) => (
                  <Linha
                    key={linha.chave}
                    linha={linha}
                    // Com a listagem em erro, a linha do tipo não afirma estado.
                    estado={isError && !linha.canal && linha.chave !== "loja" ? null : linha.estado}
                    // As contas de rede social abrem todas a mesma tela: com ela
                    // aberta, todas ficam marcadas.
                    aberta={
                      linha.chave === aberta ||
                      (aberta !== null && linha.chave.startsWith(`${aberta}:`))
                    }
                    retomando={retomando === linha.canal?.id}
                    onRetomar={
                      linha.canal ? () => void retomar(linha.canal as ChannelSession) : undefined
                    }
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {/* No computador o "Conectar canal" mora só no cabeçalho, como botão
          principal: o do pé da lista repetia o mesmo convite a 200px dele. */}
      {rodape ? <div className="lg:hidden">{rodape}</div> : null}
    </div>
  );
}

function Linha({
  linha,
  estado,
  aberta,
  retomando,
  onRetomar,
}: {
  linha: LinhaDeCanal;
  estado: EstadoDaLinha | null;
  aberta: boolean;
  retomando: boolean;
  onRetomar?: () => void;
}) {
  const t = useT();
  const nome = linha.canal
    ? channelLabel(linha.canal, t)
    : linha.traduzir
      ? t(linha.rotulo)
      : linha.rotulo;
  // O selo do canal real diz o estado dele por extenso ("Escaneie o QR"); a
  // linha do tipo só sabe dizer se há ou não canal.
  const selo = !estado
    ? null
    : linha.canal && estado !== "pausado"
      ? rotuloDoEstadoDoCanal(linha.canal.status, t)
      : t(ROTULO_DO_ESTADO[estado]);
  const numero = linha.canal?.display_name ? linha.canal.phone_number : null;
  return (
    <li
      className={cn(
        "flex min-h-14 items-center gap-2 border-b border-border pr-3 last:border-b-0 lg:min-h-9 lg:rounded-lg lg:border-b-0 lg:pr-2",
        aberta && "lg:bg-accent-50",
      )}
    >
      <Link
        href={linha.href}
        aria-current={aberta ? "page" : undefined}
        // `scroll={false}`: escolher um canal troca o detalhe, não a página.
        scroll={false}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-4 transition-colors duration-fast hover:text-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset lg:min-h-9 lg:py-1 lg:pl-2"
      >
        {/* No computador o ícone é de linha em cinza escuro: a cor da linha
            fica para o ponto do estado (verde, âmbar, cinza). */}
        <IconeDoCanal icone={linha.icone} size={22} className="lg:text-foreground" />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-[15px] leading-snug lg:text-sm",
              aberta ? "font-semibold" : "font-normal",
            )}
          >
            {nome}
          </span>
          {numero ? (
            <span className="block truncate text-[13px] leading-snug text-muted-foreground tabular-nums lg:hidden">
              {numero}
            </span>
          ) : null}
        </span>
      </Link>
      {estado === "pausado" && onRetomar ? (
        <>
          <Badge variant="warning" className="max-lg:hidden">
            {t("Pausado")}
          </Badge>
          <Button
            variant="outline"
            size="sm"
            disabled={retomando}
            aria-label={`${t("Retomar")} ${nome}`}
            onClick={onRetomar}
          >
            <Play size={14} aria-hidden className="lg:hidden" />
            {t("Retomar")}
          </Button>
        </>
      ) : null}
      {estado && selo ? (
        <>
          {/* Celular: o estado por extenso. Computador: o ponto, com o texto
              para leitor de tela. */}
          <Badge variant={TOM_DO_SELO[estado]} className="shrink-0 lg:hidden">
            {selo}
          </Badge>
          {/* Sem canal, nenhum ponto: o cinza igual em toda linha não dizia
              nada a quem não sabe que cinza é "não conectado". */}
          <span className="max-lg:hidden">
            <span
              aria-hidden
              title={selo}
              className={cn(
                "block size-2.5 rounded-full",
                COR_DO_PONTO[estado],
                estado === "desligado" && "hidden",
              )}
            />
            <span className="sr-only">{selo}</span>
          </span>
        </>
      ) : null}
      <CaretRight size={16} aria-hidden className="shrink-0 text-neutral-400 lg:hidden" />
    </li>
  );
}
