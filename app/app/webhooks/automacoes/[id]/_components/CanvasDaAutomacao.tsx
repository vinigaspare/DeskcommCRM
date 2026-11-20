"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  Background,
  ConnectionLineType,
  Controls,
  ReactFlow,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeMouseHandler,
  type FitViewOptions,
  type NodeMouseHandler,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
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
import { CaretLeft, Plus, Trash, TreeStructure, X } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";
import {
  useCreateAutomationRule,
  useUpdateAutomationRule,
  type AutomationRuleRow,
} from "@/hooks/webhooks/useAutomationRules";
import { acoesQueFechamLaco, MENSAGEM_DO_LACO_DE_LEAD } from "@/lib/schemas/webhooks";
import {
  ID_DAS_CONDICOES,
  PROBLEMAS,
  desenhoDaRegra,
  desenhoDaTela,
  excluirCaixa,
  excluirLigacao,
  inserirDepois,
  ligar,
  organizar,
  percorrer,
  proximoId,
  validarDesenho,
  SAIDA_DEPOIS,
  type AcaoDaRegra,
  type CaixaDoDesenho,
  type DadosDaCaixa,
  type Desenho,
  type ProblemaDoDesenho,
  type RegraGravada,
} from "@/lib/automation/desenho-da-regra";
import { defaultActionConfig } from "@/app/app/webhooks/_components/ActionConfigForm";
import {
  MAXIMO_DE_PASSOS,
  PASSO_ESPERAR,
  PASSO_SE,
  caminhoDaChave,
  ehPassoDeFluxo,
  type SaidaDoSe,
} from "@/lib/automation/passos";
import { ACTION_LABELS, type ActionType } from "@/app/app/webhooks/_components/labels";

import type { ModeloDeAutomacao } from "@/lib/nautilus/modelos-de-automacao";

import { CaixaDaAutomacao, type NoDaAutomacao } from "./CaixaDaAutomacao";
import { DND_DA_AUTOMACAO, PaletaDaAutomacao, type ItemDaPaleta } from "./PaletaDaAutomacao";
import {
  PainelDaAcao,
  PainelDaLigacao,
  PainelDasCondicoes,
  PainelDoGatilho,
  ResumoDaAutomacao,
} from "./PainelDaCaixa";

// Fora do componente: o React Flow remonta os nós se `nodeTypes` muda a cada render.
const nodeTypes: NodeTypes = {
  gatilho: CaixaDaAutomacao,
  condicoes: CaixaDaAutomacao,
  acao: CaixaDaAutomacao,
};

const VOLTAR = "/app/webhooks?aba=automacoes";

function paraNos(desenho: Desenho): NoDaAutomacao[] {
  return desenho.caixas.map((c) => ({
    id: c.id,
    type: c.type,
    position: c.position,
    data: c.data,
  }));
}
function paraLigacoes(desenho: Desenho): Edge[] {
  // A saída do "se" é a alça de onde a ligação sai (`sourceHandle`). A ligação
  // comum de um "se" sai da alça "depois".
  const ses = new Set(
    desenho.caixas
      .filter((c) => c.data.kind === "acao" && c.data.acao.type === PASSO_SE)
      .map((c) => c.id),
  );
  return desenho.ligacoes.map((l) => ({
    id: l.id,
    source: l.source,
    target: l.target,
    sourceHandle: l.saida ?? (ses.has(l.source) ? SAIDA_DEPOIS : null),
  }));
}
const saidaDaAlca = (alca: string | null | undefined): SaidaDoSe | undefined =>
  alca === "sim" || alca === "nao" ? alca : undefined;
