"use client";
/**
 * A campanha por dentro (PRD §25): resumo, mensagem, público, destinatários e as
 * ações que cabem NO ESTADO ATUAL.
 *
 * ═══ Por que os botões somem em vez de desabilitar ═══
 *
 * "Iniciar" numa campanha concluída não é uma ação bloqueada, é uma ação que não
 * existe. Botão cinza convida a clicar e depois explica; a máquina de estados já
 * sabe o que cabe, e a tela mostra só isso (PRD §34: evitar ações impossíveis).
 *
 * ═══ Por que o número de "quem ficou de fora" tem destaque ═══
 *
 * É a pergunta que o operador faz primeiro quando 500 viram 80. Sem o motivo ao
 * lado do número, ele conclui que o sistema comeu a lista.
 */
import { useDominiosDeEmail } from "@/hooks/email/useDominiosDeEmail";
import { montarEmail } from "@/lib/email-marketing/conteudo";
import Link from "next/link";
import { useState } from "react";

import { EstadoDaCampanha } from "@/components/campanhas/EstadoDaCampanha";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BarraDeProgresso } from "@/components/ui/progresso";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  useAcaoDeCampanha,
  useCampanha,
  useDestinatarios,
  useEditarCampanha,
  useMetricasDaCampanha,
  type AcaoDeCampanha,
  type CampanhaDetalhada,
} from "@/hooks/campanhas/useCampanhas";
import { useAgentesPublicados, useFunis } from "@/hooks/campanhas/useDestinoDaCampanha";
import { channelLabel, useChannelSessions } from "@/hooks/channels/useChannelSessions";
import { useContactList } from "@/hooks/contacts/useContactList";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { TEXTO_DA_EXCLUSAO } from "@/lib/campanhas/tipos";

import { quando } from "../_components/ListaLateralDeCampanhas";
import { ModeloDaCampanhaNoDetalhe } from "../_components/ModeloDaCampanhaNoDetalhe";
import { TextoComVariaveis } from "../_components/TextoComVariaveis";
import { MolduraDeCampanhas } from "../_components/MolduraDeCampanhas";
import {
  VelocidadeDaCampanha,
  minutosParaEnviar,
  type Velocidade,
} from "../_components/VelocidadeDaCampanha";

/** A rota `/app/campaigns/[id]`: a lista à esquerda (no computador) e esta campanha à direita. */
export function DetalheDaCampanha({ id }: { id: string }) {
  return (
    <MolduraDeCampanhas
      abertaId={id}
      painel={(aberta) => <PainelDaCampanha key={aberta} id={aberta} />}
      esqueletoDoPainel={<EsqueletoDoPainel />}
    />
  );
}

