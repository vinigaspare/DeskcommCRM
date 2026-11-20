"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Check, Pause, PencilSimple, Plus, Robot, Trash } from "@/lib/ui/icons";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { MODELOS_DE_AUTOMACAO } from "@/lib/nautilus/modelos-de-automacao";
import { visualDaAcao } from "../automacoes/[id]/_components/visual";
import { SeloDeAutoria } from "@/components/operacao/SeloDeAutoria";
import {
  useAutomationRules,
  useUpdateAutomationRule,
  useDeleteAutomationRule,
  type AutomationRuleRow,
} from "@/hooks/webhooks/useAutomationRules";
import { TRIGGER_LABELS, type TriggerEvent } from "./labels";
import { RuleEditor } from "./RuleEditor";
import { useT } from "@/hooks/i18n/useT";
import { ModelosDeAutomacao } from "@/components/nautilus/ModelosDeAutomacao";

const RULES_QUERY_KEY = ["automation-rules"];

function triggerLabel(trigger: string, t: (texto: string) => string): string {
  return t(TRIGGER_LABELS[trigger as TriggerEvent] ?? trigger);
}

/**
 * O esqueleto da aba: a faixa de modelos (só a partir de `md`, como a de
 * verdade) e seis cartões na altura do cartão pronto, para a tela não pular
 * quando a lista chega.
 */
