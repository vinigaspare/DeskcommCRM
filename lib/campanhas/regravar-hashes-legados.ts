/**
 * Regrava no formato com chave o hash antigo da lista de exclusão das campanhas.
 *
 * O hash antigo é SHA-256 puro do telefone, e um telefone se desfaz numa busca
 * local. Não há como recalcular sem o número, então a passada só alcança a linha
 * que tem contato e cujo telefone (o principal ou um extra) dá exatamente o hash
 * gravado. Grava só se o hash ainda for o lido. A linha sem contato, a de contato
 * anonimizado e a que já tem o mesmo número no formato novo ficam como estão e
 * continuam vetando, porque a consulta lê os dois formatos.
 *
 * Roda no worker, uma vez por partida, junto da recifragem e pelo mesmo motivo de
 * esperar: a imagem anterior só procura o hash antigo, e a volta automática do kit
 * nas duas primeiras horas a deixaria sem enxergar o veto regravado.
 */
import type pg from "pg";

import { ehHashLegado, hashDoEndereco, hashLegadoDoEndereco, PREFIXO_DO_HASH } from "./exclusoes";

const LOTE = 200;

export interface ResultadoDaRegravacao {
  regravados: number;
  /** Linha sem telefone para conferir: sem contato, ou contato anonimizado. */
  semNumero: number;
  /** O telefone do contato não dá o hash gravado (o número cadastrado era outro). */
  naoConferem: number;
  /** O mesmo número já está na lista no formato novo, ou a linha mudou no meio. */
  naoGravados: number;
}

interface LinhaAntiga {
  id: string;
  organization_id: string;
  hash: string;
  telefones: string[] | null;
}

export async function regravarHashesLegadosDaListaDeExclusao(
  pool: pg.Pool,
): Promise<ResultadoDaRegravacao> {
  const r: ResultadoDaRegravacao = { regravados: 0, semNumero: 0, naoConferem: 0, naoGravados: 0 };
  const porEmpresa = new Map<string, number>();
  let depoisDe = "00000000-0000-0000-0000-000000000000";

  for (;;) {
    const { rows } = await pool.query<LinhaAntiga>(
      `select s.id::text as id, s.organization_id::text as organization_id, s.recipient_address_hash as hash,
              case when c.id is null then null
                   else array_remove(array[c.phone_number] || coalesce(
                          (select array_agg(p.phone_number) from public.contact_phones p
                            where p.organization_id = s.organization_id and p.contact_id = c.id), '{}'), null)
              end as telefones
         from public.campaign_suppressions s
         left join public.contacts c
           on c.id = s.contact_id and c.organization_id = s.organization_id and not c.is_anonymized
        where left(s.recipient_address_hash, $2) <> $3
          and s.id > $1::uuid
        order by s.id
        limit ${LOTE}`,
      [depoisDe, PREFIXO_DO_HASH.length, PREFIXO_DO_HASH],
    );
    if (rows.length === 0) break;

    for (const l of rows) {
      depoisDe = l.id;
      if (!ehHashLegado(l.hash)) continue;
      const telefones = (l.telefones ?? []).filter((t) => t && t.trim() !== "");
      if (telefones.length === 0) {
        r.semNumero += 1;
        continue;
      }
      const numero = telefones.find((t) => hashLegadoDoEndereco(t) === l.hash);
      if (!numero) {
        r.naoConferem += 1;
        continue;
      }
      try {
        const upd = await pool.query(
          `update public.campaign_suppressions
              set recipient_address_hash = $1
            where id = $2::uuid and recipient_address_hash = $3`,
          [hashDoEndereco(l.organization_id, numero), l.id, l.hash],
        );
        if (upd.rowCount === 1) {
          r.regravados += 1;
          porEmpresa.set(l.organization_id, (porEmpresa.get(l.organization_id) ?? 0) + 1);
        } else {
          r.naoGravados += 1;
        }
      } catch (erro) {
        // 23505: o mesmo número já está na lista no formato novo. As duas linhas
        // vetam o mesmo número; a antiga fica, porque apagar não é desta passada.
        if ((erro as { code?: string }).code === "23505") {
          r.naoGravados += 1;
          continue;
        }
        throw erro;
      }
    }
    if (rows.length < LOTE) break;
  }

  for (const [organizacao, linhas] of porEmpresa) {
    await pool.query(
      `insert into public.api_audit_log (organization_id, action, resource_type, bypassed_rls, metadata)
       values ($1::uuid, 'campaign.suppression_hashes_rekeyed', 'campaign_suppression', true, $2::jsonb)`,
      [organizacao, JSON.stringify({ linhas })],
    );
  }
  return r;
}
