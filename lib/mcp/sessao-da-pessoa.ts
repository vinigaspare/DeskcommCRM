/**
 * NAUTILUS 6.7: O MCP DE QUEM USA RODA COMO A PESSOA.
 *
 * O token de uso é preso a uma pessoa (`api_tokens.user_id`). Para as
 * ferramentas dele respeitarem as permissões dela exatamente como a tela, o
 * cliente do banco precisa SER ela: com a sessão dela, a RLS de cada tabela
 * decide o que ela alcança (o atendente vê só o que é dele, quem não pode
 * mexer no funil não mexe), sem uma segunda regra no servidor que pudesse
 * divergir da do banco.
 *
 * Como a sessão nasce sem senha e sem e-mail: a chave de serviço gera o link
 * de acesso da pessoa (`generateLink`, que não envia nada) e o próprio
 * Supabase troca o código por uma sessão (`verifyOtp`). É o mesmo caminho do
 * link mágico, só que dentro do servidor. A sessão fica guardada em memória
 * pelo tempo de vida dela, e só se pede outra quando ela está para vencer.
 *
 * ⚠️ A sessão é de nível `aal1`. Quem tem a verificação em duas etapas ligada
 * tem o fator provado na tela; pelo MCP, o que exige prova de fator recusa,
 * como recusaria uma sessão sem a prova. Só a leitura e a escrita comuns seguem,
 * porque a pessoa provou o fator ao emitir o token: a sessão fica registrada em
 * `sessoes_de_token_de_uso`, e é isso que a policy `mfa_provada` aceita (9927).
 */
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchDoServidor } from "@/lib/supabase/fetch-do-servidor";
import { urlDoSupabaseNoServidor } from "@/lib/supabase/url-do-servidor";

interface SessaoGuardada {
  accessToken: string;
  /** Instante em ms em que a sessão vence. */
  venceEm: number;
}

/** Renova um minuto antes de vencer, para nenhuma chamada sair com a sessão morta. */
const FOLGA_MS = 60_000;
const sessoes = new Map<string, SessaoGuardada>();

function clienteComAnon(cabecalhos: Record<string, string> = {}): SupabaseClient {
  return createSupabaseClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: fetchDoServidor(
        urlDoSupabaseNoServidor(env.SUPABASE_SERVER_URL, env.NEXT_PUBLIC_SUPABASE_URL),
        env.NEXT_PUBLIC_SUPABASE_URL,
      ),
      headers: { "X-Client-Info": "crm/mcp-de-uso", ...cabecalhos },
    },
  });
}

export class SessaoDaPessoaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessaoDaPessoaError";
  }
}

async function novaSessao(userId: string): Promise<SessaoGuardada> {
  const admin = createAdminClient();
  const { data: u, error: eU } = await admin.auth.admin.getUserById(userId);
  const email = u?.user?.email;
  if (eU || !email) throw new SessaoDaPessoaError("A pessoa dona deste token não foi encontrada.");
  const { data: link, error: eLink } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const hash = link?.properties?.hashed_token;
  if (eLink || !hash) throw new SessaoDaPessoaError("Não consegui abrir a sessão da pessoa agora.");
  const { data: s, error: eS } = await clienteComAnon().auth.verifyOtp({ token_hash: hash, type: "magiclink" });
  const sessao = s?.session;
  if (eS || !sessao || sessao.user?.id !== userId) {
    throw new SessaoDaPessoaError("Não consegui abrir a sessão da pessoa agora.");
  }
  const venceEm = (sessao.expires_at ?? 0) * 1000;
  await registrarSessao(userId, sessao.access_token, venceEm);
  return { accessToken: sessao.access_token, venceEm };
}

function idDaSessao(accessToken: string): string | null {
  const corpo = accessToken.split(".")[1];
  if (!corpo) return null;
  const claims = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as { session_id?: string };
  return claims.session_id ?? null;
}

async function registrarSessao(userId: string, accessToken: string, venceEm: number): Promise<void> {
  const sessionId = idDaSessao(accessToken);
  if (!sessionId) throw new SessaoDaPessoaError("Não consegui abrir a sessão da pessoa agora.");
  const admin = createAdminClient();
  const agora = new Date().toISOString();
  await admin.from("sessoes_de_token_de_uso").delete().eq("user_id", userId).lt("expires_at", agora);
  const { error } = await admin.from("sessoes_de_token_de_uso").insert({
    session_id: sessionId,
    user_id: userId,
    expires_at: new Date(venceEm).toISOString(),
  });
  if (error) throw new SessaoDaPessoaError("Não consegui abrir a sessão da pessoa agora.");
}

/**
 * O cliente do banco com a sessão da pessoa. A RLS vale como na tela.
 * `agora` só existe para o teste.
 */
export async function clienteDaPessoa(userId: string, agora: number = Date.now()): Promise<SupabaseClient> {
  let s = sessoes.get(userId);
  if (!s || s.venceEm - FOLGA_MS <= agora) {
    s = await novaSessao(userId);
    sessoes.set(userId, s);
  }
  return clienteComAnon({ Authorization: `Bearer ${s.accessToken}` });
}

/** Esquece a sessão guardada (a pessoa saiu da empresa, o token foi revogado). */
export function esquecerSessao(userId: string): void {
  sessoes.delete(userId);
}
