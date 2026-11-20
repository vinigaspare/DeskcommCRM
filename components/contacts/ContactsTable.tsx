"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import type { Locale } from "date-fns";

import { useT } from "@/hooks/i18n/useT";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatRelative, isToday, isYesterday } from "date-fns";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import {
  CaretDown,
  CaretUp,
  ChatCircle,
  Check,
  DotsThree,
  PencilSimple,
  Trash,
} from "@/lib/ui/icons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChipDeEtiqueta } from "@/components/tags/ChipDeEtiqueta";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { SeloDaOrigem } from "@/components/contacts/SeloDaOrigem";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useActiveOrg } from "@/hooks/auth/AuthProvider";
import { useContactTagVocabulary } from "@/hooks/contacts/useContactTagVocabulary";
import { useDeleteContact, mensagemDeBloqueioPorVinculo } from "@/hooks/contacts/useDeleteContact";
import type { ContactOrderBy } from "@/lib/schemas/contacts";
import type { Contact } from "@/lib/types/contacts";
import type { ColunaDosContatos } from "@/lib/visoes-salvas/regras";
import { rotuloParaAEquipe } from "@/lib/contacts/rotulo-do-contato";
import { telefoneParaLer } from "@/lib/channels/phone-variants";
import { useConversaNovaComEscolhaDeCanal } from "@/components/channels/SeletorDeCanalParaConversa";
import { EditContactDialog } from "@/components/contacts/EditContactDialog";

interface Props {
  contacts: Contact[];
  orderBy: ContactOrderBy;
  orderDir: "asc" | "desc";
  onSort: (column: ContactOrderBy) => void;
  /**
   * Seleção múltipla (#2484, fatia F3). Quando `onAlternarSelecao` vem, cada
   * linha ganha a caixa de marcação e a tabela oferece o "selecionar todas" —
   * sem ela, a tabela é exatamente a que era. A barra de ações em lote mora
   * FORA (no cliente da página): esta componente só mede a seleção.
   */
  selecionados?: Set<string>;
  onAlternarSelecao?: (id: string) => void;
  onSelecionarTodosVisiveis?: () => void;
  /** Nautilus: colunas que a pessoa escondeu. O nome e as ações ficam sempre. */
  colunasOcultas?: readonly ColunaDosContatos[];
  /**
   * Base E: o resumo do contato ao lado da lista. Com esta prop, clicar na
   * linha (fora do nome e dos botões) ou no avatar abre o resumo; o nome segue
   * levando à ficha. Sem ela, a tabela é a de sempre.
   */
  onAbrirPrevia?: (contato: Contact) => void;
  /** O contato que está com o resumo aberto: a linha dele fica marcada. */
  contatoEmPrevia?: string | null;
}

/** A caixa de seleção da base E: quadrado arredondado, azul quando marcada. */
// Canto fixo de 6px: o `rounded-md` da base E vale 12px, e numa caixa de 20px
// ele virava círculo, que o desenho não tem (revisão visual de 18/11/2026).
const CAIXA =
  "flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border border-muted-foreground bg-surface text-accent-foreground transition-colors duration-fast hover:bg-surface-elevated focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500 aria-checked:border-accent aria-checked:bg-accent";

/** Clique que caiu num controle da linha (nome, botão, caixa) não abre o resumo. */
function caiuNumControle(alvo: EventTarget | null): boolean {
  return alvo instanceof Element && alvo.closest("a, button, [role='checkbox']") !== null;
}

function displayName(c: Contact, t: (texto: string) => string = (texto) => texto): string {
  return rotuloParaAEquipe(c, t);
}

/** Hoje/ontem: relativo ("há 2 horas", "ontem"). Mais antigo: data, não dia da semana. */
// `locale` ANTES de `now`, e não depois: `now` tem default, e um parâmetro
// obrigatório atrás de um opcional obriga todo chamador a passar os dois. O
// codemod acrescentou no fim, que é o certo em 22 dos 23 casos e o errado aqui.
function formatUltimaAtividade(iso: string, locale: Locale, now = new Date()): string {
  const d = new Date(iso);
  if (isToday(d) || isYesterday(d)) {
    return formatRelative(d, now, { locale: locale });
  }
  return format(d, "dd/MM/yyyy", { locale: locale });
}

