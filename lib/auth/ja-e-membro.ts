/**
 * A pessoa já tem vínculo ativo com alguma empresa? É o que separa "entrar" de
 * "se cadastrar" quando o link do e-mail é de entrada (`magiclink`): quem já é
 * membro não está pedindo empresa nova, e a trava do cadastro "só por convite"
 * (`app/auth/confirm/route.ts`) não é para ela.
 *
 * Cliente de serviço: roda antes de haver organização ativa na sessão. Erro de
 * leitura responde "não": a trava do cadastro continua valendo, que é o lado
 * seguro.
 */
import { createAdminClient } from "@/lib/supabase/admin";

export async function jaEMembro(userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("user_organizations")
    .select("id")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .limit(1);
  return !error && (data ?? []).length > 0;
}
