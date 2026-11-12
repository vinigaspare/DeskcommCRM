import { z } from "zod";

/**
 * Remetente de uma mensagem de GRUPO (`messages.metadata.group_sender`): nome, telefone e
 * lid de um participante, que pode ou não ser contato do CRM.
 *
 * LGPD: `phone` e `lid` são a CHAVE com que a cascata acha o autor. Quando o participante
 * JÁ É contato do CRM, `fn_redigir_conversas_ao_anonimizar` e `lib/lgpd/export-collector.ts`
 * casam este campo com `contacts.phone_number` (grafias com e sem o nono dígito) ou
 * `contacts.wa_lid`, e redigem/exportam as mensagens de grupo dele. Mudar o formato de
 * `phone` (`+` e dígitos) ou de `lid` (só dígitos) quebra esse casamento em silêncio.
 *
 * O participante que NÃO é contato continua sem caminho: sem ficha não há titular por
 * quem buscar. Racional na spec (docs/superpowers/specs/2026-09-23-grupos-na-inbox-design.md,
 * "LGPD — mensagens de grupo").
 */
export const remetenteDeGrupoSchema = z.strictObject({
  name: z.string().min(1).max(200).nullable(),
  phone: z.string().regex(/^\+\d{8,15}$/).nullable(),
  lid: z.string().regex(/^\d{5,40}$/).nullable(),
});

export type RemetenteDeGrupo = z.infer<typeof remetenteDeGrupoSchema>;

/**
 * O que basta para ROTULAR quem falou: nome e telefone. `lid` fica de fora de
 * propósito — é identificador interno do WhatsApp, e o perfil que vai ao prompt
 * (`LeadContextMessage.sender`) não o carrega. Exigir o `lid` aqui estreitava o
 * parâmetro sem motivo e obrigava o chamador a inventar um valor que não existe
 * no contexto.
 *
 * O registro COMPLETO (com `lid`) continua aceito: quem tem o dado de produção
 * na mão passa como veio, sem recortar campo. Duas formas de chamar, um só
 * rótulo — as duas foram medidas.
 */
export type RemetenteRotulavel = Pick<RemetenteDeGrupo, "name" | "phone"> | RemetenteDeGrupo;

export function lerRemetenteDeGrupo(metadata: unknown): RemetenteDeGrupo | null {
  if (!metadata || typeof metadata !== "object") return null;
  const bruto = (metadata as Record<string, unknown>).group_sender;
  const r = remetenteDeGrupoSchema.safeParse(bruto);
  return r.success ? r.data : null;
}

export function rotuloDoRemetente(r: RemetenteRotulavel): string {
  if (r.name && r.phone) return `${r.name} · ${r.phone}`;
  return r.name ?? r.phone ?? "Participante";
}

/**
 * O rótulo que vai ao MODELO: só o nome, ou "Participante N" quando o
 * participante não tem nome. O telefone fica de fora de propósito: o modelo não
 * decide nada com o número de quem está no grupo, e levá-lo ao contexto expunha
 * o telefone de cada participante (contato do CRM ou não) ao provedor de IA e a
 * qualquer instrução que pedisse para repeti-lo.
 *
 * `ordem` é a ordem de aparição do participante no histórico do turno
 * (`numerarParticipantes`), e serve só para separar dois sem nome. A inbox e o
 * PDF continuam com `rotuloDoRemetente`, que mostra o telefone a quem opera.
 */
export function rotuloDoRemetenteParaModelo(
  r: { name: string | null },
  ordem?: number,
): string {
  if (r.name) return r.name;
  return ordem !== undefined ? `Participante ${ordem}` : "Participante";
}

/**
 * Numera os participantes pela ordem em que aparecem (1, 2, 3...). A chave é o
 * telefone, o lid ou o nome, nessa ordem, e não sai daqui: quem recebe só vê o
 * número. Devolve uma função que dá o número de cada remetente.
 */
export function numerarParticipantes(): (r: RemetenteRotulavel) => number {
  const ordem = new Map<string, number>();
  return (r) => {
    const lid = "lid" in r ? r.lid : null;
    const chave = r.phone ?? lid ?? (r.name ? `nome:${r.name}` : "sem-chave");
    const ja = ordem.get(chave);
    if (ja !== undefined) return ja;
    const n = ordem.size + 1;
    ordem.set(chave, n);
    return n;
  };
}
