/**
 * NAUTILUS: AS CHAMADAS À META PELO LOGIN DO INSTAGRAM — sem página do Facebook.
 *
 * Tudo o que o canal Instagram pede à Meta passa por aqui: trocar o código do
 * login por token, estender para 60 dias, renovar, ler a conta e o perfil de
 * quem escreveu, assinar a conta nos eventos e mandar mensagem. Nenhuma função
 * daqui toca o banco.
 *
 * Lições do Motor de DM (memória `reference_instagram_api_login_armadilhas`):
 * só o erro 190 quer dizer token morto; o 613 é limite de chamadas em
 * `subscribed_apps`, então o POST só sai quando o GET mostra que falta campo.
 */
import { graphVersion } from "@/lib/graph-version";

/** A versão vem do lugar único da instalação (`META_GRAPH_VERSION` ou o padrão). */
export const GRAPH_DO_INSTAGRAM = `https://graph.instagram.com/${graphVersion()}`;
const AUTORIZAR = "https://www.instagram.com/oauth/authorize";
const TROCAR_CODIGO = "https://api.instagram.com/oauth/access_token";

/** O que a conta precisa autorizar: ler o perfil, o Direct e os comentários. */
export const PERMISSOES_DO_INSTAGRAM = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
] as const;

/** Os eventos em que a conta é assinada para este app. */
export const CAMPOS_ASSINADOS = ["messages", "messaging_postbacks", "messaging_seen", "comments"] as const;

export class ErroDoInstagram extends Error {
  constructor(
    message: string,
    readonly codigo: number | null,
    readonly subcodigo: number | null,
    readonly status: number,
  ) {
    super(message);
    this.name = "ErroDoInstagram";
  }

  /** Token morto (vencido, revogado ou sessão derrubada). Só o 190 conta. */
  get tokenMorto(): boolean {
    return this.codigo === 190;
  }

  /** Fora da janela de 24 h: a Meta recusa mensagem livre a quem não escreveu. */
  get foraDaJanela(): boolean {
    return this.codigo === 10 && this.subcodigo === 2534022;
  }
}

async function lerResposta<T>(r: Response): Promise<T> {
  const corpo = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  const erro = corpo.error as { message?: string; code?: number; error_subcode?: number } | undefined;
  if (!r.ok || erro) {
    throw new ErroDoInstagram(
      erro?.message ?? `HTTP ${r.status}`,
      typeof erro?.code === "number" ? erro.code : null,
      typeof erro?.error_subcode === "number" ? erro.error_subcode : null,
      r.status,
    );
  }
  return corpo as T;
}

export function urlDeAutorizacao(appId: string, retorno: string, estado: string): string {
  const u = new URL(AUTORIZAR);
  u.searchParams.set("client_id", appId);
  u.searchParams.set("redirect_uri", retorno);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", PERMISSOES_DO_INSTAGRAM.join(","));
  u.searchParams.set("state", estado);
  u.searchParams.set("enable_fb_login", "0");
  u.searchParams.set("force_authentication", "1");
  return u.toString();
}

/** Código do login → token curto (1 h). */
export async function trocarCodigo(
  app: { appId: string; appSecret: string },
  retorno: string,
  codigo: string,
): Promise<{ token: string; contaId: string }> {
  const corpo = new URLSearchParams({
    client_id: app.appId,
    client_secret: app.appSecret,
    grant_type: "authorization_code",
    redirect_uri: retorno,
    code: codigo,
  });
  const r = await fetch(TROCAR_CODIGO, { method: "POST", body: corpo });
  const cru = await r.clone().text();
  const d = await lerResposta<{ access_token?: string; data?: { access_token: string }[] }>(r);
  const token = d.data?.[0]?.access_token ?? d.access_token;
  if (!token) throw new ErroDoInstagram("a Meta não devolveu o token", null, null, r.status);
  // `user_id` chega como número de 17 dígitos: `JSON.parse` arredondaria. Lido do texto cru.
  return { token, contaId: /"user_id"\s*:\s*"?(\d+)"?/.exec(cru)?.[1] ?? "" };
}

/** Token curto → token de 60 dias. */
export async function tokenDeLongaDuracao(
  appSecret: string,
  tokenCurto: string,
): Promise<{ token: string; expiraEm: Date }> {
  const u = new URL("https://graph.instagram.com/access_token");
  u.searchParams.set("grant_type", "ig_exchange_token");
  u.searchParams.set("client_secret", appSecret);
  u.searchParams.set("access_token", tokenCurto);
  const d = await lerResposta<{ access_token: string; expires_in?: number }>(await fetch(u));
  return { token: d.access_token, expiraEm: new Date(Date.now() + Number(d.expires_in ?? 0) * 1000) };
}

