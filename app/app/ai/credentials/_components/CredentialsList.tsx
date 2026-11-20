"use client";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Key, Plus } from "@/lib/ui/icons";
import {
  ehProvedorDeDecisao,
  ehProvedorSuportado,
  PROVEDOR_POR_ASSINATURA,
  PROVEDORES,
  PROVEDORES_COM_CHAVE,
  type ProvedorComChave,
} from "@/lib/ai/pontos/provedores";
import {
  credentialStatus,
  useCredentialsList,
  type CredentialRow,
} from "@/hooks/ai/useCredentials";
import { credencialEmUsoPeloJev } from "@/lib/ai/decisao/credencial";
import type { OrigemDoJev } from "@/lib/ai/decisao/origem";
import { avisoAoExcluirAChaveDoJev } from "@/lib/ai/decisao/textos";
import { useT } from "@/hooks/i18n/useT";
import { CredentialCard } from "./CredentialCard";
import { AddCredentialDialog } from "./AddCredentialDialog";

interface Props {
  initialData: CredentialRow[];
  canWrite: boolean;
  usageMap: Record<string, number>;
  /**
   * O Jev LIGADO: as tarefas dele e se há IA principal para medir sem ele
   * (`page.tsx`). Qual chave ele usa sai da lista viva, aqui — ver `doJev`.
   */
  jev?: { tarefas: readonly string[]; temIaPrincipal: boolean; origem?: OrigemDoJev } | null;
  /**
   * A instalação trouxe chave de IA no `.env` (a do provedor ou a do gateway)?
   * É o caso mais comum do kit, e essa chave não é linha desta lista.
   */
  instalacaoTemIa?: boolean;
}

// Rótulo e ordem saem das listas — provedor novo aparece na tela sem que
// alguém precise lembrar de acrescentá-lo em três lugares. A UNIÃO, porque a
// chave do Jev (que só decide) também mora aqui.
const PROVIDER_ORDER: ProvedorComChave[] = PROVEDORES_COM_CHAVE.map((p) => p.id);

// Os atalhos abrem o formulário já no provedor. Só quem conversa com o cliente
// e se cadastra colando chave: a conta do ChatGPT entra pelo login, e a chave
// do Jev é oferecida no cartão dele, em Modelos (e segue na lista do formulário).
const PROVEDORES_DOS_ATALHOS = PROVEDORES.filter((p) => p.id !== PROVEDOR_POR_ASSINATURA);

