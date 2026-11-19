"use client";
/**
 * Nautilus: o cadastro das macros da Inbox, a porta de `settings.macros`.
 * A regra mora em `lib/macros/regras.ts`; a gravação, em `/api/v1/settings/macros`.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ROTULO_DO_PASSO } from "@/components/inbox/BotaoDeMacros";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { useEtapas, useFunis } from "@/hooks/campanhas/useDestinoDaCampanha";
import { useMacros, useSalvarMacros } from "@/hooks/inbox/useMacros";
import { useTeamMembers } from "@/hooks/team/useTeamMembers";
import { MAX_PASSOS, macrosEntradaSchema, type Macro, type TipoDePasso } from "@/lib/macros/regras";
import { randomId } from "@/lib/random-id";
import { Trash } from "@/lib/ui/icons";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";

const TIPOS: TipoDePasso[] = ["mensagem", "nota", "etiqueta", "etapa", "transferir", "encerrar"];
const CAMPO_NATIVO =
  "h-11 w-full rounded-md border border-input bg-background px-2 text-base lg:h-9 lg:text-sm focus:ring-1 focus:ring-ring focus:outline-hidden";

/** O passo como o formulário o guarda: campos ainda vazios são permitidos. */
type Rascunho = {
  tipo: TipoDePasso;
  texto?: string;
  etiqueta?: string;
  pipeline_id?: string;
  stage_id?: string;
  user_id?: string;
};

function passoVazio(tipo: TipoDePasso): Rascunho {
  return { tipo };
}

