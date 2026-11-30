import { LogotipoDoProduto } from "@/components/branding/MarcaDoProduto";
import { marcaEhADoProduto } from "@/lib/branding";
import type { MarcaDeSaida } from "@/lib/branding/saida";

/**
 * O logo da INSTALAÇÃO nas telas de fora do app: acesso (`app/(public)/layout.tsx`),
 * convite de time, páginas legais e "sem permissão". Antes o bloco morava só no
 * layout de acesso, e o convite (a primeira tela de quem entra numa empresa), as
 * páginas legais e o 403 apareciam sem marca nenhuma.
 *
 * <img> em vez de next/image pelo mesmo motivo da barra lateral: a URL é de quem
 * hospeda e o `next/image` exige allowlist de domínios fechada em BUILD — a imagem
 * pré-buildada do self-host recusaria o domínio do operador. Altura e largura
 * máximas, sem distorcer arte de proporção desconhecida nem ampliar arquivo pequeno.
 *
 * O `alt` é o nome DESTA resolução (`marca.nome`), e não o de `branding()`: é a
 * legenda da imagem que está ali.
 *
 * Os `data-testid` (`logo-da-fachada`, `logo-escuro-da-fachada`) são lidos por
 * `tests/e2e/marca-logo.spec.ts`, que prova que o logo da EMPRESA não vaza para as
 * telas de acesso. Não renomear.
 */
export function LogoDaFachada({
  marca,
  tamanho = "grande",
}: {
  marca: Pick<MarcaDeSaida, "nome" | "logoUrl" | "logoDarkUrl">;
  tamanho?: "grande" | "pequeno";
}) {
  const medida =
    tamanho === "grande"
      ? "h-auto max-h-20 w-auto max-w-[12rem] object-contain"
      : "h-auto max-h-8 w-auto max-w-[10rem] object-contain";

  if (marca.logoUrl || marca.logoDarkUrl) {
    return (
      <div className="flex justify-center">
        <div
          className={
            marca.logoDarkUrl
              ? "rounded-md"
              : "rounded-md dark:bg-white dark:px-3 dark:py-2 dark:shadow-sm"
          }
        >
          {marca.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              data-testid="logo-da-fachada"
              src={marca.logoUrl}
              alt={marca.nome}
              className={marca.logoDarkUrl ? `${medida} dark:hidden` : medida}
            />
          ) : (
            <span className="dark:hidden">{marca.nome}</span>
          )}
          {marca.logoDarkUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              data-testid="logo-escuro-da-fachada"
              src={marca.logoDarkUrl}
              alt={marca.nome}
              className={`hidden ${medida} dark:block`}
            />
          ) : null}
        </div>
      </div>
    );
  }

  if (marcaEhADoProduto({ name: marca.nome, logoUrl: null })) {
    return (
      <div className="flex justify-center">
        <LogotipoDoProduto nome={marca.nome} className={tamanho === "grande" ? "h-12 w-auto" : "h-7 w-auto"} />
      </div>
    );
  }

  return null;
}
