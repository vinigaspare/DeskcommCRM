"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import type { Locale } from "date-fns";
import { format, formatDistanceToNowStrict } from "date-fns";
import { useT } from "@/hooks/i18n/useT";
import { CaretRight, Check, Robot, Sparkle } from "@/lib/ui/icons";
import { ChannelLogo } from "@/components/inbox/ChannelLogo";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ChipDeEtiqueta } from "@/components/tags/ChipDeEtiqueta";
import { OwnerBadge } from "@/components/kanban/OwnerBadge";
import {
  comandoDaConversa,
  esperaDaConversa,
  ROTULO_DO_COMANDO,
  STATUS_ENCERRADOS,
} from "@/lib/inbox/comando-da-conversa";
import { cn } from "@/lib/utils";
import type { ConversationWithContact } from "@/hooks/inbox/useConversationsRealtime";
import { rotuloParaAEquipe } from "@/lib/contacts/rotulo-do-contato";
import { telefoneParaLer } from "@/lib/channels/phone-variants";
import { rotuloDoCanalDaConversa } from "@/lib/channels/estado";

interface Props {
  conversation: ConversationWithContact;
  isSelected: boolean;
  onSelect: (id: string) => void;
  /** Posição 1-based na fila (G5-03). Presente só na visão Fila. */
  queuePosition?: number;
  /**
   * Mostrar POR ONDE a conversa entrou.
   *
   * Só com mais de um número conectado. Com um só, o rótulo seria a mesma
   * palavra em toda linha da lista — ruído que ensina o olho a ignorar a área
   * onde vivem os avisos que importam (bloqueado, tags).
   */
  mostrarCanal?: boolean;
  /** O nome do setor da conversa, quando há (`conversations.sector_id`). */
  nomeDoSetor?: string | null;
  /**
   * Mostrar QUEM está no comando de cada conversa.
   *
   * Mesma regra do canal, e pelo mesmo motivo: só quando o rótulo DISCRIMINA. Nas
   * abas "Fila" (todas sem dono), "Minhas" (todas do mesmo dono) e "IA" o badge
   * seria a mesma palavra em toda linha — ruído que ensina o olho a ignorar a
   * área onde vivem os avisos que importam. Quem decide é a lista, que é quem
   * sabe quantos donos distintos ela tem.
   */
  mostrarAtendente?: boolean;
  /**
   * Mostrar o ícone de robô na prévia da mensagem, quando quem manda é o
   * automático. Mesma regra dos dois badges acima: só quando DISCRIMINA. Na
   * aba "Automático" toda linha já é robô, e o ícone repetido em cada uma vira
   * ruído. Ausente ou `true` = mostra (comportamento anterior, seguro para o
   * teste que não passa esta prop).
   */
  mostrarAutomatico?: boolean;
  /**
   * A org tem atendimento automático de pé? Vem por PROP e não por hook: um hook
   * por linha faria 50 assinaturas de query na mesma lista para responder a MESMA
   * pergunta org-wide. `undefined` = "não sei", e a função trata isso como "não
   * afirme nada".
   */
  automaticoDaOrg?: boolean;
  /**
   * Marca esta linha no lote (#2484, F1). Presente só quando a seleção
   * múltipla está ligada — sem ela a caixa não aparece, e a lista continua
   * sendo o que era.
   */
  selecionado?: boolean;
  /**
   * Liga o modo de seleção: com esta prop a linha ganha a caixa de marcação.
   * A ação da caixa é SEPARADA do clique na linha — quem marca não abre a
   * conversa, e quem abre não marca.
   */
  onAlternarSelecao?: (id: string) => void;
  /**
   * Marca (ou desmarca) ESTA conversa como exemplo para o agente aprender
   * (#3006). Presente = a linha monta o controle; AUSENTE = a linha é
   * exatamente a que era, sem controle nenhum e sem selo — é o que mantém os
   * testes que renderizam a linha sozinha, e a lista que não oferece a ação.
   *
   * A CHAMADA À ROTA NÃO MORA AQUI, e isso é de propósito. Vem por prop, como
   * o `automaticoDaOrg`: uma resposta por lista, não por linha — e, medido, a
   * linha é renderizada sem `QueryClientProvider` em vários testes do repo, o
   * que faria um `useQueryClient()` aqui dentro derrubar todos eles com "No
   * QueryClient set". Quem faz o `POST .../usable-for-rag` é a lista.
   */
  onAlternarExemplo?: (id: string, enabled: boolean) => void;
}

