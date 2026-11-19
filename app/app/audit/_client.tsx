"use client";

/**
 * O Histórico de ações (base E): os filtros que a rota já aceita numa fileira,
 * a lista agrupada por dia (quem fez, o selo da ação, o recurso e o detalhe) e
 * "Carregar mais" no fim. "Exportar CSV" vai para o cabeçalho da casca.
 *
 * A rota devolve o IDENTIFICADOR de quem fez, não o nome: por isso a linha diz
 * o tipo de quem fez (pessoa da equipe, integração, suporte, sistema) e mostra
 * o começo do identificador, em vez de inventar um nome.
 */
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/empty";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ListaAgrupada } from "@/components/ui/lista-agrupada";
import { useAuditQuery, type AuditEntry, type AuditFilters } from "@/hooks/audit/useAuditQuery";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import {
  ClockCounterClockwise,
  DownloadSimple,
  Gear,
  Key,
  ShieldCheck,
  UserCircle,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/**
 * A FRASE de cada ação, no lugar do código que a rota grava
 * (`attendant.presence_started` vira "Ficou disponível"). Não existe outro
 * catálogo de rótulos de auditoria no produto (`lib/audit/actions.ts` só lista
 * os códigos), então este é pequeno e de propósito: cobre as ações que mais
 * aparecem e as do primeiro dia de uma instalação. Código fora daqui sai como
 * veio, em fonte de código, e o código de toda linha continua à vista em
 * cinza, porque é por ele que o filtro "Ação contém" procura.
 *
 * Chave é o código; valor é português e passa por `t()` na tela.
 */
export const FRASE_DA_ACAO: Readonly<Record<string, string>> = {
  "attendant.presence_started": "Ficou disponível",
  "ai_agent.created": "Agente criado",
  "ai_agents.created": "Agente criado",
  "ai_agent.updated": "Agente alterado",
  "ai_agents.updated": "Agente alterado",
  "ai_agent.published": "Agente publicado",
  "ai_agent.paused": "Agente pausado",
  "ai_agent.archived": "Agente arquivado",
  "ai_agent.duplicated": "Agente duplicado",
  "ai_agent.tested": "Agente testado",
  "ai_agent.version_created": "Versão do agente salva",
  "ai_agent_versions.created": "Versão do agente salva",
  "ai_agent.version_updated": "Versão do agente alterada",
  "auth.login_success": "Entrou no sistema",
  "auth.login_failed": "Tentativa de entrada recusada",
  "auth.logout": "Saiu do sistema",
  "auth.mfa_enrolled": "Verificação em duas etapas ligada",
  "lead.created": "Negócio criado",
  "lead.updated": "Negócio alterado",
  "lead.deleted": "Negócio removido",
  "lead.moved": "Negócio mudou de etapa",
  "lead.won": "Negócio ganho",
  "lead.lost": "Negócio perdido",
  "lead.imported": "Negócios importados",
  "lead.tags_changed": "Etiquetas do negócio alteradas",
  "contact.created": "Contato criado",
  "contact.updated": "Contato alterado",
  "contact.merged": "Contatos unidos",
  "contact.anonymized": "Contato anonimizado",
  "contact.tags_changed": "Etiquetas do contato alteradas",
  "contacts.imported": "Contatos importados",
  "conversation.created": "Conversa aberta",
  "conversation.claimed": "Conversa assumida",
  "conversation.transferred": "Conversa transferida",
  "conversation.released": "Conversa devolvida à fila",
  "conversation.closed": "Conversa encerrada",
  "conversation.archived": "Conversa arquivada",
  "conversation.ai_paused": "IA pausada na conversa",
  "message.sent": "Mensagem enviada",
  "member.invited": "Pessoa convidada",
  "member.accepted": "Convite aceito",
  "member.role_changed": "Papel alterado",
  "member.revoked": "Acesso removido",
  "token.created": "Chave de integração criada",
  "token.revoked": "Chave de integração revogada",
  "profile.updated": "Perfil alterado",
  "org.updated": "Empresa alterada",
  "pipeline.config_updated": "Funil alterado",
  "pipeline.stage_created": "Etapa criada",
  "onboarding.completed": "Primeiros passos concluídos",
};

/**
 * O que a pessoa digitou no filtro "Ação contém", em código. A lista de
 * sugestões mostra as frases; quem digita a frase inteira ("negócio criado")
 * em vez de escolher na lista também acha, porque ela vira o código aqui. O
 * resto segue como foi digitado: a rota procura por trecho do código.
 */
function codigoDaAcaoDigitada(digitado: string, t: (s: string) => string): string {
  const alvo = digitado.trim().toLocaleLowerCase();
  if (!alvo) return "";
  for (const codigo of Object.keys(FRASE_DA_ACAO)) {
    if (t(FRASE_DA_ACAO[codigo]!).toLocaleLowerCase() === alvo) return codigo;
  }
  return digitado.trim();
}

/** O nome dos tipos de recurso mais comuns, para o filtro (a rota compara o tipo exato). */
const NOME_DO_RECURSO: Readonly<Record<string, string>> = {
  contact: "Contato",
  crm_lead: "Negócio",
  conversation: "Conversa",
  ai_agent: "Agente de IA",
  organization: "Empresa",
  channel_session: "Conexão",
  crm_pipeline: "Funil",
  crm_stage: "Etapa do funil",
  automation_rule: "Automação",
  calendar_appointment: "Agendamento",
  api_token: "Chave de integração",
  membership: "Pessoa da equipe",
  message: "Mensagem",
};

function codigoDoRecursoDigitado(digitado: string, t: (s: string) => string): string {
  const alvo = digitado.trim().toLocaleLowerCase();
  if (!alvo) return "";
  for (const codigo of Object.keys(NOME_DO_RECURSO)) {
    if (t(NOME_DO_RECURSO[codigo]!).toLocaleLowerCase() === alvo) return codigo;
  }
  return digitado.trim();
}

/** Texto que é um instante ISO (`2026-11-16T18:18:03.468+00:00`) e pode sair como data. */
const INSTANTE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

function valorLegivel(x: unknown, idioma: string): string {
  if (typeof x === "string" && INSTANTE_ISO.test(x)) {
    const d = new Date(x);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString(idioma, { dateStyle: "short", timeStyle: "short" });
    }
  }
  return typeof x === "object" ? JSON.stringify(x) : String(x);
}