export function EsqueletoDasAutomacoes() {
  return (
    <div className="space-y-6" aria-hidden data-esqueleto-das-automacoes="">
      <div className="hidden space-y-3 md:block">
        <Skeleton className="h-6 w-48" />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[72px] w-full rounded-xl" />
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <Skeleton className="h-6 w-40 max-md:hidden" />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-[188px] w-full rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function RulesTab() {
  const t = useT();
  const { data, isLoading, isError, refetch } = useAutomationRules();
  const update = useUpdateAutomationRule();
  const del = useDeleteAutomationRule();
  const qc = useQueryClient();

  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<AutomationRuleRow | null>(null);
  const [deleting, setDeleting] = React.useState<AutomationRuleRow | null>(null);
  // Nautilus: "Nova automação" abre os modelos prontos.
  const [modelosAbertos, setModelosAbertos] = React.useState(false);

  const rules = data?.data ?? [];

  const toggleActive = (rule: AutomationRuleRow, checked: boolean) => {
    qc.setQueryData<{ data: AutomationRuleRow[] }>(RULES_QUERY_KEY, (old) =>
      old
        ? { data: old.data.map((r) => (r.id === rule.id ? { ...r, is_active: checked } : r)) }
        : old,
    );
    update.mutate(
      { id: rule.id, is_active: checked },
      {
        onSuccess: () => toast.success(checked ? t("Automação ligada.") : t("Automação pausada.")),
        onError: () => qc.invalidateQueries({ queryKey: RULES_QUERY_KEY }),
      },
    );
  };

  const openCreate = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (rule: AutomationRuleRow) => {
    setEditing(rule);
    setEditorOpen(true);
  };

  const novaAutomacao = () => setModelosAbertos(true);
  const modelos = (
    <ModelosDeAutomacao
      open={modelosAbertos}
      onOpenChange={setModelosAbertos}
      onMontarEmLista={() => {
        setModelosAbertos(false);
        openCreate();
      }}
    />
  );

  // O botão principal mora no cabeçalho da casca; no celular fica só o ícone.
  const botaoPrincipal = (
    <NoCabecalho>
      <Button type="button" onClick={novaAutomacao} className="max-md:w-11 max-md:px-0">
        <Plus weight="bold" aria-hidden />{" "}
        <span className="max-md:sr-only">{t("Nova automação")}</span>
      </Button>
    </NoCabecalho>
  );

  if (isLoading) {
    return (
      <div className="space-y-6 pt-2">
        {botaoPrincipal}
        <EsqueletoDasAutomacoes />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="pt-2">
        {botaoPrincipal}
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-3 pt-6 text-center">
            <p className="text-sm text-text">{t("Não consegui carregar as automações agora.")}</p>
            <Button type="button" variant="secondary" onClick={() => refetch()}>
              {t("Tentar de novo")}
            </Button>
          </CardContent>
        </Card>
        {modelos}
        <RuleEditor open={editorOpen} onOpenChange={setEditorOpen} rule={editing} />
      </div>
    );
  }

  return (
    <div className="space-y-6 pt-2">
      {botaoPrincipal}

      {/* Os modelos prontos, os mesmos da galeria do botão. No celular o desenho
          não os mostra: lá eles ficam só atrás do botão de criar. */}
      <section aria-labelledby="titulo-dos-modelos" className="hidden space-y-3 md:block">
        <h2 id="titulo-dos-modelos" className="ds-titulo-de-cartao">
          {t("Comece de um modelo")}
        </h2>
        {/* Os cinco modelos numa linha só no computador largo: com quatro
            colunas o quinto caía sozinho numa segunda linha. */}
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-5" data-modelos-na-tela="">
          {MODELOS_DE_AUTOMACAO.map((m) => {
            const visual = visualDaAcao(m.regra.actions[0]?.type ?? "");
            const Icone = visual.icon;
            return (
              <li key={m.id}>
                <Link
                  href={`/app/webhooks/automacoes/nova?modelo=${m.id}`}
                  title={t(m.descricao)}
                  data-modelo-na-tela={m.id}
                  className="flex h-full min-h-[72px] items-center gap-3 rounded-xl bg-surface p-4 shadow-sm transition-shadow duration-fast ease-out hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  {/* Ícone de linha azul, grande e sem fundo, como no desenho. */}
                  <Icone size={32} aria-hidden className="shrink-0 text-accent-600" />
                  <span className="min-w-0 text-[15px] leading-snug font-bold text-text lg:text-sm lg:font-semibold">
                    {t(m.nome)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="titulo-das-automacoes" className="space-y-3">
        <h2 id="titulo-das-automacoes" className="ds-titulo-de-cartao max-md:sr-only">
          {t("Suas automações")}
        </h2>
        {rules.length === 0 ? (
          <Card>
            <EmptyState
              icon={Robot}
              headline="Crie sua primeira automação"
              subcopy="Ex.: quando entrar um contato novo, enviar uma mensagem de boas-vindas."
              // Secundário: o principal da tela é o "Nova automação" do cabeçalho
              // (DESIGN.md 6, regra 12: um principal por tela).
              secondary={{ label: t("Criar automação"), onClick: novaAutomacao }}
            />
          </Card>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rules.map((r) => (
              <li key={r.id}>
                {/* `border-border` sem largura não desenha borda: fica só o nome
                    da classe, que é por onde as specs de tela acham o cartão. */}
                <Card
                  className="relative flex h-full flex-col gap-3 border-border p-4 transition-shadow duration-fast ease-out hover:shadow-md sm:p-5"
                  data-automacao={r.id}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 text-[15px] leading-snug font-semibold break-words text-text lg:text-sm">
                      {r.name}
                    </h3>
                    <div className="relative z-10 -mt-2 -mr-2 flex shrink-0 items-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => openEdit(r)}
                        aria-label={t("Editar automação")}
                      >
                        <PencilSimple />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setDeleting(r)}
                        aria-label={t("Excluir automação")}
                      >
                        <Trash />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">
                      {triggerLabel(r.trigger_event, t)}
                    </p>
                    <p className="text-sm font-medium text-text">
                      {r.actions.length} {r.actions.length === 1 ? t("ação") : t("ações")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {r.run_count > 1
                        ? t("rodou {n} vezes").replace("{n}", String(r.run_count))
                        : r.run_count === 1
                          ? t("rodou 1 vez")
                          : t("ainda não rodou")}
                    </p>
                    {/* Uma regra ligada roda sozinha para sempre: quem a ligou é parte
                        do estado dela, não um detalhe de auditoria. */}
                    <SeloDeAutoria kind={r.last_change_actor_kind} em={r.last_change_at} />
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2">
                    <Badge
                      variant={r.is_active ? "success" : "neutral"}
                      className="gap-1 whitespace-nowrap"
                    >
                      {r.is_active ? (
                        <Check size={12} aria-hidden />
                      ) : (
                        <Pause size={12} aria-hidden />
                      )}
                      {r.is_active ? t("Ativa") : t("Pausada")}
                    </Badge>
                    <Switch
                      className="relative z-10"
                      checked={r.is_active}
                      disabled={update.isPending}
                      onCheckedChange={(checked) => toggleActive(r, checked)}
                      aria-label={`${r.is_active ? t("Pausar") : t("Ligar")} ${r.name}`}
                    />
                  </div>
                  {/* O cartão inteiro abre o desenho: o link se estica por cima
                      dele, e os controles ficam uma camada acima. */}
                  <Link
                    href={`/app/webhooks/automacoes/${r.id}`}
                    aria-label={t("Abrir no designer")}
                    className="absolute inset-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  />
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RuleEditor open={editorOpen} onOpenChange={setEditorOpen} rule={editing} />
      {modelos}

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Excluir esta automação?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.name} {t("para de rodar imediatamente. Essa ação não pode ser desfeita.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deleting) return;
                await del.mutateAsync(deleting.id);
                toast.success(t("Automação excluída."));
                setDeleting(null);
              }}
            >
              {t("Excluir")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
