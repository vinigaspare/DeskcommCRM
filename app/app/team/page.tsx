import type { Metadata } from "next";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { ROLE_RANK } from "@/lib/auth/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BotaoConvidar } from "./_components/BotaoConvidar";
import { TeamMembersClient } from "./_components/TeamMembersClient";
import { TeamInvitesClient } from "./_components/TeamInvitesClient";
import { AttendantsClient } from "./_components/AttendantsClient";
import { SectorsClient } from "./_components/SectorsClient";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Equipe" };

/**
 * As abas são endereçáveis, e isso não é conveniência.
 *
 * O editor de jornada — "meus horários de atendimento" — mora na aba
 * "Atendimento", atrás de um botão só de ícone. Quem abre a Agenda numa
 * instalação nova encontra o aviso "você ainda não publicou seus horários", e
 * antes deste parâmetro esse aviso não tinha para onde apontar: mandar o usuário
 * para `/app/team` o deixaria na aba de Membros, procurando.
 *
 * `aba` em português porque é o que aparece na barra de endereço de quem usa o
 * produto; os valores internos das abas seguem os do componente.
 */
const ABAS: Record<string, string> = { membros: "members", permissoes: "permissions", atendimento: "attendants" };

export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string }>;
}) {
  const { aba } = await searchParams;
  const user = await requireAuth();
  // Setores são módulo opcional da instalação (doc 213): desligado, a aba, o
  // endereço `?aba=setores` e a coluna da aba Atendimento somem juntos.
  const setoresLigado = await moduloLigado(createAdminClient(), "setores");
  const abas = setoresLigado ? { ...ABAS, setores: "sectors" } : ABAS;
  // Valor desconhecido cai na aba padrão em vez de deixar as duas fechadas —
  // link velho ou digitado errado não pode devolver uma tela sem conteúdo.
  const abaInicial = abas[aba ?? ""] ?? "members";
  // `t` local em vez do hook: esta página é componente de SERVIDOR, e lá o
  // idioma vem resolvido em `user.idioma` (a cadeia pessoa → organização →
  // padrão vive em `lib/auth/server.ts`).
  const t = (texto: string) => traduzir(texto, user.idioma);
  const activeOrg = await resolveActiveOrg(user);
  const isAdmin = !!activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin;
  const isManager = !!activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;

  return (
    // Base E: o nome da tela é da casca, e a coluna não tem respiro de fora. O
    // título antigo fica para leitor de tela (specs procuram por ele).
    <div className="flex w-full flex-col gap-4">
      <h2 className="sr-only">{t("Equipe")}</h2>
      {isAdmin ? <BotaoConvidar /> : null}

      {/* Um seletor só abaixo da casca (revisão visual de 18/11/2026): os modos
          Pessoas e Permissões, que eram um segundo controle dentro de Membros,
          viraram abas desta fila. */}
      <Tabs defaultValue={abaInicial} className="flex flex-1 flex-col">
        <TabsList className="self-start max-md:self-stretch max-md:justify-start">
          <TabsTrigger value="members">{t("Pessoas")}</TabsTrigger>
          <TabsTrigger value="permissions">{t("Permissões")}</TabsTrigger>
          <TabsTrigger value="attendants">{t("Atendimento")}</TabsTrigger>
          {setoresLigado ? (
            <TabsTrigger value="sectors">{t("Setores")}</TabsTrigger>
          ) : null}
        </TabsList>
        <TabsContent value="members" className="mt-4 flex flex-col gap-4">
          <TeamMembersClient currentUserId={user.id} canManage={isAdmin} modoFixo="pessoas" />
          {/*
            Convites pendentes vivem AQUI, na mesma aba de quem já entrou —
            antes só apareciam numa lista efêmera dentro do modal "Convidar
            membros", que sumia ao fechar. Manager+ vê; só admin reenvia/revoga
            (as rotas são admin-only). Ver `docs/testing/user-journey-map.md`.
          */}
          {isManager ? <TeamInvitesClient canManage={isAdmin} /> : null}
        </TabsContent>
        <TabsContent value="permissions" className="mt-4 flex flex-col gap-4">
          <TeamMembersClient currentUserId={user.id} canManage={isAdmin} modoFixo="permissoes" />
        </TabsContent>
        <TabsContent value="attendants" className="mt-4">
          {isManager ? (
            <AttendantsClient
              canManage={isManager}
              organizationTimezone={fusoUtilizavel(activeOrg?.timezone)}
              setoresLigado={setoresLigado}
            />
          ) : (
            <p className="rounded-xl bg-surface p-4 text-sm text-muted-foreground shadow-sm">
              {/*
                A recusa DIZ O QUE FAZER, e isso passou a importar porque a Agenda
                agora manda gente para cá: o aviso "você ainda não publicou seus
                horários" aponta para esta aba. Quem atende sem ser gerente chega
                aqui pelo link e, antes, só lia a regra — um beco novo, criado pelo
                próprio conserto do beco anterior.

                O buraco de VERDADE continua aberto e está escrito de propósito: a
                rota `PATCH /api/v1/attendants/availability/[user_id]` autoriza a
                pessoa a mudar a PRÓPRIA jornada (`isSelf`), e não há tela para
                isso. Enquanto não houver, pedir a um gerente é o caminho real.
              */}
              {t(
                "Só gerentes e administradores editam os horários de atendimento da equipe. Para publicar os seus, peça a um gerente que abra esta aba e use o botão “Editar horário” ao lado do seu nome.",
              )}
            </p>
          )}
        </TabsContent>
        {setoresLigado ? (
          <TabsContent value="sectors" className="mt-4">
            {/* Qualquer membro lê os setores; só manager+ cadastra
                (as rotas de escrita exigem manager). */}
            <SectorsClient canManage={isManager} />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
