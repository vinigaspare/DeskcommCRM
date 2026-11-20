"use client";

import Link from "next/link";
import { useState } from "react";

import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { ArrowsClockwise, CalendarBlank, ListChecks, Plus } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { useTasks } from "@/hooks/tasks/useTasks";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { responsavelDoFiltro, type FiltroDeResponsavel } from "@/lib/tarefas/filtro-de-responsavel";
import type { NovaTarefa, SituacaoDaTarefa, Tarefa } from "@/lib/tarefas/tipos";

import { CalendarioDeTarefas } from "./CalendarioDeTarefas";
import { FormularioDeTarefa } from "./FormularioDeTarefa";
import { ListaDeTarefas } from "./ListaDeTarefas";

/** O filtro em pílula, como o desenho. A altura de dedo é do próprio gatilho. */
// Pílula curta, com a seta junto do texto, como no desenho aprovado (revisão de
// 18/11/2026). Era um campo largo de 8,5rem com a seta na ponta.
const CLASSE_DO_FILTRO =
  "h-11 w-auto justify-start gap-1.5 rounded-full border-0 bg-surface px-4 text-sm shadow-xs lg:h-9";

/** "aberto" não é uma situação do banco: é o filtro que a tela abre por padrão. */
type FiltroDeSituacao = "aberto" | SituacaoDaTarefa;