/**
 * O detalhe da ação em "chave: valor", separado por ponto, no lugar do JSON cru
 * com chaves e aspas. Sem detalhe (nulo ou `{}`) não há linha nenhuma. Data e
 * hora gravadas em ISO saem no formato de quem lê.
 */
function detalheLegivel(v: unknown, idioma: string, max = 120): string | null {
  if (v == null) return null;
  let s: string;
  if (typeof v === "object" && !Array.isArray(v)) {
    const pares = Object.entries(v as Record<string, unknown>).filter(
      ([, x]) => x !== null && x !== undefined && x !== "",
    );
    if (pares.length === 0) return null;
    s = pares.map(([k, x]) => `${k}: ${valorLegivel(x, idioma)}`).join(" · ");
  } else {
    s = typeof v === "string" ? v : JSON.stringify(v);
  }
  if (!s) return null;
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/** A chave do dia no fuso de quem olha: é ela que separa os grupos da lista. */
function chaveDoDia(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function diaLegivel(iso: string, idioma: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(idioma, {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function horaLegivel(iso: string, idioma: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString(idioma, { hour12: false });
}

/** A lista vem do mais recente para o mais antigo: agrupa na ordem em que chega. */
export function agruparPorDia(linhas: AuditEntry[]): Array<{ chave: string; itens: AuditEntry[] }> {
  const grupos: Array<{ chave: string; itens: AuditEntry[] }> = [];
  for (const r of linhas) {
    const chave = chaveDoDia(r.created_at);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.chave === chave) ultimo.itens.push(r);
    else grupos.push({ chave, itens: [r] });
  }
  return grupos;
}

type TipoDeQuem = "suporte" | "pessoa" | "integracao" | "sistema";

/** A mesma ordem de sempre: suporte, pessoa, chave de integração, sistema. */
export function quemFez(r: AuditEntry): { tipo: TipoDeQuem; codigo: string | null } {
  if (r.acting_as_platform_admin) return { tipo: "suporte", codigo: "platform_admin" };
  if (r.actor_user_id) return { tipo: "pessoa", codigo: r.actor_user_id.slice(0, 8) };
  if (r.actor_api_token_id)
    return { tipo: "integracao", codigo: `token:${r.actor_api_token_id.slice(0, 8)}` };
  return { tipo: "sistema", codigo: "system" };
}

const ROTULO_DE_QUEM = {
  suporte: "Suporte da plataforma",
  pessoa: "Pessoa da equipe",
  integracao: "Integração",
  sistema: "Sistema",
} as const;
const ICONE_DE_QUEM = {
  suporte: ShieldCheck,
  pessoa: UserCircle,
  integracao: Key,
  sistema: Gear,
} as const;

function LinhaDoHistorico({ r }: { r: AuditEntry }) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const quem = quemFez(r);
  const Icone = ICONE_DE_QUEM[quem.tipo];
  const hora = horaLegivel(r.created_at, tagDoIdioma);
  const detalhe = detalheLegivel(r.metadata, tagDoIdioma);
  const frase = FRASE_DA_ACAO[r.action];
  // O identificador de quem fez só aparece quando distingue alguém: a rota não
  // devolve o nome da pessoa nem da chave. "system" embaixo de "Sistema" e
  // "platform_admin" embaixo de "Suporte" só repetiam o rótulo.
  const mostraCodigoDeQuem = quem.tipo === "pessoa" || quem.tipo === "integracao";
  const nomeDoRecurso = r.resource_type ? NOME_DO_RECURSO[r.resource_type] : undefined;
  // No celular o detalhe (o "chave: valor" gravado) abre por toque: aberto, ele
  // quebrava em várias linhas de código em cada ação da lista.
  const [detalheAberto, setDetalheAberto] = useState(false);
  // O identificador do pedido não aparece na linha (era "req:272c0d88" em fonte
  // de código); fica no `title` da linha e na planilha exportada.
  return (
    <li
      className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0"
      title={r.request_id ? `Request ID ${r.request_id}` : undefined}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full",
          quem.tipo === "pessoa"
            ? "bg-accent-soft text-accent-700"
            : "bg-surface-elevated text-muted-foreground",
        )}
      >
        <Icone size={20} aria-hidden />
      </span>
      <div className="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] md:gap-4">
        <div className="min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
              {t(ROTULO_DE_QUEM[quem.tipo])}
            </p>
            {/* No celular a hora sobe para a linha de quem fez: a coluna da
                direita tiraria largura do código da ação. */}
            <time
              dateTime={r.created_at}
              className="shrink-0 text-[13px] text-muted-foreground tabular-nums md:hidden"
            >
              {hora}
            </time>
          </div>
          {/* No celular o código de quem fez sai da vista (fica no `title`):
              lá ele era mais uma linha de código numa coluna de 150px. */}
          {mostraCodigoDeQuem ? (
            <p
              className="truncate font-mono text-xs text-muted-foreground max-md:hidden"
              title={quem.codigo ?? undefined}
            >
              {quem.codigo}
            </p>
          ) : null}
        </div>
        <div className="min-w-0 max-md:mt-1">
          {/* O selo diz a ação em frase ("Agente criado"); sem frase no
              catálogo, o código como a rota gravou. */}
          <Badge
            variant="neutral"
            className={cn("block max-w-full truncate whitespace-nowrap", !frase && "font-mono")}
            title={r.action}
          >
            {frase ? t(FRASE_DA_ACAO[r.action]!) : r.action}
          </Badge>
          {/* Celular: o recurso pelo nome ("Agente de IA"), sem código. */}
          {nomeDoRecurso ? (
            <p className="mt-1 text-[13px] leading-snug text-muted-foreground md:hidden">
              {t(NOME_DO_RECURSO[r.resource_type!]!)}
            </p>
          ) : null}
          {/* Computador: embaixo, em cinza miúdo, o código da ação e do recurso:
              é por eles que os filtros procuram, e é o que a planilha exportada
              traz. */}
          <p
            className="mt-1 flex min-w-0 flex-wrap gap-x-1.5 font-mono text-xs text-muted-foreground max-md:hidden"
            title={r.resource_id ?? undefined}
          >
            {frase ? (
              <>
                <span className="truncate">{r.action}</span>
                <span aria-hidden>·</span>
              </>
            ) : null}
            <span className="min-w-0 truncate">
              {r.resource_type ?? "—"}
              {r.resource_id ? `:${r.resource_id.slice(0, 8)}` : ""}
            </span>
          </p>
          {detalhe ? (
            <>
              <button
                type="button"
                aria-expanded={detalheAberto}
                onClick={() => setDetalheAberto((v) => !v)}
                className="mt-1 inline-flex min-h-11 items-center text-[13px] font-medium text-accent md:hidden"
              >
                {detalheAberto ? t("Fechar detalhes") : t("Ver detalhes")}
              </button>
              <p
                className={cn(
                  "mt-1 text-[13px] leading-snug text-muted-foreground max-md:wrap-anywhere md:truncate",
                  !detalheAberto && "max-md:hidden",
                )}
              >
                {detalhe}
              </p>
            </>
          ) : null}
        </div>
      </div>
      <time
        dateTime={r.created_at}
        className="shrink-0 pt-0.5 text-[13px] text-muted-foreground tabular-nums max-md:hidden"
      >
        {hora}
      </time>
    </li>
  );
}

export function AuditClient() {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const [actionInput, setActionInput] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const filters = useMemo<AuditFilters>(
    () => ({
      action: codigoDaAcaoDigitada(actionInput, t) || undefined,
      resource_type: codigoDoRecursoDigitado(resourceType, t) || undefined,
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
    }),
    [actionInput, resourceType, from, to, t],
  );

  const q = useAuditQuery(filters);
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.data) ?? [], [q.data]);
  const grupos = useMemo(() => agruparPorDia(rows), [rows]);

  function handleExport() {
    const qs = new URLSearchParams();
    if (filters.action) qs.set("action", filters.action);
    if (filters.resource_type) qs.set("resource_type", filters.resource_type);
    if (filters.from) qs.set("from", filters.from);
    if (filters.to) qs.set("to", filters.to);
    window.location.href = `/api/v1/audit/export?${qs.toString()}`;
  }

  return (
    <div className="flex flex-col gap-4">
      <NoCabecalho>
        <Button variant="outline" className="max-md:w-11 max-md:px-0" onClick={handleExport}>
          <DownloadSimple aria-hidden /> <span className="max-md:sr-only">{t("Exportar CSV")}</span>
        </Button>
      </NoCabecalho>

      <div
        // Uma coluna no celular: lado a lado, "De" e "Até" tinham 173px e a
        // data com hora cortava na borda direita.
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4"
        role="group"
        aria-label={t("Filtros do histórico")}
      >
        <div className="space-y-1 sm:col-span-2 md:col-span-1">
          <label htmlFor="audit-acao" className="block text-xs text-muted-foreground">
            {t("Ação contém")}
          </label>
          <Input
            id="audit-acao"
            className="rounded-full"
            value={actionInput}
            onChange={(e) => setActionInput(e.target.value)}
            placeholder={t("ex.: negócio criado")}
            list="audit-acoes-conhecidas"
          />
          {/* Sugestões em frase; escolher uma põe o código no campo. */}
          <datalist id="audit-acoes-conhecidas">
            {Object.keys(FRASE_DA_ACAO).map((codigo) => (
              <option key={codigo} value={codigo} label={t(FRASE_DA_ACAO[codigo]!)} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1 sm:col-span-2 md:col-span-1">
          <label htmlFor="audit-recurso" className="block text-xs text-muted-foreground">
            {t("Tipo de recurso")}
          </label>
          <Input
            id="audit-recurso"
            className="rounded-full"
            value={resourceType}
            onChange={(e) => setResourceType(e.target.value)}
            placeholder={t("ex.: contato")}
            list="audit-recursos-conhecidos"
          />
          <datalist id="audit-recursos-conhecidos">
            {Object.keys(NOME_DO_RECURSO).map((codigo) => (
              <option key={codigo} value={codigo} label={t(NOME_DO_RECURSO[codigo]!)} />
            ))}
          </datalist>
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="audit-de" className="block text-xs text-muted-foreground">
            {t("De")}
          </label>
          <Input
            id="audit-de"
            className="min-w-0 rounded-full"
            type="datetime-local"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="audit-ate" className="block text-xs text-muted-foreground">
            {t("Até")}
          </label>
          <Input
            id="audit-ate"
            className="min-w-0 rounded-full"
            type="datetime-local"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </div>

      {q.isLoading ? (
        <ListaAgrupada carregando linhasNoEsqueleto={8} data-testid="historico-carregando" />
      ) : q.isError ? (
        <Card
          className="flex flex-col items-start gap-3 p-5"
          role="alert"
          data-testid="historico-erro"
        >
          <p className="text-sm text-destructive">{t("Não foi possível carregar o histórico.")}</p>
          <Button type="button" variant="outline" onClick={() => void q.refetch()}>
            {t("Tentar de novo")}
          </Button>
        </Card>
      ) : rows.length === 0 ? (
        <Card data-testid="historico-vazio">
          <EmptyState
            icon={ClockCounterClockwise}
            headline={t("Nenhum log no período.")}
            subcopy={t("Mude os filtros ou as datas para ver outras ações.")}
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4" data-testid="lista-do-historico">
          {grupos.map((grupo) => (
            <section key={grupo.chave} className="flex flex-col gap-2">
              <h3 className="px-1 text-[13px] font-semibold text-muted-foreground first-letter:uppercase">
                {diaLegivel(grupo.itens[0]!.created_at, tagDoIdioma)}
              </h3>
              <ListaAgrupada>
                {grupo.itens.map((r) => (
                  <LinhaDoHistorico key={r.id} r={r} />
                ))}
              </ListaAgrupada>
            </section>
          ))}
        </div>
      )}

      {q.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            onClick={() => q.fetchNextPage()}
            disabled={q.isFetchingNextPage}
          >
            {q.isFetchingNextPage ? t("Carregando…") : t("Carregar mais")}
          </Button>
        </div>
      )}
    </div>
  );
}
