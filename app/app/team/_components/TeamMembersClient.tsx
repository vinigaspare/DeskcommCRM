"use client";

import { MemberInterfaceDialog } from "@/components/team/MemberInterfaceDialog";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty/EmptyState";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";

import { useT } from "@/hooks/i18n/useT";
import { useTeamMembers, type TeamMember } from "@/hooks/team/useTeamMembers";
import { useChangeRole } from "@/hooks/team/useChangeRole";
import { useReactivateMember } from "@/hooks/team/useReactivateMember";
import { useRevokeMember } from "@/hooks/team/useRevokeMember";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ROLES, type Role } from "@/lib/schemas/team";
import { rotuloDoPapel } from "@/lib/auth/types";
import { DotsThree, Plus, UsersThree } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

interface Props {
  currentUserId: string;
  canManage: boolean;
  /**
   * O modo que a página já escolheu na fila de abas dela. Com ele o controle
   * "Pessoas | Permissões" daqui some: era o segundo seletor empilhado sob o da
   * casca (revisão visual de 18/11/2026). Sem ele, o controle continua.
   */
  modoFixo?: Modo;
}

/** O jeito de ver a equipe: cartões de pessoa (padrão) ou a tabela de permissões. */
type Modo = "pessoas" | "permissoes";

function nomeDe(m: TeamMember): string {
  return m.full_name ?? m.email ?? m.user_id.slice(0, 8);
}