export function TarefasClient({
  podeEditar,
  minhasDeInicio = false,
}: {
  podeEditar: boolean;
  minhasDeInicio?: boolean;
}) {
  const t = useT();
  const usuario = useUser();
  const [modo, setModo] = useState<"lista" | "calendario">("lista");
  const [situacao, setSituacao] = useState<FiltroDeSituacao>("aberto");
  const [responsavel, setResponsavel] = useState<FiltroDeResponsavel>(
    minhasDeInicio ? "eu" : "todos",
  );
  // `/team/assignable` exige agent: o viewer tomaria 403 (e um authz.denied no
  // audit) a cada visita. Ele fica com Todos, Minhas e Sem responsável.
  const { data: membros } = useAssignableMembers(podeEditar);
  const [emEdicao, setEmEdicao] = useState<Tarefa | null>(null);
  const [formAberto, setFormAberto] = useState(false);
  const [prazoSugerido, setPrazoSugerido] = useState<string | undefined>();
  // A CHAVE DE REMONTAGEM do formulário. Ele lê o estado inicial das props
  // (nada de `useEffect` sincronizando), então abrir duas vezes seguidas o
  // "Nova tarefa" precisa de uma chave NOVA — senão a segunda abertura traz o
  // que ficou digitado na primeira.
  const [aberturas, setAberturas] = useState(0);

  const {
    tarefas,
    carregando,
    falhou,
    recarregar,
    criarTarefa,
    editarTarefa,
    apagarTarefa,
    alternarConcluida,
  } = useTasks({
    ...(situacao === "aberto" ? { aberto: true } : { status: situacao }),
    assigned_to: responsavelDoFiltro(responsavel),
  });

  function abrirNova(dia?: string) {
    setEmEdicao(null);
    setPrazoSugerido(dia);
    setAberturas((n) => n + 1);
    setFormAberto(true);
  }

  function abrirEdicao(tarefa: Tarefa) {
    setEmEdicao(tarefa);
    setPrazoSugerido(undefined);
    setAberturas((n) => n + 1);
    setFormAberto(true);
  }

  async function salvar(entrada: NovaTarefa) {
    if (emEdicao) await editarTarefa(emEdicao.id, entrada);
    else await criarTarefa(entrada);
  }

  const semTarefas = !falhou && !carregando && tarefas.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4">
      {/* O título da tela e as abas são da casca; este é o nome da região. */}
      <h2 className="sr-only">{t("Tarefas")}</h2>

      {podeEditar ? (
        <NoCabecalho>
          <Button type="button" onClick={() => abrirNova()} className="max-md:w-11 max-md:px-0">
            <Plus weight="bold" aria-hidden />{" "}
            <span className="max-md:sr-only">{t("Criar tarefa")}</span>
          </Button>
        </NoCabecalho>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {/* O calendário tem 7 colunas: a 390px não cabe, e no celular fica a lista. */}
        <ControleSegmentado
          rotulo={t("Modo de ver")}
          className="hidden md:inline-flex"
          valor={modo}
          onMudar={setModo}
          opcoes={[
            {
              id: "lista",
              rotulo: (
                <>
                  <ListChecks size={16} aria-hidden />
                  {t("Lista")}
                </>
              ),
            },
            {
              id: "calendario",
              rotulo: (
                <>
                  <CalendarBlank size={16} aria-hidden />
                  {t("Calendário")}
                </>
              ),
            },
          ]}
        />

        <Select value={responsavel} onValueChange={(v) => setResponsavel(v as FiltroDeResponsavel)}>
          <SelectTrigger
            aria-label={t("Responsável")}
            className={CLASSE_DO_FILTRO}
            data-testid="tarefas-filtro-responsavel"
          >
            {/* "Responsável: Todas", como "Dona: todas" no funil: sozinho, "Todos"
                não dizia o que filtrava. O nome acessível segue no aria-label. */}
            <span className="text-muted-foreground" aria-hidden>
              {t("Responsável")}:
            </span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {/* "Todas", no feminino de "Minhas": as duas falam das tarefas. */}
            <SelectItem value="todos">{t("Todas")}</SelectItem>
            <SelectItem value="eu">{t("Minhas")}</SelectItem>
            {(membros ?? [])
              .filter((m) => m.user_id !== usuario.id)
              .map((m) => (
                <SelectItem key={m.user_id} value={m.user_id}>
                  {m.full_name ?? m.user_id.slice(0, 8)}
                </SelectItem>
              ))}
            <SelectItem value="ninguem">{t("Sem responsável")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={situacao} onValueChange={(v) => setSituacao(v as FiltroDeSituacao)}>
          <SelectTrigger aria-label={t("Situação")} className={CLASSE_DO_FILTRO}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="aberto">{t("Em aberto")}</SelectItem>
            <SelectItem value="pending">{t("Pendente")}</SelectItem>
            <SelectItem value="in_progress">{t("Em andamento")}</SelectItem>
            <SelectItem value="done">{t("Concluída")}</SelectItem>
            <SelectItem value="cancelled">{t("Cancelada")}</SelectItem>
          </SelectContent>
        </Select>

        {/* Só o ícone: o desenho não tem o botão, e a lista já se atualiza
            sozinha a cada mudança. O nome segue para leitor de tela e dica. */}
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground lg:h-9 lg:w-9"
          onClick={() => recarregar()}
          disabled={carregando}
          aria-label={t("Atualizar")}
          title={t("Atualizar")}
        >
          <ArrowsClockwise size={16} className={cn(carregando && "animate-spin")} aria-hidden />
        </Button>

        <Link
          href="/app/tasks/planos"
          // `-mr-2`: a folga do foco fica para fora, e a letra termina na mesma
          // borda direita do "Criar tarefa" de cima.
          className="-mr-2 ml-auto inline-flex min-h-11 items-center rounded-full px-2 text-sm font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-9"
        >
          {t("Planos de tarefa")}
        </Link>
      </div>

      {falhou ? (
        <Card role="alert" className="p-6 text-center">
          <p className="text-[15px] font-semibold text-foreground lg:text-sm">
            {t("Não foi possível carregar as tarefas.")}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => recarregar()}>
            {t("Tentar novamente")}
          </Button>
        </Card>
      ) : carregando ? (
        // O esqueleto tem o formato do que chega: o selo do grupo e as linhas
        // na altura das de verdade, para a tela não pular.
        <Card className="space-y-2 p-4" aria-busy>
          <Skeleton className="h-8 w-28 rounded-full" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-lg" />
          ))}
        </Card>
      ) : (
        <>
          {/* A MESMA régua `md` que esconde o seletor esconde o calendário:
              escolhido no tablet deitado e girado para o celular, ele não pode
              ficar preso na tela sem o botão de voltar para a lista. */}
          {modo === "calendario" && (
            <div data-testid="tarefas-calendario" className="hidden md:block">
              <CalendarioDeTarefas
                tarefas={tarefas}
                podeEditar={podeEditar}
                aoAbrirTarefa={abrirEdicao}
                aoClicarNoDia={abrirNova}
              />
            </div>
          )}
          <div data-testid="tarefas-lista" className={cn(modo === "calendario" && "md:hidden")}>
            {semTarefas ? (
              <Card>
                <EmptyState
                  icon={ListChecks}
                  headline="Nenhuma tarefa por aqui"
                  subcopy="Enquanto isto estiver vazio, o que foi combinado vive só na memória de alguém."
                  // Rótulo próprio: o "Criar tarefa" é o botão principal, no cabeçalho.
                  primary={
                    podeEditar
                      ? { label: t("Criar a primeira tarefa"), onClick: () => abrirNova() }
                      : undefined
                  }
                />
              </Card>
            ) : (
              <ListaDeTarefas
                desenho="tela"
                tarefas={tarefas}
                podeEditar={podeEditar}
                aoAlternarConcluida={alternarConcluida}
                aoEditar={abrirEdicao}
                aoApagar={(tarefa) => apagarTarefa(tarefa.id)}
              />
            )}
          </div>
        </>
      )}

      <FormularioDeTarefa
        key={aberturas}
        aberto={formAberto}
        aoMudarAbertura={setFormAberto}
        tarefa={emEdicao}
        prazoSugerido={prazoSugerido}
        // Filtrando por alguém, a tarefa nova nasce DESSA pessoa: a lista que
        // está na tela filtra por ela, e uma tarefa sem responsável sumiria logo
        // depois de salva. Com "Todas" ou "Sem responsável", nasce sem dono.
        responsavelPadrao={
          responsavel === "eu"
            ? usuario.id
            : responsavel === "todos" || responsavel === "ninguem"
              ? undefined
              : responsavel
        }
        aoSalvar={salvar}
      />
    </div>
  );
}
