"use client";
import { Draggable } from "@hello-pangea/dnd";
import type { MouseEvent } from "react";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";
import { formatValorDoNegocio, MOEDA_PADRAO } from "@/lib/money";
import { rotuloDaRecorrencia } from "@/lib/leads/valor-recorrente";
import type { Lead } from "@/lib/types/leads";
import type { Stage } from "@/lib/kanban/types";
import { resolveCardState, stageAgeLabel, type CardInput } from "@/lib/kanban/card-state";
import { KanbanCardActions } from "./KanbanCardActions";
import { NextActionSlot } from "./NextActionSlot";
import { ReactivationSlot } from "./ReactivationSlot";
import { ConversaSlot } from "./ConversaSlot";
import { ScoreSlot } from "./ScoreSlot";
import { OwnerBadge } from "./OwnerBadge";
import { ContatoNoCard } from "./ContatoNoCard";
import { ArquivosNoCard } from "./ArquivosNoCard";
import { TarefasNoCard } from "./TarefasNoCard";
import { MotivoDaPerda } from "./MotivoDaPerda";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { SeloDaOrigem } from "@/components/contacts/SeloDaOrigem";
import { useCamposDoCartao } from "@/hooks/kanban/useCamposDoCartao";
import { CheckCircle, Clock, Sparkle } from "@/lib/ui/icons";

/** Os dois gestos de seleção que o card sabe relatar. */
export type GestoDeSelecao = "alterna" | "intervalo";

interface KanbanCardProps {
  /** O que o card mostra — explicitamente NÃO é a linha do banco. */
  card: CardInput;
  /** A linha do lead, só para o menu de ações (que muta o lead). */
  lead: Lead;
  index: number;
  pipelineId: string;
  isSelected?: boolean;
  /**
   * Há seleção viva no quadro. Só muda a VISIBILIDADE da caixa (que fora disso
   * aparece no hover/foco): quando o usuário já está selecionando, esconder as
   * caixas dos outros cards transforma "clicar em mais um" numa caça ao pixel.
   */
  isSelecting?: boolean;
  /**
   * Contador de pulsos deste card (evento REMOTO). Muda a cada evento novo — é
   * a MUDANÇA que remonta o overlay e reinicia a animação; um booleano deixaria
   * o segundo evento dentro da janela passar despercebido.
   */
  pulseCount?: number;
  /**
   * `alterna` = um card entra/sai da seleção. `intervalo` = daqui até a âncora
   * (shift). Quem resolve o intervalo é a COLUNA, que é a única que conhece a
   * ordem visível dos cards — o card só relata o gesto.
   */
  onSelect?: (leadId: string, gesto: GestoDeSelecao) => void;
  /** Abrir o dossiê. Separado de `onSelect`: são gestos e intenções diferentes. */
  onOpen?: (leadId: string) => void;
  /** Repassados ao menu de ações ("Mover para…"). */
  etapas?: Stage[];
  onMoverPara?: (lead: Lead, stageId: string) => void;
}

/** Quantas etiquetas cabem no alto do cartão antes de virar contagem. */
const MAXIMO_DE_ETIQUETAS = 2;

function formatValor(cents: number | null, currency: string | null): string | null {
  // A régua do negócio (×100 em qualquer moeda) e o locale da moeda moram em
  // `formatValorDoNegocio` — a mesma função do total da coluna, para o card e o
  // topo da coluna nunca escreverem o mesmo dinheiro de dois jeitos.
  if (cents == null) return null;
  return formatValorDoNegocio(cents, currency ?? MOEDA_PADRAO, { semCentavos: true });
}

/**
 * O card do Kanban.
 *
 * Era de altura fixa (título sempre em 2 linhas, faixa do agente sempre
 * reservada). A base E, na revisão contra o desenho aprovado (18/11/2026),
 * trocou isso por altura do conteúdo: a reserva deixava um vão vazio em quase
 * todo card, e o desenho não tem vão. O valor continua com a linha dele (com
 * "Sem valor" quando não há), para o olho achar o número no mesmo lugar.
 *
 * Sem cor no cartão: o estado sai por extenso na faixa do agente.
 */
