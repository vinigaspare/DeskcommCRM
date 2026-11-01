"use client";

/**
 * NAUTILUS: as peças da campanha em passos (Etapa 8): o indicador dos passos,
 * os modelos de partida e a prévia no celular. O formulário continua em
 * `app/app/campaigns/new/_client.tsx`; aqui só o que a interface nova acrescenta.
 */
import { useMemo } from "react";

import { IndicadorDePassos } from "@/components/nautilus/IndicadorDePassos";
import { useActiveOrg } from "@/hooks/auth/AuthProvider";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import {
  MODELOS_DE_CAMPANHA,
  NOME_DE_EXEMPLO,
  PASSOS_DA_CAMPANHA,
  ROTULO_DO_PASSO,
  previaDaMensagem,
  type ModeloDeCampanha,
  type PassoDaCampanha,
} from "@/lib/nautilus/campanha-em-passos";
import { WhatsappLogo } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export function IndicadorDosPassos({
  atual,
  liberado,
  onIr,
}: {
  atual: PassoDaCampanha;
  /** Até onde dá para pular: os passos anteriores ao primeiro pendente. */
  liberado: (passo: PassoDaCampanha) => boolean;
  onIr: (passo: PassoDaCampanha) => void;
}) {
  const t = useT();
  const passos = PASSOS_DA_CAMPANHA.map((id) => ({ id, rotulo: t(ROTULO_DO_PASSO[id]) }));
  return (
    <div data-passos-da-campanha="">
      <IndicadorDePassos passos={passos} atual={atual} liberado={liberado} onIr={onIr} rotulo={t("Passos da campanha")} />
    </div>
  );
}

export function ModelosDeCampanha({
  escolhido,
  onEscolher,
}: {
  escolhido: string | null;
  onEscolher: (modelo: ModeloDeCampanha | null) => void;
}) {
  const t = useT();
  const opcoes = [...MODELOS_DE_CAMPANHA.map((m) => ({ id: m.id, nome: m.nome, descricao: m.descricao, m })), {
    id: "em-branco",
    nome: "Em branco",
    descricao: "Você escreve tudo.",
    m: null,
  }];
  return (
    <fieldset className="space-y-2" data-modelos-de-campanha="">
      <legend className="text-sm font-medium">{t("Comece de um modelo")}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {opcoes.map((o) => {
          const ativo = (escolhido ?? "em-branco") === o.id;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={ativo}
              onClick={() => onEscolher(o.m)}
              className={cn(
                "flex min-h-11 flex-col items-start rounded-lg border p-3 text-left transition-colors",
                ativo ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
              )}
            >
              <span className="text-sm font-medium">{t(o.nome)}</span>
              <span className="text-xs text-muted-foreground">{t(o.descricao)}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Como a mensagem chega no WhatsApp de um cliente de exemplo. Só desenha: não envia nada. */
export function PreviaNoCelular({ texto, remetente }: { texto: string; remetente: string | null }) {
  const t = useT();
  const org = useActiveOrg();
  const idioma = useTagDeIdioma();
  const fuso = org?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
  const agora = useMemo(() => new Date(), []);
  const previa = texto.trim() ? previaDaMensagem(texto, agora, fuso) : "";
  const hora = new Intl.DateTimeFormat(idioma, { hour: "2-digit", minute: "2-digit", timeZone: fuso }).format(agora);
  return (
    <figure className="mx-auto w-full max-w-[18rem]" data-previa-no-celular="">
      <div className="overflow-hidden rounded-[2rem] border-4 border-foreground/80 bg-muted shadow-sm">
        <div className="flex items-center gap-2 bg-card px-4 py-3">
          <span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <WhatsappLogo size={16} weight="fill" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{remetente || t("Sua empresa")}</span>
            <span className="block text-xs text-muted-foreground">{t("para")} {NOME_DE_EXEMPLO}</span>
          </span>
        </div>
        <div className="min-h-48 space-y-2 px-3 py-4">
          {previa ? (
            <div className="ml-auto max-w-[90%] rounded-lg rounded-tr-sm bg-card px-3 py-2 text-sm shadow-sm">
              <p className="whitespace-pre-wrap break-words">{previa}</p>
              <p className="mt-1 text-right text-[11px] tabular-nums text-muted-foreground">{hora}</p>
            </div>
          ) : (
            <p className="pt-12 text-center text-xs text-muted-foreground">{t("A prévia aparece quando você escrever.")}</p>
          )}
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted-foreground">
        {t("Prévia com um cliente de exemplo. Cada pessoa recebe com o próprio nome.")}
      </figcaption>
    </figure>
  );
}
