/**
 * NAUTILUS: A CENTRAL DE AJUDA — as regras puras dos artigos.
 *
 * Um artigo publicado vale em dois lugares ao mesmo tempo: na página pública
 * `/ajuda/<slug da organização>`, para o cliente ler sozinho, e na base de
 * conhecimento da IA, pela fonte `central_de_ajuda`. Um texto só, escrito uma
 * vez, para as duas pontas.
 */
import { z } from "zod";

export const artigoSchema = z.object({
  titulo: z.string().trim().min(1).max(140),
  categoria: z.string().trim().min(1).max(60).optional().default("Geral"),
  corpo: z.string().max(20000).optional().default(""),
  publicado: z.boolean().optional().default(false),
});
export type EntradaDeArtigo = z.infer<typeof artigoSchema>;

export const artigoPatchSchema = artigoSchema.partial();

export interface Artigo {
  id: string;
  titulo: string;
  slug: string;
  categoria: string;
  corpo: string;
  publicado: boolean;
  publicado_em: string | null;
  updated_at: string;
}

/** "Como remarcar a consulta?" → "como-remarcar-a-consulta". */
export function slugDoTitulo(titulo: string): string {
  const base = titulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90)
    .replace(/-+$/g, "");
  return base || "artigo";
}

/** O slug livre: o do título, ou com -2, -3… se já houver outro igual. */
export function slugLivre(desejado: string, ocupados: Iterable<string>): string {
  const usados = new Set(ocupados);
  if (!usados.has(desejado)) return desejado;
  for (let n = 2; ; n++) {
    const candidato = `${desejado}-${n}`;
    if (!usados.has(candidato)) return candidato;
  }
}

/** Os artigos publicados por categoria, na ordem da página pública. */
export function porCategoria<T extends { categoria: string; titulo: string }>(artigos: T[]): Array<[string, T[]]> {
  const grupos = new Map<string, T[]>();
  for (const a of artigos) grupos.set(a.categoria, [...(grupos.get(a.categoria) ?? []), a]);
  return [...grupos.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(([c, lista]) => [c, [...lista].sort((x, y) => x.titulo.localeCompare(y.titulo, "pt-BR"))]);
}

/** O texto que a IA lê de um artigo: título e categoria antes do corpo. */
export function textoParaIa(a: { titulo: string; categoria: string; corpo: string }): string {
  return `Artigo da central de ajuda: ${a.titulo}\nCategoria: ${a.categoria}\n\n${a.corpo.trim()}`;
}
