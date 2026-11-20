"use client";

/**
 * O RESUMO DO CONTATO ao lado da lista (base E).
 *
 * No computador é uma gaveta à direita que abre sem escurecer a lista: a pessoa
 * confere o contato e segue na tabela. No celular é a folha que sobe de baixo.
 * Mostra o que a lista não cabe (negócio aberto, próxima tarefa, última
 * conversa, linha do tempo e dados) e leva à ficha inteira.
 *
 * Só lê. Cada bloco usa a rota que a ficha já usa, e a ação de conversa é a
 * mesma da linha da tabela.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, type ReactNode } from "react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";

import { useConversaNovaComEscolhaDeCanal } from "@/components/channels/SeletorDeCanalParaConversa";
import { proximaTarefa, useNegociosDoCliente } from "@/components/contacts/dados-da-ficha";
import { SeloDaOrigem } from "@/components/contacts/SeloDaOrigem";
import { TimelineView } from "@/components/contacts/TimelineView";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { ChipDeEtiqueta } from "@/components/tags/ChipDeEtiqueta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DialButton } from "@/components/voice/DialButton";
import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useTasks } from "@/hooks/tasks/useTasks";
import { telefoneParaLer } from "@/lib/channels/phone-variants";
import { rotuloParaAEquipe } from "@/lib/contacts/rotulo-do-contato";
import { formatCents } from "@/lib/money";
import { ordenarNegocios, type NegocioDaFicha } from "@/lib/nautilus/ficha";
import type { Contact } from "@/lib/types/contacts";
import { ArrowSquareOut, ChatCircle, Clock } from "@/lib/ui/icons";

/**
 * Um bloco do resumo. A gaveta já é a superfície branca, então o bloco é cinza
 * claro, sem contorno (DESIGN.md 6, regra 4: nada de cartão contornado dentro
 * de cartão; revisão de 18/11/2026). Por dentro, o hover das linhas sobe para o
 * branco, que é o que se destaca sobre o cinza.
 */
function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-xl bg-surface-elevated p-4 [&_a:hover]:bg-surface">
      <h3 className="ds-titulo-de-cartao text-foreground">{titulo}</h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Esqueleto({ altura = "h-6" }: { altura?: string }) {
  return <div aria-hidden className={`ds-esqueleto ${altura} w-full rounded-md`} />;
}

function LinhaDoNegocio({ negocio }: { negocio: NegocioDaFicha }) {
  const t = useT();
  return (
    <Link
      href={`/app/leads/${negocio.id}`}
      className="-mx-2 flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-2 py-1.5 transition-colors duration-fast hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
    >
      <span className="min-w-0 text-[15px] font-semibold break-words lg:text-sm">
        {negocio.title}
      </span>
      {negocio.etapa ? <Badge variant="secondary">{negocio.etapa}</Badge> : null}
      {negocio.status === "won" ? <Badge variant="success">{t("Ganho")}</Badge> : null}
      {negocio.status === "lost" ? <Badge variant="secondary">{t("Perdido")}</Badge> : null}
      <span className="ml-auto shrink-0 text-[15px] font-semibold tabular-nums lg:text-sm">
        {negocio.value_cents
          ? formatCents(negocio.value_cents, negocio.currency ?? "BRL")
          : t("Sem valor")}
      </span>
    </Link>
  );
}

