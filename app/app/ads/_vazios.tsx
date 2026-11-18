"use client";

/**
 * Os estados vazios das telas de Anúncios (base E).
 *
 * Moram num arquivo de cliente porque o `EmptyState` recebe o ícone como
 * componente, e página de servidor não pode passar função para componente de
 * cliente. As páginas mandam só o caso (texto simples) e este arquivo escolhe a
 * frase e a ação, que são as mesmas de antes do desenho novo.
 */
import { EmptyState } from "@/components/empty/EmptyState";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { ChartLineUp, Megaphone, Plugs } from "@/lib/ui/icons";

/** Conta de anúncios ainda não conectada. Só quem pode conectar vê o botão. */
export function SemContaDeAnuncios({
  plataforma,
  podeConectar,
}: {
  plataforma: "meta" | "google";
  podeConectar: boolean;
}) {
  const t = useT();
  if (plataforma === "meta") {
    return (
      <Card>
        {podeConectar ? (
          <EmptyState
            icon={Plugs}
            headline="Nenhuma conta de anúncios conectada."
            subcopy="Conecte um token de acesso com permissão de leitura de anúncios para ver as campanhas aqui."
            primary={{ label: t("Conectar conta de anúncios"), href: "/app/settings/meta-ads" }}
          />
        ) : (
          <EmptyState
            icon={Plugs}
            headline="Nenhuma conta de anúncios conectada."
            subcopy="Peça a quem administra a organização para conectar a conta de anúncios em Configurações."
          />
        )}
      </Card>
    );
  }
  return (
    <Card>
      {podeConectar ? (
        <EmptyState
          icon={Plugs}
          headline="Nenhuma conta do Google Ads conectada."
          subcopy="Conecte o Google e informe o Customer ID em Configurações › Conversões. A mesma autorização serve para ler as campanhas e para mandar as conversões."
          primary={{ label: t("Conectar o Google"), href: "/app/settings/conversoes" }}
        />
      ) : (
        <EmptyState
          icon={Plugs}
          headline="Nenhuma conta do Google Ads conectada."
          subcopy="Peça a quem administra a organização para conectar o Google em Configurações › Conversões."
        />
      )}
    </Card>
  );
}

/** A conta está conectada, mas não veio campanha no período. */
export function SemCampanhaNoPeriodo({ plataforma }: { plataforma: "meta" | "google" }) {
  return (
    <Card>
      {plataforma === "meta" ? (
        <EmptyState
          icon={Megaphone}
          headline="Nenhuma campanha neste período."
          subcopy="Ou a conta ainda não tem campanhas, ou elas foram criadas depois da data escolhida. Escolha um período maior."
        />
      ) : (
        <EmptyState
          icon={Megaphone}
          headline="Nenhuma campanha neste período."
          subcopy="Ou a conta ainda não tem campanhas, ou elas não veicularam nas datas escolhidas. Escolha um período maior."
        />
      )}
    </Card>
  );
}

/** O relatório por campanha veio sem nenhuma linha. */
export function SemResultadoNoPeriodo() {
  return (
    <Card>
      <EmptyState
        icon={ChartLineUp}
        headline="Nenhum negócio novo, agendamento, venda ou custo no período."
        subcopy="Escolha um período maior ou veja por origem."
      />
    </Card>
  );
}