/**
 * A COR SAI DE QUEM MANDA, NÃO DO STATUS.
 *
 * O mapa anterior era por `conversations.status`, e o `bg-purple-500` de
 * `ai_handling` era a mesma mentira das abas em forma de cor: `ai_handling` é
 * escrito por UM caminho só em produção, então a bolinha do automático quase
 * nunca aparecia — enquanto o robô atendia a maior parte da lista — e, quando
 * aparecia, sobrevivia ao silêncio, porque o status não muda quando o atendente
 * cala o automático.
 *
 * As chaves são as de `Comando["quem"]`, ao lado de `ROTULO_DO_COMANDO`, pela
 * mesma razão que ele mora ali: a cor e a palavra dizem a mesma coisa e não
 * podem ser mantidas em arquivos diferentes.
 */
const COR_DO_COMANDO: Record<string, string> = {
  humano: "bg-info",
  automatico: "bg-ia",
  aguardando: "bg-warning",
  ninguem: "bg-muted-foreground/60",
  encerrada: "bg-muted-foreground/30",
};

function initials(name: string | null | undefined, fallback: string): string {
  const v = (name ?? "").trim();
  if (!v) return fallback.slice(0, 2).toUpperCase();
  const parts = v.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback.slice(0, 2).toUpperCase();
  if (parts.length === 1) return (parts[0] ?? "").slice(0, 2).toUpperCase();
  const first = parts[0]?.[0] ?? "";
  const last = parts[parts.length - 1]?.[0] ?? "";
  return (first + last).toUpperCase();
}

function relativeTime(iso: string | null, locale: Locale): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return format(d, "HH:mm");
  const diff = (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
  if (diff < 7) return formatDistanceToNowStrict(d, { addSuffix: false, locale: locale });
  return format(d, "dd/MM");
}

/**
 * "Aguardando há 5 min" — desde quando o cliente ESPERA.
 *
 * A régua é `esperaDaConversa`, a mesma `awaiting_since` que ordena a Fila
 * (#990): `last_inbound_at` é a ÚLTIMA mensagem do cliente, então a pílula de
 * quem insistia voltava para "há 1 min" a cada mensagem dele — o tempo na linha
 * contradizia a posição do lado e a ordem da lista. O fallback segue sendo a
 * criação, para a conversa que nunca recebeu mensagem.
 */
function waitingLabel(
  conversation: ConversationWithContact,
  t: (texto: string) => string = (texto) => texto,
  locale: Locale,
): string {
  const since = esperaDaConversa(conversation);
  if (!since) return t("Aguardando");
  return `${t("Aguardando")} ${formatDistanceToNowStrict(new Date(since), { addSuffix: true, locale: locale })}`;
}

