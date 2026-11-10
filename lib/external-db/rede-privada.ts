/**
 * BANCO EXTERNO NA REDE PRIVADA: decisão de quem administra a INSTALAÇÃO.
 *
 * O banco externo é cadastrado pelo admin de uma EMPRESA. Numa instalação com
 * várias empresas, esse admin não é o dono do servidor, e um endereço da rede
 * privada (10/8, 172.16/12, 192.168/16) é a rede de quem paga a máquina, não a
 * dele. Por isso a rede privada fica BLOQUEADA por padrão para o banco externo,
 * e só quem administra a instalação a libera, em Administração › Recursos
 * opcionais. Com a chave ligada vale o comportamento de antes: um Postgres na
 * mesma rede local do servidor é caso real de self-host.
 *
 * Mesmo mecanismo dos módulos (`lib/instalacao/modulos.ts`): uma linha em
 * `platform_config`, só o valor `ligado` liga, e linha ausente, outro valor ou
 * banco que não respondeu = DESLIGADO (falha fechada).
 *
 * Duas coisas seguem bloqueadas com a chave ligada ou desligada, e quem decide
 * é `guardas.ts`: loopback (e o resto das faixas especiais) e a rede do próprio
 * Docker da instalação, onde moram os serviços do compose.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

/** A linha em `platform_config`. O nome segue a forma da CHECK da 0341. */
export const CHAVE_DA_REDE_PRIVADA_DO_BANCO_EXTERNO = "BANCO_EXTERNO_REDE_PRIVADA";

const LIGADO = "ligado";
const DESLIGADO = "desligado";

/** A rede privada está liberada para o banco externo? Nunca lança: erro = não. */
export async function redePrivadaLiberadaParaBancoExterno(
  db: SupabaseClient = createAdminClient(),
): Promise<boolean> {
  try {
    const { data, error } = await db
      .from("platform_config")
      .select("valor")
      .eq("chave", CHAVE_DA_REDE_PRIVADA_DO_BANCO_EXTERNO)
      .maybeSingle();
    if (error) {
      logger.warn("banco externo: leitura da chave de rede privada recusada; tratando como desligada", {
        codigo: error.code,
        detalhe: error.message,
      });
      return false;
    }
    return (data as { valor?: string | null } | null)?.valor === LIGADO;
  } catch (erro) {
    logger.warn("banco externo: leitura da chave de rede privada falhou; tratando como desligada", {
      detalhe: erro instanceof Error ? erro.message : String(erro),
    });
    return false;
  }
}

/** Grava a escolha de quem administra a instalação. `false` = o banco recusou. */
export async function gravarRedePrivadaDoBancoExterno(
  db: SupabaseClient,
  ligado: boolean,
  ator: string,
): Promise<boolean> {
  const { error } = await db.from("platform_config").upsert(
    {
      chave: CHAVE_DA_REDE_PRIVADA_DO_BANCO_EXTERNO,
      valor: ligado ? LIGADO : DESLIGADO,
      eh_segredo: false,
      semeado_do_env: false,
      updated_by: ator,
    },
    { onConflict: "chave" },
  );
  if (error) {
    logger.error("banco externo: não deu para gravar a chave de rede privada", {
      codigo: error.code,
      detalhe: error.message,
    });
    return false;
  }
  return true;
}