/** Mais 60 dias para um token ainda válido. Ver a trava em `renovacao.ts`. */
export async function renovarToken(token: string): Promise<{ token: string; expiraEm: Date }> {
  const u = new URL("https://graph.instagram.com/refresh_access_token");
  u.searchParams.set("grant_type", "ig_refresh_token");
  u.searchParams.set("access_token", token);
  const d = await lerResposta<{ access_token: string; expires_in?: number }>(await fetch(u));
  return { token: d.access_token, expiraEm: new Date(Date.now() + Number(d.expires_in ?? 0) * 1000) };
}

function comToken(token: string): RequestInit {
  return { headers: { Authorization: `Bearer ${token}` } };
}

export interface ContaDoInstagram {
  /** O id da conta profissional: o mesmo de `entry.id` no webhook. */
  id: string;
  usuario: string;
  nome: string | null;
  foto: string | null;
  tipo: string | null;
}

export async function lerConta(token: string): Promise<ContaDoInstagram> {
  const r = await fetch(`${GRAPH_DO_INSTAGRAM}/me?fields=user_id,username,name,profile_picture_url,account_type`, comToken(token));
  const cru = await r.clone().text();
  const d = await lerResposta<{
    user_id?: string | number;
    username?: string;
    name?: string;
    profile_picture_url?: string;
    account_type?: string;
  }>(r);
  // Mesmo cuidado com o id de 17 dígitos: do texto cru, nunca do número parseado.
  const id = /"user_id"\s*:\s*"?(\d+)"?/.exec(cru)?.[1];
  if (!id || !d.username) throw new ErroDoInstagram("a conta não respondeu em /me", null, null, 200);
  return {
    id,
    usuario: d.username,
    nome: d.name ?? null,
    foto: d.profile_picture_url ?? null,
    tipo: d.account_type ?? null,
  };
}

export interface PerfilDoContato {
  nome: string | null;
  usuario: string | null;
  foto: string | null;
}

/** Perfil de quem escreveu para a conta. Só funciona para quem já mandou mensagem. */
export async function lerPerfilDoContato(token: string, igsid: string): Promise<PerfilDoContato> {
  const d = await lerResposta<{ name?: string; username?: string; profile_pic?: string }>(
    await fetch(`${GRAPH_DO_INSTAGRAM}/${encodeURIComponent(igsid)}?fields=name,username,profile_pic`, comToken(token)),
  );
  return { nome: d.name ?? null, usuario: d.username ?? null, foto: d.profile_pic ?? null };
}

export async function camposAssinados(token: string): Promise<string[]> {
  const d = await lerResposta<{ data?: { subscribed_fields?: string[] }[] }>(
    await fetch(`${GRAPH_DO_INSTAGRAM}/me/subscribed_apps`, comToken(token)),
  );
  return d.data?.[0]?.subscribed_fields ?? [];
}

/** Assina a conta nos eventos. Só faz o POST quando falta campo (o 613 vem de POST repetido). */
export async function assinarConta(token: string): Promise<{ assinados: string[]; refeito: boolean }> {
  const atuais = await camposAssinados(token);
  if (CAMPOS_ASSINADOS.every((c) => atuais.includes(c))) return { assinados: atuais, refeito: false };
  await lerResposta(
    await fetch(`${GRAPH_DO_INSTAGRAM}/me/subscribed_apps?subscribed_fields=${CAMPOS_ASSINADOS.join(",")}`, {
      method: "POST",
      ...comToken(token),
    }),
  );
  return { assinados: [...CAMPOS_ASSINADOS], refeito: true };
}

export async function desassinarConta(token: string): Promise<void> {
  await lerResposta(await fetch(`${GRAPH_DO_INSTAGRAM}/me/subscribed_apps`, { method: "DELETE", ...comToken(token) }));
}

export type AnexoDeSaida = { tipo: "image" | "video" | "audio" | "file"; url: string };