export function ConversationListItem({
  conversation,
  isSelected,
  onSelect,
  queuePosition,
  mostrarCanal,
  nomeDoSetor,
  mostrarAtendente,
  mostrarAutomatico = true,
  automaticoDaOrg,
  selecionado = false,
  onAlternarSelecao,
  onAlternarExemplo,
}: Props) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const c = conversation.contacts ?? null;
  const displayName = rotuloParaAEquipe(c, t);
  const phoneFallback = c?.phone_number ? telefoneParaLer(c.phone_number) : "??";
  const tags = c?.tags ?? [];
  const visibleTags = tags.slice(0, 2);
  const overflow = tags.length - visibleTags.length;
  const hiddenTags = tags.slice(2);
  const preview = conversation.last_message_preview?.trim() || t("Sem mensagens");
  const truncated = preview.length > 60 ? `${preview.slice(0, 60)}…` : preview;
  const naFila = queuePosition !== undefined;
  /**
   * A HORA DO CANTO RESPONDE À MESMA PERGUNTA QUE ORDENA A LISTA.
   *
   * Na Fila a lista sai por TEMPO DE ESPERA (`ORDEM_DA_ESPERA`: `awaiting_since`
   * crescente — a mensagem mais antiga sem resposta, #990), mas a hora do canto era
   * sempre a da última mensagem de QUALQUER lado. Bastava o atendente responder para o número daquela linha pular para
   * agora sem que a linha saísse do lugar: lida de cima para baixo, a coluna de
   * horas saía fora de ordem (#464 — "a lista parece aleatória") embaixo de uma
   * lista que estava certa.
   *
   * Fora da Fila a ordem é por atividade recente, e aí a última mensagem de
   * qualquer lado É a resposta certa — a régua do relógio segue a régua da lista.
   *
   * A origem é a MESMA da pílula "Aguardando há…" (`waitingLabel`), inclusive no
   * fallback: duas respostas para o mesmo "desde quando?" na mesma linha, a 40px
   * de distância, seriam a próxima divergência.
   */
  const horaDaOrdem = naFila ? esperaDaConversa(conversation) : conversation.last_message_at;
  const time = relativeTime(horaDaOrdem, localeDaData);
  const unread = conversation.unread_count_for_assignee ?? 0;

  /**
   * Quem manda, pela MESMA regra do cabeçalho.
   *
   * `status === 'ai_handling'` era um proxy ruim e foi medido: o único escritor
   * desse status em produção é o botão "Devolver ao automático", então o ícone de
   * robô aparecia só em conversa que já tinha sido escalada E devolvida — nunca
   * na que o automático atendeu do começo ao fim, que é a maioria.
   */
  const { comando } = comandoDaConversa({
    status: conversation.status,
    assigned_to_user_id: conversation.assigned_to_user_id,
    assigned_to_user_name: conversation.assigned_to_user_name ?? null,
    assignee_kind: conversation.assignee_kind ?? null,
    bot_silenced_until: conversation.bot_silenced_until ?? null,
    last_handoff_reason: conversation.last_handoff_reason ?? null,
    force_human: c?.force_human ?? null,
    is_blocked: c?.is_blocked ?? null,
    is_group: conversation.is_group ?? false,
    automaticoDaOrg,
  });
  const isAi = comando.quem === "automatico";
  const dot = COR_DO_COMANDO[comando.quem] ?? COR_DO_COMANDO.ninguem;
  // A cor sozinha não se explica: quem não decorou a tabela perguntava o que
  // cada bolinha queria dizer. A palavra é a de ROTULO_DO_COMANDO, o rótulo que
  // o produto já define para cada estado, no passar do mouse e no leitor de
  // tela — antes ela era `aria-hidden`.
  //
  // Encerrada vence `humano` só na PALAVRA. Fechar não solta o dono
  // (`fn_service_status`), e `comandoDaConversa` segue dizendo `humano` para
  // nomear quem atendeu — a cor acompanha isso e fica como estava. Mas escrever
  // "Em atendimento" numa conversa fechada afirmaria no presente um atendimento
  // que acabou.
  const rotuloDoComando = t(
    STATUS_ENCERRADOS.has(conversation.status)
      ? ROTULO_DO_COMANDO.encerrada
      : (ROTULO_DO_COMANDO[comando.quem] ?? ROTULO_DO_COMANDO.ninguem),
  );

  // QUEM MANDA ESTA CONVERSA — o número DA EMPRESA por onde ela chegou, não o
  // do cliente. Com dois canais é o que decide o tom da resposta e qual número
  // a pessoa vê respondendo.
  //
  // #2383: quando o canal tem nome ou número, o texto é o MESMO do card da tela
  // de canais (`/app/connections`), com o nome amigável na frente — antes o
  // número vencia o nome, e um canal chamado "Peças" saía na lista como o
  // número cru. Sem canal associado (grupo, conversa sem sessão, não-WA) e sem
  // nome E sem número o badge continua não existindo, como estava.
  const canal = conversation.channel_sessions ?? null;
  const rotuloCanal = rotuloDoCanalDaConversa(canal, t);

  /**
   * A CONVERSA MARCADA COMO EXEMPLO PARA O AGENTE (#3006).
   *
   * `usable_for_rag` é a coluna que a rota `usable-for-rag` liga; quem a traz
   * para cá é o `SELECT_COLS` da lista. Os dois rótulos são literais `t()`
   * separados — a cerca de espanhol cobra chave por chave, e uma escolha
   * ternária dentro do `t()` ficaria invisível para ela.
   */
  const exemploMarcado = Boolean(conversation.usable_for_rag);
  const rotuloExemplo = exemploMarcado
    ? t("Deixar de usar como exemplo")
    : t("Usar como exemplo para a IA");

  const temSelos =
    visibleTags.length > 0 ||
    exemploMarcado ||
    (mostrarAtendente && comando.quem === "humano") ||
    (mostrarCanal && rotuloCanal != null) ||
    Boolean(nomeDoSetor) ||
    Boolean(c?.is_blocked) ||
    Boolean(c?.is_anonymized);

  return (
    <div
      className={cn(
        // Base E: linhas separadas por um fio recuado (como lista do iOS), e a
        // conversa aberta vira um bloco azul claro de cantos redondos.
        "relative flex w-full items-center px-1.5 after:pointer-events-none after:absolute after:inset-x-4 after:bottom-0 after:h-px after:bg-border/60",
        selecionado && "bg-accent-soft",
      )}
    >
      {/*
        A CAIXA DE SELEÇÃO (#2484, F1) — fora do botão da linha, de propósito:
        controle interativo dentro de `<button>` é HTML inválido, e o clique na
        caixa NÃO pode abrir a conversa. Marcar e abrir são gestos diferentes.
      */}
      {onAlternarSelecao && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selecionado}
          aria-label={t("Selecionar conversa")}
          title={t("Selecionar conversa")}
          data-testid={`selecao-em-lote-${conversation.id}`}
          onClick={() => onAlternarSelecao(conversation.id)}
          className={cn(
            "ds-alvo-44 ml-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border transition-colors",
            "focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-hidden",
            selecionado
              ? "border-accent bg-accent text-accent-foreground"
              : "border-muted-foreground bg-background hover:bg-surface-elevated",
          )}
        >
          {selecionado && <Check size={14} weight="bold" aria-hidden />}
        </button>
      )}
      <button
        type="button"
        data-conversation-id={conversation.id}
        onClick={() => onSelect(conversation.id)}
        className={cn(
          "group relative flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-3 text-left transition-colors hover:bg-surface-elevated",
          "focus-visible:bg-surface-elevated focus-visible:outline-hidden",
          // `accent-soft`, e não um degrau fixo da rampa: os degraus têm o MESMO
          // hex nos dois temas, e o `accent-50` (quase branco) no escuro deixava o
          // nome — `text-text`, claro no escuro — branco sobre branco.
          // Marcada no lote, quem pinta é o wrapper: no escuro o `accent-soft` é
          // translúcido, e pintar os dois o somava (prévia a 3,2:1). O botão fica
          // transparente também no hover/foco, senão o cinza do hover cobria só ele
          // e a linha ficava em dois tons; o foco vira anel, como o da caixa.
          isSelected &&
            (selecionado
              ? "hover:bg-transparent focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
              : "bg-accent-soft hover:bg-accent-soft"),
        )}
        aria-current={isSelected ? "true" : undefined}
      >
        <div className="relative shrink-0">
          <Avatar className="h-12 w-12">
            {/* Só monta a <img> quando existe arquivo: sem isso o browser pediria
              a rota para TODO contato da lista e levaria 404 em cada um sem
              foto — que é a maioria. O AvatarFallback do Radix já cobre o caso
              de a imagem não carregar, então as iniciais nunca somem. */}
            {c?.avatar_storage_path && !c?.is_anonymized ? (
              <AvatarImage
                src={`/api/v1/contacts/${c.id}/avatar`}
                alt=""
                className="object-cover"
              />
            ) : null}
            <AvatarFallback className="bg-accent-soft text-[15px] font-semibold text-accent lg:text-sm">
              {initials(displayName, phoneFallback)}
            </AvatarFallback>
          </Avatar>
          <span
            className={cn(
              "absolute -bottom-0.5 -left-0.5 h-3 w-3 rounded-full border-2 border-background",
              dot,
            )}
            role="img"
            aria-label={rotuloDoComando}
            title={rotuloDoComando}
          />
          <ChannelLogo
            channel={canal}
            size={16}
            className="absolute -right-1 -bottom-1 h-5 w-5 rounded-full bg-background ring-2 ring-background"
          />
        </div>

        <div className="min-w-0 flex-1">
          {naFila && (
            <div className="mb-1 flex items-center gap-1.5">
              <span
                className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-soft px-1.5 text-xs font-medium text-accent tabular-nums"
                aria-label={`${t("Posição")} ${queuePosition} ${t("na fila")}`}
              >
                {queuePosition}º
              </span>
              <span className="text-xs text-text-muted">
                {waitingLabel(conversation, t, localeDaData)}
              </span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  // Base E, revisão de 18/11/2026: o nome é o que se lê primeiro,
                  // em negrito e maior que a prévia, lida ou não. Quem não leu se
                  // reconhece pelo contador azul e pela prévia em preto.
                  "truncate text-base font-bold text-text lg:text-[15px]",
                  c?.is_anonymized && "font-normal text-text-muted italic",
                )}
              >
                {displayName}
              </span>
              {/*
              A ETIQUETA "GRUPO", ao lado do nome.
              `conversations.is_group` já chega no SELECT do handler (schema
              original) — sem este selo, a lista não distingue um grupo de uma
              conversa individual até abrir a conversa e ver vários remetentes
              na mesma linha do tempo (ver `MessageBubble`, que mostra QUEM
              mandou cada mensagem dentro do grupo).
            */}
              {conversation.is_group && (
                <Badge variant="secondary" className="h-5 shrink-0 px-2 text-xs">
                  {t("Grupo")}
                </Badge>
              )}
            </span>
            <span
              className="shrink-0 text-[13px] text-text-muted tabular-nums"
              // O mesmo lugar da tela mostra duas coisas diferentes conforme a aba:
              // na Fila é "desde quando o cliente ESPERA" (a mensagem mais antiga sem
              // resposta — #990), nas outras é "há quanto tempo a conversa mexeu". O
              // rótulo existe só onde a leitura muda.
              title={naFila ? t("Desde quando o cliente espera resposta") : undefined}
            >
              {time}
            </span>
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p
              className={cn(
                "min-w-0 truncate text-sm lg:text-[15px]",
                // Na aberta, `text-text`: `text-muted` sobre o `accent-soft` do
                // escuro dá 4,2:1, abaixo do AA (medido em selecionada-legivel-no-escuro.test).
                unread > 0 || isSelected ? "text-text" : "text-text-muted",
              )}
            >
              {isAi && mostrarAutomatico ? (
                <Robot
                  size={12}
                  weight="duotone"
                  className="mr-1 inline align-[-2px]"
                  aria-hidden
                />
              ) : null}
              {truncated}
            </p>
            {unread > 0 && (
              <span className="inline-flex h-5.5 min-w-5.5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-foreground tabular-nums">
                {unread}
              </span>
            )}
          </div>

          {temSelos && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {/* O SELO DO EXEMPLO vem ANTES das etiquetas de propósito: a faixa
                mostra no máximo 2 etiquetas e as que sobram viram "+N". Um
                estado que decide se a conversa entra na base de conhecimento
                do agente não pode ser o primeiro a ser cortado. */}
              {exemploMarcado && (
                <Badge
                  variant="outline"
                  data-testid="selo-exemplo-ia"
                  className="h-5 gap-1 border-transparent bg-accent-soft px-2 text-xs font-medium text-accent"
                >
                  <Sparkle size={12} weight="fill" aria-hidden />
                  {t("Exemplo para a IA")}
                </Badge>
              )}
              {visibleTags.map((t) => (
                <ChipDeEtiqueta key={t} tag={t} className="h-5 px-2 text-xs" />
              ))}
              {overflow > 0 && (
                <span className="text-xs text-text-muted" title={hiddenTags.join(", ")}>
                  +{overflow}
                </span>
              )}
              {mostrarAtendente && comando.quem === "humano" && (
                <OwnerBadge ownerKind="user" ownerName={comando.nome ?? t("Atendente")} compacto />
              )}
              {/* #2383: `min-w-0` + `max-w` + `truncate` — o mesmo tratamento do
                badge do cabeçalho. Uma linha de badges é `flex-wrap`, então um
                nome de canal comprido ESTOURARIA a faixa para fora da coluna da
                lista (critério de aceite: layout utilizável com nomes maiores).
                O `title` devolve o texto inteiro para quem passa o mouse. */}
              {mostrarCanal && rotuloCanal && (
                <Badge
                  variant="outline"
                  className="h-5 max-w-[9rem] min-w-0 gap-1 truncate border-transparent bg-surface-elevated px-2 text-xs font-medium text-text-muted"
                  title={`${t("Entrou por")} ${rotuloCanal}`}
                >
                  <span className="truncate">{rotuloCanal}</span>
                </Badge>
              )}
              {nomeDoSetor && (
                <Badge
                  variant="outline"
                  className="h-5 max-w-[9rem] min-w-0 gap-1 truncate border-transparent bg-surface-elevated px-2 text-xs font-medium text-text-muted"
                  title={`${t("Setor")}: ${nomeDoSetor}`}
                  data-testid="selo-do-setor"
                >
                  <span className="truncate">{nomeDoSetor}</span>
                </Badge>
              )}
              {c?.is_blocked && (
                <Badge variant="destructive" className="h-5 px-2 text-xs">
                  {t("Bloqueado")}
                </Badge>
              )}
              {c?.is_anonymized && (
                <Badge variant="secondary" className="h-5 px-2 text-xs">
                  {t("Anonimizado")}
                </Badge>
              )}
            </div>
          )}
        </div>
        {/* No celular a linha leva a outra tela, e a lista que navega tem a seta
          à direita (DESIGN.md, seção 9). No computador a conversa abre ao lado. */}
        <CaretRight size={18} className="shrink-0 text-text-subtle md:hidden" aria-hidden />
      </button>
      {/*
        O CONTROLE DE "EXEMPLO PARA A IA" (#3006) fica FORA do botão da linha,
        como a caixa de seleção logo acima e pelo mesmo motivo: controle
        interativo dentro de `<button>` é HTML inválido, e marcar não pode abrir
        a conversa. O gesto de marcar é separado do gesto de abrir.

        Fica sempre visível, e não só no hover: o defeito que esta issue
        conserta é justamente um recurso que ninguém achava. Um ícone que só
        aparece sob o cursor continuaria escondido no celular, onde não há
        hover — e o alvo de toque é maior do que o desenho sugere.

        Desmarcado usa `text-text-muted`, não `text-text-subtle`: é componente
        gráfico e precisa de 3:1 contra o fundo da linha. Medido na prova de
        tela, subtle dava 2,81:1 no escuro (#605e54 sobre #161510). Muted, no
        pior fundo de cada tema (linha selecionada, `bg-accent-soft`): 5,74:1 no
        claro (#5d594f sobre #e4ebe0) e 4,23:1 no escuro (#8e8b7f sobre #272b20).
      */}
      {onAlternarExemplo && (
        <button
          type="button"
          data-testid={`exemplo-ia-${conversation.id}`}
          aria-pressed={exemploMarcado}
          aria-label={rotuloExemplo}
          title={rotuloExemplo}
          onClick={() => onAlternarExemplo(conversation.id, !exemploMarcado)}
          className={cn(
            "ds-alvo-44 mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors",
            "focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-hidden",
            exemploMarcado
              ? "text-accent hover:bg-accent-soft"
              : "text-text-muted hover:bg-surface-elevated hover:text-text",
          )}
        >
          <Sparkle size={16} weight={exemploMarcado ? "fill" : "regular"} aria-hidden />
        </button>
      )}
    </div>
  );
}