/** O passo novo do fluxo, já preenchido com o caso mais comum. */
function passoNovo(tipo: typeof PASSO_ESPERAR | typeof PASSO_SE): AcaoDaRegra {
  return tipo === PASSO_ESPERAR
    ? { type: PASSO_ESPERAR, config: { quantidade: 1, unidade: "dias" } }
    : {
        type: PASSO_SE,
        config: {
          combinar: "todas",
          condicoes: [{ field: "fluxo.cliente_respondeu", op: "eq", value: "sim" }],
        },
      };
}
/** A "versão salva" para o aviso de alterações: nome, dados e ligações — nunca posição. */
function retrato(nome: string, desenho: Desenho): string {
  return JSON.stringify({
    nome,
    caixas: desenho.caixas.map((c) => [c.id, c.data]),
    ligacoes: desenho.ligacoes.map((l) => [l.source, l.target, l.saida ?? ""]).sort(),
  });
}

function regraGravadaDe(regra: AutomationRuleRow | null): RegraGravada | null {
  if (!regra) return null;
  return {
    trigger_event: regra.trigger_event,
    trigger_config: regra.trigger_config,
    // As condições vão INTEIRAS: quem decide se o desenho as edita (lista) ou as
    // preserva (grupo `{any:[…]}`) é o `desenhoDaRegra` (#2727). Achatar aqui
    // antes era o começo da destruição — a regra voltava como "todas".
    conditions: regra.conditions,
    actions: regra.actions,
  };
}

interface Props {
  regra: AutomationRuleRow | null;
  /** Nautilus: a automação nova que nasce de um modelo pronto, já desenhada. */
  modelo?: ModeloDeAutomacao | null;
}

/**
 * Abaixo de `lg` o "Adicionar caixa" flutua no canto de baixo do quadro, então
 * o ajuste da vista deixa 72px livres embaixo para ele não cobrir a última
 * caixa. No computador o botão não existe e a folga é a de sempre.
 */
const LARGURA_DO_CELULAR = "(max-width: 1023.98px)";
const FOLGA_NO_COMPUTADOR: NonNullable<FitViewOptions["padding"]> = 0.2;
const FOLGA_NO_CELULAR: NonNullable<FitViewOptions["padding"]> = {
  x: 0.2,
  top: 0.1,
  bottom: "72px",
};
function ouvirLarguraDoCelular(avisar: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const consulta = window.matchMedia(LARGURA_DO_CELULAR);
  consulta.addEventListener("change", avisar);
  return () => consulta.removeEventListener("change", avisar);
}
const eCelular = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia(LARGURA_DO_CELULAR).matches;

