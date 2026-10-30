/**
 * NAUTILUS: A FOTO DA PESSOA DA EQUIPE — onde mora e como a tela chega nela.
 *
 * O arquivo sobe para `team-photos` (migration 9908), bucket PRIVADO como o do
 * catálogo: o único público do produto continua sendo o dos logos. O perfil
 * guarda o CAMINHO (`avatar_path` no metadata da pessoa), nunca a URL, e a tela
 * pede a foto a `/api/v1/equipe/pessoas/<id>/foto`, que confere se quem pede é
 * da mesma empresa. É isso que faz a Beta não ver a foto de ninguém da Alfa.
 *
 * O `avatar_url` antigo (link colado no perfil) continua valendo para quem não
 * subiu foto: é a camada de baixo.
 */

export const BUCKET_DAS_FOTOS_DA_EQUIPE = "team-photos";

/** 2 MB: o mesmo `file_size_limit` do bucket na 9908. */
export const TAMANHO_MAXIMO_DA_FOTO_DA_EQUIPE = 2 * 1024 * 1024;

const FORMA_DO_ARQUIVO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/**
 * O caminho é DESTA pessoa, na forma que a rota gera?
 *
 * ⚠️ Quem lê confere, não só quem grava. O metadata é gravável pela própria
 * pessoa direto no Auth; sem esta conferência, um caminho alheio colado ali
 * faria a rota servir (ou apagar) a foto de outra pessoa.
 */
export function fotoPertenceAPessoa(caminho: unknown, userId: string): caminho is string {
  if (typeof caminho !== "string") return false;
  const prefixo = `${userId.toLowerCase()}/`;
  return caminho.startsWith(prefixo) && FORMA_DO_ARQUIVO.test(caminho.slice(prefixo.length));
}

export function mimeDaFotoDaEquipe(caminho: string): "image/png" | "image/jpeg" {
  return caminho.endsWith(".png") ? "image/png" : "image/jpeg";
}

/**
 * O endereço que a tela usa. O `v` é o nome do arquivo: foto nova, endereço
 * novo, e o navegador não fica preso na antiga.
 */
export function enderecoDaFoto(userId: string, caminho: string): string {
  const arquivo = caminho.slice(caminho.lastIndexOf("/") + 1).replace(/\.(jpg|png)$/, "");
  return `/api/v1/equipe/pessoas/${userId}/foto?v=${arquivo}`;
}

/** A foto da pessoa para a tela: a que subiu, senão o link do perfil, senão nada. */
export function fotoDoPerfil(userId: string, meta: Record<string, unknown> | null | undefined): string | null {
  if (fotoPertenceAPessoa(meta?.avatar_path, userId)) return enderecoDaFoto(userId, meta.avatar_path as string);
  const url = meta?.avatar_url;
  return typeof url === "string" && url.trim() ? url : null;
}

/** As iniciais de quem não tem foto: "Ana Souza" → "AS", sem nome → "?". */
export function iniciaisDe(nome: string | null | undefined): string {
  const partes = (nome ?? "").trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  const primeira = partes[0]!.charAt(0);
  const ultima = partes.length > 1 ? partes[partes.length - 1]!.charAt(0) : "";
  return (primeira + ultima).toUpperCase();
}