/** O lugar do painel enquanto a campanha carrega: cabeçalho com números, mensagem e lista. */
export function EsqueletoDoPainel() {
  return (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-[320px] w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}

export function PainelDaCampanha({ id }: { id: string }) {
  const t = useT();
  const idioma = useTagDeIdioma();
  const campanha = useCampanha(id);
  const metricas = useMetricasDaCampanha(id, campanha.data?.status);
  const canais = useChannelSessions();
  const [filtroDeStatus, setFiltroDeStatus] = useState("");
  const destinatarios = useDestinatarios(id, { status: filtroDeStatus || undefined });
  const acao = useAcaoDeCampanha(id);
  const [confirmando, setConfirmando] = useState<AcaoDeCampanha | null>(null);
  const [testando, setTestando] = useState(false);

  // No celular a campanha é uma tela própria: o caminho de volta para a lista.
  const voltar = (
    <div className="lg:hidden">
      <Link
        href="/app/campaigns"
        className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline"
      >
        <CaretLeft size={14} aria-hidden />
        {t("Campanhas")}
      </Link>
    </div>
  );

  if (campanha.isLoading) {
    return (
      <div className="space-y-4">
        {voltar}
        <EsqueletoDoPainel />
      </div>
    );
  }
  if (campanha.isError || !campanha.data) {
    return (
      <div className="space-y-4">
        {voltar}
        <Card className="p-6 text-center" role="alert">
          <p className="text-sm text-error-fg">{t("Não foi possível carregar a campanha.")}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => campanha.refetch()}>
            {t("Tentar novamente")}
          </Button>
        </Card>
      </div>
    );
  }

  const c = campanha.data;
  const m = metricas.data;
  const linhas = destinatarios.data?.pages.flatMap((p) => p.data) ?? [];
  const ehEmail = c.canal === "email";
  const numero = (canais.data ?? []).find((x) => x.id === c.channel_session_id);
  // A base das barras é a lista: de quem podia receber, quantos chegaram a cada degrau.
  const base = c.snapshot_eligible;
  const contando = metricas.isLoading;

  // As ações que cabem NO ESTADO — a mesma tabela da máquina de estados do
  // servidor, que é quem recusa de verdade. Aqui é só para não oferecer o
  // impossível.
  const disponiveis: AcaoDeCampanha[] = [];
  // Cancelar também de rascunho e de preparada: desistir é decisão legítima
  // antes do fim, e é mais segura quanto mais cedo. Ver a tabela em
  // `lib/campanhas/maquina-de-estados.ts`, que diverge da Spec 12 §7.3 aqui.
  if (c.status === "draft") disponiveis.push("preparar", "cancelar");
  if (c.status === "ready") disponiveis.push("testar", "iniciar", "cancelar");
  if (c.status === "running") disponiveis.push("pausar", "cancelar");
  if (c.status === "scheduled") disponiveis.push("pausar", "cancelar");
  if (c.status === "paused") disponiveis.push("retomar", "cancelar");
  disponiveis.push("duplicar");

  return (
    <div className="space-y-4" data-testid="campanha-aberta">
      {voltar}

      {/* `p-5` como os cartões "Mensagem" e "Quem está na lista" logo abaixo:
          com `p-6`, o texto deste começava 4px à direita do deles. */}
      <Card className="p-5">
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            {/* O nome é o título da campanha aberta: um degrau acima do título de
                cartão (20px, não os 24px de antes, que gritavam dentro do cartão).
                O selo foi para a direita, ao lado dos botões. */}
            <h2 className="min-w-0 text-[20px] leading-tight font-bold tracking-[-0.015em] break-words text-foreground">
              {c.name}
            </h2>
            <p className="mt-1 text-[15px] leading-snug text-muted-foreground lg:text-sm">
              {ehEmail ? t("E-mail") : t("WhatsApp")}
              {numero ? ` · ${channelLabel(numero, t)}` : ""}
              {" · "}
              <span className="whitespace-nowrap">{quando(c, t, idioma)}</span>
            </p>
            {c.failure_code && (
              <p className="mt-1 text-sm text-warning-fg" data-testid="motivo-da-pausa">
                {t("Último problema")}: {c.failure_detail ? t(c.failure_detail) : c.failure_code}
                {c.status === "paused" && c.failure_detail
                  ? ` ${t("Corrija a causa e use Retomar.")}`
                  : ""}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 xl:shrink-0 xl:justify-end">
            <span className="shrink-0 whitespace-nowrap">
              <EstadoDaCampanha status={c.status} />
            </span>
            {c.status === "draft" && (
              <Button variant="outline" asChild>
                <Link href={`/app/campaigns/${c.id}/edit`}>{t("Editar")}</Link>
              </Button>
            )}
            {disponiveis.map((a) => (
              <Button
                key={a}
                // Um botão principal por tela: o que faz a campanha andar.
                variant={ACAO_PRINCIPAL.has(a) ? "default" : "outline"}
                disabled={acao.isPending}
                onClick={() => {
                  // Iniciar e cancelar mexem com gente de verdade: confirmação
                  // explícita (PRD §34). As outras não pedem cerimônia.
                  if (a === "iniciar" || a === "cancelar") setConfirmando(a);
                  // O teste precisa saber PARA QUEM: mandar para o primeiro da
                  // lista transformaria um teste num envio real a um prospect.
                  else if (a === "testar") setTestando(true);
                  else acao.mutate({ acao: a });
                }}
              >
                {t(ROTULO_DA_ACAO[a])}
              </Button>
            ))}
          </div>
        </header>

        <div
          className={cn(
            "mt-6 grid grid-cols-2 gap-x-5 gap-y-5 sm:grid-cols-3",
            ehEmail ? "xl:grid-cols-6" : "xl:grid-cols-5",
          )}
        >
          <Numero titulo={t("Na lista")} valor={c.snapshot_eligible} base={base} />
          <Numero
            titulo={t("Enviadas")}
            valor={m?.contagem.enviados ?? 0}
            base={base}
            carregando={contando}
          />
          <Numero
            titulo={t("Entregues")}
            valor={m?.contagem.entregues ?? 0}
            base={base}
            carregando={contando}
          />
          {ehEmail ? (
            <>
              <Numero
                titulo={t("Abertos")}
                valor={m?.contagem.lidos ?? 0}
                base={base}
                carregando={contando}
              />
              <Numero
                titulo={t("Clicaram")}
                valor={m?.email?.clicados ?? 0}
                base={base}
                carregando={contando}
              />
              <Numero
                titulo={t("Devolvidos")}
                valor={m?.email?.devolvidos ?? 0}
                base={base}
                carregando={contando}
              />
            </>
          ) : (
            <>
              <Numero
                titulo={t("Lidas")}
                valor={m?.contagem.lidos ?? 0}
                base={base}
                carregando={contando}
              />
              <Numero
                titulo={t("Responderam")}
                valor={m?.contagem.responderam ?? 0}
                base={base}
                carregando={contando}
              />
            </>
          )}
        </div>

        {/* A altura fica reservada enquanto os números chegam, para a tela não pular. */}
        <div className="mt-5 min-h-[68px] space-y-2 border-t border-border pt-4">
          {m ? (
            <>
              <div className="flex items-baseline justify-between">
                <h3 className="text-[15px] font-medium text-foreground lg:text-sm">
                  {t("Progresso")}
                </h3>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {Math.round(m.progresso * 100)}%
                </span>
              </div>
              <BarraDeProgresso
                valor={Math.round(m.progresso * 100)}
                rotulo={t("Progresso do envio")}
                className="h-2"
              />
              <p className="text-sm text-muted-foreground">
                {m.contagem.pendentes} {t("ainda não enviadas")} · {m.contagem.falharam}{" "}
                {t("falharam")} · {m.contagem.optOut} {t("pediram para parar")}
              </p>
            </>
          ) : null}
        </div>
      </Card>

      {confirmando && (
        <Card className="space-y-3 p-5 ring-1 ring-warning">
          <p className="text-[15px] leading-snug lg:text-sm">
            {confirmando === "iniciar"
              ? `${t("Começar a enviar para")} ${c.snapshot_eligible} ${c.snapshot_eligible === 1 ? t("pessoa?") : t("pessoas?")} ${
                  c.velocidade === "rapida"
                    ? t("Envio rápido: sai tudo em cerca de {n} min.").replace(
                        "{n}",
                        String(minutosParaEnviar(c.snapshot_eligible ?? 0, "rapida")),
                      )
                    : c.canal === "email"
                      ? t(
                          "O e-mail sai em lotes de até 100 por minuto, dentro da janela e dos tetos da campanha.",
                        )
                      : t("O envio segue o ritmo do número e pode levar horas.")
                }`
              : t(
                  "Cancelar é definitivo: quem ainda não recebeu não recebe mais, e a campanha não volta a rodar.",
                )}
          </p>
          <div className="flex gap-2">
            <Button
              disabled={acao.isPending}
              onClick={() => {
                acao.mutate({ acao: confirmando });
                setConfirmando(null);
              }}
            >
              {t("Confirmar")}
            </Button>
            <Button variant="outline" onClick={() => setConfirmando(null)}>
              {t("Voltar")}
            </Button>
          </div>
        </Card>
      )}

      {testando && (
        <TesteDaCampanha
          ehEmail={c.canal === "email"}
          onCancelar={() => setTestando(false)}
          onEnviar={(contactId, para) => {
            acao.mutate({
              acao: "testar",
              corpo: { contact_id: contactId, ...(para ? { para } : {}) },
            });
            setTestando(false);
          }}
          enviando={acao.isPending}
        />
      )}

      <div
        className={cn(
          "grid items-start gap-4",
          !ehEmail && (m?.contagem.responderam ?? 0) > 0 && "xl:grid-cols-2",
        )}
      >
        <Card className="space-y-3 p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">
            {ehEmail ? t("E-mail") : t("Mensagem")}
          </h3>
          {ehEmail ? (
            <EmailNoDetalhe campanha={c} />
          ) : c.message_mode === "template" ? (
            <ModeloDaCampanhaNoDetalhe campanha={c} />
          ) : (
            // A mensagem como foi escrita, com as variáveis em pastilha legível
            // ("Primeiro nome" em vez de `{{primeiro_nome}}`): o balão de quem envia.
            <p
              className="w-fit max-w-full rounded-2xl rounded-br-sm bg-success-bg px-4 py-3 text-[15px] leading-snug break-words whitespace-pre-wrap text-foreground lg:text-sm"
              data-testid="mensagem-da-campanha"
            >
              <TextoComVariaveis texto={c.message_body ?? ""} />
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t("Base legal")}:{" "}
            {c.base_legal === "consent" ? t("consentimento") : t("interesse legítimo")}
            {c.lia_ref ? ` (${c.lia_ref})` : ""}
          </p>
        </Card>

        {!ehEmail && (m?.contagem.responderam ?? 0) > 0 ? <QuemRespondeu id={id} /> : null}
      </div>

      {c.canal !== "email" && <DestinoDaCampanha campanha={c} />}

      {c.canal !== "email" && <NumerosDaCampanha campanha={c} />}

      <RitmoDaCampanha campanha={c} />

      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Quem está na lista")}</h3>
          {/* Pílula cinza sem contorno no lugar do seletor nativo. "Todos" é o
              filtro vazio; o Radix não aceita valor vazio, daí o "todos". */}
          <Select
            value={filtroDeStatus || "todos"}
            onValueChange={(v) => setFiltroDeStatus(v === "todos" ? "" : v)}
          >
            <SelectTrigger
              aria-label={t("Filtrar destinatários")}
              className="h-11 w-auto gap-2 rounded-full border-0 bg-surface-elevated px-4 text-[15px] lg:h-9 lg:text-sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">{t("Todos")}</SelectItem>
              <SelectItem value="pending">{t("Ainda não enviadas")}</SelectItem>
              <SelectItem value="sent">{t("Enviadas")}</SelectItem>
              <SelectItem value="delivered">{t("Entregues")}</SelectItem>
              <SelectItem value="read">{t("Lidas")}</SelectItem>
              <SelectItem value="replied">{t("Responderam")}</SelectItem>
              <SelectItem value="skipped">{t("Fora da lista")}</SelectItem>
              <SelectItem value="failed">{t("Falharam")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {c.snapshot_total === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("A lista ainda não foi montada. Use Preparar para ver quem entra.")}
          </p>
        ) : destinatarios.isLoading ? (
          <div className="space-y-2" aria-busy>
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {linhas.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate">{rotuloDoContato(d.contacts, t)}</span>
                <span className="shrink-0 text-right text-muted-foreground">
                  {d.eligibility_status === "excluded"
                    ? t(d.legenda_da_exclusao ?? rotuloDoMotivo(d.exclusion_reason))
                    : t(ROTULO_DO_DESTINATARIO[d.status] ?? d.status)}
                  {d.motivo_da_falha && (
                    <span
                      className="block max-w-xs text-xs whitespace-normal text-warning-fg"
                      data-testid="motivo-da-falha"
                    >
                      {t(d.motivo_da_falha)}
                    </span>
                  )}
                </span>
              </div>
            ))}
            {destinatarios.hasNextPage && (
              <div className="pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => destinatarios.fetchNextPage()}
                  disabled={destinatarios.isFetchingNextPage}
                >
                  {t("Carregar mais")}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

/**
 * Quem respondeu à campanha: os destinatários com a resposta carimbada, pela
 * mesma rota e o mesmo filtro da lista de baixo. Só é montado quando o contador
 * de respostas é maior que zero, para não consultar à toa.
 *
 * O texto da resposta e "virou negócio" não estão aqui: a rota de destinatários
 * não devolve nenhum dos dois. O nome leva ao contato, onde a conversa está.
 */
function QuemRespondeu({ id }: { id: string }) {
  const t = useT();
  const q = useDestinatarios(id, { status: "replied" });
  const linhas = q.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <Card className="space-y-3 p-5" data-testid="quem-respondeu">
      <h3 className="ds-titulo-de-cartao text-foreground">{t("Quem respondeu")}</h3>
      {q.isLoading ? (
        <div className="space-y-2" aria-busy>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : q.isError ? (
        <div role="alert">
          <p className="text-sm text-error-fg">{t("Não foi possível carregar quem respondeu.")}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => q.refetch()}>
            {t("Tentar novamente")}
          </Button>
        </div>
      ) : linhas.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Ninguém respondeu ainda.")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {linhas.map((d) => {
            const nome = rotuloDoContato(d.contacts, t);
            return (
              <li key={d.id}>
                <Link
                  href={`/app/contacts/${d.contact_id}`}
                  className="flex min-h-14 items-center gap-3 rounded-lg py-2 transition-colors duration-fast hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <AvatarDoContato nome={nome} canal="whatsapp" />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground lg:text-sm">
                    {nome}
                  </span>
                  <Badge variant="success" className="shrink-0 whitespace-nowrap">
                    {t("Respondeu")}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {q.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => q.fetchNextPage()}
          disabled={q.isFetchingNextPage}
        >
          {t("Carregar mais")}
        </Button>
      )}
    </Card>
  );
}

/**
 * Para quem vai o teste.
 *
 * Um campo de busca sobre os contatos que a organização já tem, e não um campo
 * de telefone livre: o envio de teste passa pela MESMA cadeia do envio real
 * (mesma conexão, mesmo renderizador, mesmos vetos), e essa cadeia fala com
 * contato do CRM. Número digitado à mão criaria cadastro fantasma a cada teste.
 */
function TesteDaCampanha({
  ehEmail,
  onCancelar,
  onEnviar,
  enviando,
}: {
  ehEmail?: boolean;
  onCancelar: () => void;
  onEnviar: (contactId: string, para?: string) => void;
  enviando: boolean;
}) {
  const t = useT();
  const [busca, setBusca] = useState("");
  const [para, setPara] = useState("");
  const paraValido = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(para.trim());
  const contatos = useContactList({ search: busca || undefined, limit: 10 });
  const encontrados = contatos.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <Card className="space-y-3 p-5">
      <h3 className="ds-titulo-de-cartao text-foreground">{t("Enviar teste")}</h3>
      <p className="text-sm text-muted-foreground">
        {ehEmail
          ? t(
              "O teste vai para o e-mail que você digitar, com os dados do contato escolhido. Não entra nos números da campanha.",
            )
          : t(
              "Sai pelo mesmo número e com o mesmo texto do envio real — inclusive o horário da saudação. Não entra nos números da campanha.",
            )}
      </p>
      {ehEmail && (
        <Input
          type="email"
          value={para}
          onChange={(e) => setPara(e.target.value)}
          placeholder={t("E-mail que recebe o teste")}
          aria-label={t("E-mail que recebe o teste")}
        />
      )}
      <Input
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder={t("Busque o contato pelo nome ou telefone")}
        aria-label={t("Contato do teste")}
      />
      <div className="divide-y divide-border">
        {encontrados.slice(0, 8).map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 truncate">{rotuloDoContato(c, t)}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={enviando || (ehEmail && !paraValido)}
              onClick={() => onEnviar(c.id, ehEmail ? para.trim() : undefined)}
            >
              {t("Enviar para este")}
            </Button>
          </div>
        ))}
        {encontrados.length === 0 && (
          <p className="py-2 text-sm text-muted-foreground">{t("Nenhum contato encontrado.")}</p>
        )}
      </div>
      <Button variant="outline" size="sm" onClick={onCancelar}>
        {t("Fechar")}
      </Button>
    </Card>
  );
}

/**
 * O que acontece com quem responde: em qual funil o card nasce e quem atende.
 *
 * Só aparece quando a campanha DECLAROU algo. Em branco, o comportamento é o de
 * sempre (funil e agente do número) e um card dizendo "padrão" seria ruído numa
 * tela que já tem muita informação.
 */
function DestinoDaCampanha({ campanha }: { campanha: CampanhaDetalhada }) {
  const t = useT();
  const funis = useFunis();
  const agentes = useAgentesPublicados();
  if (!campanha.pipeline_id && !campanha.agent_id) return null;

  const funil = (funis.data ?? []).find((f) => f.id === campanha.pipeline_id);
  const agente = (agentes.data ?? []).find((a) => a.id === campanha.agent_id);

  return (
    <Card className="space-y-2 p-5">
      <h3 className="ds-titulo-de-cartao text-foreground">{t("Quem responder")}</h3>
      {campanha.pipeline_id && (
        <p className="text-sm">
          {t("Vira card no funil")}: <strong>{funil?.name ?? t("funil removido")}</strong>
        </p>
      )}
      {campanha.agent_id && (
        <p className="text-sm">
          {t("Quem atende a resposta")}: <strong>{agente?.name ?? t("agente indisponível")}</strong>
        </p>
      )}
    </Card>
  );
}

/**
 * Por quais números a campanha fala.
 *
 * Existe porque "quem falou com esta pessoa?" é a primeira pergunta quando o
 * cliente responde citando um número — e porque o operador precisa ver que o
 * rodízio está ligado antes de estranhar que as mensagens saiam de remetentes
 * diferentes.
 */
function NumerosDaCampanha({ campanha }: { campanha: CampanhaDetalhada }) {
  const t = useT();
  const canais = useChannelSessions();
  const extras = campanha.channel_session_ids ?? [];
  if (extras.length === 0) return null;

  const nome = (id: string) => {
    const c = (canais.data ?? []).find((x) => x.id === id);
    return c ? channelLabel(c, t) : id.slice(0, 8);
  };

  return (
    <Card className="space-y-2 p-5">
      <h3 className="ds-titulo-de-cartao text-foreground">{t("Números desta campanha")}</h3>
      <p className="text-sm text-muted-foreground">
        {t(
          "A cada envio, a campanha usa o número com mais folga no teto do dia — e o número que a pessoa já conhece, quando ela já conversou com algum deles.",
        )}
      </p>
      <ul className="text-sm">
        {[campanha.channel_session_id, ...extras]
          .filter((x): x is string => !!x)
          .map((id) => (
            <li key={id}>• {nome(id)}</li>
          ))}
      </ul>
    </Card>
  );
}

/**
 * O ritmo, editável com a campanha EM PÉ.
 *
 * A API aceita mexer no ritmo em qualquer estado vivo (só conteúdo e público
 * ficam presos ao rascunho), e a tela precisa oferecer isso: quem vê a campanha
 * andando rápido demais tem de poder desacelerá-la agora, não duplicá-la. Em
 * branco herda o número — que é onde mora a proteção de envio da conexão.
 */
function RitmoDaCampanha({ campanha }: { campanha: CampanhaDetalhada }) {
  const t = useT();
  const editar = useEditarCampanha(campanha.id);
  const [intervalo, setIntervalo] = useState(texto(campanha.intervalo_segundos));
  const [tetoDia, setTetoDia] = useState(texto(campanha.teto_diario));
  const [tetoHora, setTetoHora] = useState(texto(campanha.teto_horario));
  const [inicio, setInicio] = useState(texto(campanha.janela_inicio_hora));
  const [fim, setFim] = useState(texto(campanha.janela_fim_hora));
  const [velocidade, setVelocidade] = useState<Velocidade>(
    campanha.velocidade === "rapida" ? "rapida" : "gradual",
  );
  const [emBaloes, setEmBaloes] = useState(campanha.split_messages === true);
  const ehOficial = campanha.message_mode === "template";
  const rapida = ehOficial && velocidade === "rapida";
  // Nautilus (9912): no e-mail não há número, intervalo, velocidade nem balões.
  const ehEmail = campanha.canal === "email";

  const encerrada = campanha.status === "completed" || campanha.status === "cancelled";
  if (encerrada) return null;

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h3 className="ds-titulo-de-cartao text-foreground">{t("Ritmo desta campanha")}</h3>
        <p className="text-sm text-muted-foreground">
          {ehEmail
            ? t(
                "O e-mail sai em lotes de até 100 por minuto. Em branco, sem teto e a qualquer hora.",
              )
            : t(
                "Em branco, vale o ritmo do número (Conexões › Proteção de envio). O que você puser aqui só pode deixar mais devagar.",
              )}
        </p>
      </div>
      {!ehEmail && (
        <VelocidadeDaCampanha
          valor={velocidade}
          onChange={setVelocidade}
          ehOficial={ehOficial}
          nome="r-velocidade"
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {!rapida && !ehEmail && (
          <CampoDeRitmo
            id="r-intervalo"
            rotulo={t("Intervalo mínimo entre mensagens (segundos)")}
            valor={intervalo}
            onChange={setIntervalo}
          />
        )}
        <CampoDeRitmo
          id="r-dia"
          rotulo={t("Máximo por dia")}
          valor={tetoDia}
          onChange={setTetoDia}
        />
        <CampoDeRitmo
          id="r-hora"
          rotulo={t("Máximo por hora")}
          valor={tetoHora}
          onChange={setTetoHora}
        />
        {/* Na rápida (e no e-mail), sem o intervalo, os tetos já ocupam a linha inteira. */}
        {!rapida && !ehEmail && <div />}
        <CampoDeRitmo
          id="r-inicio"
          rotulo={t("Enviar só a partir das (hora)")}
          valor={inicio}
          onChange={setInicio}
        />
        <CampoDeRitmo
          id="r-fim"
          rotulo={t("Parar de enviar às (hora)")}
          valor={fim}
          onChange={setFim}
        />
      </div>
      {/* Modelo aprovado sai como a plataforma aprovou: nunca se divide. */}
      {!ehOficial && !ehEmail && (
        <div className="flex items-start gap-3">
          <Switch id="r-baloes" checked={emBaloes} onCheckedChange={setEmBaloes} />
          <div className="space-y-1">
            <Label htmlFor="r-baloes">{t("Dividir a mensagem em balões, um por parágrafo")}</Label>
            <p className="text-sm text-muted-foreground">
              {t(
                "Até 3 balões por pessoa; o que passar disso vai junto no último. Cada balão conta no limite diário do número.",
              )}
            </p>
          </div>
        </div>
      )}
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          disabled={editar.isPending}
          onClick={() =>
            editar.mutate({
              // Na rápida o intervalo não vale: a rajada tem o próprio espaçamento.
              ...(ehEmail ? {} : { intervalo_segundos: rapida ? null : numero(intervalo) }),
              ...(ehOficial ? { velocidade: rapida ? "rapida" : "gradual" } : {}),
              teto_diario: numero(tetoDia),
              teto_horario: numero(tetoHora),
              janela_inicio_hora: numero(inicio),
              janela_fim_hora: numero(fim),
              ...(ehOficial || ehEmail ? {} : { split_messages: emBaloes }),
            })
          }
        >
          {editar.isPending ? t("Salvando…") : t("Salvar ritmo")}
        </Button>
        {editar.isSuccess && !editar.isPending && (
          <span className="text-sm text-success-fg">{t("Ritmo salvo.")}</span>
        )}
      </div>
    </Card>
  );
}

function CampoDeRitmo({
  id,
  rotulo,
  valor,
  onChange,
}: {
  id: string;
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{rotulo}</Label>
      <Input
        id={id}
        type="number"
        min={0}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** `null` vira campo vazio — e campo vazio volta a ser `null`, que é "herda o número". */
function texto(valor: number | null): string {
  return valor === null || valor === undefined ? "" : String(valor);
}

function numero(valor: string): number | null {
  const limpo = valor.trim();
  if (limpo === "") return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/**
 * Um número da campanha: o valor grande, o rótulo e a barra (quanto da lista).
 *
 * No código o rótulo vem ANTES do valor (os testes de ponta a ponta leem o valor
 * como o parágrafo seguinte ao rótulo); na tela a ordem é valor, rótulo e barra.
 */
function Numero({
  titulo,
  valor,
  base,
  carregando = false,
}: {
  titulo: string;
  valor: number;
  /** Quantas pessoas a lista tem: o cheio da barra. */
  base: number;
  carregando?: boolean;
}) {
  return (
    // Número grande em peso leve, fio vertical entre as colunas no computador
    // (onde todas cabem numa linha) e barra mais grossa, como no desenho.
    <div className="flex min-w-0 flex-col xl:border-l xl:border-border xl:pl-5 xl:first:border-l-0 xl:first:pl-0">
      <p className="order-2 mt-1 truncate text-[15px] leading-snug text-foreground lg:text-sm">
        {titulo}
      </p>
      <p className="ds-numero-grande order-1 text-foreground" aria-busy={carregando || undefined}>
        {carregando ? (
          <span
            className="ds-esqueleto inline-block h-10 w-14 rounded-md align-middle"
            aria-hidden
          />
        ) : (
          valor
        )}
      </p>
      <BarraDeProgresso
        valor={carregando ? undefined : valor}
        maximo={Math.max(base, valor, 1)}
        rotulo={titulo}
        className="order-3 mt-3 h-2"
      />
    </div>
  );
}

/** As ações que fazem a campanha andar: uma delas é o botão principal do estado. */
const ACAO_PRINCIPAL: ReadonlySet<AcaoDeCampanha> = new Set([
  "preparar",
  "iniciar",
  "pausar",
  "retomar",
]);

const ROTULO_DA_ACAO: Record<AcaoDeCampanha, string> = {
  preparar: "Preparar lista",
  iniciar: "Iniciar envio",
  agendar: "Agendar",
  pausar: "Pausar",
  retomar: "Retomar",
  cancelar: "Cancelar campanha",
  duplicar: "Duplicar",
  testar: "Enviar teste",
};

const ROTULO_DO_DESTINATARIO: Record<string, string> = {
  pending: "Na fila",
  queued: "Na fila",
  sending: "Enviando",
  sent: "Enviada",
  delivered: "Entregue",
  read: "Lida",
  replied: "Respondeu",
  failed: "Falhou",
  skipped: "Fora da lista",
  cancelled: "Cancelada",
  opted_out: "Pediu para parar",
};

function rotuloDoMotivo(motivo: string | null): string {
  if (!motivo) return "Fora da lista";
  return (TEXTO_DA_EXCLUSAO as Record<string, string>)[motivo] ?? motivo;
}

/** Nautilus (9912): o remetente, o assunto e a prévia do e-mail da campanha. */
function EmailNoDetalhe({ campanha }: { campanha: CampanhaDetalhada }) {
  const t = useT();
  const dominios = useDominiosDeEmail(true);
  const dominio = (dominios.data ?? []).find((d) => d.id === campanha.email_dominio_id);
  const previa = montarEmail({
    campanha: {
      formato: campanha.email_formato ?? "simples",
      assunto: campanha.email_assunto ?? "",
      preCabecalho: campanha.email_pre_cabecalho ?? null,
      texto: campanha.message_body,
      html: campanha.email_html ?? null,
    },
    valores: { nome: "Maria Silva" },
    marca: { nome: campanha.email_nome || t("Sua empresa") },
    linkDescadastro: "#",
    quando: {
      agora: new Date(),
      fuso: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
    },
  });
  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="text-muted-foreground">{t("De")}: </span>
        {campanha.email_nome ? `${campanha.email_nome} ` : ""}
        &lt;{campanha.email_remetente}@{dominio?.dominio ?? "…"}&gt;
        {dominio && dominio.status !== "verified" && (
          <span className="ml-2 text-warning-fg">{t("domínio aguardando o DNS")}</span>
        )}
      </p>
      <p>
        <span className="text-muted-foreground">{t("Assunto")}: </span>
        {previa.assunto}
      </p>
      <iframe
        title={t("Prévia do e-mail")}
        sandbox=""
        className="h-[420px] w-full rounded-md border border-border bg-white"
        srcDoc={previa.html}
      />
    </div>
  );
}
