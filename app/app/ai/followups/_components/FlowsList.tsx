"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

import { useT } from "@/hooks/i18n/useT";
import { useState } from "react";
import Link from "next/link";

import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FlowArrow, Plus, Sparkle, UploadSimple } from "@/lib/ui/icons";
import { useFollowupFlows, type FollowupFlowPointerRow } from "@/hooks/followup/useFollowupFlows";
import type { FollowupFlowSurface } from "@/lib/followup/api-schemas";
import { MODELOS_DE_FOLLOWUP } from "@/lib/followup/modelos";
import { FlowRowMenu } from "./FlowRowMenu";
import { FlowStatusBadge } from "./FlowStatusBadge";
import { ImportFlowDialog } from "./ImportFlowDialog";
import { ModelosDialog } from "./ModelosDialog";
import { NewFlowDialog } from "./NewFlowDialog";
import { RenameFollowupFlowButton } from "./RenameFollowupFlowButton";

interface Props {
  initialData: FollowupFlowPointerRow[];
  canWrite: boolean;
  /** Recorte por superfície. Ausente = todos (comportamento atual). */
  surface?: FollowupFlowSurface;
}

function formatUpdatedAt(iso: string, idioma: string): string {
  return new Date(iso).toLocaleDateString(idioma, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * A política de handoff em palavra de gente, para o cartão da lista (#3104).
 *
 * A coluna mostrava o valor CRU do banco (`pause`, `cancel`, `allow`) ao lado
 * de «Handoff» — com o perfil em espanhol, «Transferencia: pause». O `value`
 * gravado continua o mesmo; o seletor da barra de publicação mantém as frases
 * longas dele («Pausar durante handoff»), porque ali há espaço para explicar.
 */
const HANDOFF_EM_PALAVRA: Record<string, string> = {
  pause: "Pausar",
  cancel: "Cancelar",
  allow: "Permitir",
};

export function FlowsList({ initialData, canWrite, surface }: Props) {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const { data } = useFollowupFlows({ initialData, ...(surface ? { surface } : {}) });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [modelosOpen, setModelosOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const deAtendimento = surface === "atendimento";

  const flows = data ?? [];
  // Cada superfície tem a SUA rota de editor: abrir um fluxo de atendimento não
  // pode jogar o usuário na lista de Follow-ups.
  const baseHref = deAtendimento ? "/app/ai/atendimento" : "/app/ai/followups";

  // Base E: criar e importar moram no cabeçalho da casca, ao lado do título. No
  // celular ficam só com o ícone; o nome acessível é o de sempre. "Começar de um
  // modelo" continua sendo o caminho de quem chega do zero: é a ação do estado
  // vazio e abre a fileira de modelos quando já existe fluxo.
  const noCabecalho = canWrite && (
    <NoCabecalho>
      <Button
        onClick={() => setImportOpen(true)}
        variant="secondary"
        aria-label={t("Importar fluxo")}
        className="max-md:w-11 max-md:px-0"
        data-testid="import-followup-flow"
      >
        <UploadSimple aria-hidden /> <span className="max-md:sr-only">{t("Importar fluxo")}</span>
      </Button>
      <Button
        onClick={() => setDialogOpen(true)}
        aria-label={deAtendimento ? t("Novo fluxo de atendimento") : t("Novo follow-up")}
        className="max-md:w-11 max-md:px-0"
      >
        <Plus weight="bold" aria-hidden />{" "}
        <span className="max-md:sr-only">
          {deAtendimento ? t("Novo fluxo de atendimento") : t("Novo follow-up")}
        </span>
      </Button>
    </NoCabecalho>
  );

  const dialogos = canWrite && (
    <>
      <NewFlowDialog open={dialogOpen} onOpenChange={setDialogOpen} surface={surface} />
      <ImportFlowDialog open={importOpen} onOpenChange={setImportOpen} baseHref={baseHref} />
      {!deAtendimento && (
        <ModelosDialog
          open={modelosOpen}
          onOpenChange={setModelosOpen}
          nomesExistentes={flows.map((f) => f.name)}
        />
      )}
    </>
  );

  // O cabeçalho, o conteúdo e os diálogos ficam SEMPRE na mesma posição do
  // fragmento, com lista vazia ou não. Em ramos diferentes, a primeira
  // importação (a lista vai de 0 para 1) remontava o diálogo e o resultado
  // sumia: o que resolver antes de publicar e o link « Abrir o fluxo » nunca
  // apareciam.
  const vazio = (
    <Card>
      <EmptyState
        icon={FlowArrow}
        headline={
          deAtendimento
            ? t("Nenhum fluxo de atendimento ainda")
            : t("Nenhum fluxo de follow-up ainda")
        }
        subcopy={
          deAtendimento
            ? t(
                "Os fluxos de atendimento cadastram as perguntas que a IA faz durante a conversa e o que acontece ao concluir — os dados ficam guardados por cliente.",
              )
            : t(
                "Follow-ups reengajam contatos após silêncio, mudança de etapa, uma regra em Webhooks ou a resposta do contato — sem depender de alguém lembrar de mandar mensagem.",
              )
        }
        primary={
          !canWrite
            ? undefined
            : deAtendimento
              ? { label: t("Novo fluxo de atendimento"), onClick: () => setDialogOpen(true) }
              : { label: t("Começar de um modelo"), onClick: () => setModelosOpen(true) }
        }
      />
    </Card>
  );

  const lista = (
    <div className="flex flex-col gap-6">
      {canWrite && !deAtendimento && (
        <section aria-labelledby="titulo-dos-modelos" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="titulo-dos-modelos" className="ds-titulo-de-cartao">
              {t("Modelos prontos")}
            </h3>
            {/* Texto sem fundo: os cartões abaixo já abrem a mesma galeria, e
                um segundo botão cheio disputava com o principal do cabeçalho. */}
            <Button
              onClick={() => setModelosOpen(true)}
              variant="ghost"
              size="sm"
              // -mr-3 desconta o respiro do botão: o texto termina na borda dos cartões.
              className="-mr-3 text-accent-700"
            >
              <Sparkle aria-hidden /> {t("Começar de um modelo")}
            </Button>
          </div>
          {/* Atalhos para a galeria: `div`, e não lista, porque o nome do modelo
              é também o nome do fluxo instalado, e a linha do fluxo é um `li`. */}
          {/* No celular cada modelo é uma linha curta (ícone e nome lado a
              lado): em duas colunas o nome quebrava em três linhas e os quatro
              cartões tomavam a primeira tela inteira. */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
            {MODELOS_DE_FOLLOWUP.map((modelo) => (
              <button
                key={modelo.id}
                type="button"
                onClick={() => setModelosOpen(true)}
                data-testid={`atalho-do-modelo-${modelo.id}`}
                className="flex min-h-14 flex-row flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface px-4 py-3 text-left shadow-sm transition-[box-shadow,scale] duration-fast hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden active:scale-[0.99] sm:min-h-28 sm:flex-col sm:flex-nowrap sm:items-start sm:gap-2 sm:p-4"
              >
                <Sparkle size={22} aria-hidden className="text-accent-500" />
                {/* No celular o nome ocupa o resto da linha ao lado do ícone, e o
                    "Já instalado" desce para baixo do nome: sem isto o nome comprido
                    caía para baixo do ícone e só aquele cartão mudava de forma. */}
                <span className="text-[15px] leading-snug font-semibold text-foreground max-sm:min-w-0 max-sm:flex-1 lg:text-sm">
                  {modelo.nome}
                </span>
                {flows.some((f) => f.name === modelo.nome) && (
                  <>
                    {/* A quebra de linha do celular, para o selo não disputar a linha do nome. */}
                    <span aria-hidden className="hidden max-sm:block max-sm:basis-full" />
                    <Badge variant="success" className="whitespace-nowrap max-sm:ml-[34px]">
                      {t("Já instalado")}
                    </Badge>
                  </>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="titulo-dos-fluxos" className="flex flex-col gap-3">
        <h3 id="titulo-dos-fluxos" className="ds-titulo-de-cartao">
          {t("Seus fluxos")}
        </h3>
        <ul className="flex flex-col gap-3">
          {flows.map((flow) => (
            <li key={flow.id}>
              <Card className="flex flex-col gap-3 p-4 transition-shadow duration-fast hover:shadow-md xl:flex-row xl:items-center xl:gap-5 xl:px-5">
                <Link
                  href={`${baseHref}/${flow.id}`}
                  className="flex min-w-0 flex-1 flex-col gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden md:flex-row md:items-center md:gap-5"
                >
                  <div className="min-w-0 flex-1">
                    <h4
                      className="truncate text-[15px] leading-snug font-semibold tracking-tight lg:text-sm"
                      title={flow.name}
                    >
                      {flow.name}
                    </h4>
                    <p className="text-[13px] text-muted-foreground">
                      {t("Atualizado em")} {formatUpdatedAt(flow.updated_at, tagDoIdioma)}
                    </p>
                  </div>
                  {/* Sem fio vertical entre as colunas (o desenho não usa fio em
                      cartão), e sem termo em inglês: "Handoff" é a passagem
                      para uma pessoa. */}
                  <dl className="flex shrink-0 gap-5 text-[13px]">
                    <div>
                      <dt className="text-muted-foreground">{t("Versão")}</dt>
                      <dd className="font-medium">
                        {flow.active_version_id ? t("publicada") : t("não publicada")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("Se passar para uma pessoa")}</dt>
                      <dd className="font-medium">
                        {t(HANDOFF_EM_PALAVRA[flow.handoff_policy] ?? flow.handoff_policy)}
                      </dd>
                    </div>
                  </dl>
                  <span className="shrink-0">
                    <FlowStatusBadge status={flow.status} />
                  </span>
                </Link>
                {canWrite && (
                  // Uma ação à vista e o resto no "…", como a linha de Agentes.
                  <div className="flex items-center gap-1 xl:shrink-0">
                    <RenameFollowupFlowButton flowId={flow.id} flowName={flow.name} />
                    <FlowRowMenu flowId={flow.id} flowName={flow.name} />
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );

  return (
    <>
      {noCabecalho}
      {flows.length === 0 ? vazio : lista}
      {dialogos}
    </>
  );
}