export function KanbanCard({
  card,
  lead,
  index,
  pipelineId,
  isSelected,
  isSelecting = false,
  pulseCount = 0,
  onSelect,
  onOpen,
  etapas,
  onMoverPara,
}: KanbanCardProps) {
  const t = useT();
  // Nautilus: o cartão (Etapa 7) diz "Sem valor" no lugar do traço e tira do
  // rodapé o nome da etapa, que a coluna já mostra.
  const value = formatValor(card.valueCents, card.currency);
  /**
   * A MENSALIDADE, ao lado do valor único (fatia 1 da #3602): o card escreve
   * "R$ 3.000 + R$ 500/mês". Os dois números aparecem — nunca a soma, que é
   * exatamente o que a issue pediu para não fazer — e o negócio de valor único
   * fica com a linha de sempre (o segundo trecho só existe quando há
   * recorrência). `semCentavos` acompanha o valor único: o card nunca mostrou
   * centavos, e a linha tem altura fixa.
   */
  const recorrente = rotuloDaRecorrencia(
    card.recurringValueCents,
    card.recurringPeriod,
    card.currency ?? MOEDA_PADRAO,
    { semCentavos: true, sufixo: t("/mês") },
  );
  const state = resolveCardState(card, t);
  const age = stageAgeLabel(card.hoursInStage, t);
  // Base E, lote 5: o que este cartão mostra é escolha de quem olha o quadro
  // ("Campos do cartão"). O padrão mostra tudo o que já aparecia antes.
  const { escolha: campos } = useCamposDoCartao(pipelineId);
  // O cartão do desenho abre pela PESSOA: foto, nome e, embaixo, o negócio.
  // Negócio sem contato (criado à mão, webhook) ou anonimizado continua com o
  // título na frente, como sempre foi.
  const nomeDoContato = lead.contact_name ?? null;
  // Muito negócio nasce com o nome da pessoa como título ("Guilherme Cerioli"
  // sobre "Guilherme Cerioli", visto na conta da Alfa em 20/11/2026). Aí o nome
  // aparece uma vez só, no lugar do título, que segue sendo o botão do dossiê.
  const tituloRepeteONome =
    !!nomeDoContato &&
    card.title.trim().toLocaleLowerCase("pt-BR") ===
      nomeDoContato.trim().toLocaleLowerCase("pt-BR");
  const nomeAcimaDoTitulo = !!nomeDoContato && !tituloRepeteONome;
  const ganho = lead.status === "won";
  const iaAtende = card.owner.kind === "ai" && lead.status === "open";

  // Clique ABRE o dossiê; ctrl/cmd+clique SELECIONA; shift+clique estende até a
  // âncora. "Clicar abre" é a convenção mais forte, e seleção múltipla é recurso
  // de poder, que tolera modificador. O arrasto continua funcionando porque o
  // dnd distingue clique de arrasto por movimento, não por handler.
  //
  // A CAIXA abaixo existe porque modificador não se descobre: até ela, a única
  // porta para o lote era saber que ctrl+clique fazia algo — e um recurso que
  // só quem já sabe encontra não é recurso, é folclore.
  //
  // ⚠️ UMA função, dois pontos de entrada — e a duplicação que existia aqui
  // custou o recurso inteiro no alvo mais óbvio. O TÍTULO é um `<button>` com
  // `stopPropagation()` (ver abaixo), então o clique nele NUNCA chega a este
  // handler; e o `onClick` do título ignorava os modificadores e abria o dossiê
  // sempre. Medido pela tela em 2026-09-04, com 6 cards e a âncora no 2º:
  //
  //   shift+clique no TÍTULO do 5º  → 1 marcado, 1 diálogo aberto (o dossiê)
  //   shift+clique no CORPO  do 5º  → 4 marcados, 0 diálogos
  //
  // O título é o maior e mais natural alvo do card. Quem lê "Segurando Shift,
  // um clique seleciona tudo entre o card anterior e o que você clicou" e clica
  // no card clica no nome dele — e recebia o dossiê.
  const decidirClique = (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): void => {
    if (e.shiftKey) {
      onSelect?.(card.id, "intervalo");
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      onSelect?.(card.id, "alterna");
      return;
    }
    onOpen?.(card.id);
  };
  const handleClick = (e: MouseEvent<HTMLDivElement>) => decidirClique(e);

  return (
    <Draggable draggableId={card.id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          // O dnd marca o handle como role="button"; com o menu de ações dentro,
          // isso vira nested-interactive no axe. "group" mantém o foco e o
          // teclado do dnd (tabIndex e handlers continuam vindo do spread) sem
          // aninhar dois controles — nada de aria-hidden nem de suprimir regra.
          role="group"
          aria-label={`${t("Lead")}: ${card.title}`}
          onClick={handleClick}
          // Tags saem do card (Lei A): ficam a um hover, sem ocupar altura.
          title={card.tags.length > 0 ? `Tags: ${card.tags.join(", ")}` : undefined}
          className={cn(
            // Base E: cartão branco, canto de 12px, sombra curta e sem borda.
            // Base E, lote 5: canto de 18px (abaixo dos 22px da coluna que o
            // contém); a sombra sobe um degrau no hover sem deslocar nada.
            // Respiro de 16px (era 14px): abaixo disso o telefone e o rodapé
            // encostavam na borda do cartão.
            "group relative overflow-hidden rounded-[18px] bg-surface",
            "p-4 shadow-sm transition-shadow duration-fast ease-out",
            "hover:shadow-md",
            snapshot.isDragging && "rotate-1 shadow-lg ring-1 ring-accent/40",
            isSelected && "ring-2 ring-accent",
          )}
        >
          {/* key = contador: cada evento remoto monta um overlay NOVO, e é isso
              que reinicia a animação. Fica no elemento interno — pôr no wrapper
              remontaria o draggable e quebraria o arrasto. */}
          {pulseCount > 0 && (
            <span
              key={pulseCount}
              aria-hidden
              // Observável de propósito: é assim que o teste prova que o
              // overlay REMONTOU (contador novo) em vez de ter sobrado do
              // evento anterior — e "sobrou" era exatamente o defeito.
              data-pulse={pulseCount}
              className="card-pulse pointer-events-none absolute inset-0"
            />
          )}
          {/* Base E (revisão de 18/11/2026): sem a borda colorida à esquerda.
              O desenho aprovado não pinta o cartão; o estado (parado, IA
              atendendo) continua dito por extenso na faixa do agente. */}

          {/* Base E: as etiquetas do negócio em selos, no alto do cartão. Até
              duas; o resto vira contagem (a lista inteira segue no `title` do
              cartão). Some por inteiro quando o negócio não tem etiqueta, como
              a conversa e o contato mais abaixo. */}
          {campos.etiquetas && card.tags.length > 0 && (
            <div
              className="mb-2 flex h-6 items-center gap-1.5 overflow-hidden pointer-coarse:pr-9"
              data-testid="card-etiquetas"
            >
              {card.tags.slice(0, MAXIMO_DE_ETIQUETAS).map((tag) => (
                <span
                  key={tag}
                  // O teto de 45% é para DUAS etiquetas dividirem a linha.
                  // Etiqueta sozinha cortava "Tratamento …" com metade da
                  // linha vazia ao lado.
                  // No toque a etiqueta é TEXTO, sem pílula: pílula de 18px lê
                  // como botão que o dedo não acerta, e tocar o cartão já abre
                  // o negócio (revisão no celular de 19/11/2026). Do segundo
                  // em diante, um "·" separa.
                  className={cn(
                    "truncate rounded-full bg-neutro-bg px-2 py-0.5 text-xs leading-4 font-medium text-neutro-fg",
                    "pointer-coarse:rounded-none pointer-coarse:bg-transparent pointer-coarse:px-0 pointer-coarse:text-text-muted",
                    "pointer-coarse:not-first:before:mr-1.5 pointer-coarse:not-first:before:content-['·']",
                    card.tags.length === 1 ? "max-w-full" : "max-w-[45%]",
                  )}
                >
                  {tag}
                </span>
              ))}
              {card.tags.length > MAXIMO_DE_ETIQUETAS && (
                <span className="shrink-0 text-xs text-text-muted tabular-nums">
                  +{card.tags.length - MAXIMO_DE_ETIQUETAS}
                </span>
              )}
            </div>
          )}

          {/* ① identidade. Base E (revisão de 18/11/2026): o título ocupa o
              que precisa (até duas linhas), sem a altura fixa de duas linhas
              que deixava um vão vazio sob título curto, e começa alinhado às
              etiquetas de cima. A caixa de seleção mudou para a direita, junto
              do menu: invisível, ela ocupava 16px antes do título e o recuava. */}
          {/* Base E, lote 5 (desenho aprovado do funil): a foto com o selo do
              canal à esquerda, o NOME da pessoa em negrito e o negócio embaixo,
              em cinza. Sem contato, o título do negócio segue na frente. */}
          <div className="flex items-start gap-3">
            {nomeDoContato ? (
              <AvatarDoContato
                nome={nomeDoContato}
                contatoId={lead.contact_id}
                temFoto={Boolean(lead.contact_has_avatar)}
                canal={campos.canal ? (lead.conversa?.channel ?? null) : null}
                className="mt-0.5 size-10"
              />
            ) : null}
            <div className="min-w-0 flex-1 pointer-coarse:pr-8">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-1.5">
                  {card.canonicalTag && (
                    <span
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                      title={card.canonicalTag}
                      // role="img": um span nu não aceita aria-label (aria-prohibited-attr).
                      role="img"
                      aria-label={`${t("Tag")}: ${card.canonicalTag}`}
                    />
                  )}
                  {/* O TÍTULO é o elemento ativável, não o card inteiro.
                  `role="group"` no card foi decisão da wave 2 (o dnd marca o
                  handle como button, e com o menu de ações dentro isso vira
                  nested-interactive no axe). Voltar o card para `button`
                  reintroduziria aquele defeito com cara de melhoria de
                  acessibilidade; deixar só onKeyDown daria uma ação que existe
                  e NÃO É DESCOBERTA por leitor de tela. O título como button
                  atende mouse, teclado e leitor sem desfazer a decisão antiga. */}
                  <div className="min-w-0">
                    {nomeAcimaDoTitulo ? (
                      <p
                        className="truncate text-[15px] leading-tight font-semibold tracking-tight text-text"
                        title={nomeDoContato}
                        data-testid="card-nome-do-contato"
                      >
                        {nomeDoContato}
                      </p>
                    ) : null}
                    <h3
                      className={cn(
                        "line-clamp-2 min-w-0",
                        nomeAcimaDoTitulo
                          ? "mt-0.5 text-[13px] leading-snug text-text-muted"
                          : "text-[15px] leading-snug font-semibold tracking-tight text-text",
                      )}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          // `stopPropagation` continua: sem ele o handler do card
                          // rodaria de novo e o gesto seria contado duas vezes (um
                          // ctrl+clique marcaria e desmarcaria no mesmo instante).
                          // Por isso a DECISÃO tem de ser tomada aqui também.
                          e.stopPropagation();
                          decidirClique(e);
                        }}
                        className="text-left hover:underline"
                      >
                        {card.title}
                      </button>
                    </h3>
                  </div>
                </div>
                {/* Base E, lote 5: caixa e menu flutuam no canto do cartão, fora
                    do fluxo. Reservar a largura deles na linha do nome cortava
                    "Juliana Prado" em "Juliana ..." em todo cartão; como
                    aparecem por opacidade e nunca empurram nada, o quadro
                    continua sem tremer com o mouse. */}
                <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
                  {/* Só a tinta é condicional: uma
                  caixa que aparece no hover EMPURRANDO o menu faria o quadro
                  tremer com o mouse. Some por opacidade, nunca por `hidden`.
                  `focus:opacity-100` no próprio input: uma caixa invisível e
                  tabulável seria armadilha de teclado. */}
                  <input
                    type="checkbox"
                    checked={Boolean(isSelected)}
                    aria-label={`${t("Selecionar")}: ${card.title}`}
                    onClick={(e) => {
                      // O card inteiro tem onClick (abre o dossiê): sem parar a
                      // propagação, marcar a caixa abriria o dossiê por cima.
                      e.stopPropagation();
                      onSelect?.(card.id, e.shiftKey ? "intervalo" : "alterna");
                    }}
                    onChange={() => {
                      /* estado vem de `isSelected`; quem decide é o onClick acima */
                    }}
                    className={cn(
                      "h-4 w-4 shrink-0 cursor-pointer accent-accent transition-opacity",
                      "focus:opacity-100 focus-visible:outline-2 focus-visible:outline-accent",
                      isSelected || isSelecting
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100",
                    )}
                  />
                  <KanbanCardActions
                    lead={lead}
                    pipelineId={pipelineId}
                    etapas={etapas}
                    onMoverPara={onMoverPara}
                  />
                </div>
              </div>

              {/* ② valor — altura reservada mesmo sem valor, senão o card encolhe.
              `card-valor` é o observável do teste: o MESMO elemento carrega o
              valor único e a mensalidade, para nenhuma tela de teste achar que
              "os dois aparecem" olhando dois lugares diferentes. */}
              {/* Lote 5, conferência pela tela: o tempo na etapa mora na linha do
                  valor, à direita. No rodapé ele disputava a linha com dono,
                  origem e tarefas, e a origem era espremida até "Ind", "G". */}
              <div className="flex items-baseline justify-between gap-2">
                {campos.valor ? (
                  <p
                    data-testid="card-valor"
                    className={cn(
                      "mt-0.5 flex min-h-7 items-baseline gap-1 leading-7 tabular-nums",
                      value || recorrente
                        ? "text-base font-bold tracking-tight text-text"
                        : "text-xs font-medium text-text-muted",
                    )}
                    title={recorrente ? `${value ?? ""} + ${recorrente}`.trim() : undefined}
                  >
                    {(value || recorrente) && (
                      <span className="truncate">{value ?? t("Sem valor único")}</span>
                    )}
                    {recorrente && (
                      <span className="shrink-0 text-xs font-medium text-text-muted">
                        {value ? "+ " : ""}
                        {recorrente}
                      </span>
                    )}
                    {!value && !recorrente && t("Sem valor")}
                  </p>
                ) : null}
                {campos.diasNaEtapa && state.showStageAge && age ? (
                  <span
                    className="ml-auto shrink-0 text-xs whitespace-nowrap text-text-muted tabular-nums"
                    data-testid="card-dias-na-etapa"
                  >
                    {age}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* ③ a linha do agente — um slot, três estados, nunca três blocos.
              `empty:hidden`: sem nada a dizer (negócio aberto e quieto) a faixa
              some, em vez de deixar um vão de 24px no meio do cartão. */}
          {/* `max-md:h-auto`: no celular os botões da retomada têm 44px
              (`ReactivationSlot`), e a faixa cresce com eles. */}
          <div className="mt-1.5 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-xs empty:hidden">
            {state.slot.type === "awaiting" && (
              // A proposta do agente é a ÚNICA linha do card com ação: é o
              // ponto onde a decisão do humano entra. Sem os botões aqui, o
              // texto seria só mais um aviso — e a wave existe porque avisar
              // sem poder decidir é o que já acontecia (o dado ficava no banco).
              <NextActionSlot
                label={state.slot.label}
                leadId={card.id}
                approvedSeq={lead.next_action?.seq ?? -1}
                pipelineId={pipelineId}
              />
            )}
            {state.slot.type === "reactivation" && (
              // O negócio parou E aqui está o que fazer. Mesma faixa, mesma
              // altura: o card não cresce quando o sistema tem algo a propor.
              <ReactivationSlot
                leadId={card.id}
                proposalId={state.slot.proposalId}
                expiresAt={state.slot.expiresAt}
                pipelineId={pipelineId}
              />
            )}
            {state.slot.type === "cooling" && (
              // -fg é a variante de TEXTO do token (o -warning puro dá 3.7:1 em
              // 12px); a cor cheia fica na borda de estado, que é gráfica.
              <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-warning-bg px-2.5 py-0.5 font-medium text-warning-fg">
                <Clock size={13} weight="bold" aria-hidden className="shrink-0" />
                <span className="truncate">{state.slot.label}</span>
              </span>
            )}
            {state.slot.type === "meter" && (
              <ScoreSlot
                probability={state.slot.probability}
                band={state.slot.band}
                reason={state.slot.reason}
                factors={state.slot.factors}
              />
            )}
            {state.slot.type === "idle" && (
              // Nautilus (6.3): negócio perdido diz por quê, na faixa que já
              // existe e estava vazia. O card não cresce.
              <MotivoDaPerda status={lead.status} motivo={lead.lost_reason} />
            )}
            {/* Base E, lote 5: os dois estados que o desenho escreve em selo e
                que a faixa deixava calados. Só quando nada mais ocupa a faixa:
                proposta, retomada e "sem resposta" pedem decisão e vencem. */}
            {state.slot.type === "idle" && ganho && (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-bg px-2.5 py-0.5 font-medium text-success-fg">
                <CheckCircle size={13} weight="bold" aria-hidden />
                {t("Ganho")}
              </span>
            )}
            {state.slot.type === "idle" && iaAtende && (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 font-medium text-accent-700">
                <Sparkle size={13} weight="fill" aria-hidden />
                {t("IA atendendo")}
              </span>
            )}
          </div>

          {/* A última mensagem, com atalho para o inbox. Fica ANTES do rodapé
              de dono/tempo porque é conteúdo do negócio, não metadado do card —
              e some por inteiro quando não há conversa. */}
          {campos.ultimaMensagem ? (
            <ConversaSlot
              conversa={lead.conversa}
              contactId={lead.contact_id}
              phone={lead.contact_phone}
            />
          ) : null}

          {/* Telefone, e-mail e links do contato — some por inteiro quando o
              negócio não tem nada disso, como a conversa acima. */}
          {campos.telefone ? <ContatoNoCard lead={lead} /> : null}

          {/* Os campos `file` do funil (#2829): contagem + o documento clicável.
              Fica junto do contato, entre o conteúdo do negócio e o rodapé de
              dono/tempo. Some por inteiro quando o funil não declara campo de
              arquivo — quem não usa o recurso não vê card diferente. */}
          <ArquivosNoCard lead={lead} />

          {/* ④ dono (+ selo de tarefas) · ⑤ tempo no estágio */}
          {/* Base E, lote 5: a origem entra em selo ao lado do dono, como no
              desenho; cada peça obedece aos "Campos do cartão".
              Revisão de 19/11/2026: o rodapé é UMA linha. Ele quebrava, e com
              nome de dono comprido o tempo na etapa ia sozinho para uma linha
              nova: 22px a mais por cartão, em metade do quadro, para mostrar
              "2 dias". O dono vira só o disco (o nome fica no `title`), e quem
              cede largura é a origem, que trunca. */}
          <div className="mt-2 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            <div className="contents">
              {campos.dona ? (
                <OwnerBadge
                  ownerKind={card.owner.kind}
                  ownerName={card.owner.name}
                  agentVersion={card.owner.agentVersion}
                  soDisco
                />
              ) : null}
              {campos.origem && lead.contact_source ? (
                <SeloDaOrigem
                  origem={lead.contact_source}
                  className="h-5 max-w-[9rem] min-w-0 px-2 text-xs"
                />
              ) : null}
              <TarefasNoCard tarefas={lead.tarefas} />
            </div>
          </div>
        </div>
      )}
    </Draggable>
  );
}
