/**
 * /ajuda/[org]/[slug] — um artigo publicado da central de ajuda (Nautilus).
 * O texto sai como foi escrito, com as quebras de linha; o mesmo texto é o que
 * a IA lê pela fonte "Central de ajuda".
 */
import type { Metadata } from "next";
import { MarcadorDaInterfaceNova } from "@/components/nautilus/MarcadorDaInterfaceNova";
import Link from "next/link";
import { notFound } from "next/navigation";

import { traduzir } from "@/lib/i18n/dicionario";

import { artigosPublicados, empresaDaCentral } from "../../_dados";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ org: string; slug: string }>;
}

async function carregar(params: Props["params"]) {
  const { org, slug } = await params;
  const empresa = await empresaDaCentral(org);
  if (!empresa) return null;
  const artigo = (await artigosPublicados(empresa.id)).find((a) => a.slug === slug);
  return artigo ? { empresa, artigo } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const achado = await carregar(params);
  return { title: achado ? `${achado.artigo.titulo} · ${achado.empresa.nome}` : "Central de ajuda" };
}

export default async function ArtigoPublicoDaCentral({ params }: Props) {
  const achado = await carregar(params);
  if (!achado) notFound();
  const { empresa, artigo } = achado;
  const t = (texto: string) => traduzir(texto, empresa.idioma);

  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl bg-background px-4 py-10 text-foreground">
      {empresa.interfaceNova && <MarcadorDaInterfaceNova />}
      <Link href={`/ajuda/${empresa.slug}`} className="text-sm text-muted-foreground hover:underline">
        {`← ${t("Central de ajuda")} · ${empresa.nome}`}
      </Link>
      <p className="mt-6 text-xs uppercase tracking-wide text-muted-foreground">{artigo.categoria}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{artigo.titulo}</h1>
      <article className="mt-6 whitespace-pre-wrap text-base leading-relaxed">{artigo.corpo}</article>
    </main>
  );
}
