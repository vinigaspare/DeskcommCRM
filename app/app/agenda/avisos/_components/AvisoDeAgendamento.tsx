"use client";
/**
 * "AVISO DE AGENDAMENTO" — a tela que liga o aviso, escolhe para onde ele vai
 * e prova que ele sai.
 *
 * O desenho é o da tela do aviso de caso
 * (`app/app/ai/cases/avisos/_components/AvisoNoWhatsApp.tsx`):
 *
 * - **o formulário renasce por `key`** quando o servidor confirma a gravação,
 *   e não por `useEffect` (o ESLint acusa `setState` em cascata);
 * - **`aviso_numero_de_cliente` é uma pergunta**, mostrada com a consequência
 *   e reenviada com a confirmação;
 * - **o teste manda de verdade**, com o preço escrito antes do clique.
 *
 * O que é próprio desta tela é a opção "usar o mesmo número do aviso de caso",
 * que vem marcada quando o aviso de caso já tem número. Ela é uma REFERÊNCIA:
 * trocar o número do aviso de caso troca também o destino destes avisos.
 *
 * O seletor filtra por CAPACIDADE (`aceitaMensagemLivre`), nunca por provedor —
 * `pnpm lint:channels` reprova nome de provedor fora de `lib/channels/`.
 */
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  useAvisoDeAgendamento,
  useSalvarAvisoDeAgendamento,
  useTestarAvisoDeAgendamento,
} from "@/hooks/agenda/useAvisoDeAgendamento";
import { useTelefoneExemplo } from "@/hooks/contacts/useTelefoneExemplo";
import { useT } from "@/hooks/i18n/useT";
import type { EstadoDaTelaDoAvisoDeAgendamento } from "@/lib/agenda/tela-do-aviso-de-agendamento";
import {
  FRASE_DO_STATUS_DE_AGENDAMENTO,
  type StatusDaEntregaDeAgendamento,
} from "@/lib/agenda/vocabulario-do-aviso-de-agendamento";
import { ApiError } from "@/lib/api/types";
import { normalizarTelefoneDeAviso, telefoneDeAvisoValido } from "@/lib/escalacao/estado-do-aviso";
import { FRASE_DO_ERRO_DO_AVISO } from "@/lib/escalacao/vocabulario-do-aviso";
import { Bell, Check, CheckCircle, PaperPlaneTilt, WarningOctagon } from "@/lib/ui/icons";

const FRASE_DO_ESPACAMENTO =
  "Este número mandou uma mensagem agora há pouco. O WhatsApp exige um intervalo entre elas — tente de novo em alguns segundos.";

const TITULO_DO_EVENTO: Record<string, string> = {
  "appointment.created": "Novo agendamento",
  "appointment.rescheduled": "Remarcado",
  "appointment.cancelled": "Cancelado",
};

interface Rascunho {
  usaNumeroDoCaso: boolean;
  canal: string;
  telefone: string;
  ligado: boolean;
}

function rascunhoDoEstado(estado: EstadoDaTelaDoAvisoDeAgendamento): Rascunho {
  if (!estado.config) {
    return {
      usaNumeroDoCaso: estado.aviso_de_caso !== null,
      canal: "",
      telefone: "",
      ligado: false,
    };
  }
  return {
    usaNumeroDoCaso: estado.config.usa_numero_do_aviso_de_caso,
    canal: estado.config.channel_session_id ?? "",
    telefone: estado.config.telefone ?? "",
    ligado: estado.config.ligado,
  };
}

/** As duas colunas da tela: o formulário e, ao lado, os últimos avisos. */
const GRADE = "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]";

