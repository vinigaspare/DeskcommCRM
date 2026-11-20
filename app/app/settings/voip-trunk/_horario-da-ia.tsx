"use client";
/**
 * NAUTILUS (6.6): o horário em que a IA pode ligar, e os limites dela.
 *
 * Lê e grava por `/api/v1/settings/ligacao-ia`. A régua é a do PATCH
 * (`ligacaoIaSchema`); conferir aqui antes do clique só serve para dizer o que
 * corrigir sem ida ao servidor. Uma pausa só na tela, que é o caso do plano
 * (almoço); o schema aceita até três para quem gravar pela API.
 */
import { useState, useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ligacaoIaSchema, type ConfigDaLigacaoIa } from "@/lib/voice/ligacao-ia/config";

const CHAVE = ["settings-ligacao-ia"] as const;
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
/** A semana na tela começa na segunda. O valor gravado continua o do dia (0 é domingo). */
const ORDEM_NA_TELA = [1, 2, 3, 4, 5, 6, 0] as const;
/** Uma linha do cartão: o nome à esquerda e o controle à direita. */
const LINHA =
  "flex flex-col gap-2 border-t border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6";

interface FormNaTela {
  dias: number[];
  inicio: string;
  fim: string;
  comPausa: boolean;
  pausaInicio: string;
  pausaFim: string;
  maxPorDia: string;
  naRecuperacao: boolean;
  pausaSemInteresse: string;
  pausaNumeroErrado: string;
}

function paraTela(c: ConfigDaLigacaoIa): FormNaTela {
  const pausa = c.janela.pausas[0];
  return {
    dias: [...c.janela.dias].sort(),
    inicio: c.janela.inicio,
    fim: c.janela.fim,
    comPausa: Boolean(pausa),
    pausaInicio: pausa?.inicio ?? "11:00",
    pausaFim: pausa?.fim ?? "14:00",
    maxPorDia: String(c.max_por_dia),
    naRecuperacao: c.na_recuperacao,
    pausaSemInteresse: String(c.pausa_por_resultado.sem_interesse),
    pausaNumeroErrado: String(c.pausa_por_resultado.numero_errado),
  };
}

function paraApi(f: FormNaTela) {
  return {
    janela: {
      dias: [...f.dias].sort(),
      inicio: f.inicio,
      fim: f.fim,
      pausas: f.comPausa ? [{ inicio: f.pausaInicio, fim: f.pausaFim }] : [],
    },
    max_por_dia: Number(f.maxPorDia),
    na_recuperacao: f.naRecuperacao,
    pausa_por_resultado: {
      sem_interesse: Number(f.pausaSemInteresse),
      numero_errado: Number(f.pausaNumeroErrado),
    },
  };
}

export function HorarioDaLigacaoIa({ podeEditar }: { podeEditar: boolean }) {
  const q = useQuery({
    queryKey: CHAVE,
    queryFn: () =>
      apiClient.get<{ data: { config: ConfigDaLigacaoIa } }>("/api/v1/settings/ligacao-ia"),
    select: (r) => r.data.config,
  });
  if (!q.data) {
    // Seis campos: a altura do cartão que chega (título, sete linhas e o salvar).
    return <EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "formulario", campos: 6 }]} />;
  }
  return <Editor inicial={q.data} podeEditar={podeEditar} />;
}

