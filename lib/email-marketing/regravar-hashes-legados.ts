/**
 * Regrava no formato com chave o hash antigo da lista de descadastro de e-mail.
 *
 * O hash antigo é SHA-256 puro do e-mail, e um e-mail conhecido se confere contra
 * ele sem chave nenhuma. Não há como recalcular sem o endereço, então a passada só
 * alcança a linha para a qual um contato da mesma empresa tem o e-mail que dá
 * exatamente o hash gravado. Grava só se o hash ainda for o lido. A linha sem
 * contato com aquele e-mail fica como está e continua bloqueando, porque a consulta
 * lê os dois formatos.
 *
 * Roda no worker, uma vez por partida, junto da recifragem e pelo mesmo motivo de
 * esperar: a imagem anterior só procura o hash antigo, e a volta automática do kit
 * nas duas primeiras horas a deixaria sem enxergar o descadastro regravado.
 */
import type pg from "pg";

import { hashDoEmail, hashLegadoDoEmail, PREFIXO_DO_HASH_DO_EMAIL } from "./descadastro";

const LOTE = 200;

export interface ResultadoDaRegravacaoDeEmail {
  regravados: number;
  /** Nenhum contato da empresa tem o e-mail da linha (ou foi anonimizado). */
  semEmail: number;
  /** O mesmo e-mail já está na lista no formato novo, ou a linha mudou no meio. */
  naoGravados: number;
}

interface LinhaAntiga {
  id: string;
  organization_id: string;
  hash: string;
  email: string | null;
}

export async function regravarHashesLegadosDosDescadastros(
  pool: pg.Pool,
): Promise<ResultadoDaRegravacaoDeEmail> {
  const r: ResultadoDaRegravacaoDeEmail = { regravados: 0, semEmail: 0, naoGravados: 0 };
  const porEmpresa = new Map<string, number>();
  let depoisDe = "00000000-0000-0000-0000-000000000000";

  for (;;) {
    const { rows } = await pool.query<LinhaAntiga>(
      `select d.id::text as id, d.organization_id::text as organization_id, d.email_hash as hash,
              (select c.email_normalized from public.contacts c
                where c.organization_id = d.organization_id and not c.is_anonymized
                  and c.email_normalized is not null
                  and encode(sha256(convert_to(c.email_normalized, 'UTF8')), 'hex') = d.email_hash
                limit 1) as email
         from public.email_descadastros d
        where left(d.email_hash, $2) <> $3
          and d.id > $1::uuid
        order by d.id
        limit ${LOTE}`,
      [depoisDe, PREFIXO_DO_HASH_DO_EMAIL.length, PREFIXO_DO_HASH_DO_EMAIL],
    );
    if (rows.length === 0) break;

    for (const l of rows) {
      depoisDe = l.id;
      // A conferência é refeita aqui, com a normalização do código, e não só no banco.
      if (!l.email || hashLegadoDoEmail(l.email) !== l.hash) {
        r.semEmail += 1;
        continue;
      }
      try {
        const upd = await pool.query(
          `update public.email_descadastros
              set email_hash = $1
            where id = $2::uuid and email_hash = $3`,
          [hashDoEmail(l.organization_id, l.email), l.id, l.hash],
        );
        if (upd.rowCount === 1) {
          r.regravados += 1;
          porEmpresa.set(l.organization_id, (porEmpresa.get(l.organization_id) ?? 0) + 1);
        } else {
          r.naoGravados += 1;
        }
      } catch (erro) {
        // 23505: o mesmo e-mail já está na lista no formato novo. As duas linhas
        // bloqueiam o mesmo endereço; a antiga fica, porque apagar não é desta passada.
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
       values ($1::uuid, 'email.unsubscribe_hashes_rekeyed', 'email_descadastro', true, $2::jsonb)`,
      [organizacao, JSON.stringify({ linhas })],
    );
  }
  return r;
}
