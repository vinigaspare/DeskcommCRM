"use client";
/**
 * NAUTILUS: O RELÓGIO DO CAMPO DE MENSAGEM — agenda o texto do campo para sair depois.
 *
 * Só aparece em modo resposta e com texto no campo, ao lado do Enviar: é o mesmo
 * gesto de enviar, com hora marcada. O texto que segue é o mesmo que o Enviar
 * mandaria (curingas já trocados pelo `Composer`), e o envio sai pela rodada
 * `cron/scheduled-messages` em nome de quem agendou.
 */
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useAgendarMensagem } from "@/hooks/inbox/useMensagensAgendadas";
import { Clock } from "@/lib/ui/icons";

interface Props {
  conversationId: string;
  /** O corpo final, como o Enviar mandaria. `null` = não há o que agendar. */
  corpo: () => string | null;
  disabled?: boolean;
  /** Agendou: o campo é limpo por quem chama. */
  onAgendada: () => void;
}

/** `Date` → valor do `<input type="datetime-local">`, no fuso do navegador. */
export function paraCampoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Os atalhos: daqui a 1 hora, amanhã às 9h e a próxima segunda às 9h. */
export function atalhosDeHorario(agora: Date): Array<{ rotulo: string; quando: Date }> {
  const emUmaHora = new Date(agora.getTime() + 60 * 60 * 1000);
  emUmaHora.setSeconds(0, 0);
  const amanha = new Date(agora);
  amanha.setDate(amanha.getDate() + 1);
  amanha.setHours(9, 0, 0, 0);
  const segunda = new Date(agora);
  const faltam = ((8 - segunda.getDay()) % 7) || 7;
  segunda.setDate(segunda.getDate() + faltam);
  segunda.setHours(9, 0, 0, 0);
  return [
    { rotulo: "Em 1 hora", quando: emUmaHora },
    { rotulo: "Amanhã às 9h", quando: amanha },
    { rotulo: "Segunda às 9h", quando: segunda },
  ];
}

export function AgendarMensagem({ conversationId, corpo, disabled, onAgendada }: Props) {
  const t = useT();
  const tag = useTagDeIdioma();
  const agendar = useAgendarMensagem(conversationId);
  const [aberto, setAberto] = useState(false);
  const [quando, setQuando] = useState("");
  const [cancelarSeResponder, setCancelarSeResponder] = useState(true);
  const [repetirToda, setRepetirToda] = useState(false);

  const abrir = (v: boolean) => {
    setAberto(v);
    if (v && !quando) setQuando(paraCampoLocal(atalhosDeHorario(new Date())[1]!.quando));
  };

  const confirmar = () => {
    const body = corpo();
    const data = quando ? new Date(quando) : null;
    if (!body || !data || Number.isNaN(data.getTime())) return;
    agendar.mutate(
      {
        body,
        send_at: data.toISOString(),
        cancel_if_replied: cancelarSeResponder,
        repeticao: repetirToda ? "semanal" : null,
      },
      {
        onSuccess: () => {
          toast.success(
            `${t("Mensagem agendada para")} ${data.toLocaleString(tag, {
              weekday: "long",
              day: "2-digit",
              month: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            })}`,
          );
          setAberto(false);
          setQuando("");
          setRepetirToda(false);
          onAgendada();
        },
      },
    );
  };

  return (
    <Popover open={aberto} onOpenChange={abrir}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="shrink-0"
          disabled={disabled}
          aria-label={t("Agendar envio")}
          title={t("Agendar envio")}
        >
          <Clock size={16} aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        <p className="text-sm font-medium">{t("Agendar envio")}</p>
        <div className="flex flex-wrap gap-1.5">
          {atalhosDeHorario(new Date()).map((a) => (
            <Button
              key={a.rotulo}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setQuando(paraCampoLocal(a.quando))}
            >
              {t(a.rotulo)}
            </Button>
          ))}
        </div>
        <div className="space-y-1">
          <Label htmlFor={`agendar-${conversationId}`}>{t("Dia e hora")}</Label>
          <Input
            id={`agendar-${conversationId}`}
            type="datetime-local"
            value={quando}
            min={paraCampoLocal(new Date())}
            onChange={(e) => setQuando(e.target.value)}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`agendar-cancela-${conversationId}`} className="text-sm font-normal">
            {t("Cancelar se o cliente responder antes")}
          </Label>
          <Switch
            id={`agendar-cancela-${conversationId}`}
            checked={cancelarSeResponder}
            onCheckedChange={setCancelarSeResponder}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`agendar-repete-${conversationId}`} className="text-sm font-normal">
            {t("Repetir toda semana")}
          </Label>
          <Switch
            id={`agendar-repete-${conversationId}`}
            checked={repetirToda}
            onCheckedChange={setRepetirToda}
          />
        </div>
        {repetirToda && (
          <p className="text-xs text-muted-foreground">
            {t("Sai no mesmo dia e hora toda semana, até você cancelar.")}
          </p>
        )}
        <Button
          type="button"
          className="w-full"
          onClick={confirmar}
          disabled={!quando || agendar.isPending}
        >
          {t("Agendar")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