function Editor({ inicial, podeEditar }: { inicial: ConfigDaLigacaoIa; podeEditar: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const [form, setForm] = useState<FormNaTela>(() => paraTela(inicial));
  const [salvo, setSalvo] = useState(() => JSON.stringify(paraApi(paraTela(inicial))));
  const [isPending, startTransition] = useTransition();
  const mudar = (p: Partial<FormNaTela>) => setForm((f) => ({ ...f, ...p }));
  const corpo = paraApi(form);
  const valido = ligacaoIaSchema.safeParse(corpo);
  const sujo = JSON.stringify(corpo) !== salvo;

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!valido.success) {
      toast.error(t(valido.error.issues[0]?.message ?? "Confira os campos."));
      return;
    }
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/ligacao-ia", corpo);
        setSalvo(JSON.stringify(corpo));
        await qc.invalidateQueries({ queryKey: CHAVE });
        toast.success(t("Horário de ligação salvo."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <form onSubmit={salvar} className="flex min-w-0 flex-col" data-testid="form-ligacao-ia">
      <Card className="flex min-w-0 flex-col p-4 sm:p-5">
        <div className="flex flex-col gap-1.5 pb-4">
          <h2 className="ds-titulo-de-cartao">{t("Ligação feita pela IA")}</h2>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t(
              "Quando a IA pode ligar para os contatos. Fora deste horário a ligação espera na fila. A IA só liga para quem já é negócio da empresa e nunca para quem pediu para sair ou recusou ligação.",
            )}
          </p>
        </div>

        {/* A legenda fica só para leitor de tela: `legend` não entra em linha flexível. */}
        <fieldset className="min-w-0" disabled={!podeEditar}>
          <legend className="sr-only">{t("Dias")}</legend>
          <div className={LINHA}>
            <span aria-hidden className="text-sm font-medium">
              {t("Dias")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ORDEM_NA_TELA.map((dia) => (
                <label key={dia} className="relative">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={form.dias.includes(dia)}
                    onChange={(ev) =>
                      mudar({
                        dias: ev.target.checked
                          ? [...form.dias, dia]
                          : form.dias.filter((d) => d !== dia),
                      })
                    }
                  />
                  <span className="inline-flex h-11 min-w-12 cursor-pointer items-center justify-center rounded-full bg-surface-elevated px-3.5 text-sm font-medium text-muted-foreground transition-colors duration-fast peer-checked:bg-accent-50 peer-checked:font-semibold peer-checked:text-accent-700 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:cursor-not-allowed peer-disabled:opacity-50 lg:h-9">
                    {t(DIAS[dia]!)}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </fieldset>

        <div className={LINHA}>
          <span className="text-sm font-medium">{t("Horário")}</span>
          <div className="grid grid-cols-2 gap-3 sm:w-80">
            <div className="grid gap-1.5">
              <Label htmlFor="ligacao-inicio">{t("Começa às")}</Label>
              <Input
                id="ligacao-inicio"
                type="time"
                value={form.inicio}
                disabled={!podeEditar}
                onChange={(e) => mudar({ inicio: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ligacao-fim">{t("Termina às")}</Label>
              <Input
                id="ligacao-fim"
                type="time"
                value={form.fim}
                disabled={!podeEditar}
                onChange={(e) => mudar({ fim: e.target.value })}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-border py-3">
          <div className="flex min-h-11 items-center justify-between gap-4">
            <Label htmlFor="ligacao-com-pausa">{t("Pausa no meio do dia")}</Label>
            <Switch
              id="ligacao-com-pausa"
              checked={form.comPausa}
              disabled={!podeEditar}
              onCheckedChange={(v) => mudar({ comPausa: v })}
            />
          </div>
          {form.comPausa && (
            <div className="grid grid-cols-2 gap-3 sm:w-80 sm:self-end">
              <div className="grid gap-1.5">
                <Label htmlFor="ligacao-pausa-inicio">{t("Pausa começa às")}</Label>
                <Input
                  id="ligacao-pausa-inicio"
                  type="time"
                  value={form.pausaInicio}
                  disabled={!podeEditar}
                  onChange={(e) => mudar({ pausaInicio: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ligacao-pausa-fim">{t("Pausa termina às")}</Label>
                <Input
                  id="ligacao-pausa-fim"
                  type="time"
                  value={form.pausaFim}
                  disabled={!podeEditar}
                  onChange={(e) => mudar({ pausaFim: e.target.value })}
                />
              </div>
            </div>
          )}
        </div>

        <div className={LINHA}>
          <Label htmlFor="ligacao-max">{t("Ligações da IA por contato, por dia")}</Label>
          <Input
            id="ligacao-max"
            type="number"
            min={1}
            max={5}
            value={form.maxPorDia}
            disabled={!podeEditar}
            onChange={(e) => mudar({ maxPorDia: e.target.value })}
            className="shrink-0 sm:w-28"
          />
        </div>

        <div className={LINHA}>
          <Label htmlFor="ligacao-pausa-sem-interesse">
            {t('Dias sem ligar depois de "não tem interesse"')}
          </Label>
          <Input
            id="ligacao-pausa-sem-interesse"
            type="number"
            min={0}
            max={365}
            value={form.pausaSemInteresse}
            disabled={!podeEditar}
            onChange={(e) => mudar({ pausaSemInteresse: e.target.value })}
            className="shrink-0 sm:w-28"
          />
        </div>

        <div className={LINHA}>
          <Label htmlFor="ligacao-pausa-numero-errado">
            {t('Dias sem ligar depois de "número errado"')}
          </Label>
          <Input
            id="ligacao-pausa-numero-errado"
            type="number"
            min={0}
            max={3650}
            value={form.pausaNumeroErrado}
            disabled={!podeEditar}
            onChange={(e) => mudar({ pausaNumeroErrado: e.target.value })}
            className="shrink-0 sm:w-28"
          />
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-border py-3">
          <div className="min-w-0">
            <Label htmlFor="ligacao-recuperacao">
              {t("A IA liga nos passos de ligação da recuperação")}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t("Desligado, o passo de ligação cria uma tarefa para alguém da equipe ligar.")}
            </p>
          </div>
          <Switch
            id="ligacao-recuperacao"
            checked={form.naRecuperacao}
            disabled={!podeEditar}
            onCheckedChange={(v) => mudar({ naRecuperacao: v })}
          />
        </div>

        {/* O salvar deste assunto mora no cartão dele; a altura fica reservada para quem só lê. */}
        {podeEditar && (
          <div className="flex justify-end border-t border-border pt-4">
            <Button type="submit" disabled={!sujo || isPending}>
              {isPending ? t("Salvando…") : t("Salvar horário da IA")}
            </Button>
          </div>
        )}
      </Card>
    </form>
  );
}
