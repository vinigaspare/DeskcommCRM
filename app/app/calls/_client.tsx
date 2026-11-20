"use client";
/**
 * CHAMADAS (base E, Etapa 4).
 *
 * Duas vistas na mesma tela, sem rota nova:
 *
 * - o PAINEL: os números da semana, as ligações por dia, as campanhas e as
 *   últimas ligações;
 * - a LIGAÇÃO aberta: a lista à esquerda e, à direita, o que a ligação tem
 *   (resultado, resumo da IA, gravação, transcrição). Abre ao tocar numa linha
 *   ou por `?ligacao=<id>`, que é o endereço que a tela de campanhas usa.
 *
 * O título da tela e as abas são da casca; "Nova ligação" e "Campanhas de
 * ligação" entram no cabeçalho dela por `NoCabecalho`.
 *
 * Os números saem da lista já carregada (`_resumo.ts`): não há rota de resumo.
 */
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import { EmptyState } from "@/components/empty/EmptyState";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { BotaoDoCabecalho, NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListaAgrupada, LinhaDaLista } from "@/components/ui/lista-agrupada";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTelefoneExemplo } from "@/hooks/contacts/useTelefoneExemplo";
import { useT } from "@/hooks/i18n/useT";
import { useCallsQuery, useDialCall, type CallRow } from "@/hooks/calls/useCallsQuery";
import { apiClient } from "@/lib/api/client";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import {
  CaretLeft,
  CheckCircle,
  Clock,
  Phone,
  PhoneOutgoing,
  Plus,
  Sparkle,
  UserCircle,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import {
  MENSAGEM_DE_NAO_LIGAR,
  ROTULO_DO_MOTIVO,
  ROTULO_DO_RESULTADO,
  type MotivoDaLigacao,
  type MotivoDeNaoLigar,
  type ResultadoDaLigacao,
} from "@/lib/voice/ligacao-ia/missao";
import { GravarETranscrever } from "./_gravar-e-transcrever";
import { duracaoEmMinutos, resumoDaSemana, TETO_DA_LISTA } from "./_resumo";
import {
  MENSAGEM_DA_RECUSA,
  ROTULO_DO_RESULTADO_DA_PESSOA,
  type ResultadoDaPessoa,
} from "@/lib/voice/api4com/vocabulario";

function fmtDate(iso: string | null, idioma: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(idioma, { hour12: false });
  } catch {
    return iso;
  }
}

const STATUS_LABEL: Record<CallRow["status"], string> = {
  queued: "Na fila",
  ringing: "Chamando",
  in_progress: "Em andamento",
  completed: "Concluída",
  no_answer: "Não atendida",
  busy: "Ocupado",
  failed: "Falhou",
  canceled: "Cancelada",
};

/** O tom do selo: verde para a que aconteceu, âmbar para a que não atendeu, vermelho para a que falhou. */
const TOM_DO_STATUS: Record<
  CallRow["status"],
  "neutral" | "info" | "success" | "warning" | "error"
> = {
  queued: "neutral",
  ringing: "info",
  in_progress: "info",
  completed: "success",
  no_answer: "warning",
  busy: "warning",
  failed: "error",
  canceled: "neutral",
};

/** A situação da campanha, no vocabulário da tela de campanhas. */
const ROTULO_DA_CAMPANHA: Record<string, string> = {
  rascunho: "Rascunho",
  rodando: "Rodando",
  pausada: "Pausada",
  concluida: "Concluída",
};
const TOM_DA_CAMPANHA: Record<string, "neutral" | "info" | "success" | "warning"> = {
  rascunho: "neutral",
  rodando: "info",
  pausada: "warning",
  concluida: "success",
};

interface CampanhaDaLista {
  id: string;
  nome: string;
  motivo: MotivoDaLigacao;
  situacao: string;
}

type FiltroDeQuem = "todas" | "ia" | "equipe";

/** Número de quem ligou/foi ligado — o CLIENTE, não a linha da clínica. */
function counterpartNumber(call: CallRow): string {
  return call.direction === "outbound" ? call.to_number : call.from_number;
}

