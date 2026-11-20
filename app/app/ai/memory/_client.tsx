"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import * as React from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Archive, ArrowsClockwise, Brain, Plus } from "@/lib/ui/icons";
import { usePermission } from "@/hooks/auth/AuthProvider";
import {
  useOrgMemory,
  usePublishOrgMemory,
  useCreateOrgMemoryEntry,
  useSetOrgMemoryEntryStatus,
  useOrgMemoryVersion,
  type OrgMemoryState,
  type OrgMemoryVersionMeta,
  type OrigemDaMemoria,
} from "@/hooks/ai/useOrgMemory";
import { useT } from "@/hooks/i18n/useT";

interface Props {
  initialState: OrgMemoryState;
}

function formatDate(iso: string, idioma: string): string {
  return new Date(iso).toLocaleString(idioma, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Só dia e mês: é o que cabe no selo da versão. */
function formatDay(iso: string, idioma: string): string {
  return new Date(iso).toLocaleDateString(idioma, { day: "2-digit", month: "2-digit" });
}

export function OrgMemoryClient({ initialState }: Props) {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  // Exaustivo por tipo: uma origem nova no CHECK sem rótulo aqui para de compilar,
  // em vez de a tela chamar de "manual" o que a IA anotou.
  const rotuloDaOrigem: Record<OrigemDaMemoria, string> = {
    manual: t("manual"),
    flywheel: t("aprendido automaticamente"),
    agent: t("anotado pelo agente"),
  };
  const { data } = useOrgMemory(initialState);
  const document = data?.document ?? null;
  const versions = data?.versions ?? [];
  const entries = data?.entries ?? [];
  const canPublish = usePermission("ai.memory.publish");

  const [content, setContent] = React.useState(document?.content ?? "");
  const [historyTarget, setHistoryTarget] = React.useState<OrgMemoryVersionMeta | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const [formOpen, setFormOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");

  const publish = usePublishOrgMemory();
  const createEntry = useCreateOrgMemoryEntry();
  const setStatus = useSetOrgMemoryEntryStatus();
  const versionDetail = useOrgMemoryVersion(historyTarget?.id ?? null);

  // Sincroniza o textarea quando a versão ativa mudar sob nós (ex.: outro admin publicou).
  const lastSyncedRef = React.useRef(document?.version_id ?? null);
  React.useEffect(() => {
    if (document?.version_id !== lastSyncedRef.current) {
      lastSyncedRef.current = document?.version_id ?? null;
      setContent(document?.content ?? "");
    }
  }, [document?.version_id, document?.content]);

  const isDirty = content !== (document?.content ?? "");
  const canSubmitPublish = canPublish && isDirty && content.trim().length > 0;

  function handlePublish() {
    publish.mutate(content, {
      onSuccess: (res) => {
        toast.success(
          `${t("Versão")} v${res.data.version_number} ${t("publicada — já vale para todos os agentes.")}`,
        );
      },
      onError: showApiError,
    });
  }

  function handleRestore(versionContent: string, versionNumber: number) {
    setContent(versionContent);
    setHistoryTarget(null);
    toast.info(
      `${t("Conteúdo da")} v${versionNumber} ${t('carregado no editor. Clique em "Publicar versão" para confirmar.')}`,
    );
  }

  function handleCreateEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    createEntry.mutate(
      { title: title.trim(), body: body.trim() },
      {
        onSuccess: () => {
          toast.success(t("Aprendizado adicionado."));
          setTitle("");
          setBody("");
          setFormOpen(false);
        },
        onError: showApiError,
      },
    );
  }

  function handleToggleArchive(id: string, next: "archived" | "active") {
    setStatus.mutate(
      { id, status: next },
      {
        onSuccess: () => {
          toast.success(
            next === "archived" ? t("Aprendizado arquivado.") : t("Aprendizado reativado."),
          );
        },
        onError: showApiError,
      },
    );
  }

  // O botão do cabeçalho fica longe do formulário: abrir também traz o cartão
  // de aprendizados para a vista.
  const cartaoDeAprendizados = React.useRef<HTMLDivElement>(null);
  function abrirFormulario() {
    setShowArchived(false);
    setFormOpen(true);
    cartaoDeAprendizados.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }

  const visibleEntries = entries.filter((e) =>
    showArchived ? e.status === "archived" : e.status === "active",
  );

  return (
    <div className="flex flex-col gap-4">
      {/* O botão principal da tela mora no cabeçalho da casca. */}
      <NoCabecalho>
        <Button
          onClick={abrirFormulario}
          aria-label={t("Novo aprendizado")}
          className="max-md:w-11 max-md:px-0"
          data-testid="memoria-novo-aprendizado"
        >
          <Plus weight="bold" aria-hidden />
          <span className="max-md:sr-only">{t("Novo aprendizado")}</span>
        </Button>
      </NoCabecalho>

      <Card className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 className="ds-titulo-de-cartao">{t("Documento da casa")}</h3>
          {document ? (
            <Badge variant="success" className="whitespace-nowrap">
              {t("Versão")} {document.version_number} {t("publicada em")}{" "}
              {formatDay(document.created_at, tagDoIdioma)}
            </Badge>
          ) : (
            <Badge variant="neutral" className="whitespace-nowrap">
              {t("Nenhuma versão publicada ainda")}
            </Badge>
          )}
        </div>
        <p className="-mt-2 text-sm text-muted-foreground">
          {t(
            "O texto que todo agente de IA lê antes de responder, como a política da casa que um atendente novo decoraria.",
          )}
        </p>
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          aria-label={t("Documento da casa")}
          placeholder={t(
            "Ex.: Nunca prometa desconto sem confirmar com uma pessoa. Atendimento das 8h às 19h, de seg a sex. Chame o cliente pelo primeiro nome.",
          )}
          // Mais baixo que antes (era 220px) e crescendo com o texto
          // (`field-sizing-content`): a altura fixa empurrava "Aprendizados"
          // para fora da primeira tela com o documento ainda vazio.
          className="field-sizing-content min-h-28 text-base leading-relaxed lg:text-sm"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">
            {content.length} {t("caracteres")}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {!canPublish ? (
              <span className="text-xs text-muted-foreground">
                {t("Somente admins podem publicar uma nova versão.")}
              </span>
            ) : content.trim().length === 0 ? (
              // O botão desligado diz por quê: sem texto não há o que publicar.
              <span className="text-xs text-muted-foreground">
                {t("Escreva o documento para publicar.")}
              </span>
            ) : null}
            <Button onClick={handlePublish} disabled={!canSubmitPublish || publish.isPending}>
              {publish.isPending ? t("Publicando…") : t("Publicar versão")}
            </Button>
          </div>
        </div>

        {versions.length > 0 && (
          <div className="border-t border-border pt-3">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              {t("Histórico de versões")}
            </p>
            <ul className="flex flex-col">
              {versions.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    onClick={() => setHistoryTarget(v)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors duration-fast ease-out hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-9"
                  >
                    <span className="font-medium tabular-nums">v{v.version_number}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(v.created_at, tagDoIdioma)}
                    </span>
                    {document?.version_id === v.id && (
                      <Badge variant="success" className="whitespace-nowrap">
                        {t("ativa")}
                      </Badge>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4 p-4 sm:p-5" ref={cartaoDeAprendizados}>
        <div className="space-y-1">
          <h3 className="ds-titulo-de-cartao">{t("Aprendizados")}</h3>
          <p className="text-sm text-muted-foreground">
            {t(
              "Fatos e correções pontuais que os agentes também levam em conta, escritos à mão ou aprendidos com conversas reais.",
            )}
          </p>
        </div>

        {formOpen && (
          <form
            onSubmit={handleCreateEntry}
            className="flex flex-col gap-3 rounded-xl bg-surface-elevated p-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="entry-title">{t("Título")}</Label>
              <Input
                id="entry-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("Ex.: Não oferecer frete grátis no primeiro contato")}
                maxLength={200}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="entry-body">{t("O que o agente deve saber")}</Label>
              <Textarea
                id="entry-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t("Descreva a regra ou o aprendizado em texto simples.")}
                className="min-h-[100px]"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setFormOpen(false)}>
                {t("Cancelar")}
              </Button>
              <Button type="submit" size="sm" disabled={createEntry.isPending}>
                {createEntry.isPending ? t("Salvando…") : t("Salvar aprendizado")}
              </Button>
            </div>
          </form>
        )}

        {entries.some((e) => e.status === "archived") && (
          <ControleSegmentado
            rotulo={t("Aprendizados a mostrar")}
            className="self-start"
            valor={showArchived ? "arquivados" : "ativos"}
            onMudar={(valor) => setShowArchived(valor === "arquivados")}
            opcoes={[
              { id: "ativos", rotulo: t("Ativos") },
              { id: "arquivados", rotulo: t("Arquivados") },
            ]}
          />
        )}

        {visibleEntries.length === 0 ? (
          showArchived ? (
            <EmptyState icon={Archive} headline={t("Nenhum aprendizado arquivado.")} />
          ) : (
            <EmptyState
              icon={Brain}
              headline={t("Nenhum aprendizado ainda")}
              subcopy={t(
                "Ensine algo que os agentes devem lembrar em toda conversa. O sistema também sugere aprendizados a partir do atendimento.",
              )}
              // Secundário (DESIGN.md §6, regra 12): "Novo aprendizado" já é o
              // principal do cabeçalho, e "Publicar versão" está logo acima.
              secondary={{ label: t("Criar o primeiro aprendizado"), onClick: abrirFormulario }}
            />
          )
        ) : (
          <ol className="flex flex-col divide-y divide-border">
            {visibleEntries.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-col gap-2 py-3 text-sm first:pt-0 last:pb-0 md:flex-row md:items-start md:gap-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium break-words">{entry.title}</p>
                  <p className="break-words whitespace-pre-wrap text-muted-foreground">
                    {entry.body}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
                  <Badge
                    variant={entry.source === "manual" ? "neutral" : "info"}
                    className="whitespace-nowrap"
                  >
                    {rotuloDaOrigem[entry.source]}
                  </Badge>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatDate(entry.created_at, tagDoIdioma)}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={setStatus.isPending}
                    onClick={() =>
                      handleToggleArchive(
                        entry.id,
                        entry.status === "active" ? "archived" : "active",
                      )
                    }
                  >
                    {entry.status === "active" ? (
                      <>
                        <Archive aria-hidden /> {t("Arquivar")}
                      </>
                    ) : (
                      <>
                        <ArrowsClockwise aria-hidden /> {t("Reativar")}
                      </>
                    )}
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}

        {!formOpen && visibleEntries.length > 0 && !showArchived ? (
          <Button
            variant="link"
            className="min-h-11 self-start lg:min-h-0"
            onClick={abrirFormulario}
          >
            <Plus aria-hidden /> {t("Novo aprendizado")}
          </Button>
        ) : null}
      </Card>

      <Dialog open={historyTarget != null} onOpenChange={(o) => !o && setHistoryTarget(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {t("Versão")} v{historyTarget?.version_number}
            </DialogTitle>
            <DialogDescription>
              {historyTarget
                ? `${t("Publicada em")} ${formatDate(historyTarget.created_at, tagDoIdioma)}`
                : null}
            </DialogDescription>
          </DialogHeader>
          {versionDetail.isLoading ? (
            <p className="text-sm text-muted-foreground">{t("Carregando…")}</p>
          ) : (
            <pre className="max-h-[50vh] overflow-y-auto rounded-xl bg-surface-elevated p-4 font-sans text-sm whitespace-pre-wrap">
              {versionDetail.data?.content}
            </pre>
          )}
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={!versionDetail.data}
              onClick={() =>
                versionDetail.data &&
                handleRestore(versionDetail.data.content, versionDetail.data.version_number)
              }
            >
              {t("Restaurar como nova versão")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