/** O esqueleto ocupa a altura do que vai chegar: o controle e três cartões. */
function EsqueletoDaEquipe({ rotulo }: { rotulo: string }) {
  return (
    <div aria-busy className="flex flex-col gap-4" data-testid="equipe-carregando">
      <span className="sr-only">{rotulo}</span>
      <span className="ds-esqueleto block h-[52px] w-56 rounded-full lg:h-11" />
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className={CARTAO}>
            <span className="flex items-center gap-3">
              <span className="ds-esqueleto size-12 shrink-0 rounded-full" />
              <span className="flex-1 space-y-2">
                <span className="ds-esqueleto block h-4 w-2/5 rounded-full" />
                <span className="ds-esqueleto block h-3 w-3/5 rounded-full" />
              </span>
            </span>
            <span className="ds-esqueleto block h-11 w-full rounded-full lg:h-9" />
            <span className="ds-esqueleto block h-4 w-1/2 rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A caixa do cartão de pessoa, a mesma no esqueleto e no convite tracejado. */
const CARTAO = "flex min-h-[172px] flex-col gap-3 rounded-xl bg-surface p-4 shadow-sm sm:p-5";

export function TeamMembersClient({ currentUserId, canManage, modoFixo }: Props) {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const { data, isLoading, isError, refetch, isFetching } = useTeamMembers();
  const changeRole = useChangeRole();
  const revoke = useRevokeMember();
  const reativar = useReactivateMember();

  const [modoEscolhido, setModo] = useState<Modo>("pessoas");
  const modo = modoFixo ?? modoEscolhido;
  const [interfaceMember, setInterfaceMember] = useState<TeamMember | null>(null);
  const [revokeDialog, setRevokeDialog] = useState<TeamMember | null>(null);

  if (isLoading) {
    return <EsqueletoDaEquipe rotulo={t("Carregando…")} />;
  }
  if (isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-start gap-3 rounded-xl bg-surface p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="text-sm text-destructive">{t("Erro ao carregar membros.")}</p>
        <Button variant="outline" size="sm" carregando={isFetching} onClick={() => void refetch()}>
          {t("Tentar de novo")}
        </Button>
      </div>
    );
  }
  const members = data?.data ?? [];
  if (members.length === 0) {
    return (
      <div className="rounded-xl bg-surface shadow-sm" data-testid="equipe-vazia">
        <EmptyState
          icon={UsersThree}
          headline={t("Nenhum membro ativo.")}
          // Secundário: o principal da tela é o "Convidar" do cabeçalho (um por tela).
          secondary={
            canManage ? { label: t("Convidar membros"), href: "/app/team/invite" } : undefined
          }
        />
      </div>
    );
  }

  // As quatro peças abaixo aparecem nos dois modos. São funções que devolvem
  // JSX, e não componentes: o seletor de papel não pode remontar quando a lista
  // é pintada de novo (o estado otimista troca o papel com o menu ainda aberto).
  const papel = (m: TeamMember) =>
    canManage && m.user_id !== currentUserId ? (
      <Select
        value={m.role}
        onValueChange={(v) => changeRole.mutate({ userId: m.user_id, role: v as Role })}
      >
        <SelectTrigger
          className="w-[150px]"
          aria-label={`${t("Papel de")} ${m.full_name ?? m.email ?? m.user_id}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ROLES.map((r) => (
            <SelectItem key={r} value={r}>
              {t(rotuloDoPapel(r))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : (
      // Onde os outros cartões têm o seletor de 36px (44px no celular), o selo
      // ocupa a mesma altura: sem isto os selos de baixo desciam 10px nos
      // outros cartões e o próprio cartão ficava fora de linha (19/11/2026).
      <span className={cn("inline-flex items-center", canManage && "min-h-11 lg:min-h-9")}>
        <Badge variant="secondary" className="whitespace-nowrap">
          {t(rotuloDoPapel(m.role))}
        </Badge>
      </span>
    );

  const rotuloDaInterface = (m: TeamMember) =>
    m.interface_settings?.destinos
      ? t("Personalizada")
      : m.interface_settings?.preset === "simplificada"
        ? t("Simplificada")
        : t("Completa");

  const interfaceDe = (m: TeamMember) =>
    canManage ? (
      // O botão diz o que é: a interface da pessoa. Só "Completa" lia como um
      // segundo seletor sem nome ao lado do papel.
      <Button
        variant="outline"
        size="sm"
        aria-label={`${t("Interface de")} ${m.full_name ?? m.email ?? m.user_id}`}
        onClick={() => setInterfaceMember(m)}
      >
        <span className="font-normal text-muted-foreground">{t("Interface")}</span>
        {rotuloDaInterface(m)}
      </Button>
    ) : (
      <span className="text-sm">
        <span className="text-muted-foreground">{t("Interface")}</span>{" "}
        <span>{rotuloDaInterface(m)}</span>
      </span>
    );

  /*
    "Revogado" vem ANTES dos outros dois: quem foi revogado tem `accepted_at`
    preenchido (ele aceitou um dia), e sem esta ordem apareceria como "Aceito",
    dizendo o contrário do que é. Até 2026-09-10 a linha nem chegava aqui: a
    rota filtrava revogado fora e a pessoa simplesmente sumia da equipe.
  */
  const situacao = (m: TeamMember) =>
    m.revoked_at ? (
      <Badge variant="destructive" className="whitespace-nowrap">
        {t("Revogado")}
      </Badge>
    ) : m.accepted_at ? (
      // Estado bom em verde, como os selos da base E (o azul era fora da família).
      <Badge variant="success" className="whitespace-nowrap">
        {t("Aceito")}
      </Badge>
    ) : (
      <Badge variant="warning" className="whitespace-nowrap">
        {t("Pendente")}
      </Badge>
    );

  // Sem segundos, e sem traço solto quando a pessoa ainda não entrou.
  const ultimaAtividade = (m: TeamMember) =>
    m.last_sign_in_at
      ? new Date(m.last_sign_in_at).toLocaleString(tagDoIdioma, {
          dateStyle: "short",
          timeStyle: "short",
        })
      : t("ainda não entrou");

  const acoes = (m: TeamMember) =>
    m.user_id !== currentUserId ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("Ações")}>
            <DotsThree size={20} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/*
            Revogar e reativar são exclusivos: oferecer os dois na mesma linha
            convidaria ao clique errado. Sem o ramo de reativar, a única volta
            era emitir convite novo, caminho longo e cheio de beco, medido com
            uma pessoa de verdade presa nele em 2026-09-10.
          */}
          {m.revoked_at ? (
            <DropdownMenuItem
              disabled={reativar.isPending}
              onClick={() => void reativar.mutateAsync(m.user_id)}
            >
              {t("Devolver acesso")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => setRevokeDialog(m)}
            >
              {t("Revogar acesso")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : (
      <Badge variant="neutral" className="whitespace-nowrap">
        {t("Você")}
      </Badge>
    );

  return (
    <>
      {modoFixo ? null : (
        <ControleSegmentado<Modo>
          rotulo={t("Modo de ver a equipe")}
          className="self-start max-md:flex max-md:self-stretch max-md:[&>button]:flex-1 max-md:[&>button]:justify-center"
          valor={modo}
          onMudar={setModo}
          opcoes={[
            { id: "pessoas", rotulo: t("Pessoas") },
            { id: "permissoes", rotulo: t("Permissões") },
          ]}
        />
      )}

      {modo === "pessoas" ? (
        // Revisão visual de 18/11/2026: no computador o cartão é vertical e
        // centrado (foto grande, nome em negrito, selos embaixo), quatro por
        // linha no largo; no celular continua baixo, com a foto ao lado.
        <ul
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
          data-testid="equipe-em-cartoes"
        >
          {members.map((m) => (
            <li
              key={m.user_id}
              data-testid="cartao-da-pessoa"
              className={cn(CARTAO, "relative sm:items-center sm:text-center")}
            >
              <div className="flex min-w-0 items-center gap-3 self-stretch pr-12 sm:flex-col sm:gap-2 sm:px-8">
                <AvatarDoContato
                  nome={nomeDe(m)}
                  // 48px também no computador (eram 80px): o cartão tinha 280px de
                  // altura para quatro linhas curtas (revisão de 19/11/2026).
                  className="size-12 sm:[&>span]:text-base"
                />
                <div className="min-w-0 flex-1 sm:w-full">
                  <div className="truncate text-[15px] leading-snug font-bold">{nomeDe(m)}</div>
                  {m.email ? (
                    <div className="truncate text-[13px] leading-snug text-muted-foreground">
                      {m.email}
                    </div>
                  ) : null}
                  {/* A situação vai junto do nome, uma vez só (as specs leem o selo
                      pelo texto dentro do cartão). Na fila dos controles, no
                      celular, seletor de 150px + interface de 146px enchiam os
                      326px e o "Aceito" caía sozinho numa terceira linha
                      (revisão de 19/11/2026). */}
                  <div className="mt-1">{situacao(m)}</div>
                </div>
              </div>
              {canManage ? <div className="absolute top-2 right-2">{acoes(m)}</div> : null}
              <div className="flex flex-wrap items-center gap-2 sm:justify-center">
                {papel(m)}
                {interfaceDe(m)}
              </div>
              <p className="mt-auto text-[13px] text-muted-foreground">
                {t("Última atividade")}: {ultimaAtividade(m)}
              </p>
            </li>
          ))}
          {canManage ? (
            <li className="flex">
              <Link
                href="/app/team/invite"
                data-testid="cartao-convidar"
                className="flex min-h-20 flex-1 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-accent-200 p-4 text-[15px] font-semibold text-accent-700 transition-colors duration-fast hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:text-sm"
              >
                <Plus size={24} aria-hidden className="text-accent-500" />
                {t("Convidar pessoa")}
              </Link>
            </li>
          ) : null}
        </ul>
      ) : (
        <div
          className="overflow-hidden rounded-xl bg-surface shadow-sm"
          data-testid="equipe-em-tabela"
        >
          <Table className="max-md:block">
            <TableHeader className="max-md:hidden">
              <TableRow>
                <TableHead>{t("Membro")}</TableHead>
                <TableHead>{t("Papel")}</TableHead>
                <TableHead>{t("Interface")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead>{t("Última atividade")}</TableHead>
                {canManage ? <TableHead className="w-[80px]" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {members.map((m) => (
                <TableRow
                  key={m.user_id}
                  className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-2"
                >
                  <TableCell className="max-md:basis-full max-md:p-0 max-md:wrap-anywhere">
                    <div className="font-medium">{nomeDe(m)}</div>
                    {m.email ? (
                      <div className="text-xs text-muted-foreground">{m.email}</div>
                    ) : null}
                  </TableCell>
                  <TableCell className="max-md:p-0">{papel(m)}</TableCell>
                  <TableCell className="max-md:p-0">{interfaceDe(m)}</TableCell>
                  <TableCell className="max-md:p-0">{situacao(m)}</TableCell>
                  {/* No celular o cabeçalho some, e o rótulo vem do atributo. */}
                  <TableCell
                    data-rotulo={t("Última atividade")}
                    className="text-sm text-muted-foreground max-md:flex-auto max-md:p-0 max-md:text-xs max-md:before:mr-1 max-md:before:content-[attr(data-rotulo)]"
                  >
                    {ultimaAtividade(m)}
                  </TableCell>
                  {canManage ? (
                    <TableCell className="max-md:ml-auto max-md:p-0">{acoes(m)}</TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {interfaceMember && (
        <MemberInterfaceDialog
          key={interfaceMember.user_id}
          member={interfaceMember}
          onClose={() => setInterfaceMember(null)}
        />
      )}
      <Dialog open={!!revokeDialog} onOpenChange={(o) => !o && setRevokeDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Revogar acesso")}</DialogTitle>
            <DialogDescription>
              {revokeDialog?.email ?? revokeDialog?.user_id}{" "}
              {t("vai perder o acesso à empresa. Para desfazer, é só convidar de novo.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRevokeDialog(null)}>
              {t("Cancelar")}
            </Button>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={async () => {
                if (!revokeDialog) return;
                try {
                  await revoke.mutateAsync(revokeDialog.user_id);
                  toast.success(t("Acesso revogado."));
                  setRevokeDialog(null);
                } catch {
                  /* showApiError already triggered by the hook */
                }
              }}
            >
              {t("Revogar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
