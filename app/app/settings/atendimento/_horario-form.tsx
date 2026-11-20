"use client";
/**
 * O horário de funcionamento e a resposta de fora do horário: a porta de
 * `settings.horario_atendimento`. A regra mora em `lib/atendimento/horario/`; a
 * gravação, em `/api/v1/settings/horario-atendimento`.
 */
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { ConfigForaDoHorario, IntervaloDoDia } from "@/lib/atendimento/horario/config";
import { FUSOS_OFERECIDOS, cidadeDoFuso } from "@/lib/tempo/fusos";
import { LinhaDeChave } from "./_pecas";

const NOMES_DOS_DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const INTERVALO_NOVO: IntervaloDoDia = { inicio: "08:00", fim: "18:00" };

export function HorarioForm({
  initial,
  fuso,
  canaisEmTeste,
}: {
  initial: ConfigForaDoHorario;
  fuso: string;
  /** Há número em modo de teste: ali só os números de teste recebem a resposta. */
  canaisEmTeste: boolean;
}) {
  const t = useT();
  const [form, setForm] = useState(initial);
  const [salvo, setSalvo] = useState(initial);
  const [isPending, startTransition] = useTransition();
  const sujo = JSON.stringify(form) !== JSON.stringify(salvo);
  const fusoDaLista = FUSOS_OFERECIDOS.find((f) => f.codigo === fuso);
  const nomeDoFuso = fusoDaLista
    ? t(fusoDaLista.rotulo).replace(/\s*\(.*\)$/, "")
    : cidadeDoFuso(fuso);

  const horarioTorto = form.dias.some((d) => d !== null && d.inicio >= d.fim);
  const faltaTexto = form.ativo && !form.texto.trim();
  const faltaDia = form.ativo && form.dias.every((d) => d === null);

  function trocarDia(indice: number, dia: IntervaloDoDia | null) {
    setForm((f) => ({ ...f, dias: f.dias.map((d, i) => (i === indice ? dia : d)) }));
  }

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/horario-atendimento", form);
        setSalvo(form);
        toast.success(t("Horário de funcionamento salvo."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-4" data-testid="form-horario">
      <Card className="space-y-4 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao">{t("Horário de funcionamento")}</h3>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t(
              "Ligada, quem escreve fora do horário recebe o texto abaixo uma vez a cada período fechado, inclusive de madrugada. Vale para conversas que o agente de IA não atende: onde há agente, ele usa o aviso dele. Grupos, contatos bloqueados, anonimizados e pessoais não recebem, nem quem pediu para sair.",
            )}
          </p>
        </div>
        <LinhaDeChave
          id="horario-ativo"
          testid="horario-ativo"
          titulo={t("Responder quem escreve fora do horário")}
          ligada={form.ativo}
          desligada={isPending}
          aoMudar={(ativo) => setForm((f) => ({ ...f, ativo }))}
        />

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("Dias e horários")}</legend>
          <p className="text-xs text-muted-foreground">
            {/* "São Paulo", não "America/Sao_Paulo" (revisão de 19/11/2026). */}
            {t("Fuso da empresa")}: {nomeDoFuso}. {t("Dia desmarcado fica fechado.")}
          </p>
          {form.dias.map((dia, indice) => {
            const nome = t(NOMES_DOS_DIAS[indice]!);
            return (
              // No celular o dia ocupa a linha dele e as duas horas vão numa grade
              // embaixo: em fila, 428px num cartão de 326px quebravam o "fecha
              // às" sozinho embaixo da caixa (revisão de 19/11/2026). A caixa
              // ganha a linha inteira como alvo de 44px.
              <div
                key={indice}
                className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 sm:flex sm:flex-wrap sm:gap-2"
                data-testid={`horario-dia-${indice}`}
              >
                <label
                  className={`flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:min-h-0 sm:w-32 ${dia ? "col-span-3" : "col-span-2"}`}
                >
                  <input
                    type="checkbox"
                    checked={dia !== null}
                    disabled={isPending}
                    aria-label={nome}
                    onChange={(e) => trocarDia(indice, e.target.checked ? INTERVALO_NOVO : null)}
                    className="h-4 w-4 accent-primary"
                  />
                  {nome}
                </label>
                {dia ? (
                  <>
                    <Input
                      type="time"
                      className="w-full sm:w-32"
                      aria-label={`${nome}: ${t("abre às")}`}
                      value={dia.inicio}
                      disabled={isPending}
                      onChange={(e) => trocarDia(indice, { ...dia, inicio: e.target.value })}
                    />
                    <span className="text-xs text-muted-foreground">{t("até")}</span>
                    <Input
                      type="time"
                      className="w-full sm:w-32"
                      aria-label={`${nome}: ${t("fecha às")}`}
                      value={dia.fim}
                      disabled={isPending}
                      onChange={(e) => trocarDia(indice, { ...dia, fim: e.target.value })}
                    />
                  </>
                ) : (
                  <span className="justify-self-end text-xs text-muted-foreground">
                    {t("Fechado")}
                  </span>
                )}
              </div>
            );
          })}
          {horarioTorto ? (
            <p className="text-xs text-destructive">
              {t("O horário de abertura precisa vir antes do de fechamento.")}
            </p>
          ) : null}
        </fieldset>

        <div className="space-y-1">
          <Label htmlFor="horario-texto">{t("Texto da resposta")}</Label>
          <Textarea
            id="horario-texto"
            rows={3}
            maxLength={1000}
            value={form.texto}
            disabled={isPending}
            placeholder={t(
              "Recebemos sua mensagem. Nosso atendimento volta no próximo dia útil, às 8h.",
            )}
            onChange={(e) => setForm((f) => ({ ...f, texto: e.target.value }))}
          />
        </div>

        {canaisEmTeste ? (
          <p
            className="rounded-lg bg-warning-bg p-3 text-xs text-warning-fg"
            data-testid="horario-aviso-teste"
          >
            {t(
              "Há número em modo de teste: nele, só os números de teste recebem mensagens automáticas. Para valer para todos os clientes, tire o número do modo de teste em Conexões.",
            )}
          </p>
        ) : null}
        {/* O salvar mora dentro do cartão que ele grava, à direita, atrás de um
            fio (DESIGN §22; revisão de 19/11/2026). Solto entre os cartões ele
            parecia pertencer ao título da seção seguinte. `flex-row-reverse`
            põe o aviso à esquerda do botão sem mudar a ordem do Tab. */}
        <div className="flex flex-row-reverse flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button
            type="submit"
            disabled={isPending || !sujo || horarioTorto || faltaTexto || faltaDia}
          >
            {isPending ? t("Salvando…") : t("Salvar horário")}
          </Button>
          {faltaTexto ? (
            <span className="text-xs text-destructive">
              {t("Escreva o texto da resposta para poder ligar.")}
            </span>
          ) : faltaDia ? (
            <span className="text-xs text-destructive">
              {t("Abra pelo menos um dia da semana para poder ligar.")}
            </span>
          ) : sujo ? (
            <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span>
          ) : null}
        </div>
      </Card>
    </form>
  );
}