function SortableHead({
  label,
  column,
  orderBy,
  orderDir,
  onSort,
  className,
}: {
  label: string;
  column: ContactOrderBy;
  orderBy: ContactOrderBy;
  orderDir: "asc" | "desc";
  onSort: (column: ContactOrderBy) => void;
  className?: string;
}) {
  const active = orderBy === column;
  const muted = "text-muted-foreground";
  const emphasis = "text-foreground";

  return (
    <TableHead
      className={className}
      // `aria-sort` é da coluna (cabeçalho), não do botão: no botão o leitor de tela ignora.
      aria-sort={active ? (orderDir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className="inline-flex items-center gap-1 font-medium whitespace-nowrap hover:text-foreground"
      >
        {label}
        <span className="inline-flex flex-col -space-y-1" aria-hidden>
          <CaretUp
            size={12}
            weight="bold"
            className={active && orderDir === "asc" ? emphasis : muted}
          />
          <CaretDown
            size={12}
            weight="bold"
            className={active && orderDir === "desc" ? emphasis : muted}
          />
        </span>
      </button>
    </TableHead>
  );
}

/**
 * Os selos que dizem que o contato está FORA do comum (anonimizado, bloqueado,
 * pessoal, cliente). "Ativo" é o comum e só aparece na coluna Status, quando
 * ela está à vista: num selo por linha ele não dizia nada.
 */
function SelosDoContato({
  c,
  clientesLigado,
  comAtivo,
}: {
  c: Contact;
  clientesLigado: boolean;
  comAtivo: boolean;
}) {
  const t = useT();
  return (
    <>
      {c.is_anonymized && <Badge variant="destructive">{t("Anonimizado")}</Badge>}
      {c.is_blocked && <Badge variant="warning">{t("Bloqueado")}</Badge>}
      {/*
        Selo "Pessoal" lido da COLUNA, nunca da etiqueta (critério 5):
        mesma regra do aviso acima — etiqueta se edita, coluna não.
        "Ativo" some junto: pessoal está fora da operação, então
        chamar de ativo mentiria na mesma linha em que o selo conta.
      */}
      {c.is_personal && <Badge variant="secondary">{t("Pessoal")}</Badge>}
      {/*
        Lê a COLUNA, nunca a tag, e só com a regra ligada: a tag
        `cliente` é removível à mão e pelo PATCH (que substitui `tags`
        por inteiro), e um selo que some porque alguém editou
        etiquetas mentiria sobre um fato. Desligada, a coluna está
        congelada e o selo mentiria do outro lado.
      */}
      {clientesLigado && c.first_service_at && <Badge variant="secondary">{t("Cliente")}</Badge>}
      {/* No celular o "Ativo" não entra no cartão: é o comum, e o desenho
          aprovado não o mostra. */}
      {comAtivo && !c.is_anonymized && !c.is_blocked && !c.is_personal && (
        <Badge variant="success" className="max-md:hidden">
          {t("Ativo")}
        </Badge>
      )}
    </>
  );
}

export function ContactsTable({
  contacts,
  orderBy,
  orderDir,
  onSort,
  selecionados,
  onAlternarSelecao,
  onSelecionarTodosVisiveis,
  colunasOcultas = [],
  onAbrirPrevia,
  contatoEmPrevia = null,
}: Props) {
  const mostra = (coluna: ColunaDosContatos) => !colunasOcultas.includes(coluna);
  const localeDaData = useLocaleDeData();
  const t = useT();
  const orgAtiva = useActiveOrg();
  const clientesLigado = orgAtiva?.cliente_pela_agenda === true;
  // O autocompletar de etiquetas do diálogo de edição (issue #2732): o mesmo
  // vocabulário da ficha. O caminho rápido NÃO traz as `canonical_tags` do funil
  // — ele já abre sem os campos do funil (ver o comentário de `contatoEmEdicao`),
  // e o diálogo segue contando com o vocabulário da organização para sugerir o
  // que já existe.
  const vocabularioDeEtiquetas = useContactTagVocabulary(orgAtiva?.orgId ?? null);
  const del = useDeleteContact();
  const [alvo, setAlvo] = useState<Contact | null>(null);
  // Issue #2715 — editar pela linha, sem abrir a ficha. Sem customFieldDefs:
  // o contrato do diálogo some a seção de campos do funil, e o caminho rápido
  // coexiste com o completo (quem precisa dos campos abre a ficha, como hoje).
  const [contatoEmEdicao, setContatoEmEdicao] = useState<Contact | null>(null);
  const router = useRouter();
  const qc = useQueryClient();
  // Issue #2382 — seletor de canal ao INICIAR a conversa. O diálogo é o retorno
  // do hook (nulo quando não há o que escolher), e o que acontece depois de
  // abrir é daqui: invalidar a lista e navegar para o inbox.
  const {
    iniciarConversa: abrirConversa,
    abrindo,
    seletor: seletorDeCanal,
  } = useConversaNovaComEscolhaDeCanal({
    aoAbrir: async (conversationId) => {
      await qc.invalidateQueries({ queryKey: ["contacts"] });
      router.push(`/app/inbox?id=${conversationId}`);
    },
  });

  // Pré-checagem da exclusão (issue #1925): o diálogo "Excluir contato?" avisa
  // que a Agenda vai barrar ANTES do clique, com a MESMA contagem que o 409
  // usa (rota `contacts/[id]/vinculos`). Consulta só quando há alvo — uma
  // contagem por linha da lista seria N requisições para ver a tabela.
  // Se a prévia falhar, nada trava: sem ela o 409 continua barando e a frase
  // do erro já nomeia o vínculo.
  const alvoId = alvo?.id ?? null;
  const vinculos = useQuery({
    queryKey: ["contato-vinculos-para-excluir", alvoId],
    enabled: alvoId !== null,
    retry: false,
    queryFn: async () => {
      if (!alvoId) return { vinculos: [], por_tabela: {} };
      const corpo = await apiClient.get<{
        data?: { vinculos: string[]; por_tabela: Record<string, number> };
      }>(`/api/v1/contacts/${alvoId}/vinculos`);
      // O MESMO formato do `error.details` do 409: a frase da tela é uma só,
      // servida pela mesma função dos dois caminhos.
      return corpo.data ?? { vinculos: [], por_tabela: {} };
    },
  });
  const avisoDeVinculo = alvo ? mensagemDeBloqueioPorVinculo(vinculos.data, t) : null;

  async function iniciarConversa(c: Contact) {
    if (!c.phone_number || abrindo) return;
    // O hook decide se há escolha (issue #2382) e faz o POST; quem decide o
    // destino depois é `aoAbrir`, declarado acima.
    await abrirConversa({ contact_id: c.id, phone_number: c.phone_number });
  }

  async function confirmarExclusao() {
    if (!alvo) return;
    try {
      await del.mutateAsync(alvo.id);
      toast.success(t("Contato excluído."));
      setAlvo(null);
    } catch {
      // hook handles toast
    }
  }

  // Abaixo de `md` cada linha vira um cartão (só CSS, como o Inbox: o DOM é o
  // mesmo nas duas larguras). O telefone e a última atividade alinham sob o
  // nome, que começa depois da caixa de seleção quando ela existe.
  // No celular o avatar ocupa 44px (o alvo de toque do resumo) e fica 12px
  // antes do nome; a caixa de seleção, 20px mais 14px de espaço.
  const recuoSobONome = onAlternarSelecao ? "max-md:pl-[90px]" : "max-md:pl-14";

  return (
    <>
      <Table className="max-md:block">
        <TableHeader className="max-md:hidden [&_th]:bg-surface-elevated [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full [&_tr]:border-0">
          <TableRow className="hover:bg-transparent">
            {/*
            Cabeça da seleção em lote (#2484, F3): marca de uma vez tudo o que
            está na tela. Só existe quando a tabela recebe as props de seleção
            — quem não liga o lote continua com a tabela de sempre.
          */}
            {onAlternarSelecao && (
              <TableHead className="w-[44px]">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={
                    selecionados ? contacts.every((c) => selecionados.has(c.id)) : false
                  }
                  aria-label={t("Selecionar todos os contatos visíveis")}
                  title={t("Selecionar todas")}
                  data-testid="selecionar-todos-contatos"
                  onClick={onSelecionarTodosVisiveis}
                  className={CAIXA}
                >
                  {selecionados && contacts.every((c) => selecionados.has(c.id)) && (
                    <Check size={12} weight="bold" aria-hidden />
                  )}
                </button>
              </TableHead>
            )}
            <SortableHead
              label={t("Nome")}
              column="display_name"
              orderBy={orderBy}
              orderDir={orderDir}
              onSort={onSort}
            />
            {mostra("email") && (
              <SortableHead
                label={t("Email")}
                column="email"
                orderBy={orderBy}
                orderDir={orderDir}
                onSort={onSort}
              />
            )}
            {mostra("telefone") && (
              <SortableHead
                label={t("Telefone")}
                column="phone_number"
                orderBy={orderBy}
                orderDir={orderDir}
                onSort={onSort}
              />
            )}
            {mostra("etiquetas") && <TableHead>{t("Tags")}</TableHead>}
            <TableHead className="hidden lg:table-cell">{t("Origem")}</TableHead>
            {mostra("ultima_atividade") && (
              <SortableHead
                label={t("Última atividade")}
                column="last_activity_at"
                orderBy={orderBy}
                orderDir={orderDir}
                onSort={onSort}
              />
            )}
            {mostra("status") && <TableHead>{t("Status")}</TableHead>}
            <TableHead className="w-[52px]">
              <span className="sr-only">{t("Ações")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="max-md:block max-md:space-y-2 max-md:p-1">
          {contacts.map((c) => (
            <TableRow
              key={c.id}
              data-state={
                selecionados?.has(c.id) || contatoEmPrevia === c.id ? "selected" : undefined
              }
              onClick={
                onAbrirPrevia
                  ? (e) => {
                      if (!caiuNumControle(e.target)) onAbrirPrevia(c);
                    }
                  : undefined
              }
              className={cn(
                // No celular cada linha é um cartão de três linhas: caixa, avatar,
                // nome e menu; telefone; etiquetas e origem. A ordem é por
                // `order`, porque o menu vem por último no DOM (é a última coluna
                // da tabela) e no cartão ele fica na linha do nome. Era um cartão
                // de cinco linhas, com a data, o "Ativo" e três ícones embaixo
                // (revisão de 18/11/2026: o dobro da altura do desenho).
                //
                // Revisão de 19/11/2026: o cartão INTEIRO é o link da ficha (o
                // `after:` do nome cobre o cartão, `max-md:relative` o contém) e
                // a linha do nome deixou de reservar 44px só para o texto. Caixa,
                // avatar e menu ficam por cima (`z-10`) e seguem com 44px.
                "max-md:relative max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3.5 max-md:gap-y-0.5 max-md:rounded-xl max-md:border-0 max-md:bg-surface max-md:px-4 max-md:py-2.5 max-md:shadow-sm max-md:data-[state=selected]:bg-accent-50",
                onAbrirPrevia && "cursor-pointer",
              )}
            >
              {onAlternarSelecao && (
                <TableCell className="max-md:order-1 max-md:p-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selecionados?.has(c.id) ?? false}
                    aria-label={`${t("Selecionar contato")} ${displayName(c, t)}`}
                    data-testid={`selecionar-contato-${c.id}`}
                    onClick={() => onAlternarSelecao(c.id)}
                    className={cn(
                      CAIXA,
                      "relative z-20 pointer-coarse:before:absolute pointer-coarse:before:-inset-3",
                    )}
                  >
                    {selecionados?.has(c.id) && <Check size={12} weight="bold" aria-hidden />}
                  </button>
                </TableCell>
              )}
              <TableCell className="font-bold text-foreground max-md:order-2 max-md:min-w-0 max-md:flex-1 max-md:p-0 max-md:wrap-anywhere">
                <div className="flex min-w-0 items-center gap-3">
                  {/* A lista não recebe a foto nem o canal do contato: o avatar
                    mostra as iniciais, sem selo. Com o resumo ligado, ele é a
                    porta do resumo para o teclado e para o dedo. */}
                  {onAbrirPrevia ? (
                    <button
                      type="button"
                      aria-label={`${t("Ver resumo de")} ${displayName(c, t)}`}
                      onClick={() => onAbrirPrevia(c)}
                      className="grid shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:outline-hidden max-md:relative max-md:z-10 max-md:size-11"
                    >
                      <AvatarDoContato nome={displayName(c, t)} className="size-8" />
                    </button>
                  ) : (
                    <span className="grid shrink-0 place-items-center max-md:size-11">
                      <AvatarDoContato nome={displayName(c, t)} className="size-8" />
                    </span>
                  )}
                  <Link
                    href={`/app/contacts/${c.id}`}
                    className="min-w-0 hover:underline max-md:text-[15px] max-md:after:absolute max-md:after:inset-0 max-md:after:rounded-xl"
                  >
                    {displayName(c)}
                  </Link>
                  {/* Sem a coluna Status, o que é exceção (bloqueado, pessoal…)
                    vem ao lado do nome, para não sumir junto com a coluna. */}
                  {!mostra("status") && (
                    <span className="flex shrink-0 flex-wrap gap-1 font-normal">
                      <SelosDoContato c={c} clientesLigado={clientesLigado} comAtivo={false} />
                    </span>
                  )}
                </div>
              </TableCell>
              {mostra("email") && (
                <TableCell className="text-muted-foreground max-md:hidden">
                  {c.email ?? "—"}
                </TableCell>
              )}
              {mostra("telefone") && (
                <TableCell
                  className={`whitespace-nowrap text-muted-foreground tabular-nums max-md:order-4 max-md:basis-full max-md:py-0 max-md:pr-0 max-md:text-[15px] ${recuoSobONome}`}
                >
                  {c.phone_number ? telefoneParaLer(c.phone_number) : "—"}
                </TableCell>
              )}
              {mostra("etiquetas") && (
                // No celular as etiquetas vão embaixo do telefone, com a origem
                // na mesma linha (a coluna da origem só existe no computador).
                <TableCell
                  className={cn(
                    "max-md:order-5 max-md:min-w-0 max-md:basis-full max-md:py-0 max-md:pr-0",
                    recuoSobONome,
                  )}
                >
                  <div className="flex flex-wrap gap-1">
                    {c.tags.length === 0 ? (
                      <span className="text-xs text-muted-foreground max-md:hidden">—</span>
                    ) : (
                      c.tags.map((tag) => (
                        <ChipDeEtiqueta key={tag} tag={tag} className="max-w-full wrap-anywhere" />
                      ))
                    )}
                    <SeloDaOrigem origem={c.source} className="md:hidden" />
                  </div>
                </TableCell>
              )}
              <TableCell className="hidden lg:table-cell">
                <SeloDaOrigem origem={c.source} />
              </TableCell>
              {mostra("ultima_atividade") && (
                <TableCell
                  // No celular a data sai do cartão: o desenho não a mostra, e a
                  // ordem da lista já é pela última atividade.
                  className="text-sm whitespace-nowrap text-muted-foreground max-md:hidden"
                >
                  {c.last_activity_at
                    ? formatUltimaAtividade(c.last_activity_at, localeDaData)
                    : "—"}
                </TableCell>
              )}
              {mostra("status") && (
                <TableCell
                  className={cn("max-md:order-6 max-md:basis-full max-md:p-0", recuoSobONome)}
                >
                  <div className="flex flex-wrap gap-1">
                    <SelosDoContato c={c} clientesLigado={clientesLigado} comAtivo />
                  </div>
                </TableCell>
              )}
              <TableCell className="max-md:order-3 max-md:ml-auto max-md:p-0">
                {/* As ações da linha num menu só (revisão de 18/11/2026). Eram três
                  ícones (conversa, lápis, lixeira) que o desenho não tem e que, no
                  celular, espremiam o nome. As três seguem aqui, com o nome do
                  contato no botão para quem lê a tela pela audição. */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground max-md:relative max-md:z-10 md:h-8 md:w-8 lg:h-8 lg:w-8"
                      title={t("Ações do contato")}
                      aria-label={`${t("Ações do contato")} ${displayName(c, t)}`}
                      data-testid={`acoes-do-contato-${c.id}`}
                    >
                      <DotsThree size={18} weight="bold" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {c.conversa ? (
                      <DropdownMenuItem asChild>
                        <Link href={`/app/inbox?id=${c.conversa.id}`}>
                          <ChatCircle size={16} aria-hidden className="mr-2" />
                          {t("Abrir conversa")}
                          {c.conversa.unread > 0 ? (
                            <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">
                              {c.conversa.unread} {t("sem ler")}
                            </span>
                          ) : null}
                        </Link>
                      </DropdownMenuItem>
                    ) : c.phone_number ? (
                      <DropdownMenuItem disabled={abrindo} onClick={() => void iniciarConversa(c)}>
                        <ChatCircle size={16} aria-hidden className="mr-2" />
                        {t("Iniciar conversa")}
                      </DropdownMenuItem>
                    ) : null}
                    {/* Issue #2715 — editar pela linha: o MESMO diálogo da ficha
                      (EditContactDialog), sem formulário novo. Anonimizado não
                      edita, como na ficha: o servidor recusa com
                      lgpd_anonymization_irreversible. */}
                    {!c.is_anonymized && (
                      <DropdownMenuItem onClick={() => setContatoEmEdicao(c)}>
                        <PencilSimple size={16} aria-hidden className="mr-2" />
                        {t("Editar contato")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-error-fg focus:text-error-fg"
                      onClick={() => setAlvo(c)}
                    >
                      <Trash size={16} aria-hidden className="mr-2" />
                      {t("Excluir contato")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <AlertDialog
        open={alvo !== null}
        onOpenChange={(open) => {
          if (!open) setAlvo(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Excluir contato?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {alvo
                ? `${t("Isso remove")} ${displayName(alvo, t)} ${t("e a conversa associada, se houver. Esta ação não pode ser desfeita.")}`
                : null}
              {/*
              O aviso ANTES do clique (issue #1925): a recusa já nomeava o
              vínculo, mas só depois que a pessoa tentava. Mesma frase do 409
              (plural e chave vindos do servidor), e o link vai direto para a
              Agenda — é lá que o compromisso é cancelado.
            */}
              {avisoDeVinculo ? (
                <span className="mt-2 block text-sm font-medium text-warning-fg">
                  {avisoDeVinculo}{" "}
                  <Link href="/app/agenda" className="underline">
                    {t("Abrir Agenda")}
                  </Link>
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={del.isPending}>{t("Cancelar")}</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => void confirmarExclusao()}
              disabled={del.isPending}
            >
              {del.isPending ? t("Excluindo…") : t("Excluir")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Issue #2715 — edição pela linha. Montado só com alvo escolhido, no
        mesmo molde do AlertDialog de exclusão: fechar zera o state. */}
      {contatoEmEdicao && (
        <EditContactDialog
          contact={contatoEmEdicao}
          open
          onOpenChange={(v) => {
            if (!v) setContatoEmEdicao(null);
          }}
          vocabulario={vocabularioDeEtiquetas.data}
        />
      )}
      {/* Issue #2382 — o seletor de canal, quando há mais de um elegível. */}
      {seletorDeCanal}
    </>
  );
}
