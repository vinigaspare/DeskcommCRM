"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useState } from "react";
import { toast } from "sonner";

import {
  useApiTokens,
  useCreateApiToken,
  useRevokeApiToken,
  type CreatedApiToken,
} from "@/hooks/team/useApiTokens";
import { copyToClipboard } from "@/lib/clipboard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/hooks/i18n/useT";
import { EmptyState } from "@/components/empty/EmptyState";
import { BotaoDoCabecalho, NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { CaretRight, Key, Plus } from "@/lib/ui/icons";

/**
 * `mcp:read`/`mcp:write` faltavam nesta lista, e sem eles NENHUMA ferramenta
 * MCP funciona: toda chamada volta "Token missing required scope 'mcp:read'"
 * (lib/mcp/types.ts exige um dos dois em cada tool). Como esta tela é o único
 * lugar que emite token, o "CRM operável por agentes de IA via MCP" ficava
 * inalcançável — a API sempre aceitou os escopos; só o catálogo daqui os
 * escondia.
 */
const SCOPES: { id: string; label: string }[] = [
  { id: "mcp:read", label: "Agentes de IA podem LER o CRM (MCP)" },
  { id: "mcp:write", label: "Agentes de IA podem AGIR no CRM (MCP)" },
  // Sem isto o token nasce como 'agent' e as ferramentas de nível gerente
  // (criar lead, atribuir conversa) respondem "Role 'agent' insufficient".
  // O papel viaja junto dos escopos (ver lib/mcp/auth.ts) e também não
  // aparecia em lugar nenhum da interface.
  { id: "role:manager", label: "Tratar o token como gerente (necessário p/ criar e atribuir)" },
  // #2052: as portas de configuração cobram `tokenRole: "admin"` no token
  // (`lib/api/auth-dual.ts`), e o papel do token SAI DESTES escopos
  // (`lib/mcp/auth.ts`, `scopesRole` — sem nada aqui o padrão é `agent`).
  // Sem esta linha o escopo existia na rota e ninguém conseguia concedê-lo:
  // todo Bearer de configuração fechava em 403 `forbidden_role`.
  {
    id: "role:admin",
    label:
      "Tratar o token como administrador: as permissões marcadas agem com poder de administrador (junto de AGIR no CRM, cria agentes de IA e rascunhos e configura, busca e pausa a prospecção)",
  },
  // #2052 / PR #2194: configurar o agente é escopo PRÓPRIO, nunca `mcp:*`. Um
  // token já emitido não ganha este poder na atualização: só quem cria um token
  // novo marcando esta caixa. O rótulo diz o poder inteiro de propósito.
  {
    id: "config:read",
    label:
      "Ler a configuração do agente de IA e dos roteadores de IA (exige papel de administrador)",
  },
  {
    id: "config:write",
    label:
      "Editar, testar, PUBLICAR, PAUSAR, DESLIGAR e ARQUIVAR o agente de IA que atende seus clientes, e criar, editar, testar e APAGAR os roteadores de IA que escolhem qual agente responde (exige papel de administrador)",
  },
  { id: "contacts:read", label: "Ler contatos" },
  { id: "contacts:write", label: "Criar e editar contatos" },
  { id: "leads:read", label: "Ler leads" },
  { id: "leads:write", label: "Criar e editar leads" },
  { id: "messages:read", label: "Ler mensagens" },
  { id: "messages:write", label: "Enviar mensagens" },
  // #1613: sem esta linha o escopo existia na rota e ninguém conseguia concedê-lo.
  { id: "messages:on_behalf", label: "Integração pode enviar em nome de um atendente" },
  { id: "audit:read", label: "Ler o log de auditoria" },
];

export function ApiTokensClient() {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const { data, isLoading, isError, refetch } = useApiTokens();
  const create = useCreateApiToken();
  const revoke = useRevokeApiToken();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>([]);
  const [expiresInDays, setExpiresInDays] = useState<string>("");
  const [created, setCreated] = useState<CreatedApiToken | null>(null);

  const tokens = data?.data ?? [];

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scopes.length === 0) {
      toast.error(t("Selecione ao menos um escopo."));
      return;
    }
    try {
      const res = await create.mutateAsync({
        name,
        scopes,
        expires_in_days: expiresInDays ? Number(expiresInDays) : undefined,
      });
      setCreated(res.data);
      setName("");
      setScopes([]);
      setExpiresInDays("");
      setCreateOpen(false);
    } catch {
      /* noop */
    }
  };

  const toggleScope = (s: string) => {
    setScopes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const ativos = tokens.filter((tok) => !tok.revoked_at);
  const revogados = tokens.filter((tok) => tok.revoked_at);
  const vencimento = (iso: string | null) =>
    iso ? `${t("Vence")} ${new Date(iso).toLocaleDateString(tagDoIdioma)}` : t("Sem validade");

  /** Nome, prefixo, escopos e validade de um token. O segredo nunca passa por aqui. */
  const linha = (tok: (typeof tokens)[number]) => (
    <li
      key={tok.id}
      data-token={tok.id}
      className="flex flex-col gap-2 border-b border-border py-3.5 last:border-b-0 lg:grid lg:grid-cols-[minmax(0,1.1fr)_7rem_minmax(0,2fr)_auto_auto] lg:items-center lg:gap-4"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 truncate text-[15px] font-semibold text-foreground lg:text-sm">
          {tok.name}
        </span>
        {tok.tipo === "uso" || tok.tipo === "implantacao" ? (
          <Badge variant="neutral" className="whitespace-nowrap">
            {tok.tipo === "uso" ? t("MCP de uso") : t("MCP de implantação")}
          </Badge>
        ) : null}
      </div>
      <code className="text-[13px] text-muted-foreground">{tok.prefix}…</code>
      <div className="flex min-w-0 flex-wrap gap-1">
        {tok.scopes.map((s) => (
          <Badge key={s} variant="secondary" className="text-xs whitespace-nowrap">
            {s}
          </Badge>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {tok.revoked_at ? <Badge variant="destructive">{t("Revogado")}</Badge> : null}
        <Badge variant="neutral" className="whitespace-nowrap">
          {vencimento(tok.expires_at)}
        </Badge>
      </div>
      {!tok.revoked_at ? (
        <Button
          variant="ghost"
          size="sm"
          className="max-lg:self-start"
          disabled={revoke.isPending}
          aria-label={`${t("Revogar")}: ${tok.name}`}
          onClick={async () => {
            await revoke.mutateAsync(tok.id);
            toast.success(t("Token revogado."));
          }}
        >
          {t("Revogar")}
        </Button>
      ) : (
        <span aria-hidden className="max-lg:hidden" />
      )}
    </li>
  );

  return (
    <>
      <NoCabecalho>
        <BotaoDoCabecalho
          icone={Plus}
          rotulo={t("Criar token")}
          onClick={() => setCreateOpen(true)}
        />
      </NoCabecalho>

      {isLoading ? (
        <EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "lista", linhas: 4 }]} />
      ) : isError ? (
        <Card role="alert" className="flex flex-col items-start gap-3 p-5">
          <p className="text-[15px] text-foreground lg:text-sm">
            {t("Não foi possível carregar os tokens.")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            {t("Tentar de novo")}
          </Button>
        </Card>
      ) : tokens.length === 0 ? (
        // Um principal por tela (revisão visual de 18/11/2026): o "Criar token" azul
        // é o do cabeçalho; aqui a mesma ação aparece como secundária. `text-balance`
        // evita a última palavra sozinha na linha.
        <Card className="[&_p]:text-balance">
          <EmptyState
            icon={Key}
            headline="Nenhum token criado ainda."
            subcopy="Crie um token para outro sistema conversar com o seu CRM."
            secondary={{ label: t("Criar token"), onClick: () => setCreateOpen(true) }}
          />
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <h3 className="ds-titulo-de-cartao">{t("Tokens ativos")}</h3>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {ativos.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("Nenhum token ativo.")}</p>
            ) : (
              <ul data-tokens="ativos">{ativos.map(linha)}</ul>
            )}
            {revogados.length > 0 ? (
              <details className="group rounded-lg bg-surface-elevated" data-tokens="revogados">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 text-[15px] font-semibold text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:text-sm [&::-webkit-details-marker]:hidden">
                  {revogados.length === 1
                    ? t("1 token revogado")
                    : `${revogados.length} ${t("tokens revogados")}`}
                  <CaretRight
                    size={16}
                    aria-hidden
                    className="shrink-0 transition-transform duration-fast group-open:rotate-90"
                  />
                </summary>
                <ul className="px-4 pb-1">{revogados.map(linha)}</ul>
              </details>
            ) : null}
          </CardContent>
        </Card>
      )}

      <p className="text-[13px] leading-snug text-muted-foreground">
        {t("O token aparece uma vez só, na criação.")}
      </p>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Criar novo token")}</DialogTitle>
            <DialogDescription>{t("O plaintext será mostrado apenas uma vez.")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={onCreate} className="space-y-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="t-name">{t("Nome")}</Label>
              <Input
                id="t-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("Worker de import")}
                minLength={2}
                maxLength={100}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>{t("Escopos")}</Label>
              <div className="flex flex-wrap gap-2">
                {SCOPES.map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    onClick={() => toggleScope(s.id)}
                    title={t(s.label)}
                    aria-label={`${s.id} — ${t(s.label)}`}
                    className={`rounded-md border px-2 py-1 text-xs ${
                      scopes.includes(s.id) ? "border-primary bg-primary/10" : "border-border"
                    }`}
                  >
                    {s.id}
                    <span className="ml-1 text-muted-foreground">· {t(s.label)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="t-exp">{t("Expira em (dias) — opcional")}</Label>
              <Input
                id="t-exp"
                type="number"
                min={1}
                max={365}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                placeholder="365"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                {t("Cancelar")}
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {t("Criar")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!created} onOpenChange={(o) => !o && setCreated(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Token criado")}</DialogTitle>
            <DialogDescription>
              {t("Copie e guarde agora — não conseguiremos exibir novamente.")}
            </DialogDescription>
          </DialogHeader>
          {created ? (
            <div className="space-y-3">
              <code className="block rounded-md border bg-muted p-3 text-sm break-all">
                {created.plaintext}
              </code>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void copyToClipboard(created.plaintext).then((ok) => {
                    if (ok) toast.success(t("Token copiado."));
                    else toast.error(t("Não foi possível copiar — selecione o token acima."));
                  });
                }}
              >
                {t("Copiar para clipboard")}
              </Button>
              <p className="text-xs text-muted-foreground">{created._warning}</p>
            </div>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setCreated(null)}>{t("Fechar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