export function CredentialsList({
  initialData,
  canWrite,
  usageMap,
  jev = null,
  instalacaoTemIa = false,
}: Props) {
  const t = useT();
  const { data } = useCredentialsList({ initialData });
  const [addOpen, setAddOpen] = useState(false);
  const [provedorInicial, setProvedorInicial] = useState<ProvedorComChave>("anthropic");
  const idDosAtalhos = useId();

  const credentials = data ?? [];

  // Construído a partir da lista única: escrito à mão, o dia em que um
  // provedor novo entra é o dia em que as credenciais dele somem da tela sem
  // ninguém ver (aconteceu com a OpenRouter).
  const grouped: Partial<Record<ProvedorComChave, CredentialRow[]>> = Object.fromEntries(
    PROVEDORES_COM_CHAVE.map((p) => [p.id, [] as CredentialRow[]]),
  );
  for (const c of credentials) {
    grouped[c.provider]?.push(c);
  }

  // A chave que o Jev usa, pela mesma regra que a escolhe para a rede, sobre a
  // lista que a tela relê: trocar a chave tira a linha "Usada em" enquanto a
  // nova é testada (ela não sai para a rede) e a devolve quando passa.
  const doJev = jev ? credencialEmUsoPeloJev(credentials, jev.origem) : null;
  const avisoAoExcluirOJev =
    !doJev || !jev
      ? undefined
      : avisoAoExcluirAChaveDoJev({
          temOutraChave:
            credencialEmUsoPeloJev(
              credentials.filter((c) => c.id !== doJev.id),
              jev.origem,
            ) !== null,
          tarefas: jev.tarefas,
          temIaPrincipal: jev.temIaPrincipal,
        });

  // Só a chave do Jev não faz o atendimento funcionar: ele decide, não conversa.
  // Sem este aviso a tela sairia do estado vazio e pareceria pronta. Mas quem
  // atende com a chave que veio na instalação JÁ tem a IA principal: avisar ali
  // seria alarme falso sobre o que está funcionando.
  const soDecisao =
    !instalacaoTemIa &&
    credentials.some((c) => ehProvedorDeDecisao(c.provider)) &&
    // A chave de conversa RECUSADA não atende ninguém. A que ainda está em
    // teste conta: sem isso o aviso piscaria nos segundos depois de colar.
    !credentials.some(
      (c) => c.is_active && ehProvedorSuportado(c.provider) && credentialStatus(c) !== "invalid",
    );

  const abrir = (provedor: ProvedorComChave = "anthropic") => {
    setProvedorInicial(provedor);
    setAddOpen(true);
  };

  // O botão principal mora no cabeçalho da casca. No celular fica só o ícone,
  // ao lado do título; o nome acessível é o mesmo nos dois tamanhos.
  const botaoDoCabecalho = canWrite ? (
    <NoCabecalho>
      <Button
        onClick={() => abrir()}
        aria-label={t("Adicionar chave")}
        className="max-md:w-11 max-md:px-0"
      >
        <Plus weight="bold" aria-hidden />
        <span className="max-md:hidden">{t("Adicionar chave")}</span>
      </Button>
    </NoCabecalho>
  ) : null;

  // `key` no provedor: o formulário nasce já no provedor escolhido na fileira
  // de atalhos, sem guardar o estado de uma abertura anterior em outro.
  const gaveta = (
    <AddCredentialDialog
      key={provedorInicial}
      open={addOpen}
      onOpenChange={setAddOpen}
      providerInicial={provedorInicial}
    />
  );

  if (credentials.length === 0) {
    return (
      <>
        {botaoDoCabecalho}
        <Card>
          <EmptyState
            icon={Key}
            headline={t("Nenhuma chave cadastrada ainda")}
            subcopy={t(
              "Seus agentes só conseguem pensar depois que você cola aqui uma chave da Anthropic, da OpenAI ou do Google. A cobrança vai direto para a sua conta no provedor, e a chave fica guardada criptografada.",
            )}
            // Secundário: o principal da tela é o do cabeçalho, com a mesma
            // ação. Dois azuis iguais na mesma tela (DESIGN.md, seção 6, regra 12).
            secondary={
              canWrite ? { label: t("Adicionar chave"), onClick: () => abrir() } : undefined
            }
          />
        </Card>
        {gaveta}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {botaoDoCabecalho}
      {soDecisao && (
        <Card
          className="bg-warning-bg p-4 text-warning-fg shadow-none"
          data-testid="aviso-so-decisao"
        >
          <p className="text-sm">
            {t("O Jev não conversa com o cliente — falta a chave da sua IA principal.")}
          </p>
        </Card>
      )}
      {/* Uma grade só, na ordem da lista de provedores: o nome do provedor vai
          dentro do cartão quando o nome da chave não o diz. */}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {PROVIDER_ORDER.flatMap((p) =>
          // `?? []` porque a lista de provedores pode crescer sem que exista
          // credencial daquele provedor — o agrupamento só tem chave para quem
          // tem linha.
          (grouped[p] ?? []).map((row) => (
            <li key={row.id}>
              <CredentialCard
                credential={row}
                canWrite={canWrite}
                usageCount={usageMap[row.id] ?? 0}
                usadaEm={row.id === doJev?.id ? jev?.tarefas : undefined}
                avisoAoExcluir={row.id === doJev?.id ? avisoAoExcluirOJev : undefined}
              />
            </li>
          )),
        )}
      </ul>

      {canWrite && (
        <section
          aria-labelledby={idDosAtalhos}
          className="rounded-xl border border-dashed border-border-strong p-5"
          data-testid="atalhos-de-provedor"
        >
          <h3 id={idDosAtalhos} className="ds-titulo-de-cartao flex items-center gap-2">
            <Plus aria-hidden className="size-4" />
            {t("Adicionar chave")}
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {PROVEDORES_DOS_ATALHOS.map((p) => (
              <Button key={p.id} variant="secondary" size="sm" onClick={() => abrir(p.id)}>
                {p.rotulo}
              </Button>
            ))}
          </div>
        </section>
      )}

      {gaveta}
    </div>
  );
}