export function MacrosForm() {
  const t = useT();
  const { data: gravadas, isLoading } = useMacros();
  const salvar = useSalvarMacros();
  const [macros, setMacros] = useState<Array<{ id: string; nome: string; passos: Rascunho[] }>>([]);
  const [salvo, setSalvo] = useState("[]");

  useEffect(() => {
    if (!gravadas) return;
    setMacros(gravadas as Array<{ id: string; nome: string; passos: Rascunho[] }>);
    setSalvo(JSON.stringify(gravadas));
  }, [gravadas]);

  const sujo = JSON.stringify(macros) !== salvo;
  const valida = macrosEntradaSchema.safeParse({ macros });

  const mudar = (i: number, f: (m: (typeof macros)[number]) => (typeof macros)[number]) =>
    setMacros((ms) => ms.map((m, j) => (j === i ? f(m) : m)));

  function gravar() {
    if (!valida.success) return;
    salvar.mutate(valida.data.macros as Macro[], {
      onSuccess: () => {
        setSalvo(JSON.stringify(macros));
        toast.success(t("Macros salvas."));
      },
    });
  }

  return (
    <div className="flex flex-col gap-4" data-testid="form-macros">
      <Card className="space-y-4 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao">{t("Macros das conversas")}</h3>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t(
              "Uma macro faz vários passos num clique, no botão Macros da conversa: mandar mensagem, nota interna, etiqueta, mover o negócio de etapa, transferir e encerrar. Encerrar roda sempre por último. Na mensagem, {{primeiro_nome}} vira o nome do cliente.",
            )}
          </p>
        </div>
        {isLoading ? (
          <EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "lista", linhas: 2 }]} />
        ) : null}
        {macros.map((m, i) => (
          <div key={m.id} className="space-y-3 rounded-lg bg-surface-elevated p-3">
            <div className="flex items-center gap-2">
              <Input
                aria-label={t("Nome da macro")}
                placeholder={t("Nome da macro")}
                maxLength={60}
                value={m.nome}
                onChange={(e) => mudar(i, (x) => ({ ...x, nome: e.target.value }))}
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t("Apagar macro")}
                onClick={() => setMacros((ms) => ms.filter((_, j) => j !== i))}
              >
                <Trash size={16} aria-hidden />
              </Button>
            </div>
            {m.passos.map((p, k) => (
              <EditorDoPasso
                key={k}
                passo={p}
                onChange={(novo) =>
                  mudar(i, (x) => ({ ...x, passos: x.passos.map((q, l) => (l === k ? novo : q)) }))
                }
                onRemover={() =>
                  mudar(i, (x) => ({ ...x, passos: x.passos.filter((_, l) => l !== k) }))
                }
              />
            ))}
            {m.passos.length < MAX_PASSOS && (
              <select
                className={CAMPO_NATIVO}
                aria-label={t("Acrescentar passo")}
                value=""
                onChange={(e) => {
                  const tipo = e.target.value as TipoDePasso;
                  if (tipo) mudar(i, (x) => ({ ...x, passos: [...x.passos, passoVazio(tipo)] }));
                }}
              >
                <option value="">{t("+ Acrescentar passo")}</option>
                {TIPOS.filter(
                  (tipo) => tipo !== "encerrar" || !m.passos.some((p) => p.tipo === "encerrar"),
                ).map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {t(ROTULO_DO_PASSO[tipo])}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => setMacros((ms) => [...ms, { id: randomId(), nome: "", passos: [] }])}
        >
          {t("Nova macro")}
        </Button>
        {/* O salvar mora dentro do cartão que ele grava, à direita, atrás de um
            fio (DESIGN §22; revisão de 19/11/2026). Solto entre os cartões ele
            parecia pertencer ao título da seção seguinte. `flex-row-reverse`
            põe o aviso à esquerda do botão sem mudar a ordem do Tab. */}
        {/* Sem macro e sem mudança o botão nunca destrava: não aparece. */}
        {macros.length > 0 || sujo ? (
          <div className="flex flex-row-reverse flex-wrap items-center gap-3 border-t border-border pt-4">
            <Button
              type="button"
              onClick={gravar}
              disabled={salvar.isPending || !sujo || !valida.success}
            >
              {salvar.isPending ? t("Salvando…") : t("Salvar macros")}
            </Button>
            {sujo && !valida.success ? (
              <span className="text-xs text-muted-foreground">
                {t("Toda macro precisa de nome e de pelo menos um passo completo.")}
              </span>
            ) : sujo ? (
              <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function EditorDoPasso({
  passo,
  onChange,
  onRemover,
}: {
  passo: Rascunho;
  onChange: (p: Rascunho) => void;
  onRemover: () => void;
}) {
  const t = useT();
  return (
    <div className="flex items-start gap-2 rounded-md bg-muted/40 p-2">
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-xs font-medium">{t(ROTULO_DO_PASSO[passo.tipo])}</p>
        {(passo.tipo === "mensagem" || passo.tipo === "nota") && (
          <Textarea
            rows={2}
            maxLength={4096}
            aria-label={t(ROTULO_DO_PASSO[passo.tipo])}
            value={passo.texto ?? ""}
            onChange={(e) => onChange({ ...passo, texto: e.target.value })}
          />
        )}
        {passo.tipo === "etiqueta" && (
          <Input
            maxLength={60}
            aria-label={t("Etiqueta")}
            placeholder={t("Etiqueta")}
            value={passo.etiqueta ?? ""}
            onChange={(e) => onChange({ ...passo, etiqueta: e.target.value })}
          />
        )}
        {passo.tipo === "etapa" && <EscolhaDeEtapa passo={passo} onChange={onChange} />}
        {passo.tipo === "transferir" && <EscolhaDeAtendente passo={passo} onChange={onChange} />}
      </div>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t("Tirar passo")}
        onClick={onRemover}
      >
        <Trash size={14} aria-hidden />
      </Button>
    </div>
  );
}

function EscolhaDeEtapa({ passo, onChange }: { passo: Rascunho; onChange: (p: Rascunho) => void }) {
  const t = useT();
  const funis = useFunis();
  const etapas = useEtapas(passo.pipeline_id ?? null);
  return (
    <div className="grid grid-cols-2 gap-2">
      <select
        className={CAMPO_NATIVO}
        aria-label={t("Funil")}
        value={passo.pipeline_id ?? ""}
        onChange={(e) =>
          onChange({ ...passo, pipeline_id: e.target.value || undefined, stage_id: undefined })
        }
      >
        <option value="">{t("Funil")}</option>
        {(funis.data ?? []).map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <select
        className={CAMPO_NATIVO}
        aria-label={t("Etapa")}
        value={passo.stage_id ?? ""}
        disabled={!passo.pipeline_id}
        onChange={(e) => onChange({ ...passo, stage_id: e.target.value || undefined })}
      >
        <option value="">{t("Etapa")}</option>
        {/* Perda pede motivo: fica fora da macro, como no quadro. */}
        {(etapas.data ?? [])
          .filter((e) => !e.is_lost)
          .map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
      </select>
    </div>
  );
}

function EscolhaDeAtendente({
  passo,
  onChange,
}: {
  passo: Rascunho;
  onChange: (p: Rascunho) => void;
}) {
  const t = useT();
  const time = useTeamMembers();
  return (
    <select
      className={CAMPO_NATIVO}
      aria-label={t("Atendente")}
      value={passo.user_id ?? ""}
      onChange={(e) => onChange({ ...passo, user_id: e.target.value || undefined })}
    >
      <option value="">{t("Atendente")}</option>
      {(time.data?.data ?? [])
        .filter((m) => m.role !== "viewer")
        .map((m) => (
          <option key={m.user_id} value={m.user_id}>
            {m.full_name ?? m.email ?? m.user_id.slice(0, 8)}
          </option>
        ))}
    </select>
  );
}