function Corpo({ contato }: { contato: Contact }) {
  const t = useT();
  const locale = useLocaleDeData();
  const router = useRouter();
  const qc = useQueryClient();
  const negocios = useNegociosDoCliente(contato.id);
  const tarefas = useTasks({ contact_id: contato.id, aberto: true });
  const { iniciarConversa, abrindo, seletor } = useConversaNovaComEscolhaDeCanal({
    aoAbrir: async (conversationId) => {
      await qc.invalidateQueries({ queryKey: ["contacts"] });
      router.push(`/app/inbox?id=${conversationId}`);
    },
  });

  const lista = useMemo(() => ordenarNegocios(negocios.data ?? []), [negocios.data]);
  const abertos = lista.filter((n) => n.status === "open");
  const tarefa = proximaTarefa(tarefas.tarefas);
  const quando = (iso: string) => format(new Date(iso), "dd/MM/yyyy HH:mm", { locale });

  return (
    <div className="space-y-4 pt-1">
      <div className="flex flex-wrap gap-1.5">
        {contato.tags.map((tag) => (
          <ChipDeEtiqueta key={tag} tag={tag} className="max-w-full wrap-anywhere" />
        ))}
        <SeloDaOrigem origem={contato.source} comRotulo />
        {contato.is_blocked && <Badge variant="warning">{t("Bloqueado")}</Badge>}
        {contato.is_personal && <Badge variant="secondary">{t("Pessoal")}</Badge>}
        {contato.is_anonymized && <Badge variant="destructive">{t("Anonimizado")}</Badge>}
      </div>

      {/* As ações que o sistema tem para um contato: a conversa e a ligação
          (esta só aparece com a voz pareada). */}
      <div className="flex flex-wrap gap-2">
        {contato.conversa ? (
          <Button variant="outline" asChild>
            <Link href={`/app/inbox?id=${contato.conversa.id}`}>
              <ChatCircle aria-hidden />
              {t("Abrir conversa")}
            </Link>
          </Button>
        ) : contato.phone_number ? (
          <Button
            variant="outline"
            disabled={abrindo}
            onClick={() =>
              void iniciarConversa({
                contact_id: contato.id,
                phone_number: contato.phone_number as string,
              })
            }
          >
            <ChatCircle aria-hidden />
            {t("Iniciar conversa")}
          </Button>
        ) : null}
        {!contato.is_anonymized && (
          <DialButton contactId={contato.id} hasPhone={!!contato.phone_number} />
        )}
      </div>

      <Tabs defaultValue="resumo">
        {/* `justify-start`: com as quatro abas passando da largura da folha no
            celular, o `justify-center` da peça empurrava a primeira para fora
            da borda esquerda, onde a rolagem não alcança. */}
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="resumo">{t("Resumo")}</TabsTrigger>
          <TabsTrigger value="linha">{t("Linha do tempo")}</TabsTrigger>
          <TabsTrigger value="negocios">{t("Negócios")}</TabsTrigger>
          <TabsTrigger value="dados">{t("Dados")}</TabsTrigger>
        </TabsList>

        <TabsContent value="resumo" className="space-y-3">
          <Bloco titulo={t("Negócio")}>
            {negocios.isLoading ? (
              <Esqueleto altura="h-11 lg:h-9" />
            ) : negocios.isError ? (
              <p className="text-sm text-error-fg">
                {t("Não foi possível carregar. Atualize a página.")}
              </p>
            ) : abertos.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("Nenhum negócio aberto com este cliente.")}
              </p>
            ) : (
              <ul>
                {abertos.slice(0, 2).map((n) => (
                  <li key={n.id}>
                    <LinhaDoNegocio negocio={n} />
                  </li>
                ))}
              </ul>
            )}
          </Bloco>

          <Bloco titulo={t("Próxima tarefa")}>
            {tarefas.carregando ? (
              <Esqueleto />
            ) : tarefas.falhou ? (
              <p className="text-sm text-error-fg">
                {t("Não foi possível carregar. Atualize a página.")}
              </p>
            ) : !tarefa ? (
              <p className="text-sm text-muted-foreground">
                {t("Nenhuma tarefa aberta para este cliente.")}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 text-[15px] break-words lg:text-sm">
                  {tarefa.title}
                </span>
                <Badge variant="secondary" className="shrink-0">
                  <Clock size={12} aria-hidden />
                  {tarefa.due_date ? quando(tarefa.due_date) : t("Sem prazo")}
                </Badge>
              </div>
            )}
          </Bloco>

          {contato.conversa?.preview ? (
            <Bloco titulo={t("Última conversa")}>
              <p className="line-clamp-3 text-[15px] text-foreground lg:text-sm">
                {contato.conversa.preview}
              </p>
              {contato.conversa.last_message_at ? (
                <p className="mt-1 text-[13px] text-muted-foreground tabular-nums">
                  {quando(contato.conversa.last_message_at)}
                </p>
              ) : null}
            </Bloco>
          ) : null}
        </TabsContent>

        <TabsContent value="linha">
          <TimelineView contactId={contato.id} />
        </TabsContent>

        <TabsContent value="negocios">
          {negocios.isLoading ? (
            <div className="space-y-2">
              <Esqueleto altura="h-11 lg:h-9" />
              <Esqueleto altura="h-11 lg:h-9" />
            </div>
          ) : negocios.isError ? (
            <p className="text-sm text-error-fg">
              {t("Não foi possível carregar. Atualize a página.")}
            </p>
          ) : lista.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Nenhum negócio com este cliente.")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {lista.map((n) => (
                <li key={n.id}>
                  <LinhaDoNegocio negocio={n} />
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="dados">
          <dl className="divide-y divide-border text-[15px] lg:text-sm">
            <LinhaDeDado rotulo={t("Nome")} valor={contato.name ?? "—"} />
            <LinhaDeDado
              rotulo={t("Telefone")}
              valor={contato.phone_number ? telefoneParaLer(contato.phone_number) : "—"}
            />
            <LinhaDeDado rotulo={t("Email")} valor={contato.email ?? "—"} />
            <LinhaDeDado
              rotulo={t("Última atividade")}
              valor={contato.last_activity_at ? quando(contato.last_activity_at) : "—"}
            />
            <LinhaDeDado
              rotulo={t("Criado em")}
              valor={format(new Date(contato.created_at), "dd/MM/yyyy", { locale })}
            />
          </dl>
        </TabsContent>
      </Tabs>
      {seletor}
    </div>
  );
}

function LinhaDeDado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-[13px] text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 text-right break-words">{valor}</dd>
    </div>
  );
}

export function PreviaDoContato({
  contato,
  onFechar,
}: {
  /** O contato do resumo. `null` fecha a gaveta. */
  contato: Contact | null;
  onFechar: () => void;
}) {
  const t = useT();
  const nome = contato ? rotuloParaAEquipe(contato, t) : "";
  return (
    <Drawer
      modal={false}
      open={contato !== null}
      onOpenChange={(aberta) => {
        if (!aberta) onFechar();
      }}
    >
      {contato ? (
        <DrawerContent
          paralela
          data-testid="previa-do-contato"
          // A lista continua em uso com a gaveta aberta: clicar em outra linha
          // troca o contato, e clicar numa caixa de seleção não fecha o resumo.
          onInteractOutside={(e) => e.preventDefault()}
          titulo={
            <span className="flex min-w-0 items-center gap-3">
              <AvatarDoContato nome={nome} className="size-12" />
              <span className="min-w-0 break-words">{nome}</span>
            </span>
          }
          descricao={
            [contato.phone_number ? telefoneParaLer(contato.phone_number) : null, contato.email]
              .filter(Boolean)
              .join(" · ") || undefined
          }
          rodape={
            <Button variant="secondary" className="w-full" asChild>
              <Link href={`/app/contacts/${contato.id}`}>
                {t("Abrir ficha")}
                <ArrowSquareOut aria-hidden />
              </Link>
            </Button>
          }
        >
          {/* `key`: trocar de contato começa na aba Resumo, sem herdar a aba do anterior. */}
          <Corpo key={contato.id} contato={contato} />
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}
