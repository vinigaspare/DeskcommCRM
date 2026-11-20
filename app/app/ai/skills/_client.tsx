"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import * as React from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import {
  PuzzlePiece,
  UploadSimple,
  DownloadSimple,
  Trash,
  Info,
  PencilSimple,
  ArrowsClockwise,
} from "@/lib/ui/icons";
import { EditorDeSkill } from "./_components/EditorDeSkill";
import { usePermission } from "@/hooks/auth/AuthProvider";
import {
  useSkills,
  useInstallSkill,
  useUninstallSkill,
  useImportSkill,
  type SkillsState,
} from "@/hooks/ai/useSkills";
import { useT } from "@/hooks/i18n/useT";

interface Props {
  initialState: SkillsState;
}

/**
 * O nome de mostrar de uma skill: "objecao-preco" vira "Objecao preco". O
 * catálogo só guarda o identificador (sem título no frontmatter), e o
 * identificador cru parecia código no cartão. O identificador segue sendo o
 * que se procura e o que o agente usa.
 */
function nomeDeMostrar(nome: string): string {
  const legivel = nome.replace(/[-_]+/g, " ").trim();
  return legivel.charAt(0).toLocaleUpperCase() + legivel.slice(1);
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

export function SkillsClient({ initialState }: Props) {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const { data } = useSkills(initialState);
  const installed = data?.installed ?? [];
  const catalog = data?.catalog ?? [];
  const canManage = usePermission("ai.skills.manage");

  const install = useInstallSkill();
  const uninstall = useUninstallSkill();
  const importSkill = useImportSkill();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [pendingName, setPendingName] = React.useState<string | null>(null);
  const [editando, setEditando] = React.useState<string | null>(null);

  function handleInstall(name: string) {
    setPendingName(name);
    install.mutate(name, {
      onSuccess: () => {
        toast.success(
          `Skill "${name}" ${t("instalada — já vale para os agentes desta organização.")}`,
        );
        setPendingName(null);
      },
      onError: (err) => {
        showApiError(err);
        setPendingName(null);
      },
    });
  }

  function handleUninstall(name: string) {
    setPendingName(name);
    uninstall.mutate(name, {
      onSuccess: () => {
        toast.success(`Skill "${name}" ${t("desinstalada.")}`);
        setPendingName(null);
      },
      onError: (err) => {
        showApiError(err);
        setPendingName(null);
      },
    });
  }

  // Catalogo publicou versão nova após a cópia da org: adotar re-faz o install
  // (POST /install), que aponta o ponteiro da org para a versão ATUAL de
  // plataforma numa cópia NOVA — a versão que a org tinha fica intacta no
  // histórico, a releitura carrega o texto novo.
  function handleAdotarVersao(name: string) {
    setPendingName(name);
    install.mutate(name, {
      onSuccess: () => {
        toast.success(
          t("Versão nova adotada — a sua cópia agora usa a versão mais recente do catálogo."),
        );
        setPendingName(null);
      },
      onError: (err) => {
        showApiError(err);
        setPendingName(null);
      },
    });
  }

  function handleFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    importSkill.mutate(file, {
      onSuccess: (res) => {
        toast.success(`Skill "${res.data.name}" ${t("enviada e instalada com sucesso.")}`);
      },
      onError: showApiError,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* O botão principal da tela (enviar uma skill própria) mora no cabeçalho
          da casca. O campo de arquivo fica aqui, fora do portal. */}
      {canManage && (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={handleFileChosen}
          />
          <NoCabecalho>
            {/* Secundário em pílula com ícone e texto no azul de destaque, como
                no desenho. O nome acessível ainda diz que o arquivo é .zip. */}
            <Button
              variant="outline"
              disabled={importSkill.isPending}
              onClick={() => fileInputRef.current?.click()}
              aria-label={t("Enviar skill (.zip)")}
              className="text-accent-700 max-md:w-11 max-md:px-0"
              data-testid="skills-enviar"
            >
              <UploadSimple aria-hidden />
              <span className="max-md:sr-only">
                {importSkill.isPending ? t("Enviando…") : t("Enviar skill")}
              </span>
            </Button>
          </NoCabecalho>
        </>
      )}

      <Card className="flex flex-col gap-4 p-4 sm:p-5">
        {/* Só o título, como no desenho: a frase de apoio embaixo dele
            empurrava a primeira skill para baixo. */}
        <h3 className="ds-titulo-de-cartao">{t("Skills instaladas")}</h3>

        {installed.length === 0 ? (
          <EmptyState
            icon={PuzzlePiece}
            headline={t("Nenhuma skill instalada ainda")}
            subcopy={t("Instale uma pronta do catálogo abaixo ou envie a sua em um arquivo .zip.")}
            // Secundário: o cabeçalho já tem "Enviar skill" com a mesma ação.
            secondary={
              canManage
                ? { label: t("Enviar a minha skill"), onClick: () => fileInputRef.current?.click() }
                : undefined
            }
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {installed.map((skill) => (
              <li
                key={skill.name}
                className="flex flex-col gap-3 py-4 text-sm first:pt-0 last:pb-0"
              >
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-700">
                      <PuzzlePiece className="size-6" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-[15px] font-bold break-words lg:text-sm">
                        {nomeDeMostrar(skill.name)}
                      </p>
                      {/* O identificador fica à vista, menor: é por ele que se
                          acha a skill no editor e no arquivo .zip. */}
                      <p className="font-mono text-xs break-all text-muted-foreground">
                        {skill.name}
                      </p>
                      {skill.description && (
                        <p className="break-words text-muted-foreground">{skill.description}</p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {t("atualizada em")} {formatDate(skill.updated_at, tagDoIdioma)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
                    <Badge variant="success" className="whitespace-nowrap">
                      {t("Instalada")}
                    </Badge>
                    <Badge
                      variant={skill.source === "catalog" ? "info" : "neutral"}
                      className="whitespace-nowrap"
                    >
                      {skill.source === "catalog" ? t("do catálogo") : t("manual")}
                    </Badge>
                    {canManage && (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => setEditando(skill.name)}>
                          <PencilSimple aria-hidden /> {t("Editar")}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={uninstall.isPending && pendingName === skill.name}
                          onClick={() => handleUninstall(skill.name)}
                        >
                          <Trash aria-hidden /> {t("Desinstalar")}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {skill.versao_nova_catalogo && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-soft p-3 text-xs">
                    <span className="flex flex-col gap-1.5 text-text">
                      <span className="flex items-center gap-1.5">
                        <Info className="shrink-0" aria-hidden />
                        {t(
                          "Há uma versão nova desta skill no catálogo. Se você editou esta cópia, suas alterações ficam só no Histórico de versões: ao adotar, a versão nova do catálogo passa a ser a ativa. Confira antes de adotar.",
                        )}
                      </span>
                      {skill.comparativo && skill.comparativo.mudou_em.length > 0 && (
                        <span className="flex flex-col gap-1 pl-6">
                          <span className="font-medium text-text">
                            {t("Se você adotar a versão do catálogo, muda:")}
                          </span>
                          <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-text-muted">
                            {skill.comparativo.mudou_em.includes("descricao") && (
                              <span>• {t("Descrição")}</span>
                            )}
                            {skill.comparativo.mudou_em.includes("matcher") &&
                              (skill.comparativo.any_adicionadas.length > 0 ||
                                skill.comparativo.any_removidas.length > 0) && (
                                <span>
                                  • {t("Palavras-chave de ativação")}:{" "}
                                  {skill.comparativo.any_adicionadas.length > 0 && (
                                    <span className="text-accent">
                                      +{skill.comparativo.any_adicionadas.join(", ")}
                                    </span>
                                  )}
                                  {skill.comparativo.any_adicionadas.length > 0 &&
                                    skill.comparativo.any_removidas.length > 0 && (
                                      <span aria-hidden> </span>
                                    )}
                                  {skill.comparativo.any_removidas.length > 0 && (
                                    <span className="text-destructive">
                                      −{skill.comparativo.any_removidas.join(", ")}
                                    </span>
                                  )}
                                </span>
                              )}
                            {skill.comparativo.mudou_em.includes("matcher") &&
                              (skill.comparativo.tags_adicionadas.length > 0 ||
                                skill.comparativo.tags_removidas.length > 0) && (
                                <span>
                                  • {t("Etiquetas de ativação")}:{" "}
                                  {skill.comparativo.tags_adicionadas.length > 0 && (
                                    <span className="text-accent">
                                      +{skill.comparativo.tags_adicionadas.join(", ")}
                                    </span>
                                  )}
                                  {skill.comparativo.tags_adicionadas.length > 0 &&
                                    skill.comparativo.tags_removidas.length > 0 && (
                                      <span aria-hidden> </span>
                                    )}
                                  {skill.comparativo.tags_removidas.length > 0 && (
                                    <span className="text-destructive">
                                      −{skill.comparativo.tags_removidas.join(", ")}
                                    </span>
                                  )}
                                </span>
                              )}
                            {skill.comparativo.mudou_em.includes("corpo") && (
                              <span>
                                • {t("Procedimento (corpo)")}: +
                                {skill.comparativo.linhas_adicionadas} −
                                {skill.comparativo.linhas_removidas}
                              </span>
                            )}
                          </span>
                        </span>
                      )}
                    </span>
                    {canManage && (
                      <Button
                        size="sm"
                        disabled={install.isPending && pendingName === skill.name}
                        onClick={() => handleAdotarVersao(skill.name)}
                        className="w-full sm:w-auto"
                      >
                        <ArrowsClockwise />
                        {install.isPending && pendingName === skill.name
                          ? t("Adotando…")
                          : t("Adotar versão nova")}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {/* A dica vira uma linha de rodapé, sem caixa azul: o azul de destaque
            é de ação, e a caixa disputava com a lista (DESIGN.md, seção 4.4). */}
        {installed.length > 0 ? (
          <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t(
              "Editar cria uma versão nova e guarda a anterior no histórico. Reenviar um .zip com o mesmo nome põe a sua versão no lugar da do catálogo.",
            )}
          </p>
        ) : null}
      </Card>

      <Card className="flex flex-col gap-4 p-4 sm:p-5">
        <h3 className="ds-titulo-de-cartao">{t("Catálogo")}</h3>
        {catalog.length === 0 ? (
          <EmptyState
            icon={PuzzlePiece}
            headline={t("Você já instalou tudo")}
            subcopy={t(
              "Não há skill nova no catálogo hoje. Quando a plataforma publicar uma, ela aparece aqui.",
            )}
          />
        ) : (
          // Três colunas no máximo: em quatro, dois itens ficavam espremidos em
          // 270px com a descrição quebrando em oito linhas e metade vazia.
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {catalog.map((skill) => (
              <li
                key={skill.name}
                // Cartão branco com fio fino, não bloco cinza dentro do cartão
                // branco (DESIGN.md, seção 6, regra 4).
                className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 text-sm"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-700">
                  <PuzzlePiece className="size-6" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold break-words" title={skill.name}>
                    {nomeDeMostrar(skill.name)}
                  </p>
                  {skill.description && (
                    <p className="break-words text-muted-foreground">{skill.description}</p>
                  )}
                </div>
                {canManage && (
                  // Secundário: um azul cheio por cartão gritava mais que a ação da
                  // tela ("Enviar skill", no cabeçalho).
                  <Button
                    variant="secondary"
                    disabled={install.isPending && pendingName === skill.name}
                    onClick={() => handleInstall(skill.name)}
                    className="w-full"
                  >
                    <DownloadSimple aria-hidden />
                    {install.isPending && pendingName === skill.name
                      ? t("Instalando…")
                      : t("Instalar")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editando !== null && (
        <EditorDeSkill
          nome={editando}
          aberto
          aoMudarAberto={(aberto) => {
            if (!aberto) setEditando(null);
          }}
        />
      )}
    </div>
  );
}
