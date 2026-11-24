"use client";
import { Droppable } from "@hello-pangea/dnd";
import { useRef, useState, type CSSProperties } from "react";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";
import type { Lead } from "@/lib/types/leads";
import type { Stage } from "@/lib/kanban/types";
import { buildCardInput } from "@/lib/kanban/card-state";
import { intervaloDaColuna } from "@/lib/kanban/selecao";
import { formatSomaPorMoeda, formatValorDoNegocio, MOEDA_PADRAO, somaPorMoeda } from "@/lib/money";
import { totaisDaColuna, type ColunaDoQuadro } from "@/lib/kanban/quadro-por-etapa";
import { Plus } from "@/lib/ui/icons";
import { KanbanCard, type GestoDeSelecao } from "./KanbanCard";

interface StageColumnProps {
  stage: Stage;
  leads: Lead[];
  pipelineId: string;
  /** owner_user_id → nome, resolvido no board. O dono agente vem no lead. */
  ownerNames?: Map<string, string | null>;
  /** ids que o radar classificou como esfriando (fonte única, não recalculada). */
  coolingIds?: Set<string>;
  /** Propostas de retomada vivas, por lead. */
  reactivations?: Map<string, { proposalId: string; expiresAt: string }>;
  /** `settings.canonical_tags` do pipeline — a única tag que fica no card. */
  canonicalTags?: string[];
  selectedLeadIds?: Set<string>;
  /** leadId → quantos eventos remotos já chegaram (muda = pulsa de novo). */
  pulses?: Map<string, number>;
  /**
   * Marca/desmarca um conjunto de uma vez — a etapa inteira, ou o intervalo do
   * shift+clique. Existe separado de `onSelect` porque a coluna é a única que
   * sabe a ordem VISÍVEL dos cards (é ela que recebe a lista já filtrada), e
   * resolver o intervalo no board significaria reconstruir essa ordem lá.
   */
  onSelectMany?: (leadIds: string[], marcar: boolean) => void;
  /** Abrir o dossiê — atravessa o board até o card, como `pulses`. */
  onOpen?: (leadId: string) => void;
  /** "Mover para…" do menu do card — atravessa a coluna como `onOpen`. */
  etapas?: Stage[];
  onMoverPara?: (lead: Lead, stageId: string) => void;
  /** `manager`+ — mesmo corte de papel da rota que renomeia a etapa. */
  podeRenomear?: boolean;
  onRenomear?: (nome: string) => void;
  /**
   * Base E: "Adicionar" no pé da coluna abre o diálogo de novo negócio já nesta
   * etapa. Sem a prop o botão não existe (quem monta a coluna fora da página
   * do funil não tem o diálogo).
   */
  onAdicionar?: (stageId: string) => void;
  /**
   * O resumo da coluna contado no BANCO sobre a etapa inteira, com os filtros
   * (migration 9976). O quadro vem por página: `leads` são os cards carregados,
   * e o total, a soma e o ponderado do cabeçalho saem daqui. Sem `coluna`, a
   * conta é a dos `leads`, como era.
   */
  coluna?: ColunaDoQuadro;
  /** "Carregar mais": a próxima página só desta etapa. */
  onCarregarMais?: (stageId: string) => void;
  carregandoMais?: boolean;
}

/** As cores de etapa sem cor cadastrada, pela posição no funil. Tokens da régua. */
const CORES_POR_POSICAO = [
  "var(--color-accent-500)",
  "var(--color-success)",
  "var(--color-warning)",
  "var(--color-info)",
] as const;

