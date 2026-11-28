/**
 * A QUEM VAI A CONVERSA QUE A IA PASSA PARA A EQUIPE.
 *
 * `performHumanHandoff` sempre deixou a conversa `pending` e sem dono: quem
 * pegava era quem abrisse a fila primeiro. Na editora (27/11/2026) isso repetia
 * o defeito que o Abil já tinha pagado ("Catarina G respeita a dona do card"):
 * a SDR que puxou o card não recebia a conversa, e o rodízio a dava a outra.
 *
 * A regra, ligada por `organizations.settings.routing.passagem_da_ia`:
 *
 *   1. Conversa que já tem dono fica com ele. Nunca rouba.
 *   2. `dono_do_card`: o negócio ABERTO mais recente do contato tem dono que é
 *      membro ativo (agent+)? A conversa vai para ele, direto — é dele o
 *      cliente, e a disponibilidade do rodízio não decide de quem é o card.
 *   2b. `usuario_dos_casos`: sem dono no card, a passagem que nasceu da
 *      CONVERSA (não a do horário da equipe nem a do card movido pela equipe)
 *      vai para essa pessoa — a "Catarina C" do Abil, que dava tudo à Eduarda.
 *   3. `setor_id`: sem dono no card, a conversa ganha o setor e pede o rodízio.
 *      Quem distribui é o worker de sempre (`lib/routing/worker.ts`), que já
 *      filtra os elegíveis pelo setor e dá o card sem dono a quem receber.
 *
 * Desligado (o padrão), nada muda. Falha aqui NÃO desfaz a passagem: ela já
 * aconteceu (`force_human`), e a conversa sem dono continua na fila — o mesmo
 * desfecho de antes desta regra. O erro vira log.
 */
import type pg from "pg";

import { routingConfigSchema } from "@/lib/schemas/routing";

import type { Logger } from "../obs/logger";

export type DesfechoDaAtribuicao =
  "desligada" | "ja_tem_dono" | "dono_do_card" | "usuario_dos_casos" | "setor" | "sem_destino" | "erro";

export interface RegraDaPassagem {
  donoDoCard: boolean;
  setorId: string | null;
  usuarioDosCasos: string | null;
}

/**
 * Motivos em que a conversa NÃO vai para quem cuida dos casos: a equipe chegou
 * (horário) ou a equipe já mexeu no card. Nesses, vale o dono do card ou o setor.
 */
export const MOTIVOS_QUE_VAO_PARA_A_EQUIPE: ReadonlySet<string> = new Set(['horario_da_equipe', 'critical_stage']);

/** Lê a regra do jsonb da organização. Nunca lança: shape torto = desligada. */
export function lerRegraDaPassagem(settings: unknown): RegraDaPassagem {
  const routing = (settings as { routing?: unknown } | null | undefined)?.routing;
  const lido = routingConfigSchema.shape.passagem_da_ia.safeParse(
    (routing as { passagem_da_ia?: unknown } | null | undefined)?.passagem_da_ia ?? undefined,
  );
  if (!lido.success) return { donoDoCard: false, setorId: null, usuarioDosCasos: null };
  return {
    donoDoCard: lido.data.dono_do_card,
    setorId: lido.data.setor_id,
    usuarioDosCasos: lido.data.usuario_dos_casos,
  };
}

export async function atribuirNaPassagem(
  db: pg.Pool,
  ids: { tenantId: string; leadId: string; conversationId: string },
  log: Logger,
  motivo: string | null = null,
): Promise<DesfechoDaAtribuicao> {
  try {
    const org = await db.query<{ settings: unknown }>(
      `select settings from organizations where id = $1`,
      [ids.tenantId],
    );
    const regra = lerRegraDaPassagem(org.rows[0]?.settings);
    if (!regra.donoDoCard && regra.setorId === null) return "desligada";

    const conversa = await db.query<{ assigned_to_user_id: string | null }>(
      `select assigned_to_user_id from conversations where organization_id = $1 and id = $2`,
      [ids.tenantId, ids.conversationId],
    );
    if (conversa.rows.length === 0) return "sem_destino";
    if (conversa.rows[0]?.assigned_to_user_id) return "ja_tem_dono";

    if (regra.donoDoCard) {
      const card = await db.query<{ owner_user_id: string }>(
        `select l.owner_user_id
           from crm_leads l
           join user_organizations uo
             on uo.organization_id = l.organization_id
            and uo.user_id = l.owner_user_id
            and uo.revoked_at is null
            and uo.role in ('agent','manager','admin')
          where l.organization_id = $1
            and l.contact_id = $2
            and l.status = 'open'
            and l.owner_user_id is not null
          order by l.updated_at desc
          limit 1`,
        [ids.tenantId, ids.leadId],
      );
      const dono = card.rows[0]?.owner_user_id;
      if (dono) {
        // `p_enforce_expected` com esperado nulo: só atribui se a conversa
        // continua sem dono — uma pessoa que assumiu no meio tempo vence.
        await db.query(
          `select 1 from public.fn_conversation_assign($1, $2, $3, 'handoff', null, true)`,
          [ids.tenantId, ids.conversationId, dono],
        );
        return "dono_do_card";
      }
    }

    // Sem dono no card: a passagem pela CONVERSA vai para quem cuida dos casos.
    if (regra.usuarioDosCasos !== null && !MOTIVOS_QUE_VAO_PARA_A_EQUIPE.has(motivo ?? '')) {
      const membro = await db.query(
        `select 1 from user_organizations
          where organization_id = $1 and user_id = $2 and revoked_at is null
            and role in ('agent','manager','admin')`,
        [ids.tenantId, regra.usuarioDosCasos],
      );
      if ((membro.rowCount ?? 0) > 0) {
        await db.query(`select 1 from public.fn_conversation_assign($1, $2, $3, 'handoff', null, true)`, [
          ids.tenantId,
          ids.conversationId,
          regra.usuarioDosCasos,
        ]);
        return 'usuario_dos_casos';
      }
    }

    if (regra.setorId !== null) {
      const setor = await db.query(
        `update conversations
            set sector_id = $3
          where organization_id = $1 and id = $2 and assigned_to_user_id is null
            and exists (select 1 from attendant_sectors s where s.organization_id = $1 and s.id = $3)
          returning id`,
        [ids.tenantId, ids.conversationId, regra.setorId],
      );
      if (setor.rowCount === 0) return "sem_destino";
      await db.query(`select public.fn_request_channel_routing($1, $2)`, [
        ids.tenantId,
        ids.conversationId,
      ]);
      return "setor";
    }
    return "sem_destino";
  } catch (err) {
    log.warn("atribuição na passagem falhou — a conversa segue na fila sem dono", {
      error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
    });
    return "erro";
  }
}
