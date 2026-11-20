import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { RiskRadarList } from "./_components/RiskRadarList";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Radar" };

export default async function RadarPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  // `t` local em vez do hook: esta página é componente de SERVIDOR, e lá o
  // idioma vem resolvido em `user.idioma` (a cadeia pessoa → organização →
  // padrão vive em `lib/auth/server.ts`), sem reler o `locale` cru.
  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);

  // Base E: o título, as abas Hoje e Radar, a saudação e a data vêm do
  // cabeçalho da casca. Aqui fica a frase que explica a tela e a lista.
  return (
    <div className="mx-auto flex h-full w-full max-w-[1600px] flex-col gap-4">
      {/* Colada ao título no computador, como no desenho (o respiro da casca
          a afastava); no celular o desenho não tem a frase, e ela empurrava o
          primeiro cartão para a segunda tela. */}
      <p className="max-w-4xl text-[15px] leading-normal text-muted-foreground max-md:hidden md:-mt-4 lg:text-sm">
        {t(
          "Quem esfriou e precisa de você. Com retorno marcado, está em voo; sem próximo passo, é risco de perder o cliente.",
        )}
      </p>
      <RiskRadarList />
    </div>
  );
}