export function StageColumn({
  stage,
  leads,
  pipelineId,
  ownerNames,
  coolingIds,
  reactivations,
  canonicalTags,
  selectedLeadIds,
  pulses,
  onSelectMany,
  onOpen,
  etapas,
  onMoverPara,
  podeRenomear = false,
  onRenomear,
  onAdicionar,
  coluna,
  onCarregarMais,
  carregandoMais = false,
}: StageColumnProps) {
  const t = useT();
  // O TOTAL É POR MOEDA (#1531). Antes ele somava todos os `value_cents` e
  // escrevia o resultado na moeda do primeiro negócio: R$ 5.000 e 5.000 € saíam
  // "R$ 10.000,00", um valor que não existe. Agora cada moeda tem o seu total,
  // lado a lado e sem conversão ("R$ 5.000,00 + 5000,00 €"). Com uma moeda só o
  // texto é exatamente o de antes — é o caso comum, e nele nada muda. (Antes
  // disso, o total saía SEMPRE em R$ por um `formatBRL` local com a moeda em
  // duro; `formatValorDoNegocio` é a fonte única e a régua ×100 do negócio.)
  //
  // `currency` NULL conta como `MOEDA_PADRAO`, porque é o que o card mostra
  // (`KanbanCard`): o total não pode discordar do card que está logo abaixo.
  //
  // Com o quadro por coluna, as somas vêm do BANCO (`coluna`), sobre a etapa
  // inteira: somar os cards carregados daria o total de 50 numa coluna de 5 mil.
  // A régua é a mesma (moeda nula é a padrão, valor nulo não soma).
  const moedaDoLead = (l: Lead) => l.currency ?? MOEDA_PADRAO;
  const doBanco = coluna ? totaisDaColuna(coluna) : null;
  const totais = doBanco?.totais ?? somaPorMoeda(leads, (l) => l.value_cents, moedaDoLead);
  // A ordem: primeiro a moeda com MAIS NEGÓCIOS COM VALOR na coluna (empate em
  // ordem alfabética), depois as demais em ordem alfabética. Conta negócios, não
  // soma valores — "mais valor" compararia centavos de moedas diferentes, o
  // mesmo erro que esta regra acaba. E não depende da posição dos cards: mover
  // um card na coluna não embaralha o cabeçalho.
  //
  // ponytail: o ideal é a moeda da ORGANIZAÇÃO primeiro, mas ela não chega ao
  // quadro (`ActiveOrg` traz o fuso e não a moeda). Como o negócio nasce na
  // moeda da organização (API e conversa), a mais frequente é, na prática, ela;
  // numa organização anterior a isso, os negócios antigos em BRL podem ganhar.
  // Upgrade: `currency` no embed `organizations(...)` de `lib/auth/server.ts`,
  // em `ActiveOrg`, e daí page → `PipelinePageClient` → `KanbanBoard` → uma prop
  // aqui que substitui `primeira`.
  const primeira = [
    ...(doBanco?.comValor ??
      somaPorMoeda(leads, (l) => (l.value_cents == null ? null : 1), moedaDoLead)),
  ].sort(([ma, na], [mb, nb]) => nb - na || ma.localeCompare(mb))[0]?.[0];
  // A faixa aparece quando alguma moeda soma mais de zero — o `total > 0` de
  // antes, por moeda. Coluna sem valor nenhum não mostra "R$ 0,00".
  const temTotal = [...totais.values()].some((cents) => cents > 0);

  // A linha "ponderado" (issue #1535): o que ESTA coluna representa quando a
  // etapa tem chance calibrada. Ganho e perda valem 100 e 0 NA REGRA
  // (`lib/leads/previsao.ts`), não na coluna. `null` = etapa sem calibração, e
  // aí a linha não aparece: exibir "R$ 0,00" seria um número que ninguém
  // calibrou lendo como uma promessa de zero.
  //
  // Também por moeda, com a mesma função de moeda e a mesma `primeira` do total:
  // mesmas moedas, na mesma ordem. Arredonda por negócio, como antes.
  const probDaColuna = stage.is_won ? 100 : stage.is_lost ? 0 : (stage.win_probability ?? null);
  // Do banco, o ponderado usa a chance da etapa no momento da leitura — a
  // mesma régua (ganho 100, perda 0, a calibrada, ou nada).
  const ponderados =
    probDaColuna === null
      ? null
      : doBanco
        ? (doBanco.ponderados ?? new Map<string, number>())
        : somaPorMoeda(
            leads,
            (l) =>
              l.value_cents == null ? null : Math.round((l.value_cents * probDaColuna) / 100),
            moedaDoLead,
          );

  const idsVisiveis = leads.map((l) => l.id);
  // O número da coluna é o da etapa INTEIRA com os filtros; os cards na tela
  // podem ser menos (a página). A seleção conta sobre o que está na tela.
  const total = coluna?.total ?? leads.length;
  const faltam = Math.max(total - leads.length, 0);
  const selecionadosAqui = idsVisiveis.filter((id) => selectedLeadIds?.has(id)).length;
  const todosSelecionados = idsVisiveis.length > 0 && selecionadosAqui === idsVisiveis.length;

  // A âncora do shift+clique. `useRef` e não `useState` de propósito: mudar a
  // âncora não muda nada na tela, e um `setState` aqui remontaria a coluna
  // inteira — inclusive o `Droppable` — a cada card marcado.
  const ancora = useRef<string | null>(null);

  const aoSelecionar = (leadId: string, gesto: GestoDeSelecao) => {
    if (gesto === "intervalo") {
      const faixa = intervaloDaColuna(idsVisiveis, ancora.current, leadId);
      ancora.current = leadId;
      onSelectMany?.(faixa, true);
      return;
    }
    ancora.current = leadId;
    onSelectMany?.([leadId], !selectedLeadIds?.has(leadId));
  };

  const alternarEtapa = () => {
    ancora.current = null;
    onSelectMany?.(idsVisiveis, !todosSelecionados);
  };
  // Base E: a cor da etapa é a barra no alto da coluna (era um ponto ao lado
  // do nome). Sem cor cadastrada, a barra fica no cinza da borda forte.
  //
  // Revisão de 18/11/2026: o desenho aprovado pinta cada etapa de uma cor. Sem
  // cor cadastrada, a etapa ganha uma da régua pela posição no funil (ganho em
  // verde, perda em vermelho); fora do quadro (sem `etapas`) segue o cinza.
  const posicao = etapas?.findIndex((e) => e.id === stage.id) ?? -1;
  const corPadrao = stage.is_won
    ? "var(--color-success)"
    : stage.is_lost
      ? "var(--color-error)"
      : posicao >= 0
        ? CORES_POR_POSICAO[posicao % CORES_POR_POSICAO.length]
        : undefined;
  const corDaEtapa = stage.color ?? corPadrao;
  const accentStyle: CSSProperties | undefined = corDaEtapa
    ? { borderTopColor: corDaEtapa }
    : undefined;
  // O total sem ",00" quando a soma é redonda: o cartão logo abaixo já escreve
  // "R$ 1.250", e a mesma tela não escreve dinheiro de dois jeitos. Com
  // centavos de verdade eles aparecem, porque arredondar um total mente.
  const formatarTotal = (cents: number, moeda: string) =>
    formatValorDoNegocio(cents, moeda, { semCentavos: cents % 100 === 0 });
  const quantosTexto = `${total} ${total === 1 ? t("negócio") : t("negócios")}`;

  return (
    <div
      /*
        BASE E: a coluna é um painel claro e translúcido, sem borda, com a cor
        da etapa numa barra no alto. Não usa `ds-vidro`: o desfoque de fundo
        (`backdrop-filter`) num ancestral vira referência para `position: fixed`,
        e o `@hello-pangea/dnd` posiciona o card arrastado assim.

        `w-[calc(100vw-2rem)]` no celular: uma etapa por vez, na largura da
        tela (o `<main>` tem 1rem de respiro de cada lado abaixo de `sm`). Quem
        troca de etapa é a faixa de etapas em cima do quadro ou o dedo para o
        lado; `snap-start` faz a rolagem parar na coluna em vez de deixá-la no
        meio de duas. De `sm` para cima volta a largura fixa de 15rem, onde a
        graça é ver várias etapas ao mesmo tempo: era 20rem e cabiam três e
        meia; o desenho aprovado mostra quatro e meia (revisão de 18/11/2026).

        No celular a coluna NÃO é caixa: o cartão do negócio já é o cartão, e
        coluna clara em volta dele era cartão dentro de cartão (DESIGN.md 6,
        regra 4). O painel translúcido volta de `sm` para cima.
      */
      className="flex min-h-full w-[calc(100vw-2rem)] shrink-0 snap-start flex-col sm:w-64 sm:rounded-xl sm:bg-surface/55"
      data-etapa-do-quadro={stage.id}
    >
      {/* Cabeçalho e total PRESOS no alto do quadro enquanto os cards rolam: com
          uma etapa comprida, é o que diz em que etapa se está olhando. O fundo
          opaco (`bg-background`) é o que impede os cards de aparecerem por baixo;
          por dentro, a mesma camada translúcida da coluna, para o tom não mudar.

          A BORDA DE CIMA É DO CABEÇALHO, não da coluna (#3030): ele é
          `sticky top-0`, e um contorno que fosse da coluna sairia da tela ao
          rolar. Na base E essa borda é a barra com a cor da etapa (3px), e
          viaja junto com o cabeçalho preso. */}
      <div
        className={cn(
          // A barra é do computador: no celular a coluna não é caixa, e quem
          // diz a etapa é a faixa de pílulas em cima do quadro.
          "sticky top-0 z-10 border-solid bg-background sm:rounded-t-xl sm:border-t-[3px]",
          !corDaEtapa && "border-t-border-strong",
        )}
        style={accentStyle}
        data-cabecalho-da-etapa
      >
        <div className="pb-2 sm:rounded-t-xl sm:bg-surface/55">
          {/* Revisão de 19/11/2026: `sm:px-2`, a mesma margem da área dos
              cartões (`sm:p-2`). Com `sm:px-3` o nome, o total e o cartão
              começavam em três x diferentes. `relative` ancora a caixa de
              seleção, que flutua no canto (ver abaixo). */}
          <div className="group/etapa relative flex items-center gap-2 px-1 pt-2 sm:px-2 sm:pt-3">
            {podeRenomear && onRenomear ? (
              // `key` pelo nome: remonta (e descarta o rascunho) quando o nome
              // GRAVADO muda — mesmo contrato de `NomeDaEtapa` em Configurações,
              // para uma edição feita em outra aba não ficar escondida atrás de
              // um rascunho velho aqui.
              // Dentro do <h2>: a coluna segue sendo título para quem navega
              // por leitor de tela, com ou sem permissão de renomear.
              <h2 className="flex min-w-0 flex-1">
                <NomeDaEtapaNoQuadro key={stage.name} nome={stage.name} onConfirmar={onRenomear} />
              </h2>
            ) : (
              <h2 className="min-w-0 flex-1 truncate text-base font-bold tracking-tight text-text sm:text-[15px]">
                {stage.name}
              </h2>
            )}
            {/* A contagem é um número solto, como no desenho (era pílula). */}
            {/* A contagem vai até a borda direita da coluna, alinhada aos
                cartões. Só quando a caixa de seleção aparece (hover, foco,
                toque ou seleção parcial) ela abre 24px para a caixa, que
                flutua por cima desse espaço. */}
            <span
              className={cn(
                "shrink-0 rounded-full bg-neutro-bg px-2 py-0.5 text-xs font-semibold text-neutro-fg tabular-nums transition-[margin] duration-fast ease-out max-sm:hidden",
                selecionadosAqui > 0
                  ? "mr-6"
                  : "group-focus-within/etapa:mr-6 group-hover/etapa:mr-6 pointer-coarse:mr-6",
              )}
            >
              {selecionadosAqui > 0 ? `${selecionadosAqui}/${leads.length}` : total}
            </span>
            {/* "Selecionar a etapa inteira" é o gesto que faz a ação em lote valer a
            pena: sem ele, mover trinta cards deixa de ser trinta arrastes e vira
            trinta cliques com modificador. Fica no cabeçalho porque é ali que a
            etapa é um objeto. Indeterminado quando a seleção é parcial: "alguns"
            e "nenhum" não podem ter a mesma aparência num controle que o próximo
            clique inverte.

            Base E (revisão de 18/11/2026): mudou para depois da contagem. No
            começo da linha, invisível, ela empurrava o nome 24px para a direita
            do total que fica embaixo dele. */}
            <input
              type="checkbox"
              checked={todosSelecionados}
              ref={(el) => {
                if (el) el.indeterminate = selecionadosAqui > 0 && !todosSelecionados;
              }}
              disabled={idsVisiveis.length === 0}
              onChange={alternarEtapa}
              aria-label={
                todosSelecionados
                  ? `${t("Desmarcar todos em")} ${stage.name}`
                  : `${t("Selecionar todos em")} ${stage.name}`
              }
              className={cn(
                "h-4 w-4 shrink-0 cursor-pointer accent-accent transition-opacity",
                // No computador a caixa flutua no canto e não reserva largura
                // na linha; no celular a contagem some e ela segue no fluxo.
                "sm:absolute sm:top-4 sm:right-2",
                "focus:opacity-100 disabled:cursor-default",
                // `pointer-coarse:opacity-100` pelo mesmo motivo da caixa do
                // card (ver `components/kanban/KanbanCard.tsx`): no toque o
                // hover nunca acontece, e "selecionar a etapa inteira" é o gesto
                // que faz a ação em lote valer a pena. Sem ele, mover trinta
                // cards no celular eram trinta arrastes.
                selecionadosAqui > 0
                  ? "opacity-100"
                  : "opacity-0 group-hover/etapa:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          </div>

          {/* No celular a linha diz "64 negócios · R$ 38.400", como o desenho:
              a faixa de etapas em cima já tem o nome. A contagem fica num irmão
              do total, e não dentro dele, para o total seguir sendo um texto só. */}
          <div className="flex items-baseline gap-1 px-1 pt-0.5 text-sm text-text-muted tabular-nums sm:px-2 sm:pt-0.5 sm:text-[13px]">
            <span className="shrink-0 sm:hidden">
              {selecionadosAqui > 0 ? `${selecionadosAqui}/${leads.length}` : quantosTexto}
              {temTotal ? " ·" : ""}
            </span>
            {temTotal && (
              <div className="min-w-0">
                {formatSomaPorMoeda(totais, formatarTotal, { primeira })}
                {ponderados !== null && (
                  <span className="ml-2 text-sm">
                    · {t("ponderado")} {formatSomaPorMoeda(ponderados, formatarTotal, { primeira })}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <Droppable droppableId={stage.id} type="LEAD">
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={cn(
              // 12px entre cartões: com 10px e cartão sem borda, a coluna
              // lia como uma faixa só (revisão de 19/11/2026).
              "flex flex-1 flex-col gap-3 px-0 py-2 transition-colors sm:p-2",
              snapshot.isDraggingOver && "bg-accent/5",
            )}
          >
            {leads.map((lead, idx) => (
              <KanbanCard
                key={lead.id}
                card={buildCardInput(lead, {
                  stageName: stage.name,
                  ownerNames,
                  coolingIds,
                  reactivations,
                  canonicalTags,
                })}
                lead={lead}
                index={idx}
                pipelineId={pipelineId}
                isSelected={selectedLeadIds?.has(lead.id)}
                isSelecting={(selectedLeadIds?.size ?? 0) > 0}
                pulseCount={pulses?.get(lead.id) ?? 0}
                onSelect={aoSelecionar}
                onOpen={onOpen}
                etapas={etapas}
                onMoverPara={onMoverPara}
              />
            ))}
            {provided.placeholder}
            {leads.length === 0 && !snapshot.isDraggingOver && (
              <div className="flex h-20 items-center justify-center text-xs text-text-muted">
                {t("vazio")}
              </div>
            )}
          </div>
        )}
      </Droppable>
      {coluna && onCarregarMais && faltam > 0 && (
        // "CARREGAR MAIS": a próxima página só desta etapa, com os mesmos
        // filtros. Fora do `Droppable`, como o "Adicionar": não é destino de
        // arraste nem card. Diz quantos faltam, para a coluna nunca parecer
        // inteira quando não está.
        <div className="pt-0 sm:p-2 sm:pt-0">
          <button
            type="button"
            onClick={() => onCarregarMais(stage.id)}
            disabled={carregandoMais}
            aria-label={`${t("Carregar mais")} ${stage.name}`}
            data-testid={`carregar-mais-${stage.id}`}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-medium text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:cursor-wait disabled:opacity-60 lg:min-h-9"
          >
            {carregandoMais
              ? t("Carregando…")
              : `${t("Carregar mais")} · ${t("faltam {n}").replace("{n}", faltam.toLocaleString("pt-BR"))}`}
          </button>
        </div>
      )}
      {onAdicionar && (
        // Fora do `Droppable`: o botão não é destino de arraste nem conta como
        // card. Fica no pé da coluna, que tem a altura da mais comprida.
        <div className="pt-0 sm:p-2 sm:pt-0">
          <button
            type="button"
            onClick={() => onAdicionar(stage.id)}
            aria-label={`${t("Adicionar negócio em")} ${stage.name}`}
            data-testid={`adicionar-na-etapa-${stage.id}`}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-surface/70 text-sm font-medium text-accent transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-9"
          >
            <Plus size={16} aria-hidden />
            {t("Adicionar")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * O nome da etapa, editado no lugar — direto no cabeçalho da coluna.
 *
 * Mesmo contrato de `NomeDaEtapa` (Configurações › Funis, que chama a MESMA
 * rota `PATCH /api/v1/pipelines/:id/stages/:stageId`): salva ao CONFIRMAR
 * (Enter ou sair do campo), nunca a cada tecla — um PATCH por caractere
 * dispararia a validação de nome duplicado no meio da digitação. O rascunho é
 * local; o `key={stage.name}` de quem chama remonta o campo quando o nome
 * GRAVADO muda, então uma edição feita em outra aba não fica escondida atrás
 * de um rascunho velho.
 */
function NomeDaEtapaNoQuadro({
  nome,
  onConfirmar,
}: {
  nome: string;
  onConfirmar: (nome: string) => void;
}) {
  const t = useT();
  const [rascunho, setRascunho] = useState(nome);
  // O Escape desfoca, e o desfoque chama `confirmar` na MESMA tecla: o
  // `rascunho` que ele lê ainda é o texto digitado, e sem esta marca o Escape
  // salvava o que devia desfazer (medido em renomear-etapa-no-quadro.test.tsx).
  const cancelado = useRef(false);

  function confirmar() {
    const limpo = rascunho.trim();
    if (cancelado.current || !limpo || limpo === nome) {
      cancelado.current = false;
      setRascunho(nome);
      return;
    }
    onConfirmar(limpo);
  }

  return (
    <input
      value={rascunho}
      maxLength={80}
      aria-label={`${t("Nome da etapa")} «${nome}»`}
      data-testid="nome-etapa-quadro"
      onChange={(e) => setRascunho(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          cancelado.current = true;
          e.currentTarget.blur();
        }
      }}
      // `-mx-1 px-1`: o fundo do hover ganha folga sem recuar a letra, que
      // começa na mesma margem do total e dos cartões.
      className="-mx-1 min-w-0 flex-1 truncate rounded-md bg-transparent px-1 py-0.5 text-base font-bold tracking-tight text-text outline-hidden hover:bg-surface focus:bg-surface sm:text-[15px]"
    />
  );
}
