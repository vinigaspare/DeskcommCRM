/**
 * /ajuda/[org] — a central de ajuda pública da empresa (Nautilus).
 * Lista os artigos publicados por categoria. Sem sessão: ver `../_dados.ts`.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Card } from "@/components/ui/card";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { porCategoria } from "@/lib/central-de-ajuda/regras";
import { traduzir } from "@/lib/i18n/dicionario";
import { BookOpen } from "@/lib/ui/icons";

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
    <main className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        <header className="space-y-1.5">
          <h1 className="ds-titulo-de-tela text-balance">{t("Central de ajuda")}</h1>
          <p className="text-[15px] text-muted-foreground">{empresa.nome}</p>
        </header>
        {grupos.length === 0 ? (
          // O vazio é desenhado aqui: o `EmptyState` da fundação é do cliente e
          // recebe o ícone como componente, o que página de servidor não passa.
          <Card className="flex flex-col items-center px-6 py-12 text-center">
            <span className="mb-4 flex size-12 items-center justify-center rounded-lg bg-surface-elevated text-muted-foreground">
              <BookOpen size={24} aria-hidden />
            </span>
            <p className="text-[17px] font-semibold tracking-tight">{t("Ainda não há artigos publicados.")}</p>
          </Card>
        ) : (
          <div className="space-y-8">
            {grupos.map(([categoria, artigos], indice) => (
              <section key={categoria} aria-labelledby={`categoria-${indice}`} className="space-y-3">
                <h2 id={`categoria-${indice}`} className="ds-titulo-de-cartao px-1 break-words">
                  {categoria}
                </h2>
                <ListaAgrupada>
                  {artigos.map((a) => (
                    <LinhaDaLista
                      key={a.slug}
                      href={`/ajuda/${empresa.slug}/${a.slug}`}
                      // A linha da fundação corta o título numa linha só. Título
                      // de artigo costuma ser uma pergunta inteira: aqui ele quebra.
                      titulo={<span className="whitespace-normal break-words">{a.titulo}</span>}
                    />
                  ))}
                </ListaAgrupada>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
