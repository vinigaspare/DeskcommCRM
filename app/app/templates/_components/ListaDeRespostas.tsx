"use client";

import { useT } from "@/hooks/i18n/useT";
import * as React from "react";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { CaretDown, CaretUp, DragHandle, Microphone, PencilSimple, Trash } from "@/lib/ui/icons";
import type { MessageTemplate, GrupoDeRespostas } from "@/hooks/inbox/useMessageTemplates";
import { lerRespostaRapidaGravada } from "@/lib/inbox/resposta-rapida";
import { secoesDeRespostas } from "@/lib/templates/grupos";
import { ehMidiaDeAudio } from "@/lib/templates/midias";
import { cn } from "@/lib/utils";

/**
 * A BIBLIOTECA DE RESPOSTAS RÁPIDAS, em duas formas (#3244 + #3245), no desenho
 * da base E (Etapa 3): cada resposta é um CARTÃO branco.
 *
 * ─── O "opcional" é um caminho de render, não uma condição espalhada ────────
 *
 * `ListaDeRespostas` pergunta a `secoesDeRespostas` (lib/templates/grupos.ts) se
 * há grupo. Sem grupo nenhum ela devolve `null`, e aí esta função devolve
 * `ListaPlana`: o mesmo `DragDropContext`, o mesmo `Droppable`
 * ("respostas-rapidas") e o mesmo `CartaoDeResposta` da lista agrupada. Não há
 * um segundo caminho "plano" escrito de novo, e quem nunca criar grupo não vê
 * seção, cabeçalho nem botão de grupo.
 *
 * ─── Uma lista por seção, e o arrasto é DENTRO dela ────────────────────────
 *
 * Cada seção é um `Droppable` próprio (`grupo:<id>`, ou `sem-grupo`), então
 * `destination.index` do dnd é a posição DENTRO da seção — que é a conta que o
 * servidor espera (`depois_de`, o vizinho da esquerda). Arrastar para outra
 * seção é o gesto de MUDAR DE GRUPO: quem trata é o pai
 * (`TemplatesClient`), que manda o `grupo_id` no PATCH e a posição na rota de
 * ordem.
 *
 * ─── Por que os cartões ficam em coluna, e não em grade solta ───────────────
 *
 * O arrasto (`@hello-pangea/dnd`) só sabe ordenar lista de UM eixo. No
 * computador a grade é de GRUPOS: cada grupo é uma coluna, e os cartões descem
 * dentro dela. Cartões quebrando de linha dentro da mesma lista fariam o
 * arrasto calcular a posição errada.
 */
export interface PropsDeLista {
  templates: MessageTemplate[];
  /** Quem pode editar, excluir e reordenar esta resposta (a régua da RLS). */
  podeMover: (template: MessageTemplate) => boolean;
  onEditar: (template: MessageTemplate) => void;
  onExcluir: (template: MessageTemplate) => void;
  aoSoltar: (resultado: DropResult) => void;
  /**
   * A lista é um RECORTE (busca ou "Só minhas" ligados). O arrasto desliga,
   * porque a posição solta seria contada na lista recortada e gravada na
   * inteira; e a seção que ficou vazia pelo recorte não aparece.
   */
  recorte?: boolean;
}

/** `/atalho`, com uma barra só, tenha a pessoa digitado a barra ou não. */
function atalhoComBarra(atalho: string): string {
  return `/${atalho.trim().replace(/^\/+/, "")}`;
}

/**
 * O CARTÃO — o `<li>` de sempre, extraído para as duas listas usarem o MESMO
 * markup. Duplicá-lo seria o jeito mais fácil de a lista agrupada divergir da
 * plana em um selo, um espaçamento ou um `aria-label`.
 *
 * Clicar no cartão abre o editor. Quem recebe o clique é um botão que cobre o
 * cartão inteiro ("Editar resposta rápida"); a alça de arrastar e a lixeira
 * ficam por cima dele. Quem não pode editar a resposta vê o cartão sem botão
 * nenhum: a régua é a mesma de antes.
 */