/** Identificador de ligações: nome do contato, com fallback pro número — regra única em rotuloDoContato. */
function counterpartLabel(call: CallRow): string {
  return rotuloDoContato({
    display_name: call.contact?.display_name,
    name: call.contact?.name,
    phone_number: counterpartNumber(call),
  });
}

/** Quem conduziu: a IA (selo no destaque) ou alguém da equipe (selo neutro). */
function SeloDeQuem({ ligacao, className }: { ligacao: CallRow; className?: string }) {
  const t = useT();
  return ligacao.handled_by === "ai" ? (
    <Badge className={className}>
      <Sparkle size={12} aria-hidden />
      {t("IA")}
    </Badge>
  ) : (
    <Badge variant="neutral" className={className}>
      <UserCircle size={12} aria-hidden />
      {t("Equipe")}
    </Badge>
  );
}

function DialerDialog() {
  const t = useT();
  // O exemplo do número é do país da organização, não « +55 » em duro.
  const telefoneExemplo = useTelefoneExemplo();
  const [open, setOpen] = useState(false);
  const [toNumber, setToNumber] = useState("");
  const dial = useDialCall();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    dial.mutate(
      { toNumber },
      {
        onSuccess: () => {
          setOpen(false);
          setToNumber("");
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <BotaoDoCabecalho icone={Plus} rotulo={t("Nova ligação")} />
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{t("Nova ligação")}</DialogTitle>
            <DialogDescription>
              {t(
                "A IA liga para esse número e conduz a chamada. Para falar você mesmo, use o botão Eu ligo na ficha do negócio.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-4">
            <Label htmlFor="dialer-number">{t("Número")}</Label>
            <Input
              id="dialer-number"
              type="tel"
              placeholder={telefoneExemplo}
              value={toNumber}
              onChange={(e) => setToNumber(e.target.value)}
              autoFocus
              required
              minLength={8}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={dial.isPending || toNumber.trim().length < 8}>
              {dial.isPending ? t("Ligando…") : t("Ligar com IA")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** NAUTILUS (6.6): o motivo e o desfecho da ligação que a IA fez. */
function LigacaoDaIa({ ligacao }: { ligacao: NonNullable<CallRow["ligacao_ia"]> }) {
  const t = useT();
  const motivo = ligacao.motivo as MotivoDaLigacao;
  const resultado = ligacao.resultado as ResultadoDaLigacao | null;
  const recusa = ligacao.motivo_da_recusa as MotivoDeNaoLigar | null;
  return (
    <div
      className="space-y-1.5 rounded-xl bg-surface-elevated/60 p-4 text-[15px] leading-snug lg:text-sm"
      data-testid="ligacao-da-ia"
    >
      <p>
        <span className="text-muted-foreground">{t("Motivo")}:</span>{" "}
        {t(ROTULO_DO_MOTIVO[motivo] ?? "")}
      </p>
      {resultado && ROTULO_DO_RESULTADO[resultado] && (
        <p>
          <span className="text-muted-foreground">{t("Resultado")}:</span>{" "}
          {t(ROTULO_DO_RESULTADO[resultado])}
        </p>
      )}
      {recusa && MENSAGEM_DE_NAO_LIGAR[recusa] && (
        <p className="text-muted-foreground">{t(MENSAGEM_DE_NAO_LIGAR[recusa])}</p>
      )}
      {ligacao.resumo && (
        <div className="pt-1">
          <p className="flex items-center gap-1.5 font-semibold text-foreground">
            <Sparkle size={16} aria-hidden className="text-ia" />
            {t("Resumo da IA")}
          </p>
          <p className="break-words">{ligacao.resumo}</p>
        </div>
      )}
      {ligacao.avaliacao?.nota != null && (
        <div className="flex flex-col gap-0.5">
          <p>
            <span className="text-muted-foreground">{t("Nota da IA")}:</span>{" "}
            <span className="tabular-nums">{ligacao.avaliacao.nota}/10</span>
          </p>
          {ligacao.avaliacao.ponto_forte && (
            <p className="break-words">
              <span className="text-muted-foreground">{t("Ponto forte")}:</span>{" "}
              {ligacao.avaliacao.ponto_forte}
            </p>
          )}
          {ligacao.avaliacao.ponto_fraco && (
            <p className="break-words">
              <span className="text-muted-foreground">{t("A melhorar")}:</span>{" "}
              {ligacao.avaliacao.ponto_fraco}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Por que a ligação gravada ainda não tem texto. */
const FRASE_DA_TRANSCRICAO: Record<string, string> = {
  falhou: "A transcrição desta ligação ainda não saiu. O CRM tenta de novo sozinho.",
  sem_audio: "Esta ligação não tem áudio para transcrever.",
  sem_transcritor: "Não há quem transcreva: cadastre a chave de IA da empresa em Provedores de IA.",
  barrada: "O limite de gasto com IA deste mês foi atingido, e a transcrição parou.",
};

/** Fase 2 da paridade com a 3C: a ligação que uma pessoa fez pelo CRM. */
function LigacaoDaPessoa({ ligacao }: { ligacao: CallRow }) {
  const t = useT();
  const h = ligacao.ligacao_humana;
  const resultado = h?.resultado as ResultadoDaPessoa | null | undefined;
  const recusa = h?.recusa as keyof typeof MENSAGEM_DA_RECUSA | null | undefined;
  return (
    <div
      className="space-y-2 rounded-xl bg-surface-elevated/60 p-4 text-[15px] leading-snug lg:text-sm"
      data-testid="ligacao-da-pessoa"
    >
      {recusa && MENSAGEM_DA_RECUSA[recusa] && (
        <p className="text-muted-foreground">{t(MENSAGEM_DA_RECUSA[recusa])}</p>
      )}
      {h?.sem_retorno && (
        <p className="text-muted-foreground">
          {t("A API4COM não devolveu o resultado desta ligação.")}
        </p>
      )}
      {resultado && ROTULO_DO_RESULTADO_DA_PESSOA[resultado] ? (
        <p>
          <span className="text-muted-foreground">{t("Resultado")}:</span>{" "}
          {t(ROTULO_DO_RESULTADO_DA_PESSOA[resultado])}
        </p>
      ) : (
        h &&
        !recusa &&
        !h.sem_retorno &&
        ligacao.status !== "ringing" &&
        ligacao.status !== "in_progress" && (
          <p className="text-muted-foreground">{t("Quem ligou ainda não marcou como foi.")}</p>
        )
      )}
      {h?.anotacao && <p className="break-words whitespace-pre-wrap">{h.anotacao}</p>}
      {ligacao.transcricao &&
        ligacao.transcricao !== "pronta" &&
        FRASE_DA_TRANSCRICAO[ligacao.transcricao] && (
          <p className="text-muted-foreground">
            {t(FRASE_DA_TRANSCRICAO[ligacao.transcricao] ?? "")}
          </p>
        )}
      {ligacao.tem_gravacao && (
        <div className="grid gap-1">
          <span className="text-muted-foreground">{t("Gravação")}</span>
          {/* O áudio passa pelo servidor: o endereço da API4COM abre sem senha. */}
          <audio
            controls
            preload="none"
            className="w-full"
            src={`/api/v1/calls/${ligacao.id}/gravacao`}
          />
        </div>
      )}
    </div>
  );
}

/** O que a ligação tem: cabeçalho, desfecho, gravação e transcrição. */
function DetalheDaLigacao({ ligacao }: { ligacao: CallRow }) {
  const t = useT();
  const idioma = useTagDeIdioma();
  const nome = counterpartLabel(ligacao);
  const resultadoDaIa = ligacao.ligacao_ia?.resultado as ResultadoDaLigacao | null | undefined;
  const resultadoDaPessoa = ligacao.ligacao_humana?.resultado as
    ResultadoDaPessoa | null | undefined;
  return (
    <Card className="flex min-w-0 flex-col gap-4 p-5 sm:p-6" data-testid="ligacao-aberta">
      <div className="flex flex-wrap items-start gap-3">
        <AvatarDoContato nome={nome} className="size-14" />
        <div className="min-w-0 flex-1">
          <h3 className="ds-titulo-de-cartao break-words text-foreground">
            <span className="sr-only">{t("Chamada com")} </span>
            {nome}
          </h3>
          <p className="mt-0.5 text-[15px] leading-snug text-muted-foreground lg:text-sm">
            {fmtDate(ligacao.started_at, idioma)} ·{" "}
            {ligacao.direction === "outbound" ? t("Saída") : t("Entrada")} ·{" "}
            {t(STATUS_LABEL[ligacao.status])}
            {ligacao.duration_seconds != null ? (
              <>
                {" "}
                · <span className="tabular-nums">{duracaoEmMinutos(ligacao.duration_seconds)}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SeloDeQuem ligacao={ligacao} />
          {/* O desfecho, quando alguém (a IA ou a pessoa) o registrou; senão, o estado da ligação. */}
          {resultadoDaIa && ROTULO_DO_RESULTADO[resultadoDaIa] ? (
            <Badge variant="success">{t(ROTULO_DO_RESULTADO[resultadoDaIa])}</Badge>
          ) : resultadoDaPessoa && ROTULO_DO_RESULTADO_DA_PESSOA[resultadoDaPessoa] ? (
            <Badge variant="success">{t(ROTULO_DO_RESULTADO_DA_PESSOA[resultadoDaPessoa])}</Badge>
          ) : (
            <Badge variant={TOM_DO_STATUS[ligacao.status]}>{t(STATUS_LABEL[ligacao.status])}</Badge>
          )}
        </div>
      </div>

      {ligacao.ligacao_ia && <LigacaoDaIa ligacao={ligacao.ligacao_ia} />}
      {((ligacao.handled_by === "human" && ligacao.ligacao_humana) ||
        ligacao.canal === "whatsapp") && <LigacaoDaPessoa ligacao={ligacao} />}

      {(ligacao.handled_by === "ai" || (ligacao.transcript?.length ?? 0) > 0) && (
        <section className="border-t border-border pt-4">
          <h4 className="text-[15px] font-semibold text-foreground lg:text-sm">
            {t("Transcrição")}
          </h4>
          {ligacao.transcript && ligacao.transcript.length > 0 ? (
            <div className="mt-3 flex flex-col gap-2.5">
              {ligacao.transcript.map((turn, i) => {
                const daCasa = turn.speaker === "agent" || turn.speaker === "equipe";
                return (
                  <div key={i} className="flex items-start gap-2.5">
                    <span
                      className={cn(
                        "mt-1.5 w-16 shrink-0 truncate rounded-full px-2 py-1 text-center text-xs font-medium",
                        daCasa
                          ? "bg-accent-soft text-accent-700"
                          : "bg-surface-elevated text-muted-foreground",
                      )}
                    >
                      {turn.speaker === "agent"
                        ? t("IA")
                        : turn.speaker === "equipe"
                          ? t("Equipe")
                          : nome}
                    </span>
                    <p
                      className={cn(
                        "min-w-0 flex-1 rounded-2xl px-4 py-2.5 text-[15px] leading-snug break-words lg:text-sm",
                        daCasa
                          ? "bg-accent-soft text-foreground"
                          : "bg-surface text-foreground ring-1 ring-border ring-inset",
                      )}
                    >
                      {turn.text || (
                        <span className="text-muted-foreground italic">
                          {t("(sem áudio detectado)")}
                        </span>
                      )}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-6 text-center text-[15px] text-muted-foreground lg:text-sm">
              {t("Sem transcrição pra esta chamada.")}
            </p>
          )}
        </section>
      )}
    </Card>
  );
}

/** Uma ligação na lista: quem é, quando, quem conduziu, como terminou e quanto durou. */
function LinhaDaLigacao({
  ligacao,
  selecionada,
  compacta = false,
  aoAbrir,
}: {
  ligacao: CallRow;
  selecionada?: boolean;
  /** Na coluna estreita ao lado da ligação aberta: só quem conduziu e a duração. */
  compacta?: boolean;
  aoAbrir: (ligacao: CallRow) => void;
}) {
  const t = useT();
  const idioma = useTagDeIdioma();
  const nome = counterpartLabel(ligacao);
  return (
    <LinhaDaLista
      inicio={<AvatarDoContato nome={nome} />}
      titulo={nome}
      descricao={
        <>
          {fmtDate(ligacao.started_at, idioma)} ·{" "}
          {ligacao.direction === "outbound" ? t("Saída") : t("Entrada")}
        </>
      }
      fim={
        <>
          <SeloDeQuem ligacao={ligacao} className={compacta ? undefined : "max-sm:hidden"} />
          {compacta ? null : (
            <Badge variant={TOM_DO_STATUS[ligacao.status]}>{t(STATUS_LABEL[ligacao.status])}</Badge>
          )}
          <span className={cn("w-10 text-right", !compacta && "max-sm:hidden")}>
            {duracaoEmMinutos(ligacao.duration_seconds)}
          </span>
        </>
      }
      selecionada={selecionada}
      onClick={() => aoAbrir(ligacao)}
    />
  );
}

export function CallsClient() {
  const t = useT();
  // A data segue o idioma de quem lê — `tests/unit/i18n-a-data-segue-o-idioma`
  // reprova `toLocaleString("pt-BR")` fixo.
  const idioma = useTagDeIdioma();
  const { data: calls, isLoading, isError, refetch } = useCallsQuery();
  const [selected, setSelected] = useState<CallRow | null>(null);
  const [quem, setQuem] = useState<FiltroDeQuem>("todas");
  // `?ligacao=<id>` abre a ligação: a tela de campanhas aponta para cá (6.6, parte 2).
  const ligacaoDoLink = useSearchParams().get("ligacao");
  const [fechouALigacaoDoLink, setFechouALigacaoDoLink] = useState(false);
  const daLigacaoDoLink =
    !fechouALigacaoDoLink && ligacaoDoLink
      ? (calls?.find((c) => c.id === ligacaoDoLink) ?? null)
      : null;
  const aberta = selected ?? daLigacaoDoLink;

  // As campanhas são de gerente para cima, como as ligações: só pede depois que
  // a lista de ligações veio, para quem a rota recusa não tomar dois 403.
  const campanhas = useQuery({
    queryKey: ["campanhas-de-ligacao"],
    enabled: calls !== undefined,
    queryFn: async () =>
      (await apiClient.get<{ data: CampanhaDaLista[] }>("/api/v1/ligacao-ia/campanhas")).data,
  });

  const lista = calls ?? [];
  const filtradas = lista.filter((c) =>
    quem === "ia" ? c.handled_by !== "human" : quem === "equipe" ? c.handled_by !== "ai" : true,
  );
  const resumo = resumoDaSemana(lista);
  const maiorDia = Math.max(1, ...resumo.porDia.map((d) => d.total));
  const nomeDoDia = new Intl.DateTimeFormat(idioma, { weekday: "short" });
  const falhaDosNumeros = isError ? t("Não deu para ler agora.") : undefined;
  // Só quando a lista veio cheia: o número é das 50 mais recentes, não da semana toda.
  const avisoDeCorte = resumo.cortada
    ? t("Só as {n} ligações mais recentes entram na conta.").replace("{n}", String(TETO_DA_LISTA))
    : undefined;

  function fechar() {
    setSelected(null);
    setFechouALigacaoDoLink(true);
  }

  const noCabecalho = (
    <NoCabecalho>
      {/* No celular o cabeçalho leva só o "+": as campanhas se abrem pelo
          cartão "Campanhas de ligação" da própria tela. */}
      <Button asChild variant="outline" className="max-md:hidden">
        <Link href="/app/calls/campanhas" prefetch={false}>
          <Phone aria-hidden /> <span>{t("Campanhas de ligação")}</span>
        </Link>
      </Button>
      <DialerDialog />
    </NoCabecalho>
  );

  if (aberta) {
    return (
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4">
        <h2 className="sr-only">{t("Chamadas")}</h2>
        {noCabecalho}
        <div>
          <button
            type="button"
            onClick={fechar}
            className="inline-flex min-h-11 items-center gap-1 rounded-full text-sm font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-0"
          >
            <CaretLeft size={14} aria-hidden />
            {t("Painel de ligações")}
          </button>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          {/* No celular fica só a ligação aberta; a lista volta pelo "Painel de ligações". */}
          <ListaAgrupada className="max-lg:hidden" aria-label={t("Últimas ligações")}>
            {lista.map((call) => (
              <LinhaDaLigacao
                key={call.id}
                ligacao={call}
                compacta
                selecionada={call.id === aberta.id}
                aoAbrir={setSelected}
              />
            ))}
          </ListaAgrupada>
          <DetalheDaLigacao ligacao={aberta} />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4">
      <h2 className="sr-only">{t("Chamadas")}</h2>
      {noCabecalho}

      {/* No celular os números vêm ANTES da lista (revisão de 19/11/2026):
          os dois são `order-first`, e entre iguais vale a ordem do código. Com
          a lista vazia em cima, o cartão de 395px empurrava os quatro números
          para fora da primeira tela, e eles pulavam 185px quando o esqueleto
          virava o vazio. */}
      <div className="grid grid-cols-2 gap-3 max-md:order-first xl:grid-cols-4">
        <CartaoDeNumero
          rotulo={t("Ligações na semana")}
          icone={Phone}
          valor={String(resumo.total)}
          apoio={avisoDeCorte ?? t("Últimos 7 dias")}
          carregando={isLoading}
          falhou={falhaDosNumeros}
        />
        <CartaoDeNumero
          rotulo={t("Atendidas")}
          icone={CheckCircle}
          valor={resumo.percentualAtendidas == null ? "—" : `${resumo.percentualAtendidas}%`}
          apoio={t("{n} de {total} encerradas")
            .replace("{n}", String(resumo.atendidas))
            .replace("{total}", String(resumo.encerradas))}
          carregando={isLoading}
          falhou={falhaDosNumeros}
        />
        <CartaoDeNumero
          rotulo={t("Tempo médio")}
          icone={Clock}
          valor={duracaoEmMinutos(resumo.tempoMedioSegundos)}
          apoio={t("Das ligações atendidas")}
          carregando={isLoading}
          falhou={falhaDosNumeros}
        />
        <CartaoDeNumero
          rotulo={t("Feitas pela IA")}
          icone={Sparkle}
          valor={String(resumo.daIa)}
          apoio={
            resumo.notaMedia == null
              ? t("Sem nota nesta semana")
              : t("Nota média {n} de 10").replace("{n}", String(resumo.notaMedia).replace(".", ","))
          }
          carregando={isLoading}
          falhou={falhaDosNumeros}
        />
      </div>

      {/* O gráfico mais estreito que as campanhas, como no desenho aprovado
          (revisão de 18/11/2026): era meio a meio. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* `flex flex-col` + `flex-1` no gráfico: a altura da linha vem do
            cartão das campanhas ao lado, e o gráfico de 160px fixos deixava
            meio cartão vazio embaixo (revisão de 19/11/2026). 160px é o piso. */}
        <Card className="flex flex-col p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Ligações por dia")}</h3>
          {isLoading ? (
            <Skeleton className="mt-4 min-h-40 w-full flex-1 rounded-lg" />
          ) : (
            <ol className="mt-4 grid min-h-40 flex-1 grid-cols-7 items-end gap-2 sm:gap-3">
              {resumo.porDia.map(({ dia, total }) => (
                <li
                  key={dia.getTime()}
                  className="flex h-full min-w-0 flex-col items-center justify-end gap-1"
                >
                  <span className="text-[13px] font-medium text-foreground tabular-nums">
                    {total}
                  </span>
                  {/* A altura é a proporção do dia mais cheio; o piso mantém a barra do dia vazio à vista. */}
                  <span
                    aria-hidden
                    className={cn(
                      "w-full max-w-12 rounded-md",
                      total > 0 ? "bg-accent-500" : "bg-trilho",
                    )}
                    style={{ height: `${Math.max(4, Math.round((total / maiorDia) * 100))}%` }}
                  />
                  <span className="text-[13px] text-muted-foreground">
                    {nomeDoDia.format(dia).replace(".", "")}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("Campanhas de ligação")}</h3>
            {/* No computador a mesma porta está no cabeçalho. */}
            <Link
              href="/app/calls/campanhas"
              prefetch={false}
              className="inline-flex min-h-11 shrink-0 items-center text-[15px] font-medium text-accent hover:underline md:hidden lg:text-sm"
            >
              {t("Ver todas")}
            </Link>
          </div>
          <ListaAgrupada
            semCartao
            className="-mx-4 mt-2"
            carregando={isLoading || campanhas.isLoading}
            linhasNoEsqueleto={2}
            vazio={
              isError || campanhas.isError ? (
                <p className="px-4 py-6 text-[15px] leading-snug text-muted-foreground lg:text-sm">
                  {t("Não deu para ler as campanhas agora.")}
                </p>
              ) : (
                // Estado vazio inteiro (ícone, frase e a ação que resolve), como
                // o "Nenhuma chamada ainda" logo abaixo. Secundário: o botão
                // principal da tela é "Nova ligação", no cabeçalho.
                // Telefone que sai, não o megafone (que é o ícone de Divulgar).
                <EmptyState
                  icon={PhoneOutgoing}
                  headline="Nenhuma campanha ainda."
                  secondary={{ label: t("Criar campanha"), href: "/app/calls/campanhas" }}
                />
              )
            }
          >
            {(campanhas.data ?? []).slice(0, 4).map((c) => (
              <LinhaDaLista
                key={c.id}
                href={`/app/calls/campanhas?campanha=${c.id}`}
                inicio={
                  <span className="grid size-10 place-items-center rounded-lg bg-accent-soft text-accent-700">
                    <Phone size={20} aria-hidden />
                  </span>
                }
                titulo={c.nome}
                descricao={t(ROTULO_DO_MOTIVO[c.motivo])}
                fim={
                  <Badge variant={TOM_DA_CAMPANHA[c.situacao] ?? "neutral"}>
                    {t(ROTULO_DA_CAMPANHA[c.situacao] ?? c.situacao)}
                  </Badge>
                }
              />
            ))}
          </ListaAgrupada>
        </Card>
      </div>

      {/* No celular a lista sobe para logo abaixo dos números, antes do
          gráfico (revisão de 18/11/2026: ela só aparecia depois de rolar mais
          de uma tela). Desde 19/11 os números ficam acima dela. */}
      <Card className="p-5 max-md:order-first">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Últimas ligações")}</h3>
          <ControleSegmentado
            rotulo={t("Quem ligou")}
            valor={quem}
            onMudar={setQuem}
            opcoes={[
              { id: "todas", rotulo: t("Todas") },
              { id: "ia", rotulo: t("IA") },
              { id: "equipe", rotulo: t("Equipe") },
            ]}
          />
        </div>
        {isError ? (
          <div role="alert" className="py-8 text-center">
            <p className="text-[15px] font-semibold text-foreground lg:text-sm">
              {t("Não foi possível carregar as ligações.")}
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              {t("Tentar de novo")}
            </Button>
          </div>
        ) : (
          <ListaAgrupada
            semCartao
            className="-mx-4 mt-2"
            carregando={isLoading}
            // 3 e não 6: no celular a lista mora entre os números e o gráfico,
            // e o esqueleto alto que encolhia para o vazio empurrava o gráfico
            // (CLS 0,102 medido em 20/11/2026).
            linhasNoEsqueleto={3}
            vazio={
              lista.length === 0 ? (
                <EmptyState
                  icon={Phone}
                  headline="Nenhuma chamada ainda."
                  subcopy="Use Nova ligação para a IA ligar para um número. As ligações da equipe também aparecem aqui."
                />
              ) : (
                <p className="px-4 py-8 text-center text-[15px] text-muted-foreground lg:text-sm">
                  {t("Nenhuma ligação neste filtro.")}
                </p>
              )
            }
          >
            {filtradas.map((call) => (
              <LinhaDaLigacao key={call.id} ligacao={call} aoAbrir={setSelected} />
            ))}
          </ListaAgrupada>
        )}
      </Card>

      <Card className="p-5">
        <GravarETranscrever />
      </Card>
    </div>
  );
}
