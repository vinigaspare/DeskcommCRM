"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter as useNextRouter } from "next/navigation";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { ArrowRight, Signpost, Plus, Sparkle } from "@/lib/ui/icons";
import { usePermission } from "@/hooks/auth/AuthProvider";
import { useRouters, useCreateRouter, type RouterListItem } from "@/hooks/ai/useRouters";
import type { ChannelSessionLite } from "../agents/[id]/_components/AgentForm";
import { rotuloDoEstadoDoCanal } from "@/lib/channels/estado";
import { useT } from "@/hooks/i18n/useT";

interface Props {
  initialState: { routers: RouterListItem[] };
  channelSessions: ChannelSessionLite[];
}

function channelLabel(
  sessions: ChannelSessionLite[],
  id: string,
  t: (texto: string) => string = (texto) => texto,
): string {
  const s = sessions.find((c) => c.id === id);
  if (!s) return t("Número removido");
  return s.phone_number ? `${s.display_name} · ${s.phone_number}` : s.display_name;
}

export function RoutersClient({ initialState, channelSessions }: Props) {
  const t = useT();
  const { data } = useRouters(initialState);
  const routers = data?.routers ?? [];
  const canManagePerm = usePermission("ai.routers.manage");
  const [createOpen, setCreateOpen] = React.useState(false);

  return (
    <div className="flex flex-col gap-4">
      {/* O botão principal da tela mora no cabeçalho da casca. */}
      {canManagePerm && (
        <NoCabecalho>
          <Button
            onClick={() => setCreateOpen(true)}
            aria-label={t("Novo roteador")}
            className="max-md:w-11 max-md:px-0"
            data-testid="roteadores-novo"
          >
            <Plus weight="bold" aria-hidden />
            <span className="max-md:sr-only">{t("Novo roteador")}</span>
          </Button>
        </NoCabecalho>
      )}

      {routers.length === 0 ? (
        <Card>
          <EmptyState
            icon={Signpost}
            headline={t("Nenhum roteador ainda")}
            subcopy={t(
              "Um roteador entende o que o cliente quer e entrega a conversa para o agente certo. Crie um para o seu número e escolha quais agentes ele aciona.",
            )}
            // Secundário: "Novo roteador" é o principal do cabeçalho, com a
            // mesma ação (DESIGN.md, seção 6, regra 12).
            secondary={
              canManagePerm
                ? { label: t("Criar meu primeiro roteador"), onClick: () => setCreateOpen(true) }
                : undefined
            }
          />
        </Card>
      ) : (
        <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {routers.map((r) => (
            <li key={r.id}>
              <Link
                href={`/app/ai/routers/${r.id}`}
                className="block h-full rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <Card className="flex h-full flex-col gap-4 p-4 transition-shadow duration-fast ease-out hover:shadow-md sm:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="ds-titulo-de-cartao truncate" title={r.name}>
                        {r.name}
                      </h3>
                      <p className="truncate text-sm text-muted-foreground">
                        {channelLabel(channelSessions, r.channel_session_id, t)}
                      </p>
                    </div>
                    <Badge variant={r.is_active ? "success" : "neutral"} className="shrink-0 whitespace-nowrap">
                      {r.is_active ? t("ativo") : t("inativo")}
                    </Badge>
                  </div>
                  {/* O caminho da mensagem em três passos. O desenho completo, com
                      cada intenção e o agente dela, fica na tela do roteador. */}
                  <ol className="flex flex-wrap items-center gap-2 text-sm">
                    <li className="rounded-full bg-surface-elevated px-3 py-1.5 font-medium whitespace-nowrap">
                      {t("Mensagem chega")}
                    </li>
                    <li aria-hidden className="text-muted-foreground">
                      <ArrowRight className="size-4" />
                    </li>
                    <li className="flex items-center gap-1.5 rounded-full bg-surface-elevated px-3 py-1.5 font-medium whitespace-nowrap">
                      <Sparkle className="size-4 text-accent-500" aria-hidden />
                      {t("Entende o que o cliente quer")}
                    </li>
                    <li aria-hidden className="text-muted-foreground">
                      <ArrowRight className="size-4" />
                    </li>
                    <li className="rounded-full bg-accent-soft px-3 py-1.5 font-medium whitespace-nowrap text-accent-700">
                      {r.member_count === 0
                        ? t("Sem intenções configuradas")
                        : `${r.member_count} ${r.member_count === 1 ? t("intenção") : t("intenções")}`}
                    </li>
                  </ol>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <CreateRouterDialog
        key={createOpen ? "open" : "closed"}
        open={createOpen}
        onOpenChange={setCreateOpen}
        channelSessions={channelSessions}
      />
    </div>
  );
}

function CreateRouterDialog({
  open,
  onOpenChange,
  channelSessions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelSessions: ChannelSessionLite[];
}) {
  const t = useT();
  const nextRouter = useNextRouter();
  const create = useCreateRouter();
  const [name, setName] = React.useState("");
  const [channelSessionId, setChannelSessionId] = React.useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    create.mutate(
      { name, channel_session_id: channelSessionId },
      {
        onSuccess: (res) => {
          toast.success(t("Roteador criado — agora escolha as intenções."));
          onOpenChange(false);
          nextRouter.push(`/app/ai/routers/${res.id}`);
        },
        onError: showApiError,
      },
    );
  }

  const valid = name.trim().length > 0 && channelSessionId.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Novo roteador")}</DialogTitle>
          <DialogDescription>
            {t(
              "Escolha o número de WhatsApp que ele vai atender. Depois de criado, você define as intenções e para qual agente cada uma vai.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="router-name">{t("Nome")}</Label>
            <Input
              id="router-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("Ex.: Roteador de vendas")}
              maxLength={120}
              autoFocus
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="router-channel">{t("Número de WhatsApp")}</Label>
            <Select value={channelSessionId || undefined} onValueChange={setChannelSessionId}>
              <SelectTrigger id="router-channel">
                <SelectValue placeholder={t("Selecione um número")} />
              </SelectTrigger>
              <SelectContent>
                {channelSessions.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {/* Mesmo JSX do editor de agente, e o mesmo defeito: o
                        estado saía cru. Consertar só um lado deixaria o outro. */}
                    {s.display_name}
                    {s.phone_number ? ` · ${s.phone_number}` : ""} ·{" "}
                    {rotuloDoEstadoDoCanal(s.status, t)}
                  </SelectItem>
                ))}
                {channelSessions.length === 0 ? (
                  <SelectItem value="__none__" disabled>
                    {t("Nenhum número conectado")}
                  </SelectItem>
                ) : null}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {t("Só é possível ter um roteador ativo por número.")}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancelar")}
            </Button>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending ? t("Criando…") : t("Criar roteador")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
