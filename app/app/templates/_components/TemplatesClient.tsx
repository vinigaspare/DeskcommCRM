"use client";

import { useT } from "@/hooks/i18n/useT";
import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { DropResult } from "@hello-pangea/dnd";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { ChatCircle, MagnifyingGlass, Plus } from "@/lib/ui/icons";
import { apiClient } from "@/lib/api/client";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import {
  CHAVE_DOS_GRUPOS,
  CHAVE_DOS_TEMPLATES,
  useGruposDeRespostas,
  useMessageTemplates,
  useMoverGrupo,
  useMoverTemplate,
  type GrupoDeRespostas,
  type MessageTemplate,
} from "@/hooks/inbox/useMessageTemplates";
import { secoesDeRespostas } from "@/lib/templates/grupos";
import { EditorDaResposta } from "./EditorDaResposta";
import { ListaDeRespostas, chaveDaSecao } from "./ListaDeRespostas";
import { FILTRO_SO_MINHAS, FILTRO_TODOS, ehRecorte, filtrarRespostas } from "./filtro-de-respostas";
import { useEditorNaUrl } from "./useEditorNaUrl";

const TEMPLATES_KEY = CHAVE_DOS_TEMPLATES;

interface Props {
  canShare: boolean;
  currentUserId: string;
}

/**
 * A TELA DAS RESPOSTAS RÁPIDAS (#3244 + #3245), no desenho da base E (Etapa 3).
 *
 * ─── Duas vistas na mesma página ───────────────────────────────────────────
 *
 * A BIBLIOTECA (busca, filtro por grupo e os cartões) e o EDITOR, que ocupa a
 * tela no lugar dela em vez de abrir uma janela por cima. Qual das duas está
 * aberta mora na URL (`?nova=1`, `?editar=<id>`), por `useEditorNaUrl`: não há
 * rota nova, e o "voltar" do navegador sai do editor.
 *
 * O título da tela e as abas são do cabeçalho da casca; o botão principal
 * ("Nova resposta") entra nele por `NoCabecalho`, e só na biblioteca: no editor
 * o botão principal é o "Salvar".
 *
 * A busca e o "Só minhas" são um recorte do que já foi carregado
 * (`filtro-de-respostas.ts`). Com o recorte ligado o arrasto desliga: a posição
 * solta seria contada na lista recortada e gravada na inteira.
 *
 * ─── O que o arrasto manda no fio ───────────────────────────────────────────
 *
 * O VIZINHO da esquerda (`depois_de`), nunca o índice: é o que a rota
 * (`PUT /api/v1/message-templates/[id]/ordem`) espera, e é o que faz a posição
 * gravada sobreviver a uma lista que mudou entre o arrasto e a resposta.
 *
 * Soltar numa OUTRA seção é o gesto de mudar de grupo: o mesmo `DropResult`
 * traz seções diferentes, e aí a tela manda o `grupo_id` no PATCH e, logo
 * depois, a posição na rota de ordem. Duas chamadas e não uma rota nova: o
 * vínculo e a posição são campos da MESMA linha, mas cada um tem a sua régua
 * (o PATCH é `partial`, a ordem tem conta própria).
 *
 * ─── A ordem otimista, e por que ela é LOCAL ────────────────────────────────
 *
 * `@hello-pangea/dnd` repinta a lista pelo que o pai renderiza: sem uma ordem
 * nova no MESMO render do `onDragEnd`, a linha solta voltaria para o lugar de
 * origem e só depois saltaria, quando o refetch da invalidação chegasse. A
 * ordem fica num estado local — POR SEÇÃO (`chave`) — e é DESCARTADA quando a
 * resposta chega (sucesso ou erro): quem manda na tela continua sendo o
 * servidor.
 *
 * ─── Grupo é OPCIONAL ──────────────────────────────────────────────────────
 *
 * Sem grupo nenhum, `ListaDeRespostas` devolve a lista plana, sem seção nem
 * cabeçalho de grupo, e o filtro mostra só "Todos" e "Só minhas". Quem nunca
 * usou o recurso não vê nada de grupo além do botão de criar o primeiro.
 */
