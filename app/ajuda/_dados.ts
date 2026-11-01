/**
 * NAUTILUS: A LEITURA DA CENTRAL DE AJUDA PÚBLICA.
 *
 * Quem lê é o VISITANTE, sem sessão: a organização vem do endereço
 * (`/ajuda/<slug>`) e só sai o que está publicado. Empresa parada (suspensa,
 * redigida, arquivada) não tem central no ar.
 */
import { normalizarIdioma, type Idioma } from "@/lib/i18n/idiomas";
import { ehOperante } from "@/lib/organizacao/operante";
import { createAdminClient } from "@/lib/supabase/admin";
import { interfaceNovaLigada } from "@/lib/nautilus/interface-nova";

export interface EmpresaDaCentral {
  id: string;
  slug: string;
  nome: string;
  idioma: Idioma;
  /** Nautilus: a empresa ligou a interface nova; a página pública acompanha. */
  interfaceNova: boolean;
}

export interface ArtigoPublico {
  titulo: string;
  slug: string;
  categoria: string;
  corpo: string;
  publicado_em: string | null;
}

export async function empresaDaCentral(slug: string): Promise<EmpresaDaCentral | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const { data } = await createAdminClient()
    .from("organizations")
    .select("id, slug, display_name, legal_name, status, locale, settings")
    .eq("slug", slug)
    .maybeSingle();
  const o = data as {
    id: string;
    slug: string;
    display_name: string | null;
    legal_name: string | null;
    status: string | null;
    locale: string | null;
    settings: unknown;
  } | null;
  if (!o || !ehOperante(o.status)) return null;
  // O nome que a EMPRESA usa na página: o de exibição, senão a razão social.
  const nome = [o.display_name, o.legal_name].find((v) => v && v.trim()) ?? o.slug;
  return { id: o.id, slug: o.slug, nome, idioma: normalizarIdioma(o.locale), interfaceNova: interfaceNovaLigada(o.settings) };
}

export async function artigosPublicados(organizationId: string): Promise<ArtigoPublico[]> {
  const { data } = await createAdminClient()
    .from("help_articles")
    .select("titulo, slug, categoria, corpo, publicado_em")
    .eq("organization_id", organizationId)
    .eq("publicado", true)
    .order("titulo", { ascending: true });
  return (data ?? []) as ArtigoPublico[];
}
