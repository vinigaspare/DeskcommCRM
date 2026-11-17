/**
 * /ajuda/[org]/[slug] — um artigo publicado da central de ajuda (Nautilus).
 * O texto sai como foi escrito, com as quebras de linha; o mesmo texto é o que
 * a IA lê pela fonte "Central de ajuda".
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Card } from "@/components/ui/card";
import { traduzir } from "@/lib/i18n/dicionario";
import { CaretLeft } from "@/lib/ui/icons";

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
    <main className="min-h-dvh bg-background text-foreground">
      {/* Coluna de leitura: 42rem dão perto de 70 letras por linha no corpo de 17px. */}
      <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-8 sm:px-6 sm:py-12">
        <Link
          href={`/ajuda/${empresa.slug}`}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-[15px] font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          <CaretLeft size={16} aria-hidden className="shrink-0" />
          <span className="break-words">{`${t("Central de ajuda")} · ${empresa.nome}`}</span>
        </Link>
        <Card className="p-6 sm:p-10">
          <header className="space-y-2">
            <h1 className="ds-titulo-de-tela text-balance break-words">{artigo.titulo}</h1>
            <p className="text-[15px] text-muted-foreground">{artigo.categoria}</p>
          </header>
          <article className="mt-6 whitespace-pre-wrap break-words text-[17px] leading-relaxed text-foreground">
            {artigo.corpo}
          </article>
        </Card>
      </div>
    </main>
  );
}
