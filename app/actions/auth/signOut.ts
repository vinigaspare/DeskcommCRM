"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ipDoCliente } from "@/lib/http/ip-do-cliente";
import { createClient } from "@/lib/supabase/server";
import {
  invalidarSessao,
  invalidarUsuario,
  sessaoDosCookies,
  type SessaoDosCookies,
} from "@/lib/auth/cache-curto";
import { audit } from "@/lib/audit";
import { encerrarPushDeTodosOsAparelhos } from "@/lib/notifications/encerrar-push-de-todos-os-aparelhos";

export async function signOut(): Promise<void> {
  await encerrarSessaoDoNavegador();
  redirect("/login");
}

/**
 * O "Sair" da tela de confirmação de link (`/login/continuar`). Com o navegador
 * já conectado, o link de acesso não troca de conta: a pessoa sai e volta para
 * a MESMA tela, com o mesmo link, que agora tem o botão "Continuar". O destino é
 * montado aqui, sempre `/login/continuar`; do formulário só vêm os dois campos
 * do link, como parâmetros.
 */
export async function sairParaAbrirOLink(formulario: FormData): Promise<void> {
  await encerrarSessaoDoNavegador();
  const campo = (nome: string) => {
    const valor = formulario.get(nome);
    return typeof valor === "string" && valor.length > 0 && valor.length <= 512 ? valor : null;
  };
  const tokenHash = campo("token_hash");
  const type = campo("type");
  if (!tokenHash || !type) redirect("/login");
  redirect(`/login/continuar?${new URLSearchParams({ type, token_hash: tokenHash }).toString()}`);
}

/**
 * O "Sair" da tela de convite quando a pessoa está logada com OUTRO e-mail. O
 * botão antigo postava em `/api/auth/signout`, que não existe (404) e deixava a
 * pessoa logada. Encerra a sessão e volta para o MESMO convite, para entrar ou
 * criar conta com o e-mail certo. O token só volta para a URL se tiver a forma
 * do token assinado (`<corpo>.<assinatura>` em base64url).
 */
export async function sairParaAceitarConvite(formulario: FormData): Promise<void> {
  await encerrarSessaoDoNavegador();
  const token = formulario.get("token");
  if (typeof token === "string" && token.length <= 4096 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    redirect(`/team/accept-invite/${token}`);
  }
  redirect("/login");
}

async function encerrarSessaoDoNavegador(): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const hdrs = await headers();
  const requestId = hdrs.get("x-request-id");

  // `signOut()` sem `scope` é `global` no auth-js: desconecta TODOS os
  // aparelhos da pessoa. Os avisos acompanham a sessão — senão um aparelho já
  // deslogado segue recebendo push da empresa.
  if (user) await encerrarPushDeTodosOsAparelhos(user.id, requestId);

  let sessao: SessaoDosCookies | null = null;
  try {
    sessao = sessaoDosCookies((await cookies()).getAll());
  } catch {
    // Fora de escopo de requisição não há cookie para esquecer; a saída acontece
    // e o cache da pessoa cai pelo `invalidarUsuario` abaixo.
  }
  await supabase.auth.signOut();

  // #3696: saída é revogação. O token pode continuar no cookie de outra aba, e
  // o cache curto não pode devolver esta sessão depois do signOut.
  if (user) invalidarUsuario(user.id);
  if (sessao) invalidarSessao(sessao.chave);

  // Clear active_org cookie too.
  const store = await cookies();
  store.delete("active_org");

  if (user) {
    await audit({
      action: "auth.logout",
      actorUserId: user.id,
      requestId,
      ip: ipDoCliente(hdrs),
      userAgent: hdrs.get("user-agent") ?? null,
      metadata: { scope: "global" },
    });
  }
}