function CartaoDeResposta({
  template,
  podeMover,
  arrastavel,
  onEditar,
  onExcluir,
  dragHandleProps,
  arrastando,
  innerRef,
  draggableProps,
}: {
  template: MessageTemplate;
  podeMover: boolean;
  arrastavel: boolean;
  onEditar: (template: MessageTemplate) => void;
  onExcluir: (template: MessageTemplate) => void;
  dragHandleProps: Record<string, unknown> | null | undefined;
  arrastando: boolean;
  innerRef: (element: HTMLElement | null) => void;
  draggableProps: Record<string, unknown>;
}) {
  const t = useT();
  const idDoTitulo = React.useId();
  /**
   * A MESMA régua da barra e do envio (#3009). Aqui ela vira ETIQUETA: quantas
   * mídias de cada tipo a resposta leva — e o texto do lugar do corpo quando a
   * resposta é só mídia.
   */
  const leitura = lerRespostaRapidaGravada(template);
  const descricao = !leitura.ok
    ? t("Resposta rápida sem conteúdo")
    : leitura.texto.trim() !== ""
      ? leitura.texto
      : leitura.audios > 0
        ? t("Resposta rápida de áudio")
        : t("Resposta rápida de imagem");
  // A miniatura é a PRIMEIRA imagem. A rota serve por posição na lista gravada,
  // e o áudio pode vir antes das imagens: o índice é o da lista inteira.
  const posicaoDaImagem =
    leitura.ok && leitura.imagens > 0
      ? (template.midias ?? []).findIndex((midia) => !ehMidiaDeAudio(midia))
      : -1;
  return (
    <li
      ref={innerRef}
      {...draggableProps}
      className={cn(
        "relative flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-sm transition-shadow duration-fast ease-out sm:p-5",
        podeMover && "hover:shadow-md",
        arrastando && "shadow-lg ring-2 ring-accent-500/40",
      )}
    >
      {podeMover && (
        <button
          type="button"
          aria-label={t("Editar resposta rápida")}
          aria-describedby={idDoTitulo}
          onClick={() => onEditar(template)}
          className="absolute inset-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
        />
      )}
      <div className="flex min-w-0 items-center gap-2">
        {podeMover && arrastavel && (
          <span
            {...dragHandleProps}
            aria-label={t("Arrastar para reordenar")}
            className="ds-alvo-44 relative z-10 -ml-1 grid size-6 shrink-0 cursor-grab place-items-center rounded-md text-neutral-500 hover:text-foreground"
          >
            <DragHandle />
          </span>
        )}
        <span
          id={idDoTitulo}
          className="min-w-0 flex-1 truncate text-xl leading-snug font-bold text-foreground"
        >
          {template.title}
        </span>
        {template.shortcut?.trim() ? (
          <Badge className="max-w-[45%] shrink-0 font-mono">
            <span className="min-w-0 truncate">{atalhoComBarra(template.shortcut)}</span>
          </Badge>
        ) : null}
      </div>
      {/* O começo da mensagem, num balão: é assim que ela chega ao cliente. */}
      <div className="flex min-w-0 items-start gap-3">
        {posicaoDaImagem >= 0 && (
          <img
            src={`/api/v1/message-templates/${template.id}/midias/${posicaoDaImagem}`}
            alt={t("Imagem da resposta rápida")}
            loading="lazy"
            className="size-16 shrink-0 rounded-lg bg-surface-elevated object-cover"
          />
        )}
        <p className="line-clamp-3 min-w-0 flex-1 rounded-lg rounded-bl-sm bg-accent-50 px-3.5 py-2.5 text-[15px] leading-snug break-words whitespace-pre-line text-foreground lg:text-sm">
          {descricao}
        </p>
      </div>
      <div className="mt-auto flex min-w-0 flex-wrap items-center gap-2">
        {leitura.ok && leitura.audios > 0 && (
          <Badge variant="neutral">
            <Microphone aria-hidden className="size-3.5" />
            <span>{t("Áudio")}</span>
          </Badge>
        )}
        {/* A resposta rápida que leva imagem do próprio operador (#2526) se
            anuncia na lista: sem isto, quem usa o menu "/" do composer não
            tem como saber qual script não é só texto até escolher. Com a
            régua da #3009, a resposta que leva os DOIS anuncia os dois. */}
        {leitura.ok && leitura.imagens > 0 && (
          <Badge variant="neutral">
            {t("Imagens")} {leitura.imagens}
          </Badge>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {podeMover && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label={t("Excluir resposta rápida")}
                  className="relative z-10 text-muted-foreground hover:text-destructive"
                >
                  <Trash />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("Excluir esta resposta rápida?")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t("Essa ação não pode ser desfeita.")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => onExcluir(template)}>
                    {t("Excluir")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <Badge variant={template.owner_user_id ? "neutral" : "default"}>
            {t(template.owner_user_id ? "Pessoal" : "Equipe")}
          </Badge>
        </div>
      </div>
    </li>
  );
}

/** Os cartões de UMA lista de arrasto (a plana inteira, ou uma seção). */
function CartoesDaLista({
  idDaLista,
  templates,
  podeMover,
  recorte,
  onEditar,
  onExcluir,
  className,
}: Omit<PropsDeLista, "aoSoltar"> & { idDaLista: string; className?: string }) {
  return (
    <Droppable droppableId={idDaLista}>
      {(provided) => (
        <ul ref={provided.innerRef} {...provided.droppableProps} className={className}>
          {templates.map((template, indice) => {
            // Só o que a RLS deixa escrever pode ser arrastado: mover uma
            // resposta COMPARTILHADA exige manager+, e o `agent` que arrastasse
            // uma veria o soltar ser recusado pela policy.
            const pode = podeMover(template);
            const movel = pode && !recorte;
            return (
              <Draggable
                key={template.id}
                draggableId={template.id}
                index={indice}
                isDragDisabled={!movel}
              >
                {(provido, instantaneo) => (
                  <CartaoDeResposta
                    template={template}
                    podeMover={pode}
                    arrastavel={movel}
                    onEditar={onEditar}
                    onExcluir={onExcluir}
                    innerRef={provido.innerRef}
                    draggableProps={provido.draggableProps as unknown as Record<string, unknown>}
                    dragHandleProps={provido.dragHandleProps as Record<string, unknown> | null}
                    arrastando={instantaneo.isDragging}
                  />
                )}
              </Draggable>
            );
          })}
          {provided.placeholder}
        </ul>
      )}
    </Droppable>
  );
}

/**
 * A LISTA PLANA — o que a tela renderiza quando não há grupo nenhum: um
 * `DragDropContext`, um `Droppable` ("respostas-rapidas") e os cartões na ordem
 * do servidor, em uma coluna.
 */
export function ListaPlana({
  templates,
  podeMover,
  onEditar,
  onExcluir,
  aoSoltar,
  recorte,
}: PropsDeLista) {
  return (
    <DragDropContext onDragEnd={aoSoltar}>
      <CartoesDaLista
        idDaLista="respostas-rapidas"
        className="flex max-w-3xl flex-col gap-3"
        {...{ templates, podeMover, onEditar, onExcluir, recorte }}
      />
    </DragDropContext>
  );
}

/** O `droppableId` de uma seção — o mesmo vocabulário que o pai lê no `DropResult`. */
export function chaveDaSecao(grupo: GrupoDeRespostas | null): string {
  return grupo ? `grupo:${grupo.id}` : "sem-grupo";
}

interface PropsAgrupada extends PropsDeLista {
  grupos: GrupoDeRespostas[];
  /** Só `manager+` vê renomear/excluir/reordenar — a mesma régua da policy. */
  podeGerirGrupos: boolean;
  onRenomearGrupo: (grupo: GrupoDeRespostas) => void;
  onExcluirGrupo: (grupo: GrupoDeRespostas) => void;
  onMoverGrupo: (grupo: GrupoDeRespostas, direcao: -1 | 1) => void;
  /** O filtro por grupo: só esta seção (`chaveDaSecao`). Ausente = todas. */
  soASecao?: string | null;
}

/**
 * A LISTA EM SEÇÕES (#3245). Os cabeçalhos são os grupos, na ordem deles, com a
 * seção "Sem grupo" no fim — e ela só aparece quando existe resposta sem grupo,
 * porque um cabeçalho vazio não diz nada a ninguém.
 *
 * O grupo VAZIO aparece de propósito: é o grupo que a pessoa acabou de criar, e
 * é nele que ela vai soltar a primeira resposta. Escondê-lo faria o "criei o
 * grupo" parecer que não funcionou. A exceção é o recorte (busca ou "Só
 * minhas"): ali a seção vazia é só o que o filtro tirou, e ela some.
 *
 * No computador cada grupo é uma coluna da grade; no celular, um embaixo do
 * outro.
 */
export function ListaAgrupada({
  templates,
  grupos,
  podeMover,
  podeGerirGrupos,
  onEditar,
  onExcluir,
  aoSoltar,
  onRenomearGrupo,
  onExcluirGrupo,
  onMoverGrupo,
  recorte,
  soASecao,
}: PropsAgrupada) {
  const t = useT();
  const secoes = secoesDeRespostas(templates, grupos);
  // Defesa: quem chama já conferiu que há grupo. Sem grupo, a lista de hoje.
  if (!secoes)
    return <ListaPlana {...{ templates, podeMover, onEditar, onExcluir, aoSoltar, recorte }} />;

  // A posição do grupo na ordem (primeiro, último) sai da lista INTEIRA, antes
  // de qualquer filtro: é ela que decide se subir e descer fazem sentido.
  const visiveis = secoes
    .map((secao, posicaoDaSecao) => ({
      secao,
      chave: chaveDaSecao(secao.grupo),
      primeiro: posicaoDaSecao === 0,
      ultimo: posicaoDaSecao === secoes.length - 1 || secao.grupo === null,
    }))
    .filter(
      ({ secao, chave }) =>
        (!soASecao || chave === soASecao) && !(recorte && secao.respostas.length === 0),
    );

  return (
    <DragDropContext onDragEnd={aoSoltar}>
      <div
        className={cn(
          "grid items-start gap-x-4 gap-y-6",
          visiveis.length > 1 ? "md:grid-cols-2 xl:grid-cols-3" : "max-w-3xl",
        )}
      >
        {visiveis.map(({ secao, chave, primeiro, ultimo }) => {
          const grupo = secao.grupo;
          return (
            <section
              key={chave}
              data-testid="secao-de-respostas"
              data-secao={chave}
              className="min-w-0"
            >
              <div className="mb-2 flex min-h-11 items-center justify-between gap-2 lg:min-h-9">
                <h3 className="ds-titulo-de-cartao min-w-0 truncate text-foreground">
                  {grupo ? grupo.name : t("Sem grupo")}
                </h3>
                {grupo && podeGerirGrupos && (
                  <div className="flex shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("Mover grupo para cima")}
                      disabled={primeiro}
                      onClick={() => onMoverGrupo(grupo, -1)}
                      className="text-muted-foreground"
                    >
                      <CaretUp />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("Mover grupo para baixo")}
                      disabled={ultimo}
                      onClick={() => onMoverGrupo(grupo, 1)}
                      className="text-muted-foreground"
                    >
                      <CaretDown />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("Renomear grupo")}
                      onClick={() => onRenomearGrupo(grupo)}
                      className="text-muted-foreground"
                    >
                      <PencilSimple />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("Excluir grupo")}
                      onClick={() => onExcluirGrupo(grupo)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash />
                    </Button>
                  </div>
                )}
              </div>
              <CartoesDaLista
                idDaLista={chave}
                templates={secao.respostas}
                className="flex min-h-11 flex-col gap-3"
                {...{ podeMover, onEditar, onExcluir, recorte }}
              />
              {secao.respostas.length === 0 && (
                <p className="rounded-lg border border-dashed border-border-strong px-3.5 py-4 text-[13px] leading-snug text-muted-foreground">
                  {t("Nenhuma resposta neste grupo.")}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </DragDropContext>
  );
}

/**
 * A PORTA DA TELA: com grupo, seções; sem grupo, a lista plana de hoje.
 *
 * A decisão é de `secoesDeRespostas` (uma função pura, com teste próprio) e não
 * daqui — quem escreve a próxima tela herda a régua, em vez de reinventar a
 * condição `grupos.length > 0`.
 */
export function ListaDeRespostas({
  grupos,
  ...props
}: PropsDeLista & {
  grupos?: GrupoDeRespostas[] | null;
  podeGerirGrupos?: boolean;
  onRenomearGrupo?: (grupo: GrupoDeRespostas) => void;
  onExcluirGrupo?: (grupo: GrupoDeRespostas) => void;
  onMoverGrupo?: (grupo: GrupoDeRespostas, direcao: -1 | 1) => void;
  soASecao?: string | null;
}) {
  const secoes = secoesDeRespostas(props.templates, grupos);
  if (!secoes) {
    const { templates, podeMover, onEditar, onExcluir, aoSoltar, recorte } = props;
    return <ListaPlana {...{ templates, podeMover, onEditar, onExcluir, aoSoltar, recorte }} />;
  }
  return (
    <ListaAgrupada
      {...props}
      grupos={grupos ?? []}
      podeGerirGrupos={props.podeGerirGrupos ?? false}
      onRenomearGrupo={props.onRenomearGrupo ?? (() => {})}
      onExcluirGrupo={props.onExcluirGrupo ?? (() => {})}
      onMoverGrupo={props.onMoverGrupo ?? (() => {})}
    />
  );
}
