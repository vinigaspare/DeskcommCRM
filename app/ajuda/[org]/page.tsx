/**
 * /ajuda/[org] — a central de ajuda pública da empresa (Nautilus).
 * Lista os artigos publicados por categoria. Sem sessão: ver `../_dados.ts`.
 */
import type { Metadata } from "next";
import { MarcadorDaInterfaceNova } from "@/components/nautilus/MarcadorDaInterfaceNova";
import Link from "next/link";
import { notFound } from "next/navigation";

import { porCategoria } from "@/lib/central-de-ajuda/regras";
import { traduzir } from "@/lib/i18n/dicionario";

import { artigosPublicados, empresaDaCentral } from "../_dados";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ org: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const empresa = await empresaDaCentral((await params).org);
  if (!empresa) return { title: "Central de ajuda" };
  return { title: `${traduzir("Central de ajuda", empresa.idioma)} · ${empresa.nome}` };
}

export default async function CentralDeAjudaPublica({ params }: Props) {
  const empresa = await empresaDaCentral((await params).org);
  if (!empresa) notFound();
  const t = (texto: string) => traduzir(texto, empresa.idioma);
  const grupos = porCategoria(await artigosPublicados(empresa.id));

  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl bg-background px-4 py-10 text-foreground">
      {empresa.interfaceNova && <MarcadorDaInterfaceNova />}
      <header className="mb-8">
        <p className="text-sm text-muted-foreground">{empresa.nome}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Central de ajuda")}</h1>
      </header>
      {grupos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Ainda não há artigos publicados.")}</p>
      ) : (
        <div className="space-y-8">
          {grupos.map(([categoria, artigos]) => (
            <section key={categoria}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{categoria}</h2>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {artigos.map((a) => (
                  <li key={a.slug}>
                    <Link
                      href={`/ajuda/${empresa.slug}/${a.slug}`}
                      className="block px-4 py-3 text-sm hover:bg-muted"
                    >
                      {a.titulo}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