export function AvisoDeAgendamento() {
  const t = useT();
  const { data: estado, isLoading, error, refetch, isFetching } = useAvisoDeAgendamento();

  if (isLoading) {
    // O esqueleto tem as duas colunas do que chega, na mesma altura.
    return (
      <div className={GRADE} aria-busy>
        <Skeleton className="h-[30rem] w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !estado) {
    return (
      <Card className="flex flex-col items-start gap-3 p-4 sm:p-5" role="alert">
        <div className="flex items-start gap-3">
          <WarningOctagon className="mt-0.5 h-5 w-5 shrink-0 text-destructive" weight="duotone" />
          <p className="text-[15px] leading-snug lg:text-sm">
            {t(
              "Não foi possível abrir esta tela agora. Atualize a página; se continuar, avise quem instalou o sistema.",
            )}
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
          {t("Tentar de novo")}
        </Button>
      </Card>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* A frase que explica a tela é texto da página, abaixo do cabeçalho
          (base E), e não a primeira linha do cartão do formulário. */}
      <p className="max-w-3xl text-[15px] leading-normal text-muted-foreground lg:text-sm">
        {t(
          "Receba no WhatsApp cada horário marcado, remarcado ou cancelado, e às 7h o resumo do dia.",
        )}
      </p>
      <div className={GRADE}>
        <FormularioDoAviso
          key={estado.config?.atualizado_em ?? "sem-configuracao"}
          estado={estado}
        />
        <EntregasDoAviso estado={estado} />
      </div>
    </div>
  );
}

function FormularioDoAviso({ estado }: { estado: EstadoDaTelaDoAvisoDeAgendamento }) {
  const t = useT();
  const salvar = useSalvarAvisoDeAgendamento();
  const testar = useTestarAvisoDeAgendamento();
  const telefoneExemplo = useTelefoneExemplo();
  const [rascunho, setRascunho] = useState<Rascunho>(() => rascunhoDoEstado(estado));
  const [confirmarContato, setConfirmarContato] = useState<string | null>(null);

  const oferecidas = estado.conexoes.filter((c) => c.aceitaMensagemLivre);
  const temAvisoDeCaso = estado.aviso_de_caso !== null;
  const usaCaso = rascunho.usaNumeroDoCaso && temAvisoDeCaso;
  const telefoneOk = telefoneDeAvisoValido(rascunho.telefone);
  const destinoOk = usaCaso || (oferecidas.some((c) => c.id === rascunho.canal) && telefoneOk);
  const podeSalvar = destinoOk && !salvar.isPending;
  const jaSalvo = estado.config !== null;
  const conexaoDoCaso = estado.conexoes.find(
    (c) => c.id === estado.aviso_de_caso?.channel_session_id,
  );

  async function enviar(confirma: boolean) {
    try {
      await salvar.mutateAsync({
        usa_numero_do_aviso_de_caso: usaCaso,
        ...(usaCaso ? {} : { channel_session_id: rascunho.canal, telefone: rascunho.telefone }),
        ligado: rascunho.ligado,
        ...(confirma ? { confirma_contato: true } : {}),
      });
      setConfirmarContato(null);
      toast.success(t("Aviso salvo."));
    } catch (erro) {
      if (erro instanceof ApiError && erro.code === "aviso_numero_de_cliente") {
        setConfirmarContato(erro.message);
        return;
      }
      toast.error(
        erro instanceof ApiError
          ? erro.message
          : t("Não foi possível salvar o aviso. Tente de novo."),
      );
    }
  }

  async function mandarTeste() {
    try {
      const r = await testar.mutateAsync();
      if (r.enviado) {
        toast.success(t("Aviso de teste enviado. Confira o WhatsApp desse número."));
        return;
      }
      const codigo = r.codigo;
      toast.error(
        codigo === "espacamento"
          ? t(FRASE_DO_ESPACAMENTO)
          : codigo && codigo in FRASE_DO_ERRO_DO_AVISO
            ? t(FRASE_DO_ERRO_DO_AVISO[codigo as keyof typeof FRASE_DO_ERRO_DO_AVISO])
            : t("O aviso de teste não saiu."),
      );
    } catch (erro) {
      toast.error(
        erro instanceof ApiError ? erro.message : t("Não foi possível mandar o teste agora."),
      );
    }
  }

  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5">
      {/* O botão principal mora no cabeçalho da casca. No celular ele mantém o
          nome: é a única ação da tela, e só o ícone (um círculo azul-claro de
          "✓", desligado) não dizia o que fazia. */}
      <NoCabecalho>
        {/* Desligado sem motivo era meio botão apagado e nenhuma pista. Botão
            desligado não recebe o ponteiro, então a dica mora no invólucro. */}
        <span
          className="inline-flex"
          title={destinoOk ? undefined : t("Escolha a conexão e um número completo para salvar.")}
        >
          <Button
            onClick={() => void enviar(false)}
            disabled={!podeSalvar}
            aria-label={t("Salvar")}
            data-testid="salvar-aviso-de-agendamento"
          >
            <Check aria-hidden className="md:hidden" />
            <span>{salvar.isPending ? t("Salvando…") : t("Salvar")}</span>
          </Button>
        </span>
      </NoCabecalho>

      <div className="flex items-start justify-between gap-4 pb-4">
        <div className="min-w-0 space-y-1">
          <Label
            htmlFor="usa-numero-do-caso"
            className="text-[15px] font-medium text-foreground lg:text-sm"
          >
            {t("Usar o mesmo número do aviso de caso")}
          </Label>
          <p
            className="text-[13px] leading-snug text-muted-foreground"
            data-testid="numero-do-caso"
          >
            {temAvisoDeCaso
              ? `${t("Os avisos vão para")} ${estado.aviso_de_caso?.destino_mascarado}${
                  conexaoDoCaso ? `, ${t("enviados por")} ${conexaoDoCaso.nome}` : ""
                }. ${t("Se você trocar esse número no aviso de caso, estes avisos acompanham.")}`
              : t(
                  "O aviso de caso ainda não tem número. Escolha abaixo um número só para a agenda.",
                )}
          </p>
        </div>
        <Switch
          id="usa-numero-do-caso"
          className="mt-0.5"
          checked={usaCaso}
          disabled={!temAvisoDeCaso || salvar.isPending}
          onCheckedChange={(v) => setRascunho((r) => ({ ...r, usaNumeroDoCaso: v }))}
          aria-label={t("Usar o mesmo número do aviso de caso")}
        />
      </div>

      {!usaCaso ? (
        <div className="grid gap-4 border-t border-border py-4 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="conexao">{t("Conexão que envia os avisos")}</Label>
            <Select
              value={rascunho.canal}
              onValueChange={(v) => setRascunho((r) => ({ ...r, canal: v }))}
              disabled={oferecidas.length === 0}
            >
              <SelectTrigger id="conexao" className="w-full">
                <SelectValue placeholder={t("Escolha um número conectado")} />
              </SelectTrigger>
              <SelectContent>
                {oferecidas.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[13px] leading-snug text-muted-foreground">
              {oferecidas.length === 0
                ? t(
                    "Nenhum número conectado consegue mandar estes avisos. Conecte um WhatsApp em Conexões.",
                  )
                : t(
                    "Só aparecem aqui os números que conseguem mandar uma mensagem a qualquer hora.",
                  )}
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="telefone">{t("Número que recebe os avisos")}</Label>
            <Input
              id="telefone"
              inputMode="tel"
              className="w-full"
              placeholder={telefoneExemplo}
              value={rascunho.telefone}
              onChange={(e) =>
                setRascunho((r) => ({ ...r, telefone: normalizarTelefoneDeAviso(e.target.value) }))
              }
              aria-invalid={rascunho.telefone !== "" && !telefoneOk}
            />
            <p className="text-[13px] leading-snug text-muted-foreground">
              {t(
                "Comece pelo código do país. Um celular do Brasil fica assim: +55, DDD e o número.",
              )}
            </p>
            {rascunho.telefone !== "" && !telefoneOk ? (
              <p className="text-[13px] text-destructive" data-testid="telefone-invalido">
                {t("Esse número ainda não está completo.")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex items-start justify-between gap-4 border-t border-border py-4">
        <div className="min-w-0 space-y-1">
          <Label htmlFor="ligado" className="text-[15px] font-medium text-foreground lg:text-sm">
            {t("Receber avisos de agendamento no WhatsApp")}
          </Label>
          <p className="text-[13px] leading-snug text-muted-foreground">
            {t(
              "Chega o primeiro nome do cliente, o serviço, o dia e a hora, quem atende e de onde veio: IA, equipe ou Google Agenda.",
            )}
          </p>
        </div>
        <Switch
          id="ligado"
          className="mt-0.5"
          checked={rascunho.ligado}
          disabled={!destinoOk}
          onCheckedChange={(v) => setRascunho((r) => ({ ...r, ligado: v }))}
          aria-label={t("Receber avisos de agendamento no WhatsApp")}
        />
      </div>

      {/* Por que "Salvar" está desligado, à vista: o `title` do botão não
          aparece no dedo. */}
      {destinoOk ? null : (
        <p
          className="border-t border-border pt-4 text-[13px] leading-snug text-muted-foreground"
          data-testid="por-que-nao-salva"
        >
          {t("Escolha a conexão e um número completo para salvar.")}
        </p>
      )}

      {/* O silêncio da noite é regra fixa do sistema: aqui ele só é contado. */}
      <p className="border-t border-border py-4 text-[13px] leading-snug text-muted-foreground">
        {t(
          "Das 22h às 7h não sai aviso, para não acordar ninguém: o que for marcado nesse horário aparece no resumo das 7h. O horário é o da empresa.",
        )}
      </p>

      {confirmarContato ? (
        <div
          className="mb-4 flex flex-col gap-2 rounded-xl bg-error-bg p-3"
          data-testid="confirmar-numero-de-cliente"
        >
          <p className="text-sm font-medium">{confirmarContato}</p>
          <p className="text-[13px] leading-snug text-foreground">
            {t(
              "Esse número passa a ser só da equipe: o que ele mandar deixa de virar atendimento.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" size="sm" onClick={() => void enviar(true)}>
              {t("Usar mesmo assim")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmarContato(null)}>
              {t("Escolher outro número")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <Button
          variant="secondary"
          className="w-full text-accent"
          onClick={() => void mandarTeste()}
          disabled={!jaSalvo || testar.isPending}
        >
          <PaperPlaneTilt aria-hidden />
          {testar.isPending ? t("Enviando…") : t("Enviar teste")}
        </Button>
        {/* A nota vem logo abaixo do botão que ela explica; a linha de
            situação, vazia até o teste sair, ia antes e afastava os dois. */}
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t(
            "O teste manda uma mensagem de verdade e conta no limite diário desse número. Salve antes de testar.",
          )}
        </p>
        {/* Altura reservada: a confirmação chega depois e não pode empurrar o cartão. */}
        <p
          className="flex min-h-5 items-center gap-1 text-[13px] text-muted-foreground"
          aria-live="polite"
        >
          {testar.data?.enviado ? (
            <>
              <CheckCircle className="h-4 w-4 shrink-0" weight="duotone" aria-hidden />
              {t("Enviado para")} {testar.data.destinoMascarado}
            </>
          ) : null}
        </p>
      </div>
    </Card>
  );
}

/** No relógio da empresa; fuso inválido cai no do navegador em vez de quebrar a lista. */
function dataEHora(instante: Date, fuso: string): string {
  try {
    return instante.toLocaleString(undefined, {
      timeZone: fuso,
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return instante.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  }
}

function EntregasDoAviso({ estado }: { estado: EstadoDaTelaDoAvisoDeAgendamento }) {
  const t = useT();
  return (
    <Card
      className="flex min-w-0 flex-col p-4 sm:p-5"
      data-testid="entregas-do-aviso-de-agendamento"
    >
      <h2 className="ds-titulo-de-cartao text-foreground">{t("Últimos avisos")}</h2>
      {estado.entregas.length === 0 ? (
        <EmptyState
          icon={Bell}
          headline={t("Nenhum aviso ainda")}
          subcopy={t("Quando um horário for marcado com o aviso ligado, ele aparece aqui.")}
        />
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-border">
          {estado.entregas.map((e) => {
            const quando = new Date(e.enviado_em ?? e.created_at);
            const titulo =
              e.tipo === "resumo"
                ? t("Resumo do dia")
                : t(TITULO_DO_EVENTO[e.evento ?? ""] ?? "Aviso");
            const status = t(
              FRASE_DO_STATUS_DE_AGENDAMENTO[e.status as StatusDaEntregaDeAgendamento] ?? "Aviso",
            );
            const erro =
              e.erro_codigo && e.erro_codigo in FRASE_DO_ERRO_DO_AVISO
                ? t(FRASE_DO_ERRO_DO_AVISO[e.erro_codigo as keyof typeof FRASE_DO_ERRO_DO_AVISO])
                : null;
            return (
              <li key={e.id} className="flex flex-col gap-1 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                    {titulo}
                  </span>
                  <span className="shrink-0 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                    {dataEHora(quando, estado.fuso)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={erro ? "error" : "neutral"} className="whitespace-nowrap">
                    {status}
                  </Badge>
                  {e.destino_mascarado ? (
                    <span className="text-[13px] text-muted-foreground tabular-nums">
                      {e.destino_mascarado}
                    </span>
                  ) : null}
                </div>
                {erro ? (
                  <span className="text-[13px] leading-snug text-destructive">{erro}</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
