"use client";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useTelefoneExemplo } from "@/hooks/contacts/useTelefoneExemplo";
import { useT } from "@/hooks/i18n/useT";
import { useCallsQuery, useDialCall, type CallRow } from "@/hooks/calls/useCallsQuery";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import {
  MENSAGEM_DE_NAO_LIGAR,
  ROTULO_DO_MOTIVO,
  ROTULO_DO_RESULTADO,
  type MotivoDaLigacao,
  type MotivoDeNaoLigar,
  type ResultadoDaLigacao,
} from "@/lib/voice/ligacao-ia/missao";
import { GravarETranscrever } from "./_gravar-e-transcrever";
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

function fmtDuration(seconds: number | null): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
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
        <Button>{t("Nova ligação")}</Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{t("Nova ligação")}</DialogTitle>
            <DialogDescription>
              {t("A IA liga para esse número e conduz a chamada. Para falar você mesmo, use o botão Eu ligo na ficha do negócio.")}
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
    <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-3 text-sm" data-testid="ligacao-da-ia">
      <p>
        <span className="text-muted-foreground">{t("Motivo")}:</span> {t(ROTULO_DO_MOTIVO[motivo] ?? "")}
      </p>
      {resultado && ROTULO_DO_RESULTADO[resultado] && (
        <p>
          <span className="text-muted-foreground">{t("Resultado")}:</span> {t(ROTULO_DO_RESULTADO[resultado])}
        </p>
      )}
      {recusa && MENSAGEM_DE_NAO_LIGAR[recusa] && <p className="text-muted-foreground">{t(MENSAGEM_DE_NAO_LIGAR[recusa])}</p>}
      {ligacao.resumo && <p className="break-words">{ligacao.resumo}</p>}
      {ligacao.avaliacao?.nota != null && (
        <div className="flex flex-col gap-0.5">
          <p>
            <span className="text-muted-foreground">{t("Nota da IA")}:</span> <span className="tabular-nums">{ligacao.avaliacao.nota}/10</span>
          </p>
          {ligacao.avaliacao.ponto_forte && (
            <p className="break-words">
              <span className="text-muted-foreground">{t("Ponto forte")}:</span> {ligacao.avaliacao.ponto_forte}
            </p>
          )}
          {ligacao.avaliacao.ponto_fraco && (
            <p className="break-words">
              <span className="text-muted-foreground">{t("A melhorar")}:</span> {ligacao.avaliacao.ponto_fraco}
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
    <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-sm" data-testid="ligacao-da-pessoa">
      {recusa && MENSAGEM_DA_RECUSA[recusa] && <p className="text-muted-foreground">{t(MENSAGEM_DA_RECUSA[recusa])}</p>}
      {h?.sem_retorno && <p className="text-muted-foreground">{t("A API4COM não devolveu o resultado desta ligação.")}</p>}
      {resultado && ROTULO_DO_RESULTADO_DA_PESSOA[resultado] ? (
        <p>
          <span className="text-muted-foreground">{t("Resultado")}:</span> {t(ROTULO_DO_RESULTADO_DA_PESSOA[resultado])}
        </p>
      ) : (
        h && !recusa && !h.sem_retorno && ligacao.status !== "ringing" && ligacao.status !== "in_progress" && (
          <p className="text-muted-foreground">{t("Quem ligou ainda não marcou como foi.")}</p>
        )
      )}
      {h?.anotacao && <p className="whitespace-pre-wrap break-words">{h.anotacao}</p>}
      {ligacao.transcricao && ligacao.transcricao !== "pronta" && FRASE_DA_TRANSCRICAO[ligacao.transcricao] && (
        <p className="text-muted-foreground">{t(FRASE_DA_TRANSCRICAO[ligacao.transcricao] ?? "")}</p>
      )}
      {ligacao.tem_gravacao && (
        <div className="grid gap-1">
          <span className="text-muted-foreground">{t("Gravação")}</span>
          {/* O áudio passa pelo servidor: o endereço da API4COM abre sem senha. */}
          <audio controls preload="none" className="w-full" src={`/api/v1/calls/${ligacao.id}/gravacao`} />
        </div>
      )}
    </div>
  );
}

export function CallsClient() {
  const t = useT();
  // A data segue o idioma de quem lê — `tests/unit/i18n-a-data-segue-o-idioma`
  // reprova `toLocaleString("pt-BR")` fixo.
  const idioma = useTagDeIdioma();
  const { data: calls, isLoading } = useCallsQuery();
  const [selected, setSelected] = useState<CallRow | null>(null);
  // `?ligacao=<id>` abre a ligação: a tela de campanhas aponta para cá (6.6, parte 2).
  const ligacaoDoLink = useSearchParams().get("ligacao");
  const [fechouALigacaoDoLink, setFechouALigacaoDoLink] = useState(false);
  const daLigacaoDoLink = !fechouALigacaoDoLink && ligacaoDoLink ? (calls?.find((c) => c.id === ligacaoDoLink) ?? null) : null;
  const aberta = selected ?? daLigacaoDoLink;

  return (
    <div className="flex h-full flex-col gap-6 p-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Chamadas")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("Histórico das ligações da IA e das ligações feitas pela equipe no CRM.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <Link href="/app/calls/campanhas">{t("Campanhas de ligação")}</Link>
          </Button>
          <DialerDialog />
        </div>
      </header>

      <GravarETranscrever />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Data")}</TableHead>
                <TableHead>{t("Direção")}</TableHead>
                <TableHead>{t("Quem é")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead>{t("Atendido por")}</TableHead>
                <TableHead>{t("Duração")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(calls ?? []).map((call) => (
                <TableRow
                  key={call.id}
                  className="cursor-pointer"
                  onClick={() => setSelected(call)}
                >
                  <TableCell>{fmtDate(call.started_at, idioma)}</TableCell>
                  <TableCell>{call.direction === "outbound" ? t("Saída") : t("Entrada")}</TableCell>
                  <TableCell className="font-medium">{counterpartLabel(call)}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{t(STATUS_LABEL[call.status])}</Badge>
                  </TableCell>
                  <TableCell>{call.handled_by === "ai" ? t("IA") : t("Humano")}</TableCell>
                  <TableCell>{fmtDuration(call.duration_seconds)}</TableCell>
                </TableRow>
              ))}
              {(calls ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    {t("Nenhuma chamada ainda.")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Card>

      <Dialog
        open={!!aberta}
        onOpenChange={(open) => {
          if (open) return;
          setSelected(null);
          setFechouALigacaoDoLink(true);
        }}
      >
        <DialogContent className="max-w-lg">
          {aberta && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {t("Chamada com")} {counterpartLabel(aberta)}
                </DialogTitle>
                <DialogDescription>
                  {fmtDate(aberta.started_at, idioma)} ·{" "}
                  {aberta.direction === "outbound" ? t("Saída") : t("Entrada")} ·{" "}
                  {t(STATUS_LABEL[aberta.status])}
                </DialogDescription>
              </DialogHeader>
              {aberta.ligacao_ia && <LigacaoDaIa ligacao={aberta.ligacao_ia} />}
              {((aberta.handled_by === "human" && aberta.ligacao_humana) || aberta.canal === "whatsapp") && <LigacaoDaPessoa ligacao={aberta} />}
              {(aberta.handled_by === "ai" || (aberta.transcript?.length ?? 0) > 0) && <ScrollArea className="max-h-[60vh] pr-4">
                {aberta.transcript && aberta.transcript.length > 0 ? (
                  <div className="flex flex-col gap-3 py-2">
                    {aberta.transcript.map((turn, i) => (
                      <div
                        key={i}
                        className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                          turn.speaker === "agent" || turn.speaker === "equipe"
                            ? "self-start bg-muted"
                            : "self-end bg-primary text-primary-foreground"
                        }`}
                      >
                        <div className="mb-1 text-xs opacity-70">
                          {turn.speaker === "agent"
                            ? t("IA")
                            : turn.speaker === "equipe"
                              ? t("Equipe")
                              : counterpartLabel(aberta)}
                        </div>
                        {turn.text || <span className="italic opacity-60">{t("(sem áudio detectado)")}</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    {t("Sem transcrição pra esta chamada.")}
                  </p>
                )}
              </ScrollArea>}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
