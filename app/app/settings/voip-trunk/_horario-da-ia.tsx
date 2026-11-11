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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ligacaoIaSchema, type ConfigDaLigacaoIa } from "@/lib/voice/ligacao-ia/config";

const CHAVE = ["settings-ligacao-ia"] as const;
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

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
    pausa_por_resultado: { sem_interesse: Number(f.pausaSemInteresse), numero_errado: Number(f.pausaNumeroErrado) },
  };
}

export function HorarioDaLigacaoIa({ podeEditar }: { podeEditar: boolean }) {
  const q = useQuery({
    queryKey: CHAVE,
    queryFn: () => apiClient.get<{ data: { config: ConfigDaLigacaoIa } }>("/api/v1/settings/ligacao-ia"),
    select: (r) => r.data.config,
  });
  if (!q.data) {
    return <EsqueletoDeAjuste semCabecalho className="max-w-3xl" blocos={[{ tipo: "formulario", campos: 4 }]} />;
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
    <form onSubmit={salvar} className="flex max-w-3xl flex-col gap-4" data-testid="form-ligacao-ia">
      <Card className="flex flex-col gap-4 p-4">
        <div>
          <h2 className="text-base font-semibold">{t("Ligação feita pela IA")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "Quando a IA pode ligar para os contatos. Fora deste horário a ligação espera na fila. A IA só liga para quem já é negócio da empresa e nunca para quem pediu para sair ou recusou ligação.",
            )}
          </p>
        </div>

        <fieldset className="flex flex-col gap-2" disabled={!podeEditar}>
          <legend className="mb-1 text-sm font-medium">{t("Dias")}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {DIAS.map((_, dia) => (
              <label key={dia} className="flex items-center gap-1.5 text-sm">
                <Checkbox
                  checked={form.dias.includes(dia)}
                  onChange={(ev) =>
                    mudar({ dias: ev.target.checked ? [...form.dias, dia] : form.dias.filter((d) => d !== dia) })
                  }
                />
                {t(DIAS[dia]!)}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="ligacao-inicio">{t("Começa às")}</Label>
            <Input id="ligacao-inicio" type="time" value={form.inicio} disabled={!podeEditar} onChange={(e) => mudar({ inicio: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ligacao-fim">{t("Termina às")}</Label>
            <Input id="ligacao-fim" type="time" value={form.fim} disabled={!podeEditar} onChange={(e) => mudar({ fim: e.target.value })} />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={form.comPausa} disabled={!podeEditar} onChange={(e) => mudar({ comPausa: e.target.checked })} />
          {t("Pausa no meio do dia")}
        </label>
        {form.comPausa && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ligacao-pausa-inicio">{t("Pausa começa às")}</Label>
              <Input id="ligacao-pausa-inicio" type="time" value={form.pausaInicio} disabled={!podeEditar} onChange={(e) => mudar({ pausaInicio: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ligacao-pausa-fim">{t("Pausa termina às")}</Label>
              <Input id="ligacao-pausa-fim" type="time" value={form.pausaFim} disabled={!podeEditar} onChange={(e) => mudar({ pausaFim: e.target.value })} />
            </div>
          </div>
        )}

        <div className="grid gap-1.5 sm:max-w-xs">
          <Label htmlFor="ligacao-max">{t("Ligações da IA por contato, por dia")}</Label>
          <Input
            id="ligacao-max"
            type="number"
            min={1}
            max={5}
            value={form.maxPorDia}
            disabled={!podeEditar}
            onChange={(e) => mudar({ maxPorDia: e.target.value })}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ligacao-pausa-sem-interesse">{t("Dias sem ligar depois de \"não tem interesse\"")}</Label>
            <Input
              id="ligacao-pausa-sem-interesse"
              type="number"
              min={0}
              max={365}
              value={form.pausaSemInteresse}
              disabled={!podeEditar}
              onChange={(e) => mudar({ pausaSemInteresse: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ligacao-pausa-numero-errado">{t("Dias sem ligar depois de \"número errado\"")}</Label>
            <Input
              id="ligacao-pausa-numero-errado"
              type="number"
              min={0}
              max={3650}
              value={form.pausaNumeroErrado}
              disabled={!podeEditar}
              onChange={(e) => mudar({ pausaNumeroErrado: e.target.value })}
            />
          </div>
        </div>

        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <Label htmlFor="ligacao-recuperacao">{t("A IA liga nos passos de ligação da recuperação")}</Label>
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
      </Card>

      {podeEditar && (
        <div>
          <Button type="submit" disabled={!sujo || isPending}>
            {isPending ? t("Salvando…") : t("Salvar horário")}
          </Button>
        </div>
      )}
    </form>
  );
}
