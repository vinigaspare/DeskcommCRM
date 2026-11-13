/**
 * AS RECUSAS PELO NÚMERO, para as rotas que discam um telefone.
 *
 * O discador manual (`POST /api/v1/calls`) recebe o número no corpo, e a tela
 * principal manda SÓ o número. Perguntar a recusa ao contato do corpo não
 * basta: sem contato no corpo nada era conferido, e com um contato no corpo
 * nada amarrava o número a ele. Aqui a pergunta é feita ao NÚMERO:
 *
 *   - toda ficha viva que tem esse número (pelas grafias do nono dígito, e
 *     como telefone extra) responde pelas recusas dela: pessoal, bloqueio
 *     ("Pare" no WhatsApp) e recusa de ligação;
 *   - a lista de exclusão da empresa vale pelo número, tenha ele ficha ou não.
 *
 * Número que nenhuma ficha tem e que não está na lista continua discando: o
 * discador por número existe para isso.
 *
 * A ficha se lê com o cliente da SESSÃO (a RLS de `contacts` vale); a lista de
 * exclusão, com o de serviço, porque o hash do telefone é só do servidor
 * (grant por coluna em `campaign_suppressions`). Quem chama passa a
 * organização resolvida da sessão, nunca do corpo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { hashesPossiveisDoEndereco } from "@/lib/campanhas/exclusoes";
import { escolherContatoCanonico } from "@/lib/channels/contato-por-telefone";
import { phoneLookupVariants } from "@/lib/channels/phone-variants";
import { MENSAGEM_DE_NAO_LIGAR, recusouLigacao } from "@/lib/voice/ligacao-ia/pode-ligar";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;

export interface FichaDoNumero {
  id: string;
  phone_number: string | null;
  is_blocked: boolean | null;
  is_personal: boolean | null;
  consent: unknown;
}

export interface RecusaDoNumero {
  codigo: string;
  mensagem: string;
  status: number;
}

const COLUNAS = "id, phone_number, is_blocked, is_personal, consent";

/**
 * As grafias a procurar. Além das do nono dígito, o número digitado no formato
 * nacional (DDD + número, sem o 55) também é procurado como brasileiro: é
 * assim que um atendente digita, e é assim que a ficha ficaria de fora.
 */
export function grafiasDoNumero(bruto: string): string[] {
  const digitos = bruto.replace(/\D/g, "");
  const grafias = phoneLookupVariants(bruto);
  if ((digitos.length === 10 || digitos.length === 11) && !digitos.startsWith("55")) {
    grafias.push(...phoneLookupVariants(`55${digitos}`));
  }
  return [...new Set(grafias)];
}

/**
 * Todas as fichas vivas com este número: como principal (qualquer grafia) e
 * como extra. Erro de leitura devolve `null`, e quem chama não disca no escuro.
 */
export async function fichasDoNumero(
  db: Db,
  orgId: string,
  bruto: string,
): Promise<FichaDoNumero[] | null> {
  const grafias = grafiasDoNumero(bruto);
  if (grafias.length === 0) return [];
  const [principais, extras] = await Promise.all([
    db
      .from("contacts")
      .select(COLUNAS)
      .eq("organization_id", orgId)
      .in("phone_number", grafias)
      .is("is_merged_into", null)
      .limit(10),
    db
      .from("contact_phones")
      .select("contact_id")
      .eq("organization_id", orgId)
      .in("phone_number", grafias),
  ]);
  if (principais.error || extras.error) return null;
  const fichas = new Map<string, FichaDoNumero>();
  for (const f of (principais.data ?? []) as FichaDoNumero[]) fichas.set(f.id, f);
  const faltam = [
    ...new Set(
      ((extras.data ?? []) as Array<{ contact_id: string }>)
        .map((e) => e.contact_id)
        .filter((id) => !fichas.has(id)),
    ),
  ];
  if (faltam.length > 0) {
    const { data, error } = await db
      .from("contacts")
      .select(COLUNAS)
      .eq("organization_id", orgId)
      .in("id", faltam)
      .is("is_merged_into", null);
    if (error) return null;
    for (const f of (data ?? []) as FichaDoNumero[]) fichas.set(f.id, f);
  }
  return [...fichas.values()];
}

/** A ficha que o histórico da ligação deve apontar: a da grafia canônica, ou a dona do extra. */
export function fichaPrincipal(
  fichas: readonly FichaDoNumero[],
  bruto: string,
): FichaDoNumero | null {
  if (fichas.length === 0) return null;
  const pelaGrafia = fichas.filter(
    (f) => f.phone_number !== null && grafiasDoNumero(bruto).includes(f.phone_number),
  );
  return escolherContatoCanonico(pelaGrafia.length > 0 ? pelaGrafia : fichas, bruto);
}

/** A primeira recusa que alguma das fichas do número tem, na ordem da regra da ligação. */
export function recusaDasFichas(fichas: readonly FichaDoNumero[]): RecusaDoNumero | null {
  if (fichas.some((f) => f.is_personal === true)) {
    return { codigo: "forbidden", mensagem: "Contato marcado como pessoal.", status: 403 };
  }
  if (fichas.some((f) => f.is_blocked === true)) {
    return {
      codigo: "ligacao_recusada",
      mensagem: MENSAGEM_DE_NAO_LIGAR.contato_bloqueado,
      status: 422,
    };
  }
  if (fichas.some((f) => recusouLigacao(f.consent))) {
    return {
      codigo: "ligacao_recusada",
      mensagem: MENSAGEM_DE_NAO_LIGAR.recusou_ligacao,
      status: 422,
    };
  }
  return null;
}

/**
 * O número está na lista de exclusão da empresa? Procura o hash atual e o
 * antigo de cada grafia. `null` quando a leitura falhou.
 */
export async function numeroNaListaDeExclusao(
  admin: Db,
  orgId: string,
  bruto: string,
): Promise<boolean | null> {
  const grafias = grafiasDoNumero(bruto);
  if (grafias.length === 0) return false;
  const hashes = [...new Set(grafias.flatMap((g) => hashesPossiveisDoEndereco(orgId, g)))];
  const { count, error } = await admin
    .from("campaign_suppressions")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .in("recipient_address_hash", hashes);
  if (error) return null;
  return (count ?? 0) > 0;
}

export const RECUSA_NUMERO_EXCLUIDO: RecusaDoNumero = {
  codigo: "ligacao_recusada",
  mensagem: MENSAGEM_DE_NAO_LIGAR.numero_excluido,
  status: 422,
};