/** Uma mensagem no Direct. Devolve o `mid`, que volta no eco do webhook. */
export async function enviarMensagem(
  token: string,
  igsid: string,
  conteudo: { texto: string } | { anexo: AnexoDeSaida },
): Promise<string> {
  const message =
    "texto" in conteudo
      ? { text: conteudo.texto }
      : { attachment: { type: conteudo.anexo.tipo, payload: { url: conteudo.anexo.url } } };
  const d = await lerResposta<{ message_id?: string }>(
    await fetch(`${GRAPH_DO_INSTAGRAM}/me/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: igsid }, message }),
    }),
  );
  if (!d.message_id) throw new ErroDoInstagram("a Meta não devolveu o id da mensagem", null, null, 200);
  return d.message_id;
}

/** Resposta PÚBLICA ao comentário (aparece embaixo dele, no post). */
export async function responderComentario(token: string, commentId: string, texto: string): Promise<string | null> {
  const u = new URL(`${GRAPH_DO_INSTAGRAM}/${encodeURIComponent(commentId)}/replies`);
  u.searchParams.set("message", texto);
  const d = await lerResposta<{ id?: string }>(await fetch(u, { method: "POST", ...comToken(token) }));
  return d.id ?? null;
}

/**
 * Resposta PRIVADA ao comentário: a DM que abre a conversa com quem comentou.
 * A Meta aceita uma por comentário, até 7 dias depois dele.
 */
export async function respostaPrivada(token: string, commentId: string, texto: string): Promise<string> {
  const d = await lerResposta<{ message_id?: string }>(
    await fetch(`${GRAPH_DO_INSTAGRAM}/me/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { comment_id: commentId }, message: { text: texto } }),
    }),
  );
  if (!d.message_id) throw new ErroDoInstagram("a Meta não devolveu o id da mensagem", null, null, 200);
  return d.message_id;
}

export interface PostDoInstagram {
  id: string;
  legenda: string | null;
  tipo: string | null;
  miniatura: string | null;
  link: string | null;
  publicadoEm: string | null;
}

/** Os posts e reels mais recentes da conta, para escolher no gatilho de comentário. */
export async function listarPosts(token: string, limite = 24): Promise<PostDoInstagram[]> {
  const u = new URL(`${GRAPH_DO_INSTAGRAM}/me/media`);
  u.searchParams.set("fields", "id,caption,media_type,media_product_type,thumbnail_url,media_url,permalink,timestamp");
  u.searchParams.set("limit", String(limite));
  // A Graph devolve o id da mídia como TEXTO ("id": "1789..."): não passa pelo
  // arredondamento de número que pega o user_id do login.
  const d = await lerResposta<{ data?: Record<string, unknown>[] }>(await fetch(u, comToken(token)));
  return (d.data ?? []).filter((p) => typeof p.id === "string").map((p) => ({
    id: p.id as string,
    legenda: typeof p.caption === "string" ? p.caption.slice(0, 200) : null,
    tipo: typeof p.media_product_type === "string" ? p.media_product_type : typeof p.media_type === "string" ? p.media_type : null,
    miniatura: typeof p.thumbnail_url === "string" ? p.thumbnail_url : typeof p.media_url === "string" && p.media_type !== "VIDEO" ? p.media_url : null,
    link: typeof p.permalink === "string" ? p.permalink : null,
    publicadoEm: typeof p.timestamp === "string" ? p.timestamp : null,
  }));
}

export type BotaoDeSaida = { tipo: "link"; titulo: string; url: string } | { tipo: "fluxo"; titulo: string; payload: string };

/**
 * Texto com até 3 botões (template "button"). `destino` é o id de quem
 * escreveu, ou o comentário (resposta privada). Botão "fluxo" vira postback: o
 * toque volta pelo webhook com o `payload`. Limites da Meta: título até 20,
 * texto até 640.
 */
export async function enviarComBotoes(
  token: string,
  destino: { id: string } | { comment_id: string },
  texto: string,
  botoes: readonly BotaoDeSaida[],
): Promise<string> {
  const buttons = botoes.slice(0, 3).map((b) =>
    b.tipo === "link"
      ? { type: "web_url", title: b.titulo.slice(0, 20), url: b.url }
      : { type: "postback", title: b.titulo.slice(0, 20), payload: b.payload },
  );
  const d = await lerResposta<{ message_id?: string }>(
    await fetch(`${GRAPH_DO_INSTAGRAM}/me/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: destino,
        message: { attachment: { type: "template", payload: { template_type: "button", text: texto.slice(0, 640), buttons } } },
      }),
    }),
  );
  if (!d.message_id) throw new ErroDoInstagram("a Meta não devolveu o id da mensagem", null, null, 200);
  return d.message_id;
}