export function CanvasDaAutomacao({ regra, modelo = null }: Props) {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { fitView, screenToFlowPosition } = useReactFlow();
  const celular = useSyncExternalStore(ouvirLarguraDoCelular, eCelular, () => false);
  const folgaDoAjuste = celular ? FOLGA_NO_CELULAR : FOLGA_NO_COMPUTADOR;
  const regraGravada = useMemo(
    () => regraGravadaDe(regra) ?? modelo?.regra ?? null,
    [regra, modelo],
  );
  // O desenho inicial nasce UMA vez: refetch da lista não pode atropelar edição.
  const inicial = useMemo(
    () => organizar(desenhoDaRegra(regraGravada)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [nos, setNos, onNodesChange] = useNodesState<NoDaAutomacao>(paraNos(inicial));
  const [ligacoes, setLigacoes, onEdgesChange] = useEdgesState<Edge>(paraLigacoes(inicial));
  const [nome, setNome] = useState(regra?.name ?? (modelo ? t(modelo.nome) : ""));
  // O modelo ainda não está gravado: nasce com alterações, para o salvar valer.
  const [salvo, setSalvo] = useState(() =>
    modelo && !regra ? "" : retrato(regra?.name ?? "", inicial),
  );
  const [ativo, setAtivo] = useState(regra?.is_active ?? false);
  const [noSelecionado, setNoSelecionado] = useState<string | null>(null);
  const [ligacaoSelecionada, setLigacaoSelecionada] = useState<string | null>(null);
  const [problemasGerais, setProblemasGerais] = useState<ProblemaDoDesenho[]>([]);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [paletaAberta, setPaletaAberta] = useState(false);
  const criar = useCreateAutomationRule();
  const atualizar = useUpdateAutomationRule();
  const salvando = criar.isPending || atualizar.isPending;

  const desenho = useMemo(
    () =>
      desenhoDaTela(
        nos,
        ligacoes.map((l) => ({
          id: l.id,
          source: l.source,
          target: l.target,
          saida: saidaDaAlca(l.sourceHandle),
        })),
      ),
    [nos, ligacoes],
  );
  const percurso = useMemo(() => percorrer(desenho), [desenho]);
  const evento = percurso.gatilho?.data.kind === "gatilho" ? percurso.gatilho.data.evento : "";
  const sujo = retrato(nome, desenho) !== salvo;

  const tituloDaAcao = useCallback(
    (acao: AcaoDaRegra) =>
      acao.type === "ai_decide"
        ? t("A IA decide")
        : acao.type === PASSO_ESPERAR
          ? t("Esperar")
          : acao.type === PASSO_SE
            ? t("Se")
            : t(ACTION_LABELS[acao.type as ActionType] ?? acao.type),
    [t],
  );
  const tituloDaCaixa = useCallback(
    (c: { data: DadosDaCaixa }) =>
      c.data.kind === "gatilho"
        ? t("Gatilho")
        : c.data.kind === "condicoes"
          ? t("Condições")
          : tituloDaAcao(c.data.acao),
    [t, tituloDaAcao],
  );

  // A posição de cada caixa na fila, escrita em cima do título.
  const etapas = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of percurso.fila) {
      if (c.data.kind === "gatilho") m.set(c.id, t("Quando"));
      else if (c.data.kind === "condicoes")
        m.set(c.id, c === percurso.condicoes ? t("Se") : t("Fora do lugar"));
    }
    // No topo, "Então · Ação n"; dentro de um caminho do "se", a saída e a posição.
    for (const [chave, c] of percurso.porCaminho) {
      const caminho = caminhoDaChave(chave) ?? [];
      const posicao = Number(caminho[caminho.length - 1] ?? 0) + 1;
      const saida = caminho[caminho.length - 2];
      m.set(
        c.id,
        saida === undefined
          ? `${t("Então")} · ${t("Ação")} ${posicao}`
          : `${saida === "sim" ? t("Se sim") : t("Se não")} · ${posicao}`,
      );
    }
    for (const c of desenho.caixas) if (!m.has(c.id)) m.set(c.id, t("Fora da automação"));
    return m;
  }, [percurso, desenho, t]);

  const nosNaTela = useMemo(
    () =>
      nos.map((n) => ({
        ...n,
        data: { ...n.data, etapa: etapas.get(n.id), eventoDaRegra: evento },
      })),
    [nos, etapas, evento],
  );
  const ligacoesNaTela = useMemo(
    () =>
      ligacoes.map((l) => {
        const origem = nos.find((n) => n.id === l.source);
        return {
          ...l,
          type: "smoothstep" as const,
          label:
            origem?.data.kind === "condicoes"
              ? t("se atender")
              : l.sourceHandle === "sim"
                ? t("sim")
                : l.sourceHandle === "nao"
                  ? t("não")
                  : l.sourceHandle === SAIDA_DEPOIS
                    ? t("depois")
                    : undefined,
          selected: l.id === ligacaoSelecionada,
        };
      }),
    [ligacoes, nos, ligacaoSelecionada, t],
  );

  /** Troca o desenho inteiro, mantendo o que o React Flow já mediu de cada caixa. */
  const aplicar = useCallback(
    (novo: Desenho) => {
      setNos((atuais) =>
        novo.caixas.map((c) => {
          const antigo = atuais.find((n) => n.id === c.id);
          return antigo
            ? { ...antigo, position: c.position, data: c.data }
            : { id: c.id, type: c.type, position: c.position, data: c.data };
        }),
      );
      setLigacoes(paraLigacoes(novo));
    },
    [setNos, setLigacoes],
  );

  const reorganizar = useCallback(
    (base: Desenho) => {
      const alturas = new Map(
        nos.map((n) => [n.id, n.measured?.height ?? 0] as const).filter(([, h]) => h > 0),
      );
      aplicar(organizar(base, alturas));
      window.setTimeout(
        () => void fitView({ padding: folgaDoAjuste, duration: 200, maxZoom: 1 }),
        0,
      );
    },
    [nos, aplicar, fitView, folgaDoAjuste],
  );

  // Nautilus (Etapa 8): a caixa é mais alta que a estimativa do arranjo; assim
  // que as caixas são medidas, o desenho se arruma uma vez com a altura real,
  // para nenhuma encostar na de baixo. Posição não é gravada.
  const medidas = useNodesInitialized();
  const arrumouComMedida = useRef(false);
  useEffect(() => {
    if (!medidas || arrumouComMedida.current) return;
    arrumouComMedida.current = true;
    reorganizar(desenho);
  }, [medidas, reorganizar, desenho]);

  const mudarDados = useCallback(
    (id: string, dados: DadosDaCaixa) => {
      // Editar uma caixa tira dela o aviso antigo: o próximo salvar confere de novo.
      setNos((atuais) => atuais.map((n) => (n.id === id ? { ...n, data: dados } : n)));
    },
    [setNos],
  );

  const adicionar = useCallback(
    (tipo: ItemDaPaleta, posicao?: { x: number; y: number }) => {
      if (tipo === "condicoes" && desenho.caixas.some((c) => c.data.kind === "condicoes")) {
        setNoSelecionado(ID_DAS_CONDICOES);
        setLigacaoSelecionada(null);
        toast.info(t("As condições ficam numa caixa só. Acrescente a nova condição nela."));
        return;
      }
      if (tipo !== "condicoes" && acoesQueFechamLaco(evento, [{ type: tipo }]).length > 0) {
        toast.error(t(MENSAGEM_DO_LACO_DE_LEAD));
        return;
      }
      if (tipo !== "condicoes" && !posicao && percurso.acoes.length >= MAXIMO_DE_PASSOS) {
        toast.error(t(PROBLEMAS.passosDemais));
        return;
      }
      const id =
        tipo === "condicoes"
          ? ID_DAS_CONDICOES
          : proximoId(
              desenho.caixas.map((c) => c.id),
              "acao",
            );
      const nova: CaixaDoDesenho =
        tipo === "condicoes"
          ? {
              id,
              type: "condicoes",
              position: posicao ?? { x: 0, y: 0 },
              data: { kind: "condicoes", linhas: [{ field: "", op: "eq", value: "" }] },
            }
          : {
              id,
              type: "acao",
              position: posicao ?? { x: 0, y: 0 },
              data: {
                kind: "acao",
                acao: ehPassoDeFluxo(tipo)
                  ? passoNovo(tipo)
                  : (defaultActionConfig(tipo) as unknown as AcaoDaRegra),
              },
            };
      setNoSelecionado(id);
      setLigacaoSelecionada(null);
      if (posicao) {
        // Soltar no canvas: a caixa fica onde caiu, e a ligação é feita à mão.
        aplicar({ caixas: [...desenho.caixas, nova], ligacoes: desenho.ligacoes });
        return;
      }
      reorganizar(inserirDepois(desenho, noSelecionado, nova));
    },
    [desenho, evento, percurso.acoes.length, noSelecionado, aplicar, reorganizar, t],
  );

  const onConnect = useCallback(
    (conexao: Connection) => {
      const r = ligar(
        desenho,
        conexao.source,
        conexao.target,
        conexao.sourceHandle === SAIDA_DEPOIS ? SAIDA_DEPOIS : saidaDaAlca(conexao.sourceHandle),
      );
      if (!r.ok) {
        if (r.recusa) toast.error(t(r.recusa));
        return;
      }
      aplicar(r.desenho);
      if (r.aviso) toast.info(t(r.aviso));
    },
    [desenho, aplicar, t],
  );

  const excluirSelecao = useCallback(() => {
    if (noSelecionado) {
      reorganizar(excluirCaixa(desenho, noSelecionado));
      setNoSelecionado(null);
    } else if (ligacaoSelecionada) {
      aplicar(excluirLigacao(desenho, ligacaoSelecionada));
      setLigacaoSelecionada(null);
    }
  }, [noSelecionado, ligacaoSelecionada, desenho, reorganizar, aplicar]);

  const salvar = useCallback(async () => {
    const resultado = validarDesenho({ nome, desenho, regraGravada });
    const porCaixa = new Map<string, ProblemaDoDesenho[]>();
    for (const p of resultado.problemas) {
      if (p.caixa) porCaixa.set(p.caixa, [...(porCaixa.get(p.caixa) ?? []), p]);
    }
    setNos((atuais) =>
      atuais.map((n) => ({ ...n, data: { ...n.data, problemas: porCaixa.get(n.id) } })),
    );
    setProblemasGerais(resultado.problemas.filter((p) => p.caixa === null));
    if (!resultado.ok) {
      setNoSelecionado(null);
      setLigacaoSelecionada(null);
      toast.error(t("A automação não foi salva. Corrija os pontos marcados nas caixas."));
      return;
    }
    try {
      if (regra) {
        await atualizar.mutateAsync({ id: regra.id, ...resultado.corpo });
        setSalvo(retrato(nome, desenho));
        toast.success(t("Automação atualizada."));
      } else {
        const criada = await criar.mutateAsync(resultado.corpo);
        toast.success(t("Automação criada — ligue quando estiver pronta."));
        setSalvo(retrato(nome, desenho));
        // A regra nova entra na lista antes de trocar de endereço: a tela da
        // automação gravada abre direto, sem esperar a lista recarregar.
        qc.setQueryData<{ data: AutomationRuleRow[] }>(["automation-rules"], (velho) =>
          velho
            ? { data: [...velho.data.filter((r) => r.id !== criada.data.id), criada.data] }
            : { data: [criada.data] },
        );
        router.replace(`/app/webhooks/automacoes/${criada.data.id}`);
      }
    } catch {
      /* showApiError já mostrou o toast */
    }
  }, [nome, desenho, regraGravada, regra, atualizar, criar, router, qc, setNos, t]);

  const alternarAtivo = useCallback(
    (ligar: boolean) => {
      if (!regra) return;
      setAtivo(ligar);
      atualizar.mutate(
        { id: regra.id, is_active: ligar },
        {
          onSuccess: () => toast.success(ligar ? t("Automação ligada.") : t("Automação pausada.")),
          onError: () => setAtivo(!ligar),
        },
      );
    },
    [regra, atualizar, t],
  );

  const onNodeClick = useCallback<NodeMouseHandler<NoDaAutomacao>>((_, no) => {
    setNoSelecionado(no.id);
    setLigacaoSelecionada(null);
  }, []);
  const onEdgeClick = useCallback<EdgeMouseHandler>((_, l) => {
    setLigacaoSelecionada(l.id);
    setNoSelecionado(null);
  }, []);
  const onPaneClick = useCallback(() => {
    setNoSelecionado(null);
    setLigacaoSelecionada(null);
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const tipo = e.dataTransfer.getData(DND_DA_AUTOMACAO) as ItemDaPaleta | "";
      if (!tipo) return;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      adicionar(tipo, { x: Math.round(p.x - 112), y: Math.round(p.y - 24) });
    },
    [screenToFlowPosition, adicionar],
  );

  const selecionado = nos.find((n) => n.id === noSelecionado) ?? null;
  const ligacao = ligacoes.find((l) => l.id === ligacaoSelecionada) ?? null;
  /**
   * #2727 — a caixa de condições que guarda um grupo do topo (`{any:[…]}`) NÃO
   * pode ser excluída: `corpoDoDesenho` devolve o grupo por ela, e sem a caixa o
   * salvar mandaria `[]`, que vale "todas" — a regra passaria a disparar para
   * todo mundo. O desenho recusa editar e grava o grupo como está.
   */
  const preservadas = desenho.caixas.some(
    (c) => c.data.kind === "condicoes" && Boolean(c.data.grupoPreservado),
  );
  const selecionadoGuardaGrupo =
    selecionado?.data.kind === "condicoes" && Boolean(selecionado.data.grupoPreservado);
  const podeExcluir = Boolean(
    (selecionado && selecionado.data.kind !== "gatilho" && !selecionadoGuardaGrupo) || ligacao,
  );

  const painel = selecionado ? (
    selecionado.data.kind === "gatilho" ? (
      <PainelDoGatilho
        dados={selecionado.data}
        etapa={etapas.get(selecionado.id)}
        onEvento={(novo) => {
          const dados = selecionado.data;
          if (dados.kind !== "gatilho" || novo === dados.evento) return;
          // Trocar o gatilho limpa as condições e a fonte — o mesmo do editor em lista.
          setNos((atuais) =>
            atuais.map((n) => {
              if (n.id === selecionado.id && n.data.kind === "gatilho") {
                return {
                  ...n,
                  data: {
                    ...n.data,
                    evento: novo,
                    tela: {
                      ...n.data.tela,
                      fonte: novo === "lead.created" ? n.data.tela.fonte : null,
                    },
                  },
                };
              }
              if (n.data.kind === "condicoes") return { ...n, data: { ...n.data, linhas: [] } };
              return n;
            }),
          );
        }}
        onTela={(tela) =>
          selecionado.data.kind === "gatilho" &&
          mudarDados(selecionado.id, { kind: "gatilho", evento: selecionado.data.evento, tela })
        }
        // Nautilus (9916): as ações como estão no desenho (as dos caminhos do
        // "se" são caixas também), para o gatilho de botão achar os botões dela.
        regraAtual={
          regra
            ? {
                id: regra.id,
                name: nome || regra.name,
                actions: desenho.caixas.flatMap((c) =>
                  c.data.kind === "acao" ? [c.data.acao] : [],
                ),
              }
            : null
        }
      />
    ) : selecionado.data.kind === "condicoes" ? (
      <PainelDasCondicoes
        dados={selecionado.data}
        evento={evento}
        etapa={etapas.get(selecionado.id)}
        onLinhas={(linhas) => mudarDados(selecionado.id, { kind: "condicoes", linhas })}
      />
    ) : (
      <PainelDaAcao
        acao={selecionado.data.acao}
        problemas={selecionado.data.problemas}
        etapa={etapas.get(selecionado.id)}
        evento={evento}
        onAcao={(acao) => mudarDados(selecionado.id, { kind: "acao", acao })}
      />
    )
  ) : ligacao ? (
    <PainelDaLigacao
      origem={tituloDaCaixa(
        nos.find((n) => n.id === ligacao.source) ?? { data: { kind: "condicoes", linhas: [] } },
      )}
      destino={tituloDaCaixa(
        nos.find((n) => n.id === ligacao.target) ?? { data: { kind: "condicoes", linhas: [] } },
      )}
      onExcluir={() => setConfirmarExclusao(true)}
    />
  ) : null;

  return (
    <div
      // A altura vem da página (que desconta o cabeçalho da casca); o mínimo
      // segura o canvas quando o hospedeiro não tem altura definida (#3153).
      className="flex h-full min-h-[28rem] w-full flex-col gap-3"
      onKeyDown={(e) => {
        const alvo = e.target as HTMLElement;
        const digitando = /INPUT|TEXTAREA|SELECT/.test(alvo.tagName) || alvo.isContentEditable;
        if ((e.key === "Delete" || e.key === "Backspace") && !digitando && podeExcluir) {
          e.preventDefault();
          setConfirmarExclusao(true);
        }
      }}
    >
      {/* A barra de cima é um cartão branco. Sem `ds-vidro` de propósito: nada
          rola por baixo dela, e desfoque num ancestral atrapalha o arraste. */}
      {/* No celular são duas linhas: o nome na primeira, com a largura toda (antes
          ele cortava sem reticências em 256px), e na segunda o aviso de não
          salvo e os botões, com Organizar e Excluir só no ícone. O selo de
          situação fica só no computador: no celular o botão "Criar automação" e
          o interruptor "Ligada/Pausada" já dizem o mesmo. No computador o nome
          cresce até 448px: preso em 256px, ele cortava com 300px vazios ao lado. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl bg-surface px-3 py-2 shadow-sm lg:px-4">
        <div className="flex min-w-0 items-center gap-2 max-lg:basis-full lg:flex-1">
          <Button type="button" variant="ghost" size="icon" asChild>
            <Link href={VOLTAR} aria-label={t("Voltar para as automações")}>
              <CaretLeft size={16} aria-hidden />
            </Link>
          </Button>
          {/* O nome é uma caixa de texto de DUAS linhas no celular: numa linha
              só ele cortava ("Faltou ao horário, chama para re…"). No computador
              volta a ter uma linha, com 36px. Enter não quebra linha: o nome é
              uma frase só, e Enter só sai do campo. */}
          <Textarea
            value={nome}
            onChange={(e) => setNome(e.target.value.replace(/\r?\n/g, " "))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            rows={2}
            placeholder={t("Boas-vindas a contato novo")}
            maxLength={120}
            aria-label={t("Nome da automação")}
            className="min-h-0 min-w-0 flex-1 resize-none border-transparent bg-transparent px-3 py-1.5 text-base leading-snug font-semibold shadow-none hover:bg-surface-elevated focus-visible:bg-surface lg:h-9 lg:max-w-md lg:flex-1 lg:overflow-hidden lg:py-2 lg:text-sm lg:whitespace-nowrap"
          />
          <Badge
            variant={regra && ativo ? "success" : "neutral"}
            className="whitespace-nowrap max-lg:hidden"
          >
            {!regra ? t("Ainda não criada") : ativo ? t("Ativa") : t("Pausada")}
          </Badge>
          {sujo ? (
            <Badge
              variant="warning"
              className="whitespace-nowrap max-lg:hidden"
              data-testid="designer-alteracoes"
            >
              {t("Alterações não salvas")}
            </Badge>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 max-lg:w-full">
          {sujo ? (
            <Badge variant="warning" className="mr-auto whitespace-nowrap lg:hidden">
              {t("Não salvo")}
            </Badge>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => reorganizar(desenho)}
            aria-label={t("Organizar")}
            className="max-lg:ml-auto max-lg:w-11 max-lg:px-0"
          >
            <TreeStructure size={14} aria-hidden className="lg:mr-1" />
            <span className="max-lg:hidden">{t("Organizar")}</span>
          </Button>
          {podeExcluir ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="text-destructive max-lg:w-11 max-lg:px-0"
              onClick={() => setConfirmarExclusao(true)}
              aria-label={selecionado ? t("Excluir caixa") : t("Excluir ligação")}
              data-testid="designer-excluir"
            >
              <Trash size={14} aria-hidden className="lg:mr-1" />
              <span className="max-lg:hidden">
                {selecionado ? t("Excluir caixa") : t("Excluir ligação")}
              </span>
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            onClick={() => void salvar()}
            disabled={salvando}
            data-testid="designer-salvar"
          >
            {salvando ? t("Salvando…") : regra ? t("Salvar alterações") : t("Criar automação")}
          </Button>
          {regra ? (
            <label className="flex min-h-11 items-center gap-2 rounded-full bg-surface-elevated px-3 text-sm font-medium text-text lg:min-h-8">
              <Switch
                checked={ativo}
                disabled={atualizar.isPending}
                onCheckedChange={alternarAtivo}
                aria-label={ativo ? t("Pausar automação") : t("Ligar automação")}
              />
              <span className="max-sm:sr-only">{ativo ? t("Ligada") : t("Pausada")}</span>
            </label>
          ) : null}
        </div>
      </div>

      {preservadas ? (
        <div
          role="note"
          className="rounded-xl bg-surface-elevated px-4 py-2 text-xs text-text-muted"
        >
          {t(
            "Esta automação combina as condições por um grupo (qualquer uma, ou um grupo dentro de outro). Este desenho não edita esse grupo: ele é gravado como está.",
          )}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 gap-3">
        <PaletaDaAutomacao
          evento={evento}
          temCondicoes={desenho.caixas.some((c) => c.data.kind === "condicoes")}
          onAdd={(tipo) => adicionar(tipo)}
        />
        <Sheet open={paletaAberta} onOpenChange={setPaletaAberta}>
          <SheetContent side="left" className="w-72 max-w-[85vw] gap-0 p-0 lg:hidden">
            <SheetTitle className="sr-only">{t("Adicionar caixa")}</SheetTitle>
            <PaletaDaAutomacao
              variant="mobile"
              evento={evento}
              temCondicoes={desenho.caixas.some((c) => c.data.kind === "condicoes")}
              onAdd={(tipo) => {
                adicionar(tipo);
                setPaletaAberta(false);
              }}
            />
          </SheetContent>
        </Sheet>

        <div
          className="relative min-h-0 min-w-0 flex-1 self-stretch overflow-hidden rounded-xl"
          data-testid="designer-canvas"
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
          }}
          onDrop={onDrop}
        >
          <ReactFlow
            nodes={nosNaTela}
            edges={ligacoesNaTela}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onEdgeClick={onEdgeClick}
            onPaneClick={onPaneClick}
            // Excluir passa pelo nosso caminho, que fecha a fila e nunca tira o gatilho.
            deleteKeyCode={null}
            defaultEdgeOptions={{ type: "smoothstep" }}
            connectionLineType={ConnectionLineType.SmoothStep}
            fitView
            // No celular, 72px livres embaixo: o "Adicionar caixa" flutua no canto
            // de baixo e cobria a última caixa ("vence em 1 dia").
            fitViewOptions={{ padding: folgaDoAjuste, maxZoom: 1 }}
            // A marca da biblioteca no canto ficava, no celular, por cima da barra
            // de baixo; a licença MIT permite esconder.
            proOptions={{ hideAttribution: true }}
          >
            <Background />
            {/* À direita, longe do "Adicionar caixa" do celular, que fica à
                esquerda: antes os dois dividiam o canto e o botão cobria o
                quarto controle. */}
            <Controls position="bottom-right" />
          </ReactFlow>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="absolute bottom-4 left-4 z-10 shadow-md lg:hidden"
            onClick={() => setPaletaAberta(true)}
          >
            <Plus size={14} aria-hidden /> {t("Adicionar caixa")}
          </Button>
        </div>

        {/* No desktop o painel fica sempre aberto (com o resumo quando nada está
            selecionado); abaixo de `lg` ele vira folha de baixo e só aparece com seleção,
            o mesmo arranjo do construtor de follow-up. */}
        <aside
          className={
            painel
              ? "fixed inset-x-0 bottom-[var(--rodape-ocupado,0px)] z-40 flex max-h-[75vh] flex-col overflow-hidden rounded-t-2xl bg-surface shadow-lg lg:static lg:z-auto lg:h-full lg:max-h-none lg:w-[22rem] lg:shrink-0 lg:rounded-xl lg:shadow-sm xl:w-96"
              : "hidden lg:flex lg:h-full lg:w-[22rem] lg:shrink-0 lg:flex-col lg:overflow-hidden lg:rounded-xl lg:bg-surface lg:shadow-sm xl:w-96"
          }
          data-testid="designer-painel"
        >
          {painel ? (
            <div className="flex shrink-0 justify-end p-2 lg:hidden">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onPaneClick}
                aria-label={t("Fechar")}
              >
                <X size={16} aria-hidden />
              </Button>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pt-0 lg:p-5">
            {painel ?? (
              <ResumoDaAutomacao
                percurso={percurso}
                evento={evento}
                problemasGerais={problemasGerais}
                nova={!regra}
                tituloDaAcao={tituloDaAcao}
              />
            )}
          </div>
        </aside>
      </div>

      <AlertDialog open={confirmarExclusao} onOpenChange={setConfirmarExclusao}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {selecionado ? t("Excluir esta caixa?") : t("Excluir esta ligação?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selecionado
                ? t(
                    "A caixa sai do desenho e a fila se fecha: o que vinha antes passa a ligar no que vinha depois. Nada muda na automação até você salvar.",
                  )
                : t("A ligação sai do desenho. Nada muda na automação até você salvar.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                setConfirmarExclusao(false);
                excluirSelecao();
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