export function TemplatesClient({ canShare, currentUserId }: Props) {
  const t = useT();
  const { data: templates, isLoading, isError, refetch } = useMessageTemplates();
  const { data: grupos } = useGruposDeRespostas();
  const qc = useQueryClient();
  const mover = useMoverTemplate();
  const moverGrupo = useMoverGrupo();
  const del = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/api/v1/message-templates/${id}`),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_KEY }),
  });
  // A busca e o filtro da biblioteca. O filtro é UM valor: "todos", a chave de
  // uma seção (`grupo:<id>`) ou "so-minhas".
  const [busca, setBusca] = React.useState("");
  const [filtro, setFiltro] = React.useState<string>(FILTRO_TODOS);
  // A ordem que o dedo do operador acabou de desenhar, enquanto o servidor não
  // respondeu. `null` = a tela segue a lista do servidor (o caso normal). A
  // chave é a SEÇÃO: uma ordem vale para a lista onde o arrasto aconteceu.
  const [ordemOtimista, setOrdemOtimista] = React.useState<{
    chave: string;
    ids: string[];
  } | null>(null);
  // O diálogo de grupo — criar (id ausente) ou renomear (id presente).
  const [grupoEmEdicao, setGrupoEmEdicao] = React.useState<{
    id: string | null;
    nome: string;
  } | null>(null);
  // Só quem pode editar/apagar pela RLS vê as ações: o dono do pessoal, ou
  // manager+ no compartilhado (owner null). Sem isto, um agent veria botões
  // que o backend rejeita (404/nada apagado).
  const canModify = React.useCallback(
    (template: MessageTemplate) =>
      template.owner_user_id === currentUserId || (template.owner_user_id === null && canShare),
    [canShare, currentUserId],
  );
  // O editor, e a URL que diz se ele está aberto. O link direto
  // (`?editar=<id>`, e o antigo `?modelo=<id>`) só abre a EDIÇÃO para quem pode
  // editar: a régua é a de cima, e quem a aplica é o hook.
  const { editor, abrirNova, abrirEdicao, voltar } = useEditorNaUrl({
    templates,
    podeEditar: canModify,
  });

  /**
   * A lista RENDERIZADA: a do servidor, com a ordem otimista por cima enquanto
   * ela existe. Ids que sumiram da lista (outra aba excluiu) são descartados e o
   * resto entra no fim — nunca some linha da tela por causa de uma ordem velha.
   */
  const lista = React.useMemo(() => {
    const base = templates ?? [];
    if (!ordemOtimista) return base;
    const secoes = secoesDeRespostas(base, grupos);
    if (!secoes) {
      const porId = new Map(base.map((template) => [template.id, template]));
      const ordenada = ordemOtimista.ids.flatMap((id) => {
        const achado = porId.get(id);
        return achado ? [achado] : [];
      });
      const fora = base.filter((template) => !ordemOtimista.ids.includes(template.id));
      return [...ordenada, ...fora];
    }
    // Agrupada: a ordem otimista vale para UMA seção. As demais ficam como
    // vieram do servidor, e a lista é remontada na ordem das seções.
    return secoes.flatMap((secao) => {
      if (chaveDaSecao(secao.grupo) !== ordemOtimista.chave) return secao.respostas;
      const porId = new Map(secao.respostas.map((template) => [template.id, template]));
      const ordenada = ordemOtimista.ids.flatMap((id) => {
        const achado = porId.get(id);
        return achado ? [achado] : [];
      });
      const fora = secao.respostas.filter((template) => !ordemOtimista.ids.includes(template.id));
      return [...ordenada, ...fora];
    });
  }, [templates, grupos, ordemOtimista]);

  // Os grupos na ordem da tela, para o filtro: a MESMA ordem das seções.
  const gruposOrdenados = React.useMemo(
    () =>
      (secoesDeRespostas<MessageTemplate>([], grupos) ?? []).flatMap((secao) =>
        secao.grupo ? [secao.grupo] : [],
      ),
    [grupos],
  );
  // O grupo do filtro pode ter sido excluído (aqui ou em outra aba): aí o
  // filtro volta para "Todos" em vez de mostrar uma tela vazia sem saída.
  const filtroValido =
    filtro === FILTRO_TODOS ||
    filtro === FILTRO_SO_MINHAS ||
    gruposOrdenados.some((grupo) => chaveDaSecao(grupo) === filtro)
      ? filtro
      : FILTRO_TODOS;
  const soMinhas = filtroValido === FILTRO_SO_MINHAS;
  const secaoDoFiltro = filtroValido.startsWith("grupo:") ? filtroValido : null;
  const recorte = ehRecorte({ busca, soMinhas });
  const visiveis = React.useMemo(
    () => filtrarRespostas(lista, { busca, soMinhas, usuario: currentUserId }),
    [lista, busca, soMinhas, currentUserId],
  );
  // Quantas respostas o recorte deixou no que a tela vai mostrar (a seção do
  // filtro, ou a lista inteira). Zero é o estado "nada encontrado".
  const encontradas = secaoDoFiltro
    ? visiveis.filter((template) => `grupo:${template.grupo_id ?? ""}` === secaoDoFiltro).length
    : visiveis.length;
  const limparFiltros = () => {
    setBusca("");
    setFiltro(FILTRO_TODOS);
  };

  const salvarGrupo = useMutation({
    mutationFn: async ({ id, nome }: { id: string | null; nome: string }) =>
      id === null
        ? apiClient.post<{ data: GrupoDeRespostas }>("/api/v1/message-template-groups", {
            name: nome,
          })
        : apiClient.patch<{ data: GrupoDeRespostas }>(`/api/v1/message-template-groups/${id}`, {
            name: nome,
          }),
    onError: showApiError,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CHAVE_DOS_GRUPOS });
      void qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
    },
  });

  const excluirGrupo = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/api/v1/message-template-groups/${id}`),
    onError: showApiError,
    onSuccess: () => {
      // As respostas do grupo voltam a "sem grupo" pelo banco (`on delete set
      // null`): a lista de respostas muda junto, e o cache dela é invalidado.
      void qc.invalidateQueries({ queryKey: CHAVE_DOS_GRUPOS });
      void qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
      toast.success(t("Grupo excluído. As respostas dele continuam na lista."));
    },
  });

  /**
   * O fim do arrasto: reordena LOCAL, manda o vizinho e limpa o otimista quando
   * o servidor responde — é ele quem decide a ordem final.
   *
   * `destination.index` é a posição NOVA, contada na lista já sem a linha
   * arrastada (é assim que o dnd entrega o `DropResult`): o vizinho da esquerda
   * é `nova[d - 1]`, e `null` quando a linha solta na primeira posição.
   */
  const aoSoltar = (resultado: DropResult) => {
    const { source, destination, draggableId } = resultado;
    if (!destination) return;
    const mesmaSecao = destination.droppableId === source.droppableId;
    if (mesmaSecao && destination.index === source.index) return;

    const secoes = secoesDeRespostas(templates ?? [], grupos);
    if (!secoes) {
      // Lista plana: o caminho de antes dos grupos, sem nenhuma seção.
      const ids = (templates ?? []).map((template) => template.id);
      const semArrastado = ids.filter((id) => id !== draggableId);
      semArrastado.splice(destination.index, 0, draggableId);
      setOrdemOtimista({ chave: "respostas-rapidas", ids: semArrastado });
      mover.mutate(
        { id: draggableId, depoisDe: semArrastado[destination.index - 1] ?? null },
        {
          onError: (erro) => {
            setOrdemOtimista(null);
            showApiError(erro);
          },
          onSuccess: async () => {
            await qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
            setOrdemOtimista(null);
          },
        },
      );
      return;
    }

    const origem = secoes.find((secao) => chaveDaSecao(secao.grupo) === source.droppableId);
    const destino = secoes.find((secao) => chaveDaSecao(secao.grupo) === destination.droppableId);
    if (!origem || !destino) return;
    const ids = destino.respostas.map((template) => template.id).filter((id) => id !== draggableId);
    ids.splice(Math.min(destination.index, ids.length), 0, draggableId);
    setOrdemOtimista({ chave: destination.droppableId, ids });
    const depoisDe = ids[destination.index - 1] ?? null;

    if (mesmaSecao) {
      mover.mutate(
        { id: draggableId, depoisDe },
        {
          onError: (erro) => {
            setOrdemOtimista(null);
            showApiError(erro);
          },
          onSuccess: async () => {
            await qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
            setOrdemOtimista(null);
          },
        },
      );
      return;
    }

    // Mudança de grupo: o vínculo primeiro, a posição depois. Em série de
    // propósito — a posição é calculada DENTRO da lista de destino, e mandá-la
    // antes do vínculo a calcularia na lista de origem.
    void (async () => {
      try {
        await apiClient.patch(`/api/v1/message-templates/${draggableId}`, {
          grupo_id: destino.grupo?.id ?? null,
        });
        await mover.mutateAsync({ id: draggableId, depoisDe });
        await qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
      } catch (erro) {
        showApiError(erro as Error);
      } finally {
        setOrdemOtimista(null);
      }
    })();
  };

  /** Sobe (-1) ou desce (+1) um grupo na ordem — a mesma rota do arrasto. */
  const moverGrupoNaLista = (grupo: GrupoDeRespostas, direcao: -1 | 1) => {
    const ordenados = [...(grupos ?? [])].sort(
      (a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.name.localeCompare(b.name),
    );
    const indice = ordenados.findIndex((atual) => atual.id === grupo.id);
    if (indice < 0) return;
    // Sobe: vai para depois do grupo que vinha antes do anterior. Desce: vai
    // para depois do que hoje é o próximo.
    const depoisDe =
      direcao === -1 ? (ordenados[indice - 2]?.id ?? null) : (ordenados[indice + 1]?.id ?? null);
    moverGrupo.mutate({ id: grupo.id, depoisDe }, { onError: showApiError });
  };

  const excluirResposta = (template: MessageTemplate, depois?: () => void) =>
    del.mutate(template.id, {
      onSuccess: () => {
        toast.success(t("Resposta rápida excluída."));
        depois?.();
      },
    });

  // O EDITOR ocupa a tela no lugar da biblioteca. A `key` troca o formulário
  // inteiro quando a resposta em edição troca: nenhum campo sobra da anterior.
  if (editor) {
    const emEdicao = editor.modo === "editar" ? editor.template : null;
    return (
      <EditorDaResposta
        key={emEdicao?.id ?? "nova"}
        template={emEdicao}
        canShare={canShare}
        grupos={grupos ?? []}
        aoVoltar={voltar}
        aoExcluir={(template) => excluirResposta(template, voltar)}
        excluindo={del.isPending}
      />
    );
  }

  // O botão principal da tela, no cabeçalho da casca. No celular ele fica ao
  // lado do título, só com o ícone; o nome acessível é o de sempre.
  const botaoDeNova = (
    <NoCabecalho>
      <Button
        type="button"
        onClick={abrirNova}
        aria-label={t("Nova resposta rápida")}
        className="max-md:w-11 max-md:px-0"
      >
        <Plus weight="bold" /> <span className="max-md:sr-only">{t("Nova resposta")}</span>
      </Button>
    </NoCabecalho>
  );

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        {botaoDeNova}
        <Skeleton className="h-11 w-full max-w-xl rounded-full lg:h-9" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl max-md:hidden" />
        </div>
      </div>
    );
  }

  const semRespostas = !templates?.length;

  return (
    <div className="flex flex-col gap-4">
      {botaoDeNova}
      {/* O título da tela é do cabeçalho da casca; este nomeia a região. */}
      <h2 className="sr-only">{t("Respostas rápidas")}</h2>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        {!semRespostas && (
          <>
            <div className="relative lg:w-72 lg:shrink-0">
              <MagnifyingGlass
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-neutral-500"
              />
              <Input
                type="search"
                value={busca}
                onChange={(evento) => setBusca(evento.target.value)}
                placeholder={t("Buscar resposta")}
                aria-label={t("Buscar resposta")}
                className="rounded-full pl-10"
              />
            </div>
            <ControleSegmentado
              rotulo={t("Filtrar respostas")}
              valor={filtroValido}
              onMudar={setFiltro}
              opcoes={[
                { id: FILTRO_TODOS, rotulo: t("Todos") },
                ...gruposOrdenados.map((grupo) => ({
                  id: chaveDaSecao(grupo),
                  rotulo: grupo.name,
                })),
                { id: FILTRO_SO_MINHAS, rotulo: t("Só minhas") },
              ]}
              className="min-w-0 max-lg:self-start"
            />
          </>
        )}
        {/* Só `manager+` cria grupo: é estrutura da organização, e a policy
            `message_template_groups_write` cobra o mesmo (migration 0808). */}
        {/* Sem resposta nenhuma, o "Novo grupo" ocupava uma linha só dele entre
            o cabeçalho e o vazio: grupo vem depois da primeira resposta. O
            `lg:-mr-3` alinha o texto à borda do "Nova resposta" do cabeçalho
            (o fantasma tem 12px de respiro dentro). */}
        {canShare && !semRespostas && (
          // Base E: ação de apoio, em texto azul sem pílula. O botão principal
          // da tela é o "Nova resposta" do cabeçalho.
          <Button
            type="button"
            variant="ghost"
            onClick={() => setGrupoEmEdicao({ id: null, nome: "" })}
            className="shrink-0 self-start text-accent lg:-mr-3 lg:ml-auto lg:self-auto"
          >
            <Plus /> {t("Novo grupo")}
          </Button>
        )}
      </div>
      {semRespostas && isError ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-xl bg-surface px-4 py-12 text-center shadow-sm"
        >
          <p className="text-[15px] leading-snug text-foreground lg:text-sm">
            {t("Não foi possível carregar as respostas rápidas.")}
          </p>
          <Button type="button" variant="secondary" onClick={() => void refetch()}>
            {t("Tentar de novo")}
          </Button>
        </div>
      ) : semRespostas ? (
        <div className="rounded-xl bg-surface shadow-sm">
          <EmptyState
            icon={ChatCircle}
            headline={t("Nenhuma resposta rápida ainda")}
            subcopy={t("Salve as mensagens que você mais envia e responda com um toque.")}
            // Secundário: o principal da tela já é o "Nova resposta" do
            // cabeçalho, e dois azuis cheios disputavam (regra 12 da seção 6).
            secondary={{ label: t("Criar a primeira resposta"), onClick: abrirNova }}
          />
        </div>
      ) : recorte && encontradas === 0 ? (
        <div className="rounded-xl bg-surface shadow-sm">
          <EmptyState
            icon={MagnifyingGlass}
            headline={t("Nenhuma resposta encontrada.")}
            subcopy={t("Tente outra busca ou outro filtro.")}
            primary={{ label: t("Limpar filtros"), onClick: limparFiltros }}
          />
        </div>
      ) : (
        <ListaDeRespostas
          templates={visiveis}
          grupos={grupos}
          podeMover={canModify}
          onEditar={abrirEdicao}
          onExcluir={(template) => excluirResposta(template)}
          aoSoltar={aoSoltar}
          podeGerirGrupos={canShare}
          onRenomearGrupo={(grupo) => setGrupoEmEdicao({ id: grupo.id, nome: grupo.name })}
          onExcluirGrupo={(grupo) => excluirGrupo.mutate(grupo.id)}
          onMoverGrupo={moverGrupoNaLista}
          recorte={recorte}
          soASecao={secaoDoFiltro}
        />
      )}
      {/* O grupo — criar e renomear no MESMO diálogo: é um campo só, e o
          formulário mudaria uma palavra entre os dois modos. */}
      <Dialog
        open={grupoEmEdicao !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setGrupoEmEdicao(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{grupoEmEdicao?.id ? t("Renomear grupo") : t("Novo grupo")}</DialogTitle>
            <DialogDescription>
              {t("Grupos organizam as respostas por etapa da venda. Eles são opcionais.")}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(evento) => {
              evento.preventDefault();
              const nome = grupoEmEdicao?.nome.trim() ?? "";
              if (!nome) return;
              salvarGrupo.mutate(
                { id: grupoEmEdicao?.id ?? null, nome },
                {
                  onSuccess: () => {
                    setGrupoEmEdicao(null);
                    toast.success(grupoEmEdicao?.id ? t("Grupo renomeado.") : t("Grupo criado."));
                  },
                },
              );
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="grupo-nome">{t("Nome do grupo")}</Label>
              <Input
                id="grupo-nome"
                value={grupoEmEdicao?.nome ?? ""}
                onChange={(evento) =>
                  setGrupoEmEdicao((atual) =>
                    atual ? { ...atual, nome: evento.target.value } : atual,
                  )
                }
                placeholder={t("Atendimento inicial")}
                minLength={1}
                maxLength={60}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setGrupoEmEdicao(null)}>
                {t("Cancelar")}
              </Button>
              <Button type="submit" disabled={salvarGrupo.isPending}>
                {t("Salvar")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
