"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  atualizarLembreteDeCasoParado,
  type LembreteDeCasoParado as Lembrete,
} from "@/app/actions/settings/atualizarLembreteDeCasoParado";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { irAoDesafioDeMfa } from "@/lib/auth/ir-ao-desafio-de-mfa";

const INTERVALOS_EM_HORAS = [1, 2, 4, 8, 12, 24, 48, 72];
const TETOS = [1, 2, 3, 4, 5, 10];

/** O valor gravado entra na lista mesmo fora das opções: o select nunca mente sobre o que está salvo. */
function comOGravado(opcoes: number[], gravado: number): number[] {
  return opcoes.includes(gravado) ? opcoes : [...opcoes, gravado].sort((a, b) => a - b);
}

/**
 * O lembrete de caso parado da organização (migration 0766), na própria
 * tela de Alertas, que é onde o lembrete aparece. Só quem administra vê o cartão; a
 * página decide isso com o mesmo `podeAdministrarEmpresa` da action.
 *
 * O padrão (ligado, a cada 24 horas, três avisos por espera) é o comportamento
 * de antes desta tela existir.
 */
export function LembreteDeCasoParado({ inicial }: { inicial: Lembrete }) {
  const t = useT();
  const [valor, setValor] = useState<Lembrete>(inicial);
  const [isPending, startTransition] = useTransition();

  function intervaloEmPalavras(horas: number): string {
    if (horas % 24 === 0) {
      const dias = horas / 24;
      return dias === 1 ? t("1 dia") : t("{n} dias").replace("{n}", String(dias));
    }
    return horas === 1 ? t("1 hora") : t("{n} horas").replace("{n}", String(horas));
  }

  function salvar() {
    startTransition(async () => {
      const resultado = await atualizarLembreteDeCasoParado(valor);
      if (resultado.ok) {
        toast.success(t("Lembrete de caso parado salvo."));
        return;
      }
      if (resultado.error === "mfa_required") return irAoDesafioDeMfa();
      toast.error(t("Não foi possível salvar o lembrete de caso parado."));
    });
  }

  // Os seletores são o `Select` da fundação (campo branco com contorno), e não
  // o `select` nativo com a seta do navegador (DESIGN.md, seção 9, Campo).
  return (
    <Card className="space-y-4 p-4 sm:p-5" data-testid="lembrete-de-caso-parado">
      <div className="space-y-1">
        <h2 className="ds-titulo-de-cartao">{t("Lembrete de caso parado")}</h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "Quando um caso espera uma decisão da equipe, esta tela volta a avisar. O relógio começa quando o caso chega à equipe e recomeça quando o cliente responde.",
          )}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Switch
          id="lembrete-de-caso-ligado"
          checked={valor.ligado}
          onCheckedChange={(ligado) => setValor({ ...valor, ligado })}
        />
        <Label htmlFor="lembrete-de-caso-ligado" className="text-sm font-medium">
          {t("Lembrar a equipe dos casos parados")}
        </Label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:max-w-md">
        <div className="space-y-1.5 text-sm">
          <Label htmlFor="lembrete-intervalo" className="block font-medium">
            {t("Lembrar a cada")}
          </Label>
          <Select
            value={String(valor.intervaloHoras)}
            disabled={!valor.ligado}
            onValueChange={(v) => setValor({ ...valor, intervaloHoras: Number(v) })}
          >
            <SelectTrigger id="lembrete-intervalo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {comOGravado(INTERVALOS_EM_HORAS, valor.intervaloHoras).map((h) => (
                <SelectItem key={h} value={String(h)}>
                  {intervaloEmPalavras(h)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 text-sm">
          <Label htmlFor="lembrete-teto" className="block font-medium">
            {t("Avisos por espera")}
          </Label>
          <Select
            value={String(valor.teto)}
            disabled={!valor.ligado}
            onValueChange={(v) => setValor({ ...valor, teto: Number(v) })}
          >
            <SelectTrigger id="lembrete-teto">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {comOGravado(TETOS, valor.teto).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <Button type="button" variant="secondary" carregando={isPending} disabled={isPending} onClick={salvar}>
        {t("Salvar lembrete")}
      </Button>
    </Card>
  );
}
